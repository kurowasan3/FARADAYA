// 部品の一覧：図記号（SVG）・端子の位置・設定できる値・エンジンの素子への対応
//   座標は格子（1 = G px）。向き r は 0〜3（90°ずつ時計回り）。記号は向き 0 で描き、端子番号の順はエンジンの端子の順と同じ
export const G = 16;   // 格子の間隔（px）
const L = (...a) => `<path d="${a.join(' ')}"/>`;
const lead2 = (a) => L(`M-32 0H${-a} M${a} 0H32`);
const F = (d) => `<path class="fill" d="${d}"/>`;
const num = (key, label, unit, def, min, max, extra = {}) => ({ key, label, unit, def, min, max, ...extra });
const sel = (key, label, opts, def) => ({ key, label, opts, def });
const WAVES = [['dc', '直流'], ['sin', '正弦波'], ['sq', '方形波'], ['tri', '三角波'], ['saw', 'のこぎり波'], ['step', 'ステップ']];
const ac = (p) => p.w && p.w !== 'dc' && p.w !== 'step';
const srcParams = (u, v, a) => [
  sel('w', '波形', WAVES, 'dc'),
  num('v', u === 'V' ? '電圧' : '電流', u, v, -1e3, 1e3, { when: (p) => !ac(p), lin: u === 'V' ? [-24, 24] : [-0.05, 0.05] }),
  num('t0', '立ち上がりの時刻', 's', 0, 0, 1e3, { when: (p) => p.w === 'step' }),
  num('a', '振幅', u, a, 0, 1e4, { when: ac }), num('f', '周波数', 'Hz', 1000, 1e-3, 1e9, { when: ac }),
  num('off', '直流分（オフセット）', u, 0, -1e3, 1e3, { when: ac, lin: u === 'V' ? [-12, 12] : [-0.05, 0.05] }),
  num('ph', '位相', '°', 0, -360, 360, { when: (p) => p.w === 'sin', lin: [-180, 180] }), num('d', 'デューティ比', '%', 50, 1, 99, { when: (p) => p.w === 'sq', lin: [1, 99] }),
];
const waveSym = { dc: '', sin: 'M-8 0Q-4 -9 0 0T8 0', sq: 'M-8 4V-4H0V4H8V-4', tri: 'M-8 0L-4 -6L4 6L8 0', saw: 'M-8 5L0 -5V5L8 -5', step: 'M-8 5H0V-5H8' };
const pins2 = [[-2, 0], [2, 0]];

