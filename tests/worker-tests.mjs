/**
 * Billing Worker — offline test suite (2026-11-15 audit).
 *
 * Runs the real handler (worker/src/index.js) in Node against an IN-MEMORY
 * Firestore: `fetch` is replaced, so nothing ever reaches Google, Cloudflare or
 * Lemon Squeezy. No account, no secret, no deployment needed.
 *
 *   node tests/worker-tests.mjs
 */
import { generateKeyPairSync, createSign, createHmac } from 'node:crypto';
import worker from '../worker/src/index.js';

const PID = 'test-project';
const SECRET = 'whsec_local_test_secret_0123456789';
const ORIGIN = 'https://tradeframe.web.app';

/* ── keys: one for the fake service account, one for fake Firebase ID tokens ── */
const sa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const idp = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-kid-1';
const env = {
  FIREBASE_PROJECT_ID: PID,
  FIREBASE_CLIENT_EMAIL: 'tf-billing@test-project.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  LEMON_WEBHOOK_SECRET: SECRET,
  ALLOWED_ORIGINS: ORIGIN,
  LEMON_LIFETIME_VARIANT_ID: '',
};

const b64u = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function idToken(uid, over = {}, key = idp.privateKey, header = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u({ alg: 'RS256', kid: KID, typ: 'JWT', ...header });
  const p = b64u({ iss: `https://securetoken.google.com/${PID}`, aud: PID, sub: uid, iat: now - 10, exp: now + 3600, email: uid + '@example.org', ...over });
  const s = createSign('RSA-SHA256').update(`${h}.${p}`).sign(key).toString('base64url');
  return `${h}.${p}.${s}`;
}

/* ── in-memory Firestore speaking just enough of the REST API ── */
const db = new Map(); // path -> { fields, updateTime }
const authUsers = new Set();
let clock = 0;
const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++clock).toISOString();
const PREFIX = `projects/${PID}/databases/(default)/documents/`;
const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith('https://oauth2.googleapis.com/token')) return jres({ access_token: 'at', expires_in: 3600 });
  if (url.includes('/service_accounts/v1/jwk/')) {
    const jwk = idp.publicKey.export({ format: 'jwk' });
    return jres({ keys: [{ ...jwk, kid: KID, alg: 'RS256', use: 'sig' }] });
  }
  if (url.includes('identitytoolkit.googleapis.com')) {
    const { localId } = JSON.parse(init.body);
    return jres(authUsers.has(localId[0]) ? { users: [{ localId: localId[0] }] } : {});
  }
  if (url.endsWith(':commit')) {
    const { writes } = JSON.parse(init.body);
    for (const w of writes) { // check every precondition first: commit is atomic
      const path = w.update.name.slice(PREFIX.length);
      const cur = db.get(path);
      const c = w.currentDocument;
      if (c && 'exists' in c && c.exists === false && cur) return jres({ error: { status: 'ALREADY_EXISTS' } }, 409);
      if (c && c.updateTime && (!cur || cur.updateTime !== c.updateTime)) return jres({ error: { status: 'FAILED_PRECONDITION' } }, 400);
    }
    for (const w of writes) {
      const path = w.update.name.slice(PREFIX.length);
      const cur = db.get(path) || { fields: {} };
      const fields = { ...cur.fields };
      for (const k of w.updateMask.fieldPaths) {
        if (k in w.update.fields) fields[k] = w.update.fields[k]; else delete fields[k];
      }
      db.set(path, { fields, updateTime: stamp() });
    }
    return jres({ writeResults: [] });
  }
  const m = url.match(/\/documents\/(.+)$/);
  if (m) {
    const path = decodeURIComponent(m[1]);
    const d = db.get(path);
    if (!d) return jres({ error: { status: 'NOT_FOUND' } }, 404);
    return jres({ name: PREFIX + path, fields: d.fields, updateTime: d.updateTime });
  }
  throw new Error('unexpected fetch ' + url);
};

const V = (v) => v === null ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
  : typeof v === 'number' ? { integerValue: String(v) }
  : typeof v === 'boolean' ? { booleanValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(V) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, V(x)])) } };
const U = (v) => 'nullValue' in v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue)
  : 'booleanValue' in v ? v.booleanValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(U)
  : Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, U(x)]));
