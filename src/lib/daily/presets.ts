// Daily challenges: the starting presets, the colour palette and the unit
// wording. Kept apart from the UI so the widget payload, the notification text
// and the screens all describe a challenge the same way.
import type { ChallengeRow, ChallengeUnit } from "../db/schema";

/** Challenge colours. Deliberately none of them blue: blue means "run" on the
 *  week strip and the widget, and a challenge dot must never read as a run.
 *  `hex` is the dark-theme value, which is what the (always dark) widget and
 *  the notification accent use; the app reads the CSS variables, which flip
 *  with the theme (index.css). */
export const CHALLENGE_COLORS: { key: string; hex: string }[] = [
  { key: "rose", hex: "#E5689A" },
  { key: "amber", hex: "#F0B429" },
  { key: "teal", hex: "#2FBF8F" },
  { key: "violet", hex: "#A89DF0" },
  { key: "copper", hex: "#D68B4A" },
  { key: "lime", hex: "#9CCC4A" },
];

export function challengeCss(color: string): string {
  return `var(--ch-${color}, var(--ink-2))`;
}

export function challengeHex(color: string): string {
  return CHALLENGE_COLORS.find((c) => c.key === color)?.hex ?? "#C3C2B7";
}

/** The first colour no active challenge uses yet, so a new one stands apart. */
export function nextFreeColor(taken: string[]): string {
  return CHALLENGE_COLORS.find((c) => !taken.includes(c.key))?.key ?? CHALLENGE_COLORS[taken.length % CHALLENGE_COLORS.length].key;
}

export interface ChallengePreset {
  id: string;
  name: string;
  unit: ChallengeUnit;
  target: number;
  color: string;
}

/** Offered first in the add flow. */
export const CHALLENGE_PRESETS: ChallengePreset[] = [
  { id: "pushups", name: "Push-ups", unit: "reps", target: 50, color: "rose" },
  { id: "handstand", name: "Handstand practice", unit: "times", target: 1, color: "amber" },
  { id: "pullups", name: "Pull-ups", unit: "reps", target: 20, color: "teal" },
  { id: "meditation", name: "Meditation", unit: "min", target: 10, color: "violet" },
];

export const UNIT_OPTIONS: { unit: ChallengeUnit; label: string }[] = [
  { unit: "reps", label: "reps" },
  { unit: "min", label: "min" },
  { unit: "sec", label: "sec" },
  { unit: "times", label: "times" },
  { unit: "custom", label: "other" },
];

type UnitShape = Pick<ChallengeRow, "unit" | "unitLabel">;

/** The unit word that follows a number: "50 reps", "10 min", "3 pages". */
export function unitWord(c: UnitShape, n: number): string {
  switch (c.unit) {
    case "reps":
      return n === 1 ? "rep" : "reps";
    case "min":
      return "min";
    case "sec":
      return "s";
    case "times":
      return n === 1 ? "time" : "times";
    case "custom":
      return c.unitLabel?.trim() || "done";
  }
}

/** One check a day needs no number at all. */
export function isCheckOnly(c: Pick<ChallengeRow, "unit" | "target">): boolean {
  return c.unit === "times" && c.target === 1;
}

/** Goals in minutes get the timer instead of + buttons, and are not on the
 *  + widget: that is for what is logged bit by bit through the day. */
export function isTimed(c: Pick<ChallengeRow, "unit">): boolean {
  return c.unit === "min";
}

/** "50 reps", "10 min", "once", "3 times". */
export function fmtTarget(c: Pick<ChallengeRow, "unit" | "unitLabel" | "target">): string {
  if (isCheckOnly(c)) return "once a day";
  return `${c.target} ${unitWord(c, c.target)}`;
}

/** "50 reps a day", "once a day". */
export function fmtPerDay(c: Pick<ChallengeRow, "unit" | "unitLabel" | "target">): string {
  return isCheckOnly(c) ? "once a day" : `${fmtTarget(c)} a day`;
}

/** "30 of 50 reps". */
export function fmtProgress(c: Pick<ChallengeRow, "unit" | "unitLabel">, amount: number, target: number): string {
  return `${amount} of ${target} ${unitWord(c, target)}`;
}

const NICE = [1, 2, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90, 100, 120, 150, 200, 250, 300, 500, 1000];

function niceAtLeast(n: number): number {
  return NICE.find((v) => v >= n) ?? Math.round(n);
}

/** The two + buttons when none were chosen: about a fifth and two fifths of the
 *  target, snapped to friendly numbers (50 reps -> +10 +20, 20 -> +5 +10).
 *  Minutes and seconds come in longer sittings: half and all of it. */
export function defaultSteps(c: Pick<ChallengeRow, "unit" | "target">): number[] {
  if (c.unit === "times") return c.target > 1 ? [1] : [];
  const parts = c.unit === "min" || c.unit === "sec" ? [c.target / 2, c.target] : [c.target / 5, c.target / 2.5];
  return [...new Set(parts.map((v) => niceAtLeast(Math.max(1, v))))];
}

/** What the + buttons add, everywhere: the card, the sheet, the notification
 *  and the widget. Empty for a once-a-day check, which is ticked, not counted. */
export function addSteps(c: Pick<ChallengeRow, "unit" | "target" | "steps">): number[] {
  if (isCheckOnly(c)) return [];
  const own = (c.steps ?? []).filter((n) => Number.isInteger(n) && n > 0);
  return own.length ? [...new Set(own)].sort((a, b) => a - b).slice(0, 2) : defaultSteps(c);
}

/** "HH:MM" in, minutes after midnight out; null for anything unparseable. */
export function parseTime(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
