/**
 * Tradeframe billing Worker
 * ────────────────────────────────────────────────────────────────────────────
 * Runs on Cloudflare Workers (free plan, no credit card). It is the ONLY thing
 * allowed to write `users/{uid}.subscription` in Firestore — the security rules
 * reject that field from the browser, so Pro can never be self-granted.
 *
 *   POST /redeem          { code }            + Authorization: Bearer <Firebase ID token>
 *   POST /lemon-webhook   <Lemon Squeezy event>   (verified by X-Signature HMAC)
 *   GET  /                health check
 *
 * No npm dependencies: Firebase ID-token verification and the Google service
 * account JWT are done with the built-in Web Crypto API.
 *
 * Secrets  (wrangler secret put …):
 *   FIREBASE_CLIENT_EMAIL     from worker/service-account.json  → client_email
 *   FIREBASE_PRIVATE_KEY      from worker/service-account.json  → private_key
 *   LEMON_WEBHOOK_SECRET      Lemon Squeezy → Settings → Webhooks → signing secret
 * Vars  (wrangler.toml [vars]):
 *   FIREBASE_PROJECT_ID       mon-trading-journal
 *   ALLOWED_ORIGINS          comma list of allowed browser origins
 *   LEMON_LIFETIME_VARIANT_ID (optional) variant id of a one-time "lifetime" SKU
 */

// URL prefix for GET / PATCH / :commit requests.
const FS_BASE = (pid) =>
  `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents`;
// Bare resource name used INSIDE :commit write bodies (must start with "projects/").
const DOC_NAME = (pid, path) => `projects/${pid}/databases/(default)/documents/${path}`;

/* ── small helpers ───────────────────────────────────────────────────────── */

const enc = new TextEncoder();

