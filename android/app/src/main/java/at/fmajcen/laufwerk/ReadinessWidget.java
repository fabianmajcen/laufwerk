package at.fmajcen.laufwerk;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home-screen widget: the training week, Mon to Sun.
 *
 * The whole thing is one bitmap drawn at the widget's ACTUAL pixel size, read
 * from the AppWidgetManager options. That is what keeps it honest in a single
 * home-screen cell: a fixed-size bitmap stretched with fitXY either distorted
 * or left dead space, and RemoteViews cannot measure text for us. Drawing to
 * the real size also lets the extras (counters) appear only when the user has
 * actually made the widget tall enough for them.
 */
public class ReadinessWidget extends AppWidgetProvider {

    // The card gradient behind us is #232322 -> #161615, so tiles have to sit
    // clearly above that or the grid disappears (they did, at #1F1F1E).
    private static final int TILE_BG = Color.parseColor("#332F2C");
    private static final int TILE_BG_TODAY = Color.parseColor("#3D3833");
    private static final int INK = Color.parseColor("#FFFFFF");
    private static final int INK2 = Color.parseColor("#C3C2B7");
    private static final int REST_PLANNED = Color.parseColor("#9C9A93");
    private static final int REST_IMPLIED = Color.parseColor("#57544E");
    private static final int RUN_FILL = Color.parseColor("#4E96EE");
    /** workouts, matching the violet the app uses for calisthenics */
    private static final int CALI_FILL = Color.parseColor("#A89DF0");
    /** unfilled part of a progress bar */
    private static final int TRACK = Color.parseColor("#3A3733");

    private static final String[] WEEKDAYS = {"Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"};
    /** knocked out of a done stamp, so the mark colour carries the identity */
    private static final int STAMP_INK = Color.parseColor("#14130F");
    /** the run figure is narrower in its viewBox than the dumbbell, so it needs
     *  to be drawn larger to look the same weight beside it */
    private static final float RUN_GLYPH_BOOST = 1.34f;

    /** Everything one draw needs, parsed once from the app's snapshot. */
    private static final class Snap {
        JSONArray days;
        int runsDone = 0, runsPlanned = 2, caliDone = 0, caliPlanned = 3;
        String km;
        int score = -1;
        String verdict;
        int verdictColor = INK2;
        /** workouts switched on in the app: their stamps and their bar */
        boolean caliOn = true;
        /** today's daily challenges, in dot order; null when there are none */
        int[] dailyColors;
        boolean[] dailyDone;
        /** days since the snapshot was written; readiness is that old */
        int age = 0;

        int dailyDoneCount() {
            int n = 0;
            if (dailyDone != null) for (boolean b : dailyDone) if (b) n++;
            return n;
        }
    }

