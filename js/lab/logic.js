// デジタル回路の計算。値は 0・1・X（不定）。どの素子も入力の変化から 1τ（ゲート遅延）後に出力が変わる
import { analyzeNet, touching } from './net.js';
import { PARTS } from './parts.js';
export const X = 'X';
const not = (a) => (a === X ? X : a ? 0 : 1);
const and = (v) => (v.includes(0) ? 0 : v.includes(X) ? X : 1);
const or = (v) => (v.includes(1) ? 1 : v.includes(X) ? X : 0);
const xor = (v) => (v.includes(X) ? X : v.reduce((a, b) => a ^ b, 0));
const maj = (a, b, c) => or([and([a, b]), and([b, c]), and([a, c])]);
// 立ち上がり（0 → 1）だけで動く。不定からの変化では動かさない
const rise = (s, c) => { const r = s.c === 0 && c === 1; s.c = c; return r; };
// 電源を入れた直後は、まだ信号が届いていないだけの X で記憶を消さない（フリップフロップと同じく Q = 0 から始める）。64τ 待っても X なら本当の不定
const boot = (v, s) => { if (s.b === undefined) s.b = 0; if (s.b < 64) s.b = v.includes(X) ? s.b + 1 : 64; return s.b < 64; };
const FN = {
  IN: (v, s, c) => [+c.p.v ? 1 : 0], H: () => [1], LO: () => [0],
  CLK: (v, s, c, t) => { const p = Math.max(2, Math.round(c.p.per || 40)); return [Math.floor((t % p) / (p / 2)) ? 1 : 0]; },
  OUT: () => [], HEX: () => [],
  NOT: (v) => [not(v[0])], AND: (v) => [and(v)], OR: (v) => [or(v)], NAND: (v) => [not(and(v))], NOR: (v) => [not(or(v))], XOR: (v) => [xor(v)], XNOR: (v) => [not(xor(v))],
  DFF: (v, s) => { if (rise(s, v[1])) s.q = v[0]; return [s.q, not(s.q)]; },
  TFF: (v, s) => { if (rise(s, v[1])) s.q = v[0] === X ? X : v[0] ? not(s.q) : s.q; return [s.q, not(s.q)]; },
  JK: (v, s) => { if (rise(s, v[1])) { const [j, , k] = v; s.q = j === X || k === X ? X : j && k ? not(s.q) : j ? 1 : k ? 0 : s.q; } return [s.q, not(s.q)]; },
  SR: (v, s) => { const [a, b] = v; if (boot(v, s)) return [s.q, not(s.q)]; if (a === 1 && b === 1) { s.q = X; return [0, 0]; } if (a === X || b === X) s.q = X; else if (a) s.q = 1; else if (b) s.q = 0; return [s.q, not(s.q)]; },
  DL: (v, s) => { if (boot(v, s)) return [s.q, not(s.q)]; if (v[1] === 1) s.q = v[0]; else if (v[1] === X) s.q = X; return [s.q, not(s.q)]; },
  HA: (v) => [xor(v), and(v)], FA: (v) => [xor(v), maj(...v)], MUX: (v) => [v[2] === X ? (v[0] === v[1] ? v[0] : X) : v[2] ? v[1] : v[0]],
  CNT: (v, s) => { const r = rise(s, v[0]); if (v[1] === 1) s.n = 0; else if (r) s.n = (s.n + 1) & 15; return [0, 1, 2, 3].map(i => (s.n >> i) & 1); },
};
export const SEQ = new Set(['DFF', 'TFF', 'JK', 'SR', 'DL', 'CNT', 'CLK']);

