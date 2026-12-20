// 半導体の式（画面には触れない）。長さ cm・濃度 cm⁻³・エネルギー eV
export const KB = 8.617333e-5, Q = 1.602177e-19, EPS0 = 8.854188e-14, HB2M = 3.80998;   // HB2M = ħ²/2m [eV·Å²]
export const MAT = {
  Si: { name: 'シリコン Si', eg: [1.17, 4.73e-4, 636], nc: 2.86e19, nv: 2.66e19, eps: 11.7, mun: 1400, mup: 450, ed: 0.045, gap: '間接遷移' },
  Ge: { name: 'ゲルマニウム Ge', eg: [0.7437, 4.774e-4, 235], nc: 1.04e19, nv: 6e18, eps: 16.2, mun: 3900, mup: 1900, ed: 0.012, gap: '間接遷移' },
  GaAs: { name: 'ガリウムヒ素 GaAs', eg: [1.519, 5.405e-4, 204], nc: 4.7e17, nv: 7e18, eps: 12.9, mun: 8500, mup: 400, ed: 0.006, gap: '直接遷移' },
};
export const egOf = (m, T) => m.eg[0] - m.eg[1] * T * T / (T + m.eg[2]);
export const ncOf = (m, T) => m.nc * (T / 300) ** 1.5, nvOf = (m, T) => m.nv * (T / 300) ** 1.5;
export const niOf = (m, T) => Math.sqrt(ncOf(m, T) * nvOf(m, T)) * Math.exp(-egOf(m, T) / (2 * KB * T));
export const fermi = (E, Ef, T) => 1 / (1 + Math.exp(Math.min(700, (E - Ef) / (KB * T))));
// フェルミ・ディラック積分（1/2 次。2/√π を含む）の近似（Bednarczyk。誤差 0.4 % 程度）
export function fd12(x) { const v = x ** 4 + 50 + 33.6 * x * (1 - 0.68 * Math.exp(-0.17 * (x + 1) ** 2)); return 1 / (0.75 * Math.sqrt(Math.PI) * v ** (-3 / 8) + Math.exp(-x)); }
// 電気的中性の条件 n + Na⁻ = p + Nd⁺ を満たすフェルミ準位（Ev = 0 を基準）
export function equilibrium(mat, T, nd, na) {
  const m = MAT[mat], Eg = egOf(m, T), kT = KB * T, Nc = ncOf(m, T), Nv = nvOf(m, T);
  const at = (Ef) => { const n = Nc * fd12((Ef - Eg) / kT), p = Nv * fd12(-Ef / kT), ndp = nd / (1 + 2 * Math.exp(Math.min(600, (Ef - (Eg - m.ed)) / kT))), nam = na / (1 + 4 * Math.exp(Math.min(600, (m.ed - Ef) / kT))); return { n, p, ndp, nam, q: p + ndp - n - nam }; };
  let a = -0.5, b = Eg + 0.5; for (let i = 0; i < 80; i++) { const c = (a + b) / 2; at(c).q > 0 ? a = c : b = c; }
  const Ef = (a + b) / 2; return { Ef, Eg, ni: niOf(m, T), ...at(Ef) };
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
// pn 接合（空乏近似・階段接合）。V：順方向が正
export function pn(mat, T, na, nd, V) {
  const m = MAT[mat], vt = KB * T, ni = niOf(m, T), vbi = vt * Math.log(na * nd / (ni * ni)), u = Math.max(vbi - V, 1e-3), eps = m.eps * EPS0;
  const w = Math.sqrt(2 * eps * u / Q * (1 / na + 1 / nd)), xp = w * nd / (na + nd), xn = w * na / (na + nd), emax = Q * nd * xn / eps, cj = eps / w;
  const Ln = 1e-3, Lp = 1e-3, js = Q * ni * ni * (vt * m.mun / (Ln * na) + vt * m.mup / (Lp * nd));
  return { vbi, w, xp, xn, emax, cj, ni, vt, js, j: js * (Math.exp(V / vt) - 1), u, eps };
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
  const qb = ps > 0 ? -Math.sqrt(2 * eps * Q * na * Math.min(ps, 2.2 * phiF)) : 0, q = qs(ps), qinv = Math.min(0, q - qb);
  // 表面からの電位の分布
  const prof = [[0, ps]]; let x = 0, p = ps; const dx0 = 2e-8;
  for (let i = 0; i < 4000 && Math.abs(p) > 1e-3 && x < 3e-4; i++) { const E = K / eps * F(p / vt), dx = Math.min(dx0 * 5, 0.004 / Math.max(E, 1)); p -= Math.sign(ps) * E * dx; x += dx; if (p * ps < 0) p = 0; prof.push([x, p]); }
  return { ps, vth, phiF, cox, q, qinv, prof, ni, wdep: ps > 0 ? Math.sqrt(2 * eps * Math.min(ps, 2 * phiF) / (Q * na)) : 0, state: ps < -1e-3 ? '蓄積' : ps < 2e-3 ? 'フラットバンド' : ps < phiF ? '空乏' : ps < 2 * phiF ? '弱い反転' : '強い反転' };
}
