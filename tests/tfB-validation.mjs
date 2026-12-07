// Standalone tests: node tests/tfB-validation.mjs
// Extracts the real pure functions from public/app.html and runs them in vm.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'public', 'app.html'), 'utf8');

const a = src.indexOf('// <TFB-VALIDATION>');
const b = src.indexOf('// </TFB-VALIDATION>');
assert.ok(a > 0 && b > a, 'validation block markers not found in app.html');
let code = src.slice(a, b);

function extractFn(name) {
  const i = src.indexOf('\nfunction ' + name + '(');
  assert.ok(i >= 0, 'function not found: ' + name);
  let j = src.indexOf('{', i), depth = 0, k = j;
  // brace matching that skips strings/regex-free simple cases is enough for these functions
  for (; k < src.length; k++) {
    const c = src[k];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(i, k + 1);
}
code += ['parseCSV', 'findCol', 'parseNumEx'].map(extractFn).join('\n');
const ctx = vm.createContext({});
vm.runInContext(code + '\nthis.api={tfParseRequiredNumber,tfParseOptionalQty,tfParseOptionalDuration,tfTimeRangeError,tfCsvCell,tfRCalc,TF_CSV_NUM_COLS,parseCSV,findCol,parseNumEx};', ctx);
const T = ctx.api;

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('P&L vide / espaces refuse, 0 valide', () => {
  assert.equal(T.tfParseRequiredNumber('').ok, false);
  assert.equal(T.tfParseRequiredNumber('   ').ok, false);
  assert.equal(T.tfParseRequiredNumber(undefined).ok, false);
  assert.deepEqual({ ...T.tfParseRequiredNumber('0') }, { ok: true, v: 0 });
  assert.equal(T.tfParseRequiredNumber('-12.5').v, -12.5);
  assert.equal(T.tfParseRequiredNumber('abc').ok, false);
  assert.equal(T.tfParseRequiredNumber('1e999').ok, false);
  assert.equal(T.tfParseRequiredNumber('NaN').ok, false);
});
t('qty : -1 / 0 / NaN refuses, vide facultatif', () => {
  for (const bad of ['-1', '0', 'NaN', 'abc', '-0.0001', 'Infinity']) assert.equal(T.tfParseOptionalQty(bad).ok, false, bad);
  assert.equal(T.tfParseOptionalQty('').empty, true);
  assert.equal(T.tfParseOptionalQty('  ').ok, true);
  assert.equal(T.tfParseOptionalQty('0.5').v, 0.5);
});
t('duree negative refusee', () => {
  assert.equal(T.tfParseOptionalDuration('-5').ok, false);
  assert.equal(T.tfParseOptionalDuration('NaN').ok, false);
  assert.equal(T.tfParseOptionalDuration('0').ok, true);
  assert.equal(T.tfParseOptionalDuration('').empty, true);
});
t('plage horaire inversee / egale / valide', () => {
  assert.notEqual(T.tfTimeRangeError('18:00', '08:00'), '');
  assert.notEqual(T.tfTimeRangeError('09:00', '09:00'), '');
  assert.notEqual(T.tfTimeRangeError('09:00', ''), '');
  assert.equal(T.tfTimeRangeError('08:00', '20:00'), '');
  assert.equal(T.tfTimeRangeError('00:00', '23:59'), '');
});
t('CSV : nombres signes sans apostrophe, texte protege', () => {
  assert.equal(T.tfCsvCell(-20000, true), '"-20000"');
  assert.equal(T.tfCsvCell(0, true), '"0"');
  assert.equal(T.tfCsvCell(12.345, true), '"12.345"');
  assert.equal(T.tfCsvCell('-7', true), '"-7"');
  assert.equal(T.tfCsvCell(NaN, true), '""');
  assert.equal(T.tfCsvCell(undefined, true), '""');
  assert.equal(T.tfCsvCell('=1+1', false), `"'=1+1"`);
  assert.equal(T.tfCsvCell('-cmd', false), `"'-cmd"`);
  assert.equal(T.tfCsvCell('@SUM(A1)', false), `"'@SUM(A1)"`);
  assert.equal(T.tfCsvCell('+1', false), `"'+1"`);
  assert.equal(T.tfCsvCell('AAPL', false), '"AAPL"');
});
t('rCalc separe de rr', () => {
  assert.equal(T.tfRCalc({ entry: 100, sl: 95, qty: 2, pnl: 20, tp: 0 }), 2);
  assert.equal(T.tfRCalc({ entry: 100, sl: 0, qty: 1, pnl: 5 }), '');
  assert.equal(T.tfRCalc({ entry: 100, sl: 90, tp: 120, qty: 0, pnl: -3 }), -2);
});
t('aller-retour CSV (pertes, decimales, virgules, guillemets, retours ligne, "=")', () => {
  const headers = ['id', 'asset', 'pnlGross', 'pnl', 'qty', 'rr', 'rCalc', 'notes'];
  const trades = [
    { id: 1, asset: 'ES', pnlGross: -20000, pnl: -20002.5, qty: 2, rr: -1.5, notes: 'a, b' },
    { id: 2, asset: '=HYPERLINK("x")', pnlGross: 0.1, pnl: 0.1, qty: 0.25, rr: '', notes: 'dit "oui"\nligne 2' },
    { id: 3, asset: 'BTC', pnlGross: 0, pnl: 0, qty: 1, rr: 0, notes: '=cmd|calc' },
  ];
  const csv = [headers.join(',')].concat(trades.map(tr => headers.map(h => {
    const v = h === 'rCalc' ? T.tfRCalc({ entry: 0 }) : tr[h];
    return T.tfCsvCell(v, T.TF_CSV_NUM_COLS.includes(h));
  }).join(','))).join('\n');
  assert.ok(!/"'-?\d/.test(csv), 'no apostrophe before a number');
  const rows = T.parseCSV(csv);
  assert.equal(rows.length, 4);
  assert.equal(rows[1][2], '-20000');
  assert.equal(Number(rows[1][3]), -20002.5);
  assert.equal(rows[1][7], 'a, b');
  assert.equal(rows[2][1], `'=HYPERLINK("x")`);
  assert.equal(rows[2][7], 'dit "oui"\nligne 2');
  assert.equal(Number(rows[2][4]), 0.25);
  assert.equal(rows[3][3], '0');
  assert.equal(rows[3][7], `'=cmd|calc`);
  // import side: both the new and the old header set find the right columns
  const h = rows[0];
  assert.equal(T.findCol(h, ['pnl', 'p&l']), 3, 'exact pnl wins over pnlGross');
  assert.equal(T.findCol(['id', 'pnlGross', 'pnl', 'rr'], ['pnl']), 2);
  assert.equal(T.findCol(['id', 'pnlGross', 'pnl', 'rr'], ['realized pnl', 'pnl']), 2);
  // old exports wrote '-20000 with an apostrophe: still parsed as a number
  assert.equal(T.parseNumEx("'-20000", 'US').v, -20000);
});

console.log(`\n${n} groups passed`);
