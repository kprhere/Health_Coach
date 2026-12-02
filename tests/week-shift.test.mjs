import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, resolveWorkout, planWeekShift, missedSessions, workoutShiftSource } from '../src/helpers.js';

// Default week: Mon Upper A, Tue Lower A, Wed Core + Recovery (light),
// Thu Lower B, Fri Upper B, Sat BodyBalance (optional), Sun Weekend Extra.
const MON = '2026-11-30', TUE = '2026-12-01', WED = '2026-12-02', THU = '2026-12-03', FRI = '2026-12-04', SAT = '2026-12-05', SUN = '2026-12-06';
const apply = (state, shift) => { state.workoutShifts = { ...(state.workoutShifts || {}), ...shift.assignments }; return state; };
const title = (d, s) => resolveWorkout(d, s).title;
const logged = { completed: true, notes: '', entries: {} };

test('missed Monday: Mon to Tue, Tue to Wed, Wednesday recovery skipped, Monday rests', () => {
  const s = defaultState();
  const shift = planWeekShift(MON, s);
  assert.equal(shift.ok, true);
  apply(s, shift);
  assert.equal(title(TUE, s), 'Upper Body A');
  assert.equal(title(WED, s), 'Lower A: Squat + Quads');
  assert.equal(title(MON, s), 'Rest');
  assert.equal(title(THU, s), 'Lower B: Hinge + Glutes');
  assert.equal(shift.skipped.title, 'Core + Recovery');
});

test('works on top of an existing Mon/Tue swap (the case that used to be blocked)', () => {
  const s = defaultState();
  s.workoutSwaps = { [MON]: TUE, [TUE]: MON };
  s.workoutSessions[TUE] = logged; // Upper A done on Tuesday
  assert.equal(title(MON, s), 'Lower A: Squat + Quads');
  const shift = planWeekShift(MON, s);
  assert.equal(shift.ok, true);
  apply(s, shift);
  assert.equal(title(TUE, s), 'Upper Body A');
  assert.equal(title(WED, s), 'Lower A: Squat + Quads');
  assert.equal(title(THU, s), 'Lower B: Hinge + Glutes');
  assert.ok(!workoutShiftSource(TUE, s), 'the logged day is left alone');
});

test('shifts never cross into next week; with no light day left the last session drops', () => {
  const s = defaultState();
  s.program.days[3] = { ...s.program.days[2] }; // make Wednesday a hard day
  s.program.days[6] = { ...s.program.days[5], optional: false, intensity: 'Hard', dayType: 'training' };
  s.program.days[0] = { ...s.program.days[5], optional: false, intensity: 'Hard', dayType: 'training' };
  const shift = planWeekShift(THU, s);
  assert.equal(shift.ok, true);
  Object.keys(shift.assignments).forEach((d) => assert.ok(d >= MON && d <= SUN, `${d} stays in the week`));
  assert.ok(shift.skipped, 'the last session is reported as skipped');
});

test('fasting days and logged days are skipped, rest and Sunday starts are refused', () => {
  const s = defaultState();
  assert.equal(planWeekShift(WED, s).ok, false); // light day
  assert.equal(planWeekShift(SUN, s).ok, false); // nothing after Sunday
  s.workoutSessions[MON] = logged;
  assert.equal(planWeekShift(MON, s).ok, false); // already done
});

test('a shifted day is no longer offered as a missed session', () => {
  const s = defaultState();
  apply(s, planWeekShift(MON, s));
  assert.ok(!missedSessions(WED, s).some((m) => m.date === MON));
});

test('a Thursday shift pushes Thu to Fri, Fri to Sat, and the Saturday class is skipped', () => {
  const s = defaultState();
  const shift = planWeekShift(THU, s);
  assert.equal(shift.ok, true);
  apply(s, shift);
  assert.equal(title(FRI, s), 'Lower B: Hinge + Glutes');
  assert.equal(title(SAT, s), 'Upper Body B');
  assert.equal(title(THU, s), 'Rest');
});

test('a logged day in the middle is left alone', () => {
  const s = defaultState();
  s.workoutSessions[TUE] = logged;
  const shift = planWeekShift(MON, s);
  assert.ok(!(TUE in shift.assignments));
  apply(s, shift);
  assert.equal(title(WED, s), 'Upper Body A');
  assert.equal(title(MON, s), 'Rest');
});
