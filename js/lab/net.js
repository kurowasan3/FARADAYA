// 回路図（部品と配線の座標）→ 接続（ネット）
//   図：{ c: [{ id, t, x, y, r, p }], w: [[x1, y1, x2, y2]] }（格子の座標）
//   端子どうし・配線の端・配線の途中にのった端がつながる。配線どうしが交わるだけではつながらない
import { PARTS, pinPos, leadPos, toElement } from './parts.js';
const key = (x, y) => `${x},${y}`;
export const onSeg = (x, y, [a, b, c, d]) => (c - a) * (y - b) === (d - b) * (x - a) && x >= Math.min(a, c) && x <= Math.max(a, c) && y >= Math.min(b, d) && y <= Math.max(b, d);

// ラベルの名前：全角・半角と前後の空白の違いは同じ名前とみなす
const nameOf = (s) => String(s).normalize('NFKC').trim();
export function analyzeNet(doc) {
  const pts = new Map(), P = [];
  const at = (x, y) => { const k = key(x, y); if (!pts.has(k)) { pts.set(k, P.length); P.push({ x, y, pins: [], deg: 0 }); } return pts.get(k); };
  const pins = [];
  for (const c of doc.c) pinPos(c).forEach(([x, y], i) => { const a = at(x, y); P[a].pins.push({ c, i }); pins.push({ c, i, a }); });
  for (const w of doc.w) { at(w[0], w[1]); at(w[2], w[3]); }
  // 配線を、その上にのっている点で区切る
  const edges = [];
  doc.w.forEach((w, wi) => {
    const on = P.map((p, i) => i).filter(i => onSeg(P[i].x, P[i].y, w));
    on.sort((i, j) => Math.hypot(P[i].x - w[0], P[i].y - w[1]) - Math.hypot(P[j].x - w[0], P[j].y - w[1]));
    for (let k = 0; k + 1 < on.length; k++) { edges.push({ a: on[k], b: on[k + 1], w: wi }); P[on[k]].deg++; P[on[k + 1]].deg++; }
  });
  const uf = P.map((_, i) => i), find = (i) => { while (uf[i] !== i) i = uf[i] = uf[uf[i]]; return i; }, join = (a, b) => { uf[find(a)] = find(b); };
  for (const e of edges) join(e.a, e.b);
  const island = P.map((_, i) => find(i));          // 図の上でつながっているひとかたまり（電流の分配に使う）
  const named = new Map();
  for (const { c, a } of pins) {
    const nm = c.t === 'GND' ? '\0gnd' : PARTS[c.t].params.some(q => q.key === 'name') ? `n:${nameOf(c.p.name)}` : null;
    if (!nm) continue;
    if (named.has(nm)) join(a, named.get(nm)); else named.set(nm, a);
  }
  const netOf = P.map((_, i) => find(i));
  const deg = P.map(() => new Set()); for (const e of edges) { deg[e.a].add(e.b); deg[e.b].add(e.a); }   // 重なった配線は1本と数える
  const dots = P.filter((p, i) => deg[i].size + p.pins.length >= 3).map(p => [p.x, p.y]);
  return { P, pins, edges, island, netOf, dots, at: (x, y) => pts.get(key(x, y)), gnd: named.has('\0gnd') ? find(named.get('\0gnd')) : null, named: new Map([...named].filter(([k]) => k.startsWith('n:')).map(([k, v]) => [k.slice(2), find(v)])) };
}

