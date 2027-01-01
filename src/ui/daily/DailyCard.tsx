// The Today tab's daily challenges: one row each, with + buttons that log what
// was just done, or Start for minutes, which opens the timer. The goal is reached by logging, not ticked: a one-tap "all 50"
// on the ring would quietly put reps in the year total that never happened. Only
// a once-a-day check, which has nothing to count, is still ticked on its ring.
import { useEffect, useState, type Ref } from "react";
import { useDaily } from "../../lib/hooks";
import { addToChallenge, completeChallenge, draftFromPreset, type ChallengeDraft } from "../../lib/db/daily";
import {
  CHALLENGE_PRESETS,
  addSteps,
  challengeCss,
  fmtProgress,
  fmtTarget,
  isCheckOnly,
  isTimed,
  nextFreeColor,
  unitWord,
} from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { isoDate } from "../../lib/format";
import { successBuzz, tapFeedback } from "../../lib/haptics";
import { ChallengeRing } from "./ChallengeRing";
import { ChallengeSheet } from "./ChallengeSheet";
import { ChallengeEditor, type EditorTarget } from "./ChallengeEditor";
import { FlameIcon, PlayIcon, PlusIcon } from "../components/icons";
import { useGoalTimer } from "../../store/goalTimerStore";

/** how long a tap can be taken back from the card itself */
const UNDO_MS = 8000;

interface LastTap {
  id: string;
  label: string;
  n: number;
  /** the day it was logged to, so an undo just after midnight hits that day */
  date: string;
  key: number;
}

// React 19: `ref` is a plain prop, no forwardRef
export function DailyCard({ onOpenDetail, ref }: { onOpenDetail: () => void; ref?: Ref<HTMLElement> }) {
  const daily = useDaily();
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [last, setLast] = useState<LastTap | null>(null);

  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [last]);

  const add = (item: ChallengeToday, n: number) => {
    const date = isoDate(new Date());
    void addToChallenge(item.challenge.id, date, n);
    if (!item.done && item.amount + n >= item.target) successBuzz();
    else tapFeedback();
    // quick taps on the same goal add up to one undo
    setLast((p) => {
      const sum = p && p.id === item.challenge.id && p.date === date ? p.n + n : n;
      return { id: item.challenge.id, label: `+${sum} ${item.challenge.name}`, n: sum, date, key: Date.now() };
    });
  };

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
      {last ? (
        // takes the title's place, so nothing below moves under the thumb
        <div className="mb-2 flex items-center justify-between gap-3 text-[15px] font-medium leading-normal" role="status">
          <span className="tnum truncate text-ink">{last.label}</span>
          <button
            onClick={() => {
              void addToChallenge(last.id, last.date, -last.n);
              tapFeedback();
              setLast(null);
            }}
            className="-my-2 -mr-2 shrink-0 px-2 py-2 text-accent active:opacity-70"
          >
            Undo
          </button>
        </div>
      ) : (
        <h2 className="mb-2 text-[15px] font-medium leading-normal text-ink-2">{title}</h2>
      )}

      {daily.total === 0 ? (
        <EmptyPicker
          onPick={(draft, presetId) => setEditing({ mode: "add", draft, presetId })}
          onCustom={() =>
            setEditing({
              mode: "add",
              draft: { name: "", unit: "reps", target: 10, color: nextFreeColor([]) },
            })
          }
        />
      ) : (
        daily.items.map((item) => (
          <ChallengeRow
            key={item.challenge.id}
            item={item}
            onOpen={() => setSheetId(item.challenge.id)}
            onAdd={(n) => add(item, n)}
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

function ChallengeRow({
  item,
  onOpen,
  onAdd,
}: {
  item: ChallengeToday;
  onOpen: () => void;
  onAdd: (n: number) => void;
}) {
  const c = item.challenge;
  const color = challengeCss(c.color);
  const checkOnly = isCheckOnly(c);
  const timed = isTimed(c);
  const steps = timed ? [] : addSteps({ ...c, target: item.target });
  const showTimer = useGoalTimer((s) => s.show);
  const running = useGoalTimer((s) => s.run?.challengeId === c.id);
  const sub = item.done
    ? checkOnly
      ? "Done"
      : `${item.amount} ${unitWord(c, item.amount)}`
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
          if (item.done || !checkOnly) {
            // a counted goal fills by logging; and a done ring never un-ticks,
            // since an accidental untick is worse than one extra tap to undo
            onOpen();
            return;
          }
          void completeChallenge(c.id, isoDate(new Date()));
          successBuzz();
        }}
        aria-label={item.done ? `${c.name}: done. Open` : checkOnly ? `Mark ${c.name} done` : `Open ${c.name}`}
        className="-m-1.5 shrink-0 rounded-full p-1.5 transition-transform active:scale-90"
      >
        <ChallengeRing color={color} frac={item.amount / Math.max(1, item.target)} done={item.done} />
      </button>
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left active:opacity-70">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-medium ${item.done ? "text-ink-2" : ""}`}>{c.name}</span>
          <span className="tnum block truncate text-[12px] text-ink-3">{sub}</span>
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
      {timed && (
        <button
          onClick={() => showTimer(c.id)}
          aria-label={`${c.name} timer`}
          // as wide as two + buttons, so the column lines up
          className="flex h-11 w-[98px] shrink-0 items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold text-ink active:opacity-60"
          style={{ background: `color-mix(in srgb, ${color} 24%, var(--page))` }}
        >
          {!running && <PlayIcon size={13} />}
          {running ? "Open" : "Start"}
        </button>
      )}
      {steps.length > 0 && (
        <span className="flex shrink-0 gap-1.5">
          {steps.map((n) => (
            <button
              key={n}
              onClick={() => onAdd(n)}
              aria-label={`Add ${n} ${unitWord(c, n)}, ${c.name}`}
              className="tnum h-11 min-w-[46px] rounded-xl px-1.5 text-[15px] font-semibold text-ink active:opacity-60"
              style={{ background: `color-mix(in srgb, ${color} 24%, var(--page))` }}
            >
              +{n}
            </button>
          ))}
        </span>
      )}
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
        Pick one to start: it gets a ring here, a dot on the week below and on the widget, and is in your
        morning and evening reminder. Had the app before? Restore your backup in Settings.
      </p>
    </>
  );
}
