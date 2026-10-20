// Reminder notifications. The scheduling is native (RemindersPlugin.java,
// DailyReminders.java): an alarm has to fire with the app closed, and the
// WebView never runs in the background. The app's only job is to hand over
// WHAT to remind about, and to file the "Done" taps it gets back.
//
// Everything here is a no-op off-device, so the browser dev build is unchanged.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { DailyView } from "./derive/daily";
import { challengeHex, fmtTarget, isCheckOnly } from "./daily/presets";
import { addDays } from "./format";

export type NotificationPermission = "granted" | "denied" | "prompt" | "prompt-with-rationale";

export interface ReminderStatus {
  /** the runtime permission; reported as granted before Android 13, which had none */
  permission: NotificationPermission;
  /** notifications switched on for the app as a whole (system settings) */
  enabled: boolean;
  /** alarms are exact; false means they may arrive some minutes late */
  exact: boolean;
}

/** What the native side needs, as one JSON blob. Times are local "HH:MM". */
export interface ReminderConfig {
  challenges: {
    id: string;
    name: string;
    /** "50 reps", shown in the notification */
    detail: string;
    at: string | null;
    /** consecutive days done ending `streakThrough` (yesterday) */
    streak: number;
    streakThrough: string;
    /** accent colour for the notification */
    color: string;
  }[];
  /** what the app knows is done, and for which day */
  done: { date: string; ids: string[] };
  /** planned runs/workouts by date ("run", "workout", "run+workout") */
  planned: { at: string | null; days: Record<string, string> };
}

export function buildReminderConfig(
  daily: DailyView,
  planned: Record<string, string>,
  opts: { dailyOn: boolean; plannedOn: boolean; plannedAt: string },
): ReminderConfig {
  const yesterday = addDays(daily.date, -1);
  return {
    challenges: opts.dailyOn
      ? daily.items.map((it) => ({
          id: it.challenge.id,
          name: it.challenge.name,
          detail: isCheckOnly(it.challenge) ? "" : fmtTarget(it.challenge),
          at: it.challenge.remindAt,
          // the streak as it stood at the end of yesterday: the reminder only
          // fires while today is still open, so "keep it going" means this
          streak: it.done ? it.streak.current - 1 : it.streak.current,
          streakThrough: yesterday,
          color: challengeHex(it.challenge.color),
        }))
      : [],
    done: { date: daily.date, ids: daily.items.filter((i) => i.done).map((i) => i.challenge.id) },
    planned: { at: opts.plannedOn ? opts.plannedAt : null, days: opts.plannedOn ? planned : {} },
  };
}

interface RemindersPlugin {
  configure(o: { config: string }): Promise<void>;
  status(): Promise<ReminderStatus>;
  requestPermission(): Promise<ReminderStatus>;
  openSettings(o: { target: "notifications" | "exact" }): Promise<void>;
  /** Done taps from notifications since the last call, as a JSON array */
  consumeCompletions(): Promise<{ items: string }>;
  test(): Promise<void>;
  addListener(event: "completion", cb: () => void): Promise<PluginListenerHandle>;
  addListener(event: "open", cb: (d: { target?: string }) => void): Promise<PluginListenerHandle>;
}

const Reminders = registerPlugin<RemindersPlugin>("Reminders");
export const remindersAvailable = Capacitor.isNativePlatform();

let lastConfig: string | null = null;

/** Hands the config over; skipped when nothing changed, because every write
 *  re-arms the alarm. */
export async function configureReminders(config: ReminderConfig): Promise<void> {
  if (!remindersAvailable) return;
  const json = JSON.stringify(config);
  if (json === lastConfig) return;
  lastConfig = json;
  await Reminders.configure({ config: json }).catch((e) => {
    lastConfig = null;
    console.warn("[reminders] configure failed", e);
  });
}

const UNAVAILABLE: ReminderStatus = { permission: "denied", enabled: false, exact: false };

export async function reminderStatus(): Promise<ReminderStatus> {
  if (!remindersAvailable) return UNAVAILABLE;
  return Reminders.status().catch(() => UNAVAILABLE);
}

/** Asks for the notification permission if it can still be asked for. Once
 *  Android stops showing the prompt, only the system settings can grant it. */
export async function requestReminderPermission(): Promise<ReminderStatus> {
  if (!remindersAvailable) return UNAVAILABLE;
  return Reminders.requestPermission().catch(() => reminderStatus());
}

export async function openReminderSettings(target: "notifications" | "exact" = "notifications"): Promise<void> {
  if (!remindersAvailable) return;
  await Reminders.openSettings({ target }).catch(() => {});
}

export async function sendTestReminder(): Promise<void> {
  if (!remindersAvailable) return;
  await Reminders.test();
}

export interface NativeCompletion {
  id: string;
  date: string;
  at: number;
}

export async function consumeNativeCompletions(): Promise<NativeCompletion[]> {
  if (!remindersAvailable) return [];
  try {
    const { items } = await Reminders.consumeCompletions();
    const parsed = JSON.parse(items || "[]") as NativeCompletion[];
    return Array.isArray(parsed) ? parsed.filter((c) => c && typeof c.id === "string" && typeof c.date === "string") : [];
  } catch {
    return [];
  }
}

export function onNativeCompletion(cb: () => void): () => void {
  if (!remindersAvailable) return () => {};
  const sub = Reminders.addListener("completion", cb);
  return () => void sub.then((s) => s.remove()).catch(() => {});
}

/** A notification was tapped: `target` says where it wants to land. */
export function onNotificationOpen(cb: (target: string) => void): () => void {
  if (!remindersAvailable) return () => {};
  const sub = Reminders.addListener("open", (d) => cb(d.target ?? "today"));
  return () => void sub.then((s) => s.remove()).catch(() => {});
}
