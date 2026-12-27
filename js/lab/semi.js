// 半導体の可視化：キャリアの統計・バンド構造・pn 接合・MOS 構造・キャリアの輸送
import { Canvas, LinePlot, CH } from './plot.js';
import { fmtSI } from './units.js';
import { MAT, KB, Q, egOf, niOf, equilibrium, fermi, kronig, kronigAt, pn, pnPhi, mos } from './semiphys.js';
const sup = (n) => String(n).split('').map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c] ?? '⁻').join('');
export const sci = (v, d = 2) => { if (!Number.isFinite(v)) return '—'; if (v === 0) return '0'; const e = Math.floor(Math.log10(Math.abs(v)) + 1e-9); return Math.abs(e) < 3 ? String(+v.toPrecision(d + 1)) : `${(v / 10 ** e).toFixed(d)}×10${sup(e)}`; };
const EL = '#3fd0ff', HO = '#ff7a5c', EF = '#ffd23f', TX = '#dcebed';
const rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const TABS = [['stat', 'キャリアとフェルミ準位'], ['ek', 'バンド構造 E–k'], ['pn', 'pn 接合'], ['mos', 'MOS 構造'], ['tr', 'ドリフトと拡散']];

export function createSemi(host, { tab = 'stat', onTab = () => {} } = {}) {
  host.classList.add('semi');
  host.innerHTML = `<div class="lab-tabs semi-tabs" role="tablist">${TABS.map(([k, n]) => `<button type="button" role="tab" data-tab="${k}">${n}</button>`).join('')}</div><div class="semi-body"></div>`;
  let cur = null, raf = 0, last = 0, dead = false; const body = host.querySelector('.semi-body');
  const open = (k) => { if (cur) cur.destroy(); if (!PAGES[k]) k = 'stat'; host.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); cur = PAGES[k](body); onTab(k); };
  host.querySelector('.semi-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) open(b.dataset.tab); });
  open(tab);
  const loop = (n) => { if (dead) return; const dt = Math.min(0.05, (n - last) / 1000 || 0.016); last = n; if (document.visibilityState !== 'hidden' && cur.frame) cur.frame(dt); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop);
  return { destroy() { dead = true; cancelAnimationFrame(raf); cur.destroy(); } };
}
// つまみの組。defs: [{ k, label, min, max, step, v, fmt }]・{ k, label, opts, v }
function controls(box, defs, on) {
  const S = {}; box.innerHTML = defs.map(d => { S[d.k] = d.v; return d.opts ? `<div class="sl"><label>${d.label}</label><div class="seg2">${d.opts.map(([v, n]) => `<button type="button" data-k="${d.k}" data-v="${v}">${n}</button>`).join('')}</div></div>` : `<div class="sl"><label>${d.label}</label><input type="range" data-k="${d.k}" min="${d.min}" max="${d.max}" step="${d.step}" value="${d.v}" aria-label="${d.label}"><output data-o="${d.k}"></output></div>`; }).join('');
  const show = () => { for (const d of defs) { if (d.opts) box.querySelectorAll(`button[data-k="${d.k}"]`).forEach(b => { const o = b.dataset.v === String(S[d.k]); b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); }); else box.querySelector(`[data-o="${d.k}"]`).textContent = d.fmt(S[d.k]); } };
  box.addEventListener('input', (e) => { const k = e.target.dataset.k; if (k) { S[k] = +e.target.value; show(); on(); } });
  box.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) { S[b.dataset.k] = b.dataset.v; show(); on(); } });
  S.set = (k, v) => { S[k] = v; const i = box.querySelector(`input[data-k="${k}"]`); if (i) i.value = v; show(); on(); };
  show(); return S;
}
const layout = (el, plots, note) => { el.innerHTML = `<div class="semi-grid"><div class="semi-plots">${plots}</div><div class="semi-ctl"><div class="ctl"></div><div class="semi-out"></div></div></div><div class="semi-note">${note}</div>`; return [el.querySelector('.ctl'), el.querySelector('.semi-out')]; };
const out = (rows) => `<dl>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`;
const line = (g, pts, col, w = 2, dash) => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); };
const dot = (g, x, y, e) => { g.beginPath(); g.arc(x, y, 3.6, 0, 7); if (e) { g.fillStyle = EL; g.fill(); } else { g.strokeStyle = HO; g.lineWidth = 2; g.stroke(); } };
const conc = (v) => `${sci(v, 1)} cm⁻³`;