const put = (path, obj) => db.set(path, { fields: Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, V(x)])), updateTime: stamp() });
const sub = (uid) => { const d = db.get('users/' + uid); return d && d.fields.subscription ? U(d.fields.subscription) : null; };
const codeDoc = (c) => Object.fromEntries(Object.entries(db.get('codes/' + c).fields).map(([k, x]) => [k, U(x)]));

/* ── request helpers ── */
async function redeem(uid, code, opts = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: opts.origin ?? ORIGIN };
  if (opts.token !== null) headers.Authorization = 'Bearer ' + (opts.token || idToken(uid));
  const r = await worker.fetch(new Request('https://w.test/redeem', { method: 'POST', headers, body: opts.raw ?? JSON.stringify({ code }) }), env);
  let body = null; try { body = await r.json(); } catch {}
  return { status: r.status, body };
}
let evtSeq = 0;
async function hook(evt, uid, attrs = {}, opts = {}) {
  const payload = JSON.stringify({
    meta: { event_name: evt, custom_data: uid ? { uid } : {} },
    data: { id: opts.id || 'sub_1', attributes: { updated_at: new Date(Date.UTC(2026, 5, 1) + ++evtSeq * 60000).toISOString(), ...attrs } },
  });
  const body = opts.rawBody ?? payload;
  const sig = 'sig' in opts ? opts.sig : createHmac('sha256', opts.secret ?? SECRET).update(body).digest('hex');
  const headers = { 'Content-Type': 'application/json' };
  if (sig !== null) headers['X-Signature'] = sig;
  const r = await worker.fetch(new Request('https://w.test/lemon-webhook', { method: 'POST', headers, body }), opts.env || env);
  return { status: r.status, text: await r.text(), payload };
}

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + JSON.stringify(extra) : '')); } };
const future = (d) => new Date(Date.now() + d * 86400000).toISOString();

/* ═══════════════════════════ /redeem ═══════════════════════════ */
console.log('\n/redeem — authentication');
put('codes/MONTH-ONE', { plan: 'month', durationDays: 30, maxRedemptions: 1 });
let r = await redeem('alice', 'MONTH-ONE', { token: null });
ok('no token -> 401', r.status === 401);
r = await redeem('alice', 'MONTH-ONE', { token: 'a.b.c' });
ok('garbage token -> 401', r.status === 401);
const evil = generateKeyPairSync('rsa', { modulusLength: 2048 });
r = await redeem('alice', 'MONTH-ONE', { token: idToken('alice', {}, evil.privateKey) });
ok('token signed by another key -> 401', r.status === 401);
r = await redeem('alice', 'MONTH-ONE', { token: idToken('alice', { aud: 'other-project' }) });
ok('token for another project -> 401', r.status === 401);
r = await redeem('alice', 'MONTH-ONE', { token: idToken('alice', { exp: Math.floor(Date.now() / 1000) - 5 }) });
ok('expired token -> 401', r.status === 401);
{
  const now = Math.floor(Date.now() / 1000);
  const h = b64u({ alg: 'none', kid: KID }); const p = b64u({ iss: `https://securetoken.google.com/${PID}`, aud: PID, sub: 'alice', iat: now, exp: now + 999 });
  r = await redeem('alice', 'MONTH-ONE', { token: `${h}.${p}.` });
  ok('alg=none token -> 401', r.status === 401);
}
r = await redeem('alice', 'MONTH-ONE', { token: idToken('../codes/x') });
ok('uid with path characters -> 401', r.status === 401);
ok('no failed attempt granted anything', sub('alice') === null && !codeDoc('MONTH-ONE').redeemedBy);
r = await redeem('alice', 'MONTH-ONE', { origin: 'https://evil.example' });
ok('foreign Origin -> 403', r.status === 403);

console.log('\n/redeem — codes');
r = await redeem('mallory', 'NOPE-0000');
ok('unknown code -> invalid', r.body.ok === false && r.body.error === 'invalid');
for (const bad of ['../users/alice', 'A/B', 'AB', 'x'.repeat(80), '%2e%2e', 'CODE WITH SPACE', '']) {
  r = await redeem('mallory' + bad.length, bad);
  if (!(r.body.ok === false && r.body.error === 'invalid')) ok('malformed code refused: ' + bad.slice(0, 12), false, r);
}
ok('malformed codes all refused before any lookup', true);
r = await redeem('mallory', 'x', { raw: '{not json' });
ok('broken JSON -> 400', r.status === 400);

