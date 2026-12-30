// 実験室：回路図エディタ＋シミュレーション＋測定（アナログとデジタル）
//   createLab(host, { kind:'a'|'d', doc, set, compact, toast, share, save }) → { destroy }
import { G, PARTS, pinPos, LED_COL, LED_VF, SEG_ON, rot } from './parts.js';
import { Editor, emptyDoc, cleanDoc, cleanSet, paletteHTML } from './editor.js';
import { buildAnalog, wireFlow, analyzeNet } from './net.js';
import { Circuit, logspace, linspace, scopeSpectrum, isFromVf, bodeSummary, sweepMax, sweepBoth, hysteresis } from './engine.js';
import { Logic, truthTable, minimize, sopTeX, X } from './logic.js';
import { Scope, LinePlot, CH } from './plot.js';
import { fmtSI, parseSI, nice125 } from './units.js';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ico = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICO = { select: 'M5 3l14 8-6 2-3 6z', wire: 'M4 18h8V6h8 M4 18m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0 M20 6m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0', del: 'M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', rot: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5', dup: 'M9 9h11v11H9z M5 15H4V4h11v1', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', share: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8', clear: 'M6 6l12 12M18 6L6 18', img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4' };
const COLN = ['CH1', 'CH2', 'CH3', 'CH4'];
const UNIT = { V: 'V', I: 'A', P: 'W', N: 'V' };

