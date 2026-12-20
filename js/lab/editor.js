// 回路図エディタ：部品を置く・動かす・回す・つなぐ・消す・元に戻す。指・ペン・マウス・キーボードで使える
import { G, PARTS, CATS, boxOf, rot, pinPos, defaults } from './parts.js';
import { compSVG, wireSVG, bounds, staticSVG } from './draw.js';
import { analyzeNet, onSeg } from './net.js';
const clone = (d) => JSON.parse(JSON.stringify(d));
export const emptyDoc = () => ({ c: [], w: [] });

// 読みこんだ図を点検して整える（リンクや保存したファイルから来るので、形の合わないものは捨てる）
export function cleanDoc(d) {
  const out = emptyDoc(), ids = new Set(), I = (v) => Number.isInteger(v) && Math.abs(v) < 2000;
  for (const c of Array.isArray(d && d.c) ? d.c.slice(0, 400) : []) {
    if (!c || !PARTS[c.t] || !Object.prototype.hasOwnProperty.call(PARTS, c.t) || !I(c.x) || !I(c.y)) continue;
    const p = defaults(c.t);
    for (const q of PARTS[c.t].params) {
      const v = c.p && c.p[q.key]; if (v == null) continue;
      if (q.opts) { const o = q.opts.find(o => String(o[0]) === String(v)); if (o) p[q.key] = o[0]; } else if (q.text) p[q.key] = String(v).slice(0, 12) || q.def; else if (Number.isFinite(+v)) p[q.key] = Math.min(q.max, Math.max(q.min, +v));
    }
    let id = /^[A-Za-z][A-Za-z0-9_]{0,9}$/.test(c.id) ? c.id : null; if (!id || ids.has(id)) id = newId({ c: [...out.c] }, c.t);
    ids.add(id); out.c.push({ id, t: c.t, x: c.x, y: c.y, r: PARTS[c.t].fixed ? 0 : (c.r & 3) || 0, p });
  }
  for (const w of Array.isArray(d && d.w) ? d.w.slice(0, 1500) : []) if (Array.isArray(w) && w.length === 4 && w.every(I) && !(w[0] === w[2] && w[1] === w[3])) out.w.push(w.slice());
  return out;
}
export function newId(doc, t) { const pre = PARTS[t].pre, used = new Set(doc.c.map(c => c.id)); if (t === 'IN' || t === 'OUT') { const abc = t === 'IN' ? 'ABCDEFGH' : 'YZWVUTSR'; for (const x of abc) if (!used.has(x)) return x; } for (let i = 1; ; i++) if (!used.has(pre + i)) return pre + i; }

