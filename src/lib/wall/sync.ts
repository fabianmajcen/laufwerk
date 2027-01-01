// The phone's side of the wall tablet. Phone and database each hold the year's
// taps; whatever one side lacks is copied over, by uid, so the order of things,
// a restart or a long time offline cannot lose or double anything. Nothing is
// ever deleted in the database, which makes it a second backup.
//
// Runs only while the app is open: taps on the phone's widget reach the wall
// when the app is next opened.
import { liveQuery } from "dexie";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { endAt, onValue, orderByKey, query, ref, startAt, update, type Unsubscribe } from "firebase/database";
import { db, type ChallengeRow, type ChallengeUnit, type WorkoutSessionRow } from "../db/schema";
import { getChallenges, mergeDay } from "../db/daily";
import { getKv, getRuns, setKv } from "../db/repo";
import { getLastReps, getWorkoutPlans, nextPlanInRotation } from "../db/workouts";
import { addSteps, isCheckOnly, unitWord } from "../daily/presets";
import { partsOf } from "../derive/daily";
import { useWall } from "../../store/wallStore";
import { openWall, signInError } from "./client";
import { clean, goodKey, type WallGoal, type WallMeta, type WallPlan, type WallSession, type WallTaps } from "./shared";

interface Remote {
  taps: WallTaps;
  targets: Record<string, Record<string, number>>;
  goals: Record<string, WallGoal>;
  plans: Record<string, WallPlan>;
  meta: WallMeta | null;
  sessions: Record<string, WallSession>;
}

const SEEN_KEY = "wallSessions";
const thisYear = () => String(new Date().getFullYear());

let remote: Partial<Remote> = {};
let listeners: Unsubscribe[] = [];
let listeningYear = "";
let started = false;

export async function signIn(email: string, password: string): Promise<void> {
  const { auth } = openWall();
  try {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (e) {
    throw new Error(signInError(e));
  }
  useWall.setState({ on: true, state: "connecting", error: null });
  start();
}

export async function signOutWall(): Promise<void> {
  stopListening();
  await signOut(openWall().auth);
  useWall.setState({ on: false, state: "off", error: null, lastAt: null });
}

export function start(): void {
  if (started) return;
  started = true;
  const { auth, db: fb } = openWall();
  onAuthStateChanged(auth, (user) => {
    if (user) listen();
    else {
      stopListening();
      if (useWall.getState().on) useWall.setState({ state: "error", error: "Signed out. Connect again." });
    }
  });
  onValue(ref(fb, ".info/connected"), (s) => {
    const { on, state } = useWall.getState();
    if (on && state !== "error") useWall.setState({ state: s.val() ? "live" : state === "connecting" ? "connecting" : "offline" });
  });
  // anything he logs or changes on the phone
  liveQuery(async () => [
    await db.challengeLogs.toArray(),
    await db.challenges.toArray(),
    await db.workoutPlans.toArray(),
    await db.workoutSessions.count(),
    await db.activities.count(),
  ]).subscribe({ next: () => exchangeSoon(), error: (e) => console.warn("[wall]", e) });
}

function stopListening(): void {
  listeners.forEach((off) => off());
  listeners = [];
  remote = {};
  listeningYear = "";
}

function listen(): void {
  stopListening();
  const year = thisYear();
  listeningYear = year;
  const fb = openWall().db;
  const failed = (e: Error) => useWall.setState({ state: "error", error: `The database refused: ${e.message}` });
  const days = (path: string) => query(ref(fb, path), orderByKey(), startAt(`${year}-01-01`), endAt(`${year}-12-31`));
  const on = <K extends keyof Remote>(key: K, q: Parameters<typeof onValue>[0], empty: Remote[K]) =>
    listeners.push(
      onValue(
        q,
        (s) => {
          remote[key] = (s.val() as Remote[K]) ?? empty;
          exchangeSoon();
        },
        failed,
      ),
    );
  on("taps", days("wall/taps"), {});
  on("targets", days("wall/targets"), {});
  on("goals", ref(fb, "wall/goals"), {});
  on("plans", ref(fb, "wall/plans"), {});
  on("meta", ref(fb, "wall/meta"), null);
  on("sessions", query(ref(fb, "wall/sessions"), orderByKey(), startAt(String(new Date(`${year}-01-01T00:00:00`).getTime()))), {});
}

// ---------- the exchange ----------

let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> = Promise.resolve();

function exchangeSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    running = running.then(exchange).catch((e: unknown) => {
      console.warn("[wall] exchange failed", e);
      useWall.setState({ state: "error", error: e instanceof Error ? e.message : String(e) });
    });
  }, 400);
}

const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** Firebase returns keys in its own order. */
function sorted(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(sorted);
  if (x && typeof x === "object") {
    return Object.fromEntries(
      Object.entries(x as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, sorted(v)]),
    );
  }
  return x;
}

