// 計算トレーニング：テンプレートから問題をその場で作り、入力した答えを自動採点する
import { parse, toTeX } from './parser.js';
import { parseSpec, checkField, parseBool, boolTeX } from './answer.js';
import { addDrillLog } from './store.js';
import { LEVELS } from './catalog.js';
import { cardFeel, feelText, FEEL_LABELS, FEEL } from './drillfeel.js';

export const FILE_VERSION = '0.1.16';

// ---------------------------------------------------------------- 乱数・分数
// テンプレートの中の乱数は rand を通す。makeFromTemplate が種から作った乱数に差し替えるので、
// 同じテンプレート ID と種からは同じ問題ができる（v0.59.0）。テンプレートの中で Math.random を直接呼ばないこと。
let rand = () => Math.random();
// 種（32ビットの整数）→ [0,1) の乱数（mulberry32）
export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
// ヒントの文章用（v0.62.0）：係数（1 は省き、-1 は -）・x の累乗・分数係数の多項式・e^{ax} の原始関数・ウォリスの積
const nz = (a, b) => { let v; do v = ri(a, b); while (v === 0); return v; };
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
function frac(n, d) { if (d < 0) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; }
const fplain = (f) => f.d === 1 ? `${f.n}` : `${f.n}/${f.d}`;
const ftex = (f) => f.d === 1 ? `${f.n}` : `${f.n < 0 ? '-' : ''}\\dfrac{${Math.abs(f.n)}}{${f.d}}`;
const T = (id, axes, sec, tech, gen) => ({
  id, sec, tech, gen,
  axes: { V: +axes[0], T: +axes[1], I: +axes[2], P: +axes[3], K: +axes[4] },
});
const num = (x) => String(+x.toPrecision(10));
const u = (s) => `\\,\\mathrm{${s}}`;
const bin = (n, w) => n.toString(2).padStart(w, '0');
// 直角三角形になる組（インピーダンスの計算がきれいになる）
const TRI = [[3, 4, 5], [4, 3, 5], [6, 8, 10], [8, 6, 10], [5, 12, 13], [12, 5, 13], [8, 15, 17]];
const GEN = {
  unit: [
    T('unit.ohm', '00000', 20, { req: ['divider'], short: [], alt: [], ext: [] },
      () => { const i = ri(2, 12), r = pick([0.5, 1, 1.5, 2, 2.2, 3, 4.7, 5, 10]); return { look: 'オームの法則（mA と kΩ）', how: '$\\mathrm{mA}\\times\\mathrm{k\\Omega}=\\mathrm V$ とまとめて計算する', step: `$${i}\\times${r}$`, q: `I=${i}${u('mA')},\\quad R=${r}${u('k\\Omega')}`, ask: '抵抗の電圧は何 V か', ans: num(i * r), a: `${num(i * r)}${u('V')}` }; }),
    T('unit.power', '10000', 25, { req: [], short: [], alt: [], ext: [] },
      () => { const v = ri(2, 12), r = pick([0.5, 1, 2, 4, 5, 8, 10]), p = v * v / r; return { look: '抵抗の消費電力', how: '$P=\\dfrac{V^2}{R}$。$\\mathrm V^2/\\mathrm{k\\Omega}=\\mathrm{mW}$', step: `$\\dfrac{${v * v}}{${r}}$`, q: `V=${v}${u('V')},\\quad R=${r}${u('k\\Omega')}`, ask: '消費電力は何 mW か', ans: num(p), a: `${num(p)}${u('mW')}` }; }),
    T('unit.tau', '10000', 25, { req: ['tau'], short: [], alt: [], ext: [] },
      () => { const r = pick([1, 2, 4.7, 5, 10, 20, 100]), c = pick([1, 2, 10, 22, 47, 100]), t = r * c / 1000; return { look: '時定数 RC の単位', how: '$\\mathrm{k\\Omega}\\times\\mathrm{nF}=\\mathrm{\\mu s}$', step: `$${r}\\times${c}=${num(r * c)}$（μs）`, q: `R=${r}${u('k\\Omega')},\\quad C=${c}${u('nF')}`, ask: '時定数は何 μs か', ans: num(r * c), a: `${num(r * c)}${u('\\mu s')}` }; }),
    T('unit.db', '10000', 30, { req: ['bode'], short: [], alt: [], ext: [] },
      () => { const k = pick([[10, 20], [100, 40], [1000, 60], [0.1, -20], [0.01, -40]]), w = pick(['電圧', '電力']), d = w === '電圧' ? k[1] : k[1] / 2; return { look: '比をデシベルに直す', how: '電圧の比は $20\\log_{10}$、電力の比は $10\\log_{10}$', step: `$\\log_{10}${k[0]}=${k[1] / 20}$`, q: `\\text{${w}の比}\\;=\\;${k[0]}`, ask: '何 dB か', ans: num(d), a: `${num(d)}${u('dB')}` }; }),
    T('unit.period', '10000', 25, { req: [], short: [], alt: [], ext: [] },
      () => { const [f, t] = pick([[50, 20], [100, 10], [200, 5], [250, 4], [400, 2.5], [500, 2], [40, 25], [20, 50]]), k = ri(0, 1); return { look: '周波数と周期', how: '$T=1/f$。$1/\\mathrm{kHz}=\\mathrm{ms}$', step: k ? `$\\dfrac{1000}{${f}}$（μs）` : `$\\dfrac{1000}{${f}}$（ms）`, q: `f=${f}${u(k ? 'kHz' : 'Hz')}`, ask: `周期は何 ${k ? 'μs' : 'ms'} か`, ans: num(t), a: `${num(t)}${u(k ? '\\mu s' : 'ms')}` }; }),
  ],
  dc: [
    T('dc.parallel', '10010', 35, { req: ['divider'], short: [], alt: [], ext: [] },
      () => { const [a, b, p] = pick([[3, 6, 2], [4, 12, 3], [6, 12, 4], [10, 10, 5], [20, 30, 12], [10, 15, 6], [12, 24, 8], [20, 5, 4], [30, 15, 10], [40, 60, 24]]); return { look: '抵抗2本の並列', how: '和分の積：$\\dfrac{R_1R_2}{R_1+R_2}$', step: `$\\dfrac{${a * b}}{${a + b}}$`, q: `${a}${u('\\Omega')}\\;\\parallel\\;${b}${u('\\Omega')}`, ask: '合成抵抗は何 Ω か', ans: `${p}`, a: `${p}${u('\\Omega')}` }; }),
    T('dc.divider', '10010', 40, { req: ['divider'], short: [], alt: [], ext: [] },
      () => { const a = ri(1, 6), b = ri(1, 6), k = ri(1, 4), v = k * (a + b); return { look: '直列の抵抗の分圧', how: '電圧は抵抗の比に分かれる', step: `$${v}\\times\\dfrac{${b}}{${a}+${b}}$`, q: `V=${v}${u('V')},\\quad R_1=${a}${u('k\\Omega')},\\quad R_2=${b}${u('k\\Omega')}`, ask: '直列につないだとき、$R_2$ の電圧は何 V か', ans: `${k * b}`, a: `${k * b}${u('V')}` }; }),
    T('dc.current-div', '11010', 40, { req: ['divider'], short: [], alt: [], ext: [] },
      () => { const a = ri(1, 6), b = ri(1, 6), k = ri(1, 4), i = k * (a + b); return { look: '並列の抵抗の分流', how: '「相手の抵抗」が分子にくる', step: `$${i}\\times\\dfrac{${b}}{${a}+${b}}$`, q: `I=${i}${u('mA')},\\quad R_1=${a}${u('k\\Omega')},\\quad R_2=${b}${u('k\\Omega')}`, ask: '並列に $I$ を流すとき、$R_1$ の電流は何 mA か', ans: `${k * b}`, a: `${k * b}${u('mA')}` }; }),
    T('dc.millman', '21010', 75, { req: ['nodal'], short: [], alt: ['superpos'], ext: [] },
      () => { const r1 = pick([1, 2]), r2 = pick([1, 2, 4]), r3 = pick([1, 2, 4]), v1 = ri(1, 6) * 2, v2 = ri(1, 6) * 2, f = frac(4 * (v1 / r1 + v2 / r2), 4 * (1 / r1 + 1 / r2 + 1 / r3)); return { look: '節点1つの回路', how: '節点に流れこむ電流の和 = 0（ミルマンの定理）', step: `$v=\\dfrac{${v1}/${r1}+${v2}/${r2}}{1/${r1}+1/${r2}+1/${r3}}$`, q: `V_1=${v1}${u('V')}\\,(${r1}${u('k\\Omega')}),\\;V_2=${v2}${u('V')}\\,(${r2}${u('k\\Omega')}),\\;R=${r3}${u('k\\Omega')}`, ask: '2つの電源をそれぞれの抵抗を通して節点 A につなぎ、A と GND の間に $R$ を入れた。A の電位は何 V か（割り切れないときは分数で）', ans: fplain(f), a: `${ftex(f)}${u('V')}` }; }),
    T('dc.thevenin', '21010', 80, { req: ['thevenin'], short: ['divider'], alt: [], ext: [] },
      () => { const [a, b, p] = pick([[3, 6, 2], [4, 12, 3], [6, 3, 2], [12, 6, 4], [6, 12, 4], [10, 10, 5]]), k = ri(1, 3), rl = ri(1, 5), v = 3 * k * (a + b) / gcd(a + b, b), v0 = v * b / (a + b), f = frac(Math.round(v0 * 1000), Math.round(1000 * (p + rl))); return { look: '分圧回路に負荷をつなぐ', how: 'テブナンの等価回路：$V_0=\\dfrac{R_2}{R_1+R_2}V$、$R_0=R_1\\parallel R_2$', step: `$V_0=${num(v0)}${u('V')},\\ R_0=${p}${u('k\\Omega')}$`, q: `V=${v}${u('V')},\\;R_1=${a}${u('k\\Omega')},\\;R_2=${b}${u('k\\Omega')},\\;R_L=${rl}${u('k\\Omega')}`, ask: '$R_1,R_2$ の分圧回路で、$R_2$ に並列に $R_L$ をつないだ。$R_L$ の電流は何 mA か（割り切れないときは分数で）', ans: fplain(f), a: `${ftex(f)}${u('mA')}` }; }),
    T('dc.maxpower', '21100', 60, { req: ['match'], short: [], alt: [], ext: [] },
      () => { const r = pick([1, 2, 4, 5, 8]), v = ri(2, 10) * 2, f = frac(v * v, 4 * r); return { look: '負荷の最大電力', how: '$R=R_0$ のとき $\\dfrac{V_0^2}{4R_0}$', step: `$\\dfrac{${v}^2}{4\\times${r}}$`, q: `V_0=${v}${u('V')},\\quad R_0=${r}${u('k\\Omega')}`, ask: '負荷で得られる電力の最大値は何 mW か（割り切れないときは分数で）', ans: fplain(f), a: `${ftex(f)}${u('mW')}` }; }),
  ],
  ac: [
    T('ac.impedance', '10010', 35, { req: ['phasor'], short: [], alt: [], ext: [] },
      () => { const [r, x, z] = pick(TRI), k = pick([1, 10]); return { look: '抵抗とリアクタンスの直列', how: '$|Z|=\\sqrt{R^2+X^2}$', step: `$\\sqrt{${r * k}^2+${x * k}^2}$`, q: `Z=${r * k}${pick(['+', '-'])}j${x * k}${u('\\Omega')}`, ask: 'インピーダンスの大きさは何 Ω か', ans: `${z * k}`, a: `${z * k}${u('\\Omega')}` }; }),
    T('ac.power', '21010', 60, { req: ['acpower'], short: ['phasor'], alt: [], ext: [] },
      () => { const [r, x, z] = pick(TRI.slice(0, 4)), i = ri(1, 6), v = z * i; return { look: '交流の有効電力', how: '電流を求めてから $P=RI^2$', step: `$|Z|=${z}${u('\\Omega')},\\ I=${i}${u('A')}$`, q: `V=${v}${u('V')},\\quad Z=${r}+j${x}${u('\\Omega')}`, ask: '有効電力は何 W か（$V$ は実効値）', ans: `${r * i * i}`, a: `${r * i * i}${u('W')}` }; }),
    T('ac.pf', '21010', 65, { req: ['acpower'], short: [], alt: [], ext: [] },
      () => { const [r, x, z] = pick([[3, 4, 5], [4, 3, 5]]), k = ri(1, 9), p = r * k * 100; return { look: '無効電力', how: '皮相電力は $P/\\cos\\varphi$、無効電力は三平方の定理で', step: `皮相電力は $${p}\\div${r / z}=${num(p * z / r)}${u('VA')}$`, q: `P=${p}${u('W')},\\quad\\cos\\varphi=${r / z}`, ask: '無効電力は何 var か', ans: `${x * k * 100}`, a: `${x * k * 100}${u('var')}` }; }),
    T('ac.q', '21010', 70, { req: ['reson'], short: [], alt: [], ext: [] },
      () => { const [l, c, z] = pick([[1, 1, 1000], [4, 1, 2000], [1, 4, 500], [9, 1, 3000], [4, 4, 1000], [1, 25, 200]]), r = pick([10, 20, 50, 100].filter(r => z % r === 0)); return { look: '直列共振の Q 値', how: '$Q=\\dfrac1R\\sqrt{\\dfrac LC}$', step: `$\\sqrt{\\dfrac{${l}\\times10^{-3}}{${c}\\times10^{-9}}}=${z}${u('\\Omega')}$`, q: `R=${r}${u('\\Omega')},\\;L=${l}${u('mH')},\\;C=${c}${u('nF')}`, ask: '$R,L,C$ の直列共振回路の $Q$ 値を求めよ', ans: `${z / r}`, a: `${z / r}` }; }),
    T('ac.lpf', '21110', 80, { req: ['bode'], short: ['phasor'], alt: [], ext: [] },
      () => { const [n, d, t] = pick([[3, 4, '4/5'], [4, 3, '3/5'], [5, 12, '12/13'], [12, 5, '5/13'], [8, 15, '15/17']]), f = frac(n, d); return { look: '1次ローパスの振幅比', how: '$\\dfrac1{\\sqrt{1+(\\omega CR)^2}}$', step: `$1+\\left(${ftex(f)}\\right)^2=\\left(\\dfrac{${t.split('/')[1]}}{${d}}\\right)^2$`, q: `\\omega CR=${ftex(f)}`, ask: 'RC ローパスフィルタの、出力と入力の振幅の比（分数）', ans: t, a: t.replace(/(\d+)\/(\d+)/, '\\dfrac{$1}{$2}') }; }),
    T('ac.match', '22120', 110, { req: ['match', 'phasor'], short: [], alt: [], ext: [] },
      () => { const [r, x, z] = pick(TRI.slice(0, 4)), k = ri(1, 5), v = 2 * k * (z + r), f = frac(v * v, 2 * (z + r)); return { look: 'リアクタンスをもつ電源と抵抗負荷', how: '$R=|Z_0|$ のとき最大で、$P=\\dfrac{V^2}{2(R+r)}$', step: `$R=\\sqrt{${r}^2+${x}^2}=${z}${u('\\Omega')}$`, q: `V=${v}${u('V')},\\quad Z_0=${r}+j${x}${u('\\Omega')}`, ask: '純抵抗の負荷で得られる電力の最大値は何 W か（$V$ は実効値）', ans: fplain(f), a: `${ftex(f)}${u('W')}` }; }),
  ],
  tran: [
    T('tran.final', '11110', 50, { req: ['tau', 'cont'], short: [], alt: [], ext: [] },
      () => { const a = ri(1, 4), b = ri(1, 4), k = ri(1, 4), v = k * (a + b), w = pick([0, 1]); return { look: w ? '十分後のコンデンサの電圧' : '直後のコンデンサの電流', how: w ? '十分後は $C$ を開放とみる' : '直後は空の $C$ を短絡とみる', step: w ? `$R_1,R_2$ の分圧` : `$V$ がすべて $R_1$ にかかる`, q: `V=${v}${u('V')},\\;R_1=${a}${u('k\\Omega')},\\;R_2=${b}${u('k\\Omega')}`, ask: `$V$ から $R_1$ を通して、並列の $R_2$ と空の $C$ につないだ。${w ? '十分後の $C$ の電圧は何 V か' : '直後に $C$ に流れこむ電流は何 mA か（割り切れないときは分数で）'}`, ans: w ? `${k * b}` : fplain(frac(v, a)), a: w ? `${k * b}${u('V')}` : `${ftex(frac(v, a))}${u('mA')}` }; }),
    T('tran.time', '21010', 70, { req: ['tau'], short: [], alt: [], ext: [] },
      () => { const n = ri(2, 5), t = pick([1, 2, 5, 10]); return { look: '目標の電圧に届く時刻', how: '$v=V(1-e^{-t/\\tau})$ を $t$ について解く', step: `$e^{-t/\\tau}=\\dfrac1{${n}}$`, q: `\\tau=${t}${u('ms')},\\quad\\dfrac vV=${ftex(frac(n - 1, n))}`, ask: '空のコンデンサを充電するとき、この電圧になる時刻は何 ms か（log を使って答える）', ans: `${t === 1 ? '' : t} log(${n})`, a: `${t === 1 ? '' : t}\\ln${n}${u('ms')}` }; }),
    T('tran.tau2', '21110', 80, { req: ['tau'], short: ['thevenin'], alt: [], ext: [] },
      () => { const [a, b, p] = pick([[3, 6, 2], [4, 12, 3], [6, 12, 4], [10, 10, 5], [20, 30, 12], [12, 24, 8]]), c = pick([1, 2, 5, 10]); return { look: '並列抵抗のある RC 回路の時定数', how: '$C$ の両端から見た抵抗（電源は短絡）を使う', step: `$R_1\\parallel R_2=${p}${u('k\\Omega')}$`, q: `R_1=${a}${u('k\\Omega')},\\;R_2=${b}${u('k\\Omega')},\\;C=${c}${u('\\mu F')}`, ask: '電源から $R_1$ を通して、並列の $R_2$ と $C$ につないだ。時定数は何 ms か', ans: `${p * c}`, a: `${p * c}${u('ms')}` }; }),
    T('tran.damping', '22120', 120, { req: ['second'], short: [], alt: [], ext: [] },
      () => { const [l, c, z] = pick([[1, 1, 1000], [4, 1, 2000], [1, 4, 500], [9, 1, 3000], [4, 4, 1000]]), r = pick([z / 2, z, z * 2, z * 4]), f = frac(r, 2 * z); return { look: 'RLC 直列回路の減衰係数', how: '$s^2+\\dfrac RLs+\\dfrac1{LC}$ を $s^2+2\\zeta\\omega_ns+\\omega_n^2$ と比べ、$\\zeta=\\dfrac R2\\sqrt{\\dfrac CL}$', step: `$\\sqrt{\\dfrac LC}=${z}${u('\\Omega')}$`, q: `R=${r}${u('\\Omega')},\\;L=${l}${u('mH')},\\;C=${c}${u('nF')}`, ask: '直列回路の減衰係数 $\\zeta$ を求めよ', ans: fplain(f), a: ftex(f) }; }),
  ],
  elec: [
    T('elec.ic', '10000', 30, { req: ['bias'], short: [], alt: [], ext: [] },
      () => { const b = pick([100, 150, 200, 50]), i = pick([10, 20, 30, 40, 5]); return { look: '電流増幅率', how: '$I_C=\\beta I_B$', step: `$${b}\\times${i}${u('\\mu A')}$`, q: `\\beta=${b},\\quad I_B=${i}${u('\\mu A')}`, ask: '活性領域のコレクタ電流は何 mA か', ans: num(b * i / 1000), a: `${num(b * i / 1000)}${u('mA')}` }; }),
    T('elec.vce', '21010', 55, { req: ['bias'], short: [], alt: [], ext: [] },
      () => { const v = pick([9, 10, 12, 15]), r = pick([1, 2, 3, 4]), i = pick([0.5, 1, 1.5, 2]); return { look: 'コレクタの電位', how: '$V_{CE}=V_{CC}-R_CI_C$', step: `$${v}-${r}\\times${i}$`, q: `V_{CC}=${v}${u('V')},\\;R_C=${r}${u('k\\Omega')},\\;I_C=${i}${u('mA')}`, ask: 'エミッタ接地で、$V_{CE}$ は何 V か', ans: num(v - r * i), a: `${num(v - r * i)}${u('V')}` }; }),
    T('elec.gain', '21010', 60, { req: ['smallsig'], short: [], alt: [], ext: [] },
      () => { const i = pick([0.5, 1, 2]), r = pick([1.3, 2.6, 3.9, 5.2]); return { look: 'エミッタ接地の利得', how: '$-g_mR_C=-\\dfrac{I_CR_C}{V_T}$', step: `$g_m=\\dfrac{${i}${u('mA')}}{26${u('mV')}}$`, q: `I_C=${i}${u('mA')},\\;R_C=${r}${u('k\\Omega')},\\;V_T=26${u('mV')}`, ask: 'エミッタ接地増幅回路（エミッタは交流的に接地、負荷は $R_C$ だけ）の電圧利得（符号も含む）を求めよ', ans: num(-i * r * 1000 / 26), a: num(-i * r * 1000 / 26) }; }),
    T('elec.inv', '10010', 35, { req: ['vshort'], short: [], alt: [], ext: [] },
      () => { const a = pick([1, 2, 5, 10]), k = ri(2, 12), n = pick([0, 1]); return { look: n ? '非反転増幅' : '反転増幅', how: n ? '利得は $1+\\dfrac{R_2}{R_1}$' : '利得は $-\\dfrac{R_2}{R_1}$', step: `$\\dfrac{R_2}{R_1}=${k}$`, q: `R_1=${a}${u('k\\Omega')},\\quad R_2=${a * k}${u('k\\Omega')}`, ask: `オペアンプの${n ? '非反転' : '反転'}増幅回路の電圧利得（符号も含む。$R_2$ は出力から −入力への帰還抵抗、$R_1$ は −入力につながるもう1本）`, ans: `${n ? 1 + k : -k}`, a: `${n ? 1 + k : -k}` }; }),
    T('elec.sum', '21010', 60, { req: ['vshort'], short: ['superpos'], alt: [], ext: [] },
      () => { const r = pick([10, 20]), a = pick([2, 5, 10]), b = pick([2, 4, 5, 10]), v1 = nz(-2, 2), v2 = nz(-2, 2), o = -(r / a * v1 + r / b * v2); return { look: '加算回路', how: '−入力は仮想接地。$v_o=-R\\left(\\dfrac{V_1}{R_1}+\\dfrac{V_2}{R_2}\\right)$', step: `$-\\left(${num(r / a)}\\times(${v1})+${num(r / b)}\\times(${v2})\\right)$`, q: `R=${r},\\;R_1=${a},\\;R_2=${b}${u('[k\\Omega]')},\\;V_1=${v1},\\;V_2=${v2}${u('[V]')}`, ask: '反転加算回路（帰還抵抗 $R$）の出力は何 V か（飽和しないとする）', ans: num(o), a: `${num(o)}${u('V')}` }; }),
    T('elec.mos', '21010', 75, { req: ['satcheck'], short: ['bias'], alt: [], ext: [] },
      () => { const k = pick([1, 2, 4]), o = ri(1, 3), s = pick([0, 1]), d = s ? o + ri(1, 3) : o / 2, i = s ? k / 2 * o * o : k * (o * d - d * d / 2); return { look: 'MOSFET の電流', how: '$V_{DS}$ と $V_{GS}-V_{th}$ を比べて、飽和か線形かを決める', step: `$V_{GS}-V_{th}=${o}${u('V')}$ なので${s ? '飽和：$\\dfrac K2(V_{GS}-V_{th})^2$' : '線形：$K\\left[(V_{GS}-V_{th})V_{DS}-\\dfrac{V_{DS}^2}2\\right]$'}`, q: `K=${k}${u('mA/V^2')},\\;V_{th}=1,\\;V_{GS}=${o + 1},\\;V_{DS}=${num(d)}${u('[V]')}`, ask: 'NMOS のドレイン電流は何 mA か（飽和領域の電流を $\\dfrac{K}{2}(V_{GS}-V_{th})^2$ とする）', ans: num(i), a: `${num(i)}${u('mA')}` }; }),
    T('elec.emitter', '22120', 110, { req: ['bias'], short: ['divider'], alt: [], ext: [] },
      () => { const vb = pick([1.7, 2.7, 3.7]), re = vb - 0.7, rc = pick([2, 3, 4]), v = pick([12, 15]), k = pick([1, 2]), i = k, r2 = 10, r1 = num(10 * (v / vb - 1)); return { look: '電流帰還バイアス', how: 'ベースの電位 → エミッタの電位（−0.7 V）→ 電流 → コレクタの電位', step: `$V_E=${num(vb)}-0.7=${num(re)}${u('V')},\\ I=${i}${u('mA')}$`, q: `V_{CC}=${v}${u('V')},\\;V_B=${vb}${u('V')},\\;R_E=${num(re / k)}${u('k\\Omega')},\\;R_C=${rc}${u('k\\Omega')}`, ask: 'NPN（$V_{BE}=0.7$ V、ベース電流は無視）のコレクタの電位は何 V か', ans: num(v - rc * i), a: `${num(v - rc * i)}${u('V')}` }; }),
  ],
  digi: [
    T('digi.tobin', '10000', 30, { req: ['numrep'], short: [], alt: [], ext: [] },
      () => { const n = ri(9, 63); return { look: '10進数を2進数に', how: '大きい 2 の累乗から引いていく', step: `$${n}=${[32, 16, 8, 4, 2, 1].filter(b => n & b).join('+')}$`, q: `${n}`, ask: '2進数で表せ', ans: n.toString(2), a: n.toString(2) }; }),
    T('digi.todec', '10000', 25, { req: ['numrep'], short: [], alt: [], ext: [] },
      () => { const n = ri(17, 127); return { look: '2進数を10進数に', how: '1 の立っている桁の重みを足す', step: `$${[64, 32, 16, 8, 4, 2, 1].filter(b => n & b).join('+')}$`, q: `${n.toString(2)}_{(2)}`, ask: '10進数で表せ', ans: `${n}`, a: `${n}` }; }),
    T('digi.hex', '10000', 30, { req: ['numrep'], short: [], alt: [], ext: [] },
      () => { const n = ri(17, 250), h = n.toString(16).toUpperCase(); return { look: '16進数を10進数に', how: '上の桁 × 16 + 下の桁（A=10、…、F=15）', step: `$${n >> 4}\\times16+${n & 15}$`, q: `\\mathrm{${h}}_{(16)}`, ask: '10進数で表せ', ans: `${n}`, a: `${n}` }; }),
    T('digi.twos', '21010', 55, { req: ['numrep'], short: [], alt: [], ext: [] },
      () => { const n = ri(3, 120); return { look: '2の補数の値', how: '先頭が 1 なら負。$2^8=256$ を引く', step: `符号なしで読むと $${256 - n}$`, q: `${bin(256 - n, 8)}`, ask: '8ビットの2の補数として読んだ値（10進数）', ans: `${-n}`, a: `${-n}` }; }),
    T('digi.demorgan', '11010', 45, { req: ['boole'], short: [], alt: [], ext: [] },
      () => { const [q, s, a, l] = pick([["\\overline{\\overline{A}\\,B}", "論理2{A+B'}", "A+\\overline{B}", '$\\overline{\\overline A}+\\overline B$'], ["\\overline{A+\\overline{B}}", "論理2{A'B}", "\\overline{A}\\,B", '$\\overline A\\cdot\\overline{\\overline B}$'], ["\\overline{\\overline{A}+\\overline{B}}", '論理2{AB}', 'A\\,B', '$\\overline{\\overline A}\\cdot\\overline{\\overline B}$'], ["\\overline{\\overline{A}\\cdot\\overline{B}}", '論理2{A+B}', 'A+B', '$\\overline{\\overline A}+\\overline{\\overline B}$'], ["\\overline{\\overline{A\\,B}+C}", "論理3{ABC'}", "A\\,B\\,\\overline{C}", '$\\overline{\\overline{AB}}\\cdot\\overline C$']]); return { look: '式全体の否定', how: 'ド・モルガンの法則：積と和を入れかえて、それぞれを否定', step: l, q, ask: "長い否定をなくして簡単にせよ（否定は $A'$ と入力）", ans: s, a, bool: 1 }; }),
    T('digi.absorb', '21110', 75, { req: ['boole'], short: ['kmap'], alt: [], ext: [] },
      () => { const [q, s, a, l] = pick([["A\\,B+A\\,\\overline{B}", '論理1{A}', 'A', '$A(B+\\overline B)$'], ["A+\\overline{A}\\,B", '論理2{A+B}', 'A+B', '$(A+\\overline A)(A+B)$'], ["A+A\\,B", '論理1{A}', 'A', '$A(1+B)$'], ["A\\,(\\overline{A}+B)", '論理2{AB}', 'A\\,B', '$A\\overline A+AB$'], ["(A+B)(A+\\overline{B})", '論理1{A}', 'A', '$A+B\\overline B$'], ["A\\,B+\\overline{A}\\,C+B\\,C", "論理4{AB+A'C}", "A\\,B+\\overline{A}\\,C", '$BC=ABC+\\overline ABC$ は、ほかの2項に含まれる'], ["\\overline{A}\\,\\overline{B}+\\overline{A}\\,B+A\\,B", "論理2{A'+B}", "\\overline{A}+B", '$\\overline A\\,\\overline B+\\overline AB=\\overline A$、$\\overline AB+AB=B$']]); return { look: '論理式の簡単化', how: '$X+\\overline X=1$、$X+XY=X$、$X+\\overline XY=X+Y$', step: l, q, ask: "最も簡単な積和形にせよ（否定は $A'$ と入力）", ans: s, a, bool: 1 }; }),
    T('digi.freq', '22120', 105, { req: ['timing'], short: [], alt: [], ext: [] },
      () => { const s = pick([1, 2]), q = pick([1, 2]), T0 = pick([5, 8, 10, 20]), g = pick([1, 2].filter(g => (T0 - s - q) % g === 0 && T0 - s - q > 0)), n = (T0 - s - q) / g; return { look: '最高動作周波数', how: '周期 ≧ FF の遅延 + 組み合わせの遅延 + セットアップ時間', step: `$${q}+${g}\\times${n}+${s}=${T0}${u('ns')}$`, q: `t_{\\mathrm{FF}}=${q},\\;t_{\\mathrm{gate}}=${g},\\;t_{\\mathrm{setup}}=${s}${u('[ns]')}`, ask: `フリップフロップの間にゲートが最大 ${n} 段ある。クロックの最高周波数は何 MHz か`, ans: `${1000 / T0}`, a: `${1000 / T0}${u('MHz')}` }; }),
  ],
  semi: [
    T('semi.np', '10000', 35, { req: ['massact'], short: [], alt: [], ext: [] },
      () => { const e = ri(14, 18); return { look: '少数キャリアの密度', how: '$np=n_i^2$', step: `$\\dfrac{10^{20}}{10^{${e}}}$`, q: `n_i=10^{10},\\quad N_D=10^{${e}}${u('[cm^{-3}]')}`, ask: '正孔の密度は何 cm⁻³ か（10^4 のように入力）', ans: `10^${20 - e}`, a: `10^{${20 - e}}` }; }),
    T('semi.ratio60', '10010', 40, { req: ['expiv'], short: [], alt: [], ext: [] },
      () => { const n = ri(1, 5); return { look: '電流の桁と電圧', how: '10 倍ごとに約 60 mV（室温）', step: `$${n}\\times60$`, q: `\\dfrac{I_2}{I_1}=10^{${n}},\\quad\\dfrac{kT}{q}\\ln10=60${u('mV')}`, ask: '理想的なダイオードの電圧の差は何 mV か', ans: `${60 * n}`, a: `${60 * n}${u('mV')}` }; }),
    T('semi.rho', '21010', 75, { req: ['drift'], short: [], alt: [], ext: [] },
      () => { const e = pick([15, 16, 17]), m = pick([1250, 1000, 500, 625]), s = 1.6e-19 * 10 ** e * m; return { look: '導電率', how: '$\\sigma=qn\\mu$', step: `$1.6\\times10^{-19}\\times10^{${e}}\\times${m}$`, q: `n=10^{${e}}${u('cm^{-3}')},\\quad\\mu=${m}${u('cm^2/(V\\cdot s)')},\\quad q=1.6\\times10^{-19}${u('C')}`, ask: '導電率は何 S/cm か', ans: num(s), a: `${num(s)}${u('S/cm')}` }; }),
    T('semi.depl', '21110', 80, { req: ['poisson'], short: [], alt: [], ext: [] },
      () => { const k = pick([3, 8, 15, 24]), m = Math.sqrt(k + 1), w = pick([0, 1]); return { look: '空乏層の幅・容量と電圧', how: '$W\\propto\\sqrt{V_{bi}-V}$、$C\\propto\\dfrac1W$', step: `$\\sqrt{1+${k}}=${m}$`, q: `V=-${k}\\,V_{bi}`, ask: `階段接合にこの逆電圧を加えると、${w ? '接合容量' : '空乏層の幅'}は 0 V のときの何倍か（割り切れないときは分数で）`, ans: w ? `1/${m}` : `${m}`, a: w ? `\\dfrac1{${m}}` : `${m}` }; }),
    T('semi.einstein', '21010', 60, { req: ['drift'], short: [], alt: [], ext: [] },
      () => { const m = pick([100, 400, 500, 1000, 1500, 200]); return { look: 'アインシュタインの関係', how: '$D=\\dfrac{kT}q\\mu$', step: `$0.026\\times${m}$`, q: `\\mu=${m}${u('cm^2/(V\\cdot s)')},\\quad\\dfrac{kT}q=26${u('mV')}`, ask: '拡散係数は何 cm²/s か', ans: num(0.026 * m), a: `${num(0.026 * m)}${u('cm^2/s')}` }; }),
    T('semi.fermi', '22120', 110, { req: ['massact', 'expiv'], short: [], alt: [], ext: [] },
      () => { const e = ri(14, 18), p = pick([0, 1]); return { look: 'フェルミ準位の位置', how: `$E_F-E_i=${p ? '-' : ''}kT\\ln\\dfrac{N}{n_i}$`, step: `$\\ln10^{${e - 10}}=${e - 10}\\ln10$`, q: `N_${p ? 'A' : 'D'}=10^{${e}},\\quad n_i=10^{10}${u('[cm^{-3}]')},\\quad kT\\ln10=60${u('meV')}`, ask: '$E_F-E_i$ は何 meV か（符号も含む）', ans: `${(p ? -1 : 1) * 60 * (e - 10)}`, a: `${(p ? -1 : 1) * 60 * (e - 10)}${u('meV')}` }; }),
  ],
};
export { GEN, formOK };   // テスト（tests/drill_templates.test.mjs）用
const HINT_LABELS = ['着眼点', '技法', '変形の方向'];
export const TOPICS = [
  { id: 'unit', name: '単位と電卓なし計算', sub: 'mA・kΩ・μs・dB', icon: 'k·m' },
  { id: 'dc', name: '直流回路', sub: '分圧・分流・テブナン', icon: 'Ω' },
  { id: 'ac', name: '交流回路', sub: 'インピーダンス・電力・Q', icon: '∿' },
  { id: 'tran', name: '過渡現象', sub: '時定数・初期値・減衰', icon: 'τ' },
  { id: 'elec', name: '電子回路', sub: 'トランジスタ・オペアンプ', icon: '▷' },
  { id: 'digi', name: 'デジタル', sub: '2進数・論理式・遅延', icon: '01' },
  { id: 'semi', name: '半導体', sub: 'キャリア密度・空乏層', icon: 'pn' },
  { id: 'mix', name: 'ミックス', sub: 'すべての分野から', icon: '∗' },
];
// ---------------------------------------------------------------- 計算帯（第5.3節）
// 上から順に判定する。level は画面に出す既存の段階、label はその名前（js/catalog.js の LEVELS：0 基礎・1 標準・2 入試基礎・3 入試標準）
export const BANDS = [
  { id: 'advanced', name: '発展', level: 3, label: LEVELS[3], desc: '技法を重ね、定義域・区間・場合分けなどの条件も処理する計算（目安200秒以上）' },
  { id: 'applied', name: '応用', level: 2, label: LEVELS[2], desc: '2つの技法や条件を組み合わせる計算（目安100〜200秒）' },
  { id: 'standard', name: '標準', level: 1, label: LEVELS[1], desc: '書き換えを重ねる計算（目安50〜100秒）' },
  { id: 'basic', name: '基礎', level: 0, label: LEVELS[0], desc: '公式を1〜2回使う短い計算（目安45秒まで）' },
];
// v0.68.0：負荷（5軸の合計）で決める。最大の軸だけで決めると、1軸だけ高い短い問題が上の帯に入り、
//   帯どうしで手順の長さ・時間が重なっていた（docs/calculation-improvement-plan.md の「v0.68.0 の見直し」）
//   発展：合計 11 以上で、変形・発想・精度・技巧性のどれかが 3（v0.70.0）／ 応用：合計 7〜10 ／ 標準：合計 4〜6 ／ 基礎：合計 3 以下
//     発展は「長いだけ」でなく、見通しのきかない変形・新しい文字・条件で答えが変わる・技法の組み合わせのどれかを最大にもつ
export const LOAD = { standard: 4, applied: 7, advanced: 11 };
export const loadOf = (axes) => ['V', 'T', 'I', 'P', 'K'].reduce((a, k) => a + axes[k], 0);
export function bandOf(axes) {
  const L = loadOf(axes);
  if (L >= LOAD.advanced && Math.max(axes.T, axes.I, axes.P, axes.K) === 3) return BANDS[0];
  if (L >= LOAD.applied) return BANDS[1];
  if (L >= LOAD.standard) return BANDS[2];
  return BANDS[3];
}
// 帯ごとの目安の秒数の範囲（テストで守る）：帯が上がれば手順と時間がはっきり増えるように
export const SEC_RANGE = { 0: [15, 45], 1: [50, 100], 2: [100, 200], 3: [200, 480] };

