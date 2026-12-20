// 回路図の描画（SVG の文字列を作る）。問題文の図とエディタで同じものを使う
import { G, PARTS, boxOf, pinPos, rot, pinsOf } from './parts.js';
import { fmtVal } from './units.js';
import { analyzeNet } from './net.js';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function valueText(c) {
  const d = PARTS[c.t], p = c.p;
  if (c.val != null) return c.val;                       // 問題の図で、文字（R や C）を出したいとき
  if (!d.val) return '';
  if (typeof d.val === 'function') return d.val(p);
  if (d.val === 'src') {
    const u = c.t === 'V' ? 'V' : 'A';
    if (!p.w || p.w === 'dc') return fmtVal(p.v, u);
    if (p.w === 'step') return `0→${fmtVal(p.v, u)}`;
    return `${fmtVal(p.a, u)} ${fmtVal(p.f, 'Hz')}`;
  }
  if (d.val === 'name') return p.name;
  const q = d.params.find(x => x.key === d.val);
  return fmtVal(p[d.val], q.unit);
}
// 記号の中の class="up" は、部品を回しても正立させる
const upright = (s, r) => (r ? s.replace(/class="up/g, `transform="rotate(${-90 * r})" class="up`) : s);
export function compSVG(c, { label = true, sel = false } = {}) {
  const d = PARTS[c.t], r = c.r || 0, b = boxOf(c);
  const cs = [[b[0], b[1]], [b[2], b[3]]].map(p => rot(p, r));
  const x0 = Math.min(cs[0][0], cs[1][0]), x1 = Math.max(cs[0][0], cs[1][0]), y0 = Math.min(cs[0][1], cs[1][1]), y1 = Math.max(cs[0][1], cs[1][1]);
  let t = '';
  const id = d.hideId ? '' : c.lab ?? c.id, v = valueText(c);
  if (label && (id || v)) {
    const idS = id ? `<tspan class="cid">${esc(id)}</tspan>` : '', vS = v ? `<tspan class="cval">${esc(v)}</tspan>` : '';
    const two = pinsOf(c).length === 2 && !d.logic;
    if (c.t === 'VCC' || c.t === 'LB' || c.t === 'LB2') t = `<text x="${c.t === 'VCC' ? 0 : 7}" y="${c.t === 'VCC' ? (r === 2 ? 30 : -20) : -6}" text-anchor="${c.t === 'VCC' ? 'middle' : 'start'}"><tspan class="cval">${esc(v)}</tspan></text>`;
    else if (two && r % 2) t = `<text x="${x1 * G + 4}" y="${v && id ? -2 : 4}">${idS}</text>${v ? `<text x="${x1 * G + 4}" y="${id ? 12 : 4}">${vS}</text>` : ''}`;
    else if (['NPN', 'PNP', 'NMOS', 'PMOS'].includes(c.t) && r === 0) t = `<text x="${26}" y="4">${idS}</text>`;
    else if (c.t === 'OA') t = `<text x="-4" y="4" text-anchor="middle">${idS}</text>`;
    else if (c.t === 'IN' || c.t === 'CLK') t = `<text x="${x0 * G}" y="4" text-anchor="end">${idS}</text>`;
    else t = `<text x="${(x0 + x1) / 2 * G}" y="${y0 * G - 4}" text-anchor="middle">${idS}${id && v ? ' ' : ''}${vS}</text>`;
  }
  const pins = sel ? pinsOf(c).map(p => { const [x, y] = rot(p, r); return `<circle class="pinmark" cx="${x * G}" cy="${y * G}" r="3.5"/>`; }).join('') : '';
  return `<g class="comp${sel ? ' sel' : ''}" data-id="${esc(c.id)}" transform="translate(${c.x * G} ${c.y * G})">${sel ? `<rect class="selbox" x="${x0 * G - 5}" y="${y0 * G - 5}" width="${(x1 - x0) * G + 10}" height="${(y1 - y0) * G + 10}" rx="5"/>` : ''}<g class="sym-g" transform="${r ? `rotate(${90 * r})` : ''}">${upright(d.sym(c.p), r)}</g>${t}${pins}</g>`;
}
export const wireSVG = (w, i, sel) => `<line class="wire${sel ? ' sel' : ''}" data-w="${i}" x1="${w[0] * G}" y1="${w[1] * G}" x2="${w[2] * G}" y2="${w[3] * G}"/>`;
export function bounds(doc) {
  let a = [1e9, 1e9, -1e9, -1e9];
  const add = (x, y) => { a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; };
  for (const c of doc.c) {
    const b = boxOf(c); for (const p of [[b[0], b[1]], [b[2], b[3]]]) { const [x, y] = rot(p, c.r || 0); add(c.x + x, c.y + y); }
    for (const [x, y] of pinPos(c)) add(x, y);
    const len = (String(c.lab ?? c.id).length + String(valueText(c)).length) * 0.42;
    if (pinsOf(c).length === 2 && (c.r || 0) % 2) add(c.x + 1 + Math.max(String(c.lab ?? c.id).length, String(valueText(c)).length) * 0.5, c.y); else if (c.t === 'IN' || c.t === 'CLK') add(c.x - 2 - c.id.length * 0.6, c.y); else if (!['GND'].includes(c.t)) { add(c.x - len / 2, c.y - 1.8); add(c.x + len / 2, c.y); }
  }
  for (const w of doc.w) { add(w[0], w[1]); add(w[2], w[3]); }
  return a[0] > a[2] ? [0, 0, 20, 12] : a;
}
export function docSVG(doc, opt = {}) {
  const A = analyzeNet(doc);
  return `<g class="wires">${doc.w.map((w, i) => wireSVG(w, i)).join('')}</g><g class="dots">${A.dots.map(([x, y]) => `<circle class="dot" cx="${x * G}" cy="${y * G}" r="3"/>`).join('')}</g><g class="comps">${doc.c.map(c => compSVG(c, opt)).join('')}</g>`;
}
// 問題文・一覧に置く、動かない図
export function staticSVG(doc, { title = '回路図', scale = 1 } = {}) {
  const [x0, y0, x1, y1] = bounds(doc), m = 0.8, w = (x1 - x0 + 2 * m) * G, h = (y1 - y0 + 2 * m) * G;
  return `<svg class="cir-svg" role="img" aria-label="${esc(title)}" viewBox="${(x0 - m) * G} ${(y0 - m) * G} ${w} ${h}" style="width:${Math.round(w * scale)}px">${docSVG(doc)}</svg>`;
}
