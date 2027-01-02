# Wall tablet: plan and decisions

State on 2027-01-02. An old Samsung tablet in a printed frame on the wall, in the room that is
both office and home gym. It shows the daily goals and the year, takes + taps, and runs
workouts. **Built and online since 2027-01-01**: https://laufwerk-wall.web.app, connected to the
phone app through Firebase. He runs it on the tablet and says it works.

## What exists now

| Part | Where |
|---|---|
| Tablet page | `tablet/index.html`, `wall.js` (one canvas), `store.ts` (data, offline queue) |
| Shared by both sides | `src/lib/wall/shared.ts` (data shape), `client.ts` (connection) |
| Phone side | `src/lib/wall/sync.ts`, Settings card "Wall tablet"; loaded only when connected |
| Access rules | `firebase/database.rules.json`: two user ids, taps and sessions add-only |
| Put page and rules online | `npx vite build -c tablet/vite.config.ts`, then `npx firebase-tools deploy --only database,hosting` (asks for his yes first) |

- **Union by uid, both ways**: each side copies what the other lacks. Nothing is ever changed or
  deleted in the database, so it is also a second backup: an empty phone that connects gets its
  goals and the year's days back.
- The tablet keeps a local copy and an outbox: taps count at once, survive a restart offline, and
  sending one twice is refused by the rules and counts once.
- **Workouts** come from the phone's plans. Reps start at last time's number and are corrected in
  the rest; they go to the goal of the same name as taps, and the finished session goes to the phone's
  history (`wall/sessions`), which does not count the reps again. A restart goes on mid-workout.
  There is no handing over of a running session between the two.
- **Names are written out** beside the year totals ("Push-ups", "Kilometres run", "Minutes
  meditated"), under the heading "2027 so far": he changed his mind about hiding them, it is at home.
  Totals: reps goals, km, minutes; once-a-day goals have a ring only.
- **The + panel** (tap the date or the rings): counted goals first, as in the totals, then once-a-day
  goals, then a workout card that names the next day. Goals in minutes are not in it (decided
  2027-01-02): he logs meditation with the phone's timer. They keep their ring, calendar dot and total.
- The picture wanders a few pixels and dims from 23 to 6; the screen is kept on by the page itself;
  the page looks for a new version of itself every half hour.

### Testing it locally

`npx firebase-tools@15 emulators:start --only auth,database --project demo-laufwerk` (version 16 wants
Java 25, this PC has 21), the phone with `vite --mode mock` on a spare port, the tablet with
`npx vite -c tablet/vite.config.ts --port 5197`. In both pages `localStorage["wall-emulator"] = "1"`
before signing in. Never test against the real project: its entries cannot be deleted from here.

## Order of work

1. Done: + buttons, sync, tablet page with daily goals and workouts.
2. Look at it on the real tablet: Chrome 106, sound, touch sizes, upright, how it behaves for days.

## Decided by him

- The screen shows daily goals, a month calendar and year totals, dark, "colourful circles".
- Logging matters more than hitting the goal; the goal is reached by logging.
- Layout **Grid**. Year strip: weekly **Skyline** or **Terrain**. Colours: **Sunset** and
  **Aurora**. Both of each stay for now, switchable by touch.
- The number of goals changes over time: starts at 2 or 3, later 4 to 6.
- **Year totals (decided 2027-01-01)**: push-ups, pull-ups, km run, minutes meditated. Handstand
  practice is a goal in the app and has a ring, but no total.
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

- Is the 5 s lead-in long enough, are the beeps loud enough, is it readable from the training spot?
- Where does it hang, and wide or upright?

The frame (3D print) and further design work stay in the Claude chat, not in this repo.
