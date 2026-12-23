package com.wifimap3d;

import android.app.Activity;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.view.Surface;

import java.util.Locale;

/**
 * Which way the phone faces, in degrees clockwise from true north, about 15 times a second.
 * "Facing" is defined exactly as in ArTracker (camera direction plus top of the screen), so the two can be
 * compared to find where north is in a camera-tracked room.
 */
class CompassReader implements SensorEventListener {
    interface Listener { void onHeading(String json); }

    private final Activity activity;
    private final SensorManager sm;
    private final Listener listener;
    private final float[] r = new float[9];
    private int level = -1;
    private long lastSent;
    private Float declination;

    CompassReader(Activity a, Listener l) { activity = a; listener = l; sm = (SensorManager) a.getSystemService(Activity.SENSOR_SERVICE); }

    /** The phone's sensor finds magnetic north; the location tells us how far that is from true north. */
    void setLocation(Location l) {
        if (l == null) return;
        declination = new GeomagneticField((float) l.getLatitude(), (float) l.getLongitude(), l.hasAltitude() ? (float) l.getAltitude() : 0f, System.currentTimeMillis()).getDeclination();
    }

    void start() {
        Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (s == null) { listener.onHeading("{\"none\":true}"); return; }
        sm.unregisterListener(this);
        sm.registerListener(this, s, SensorManager.SENSOR_DELAY_GAME);
        Sensor mag = sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD); // only for its accuracy level
        if (mag != null) sm.registerListener(this, mag, SensorManager.SENSOR_DELAY_NORMAL);
    }

    void stop() { if (sm != null) sm.unregisterListener(this); }

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (e.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) { level = e.accuracy; return; }
        long now = System.currentTimeMillis();
        if (now - lastSent < 66) return;
        SensorManager.getRotationMatrixFromVector(r, e.values); // columns = device axes, rows = east, north, up
        int ax = 1; float sign = 1; // device axis that points to the top of the screen
        switch (activity.getWindowManager().getDefaultDisplay().getRotation()) {
            case Surface.ROTATION_90: ax = 0; sign = -1; break;
            case Surface.ROTATION_180: sign = -1; break;
            case Surface.ROTATION_270: ax = 0; break;
            default: break;
        }
        float east = -r[2] + sign * r[ax], north = -r[5] + sign * r[3 + ax];
        if (Math.hypot(east, north) < 0.3) return; // looking steeply up: no clear direction
        lastSent = now;
        double h = Math.toDegrees(Math.atan2(east, north)) + (declination == null ? 0 : declination);
        double acc = e.values.length > 4 && e.values[4] > 0 ? Math.toDegrees(e.values[4]) : -1;
        listener.onHeading(String.format(Locale.US, "{\"h\":%.1f,\"acc\":%.0f,\"level\":%d,\"truth\":%b}", (h + 720) % 360, acc, level, declination != null));
    }

    @Override public void onAccuracyChanged(Sensor s, int a) { if (s.getType() == Sensor.TYPE_MAGNETIC_FIELD) level = a; }
}
