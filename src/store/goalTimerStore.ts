// The timer for goals counted in minutes (meditation, stretching): pick a
// length, start, and a gong ends it and logs the minutes.
//
// On the phone the END is native: an alarm plays the gong and logs the minutes
// even if the phone is locked or the app is gone (GoalTimer.java). This store
// only draws the clock, and logs the same session under the SAME uid; the
// database takes each uid once, so whichever side is first counts and the other
// changes nothing. That also covers an alarm that never came.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { addToChallenge, newUid } from "../lib/db/daily";
import type { ChallengeRow } from "../lib/db/schema";
import { playGong, primeGong } from "../lib/daily/gong";
import { isoDate } from "../lib/format";
import { successBuzz, tapFeedback } from "../lib/haptics";
import { cancelNativeTimer, remindersAvailable, startNativeTimer } from "../lib/reminders";

export interface GoalRun {
  uid: string;
  challengeId: string;
  name: string;
  /** palette key */
  color: string;
  minutes: number;
  /** the day it was started: a session across midnight belongs to that evening */
  date: string;
  startedAt: number;
  /** epoch ms, the single source of truth; nothing counts ticks */
  endsAt: number;
}

interface GoalTimerState {
  run: GoalRun | null;
  /** the session that just ended, until its screen is closed */
  finished: GoalRun | null;
  /** goal whose length is being picked */
  setupId: string | null;
  /** the running clock is on screen (else the strip above the tab bar) */
  open: boolean;
  /** last length used, by goal */
  last: Record<string, number>;
  /** opens the picker, or the clock if a session is already running */
  show: (challengeId: string) => void;
  hide: () => void;
  start: (c: ChallengeRow, minutes: number) => void;
  /** called when the time may be up; does nothing early or twice */
  finish: () => void;
  /** ends early; counts the whole minutes done, or nothing */
  stop: (count: boolean) => void;
}

/** Whole minutes sat so far. */
export function minutesDone(run: GoalRun, now: number): number {
  return Math.max(0, Math.min(run.minutes, Math.floor((now - run.startedAt) / 60_000)));
}

function log(run: GoalRun, minutes: number) {
  if (minutes < 1) return;
  void addToChallenge(run.challengeId, run.date, minutes, "timer", run.uid).catch((e) =>
    console.warn("[timer] logging failed", e),
  );
}

export const useGoalTimer = create<GoalTimerState>()(
  persist(
    (set, get) => ({
      run: null,
      finished: null,
      setupId: null,
      open: false,
      last: {},
      show: (challengeId) => set(get().run ? { open: true } : { setupId: challengeId, finished: null }),
      hide: () => set({ open: false, setupId: null, finished: null }),
      start: (c, minutes) => {
        if (get().run) return;
        if (!remindersAvailable) primeGong();
        const now = Date.now();
        const run: GoalRun = {
          uid: newUid(),
          challengeId: c.id,
          name: c.name,
          color: c.color,
          minutes,
          date: isoDate(new Date(now)),
          startedAt: now,
          endsAt: now + minutes * 60_000,
        };
        void startNativeTimer(run);
        tapFeedback();
        set({ run, open: true, setupId: null, finished: null, last: { ...get().last, [c.id]: minutes } });
      },
      finish: () => {
        const run = get().run;
        if (!run || Date.now() < run.endsAt) return;
        // a session that ended long ago (phone was off) is logged without a gong
        if (!remindersAvailable && Date.now() - run.endsAt < 60_000) playGong();
        log(run, run.minutes);
        set({ run: null, finished: run, open: false, setupId: null });
      },
      stop: (count) => {
        const run = get().run;
        if (!run) return;
        void cancelNativeTimer(run.uid);
        const done = minutesDone(run, Date.now());
        if (count) log(run, done);
        if (count && done > 0) successBuzz();
        set({ run: null, open: false });
      },
    }),
    { name: "laufwerk-goal-timer", partialize: (s) => ({ run: s.run, last: s.last }) },
  ),
);
