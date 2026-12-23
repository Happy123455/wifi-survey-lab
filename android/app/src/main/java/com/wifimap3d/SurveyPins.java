package com.wifimap3d;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.View;
import java.util.List;

/** Transparent sibling of the camera surface, sharing its bounds. */
final class SurveyPins extends View {
    static final class Pin {
        final String label;
        final float x, y;
        Pin(String label, float x, float y) { this.label = label; this.x = x; this.y = y; }
    }
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private volatile List<Pin> pins = java.util.Collections.emptyList();
    private final float unit;

    SurveyPins(Context context) {
        super(context);
        unit = getResources().getDisplayMetrics().density;
        paint.setTextSize(11 * unit);
        paint.setFakeBoldText(true);
        paint.setTextAlign(Paint.Align.CENTER);
    }

    void show(List<Pin> current) {
        if (current.isEmpty() && pins.isEmpty()) return;
        pins = current;
        postInvalidateOnAnimation();
    }

    @Override protected void onDraw(Canvas c) {
        for (Pin p : pins) {
            float x = p.x * getWidth(), y = p.y * getHeight();
            float w = paint.measureText(p.label) / 2 + 5 * unit;
            float u = Math.max(w, Math.min(x, getWidth() - w));
            float v = y < 30 * unit ? y + 20 * unit : y - 20 * unit;
            paint.setColor(0xED063832);
            c.drawRoundRect(u-w, v-9*unit, u+w, v+9*unit, 6*unit, 6*unit, paint);
            c.drawCircle(x, y, 6*unit, paint);
            paint.setColor(0xFFD0FA87);
            c.drawText(p.label, u, v + 4*unit, paint);
            c.drawCircle(x, y, 4*unit, paint);
            paint.setColor(0xFF063832);
            c.drawCircle(x, y, 1.5f*unit, paint);
        }
    }
}
