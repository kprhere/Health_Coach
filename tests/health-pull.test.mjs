import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../cloudflare/src/worker.js';
import {
  applyHealthDays, AUTO_REFRESH_COOLDOWN_MS, canCollectHealth, deleteHealthDays, fetchHealthDays,
  fetchHealthReport, healthPrefix, isValidHealthUrl, shouldAutoRefresh,
} from '../src/healthPull.js';
import { deriveLegacySync, deriveSync, encryptJSON } from '../src/sync.js';
import { defaultState, mergeSyncedState, todayKey } from '../src/helpers.js';
import { stampChanges } from '../src/syncMerge.js';

const URL_ = 'https://worker.test/';
const DAY = '2026-12-23';

async function withWorker(run) {
  const values = new Map();
  const putOptions = new Map();
  const env = {
    ACP_SYNC: {
      get: async (k) => values.get(k) ?? null,
      put: async (k, v, opts) => { values.set(k, v); putOptions.set(k, opts); },
      delete: async (k) => { values.delete(k); },
    },
  };
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
  // Exactly what the iPhone's "Get Contents of URL" action sends (v2 health prefix).
  const phone = async (day, text) => fetch(`${await healthPrefix(URL_, 'pass phrase')}${day}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cipher: text }),
  });
  const phoneV2 = async (day, text, pass = 'pass phrase') => {
    const { healthId, healthKey, healthAad } = await deriveSync(pass);
    const cipher = await encryptJSON(healthKey, text, healthAad(day));
    return fetch(`https://worker.test/sync/${healthId}-${day}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cipher }),
    });
  };
  const phoneV1 = async (day, text, pass = 'pass phrase') => {
    const { healthId, key } = await deriveLegacySync(pass);
    const cipher = await encryptJSON(key, text);
    return fetch(`https://worker.test/sync/${healthId}-${day}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cipher }),
    });
  };
  try { await run({ phone, phoneV2, phoneV1, values, putOptions }); } finally { globalThis.fetch = original; }
}
const pull = (dates, options) => fetchHealthDays(URL_, 'pass phrase', dates, options);
const pullShortcut = (dates) => pull(dates, { allowPlaintext: true });

test('automatic collection defaults on when Cloud sync is configured and stays device-local', () => {
  assert.equal(defaultState().settings.healthAuto, true);
  assert.equal(defaultState().settings.healthShortcut, false);
  for (const enabled of [true, false]) {
    const local = defaultState();
    local.settings.healthAuto = enabled;
    local.settings.healthShortcut = !enabled;
    const remote = structuredClone(local);
    remote.settings.healthAuto = !enabled;
    remote.settings.healthShortcut = enabled;
    const merged = mergeSyncedState(local, stampChanges(local, remote));
    assert.equal(merged.settings.healthAuto, enabled);
    assert.equal(merged.settings.healthShortcut, !enabled);
  }
});

test('auto-refresh throttles passive wakeups and always allows forced retries', () => {
  const now = 1_000_000;
  assert.equal(shouldAutoRefresh(0, now, false), true);
  assert.equal(shouldAutoRefresh(now - 10_000, now, false), false);
  assert.equal(shouldAutoRefresh(now - AUTO_REFRESH_COOLDOWN_MS, now, false), true);
  assert.equal(shouldAutoRefresh(now - 1_000, now, true), true);
});

test('health collection waits for initial cloud hydration when auto-sync is enabled', () => {
  const base = { healthAuto: true, syncUrl: URL_, syncAuto: true };
  assert.equal(canCollectHealth(base, 'connecting'), false);
  assert.equal(canCollectHealth(base, 'restoring'), false);
  assert.equal(canCollectHealth(base, 'failed'), false);
  assert.equal(canCollectHealth(base, 'offline'), false);
  assert.equal(canCollectHealth(base, 'hydrated'), true);
  assert.equal(canCollectHealth(base, 'synced'), true);
  assert.equal(canCollectHealth({ ...base, syncAuto: false }, 'disabled'), true);
  assert.equal(canCollectHealth({ ...base, syncAuto: false, syncUrl: 'http://worker.test' }, 'disabled'), false);
});

test('a second device waits for cloud hydration so manual corrections are never overwritten on launch', () => withWorker(async ({ phoneV2 }) => {
  const now = Date.now();
  await phoneV2(DAY, `date=${DAY}&steps=5000&sleep=7.3`);

  // Device A imports 7.3h sleep, then user manually corrects it to 6h and pushes to cloud.
  const deviceAImported = stampChanges(defaultState(), applyHealthDays(defaultState(), await pull([DAY]), now - 3000), now - 3000);
  const deviceAEdited = structuredClone(deviceAImported);
  deviceAEdited.watchLogs[DAY].sleepH = '6';
  const cloudSnapshot = stampChanges(deviceAImported, deviceAEdited, now - 2000);

  // Device B launches with both syncAuto and healthAuto enabled.
  const deviceB = defaultState();
  deviceB.settings.syncUrl = URL_;
  deviceB.settings.syncAuto = true;
  deviceB.settings.healthAuto = true;
  assert.equal(canCollectHealth(deviceB.settings, 'restoring'), false);

  // Once cloud hydration completes, canCollectHealth unlocks and the health pull preserves 6h.
  const hydrated = mergeSyncedState(deviceB, cloudSnapshot);
  assert.equal(canCollectHealth(hydrated.settings, 'hydrated'), true);
  const afterHealth = applyHealthDays(hydrated, await pull([DAY]), now);
  assert.equal(afterHealth.watchLogs[DAY].sleepH, '6');
  assert.equal(afterHealth.watchLogs[DAY].steps, '5000');
}));

test('unencrypted Shortcut uploads are rejected by default to prevent silent downgrade', () => withWorker(async ({ phone }) => {
  await phone(DAY, `date=${DAY}&steps=99999&sleep=1`);
  const defaultReport = await fetchHealthReport(URL_, 'pass phrase', [DAY]);
  assert.deepEqual(defaultReport.days, []);
  assert.equal(defaultReport.failed, 1);

  const optedIn = await fetchHealthReport(URL_, 'pass phrase', [DAY], { allowPlaintext: true });
  assert.equal(optedIn.failed, 0);
  assert.equal(optedIn.days[0].patch.steps, '99999');
}));

test('rejects insecure or malformed sync URLs and disables HTTP redirects', async () => {
  for (const bad of ['http://worker.test', 'https://user:pass@worker.test', 'https://worker.test?x=1', 'https://worker.test#frag', 'not-a-url']) {
    assert.equal(isValidHealthUrl(bad), false);
    await assert.rejects(() => healthPrefix(bad, 'pass phrase'));
    await assert.rejects(() => fetchHealthReport(bad, 'pass phrase', [DAY]));
  }
  const original = globalThis.fetch;
  let seenInit;
  try {
    globalThis.fetch = async (_input, init) => {
      seenInit = init;
      return new Response(JSON.stringify({ found: false }));
    };
    await fetchHealthReport('HTTPS://worker.test/base/', 'pass phrase', [DAY]);
    assert.equal(seenInit.redirect, 'error');
    assert.equal(seenInit.cache, 'no-store');
  } finally { globalThis.fetch = original; }
});

test('a missing field in a partial upload does not erase the previous reading used to protect corrections', () => withWorker(async ({ phone }) => {
  await phone(DAY, `date=${DAY}&steps=4000&sleep=7`);
  const state = applyHealthDays(defaultState(), await pullShortcut([DAY]));
  state.watchLogs[DAY].sleepH = '6';
  await phone(DAY, `date=${DAY}&steps=5000`);
  const partial = applyHealthDays(state, await pullShortcut([DAY]));
  assert.equal(applyHealthDays(partial, await pullShortcut([DAY])), partial);
  await phone(DAY, `date=${DAY}&steps=6000&sleep=7`);
  const restored = applyHealthDays(partial, await pullShortcut([DAY]));
  assert.equal(restored.watchLogs[DAY].sleepH, '6');
  assert.equal(restored.watchLogs[DAY].steps, '6000');
}));

test('invalid dates never fall back to today and malformed totals are ignored', () => withWorker(async ({ phone }) => {
  const today = todayKey();
  await phone(today, 'date=bad&steps=900');
  assert.deepEqual(await pullShortcut([today]), []);
  await phone(today, `date=${today}&steps=1,5&active=100-200&basal=999oops`);
  assert.deepEqual(await pullShortcut([today]), []);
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
  const next = applyHealthDays(defaultState(), await pullShortcut([DAY, '2026-12-22']), 1000);
  assert.equal(next.watchLogs[DAY].steps, '9412');
  assert.equal(next.watchLogs[DAY].activeCal, '540');
  assert.equal(next.watchLogs[DAY].basalCal, '1620');
  assert.equal(next.watchLogs['2026-12-22'], undefined);
  assert.deepEqual(next.lastHealthSync, { at: 1000, date: DAY, count: 3, fields: ['steps', 'activeCal', 'basalCal'] });
}));

test('the v2 health address uses HKDF separation and cannot collide with the encrypted backup', async () => {
  const { syncId } = await deriveSync('pass phrase');
  const prefix = await healthPrefix(URL_, 'pass phrase');
  assert.match(prefix, /^https:\/\/worker\.test\/sync\/v2-[0-9a-f]{40}-$/);
  assert.ok(!prefix.includes(syncId));
});

test('commas and units from Shortcuts are accepted, junk is not', () => withWorker(async ({ phone }) => {
  await phone(DAY, `date=${DAY}&steps=9,412 count&active=540 kcal&basal=`);
  const [day] = await pullShortcut([DAY]);
  assert.deepEqual(day.patch, { steps: '9412', activeCal: '540' });
  await phone(DAY, `date=${DAY}&steps=&active=none`);
  assert.deepEqual(await pullShortcut([DAY]), []);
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
  assert.deepEqual(await pullShortcut([DAY]), []);
}));

test('one failed day does not lose the others; a total failure is reported', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => (String(u).endsWith(DAY)
      ? new Response(JSON.stringify({ cipher: `date=${DAY}&steps=5` })) : new Response('', { status: 500 }));
    assert.equal((await pullShortcut([DAY, '2026-12-22'])).length, 1);
    const report = await fetchHealthReport(URL_, 'pass phrase', [DAY, '2026-12-22'], { allowPlaintext: true });
    assert.equal(report.failed, 1);
    assert.equal(report.days[0].patch.steps, '5');
    globalThis.fetch = async () => { throw new Error('offline'); };
    await assert.rejects(() => pull([DAY]));
  } finally { globalThis.fetch = original; }
});

test('an encrypted v2 upload is read, and the server never holds the numbers', () => withWorker(async ({ phoneV2, values }) => {
  await phoneV2(DAY, `date=${DAY}&steps=9412&sleep=7.3`);
  assert.ok(![...values.values()].join('').includes('9412'));
  const [day] = await pull([DAY]);
  assert.deepEqual(day.patch, { steps: '9412', sleepH: '7.3' });
}));

test('v2 AAD binds health ciphertext to both key purpose and date, and v1 fallback works seamlessly', () => withWorker(async ({ phone, phoneV1, phoneV2 }) => {
  const { key: backupKey, healthKey, healthAad } = await deriveSync('pass phrase');
  // Encrypting with backupKey (wrong HKDF subkey) fails to decrypt as a health day.
  const wrongPurposeCipher = await encryptJSON(backupKey, `date=${DAY}&steps=1234`, healthAad(DAY));
  await phone(DAY, wrongPurposeCipher);
  assert.equal((await fetchHealthReport(URL_, 'pass phrase', [DAY])).failed, 1);

  // Swapping a ciphertext encrypted for DAY into another date fails AES-GCM AAD.
  const otherDayCipher = await encryptJSON(healthKey, 'date=2026-12-22&steps=7777', healthAad('2026-12-22'));
  await phone(DAY, otherDayCipher);
  assert.equal((await fetchHealthReport(URL_, 'pass phrase', [DAY])).failed, 1);

  // Transparent v1 fallback reads legacy records when v2 slot is empty, then prefers v2 once uploaded.
  await phoneV1('2026-12-21', 'date=2026-12-21&steps=6100&sleep=7.1');
  const [legacyDay] = await pull(['2026-12-21']);
  assert.deepEqual(legacyDay.patch, { steps: '6100', sleepH: '7.1' });

  // Unencrypted plaintext planted in the v1 slot is also rejected unless allowPlaintext is true.
  const v1 = await deriveLegacySync('pass phrase');
  await fetch(`https://worker.test/sync/${v1.healthId}-2026-12-20`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cipher: 'date=2026-12-20&steps=88888' }),
  });
  assert.equal((await fetchHealthReport(URL_, 'pass phrase', ['2026-12-20'])).failed, 1);

  await phoneV2('2026-12-21', 'date=2026-12-21&steps=8200&sleep=7.4');
  const [upgradedDay] = await pull(['2026-12-21']);
  assert.deepEqual(upgradedDay.patch, { steps: '8200', sleepH: '7.4' });
}));

