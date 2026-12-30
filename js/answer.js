// 「入力用の答え」の書式と採点
//
// 書式（問題管理表の「入力用の答え」列）：
//   1行に1小問。行頭に (1) などの番号。小問の中の複数の答えは「 ; 」で区切る。
//   答えの前に「ラベル：」（全角コロン）を付けると、入力欄の名前になる。数式は $...$ で書ける。
//     (1) 14/3
//     (2) 最大値：7/4 ; 最小値：-3-2sqrt(3)
//     (3) {1, 35, 251, 505}            … 順不同の組（すべて答える）
//     (4) (30/11, 48/11)                … 順序のある組（座標など）
//     (5) 9:4                           … 比
//     (6) a<-3 または 3<a               … 範囲（不等式。「かつ」「なし」「すべての実数」も可）
//     (7) 場合分け{ m<=1/2 → 6-2m | m>=1/2 → (14m+8)/3 }   … 区切りの | の前後は空白
//     (8) 証明                          … 証明・図示・記述は自己採点（記述：本文 と書くと答え合わせで表示）
//     (9) ≒3.18                         … 近い値でよい数（相対誤差 2 % まで正解）
//     (10) 論理{A B' + C}               … 論理式（真理値表が同じなら正解）。論理4{…} は文字の数が 4 以下であることも確かめる
//          否定は A'・!A・¬A、積は並べる・・*・&、和は + か |、排他的論理和は ⊕ か ^
//   ラベルの 〔mA〕 は、その単位で答える欄。答えに「4 mA」と単位を付けて書いてもよい（違う単位なら知らせる）
//   数の後ろの単位（18個、120° など）は表示用で、採点では無視する。

import { parse, compile, freeVars, toTeX, toPlain, plainChars } from './parser.js';

export const FILE_VERSION = '0.1.17';

const SELF_WORDS = /^(証明|図示|記述|略|解答参照)/;
const UNIT_RE = /(°|個|通り|桁|本|人|回|枚|組|点|色|日|番目|倍|秒|分|円|度|段|列|行|面|辺|頂点|種類)$/;
const INT_VARS = new Set(['n']);

// ---------------------------------------------------------------- 書式の読み取り
function splitTop(s, seps) {
  // 括弧の外にある区切り（文字列の配列）で分割
  const out = []; let depth = 0, last = 0, inMath = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '$') inMath = !inMath;
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && !inMath) {
      const sep = seps.find(x => s.startsWith(x, i));
      if (sep) { out.push(s.slice(last, i)); i += sep.length - 1; last = i + 1; }
    }
  }
  out.push(s.slice(last));
  return out.map(x => x.trim()).filter(x => x !== '');
}

export function parseSpec(text) {
  if (!text || !String(text).trim()) return null;
  const lines = String(text).replace(/\r/g, '').split(/\n|｜/).map(l => l.trim()).filter(Boolean);
  const parts = [];
  for (const line of lines) {
    const m = line.match(/^\((\d+)\)\s*/);
    const n = m ? m[1] : '';
    const body = m ? line.slice(m[0].length) : line;
    const fields = splitTop(body, [' ; ', '；', ';']).map(parseField);
    parts.push({ n, fields });
  }
  return { parts };
}

