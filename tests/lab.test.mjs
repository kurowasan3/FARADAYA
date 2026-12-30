// 実験室の計算：回路エンジン・論理回路・半導体の式を、手で求めた理論値と比べる
import { Circuit, linspace, logspace, spectrum, scopeSpectrum, SimError, bodeSummary, sweepMax, sweepBoth, hysteresis } from '../js/lab/engine.js';
import { Scope } from '../js/lab/plot.js';
import { buildAnalog, analyzeNet, wireFlow, touching } from '../js/lab/net.js';
import { Logic, truthTable, minimize, sopTeX, X } from '../js/lab/logic.js';
import { LIB, docFrom, libById } from '../js/lab/library.js';
import { PARTS, defaults, pinPos, leadPos } from '../js/lab/parts.js';
import { cleanDoc, cleanSet, Editor, mergeOverlap } from '../js/lab/editor.js';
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
// ---- 精度と、解けないときの知らせ（節点番号で直接組む。答えはすべて手計算の式）
{ const V = (a, b, p) => ({ id: 'V', k: 'V', n: [a, b], p }), R = (id, a, b, r) => ({ id, k: 'R', n: [a, b], p: { r } }), C = (a, b, c, v0 = 0) => ({ id: 'C', k: 'C', n: [a, b], p: { c, v0 } }), L = (a, b, l) => ({ id: 'L', k: 'L', n: [a, b], p: { l } });
  const I = (m, id) => m.elI(m.el(id)), fails = (f, re, msg) => { let e = null; try { f(); } catch (x) { e = x; } ok(e instanceof SimError && re.test(e.message), `${msg}：${e && e.message}`); };
  let m = new Circuit([V(0, -1, { v: 5 }), R('R', 0, 1, 1e3), C(1, -1, 1e-6)], 2).start(); near(I(m, 'C'), 5e-3, 't = 0 の直後のコンデンサの電流'); near(m.els.reduce((a, e) => a + m.elP(e), 0) + 1, 1, 't = 0 の電力の合計が 0');
  // 刻み（5 μs・1 μs）より速い 1 MHz の減衰振動。粗すぎるときは coarse で知らせる
  const cc = 1 / (4 * Math.PI ** 2 * 1e6), rlc = () => new Circuit([L(0, -1, 1e-6), C(0, -1, cc, 1), R('R', 0, -1, 1e-5 / cc)], 1).start();
  m = rlc(); run(m, 2e-5, 20); near(m.x[0], Math.exp(-1), '刻みより速い振動も正しく減衰する', 2e-2); ok(!m.coarse, '足りる刻みでは警告しない');
  m = rlc(); run(m, 2e-3, 20); ok(m.coarse, '刻みが足りないときは coarse');
  m = sim('relax').start(); run(m, 0.01, 2000); ok(!m.coarse, '切り替わりの瞬間だけの粗さでは警告しない');
  // 三角波の角で台形則が振動しない：電流は ±4AfC
  m = new Circuit([V(0, -1, { w: 'tri', a: 1, f: 1000 }), R('R', 0, 1, 1), C(1, -1, 1e-9)], 2).start(); { let e = 0; run(m, 2e-3, 194, (q) => { const ph = (q.t * 1000 + 0.25) % 0.5; if (q.t > 1e-4 && ph > 0.03 && ph < 0.47) e = Math.max(e, Math.abs(Math.abs(I(q, 'C')) - 4e-6)); }); ok(e < 4e-8, `三角波とコンデンサの電流のずれ ${e}`); }
  // 細いパルス（デューティ比 1 %、1周期 100 歩）でも平均が合う
  m = new Circuit([V(0, -1, { w: 'sq', a: 0.5, off: 0.5, f: 1000, d: 1 }), R('R', 0, 1, 1e3), C(1, -1, 1e-5)], 2).start(); run(m, 0.1, 1e4); { let s = 0; run(m, 1e-3, 100, q => { s += q.x[1] / 100; }); near(s, 0.01, 'PWM 1 % の平均', 1e-3); }
  // 動作点から始めるときの電源は t = 0 の値
  m = new Circuit([V(0, -1, { w: 'step', v: 5, t0: 1e-3 }), R('R', 0, 1, 1e3), C(1, -1, 1e-6)], 2).start(true); run(m, 9e-4, 90); near(m.x[1] + 1, 1, 'ステップの前は 0 V'); run(m, 1.1e-3, 110); near(m.x[1], 5 * (1 - 1 / Math.E), 'ステップの 1τ 後');
  // 計算用の漏れにしか流れない電流：もっともらしい数を出さずに知らせる
  const io = () => new Circuit([{ id: 'I1', k: 'I', n: [-1, 0], p: { v: 1e-3 } }, R('R', 0, 1, 1e3)], 2); fails(() => io().op(), /電流源（I1）/, '行き先のない電流源（動作点）'); fails(() => io().start(), /電流源（I1）/, '行き先のない電流源（過渡）');
  // 電源を変圧器・コイルに直結：交流は解ける。直流の電圧がかかり続けるなら動作点はない
  const tr = (v) => new Circuit([V(0, -1, { v }), { id: 'T', k: 'T', n: [0, -1, 1, -1], p: { l: 1, n: 2, kc: 0.999 } }, R('R', 1, -1, 1e6)], 2); near(tr(0).ac('V', [1000])[0].re[1], 0.4995, '変圧器の電圧比 k/n'); fails(() => tr(5).op(), /コイル/, 'コイルに直流電圧');
  // 共振の山とノッチの谷：粗い周波数の並びからでも読める
  const f0 = 1623.4, w = 2 * Math.PI * f0, l = 1e-3, c2 = 1 / (w * w * l), q = (out, Q) => { const x = new Circuit([V(0, -1, { v: 0 }), R('R', 0, 1, w * l / Q), L(1, 2, l), C(2, -1, c2)], 3), g = (r) => { const [a, b] = out; return Math.hypot(r.re[a] - (b < 0 ? 0 : r.re[b]), r.im[a] - (b < 0 ? 0 : r.im[b])); }, r = x.ac('V', logspace(10, 1e6, 241), g); return bodeSummary(r.map(z => z.f), r.map(z => 20 * Math.log10(g(z)))); };
  let b = q([0, 1], 100); near(10 ** (b.top / 20), 1, '共振の山（Q = 100）'); near(b.f0, f0, '共振周波数', 1e-4); near(b.Q, 100, '帯域幅から求めた Q', 5e-3); ok(b.kind === 'pass', '帯域通過'); near(10 ** (q([2, -1], 100).top / 20), 100, 'コンデンサの電圧は Q 倍');
  b = q([1, -1], 5); ok(b.kind === 'stop', 'ノッチは帯域阻止と判定'); near(b.f0, f0, 'ノッチの谷', 1e-3); near(b.Q, 5, 'ノッチの Q', 5e-3); }