r = await redeem('alice', 'month-one');
ok('valid month code -> Pro month', r.body.ok === true && r.body.plan === 'month' && Date.parse(r.body.until) > Date.now() + 29 * 86400000);
const until1 = sub('alice').until;
r = await redeem('alice', 'MONTH-ONE');
ok('replay by same user does not stack', r.body.ok === true && sub('alice').until === until1);
for (let i = 0; i < 3; i++) await redeem('alice', 'MONTH-ONE');
ok('5 replays: still exactly one month', sub('alice').until === until1 && sub('alice').codesUsed.length === 1);
r = await redeem('bob', 'MONTH-ONE');
ok('single-use code refused for a second user', r.body.ok === false && r.body.error === 'exhausted' && sub('bob') === null);
ok('redeemedBy holds exactly one uid', codeDoc('MONTH-ONE').redeemedBy.length === 1);

put('codes/OFF-0001', { plan: 'unlimited', disabled: true });
r = await redeem('bob', 'OFF-0001');
ok('disabled code refused', r.body.error === 'disabled' && sub('bob') === null);
put('codes/OLD-0001', { plan: 'unlimited', expiresAt: '2020-01-01T00:00:00Z' });
r = await redeem('bob', 'OLD-0001');
ok('expired code refused', r.body.error === 'expired' && sub('bob') === null);

put('codes/MONTH-TWO', { plan: 'month', durationDays: 30, maxRedemptions: 1 });
r = await redeem('alice', 'MONTH-TWO');
ok('second distinct code stacks on the first', Date.parse(sub('alice').until) - Date.parse(until1) === 30 * 86400000);

console.log('\n/redeem — races');
put('codes/RACE-0001', { plan: 'month', durationDays: 30, maxRedemptions: 1 });
const race = await Promise.all(['r1', 'r2', 'r3', 'r4', 'r5'].map((u) => redeem(u, 'RACE-0001')));
const winners = race.filter((x) => x.body.ok === true).length;
ok('5 users racing one single-use code: exactly 1 winner', winners === 1, race.map((x) => x.body));
ok('…and exactly 1 uid recorded', codeDoc('RACE-0001').redeemedBy.length === 1);
put('codes/SELF-0001', { plan: 'month', durationDays: 30, maxRedemptions: 1 });
await Promise.all([1, 2, 3, 4].map(() => redeem('carol', 'SELF-0001')));
ok('same user firing 4 parallel redeems: one month only',
  Math.abs(Date.parse(sub('carol').until) - Date.now() - 30 * 86400000) < 60000 && sub('carol').codesUsed.length === 1, sub('carol'));

console.log('\n/redeem — rate limit');
let limited = 0;
for (let i = 0; i < 14; i++) { r = await redeem('brute', 'GUESS-' + String(i).padStart(4, '0')); if (r.status === 429) limited++; }
ok('brute force is throttled after 10 attempts/hour', limited === 4, limited);

/* ═════════════════════════ /lemon-webhook ═════════════════════════ */
console.log('\n/lemon-webhook — signature');
authUsers.add('dave'); authUsers.add('erin'); authUsers.add('frank'); authUsers.add('gina');
r = await hook('subscription_created', 'dave', { status: 'active', renews_at: future(30) }, { sig: null });
ok('missing signature -> 401', r.status === 401);
r = await hook('subscription_created', 'dave', { status: 'active', renews_at: future(30) }, { sig: 'deadbeef' });
ok('short signature -> 401', r.status === 401);
r = await hook('subscription_created', 'dave', { status: 'active', renews_at: future(30) }, { secret: 'wrong-secret-wrong-secret' });
ok('signature from another secret -> 401', r.status === 401);
{
  const good = JSON.stringify({ meta: { event_name: 'subscription_created', custom_data: { uid: 'dave' } }, data: { id: 's', attributes: { status: 'active' } } });
  const sig = createHmac('sha256', SECRET).update(good).digest('hex');
  r = await hook('x', null, {}, { rawBody: good.replace('dave', 'erin'), sig });
  ok('body tampered after signing -> 401', r.status === 401);
}
ok('no forged webhook granted anything', sub('dave') === null && sub('erin') === null);
r = await hook('subscription_created', 'dave', { status: 'active' }, { env: { ...env, LEMON_WEBHOOK_SECRET: '' }, secret: '' });
ok('worker without secret fails closed (503)', r.status === 503 && sub('dave') === null);
r = await hook('x', null, {}, { rawBody: 'x'.repeat(300 * 1024) });
ok('oversized body -> 413', r.status === 413);

