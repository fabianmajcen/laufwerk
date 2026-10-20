// The Today tab's daily challenges: one row each, the ring finishes it in one
// tap. The point of the card is to be the fastest possible "did it", so the
// row tap that opens the sheet is the secondary path, not the main one.
import { useState, type Ref } from "react";
import { useDaily } from "../../lib/hooks";
import { completeChallenge, draftFromPreset, type ChallengeDraft } from "../../lib/db/daily";
import {
  CHALLENGE_PRESETS,
  challengeCss,
  fmtProgress,
  fmtTarget,
  isCheckOnly,
  nextFreeColor,
  unitWord,
} from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { isoDate } from "../../lib/format";
import { successBuzz } from "../../lib/haptics";
import { ChallengeRing } from "./ChallengeRing";
import { ChallengeSheet } from "./ChallengeSheet";
import { ChallengeEditor, type EditorTarget } from "./ChallengeEditor";
import { BellIcon, FlameIcon, PlusIcon } from "../components/icons";

// React 19: `ref` is a plain prop, no forwardRef
export function DailyCard({ onOpenDetail, ref }: { onOpenDetail: () => void; ref?: Ref<HTMLElement> }) {
  const daily = useDaily();
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditorTarget | null>(null);

  if (!daily) return null;
  const sheetItem = daily.items.find((i) => i.challenge.id === sheetId);
  const title =
    daily.total === 0
      ? "Something small, every day"
      : daily.done === daily.total
        ? "All done today"
        : `${daily.done} of ${daily.total} done today`;

  return (
    <section ref={ref} className="mx-4 mb-3 scroll-mt-3 rounded-2xl bg-card p-4">
      <button
        onClick={onOpenDetail}
        className="-mx-1 mb-1 flex w-[calc(100%+0.5rem)] items-center justify-between px-1 active:opacity-70"
        aria-label="Daily challenges: streaks, history and editing"
      >
        <span className="kicker">Daily</span>
        <span className="flex items-center gap-1 text-[12px] text-ink-3">
          {daily.total > 0 ? "Streaks" : "More"}
          <span aria-hidden>›</span>
        </span>
      </button>
      <h2 className="mb-2 text-[15px] font-medium text-ink-2">{title}</h2>

      {daily.total === 0 ? (
        <EmptyPicker
          onPick={(draft, presetId) => setEditing({ mode: "add", draft, presetId })}
          onCustom={() =>
            setEditing({
              mode: "add",
              draft: { name: "", unit: "reps", target: 10, color: nextFreeColor([]), remindAt: null },
            })
          }
        />
      ) : (
        daily.items.map((item) => (
          <ChallengeRow
            key={item.challenge.id}
            item={item}
            onOpen={() => setSheetId(item.challenge.id)}
          />
        ))
      )}

      {sheetItem && (
        <ChallengeSheet
          item={sheetItem}
          onClose={() => setSheetId(null)}
          onEdit={() => {
            setSheetId(null);
            setEditing({ mode: "edit", challenge: sheetItem.challenge });
          }}
        />
      )}
      {editing && <ChallengeEditor target={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function ChallengeRow({ item, onOpen }: { item: ChallengeToday; onOpen: () => void }) {
  const c = item.challenge;
  const color = challengeCss(c.color);
  const checkOnly = isCheckOnly(c);
  const sub = item.done
    ? checkOnly
      ? "Done"
      : `${item.amount} ${unitWord(c, item.amount)} done`
    : item.amount > 0
      ? fmtProgress(c, item.amount, item.target)
      : checkOnly
        ? "Once today"
        : fmtTarget({ ...c, target: item.target });
  const streak = item.streak.current;

  return (
    <div className="flex items-center gap-3 border-t border-hairline py-2 first:border-t-0">
      <button
        onClick={() => {
          if (item.done) {
            // a done ring opens the sheet instead of un-ticking: an accidental
            // untick is worse than one extra tap to undo on purpose
            onOpen();
            return;
          }
          void completeChallenge(c.id, isoDate(new Date()));
          successBuzz();
        }}
        aria-label={item.done ? `${c.name}: done. Open` : `Mark ${c.name} done`}
        className="-m-1.5 shrink-0 rounded-full p-1.5 transition-transform active:scale-90"
      >
        <ChallengeRing color={color} frac={item.amount / Math.max(1, item.target)} done={item.done} />
      </button>
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left active:opacity-70">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-medium ${item.done ? "text-ink-2" : ""}`}>{c.name}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-ink-3">
            <span className="tnum truncate">{sub}</span>
            {!item.done && c.remindAt && (
              <span className="tnum flex shrink-0 items-center gap-0.5" aria-label={`reminder at ${c.remindAt}`}>
                <BellIcon size={11} />
                {c.remindAt}
              </span>
            )}
          </span>
        </span>
        {streak >= 2 && (
          <span
            className="tnum flex shrink-0 items-center gap-0.5 text-[13px] font-medium"
            // lit once today extends it; dim while it is still on the line
            style={{ color: item.done ? "var(--ch-amber)" : "var(--ink-3)" }}
            aria-label={`${streak} days in a row`}
          >
            <FlameIcon size={13} />
            {streak}
          </span>
        )}
      </button>
    </div>
  );
}

function EmptyPicker({
  onPick,
  onCustom,
}: {
  onPick: (draft: ChallengeDraft, presetId: string) => void;
  onCustom: () => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {CHALLENGE_PRESETS.map((p) => (
          <button
            key={p.id}
            onClick={() => onPick(draftFromPreset(p), p.id)}
            className="flex items-center gap-2 rounded-xl bg-page px-3 py-2.5 text-left active:opacity-70"
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: challengeCss(p.color) }} />
            <span className="min-w-0">
              {/* wraps rather than truncates: "Handstand practice" is the
                  longest preset and is cut at 360px in one line */}
              <span className="block text-[13px] font-medium leading-tight">{p.name}</span>
              <span className="mt-0.5 block text-[11px] text-ink-3">{fmtTarget(p)}</span>
            </span>
          </button>
        ))}
      </div>
      <button
        onClick={onCustom}
        className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-page text-[13px] text-ink-2 active:opacity-70"
      >
        <PlusIcon size={15} />
        Your own
      </button>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
        Pick one to start: it gets a ring here, a dot on the week below and on the widget, and a reminder if you
        want one. Not your thing? Switch it off in Settings.
      </p>
    </>
  );
}
