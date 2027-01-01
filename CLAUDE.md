# Laufwerk

Personal Android app for one user (Fabian): Garmin running data, calisthenics workouts,
daily goals. React 19 + TypeScript + Vite + Tailwind, Dexie (IndexedDB), zustand, wrapped
with Capacitor. Native Java for the widgets and reminders. Installed from GitHub releases,
not from the Play Store. He develops on Windows.

## Read first

- `DAILY_PROGRESS.md`: daily goals, + buttons, notifications, widgets, emulator how-to.
- `TRAIN_TAB_PROGRESS.md`: workouts, player design rules, widget geometry, **Hazards** and
  **Conventions** (both apply to the whole app).
- `TABLET_PLAN.md`: the wall tablet that comes next, with what is decided and what is open.

Update the matching file when something is finished, decided or learned the hard way.

## Run and test

| What | How |
|---|---|
| Screens, in the Browser pane | server `app` in `.claude/launch.json`, http://localhost:5199. Example data, never the real Garmin login |
| Type check and lint | `npx tsc -b` and `npx oxlint` |
| Android build | in PowerShell: `$env:JAVA_HOME = "$env:LOCALAPPDATA\Java\jdk-21"`, `npm run build`, `npx cap sync android`, then `.\gradlew.bat assembleDebug` in `android` |
| Emulator | AVD `laufwerk35`, see "Testing on the emulator again" in DAILY_PROGRESS.md |
| His phone, by USB | `.\ship.ps1` builds and installs, without a release |
| Wall tablet page | live: https://laufwerk-wall.web.app. Local test with a fake database: TABLET_PLAN.md |

- Check screens at 360x800. Keep port 5199: the browser's test data belongs to that address.
- `npm run dev` (without mock) uses the real Garmin login from this PC and rotates its
  tokens. Only when he asks for it.
- Notifications, alarms and widgets do not exist in the browser. Java or manifest changes
  need an Android build, and a look at the emulator or the phone, before they count as tested.

## Ask first

- **Commit, push, `release.ps1`**: only when he says so. `release.ps1` commits everything
  in the folder, pushes, and publishes an update to his phone.
- **Firebase deploy** (tablet page, access rules): only when he says so. Entries in the real database
  cannot be taken back.
- **His phone's data is the only copy** of workouts and daily goals. Before installing a build
  that changes the database or storage, have him press "Back up now" and "Send a copy" (Settings, Backup). Never
  uninstall the app or clear its data on the phone.
- **This repo is public, and so is every APK.** No keys, tokens, keystores, health data or personal
  details in either. Everything under `public/` ends up in the APK: his real test data lives in
  `fixtures/` (ignored by git, served in mock mode only). `scripts/check-apk.ps1` stops a release that
  has an unexpected file in it; a new file in `public/` must be added there on purpose.
  Releases are signed with this PC's Android debug key; if that is lost, the installed app
  can no longer be updated.

## Working with him

Plain, short answers, no filler. Say what is verified, what is assumed and what is untested.
Disagree when he is wrong, and give one recommendation instead of a list of options. In the
app's own text: no em dashes, short words.
