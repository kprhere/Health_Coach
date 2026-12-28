import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { EXERCISES, PROGRAM } from '../src/data.js';
import { HOW_TO, howToFor, movekitUrl, DEMO_3D, demo3dFor } from '../src/howTo.js';

// Attendance entries, not movements: there is no technique to explain.
const NOT_MOVEMENTS = ['Badminton', 'BodyBalance Class', 'Walk or badminton'];

test('every library exercise has a setup and 2-5 real steps', () => {
  for (const name of Object.keys(EXERCISES)) {
    const guide = HOW_TO[name];
    assert.ok(guide, `${name} has no guide`);
    assert.ok(guide.setup.length > 15, `${name} setup is too thin`);
    assert.ok(guide.steps.length >= 2 && guide.steps.length <= 5, `${name} has ${guide.steps.length} steps`);
    for (const step of guide.steps) assert.ok(step.length > 15, `${name}: "${step}" is too thin`);
  }
});

test('every movement in the program, warm-ups and circuit members included, has a guide', () => {
  const missing = [];
  for (const day of Object.values(PROGRAM.days)) {
    const plans = [day, day.fallback].filter(Boolean);
    for (const plan of plans) {
      const names = [
        ...(plan.blocks || []).flatMap((b) => b.exercises.map((x) => x.name)),
        ...['mobility', 'conditioning', 'sport'].flatMap((k) => (plan[k] || []).map((x) => x.name)),
      ];
      for (const name of names) if (!NOT_MOVEMENTS.includes(name) && !howToFor(name)) missing.push(name);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('no guide is orphaned by a renamed exercise', () => {
  const extra = Object.keys(HOW_TO).filter((name) => !EXERCISES[name]);
  assert.deepEqual(extra, ['Half-Kneeling Hip Flexor Stretch']);
});

test('unknown and prototype names return nothing', () => {
  for (const name of ['My Custom Machine', 'constructor', '', undefined]) {
    assert.equal(howToFor(name), null);
    assert.equal(movekitUrl(name), null);
  }
});

// MoveKit licenses its data (CC BY 4.0) but not its media: previews are for
// evaluation only and must not ship here. Linking to a page is fine.
test('MoveKit media is linked to, never embedded', () => {
  for (const name of Object.keys(HOW_TO)) {
    const url = movekitUrl(name);
    if (url) assert.match(url, /^https:\/\/movekit\.com\/exercises\/[a-z0-9-]+$/);
  }
  for (const file of readdirSync(new URL('../src/', import.meta.url))) {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.ok(!text.includes('previews.movekit.com'), `${file} embeds MoveKit media`);
  }
});

test('DEMO_3D maps 100+ known exercises to valid TalktoFit 3D slugs', () => {
  const keys = Object.keys(DEMO_3D);
  assert.ok(keys.length >= 100, `expected >= 100 mapped exercises, got ${keys.length}`);
  for (const name of keys) {
    assert.ok(Object.hasOwn(HOW_TO, name), `orphaned DEMO_3D entry: ${name}`);
    assert.match(DEMO_3D[name], /^[a-z0-9-]+$/, `invalid slug for ${name}: ${DEMO_3D[name]}`);
  }
});

test('demo3dFor handles verified slugs and rejects unknown/prototype names', () => {
  assert.equal(demo3dFor('Barbell Bench Press'), 'barbell-bench-press');
  assert.equal(demo3dFor('Dips'), 'parallel-bar-dips');
  assert.equal(demo3dFor('Hammer Strength Incline Press'), 'incline-machine-chest-press');
  assert.equal(demo3dFor('Kickboard Drill'), 'swim-kick-drill');
  assert.equal(demo3dFor('Half-Kneeling Hip Flexor Stretch'), 'half-kneeling-hip-flexor-rock');
  for (const name of ['My Custom Machine', 'constructor', '', undefined]) {
    assert.equal(demo3dFor(name), null);
  }
});

test('Arsenal Standing Lateral Raise uses custom standing 3D machine and accurate copy', () => {
  assert.equal(demo3dFor('Arsenal Standing Lateral Raise'), 'arsenal-standing-lateral-raise');
  assert.equal(movekitUrl('Arsenal Standing Lateral Raise'), null);
  const guide = howToFor('Arsenal Standing Lateral Raise');
  const full = `${guide.setup} ${guide.steps.join(' ')}`;
  assert.match(full, /knurled/i);
  assert.match(full, /back to the center post/i);
  assert.doesNotMatch(full, /\bpads\b/i);
  assert.doesNotMatch(full, /adjust the machine/i);
});

test('Life Fitness dual Pec Deck and Reverse Pec Deck describe top cam pin setup', () => {
  const pec = howToFor('Pec Deck');
  const rear = howToFor('Reverse Pec Deck');
  assert.match(`${pec.setup} ${pec.steps.join(' ')}`, /cam pins?.*Pectoral Fly/i);
  assert.match(`${rear.setup} ${rear.steps.join(' ')}`, /cam pins?.*Rear Deltoid/i);
  assert.equal(demo3dFor('Pec Deck'), 'machine-pec-fly');
  assert.equal(demo3dFor('Reverse Pec Deck'), 'reverse-pec-deck');
  assert.doesNotMatch(EXERCISES['Pec Deck'].err, /\bpads\b/i);
});

test('every active exercise in PROGRAM has a 3D demo mapped', () => {
  const missing = [];
  for (const day of Object.values(PROGRAM.days)) {
    const plans = [day, day.fallback].filter(Boolean);
    for (const plan of plans) {
      const names = [
        ...(plan.blocks || []).flatMap((b) => b.exercises.map((x) => x.name)),
        ...['mobility', 'conditioning', 'sport'].flatMap((k) => (plan[k] || []).map((x) => x.name)),
      ];
      for (const name of names) {
        if (!NOT_MOVEMENTS.includes(name) && !demo3dFor(name)) missing.push(name);
      }
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('DEMO_3D maps all 127+ valid exercises (leaving only match-play unmapped)', () => {
  const keys = Object.keys(DEMO_3D);
  assert.ok(keys.length >= 127, `expected >= 127 mapped exercises, got ${keys.length}`);

  const expected = {
    // Newly mapped upstream TalktoFit 3D clips
    'Arsenal Squat': 'pendulum-squat-v-squat',
    'Hip Hinge Machine': 'lever-romanian-deadlift-plate-loaded',
    'Foam Rolling': 'thoracic-extension-over-foam-roller',
    'Hamstring Stretch': 'romanian-deadlift-hamstring-sweeps',
    'Easy Laps': 'breaststroke-swim',
    'Breathing Drill': 'freestyle-swim',
    'Split Squat': 'front-foot-elevated-split-squat',
    // Custom 3D machines / rigs
    'Dual Low Pulley Curl': 'dual-low-pulley-curl',
    'Chest-Assisted Dip': 'assisted-dip-machine',
    'Assisted Dip': 'assisted-dip-machine',
    'Weighted Decline Crunch': 'weighted-decline-crunch',
    'Ab Wheel': 'ab-wheel-rollout',
    'Toe Touches': 'toe-touches',
    'Scissor Kicks': 'scissor-kicks',
    'Arsenal Laying Pec Fly': 'arsenal-laying-pec-fly',
    'Arsenal Inverted Leg Press': 'arsenal-inverted-leg-press',
    'Ab Coaster': 'ab-coaster',
    'Hoist Rotating Crunch': 'hoist-rotating-crunch',
    'Hoist Oblique Crunch': 'hoist-oblique-crunch',
    'Knee Tucks': 'knee-tucks',
    'Rainbows': 'rainbows',
    'Body Builder Standing Press': 'standing-machine-shoulder-press',
    'Life Fitness Bicep Curl': 'life-fitness-bicep-curl',
    'Footwork Drill': 'badminton-footwork',
  };
  for (const [name, slug] of Object.entries(expected)) {
    assert.equal(demo3dFor(name), slug, `${name} should map to ${slug}`);
  }
  assert.equal(demo3dFor('Easy Rally'), null);
  assert.equal(demo3dFor('Game Session'), null);
});
