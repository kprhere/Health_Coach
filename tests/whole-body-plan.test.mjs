// ============================================================
// whole-body-plan.test.mjs - the v5 rebuild: no Thursday fast,
// a fed arms and abs Thursday, a whole-body definition goal and
// segmental scan data, without raising weekly calories.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import { PROGRAM, HABITS, SEED_SCANS, PROFILE_DEFAULT, SETTINGS_DEFAULT } from '../src/data.js';
import {
  defaultState, migrateState, resolveWorkout, resolveNutrition, nutritionDayType, fastEndTime,
  habitApplicability, definitionGoal, segmentSummary, muscleGroupOf, STATE_VERSION, clone, exerciseLibrary,
} from '../src/helpers.js';
import { DAY_CAL_MULT, personalTargets } from '../src/nutritionEngine.js';

const THURSDAY = '2026-11-12';

test('Thursday is a fed hinge + glutes leg day, vegetarian only when switched on; arms live in the optional Sunday extra', () => {
  const state = defaultState();
  const plan = resolveWorkout(THURSDAY, state);
  assert.equal(plan.title, 'Lower B: Hinge + Glutes');
  assert.equal(nutritionDayType(THURSDAY, state), 'training');
  assert.equal(habitApplicability(THURSDAY, state).thu_veg, false);
  const vegState = { ...state, settings: { ...state.settings, thursdayVeg: true } };
  assert.equal(nutritionDayType(THURSDAY, vegState), 'trainingVeg');
  assert.equal(habitApplicability(THURSDAY, vegState).thu_veg, true);
  // An older stored program still marked 'trainingVeg' follows the setting.
  const oldProgram = clone(state.program);
  oldProgram.days[4].dayType = 'trainingVeg';
  assert.equal(nutritionDayType(THURSDAY, { ...state, program: oldProgram }), 'training');
  assert.equal(fastEndTime(THURSDAY, state), null);
  assert.ok(resolveNutrition(THURSDAY, state).meals.every((meal) => !meal.fasting));
  const sunday = PROGRAM.days[0].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  for (const required of ['Close Grip Bench', 'Overhead Tricep Extension', 'Dual Pulley Bayesian Curl', 'Hammer Curl', 'Reverse Curl', 'Weighted Decline Crunch']) {
    assert.ok(sunday.includes(required), `${required} should be in the Sunday arms extra`);
  }
});

test('no habit or rule still asks for a Thursday fast', () => {
  assert.ok(HABITS.every(({ key }) => key !== 'thu_fast'));
  assert.equal('thu_fast' in habitApplicability(THURSDAY, defaultState()), false);
  assert.ok(Object.values(PROGRAM.days).every(({ dayType }) => dayType !== 'fastThu'));
});

test('Thursday protein is the full daily target, not the old 80% fast-day cut', () => {
  const state = defaultState();
  assert.equal(personalTargets('trainingVeg', state).protein, personalTargets('training', state).protein);
  assert.equal(personalTargets('trainingVeg', state).protein, personalTargets('rest', state).protein);
});

test('removing the fast does not raise weekly calories', () => {
  // The old template week: four 1.09 training days, the 0.955 Wednesday rest,
  // the 0.91 Thursday fast and the 0.977 vegetarian Saturday.
  const oldWeek = [1.09, 1.09, 1.09, 1.09, 0.955, 0.91, 0.977].reduce((a, b) => a + b, 0);
  // Since 2026-11-19 Sunday is an optional extra eaten at rest-day calories,
  // so the week is one training day (1.09) lighter by a rest day (0.955).
  const expected = oldWeek - DAY_CAL_MULT.training + DAY_CAL_MULT.rest;
  const newWeek = Object.values(PROGRAM.days).reduce((sum, day) => sum + DAY_CAL_MULT[day.dayType], 0);
  assert.ok(Math.abs(newWeek - expected) <= 0.01, `weekly multiplier ${newWeek}, expected ${expected}`);
  assert.ok(newWeek <= oldWeek);
});

