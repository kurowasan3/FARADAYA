// 波形（オシロスコープ）・ボード線図・特性曲線を描く canvas
import { fmtSI, nice125 } from './units.js';
export const CH = ['#ffd23f', '#3fd0ff', '#ff6fd0', '#6bea7a'];   // CH1〜CH4（暗い画面の上の色）
export class Canvas {
  constructor(host, label) { this.host = host; host.innerHTML = `<canvas role="img" aria-label="${label}"></canvas>`; this.cv = host.firstChild; this.g = this.cv.getContext('2d'); this.ro = new ResizeObserver(() => { this.size(); this.draw(); }); this.ro.observe(host); this.cursor = null; this.size();
    const mv = (e) => { const r = this.cv.getBoundingClientRect(); this.cursor = [e.clientX - r.left, e.clientY - r.top]; this.draw(); };
    this.cv.addEventListener('pointermove', mv); this.cv.addEventListener('pointerdown', mv); this.cv.addEventListener('pointerleave', () => { this.cursor = null; this.draw(); }); }
  destroy() { this.ro.disconnect(); }
  size() { const r = this.host.getBoundingClientRect(), d = window.devicePixelRatio || 1; this.W = r.width; this.H = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.d = d; }
  begin() { const g = this.g; g.setTransform(this.d, 0, 0, this.d, 0, 0); g.fillStyle = '#0a1a1d'; g.fillRect(0, 0, this.W, this.H); g.font = '11px ui-monospace, Menlo, monospace'; g.textBaseline = 'alphabetic'; return g; }
  text(s, x, y, c = '#9fb9bd', al = 'left') { const g = this.g; g.fillStyle = c; g.textAlign = al; g.fillText(s, x, y); }
  box(lines, x, y) { const g = this.g, w = Math.max(...lines.map(l => g.measureText(l[0]).width)) + 14, h = lines.length * 15 + 8; x = Math.min(x + 10, this.W - w - 4); y = Math.min(Math.max(4, y - h / 2), this.H - h - 4); g.fillStyle = 'rgb(4 14 16 / .88)'; g.strokeStyle = '#31525a'; g.lineWidth = 1; g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill(); g.stroke(); lines.forEach((l, i) => this.text(l[0], x + 7, y + 15 + i * 15, l[1] || '#dcebed')); }
}

// 1-2-5 の目盛りで見やすい範囲に
export const autoScale = (lo, hi, div = 8) => { if (!(hi > lo)) { const m = Math.abs(lo) || 1; lo -= m / 2; hi += m / 2; } const per = nice125((hi - lo) / (div - 1)); const mid = Math.round((hi + lo) / 2 / per) * per; return { per, mid }; };