near(parseSI('500f') * 1e15, 500, '500f はフェムト'); near(parseSI('10F'), 10, '10F はファラド'); near(parseSI('2.2pf') * 1e12, 2.2, '2.2pf'); for (const v of [1e-15, 4.7e-13, 3.3e-12, 1e-6, 2.2e3]) near(parseSI(fmtSI(v, '', 4).replace(' ', '')) / v, 1, `値の欄の往復 ${v}`);
{ const A = analyzeNet(docFrom('R1 R 2 0 0; R2 R 6 0 0; R3 R 4 2 1')); ok(A.dots.length === 1 && String(A.dots[0]) === '4,0', '端子が3つ集まる点に接続の印'); }
// ---- スペクトル：1画面に入る周期の数によらず、山の周波数と振幅が正しい（画面と同じ刻み・長さの波形で）
for (const cyc of [2.5, 5, 5.125, 7.13, 39, 45, 100, 240, 300, 500, 600]) {
  const h = Math.min(1 / 1000, 1 / cyc / 100), t = Float64Array.from({ length: Math.round(2.3 / h) }, (_, i) => i * h), y = Array.from(t, x => 3 + Math.sin(2 * Math.PI * cyc * x)), s = scopeSpectrum(t, [y]), P = s.peaks[0];
  near(P[0].a, 1, `スペクトル ${cyc} 周期：振幅`, 1e-2); near(P[0].f, cyc, `スペクトル ${cyc} 周期：周波数`, 5e-3); const i = s.a[0].indexOf(Math.max(...s.a[0])); near(s.a[0][i], 1, `${cyc} 周期：グラフの山の高さ`, 1e-2); ok(Math.abs(s.f[i] - cyc) <= s.df, `${cyc} 周期：グラフの山の位置 ${s.f[i]}`); ok(P.slice(1).every(q => q.a < 0.03), `${cyc} 周期：偽の山がない`); ok(s.f.length <= 1281, '点の数'); }
{ const t = Array.from({ length: 2300 }, (_, i) => i / 1000), two = scopeSpectrum(t, [t.map(x => Math.sin(2 * Math.PI * 20 * x) + 0.1 * Math.sin(2 * Math.PI * 333.3 * x)), t.map(() => 5)]);
  near(two.peaks[0][1].f, 333.3, '小さい高い成分の周波数', 5e-3); near(two.peaks[0][1].a, 0.1, '小さい高い成分の振幅', 1e-2); ok(two.f[two.f.length - 1] > 333, '振幅 5 % 以上の成分は画面に入る'); ok(two.peaks[1].length === 0, '直流だけなら山はない');
  const z = [...Array.from({ length: 1000 }, (_, i) => i * 1e-3), ...Array.from({ length: 1000 }, (_, i) => 1 + i * 1e-4)], s = scopeSpectrum(z, [z.map(x => Math.sin(2 * Math.PI * 200 * x))]); near(s.peaks[0][0].f, 200, '横軸を変えて刻みが混ざっても、そろった区間だけを使う', 5e-3); ok(scopeSpectrum(t.slice(0, 100), [t.slice(0, 100)]) === null, '短すぎる波形は計算しない'); }
{ let e = 0, seen = 0; for (let c = 0.7; c < 12; c += 0.13) for (const ph of [0, 1, 2]) { const t = Array.from({ length: 1100 }, (_, i) => i / 1024), q = scopeSpectrum(t, [t.map(x => Math.sin(2 * Math.PI * c * x + ph))]).peaks[0][0]; if (!q) continue; if (q.rough) seen++; else e = Math.max(e, Math.abs(q.a - 1), Math.abs(q.f / c - 1)); } ok(e < 0.02, `「約」の付かない山のずれは 2 % 以内：${e}`); ok(seen > 0, '周期が足りない山には「約」が付く'); }
{ const f = (T) => { const t = Array.from({ length: 1100 }, (_, i) => i * T / 1024), P = scopeSpectrum(t, [t.map(x => 0.5 + [1, 2, 3, 4, 5].reduce((a, k) => a + Math.sin(2 * Math.PI * 50 * k * x + k) / k, 0))]).peaks[0]; return P; }; ok(f(0.05).filter(q => q.a > 0.1).every(q => q.rough), '分解能の 2.5 倍しか離れていない高調波は「約」'); const P = f(0.21).slice(0, 5); ok(P.every(q => !q.rough), '離れていれば「約」は付かない'); P.forEach((q, i) => { near(q.f, 50 * (i + 1), '高調波の周波数', 5e-3); near(q.a, 1 / (i + 1), '高調波の振幅', 2e-2); }); }
// ---- オシロの測定値：画面と同じ手順（トリガ → 画面の範囲 → 測定）で、理論値と比べる
{ const mk = (win, ppw, ...f) => { const s = Object.create(Scope.prototype), t = Array.from({ length: Math.round(2.3 * ppw) }, (_, i) => i * win / ppw); Object.assign(s, { trig: true, win, t, ch: f.map(g => ({ y: t.map(g) })) }); s.t0 = s.startT(); return s; }, S = (f, a = 0) => (x) => Math.sin(2 * Math.PI * f * x + a);
  const chk = (name, s, f, mean, rms, tol = 3e-3) => { const m = s.measure(s.ch[0]); if (f == null) ok(m.f === null, `${name}：周波数は出さない ${m.f}`); else { near(m.f, f, `${name}：周波数`, tol); near(m.mean + 1, mean + 1, `${name}：平均`, tol); near(m.rms, rms, `${name}：実効値`, tol); } };
  for (const c of [1.1, 1.7, 2.3, 5, 5.3, 40, 200]) chk(`正弦波 ${c} 周期`, mk(1, Math.max(1000, 100 * c), S(c)), c, 0, Math.SQRT1_2);
  chk('1周期に満たない', mk(1, 1000, S(0.8)), null);
  chk('第3高調波', mk(1, 1000, x => S(5)(x) + 0.5 * S(15)(x)), 5, 0, Math.sqrt(0.625)); chk('1周期に何度も横切る', mk(1, 1000, x => S(5)(x) + 0.9 * S(35)(x)), 5, 0, Math.sqrt(0.905)); chk('小さな速い揺れ', mk(1, 4000, x => S(5)(x) + 0.1 * S(175)(x)), 5, 0, Math.sqrt(0.505), 1e-2);
  chk('10 % のパルス', mk(1, 1000, x => ((x * 5 + 1e-6) % 1 < 0.1 ? 1 : 0)), 5, 0.1, Math.sqrt(0.1), 1e-2); chk('方形波', mk(1, 1000, x => ((x * 5.3) % 1 < 0.5 ? 1 : -1)), 5.3, 0, 1, 5e-3); chk('大きな直流に小さな交流', mk(1, 1000, x => 5 + 1e-3 * S(5)(x)), 5, 5, 5); chk('直流', mk(1, 1000, () => 5), null); chk('指数関数', mk(1, 1000, x => 1 - Math.exp(-x)), null);
  { const s = mk(1, 1000, x => Math.exp(-x) * S(5)(x)); near(s.measure(s.ch[0]).f, 5, '減衰振動の周波数', 1e-2); }
  for (const d of [-170, -90, -45, 0, 30, 90, 179]) for (const c of [1.7, 5.3]) { const s = mk(1, 1000, S(c), x => 2 + 0.3 * S(c, d * Math.PI / 180)(x)), m = s.ch.map(z => s.measure(z)); if (m[1].T) ok(Math.abs(s.phase(s.ch[0], s.ch[1], m[0], m[1]) - d) < 0.3, `位相差 ${d}°・${c} 周期：${s.phase(s.ch[0], s.ch[1], m[0], m[1])}`); else ok(c < 2, `位相差 ${d}°・${c} 周期が出ない`); }
  { const s = mk(1, 1000, S(5), S(7)), m = s.ch.map(z => s.measure(z)); ok(s.phase(s.ch[0], s.ch[1], m[0], m[1]) === null, '周波数が違えば位相差は出さない'); } }
