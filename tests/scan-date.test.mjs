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
  assert.equal(machineStartLb('Hammer Strength Row'), 12);
  assert.equal(machineStartLb('Hammer Strength Glute Drive'), 45);
  assert.equal(machineStartLb('Leg Press'), null);
});

test('Seated Calf Raise is plate-loaded with a 60 lb start', () => {
  assert.equal(machineStartLb('Seated Calf Raise'), 60);
  assert.equal(loadingKind('Seated Calf Raise', 'Machine'), 'machine');
});
