package at.fmajcen.laufwerk;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

/**
 * The end of a goal timer (meditation): a gong, and the minutes logged.
 *
 * Native because it has to come on time with the phone locked, when the WebView
 * is throttled or gone. One alarm of the "alarm clock" kind, which Android never
 * delays to save battery; the price is the alarm symbol in the status bar while
 * it runs. The gong plays at the alarm volume, so it also comes on silent.
 */
final class GoalTimer {

    static final String ACTION_END = "at.fmajcen.laufwerk.TIMER_END";
    static final String EXTRA_UID = "uid";

    private static final String TAG = "GoalTimer";
    private static final String PREFS = "LaufwerkGoalTimer";
    private static final String GONG = "public/gong.wav";
    /** a broadcast may run for 10 s; the gong is 7.5 s long */
    private static final long GONG_LIMIT_MS = 9000;

    /** held while it sounds: an unreferenced player can be collected mid-note */
    private static MediaPlayer player;

    private GoalTimer() {}

    static void start(Context ctx, String uid, String id, int minutes, String date, long endsAt) {
        prefs(ctx).edit().clear()
                .putString("uid", uid).putString("id", id).putInt("minutes", minutes)
                .putString("date", date).putLong("endsAt", endsAt).commit();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent end = endIntent(ctx, uid);
        if (DailyReminders.canExact(ctx)) {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(endsAt,
                    DailyReminders.openIntent(ctx, 8, "timer:" + id)), end);
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, end);
        }
    }

    static void cancel(Context ctx, String uid) {
        if (uid == null || !uid.equals(prefs(ctx).getString("uid", null))) return;
        prefs(ctx).edit().clear().commit();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(endIntent(ctx, uid));
    }

    /** When the running session ends; 0 when none is running. */
    static long runningUntil(Context ctx) {
        return prefs(ctx).getLong("endsAt", 0);
    }

    /** The alarm. Logs first, so the minutes are safe whatever the sound does. */
    static void onEnd(Context ctx, String uid, BroadcastReceiver.PendingResult result) {
        SharedPreferences p = prefs(ctx);
        String id = p.getString("id", null);
        // ended early in the same moment
        if (id == null || uid == null || !uid.equals(p.getString("uid", null))) {
            result.finish();
            return;
        }
        int minutes = p.getInt("minutes", 0);
        String date = p.getString("date", DailyReminders.today());
        p.edit().clear().commit();
        DailyReminders.logTimer(ctx, uid, id, minutes, date);
        playGong(ctx, result::finish);
    }

    /** Main thread. `done` runs once, when it has faded or could not play. */
    static void playGong(Context ctx, Runnable done) {
        Handler main = new Handler(Looper.getMainLooper());
        main.post(() -> {
            stopGong();
            boolean[] finished = {false};
            Runnable finish = () -> {
                if (finished[0]) return;
                finished[0] = true;
                if (done != null) done.run();
            };
            MediaPlayer mp = new MediaPlayer();
            player = mp;
            try (AssetFileDescriptor fd = ctx.getAssets().openFd(GONG)) {
                mp.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build());
                mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
                mp.setOnCompletionListener(x -> {
                    if (player == mp) stopGong();
                    finish.run();
                });
                mp.prepare();
                mp.start();
                main.postDelayed(finish, GONG_LIMIT_MS);
            } catch (Exception e) {
                Log.w(TAG, "gong failed", e);
                stopGong();
                finish.run();
            }
        });
    }

    private static void stopGong() {
        if (player == null) return;
        player.release();
        player = null;
    }

    private static PendingIntent endIntent(Context ctx, String uid) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_END);
        i.putExtra(EXTRA_UID, uid);
        return PendingIntent.getBroadcast(ctx, 0, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
