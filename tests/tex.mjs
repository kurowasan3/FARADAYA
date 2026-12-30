// 解説の答え（TeX）を、アプリの入力欄に打つ式に直す（テスト用。教材で使う書き方だけ）
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', varepsilon: 'ε', zeta: 'ζ', theta: 'θ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', hbar: 'ħ' };
export function texToInput(src) {
  const t = src.replace(/\\left|\\right|\\displaystyle|\\[,;! ]|\^\\circ/g, ' ').replace(/&lt;|\\lt(?![A-Za-z])/g, '<').replace(/\\leqq?\b/g, '<=').replace(/\\geqq?\b/g, '>=');
  let i = 0;
  const ws = () => { while (t[i] === ' ') i++; };
  const num = () => { const m = /^\d+(\.\d+)?/.exec(t.slice(i)); i += m[0].length; return m[0]; };
  const seq = (end) => { let s = ''; for (ws(); i < t.length && t[i] !== end; ws()) if (t[i] === '^') { i++; s += `^(${arg()})`; } else s += `${atom()} `; return s; };
  const group = (end) => { i++; const s = seq(end); i++; return s; };
  const arg = () => { ws(); return t[i] === '{' ? group('}') : t[i] === '\\' ? atom() : t[i++]; };
  const sub = () => { ws(); if (t[i] !== '_') return ''; i++; return `_${arg().replace(/[ ()]/g, '')}`; };
  const atom = () => {
    ws(); const c = t[i];
    if (c === '(') return `(${group(')')})`;
    if (c === '{') return `(${arg()})`;
    if (/\d/.test(c)) return num();
    if (c !== '\\') { i++; return /[A-Za-z]/.test(c) ? `${c}${sub()}` : c; }
    const n = /^\\([A-Za-z]+)/.exec(t.slice(i))[1]; i += n.length + 1;
    if (/^[dt]?frac$/.test(n)) { const a = arg(), b = arg(); return `((${a})/(${b}))`; }
    if (n === 'sqrt') return `sqrt(${arg()})`;
    if (['ln', 'sin', 'cos'].includes(n)) { ws(); let p = ''; if (t[i] === '^') { i++; p = arg(); } ws(); const f = `${n === 'ln' ? 'log' : n}(${atom()})`; return p ? `(${f})^(${p})` : f; }
    if (n === 'boldsymbol' || n === 'mathrm') return arg();
    if (n === 'overline') return `(${arg()})'`;
    if (n === 'oplus') return '⊕';
    if (n === 'times' || n === 'cdot') return '*';
    if (GREEK[n]) return `${GREEK[n]}${sub()}`;
    throw new Error(`読めない記号 \\${n}`);
  };
  return seq('').trim();
}
// 太字（答え）の中身
export function boldParts(x) {
  const out = [];
  for (const m of x.matchAll(/\\boldsymbol\s*/g)) { let j = m.index + m[0].length; if (x[j] !== '{') { out.push(x[j]); continue; } const s = j + 1; for (let d = 0; j < x.length; j++) { if (x[j] === '{') d++; else if (x[j] === '}' && --d === 0) break; } out.push(x.slice(s, j)); }
  return out;
}