// ---- 正帰還で一瞬に切り替わる回路：止まらずに計算でき、実際に浮遊容量を付けて解いた結果・理論と合う
{ const V = (id, a, p) => ({ id, k: 'V', n: [a, -1], p }), R = (id, a, b, r) => ({ id, k: 'R', n: [a, b], p: { r } }), C = (id, a, b, c, v0 = 0) => ({ id, k: 'C', n: [a, b], p: { c, v0 } }), Q = (id, ...n) => ({ id, k: 'Q', n, p: { beta: 100 } });
  const mv = (cp) => [V('V', 0, { w: 'dc', v: 5 }), R('Rc1', 0, 1, 1e3), R('Rc2', 0, 2, 1e3), R('Rb1', 0, 3, 47e3), R('Rb2', 0, 4, 47e3), C('C1', 1, 4, 1e-7, 0.1), C('C2', 2, 3, 1e-7), Q('Q1', 3, 1, -1), Q('Q2', 4, 2, -1), ...(cp ? [1, 2, 3, 4].map(i => C('P' + i, i, -1, cp)) : [])];
  const T = (cp, h) => { const c = new Circuit(mv(cp), 5), up = []; let p = 0, lo = 0, kcl = 0; c.start(); while (c.t < 0.04) { c.step(h); const v = c.v(1); if (p < 2.5 && v >= 2.5) up.push(c.t - h * (v - 2.5) / (v - p)); p = v; lo = Math.min(lo, c.v(4)); let i = 0; for (const e of c.els) e.n.forEach((n, k) => { if (n === 3) i += e.I[k]; }); kcl = Math.max(kcl, Math.abs(i)); } return { T: (up.at(-1) - up[1]) / (up.length - 2), lo, kcl, coarse: c.coarse }; };
  const a = T(0, 1e-5), b = T(1e-11, 1e-5); near(a.T, b.T, '非安定マルチの周期：浮遊容量 10 pF を付けた計算と同じ', 3e-3); near(a.lo, b.lo, '切り替わりで下がるベースの電圧', 1e-2); near(T(0, 1e-4).T, a.T, '粗い刻みでも同じ周期', 5e-3); near(a.T, 2 * 47e3 * 1e-7 * Math.log((5 - a.lo) / (5 - 0.55)), '周期の理論値（2RC ln）', 3e-2); ok(a.kcl < 1e-6 && !a.coarse, `節点の電流の和 ${a.kcl}`);
  const st = (cp) => { const c = new Circuit([V('V', 0, { w: 'dc', v: 12 }), V('Vi', 1, { w: 'tri', a: 4, off: 4, f: 100 }), R('Rb', 1, 2, 1e3), Q('Q1', 2, 3, 4), R('Rc1', 0, 3, 4.7e3), R('R1', 3, 5, 2.2e4), R('R2', 5, -1, 2.2e4), Q('Q2', 5, 6, 4), R('Rc2', 0, 6, 1e3), R('Re', 4, -1, 220), ...(cp ? [2, 3, 4, 5, 6].map(i => C('P' + i, i, -1, cp)) : [])], 7), x = []; let p = null; c.start(); while (c.t < 0.02) { c.step(5e-6); const v = c.v(6) > 9; if (p !== null && v !== p) x.push([v, c.v(1)]); p = v; } const m = (d) => { const y = x.filter(q => q[0] === d).map(q => q[1]); return y.reduce((s, v) => s + v, 0) / y.length; }; return [m(true), m(false), x.length]; };
  const s = st(0), q = st(1e-12); near(s[0], q[0], 'トランジスタのシュミット回路：上がるときのしきい値', 1e-2); near(s[1], q[1], '下がるときのしきい値', 1e-2); ok(s[0] > s[1] + 0.05 && s[2] === 4, `ヒステリシスがある ${s}`);
  let err = ''; try { const c = new Circuit([V('V', 0, { w: 'sin', a: 9, f: 1e3 }), { id: 'D', k: 'D', n: [0, -1], p: { vf: 0.7, n: 1 } }], 1); c.start(); run(c, 5e-4, 100); } catch (e) { err = e.message; } ok(/収束しません/.test(err), '理想電源にダイオードを直結した回路は、値を出さずに止まる'); }
