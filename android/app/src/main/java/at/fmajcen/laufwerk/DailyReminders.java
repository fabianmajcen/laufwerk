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
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;

import android.view.View;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * The morning and the evening reminder, each with every daily goal in it, and the
 * Sunday summary. Scheduled here
 * so they fire with the app closed: the WebView never runs in the background.
 *
 * The web app hands over one JSON config (see src/lib/reminders.ts) with each
 * challenge's reminder time and streak, what is already done today, and the
 * planned days. From then on this class owns ONE AlarmManager alarm, always set
 * for the next thing due and re-armed each time it fires, so reminders keep
 * coming day after day without the app being opened.
 *
 * The + and Done buttons (notification and LogWidget) log natively: each tap is
 * one entry with its own id in "pending". The app files them into its database
 * and then acknowledges them, and only that removes them, so no tap is lost if
 * the app dies in between, and the ids keep a repeat from counting twice. Until
 * then every amount here is the app's last word plus the taps it has not filed.
 */
final class DailyReminders {

    static final String PREFS = "LaufwerkReminders";
    private static final String KEY_CONFIG = "config";
    /** id -> "date@HH:MM" of the last reminder posted, so each fires once */
    private static final String KEY_FIRED = "fired";
    /** [{id, date, at}] snoozed reminders */
    private static final String KEY_SNOOZES = "snoozes";
    /** [{u, id, date, at, n?, src}] taps waiting for the app; no n means Done */
    private static final String KEY_PENDING = "pending";
    /** {id, n, date, at} the last + tap on the widget, for its Undo */
    private static final String KEY_LAST = "lastTap";

    static final String ACTION_ALARM = "at.fmajcen.laufwerk.REMINDER_ALARM";
    static final String ACTION_DONE = "at.fmajcen.laufwerk.REMINDER_DONE";
    static final String ACTION_SNOOZE = "at.fmajcen.laufwerk.REMINDER_SNOOZE";
    /** a + button, on a notification or the widget */
    static final String ACTION_ADD = "at.fmajcen.laufwerk.LOG_ADD";
    static final String ACTION_UNDO = "at.fmajcen.laufwerk.LOG_UNDO";
    static final String EXTRA_N = "n";
    static final String EXTRA_SRC = "src";
    static final String SRC_WIDGET = "widget";
    static final String SRC_NOTIFICATION = "notification";
    static final String SRC_TIMER = "timer";
    static final String EXTRA_ID = "id";
    static final String EXTRA_DATE = "date";
    /** on the launch intent: where a tapped notification wants the app to land */
    static final String EXTRA_OPEN = "laufwerk.open";

    private static final String CHANNEL_DAILY = "daily_challenges";
    private static final String CHANNEL_WEEK = "week_summary";
    static final String CHANNEL_TIMER = "goal_timer";
    /** was for planned runs, which are a line in the morning reminder now */
    private static final String OLD_CHANNEL_PLANNED = "planned_sessions";
    private static final String MORNING = "morning";
    private static final String EVENING = "evening";
    private static final String SUNDAY = "sunday";
    /** the one snooze there can be */
    private static final String GOALS = "goals";
    /** on the goals reminder: what it shows, to tell whether it is out of date */
    private static final String EXTRA_SHOWN = "laufwerk.shown";
    private static final String EXTRA_SLOT = "laufwerk.slot";
    /** more rows than this do not fit an expanded notification */
    private static final int MAX_ROWS = 6;

    /** A late alarm (Doze, or inexact without the exact permission) is still
     *  worth a reminder up to this point; after it, the moment has passed. */
    private static final long LATE_LIMIT_MS = 6 * 3600 * 1000L;
    /** On re-arm, a reminder due this recently and not yet posted is still
     *  posted. Covers the app reconfiguring in the seconds around a due time. */
    private static final long CATCH_UP_MS = 10 * 60 * 1000L;
    static final long SNOOZE_MS = 60 * 60 * 1000L;
    /** how long the widget offers to take its last tap back */
    private static final long UNDO_MS = 30 * 60 * 1000L;

    private static final int TEST_NOTIFICATION_ID = 998;
    private static final int WEEK_NOTIFICATION_ID = 999;
    private static final int GOALS_NOTIFICATION_ID = 997;
    private static final int ACCENT = Color.parseColor("#3987E5");

