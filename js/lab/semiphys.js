// 半導体の式（画面には触れない）。長さ cm・濃度 cm⁻³・エネルギー eV
export const KB = 8.617333e-5, Q = 1.602177e-19, EPS0 = 8.854188e-14, HB2M = 3.80998;   // HB2M = ħ²/2m [eV·Å²]
export const MAT = {
  Si: { name: 'シリコン Si', eg: [1.17, 4.73e-4, 636], nc: 2.86e19, nv: 2.66e19, eps: 11.7, mun: 1400, mup: 450, ed: 0.045, mott: 3.7e18, gap: '間接遷移' },
  Ge: { name: 'ゲルマニウム Ge', eg: [0.7437, 4.774e-4, 235], nc: 1.04e19, nv: 6e18, eps: 16.2, mun: 3900, mup: 1900, ed: 0.012, gap: '間接遷移' },
  GaAs: { name: 'ガリウムヒ素 GaAs', eg: [1.519, 5.405e-4, 204], nc: 4.7e17, nv: 7e18, eps: 12.9, mun: 8500, mup: 400, ed: 0.006, ea: 0.028, gap: '直接遷移' },
};
export const egOf = (m, T) => m.eg[0] - m.eg[1] * T * T / (T + m.eg[2]);
export const ncOf = (m, T) => m.nc * (T / 300) ** 1.5, nvOf = (m, T) => m.nv * (T / 300) ** 1.5;
export const niOf = (m, T) => Math.sqrt(ncOf(m, T) * nvOf(m, T)) * Math.exp(-egOf(m, T) / (2 * KB * T));
export const fermi = (E, Ef, T) => 1 / (1 + Math.exp(Math.min(700, (E - Ef) / (KB * T))));
// フェルミ・ディラック積分（1/2 次。2/√π を含む）の近似（Bednarczyk。誤差 0.4 % 程度）
export function fd12(x) { const v = x ** 4 + 50 + 33.6 * x * (1 - 0.68 * Math.exp(-0.17 * (x + 1) ** 2)); return 1 / (0.75 * Math.sqrt(Math.PI) * v ** (-3 / 8) + Math.exp(-x)); }
// 不純物の濃度 N が高いと、準位どうしが重なって浅くなり（e）、やがてバンドにつながって全部イオン化する（b：準位として残る割合）
//   境目の濃度は、束縛された電子の広がり aB = e²/(8πεE) から N^(1/3)·aB ≈ 0.26（モットの条件）で見積もる（Si は実測の 3.7×10¹⁸）。つなぎ方は滑らかにした近似
export function shallow(e, m, N) { const aB = 1.44e-7 / (2 * m.eps * e), nm = m.mott || (0.26 / aB) ** 3; return { e: e / (1 + (N / (0.6 * nm)) ** 2), b: 1 / (1 + (N / (1.6 * nm)) ** 2.3), nm }; }
// 電気的中性の条件 n + Na⁻ = p + Nd⁺ を満たすフェルミ準位（Ev = 0 を基準）
export function equilibrium(mat, T, nd, na) {
  const m = MAT[mat], Eg = egOf(m, T), kT = KB * T, Nc = ncOf(m, T), Nv = nvOf(m, T);
  const D = shallow(m.ed, m, nd), A = shallow(m.ea || m.ed, m, na);
  const at = (Ef) => { const n = Nc * fd12((Ef - Eg) / kT), p = Nv * fd12(-Ef / kT), ndp = nd * (1 - D.b + D.b / (1 + 2 * Math.exp(Math.min(600, (Ef - (Eg - D.e)) / kT)))), nam = na * (1 - A.b + A.b / (1 + 4 * Math.exp(Math.min(600, (A.e - Ef) / kT)))); return { n, p, ndp, nam, q: p + ndp - n - nam }; };
  let a = -0.5, b = Eg + 0.5; for (let i = 0; i < 80; i++) { const c = (a + b) / 2; at(c).q > 0 ? a = c : b = c; }
  const Ef = (a + b) / 2; return { Ef, Eg, ni: niOf(m, T), ed: D.e, ea: A.e, merged: nd > D.nm || na > A.nm, ...at(Ef) };
}
// クローニッヒ・ペニー模型：cos(ka) = cos x + P sin x / x（x = αa、E = ħ²x²/2ma²）。各バンドの [k(0〜π), E] を返す
export function kronig(P, aA, nb = 4, pts = 60) {
  const f = (x) => Math.cos(x) + P * (x < 1e-9 ? 1 : Math.sin(x) / x), c = HB2M / (aA * aA), bands = [];
  let x = 1e-6; const step = 0.004;
  while (bands.length < nb && x < 20) {
    while (Math.abs(f(x)) > 1) x += step;                           // 禁制帯をとばす
    const root = (lo, hi, t) => { const s = Math.sign(f(lo) - t) || 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; (f(m) - t) * s > 0 ? lo = m : hi = m; } return (lo + hi) / 2; };
    const up = bands.length % 2 === 0, lo = x < 1e-5 ? 0 : root(x - step, x, up ? 1 : -1), hi = (bands.length + 1) * Math.PI;   // 上端は x = nπ
    const band = []; for (let i = 0; i <= pts; i++) { const k = Math.PI * i / pts, t = Math.cos(k); const X = P === 0 ? (up ? bands.length * Math.PI + k : (bands.length + 1) * Math.PI - k) : i === 0 ? (up ? lo : hi) : i === pts ? (up ? hi : lo) : root(lo, hi, t); band.push([k, c * X * X]); }
    bands.push(band); x = hi + 1e-6;
  }
  return bands;
}
// 第 n バンド（0 から）の波数 k（0〜1、π/a を 1 とする。還元ゾーン）での E [eV]・群速度 v [m/s]・有効質量 m [m0]。分散関係を k で微分して求める
export function kronigAt(P, aA, n, k) {
  const c = HB2M / (aA * aA), ka = Math.PI * k, up = n % 2 === 0, V0 = 1.602177e-19 * aA * 1e-10 / 1.054572e-34;
  if (P < 1e-9) { const x = up ? n * Math.PI + ka : (n + 1) * Math.PI - ka; return { E: c * x * x, v: 2 * c * x * (up ? 1 : -1) * V0, m: 1 }; }
  const E = kronig(P, aA, n + 1, 1)[n], hi = (n + 1) * Math.PI, f = (x) => Math.cos(x) + P * Math.sin(x) / x, t = Math.cos(ka);
  let lo = Math.sqrt(E[up ? 0 : 1][1] / c), b = hi, x; if (k <= 0) x = up ? lo : hi; else if (k >= 1) x = up ? hi : lo; else { for (let i = 0; i < 70; i++) { const m = (lo + b) / 2; (f(m) - t) * (up ? 1 : -1) > 0 ? lo = m : b = m; } x = (lo + b) / 2; }
  const s = Math.sin(x), q = Math.cos(x), f1 = -s + P * (q / x - s / (x * x)), f2 = -q + P * (-s / x - 2 * q / (x * x) + 2 * s / x ** 3), edge = k <= 0 || k >= 1, x1 = edge ? 0 : -Math.sin(ka) / f1, x2 = (-t - f2 * x1 * x1) / f1;
  return { E: c * x * x, v: 2 * c * x * x1 * V0, m: 1 / (x1 * x1 + x * x2) };   // m* = ħ²/(d²E/dk²)、E = ħ²x²/2ma²
}
// pn 接合（空乏近似・階段接合）。V：順方向が正
export function pn(mat, T, na, nd, V) {
  const m = MAT[mat], vt = KB * T, ni = niOf(m, T), vbi = vt * Math.log(na * nd / (ni * ni)), u = Math.max(vbi - V, 1e-3), eps = m.eps * EPS0;
  const w = Math.sqrt(2 * eps * u / Q * (1 / na + 1 / nd)), xp = w * nd / (na + nd), xn = w * na / (na + nd), emax = Q * nd * xn / eps, cj = eps / w;
  const Ln = 1e-3, Lp = 1e-3, js = Q * ni * ni * (vt * m.mun / (Ln * na) + vt * m.mup / (Lp * nd));
  const inj = ni * ni * Math.exp(V / vt) / Math.min(na, nd) ** 2;   // 注入された少数キャリアと、濃度の低い側の多数キャリアの比（0.1 を超えると高注入）
  return { over: V > vbi - 2 * vt, inj, vbi, w, xp, xn, emax, cj, ni, vt, js, j: js * (Math.exp(V / vt) - 1), u, eps };
}
// 位置 x（接合が 0、p 側が負）での電位。p 側の中性領域を 0 とする
export function pnPhi(r, na, nd, x) { if (x <= -r.xp) return 0; if (x >= r.xn) return r.u; return x < 0 ? Q * na / (2 * r.eps) * (x + r.xp) ** 2 : r.u - Q * nd / (2 * r.eps) * (r.xn - x) ** 2; }
// MOS 構造（p 型基板・Si・SiO2）。vg はフラットバンド電圧を引いた値。表面電位を二分法で求める
export function mos(na, tox, vg, T = 300) {
  const vt = KB * T, ni = niOf(MAT.Si, T), eps = MAT.Si.eps * EPS0, cox = 3.9 * EPS0 / tox, phiF = vt * Math.log(na / ni), r = (ni / na) ** 2;
  const F = (u) => Math.sqrt(Math.max(0, Math.exp(-u) + u - 1 + r * (Math.exp(u) - u - 1))), K = Math.sqrt(2 * eps * Q * na * vt);
  const qs = (ps) => -Math.sign(ps) * K * F(ps / vt);                // 半導体の単位面積あたりの電荷
  let a = -1.5, b = 2 * phiF + 1; for (let i = 0; i < 70; i++) { const c = (a + b) / 2; c - qs(c) / cox < vg ? a = c : b = c; }
  const ps = (a + b) / 2, vth = 2 * phiF + Math.sqrt(4 * eps * Q * na * phiF) / cox;
  // 反転層の電荷：電子の密度 (ni²/NA)(e^(φ/kT) − 1) を、電界 E(φ) を使って深さの方向に足し合わせる（シンプソンの公式）
  let qinv = 0; if (ps > 1e-6) { const M = 600, fn = (p) => { const u = Math.max(p / vt, 1e-4); return Math.expm1(u) / F(u); }; let I = 0; for (let i = 0; i <= M; i++) I += fn(ps * i / M) * (i === 0 || i === M ? 1 : i % 2 ? 4 : 2); qinv = -Q * ni * ni / na * eps / K * I * ps / M / 3; }
  const q = qs(ps);
  // 表面からの電位の分布
  const prof = [[0, ps]]; let x = 0, p = ps; const dx0 = 2e-8;
  for (let i = 0; i < 4000 && Math.abs(p) > 1e-3 && x < 3e-4; i++) { const E = K / eps * F(p / vt), dx = Math.min(dx0 * 5, 0.004 / Math.max(E, 1)); p -= Math.sign(ps) * E * dx; x += dx; if (p * ps < 0) p = 0; prof.push([x, p]); }
  return { ps, vth, phiF, cox, q, qinv, prof, ni, wdep: ps > 0 ? Math.sqrt(2 * eps * Math.min(ps, 2 * phiF) / (Q * na)) : 0, state: ps < -1e-3 ? '蓄積' : ps < 2e-3 ? 'フラットバンド' : ps < phiF ? '空乏' : ps < 2 * phiF ? '弱い反転' : '強い反転' };
}
