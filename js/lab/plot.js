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

// 波形が高さ lv（省略時は振れ幅の中央）を下から上へ横切る時刻。振れ幅の 10 % 下から 10 % 上まで抜けたときだけ数える（小さな速い揺れを数えない）
//   lv が端に近いときは、抜ける幅を端までの半分にする。波形が届かない高さなら空
export function risings(t, y, i0, i1, lo, hi, lv = (lo + hi) / 2) {
  const hy = Math.min((hi - lo) * 0.1, (hi - lv) / 2, (lv - lo) / 2), out = []; if (!(hi - lo > 1e-9 * (1 + Math.abs(hi))) || !(hy > 0)) return out;
  let armed = false, x = NaN;
  for (let i = i0; i <= i1; i++) {
    if (i > i0 && y[i - 1] < lv && y[i] >= lv) x = t[i - 1] + (t[i] - t[i - 1]) * (lv - y[i - 1]) / (y[i] - y[i - 1]);
    if (y[i] < lv - hy) { armed = true; x = NaN; } else if (armed && y[i] >= lv + hy) { if (Number.isFinite(x)) out.push(x); armed = false; }
  }
  return out;
}
// くり返しの周期。up：立ち上がりの時刻、at：時刻 → 値、end：波形の終わり。{ T, a, b }（a〜b が整数周期）か null
//   1周期に何回も横切る波形があるので、「ずらすと重なる」いちばん短い間隔を選ぶ。重ならないとき（減衰など）は、間隔がそろっていれば周期とみなす
export function periodOf(up, at, end, pp) {
  const n = up.length - 1; if (n < 1) return null;
  const cut = (m) => { const k = Math.floor(n / m); return { T: (up[k * m] - up[0]) / k, a: up[0], b: up[k * m] }; };
  for (let m = 1; m <= n && m <= 40; m++) {
    const c = cut(m), L = end - up[0] - c.T; if (L < 0.2 * c.T) break;
    let e = 0; for (let i = 0; i < 200; i++) { const x = up[0] + L * (i + 0.5) / 200; e += Math.abs(at(x + c.T) - at(x)) / 200; }
    if (e < 0.02 * pp) return c;
  }
  const c = cut(1); for (let i = 1; i <= n; i++) if (Math.abs(up[i] - up[i - 1] - c.T) > 0.05 * c.T) return null;
  return c;
}