    private static final Object LOCK = new Object();

    private DailyReminders() {}

    // ---------------------------------------------------------------- config

    /** Stores the app's config and re-arms. */
    static void configure(Context ctx, String json) {
        synchronized (LOCK) {
            prefs(ctx).edit().putString(KEY_CONFIG, json).commit();
        }
        syncShade(ctx);
        LogWidget.refreshAll(ctx);
        rearm(ctx);
    }

    /** Taps the app has not acknowledged, as a JSON array. Reading leaves them
     *  in place; see ackTaps. */
    static String pendingTaps(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONArray pending = readArray(p, KEY_PENDING);
            // taps from before they had ids (v0.2.55 and older)
            boolean changed = false;
            for (int i = 0; i < pending.length(); i++) {
                JSONObject t = pending.optJSONObject(i);
                if (t == null || t.has("u")) continue;
                put(t, "u", "old" + t.optLong("at") + t.optString("id"));
                changed = true;
            }
            if (changed) p.edit().putString(KEY_PENDING, pending.toString()).commit();
            return pending.toString();
        }
    }

    /** The app has these in its database. Its next config will include them,
     *  but may arrive a moment later (or may have arrived already, in which
     *  case `filed` lists them): folding the rest into the stored amounts here
     *  keeps the numbers right in either order. */
    static void ackTaps(Context ctx, JSONArray uids) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            JSONArray pending = readArray(p, KEY_PENDING);
            JSONObject done = cfg.optJSONObject("done");
            JSONObject amounts = done != null ? done.optJSONObject("amounts") : null;
            JSONArray keep = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject t = pending.optJSONObject(i);
                if (t == null) continue;
                String u = t.optString("u");
                if (!containsString(uids, u)) {
                    keep.put(t);
                    continue;
                }
                if (amounts == null || !t.optString("date").equals(done.optString("date"))
                        || containsString(done.optJSONArray("filed"), u)) {
                    continue;
                }
                String id = t.optString("id");
                put(amounts, id, applyTap(t, amounts.optInt(id, 0), targetOf(findChallenge(cfg, id))));
            }
            p.edit()
                    .putString(KEY_PENDING, keep.toString())
                    .putString(KEY_CONFIG, cfg.toString())
                    .commit();
        }
    }

    /** {date: [ids]} where taps the app has not filed yet decide whether a day
     *  is done, for the week widget's overlay: with `wantDone` the days they
     *  complete, without it the ones an undo took below the goal again. */
    static JSONObject overlay(Context ctx, boolean wantDone) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            JSONArray pending = readArray(p, KEY_PENDING);
            JSONObject stored = cfg.optJSONObject("done");
            String configDate = stored != null ? stored.optString("date") : "";
            JSONObject out = new JSONObject();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject t = pending.optJSONObject(i);
                if (t == null) continue;
                String id = t.optString("id");
                String date = t.optString("date");
                if (isDone(cfg, pending, id, date) != wantDone) continue;
                // "not done" needs the whole story of that day, and the config only
                // tells it for its own date
                if (!wantDone && !date.equals(configDate)) continue;
                JSONArray ids = out.optJSONArray(date);
                if (ids == null) ids = new JSONArray();
                if (!containsString(ids, id)) ids.put(id);
                put(out, date, ids);
            }
            return out;
        }
    }

    /** What the + widget draws, for today: one per goal that has + buttons. Once
     *  a day checks and minutes are finished from the reminder or the app. */
    static final class Row {
        String id;
        String name;
        String unit;
        int color = ACCENT;
        int amount;
        int target;
        boolean done;
        int[] steps = new int[0];
    }

    static List<Row> rows(Context ctx) {
        List<Row> out = new ArrayList<>();
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            JSONArray pending = readArray(p, KEY_PENDING);
            String today = today();
            JSONArray challenges = cfg.optJSONArray("challenges");
            for (int i = 0; challenges != null && i < challenges.length(); i++) {
                JSONObject ch = challenges.optJSONObject(i);
                if (ch == null || stepsOf(ch).length == 0) continue;
                out.add(rowOf(cfg, pending, ch, today));
            }
        }
        return out;
    }

    private static Row rowOf(JSONObject cfg, JSONArray pending, JSONObject ch, String today) {
        Row r = new Row();
        r.id = ch.optString("id");
        r.name = ch.optString("name", "");
        r.unit = ch.optString("unit", "");
        r.color = colorOf(ch);
        r.target = targetOf(ch);
        r.amount = amountOn(cfg, pending, r.id, today);
        r.done = isDone(cfg, pending, r.id, today);
        r.steps = stepsOf(ch);
        return r;
    }

    /** "+20 Push-ups" while the widget's last tap can still be taken back. */
    static String undoLabel(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject last = usableLast(p);
            if (last == null) return null;
            JSONObject ch = findChallenge(readObject(p, KEY_CONFIG), last.optString("id"));
            return ch == null ? null : "+" + last.optInt("n") + " " + ch.optString("name");
        }
    }

    private static JSONObject usableLast(SharedPreferences p) {
        JSONObject last = readObject(p, KEY_LAST);
        long age = System.currentTimeMillis() - last.optLong("at", 0);
        return last.optInt("n", 0) > 0 && age >= 0 && age < UNDO_MS && today().equals(last.optString("date"))
                ? last : null;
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
        JSONObject times = timesOf(cfg);
        for (String slot : new String[]{MORNING, EVENING}) {
            next = Math.min(next, nextFor(slot, times.optString(slot, ""), fired, today, tomorrow, now));
        }
        int untilSunday = 6 - weekdayIndex(today);
        next = Math.min(next, nextFor(SUNDAY, times.optString(SUNDAY, ""), fired,
                addDays(today, untilSunday), addDays(today, untilSunday + 7), now));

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
            JSONArray pending = readArray(p, KEY_PENDING);
            String today = day(now);

            // past midnight, yesterday's list has had its day
            Notification shown = shownGoals(ctx);
            if (shown != null && !today.equals(shown.extras.getString(EXTRA_DATE))) {
                NotificationManagerCompat.from(ctx).cancel(GOALS_NOTIFICATION_ID);
            }

            JSONArray snoozes = readArray(p, KEY_SNOOZES);
            JSONArray keep = new JSONArray();
            String post = null;
            JSONObject times = timesOf(cfg);
            for (String slot : new String[]{MORNING, EVENING}) {
                String at = times.optString(slot, "");
                if (!due(slot, at, fired, today, now)) continue;
                put(fired, slot, today + "@" + at);
                post = slot;
            }
            for (int i = 0; i < snoozes.length(); i++) {
                JSONObject s = snoozes.optJSONObject(i);
                if (s == null) continue;
                if (s.optLong("at") > now + 60_000L) keep.put(s);
                // one carried past midnight is dropped: it was about a day that is over
                else if (post == null && today.equals(s.optString("date"))) post = s.optString("slot", EVENING);
            }
            long quietUntil = GoalTimer.runningUntil(ctx);
            if (post != null && quietUntil > now) {
                // no sound in the middle of meditating: right after the gong instead
                keep = withoutSnooze(keep);
                keep.put(snoozeEntry(post, today, quietUntil + 60_000L));
            } else if (post != null) {
                postGoals(ctx, cfg, pending, post, today, false);
            }

            String sundayAt = times.optString(SUNDAY, "");
            if (weekdayIndex(today) == 6 && due(SUNDAY, sundayAt, fired, today, now)) {
                put(fired, SUNDAY, today + "@" + sundayAt);
                postWeek(ctx, cfg, pending, today);
            }

            p.edit().putString(KEY_FIRED, fired.toString()).putString(KEY_SNOOZES, keep.toString()).commit();
        }
        // the midnight alarm exists for this; any other one costs nothing extra
        ReadinessWidget.refreshAll(ctx);
        LogWidget.refreshAll(ctx);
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

    /** Done, on a notification or the widget: tops the day up to its target. */
    static void markDone(Context ctx, String id, String date, String src) {
        if (id == null || date == null) return;
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            p.edit().putString(KEY_PENDING, withTap(p, id, date, 0, src).toString()).commit();
        }
        afterTap(ctx);
    }

    /** A + button. Counts for the day it is tapped on, not the day a reminder
     *  was posted: an amount is about when it was done. The reminder stays,
     *  with the new count, until every goal is met. */
    static void add(Context ctx, String id, int n, String src) {
        if (id == null || n <= 0) return;
        boolean fromWidget = SRC_WIDGET.equals(src);
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            // removed in the app since this was drawn
            if (findChallenge(cfg, id) == null) return;
            String today = today();
            JSONArray pending = withTap(p, id, today, n, src);
            SharedPreferences.Editor e = p.edit().putString(KEY_PENDING, pending.toString());
            if (fromWidget) {
                JSONObject last = new JSONObject();
                put(last, "id", id);
                put(last, "n", n);
                put(last, "date", today);
                put(last, "at", System.currentTimeMillis());
                e.putString(KEY_LAST, last.toString());
            }
            e.commit();
        }
        afterTap(ctx);
    }

    /** The widget's Undo: the last + tap again, negative. An entry of its own
     *  rather than removing the first one, which the app may already have. */
    static void undo(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject last = usableLast(p);
            if (last != null) {
                p.edit()
                        .putString(KEY_PENDING, withTap(p, last.optString("id"), last.optString("date"),
                                -last.optInt("n"), SRC_WIDGET).toString())
                        .putString(KEY_LAST, "{}")
                        .commit();
            }
        }
        afterTap(ctx);
    }

    /** pending plus one tap; n = 0 stands for Done. Call under LOCK. */
    private static JSONArray withTap(SharedPreferences p, String id, String date, int n, String src) {
        JSONArray pending = readArray(p, KEY_PENDING);
        JSONObject t = new JSONObject();
        put(t, "u", UUID.randomUUID().toString());
        put(t, "id", id);
        put(t, "date", date);
        put(t, "at", System.currentTimeMillis());
        if (n != 0) put(t, "n", n);
        put(t, "src", SRC_WIDGET.equals(src) || SRC_TIMER.equals(src) ? src : SRC_NOTIFICATION);
        pending.put(t);
        return pending;
    }

    /** A goal timer ran to its end. The app logs the same session under the same
     *  uid if it is alive; the uid is what keeps that from counting twice. */
    static void logTimer(Context ctx, String uid, String id, int minutes, String date) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            if (findChallenge(cfg, id) == null) return;
            JSONArray pending = withTap(p, id, date, minutes, SRC_TIMER);
            put(pending.optJSONObject(pending.length() - 1), "u", uid);
            p.edit().putString(KEY_PENDING, pending.toString()).commit();
        }
        afterTap(ctx);
    }

    private static void afterTap(Context ctx) {
        syncShade(ctx);
        ReadinessWidget.refreshAll(ctx);
        LogWidget.refreshAll(ctx);
        RemindersPlugin.emitCompletion();
        rearm(ctx);
    }

    /** Brings the reminder in the shade up to date after anything was logged, and
     *  takes it away once all goals are met. Only one that is still showing:
     *  swiped away stays away. */
    private static void syncShade(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONObject cfg = readObject(p, KEY_CONFIG);
            JSONArray pending = readArray(p, KEY_PENDING);
            String today = today();
            if (openCount(cfg, pending, today) == 0) {
                // what was snoozed has nothing left to say
                p.edit().putString(KEY_SNOOZES, "[]").commit();
                NotificationManagerCompat.from(ctx).cancel(GOALS_NOTIFICATION_ID);
                return;
            }
            Notification shown = shownGoals(ctx);
            if (shown == null || !today.equals(shown.extras.getString(EXTRA_DATE))) return;
            if (!goalsText(cfg, pending, today).equals(shown.extras.getString(EXTRA_SHOWN))) {
                postGoals(ctx, cfg, pending, shown.extras.getString(EXTRA_SLOT, EVENING), today, true);
            }
        }
    }

    /** The goals reminder as it is in the shade now, null if it is not there. */
    private static Notification shownGoals(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return null;
        for (StatusBarNotification n : nm.getActiveNotifications()) {
            if (n.getId() == GOALS_NOTIFICATION_ID) return n.getNotification();
        }
        return null;
    }

    /** The Snooze button: the same reminder again in an hour. */
    static void snooze(Context ctx, String slot, String date) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            JSONArray snoozes = withoutSnooze(readArray(p, KEY_SNOOZES));
            snoozes.put(snoozeEntry(slot != null ? slot : EVENING, date != null ? date : today(),
                    System.currentTimeMillis() + SNOOZE_MS));
            p.edit().putString(KEY_SNOOZES, snoozes.toString()).commit();
        }
        NotificationManagerCompat.from(ctx).cancel(GOALS_NOTIFICATION_ID);
        rearm(ctx);
    }

    private static JSONObject snoozeEntry(String slot, String date, long at) {
        JSONObject s = new JSONObject();
        put(s, "id", GOALS);
        put(s, "slot", slot);
        put(s, "date", date);
        put(s, "at", at);
        return s;
    }

    // ---------------------------------------------------------------- notifications

    static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        // HIGH: a heads-up, because the morning one has to land while the phone
        // is still in his hand. Users can tone it down per channel.
        NotificationChannel daily = new NotificationChannel(
                CHANNEL_DAILY, "Morning and evening", NotificationManager.IMPORTANCE_HIGH);
        daily.setDescription("Your daily goals, while any of them is still open");
        nm.createNotificationChannel(daily);
        NotificationChannel week = new NotificationChannel(
                CHANNEL_WEEK, "Sunday summary", NotificationManager.IMPORTANCE_DEFAULT);
        week.setDescription("What you did this week");
        nm.createNotificationChannel(week);
        // LOW: there to look at, never a sound
        NotificationChannel timer = new NotificationChannel(
                CHANNEL_TIMER, "Running timer", NotificationManager.IMPORTANCE_LOW);
        timer.setDescription("Counts down while you meditate");
        nm.createNotificationChannel(timer);
        nm.deleteNotificationChannel(OLD_CHANNEL_PLANNED);
    }

    static boolean canPost(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
    }

    static void post(Context ctx, int id, Notification n) {
        ensureChannels(ctx);
        if (!canPost(ctx)) return;
        try {
            NotificationManagerCompat.from(ctx).notify(id, n);
        } catch (SecurityException ignored) {
            // permission revoked between the check and the call
        }
    }

    private static JSONObject timesOf(JSONObject cfg) {
        JSONObject times = cfg.optJSONObject("times");
        return times != null ? times : new JSONObject();
    }

    private static int openCount(JSONObject cfg, JSONArray pending, String date) {
        int open = 0;
        for (JSONObject ch : challengesOf(cfg)) if (!isDone(cfg, pending, ch.optString("id"), date)) open++;
        return open;
    }

    private static List<JSONObject> challengesOf(JSONObject cfg) {
        List<JSONObject> out = new ArrayList<>();
        JSONArray a = cfg.optJSONArray("challenges");
        for (int i = 0; a != null && i < a.length(); i++) {
            JSONObject ch = a.optJSONObject(i);
            if (ch != null) out.add(ch);
        }
        return out;
    }

    /** "30 of 50 reps", "once today", "done". */
    private static String stateText(JSONObject cfg, JSONArray pending, JSONObject ch, String today) {
        String id = ch.optString("id");
        String unit = ch.optString("unit");
        String detail = ch.optString("detail", "");
        int amount = amountOn(cfg, pending, id, today);
        if (isDone(cfg, pending, id, today)) return detail.isEmpty() ? "Done" : amount + " " + unit;
        if (detail.isEmpty()) return "Once today";
        return amount > 0 ? amount + " of " + detail : detail;
    }

    /** One line for the collapsed reminder: what is open, then what is done. */
    private static String goalsText(JSONObject cfg, JSONArray pending, String today) {
        List<String> open = new ArrayList<>();
        List<String> done = new ArrayList<>();
        for (JSONObject ch : challengesOf(cfg)) {
            boolean isDone = isDone(cfg, pending, ch.optString("id"), today);
            boolean counted = !ch.optString("detail").isEmpty();
            String name = ch.optString("name");
            if (isDone) done.add(name + " ✓");
            else open.add(counted ? name + " " + amountOn(cfg, pending, ch.optString("id"), today)
                    + "/" + targetOf(ch) : name);
        }
        open.addAll(done);
        return android.text.TextUtils.join(" · ", open);
    }

    /** The morning or evening reminder: every goal, with its own buttons. Android
     *  allows three buttons on a normal notification, so this one draws its own
     *  rows. Not posted when nothing is open.
     *  @param update same reminder, new count: no second sound or heads-up */
    private static void postGoals(Context ctx, JSONObject cfg, JSONArray pending, String slot, String today,
                                  boolean update) {
        List<JSONObject> all = challengesOf(cfg);
        int open = openCount(cfg, pending, today);
        JSONObject days = cfg.optJSONObject("planned");
        String what = MORNING.equals(slot) && days != null ? days.optString(today, "") : "";
        String plan = "run+workout".equals(what) ? "Run and workout planned"
                : "workout".equals(what) ? "Workout planned" : "run".equals(what) ? "Run planned" : "";
        if (open == 0 && plan.isEmpty()) return;

        String title = MORNING.equals(slot)
                ? "Good morning" + (open > 0 ? ", " + open + (open == 1 ? " goal" : " goals") + " today" : "")
                : open == all.size() ? open + (open == 1 ? " goal" : " goals") + " still open"
                : open + " of " + all.size() + " goals still open";
        String text = goalsText(cfg, pending, today);
        if (!plan.isEmpty()) title = plan + (open > 0 ? " · " + open + (open == 1 ? " goal" : " goals") : "");

        RemoteViews big = new RemoteViews(ctx.getPackageName(), R.layout.notif_goals);
        big.setTextViewText(R.id.notif_title, title);
        List<JSONObject> order = new ArrayList<>();
        for (JSONObject ch : all) if (!isDone(cfg, pending, ch.optString("id"), today)) order.add(ch);
        for (JSONObject ch : all) if (!order.contains(ch)) order.add(ch);
        int shown = order.size() > MAX_ROWS ? MAX_ROWS - 1 : order.size();
        for (int i = 0; i < shown; i++) big.addView(R.id.notif_rows, goalRow(ctx, cfg, pending, order.get(i), today));
        if (shown < order.size()) {
            big.setTextViewText(R.id.notif_more, (order.size() - shown) + " more in the app");
            big.setViewVisibility(R.id.notif_more, View.VISIBLE);
        }

        Bundle extras = new Bundle();
        extras.putString(EXTRA_SHOWN, text);
        extras.putString(EXTRA_SLOT, slot);
        extras.putString(EXTRA_DATE, today);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_DAILY)
                .setSmallIcon(R.drawable.ic_stat_laufwerk)
                .setContentTitle(title)
                .setContentText(text)
                .setColor(ACCENT)
                .setOnlyAlertOnce(update)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .addExtras(extras)
                .setContentIntent(openIntent(ctx, GOALS_NOTIFICATION_ID, "daily"));
        if (!all.isEmpty()) {
            b.setStyle(new NotificationCompat.DecoratedCustomViewStyle())
                    .setCustomBigContentView(big)
                    .addAction(0, "Snooze 1 h", actionIntent(ctx, ACTION_SNOOZE, slot, today, GOALS_NOTIFICATION_ID));
        }
        post(ctx, GOALS_NOTIFICATION_ID, b.build());
    }

    private static RemoteViews goalRow(Context ctx, JSONObject cfg, JSONArray pending, JSONObject ch, String today) {
        String id = ch.optString("id");
        boolean done = isDone(cfg, pending, id, today);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.notif_goal_row);
        v.setImageViewBitmap(R.id.notif_ring, LogWidget.ring(ctx, rowOf(cfg, pending, ch, today)));
        v.setTextViewText(R.id.notif_name, ch.optString("name"));
        int streak = streakBefore(cfg, pending, ch, today);
        String state = stateText(cfg, pending, ch, today);
        v.setTextViewText(R.id.notif_state, !done && streak >= 2 ? state + " · " + streak + " days in a row" : state);
        if (done) return v;
        int nid = notificationId(id);
        int[] steps = stepsOf(ch);
        if (steps.length > 0) {
            button(v, R.id.notif_btn1, "+" + steps[0], "Add " + steps[0] + ", " + ch.optString("name"),
                    addIntent(ctx, id, steps[0], SRC_NOTIFICATION));
            if (steps.length > 1) {
                button(v, R.id.notif_btn2, "+" + steps[1], "Add " + steps[1] + ", " + ch.optString("name"),
                        addIntent(ctx, id, steps[1], SRC_NOTIFICATION));
            }
        } else {
            if (ch.optBoolean("timer")) {
                button(v, R.id.notif_btn1, "Timer", ch.optString("name") + " timer",
                        openIntent(ctx, nid * 4, "timer:" + id));
            }
            button(v, R.id.notif_btn2, "Done", ch.optString("name") + " done",
                    actionIntent(ctx, ACTION_DONE, id, today, nid * 4 + 1));
        }
        return v;
    }

    private static void button(RemoteViews v, int viewId, String text, String description, PendingIntent pi) {
        v.setViewVisibility(viewId, View.VISIBLE);
        v.setTextViewText(viewId, text);
        v.setContentDescription(viewId, description);
        v.setOnClickPendingIntent(viewId, pi);
    }

    /** Sunday evening: what the week added up to. The app's numbers as of its last
     *  start, plus what was tapped since; runs are as of the last sync. */
    private static void postWeek(Context ctx, JSONObject cfg, JSONArray pending, String today) {
        String monday = addDays(today, -weekdayIndex(today));
        JSONObject week = cfg.optJSONObject("week");
        if (week == null) week = new JSONObject();
        boolean current = monday.equals(week.optString("start"));
        String known = cfg.optJSONObject("done") != null ? cfg.optJSONObject("done").optString("date") : "";
        JSONObject sums = current && week.optJSONObject("sums") != null ? week.optJSONObject("sums") : new JSONObject();
        JSONObject years = week.optJSONObject("years") != null ? week.optJSONObject("years") : new JSONObject();
        boolean sameYear = today.substring(0, 4).equals(week.optString("year"));

        List<String> lines = new ArrayList<>();
        List<String> brief = new ArrayList<>();
        int runs = current ? week.optInt("runs") : 0;
        if (runs > 0) brief.add(runs + (runs == 1 ? " run, " : " runs, ") + week.optString("km"));
        int workouts = current ? week.optInt("workouts") : 0;
        if (workouts > 0) brief.add(workouts + (workouts == 1 ? " workout" : " workouts"));
        lines.addAll(brief);

        List<JSONObject> all = challengesOf(cfg);
        for (JSONObject ch : all) {
            String id = ch.optString("id");
            int sum = sums.optInt(id);
            int since = 0;
            for (int i = 0; i < 7; i++) {
                String d = addDays(monday, i);
                if (d.compareTo(known) < 0 || d.compareTo(today) > 0) continue;
                since += amountOn(cfg, pending, id, d) - (d.equals(known) ? appAmount(cfg, id) : 0);
            }
            sum += since;
            if (sum <= 0) continue;
            String name = ch.optString("name");
            boolean check = ch.optString("detail").isEmpty();
            String line = check ? name + ": " + sum + (sum == 1 ? " day" : " days")
                    : name + ": " + grouped(sum) + " " + ch.optString("unit");
            int year = (sameYear ? years.optInt(id) : 0) + since;
            if (!check && year > sum) line += ", " + grouped(year) + " this year";
            lines.add(line);
            brief.add(check ? name + " " + sum + "x" : name + " " + grouped(sum));
        }
        int full = current ? week.optInt("fullDays") : 0;
        for (int i = 0; i < 7 && !all.isEmpty(); i++) {
            String d = addDays(monday, i);
            if (d.compareTo(known) >= 0 && d.compareTo(today) <= 0 && openCount(cfg, pending, d) == 0) full++;
        }
        if (full > 0) lines.add("All goals met on " + full + (full == 1 ? " day" : " of 7 days"));

        String text = brief.isEmpty() ? "A quiet one. A new week starts tomorrow." : android.text.TextUtils.join(" · ", brief);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_WEEK)
                .setSmallIcon(R.drawable.ic_stat_laufwerk)
                .setContentTitle("Your week")
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle()
                        .bigText(lines.isEmpty() ? text : android.text.TextUtils.join("\n", lines)))
                .setColor(ACCENT)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setAutoCancel(true)
                .setContentIntent(openIntent(ctx, WEEK_NOTIFICATION_ID, "daily"));
        post(ctx, WEEK_NOTIFICATION_ID, b.build());
    }

    private static int appAmount(JSONObject cfg, String id) {
        JSONObject done = cfg.optJSONObject("done");
        JSONObject amounts = done != null ? done.optJSONObject("amounts") : null;
        return amounts != null ? amounts.optInt(id, 0) : 0;
    }

    private static String grouped(int n) {
        return String.format(Locale.UK, "%,d", n);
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

    /** Stable per goal, for the request codes of its buttons. */
    private static int notificationId(String id) {
        return 1000 + (id.hashCode() & 0xfff);
    }

    static PendingIntent openIntent(Context ctx, int requestCode, String target) {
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

    /** Extras do not tell PendingIntents apart, so the data URI does: one per
     *  challenge, amount and place. */
    static PendingIntent addIntent(Context ctx, String id, int n, String src) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_ADD);
        i.setData(new Uri.Builder().scheme("laufwerk").authority(src).appendPath(id)
                .appendPath(String.valueOf(n)).build());
        i.putExtra(EXTRA_ID, id);
        i.putExtra(EXTRA_N, n);
        i.putExtra(EXTRA_SRC, src);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static PendingIntent undoIntent(Context ctx) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_UNDO);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent alarmIntent(Context ctx) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_ALARM);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ---------------------------------------------------------------- done & streaks

    /** One tap on top of an amount. Never below zero, as in the app. */
    private static int applyTap(JSONObject tap, int amount, int target) {
        return tap.has("n") ? Math.max(0, amount + tap.optInt("n")) : Math.max(amount, target);
    }

    /** The amount on `date`: the app's last word, then the taps it has not
     *  filed, in the order they were made. */
    private static int amountOn(JSONObject cfg, JSONArray pending, String id, String date) {
        JSONObject done = cfg.optJSONObject("done");
        int target = targetOf(findChallenge(cfg, id));
        int amount = 0;
        JSONArray filed = null;
        if (done != null && date.equals(done.optString("date"))) {
            JSONObject amounts = done.optJSONObject("amounts");
            if (amounts != null) {
                amount = amounts.optInt(id, 0);
                filed = done.optJSONArray("filed");
            } else if (containsString(done.optJSONArray("ids"), id)) {
                // a config written by v0.2.55 or older only knows done or not
                amount = target;
            }
        }
        for (int i = 0; i < pending.length(); i++) {
            JSONObject t = pending.optJSONObject(i);
            if (t == null || !id.equals(t.optString("id")) || !date.equals(t.optString("date"))) continue;
            if (containsString(filed, t.optString("u"))) continue;
            amount = applyTap(t, amount, target);
        }
        return amount;
    }

    private static boolean isDone(JSONObject cfg, JSONArray pending, String id, String date) {
        return amountOn(cfg, pending, id, date) >= targetOf(findChallenge(cfg, id));
    }

    private static int targetOf(JSONObject ch) {
        return ch == null ? 1 : Math.max(1, ch.optInt("target", 1));
    }

    private static int[] stepsOf(JSONObject ch) {
        JSONArray a = ch.optJSONArray("steps");
        int n = a == null ? 0 : Math.min(2, a.length());
        int[] out = new int[n];
        for (int i = 0; i < n; i++) out[i] = a.optInt(i);
        return out;
    }

    static String nameOf(Context ctx, String id) {
        JSONObject ch = findChallenge(readObject(prefs(ctx), KEY_CONFIG), id);
        return ch != null ? ch.optString("name", "Timer") : "Timer";
    }

    static int colorOf(Context ctx, String id) {
        JSONObject ch = findChallenge(readObject(prefs(ctx), KEY_CONFIG), id);
        return ch != null ? colorOf(ch) : ACCENT;
    }

    private static int colorOf(JSONObject ch) {
        try {
            return Color.parseColor(ch.optString("color", "#3987E5"));
        } catch (Exception e) {
            return ACCENT;
        }
    }

    /** The streak as it stands going into `today`. The app's count ends at
     *  `streakThrough`; days after that are walked here, from what the app
     *  said was done and from notification taps, so the number stays right
     *  on mornings when the app has not been opened for a while. */
    private static int streakBefore(JSONObject cfg, JSONArray pending, JSONObject ch, String today) {
        String id = ch.optString("id");
        String through = ch.optString("streakThrough", "");
        int base = ch.optInt("streak", 0);
        String d = addDays(today, -1);
        int extra = 0;
        for (int guard = 0; guard < 400; guard++) {
            if (d.equals(through)) return extra + base;
            if (!isDone(cfg, pending, id, d)) return extra;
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

    /** Without the goals reminder's own; also drops what older versions stored. */
    private static JSONArray withoutSnooze(JSONArray snoozes) {
        return new JSONArray();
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