function parseField(src) {
  let label = null, body = src.trim();
  const lm = body.match(/^([^：]{1,80})：\s*/);
  if (lm && !/^場合分け/.test(body)) { label = lm[1].trim(); body = body.slice(lm[0].length).trim(); }
  const f = { label, src: body };
  if (SELF_WORDS.test(body)) {
    const sm = body.match(/^(証明|図示|記述|略|解答参照)\s*[:：]?\s*(.*)$/);
    return { ...f, kind: 'self', sub: sm[1], text: sm[2] || '' };
  }
  const bm = body.match(/^論理(\d*)\{([\s\S]*)\}$/);
  if (bm) return { ...f, src: bm[2].trim(), kind: 'bool', b: parseBool(bm[2]), max: bm[1] ? +bm[1] : null };
  if (/^[≒≈]/.test(body)) { const v = parseValue(body.slice(1)); return { ...f, src: body.slice(1).trim(), kind: 'expr', value: v, tol: 0.02 }; }
  const cm = body.match(/^場合分け\s*\{([\s\S]*)\}$/);
  if (cm) {
    const cases = splitTop(cm[1], [' | ']).map(c => {
      const k = c.search(/→|=>/);
      if (k < 0) throw new Error(`場合分けの「→」がありません：${c}`);
      const cond = c.slice(0, k).trim(), val = c.slice(k).replace(/^(→|=>)/, '').trim();
      return { cond: parseCond(cond), condSrc: cond, val: parseValue(val), valSrc: val };
    });
    return { ...f, kind: 'cases', cases };
  }
  if (/^\{[\s\S]*\}$/.test(body)) {
    const items = splitTop(body.slice(1, -1), [',']).map(parseValue);
    return { ...f, kind: 'set', items };
  }
  if (/^\d+(\.\d+)?(:\d+(\.\d+)?)+$/.test(body.replace(/\s/g, ''))) {
    return { ...f, kind: 'ratio', items: body.replace(/\s/g, '').split(':').map(Number) };
  }
  if (isCondition(body)) return { ...f, kind: 'range', cond: parseCond(body) };
  const v = parseValue(body);
  if (v.ast.t === 'tuple') return { ...f, kind: 'tuple', items: v.ast.items.map(a => ({ ast: a, fn: compile(a), unit: '' })) };
  return { ...f, kind: 'expr', value: v };
}