test('single-leg work starts on the left; Tuesday trains side glutes, Thursday inner thigh', () => {
  const names = (dow) => PROGRAM.days[dow].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  assert.ok(names(2).includes('Hip Abduction'), 'Tuesday should include Hip Abduction');
  assert.ok(names(4).includes('Hip Adduction'), 'Thursday should include Hip Adduction');
  assert.equal(muscleGroupOf('Hip Abduction', defaultState()), 'Glutes');
  const bss = PROGRAM.days[2].blocks.find((b) => b.name === 'Bulgarian Split Squat');
  assert.match(bss.exercises[0].note, /left/i);
  assert.equal(muscleGroupOf('Hip Adduction', defaultState()), 'Quads');
  assert.equal(muscleGroupOf('Reverse Curl', defaultState()), 'Biceps');
});

test('weekdays carry the whole plan: legs split Tue squat / Thu hinge, weekends optional', () => {
  const day = (dow) => PROGRAM.days[dow];
  const names = (dow) => day(dow).blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  const legDays = [1, 2, 3, 4, 5].filter((dow) => /lower/i.test(day(dow).title));
  assert.deepEqual(legDays, [2, 4], 'two leg days Monday to Friday');
  // Each leg day opens with its own heavy main lift, done fresh.
  assert.equal(day(2).blocks[0].name, 'Back Squat');
  assert.equal(day(4).blocks[0].name, 'Romanian Deadlift');
  for (const lift of ['Back Squat', 'Hammer Strength Leg Press', 'Bulgarian Split Squat', 'Leg Extension', 'Standing Calf Raise']) assert.ok(names(2).includes(lift), `${lift} on Tuesday`);
  for (const lift of ['Romanian Deadlift', 'Hammer Strength Glute Drive', 'Seated Leg Curl', 'Seated Calf Raise']) assert.ok(names(4).includes(lift), `${lift} on Thursday`);
  // Neither leg day is the old 80-minute marathon: at most 7 blocks each.
  assert.ok(day(2).blocks.length <= 7 && day(4).blocks.length <= 7);
  // Side delts still three days a week (Mon, Thu, Fri).
  const lateralDays = [1, 2, 3, 4, 5].filter((dow) => names(dow).includes('Arsenal Standing Lateral Raise'));
  assert.ok(lateralDays.length >= 3, `lateral raises on ${lateralDays}`);
  assert.equal(day(4).dayType, 'training', 'Thursday is a normal training day unless Vegetarian Thursday is on');
  assert.equal(SETTINGS_DEFAULT.thursdayVeg, false);
  for (const dow of [1, 2, 3, 4, 5]) assert.ok(!day(dow).optional, `day ${dow} is required`);
  for (const dow of [6, 0]) assert.equal(day(dow).optional, true, `day ${dow} is optional`);
  assert.match(day(0).title, /Arms/);
  assert.equal(day(0).dayType, 'rest', 'Sunday eats at rest-day calories');
  assert.equal(habitApplicability('2026-11-22', defaultState()).workout_done, false);
  assert.equal(habitApplicability('2026-11-23', defaultState()).workout_done, true);
});

test('v10 upgrade replaces Tuesday, Thursday and Sunday only, keeps other days and every log', () => {
  const v9 = migrateState({ version: 4 });
  v9.version = 9;
  v9.program.days[1].blocks[0].exercises[0].name = 'Barbell Bench Press';
  v9.program.days[4] = { ...v9.program.days[4], key: 'armsAbs', title: 'Arms + Shoulders + Abs' };
  v9.workoutSessions = { '2026-11-19': { entries: { cgb: { name: 'Close Grip Bench' } } } };
  const after = migrateState(v9);
  assert.equal(after.version, STATE_VERSION);
  assert.equal(after.program.days[1].blocks[0].exercises[0].name, 'Barbell Bench Press', 'Monday swap kept');
  for (const dow of [2, 4, 0]) assert.deepEqual(after.program.days[dow], PROGRAM.days[dow]);
  assert.deepEqual(after.workoutSessions, v9.workoutSessions);
});

