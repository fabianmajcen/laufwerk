// The goal timer on screen: pick a length, the running clock, and the end. Dark
// and still on purpose, whatever the theme. It owns no sound and no logging, so
// the phone can be locked or the screen closed while it runs.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { minutesDone, useGoalTimer, type GoalRun } from "../../store/goalTimerStore";
import { useDaily } from "../../lib/hooks";
import { challengeHex, fmtProgress } from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { useBackHandler } from "../../lib/backstack";
import { fmtClock, useDeadlineAlarm, useNow } from "../../lib/timer";
import { alarmVolume, previewGong } from "../../lib/reminders";
import { tapFeedback } from "../../lib/haptics";
import { Sheet, SheetButton } from "../components/Sheet";

const QUICK = [5, 10, 15, 20, 30];
const MAX_MIN = 180;

/** Headless, mounted from App: ends the session whatever is on screen. */
export function GoalTimerRuntime() {
  const endsAt = useGoalTimer((s) => s.run?.endsAt ?? null);
  const finish = useGoalTimer((s) => s.finish);
  useDeadlineAlarm(endsAt, finish);
  return null;
}

export function GoalTimerScreen() {
  const run = useGoalTimer((s) => s.run);
  const open = useGoalTimer((s) => s.open);
  const finished = useGoalTimer((s) => s.finished);
  const setupId = useGoalTimer((s) => s.setupId);
  const daily = useDaily();
  const itemOf = (id: string) => daily?.items.find((i) => i.challenge.id === id);

  if (run && open) return <Running run={run} />;
  if (finished) return <Finished run={finished} item={itemOf(finished.challengeId)} />;
  const item = setupId ? itemOf(setupId) : undefined;
  return item ? <Setup key={setupId} item={item} /> : null;
}

/** Above the tab bar while a session runs with its screen closed. */
export function GoalTimerBar() {
  const run = useGoalTimer((s) => s.run);
  const open = useGoalTimer((s) => s.open);
  const show = useGoalTimer((s) => s.show);
  const now = useNow(run != null && !open, 1000);
  if (!run || open) return null;
  return (
    <button
      onClick={() => show(run.challengeId)}
      aria-label={`Open the ${run.name} timer`}
      className="flex h-12 shrink-0 items-center gap-3 border-t border-hairline bg-elevated px-4 text-left active:opacity-80"
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: challengeHex(run.color) }} aria-hidden />
      <span className="tnum min-w-0 flex-1 truncate text-[13px]">
        {run.name} · {fmtClock((run.endsAt - now) / 1000)}
      </span>
      <span className="shrink-0 text-[13px] font-medium text-accent">Open</span>
    </button>
  );
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-40 flex flex-col bg-[#0d0d0d] text-white"
      style={{
        paddingTop: "max(var(--safe-top, 0px), env(safe-area-inset-top, 0px), 12px)",
        paddingBottom: "calc(max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px), 12px) + 16px)",
      }}
    >
      <header className="flex shrink-0 items-center px-1">
        <button onClick={onClose} aria-label="Close" className="p-3 text-[#c3c2b7]">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-medium">{title}</h1>
      </header>
      {children}
    </div>
  );
}

