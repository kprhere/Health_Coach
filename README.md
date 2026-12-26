# Body Recomp OS

A personal body-recomposition operating system. Mobile-first for iPhone Safari (Add to Home Screen), fully responsive up to laptop and desktop. Plans, logs, coaches and tracks a fat-loss + lean-muscle phase built around a 4-day Upper / Lower split, swimming, badminton and one mobility class.

Single user, local-first, no login. Data lives on the device in localStorage, with optional end-to-end encrypted Cloudflare KV sync. Export a JSON backup any time. Changing program dates never deletes logs.

The installable PWA caches its app shell and visited assets for offline use. On supported browsers, the Train tab can also hold a screen wake lock so the phone does not sleep between sets. The preference is available in Train and More; browsers that do not support the API fall back safely.

Stats includes a 12-week activity heatmap, 30-day training consistency, per-exercise estimated one-rep-max and top-weight trends, recent personal records, volume, muscle balance, block completion and body-composition progress. These are calculated from existing workout logs.

Train also supports persistent per-exercise setup notes, a barbell plate calculator, and seconds-based logging for timed holds such as planks. Stats shows seven-day muscle coverage so neglected groups are visible before the next week begins.

Restart-load suggestions are feature-flagged off by default. Enable them under More → Program dates to show old-weight and restart-percentage controls in Train; disabling the flag hides the controls without deleting saved baselines.

## Run and build

```
npm install
npm run dev      # local dev server
npm run build    # production build to dist/
npm run preview  # serve the built dist/
```

## Deploy to Vercel

The repo includes vercel.json with an SPA rewrite. Import the project in Vercel (framework preset: Vite) or run vercel. Build command npm run build, output dist. After deploy, open the URL in iPhone Safari, Share, Add to Home Screen. base: './' keeps asset paths relative so it also works on Netlify, GitHub Pages, StackBlitz and CodeSandbox and from the home screen.

## Why this split

4-day Upper / Lower hybrid. After a 40-day layoff and in a fat-loss deficit, recovery is the limiter, so a 6-day PPL is too much volume too soon. Upper / Lower hits every muscle about twice a week at a volume you can recover from, which is what holds muscle while losing fat. Conditioning is scheduled rather than assumed: five zone 2 walks a week (20 min after the Monday and Friday lifts, 35 min Wednesday, 25 min Saturday, 15 min Sunday) plus the Tuesday and Thursday swims. An earlier version counted on optional morning badminton to cover conditioning; it never happened, real expenditure came in about 294 kcal/day under what the Evolt scan assumed, and the plan quietly stopped working. Badminton is now a bonus that replaces that day's walk when it happens, and nothing depends on it. Thursday is an arms, shoulders and abs session (see below). Saturday is the BodyBalance mobility slot with a full lifting fallback. This is a restart phase: lower load, better form, RPE control, no failure, roughly 70% of old working weight to start. It is not a beginner rehab plan. Every lifting day has 7-9 blocks, and both upper days include direct biceps and direct triceps as their own sets plus an arm finisher.

## Whole-body definition (state v5)

The goal is visible muscle across the whole body at about 10% body fat, measured from the 09-25-2026 Evolt scan: 144 lb lean mass, so a goal weight near 160 lb and about 32 lb of fat to lose. Milestones at 15, 12, 10 and 9% show what typically becomes visible at each weight. Fat cannot be spot-reduced; thighs and lower belly usually lean out last.

- **No Thursday fast.** Thursday is a fed vegetarian training day: close-grip bench, curls, overhead extensions, a pushdown dropset, hammer plus reverse curls for forearms and the biceps veins, lateral and rear delts, and loaded abs. The evening swim stays.
- **Weekly calories unchanged.** Thursday uses the existing `trainingVeg` day type. Training and rest multipliers moved from 1.09 and 0.955 to 1.06 and 0.93 so the template week still sums to the same total; a test locks this. Protein is the full target every day, Thursday included.
- **Legs.** The scan flagged upper and lower body as unbalanced and the left leg slightly behind, so both leg days add hip adduction (inner thigh), Bulgarian split squats start on the left, and Sunday leg extensions hold a 1-second squeeze.
- **Abs** are loaded and progressed Tuesday, Thursday and Sunday; Wednesday stays core stability.
- **Steps** target is 12,000 (Settings → Steps). The step habit and Home ring follow the setting.
- **Home → Whole-body definition** shows the milestone ladder and the real fat pace between the last two scans (on pace, slower than plan, or off pace).
- **Body → Where it sits** shows Evolt segmental fat for each arm, the torso and each leg against the normal range. The scan form has optional segment fields.
- **Upgrade.** Migration v5 replaces the saved program with this template (single-user app), resets the goal and baseline fields to the 09-25 scan, raises a 10,000 step target to 12,000, and adds the 09-25 scan or fills its segment fields if it was entered by hand. Logs, scans, overrides and custom equipment are untouched. Export a JSON backup before upgrading if you have customised the program.

