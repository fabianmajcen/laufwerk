# Wall tablet: plan and decisions

State on 2027-01-01. An old Samsung tablet in a printed frame on the wall, in the room that is
both office and home gym. It shows the daily goals and the year, takes + taps, and runs
workouts. So far there is a **design prototype with made-up numbers**
(`tablet/wall-screen.html`); nothing is connected to the app yet.

## Order of work

1. **Finish the + buttons** (DAILY_PROGRESS.md, section 2027-01-01): compile, emulator, phone,
   then commit and release when he says so. The tablet builds on them.
2. **Sync, phone side**: Firebase project, sending entries, a Settings card with on/off and state.
3. **Tablet page, daily goals**: real data in the prototype's design, + buttons, offline queue.
4. **Tablet page, workouts**: start, run and finish a session from the wall.

## Decided by him

- The screen shows daily goals, a month calendar and year totals, dark, "colourful circles".
- **No goal names for visitors**: with nobody touching it, the screen should not spell out the
  specific goals. The prototype still shows names beside the year totals. Settle this with him
  before step 3.
- Logging matters more than hitting the goal; the goal is reached by logging.
- Layout **Grid**. Year strip: weekly **Skyline** or **Terrain**. Colours: **Sunset** and
  **Aurora**. Both of each stay for now, switchable by touch.
- The number of goals changes over time: starts at 2 or 3, later 4 to 6.
- Totals he named: push-ups, pull-ups, km run, minutes meditated, minutes stretched. The final
  list is open.
- + buttons on the tablet, and workouts from the tablet.
- The place on the wall is open, so both wide and upright must work. He is trying upright.

## Proposed by Claude, he has not objected

- **Firebase** as the meeting point of phone and tablet, on the free plan. The tablet passed a
  connection test to a Firebase page; a Cloudflare page failed with a certificate error.
- The tablet opens a **web page** in Chrome, fullscreen, instead of an installed app.
- Upright is the better fit for the room: about the size of an A4 sheet, cable straight down.

## The tablet

Samsung SM-T800, Android 6.0.1, **Chrome 106**, 1280x800 at pixel ratio 2, AMOLED.

- Chrome there gets no more updates: build for 106 and test for it. Little CPU, so one canvas,
  redrawn only when something changes, plus a plain timer during workouts.
- AMOLED burn-in: black background, shift the picture by a few pixels now and then, dim at night.
- Certificates: old Android versions depend on a cross-signed Google root. As far as we found,
  that one expires on 2028-01-28. Check again before relying on it past 2027.
- Fullscreen needs a tap first, and sound does too.

## Sync design (proposal)

- **Share entries, not totals.** `ChallengeLogRow.parts` exists for this: every tap has a unique
  id and the parts of a day sum to its amount. Merging two devices means taking the union by id.
  An undo is a negative part. Nothing is overwritten or counted twice.
- `mergeLogs` (lib/derive/daily.ts) does this merge, also for days from before the + buttons, and
  clamps at zero. Gaps to close first: `src` needs a `"tablet"` value (`"timer"` exists); the daily
  target has to travel with the day.
- **Phone stays the main copy** in Dexie. Firebase carries what both need: goals, entries, year
  totals, weekly values for the strip, workout plans, the live session. No raw Garmin data: km
  run goes up as a finished number.
- **Offline**: the tablet keeps its taps in a local queue and shows them at once. The phone picks
  them up on open and on resume. The app has no background sync, so the phone's own widget can
  lag behind the wall until the app is opened. Tell him that plainly.
- **Access**: sign-in plus database rules that let only his devices read and write. The tablet
  gets its own login that can be revoked and is limited to what it needs. A Firebase web config
  is not a secret, so the rules carry all the protection: test that a stranger is refused.
- Service account keys never go into the repo, the app or the page. Creating the Firebase
  project and accepting its terms is his step.

## Workouts on the wall

- The phone's session already stores points in time (`restEndsAt`, `holdStartedAt`) and a cursor
  instead of running counters, so two devices can show the same clock. Correct for clock
  differences between them.
- One device controls at a time; the other shows the session and can take over. Needs a decision
  on what happens when both tap.
- The prototype runs the real Day A, B and C: hold timer with a 5 s lead-in, beeps at the lower
  and upper target and at the end of a rest, +30 s, skip and undo behind "More", end with
  count / discard / keep going.
- **Keep the player rules** in TRAIN_TAB_PROGRESS.md: the main button is never replaced, skip and
  undo stay behind "...", logging a set un-skips.
- Pull-ups done in a workout count towards the daily goal (done on the phone: `session.reps`). The wall
  needs the same counter.

## The prototype

`tablet/wall-screen.html`: one file, plain ES5, one canvas, no dependencies. Switches between
wide (1280x800) and upright (800x1280) by itself. The last part of the link sets the start
state, for example `#1-4-o-0`: 0 Sunset / 1 Aurora, goals 2 to 6 or `m` (added during the
year), month f / m / o, 0 Skyline / 1 Terrain. Touch: date and rings open the + buttons, the year
strip and the calendar switch style and colours. Numbers are generated and nothing is saved.

Tested in desktop Chrome in both directions, including all three workout days. The older, wide
version ran on the tablet itself; the upright one and the workout mode have not been confirmed there.

## Open questions for him

- Which 2 or 3 goals to start with, and which year totals?
- Is the 5 s lead-in long enough, are the beeps loud enough, is it readable from the training spot?
- Where does it hang, and wide or upright?

The frame (3D print) and further design work stay in the Claude chat, not in this repo.