export const ANALOG = {
  R: { name: '抵抗', pre: 'R', cat: 'passive', pins: pins2, box: [-2, -0.7, 2, 0.7], sym: () => lead2(18) + '<rect x="-18" y="-6" width="36" height="12" class="body"/>', params: [num('r', '抵抗', 'Ω', 1000, 1e-3, 1e12)], val: 'r' },
  C: { name: 'コンデンサ', pre: 'C', cat: 'passive', pins: pins2, box: [-2, -0.9, 2, 0.9], sym: () => lead2(3) + L('M-3 -11V11 M3 -11V11'), params: [num('c', '静電容量', 'F', 1e-6, 1e-15, 10), num('v0', '初期電圧', 'V', 0, -1e3, 1e3, { lin: [-12, 12] })], val: 'c' },
  L: { name: 'コイル', pre: 'L', cat: 'passive', pins: pins2, box: [-2, -0.8, 2, 0.6], sym: () => lead2(20) + L('M-20 0a5 6 0 0 1 10 0a5 6 0 0 1 10 0a5 6 0 0 1 10 0a5 6 0 0 1 10 0'), params: [num('l', 'インダクタンス', 'H', 1e-3, 1e-12, 1e4), num('i0', '初期電流', 'A', 0, -1e3, 1e3, { lin: [-0.1, 0.1] })], val: 'l' },
  POT: { name: '可変抵抗', pre: 'VR', cat: 'passive', pins: [[-2, 0], [2, 0], [0, 2]], box: [-2, -0.7, 2, 2], sym: () => lead2(18) + '<rect x="-18" y="-6" width="36" height="12" class="body"/>' + L('M0 32V10') + F('M0 6L-4 14H4Z'), params: [num('r', '全体の抵抗', 'Ω', 10000, 1e-3, 1e12), num('k', 'つまみの位置', '', 0.5, 0, 1, { lin: [0, 1] })], val: 'r' },
  T: { name: '変圧器', pre: 'T', cat: 'passive', pins: [[-2, -2], [-2, 2], [2, -2], [2, 2]], box: [-2, -2, 2, 2], sym: () => L('M-32 -32H-12V-20 M-32 32H-12V20 M32 -32H12V-20 M32 32H12V20', 'M-12 -20a6 5 0 0 1 0 10a6 5 0 0 1 0 10a6 5 0 0 1 0 10a6 5 0 0 1 0 10', 'M12 -20a6 5 0 0 0 0 10a6 5 0 0 0 0 10a6 5 0 0 0 0 10a6 5 0 0 0 0 10', 'M-2 -20V20 M2 -20V20') + '<circle class="fill" cx="-18" cy="-24" r="2"/><circle class="fill" cx="18" cy="-24" r="2"/>', params: [num('l', '1次側のインダクタンス', 'H', 1, 1e-9, 1e4), num('n', '巻数比 N1/N2', '', 1, 1e-3, 1e3), num('kc', '結合係数', '', 0.999, 0.01, 0.9999, { lin: [0.01, 0.9999] })], val: (p) => `${+(+p.n).toPrecision(3)}:1` },
  SW: { name: 'スイッチ', pre: 'S', cat: 'passive', pins: pins2, box: [-2, -1, 2, 0.4], sym: (p) => L('M-32 0H-14 M14 0H32', p.on ? 'M-12 -1L14 -1' : 'M-12 -1L11 -13') + '<circle class="body" cx="-13" cy="0" r="2.5"/><circle class="body" cx="13" cy="0" r="2.5"/>', params: [sel('on', '状態', [[0, '開（切）'], [1, '閉（入）']], 0)] },

  V: { name: '電圧源', pre: 'V', cat: 'source', pins: pins2, box: [-2, -1, 2, 1], sym: (p) => (p.w && p.w !== 'dc' ? L('M-32 0H-14 M14 0H32') + '<circle class="body" r="14"/>' + `<g class="up">${L(waveSym[p.w])}</g>` + L('M-25 -9H-19 M-22 -12V-6') : lead2(4) + L('M-4 -13V13') + '<path class="thick" d="M4 -7V7"/>' + L('M-17 -9H-11 M-14 -12V-6')), params: srcParams('V', 5, 1), val: 'src' },
  I: { name: '電流源', pre: 'I', cat: 'source', pins: pins2, box: [-2, -1, 2, 1], sym: () => L('M-32 0H-14 M14 0H32') + '<circle class="body" r="14"/>' + L('M-9 0H6') + F('M10 0L3 -4V4Z'), params: srcParams('A', 1e-3, 1e-3), val: 'src' },
  VCC: { name: '電源端子', pre: 'VCC', cat: 'source', pins: [[0, 0]], box: [-0.8, -1.3, 0.8, 0], sym: () => L('M0 0V-14 M-9 -14H9'), params: [num('v', '電圧（GND に対して）', 'V', 5, -1e3, 1e3, { lin: [-15, 15] })], val: 'v' },
  GND: { name: 'GND', pre: 'GND', cat: 'source', pins: [[0, 0]], box: [-0.8, 0, 0.8, 1.3], sym: () => L('M0 0V9 M-11 9H11 M-7 14H7 M-3 19H3'), params: [], hideId: true },
  E: { name: '電圧制御電圧源', pre: 'E', cat: 'source', pins: [[-2, -2], [-2, 2], [2, -2], [2, 2]], box: [-2, -2, 2, 2], sym: () => L('M-32 -32H-20 M-32 32H-20 M32 -32H12V-14 M32 32H12V14') + '<path class="body" d="M12 -14L24 0L12 14L0 0Z"/>' + L('M9 -5H15 M12 -8V-2 M9 5H15', 'M-25 -22H-19 M-22 -25V-19 M-25 22H-19'), params: [num('g', '増幅度', '', 10, -1e6, 1e6)], val: 'g' },
  G: { name: '電圧制御電流源', pre: 'G', cat: 'source', pins: [[-2, -2], [-2, 2], [2, -2], [2, 2]], box: [-2, -2, 2, 2], sym: () => L('M-32 -32H-20 M-32 32H-20 M32 -32H12V-14 M32 32H12V14') + '<path class="body" d="M12 -14L24 0L12 14L0 0Z"/>' + L('M12 -8V4') + F('M12 8L8 2H16Z') + L('M-25 -22H-19 M-22 -25V-19 M-25 22H-19'), params: [num('g', '相互コンダクタンス', 'S', 1e-3, -1e3, 1e3)], val: 'g' },

  D: { name: 'ダイオード', pre: 'D', cat: 'semi', pins: pins2, box: [-2, -0.7, 2, 0.7], sym: () => L('M-32 0H32 M9 -9V9') + F('M-9 -9L9 0L-9 9Z'), params: [num('vf', '順方向電圧（10 mA のとき）', 'V', 0.7, 0.1, 5, { lin: [0.2, 1.2] }), num('n', '理想係数', '', 1, 1, 4, { lin: [1, 2] })] },
  Z: { name: 'ツェナーダイオード', pre: 'ZD', cat: 'semi', pins: pins2, box: [-2, -0.8, 2, 0.8], sym: () => L('M-32 0H32 M5 -9H9V9H13') + F('M-9 -9L9 0L-9 9Z'), params: [num('vz', 'ツェナー電圧（5 mA のとき）', 'V', 5.1, 2, 200, { lin: [2, 24] }), num('vf', '順方向電圧（10 mA のとき）', 'V', 0.7, 0.1, 5, { lin: [0.2, 1.2] })], val: 'vz' },
  LED: { name: 'LED', pre: 'LED', cat: 'semi', pins: pins2, box: [-2, -1.2, 2, 0.7], sym: (p) => `<circle class="glow" r="15" data-glow="${p.col || 'red'}"/>` + L('M-32 0H32 M9 -9V9', 'M0 -12L6 -20 M6 -10L12 -18') + F('M-9 -9L9 0L-9 9Z') + F('M7 -22L7 -17L3 -20Z') + F('M13 -20L13 -15L9 -18Z'), params: [sel('col', '色', [['red', '赤（1.8 V）'], ['yellow', '黄（2.0 V）'], ['green', '緑（2.2 V）'], ['blue', '青（3.0 V）'], ['white', '白（3.1 V）']], 'red')] },
  NPN: { name: 'NPN トランジスタ', pre: 'Q', cat: 'semi', pins: [[-2, 0], [1, -2], [1, 2]], box: [-2, -2, 1.4, 2], sym: () => '<circle class="body thin" cx="4" cy="0" r="18"/>' + L('M-32 0H-4 M-4 -6L16 -18V-32 M-4 6L16 18V32') + '<path class="thick" d="M-4 -12V12"/>' + F('M14.5 17L5.5 15.7L9.5 9.5Z'), params: [num('beta', '電流増幅率 β', '', 100, 1, 2000, { lin: [20, 500] }), num('va', 'アーリー電圧（0 = 効果なし）', 'V', 0, 0, 1000, { lin: [0, 200] })] },
  PNP: { name: 'PNP トランジスタ', pre: 'Q', cat: 'semi', pins: [[-2, 0], [1, 2], [1, -2]], box: [-2, -2, 1.4, 2], sym: () => '<circle class="body thin" cx="4" cy="0" r="18"/>' + L('M-32 0H-4 M-4 -6L16 -18V-32 M-4 6L16 18V32') + '<path class="thick" d="M-4 -12V12"/>' + F('M-2 -7L2.8 -14.6L7.2 -8.2Z'), params: [num('beta', '電流増幅率 β', '', 100, 1, 2000, { lin: [20, 500] }), num('va', 'アーリー電圧（0 = 効果なし）', 'V', 0, 0, 1000, { lin: [0, 200] })] },
  NMOS: { name: 'NMOS', pre: 'M', cat: 'semi', pins: [[-2, 0], [1, -2], [1, 2]], box: [-2, -2, 1.4, 2], sym: () => L('M-32 0H-8 M-8 -11V11 M16 -32V-9H-2 M16 32V9H-2') + '<path class="thick" d="M-2 -13V13"/>' + F('M10 9L2 5V13Z'), params: [num('vth', 'しきい値電圧', 'V', 1, 0.05, 20, { lin: [0.3, 4] }), num('k', 'K = μCox·W/L', 'A/V²', 2e-3, 1e-9, 1e3), num('lam', 'チャネル長変調 λ', '1/V', 0, 0, 1, { lin: [0, 0.1] })] },
  PMOS: { name: 'PMOS', pre: 'M', cat: 'semi', pins: [[-2, 0], [1, 2], [1, -2]], box: [-2, -2, 1.4, 2], sym: () => L('M-32 0H-13 M-8 -11V11 M16 -32V-9H-2 M16 32V9H-2') + '<circle class="body" cx="-10.5" cy="0" r="2.5"/><path class="thick" d="M-2 -13V13"/>' + F('M3 -9L11 -13V-5Z'), params: [num('vth', 'しきい値電圧（大きさ）', 'V', 1, 0.05, 20, { lin: [0.3, 4] }), num('k', 'K = μCox·W/L', 'A/V²', 2e-3, 1e-9, 1e3), num('lam', 'チャネル長変調 λ', '1/V', 0, 0, 1, { lin: [0, 0.1] })] },
  OA: { name: 'オペアンプ', pre: 'U', cat: 'semi', pins: [[-3, 1], [-3, -1], [3, 0]], box: [-3, -2, 3, 2], sym: (p) => L('M-48 16H-24 M-48 -16H-24 M28 0H48') + '<path class="body" d="M-24 -30L28 0L-24 30Z"/>' + L('M-19 16H-11 M-15 12V20 M-19 -16H-11'), params: [num('vp', '出力の上限', 'V', 12, 0, 1000, { lin: [0, 24] }), num('vn', '出力の下限', 'V', -12, -1000, 0, { lin: [-24, 0] }), num('gbw', '利得帯域幅積 GBW', 'Hz', 1e6, 1, 1e12)] },

  VM: { name: '電圧計', pre: 'VM', cat: 'meter', pins: pins2, box: [-2, -1, 2, 1], sym: () => L('M-32 0H-14 M14 0H32') + '<circle class="body" r="14"/><text class="up sym" y="5">V</text>' + L('M-25 -9H-19 M-22 -12V-6'), params: [], live: 'v' },
  AM: { name: '電流計', pre: 'AM', cat: 'meter', pins: pins2, box: [-2, -1, 2, 1], sym: () => L('M-32 0H-14 M14 0H32') + '<circle class="body" r="14"/><text class="up sym" y="5">A</text>' + L('M-25 -9H-19 M-22 -12V-6'), params: [], live: 'i' },
  LB: { name: 'ラベル（同じ名前どうしがつながる）', pre: 'N', cat: 'meter', pins: [[0, 0]], box: [-0.4, -1.3, 1.6, 0], sym: () => L('M0 0V-6') + '<circle class="body" cx="0" cy="-8" r="2.5"/>', params: [{ key: 'name', label: '名前', text: true, def: 'OUT' }], hideId: true, val: 'name' },
};
export const LED_VF = { red: 1.8, yellow: 2.0, green: 2.2, blue: 3.0, white: 3.1 };
export const LED_COL = { red: '#ff4436', yellow: '#ffc400', green: '#1fd65f', blue: '#3d7bff', white: '#eaf2ff' };