export const TEMPLATES = Object.entries(GEN).flatMap(([topic, list]) => list.map(t => ({ ...t, topic })));
const BY_ID = new Map(TEMPLATES.map(t => [t.id, t]));
export const templateById = (id) => BY_ID.get(id) || null;
const newSeed = () => Math.floor(Math.random() * 4294967296);

// テンプレート ID と種から問題を作る（同じ ID・種なら同じ問題）。答えが採点の書式として読めなければ null
export function makeFromTemplate(id, seed) {
  const tpl = BY_ID.get(id);
  if (!tpl) return null;
  const saved = rand;
  rand = rngFrom(seed);
  let p;
  try { p = tpl.gen(); } finally { rand = saved; }
  try {
    const spec = parseSpec(p.ans);
    // 答えが1つの欄として読めること（先頭の「(数)」を小問の番号と読まれて係数が消えるのを防ぐ。v0.58.2）
    if (spec.parts.length !== 1 || spec.parts[0].n !== '' || spec.parts[0].fields.length !== 1) return null;
    const f = spec.parts[0].fields[0];
    if (checkField(f, { mode: 'plain', text: f.kind === 'expr' ? f.value.src : f.src }).ok !== true) return null;
    return { ...p, id, seed: seed >>> 0, topic: tpl.topic, field: f, tech: tpl.tech };
  } catch { return null; }
}

