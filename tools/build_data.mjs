// content/ から data/ を作る：node tools/build_data.mjs [出力先] [--check]
//   data/index.json（一覧）・data/b/*.json（本文）・data/search.json・data/techniques.json・data/collections.json
//   --check：書き出さずに、いまの data/ と同じかを確かめる
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { FIELDS } from '../content/taxonomy.mjs';
import { GROUPS, KINDS, TECHNIQUES } from '../content/techniques.mjs';
import { COLLECTIONS } from '../content/collections.mjs';
import { parseSpec, checkField, fieldTeX, exprTeX, condTeX, parseBool, boolTeX } from '../js/answer.js';
import { docFrom, libById } from '../js/lab/library.js';
import { cleanDoc } from '../js/lab/editor.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCES = ['circuit', 'electronics', 'digital', 'semi', 'em'];
export async function loadProblems() { const out = []; for (const f of SOURCES) out.push(...(await import(`../content/problems/${f}.mjs`)).default); return out; }
const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[・･\s、,，.．／/()（）「」\-−ー~〜]/g, '');
const plain = (s) => norm(String(s).replace(/<[^>]+>/g, ' ').replace(/\$[^$]*\$/g, ' '));
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
const fail = (m) => { throw new Error(m); };
// 選択肢を、正解の欄と同じ種類として TeX にする
function choiceTeX(f, src) { if (f.kind === 'bool') return boolTeX(parseBool(src)); if (f.kind === 'range') return condTeX(src); const s = src.replace(/^≒/, ''); return (f.tol && /^≒/.test(src) ? '\\fallingdotseq ' : '') + (exprTeX(s) ?? fail(`選択肢を読めません：${src}`)); }

export function buildBody(p) {
  const n = p.qs.length, many = n > 1, per = p.per || p.a.map(() => 1);
  if (p.s.length !== n || per.length !== n || per.reduce((a, b) => a + b, 0) !== p.a.length) fail(`${p.id}：小問・答え・解説の数が合いません`);
  let i = 0; const lines = per.map((k, j) => { const fs_ = p.a.slice(i, i + k); i += k; return (many ? `(${j + 1}) ` : '') + fs_.map(([l, a]) => `${l}：${a}`).join(' ; '); });
  const spec = parseSpec(lines.join('\n')), fields = spec.parts.flatMap(x => x.fields);
  if (fields.length !== p.a.length) fail(`${p.id}：答えの欄の数が合いません（${fields.length} / ${p.a.length}）`);
  const ch = fields.map((f, k) => {
    const [, ans, wrong] = p.a[k], src = f.kind === 'bool' || f.kind === 'expr' ? f.src : ans;
    if (checkField(f, { mode: 'plain', text: src }).ok !== true) fail(`${p.id}：正解が正解になりません：${ans}`);
    const c = [choiceTeX(f, f.kind === 'expr' && f.tol ? '≒' + f.src : f.kind === 'tuple' || f.kind === 'range' ? ans : f.src), ...wrong.map(w => { if (checkField(f, { mode: 'plain', text: w }).ok === true) fail(`${p.id}：誤答のはずの選択肢が正解です：${w}`); return choiceTeX(f, w); })];
    if (new Set(c).size !== c.length) fail(`${p.id}：選択肢が重なっています：${c.join(' / ')}`);
    return c;
  });
  const q = p.q + (many ? `<ol>${p.qs.map((x, j) => `<li value="${j + 1}"><span class="lb">(${j + 1})</span>${x}</li>`).join('')}</ol>` : `<br>${p.qs[0]}`);
  const a = spec.parts.map(x => (x.n ? `(${x.n}) ` : '') + x.fields.map(f => `$${fieldTeX(f)}$`).join('，')).join('　');
  const b = { q, a, s: p.s.map((x, j) => (many ? `(${j + 1}) ` : '') + x).join('<br class="p">'), k: p.k, in: lines.join('\n'), ch };
  if (p.cir) {
    const d = docFrom(p.cir), doc = cleanDoc({ ...d, c: d.c.map(({ lab, val, ...c }) => c) });
    if (doc.c.length !== d.c.length) fail(`${p.id}：回路図の部品が読めません`);
    const names = {}; for (const c of d.c) { if (c.lab) names[c.id] = { ...(names[c.id] || {}), lab: c.lab }; if (c.val != null) names[c.id] = { ...(names[c.id] || {}), val: c.val.trim() }; }
    b.cir = { k: p.kind || 'a', c: doc.c, w: doc.w, ...(Object.keys(names).length ? { n: names } : {}), ...(p.figHide ? { hide: 1 } : {}), ...(p.sim ? { set: p.sim } : {}) };
  }
  if (p.lab) { if (!p.lab.startsWith('semi:') && !libById.has(p.lab)) fail(`${p.id}：実験 ${p.lab} がありません`); b.lab = p.lab; }
  return b;
}