// ---- 状態が複数ある回路：往復の DC 掃引と、動作点の安定性
{ const V = (v) => ({ id: 'V', k: 'V', n: [0, -1], p: { w: 'dc', v } }), R = (id, a, b, r) => ({ id, k: 'R', n: [a, b], p: { r } }), C = (id, a, b, c) => ({ id, k: 'C', n: [a, b], p: { c, v0: 0 } }), L = (id, a, b, l) => ({ id, k: 'L', n: [a, b], p: { l, i0: 0 } }), Gm = (id, n, g) => ({ id, k: 'G', n, p: { g } }), un = (els, nn) => { const c = new Circuit(els, nn); c.ac('V', [1]); return c.unstable(); };
  const hy = (id, src, a, b, rd) => { const s = sim(id), X = linspace(a, b, 401), w = sweepBoth(s, src, X, c => rd(c)); ok(w.go.length === 401 && w.back.length === 401 && w.go[400] === w.back[400], `${id}：往復の点の数`); return hysteresis(X, w.go, w.back); };
  const out = (c) => c.v(c.el('U1').n[2]), u = hy('schmitt', 'V1', -8, 8, out), d = hy('schmitt', 'V1', 8, -8, out); near(u.go, 4, 'シュミットトリガ：上げるときのしきい値', 1e-2); near(u.back, -4, '下げるときのしきい値', 1e-2); near(d.go, -4, '逆向きに掃引しても同じ', 1e-2);
  { const h = hy('schmitt', 'V1', 0, 8, out); near(h.go, 4, '片側だけの範囲：行き', 1e-2); ok(h.back === null, '範囲の中で戻らないときは、帰りの切り替わりを出さない'); }
  ok(hy('zener', 'V1', 0, 20, c => c.elV(c.el('R2'))) === null && hy('cmos-inv', 'V1', 0, 5, c => c.v(c.el('M1').n[1])) === null && hy('diode-iv', 'V1', 0, 0.75, c => c.elI(c.el('D1'))) === null, 'ヒステリシスのない回路では null'); ok(hysteresis([0, 1, 2], [0, 0, 0], [0, 0, 0]) === null, '変化がなければ null');
  for (const e of LIB.filter(x => x.kind === 'a' && x.set.ac)) { const s = sim(e.id); s.ac(e.set.ac.src, [100]); ok(s.unstable() === false, `${e.id}：安定`); } { const s = sim('schmitt'); s.ac('V1', [100]); ok(s.unstable(), 'シュミットトリガの中央の動作点は不安定'); }
  for (const g of [2.9, 2.99, 3.01, 3.1, 4, 20]) ok(un([V(1), { id: 'U', k: 'OA', n: [1, 2, 3], p: { gbw: 1e6, vp: 12, vn: -12 } }, R('Ra', 2, -1, 1e4), R('Rb', 3, 2, 1e4 * (g - 1)), R('R1', 1, -1, 1e4), C('C1', 1, -1, 1e-8), R('R2', 3, 4, 1e4), C('C2', 4, 1, 1e-8)], 5) === g > 3, `ウィーンブリッジ：利得 ${g} が 3 を超えると不安定`);
  for (const k of [-0.1, 0.1]) ok(un([V(1), R('Rs', 0, 1, 1e6), L('L', 1, -1, 1e-3), C('C', 1, -1, 1e-6), R('Rp', 1, -1, 1e3), Gm('G', [1, -1, -1, 1], 1e-3 * (1 + k))], 2) === k > 0, `負性抵抗 ${k}`);
  for (const t of [1e-9, 1e-6, 1, 1e3]) ok(un([V(1), R('Rs', 0, 1, 1e6), C('C', 1, -1, 1e-3 * t), R('Rp', 1, -1, 1e3), Gm('G', [1, -1, -1, 1], 2e-3)], 2), `増える速さが ${t} s 程度でも見つける`);
  ok(!un([V(1), L('L', 0, 1, 1e-3), C('C', 1, -1, 1e-6)], 2), '損失のない LC は不安定としない'); ok(!un([V(1), R('R', 0, 1, 1e3)], 2), '抵抗だけの回路'); }
// ---- 図の見た目と計算上のつながり
{ const W = (s) => buildAnalog(docFrom(s)).warn.join(), base = 'V1 V 0 2 1 v=5; R1 R 6 0 0; R2 R 6 4 0; G1 GND 0 4 | 0 0 4 0; 0 4 4 4; ';
  ok(/足の途中.*R1/.test(W(base + '5 0 5 4; 8 0 8 4')), '足の途中に触れた配線を知らせる'); ok(!/足の途中/.test(W(base + '4 0 4 4; 8 0 8 4')) && !/足の途中/.test(W(base + '5 -2 5 2; 8 0 8 4')), '端子につないだ配線・交わるだけの配線では知らせない');
  for (const [t, p] of Object.entries(PARTS)) for (const r of p.fixed ? [0] : [0, 1, 2, 3]) { const c = { id: 'A1', t, x: 3, y: 4, r, p: defaults(t) }, q = pinPos(c), l = leadPos(c); ok(l.every(([x, y, i]) => q[i] && !q.some(z => z[0] === x && z[1] === y) && (x === q[i][0] || y === q[i][1]) && Math.hypot(x - q[i][0], y - q[i][1]) <= 2), `${t} 向き${r}：足の位置`); if (q.length > 1) ok(new Set(l.map(z => z[2])).size >= Math.min(2, q.length), `${t}：足がある`); }
  for (const e of LIB) { const d = docFrom(e.src); ok(!touching(d, analyzeNet(d)).length, `${e.id}：足の途中に触れる配線がない`); ok(mergeOverlap(d.w) === d.w, `${e.id}：重なった配線がない`); }
{ const w = (x) => new Logic(docFrom('A IN 0 0; N1 NOT 6 0; Y OUT 12 0 | ' + x)).warn.join(); ok(/足の途中.*N1/.test(w('5 -3 5 0')) && !/足の途中/.test(w('4 -3 4 0')), '論理回路でも知らせる'); }
  const lb = (n1, n2) => { const d = docFrom('V1 V 0 2 1 v=5; R1 R 2 0 0; N1 LB 4 0; N2 LB 8 0; R2 R 10 0 0; G1 GND 0 4; G2 GND 12 0'); d.c.find(c => c.id === 'N1').p.name = n1; d.c.find(c => c.id === 'N2').p.name = n2; return buildAnalog(d); };
  ok(!lb('A', 'A').warn.length && !lb('A', 'Ａ').warn.length && !lb('A', 'A ').warn.length, '全角・半角と空白の違いは同じラベル'); ok(/相手のないラベル.*A、a/.test(lb('A', 'a').warn.join()), '相手のないラベルを知らせる'); ok(!W('V1 V 0 2 1 v=5; U1 OA 6 0 0; G1 GND 0 4; G2 GND 3 -1; N1 LB 9 0 | 0 0 1 0; 1 0 1 1; 1 1 3 1'), '比較器の出力に名前を付けただけでは知らせない');
  { const A = analyzeNet(docFrom('R1 R 12 0 0 | 0 0 10 0; 2 0 8 0')); ok(!A.dots.length, '重なった配線に余分な接続の印を出さない'); }
  { const d = cleanDoc({ ...docFrom('N1 LB 0 0; R1 R 12 0 0 | 0 0 10 0; 2 0 8 0'), v: 1 }), A = analyzeNet(d); ok(d.w.length === 1 && [...wireFlow(A)((id, i) => (i ? -1 : 1))].every(x => Math.abs(Math.abs(x) - 1) < 1e-9), '重なった配線の電流が半分にならない'); }
  // まとめても、つながりと、線の通る所は変わらない
  let s = 7; const rnd = (n) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 400; k++) { const c = [], w = []; for (let i = 0; i < 5; i++) c.push({ id: 'R' + i, t: 'R', x: rnd(9), y: rnd(9), r: rnd(4), p: defaults('R') }); for (let i = 0; i < 9; i++) { const x = rnd(9), y = rnd(9), l = 1 + rnd(6); w.push(rnd(2) ? [x, y, x + l, y] : [x, y, x, y + l]); }
    const part = (ws) => { const A = analyzeNet({ c, w: ws }), id = new Map(); return A.pins.map(q => { const n = A.netOf[q.a]; if (!id.has(n)) id.set(n, id.size); return id.get(n); }).join(); }, cells = (ws) => [...new Set(ws.flatMap(([a, b, c, d]) => { const o = []; for (let x = Math.min(a, c); x <= Math.max(a, c); x++) for (let y = Math.min(b, d); y <= Math.max(b, d); y++) { if (x < Math.max(a, c)) o.push(`h${x},${y}`); if (y < Math.max(b, d)) o.push(`v${x},${y}`); } return o; }))].sort().join(), m = mergeOverlap(w);
    if (part(m) !== part(w) || cells(m) !== cells(w) || mergeOverlap(m) !== m) { ok(false, `まとめた配線 ${JSON.stringify(w)}`); break; } if (k === 399) ok(true, 'まとめた配線'); }
  { const e = Object.create(Editor.prototype); e.doc = docFrom('R1 R 6 0 0'); ok(String(e.lead([5, 0])) === '4,0' && String(e.lead([7, 0])) === '8,0' && e.lead([6, 1]) === null && String(e.snap([6.9, 0.2])) === '8,0', '足の途中は端子に吸い寄せる'); } }
