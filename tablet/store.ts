// The wall's data: what the phone shared, plus every tap made here. Shown from a
// local copy at once, so the screen is never empty after a restart and a tap
// counts immediately, connection or not.
import { onAuthStateChanged, signInWithEmailAndPassword } from "firebase/auth";
import { endAt, get, onChildAdded, onChildChanged, onValue, orderByKey, query, ref, set, startAt, type DataSnapshot, type Unsubscribe } from "firebase/database";
import { openWall, signInError } from "../src/lib/wall/client";
import {
  plainName, sumTaps, TABLET_EMAIL,
  type WallGoal, type WallMeta, type WallPlan, type WallSession, type WallTap, type WallTaps,
} from "../src/lib/wall/shared";

const CACHE = "wall.cache";
const OUTBOX = "wall.out";

interface Data {
  year: string;
  goals: Record<string, WallGoal>;
  targets: Record<string, Record<string, number>>;
  plans: Record<string, WallPlan>;
  meta: WallMeta | null;
  taps: WallTaps;
}

export type Goal = WallGoal & { id: string };
export type Plan = WallPlan & { id: string };

const read = <T,>(key: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? or;
  } catch {
    return or;
  }
};
const keep = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn("[wall] could not store", key, e);
  }
};

const empty = (year: string): Data => ({ year, goals: {}, targets: {}, plans: {}, meta: null, taps: {} });
const thisYear = () => String(new Date().getFullYear());

let data: Data = read<Data>(CACHE, empty(thisYear()));
if (data.year !== thisYear()) data = { ...data, year: thisYear(), targets: {}, taps: {} };
/** path under /wall -> value, for everything not confirmed by the database yet */
let outbox: Record<string, unknown> = read(OUTBOX, {});
/** date -> goal -> sum, rebuilt for a date whenever one of its taps changes */
const sums: Record<string, Record<string, number>> = {};
let listeners: Unsubscribe[] = [];
let saving: ReturnType<typeof setTimeout> | undefined;
let changed: () => void = () => {};

export const status = { signedIn: null as boolean | null, online: false, error: "" };

function addUp(date: string) {
  sums[date] = {};
  for (const goal in data.taps[date]) sums[date][goal] = sumTaps(data.taps[date][goal]);
}

function touched() {
  clearTimeout(saving);
  saving = setTimeout(() => keep(CACHE, data), 3000);
  changed();
}

// ---------- reading ----------

export const goals = (): Goal[] =>
  Object.keys(data.goals)
    .map((id) => ({ ...data.goals[id], id }))
    .sort((a, b) => a.order - b.order);

export const amount = (goal: string, date: string): number => sums[date]?.[goal] ?? 0;
export const target = (g: Goal, date: string): number => Math.max(1, data.targets[date]?.[g.id] ?? g.target);
export const km = (): number | null => (data.meta && data.meta.year === thisYear() ? data.meta.km : null);

/** The three plans, the next one first. */
export function plans(): Plan[] {
  const all = Object.keys(data.plans)
    .map((id) => ({ ...data.plans[id], id }))
    .sort((a, b) => a.order - b.order);
  const i = Math.max(0, all.findIndex((p) => p.id === data.meta?.nextPlan));
  return [...all.slice(i), ...all.slice(0, i)];
}

export const lastReps = (exercise: string): number[] => data.meta?.lastReps?.[exercise] ?? [];

/** The goal the reps of an exercise count for, by name, as on the phone. */
export const goalOf = (exercise: string): string | undefined =>
  goals().find((g) => g.unit === "reps" && plainName(g.name) === plainName(exercise))?.id;

// ---------- writing ----------

const uid = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function add(goal: string, date: string, n: number): void {
  if (!n) return;
  const u = uid();
  const tap: WallTap = { n, at: Date.now(), src: "tablet" };
  ((data.taps[date] ??= {})[goal] ??= {})[u] = tap;
  addUp(date);
  send(`taps/${date}/${goal}/${u}`, tap);
  touched();
}

export function saveSession(s: WallSession): void {
  send(`sessions/${s.startedAt}`, JSON.parse(JSON.stringify(s)));
}

function send(path: string, value: unknown) {
  outbox[path] = value;
  keep(OUTBOX, outbox);
  deliver(path);
}

const onTheWay = new Set<string>();

/** Stays in the outbox until the database has it. Sending the same entry twice
 *  is harmless: the rules refuse to overwrite, which then means "already there". */
function deliver(path: string) {
  if (!status.signedIn || onTheWay.has(path)) return;
  onTheWay.add(path);
  const at = ref(openWall().db, `wall/${path}`);
  const arrived = () => {
    delete outbox[path];
    keep(OUTBOX, outbox);
  };
  set(at, outbox[path])
    .then(arrived)
    .catch(async (e) => {
      if ((await get(at).catch(() => null))?.exists()) arrived();
      else status.error = e instanceof Error ? e.message : String(e);
    })
    .finally(() => {
      onTheWay.delete(path);
      changed();
    });
}

// ---------- connection ----------

/** The database's version of a day, with what is still on its way on top. */
function takeDay(s: DataSnapshot) {
  const date = s.key!;
  const day = (s.val() ?? {}) as WallTaps[string];
  for (const path in outbox) {
    const [kind, d, goal, u] = path.split("/");
    if (kind === "taps" && d === date) (day[goal] ??= {})[u] = outbox[path] as WallTap;
  }
  data.taps[date] = day;
  addUp(date);
  touched();
}

export function listen() {
  listeners.forEach((off) => off());
  const { db } = openWall();
  const year = thisYear();
  if (data.year !== year) {
    data = { ...data, year, targets: {}, taps: {} };
    for (const d in sums) delete sums[d];
  }
  const days = (path: string) => query(ref(db, path), orderByKey(), startAt(`${year}-01-01`), endAt(`${year}-12-31`));
  const failed = (e: Error) => {
    status.error = e.message;
    changed();
  };
  const whole = (key: "goals" | "plans" | "meta", none: unknown) =>
    onValue(ref(db, `wall/${key}`), (s) => {
      (data as unknown as Record<string, unknown>)[key] = s.val() ?? none;
      touched();
    }, failed);
  listeners = [
    onValue(ref(db, ".info/connected"), (s) => {
      status.online = !!s.val();
      if (status.online) for (const path in outbox) deliver(path);
      changed();
    }),
    whole("goals", {}),
    whole("plans", {}),
    whole("meta", null),
    onValue(days("wall/targets"), (s) => {
      data.targets = s.val() ?? {};
      touched();
    }, failed),
    // by day, so one tap does not mean working through the whole year again
    onChildAdded(days("wall/taps"), takeDay, failed),
    onChildChanged(days("wall/taps"), takeDay, failed),
  ];
}

export async function signIn(password: string, email = TABLET_EMAIL): Promise<void> {
  try {
    await signInWithEmailAndPassword(openWall().auth, email, password);
  } catch (e) {
    throw new Error(signInError(e));
  }
}

export function open(onChange: () => void): void {
  changed = onChange;
  for (const date in data.taps) addUp(date);
  onAuthStateChanged(openWall().auth, (user) => {
    status.signedIn = !!user;
    if (user) listen();
    onChange();
  });
}