test('v9 upgrade rebuilds Tuesday and Sunday only, keeps other days and every log', () => {
  const v8 = migrateState({ version: 4 });
  v8.version = 8;
  v8.program.days[1].blocks[0].exercises[0].name = 'Barbell Bench Press';
  delete v8.program.days[6].optional;
  v8.workoutSessions = { '2026-11-15': { entries: { hack: { name: 'Hack Squat' } } } };
  const after = migrateState(v8);
  assert.equal(after.version, STATE_VERSION);
  assert.equal(after.program.days[1].blocks[0].exercises[0].name, 'Barbell Bench Press', 'Monday swap kept');
  assert.deepEqual(after.program.days[2], PROGRAM.days[2]);
  assert.deepEqual(after.program.days[0], PROGRAM.days[0]);
  assert.equal(after.program.days[6].optional, true);
  assert.deepEqual(after.workoutSessions, v8.workoutSessions);
});

const scansThroughAugust = () => SEED_SCANS.filter((sc) => sc.date <= '2026-08-13');
// The goal and segment cases were written against the 09-25-2026 scan, so pin
// the history there; later seed scans are covered by their own tests below.
const throughSeptember = () => ({ ...defaultState(), bodyScans: SEED_SCANS.filter((sc) => sc.date <= '2026-09-25') });
const scanOn = (list, date) => list.filter((sc) => sc.date === date);

test('the v5 upgrade replaces the fast-day program and resets the goal, keeping logs', () => {
  const oldProgram = clone(PROGRAM);
  oldProgram.days[4] = { key: 'fastRest', title: 'Fast + Recovery', focus: 'Rest + Swim', dayType: 'fastThu', intensity: 'Recovery', blocks: [], conditioning: [], mobility: [], sport: [], notes: '' };
  const before = {
    version: 4,
    program: oldProgram,
    profile: { ...PROFILE_DEFAULT, goalBodyFatPct: 15, goalFatLossLb: 22, startFatMassLb: 46.5 },
    settings: { stepsTarget: 10000 },
    bodyScans: scansThroughAugust(),
    workoutSessions: { '2026-09-15': { entries: [] } },
    habitLogs: { '2026-09-17': { thu_fast: true } },
  };
  const after = migrateState(before);
  assert.equal(after.version, STATE_VERSION);
  assert.equal(after.program.days[4].dayType, 'training');
  assert.equal(after.profile.goalBodyFatPct, 10);
  assert.equal(after.profile.startFatMassLb, PROFILE_DEFAULT.startFatMassLb);
  assert.equal(after.settings.stepsTarget, 12000);
  assert.ok(after.workoutSessions['2026-09-15'], 'logged workouts must survive');
  assert.deepEqual(after.habitLogs['2026-09-17'], { thu_fast: true });
  const added = scanOn(after.bodyScans, '2026-09-25');
  assert.equal(added.length, 1);
  assert.equal(added[0].legLFat, 7.3);
});

test('the upgrade fills segments into a hand-entered 09-25 scan instead of duplicating it', () => {
  const manual = { id: 'mine', date: '2026-09-25', weight: 191.6, bodyFatPct: 24.8, fatMass: 47.6, leanMass: 144 };
  const after = migrateState({ version: 4, bodyScans: [...scansThroughAugust(), manual] });
  const matches = scanOn(after.bodyScans, '2026-09-25');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'mine');
  assert.equal(matches[0].trunkFat, 27.95);
});

test('a custom step target survives the upgrade', () => {
  const after = migrateState({ version: 4, settings: { stepsTarget: 15000 } });
  assert.equal(after.settings.stepsTarget, 15000);
});

test('the definition goal is measured from the latest scan and reports the real pace', () => {
  const goal = definitionGoal(throughSeptember());
  assert.equal(goal.scanDate, '2026-09-25');
  assert.equal(goal.lean, 144);
  assert.equal(goal.goalWeight, 160);
  assert.equal(goal.fatToGoal, 31.6);
  assert.deepEqual(goal.milestones.map(({ bf }) => bf), [15, 12, 10, 9]);
  assert.deepEqual(goal.milestones.map(({ weight }) => weight), [169.4, 163.6, 160, 158.2]);
  assert.equal(goal.next.bf, 15);
  // 45.0 lb on 08-13 to 47.6 lb on 09-25 means body fat went up: off pace.
  assert.equal(goal.pace, 'off');
  assert.ok(goal.fatPerWeek > 0);
});

