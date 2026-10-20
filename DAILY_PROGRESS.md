# Daily challenges, reminders, feature switches: progress log

Requested 2026-10-20. Semester started: uni calisthenics (Tue, 90 min) and acrobatics
(Sat, 135 min) plus 2 runs a week is enough structured training, so the A/B/C plan
becomes optional and the app gains small DAILY challenges instead (50 push-ups, one
handstand practice, maybe pull-ups later). Asked for, in his words: workouts optional
in Settings, a daily tracker with nameable items and units, presets (1 handstand
practice, 50 push-ups, 20 pull-ups, 10 min meditation) or custom, notifications
"real bad" with a morning push-up reminder, and the widget showing the daily
challenges instead of workouts.

## What exists now

- **Settings, Features card**: `features.daily` and `features.workouts`, both default
  on. Off only HIDES (tab, week strip, widget, calendar dots, Settings card); no data
  is deleted. Workouts off removes the Train tab (`TabBar hidden`), and App maps a
  stale `tab === "training"` to Today.
- **Data**: Dexie **v3** adds `challenges` (id, order) and `challengeLogs`
  (id = `date|challengeId`, date, challengeId). One log row per challenge per day
  with an accumulated `amount` and a `target` snapshot; no row means not done (no
  tombstones). Both tables are in `exportAll()` and in the restore
  (`importWorkouts`), never in "Clear synced Garmin data".
- **Presets** (`lib/daily/presets.ts`): push-ups 50 reps rose with a 07:30 reminder,
  handstand practice once a day amber, pull-ups 20 teal, meditation 10 min violet.
  Units reps / min / sec / times / custom label. Colours avoid blue (= run).
- **Today tab**: `DailyCard` right under readiness. The ring finishes a challenge in
  one tap; a done ring opens the sheet instead of un-ticking (mis-tap rule from the
  player). Row tap opens `ChallengeSheet`: quick adds (~1/10, 1/5, 1/2 of target,
  snapped to nice numbers), mark done, undo, edit. Empty state = preset grid.
- **Daily sub-screen** (Today, "Streaks ›"): per challenge streak, best, done of last
  30 days, 16-week grid (done colour, missed grey, before-it-existed faint grey,
  today outlined), plus "Add another" with the unused presets and "Your own".
- **Week strip**: one dot per challenge along the bottom of each tile (filled done,
  outline open today, grey missed, invisible but slot kept when n/a). Stamps shrink
  when dots are present (`stampSize(count, withDots)`). Third counter = completions
  this week with a segmented bar in challenge colours; with three counters the text
  labels drop. The day sheet lets you tick challenges for today and past days.
- **`useToday()`** (lib/timer.ts): shared date store that flips at local midnight and
  on resume. `useDaily` and `useTrainingWeek` depend on it, and every log write reads
  the date at tap time, so a sheet left open past midnight cannot log into yesterday.

## Notifications (native)

No plugin from npm: `RemindersPlugin` (in-app Capacitor plugin, registered in
MainActivity BEFORE `super.onCreate`), `DailyReminders` (logic), `ReminderReceiver`.

- The app pushes ONE JSON config (`NativeBridge` -> `configureReminders`, deduped):
  challenges with name, detail, `at`, streak through yesterday, colour; what is done
  today; planned run/workout days (if that reminder is on).
- ONE AlarmManager alarm, always for the next thing due, re-armed on every fire. That
  is what makes reminders keep coming without the app being opened.
  `setExactAndAllowWhileIdle` when `canScheduleExactAlarms()`, else a 10-minute
  `setWindow`. Manifest: `USE_EXACT_ALARM` (granted at install on 13+; Play would
  forbid it, this APK is sideloaded) + `SCHEDULE_EXACT_ALARM maxSdk 32`.
- Fires only while the challenge is still open. "fired" is keyed `date@HH:MM`, so
  moving the time later the same day still fires. Late alarms still post up to 6 h;
  a re-arm catches up anything due in the last 10 min.
- Buttons: **Done** logs natively (pending queue + `nativeDone`), cancels the
  notification, refreshes widgets, emits "completion" to a live app. **Snooze 1 h**
  re-posts in an hour (dropped if it would cross midnight).
- The app files pending Done taps on start, on resume and on the live event
  (`consumeCompletions` is atomic and also drops them from `nativeDone`, which is what
  makes an in-app undo of a notification Done stick).
- Midnight alarm (+30 s) while any challenge exists: redraws the widget for rollover.
- Re-armed on BOOT_COMPLETED, MY_PACKAGE_REPLACED, TIME_SET, TIMEZONE_CHANGED.
- Streak text in the notification is walked natively from the app's last count plus
  `nativeDone`, so it stays right on mornings the app was not opened.