// ---- 測定の設定：保存・リンクで往復しても変わらない。読めないものは捨てる
{ const full = { win: 0.02, speed: 0.005, span: 480, op: true, stop: true, tab: 'dc', mode: 'xy', ch: ['V:V1', 'N:U1.2', 'I:R1'], cpl: ['N:U1.2'], trg: { src: 1, slope: -1, level: 0.25, off: true }, ac: { ch: ['V:C1'], src: 'V1', f0: 1, f1: 1e5 }, dc: { id: 'V1', key: 'v', ch: ['N:U1.2'], log: false, logY: true, a: -8, b: 8, id2: 'R1', key2: 'r', vals2: '1k, 2k' } };
  const same = (a, b) => { try { const n = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, n(v)])) : x); return JSON.stringify(n(a)) === JSON.stringify(n(b)); } catch { return false; } };
  ok(same(cleanSet(full), full), '測定の設定がそのまま残る'); ok(same(cleanSet(cleanSet(full)), full), '2回通しても同じ');
  const doc = docFrom(libById.get('rc-step').src), d = decodeDoc(encodeDoc('a', doc, full)); ok(same(d.set, full) && d.doc.c.length === doc.c.length, 'リンクに測定の設定が入る'); ok(same(decodeDoc(encodeDoc('a', doc)).set, {}), '設定のない、これまでのリンクも読める');
  for (const e of LIB.filter(x => x.kind === 'a')) { const c = cleanSet(e.set); ok(same(c.ch || [], e.set.ch || []) && c.win === e.set.win && c.speed === e.set.speed && c.tab === e.set.tab && !!c.op === !!e.set.op && !!c.stop === !!e.set.stop && (!e.set.dc || c.dc && c.dc.a === e.set.dc.a && c.dc.b === e.set.dc.b && same(c.dc.ch, e.set.dc.ch || [])) && (!e.set.ac || c.ac && c.ac.src === e.set.ac.src && c.ac.f0 === e.set.ac.f0), `${e.id}：例の設定が落ちない`); }
  for (const x of [null, 5, 'a', [], { win: -1, ch: 'V:R1', trg: 3, ac: 'x', dc: { id: '<b>' } }, { win: Infinity, ch: ['V:<img>', 7], tab: '"><b>', mode: 'zz', ac: { f0: 5, f1: 1, src: '__proto__' } }]) { const c = cleanSet(x); ok(c.win === undefined && !c.ch && !c.tab && !c.mode && !c.dc && !(c.ac && (c.ac.src || c.ac.f0)), `読めない設定を捨てる ${JSON.stringify(x)}`); } }
// ---- オシロのトリガ：画面を描き直しても同じ位相で止まる。向き・レベル・元の CH・AC 結合
{ const TAU = 2 * Math.PI, mk = (set, ...f) => { const s = Object.create(Scope.prototype); Object.assign(s, { trig: true, win: 1, last: null, set: { src: 0, slope: 1, level: null, ...set } }); s.go = (e, ac = []) => { s.t = []; for (let i = Math.round((e - 2.3) * 1000); i <= e * 1000; i++) s.t.push(i / 1000); s.ch = f.map((g, k) => ({ y: s.t.map(g), ac: !!ac[k] })); s.ch.forEach(c => { c.off = c.ac ? s.dc(c.y) : 0; }); s.t0 = s.startT(); return s; }; return s; };
  const W = { '正弦波': [x => Math.sin(TAU * 5 * x), 0.2], '1周期に何度も横切る': [x => Math.sin(TAU * 5 * x) + 0.9 * Math.sin(TAU * 35 * x), 0.2], '振幅変調': [x => (1 + 0.8 * Math.sin(TAU * 2 * x)) * Math.sin(TAU * 20 * x), 0.5], '幅の違う2つのパルス': [x => { const p = (x * 4) % 1; return (p > 0.1 && p < 0.2) || (p > 0.35 && p < 0.65) ? 1 : 0; }, 0.25] };
  for (const [n, [f, T]] of Object.entries(W)) for (const slope of [1, -1]) { const s = mk({ slope }, f), t0 = []; for (let i = 0; i < 150; i++) t0.push(s.go(3 + i * 0.0229).t0); const e = Math.max(...t0.map(x => { const k = (x - t0[0]) / T; return Math.abs(k - Math.round(k)); })); ok(e < 0.02 && s.hit, `${n}（向き ${slope}）が止まる：位相のずれ ${e} 周期`); }
  const sin = (x) => 2 + Math.sin(TAU * 5 * x), at = (s, k = 0) => s.at(s.ch[k].y, s.t0), up = (s, k = 0) => s.at(s.ch[k].y, s.t0 + 0.004) > s.at(s.ch[k].y, s.t0 - 0.004);
  for (const level of [1.1, 1.5, 2, 2.5, 2.9]) for (const slope of [1, -1]) { const s = mk({ level, slope }, sin).go(4.137); ok(s.hit && Math.abs(at(s) - level) < 1e-3 && up(s) === (slope > 0), `レベル ${level}・向き ${slope}：始まりの値 ${at(s)}`); }
  for (const level of [0.5, 3.5]) { const s = mk({ level }, sin).go(4.137); ok(s.hit === false && Math.abs(s.t0 - (s.t.at(-1) - 1)) < 1e-9, `届かないレベル ${level} では、新しい所を流し、横切っていないと知らせる`); }
  { const s = mk({ src: 1, level: 0.3 }, sin, x => Math.sin(TAU * 7 * x)).go(4.137); near(at(s, 1), 0.3, 'CH2 でトリガ', 1e-2); }
  { const f = (x) => 5 + 0.02 * Math.sin(TAU * 5.3 * x), s = mk({ level: 0.01 }, f).go(4.137, [true]); near(s.ch[0].off, 5, 'AC 結合で除く直流分', 1e-5); near(at(s) - 5, 0.01, 'AC 結合のレベルは交流分で決める', 1e-2); const m = s.measure(s.ch[0]); near(m.rms, 0.02 * Math.SQRT1_2, 'AC 結合の実効値は交流分だけ', 5e-3); near(m.mean, 5, '平均は直流分を含む', 1e-4); s.go(4.137); near(s.measure(s.ch[0]).rms, 5, 'DC 結合の実効値', 1e-4); }
  { const s = mk({ level: 0 }, () => 5).go(4); ok(s.hit === false, '直流では横切らない'); }
  for (const c of [1.7, 2.3, 5.3]) { const s = mk({ slope: -1 }, x => Math.sin(TAU * c * x)).go(4.137), m = s.measure(s.ch[0]); near(m.f, c, `立ち下がりで止めても周波数が出る（${c} 周期）`, 3e-3); near(m.rms, Math.SQRT1_2, '立ち下がりで止めたときの実効値', 3e-3); } }
