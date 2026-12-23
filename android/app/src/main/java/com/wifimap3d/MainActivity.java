package com.wifimap3d;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.ContentValues;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.location.GnssMeasurementRequest;
import android.location.GnssMeasurementsEvent;
import android.location.GnssStatus;
import android.location.altitude.AltitudeConverter;
import android.util.Base64;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Environment;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.opengl.GLSurfaceView;
import android.os.Bundle;
import android.view.View;
import android.widget.FrameLayout;
import android.telephony.CellSignalStrength;
import android.telephony.CellSignalStrengthCdma;
import android.telephony.CellSignalStrengthGsm;
import android.telephony.CellSignalStrengthLte;
import android.telephony.CellSignalStrengthNr;
import android.telephony.CellSignalStrengthTdscdma;
import android.telephony.CellSignalStrengthWcdma;
import android.telephony.SignalStrength;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Session;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Hosts the 3D room map in a WebView and gives it live Wi-Fi and mobile signal readings. */
public class MainActivity extends Activity {
    private static final String[] PERMS = {
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.READ_PHONE_STATE
    };
    private WebView web;
    private GLSurfaceView glView;
    private SurveyPins pins;
    private ArTracker tracker;
    private boolean arWanted, arInstallRequested, arResumed;
    private int arSession; // bumps each time a new ARCore session starts (its coordinates start fresh)
    private boolean gpsWanted;
    private int gpsSats, gpsSatsSeen;
    private LocationListener gpsListener;
    private GnssStatus.Callback gnssCallback;
    private CompassReader compass;
    private boolean compassWanted;
    private SpeedTest speed;
    private Barometer baro;
    private boolean baroWanted, gpsFull;
    private int gpsL5;
    private GnssMeasurementsEvent.Callback fullTracking;
    private AltitudeConverter altitude;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Uri photoUri;
    private String photoName;
    private boolean surveyCamera, surveyGps;
    private boolean dimmed;
    private void surveyDim(boolean on) {
        if (dimmed == on) return;
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (on) {
            int value = Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, -1);
            if (value < 38) return;
            lp.screenBrightness = .12f;
        } else lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        dimmed = on;
        getWindow().setAttributes(lp);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        // OpenStreetMap's tile policy asks apps to identify themselves.
        ws.setUserAgentString(ws.getUserAgentString() + " WiFiSurveyLab/1.3");
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags
                & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
                android.util.Log.i("SignalMap", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Native");
        pins = new SurveyPins(this);
        tracker = new ArTracker(this, pins, json -> web.post(() -> web.evaluateJavascript("window.__arPose&&__arPose(" + json + ")", null)));
        compass = new CompassReader(this, json -> web.post(() -> web.evaluateJavascript("window.__heading&&__heading(" + json + ")", null)));
        baro = new Barometer(this, json -> web.post(() -> web.evaluateJavascript("window.__baro&&__baro(" + json + ")", null)));
        speed = new SpeedTest(this, json -> web.post(() -> web.evaluateJavascript("window.__speed&&__speed(" + json + ")", null)));
        glView = new GLSurfaceView(this);
        glView.setPreserveEGLContextOnPause(true);
        glView.setEGLContextClientVersion(2);
        glView.setEGLConfigChooser(8, 8, 8, 8, 16, 0);
        glView.setRenderer(tracker);
        glView.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        glView.setZOrderMediaOverlay(true);
        glView.setVisibility(View.GONE);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.addView(glView, new FrameLayout.LayoutParams(1, 1));
        root.addView(pins, new FrameLayout.LayoutParams(1, 1));
        setContentView(root);
        web.loadUrl("file:///android_asset/rooms.html");
    }

