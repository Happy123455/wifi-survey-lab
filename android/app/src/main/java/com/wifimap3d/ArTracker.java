package com.wifimap3d;

import android.app.Activity;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;

import com.google.ar.core.Camera;
import com.google.ar.core.Config;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.DepthPoint;
import com.google.ar.core.Frame;
import com.google.ar.core.HitResult;
import com.google.ar.core.Plane;
import com.google.ar.core.Point;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.Trackable;
import com.google.ar.core.TrackingState;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.Locale;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Runs an ARCore session, draws the camera into a small preview and reports the phone's pose
 * (position, facing direction, floor height) to the web page about 10 times a second.
 */
class ArTracker implements GLSurfaceView.Renderer {
    interface Listener { void onPose(String json); }
    interface PhotoListener { void onPhoto(int w, int h, ByteBuffer rgba); }

    private final Activity activity;
    private final Listener listener;
    volatile Session session;
    private int texId = -1, prog, aPos, aUv, uTex, uCross, uSize;
    /** Draw an aiming crosshair in the middle of the preview (used when marking room corners). */
    volatile boolean crosshair;
    /** Point measuring: also report what the crosshair hits, on any surface. */
    volatile boolean survey, precision;
    final SurveyFrame frame;
    private long lastFrame;
    private volatile PhotoListener photo;
    private final FloatBuffer quad = floats(new float[]{-1, -1, 1, -1, -1, 1, 1, 1});
    private final FloatBuffer uv = floats(new float[8]);
    private int viewW, viewH;
    private boolean geometryDirty = true;
    private long lastSent;

    ArTracker(Activity a, SurveyPins pins, Listener l) {
        activity = a; listener = l; frame = new SurveyFrame(pins);
    }

