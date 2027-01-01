package at.fmajcen.laufwerk;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.util.List;

/**
 * Home-screen widget with the + buttons: one row per goal that is filled bit by
 * bit. Once-a-day checks and minutes are not here, see DailyReminders.rows.
 *
 * It reads DailyReminders, not the app's widget snapshot, because that is where
 * the taps are kept: a tap shows at once, with the app closed, and the count
 * starts from zero on a new day without the app being opened.
 */
public class LogWidget extends AppWidgetProvider {

    private static final int ROW_MIN_DP = 40;
    private static final int HEADER_DP = 26;
    private static final int PADDING_DP = 12;
    /** taller than this a button stops looking like one */
    private static final int BUTTON_MAX_DP = 44;
    /** the tick on a finished ring, as in the app */
    private static final int TICK = Color.parseColor("#14130F");

    private static final int[] BUTTONS = {R.id.log_btn1, R.id.log_btn2};
    private static final int[] BUTTON_BGS = {R.id.log_btn1_bg, R.id.log_btn2_bg};
    private static final int[] BUTTON_TEXTS = {R.id.log_btn1_text, R.id.log_btn2_text};

    static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        if (mgr == null) return;
        for (int id : mgr.getAppWidgetIds(new ComponentName(context, LogWidget.class))) {
            render(context, mgr, id);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(context, mgr, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, Bundle newOptions) {
        render(context, mgr, id);
    }

    private static void render(Context ctx, AppWidgetManager mgr, int widgetId) {
        List<DailyReminders.Row> rows = DailyReminders.rows(ctx);
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_log);
        views.setOnClickPendingIntent(R.id.log_root, DailyReminders.openIntent(ctx, 7, "daily"));
        views.removeAllViews(R.id.log_rows);

        // a single row is small enough to do without the line above it
        int height = heightDp(ctx, mgr, widgetId);
        boolean header = height >= PADDING_DP + HEADER_DP + ROW_MIN_DP;
        int space = height - PADDING_DP - (header ? HEADER_DP : 0);
        int shown = Math.min(rows.size(), Math.max(1, space / ROW_MIN_DP));

        int done = 0;
        for (DailyReminders.Row r : rows) if (r.done) done++;
        String title = rows.isEmpty() ? "No goals with + buttons yet. Tap to add one."
                // not "all done": a check or the meditation may still be open
                : done == rows.size() ? "All reps done today" : done + " of " + rows.size() + " done today";
        if (shown < rows.size()) title += " · " + (rows.size() - shown) + " more in the app";
        views.setViewVisibility(R.id.log_header, header || rows.isEmpty() ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.log_title, title);

        String undo = DailyReminders.undoLabel(ctx);
        views.setViewVisibility(R.id.log_undo, undo != null ? View.VISIBLE : View.GONE);
        if (undo != null) {
            // the amount says which tap it takes back; the name would not fit
            views.setTextViewText(R.id.log_undo, "Undo " + undo.split(" ")[0]);
            views.setContentDescription(R.id.log_undo, "Undo " + undo);
            views.setOnClickPendingIntent(R.id.log_undo, DailyReminders.undoIntent(ctx));
        }

        int buttonDp = Math.min(BUTTON_MAX_DP, shown > 0 ? space / shown - 4 : BUTTON_MAX_DP);
        for (int i = 0; i < shown; i++) views.addView(R.id.log_rows, row(ctx, rows.get(i), buttonDp));
        mgr.updateAppWidget(widgetId, views);
    }

    private static RemoteViews row(Context ctx, DailyReminders.Row r, int buttonDp) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_log_row);
        v.setImageViewBitmap(R.id.log_ring, ring(ctx, r));
        v.setTextViewText(R.id.log_name, r.name);
        v.setTextViewText(R.id.log_count,
                r.done ? r.amount + " " + r.unit : r.amount + " of " + r.target + " " + r.unit);

        for (int i = 0; i < BUTTONS.length; i++) {
            boolean on = i < r.steps.length;
            v.setViewVisibility(BUTTONS[i], on ? View.VISIBLE : View.GONE);
            if (!on) continue;
            // before Android 12 they keep the fixed height from the layout
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                v.setViewLayoutHeight(BUTTONS[i], buttonDp, TypedValue.COMPLEX_UNIT_DIP);
            }
            v.setInt(BUTTON_BGS[i], "setColorFilter", r.color);
            v.setInt(BUTTON_BGS[i], "setImageAlpha", 76);
            v.setTextViewText(BUTTON_TEXTS[i], "+" + r.steps[i]);
            v.setContentDescription(BUTTONS[i], "Add " + r.steps[i] + ", " + r.name);
            v.setOnClickPendingIntent(BUTTONS[i],
                    DailyReminders.addIntent(ctx, r.id, r.steps[i], DailyReminders.SRC_WIDGET));
        }
        return v;
    }

    /** Same ring as in the app: fills as it is logged, a ticked disc when done. */
    static Bitmap ring(Context ctx, DailyReminders.Row r) {
        float d = ctx.getResources().getDisplayMetrics().density;
        int size = Math.max(1, Math.round(24 * d));
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float u = size / 24f;
        p.setColor(r.color);
        if (r.done) {
            c.drawCircle(12 * u, 12 * u, 12 * u, p);
            Path tick = new Path();
            tick.moveTo(7.4f * u, 12.4f * u);
            tick.lineTo(10.6f * u, 15.6f * u);
            tick.lineTo(16.8f * u, 9f * u);
            p.setColor(TICK);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.6f * u);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeJoin(Paint.Join.ROUND);
            c.drawPath(tick, p);
            return bmp;
        }
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2.8f * u);
        RectF box = new RectF(1.4f * u, 1.4f * u, 22.6f * u, 22.6f * u);
        p.setAlpha(80);
        c.drawOval(box, p);
        if (r.amount > 0) {
            p.setAlpha(255);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawArc(box, -90, 360f * Math.min(1f, r.amount / (float) r.target), false, p);
        }
        return bmp;
    }

    /** The widget's height now; the options give a range, see ReadinessWidget. */
    private static int heightDp(Context ctx, AppWidgetManager mgr, int id) {
        Bundle o = mgr.getAppWidgetOptions(id);
        boolean landscape =
                ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int h = o.getInt(landscape
                ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
                : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return h > 0 ? h : 110;
    }
}
