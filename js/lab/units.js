// SI 接頭語つきの数の読み書き（4.7k・10u・2.2M・100n など）
const PRE = { T: 1e12, G: 1e9, M: 1e6, k: 1e3, K: 1e3, '': 1, m: 1e-3, u: 1e-6, 'μ': 1e-6, 'µ': 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };
export function parseSI(text) {
  // 単位を外す。数のすぐ後の小文字の f だけは、ファラドではなく接頭語フェムト（500f = 500 fF）
  let s = String(text ?? '').normalize('NFKC').replace(/[−–]/g, '-').trim().replace(/[,\s]/g, '');
  if (!/[\d.]f$/.test(s)) s = s.replace(/(Ω|ohm|V|A|F|H|Hz|W|S|s|°)$/i, '');
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([TGMkKmuμµnpf]?)$/i.exec(s);
  if (!m) return NaN;
  const p = m[2] in PRE ? PRE[m[2]] : NaN;
  return parseFloat(m[1]) * p;
}
const STEPS = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'μ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
export function fmtSI(v, unit = '', digits = 3) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0 || Math.abs(v) < 1e-16) return `0${unit ? ' ' + unit : ''}`;
  const a = Math.abs(v) * (1 + 1e-9);
  let st = STEPS.find(x => a >= x[0]) || STEPS[STEPS.length - 1];
  let n = v / st[0];
  let t = Math.abs(n) >= 1000 ? n.toFixed(0) : String(+n.toPrecision(digits));
  if (Math.abs(+t) >= 1000) { const i = STEPS.indexOf(st); if (i > 0) { st = STEPS[i - 1]; t = String(+(v / st[0]).toPrecision(digits)); } }
  return `${t.replace('-', '−')}${st[1] || unit ? ' ' : ''}${st[1]}${unit}`;
}
// 部品の値の表示（回路図の中。空白なし）
export const fmtVal = (v, unit = '') => fmtSI(v, unit, 5).replace(' ', '');
// 1-2-5 の刻み
export function nice125(x, dir = 0) {
  const e = Math.floor(Math.log10(x) + 1e-9), b = 10 ** e;
  const seq = [1, 2, 5, 10];
  if (!dir) { for (const s of seq) if (s * b >= x * (1 - 1e-9)) return s * b; return 10 * b; }
  const all = []; for (let k = e - 1; k <= e + 1; k++) for (const s of [1, 2, 5]) all.push(s * 10 ** k);
  return dir > 0 ? all.find(a => a > x * 1.001) : all.reverse().find(a => a < x * 0.999);
}
