// Pure daily-challenge predicates: what counts as done, streaks, and the state
// of one challenge on one day. The Today card, the week strip, the widget
// payload and the notification text all read these, so they cannot disagree.
import type { ChallengeLogRow, ChallengeRow } from "../db/schema";
import { addDays } from "../format";

/** done: target met · open: today, not yet · missed: a past day it applied to ·
 *  na: the future, or before the challenge existed (never counts against it) */
export type DayState = "done" | "open" | "missed" | "na";

export function logId(date: string, challengeId: string): string {
  return `${date}|${challengeId}`;
}

export function isLogDone(log: ChallengeLogRow | undefined): boolean {
  return !!log && log.amount >= Math.max(1, log.target);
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
    };
  });

  return {
    date: today,
    items,
    done: items.filter((i) => i.done).length,
    total: items.length,
  };
}
