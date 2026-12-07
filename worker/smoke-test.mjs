/**
 * Offline smoke test for the billing Worker — runs the real handler in Node
 * (it only uses Web-standard APIs) against the real Firestore, with a throwaway
 * uid that is deleted at the end. No Cloudflare account needed.
 *
 *   node worker/smoke-test.mjs
 *
 * Needs worker/service-account.json (setup/provision-sa.mjs).
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SA = JSON.parse(readFileSync(resolve(HERE, 'service-account.json'), 'utf8'));
const PID = SA.project_id;
const FS = `https://firestore.googleapis.com/v1/projects/${PID}/databases/(default)/documents`;
const TEST_UID = 'SMOKE_TEST_UID_DELETE_ME';
const WEBHOOK_SECRET = 'smoke-secret-123';

const env = {
  FIREBASE_PROJECT_ID: PID,
  FIREBASE_CLIENT_EMAIL: SA.client_email,
  FIREBASE_PRIVATE_KEY: SA.private_key,
  LEMON_WEBHOOK_SECRET: WEBHOOK_SECRET,
  ALLOWED_ORIGINS: 'https://tradeframe.web.app',
  LEMON_LIFETIME_VARIANT_ID: '',
};

const enc = new TextEncoder();
let pass = 0, fail = 0;
function ok(name, cond, extra) { (cond ? (pass++, console.log('  ✓ ' + name)) : (fail++, console.log('  ✗ ' + name + (extra ? '  ' + extra : '')))); }

async function hmacHex(raw, secret) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(raw)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// minimal SA-authed Firestore read/delete for assertions + cleanup
async function saToken() {
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const si = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: SA.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
  const key = await crypto.subtle.importKey('pkcs8', Buffer.from(SA.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64'), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(si))).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${si}.${sig}` }) });
  return (await r.json()).access_token;
}
async function fsGet(at, path) {
  const r = await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer ' + at } });
  return r.ok ? r.json() : null;
}
async function fsDelete(at, path) {
  await fetch(`${FS}/${path}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + at } });
}

async function run() {
  console.log('Billing Worker — smoke test\n');

  // 1. health
  let res = await worker.fetch(new Request('https://w/'), env);
  ok('GET / → 200', res.status === 200);

  // 2. redeem without a token → 401
  res = await worker.fetch(new Request('https://w/redeem', { method: 'POST', headers: { Origin: 'https://tradeframe.web.app', 'Content-Type': 'application/json' }, body: '{"code":"X"}' }), env);
  ok('POST /redeem no auth → 401', res.status === 401);

  // 3. redeem from a disallowed origin → 403
  res = await worker.fetch(new Request('https://w/redeem', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{"code":"X"}' }), env);
  ok('POST /redeem bad origin → 403', res.status === 403);

  // 4. webhook with a bad signature → 401
  res = await worker.fetch(new Request('https://w/lemon-webhook', { method: 'POST', headers: { 'X-Signature': 'deadbeef' }, body: '{}' }), env);
  ok('POST /lemon-webhook bad sig → 401', res.status === 401);

  // 5. webhook, valid signature, subscription_created → writes users/{uid}.subscription
  const renews = new Date(Date.now() + 30 * 86400000).toISOString();
  const payload = JSON.stringify({
    meta: { event_name: 'subscription_created', custom_data: { uid: TEST_UID } },
    data: { id: 'smoke-sub-1', attributes: { status: 'active', renews_at: renews, user_email: 'smoke@test.dev' } },
  });
  const sig = await hmacHex(payload, WEBHOOK_SECRET);
  res = await worker.fetch(new Request('https://w/lemon-webhook', { method: 'POST', headers: { 'X-Signature': sig }, body: payload }), env);
  ok('POST /lemon-webhook valid → 200', res.status === 200, 'got ' + res.status + ' ' + (await res.clone().text()));

  const at = await saToken();
  const userDoc = await fsGet(at, `users/${TEST_UID}`);
  const sub = userDoc?.fields?.subscription?.mapValue?.fields;
  ok('users/{uid}.subscription.plan == "month"', sub?.plan?.stringValue === 'month', JSON.stringify(sub));
  ok('users/{uid}.subscription.until set', !!sub?.until?.stringValue);

  // 6. same webhook again → idempotent "dup"
  res = await worker.fetch(new Request('https://w/lemon-webhook', { method: 'POST', headers: { 'X-Signature': sig }, body: payload }), env);
  const body6 = await res.text();
  ok('replayed webhook → 200 dup', res.status === 200 && /dup/.test(body6), body6);

  // 7. subscription_expired → clears the plan
  const p7 = JSON.stringify({ meta: { event_name: 'subscription_expired', custom_data: { uid: TEST_UID } }, data: { id: 'smoke-sub-1', attributes: { status: 'expired' } } });
  res = await worker.fetch(new Request('https://w/lemon-webhook', { method: 'POST', headers: { 'X-Signature': await hmacHex(p7, WEBHOOK_SECRET) }, body: p7 }), env);
  ok('POST /lemon-webhook expired → 200', res.status === 200);
  const userDoc2 = await fsGet(at, `users/${TEST_UID}`);
  const sub2 = userDoc2?.fields?.subscription?.mapValue?.fields;
  ok('subscription.plan cleared to null', 'nullValue' in (sub2?.plan || {}), JSON.stringify(sub2));

  // cleanup
  await fsDelete(at, `users/${TEST_UID}`);
  await fsDelete(at, `billingEvents/smoke-sub-1_subscription_created`);
  await fsDelete(at, `billingEvents/smoke-sub-1_subscription_expired`);
  console.log('\n  (cleaned up test docs)');

  console.log(`\n${fail ? '✗' : '✓'} ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error('harness error:', e); process.exit(1); });