export class Logic {
  constructor(doc) {
    const A = analyzeNet(doc); this.A = A;
    this.comps = doc.c.filter(c => PARTS[c.t].logic && !PARTS[c.t].label);
    const ids = new Map(); const id = (n) => { if (!ids.has(n)) ids.set(n, ids.size); return ids.get(n); };
    this.U = this.comps.map(c => {
      const n = A.pins.filter(q => q.c === c).map(q => id(A.netOf[q.a])), k = PARTS[c.t].ins(c.p);
      return { c, in: n.slice(0, k), out: n.slice(k), s: { q: 0, c: X, n: 0 }, f: FN[c.t] };
    });
    this.netId = ids; this.nn = ids.size;
    const drv = new Array(this.nn).fill(0); for (const u of this.U) for (const o of u.out) drv[o]++;
    this.warn = [];
    const fl = [...new Set(this.U.filter(u => u.in.some(i => !drv[i])).map(u => u.c.id))];
    if (fl.length) this.warn.push(`入力がつながっていません（値は X になります）：${fl.join('、')}`);
    const bad = [...new Set(this.U.filter(u => u.out.some(o => drv[o] > 1)).map(u => u.c.id))];
    this.warn.push(...touching(doc, A));
    if (bad.length) this.warn.push(`出力どうしがつながっています：${bad.join('、')}`);
    this.reset();
  }
  reset() { this.t = 0; this.v = new Array(this.nn).fill(X); for (const u of this.U) { u.s = { q: 0, c: X, n: 0 }; } }
  step() {
    const nx = new Array(this.nn).fill(null);
    for (const u of this.U) {
      const o = u.f(u.in.map(i => this.v[i]), u.s, u.c, this.t);
      u.out.forEach((n, k) => { nx[n] = nx[n] === null ? o[k] : nx[n] === o[k] ? o[k] : X; });
    }
    let ch = false;
    for (let i = 0; i < this.nn; i++) { const a = nx[i] === null ? X : nx[i]; if (a !== this.v[i]) ch = true; this.v[i] = a; }
    this.t++; return ch;
  }
  // 変化がなくなるまで進める（発振していたら false）
  settle(max = 400) { for (let i = 0; i < max; i++) if (!this.step()) return true; return false; }
  net(n) { const k = this.netId.get(n); return k == null ? X : this.v[k]; }
  inOf(c) { const u = this.U.find(u => u.c === c); return u.in.map(i => this.v[i]); }
  outOf(c) { const u = this.U.find(u => u.c === c); return u.out.map(i => this.v[i]); }
}

const byName = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });
// 真理値表：順序回路・クロックを含まず、入力が 6 個までのとき
export function truthTable(doc) {
  const ins = doc.c.filter(c => c.t === 'IN').sort(byName), outs = doc.c.filter(c => c.t === 'OUT').sort(byName);
  if (!ins.length || !outs.length) return { error: '入力スイッチと出力ランプを置くと、真理値表を作れます。' };
  if (ins.length > 6) return { error: '入力が 7 個以上あるので、真理値表は省略しています。' };
  if (doc.c.some(c => SEQ.has(c.t))) return { error: '記憶する素子かクロックを含む回路（順序回路）は、真理値表では表せません。タイミングチャートを見てください。' };
  const copy = { c: doc.c.map(c => ({ ...c, p: { ...c.p } })), w: doc.w }, L = new Logic(copy);
  const inC = ins.map(i => copy.c.find(c => c.id === i.id)), outC = outs.map(o => copy.c.find(c => c.id === o.id)), rows = [];
  for (let m = 0; m < 1 << ins.length; m++) {
    inC.forEach((c, i) => { c.p.v = (m >> (ins.length - 1 - i)) & 1; });
    L.reset();
    if (!L.settle()) return { error: 'ループのある回路で値が落ち着かないため、真理値表を作れません。' };
    const o = outC.map(c => L.inOf(c)[0]);
    if (o.includes(X)) return { error: L.warn.length ? '値が決まらない出力（X）があります。つながっていない入力がないか確かめてください。' : '出力が入力だけでは決まらない回路（ラッチや発振回路のように、出力を入力に戻した回路）なので、真理値表では表せません。' };
    rows.push({ i: inC.map(c => +c.p.v), o });
  }
  // 前の値で結果が変わる回路（帰還のあるラッチ）：逆の順で調べて食い違ったら表にしない
  L.reset(); L.settle();
  for (let m = (1 << ins.length) - 1; m >= 0; m--) { inC.forEach((c, i) => { c.p.v = (m >> (ins.length - 1 - i)) & 1; }); if (!L.settle() || outC.some((c, k) => L.inOf(c)[0] !== rows[m].o[k])) return { error: '前の状態を覚える回路（ラッチ）なので、真理値表では表せません。' }; }
  return { ins: ins.map(c => c.id), outs: outs.map(c => c.id), rows };
}

