// One challenge, today: log part of it, finish it, or take it back. The ring on
// the card already finishes it in one tap; this is for everything else.
import { Sheet, SheetButton } from "../components/Sheet";
import { addToChallenge, completeChallenge, resetChallengeDay } from "../../lib/db/daily";
import { fmtProgress, fmtTarget, isCheckOnly, quickSteps, unitWord } from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { isoDate } from "../../lib/format";
import { successBuzz, tapFeedback } from "../../lib/haptics";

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
  const steps = item.done || checkOnly ? [] : quickSteps({ unit: c.unit, target: item.target });

  return (
    <Sheet title={c.name} subtitle={streak ? `${status} · ${streak}` : status} onClose={onClose}>
      {steps.length > 0 && (
        <div className="flex gap-2">
          {steps.map((s) => (
            <button
              key={s}
              onClick={() => {
                const reaches = item.amount + s >= item.target;
                void addToChallenge(c.id, today(), s);
                if (reaches) {
                  successBuzz();
                  onClose();
                } else tapFeedback();
              }}
              className="tnum h-12 flex-1 rounded-xl bg-page text-[15px] font-medium text-ink-2 active:opacity-70"
            >
              {c.unit === "min" || c.unit === "sec" ? `+${s} ${unitWord(c, s)}` : `+${s}`}
            </button>
          ))}
        </div>
      )}
      {!item.done && (
        <SheetButton
          tone="primary"
          onClick={() => {
            void completeChallenge(c.id, today());
            successBuzz();
            onClose();
          }}
        >
          {checkOnly || item.amount === 0 ? "Mark done" : `Mark all ${item.target} done`}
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
          {item.done ? "Undo, not done today" : "Clear today's progress"}
        </SheetButton>
      )}
      <SheetButton onClick={onEdit}>Edit challenge</SheetButton>
    </Sheet>
  );
}