export async function build(out) {
  const P = await loadProblems(), byKey = Object.fromEntries(FIELDS.map(f => [f.pre, f])), seen = new Set(), T = new Map(TECHNIQUES.map(t => [t.id, t]));
  const idx = [], chunks = {}, search = [];
  for (const p of P) {
    if (seen.has(p.id)) fail(`問題ID が重なっています：${p.id}`); seen.add(p.id);
    const f = byKey[p.id.split('-')[0]] || fail(`${p.id}：分野がわかりません`), b = buildBody(p);
    for (const t of [...p.m, ...(p.b || [])]) if (!T.has(t)) fail(`${p.id}：解法カード ${t} がありません`);
    idx.push({ id: p.id, f: f.key, lv: p.lv, t: p.t, th: p.th, tg: p.tg, in: 1, v: p.v, ch: 1, ...(b.cir && b.cir.set ? { cir: 1 } : {}) });
    const m = /^(.+)-(\d+)$/.exec(p.id); (chunks[`${m[1]}-${Math.floor(+m[2] / 20)}`] ||= {})[p.id] = b;
    search.push([p.id, plain([p.th, f.name, f.subject, ...p.tg, ...[...p.m, ...(p.b || [])].map(t => T.get(t).name), p.q, ...p.qs].join(' '))]);
  }
  const files = {}, hashes = {};
  for (const [k, v] of Object.entries(chunks).sort()) { const h = sha(JSON.stringify(v)); hashes[k] = h; files[`b/${k}.json`] = JSON.stringify({ _meta: { h }, ...v }); }
  const main = new Map(TECHNIQUES.map(t => [t.id, []])), all = new Map(TECHNIQUES.map(t => [t.id, []])), pair = {};
  for (const p of P) { const ts = [...p.m, ...(p.b || [])]; for (const t of p.m) main.get(t).push(p.id); for (const t of ts) { all.get(t).push(p.id); for (const u of ts) if (u !== t) { (pair[t] ||= {})[u] = (pair[t]?.[u] || 0) + 1; } } }
  const techniques = TECHNIQUES.map(t => {
    for (const x of [...t.pre, ...t.rec, ...t.rel, ...t.alt]) if (!T.has(x)) fail(`解法カード ${t.id} の参照先 ${x} がありません`);
    if (t.lab && !t.lab.startsWith('semi:') && !libById.has(t.lab)) fail(`解法カード ${t.id} の実験 ${t.lab} がありません`);
    return { ...t, reviewed: false, ids: all.get(t.id), main: main.get(t.id), with: Object.entries(pair[t.id] || {}).sort((a, b) => b[1] - a[1]).slice(0, 4) };
  });
  const collections = COLLECTIONS.map((c, i) => ({ ...c, order: i + 1, items: c.items.map(id => (seen.has(id) ? { id } : fail(`問題セット ${c.id} の ${id} がありません`))) }));
  const core = { fields: FIELDS.map(({ key, subject, name }) => ({ key, subject, name })), problems: idx, hashes, techniques, collections, search };
  const dataVersion = sha(JSON.stringify(core));
  files['index.json'] = JSON.stringify({ format: 'faradaya.data/1', dataVersion, source: 'content/', count: idx.length, fields: core.fields, builtinUnits: {}, bodies: { layout: 'chunks', dir: 'b', size: 20, chunks: hashes }, problems: idx });
  files['search.json'] = JSON.stringify({ dataVersion, items: search });
  files['techniques.json'] = JSON.stringify({ dataVersion, groups: GROUPS, kinds: KINDS, units: [], manual: P.map(p => p.id), nomain: [], techniques });
  files['collections.json'] = JSON.stringify({ dataVersion, collections });
  return { files, dataVersion, count: idx.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), check = args.includes('--check'), out = path.resolve(args.find(a => !a.startsWith('--')) || path.join(root, 'data'));
  const r = await build();
  if (check) {
    const now = {}; const walk = (d, p = '') => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) e.isDirectory() ? walk(path.join(d, e.name), `${p}${e.name}/`) : now[p + e.name] = fs.readFileSync(path.join(d, e.name), 'utf8'); }; walk(out);
    const bad = [...new Set([...Object.keys(now), ...Object.keys(r.files)])].filter(k => now[k] !== r.files[k]);
    if (bad.length) { console.log(`data/ が content/ と合っていません（${bad.slice(0, 8).join('、')}）→ node tools/build_data.mjs`); process.exit(1); }
    console.log(`data/ は content/ と同じ（${r.count}問・版 ${r.dataVersion}）`);
  } else {
    fs.rmSync(path.join(out, 'b'), { recursive: true, force: true });
    for (const [k, v] of Object.entries(r.files)) { fs.mkdirSync(path.dirname(path.join(out, k)), { recursive: true }); fs.writeFileSync(path.join(out, k), v); }
    console.log(`${r.count}問を書き出しました（版 ${r.dataVersion}）`);
  }
}
