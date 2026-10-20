// Notification permission, as React state. Re-read on every return to the
// foreground: the usual way to fix a blocked permission is the system settings
// screen, and the app must notice when he comes back from it.
import { useCallback, useEffect, useState } from "react";
import { App as CapApp } from "@capacitor/app";
import {
  openReminderSettings,
  reminderStatus,
  remindersAvailable,
  requestReminderPermission,
  type ReminderStatus,
} from "./reminders";

export function useReminderStatus(): {
  status: ReminderStatus | null;
  /** asks if Android still allows asking, else opens the settings screen */
  fix: () => Promise<ReminderStatus | null>;
} {
  const [status, setStatus] = useState<ReminderStatus | null>(null);

  useEffect(() => {
    if (!remindersAvailable) return;
    let alive = true;
    const read = () => void reminderStatus().then((s) => alive && setStatus(s));
    read();
    const sub = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) read();
    });
    return () => {
      alive = false;
      void sub.then((s) => s.remove()).catch(() => {});
    };
  }, []);

  const fix = useCallback(async () => {
    if (!remindersAvailable) return null;
    const now = await reminderStatus();
    // "denied" means Android will not show the prompt again; and a granted
    // permission with notifications switched off is only fixable there too
    if (now.permission === "denied" || (now.permission === "granted" && !now.enabled)) {
      await openReminderSettings("notifications");
      return now;
    }
    const after = await requestReminderPermission();
    setStatus(after);
    return after;
  }, []);

  return { status, fix };
}

export function remindersBlocked(s: ReminderStatus | null): boolean {
  return s != null && (s.permission !== "granted" || !s.enabled);
}
