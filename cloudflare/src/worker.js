// ============================================================
// acp-sync - a tiny Cloudflare Worker that stores ONE encrypted
// blob per sync id in Workers KV. It never sees your passphrase
// or your data: the app encrypts everything client-side, so KV
// only ever holds an opaque ciphertext.
//
//   GET    /sync/:id  -> { updatedAt, cipher }  (or { found:false })
//   PUT    /sync/:id  <- { updatedAt, cipher }  (<= 2 MB backup, <= 16 KB health day)
//   DELETE /sync/:id  -> { ok: true, deleted: true }
//
// :id is a 160-bit key-derived identifier (v2 PBKDF2+HKDF or legacy v1),
// so it is not guessable and reveals nothing about the passphrase.
// Daily Apple Health keys (*-YYYY-MM-DD) automatically expire after 14 days.
// ============================================================
const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const HEALTH_DAY_RE = /-(?:19|20)\d{2}-\d{2}-\d{2}$/;
const BACKUP_MAX_BYTES = 2_000_000;
const HEALTH_MAX_BYTES = 16_384;
const HEALTH_TTL_SECONDS = 14 * 86400; // 14 days (2x the 7-day collection window)

const encoder = new TextEncoder();

function resolveCors(request, env) {
  const configured = String(env?.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const origin = request.headers.get('Origin');
  const base = {
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
  if (!configured.length) {
    return { allowed: true, headers: { ...base, 'Access-Control-Allow-Origin': '*' } };
  }
  if (!origin) {
    // Non-browser clients (Recomp Health iOS app, Apple Shortcuts) omit Origin.
    return { allowed: true, headers: { ...base, Vary: 'Origin' } };
  }
  if (configured.includes(origin)) {
    return { allowed: true, headers: { ...base, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } };
  }
  return { allowed: false, headers: { ...base, Vary: 'Origin' } };
}

const json = (obj, headers, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...SECURITY_HEADERS, ...headers, 'Content-Type': 'application/json' },
  });

export default {
  async fetch(request, env) {
    const cors = resolveCors(request, env);
    if (!cors.allowed) return json({ error: 'forbidden origin' }, cors.headers, 403);
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...SECURITY_HEADERS, ...cors.headers } });

    const url = new URL(request.url);
    const match = url.pathname.match(/^\/sync\/([A-Za-z0-9_-]{16,128})$/);
    if (!match) return json({ error: 'not found' }, cors.headers, 404);
    const id = match[1];
    const isHealthDay = HEALTH_DAY_RE.test(id);

    try {
      if (request.method === 'GET') {
        const val = await env.ACP_SYNC.get(id);
        if (!val) return json({ found: false }, cors.headers);
        return new Response(val, {
          headers: { ...SECURITY_HEADERS, ...cors.headers, 'Content-Type': 'application/json' },
        });
      }

      if (request.method === 'PUT') {
        const maxBytes = isHealthDay ? HEALTH_MAX_BYTES : BACKUP_MAX_BYTES;
        const declaredLen = Number(request.headers.get('Content-Length'));
        if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
          return json({ error: 'payload too large' }, cors.headers, 413);
        }
        const body = await request.text();
        if (encoder.encode(body).byteLength > maxBytes) {
          return json({ error: 'payload too large' }, cors.headers, 413);
        }
        // basic shape check without trusting contents
        try {
          const parsed = JSON.parse(body);
          if (!parsed || typeof parsed.cipher !== 'string' || !parsed.cipher.length) {
            return json({ error: 'bad body' }, cors.headers, 400);
          }
          if (parsed.expectedUpdatedAt !== null && parsed.expectedUpdatedAt !== undefined) {
            if (typeof parsed.expectedUpdatedAt !== 'number' || !Number.isFinite(parsed.expectedUpdatedAt)) {
              return json({ error: 'bad expectedUpdatedAt' }, cors.headers, 400);
            }
            const currentRaw = await env.ACP_SYNC.get(id);
            let currentUpdatedAt = 0;
            if (currentRaw) {
              try { currentUpdatedAt = Number(JSON.parse(currentRaw).updatedAt) || 0; } catch { return json({ error: 'stored payload is invalid' }, cors.headers, 500); }
            }
            if (parsed.expectedUpdatedAt !== currentUpdatedAt) {
              return json({ error: 'conflict', currentUpdatedAt }, cors.headers, 409);
            }
          }
        } catch {
          return json({ error: 'bad json' }, cors.headers, 400);
        }
        if (isHealthDay) {
          await env.ACP_SYNC.put(id, body, { expirationTtl: HEALTH_TTL_SECONDS });
        } else {
          await env.ACP_SYNC.put(id, body);
        }
        return json({ ok: true, savedAt: Date.now() }, cors.headers);
      }

      if (request.method === 'DELETE') {
        await env.ACP_SYNC.delete(id);
        return json({ ok: true, deleted: true }, cors.headers);
      }
    } catch {
      return json({ error: 'storage unavailable' }, cors.headers, 502);
    }

    return json({ error: 'method not allowed' }, cors.headers, 405);
  },
};