// 部品の足の途中に、配線の端やほかの部品の端子が触れている所（つながって見えるが、つながらない）→ 知らせの文
export function touching(doc, A) {
  const ids = new Set();
  for (const c of doc.c) { const pin = pinPos(c); for (const [x, y, i] of leadPos(c)) { const a = A.at(x, y); if (a != null && A.netOf[a] !== A.netOf[A.at(...pin[i])]) ids.add(c.id); } }
  return ids.size ? [`部品の足の途中に触れている配線や端子は、つながりません。足の先の端子につないでください：${[...ids].join('、')}`] : [];
}
const SKIP = new Set(['GND', 'LB', 'LB2']), LABEL = new Set(['LB', 'LB2']);
// アナログ回路：エンジンの素子の並びと節点番号。warn に気づいたことを入れる
export function buildAnalog(doc) {
  const A = analyzeNet(doc), warn = [];
  const comps = doc.c.filter(c => !SKIP.has(c.t) && !PARTS[c.t].logic);
  if (!comps.length) return { A, els: [], nn: 0, node: new Map(), warn, empty: true };
  let g = A.gnd;
  const has = comps.some(c => c.t === 'VCC');
  if (g == null && !has) {
    const s = comps.find(c => c.t === 'V') || comps[0];
    g = A.netOf[A.pins.find(q => q.c === s && q.i === Math.min(1, pinPos(s).length - 1)).a];
    warn.push(`GND がないので、${s.id} の−側を 0 V としました`);
  }
  const node = new Map(); if (g != null) node.set(g, -1);
  let nn = 0;
  const els = comps.map(c => toElement(c, A.pins.filter(q => q.c === c).map(q => { const k = A.netOf[q.a]; if (!node.has(k)) node.set(k, nn++); return node.get(k); })));
  const use = new Map(); for (const q of A.pins) if (!LABEL.has(q.c.t)) { const k = A.netOf[q.a]; use.set(k, (use.get(k) || 0) + 1); }
  const tag = new Set(A.pins.filter(q => LABEL.has(q.c.t)).map(q => A.netOf[q.a])), alone = (q) => !SKIP.has(q.c.t) && q.c.t !== 'VM' && use.get(A.netOf[q.a]) < 2 && !(q.c.t === 'OA' && q.i === 2 && tag.has(A.netOf[q.a]));   // 何もつながない出力に名前を付けただけなら知らせない
  const open = [...new Set(A.pins.filter(alone).map(q => q.c.id))];
  if (open.length) warn.push(`どこにもつながっていない端子があります：${open.join('、')}`);
  const lone = [...new Set(A.pins.filter(q => LABEL.has(q.c.t) && A.pins.some(o => alone(o) && A.netOf[o.a] === A.netOf[q.a])).map(q => q.c.p.name))]; if (lone.length) warn.push(`つなぐ相手のないラベルがあります：${lone.join('、')}`);
  warn.push(...touching(doc, A));
  for (const c of comps) { const n = A.pins.filter(q => q.c === c).map(q => A.netOf[q.a]); if (n.length === 2 && n[0] === n[1]) warn.push(`${c.id} の両端が短絡しています`); }
  return { A, els, nn, node, warn };
}

// 配線の枝ごとの電流を求める準備。1つの島ごとに、枝の抵抗を等しいとみなして電位を解く（輪になった配線でも決まる）
//   電流が行き先をもつのは端子・GND・ラベル。GND とラベルは残りの電流を引き受ける
export function wireFlow(A) {
  const isl = new Map();
  A.P.forEach((_, i) => { const k = A.island[i]; if (!isl.has(k)) isl.set(k, { p: [], e: [], sink: null }); isl.get(k).p.push(i); });
  A.edges.forEach((e, i) => isl.get(A.island[e.a]).e.push(i));
  for (const q of A.pins) if (SKIP.has(q.c.t)) { const s = isl.get(A.island[q.a]); if (s.sink == null || q.c.t === 'GND' && !s.gnd) { s.sink = q.a; s.gnd = q.c.t === 'GND'; } }   // GND を先に
  for (const s of isl.values()) {
    if (!s.e.length) continue;
    const ref = s.sink ?? s.p[0], ix = new Map(s.p.filter(i => i !== ref).map((i, k) => [i, k])), n = ix.size, M = Array.from({ length: n }, (_, i) => { const r = new Float64Array(2 * n); r[n + i] = 1; return r; });
    for (const ei of s.e) { const { a, b } = A.edges[ei], i = ix.get(a), j = ix.get(b); if (i != null) M[i][i]++; if (j != null) M[j][j]++; if (i != null && j != null) { M[i][j]--; M[j][i]--; } }
    for (let k = 0; k < n; k++) {
      let p = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
      [M[k], M[p]] = [M[p], M[k]]; const d = M[k][k]; for (let j = 0; j < 2 * n; j++) M[k][j] /= d;
      for (let i = 0; i < n; i++) if (i !== k && M[i][k]) { const f = M[i][k]; for (let j = k; j < 2 * n; j++) M[i][j] -= f * M[k][j]; }
    }
    s.inv = M.map(r => r.slice(n)); s.ix = ix; s.n = n;
  }
  // cur(部品ID, 端子番号) → 端子から部品へ流れこむ電流。戻り値：枝ごとの電流（a→b が正）
  return (cur) => {
    const out = new Float64Array(A.edges.length), inj = new Float64Array(A.P.length);
    for (const q of A.pins) if (!SKIP.has(q.c.t)) inj[q.a] -= cur(q.c.id, q.i) || 0;
    for (const s of isl.values()) {
      if (!s.inv) continue;
      const v = new Float64Array(s.n);
      for (const [p, i] of s.ix) if (inj[p]) for (let k = 0; k < s.n; k++) v[k] += s.inv[k][i] * inj[p];
      for (const ei of s.e) { const { a, b } = A.edges[ei]; out[ei] = (s.ix.has(a) ? v[s.ix.get(a)] : 0) - (s.ix.has(b) ? v[s.ix.get(b)] : 0); }
    }
    return out;
  };
}