## Restart load

Each single-exercise card has a restart panel: enter your old working weight, set a restart percentage (default 70%), and it shows the suggested restart weight (old x %). Tap Use to drop it into the first working set. No old weight yet shows "Set baseline today". Edit the percentage per exercise; change the default in More.

## Program dates

More has a Program dates panel. Set the program start date, restart-phase start date and next scan date. Week and day recalculate from those. Buttons: Reset to Week 1 Day 1 (today), Keep logs and restart the calendar from a chosen date, and Recalculate. None of these touch your logs; only Reset all data does.

## Workout blocks

Workouts are built from first-class blocks, not flat lists: single, dropset, superset, circuit, finisher. Round-based blocks log weight, reps, RPE, auto-RIR, rest, pain, form and notes per exercise per round, with one-tap Complete Round, Copy Previous Round, Add Round, per-exercise Skip (with reason) and Replace, and a rest timer after each round. A superset or circuit only reads complete once every exercise in every planned round is done. Warm-up sets are tagged and excluded from history, volume and PRs. Exercise history and volume aggregate across single sets and supersets, so a Face Pull inside a superset updates the same Face Pull history as a straight set.

Train → Swap day exchanges the selected date's workout with another date while leaving meals, fasting, activities, Apple Health data and completed logs on their original dates. Swaps are included in JSON backup and encrypted cloud sync. A date cannot be swapped after either workout has logged data, and a hard lifting session cannot be moved onto a fasting day. The weekly planner marks both dates as swapped and the Train tab can undo an untouched swap.

## Data

Seeded from five real Evolt 360 scans; the latest (09-25-2026) includes the segmental breakdown. Add, edit, delete and compare scans in Body. Apple Watch numbers can be entered manually or imported through the privacy-safe Apple Shortcut link under More → Apple Health sync. The Shortcut sends one numeric value per metric in a URL fragment, which the app consumes once and removes. A CSV import stub is in place for later column mapping.

## Automatic steps and calories

More → Apple Health automatically collects encrypted daily totals your iPhone saved to your sync worker once Cloud sync is set up (enabled by default per device; toggle off anytime). The sender is either the native app in [`ios/`](ios/README.md) (v2 PBKDF2+HKDF encrypted with per-day AAD, more values) or an Apple Shortcut (no install, not encrypted, disabled by default unless you opt in under **Set up Apple Shortcuts instead**). Each saves one record per day with the worker's `PUT /sync/:id`; the app collects the last 7 days on launch, resume, reconnect, and every 15 minutes while visible (`src/healthPull.js`). With the hardened worker (`cloudflare/`), daily health records auto-expire in Cloudflare KV after 14 days and can be cleared anytime via **Delete cloud records** (`DELETE /sync/:id`). Shortcut totals are **not** end-to-end encrypted, because Shortcuts cannot encrypt. They do not change calorie targets.

## Apple Health Shortcut

The in-app guide uses today’s summed steps, total asleep duration from the previous 18 hours, the latest resting heart rate from the previous 24 hours and average HRV from the previous 18 hours. Sleep Score is optional because Shortcuts availability varies. Run the automation after waking, when overnight Health data is complete. Recovery uses sleep, resting heart rate and logged pain; HRV and Sleep Score remain tracking fields until a personal baseline is available.

## Custom equipment and nutrition logging

Fuel includes separate 3- and 4-egg-white portions in Quick add. Planned non-vegetarian lunch and dinner use a macro-balanced protein trade: 105 g chicken + 4 whites (or about 115 g chicken + 3 whites) in place of 150 g chicken, rather than stacking eggs on top. More → Custom equipment & exercises stores user-owned machine details, default sets and rep targets in normal app state, so JSON backup and encrypted cloud sync preserve them across devices and future releases. Compatible machines appear as recommended replacements for matching plan slots instead of silently adding weekly volume. The built-in Upper Body B plan uses a 3-set Chest-Assisted Dip machine slot in place of the pec fly; the pec fly remains available in the library. Exercise replacement reassigns history and coaching metadata but intentionally keeps existing set rows and weights to avoid overwriting a workout in progress.

