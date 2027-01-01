// Sequential, polite, resumable sync executor. Progress flows into the
// zustand sync store; durable per-item ingest means an abort or app kill
// loses nothing (the planner recomputes what's missing next run).
import { db } from "../db/schema";
import {
  bulkPutWellness,
  getAllRuns,
  getSyncState,
  putActivityData,
  putWellness,
  setKv,
  setSyncState,
  upsertActivities,
} from "../db/repo";
import { GcHttpError, gcGet, getDisplayName, sleep, RateLimitedError } from "../garmin/client";
import { AuthExpiredError } from "../garmin/auth";
import { ep } from "../garmin/endpoints";
import { buildActivityData, explodeRangePayload, INGEST_VERSION } from "./ingest";
import { plan, type PlanSettings, type WorkItem } from "./planner";
import { useSync } from "../../store/syncStore";
import { useSettings } from "../../store/settingsStore";
import type { ActivitySummary, ActivityWeather, HrTimeInZone, LapDTO } from "../garmin/types";

let abortRequested = false;
let running = false;

const PAGE = 100;
/** this many failures in a row is no connection, not bad luck */
const GIVE_UP_AFTER = 3;

/** For data that may simply not exist (no weather for a treadmill run): a "no"
 *  from Garmin is null. Anything else is a failure and must not be stored as if
 *  the data were empty, or it is never asked for again. */
async function optional<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof GcHttpError && e.status < 500) return null;
    throw e;
  }
}

export function abortSync() {
  abortRequested = true;
}

export function isSyncRunning() {
  return running;
}

export async function syncNow(): Promise<void> {
  if (running) return;
  running = true;
  abortRequested = false;
  const store = useSync.getState();
  const settings = useSettings.getState();
  const delayMs = settings.politenessDelayMs;

  try {
    store.setPhase("planning");
    const displayName = await getDisplayName();

    const planSettings: PlanSettings = {
      backfillDays: settings.backfillDays,
      readinessBackfillDays: settings.readinessBackfillDays,
    };
    const items: WorkItem[] = await plan(planSettings);
    let total = items.length;
    let done = 0;
    store.setPhase("running");
    let failed = 0;
    let inARow = 0;

    const tick = async (label: string) => {
      done++;
      store.progress(done, total, label);
      await sleep(delayMs + Math.random() * 150);
    };

    for (const item of items) {
      if (abortRequested) {
        store.setPhase("idle");
        return;
      }
      try {
        if (item.kind === "activities") {
          failed += await runActivities(() => abortRequested, delayMs, (n) => (total += n), tick);
          if (abortRequested) continue;
        } else if (item.kind === "singleton") {
          const payload = await optional(gcGet(ep.personalRecords(displayName)));
          if (payload != null) await setKv("personalRecords", { payload, fetchedAt: Date.now() });
        } else if (item.kind === "perDay") {
          const payload = await fetchPerDay(item.metric, item.date, displayName);
          if (payload != null) {
            await putWellness({ metric: item.metric, date: item.date, payload, fetchedAt: Date.now() });
          } else {
            // 204/empty — record the attempt so final days stop being re-fetched
            await putWellness({ metric: item.metric, date: item.date, payload: null, fetchedAt: Date.now() });
          }
        } else {
          const payload = await fetchRange(item, displayName);
          if (payload != null) {
            const rows = explodeRangePayload(item.metric, payload);
            await bulkPutWellness(rows);
            // mark requested-but-absent days so they don't replan forever
            const returned = new Set(rows.map((r) => r.date));
            const fillers = [];
            for (let d = new Date(item.from + "T00:00:00"); isoDate(d) <= item.to; d.setDate(d.getDate() + 1)) {
              const ds = isoDate(d);
              if (!returned.has(ds)) fillers.push({ metric: item.metric, date: ds, payload: null, fetchedAt: Date.now() });
            }
            if (fillers.length) await bulkPutWellness(fillers);
          }
        }
        inARow = 0;
        await tick(item.label);
      } catch (e) {
        if (e instanceof RateLimitedError) {
          store.setPhase("error", `Garmin rate limit. Try again in ~${Math.ceil(e.retryAfterS / 60)} min; progress is saved.`);
          return;
        }
        if (e instanceof AuthExpiredError) {
          store.setAuth("expired");
          store.setPhase("error", "Garmin login expired. Re-paste tokens in Settings.");
          return;
        }
        console.warn(`sync item failed (${item.label})`, e);
        failed++;
        if (++inARow >= GIVE_UP_AFTER) {
          store.setPhase("error", "Garmin cannot be reached. What was loaded is saved, the rest comes with the next sync.");
          return;
        }
        await tick(item.label + " (failed)");
      }
    }

    if (failed) {
      // not counted as a sync, so the next start of the app tries again
      store.setPhase("error", `${failed} ${failed === 1 ? "part" : "parts"} could not be loaded. The next sync gets them.`);
      return;
    }
    await setSyncState("lastSyncAt", Date.now());
    store.setLastSyncAt(Date.now());
    store.setPhase("done");
  } catch (e) {
    useSync.getState().setPhase("error", e instanceof Error ? e.message : String(e));
  } finally {
    running = false;
  }
}

