// 問題と解法カードの検索（js/catalog.js）。実際の data/ を使う
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
globalThis.fetch = async (u) => ({ ok: true, status: 200, json: async () => JSON.parse(rd(String(u).split('?')[0])) });
const C = await import('../js/catalog.js');
await C.loadCatalog();
let n = 0, bad = 0;
const ok = (v, msg) => { n++; if (!v) { bad++; console.log(`✗ ${msg}`); } }, find = async (q) => C.searchProblems(q), ids = async (q) => (await find(q)).map(e => e.id);

for (const e of C.ENTRIES) {
  for (const q of [e.id, e.id.toLowerCase(), e.id.replace('-', ''), e.id.replace('-', ' ')]) { ok((await ids(q))[0] === e.id, `番号「${q}」で先頭に出る`); ok(C.exactIdHit(q) === e, `番号「${q}」の一致`); }
  ok((await ids(e.th)).includes(e.id), `題名「${e.th}」で見つかる`);
}
for (const t of new Set(C.ENTRIES.flatMap(e => e.tg || []))) { const r = await ids(t); ok(C.ENTRIES.filter(e => (e.tg || []).includes(t)).every(e => r.includes(e.id)), `タグ「${t}」の問題がすべて見つかる`); }

// 言い換え：教材の言葉で探した結果をすべて含む
const src = rd('js/catalog.js'), pairs = [...src.slice(src.indexOf('const ALIAS'), src.indexOf('].map(([a, ...b])')).matchAll(/\[('[^\]]+')\]/g)].map(m => m[1].split(',').map(x => x.trim().slice(1, -1)));
ok(pairs.length > 40, `言い換えの表を読めた（${pairs.length}）`);
for (const [a, ...bs] of pairs) for (const b of bs) { const ra = await ids(a), rb = await ids(b); ok(rb.length > 0, `言い換え先「${b}」が教材にある`); ok(rb.every(x => ra.includes(x)), `「${a}」で「${b}」の問題が見つかる`); }
for (const [q, id] of [['トランス 効率', 'PW-002'], ['キルヒホッフの法則', 'DC-003'], ['キルヒホッフの第一法則', 'DC-003'], ['ファラデーの法則', 'EM-005'], ['ＢＪＴ', 'BJ-004'], ['ﾄﾗﾝｽ', 'PW-001']]) ok((await ids(q)).includes(id), `「${q}」→ ${id}`);
ok((await find('トランス')).viaAlias && !(await find('変圧器')).viaAlias, '言い換えで見つけたことが分かる');
ok(!(await find('テブナン')).viaAlias, 'そのままの言葉で見つかれば言い換えとしない');
for (const q of ['ノートン', '根軌跡', '漸化式', '／', '']) ok(!(await find(q)).length, `教材に無い「${q}」は0件のまま`);
ok((await C.searchProblems('トランス', { levels: [] })).hiddenByLevel === (await find('トランス')).length, '難易度で外れた数');

// 解法カード・入力例
const { list } = await C.loadTechniques(), cards = (q) => list.filter(t => C.textMatches(t.name + t.summary, q));
for (const t of list) { ok(cards(t.name).includes(t), `解法「${t.name}」`); ok(cards(t.name.replace(/\s+/g, '').toLowerCase()).includes(t), `解法「${t.name}」（空白なし・小文字）`); }
ok(cards('').length === list.length, '空なら全部'); ok(cards('トランス').some(t => t.name === '変圧器') && !cards('漸化式').length, '解法の言い換え');
const ex = [...rd('js/app.js').matchAll(/type="search"[^>]*placeholder="([^"]*例：[^"]*)"/g)].map(m => m[1]), words = (s) => s.replace(/^.*例：/, '').replace(/）.*$/, '').split('、');
ok(ex.length >= 3, '入力例を読めた');
for (const s of ex) for (const w of words(s)) ok(/解法/.test(s) ? cards(w).length : (await ids(w)).length, `入力例「${w}」で見つかる（${s}）`);
console.log(`${n - bad}/${n} 件`); process.exit(bad ? 1 : 0);
