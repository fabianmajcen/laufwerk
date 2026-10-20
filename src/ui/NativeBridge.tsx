// Headless: keeps the two things that live outside the WebView in step with the
// data, whichever tab is open. The home-screen widget gets its snapshot, the
// native reminder scheduler gets what to remind about, and "Done" taps made on
// a notification while the app was closed get filed into Dexie.
//
// This used to be an effect inside the Today tab, which meant the widget only
// refreshed while Today was mounted; checking off a challenge anywhere has to
// reach the home screen too.
import { useEffect } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { App as CapApp } from "@capacitor/app";
import { useDaily, useFabScore, useTrainingWeek } from "../lib/hooks";
import { useToday } from "../lib/timer";
import { useSettings } from "../store/settingsStore";
import { useUi } from "../store/uiStore";
import { buildWidgetData, writeWidgetData } from "../lib/widget";
import {
  buildReminderConfig,
  configureReminders,
  consumeNativeCompletions,
  onNativeCompletion,
  onNotificationOpen,
  remindersAvailable,
} from "../lib/reminders";
import { getUpcomingPlanned } from "../lib/db/workouts";
import { completeChallenge } from "../lib/db/daily";

const NONE: Record<string, string> = {};

/** Files Done taps the native side collected. Idempotent per day, so a
 *  duplicate (or one the app also logged by hand) changes nothing. */
async function fileNativeCompletions() {
  for (const c of await consumeNativeCompletions()) {
    await completeChallenge(c.id, c.date, "notification").catch(() => {});
  }
}

export function NativeBridge() {
  const { fab } = useFabScore();
  const week = useTrainingWeek(0);
  const daily = useDaily();
  const today = useToday();
  const caliOn = useSettings((s) => s.features.workouts);
  const dailyOn = useSettings((s) => s.features.daily);
  const plannedOn = useSettings((s) => s.reminders.planned);
  const plannedAt = useSettings((s) => s.reminders.plannedAt);
  const planned = useLiveQuery(
    async () => (plannedOn ? getUpcomingPlanned(today, caliOn) : NONE),
    [plannedOn, today, caliOn],
  );

  useEffect(() => {
    if (!week) return;
    void writeWidgetData(buildWidgetData(fab, week, { caliOn, dailyOn }));
  }, [fab, week, caliOn, dailyOn]);

  useEffect(() => {
    if (!daily || !planned) return;
    void configureReminders(buildReminderConfig(daily, planned, { dailyOn, plannedOn, plannedAt }));
  }, [daily, planned, dailyOn, plannedOn, plannedAt]);

  useEffect(() => {
    if (!remindersAvailable) return;
    void fileNativeCompletions();
    // live while the app is open (a Done tapped from the shade), and on resume
    // for the ones tapped while it was in the background
    const offDone = onNativeCompletion(() => void fileNativeCompletions());
    const resume = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void fileNativeCompletions();
    });
    // a tapped reminder lands on Today with the challenges in view
    const offOpen = onNotificationOpen((target) => {
      if (target === "daily") useUi.getState().focusDaily();
      else useUi.getState().setTab("today");
    });
    return () => {
      offDone();
      offOpen();
      void resume.then((s) => s.remove()).catch(() => {});
    };
  }, []);

  return null;
}
