// ============================================================
// healthPull.js - automatic steps and calories from Apple Health.
// A web app cannot read Apple Health, and a link opened by Shortcuts lands in
// Safari, whose storage is separate from the Home Screen app. So the iPhone
// saves each day's totals to the user's own sync worker and the app collects
// them when it opens. Two senders are supported:
//   - the Recomp Health iPhone app (ios/), which encrypts with the backup's key
//   - an Apple Shortcut, which cannot encrypt, so its totals are readable in
//     the user's own Cloudflare account
//
// It uses the worker's existing PUT /sync/:id with one id per day, so the
// worker needs no change. The id comes from the passphrase, is not guessable,
// and differs from the backup's id.
// ============================================================
import { parseHealthParams } from './helpers.js';
import { decryptJSON, deriveSync, sha256Hex } from './sync.js';

// These only grow during a day, so a lower reading is a partial one.
const DAY_TOTALS = ['steps', 'activeCal', 'basalCal'];

// Everything of the address except the date the Shortcut adds at the end.
export async function healthPrefix(url, passphrase) {
  const id = (await sha256Hex(`${passphrase}|acp-health-id|v1`)).slice(0, 40);
  return `${url.replace(/\/+$/, '')}/sync/${id}-`;
}

// Shortcuts may add thousands commas or a unit: "9,412 count" -> 9412.
function cleanNumbers(text) {
  const params = new URLSearchParams(text);
  for (const [key, value] of [...params]) {
    if (key === 'date') continue;
    const number = parseFloat(value.replace(/,/g, ''));
    if (Number.isFinite(number)) params.set(key, String(Math.round(number * 10) / 10)); else params.delete(key);
  }
  return params.toString();
}

// "date=2026-12-23&steps=9412" -> { date, patch }, or null if nothing is usable.
function parseDay(raw) {
  const parsed = parseHealthParams(cleanNumbers(raw));
  if (!parsed) return null;
  const patch = { ...parsed.patch };
  DAY_TOTALS.forEach((key) => { if (key in patch) patch[key] = String(Math.round(Number(patch[key]))); });
  return { date: parsed.date, patch };
}

// Returns [{ date, raw, patch }] for the days that have usable numbers.
// Throws only when no day at all could be read (offline, wrong address).
export async function fetchHealthDays(url, passphrase, dates) {
  const prefix = await healthPrefix(url, passphrase);
  const { key } = await deriveSync(passphrase);
  const results = await Promise.allSettled(dates.map(async (date) => {
    const res = await fetch(`${prefix}${date}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`server ${res.status}`);
    const { cipher } = await res.json();
    if (typeof cipher !== 'string') return null;
    // raw is always the readable text: ciphertext differs on every upload, so
    // comparing it would make old totals look new.
    let raw = cipher;
    if (!cipher.startsWith('date=')) {
      try { raw = String(await decryptJSON(key, cipher)); } catch { return null; }
    }
    const day = parseDay(raw);
    return day && day.date === date ? { ...day, raw } : null;
  }));
  if (results.every((r) => r.status === 'rejected')) throw results[0].reason;
  return results.map((r) => r.value).filter(Boolean);
}

// Merges uploads into the watch logs. Only values that changed since the last
// upload are applied, so a value the user corrects by hand stays until the
// phone sends a different one.
export function applyHealthDays(state, days, at = Date.now()) {
  const fresh = days.filter(({ date, raw }) => state.watchLogs?.[date]?.autoRaw !== raw);
  if (!fresh.length) return state;
  const watchLogs = { ...state.watchLogs };
  for (const { date, raw, patch } of fresh) {
    const old = watchLogs[date] || {};
    const seen = (old.autoRaw && parseDay(old.autoRaw)?.patch) || {};
    const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => seen[key] !== value));
    const next = { ...old, ...changed, autoRaw: raw };
    DAY_TOTALS.forEach((key) => { if (Number(old[key]) > Number(next[key])) next[key] = old[key]; });
    watchLogs[date] = next;
  }
  const newest = fresh.reduce((a, b) => (b.date > a.date ? b : a));
  const fields = Object.keys(newest.patch);
  return { ...state, watchLogs, lastHealthSync: { at, date: newest.date, count: fields.length, fields } };
}