// 出題するテンプレートの範囲（v0.65.0）：分野（'mix' は全分野）・計算帯（既存の段階 0〜3。null はすべて）・解法カード
//   tech を指定したとき（集中練習）は分野を問わず、そのカードを req か short にもつテンプレート
export const BAND_MIN = 3;   // 計算帯で選ぶとき、テンプレートがこれより少ない分野は選べない
export function poolFor(topic, { band = null, tech = null } = {}) {
  return TEMPLATES.filter(t => (tech ? [...t.tech.req, ...t.tech.short].includes(tech) : topic === 'mix' || t.topic === topic)
    && (band == null || bandOf(t.axes).level === band));
}

export function makeProblem(topic, opts = {}) {
  const pool = poolFor(topic, { band: opts.band, tech: opts.tech });
  if (!pool.length) throw new Error('この条件の問題がありません');
  // ミックス（絞り込みなし）は、分野を先に選んでから（分野ごとのテンプレート数の差で偏らないように）。それ以外はテンプレートから
  const choose = () => (topic === 'mix' && opts.band == null && !opts.tech ? pick(GEN[pick(Object.keys(GEN))]) : pick(pool));
  for (let tries = 0; tries < 20; tries++) {
    const p = makeFromTemplate(choose().id, newSeed());
    if (p) return p;
  }
  throw new Error('問題を作れませんでした');
}

