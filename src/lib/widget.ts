// Feeds the Android home-screen widget: a compact snapshot goes into
// Preferences (SharedPreferences "CapacitorStorage" on device), where the
// native ReadinessWidget reads it.
//
// The widget's main content is the week, so `days` is the important field here;
// the score and the counters are the summary line above it. `date` and
// `weekStart` let the widget roll itself over at midnight without the app:
// a daily-challenge widget that still shows yesterday's ticks as today's at
// 7am is worse than no widget.
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import type { FabResult } from "./derive/fabScore";
import type { TrainingWeek } from "./derive/trainingWeek";
import { challengeHex } from "./daily/presets";
import { isoDate } from "./format";

/** Deliberately short keys: this is JSON in a SharedPreferences string. */
export interface WidgetDay {
  /** weekday label, "Mo".."Su" */
  l: string;
  /** session letters completed that day */
  w: string[];
  /** a run was logged */
  run: boolean;
  /** session letters planned and still outstanding */
  pw: string[];
  /** a run is planned and still outstanding */
  pr: boolean;
  /** rest: either deliberately planned or an empty day in the past */
  rest: boolean;
  restPlanned: boolean;
  /** today */
  t: boolean;
  /** per daily challenge, in `daily.items` order: 1 done, 0 not done (open
   *  today, missed before), -1 does not apply (future, or before it existed) */
  dd: number[];
}

export interface WidgetDailyItem {
  id: string;
  /** colour, hex */
  c: string;
  done: boolean;
}

export interface WidgetData {
  /** -1 when there is no readiness yet; the widget then skips the ring */
  score: number;
  verdict: string; // "Train" | "Easy only" | "Rest" | ""
  color: string; // verdict hex
  weekLine: string; // "Runs 1/2 · Cali 2/3 · 5.2 km"
  done: number;
  planned: number;
  caliDone: number;
  caliPlanned: number;
  /** pre-formatted, so the widget never does unit maths */
  km: string;
  /** workouts are switched on: draw their stamps and their bar */
  caliOn: boolean;
  /** today's challenges; null when the feature is off */
  daily: { items: WidgetDailyItem[]; done: number; total: number } | null;
  /** the local date this snapshot calls today, and its week's Monday */
  date: string;
  weekStart: string;
  days: WidgetDay[];
  updatedAt: number;
}

const VERDICT_META: Record<string, { word: string; color: string }> = {
  train: { word: "Train", color: "#0ca30c" },
  easy: { word: "Easy only", color: "#fab219" },
  rest: { word: "Rest", color: "#d03b3b" },
};

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const DD: Record<string, number> = { done: 1, open: 0, missed: 0, na: -1 };

/** Same rules as the in-app week strip, so the two never disagree. */
function toWidgetDays(week: TrainingWeek, caliOn: boolean, dailyOn: boolean): WidgetDay[] {
  return week.days.map((d, i) => {
    const w = caliOn ? d.sessions.map((s) => s.planId) : [];
    const pw = caliOn ? d.slots.filter((s) => s.kind === "workout" && !s.fulfilled).map((s) => s.planId ?? "?") : [];
    const pr = d.slots.some((s) => s.kind === "run" && !s.fulfilled);
    const restPlanned = d.slots.some((s) => s.kind === "rest");
    const run = d.runs.length > 0;
    const dd = dailyOn ? d.daily.map((s) => DD[s]) : [];
    const empty = !run && !w.length && !pw.length && !pr && !restPlanned;
    return {
      l: WEEKDAYS[i],
      w,
      run,
      pw,
      pr,
      // a past day with nothing on it reads as rest too, just fainter; not
      // when challenge dots already say what that day held
      rest: restPlanned || (empty && d.isPast && !dd.some((v) => v >= 0)),
      restPlanned,
      t: d.isToday,
      dd,
    };
  });
}

/** Built from the CURRENT week only (weeksBack 0), which holds today: the
 *  challenge list, the per-day dots and today's bar then all come from one
 *  query and cannot fall out of step. */
export function buildWidgetData(
  fab: FabResult | null,
  week: TrainingWeek,
  flags: { caliOn: boolean; dailyOn: boolean },
): WidgetData {
  const meta = fab?.verdict != null ? VERDICT_META[fab.verdict] : undefined;
  const challenges = week.daily.challenges;
  const dailyOn = flags.dailyOn && challenges.length > 0;
  const today = week.days.find((d) => d.isToday);
  const items = challenges.map((c, i) => ({
    id: c.id,
    c: challengeHex(c.color),
    done: today?.daily[i] === "done",
  }));
  return {
    score: fab?.score != null && meta ? fab.score : -1,
    verdict: meta?.word ?? "",
    color: meta?.color ?? "#C3C2B7",
    weekLine: `Runs ${week.runs.done}/${week.runs.planned} · Cali ${week.workouts.done}/${week.workouts.planned} · ${week.runs.km.toFixed(1)} km`,
    done: week.runs.done,
    planned: week.runs.planned,
    caliDone: week.workouts.done,
    caliPlanned: week.workouts.planned,
    km: week.runs.km.toFixed(1) + " km",
    caliOn: flags.caliOn,
    daily: dailyOn ? { items, done: items.filter((i) => i.done).length, total: items.length } : null,
    date: today?.date ?? isoDate(new Date()),
    weekStart: week.weekStartIso,
    days: toWidgetDays(week, flags.caliOn, dailyOn),
    updatedAt: Date.now(),
  };
}

let lastWritten: string | null = null;

export async function writeWidgetData(data: WidgetData): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  // updatedAt changes every call, so compare without it
  const key = JSON.stringify({ ...data, updatedAt: 0 });
  if (key === lastWritten) return;
  lastWritten = key;
  await Preferences.set({ key: "widgetData", value: JSON.stringify(data) }).catch(() => {
    lastWritten = null;
  });
}