test('deleteHealthDays purges both v2 and legacy v1 cloud records', () => withWorker(async ({ phoneV1, phoneV2, values }) => {
  await phoneV1(DAY, `date=${DAY}&steps=5000`);
  await phoneV2(DAY, `date=${DAY}&steps=6000`);
  assert.equal(values.size, 2);

  await deleteHealthDays(URL_, 'pass phrase', [DAY]);
  assert.equal(values.size, 0);
  assert.deepEqual(await pull([DAY]), []);
}));

test('re-encrypting the same totals does not undo a manual correction', () => withWorker(async ({ phoneV2 }) => {
  const text = `date=${DAY}&steps=9412&sleep=7.3`;
  await phoneV2(DAY, text);
  const once = applyHealthDays(defaultState(), await pull([DAY]));
  once.watchLogs[DAY].sleepH = '6';
  await phoneV2(DAY, text);
  assert.equal(applyHealthDays(once, await pull([DAY])), once);
  // More steps later in the day must not bring the old sleep value back.
  await phoneV2(DAY, `date=${DAY}&steps=9900&sleep=7.3`);
  const later = applyHealthDays(once, await pull([DAY]));
  assert.equal(later.watchLogs[DAY].steps, '9900');
  assert.equal(later.watchLogs[DAY].sleepH, '6');
}));

test('a day encrypted with another passphrase is ignored', () => withWorker(async ({ phone }) => {
  const other = await deriveSync('someone else');
  await phone(DAY, await encryptJSON(other.healthKey, `date=${DAY}&steps=1`, other.healthAad(DAY)));
  assert.deepEqual(await pull([DAY, '2026-12-22']), []);
  const report = await fetchHealthReport(URL_, 'pass phrase', [DAY, '2026-12-22']);
  assert.equal(report.failed, 1);
}));
