import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../cloudflare/src/worker.js';
import { applyHealthDays, fetchHealthDays, fetchHealthReport, healthPrefix } from '../src/healthPull.js';
import { deriveSync, encryptJSON } from '../src/sync.js';
import { defaultState, mergeSyncedState, todayKey } from '../src/helpers.js';
import { stampChanges } from '../src/syncMerge.js';

const URL_ = 'https://worker.test/';
const DAY = '2026-12-23';

async function withWorker(run) {
  const values = new Map();
  const env = { ACP_SYNC: { get: async (k) => values.get(k) ?? null, put: async (k, v) => { values.set(k, v); } } };
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  // Exactly what the iPhone's "Get Contents of URL" action sends.
  const phone = async (day, text) => fetch(`${await healthPrefix(URL_, 'pass phrase')}${day}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cipher: text }),
  });
  try { await run({ phone, values }); } finally { globalThis.fetch = original; }
}
const pull = (dates) => fetchHealthDays(URL_, 'pass phrase', dates);

test('automatic collection stays opted in or out on this device after restoring another device', () => {
  for (const enabled of [true, false]) {
    const local = defaultState();
    local.settings.healthAuto = enabled;
    const remote = structuredClone(local);
    remote.settings.healthAuto = !enabled;
    assert.equal(mergeSyncedState(local, stampChanges(local, remote)).settings.healthAuto, enabled);
  }
});

test('a missing field in a partial upload does not erase the previous reading used to protect corrections', () => withWorker(async ({ phone }) => {
  await phone(DAY, `date=${DAY}&steps=4000&sleep=7`);
  const state = applyHealthDays(defaultState(), await pull([DAY]));
  state.watchLogs[DAY].sleepH = '6';
  await phone(DAY, `date=${DAY}&steps=5000`);
  const partial = applyHealthDays(state, await pull([DAY]));
  assert.equal(applyHealthDays(partial, await pull([DAY])), partial);
  await phone(DAY, `date=${DAY}&steps=6000&sleep=7`);
  const restored = applyHealthDays(partial, await pull([DAY]));
  assert.equal(restored.watchLogs[DAY].sleepH, '6');
  assert.equal(restored.watchLogs[DAY].steps, '6000');
}));

test('invalid dates never fall back to today and malformed totals are ignored', () => withWorker(async ({ phone }) => {
  const today = todayKey();
  await phone(today, 'date=bad&steps=900');
  assert.deepEqual(await pull([today]), []);
  await phone(today, `date=${today}&steps=1,5&active=100-200&basal=999oops`);
  assert.deepEqual(await pull([today]), []);
}));

test('merging a partial reading from a second device preserves newer corrections', () => {
  const now = Date.now();
  function upload(state, patch, at) {
    const raw = new URLSearchParams({ date: DAY, ...patch }).toString();
    return stampChanges(state, applyHealthDays(state, [{ date: DAY, raw, patch }], at), at);
  }
  const base = upload(defaultState(), { steps: '4000', sleepH: '7' }, now - 4000);
  const remote = upload(base, { steps: '5000' }, now - 3000);
  const local = upload(base, { steps: '6000', sleepH: '8' }, now - 2000);
  const edited = structuredClone(local);
  edited.watchLogs[DAY].sleepH = '6';
  const merged = mergeSyncedState(stampChanges(local, edited, now - 1000), remote);
  const latest = upload(merged, { steps: '7000', sleepH: '8' }, now);
  assert.equal(latest.watchLogs[DAY].sleepH, '6');
  assert.equal(latest.watchLogs[DAY].steps, '7000');
});

test('the iPhone can save a day through the worker as deployed and the app reads it', () => withWorker(async ({ phone }) => {
  const res = await phone(DAY, `date=${DAY}&steps=9412&active=540.37&basal=1620`);
  assert.equal(res.status, 200);
  const next = applyHealthDays(defaultState(), await pull([DAY, '2026-12-22']), 1000);
  assert.equal(next.watchLogs[DAY].steps, '9412');
  assert.equal(next.watchLogs[DAY].activeCal, '540');
  assert.equal(next.watchLogs[DAY].basalCal, '1620');
  assert.equal(next.watchLogs['2026-12-22'], undefined);
  assert.deepEqual(next.lastHealthSync, { at: 1000, date: DAY, count: 3, fields: ['steps', 'activeCal', 'basalCal'] });
}));

test('the health address cannot collide with, or reveal, the encrypted backup', async () => {
  const { syncId } = await deriveSync('pass phrase');
  const prefix = await healthPrefix(URL_, 'pass phrase');
  assert.match(prefix, /^https:\/\/worker\.test\/sync\/[0-9a-f]{40}-$/);
  assert.ok(!prefix.includes(syncId));
});

test('commas and units from Shortcuts are accepted, junk is not', () => withWorker(async ({ phone }) => {
  await phone(DAY, `date=${DAY}&steps=9,412 count&active=540 kcal&basal=`);
  const [day] = await pull([DAY]);
  assert.deepEqual(day.patch, { steps: '9412', activeCal: '540' });
  await phone(DAY, `date=${DAY}&steps=&active=none`);
  assert.deepEqual(await pull([DAY]), []);
}));

test('a partial or locked-phone reading never lowers a day total', () => {
  const state = defaultState();
  state.watchLogs[DAY] = { steps: '9000', sleepH: '7' };
  const next = applyHealthDays(state, [{ date: DAY, raw: 'x', patch: { steps: '0', activeCal: '100' } }]);
  assert.deepEqual({ ...next.watchLogs[DAY], autoRaw: undefined }, { steps: '9000', sleepH: '7', activeCal: '100', autoRaw: undefined });
});

test('the same upload is applied once, so a manual correction stays', () => {
  const day = { date: DAY, raw: 'a', patch: { steps: '9000' } };
  const once = applyHealthDays(defaultState(), [day]);
  once.watchLogs[DAY].steps = '8000';
  assert.equal(applyHealthDays(once, [day]), once);
});

test('an upload stored under the wrong day is ignored', () => withWorker(async ({ phone }) => {
  await phone(DAY, 'date=2026-12-20&steps=100');
  assert.deepEqual(await pull([DAY]), []);
}));

test('one failed day does not lose the others; a total failure is reported', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => (String(u).endsWith(DAY)
      ? new Response(JSON.stringify({ cipher: `date=${DAY}&steps=5` })) : new Response('', { status: 500 }));
    assert.equal((await pull([DAY, '2026-12-22'])).length, 1);
    const report = await fetchHealthReport(URL_, 'pass phrase', [DAY, '2026-12-22']);
    assert.equal(report.failed, 1);
    assert.equal(report.days[0].patch.steps, '5');
    globalThis.fetch = async () => { throw new Error('offline'); };
    await assert.rejects(() => pull([DAY]));
  } finally { globalThis.fetch = original; }
});

test('an encrypted upload is read, and the server never holds the numbers', () => withWorker(async ({ phone, values }) => {
  const { key } = await deriveSync('pass phrase');
  await phone(DAY, await encryptJSON(key, `date=${DAY}&steps=9412&sleep=7.3`));
  assert.ok(![...values.values()].join('').includes('9412'));
  const [day] = await pull([DAY]);
  assert.deepEqual(day.patch, { steps: '9412', sleepH: '7.3' });
}));

test('re-encrypting the same totals does not undo a manual correction', () => withWorker(async ({ phone }) => {
  const { key } = await deriveSync('pass phrase');
  const text = `date=${DAY}&steps=9412&sleep=7.3`;
  await phone(DAY, await encryptJSON(key, text));
  const once = applyHealthDays(defaultState(), await pull([DAY]));
  once.watchLogs[DAY].sleepH = '6';
  await phone(DAY, await encryptJSON(key, text));
  assert.equal(applyHealthDays(once, await pull([DAY])), once);
  // More steps later in the day must not bring the old sleep value back.
  await phone(DAY, await encryptJSON(key, `date=${DAY}&steps=9900&sleep=7.3`));
  const later = applyHealthDays(once, await pull([DAY]));
  assert.equal(later.watchLogs[DAY].steps, '9900');
  assert.equal(later.watchLogs[DAY].sleepH, '6');
}));

test('a day encrypted with another passphrase is ignored', () => withWorker(async ({ phone }) => {
  const { key } = await deriveSync('someone else');
  await phone(DAY, await encryptJSON(key, `date=${DAY}&steps=1`));
  assert.deepEqual(await pull([DAY, '2026-12-22']), []);
  const report = await fetchHealthReport(URL_, 'pass phrase', [DAY, '2026-12-22']);
  assert.equal(report.failed, 1);
}));
