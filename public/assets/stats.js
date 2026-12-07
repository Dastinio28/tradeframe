/* Tradeframe — private stats dashboard (/stats).
 *
 * Reads the anonymous daily counters in `tradeframeStats/{YYYY-MM-DD}` (one
 * document per Europe/Paris day, written by /assets/tf-stats.js on the public
 * pages and by window.tfStat in app.html). Reading is reserved to the owner's
 * verified account by firestore.rules, so the page signs in with the same
 * Firebase session as the app (same origin). `?demo=1` renders 180 days of fake
 * numbers without touching Firebase, for design checks.
 */

const FIELDS = [
  'landingViews', 'landingVisits', 'landingVisitors', 'landingMobile', 'landingDesktop',
  'refSearch', 'refSocial', 'refDirect', 'refOther', 'ctaApp',
  'appOpens', 'appVisitors', 'signups', 'firstTrades', 'trades', 'imports', 'installs',
];

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const CONFIG = {
  apiKey: 'AIzaSyAlBQfaMW_BmjWZJLE8FxMKD40Vlwp0z1A',
  authDomain: 'mon-trading-journal.firebaseapp.com',
  projectId: 'mon-trading-journal',
  storageBucket: 'mon-trading-journal.firebasestorage.app',
  messagingSenderId: '432831105050',
  appId: '1:432831105050:web:828a9d4047d8aeee5ca9a3',
};
const RECAPTCHA_KEY = '6LeUGMEtAAAAAEVwhSTWybqVzFNI6PMAqA8JThjd';

const PERIODS = [7, 30, 90];
const PERIOD_KEY = 'tf_stats_period';
const reduced = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
const params = new URLSearchParams(location.search);

/* ---------- formatting ---------- */
const nf = new Intl.NumberFormat('fr-FR');
const pf = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });
const pf0 = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const ptf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const fShort = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fClock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });

const num = (v) => nf.format(Math.round(v));
const ratio = (part, whole) => (whole > 0 ? part / whole : null);
const pct = (part, whole) => (whole > 0 ? pf.format(part / whole) : '—');
const kDate = (key) => new Date(`${key}T00:00:00Z`);
const dayShort = (key) => fShort.format(kDate(key));
const dayLong = (key) => { const s = fLong.format(kDate(key)); return s.charAt(0).toUpperCase() + s.slice(1); };
const dmy = (key) => key.split('-').reverse().join('/');
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

const todayKey = () => fParis.format(new Date());
function shiftKey(key, delta) {
  const d = kDate(key);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
const zero = () => Object.fromEntries(FIELDS.map((f) => [f, 0]));
function toCounts(raw) {
  const c = zero();
  for (const f of FIELDS) { const v = Number(raw && raw[f]); c[f] = Number.isFinite(v) && v > 0 ? v : 0; }
  return c;
}
function series(docs, endKey, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const key = shiftKey(endKey, -i);
    out.push({ key, ...(docs.get(key) || zero()) });
  }
  return out;
}
function sum(days) {
  const s = zero();
  for (const d of days) for (const f of FIELDS) s[f] += d[f] || 0;
  return s;
}

/* ---------- icons (inline SVG, no emoji) ---------- */
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const ICON = {
  globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  app: I('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 14h4"/>'),
  user: I('<circle cx="10" cy="8" r="4"/><path d="M3 20c0-3.3 3.1-6 7-6s7 2.7 7 6M19 8v6M16 11h6"/>'),
  candle: I('<path d="M7 3v4M7 17v4M17 3v7M17 18v3"/><rect x="4.5" y="7" width="5" height="10" rx="1.2"/><rect x="14.5" y="10" width="5" height="8" rx="1.2"/>'),
  sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: I('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  lock: I('<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  login: I('<path d="M15 3h3a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3h-3M10 17l5-5-5-5M15 12H3"/>'),
  logout: I('<path d="M9 21H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h3M16 17l5-5-5-5M21 12H9"/>'),
  alert: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>'),
  chevron: I('<path d="m6 9 6 6 6-6"/>'),
  arrow: I('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  back: I('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  db: I('<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v6.5c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V5.5M4.5 12v6.5c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V12"/>'),
  box: I('<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>'),
  server: I('<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>'),
  transfer: I('<path d="M7 4v14M3.5 14.5 7 18l3.5-3.5M17 20V6M13.5 9.5 17 6l3.5 3.5"/>'),
};
const TRI_UP = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5 10 8H2z"/></svg>';
const TRI_DOWN = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.5 2 4h8z"/></svg>';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="tfLogo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5eead4"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#tfLogo)"/><path d="M14.442 23V11.467H17.558V23ZM10.547 11.847V9.13H21.472V11.847Z" fill="#04211c"/></svg>';

/* ---------- state ---------- */
const state = {
  period: readPeriod(),
  docs: new Map(),
  status: 'loading', // loading | live | offline | error | signin | denied
  updatedAt: null,
  demo: false,
  email: '',
  mode: '',
  animatedOnce: false,
  tableOpen: false,
  usage: null, // document opsUsage/current (ecrit par scripts/usage/collect-usage.mjs)
  usageStatus: 'loading', // loading | ok | missing | denied | error
  people: null, // fiches tradeframeUsers/{uid} (ecrites par scripts/usage/sync-users.mjs)
  peopleMeta: null, // tradeframeUsers/_sync : horodatage de la derniere synchro
  peopleStatus: 'loading', // loading | ok | denied | error
  peopleQ: '',
  peopleSort: { k: 'createdAt', dir: -1 },
};
let fbApi = null; // { auth, signIn, signOut }

function readPeriod() {
  try { const v = Number(localStorage.getItem(PERIOD_KEY)); if (PERIODS.includes(v)) return v; } catch { /* storage blocked */ }
  return 30;
}
function savePeriod(p) { try { localStorage.setItem(PERIOD_KEY, String(p)); } catch { /* storage blocked */ } }

const root = document.getElementById('root');

/* ---------- shell ---------- */
function statusBadge() {
  if (state.demo) return '<span class="live demo"><i></i><span class="lt">Démo · données factices</span></span>';
  switch (state.status) {
    case 'live': return `<span class="live on"><i></i><span class="lt">En direct${state.updatedAt ? ` · ${fClock.format(state.updatedAt)}` : ''}</span></span>`;
    case 'offline': return '<span class="live"><i></i><span class="lt">Hors ligne</span></span>';
    case 'error': return '<span class="live err"><i></i><span class="lt">Lecture impossible</span></span>';
    case 'denied': return '<span class="live err"><i></i><span class="lt">Accès refusé</span></span>';
    case 'signin': return '<span class="live"><i></i><span class="lt">Connexion requise</span></span>';
    default: return '<span class="live"><i></i><span class="lt">Connexion…</span></span>';
  }
}
const isLight = () => document.documentElement.getAttribute('data-theme') === 'light';

function renderShell(mode) {
  state.mode = mode;
  const dash = mode === 'dash';
  root.innerHTML = `
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
    <linearGradient id="tfGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--s1)"/><stop offset="1" style="stop-color:var(--s2)"/></linearGradient>
  </defs></svg>
  <header class="top">
    <a class="brand" href="/" aria-label="Tradeframe home">${LOGO}<span class="brand-name">Tradeframe</span><span class="tag">Stats</span></a>
    <div class="top-right">
      <span id="status">${statusBadge()}</span>
      <a class="icon-btn back-btn" href="/app.html" aria-label="Back to app" title="Back to app">${ICON.back}<span class="bt">Back to app</span></a>
      <button type="button" class="icon-btn" id="theme-btn" aria-label="Changer de thème" title="Changer de thème">${isLight() ? ICON.moon : ICON.sun}</button>
    </div>
  </header>
  ${dash ? `
  <section class="hero">
    <div>
      <h1>Fréquentation <span class="grad">&amp; usage</span></h1>
      <p>Compteurs de fréquentation anonymes : un total par jour (heure de Paris), sans identifiant ni cookie. Seule la liste des inscrits, plus bas, nomme des comptes.</p>
    </div>
    <div class="seg" role="tablist" aria-label="Période" style="--i:${PERIODS.indexOf(state.period)}">
      <span class="pill" aria-hidden="true"></span>
      ${PERIODS.map((p) => `<button type="button" role="tab" data-period="${p}" aria-selected="${p === state.period}">${p} jours</button>`).join('')}
    </div>
  </section>` : ''}
  <div id="body"></div>
  <footer class="foot">Tradeframe · usage interne · page non indexée</footer>`;

  root.querySelector('#theme-btn').addEventListener('click', toggleTheme);
  root.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => {
    const p = Number(b.dataset.period);
    if (p === state.period) return;
    state.period = p;
    savePeriod(p);
    const seg = root.querySelector('.seg');
    seg.style.setProperty('--i', String(PERIODS.indexOf(p)));
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(Number(x.dataset.period) === p)));
    renderBody(true);
  }));
}