// 「因数分解せよ」は積の形、「展開せよ」は和の形で答えているか
function formOK(text, form) {
  if (!form) return true;
  let ast;
  try { ast = parse(text.replace(/^[^=]*=(?!=)/, '')); } catch { return true; }
  while (ast.t === 'neg') ast = ast.a;
  if (form === 'factor') return ast.t === 'bin' && (ast.op === '*' || ast.op === '^');
  if (form === 'expand') {
    const noProd = (a) => a.t === 'num' || a.t === 'var' || (a.t === 'bin' && a.op === '^' && a.a.t === 'var') || (a.t === 'neg' && noProd(a.a)) ||
      // 先頭の係数が負（-2x^3）は「(-2)・x^3」と読まれるので、負の数も係数として認める（v0.70.0）
      (a.t === 'bin' && a.op === '*' && (a.a.t === 'num' || (a.a.t === 'neg' && a.a.a.t === 'num') || a.a.t === 'var' || a.a.t === 'bin' && a.a.op === '^') && (a.b.t === 'var' || a.b.t === 'bin' && a.b.op === '^' && a.b.a.t === 'var' || a.b.t === 'num'));
    const terms = (a) => a.t === 'bin' && (a.op === '+' || a.op === '-') ? [...terms(a.a), ...terms(a.b)] : [a];
    return terms(ast).every(noProd);
  }
  return true;
}

