// Pure daily-challenge predicates: what counts as done, streaks, and the state
// of one challenge on one day. The Today card, the week strip, the widget
// payload and the notification text all read these, so they cannot disagree.
import type { ChallengeLogRow, ChallengePart, ChallengeRow } from "../db/schema";
import { addDays, isoDate } from "../format";
import { weekStartOf } from "./weekly";

/** done: target met · open: today, not yet · missed: a past day it applied to ·
 *  na: the future, or before the challenge existed (never counts against it) */
export type DayState = "done" | "open" | "missed" | "na";

export function logId(date: string, challengeId: string): string {
  return `${date}|${challengeId}`;
}

export function isLogDone(log: ChallengeLogRow | undefined): boolean {
  return !!log && log.amount >= Math.max(1, log.target);
}

/** The taps of a day; one logged before taps were kept counts as a single one. */
export function partsOf(l: ChallengeLogRow): ChallengePart[] {
  return l.parts ?? (l.amount > 0 ? [{ u: `${l.id}|base`, n: l.amount, at: l.updatedAt, src: l.source ?? "app" }] : []);
}

/** The same day from two places: every tap once, whichever side it is on. */
export function mergeLogs(a: ChallengeLogRow, b: ChallengeLogRow): ChallengeLogRow {
  const [newer, older] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a];
  const byUid = new Map(partsOf(newer).map((p) => [p.u, p]));
  for (const p of partsOf(older)) if (!byUid.has(p.u)) byUid.set(p.u, p);
  const parts = [...byUid.values()].sort((x, y) => x.at - y.at);
  return { ...newer, parts, amount: Math.max(0, parts.reduce((s, p) => s + p.n, 0)) };
}

export function dayState(c: ChallengeRow, date: string, today: string, log: ChallengeLogRow | undefined): DayState {
  // a logged day is done even before `since`: a retro-logged day still happened
  if (isLogDone(log)) return "done";
  if (date > today || date < c.since) return "na";
  return date === today ? "open" : "missed";
}

export interface Streak {
  /** consecutive days done, ending today if today is done, else ending
   *  yesterday: an open today does not break a streak until the day is over */
  current: number;
  best: number;
}

export function streakOf(doneDates: Set<string>, today: string): Streak {
  let current = 0;
  let d = doneDates.has(today) ? today : addDays(today, -1);
  while (doneDates.has(d)) {
    current++;
    d = addDays(d, -1);
  }
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of [...doneDates].sort()) {
    run = prev != null && addDays(prev, 1) === date ? run + 1 : 1;
    best = Math.max(best, run);
    prev = date;
  }
  return { current, best: Math.max(best, current) };
}

export interface ChallengeToday {
  challenge: ChallengeRow;
  amount: number;
  /** today's target: the logged snapshot if there is one, else the current */
  target: number;
  done: boolean;
  streak: Streak;
  /** done days among the last 30, or since it was added if that is shorter */
  recent: { done: number; days: number };
  /** every date it was done, for the history grid */
  doneDates: Set<string>;
  /** everything logged this calendar year, in the challenge's unit */
  year: number;
  /** and since Monday */
  week: number;
  /** ids of today's taps, so the native side knows which of its own are in */
  filed: string[];
}

export interface DailyView {
  date: string;
  items: ChallengeToday[];
  done: number;
  total: number;
}

export function deriveDaily(challenges: ChallengeRow[], logs: ChallengeLogRow[], today: string): DailyView {
  const byChallenge = new Map<string, ChallengeLogRow[]>();
  for (const l of logs) {
    const list = byChallenge.get(l.challengeId) ?? [];
    list.push(l);
    byChallenge.set(l.challengeId, list);
  }
  const monthAgo = addDays(today, -29);
  const monday = isoDate(weekStartOf(new Date(today + "T12:00:00")));

  const items = challenges.map((c): ChallengeToday => {
    const mine = byChallenge.get(c.id) ?? [];
    const todayLog = mine.find((l) => l.date === today);
    const doneDates = new Set(mine.filter(isLogDone).map((l) => l.date));
    const from = c.since > monthAgo ? c.since : monthAgo;
    let days = 0;
    let done = 0;
    for (let d = from; d <= today; d = addDays(d, 1)) {
      days++;
      if (doneDates.has(d)) done++;
    }
    return {
      challenge: c,
      amount: todayLog?.amount ?? 0,
      target: todayLog?.target ?? c.target,
      done: doneDates.has(today),
      streak: streakOf(doneDates, today),
      recent: { done, days: Math.max(days, 1) },
      doneDates,
      year: mine.reduce((sum, l) => (l.date.slice(0, 4) === today.slice(0, 4) ? sum + l.amount : sum), 0),
      week: mine.reduce((sum, l) => (l.date >= monday && l.date <= today ? sum + l.amount : sum), 0),
      filed: (todayLog?.parts ?? []).filter((p) => p.src !== "app").map((p) => p.u),
    };
  });

  return {
    date: today,
    items,
    done: items.filter((i) => i.done).length,
    total: items.length,
  };
}