// ---- 周波数応答の読み取り：通過域が範囲に入っていないときは −3 dB を出さない。DC 掃引の最大は細かく求める
{ const V1 = { id: 'V1', k: 'V', n: [0, -1], p: { w: 'dc', v: 10 } }, R = (id, a, b, r) => ({ id, k: 'R', n: [a, b], p: { r } }), CP = (a, b, c) => ({ id: 'C', k: 'C', n: [a, b], p: { c } }), fc = 1 / (2 * Math.PI * 1e-3);
  const B = (els, f0, f1) => { const c = new Circuit(els, 2), g = r => Math.hypot(r.re[1], r.im[1]), A = c.ac('V1', logspace(f0, f1, 241), g); return bodeSummary(A.map(r => r.f), A.map(r => 20 * Math.log10(g(r) || 1e-30))); };
  const lp = [V1, R('R', 0, 1, 1e3), CP(1, -1, 1e-6)], hp = [V1, CP(0, 1, 1e-6), R('R', 1, -1, 1e3)];
  for (const f0 of [0.1, 1, 10, 15, 20, 50, 100, 159, 1e3]) { const b = B(lp, f0, 1e6); if (b.edge) ok(f0 > 15 && !b.cut.length, `ローパス ${f0} Hz から：−3 dB を出さない`); else near(b.cut[0], fc, `ローパス ${f0} Hz から：−3 dB`, 1e-2); }
  for (const f1 of [100, 1e3, 1e4, 1e6]) { const b = B(hp, 1, f1); if (b.edge) ok(f1 < 1700 && !b.cut.length, `ハイパス ${f1} Hz まで：−3 dB を出さない`); else near(b.cut[0], fc, `ハイパス ${f1} Hz まで：−3 dB`, 1e-2); }
  ok(B(lp, 1e3, 1e6).edge && B(hp, 1, 100).edge, '通過域が範囲の外なら知らせる'); { const b = B([V1, R('R', 0, 1, 1e3), R('R2', 1, -1, 1e3)], 1, 1e6); ok(!b.edge && !b.zero && !b.cut.length, '平らな特性'); } ok(B([V1, R('R', 0, -1, 1e3), R('R2', 1, -1, 1e3)], 1, 1e6).zero, '出力が 0 のときは利得を出さない');
  const c = new Circuit([V1, R('Rs', 0, 1, 1e3), R('RL', 1, -1, 1e3)], 2), P = (xs) => c.sweep('RL', xs, s => s.elP(s.el('RL')), 'r'); for (const X of [linspace(10, 1e4, 201), logspace(100, 1e5, 201), linspace(1e4, 10, 201)]) { const m = sweepMax(X, P(X), P); near(m.x, 1e3, '最大電力の抵抗', 2e-3); near(m.y, 25e-3, '最大電力', 1e-6); }
  const id = (xs) => xs, X = linspace(0, 1, 201); ok(sweepMax(X, id(X), id) === null, '端が最大なら出さない'); const sat = (xs) => xs.map(x => Math.min(x, 0.5) + 1e-9 * Math.sin(999 * x)); ok(sweepMax(X, sat(X), sat) === null, '飽和して平らなら出さない'); ok(sweepMax(X, X.map(() => NaN), id) === null, '全部の点が計算できないとき');
  ok(sweepMax(X, X.map(x => 1e-15 * Math.sin(9 * x)), xs => xs.map(x => 1e-15 * Math.sin(9 * x))) === null, '丸めの揺れを最大と読まない'); { const t = sim('transformer'); t.sweep('V1', [0, 1], s => s.v(0)); ok(/動作点がありません/.test(t.why), `計算できない理由：${t.why}`); }
  for (const s of ['−10', '-10', '－10', '−1.5k']) near(parseSI(s), s.includes('k') ? -1500 : -10, `負の数 ${s} を読む`); }
