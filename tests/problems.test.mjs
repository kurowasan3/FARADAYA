// 全問の答えを、答えとは別の方法（回路シミュレーション・数値計算・真理値表）で確かめる
import { loadProblems, buildBody } from '../tools/build_data.mjs';
import { parseSpec, checkField, parseBool, fieldHint, labelUnit } from '../js/answer.js';
import { compile, freeVars } from '../js/parser.js';
import { buildAnalog } from '../js/lab/net.js';
import { docFrom } from '../js/lab/library.js';
import { formatSolution, solutionSections } from '../js/solution.js';
import { texToInput, boldParts } from './tex.mjs';
import { Circuit, linspace, spectrum } from '../js/lab/engine.js';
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
// 解説の「答」の枠：小問ごとに1つあり、枠の答えをそのまま入力すると正解になる
{ let k = 0; for (const p of await loadProblems()) {
  const b = buildBody(p), box = [...solutionSections(formatSolution(b.s)).matchAll(/<span class="aa">([\s\S]*?)<\/span><\/div>/g)].map(m => m[1]), parts = parseSpec(b.in).parts; ok(box.length === parts.length, `${p.id}：答の枠が ${box.length} 個、小問は ${parts.length} 個`);
  parts.forEach((q, i) => { const f = q.fields[0]; if (!box[i] || f.kind === 'self') return; k++; let t = boldParts(box[i]).map(texToInput); t = f.kind === 'tuple' ? `(${t.join(', ')})` : f.kind === 'bool' && t[0].includes('=') ? t[0].split(',')[0].split('=')[1] : t[0].replace(/< *=/g, '<='); const r = checkField(f, { mode: 'plain', text: t }); ok(r.ok === true, `${p.id} (${i + 1})：解説の答え「${t}」が不正解になる ${r.error || ''}`); }); } ok(k > 300, `解説の答えの照合 ${k}`);
  const aa = (h) => [...solutionSections(h).matchAll(/<span class="aa">([\s\S]*?)<\/span>/g)].map(m => m[1]).join('|');
  ok(aa('$\\Delta V=26\\times2.30\\fallingdotseq\\boldsymbol{60}\\ \\mathrm{mV}$') === '$\\Delta V\\fallingdotseq\\boldsymbol{60}\\ \\mathrm{mV}$' && aa('$26\\ln2\\fallingdotseq\\boldsymbol{18}$') === '$\\fallingdotseq\\boldsymbol{18}$' && aa('$I_B\\geqq\\boldsymbol{0.1}$') === '$I_B\\geqq\\boldsymbol{0.1}$', '≒・≧ が枠から落ちない');
  ok(aa('$Z=\\boldsymbol R$') === '$Z=\\boldsymbol R$' && !aa('$\\boldsymbol F=q\\boldsymbol E$') && !aa('速度 $\\boldsymbol v$ で動く'), '1文字の答えとベクトルの記号を分ける'); }