export class Editor {
  constructor(host, { doc, set, onChange = () => {}, onSelect = () => {}, onTap = () => false, onStatus = () => {} }) {
    Object.assign(this, { host, set, onChange, onSelect, onTap, onStatus });
    this.doc = clone(doc); this.sel = null; this.tool = 'select'; this.undoS = []; this.redoS = []; this.ptr = new Map(); this.view = { x: 0, y: 0, k: 1 };
    host.innerHTML = `<svg class="ed-svg" tabindex="0" role="application" aria-label="回路図エディタ。部品を選んで置き、端子からドラッグして配線します"><defs><pattern id="edgrid" width="${G}" height="${G}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="1" class="gd"/><circle cx="${G}" cy="0" r="1" class="gd"/><circle cx="0" cy="${G}" r="1" class="gd"/><circle cx="${G}" cy="${G}" r="1" class="gd"/></pattern></defs><g class="vp"><rect class="gridbg" x="-32000" y="-32000" width="64000" height="64000" fill="url(#edgrid)"/><g class="body-g"></g><g class="ghost"></g></g></svg><canvas class="ed-flow" aria-hidden="true"></canvas>`;
    this.svg = host.querySelector('svg'); this.vp = host.querySelector('.vp'); this.bodyG = host.querySelector('.body-g'); this.ghost = host.querySelector('.ghost'); this.cv = host.querySelector('canvas');
    this.ac = new AbortController(); const o = { signal: this.ac.signal };
    this.svg.addEventListener('pointerdown', (e) => this.down(e), o); this.svg.addEventListener('pointermove', (e) => this.move(e), o);
    for (const n of ['pointerup', 'pointercancel']) this.svg.addEventListener(n, (e) => this.up(e, n === 'pointercancel'), o);
    this.svg.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.offsetX, e.offsetY); }, { passive: false, signal: this.ac.signal });
    document.addEventListener('keydown', (e) => this.key(e), o);
    this.ro = new ResizeObserver(() => { const f = !this.W; this.size(); if (f) this.fit(); this.applyView(); }); this.ro.observe(host);
    this.size(); this.render(); this.fit();
  }
  destroy() { this.ac.abort(); this.ro.disconnect(); }
  size() { const r = this.host.getBoundingClientRect(), d = window.devicePixelRatio || 1; this.W = r.width; this.H = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.dpr = d; }
  applyView() { this.vp.setAttribute('transform', `translate(${this.view.x} ${this.view.y}) scale(${this.view.k})`); }
  zoomAt(f, px = this.W / 2, py = this.H / 2) { const v = this.view, k = Math.min(4, Math.max(0.25, v.k * f)); v.x = px - (px - v.x) * k / v.k; v.y = py - (py - v.y) * k / v.k; v.k = k; this.applyView(); }
  fit() { if (!this.W) return; const [a, b, c, d] = bounds(this.doc), w = (c - a + 2) * G, h = (d - b + 2) * G, k = Math.min(1.7, this.W / w, this.H / h); this.view = { k, x: this.W / 2 - (a + c) / 2 * G * k, y: this.H / 2 - (b + d) / 2 * G * k }; this.applyView(); }
  // ---------- 描画
  render() {
    const A = this.A = analyzeNet(this.doc), s = this.sel;
    this.bodyG.innerHTML = `<g class="wires">${this.doc.w.map((w, i) => wireSVG(w, i, s && s.w === i)).join('')}</g><g class="dots">${A.dots.map(([x, y]) => `<circle class="dot" cx="${x * G}" cy="${y * G}" r="3"/>`).join('')}</g><g class="comps">${this.doc.c.map(c => compSVG(c, { sel: !!s && s.id === c.id })).join('')}</g>`;
    this.wireEls = [...this.bodyG.querySelectorAll('.wire')]; this.compEls = new Map([...this.bodyG.querySelectorAll('.comp')].map(e => [e.dataset.id, e]));
    this.host.classList.toggle('is-empty', !this.doc.c.length);
  }
  // ---------- 変更と履歴
  mark() { this.undoS.push(JSON.stringify(this.doc)); if (this.undoS.length > 100) this.undoS.shift(); this.redoS = []; }
  changed(kind = 'shape') { this.tidy(); this.render(); this.onChange(this.doc, kind); this.onStatus(); }
  tidy() { const seen = new Set(); this.doc.w = this.doc.w.filter(w => { if (w[0] === w[2] && w[1] === w[3]) return false; const k = w[0] < w[2] || (w[0] === w[2] && w[1] < w[3]) ? w.join() : [w[2], w[3], w[0], w[1]].join(); if (seen.has(k)) return false; seen.add(k); return true; }); }
  load(doc, { keep = false } = {}) { if (keep) this.mark(); else { this.undoS = []; this.redoS = []; } this.doc = cleanDoc(doc); this.select(null); this.render(); this.fit(); this.onChange(this.doc, 'load'); this.onStatus(); }
  undo() { if (!this.undoS.length) return; this.redoS.push(JSON.stringify(this.doc)); this.doc = JSON.parse(this.undoS.pop()); this.select(null); this.render(); this.onChange(this.doc, 'shape'); this.onStatus(); }
  redo() { if (!this.redoS.length) return; this.undoS.push(JSON.stringify(this.doc)); this.doc = JSON.parse(this.redoS.pop()); this.select(null); this.render(); this.onChange(this.doc, 'shape'); this.onStatus(); }
  select(s) { this.sel = s; this.render(); this.onSelect(s && s.id ? this.comp(s.id) : null, s); this.onStatus(); }
  comp(id) { return this.doc.c.find(c => c.id === id) || null; }
  setTool(t) { this.tool = t; this.wstart = null; this.ghost.innerHTML = ''; this.host.dataset.tool = typeof t === 'string' ? t : 'place'; this.onStatus(); }
  setParam(id, key, v, commit = true) { const c = this.comp(id); if (!c) return; if (commit) this.mark(); c.p[key] = v; const el = this.compEls.get(id), q = PARTS[c.t].params.find(q => q.key === key); if (el) { el.outerHTML = compSVG(c, { sel: !!this.sel && this.sel.id === id }); this.compEls.set(id, this.bodyG.querySelector(`.comp[data-id="${CSS.escape(id)}"]`)); } this.onChange(this.doc, q && (q.text || PARTS[c.t].logic && key === 'n') ? 'shape' : 'param', c, key); if (q && (q.text || key === 'n' && PARTS[c.t].logic)) this.render(); }
  rotateSel() { const c = this.sel && this.sel.id && this.comp(this.sel.id); if (!c || PARTS[c.t].fixed) return; this.mark(); const a = pinPos(c); c.r = ((c.r || 0) + 1) & 3; this.follow(a, pinPos(c), c); this.changed(); }
  removeSel() { const s = this.sel; if (!s) return; this.mark(); if (s.id) this.doc.c = this.doc.c.filter(c => c.id !== s.id); else this.doc.w.splice(s.w, 1); this.sel = null; this.changed(); this.onSelect(null, null); }
  duplicate() { const c = this.sel && this.sel.id && this.comp(this.sel.id); if (!c) return; this.mark(); const n = { ...clone(c), id: newId(this.doc, c.t), x: c.x + 2, y: c.y + 2 }; this.doc.c.push(n); this.sel = { id: n.id }; this.changed(); this.onSelect(n, this.sel); }
  clear() { if (!this.doc.c.length && !this.doc.w.length) return; this.mark(); this.doc = emptyDoc(); this.sel = null; this.changed(); this.onSelect(null, null); }
  place(t, x, y) {
    this.mark(); const c = { id: newId(this.doc, t), t, x, y, r: t === 'GND' || t === 'VCC' || PARTS[t].fixed ? 0 : this.placeR || 0, p: defaults(t) };
    this.doc.c.push(c); this.cut(c); this.sel = { id: c.id }; this.changed(); this.onSelect(c, this.sel); return c;
  }
  // 2端子の部品を配線の上に置いたら、部品の下の配線を切る（直列に入る）
  cut(c) {
    const p = pinPos(c); if (p.length !== 2) return;
    const i = this.doc.w.findIndex(w => onSeg(...p[0], w) && onSeg(...p[1], w)); if (i < 0) return;
    const w = this.doc.w[i], d = (q) => Math.hypot(q[0] - w[0], q[1] - w[1]), [a, b] = d(p[0]) < d(p[1]) ? p : [p[1], p[0]];
    this.doc.w.splice(i, 1, [w[0], w[1], ...a], [...b, w[2], w[3]]);
  }
  // 部品の端子が動いたとき、そこにつながっていた配線の端も動かす（斜めになったら直角に折る）
  follow(from, to, c) {
    const others = new Set(this.doc.c.filter(o => o !== c).flatMap(o => pinPos(o).map(p => p.join())));
    const add = [];
    from.forEach((a, k) => {
      const b = to[k]; if (a.join() === b.join()) return;
      const ws = this.doc.w.filter(w => (w[0] === a[0] && w[1] === a[1]) || (w[2] === a[0] && w[3] === a[1]));
      if (others.has(a.join())) { add.push(...route(a, b)); return; }
      for (const w of ws) {
        const s = w[0] === a[0] && w[1] === a[1] ? 0 : 2, hz = w[1] === w[3];
        w[s] = b[0]; w[s + 1] = b[1];
        if (w[0] !== w[2] && w[1] !== w[3]) { const o = [w[2 - s], w[3 - s]], m = hz ? [b[0], o[1]] : [o[0], b[1]]; w[s] = m[0]; w[s + 1] = m[1]; add.push([...m, ...b]); }
      }
    });
    this.doc.w.push(...add);
  }
  // ---------- 操作
  pos(e) { const r = this.svg.getBoundingClientRect(); return [(e.clientX - r.left - this.view.x) / this.view.k / G, (e.clientY - r.top - this.view.y) / this.view.k / G]; }
  hit([x, y], touch) {
    const tol = (touch ? 13 : 8) / this.view.k / G;
    let best = null;
    for (const c of this.doc.c) pinPos(c).forEach(([px, py], i) => { const d = Math.hypot(px - x, py - y); if (d < tol && (!best || d < best.d)) best = { d, pin: [px, py], i, c }; });
    if (best) return best;
    for (let k = this.doc.c.length - 1; k >= 0; k--) { const c = this.doc.c[k], b = boxOf(c), [lx, ly] = rot([x - c.x, y - c.y], (4 - (c.r || 0)) & 3); if (lx >= b[0] - 0.2 && lx <= b[2] + 0.2 && ly >= b[1] - 0.3 && ly <= b[3] + 0.3) return { c }; }
    let w = null;
    this.doc.w.forEach((s, i) => { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.min(1, Math.max(0, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(s[0] + t * dx - x, s[1] + t * dy - y); if (d < tol && (!w || d < w.d)) w = { d, w: i }; });
    return w;
  }
  down(e) {
    if (e.button > 1) return;
    this.svg.focus({ preventScroll: true });
    this.svg.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (this.ptr.size === 2) { if (this.drag && this.drag.kind === 'move' && this.drag.moved) { this.doc = JSON.parse(this.undoS.pop()); this.render(); } this.drag = { kind: 'pinch' }; this.ghost.innerHTML = ''; return; }
    const p = this.pos(e), g = p.map(Math.round), h = this.hit(p, e.pointerType === 'touch');
    const d = this.drag = { kind: 'pan', p0: p, s0: [e.offsetX, e.offsetY], v0: { ...this.view }, h, moved: false };
    if (e.button === 1) return;
    if (this.tool === 'wire') { d.kind = 'wire'; d.a = this.wstart || (h && h.pin) || g; return; }
    if (this.tool === 'del' || typeof this.tool === 'object') { d.kind = 'tap'; return; }
    if (h && h.pin) { d.kind = 'wire'; d.a = h.pin; d.fromPin = true; return; }
    if (h && h.c) { d.kind = 'move'; d.c = h.c; d.o = [h.c.x, h.c.y]; d.base = JSON.stringify(this.doc); }
  }
  move(e) {
    if (typeof this.tool === 'object' && !this.ptr.size && e.pointerType !== 'touch') { const [x, y] = this.pos(e).map(Math.round); this.ghost.innerHTML = compSVG({ id: '', t: this.tool.place, x, y, r: PARTS[this.tool.place].fixed || ['GND', 'VCC'].includes(this.tool.place) ? 0 : this.placeR || 0, p: defaults(this.tool.place) }, { label: false }); return; }
    if (this.wstart && !this.ptr.size) { this.ghostWire(this.wstart, this.pos(e).map(Math.round)); return; }
    if (!this.ptr.has(e.pointerId) || !this.drag) return;
    const prev = [...this.ptr.values()].map(a => a.slice()); this.ptr.set(e.pointerId, [e.offsetX, e.offsetY]);
    const d = this.drag;
    if (d.kind === 'pinch') {
      if (this.ptr.size < 2) return;
      const now = [...this.ptr.values()], c = (q) => [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], l = (q) => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1;
      const c0 = c(prev), c1 = c(now); this.view.x += c1[0] - c0[0]; this.view.y += c1[1] - c0[1]; this.zoomAt(l(now) / l(prev), ...c1); return;
    }
    if (!d.moved && Math.hypot(e.offsetX - d.s0[0], e.offsetY - d.s0[1]) < (e.pointerType === 'touch' ? 8 : 4)) return;
    const first = !d.moved; d.moved = true;
    const p = this.pos(e), g = p.map(Math.round);
    if (d.kind === 'pan' || d.kind === 'tap') { this.view.x = d.v0.x + e.offsetX - d.s0[0]; this.view.y = d.v0.y + e.offsetY - d.s0[1]; this.applyView(); return; }
    if (d.kind === 'wire') { if (first) d.hz = Math.abs(p[0] - d.p0[0]) >= Math.abs(p[1] - d.p0[1]); const s = this.snap(p) || g; this.ghostWire(d.a, s, d.hz); d.b = s; return; }
    if (d.kind === 'move') {
      if (first) { this.undoS.push(d.base); this.redoS = []; if (!this.sel || this.sel.id !== d.c.id) this.sel = { id: d.c.id }; }
      const x = d.o[0] + Math.round(p[0] - d.p0[0]), y = d.o[1] + Math.round(p[1] - d.p0[1]);
      const c = this.comp(d.c.id); if (c.x === x && c.y === y) return;
      this.doc = JSON.parse(d.base); const n = this.comp(d.c.id), a = pinPos(n); n.x = x; n.y = y; this.follow(a, pinPos(n), n); this.tidy(); this.render();
    }
  }
  snap(p) { let b = null; for (const c of this.doc.c) for (const q of pinPos(c)) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < 0.9 && (!b || d < b.d)) b = { d, q }; } return b && b.q; }
  ghostWire(a, b, hz = true) { this.ghost.innerHTML = route(a, b, hz).map(w => wireSVG(w, -1)).join('') + `<circle class="pinmark" cx="${b[0] * G}" cy="${b[1] * G}" r="4"/>`; }
  up(e, cancel) {
    if (!this.ptr.delete(e.pointerId)) return;
    const d = this.drag; if (this.ptr.size) return; this.drag = null;
    if (!d || d.kind === 'pinch') return;
    if (cancel) { this.ghost.innerHTML = ''; if (d.kind === 'move' && d.moved) { this.doc = JSON.parse(this.undoS.pop()); this.render(); } return; }
    const g = this.pos(e).map(Math.round);
    if (d.kind === 'wire') {
      this.ghost.innerHTML = '';
      if (d.moved && d.b) { const r = route(d.a, d.b, d.hz); this.wstart = null; if (r.length) { this.mark(); this.doc.w.push(...r); this.changed(); } return; }
      if (this.tool === 'wire') {   // 始点と終点を順にタップしてもつなげる
        const q = (d.h && d.h.pin) || g;
        if (this.wstart) { const r = route(this.wstart, q, true); this.wstart = null; if (r.length) { this.mark(); this.doc.w.push(...r); this.changed(); } } else { this.wstart = q; this.ghostWire(q, q); this.onStatus(); }
        return;
      }
    }
    if (d.kind === 'move' && d.moved) { const c = this.comp(d.c.id); this.cut(c); this.changed(); this.onSelect(c, this.sel); return; }
    if (d.moved) return;
    if (typeof this.tool === 'object') { const t = this.tool.place; this.ghost.innerHTML = ''; this.place(t, ...g); if (!e.shiftKey) this.setTool('select'); return; }
    const h = d.h;
    if (this.tool === 'del') { if (h) { this.sel = h.c ? { id: h.c.id } : { w: h.w }; this.removeSel(); } return; }
    if (h && h.c) { this.onTap(h.c); this.select({ id: h.c.id }); } else if (h && h.w != null) this.select({ w: h.w }); else this.select(null);
  }
  key(e) {
    if (!this.host.isConnected || e.target.closest && e.target.closest('input, textarea, select, [contenteditable]') || document.body.classList.contains('sheet-open') && !this.host.closest('.gsheet')) return;
    const a = document.activeElement; if (a && a !== document.body && a !== this.svg && a.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    const m = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); let done = true;
    if (m && k === 'z') e.shiftKey ? this.redo() : this.undo(); else if (m && k === 'y') this.redo(); else if (m && k === 'd') this.duplicate();
    else if (m || e.altKey) done = false;
    else if (k === 'delete' || k === 'backspace') this.sel ? this.removeSel() : (done = false);
    else if (k === 'r') { if (typeof this.tool === 'object') this.placeR = ((this.placeR || 0) + 1) & 3; else this.rotateSel(); }
    else if (k === 'w') this.setTool('wire'); else if (k === 'escape') { if (this.tool !== 'select') this.setTool('select'); else if (this.sel) this.select(null); else done = false; }
    else if (k.startsWith('arrow') && this.sel && this.sel.id && a === this.svg) { const c = this.comp(this.sel.id); this.mark(); const o = pinPos(c); c.x += k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0; c.y += k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0; this.follow(o, pinPos(c), c); this.changed(); }
    else done = false;
    if (done) e.preventDefault();
  }
  // ---------- 動いているあいだの表示：wireColor(枝の節点) → 色、glow(部品) → 0〜1
  paintWires(color) { const A = this.A; this.doc.w.forEach((w, i) => { const a = A.at(w[0], w[1]); if (a != null && this.wireEls[i]) this.wireEls[i].style.stroke = color ? color(A.netOf[a]) : ''; }); }
  // 電流の粒：枝ごとの電流 flow と、粒の位置 phase（px）
  paintFlow(edges, comps, imax) {
    const g = this.cv.getContext('2d'), d = this.dpr; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.cv.width, this.cv.height);
    if (!edges) return;
    const { x, y, k } = this.view; g.setTransform(d * k, 0, 0, d * k, d * x, d * y);
    g.fillStyle = getComputedStyle(this.host).getPropertyValue('--flow') || '#ffb84d';
    const seg = (x0, y0, x1, y1, ph) => { const L = Math.hypot(x1 - x0, y1 - y0); if (!L) return; for (let s = ((ph % 16) + 16) % 16; s < L; s += 16) { g.beginPath(); g.arc(x0 + (x1 - x0) * s / L, y0 + (y1 - y0) * s / L, 2.1, 0, 7); g.fill(); } };
    for (const e of edges) if (Math.abs(e.i) > imax * 1e-3) seg(e.x0 * G, e.y0 * G, e.x1 * G, e.y1 * G, e.ph);
    for (const e of comps) if (Math.abs(e.i) > imax * 1e-3) seg(e.x0 * G, e.y0 * G, e.x1 * G, e.y1 * G, e.ph);
  }
  exportSVG() {
    const css = '.wire,.sym-g path,.sym-g rect,.sym-g circle{fill:none;stroke:#1b2a2e;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.sym-g .fill,.dot{fill:#1b2a2e;stroke:#1b2a2e}.sym-g .body{fill:#fff}.sym-g .thick{stroke-width:3}.sym-g .glow{display:none}text{font:11px sans-serif;fill:#1b2a2e;stroke:none}.sym{font-size:13px;text-anchor:middle}.pin{font-size:10px}.ttl{font-size:10px;text-anchor:middle}';
    return staticSVG(this.doc).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/(<svg[^>]*>)/, `$1<style>${css}</style>`);
  }
}
// 直角に折れる配線。hz：先に横へ
export function route(a, b, hz = true) {
  if (a[0] === b[0] && a[1] === b[1]) return [];
  if (a[0] === b[0] || a[1] === b[1]) return [[...a, ...b]];
  const m = hz ? [b[0], a[1]] : [a[0], b[1]]; return [[...a, ...m], [...m, ...b]];
}
// 部品のパレット
export function paletteHTML(cats) {
  return cats.map(k => `<div class="pal-g" role="group" aria-label="${CATS[k]}"><span class="pal-h">${CATS[k]}</span><div class="pal-l">${Object.entries(PARTS).filter(([, d]) => d.cat === k).map(([t, d]) => { const c = { id: '', t, x: 0, y: 0, p: defaults(t) }, b = boxOf(c), m = 5; return `<button type="button" class="pal" data-t="${t}" title="${d.name}"><svg viewBox="${b[0] * G - m} ${b[1] * G - m} ${(b[2] - b[0]) * G + 2 * m} ${(b[3] - b[1]) * G + 2 * m}" aria-hidden="true">${compSVG(c, { label: false })}</svg><span>${d.name.replace(/（.*/, '').replace('トランジスタ', 'Tr').replace('フリップフロップ', 'FF')}</span></button>`; }).join('')}</div></div>`).join('');
}
