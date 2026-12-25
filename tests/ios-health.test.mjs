import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import worker from '../cloudflare/src/worker.js';
import { fetchHealthDays, healthPrefix } from '../src/healthPull.js';
import { deriveSync, encryptJSON } from '../src/sync.js';

const PASS = 'pässphrase with spaces ✓';
const SERVER = 'https://worker.test/';
const DAY = '2026-12-23';
const noSwift = process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0;

test('what the iPhone app encrypts is what the web app reads', { skip: noSwift && 'needs macOS with Swift' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recomp-ios-'));
  const original = globalThis.fetch;
  try {
    const { syncId, key } = await deriveSync(PASS);
    execFileSync('xcrun', ['swiftc', '-o', join(dir, 'driver'), 'ios/RecompHealth/HealthPayload.swift', 'tests/ios/main.swift']);
    const out = JSON.parse(execFileSync(join(dir, 'driver'), [PASS, SERVER, await encryptJSON(key, { any: 'backup' })]));

    assert.equal(out.backup, `https://worker.test/sync/${syncId}`);
    assert.equal(out.day, `${await healthPrefix(SERVER, PASS)}${DAY}`);
    assert.equal(out.text, `date=${DAY}&active=540.4&basal=1620&hrv=64.3&rhr=58&sleep=7.3&steps=9412.4`);
    assert.equal(out.opens, true);
    assert.equal(out.opensJunk, false);
    assert.equal(out.sleep, 4);
    assert.deepEqual(out.nights, { '1970-01-01': 0.25, '1970-01-02': 1.25 });
    assert.ok(!out.fingerprint.includes('steps='));
    assert.equal(out.sameTotals, true);
    assert.equal(out.changedTotals, true);
    assert.equal(out.differentAccount, true);
    assert.equal(out.insecure, true);
    assert.equal(out.uppercaseHttps, true);
    assert.equal(out.rejectsUserinfo, true);
    assert.equal(out.rejectsQuery, true);
    assert.equal(out.rejectsFragment, true);
    assert.equal(out.rejectsEmptyHost, true);
    assert.equal(out.dayKey, '2026-12-23');

    const values = new Map();
    const env = { ACP_SYNC: { get: async (k) => values.get(k) ?? null, put: async (k, v) => { values.set(k, v); } } };
    globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
    await fetch(out.day, { method: 'PUT', body: JSON.stringify({ cipher: out.cipher }) });
    const [day] = await fetchHealthDays(SERVER, PASS, [DAY]);
    assert.deepEqual(day.patch, { steps: '9412', activeCal: '540', basalCal: '1620', sleepH: '7.3', restingHR: '58', hrv: '64.3' });
  } finally {
    globalThis.fetch = original;
    rmSync(dir, { recursive: true, force: true });
  }
});
