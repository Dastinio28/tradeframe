// Course progress merge (public/assets/courses-data.js): newest stamp wins per course.
import fs from 'node:fs'; import vm from 'node:vm';
const src = fs.readFileSync(new URL('../public/assets/courses-data.js', import.meta.url), 'utf8');
function env(store = {}) {
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const events = [];
  const w = { localStorage: ls, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, dispatchEvent: e => events.push(e.type) };
  w.window = w; vm.createContext(w); vm.runInContext(src, w); return { api: w.tfCourses, store, events };
}
let ok = 0, fail = 0; const eq = (n, a, b) => { const p = JSON.stringify(a) === JSON.stringify(b); p ? ok++ : fail++; if (!p) console.log('FAIL', n, JSON.stringify(a), '!=', JSON.stringify(b)); };
{ const { api } = env({ tf_courses_done: '["risk-management"]' });
  eq('legacy done folded in', api.log()['risk-management'], { d: 1, t: 0 });
  const r = api.merge({}); eq('legacy pushed', r.push, { 'risk-management': { d: true, t: 0 } }); eq('no local change', r.changed, false); }
{ const { api, events } = env();
  const r = api.merge({ 'position-sizing': { d: true, t: 50 }, 'bogus': { d: true, t: 9 } });
  eq('remote pulled', api.done(), ['position-sizing']); eq('changed', r.changed, true); eq('nothing to push', r.push, {}); eq('synced event', events.includes('tf:courses-synced'), true); }
{ const { api } = env();
  api.setDone('asset-classes', true); const t = api.log()['asset-classes'].t;
  const r = api.merge({ 'asset-classes': { d: false, t: t - 1000 } }); eq('newer local wins + push', r.push['asset-classes'].d, true); eq('still done', api.isDone('asset-classes'), true); }
{ const { api } = env();
  api.setDone('asset-classes', true); const t = api.log()['asset-classes'].t;
  api.merge({ 'asset-classes': { d: false, t: t + 1000 } }); eq('newer remote un-done wins', api.isDone('asset-classes'), false); }
{ const { api } = env(); api.setDone('nope', true); eq('unknown slug ignored', api.done(), []); }
{ const { api, events } = env(); api.setDone('trading-sessions', true); eq('local event', events.includes('tf:courses-local'), true); api.setDone('trading-sessions', false); eq('unmark', api.done(), []); }
console.log(`${ok}/${ok + fail} passed`); process.exit(fail ? 1 : 0);