    /** Must be called with a resumed-capable session, before the GL view resumes. */
    void attach(Session s) {
        Config c = new Config(s);
        c.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL);
        // Wait for new camera exposures instead of polling at the display refresh rate.
        c.setUpdateMode(survey ? Config.UpdateMode.BLOCKING : Config.UpdateMode.LATEST_CAMERA_IMAGE);
        c.setFocusMode(Config.FocusMode.AUTO);
        c.setLightEstimationMode(Config.LightEstimationMode.DISABLED);
        if (survey && s.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) c.setDepthMode(Config.DepthMode.AUTOMATIC);
        s.configure(c);
        session = s;
        geometryDirty = true;
    }

    void detach() { frame.reset(); lastFrame = 0; session = null; photo = null; }

    /** Copies the next camera picture (upright, same framing as the preview) without disturbing tracking. */
    void takePhoto(PhotoListener l) { photo = l; }

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0.1f, 0.1f, 0.1f, 1f);
        int[] t = new int[1];
        GLES20.glGenTextures(1, t, 0);
        texId = t[0];
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texId);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        String vs = "attribute vec4 aPos; attribute vec2 aUv; varying vec2 vUv; void main(){ gl_Position = aPos; vUv = aUv; }";
        String fs = "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying vec2 vUv; uniform samplerExternalOES uTex; uniform float uCross; uniform vec2 uSize;\n"
                + "void main(){ vec4 c = texture2D(uTex, vUv);\n"
                + " if (uCross > 0.5) { vec2 d = abs(gl_FragCoord.xy - uSize * 0.5); float r = length(gl_FragCoord.xy - uSize * 0.5);\n"
                + "  float arm = uSize.x * 0.06; bool line = (d.x < 1.5 && d.y > 6.0 && d.y < arm) || (d.y < 1.5 && d.x > 6.0 && d.x < arm);\n"
                + "  bool edge = (d.x < 3.5 && d.y > 4.0 && d.y < arm + 2.0) || (d.y < 3.5 && d.x > 4.0 && d.x < arm + 2.0) || r < 3.5;\n"
                + "  if (line || r < 2.0) c = vec4(1.0, 0.86, 0.2, 1.0); else if (edge) c = vec4(0.0, 0.0, 0.0, 1.0); }\n"
                + " gl_FragColor = c; }";
        prog = GLES20.glCreateProgram();
        GLES20.glAttachShader(prog, shader(GLES20.GL_VERTEX_SHADER, vs));
        GLES20.glAttachShader(prog, shader(GLES20.GL_FRAGMENT_SHADER, fs));
        GLES20.glLinkProgram(prog);
        aPos = GLES20.glGetAttribLocation(prog, "aPos");
        aUv = GLES20.glGetAttribLocation(prog, "aUv");
        uTex = GLES20.glGetUniformLocation(prog, "uTex");
        uCross = GLES20.glGetUniformLocation(prog, "uCross");
        uSize = GLES20.glGetUniformLocation(prog, "uSize");
        geometryDirty = true;
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int w, int h) {
        GLES20.glViewport(0, 0, w, h);
        viewW = w; viewH = h; geometryDirty = true;
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        Session s = session;
        if (s == null || texId < 0) return;
        try {
            if (geometryDirty && viewW > 0) {
                int rot = activity.getWindowManager().getDefaultDisplay().getRotation();
                s.setDisplayGeometry(rot, viewW, viewH);
                geometryDirty = false;
            }
            s.setCameraTextureName(texId);
            Frame f = s.update();
            if (viewW > 1 && viewH > 1) drawBackground(f, viewW, viewH, crosshair);
            PhotoListener ph = photo;
            if (ph != null && f.getTimestamp() != 0 && viewW > 8) { photo = null; capture(f, ph); }
            long now = System.currentTimeMillis();
            if (now - lastSent >= (precision ? 50 : 100)) {
                // LATEST_CAMERA_IMAGE can return the same camera exposure more than once.
                if (precision && f.getTimestamp() != 0 && f.getTimestamp() == lastFrame) return;
                lastFrame = f.getTimestamp();
                String json = poseJson(s, f);
                lastSent = now;
                listener.onPose(json);
            }
        } catch (Throwable e) {
            long now = System.currentTimeMillis();
            if (now - lastSent >= 500) { lastSent = now; listener.onPose("{\"tracking\":\"ERROR\",\"reason\":" + org.json.JSONObject.quote(e.toString()) + "}"); }
        }
    }

    private void capture(Frame f, PhotoListener ph) {
        int w = 1080, h = Math.min(2400, Math.round(1080f * viewH / viewW));
        int[] fb = new int[1], tx = new int[1];
        GLES20.glGenFramebuffers(1, fb, 0); GLES20.glGenTextures(1, tx, 0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tx[0]);
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fb[0]);
        GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, tx[0], 0);
        ByteBuffer px = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder());
        GLES20.glViewport(0, 0, w, h);
        drawBackground(f, w, h, false);
        GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, px);
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
        GLES20.glDeleteFramebuffers(1, fb, 0); GLES20.glDeleteTextures(1, tx, 0);
        GLES20.glViewport(0, 0, viewW, viewH);
        px.position(0);
        ph.onPhoto(w, h, px);
    }

    private void drawBackground(Frame f, int w, int h, boolean cross) {
        if (f.hasDisplayGeometryChanged()) {
            quad.position(0); uv.position(0);
            f.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, quad, Coordinates2d.TEXTURE_NORMALIZED, uv);
        }
        if (f.getTimestamp() == 0) return;
        quad.position(0); uv.position(0);
        GLES20.glDisable(GLES20.GL_DEPTH_TEST);
        GLES20.glUseProgram(prog);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texId);
        GLES20.glUniform1i(uTex, 0);
        GLES20.glUniform1f(uCross, cross ? 1f : 0f);
        GLES20.glUniform2f(uSize, w, h);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad);
        GLES20.glVertexAttribPointer(aUv, 2, GLES20.GL_FLOAT, false, 0, uv);
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glEnableVertexAttribArray(aUv);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glDisableVertexAttribArray(aPos);
        GLES20.glDisableVertexAttribArray(aUv);
    }

    private String poseJson(Session s, Frame f) {
        Camera cam = f.getCamera();
        TrackingState ts = cam.getTrackingState();
        if (ts != TrackingState.TRACKING) {
            if (precision) frame.lost();
            return "{\"tracking\":\"" + ts.name() + "\",\"reason\":\"" + cam.getTrackingFailureReason().name() + "\"}";
        }
        Pose correction = precision ? frame.update(s, f, cam, System.currentTimeMillis()) : Pose.IDENTITY;
        Pose p = correction.compose(cam.getDisplayOrientedPose());
        float[] z = p.getZAxis(), y = p.getYAxis();
        // Facing direction on the floor: where the camera looks, plus the top of the screen
        // (which takes over when the phone is held flat, looking down).
        float fx = -z[0] + y[0], fz = -z[2] + y[2];
        // Where the middle of the screen points (for aiming at room corners).
        // Floor = lowest upward-facing plane that is below the phone.
        Float floor = null;
        if (!survey) for (Plane pl : s.getAllTrackables(Plane.class)) {
            if (pl.getTrackingState() != TrackingState.TRACKING || pl.getSubsumedBy() != null) continue;
            if (pl.getType() != Plane.Type.HORIZONTAL_UPWARD_FACING) continue;
            float py = correction.compose(pl.getCenterPose()).ty();
            if (py < p.ty() - 0.2f && (floor == null || py < floor)) floor = py;
        }
        String extra = "";
        if (survey) {
            // which way the top of the phone points, to find the spot under its bottom edge
            extra = String.format(Locale.US, ",\"ux\":%.4f,\"uy\":%.4f,\"uz\":%.4f", y[0], y[1], y[2]);
            if (precision) extra += frame.status();
            if (viewW > 8 && crosshair) for (HitResult h : f.hitTest(viewW / 2f, viewH / 2f)) {
                Trackable t = h.getTrackable();
                boolean ok = t instanceof DepthPoint || (t instanceof Plane && ((Plane) t).isPoseInPolygon(h.getHitPose()))
                        || (t instanceof Point && ((Point) t).getOrientationMode() == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL);
                if (!ok) continue;
                Pose q = correction.compose(h.getHitPose());
                extra += String.format(Locale.US, ",\"hit\":[%.4f,%.4f,%.4f]", q.tx(), q.ty(), q.tz());
                break;
            }
        }
        return String.format(Locale.US, "{\"tracking\":\"TRACKING\",\"x\":%.4f,\"y\":%.4f,\"z\":%.4f,\"fx\":%.3f,\"fz\":%.3f,\"dx\":%.4f,\"dy\":%.4f,\"dz\":%.4f,\"floor\":%s,\"t\":%d" + extra + "}",
                p.tx(), p.ty(), p.tz(), fx, fz, -z[0], -z[1], -z[2], floor == null ? "null" : String.format(Locale.US, "%.3f", floor), System.currentTimeMillis());
    }

    private static int shader(int type, String src) {
        int s = GLES20.glCreateShader(type);
        GLES20.glShaderSource(s, src);
        GLES20.glCompileShader(s);
        return s;
    }

    private static FloatBuffer floats(float[] a) {
        FloatBuffer b = ByteBuffer.allocateDirect(a.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        b.put(a).position(0);
        return b;
    }
}
