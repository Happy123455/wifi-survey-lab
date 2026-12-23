package com.wifimap3d;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;

import java.util.Locale;

/** Air pressure (hPa), averaged and sent about 4 times a second. 0.12 hPa is about 1 metre of height. */
class Barometer implements SensorEventListener {
    interface Listener { void onPressure(String json); }

    private final SensorManager sm;
    private final Listener listener;
    private double sum;
    private int n;
    private long lastSent;

    Barometer(Context c, Listener l) { sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE); listener = l; }

    void start() {
        Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
        if (s == null) { listener.onPressure("{\"none\":true}"); return; }
        sm.unregisterListener(this);
        sm.registerListener(this, s, 40_000);
    }

    void stop() { if (sm != null) sm.unregisterListener(this); sum = 0; n = 0; }

    @Override
    public void onSensorChanged(SensorEvent e) {
        sum += e.values[0]; n++;
        long now = System.currentTimeMillis();
        if (now - lastSent < 250) return;
        lastSent = now;
        listener.onPressure(String.format(Locale.US, "{\"p\":%.4f}", sum / n));
        sum = 0; n = 0;
    }

    @Override public void onAccuracyChanged(Sensor s, int a) { }
}