/** Every activity ever recorded, once; after that only what is new. */
async function listActivities(aborted: () => boolean, delayMs: number): Promise<void> {
  const known = new Set(await db.activities.toCollection().primaryKeys());
  const haveAll = (await getSyncState<boolean>("allActivitiesListed")) === true;
  for (let start = 0; !aborted(); start += PAGE) {
    const page = await gcGet<ActivitySummary[]>(ep.activities(start, PAGE));
    if (!Array.isArray(page)) throw new Error("activities list: unexpected answer");
    await upsertActivities(page);
    if (page.length < PAGE) {
      await setSyncState("allActivitiesListed", true);
      return;
    }
    if (haveAll && page.some((a) => known.has(a.activityId))) return;
    await sleep(delayMs);
  }
}

/** The list, then track, laps, weather and zones of every run that lacks them,
 *  newest first. Reads what is missing from the database, so an import that was
 *  interrupted goes on where it stopped. Returns how many runs failed. */
async function runActivities(
  aborted: () => boolean,
  delayMs: number,
  more: (n: number) => void,
  tick: (label: string) => Promise<void>,
): Promise<number> {
  await listActivities(aborted, delayMs);
  const have = new Map((await db.activityData.toArray()).map((d) => [d.activityId, d.ingestV ?? 1]));
  const todo = (await getAllRuns()).filter((r) => (have.get(r.activityId) ?? 0) < INGEST_VERSION);
  more(todo.length);

  let failed = 0;
  let inARow = 0;
  for (const run of todo) {
    if (aborted()) break;
    const id = run.activityId;
    const label = `run ${run.startTimeLocal ?? id}`;
    try {
      const details = await optional(gcGet(ep.activityDetails(id)));
      const splits = await optional(gcGet<{ lapDTOs?: LapDTO[] }>(ep.activitySplits(id)));
      const weather = await optional(gcGet<ActivityWeather>(ep.activityWeather(id)));
      const hrZones = await optional(gcGet<HrTimeInZone[]>(ep.activityHrZones(id)));
      await putActivityData(
        buildActivityData(id, details as Parameters<typeof buildActivityData>[1], splits, weather, hrZones),
      );
      inARow = 0;
      await tick(label);
    } catch (e) {
      if (e instanceof RateLimitedError || e instanceof AuthExpiredError) throw e;
      console.warn(`sync failed (${label})`, e);
      failed++;
      if (++inARow >= GIVE_UP_AFTER) throw e;
      await tick(label + " (failed)");
    }
  }
  return failed;
}

async function fetchPerDay(metric: string, date: string, displayName: string): Promise<unknown> {
  switch (metric) {
    case "sleep":
      return gcGet(ep.sleep(displayName, date));
    case "stress":
      return gcGet(ep.stress(date));
    case "hrv":
      return gcGet(ep.hrv(date));
    case "readiness":
      return gcGet(ep.trainingReadiness(date));
    case "trainingStatus":
      return gcGet(ep.trainingStatus(date));
    default:
      return null;
  }
}

async function fetchRange(
  item: { metric: string; from: string; to: string },
  displayName: string,
): Promise<unknown> {
  switch (item.metric) {
    case "bodyBattery":
      return gcGet(ep.bodyBattery(item.from, item.to));
    case "steps":
      return gcGet(ep.steps(item.from, item.to));
    case "rhr":
      return gcGet(ep.rhr(displayName, item.from, item.to));
    case "maxmet":
      return gcGet(ep.maxmet(item.from, item.to));
    case "racePredictions":
      return optional(gcGet(ep.racePredictionsDaily(displayName, item.from, item.to)));
    case "enduranceScore":
      return optional(gcGet(ep.enduranceScoreStats(item.from, item.to)));
    default:
      return null;
  }
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