// ---------------------------------------------------------------- 論理式
export function parseBool(src) {
  const s = String(src).normalize('NFKC').replace(/([A-Za-z](?:_?\d+)?)[\u0304\u0305]/g, "$1'").replace(/\band\b/gi, '*').replace(/\bor\b/gi, '+').replace(/\bxor\b/gi, '^').replace(/\bnot\b/gi, '!').replace(/[’′`]/g, "'").replace(/\s+/g, ' ').trim(), t = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; if (c === ' ') continue;
    if (/[A-Za-z]/.test(c)) { const m = /^[A-Za-z](?:_?\d+|_[A-Za-z])?/.exec(s.slice(i))[0]; t.push({ k: 'v', v: m.replace('_', '').replace(/^[a-z]/, (x) => x.toUpperCase()) }); i += m.length - 1; } else if (c === '0' || c === '1') t.push({ k: 'c', v: +c });
    else if ("'()".includes(c)) t.push({ k: c }); else if ('!~¬'.includes(c)) t.push({ k: '!' }); else if ('+|∨'.includes(c)) { if (s[i + 1] === c && c === '|') i++; t.push({ k: '+' }); } else if ('*&·・∧'.includes(c)) { if (s[i + 1] === c && c === '&') i++; t.push({ k: '*' }); } else if ('⊕^'.includes(c)) t.push({ k: '^' });
    else throw new Error(`論理式で使えない文字「${c}」があります（否定は A'）`);
  }
  let i = 0; const pk = () => t[i] && t[i].k;
  const or = () => { let a = xr(); while (pk() === '+') { i++; a = { o: '+', a, b: xr() }; } return a; };
  const xr = () => { let a = an(); while (pk() === '^') { i++; a = { o: '^', a, b: an() }; } return a; };
  const an = () => { let a = un(); while (['*', 'v', 'c', '(', '!'].includes(pk())) { if (pk() === '*') i++; a = { o: '*', a, b: un() }; } return a; };
  const un = () => { let a; const x = t[i++]; if (!x) throw new Error('論理式が途中で終わっています'); if (x.k === '!') a = { o: '!', a: un() }; else if (x.k === 'v') a = { o: 'v', v: x.v }; else if (x.k === 'c') a = { o: 'c', v: x.v }; else if (x.k === '(') { a = or(); if (pk() !== ')') throw new Error('括弧が閉じていません'); i++; } else throw new Error('論理式の形が正しくありません'); while (pk() === "'") { i++; a = { o: '!', a }; } return a; };
  if (!t.length) throw new Error('答えが空です');
  const r = or(); if (i < t.length) throw new Error('論理式の形が正しくありません'); return r;
}
const bEval = (a, s) => (a.o === 'v' ? s[a.v] : a.o === 'c' ? a.v : a.o === '!' ? 1 - bEval(a.a, s) : a.o === '+' ? bEval(a.a, s) | bEval(a.b, s) : a.o === '*' ? bEval(a.a, s) & bEval(a.b, s) : bEval(a.a, s) ^ bEval(a.b, s));
const bVars = (a, o = new Set()) => { if (a.o === 'v') o.add(a.v); if (a.a) bVars(a.a, o); if (a.b) bVars(a.b, o); return o; };
const bCount = (a) => (a.o === 'v' ? 1 : (a.a ? bCount(a.a) : 0) + (a.b ? bCount(a.b) : 0));
export function boolTeX(a, p = 0) {
  const w = (s, q) => (q < p ? `(${s})` : s);
  if (a.o === 'v') return a.v.replace(/^([A-Z])(.+)$/, '$1_{$2}'); if (a.o === 'c') return String(a.v); if (a.o === '!') return `\\overline{${boolTeX(a.a)}}`;
  return a.o === '+' ? w(`${boolTeX(a.a, 1)}+${boolTeX(a.b, 1)}`, 1) : a.o === '^' ? w(`${boolTeX(a.a, 2)}\\oplus ${boolTeX(a.b, 2)}`, 2) : w(`${boolTeX(a.a, 3)}\\,${boolTeX(a.b, 3)}`, 3);
}
function checkBool(text, f) {
  const u = parseBool(String(text).replace(/^[A-Za-z]\w*\s*=\s*/, '')), vs = [...bVars(f.b)], ex = [...bVars(u)].filter(v => !vs.includes(v));
  if (ex.length) return { ok: false, error: `この答えでは使わない文字「${ex.join('，')}」が入っています` };
  for (let m = 0; m < 1 << vs.length; m++) { const s = {}; vs.forEach((v, i) => { s[v] = m >> i & 1; }); if (bEval(u, s) !== bEval(f.b, s)) return { ok: false }; }
  if (f.max && bCount(u) > f.max) return { ok: false, error: `値は合っていますが、もっと簡単にできます（文字は ${f.max} 個）` };
  return { ok: true };
}

// ラベルの単位 〔mA〕。答えに付けた単位が同じなら外し、違えば知らせる
export const labelUnit = (label) => { const m = /〔([^〕]+)〕/.exec(String(label || '').replace(/\$/g, '')); return m ? m[1] : null; };
function dropUnit(t, label) {
  const u = labelUnit(label); if (!u) return t;
  const n = (x) => plainChars(x).replace(/μ/g, 'u').replace(/Ω|ohm/gi, 'Ω').replace(/[\s^()*]/g, '');
  // 「10/7 mA」「10^16 cm⁻³」のように、式のあとに付けた単位も外す（前の部分だけで数になるとき）
  const num = (x) => { try { return freeVars(parse(x)).size === 0; } catch { return false; } };
  t = t.replace(/\s*(?:〔([^〕]+)〕|\[([^\]]+)\])$/, (_, a, b) => ' ' + (a || b)).trim();
  for (let k = 1; k < t.length; k++) if (n(t.slice(k)) === n(u) && !/^[\s^()*]/.test(t.slice(k)) && num(t.slice(0, k))) return t.slice(0, k).trim();
  const m = /^(.*[\d.)])\s*([A-Za-zμΩ%][A-Za-zμΩ/]*)$/.exec(t); if (!m || !num(m[1])) return t;
  if (/^(?:[kMGmunpµμ]?(?:V|A|Ω|W|Hz|F|H|S|J|C|T|s|m)|dB|%|°)$/.test(m[2])) throw new Error(`単位は ${u} で答えてください`);
  return t;
}

function stripUnit(s) {
  const m = s.match(UNIT_RE);
  if (m && /[\d)πe]\s*(°|[^\x00-\x7F]+)$/.test(s)) return { s: s.slice(0, -m[0].length).trim(), unit: m[0] };
  return { s, unit: '' };
}

function parseValue(src) {
  const { s, unit } = stripUnit(src.trim());
  const ast = parse(s);
  return { ast, fn: compile(ast), unit, src: s };
}