// クワイン・マクラスキー法による最小の積和形。ones：1 になる行の番号、n：変数の数
export function minimize(ones, n) {
  if (!ones.length) return []; if (ones.length === 1 << n) return [{ v: 0, m: (1 << n) - 1 }];
  let cur = ones.map(v => ({ v, m: 0 })); const primes = [];
  while (cur.length) {
    const nx = new Map(), used = new Set();
    for (let i = 0; i < cur.length; i++) for (let j = i + 1; j < cur.length; j++) {
      const a = cur[i], b = cur[j], d = a.v ^ b.v;
      if (a.m === b.m && d && !(d & (d - 1))) { used.add(i); used.add(j); const q = { v: a.v & b.v, m: a.m | d }; nx.set(`${q.v},${q.m}`, q); }
    }
    cur.forEach((c, i) => { if (!used.has(i)) primes.push(c); });
    cur = [...nx.values()];
  }
  const cov = (p, x) => (x & ~p.m) === p.v;
  let left = [...ones], pick = [];
  for (const x of ones) { const c = primes.filter(p => cov(p, x)); if (c.length === 1 && !pick.includes(c[0])) pick.push(c[0]); }
  left = left.filter(x => !pick.some(p => cov(p, x)));
  // 残りは、項の数 → 文字の数 の順に最小の組を分枝限定で探す。調べる回数が上限を超えたら、それまでの最良を返す（exact = false）
  const bits = (p) => { let k = 0; for (let i = 0; i < n; i++) if (!(p.m >> i & 1)) k++; return k; };
  let exact = true;
  if (left.length) {
    const cand = primes.map(p => ({ p, on: left.filter(x => cov(p, x)), cost: 100 + bits(p) })).filter(q => q.on.length), by = new Map(left.map(x => [x, cand.filter(q => cov(q.p, x))]));
    let best = null, cost = Infinity, count = 0;
    const go = (rest, c, sum) => {
      if (!rest.length) { if (sum < cost) { cost = sum; best = c; } return; }
      if (best && ++count > 20000) { exact = false; return; }
      const gain = (q) => rest.reduce((a, x) => a + (cov(q.p, x) ? 1 : 0), 0);
      if (sum + Math.ceil(rest.length / Math.max(...cand.map(gain))) * 100 >= cost) return;
      const x = rest.reduce((a, b) => (by.get(b).length < by.get(a).length ? b : a));   // 選び方の少ない行から決める
      for (const [q] of by.get(x).map(q => [q, gain(q) * 100 - q.cost]).sort((a, b) => b[1] - a[1])) go(rest.filter(y => !cov(q.p, y)), [...c, q.p], sum + q.cost);
    };
    go(left, [], 0); pick = pick.concat(best);
  }
  pick.exact = exact;
  return pick;
}
export function sopTeX(terms, names) {
  if (!terms.length) return '0';
  const n = names.length, v = (s) => s.replace(/^([A-Za-z]+)_?(\d+)$/, '$1_{$2}');
  const one = (t) => names.map((nm, i) => { const b = n - 1 - i; return t.m >> b & 1 ? '' : t.v >> b & 1 ? v(nm) : `\\overline{${v(nm)}}`; }).filter(Boolean).join('\\,') || '1';
  return terms.map(one).join(' + ');
}