async function exchange(): Promise<void> {
  if (!openWall().auth.currentUser) return;
  if (listeningYear !== thisYear()) return listen(); // New Year with the app open
  const r = remote;
  // never decide anything from half of the other side
  if (!r.taps || !r.targets || !r.goals || !r.plans || r.meta === undefined || !r.sessions) return;

  await adoptGoals(r.goals);
  await takeTaps(r.taps, r.targets);
  await takeSessions(r.sessions);

  const up = await whatTheWallLacks(r as Remote);
  const paths = Object.keys(up);
  for (let i = 0; i < paths.length; i += 400) {
    const part = Object.fromEntries(paths.slice(i, i + 400).map((p) => [p, up[p]]));
    await update(ref(openWall().db, "wall"), part);
  }
  useWall.setState({ state: "live", error: null, lastAt: Date.now() });
}

/** A phone that is empty (new, or reinstalled) gets its goals back from here. */
async function adoptGoals(goals: Record<string, WallGoal>): Promise<void> {
  if (!Object.keys(goals).length || (await db.challenges.count()) > 0) return;
  const now = Date.now();
  await db.challenges.bulkPut(
    Object.entries(goals).map(
      ([id, g]): ChallengeRow => ({
        id,
        name: g.name,
        unit: g.unit as ChallengeUnit,
        unitLabel: g.unitLabel,
        target: g.target,
        steps: g.steps,
        color: g.color,
        order: g.order,
        since: g.since,
        updatedAt: now,
      }),
    ),
  );
}

async function takeTaps(taps: WallTaps, targets: Remote["targets"]): Promise<void> {
  for (const date in taps) {
    for (const goal in taps[date]) {
      const parts = Object.entries(taps[date][goal]).map(([u, t]) => ({ u, n: t.n, at: t.at, src: t.src as "tablet" }));
      await mergeDay(goal, date, parts, targets[date]?.[goal]);
    }
  }
}

/** Workouts done on the wall. Their reps are already in the taps, so nothing is
 *  counted here. Remembered by id: one he deletes must not come back. */
async function takeSessions(sessions: Record<string, WallSession>): Promise<void> {
  const seen = new Set((await getKv<string[]>(SEEN_KEY)) ?? []);
  const fresh = Object.keys(sessions).filter((id) => !seen.has(id));
  if (!fresh.length) return;
  for (const id of fresh) {
    if (await db.workoutSessions.get(id)) continue;
    const s = sessions[id];
    const row: WorkoutSessionRow = {
      id,
      date: s.date,
      planId: s.planId,
      planTitle: s.planTitle ?? "",
      plannedMainCount: s.plannedMainCount ?? 0,
      status: s.status === "done" ? "done" : "partial",
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      lastAt: s.endedAt,
      progress: s.progress ?? {},
      reps: s.reps,
      skipped: s.skipped ?? [],
    };
    await db.workoutSessions.put(row);
  }
  await setKv(SEEN_KEY, [...seen, ...fresh]);
}

async function whatTheWallLacks(r: Remote): Promise<Record<string, unknown>> {
  const up: Record<string, unknown> = {};
  const year = thisYear();

  for (const log of await db.challengeLogs.where("date").between(`${year}-01-01`, `${year}-12-31`, true, true).toArray()) {
    if (!goodKey(log.challengeId)) continue;
    const there = r.taps[log.date]?.[log.challengeId] ?? {};
    for (const p of partsOf(log)) {
      if (!there[p.u] && goodKey(p.u)) up[`taps/${log.date}/${log.challengeId}/${p.u}`] = { n: p.n, at: p.at, src: p.src };
    }
    if (r.targets[log.date]?.[log.challengeId] !== log.target) up[`targets/${log.date}/${log.challengeId}`] = log.target;
  }

  // an empty phone has nothing to say about goals, least of all "none"
  if ((await db.challenges.count()) > 0) {
    const goals: Record<string, WallGoal> = {};
    for (const c of await getChallenges()) {
      const check = isCheckOnly(c);
      goals[c.id] = clean({
        name: c.name,
        unit: c.unit,
        unitLabel: c.unitLabel,
        word: unitWord(c, c.target),
        target: c.target,
        steps: check ? undefined : addSteps(c),
        check,
        color: c.color,
        order: c.order,
        since: c.since,
      });
    }
    if (!same(goals, r.goals)) up.goals = goals;
  }

  const plans: Record<string, WallPlan> = {};
  const lastReps: Record<string, number[]> = {};
  for (const p of await getWorkoutPlans()) {
    plans[p.id] = clean({
      title: p.title,
      order: p.order,
      exercises: p.exercises.map(({ id, name, target, sets, restSec, kind, block, perSide, note }) => ({
        id, name, target, sets, restSec, kind, block, perSide, note,
      })),
    });
    for (const e of p.exercises) {
      if (e.kind !== "reps" || lastReps[e.id]) continue;
      const last = await getLastReps(e.id);
      if (last) lastReps[e.id] = last;
    }
  }
  if (Object.keys(plans).length && !same(plans, r.plans)) up.plans = plans;

  // a finished number only: no route, no heart rate, no dates of runs
  const runs = (await getRuns()).filter((x) => x.startTimeLocal.slice(0, 4) === year);
  const meta: WallMeta = clean({
    km: Math.round(runs.reduce((sum, x) => sum + (x.distance ?? 0), 0) / 1000),
    year,
    nextPlan: (await nextPlanInRotation())?.id ?? "",
    lastReps: Object.keys(lastReps).length ? lastReps : undefined,
  });
  if (!same(meta, r.meta)) up.meta = meta;
  return up;
}
