package at.fmajcen.laufwerk;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.lang.ref.WeakReference;

/**
 * The web app's handle on DailyReminders (src/lib/reminders.ts is the other
 * side). Registered in MainActivity, since it lives in the app, not in npm.
 */
@CapacitorPlugin(
        name = "Reminders",
        permissions = {
                @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
        }
)
public class RemindersPlugin extends Plugin {

    /** For the receiver, which runs outside any plugin call but in the same
     *  process: a tap made while the app is open is filed straight away. */
    private static WeakReference<RemindersPlugin> instance = new WeakReference<>(null);

    @Override
    public void load() {
        instance = new WeakReference<>(this);
        DailyReminders.ensureChannels(getContext());
    }

    static void emitCompletion() {
        RemindersPlugin plugin = instance.get();
        if (plugin == null) return;
        try {
            plugin.notifyListeners("completion", new JSObject());
        } catch (Exception ignored) {
            // the bridge is gone; the app files it on its next start instead
        }
    }

    /** Also called for the launch intent on a cold start (BridgeActivity.load),
     *  before the page exists, so the event is retained until JS listens. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) return;
        String target = intent.getStringExtra(DailyReminders.EXTRA_OPEN);
        if (target == null) return;
        // consumed, so a recreated activity cannot replay it
        intent.removeExtra(DailyReminders.EXTRA_OPEN);
        JSObject data = new JSObject();
        data.put("target", target);
        notifyListeners("open", data, true);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        String config = call.getString("config");
        if (config == null) {
            call.reject("config missing");
            return;
        }
        DailyReminders.configure(getContext(), config);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(statusObject());
    }

    /** Android 13+ only has the runtime permission; before that notifications
     *  are allowed unless switched off in settings, which `enabled` reports. */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionCallback");
        } else {
            call.resolve(statusObject());
        }
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        // a fresh grant may arrive after an alarm was armed against a refusal;
        // nothing to re-arm (posting checks at fire time), just report back
        call.resolve(statusObject());
    }

    private JSObject statusObject() {
        JSObject o = new JSObject();
        String permission = "granted";
        if (Build.VERSION.SDK_INT >= 33) {
            PermissionState state = getPermissionState("notifications");
            permission = state != null ? state.toString() : "prompt";
        }
        o.put("permission", permission);
        o.put("enabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        o.put("exact", DailyReminders.canExact(getContext()));
        return o;
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String target = call.getString("target", "notifications");
        String pkg = getContext().getPackageName();
        Intent intent;
        if ("exact".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg));
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void pendingTaps(PluginCall call) {
        JSObject o = new JSObject();
        o.put("items", DailyReminders.pendingTaps(getContext()));
        call.resolve(o);
    }

    @PluginMethod
    public void ackTaps(PluginCall call) {
        JSArray uids = call.getArray("uids");
        if (uids != null) DailyReminders.ackTaps(getContext(), uids);
        call.resolve();
    }

    @PluginMethod
    public void startTimer(PluginCall call) {
        String uid = call.getString("uid");
        String id = call.getString("id");
        String date = call.getString("date");
        Integer minutes = call.getInt("minutes");
        Long endsAt = call.getLong("endsAt");
        if (uid == null || id == null || date == null || minutes == null || endsAt == null) {
            call.reject("timer incomplete");
            return;
        }
        GoalTimer.start(getContext(), uid, id, minutes, date, endsAt);
        call.resolve();
    }

    @PluginMethod
    public void cancelTimer(PluginCall call) {
        GoalTimer.cancel(getContext(), call.getString("uid"));
        call.resolve();
    }

    @PluginMethod
    public void previewGong(PluginCall call) {
        GoalTimer.playGong(getContext(), null);
        call.resolve();
    }

    @PluginMethod
    public void alarmVolume(PluginCall call) {
        boolean control = Boolean.TRUE.equals(call.getBoolean("control", false));
        getActivity().runOnUiThread(() -> getActivity().setVolumeControlStream(
                control ? AudioManager.STREAM_ALARM : AudioManager.USE_DEFAULT_STREAM_TYPE));
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        JSObject o = new JSObject();
        o.put("volume", am != null ? am.getStreamVolume(AudioManager.STREAM_ALARM) : 1);
        call.resolve(o);
    }

    @PluginMethod
    public void test(PluginCall call) {
        DailyReminders.postTest(getContext());
        call.resolve();
    }
}
