// アナログ回路の計算（修正節点解析 MNA）。画面には触れない。
//   未知数 x：節点電圧（GND を除く）＋枝電流（電圧源・コイル・変圧器・オペアンプの出力など）
//   解く式：  F(x, t) + B x' = 0    F は抵抗・電源・非線形素子、B はコンデンサ・コイルなど時間微分にかかる係数
//   直流動作点：B を無視してニュートン法（収束しないときは gmin・電源を段階的に変える）
//   過渡解析  ：台形則。スイッチ・波形の角・ダイオードの切り替わりの直後だけ後退オイラー法（数値振動を防ぐ）
//               正帰還で一瞬に切り替わる所は、仮の微小容量で跳び先を求める（jump）
//               1歩ごとに打ち切り誤差を見積もり、大きければ刻みを細かくする（step。限度は h/64）
//   交流解析  ：動作点で線形化した G に対して (G + jωB) x = b を解く
export const VT = 0.025852;   // 熱電圧 kT/q（300 K）
const GMIN = 1e-12;

// ---------------------------------------------------------------- 連立1次方程式（部分ピボット付き LU）
export function solveReal(A, b, n) {
  for (let k = 0; k < n; k++) {
    let p = k, m = Math.abs(A[k * n + k]);
    for (let i = k + 1; i < n; i++) { const v = Math.abs(A[i * n + k]); if (v > m) { m = v; p = i; } }
    if (!(m > 1e-18)) return false;
    if (p !== k) { for (let j = k; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = b[k]; b[k] = b[p]; b[p] = t; }
    const d = A[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = A[i * n + k] / d;
      if (f === 0) continue;
      for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j];
      b[i] -= f * b[k];
    }
  }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * b[j]; b[i] = s / A[i * n + i]; }
  return true;
}
export function solveComplex(Ar, Ai, br, bi, n) {
  for (let k = 0; k < n; k++) {
    let p = k, m = Ar[k * n + k] ** 2 + Ai[k * n + k] ** 2;
    for (let i = k + 1; i < n; i++) { const v = Ar[i * n + k] ** 2 + Ai[i * n + k] ** 2; if (v > m) { m = v; p = i; } }
    if (!(m > 1e-40)) return false;
    if (p !== k) {
      for (let j = k; j < n; j++) { let t = Ar[k * n + j]; Ar[k * n + j] = Ar[p * n + j]; Ar[p * n + j] = t; t = Ai[k * n + j]; Ai[k * n + j] = Ai[p * n + j]; Ai[p * n + j] = t; }
      let t = br[k]; br[k] = br[p]; br[p] = t; t = bi[k]; bi[k] = bi[p]; bi[p] = t;
    }
    const dr = Ar[k * n + k], di = Ai[k * n + k], dm = dr * dr + di * di;
    for (let i = k + 1; i < n; i++) {
      const xr = Ar[i * n + k], xi = Ai[i * n + k];
      if (xr === 0 && xi === 0) continue;
      const fr = (xr * dr + xi * di) / dm, fi = (xi * dr - xr * di) / dm;
      for (let j = k + 1; j < n; j++) {
        const ar = Ar[k * n + j], ai = Ai[k * n + j];
        Ar[i * n + j] -= fr * ar - fi * ai; Ai[i * n + j] -= fr * ai + fi * ar;
      }
      const r = br[k], c = bi[k]; br[i] -= fr * r - fi * c; bi[i] -= fr * c + fi * r;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let r = br[i], c = bi[i];
    for (let j = i + 1; j < n; j++) { r -= Ar[i * n + j] * br[j] - Ai[i * n + j] * bi[j]; c -= Ar[i * n + j] * bi[j] + Ai[i * n + j] * br[j]; }
    const dr = Ar[i * n + i], di = Ai[i * n + i], dm = dr * dr + di * di;
    br[i] = (r * dr + c * di) / dm; bi[i] = (c * dr - r * di) / dm;
  }
  return true;
}

// ---------------------------------------------------------------- 電源の波形
export function waveAt(p, t) {
  const A = p.a ?? 0, off = p.off ?? 0, f = p.f ?? 0;
  switch (p.w || 'dc') {
    case 'dc': return p.v ?? 0;
    case 'sin': return off + A * Math.sin(2 * Math.PI * f * t + (p.ph ?? 0) * Math.PI / 180);
    case 'sq': { const u = frac(f * t + 1e-9); return off + (u < (p.d ?? 50) / 100 ? A : -A); }
    case 'tri': { const u = frac(f * t + 0.25); return off + A * (u < 0.5 ? 4 * u - 1 : 3 - 4 * u); }
    case 'saw': { const u = frac(f * t + 0.5); return off + A * (2 * u - 1); }
    case 'step': return t >= (p.t0 ?? 0) ? (p.v ?? 0) : 0;
  }
  return 0;
}
const frac = (x) => x - Math.floor(x);
// t0 < 角 <= t1 に波形の跳び・折れ曲がり（三角波の山と谷）があるか
function hasEdge(p, t0, t1) {
  const f = p.f ?? 0;
  if (p.w === 'sq') { const d = (p.d ?? 50) / 100, g = (s) => Math.floor(f * t1 + 1e-9 - s) !== Math.floor(f * t0 + 1e-9 - s); return g(0) || g(d); }
  if (p.w === 'saw') return Math.floor(f * t1 + 0.5) !== Math.floor(f * t0 + 0.5);
  if (p.w === 'tri') return Math.floor(2 * f * t1 + 0.5) !== Math.floor(2 * f * t0 + 0.5);
  if (p.w === 'step') return t0 < (p.t0 ?? 0) && t1 >= (p.t0 ?? 0);
  return false;
}
// 直流動作点・交流解析の動作点に使う値（交流成分は 0）
const ampOf = (p) => (p.w === 'dc' || !p.w || p.w === 'step' ? Math.abs(p.v ?? 0) : Math.abs(p.a ?? 0) + Math.abs(p.off ?? 0));
const dcOf = (p) => (p.w === 'dc' || !p.w ? p.v ?? 0 : p.w === 'step' ? p.v ?? 0 : p.off ?? 0);

// ---------------------------------------------------------------- 指数関数（大きくなりすぎないよう 1 次で延長）
const EMAX = 80;
const lexp = (u) => (u > EMAX ? Math.exp(EMAX) * (1 + u - EMAX) : Math.exp(u));
const dlexp = (u) => Math.exp(Math.min(u, EMAX));
// pn 接合の電圧の更新を制限する（SPICE の pnjlim と同じ考え方）
function pnjlim(vnew, vold, vt, vcrit) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) { const a = 1 + (vnew - vold) / vt; return a > 0 ? vold + vt * Math.log(a) : vcrit; }
    return vt * Math.log(Math.max(vnew / vt, 1e-30));
  }
  return vnew;
}
export const isFromVf = (vf, n, i = 0.01) => i / (Math.exp(Math.min(vf / (n * VT), 300)) - 1);

