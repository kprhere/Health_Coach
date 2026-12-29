import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import worker from '../cloudflare/src/worker.js';
import {
  canAutoPush, decryptJSON, deleteRemote, deriveLegacySync, deriveSync,
  encryptJSON, mergeRemoteIfChanged, pullRemote, pushRemote, reconcilePushedState, stateFingerprint, syncedFingerprint,
} from '../src/sync.js';
import {
  defaultState, exerciseMeta, exerciseNames, getBestPerformance, getLastSession, habitStatus,
  duplicateLastSet, loadState, makeSet, mergeSyncedState, migrateState, muscleGroupOf, prepareImportedState, saveState,
} from '../src/helpers.js';
import { stampChanges } from '../src/syncMerge.js';

function memoryEnvironment(extra = {}) {
  const values = new Map();
  const putOptions = new Map();
  return {
    ...extra,
    _values: values,
    _putOptions: putOptions,
    ACP_SYNC: {
      async get(key) { return values.get(key) ?? null; },
      async put(key, value, opts) { values.set(key, value); putOptions.set(key, opts); },
      async delete(key) { values.delete(key); },
    },
  };
}

test('encrypted state round-trips and a wrong passphrase fails', async () => {
  const correct = await deriveSync('correct regression-test passphrase');
  const wrong = await deriveSync('wrong regression-test passphrase');
  const state = { workouts: [{ name: 'Upper B', complete: true }] };
  const first = await encryptJSON(correct.key, state);
  const second = await encryptJSON(correct.key, state);

  assert.notEqual(first, second);
  assert.deepEqual(await decryptJSON(correct.key, first), state);
  await assert.rejects(() => decryptJSON(wrong.key, first));
});