// ---------------------------------------------------------------- 条件（範囲）
const OR = ['または', ' or ', '∪', ',', '，', '、'];
const AND = ['かつ', ' and ', '&', '∩'];
function isCondition(s) {
  return /<|>|≦|≧|≤|≥|≠|!=|^なし$|^すべての実数$|^全ての実数$|^任意/.test(s);
}
function chain(src) {
  // a < b <= c を [{l, op, r}] に
  const s = src.replace(/≦|≤/g, '<=').replace(/≧|≥/g, '>=').replace(/!=/g, '≠');
  const parts = [], ops = [];
  let depth = 0, last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && '<>=≠'.includes(c)) {
      let op = c;
      if ((c === '<' || c === '>') && s[i + 1] === '=') op += '=';
      parts.push(s.slice(last, i)); ops.push(op); i += op.length - 1; last = i + 1;
    }
  }
  parts.push(s.slice(last));
  if (!ops.length) throw new Error(`不等号がありません：${src}`);
  const fns = parts.map(p => { const a = parse(p.trim()); return { ast: a, fn: compile(a) }; });
  return ops.map((op, k) => ({ l: fns[k], op, r: fns[k + 1] }));
}
export function parseCond(src) {
  const s = src.trim();
  if (/^なし$/.test(s)) return { kind: 'none', vars: new Set(), atoms: [], test: () => false };
  if (/^(すべての実数|全ての実数|任意)/.test(s)) return { kind: 'all', vars: new Set(), atoms: [], test: () => true };
  const disj = splitTop(s, OR).map(d => splitTop(d, AND).map(chain));
  const atoms = disj.flat(2);
  const vars = new Set();
  for (const a of atoms) { freeVars(a.l.ast, vars); freeVars(a.r.ast, vars); }
  return { kind: 'cond', vars, atoms, disj, test: (sc) => disj.some(conj => conj.every(ch => ch.every(a => cmp(a.l.fn(sc), a.r.fn(sc), a.op)))) };
}
function cmp(l, r, op) {
  if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
  const d = l - r, eq = Math.abs(d) <= 1e-9 * (1 + Math.abs(l) + Math.abs(r));
  switch (op) {
    case '<': return d < 0 && !eq;
    case '<=': return d < 0 || eq;
    case '>': return d > 0 && !eq;
    case '>=': return d > 0 || eq;
    case '=': return eq;
    case '≠': return !eq;
  }
  return false;
}

// ---------------------------------------------------------------- 採点
function rng(seed) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
const close = (a, b) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
// 数どうし：1e-9 のような小さい答えも、割合で比べる（正解が 0 のときだけ、計算の丸めの分を許す）
const closeNum = (e, b) => Math.abs(e - b) <= (e === 0 ? 1e-12 : 1e-7 * (Math.abs(e) >= 0.01 ? Math.max(1, Math.abs(e)) : Math.abs(e)));
// 大文字と小文字だけが違う文字（K と k）は、書き方の誤りとして知らせる（不正解として記録しない）
const extraError = (extra, vars) => { const near = extra.filter(v => [...vars].some(w => w !== v && w.toLowerCase() === v.toLowerCase())); return near.length ? { ok: false, error: `「${near.join('，')}」は、大文字と小文字を問題文に合わせてください`, syntax: true } : { ok: false, error: `この答えでは使わない文字「${extra.join('，')}」が入っています` }; };

// 組（座標）も含めた比較
function sameAny(u, e) {
  if (e.ast.t === 'tuple') {
    if (u.ast.t !== 'tuple' || u.ast.items.length !== e.ast.items.length) return { ok: false };
    for (let i = 0; i < e.ast.items.length; i++) {
      const r = sameValue({ ast: u.ast.items[i], fn: compile(u.ast.items[i]) }, { ast: e.ast.items[i], fn: compile(e.ast.items[i]) });
      if (!r.ok) return r;
    }
    return { ok: true };
  }
  if (u.ast.t === 'tuple') return { ok: false };
  return sameValue(u, e);
}

// 不定積分（積分定数 C を含む答え）：定数の差を許す
function sameAntiderivative(u, e) {
  const vars = [...new Set([...freeVars(e.ast), ...freeVars(u.ast)])].filter(v => v !== 'C');
  const r = rng(99);
  let diff = null, valid = 0;
  for (let k = 0; k < 200 && valid < 10; k++) {
    const s = { C: 0 };
    for (const v of vars) s[v] = INT_VARS.has(v) ? 1 + Math.floor(r() * 12) : -2 + r() * 4;
    const a = e.fn(s), b = u.fn(s);
    if (!Number.isFinite(a)) continue;
    if (!Number.isFinite(b)) return { ok: false };
    valid++;
    if (diff === null) diff = b - a;
    else if (!close(b - a, diff)) return { ok: false };
  }
  return valid >= 4 ? { ok: true } : { ok: false, error: '値を確かめられませんでした' };
}

