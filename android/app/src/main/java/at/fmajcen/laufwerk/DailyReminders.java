package at.fmajcen.laufwerk;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;

/**
 * Reminder notifications for daily challenges and planned runs, scheduled here
 * so they fire with the app closed: the WebView never runs in the background.
 *
 * The web app hands over one JSON config (see src/lib/reminders.ts) with each
 * challenge's reminder time and streak, what is already done today, and the
 * planned days. From then on this class owns ONE AlarmManager alarm, always set
 * for the next thing due and re-armed each time it fires, so reminders keep
 * coming day after day without the app being opened.
 *
 * The notification's Done button logs natively. Those taps go to two places:
 * "pending", which the app files into its database on its next start, and
 * "nativeDone", which lets later reminders, streak counts and the widget treat
 * the challenge as done in the meantime.
 */
final class DailyReminders {

    static final String PREFS = "LaufwerkReminders";
    private static final String KEY_CONFIG = "config";
    /** id -> "date@HH:MM" of the last reminder posted, so each fires once */
    private static final String KEY_FIRED = "fired";
    /** [{id, date, at}] snoozed reminders */
    private static final String KEY_SNOOZES = "snoozes";
    /** {date: [ids]} done via a notification, not yet filed by the app */
    private static final String KEY_NATIVE_DONE = "nativeDone";
    /** [{id, date, at}] Done taps waiting for the app */
    private static final String KEY_PENDING = "pending";

    static final String ACTION_ALARM = "at.fmajcen.laufwerk.REMINDER_ALARM";
    static final String ACTION_DONE = "at.fmajcen.laufwerk.REMINDER_DONE";
    static final String ACTION_SNOOZE = "at.fmajcen.laufwerk.REMINDER_SNOOZE";
    static final String EXTRA_ID = "id";
    static final String EXTRA_DATE = "date";
    /** on the launch intent: where a tapped notification wants the app to land */
    static final String EXTRA_OPEN = "laufwerk.open";

    private static final String CHANNEL_DAILY = "daily_challenges";
    private static final String CHANNEL_PLANNED = "planned_sessions";
    private static final String PLANNED_ID = "__planned";

    /** A late alarm (Doze, or inexact without the exact permission) is still
     *  worth a reminder up to this point; after it, the moment has passed. */
    private static final long LATE_LIMIT_MS = 6 * 3600 * 1000L;
    /** On re-arm, a reminder due this recently and not yet posted is still
     *  posted. Covers the app reconfiguring in the seconds around a due time. */
    private static final long CATCH_UP_MS = 10 * 60 * 1000L;
    static final long SNOOZE_MS = 60 * 60 * 1000L;
    /** how long Done taps are kept for streaks and the widget's week */
    private static final int NATIVE_DONE_DAYS = 14;

    private static final int TEST_NOTIFICATION_ID = 998;
    private static final int PLANNED_NOTIFICATION_ID = 999;
    private static final int ACCENT = Color.parseColor("#3987E5");

    private static final Object LOCK = new Object();

    private DailyReminders() {}

    // ---------------------------------------------------------------- config

