// Timing primitives for the workout player. The project had no setInterval at
// all before this, so the rules are written down here:
//
// NOTHING COUNTS TICKS. Every consumer derives from Date.now() against a stored
// deadline, so a throttled or skipped interval (which Android does freely when
// the WebView is backgrounded) can only make the display briefly stale. It can
// never accumulate drift, and it self-heals on the next tick or on resume.
import { useEffect, useState, useSyncExternalStore } from "react";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { isoDate } from "./format";

/** Subscribe to the wall clock while `active`. Gated deliberately: a session is
 *  ~45 min of which only the rests need a ticking display, and an idle 4 Hz
 *  interval for the rest of it is pure battery. */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    const resync = () => setNow(Date.now());
    document.addEventListener("visibilitychange", resync);
    let sub: Promise<{ remove: () => void }> | null = null;
    if (Capacitor.isNativePlatform()) sub = CapApp.addListener("appStateChange", resync);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", resync);
      sub?.then((s) => s.remove()).catch(() => {});
    };
  }, [active, intervalMs]);
  return now;
}

/** Fire `onFire` when `deadline` passes. Three independent triggers, because a
 *  throttled WebView can swallow any one of them:
 *    1. a setTimeout armed for the exact remaining ms,
 *    2. visibilitychange / appStateChange asking "did it already pass?",
 *    3. an immediate check on mount, for the resumed-from-kill case.
 *  Exactly-once is the CALLER's job (see workoutStore.cueRestOver, which guards
 *  on a persisted restCuedAt): a local ref would double-fire under StrictMode
 *  and would not survive the process being killed. */
export function useDeadlineAlarm(deadline: number | null | undefined, onFire: (deadline: number) => void) {
  useEffect(() => {
    if (deadline == null) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(id);
      const left = deadline - Date.now();
      if (left <= 0) onFire(deadline);
      // setTimeout runs on another clock than Date.now(), so it can wake a few
      // ms early. Without going again the alarm would then never come.
      else id = setTimeout(check, left);
    };
    document.addEventListener("visibilitychange", check);
    let sub: Promise<{ remove: () => void }> | null = null;
    if (Capacitor.isNativePlatform()) sub = CapApp.addListener("appStateChange", check);
    check();
    return () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", check);
      sub?.then((s) => s.remove()).catch(() => {});
    };
  }, [deadline, onFire]);
}

// ---------- the calendar date ----------
// Daily challenges hinge on "today", and the app can sit in the background past
// midnight with all its React state intact. One shared store re-reads the date
// at the next local midnight and whenever the app comes back to the
// foreground, so every consumer flips day together instead of one of them
// quietly logging into yesterday.

let todayValue = isoDate(new Date());
const todayListeners = new Set<() => void>();
let midnightTimer: ReturnType<typeof setTimeout> | null = null;
let resumeSub: Promise<{ remove: () => void }> | null = null;

function refreshToday() {
  const now = isoDate(new Date());
  if (now !== todayValue) {
    todayValue = now;
    todayListeners.forEach((l) => l());
  }
  armMidnight();
}

function armMidnight() {
  if (midnightTimer) clearTimeout(midnightTimer);
  const now = new Date();
  // a few seconds past, so a slightly early timer cannot read the old date
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  midnightTimer = setTimeout(refreshToday, next.getTime() - now.getTime());
}

function subscribeToday(listener: () => void) {
  todayListeners.add(listener);
  if (todayListeners.size === 1) {
    armMidnight();
    document.addEventListener("visibilitychange", refreshToday);
    if (Capacitor.isNativePlatform()) resumeSub = CapApp.addListener("appStateChange", refreshToday);
  }
  return () => {
    todayListeners.delete(listener);
    if (todayListeners.size > 0) return;
    if (midnightTimer) clearTimeout(midnightTimer);
    midnightTimer = null;
    document.removeEventListener("visibilitychange", refreshToday);
    resumeSub?.then((s) => s.remove()).catch(() => {});
    resumeSub = null;
  };
}

/** Today's local date as "YYYY-MM-DD", re-rendering when it changes. */
export function useToday(): string {
  return useSyncExternalStore(subscribeToday, () => todayValue);
}

/** mm:ss, zero-padded, for a countdown. fmtDuration gives "0:07" which reads
 *  oddly mid-rest; this gives "0:07" -> "00:07" consistency at a glance. */
export function fmtClock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}