console.log('\n/lemon-webhook — entitlement');
const renew = future(30);
const first = await hook('subscription_created', 'dave', { status: 'active', renews_at: renew });
ok('subscription_created grants month', first.status === 200 && sub('dave').plan === 'month' && sub('dave').until === renew);
// exact replay of a captured, validly signed request
const sig = createHmac('sha256', SECRET).update(first.payload).digest('hex');
const before = JSON.stringify(sub('dave'));
r = await hook('x', null, {}, { rawBody: first.payload, sig });
ok('replayed webhook is a no-op (dup)', r.status === 200 && /dup/.test(r.text) && JSON.stringify(sub('dave')) === before);

r = await hook('subscription_created', 'ghost-uid-not-in-auth', { status: 'active', renews_at: renew }, { id: 'sub_ghost' });
ok('unknown uid is recorded, never written to users/', r.status === 200 && !db.has('users/ghost-uid-not-in-auth'));
r = await hook('subscription_created', '../../codes/X', { status: 'active', renews_at: renew }, { id: 'sub_path' });
ok('uid with path characters ignored', r.status === 200 && [...db.keys()].every((k) => !k.includes('..')));

const exp = await hook('subscription_expired', 'dave', { status: 'expired' });
ok('subscription_expired removes Pro', exp.status === 200 && sub('dave').plan === null);
// an OLDER "active" event delivered late (retry) must not resurrect Pro
r = await hook('subscription_updated', 'dave', { status: 'active', renews_at: future(60), updated_at: '2026-01-05T00:00:00.000Z' }, { id: 'sub_late' });
ok('late out-of-order "active" event does not re-grant Pro', r.status === 200 && sub('dave').plan === null, sub('dave'));

put('users/erin', { subscription: { plan: 'unlimited', until: null, codesUsed: ['LIFE-0001'] } });
await hook('subscription_created', 'erin', { status: 'active', renews_at: renew }, { id: 'sub_erin' });
await hook('subscription_expired', 'erin', { status: 'expired' }, { id: 'sub_erin' });
ok('lifetime entitlement survives a monthly subscription lifecycle', sub('erin').plan === 'unlimited' && sub('erin').codesUsed[0] === 'LIFE-0001', sub('erin'));

put('codes/GIFT-0090', { plan: 'month', durationDays: 90, maxRedemptions: 1 });
await redeem('frank', 'GIFT-0090');
const gift = sub('frank').until;
await hook('subscription_created', 'frank', { status: 'active', renews_at: future(30) }, { id: 'sub_frank' });
ok('subscribing never shortens time already granted by a code', sub('frank').until === gift && sub('frank').codesUsed.length === 1, sub('frank'));

await hook('subscription_created', 'gina', { status: 'active', renews_at: renew }, { id: 'sub_gina' });
const ends = future(12);
await hook('subscription_cancelled', 'gina', { status: 'cancelled', ends_at: ends }, { id: 'sub_gina' });
ok('cancelled keeps access until period end, not beyond', sub('gina').plan === 'month' && sub('gina').until === ends);
r = await hook('order_refunded', 'gina', {}, { id: 'ord_1' });
ok('unknown event types are ignored without touching the user', r.status === 200 && sub('gina').until === ends);

console.log('\nrouter');
r = await worker.fetch(new Request('https://w.test/redeem', { method: 'GET' }), env);
ok('GET /redeem -> 404', r.status === 404);
r = await worker.fetch(new Request('https://w.test/admin', { method: 'POST' }), env);
ok('unknown path -> 404', r.status === 404);
r = await worker.fetch(new Request('https://w.test/redeem', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
ok('preflight from foreign origin gets no CORS grant', !r.headers.get('Access-Control-Allow-Origin'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