const PAGES = {
  // ---------------------------------------------------------------- キャリアの統計
  stat(el) {
    const [cb, ob] = layout(el, '<div class="plot" style="height:330px"></div><div class="plot" style="height:210px"></div>', '<p><b>見どころ</b>　伝導帯の電子の数は「状態の数 × 占有確率 f(E)」で決まります。不純物を増やすとフェルミ準位 E<sub>F</sub> がバンドの端へ動き、片方のキャリアが増えて、もう片方が減ります（pn = n<sub>i</sub>²。濃度がとても高いと、少しずれます）。下のグラフでは、温度が低いと不純物がイオン化しきらない<b>凍結領域</b>、室温付近の<b>飽和（出払い）領域</b>、高温の<b>真性領域</b>が見えます。</p><p class="muted small">有効状態密度・バンドギャップの温度変化は代表的な値（Varshni の式）、不純物準位は浅い準位1つで、高濃度で準位がバンドにつながって全部イオン化することは、滑らかな近似式で表しています。</p>');
    const c1 = new Canvas(el.querySelectorAll('.plot')[0], 'バンド図・占有確率・キャリア密度'), c2 = new LinePlot(el.querySelectorAll('.plot')[1], 'キャリア密度の温度変化'), R = rng(7), P = Array.from({ length: 60 }, () => [R(), R(), R()]);
    let r = null, t = 0;
    const S = controls(cb, [{ k: 'mat', label: '材料', opts: [['Si', 'Si'], ['Ge', 'Ge'], ['GaAs', 'GaAs']], v: 'Si' }, { k: 'ty', label: '不純物', opts: [['i', '真性'], ['n', 'n 型'], ['p', 'p 型']], v: 'n' }, { k: 'N', label: '不純物の濃度', min: 13, max: 19, step: 0.1, v: 16, fmt: v => conc(10 ** v) }, { k: 'T', label: '温度', min: 60, max: 700, step: 5, v: 300, fmt: v => `${v} K` }], () => run());
    const dop = () => [S.ty === 'n' ? 10 ** S.N : 0, S.ty === 'p' ? 10 ** S.N : 0];
    const run = () => {
      const [nd, na] = dop(); r = equilibrium(S.mat, S.T, nd, na); const kT = KB * S.T;
      ob.innerHTML = out([['電子の密度 n', conc(r.n)], ['正孔の密度 p', conc(r.p)], ['真性キャリア密度 nᵢ', conc(r.ni)], ['バンドギャップ', `${r.Eg.toFixed(3)} eV（${MAT[S.mat].gap}）`], ['E<sub>C</sub> − E<sub>F</sub>', `${(r.Eg - r.Ef).toFixed(3)} eV`], ['不純物のイオン化率', S.ty === 'i' ? '—' : `${((S.ty === 'n' ? r.ndp / nd : r.nam / na) * 100).toFixed(1)} %${r.merged ? '（準位がバンドにつながる濃度）' : ''}`], ['kT', `${(kT * 1000).toFixed(1)} meV`]]);
      const X = Array.from({ length: 90 }, (_, i) => 1.4 + i / 89 * 15), maj = X.map(x => { const q = equilibrium(S.mat, 1000 / x, nd, na); return Math.log10(S.ty === 'p' ? q.p : q.n); });
      c2.set({ x: X, xPlain: true, xName: '1000/T =', marks: [{ x: 1000 / S.T, label: `${S.T} K`, color: EF }], panes: [{ label: `log₁₀ ${S.ty === 'p' ? 'p' : 'n'}（cm⁻³）　横軸 1000/T（右ほど低温）`, plain: true, lo: 10, hi: 18, min: 6, series: [{ name: S.ty === 'p' ? 'log p' : 'log n', color: S.ty === 'p' ? HO : EL, y: maj }, { name: 'log nᵢ', color: '#8aa6ab', dash: true, y: X.map(x => Math.log10(niOf(MAT[S.mat], 1000 / x))) }] }] });
      c1.draw();
    };
    c1.draw = () => {
      if (!r || !c1.W) return; const g = c1.begin(), { W, H } = c1, kT = KB * S.T, lo = -0.45, hi = r.Eg + 0.45, y = (E) => H - 22 - (E - lo) / (hi - lo) * (H - 34), wA = W * 0.42, xB = W * 0.47, wB = W * 0.2, xC = W * 0.72, wC = W * 0.25;
      g.fillStyle = 'rgb(63 208 255 / .13)'; g.fillRect(8, y(hi), wA, y(r.Eg) - y(hi)); g.fillStyle = 'rgb(255 122 92 / .13)'; g.fillRect(8, y(0), wA, y(lo) - y(0));
      for (const [E, n, c] of [[r.Eg, 'E_C', EL], [0, 'E_V', HO]]) { line(g, [[8, y(E)], [W - 8, y(E)]], c, 1.5); c1.text(n === 'E_C' ? 'Ec' : 'Ev', wA + 12, y(E) + (E ? -5 : 14), c); }
      line(g, [[8, y(r.Ef)], [xB + wB, y(r.Ef)]], EF, 1.8, [7, 5]); c1.text('EF', wA - 16, y(r.Ef) - 5, EF);
      if (S.ty !== 'i') { const E = S.ty === 'n' ? r.Eg - r.ed : r.ea; line(g, [[14, y(E)], [wA, y(E)]], '#b79bff', 2, [4, 9]); }
      const cnt = (v) => Math.max(0, Math.min(45, Math.round((Math.log10(Math.max(v, 1)) - 6) * 3.2)));
      for (const [n, up] of [[cnt(r.n), 1], [cnt(r.p), 0]]) for (let i = 0; i < n; i++) { const [a, b, c] = P[i], e = Math.min(0.4, -kT * Math.log(1 - b * 0.98) * 1.3 + 0.012), x = 14 + ((a + 0.05 * Math.sin(t * (1 + c * 2) + i)) % 1) * (wA - 14); dot(g, x, y(up ? r.Eg + e : -e), up); }
      // 占有確率
      const E = Array.from({ length: 160 }, (_, i) => lo + (hi - lo) * i / 159); line(g, [[xB, y(lo)], [xB, y(hi)]], '#31525a', 1); line(g, E.map(e => [xB + fermi(e, r.Ef, S.T) * wB, y(e)]), EF); c1.text('f(E)', xB + wB - 24, y(hi) + 12, EF); c1.text('0', xB - 3, H - 8, '#9fb9bd'); c1.text('1', xB + wB - 5, H - 8, '#9fb9bd');
      // 状態密度 × 占有確率（電子・正孔それぞれの最大をそろえるのではなく、同じ縮尺の対数で幅を決める）
      const gE = E.map(e => (e > r.Eg ? Math.sqrt(e - r.Eg) * fermi(e, r.Ef, S.T) : e < 0 ? Math.sqrt(-e) * (1 - fermi(e, r.Ef, S.T)) : 0)), mxN = Math.max(...gE.filter((_, i) => E[i] > r.Eg)), mxP = Math.max(...gE.filter((_, i) => E[i] < 0)), w = (v) => Math.max(0.04, Math.min(1, (Math.log10(Math.max(v, 1)) - 6) / 13));
      line(g, [[xC, y(lo)], [xC, y(hi)]], '#31525a', 1);
      for (const [col, sel, m, v] of [[EL, (e) => e > r.Eg, mxN, r.n], [HO, (e) => e < 0, mxP, r.p]]) { const pts = E.map((e, i) => [e, gE[i]]).filter(([e]) => sel(e)).map(([e, q]) => [xC + (m ? q / m : 0) * wC * w(v), y(e)]); g.fillStyle = col; g.globalAlpha = .35; g.beginPath(); g.moveTo(xC, pts[0][1]); pts.forEach(p => g.lineTo(...p)); g.lineTo(xC, pts[pts.length - 1][1]); g.fill(); g.globalAlpha = 1; line(g, pts, col); }
      c1.text(`n = ${conc(r.n)}`, xC + 4, y(hi) + 12, EL); c1.text(`p = ${conc(r.p)}`, xC + 4, y(lo) - 4, HO); c1.text('● 電子　○ 正孔　紫：不純物準位', 8, H - 6);
    };
    run(); return { destroy() { c1.destroy(); c2.destroy(); }, frame(dt) { t += dt; c1.draw(); } };
  },
  // ---------------------------------------------------------------- バンド構造
  ek(el) {
    const [cb, ob] = layout(el, '<div class="plot" style="height:440px"></div>', '<p><b>見どころ</b>　自由電子のエネルギーは E = ħ²k²/2m の放物線1本です。周期的な障壁を強くすると、k = nπ/a のところで放物線が切れて<b>エネルギーギャップ</b>が開きます（電子の波がブラッグ反射を受け、定在波になるため）。バンドの端では傾きが 0、つまり群速度が 0。曲がり方が急なほど有効質量は軽くなります。</p><p class="muted small">1次元のクローニッヒ・ペニー模型（障壁をデルタ関数とした極限）：cos ka = cos αa + P·sin αa/αa、E = ħ²α²/2m。実際の結晶の値ではなく、しくみを見るための模型です。</p>');
    const c = new Canvas(el.querySelector('.plot'), 'E–k 図'); let B = [];
    const S = controls(cb, [{ k: 'P', label: '障壁の強さ P', min: 0, max: 12, step: 0.1, v: 3, fmt: v => v.toFixed(1) }, { k: 'a', label: '格子定数 a', min: 3, max: 8, step: 0.1, v: 5, fmt: v => `${(v / 10).toFixed(2)} nm` }, { k: 'n', label: 'バンド', opts: [['0', '1'], ['1', '2'], ['2', '3']], v: '0' }, { k: 'k', label: '波数 k（π/a を 1 とする）', min: 0, max: 1, step: 0.01, v: 0.5, fmt: v => `${v.toFixed(2)} π/a` }, { k: 'z', label: '表示', opts: [['r', '還元ゾーン'], ['e', '拡張ゾーン']], v: 'r' }], () => run());
    const run = () => {
      B = kronig(S.P, S.a, 4, 100); const { E, v: v0, m } = kronigAt(S.P, S.a, +S.n, S.k), v = (S.z === 'e' && S.n === '1' ? -v0 : v0) || 0,   // 拡張ゾーンの右側では、第2バンドは還元ゾーンの −k の側にあたる
        top = (q) => Math.max(q[0][1], q[100][1]), bot = (q) => Math.min(q[0][1], q[100][1]);
      ob.innerHTML = out([['エネルギー E', `${E.toFixed(3)} eV`], ['群速度 v = (1/ħ)dE/dk', `${sci(v, 2).replace(/^-/, '−')} m/s`], ['有効質量 m*/m', Math.abs(m) > 100 ? '変曲点の近く（非常に大きい）' : `${m.toFixed(3).replace('-', '−')}${m < 0 ? '（負：バンドの上側）' : ''}`], ['第1ギャップ', `${(bot(B[1]) - top(B[0])).toFixed(3)} eV`], ['第2ギャップ', `${(bot(B[2]) - top(B[1])).toFixed(3)} eV`], ['第1バンドの幅', `${(top(B[0]) - bot(B[0])).toFixed(3)} eV`]]); c.draw();
    };
    c.draw = () => {
      if (!B.length || !c.W) return; const g = c.begin(), { W, H } = c, L = 50, Rr = 12, ext = S.z === 'e', km = ext ? 3 : 1, Em = Math.max(B[2][0][1], B[2][100][1]) * 1.06, x = (k) => L + (k / Math.PI + km) / (2 * km) * (W - L - Rr), y = (E) => H - 24 - E / Em * (H - 34);
      for (let n = 0; n < 3; n++) { const t = Math.max(B[n][0][1], B[n][100][1]), b = Math.min(B[n + 1][0][1], B[n + 1][100][1]); if (b > t + 1e-4) { g.fillStyle = 'rgb(255 210 63 / .13)'; g.fillRect(L, y(Math.min(b, Em)), W - L - Rr, y(t) - y(Math.min(b, Em))); if (n < 2) c.text(`ギャップ ${(b - t).toFixed(2)} eV`, W - Rr - 4, (y(b) + y(t)) / 2 + 4, EF, 'right'); } }
      for (let k = -km; k <= km; k++) { line(g, [[x(k * Math.PI), 8], [x(k * Math.PI), H - 24]], '#25474f', 1); c.text(k === 0 ? '0' : `${k === 1 ? '' : k === -1 ? '−' : String(k).replace('-', '−')}π/a`, x(k * Math.PI), H - 8, '#9fb9bd', k === km ? 'right' : 'center'); }
      const st = Em > 20 ? 5 : Em > 8 ? 2 : 1; for (let e = 0; e < Em; e += st) { line(g, [[L, y(e)], [W - Rr, y(e)]], '#17353b', 1); c.text(`${e} eV`, L - 5, y(e) + 4, '#9fb9bd', 'right'); }
      const par = []; for (let i = -150; i <= 150; i++) { const k = i / 150 * km * Math.PI; par.push([x(k), y(3.80998 / (S.a * S.a) * k * k)]); } g.save(); g.beginPath(); g.rect(L, 4, W - L - Rr, H - 28); g.clip(); line(g, par, '#6f8d93', 1.2, [4, 4]);
      const XK = (n, k, s) => (ext ? s * (n % 2 ? (n + 1) * Math.PI - k : n * Math.PI + k) : s * k);
      B.slice(0, 3).forEach((b, n) => { for (const s of [1, -1]) line(g, b.map(([k, E]) => [x(XK(n, k, s)), y(E)]), n === +S.n ? EL : '#7fb3bd', n === +S.n ? 3 : 2); });
      const n = +S.n, b = B[n][Math.round(S.k * 100)]; g.fillStyle = EF; g.beginPath(); g.arc(x(XK(n, b[0], 1)), y(b[1]), 6, 0, 7); g.fill(); g.restore(); c.text('点線：自由電子 E = ħ²k²/2m', L + 6, 18);
    };
    run(); return { destroy: () => c.destroy() };
  },
  // ---------------------------------------------------------------- pn 接合
  pn(el) {
    const [cb, ob] = layout(el, '<div class="plot" style="height:300px"></div><div class="plot" style="height:250px"></div>', '<p><b>見どころ</b>　接合の近くではキャリアが拡散して去り、イオンだけが残った<b>空乏層</b>ができます。順方向の電圧をかけると障壁が低くなり、乗り越える多数キャリアが指数関数で増えます。逆方向では障壁が高く、空乏層が広がって、電流はほとんど流れません。濃度の低い側へ、空乏層が広く伸びることも見てください。</p><p class="muted small">シリコン・300 K、階段接合の空乏近似。少数キャリアの拡散長は 10 μm として電流を計算しています（高注入・降伏・直列抵抗は含みません）。粒の動きは、しくみを示す模式的なものです。</p>');
    const [p1, p2] = el.querySelectorAll('.plot'), c1 = new Canvas(p1, 'pn 接合のバンド図'), c2 = new Canvas(p2, '電荷・電界・キャリア密度'); let r = null, t = 0; const R = rng(11), E = Array.from({ length: 26 }, () => ({ u: R(), e: R(), s: 0.5 + R() })), Ho = Array.from({ length: 26 }, () => ({ u: R(), e: R(), s: 0.5 + R() })), fly = [];
    const S = controls(cb, [{ k: 'V', label: 'かける電圧 V', min: -5, max: 0.7, step: 0.01, v: 0, fmt: v => `${v.toFixed(2).replace('-', '−')} V${v > 0 ? '（順）' : v < 0 ? '（逆）' : ''}` }, { k: 'na', label: 'p 側の濃度 N<sub>A</sub>'.replace(/<[^>]+>/g, ''), min: 15, max: 18, step: 0.1, v: 16.5, fmt: v => conc(10 ** v) }, { k: 'nd', label: 'n 側の濃度 ND', min: 15, max: 18, step: 0.1, v: 16, fmt: v => conc(10 ** v) }, { k: 'g', label: '下のグラフ', opts: [['q', '電荷・電界'], ['c', 'キャリア密度']], v: 'q' }], () => run());
    const run = () => { const na = 10 ** S.na, nd = 10 ** S.nd; r = pn('Si', 300, na, nd, S.V); ob.innerHTML = out([['拡散電位 V<sub>bi</sub>', `${r.vbi.toFixed(3)} V`], ['障壁の高さ', `${Math.max(0, r.vbi - S.V).toFixed(3)} eV`], ['空乏層の幅 W', r.over ? '—' : `${(r.w * 1e7).toFixed(0)} nm（p 側 ${(r.xp * 1e7).toFixed(0)}・n 側 ${(r.xn * 1e7).toFixed(0)}）`], ['最大の電界', r.over ? '—' : `${sci(r.emax, 2)} V/cm`], ['接合容量', r.over ? '—' : `${fmtSI(r.cj, 'F')}/cm²`], ['電流密度 J', r.over ? '—' : `${fmtSI(r.j, 'A')}/cm²`]]) + (r.over ? '<p class="muted small">電圧が拡散電位に達し、障壁がほとんど残っていません。空乏近似も電流の式も使えないので、値を出していません。実際の電流は、中性領域の抵抗で決まります。</p>' : r.inj > 0.1 ? '<p class="muted small">注入されたキャリアが多く（高注入）、実際の電流はこの値より小さくなります。</p>' : ''); c1.draw(); c2.draw(); };
    const span = () => 1.25e-4 * Math.max(0.25, Math.min(3, r.w / 6e-5));
    c1.draw = () => {
      if (!r || !c1.W) return; const g = c1.begin(), { W, H } = c1, na = 10 ** S.na, nd = 10 ** S.nd, Sx = span(), x = (u) => W / 2 + u / Sx * W / 2, Eg = egOf(MAT.Si, 300), vt = r.vt, lo = -r.vbi - 5.2 * (S.V < -1 ? Math.min(1, -S.V / 5) : 0) - 0.4, hi = Eg + 0.35, y = (e) => H - 22 - (e - lo) / (hi - lo) * (H - 32);
      g.fillStyle = 'rgb(255 122 92 / .08)'; g.fillRect(0, 0, x(-r.xp), H); g.fillStyle = 'rgb(63 208 255 / .08)'; g.fillRect(x(r.xn), 0, W, H); g.fillStyle = 'rgb(255 255 255 / .04)'; g.fillRect(x(-r.xp), 0, x(r.xn) - x(-r.xp), H);
      const X = Array.from({ length: 121 }, (_, i) => -Sx + 2 * Sx * i / 120), ev = (u) => -pnPhi(r, na, nd, u);
      line(g, X.map(u => [x(u), y(ev(u) + Eg)]), EL, 2.4); line(g, X.map(u => [x(u), y(ev(u))]), HO, 2.4);
      const efp = vt * Math.log(2.66e19 / na), efn = -r.u + Eg - vt * Math.log(2.86e19 / nd); line(g, [[0, y(efp)], [x(r.xn), y(efp)]], EF, 1.5, [6, 5]); line(g, [[x(-r.xp), y(efn)], [W, y(efn)]], EF, 1.5, [6, 5]);
      c1.text('Ec', 6, y(Eg) - 6, EL); c1.text('Ev', W - 8, y(-r.u) + 15, HO, 'right'); c1.text(Math.abs(S.V) < 0.005 ? 'EF' : 'EFp', 40, y(efp) - 4, EF); if (Math.abs(S.V) >= 0.005) c1.text('EFn', W - 32, y(efn) - 4, EF);
      c1.text('p 型', W * 0.12, H - 7, HO, 'center'); c1.text('空乏層', W / 2, H - 7, TX, 'center'); c1.text('n 型', W * 0.88, H - 7, EL, 'center');
      for (const p of E) dot(g, x(r.xn) + 8 + p.u * (W - x(r.xn) - 14), y(-r.u + Eg) - 5 - p.e * 16, 1); for (const p of Ho) dot(g, 6 + p.u * (x(-r.xp) - 14), y(0) + 5 + p.e * 16, 0);
      for (const f of fly) { const u = f.e ? r.xn - f.q * (r.xn + r.xp) : -r.xp + f.q * (r.xn + r.xp); if (f.q <= 1) dot(g, x(u), f.e ? y(Eg) - 8 - f.h : y(-r.u) + 8 + f.h, f.e); else dot(g, f.e ? x(-r.xp) - (f.q - 1) * 70 : x(r.xn) + (f.q - 1) * 70, f.e ? y(Eg) - 5 : y(-r.u) + 6, f.e); }
      if (S.V > 0.4) c1.text('電子 → p 側へ注入', x(0), 14, EL, 'center');
    };
    c2.draw = () => {
      if (!r || !c2.W) return; const g = c2.begin(), { W, H } = c2, na = 10 ** S.na, nd = 10 ** S.nd, Sx = span(), x = (u) => W / 2 + u / Sx * W / 2;
      if (S.g === 'q') {
        const h = H / 2, m = Math.max(na, nd), z1 = h * 0.5, z2 = h + 14; line(g, [[0, z1], [W, z1]], '#31525a', 1); const a = h * 0.36; g.fillStyle = 'rgb(255 122 92 / .5)'; g.fillRect(x(-r.xp), z1, x(0) - x(-r.xp), a * na / m); g.fillStyle = 'rgb(63 208 255 / .5)'; g.fillRect(x(0), z1 - a * nd / m, x(r.xn) - x(0), a * nd / m);
        c2.text('電荷密度 ρ（＋：ドナーイオン、−：アクセプタイオン）', 8, 14, TX); c2.text('−', x(-r.xp / 2), z1 + 12, TX, 'center'); c2.text('＋', x(r.xn / 2), z1 - 4, TX, 'center');
        line(g, [[0, z2], [W, z2]], '#31525a', 1); const b = h - 34, fs = [1e4, 3e4, 1e5, 3e5, 1e6, 3e6].find(v => v >= r.emax) || 1e7, q = r.over ? 0 : r.emax / fs; line(g, [[0, z2], [x(-r.xp), z2], [x(0), z2 + b * q], [x(r.xn), z2], [W, z2]], '#6bea7a', 2.4); c2.text(`電界 E（n → p の向き）　${r.over ? '' : `最大 ${sci(r.emax, 1)} V/cm`}`, 8, H - 8, '#6bea7a');
      } else {
        const L0 = 40, lo = 2, hi = 19, y = (v) => H - 18 - (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo) * (H - 28), X = Array.from({ length: 161 }, (_, i) => -Sx + 2 * Sx * i / 160); for (let e = 4; e <= 18; e += 2) { line(g, [[L0, y(10 ** e)], [W, y(10 ** e)]], '#17353b', 1); c2.text(`10${sup(e)}`, L0 - 4, y(10 ** e) + 4, '#9fb9bd', 'right'); }
        const ex = Math.exp(S.V / r.vt), Lx = 1e-3, ni2 = r.ni ** 2; const n = (u) => (u <= -r.xp ? ni2 / na * (1 + (ex - 1) * Math.exp((u + r.xp) / Lx)) : u >= r.xn ? nd : nd * Math.exp(-(r.u - pnPhi(r, na, nd, u)) / r.vt)), p = (u) => (u >= r.xn ? ni2 / nd * (1 + (ex - 1) * Math.exp(-(u - r.xn) / Lx)) : u <= -r.xp ? na : na * Math.exp(-pnPhi(r, na, nd, u) / r.vt));
        g.save(); g.beginPath(); g.rect(L0, 0, W, H - 16); g.clip(); line(g, X.map(u => [x(u), y(n(u))]), EL, 2.4); line(g, X.map(u => [x(u), y(p(u))]), HO, 2.4); g.restore(); c2.text('電子 n', W - 8, 14, EL, 'right'); c2.text('正孔 p', L0 + 6, 14, HO);
      }
      c2.text(`図の幅 ${(2 * Sx * 1e4).toFixed(2)} μm`, W - 8, S.g === 'q' ? H - 24 : H - 5, '#9fb9bd', 'right');
    };
    run(); return { destroy() { c1.destroy(); c2.destroy(); }, frame(dt) {
      t += dt; for (const a of [E, Ho]) for (const p of a) { p.u += (R() - 0.5) * 0.06 * p.s; p.e += (R() - 0.5) * 0.12; p.u = Math.min(1, Math.max(0, p.u)); p.e = Math.min(1, Math.max(0, p.e)); }
      // 注入の頻度：障壁が低いほど多い（見やすいように対数で縮める）
      const rate = S.V > 0.05 ? Math.min(14, 14 * ((S.V - 0.05) / 0.6) ** 2) : 0; if (R() < rate * dt) fly.push({ e: 1, q: 0, h: R() * 8 }); if (R() < rate * dt) fly.push({ e: 0, q: 0, h: R() * 8 });
      for (let i = fly.length - 1; i >= 0; i--) { fly[i].q += dt * 0.9; if (fly[i].q > 2) fly.splice(i, 1); } c1.draw();
    } };
  },
  // ---------------------------------------------------------------- MOS
  mos(el) {
    const [cb, ob] = layout(el, '<div class="plot" style="height:280px"></div><div class="plot" style="height:170px"></div><div class="plot" style="height:200px"></div>', '<p><b>見どころ</b>　ゲートに正の電圧をかけると、まず正孔が押しのけられて<b>空乏</b>し、さらに上げると表面のバンドが 2φ<sub>F</sub> まで曲がって電子が集まります（<b>反転</b>）。この反転層が、ソースとドレインをつなぐチャネルです。ドレイン電圧を V<sub>G</sub> − V<sub>T</sub> まで上げると、ドレイン端でチャネルが消え（ピンチオフ）、電流が飽和します。</p><p class="muted small">p 型シリコン基板・300 K。表面電位は電荷の式を数値的に解いて求めています。フラットバンド電圧は 0 V、ドレイン電流は2乗則（μ = 600 cm²/Vs、W/L = 10）です。</p>');
    const ps = el.querySelectorAll('.plot'), c1 = new Canvas(ps[0], 'MOS 構造のバンド図'), c2 = new Canvas(ps[1], 'MOSFET の断面'), c3 = new LinePlot(ps[2], 'ドレイン電流'); let r = null, t = 0; const R = rng(5), E = Array.from({ length: 40 }, () => R());
    const S = controls(cb, [{ k: 'vg', label: 'ゲート電圧 VG', min: -2, max: 4, step: 0.02, v: 2.5, fmt: v => `${v.toFixed(2).replace('-', '−')} V` }, { k: 'vd', label: 'ドレイン電圧 VD', min: 0, max: 4, step: 0.02, v: 0.5, fmt: v => `${v.toFixed(2)} V` }, { k: 'na', label: '基板の濃度 NA', min: 15, max: 17.5, step: 0.1, v: 16.5, fmt: v => conc(10 ** v) }, { k: 'tox', label: '酸化膜の厚さ', min: 2, max: 40, step: 1, v: 15, fmt: v => `${v} nm` }], () => run());
    const K = () => 600 * r.cox * 10, id = (vd) => { const v = S.vg - r.vth; return v <= 0 ? 0 : vd < v ? K() * (v * vd - vd * vd / 2) : K() / 2 * v * v; };
    const run = () => {
      r = mos(10 ** S.na, S.tox * 1e-7, S.vg); const v = S.vg - r.vth; ob.innerHTML = out([['表面の状態', `<b>${r.state}</b>`], ['しきい値電圧 V<sub>T</sub>', `${r.vth.toFixed(3)} V`], ['表面電位 φ<sub>s</sub>', `${r.ps.toFixed(3).replace('-', '−')} V（2φ<sub>F</sub> = ${(2 * r.phiF).toFixed(3)} V）`], ['空乏層の深さ', `${(r.wdep * 1e7).toFixed(0)} nm`], ['反転層の電子', `${sci(-r.qinv / Q, 1)} cm⁻²`], ['ドレイン電流', fmtSI(id(S.vd), 'A')], ['動作領域', v <= 0 ? '遮断' : S.vd < v ? '線形領域' : '飽和領域（ピンチオフ）']]);
      const X = Array.from({ length: 81 }, (_, i) => i * 0.05); c3.set({ x: X, xPlain: true, xName: 'VD =', marks: [{ x: Math.max(0.02, S.vd), label: `VD = ${S.vd.toFixed(2)} V`, color: EF }], panes: [{ label: 'ドレイン電流 ID（横軸 VD [V]）', unit: 'A', lo: 0, hi: 1e-5, series: [{ name: 'ID', color: CH[1], y: X.map(id) }] }] }); c1.draw(); c2.draw();
    };
    c1.draw = () => {
      if (!r || !c1.W) return; const g = c1.begin(), { W, H } = c1, Eg = 1.1245, xM = W * 0.16, xO = W * 0.28, D = 4e-5 * Math.max(0.6, Math.min(3, r.wdep / 2e-5 || 1)), x = (u) => xO + u / D * (W - xO - 8), ef = KB * 300 * Math.log(2.66e19 / 10 ** S.na), vox = S.vg - r.ps, all = [ef - S.vg, Eg - r.ps, -r.ps, Eg, 0], lo = Math.min(...all) - 0.35, hi = Math.max(...all) + 0.5, y = (e) => H - 22 - (e - lo) / (hi - lo) * (H - 34);
      g.fillStyle = 'rgb(255 255 255 / .05)'; g.fillRect(xM, 0, xO - xM, H); g.fillStyle = '#6f7f83'; g.fillRect(0, y(ef - S.vg), xM, H);
      const pr = [...r.prof.filter(p => p[0] < D), [D, Math.abs(r.ps) < 1e-3 ? r.ps : r.prof[r.prof.length - 1][0] < D ? 0 : r.prof.filter(p => p[0] < D).pop()[1]]], ei = ef + r.phiF;
      const pts = (o) => pr.map(([u, p]) => [x(u), y(o - p)]);
      line(g, [[xM, y(Eg + 1.2 - r.ps - vox)], [xO, y(Eg + 1.2 - r.ps)]], '#c9d6d8', 2); line(g, pts(Eg), EL, 2.4); line(g, pts(0), HO, 2.4); line(g, pts(ei), '#8aa6ab', 1.2, [3, 4]); line(g, [[xO, y(ef)], [W, y(ef)]], EF, 1.6, [7, 5]);
      c1.text('Ec', W - 26, y(Eg) - 6, EL); c1.text('Ei', W - 26, y(ei) - 4, '#8aa6ab'); c1.text('EF', W - 26, y(ef) - 4, EF); c1.text('Ev', W - 26, y(0) + 32, HO);
      const n = Math.max(0, Math.min(30, Math.round((Math.log10(Math.max(-r.qinv / Q, 1)) - 9.5) * 7))); for (let i = 0; i < n; i++) dot(g, xO + 5 + (E[i] + 0.1 * Math.sin(t * 3 + i * 2)) * 12 + (i % 3) * 5, y(Eg - r.ps) - 5 - (i % 6) * 5, 1);
      for (let i = 0; i < 22; i++) { const u = r.ps > 0.05 ? r.wdep + (D - r.wdep) * (i + 0.5) / 22 : D * (i + 0.3) / 22 * (r.ps < -0.02 && i < 11 ? 0.12 : 1); if (u < D) dot(g, x(u), y(-(r.prof.find(p => p[0] >= u) || [0, 0])[1]) + 8 + (i * 7 % 13), 0); }
      c1.text('金属', xM / 2, H - 7, TX, 'center'); c1.text('SiO₂', (xM + xO) / 2, H - 7, TX, 'center'); c1.text(`p-Si：${r.state}`, (xO + W) / 2, H - 7, TX, 'center');
    };
    c2.draw = () => {
      if (!r || !c2.W) return; const g = c2.begin(), { W, H } = c2, a = W * 0.24, b = W * 0.76, top = 58, v = S.vg - r.vth;
      g.fillStyle = 'rgb(255 122 92 / .18)'; g.fillRect(10, top, W - 20, H - top - 8); g.fillStyle = 'rgb(63 208 255 / .5)'; g.beginPath(); g.roundRect(W * 0.06, top, a - W * 0.06 + 8, 42, [0, 0, 12, 12]); g.roundRect(b - 8, top, W * 0.94 - b + 8, 42, [0, 0, 12, 12]); g.fill();
      g.fillStyle = '#b9c9cc'; g.fillRect(a, top - 10, b - a, 10); g.fillStyle = '#6f7f83'; g.fillRect(a, top - 28, b - a, 18); c2.text('ゲート', W / 2, top - 15, '#0a1a1d', 'center'); c2.text('ソース n⁺', (W * 0.06 + a) / 2, top + 26, TX, 'center'); c2.text('ドレイン n⁺', (b + W * 0.94) / 2, top + 26, TX, 'center');
      const dep = (f) => 12 + 26 * Math.sqrt(Math.max(0, (Math.min(r.ps, 2 * r.phiF) + f * S.vd) / 1)); if (r.ps > 0.02) { const p = []; for (let i = 0; i <= 30; i++) p.push([a + (b - a) * i / 30, Math.min(H - 12, top + dep(i / 30))]); line(g, p, '#dcebed', 1.2, [4, 4]); }
      if (v > 0) { const sat = S.vd >= v, end = sat ? Math.max(0.82, 1 - 0.06 * (S.vd - v)) : 1, th = (f) => 13 * Math.min(1, v / 2.5) * Math.sqrt(Math.max(0, 1 - f * Math.min(1, (1 - (1 - S.vd / v) ** 2)))); g.fillStyle = EL; g.beginPath(); g.moveTo(a, top); for (let i = 0; i <= 40; i++) { const f = i / 40; g.lineTo(a + (b - a) * f * end, top + Math.max(sat ? 0 : 1, th(f))); } g.lineTo(a + (b - a) * end, top); g.fill();
        if (S.vd > 0) for (let i = 0; i < 14; i++) { const f = (E[i] + t * (0.1 + 0.25 * Math.min(S.vd, v)) ) % 1; dot(g, a + (b - a) * f, top + 4, 1); } if (sat) c2.text('ピンチオフ点', a + (b - a) * end, top + 54, EF, 'center'); }
      c2.text(`VG = ${S.vg.toFixed(2).replace('-', '−')} V`, W / 2, 18, TX, 'center'); c2.text('0 V', (W * 0.06 + a) / 2, 18, TX, 'center'); c2.text(`VD = ${S.vd.toFixed(2)} V`, (b + W * 0.94) / 2, 18, TX, 'center'); c2.text('p 型基板（点線：空乏層の端）', 18, H - 15);
    };
    run(); return { destroy() { c1.destroy(); c2.destroy(); c3.destroy(); }, frame(dt) { t += dt; c1.draw(); c2.draw(); } };
  },
  // ---------------------------------------------------------------- ドリフトと拡散
  tr(el) {
    const [cb, ob] = layout(el, '<div class="plot" style="height:170px"></div><div class="plot" style="height:240px"></div>', '<p><b>見どころ</b>　n 型の試料の一点に光を当てて正孔を作ると、かたまりは電界で流されながら（<b>ドリフト</b>、速さ μE）、広がり（<b>拡散</b>、幅 √(2Dt)）、再結合で減っていきます（寿命 τ）。検出器に届く時刻から μ、幅から D が求まります（ヘインズ・ショックレーの実験）。両者はアインシュタインの関係 D/μ = kT/q で結ばれています。</p><p class="muted small">拡散方程式の解 p(x,t) ∝ (4πDt)^(−1/2) exp[−(x−μEt)²/4Dt − t/τ] と、同じ μ・D・τ で動く粒の乱数シミュレーションを重ねています。</p>');
    const ps = el.querySelectorAll('.plot'), c1 = new Canvas(ps[0], '正孔の粒の動き'), c2 = new Canvas(ps[1], '正孔の密度の分布'), R = rng(23), gauss = () => Math.sqrt(-2 * Math.log(1 - R() * 0.999999)) * Math.cos(2 * Math.PI * R()); let P = [], t = 0, play = true;
    const S = controls(cb, [{ k: 'mat', label: '材料', opts: [['Si', 'Si'], ['Ge', 'Ge'], ['GaAs', 'GaAs']], v: 'Ge' }, { k: 'E', label: '電界 E', min: 0, max: 60, step: 1, v: 20, fmt: v => `${v} V/cm` }, { k: 'T', label: '温度', min: 200, max: 450, step: 5, v: 300, fmt: v => `${v} K` }, { k: 'tau', label: '寿命 τ', min: 0, max: 3, step: 0.05, v: 2, fmt: v => fmtSI(10 ** v * 1e-6, 's') }], () => info());
    const mu = () => MAT[S.mat].mup * (S.T / 300) ** -2.2, D = () => mu() * KB * S.T, LEN = 1.0, X0 = 0.12, XD = 0.72;
    const b = document.createElement('div'); b.className = 'btn-row'; b.innerHTML = '<button type="button" class="btn2" data-a="go">もう一度パルスを入れる</button><button type="button" class="btn2" data-a="pp">一時停止</button>'; ob.before(b); b.addEventListener('click', (e) => { const a = e.target.dataset.a; if (a === 'go') reset(); if (a === 'pp') { play = !play; e.target.textContent = play ? '一時停止' : '動かす'; } });
    let det = [];
    const reset = () => { t = 0; det = []; P = Array.from({ length: 500 }, () => ({ x: X0, y: R() })); }, info = () => { const m = mu(), d = D(), tau = 10 ** S.tau * 1e-6, td = S.E ? (XD - X0) / (m * S.E) : Infinity; ob.innerHTML = out([['移動度 μ', `${m.toFixed(0)} cm²/Vs`], ['拡散係数 D = μkT/q', `${d.toFixed(1)} cm²/s`], ['ドリフト速度 μE', `${sci(m * S.E, 2)} cm/s`], ['拡散長 √(Dτ)', `${fmtSI(Math.sqrt(d * tau) / 100, 'm')}`], ['検出器に届く時刻', S.E ? fmtSI(td, 's') : '届かない（電界 0）']]); };
    c1.draw = () => { if (!c1.W) return; const g = c1.begin(), { W, H } = c1, x = (u) => 10 + u / LEN * (W - 20); g.fillStyle = 'rgb(63 208 255 / .1)'; g.fillRect(10, 26, W - 20, H - 44); g.strokeStyle = '#31525a'; g.strokeRect(10, 26, W - 20, H - 44); line(g, [[x(X0), 14], [x(X0), 26]], EF, 2); c1.text('光パルス', x(X0), 11, EF, 'center'); line(g, [[x(XD), 14], [x(XD), 26]], '#6bea7a', 2); c1.text('検出器', x(XD), 11, '#6bea7a', 'center'); for (const p of P) if (p.x > 0 && p.x < LEN) { g.strokeStyle = HO; g.lineWidth = 1.4; g.beginPath(); g.arc(x(p.x), 34 + p.y * (H - 60), 2.4, 0, 7); g.stroke(); } if (S.E) { c1.text(`電界 E →　${S.E} V/cm`, W - 12, H - 6, TX, 'right'); } c1.text(`t = ${fmtSI(t, 's')}・残り ${P.length} 個`, 12, H - 6); };
    c2.draw = () => {
      if (!c2.W) return; const g = c2.begin(), { W, H } = c2, x = (u) => 10 + u / LEN * (W - 20), h = H * 0.62, m = mu(), d = D(), tau = 10 ** S.tau * 1e-6, s0 = 0.02, sg = Math.sqrt(s0 * s0 + 2 * d * t), amp = s0 / sg * Math.exp(-t / tau), bins = new Array(80).fill(0); for (const p of P) { const k = Math.floor(p.x / LEN * 80); if (k >= 0 && k < 80) bins[k]++; } const pk = 500 * (LEN / 80) / (Math.sqrt(2 * Math.PI) * s0);
      g.fillStyle = 'rgb(255 122 92 / .35)'; bins.forEach((v, k) => { const q = Math.min(1.15, v / pk) * (h - 24); g.fillRect(x(k / 80 * LEN) + 1, h - q, (W - 20) / 80 - 1, q); }); line(g, Array.from({ length: 201 }, (_, i) => { const u = i / 200 * LEN; return [x(u), h - amp * Math.exp(-((u - X0 - m * S.E * t) ** 2) / (2 * sg * sg)) * (h - 24)]; }), '#ffb199', 2.2); line(g, [[10, h], [W - 10, h]], '#31525a', 1); c2.text('正孔の密度 p(x)（棒：粒、線：理論）', 12, 14, TX); for (let i = 0; i <= 10; i += 2) c2.text(`${i / 10} cm`, x(i / 10), h + 13, '#9fb9bd', i === 0 ? 'left' : i === 10 ? 'right' : 'center');
      const tm = Math.max(1e-6, S.E ? 1.9 * (XD - X0) / (m * S.E) : 3e-4); line(g, [[10, H - 8], [W - 10, H - 8]], '#31525a', 1); const mx = Math.max(1e-300, ...det.map(q => q[1])); line(g, det.filter(q => q[0] < tm).map(([a, v]) => [10 + a / tm * (W - 20), H - 8 - (mx > 1e-9 ? v / mx : 0) * (H - h - 36)]), '#6bea7a', 2); c2.text(`検出器の信号（横軸は時刻、右端 ${fmtSI(tm, 's')}${mx > 1e-9 ? `・最大は初めの密度の ${sci(mx, 1)} 倍` : ''}）`, 12, h + 28, '#6bea7a');
    };
    reset(); info(); return { destroy() { c1.destroy(); c2.destroy(); }, frame(dt) {
      if (play) { const m = mu(), d = D(), tau = 10 ** S.tau * 1e-6, T1 = S.E ? 1.9 * (XD - X0) / (m * S.E) : 3e-4, h = T1 / 8 * dt; t += h; const s = Math.sqrt(2 * d * h), k = Math.exp(-h / tau); P = P.filter(() => R() < k); if (t === h) for (const p of P) p.x += 0.02 * gauss(); for (const p of P) { p.x += m * S.E * h + s * gauss(); p.y = Math.min(1, Math.max(0, p.y + 0.03 * gauss())); } const sg = Math.sqrt(4e-4 + 2 * d * t); det.push([t, 0.02 / sg * Math.exp(-t / tau) * Math.exp(-((XD - X0 - m * S.E * t) ** 2) / (2 * sg * sg))]); if (t > T1 * 1.15 || !P.length) reset(); }
      c1.draw(); c2.draw();
    } };
  },
};
