// グラフの画面：式の読み方と、描く線の位置（画面なしで、canvas の命令を記録して調べる）
globalThis.window = globalThis.window || { devicePixelRatio: 1 };
const { parse, compile, toPlain, toTeX } = await import('../js/parser.js');
const { analyze, Graph, sampleParam } = await import('../js/graph.js');
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } }, near = (a, b, m, t = 1e-9) => ok(Math.abs(a - b) <= t * (1 + Math.abs(b)), `${m}：${a}（正 ${b}）`);
const ev = (s, v = {}) => compile(parse(s))(v), err = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
// ---- 式の読み方
for (const [s, v, w] of [['log10(100)', {}, 2], ['20log10(x)', { x: 10 }, 20], ['log2(8)', {}, 3], ['log_10(100)', {}, 2], ['log_{10} x', { x: 1000 }, 3], ['log10', {}, Math.LN10], ['log(x)', { x: 2 }, Math.LN2], ['log 2x', { x: 3 }, Math.log(6)], ['sin^-1 x', { x: 0.5 }, Math.PI / 6], ['tan^(-1)(1)', {}, Math.PI / 4], ['sin^2 x', { x: 1 }, Math.sin(1) ** 2], ['sin(x)^(-1)', { x: 1 }, 1 / Math.sin(1)], ['sin^(-2) x', { x: 1 }, Math.sin(1) ** -2],
  ['2|x|', { x: -3 }, 6], ['|x|y', { x: -3, y: 2 }, 6], ['|x||y|', { x: -3, y: 2 }, 6], ['||x|-1|', { x: -3 }, 2], ['|2(x|x|)|', { x: -3 }, 18], ['|x-1|+|x+1|', { x: 3 }, 6], ['-2^2', {}, -4], ['2^3^2', {}, 512], ['(-8)^(1/3)', {}, -2], ['1.6e-19*2', {}, 3.2e-19]]) near(ev(s, v), w, s);