function toggleTheme() {
  const light = !isLight();
  if (light) document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  try {
    localStorage.setItem('tf_theme', light ? 'light' : 'dark');
    // Stamp for the account preference sync (assets/prefs.js): newest choice wins.
    const st = JSON.parse(localStorage.getItem('tf_prefs_t') || '{}');
    st.theme = Date.now();
    localStorage.setItem('tf_prefs_t', JSON.stringify(st));
  } catch { /* storage blocked */ }
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', light ? '#edf0f4' : '#0d0f15');
  const b = document.getElementById('theme-btn');
  if (b) b.innerHTML = light ? ICON.moon : ICON.sun;
}

function updateStatus() {
  const s = document.getElementById('status');
  if (s) s.innerHTML = statusBadge();
}

/* ---------- dashboard body ---------- */
const KPIS = [
  { f: 'landingVisits', label: 'Visites du site', icon: ICON.globe, c: 'var(--s1)' },
  { f: 'appOpens', label: 'Ouvertures app', icon: ICON.app, c: 'var(--s2)' },
  { f: 'signups', label: 'Inscriptions', icon: ICON.user, c: 'var(--s3)' },
  { f: 'trades', label: 'Trades saisis', icon: ICON.candle, c: 'var(--green)' },
];
const TRAFFIC = [
  { f: 'landingVisits', label: 'Visites du site', c: 'var(--s1)' },
  { f: 'appOpens', label: "Ouvertures de l'app", c: 'var(--s2)' },
];
const ACTIVITY = [
  { f: 'signups', label: 'Inscriptions', c: 'var(--s3)' },
  { f: 'trades', label: 'Trades saisis', c: 'var(--s1)' },
];
const TABLE = [
  ['landingVisits', 'Visites'], ['landingViews', 'Pages vues'], ['landingVisitors', 'Visiteurs uniques'],
  ['ctaApp', 'Clics vers l\'app'], ['appOpens', 'Ouvertures app'], ['appVisitors', 'Visiteurs app'],
  ['signups', 'Inscriptions'], ['firstTrades', '1er trade'], ['trades', 'Trades'], ['imports', 'Imports CSV'],
  ['installs', 'Installs'], ['landingMobile', 'Mobile'], ['landingDesktop', 'Ordinateur'],
  ['refSearch', 'Recherche'], ['refSocial', 'Réseaux'], ['refDirect', 'Direct'], ['refOther', 'Autre'],
];

