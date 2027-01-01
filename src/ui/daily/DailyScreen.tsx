// Daily challenges, deeper: streaks, a few months of history per challenge, and
// adding or editing them. The Today card is for ticking off; this is for
// looking back and changing the list.
import { useState } from "react";
import { Card } from "../components/ScreenHeader";
import { ExploreRow } from "../components/SubScreen";
import { useDaily } from "../../lib/hooks";
import { useSettings } from "../../store/settingsStore";
import { draftFromPreset } from "../../lib/db/daily";
import { CHALLENGE_PRESETS, challengeCss, fmtPerDay, isCheckOnly, nextFreeColor, unitWord } from "../../lib/daily/presets";
import type { ChallengeToday } from "../../lib/derive/daily";
import { weekStartOf } from "../../lib/derive/weekly";
import { addDays, isoDate } from "../../lib/format";
import { ChallengeEditor, type EditorTarget } from "./ChallengeEditor";
import { ReminderBanner } from "./ReminderStatus";
import { FlameIcon, PlusIcon } from "../components/icons";

const WEEKS = 16;

export function DailyScreen() {
  const daily = useDaily();
  const remindersOn = useSettings((s) => s.reminders.morning || s.reminders.evening);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  if (!daily) return null;

  const active = new Set(daily.items.map((i) => i.challenge.id));
  const offers = CHALLENGE_PRESETS.filter((p) => !active.has(p.id));

  return (
    <>
      <ReminderBanner needed={daily.total > 0 && remindersOn} />

      {daily.items.map((item) => (
        <ChallengeHistory
          key={item.challenge.id}
          item={item}
          today={daily.date}
          onEdit={() => setEditing({ mode: "edit", challenge: item.challenge })}
        />
      ))}

      <Card kicker={daily.total ? "Add another" : "Pick a first one"}>
        {offers.map((p) => (
          <ExploreRow
            key={p.id}
            title={p.name}
            subtitle={fmtPerDay(p)}
            onClick={() => setEditing({ mode: "add", draft: draftFromPreset(p), presetId: p.id })}
            icon={<PlusIcon />}
            iconStyle={{ color: challengeCss(p.color) }}
          />
        ))}
        <ExploreRow
          title="Your own"
          subtitle="Any name, counted in reps, minutes, seconds, times or your own unit"
          onClick={() =>
            setEditing({
              mode: "add",
              draft: {
                name: "",
                unit: "reps",
                target: 10,
                color: nextFreeColor(daily.items.map((i) => i.challenge.color)),
              },
            })
          }
          icon={<PlusIcon />}
        />
      </Card>

      {editing && <ChallengeEditor target={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ChallengeHistory({ item, today, onEdit }: { item: ChallengeToday; today: string; onEdit: () => void }) {
  const c = item.challenge;
  const color = challengeCss(c.color);
  const { current, best } = item.streak;

  // Monday-start columns, oldest on the left, this week on the right
  const lastMonday = isoDate(weekStartOf(new Date(today + "T12:00:00")));
  const firstMonday = addDays(lastMonday, -(WEEKS - 1) * 7);
  const columns: string[][] = [];
  for (let w = 0; w < WEEKS; w++) {
    const monday = addDays(firstMonday, w * 7);
    columns.push(Array.from({ length: 7 }, (_, d) => addDays(monday, d)));
  }

  return (
    <Card>
      <button onClick={onEdit} className="mb-2 flex w-full items-start gap-3 text-left active:opacity-70">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold">{c.name}</span>
          <span className="block text-[12px] text-ink-3">{fmtPerDay(c)}</span>
        </span>
        <span className="shrink-0 text-[13px] text-accent">Edit</span>
      </button>

      {!isCheckOnly(c) && (
        <p className="mb-3 flex items-baseline gap-1.5">
          <span className="tnum text-[26px] font-semibold leading-none">{item.year.toLocaleString("en-GB")}</span>
          <span className="text-[13px] text-ink-3">
            {unitWord(c, item.year)} in {today.slice(0, 4)}
          </span>
        </p>
      )}

      <div className="mb-3 grid grid-cols-3 gap-2">
        <Stat
          value={
            <span className="flex items-center gap-1">
              <span style={{ color: current > 0 ? "var(--ch-amber)" : "var(--ink-3)" }}>
                <FlameIcon size={15} />
              </span>
              {current}
            </span>
          }
          label={current === 1 ? "day in a row" : "days in a row"}
        />
        <Stat value={best} label="best streak" />
        <Stat value={`${item.recent.done}/${item.recent.days}`} label={item.recent.days < 30 ? "days since added" : "of the last 30"} />
      </div>

      {/* plain divs, like the workout history bars: light enough to scroll */}
      <div className="flex gap-[3px]" role="img" aria-label={`${c.name}, last ${WEEKS} weeks`}>
        {columns.map((days) => (
          <div key={days[0]} className="flex flex-1 flex-col gap-[3px]">
            {days.map((d) => {
              const done = item.doneDates.has(d);
              const isToday = d === today;
              const missed = !done && !isToday && d >= c.since && d < today;
              // Before it existed, still a cell, just a fainter one: a brand-new
              // challenge would otherwise be a blank rectangle with one square
              const before = !done && d < c.since;
              return (
                <div
                  key={d}
                  title={d}
                  className="aspect-square w-full rounded-[3px]"
                  style={{
                    background: done ? color : missed || before ? "var(--grid)" : "transparent",
                    opacity: before ? 0.4 : 1,
                    // today, still open: an outline in its colour, as on the week strip
                    boxShadow: isToday && !done ? `inset 0 0 0 1.5px ${color}` : undefined,
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-ink-3">
        <span>{WEEKS} weeks ago</span>
        <span>this week</span>
      </div>
    </Card>
  );
}

function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-xl bg-page px-3 py-2">
      <div className="tnum text-[18px] font-semibold leading-tight">{value}</div>
      <div className="text-[11px] text-ink-3">{label}</div>
    </div>
  );
}
