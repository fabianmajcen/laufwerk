// The week at a glance: Mon to Sun, what was done, what is planned, and which
// days were rest. Replaces both the old two-pill-row week card (whose labels
// were not clearly tied to their rows) and the separate week-planner screen,
// since tapping a day schedules it and the pager reaches future weeks.
import { useState } from "react";
import { Card } from "./ScreenHeader";
import { Sheet, SheetButton } from "./Sheet";
import { CheckCircleIcon, DumbbellGlyph, RunGlyph } from "./icons";
import { useTrainingWeek } from "../../lib/hooks";
import { addScheduleSlot, removeScheduleSlot } from "../../lib/db/workouts";
import { toggleChallengeDay } from "../../lib/db/daily";
import { challengeCss } from "../../lib/daily/presets";
import type { DayState } from "../../lib/derive/daily";
import type { TrainingDay } from "../../lib/derive/trainingWeek";
import type { ChallengeRow } from "../../lib/db/schema";
import { useSettings } from "../../store/settingsStore";
import { tapFeedback } from "../../lib/haptics";

/** Distinct but low-saturation per session, so A/B/C are told apart at a glance
 *  without competing with the accent blue that means "run". */
const PLAN_COLOR: Record<string, string> = {
  A: "var(--recency-hi)",
  B: "var(--hrv)",
  C: "var(--elevation)",
};
const planColor = (id: string | null | undefined) => (id && PLAN_COLOR[id]) || "var(--ink-2)";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** how far ahead you can page to plan */
const MAX_WEEKS_AHEAD = 4;