Planner and Fuel provide a per-date food-plan switch: Scheduled, Vegetarian, or No-moon day. Chicago Panchang no-moon dates are recognized automatically, a popup appears seven days before the next observance, and the no-moon fast always ends at 1 PM. Every vegetarian plan excludes chicken, fish, whole eggs and egg whites. The no-moon plan is fully vegetarian after the fast. Thursday is vegetarian but not fasted. Overrides update meal choices, targets, totals and day labels for that date while preserving the scheduled workout and all existing logs. Overrides are included in JSON backup and encrypted cloud sync.

Fuel → Daily drinks tracks unsweetened green tea at 10 AM and 3 PM without changing meal indices or calories. It also offers 250 ml unsweetened coconut water as a sport-day hydration choice; its estimated 45 kcal, 10.5 g carbohydrate and 0.25 L fluid are included in daily totals. Coconut water is not part of the fasting window.

## Exercise how-to guides

Every exercise, warm-up and cardio entry has a **How to** button in Train, Planner and the day views with setup, steps, the coaching cue and the common mistake. The text lives in `src/howTo.js`, is part of the app bundle and works offline. `tests/how-to.test.mjs` fails if an exercise is added without a guide.

Over 100 exercises also include an embedded interactive 3D demonstration powered by [TalktoFit 3D Exercises](https://github.com/cihataykas/talktofit-3d-exercises) (`v2.0.0`, MIT License, Mustafa Cihat Aykaş), with 3D gym equipment meshes by [gym3d](https://github.com/devteamdrew/gym3d) (MIT License, devteamdrew). Drag to rotate, slow playback down (`0.25×`–`2×`), switch between male and female body models, isolate working muscles, and compare common mistakes against correct form. Three.js is lazy-loaded only when a **How to** sheet opens, and binary motion clips are streamed from GitHub Pages (with jsDelivr fallback) and cached in Cache Storage (`recomp-os-3d-v1`) so previously viewed exercises replay offline.

Where the same movement on the same equipment exists in the [MoveKit exercise database](https://github.com/movekit-dev/exercise-database), the guide also links to its demo page, which needs internet. MoveKit's free license covers its data, not its videos, posters or coaching text, so do not embed or copy those without a paid pack.

Exercise data by [MoveKit](https://movekit.com), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Dependencies, warnings and security

Handled, not suppressed:

- Recharts upgraded to v3 (v2 was deprecated). Chart components were verified against the v3 API and build cleanly.
- Vite upgraded to v6 and @vitejs/plugin-react to 4.3.x. This clears the esbuild dev-server advisory that affected Vite 5.
- npm audit reports 0 vulnerabilities (info/low/moderate/high/critical all 0). npm audit fix --force was not needed and was not used.
- Bundle size: the app code is ~115 kB. Recharts is a large but audited charting library, so vite.config.js splits it (and lucide icons) into their own long-term-cached vendor chunks via manualChunks, and sets chunkSizeWarningLimit to 700 for that one known vendor chunk. This is a documented decision, not a hidden warning.
- Install scripts (esbuild, fsevents) are standard postinstall steps for the build toolchain. If your npm version blocks build scripts, run npm install and approve them (npm approve-builds on npm 11+); they are only needed at build time, not at runtime in the deployed app.

## Source layout

```
src/
  data.js           program blocks, exercise library (incl. EOS machines), nutrition, seed scans
  helpers.js        dates from settings, sessions, history, restart load, scoring, analytics
  components.jsx    nav, rings, charts, sheet, rest timer, atoms
  howTo.js          offline how-to steps per exercise + MoveKit links
  ExerciseGuide.jsx How to button and sheet
  loggers.jsx       single / dropset / superset / circuit / finisher loggers
  BodyRecompOS.jsx  state + the eight tabs
  App.jsx           app wrapper
  main.jsx          entry
  styles.css        dark theme + responsive layout (mobile bottom nav, desktop sidebar)
tests/              Apple Health, scoring, weekly-plan and encrypted-sync regression tests
index.html, vite.config.js, vercel.json, public/manifest.json
```