    /** Stores the app's config and re-arms. */
    static void configure(Context ctx, String json) {
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_CONFIG, json).commit();
        }
        rearm(ctx);
    }

    /** Done taps since the last call, as a JSON array, and forgets them. The
     *  app files them before it next configures, so from here on its config
     *  carries them: nativeDone drops them too, which is also what makes an
     *  in-app undo of a notification Done stick. */
    static String takePending(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONArray pending = readArray(p, KEY_PENDING);
            JSONObject nd = readObject(p, KEY_NATIVE_DONE);
            for (int i = 0; i < pending.length(); i++) {
                JSONObject c = pending.optJSONObject(i);
                if (c == null) continue;
                JSONArray ids = nd.optJSONArray(c.optString("date"));
                if (ids != null) removeString(ids, c.optString("id"));
            }
            p.edit()
                    .putString(KEY_PENDING, "[]")
                    .putString(KEY_NATIVE_DONE, nd.toString())
                    .commit();
            return pending.toString();
        }
    }

    /** {date: [ids]} logged from notifications, for the widget's overlay. */
    static JSONObject nativeDone(Context ctx) {
        synchronized (LOCK) {
            return readObject(prefs(ctx), KEY_NATIVE_DONE);
        }
    }

    // ---------------------------------------------------------------- alarm

    /** Sets the single alarm for whatever is due next, or clears it. */
    static void rearm(Context ctx) {
        long next;
        synchronized (LOCK) {
            next = nextDue(ctx, System.currentTimeMillis());
        }
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarmIntent(ctx);
        am.cancel(pi);
        if (next == Long.MAX_VALUE) return;
        if (canExact(ctx)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
                return;
            } catch (SecurityException ignored) {
                // permission withdrawn between the check and the call: inexact below
            }
        }
        // Without exact alarms, a ten minute window is the shortest Android allows.
        am.setWindow(AlarmManager.RTC_WAKEUP, next, 10 * 60 * 1000L, pi);
    }

    static boolean canExact(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static long nextDue(Context ctx, long now) {
        SharedPreferences p = prefs(ctx);
        JSONObject cfg = readObject(p, KEY_CONFIG);
        JSONObject fired = readObject(p, KEY_FIRED);
        String today = day(now);
        String tomorrow = addDays(today, 1);
        long next = Long.MAX_VALUE;

        JSONArray challenges = cfg.optJSONArray("challenges");
        for (int i = 0; challenges != null && i < challenges.length(); i++) {
            JSONObject ch = challenges.optJSONObject(i);
            if (ch == null) continue;
            next = Math.min(next, nextFor(ch.optString("id"), ch.optString("at", ""), fired, today, tomorrow, now));
        }

        JSONObject planned = cfg.optJSONObject("planned");
        if (planned != null) {
            JSONObject days = planned.optJSONObject("days");
            // only worth waking the phone for when something is planned at all
            if (days != null && days.length() > 0) {
                next = Math.min(next, nextFor(PLANNED_ID, planned.optString("at", ""), fired, today, tomorrow, now));
            }
        }

        JSONArray snoozes = readArray(p, KEY_SNOOZES);
        for (int i = 0; i < snoozes.length(); i++) {
            JSONObject s = snoozes.optJSONObject(i);
            if (s != null) next = Math.min(next, Math.max(s.optLong("at"), now + 1000));
        }

        // Midnight: the widget rolls over to the new day on its own (see
        // WidgetRollover), but only when something redraws it. Only worth it
        // while there are challenges to roll over.
        if (challenges != null && challenges.length() > 0) {
            next = Math.min(next, at(tomorrow, 0) + 30_000L);
        }
        return next;
    }

    /** The next unposted occurrence of a daily HH:MM, today or tomorrow. */
    private static long nextFor(String id, String hhmm, JSONObject fired, String today, String tomorrow, long now) {
        int minutes = parseTime(hhmm);
        if (minutes < 0) return Long.MAX_VALUE;
        for (String d : new String[]{today, tomorrow}) {
            if ((d + "@" + hhmm).equals(fired.optString(id, ""))) continue;
            long t = at(d, minutes);
            if (t < now - CATCH_UP_MS) continue;
            return Math.max(t, now + 1000);
        }
        return Long.MAX_VALUE;
    }

    /** The alarm went off: post whatever is due, then arm the next one. */
    static void onAlarm(Context ctx) {
        long now = System.currentTimeMillis();
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            JSONObject fired = readObject(p, KEY_FIRED);
            JSONObject nd = readObject(p, KEY_NATIVE_DONE);
            String today = day(now);

            JSONArray challenges = cfg.optJSONArray("challenges");
            for (int i = 0; challenges != null && i < challenges.length(); i++) {
                JSONObject ch = challenges.optJSONObject(i);
                if (ch == null) continue;
                String id = ch.optString("id");
                if (!due(id, ch.optString("at", ""), fired, today, now)) continue;
                put(fired, id, today + "@" + ch.optString("at"));
                if (!isDone(cfg, nd, id, today)) postChallenge(ctx, cfg, nd, ch, today);
            }

            JSONObject planned = cfg.optJSONObject("planned");
            if (planned != null && due(PLANNED_ID, planned.optString("at", ""), fired, today, now)) {
                put(fired, PLANNED_ID, today + "@" + planned.optString("at"));
                JSONObject days = planned.optJSONObject("days");
                String what = days != null ? days.optString(today, "") : "";
                if (!what.isEmpty()) postPlanned(ctx, what);
            }

            // snoozes that are due; one carried past midnight is dropped, since
            // it was about a day that is over
            JSONArray snoozes = readArray(p, KEY_SNOOZES);
            JSONArray keep = new JSONArray();
            for (int i = 0; i < snoozes.length(); i++) {
                JSONObject s = snoozes.optJSONObject(i);
                if (s == null) continue;
                if (s.optLong("at") > now + 60_000L) {
                    keep.put(s);
                    continue;
                }
                String id = s.optString("id");
                JSONObject ch = findChallenge(cfg, id);
                if (ch != null && today.equals(s.optString("date")) && !isDone(cfg, nd, id, today)) {
                    postChallenge(ctx, cfg, nd, ch, today);
                }
            }

            p.edit().putString(KEY_FIRED, fired.toString()).putString(KEY_SNOOZES, keep.toString()).commit();
        }
        // the midnight alarm exists for this; any other one costs nothing extra
        ReadinessWidget.refreshAll(ctx);
        rearm(ctx);
    }

    private static boolean due(String id, String hhmm, JSONObject fired, String today, long now) {
        int minutes = parseTime(hhmm);
        if (minutes < 0) return false;
        if ((today + "@" + hhmm).equals(fired.optString(id, ""))) return false;
        long t = at(today, minutes);
        // a minute early is fine (two reminders a minute apart share one alarm)
        return t <= now + 60_000L && now - t <= LATE_LIMIT_MS;
    }

    // ---------------------------------------------------------------- actions

    /** The notification's Done button. */
    static void markDone(Context ctx, String id, String date) {
        if (id == null || date == null) return;
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONArray pending = readArray(p, KEY_PENDING);
            JSONObject c = new JSONObject();
            put(c, "id", id);
            put(c, "date", date);
            put(c, "at", System.currentTimeMillis());
            pending.put(c);

            JSONObject nd = readObject(p, KEY_NATIVE_DONE);
            JSONArray ids = nd.optJSONArray(date);
            if (ids == null) ids = new JSONArray();
            if (!containsString(ids, id)) ids.put(id);
            put(nd, date, ids);
            pruneOldDays(nd, addDays(day(System.currentTimeMillis()), -NATIVE_DONE_DAYS));

            p.edit()
                    .putString(KEY_PENDING, pending.toString())
                    .putString(KEY_NATIVE_DONE, nd.toString())
                    .putString(KEY_SNOOZES, withoutSnooze(readArray(p, KEY_SNOOZES), id).toString())
                    .commit();
        }
        NotificationManagerCompat.from(ctx).cancel(notificationId(id));
        ReadinessWidget.refreshAll(ctx);
        RemindersPlugin.emitCompletion();
        rearm(ctx);
    }

    /** The notification's Snooze button: the same reminder again in an hour. */
    static void snooze(Context ctx, String id, String date) {
        if (id == null) return;
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONArray snoozes = withoutSnooze(readArray(p, KEY_SNOOZES), id);
            JSONObject s = new JSONObject();
            put(s, "id", id);
            put(s, "date", date != null ? date : day(System.currentTimeMillis()));
            put(s, "at", System.currentTimeMillis() + SNOOZE_MS);
            snoozes.put(s);
            p.edit().putString(KEY_SNOOZES, snoozes.toString()).commit();
        }
        NotificationManagerCompat.from(ctx).cancel(notificationId(id));
        rearm(ctx);
    }

    // ---------------------------------------------------------------- notifications

    static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        // HIGH: a heads-up, because the morning one has to land while the phone
        // is still in his hand. Users can tone it down per channel.
        NotificationChannel daily = new NotificationChannel(
                CHANNEL_DAILY, "Daily challenges", NotificationManager.IMPORTANCE_HIGH);
        daily.setDescription("A reminder for each daily challenge that is still open at its time");
        nm.createNotificationChannel(daily);
        NotificationChannel planned = new NotificationChannel(
                CHANNEL_PLANNED, "Planned runs", NotificationManager.IMPORTANCE_DEFAULT);
        planned.setDescription("A heads-up on days your week has a run or workout planned");
        nm.createNotificationChannel(planned);
    }

    static boolean canPost(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
    }

    private static void post(Context ctx, int id, Notification n) {
        ensureChannels(ctx);
        if (!canPost(ctx)) return;
        try {
            NotificationManagerCompat.from(ctx).notify(id, n);
        } catch (SecurityException ignored) {
            // permission revoked between the check and the call
        }
    }

    private static void postChallenge(Context ctx, JSONObject cfg, JSONObject nd, JSONObject ch, String today) {
        String id = ch.optString("id");
        String name = ch.optString("name", "Daily challenge");
        String detail = ch.optString("detail", "");
        int streak = streakBefore(cfg, nd, ch, today);

        StringBuilder body = new StringBuilder(detail.isEmpty() ? "Still open today" : detail + " today");
        if (streak >= 2) body.append(" · keep the ").append(streak).append("-day streak going");

        int nid = notificationId(id);
        int color = ACCENT;
        try {
            color = Color.parseColor(ch.optString("color", "#3987E5"));
        } catch (Exception ignored) {
            // keep the accent
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DAILY)
                .setSmallIcon(R.drawable.ic_stat_laufwerk)
                .setContentTitle(name)
                .setContentText(body.toString())
                .setColor(color)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(openIntent(ctx, nid * 4 + 3, "daily"))
                .addAction(0, "Done", actionIntent(ctx, ACTION_DONE, id, today, nid * 4 + 1))
                .addAction(0, "Snooze 1 h", actionIntent(ctx, ACTION_SNOOZE, id, today, nid * 4 + 2));
        post(ctx, nid, b.build());
    }

    private static void postPlanned(Context ctx, String what) {
        String title = "run+workout".equals(what)
                ? "Run and workout planned today"
                : "workout".equals(what) ? "Workout planned today" : "Run planned today";
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_PLANNED)
                .setSmallIcon(R.drawable.ic_stat_laufwerk)
                .setContentTitle(title)
                .setContentText("Your readiness for today is in Laufwerk.")
                .setColor(ACCENT)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(openIntent(ctx, PLANNED_NOTIFICATION_ID * 4 + 3, "today"));
        post(ctx, PLANNED_NOTIFICATION_ID, b.build());
    }

    static void postTest(Context ctx) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DAILY)
                .setSmallIcon(R.drawable.ic_stat_laufwerk)
                .setContentTitle("Reminders work")
                .setContentText("Daily challenge reminders will look like this.")
                .setColor(ACCENT)
                .setAutoCancel(true)
                .setContentIntent(openIntent(ctx, TEST_NOTIFICATION_ID * 4 + 3, "daily"));
        post(ctx, TEST_NOTIFICATION_ID, b.build());
    }

    /** Stable per challenge, so a snooze or a second post replaces the first. */
    static int notificationId(String id) {
        return 1000 + (id.hashCode() & 0xfff);
    }

    private static PendingIntent openIntent(Context ctx, int requestCode, String target) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra(EXTRA_OPEN, target);
        return PendingIntent.getActivity(ctx, requestCode, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent actionIntent(Context ctx, String action, String id, String date, int requestCode) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(action);
        i.putExtra(EXTRA_ID, id);
        i.putExtra(EXTRA_DATE, date);
        return PendingIntent.getBroadcast(ctx, requestCode, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent alarmIntent(Context ctx) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_ALARM);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ---------------------------------------------------------------- done & streaks

    /** Done on `date`, by the app's last word or a notification tap since. */
    private static boolean isDone(JSONObject cfg, JSONObject nd, String id, String date) {
        JSONObject done = cfg.optJSONObject("done");
        if (done != null && date.equals(done.optString("date"))
                && containsString(done.optJSONArray("ids"), id)) {
            return true;
        }
        return containsString(nd.optJSONArray(date), id);
    }

    /** The streak as it stands going into `today`. The app's count ends at
     *  `streakThrough`; days after that are walked here, from what the app
     *  said was done and from notification taps, so the number stays right
     *  on mornings when the app has not been opened for a while. */
    private static int streakBefore(JSONObject cfg, JSONObject nd, JSONObject ch, String today) {
        String id = ch.optString("id");
        String through = ch.optString("streakThrough", "");
        int base = ch.optInt("streak", 0);
        String d = addDays(today, -1);
        int extra = 0;
        for (int guard = 0; guard < 400; guard++) {
            if (d.equals(through)) return extra + base;
            if (!isDone(cfg, nd, id, d)) return extra;
            extra++;
            d = addDays(d, -1);
        }
        return extra;
    }

    private static JSONObject findChallenge(JSONObject cfg, String id) {
        JSONArray challenges = cfg.optJSONArray("challenges");
        for (int i = 0; challenges != null && i < challenges.length(); i++) {
            JSONObject ch = challenges.optJSONObject(i);
            if (ch != null && id.equals(ch.optString("id"))) return ch;
        }
        return null;
    }

    private static JSONArray withoutSnooze(JSONArray snoozes, String id) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < snoozes.length(); i++) {
            JSONObject s = snoozes.optJSONObject(i);
            if (s != null && !id.equals(s.optString("id"))) out.put(s);
        }
        return out;
    }

    private static void pruneOldDays(JSONObject byDate, String before) {
        Iterator<String> keys = byDate.keys();
        while (keys.hasNext()) {
            if (keys.next().compareTo(before) < 0) keys.remove();
        }
    }

    // ---------------------------------------------------------------- dates

    /** Local "yyyy-MM-dd". */
    static String day(long ms) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(ms));
    }

    static String today() {
        return day(System.currentTimeMillis());
    }

    /** Calendar arithmetic, not ms arithmetic, so DST changes cannot skip a day. */
    static String addDays(String iso, int n) {
        Calendar c = calendarAt(iso);
        if (c == null) return iso;
        c.add(Calendar.DAY_OF_MONTH, n);
        return day(c.getTimeInMillis());
    }

    /** Whole days from `from` to `to`; positive when `to` is later. */
    static int daysBetween(String from, String to) {
        Calendar a = calendarAt(from);
        Calendar b = calendarAt(to);
        if (a == null || b == null) return 0;
        // noon to noon, so a 23 or 25 hour DST day still rounds to one
        return (int) Math.round((b.getTimeInMillis() - a.getTimeInMillis()) / 86_400_000.0);
    }

    /** 0 = Monday ... 6 = Sunday. */
    static int weekdayIndex(String iso) {
        Calendar c = calendarAt(iso);
        if (c == null) return 0;
        return (c.get(Calendar.DAY_OF_WEEK) + 5) % 7;
    }

    private static Calendar calendarAt(String iso) {
        try {
            String[] p = iso.split("-");
            Calendar c = Calendar.getInstance();
            c.clear();
            c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
            return c;
        } catch (Exception e) {
            return null;
        }
    }

    /** Epoch ms of `minutes` after local midnight on `iso`. */
    private static long at(String iso, int minutes) {
        Calendar c = calendarAt(iso);
        if (c == null) return Long.MAX_VALUE;
        c.set(Calendar.HOUR_OF_DAY, minutes / 60);
        c.set(Calendar.MINUTE, minutes % 60);
        return c.getTimeInMillis();
    }

    /** "HH:MM" -> minutes after midnight, or -1. */
    static int parseTime(String hhmm) {
        if (hhmm == null) return -1;
        String[] p = hhmm.split(":");
        if (p.length != 2) return -1;
        try {
            int h = Integer.parseInt(p[0]);
            int m = Integer.parseInt(p[1]);
            return h >= 0 && h < 24 && m >= 0 && m < 60 ? h * 60 + m : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    // ---------------------------------------------------------------- json + prefs

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONObject readObject(SharedPreferences p, String key) {
        try {
            return new JSONObject(p.getString(key, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static JSONArray readArray(SharedPreferences p, String key) {
        try {
            return new JSONArray(p.getString(key, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static boolean containsString(JSONArray a, String s) {
        if (a == null || s == null) return false;
        for (int i = 0; i < a.length(); i++) {
            if (s.equals(a.optString(i))) return true;
        }
        return false;
    }

    private static void removeString(JSONArray a, String s) {
        for (int i = a.length() - 1; i >= 0; i--) {
            if (s.equals(a.optString(i))) a.remove(i);
        }
    }

    /** JSONObject.put without the checked exception (it only throws on a null
     *  key or a non-finite number, neither of which can happen here). */
    private static void put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value);
        } catch (Exception ignored) {
            // unreachable, see above
        }
    }
}