export function encodeDoc(kind, doc, set = null) {
  const d = { k: kind, c: doc.c.map(c => [c.id, c.t, c.x, c.y, c.r || 0, c.p]), w: doc.w, ...(set ? { s: set } : {}) };
  const b = new TextEncoder().encode(JSON.stringify(d)); let s = ''; b.forEach(x => { s += String.fromCharCode(x); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeDoc(text) {
  try {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/')), d = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))));
    const doc = cleanDoc({ c: (d.c || []).map(a => ({ id: a[0], t: a[1], x: a[2], y: a[3], r: a[4], p: a[5] })), w: d.w });
    return doc.c.length ? { kind: d.k === 'd' ? 'd' : 'a', doc, set: cleanSet(d.s) } : null;
  } catch { return null; }
}

export function createLab(host, opt) {
  const kind = opt.kind || 'a', dig = kind === 'd', set = opt.set || {}, toast = opt.toast || (() => {});
  const tabs = dig ? [['tc', 'タイミング'], ['tt', '真理値表']] : [['scope', 'オシロ'], ['ac', '周波数応答'], ['dc', 'DC 掃引'], ['op', '測定値']];
  host.classList.add('lab'); host.classList.toggle('is-compact', !!opt.compact);
  host.innerHTML = `
    <div class="lab-main">
      <div class="lab-palette" aria-label="部品">${paletteHTML(dig ? ['io', 'gate', 'block'] : ['passive', 'source', 'semi', 'meter'])}</div>
      <div class="lab-bar" role="toolbar" aria-label="編集">
        ${[['select', '選択・移動'], ['wire', '配線'], ['del', '消す']].map(([k, n]) => `<button type="button" data-tool="${k}" title="${n}">${ico(ICO[k])}<span>${n}</span></button>`).join('')}<i></i>
        ${[['undo', '元に戻す'], ['redo', 'やり直す'], ['rot', '回す（R）'], ['dup', '複製']].map(([k, n]) => `<button type="button" data-act="${k}" title="${n}" aria-label="${n}">${ico(ICO[k])}</button>`).join('')}
        <i></i><button type="button" data-act="share" title="この回路のリンクをコピー" aria-label="この回路のリンクをコピー">${ico(ICO.share)}</button><button type="button" data-act="img" title="図を SVG で保存" aria-label="図を SVG で保存">${ico(ICO.img)}</button><button type="button" data-act="clear" title="すべて消す" aria-label="すべて消す">${ico(ICO.clear)}</button>
      </div>
      <div class="lab-stage"><div class="ed"></div><p class="ed-empty">上の部品を選び、ここを押して置きます。<br>端子からドラッグすると配線できます。</p><div class="ed-tip" hidden></div><div class="ed-zoom">${[['plus', '拡大'], ['minus', '縮小'], ['fit', '全体を表示']].map(([k, n]) => `<button type="button" data-act="${k}" title="${n}" aria-label="${n}">${ico(ICO[k])}</button>`).join('')}</div></div>
      <div class="lab-run">
        <button type="button" class="run" data-act="run"><b></b><span></span></button>
        <button type="button" class="btn2" data-act="reset">t = 0 から</button>
        ${dig ? '<button type="button" class="btn2" data-act="step">1τ 進める</button>' : ''}
        <label class="spd">速さ<input type="range" min="-2" max="2" step="0.1" value="0" data-k="speed" aria-label="シミュレーションの速さ"></label>
        <output class="clock">t = 0</output>
      </div>
      <p class="lab-msg" role="status" hidden></p>
      <div class="lab-prop"></div>
    </div>
    <div class="lab-side">
      <div class="lab-tabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" data-tab="${k}">${n}</button>`).join('')}</div>
      <div class="lab-pane"></div>
    </div>`;
  const $ = (s, el = host) => el.querySelector(s), $$ = (s, el = host) => [...el.querySelectorAll(s)];
  const msg = (t, bad = false) => { const m = $('.lab-msg'); m.hidden = !t; m.textContent = t || ''; m.classList.toggle('bad', bad); };
  let running = !opt.paused, dead = false, raf = 0, tab = set.tab && tabs.some(t => t[0] === set.tab) ? set.tab : tabs[0][0], selected = null, err = null;
  const core = dig ? digital() : analog();
  const ed = new Editor($('.ed'), {
    doc: cleanDoc(opt.doc || emptyDoc()), set: opt.set,
    onChange: (doc, why, c, key) => { if (!ready) return; core.change(doc, why, c, key); if (opt.save) { seenView = JSON.stringify(view()); opt.save(kind, { ...doc, set: view() }, false); } if (why !== 'param') drawProp(); },
    onSelect: (c, s) => { selected = s; if (ready) drawProp(); },
    onTap: (c) => { if (c.t === 'SW' || c.t === 'IN') { const k = c.t === 'SW' ? 'on' : 'v'; ed.setParam(c.id, k, +c.p[k] ? 0 : 1); return true; } return false; },
    onStatus: () => status(),
  });
  let ready = true, seenView = '';
  // いまの測定の設定（回路といっしょに保存し、開き直したときに set として渡す）
  const view = () => cleanSet({ ...core.view(), tab });
  // 測定の設定だけを変えたときも保存する
  const keepView = () => setTimeout(() => { if (dead || !opt.save) return; const s = JSON.stringify(view()); if (s !== seenView) { seenView = s; opt.save(kind, { ...ed.doc, set: view() }, true); } });
  for (const n of ['click', 'change']) host.addEventListener(n, keepView);
  function status() {
    if (!ed) return; const t = ed.tool;
    $$('[data-tool]').forEach(b => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $$('.pal').forEach(b => { const on = typeof t === 'object' && t.place === b.dataset.t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('[data-act="undo"]').disabled = !ed.undoS.length; $('[data-act="redo"]').disabled = !ed.redoS.length;
    const c = ed.sel && ed.sel.id; $('[data-act="rot"]').disabled = !c && typeof t !== 'object'; $('[data-act="dup"]').disabled = !c;
    const tip = $('.ed-tip'), s = typeof t === 'object' ? `${PARTS[t.place].name.replace(/（.*/, '')}を置く場所を押す` : t === 'wire' ? (ed.wstart ? '終点を押す' : '始点から終点へドラッグ（または順に押す）') : t === 'del' ? '消す部品・配線を押す' : ''; tip.hidden = !s; tip.textContent = s;
  }
  // ---------------------------------------------------------------- 選んだ部品の値と測定
  function drawProp() {
    const box = $('.lab-prop'), s = ed.sel, c = s && s.id ? ed.comp(s.id) : null;
    if (!s) { box.innerHTML = `<p class="muted small">${dig ? '入力スイッチは押すと 0 と 1 が切り替わります。部品を押すと設定が出ます。' : '部品を押すと、値の変更と電圧・電流・電力の表示が出ます。スイッチは押すと開閉します。'}</p>`; return; }
    if (!c) { box.innerHTML = `<div class="prop-h"><b>配線</b><span class="live" data-live="wire"></span>${dig ? '' : '<button type="button" class="btn2" data-add="N">この点の電圧をオシロに</button>'}<button type="button" class="btn2 danger" data-act="rm">消す</button></div>`; bindProp(null); return; }
    const d = PARTS[c.t], ps = d.params.filter(q => !q.when || q.when(c.p));
    const meas = !dig && !['GND', 'LB'].includes(c.t);
    box.innerHTML = `<div class="prop-h"><b>${esc(d.hideId ? '' : c.id)}</b> <span class="muted">${esc(d.name.replace(/（.*/, ''))}</span><button type="button" class="btn2 danger" data-act="rm">消す</button></div>
      ${meas ? `<div class="live-row">${[['V', c.t === 'VCC' ? '電圧' : ['NPN', 'PNP'].includes(c.t) ? '電圧 VCE' : ['NMOS', 'PMOS'].includes(c.t) ? '電圧 VDS' : c.t === 'OA' ? '出力電圧' : '電圧'], ['I', ['NPN', 'PNP'].includes(c.t) ? '電流 IC' : ['NMOS', 'PMOS'].includes(c.t) ? '電流 ID' : c.t === 'OA' ? '出力電流' : '電流'], ['P', '電力']].map(([k, n]) => `<div class="live"><span>${n}</span><b data-live="${k}">—</b><button type="button" class="mini2" data-add="${k}" aria-label="${n}をオシロに表示">オシロに表示</button></div>`).join('')}</div><p class="live-x small muted" data-live="x"></p>` : ''}
      ${ps.map(q => field(c, q)).join('')}`;
    bindProp(c);
  }
  function field(c, q) {
    const v = c.p[q.key];
    if (q.opts) return `<div class="pf2"><label>${q.label}</label><select data-p="${q.key}" aria-label="${q.label}">${q.opts.map(([k, n]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
    if (q.text) return `<div class="pf2"><label>${q.label}</label><input type="text" data-p="${q.key}" maxlength="12" value="${esc(v)}" aria-label="${q.label}"></div>`;
    const [a, b] = q.lin || [Math.log10(Math.max(q.min, Math.abs(v || q.def || 1) / 100, 1e-15)), Math.log10(Math.min(q.max, Math.abs(v || q.def || 1) * 100))];
    const neg = !q.lin && v < 0;
    return `<div class="pf2"><label>${q.label}</label><input type="text" inputmode="text" data-p="${q.key}" data-num value="${fmtSI(v, '', 7).replace('−', '-').replace(' ', '')}" aria-label="${q.label}"><span class="u">${q.unit}</span><input type="range" data-r="${q.key}" data-lin="${q.lin ? 1 : 0}" min="${a}" max="${b}" step="${q.int ? 1 : (b - a) / 200}" value="${q.lin ? v : Math.log10(Math.abs(v) || 10 ** a)}" ${neg ? 'disabled' : ''} aria-label="${q.label}（つまみ）"></div>`;
  }
  function bindProp(c) {
    $('.lab-prop [data-act="rm"]')?.addEventListener('click', () => ed.removeSel());
    $$('.lab-prop [data-add]').forEach(b => b.addEventListener('click', () => core.addProbe(b.dataset.add, c, ed.sel)));
    if (!c) return;
    $$('.lab-prop [data-p]').forEach(i => i.addEventListener('change', () => {
      const q = PARTS[c.t].params.find(x => x.key === i.dataset.p), cc = ed.comp(c.id); if (!cc) return;
      let v = i.value;
      if (q.opts) { v = q.opts.find(o => String(o[0]) === v)[0]; } else if (q.text) v = v.trim() || q.def;
      else { v = parseSI(v); if (!Number.isFinite(v) || v < q.min || v > q.max) { toast(`${q.label}は ${fmtSI(q.min, q.unit)} 〜 ${fmtSI(q.max, q.unit)} の数で入れてください（例：4.7k、10u）`); drawProp(); return; } if (q.int) v = Math.round(v); }
      ed.setParam(c.id, q.key, v); drawProp();
    }));
    $$('.lab-prop [data-r]').forEach(r => { let first = true; r.addEventListener('input', () => {
      const q = PARTS[c.t].params.find(x => x.key === r.dataset.r); let v = r.dataset.lin === '1' ? +r.value : 10 ** +r.value; v = Math.min(q.max, Math.max(q.min, +v.toPrecision(3))); if (q.int) v = Math.round(v);
      ed.setParam(c.id, q.key, v, first); first = false; $(`.lab-prop [data-p="${q.key}"]`).value = fmtSI(v, '', 7).replace('−', '-').replace(' ', '');
    }); r.addEventListener('change', () => { first = true; }); });
  }
  // ---------------------------------------------------------------- 共通の操作
  const act = {
    undo: () => ed.undo(), redo: () => ed.redo(), dup: () => ed.duplicate(), fit: () => ed.fit(), plus: () => ed.zoomAt(1.25), minus: () => ed.zoomAt(0.8),
    rot: () => { if (typeof ed.tool === 'object') ed.placeR = ((ed.placeR || 0) + 1) & 3; else ed.rotateSel(); },
    clear: () => { ed.clear(); toast('すべて消しました（「元に戻す」で戻せます）'); },
    share: () => opt.share && opt.share(`lab=c:${encodeDoc(kind, ed.doc, view())}`),
    img: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ed.exportSVG()], { type: 'image/svg+xml' })); a.download = 'faradaya-回路図.svg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
    run: () => { if (err) core.restart(); else { running = !running; } runBtn(); }, reset: () => { core.restart(); }, step: () => { running = false; runBtn(); core.one(); },
  };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    if (b.dataset.tool) ed.setTool(b.dataset.tool); else if (b.classList.contains('pal')) ed.setTool(typeof ed.tool === 'object' && ed.tool.place === b.dataset.t ? 'select' : { place: b.dataset.t });
    else if (b.dataset.tab) { tab = b.dataset.tab; drawTab(); } else if (b.dataset.act && act[b.dataset.act]) act[b.dataset.act]();
  });
  $('[data-k="speed"]').addEventListener('input', (e) => { core.speed = 10 ** +e.target.value; });
  function runBtn() { const b = $('.run'); b.classList.toggle('on', running && !err); b.querySelector('span').textContent = running && !err ? '止める' : '動かす'; b.setAttribute('aria-label', running && !err ? 'シミュレーションを止める' : 'シミュレーションを動かす'); }
  let pane = null;
  function drawTab() { $$('.lab-tabs button').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); if (pane && pane.destroy) pane.destroy(); pane = core.tabs[tab]($('.lab-pane')); }
  let last = 0;
  const loop = (now) => { if (dead) return; const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now; if (document.visibilityState !== 'hidden') { try { core.frame(dt, running && !err); } catch (e) { err = e; msg(e.message, true); runBtn(); console.error(e); } if (pane && pane.frame) pane.frame(dt); } raf = requestAnimationFrame(loop); };

  // ================================================================ アナログ
  function analog() {
    let net = null, sim = null, flow = null, ph = null, cph = null, vmax = 5, imax = 1e-9, rev = 0;
    let win = set.win || 5e-3, h = win / 1000, acc = 0, fmax = 0, note = ''; const buf = { t: [], y: new Map() };
    let probes = (set.ch || []).map(parseProbe).filter(Boolean), gone = []; for (const p of probes) if ((set.cpl || []).includes(p.key)) p.ac = true;   // gone：部品といっしょに消えたチャンネル（「元に戻す」で戻す）
    function parseProbe(s) { const m = /^([VIPN]):([A-Za-z]\w*)(?:\.(\d))?$/.exec(s); return m ? { k: m[1], id: m[2], pin: +(m[3] || 0), key: s } : null; }
    const read = (p) => { const el = sim && sim.el(p.id); if (!el) return NaN; return p.k === 'N' ? sim.v(el.n[p.pin] ?? -1) : p.k === 'V' ? sim.elV(el) : p.k === 'I' ? sim.elI(el) : sim.elP(el); };
    const pname = (p) => (p.k === 'N' ? `${p.id}.${['a', 'b', 'c', 'd'][p.pin]}の電位` : `${p.id}の${{ V: '電圧', I: '電流', P: '電力' }[p.k]}`);
    function setH() { const fs = net.els.filter(e => (e.k === 'V' || e.k === 'I') && ['sin', 'sq', 'tri', 'saw'].includes(e.p.w)).map(e => e.p.f).filter(f => f > 0); fmax = Math.max(0, ...fs); h = Math.min(win / 1000, ...fs.map(f => 1 / f / 100)); if (win / h > 60000) h = win / 60000; }
    function rebuild(doc, why) {
      err = null; net = buildAnalog(doc); flow = wireFlow(net.A); ph = new Float64Array(net.A.edges.length); cph = new Map();
      const live = (p) => net.els.some(e => e.id === p.id); probes.forEach((p, i) => { if (!live(p)) gone.push({ p, i }); }); probes = probes.filter(live);
      if (why === 'undo') gone = gone.filter(({ p, i }) => { if (!live(p)) return true; if (probes.length < 4 && !probes.some(q => q.key === p.key)) probes.splice(i, 0, p); return false; });
      sim = null; rev++;
      if (net.empty) { msg(''); clearBuf(); runBtn(); ed.paintFlow(null); return; }
      sim = new Circuit(net.els, net.nn); start();
    }
    function start() { err = null; clearBuf(); vmax = 1; imax = 1e-9; setH(); try { sim.start(!!set.op); note = ''; msg(net.warn.join('。')); } catch (e) { err = e; msg(e.message, true); } push(); runBtn(); }
    // 波形を信用できないときの知らせ：電源の1周期に対して刻みが粗い／回路の動きが刻みより速い
    function rough() { return fmax * h > 1 / 19 ? `電源の周波数（${fmtSI(fmax, 'Hz')}）に対して横軸が広すぎるため、波形は正しくありません。横軸を縮めてください` : sim.coarse ? 'この回路には、計算の刻みより速い動き（高い周波数の振動など）があるため、波形は正しくない可能性があります。横軸を縮めてください' : ''; }
    function clearBuf() { buf.t = []; buf.y = new Map(probes.map(p => [p.key, []])); if (scope) scope.setData(buf.t, chs()); }
    function push() { if (!sim || err) return; buf.t.push(sim.t); for (const p of probes) buf.y.get(p.key).push(read(p)); }
    let scope = null, chMeta = new Map();
    function chs() { return probes.map(p => { const m = chMeta.get(p.key) || { per: 0, mid: 0 }; chMeta.set(p.key, m); m.name = pname(p); m.unit = UNIT[p.k]; m.ac = !!p.ac; m.y = buf.y.get(p.key) || []; return m; }); }
    function trim() { const keep = 2.2 * win, t = buf.t; if (t.length > 4000 && t[t.length - 1] - t[0] > keep * 1.5) { let i = 0; while (t[t.length - 1] - t[i] > keep) i++; buf.t = t.slice(i); for (const [k, y] of buf.y) buf.y.set(k, y.slice(i)); if (scope) scope.setData(buf.t, chs()); } }
    const C = {
      speed: 1,
      init() { rebuild(ed.doc); },
      view() { const a = C.acSet, d = C.dcSet, [id, key] = d ? d.x.split('.') : [], [id2, key2] = d && d.x2 ? d.x2.split('.') : []; return { win, op: set.op, stop: set.stop, speed: set.speed, ch: probes.map(p => p.key), cpl: probes.filter(p => p.ac).map(p => p.key), trg: C.trg || set.trg, mode: C.mode, ac: a ? { src: a.src, f0: a.f0, f1: a.f1, ch: [a.out] } : set.ac, dc: d ? { id, key, a: d.a, b: d.b, log: d.log, logY: d.logY, ch: d.outs, id2, key2, vals2: d.vals2 } : set.dc }; },
      change(doc, why, c, key) {
        if (why !== 'param') { rebuild(doc, why); if (tab !== 'scope') drawTab(); else if (pane && pane.chips) pane.chips(); return; }
        const el = sim && sim.el(c.id); if (!el) return;
        if (c.t === 'LED') { el.p = { ...el.p, vf: LED_VF[c.p.col] }; } else if (c.t === 'VCC') el.p = { w: 'dc', v: c.p.v }; else if (c.t === 'PNP' || c.t === 'PMOS') el.p = { ...c.p, pnp: c.t === 'PNP', pmos: c.t === 'PMOS' }; else el.p = { ...c.p };
        if (el.k === 'C') sim.Q.set(sim.mulB(sim.x, new Float64Array(sim.N)));
        if (el.k === 'D') { const n = el.p.n || 1; const st = el.st; el.K.make(el); el.st = st; el.m.n = n; el.m.is = isFromVf(el.p.vf ?? 0.7, n); }
        net.els.find(e => e.id === c.id).p = el.p; sim.buildB(); sim.mulB(sim.x, sim.Q); sim.z.fill(0); sim.touch(); rev++;
        if (key === 'f' || key === 'w') setH();
        if (err) start(); if (pane && pane.dirty) pane.dirty();
        if (key === 'w') drawProp();
      },
      restart() { if (sim) { running = true; start(); runBtn(); } else rebuild(ed.doc); },
      frame(dt, go) {
        if (!sim) return;
        if (go) {
          const rate = win / (set.speed ? win / set.speed : 4) * C.speed; acc = Math.min(acc + rate * dt, win);
          const t0 = performance.now(); let n = 0;
          while (acc >= h) { sim.step(h); push(); acc -= h; n++; if ((n & 15) === 0 && performance.now() - t0 > 14) { acc = 0; C.slow = true; break; } }
          trim();
          const r = rough(); if (r !== note) { note = r; msg([...net.warn, r].filter(Boolean).join('。'), !!r); }
          if (set.stop && sim.t >= win * 1.02) { running = false; runBtn(); }
        }
        paint(go ? dt : 0);
        $('.clock').textContent = `t = ${fmtSI(sim.t, 's')}`;
      },
      addProbe(k, c, s) {
        let key;
        if (c) key = k === 'V' && c.t === 'VCC' ? `N:${c.id}.0` : `${k}:${c.id}`;
        else { const w = ed.doc.w[s.w], a = net.A.at(w[0], w[1]), q = net.A.pins.find(q => net.A.netOf[q.a] === net.A.netOf[a] && net.els.some(e => e.id === q.c.id)); if (!q) { toast('この配線はどの部品にもつながっていません'); return; } key = `N:${q.c.id}.${q.i}`; }
        if (probes.some(p => p.key === key)) { toast('もう表示しています'); return; }
        if (probes.length >= 4) { toast('オシロに出せるのは4つまでです。下の ✕ で外してから足してください'); return; }
        probes.push(parseProbe(key)); clearBuf(); tab = 'scope'; drawTab();
      },
      get sim() { return sim; },
    };
    // ---------- 図の上の表示
    function paint(dt) {
      if (err) { ed.paintFlow(null); ed.paintWires(null); return; }
      let vm = 0; for (let i = 0; i < net.nn; i++) vm = Math.max(vm, Math.abs(sim.x[i])); vmax = Math.max(vm, vmax * 0.995, 1e-3);
      ed.paintWires((n) => { const k = net.node.get(n); if (k == null) return ''; const v = sim.v(k), r = Math.min(1, Math.abs(v) / vmax); return `color-mix(in srgb, var(${v >= 0 ? '--vpos' : '--vneg'}) ${Math.round(r * 100)}%, var(--vzero))`; });
      const cur = flow((id, i) => { const el = sim.el(id); return el && el.I ? el.I[i] : 0; });
      let im = 0; for (const c of cur) im = Math.max(im, Math.abs(c)); imax = Math.max(im, imax * 0.99, 1e-12);
      const spd = (i) => Math.sign(i) * Math.min(1, Math.sqrt(Math.abs(i) / imax)) * 55 * dt;
      const E = net.A.edges.map((e, k) => { ph[k] += spd(cur[k]); const a = net.A.P[e.a], b = net.A.P[e.b]; return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, i: cur[k], ph: ph[k] }; });
      const D = [];
      for (const c of ed.doc.c) { const el = sim.el(c.id); if (!el || !el.I || c.t === 'VCC') continue; pinPos(c).forEach(([x, y], i) => { const k = c.id + i, I = el.I[i] || 0; cph.set(k, (cph.get(k) || 0) + spd(I)); const [bx, by] = body(c, i); D.push({ x0: x, y0: y, x1: bx, y1: by, i: I, ph: cph.get(k) }); }); }
      ed.paintFlow(E, D, imax);
      for (const c of ed.doc.c) if (c.t === 'LED') { const g = ed.compEls.get(c.id)?.querySelector('.glow'), el = sim.el(c.id); if (g && el) { g.style.fill = LED_COL[c.p.col]; g.style.opacity = Math.min(0.9, Math.sqrt(Math.max(0, el.I[0]) / 0.015)); } }
      // 選んだ部品の瞬時値
      const s = ed.sel; if (!s) return;
      if (s.id) { const el = sim.el(s.id); if (!el) return; const t = (k, v) => { const e = $(`[data-live="${k}"]`); if (e) e.textContent = v; }; t('V', fmtSI(el.k === 'V' && ed.comp(s.id)?.t === 'VCC' ? sim.v(el.n[0]) : sim.elV(el), 'V')); t('I', fmtSI(sim.elI(el), 'A')); const P = sim.elP(el); t('P', fmtSI(P, 'W')); t('x', extra(el, P)); }
      else { const w = ed.doc.w[s.w], e = $('[data-live="wire"]'); if (w && e) { const n = net.node.get(net.A.netOf[net.A.at(w[0], w[1])]), I = net.A.edges.map((q, k) => [q, Math.abs(cur[k])]).filter(([q]) => q.w === s.w).map(q => q[1]), lo = Math.min(...I), hi = Math.max(...I); e.textContent = `電位 ${n == null ? '—' : fmtSI(sim.v(n), 'V')}・電流 ${!I.length ? '—' : hi - lo > 1e-3 * hi && hi > 1e-12 ? `${fmtSI(lo, 'A')} 〜 ${fmtSI(hi, 'A')}（枝分かれの前後で違う）` : fmtSI(hi, 'A')}`; } }
    }
    function extra(el, P) {
      const a = [];
      if (el.k === 'Q') { const pol = el.p.pnp ? -1 : 1; a.push(`VBE = ${fmtSI(pol * el.st.be, 'V')}`, `IB = ${fmtSI(el.I[0], 'A')}`, el.st.be < 0.5 ? '遮断領域' : el.st.bc > 0.4 ? '飽和領域' : '活性領域', `gm = ${fmtSI(el.st.gm, 'S')}`); }
      else if (el.k === 'M') a.push(`VGS = ${fmtSI((el.p.pmos ? -1 : 1) * el.st.gs, 'V')}`, `${el.st.region}領域`, `gm = ${fmtSI(el.st.gm, 'S')}`);
      else if (el.k === 'C') a.push(`蓄えたエネルギー ½CV² = ${fmtSI(0.5 * el.p.c * sim.elV(el) ** 2, 'J')}`); else if (el.k === 'L') a.push(`蓄えたエネルギー ½LI² = ${fmtSI(0.5 * el.p.l * sim.elI(el) ** 2, 'J')}`);
      else if (el.k === 'OA') a.push(`入力の差 = ${fmtSI(sim.v(el.n[0]) - sim.v(el.n[1]), 'V')}`, el.st.reg ? '出力が飽和しています' : '');
      if (P < -1e-15) a.push('電力が負：回路へ電力を供給しています');
      return a.filter(Boolean).join('・');
    }
    // 端子から部品の中へ向かう線の先（電流の粒の通り道）
    function body(c, i) { const p = pinPos(c); if (p.length === 2) return [c.x, c.y]; if (['NPN', 'PNP', 'NMOS', 'PMOS'].includes(c.t)) { const [x, y] = rot(i ? [0, 0] : [0, 0], c.r || 0); return [c.x + x, c.y + y]; } return c.t === 'OA' ? [c.x, c.y] : c.t === 'POT' ? [c.x, c.y] : c.t === 'T' || c.t === 'E' || c.t === 'G' ? [p[i][0] + Math.sign(c.x - p[i][0]), p[i][1]] : [c.x, c.y]; }

    // ---------- タブ
    const srcs = () => net && net.els.filter(e => (e.k === 'V' || e.k === 'I')) || [];
    const outOpts = (cur) => { const o = []; for (const e of net ? net.els : []) { if (e.k !== 'OA') o.push([`V:${e.id}`, `${e.id} の電圧`]); if (['Q', 'M', 'OA'].includes(e.k)) e.n.forEach((_, i) => o.push([`N:${e.id}.${i}`, `${e.id} の${{ Q: ['ベース', 'コレクタ', 'エミッタ'], M: ['ゲート', 'ドレイン', 'ソース'], OA: ['＋入力', '−入力', '出力'] }[e.k][i]}の電位`])); else if (e.k === 'R' && e.n[1] !== -1) o.push([`N:${e.id}.1`, `${e.id} の右（下）端の電位`]); o.push([`I:${e.id}`, `${e.id} の電流`]); o.push([`P:${e.id}`, `${e.id} の電力`]); } if (cur && !o.some(x => x[0] === cur)) { const p = parseProbe(cur); if (p) o.unshift([cur, pname(p)]); } return o; };
    const selHTML = (k, opts, v) => `<select data-k="${k}">${opts.map(([a, b]) => `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    C.tabs = {
      scope(box) {
        box.innerHTML = `<div class="plot scope"></div><div class="sc-ctl"><div class="seg2"><button type="button" data-z="-1" aria-label="横軸を縮める（時間を細かく見る）">−</button><span class="tdiv"></span><button type="button" data-z="1" aria-label="横軸を広げる">＋</button></div><div class="seg2 modes">${[['yt', '波形'], ['xy', 'X-Y'], ['fft', 'スペクトル']].map(([k, n]) => `<button type="button" data-m="${k}">${n}</button>`).join('')}</div><label class="ck"><input type="checkbox" data-k="trig" checked> 波形を止めて見る（トリガ）</label><span class="sc-trg"><select data-k="tsrc" aria-label="トリガに使うチャンネル"></select><button type="button" class="btn small" data-k="tslope"></button><label>レベル<input data-k="tlevel" placeholder="自動" autocomplete="off"></label></span></div><p class="an-note sc-fft" hidden></p><div class="sc-ch"></div>`;
        const plot = $('.plot', box), fnote = $('.sc-fft', box); let mode = 'yt', fft = null, fkey = ''; scope = new Scope(plot); scope.win = win; scope.setData(buf.t, chs());
        const tdiv = () => { $('.tdiv', box).textContent = `${fmtSI(win / 10, 's')}/div`; }; tdiv();
        // トリガの設定（タブを移っても残す）。レベルを空にすると、振れ幅の中央に自動で合わせる
        const trg = C.trg = C.trg || { src: 0, slope: 1, level: null, ...set.trg }; $('[data-k="trig"]', box).checked = !trg.off;
        const trgUI = () => {
          if (trg.src >= probes.length) { trg.src = 0; trg.level = null; }
          const q = (k) => $(`[data-k="${k}"]`, box); q('tsrc').innerHTML = probes.map((p, i) => `<option value="${i}" ${i === trg.src ? 'selected' : ''}>${COLN[i]}</option>`).join('');
          q('tslope').textContent = trg.slope > 0 ? '↑ 立ち上がり' : '↓ 立ち下がり'; q('tlevel').value = trg.level == null ? '' : fmtSI(trg.level, '', 5).replace(' ', '');
          $('.sc-trg', box).hidden = mode === 'fft' || !probes.length || !q('trig').checked;
        };
        const chips = () => { trgUI(); const cols = ['今', '振れ幅 Vpp', '平均', '実効値', '周波数', ...(probes.length > 1 ? ['位相（CH1比）'] : [])];
          $('.sc-ch', box).innerHTML = probes.length ? `<table class="mt sct" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader"></th>${cols.map(c => `<th role="columnheader">${c}</th>`).join('')}<th role="columnheader"></th></tr></thead><tbody role="rowgroup">${probes.map((p, i) => `<tr role="row" data-i="${i}"><th role="rowheader"><i style="background:${CH[i]}"></i>${COLN[i]} ${esc(pname(p))} <button type="button" class="mini2" data-ac="${i}" aria-pressed="${!!p.ac}" aria-label="${esc(pname(p))}を交流分だけにする（AC 結合）">${p.ac ? 'AC' : 'DC'}</button></th>${cols.map(c => `<td role="cell" data-l="${c}"></td>`).join('')}<td role="cell" class="rm"><button type="button" class="mini2" data-rm="${i}" aria-label="${esc(pname(p))}を外す">✕</button></td></tr>`).join('')}</tbody></table><p class="muted small sc-note"></p>` : ''; $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { const i = +b.dataset.rm; probes.splice(i, 1); if (i === trg.src) { trg.src = 0; trg.level = null; } else if (i < trg.src) trg.src--; clearBuf(); chips(); })); $$('[data-ac]', box).forEach(b => b.addEventListener('click', () => { const i = +b.dataset.ac, p = probes[i]; p.ac = !p.ac; if (i === trg.src) trg.level = null; chs(); chips(); $(`[data-ac="${i}"]`, box).focus(); })); };
        const setMode = (m) => { mode = C.mode = m; $$('.modes button', box).forEach(b => { b.classList.toggle('on', b.dataset.m === m); b.setAttribute('aria-pressed', b.dataset.m === m); }); if (fft) { fft.destroy(); fft = null; } fkey = ''; fnote.hidden = m !== 'fft'; $('.sc-ch', box).hidden = m === 'fft'; if (scope) scope.destroy(); if (m === 'fft') { scope = null; fft = new LinePlot(plot, 'スペクトル'); } else { scope = new Scope(plot); scope.mode = m; scope.win = win; scope.trig = $('[data-k="trig"]', box).checked; scope.set = trg; scope.setData(buf.t, chs()); } trgUI(); };
        setMode(C.mode || set.mode || 'yt'); chips();
        $$('.modes button', box).forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));
        $('[data-k="trig"]', box).addEventListener('change', (e) => { trg.off = !e.target.checked; if (scope) scope.trig = e.target.checked; trgUI(); });
        const retrig = () => { if (scope) scope.last = null; trgUI(); };
        $('[data-k="tsrc"]', box).addEventListener('change', (e) => { trg.src = +e.target.value; trg.level = null; retrig(); });
        $('[data-k="tslope"]', box).addEventListener('click', () => { trg.slope = -trg.slope; retrig(); });
        $('[data-k="tlevel"]', box).addEventListener('change', (e) => { const v = e.target.value.trim(), x = v ? parseSI(v) : null; if (v && !Number.isFinite(x)) toast('レベルは 2.5 や 100m のように書きます。空にすると自動です'); else trg.level = x; retrig(); });
        $$('[data-z]', box).forEach(b => b.addEventListener('click', () => { win = nice125(win / 10, +b.dataset.z) * 10; setH(); clearBufKeep(); if (scope) { scope.win = win; scope.setData(buf.t, chs()); } tdiv(); }));
        const clearBufKeep = () => { if (!running) { if (set.stop) return; } };
        let k = 0;
        return { chips, destroy() { if (scope) scope.destroy(); if (fft) fft.destroy(); scope = null; },
          frame(dt) {
            k += dt; if (scope) { if (scope.t !== buf.t) scope.setData(buf.t, chs()); scope.draw(); }
            if (k < 0.2) return; k = 0;
            if (fft) {
              const key = `${buf.t.length}|${buf.t[buf.t.length - 1]}|${probes.map(p => p.key)}`; if (key === fkey) return; fkey = key;
              const sp = probes.length && buf.t.length > 1 ? scopeSpectrum(buf.t, probes.map(p => buf.y.get(p.key))) : null;
              if (!sp) { fft.set({ x: [], panes: [], empty: probes.length ? '波形をためています' : '部品を選んで「オシロに表示」を押すと、スペクトルが出ます' }); fnote.textContent = ''; return; }
              const unit = (p) => UNIT[p.k];
              fft.set({ x: sp.f, xUnit: 'Hz', xName: 'f', panes: [{ label: '振幅スペクトル（直流分を除く）', unit: probes.every(p => unit(p) === unit(probes[0])) ? unit(probes[0]) : '', lo: 0, series: sp.a.map((y, i) => ({ name: pname(probes[i]), color: CH[i], y })) }] });
              fnote.innerHTML = `${sp.peaks.map((P, i) => `${COLN[i]} ${esc(pname(probes[i]))}：${P.length ? P.slice(0, 5).map(q => `${q.rough ? '約 ' : ''}${fmtSI(q.f, 'Hz', q.rough ? 2 : 4)} で ${q.rough ? '約 ' : ''}${fmtSI(q.a, unit(probes[i]), q.rough ? 2 : 3)}`).join('、') : '交流成分なし'}`).join('<br>')}<br><span class="muted small">大きい順に5つまで。値は振幅（片側）。分解能 ${fmtSI(sp.df, 'Hz')}、調べられる上限 ${fmtSI(sp.fmax, 'Hz')}、ハン窓・${sp.n}点${sp.peaks.some(P => P.slice(0, 5).some(q => q.rough)) ? '。「約」は、周期の数が足りないか隣の山と近くて、正確でない値です。しばらく待つか、横軸を広げてください' : ''}</span>`;
            }
            if (scope) {
              const cs = chs(), ms = cs.map(c => scope.measure(c));
              $$('.sc-ch tr[data-i]', box).forEach(tr => { const i = +tr.dataset.i, c = cs[i], m = c && ms[i], td = $$('td', tr); if (!c) return; td[0].textContent = fmtSI(c.y[c.y.length - 1], c.unit); if (!m) return;
                td[1].textContent = fmtSI(m.pp, c.unit); td[2].textContent = fmtSI(Math.abs(m.mean) < m.pp * 1e-3 ? 0 : m.mean, c.unit); td[3].textContent = fmtSI(m.rms, c.unit); td[4].textContent = m.f ? fmtSI(m.f, 'Hz') : '—';
                if (cs.length > 1) { const d = i ? scope.phase(cs[0], c, ms[0], m) : null; td[5].textContent = !i ? '基準' : d == null ? '—' : `${(Math.abs(d) < 0.05 ? 0 : d).toFixed(1).replace('-', '−')}°`; } });
              const nt = $('.sc-note', box); if (nt) nt.textContent = (cs.some(c => c.ac) ? 'AC の行は、波形と実効値から直流分を除いています（「今」と「平均」は直流分を含む値）。' : '') + (ms.some(m => m && !m.T && m.pp > 1e-6 * Math.abs(m.hi)) ? '周波数が「—」の行は、くり返しが見つからないため、平均と実効値は画面に出ている範囲の値です。' : '');
            }
          } };
      },
      // 周波数応答の最初の出力：入力を変えると変わる所を選ぶ（電源の両端などを選ぶと、応答がいつも 0 か 1 になる）
      ac(box) {
        const firstOut = (a, list) => { try { const s2 = new Circuit(net.els.map(e => ({ ...e })), net.nn), r = s2.ac(a.src, [Math.sqrt(a.f0 * a.f1)])[0], src = new Set(srcs().map(s => s.id)); return list.find(c => { const p = parseProbe(c), e = s2.el(p.id); if (src.has(p.id)) return false; const v = (n) => (n < 0 ? [0, 0] : [r.re[n], r.im[n]]), [i, j] = p.k === 'N' ? [p.pin, -1] : e.k === 'Q' || e.k === 'M' ? [1, 2] : e.k === 'E' || e.k === 'G' ? [2, 3] : [0, 1], x = v(e.n[i]), y = j < 0 ? [0, 0] : v(e.n[j]); return Math.hypot(x[0] - y[0], x[1] - y[1]) > 1e-9; }); } catch { return null; } };
        const S = srcs(); if (!S.length) { box.innerHTML = '<p class="muted pad">入力にする電圧源か電流源を置くと、周波数応答を調べられます。</p>'; return null; }
        const a = C.acSet = C.acSet || { src: set.ac?.src, f0: set.ac?.f0 || 10, f1: set.ac?.f1 || 1e6, out: (set.ac?.ch || [])[0] };
        if (!S.some(s => s.id === a.src)) a.src = (S.find(s => s.p.w && s.p.w !== 'dc') || S[0]).id;
        const opts = outOpts(a.out).filter(o => o[0][0] !== 'P'); if (!a.out || !net.els.some(e => e.id === a.out.split(/[:.]/)[1])) a.out = firstOut(a, [...(set.ch || []).filter(c => opts.some(o => o[0] === c)), ...opts.map(o => o[0])].filter(c => c[0] !== 'I')) || opts[0][0];
        box.innerHTML = `<div class="an-ctl"><label>入力${selHTML('src', S.map(s => [s.id, s.id]), a.src)}</label><label>出力${selHTML('out', opts, a.out)}</label><label>周波数<input data-k="f0" value="${fmtSI(a.f0).replace(' ', '')}"></label><label>〜<input data-k="f1" value="${fmtSI(a.f1).replace(' ', '')}"> Hz</label></div><div class="plot bode"></div><p class="an-note"></p><p class="muted small">動作点で小信号に直線化し、入力の電源だけを振幅 1・位相 0° として計算しています（ほかの電源の交流分は 0）。</p>`;
        const pl = new LinePlot($('.plot', box), 'ボード線図'); let seen = -1;
        const run = () => {
          seen = rev; const note = $('.an-note', box);
          try {
            const s2 = new Circuit(net.els.map(e => ({ ...e })), net.nn), p = parseProbe(a.out), el = s2.el(p.id), v = (r, n) => (n < 0 ? [0, 0] : [r.re[n], r.im[n]]);
            const pick = (r) => { if (p.k === 'N') return v(r, el.n[p.pin]); if (p.k === 'V') { const [i, j] = el.k === 'Q' || el.k === 'M' ? [1, 2] : el.k === 'E' || el.k === 'G' ? [2, 3] : [0, 1]; const x = v(r, el.n[i]), y = v(r, el.n[j]); return [x[0] - y[0], x[1] - y[1]]; } return acI(s2, el, r); };
            const R = s2.ac(a.src, logspace(a.f0, a.f1, 241), r => Math.hypot(...pick(r))), f = R.map(r => r.f), H = R.map(pick), mag = H.map(([x, y]) => 20 * Math.log10(Math.hypot(x, y) || 1e-30)); let prev = 0; const ph = H.map(([x, y], i) => { let d = Math.atan2(y, x) * 180 / Math.PI; if (i) { while (d - prev > 180) d -= 360; while (d - prev < -180) d += 360; } prev = d; return d; });
            const B = bodeSummary(f, mag), { top, cut } = B; if (B.zero) { pl.set({ x: [], panes: [], empty: '出力に交流分が出ていません' }); note.textContent = 'この入力を変えても、選んだ出力は変わりません。入力と出力の選び方、部品のつながりを確かめてください。'; return; }
            const unst = s2.nonlinear || s2.els.some(e => e.k === 'G' || e.k === 'E') ? s2.unstable() : false, unit = p.k === 'I' ? '（A/入力1）' : '';
            pl.set({ x: f, logX: true, xUnit: 'Hz', xName: 'f =', marks: unst ? [] : cut.slice(0, 2).map(c => ({ x: c, label: `−3 dB ${fmtSI(c, 'Hz')}` })), panes: [{ label: `利得 [dB]${unit}`, plain: true, unit: ' dB', step: 20, min: top - 120, series: [{ name: '利得', color: CH[1], y: mag }] }, { label: '位相 [°]', plain: true, unit: '°', step: 45, series: [{ name: '位相', color: CH[0], y: ph }] }] });
            if (unst) { note.textContent = 'この動作点は不安定で、実際の回路はここにとどまりません（発振するか、別の状態に移ります）。グラフは、仮にとどまったとしたときの計算値です。実際の動きは「オシロ」で確かめてください。'; return; }
            note.textContent = `最大 ${(Math.abs(top) < 5e-3 ? 0 : top).toFixed(2).replace('-', '−')} dB（${fmtSI(10 ** (top / 20), '', 4)}倍、f = ${fmtSI(B.f, 'Hz')}）${cut.length ? `・−3 dB：${cut.map(c => fmtSI(c, 'Hz', 4)).join('、')}` : ''}${B.kind ? `・${B.kind === 'stop' ? `谷 ${fmtSI(B.f0, 'Hz', 4)}・阻止帯域の幅` : '帯域幅'} ${fmtSI(B.bw, 'Hz')}（Q ≈ ${+B.Q.toPrecision(3)}）` : ''}${B.edge ? '。最大が範囲の端にあるので、−3 dB の周波数は決められません。周波数の範囲を広げてください（理想の積分回路のように、広げても決まらない特性もあります）' : ''}`;
          } catch (e) { pl.set({ x: [], panes: [], empty: '計算できませんでした' }); note.textContent = e.message; }
        };
        bindK(box, a, run); run(); return { destroy: () => pl.destroy(), frame: () => { if (seen !== rev) run(); } };
      },
      dc(box) {
        const cand = []; for (const c of ed.doc.c) if (net && net.els.some(e => e.id === c.id)) for (const q of PARTS[c.t].params) if (!q.opts && !['t0', 'v0', 'i0', 'ph', 'd', 'f', 'a', 'off', 'gbw', 'l', 'c'].includes(q.key)) cand.push([`${c.id}.${q.key}`, `${c.id} の${q.label.replace(/（.*/, '')}`]);
        if (!cand.length) { box.innerHTML = '<p class="muted pad">電源や抵抗を置くと、その値を変えたときの特性を調べられます。</p>'; return null; }
        const D = set.dc, s = C.dcSet = C.dcSet || { x: D && `${D.id}.${D.key}`, a: D?.a ?? 0, b: D?.b ?? 10, log: !!D?.log, outs: (D?.ch || []).slice(), x2: D?.id2 ? `${D.id2}.${D.key2}` : '', vals2: D?.vals2 || '', logY: !!D?.logY };
        if (!cand.some(c => c[0] === s.x)) { const S = srcs().filter(e => ed.comp(e.id)?.t !== 'VCC'), v = S.find(e => e.p.w && e.p.w !== 'dc') || S[0]; s.x = (v && cand.find(c => c[0] === `${v.id}.v`) || cand[0])[0]; } if (s.x2 && !cand.some(c => c[0] === s.x2)) s.x2 = '';
        const ids = new Set(net.els.map(e => e.id)); s.outs = s.outs.filter(o => ids.has(o.split(/[:.]/)[1])); const opts = outOpts(s.outs[0]); if (!s.outs.length) s.outs = [(opts.find(o => !o[0].includes(s.x.split('.')[0])) || opts[0])[0]];
        box.innerHTML = `<div class="an-ctl"><label>横軸${selHTML('x', cand, s.x)}</label><label>範囲<input data-k="a" value="${fmtSI(s.a).replace(' ', '').replace('−', '-')}"></label><label>〜<input data-k="b" value="${fmtSI(s.b).replace(' ', '')}"></label><label>縦軸${selHTML('out', opts, s.outs[0])}</label><label class="ck"><input type="checkbox" data-k="log" ${s.log ? 'checked' : ''}> 横軸を対数に</label><label class="ck"><input type="checkbox" data-k="logY" ${s.logY ? 'checked' : ''}> 縦軸を対数に</label></div>
          <details class="an-2" ${s.x2 ? 'open' : ''}><summary>もう1つの値を変えて曲線を重ねる</summary><div class="an-ctl"><label>変える値${selHTML('x2', [['', 'なし'], ...cand], s.x2)}</label><label class="wide">値（カンマ区切り）<input data-k="vals2" value="${esc(s.vals2)}" placeholder="例：10u, 20u, 30u"></label></div></details><div class="plot"></div><p class="an-note"></p>`;
        const pl = new LinePlot($('.plot', box), 'DC 掃引の特性曲線'); let seen = -1;
        const run = () => {
          seen = rev; const note = $('.an-note', box); note.textContent = '';
          try {
            if (s.out) { s.outs = [s.out, ...s.outs.slice(1)]; }
            const [id, key] = s.x.split('.'), q = PARTS[ed.comp(id).t].params.find(q => q.key === key), inR = (v, q) => Math.min(q.max ?? Infinity, Math.max(q.min ?? -Infinity, v)), A = inR(s.a, q), Z = inR(s.b, q), warn = [];
            if (A === Z) throw new Error(`${q.label.replace(/（.*/, '')}は ${fmtSI(q.min, q.unit)} 〜 ${fmtSI(q.max, q.unit)} の範囲で変えられます。`);
            if ([[s.a, A], [s.b, Z]].some(([u, w]) => u !== w && !(u === 0 && w <= 1e-3))) warn.push(`${q.label.replace(/（.*/, '')}に使えない値を除き、${fmtSI(A, q.unit)} 〜 ${fmtSI(Z, q.unit)} で計算しました。`);
            const lg = s.log && A > 0 && Z > 0; if (s.log && !lg) warn.push('0 以下の値は対数の軸に描けないので、等間隔の軸にしています。'); const X = lg ? logspace(A, Z, 201) : linspace(A, Z, 201);
            const el2 = s.x2 && s.x2.split('.'), v2 = el2 ? s.vals2.split(/[,、，\s]+/).map(parseSI).filter(v => { const q2 = PARTS[ed.comp(el2[0]).t].params.find(q => q.key === el2[1]); if (!Number.isFinite(v)) return false; if (inR(v, q2) === v) return true; warn.push(`${el2[0]} = ${fmtSI(v, q2.unit)} は使えない値なので除きました。`); return false; }).slice(0, 8) : []; if (el2 && el2.join() === [id, key].join()) throw new Error('横軸と別の値を選んでください。');
            const pr = s.outs.map(parseProbe), col = ['#3fd0ff', '#ffd23f', '#ff6fd0', '#6bea7a', '#ffa06b', '#b79bff', '#7be0c3', '#f2f2f2'];
            const runs = (v2.length ? v2 : [null]).map(v => { const els = net.els.map(e => (v != null && e.id === el2[0] ? { ...e, p: { ...e.p, [el2[1]]: v, ...(e.k === 'V' || e.k === 'I' ? { w: 'dc' } : {}) } } : { ...e })).map(e => (e.id === id && (e.k === 'V' || e.k === 'I') ? { ...e, p: { ...e.p, w: 'dc' } } : e)); const c2 = new Circuit(els, net.nn); const rd = (sm) => pr.map(p => { const e = sm.el(p.id); return p.k === 'N' ? sm.v(e.n[p.pin]) : p.k === 'V' ? sm.elV(e) : p.k === 'I' ? sm.elI(e) : sm.elP(e); }); const w = c2.nonlinear ? sweepBoth(c2, id, X, rd, key) : { go: c2.sweep(id, X, rd, key), back: null }; return { v, c2, rd, r: w.go, back: w.back }; });
            const num = (a, k) => a.map(r => (r ? r[k] : NaN)), val = (y) => (s.logY ? Math.log10(Math.abs(y) || 1e-30) : y), hys = pr.map((_, k) => runs.map(R => R.back && hysteresis(X, num(R.r, k), num(R.back, k))));   // 行きと帰りの違い
            const u2 = el2 ? PARTS[ed.comp(el2[0]).t].params.find(q => q.key === el2[1]).unit : '';
            pl.set({ x: X, logX: lg, xUnit: q.unit, xName: `${id} =`, panes: pr.map((p, k) => ({ label: `${pname(p)}${s.logY ? '（log₁₀ |' + UNIT[p.k] + '|）' : ''}`, unit: s.logY ? '' : UNIT[p.k], plain: s.logY, min: s.logY ? -15 : undefined, series: runs.flatMap((R, i) => [{ name: R.v == null ? pname(p) : fmtSI(R.v, u2), color: col[i], y: num(R.r, k).map(val) }, ...(hys[k][i] ? [{ name: '', color: col[i], dash: true, y: num(R.back, k).map(val) }] : [])]) })) });
            const hy = hys.flat().find(Boolean);
            if (runs.length === 1 && !s.logY && !hy) { const n = pr.length - 1, R = runs[0], g = (a) => a.map(r => (r ? r[n] : NaN)), M = sweepMax(X, g(R.r), xs => g(R.c2.sweep(id, xs, R.rd, key))); if (M) note.textContent = `${pname(pr[n])}の最大：${fmtSI(M.y, UNIT[pr[n].k])}（横軸 ${fmtSI(M.x, q.unit)}）`; }
            if (v2.length) note.textContent = `曲線：${runs.map(r => `${el2[0]} = ${fmtSI(r.v, u2)}`).join('、')}（下から順に${v2[0] < v2[v2.length - 1] ? '' : '大きい値'}）`.replace('（下から順に）', '');
            if (hy) warn.unshift(`値を変える向きで結果が違います（ヒステリシス）。実線は ${fmtSI(X[0], q.unit)} から ${fmtSI(X[X.length - 1], q.unit)} へ、破線は戻るとき${runs.length === 1 ? `。切り替わりは、${[['行き', hy.go], ['帰り', hy.back]].map(([n, x]) => (x == null ? `${n}はこの範囲になし` : `${n}が約 ${fmtSI(x, q.unit, 2)}`)).join('、')}` : ''}。`);
            if (runs.some(R => R.r.some(r => !r))) { const all = runs.flatMap(R => R.r), k = all.filter(r => !r).length; warn.push(`${all.length} 点のうち ${k} 点は計算できず、抜けています（${(runs.find(R => R.c2.why)?.c2.why || '').replace(/。$/, '')}）。`); }
            if (warn.length) note.textContent = [note.textContent, ...warn].filter(Boolean).join(note.textContent ? '。' : '').replace(/。。/g, '。');
          } catch (e) { pl.set({ x: [], panes: [], empty: '計算できませんでした' }); note.textContent = e.message; }
        };
        bindK(box, s, run); run(); return { destroy: () => pl.destroy(), frame: () => { if (seen !== rev) run(); } };
      },
      op(box) {
        if (!net || net.empty) { box.innerHTML = '<p class="muted pad">回路を描くと、すべての部品の電圧・電流・電力がここに出ます。</p>'; return null; }
        const els = net.els;
        box.innerHTML = `<div class="op-wrap"><table class="mt op"><thead><tr><th>部品</th><th>電圧</th><th>電流</th><th>電力</th></tr></thead><tbody>${els.map(e => `<tr data-id="${esc(e.id)}"><th>${esc(e.id)}</th><td></td><td></td><td></td></tr>`).join('')}</tbody><tfoot><tr><th>合計</th><td></td><td></td><td></td></tr></tfoot></table></div><p class="an-note"></p><p class="muted small">今の瞬間の値です。電流は部品の端子1（＋側・左側）から流れこむ向きが正。電力は消費が正、供給が負で、合計はいつも 0 になります（オペアンプは電源端子を省いているので、その分は「U」の行に入ります）。</p>`;
        const rows = $$('tbody tr', box).map(tr => [els.find(e => e.id === tr.dataset.id).id, $$('td', tr)]); let k = 1;
        return { frame(dt) { k += dt; if (k < 0.12 || !sim || err) return; k = 0; let s = 0, pos = 0; for (const [id, td] of rows) { const e = sim.el(id); if (!e) return; const P = sim.elP(e); s += P; if (P > 0) pos += P; td[0].textContent = fmtSI(sim.elV(e), 'V'); td[1].textContent = fmtSI(sim.elI(e), 'A'); td[2].textContent = fmtSI(P, 'W'); td[2].classList.toggle('neg', P < -1e-15); } $('tfoot', box).querySelectorAll('td')[2].textContent = fmtSI(Math.abs(s) < 1e-4 * pos ? 0 : s, 'W'); const q = sim.stats; $('.an-note', box).textContent = `計算の状態：収束${sim.nonlinear ? `（ニュートン法 ${q.it} 回）` : '（線形回路）'}${q.steps && q.hmin < Infinity ? `・時間の刻み ${fmtSI(h, 's')}（最小 ${fmtSI(q.hmin, 's')}）` : ''}${note ? '・精度の警告あり' : ''}`; } };
      },
    };
    function bindK(box, o, run) { $$('[data-k]', box).forEach(i => i.addEventListener('change', () => { const k = i.dataset.k; if (i.type === 'checkbox') o[k] = i.checked; else if (['f0', 'f1', 'a', 'b'].includes(k)) { const v = parseSI(i.value); if (!Number.isFinite(v) || (k[0] === 'f' && v <= 0)) { toast('数を確かめてください（例：100、4.7k、1M）'); return; } o[k] = v; if (k[0] === 'f' && o.f1 <= o.f0) { toast('周波数の範囲は、小さい方を左に入れてください'); return; } if (k[0] !== 'f' && o.b === o.a) { toast('範囲の両端を違う値にしてください'); return; } } else o[k] = i.value; run(); })); }
    return C;
  }
  function acI(s, el, r) {   // 小信号の電流（端子 0、トランジスタはコレクタ・ドレイン）
    const v = (n) => (n < 0 ? [0, 0] : [r.re[n], r.im[n]]), sub = (a, b) => [a[0] - b[0], a[1] - b[1]], w = 2 * Math.PI * r.f;
    if (el.b.length) { const k = el.b[0]; return [r.re[k], r.im[k]]; }
    if (el.k === 'C') { const d = sub(v(el.n[0]), v(el.n[1])); return [-w * el.p.c * d[1], w * el.p.c * d[0]]; }
    if (el.k === 'R' || el.k === 'SW') { const d = sub(v(el.n[0]), v(el.n[1])), g = el.k === 'R' ? 1 / el.p.r : el.p.on ? 1e3 : 1e-12; return [d[0] * g, d[1] * g]; }
    // それ以外は、動作点の近くの変化から求める（線形化と同じ）
    const e = 1e-6, x0 = Float64Array.from(s.x), val = (x) => { s.M.fill(0); s.r.fill(0); s.mode = 'dc'; const st = el.st && { ...el.st }; el.K.stamp(s, el, x); const I = el.K.cur(el, x).slice(); if (st) el.st = st; return I[el.k === 'Q' || el.k === 'M' ? 1 : 0]; };
    const d = (part) => { const a = Float64Array.from(x0), b = Float64Array.from(x0); let m = 1e-30; for (const n of el.n) if (n >= 0) m = Math.max(m, Math.abs(r[part][n])); for (const n of el.n) if (n >= 0) { a[n] += e * r[part][n] / m; b[n] -= e * r[part][n] / m; } return (val(a) - val(b)) / (2 * e) * m; };
    return [d('re'), d('im')];
  }

  // ================================================================ デジタル
  function digital() {
    let L = null, acc = 0, trace = [], span = set.span || 240, rate = set.speed || 20;
    const sig = () => ed.doc.c.filter(c => ['IN', 'CLK', 'OUT'].includes(c.t)).sort((a, b) => ({ CLK: 0, IN: 1, OUT: 2 }[a.t] - { CLK: 0, IN: 1, OUT: 2 }[b.t]) || a.id.localeCompare(b.id, 'en', { numeric: true }));
    const val = (c) => (c.t === 'OUT' ? L.inOf(c)[0] : L.outOf(c)[0]);
    const rec = () => { trace.push(sig().map(val)); if (trace.length > 4000) trace.splice(0, 1000); };
    const C = {
      speed: 1, init() { C.build(); }, view: () => ({ span, speed: set.speed }),
      build() { err = null; L = new Logic(ed.doc); trace = []; msg(L.warn.join('。')); if (L.U.length) { rec(); paint(); } else ed.paintWires(null); runBtn(); },
      change(doc, why, c) { if (why === 'param') { if (c.t === 'IN' || c.t === 'CLK') { const u = L.U.find(u => u.c.id === c.id); if (u) u.c = c; } return; } C.build(); if (pane && pane.dirty) pane.dirty(); },
      restart() { running = true; C.build(); }, one() { L.step(); rec(); paint(); }, addProbe() {},
      frame(dt, go) { if (!L || !L.U.length) return; if (go) { acc = Math.min(acc + rate * C.speed * dt, 200); let ch = false; while (acc >= 1) { L.step(); rec(); acc--; ch = true; } if (ch) paint(); } $('.clock').textContent = `t = ${L.t} τ`; },
    };
    function paint() {
      ed.paintWires((n) => { const v = L.net(n); return `var(${v === X ? '--lx' : v ? '--l1' : '--l0'})`; });
      for (const c of ed.doc.c) {
        const g = ed.compEls.get(c.id); if (!g) continue;
        if (c.t === 'OUT') { const v = L.inOf(c)[0]; g.querySelector('.lamp').classList.toggle('hi', v === 1); g.querySelector('.lamp').classList.toggle('xx', v === X); g.querySelector('.lv').textContent = v; }
        if (c.t === 'HEX') { const v = L.inOf(c), n = v.includes(X) ? null : v.reduce((a, b, i) => a + (b << i), 0); g.querySelectorAll('.seg').forEach(s => s.classList.toggle('hi', n != null && SEG_ON[n].includes(s.dataset.seg))); }
      }
      const s = ed.sel; if (s && s.w != null) { const w = ed.doc.w[s.w], e = $('[data-live="wire"]'); if (w && e) e.textContent = `値 ${L.net(ed.A.netOf[ed.A.at(w[0], w[1])])}`; }
    }
    C.tabs = {
      tc(box) {
        box.innerHTML = `<div class="sc-ctl"><div class="seg2"><button type="button" data-z="0.5" aria-label="時間を細かく見る">−</button><span class="tdiv"></span><button type="button" data-z="2" aria-label="時間を広く見る">＋</button></div><span class="muted small">横軸は時刻（τ = ゲート1個の遅れ）</span></div><div class="plot tc"><canvas role="img" aria-label="タイミングチャート"></canvas></div>`;
        const cv = $('canvas', box), g = cv.getContext('2d'); let cur = null; const lab = () => { $('.tdiv', box).textContent = `${span} τ`; }; lab();
        $$('[data-z]', box).forEach(b => b.addEventListener('click', () => { span = Math.min(1920, Math.max(30, span * +b.dataset.z)); lab(); }));
        cv.addEventListener('pointermove', (e) => { cur = e.offsetX; }); cv.addEventListener('pointerleave', () => { cur = null; });
        return { frame() {
          const S = sig(), W = box.clientWidth, rh = 40, H = Math.max(120, S.length * rh + 26), d = devicePixelRatio || 1; if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); cv.style.height = H + 'px'; }
          g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#0a1a1d'; g.fillRect(0, 0, W, H); g.font = '12px ui-monospace, Menlo, monospace'; g.textAlign = 'left';
          if (!S.length) { g.fillStyle = '#9fb9bd'; g.textAlign = 'center'; g.fillText('入力スイッチ・クロック・出力ランプを置くと波形が出ます', W / 2, H / 2); return; }
          const L0 = 52, t1 = L.t, n0 = Math.max(0, trace.length - span - 1), tb = t1 - (trace.length - 1), px = (t) => L0 + (t - Math.max(0, t1 - span)) / span * (W - L0 - 6);
          const st = nice125(span / 8); g.strokeStyle = '#17353b'; g.fillStyle = '#9fb9bd'; g.lineWidth = 1; for (let t = Math.ceil(Math.max(0, t1 - span) / st) * st; t <= Math.max(t1, span); t += st) { const x = Math.round(px(t)) + .5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H - 18); g.stroke(); g.fillText(t, x + 3, H - 5); }
          S.forEach((c, k) => {
            const y1 = k * rh + 10, y0 = y1 + rh - 18, col = c.t === 'OUT' ? '#3fd0ff' : c.t === 'CLK' ? '#ffd23f' : '#6bea7a'; g.fillStyle = col; g.fillText(c.id, 6, y0 - 4); g.strokeStyle = col; g.lineWidth = 1.8; g.beginPath(); let pv = null;
            for (let i = n0; i < trace.length; i++) { const v = trace[i][k], x = px(tb + i), x2 = px(tb + i + 1), y = v === X ? (y0 + y1) / 2 : v ? y1 : y0; if (pv === null) g.moveTo(x, y); else g.lineTo(x, y); g.lineTo(Math.min(x2, W - 6), y); pv = v; } g.stroke();
          });
          if (cur != null && cur > L0) { const t = Math.floor(Math.max(0, t1 - span) + (cur - L0) / (W - L0 - 6) * span), r = trace[t - tb]; g.strokeStyle = '#86a7ad'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(cur, 0); g.lineTo(cur, H - 18); g.stroke(); g.setLineDash([]); if (r) { g.fillStyle = '#dcebed'; S.forEach((c, k) => g.fillText(r[k], Math.min(cur + 5, W - 14), k * rh + 26)); g.fillText(`${t} τ`, Math.min(cur + 5, W - 40), H - 5); } }
        } };
      },
      tt(box) {
        const draw = () => {
          const T = truthTable(ed.doc); if (T.error) { box.innerHTML = `<p class="muted pad">${esc(T.error)}</p>`; return; }
          const M = T.outs.map((o, k) => minimize(T.rows.map((r, i) => (r.o[k] === 1 ? i : -1)).filter(i => i >= 0), T.ins.length)), sure = M.every(m => m.exact !== false);
          box.innerHTML = `<div class="op-wrap"><table class="mt tt"><thead><tr>${T.ins.map(n => `<th>${esc(n)}</th>`).join('')}${T.outs.map((n, i) => `<th class="o${i ? '' : ' f'}">${esc(n)}</th>`).join('')}</tr></thead><tbody>${T.rows.map((r, i) => `<tr data-m="${i}">${r.i.map(v => `<td>${v}</td>`).join('')}${r.o.map((v, k) => `<td class="o${k ? '' : ' f'} ${v === 1 ? 'one' : ''}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
            <h3>${sure ? '最も簡単な積和形' : '簡単にした積和形'}</h3><div class="sop">${T.outs.map((o, k) => `<p>\\(${o.replace(/^([A-Za-z]+)(\d+)$/, '$1_{$2}')} = ${sopTeX(M[k], T.ins)}\\)</p>`).join('')}</div><p class="muted small">${sure ? 'クワイン・マクラスキー法で求めた、積和形（AND の項を OR でつなぐ形）の最小のものです。同じ長さの式がほかにもあることがあります。' : '式の組み合わせが多く、すべては調べきれていません。真理値表どおりの式ですが、もっと短い式があるかもしれません。'}</p>`;
          if (opt.math) opt.math(box);
        };
        draw(); let k = 0; return { dirty: draw, frame(dt) { k += dt; if (k < 0.15 || !L) return; k = 0; const ins = ed.doc.c.filter(c => c.t === 'IN').sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })); let m = 0; ins.forEach(c => { m = m * 2 + (+c.p.v ? 1 : 0); }); $$('tr[data-m]', box).forEach(tr => tr.classList.toggle('now', +tr.dataset.m === m)); } };
      },
    };
    return C;
  }

  core.init(); status(); drawProp(); runBtn(); drawTab();
  host.classList.add('ready');
  raf = requestAnimationFrame(loop);
  return { ed, core, view, get sim() { return core.sim; }, destroy() { dead = true; cancelAnimationFrame(raf); if (pane && pane.destroy) pane.destroy(); ed.destroy(); } };
}
