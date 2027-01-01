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

## 2027-01-01: logging with + buttons

Asked for: tracking matters more than hitting the goal; +10 / +20 buttons in the
notification, the widget and the app; the goal is reached passively by logging.
This section overrides the older text where they differ.

- **Steps**: `ChallengeRow.steps` (two numbers, editable under "+ buttons"); absent =
  derived by `addSteps()` (50 -> +10 +20, 20 -> +5 +10, 10 min -> +5 +10). One helper for
  card, sheet, notification and widget.
- **Card**: + buttons on every counted row, still there after the goal is met. The ring
  no longer completes a counted goal in one tap (that would put reps in the totals that
  never happened); it opens the sheet, which has "Other" and "All 50 reps done". A
  once-a-day check is still ticked on its ring. The title line offers Undo for 8 s.
- **Parts**: `ChallengeLogRow.parts` is an append-only list of taps with unique ids that
  always sums to `amount`; an undo is a negative part, so a row can now hold 0. Not
  indexed, so still Dexie v3. Meant to be what phone and tablet merge later.
- **Native taps**: `pending` entries have ids and an optional `n`. The app reads them
  (`pendingTaps`), files them, then acknowledges (`ackTaps`); only that removes them.
  The config carries `amounts` and `filed`, so native amounts are right in any order of
  config and acknowledgement. `nativeDone` is gone: done is computed from amounts.
- **Notification**: +a, +b, Snooze for counted goals (Android shows three at most), Done and
  Snooze for a check. A + updates the same notification silently until the goal is met. A +
  counts for the day it is tapped; Done for the day the reminder was about.
- **LogWidget** ("Laufwerk + buttons"): real views, one row per goal, as many as fit; Undo
  for 30 min. Reads DailyReminders, not the widget snapshot.
- **Daily screen**: year total per counted goal.

Verified in the browser (360 px, both themes) and, for the native logic, in plain Java
against stand-in Android classes (26 checks: both orders of config and acknowledgement,
new day, upgrade from v0.2.55 data, undo).

Compiled by Gradle without changes, and tested on the Android 15 emulator (installed
over v0.2.54, data kept), with the process killed before each tap and also with the app
alive in the background:

- notification +a / +b (count updates, gone once the goal is met), Done, Snooze;
- LogWidget added through the Pixel launcher: +, Undo, Done, one-row size, tap opens Today;
- taps made while closed are filed once on the next start, each on its own day;
- midnight rollover; a + on yesterday's reminder counts for the new day; reboot.

**Open reminders follow the count** (`syncReminder`): logging in the app, on the widget or
its Undo updates the one in the shade, silently, and midnight sets it back to zero. Only if
it is still there: one that was swiped away stays away. Checks are left alone, their Done
belongs to the day they were posted.

### Morning, evening, Sunday (replaces one reminder per goal)

His wish: one reminder in the morning and one in the evening, each with ALL goals in it, and a
Sunday summary. This overrides the "Notifications" section below where they differ.

- **Settings, Reminders**: three times (07:30, 20:30, Sunday 19:00), each can be off.
  `remindAt` on a goal is no longer read. A planned run is mentioned in the morning one, the
  separate notification for it is gone.
- **Own layout** (`notif_goals.xml`, one `notif_goal_row.xml` per goal): Android allows three
  buttons on a normal notification, so + / Timer / Done are real views. Open goals first. Six rows
  fit; with more, five and "N more in the app". Collapsed it is one line of text.
- One notification (id 997), updated silently, gone when all goals are met, cancelled at midnight.
  It is not posted when nothing is open. Snooze is for the whole list.
- **During a goal timer** nothing is posted: it comes one minute after the gong.
- **Sunday summary** (`postWeek`): the app's sums as of its last start (`config.week`) plus the taps
  since. Runs are as of the last Garmin sync.

### Backup and restore

He lost all his numbers in another app after an update. This must not happen here.

- `lib/backup.ts`: weekly, before each in-app update, and after a new version first starts. His own
  data only, read back after writing, into **Documents/Laufwerk**, which survives an uninstall.
  Keeps 12, plus any older one that is bigger than the newest. Fails loudly (banner on Today).
- After a reinstall Android does not let the app see or overwrite its old files. Restore therefore
  goes through the file picker, and a second backup on the same day gets a time in its name.
- `lib/db/restore.ts`: merges, never overwrites anything newer. Days merge by tap id
  (`mergeLogs`, also what the tablet needs). One transaction. Reads the old big exports too.
- The old "export everything" is gone: it was mostly Garmin data, which syncs again.
- Not covered: losing the phone. "Send a copy" (Drive) is by hand.

### Two kinds of goals, and the goal timer

His split: goals filled bit by bit through the day (reps), and small ones done in one go.

- **+ widget**: only goals with + buttons. Checks and minutes are left out (empty `steps` in
  the config). It says "All reps done today", since other goals may still be open.
- **Minutes (`isTimed`) have a timer**: Start on the card, "Start the timer" in the sheet,
  Timer / Done / Snooze in the reminder (`laufwerk.open = timer:<id>`). Any goal in minutes
  gets it, not only meditation. The sheet still has + buttons for time without the timer.
- **Screen** (`ui/daily/GoalTimer.tsx`, `store/goalTimerStore.ts`): length (last one used), clock,
  end early with the whole minutes counted or not. Closed while running it leaves a strip above
  the tab bar. The session is kept in localStorage.
- **The end is native** (`GoalTimer.java`): one `setAlarmClock` alarm plays `public/gong.wav` from
  the APK assets at the **alarm** volume and logs the minutes, app or no app. Web and native log
  the same uid, so it counts once. Alarm symbol in the status bar while it runs.
- The gong plays inside the broadcast, which Android ends after 10 s: keep the file under 4 s
  (`GONG_LIMIT_MS`). He wants it short, one "boing" (1.8 s since v0.2.57).
- While it runs, a silent notification counts down (id 996, Android's own chronometer).
- **Found on his phone**: the strip stayed at 0:00 after the end. `setTimeout` can wake a few ms
  before `Date.now()` reaches the deadline; `useDeadlineAlarm` now goes again instead of giving up.
  To reproduce: set the clock back while it runs.
  It is synthesised by `scripts/make-gong.mjs`.

Tested on the emulator: screen locked (gong 0.1 s after the end), app killed with the screen
off, from the reminder with the app dead, end early, Done. Deep sleep could not be forced there,
Android refuses it with an alarm clock pending.

Also tested there: both reminders with the app dead, six goals in dark mode, the Sunday sums, and
uninstall, reinstall, restore from the file (all goals, days and taps back).

**Not seen or heard on a phone yet**: loudness of the gong, Do Not Disturb, battery saving, and how
his phone draws the reminder rows.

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
