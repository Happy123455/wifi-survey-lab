package com.wifimap3d;

import android.opengl.Matrix;

import com.google.ar.core.Anchor;
import com.google.ar.core.Camera;
import com.google.ar.core.Frame;
import com.google.ar.core.PointCloud;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Operated by the GL thread. ARCore's world coordinates can be revised on
 * each update. Keep the survey in a nearby anchor's frame, preserving gravity.
 * Individual point pins are visual guides only, never extra measurements. */
final class SurveyFrame {
    private Anchor origin;
    private Pose fixed;
    private Pose transform = Pose.IDENTITY;
    private final Map<String, Anchor> pins = new LinkedHashMap<>();
    private int features = -1;
    private long cloudAt;
    private int epoch;
    private boolean interrupted;
    private final SurveyPins overlay;

    SurveyFrame(SurveyPins overlay) { this.overlay = overlay; }

    void reset() {
        if (origin != null) origin.detach();
        origin = null;
        transform = Pose.IDENTITY;
        for (Anchor a : pins.values()) a.detach();
        pins.clear();
        features = -1;
        cloudAt = 0;
        epoch = 0;
        interrupted = false;
        overlay.show(java.util.Collections.emptyList());
    }

    void lost() {
        if (!interrupted) {
            epoch++;
            interrupted = true;
            overlay.show(java.util.Collections.emptyList());
        }
    }

    private static double yaw(Pose p) {
        float[] z = p.getZAxis();
        return Math.atan2(z[0], z[2]);
    }

    private static float distance(Pose a, Pose b) {
        return (float)Math.hypot(Math.hypot(a.tx()-b.tx(), a.tz()-b.tz()), a.ty()-b.ty());
    }

    Pose update(Session s, Frame f, Camera camera, long now) {
        Pose live = camera.getDisplayOrientedPose();
        if (origin != null && origin.getTrackingState() != TrackingState.TRACKING) {
            lost();
            origin.detach();
            origin = null;
        }
        if (origin != null) {
            Pose raw = origin.getPose();
            double half = (yaw(fixed) - yaw(raw)) / 2;
            Pose rotation = Pose.makeRotation(0, (float)Math.sin(half), 0, (float)Math.cos(half));
            transform = fixed.extractTranslation().compose(rotation).compose(raw.extractTranslation().inverse());
            if (distance(raw, live) > 4f) {
                origin.detach();
                origin = null;
            }
        }
        if (origin == null) {
            Pose at = live.extractTranslation();
            try {
                origin = s.createAnchor(at);
                fixed = transform.compose(at);
            } catch (RuntimeException unavailable) {
                lost();
                return transform;
            }
        }
        interrupted = false;
        if (now - cloudAt >= 250) {
            cloudAt = now;
            try (PointCloud cloud = f.acquirePointCloud()) {
                features = cloud.getPoints().remaining() / 4;
            } catch (RuntimeException unavailable) { features = -1; }
        }
        if (!pins.isEmpty()) project(camera, live);
        return transform;
    }

    String status() {
        return ",\"anchored\":" + (origin != null && !interrupted)
                + ",\"epoch\":" + epoch + ",\"features\":" + features;
    }

    void pin(Session s, String name, float x, float y, float z) {
        remove(name);
        if (s == null || interrupted || origin == null || !name.matches("P[0-9]{1,6}")) return;
        Pose raw = transform.inverse().compose(Pose.makeTranslation(x, y, z));
        try {
            if (pins.size() >= 6) remove(pins.keySet().iterator().next());
            pins.put(name, s.createAnchor(raw));
        } catch (RuntimeException unavailable) {
            // A failed guide must not affect the survey or disable tracking.
        }
    }

    void remove(String name) {
        Anchor old = pins.remove(name);
        if (old != null) old.detach();
        if (pins.isEmpty()) overlay.show(java.util.Collections.emptyList());
    }

    private void project(Camera camera, Pose live) {
        float[] view = new float[16], projection = new float[16], vp = new float[16], out = new float[4];
        camera.getViewMatrix(view, 0);
        camera.getProjectionMatrix(projection, 0, .04f, 10f);
        Matrix.multiplyMM(vp, 0, projection, 0, view, 0);
        List<SurveyPins.Pin> visible = new ArrayList<>();
        for (Map.Entry<String, Anchor> e : pins.entrySet()) {
            if (e.getValue().getTrackingState() != TrackingState.TRACKING) continue;
            Pose p = e.getValue().getPose();
            if (distance(p, live) > 6f) continue;
            Matrix.multiplyMV(out, 0, vp, 0, new float[]{p.tx(), p.ty(), p.tz(), 1}, 0);
            if (out[3] <= .04f || Math.abs(out[0]) > out[3] || Math.abs(out[1]) > out[3]) continue;
            visible.add(new SurveyPins.Pin(e.getKey(), (1 + out[0]/out[3])/2, (1 - out[1]/out[3])/2));
        }
        overlay.show(visible);
    }
}
