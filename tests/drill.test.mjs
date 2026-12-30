// 計算トレーニング：すべてのテンプレートが、種を変えても採点できる問題を作り、数式が描けて、解法カードが存在する
import { createRequire } from 'module';
import { TEMPLATES, TOPICS, makeFromTemplate, poolFor, exprParts, bandOf, SEC_RANGE, BANDS } from '../js/drill.js';
import { checkField } from '../js/answer.js';
import { TECHNIQUES } from '../content/techniques.mjs';
const katex = createRequire(import.meta.url)('../vendor/katex.min.js'), ids = new Set(TECHNIQUES.map(t => t.id));
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; if (bad < 20) console.log('FAIL', m); } };
const tex = (s, m) => { for (const x of String(s).matchAll(/\$([^$]+)\$/g)) try { katex.renderToString(x[1], { strict: false }); } catch (e) { ok(false, `${m}：${e.message}`); } };
for (const t of TEMPLATES) {
  const r = SEC_RANGE[bandOf(t.axes).level]; ok(t.sec >= r[0] && t.sec <= r[1], `${t.id}：目安 ${t.sec}秒が ${bandOf(t.axes).name} の範囲の外`);
  for (const c of [...t.tech.req, ...t.tech.short, ...t.tech.alt]) ok(ids.has(c), `${t.id}：解法カード ${c}`);
  for (let s = 1; s <= 300; s++) { const p = makeFromTemplate(t.id, s * 7919); ok(p, `${t.id}：種 ${s * 7919} で採点できない`); if (!p) continue;
    ok(!/undefined|NaN|Infinity/.test(JSON.stringify(p)), `${t.id}：値がおかしい ${p.q}`); if (s > 60) continue;
    try { katex.renderToString(p.q, { strict: false }); katex.renderToString(p.a, { strict: false }); n += 2; } catch (e) { ok(false, `${t.id}：${e.message}`); } { const ps = exprParts(p.q); for (const x of ps) try { katex.renderToString(x, { strict: false }); } catch (e) { ok(false, `${t.id}：分けた式 ${x}：${e.message}`); } ok(ps.every(x => x.trim() && (x.match(/=/g) || []).length <= 1), `${t.id}：条件が1つずつに分かれていない ${p.q}`); }
    for (const k of ['ask', 'look', 'how', 'step']) tex(p[k], `${t.id} ${k}`);
    if (!p.bool && /^-?[\d.]+$/.test(p.ans)) ok(checkField(p.field, { mode: 'plain', text: String(+p.ans + 1) }).ok === false, `${t.id}：違う答えが正解になる`); }
}
for (const t of TOPICS) ok(poolFor(t.id).length >= 3, t.id); for (const b of BANDS.slice(1)) ok(poolFor('mix', { band: b.level }).length >= 3, b.name);
console.log(`${TEMPLATES.length}種類・${n - bad} / ${n} 件 OK`); process.exit(bad ? 1 : 0);
