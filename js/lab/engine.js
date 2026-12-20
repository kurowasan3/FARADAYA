// アナログ回路の計算（修正節点解析 MNA）。画面には触れない。
//   未知数 x：節点電圧（GND を除く）＋枝電流（電圧源・コイル・変圧器・オペアンプの出力など）
//   解く式：  F(x, t) + B x' = 0    F は抵抗・電源・非線形素子、B はコンデンサ・コイルなど時間微分にかかる係数
//   直流動作点：B を無視してニュートン法（収束しないときは gmin・電源を段階的に変える）
//   過渡解析  ：台形則。スイッチ・方形波の角・ダイオードの切り替わりの直後だけ後退オイラー法（数値振動を防ぐ）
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
// t0 < 角 <= t1 に波形の跳びがあるか
function hasEdge(p, t0, t1) {
  const f = p.f ?? 0;
  if (p.w === 'sq') { const d = (p.d ?? 50) / 100, g = (s) => Math.floor(f * t1 + 1e-9 - s) !== Math.floor(f * t0 + 1e-9 - s); return g(0) || g(d); }
  if (p.w === 'saw') return Math.floor(f * t1 + 0.5) !== Math.floor(f * t0 + 0.5);
  if (p.w === 'step') return t0 < (p.t0 ?? 0) && t1 >= (p.t0 ?? 0);
  return false;
}
// 直流動作点・交流解析の動作点に使う値（交流成分は 0）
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
    stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]]] },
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
    stamp(s, el) { s.branch(el.n[0], el.n[1], el.b[0]); s.branch(el.n[2], el.n[3], el.b[1]); }, cur: (el, x) => [x[el.b[0]], -x[el.b[0]], x[el.b[1]], -x[el.b[1]]] },
  // 電圧制御電圧源・電圧制御電流源。端子：制御＋, 制御−, 出力＋, 出力−
  E: { br: 1, stamp(s, el) { const [a, b, c, d] = el.n, k = el.b[0]; s.branch(c, d, k); s.J(k, a, -el.p.g); s.J(k, b, el.p.g); }, cur: (el, x) => [0, 0, x[el.b[0]], -x[el.b[0]]] },
  G: { stamp(s, el) { const [a, b, c, d] = el.n, g = el.p.g; s.j(c, a, g); s.j(c, b, -g); s.j(d, a, -g); s.j(d, b, g); }, cur: (el, x) => { const i = el.p.g * (volt(x, el.n[0]) - volt(x, el.n[1])); return [0, 0, i, -i]; } },
};
function potR(p) { const k = Math.min(0.999, Math.max(0.001, p.k ?? 0.5)); return [p.r * k, p.r * (1 - k)]; }

export class SimError extends Error {}