test('the goal reports on pace once body fat falls fast enough', () => {
  const state = throughSeptember();
  state.bodyScans = [
    ...state.bodyScans,
    { id: 'later', date: '2026-10-23', weight: 187.6, bodyFatPct: 23.2, fatMass: 43.6, leanMass: 144 },
  ];
  const goal = definitionGoal(state);
  assert.equal(goal.pace, 'on');
  assert.ok(goal.fatPerWeek < 0);
});

test('segment data shows the torso holds most of it and both legs sit above range', () => {
  const seg = segmentSummary(throughSeptember());
  assert.equal(seg.date, '2026-09-25');
  const byLabel = Object.fromEntries(seg.rows.map((row) => [row.label, row]));
  assert.equal(byLabel.Torso.share, 59);
  assert.equal(byLabel['Left leg'].over, 1.15);
  assert.equal(byLabel['Right leg'].over, 0.86);
  assert.equal(byLabel.Torso.delta, null);
  assert.equal(segmentSummary({ bodyScans: scansThroughAugust() }), null);
});

test('the 11-13-2026 scan is the latest seed and fat mass moved down from 09-25', () => {
  const goal = definitionGoal(defaultState());
  assert.equal(goal.scanDate, '2026-11-13');
  assert.ok(goal.fatPerWeek < 0);
  const seg = segmentSummary(defaultState());
  assert.equal(seg.date, '2026-11-13');
});

test('v6 upgrade adds the 11-13 scan and the posture warm-up without touching logs or swaps', () => {
  const v5 = migrateState({ version: 4 });
  v5.version = 5;
  v5.bodyScans = v5.bodyScans.filter((sc) => sc.date !== '2026-11-13');
  v5.program.days[1].mobility = [];
  v5.program.days[1].blocks[0].exercises[0].name = 'Barbell Bench Press';
  v5.workoutSessions = { '2026-11-09': { entries: { a: 1 } } };
  const after = migrateState(v5);
  assert.equal(after.version, STATE_VERSION);
  assert.equal(after.bodyScans.filter((sc) => sc.date === '2026-11-13').length, 1);
  assert.equal(after.program.days[1].blocks[0].exercises[0].name, 'Barbell Bench Press');
  assert.deepEqual(after.program.days[1].mobility.map((m) => m.name), ['Half-Kneeling Hip Flexor Stretch', 'Dead Bug', 'Glute Bridge']);
  assert.deepEqual(after.workoutSessions, { '2026-11-09': { entries: { a: 1 } } });
  // Rest and class days do not get the lifting warm-up.
  assert.ok(!after.program.days[6].mobility.some((m) => m.name === 'Glute Bridge'));
  // Running the upgrade again never duplicates the warm-up.
  const again = migrateState({ ...after, version: 5 });
  assert.equal(again.program.days[1].mobility.filter((m) => m.name === 'Dead Bug').length, 1);
});

test('protein target is capped at 210 g even when scan lean mass is water-heavy', () => {
  const t = personalTargets('training', defaultState());
  assert.ok(t.protein <= 210);
});

test('catch-up: a missed weekday session is offered later in the week, leg day first', async () => {
  const { missedSessions } = await import('../src/helpers.js');
  const s = defaultState();
  const logged = (date) => ({ entries: { a: { name: 'X', sets: [{ weight: '100', reps: '8', done: true }] } }, completed: true });
  // Week of Mon 2026-11-16. Monday done, Tuesday (legs) and Wednesday missed.
  s.workoutSessions = { '2026-11-16': logged() };
  const thu = missedSessions('2026-11-19', s);
  // Wednesday's Core + Recovery is a rest day: never offered, so a leg day
  // can never be swapped away for it.
  assert.deepEqual(thu.map((m) => m.date), ['2026-11-17']);
  assert.match(thu[0].title, /Lower/);
  // Saturday is optional, so it becomes a catch-up day; nothing optional is ever "missed".
  const sat = missedSessions('2026-11-21', s);
  assert.ok(sat.every((m) => !['2026-11-21', '2026-11-22'].includes(m.date)));
  assert.equal(sat[0].date, '2026-11-17');
  // Monday starts a fresh week; dismissed and swapped days are not offered.
  assert.deepEqual(missedSessions('2026-11-23', s), []);
  s.missedDismissed = { '2026-11-18': true };
  s.workoutSwaps = { '2026-11-19': '2026-11-17', '2026-11-17': '2026-11-19' };
  assert.deepEqual(missedSessions('2026-11-20', s).map((m) => m.date), []);
  // Once today has its own logged workout, no offer.
  const t = defaultState();
  t.workoutSessions = { '2026-11-19': logged() };
  assert.deepEqual(missedSessions('2026-11-19', t), []);
});