// ---- 半導体：E–k の微分、反転層の電荷、高濃度のイオン化、pn 接合の式が使える範囲
{ for (const n of [0, 1, 2]) for (const k of [0, 0.01, 0.5, 1]) near(S.kronigAt(0, 5, n, k).m, 1, `自由電子の有効質量（バンド ${n + 1}・k = ${k}）`); near(S.kronigAt(0, 5, 0, 1).v, 1.054572e-34 * Math.PI / 5e-10 / 9.10938e-31, '自由電子の速度 ħk/m', 1e-4);
  for (const P of [0.1, 0.5, 3, 12]) for (const n of [0, 1, 2]) { for (const k of [0, 1]) ok(Math.abs(S.kronigAt(P, 5, n, k).v) < 1e-6, 'バンドの端で群速度は 0'); for (const k of [0.02, 0.3, 0.5, 0.8, 0.97]) { const h = 1e-4, q = (x) => S.kronigAt(P, 5, n, x), a = q(k), d = Math.PI * h / 5e-10, ev = 1.602177e-19, hb = 1.054572e-34; near(a.v, (q(k + h).E - q(k - h).E) * ev / (2 * d) / hb, `群速度 P=${P} n=${n} k=${k}`, 2e-3); near(1 / a.m, (q(k + h).v - q(k - h).v) / (2 * d) * 9.10938e-31 / hb, `有効質量 P=${P} n=${n} k=${k}`, 5e-3); near(a.E, S.kronig(P, 5, 4, 100)[n][Math.round(k * 100)][1], '図の曲線と読み取りの一致', 1e-6); } }
  for (const [na, tox] of [[3e16, 15e-7], [1e15, 15e-7], [3e17, 40e-7]]) { const t = S.mos(na, tox, 0).vth, q = [-0.4, -0.2, -0.1, 0, 0.1, 0.5, 2].map(d => -S.mos(na, tox, t + d).qinv); ok(q.every((v, i) => v > 0 && (!i || v > q[i - 1])), '反転層の電子は、弱い反転から途切れずに増える'); const m = S.mos(na, tox, t + 2), u = m.ps / (S.KB * 300), qd = Math.sqrt(2 * 11.7 * S.EPS0 * S.Q * na * m.ps); ok(Math.abs(-m.q - (-m.qinv) - qd) < 0.05 * -m.q, `全電荷 = 反転層 + 空乏層：${-m.q} ${-m.qinv} ${qd}`); } ok(S.mos(3e16, 15e-7, -1).qinv === 0, '蓄積では反転層なし');
  { const a = S.equilibrium('Si', 300, 1e19, 0), b = S.equilibrium('Si', 300, 1e16, 0); ok(a.ndp > 0.8e19 && a.merged && !b.merged, `高濃度はほぼ全部イオン化：${a.ndp}`); let pv = 0; for (let x = 13; x <= 19; x += 0.1) { const n = S.equilibrium('Si', 300, 10 ** x, 0).n; ok(n > pv, '不純物を増やすと電子は増える'); pv = n; } }
  ok(S.pn('Si', 300, 1e15, 1e15, 0.7).over && !S.pn('Si', 300, 1e17, 1e16, 0.5).over && S.pn('Si', 300, 1e15, 1e15, 0.5).inj < 0.1 && S.pn('Si', 300, 3e16, 1e16, 0.68).inj > 0.1, 'pn 接合の式が使えない電圧を見分ける'); }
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
{ // 6変数：真理値表どおりで、選んだ項の数が最小（全探索で確かめた値。直す前は貪欲法で余分な項が出た）
  let seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647; let bad = 0, over = 0;
  // 別の解き方：主項の一覧を総当たりで作り、「この項数で覆えるか」を1つずつ増やして調べる
  const few = (on, n) => { const S = new Set(on), im = []; for (let m = 0; m < 1 << n; m++) for (let v = 0; v < 1 << n; v++) { if (v & m) continue; const c = []; let g = true; for (let x = 0; x < 1 << n && g; x++) if ((x & ~m) === v) { if (S.has(x)) c.push(x); else g = false; } if (g) im.push(new Set(c)); }
    const P = im.filter(a => !im.some(b => b.size > a.size && [...a].every(x => b.has(x)))); const can = (left, k) => { if (!left.length) return true; if (!k || Math.max(...P.map(p => left.filter(x => p.has(x)).length)) * k < left.length) return false; const x = left.reduce((a, b) => (P.filter(p => p.has(b)).length < P.filter(p => p.has(a)).length ? b : a)); return P.filter(p => p.has(x)).some(p => can(left.filter(y => !p.has(y)), k - 1)); }; let k = 0; while (!can(on, k)) k++; return k; };
  for (let r = 0; r < 12; r++) { const on = [...Array(64).keys()].filter(() => rnd() < 0.55), t = minimize(on, 6); if ([...Array(64).keys()].some(i => t.some(p => (i & ~p.m) === p.v) !== on.includes(i))) bad++; if (t.exact === false || t.length !== few(on, 6)) over++; }
  ok(!bad, `6変数の簡単化が真理値表と合わない ${bad}`); ok(!over, `6変数の簡単化が最小でない ${over}`); }
{ // 端子を名前でつないだ回路。ラッチも Q = 0 から始まる
  const mk = (l) => { const c = []; l.forEach(([t, id, nets, p = {}], k) => { const q = { id, t, x: k * 40, y: 0, r: 0, p }; c.push(q); pinPos(q).forEach(([x, y], i) => c.push({ id: `${id}_${i}`, t: 'LB2', x, y, r: 0, p: { name: nets[i] } })); }); return { c, w: [] }; };
  const edges = (l, n) => { const L = new Logic(mk(l)), y = L.comps.find(x => x.t === 'OUT'); let up = 0, a = 0; for (let i = 0; i < n; i++) { L.step(); const b = L.inOf(y)[0]; if (a === 0 && b === 1) up++; a = b; } return [up, a]; };
  const dl2 = [['CLK', 'CK', ['c'], { per: 40 }], ['NOT', 'N', ['c', 'cn']], ['DL', 'M', ['d', 'cn', 'm', 'mn']], ['DL', 'S', ['m', 'c', 'q', 'd']], ['OUT', 'Y', ['q']]];
  ok(edges(dl2, 800)[0] === 10, `D ラッチ2個で2分周 ${edges(dl2, 800)}`);
  ok(edges([['IN', 'S', ['s']], ['IN', 'R', ['r']], ['SR', 'F', ['s', 'r', 'q', 'n']], ['OUT', 'Y', ['q']]], 50)[1] === 0, 'SR ラッチの初めの値');
  ok(edges([['IN', 'S', ['s']], ['SR', 'F', ['s', 'zz', 'q', 'n']], ['OUT', 'Y', ['q']]], 100)[1] === X, 'つながっていない入力は X のまま');
  ok(/発振/.test(truthTable(mk([['IN', 'A', ['a']], ['NAND', 'G', ['a', 'y', 'y'], { n: 2 }], ['OUT', 'Y', ['y']]])).error), '発振する回路の案内'); }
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
// ---- 図の編集：部品を動かす・回すだけでは、つながりが変わらない
{ const E = (doc) => { const e = Object.create(Editor.prototype); Object.assign(e, { doc, sel: null, undoS: [], redoS: [] }); e.render = e.onChange = e.onStatus = e.onSelect = () => {}; return e; };
  const part = (doc) => { const A = analyzeNet(doc), m = new Map(); for (const q of A.pins) m.set(A.island[q.a], [...(m.get(A.island[q.a]) || []), q.c.id + q.i]); return [...m.values()].map(v => v.sort().join()).sort().join(' '); };
  const shift = (doc, id, dx, dy, turn = false) => { const e = E(JSON.parse(JSON.stringify(doc))), c = e.comp(id), a = pinPos(c); if (turn) c.r = ((c.r || 0) + 1) & 3; c.x += dx; c.y += dy; e.follow(a, pinPos(c), c); e.tidy(); return e.doc; };
  for (const L of LIB) { const doc = docFrom(L.src), s0 = part(doc), A = analyzeNet(doc), fail = [];
    for (const c of doc.c) for (const [dx, dy, turn] of [[4, 0], [-4, 0], [0, 2], [0, -2], [0, 4], [0, -4], [3, 3], [-3, 2], [2, -3], [0, 0, true]]) {
      if (turn && PARTS[c.t].fixed) continue;
      // 端子が別のつながりの上に来る移動は、つなぐ操作なので除く
      const me = A.pins.filter(q => q.c === c).map(q => A.island[q.a]), b = pinPos({ ...c, x: c.x + dx, y: c.y + dy, r: turn ? ((c.r || 0) + 1) & 3 : c.r });
      if (b.some((p, i) => A.pins.some(q => q.c !== c && A.P[q.a].x === p[0] && A.P[q.a].y === p[1] && A.island[q.a] !== me[i]) || A.edges.some(e => { const u = A.P[e.a], v = A.P[e.b]; return A.island[e.a] !== me[i] && (v.x - u.x) * (p[1] - u.y) === (v.y - u.y) * (p[0] - u.x) && p[0] >= Math.min(u.x, v.x) && p[0] <= Math.max(u.x, v.x) && p[1] >= Math.min(u.y, v.y) && p[1] <= Math.max(u.y, v.y); }))) continue;
      if (part(shift(doc, c.id, dx, dy, turn)) !== s0) fail.push(`${c.id}(${dx},${dy}${turn ? ',回転' : ''})`); }
    ok(!fail.length, `${L.id}：動かすとつながりが変わる ${fail.slice(0, 4).join(' ')}`); }
  // 配線の上に置いた部品は直列に入る（配線が2本に分かれていても、重なっていても）
  for (const w of [[[0, 0, 10, 0]], [[0, 0, 5, 0], [5, 0, 10, 0]], [[0, 0, 10, 0], [2, 0, 8, 0]], [[10, 0, 4, 0], [0, 0, 6, 0]]]) { const e = E({ c: [{ id: 'R1', t: 'R', x: 5, y: 0, r: 0, p: defaults('R') }], w: w.map(x => x.slice()) }); e.cut(e.doc.c[0]); const A = analyzeNet(e.doc); ok(A.netOf[A.at(3, 0)] !== A.netOf[A.at(7, 0)] && A.netOf[A.at(0, 0)] === A.netOf[A.at(3, 0)] && A.netOf[A.at(10, 0)] === A.netOf[A.at(7, 0)], `配線の上に置いた抵抗が直列に入る ${JSON.stringify(w)}`); }
  { const e = E({ c: [{ id: 'R1', t: 'R', x: 5, y: 0, r: 0, p: defaults('R') }], w: [[0, 0, 4, 0], [6, 0, 10, 0]] }); e.cut(e.doc.c[0]); ok(e.doc.w.length === 2, '端子の間がつながっていない配線は切らない'); }
  // ラベルより GND が残りの電流を引き受ける
  { const doc = docFrom('N1 LB 0 0; R1 R 4 0 0; G1 GND 0 4 | 0 0 2 0; 0 0 0 4'), A = analyzeNet(doc), I = wireFlow(A)((id, i) => (i ? -1 : 1)), k = A.edges.findIndex(e => A.P[e.a].y !== A.P[e.b].y); near(Math.abs(I[k]), 1, 'GND への配線に電流が流れる'); } }