// 式どうしの比較（自由変数に乱数を代入）
function sameValue(u, e) {
  const vars = [...new Set([...freeVars(e.ast), ...freeVars(u.ast)])];
  const extra = [...freeVars(u.ast)].filter(v => !freeVars(e.ast).has(v));
  if (extra.length) return extraError(extra, freeVars(e.ast));
  if (!vars.length) {
    const a = e.fn({}), b = u.fn({});
    if (Number.isInteger(a) && Number.isInteger(b)) return { ok: a === b };   // 2進数のような大きな整数は、ぴったり比べる
    return { ok: Number.isFinite(a) && Number.isFinite(b) && closeNum(a, b) };
  }
  for (const mode of ['pos']) {   // 回路の定数・物理量は正の値として比べる（√ や log の中が負にならないように）
    const r = rng(7 + mode.length);
    let valid = 0, bad = false;
    for (let k = 0; k < 200 && valid < 10; k++) {
      const s = {};
      for (const v of vars) {
        s[v] = mode === 'int' || INT_VARS.has(v) ? 1 + Math.floor(r() * 12)
          : mode === 'pos' ? 0.1 + r() * 4 : -3 + r() * 6;
      }
      const a = e.fn(s), b = u.fn(s);
      if (!Number.isFinite(a)) continue;
      valid++;
      if (!Number.isFinite(b) || !close(a, b)) { bad = true; break; }
    }
    if (bad) return { ok: false };
    if (valid >= 3) return { ok: true };
  }
  return { ok: false, error: '値を確かめられませんでした' };
}

// 正解の式で使う文字
function fieldVars(f) {
  const o = new Set(); if (!f) return o;
  for (const v of [f.value, ...(f.items || []), ...(f.cases || []).map(c => c.val)]) if (v && v.ast) freeVars(v.ast, o);
  return o;
}
const FN_WORD = 'arcsin|arccos|arctan|asin|acos|atan|sinh|cosh|tanh|sin|cos|tan|exp|log|ln|sqrt|abs|pi|theta';
// 答えの書き方の違いをそろえる（入力欄の下の表示と採点で同じものを使う）
export function cleanUser(text, field) {
  let t = plainChars(text || '').trim().replace(/、/g, ',').replace(/\s*[〔[]°[〕\]]$/, '').replace(/°/g, '');
  // 「V_o = 3」「v(t)=…」「I≒3」「約 3」の前の部分を外す
  if (!/[<>]/.test(t)) t = t.replace(/^(?:[A-Za-zα-ωΑ-Ωħ|][^=≒≈<>+*]{0,20}|\([^)]*\))\s*(?:=(?!=)|[≒≈])\s*/, '');
  t = t.replace(/^(?:=|≒|≈|約|およそ)\s*/, '');
  if (field && field.kind === 'set') t = t.replace(/または|および|と/g, ',');
  if (!field || field.kind === 'expr') t = t.replace(/^([-+]?\d{1,3}(?:,\d{3})+)(?=$|[.\s\D])/, m => m.replace(/,/g, ''));   // 12,500
  t = t.replace(/(\d)\s*[xX]\s*(?=10\s*\^)/g, '$1*');   // 3x10^-3
  if (field) t = dropUnit(t, field.label);
  const vars = fieldVars(field);
  // V_m を Vm、ω を w と書いた答え。別々の文字の積とまぎれるとき（どちらの文字も答えに使うとき）は読みかえない
  const alias = new Map();
  for (const v of vars) { const m = /^(.)_([A-Za-zπα-ω]+)$/.exec(v); if (m && !(vars.has(m[1]) && [...m[2]].every(c => vars.has(c)))) alias.set(m[1] + m[2], v); }
  if (alias.size) t = t.replace(new RegExp(`${FN_WORD}|${[...alias.keys()].sort((a, b) => b.length - a.length).join('|')}`, 'g'), m => alias.get(m) || m);
  if (vars.has('ω') || vars.has('ω_0')) if (!vars.has('w')) t = t.replace(/w/g, 'ω');
  return stripUnit(t).s;
}