export class Scope extends Canvas {
  constructor(host) { super(host, 'オシロスコープの波形'); this.ch = []; this.t = []; this.win = 0.01; this.mode = 'yt'; this.trig = true; this.frozen = false; }
  // ch: [{ name, unit, y: [], per, mid, auto }]
  setData(t, ch) { this.t = t; this.ch = ch; }
  // 表示する区間 [t0, t0+win] の始まり。トリガ：CH1 が平均を下から上へ横切る、いちばん新しい点
  startT() {
    const { t, ch, win } = this, end = t[t.length - 1] ?? 0; if (end <= win) return 0;
    if (this.trig && ch[0] && ch[0].y.length > 10) {
      const y = ch[0].y; let lo = Infinity, hi = -Infinity; const i0 = this.idx(end - 2 * win);
      for (let i = i0; i < y.length; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; }
      const lv = (lo + hi) / 2;
      if (hi - lo > 1e-9 * (1 + Math.abs(hi))) for (let i = this.idx(end - win); i > Math.max(1, i0); i--) if (y[i - 1] < lv && y[i] >= lv) return t[i - 1] + (t[i] - t[i - 1]) * (lv - y[i - 1]) / (y[i] - y[i - 1]);
    }
    return end - win;
  }
  idx(x) { const t = this.t; let a = 0, b = t.length - 1; while (a < b) { const m = (a + b) >> 1; if (t[m] < x) a = m + 1; else b = m; } return a; }
  range(i0, i1, y) { let lo = Infinity, hi = -Infinity; for (let i = i0; i <= i1; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; } return [lo, hi]; }
  draw() {
    if (!this.W) return; const g = this.begin(), { W, H, t, ch, win } = this, top = 4, bot = H - 18, h = bot - top, X0 = 4, w = W - 8;
    const t0 = this.t0 = this.startT(), i0 = Math.max(0, this.idx(t0) - 1), i1 = Math.min(t.length - 1, this.idx(t0 + win) + 1);
    for (const c of ch) if (c.auto !== false && c.y.length) { // 表示の範囲から自動で（小さな揺れで目盛りが変わらないように余裕を見る）
      const [lo, hi] = this.range(i0, i1, c.y); const span = c.per * 8, want = autoScale(Math.min(0, lo), Math.max(0, hi));
      if (!c.per || hi > c.mid + span / 2 || lo < c.mid - span / 2 || want.per < c.per / 2.4) Object.assign(c, want);
    }
    g.strokeStyle = '#17353b'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i <= 10; i++) { const x = Math.round(X0 + w * i / 10) + .5; g.moveTo(x, top); g.lineTo(x, bot); } for (let i = 0; i <= 8; i++) { const y = Math.round(top + h * i / 8) + .5; g.moveTo(X0, y); g.lineTo(X0 + w, y); } g.stroke();
    g.strokeStyle = '#2b5962'; g.beginPath(); g.moveTo(X0, top + h / 2 + .5); g.lineTo(X0 + w, top + h / 2 + .5); g.moveTo(X0 + w / 2 + .5, top); g.lineTo(X0 + w / 2 + .5, bot); g.stroke();
    if (!ch.length) { this.text('部品を選んで「オシロに表示」を押すと、波形が出ます', W / 2, H / 2 - 6, '#9fb9bd', 'center'); return; }
    const py = (c, v) => top + h / 2 - (v - c.mid) / c.per * h / 8;
    g.save(); g.beginPath(); g.rect(X0, top, w, h); g.clip();
    if (this.mode === 'xy' && ch.length > 1) {
      const a = ch[0], b = ch[1]; g.strokeStyle = CH[0]; g.lineWidth = 1.8; g.lineJoin = 'round'; g.beginPath();
      for (let i = i0; i <= i1; i++) { const x = X0 + w / 2 + (a.y[i] - a.mid) / a.per * w / 10, y = py(b, b.y[i]); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); g.restore();
      this.text(`X: ${a.name} ${fmtSI(a.per, a.unit)}/div   Y: ${b.name} ${fmtSI(b.per, b.unit)}/div`, X0, H - 5); return;
    }
    ch.forEach((c, k) => { g.strokeStyle = CH[k]; g.lineWidth = 1.8; g.lineJoin = 'round'; g.beginPath(); for (let i = i0; i <= i1; i++) { const x = X0 + (t[i] - t0) / win * w, y = py(c, c.y[i]); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); });
    g.restore();
    ch.forEach((c, k) => { const y = py(c, 0); if (y > top && y < bot) { g.fillStyle = CH[k]; g.beginPath(); g.moveTo(X0, y - 4 + k); g.lineTo(X0 + 7, y + k); g.lineTo(X0, y + 4 + k); g.fill(); } });
    this.text(`${fmtSI(win / 10, 's')}/div`, W - 5, H - 5, '#9fb9bd', 'right'); this.text(`t = ${fmtSI(t0, 's')} 〜`, 5, H - 5);
    if (this.cursor && t.length) { const x = Math.min(X0 + w, Math.max(X0, this.cursor[0])), tt = t0 + (x - X0) / w * win, i = Math.min(t.length - 1, this.idx(tt)); g.strokeStyle = '#86a7ad'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); g.setLineDash([]); this.box([[`t = ${fmtSI(tt, 's')}`], ...ch.map((c, k) => [`${c.name} ${fmtSI(c.y[i], c.unit)}`, CH[k]])], x, this.cursor[1]); }
  }
  // 画面に出ている区間の測定値
  measure(c) {
    const t0 = this.t0 || 0, i0 = this.idx(t0), i1 = Math.min(this.t.length - 1, this.idx(t0 + this.win)); if (i1 - i0 < 3) return null;
    const { t } = this, y = c.y, [lo, hi] = this.range(i0, i1, y), lv = (lo + hi) / 2, up = [];
    if (hi - lo > 1e-9 * (1 + Math.abs(hi))) for (let i = i0 + 1; i <= i1; i++) if (y[i - 1] < lv && y[i] >= lv) up.push([i, t[i - 1] + (t[i] - t[i - 1]) * (lv - y[i - 1]) / (y[i] - y[i - 1])]);
    // 整数周期があれば、その区間で平均・実効値を出す
    const a = up.length > 1 ? up[0][0] : i0, b = up.length > 1 ? up[up.length - 1][0] : i1; let s = 0, q = 0, T = 0;
    for (let i = a + 1; i <= b; i++) { const dt = t[i] - t[i - 1]; s += (y[i] + y[i - 1]) / 2 * dt; q += (y[i] ** 2 + y[i - 1] ** 2) / 2 * dt; T += dt; }
    return { lo, hi, pp: hi - lo, mean: s / T, rms: Math.sqrt(q / T), f: up.length > 1 ? (up.length - 1) / (up[up.length - 1][1] - up[0][1]) : null };
  }
}