ok(/数の書き方/.test(err(() => parse('1.2.3'))), '小数点が2つある数は誤り');
for (const s of ['log10(x)', 'log2(3x)', 'arcsin(x)', '2|x|']) near(ev(toPlain(parse(s)), { x: 0.3 }), ev(s, { x: 0.3 }), `${s} を書き直しても同じ値`); ok(toTeX(parse('log10(x)')).includes('\\log_{10}'), 'log10 の TeX');
// ---- 何を描くか
for (const [s, k, p] of [['f(x)=x^2', 'fx', ''], ['v(t)=V e^(-t)', 'fx', 'V'], ['y=e^(-t)', 'fx', ''], ['y=sin θ', 'fx', ''], ['x^2+y^2=r^2', 'implicit', 'r'], ['r=1+cos θ', 'polar', ''], ['r=2', 'polar', ''], ['a=2', 'param', ''], ['x=y^2', 'fy', ''], ['(cos t, sin t)', 'pcurve', ''], ['x^2<=y<=x+2', 'region', ''], ['y=x^2, x>=0', 'implicitc', '']]) { const a = analyze(s); ok(a.kind === k && [...a.params].join() === p, `${s}：${a.kind}・${[...a.params]}`); }
near(analyze('v(t)=e^(-2t)').f({ x: 1 }), Math.exp(-2), 't を横軸にする');
for (const s of ['y=x+t', 'f(x)=t', 'r^2=4cos(2θ)', 'y>=t', 'b=2a', 'V=IR', 'x^2+t=1']) ok(err(() => analyze(s)), `${s} は描けない理由を出す`);
// ---- 線の位置
const draw = (src, { cx = 0, cy = 0, scale = 40, params = {} } = {}) => { const p = [], ctx = new Proxy({}, { get: (o, k) => (k === 'moveTo' ? (x, y) => p.push(['M', x, y]) : k === 'lineTo' ? (x, y) => p.push(['L', x, y]) : k === 'fillText' ? (t) => p.push(['T', t]) : () => {}), set: () => true }), g = Object.create(Graph.prototype); Object.assign(g, { ctx, W: 400, H: 300, view: { cx, cy, scale }, params, items: [], mode: 'xy', canvas: { setAttribute() {} }, css: (a, b) => b, draw() {} }); const it = g.setExpressions([{ src }])[0]; g.drawItem(it); return p.filter(q => q[0] === 'T').length ? p : p.map(([k, x, y]) => [k, g.wx(x), g.wy(y)]); };
for (const [cx, cy] of [[0, 0], [0.03, 0.02], [0.05, -0.04], [1.234, 0.7]]) for (const [s, g] of [['y-1/x=0', (x, y) => y - 1 / x], ['xy=1', (x, y) => x * y - 1], ['y-tan(x)=0', (x, y) => Math.atan(y) - Math.atan(Math.tan(x))], ['x^2+y^2=4', (x, y) => Math.hypot(x, y) - 2], ['y^2=x^3-x', (x, y) => y * y - x ** 3 + x]]) { const p = draw(s, { cx, cy }); ok(p.length > 60, `${s} が描かれる ${p.length}`); const e = p.filter(([, x, y]) => Math.abs(y) < 3 && Math.abs(g(x, y)) > 0.02 * (1 + 40 * (s.includes('1/x') && Math.abs(x) < 0.4))); ok(!e.length, `${s}（中心 ${cx}, ${cy}）：式からずれた点 ${e.length} 個 ${e[0]}`); }
{ const jump = (p) => p.filter((q, i) => i && q[0] === 'L' && Math.abs(q[2] - p[i - 1][2]) > 7 && q[2] * p[i - 1][2] < 0).length; ok(!jump(draw('r=tan θ')), 'r = tan θ の極に縦線を引かない'); ok(!jump(draw('(t, 1/(t-0.3)) t:-3..3')), '媒介変数の極に縦線を引かない'); }
{ const p = draw('(t/10, sin(50t)) t:0..40'), c = p.filter((q, i) => i && q[0] === 'L' && q[2] * p[i - 1][2] < 0).length; ok(Math.abs(c - 50 * 40 / Math.PI) < 3, `速い曲線が 0 を横切る回数：${c}（正 637）`); }
{ let c = 0; sampleParam((t) => { c++; return [200 + 100 * Math.sin(1e6 * t), 150 + 100 * Math.cos(77777 * t)]; }, 0, 100, 400, 300); ok(c < 200000, `計算の回数に上限がある：${c}`); }
ok(draw('(1e-6, 2e-3)').some(q => q[0] === 'T' && /0\.000001, 0\.002/.test(q[1])), '小さい座標を 0 と書かない');
// 内蔵の例がすべて読める。「2pi」の p をベクトルの p と読まない
{ const fs = await import('fs'), { analyzeFlat } = await import('../js/graph.js'), { analyzeSpace } = await import('../js/graph3d.js'), { analyzePlane } = await import('../js/plane.js'), src = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const list = (name) => [...src.slice(src.indexOf(`const ${name} = [`), src.indexOf('\n];', src.indexOf(`const ${name} = [`))).matchAll(/exprs: \[(.*)\] \}/g)].map(m => [...m[1].matchAll(/'([^']*)'/g)].map(q => q[1]));
  for (const [name, f] of [['PRESETS', analyzeFlat], ['PRESETS_V', analyzeFlat], ['PRESETS3', analyzeSpace], ['PRESETS_C', (l) => analyzePlane(l, 'complex')]]) { const L = list(name); ok(L.length >= 5, `${name} の例 ${L.length}`); for (const l of L) f(l).forEach((r, i) => ok(!r.error, `例「${l[i]}」：${r.error}`)); }
  ok(analyzeFlat(['(cos t, sin t) t:0..2pi'])[0].a?.kind === 'pcurve' && analyzeFlat(['y=2exp(-x)'])[0].a?.kind === 'fx' && analyzeFlat(['p=(1,2)+t(1,1)'])[0].a?.kind === 'pcurve2', 'pi・exp の p と、ベクトルの p の区別'); }
