package at.fmajcen.laufwerk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Every way into the reminder system from outside the app: the alarm itself,
 * the end of a goal timer,
 * the buttons on notifications and the + widget, and the system broadcasts after
 * which alarms are gone or wrong (reboot, an app update, a clock or time zone
 * change; the alarm is wall-clock based, so the last two move "07:30").
 *
 * Not exported: the system still delivers its own broadcasts to it, and nothing
 * outside the app can fire the actions.
 */
public class ReminderReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) return;
        switch (action) {
            case DailyReminders.ACTION_ALARM:
                DailyReminders.onAlarm(context);
                break;
            case DailyReminders.ACTION_DONE:
                DailyReminders.markDone(context,
                        intent.getStringExtra(DailyReminders.EXTRA_ID),
                        intent.getStringExtra(DailyReminders.EXTRA_DATE),
                        intent.getStringExtra(DailyReminders.EXTRA_SRC));
                break;
            case DailyReminders.ACTION_ADD:
                DailyReminders.add(context,
                        intent.getStringExtra(DailyReminders.EXTRA_ID),
                        intent.getIntExtra(DailyReminders.EXTRA_N, 0),
                        intent.getStringExtra(DailyReminders.EXTRA_SRC));
                break;
            case DailyReminders.ACTION_UNDO:
                DailyReminders.undo(context);
                break;
            case GoalTimer.ACTION_END:
                GoalTimer.onEnd(context, intent.getStringExtra(GoalTimer.EXTRA_UID), goAsync());
                break;
            case DailyReminders.ACTION_SNOOZE:
                DailyReminders.snooze(context,
                        intent.getStringExtra(DailyReminders.EXTRA_ID),
                        intent.getStringExtra(DailyReminders.EXTRA_DATE));
                break;
            default:
                // BOOT_COMPLETED, MY_PACKAGE_REPLACED, TIME_SET, TIMEZONE_CHANGED
                DailyReminders.rearm(context);
                ReadinessWidget.refreshAll(context);
                LogWidget.refreshAll(context);
                break;
        }
    }
}
