package com.wifimap3d;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.provider.Settings;
import android.telephony.TelephonyManager;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Measures real mobile-data download speed. Asks Android for the mobile network itself, so the result is
 * mobile data even while the phone is on Wi-Fi. A test ends after MAX_MS of downloading or when the data
 * allowance is used, whichever comes first. Speeds are megabytes (1,000,000 bytes) per second.
 */
class SpeedTest {
    interface Listener { void onResult(String json); }

    private static final int STREAMS = 4, MAX_MS = 3500, FIRST_BYTE_MS = 7000;
    private final Context ctx;
    private final Listener listener;
    private final AtomicBoolean running = new AtomicBoolean();

    SpeedTest(Context c, Listener l) { ctx = c.getApplicationContext(); listener = l; }

    void start(int id, long maxBytes) {
        if (!running.compareAndSet(false, true)) { send(id, "error", 0, 0, 0, "A speed test is already running."); return; }
        new Thread(() -> {
            try { run(id, Math.max(500_000, Math.min(25_000_000, maxBytes))); }
            catch (Throwable e) { send(id, "error", 0, 0, 0, "Speed test failed: " + e.getClass().getSimpleName()); }
            finally { running.set(false); }
        }, "speed-test").start();
    }

    private void run(int id, long maxBytes) throws Exception {
        if (Settings.Global.getInt(ctx.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) == 1) { send(id, "error", 0, 0, 0, "Airplane mode is on."); return; }
        TelephonyManager tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
        if (tm == null || tm.getSimState() != TelephonyManager.SIM_STATE_READY) { send(id, "error", 0, 0, 0, "No working SIM card."); return; }
        boolean enabled = true;
        try { enabled = tm.isDataEnabled(); } catch (SecurityException ignored) { }
        if (!enabled) { send(id, "error", 0, 0, 0, "Mobile data is turned off."); return; }

        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        final Network[] net = new Network[1];
        CountDownLatch got = new CountDownLatch(1);
        ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { net[0] = n; got.countDown(); }
            @Override public void onUnavailable() { got.countDown(); }
        };
        cm.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb, 8000);
        try {
            got.await(9, TimeUnit.SECONDS);
            // Mobile data is on but there is no connection: that is a real zero for this spot.
            if (net[0] == null) { send(id, "done", 0, 0, 0, "No mobile data connection here."); return; }
            if (download(id, net[0], "https://speed.cloudflare.com/__down?bytes=", maxBytes)) return;
            if (download(id, net[0], null, maxBytes)) return;
            send(id, "done", 0, 0, 0, "Connected, but no data got through.");
        } finally {
            cm.unregisterNetworkCallback(cb);
        }
    }

    /** @return false when nothing at all arrived, so another server can be tried. Throws when the server refused us. */
    private boolean download(int id, Network net, String base, long maxBytes) throws Exception {
        long share = maxBytes / STREAMS, began = System.nanoTime();
        AtomicLong total = new AtomicLong(), first = new AtomicLong();
        AtomicInteger refused = new AtomicInteger();
        AtomicBoolean stop = new AtomicBoolean();
        CountDownLatch done = new CountDownLatch(STREAMS);
        List<HttpURLConnection> conns = new ArrayList<>();
        for (int i = 0; i < STREAMS; i++) {
            URL url = new URL(base != null ? base + share : "https://proof.ovh.net/files/100Mb.dat");
            HttpURLConnection c = (HttpURLConnection) net.openConnection(url);
            c.setConnectTimeout(6000); c.setReadTimeout(6000); c.setUseCaches(false);
            c.setRequestProperty("Accept-Encoding", "identity");
            c.setRequestProperty("User-Agent", "SignalMap3D/1.0");
            if (base == null) c.setRequestProperty("Range", "bytes=" + i * share + "-" + ((i + 1) * share - 1));
            conns.add(c);
            new Thread(() -> {
                try {
                    if (c.getResponseCode() >= 400) { refused.incrementAndGet(); return; }
                    byte[] buf = new byte[32768];
                    long left = share;
                    try (InputStream in = c.getInputStream()) {
                        int n;
                        while (!stop.get() && left > 0 && (n = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) {
                            first.compareAndSet(0, System.nanoTime());
                            total.addAndGet(n); left -= n;
                        }
                    }
                } catch (Exception ignored) {
                } finally { done.countDown(); }
            }, "speed-" + i).start();
        }
        List<long[]> marks = new ArrayList<>(); // {nanoseconds since the first byte, bytes so far}
        long lastSent = 0;
        while (true) {
            boolean finished = done.await(40, TimeUnit.MILLISECONDS);
            long now = System.nanoTime(), f = first.get();
            if (f != 0) {
                long dt = now - f, b = total.get();
                marks.add(new long[]{dt, b});
                if (now - lastSent > 250_000_000L && dt > 100_000_000L) { lastSent = now; send(id, "progress", b * 1e3 / dt, b, 0, ""); }
                if (dt > MAX_MS * 1_000_000L) break;
            } else if (now - began > FIRST_BYTE_MS * 1_000_000L) break;
            if (finished) break;
        }
        stop.set(true);
        for (HttpURLConnection c : conns) { new Thread(c::disconnect).start(); }
        long bytes = total.get();
        if (bytes == 0) {
            if (refused.get() > 0 && base == null) throw new IllegalStateException("server refused");
            return false;
        }
        send(id, "done", rate(marks), bytes, (first.get() - began) / 1_000_000, "");
        return true;
    }

    /** Megabytes per second over the steady middle: skips the slow start and the tail when streams run out. */
    private static double rate(List<long[]> m) {
        long[] end = m.get(m.size() - 1);
        long[] a = null, b = null;
        for (long[] p : m) {
            if (a == null && p[1] >= end[1] * 0.2) a = p;
            if (b == null && p[1] >= end[1] * 0.9) b = p;
        }
        if (a != null && b != null && b[0] - a[0] >= 150_000_000L && b[1] > a[1]) return (b[1] - a[1]) * 1e3 / (b[0] - a[0]);
        return end[1] * 1e3 / Math.max(end[0], 40_000_000L);
    }

    private void send(int id, String state, double mb, long bytes, long ms, String msg) {
        JSONObject o = new JSONObject();
        try { o.put("id", id); o.put("state", state); o.put("mb", Math.round(mb * 1000) / 1000.0); o.put("bytes", bytes); o.put("ms", ms); o.put("msg", msg); } catch (Exception ignored) { }
        listener.onResult(o.toString());
    }
}
