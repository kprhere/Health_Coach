import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { EXERCISES, PROGRAM } from '../src/data.js';
import { HOW_TO, howToFor, movekitUrl } from '../src/howTo.js';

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
