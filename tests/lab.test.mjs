// 実験室の計算：回路エンジン・論理回路・半導体の式を、手で求めた理論値と比べる
import { Circuit, linspace, logspace, spectrum, SimError } from '../js/lab/engine.js';
import { buildAnalog, analyzeNet, wireFlow } from '../js/lab/net.js';
import { Logic, truthTable, minimize, sopTeX, X } from '../js/lab/logic.js';
import { LIB, docFrom, libById } from '../js/lab/library.js';
import { PARTS, defaults, pinPos } from '../js/lab/parts.js';
import { cleanDoc } from '../js/lab/editor.js';
import { decodeDoc, encodeDoc } from '../js/lab/lab.js';
import { parseSI, fmtSI } from '../js/lab/units.js';
import * as S from '../js/lab/semiphys.js';
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } }, near = (a, b, m, t = 2e-3) => ok(Math.abs(a - b) <= t * Math.abs(b) + 1e-9, `${m}：${a}（理論 ${b}）`);
const sim = (id, f = (s) => s) => { const b = buildAnalog(docFrom(f(libById.get(id).src))); return new Circuit(b.els, b.nn); };
const run = (c, T, N, f) => { for (let i = 0; i < N; i++) { c.step(T / N); if (f) f(c, i); } };
const amp = (c, rd, T, N = 4000) => { let lo = 1e9, hi = -1e9; run(c, T, N, () => { const v = rd(); lo = Math.min(lo, v); hi = Math.max(hi, v); }); return [lo, hi]; };
let c;
// ---- 過渡
c = sim('rc-step').start(); run(c, 1e-3, 1000); near(c.elV(c.el('C1')), 5 * (1 - 1 / Math.E), 'RC の充電'); near(c.elI(c.el('C1')), 5e-3 / Math.E, 'RC の電流');
c = sim('rl-step').start(); run(c, 1e-3, 1000); near(c.elI(c.el('L1')), 0.1 * (1 - 1 / Math.E), 'RL の電流');
c = sim('rlc-step').start(); { const a = 2000, w = Math.sqrt(1e8 - a * a), t = 4e-4; run(c, t, 2000); near(c.elV(c.el('C1')), 5 * (1 - Math.exp(-a * t) * (Math.cos(w * t) + a / w * Math.sin(w * t))), 'RLC の減衰振動'); }
c = sim('lc').start(); { const E0 = 12.5e-6; run(c, 5e-3, 20000); near(0.5e-6 * c.elV(c.el('C1')) ** 2 + 0.5e-3 * c.elI(c.el('L1')) ** 2, E0, 'LC の全エネルギーが保存される', 5e-3); }
c = sim('rc-hpf').start(); { const [lo, hi] = amp(c, () => c.elV(c.el('R1')), 0.02, 2000); near(hi, 2, '微分回路の山'); near(lo, -2, '微分回路の谷'); }
// ---- 交流
{ const H = (id, src, el, f, g) => { const m = sim(id), r = m.ac(src, [f])[0], e = m.el(el), v = (k) => (e.n[k] < 0 ? [0, 0] : [r.re[e.n[k]], r.im[e.n[k]]]), a = v(g?.[0] ?? 0), b = g?.length === 1 ? [0, 0] : v(g?.[1] ?? 1); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  near(H('rc-lpf', 'V1', 'C1', 1000 / (2 * Math.PI)), Math.SQRT1_2, 'RC ローパスの遮断周波数'); near(H('rlc-res', 'V1', 'C1', 1e4 / (2 * Math.PI)), 5, '共振の Q'); near(H('op-inv', 'V1', 'U1', 1000, [2]), 10, '反転増幅'); near(H('sallen', 'V1', 'U1', 1 / (2 * Math.PI * 1e4 * Math.sqrt(2e-16)), [2]), Math.SQRT1_2, 'バターワースの遮断周波数', 1e-2);
  const k = 0.026 / 0.025852; ok(H('ce-amp', 'V1', 'R5', 5000) > 85 && H('ce-amp', 'V1', 'R5', 5000) < 97, 'エミッタ接地の利得が約 92'); ok(k > 1, ''); }
// ---- 直流・非線形
c = sim('diode-iv'); { const r = c.sweep('V1', [0.6, 0.6 + 0.025852 * Math.LN10], s => s.elI(s.el('D1'))); near(r[1] / r[0], 10, 'ダイオード：60 mV で 10 倍', 2e-2); }
c = sim('bjt-curve'); c.op(); c.updateCur(); near(c.elI(c.el('Q1')), 3e-3, 'β倍の電流');
c = sim('cmos-inv'); { const r = c.sweep('V1', linspace(0, 5, 51), s => s.v(s.el('M1').n[1])); ok(r[0] > 4.99 && r[50] < 0.01 && r.every((v, i) => !i || v <= r[i - 1] + 1e-6), 'CMOS の伝達特性が単調に下がる'); near(r[25], 2.5, 'しきい値は電源の半分', 0.7); }
c = sim('loading'); { const X1 = logspace(100, 1e5, 301), r = c.sweep('R3', X1, s => s.elP(s.el('R3')), 'r'); near(X1[r.indexOf(Math.max(...r))], 5000, '最大電力の抵抗', 3e-2); near(c.el('R3').p.r, 1e4, '掃引のあと値が元に戻る'); }
c = sim('relax').start(); { let up = [], p = 0; run(c, 0.012, 24000, () => { const v = c.v(c.el('U1').n[2]); if (p < 0 && v >= 0) up.push(c.t); p = v; }); near(up.at(-1) - up.at(-2), 2e-3 * Math.log(3), '無安定マルチバイブレータの周期', 1e-2); }
c = sim('boost').start(); { run(c, 8e-3, 60000); const [lo, hi] = amp(c, () => c.elV(c.el('R1')), 1e-3, 8000); ok(lo > 8.8 && hi < 10, `昇圧チョッパの出力が理想の 10 V より少し低い（${lo} 〜 ${hi}）`); }
// ---- すべての例：警告なしで動き、電力の合計が 0、配線の電流が節点でつり合う
for (const e of LIB.filter(x => x.kind === 'a')) {
  const doc = docFrom(e.src), b = buildAnalog(doc); ok(!b.warn.length, `${e.id}：${b.warn}`); const m = new Circuit(b.els, b.nn).start(!!e.set.op); run(m, e.set.win / 5, 400);
  const P = m.els.map(x => m.elP(x)), sum = P.reduce((a, x) => a + x, 0), mag = P.reduce((a, x) => a + Math.abs(x), 0); ok(Math.abs(sum) < 1e-4 * mag + 1e-9, `${e.id}：電力の合計 ${sum}`);
  for (const k of ['ch']) for (const s of [...(e.set[k] || []), ...(e.set.ac?.ch || []), ...(e.set.dc?.ch || [])]) ok(m.el(s.split(/[:.]/)[1]), `${e.id}：測定の対象 ${s}`);
  const cur = wireFlow(b.A)((id, i) => { const x = m.el(id); return x.I[i]; }), net = new Float64Array(b.A.P.length); b.A.edges.forEach((q, i) => { net[q.a] -= cur[i]; net[q.b] += cur[i]; });
  for (const q of b.A.pins) if (!['GND', 'LB'].includes(q.c.t)) net[q.a] -= m.el(q.c.id).I[q.i]; const im = Math.max(...cur.map(Math.abs), 1e-12);
  b.A.P.forEach((p, i) => { if (!p.pins.some(q => ['GND', 'LB'].includes(q.c.t)) && b.A.edges.some(q => q.a === i || q.b === i) && !b.A.pins.some(q => ['GND', 'LB'].includes(q.c.t) && b.A.island[q.a] === b.A.island[i] && q.a === i)) ok(Math.abs(net[i]) < 1e-3 * im + 1e-9, `${e.id}：節点 ${p.x},${p.y} の電流の和 ${net[i]}`); });
}
// ---- 解けない回路は、わかる言葉で知らせる
{ const b = buildAnalog(docFrom('V1 V 0 2 1 v=5; V2 V 6 2 1 v=3; G1 GND 0 4 | 0 0 6 0; 0 4 6 4')); let m = ''; try { new Circuit(b.els, b.nn).start(); } catch (e) { m = e instanceof SimError ? e.message : 'x'; } ok(/電圧源/.test(m), '電圧源どうしの並列'); ok(/短絡/.test(buildAnalog(docFrom('V1 V 2 0 0 v=5; G1 GND 0 0 | 0 0 4 0')).warn.join()), '短絡の知らせ'); ok(/GND がない/.test(buildAnalog(docFrom('V1 V 2 0 0; R1 R 2 2 0 | 0 0 0 2; 4 0 4 2')).warn.join()), 'GND がないとき'); }
{ const A = analyzeNet(docFrom('R1 R 2 0 0; R2 R 2 4 0 | 0 0 4 4; 0 2 4 2')); ok(A.netOf[A.at(0, 2)] !== A.netOf[A.at(0, 0)], '交わるだけの配線はつながらない'); }
// ---- 論理回路
for (const [id, f] of [['xor-nand', (a, b) => a ^ b], ['gates', (a, b) => a & b]]) { const t = truthTable(docFrom(libById.get(id).src)); ok(t.rows.every(r => r.o[0] === f(...r.i)), `${id} の真理値表`); }
{ const t = truthTable(docFrom(libById.get('fa').src)); ok(t.rows.every(r => r.o[0] * 2 + r.o[1] === r.i[0] + r.i[1] + r.i[2]), '全加算器（Co, S）'); ok(/ラッチ/.test(truthTable(docFrom(libById.get('sr-latch').src)).error), 'ラッチは表にしない'); }
{ const L = new Logic(docFrom(libById.get('ripple').src)), q = L.comps.filter(x => x.t === 'OUT'), seen = []; for (let i = 0; i < 24 * 10; i++) { L.step(); if (i % 24 === 23) seen.push(q.reduce((a, x, k) => a + (L.inOf(x)[0] << k), 0)); } ok(seen.every((v, i) => !i || v === (seen[i - 1] + 1) % 8), `3ビットカウンタ ${seen}`); }
{ const L = new Logic(docFrom(libById.get('hazard').src)), y = L.comps.find(x => x.id === 'Y'); let low = 0; for (let i = 0; i < 200; i++) { L.step(); if (i > 20 && L.inOf(y)[0] === 0) low++; } ok(low > 0 && low < 20, `ハザードが出る（${low}τ）`); }
{ const d = docFrom(libById.get('sr-latch').src), L = new Logic(d), q = d.c.find(x => x.id === 'Q'), s = d.c.find(x => x.id === 'S'), r = d.c.find(x => x.id === 'R'); L.settle(); s.p.v = 1; L.settle(); ok(L.inOf(q)[0] === 1, 'ラッチの保持（1）'); r.p.v = 0; L.settle(); r.p.v = 1; L.settle(); ok(L.inOf(q)[0] === 0, 'ラッチの保持（0）'); }
for (let m = 0; m < 256; m++) { const ones = [...Array(8).keys()].filter(i => m >> i & 1), t = minimize(ones, 3); ok([...Array(8).keys()].every(i => t.some(p => (i & ~p.m) === p.v) === !!(m >> i & 1)), `簡単化 ${m}`); }
ok(sopTeX(minimize([3, 5, 6, 7], 3), ['A', 'B', 'C']).split('+').length === 3, '多数決の積和形');
for (const e of LIB.filter(x => x.kind === 'd')) { const L = new Logic(docFrom(e.src)); ok(!L.warn.length, `${e.id}：${L.warn}`); for (let i = 0; i < 100; i++) L.step(); ok(!L.v.includes(X), `${e.id}：値の決まらない線がある`); }
// ---- 図の読みこみ（外から来るデータ）
for (const e of LIB) { const d = docFrom(e.src), r = decodeDoc(encodeDoc(e.kind, d)); ok(r && r.kind === e.kind && JSON.stringify(r.doc.c.map(x => [x.id, x.t, x.x, x.y, x.p])) === JSON.stringify(d.c.map(x => [x.id, x.t, x.x, x.y, x.p])), `${e.id}：リンクの往復`); ok(e.q.opts.length >= 2 && new Set(e.q.opts).size === e.q.opts.length, e.id); }
{ const d = cleanDoc({ c: [{ id: '<img src=x>', t: 'R', x: 1, y: 1, p: { r: 'abc' } }, { id: 'R1', t: 'constructor', x: 0, y: 0 }, { id: 'N1', t: 'LB', x: 0, y: 0, p: { name: '<b>' } }, { t: 'R', x: 1e9, y: 0 }], w: [[0, 0, 1], [0, 0, 0, 0], [0, 0, 'a', 1], [0, 0, 2, 0]] }); ok(d.c.length === 2 && /^R\d+$/.test(d.c[0].id) && d.c[0].p.r === 1000 && d.w.length === 1, '壊れた図を整える'); ok(decodeDoc('%%%') === null && decodeDoc('e30') === null, '読めないリンク'); }
for (const [t] of Object.entries(PARTS)) { const p = pinPos({ t, x: 0, y: 0, r: 1, p: defaults(t) }); ok(p.every(q => q.every(Number.isInteger)) && new Set(p.map(String)).size === p.length, `${t} の端子`); }
// ---- 単位
near(parseSI('4.7k'), 4700, '4.7k'); near(parseSI('10uF'), 1e-5, '10uF'); near(parseSI('2.2 MΩ'), 2.2e6, '2.2 MΩ'); near(parseSI('5mA'), 5e-3, '5mA'); ok(Number.isNaN(parseSI('abc')), 'abc'); ok(fmtSI(4700, 'Ω') === '4.7 kΩ' && fmtSI(-0.0021, 'A') === '−2.1 mA', fmtSI(4700, 'Ω'));
{ const s = spectrum(Float64Array.from({ length: 4096 }, (_, i) => (i % 64 < 32 ? 1 : -1)), 1 / 4096), at = (f) => s.reduce((a, b) => (Math.abs(b.f - f) < Math.abs(a.f - f) ? b : a)).a; near(at(64), 4 / Math.PI, '方形波の基本波', 1e-2); near(at(192) / at(64), 1 / 3, '第3高調波', 1e-2); }
// ---- 半導体
near(S.niOf(S.MAT.Si, 300), 1e10, 'Si の nᵢ', 0.1); near(S.niOf(S.MAT.GaAs, 300), 2.1e6, 'GaAs の nᵢ', 0.1);
{ const r = S.equilibrium('Si', 300, 1e16, 0); near(r.n, 1e16, 'n 型の電子', 1e-2); near(r.n * r.p, r.ni ** 2, 'np = nᵢ²', 2e-2); const k = S.equilibrium('Si', 60, 1e16, 0); ok(k.n < 0.5e16, '低温で凍結'); const h = S.equilibrium('Si', 900, 1e14, 0); near(h.n, h.p, '高温で真性', 0.05); }
{ const b = S.kronig(0, 5); ok(b.every((x, i) => !i || Math.abs(Math.min(x[0][1], x.at(-1)[1]) - Math.max(b[i - 1][0][1], b[i - 1].at(-1)[1])) < 1e-3), 'P = 0 でギャップなし'); near(b[0].at(-1)[1], 3.80998 * (Math.PI / 5) ** 2, '自由電子のエネルギー'); for (const P of [0.5, 3, 10]) { const q = S.kronig(P, 5); ok(q.every((x, i) => x.every(v => Number.isFinite(v[1])) && (!i || Math.min(x[0][1], x.at(-1)[1]) > Math.max(q[i - 1][0][1], q[i - 1].at(-1)[1]))), `P = ${P} でギャップが開く`); } }
{ const r = S.pn('Si', 300, 1e17, 1e16, 0), v = S.pn('Si', 300, 1e17, 1e16, -3 * r.vbi); near(v.w / r.w, 2, '逆電圧 3Vbi で空乏層が2倍'); near(r.xp * 1e17, r.xn * 1e16, '空乏層の電荷のつり合い'); near(r.emax * r.w / 2, r.vbi, '電界の面積が電位差'); near(S.pnPhi(r, 1e17, 1e16, 0) / r.vbi, r.xp / r.w, '接合での電位'); }
{ const m = S.mos(3e16, 15e-7, 5), th = S.mos(3e16, 15e-7, m.vth); near(th.ps, 2 * m.phiF, 'しきい値で表面電位が 2φF', 2e-2); near(-m.qinv, m.cox * (5 - m.vth), '反転電荷 ≒ Cox(VG − VT)', 0.06); ok(S.mos(3e16, 15e-7, -1).state === '蓄積' && S.mos(3e16, 15e-7, 0.3).state === '空乏', 'MOS の状態'); }
console.log(`${n - bad} / ${n} 件 OK`); process.exit(bad ? 1 : 0);
