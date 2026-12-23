import test from 'node:test';
import assert from 'node:assert/strict';

import { EXERCISES, PROGRAM } from '../src/data.js';
import { defaultState, migrateState, loadingKind, machineStartLb, searchExercises, muscleGroupOf } from '../src/helpers.js';

const NAME = 'Hammer Strength Iso-Lateral Decline Press';
const coreOf = (state, day = 4) => state.program.days[day].blocks.find((b) => b.name === 'Core');
const names = (block) => block.exercises.map((e) => e.name);

function v19(exercises) {
  const state = defaultState();
  state.version = 19;
  coreOf(state).exercises = exercises;
  return state;
}
const OLD = () => [
  { name: 'Cable Woodchop', targetReps: '10 / side', targetRpe: 8 },
  { name: 'Ab Wheel', targetReps: '6-8', targetRpe: 7 },
];

test('the decline press is a plate-loaded chest machine starting at the 6 lb on its sticker', () => {
  assert.equal(EXERCISES[NAME].p, 'Chest');
  assert.equal(muscleGroupOf(NAME, defaultState()), 'Chest');
  assert.equal(loadingKind(NAME, EXERCISES[NAME].eq), 'machine');
  assert.equal(machineStartLb(NAME), 6);
  assert.ok(searchExercises('decline press', defaultState()).includes(NAME));
});

test('Thursday core uses the Pallof Press; Wednesday keeps its own', () => {
  assert.deepEqual(names(PROGRAM.days[4].blocks.find((b) => b.name === 'Core')), ['Pallof Press', 'Ab Wheel']);
  assert.ok(names(PROGRAM.days[3].blocks.find((b) => b.name === 'Core Circuit')).includes('Pallof Press'));
});

test('a saved Thursday gets the swap once and keeps the rest of the circuit and the logs', () => {
  const old = v19(OLD());
  old.workoutSessions = { '2026-12-17': { entries: { x: { exNames: ['Cable Woodchop'], rounds: [{ done: true, byExercise: { 'Cable Woodchop': { weight: '30', reps: '10', done: true } } }] } } } };
  const after = migrateState(old);
  assert.deepEqual(names(coreOf(after)), ['Pallof Press', 'Ab Wheel']);
  assert.equal(coreOf(after).exercises[1].targetReps, '6-8');
  assert.equal(after.workoutSessions['2026-12-17'].entries.x.rounds[0].byExercise['Cable Woodchop'].weight, '30');
  assert.deepEqual(names(coreOf(migrateState(after))), ['Pallof Press', 'Ab Wheel']);
});

test('a Thursday core circuit the user edited is left alone', () => {
  const edited = [OLD()[0], { name: 'Plank', targetReps: '30s', targetRpe: 7 }];
  assert.deepEqual(names(coreOf(migrateState(v19(edited)))), ['Cable Woodchop', 'Plank']);
});