// ---------------------------------------------------------------- 素子
//   n: 端子の節点番号（-1 は GND）、b: 枝電流の番号
//   stamp(s, el, x)：線形化した係数を s.G（行列）と s.r（右辺）に足す。dyn(s, el)：B に足す（値が変わらない限り1回）
const two = (el, x) => volt(x, el.n[0]) - volt(x, el.n[1]);
const volt = (x, n) => (n < 0 ? 0 : x[n]);

function diodeStamp(s, el, x, a, k, st, par) {
  const { is, n, bv } = par, vt = n * VT;
  let v = volt(x, a) - volt(x, k);
  const vcrit = vt * Math.log(vt / (Math.SQRT2 * is));
  v = pnjlim(v, st.v, vt, vcrit);
  if (bv) { const r = pnjlim(-v - bv, -st.v - bv, VT, VT * Math.log(VT / (Math.SQRT2 * 1e-12))); if (v < 0) v = -r - bv; }
  if (Math.abs(v - (volt(x, a) - volt(x, k))) > 1e-6) s.limited = true;
  st.v = v;
  let i = is * (lexp(v / vt) - 1), g = is / vt * dlexp(v / vt);
  if (bv) { const u = (-v - bv) / VT; i -= 1e-12 * lexp(u); g += 1e-12 / VT * dlexp(u); }
  g += GMIN; i += GMIN * v;
  s.g(a, k, g); s.i(a, k, i - g * v);
  return { i, g };
}
export const KINDS = {
  R: { stamp(s, el) { s.g(el.n[0], el.n[1], 1 / Math.max(el.p.r, 1e-6)); }, cur: (el, x) => { const i = two(el, x) / Math.max(el.p.r, 1e-6); return [i, -i]; } },
  C: { dyn(s, el) { s.c(el.n[0], el.n[1], el.p.c); }, init: (s, el) => s.q0(el.n, el.p.c * (el.p.v0 || 0)), stamp() {}, dynCur: true },
  L: { br: 1, dyn(s, el) { s.B(el.b[0], el.b[0], -el.p.l); }, init: (s, el) => { s.Q[el.b[0]] -= el.p.l * (el.p.i0 || 0); },
    stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); if (s.rl) s.J(el.b[0], el.b[0], -s.rl); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]]] },
  V: { br: 1, src: true, stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); s.r[el.b[0]] += s.srcVal(el); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]]] },
  I: { src: true, stamp(s, el) { const i = s.srcVal(el); s.i(el.n[0], el.n[1], i); el.iv = i; }, cur: (el) => [el.iv || 0, -(el.iv || 0)] },
  AM: { br: 1, stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]]] },
  VM: { stamp(s, el) { s.g(el.n[0], el.n[1], 1e-12); }, cur: () => [0, 0] },
  SW: { stamp(s, el) { s.g(el.n[0], el.n[1], el.p.on ? 1e3 : 1e-12); }, cur: (el, x) => { const i = two(el, x) * (el.p.on ? 1e3 : 1e-12); return [i, -i]; } },
  POT: { stamp(s, el) { const [a, b] = potR(el.p); s.g(el.n[0], el.n[2], 1 / a); s.g(el.n[2], el.n[1], 1 / b); },
    cur: (el, x) => { const [a, b] = potR(el.p), v = el.n.map(k => volt(x, k)), i = (v[0] - v[2]) / a, j = (v[2] - v[1]) / b; return [i, -j, j - i]; } },
  D: { nl: true, stamp(s, el, x) { const r = diodeStamp(s, el, x, el.n[0], el.n[1], el.st, el.m); el.st.i = r.i; },
    make: (el) => { const n = el.p.n || 1; el.m = { n, is: isFromVf(el.p.vf ?? 0.7, n), bv: el.p.vz ? el.p.vz - VT * Math.log(5e-3 / 1e-12) : 0 }; el.st = { v: 0, i: 0 }; }   /* 5 mA のときに vz になるように */,
    on: (el) => (el.st.v > 0.8 * (el.p.vf ?? 0.7) ? 1 : el.p.vz && el.st.v < -0.95 * el.p.vz ? -1 : 0), cur: (el) => [el.st.i, -el.st.i] },
  // バイポーラトランジスタ（Ebers-Moll の輸送形。アーリー効果つき）。端子：B, C, E
  Q: { nl: true, make: (el) => { el.st = { be: 0, bc: 0, i: [0, 0, 0] }; },
    stamp(s, el, x) {
      const pol = el.p.pnp ? -1 : 1, [b, c, e] = el.n, is = 1e-14, bf = el.p.beta || 100, br = 1, va = el.p.va || 0;
      const vcrit = VT * Math.log(VT / (Math.SQRT2 * is));
      const rbe = pol * (volt(x, b) - volt(x, e)), rbc = pol * (volt(x, b) - volt(x, c));
      const vbe = pnjlim(rbe, el.st.be, VT, vcrit), vbc = pnjlim(rbc, el.st.bc, VT, vcrit);
      if (Math.abs(vbe - rbe) > 1e-6 || Math.abs(vbc - rbc) > 1e-6) s.limited = true;
      el.st.be = vbe; el.st.bc = vbc;
      const ef = lexp(vbe / VT) - 1, er = lexp(vbc / VT) - 1, gf = is / VT * dlexp(vbe / VT), gr = is / VT * dlexp(vbc / VT);
      const k = va ? 1 - vbc / va : 1, it = is * (ef - er) * k;
      const ic = it - is / br * er - GMIN * vbc, ib = is / bf * ef + is / br * er + GMIN * (vbe + vbc);
      // 偏微分（vbe, vbc）
      const cbe = gf * k, cbc = -gr * k - (va ? is * (ef - er) / va : 0) - gr / br - GMIN;
      const bbe = gf / bf + GMIN, bbc = gr / br + GMIN;
      // 電流 ic は C へ流れこむ、ib は B へ。x での線形化（極性 pol は係数の符号が打ち消し合う）
      s.j(c, b, cbe + cbc); s.j(c, e, -cbe); s.j(c, c, -cbc);
      s.j(b, b, bbe + bbc); s.j(b, e, -bbe); s.j(b, c, -bbc);
      s.j(e, b, -(cbe + cbc + bbe + bbc)); s.j(e, e, cbe + bbe); s.j(e, c, cbc + bbc);
      const ric = pol * (ic - cbe * vbe - cbc * vbc), rib = pol * (ib - bbe * vbe - bbc * vbc);
      s.ri(c, -ric); s.ri(b, -rib); s.ri(e, ric + rib);
      el.st.i = [pol * ib, pol * ic, -pol * (ib + ic)];
      el.st.gm = cbe; el.st.rpi = 1 / bbe; el.st.ro = cbc ? 1 / Math.abs(cbc) : Infinity;
    },
    on: (el) => (el.st.be > 0.5 ? 1 : 0) + (el.st.bc > 0.4 ? 2 : 0), cur: (el) => el.st.i },
  // MOSFET（2乗則・チャネル長変調つき）。端子：G, D, S
  M: { nl: true, make: (el) => { el.st = { gs: 0, gd: 0, i: 0 }; },
    stamp(s, el, x) {
      const pol = el.p.pmos ? -1 : 1, [g, d0, s0] = el.n, K = el.p.k || 2e-3, vth = Math.abs(el.p.vth ?? 1), lam = el.p.lam || 0;
      let d = d0, so = s0;
      if (pol * (volt(x, d) - volt(x, so)) < 0) { d = s0; so = d0; }
      const rg = pol * (volt(x, g) - volt(x, so)), vds = pol * (volt(x, d) - volt(x, so));
      let vgs = rg; const old = el.st.gs;
      if (Math.abs(vgs - old) > 2) { vgs = old + 2 * Math.sign(vgs - old); s.limited = true; }
      el.st.gs = vgs;
      const vov = vgs - vth; let id = 0, gm = 0, gds = 0;
      if (vov > 0) {
        const c = 1 + lam * vds;
        if (vds < vov) { const b = vov * vds - vds * vds / 2; id = K * b * c; gm = K * vds * c; gds = K * (vov - vds) * c + K * b * lam; }
        else { id = K / 2 * vov * vov * c; gm = K * vov * c; gds = K / 2 * vov * vov * lam; }
      }
      id += GMIN * vds; gds += GMIN;
      s.j(d, g, gm); s.j(d, d, gds); s.j(d, so, -gm - gds);
      s.j(so, g, -gm); s.j(so, d, -gds); s.j(so, so, gm + gds);
      const r = pol * (id - gm * vgs - gds * vds);
      s.ri(d, -r); s.ri(so, r);
      const i = pol * id * (d === d0 ? 1 : -1);
      el.st.i = [0, i, -i]; el.st.gm = gm; el.st.vds = vds; el.st.region = vov <= 0 ? '遮断' : vds < vov ? '線形' : '飽和';
    }, cur: (el) => el.st.i },
  // オペアンプ（利得帯域幅積 GBW・出力の飽和つき）。端子：＋, −, 出力
  OA: { br: 1, nl: true, make: (el) => { el.st = { reg: 0 }; },
    dyn(s, el) { if (el.st.reg === 0) s.B(el.b[0], el.n[2], 1 / (2 * Math.PI * (el.p.gbw || 1e6))); },
    stamp(s, el, x) {
      const [p, m, o] = el.n, b = el.b[0], A = 1e5, hi = el.p.vp ?? 12, lo = el.p.vn ?? -12;
      s.j(o, b, 1);                       // 出力の枝電流
      const w = 2 * Math.PI * (el.p.gbw || 1e6);
      // 飽和していないときの出力の見込み：y = A/(1+A/(w h)…) vd。B の項は s.hist(b) に入っている
      const vd = volt(x, p) - volt(x, m);
      const a = 1 / A + (s.h ? s.kB / w : 0), y = (vd + (s.h ? el.hist || 0 : 0)) / a;
      let reg = y > hi ? 1 : y < lo ? -1 : 0;
      if (reg * el.st.reg < 0 && s.it < 10) reg = 0;   // ＋飽和から−飽和へ直接は移らない（負帰還での行き来を防ぐ）
      if (reg !== el.st.reg) { el.st.reg = reg; s.limited = true; s.needB = true; }
      if (reg === 0) { s.J(b, o, 1 / A); s.J(b, p, -1); s.J(b, m, 1); }
      else { s.J(b, o, 1); s.r[b] += reg > 0 ? hi : lo; }
    }, on: (el) => el.st.reg, cur: (el, x) => [0, 0, x[el.b[0]]] },
  // 変圧器：L1・巻数比 n = N1/N2・結合係数 k。端子：1a, 1b, 2a, 2b
  T: { br: 2, dyn(s, el) { const l1 = el.p.l, l2 = l1 / (el.p.n * el.p.n), M = (el.p.kc ?? 0.999) * Math.sqrt(l1 * l2), [a, b] = el.b; s.B(a, a, -l1); s.B(a, b, -M); s.B(b, a, -M); s.B(b, b, -l2); },
    stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); s.branch(el.n[2], el.n[3], el.b[1]); if (s.rl) for (const k of el.b) s.J(k, k, -s.rl); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]], x[el.b[1]], -x[el.b[1]]] },
  // 電圧制御電圧源・電圧制御電流源。端子：制御＋, 制御−, 出力＋, 出力−
  E: { br: 1, stamp(s, el) { const [a, b, c, d] = el.n, k = el.b[0]; s.branch(c, d, k); s.J(k, a, -el.p.g); s.J(k, b, el.p.g); }, cur: (el, x) => [0, 0, x[el.b[0]], -x[el.b[0]]] },
  G: { stamp(s, el) { const [a, b, c, d] = el.n, g = el.p.g; s.j(c, a, g); s.j(c, b, -g); s.j(d, a, -g); s.j(d, b, g); }, cur: (el, x) => { const i = el.p.g * (volt(x, el.n[0]) - volt(x, el.n[1])); return [0, 0, i, -i]; } },
};
function potR(p) { const k = Math.min(0.999, Math.max(0.001, p.k ?? 0.5)); return [p.r * k, p.r * (1 - k)]; }