// ---- 実験ノートの説明と予想の正解：書いてある数が、計算と合う
{ const set = (a, b) => (s) => { if (!s.includes(a)) throw new Error(a); return s.replace(a, b); }, wave = (id, f, warm, T, N, rd, op) => { const m = sim(id, f).start(op); run(m, warm, Math.round(N * warm / T)); const y = []; run(m, T, N, q => y.push(rd(q))); return y; }, V = (id) => (q) => q.elV(q.el(id)), I = (id) => (q) => q.elI(q.el(id)), pp = (y) => Math.max(...y) - Math.min(...y), same = (s) => s;
  const claim = (id, ...t) => { const e = libById.get(id), all = [e.note, e.q.t, e.q.opts[0], e.q.why].join('｜'); for (const x of t) ok(all.includes(x), `${id} の説明に「${x}」`); };
  { const r = (c) => pp(wave('halfwave', set('c=100u', `c=${c}`), 0.2, 0.02, 1000, V('R1'))); claim('halfwave', '200 μF', '約半分'); near(r('200u') / r('100u'), 0.5, '半波整流のリプルが約半分', 0.1); near(r('100u'), 9.3e-3 * 0.02 / 1e-4, 'リプル ≒ I·T/C', 0.2); }
  { const y = wave('follower', same, 0, 1e-3, 1000, (q) => V('V1')(q) - V('R1')(q)); claim('follower', '約 0.7 V'); near(Math.min(...y), 0.7, 'エミッタフォロワの電圧の差', 0.05); near(Math.max(...y), 0.7, 'エミッタフォロワの電圧の差', 0.05); }
  claim('rlc-step', '7.6 V'); near(Math.max(...wave('rlc-step', same, 0, 1e-3, 2000, V('C1'))), 7.6, 'RLC の最大の電圧', 1e-2);
  claim('fullwave', '約 1.4 V'); near(10 - Math.max(...wave('fullwave', same, 0, 0.02, 4000, V('R1'))), 1.4, '全波整流で下がる電圧', 0.03);
  claim('zener', '約 7.5 V'); { const s = sim('zener'), r = s.sweep('V1', [7.5, 6.5, 20], V('R2')); near(r[0], 5.1, 'ツェナー：7.5 V で保てる', 0.02); ok(r[1] < 4.6, 'ツェナー：下限より低いと保てない'); near(r[2], 5.1, 'ツェナー：20 V でも一定', 0.02); }
  claim('led', '9.7 mA', '6 mA'); { const i = (c) => { const doc = docFrom(libById.get('led').src); doc.c.find(x => x.t === 'LED').p.col = c; const b = buildAnalog(doc), m = new Circuit(b.els, b.nn); m.op(); m.updateCur(); return m.elI(m.el('D1')); }; near(i('red'), 9.7e-3, 'LED 赤', 0.02); near(i('blue'), 6e-3, 'LED 青', 0.04); }
  claim('ce-amp', '約 1.8 倍'); near(pp(wave('ce-amp', set('C3 C 13 8 1 c=100u; ', ''), 5e-3, 1e-3, 500, V('R5'), true)) / 0.01, 1.8, 'C3 を外したときの利得', 0.05);
  claim('cmos-inv', '2.5 V'); { const X1 = linspace(0, 5, 101), r = sim('cmos-inv').sweep('V1', X1, I('M2')); near(X1[r.indexOf(Math.max(...r))], 2.5, 'CMOS の貫通電流が最大の入力', 0.02); }
  claim('mos-curve', '4倍'); near(sim('mos-curve', set('v=3;', 'v=3;')).sweep('V1', [2, 3], I('M1')).reduce((a, b) => b / a), 4, 'MOS の飽和電流'); claim('boost', '約 2 倍'); { const v = (d) => wave('boost', set('d=50', `d=${d}`), 0.02, 2e-5, 200, V('R1')).reduce((a, b) => a + b) / 200; near(v(75) / v(50), 2, '昇圧チョッパ 50 % → 75 %', 0.05); }
  claim('op-int', '−1000 V/s'); { const y = wave('op-int', same, 0, 5e-4, 500, q => q.v(q.el('U1').n[2])); near((y[400] - y[200]) / 2e-4, -1000, '積分回路の傾き', 1e-2); } claim('wien', '1.6 kHz', '19 kΩ'); ok(pp(wave('wien', set('r=21k', 'r=19k'), 0.04, 1e-3, 500, q => q.v(q.el('U1').n[2]))) < 1e-3, 'ウィーンブリッジ：19 kΩ で消える'); ok(pp(wave('wien', same, 0.02, 1e-3, 500, q => q.v(q.el('U1').n[2]))) > 20, 'ウィーンブリッジ：21 kΩ で育つ');
  claim('shift', '4回'); { const L = new Logic(docFrom(libById.get('shift').src)), g = (id) => L.comps.find(x => x.id === id); let e = 0, p = L.outOf(g('CK'))[0]; while (L.inOf(g('Q4'))[0] !== 1 && e < 9) { L.step(); const v = L.outOf(g('CK'))[0]; if (p === 0 && v === 1) e++; p = v; } ok(e === 4, `シフトレジスタ：${e} 回で届く`); } }
console.log(`${n - bad} / ${n} 件 OK`); process.exit(bad ? 1 : 0);
