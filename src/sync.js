// ============================================================
// sync.js - end-to-end encrypted cross-device sync.
// Your passphrase never leaves the device.
//
// v2 protocol (default):
//   - Master key : PBKDF2-HMAC-SHA256 (600,000 iterations, salt "acp-sync-master|v2")
//   - Subkeys via HKDF-SHA256 (salt "acp-hkdf|v2"):
//       * syncId    : "v2-" + 40-hex (info "backup-id")
//       * key       : AES-256-GCM   (info "backup-enc", AAD "acp-backup|v2|<syncId>")
//       * healthId  : "v2-" + 40-hex (info "health-id")
//       * healthKey : AES-256-GCM   (info "health-enc", AAD "acp-health|v2|<healthId>|<day>")
//
// Legacy v1 backups (SHA-256 IDs + PBKDF2 120,000 iterations, no AAD) remain
// readable as a transparent fallback and upgrade to v2 on the next push.
// The Cloudflare Worker only ever sees opaque ciphertext.
// ============================================================
import { LOCAL_ONLY_SETTINGS } from './syncMerge.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

export const V2_PREFIX = 'v2.';
export const V2_ITERATIONS = 600000;
const V2_MASTER_SALT = enc.encode('acp-sync-master|v2');
const V2_HKDF_SALT = enc.encode('acp-hkdf|v2');
const V1_ITERATIONS = 120000;
const V1_SALT = enc.encode('acp-sync-enc|v1');

const v2Cache = new Map();
const v1Cache = new Map();

function remember(cache, key, promise) {
  if (cache.size >= 4) cache.clear();
  cache.set(key, promise);
  promise.catch(() => { if (cache.get(key) === promise) cache.delete(key); });
  return promise;
}

const bytesToHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return bytesToHex(buf);
}