export class SimError extends Error {}
const RL = 1e-6;            // 直流でコイルと電圧源（またはコイルどうし）が輪になるときだけ使う、コイルの仮の抵抗 [Ω]
const TOL = 1e-4;           // 過渡解析の1歩あたりの打ち切り誤差の目安（電荷・磁束の最大値に対する比）
const DIVMAX = 64;          // 1歩をいくつまで細かくするか

export class Circuit {
  // els: [{ id, k: KINDS のキー, n: [節点…（-1 が GND）], p: {…} }]、nn: 節点の数（GND を除く）
  constructor(els, nn) {
    this.nn = nn; let N = nn;
    this.els = els.map(e => { const el = { ...e, K: KINDS[e.k], b: [] }; for (let i = 0; i < (el.K.br || 0); i++) el.b.push(N++); if (el.K.make) el.K.make(el); return el; });
    this.byId = new Map(this.els.map(e => [e.id, e]));
    this.N = N; this.M = new Float64Array(N * N); this.Bm = new Float64Array(N * N);
    this.r = new Float64Array(N); this.Q = new Float64Array(N); this.z = new Float64Array(N);
    this.x = new Float64Array(N); this.t = 0; this.nonlinear = this.els.some(e => e.K.nl);
    this.srcScale = 1; this.acMode = false; this.be = 2; this.over = null; this.rl = 0;
    this.iSrc = this.els.filter(e => e.k === 'I'); this.resetStats();
  }
  // 計算の記録：steps 採用した歩数、rough 刻みの限度でも誤差が目安を超えた歩数（tr はその時間の合計、tt は全体の時間）、hmin いちばん細かい刻み、it 直前のニュートン法の反復回数
  resetStats() { this.stats = { steps: 0, rough: 0, tr: 0, tt: 0, hmin: Infinity, it: 0 }; this.hi = 0; this.zn = 0; this.peak = new Float64Array(this.N); }
  // 刻みが粗くて波形を信用できないとき true（切り替わりの瞬間だけの粗さは数えない）
  get coarse() { const s = this.stats; return s.rough > 20 && s.tr > 0.05 * s.tt; }
  // ---- 係数を足す関数（素子から呼ぶ）
  J(i, j, v) { if (i >= 0 && j >= 0) this.M[i * this.N + j] += v; }
  j(i, j, v) { this.J(i, j, v); }
  g(a, b, v) { this.J(a, a, v); this.J(b, b, v); this.J(a, b, -v); this.J(b, a, -v); }
  i(a, b, v) { if (a >= 0) this.r[a] -= v; if (b >= 0) this.r[b] += v; }   // a から b へ v の電流が素子の中を流れる
  ri(a, v) { if (a >= 0) this.r[a] += v; }
  branch(a, b, k) { this.J(a, k, 1); this.J(b, k, -1); this.J(k, a, 1); this.J(k, b, -1); }
  B(i, j, v) { if (i >= 0 && j >= 0) this.Bm[i * this.N + j] += v; }
  c(a, b, v) { this.B(a, a, v); this.B(b, b, v); this.B(a, b, -v); this.B(b, a, -v); }
  q0(n, q) { if (n[0] >= 0) this.Q[n[0]] += q; if (n[1] >= 0) this.Q[n[1]] -= q; }
  srcVal(el) {
    if (this.over && this.over.id === el.id) return this.over.v * this.srcScale;
    return (this.mode === 'dc' && !this.at0 ? dcOf(el.p) : waveAt(el.p, this.tn)) * this.srcScale;
  }
  buildB() { this.Bm.fill(0); for (const el of this.els) if (el.K.dyn) el.K.dyn(this, el); this.needB = false; }
  mulB(x, out) { const N = this.N; for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < N; j++) { const b = this.Bm[i * N + j]; if (b) s += b * x[j]; } out[i] = s; } return out; }

  // ニュートン法。h=0 なら直流。成功したら x を返す
  //   pt：{ g, y } 節点を電圧 y へ引きとめるコンダクタンス（jump の仮の容量）
  newton(x0, h, kB, hist, gmin, maxIt = 120, pt = null) {
    const N = this.N, x = Float64Array.from(x0);
    this.h = h; this.kB = kB;
    for (let it = 0; it < maxIt; it++) {
      this.it = it; this.limited = false; this.needB = false;
      this.M.fill(0); this.r.fill(0);
      for (const el of this.els) if (el.K === KINDS.OA) el.hist = hist ? hist.full[el.b[0]] ?? 0 : 0;
      for (const el of this.els) el.K.stamp(this, el, x);
      if (this.needB) this.buildB();
      for (let i = 0; i < this.nn; i++) this.M[i * N + i] += gmin;
      if (pt) for (let i = 0; i < this.nn; i++) { this.M[i * N + i] += pt.g; this.r[i] += pt.g * pt.y[i]; }
      if (h) {
        for (let k = 0; k < N * N; k++) if (this.Bm[k]) this.M[k] += kB * this.Bm[k];
        for (let i = 0; i < N; i++) this.r[i] += hist.v[i] * (hist.row(i) ? 1 : 0);
      }
      const b = Float64Array.from(this.r);
      if (!solveReal(this.M, b, N)) return null;
      let ok = !this.limited;
      for (let i = 0; i < N; i++) {
        if (!Number.isFinite(b[i])) return null;
        const tol = i < this.nn ? 1e-6 + 1e-5 * Math.abs(b[i]) : 1e-9 + 1e-5 * Math.abs(b[i]);
        if (Math.abs(b[i] - x[i]) > tol) ok = false;
      }
      x.set(b);
      if (!this.nonlinear || (ok && it > 0)) { this.stats.it = it + 1; for (const el of this.els) if (el.K.nl && el.K !== KINDS.OA) { /* 電流を最終の電圧に合わせる */ this.M.fill(0); this.r.fill(0); el.K.stamp(this, el, x); } return x; }
    }
    return null;
  }
  // 直流動作点
  op(start = null) {
    this.mode = 'dc'; this.tn = 0; this.needB = false;
    const zero = start || new Float64Array(this.N);
    this.buildB();
    const tryAll = () => {
      let x = this.newton(zero, 0, 0, null, GMIN);
      if (x) return x;
      // gmin を下げていく
      x = new Float64Array(this.N); let good = true; this.resetNL();
      for (let g = 1e-2; g >= 1e-13; g /= 10) { const y = this.newton(x, 0, 0, null, Math.max(g, GMIN), 200); if (!y) { good = false; break; } x = y; }
      if (good) return x;
      // 電源を 0 から上げていく
      x = new Float64Array(this.N); this.resetNL();
      for (let s = 0.02; s <= 1.0001; s += 0.02) { this.srcScale = Math.min(1, s); const y = this.newton(x, 0, 0, null, GMIN, 200); if (!y) { this.srcScale = 1; return null; } x = y; }
      this.srcScale = 1; return x;
    };
    this.rl = 0; let x = tryAll();
    if (!x) {   // コイルと電圧源の輪・コイルだけの輪：電流が決まらない。ごく小さい抵抗を入れて解き、そこに電圧がかからなければ採用する
      this.rl = RL; this.resetNL(); x = tryAll(); this.rl = 0;
      if (x && this.els.some(el => (el.k === 'L' || el.k === 'T') && el.b.some(k => Math.abs(x[k]) * RL > 1e-3))) throw new SimError('コイル（変圧器）に直流の電圧がかかり続けるので、直流動作点がありません（電流が限りなく増えます）。直列に抵抗を入れてください。');
    }
    if (!x) throw new SimError('直流動作点を求められません。電圧源どうしの直結、ダイオードやトランジスタへの電圧源の直結（電流が限りなく増えます）、電流源の行き先がない所がないか確かめてください。');
    this.checkLeak(x); this.x = x; return x;
  }
  // 電流源の電流が流れる道がないと、計算用の漏れ（GMIN）だけに流れて、ありえない高電圧になる。その値は見せない
  checkLeak(x) {
    if (!this.iSrc.length) return;
    let v = 0; for (let i = 0; i < this.nn; i++) v = Math.max(v, Math.abs(x[i]));
    const I = Math.max(...this.iSrc.map(e => (this.over && this.over.id === e.id ? Math.abs(this.over.v) : ampOf(e.p))));
    if (v > 1e4 && v * GMIN > 1e-2 * I && I > 0) throw new SimError(`電流源（${this.iSrc.map(e => e.id).join('、')}）の電流が流れる道がありません。電流源の両端を、抵抗などでつないでください。`);
  }
  resetNL() { for (const el of this.els) if (el.K.make) el.K.make(el); }

  // 過渡解析を始める。fromOP：直流動作点（電源は t = 0 の値）から／そうでなければ素子の初期値（既定は 0）から
  start(fromOP = false) {
    this.t = 0; this.resetNL(); this.be = 2; this.z.fill(0); this.Q.fill(0); this.resetStats();
    for (const el of this.els) el.ic = 0;
    if (fromOP) { this.at0 = true; try { this.op(); } finally { this.at0 = false; } this.mode = 'tran'; this.mulB(this.x, this.Q); this.updateCur(0); return this; }
    for (const el of this.els) if (el.K.init) el.K.init(this, el);
    this.x.fill(0); this.mode = 'tran'; this.tn = 0; this.buildB();
    // ごく短い後退オイラー1回で、初期値に合う節点電圧を求める
    let h0 = 1e-12, x = null; for (; h0 < 2e-8 && !x; h0 *= 100) x = this.advance(h0, true, 0);
    if (!x) { this.resetNL(); h0 = 1e-10; x = this.advance(h0, true, 0, true); h0 *= 100; }   // 正帰還のある回路：0 V から追いかける
    if (!x) throw new SimError('初期状態を求められません。電圧源どうしの直結や、電圧源とコンデンサだけの閉路がないか確かめてください。');
    h0 /= 100; this.x = x; this.mulB(x, this.Q);
    // つじつまの合った電荷からもう1回進めて、t = 0 の直後に流れている電流（コンデンサの電流も）を求める
    const y = this.advance(h0, true, 0); if (y) this.commit(y, h0, true, 0);
    this.checkLeak(this.x); this.t = 0; this.z.fill(0); this.be = 2; this.updateCur(0);
    return this;
  }
  // 時刻 tn の解を求める（状態は変えない）
  advance(h, be, tn, jump = false) {
    const N = this.N, kB = be ? 1 / h : 2 / h;
    this.tn = tn;
    const full = new Float64Array(N);
    for (let i = 0; i < N; i++) full[i] = kB * this.Q[i] + (be ? 0 : this.z[i]);
    const oaSat = new Map(); for (const el of this.els) if (el.K === KINDS.OA) oaSat.set(el.b[0], el);
    this.buildB();
    const hist = { v: full, full, row: (i) => { const o = oaSat.get(i); return !o || o.st.reg === 0; } };
    return jump ? this.jump(h, kB, hist) : this.newton(this.x, h, kB, hist, GMIN);
  }
  // 正帰還で一瞬に切り替わる所（非安定マルチバイブレータなど）：刻みをいくら細かくしても、すぐ近くには解がない。
  //   実物の節点にある浮遊容量の代わりに、仮の微小容量を各節点と GND の間に付け、今の電圧から次の安定な状態まで追いかける。
  //   刻み h のコンデンサ・コイルの状態は固定したまま。仮の容量は最後に外して解き直すので、答えには残らない
  jump(h, kB, hist) {
    const keep = () => this.els.map(e => (e.st ? { ...e.st } : null)), back = (S) => this.els.forEach((e, i) => { if (S[i]) e.st = { ...S[i] }; });
    let y = Float64Array.from(this.x), g = 1e-2, S = keep();
    for (let k = 0; k < 600; k++) {
      const x = this.newton(y, h, kB, hist, GMIN, 60, { g, y });
      if (!x) { back(S); g *= 8; if (g > 1e6) return null; continue; }
      let m = 0; for (let i = 0; i < this.nn; i++) m = Math.max(m, Math.abs(x[i] - y[i]));
      y = x; S = keep();
      if (m < 1e-3 && g < 1e-6) { const z = this.newton(y, h, kB, hist, GMIN); if (z) return z; back(S); }
      g = Math.max(1e-13, m > 0.3 ? g * 1.5 : g / 3);
    }
    return null;
  }
  commit(x, h, be, tn) {
    const N = this.N;
    this.buildB();
    const q = this.mulB(x, new Float64Array(N)), kB = be ? 1 / h : 2 / h;
    const x0 = this.x;
    for (const el of this.els) if (el.K.dynCur) { const v1 = two(el, x), v0 = two(el, x0); el.ic = kB * el.p.c * (v1 - v0) - (be ? 0 : el.ic || 0); }
    for (let i = 0; i < N; i++) this.z[i] = kB * (q[i] - this.Q[i]) - (be ? 0 : this.z[i]);
    // オペアンプが飽和しているあいだは、出力の値を履歴にする
    for (const el of this.els) if (el.K === KINDS.OA) { const w = 1 / (2 * Math.PI * (el.p.gbw || 1e6)); if (el.st.reg) { q[el.b[0]] = w * volt(x, el.n[2]); this.z[el.b[0]] = 0; } }
    this.Q = q; this.x = x; this.t = tn;
  }
  updateCur() { for (const el of this.els) if (!el.K.dynCur) el.I = el.K.cur(el, this.x); else el.I = [el.ic || 0, -(el.ic || 0)]; }
  // この1歩の打ち切り誤差 ÷ 目安（1 より大きければ粗い）。dQ/dt の変化のしかたから見積もる
  errRatio(x, h, be) {
    const N = this.N, q = this.mulB(x, new Float64Array(N)), kB = be ? 1 / h : 2 / h; let r = 0;
    const skip = new Set(); for (const el of this.els) if (el.K === KINDS.OA && el.st.reg) skip.add(el.b[0]);
    for (let i = 0; i < N; i++) {
      this.peak[i] = Math.max(this.peak[i], Math.abs(q[i]), Math.abs(this.Q[i]), 1e-3 * Math.abs(this.Bm[i * N + i]));
      if (!this.peak[i] || skip.has(i)) continue;
      const z = kB * (q[i] - this.Q[i]) - (be ? 0 : this.z[i]), d1 = (z - this.z[i]) / h;
      const e = be ? h * h / 2 * Math.abs(d1) / 10 : h ** 3 / 6 * Math.abs(d1 - (this.z[i] - this.zp[i]) / this.hp) / (h + this.hp);   // 後退オイラーは跳びの直後の2歩だけなので、目安を10倍ゆるめる
      r = Math.max(r, e / (TOL * this.peak[i]));
    }
    return r;
  }
  // h だけ進める。中では、波形の角をまたぐ所・誤差が大きい所・収束しない所で自動的に刻みを細かくする
  step(h) {
    const t1 = this.t + h, hmin = h / DIVMAX, eps = h * 1e-9;
    const edgeIn = (a, b) => this.els.some(el => el.K.src && hasEdge(el.p, a, b));
    let hi = Math.min(this.hi || hmin, h), fails = 0;
    while (t1 - this.t > eps) {
      let d = t1 - this.t <= hi * 1.001 ? t1 - this.t : hi, cross = false;
      if (edgeIn(this.t, this.t + d)) {   // 角：その直前まで進め、ごく短い1歩でまたぐ
        let a = this.t, b = this.t + d; for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (edgeIn(a, m)) b = m; else a = m; }
        if (a - this.t > h * 1e-4) d = a - this.t; else { d = b - this.t; cross = true; }
      }
      const tn = t1 - this.t - d <= eps ? t1 : this.t + d, be = cross || this.be > 0;
      const save = this.els.map(e => (e.st ? { ...e.st } : null)), undo = () => this.els.forEach((e, i) => { if (save[i]) e.st = save[i]; });
      const before = this.els.map(e => (e.K.on ? e.K.on(e) : 0));
      let x = this.advance(d, be, tn), jumped = false;
      if (!x && fails >= 8) { undo(); x = this.advance(d, true, tn, true); jumped = !!x; }
      if (!x) {
        undo(); if (++fails > 12) throw new SimError(`t = ${this.t.toExponential(3)} s で計算が収束しません。部品の値や接続を見直してください。`);
        hi = d / 4; continue;
      }
      // 前の歩の dQ/dt があるときだけ誤差を見積もれる（後退オイラーは1つ、台形則は2つ）
      let r = 0;
      if (!cross && !jumped && this.zn >= (be ? 1 : 2)) {
        r = this.errRatio(x, d, be);
        if (r > 1) { if (d > hmin * 1.01) { undo(); hi = Math.max(hmin, d * Math.max(0.15, 0.85 * r ** (be ? -1 / 2 : -1 / 3))); continue; } this.stats.rough++; this.stats.tr += d; }
      }
      const z0 = Float64Array.from(this.z);
      this.commit(x, d, be || jumped, tn); this.zp = z0; this.hp = d; fails = 0;
      this.stats.steps++; this.stats.tt += d; if (!cross) this.stats.hmin = Math.min(this.stats.hmin, d);
      const flip = this.els.some((e, i) => e.K.on && e.K.on(e) !== before[i]);
      if (cross || flip || jumped) { this.be = 2; this.zn = 0; hi = Math.min(Math.max(hi, hmin), hmin); }
      else { this.be = Math.max(0, this.be - 1); this.zn++; if (d >= hi * 0.999 || r > 0.5) hi = Math.min(h, Math.max(hmin, d * (r > 1e-3 ? Math.min(2, Math.max(0.5, 0.85 * r ** (be ? -1 / 2 : -1 / 3))) : 2))); }
    }
    this.hi = hi; this.checkLeak(this.x); this.updateCur();
  }
  touch() { this.be = 2; this.resetStats(); }   // 値を変えた・スイッチを動かした
  // ---- 読み取り
  v(n) { return n < 0 ? 0 : this.x[n]; }
  el(id) { return this.byId.get(id); }
  elV(el) { const a = el.n; return el.k === 'Q' ? this.v(a[1]) - this.v(a[2]) : el.k === 'M' ? this.v(a[1]) - this.v(a[2]) : el.k === 'OA' ? this.v(a[2]) : el.k === 'E' || el.k === 'G' ? this.v(a[2]) - this.v(a[3]) : this.v(a[0]) - this.v(a[1]); }
  elI(el) { const I = el.I || [0]; return el.k === 'Q' || el.k === 'M' ? I[1] : el.k === 'OA' ? -I[2] : el.k === 'E' || el.k === 'G' ? I[2] : I[0]; }
  // 素子が消費する電力（負なら供給）。オペアンプは電源端子を省いているので出力の分だけ
  elP(el) { let p = 0; (el.I || []).forEach((i, k) => { p += i * this.v(el.n[k]); }); return p; }

  // 交流解析：電源 srcId に 1（位相 0）を入れたときの、各周波数での全未知数 [{ f, re, im }]
  //   mag(r) を渡すと、その大きさが急に変わる所（共振の山・ノッチの谷・−3 dB の点）の周波数を自動で足す
  ac(srcId, freqs, mag = null) {
    this.resetNL(); this.op();
    const N = this.N, el0 = this.byId.get(srcId);
    if (!el0 || !el0.K.src) throw new SimError('交流解析の入力にする電源を選んでください。');
    this.M.fill(0); this.r.fill(0); this.h = 0; this.it = 99; this.mode = 'dc';
    for (const el of this.els) el.K.stamp(this, el, this.x);
    for (let i = 0; i < this.nn; i++) this.M[i * N + i] += GMIN;
    this.buildB();
    const G = this.Gac = Float64Array.from(this.M), br0 = new Float64Array(N);
    if (el0.k === 'V') br0[el0.b[0]] = 1; else { if (el0.n[0] >= 0) br0[el0.n[0]] -= 1; if (el0.n[1] >= 0) br0[el0.n[1]] += 1; }
    const at = (f) => {
      const w = 2 * Math.PI * f, Ar = Float64Array.from(G), Ai = new Float64Array(N * N);
      for (let k = 0; k < N * N; k++) if (this.Bm[k]) Ai[k] = w * this.Bm[k];
      const re = Float64Array.from(br0), im = new Float64Array(N);
      if (!solveComplex(Ar, Ai, re, im, N)) throw new SimError(`f = ${f} Hz で交流解析の式を解けません。`);
      return { f, re, im };
    };
    let out = freqs.map(at); if (!mag) return out;
    const dB = (r) => 20 * Math.log10(mag(r) || 1e-30); out.forEach(r => { r.dB = dB(r); });
    for (let pass = 0; pass < 24 && out.length < 1500; pass++) {
      const ext = (i) => i > 0 && i < out.length - 1 && (out[i].dB - out[i - 1].dB) * (out[i + 1].dB - out[i].dB) <= 0 && Math.max(Math.abs(out[i].dB - out[i - 1].dB), Math.abs(out[i + 1].dB - out[i].dB)) > 2e-3;
      const lv = Math.max(...out.map(r => r.dB)) - 10 * Math.log10(2), nx = [out[0]]; let add = 0;   // −3 dB をまたぐ所は 0.05 % まで
      for (let i = 1; i < out.length; i++) {
        const a = out[i - 1], b = out[i];
        if (b.f / a.f > 1 + 1e-7 && (ext(i - 1) || ext(i) || Math.abs(a.dB - b.dB) > 3 || ((a.dB < lv) !== (b.dB < lv) && b.f / a.f > 1.0005))) { const r = at(Math.sqrt(a.f * b.f)); r.dB = dB(r); nx.push(r); add++; }
        nx.push(b);
      }
      out = nx; if (!add) break;
    }
    return out;
  }
  // 直前の交流解析の動作点が不安定か（ごく小さなずれが育って、その点から離れていくか）。発振回路・シュミットトリガなどで true
  //   線形化した回路を刻み h の台形則（増える・減るの境目がずれない）で 2^14 歩進める行列の大きさが、まだ増え続けているかを見る。増える速さによらず見つかるよう、h を広く変える
  unstable() {
    const N = this.N, G = this.Gac; if (!G || !this.Bm.some(Boolean)) return false;
    for (let e = -66; e <= 12; e++) {
      const h = 10 ** (e / 6), A = new Float64Array(N * N); let P = new Float64Array(N * N), L = 0, d = 0, ok = true;
      for (let k = 0; k < N * N; k++) A[k] = G[k] + 2 * this.Bm[k] / h;
      for (let j = 0; j < N && ok; j++) { const b = new Float64Array(N); for (let i = 0; i < N; i++) b[i] = 2 * this.Bm[i * N + j] / h - G[i * N + j]; ok = solveReal(Float64Array.from(A), b, N); for (let i = 0; i < N; i++) P[i * N + j] = b[i]; }
      if (!ok) continue;
      for (let k = 0; k <= 14; k++) {
        if (k) { const R = new Float64Array(N * N); for (let i = 0; i < N; i++) for (let m = 0; m < N; m++) { const a = P[i * N + m]; if (a) for (let j = 0; j < N; j++) R[i * N + j] += a * P[m * N + j]; } P = R; }
        let n = 0; for (const v of P) n = Math.max(n, Math.abs(v)); if (!(n > 0) || !Number.isFinite(n)) { d = 0; break; }
        for (let i = 0; i < N * N; i++) P[i] /= n; const L2 = 2 * L + Math.log(n); d = L2 - L; L = L2;
      }
      if (d > Math.log(10)) return true;
    }
    return false;
  }
  // DC 掃引：素子 id の値 key（電源は 'v'）を vals の順に変えて動作点を求める
  sweep(id, vals, read, key = 'v') {
    const el = this.byId.get(id), src = el && el.K.src && key === 'v', keep = el && el.p[key];
    if (!el) throw new SimError('掃引する部品を選んでください。');
    this.resetNL(); let x = null; const out = []; this.why = '';   // why：計算できない点があったときの理由
    for (const v of vals) {
      if (src) this.over = { id, v }; else { el.p = { ...el.p, [key]: v }; if (el.K.make) el.K.make(el); }
      try { x = this.op(x); this.updateCur(); out.push(read(this)); } catch (e) { this.why = e.message; x = null; this.resetNL(); out.push(null); }
    }
    this.over = null; if (!src) { el.p = { ...el.p, [key]: keep }; if (el.K.make) el.K.make(el); }
    return out;
  }
}
// 往復の掃引：行きと帰りの値 { go, back }（どちらも X の順）。状態を覚える回路（シュミットトリガなど）では両者が違う
export function sweepBoth(c, id, X, read, key) { const n = X.length, r = c.sweep(id, [...X, ...X.slice(0, -1).reverse()], read, key); return { go: r.slice(0, n), back: r.slice(n - 1).reverse() }; }
// 行きと帰りの違い（ヒステリシス）。go・back：数の並び。違わなければ null、違えば切り替わる所 { go, back }（横軸の値。跳びがいちばん大きい所。跳びのない向きは null）
export function hysteresis(X, go, back) {
  const v = [...go, ...back].filter(Number.isFinite), pp = Math.max(...v) - Math.min(...v); if (!(pp > 1e-12)) return null;
  if (!go.some((y, i) => Math.abs(y - back[i]) > 0.02 * pp)) return null;
  const at = (Y) => { let k = 0, m = -1; for (let i = 1; i < X.length; i++) { const d = Math.abs(Y[i] - Y[i - 1]); if (d > m) { m = d; k = i; } } return m > 0.1 * pp ? (X[k] + X[k - 1]) / 2 : null; };
  return { go: at(go), back: at(back) };
}
export const logspace = (a, b, n) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
// 掃引の結果の最大を、細かく計算し直して求める。at(xs) → ys。端が最大・平らな所が続くときは null
export function sweepMax(X, Y, at) {
  const y = Y.map(v => (Number.isFinite(v) ? v : -Infinity)), k = y.indexOf(Math.max(...y)), fin = y.filter(v => v > -Infinity), n = X.length;
  if (!(k > 0 && k < n - 1) || y[k] - Math.min(...fin) < 1e-12 || !(y[k] - Math.max(y[0], y[n - 1]) > 1e-3 * (y[k] - Math.min(...fin)))) return null;
  let a = X[k - 1], b = X[k + 1], best = { x: X[k], y: y[k] };
  for (let pass = 0; pass < 3; pass++) { const xs = linspace(a, b, 41), ys = at(xs); let j = -1; ys.forEach((v, i) => { if (Number.isFinite(v) && (j < 0 || v > ys[j])) j = i; }); if (j <= 0 || j >= 40) break; best = { x: xs[j], y: ys[j] }; a = xs[j - 1]; b = xs[j + 1]; }
  return best;
}
export const linspace = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));

