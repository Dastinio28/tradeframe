/**
 * Create / list / revoke Tradeframe Pro redemption codes.
 * No npm install needed — pure Node (18+) with the built-in fetch + Web Crypto.
 *
 * Uses the same service account the Worker uses: worker/service-account.json
 * (created by setup/provision-sa.mjs). Override with --key <path> or the
 * GOOGLE_APPLICATION_CREDENTIALS env var.
 *
 *   node scripts/seed-codes.mjs create --plan unlimited --count 20
 *   node scripts/seed-codes.mjs create --plan month --days 30 --count 50 --max 1
 *   node scripts/seed-codes.mjs create --plan unlimited --count 1 --code LAUNCH-FRIENDS --max 999
 *   node scripts/seed-codes.mjs list
 *   node scripts/seed-codes.mjs revoke TF-8H3K-2P9Q
 *   node scripts/seed-codes.mjs enable TF-8H3K-2P9Q
 *
 * Code doc shape (collection `codes`, id = the code, upper-case):
 *   plan            "unlimited" | "month"
 *   durationDays    number (month plans only)
 *   maxRedemptions  number
 *   redeemedBy      string[]   (Firebase uids)
 *   redeemCount     number
 *   disabled        boolean
 *   expiresAt       ISO string | null
 *   createdAt       ISO string
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const enc = new TextEncoder();

/* ── args ─────────────────────────────────────────────────────────────── */
const argv = process.argv.slice(2);
const cmd = argv[0];
function opt(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
}
function flag(name) {
  return argv.includes('--' + name);
}

const KEY_PATH =
  opt('key') || process.env.GOOGLE_APPLICATION_CREDENTIALS || resolve(ROOT, 'worker/service-account.json');

let SA;
try {
  SA = JSON.parse(readFileSync(KEY_PATH, 'utf8'));
} catch {
  console.error(`✗ Cannot read service account key at:\n  ${KEY_PATH}\n  Run  node setup/provision-sa.mjs  first, or pass --key <path>.`);
  process.exit(1);
}
const PID = SA.project_id;
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PID}/databases/(default)/documents`;

/* ── auth: service account JWT -> OAuth2 access token ─────────────────── */
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pemToPkcs8(pem) {
  const b = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Buffer.from(b, 'base64');
}
async function accessToken() {
  const iat = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({
      iss: SA.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600,
    }),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(SA.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claim}`));
  const assertion = `${header}.${claim}.${b64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error('token: ' + JSON.stringify(j));
  return j.access_token;
}

/* ── tiny Firestore REST ─────────────────────────────────────────────── */
function toVal(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toVal) } };
  return { stringValue: String(v) };
}
function fromVal(v) {
  if (!v) return undefined;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromVal);
  return undefined;
}
async function fsPatch(at, id, obj) {
  const fields = {};
  for (const k of Object.keys(obj)) fields[k] = toVal(obj[k]);
  const mask = Object.keys(obj).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const res = await fetch(`${FS_BASE}/codes/${encodeURIComponent(id)}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error('patch ' + id + ': ' + JSON.stringify(await res.json()));
}
async function fsGet(at, id) {
  const res = await fetch(`${FS_BASE}/codes/${encodeURIComponent(id)}`, {
    headers: { Authorization: 'Bearer ' + at },
  });
  if (res.status === 404) return null;
  const b = await res.json();
  const out = {};
  for (const k of Object.keys(b.fields || {})) out[k] = fromVal(b.fields[k]);
  return out;
}
async function fsList(at) {
  const rows = [];
  let pageToken = '';
  do {
    const u = new URL(`${FS_BASE}/codes`);
    u.searchParams.set('pageSize', '300');
    if (pageToken) u.searchParams.set('pageToken', pageToken);
    const res = await fetch(u, { headers: { Authorization: 'Bearer ' + at } });
    const b = await res.json();
    for (const d of b.documents || []) {
      const o = { code: d.name.split('/').pop() };
      for (const k of Object.keys(d.fields || {})) o[k] = fromVal(d.fields[k]);
      rows.push(o);
    }
    pageToken = b.nextPageToken || '';
  } while (pageToken);
  return rows;
}

/* ── code generator ─────────────────────────────────────────────────── */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I,L,O,0,1
function randToken(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) s += '-';
    s += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `${prefix}-${s}`;
}

/* ── commands ───────────────────────────────────────────────────────── */
async function main() {
  const at = await accessToken();

  if (cmd === 'create') {
    const plan = opt('plan', 'unlimited');
    if (plan !== 'unlimited' && plan !== 'month') throw new Error('--plan must be unlimited or month');
    const count = Number(opt('count', '1'));
    const max = Number(opt('max', '1'));
    const days = Number(opt('days', '30'));
    const prefix = (opt('prefix', 'TF') || 'TF').toUpperCase();
    const fixed = opt('code');
    const expires = opt('expires'); // YYYY-MM-DD
    const expiresAt = expires ? new Date(expires + 'T23:59:59Z').toISOString() : null;

    const made = [];
    for (let i = 0; i < count; i++) {
      const code = (fixed ? fixed : randToken(prefix)).toUpperCase();
      const doc = {
        plan,
        maxRedemptions: max,
        redeemedBy: [],
        redeemCount: 0,
        disabled: false,
        expiresAt,
        createdAt: new Date().toISOString(),
      };
      if (plan === 'month') doc.durationDays = days;
      await fsPatch(at, code, doc);
      made.push(code);
      if (fixed) break;
    }
    console.log(`✓ Created ${made.length} code(s)  plan=${plan}${plan === 'month' ? ` days=${days}` : ''} max=${max}${expiresAt ? ` expires=${expiresAt.slice(0, 10)}` : ''}\n`);
    made.forEach((c) => console.log('  ' + c));
    return;
  }

  if (cmd === 'list') {
    const rows = (await fsList(at)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (!rows.length) return console.log('(no codes yet)');
    for (const r of rows) {
      const used = `${r.redeemCount || (r.redeemedBy || []).length}/${r.maxRedemptions || 1}`;
      const state = r.disabled ? 'DISABLED' : 'active';
      const exp = r.expiresAt ? ` exp ${String(r.expiresAt).slice(0, 10)}` : '';
      const pl = r.plan === 'month' ? `month ${r.durationDays || 30}d` : 'unlimited';
      console.log(`  ${r.code.padEnd(16)}  ${pl.padEnd(12)}  used ${used.padEnd(7)}  ${state}${exp}`);
    }
    return;
  }

  if (cmd === 'revoke' || cmd === 'enable') {
    const code = (argv[1] || '').toUpperCase();
    if (!code) throw new Error('usage: seed-codes.mjs ' + cmd + ' <CODE>');
    const cur = await fsGet(at, code);
    if (!cur) throw new Error('code not found: ' + code);
    await fsPatch(at, code, { disabled: cmd === 'revoke' });
    console.log(`✓ ${code} is now ${cmd === 'revoke' ? 'DISABLED' : 'active'}`);
    return;
  }

  console.log(`Tradeframe codes\n
  node scripts/seed-codes.mjs create --plan unlimited --count 20
  node scripts/seed-codes.mjs create --plan month --days 30 --count 50 --max 1
  node scripts/seed-codes.mjs create --code LAUNCH --plan unlimited --max 999
  node scripts/seed-codes.mjs list
  node scripts/seed-codes.mjs revoke <CODE>
  node scripts/seed-codes.mjs enable <CODE>`);
}

main().catch((e) => {
  console.error('✗ ' + (e.message || e));
  process.exit(1);
});
