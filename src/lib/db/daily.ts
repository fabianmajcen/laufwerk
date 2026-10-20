// Daily-challenge accessors. Same thin-async style as workouts.ts.
import { db, type ChallengeLogRow, type ChallengeRow } from "./schema";
import { isLogDone, logId } from "../derive/daily";
import { isoDate } from "../format";
import type { ChallengePreset } from "../daily/presets";

/** Active challenges, in display order. */
export async function getChallenges(): Promise<ChallengeRow[]> {
  const all = await db.challenges.orderBy("order").toArray();
  return all.filter((c) => !c.archived);
}

export async function getChallengeLogs(from?: string, to?: string): Promise<ChallengeLogRow[]> {
  if (from == null || to == null) return db.challengeLogs.toArray();
  return db.challengeLogs.where("date").between(from, to, true, true).toArray();
}

export type ChallengeDraft = Omit<ChallengeRow, "id" | "order" | "since" | "updatedAt" | "archived">;

/** Adds a challenge. A preset that was removed before comes back as the same
 *  row, so its history and streak return with it. */
export async function addChallenge(draft: ChallengeDraft, presetId?: string): Promise<ChallengeRow> {
  const all = await db.challenges.toArray();
  const order = all.reduce((m, c) => Math.max(m, c.order), -1) + 1;
  const now = Date.now();
  const revived = presetId ? all.find((c) => c.id === presetId && c.archived) : undefined;
  const row: ChallengeRow = revived
    ? { ...revived, ...draft, archived: false, order, updatedAt: now }
    : {
        ...draft,
        // a preset keeps its slug while it is free; anything else gets a fresh id
        id: presetId && !all.some((c) => c.id === presetId) ? presetId : `c${now.toString(36)}`,
        order,
        since: isoDate(new Date()),
        updatedAt: now,
      };
  await db.challenges.put(row);
  return row;
}

/** Edits keep the id. Today's log takes the new target too, so lowering 50 to
 *  40 after doing 45 shows today as done; earlier days keep their snapshot. */
export async function updateChallenge(id: string, patch: Partial<ChallengeDraft>): Promise<void> {
  const row = await db.challenges.get(id);
  if (!row) return;
  await db.challenges.put({ ...row, ...patch, updatedAt: Date.now() });
  if (patch.target != null) {
    const today = await db.challengeLogs.get(logId(isoDate(new Date()), id));
    if (today) await db.challengeLogs.put({ ...today, target: patch.target, updatedAt: Date.now() });
  }
}

/** Soft delete: history stays in the export and a re-added preset revives it. */
export async function archiveChallenge(id: string): Promise<void> {
  const row = await db.challenges.get(id);
  if (row) await db.challenges.put({ ...row, archived: true, updatedAt: Date.now() });
}

async function writeAmount(
  challengeId: string,
  date: string,
  amount: (prev: ChallengeLogRow | undefined, target: number) => number,
  source: ChallengeLogRow["source"] = "app",
): Promise<void> {
  const c = await db.challenges.get(challengeId);
  if (!c) return;
  const id = logId(date, challengeId);
  await db.transaction("rw", db.challengeLogs, async () => {
    const prev = await db.challengeLogs.get(id);
    const target = prev?.target ?? c.target;
    const next = Math.max(0, amount(prev, target));
    if (next === 0) {
      // nothing done is no row, so "missed" never needs a tombstone
      await db.challengeLogs.delete(id);
      return;
    }
    await db.challengeLogs.put({ id, date, challengeId, amount: next, target, updatedAt: Date.now(), source });
  });
}

/** Tops the day up to the target. Idempotent: completing twice changes nothing,
 *  which is what lets a notification "Done" and an in-app tap both land. */
export async function completeChallenge(
  challengeId: string,
  date: string,
  source: ChallengeLogRow["source"] = "app",
): Promise<void> {
  await writeAmount(challengeId, date, (prev, target) => Math.max(prev?.amount ?? 0, target), source);
}

/** A partial log, e.g. +25 of 50 reps. */
export async function addToChallenge(challengeId: string, date: string, delta: number): Promise<void> {
  await writeAmount(challengeId, date, (prev) => (prev?.amount ?? 0) + delta);
}

export async function resetChallengeDay(challengeId: string, date: string): Promise<void> {
  await db.challengeLogs.delete(logId(date, challengeId));
}

/** Flips one day between done and not, for fixing a day you forgot to log. */
export async function toggleChallengeDay(challengeId: string, date: string): Promise<void> {
  const prev = await db.challengeLogs.get(logId(date, challengeId));
  if (isLogDone(prev)) await resetChallengeDay(challengeId, date);
  else await completeChallenge(challengeId, date);
}

/** What a preset becomes as a draft, for the add sheet. */
export function draftFromPreset(p: ChallengePreset): ChallengeDraft {
  return { name: p.name, unit: p.unit, target: p.target, color: p.color, remindAt: p.remindAt };
}