    // Request both sensors together. Two overlapping Android permission requests
    // can cancel the second one on a fresh install.
    private void beginSurvey(boolean camera, boolean gps) {
        surveyCamera = camera;
        surveyGps = gps;
        java.util.ArrayList<String> missing = new java.util.ArrayList<>();
        if (camera && !has(Manifest.permission.CAMERA)) missing.add(Manifest.permission.CAMERA);
        if (gps && !has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            missing.add(Manifest.permission.ACCESS_FINE_LOCATION);
            missing.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (missing.isEmpty()) startGrantedSensors();
        else requestPermissions(missing.toArray(new String[0]), 5);
    }

    private void startGrantedSensors() {
        if (!tracker.survey) return;
        if (surveyGps) {
            if (has(Manifest.permission.ACCESS_FINE_LOCATION)) gpsStartInternal();
            else gpsState("error", "Precise location permission was not allowed.");
        }
        if (surveyCamera && !arWanted) {
            if (has(Manifest.permission.CAMERA)) arStartInternal();
            else arState("error", "Camera permission was not allowed.");
        }
    }

    private void askPermissions() {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(PERMS, 1);
        }
    }

    /* ---------- camera tracking (ARCore) ---------- */
    private void arStartInternal() {
        arWanted = true;
        if (!has(Manifest.permission.CAMERA)) { requestPermissions(new String[]{Manifest.permission.CAMERA}, 2); return; }
        try {
            if (ArCoreApk.getInstance().requestInstall(this, !arInstallRequested) == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                arInstallRequested = true; return; // comes back through onResume
            }
            if (tracker.session == null) { tracker.attach(new Session(this)); arSession++; }
            tracker.session.resume();
            arResumed = true;
            glView.setVisibility(View.VISIBLE);
            glView.onResume();
            arState("running", "");
        } catch (Exception e) {
            arWanted = false;
            arState("error", e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    private void arStopInternal() {
        arWanted = false;
        arResumed = false;
        tracker.crosshair = false;
        Session s = tracker.session;
        glView.onPause(); // waits for the GL thread to stop drawing
        glView.setVisibility(View.GONE);
        tracker.detach();
        if (s != null) { s.pause(); s.close(); }
        arState("stopped", "");
    }

    private void arState(String state, String msg) {
        web.post(() -> web.evaluateJavascript("window.__arState&&__arState(" + JSONObject.quote(state) + "," + JSONObject.quote(msg) + ")", null));
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (arWanted && !arResumed && has(Manifest.permission.CAMERA)) arStartInternal();
        if (compassWanted) compassStartInternal();
        if (baroWanted) baro.start();
        if (gpsWanted && gpsListener == null && has(Manifest.permission.ACCESS_FINE_LOCATION)) gpsStartInternal();
    }

    @Override
    protected void onPause() {
        surveyDim(false);
        super.onPause();
        compass.stop();
        baro.stop();
        if (gpsListener != null) { gpsStopInternal(); gpsWanted = true; }
        if (arResumed) { glView.onPause(); tracker.session.pause(); arResumed = false; }
    }

    @Override
    protected void onDestroy() {
        gpsStopInternal();
        worker.shutdown();
        if (tracker.session != null) tracker.session.close();
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == 5) startGrantedSensors();
        if (code == 4 && photoName != null) {
            String name = photoName;
            photoName = null;
            if (has(Manifest.permission.CAMERA)) takePhotoInternal(name);
            else photoDone(name, false);
        }
        if (code == 3) {
            if (has(Manifest.permission.ACCESS_FINE_LOCATION)) gpsStartInternal();
            else { gpsWanted = false; gpsState("error", "Precise location permission was not allowed."); }
        }
        if (code == 2) {
            if (has(Manifest.permission.CAMERA)) arStartInternal();
            else { arWanted = false; arState("error", "Camera permission was not allowed."); }
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }


    /* ---------- compass ---------- */
    private void compassStartInternal() {
        compassWanted = true;
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm != null && has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            for (String p : lm.getProviders(false)) {
                try { Location l = lm.getLastKnownLocation(p); if (l != null) { compass.setLocation(l); break; } } catch (SecurityException ignored) { }
            }
        }
        compass.start();
    }

    /* ---------- GPS (satellites only: works with Wi-Fi off and needs no internet) ---------- */
    private void gpsStartInternal() {
        gpsWanted = true;
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION)) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 3);
            return;
        }
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null || !lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) { gpsState("off", "Location is turned off."); return; }
        if (gpsListener != null) { gpsState("running", ""); return; }
        gpsListener = new LocationListener() {
            @Override public void onLocationChanged(Location l) { sendFix(l); }
            @Override public void onProviderDisabled(String p) { gpsState("off", "Location was turned off."); }
            @Override public void onProviderEnabled(String p) { gpsState("running", ""); }
            @Override public void onStatusChanged(String p, int s, Bundle b) { }
        };
        gnssCallback = new GnssStatus.Callback() {
            @Override public void onSatelliteStatusChanged(GnssStatus st) {
                int used = 0, l5 = 0;
                for (int i = 0; i < st.getSatelliteCount(); i++) if (st.usedInFix(i)) {
                    used++;
                    if (st.hasCarrierFrequencyHz(i) && st.getCarrierFrequencyHz(i) < 1.3e9f) l5++; // the second, more precise frequency
                }
                gpsSats = used; gpsL5 = l5; gpsSatsSeen = st.getSatelliteCount();
            }
        };
        try {
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, gpsListener, Looper.getMainLooper());
            lm.registerGnssStatusCallback(gnssCallback, new android.os.Handler(Looper.getMainLooper()));
            if (gpsFull && android.os.Build.VERSION.SDK_INT >= 31) {
                // Keeps the GPS chip at full power on every frequency instead of sleeping between fixes.
                fullTracking = new GnssMeasurementsEvent.Callback() { };
                try {
                    lm.registerGnssMeasurementsCallback(new GnssMeasurementRequest.Builder().setFullTracking(true).build(), getMainExecutor(), fullTracking);
                } catch (RuntimeException unsupported) { fullTracking = null; } // Keep ordinary location updates.
            }
            gpsState("running", "");
        } catch (SecurityException e) {
            gpsListener = null; gpsState("error", e.getMessage());
        }
    }

    private void gpsStopInternal() {
        gpsWanted = false;
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm != null) {
            if (gpsListener != null) lm.removeUpdates(gpsListener);
            if (gnssCallback != null) lm.unregisterGnssStatusCallback(gnssCallback);
            if (fullTracking != null) lm.unregisterGnssMeasurementsCallback(fullTracking);
        }
        gpsListener = null; gnssCallback = null; fullTracking = null;
    }

    private void sendFix(Location l) {
        compass.setLocation(l);
        worker.execute(() -> {
            // Height above mean sea level: GPS alone gives height above an ellipsoid, tens of metres different.
            if (android.os.Build.VERSION.SDK_INT >= 34 && !l.hasMslAltitude() && l.hasAltitude()) {
                try { if (altitude == null) altitude = new AltitudeConverter(); altitude.addMslAltitudeToLocation(this, l); } catch (Exception ignored) { }
            }
            postFix(l);
        });
    }

    private void postFix(Location l) {
        JSONObject o = new JSONObject();
        try {
            o.put("lat", l.getLatitude()); o.put("lon", l.getLongitude());
            o.put("acc", l.hasAccuracy() ? l.getAccuracy() : 99);
            if (l.hasAltitude()) o.put("alt", l.getAltitude());
            if (l.hasVerticalAccuracy()) o.put("vacc", l.getVerticalAccuracyMeters());
            if (android.os.Build.VERSION.SDK_INT >= 34 && l.hasMslAltitude()) {
                o.put("msl", l.getMslAltitudeMeters());
                if (l.hasMslAltitudeAccuracy()) o.put("mslAcc", l.getMslAltitudeAccuracyMeters());
            }
            o.put("age", (android.os.SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000L);
            o.put("l5", gpsL5);
            if (l.hasSpeed()) o.put("speed", l.getSpeed());
            o.put("t", l.getTime()); o.put("sats", gpsSats); o.put("seen", gpsSatsSeen);
        } catch (Exception ignored) { }
        web.post(() -> web.evaluateJavascript("window.__gps&&__gps(" + o + ")", null));
    }

    private void gpsState(String state, String msg) {
        web.post(() -> web.evaluateJavascript("window.__gpsState&&__gpsState(" + JSONObject.quote(state) + "," + JSONObject.quote(msg) + ")", null));
    }

    /** Writes a text file into Downloads/WiFiSurveyLab (no storage permission needed on Android 10+). */
    private String exportText(String name, String text, String mime) {
        if (name == null || !name.matches("[A-Za-z0-9 _.-]{1,80}")) return "";
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/WiFiSurveyLab");
            Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) return "";
            try (OutputStream out = getContentResolver().openOutputStream(u)) { out.write(text.getBytes(StandardCharsets.UTF_8)); }
            return "Downloads/WiFiSurveyLab/" + name;
        } catch (Exception e) { return ""; }
    }

    /* ---------- photos of measured points ---------- */
    private File photoFile(String name) {
        if (name == null || !name.matches("[A-Za-z0-9_-]{1,64}")) throw new IllegalArgumentException("bad name");
        File d = new File(getFilesDir(), "photos"); //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return new File(d, name + ".jpg");
    }

    private void photoDone(String name, boolean ok) {
        web.post(() -> web.evaluateJavascript("window.__photo&&__photo(" + JSONObject.quote(name) + "," + ok + ")", null));
    }

    private void savePhoto(String name, Bitmap b) {
        boolean ok = false;
        try (FileOutputStream out = new FileOutputStream(photoFile(name))) { ok = b.compress(Bitmap.CompressFormat.JPEG, 86, out); } catch (Exception ignored) { }
        photoDone(name, ok);
    }

    /** With the camera already tracking, copy its picture; otherwise open the phone's camera app. */
    private void takePhotoInternal(String name) {
        photoFile(name); // checks the name
        if (arWanted && tracker.session != null) {
            tracker.takePhoto((w, h, px) -> worker.execute(() -> {
                Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); b.copyPixelsFromBuffer(px);
                Matrix m = new Matrix(); m.postScale(1, -1); // OpenGL rows run bottom to top
                savePhoto(name, Bitmap.createBitmap(b, 0, 0, w, h, m, false));
            }));
            return;
        }
        if (!has(Manifest.permission.CAMERA)) { photoName = name; requestPermissions(new String[]{Manifest.permission.CAMERA}, 4); return; }
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, name + ".jpg"); v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/WiFiSurveyLab");
            photoUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v); photoName = name;
            startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION), 7);
        } catch (Exception e) { photoDone(name, false); }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != 7 || photoUri == null) return;
        Uri u = photoUri; String name = photoName; photoUri = null;
        worker.execute(() -> {
            try {
                if (result != RESULT_OK) { getContentResolver().delete(u, null, null); photoDone(name, false); return; } // our own empty placeholder
                Bitmap b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), u), (dec, info, src) -> {
                    int big = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                    dec.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE); if (big > 1920) dec.setTargetSampleSize((big + 1919) / 1920);
                });
                savePhoto(name, b);
            } catch (Exception e) { photoDone(name, false); }
        });
    }

    /** Puts a PNG made by the page into the phone's gallery (Pictures/WiFiSurveyLab). */
    private String saveImageInternal(String name, String base64) {
        if (name == null || !name.matches("[A-Za-z0-9 _.-]{1,80}")) return "";
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, name); v.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/WiFiSurveyLab");
            Uri u = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (u == null) return "";
            try (OutputStream out = getContentResolver().openOutputStream(u)) { out.write(Base64.decode(base64, Base64.DEFAULT)); }
            return "Pictures/WiFiSurveyLab/" + name;
        } catch (Exception e) { return ""; }
    }

    private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private File dataFile() { return new File(getFilesDir(), "survey.json"); }

    /** Only plain names, so a page can never reach outside the app's own folder. */
    private File namedFile(String name) {
        if (name == null || !name.matches("[A-Za-z0-9_-]{1,64}")) throw new IllegalArgumentException("bad name");
        return new File(getFilesDir(), name + ".json");
    }

    private static String readAll(File f) {
        try {
            return new String(new android.util.AtomicFile(f).readFully(), StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }

    private static boolean writeAll(File f, String s) {
        android.util.AtomicFile file = new android.util.AtomicFile(f);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(s.getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
            return true;
        } catch (Exception failure) {
            if (out != null) file.failWrite(out);
            return false;
        }
    }

    private class Bridge {
        @JavascriptInterface
        public String wifi() {
            JSONObject o = new JSONObject();
            try {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm == null || !wm.isWifiEnabled()) { o.put("rssi", -127); o.put("off", true); return o.toString(); }
                WifiInfo wi = wm.getConnectionInfo();
                String ssid = wi.getSSID();
                if (ssid == null || ssid.contains("unknown ssid")) ssid = "";
                o.put("rssi", wi.getRssi());
                o.put("ssid", ssid.replace("\"", ""));
                o.put("freq", wi.getFrequency());
                o.put("link", wi.getLinkSpeed());
                o.put("connected", wi.getNetworkId() != -1 || wi.getRssi() > -127);
            } catch (Exception e) {
                try { o.put("rssi", -127); o.put("error", e.toString()); } catch (Exception ignored) { }
            }
            return o.toString();
        }

        @JavascriptInterface
        public String cell() {
            JSONObject o = new JSONObject();
            try {
                TelephonyManager tm = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
                int sub = SubscriptionManager.getDefaultDataSubscriptionId();
                if (sub != SubscriptionManager.INVALID_SUBSCRIPTION_ID) tm = tm.createForSubscriptionId(sub);
                o.put("op", tm.getNetworkOperatorName());
                SignalStrength ss = tm.getSignalStrength();
                if (ss == null) return o.toString();
                List<CellSignalStrength> list = ss.getCellSignalStrengths();
                CellSignalStrength best = null;
                for (CellSignalStrength c : list) {
                    int d = c.getDbm();
                    if (d == Integer.MAX_VALUE || d >= 0) continue;
                    // Prefer 5G when the phone reports both (5G NSA rides on an LTE anchor).
                    if (best == null || (c instanceof CellSignalStrengthNr && !(best instanceof CellSignalStrengthNr))) best = c;
                }
                if (best != null) {
                    o.put("dbm", best.getDbm());
                    o.put("level", best.getLevel());
                    o.put("type", typeName(best));
                    if (best instanceof CellSignalStrengthLte) {
                        CellSignalStrengthLte l = (CellSignalStrengthLte) best;
                        o.put("rsrq", l.getRsrq()); o.put("sinr", l.getRssnr());
                    } else if (best instanceof CellSignalStrengthNr) {
                        CellSignalStrengthNr n = (CellSignalStrengthNr) best;
                        o.put("rsrq", n.getSsRsrq()); o.put("sinr", n.getSsSinr());
                    }
                }
            } catch (Exception e) {
                try { o.put("error", e.toString()); } catch (Exception ignored) { }
            }
            return o.toString();
        }

        @JavascriptInterface
        public String status() {
            JSONObject o = new JSONObject();
            try {
                LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                o.put("location", has(Manifest.permission.ACCESS_FINE_LOCATION));
                o.put("phone", has(Manifest.permission.READ_PHONE_STATE));
                o.put("locationOn", lm != null && lm.isLocationEnabled());
                o.put("wifiOn", wm != null && wm.isWifiEnabled());
            } catch (Exception ignored) { }
            return o.toString();
        }

        @JavascriptInterface
        public String arAvailability() {
            try { return ArCoreApk.getInstance().checkAvailability(MainActivity.this).name(); }
            catch (Exception e) { return "UNKNOWN_ERROR"; }
        }

        @JavascriptInterface
        public boolean arRunning() { return arWanted && tracker.session != null; }

        @JavascriptInterface
        public int arSessionId() { return arSession; }

        @JavascriptInterface
        public void arCrosshair(boolean on) { tracker.crosshair = on; }

        @JavascriptInterface
        public void baroStart() { runOnUiThread(() -> { baroWanted = true; baro.start(); }); }

        @JavascriptInterface
        public void baroStop() { runOnUiThread(() -> { baroWanted = false; baro.stop(); }); }

        @JavascriptInterface
        public void startSurvey(boolean camera, boolean gps) {
            runOnUiThread(() -> beginSurvey(camera, gps));
        }

        @JavascriptInterface
        public void dimSurvey(boolean on) {
            runOnUiThread(() -> surveyDim(on && tracker.survey && hasWindowFocus()));
        }

        @JavascriptInterface
        public void precisionMode(boolean on) {
            runOnUiThread(() -> tracker.precision = on);
        }

        @JavascriptInterface
        public void pinMark(int sessionId, String name, float x, float y, float z) {
            runOnUiThread(() -> {
                if (sessionId == arSession && tracker.precision && arResumed)
                    glView.queueEvent(() -> tracker.frame.pin(tracker.session, name, x, y, z));
            });
        }

        @JavascriptInterface
        public void removeMark(String name) {
            runOnUiThread(() -> {
                if (tracker.precision && arResumed) glView.queueEvent(() -> tracker.frame.remove(name));
            });
        }

        /** Point measuring on or off; call before arStart / gpsStart. */
        @JavascriptInterface
        public void surveyMode(boolean on) { runOnUiThread(() -> {
            tracker.survey = on;
            if (!on) { tracker.precision = false; surveyDim(false); }
            if (gpsFull != on && gpsListener != null) { gpsStopInternal(); gpsFull = on; gpsStartInternal(); }
            gpsFull = on;
        }); }

        @JavascriptInterface
        public void takePhoto(String name) { runOnUiThread(() -> takePhotoInternal(name)); }

        /** A saved photo as a data address, no bigger than max pixels on its long side; empty if missing. */
        @JavascriptInterface
        public String photoData(String name, int max) {
            try {
                File f = photoFile(name); if (!f.exists()) return "";
                BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeFile(f.getPath(), o);
                o.inJustDecodeBounds = false; o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, Math.max(o.outWidth, o.outHeight) / Math.max(64, max))));
                Bitmap b = BitmapFactory.decodeFile(f.getPath(), o); ByteArrayOutputStream out = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.JPEG, 82, out);
                return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public void deletePhoto(String name) { //noinspection ResultOfMethodCallIgnored
            photoFile(name).delete(); }

        @JavascriptInterface
        public String saveImage(String name, String base64) { return saveImageInternal(name, base64); }

        @JavascriptInterface
        public void compassStart() { runOnUiThread(MainActivity.this::compassStartInternal); }

        @JavascriptInterface
        public void compassStop() { runOnUiThread(() -> { compassWanted = false; compass.stop(); }); }

        /** Real mobile-data download test; the answer comes back through window.__speed. */
        @JavascriptInterface
        public void speedTest(int id, int maxBytes) { speed.start(id, maxBytes); }

        @JavascriptInterface
        public void gpsStart() { runOnUiThread(MainActivity.this::gpsStartInternal); }

        @JavascriptInterface
        public void gpsStop() { runOnUiThread(MainActivity.this::gpsStopInternal); }

        @JavascriptInterface
        public void openLocationSettings() {
            runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)));
        }

        @JavascriptInterface
        public String exportFile(String name, String text, String mime) { return exportText(name, text, mime); }

        @JavascriptInterface
        public boolean saveFile(String name, String json) { return writeAll(namedFile(name), json); }

        @JavascriptInterface
        public String loadFile(String name) { return readAll(namedFile(name)); }

        @JavascriptInterface
        public void deleteFile(String name) { //noinspection ResultOfMethodCallIgnored
            namedFile(name).delete(); }

        @JavascriptInterface
        public void arStart() { runOnUiThread(MainActivity.this::arStartInternal); }

        @JavascriptInterface
        public void arStop() { runOnUiThread(MainActivity.this::arStopInternal); }

        /** Place the camera preview; numbers are CSS pixels from the page. */
        @JavascriptInterface
        public void arPreview(float x, float y, float w, float h) {
            float d = getResources().getDisplayMetrics().density;
            runOnUiThread(() -> {
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Math.max(1, Math.round(w * d)), Math.max(1, Math.round(h * d)));
                lp.leftMargin = Math.round(x * d); lp.topMargin = Math.round(y * d);
                glView.setLayoutParams(lp);
                pins.setLayoutParams(new FrameLayout.LayoutParams(lp));
            });
        }

        @JavascriptInterface
        public void requestPermissions() { runOnUiThread(MainActivity.this::askPermissions); }

        @JavascriptInterface
        public void save(String json) { writeAll(dataFile(), json); }

        @JavascriptInterface
        public String load() { return readAll(dataFile()); }

        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_SUBJECT, "Signal survey");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "Share signal data"));
            });
        }
    }

    private static String typeName(CellSignalStrength c) {
        if (c instanceof CellSignalStrengthNr) return "5G";
        if (c instanceof CellSignalStrengthLte) return "4G";
        if (c instanceof CellSignalStrengthWcdma || c instanceof CellSignalStrengthTdscdma) return "3G";
        if (c instanceof CellSignalStrengthGsm || c instanceof CellSignalStrengthCdma) return "2G";
        return "";
    }
}