function parseUserValue(text, field) {
  const t = cleanUser(text, field);
  if (!t) throw new Error('答えが空です');
  const ast = parse(t);
  return { ast, fn: compile(ast) };
}

function expandPM(s) {
  if (!s.includes('±')) return [s];
  return [s.replace('±', '+'), s.replace('±', '-')];
}

// 区分的な値（場合分け）どうしの比較：条件の変数に値を入れて、同じ点で同じ値かを調べる
function boundaryRoots(conds) {
  const roots = [];
  for (const c of conds) {
    if (!c || c.kind !== 'cond' || c.vars.size !== 1) continue;
    const v = [...c.vars][0];
    for (const a of c.atoms) {
      const f = (x) => { const s = { [v]: x }; return a.l.fn(s) - a.r.fn(s); };
      let px = -50, pf = f(px);
      for (let x = -50 + 0.05; x <= 50; x += 0.05) {
        const fx = f(x);
        if (Number.isFinite(pf) && Number.isFinite(fx) && (pf === 0 || pf * fx < 0)) {
          let lo = px, hi = x;
          for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid; }
          roots.push((lo + hi) / 2);
        }
        px = x; pf = fx;
      }
    }
  }
  return roots;
}

function samplePoints(vars, conds, { avoidBoundary }) {
  const r = rng(12345);
  const pts = [];
  const vs = [...vars];
  const roots = vs.length === 1 ? boundaryRoots(conds) : [];
  for (let k = 0; k < 400; k++) {
    const s = {};
    for (const v of vs) s[v] = INT_VARS.has(v) ? 1 + Math.floor(r() * 30) : (k < 300 ? -12 + r() * 24 : -60 + r() * 120);
    pts.push(s);
  }
  if (vs.length === 1) {
    const v = vs[0];
    for (const b of roots) {
      if (avoidBoundary) { pts.push({ [v]: b + 1e-3 }, { [v]: b - 1e-3 }); }
      else pts.push({ [v]: b }, { [v]: b + 1e-6 }, { [v]: b - 1e-6 }, { [v]: b + 0.3 }, { [v]: b - 0.3 });
    }
    if (INT_VARS.has(v)) for (let n = 0; n <= 40; n++) pts.push({ [v]: n });
  }
  if (avoidBoundary && roots.length) {
    const v = vs[0];
    return pts.filter(p => roots.every(b => Math.abs(p[v] - b) > 1e-4));
  }
  return pts;
}

function checkRange(userText, cond) {
  const r = checkRange1(userText, cond);
  // 「K>0, K<6」のカンマは「かつ」のつもりでも書くので、その読み方でも確かめる
  if (r.ok || r.syntax || !/[,，、]/.test(userText)) return r;
  return checkRange1(String(userText).replace(/[,，、]/g, ' かつ '), cond).ok ? { ok: true } : r;
}
function checkRange1(userText, cond) {
  let u;
  try { u = parseCond(String(userText).trim().replace(/[，、]/g, ',').replace(/°/g, '')); }
  catch (e) { return { ok: false, error: e.message, syntax: true }; }
  const extra = [...u.vars].filter(v => !cond.vars.has(v));
  if (extra.length && cond.vars.size) return extraError(extra, cond.vars);
  const vars = new Set([...cond.vars, ...u.vars]);
  if (!vars.size) return { ok: u.kind === cond.kind };
  const pts = samplePoints(vars, [cond, u], { avoidBoundary: false });
  for (const p of pts) if (cond.test(p) !== u.test(p)) return { ok: false };
  return { ok: true };
}

