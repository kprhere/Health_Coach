// ============================================================
// healthPull.js - automatic steps and calories from Apple Health.
// A web app cannot read Apple Health, and a link opened by Shortcuts lands in
// Safari, whose storage is separate from the Home Screen app. So the iPhone
// saves each day's totals to the user's own sync worker and the app collects
// them when it opens. Two senders are supported:
//   - the Recomp Health iPhone app (ios/), which encrypts with v2 HKDF keys + AAD
//   - an Apple Shortcut, which cannot encrypt, so its totals are readable in
//     the user's own Cloudflare account (disabled unless explicitly opted in)
//
// It uses the worker's PUT/GET/DELETE /sync/:id with one id per day.
// The v2 id is derived via PBKDF2 (600k) + HKDF-SHA256 and differs from the
// backup's id; legacy v1 records remain readable during migration.
// ============================================================
import { parseHealthParams } from './helpers.js';
import {
  decryptJSON, deleteRemote, deriveSync, isValidSyncUrl, normalizeSyncUrl,
} from './sync.js';

// These only grow during a day, so a lower reading is a partial one.
const DAY_TOTALS = ['steps', 'activeCal', 'basalCal'];

export const normalizeHealthUrl = normalizeSyncUrl;
export const isValidHealthUrl = isValidSyncUrl;

// Wait for initial cloud hydration when Auto-sync is on, so an unhydrated
// device cannot overwrite a newer manual watch correction from another device.
export const canCollectHealth = (settings, syncPhase) => !!(
  settings && settings.healthAuto && isValidHealthUrl(settings.syncUrl)
  && (!settings.syncAuto || ['hydrated', 'synced'].includes(syncPhase))
);

// Passive wakeups (focus/visibility/pageshow/interval) respect a short cooldown
// so rapid tab switches do not spam the worker; forced checks (mount, online
// reconnect, manual Check now) always run immediately.
export const AUTO_REFRESH_COOLDOWN_MS = 60_000;
export const AUTO_REFRESH_INTERVAL_MS = 15 * 60 * 1000;
export const shouldAutoRefresh = (lastAt, now = Date.now(), force = false, minGapMs = AUTO_REFRESH_COOLDOWN_MS) => (
  Boolean(force) || !lastAt || (now - lastAt) >= minGapMs
);

// Everything of the address except the date the Shortcut adds at the end (v2 ID).
export async function healthPrefix(url, passphrase) {
  const base = normalizeHealthUrl(url);
  const { healthId } = await deriveSync(passphrase);
  return `${base}/sync/${healthId}-`;
}

// Shortcuts may add thousands commas or a unit: "9,412 count" -> 9412.
function cleanNumbers(text) {
  const params = new URLSearchParams(text);
  for (const [key, value] of [...params]) {
    if (key === 'date') continue;
    const match = value.trim().match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(?:counts?|steps?|kcal|cal|bpm|ms|hours?|h))?$/i);
    if (match) params.set(key, match[1].replace(/,/g, ''));
    else params.delete(key);
  }
  return params.toString();
}

// "date=2026-12-23&steps=9412" -> { date, patch }, or null if nothing is usable.
function parseDay(raw) {
  const parsed = parseHealthParams(cleanNumbers(raw));
  if (!parsed || new URLSearchParams(raw).get('date') !== parsed.date) return null;
  const patch = { ...parsed.patch };
  DAY_TOTALS.forEach((key) => { if (key in patch) patch[key] = String(Math.round(Number(patch[key]))); });
  return { date: parsed.date, patch };
}

async function decodeDayRecord(date, cipher, key, aad, allowPlaintext) {
  if (typeof cipher !== 'string') throw new Error('Missing Apple Health payload');
  // raw is always the readable text: ciphertext differs on every upload, so
  // comparing it would make old totals look new. Plaintext Shortcut payloads
  // are rejected unless explicitly opted in so they cannot silently downgrade
  // encrypted Recomp Health uploads.
  const raw = (allowPlaintext && cipher.startsWith('date=')) ? cipher : await decryptJSON(key, cipher, aad);
  if (typeof raw !== 'string') throw new Error('Invalid Apple Health payload');
  const day = parseDay(raw);
  if (!day || day.date !== date) throw new Error('Invalid Apple Health day');
  return { ...day, raw };
}

