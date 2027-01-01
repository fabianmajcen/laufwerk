// Daily-challenge accessors. Same thin-async style as workouts.ts.
import { db, type ChallengeLogRow, type ChallengePart, type ChallengeRow } from "./schema";
import { isLogDone, logId, partsOf } from "../derive/daily";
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

type Source = NonNullable<ChallengeLogRow["source"]>;

export function newUid(): string {
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The one way a day's amount changes. Appends a part with the difference, so
 *  the parts always sum to the amount; a uid seen before is skipped, so filing
 *  the same native tap twice counts once. */
async function writeAmount(
  challengeId: string,
  date: string,
  amount: (prev: number, target: number) => number,
  source: Source = "app",
  uid: string = newUid(),
  at: number = Date.now(),
): Promise<void> {
  const c = await db.challenges.get(challengeId);
  if (!c) return;
  const id = logId(date, challengeId);
  await db.transaction("rw", db.challengeLogs, async () => {
    const prev = await db.challengeLogs.get(id);
    if (prev?.parts?.some((p) => p.u === uid)) return;
    const target = prev?.target ?? c.target;
    const before = prev?.amount ?? 0;
    const next = Math.max(0, amount(before, target));
    if (next === before) return;
    // a day logged before parts existed: what it held becomes its first part
    const parts: ChallengePart[] = prev ? partsOf(prev) : [];
    // measured from what the taps add up to, which two devices undoing the same
    // thing can push below the zero that is shown
    const sum = parts.reduce((s, p) => s + p.n, 0);
    await db.challengeLogs.put({
      id,
      date,
      challengeId,
      amount: next,
      target,
      updatedAt: Date.now(),
      source,
      parts: [...parts, { u: uid, n: next - sum, at, src: source }],
    });
  });
}

/** Taps from the wall tablet, into the day they belong to. Ones that are already
 *  here are skipped; a goal this phone does not know is left alone. */
export async function mergeDay(
  challengeId: string,
  date: string,
  incoming: ChallengePart[],
  target: number | undefined,
): Promise<void> {
  const c = await db.challenges.get(challengeId);
  if (!c) return;
  const id = logId(date, challengeId);
  await db.transaction("rw", db.challengeLogs, async () => {
    const prev = await db.challengeLogs.get(id);
    const mine = prev ? partsOf(prev) : [];
    const have = new Set(mine.map((p) => p.u));
    const fresh = incoming.filter((p) => !have.has(p.u));
    if (!fresh.length) return;
    const parts = [...mine, ...fresh].sort((a, b) => a.at - b.at);
    await db.challengeLogs.put({
      id,
      date,
      challengeId,
      amount: Math.max(0, parts.reduce((s, p) => s + p.n, 0)),
      target: prev?.target ?? target ?? c.target,
      updatedAt: Date.now(),
      source: "tablet",
      parts,
    });
  });
}

/** Tops the day up to the target. Idempotent: completing twice changes nothing,
 *  which is what lets a notification "Done" and an in-app tap both land. */
export async function completeChallenge(
  challengeId: string,
  date: string,
  source: Source = "app",
  uid?: string,
  at?: number,
): Promise<void> {
  await writeAmount(challengeId, date, (prev, target) => Math.max(prev, target), source, uid, at);
}

/** A + button, e.g. +10 of 50 reps. Goes on counting past the target: the goal
 *  is a line to cross, the total is the point. Negative takes a tap back. */
export async function addToChallenge(
  challengeId: string,
  date: string,
  delta: number,
  source: Source = "app",
  uid?: string,
  at?: number,
): Promise<void> {
  await writeAmount(challengeId, date, (prev) => prev + delta, source, uid, at);
}

export async function resetChallengeDay(challengeId: string, date: string): Promise<void> {
  await writeAmount(challengeId, date, () => 0);
}

/** Flips one day between done and not, for fixing a day you forgot to log. */
export async function toggleChallengeDay(challengeId: string, date: string): Promise<void> {
  const prev = await db.challengeLogs.get(logId(date, challengeId));
  if (isLogDone(prev)) await resetChallengeDay(challengeId, date);
  else await completeChallenge(challengeId, date);
}

/** What a preset becomes as a draft, for the add sheet. */
export function draftFromPreset(p: ChallengePreset): ChallengeDraft {
  return { name: p.name, unit: p.unit, target: p.target, color: p.color };
}
