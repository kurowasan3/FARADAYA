// 全問の答えを、答えとは別の方法（回路シミュレーション・数値計算・真理値表）で確かめる
import { loadProblems, buildBody } from '../tools/build_data.mjs';
import { parseSpec, checkField, parseBool } from '../js/answer.js';
import { compile, freeVars } from '../js/parser.js';
import { buildAnalog } from '../js/lab/net.js';
import { docFrom } from '../js/lab/library.js';
import { Circuit } from '../js/lab/engine.js';
let n = 0, bad = 0, unchecked = [];
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const near = (a, b, t = 1e-3) => Math.abs(a - b) <= t * Math.abs(b) + 1e-9;
const rd = (c, s) => { const [k, r] = s.split(':'), [id, p] = r.split('.'), e = c.el(id); return k === 'N' ? c.v(e.n[+p]) : k === 'V' ? c.elV(e) : k === 'I' ? c.elI(e) : c.elP(e); };
const mk = (src) => { const b = buildAnalog(docFrom(src)); if (b.warn.length) throw new Error(b.warn.join()); return new Circuit(b.els, b.nn); };
const bEval = (a, s) => (a.o === 'v' ? s[a.v] : a.o === 'c' ? a.v : a.o === '!' ? 1 - bEval(a.a, s) : a.o === '+' ? bEval(a.a, s) | bEval(a.b, s) : a.o === '*' ? bEval(a.a, s) & bEval(a.b, s) : bEval(a.a, s) ^ bEval(a.b, s));
for (const p of await loadProblems()) {
  const c = p.chk || {}, fields = parseSpec(buildBody(p).in).parts.flatMap(x => x.fields); let k = 0;
  // 答えの式に値を入れたものと、別に計算した値を比べる
  const cmp = (vals, scope = {}, tol = 1e-6) => vals.forEach((v, i) => { if (v == null) return; const f = fields[i]; if (f.kind !== 'expr') return; k++; ok(near(f.value.fn(scope), v, f.tol ? 5e-3 : tol), `${p.id} (${i + 1})：答え ${f.value.fn(scope)}、別の計算 ${v}`); });
  if (c.v) cmp(c.v, {}, 2e-3);
  if (c.f) for (let s = 1; s <= 3; s++) {
    const names = new Set(); for (const f of fields) if (f.value) freeVars(f.value.ast, names); for (const m of String(c.f).match(/\{[^}]*\}/)[0].matchAll(/[A-Za-zα-ωħ]+(?:_[A-Za-zπ0-9]+|\d+)?/g)) names.add(m[0].replace(/^([A-Za-z])(\d)$/, '$1_$2'));
    const raw = {}; let j = 0; for (const v of [...names].sort()) raw[v] = v === 'n' ? 1 + s : 0.6 + ((s * 0.731 + ++j * 0.377) % 1) * 2.2;
    const alias = { ...raw }; for (const v of Object.keys(raw)) alias[v.replace('_', '')] ??= raw[v];
    if (p.id === 'AC-008') alias.M = raw.M = Math.min(raw.L_1, raw.L_2) * 0.5;
    const ex = { ...raw }; for (const [v, g] of Object.entries(c.vars || {})) ex[v] = g(raw[v]);
    cmp(c.f(alias), ex, c.tol || 1e-6);
  }
  if (c.op) { const m = mk(p.cir); m.op(); m.updateCur(); for (const [s, v, t] of c.op) { k++; ok(near(rd(m, s), v, t || 6e-3), `${p.id}：シミュレーション ${s} = ${rd(m, s)}、答え ${v}`); } }
  if (c.swap) { const m = mk(p.cir.replace(c.swap[0], c.swap[1])); m.op(); m.updateCur(); for (const [s, v] of c.swap[2]) { k++; ok(near(rd(m, s), v), `${p.id}：${s} = ${rd(m, s)}、答え ${v}`); } }
  if (c.tran) { for (const [s, t, v] of c.tran) { const m = mk(p.cir); m.start(); const N = 4000; if (t) for (let i = 0; i < N; i++) m.step(t / N); k++; ok(near(rd(m, s), v, 2e-3), `${p.id}：t=${t} の ${s} = ${rd(m, s)}、答え ${v}`); } }
  if (c.max) { const [s, T, v] = c.max, m = mk(p.cir); m.start(); let x = -1e9; for (let i = 0; i < 8000; i++) { m.step(T / 8000); x = Math.max(x, rd(m, s)); } k++; ok(near(x, v), `${p.id}：最大 ${x}、答え ${v}`); }
  if (c.ac) { const [src, s, f, g, ph, t] = c.ac, m = mk(p.cir), r = m.ac(src, [f])[0], [q, w] = s.split(':'), [id, pin] = w.split('.'), e = m.el(id), V = (i) => (i < 0 ? [0, 0] : [r.re[i], r.im[i]]), a = q === 'N' ? V(e.n[+pin]) : e.k === 'M' ? V(e.n[1]) : V(e.n[0]), b = q === 'N' ? [0, 0] : e.k === 'M' ? V(e.n[2]) : V(e.n[1]), x = a[0] - b[0], y = a[1] - b[1], d = Math.atan2(y, x) * 180 / Math.PI - ph; k++; ok(near(Math.hypot(x, y), g, t || 3e-3) && Math.abs(((d + 540) % 360) - 180) < 1, `${p.id}：交流 ${Math.hypot(x, y)} ∠${Math.atan2(y, x) * 180 / Math.PI}、答え ${g} ∠${ph}`); }
  if (c.mos) for (const [g, d, i] of c.mos) { const m = new Circuit([{ id: 'G', k: 'V', n: [0, -1], p: { v: g } }, { id: 'D', k: 'V', n: [1, -1], p: { v: d } }, { id: 'M', k: 'M', n: [0, 1, -1], p: { vth: 1, k: 2e-3 } }], 2); m.op(); m.updateCur(); k++; ok(near(m.elI(m.el('M')), i), `${p.id}：MOS ${m.elI(m.el('M'))}`); }
  if (c.cube) { const els = [], E = []; for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) E.push([a, a | b]); c.cube.forEach((v, i) => { const to = i ? 1 : 7, nd = (x) => (x === to ? -1 : x > to ? x - 1 : x); const m = new Circuit([...E.map(([a, b], j) => ({ id: 'R' + j, k: 'R', n: [nd(a), nd(b)], p: { r: 1 } })), { id: 'I', k: 'I', n: [-1, nd(0)], p: { v: 1 } }], 7); m.op(); k++; ok(near(m.v(nd(0)), v) && near(fields[i].value.fn({ R: 1 }), v), `${p.id}：立方体 ${m.v(nd(0))}`); }); }
  if (c.bool) { const [e, vs, ones] = c.bool, t = parseBool(e); for (let m = 0; m < 1 << vs.length; m++) { const s = {}; [...vs].forEach((v, i) => { s[v] = m >> (vs.length - 1 - i) & 1; }); k++; ok(bEval(t, s) === (ones.includes(m) ? 1 : 0), `${p.id}：${e} の ${m} 行目`); }
    const f = fields.find(f => f.kind === 'bool' && checkField(f, { mode: 'plain', text: e }).ok === true); if (p.id !== 'LG-007') ok(!!f, `${p.id}：${e} と同じ答えの欄がありません`); }
  if (c.counter) for (let q = 0; q < 4; q++) for (const x of [0, 1]) { const s = { Q0: q & 1, Q1: q >> 1, X: x }; k++; ok(bEval(fields[0].b, s) + 2 * bEval(fields[1].b, s) === (q + x) % 4, `${p.id}：状態 ${q}、X=${x}`); }
  if (c.shift) { const run = (init, fb) => { let s = init, t = 0; do { s = [fb(s), ...s.slice(0, 3)]; t++; } while (s.join() !== init.join() && t < 99); return t; }; const r = [run([1, 0, 0, 0], s => s[3]), run([0, 0, 0, 0], s => 1 - s[3]), run([1, 0, 0, 0], s => s[2] ^ s[3])]; r.forEach((v, i) => { k++; ok(v === c.shift[i] && fields[i].value.fn({}) === v, `${p.id}：周期 ${v}`); }); }
  if (c.routh) { const stable = (K) => { let x = [1, 0, 0]; const h = 2e-3; let m1 = 0, m2 = 0; for (let i = 0; i < 100000; i++) { const f = (y) => [y[1], y[2], -3 * y[2] - 2 * y[1] - K * y[0]], a = f(x), b = f(x.map((v, j) => v + h / 2 * a[j])); x = x.map((v, j) => v + h * b[j]); if (i > 20000 && i < 30000) m1 = Math.max(m1, Math.abs(x[0])); if (i > 90000) m2 = Math.max(m2, Math.abs(x[0])); } return m2 < m1; }; for (const [K, v] of [[5.5, true], [6.5, false]]) { k++; ok(stable(K) === v && fields[0].cond.test({ K }) === v, `${p.id}：K=${K}`); } k++; ok(near(fields[1].value.fn({}), Math.sqrt(2)), p.id); }
  if (!k) unchecked.push(p.id);
}
if (unchecked.length) { bad++; console.log('別の方法で確かめていない問題：', unchecked.join(' ')); }
console.log(`${n - bad} / ${n} 件の照合が一致`); process.exit(bad ? 1 : 0);
