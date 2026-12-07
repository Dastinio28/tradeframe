// Account preference merge (public/assets/prefs.js): newest stamp wins per key.
import fs from 'node:fs'; import vm from 'node:vm';
const src = fs.readFileSync(new URL('../public/assets/prefs.js', import.meta.url), 'utf8');
const UID = 'AbCdEfGhIjKlMnOpQrStUvWxYz12';
function env(store = {}) {
  const ls = {
    getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; },
    get length() { return Object.keys(store).length; }, key: i => Object.keys(store)[i] ?? null };
  const events = [];
  const w = { localStorage: ls, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, dispatchEvent: e => events.push(e) };
  w.window = w; vm.createContext(w); vm.runInContext(src, w); return { api: w.tfPrefs, store, events };
}
let ok = 0, fail = 0; const eq = (n, a, b) => { const p = JSON.stringify(a) === JSON.stringify(b); p ? ok++ : fail++; if (!p) console.log('FAIL', n, JSON.stringify(a), '!=', JSON.stringify(b)); };
const stamps = s => JSON.parse(s.tf_prefs_t || '{}');

{ const { api, store, events } = env();
  api.set('tf_theme', 'light');
  eq('theme stored', store.tf_theme, 'light'); eq('theme stamped', typeof stamps(store).theme, 'number');
  eq('local event', events.map(e => e.type + ':' + e.detail.key), ['tf:prefs-local:theme']); }
{ const { api, store } = env(); api.set('tf_aff_click_x', '1'); api.set('tf_desktop_hint_seen', '1');
  eq('unsynced key plain', [store.tf_aff_click_x, store.tf_desktop_hint_seen, store.tf_prefs_t], ['1', '1', undefined]); }
{ const { api, store } = env(); api.set('tf_theme', 'neon'); eq('invalid theme not stamped', store.tf_prefs_t, undefined); }
{ const { api, store, events } = env();
  const r = api.merge({ theme: { v: 'light', t: 50 }, hideTv: { v: '1790000000000', t: 60 } });
  eq('remote applied', [store.tf_theme, store.tf_tv_promo_hide], ['light', '1790000000000']);
  eq('changed', r.changed.sort(), ['hideTv', 'theme']); eq('nothing to push', r.push, {});
  eq('synced event', events.some(e => e.type === 'tf:prefs-synced'), true);
  eq('stamp adopted', stamps(store).theme, 50);
  const r2 = api.merge({ theme: { v: 'light', t: 50 } }); eq('idempotent', [r2.changed, r2.push.theme], [[], undefined]); }
{ const { api, store } = env(); api.set('tf_theme', 'dark'); const t = stamps(store).theme;
  const r = api.merge({ theme: { v: 'light', t: t - 1000 } });
  eq('newer local wins + push', [store.tf_theme, r.push.theme], ['dark', { v: 'dark', t }]); }
{ const { api, store } = env(); api.set('tf_theme', 'dark'); const t = stamps(store).theme;
  const r = api.merge({ theme: { v: 'light', t: t + 1000 } });
  eq('newer remote wins', [store.tf_theme, r.changed, r.push], ['light', ['theme'], {}]); }
{ const { api } = env({ tf_theme: 'light', tf_kb_hint: '1' });
  const r = api.merge({}); eq('legacy values pushed with t:0', [r.push.theme, r.push.kbHint], [{ v: 'light', t: 0 }, { v: '1', t: 0 }]); }
{ const { api, store } = env({ tf_theme: 'light' });
  api.merge({ theme: { v: 'dark', t: 10 } }); eq('remote beats legacy', store.tf_theme, 'dark'); }
{ const { api, store } = env({ tf_acct_setup_skip_acc_1: '1' });
  api.set('tf_acct_setup_skip_acc_1', null); const t = stamps(store)['sk_acc_1'];
  eq('removal stamped', [store.tf_acct_setup_skip_acc_1, typeof t], [undefined, 'number']);
  const r = api.merge({ sk_acc_1: { v: '1', t: t - 5 } }); eq('removal pushed as null', r.push.sk_acc_1, { v: null, t }); }
{ const { api, store } = env({ tf_acct_setup_skip_acc_1: '1' });
  stamps(store); store.tf_prefs_t = JSON.stringify({ sk_acc_1: 5 });
  const r = api.merge({ sk_acc_1: { v: null, t: 9 } }); eq('remote removal applied', [store.tf_acct_setup_skip_acc_1, r.changed], [undefined, ['sk_acc_1']]); }
{ const { api, store } = env();
  const bad = { theme: { v: 'neon', t: 1 }, evil: { v: 'x', t: 1 }, tf_cloud_uid: { v: 'x', t: 1 }, hideTv: { v: '<b>', t: 1 }, nav: { v: 'x'.repeat(2001), t: 1 },
    'ad_Bad': { v: '1', t: 1 }, 'exp_default': { v: '0', t: 1 }, 'exp_a b': { v: '0', t: 1 }, kbHint: { v: 5, t: 1 }, hidePartners: { v: '1', t: 'x' }, ad_risk: { v: '1790000000000', t: 3 } };
  const r = api.merge(bad); eq('only valid entries applied', r.changed, ['ad_risk']); eq('storage', Object.keys(store).filter(k => k !== 'tf_prefs_t'), ['tf_ad_hide_risk']); }
{ const { api, store } = env(); api.setUid(UID);
  api.merge({ ['rs_' + UID]: { v: '2', t: 1 }, ['rs_' + 'Z'.repeat(24)]: { v: '2', t: 1 } });
  eq('ref_seen only for own uid', Object.keys(store).filter(k => k.startsWith('tf_ref_seen')), ['tf_ref_seen_' + UID]); }
{ const { api, store } = env(); const remote = {}; for (let i = 0; i < 60; i++) remote['exp_a' + i] = { v: '0', t: 1 };
  store.tf_theme = 'light'; const r = api.merge(remote);
  eq('60-key cap: nothing new pushed', r.push, {}); }
{ const { api, store } = env({ tf_theme: 'light', tf_courses_log: '{}', tf_cloud_uid: 'u', tf_ad_postsave: '5', tf_desktop_hint_seen: '1', tf_partners_hide: '9' });
  api.set('tf_theme', 'dark'); api.clear();
  eq('clear drops synced only', Object.keys(store).sort(), ['tf_ad_postsave', 'tf_cloud_uid', 'tf_courses_log', 'tf_desktop_hint_seen']); }
console.log(`${ok}/${ok + fail} passed`); process.exit(fail ? 1 : 0);