function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlFromString(str) {
  return b64urlFromBytes(enc.encode(str));
}
function bytesFromB64url(b64) {
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function pemToArrayBuffer(pem) {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '');
  return bytesFromB64url(body.replace(/\+/g, '-').replace(/\//g, '_')).buffer;
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}
function corsHeaders(origin) {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
function allowedOrigin(env, origin) {
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

/* ── Google access token (service account → OAuth2, cached in isolate) ────── */

let _tokenCache = { value: null, exp: 0 };

async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (_tokenCache.value && _tokenCache.exp - 30 > now) return _tokenCache.value;

  const iat = now;
  const claim = {
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
    aud: 'https://oauth2.googleapis.com/token',
    iat,
    exp: iat + 3600,
  };
  const header = { alg: 'RS256', typ: 'JWT' };
  const signingInput = `${b64urlFromString(JSON.stringify(header))}.${b64urlFromString(JSON.stringify(claim))}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(signingInput)));
  const assertion = `${signingInput}.${b64urlFromBytes(sig)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const body = await res.json();
  if (!res.ok || !body.access_token) throw new Error('token exchange failed: ' + JSON.stringify(body));
  _tokenCache = { value: body.access_token, exp: now + (body.expires_in || 3600) };
  return body.access_token;
}

/* ── Firebase ID token verification (RS256 against Google JWKS) ───────────── */

let _jwksCache = { keys: null, exp: 0 };

async function firebaseJwks(force) {
  const now = Date.now();
  if (!force && _jwksCache.keys && _jwksCache.exp > now) return _jwksCache.keys;
  let res;
  try {
    res = await fetch(
      'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    );
  } catch (e) {
    if (_jwksCache.keys) return _jwksCache.keys; // serve last good map on network failure
    throw new Error('jwks fetch failed');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(body.keys)) {
    if (_jwksCache.keys) return _jwksCache.keys; // serve last good map on bad response
    throw new Error('jwks unavailable');
  }
  const map = {};
  for (const jwk of body.keys) map[jwk.kid] = jwk;
  // Respect cache-control if present, else 1h.
  const cc = res.headers.get('cache-control') || '';
  const m = cc.match(/max-age=(\d+)/);
  _jwksCache = { keys: map, exp: now + (m ? Number(m[1]) * 1000 : 3600_000) };
  return map;
}

async function verifyFirebaseToken(env, token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed');
  const header = JSON.parse(new TextDecoder().decode(bytesFromB64url(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(bytesFromB64url(parts[1])));

  if (header.alg !== 'RS256') throw new Error('bad alg');

  let jwks = await firebaseJwks();
  let jwk = jwks[header.kid];
  if (!jwk) {
    jwks = await firebaseJwks(true); // key may have rotated — refetch once, bypassing cache
    jwk = jwks[header.kid];
  }
  if (!jwk) throw new Error('unknown key');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    bytesFromB64url(parts[2]),
    enc.encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new Error('bad signature');

  const pid = env.FIREBASE_PROJECT_ID;
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== pid) throw new Error('bad aud');
  if (payload.iss !== `https://securetoken.google.com/${pid}`) throw new Error('bad iss');
  if (!payload.sub) throw new Error('no sub');
  // Numeric claims are required, not just compared: `undefined < now` is false,
  // so a token without `exp` would otherwise never expire.
  if (typeof payload.exp !== 'number' || typeof payload.iat !== 'number') throw new Error('bad claims');
  if (payload.exp < now) throw new Error('expired');
  if (payload.iat > now + 300) throw new Error('issued in future');
  if (typeof payload.auth_time === 'number' && payload.auth_time > now + 300) throw new Error('bad auth_time');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(payload.sub)) throw new Error('bad sub');
  return { uid: payload.sub, email: (payload.email || '').toLowerCase() };
}

/* ── Firestore REST value (de)serialisation ──────────────────────────────── */

function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const k of Object.keys(v)) fields[k] = toValue(v[k]);
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}
function fromValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(fromValue);
  if ('mapValue' in val) {
    const out = {};
    const f = val.mapValue.fields || {};
    for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
    return out;
  }
  return undefined;
}
function docToObj(doc) {
  const out = {};
  const f = (doc && doc.fields) || {};
  for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
  return out;
}

async function fsGet(env, at, path) {
  const res = await fetch(`${FS_BASE(env.FIREBASE_PROJECT_ID)}/${path}`, {
    headers: { Authorization: 'Bearer ' + at },
  });
  if (res.status === 404) return { exists: false };
  const body = await res.json();
  if (!res.ok) throw new Error('fsGet ' + path + ': ' + JSON.stringify(body));
  return { exists: true, obj: docToObj(body), updateTime: body.updateTime };
}

async function fsCommit(env, at, writes) {
  const res = await fetch(`${FS_BASE(env.FIREBASE_PROJECT_ID)}:commit`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

function updateWrite(env, path, obj, fieldPaths, precondUpdateTime) {
  const fields = {};
  for (const k of Object.keys(obj)) fields[k] = toValue(obj[k]);
  const w = {
    update: { name: DOC_NAME(env.FIREBASE_PROJECT_ID, path), fields },
    updateMask: { fieldPaths },
  };
  if (precondUpdateTime) w.currentDocument = { updateTime: precondUpdateTime };
  return w;
}

/* ── subscription shape helpers ─────────────────────────────────────────── */

function normSub(s) {
  s = s || {};
  const plan = s.plan === 'unlimited' || s.plan === 'month' ? s.plan : null;
  return {
    plan,
    until: s.until || null,
    codesUsed: Array.isArray(s.codesUsed) ? s.codesUsed.slice() : [],
    // Timestamp of the last payment event applied (webhook ordering guard).
    evtAt: typeof s.evtAt === 'string' ? s.evtAt : null,
  };
}
function isActive(sub) {
  if (!sub) return false;
  if (sub.plan === 'unlimited') return true;
  if (sub.plan === 'month' && sub.until) return Date.parse(sub.until) > Date.now();
  return false;
}

/* ── POST /redeem rate limiting (Firestore-backed, no KV/DO configured) ───── */

const REDEEM_RATE_LIMIT_MAX = 10;
const REDEEM_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

// Caps redeem attempts per uid so a valid-but-authenticated user can't brute
// force `codes/{code}` at network speed. Best-effort counter in Firestore —
// a lost race just lets one extra attempt through, which is fine for this.
async function checkRedeemRateLimit(env, at, uid) {
  const path = `redeemAttempts/${uid}`;
  const snap = await fsGet(env, at, path);
  const now = Date.now();
  let windowStart = now;
  let count = 0;
  if (snap.exists) {
    const w = Date.parse(snap.obj.windowStart || '');
    if (!Number.isNaN(w) && now - w < REDEEM_RATE_LIMIT_WINDOW_MS) {
      windowStart = w;
      count = Number(snap.obj.count || 0);
    }
  }
  if (count >= REDEEM_RATE_LIMIT_MAX) return false;
  await fsCommit(env, at, [
    updateWrite(
      env,
      path,
      { count: count + 1, windowStart: new Date(windowStart).toISOString() },
      ['count', 'windowStart'],
      snap.exists ? snap.updateTime : null,
    ),
  ]);
  return true;
}

/* ── POST /redeem ──────────────────────────────────────────────────────── */

async function handleRedeem(req, env, origin) {
  let uid, email;
  try {
    const auth = req.headers.get('Authorization') || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (!m) return json({ ok: false, error: 'auth' }, 401, origin);
    ({ uid, email } = await verifyFirebaseToken(env, m[1]));
  } catch (e) {
    // Never echo the verification failure back: it tells an attacker which of
    // signature / audience / expiry tripped. Keep it in the Worker log instead.
    console.log('redeem auth reject:', String(e.message || e));
    return json({ ok: false, error: 'auth' }, 401, origin);
  }

  const at = await getAccessToken(env);
  if (!(await checkRedeemRateLimit(env, at, uid))) {
    return json({ ok: false, error: 'rate-limited' }, 429, origin);
  }

  let code;
  try {
    if (Number(req.headers.get('Content-Length') || 0) > 4096) throw new Error('too large');
    const body = JSON.parse((await req.text()).slice(0, 4096));
    code = String(body.code || '').trim().toUpperCase();
  } catch {
    return json({ ok: false, error: 'bad-request' }, 400, origin);
  }
  // Strict charset: the code becomes a Firestore document id. Anything else
  // (slashes, dots, percent-escapes…) is refused before it reaches a path.
  if (!/^[A-Z0-9_-]{4,64}$/.test(code)) return json({ ok: false, error: 'invalid' }, 200, origin);

  for (let attempt = 0; attempt < 3; attempt++) {
    const codeSnap = await fsGet(env, at, `codes/${encodeURIComponent(code)}`);
    if (!codeSnap.exists) return json({ ok: false, error: 'invalid' }, 200, origin);
    const c = codeSnap.obj;

    if (c.disabled) return json({ ok: false, error: 'disabled' }, 200, origin);
    if (c.expiresAt && Date.parse(c.expiresAt) < Date.now())
      return json({ ok: false, error: 'expired' }, 200, origin);

    const redeemedBy = Array.isArray(c.redeemedBy) ? c.redeemedBy : [];
    const already = redeemedBy.includes(uid);
    const max = Number(c.maxRedemptions || 1);
    if (!already && redeemedBy.length >= max)
      return json({ ok: false, error: 'exhausted' }, 200, origin);

    // current subscription (for month stacking + codesUsed union)
    const userSnap = await fsGet(env, at, `users/${uid}`);
    const cur = normSub(userSnap.exists ? userSnap.obj.subscription : null);

    // Replay guard: this uid has already applied this code. Never stack it again
    // (a one-month code must not be re-POSTed N times to accumulate N months).
    if (cur.codesUsed.includes(code)) {
      return json(
        { ok: true, plan: cur.plan, until: cur.until, message: 'This code is already active on your account.' },
        200,
        origin,
      );
    }

    let next;
    if (c.plan === 'unlimited') {
      next = { plan: 'unlimited', until: null };
    } else {
      const days = Number(c.durationDays || 30);
      const base = cur.plan === 'month' && isActive(cur) ? Date.parse(cur.until) : Date.now();
      next = { plan: 'month', until: new Date(base + days * 86400000).toISOString() };
    }
    const codesUsed = cur.codesUsed.includes(code) ? cur.codesUsed : cur.codesUsed.concat(code);
    const subscription = { plan: next.plan, until: next.until, codesUsed };
    if (cur.evtAt) subscription.evtAt = cur.evtAt;

    // Optimistic lock on the user doc too: two concurrent redeems (or a redeem
    // racing a webhook) must not both stack on the same starting subscription.
    const userWrite = updateWrite(env, `users/${uid}`, { subscription }, ['subscription'], null);
    userWrite.currentDocument = userSnap.exists ? { updateTime: userSnap.updateTime } : { exists: false };
    const writes = [userWrite];
    if (!already) {
      writes.push(
        updateWrite(
          env,
          `codes/${encodeURIComponent(code)}`,
          { redeemedBy: redeemedBy.concat(uid), redeemCount: redeemedBy.length + 1 },
          ['redeemedBy', 'redeemCount'],
          codeSnap.updateTime, // optimistic lock — fails if another redeem raced
        ),
      );
    }

    const r = await fsCommit(env, at, writes);
    if (r.ok) {
      return json(
        { ok: true, plan: subscription.plan, until: subscription.until, message: '✓ Pro unlocked. Enjoy Tradeframe Pro.' },
        200,
        origin,
      );
    }
    // 400 with FAILED_PRECONDITION => the code doc changed under us; retry once.
    const failedPrecond = /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED/.test(JSON.stringify(r.body));
    if (!failedPrecond) {
      console.log('redeem commit failed:', JSON.stringify(r.body));
      return json({ ok: false, error: 'server' }, 502, origin);
    }
  }
  return json({ ok: false, error: 'busy' }, 409, origin);
}

/* ── POST /lemon-webhook ───────────────────────────────────────────────── */

const MAX_BODY_BYTES = 256 * 1024;

// Confirms `uid` (attacker-influenced — it comes from the checkout URL's
// custom_data) names a real Firebase Auth user before we trust it enough to
// grant entitlement. Fails OPEN on lookup error/missing permission: a
// transient Admin API hiccup must not silently drop a paying customer.
async function firebaseAuthUserExists(env, at, uid) {
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:lookup`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: [uid] }),
      },
    );
    if (!res.ok) return true;
    const body = await res.json().catch(() => ({}));
    return Array.isArray(body.users) && body.users.length > 0;
  } catch {
    return true;
  }
}

async function verifyLemonSignature(rawBytes, secret, headerSig) {
  if (!headerSig || !/^[0-9a-fA-F]{64}$/.test(headerSig.trim())) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBytes));
  let hex = '';
  for (const b of mac) hex += b.toString(16).padStart(2, '0');
  return timingSafeEqual(hex, headerSig.trim().toLowerCase());
}

async function handleLemonWebhook(req, env) {
  // Fail closed: never verify an HMAC with an empty/short key. A Worker deployed
  // without LEMON_WEBHOOK_SECRET must reject every webhook, not accept forged ones.
  if (!env.LEMON_WEBHOOK_SECRET || env.LEMON_WEBHOOK_SECRET.length < 16) {
    return new Response('webhook not configured', { status: 503 });
  }
  // HMAC is computed over the exact bytes received (never a re-encoded string),
  // and the body is size-capped before any work is done on it.
  if (Number(req.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) {
    return new Response('payload too large', { status: 413 });
  }
  const rawBytes = await req.arrayBuffer();
  if (rawBytes.byteLength > MAX_BODY_BYTES) return new Response('payload too large', { status: 413 });
  const sig = req.headers.get('X-Signature') || req.headers.get('x-signature');
  if (!(await verifyLemonSignature(rawBytes, env.LEMON_WEBHOOK_SECRET, sig))) {
    return new Response('bad signature', { status: 401 });
  }
  const raw = new TextDecoder().decode(rawBytes);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response('bad json', { status: 400 });
  }

  const evt = body?.meta?.event_name || 'unknown';
  const custom = body?.meta?.custom_data || {};
  const rawUid = custom.uid || custom.UID || '';
  // uid is attacker-influenced (it comes from the checkout URL). Only ever let a
  // well-formed Firebase uid reach a Firestore document path.
  let uid = /^[A-Za-z0-9_-]{1,128}$/.test(rawUid) ? rawUid : '';
  const attrs = body?.data?.attributes || {};
  const dataId = body?.data?.id || 'noid';
  // Firestore doc id — keep it to a safe charset (no ':' etc.). Fold in a payload
  // timestamp: data.id is constant across a subscription's life, so without this
  // every `subscription_updated` (renewals) would dedupe against the first one.
  const stamp = attrs.updated_at || attrs.renews_at || attrs.created_at || '';
  const eventId = `${dataId}_${evt}_${stamp}`.replace(/[^A-Za-z0-9_-]/g, '_');

  const at = await getAccessToken(env);

  const seen = await fsGet(env, at, `billingEvents/${encodeURIComponent(eventId)}`);
  if (seen.exists) return new Response('dup ok', { status: 200 });

  if (uid && !(await firebaseAuthUserExists(env, at, uid))) uid = '';

  async function record(status, extra) {
    await fsCommit(env, at, [
      updateWrite(
        env,
        `billingEvents/${encodeURIComponent(eventId)}`,
        { status, evt, uid: uid || null, at: new Date().toISOString(), ...(extra || {}) },
        ['status', 'evt', 'uid', 'at', ...Object.keys(extra || {})],
      ),
    ]);
  }

  if (!uid) {
    await record('no-uid', { email: (attrs.user_email || '').toLowerCase() || null });
    return new Response('accepted (no uid)', { status: 200 });
  }

  const variantId = String(
    attrs.variant_id || attrs.first_order_item?.variant_id || body?.data?.attributes?.first_order_item?.variant_id || '',
  );
  const isLifetime =
    env.LEMON_LIFETIME_VARIANT_ID && variantId && variantId === String(env.LEMON_LIFETIME_VARIANT_ID);

  let subscription = null; // null => don't touch
  const activeEvents = [
    'subscription_created',
    'subscription_updated',
    'subscription_resumed',
    'subscription_unpaused',
    'subscription_payment_success',
  ];
  if (evt === 'order_created' && isLifetime) {
    subscription = { plan: 'unlimited', until: null };
  } else if (activeEvents.includes(evt)) {
    const status = attrs.status || 'active';
    if (['active', 'on_trial', 'paused'].includes(status)) {
      if (isLifetime) subscription = { plan: 'unlimited', until: null };
      else {
        const until = attrs.renews_at || attrs.ends_at || new Date(Date.now() + 33 * 86400000).toISOString();
        subscription = { plan: 'month', until };
      }
    } else if (['expired', 'unpaid', 'cancelled'].includes(status)) {
      subscription = { plan: null, until: null };
    }
  } else if (evt === 'subscription_expired') {
    subscription = { plan: null, until: null };
  } else if (evt === 'subscription_cancelled') {
    // still entitled until period end
    subscription = { plan: 'month', until: attrs.ends_at || attrs.renews_at || new Date().toISOString() };
  }

  if (subscription) {
    const userSnap = await fsGet(env, at, `users/${uid}`);
    const cur = normSub(userSnap.exists ? userSnap.obj.subscription : null);

    // A lifetime entitlement (lifetime code, founder grant) is never downgraded
    // by a recurring-subscription event: cancelling a monthly plan bought on
    // top of it must not take the lifetime away.
    if (cur.plan === 'unlimited' && subscription.plan !== 'unlimited') {
      await record('kept-unlimited', {});
      return new Response('ok (lifetime kept)', { status: 200 });
    }
    // Ordering guard: Lemon Squeezy retries failed deliveries for days, so an
    // old "active" event can arrive after a newer "expired" one. Never apply an
    // event older than the last one applied to this user.
    const stampMs = Date.parse(stamp);
    if (cur.evtAt && !Number.isNaN(stampMs) && stampMs < Date.parse(cur.evtAt)) {
      await record('stale', {});
      return new Response('ok (stale)', { status: 200 });
    }
    // Never shorten time already granted (e.g. a redeemed code month that runs
    // past the billing period) while the plan stays active.
    let until = subscription.until;
    if (subscription.plan === 'month' && cur.plan === 'month' && isActive(cur)
        && activeEvents.includes(evt) && Date.parse(cur.until) > Date.parse(until)) {
      until = cur.until;
    }
    const merged = { plan: subscription.plan, until, codesUsed: cur.codesUsed };
    if (!Number.isNaN(stampMs)) merged.evtAt = new Date(stampMs).toISOString();
    else if (cur.evtAt) merged.evtAt = cur.evtAt;
    const uw = updateWrite(env, `users/${uid}`, { subscription: merged }, ['subscription']);
    uw.currentDocument = userSnap.exists ? { updateTime: userSnap.updateTime } : { exists: false };
    const w = await fsCommit(env, at, [uw]);
    if (!w.ok) {
      // Let Lemon Squeezy retry rather than swallow a lost entitlement — but
      // keep the Firestore error out of the HTTP body.
      console.log('webhook firestore write failed:', JSON.stringify(w.body));
      return new Response('firestore write failed', { status: 500 });
    }
    await record('applied', { plan: String(subscription.plan) });
  } else {
    await record('ignored', {});
  }
  return new Response('ok', { status: 200 });
}

/* ── router ────────────────────────────────────────────────────────────── */

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = allowedOrigin(env, req.headers.get('Origin'));

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin || '') });
    }
    if (url.pathname === '/' || url.pathname === '') {
      return new Response('Tradeframe billing worker — ok', { status: 200 });
    }
    if (url.pathname === '/redeem' && req.method === 'POST') {
      if (req.headers.get('Origin') && !origin) return json({ ok: false, error: 'origin' }, 403, null);
      try {
        return await handleRedeem(req, env, origin);
      } catch (e) {
        console.log('redeem error:', String(e.message || e));
        return json({ ok: false, error: 'server' }, 500, origin);
      }
    }
    if (url.pathname === '/lemon-webhook' && req.method === 'POST') {
      try {
        return await handleLemonWebhook(req, env);
      } catch (e) {
        console.log('webhook error:', String(e.message || e));
        return new Response('error', { status: 500 });
      }
    }
    return new Response('not found', { status: 404 });
  },
};
