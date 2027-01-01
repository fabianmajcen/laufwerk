// Headless: keeps the two things that live outside the WebView in step with the
// data, whichever tab is open. The home-screen widget gets its snapshot, the
// native reminder scheduler gets what to remind about, and taps made on a
// notification or the + widget while the app was closed get filed into Dexie.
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
import { useGoalTimer } from "../store/goalTimerStore";
import { buildWidgetData, writeWidgetData } from "../lib/widget";
import {
  buildReminderConfig,
  configureReminders,
  ackNativeTaps,
  onNativeCompletion,
  onNotificationOpen,
  pendingNativeTaps,
  remindersAvailable,
} from "../lib/reminders";
import { getUpcomingPlanned } from "../lib/db/workouts";
import { addToChallenge, completeChallenge } from "../lib/db/daily";

const NONE: Record<string, string> = {};

let filing: Promise<void> = Promise.resolve();

/** Files the taps the native side collected, in order, then acknowledges them.
 *  One run at a time; and since every tap has an id the database remembers, a
 *  tap filed but not yet acknowledged when the app dies still counts once. */
function fileNativeTaps(): Promise<void> {
  filing = filing.then(async () => {
    const filed: string[] = [];
    for (const t of await pendingNativeTaps()) {
      const src = t.src ?? "notification";
      try {
        if (t.n == null) await completeChallenge(t.id, t.date, src, t.u, t.at);
        else await addToChallenge(t.id, t.date, t.n, src, t.u, t.at);
        filed.push(t.u);
      } catch (e) {
        // stays pending, tried again on the next open
        console.warn("[reminders] filing a tap failed", e);
      }
    }
    await ackNativeTaps(filed);
  });
  return filing;
}

export function NativeBridge() {
  const { fab } = useFabScore();
  const week = useTrainingWeek(0);
  const daily = useDaily();
  const today = useToday();
  const caliOn = useSettings((s) => s.features.workouts);
  const dailyOn = useSettings((s) => s.features.daily);
  const reminders = useSettings((s) => s.reminders);
  const plannedOn = reminders.planned;
  const planned = useLiveQuery(
    async () => (plannedOn ? getUpcomingPlanned(today, caliOn) : NONE),
    [plannedOn, today, caliOn],
  );

  useEffect(() => {
    if (!week) return;
    void writeWidgetData(buildWidgetData(fab, week, { caliOn, dailyOn }));
  }, [fab, week, caliOn, dailyOn]);

  useEffect(() => {
    if (!daily || !planned || !week) return;
    void configureReminders(buildReminderConfig(daily, week, planned, { dailyOn, caliOn, reminders }));
  }, [daily, week, planned, dailyOn, caliOn, reminders]);

  useEffect(() => {
    if (!remindersAvailable) return;
    void fileNativeTaps();
    // live while the app is open (a Done tapped from the shade), and on resume
    // for the ones tapped while it was in the background
    const offDone = onNativeCompletion(() => void fileNativeTaps());
    const resume = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void fileNativeTaps();
    });
    // a tapped reminder lands on Today with the challenges in view
    const offOpen = onNotificationOpen((target) => {
      if (target === "daily") useUi.getState().focusDaily();
      else if (target.startsWith("timer:")) {
        useUi.getState().focusDaily();
        useGoalTimer.getState().show(target.slice("timer:".length));
      }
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
