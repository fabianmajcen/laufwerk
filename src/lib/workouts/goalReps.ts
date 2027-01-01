// Reps done in a workout also fill the daily goal of the same name: "Pull-ups
// (weighted)" counts for "Pull-ups". Matched by name, so a goal he adds later
// or calls "Pullups" works without any setup.
import type { ChallengeRow, PlanExercise } from "../db/schema";
import { addToChallenge, getChallenges } from "../db/daily";

const plain = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z]/g, "");

export function goalFor(ex: Pick<PlanExercise, "name" | "kind">, goals: ChallengeRow[]): ChallengeRow | undefined {
  if (ex.kind !== "reps") return undefined;
  return goals.find((g) => g.unit === "reps" && plain(g.name) === plain(ex.name));
}

// one after the other: an undo that overtook its set would be clamped at zero
let queue: Promise<void> = Promise.resolve();

/** `n` reps more (or fewer) on the goal this exercise counts for, if any. */
export function countReps(ex: PlanExercise, date: string, n: number): void {
  if (!n) return;
  queue = queue
    .then(async () => {
      const goal = goalFor(ex, await getChallenges());
      if (goal) await addToChallenge(goal.id, date, n, "workout");
    })
    .catch((e) => console.warn("[workouts] reps not counted for the daily goal", e));
}

/** Where the counter starts: the same set last time, else the set before, else
 *  the low end of the plan ("4 x 5-8 reps" -> 5). Only a starting point, the
 *  number he confirms is what is logged. */
export function suggestReps(ex: PlanExercise, set: number, now: number[], last: number[] | undefined): number {
  return last?.[set] ?? now[now.length - 1] ?? Number(/x\s*(\d+)/.exec(ex.target)?.[1] ?? 5);
}