test('client push and pull complete through the Worker contract', async () => {
  const env = memoryEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  try {
    const { syncId, key } = await deriveSync('end-to-end regression-test passphrase');
    const state = { settings: { units: 'lb' }, logs: { today: ['walk', 'lift'] } };
    const updatedAt = await pushRemote('https://worker.test/', syncId, key, state);
    const pulled = await pullRemote('https://worker.test', syncId, key);
    assert.equal(pulled.updatedAt, updatedAt);
    assert.deepEqual(pulled.state, state);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Worker rejects malformed and oversized payloads', async () => {
  const env = memoryEnvironment();
  const id = 'a'.repeat(40);
  let response = await worker.fetch(new Request(`https://worker.test/sync/${id}`, { method: 'PUT', body: '{' }), env);
  assert.equal(response.status, 400);
  response = await worker.fetch(new Request(`https://worker.test/sync/${id}`, {
    method: 'PUT', body: JSON.stringify({ cipher: 'x'.repeat(2_000_001) }),
  }), env);
  assert.equal(response.status, 413);
});

test('Worker rejects a stale device write and preserves the newer encrypted snapshot', async () => {
  const env = memoryEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  try {
    const { syncId, key } = await deriveSync('concurrency regression passphrase');
    const first = { workoutSessions: { '2026-08-15': workout('2026-08-15', 185) } };
    const stale = { workoutSessions: { '2026-08-14': workout('2026-08-14', 100) } };
    await pushRemote('https://worker.test', syncId, key, first, 0);
    await assert.rejects(
      () => pushRemote('https://worker.test', syncId, key, stale, 0),
      (error) => error.code === 'SYNC_CONFLICT',
    );
    assert.deepEqual((await pullRemote('https://worker.test', syncId, key)).state, first);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('automatic push remains gated until cloud hydration finishes', () => {
  const settings = { syncAuto: true, syncUrl: 'https://worker.test' };
  assert.equal(canAutoPush(settings, 'connecting'), false);
  assert.equal(canAutoPush(settings, 'restoring'), false);
  assert.equal(canAutoPush(settings, 'hydrated'), true);
  assert.equal(canAutoPush(settings, 'synced'), true);
  assert.equal(canAutoPush({ ...settings, syncAuto: false }, 'hydrated'), false);
});

test('custom machines remain first-class data through encrypted cloud sync', async () => {
  const env = memoryEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  try {
    const state = defaultState();
    state.customExercises['Gym80 Glute Drive'] = {
      p: 'Glutes', s: 'Hamstrings', eq: 'Plate loaded', use: 'Stable hip extension',
      defaultSets: 4, repLow: 8, repHigh: 12, rpe: 8, restSec: 120, custom: true,
    };
    state.dayOverrides['2026-08-03'] = 'noMoon';
    state.workoutSwaps['2026-08-03'] = '2026-08-05';
    state.workoutSwaps['2026-08-05'] = '2026-08-03';
    state.beverageLogs['2026-08-03'] = { greenTeaAm: true, greenTeaPm: true, coconutWater: false };
    assert.ok(exerciseNames(state).includes('Gym80 Glute Drive'));
    assert.equal(exerciseMeta('Gym80 Glute Drive', state).defaultSets, 4);
    assert.equal(muscleGroupOf('Gym80 Glute Drive', state), 'Glutes');

    const { syncId, key } = await deriveSync('custom-machine-regression-passphrase');
    await pushRemote('https://worker.test', syncId, key, state);
    const pulled = await pullRemote('https://worker.test', syncId, key);
    assert.deepEqual(pulled.state.customExercises, state.customExercises);
    assert.deepEqual(pulled.state.dayOverrides, state.dayOverrides);
    assert.deepEqual(pulled.state.workoutSwaps, state.workoutSwaps);
    assert.deepEqual(pulled.state.beverageLogs, state.beverageLogs);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('encrypted backup round-trip includes every permanent health and configuration collection', async () => {
  const env = memoryEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  try {
    const state = defaultState();
    const date = '2026-08-15';
    state.workoutSessions[date] = workout(date, 185);
    state.mealLogs[date] = { eaten: { 0: true } };
    state.watchLogs[date] = { steps: '10000' };
    state.habitLogs[date] = { protein_hit: true };
    state.beverageLogs[date] = { greenTeaAm: true };
    state.supplementLogs[date] = { creatine: true };
    state.bodyScans.push({ id: 'backup-scan', date, weight: 185 });
    state.activity[date] = { eveningWalk: true, eveningWalkMin: '40' };
    state.workoutSwaps[date] = '2026-08-16';
    state.restartWeights['Bench Press'] = { old: '185', pct: 70 };
    state.customExercises.Custom = { p: 'Chest', custom: true };
    state.exerciseNotes['Bench Press'] = 'Rack pin 8, medium grip';
    state.dayOverrides[date] = 'veg';
    state.profile.name = 'Backup Test';
    state.settings.syncAuto = true;
    const keys = [
      'workoutSessions', 'mealLogs', 'watchLogs', 'habitLogs', 'beverageLogs',
      'supplementLogs', 'bodyScans', 'activity', 'workoutSwaps', 'restartWeights',
      'customExercises', 'exerciseNotes', 'dayOverrides', 'profile', 'settings',
    ];
    const sync = await deriveSync('all-collections-regression-passphrase');
    await pushRemote('https://worker.test', sync.syncId, sync.key, state, 0);
    const restored = (await pullRemote('https://worker.test', sync.syncId, sync.key)).state;
    keys.forEach((keyName) => assert.deepEqual(restored[keyName], state[keyName], `${keyName} survives encrypted cloud backup`));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('cloud restore adds remote data without deleting local logs', () => {
  const local = defaultState();
  local.settings.syncUrl = 'https://this-device.worker.test';
  local.settings.syncAuto = true;
  local.workoutSessions['2026-08-05'] = { date: '2026-08-05', entries: { local: { sets: [{ weight: '100', reps: '10' }] } } };
  local.watchLogs['2026-08-05'] = { steps: '12000' };
  local.habitLogs['2026-08-05'] = { workout_done: true, no_junk: false };
  local.bodyScans.push({ id: 'local-scan', date: '2026-08-05', weight: 180 });

  const remote = defaultState();
  remote.settings.syncUrl = 'https://other-device.worker.test';
  remote.settings.syncAuto = false;
  remote.workoutSessions['2026-08-04'] = { date: '2026-08-04', entries: { cloud: { sets: [{ weight: '90', reps: '12' }] } } };
  remote.workoutSessions['2026-08-05'] = { date: '2026-08-05', entries: { stale: { sets: [] } } };
  remote.watchLogs['2026-08-05'] = { sleepH: '8', steps: '8000' };
  remote.habitLogs['2026-08-05'] = { protein_hit: true, no_junk: true };
  remote.bodyScans.push({ id: 'cloud-scan', date: '2026-08-04', weight: 181 });

  const merged = mergeSyncedState(local, remote);
  assert.deepEqual(merged.workoutSessions['2026-08-05'], local.workoutSessions['2026-08-05']);
  assert.deepEqual(merged.workoutSessions['2026-08-04'], remote.workoutSessions['2026-08-04']);
  assert.deepEqual(merged.watchLogs['2026-08-05'], { sleepH: '8', steps: '12000' });
  assert.deepEqual(merged.habitLogs['2026-08-05'], { protein_hit: true, no_junk: false, workout_done: true });
  assert.ok(merged.bodyScans.some((scan) => scan.id === 'local-scan'));
  assert.ok(merged.bodyScans.some((scan) => scan.id === 'cloud-scan'));
  assert.equal(merged.settings.syncUrl, local.settings.syncUrl);
  assert.equal(merged.settings.syncAuto, true);
});

const workout = (date, weight, reps = '8') => ({
  date,
  entries: {
    bench: {
      blockType: 'single', exName: 'Bench Press',
      sets: [{ weight: String(weight), reps: String(reps), rpe: '8', isWarmup: false, isDrop: false }],
    },
  },
});

test('populated cloud workout wins over an empty initialized local session on the same date', () => {
  const local = defaultState();
  const remote = defaultState();
  local.workoutSessions['2026-08-15'] = { date: '2026-08-15', entries: { bench: { blockType: 'single', exName: 'Bench Press', sets: [{ weight: '', reps: '', rpe: '' }] } } };
  remote.workoutSessions['2026-08-15'] = workout('2026-08-15', 185);

  const merged = mergeSyncedState(local, remote);
  assert.equal(merged.workoutSessions['2026-08-15'].entries.bench.sets[0].weight, '185');
});

test('populated local workout wins over an empty cloud session on the same date', () => {
  const local = defaultState();
  const remote = defaultState();
  local.workoutSessions['2026-08-15'] = workout('2026-08-15', 190);
  remote.workoutSessions['2026-08-15'] = { date: '2026-08-15', entries: {} };

  const merged = mergeSyncedState(local, remote);
  assert.equal(merged.workoutSessions['2026-08-15'].entries.bench.sets[0].weight, '190');
});

test('cloud merge retains unrelated workout dates from two devices', () => {
  const local = defaultState();
  const remote = defaultState();
  local.workoutSessions['2026-08-16'] = workout('2026-08-16', 190);
  remote.workoutSessions['2026-08-15'] = workout('2026-08-15', 185);

  const merged = mergeSyncedState(local, remote);
  assert.deepEqual(Object.keys(merged.workoutSessions).sort(), ['2026-08-15', '2026-08-16']);
});

test('same-date populated workout conflicts preserve both distinct sets', () => {
  const local = defaultState();
  const remote = defaultState();
  local.workoutSessions['2026-08-15'] = workout('2026-08-15', 190, '7');
  remote.workoutSessions['2026-08-15'] = workout('2026-08-15', 185, '8');

  const sets = mergeSyncedState(local, remote).workoutSessions['2026-08-15'].entries.bench.sets;
  assert.deepEqual(sets.map((set) => [set.weight, set.reps]), [['190', '7'], ['185', '8']]);
});

test('same-date meal, habit, activity, beverage and supplement logs merge without erasing completions', () => {
  const local = defaultState();
  const remote = defaultState();
  const date = '2026-08-15';
  local.mealLogs[date] = { eaten: { 0: false, 1: true }, choices: { 1: 2 }, extras: [{ label: 'Local fruit' }], water: 2 };
  remote.mealLogs[date] = { eaten: { 0: true }, choices: { 0: 1 }, extras: [{ label: 'Cloud yogurt' }], water: 3 };
  local.habitLogs[date] = { protein_hit: false, workout_done: true };
  remote.habitLogs[date] = { protein_hit: true };
  local.activity[date] = { eveningWalk: true, eveningWalkMin: '40' };
  remote.activity[date] = { swim: true };
  local.beverageLogs[date] = { greenTeaAm: true };
  remote.beverageLogs[date] = { coconutWater: true };
  local.supplementLogs[date] = { creatine: true };
  remote.supplementLogs[date] = { magnesium: true };

  const merged = mergeSyncedState(local, remote);
  assert.deepEqual(merged.mealLogs[date].eaten, { 0: false, 1: true });
  assert.equal(merged.mealLogs[date].extras.length, 2);
  assert.equal(merged.mealLogs[date].water, 3);
  assert.deepEqual(merged.habitLogs[date], { protein_hit: false, workout_done: true });
  assert.deepEqual(merged.activity[date], { swim: true, eveningWalk: true, eveningWalkMin: '40' });
  assert.deepEqual(merged.beverageLogs[date], { coconutWater: true, greenTeaAm: true });
  assert.deepEqual(merged.supplementLogs[date], { magnesium: true, creatine: true });
});

test('state migration is additive, idempotent, and preserves old workout history', () => {
  const old = {
    version: 1,
    workoutSessions: {
      '2026-08-13': workout('2026-08-13', 175, '10'),
      '2026-08-15': workout('2026-08-15', 195, '5'),
    },
  };

  const migrated = migrateState(old);
  const migratedAgain = migrateState(migrated);
  assert.deepEqual(migratedAgain, migrated);
  assert.deepEqual(migrated.workoutSessions, old.workoutSessions);
  assert.ok(migrated.version > old.version);
  assert.equal(migrated.settings.nextBodyScanDate, '2026-08-31');
  assert.equal(migrated.settings.scanFrequencyDays, 14);
});

test('state migration converts every legacy manual fast to the 1 PM no-moon rule', () => {
  const migrated = migrateState({
    version: 2,
    dayOverrides: {
      '2026-08-01': 'fast1',
      '2026-08-02': 'fast2',
      '2026-08-03': 'fast',
      '2026-08-04': 'veg',
    },
  });

  assert.deepEqual(migrated.dayOverrides, {
    '2026-08-01': 'noMoon',
    '2026-08-02': 'noMoon',
    '2026-08-03': 'noMoon',
    '2026-08-04': 'veg',
  });
});

test('PR and previous-session results survive migration and cloud round-trip merge', () => {
  const local = migrateState({
    version: 1,
    workoutSessions: {
      '2026-08-12': workout('2026-08-12', 175, '10'),
      '2026-08-13': workout('2026-08-13', 185, '8'),
      '2026-08-14': workout('2026-08-14', 195, '5'),
    },
  });
  const beforeBest = getBestPerformance('Bench Press', local);
  const beforeLast = getLastSession('Bench Press', local);

  const restored = migrateState(mergeSyncedState(defaultState(), local));
  assert.deepEqual(getBestPerformance('Bench Press', restored), beforeBest);
  assert.deepEqual(getLastSession('Bench Press', restored), beforeLast);
  assert.equal(getBestPerformance('Bench Press', restored).maxWeight, 195);
});

test('copied and independently edited sets survive local save and reload', () => {
  const originalStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    const state = defaultState();
    let sets = duplicateLastSet([
      { ...makeSet(), weight: '185', reps: '8', rpe: '8' }, makeSet(), makeSet(),
    ]);
    sets[1] = { ...sets[1], reps: '7', rpe: '8.5' };
    sets = duplicateLastSet(sets);
    sets = duplicateLastSet(sets);
    state.workoutSessions['2026-08-17'] = {
      date: '2026-08-17', entries: { bench: { blockType: 'single', exName: 'Bench Press', sets } },
    };
    saveState(state);
    const restored = loadState();
    assert.deepEqual(restored.workoutSessions['2026-08-17'].entries.bench.sets, sets);
    assert.deepEqual(sets.map((set) => [set.weight, set.reps, set.rpe]), [
      ['185', '8', '8'], ['185', '7', '8.5'], ['185', '7', '8.5'], ['185', '7', '8.5'],
    ]);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test('legacy v1 cloud backups migrate transparently to v2 on pull and push', async () => {
  const env = memoryEnvironment();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  try {
    const pass = 'legacy-migration-passphrase-1234';
    const v1 = await deriveLegacySync(pass);
    const v2 = await deriveSync(pass);
    const state = { settings: { units: 'lb' }, logs: { today: ['lift'] } };

    // Simulate pre-existing v1 backup in KV.
    const v1UpdatedAt = await pushRemote('https://worker.test', v1.syncId, v1.key, state);
    const pulledV1 = await pullRemote('https://worker.test', v2.syncId, v2.key, v2.legacy);
    assert.equal(pulledV1.version, 1);
    assert.equal(pulledV1.updatedAt, v1UpdatedAt);
    assert.deepEqual(pulledV1.state, state);

    // First push upgrades to v2 with expectedUpdatedAt=0 (v2 slot is empty).
    const v2UpdatedAt = await pushRemote('https://worker.test', v2.syncId, v2.key, { ...state, upgraded: true }, 0);
    assert.ok(env._values.get(v2.syncId).includes('"v2.'));
    assert.equal(env._putOptions.get(v2.syncId), undefined); // backups stay permanent (no TTL)

    // Subsequent pulls read v2 directly and verify AAD.
    const pulledV2 = await pullRemote('https://worker.test', v2.syncId, v2.key, v2.legacy);
    assert.equal(pulledV2.version, 2);
    assert.equal(pulledV2.updatedAt, v2UpdatedAt);
    assert.equal(pulledV2.state.upgraded, true);

    // Backup ciphertext cannot decrypt with wrong AAD or with healthKey.
    const storedCipher = JSON.parse(env._values.get(v2.syncId)).cipher;
    await assert.rejects(() => decryptJSON(v2.key, storedCipher, 'wrong-aad'));
    await assert.rejects(() => decryptJSON(v2.healthKey, storedCipher, v2.backupAad));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Worker enforces security headers, health TTL/size limits, DELETE, and optional ALLOWED_ORIGINS', async () => {
  const env = memoryEnvironment({ ALLOWED_ORIGINS: 'https://coach.example/, https://preview.example' });
  const backupId = `v2-${'a'.repeat(40)}`;
  const healthKey = `v2-${'b'.repeat(40)}-2026-12-25`;

  // OPTIONS preflight respects ALLOWED_ORIGINS (trailing slash normalized) and rejects disallowed origins.
  let res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
    method: 'OPTIONS', headers: { Origin: 'https://coach.example' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://coach.example');
  assert.match(res.headers.get('Access-Control-Allow-Methods'), /DELETE/);
  res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
    method: 'OPTIONS', headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(res.status, 403);

  // Allowed browser origin succeeds with security headers.
  res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
    method: 'PUT',
    headers: { Origin: 'https://coach.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ cipher: 'v2.abc' }),
  }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://coach.example');
  assert.equal(res.headers.get('Vary'), 'Origin');
  assert.equal(env._putOptions.get(healthKey)?.expirationTtl, 14 * 86400);

  // Non-browser client (no Origin header, e.g. iPhone app) is allowed.
  res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, { method: 'GET' }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');

  // Disallowed browser origin is rejected with 403.
  res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
    method: 'GET', headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(res.status, 403);

  // Oversized daily health payload (> 16 KB UTF-8 bytes, including multi-byte UTF-8) is rejected with 413.
  res = await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
    method: 'PUT', body: JSON.stringify({ cipher: '😀'.repeat(5_000) }),
  }), env);
  assert.equal(res.status, 413);
  res = await worker.fetch(new Request(`https://worker.test/sync/${backupId}`, {
    method: 'PUT', body: JSON.stringify({ cipher: 'x'.repeat(17_000) }),
  }), env);
  assert.equal(res.status, 200);
  assert.equal(env._putOptions.get(backupId), undefined);

  // Non-numeric expectedUpdatedAt is rejected with 400 (no silent coercion to 0).
  res = await worker.fetch(new Request(`https://worker.test/sync/${backupId}`, {
    method: 'PUT', body: JSON.stringify({ cipher: 'v2.abc', expectedUpdatedAt: '' }),
  }), env);
  assert.equal(res.status, 400);

  // DELETE removes stored record via deleteRemote, and 405 from older workers surfaces DELETE_UNSUPPORTED.
  const originalFetch = globalThis.fetch;
  try {
    const cleanEnv = memoryEnvironment();
    globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), cleanEnv);
    await worker.fetch(new Request(`https://worker.test/sync/${healthKey}`, {
      method: 'PUT', body: JSON.stringify({ cipher: 'v2.abc' }),
    }), cleanEnv);
    assert.equal(cleanEnv._values.has(healthKey), true);
    await deleteRemote('https://worker.test', healthKey);
    assert.equal(cleanEnv._values.has(healthKey), false);

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405 });
    await assert.rejects(() => deleteRemote('https://worker.test', healthKey), (err) => err.code === 'DELETE_UNSUPPORTED');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mergeRemoteIfChanged ignores _mergedAt-only noise so idle refreshes never trigger redundant pushes', () => {
  const local = defaultState();
  local.watchLogs['2026-12-25'] = { steps: '9000' };
  local._mergedAt = 1000;
  const remote = structuredClone(local);
  remote._mergedAt = 2000;

  // Unchanged remote state returns the exact same local reference despite new _mergedAt.
  const same = mergeRemoteIfChanged(local, remote, mergeSyncedState);
  assert.equal(same, local);

  // Actual remote change returns the merged state.
  remote.watchLogs['2026-12-25'].sleepH = '7.5';
  const changed = mergeRemoteIfChanged(local, remote, mergeSyncedState);
  assert.notEqual(changed, local);
  assert.equal(changed.watchLogs['2026-12-25'].sleepH, '7.5');
});

test('Vercel config enforces strict CSP and security headers with no inline scripts in index.html', () => {
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const globalHeaders = vercel.headers.find((rule) => rule.source === '/(.*)');
  assert.ok(globalHeaders, 'global security headers rule exists');
  const map = Object.fromEntries(globalHeaders.headers.map((h) => [h.key, h.value]));

  const directives = Object.fromEntries(
    map['Content-Security-Policy'].split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [name, ...rest] = d.split(/\s+/);
      return [name, rest.join(' ')];
    }),
  );
  assert.equal(directives['script-src'], "'self'");
  assert.equal(directives['frame-ancestors'], "'none'");
  assert.equal(directives['object-src'], "'none'");
  assert.ok('upgrade-insecure-requests' in directives);
  assert.match(map['Strict-Transport-Security'], /max-age=\d+/);
  assert.equal(map['X-Content-Type-Options'], 'nosniff');
  assert.equal(map['Referrer-Policy'], 'no-referrer');
  assert.equal(map['X-Frame-Options'], 'DENY');
  assert.ok(map['Permissions-Policy']);

  // Every <script> tag in index.html must load an external src (no inline script body).
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /\bsrc=/);
    assert.equal(body.trim(), '');
  }
});

test('reconcilePushedState preserves reps typed and sets added while a cloud push is in flight', () => {
  const date = '2026-12-29';
  const candidate = defaultState();
  candidate.workoutSessions[date] = {
    date,
    entries: {
      bench: {
        blockType: 'single',
        exName: 'Bench Press',
        sets: [
          { ...makeSet(), weight: '135', reps: '' },
          { ...makeSet() },
          { ...makeSet() },
        ],
      },
    },
    completed: false,
    notes: '',
  };
  candidate._mergedAt = 1000;

  // User typed reps='10' and clicked '+ Set' while push was in flight.
  const currentLocal = structuredClone(candidate);
  currentLocal.workoutSessions[date].entries.bench.sets[0].reps = '10';
  currentLocal.workoutSessions[date].entries.bench.sets.push({ ...makeSet() });
  currentLocal._stamps = {
    [JSON.stringify(['workoutSessions', date, 'entries', 'bench'])]: 5000,
  };

  // Case 1: remote was unchanged (only _mergedAt bumped) -> exact live local reference preserved.
  const sameRemote = structuredClone(candidate);
  const pushedSame = mergeSyncedState(candidate, sameRemote);
  assert.equal(stateFingerprint(pushedSame), stateFingerprint(candidate));
  assert.equal(reconcilePushedState(currentLocal, candidate, pushedSame, sameRemote, mergeSyncedState), currentLocal);

  // Case 2: remote had a change on another date -> remote change merges in AND in-flight rep + new set stay intact.
  const changedRemote = structuredClone(candidate);
  changedRemote.watchLogs[date] = { sleepH: '7.8' };
  changedRemote._stamps = {
    [JSON.stringify(['watchLogs', date, 'sleepH'])]: 4000,
  };
  const pushedChanged = mergeSyncedState(candidate, changedRemote);
  const reconciled = reconcilePushedState(currentLocal, candidate, pushedChanged, changedRemote, mergeSyncedState);
  assert.equal(reconciled.watchLogs[date].sleepH, '7.8');
  assert.equal(reconciled.workoutSessions[date].entries.bench.sets[0].reps, '10');
  assert.equal(reconciled.workoutSessions[date].entries.bench.sets.length, 4);
});

test('mergeWorkoutSets fills blank fields instead of duplicating a set and _mergedAt is strictly monotonic', () => {
  const date = '2026-12-29';
  const local = defaultState();
  const remote = defaultState();
  local.workoutSessions[date] = {
    date,
    entries: {
      curl: {
        blockType: 'single',
        exName: 'Cable Curl',
        sets: [{ ...makeSet(), weight: '135', reps: '10' }],
      },
    },
  };
  remote.workoutSessions[date] = {
    date,
    entries: {
      curl: {
        blockType: 'single',
        exName: 'Cable Curl',
        sets: [{ ...makeSet(), weight: '135', reps: '' }],
      },
    },
  };

  const merged = mergeSyncedState(local, remote);
  const sets = merged.workoutSessions[date].entries.curl.sets;
  assert.equal(sets.length, 1, 'blank-rep remote copy must merge into one set, not duplicate');
  assert.equal(sets[0].weight, '135');
  assert.equal(sets[0].reps, '10');

  // Back-to-back merges must produce strictly increasing _mergedAt even in the same ms.
  const merged2 = mergeSyncedState(merged, remote);
  assert.ok(merged2._mergedAt > merged._mergedAt, `expected ${merged2._mergedAt} > ${merged._mergedAt}`);
});

test('prepareImportedState preserves local sync settings, runs stampChanges, and survives cloud sync', () => {
  const T0 = Date.UTC(2026, 11, 20, 12);
  const prev = defaultState();
  prev.settings.syncUrl = 'https://this-device.worker.test';
  prev.settings.syncAuto = true;
  prev.settings.healthAuto = true;
  prev.settings.healthShortcut = false;
  prev.watchLogs['2026-12-28'] = { steps: '9000' };
  prev.habitLogs['2026-12-28'] = { no_junk: true, protein_hit: true };
  prev._stamps = {
    [JSON.stringify(['watchLogs', '2026-12-28', 'steps'])]: T0 + 5000,
    [JSON.stringify(['habitLogs', '2026-12-28', 'no_junk'])]: T0 + 5000,
    [JSON.stringify(['habitLogs', '2026-12-28', 'protein_hit'])]: T0 + 5000,
  };
  prev._mergedAt = T0 + 6000;

  // Older JSON backup has older _mergedAt, older _stamps, different sync settings,
  // restored steps='7500', unchanged no_junk=true, and lacks protein_hit.
  const backup = defaultState();
  backup.settings.syncUrl = 'https://other-device.worker.test';
  backup.settings.syncAuto = false;
  backup.settings.healthAuto = false;
  backup.settings.healthShortcut = true;
  backup.watchLogs['2026-12-28'] = { steps: '7500' };
  backup.habitLogs['2026-12-28'] = { no_junk: true };
  backup._stamps = {
    [JSON.stringify(['watchLogs', '2026-12-28', 'steps'])]: T0 + 1000,
    [JSON.stringify(['habitLogs', '2026-12-28', 'no_junk'])]: T0 + 1000,
  };
  backup._mergedAt = 0;

  const cloud = structuredClone(prev);
  const prepared = prepareImportedState(prev, backup);
  assert.equal(prepared._mergedAt, prev._mergedAt);
  assert.equal(prepared.settings.syncUrl, 'https://this-device.worker.test');
  assert.equal(prepared.settings.syncAuto, true);
  assert.equal(prepared.settings.healthAuto, true);
  assert.equal(prepared.settings.healthShortcut, false);

  const stamped = stampChanges(prev, prepared, T0 + 10000);
  assert.equal(stamped._stamps[JSON.stringify(['watchLogs', '2026-12-28', 'steps'])], T0 + 10000);
  assert.equal(stamped._stamps[JSON.stringify(['habitLogs', '2026-12-28', 'no_junk'])], T0 + 5000);
  assert.equal(stamped._deleted[JSON.stringify(['habitLogs', '2026-12-28', 'protein_hit'])], T0 + 10000);

  const synced = mergeSyncedState(stamped, cloud);
  assert.equal(synced.watchLogs['2026-12-28'].steps, '7500');
  assert.equal(synced.habitLogs['2026-12-28'].no_junk, true);
  assert.equal(synced.habitLogs['2026-12-28'].protein_hit, undefined);
});

test('syncedFingerprint ignores _mergedAt, device-local settings, and device receipts only', () => {
  const a = defaultState();
  a.settings.syncUrl = 'https://phone.worker.test';
  a.settings.syncAuto = true;
  a.settings.healthAuto = true;
  a.settings.healthShortcut = false;
  a.lastHealthSync = { at: 100, date: '2026-12-29', count: 2, fields: ['steps'] };
  a.lastBackup = 100;
  a._mergedAt = 100;

  const b = structuredClone(a);
  b.settings.syncUrl = 'https://laptop.worker.test';
  b.settings.syncAuto = false;
  b.settings.healthAuto = false;
  b.settings.healthShortcut = true;
  b.lastHealthSync = { at: 999, date: '2026-12-28', count: 1, fields: ['sleepH'] };
  b.lastBackup = 999;
  b._mergedAt = 999;

  assert.equal(syncedFingerprint(a), syncedFingerprint(b));

  b.settings.stepsTarget = 15000;
  assert.notEqual(syncedFingerprint(a), syncedFingerprint(b));
});

test('mergeSyncedState preserves populated unstamped watchLogs and merges autoRaw while honoring stamped clears', () => {
  const date = '2026-12-29';
  const local = defaultState();
  const remote = defaultState();
  local.watchLogs[date] = { steps: '', sleepH: '7.2', autoRaw: { steps: 1000 } };
  remote.watchLogs[date] = { steps: '8400', restingHR: '58', autoRaw: { activeCal: 400 } };

  const merged = mergeSyncedState(local, remote);
  assert.deepEqual(merged.watchLogs[date], {
    steps: '8400',
    sleepH: '7.2',
    restingHR: '58',
    autoRaw: { activeCal: 400, steps: 1000 },
  });

  // Intentional stamped clear on local still wins via applyStampedMerge.
  const stampedLocal = structuredClone(local);
  stampedLocal._stamps = { [JSON.stringify(['watchLogs', date, 'steps'])]: 5000 };
  const stampedRemote = structuredClone(remote);
  stampedRemote._stamps = { [JSON.stringify(['watchLogs', date, 'steps'])]: 2000 };
  const cleared = mergeSyncedState(stampedLocal, stampedRemote);
  assert.equal(cleared.watchLogs[date].steps, '');
});

test('habitStatus detects non-veg quick-add labels (chicken and eggs) on veg days', () => {
  const thu = '2026-12-31'; // Thursday
  const sat = '2027-01-02'; // Saturday
  const state = defaultState();
  state.settings.thursdayVeg = true;
  state.mealLogs[thu] = { eaten: {}, extras: [{ label: 'Chicken 150g' }], water: 0, flags: {} };
  state.mealLogs[sat] = { eaten: {}, extras: [{ label: '3 egg whites' }], water: 0, flags: {} };

  assert.equal(habitStatus(thu, state).status.thu_veg, false);
  assert.equal(habitStatus(sat, state).status.sat_veg, false);

  state.mealLogs[sat] = { eaten: {}, extras: [{ label: 'Tofu 150g' }], water: 0, flags: {} };
  assert.equal(habitStatus(sat, state).status.sat_veg, true);
});
