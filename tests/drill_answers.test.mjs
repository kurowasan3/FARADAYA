// 計算トレーニング：画面に出る問題文（q・ask）の数だけを読み、テンプレートとは別の計算で答えを確かめる
import { TEMPLATES, makeFromTemplate } from '../js/drill.js';
import { checkField } from '../js/answer.js';
const cl = (s) => s.replace(/\\dfrac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)').replace(/\\mathrm\{([^{}]*)\}/g, '$1').replace(/\\[,;]|\\quad/g, ' ');
const val = (s) => { const m = /^\(?(-?[\d.]+)\)?(?:\/\(?([\d.]+)\)?)?/.exec(s); return m ? +m[1] / +(m[2] || 1) : NaN; };
// 名前 = 値（名前は TeX のまま）
const g = (p, n) => { const s = cl(p.q), i = s.indexOf(n + '='); return i < 0 ? NaN : val(s.slice(i + n.length + 1)); };
const nums = (s) => (cl(s).match(/-?[\d.]+/g) || []).map(Number);
const par = (a, b) => 1 / (1 / a + 1 / b), exp10 = (p, n) => 10 ** +new RegExp(n + '=10\\^\\{(\\d+)\\}').exec(p.q)[1];
const simp = (f, a, b, n = 20000) => { const h = (b - a) / n; let s = f(a) + f(b); for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2); return s * h / 3; };
const best = (f, lo, hi) => { for (let i = 0; i < 200; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; f(a) < f(b) ? lo = a : hi = b; } return f(lo); };
const D = {
  'unit.ohm': p => g(p, 'I') * 1e-3 * g(p, 'R') * 1e3,
  'unit.power': p => g(p, 'V') ** 2 / (g(p, 'R') * 1e3) * 1e3,
  'unit.tau': p => g(p, 'R') * 1e3 * g(p, 'C') * 1e-9 * 1e6,
  'unit.db': p => (p.q.includes('電圧') ? 20 : 10) * Math.log10(nums(p.q).pop()),
  'unit.period': p => (p.q.includes('kHz') ? 1e6 / (g(p, 'f') * 1e3) : 1e3 / g(p, 'f')),
  'dc.parallel': p => par(...nums(p.q)),
  'dc.divider': p => g(p, 'V') / (g(p, 'R_1') + g(p, 'R_2')) * g(p, 'R_2'),
  'dc.current-div': p => g(p, 'I') * par(g(p, 'R_1'), g(p, 'R_2')) / g(p, 'R_1'),
  'dc.millman': p => { const [, v1, r1, , v2, r2, r] = nums(p.q); let lo = -99, hi = 99; for (let i = 0; i < 200; i++) { const v = (lo + hi) / 2; (v1 - v) / r1 + (v2 - v) / r2 - v / r > 0 ? lo = v : hi = v; } return lo; },
  'dc.thevenin': p => { const r = par(g(p, 'R_2'), g(p, 'R_L')); return g(p, 'V') * r / (g(p, 'R_1') + r) / g(p, 'R_L'); },
  'dc.maxpower': p => best(r => g(p, 'V_0') ** 2 * r / (r + g(p, 'R_0')) ** 2, 1e-3, 1e3),
  'ac.impedance': p => Math.hypot(...nums(p.q.replace('j', ''))),
  'ac.power': p => { const [v, r, x] = nums(p.q.replace('j', '')); return v * v / (r * r + x * x) * r; },
  'ac.pf': p => g(p, 'P') * Math.tan(Math.acos(g(p, '\\cos\\varphi'))),
  'ac.q': p => { const L = g(p, 'L') * 1e-3, C = g(p, 'C') * 1e-9; return L / Math.sqrt(L * C) / g(p, 'R'); },
  'ac.lpf': p => Math.cos(Math.atan(g(p, '\\omega CR'))),
  'ac.match': p => { const [v, , r, x] = nums(p.q.replace('j', '')); return best(R => v * v * R / ((R + r) ** 2 + x * x), 1e-3, 1e3); },
  'tran.final': p => (p.ask.includes('十分後') ? g(p, 'V') * g(p, 'R_2') / (g(p, 'R_1') + g(p, 'R_2')) : g(p, 'V') / g(p, 'R_1')),
  'tran.time': p => -g(p, '\\tau') * Math.log(1 - g(p, '\\dfrac vV')),
  'tran.tau2': p => par(g(p, 'R_1'), g(p, 'R_2')) * g(p, 'C'),
  'tran.damping': p => { const L = g(p, 'L') * 1e-3; return g(p, 'R') / L / 2 * Math.sqrt(L * g(p, 'C') * 1e-9); },
  'elec.ic': p => g(p, '\\beta') * g(p, 'I_B') * 1e-3,
  'elec.vce': p => g(p, 'V_{CC}') - g(p, 'R_C') * g(p, 'I_C'),
  'elec.gain': p => -g(p, 'I_C') / g(p, 'V_T') * g(p, 'R_C') * 1e3,
  'elec.inv': p => (p.ask.includes('非反転') ? (g(p, 'R_1') + g(p, 'R_2')) / g(p, 'R_1') : -g(p, 'R_2') / g(p, 'R_1')),
  'elec.sum': p => -g(p, 'R') * (g(p, 'V_1') / g(p, 'R_1') + g(p, 'V_2') / g(p, 'R_2')),
  // チャネルに沿った積分 K∫(V_GS−V_th−v)dv（ピンチオフまで）
  'elec.mos': p => { const o = g(p, 'V_{GS}') - g(p, 'V_{th}'); return g(p, 'K') * simp(v => o - v, 0, Math.min(o, g(p, 'V_{DS}'))); },
  'elec.emitter': p => g(p, 'V_{CC}') - g(p, 'R_C') * (g(p, 'V_B') - 0.7) / g(p, 'R_E'),
  'digi.tobin': p => { let n = +p.q, s = ''; do { s = n % 2 + s; n = (n - n % 2) / 2; } while (n); return +s; },
  'digi.todec': p => [...p.q.split('_')[0]].reduce((a, c) => a * 2 + +c, 0),
  'digi.hex': p => parseInt(/mathrm\{(\w+)\}/.exec(p.q)[1], 16),
  'digi.twos': p => new Int8Array([parseInt(p.q, 2)])[0],
  'digi.freq': p => 1000 / (g(p, 't_{FF}') + g(p, 't_{gate}') * +/最大 (\d+) 段/.exec(p.ask)[1] + g(p, 't_{setup}')),
  'semi.np': p => exp10(p, 'n_i') ** 2 / exp10(p, 'N_D'),
  'semi.ratio60': p => 60 * +/10\^\{(\d+)\}/.exec(p.q)[1],
  'semi.rho': p => 1.6e-19 * exp10(p, 'n') * g(p, '\\mu'),
  'semi.depl': p => { const w = Math.sqrt(1 - g(p, 'V')); return p.ask.includes('容量') ? 1 / w : w; },
  'semi.einstein': p => g(p, '\\mu') * 0.026,
  'semi.fermi': p => (p.q.includes('N_A') ? -60 : 60) * Math.log10(exp10(p, 'N_[AD]') / 1e10),
};
// 論理式の問題は、問題文の TeX をそのまま真理値表にして比べる
const texBool = (s) => { s = s.replace(/\\[,;]|\\cdot|\s/g, ''); let i = 0;
  const or = () => { let a = and(); while (s[i] === '+') { i++; const b = and(), c = a; a = v => c(v) || b(v); } return a; };
  const and = () => { let a = at(); while (i < s.length && /[A-C(\\]/.test(s[i])) { const b = at(), c = a; a = v => c(v) && b(v); } return a; };
  const at = () => { if (s.startsWith('\\overline', i)) { i += 9; if (s[i++] !== '{') throw new Error(s); const a = or(); i++; return v => !a(v); } if (s[i] === '(') { i++; const a = or(); i++; return a; } const c = s[i++]; return v => v[c]; };
  const f = or(); if (i !== s.length) throw new Error('読めない ' + s.slice(i)); return f; };
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c && ++bad < 20) console.log('FAIL', m); };
for (const t of TEMPLATES) for (let k = 1; k <= 300; k++) {
  const p = makeFromTemplate(t.id, k * 104729), at = `${t.id} 種 ${k * 104729}`;
  if (p.bool) { const f = texBool(p.q), h = texBool(p.a); for (let m = 0; m < 8; m++) { const v = { A: !!(m & 4), B: !!(m & 2), C: !!(m & 1) }; ok(f(v) === h(v), `${at}：真理値が違う ${p.q}`); } continue; }
  if (!D[t.id]) { ok(false, `${t.id}：検算がない`); break; }
  const e = D[t.id](p), a = t.id === 'tran.time' ? nums(p.ans.trim().replace(/^log/, '1 log')).reduce((x, y) => x * Math.log(y)) : /^10\^/.test(p.ans) ? 10 ** +p.ans.slice(3) : val(p.ans);
  ok(Math.abs(e - a) <= 1e-6 * Math.max(1, Math.abs(e)), `${at}：検算 ${e}・答え ${p.ans}（${p.q}）`);
  // 動作点が活性領域にあること
  if (t.id === 'elec.vce') ok(a > 0.3, `${at}：飽和している`);
  if (t.id === 'elec.emitter') ok(a > g(p, 'V_B'), `${at}：飽和している`);
}
// 問題文だけで答えが決まること（ヒントを開かないと回路や式の約束がわからない、を防ぐ）
for (const [id, w] of [['ac.q', '直列'], ['elec.gain', 'エミッタ接地'], ['elec.mos', 'K}{2}'], ['elec.inv', '帰還']]) for (let k = 1; k < 20; k++) ok(makeFromTemplate(id, k).ask.includes(w), `${id}：問題文に「${w}」がない`);
// 割り切れない答えが出る種類は、小数で丸めると不正解になるので、分数で答えることを問題文に書く
for (const t of TEMPLATES) for (let k = 1; k <= 300; k++) { const p = makeFromTemplate(t.id, k); if (/^-?\d+\/\d+$/.test(p.ans) && !Number.isInteger(+(val(p.ans) * 1e6).toFixed(6))) ok(/分数/.test(p.ask), `${t.id}：割り切れない答え ${p.ans} なのに、分数で答えると書いていない`); }
console.log(`${n - bad} / ${n} 件 OK`); process.exit(bad ? 1 : 0);
