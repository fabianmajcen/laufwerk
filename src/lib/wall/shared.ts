// What phone and wall tablet agree on: the shape of the data they share and the
// few rules both apply to it. No Dexie and no UI in here, the tablet page is
// built from this file too.
//
//   wall/goals/<goal>                 the phone's goals           (phone writes)
//   wall/targets/<date>/<goal>        that day's target           (phone)
//   wall/plans/<A|B|C>, wall/meta     workouts, km, next letter   (phone)
//   wall/taps/<date>/<goal>/<uid>     one entry per tap           (both, add only)
//   wall/sessions/<startedAt>         a workout done on the wall  (tablet, add only)
//
// Entries, never totals: a day is the sum of its taps, so two devices can write
// at the same time and merging is a union by uid. firebase/database.rules.json
// enforces who may write what.

/** Where the project lives. Not a secret: the rules decide who gets in. */
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAF9vnXZ2sL7W1la5u3_XExP1ewBPnZMkc",
  authDomain: "laufwerk-wall.firebaseapp.com",
  databaseURL: "https://laufwerk-wall-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "laufwerk-wall",
  messagingSenderId: "1066837492542",
  appId: "1:1066837492542:web:a18e76221938b57f77e26f",
};

export const PHONE_EMAIL = "phone@laufwerk.user";
export const TABLET_EMAIL = "tablet@laufwerk.user";

export interface WallTap {
  n: number;
  at: number;
  src: string;
}
/** date -> goal -> uid -> tap */
export type WallTaps = Record<string, Record<string, Record<string, WallTap>>>;

export interface WallGoal {
  name: string;
  unit: string;
  unitLabel?: string;
  /** the word behind a number: "reps" */
  word: string;
  target: number;
  /** what the + buttons add; absent for a once-a-day check */
  steps?: number[];
  check: boolean;
  color: string;
  order: number;
  since: string;
}

export interface WallExercise {
  id: string;
  name: string;
  target: string;
  sets: number;
  restSec: number;
  kind: string;
  block: string;
  perSide?: boolean;
  note?: string;
}

export interface WallPlan {
  title: string;
  order: number;
  exercises: WallExercise[];
}

export interface WallMeta {
  /** km run this year, as of the phone's last Garmin sync */
  km: number;
  year: string;
  nextPlan: string;
  /** exercise -> its reps the last time, set by set */
  lastReps?: Record<string, number[]>;
}

export interface WallSession {
  date: string;
  planId: string;
  planTitle: string;
  plannedMainCount: number;
  status: "done" | "partial";
  startedAt: number;
  endedAt: number;
  progress?: Record<string, number>;
  reps?: Record<string, number[]>;
  skipped?: string[];
}

export function sumTaps(taps: Record<string, WallTap> | undefined): number {
  let sum = 0;
  for (const u in taps) sum += taps[u].n;
  return Math.max(0, sum);
}

/** "Pull-ups (weighted)" and "Pullups" are the same thing. */
export const plainName = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z]/g, "");

/** Firebase refuses `undefined` and keys with . # $ / [ ] */
export const clean = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const goodKey = (k: string) => k.length > 0 && !/[.#$/[\]]/.test(k);