// 利得 [dB] の曲線から、最大・−3 dB の周波数・帯域を読み取る
//   edge：最大が範囲の端にあり、その外でまだ増えていそう（通過域が範囲に入っていないので、−3 dB は決められない）。zero：出力に交流分がない
//   kind：'pass' 山をはさんで2つ（帯域通過）、'stop' 谷をはさんで2つ（帯域阻止。f0 は谷の周波数）、'' それ以外
export function bodeSummary(f, dB) {
  let k = 0, m = 0; dB.forEach((v, i) => { if (v > dB[k]) k = i; if (v < dB[m]) m = i; });
  const top = dB[k], lv = top - 10 * Math.log10(2), cut = [];
  for (let i = 1; i < f.length; i++) if ((dB[i - 1] < lv) !== (dB[i] < lv)) cut.push(f[i - 1] * (f[i] / f[i - 1]) ** ((lv - dB[i - 1]) / (dB[i] - dB[i - 1])));
  const o = { top, f: f[k], cut, kind: '', zero: !(top > -300), edge: false };
  if (o.zero) { o.cut = []; return o; }
  if (k === 0 || k === f.length - 1) { const d = k ? -1 : 1; let j = k + d; while (j > 0 && j < f.length - 1 && Math.abs(Math.log10(f[j] / f[k])) < 0.02) j += d; o.edge = (top - dB[j]) / Math.abs(Math.log10(f[j] / f[k])) > 0.2; }   // 端の傾きが 0.2 dB/decade を超える（1次の回路なら、遮断周波数の誤差が 0.5 % を超える）
  if (o.edge) { o.cut = []; return o; }
  if (cut.length === 2) { const inn = (x) => x > cut[0] && x < cut[1]; o.kind = inn(f[k]) ? 'pass' : inn(f[m]) ? 'stop' : ''; if (o.kind) { o.f0 = o.kind === 'pass' ? f[k] : f[m]; o.bw = cut[1] - cut[0]; o.Q = o.f0 / o.bw; } }
  return o;
}

