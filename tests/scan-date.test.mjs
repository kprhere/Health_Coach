import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, programCalendar, todayKey, addDays, machineStartLb, loadingKind } from '../src/helpers.js';

test('a past manual scan date is ignored, never a negative countdown', () => {
  const s = defaultState();
  s.settings.programStartDate = addDays(todayKey(), -31);
  s.settings.nextBodyScanDate = addDays(todayKey(), -108);
  s.settings.scanFrequencyDays = 14;
  const c = programCalendar(s);
  assert.equal(c.nextScanManual, false);
  assert.ok(c.daysUntilNextScan >= 0 && c.daysUntilNextScan <= 14, String(c.daysUntilNextScan));
});

test('a future manual scan date is kept', () => {
  const s = defaultState();
  s.settings.nextBodyScanDate = addDays(todayKey(), 5);
  assert.equal(programCalendar(s).daysUntilNextScan, 5);
});

test('Hammer Strength sticker start weights', () => {
  assert.equal(machineStartLb('Hammer Strength Row'), 8);
  assert.equal(machineStartLb('Hammer Strength Iso-Lateral Row'), 12);
  assert.equal(machineStartLb('Hammer Strength Glute Drive'), 45);
  assert.equal(machineStartLb('Leg Press'), null);
});

test('Seated Calf Raise is plate-loaded with a 60 lb start', () => {
  assert.equal(machineStartLb('Seated Calf Raise'), 60);
  assert.equal(loadingKind('Seated Calf Raise', 'Machine'), 'machine');
});

test('v18 migration moves a saved Thursday to Glute Drive and straight-set calves', async () => {
  const { migrateState, clone } = await import('../src/helpers.js');
  const s = clone(defaultState());
  s.version = 17;
  const d4 = s.program.days[4];
  const gi = d4.blocks.findIndex((b) => b.name === 'Hammer Strength Glute Drive');
  d4.blocks[gi] = { ...d4.blocks[gi], name: 'Hip Thrust', exercises: [{ ...d4.blocks[gi].exercises[0], name: 'Hip Thrust' }] };
  const ci = d4.blocks.findIndex((b) => b.name === 'Seated Calf Raise');
  d4.blocks[ci] = { ...d4.blocks[ci], blockType: 'dropset' };
  const out = migrateState(s).program.days[4].blocks;
  assert.ok(out.some((b) => b.name === 'Hammer Strength Glute Drive'));
  assert.ok(!out.some((b) => b.name === 'Hip Thrust'));
  assert.notEqual(out.find((b) => b.name === 'Seated Calf Raise').blockType, 'dropset');
});

test('v19 adds the sticker start to past plates-only machine logs once', async () => {
  const { migrateState, clone } = await import('../src/helpers.js');
  const s = clone(defaultState());
  s.version = 18;
  s.workoutSessions = { '2026-12-16': { entries: { a: { exName: 'Seated Calf Raise', sets: [{ weight: '90', reps: 10 }, { weight: '', reps: '' }] }, b: { exName: 'Leg Press', sets: [{ weight: '200', reps: 10 }] } } } };
  const out = migrateState(s).workoutSessions['2026-12-16'].entries;
  assert.equal(out.a.sets[0].weight, '150');
  assert.equal(out.a.sets[1].weight, '');
  assert.equal(out.b.sets[0].weight, '200');
  const again = migrateState({ ...migrateState(s), version: 18 }).workoutSessions['2026-12-16'].entries;
  assert.equal(again.a.sets[0].weight, '150');
});