export function WeekStrip() {
  // negative = future weeks, so planning ahead uses the same pager as reviewing
  const [offset, setOffset] = useState(0);
  const [picking, setPicking] = useState<string | null>(null);
  const week = useTrainingWeek(offset);
  const caliOn = useSettings((s) => s.features.workouts);
  const dailyOn = useSettings((s) => s.features.daily);

  if (!week) return null;

  const runs = week.runs;
  const workouts = week.workouts;
  // challenges only once there is one; an empty list draws nothing at all
  const challenges = dailyOn ? week.daily.challenges : [];
  const counters = 1 + (caliOn ? 1 : 0) + (challenges.length ? 1 : 0);
  const label =
    offset === 0
      ? "This week"
      : offset === 1
        ? "Last week"
        : offset === -1
          ? "Next week"
          : `Week of ${week.weekStart.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;

  const pickedDay = picking ? week.days.find((d) => d.date === picking) : undefined;
  // What is already true of that day, kept apart from what is merely planned:
  // a done run blocks offering another run, but it is not something a rest day
  // would "replace", so the two drive different things below.
  const did = {
    session: !!pickedDay && pickedDay.sessions.length > 0,
    run: !!pickedDay && pickedDay.runs.length > 0,
  };
  const slot = {
    workout: !!pickedDay && pickedDay.slots.some((s) => s.kind === "workout"),
    run: !!pickedDay && pickedDay.slots.some((s) => s.kind === "run"),
    rest: !!pickedDay && pickedDay.slots.some((s) => s.kind === "rest"),
  };
  // one workout and one run per day at most; rest excludes both, and a day you
  // already trained can no longer become a rest day
  const offer = {
    workout: caliOn && !slot.workout && !did.session,
    run: !slot.run && !did.run,
    rest: !slot.rest && !did.session && !did.run,
  };
  const removable = pickedDay
    ? pickedDay.slots.filter((s) => (s.kind === "rest" || !s.fulfilled) && (caliOn || s.kind !== "workout")).length
    : 0;
  // today and past days can be ticked after the fact; the future cannot be done yet
  const tickable = !!pickedDay && (pickedDay.isPast || pickedDay.isToday) && challenges.length > 0;
  const nothingToDo = !offer.workout && !offer.run && !offer.rest && removable === 0 && !tickable;

  // what is actually next: the readiness card above already gives the run
  // advice, so this stays factual about the plan rather than repeating it
  const describeSlot = (s: TrainingDay["slots"][number]) =>
    s.kind === "run" ? "a run" : s.kind === "rest" ? "rest" : `day ${s.planId ?? "workout"}`;
  const open = (d: TrainingDay) =>
    d.slots.filter((s) => (s.kind === "rest" || !s.fulfilled) && (caliOn || s.kind !== "workout"));

  const today = week.days.find((d) => d.isToday);
  const todayOpen = today ? open(today) : [];
  const nextPlanned = week.days.find((d) => !d.isPast && !d.isToday && open(d).length > 0);
  const hint =
    offset !== 0
      ? undefined
      : todayOpen.length > 0
        ? `Planned today: ${todayOpen.map(describeSlot).join(" and ")}.`
        : nextPlanned
          ? `Next up ${new Date(nextPlanned.date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long" })}: ${open(
              nextPlanned,
            )
              .map(describeSlot)
              .join(" and ")}.`
          : "Nothing planned yet. Tap a day to put something in.";

  return (
    <>
      {/* no kicker and no info toggle: the week label lives in the pager row, so
          a kicker would just repeat it and an empty kicker row left dead space
          above the arrows. Filled vs faded is self-evident, and tapping a day
          teaches the scheduling. */}
      <Card footnote={hint}>
        <div className="mb-3 flex items-center gap-2">
          <PagerBtn dir="prev" onClick={() => setOffset(offset + 1)} />
          <span className="flex-1 text-center text-[15px] font-semibold">{label}</span>
          <PagerBtn dir="next" onClick={offset > -MAX_WEEKS_AHEAD ? () => setOffset(offset - 1) : undefined} />
        </div>

        <div className="flex gap-1.5">
          {week.days.map((d, i) => (
            <DayCell
              key={d.date}
              day={d}
              weekday={WEEKDAYS[i]}
              caliOn={caliOn}
              challenges={challenges}
              onClick={() => setPicking(d.date)}
            />
          ))}
        </div>

        <div className="mt-3 flex gap-3">
          {/* the run glyph is larger than the dumbbell on purpose: the run figure
              fills far less of its viewBox, so equal sizes make it look shrunken */}
          <Counter
            icon={<RunGlyph size={17} />}
            color="var(--accent)"
            done={runs.done}
            goal={runs.planned}
            label={counters > 2 ? undefined : "runs"}
            extra={`${runs.km.toFixed(1)} km`}
          />
          {caliOn && (
            <Counter
              icon={<DumbbellGlyph size={13} />}
              color="var(--recency-hi)"
              done={workouts.done}
              goal={workouts.planned}
              floor={workouts.floor}
              label={counters > 2 ? undefined : "workouts"}
            />
          )}
          {challenges.length > 0 && (
            <Counter
              icon={<CheckCircleIcon size={15} />}
              color="var(--ink-2)"
              done={week.daily.done}
              goal={week.daily.possible}
              label={counters > 2 ? undefined : "challenges"}
              // one segment per challenge, in its own colour, so the bar reads as
              // which ones carried the week, and matches the dots above
              segments={challenges.map((c, i) => ({
                color: challengeCss(c.color),
                value: week.daily.perChallenge[i].done,
              }))}
            />
          )}
        </div>
      </Card>

      {picking && pickedDay && (
        <Sheet
          title={new Date(picking + "T00:00:00").toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "short",
          })}
          subtitle={describeDay(pickedDay)}
          onClose={() => setPicking(null)}
        >
          {/* Ticking a challenge off after the fact, e.g. the morning push-ups
              that never got logged. Today and the past only. */}
          {tickable &&
            challenges.map((c, i) => {
              const done = pickedDay.daily[i] === "done";
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    tapFeedback();
                    void toggleChallengeDay(c.id, picking);
                  }}
                  aria-pressed={done}
                  className="flex h-12 w-full shrink-0 items-center gap-3 rounded-xl bg-page px-3 text-left active:opacity-80"
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "" : "border-[1.5px]"}`}
                    style={{ background: done ? challengeCss(c.color) : "transparent", borderColor: challengeCss(c.color) }}
                  >
                    {done && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--page)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M6 12.5l4 4 8-8.5" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink-2">{c.name}</span>
                  <span className="shrink-0 text-[12px] text-ink-3">{done ? "done" : "tap if done"}</span>
                </button>
              );
            })}
          {/* clearing comes first when there is something to clear. A rest day
              counts as fulfilled the moment you do not train, so it is always
              removable, unlike a run or workout that already happened. */}
          {pickedDay.slots.map((s, i) =>
            (s.fulfilled && s.kind !== "rest") || (!caliOn && s.kind === "workout") ? null : (
              <SheetButton
                key={`rm${i}`}
                tone="danger"
                onClick={() => {
                  void removeScheduleSlot(picking, i);
                  setPicking(null);
                }}
              >
                Remove planned {s.kind === "run" ? "run" : s.kind === "rest" ? "rest day" : `day ${s.planId ?? "workout"}`}
              </SheetButton>
            ),
          )}
          {/* Only the combinations that mean something: one workout and one run
              per day at most, and rest is exclusive with both. Where an action
              replaces something, the label says "instead" so the removal is
              not a surprise. */}
          {offer.workout && (
            <SheetButton
              onClick={() => {
                void addScheduleSlot(picking, { kind: "workout", planId: null, source: "manual" });
                setPicking(null);
              }}
            >
              {slot.rest ? "Plan a workout instead" : "Plan a workout"}
            </SheetButton>
          )}
          {offer.run && (
            <SheetButton
              onClick={() => {
                void addScheduleSlot(picking, { kind: "run", source: "manual" });
                setPicking(null);
              }}
            >
              {slot.rest ? "Plan a run instead" : "Plan a run"}
            </SheetButton>
          )}
          {offer.rest && (
            <SheetButton
              onClick={() => {
                void addScheduleSlot(picking, { kind: "rest", source: "manual" });
                setPicking(null);
              }}
            >
              {slot.workout || slot.run ? "Plan a rest day instead" : "Plan a rest day"}
            </SheetButton>
          )}
          {nothingToDo && (
            <p className="py-2 text-center text-[13px] text-ink-3">
              This day is done. Nothing left to plan.
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}

/** One mark inside a day tile: a session letter or a run. */
interface Mark {
  color: string;
  done: boolean;
  /** the session letter; absent means this is a run */
  letter?: string;
}

/** Stamp size as a fraction of the tile, not in pixels. Pixels meant guessing
 *  the tile size, and the tile is 31px wide at 320px viewport and 45px at 412px,
 *  so any fixed number either overflowed the small case or floated in the large
 *  one. cqmin is the tile's shorter side, so these hold at every width:
 *  two 50s clear a 114%-tall tile, and so do three 33s. */
function stampSize(count: number, withDots: boolean) {
  // With challenge dots along the bottom the stamps get ~89cqmin of the
  // 114cqmin-tall tile instead of all of it, so every step shrinks to fit:
  // 64, two 40s plus the gap, three 26s plus two gaps all clear 89.
  if (withDots) {
    if (count <= 1) return { chip: "64cqmin", text: "34cqmin" };
    if (count === 2) return { chip: "40cqmin", text: "22cqmin" };
    return { chip: "26cqmin", text: "14cqmin" };
  }
  if (count <= 1) return { chip: "78cqmin", text: "42cqmin" };
  if (count === 2) return { chip: "50cqmin", text: "27cqmin" };
  return { chip: "33cqmin", text: "18cqmin" };
}

/** Challenge dot size and gap in cqmin: four 16s and three 5s are 79, so a row
 *  of up to four fits the tile's width with margin; more shrink. */
function dotSize(count: number) {
  if (count <= 4) return { dot: 16, gap: 5 };
  if (count === 5) return { dot: 14, gap: 4 };
  return { dot: 12, gap: 3 };
}

function DayCell({
  day,
  weekday,
  caliOn,
  challenges,
  onClick,
}: {
  day: TrainingDay;
  weekday: string;
  caliOn: boolean;
  challenges: ChallengeRow[];
  onClick: () => void;
}) {
  const plannedRest = day.slots.some((s) => s.kind === "rest");
  const marks: Mark[] = [
    ...(caliOn
      ? day.sessions.map((sess) => ({ color: planColor(sess.planId), done: true, letter: sess.planId ?? "?" }))
      : []),
    ...(day.runs.length > 0 ? [{ color: "var(--accent)", done: true }] : []),
    ...(caliOn
      ? day.slots
          .filter((s) => s.kind === "workout" && !s.fulfilled)
          .map((s) => ({ color: planColor(s.planId), done: false, letter: s.planId ?? "?" }))
      : []),
    ...(day.slots.some((s) => s.kind === "run" && !s.fulfilled) ? [{ color: "var(--accent)", done: false }] : []),
  ];
  const dots = challenges.length > 0 ? day.daily : [];
  const anyDot = dots.some((d) => d !== "na");
  // A past day with nothing on it reads as rest too, just more faintly than one
  // you deliberately planned. Not when its challenge dots already say what the
  // day held: dash plus dots was one mark too many for the tile.
  const impliedRest = !marks.length && !plannedRest && day.isPast && !anyDot;
  const size = stampSize(marks.length, dots.length > 0);
  const ds = dotSize(dots.length);

  return (
    <button
      onClick={onClick}
      aria-label={`${day.date}: ${describeDay(day)}. Tap to plan.`}
      className="flex flex-1 flex-col items-center gap-1 active:opacity-70"
    >
      <span className={`text-[10px] ${day.isToday ? "font-semibold text-ink" : "text-ink-3"}`}>{weekday}</span>
      {/* aspect, not a fixed height: at h-14 the tile was 42x56 on a 360px
          screen, tall enough to read as a stretched pill rather than a tile,
          and it stayed 56 on every screen width. 7/8 keeps it near square and
          scales with the column. */}
      <span
        // containerType makes cqmin below resolve against this tile
        style={{ containerType: "size" }}
        className={`flex aspect-[7/8] w-full flex-col items-center rounded-lg bg-page ${
          day.isToday ? "ring-1 ring-accent" : ""
        }`}
      >
        <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-0.5">
          {/* Done is a filled stamp, planned is a dashed outline. Opacity alone
              was the previous encoding and it did not read: a finished session
              has to look like an achievement, not a dimmer intention. */}
          {marks.map((m, i) => (
            <span
              key={i}
              className={`flex items-center justify-center rounded-full font-bold leading-none ${
                m.done ? "" : "border-[1.5px] border-dashed"
              }`}
              style={{
                width: size.chip,
                height: size.chip,
                background: m.done ? m.color : "transparent",
                borderColor: m.done ? undefined : m.color,
                color: m.done ? "var(--page)" : m.color,
                opacity: m.done ? 1 : 0.75,
              }}
            >
              {m.letter ? (
                <span style={{ fontSize: size.text }}>{m.letter}</span>
              ) : (
                <RunGlyph className="h-[62%] w-[62%]" />
              )}
            </span>
          ))}
          {/* a deliberate rest day is a visible dash; an unplanned empty past day
              gets the same shape, fainter */}
          {plannedRest && !marks.length && <span className="h-[3px] w-4 rounded-full bg-[var(--ink-3)]" />}
          {impliedRest && <span className="h-[3px] w-4 rounded-full bg-grid" />}
        </span>
        {/* One dot per daily challenge, same encoding again: filled when done,
            an outline while today is still open, a faint dot for a missed
            day. A challenge that did not exist yet keeps its slot invisibly,
            so each one stays in the same column all week. */}
        {dots.length > 0 && (
          <span
            className="flex shrink-0 items-center justify-center"
            style={{ gap: `${ds.gap}cqmin`, paddingBottom: "9cqmin" }}
            aria-hidden
          >
            {dots.map((st, i) => (
              <ChallengeDot key={challenges[i].id} state={st} color={challengeCss(challenges[i].color)} size={ds.dot} />
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

function ChallengeDot({ state, color, size }: { state: DayState; color: string; size: number }) {
  return (
    <span
      className="rounded-full"
      style={{
        width: `${size}cqmin`,
        height: `${size}cqmin`,
        visibility: state === "na" ? "hidden" : undefined,
        background: state === "done" ? color : state === "missed" ? "var(--grid)" : "transparent",
        boxShadow: state === "open" ? `inset 0 0 0 1.5px ${color}` : undefined,
      }}
    />
  );
}

function Counter({
  icon,
  color,
  done,
  goal,
  floor,
  label,
  extra,
  segments,
}: {
  icon: React.ReactNode;
  color: string;
  done: number;
  goal: number;
  floor?: number;
  /** dropped when three counters share the row; the icons carry it */
  label?: string;
  /** a secondary stat pinned right, e.g. the week's km */
  extra?: string;
  /** fill as stacked parts in their own colours instead of one bar */
  segments?: { color: string; value: number }[];
}) {
  const pct = goal > 0 ? Math.min(100, (done / goal) * 100) : 0;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <span style={{ color }}>{icon}</span>
        <span className="tnum text-[13px] font-medium">
          {done}/{goal}
        </span>
        {label && <span className="truncate text-[11px] text-ink-3">{label}</span>}
        {extra && <span className="tnum ml-auto shrink-0 text-[12px] font-medium text-ink-2">{extra}</span>}
      </div>
      <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-grid">
        {segments ? (
          segments.map((sg, i) =>
            sg.value > 0 ? (
              <div
                key={i}
                className="h-full transition-[width] duration-300"
                style={{ width: `${goal > 0 ? Math.min(100, (sg.value / goal) * 100) : 0}%`, background: sg.color }}
              />
            ) : null,
          )
        ) : (
          <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: color }} />
        )}
      </div>
      {/* the goal is a range (e.g. 2-3), so say when the floor is already met */}
      {floor != null && done >= floor && done < goal && (
        <div className="mt-0.5 text-[10px] text-ink-3">on track</div>
      )}
    </div>
  );
}

function PagerBtn({ dir, onClick }: { dir: "prev" | "next"; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      aria-label={dir === "prev" ? "previous week" : "next week"}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-page text-ink-2 disabled:opacity-25"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {dir === "prev" ? <path d="M14.5 6l-6 6 6 6" /> : <path d="M9.5 6l6 6-6 6" />}
      </svg>
    </button>
  );
}

function describeDay(day: TrainingDay): string {
  const parts: string[] = [];
  for (const s of day.sessions) parts.push(`day ${s.planId} done`);
  if (day.runs.length) parts.push(day.runs.length > 1 ? `${day.runs.length} runs` : "run done");
  for (const s of day.slots) {
    if (s.kind === "rest") {
      parts.push("rest day planned");
      continue;
    }
    if (s.fulfilled) continue;
    parts.push(s.kind === "run" ? "run planned" : `day ${s.planId ?? "workout"} planned`);
  }
  if (!parts.length) return day.isPast ? "rest day" : "nothing planned";
  return parts.join(" · ");
}