// ---------------------------------------------------------------- 画面
// 問題の式を、条件の区切り（,\quad と ,\;）で分ける。狭い画面では条件ごとに折り返す（1つの式のままだと、右の条件が画面の外に隠れる）
export const exprParts = (q) => q.split(/,(?:\\quad\s*|\\;)/);
function texParts(ctx, el, q, display) {
  const ps = exprParts(q); if (ps.length < 2) { ctx.tex(el, q, display); return; }
  el.textContent = ''; el.classList.add('dparts');
  ps.forEach((s, i) => { const e = document.createElement('span'); el.append(e, ' '); ctx.tex(e, (display ? '\\displaystyle ' : '') + s + (i < ps.length - 1 ? ',' : ''), false); });
}
const KEYS = ['-', '.', '/', '^', '(', ')', '√', 'log'];
const BKEYS = ['A', 'B', 'C', "'", '+', '(', ')', '⊕'];

// 自己ベストの鍵：計算帯を選んだときは「分野@段階」（出題の範囲が違うので分ける。v0.65.0）。集中練習は自己ベストを付けない
//   v0.69.0 で混合・実戦のモードを外した。以前の実戦の自己ベスト（「…:D」）と state.drill.mode は消さずに残し、読まない
export const bestKey = (topic, band) => (band == null ? topic : `${topic}@${band}`);