    /** Both providers, since one payload feeds both. */
    public static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        for (int id : mgr.getAppWidgetIds(new ComponentName(context, ReadinessWidget.class))) {
            render(context, mgr, id, false);
        }
        for (int id : mgr.getAppWidgetIds(new ComponentName(context, WeekWidget.class))) {
            render(context, mgr, id, true);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) {
            render(context, mgr, id, false);
        }
    }

    /** Resizing changes what fits, so redraw at the new size. */
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, Bundle newOptions) {
        render(context, mgr, id, false);
    }

    private static Snap parse(Context context, String raw) {
        Snap s = new Snap();
        if (raw == null) return s;
        try {
            JSONObject data = new JSONObject(raw);
            // move "today" to the real today and lay notification Done taps on top
            s.age = WidgetRollover.apply(context, data);
            s.days = data.optJSONArray("days");
            s.runsDone = data.optInt("done", 0);
            s.runsPlanned = Math.max(1, data.optInt("planned", 2));
            s.caliDone = data.optInt("caliDone", 0);
            s.caliPlanned = Math.max(1, data.optInt("caliPlanned", 3));
            s.km = data.optString("km", null);
            s.score = data.optInt("score", -1);
            s.verdict = data.optString("verdict", null);
            s.caliOn = data.optBoolean("caliOn", true);
            try {
                s.verdictColor = Color.parseColor(data.optString("color", "#C3C2B7"));
            } catch (Exception ignored2) {
                s.verdictColor = INK2;
            }
            JSONObject daily = data.optJSONObject("daily");
            JSONArray items = daily != null ? daily.optJSONArray("items") : null;
            if (items != null && items.length() > 0) {
                s.dailyColors = new int[items.length()];
                s.dailyDone = new boolean[items.length()];
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    int color = INK2;
                    try {
                        if (it != null) color = Color.parseColor(it.optString("c", "#C3C2B7"));
                    } catch (Exception ignored3) {
                        // keep the neutral ink
                    }
                    s.dailyColors[i] = color;
                    s.dailyDone[i] = it != null && it.optBoolean("done", false);
                }
            }
        } catch (Exception ignored) {
            // fall through and draw an empty week rather than nothing
        }
        return s;
    }

    /** @param twoLine the taller variant: readiness and progress bars on top,
     *                 the week underneath. False is the one-cell week-only one. */
    static void render(Context context, AppWidgetManager mgr, int id, boolean twoLine) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_readiness);
        float density = context.getResources().getDisplayMetrics().density;

        SharedPreferences prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        Snap snap = parse(context, prefs.getString("widgetData", null));

        // The widget's real size, in dp. The four OPTION_* values are a RANGE, not
        // a size: portrait shows the narrow-but-tall end (MIN_WIDTH, MAX_HEIGHT)
        // and landscape the wide-but-short end. Reading MIN_HEIGHT in portrait
        // gave a bitmap far shorter than the view, which is what left a third of
        // the widget as dead space under the calendar.
        Bundle opts = mgr.getAppWidgetOptions(id);
        boolean portrait =
                context.getResources().getConfiguration().orientation != Configuration.ORIENTATION_LANDSCAPE;
        int wRaw = opts.getInt(portrait
                ? AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH
                : AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0);
        int hRaw = opts.getInt(portrait
                ? AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT
                : AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        // a launcher that reports only the other end of the range still works
        if (wRaw <= 0) wRaw = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250);
        if (hRaw <= 0) hRaw = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, twoLine ? 110 : 56);
        int wDp = clamp(wRaw, 120, 640);
        int hDp = clamp(hRaw, 40, 400);

        views.setImageViewBitmap(R.id.widget_days, draw(context, density, wDp, hDp, snap, twoLine));

        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            // the widget mirrors the Today tab, so that is where a tap lands,
            // with the challenges in view when there are any
            launch.putExtra(DailyReminders.EXTRA_OPEN, snap.dailyColors != null ? "daily" : "today");
            PendingIntent pi = PendingIntent.getActivity(
                    context, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            views.setOnClickPendingIntent(R.id.widget_root, pi);
        }
        mgr.updateAppWidget(id, views);
    }

    private static int clamp(int v, int lo, int hi) {
        return v < lo ? lo : Math.min(v, hi);
    }

    private static Bitmap draw(Context ctx, float d, int wDp, int hDp, Snap s, boolean twoLine) {
        int w = (int) (wDp * d);
        int h = (int) (hDp * d);
        Bitmap bmp = Bitmap.createBitmap(Math.max(w, 1), Math.max(h, 1), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);

        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setTextAlign(Paint.Align.CENTER);

        // Every measurement below scales with the real widget size. Fixed dp
        // constants looked right at one size and broke at the others: at half
        // width the weekday labels grew wider than their own tiles, and at the
        // 48dp minimum height the tiles ran flush off the bottom edge.
        float padX = Math.min(10 * d, w * 0.035f);
        float padY = Math.min(10 * d, Math.max(4 * d, h * 0.11f));
        float innerW = w - padX * 2;
        float labelH = Math.min(12 * d, h * 0.22f);
        float gapY = Math.min(3 * d, h * 0.05f);

        // Tile geometry first: the calendar is the point of the widget, so it
        // takes what it needs and the top line gets the REST. Sizing the band as
        // a fixed share of the height instead starved the ring and the bars
        // while 50dp of the widget sat empty above and below them.
        float gapX = Math.min(5 * d, innerW * 0.022f);
        float tileW = (innerW - gapX * 6) / 7f;
        // a tile taller than ~1.25x its width stops reading as a tile and starts
        // reading as a stretched pill
        float maxTile = Math.min(tileW * 1.25f, 60 * d);

        // the two-line variant has the bars, so it does not want the compact
        // counters row as well
        boolean withCounters = !twoLine && hDp >= 92;
        float countersH = withCounters ? 18 * d : 0;

        float topH = 0;
        if (twoLine) {
            topH = h - padY * 2 - gapY * 4 - labelH - maxTile;
            topH = Math.max(30 * d, Math.min(topH, 76 * d));
        }

        float avail = h - padY * 2 - topH - (twoLine ? gapY * 3 : 0)
                - labelH - gapY - countersH - (withCounters ? 6 * d : 0);
        // clamp the FLOOR against what is actually available, so a short widget
        // shrinks its tiles instead of overflowing
        float tileH = Math.min(Math.max(avail, Math.min(avail, 18 * d)), maxTile);
        // Whatever is left over after the caps (tileH stops at 68dp) is split
        // above and below instead of all piling up under the calendar.
        float contentH = topH + (twoLine ? gapY * 3 : 0) + labelH + gapY + tileH
                + (withCounters ? 6 * d + countersH : 0);
        float originY = Math.max(padY, (h - contentH) / 2f);
        float gridTop = originY + (twoLine ? topH + gapY * 3 : 0);
        float top = gridTop + labelH + gapY;
        float r = Math.min(10 * d, tileW / 3f);
        // the label must fit its own tile, not just look right at one width
        float labelSize = Math.min(Math.min(11 * d, tileW * 0.52f), labelH * 0.92f);

        // Challenge dots: one row along the bottom of every tile. The band is
        // carved out of the tile, and the stamps get what is left above it.
        int nDots = s.dailyColors != null ? s.dailyColors.length : 0;
        float dot = nDots > 0 ? dotSize(nDots, tileW, d) : 0;
        float dotPadBottom = Math.max(2.5f * d, tileH * 0.09f);
        float dotsBand = nDots > 0 ? dot + dotPadBottom + Math.max(1.5f * d, tileH * 0.05f) : 0;

        for (int i = 0; i < 7; i++) {
            JSONObject day = s.days != null ? s.days.optJSONObject(i) : null;
            float x = padX + i * (tileW + gapX);
            float cx = x + tileW / 2f;
            boolean today = day != null && day.optBoolean("t", false);

            t.setColor(today ? INK : INK2);
            t.setTextSize(labelSize);
            t.setFakeBoldText(today);
            String label = day != null ? day.optString("l", WEEKDAYS[i]) : WEEKDAYS[i];
            c.drawText(label, cx, gridTop + labelH - labelH * 0.16f, t);

            RectF tile = new RectF(x, top, x + tileW, top + tileH);
            p.setStyle(Paint.Style.FILL);
            p.setColor(today ? TILE_BG_TODAY : TILE_BG);
            c.drawRoundRect(tile, r, r, p);
            if (today) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(2 * d);
                p.setColor(RUN_FILL);
                c.drawRoundRect(tile, r, r, p);
                p.setStyle(Paint.Style.FILL);
            }
            if (day == null) continue;
            JSONArray dd = nDots > 0 ? day.optJSONArray("dd") : null;
            if (dd != null && dd.length() > 0) {
                float areaH = tileH - dotsBand;
                drawDayMarks(ctx, c, t, p, day, cx, top + areaH * 0.54f, tileW, areaH, d);
                drawDots(c, p, dd, s.dailyColors, cx, top + tileH - dotPadBottom - dot / 2f, dot, d, today);
            } else {
                drawDayMarks(ctx, c, t, p, day, cx, top + tileH * 0.47f, tileW, tileH, d);
            }
        }

        if (withCounters) {
            drawCounters(ctx, c, t, p, padX, top + tileH + 6 * d, innerW, countersH, d, s);
        }
        if (twoLine) {
            drawTopLine(ctx, c, t, p, padX, originY, innerW, topH, d, s);
        }
        return bmp;
    }

    /** Dot diameter for a row of n challenges, kept inside 80% of the tile. */
    private static float dotSize(int n, float tileW, float d) {
        float row = tileW * 0.80f;
        return Math.min(7.5f * d, row / (n + (n - 1) * 0.45f));
    }

    /** One dot per daily challenge, the same encoding as the stamps: filled
     *  when done, an outline while today is still open, a faint dot for a
     *  missed day, and an empty slot (kept, so columns line up) where the
     *  challenge did not apply yet. */
    private static void drawDots(Canvas c, Paint p, JSONArray dd, int[] colors, float cx, float cy,
                                 float dot, float d, boolean today) {
        int n = colors.length;
        float gap = dot * 0.45f;
        float rowW = n * dot + (n - 1) * gap;
        float x0 = cx - rowW / 2f + dot / 2f;
        for (int k = 0; k < n; k++) {
            int state = dd.optInt(k, -1);
            if (state < 0) continue;
            float x = x0 + k * (dot + gap);
            if (state == 1) {
                p.setStyle(Paint.Style.FILL);
                p.setColor(colors[k]);
                c.drawCircle(x, cy, dot / 2f, p);
            } else if (today) {
                float stroke = Math.max(1.1f * d, dot * 0.2f);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(stroke);
                p.setColor(colors[k]);
                c.drawCircle(x, cy, dot / 2f - stroke / 2f, p);
                p.setStyle(Paint.Style.FILL);
            } else {
                p.setStyle(Paint.Style.FILL);
                p.setColor(REST_IMPLIED);
                c.drawCircle(x, cy, dot / 2f, p);
            }
        }
    }

    /** Marks for one day, stacked and centred. Done is a FILLED stamp with the
     *  letter or run glyph knocked out of it; planned is the same disc as an
     *  outline. Fill versus outline is a shape difference, so unlike the alpha
     *  step it used to be it survives being 30dp wide on a bright screen.
     *  @param tileH the height the marks may use: the whole tile, or what is
     *               left above the challenge dots */
    private static void drawDayMarks(Context ctx, Canvas c, Paint t, Paint p, JSONObject day,
                                     float cx, float cy, float tileW, float tileH, float d) {
        JSONArray done = day.optJSONArray("w");
        JSONArray planned = day.optJSONArray("pw");
        boolean run = day.optBoolean("run", false);
        boolean plannedRun = day.optBoolean("pr", false);

        int nDone = done != null ? done.length() : 0;
        int nPlanned = planned != null ? planned.length() : 0;
        int total = nDone + nPlanned + (run ? 1 : 0) + (plannedRun ? 1 : 0);

        if (total == 0) {
            if (day.optBoolean("rest", false)) {
                p.setColor(day.optBoolean("restPlanned", false) ? REST_PLANNED : REST_IMPLIED);
                float halfW = 7 * d;
                float halfT = 1.5f * d;
                c.drawRoundRect(new RectF(cx - halfW, cy - halfT, cx + halfW, cy + halfT), halfT, halfT, p);
            }
            return;
        }

        float slotH = tileH / total;
        float disc = Math.min(Math.min(tileW * 0.94f, slotH * 0.88f), 38 * d);
        float startY = cy - (total - 1) * slotH / 2f;
        int idx = 0;

        for (int i = 0; i < nDone; i++, idx++) {
            stamp(ctx, c, t, p, planColor(done.optString(i, "?")), done.optString(i, "?"),
                    cx, startY + idx * slotH, disc, true, d);
        }
        if (run) {
            stamp(ctx, c, t, p, RUN_FILL, null, cx, startY + idx * slotH, disc, true, d);
            idx++;
        }
        for (int i = 0; i < nPlanned; i++, idx++) {
            stamp(ctx, c, t, p, planColor(planned.optString(i, "?")), planned.optString(i, "?"),
                    cx, startY + idx * slotH, disc, false, d);
        }
        if (plannedRun) {
            stamp(ctx, c, t, p, RUN_FILL, null, cx, startY + idx * slotH, disc, false, d);
        }
    }

    /** One mark. `letter` null means draw the run glyph instead. */
    private static void stamp(Context ctx, Canvas c, Paint t, Paint p, int color, String letter,
                              float cx, float cy, float disc, boolean isDone, float d) {
        if (isDone) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(color);
            c.drawCircle(cx, cy, disc / 2f, p);
        } else {
            float stroke = Math.max(1.2f * d, disc * 0.075f);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(stroke);
            p.setColor(color);
            // dashes fragment into noise on a small disc, and the encoding is
            // fill versus outline; below that size keep the ring, drop the dash
            if (disc >= 16 * d) {
                float dash = (float) (Math.PI * disc / 14.0);
                p.setPathEffect(new DashPathEffect(new float[]{dash, dash}, 0));
            }
            c.drawCircle(cx, cy, disc / 2f - stroke / 2f, p);
            p.setPathEffect(null);
            p.setStyle(Paint.Style.FILL);
        }

        int ink = isDone ? STAMP_INK : color;
        if (letter != null) {
            t.setColor(ink);
            t.setTextSize(disc * 0.66f);
            t.setFakeBoldText(true);
            Paint.FontMetrics fm = t.getFontMetrics();
            c.drawText(letter, cx, cy - (fm.ascent + fm.descent) / 2f, t);
        } else {
            drawRunGlyph(ctx, c, cx, cy, disc * 0.70f, ink);
        }
    }

    private static void drawRunGlyph(Context ctx, Canvas c, float cx, float cy, float size, int color) {
        Drawable run = androidx.core.content.ContextCompat.getDrawable(ctx, R.drawable.ic_run);
        if (run == null) return;
        int sz = (int) size;
        run.setBounds((int) (cx - sz / 2f), (int) (cy - sz / 2f), (int) (cx + sz / 2f), (int) (cy + sz / 2f));
        run.setTint(color);
        run.setAlpha(255);
        run.draw(c);
    }

    /** The two-line variant's first line: the readiness ring on the left, then
     *  the two progress bars SIDE BY SIDE, exactly as the app's week card
     *  arranges them. Stacking them was what forced a tall band and left the
     *  calendar squeezed into stretched pills underneath. The second bar is
     *  today's challenges when there are any, else the week's workouts. */
    private static void drawTopLine(Context ctx, Canvas c, Paint t, Paint p, float x, float y,
                                    float innerW, float topH, float d, Snap s) {
        float barsX = x;
        float barsW = innerW;
        // bars default to the whole band; with a ring present they align to it
        float barsY = y;
        float barsH = topH;

        if (s.score >= 0) {
            // a snapshot from an earlier day carries that day's readiness: still
            // shown, but faded and labelled with its age instead of a verdict
            String word = s.age == 0 ? s.verdict : s.age == 1 ? "yesterday" : s.age + " days ago";
            float wordH = Math.min(13 * d, topH * 0.22f);
            float ringD = Math.max(18 * d, Math.min(topH - wordH - 2 * d, 68 * d));

            t.setTextAlign(Paint.Align.CENTER);
            t.setFakeBoldText(false);
            t.setTextSize(wordH);
            float wordW = word != null && word.length() > 0 ? t.measureText(word) : 0;

            // The ring is centred in a column as wide as the WIDER of the ring and
            // the verdict word. Centring the word on the ring instead let a long
            // verdict ("Easy only") hang off the left edge past the padding, and
            // this is also what shifts the ring right of the raw left margin.
            float colW = Math.max(ringD, wordW);
            // a small inset so the block is not flush against the widget margin
            float colX = x + 6 * d;
            float ringX = colX + (colW - ringD) / 2f;

            // 0.9, not 1.0: the arc has a 100 degree gap at the bottom, so the
            // ring's visible bottom sits well above its box and a word placed
            // under the box reads as detached
            float ringVisibleH = ringD * 0.9f;
            float groupH = ringVisibleH + wordH;
            float groupY = y + Math.max(0, (topH - groupH) / 2f);
            drawRing(c, t, p, ringX, groupY, ringD, d, s.score, s.verdictColor, s.age > 0);

            if (wordW > 0) {
                t.setTextAlign(Paint.Align.CENTER);
                t.setFakeBoldText(false);
                t.setTextSize(wordH);
                t.setColor(s.age > 0 ? REST_PLANNED : INK2);
                c.drawText(word, colX + colW / 2f, groupY + ringVisibleH + wordH * 0.82f, t);
            }
            float used = Math.min(6 * d + colW + 16 * d, innerW * 0.46f);
            barsX = x + used;
            barsW = innerW - used;
            // Align the bars to the RING, not to the band: label level with the
            // top of the arc, track level with its visible bottom. Spanning the
            // whole band instead put the track below the verdict word, so far
            // from its own label that the two stopped reading as one thing.
            barsY = groupY;
            barsH = ringVisibleH;
        }

        // Bars are capped rather than stretched to fill: a 150dp hairline reads as
        // a divider, not a gauge. Whatever width is left over becomes the gutter
        // between the two groups, so they sit evenly in the space available.
        float bw = Math.min((barsW - 18 * d) / 2f, 132 * d);
        float gutter = Math.max(18 * d, barsW - bw * 2);
        drawBar(ctx, c, t, p, barsX, barsY, bw, barsH, d, true, s.runsDone, s.runsPlanned, s.km, RUN_FILL);
        if (s.dailyColors != null) {
            drawDailyBar(c, t, p, barsX + bw + gutter, barsY, bw, barsH, d, s);
        } else if (s.caliOn) {
            drawBar(ctx, c, t, p, barsX + bw + gutter, barsY, bw, barsH, d, false,
                    s.caliDone, s.caliPlanned, null, CALI_FILL);
        }
    }

    /** The readiness gauge, same geometry as the app's ReadinessRing: a 260 degree
     *  sweep with the gap at the bottom, verdict colour over a neutral track, the
     *  score in the middle. Android arc angles run clockwise from 3 o'clock, so
     *  the app's ECharts 220..-40 becomes start 140 sweep 260. */
    private static void drawRing(Canvas c, Paint t, Paint p, float x, float y, float dia,
                                 float d, int score, int color, boolean faded) {
        float stroke = Math.max(2.5f * d, dia * 0.13f);
        RectF box = new RectF(x + stroke / 2f, y + stroke / 2f, x + dia - stroke / 2f, y + dia - stroke / 2f);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(stroke);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setColor(TRACK);
        c.drawArc(box, 140, 260, false, p);
        if (score > 0) {
            p.setColor(color);
            if (faded) p.setAlpha(90);
            c.drawArc(box, 140, 260 * Math.min(100, score) / 100f, false, p);
            p.setAlpha(255);
        }
        p.setStyle(Paint.Style.FILL);
        p.setStrokeCap(Paint.Cap.BUTT);

        t.setTextAlign(Paint.Align.CENTER);
        t.setFakeBoldText(true);
        t.setTextSize(dia * 0.42f);
        t.setColor(faded ? REST_PLANNED : INK);
        Paint.FontMetrics fm = t.getFontMetrics();
        c.drawText(String.valueOf(score), x + dia / 2f, y + dia / 2f - (fm.ascent + fm.descent) / 2f, t);
    }

    /** One labelled progress bar, spanning the full band height: the label sits
     *  at the top and the track at the bottom, so the group fills the band
     *  instead of floating in the middle of it with dead space above. */
    private static void drawBar(Context ctx, Canvas c, Paint t, Paint p, float x, float y,
                                float w, float rowH, float d, boolean isRun,
                                int done, int planned, String extra, int color) {
        float glyph = Math.min(20 * d, rowH * 0.34f);
        float textSize = Math.min(20 * d, rowH * 0.34f);
        float barH = Math.min(11 * d, Math.max(6 * d, rowH * 0.15f));
        float textCy = y + Math.max(glyph, textSize) * 0.62f;

        t.setTextAlign(Paint.Align.LEFT);
        t.setTextSize(textSize);
        t.setFakeBoldText(true);
        Paint.FontMetrics fm = t.getFontMetrics();
        float baseline = textCy - (fm.ascent + fm.descent) / 2f;

        // The Material run path fills about 60% of its viewBox width while the
        // dumbbell fills nearly all of it, so drawing both at one size makes the
        // runner look shrunken. Reserve one slot and oversize the runner inside it.
        float slot = glyph * RUN_GLYPH_BOOST;
        if (isRun) drawRunGlyph(ctx, c, x + slot / 2f, textCy, slot, color);
        else drawDumbbell(c, p, x + slot / 2f, textCy, glyph, d, color);

        t.setColor(INK);
        String count = done + "/" + planned;
        c.drawText(count, x + slot + 6 * d, baseline, t);

        // Grouped hard left, NOT right-aligned in this half. Right-aligned, the km
        // landed closer to the next bar's glyph than to its own count, and the two
        // bars read as one segmented bar with a run-on label.
        if (extra != null && extra.length() > 0) {
            float after = x + slot + 6 * d + t.measureText(count) + 7 * d;
            t.setFakeBoldText(false);
            t.setColor(INK2);
            c.drawText(extra, after, baseline, t);
        }
        t.setTextAlign(Paint.Align.CENTER);

        float barTop = y + rowH - barH;
        float r = barH / 2f;
        p.setStyle(Paint.Style.FILL);
        p.setColor(TRACK);
        c.drawRoundRect(new RectF(x, barTop, x + w, barTop + barH), r, r, p);
        if (planned > 0 && done > 0) {
            float frac = Math.min(1f, done / (float) planned);
            p.setColor(color);
            c.drawRoundRect(new RectF(x, barTop, x + Math.max(barH, w * frac), barTop + barH), r, r, p);
        }
    }

    /** Today's challenges, laid out like drawBar so the two read as a pair: a
     *  check glyph, "1/2 today", and a track split into one segment per
     *  challenge in its own colour, filled once it is done. The segment colours
     *  are the dot colours in the tiles below. */
    private static void drawDailyBar(Canvas c, Paint t, Paint p, float x, float y,
                                     float w, float rowH, float d, Snap s) {
        int n = s.dailyColors.length;
        int done = s.dailyDoneCount();
        float glyph = Math.min(20 * d, rowH * 0.34f);
        float textSize = Math.min(20 * d, rowH * 0.34f);
        float barH = Math.min(11 * d, Math.max(6 * d, rowH * 0.15f));
        float textCy = y + Math.max(glyph, textSize) * 0.62f;

        t.setTextAlign(Paint.Align.LEFT);
        t.setTextSize(textSize);
        t.setFakeBoldText(true);
        Paint.FontMetrics fm = t.getFontMetrics();
        float baseline = textCy - (fm.ascent + fm.descent) / 2f;

        // same reserved slot as the run and dumbbell bars, so the counts align
        float slot = glyph * RUN_GLYPH_BOOST;
        drawCheckCircle(c, p, x + slot / 2f, textCy, glyph, d, done == n ? INK : INK2);

        t.setColor(INK);
        String count = done + "/" + n;
        c.drawText(count, x + slot + 6 * d, baseline, t);
        float after = x + slot + 6 * d + t.measureText(count) + 7 * d;
        t.setFakeBoldText(false);
        t.setColor(INK2);
        c.drawText("today", after, baseline, t);
        t.setTextAlign(Paint.Align.CENTER);

        float barTop = y + rowH - barH;
        float r = barH / 2f;
        float gap = Math.max(2 * d, barH * 0.45f);
        float segW = (w - gap * (n - 1)) / n;
        p.setStyle(Paint.Style.FILL);
        for (int k = 0; k < n; k++) {
            float sx = x + k * (segW + gap);
            p.setColor(s.dailyDone[k] ? s.dailyColors[k] : TRACK);
            c.drawRoundRect(new RectF(sx, barTop, sx + segW, barTop + barH), r, r, p);
        }
    }

    private static void drawCheckCircle(Canvas c, Paint p, float cx, float cy, float size, float d, int color) {
        float stroke = Math.max(1.6f * d, size * 0.13f);
        p.setColor(color);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(stroke);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
        c.drawCircle(cx, cy, size / 2f - stroke / 2f, p);
        Path check = new Path();
        check.moveTo(cx - size * 0.20f, cy + size * 0.01f);
        check.lineTo(cx - size * 0.05f, cy + size * 0.16f);
        check.lineTo(cx + size * 0.21f, cy - size * 0.13f);
        c.drawPath(check, p);
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStrokeJoin(Paint.Join.MITER);
        p.setStyle(Paint.Style.FILL);
    }

    private static void drawCounters(Context ctx, Canvas c, Paint t, Paint p, float x, float y,
                                     float innerW, float rowH, float d, Snap s) {
        float cy = y + rowH / 2f;
        float glyph = 13 * d;
        t.setTextAlign(Paint.Align.LEFT);
        t.setTextSize(13 * d);
        t.setFakeBoldText(true);
        Paint.FontMetrics fm = t.getFontMetrics();
        float baseline = cy - (fm.ascent + fm.descent) / 2f;

        // runs on the left
        float slot = glyph * RUN_GLYPH_BOOST;
        drawRunGlyph(ctx, c, x + slot / 2f, cy, slot, RUN_FILL);
        t.setColor(INK);
        String runs = s.runsDone + "/" + s.runsPlanned;
        c.drawText(runs, x + slot + 5 * d, baseline, t);
        float used = slot + 5 * d + t.measureText(runs);

        // then today's challenges, or the week's workouts, pushed well clear of
        // the runs group
        float cx2 = x + used + 22 * d;
        if (s.dailyColors != null) {
            int done = s.dailyDoneCount();
            drawCheckCircle(c, p, cx2 + glyph / 2f, cy, glyph, d, done == s.dailyColors.length ? INK : INK2);
            t.setColor(INK);
            c.drawText(done + "/" + s.dailyColors.length, cx2 + glyph + 5 * d, baseline, t);
        } else if (s.caliOn) {
            drawDumbbell(c, p, cx2 + glyph / 2f, cy, glyph, d, CALI_FILL);
            t.setColor(INK);
            c.drawText(s.caliDone + "/" + s.caliPlanned, cx2 + glyph + 5 * d, baseline, t);
        }

        // km sits right, where it cannot be misread as part of either count
        if (s.km != null && s.km.length() > 0) {
            t.setTextAlign(Paint.Align.RIGHT);
            t.setFakeBoldText(false);
            t.setColor(INK2);
            c.drawText(s.km, x + innerW, baseline, t);
        }
        t.setTextAlign(Paint.Align.CENTER);
    }

    private static void drawDumbbell(Canvas c, Paint p, float cx, float cy, float size, float d, int color) {
        p.setColor(color);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(Math.max(1.6f * d, size * 0.13f));
        p.setStrokeCap(Paint.Cap.ROUND);
        float half = size / 2f;
        c.drawLine(cx - half * 0.55f, cy - half * 0.62f, cx - half * 0.55f, cy + half * 0.62f, p);
        c.drawLine(cx + half * 0.55f, cy - half * 0.62f, cx + half * 0.55f, cy + half * 0.62f, p);
        c.drawLine(cx - half, cy - half * 0.3f, cx - half, cy + half * 0.3f, p);
        c.drawLine(cx + half, cy - half * 0.3f, cx + half, cy + half * 0.3f, p);
        c.drawLine(cx - half * 0.55f, cy, cx + half * 0.55f, cy, p);
        p.setStyle(Paint.Style.FILL);
    }

    private static int planColor(String id) {
        if ("A".equals(id)) return Color.parseColor("#B4A9FF");
        if ("B".equals(id)) return Color.parseColor("#2FBF8F");
        if ("C".equals(id)) return Color.parseColor("#D68B4A");
        return INK2;
    }
}