// Returns [{ date, raw, patch }] for the days that have usable numbers.
// Throws only when no day at all could be read (offline, wrong address).
export async function fetchHealthDays(url, passphrase, dates, options) {
  return (await fetchHealthReport(url, passphrase, dates, options)).days;
}

export async function fetchHealthReport(url, passphrase, dates, optionsOrSignal = {}) {
  const isSignal = optionsOrSignal && typeof optionsOrSignal.aborted === 'boolean';
  const signal = isSignal ? optionsOrSignal : (optionsOrSignal?.signal ?? AbortSignal.timeout(15000));
  const allowPlaintext = !isSignal && !!optionsOrSignal?.allowPlaintext;
  const base = normalizeHealthUrl(url);
  const { healthId, healthKey, healthAad, legacy } = await deriveSync(passphrase);
  let responses = 0;
  const results = await Promise.allSettled(dates.map(async (date) => {
    const res = await fetch(`${base}/sync/${healthId}-${date}`, { cache: 'no-store', redirect: 'error', signal });
    if (!res.ok) throw new Error(`server ${res.status}`);
    const { cipher, found } = await res.json();
    responses++;
    if (found !== false) {
      return decodeDayRecord(date, cipher, healthKey, healthAad(date), allowPlaintext);
    }
    // Transparent v1 read fallback for days uploaded before Recomp Health upgraded to v2.
    const v1 = await legacy();
    const v1Res = await fetch(`${base}/sync/${v1.healthId}-${date}`, { cache: 'no-store', redirect: 'error', signal });
    if (!v1Res.ok) throw new Error(`server ${v1Res.status}`);
    const v1Data = await v1Res.json();
    if (v1Data.found === false) return null;
    return decodeDayRecord(date, v1Data.cipher, v1.key, null, allowPlaintext);
  }));
  if (dates.length && !responses) throw results[0].reason;
  return {
    days: results.map((r) => r.value).filter(Boolean),
    failed: results.filter((r) => r.status === 'rejected').length,
  };
}

// Deletes both v2 and legacy v1 daily Apple Health records from the sync worker
// in small batches to stay friendly to WAF rate limits.
export async function deleteHealthDays(url, passphrase, dates, signal = AbortSignal.timeout(15000)) {
  const base = normalizeHealthUrl(url);
  const { healthId, legacy } = await deriveSync(passphrase);
  const v1 = await legacy();
  const ids = dates.flatMap((date) => [`${healthId}-${date}`, `${v1.healthId}-${date}`]);
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map((id) => deleteRemote(base, id, signal)));
  }
  return dates.length;
}

// Merges uploads into the watch logs. Only values that changed since the last
// upload are applied, so a value the user corrects by hand stays until the
// phone sends a different one.
export function applyHealthDays(state, days, at = Date.now()) {
  const watchLogs = { ...state.watchLogs };
  let newest;
  for (const { date, raw, patch } of days) {
    const old = watchLogs[date] || {};
    if (old.autoRaw === raw) continue;
    const seen = (old.autoRaw && parseDay(old.autoRaw)?.patch) || {};
    const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => seen[key] !== value));
    if (!Object.keys(changed).length) continue;
    // One field keeps the complete baseline together during cross-device merges.
    // A partial upload must not erase the previous reading for an omitted field.
    const autoRaw = new URLSearchParams({ date, ...seen, ...patch }).toString();
    const next = { ...old, ...changed, autoRaw };
    DAY_TOTALS.forEach((key) => { if (Number(old[key]) > Number(next[key])) next[key] = old[key]; });
    watchLogs[date] = next;
    if (!newest || date > newest.date) newest = { date, patch: changed };
  }
  if (!newest) return state;
  const fields = Object.keys(newest.patch);
  return { ...state, watchLogs, lastHealthSync: { at, date: newest.date, count: fields.length, fields } };
}
