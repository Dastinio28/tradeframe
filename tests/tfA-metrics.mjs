// Regression test TF-01/02/03: extracts the real functions from public/app.html (no dependency).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'public', 'app.html'), 'utf8');

function fn(name) {
  const i = html.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'function not found: ' + name);
  let j = html.indexOf('{', i), depth = 0, k = j;
  for (; k < html.length; k++) {
    const c = html[k];
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) break;
  }
  return html.slice(i + 1, k + 1);
}
function line(re) {
  const m = html.match(re);
  assert.ok(m, 'line not found: ' + re);
  return m[0];
}
const src = [
  'var rValue=12500,rHistory=[];',
  fn('tfCmp'),
  fn('getRValueForDate'), fn('pnlToR'), fn('isOpenPosition'), fn('tradeResultDate'),
  fn('byCloseChrono'), fn('closedTrades'), fn('calcStats'), fn('fmtExpR'),
  line(/var TF_POINT_VALUES=\{[^\n]*\};/), line(/var TF_MONTH_CODES='[A-Z]+';/), fn('tfPointValue'),
].join('\n');
// tfCmp uses a collator cache; give it a plain fallback.
const ctx = { Intl, _tfCollator: false };
vm.createContext(ctx);
vm.runInContext('var _tfCollator=false;' + src, ctx);

const T = (pnl, d, result) => ({ pnl, date: '2026/09/' + d, time: '10:00', result: result || (pnl > 0 ? 'WIN' : pnl < 0 ? 'LOSS' : 'BE') });
const near = (a, b, e = 0.006) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const base = [T(133421.15, '01'), T(133421.15, '02'), T(133421.14, '03'), T(-19950, '04'), T(-19950, '05')];

// TF-01/02 reference case, before breakeven: 360363.44 / 5 = 72072.69 -> 5.77R
let s = ctx.calcStats(base);
near(s.totalPnl, 360363.44);
near(s.expectancy, 72072.688);
assert.equal(s.expR.toFixed(2), '5.77');
// After one breakeven trade: /6 = 60060.57 -> 4.80R, breakeven is NOT a loss
s = ctx.calcStats(base.concat([T(0, '06', 'BE')]));
assert.equal(s.total, 6); assert.equal(s.losses, 2);
near(s.expectancy, 60060.573);
assert.equal(s.expR.toFixed(2), '4.80');
assert.equal(ctx.fmtExpR(s), '+4.80R');
near(s.expR, s.expectancy / 12500, 1e-9);

// Only breakeven
s = ctx.calcStats([T(0, '01', 'BE'), T(0, '02', 'BE')]);
assert.equal(s.expectancy, 0); assert.equal(s.expR, 0); assert.equal(s.losses, 0); assert.equal(s.pf, 0);
// No winners
s = ctx.calcStats([T(-100, '01'), T(-300, '02')]);
assert.equal(s.expectancy, -200); assert.equal(s.avgWin, 0); assert.equal(s.expR.toFixed(3), (-200 / 12500).toFixed(3));
// No losers
s = ctx.calcStats([T(100, '01'), T(300, '02')]);
assert.equal(s.expectancy, 200); assert.equal(s.pf, Infinity); assert.equal(s.expPerAvgLoss, null);
// Empty
s = ctx.calcStats([]);
assert.equal(s.expectancy, 0); assert.equal(s.expR, null); assert.equal(ctx.fmtExpR(s), '—');

// TF-03: NQ qty 1, SL 10 pts, TP 20 pts -> risk 200 $, reward 400 $, ratio 2
const pv = ctx.tfPointValue('FUTURE', 'NQ');
assert.deepEqual([pv.known, pv.mult], [true, 20]);
assert.equal(10 * 1 * pv.mult, 200); assert.equal(20 * 1 * pv.mult, 400); assert.equal(20 / 10, 2);
const table = { MNQ: 2, ES: 50, MES: 5, YM: 5, RTY: 50, CL: 1000, GC: 100, NQZ5: 20, '/ES': 50, 'NQ1!': 20 };
for (const [a, m] of Object.entries(table)) assert.equal(ctx.tfPointValue('FUTURE', a).mult, m, a);
assert.equal(ctx.tfPointValue('FUTURE', 'XYZW').known, false);
assert.equal(ctx.tfPointValue('FUTURE', '').known, false);
assert.deepEqual(JSON.parse(JSON.stringify(ctx.tfPointValue('SINGLE_STOCK', 'AAPL'))), { mult: 1, known: true, root: '' });
assert.equal(ctx.tfPointValue('CFD', 'EURUSD').mult, 1);

console.log('tfA-metrics: all assertions passed');