- Tap on a notification or the widget: launch extra `laufwerk.open` -> plugin
  `handleOnNewIntent` -> retained "open" event -> `uiStore.focusDaily()` (one-shot,
  consumed by Today; App closes Settings).
- Settings, Reminders card: permission status with Allow / Open settings, per-challenge
  times listed, optional "Planned run (or workout)" reminder with its own time, a test
  notification button, and a hint if exact alarms are off.
- Channels: "Daily challenges" (HIGH, heads-up) and "Planned runs" (DEFAULT).

## Widget

- Payload (`lib/widget.ts`, built from the CURRENT week only so dots and bar cannot
  disagree): `caliOn`, `daily {items[id, c, done], done, total}`, per-day `dd`
  (1 done, 0 open/missed, -1 n/a), and `date` + `weekStart`.
- `WidgetRollover.java` brings an old snapshot to now before drawing: moves the today
  ring, opens the new day's challenges, starts a blank week on a new Monday, recomputes
  implied rest, and overlays notification Done taps. Readiness from an earlier day is
  faded and labelled "yesterday" / "N days ago" instead of a verdict.
- Tiles: a dots band carved from the bottom (`dotSize`, 80% of tile width); stamps
  get the rest. Two-line widget: runs bar + "1/2 today" bar segmented per challenge
  (else the cali bar if workouts are on). Compact counters: runs, today's challenges
  (or cali), km.
- Widget tap now lands on Today with the challenges in view.

## Verified

- tsc + oxlint clean; `assembleDebug` clean; merged manifest has the permissions and
  the receiver with all four system actions.
- Browser (mock, 360x800 DPR 3): empty state, preset editor, adding three, ring
  complete, partial +25, sheet, Daily screen with seeded 25-day history (streak 9,
  best 9, 23/26), week dots, last-week pager, retro tick 16/21 -> 17/21, Settings
  Features card, workouts off -> 4 tabs and labelled counters, light theme.
- **Android 15 emulator (API 35), real APKs**:
  - released v0.2.54 installed first (Dexie 20), a run planned, then this build
    installed over it: Dexie 30, plans A/B/C and the planned run intact, no errors.
  - the POST_NOTIFICATIONS prompt appears on "Add challenge" with a reminder.
  - `dumpsys alarm`: `window=0 exactAllowReason=policy_permission`, i.e. exact via
    USE_EXACT_ALARM; reminders posted at :01 past the minute.
  - Done with the app alive: filed at once ("All done today", `source:
    "notification"`). Done with the process killed (`am kill`): queued natively,
    filed on the next start. Snooze: exact alarm +1 h; a snooze that crossed
    midnight was dropped, not posted.
  - a challenge already done did not fire.
  - both widgets added through the Pixel launcher; ring + runs bar + "2/3 today";
    clock jumped to 07:00 next day without opening the app: today moved, three open
    rings, yesterday's missed dot grey, "0/3 today", readiness faded "yesterday".
  - reboot: BOOT_COMPLETED re-armed the alarm. Package replace re-armed it too.
  - widget tap lands on Today with the challenges in view.
  - planned-run reminder: "Run planned today" on the planned channel.

### Testing on the emulator again

`sdkmanager "emulator" "system-images;android-35;google_apis;x86_64"`, AVD `laufwerk35`
(WHPX works on this PC). Commit charge is tight here: 4 GB guest RAM failed,
`-memory 1536` boots in ~20 s. Run with `-no-window -gpu swiftshader_indirect`.
The scratchpad's `dev.mjs` drives it: `adb forward tcp:9333
localabstract:webview_devtools_remote_<pid>` and raw CDP `Runtime.evaluate` (debug
APKs are WebView-debuggable), `screencap` for screenshots, `uiautomator dump` to
find and tap system UI (permission dialog, notification buttons, launcher widget
picker). React inputs need the native value setter plus an `input` event. Do not
`am force-stop` to simulate a dead app: force-stop cancels its alarms. Use
`am kill` from the background. `adb root` + `settings put global auto_time 0` +
`date MMDDhhmmYYYY.ss` moves the clock and fires TIME_SET.

## Hazards (in addition to TRAIN_TAB_PROGRESS.md)

1. **Dexie v3 is another one-way door.** An APK before this version throws
   `VersionError` on a database v3 has opened.
2. `optString` on a JSON null returns the STRING "null" in Android's org.json; every
   time parse goes through `parseTime`, which rejects it.
3. Effects that consume a store flag must not clear their own timer in a cleanup:
   consuming flips the dep, the cleanup runs, and the timer dies (TodayTab focus).
4. A widget payload is only redrawn by `refreshAll` (onPause, alarms, Done) or the
   30-min tick; writing Preferences alone does not redraw it.