// 誤答の選択肢が、正解と同じ値（別の書き方）になっていないこと
for (const p of await loadProblems()) { const F = parseSpec(buildBody(p).in).parts.flatMap(x => x.fields); p.a.forEach((a, i) => { for (const d of a[2] || []) ok(checkField(F[i], { mode: 'plain', text: d }).ok === false, `${p.id} (${i + 1})：誤答 ${d} が正解になる`); }); }
// 書き方だけが違う答えは正解にし、値が違う答えは正解にしない（全問の欄で）
{ const sup = (e) => [...String(e)].map(c => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])).join(''), wide = (s) => s.replace(/[!-~]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)), yes = {}, F = [];
  for (const p of await loadProblems()) for (const f of parseSpec(buildBody(p).in).parts.flatMap(x => x.fields)) if (f.kind !== 'self') F.push([p.id, f]);
  for (const [id, f] of F) { const at = (t) => checkField(f, { mode: 'plain', text: t }), good = (k, t) => { yes[k] = (yes[k] || 0) + 1; const r = at(t); ok(r.ok === true, `${id}：${k}「${t}」が不正解になる ${r.error || ''}`); }, wrong = (t) => ok(at(t).ok !== true, `${id}：違う答え「${t}」が正解になる`), s = f.src;
    good('全角', wide(s)); if (f.kind !== 'expr') continue; const num = !freeVars(f.value.ast).size, v = num ? f.value.fn({}) : null, u = labelUnit(f.label);
    good('左辺つき', `X_{out}=${s}`); good('関数の左辺つき', `v(t) = ${s}`); if (s.includes('^')) good('**', s.replace(/\^/g, '**'));
    if (/_/.test(s)) { good('添字の _ なし', s.replace(/_/g, '')); good('添字の数字', s.replace(/_(\d)/g, (_, d) => '₀₁₂₃₄₅₆₇₈₉'[d])); } if (s.includes('ω')) good('ω を w', s.replace(/ω/g, 'w'));
    if (num) { if (u) for (const [k, t] of [['単位', `${s} ${u}`], ['単位を詰める', s + u], ['単位〔〕', `${s}〔${u}〕`], ['単位[]', `${s} [${u}]`]]) good(k, t); if (Number.isInteger(v) && Math.abs(v) >= 1000) good('桁区切り', v.toLocaleString('en')); if (v) { const [a, e] = v.toExponential(12).split('e'); for (const m of ['×', '・', 'x']) good('指数 ' + m, `${+a}${m}10^${+e}`); good('指数 ⁻³', `${+a}×10${sup(+e)}`); for (const q of [2, -1, 1.05, 0.1, 1000]) wrong(String(v * q)); } if (f.tol) for (const h of ['約', '≒', 'I≒']) good(h, h + s); }
    else for (const t of [`2(${s})`, `1.001(${s})`, `-(${s})`, `1/(${s})`]) wrong(t); }
  ok(Object.keys(yes).length >= 18, `調べた書き方 ${Object.keys(yes)}`);
  const V = (spec, t) => checkField(parseSpec(spec).parts[0].fields[0], { mode: 'plain', text: t });
  for (const [sp, t, w] of [['1e-9', '2e-9', false], ['1e-9', '0', false], ['1e-9', '1.0e-9', true], ['0', '0', true], ['0', '1e-9', false], ['0<K<6', 'K>0, K<6', true], ['0<K<6', '0＜K＜6', true], ['0<K<6', 'K>0', false], ['0<K<6', '0<K, K<5', false], ['x<-3 または 3<x', 'x<-3, 3<x', true], ['{1,-2}', 'x=1 または x=-2', true], ['{1,-2}', '1, 2', false], ["論理{A B' + C}", 'A·B̅+C', true], ["論理{A B' + C}", 'A and not B or C', true], ["論理{A B' + C}", 'A and B or C', false], ['$I$〔A〕：1/3', '1/3A', true], ['V_H L/(V W B)', 'VH L/(VWB)', true], ['V_H L/(V H)', 'VH L/(VH)', false]]) ok((V(sp, t).ok === true) === w, `${sp} に「${t}」`);
  for (const [sp, t] of [['$I$〔A〕：1/3', '1/3 mA'], ['$I$〔mA〕：4', '4 A'], ['K R', 'kR'], ['0<K<6', '0<k<6']]) ok(V(sp, t).syntax === true, `${sp} に「${t}」は、不正解に数えずに知らせる`); }