// ---------------------------------------------------------------- デジタル
const inPins = (n, x = -3) => (n === 1 ? [[x, 0]] : n === 2 ? [[x, -1], [x, 1]] : n === 3 ? [[x, -1], [x, 0], [x, 1]] : [[x, -2], [x, -1], [x, 1], [x, 2]]);
const nIn = sel('n', '入力の数', [[2, '2'], [3, '3'], [4, '4']], 2);
const gate = (name, pre, shape, bubble, xor) => ({
  name, pre, cat: 'gate', logic: true, pins: (p) => [...inPins(+p.n || 2), [3, 0]], ins: (p) => +p.n || 2, box: (p) => [-3, +p.n === 4 ? -2.4 : -1.5, 3, +p.n === 4 ? 2.4 : 1.5], params: [nIn],
  sym: (p) => inPins(+p.n || 2).map(([, y]) => L(`M-48 ${y * G}H${shape === 'or' ? (Math.abs(y) === 2 ? -26 : y ? -18 : -16) : -22}`)).join('') + (+p.n === 4 ? L(`M${shape === 'or' ? -26 : -22} -36V36`) : '')
    + (shape === 'and' ? '<path class="body" d="M-22 -22H0A22 22 0 0 1 0 22H-22Z"/>' : '<path class="body" d="M-24 -22Q-12 0 -24 22H-10Q12 22 22 0Q12 -22 -10 -22Z"/>')
    + (xor ? L('M-30 -22Q-18 0 -30 22') : '') + (bubble ? '<circle class="body" cx="26" cy="0" r="4"/>' + L('M30 0H48') : L('M22 0H48')),
});
const chip = (w, h, ins, outs, title, clk = -1) => { // 箱の記号。ins/outs: [名前, y]
  let s = `<rect class="body" x="${-w * G}" y="${-h * G}" width="${2 * w * G}" height="${2 * h * G}"/>`;
  ins.forEach(([n, y], i) => { s += L(`M${-(w + 1) * G} ${y * G}H${-w * G}`); s += i === clk ? L(`M${-w * G} ${y * G - 5}l8 5l-8 5`) : ''; s += `<text class="up pin" x="${-w * G + (i === clk ? 11 : 4)}" y="${y * G + 4}" style="text-anchor:start">${n}</text>`; });
  outs.forEach(([n, y]) => { s += L(`M${w * G} ${y * G}H${(w + 1) * G}`) + `<text class="up pin" x="${w * G - 4}" y="${y * G + 4}" style="text-anchor:end">${n === QN ? 'Q' : n}</text>` + (n === QN ? `<path style="stroke-width:1.2" d="M${w * G - 12} ${y * G - 6}h8"/>` : ''); });   // 上線は文字だと右にずれるので、線で引く
  return s + (title ? `<text class="up ttl" x="0" y="${-h * G + 12}">${title}</text>` : '');
};
const block = (name, pre, w, h, ins, outs, title, clk = -1, params = []) => ({
  name, pre, cat: 'block', logic: true, ins: () => ins.length, pins: () => [...ins.map(([, y]) => [-(w + 1), y]), ...outs.map(([, y]) => [w + 1, y])],
  box: [-(w + 1), -h, w + 1, h], sym: () => chip(w, h, ins, outs, title, clk), params, fixed: true, clk,
});
const QN = 'Q̅';
const SEG = { a: 'M-9 -20H9', b: 'M10 -19V-1', c: 'M10 1V19', d: 'M-9 20H9', e: 'M-10 1V19', f: 'M-10 -19V-1', g: 'M-9 0H9' };
export const SEG_ON = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg', 'abcefg', 'cdefg', 'adef', 'bcdeg', 'adefg', 'aefg'];
export const DIGITAL = {
  IN: { name: '入力スイッチ', pre: 'A', cat: 'io', logic: true, ins: () => 0, pins: () => [[2, 0]], box: [-2, -0.9, 2, 0.9], sym: (p) => L('M16 0H32') + `<rect class="body io ${+p.v ? 'hi' : ''}" x="-28" y="-12" width="44" height="24" rx="4"/><text class="up sym" x="-6" y="5">${+p.v ? 1 : 0}</text>`, params: [sel('v', '値', [[0, '0'], [1, '1']], 0)] },
  CLK: { name: 'クロック', pre: 'CLK', cat: 'io', logic: true, ins: () => 0, pins: () => [[2, 0]], box: [-2, -0.9, 2, 0.9], sym: () => L('M16 0H32') + '<rect class="body io" x="-28" y="-12" width="44" height="24" rx="4"/>' + L('M-21 5V-5H-13V5H-5V-5H3V5H9'), params: [num('per', '周期（ゲート遅延の何倍か）', 'τ', 40, 4, 1000, { lin: [8, 200], int: true })] },
  H: { name: '1（High）', pre: 'H', cat: 'io', logic: true, ins: () => 0, pins: () => [[1, 0]], box: [-1, -0.7, 1, 0.7], sym: () => L('M4 0H16') + '<text class="up sym" x="-4" y="5">1</text>', params: [], hideId: true },
  LO: { name: '0（Low）', pre: 'LO', cat: 'io', logic: true, ins: () => 0, pins: () => [[1, 0]], box: [-1, -0.7, 1, 0.7], sym: () => L('M4 0H16') + '<text class="up sym" x="-4" y="5">0</text>', params: [], hideId: true },
  OUT: { name: '出力ランプ', pre: 'Y', cat: 'io', logic: true, ins: () => 1, pins: () => [[-2, 0]], box: [-2, -0.9, 1, 0.9], sym: () => L('M-32 0H-12') + '<circle class="body lamp" cx="0" cy="0" r="12"/><text class="up sym lv" y="5">X</text>', params: [] },
  HEX: { name: '7セグメント表示（4ビット）', pre: 'DSP', cat: 'io', logic: true, ins: () => 4, pins: () => [[-3, -2], [-3, -1], [-3, 1], [-3, 2]], box: [-3, -2.4, 2, 2.4], sym: () => '<rect class="body" x="-32" y="-38" width="64" height="76"/>' + [[-2, '1'], [-1, '2'], [1, '4'], [2, '8']].map(([y, n]) => L(`M-48 ${y * G}H-32`) + `<text class="up pin" x="-28" y="${y * G + 4}" style="text-anchor:start">${n}</text>`).join('') + '<g transform="translate(10 0)">' + Object.entries(SEG).map(([k, d]) => `<path class="seg" data-seg="${k}" d="${d}"/>`).join('') + '</g>', params: [], fixed: true },
  NOT: { name: 'NOT', pre: 'G', cat: 'gate', logic: true, ins: () => 1, pins: () => [[-2, 0], [2, 0]], box: [-2, -1, 2, 1], sym: () => L('M-32 0H-14 M18 0H32') + '<path class="body" d="M-14 -13L10 0L-14 13Z"/><circle class="body" cx="14" cy="0" r="4"/>', params: [] },
  AND: gate('AND', 'G', 'and'), OR: gate('OR', 'G', 'or'), NAND: gate('NAND', 'G', 'and', true), NOR: gate('NOR', 'G', 'or', true), XOR: gate('XOR', 'G', 'or', false, true), XNOR: gate('XNOR', 'G', 'or', true, true),
  DFF: block('D フリップフロップ', 'FF', 2, 2, [['D', -1], ['', 1]], [['Q', -1], [QN, 1]], '', 1),
  JK: block('JK フリップフロップ', 'FF', 2, 3, [['J', -2], ['', 0], ['K', 2]], [['Q', -2], [QN, 2]], '', 1),
  TFF: block('T フリップフロップ', 'FF', 2, 2, [['T', -1], ['', 1]], [['Q', -1], [QN, 1]], '', 1),
  SR: block('SR ラッチ', 'FF', 2, 2, [['S', -1], ['R', 1]], [['Q', -1], [QN, 1]], ''),
  DL: block('D ラッチ', 'FF', 2, 2, [['D', -1], ['E', 1]], [['Q', -1], [QN, 1]], ''),
  HA: block('半加算器', 'HA', 2, 2, [['A', -1], ['B', 1]], [['S', -1], ['C', 1]], 'HA'),
  FA: block('全加算器', 'FA', 2, 3, [['A', -2], ['B', 0], ['Cin', 2]], [['S', -2], ['Co', 2]], 'FA'),
  MUX: block('2入力マルチプレクサ', 'MX', 2, 3, [['0', -2], ['1', 0], ['S', 2]], [['Y', 0]], 'MUX'),
  CNT: block('4ビットカウンタ', 'CT', 2, 3, [['', -2], ['R', 2]], [['1', -2], ['2', -1], ['4', 1], ['8', 2]], 'CNT', 0),
  LB2: { name: 'ラベル（同じ名前どうしがつながる）', pre: 'N', cat: 'io', logic: true, ins: () => 0, pins: () => [[0, 0]], box: [-0.4, -1.3, 1.6, 0], sym: () => L('M0 0V-6') + '<circle class="body" cx="0" cy="-8" r="2.5"/>', params: [{ key: 'name', label: '名前', text: true, def: 'X1' }], hideId: true, val: 'name', label: true },
};
export const PARTS = { ...ANALOG, ...DIGITAL };
export const CATS = { passive: '受動素子', source: '電源', semi: '半導体', meter: '計器・ラベル', io: '入出力', gate: 'ゲート', block: 'ブロック' };
export const partOf = (c) => PARTS[c.t];
export const pinsOf = (c) => { const d = PARTS[c.t]; return typeof d.pins === 'function' ? d.pins(c.p) : d.pins; };
export const boxOf = (c) => { const d = PARTS[c.t]; return typeof d.box === 'function' ? d.box(c.p) : d.box; };
export const rot = ([x, y], r) => (r === 1 ? [-y, x] : r === 2 ? [-x, -y] : r === 3 ? [y, -x] : [x, y]);
export const pinPos = (c) => pinsOf(c).map(p => { const [x, y] = rot(p, c.r || 0); return [c.x + x, c.y + y]; });
// 記号の線（端子からのびる足など）の上にある、端子でない格子点 [x, y, いちばん近い端子の番号]。配線の端がここに触れると、つながって見えるのにつながらない
const LEADS = new Map();
export function leadPos(c) {
  const s = PARTS[c.t].sym(c.p), pins = pinsOf(c), k = c.t + pins.length;
  if (!LEADS.has(k)) {
    const on = new Map(), add = (x0, y0, x1, y1) => { if (x0 !== x1 && y0 !== y1) return; for (let x = Math.ceil((Math.min(x0, x1) - 4) / G); x * G <= Math.max(x0, x1) + 4; x++) for (let y = Math.ceil((Math.min(y0, y1) - 4) / G); y * G <= Math.max(y0, y1) + 4; y++) if (x0 === x1 ? x * G === x0 : y * G === y0) on.set(`${x},${y}`, [x, y]); };
    for (const [, d] of s.matchAll(/ d="([^"]+)"/g)) { let x = NaN, y = NaN; for (const [, o, a] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) { const n = (a.match(/-?[\d.]+/g) || []).map(Number), p = [x, y]; if (o === 'M' || o === 'L') [x, y] = n; else if (o === 'H') x = n[0]; else if (o === 'V') y = n[0]; else { x = y = NaN; } if (o !== 'M' && Number.isFinite(p[0] + p[1] + x + y)) add(...p, x, y); } }
    const near = ([x, y]) => pins.map((q, i) => [Math.hypot(q[0] - x, q[1] - y), i]).sort((a, b) => a[0] - b[0])[0];
    LEADS.set(k, [...on.values()].map(p => [...p, ...near(p)]).filter(p => p[2] > 0 && p[2] <= 2 && (p[0] === pins[p[3]][0] || p[1] === pins[p[3]][1])).map(([x, y, , i]) => [x, y, i]));
  }
  return LEADS.get(k).map(([a, b, i]) => { const [x, y] = rot([a, b], c.r || 0); return [c.x + x, c.y + y, i]; });
}
export function defaults(t) { const p = {}; for (const q of PARTS[t].params) p[q.key] = q.def; return p; }

// 部品 → エンジンの素子（端子の順はそのまま）
export function toElement(c, n) {
  const p = c.p, id = c.id;
  switch (c.t) {
    case 'Z': return { id, k: 'D', n, p: { vf: p.vf, vz: p.vz } };
    case 'LED': return { id, k: 'D', n, p: { vf: LED_VF[p.col] || 1.8, n: 2 } };
    case 'NPN': return { id, k: 'Q', n, p: { beta: p.beta, va: p.va } };
    case 'PNP': return { id, k: 'Q', n, p: { beta: p.beta, va: p.va, pnp: true } };
    case 'NMOS': return { id, k: 'M', n, p };
    case 'PMOS': return { id, k: 'M', n, p: { ...p, pmos: true } };
    case 'VCC': return { id, k: 'V', n: [n[0], -1], p: { w: 'dc', v: p.v } };
    case 'SW': return { id, k: 'SW', n, p: { on: +p.on } };
    default: return { id, k: c.t, n, p };
  }
}