function piecewise(cases) {
  return (s) => { for (const c of cases) if (c.cond.test(s)) return c.val.fn(s); return undefined; };
}
function checkCases(user, expected) {
  // user / expected: [{cond, val}]（場合分けしていない答えは cond=すべて の1つ）
  const conds = [...expected.map(c => c.cond), ...user.map(c => c.cond)];
  const vars = new Set();
  for (const c of conds) for (const v of c.vars) vars.add(v);
  for (const c of [...expected, ...user]) for (const v of freeVars(c.val.ast)) vars.add(v);
  const fe = piecewise(expected), fu = piecewise(user);
  const pts = samplePoints(vars, conds, { avoidBoundary: true });
  let compared = 0;
  for (const p of pts) {
    const a = fe(p);
    if (a === undefined || !Number.isFinite(a)) continue;
    const b = fu(p);
    if (b === undefined) return { ok: false, error: '場合分けの条件で、すべての場合をつくせていません' };
    compared++;
    if (!Number.isFinite(b) || !close(a, b)) return { ok: false };
  }
  return compared >= 5 ? { ok: true } : { ok: false, error: '値を確かめられませんでした' };
}

const ALL = { kind: 'all', vars: new Set(), atoms: [], test: () => true };

// input: { mode: 'plain', text } | { mode: 'cases', rows: [{ cond, val }] }
export function checkField(field, input) {
  try {
    if (field.kind === 'self') return { ok: null };
    if (input.mode === 'cases') {
      const rows = input.rows.filter(r => r.cond.trim() || r.val.trim());
      if (!rows.length) return { ok: false, error: '答えが空です', syntax: true };
      const user = rows.map(r => ({ cond: parseCond(String(r.cond).replace(/°/g, '')), val: parseUserValue(r.val, field) }));
      if (field.kind === 'cases') return checkCases(user, field.cases);
      if (field.kind === 'expr') return checkCases(user, [{ cond: ALL, val: field.value }]);
      return { ok: false, error: 'この答えは場合分けせずに書きます' };
    }
    const text = input.text || '';
    if (!text.trim()) return { ok: false, error: '答えが空です', syntax: true };
    switch (field.kind) {
      case 'bool': return checkBool(text, field);
      case 'expr': {
        const u = parseUserValue(text, field);
        if (!field.tol) return sameValue(u, field.value);
        const x = freeVars(u.ast).size ? NaN : u.fn({}), y = field.value.fn({});
        return Number.isFinite(x) ? { ok: Math.abs(x - y) <= field.tol * Math.abs(y) } : { ok: false, error: '数で答えてください' };
      }
      case 'cases': return checkCases([{ cond: ALL, val: parseUserValue(text, field) }], field.cases);
      case 'range': return checkRange(cleanRange(text), field.cond);
      case 'set': {
        const items = splitTop(cleanUser(text, field).replace(/^\{|\}$/g, ''), [',']).flatMap(expandPM)
          .map(t => parseUserValue(t, field));
        if (items.length !== field.items.length) return { ok: false, error: items.length < field.items.length ? 'まだ足りない値があります' : null };
        const used = new Set();
        for (const e of field.items) {
          const k = items.findIndex((u, i) => !used.has(i) && sameAny(u, e).ok);
          if (k < 0) return { ok: false };
          used.add(k);
        }
        return { ok: true };
      }
      case 'tuple': {
        const v = parseUserValue(text, field);
        const items = v.ast.t === 'tuple' ? v.ast.items.map(a => ({ ast: a, fn: compile(a) })) : [v];
        if (items.length !== field.items.length) return { ok: false, error: `${field.items.length}つの値を (a, b) の形で答えます` };
        return { ok: field.items.every((e, i) => sameValue(items[i], e).ok) };
      }
      case 'ratio': {
        const u = cleanUser(text, field).replace(/\s/g, '').split(':').map(t => compile(parse(t))({}));
        if (u.length !== field.items.length || u.some(x => !Number.isFinite(x))) return { ok: false, error: `${field.items.length}つの数を a:b の形で答えます` };
        const e = field.items;
        return { ok: u.every((x, i) => close(x * e[0], u[0] * e[i])) };
      }
    }
  } catch (e) {
    return { ok: false, error: e.message, syntax: true };
  }
  return { ok: false };
}
function cleanRange(t) {
  return plainChars(t).trim().replace(/^[A-Za-zα-ω]\s*は\s*/, '');
}