export class Scope extends Canvas {
  constructor(host) { super(host, 'オシロスコープの波形'); this.ch = []; this.t = []; this.win = 0.01; this.mode = 'yt'; this.trig = true; this.set = { src: 0, slope: 1, level: null }; this.last = null; this.hit = null; }
  // ch: [{ name, unit, y: [], per, mid, auto }]
  setData(t, ch) { this.t = t; this.ch = ch; }
  // 表示する区間 [t0, t0+win] の始まり。トリガ：set.src の CH が高さ set.level（null なら振れ幅の中央）を、set.slope の向き（1：上へ、-1：下へ）に横切る点
  //   1周期に何度も横切る波形では、前に描いたときと同じ位相の点を選ぶ（選ぶ点が変わると、波形が左右に跳ぶ）。hit：横切る点があったか（null：判定していない）
  startT() {
    const { t, ch, win } = this, { src = 0, slope = 1, level = null } = this.set || {}, end = t[t.length - 1] ?? 0; this.hit = null; if (end <= win) return 0;
    const c = ch[src] || ch[0];
    if (this.trig && c && c.y.length > 10) {
      const i0 = this.idx(end - 2 * win), z = slope < 0 ? c.y.map(v => -v) : c.y, [lo, hi] = this.range(i0, z.length - 1, z);
      const up = risings(t, z, i0, z.length - 1, lo, hi, level == null ? undefined : slope * (level + (c.ac ? c.off || 0 : 0))), can = up.filter(x => x <= end - win); this.hit = can.length > 0;
      if (this.hit) {
        const p = can.length > 1 ? periodOf(up, (x) => this.at(z, x), end, hi - lo) : null, L = this.last; let x = can[can.length - 1];
        if (p && L != null) { let best = 0.05; for (let i = can.length - 1; i >= 0 && can[i] > can[can.length - 1] - 1.01 * p.T; i--) { const k = (can[i] - L) / p.T, d = Math.abs(k - Math.round(k)); if (d < best - 1e-3) { best = d; x = can[i]; } } }
        return this.last = x;
      }
    }
    return end - win;
  }
  // AC 結合で除く直流分：新しい2画面分の、整数周期の平均（周期がわからなければ画面1つ分の平均）
  dc(y) {
    const { t, win } = this, n = t.length - 1; if (n < 3) return y[n] || 0; const i0 = this.idx(t[n] - 2 * win), [lo, hi] = this.range(i0, n, y);
    const p = periodOf(risings(t, y, i0, n, lo, hi), (x) => this.at(y, x), t[n], hi - lo), a = p ? p.a : Math.max(t[0], t[n] - win), b = p ? p.b : t[n]; return this.sum(y, a, b, (x, v, e, w, d) => (v + w) / 2 * d) / (b - a);
  }
  idx(x) { const t = this.t; let a = 0, b = t.length - 1; while (a < b) { const m = (a + b) >> 1; if (t[m] < x) a = m + 1; else b = m; } return a; }
  range(i0, i1, y) { let lo = Infinity, hi = -Infinity; for (let i = i0; i <= i1; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; } return [lo, hi]; }
  draw() {
    if (!this.W) return; const g = this.begin(), { W, H, t, ch, win } = this, top = 4, bot = H - 18, h = bot - top, X0 = 4, w = W - 8;
    for (const c of ch) c.off = c.ac && c.y.length ? this.dc(c.y) : 0;
    const t0 = this.t0 = this.startT(), i0 = Math.max(0, this.idx(t0) - 1), i1 = Math.min(t.length - 1, this.idx(t0 + win) + 1);
    for (const c of ch) if (c.auto !== false && c.y.length) { // 表示の範囲から自動で（小さな揺れで目盛りが変わらないように余裕を見る）
      const [lo, hi] = this.range(i0, i1, c.y).map(v => v - c.off); const span = c.per * 8, want = autoScale(Math.min(0, lo), Math.max(0, hi));
      if (!c.per || hi > c.mid + span / 2 || lo < c.mid - span / 2 || want.per < c.per / 2.4) Object.assign(c, want);
    }
    g.strokeStyle = '#17353b'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i <= 10; i++) { const x = Math.round(X0 + w * i / 10) + .5; g.moveTo(x, top); g.lineTo(x, bot); } for (let i = 0; i <= 8; i++) { const y = Math.round(top + h * i / 8) + .5; g.moveTo(X0, y); g.lineTo(X0 + w, y); } g.stroke();
    g.strokeStyle = '#2b5962'; g.beginPath(); g.moveTo(X0, top + h / 2 + .5); g.lineTo(X0 + w, top + h / 2 + .5); g.moveTo(X0 + w / 2 + .5, top); g.lineTo(X0 + w / 2 + .5, bot); g.stroke();
    if (!ch.length) { this.text('部品を選んで「オシロに表示」を押すと、波形が出ます', W / 2, H / 2 - 6, '#9fb9bd', 'center'); return; }
    const py = (c, v) => top + h / 2 - (v - c.mid) / c.per * h / 8;
    g.save(); g.beginPath(); g.rect(X0, top, w, h); g.clip();
    if (this.mode === 'xy' && ch.length > 1) {
      const a = ch[0], b = ch[1]; g.strokeStyle = CH[0]; g.lineWidth = 1.8; g.lineJoin = 'round'; g.beginPath();
      for (let i = i0; i <= i1; i++) { const x = X0 + w / 2 + (a.y[i] - a.off - a.mid) / a.per * w / 10, y = py(b, b.y[i] - b.off); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); g.restore();
      this.text(`X: ${a.name} ${fmtSI(a.per, a.unit)}/div   Y: ${b.name} ${fmtSI(b.per, b.unit)}/div`, X0, H - 5); return;
    }
    ch.forEach((c, k) => { g.strokeStyle = CH[k]; g.lineWidth = 1.8; g.lineJoin = 'round'; g.beginPath(); for (let i = i0; i <= i1; i++) { const x = X0 + (t[i] - t0) / win * w, y = py(c, c.y[i] - c.off); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); });
    g.restore();
    ch.forEach((c, k) => { const y = py(c, 0); if (y > top && y < bot) { g.fillStyle = CH[k]; g.beginPath(); g.moveTo(X0, y - 4 + k); g.lineTo(X0 + 7, y + k); g.lineTo(X0, y + 4 + k); g.fill(); } });
    if (this.trig && this.set.level != null) { // 決めたレベル：点線と、横切っていないときの知らせ
      const k = ch[this.set.src] ? this.set.src : 0, y = Math.min(bot - 1, Math.max(top + 1, py(ch[k], this.set.level))); g.strokeStyle = CH[k]; g.globalAlpha = .7; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(X0, y); g.lineTo(X0 + w, y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      if (this.hit === false) this.text('トリガ待ち：波形がこのレベルを横切っていません', W / 2, top + 16, '#ff9b6b', 'center');
    }
    this.text(`${fmtSI(win / 10, 's')}/div`, W - 5, H - 5, '#9fb9bd', 'right'); this.text(`t = ${fmtSI(t0, 's')} 〜`, 5, H - 5);
    if (this.cursor && t.length) { const x = Math.min(X0 + w, Math.max(X0, this.cursor[0])), tt = t0 + (x - X0) / w * win, i = Math.min(t.length - 1, this.idx(tt)); g.strokeStyle = '#86a7ad'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); g.setLineDash([]); this.box([[`t = ${fmtSI(tt, 's')}`], ...ch.map((c, k) => [`${c.name} ${fmtSI(c.y[i] - c.off, c.unit)}`, CH[k]])], x, this.cursor[1]); }
  }
  at(y, x) { const { t } = this, i = Math.max(1, this.idx(x)); return y[i - 1] + (y[i] - y[i - 1]) * Math.min(1, Math.max(0, (x - t[i - 1]) / (t[i] - t[i - 1] || 1))); }
  // 時刻 a〜b を、間を直線とみなして足し合わせる。f(時刻, 値, 時刻, 値, 幅)
  sum(y, a, b, f) { const { t } = this; let i = this.idx(a), x = a, v = this.at(y, a), s = 0; while (x < b) { while (t[i] <= x && i < t.length - 1) i++; const e = t[i] > x && t[i] < b ? t[i] : b, w = e === t[i] ? y[i] : this.at(y, b); s += f(x, v, e, w, e - x); x = e; v = w; } return s; }
  // 画面に出ている区間の測定値。周期 T がわかれば整数周期分、わからなければ（T: null）画面の範囲の平均・実効値
  measure(c) {
    const { t } = this, y = c.y, t0 = this.t0 || 0, i0 = this.idx(t0), i1 = Math.min(t.length - 1, this.idx(t0 + this.win)); if (i1 - i0 < 3) return null;
    const [lo, hi] = this.range(i0, i1, y), end = Math.min(t[i1], t0 + this.win), h = t[i1] - t[i1 - 1];
    const per = (z, l, u) => periodOf(risings(t, z, this.idx(t0 - this.win / 2), i1, l, u).filter(x => x >= t0 - h), (x) => this.at(z, x), end, hi - lo);
    const p = per(y, lo, hi) || per(y.map(v => -v), -hi, -lo), a = p ? p.a : t[i0], b = p ? p.b : end;
    const mean = this.sum(y, a, b, (x, v, e, w, d) => (v + w) / 2 * d) / (b - a), o = c.ac ? mean : 0;
    return { lo, hi, pp: hi - lo, a, b, T: p ? p.T : null, f: p ? 1 / p.T : null, mean, rms: Math.sqrt(this.sum(y, a, b, (x, v, e, w, d) => { v -= o; w -= o; return (v * v + v * w + w * w) / 3 * d; }) / (b - a)) };   // AC 結合なら、実効値は交流分だけ
  }
  // c の基本波の、c0 に対する位相 [°]（正が進み）。周波数が違う・周期がわからないときは null
  phase(c0, c, m0, m) {
    if (!m0 || !m || !m0.T || !m.T || Math.abs(m.T / m0.T - 1) > 0.01) return null;
    const w = 2 * Math.PI / m0.T, { a, b } = m0, k = 2 / (b - a), arg = (y, mean, pp) => { const re = k * this.sum(y, a, b, (x, v, e, u, d) => ((v - mean) * Math.cos(w * (x - a)) + (u - mean) * Math.cos(w * (e - a))) / 2 * d), im = -k * this.sum(y, a, b, (x, v, e, u, d) => ((v - mean) * Math.sin(w * (x - a)) + (u - mean) * Math.sin(w * (e - a))) / 2 * d); return Math.hypot(re, im) > 0.05 * pp ? Math.atan2(im, re) : NaN; };
    let d = (arg(c.y, m.mean, m.pp) - arg(c0.y, m0.mean, m0.pp)) * 180 / Math.PI; if (!Number.isFinite(d)) return null; d = ((d + 540) % 360) - 180; return d < -179.95 ? 180 : d;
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
    const xt = []; if (this.logX) for (let e = Math.ceil(Math.min(a, b) - 1e-9); e <= Math.max(a, b) + 1e-9; e++) xt.push(10 ** e); else { const w = Math.abs(b - a), cnt = (s) => Math.floor(Math.max(a, b) / s + 1e-6) - Math.ceil(Math.min(a, b) / s - 1e-6) + 1; let s = nice125(w / Math.max(3, Math.floor((W - L) / 90))); if (cnt(s) < 3) s = nice125(s, -1); /* 目盛りが3本に満たなければ1段細かく */ for (let v = Math.ceil(Math.min(a, b) / s - 1e-9) * s; v <= Math.max(a, b) + s * 1e-6; v += s) xt.push(Math.abs(v) < s * 1e-9 ? 0 : v); }
    this.geo = [];
    panes.forEach((p, k) => {
      const y0 = 6 + k * (ph + gap); let lo = Infinity, hi = -Infinity;
      for (const s of p.series) for (const v of s.y) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (!(hi >= lo)) { lo = 0; hi = 1; } if (p.lo != null) lo = Math.min(p.lo, lo); if (p.hi != null) hi = Math.max(p.hi, hi); if (p.min != null) lo = Math.max(lo, p.min); if (hi - lo < 1e-12 * (1 + Math.abs(hi))) { const m = Math.abs(hi) || 1; lo -= m / 2; hi += m / 2; }
      const st = p.step && (hi - lo) / p.step <= 9 && (hi - lo) / p.step >= 2 ? p.step : nice125((hi - lo) / Math.max(2, Math.floor(ph / 34))); lo = Math.floor(lo / st + 1e-6) * st; hi = Math.ceil(hi / st - 1e-6) * st;
      const py = (v) => y0 + ph - (v - lo) / (hi - lo) * ph;
      g.lineWidth = 1; g.strokeStyle = '#17353b'; g.beginPath(); const xa = Math.min(x[0], x[x.length - 1]), xb = Math.max(x[0], x[x.length - 1]); if (this.logX) for (let e = Math.floor(Math.min(a, b)); e < Math.max(a, b); e++) for (let m = 2; m < 10; m++) { const v = m * 10 ** e; if (v > xa && v < xb) { const q = Math.round(px(v)) + .5; g.moveTo(q, y0); g.lineTo(q, y0 + ph); } } g.globalAlpha = .6; g.stroke(); g.globalAlpha = 1;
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