// 折れ線のグラフ。panes: [{ y:{label,unit,db}, series:[{ name, y:[], color }], lo, hi }]、x は共通（logX なら対数）
export class LinePlot extends Canvas {
  constructor(host, label) { super(host, label); this.panes = []; this.x = []; this.marks = []; }
  set(o) { Object.assign(this, { logX: false, logY: false, marks: [], xUnit: '', xName: '' }, o); this.draw(); }
  draw() {
    if (!this.W) return; const g = this.begin(), { W, H, x, panes } = this; if (!x.length || !panes.length) { this.text(this.empty || 'まだ結果がありません', W / 2, H / 2, '#9fb9bd', 'center'); return; }
    const L = 58, R = 12, B = 22, gap = 10, ph = (H - B - 6 - gap * (panes.length - 1)) / panes.length;
    const lx = this.logX ? Math.log10 : (v) => v, a = lx(x[0]), b = lx(x[x.length - 1]), px = (v) => L + (lx(v) - a) / (b - a || 1) * (W - L - R);
    const xt = []; if (this.logX) for (let e = Math.ceil(a - 1e-9); e <= b + 1e-9; e++) xt.push(10 ** e); else { const s = nice125((b - a) / Math.max(3, Math.floor((W - L) / 90))); for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) xt.push(Math.abs(v) < s * 1e-9 ? 0 : v); }
    this.geo = [];
    panes.forEach((p, k) => {
      const y0 = 6 + k * (ph + gap); let lo = Infinity, hi = -Infinity;
      for (const s of p.series) for (const v of s.y) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (!(hi >= lo)) { lo = 0; hi = 1; } if (p.lo != null) lo = Math.min(p.lo, lo); if (p.hi != null) hi = Math.max(p.hi, hi); if (p.min != null) lo = Math.max(lo, p.min); if (hi - lo < 1e-12 * (1 + Math.abs(hi))) { const m = Math.abs(hi) || 1; lo -= m / 2; hi += m / 2; }
      const st = p.step && (hi - lo) / p.step <= 9 && (hi - lo) / p.step >= 2 ? p.step : nice125((hi - lo) / Math.max(2, Math.floor(ph / 34))); lo = Math.floor(lo / st + 1e-6) * st; hi = Math.ceil(hi / st - 1e-6) * st;
      const py = (v) => y0 + ph - (v - lo) / (hi - lo) * ph;
      g.lineWidth = 1; g.strokeStyle = '#17353b'; g.beginPath(); if (this.logX) for (let e = Math.floor(a); e < b; e++) for (let m = 2; m < 10; m++) { const v = m * 10 ** e; if (v > x[0] && v < x[x.length - 1]) { const q = Math.round(px(v)) + .5; g.moveTo(q, y0); g.lineTo(q, y0 + ph); } } g.globalAlpha = .6; g.stroke(); g.globalAlpha = 1;
      g.strokeStyle = '#25474f'; g.beginPath(); for (const v of xt) { const q = Math.round(px(v)) + .5; g.moveTo(q, y0); g.lineTo(q, y0 + ph); } for (let v = lo; v <= hi + st / 2; v += st) { const q = Math.round(py(v)) + .5; g.moveTo(L, q); g.lineTo(W - R, q); } g.stroke();
      for (let v = lo; v <= hi + st / 2; v += st) this.text(p.plain ? String(+(Math.abs(v) < st * 1e-6 ? 0 : v).toPrecision(5)).replace('-', '−') : fmtSI(Math.abs(v) < st * 1e-6 ? 0 : v, p.unit || ''), L - 6, py(v) + 4, '#9fb9bd', 'right');
      g.save(); g.beginPath(); g.rect(L, y0, W - L - R, ph); g.clip();
      for (const s of p.series) { g.strokeStyle = s.color; g.lineWidth = 2; g.lineJoin = 'round'; if (s.dash) g.setLineDash([6, 5]); g.beginPath(); let on = false; s.y.forEach((v, i) => { if (!Number.isFinite(v)) { on = false; return; } const X = px(x[i]), Y = py(v); on ? g.lineTo(X, Y) : g.moveTo(X, Y); on = true; }); g.stroke(); g.setLineDash([]); }
      g.restore(); this.text(p.label, L + 6, y0 + 13, '#dcebed'); this.geo.push({ y0, ph, py, p });
    });
    for (const v of xt) this.text(this.xPlain ? String(+v.toPrecision(4)).replace('-', '−') : fmtSI(v, this.xUnit), px(v), H - 7, '#9fb9bd', 'center');
    for (const [i, m] of this.marks.entries()) { const q = Math.round(px(m.x)) + .5; g.strokeStyle = m.color || '#ff9b6b'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(q, 6); g.lineTo(q, H - B); g.stroke(); g.setLineDash([]); this.text(m.label, Math.min(q + 4, W - R - g.measureText(m.label).width), H - B - 6 - 14 * i, m.color || '#ff9b6b'); }
    if (this.cursor && this.cursor[0] > L) {
      const X = Math.min(W - R, this.cursor[0]); let i = 0, best = Infinity; x.forEach((v, j) => { const d = Math.abs(px(v) - X); if (d < best) { best = d; i = j; } });
      g.strokeStyle = '#86a7ad'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(px(x[i]), 6); g.lineTo(px(x[i]), H - B); g.stroke(); g.setLineDash([]);
      const ls = [[`${this.xName} ${fmtSI(x[i], this.xUnit)}`]]; for (const { p } of this.geo) for (const s of p.series.filter(s => !s.dash).slice(0, 6)) ls.push([`${s.name} ${p.plain ? (Number.isFinite(s.y[i]) ? s.y[i].toFixed(2).replace('-', '−') : '—') + (p.unit || '') : fmtSI(s.y[i], p.unit || '')}`, s.color]);
      this.box(ls, px(x[i]), this.cursor[1]);
    }
  }
}