// ---------------------------------------------------------------- 表示
const isNumber = (src) => { try { return freeVars(parse(src)).size === 0; } catch { return false; } };
export function fieldHint(f) {
  switch (f.kind) {
    case 'bool': return "例：A'B+C（否定は '）";
    case 'expr': return f.tol ? '有効数字 2〜3 桁の数で' : isNumber(f.value.src) ? '丸めずに（例：2/3）' : '';   // 丸めた小数は不正解になるので、先に知らせる
    case 'set': return `${f.items.length}つの値をカンマで区切って（順不同）`;
    case 'tuple': return `(${f.items.map((_, i) => 'abcde'[i]).join(', ')}) の形で`;
    case 'ratio': return `${f.items.map((_, i) => 'abcde'[i]).join(':')} の形で`;
    case 'range': return '例：a<-3 または 3<a、-1<=x<2、なし';
    default: return '';
  }
}
export function fieldUnit(f) {
  return f.kind === 'expr' ? f.value.unit : f.kind === 'set' ? (f.items[0] && f.items[0].unit) || '' : '';
}
export function exprTeX(src) {
  try { return toTeX(parse(src)); } catch { return null; }
}
// 正解の TeX（判定後に表示）
export function fieldTeX(f) {
  const t = (s) => exprTeX(s) ?? s;
  switch (f.kind) {
    case 'bool': return boolTeX(f.b);
    case 'expr': return (f.tol ? '\\fallingdotseq ' : '') + t(f.value.src) + (f.value.unit ? `\\text{${f.value.unit}}` : '');
    case 'set': return f.items.map(i => t(i.src)).join(',\\ ');
    case 'tuple': return `\\left(${f.items.map(i => toTeX(i.ast)).join(',\\ ')}\\right)`;
    case 'ratio': return f.items.join(':');
    case 'range': return condTeX(f.src);
    case 'cases': return `\\begin{cases}${f.cases.map(c => `${t(c.valSrc)} & (${condTeX(c.condSrc)})`).join('\\\\')}\\end{cases}`;
  }
  return '';
}
export function condTeX(src) {
  if (/^(なし|すべての実数|全ての実数)$/.test(src.trim())) return `\\text{${src.trim()}}`;
  const ors = splitTop(src, OR).map(d => splitTop(d, AND).map(c => {
    const s = c.replace(/≦|≤/g, '<=').replace(/≧|≥/g, '>=').replace(/!=/g, '≠');
    return s.split(/(<=|>=|<|>|≠|=)/).map(p => ({ '<=': '\\leqq ', '>=': '\\geqq ', '<': '<', '>': '>', '≠': '\\neq ', '=': '=' }[p] ?? (exprTeX(p.trim()) ?? p))).join('');
  }).join('\\text{ かつ }'));
  return ors.join('\\text{ または }');
}

// ---------------------------------------------------------------- 書式に書き戻す（読みやすい形に整える）
const OPS_TEXT = { '<': '<', '<=': '<=', '>': '>', '>=': '>=', '=': '=', '≠': '≠' };
function chainText(ch) {
  return ch.map((a, k) => (k === 0 ? toPlain(a.l.ast) : '') + OPS_TEXT[a.op] + toPlain(a.r.ast)).join('');
}
export function condToText(c) {
  if (c.kind === 'none') return 'なし';
  if (c.kind === 'all') return 'すべての実数';
  return c.disj.map(conj => conj.map(chainText).join(' かつ ')).join(' または ');
}
function valText(v) { return toPlain(v.ast) + (v.unit || ''); }
export function fieldToText(f) {
  const lab = f.label ? `${f.label}：` : '';
  switch (f.kind) {
    case 'self': return lab + f.sub + (f.text ? `：${f.text}` : '');
    case 'expr': return lab + valText(f.value);
    case 'set': return lab + `{${f.items.map(valText).join(', ')}}`;
    case 'tuple': return lab + `(${f.items.map(i => toPlain(i.ast)).join(', ')})`;
    case 'ratio': return lab + f.items.join(':');
    case 'range': return lab + condToText(f.cond);
    case 'cases': return lab + `場合分け{ ${f.cases.map(c => `${condToText(c.cond)} → ${valText(c.val)}`).join(' | ')} }`;
  }
  return lab + f.src;
}
export function specToText(spec) {
  return spec.parts.map(p => (p.n ? `(${p.n}) ` : '') + p.fields.map(fieldToText).join(' ; ')).join('\n');
}