function Setup({ item }: { item: ChallengeToday }) {
  const c = item.challenge;
  const hide = useGoalTimer((s) => s.hide);
  const start = useGoalTimer((s) => s.start);
  const last = useGoalTimer((s) => s.last[c.id]);
  const [minutes, setMinutes] = useState(Math.min(MAX_MIN, last ?? c.target));
  const [volume, setVolume] = useState<number | null>(null);
  useBackHandler(true, hide);

  // the gong uses the alarm volume, so it also comes with the phone on silent;
  // the volume keys are pointed at it while this screen is open
  useEffect(() => {
    void alarmVolume(true).then(setVolume);
    return () => void alarmVolume(false);
  }, []);

  const step = (d: number) => {
    setMinutes((m) => Math.min(MAX_MIN, Math.max(1, m + d)));
    tapFeedback();
  };
  const round = "flex h-14 w-14 items-center justify-center rounded-full bg-[#242423] text-[26px] active:opacity-70 disabled:opacity-30";

  return (
    <Shell title={c.name} onClose={hide}>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-9 px-4">
        <div className="flex items-center gap-7">
          <button onClick={() => step(-1)} disabled={minutes <= 1} aria-label="One minute less" className={round}>
            −
          </button>
          <div className="w-[112px] text-center" aria-live="polite">
            <div className="tnum text-[64px] font-semibold leading-none">{minutes}</div>
            <div className="mt-2 text-[14px] text-[#c3c2b7]">min</div>
          </div>
          <button onClick={() => step(1)} disabled={minutes >= MAX_MIN} aria-label="One minute more" className={round}>
            +
          </button>
        </div>
        <div className="flex gap-2">
          {QUICK.map((q) => (
            <button
              key={q}
              onClick={() => setMinutes(q)}
              aria-pressed={minutes === q}
              aria-label={`${q} minutes`}
              className={`tnum h-11 w-[54px] rounded-xl text-[15px] font-medium active:opacity-70 ${
                minutes === q ? "text-[#0d0d0d]" : "bg-[#1a1a19] text-[#c3c2b7]"
              }`}
              style={minutes === q ? { background: challengeHex(c.color) } : undefined}
            >
              {q}
            </button>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-2 px-4">
        <p className={`text-center text-[13px] ${volume === 0 ? "text-[#fab219]" : "text-[#898781]"}`}>
          {volume === 0
            ? "Alarm volume is off, so you would not hear the gong."
            : "A gong ends it. You can lock the phone."}
        </p>
        <button onClick={() => void previewGong()} className="h-11 text-[14px] text-[#c3c2b7] active:opacity-70">
          Hear the gong
        </button>
        <button
          onClick={() => start(c, minutes)}
          className="h-14 rounded-2xl text-[17px] font-semibold text-[#0d0d0d] active:opacity-80"
          style={{ background: challengeHex(c.color) }}
        >
          Start
        </button>
      </div>
    </Shell>
  );
}

function Ring({ frac, color, children }: { frac: number; color: string; children: ReactNode }) {
  const r = 120;
  const circ = 2 * Math.PI * r;
  return (
    <div className="relative">
      <svg width="260" height="260" viewBox="0 0 260 260" aria-hidden>
        <circle cx="130" cy="130" r={r} fill="none" stroke={color} strokeOpacity="0.18" strokeWidth="6" />
        {frac > 0 && (
          <circle
            cx="130"
            cy="130"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${circ * Math.min(1, frac)} ${circ}`}
            transform="rotate(-90 130 130)"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

function Running({ run }: { run: GoalRun }) {
  const hide = useGoalTimer((s) => s.hide);
  const stop = useGoalTimer((s) => s.stop);
  const [ending, setEnding] = useState(false);
  const now = useNow(true, 1000);
  const done = minutesDone(run, now);
  // back closes the screen, never the session
  useBackHandler(!ending, hide);
  const closeSheet = useCallback(() => setEnding(false), []);

  return (
    <Shell title={run.name} onClose={hide}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Ring frac={(now - run.startedAt) / (run.endsAt - run.startedAt)} color={challengeHex(run.color)}>
          <div className="tnum text-[56px] font-semibold leading-none" role="timer">
            {fmtClock((run.endsAt - now) / 1000)}
          </div>
          <div className="tnum mt-3 text-[14px] text-[#898781]">of {run.minutes} min</div>
        </Ring>
      </div>
      <div className="shrink-0 px-4">
        <button
          onClick={() => setEnding(true)}
          className="h-12 w-full rounded-xl bg-[#1a1a19] text-[15px] text-[#c3c2b7] active:opacity-70"
        >
          End early
        </button>
      </div>
      {ending && (
        <Sheet
          title="End now?"
          subtitle={done > 0 ? `You have done ${done} of ${run.minutes} min.` : "Less than a minute, so nothing would be counted."}
          onClose={closeSheet}
        >
          {done > 0 && (
            <SheetButton tone="primary" onClick={() => stop(true)}>
              Count {done} min
            </SheetButton>
          )}
          <SheetButton tone="danger" onClick={() => stop(false)}>
            {done > 0 ? "End, count nothing" : "End"}
          </SheetButton>
          <SheetButton onClick={closeSheet}>Keep going</SheetButton>
        </Sheet>
      )}
    </Shell>
  );
}

function Finished({ run, item }: { run: GoalRun; item: ChallengeToday | undefined }) {
  const hide = useGoalTimer((s) => s.hide);
  useBackHandler(true, hide);
  const sameDay = item && item.amount > 0;
  return (
    <Shell title={run.name} onClose={hide}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Ring frac={1} color={challengeHex(run.color)}>
          <div className="tnum text-[56px] font-semibold leading-none">{run.minutes}</div>
          <div className="mt-3 text-[14px] text-[#c3c2b7]">min logged</div>
          {sameDay && (
            <div className="tnum mt-1 text-[13px] text-[#898781]">
              {item.done ? "Done today" : `${fmtProgress(item.challenge, item.amount, item.target)} today`}
            </div>
          )}
        </Ring>
      </div>
      <div className="shrink-0 px-4">
        <button
          onClick={hide}
          className="h-14 w-full rounded-2xl text-[17px] font-semibold text-[#0d0d0d] active:opacity-80"
          style={{ background: challengeHex(run.color) }}
        >
          Close
        </button>
      </div>
    </Shell>
  );
}