export function renderDrillHome(view, ctx, arg = '') {
  const st = ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
  // 解法カードからの集中練習：#drill=tech:<カードID>（v0.65.0）
  if (arg.startsWith('tech:')) {
    const tech = arg.slice(5);
    if (poolFor(null, { tech }).length) return runDrill(view, ctx, 'mix', { tech });
    ctx.toast('この解法カードの計算問題はまだありません');
  }
  const band = Number.isInteger(st.band) && BANDS.some(b => b.level === st.band) ? st.band : null;
  // 選べる計算帯：全体でテンプレートが BAND_MIN 以上あるもの（易しい順）
  const bands = [...BANDS].reverse().filter(b => poolFor('mix', { band: b.level }).length >= BAND_MIN);
  view.innerHTML = `
    <div class="fade-in">
      <div class="kicker">計算トレーニング</div>
      <h1>計算</h1>
      <p class="sub">その場で作る計算問題を、入力して自動採点します。正確さを優先して、慣れたら速さも。</p>
      ${nextHTML(ctx, st.log)}
      <h2 class="dstep"><span aria-hidden="true">1</span>難しさ</h2>
      <div class="segment dband" role="group" aria-label="難しさ"><button data-b="" class="${band == null ? 'on' : ''}" aria-pressed="${band == null}">すべて</button>${bands.map(b => `<button data-b="${b.level}" class="${band === b.level ? 'on' : ''}" aria-pressed="${band === b.level}">${b.label}</button>`).join('')}</div>
      <p class="muted small dband-note">${band == null ? `${bands.map(b => b.label).join('・')}をまぜて出します。難しさを選ぶと、どういう計算か、目安の秒数が出ます。` : `「${LEVELS[band]}」の問題だけを出します（${BANDS.find(b => b.level === band).desc}）。問題の種類が${BAND_MIN}つ未満の分野は選べません。`}</p>
      <h2 class="dstep"><span aria-hidden="true">2</span>分野を選んで始める</h2>
      <p class="muted small dset-note">1問ごとに記録し、分野と難しさの組み合わせごとに自己ベストを付けます。ヒントは3段まで開けて、そのあと答えを見られます。</p>
      <div class="toolbar"><span class="muted">1セット</span>
        <select id="dsize" aria-label="1セットの問題数">${[5, 10, 20].map(n => `<option value="${n}" ${n === st.size ? 'selected' : ''}>${n}問</option>`).join('')}</select></div>
      <div class="drill-grid">${(band == null ? TOPICS : [...TOPICS].sort((x, y) => (poolFor(y.id, { band }).length >= BAND_MIN) - (poolFor(x.id, { band }).length >= BAND_MIN))).map(t => {   // 計算帯を選んだときは選べる分野を先に
        const b = (st.best || {})[bestKey(t.id, band)];
        const nT = band == null ? Infinity : poolFor(t.id, { band }).length, off = nT < BAND_MIN;
        return `<button class="drill-card" data-t="${t.id}" ${off ? 'disabled aria-disabled="true"' : ''}>
          <span class="dicon">${t.icon}</span>
          <b>${t.name}</b><span>${t.sub}</span>
          <small>${off ? (nT ? `この難しさは${nT}種類だけ` : 'この難しさの問題はまだありません') : b ? `ベスト ${b.ok}/${b.n}・${fmtTime(b.ms)}` : 'まだ記録なし'}</small>
        </button>`;
      }).join('')}</div>
      ${feelHTML(ctx, st.log)}
    </div>`;
  view.querySelectorAll('.dfeel b, .dnext b').forEach(el => ctx.math(el));   // カード名に数式があるとき
  view.querySelector('#dsize').addEventListener('change', (e) => { (ctx.state.drill || (ctx.state.drill = { size: 10, best: {} })).size = +e.target.value; ctx.save(); });
  view.querySelectorAll('.dband button').forEach(b => b.addEventListener('click', () => {
    const d = ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
    if (b.dataset.b === '') delete d.band; else d.band = +b.dataset.b;
    ctx.save();
    keepScroll(() => renderDrillHome(view, ctx));
  }));
  view.querySelectorAll('.drill-card:not([disabled])').forEach(b => b.addEventListener('click', () => runDrill(view, ctx, b.dataset.t, { band })));
}

function fmtTime(ms) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; }

// ---------------------------------------------------------------- 計算の手応え（v0.67.0。js/drillfeel.js）
// 記録が数えられる解法カード：テンプレートの req・short。問題ごとの指定（cards。int.classic）があるテンプレートは、種から問題を作り直して使う
let perProblemCards = null;
const feelCache = new Map();
function entryCards(e) {
  const tpl = templateById(e.d);
  if (!tpl) return [];
  if (!perProblemCards) perProblemCards = new Set(TEMPLATES.filter(t => (makeFromTemplate(t.id, 1) || {}).cards).map(t => t.id));
  if (!perProblemCards.has(tpl.id)) return [...tpl.tech.req, ...tpl.tech.short];
  const k = `${e.d}|${e.s}`;
  if (!feelCache.has(k)) { const p = Number.isInteger(e.s) ? makeFromTemplate(e.d, e.s) : null; feelCache.set(k, p && p.cards ? p.cards : [...tpl.tech.req, ...tpl.tech.short]); }
  return feelCache.get(k);
}
export function drillFeel(log, now = Date.now()) {
  return cardFeel(log, { now, cardsOf: entryCards, secOf: (id) => (templateById(id) || {}).sec || null });
}
export { feelText, FEEL_LABELS };

