// One challenge, today: add to it, log any other amount, finish it, or take it
// back. The + buttons on the card are the quick way; this is for everything else.
import { useState } from "react";
import { Sheet, SheetButton } from "../components/Sheet";
import { addToChallenge, completeChallenge, resetChallengeDay } from "../../lib/db/daily";
import { addSteps, fmtProgress, fmtTarget, isCheckOnly, isTimed, unitWord } from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { isoDate } from "../../lib/format";
import { successBuzz, tapFeedback } from "../../lib/haptics";
import { useGoalTimer } from "../../store/goalTimerStore";

function streakLine(item: ChallengeToday): string | null {
  const n = item.streak.current;
  if (n < 2) return null;
  return item.done ? `${n} days in a row` : `${n} days in a row so far`;
}

export function ChallengeSheet({
  item,
  onClose,
  onEdit,
}: {
  item: ChallengeToday;
  onClose: () => void;
  onEdit: () => void;
}) {
  const c = item.challenge;
  const checkOnly = isCheckOnly(c);
  // the date is read at tap time, never captured from the view: a sheet left
  // open past midnight must not log into yesterday
  const today = () => isoDate(new Date());
  const status = item.done
    ? checkOnly
      ? "Done today"
      : `${item.amount} ${unitWord(c, item.amount)} today, done`
    : item.amount > 0
      ? `${fmtProgress(c, item.amount, item.target)} today`
      : checkOnly
        ? "Not done yet today"
        : `${fmtTarget({ ...c, target: item.target })} to go today`;
  const streak = streakLine(item);
  // still offered once the goal is met: what comes after it counts too
  const steps = addSteps({ ...c, target: item.target });
  const [other, setOther] = useState("");
  const otherN = Math.round(Number(other));
  const otherOk = other !== "" && Number.isFinite(otherN) && otherN >= 1;
  const add = (n: number) => {
    void addToChallenge(c.id, today(), n);
    if (!item.done && item.amount + n >= item.target) successBuzz();
    else tapFeedback();
  };

  return (
    <Sheet title={c.name} subtitle={streak ? `${status} · ${streak}` : status} onClose={onClose}>
      {isTimed(c) && (
        <SheetButton
          tone="primary"
          onClick={() => {
            onClose();
            useGoalTimer.getState().show(c.id);
          }}
        >
          Start the timer
        </SheetButton>
      )}
      {steps.length > 0 && (
        <div className="flex gap-2">
          {steps.map((s) => (
            <button
              key={s}
              onClick={() => add(s)}
              className="tnum h-12 flex-1 rounded-xl bg-page text-[15px] font-medium text-ink-2 active:opacity-70"
            >
              {c.unit === "min" || c.unit === "sec" ? `+${s} ${unitWord(c, s)}` : `+${s}`}
            </button>
          ))}
          <form
            className="flex h-12 flex-[1.4] items-center rounded-xl bg-page pl-3 focus-within:ring-1 focus-within:ring-accent"
            onSubmit={(e) => {
              e.preventDefault();
              if (!otherOk) return;
              add(otherN);
              setOther("");
            }}
          >
            <input
              value={other}
              onChange={(e) => setOther(e.target.value.replace(/[^\d]/g, "").slice(0, 5))}
              inputMode="numeric"
              placeholder="Other"
              aria-label={`Other amount, ${unitWord(c, 2)}`}
              className="tnum h-full w-0 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3"
            />
            <button
              type="submit"
              disabled={!otherOk}
              className="h-full shrink-0 px-3 text-[14px] font-medium text-accent disabled:text-ink-3"
            >
              Add
            </button>
          </form>
        </div>
      )}
      {!item.done && (
        <SheetButton
          tone={isTimed(c) ? "neutral" : "primary"}
          onClick={() => {
            void completeChallenge(c.id, today());
            successBuzz();
            onClose();
          }}
        >
          {checkOnly ? "Mark done" : `All ${item.target} ${unitWord(c, item.target)} done`}
        </SheetButton>
      )}
      {item.amount > 0 && (
        <SheetButton
          tone="danger"
          onClick={() => {
            void resetChallengeDay(c.id, today());
            onClose();
          }}
        >
          {checkOnly ? "Undo, not done today" : "Clear today"}
        </SheetButton>
      )}
      <SheetButton onClick={onEdit}>Edit challenge</SheetButton>
    </Sheet>
  );
}