function delta(cur, prev, suffix) {
  const vs = `<span class="vs">${suffix}</span>`;
  if (cur === prev) return `<span class="delta flat">= ${vs}</span>`;
  if (prev === 0) return `<span class="delta up">${TRI_UP}nouveau ${vs}</span>`;
  const d = (cur - prev) / prev;
  const cls = d > 0 ? 'up' : 'down';
  return `<span class="delta ${cls}">${d > 0 ? TRI_UP : TRI_DOWN}${d > 0 ? '+' : '−'}${pf0.format(Math.abs(d))} ${vs}</span>`;
}
function deltaPts(cur, prev) {
  if (cur == null || prev == null) return '<span class="delta flat">—</span>';
  const d = (cur - prev) * 100;
  if (Math.abs(d) < 0.05) return '<span class="delta flat">= <span class="vs">période préc.</span></span>';
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? TRI_UP : TRI_DOWN}${d > 0 ? '+' : '−'}${ptf.format(Math.abs(d))} pt <span class="vs">vs préc.</span></span>`;
}

const RING_R = 28;
const RING_C = 2 * Math.PI * RING_R;
let ringAnim = false;
function ring(value) {
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  const off = (RING_C * (1 - v)).toFixed(2);
  return `<div class="ring"><svg viewBox="0 0 66 66" aria-hidden="true"><circle class="track" cx="33" cy="33" r="${RING_R}" fill="none" stroke-width="6"/>
    <circle class="val" cx="33" cy="33" r="${RING_R}" fill="none" stroke-width="6" stroke-dasharray="${RING_C.toFixed(2)}" data-off="${off}" style="stroke-dashoffset:${ringAnim ? RING_C.toFixed(2) : off}"/></svg>
    <b>${value == null ? '—' : pf0.format(value)}</b></div>`;
}

function composition(title, unit, parts, d0) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const bar = total > 0
    ? parts.filter((p) => p.value > 0).map((p, i) => `<span style="flex-grow:${p.value};background:${p.c};--d:${d0 + i}" title="${esc(p.label)} : ${num(p.value)}"></span>`).join('')
    : '';
  return `<div class="comp"><div class="comp-head"><h4>${title}</h4><span class="muted mono">${num(total)} ${unit}</span></div>
    <div class="stack" role="img" aria-label="${esc(title)}">${bar}</div>
    <ul class="comp-legend">${parts.map((p) => `<li><i class="key" style="--c:${p.c}"></i><span>${p.label}</span><b>${num(p.value)}</b><span class="muted">${pct(p.value, total)}</span></li>`).join('')}</ul></div>`;
}

function renderBody(animate) {
  const body = document.getElementById('body');
  if (!body) return;
  const P = state.period;
  const today = todayKey();
  const cur = series(state.docs, today, P);
  const prev = series(state.docs, shiftKey(today, -P), P);
  const S = sum(cur);
  const Q = sum(prev);
  const t = cur[cur.length - 1];
  const y = cur.length > 1 ? cur[cur.length - 2] : (state.docs.get(shiftKey(today, -1)) || zero());
  const loading = state.status === 'loading' && !state.docs.size;
  const hasData = [...state.docs.values()].some((c) => FIELDS.some((f) => c[f] > 0));
  const doAnim = animate && !reduced;
  const suffix = `vs ${P} j préc.`;

  if (loading) {
    body.className = '';
    body.innerHTML = `<section class="kpis">${KPIS.map(() => '<article class="card kpi"><div class="skel" style="width:60%"></div><div class="skel" style="width:40%;height:28px;margin-top:14px"></div><div class="skel" style="margin-top:18px;height:36px"></div></article>').join('')}</section>
      <section class="grid"><article class="card wide"><div class="skel" style="width:30%"></div><div class="skel" style="height:200px;margin-top:18px"></div></article></section>`;
    return;
  }

  const allKeys = [...state.docs.keys()].sort();
  const T = sum([...state.docs.values()]);
  const since = allKeys.length ? allKeys[0] : today;
  const r1 = ratio(S.signups, S.landingVisits), r1p = ratio(Q.signups, Q.landingVisits);
  const r2 = ratio(S.firstTrades, S.signups), r2p = ratio(Q.firstTrades, Q.signups);

  const funnelSteps = [
    { label: 'Visites du site', v: S.landingVisits, note: '' },
    { label: "Clics vers l'app", v: S.ctaApp, note: pct(S.ctaApp, S.landingVisits) },
    { label: 'Inscriptions', v: S.signups, note: pct(S.signups, S.landingVisits) },
    { label: 'Premier trade', v: S.firstTrades, note: pct(S.firstTrades, S.landingVisits) },
  ];
  const fMax = Math.max(1, ...funnelSteps.map((s) => s.v));
  ringAnim = doAnim;

  body.className = doAnim ? 'anim' : '';
  body.innerHTML = `
  ${!hasData && state.status !== 'error' ? `<section class="card empty rise"><h2>La collecte commence</h2><p class="muted">Les compteurs apparaîtront ici en direct dès la première visite du site, sans recharger la page.</p></section>` : ''}
  ${state.status === 'error' ? `<section class="card empty rise"><h2>Statistiques indisponibles</h2><p class="muted">Le réseau ne répond pas ou la lecture a échoué. Nouvel essai automatique dans 30 secondes.</p></section>` : ''}

  <section class="kpis" aria-label="Indicateurs sur ${P} jours">
    ${KPIS.map((k, i) => `<article class="card kpi rise" style="--d:${i};--kc:${k.c}">
      <div class="kpi-top"><span class="kpi-ico">${k.icon}</span><h2 style="font:inherit">${k.label}</h2></div>
      <div class="kpi-val" data-count="${S[k.f]}">${num(S[k.f])}</div>
      ${delta(S[k.f], Q[k.f], suffix)}
      <div class="spark" data-spark="${k.f}" data-c="${k.c}"></div>
      <div class="kpi-foot"><span>Aujourd'hui <b>${num(t[k.f])}</b></span><span>Hier <b>${num(y[k.f])}</b></span></div>
    </article>`).join('')}
  </section>

  <section class="grid">
    <article class="card rise" style="--d:4">
      <div class="card-head"><div><h3>Conversion</h3><p class="muted">Sur ${P} jours, comparée aux ${P} jours précédents</p></div></div>
      <div class="rates">
        <div class="rate">${ring(r1)}<div class="rate-txt"><div class="lbl">Visite → inscription</div><div class="big">${r1 == null ? '—' : pf.format(r1)}</div>${deltaPts(r1, r1p)}<div class="sub">${num(S.signups)} inscrits / ${num(S.landingVisits)} visites</div></div></div>
        <div class="rate">${ring(r2)}<div class="rate-txt"><div class="lbl">Inscription → 1er trade</div><div class="big">${r2 == null ? '—' : pf.format(r2)}</div>${deltaPts(r2, r2p)}<div class="sub">${num(S.firstTrades)} premiers trades / ${num(S.signups)} inscrits</div></div></div>
      </div>
    </article>
    <article class="card rise" style="--d:5">
      <div class="card-head"><div><h3>Entonnoir</h3><p class="muted">Site → app → compte → premier trade</p></div></div>
      <ol class="funnel">${funnelSteps.map((s, i) => `<li>
        <div class="f-label"><span>${s.label}</span><span class="f-val"><b>${num(s.v)}</b>${s.note ? `<span class="muted">${s.note}</span>` : ''}</span></div>
        <div class="f-track"><span class="f-bar f${i}" style="width:${s.v > 0 ? Math.max(1.5, (s.v / fMax) * 100) : 0}%;--d:${i}"></span></div>
      </li>`).join('')}</ol>
    </article>

    <article class="card wide rise" style="--d:6">
      <div class="card-head"><div><h3>Trafic par jour</h3><p class="muted">${num(S.landingVisits)} visites · ${num(S.appOpens)} ouvertures de l'app · ${num(S.landingViews)} pages vues</p></div>${legend(TRAFFIC)}</div>
      <div class="chart" id="c-traffic"></div>
    </article>
    <article class="card wide rise" style="--d:7">
      <div class="card-head"><div><h3>Inscriptions et trades</h3><p class="muted">${num(S.signups)} inscriptions · ${num(S.trades)} trades saisis · ${num(S.imports)} imports CSV · ${num(S.installs)} installations</p></div>${legend(ACTIVITY)}</div>
      <div class="chart" id="c-activity"></div>
    </article>

    <article class="card rise" style="--d:8">
      <div class="card-head"><div><h3>D'où viennent les visites</h3><p class="muted">Première page de chaque visite, sur ${P} jours</p></div></div>
      ${composition('Sources', 'visites', [
        { label: 'Moteurs de recherche', value: S.refSearch, c: 'var(--s1)' },
        { label: 'Réseaux sociaux', value: S.refSocial, c: 'var(--s2)' },
        { label: 'Direct', value: S.refDirect, c: 'var(--s3)' },
        { label: 'Autres sites', value: S.refOther, c: 'var(--s4)' },
      ], 0)}
      ${composition('Appareils', 'visites', [
        { label: 'Mobile', value: S.landingMobile, c: 'var(--s1)' },
        { label: 'Ordinateur', value: S.landingDesktop, c: 'var(--s2)' },
      ], 4)}
    </article>
    <article class="card rise" style="--d:9">
      <div class="card-head"><div><h3>Depuis le début</h3><p class="muted">Cumul de tous les jours enregistrés</p></div></div>
      <div class="totals-grid">
        <div class="tot"><span>Visites du site</span><b data-count="${T.landingVisits}">${num(T.landingVisits)}</b></div>
        <div class="tot"><span>Ouvertures de l'app</span><b data-count="${T.appOpens}">${num(T.appOpens)}</b></div>
        <div class="tot"><span>Inscriptions</span><b data-count="${T.signups}">${num(T.signups)}</b></div>
        <div class="tot"><span>Premiers trades</span><b data-count="${T.firstTrades}">${num(T.firstTrades)}</b></div>
        <div class="tot"><span>Trades saisis</span><b data-count="${T.trades}">${num(T.trades)}</b></div>
        <div class="tot"><span>Installations de l'app</span><b data-count="${T.installs}">${num(T.installs)}</b></div>
      </div>
      <p class="note">Depuis le ${dmy(since)} · ${num(allKeys.length)} jour${allKeys.length > 1 ? 's' : ''} avec activité. Les comptes créés avant la collecte ne sont pas inclus.</p>
    </article>
  </section>

  <section class="card u-card rise" style="--d:10" id="usage" aria-label="Espaces de stockage restants"></section>

  <section class="card p-card rise" style="--d:11" id="people" aria-labelledby="p-title"></section>

  <details class="card table-card rise" style="--d:12"${state.tableOpen ? ' open' : ''}>
    <summary>Tableau jour par jour <span>${ICON.chevron}</span></summary>
    <div class="table-wrap"><table>
      <thead><tr><th scope="col" style="text-align:left">Jour</th>${TABLE.map(([, l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead>
      <tbody>${[...cur].reverse().map((d) => `<tr><th scope="row">${dmy(d.key)}</th>${TABLE.map(([f]) => `<td${d[f] ? '' : ' class="z"'}>${num(d[f])}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
  </details>`;

  body.querySelector('details')?.addEventListener('toggle', (e) => { state.tableOpen = e.currentTarget.open; });
  renderUsage();
  mountPeople();
  drawCharts(cur, doAnim);
  if (doAnim) {
    countUp(body);
    requestAnimationFrame(() => requestAnimationFrame(() => setRings(body)));
  }
}

/* ---------- espaces de stockage restants (opsUsage/current) ---------- */
const APP_SELF = 'tradeframe';
const APP_LABEL = { tradeframe: 'Tradeframe', snapweek: 'SnapWeek', rest: 'Commun / autre' };
const APP_COLOR = { tradeframe: 'var(--s1)', snapweek: 'var(--s4)', rest: 'var(--s3)' };
const STALE_MS = 36 * 3600e3;
const GIB = 1024 ** 3;

function fmtBytes(b) {
  if (b == null || !Number.isFinite(b)) return '—';
  for (const [u, v] of [['Go', 1e9], ['Mo', 1e6], ['Ko', 1e3]]) {
    if (b >= v) {
      const x = b / v;
      return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 }).format(x)} ${u}`;
    }
  }
  return `${nf.format(b)} o`;
}
function ago(date) {
  const s = Math.max(0, (Date.now() - date.getTime()) / 1000);
  if (s < 90) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 48 * 3600) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
}
const toDate = (v) => (v instanceof Date ? v : v && typeof v.toDate === 'function' ? v.toDate() : v ? new Date(v) : null);
const uLevel = (r) => (r < 0.6 ? 'ok' : r < 0.85 ? 'warn' : 'danger');

/** Repartition par app, rapportee au volume utilise ; l'app de cette page est mise en avant. */
function uSplit(apps, used, d) {
  if (!apps) return '';
  const val = (k) => Number(apps[k]?.bytes) || 0;
  const other = APP_SELF === 'tradeframe' ? 'snapweek' : 'tradeframe';
  const parts = [
    { k: APP_SELF, v: val(APP_SELF) },
    { k: other, v: val(other) },
    { k: 'rest', v: val('shared') + val('other') },
  ];
  const total = parts.reduce((a, p) => a + p.v, 0);
  if (total <= 0) return '';
  const bar = parts.filter((p) => p.v > 0).map((p, i) => `<span style="flex-grow:${p.v};background:${APP_COLOR[p.k]};--d:${d + i}"></span>`).join('');
  return `<div class="stack u-stack" role="img" aria-label="Répartition par application">${bar}</div>
    <ul class="u-split">${parts.filter((p) => p.v > 0 || p.k !== 'rest').map((p) => `<li${p.k === APP_SELF ? ' class="self"' : ''}>
      <i class="key" style="--c:${APP_COLOR[p.k]}"></i><span>${APP_LABEL[p.k]}${p.k === APP_SELF ? ' <em>cette app</em>' : ''}</span>
      <b>${fmtBytes(used * (p.v / total))}</b><span class="muted">${pf0.format(p.v / total)}</span></li>`).join('')}</ul>`;
}

function uRow({ label, icon, sec, used, quota, note, apps, d, per }) {
  if (sec && sec.error && !(used > 0)) {
    return `<div class="u-row lv-err"><div class="u-head"><span class="u-name"><span class="u-ico">${icon}</span>${label}</span><span class="u-left">Lecture impossible</span></div>
      <p class="u-note">${esc(sec.error)}</p></div>`;
  }
  const r = quota > 0 ? Math.max(0, used / quota) : 0;
  const lv = uLevel(r);
  const pctTxt = r > 0 && r < 0.001 ? '< 0,1 %' : pf.format(r);
  return `<div class="u-row lv-${lv}">
    <div class="u-head"><span class="u-name"><span class="u-ico">${icon}</span>${label}</span><span class="u-left"><b>${fmtBytes(Math.max(0, quota - used))}</b> restants${per || ''}</span></div>
    <div class="u-track" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(r * 100))}" aria-label="${esc(label)} : ${pctTxt} utilisé"><span class="u-fill" style="width:${r > 0 ? Math.max(1.2, Math.min(100, r * 100)) : 0}%;--d:${d}"></span></div>
    <div class="u-sub"><span>${fmtBytes(used)} utilisés sur ${fmtBytes(quota)}</span><span class="mono">${pctTxt}</span></div>
    ${uSplit(apps, used, d * 3)}
    ${note ? `<p class="u-note">${note}</p>` : ''}
  </div>`;
}

function usageHtml() {
  const st = state.usageStatus;
  const u = state.usage;
  const head = (sub, right = '') => `<div class="card-head"><div><h3>Stockage</h3><p class="muted">${sub}</p></div>${right}</div>`;
  if (st === 'loading') {
    return `${head('Quotas du projet Firebase partagé avec SnapWeek')}<div class="skel" style="width:70%"></div><div class="skel" style="margin-top:14px;height:10px"></div>`;
  }
  if (st !== 'ok' || !u) {
    const msg = st === 'denied'
      ? 'Lecture refusée : les règles Firestore qui ouvrent <span class="mono">opsUsage</span> ne sont pas encore déployées.'
      : st === 'error'
        ? 'Le document de mesure est illisible pour le moment. Nouvel essai automatique.'
        : "Aucune mesure reçue. Le collecteur (<span class=\"mono\">scripts/usage/run-usage.cmd</span>) n'a jamais tourné.";
    return `${head('Quotas du projet Firebase partagé avec SnapWeek', '<span class="u-when stale">Collecteur inactif</span>')}<p class="u-alert">${msg}</p>`;
  }
  const at = toDate(u.updatedAt);
  const stale = !at || Date.now() - at.getTime() > STALE_MS;
  const plan = u.plan?.name === 'blaze' ? 'blaze' : u.plan?.name === 'spark' ? 'spark' : '';
  const sub = plan === 'blaze'
    ? 'Plan Blaze : quota gratuit indiqué, le dépassement est facturé'
    : plan === 'spark' ? 'Quotas gratuits du plan Spark · projet partagé avec SnapWeek'
      : 'Quotas gratuits Firebase · projet partagé avec SnapWeek';
  const when = `<span class="u-when${stale ? ' stale' : ''}" title="${at ? esc(at.toLocaleString('fr-FR')) : ''}">${stale ? 'Collecteur inactif · ' : ''}Mis à jour ${at ? ago(at) : '—'}</span>`;
  const fs = u.firestore || {}, gcs = u.storage || {}, host = u.hosting || {}, tr = u.transfer || {};
  const rows = [
    uRow({ label: 'Firestore', icon: ICON.db, sec: fs, used: Number(fs.usedBytes) || 0, quota: Number(fs.quotaBytes) || GIB, apps: fs.apps, d: 0,
      note: fs.source === 'monitoring' ? '' : `Estimation : données ${fmtBytes(Number(fs.dataBytes) || 0)} + index ${fmtBytes(Number(fs.indexBytes) || 0)} · ${num(Number(fs.docs) || 0)} documents` }),
    uRow({ label: 'Hosting', icon: ICON.server, sec: host, used: Number(host.usedBytes) || 0, quota: Number(host.quotaBytes) || 10e9, apps: host.apps, d: 1,
      note: `Versions publiées conservées${host.sites ? ` · ${num(Object.values(host.sites).reduce((a, s) => a + (Number(s.versions) || 0), 0))} versions sur ${Object.keys(host.sites).length} sites` : ''}${(Number(host.usedBytes) || 0) / (Number(host.quotaBytes) || 10e9) >= 0.6 ? ' · limiter les versions conservées libère de la place' : ''}` }),
    gcs.provisioned || gcs.error
      ? uRow({ label: 'Cloud Storage', icon: ICON.box, sec: gcs, used: Number(gcs.usedBytes) || 0, quota: Number(gcs.quotaBytes) || 5e9, apps: gcs.apps, d: 2, note: gcs.note ? esc(gcs.note) : '' })
      : `<div class="u-row lv-off"><div class="u-head"><span class="u-name"><span class="u-ico">${ICON.box}</span>Cloud Storage</span><span class="u-left"><b>${fmtBytes(Number(gcs.quotaBytes) || 5e9)}</b> disponibles</span></div>
          <div class="u-track"></div><p class="u-note">Non provisionné : ${esc(gcs.note || 'aucun bucket sur ce projet.')}</p></div>`,
    tr.available
      ? uRow({ label: "Transfert aujourd'hui", icon: ICON.transfer, sec: tr, used: Number(tr.todayBytes) || 0, quota: Number(tr.quotaBytes) || 360e6, d: 3, per: ' ce jour' })
      : `<div class="u-row lv-off"><div class="u-head"><span class="u-name"><span class="u-ico">${ICON.transfer}</span>Transfert aujourd'hui</span><span class="u-left">quota ${fmtBytes(Number(tr.quotaBytes) || 360e6)} / jour</span></div>
          <div class="u-track"></div><p class="u-note">${esc(tr.note || 'Mesure indisponible.')}</p></div>`,
  ];
  return `${head(sub, when)}
    ${stale ? `<p class="u-alert">Dernière mesure ${at ? ago(at) : 'inconnue'} : le collecteur ne tourne plus. Vérifier la tâche planifiée qui lance <span class="mono">run-usage.cmd</span>.</p>` : ''}
    <div class="u-grid">${rows.join('')}</div>`;
}

function renderUsage() {
  const el = document.getElementById('usage');
  if (!el) return;
  // Les barres ne s'animent qu'a leur premiere apparition, pas a chaque rafraichissement.
  el.classList.toggle('still', el.dataset.shown === '1');
  el.innerHTML = usageHtml();
  if (state.usageStatus === 'ok') el.dataset.shown = '1';
}

/* ---------- inscrits (tradeframeUsers, synchro scripts/usage/sync-users.mjs) ---------- */
const fDay = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' });
const fDayTime = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const P_ICON = {
  search: I('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  download: I('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>'),
};
const SORT_TRI = '<svg class="p-tri" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.5 2 4h8z"/></svg>';
const METHOD = (providers) => {
  const p = Array.isArray(providers) ? providers : [];
  const g = p.includes('google.com'), e = p.includes('password');
  const other = p.filter((x) => x !== 'google.com' && x !== 'password');
  const parts = [g && 'Google', e && 'E-mail', ...other.map((x) => (x === 'apple.com' ? 'Apple' : x))].filter(Boolean);
  return parts.length ? parts.join(' + ') : '—';
};
const PRO_SRC = { unlimited: 'Pro illimité', month: 'Pro mensuel', referral: 'Pro parrainage' };
const planLabel = (r) => (r.plan === 'pro' ? 'Pro' : 'Gratuit');
const planTitle = (r) => {
  if (r.plan !== 'pro') return 'Offre gratuite';
  const until = toDate(r.proUntil);
  return `${PRO_SRC[r.proSource] || 'Pro'}${until ? ` jusqu'au ${fDay.format(until)}` : ''}`;
};
const tradeDay = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? dmy(s) : '');
const P_COLS = [
  { k: 'email', label: 'E-mail', v: (r) => (r.email || '').toLowerCase() },
  { k: 'createdAt', label: 'Inscription', v: (r) => toDate(r.createdAt)?.getTime() || 0 },
  { k: 'lastSignInAt', label: 'Dernière connexion', v: (r) => toDate(r.lastSignInAt)?.getTime() || 0 },
  { k: 'emailVerified', label: 'Vérifié', v: (r) => (r.emailVerified ? 1 : 0) },
  { k: 'method', label: 'Méthode', v: (r) => METHOD(r.providers) },
  { k: 'plan', label: 'Offre', v: (r) => (r.plan === 'pro' ? 1 : 0) },
  { k: 'trades', label: 'Trades', v: (r) => Number(r.trades) || 0 },
];
const P_SORTS = [
  ['createdAt', -1, 'Inscription récente'], ['lastSignInAt', -1, 'Dernière connexion'],
  ['trades', -1, 'Plus de trades'], ['plan', -1, 'Pro d\'abord'], ['email', 1, 'E-mail (A → Z)'],
];

function peopleRows() {
  const all = state.people || [];
  const q = state.peopleQ.trim().toLowerCase();
  const rows = q
    ? all.filter((r) => [r.email, METHOD(r.providers), planLabel(r), planTitle(r), r.hasData ? '' : 'sans données', r.emailVerified ? 'vérifié' : 'non vérifié']
      .some((v) => String(v || '').toLowerCase().includes(q)))
    : all.slice();
  const col = P_COLS.find((c) => c.k === state.peopleSort.k) || P_COLS[1];
  const dir = state.peopleSort.dir;
  const created = P_COLS[1].v;
  rows.sort((a, b) => {
    const x = col.v(a), y = col.v(b);
    const c = typeof x === 'string' ? x.localeCompare(y, 'fr') : x - y;
    return c * dir || created(b) - created(a);
  });
  return rows;
}

/** Squelette de la carte : construit a chaque rendu du corps, la liste est remplie par renderPeople. */
function mountPeople() {
  const el = document.getElementById('people');
  if (!el) return;
  const cur = P_SORTS.find(([k, d]) => k === state.peopleSort.k && d === state.peopleSort.dir);
  el.innerHTML = `
    <div class="card-head">
      <div><h3 id="p-title">Inscrits</h3><p class="muted" id="p-sub">Comptes Tradeframe · visible par le propriétaire seulement</p></div>
      <div class="p-head-r"><span class="p-count" id="p-count"></span><span class="u-when" id="p-when"></span></div>
    </div>
    <div class="p-tools">
      <label class="p-search">${P_ICON.search}<input type="search" id="p-q" placeholder="Rechercher un e-mail, Pro, Google…" aria-label="Rechercher un inscrit" autocomplete="off" spellcheck="false"></label>
      <label class="p-sort"><span class="sr">Trier par</span><select id="p-sort" aria-label="Trier les inscrits">
        ${cur ? '' : '<option value="" selected>Tri personnalisé</option>'}
        ${P_SORTS.map(([k, d, l]) => `<option value="${k}:${d}"${cur && cur[0] === k && cur[1] === d ? ' selected' : ''}>${l}</option>`).join('')}
      </select>${ICON.chevron}</label>
      <button type="button" class="btn btn-ghost p-csv" id="p-csv">${P_ICON.download}Exporter CSV</button>
    </div>
    <div id="p-list" aria-live="polite"></div>`;
  const q = el.querySelector('#p-q');
  q.value = state.peopleQ;
  q.addEventListener('input', () => { state.peopleQ = q.value; renderPeople(); });
  el.querySelector('#p-sort').addEventListener('change', (e) => {
    const [k, d] = e.target.value.split(':');
    if (!k) return;
    state.peopleSort = { k, dir: Number(d) || -1 };
    renderPeople();
  });
  el.querySelector('#p-csv').addEventListener('click', exportPeopleCsv);
  el.querySelector('#p-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    const k = b.dataset.sort;
    const def = k === 'email' ? 1 : -1;
    state.peopleSort = state.peopleSort.k === k ? { k, dir: -state.peopleSort.dir } : { k, dir: def };
    const sel = el.querySelector('#p-sort');
    const v = `${state.peopleSort.k}:${state.peopleSort.dir}`;
    if (![...sel.options].some((o) => o.value === v)) {
      if (!sel.querySelector('option[value=""]')) sel.insertAdjacentHTML('afterbegin', '<option value="">Tri personnalisé</option>');
      sel.value = '';
    } else sel.value = v;
    renderPeople();
    el.querySelector(`[data-sort="${k}"]`)?.focus();
  });
  renderPeople();
}

function peopleWhen() {
  const at = toDate(state.peopleMeta?.updatedAt);
  if (!at) return { html: '', stale: false };
  const stale = Date.now() - at.getTime() > STALE_MS;
  return { html: `${stale ? 'Synchro inactive · ' : ''}Mis à jour ${ago(at)}`, stale, title: at.toLocaleString('fr-FR') };
}

function renderPeople() {
  const el = document.getElementById('people');
  const list = el && el.querySelector('#p-list');
  if (!list) return;
  const all = state.people;
  const rows = all ? peopleRows() : [];
  const count = el.querySelector('#p-count');
  const whenEl = el.querySelector('#p-when');
  const csv = el.querySelector('#p-csv');
  const w = peopleWhen();
  whenEl.textContent = w.html;
  whenEl.title = w.title || '';
  whenEl.hidden = !w.html;
  whenEl.classList.toggle('stale', w.stale);
  csv.disabled = !rows.length;

  if (state.peopleStatus !== 'ok' || !all) {
    count.textContent = '';
    list.innerHTML = state.peopleStatus === 'loading'
      ? '<div class="p-pad"><div class="skel" style="width:60%"></div><div class="skel" style="margin-top:12px;width:80%"></div><div class="skel" style="margin-top:12px;width:45%"></div></div>'
      : `<p class="u-alert p-alert">${state.peopleStatus === 'denied'
        ? 'Lecture refusée : les règles Firestore qui ouvrent <span class="mono">tradeframeUsers</span> ne sont pas encore déployées.'
        : 'La liste des inscrits est illisible pour le moment. Nouvel essai automatique.'}</p>`;
    return;
  }
  const pro = all.filter((r) => r.plan === 'pro').length;
  const unverified = all.filter((r) => !r.emailVerified).length;
  const q = state.peopleQ.trim();
  count.innerHTML = q
    ? `<b>${num(rows.length)}</b> sur ${num(all.length)}`
    : `<b data-count="${all.length}">${num(all.length)}</b> inscrit${all.length > 1 ? 's' : ''}`;
  el.querySelector('#p-sub').textContent = all.length
    ? `${num(pro)} Pro · ${num(all.length - pro)} gratuit${all.length - pro > 1 ? 's' : ''} · ${num(unverified)} e-mail${unverified > 1 ? 's' : ''} non vérifié${unverified > 1 ? 's' : ''} · visible par le propriétaire seulement`
    : 'Comptes Tradeframe · visible par le propriétaire seulement';

  const staleMsg = w.stale ? `<p class="u-alert p-alert">Dernière synchro ${ago(toDate(state.peopleMeta.updatedAt))} : vérifier la tâche planifiée qui lance <span class="mono">run-usage.cmd</span>.</p>` : '';
  if (!state.peopleMeta && !all.length) {
    list.innerHTML = "<p class=\"p-empty muted\">Aucune synchro reçue. Le script <span class=\"mono\">scripts/usage/sync-users.mjs</span> (lancé par <span class=\"mono\">run-usage.cmd</span>) n'a jamais tourné.</p>";
    return;
  }
  if (!all.length) { list.innerHTML = `${staleMsg}<p class="p-empty muted">Aucun inscrit pour le moment.</p>`; return; }
  if (!rows.length) { list.innerHTML = `${staleMsg}<p class="p-empty muted">Aucun inscrit ne correspond à « ${esc(q)} ».</p>`; return; }

  const { k, dir } = state.peopleSort;
  const th = (c) => {
    const on = c.k === k;
    return `<th scope="col" class="p-h-${c.k}"${on ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${c.k}" class="${on ? `on ${dir > 0 ? 'asc' : 'desc'}` : ''}">${c.label}${SORT_TRI}</button></th>`;
  };
  list.innerHTML = `${staleMsg}<div class="p-wrap"><table class="p-table">
    <thead><tr>${P_COLS.map(th).join('')}</tr></thead>
    <tbody>${rows.map((r) => {
      const created = toDate(r.createdAt), last = toDate(r.lastSignInAt);
      const td = tradeDay(r.lastTradeDate);
      const tags = [!r.hasData && '<span class="p-tag">aucune donnée</span>', r.disabled && '<span class="p-tag off">désactivé</span>'].filter(Boolean).join('');
      return `<tr>
      <td class="p-email" data-label="E-mail"><span class="p-mail" title="${esc(r.email || '')}">${esc(r.email || '—')}</span>${tags}</td>
      <td data-label="Inscription" class="p-date"${created ? ` title="${esc(fDayTime.format(created))}"` : ''}>${created ? fDay.format(created) : '—'}</td>
      <td data-label="Dernière connexion" class="p-rel"${last ? ` title="${esc(fDayTime.format(last))}"` : ''}>${last ? ago(last) : '—'}</td>
      <td data-label="Vérifié"><span class="p-chip ${r.emailVerified ? 'ok' : 'warn'}">${r.emailVerified ? 'Vérifié' : 'Non vérifié'}</span></td>
      <td data-label="Méthode"><span class="p-chip">${esc(METHOD(r.providers))}</span></td>
      <td data-label="Offre"><span class="p-chip ${r.plan === 'pro' ? 'pro' : ''}" title="${esc(planTitle(r))}">${planLabel(r)}</span></td>
      <td data-label="Trades" class="p-trades" title="${num(Number(r.accounts) || 0)} compte${Number(r.accounts) > 1 ? 's' : ''} de trading${td ? ` · dernier trade le ${td}` : ''}"><b>${num(Number(r.trades) || 0)}</b>${td ? `<span class="muted">${td.slice(0, 5)}</span>` : ''}</td>
    </tr>`;
    }).join('')}</tbody></table></div>`;
}

/** Neutralise une cellule qu'un tableur interpreterait comme formule. */
function csvCell(v) {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function exportPeopleCsv() {
  const rows = peopleRows();
  if (!rows.length) return;
  const d = (v) => { const x = toDate(v); return x ? fDayTime.format(x).replace(',', '') : ''; };
  const head = ['E-mail', 'Inscription (Paris)', 'Dernière connexion (Paris)', 'E-mail vérifié', 'Méthode', 'Offre', 'Détail offre', 'Comptes de trading', 'Trades', 'Dernier trade', 'Données Tradeframe', 'Désactivé', 'UID'];
  const lines = rows.map((r) => [
    r.email, d(r.createdAt), d(r.lastSignInAt), r.emailVerified ? 'oui' : 'non', METHOD(r.providers), planLabel(r), planTitle(r),
    Number(r.accounts) || 0, Number(r.trades) || 0, tradeDay(r.lastTradeDate), r.hasData ? 'oui' : 'non', r.disabled ? 'oui' : 'non', r.uid,
  ].map(csvCell).join(';'));
  // BOM + point-virgule : ouverture directe dans Excel en francais.
  const blob = new Blob(['﻿' + [head.join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tradeframe-inscrits-${todayKey()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function legend(list) {
  return `<div class="legend">${list.map((s) => `<span><i class="key" style="--c:${s.c}"></i>${s.label}</span>`).join('')}</div>`;
}

function setRings(scope) {
  scope.querySelectorAll('.ring .val').forEach((c) => { c.style.strokeDashoffset = c.dataset.off; });
}

function countUp(scope) {
  const els = [...scope.querySelectorAll('[data-count]')];
  const start = performance.now();
  const dur = 900;
  const targets = els.map((el) => Number(el.dataset.count) || 0);
  const step = (now) => {
    const k = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    els.forEach((el, i) => { el.textContent = num(targets[i] * e); });
    if (k < 1) requestAnimationFrame(step);
  };
  els.forEach((el) => { el.textContent = num(0); });
  requestAnimationFrame(step);
}

/* ---------- charts (vanilla SVG) ---------- */
const NS = 'http://www.w3.org/2000/svg';
let lastDays = [];

function niceTicks(max, target = 4) {
  if (max <= 0) return [0, 1, 2];
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const s = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw && Number.isInteger(v)) ?? mag * 10);
  const out = [];
  for (let v = 0; v <= max + s * 0.999; v += s) out.push(Math.round(v));
  if (out.length < 2) out.push(s);
  return out;
}
function xTicks(n, w) {
  if (n <= 1) return [0];
  const count = Math.min(n, Math.max(2, Math.floor(w / 78)));
  const step = Math.max(1, Math.ceil((n - 1) / (count - 1)));
  const out = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i);
  if (out[0] >= step * 0.7) out.unshift(0);
  return out;
}
function frame(el, days, list) {
  const W = Math.max(260, el.clientWidth);
  const H = W < 560 ? 200 : 250;
  const max = Math.max(0, ...days.flatMap((d) => list.map((s) => d[s.f])));
  const ticks = niceTicks(max);
  const top = 12, bottom = 26, right = 6;
  const left = Math.max(26, num(ticks[ticks.length - 1]).length * 7 + 12);
  return { W, H, top, bottom, left, right, ticks, tmax: ticks[ticks.length - 1] || 1 };
}
function axes(fr, days, xOf) {
  const { W, H, top, bottom, left, right, ticks, tmax } = fr;
  const ih = H - top - bottom;
  let s = '';
  for (const t of ticks) {
    const y = top + ih - (t / tmax) * ih;
    s += `<line class="grid-line" x1="${left}" x2="${W - right}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
    s += `<text class="axis" x="${left - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${num(t)}</text>`;
  }
  const xs = xTicks(days.length, W - left - right);
  xs.forEach((i, j) => {
    const anchor = j === 0 && xs.length > 1 ? 'start' : j === xs.length - 1 && xs.length > 1 ? 'end' : 'middle';
    s += `<text class="axis" x="${xOf(i).toFixed(1)}" y="${H - 7}" text-anchor="${anchor}">${dayShort(days[i].key)}</text>`;
  });
  return s;
}
function tipHtml(d, list) {
  return `<div class="t-day">${dayLong(d.key)}</div>${list.map((s) => `<div class="t-row"><i class="key" style="--c:${s.c}"></i>${s.label}<b>${num(d[s.f])}</b></div>`).join('')}`;
}
function attachHover(el, svg, days, list, xOf, onIndex) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  el.appendChild(tip);
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ev.clientX - r.left;
    let best = 0, bd = Infinity;
    for (let i = 0; i < days.length; i++) { const dd = Math.abs(xOf(i) - px); if (dd < bd) { bd = dd; best = i; } }
    el.classList.add('hover');
    onIndex(best);
    tip.innerHTML = tipHtml(days[best], list);
    const tw = tip.offsetWidth || 160;
    const x = xOf(best);
    const left = x + 14 + tw > r.width ? x - 14 - tw : x + 14;
    tip.style.transform = '';
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = '6px';
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => el.classList.remove('hover'));
}

function lineChart(el, days, list, anim) {
  const fr = frame(el, days, list);
  const { W, H, top, bottom, left, right, tmax } = fr;
  const iw = W - left - right, ih = H - top - bottom;
  const n = days.length;
  const xOf = (i) => left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  const yOf = (v) => top + ih - (v / tmax) * ih;
  const id = el.id;
  let defs = '', paths = '', dots = '';
  list.forEach((s, k) => {
    const pts = days.map((d, i) => [xOf(i), yOf(d[s.f])]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    const area = `${line}L${pts[pts.length - 1][0].toFixed(1)},${top + ih}L${pts[0][0].toFixed(1)},${top + ih}Z`;
    defs += `<linearGradient id="${id}-g${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${s.c};stop-opacity:${k === 0 ? 0.22 : 0.14}"/><stop offset="1" style="stop-color:${s.c};stop-opacity:0"/></linearGradient>`;
    paths += `<path class="fade" d="${area}" style="fill:url(#${id}-g${k})"/>`;
    paths += `<path class="line draw" pathLength="1" d="${line}" style="stroke:${s.c}"/>`;
    dots += `<circle class="dot" r="4.5" cx="0" cy="0" data-k="${k}" style="fill:${s.c}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Courbes par jour"><defs>${defs}</defs>${axes(fr, days, xOf)}${paths}<line class="guide" x1="0" x2="0" y1="${top}" y2="${top + ih}"/>${dots}<rect x="${left}" y="0" width="${iw}" height="${H}" fill="transparent"/></svg>`;
  const svg = el.querySelector('svg');
  const guide = svg.querySelector('.guide');
  const dotEls = [...svg.querySelectorAll('.dot')];
  attachHover(el, svg, days, list, xOf, (i) => {
    const x = xOf(i).toFixed(1);
    guide.setAttribute('x1', x); guide.setAttribute('x2', x);
    dotEls.forEach((d) => { const s = list[Number(d.dataset.k)]; d.setAttribute('cx', x); d.setAttribute('cy', yOf(days[i][s.f]).toFixed(1)); });
  });
  if (!anim) el.querySelectorAll('.draw').forEach((p) => { p.style.strokeDasharray = 'none'; });
}

function colPath(x, y, w, h) {
  if (h <= 0) return '';
  const r = Math.min(3.5, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function columnChart(el, days, list) {
  const fr = frame(el, days, list);
  const { W, H, top, bottom, left, right, tmax } = fr;
  const iw = W - left - right, ih = H - top - bottom;
  const n = days.length;
  const gw = iw / n;
  const bw = Math.max(1.5, Math.min(14, (gw * 0.72) / list.length));
  const gap = list.length > 1 ? Math.min(2, bw * 0.25) : 0;
  const xOf = (i) => left + gw * i + gw / 2;
  let cols = '';
  days.forEach((d, i) => {
    const total = bw * list.length + gap * (list.length - 1);
    let x = xOf(i) - total / 2;
    let g = '';
    list.forEach((s) => {
      const h = (d[s.f] / tmax) * ih;
      const p = colPath(+x.toFixed(2), +(top + ih - h).toFixed(2), +bw.toFixed(2), +h.toFixed(2));
      if (p) g += `<path d="${p}" style="fill:${s.c}"/>`;
      x += bw + gap;
    });
    cols += `<g class="col col-g" data-i="${i}" style="--d:${Math.min(i, 90)}">${g}</g>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Colonnes par jour">${axes(fr, days, xOf)}${cols}<rect x="${left}" y="0" width="${iw}" height="${H}" fill="transparent"/></svg>`;
  const svg = el.querySelector('svg');
  const groups = [...svg.querySelectorAll('.col')];
  attachHover(el, svg, days, list, xOf, (i) => { groups.forEach((g, j) => g.classList.toggle('on', j === i)); });
}

function sparkline(el, values, color) {
  const W = Math.max(80, el.clientWidth), H = 40;
  const max = Math.max(1, ...values);
  const n = values.length;
  const xOf = (i) => (n === 1 ? W / 2 : (i * W) / (n - 1));
  const yOf = (v) => 3 + (H - 6) - (v / max) * (H - 6);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join('');
  const area = `${line}L${W},${H}L0,${H}Z`;
  const gid = `sp-${el.dataset.spark}`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${color};stop-opacity:.25"/><stop offset="1" style="stop-color:${color};stop-opacity:0"/></linearGradient></defs>
    <path class="fade" d="${area}" style="fill:url(#${gid})"/><path class="draw" pathLength="1" d="${line}" style="fill:none;stroke:${color};stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round" vector-effect="non-scaling-stroke"/></svg>`;
}

function drawCharts(days = lastDays, anim = false) {
  lastDays = days;
  if (!days.length) return;
  document.querySelectorAll('[data-spark]').forEach((el) => sparkline(el, days.map((d) => d[el.dataset.spark]), el.dataset.c));
  const a = document.getElementById('c-traffic');
  if (a) lineChart(a, days, TRAFFIC, anim);
  const b = document.getElementById('c-activity');
  if (b) columnChart(b, days, ACTIVITY);
}

let lastWidth = 0;
new ResizeObserver(() => {
  if (Math.abs(root.clientWidth - lastWidth) < 2) return;
  const first = lastWidth === 0;
  lastWidth = root.clientWidth;
  if (!first && state.mode === 'dash') {
    const body = document.getElementById('body');
    if (body) body.classList.remove('anim');
    drawCharts();
  }
}).observe(root);

/* ---------- access states ---------- */
function renderState(kind) {
  if (state.mode !== kind) renderShell(kind);
  updateStatus();
  const body = document.getElementById('body');
  body.className = reduced ? '' : 'anim';
  if (kind === 'signin') {
    body.innerHTML = `<section class="card state rise">
      <div class="badge">${ICON.lock}</div>
      <h2>Accès réservé</h2>
      <p>Ces compteurs ne sont lisibles que par le compte propriétaire de Tradeframe. Connecte-toi avec ce compte : la session de l'app est reprise automatiquement.</p>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="signin-btn">${ICON.login}Continuer avec Google</button>
        <a class="btn btn-ghost" href="/app.html">Ouvrir Tradeframe${ICON.arrow}</a>
      </div>
      <p class="err-msg" id="signin-err" role="alert"></p>
      <p class="small muted">Connecté par e-mail dans l'app ? Reviens simplement sur /stats après la connexion. <a href="/stats?demo=1">Voir un aperçu factice</a></p>
    </section>`;
    body.querySelector('#signin-btn').addEventListener('click', async () => {
      const err = body.querySelector('#signin-err');
      err.textContent = '';
      try { await fbApi.signIn(); } catch { err.textContent = 'Connexion Google annulée ou impossible.'; }
    });
  } else {
    body.innerHTML = `<section class="card state rise">
      <div class="badge" style="color:var(--red)">${ICON.alert}</div>
      <h2>Ce compte n'a pas accès</h2>
      <p>Connecté en tant que <b>${esc(state.email || 'compte inconnu')}</b>. Seul le compte propriétaire, avec une adresse e-mail vérifiée, peut lire les statistiques.</p>
      <div class="actions">
        <button type="button" class="btn btn-ghost" id="signout-btn">${ICON.logout}Changer de compte</button>
      </div>
    </section>`;
    body.querySelector('#signout-btn').addEventListener('click', async () => {
      try { await fbApi.signOut(); } catch { /* already out */ }
    });
  }
}

/* ---------- orchestration ---------- */
function draw() {
  if (state.status === 'signin' || state.status === 'denied') { renderState(state.status); return; }
  if (state.mode !== 'dash') { renderShell('dash'); }
  updateStatus();
  const ready = state.docs.size > 0 || (state.status !== 'loading');
  const animate = ready && !state.animatedOnce;
  if (animate) state.animatedOnce = true;
  renderBody(animate);
}

async function startLive() {
  draw();
  let mods;
  try {
    mods = await Promise.all([
      import(`${FB}firebase-app.js`),
      import(`${FB}firebase-auth.js`),
      import(`${FB}firebase-firestore.js`),
      import(`${FB}firebase-app-check.js`).catch(() => null),
    ]);
  } catch {
    state.status = 'error';
    draw();
    return;
  }
  const [A, U, F, C] = mods;
  const app = A.initializeApp(CONFIG);
  try { if (C) C.initializeAppCheck(app, { provider: new C.ReCaptchaV3Provider(RECAPTCHA_KEY), isTokenAutoRefreshEnabled: true }); } catch { /* optional */ }
  const auth = U.getAuth(app);
  const db = F.getFirestore(app);
  fbApi = {
    signIn: () => U.signInWithPopup(auth, new U.GoogleAuthProvider()),
    signOut: () => U.signOut(auth),
  };

  let unsub = null;
  let retry = null;
  const subscribe = () => {
    clearTimeout(retry);
    if (unsub) unsub();
    unsub = F.onSnapshot(F.collection(db, 'tradeframeStats'), { includeMetadataChanges: true }, (snap) => {
      const docs = new Map();
      snap.forEach((d) => { if (/^20\d{2}-\d{2}-\d{2}$/.test(d.id)) docs.set(d.id, toCounts(d.data())); });
      state.docs = docs;
      if (!snap.metadata.fromCache) { state.status = 'live'; state.updatedAt = new Date(); }
      else if (!navigator.onLine) state.status = 'offline';
      draw();
    }, (err) => {
      unsub = null;
      if (err && err.code === 'permission-denied') {
        state.status = 'denied';
      } else {
        state.status = 'error';
        retry = setTimeout(subscribe, 30000);
      }
      draw();
    });
  };

  // Espaces de stockage : document unique ecrit par le collecteur (scripts/usage).
  let unsubUsage = null;
  let retryUsage = null;
  const subscribeUsage = () => {
    clearTimeout(retryUsage);
    if (unsubUsage) unsubUsage();
    unsubUsage = F.onSnapshot(F.doc(db, 'opsUsage', 'current'), (snap) => {
      state.usage = snap.exists() ? snap.data() : null;
      state.usageStatus = snap.exists() ? 'ok' : 'missing';
      renderUsage();
    }, (err) => {
      unsubUsage = null;
      state.usageStatus = err && err.code === 'permission-denied' ? 'denied' : 'error';
      if (state.usageStatus === 'error') retryUsage = setTimeout(subscribeUsage, 60000);
      renderUsage();
    });
  };

  // Inscrits : fiches ecrites par scripts/usage/sync-users.mjs (+ `_sync` = horodatage).
  let unsubPeople = null;
  let retryPeople = null;
  const subscribePeople = () => {
    clearTimeout(retryPeople);
    if (unsubPeople) unsubPeople();
    unsubPeople = F.onSnapshot(F.collection(db, 'tradeframeUsers'), (snap) => {
      const rows = [];
      let meta = null;
      snap.forEach((d) => { if (d.id === '_sync') meta = d.data(); else rows.push({ uid: d.id, ...d.data() }); });
      Object.assign(state, { people: rows, peopleMeta: meta, peopleStatus: 'ok' });
      renderPeople();
    }, (err) => {
      unsubPeople = null;
      state.peopleStatus = err && err.code === 'permission-denied' ? 'denied' : 'error';
      if (state.peopleStatus === 'error') retryPeople = setTimeout(subscribePeople, 60000);
      renderPeople();
    });
  };

  U.onAuthStateChanged(auth, (user) => {
    if (unsub) { unsub(); unsub = null; }
    if (unsubUsage) { unsubUsage(); unsubUsage = null; }
    if (unsubPeople) { unsubPeople(); unsubPeople = null; }
    clearTimeout(retry);
    clearTimeout(retryUsage);
    clearTimeout(retryPeople);
    state.docs = new Map();
    state.usage = null;
    state.usageStatus = 'loading';
    Object.assign(state, { people: null, peopleMeta: null, peopleStatus: 'loading', peopleQ: '' });
    state.animatedOnce = false;
    if (!user) { state.status = 'signin'; state.email = ''; draw(); return; }
    state.email = user.email || '';
    // Same founder list as app.html (assets/tf-founders.js, mirror of
    // tfStatsOwner() in firestore.rules): skip the doomed reads for anyone else.
    if (typeof window.tfIsFounder === 'function' && !window.tfIsFounder(user)) { state.status = 'denied'; draw(); return; }
    state.status = 'loading';
    draw();
    subscribe();
    subscribeUsage();
    subscribePeople();
  });

  window.addEventListener('offline', () => { if (state.status === 'live') { state.status = 'offline'; updateStatus(); } });
  window.addEventListener('online', () => { if (state.status === 'offline') subscribe(); });
}

/* ---------- demo data (?demo=1) ---------- */
function demoDocs(days = 180) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const today = todayKey();
  const docs = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const key = shiftKey(today, -i);
    if (i > 150 && i % 4 === 0) continue; // a few quiet days early on
    const growth = 1 + (days - i) / 45;
    const wd = kDate(key).getUTCDay();
    const week = wd === 0 || wd === 6 ? 0.62 : 1; // traders journal on market days
    const partial = i === 0 ? 0.5 : 1;
    const v = Math.round((34 + rnd() * 22) * growth * week * partial);
    const mobile = Math.round(v * (0.5 + rnd() * 0.12));
    const search = Math.round(v * (0.34 + rnd() * 0.1));
    const social = Math.round(v * (0.22 + rnd() * 0.1));
    const direct = Math.round(v * (0.2 + rnd() * 0.08));
    const cta = Math.round(v * (0.17 + rnd() * 0.09));
    const opens = Math.round(cta * 1.1 + growth * (9 + rnd() * 8) * week * partial);
    const signups = Math.round(cta * (0.26 + rnd() * 0.16));
    docs.set(key, {
      landingVisits: v,
      landingViews: Math.round(v * (1.7 + rnd() * 0.6)),
      landingVisitors: Math.round(v * (0.82 + rnd() * 0.08)),
      landingMobile: mobile, landingDesktop: v - mobile,
      refSearch: search, refSocial: social, refDirect: direct,
      refOther: Math.max(0, v - search - social - direct),
      ctaApp: cta,
      appOpens: opens,
      appVisitors: Math.round(opens * (0.7 + rnd() * 0.1)),
      signups,
      firstTrades: Math.round(signups * (0.42 + rnd() * 0.25)),
      trades: Math.round(opens * (0.55 + rnd() * 0.5)),
      imports: rnd() < 0.35 * growth / 2 ? 1 + Math.round(rnd() * 2) : 0,
      installs: rnd() < 0.3 ? 1 : 0,
    });
  }
  return docs;
}

/** Mesure factice pour ?demo=1 (memes champs que opsUsage/current). */
function demoUsage() {
  const apps = (tf, sw, sh = 0) => ({ tradeframe: { bytes: tf, docs: 0 }, snapweek: { bytes: sw, docs: 0 }, shared: { bytes: sh, docs: 0 }, other: { bytes: 0, docs: 0 } });
  return {
    updatedAt: new Date(Date.now() - 2 * 3600e3),
    plan: { name: 'spark', billingEnabled: false },
    firestore: { usedBytes: 248e6, dataBytes: 181e6, indexBytes: 67e6, docs: 18430, quotaBytes: GIB, source: 'estimate', apps: apps(142e6, 104e6, 2e6) },
    storage: { provisioned: false, usedBytes: 0, quotaBytes: 5e9, note: 'Aucun bucket Cloud Storage : les images sont stockées dans Firestore.' },
    hosting: { usedBytes: 7.1e9, quotaBytes: 10e9, apps: apps(4.3e9, 2.8e9), sites: { 'mon-trading-journal': { versions: 180 }, tradeframe: { versions: 214 }, snapweek: { versions: 96 } } },
    transfer: { available: true, todayBytes: 318e6, quotaBytes: 360e6 },
  };
}

/** Inscrits factices pour ?demo=1 : adresses example.test, clairement fictives. */
function demoPeople() {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const names = ['alice.martin', 'bruno.leroy', 'chloe.dubois', 'david.moreau', 'emma.petit', 'felix.garnier', 'gaelle.roux',
    'hugo.fontaine', 'ines.lambert', 'jules.mercier', 'karim.benali', 'lea.bonnet', 'marc.chevalier', 'nina.robert'];
  const now = Date.now();
  return names.map((n, i) => {
    const created = now - (3 + i * 9 + rnd() * 6) * 86400e3;
    const verified = i % 6 !== 4;
    const google = rnd() < 0.55;
    const hasData = verified || google;
    const trades = hasData ? Math.round(rnd() ** 2 * 180) : 0;
    const pro = hasData && (i === 1 || i === 5 || i === 9);
    return {
      uid: `demo${String(i).padStart(3, '0')}`,
      email: `${n}@example.test`,
      emailVerified: verified || google,
      providers: google ? (i === 3 ? ['google.com', 'password'] : ['google.com']) : ['password'],
      createdAt: new Date(created),
      lastSignInAt: new Date(Math.min(now, created + rnd() * (now - created))),
      disabled: i === 11,
      hasData,
      plan: pro ? 'pro' : 'free',
      proSource: pro ? (i === 1 ? 'unlimited' : i === 5 ? 'month' : 'referral') : null,
      proUntil: pro && i !== 1 ? new Date(now + (8 + i) * 86400e3) : null,
      accounts: hasData ? 1 + (i % 3 === 0 ? 1 : 0) : 0,
      trades,
      lastTradeDate: trades ? shiftKey(todayKey(), -Math.round(rnd() * 12)) : null,
    };
  });
}

/* ---------- start ---------- */
const demo = params.get('demo');
if (demo === 'signin' || demo === 'denied') {
  state.status = demo;
  state.email = 'autre.compte@example.com';
  fbApi = { signIn: async () => { throw new Error('demo'); }, signOut: async () => {} };
  draw();
} else if (demo !== null) {
  Object.assign(state, { demo: true, docs: demoDocs(), status: 'live', updatedAt: new Date(),
    people: demoPeople(), peopleMeta: { updatedAt: new Date(Date.now() - 40 * 60e3) }, peopleStatus: 'ok' });
  if (demo === 'stale') Object.assign(state, { usageStatus: 'ok', usage: { ...demoUsage(), updatedAt: new Date(Date.now() - 3 * 86400e3) } });
  else if (demo === 'nousage') state.usageStatus = 'missing';
  else Object.assign(state, { usageStatus: 'ok', usage: demoUsage() });
  draw();
} else {
  void startLive();
}

// Midnight in Paris: roll to the new day without reloading.
let dayShown = todayKey();
setInterval(() => {
  const k = todayKey();
  if (k !== dayShown) { dayShown = k; if (state.mode === 'dash') renderBody(false); }
  else { renderUsage(); if (!document.activeElement?.closest?.('#people')) renderPeople(); } // « Mis à jour il y a X » reste juste
}, 60000);