// 切り替えで描き直しても、スクロール位置を保つ（v0.68.0）
function keepScroll(fn) { const y = window.scrollY; fn(); window.scrollTo(0, y); }

// 次の一手（v0.68.0）：手応えの「復習どき」「練習中」のうち先頭の1つを、計算トップの上に出す
function nextHTML(ctx, log) {
  const f = drillFeel(log).find(x => x.status === 'review' || x.status === 'practice');
  if (!f) return '';
  const name = (ctx.techName && ctx.techName(f.card)) || f.card;
  return `<div class="dnext"><div><span class="chip dfeel-st st-${f.status}">${FEEL_LABELS[f.status]}</span> <b>次の一手：${ctx.esc(name)}</b>
    <div class="muted small">${feelText(f)}。この解法だけを集中して練習できます。</div></div>
    <a class="btn primary small" href="#drill=tech:${ctx.esc(f.card)}">集中練習</a></div>`;
}

// 計算トップの「計算の手応え」：解法カードごと。カードのページ（問題バンクの問題が並ぶ）と集中練習へ
function feelHTML(ctx, log) {
  const fs = drillFeel(log);
  if (!fs.length) return '';
  const row = (f) => {
    const name = (ctx.techName && ctx.techName(f.card)) || f.card;
    return `<li class="dfeel-row"><div class="dfeel-main"><span class="chip dfeel-st st-${f.status}">${FEEL_LABELS[f.status]}</span> <b>${ctx.esc(name)}</b>
      <div class="muted small">${feelText(f)}</div></div>
      <div class="dfeel-go"><a class="btn small" href="#tech=${ctx.esc(f.card)}">カード</a><a class="btn small" href="#drill=tech:${ctx.esc(f.card)}">集中練習</a></div></li>`;
  };
  const head = fs.slice(0, 6), rest = fs.slice(6);
  return `<h2 class="dfeel-h">計算の手応え</h2>
    <p class="muted small">解法ごとに、直近${FEEL.window}回の計算の記録から出した目安です（解法カードの習熟の判定とは別の物差し）。記録が${FEEL.minN}回たまるまでは「記録が少ない」と出ます。カードには、その解法を使う問題集の問題が並んでいます。</p>
    <ul class="dfeel">${head.map(row).join('')}</ul>
    ${rest.length ? `<details class="dfeel-more"><summary>ほかの${rest.length}つの解法</summary><ul class="dfeel">${rest.map(row).join('')}</ul></details>` : ''}`;
}

