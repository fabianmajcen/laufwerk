// W7 — calendar heatmap: cell = sleep score (Garmin readiness is empty for
// this device), ring = run day, copper dot = calisthenics session. The
// train-recover rhythm at a glance.
import { useMemo } from "react";
import { EChart } from "./EChart";
import { mixHex, tokens, tooltipDefaults } from "./theme";
import { toSleepView, useRuns, useWellnessRange, useWorkoutSessions } from "../../lib/hooks";
import { Card } from "../components/ScreenHeader";
import { Legend } from "../components/Legend";
import { useSettings } from "../../store/settingsStore";
import { isoDate, parseGarminLocal } from "../../lib/format";

const MONTHS = 3;

export function TrainingCalendar({ onOpenDay }: { onOpenDay?: (date: string) => void }) {
  const rows = useWellnessRange("sleep", MONTHS * 31);
  const runs = useRuns();
  const allSessions = useWorkoutSessions(MONTHS * 31);
  const theme = useSettings((s) => s.theme);
  // with workouts switched off the grid is sleep and runs only
  const workoutsOn = useSettings((s) => s.features.workouts);
  const sessions = workoutsOn ? allSessions : undefined;

  const option = useMemo(() => {
    const t = tokens();
    const sleepByDate = new Map(
      (rows ?? [])
        .map(toSleepView)
        .filter((v): v is NonNullable<typeof v> => v != null && v.score != null)
        .map((v) => [v.date, v.score as number]),
    );
    const runDates = new Set((runs ?? []).map((r) => isoDate(parseGarminLocal(r.startTimeLocal))));
    // which session letters landed on each day, so the tooltip can name them
    const workoutsByDate = new Map<string, string[]>();
    for (const sess of sessions ?? []) {
      const list = workoutsByDate.get(sess.date) ?? [];
      list.push(sess.planId);
      workoutsByDate.set(sess.date, list);
    }

    const end = new Date();
    const start = new Date(end.getFullYear(), end.getMonth() - MONTHS + 1, 1);
    const range = [isoDate(start), isoDate(end)];

    const cells: [string, number][] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const ds = isoDate(d);
      const score = sleepByDate.get(ds);
      if (score != null) cells.push([ds, score]);
    }
    const runCells = [...runDates].filter((d) => d >= range[0] && d <= range[1]).map((d) => [d, 1] as [string, number]);
    const workoutCells = [...workoutsByDate.keys()]
      .filter((d) => d >= range[0] && d <= range[1])
      .map((d) => [d, 1] as [string, number]);

    return {
      tooltip: {
        ...tooltipDefaults(t),
        formatter: (p: { data?: [string, number]; seriesIndex: number }) => {
          const d = p.data?.[0];
          if (!d) return "";
          const score = sleepByDate.get(d);
          return `<b>${new Date(d + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</b><br/>${
            score != null ? `sleep ${score}` : "no sleep data"
          }${runDates.has(d) ? " · run" : ""}${
            workoutsByDate.has(d) ? ` · day ${workoutsByDate.get(d)!.join(" + ")}` : ""
          }<br/><span style="opacity:.7">tap for day summary</span>`;
        },
      },
      calendar: {
        top: 26,
        left: 34,
        right: 8,
        cellSize: ["auto", 15],
        range,
        splitLine: { show: false },
        itemStyle: { color: "transparent", borderColor: t.card, borderWidth: 2 },
        dayLabel: { color: t.ink3, fontSize: 10, firstDay: 1, nameMap: ["S", "M", "T", "W", "T", "F", "S"] },
        monthLabel: { color: t.ink2, fontSize: 11 },
        yearLabel: { show: false },
      },
      visualMap: {
        show: false,
        min: 40,
        max: 100,
        inRange: {
          color: [mixHex(t.recencyLo, t.card, 0.55), t.recencyLo, t.recencyHi],
        },
        seriesIndex: 0,
      },
      series: [
        { type: "heatmap", coordinateSystem: "calendar", data: cells },
        {
          type: "scatter",
          coordinateSystem: "calendar",
          data: runCells,
          symbol: "circle",
          symbolSize: 13,
          itemStyle: { color: "transparent", borderColor: t.statusGood, borderWidth: 2 },
          silent: true,
          z: 3,
        },
        {
          type: "scatter",
          coordinateSystem: "calendar",
          data: workoutCells,
          symbol: "circle",
          symbolSize: 7,
          // the card-coloured hairline keeps it separate from the cell beneath,
          // whatever the sleep score painted there
          itemStyle: { color: t.elevation, borderColor: t.card, borderWidth: 1 },
          silent: true,
          z: 4,
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, runs, sessions, theme]);

  return (
    <Card
      kicker="Rhythm"
      title="Last 3 months"
      info={
        workoutsOn
          ? "Cells show the sleep score, brighter is better. Green rings mark run days and copper dots mark calisthenics sessions, so the whole training rhythm sits on one grid. Tap a day for its summary."
          : "Cells show the sleep score, brighter is better. Green rings mark run days, so the training rhythm sits on one grid. Tap a day for its summary."
      }
    >
      <EChart
        option={option}
        height={150}
        onEvents={
          onOpenDay
            ? {
                click: (p) => {
                  const q = p as { data?: [string, number] };
                  if (q.data?.[0]) onOpenDay(q.data[0]);
                },
              }
            : undefined
        }
      />
      <Legend
        items={[
          { swatch: "gradient", gradient: "linear-gradient(to right, color-mix(in srgb, var(--recency-lo) 45%, var(--card)), var(--recency-lo), var(--recency-hi))", label: "sleep low → high" },
          { swatch: "ring", color: "var(--status-good)", label: "run" },
          ...(workoutsOn ? [{ swatch: "dot" as const, color: "var(--elevation)", label: "workout" }] : []),
        ]}
      />
    </Card>
  );
}