// 答えが数の欄では、丸めない（分数や √ のまま）ことを入力欄で知らせる。文字式の欄には出さない
for (const p of await loadProblems()) for (const f of parseSpec(buildBody(p).in).parts.flatMap(x => x.fields)) if (f.kind === 'expr' && !f.tol) ok(/丸めずに/.test(fieldHint(f)) === !/[A-Za-zα-ω]/.test(f.value.src.replace(/sqrt|log|π|\be\b/g, '')), `${p.id}：入力欄の案内 ${f.value.src}`);
// 図と答えの照合：上で図の回路を動かしていない問題（文字式だけの答え）も、図に値を入れて動かし、答えと比べる
{ const P = new Map((await loadProblems()).map(p => [p.id, p])), seen = new Set();
  const ans = (id, i, s) => parseSpec(buildBody(P.get(id)).in).parts.flatMap(x => x.fields)[i].value.fn(s);
  const cir = (id, ...sub) => { seen.add(id); let s = P.get(id).cir; for (const [a, b] of sub) { if (!s.includes(a)) throw new Error(`${id}：図に ${a} がない`); s = s.replace(a, b); } const b = buildAnalog(docFrom(s)); return new Circuit(b.els, b.nn); };
  const eq = (id, v, w, t = 3e-3) => ok(Math.abs(v - w) <= t * Math.abs(w), `${id}：図の回路 ${v}、答え ${w}`);
  const go = (m, T, N, f) => { m.start(); for (let i = 0; i < N; i++) { m.step(T / N); f(m, i); } return m; };
  { const val = { V: 9, R_1: 1000, R_2: 2000, R1: 1000, R2: 2000 }, c = (x) => cir('DC-004', ['V1 V 0 2 1', 'V1 V 0 2 1 v=9'], ['R2 R 7 2 1', `R2 R 7 2 1 r=2k; RL R 10 2 1 r=${x}`]), a = c(1e9), R0 = ans('DC-004', 1, val), b = c(R0); a.op(); b.op(); b.updateCur(); eq('DC-004', a.elV(a.el('RL')), ans('DC-004', 0, val)); eq('DC-004', b.elP(b.el('RL')), ans('DC-004', 2, val)); eq('DC-004', b.elV(b.el('RL')) * 2, ans('DC-004', 0, val)); }
  { const val = { V: 5, L: 1e-2, C: 1e-6 }; let i = 0, v = 0; go(cir('TR-006', ['r=40', 'r=1m']), 1e-3, 4000, m => { i = Math.max(i, m.elI(m.el('L1'))); v = Math.max(v, m.elV(m.el('C1'))); }); eq('TR-006', i, ans('TR-006', 1, val)); eq('TR-006', v, ans('TR-006', 2, val));
    const over = (k) => { let x = 0; go(cir('TR-006', ['r=40', `r=${k * ans('TR-006', 0, val)}`]), 3e-3, 6000, m => { x = Math.max(x, m.elV(m.el('C1'))); }); return x > 5.0005; }; ok(over(0.8) && !over(1.02), 'TR-006：臨界減衰の境目'); }
  { let a = 0, b = 0; const N = 4000; go(cir('DI-003', ['D1 D 3 0 0', 'D1 D 3 0 0 vf=0.1'], ['a=10', 'a=100']), 0.02, N, m => { const v = m.elV(m.el('R1')); a += v / N; b += v * v / N; }); eq('DI-003', a, ans('DI-003', 0, { V_m: 100 }), 1e-2);   /* 許容差はダイオードの電圧降下の分 */ eq('DI-003', Math.sqrt(b), ans('DI-003', 1, { V_m: 100 }), 1e-2); }
  { let a = 0, c = 0; const N = 4000; go(cir('DI-005', ['vf=0.2', 'vf=0.1'], ['a=10', 'a=100'], ['v=5', 'v=50']), 0.02, N, m => { a += m.v(m.el('R1').n[1]) / N; c += (m.elI(m.el('D1')) > 1e-4) / N; }); eq('DI-005', c, ans('DI-005', 0, {}), 1e-2); eq('DI-005', a, ans('DI-005', 1, { V: 100 }), 2e-2); }
  { const at = (v, r) => { const m = cir('DI-006', ['v=10', `v=${v}`], ['r=1k', `r=${r}`]); m.op(); m.updateCur(); return m; }, R = ans('DI-006', 0, {}), a = at(10, R * 1.3), b = at(10, R * 0.8), c = at(15, 1e9); eq('DI-006', a.elV(a.el('R2')), 5, 2e-2); eq('DI-006', b.elV(b.el('R2')), 10 * 200 / 450, 2e-2); eq('DI-006', c.elP(c.el('Z1')) * 1e3, ans('DI-006', 1, {}), 2e-2); }
  { const val = { V_s: 12, R_1: 5, R_2: 10, R1: 5, R2: 10 }, m = cir('OP-006'), x = linspace(-10, 10, 2001), r = m.sweep('V1', [...x, ...[...x].reverse()], q => q.v(q.el('U1').n[2])), sw = [...x, ...[...x].reverse()].filter((_, i) => i && r[i] * r[i - 1] < 0); ok(sw.length === 2, 'OP-006：切り替わりが2回'); eq('OP-006', sw[0], ans('OP-006', 0, val), 5e-3); eq('OP-006', sw[0] - sw[1], ans('OP-006', 1, val), 5e-3);
    const n = cir('OP-006', ['r=5k', `r=${ans('OP-006', 2, {}) * 1e3}`]), q = n.sweep('V1', [...x, ...[...x].reverse()], z => z.v(z.el('U1').n[2])), s2 = [...x, ...[...x].reverse()].filter((_, i) => i && q[i] * q[i - 1] < 0); ok(Math.abs(s2[0] - s2[1] - 2) < 0.03, `OP-006：幅 ${s2[0] - s2[1]}`); }
  { const y = []; go(cir('SC-007'), 8e-3, 4096, m => y.push(m.elV(m.el('V1')))); const sp = spectrum(y, 8e-3 / 4096), A = (f) => sp.reduce((a, b) => (Math.abs(b.f - f) < Math.abs(a.f - f) ? b : a)).a; eq('SC-007', A(1000), ans('SC-007', 0, { A: 1 }), 1e-2); eq('SC-007', A(3000) / A(1000), ans('SC-007', 1, {}), 1e-2); }
  // これから図つきの問題を足したときも、図を動かす照合を必ず付ける
  for (const p of P.values()) if (p.cir) ok(seen.has(p.id) || ['op', 'swap', 'tran', 'max', 'ac', 'bool'].some(k => p.chk?.[k]), `${p.id}：図の回路を動かす照合がない`); }
if (unchecked.length) { bad++; console.log('別の方法で確かめていない問題：', unchecked.join(' ')); }
console.log(`${n - bad} / ${n} 件の照合が一致`); process.exit(bad ? 1 : 0);
