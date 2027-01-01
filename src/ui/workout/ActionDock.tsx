// The bottom dock: the one control he actually uses, always in the same place
// and never scrolled away. Three states — working, timing a hold, resting.
//
// Rule learned the hard way: the working control is NEVER replaced. An early
// version swapped the whole dock for "Finish session" as soon as every main
// exercise had one set, which locked him out of his remaining sets and the
// whole cooldown. Finish is an addition, never a substitution.
import type { PlanExercise, WorkoutSessionRow } from "../../lib/db/schema";
import { useState } from "react";
import { fmtClock, useNow } from "../../lib/timer";
import { suggestReps } from "../../lib/workouts/goalReps";

export function ActionDock({
  step,
  session,
  allDone,
  lastReps,
  restOf,
  onSetDone,
  onAdjustReps,
  onStartHold,
  onStopHold,
  onMore,
  onAddRest,
  onSkipRest,
  onFinish,
}: {
  step: PlanExercise | undefined;
  session: WorkoutSessionRow;
  allDone: boolean;
  /** the same exercise last time, set by set */
  lastReps?: number[];
  /** exercise of the set just logged, while its reps can still be corrected */
  restOf?: PlanExercise;
  onSetDone: (reps?: number) => void;
  onAdjustReps: (delta: number) => void;
  onStartHold: () => void;
  onStopHold: () => void;
  onMore: () => void;
  onAddRest: (sec: number) => void;
  onSkipRest: () => void;
  onFinish: () => void;
}) {
  const resting = session.restEndsAt != null;
  const holding = session.holdStartedAt != null;
  // only tick while something is actually counting
  const now = useNow(resting || holding);

  if (resting && session.restEndsAt != null) {
    const remaining = (session.restEndsAt - now) / 1000;
    const over = remaining <= 0;
    const logged = restOf ? (session.reps?.[restOf.id] ?? []).at(-1) : undefined;
    return (
      <div className="text-center">
        <div className="kicker">{over ? "Rest over" : "Rest"}</div>
        <div className={`tnum mt-1 text-[52px] font-semibold leading-none ${over ? "text-status-good" : ""}`}>
          {over ? "Go" : fmtClock(remaining)}
        </div>
        {logged != null && (
          <div className="mt-2 flex items-center justify-center gap-3 text-[13px] text-ink-3">
            <span>Last set</span>
            <RoundBtn small onClick={() => onAdjustReps(-1)} disabled={logged <= 1} label="One rep less in the last set">
              −
            </RoundBtn>
            <span className="tnum min-w-[52px] text-[15px] font-medium text-ink">{logged} reps</span>
            <RoundBtn small onClick={() => onAdjustReps(1)} label="One rep more in the last set">
              +
            </RoundBtn>
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <DockBtn onClick={() => onAddRest(30)}>+30s</DockBtn>
          <DockBtn onClick={onSkipRest}>{over ? "Continue" : "Skip"}</DockBtn>
        </div>
      </div>
    );
  }

  if (holding && session.holdStartedAt != null) {
    const held = (now - session.holdStartedAt) / 1000;
    return (
      <div className="text-center">
        <div className="kicker">Holding · target {step?.target}</div>
        <div className="tnum mt-1 text-[52px] font-semibold leading-none">{fmtClock(held)}</div>
        <div className="mt-3 flex gap-2">
          <DockBtn onClick={onStopHold}>Cancel</DockBtn>
          <button
            onClick={() => onSetDone()}
            className="h-11 flex-[2] rounded-xl bg-accent text-[15px] font-medium text-white active:opacity-80"
          >
            Hold done
          </button>
        </div>
      </div>
    );
  }

  // past the last exercise: nothing left to log, so finishing IS the action
  if (!step) {
    return (
      <button
        onClick={onFinish}
        className="h-16 w-full rounded-2xl bg-status-good text-[17px] font-semibold text-white active:opacity-80"
      >
        Finish session
      </button>
    );
  }

  const sideLabel = step.perSide ? (session.halfSet ? "Right done" : "Left done") : null;
  const set = session.progress[step.id] ?? 0;
  return (
    <div>
      {step.kind === "reps" ? (
        <RepsSet
          // a fresh counter per set; the suggestion may still be loading
          key={`${step.id}|${set}|${lastReps?.join() ?? ""}`}
          start={suggestReps(step, set, session.reps?.[step.id] ?? [], lastReps)}
          unit={step.perSide ? "per side" : "reps"}
          label={sideLabel ?? "Set done"}
          onDone={onSetDone}
        />
      ) : (
        <button
          onClick={() => onSetDone()}
          className="h-16 w-full rounded-2xl bg-accent text-[17px] font-semibold text-white active:opacity-80"
        >
          {sideLabel ?? (step.kind === "attempts" ? "Attempt done" : "Set done")}
        </button>
      )}
      <div className="mt-2 flex gap-2">
        {step.kind === "hold" && !step.perSide && <DockBtn onClick={onStartHold}>Time the hold</DockBtn>}
        {/* skip and undo live behind this: both are rare, both are destructive,
            and neither belongs a thumb's width from the button pressed 25 times
            a session */}
        <DockBtn onClick={onMore} ariaLabel="More session actions">
          ⋯
        </DockBtn>
      </div>
      {allDone && (
        <button
          onClick={onFinish}
          className="mt-2 h-11 w-full rounded-xl border border-status-good/40 text-[14px] font-medium text-status-good active:opacity-70"
        >
          Finish session
        </button>
      )}
    </div>
  );
}

/** How many, then done. The number starts where it most likely ends up, so the
 *  usual set is still one tap; tapping the number itself types it. */
function RepsSet({
  start,
  unit,
  label,
  onDone,
}: {
  start: number;
  unit: string;
  label: string;
  onDone: (reps: number) => void;
}) {
  const [text, setText] = useState(String(start));
  const n = Number(text) || 0;
  const step = (d: number) => setText((t) => String(Math.min(999, Math.max(1, (Number(t) || 0) + d))));
  return (
    <>
      <div className="mb-3 flex items-center justify-center gap-5">
        <RoundBtn onClick={() => step(-1)} disabled={n <= 1} label="One rep less">
          −
        </RoundBtn>
        <label className="w-[92px] text-center">
          <input
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
            onFocus={(e) => e.target.select()}
            inputMode="numeric"
            aria-label="Reps in this set"
            className="tnum w-full bg-transparent text-center text-[40px] font-semibold leading-none text-ink outline-none"
          />
          <span className="text-[12px] text-ink-3">{unit}</span>
        </label>
        <RoundBtn onClick={() => step(1)} label="One rep more">
          +
        </RoundBtn>
      </div>
      <button
        onClick={() => onDone(n)}
        disabled={n < 1}
        className="h-16 w-full rounded-2xl bg-accent text-[17px] font-semibold text-white active:opacity-80 disabled:opacity-40"
      >
        {label}
      </button>
    </>
  );
}

function RoundBtn({
  children,
  onClick,
  label,
  disabled,
  small,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  disabled?: boolean;
  small?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={`flex shrink-0 items-center justify-center rounded-full bg-elevated text-ink-2 active:opacity-70 disabled:opacity-30 ${
        small ? "h-10 w-10 text-[20px]" : "h-14 w-14 text-[26px]"
      }`}
    >
      {children}
    </button>
  );
}

function DockBtn({
  children,
  onClick,
  ariaLabel,
}: {
  children: React.ReactNode;
  onClick: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={ariaLabel}
      className="h-11 flex-1 rounded-xl bg-elevated text-[14px] text-ink-2 active:opacity-70"
    >
      {children}
    </button>
  );
}