// opts：{ band }（計算帯）・{ tech }（解法カードの集中練習。記録に md:'B'）
function runDrill(view, ctx, topic, opts = {}) {
  const focusMode = !!opts.tech;
  // state.drill は同期・別のタブとの合わせで別のオブジェクトに置き換わることがあるので、書くときに取り直す（v0.60.0）
  const drillState = () => ctx.state.drill || (ctx.state.drill = { size: 10, best: {} });
  const n = drillState().size || 10;
  const probs = [];
  for (let i = 0; i < n; i++) probs.push(makeProblem(topic, opts));
  const focus = opts.tech ? (ctx.techName && ctx.techName(opts.tech)) || opts.tech : null;
  // 集中練習は、終えたら（やめたら）カードへ戻る
  const leave = () => { ctx.setImmersive(false); if (opts.tech) ctx.go(`#tech=${opts.tech}`); else renderDrillHome(view, ctx); };
  const res = [], rows = [];   // rows：結果画面の1問ごとの行（v0.68.0）
  const t0 = Date.now();
  let i = 0;
  ctx.setImmersive(true);
  const T = TOPICS.find(t => t.id === topic);
  const title = focus ? `集中練習：${ctx.esc(focus)}` : `${T.name}${opts.band == null ? '' : `・${LEVELS[opts.band]}`}`;

  function show() {
    const p = probs[i];
    const shownAt = Date.now();
    view.innerHTML = `
      <div class="fade-in drill">
        <div class="player-top"><button class="icon-btn" id="dquit" aria-label="やめる">×</button>
          <div class="progress"><div style="width:${Math.round(i / n * 100)}%"></div></div>
          <span class="count">${i + 1} / ${n}</span></div>
        <div class="kicker">${title}</div>
        <div class="dmeta"><span class="chip dlv lv-${bandOf(templateById(p.id).axes).level}">${bandOf(templateById(p.id).axes).label}</span><span class="muted small">目安 ${templateById(p.id).sec}秒</span></div>
        <div class="dq"><div class="dask">${p.ask.replace(/\$([^$]+)\$/g, (_, m) => `<span class="m">$${m}$</span>`)}</div><div class="dexpr" id="dexpr"></div></div>
        <div class="dhints" id="dh"></div>
        <div class="answer-row"><input class="answer-input" id="dans" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="${p.bool ? "例：A'B+C" : '答えを入力'}"></div>
        <div class="preview" id="dpv"></div>
        <div class="keypad" id="dkp">${(p.bool ? BKEYS : KEYS).map(k => `<button type="button" data-k="${ctx.esc(k)}">${ctx.esc(k)}</button>`).join('')}</div>
        <div class="btn-row"><button class="btn" id="dhint" aria-describedby="dhintnote">ヒント 1/3</button><button class="btn primary" id="dgo">判定</button></div>
        <p class="muted small dhint-note" id="dhintnote">ヒントを開いて正解しても記録に残ります（段数つき）。3段のあとは答えを見られます（不正解として記録）。</p>
        <div id="dfb"></div>
      </div>`;
    texParts(ctx, view.querySelector('#dexpr'), p.q, true);
    ctx.math(view.querySelector('.dask'));
    const inp = view.querySelector('#dans'), pv = view.querySelector('#dpv');
    inp.focus({ preventScroll: true });
    inp.addEventListener('input', () => {
      const v = inp.value.trim();
      if (!v) { pv.textContent = ''; return; }
      try { ctx.tex(pv, p.bool ? boolTeX(parseBool(v)) : toTeX(parse(v.replace(/^[^=]*=(?!=)/, '')))); pv.className = 'preview'; } catch { pv.textContent = '…'; pv.className = 'preview err'; }
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); view.querySelector('#dgo')?.click(); } });
    view.querySelectorAll('#dkp button').forEach(b => {
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        const k = b.dataset.k, ins = { sin: 'sin(', cos: 'cos(', log: 'log(', '√': 'sqrt(' }[k] ?? k;
        const s = inp.selectionStart ?? inp.value.length, e2 = inp.selectionEnd ?? s;
        inp.value = inp.value.slice(0, s) + ins + inp.value.slice(e2);
        inp.focus(); inp.setSelectionRange(s + ins.length, s + ins.length);
        inp.dispatchEvent(new Event('input'));
      });
    });
    view.querySelector('#dquit').addEventListener('click', leave);

    // 4段のヒント（v0.62.0）：1 着眼点 → 2 技法 → 3 変形の方向 → 4 答え。開いた段数を記録する（4 は答えを見たので不正解）
    let hOpen = 0;
    const hintBtn = view.querySelector('#dhint');
    if (hintBtn) hintBtn.addEventListener('click', () => {
      if (hOpen === 3) { hOpen = 4; settle(false, '', true); return; }
      hOpen++;
      const box = document.createElement('div');
      box.className = 'dhint fade-in';
      // 解法カード：問題ごとの指定（cards。int.classic の6問）があればそれ、なければテンプレートの req・short・alt
      const cards = hOpen === 2 && ctx.techName ? (p.cards || [...p.tech.req, ...p.tech.short, ...p.tech.alt]).map(ctx.techName).filter(Boolean) : [];
      box.innerHTML = `<span class="dhint-l">${HINT_LABELS[hOpen - 1]}</span><div>${ctx.esc([p.look, p.how, p.step][hOpen - 1])}${cards.length ? `<div class="dhint-cards"><span class="muted small">解法カード</span>${cards.map(c => `<span class="chip tech">${ctx.esc(c)}</span>`).join('')}</div>` : ''}</div>`;
      view.querySelector('#dh').appendChild(box);
      ctx.math(box);
      // 3段まではヒント。4回目は答えを見る（不正解として記録する）ことを、押す前にボタンで示す
      hintBtn.textContent = hOpen === 3 ? '答えを見る（不正解として記録）' : `ヒント ${hOpen + 1}/3`;
      hintBtn.classList.toggle('dshow', hOpen === 3);
      inp.focus({ preventScroll: true });
    });

    // 判定のあと・答えを見たあと（viewed）：記録して、結果と「次へ」を出す
    function settle(ok, note, viewed = false) {
      res.push(ok);
      rows.push({ p, ok, h: hOpen, ms: Date.now() - shownAt, viewed });
      // 1問ごとの記録（v0.60.0）：テンプレートID・種で問題を作り直せる。時間は1時間で頭打ち（開いたまま離れた場合）。h は開いたヒントの段数（v0.62.0）
      const now = Date.now();
      addDrillLog(drillState(), { d: p.id, s: p.seed, t: now, ok: ok ? 1 : 0, ms: Math.min(now - shownAt, 3600000), ...(note ? { f: 1 } : {}), ...(hOpen ? { h: hOpen } : {}), ...(focusMode ? { md: 'B' } : {}) });
      ctx.save();
      if (!viewed) ctx.play(ok ? 'correct' : 'wrong');
      inp.readOnly = true;
      view.querySelector('#dgo').remove();
      if (hintBtn) hintBtn.remove();
      const fb = view.querySelector('#dfb');
      const head = viewed ? '答えを見ました' : ok ? (hOpen ? `正解（ヒント ${hOpen}段）` : '正解') : '違います';
      fb.innerHTML = `<div class="result ${ok ? 'ok' : 'ng'} fade-in"><span class="mark">${ok ? ctx.ICON.ok : ctx.ICON.ng}</span><div>${head}${note ? `<small>${note}</small>` : ''}${viewed ? '<small>不正解として記録しました。次に出たときは、ヒントの段を少なくして解いてみよう。</small>' : ''}</div></div>
        ${ok ? '' : `<div class="solution"><div class="title">答</div><div class="dans" id="dkey"></div></div>`}
        <button class="btn primary block" id="dnext" style="margin-top:12px">${i + 1 < n ? '次へ' : '結果を見る'}</button>`;
      if (!ok) ctx.tex(fb.querySelector('#dkey'), p.a, true);
      const next = () => { i++; i < n ? show() : finish(); };
      fb.querySelector('#dnext').addEventListener('click', next);
      if (ok) setTimeout(() => { if (document.body.contains(fb) && fb.querySelector('#dnext')) next(); }, 650);
    }

    view.querySelector('#dgo').addEventListener('click', () => {
      const v = inp.value.trim();
      if (!v) return;
      const r = checkField(p.field, { mode: 'plain', text: v });
      if (r.syntax) { view.querySelector('#dfb').innerHTML = `<div class="inline-err">${ctx.esc(r.error || '書き方を確かめてください')}</div>`; return; }
      let ok = r.ok === true, note = '';
      if (ok && !formOK(v, p.form)) { ok = false; note = p.form === 'factor' ? '値は合っていますが、因数分解した形（積の形）で答えます。' : '値は合っていますが、展開した形（和の形）で答えます。'; }
      settle(ok, note);
    });
  }

  // 間違えた問題の解法（v0.67.0）：カードへのリンク。カードには、その解法を使う問題集の問題が並ぶ（問題バンクへの橋渡し）
  function missHTML() {
    const ids = [];
    res.forEach((ok, k) => {
      if (ok) return;
      const p = probs[k], c = (p.cards || [...p.tech.req, ...p.tech.short])[0];
      if (c && !ids.includes(c) && c !== opts.tech) ids.push(c);
    });
    if (!ids.length) return '';
    return `<div class="dmiss"><p class="small" style="margin:0 0 6px"><b>間違えた問題の解法</b>：カードで考え方と、この解法を使う問題集の問題を見られます。</p>
      <div class="dmiss-cards">${ids.slice(0, 4).map(c => `<a class="chip tech" href="#tech=${ctx.esc(c)}">${ctx.esc((ctx.techName && ctx.techName(c)) || c)}</a>`).join('')}</div></div>`;
  }

  function finish() {
    const ms = Date.now() - t0, ok = res.filter(Boolean).length;
    const st = drillState();
    st.best = st.best || {};
    // 自己ベスト：集中練習では付けない。計算帯を選んだときは「分野@段階」に付ける
    const key = bestKey(topic, opts.band), noBest = focusMode, prev = noBest ? null : st.best[key];
    const better = !noBest && (!prev || ok / n > prev.ok / prev.n || (ok / n === prev.ok / prev.n && ms < prev.ms));
    if (better) st.best[key] = { ok, n, ms, at: Date.now() };
    ctx.save();
    ctx.play('finish');
    view.innerHTML = `
      <div class="fade-in">
        <div class="kicker">${title}</div>
        <h1>${ok} / ${n} 正解</h1>
        <div class="stat-row">
          <div class="stat"><b>${Math.round(ok / n * 100)}%</b><span>正答率</span></div>
          <div class="stat"><b>${fmtTime(ms)}</b><span>かかった時間</span></div>
          <div class="stat"><b>${Math.round(ms / Math.max(1, res.length) / 1000)}秒</b><span>1問あたり</span></div>
        </div>
        <p class="muted small dsum">${res.length}問の記録を残しました。${noBest ? '集中練習では自己ベストを付けません。' : better ? (prev ? '<b>自己ベストを更新しました。</b>' : 'この組み合わせの最初の記録を、自己ベストにしました。') : prev ? `自己ベストは ${prev.ok}/${prev.n}・${fmtTime(prev.ms)}（更新なし）。` : ''}手応えは、計算トップの「計算の手応え」に反映されます。</p>
        <ol class="drows">${rows.map((r, k) => `<li class="${r.ok ? 'ok' : 'ng'}"><span class="dr-mark" aria-label="${r.ok ? '正解' : '不正解'}">${r.ok ? '○' : '×'}</span><span class="dr-q" data-k="${k}"></span><span class="dr-meta"><span class="chip dlv lv-${bandOf(templateById(r.p.id).axes).level}">${bandOf(templateById(r.p.id).axes).label}</span> ${Math.round(r.ms / 1000)}秒${r.viewed ? '・答えを見た' : r.h ? `・ヒント${r.h}段` : ''}</span></li>`).join('')}</ol>
        ${missHTML()}
        <div class="btn-row"><button class="btn" id="dagain">もう一度</button><button class="btn primary" id="dhome">${opts.tech ? 'カードに戻る' : '計算トップへ'}</button></div>
      </div>`;
    ctx.setImmersive(false);
    if (view.querySelector('.dmiss')) ctx.math(view.querySelector('.dmiss'));
    view.querySelectorAll('.dr-q').forEach(el => texParts(ctx, el, rows[+el.dataset.k].p.q, false));
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    ctx.birdSay(pick(ok === n
      ? ['全問正解！ 計算が安定してきました。', 'パーフェクト！ 手が覚えてきましたね。', '全問正解です。次は時間を少し縮めてみよう。']
      : ok >= n * 0.7
        ? ['いい調子です。間違えた形を、次はゆっくり確かめよう。', 'あと少しで全問正解！ 間違えた1問を見直そう。', 'だいぶ安定してきました。ミスの形をメモしておくと減らせます。']
        : ['計算はまず正確さから。符号と係数を1つずつ確認しよう。', '焦らなくて大丈夫。途中式を1行ずつ書くとミスが減ります。', 'ゆっくりでいいので、まずは全部合わせることを目指そう。']), { sound: false });
    view.querySelector('#dagain').addEventListener('click', () => runDrill(view, ctx, topic, opts));
    view.querySelector('#dhome').addEventListener('click', leave);
  }
  show();
}
