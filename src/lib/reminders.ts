// Reminder notifications. The scheduling is native (RemindersPlugin.java,
// DailyReminders.java): an alarm has to fire with the app closed, and the
// WebView never runs in the background. The app's only job is to hand over
// WHAT to remind about, and to file the "Done" taps it gets back.
//
// Everything here is a no-op off-device, so the browser dev build is unchanged.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { DailyView } from "./derive/daily";
import type { TrainingWeek } from "./derive/trainingWeek";
import type { ReminderParams } from "../store/settingsStore";
import { addSteps, challengeHex, fmtTarget, isCheckOnly, isTimed, unitWord } from "./daily/presets";
import { addDays } from "./format";
import { playGong } from "./daily/gong";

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
    /** what the + buttons add; empty for a once-a-day check and for minutes,
     *  which get Done instead and are left off the + widget */
    steps: number[];
    /** counted in minutes: the notification also offers the timer */
    timer: boolean;
    target: number;
    /** "reps", to write "30 of 50 reps" */
    unit: string;
    /** consecutive days done ending `streakThrough` (yesterday) */
    streak: number;
    streakThrough: string;
    /** accent colour for the notification */
    color: string;
  }[];
  /** what the app knows is done, and for which day; `amounts` by challenge, and
   *  `filed` the native taps those amounts already include */
  done: { date: string; ids: string[]; amounts: Record<string, number>; filed: string[] };
  /** planned runs/workouts by date ("run", "workout", "run+workout") */
  planned: Record<string, string>;
  /** when to remind; "" = off */
  times: { morning: string; evening: string; sunday: string };
  /** this week as the app knows it, for the Sunday summary */
  week: {
    start: string;
    year: string;
    runs: number;
    km: string;
    workouts: number;
    /** by goal, Monday up to and including today */
    sums: Record<string, number>;
    years: Record<string, number>;
    /** days before today on which every goal was met */
    fullDays: number;
  };
}

export function buildReminderConfig(
  daily: DailyView,
  week: TrainingWeek,
  planned: Record<string, string>,
  opts: { dailyOn: boolean; caliOn: boolean; reminders: ReminderParams },
): ReminderConfig {
  const yesterday = addDays(daily.date, -1);
  const r = opts.reminders;
  return {
    challenges: opts.dailyOn
      ? daily.items.map((it) => ({
          id: it.challenge.id,
          name: it.challenge.name,
          detail: isCheckOnly(it.challenge) ? "" : fmtTarget(it.challenge),
          steps: isTimed(it.challenge) ? [] : addSteps({ ...it.challenge, target: it.target }),
          timer: isTimed(it.challenge),
          target: it.target,
          unit: unitWord(it.challenge, it.target),
          // the streak as it stood at the end of yesterday: the reminder only
          // fires while today is still open, so "keep it going" means this
          streak: it.done ? it.streak.current - 1 : it.streak.current,
          streakThrough: yesterday,
          color: challengeHex(it.challenge.color),
        }))
      : [],
    done: {
      date: daily.date,
      ids: daily.items.filter((i) => i.done).map((i) => i.challenge.id),
      amounts: Object.fromEntries(daily.items.map((i) => [i.challenge.id, i.amount])),
      filed: daily.items.flatMap((i) => i.filed),
    },
    planned: r.planned ? planned : {},
    times: {
      morning: r.morning ? r.morningAt : "",
      evening: r.evening && opts.dailyOn ? r.eveningAt : "",
      sunday: r.sunday ? r.sundayAt : "",
    },
    week: {
      start: week.weekStartIso,
      year: daily.date.slice(0, 4),
      runs: week.runs.done,
      km: `${week.runs.km.toFixed(1)} km`,
      workouts: opts.caliOn ? week.workouts.done : 0,
      sums: Object.fromEntries(daily.items.map((i) => [i.challenge.id, i.week])),
      years: Object.fromEntries(daily.items.map((i) => [i.challenge.id, i.year])),
      fullDays: week.days.filter((d) => d.isPast && d.daily.length > 0 && d.daily.every((s) => s === "done")).length,
    },
  };
}

interface RemindersPlugin {
  configure(o: { config: string }): Promise<void>;
  status(): Promise<ReminderStatus>;
  requestPermission(): Promise<ReminderStatus>;
  openSettings(o: { target: "notifications" | "exact" }): Promise<void>;
  /** taps on notifications and the widget not yet acknowledged, as a JSON array */
  pendingTaps(): Promise<{ items: string }>;
  /** these are in the database now; the native side may forget them */
  ackTaps(o: { uids: string[] }): Promise<void>;
  test(): Promise<void>;
  /** rings the gong at `endsAt` and logs the minutes, app or no app */
  startTimer(o: { uid: string; id: string; minutes: number; date: string; endsAt: number }): Promise<void>;
  cancelTimer(o: { uid: string }): Promise<void>;
  previewGong(): Promise<void>;
  /** `control`: point the volume keys at the alarm volume, or back */
  alarmVolume(o: { control: boolean }): Promise<{ volume: number }>;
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

export async function startNativeTimer(run: {
  uid: string;
  challengeId: string;
  minutes: number;
  date: string;
  endsAt: number;
}): Promise<void> {
  if (!remindersAvailable) return;
  const { uid, challengeId: id, minutes, date, endsAt } = run;
  await Reminders.startTimer({ uid, id, minutes, date, endsAt }).catch((e) => console.warn("[timer] not armed", e));
}

export async function cancelNativeTimer(uid: string): Promise<void> {
  if (!remindersAvailable) return;
  await Reminders.cancelTimer({ uid }).catch(() => {});
}

export async function previewGong(): Promise<void> {
  if (!remindersAvailable) return playGong();
  await Reminders.previewGong().catch(() => {});
}

/** The alarm volume (0 = the gong is silent); null where there is none. */
export async function alarmVolume(control: boolean): Promise<number | null> {
  if (!remindersAvailable) return null;
  return Reminders.alarmVolume({ control }).then((r) => r.volume).catch(() => null);
}

/** One tap on a notification or widget button. */
export interface NativeTap {
  u: string;
  id: string;
  date: string;
  at: number;
  /** what a + button added (negative for an undo); absent for Done */
  n?: number;
  src?: "notification" | "widget" | "timer";
}

/** Reads the taps without removing them: they stay stored natively until
 *  ackNativeTaps, so an app killed in between files them next time. */
export async function pendingNativeTaps(): Promise<NativeTap[]> {
  if (!remindersAvailable) return [];
  try {
    const { items } = await Reminders.pendingTaps();
    const parsed = JSON.parse(items || "[]") as NativeTap[];
    return Array.isArray(parsed)
      ? parsed.filter((t) => t && typeof t.u === "string" && typeof t.id === "string" && typeof t.date === "string")
      : [];
  } catch {
    return [];
  }
}

export async function ackNativeTaps(uids: string[]): Promise<void> {
  if (!remindersAvailable || !uids.length) return;
  await Reminders.ackTaps({ uids }).catch(() => {});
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
