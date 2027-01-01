// His own data, out and back in. Everything here is the only copy there is:
// workouts, daily goals, the schedule and the settings never came from Garmin.
// Garmin's data is left out: it syncs again by itself, and it would make the
// file a hundred times bigger.
import { db, type ChallengeLogRow, type ChallengeRow, type ScheduleDayRow, type WorkoutPlanRow, type WorkoutSessionRow } from "./schema";
import { getExcludedRunIds, setKv } from "./repo";
import { mergeLogs } from "../derive/daily";
import { setsDone } from "../derive/workout";

export const SETTINGS_KEY = "laufwerk-settings";

export interface OwnData {
  exportedAt: string;
  workoutPlans: WorkoutPlanRow[];
  workoutSessions: WorkoutSessionRow[];
  schedule: ScheduleDayRow[];
  challenges: ChallengeRow[];
  challengeLogs: ChallengeLogRow[];
  excludedRuns: number[];
  /** the settings store as it is on disk */
  settings: unknown;
}

export async function ownData(): Promise<OwnData> {
  const settings = localStorage.getItem(SETTINGS_KEY);
  return {
    exportedAt: new Date().toISOString(),
    workoutPlans: await db.workoutPlans.toArray(),
    workoutSessions: await db.workoutSessions.toArray(),
    schedule: await db.schedule.toArray(),
    challenges: await db.challenges.toArray(),
    challengeLogs: await db.challengeLogs.toArray(),
    excludedRuns: [...(await getExcludedRunIds())],
    settings: settings ? JSON.parse(settings) : null,
  };
}

/** Nothing logged yet: a fresh install must not write empty backups. */
export function isEmpty(d: OwnData): boolean {
  return !d.workoutSessions.length && !d.challenges.length && !d.challengeLogs.length && !d.schedule.length;
}

const rows = <T>(x: unknown, ok: (r: T) => boolean): T[] =>
  Array.isArray(x) ? (x as T[]).filter((r) => r != null && ok(r)) : [];

/** Puts a backup back WITHOUT losing anything newer: days are merged tap by tap,
 *  and for everything else the later change wins. Also reads the older, bigger
 *  exports. Restoring the same file twice changes nothing. */
export async function restoreOwnData(json: string): Promise<{ sessions: number; goals: number; days: number }> {
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new Error("That is not a Laufwerk backup.");
  }
  const plans = rows<WorkoutPlanRow>(p?.workoutPlans, (r) => typeof r.id === "string" && Array.isArray(r.exercises));
  const sessions = rows<WorkoutSessionRow>(p?.workoutSessions, (r) => typeof r.id === "string" && typeof r.date === "string");
  const schedule = rows<ScheduleDayRow>(p?.schedule, (r) => typeof r.date === "string" && Array.isArray(r.slots));
  const challenges = rows<ChallengeRow>(p?.challenges, (r) => typeof r.id === "string" && typeof r.name === "string");
  const logs = rows<ChallengeLogRow>(
    p?.challengeLogs,
    (r) => typeof r.id === "string" && typeof r.date === "string" && typeof r.amount === "number",
  );
  if (!plans.length && !sessions.length && !schedule.length && !challenges.length && !logs.length) {
    throw new Error("No workouts or daily goals found in that file.");
  }

  let newSessions = 0;
  // one transaction: a restore that fails half way leaves everything as it was
  await db.transaction(
    "rw",
    [db.workoutPlans, db.workoutSessions, db.schedule, db.challenges, db.challengeLogs],
    async () => {
      for (const r of plans) {
        const mine = await db.workoutPlans.get(r.id);
        // a plan the app installed itself is newer by date but not by intent
        const his = r.userEdited || r.archived;
        const mineIsHis = mine?.userEdited || mine?.archived;
        if (!mine || (his && !mineIsHis) || (his && r.updatedAt > mine.updatedAt)) await db.workoutPlans.put(r);
      }
      for (const r of sessions) {
        const mine = await db.workoutSessions.get(r.id);
        // the one here is the same session or a later state of it
        if (mine && !(mine.status === "abandoned" && r.status !== "active")) continue;
        // never bring back a half-finished session as if it were live
        const status = r.status !== "active" ? r.status : setsDone(r) > 0 ? "partial" : "abandoned";
        await db.workoutSessions.put({ ...r, status, endedAt: r.endedAt ?? r.lastAt ?? r.startedAt });
        newSessions++;
      }
      for (const r of schedule) {
        const mine = await db.schedule.get(r.date);
        if (!mine || r.updatedAt > mine.updatedAt) await db.schedule.put(r);
      }
      for (const r of challenges) {
        const mine = await db.challenges.get(r.id);
        const newer = !mine || r.updatedAt > mine.updatedAt ? r : mine;
        await db.challenges.put({ ...newer, since: mine && mine.since < r.since ? mine.since : r.since });
      }
      for (const r of logs) {
        const mine = await db.challengeLogs.get(r.id);
        await db.challengeLogs.put(mine ? mergeLogs(mine, r) : r);
      }
    },
  );

  const kv = rows<{ key: string; value: unknown }>(p.kv, (r) => r.key === "excludedRuns");
  const excluded = [p.excludedRuns, kv[0]?.value].flatMap((x) => rows<number>(x, (n) => typeof n === "number"));
  if (excluded.length) await setKv("excludedRuns", [...new Set([...(await getExcludedRunIds()), ...excluded])]);

  // only onto a fresh install: otherwise the settings here are the current ones
  if (p.settings && !localStorage.getItem(SETTINGS_KEY)) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(p.settings));
    const { useSettings } = await import("../../store/settingsStore");
    await useSettings.persist.rehydrate();
  }
  return { sessions: newSessions, goals: challenges.length, days: logs.length };
}