// Strict plain https:// worker URL check: blocks cleartext http://, embedded
// credentials, query strings and fragments before any sync id is derived/sent.
export function normalizeSyncUrl(url) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { throw new Error('Sync URL must start with https://'); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Sync URL must be a plain https:// address');
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${path}`;
}

export function isValidSyncUrl(url) {
  try { normalizeSyncUrl(url); return true; } catch { return false; }
}

export const backupAad = (syncId) => `acp-backup|v2|${syncId}`;
export const healthAad = (healthId, day) => `acp-health|v2|${healthId}|${day}`;

// Legacy v1 derivation for transparent read fallback during v1 -> v2 migration.
export function deriveLegacySync(passphrase) {
  const cached = v1Cache.get(passphrase);
  if (cached) return cached;
  const pending = (async () => {
    const syncId = (await sha256Hex(`${passphrase}|acp-sync-id|v1`)).slice(0, 40);
    const healthId = (await sha256Hex(`${passphrase}|acp-health-id|v1`)).slice(0, 40);
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: V1_SALT, iterations: V1_ITERATIONS, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    return { version: 1, syncId, healthId, key };
  })();
  return remember(v1Cache, passphrase, pending);
}

// Derive hardened v2 IDs and domain-separated AES-256-GCM keys via PBKDF2 + HKDF.
export function deriveSync(passphrase) {
  const cached = v2Cache.get(passphrase);
  if (cached) return cached;
  const pending = (async () => {
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveBits']);
    const masterBits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: V2_MASTER_SALT, iterations: V2_ITERATIONS, hash: 'SHA-256' },
      baseKey,
      256,
    );
    const hkdfKey = await crypto.subtle.importKey('raw', masterBits, 'HKDF', false, ['deriveBits', 'deriveKey']);
    const deriveId = async (info) => {
      const bits = await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: V2_HKDF_SALT, info: enc.encode(info) },
        hkdfKey,
        160,
      );
      return `v2-${bytesToHex(bits)}`;
    };
    const deriveAes = (info) => crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: V2_HKDF_SALT, info: enc.encode(info) },
      hkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const [syncId, healthId, key, healthKey] = await Promise.all([
      deriveId('backup-id'),
      deriveId('health-id'),
      deriveAes('backup-enc'),
      deriveAes('health-enc'),
    ]);
    return {
      version: 2,
      syncId,
      key,
      healthId,
      healthKey,
      backupAad: backupAad(syncId),
      healthAad: (day) => healthAad(healthId, day),
      legacy: () => deriveLegacySync(passphrase),
    };
  })();
  return remember(v2Cache, passphrase, pending);
}

const toB64 = (bytes) => { let s = ''; bytes.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const fromB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

export async function encryptJSON(key, obj, aad = null) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algo = aad ? { name: 'AES-GCM', iv, additionalData: enc.encode(aad) } : { name: 'AES-GCM', iv };
  const ct = new Uint8Array(await crypto.subtle.encrypt(algo, key, enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  const encoded = toB64(out);
  return aad ? `${V2_PREFIX}${encoded}` : encoded;
}

export async function decryptJSON(key, cipher, aad = null) {
  if (typeof cipher !== 'string') throw new Error('Invalid ciphertext');
  let payload = cipher;
  if (aad) {
    if (!cipher.startsWith(V2_PREFIX)) throw new Error('Unexpected ciphertext version');
    payload = cipher.slice(V2_PREFIX.length);
  } else if (cipher.startsWith(V2_PREFIX)) {
    throw new Error('Unexpected ciphertext version');
  }
  const raw = fromB64(payload);
  if (raw.length < 28) throw new Error('Truncated ciphertext');
  const iv = raw.slice(0, 12);
  const ct = raw.slice(12);
  const algo = aad ? { name: 'AES-GCM', iv, additionalData: enc.encode(aad) } : { name: 'AES-GCM', iv };
  const pt = await crypto.subtle.decrypt(algo, key, ct);
  return JSON.parse(dec.decode(pt));
}

async function fetchRecord(base, id, signal) {
  const res = await fetch(`${base}/sync/${id}`, { cache: 'no-store', redirect: 'error', signal });
  if (!res.ok) throw new Error(`server ${res.status}`);
  return res.json();
}

// returns { state, updatedAt, version } or null if nothing stored yet.
// checks v2 first; when legacy is provided and v2 is empty, falls back to v1.
export async function pullRemote(url, syncId, key, legacy = null, signal = AbortSignal.timeout(15000)) {
  const base = normalizeSyncUrl(url);
  const data = await fetchRecord(base, syncId, signal);
  if (data && data.cipher) {
    const aad = syncId.startsWith('v2-') ? backupAad(syncId) : null;
    const state = await decryptJSON(key, data.cipher, aad);
    return { state, updatedAt: data.updatedAt || 0, version: aad ? 2 : 1 };
  }
  if (legacy) {
    const v1 = typeof legacy === 'function' ? await legacy() : legacy;
    if (v1 && v1.syncId && v1.key) {
      const legacyData = await fetchRecord(base, v1.syncId, signal);
      if (legacyData && legacyData.cipher) {
        const state = await decryptJSON(v1.key, legacyData.cipher);
        return { state, updatedAt: legacyData.updatedAt || 0, version: 1 };
      }
    }
  }
  return null;
}

// Stable snapshot fingerprint ignoring _mergedAt metadata churn so idle
// foreground refreshes and post-push checks never trigger redundant writes.
export const stateFingerprint = (state) => JSON.stringify({ ...(state || {}), _mergedAt: 0 });

// Fingerprint of only the cloud-synced portion of state, ignoring device-local
// settings and device-only receipts so two devices with identical synced data
// match even when syncAuto / healthAuto / syncUrl differ.
export function syncedFingerprint(state) {
  const base = { ...(state || {}), _mergedAt: 0 };
  delete base.lastHealthSync;
  delete base.lastBackup;
  if (base.settings && typeof base.settings === 'object') {
    const settings = { ...base.settings };
    LOCAL_ONLY_SETTINGS.forEach((k) => { delete settings[k]; });
    base.settings = settings;
  }
  return JSON.stringify(base);
}

// Merge a remote snapshot without mutating state when only _mergedAt changed,
// preventing idle foreground refreshes from triggering redundant auto-pushes.
export function mergeRemoteIfChanged(local, remoteState, mergeFn) {
  const merged = mergeFn(local, remoteState);
  return stateFingerprint(local) === stateFingerprint(merged) ? local : merged;
}

// Reconcile a finished cloud push against the live React state without ever
// rolling back edits entered while the network round-trip was in flight.
export function reconcilePushedState(currentLocal, candidate, pushedNext, pulledRemoteState, mergeFn) {
  if (!pulledRemoteState) return currentLocal;
  if (stateFingerprint(candidate) === stateFingerprint(pushedNext)) return currentLocal;
  return mergeRemoteIfChanged(currentLocal, pulledRemoteState, mergeFn);
}

// encrypts + uploads the state, returns the updatedAt timestamp it wrote.
export async function pushRemote(url, syncId, key, state, expectedUpdatedAt = null) {
  const base = normalizeSyncUrl(url);
  const aad = syncId.startsWith('v2-') ? backupAad(syncId) : null;
  const cipher = await encryptJSON(key, state, aad);
  const updatedAt = Date.now();
  const res = await fetch(`${base}/sync/${syncId}`, {
    method: 'PUT',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updatedAt, cipher, expectedUpdatedAt }),
  });
  if (res.status === 409) {
    const error = new Error('cloud changed on another device');
    error.code = 'SYNC_CONFLICT';
    throw error;
  }
  if (!res.ok) throw new Error(`server ${res.status}`);
  return updatedAt;
}

// Deletes a stored cloud record (requires the hardened Worker DELETE route).
export async function deleteRemote(url, id, signal) {
  const base = normalizeSyncUrl(url);
  const res = await fetch(`${base}/sync/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (res.status === 405) {
    const error = new Error('Redeploy your Cloudflare Worker (cloudflare/) to enable cloud deletion.');
    error.code = 'DELETE_UNSUPPORTED';
    throw error;
  }
  if (!res.ok) throw new Error(`server ${res.status}`);
  return true;
}

export const canAutoPush = (settings, phase) => !!(
  settings && settings.syncAuto && isValidSyncUrl(settings.syncUrl) && ['hydrated', 'synced'].includes(phase)
);