// 実数列のスペクトル（振幅）。長さは 2 のべき乗に切り、ハン窓をかける
export function spectrum(y, dt) {
  let n = 1; while (n * 2 <= y.length) n *= 2;
  const re = new Float64Array(n), im = new Float64Array(n), o = y.length - n;
  let mean = 0; for (let i = 0; i < n; i++) mean += y[o + i] / n;
  for (let i = 0; i < n; i++) re[i] = (y[o + i] - mean) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, C = Float64Array.from({ length: len / 2 }, (_, k) => Math.cos(a * k)), S = Float64Array.from({ length: len / 2 }, (_, k) => Math.sin(a * k));
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = C[k], s = S[k], u = i + k, v = u + len / 2;
      const xr = re[v] * c - im[v] * s, xi = re[v] * s + im[v] * c;
      re[v] = re[u] - xr; im[v] = im[u] - xi; re[u] += xr; im[u] += xi;
    }
  }
  const out = []; for (let k = 0; k < n / 2; k++) out.push({ f: k / (n * dt), a: (k ? 4 : 2) / n * Math.hypot(re[k], im[k]) });
  return out;
}

// ハン窓をかけた正弦波の、山の中心から d 本ずれた所の大きさ（中心で 1）
const hann = (d) => { d = Math.abs(d); return d < 1e-6 ? 1 : Math.abs(d - 1) < 1e-6 ? 0.5 : Math.abs(Math.sin(Math.PI * d) / (Math.PI * d * (1 - d * d))); };
// 過渡解析の波形（時刻 t・値 ys の列）からスペクトルを作る。計算した刻みのまま使い、間引かない（間引くと、高い周波数が偽の低い周波数に化ける）
//   戻り値：f・a（画面に出す点。大きい成分が入る所まで。a は ys と同じ順）、df 分解能、fmax 調べられる上限、n 使った点の数、
//           peaks 大きい順の山 [{ f, a, rough }]（山が周波数の目盛りの間にあるときの低下を直した値）。波形が短すぎるときは null
export function scopeSpectrum(t, ys) {
  const N = t.length, h = t[N - 1] - t[N - 2]; let m = 1; if (!(h > 0) || !ys.length) return null;
  while (m < N - 1 && Math.abs(t[N - m] - t[N - m - 1] - h) < 1e-3 * h) m++;   // 刻みがそろっている、新しい方の区間
  let n = 1; while (n * 2 <= m) n *= 2; if (n < 256) return null;
  const S = ys.map(y => spectrum(y.slice(N - n), h)), M = n / 2, df = 1 / (n * h), a = S.map(s => Float64Array.from(s, q => q.a)); let need = 0;
  const peaks = a.map((v, c) => {
    const o = Float64Array.from(v), P = []; let top = 0; v[0] = 0; for (let k = 1; k < M; k++) top = Math.max(top, o[k]);
    let y0 = 0; for (let i = N - n; i < N; i++) y0 = Math.max(y0, Math.abs(ys[c][i])); if (!(top > 1e-9 * y0)) return P;   // 直流だけ（計算の丸めしか残っていない）
    for (let k = 1; k < M - 1; k++) {
      if (o[k] >= 0.05 * top) need = Math.max(need, k);
      if (o[k] < 0.01 * top || o[k] < o[k - 1] || o[k] <= o[k + 1]) continue;
      const g = o[k + 1] >= o[k - 1] ? 1 : -1, r = o[k + g] / o[k], d = Math.min(0.5, Math.max(0, (2 * r - 1) / (r + 1))), w = hann(d);
      if (k > 1 && Math.abs(o[k - g] / o[k] - hann(1 + d) / w) < 0.1) { v[k] = o[k] / w; P.push({ f: (k + g * d) * df, a: v[k] }); } else P.push({ f: k * df, a: o[k] });   // 1つの正弦波の形をした山だけ直す
    }
    for (const p of P) p.rough = p.f < 4 * df || P.some(q => q !== p && q.a > 0.05 * p.a && Math.abs(q.f - p.f) < 4 * df);   // 周期の数が足りない山・隣の山と近い山は、値が数 % ずれる
    return P.sort((p, q) => q.a - p.a);
  });
  let show = 160; while (show < Math.min(M, need * 1.15)) show *= 2; show = Math.min(M, show);
  // 点が多いときは、数本ごとに最大を残してまとめる（細い山を消さない）
  const G = Math.ceil(show / 1280), f = [], out = a.map(() => []), mx = a.map(v => v.reduce((p, q) => Math.max(p, q), 0) || 1);
  for (let k = 0; k < show; k += G) { const e = Math.min(show, k + G); let kb = k, rb = -1; a.forEach((v, c) => { let b = 0; for (let j = k; j < e; j++) { if (v[j] > b) b = v[j]; if (v[j] / mx[c] > rb) { rb = v[j] / mx[c]; kb = j; } } out[c].push(b); }); f.push(kb * df); }
  return { f, a: out, df, fmax: 1 / (2 * h), n, peaks };
}