test('shoulders: side delts get 11+ fresh sets on 3 weekdays, lats and hamstrings twice a week', () => {
  const sets = (dow, name) => PROGRAM.days[dow].blocks.reduce((n, b) => n + (b.exercises || []).filter((e) => e.name === name).reduce((m, e) => m + (e.sets ?? b.rounds ?? 0), 0), 0);
  const lateral = [1, 2, 3, 4, 5].reduce((n, dow) => n + sets(dow, 'Arsenal Standing Lateral Raise'), 0);
  assert.ok(lateral >= 11, `side delt sets ${lateral}`);
  for (const dow of [1, 5]) {
    const blocks = PROGRAM.days[dow].blocks;
    const press = blocks.findIndex((b) => /Shoulder Press|^Overhead Press$/.test(b.name));
    const lat = blocks.findIndex((b) => b.blockType === 'single' && b.name === 'Arsenal Standing Lateral Raise');
    assert.equal(lat, press + 1, `day ${dow}: lateral raises straight after the press, done fresh`);
  }
  const ohp = PROGRAM.days[5].blocks.find((b) => b.name === 'Overhead Press').exercises[0];
  assert.deepEqual([ohp.sets, ohp.repLow, ohp.repHigh], [4, 6, 8]);
  assert.deepEqual([1, 5].map((dow) => sets(dow, 'Lat Pulldown') > 0), [true, true]);
  // Friday's heavy press comes before dips, so the triceps are fresh for it.
  const friNames = PROGRAM.days[5].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  assert.ok(friNames.indexOf('Overhead Press') < friNames.indexOf('Chest-Assisted Dip'));
  assert.ok(sets(2, 'Lying Leg Curl') > 0 && sets(4, 'Seated Leg Curl') > 0, 'hamstrings Tuesday and Thursday');
});

test('v11 upgrade patches Monday and Friday without losing exercise swaps', () => {
  const v10 = migrateState({ version: 4 });
  v10.version = 10;
  // Simulate the old Mon/Fri shape with a user swap on Monday's bench.
  const oldMon = v10.program.days[1].blocks.filter((b) => !(b.blockType === 'single' && b.name === 'Arsenal Standing Lateral Raise'));
  oldMon[0] = { ...oldMon[0], exercises: [{ ...oldMon[0].exercises[0], name: 'Barbell Bench Press' }] };
  const fp = oldMon.findIndex((b) => b.name === 'Face Pull');
  oldMon[fp] = { blockType: 'superset', name: 'Lateral Raise + Face Pull', rounds: 3, exercises: [{ name: 'Arsenal Standing Lateral Raise' }, { name: 'Face Pull' }] };
  v10.program.days[1].blocks = oldMon;
  const oldFri = v10.program.days[5].blocks.filter((b) => !(b.blockType === 'single' && b.name === 'Arsenal Standing Lateral Raise'));
  const ohpB = oldFri.find((b) => b.name === 'Overhead Press');
  ohpB.exercises[0] = { ...ohpB.exercises[0], sets: 3, repLow: 8, repHigh: 10 };
  oldFri[oldFri.findIndex((b) => b.name === 'Rear Delt Fly')] = { blockType: 'superset', name: 'Lateral + Rear Delt', rounds: 3, exercises: [{ name: 'Arsenal Standing Lateral Raise' }, { name: 'Rear Delt Fly' }] };
  oldFri[oldFri.length - 1] = { blockType: 'finisher', name: 'Arm + Shoulder Finisher', rounds: 2, exercises: [{ name: 'Hammer Curl' }, { name: 'Rope Pushdown' }] };
  v10.program.days[5].blocks = oldFri;
  v10.workoutSessions = { '2026-11-17': { entries: { a: { name: 'X' } } } };

  const after = migrateState(v10);
  assert.equal(after.version, STATE_VERSION);
  const mon = after.program.days[1].blocks.map((b) => b.name);
  const fri = after.program.days[5].blocks.map((b) => b.name);
  assert.equal(after.program.days[1].blocks[0].exercises[0].name, 'Barbell Bench Press', 'Monday swap kept');
  assert.equal(mon.indexOf('Arsenal Standing Lateral Raise'), mon.indexOf('Hammer Strength Iso Shoulder Press') + 1);
  assert.ok(!mon.includes('Lateral Raise + Face Pull') && mon.includes('Face Pull'));
  assert.equal(fri.indexOf('Arsenal Standing Lateral Raise'), fri.indexOf('Overhead Press') + 1);
  assert.ok(!fri.includes('Lateral + Rear Delt') && !fri.includes('Arm + Shoulder Finisher'));
  const friEx = after.program.days[5].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  assert.ok(friEx.includes('Lat Pulldown') && friEx.includes('Rear Delt Fly'));
  assert.equal(after.program.days[5].blocks.find((b) => b.name === 'Overhead Press').exercises[0].sets, 4);
  assert.deepEqual(after.program.days[2], PROGRAM.days[2]);
  assert.deepEqual(after.workoutSessions, v10.workoutSessions);
  // Running the upgrade again does not add a second lateral block.
  const again = migrateState({ ...after, version: 10 });
  assert.equal(again.program.days[1].blocks.filter((b) => b.name === 'Arsenal Standing Lateral Raise').length, 1);
});

