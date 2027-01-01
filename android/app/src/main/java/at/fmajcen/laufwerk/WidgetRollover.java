package at.fmajcen.laufwerk;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Brings the app's widget snapshot up to the present before it is drawn.
 *
 * The snapshot is written while the app is open, so on a morning when it has
 * not been opened yet it still describes yesterday: yesterday ringed as today,
 * yesterday's ticks shown as today's. For a daily-challenge widget that is the
 * one moment it must be right. So the widget moves "today" itself, opens the
 * new day's challenges, starts a blank week on a Monday, and lays the taps from
 * notifications and the + widget on top (DailyReminders keeps those).
 */
final class WidgetRollover {

    private static final String[] WEEKDAYS = {"Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"};

    private WidgetRollover() {}

    /**
     * Updates `data` in place.
     *
     * @return how many days old the snapshot was (0 = written today), so the
     *     caller can mark readiness as yesterday's
     */
    static int apply(Context ctx, JSONObject data) {
        String date = data.optString("date", "");
        String weekStart = data.optString("weekStart", "");
        JSONArray days = data.optJSONArray("days");
        // a snapshot from before this app version has neither field: draw as is
        if (date.isEmpty() || weekStart.isEmpty() || days == null || days.length() != 7) return 0;

        String today = DailyReminders.today();
        JSONObject daily = data.optJSONObject("daily");
        JSONArray items = daily != null ? daily.optJSONArray("items") : null;
        int n = items != null ? items.length() : 0;
        int age = Math.max(0, DailyReminders.daysBetween(date, today));

        if (!today.equals(date)) {
            int idx = DailyReminders.daysBetween(weekStart, today);
            if (idx >= 0 && idx < 7) {
                int oldIdx = DailyReminders.daysBetween(weekStart, date);
                for (int i = 0; i < 7; i++) {
                    JSONObject day = days.optJSONObject(i);
                    if (day == null) continue;
                    put(day, "t", i == idx);
                    // Days after the snapshot were the future then, so -1 there
                    // only ever meant "not yet". From the old today up to the
                    // new one they are real days now: open, or missed.
                    if (i > oldIdx && i <= idx) {
                        JSONArray dd = day.optJSONArray("dd");
                        for (int k = 0; dd != null && k < dd.length(); k++) {
                            if (dd.optInt(k, -1) < 0) put(dd, k, 0);
                        }
                    }
                }
            } else {
                // A new week (or the clock went backwards): nothing in the
                // snapshot's grid applies. Start the week blank, the way it
                // starts in the app, and let the next app open fill it in.
                int newIdx = DailyReminders.weekdayIndex(today);
                weekStart = DailyReminders.addDays(today, -newIdx);
                for (int i = 0; i < 7; i++) {
                    JSONObject day = new JSONObject();
                    put(day, "l", WEEKDAYS[i]);
                    put(day, "t", i == newIdx);
                    JSONArray dd = new JSONArray();
                    for (int k = 0; k < n; k++) dd.put(i <= newIdx ? 0 : -1);
                    put(day, "dd", dd);
                    put(days, i, day);
                }
                put(data, "done", 0);
                put(data, "caliDone", 0);
                put(data, "km", "0.0 km");
                put(data, "weekStart", weekStart);
            }
            // a new day starts with nothing done, unless a notification says so below
            for (int k = 0; k < n; k++) {
                JSONObject it = items.optJSONObject(k);
                if (it != null) put(it, "done", false);
            }
            put(data, "date", today);
        }

        // native taps the app has not filed, on any day of the week on screen;
        // an undo can also take a day back below its goal
        if (n > 0) {
            for (boolean yes : new boolean[]{true, false}) {
                JSONObject byDate = DailyReminders.overlay(ctx, yes);
                for (int i = 0; i < 7; i++) {
                    JSONArray ids = byDate.optJSONArray(DailyReminders.addDays(weekStart, i));
                    JSONObject day = days.optJSONObject(i);
                    if (ids == null || day == null) continue;
                    JSONArray dd = day.optJSONArray("dd");
                    for (int k = 0; k < n; k++) {
                        JSONObject it = items.optJSONObject(k);
                        if (it == null || !DailyReminders.containsString(ids, it.optString("id"))) continue;
                        if (dd != null && k < dd.length()) put(dd, k, yes ? 1 : 0);
                        if (day.optBoolean("t", false)) put(it, "done", yes);
                    }
                }
            }
            int done = 0;
            for (int k = 0; k < n; k++) {
                JSONObject it = items.optJSONObject(k);
                if (it != null && it.optBoolean("done", false)) done++;
            }
            put(daily, "done", done);
        }

        // "past" may have moved, so the faint implied-rest dash is recomputed with
        // the app's rule: a past day with nothing on it, and no challenge dots
        int todayIdx = -1;
        for (int i = 0; i < 7; i++) {
            JSONObject day = days.optJSONObject(i);
            if (day != null && day.optBoolean("t", false)) todayIdx = i;
        }
        for (int i = 0; i < 7; i++) {
            JSONObject day = days.optJSONObject(i);
            if (day == null) continue;
            boolean restPlanned = day.optBoolean("restPlanned", false);
            boolean empty = !day.optBoolean("run", false) && !day.optBoolean("pr", false)
                    && isEmpty(day.optJSONArray("w")) && isEmpty(day.optJSONArray("pw")) && !restPlanned;
            boolean anyDot = false;
            JSONArray dd = day.optJSONArray("dd");
            for (int k = 0; dd != null && k < dd.length(); k++) {
                if (dd.optInt(k, -1) >= 0) anyDot = true;
            }
            put(day, "rest", restPlanned || (empty && i < todayIdx && !anyDot));
        }
        return age;
    }

    private static boolean isEmpty(JSONArray a) {
        return a == null || a.length() == 0;
    }

    private static void put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value);
        } catch (Exception ignored) {
            // only a null key or a non-finite number throws
        }
    }

    private static void put(JSONArray a, int index, Object value) {
        try {
            a.put(index, value);
        } catch (Exception ignored) {
            // index is always within 0..6 or the dd length here
        }
    }
}