export class Circuit {
  // els: [{ id, k: KINDS のキー, n: [節点…（-1 が GND）], p: {…} }]、nn: 節点の数（GND を除く）
  constructor(els, nn) {
    this.nn = nn; let N = nn;
    this.els = els.map(e => { const el = { ...e, K: KINDS[e.k], b: [] }; for (let i = 0; i < (el.K.br || 0); i++) el.b.push(N++); if (el.K.make) el.K.make(el); return el; });
    this.byId = new Map(this.els.map(e => [e.id, e]));
    this.N = N; this.M = new Float64Array(N * N); this.Bm = new Float64Array(N * N);
    this.r = new Float64Array(N); this.Q = new Float64Array(N); this.z = new Float64Array(N);
    this.x = new Float64Array(N); this.t = 0; this.nonlinear = this.els.some(e => e.K.nl);
    this.srcScale = 1; this.acMode = false; this.be = 2; this.over = null;
  }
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
    return (this.mode === 'dc' ? dcOf(el.p) : waveAt(el.p, this.tn)) * this.srcScale;
  }
  buildB() { this.Bm.fill(0); for (const el of this.els) if (el.K.dyn) el.K.dyn(this, el); this.needB = false; }
  mulB(x, out) { const N = this.N; for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < N; j++) { const b = this.Bm[i * N + j]; if (b) s += b * x[j]; } out[i] = s; } return out; }

  // ニュートン法。h=0 なら直流。成功したら x を返す
  newton(x0, h, kB, hist, gmin, maxIt = 120) {
    const N = this.N, x = Float64Array.from(x0);
    this.h = h; this.kB = kB;
    for (let it = 0; it < maxIt; it++) {
      this.it = it; this.limited = false; this.needB = false;
      this.M.fill(0); this.r.fill(0);
      for (const el of this.els) if (el.K === KINDS.OA) el.hist = hist ? hist.full[el.b[0]] ?? 0 : 0;
      for (const el of this.els) el.K.stamp(this, el, x);
      if (this.needB) this.buildB();
      for (let i = 0; i < this.nn; i++) this.M[i * N + i] += gmin;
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
      if (!this.nonlinear || (ok && it > 0)) { for (const el of this.els) if (el.K.nl && el.K !== KINDS.OA) { /* 電流を最終の電圧に合わせる */ this.M.fill(0); this.r.fill(0); el.K.stamp(this, el, x); } return x; }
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
    const x = tryAll();
    if (!x) throw new SimError('直流動作点を求められません。電圧源どうしの直結や、電流源の行き先がない所がないか確かめてください。');
    this.x = x; return x;
  }
  resetNL() { for (const el of this.els) if (el.K.make) el.K.make(el); }

  // 過渡解析を始める。fromOP：直流動作点から／そうでなければ素子の初期値（既定は 0）から
  start(fromOP = false) {
    this.t = 0; this.resetNL(); this.be = 2; this.z.fill(0); this.Q.fill(0);
    if (fromOP) { this.op(); this.mode = 'tran'; this.mulB(this.x, this.Q); this.updateCur(0); return this; }
    for (const el of this.els) if (el.K.init) el.K.init(this, el);
    this.x.fill(0); this.mode = 'tran'; this.tn = 0; this.buildB();
    for (const el of this.els) el.ic = 0;
    // ごく短い後退オイラー1回で、初期値に合う節点電圧を求める
    const x = this.advance(1e-12, true, 0) || this.advance(1e-10, true, 0) || this.advance(1e-8, true, 0);
    if (!x) throw new SimError('初期状態を求められません。電圧源どうしの直結や、電圧源とコンデンサだけの閉路がないか確かめてください。');
    this.x = x; this.mulB(x, this.Q); this.t = 0; this.z.fill(0); this.be = 2; this.updateCur(0);
    return this;
  }
  // 時刻 tn の解を求める（状態は変えない）
  advance(h, be, tn) {
    const N = this.N, kB = be ? 1 / h : 2 / h;
    this.tn = tn;
    const full = new Float64Array(N);
    for (let i = 0; i < N; i++) full[i] = kB * this.Q[i] + (be ? 0 : this.z[i]);
    const oaSat = new Map(); for (const el of this.els) if (el.K === KINDS.OA) oaSat.set(el.b[0], el);
    this.buildB();
    const hist = { v: full, full, row: (i) => { const o = oaSat.get(i); return !o || o.st.reg === 0; } };
    return this.newton(this.x, h, kB, hist, GMIN);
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
  // h だけ進める（収束しないときは自動で細かく分ける）
  step(h, depth = 0) {
    const t1 = this.t + h;
    const edgeIn = (a, b) => this.els.some(el => el.K.src && hasEdge(el.p, a, b));
    let edge = edgeIn(this.t, t1);
    if (edge && !depth) {   // 波形の跳び：その直前まで進め、ごく短い1歩で跳びをまたいでから、残りを進める
      let a = this.t, b = t1; for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (edgeIn(a, m)) b = m; else a = m; }
      if (a - this.t > h * 1e-3) this.step(a - this.t, 1);
      this.step(b - this.t, 1); this.be = 2;
      if (t1 - this.t > h * 1e-3) { this.step((t1 - this.t) / 8, 1); this.step(t1 - this.t, 1); }
      this.updateCur(); return;
    }
    const be = edge || this.be > 0;
    const save = this.els.map(e => (e.st ? { ...e.st } : null));
    const before = this.els.map(e => (e.K.on ? e.K.on(e) : 0));
    const x = this.advance(h, be, t1);
    if (!x) {
      this.els.forEach((e, i) => { if (save[i]) e.st = save[i]; });
      if (depth > 7) throw new SimError(`t = ${this.t.toExponential(3)} s で計算が収束しません。部品の値や接続を見直してください。`);
      for (let k = 0; k < 4; k++) this.step(h / 4, depth + 1);
      return;
    }
    this.commit(x, h, be, t1);
    const flip = this.els.some((e, i) => e.K.on && e.K.on(e) !== before[i]);
    this.be = edge || flip ? 2 : Math.max(0, this.be - 1);
    if (!depth) this.updateCur();
  }
  touch() { this.be = 2; }   // 値を変えた・スイッチを動かした
  // ---- 読み取り
  v(n) { return n < 0 ? 0 : this.x[n]; }
  el(id) { return this.byId.get(id); }
  elV(el) { const a = el.n; return el.k === 'Q' ? this.v(a[1]) - this.v(a[2]) : el.k === 'M' ? this.v(a[1]) - this.v(a[2]) : el.k === 'OA' ? this.v(a[2]) : el.k === 'E' || el.k === 'G' ? this.v(a[2]) - this.v(a[3]) : this.v(a[0]) - this.v(a[1]); }
  elI(el) { const I = el.I || [0]; return el.k === 'Q' || el.k === 'M' ? I[1] : el.k === 'OA' ? -I[2] : el.k === 'E' || el.k === 'G' ? I[2] : I[0]; }
  // 素子が消費する電力（負なら供給）。オペアンプは電源端子を省いているので出力の分だけ
  elP(el) { let p = 0; (el.I || []).forEach((i, k) => { p += i * this.v(el.n[k]); }); return p; }

  // 交流解析：電源 srcId に 1（位相 0）を入れたときの、各周波数での全未知数 [{ f, re, im }]
  ac(srcId, freqs) {
    this.resetNL(); this.op();
    const N = this.N, el0 = this.byId.get(srcId);
    if (!el0 || !el0.K.src) throw new SimError('交流解析の入力にする電源を選んでください。');
    this.M.fill(0); this.r.fill(0); this.h = 0; this.it = 99; this.mode = 'dc';
    for (const el of this.els) el.K.stamp(this, el, this.x);
    for (let i = 0; i < this.nn; i++) this.M[i * N + i] += GMIN;
    this.buildB();
    const G = Float64Array.from(this.M), br0 = new Float64Array(N);
    if (el0.k === 'V') br0[el0.b[0]] = 1; else { if (el0.n[0] >= 0) br0[el0.n[0]] -= 1; if (el0.n[1] >= 0) br0[el0.n[1]] += 1; }
    const out = [];
    for (const f of freqs) {
      const w = 2 * Math.PI * f, Ar = Float64Array.from(G), Ai = new Float64Array(N * N);
      for (let k = 0; k < N * N; k++) if (this.Bm[k]) Ai[k] = w * this.Bm[k];
      const re = Float64Array.from(br0), im = new Float64Array(N);
      if (!solveComplex(Ar, Ai, re, im, N)) throw new SimError(`f = ${f} Hz で交流解析の式を解けません。`);
      out.push({ f, re, im });
    }
    return out;
  }
  // DC 掃引：素子 id の値 key（電源は 'v'）を vals の順に変えて動作点を求める
  sweep(id, vals, read, key = 'v') {
    const el = this.byId.get(id), src = el && el.K.src && key === 'v', keep = el && el.p[key];
    if (!el) throw new SimError('掃引する部品を選んでください。');
    this.resetNL(); let x = null; const out = [];
    for (const v of vals) {
      if (src) this.over = { id, v }; else { el.p = { ...el.p, [key]: v }; if (el.K.make) el.K.make(el); }
      try { x = this.op(x); this.updateCur(); out.push(read(this)); } catch { x = null; this.resetNL(); out.push(null); }
    }
    this.over = null; if (!src) { el.p = { ...el.p, [key]: keep }; if (el.K.make) el.K.make(el); }
    return out;
  }
}
export const logspace = (a, b, n) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
export const linspace = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));

// 実数列のスペクトル（振幅）。長さは 2 のべき乗に切り、ハン窓をかける
export function spectrum(y, dt) {
  let n = 1; while (n * 2 <= y.length) n *= 2;
  const re = new Float64Array(n), im = new Float64Array(n), o = y.length - n;
  let mean = 0; for (let i = 0; i < n; i++) mean += y[o + i] / n;
  for (let i = 0; i < n; i++) re[i] = (y[o + i] - mean) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), u = i + k, v = u + len / 2;
      const xr = re[v] * c - im[v] * s, xi = re[v] * s + im[v] * c;
      re[v] = re[u] - xr; im[v] = im[u] - xi; re[u] += xr; im[u] += xi;
    }
  }
  const out = []; for (let k = 0; k < n / 2; k++) out.push({ f: k / (n * dt), a: (k ? 4 : 2) / n * Math.hypot(re[k], im[k]) });
  return out;
}
