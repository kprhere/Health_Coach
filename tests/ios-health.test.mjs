import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import worker from '../cloudflare/src/worker.js';
import { fetchHealthDays, fetchHealthReport, healthPrefix } from '../src/healthPull.js';
import { deriveLegacySync, deriveSync, encryptJSON } from '../src/sync.js';

const PASS = 'pässphrase with spaces ✓';
const SERVER = 'https://worker.test/';
const DAY = '2026-12-23';
const noSwift = process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0;

test('what the iPhone app encrypts (v2 + v1 fallback) is what the web app reads', { skip: noSwift && 'needs macOS with Swift' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recomp-ios-'));
  const original = globalThis.fetch;
  try {
    const v2 = await deriveSync(PASS);
    const v1 = await deriveLegacySync(PASS);
    const v2BackupCipher = await encryptJSON(v2.key, { any: 'backup-v2' }, v2.backupAad);
    const v1BackupCipher = await encryptJSON(v1.key, { any: 'backup-v1' });
    execFileSync('xcrun', ['swiftc', '-o', join(dir, 'driver'), 'ios/RecompHealth/HealthPayload.swift', 'tests/ios/main.swift']);
    const out = JSON.parse(execFileSync(join(dir, 'driver'), [PASS, SERVER, v2BackupCipher, v1BackupCipher]));

    assert.equal(out.backup, `https://worker.test/sync/${v2.syncId}`);
    assert.equal(out.legacyBackup, `https://worker.test/sync/${v1.syncId}`);
    assert.equal(out.day, `${await healthPrefix(SERVER, PASS)}${DAY}`);
    assert.ok(out.cipher.startsWith('v2.'));
    assert.equal(out.text, `date=${DAY}&active=540.4&basal=1620&hrv=64.3&rhr=58&sleep=7.3&steps=9412.4`);
    assert.equal(out.opensV2, true);
    assert.equal(out.v2RejectsV1, true);
    assert.equal(out.opensV1, true);
    assert.equal(out.v1RejectsV2, true);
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
    const putOpts = new Map();
    const env = {
      ACP_SYNC: {
        get: async (k) => values.get(k) ?? null,
        put: async (k, v, opts) => { values.set(k, v); putOpts.set(k, opts); },
        delete: async (k) => { values.delete(k); },
      },
    };
    globalThis.fetch = (input, init) => worker.fetch(new Request(input, init), env);
    await fetch(out.day, { method: 'PUT', body: JSON.stringify({ cipher: out.cipher }) });
    const [day] = await fetchHealthDays(SERVER, PASS, [DAY]);
    assert.deepEqual(day.patch, { steps: '9412', activeCal: '540', basalCal: '1620', sleepH: '7.3', restingHR: '58', hrv: '64.3' });
    assert.equal(putOpts.get(`${v2.healthId}-${DAY}`)?.expirationTtl, 14 * 86400);

    // Replaying the same v2 ciphertext under a different date fails AAD verification.
    await fetch(`${await healthPrefix(SERVER, PASS)}2026-12-24`, { method: 'PUT', body: JSON.stringify({ cipher: out.cipher }) });
    const replay = await fetchHealthReport(SERVER, PASS, ['2026-12-24']);
    assert.deepEqual(replay.days, []);
    assert.equal(replay.failed, 1);
  } finally {
    globalThis.fetch = original;
    rmSync(dir, { recursive: true, force: true });
  }
});