// ---- 内蔵の例の説明：書いてある数値と動きを、その例の式から確かめる
{ const fs = await import('fs'), { compilePlane, parsePlane, analyzePlane } = await import('../js/plane.js'), src = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const ex = (name) => { const m = src.match(new RegExp(`name: '${name}',(?: note: '([^']*)',)? exprs: \\[(.*)\\] \\}`)); ok(m, `例「${name}」がある`); return { note: m[1] || '', e: [...m[2].matchAll(/'([^']*)'/g)].map(q => q[1]) }; };
  const parts = (s) => { const b = s.slice(1, s.lastIndexOf(')')), o = []; let d = 0, c = ''; for (const ch of b) { if (ch === ',' && !d) { o.push(c); c = ''; continue; } d += ch === '(' ? 1 : ch === ')' ? -1 : 0; c += ch; } return [...o, c]; };
  const Y = (s, v) => ev(/^\(/.test(s) ? parts(s)[1] : s.replace(/^[a-z]=/, ''), v), Z = (s, v) => { const r = compilePlane(parsePlane(s.replace(/^z=/, '').replace(/ t:.*$/, '')), 'complex')(v); return typeof r === 'number' ? { re: r, im: 0 } : r; };
  { const { e } = ex('RC の充電と放電'), v = { t: 1, T: 1, V: 3 }; near(Y(e[0], v) / 3, 0.632, '充電 63%', 1e-3); near(Y(e[1], v) / 3, 0.368, '放電 37%', 1e-3); }
  { const { e } = ex('減衰振動'); for (let t = 0; t < 6; t += 0.01) { const v = { t, a: 0.5 }, y = Y(e[0], v); if (y > Y(e[1], v) + 1e-9 || y < Y(e[2], v) - 1e-9) { ok(0, `包絡線の外 t=${t}`); break; } } }
  { const { e } = ex('三相交流'); for (const t of [0, 0.7, 2, 4]) near(e.reduce((a, x) => a + Y(x, { t }), 0), 0, '三相の和'); }
  { const { e } = ex('共振曲線'), w = (Q) => { let k = 0; for (let t = 0.05; t < 6; t += 1e-3) if (Y(e[0], { t, Q }) > 4 / Math.SQRT2) k++; return k * 1e-3; }; near(Y(e[0], { t: 1, Q: 5 }), 4, '共振で 4'); near(w(5), 1 / 5, '半値幅は 1/Q', 0.02); ok(w(10) < w(5), 'Q が大きいほど鋭い'); }
  { const { e } = ex('ダイオードと負荷線'), d = (x) => Y(e[0], { x }) - Y(e[1], { x, V: 3, R: 1 }); ok(d(0) < 0 && d(3) > 0, '動作点がある'); }
  { const { e } = ex('方形波のフーリエ級数'), rms = (s) => { let q = 0; for (let i = 0; i < 1000; i++) { const t = (i + 0.5) * Math.PI / 1000; q += (Y(s, { t }) - 1) ** 2; } return q; }; ok(rms(e[0]) < rms(e[1]), '項が多いほど方形波に近い'); }
  { const { e } = ex('振幅変調（AM）'); for (const [m, neg] of [[0.9, false], [1.1, true]]) { let lo = 9; for (let t = 0; t < 7; t += 0.01) lo = Math.min(lo, Y(e[1], { t, m })); ok((lo < 0) === neg, `m=${m} の包絡線の最小 ${lo}`); } }
  { const { e } = ex('アンテナの指向性'), half = (s) => { let k = 0; for (let i = 0; i < 1800; i++) if (Y(s, { θ: (i + 0.5) * Math.PI / 1800 }) > 3 / Math.SQRT2) k++; return k / 10; }; near(half(e[0]), 90, '微小ダイポールの半値幅', 0.01); near(half(e[1]), 78, '半波長ダイポールの半値幅', 0.01); }
  { const { e } = ex('RC 並列のインピーダンス'); for (const t of [0, 0.5, 3, 50]) { const z = Z(e[0], { t }); near(Math.hypot(z.re - 2, z.im), 2, '半円の上'); ok(z.im <= 0, '下半分'); } near(Z(e[0], { t: 0 }).re, 4, '低い周波数で 4'); }
  { const { e } = ex('RLC 直列のインピーダンス'); ok(Z(e[0], { t: 1 }).im < 0 && Z(e[0], { t: 3 }).im > 0, '容量性 → 誘導性'); near(Z(e[0], { t: 2 }).im, 0, '共振'); }
  { const { e } = ex('ナイキスト線図'), at = (k) => { const z = Z(e[0].replace('k', String(k)), { t: Math.sqrt(3) }); near(z.im, 0, '実軸を横切る'); return z.re; }; near(at(8), -1, 'k=8 で −1'); ok(at(6) > -1 && at(9) < -1, 'k=8 が境目'); }
  { const p = ex('2次の系の極').e, a = analyzePlane(p, 'complex'); ok(a[0].a.kind === 'roots', '極を点で描く'); }
  for (const [r, k] of [[1, 1], [0.5, -2], [3, 0.4]]) { ex('スミスチャート'); const z = Z('z=(r+k*i-1)/(r+k*i+1)', { r, k }); near(Math.hypot(z.re - r / (1 + r), z.im), 1 / (1 + r), '抵抗の円'); near(Math.hypot(z.re - 1, z.im - 1 / k), 1 / Math.abs(k), 'リアクタンスの円'); ok(Math.hypot(z.re, z.im) < 1, '円の内側'); }
  const names = [...src.slice(src.indexOf('const PRESETS ='), src.indexOf('const GMODES')).matchAll(/name: '([^']*)'/g)].map(m => m[1]); ok(!names.some(x => /接線|定数分離|はさみうち|アポロニウス|回転体/.test(x)), '数学アプリの例が残っていない'); }
// ---- 複素数平面・ベクトル（plane.js）と空間（graph3d.js）：読み方と、線・面の位置
{ const { analyzePlane, compilePlane, parsePlane, fmtNum } = await import('../js/plane.js'), { Graph3D, analyzeSpace } = await import('../js/graph3d.js'), H = Math.hypot;
  for (const s of ['sin 2t', 'cos πt', 'sin t cos t', 'sqrt 2t', 'log 3t', 'sin 2t + 1', 'cos t/2']) near(compilePlane(parsePlane(s), 'complex')({ t: 0.7 }).re, ev(s, { t: 0.7 }), `複素数平面でも平面と同じ読み方：${s}`);
  ok(/数の書き方/.test(err(() => parsePlane('1.2.3'))), '複素数平面でも 1.2.3 は誤り');
  ok(fmtNum(4e-4) === '0.0004' && fmtNum(1e-12) === '0' && fmtNum(-0.5) === '-0.5', '0 でない小さい値を 0 と書かない');
  const plane = (src, cx, cy) => { const p = [], ctx = new Proxy({}, { get: (o, k) => (k === 'moveTo' || k === 'lineTo' ? (x, y) => p.push([x, y]) : () => {}), set: () => true }), g = Object.create(Graph.prototype); Object.assign(g, { ctx, W: 400, H: 300, view: { cx, cy, scale: 40 }, params: {}, items: [], css: (a, b) => b }); g.drawItem({ src, color: '#000000', a: analyzePlane([src], 'complex')[0].a }); return p.map(([x, y]) => [g.wx(x), g.wy(y)]); };
  for (const [cx, cy] of [[0, 0], [0.013, 0.027]]) for (const [s, F, x0, x1] of [['arg(z)=π', (x, y) => y, -4.9, -0.2], ['arg(z)=0', (x, y) => y, 0.2, 4.9], ['arg(z)=π/4', (x, y) => x - y, 0.2, 3.6], ['arg((z-1)/(z+1))=π', (x, y) => y, -0.8, 0.8], ['arg((z-1)/(z+1))=π/2', (x, y) => H(x, y) - 1, -0.9, 0.9], ['|z-1|=2', (x, y) => H(x - 1, y) - 2, -0.99, 2.99]]) {
    const p = plane(s, cx, cy), xs = p.map(q => q[0]); ok(p.length && p.every(q => Math.abs(F(...q)) < 0.01), `${s} の線の位置`); ok(Math.min(...xs) <= x0 && Math.min(...xs) > x0 - 0.3 && Math.max(...xs) >= x1 && Math.max(...xs) < x1 + 0.3, `${s} の線の範囲 ${Math.min(...xs)}〜${Math.max(...xs)}`); }
  for (const s of ['arg(z)=3π', 'arg(z)=-π']) ok(!plane(s, 0.013, 0.027).length, `${s} は主値にないので描かない`);
  const build = (src, R = 3) => { const g = Object.create(Graph3D.prototype); g.R = R; g.params = {}; g.items = analyzeSpace([src]).map(x => ({ a: x.a, color: '#000000' })); for (const x of g.items) for (const q of x.a.params) g.params[q] = 1; g.build(); return g.geom; };
  for (const [s, F] of [['z=x^2-y^2', (x, y, z) => z - x * x + y * y], ['x^2+y^2+z^2=4', (x, y, z) => H(x, y, z) - 2], ['|p|=2', (x, y, z) => H(x, y, z) - 2], ['z=1/(x-0.52)', (x, y, z) => (x - 0.52) * z - 1], ['(x-0.52)z=1', (x, y, z) => (x - 0.52) * z - 1], ['z=tan(x)', (x, y, z) => Math.sin(Math.atan(z) - x)], ['(3.5cos u, sin u, v) v:-4..4', (x, y) => H(x / 3.5, y) - 1], ['(t, t^2, t^3) t:-10..10', (x, y, z) => H(y - x * x, z - x ** 3)]]) {
    const g = build(s), mid = g.map(p => p.P.reduce((a, q) => a.map((c, i) => c + q[i] / p.P.length), [0, 0, 0]));
    ok(g.length > 50 && [...g.flatMap(p => p.P), ...mid].every(q => Math.abs(F(...q)) < 0.2), `${s} の面・線の位置（極に偽の壁を作らない）`); ok(g.every(p => p.P.every(q => q.every(c => Math.abs(c) <= 3.001))), `${s} が表示範囲の箱に収まる`); }
  near(Math.max(...build('(t, t^2, t^3) t:-10..10').flatMap(p => p.P.map(q => q[2]))), 3, '空間曲線を箱の縁まで描く', 1e-6);
  for (const s of ['z=x+t', 'x^2+y^2+z^2=t', '1/z=x']) ok(analyzeSpace([s])[0].error, `${s} は描けない理由を出す`); }
console.log(`${n - bad} / ${n} 件 OK`); if (bad) process.exit(1);