test('supersets pair non-competing muscles and no plan day uses hip-flexor-heavy hanging leg raises', () => {
  const all = Object.values(PROGRAM.days).flatMap((day) => (day.blocks || []).concat(day.fallback ? day.fallback.blocks : []));
  assert.ok(all.every((b) => !(b.exercises || []).some((e) => e.name === 'Hanging Leg Raise')));
  // Compare the exact main muscle: side and rear delts are different heads
  // and do not compete, unlike two biceps exercises.
  const mainMuscle = (name) => exerciseLibrary(defaultState())[name].p.split(/[,(]/)[0].trim();
  const pairs = all.filter((b) => b.blockType === 'superset').map((b) => b.exercises.map((e) => mainMuscle(e.name)));
  // Antagonist or unrelated pairs only, except the deliberate Sunday arm pump.
  const sameMuscle = pairs.filter(([a, b]) => a === b);
  // One deliberate exception: Sunday's optional Hammer + Reverse Curl pump.
  assert.deepEqual(sameMuscle, [['Brachialis', 'Brachialis']], `unexpected same-muscle superset: ${JSON.stringify(sameMuscle)}`);
  assert.ok(PROGRAM.days[5].blocks.length <= 7, 'Friday is no longer a 9-block day');
});

test('v12 upgrade rebuilds Mon/Thu/Fri around the new supersets and keeps exercise swaps', () => {
  const v11 = migrateState({ version: 4 });
  v11.version = 11;
  v11.program.days[1].blocks[0] = { ...v11.program.days[1].blocks[0], exercises: [{ ...v11.program.days[1].blocks[0].exercises[0], name: 'Barbell Bench Press' }] };
  v11.program.days[6].fallback.blocks.forEach((b) => (b.exercises || []).forEach((e) => { if (e.name === 'Reverse Crunch') e.name = 'Hanging Leg Raise'; }));
  v11.workoutSessions = { '2026-11-20': { entries: { a: { name: 'Overhead Press' } } } };
  const after = migrateState(v11);
  assert.equal(after.version, STATE_VERSION);
  assert.equal(after.program.days[1].blocks[0].exercises[0].name, 'Barbell Bench Press', 'swap carried into the rebuilt Monday');
  assert.ok(after.program.days[1].blocks.some((b) => b.name === 'Curl + Tricep Press'));
  assert.ok(after.program.days[4].blocks.some((b) => b.name === 'Leg Curl + Adduction'));
  assert.ok(after.program.days[5].blocks.some((b) => b.name === 'Dip + Pulldown'));
  const fbNames = after.program.days[6].fallback.blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  assert.ok(!fbNames.includes('Hanging Leg Raise'));
  assert.deepEqual(after.workoutSessions, v11.workoutSessions);
});

test('curls use the dual low pulley instead of the incline dumbbell curl', () => {
  const names = (dow) => PROGRAM.days[dow].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  for (const dow of [0, 1, 2, 3, 4, 5, 6]) assert.ok(!names(dow).includes('Incline DB Curl'), `day ${dow}`);
  assert.ok(names(1).includes('Dual Low Pulley Curl'));
  assert.ok(names(5).includes('Dual Pulley Bayesian Curl'));
  assert.ok(names(0).includes('Dual Pulley Bayesian Curl'));

  const v12 = migrateState({ version: 4 });
  v12.version = 12;
  const put = (dow, from) => v12.program.days[dow].blocks.forEach((b) => (b.exercises || []).forEach((e) => { if (e.name === from) e.name = 'Incline DB Curl'; }));
  put(1, 'Dual Low Pulley Curl'); put(5, 'Dual Pulley Bayesian Curl');
  const sunBlock = v12.program.days[0].blocks.find((b) => b.name === 'Dual Pulley Bayesian Curl');
  sunBlock.name = 'Incline DB Curl'; sunBlock.exercises[0].name = 'Incline DB Curl';
  v12.workoutSessions = { '2026-11-14': { entries: { c: { name: 'Incline DB Curl' } } } };
  const after = migrateState(v12);
  const an = (dow) => after.program.days[dow].blocks.flatMap((b) => [b.name, ...(b.exercises || []).map((e) => e.name)]);
  for (const dow of [0, 1, 5]) assert.ok(!an(dow).includes('Incline DB Curl'), `saved day ${dow} upgraded`);
  assert.deepEqual(after.workoutSessions, v12.workoutSessions, 'old curl logs kept');
});

test('v14 upgrade trims Monday and Friday, swaps Tuesday to abduction, frees Thursday and moves the baseline', () => {
  const oldProgram = clone(PROGRAM);
  const latOld = oldProgram.days[1].blocks.find((b) => b.name === 'Lat Pulldown');
  latOld.exercises[0].sets = 3;
  const tue = oldProgram.days[2].blocks.findIndex((b) => b.name === 'Hip Abduction');
  oldProgram.days[2].blocks[tue] = { ...clone(oldProgram.days[2].blocks[tue]), name: 'Hip Adduction' };
  oldProgram.days[2].blocks[tue].exercises[0].name = 'Hip Adduction';
  oldProgram.days[4].dayType = 'trainingVeg';
  oldProgram.days[4].notes = 'About 55 min. Vegetarian day: get protein from whey, Greek yogurt, soya, tofu, dal. RDL first while fresh.';
  const before = {
    version: 13,
    program: oldProgram,
    profile: { ...PROFILE_DEFAULT, startWeightLb: 191.6, startBodyFatPct: 24.8, startFatMassLb: 47.6, startWaistIn: 37.5, goalFatLossLb: 32, timelineMonths: 9 },
    workoutSessions: { '2026-11-17': { entries: [{ name: 'Hip Adduction' }] } },
  };
  const after = migrateState(before);
  assert.equal(after.version, STATE_VERSION);
  const names = (dow) => after.program.days[dow].blocks.flatMap((b) => (b.exercises || []).map((e) => e.name));
  assert.ok(names(2).includes('Hip Abduction') && !names(2).includes('Hip Adduction'));
  assert.equal(after.program.days[4].dayType, 'training');
  assert.doesNotMatch(after.program.days[4].notes, /Vegetarian day/);
  assert.doesNotMatch(JSON.stringify(after.program.days[3].conditioning), /Sunday legs/);
  assert.equal(after.profile.startWeightLb, 197.1);
  assert.equal(after.profile.startFatMassLb, 47.2);
  assert.deepEqual(after.workoutSessions['2026-11-17'], { entries: [{ name: 'Hip Adduction' }] }, 'logs untouched');
  // A hand-edited baseline is left alone.
  const custom = migrateState({ ...before, profile: { ...before.profile, startWeightLb: 190 } });
  assert.equal(custom.profile.startWeightLb, 190);
});
