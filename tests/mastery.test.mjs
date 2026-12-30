// 復習の時期・解法の習熟・今日の演習：実際の教材データで、学習の流れを模擬して確かめる
import fs from 'fs';
const J = (f) => JSON.parse(fs.readFileSync(new URL('../data/' + f, import.meta.url)));
globalThis.fetch = async (u) => ({ ok: true, json: async () => J(String(u).replace(/^data\//, '').replace(/\?.*/, '')) });
const C = await import('../js/catalog.js'), M = await import('../js/mastery.js'), S = await import('../js/scheduler.js');
await C.loadCatalog();
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const DAY = 86400000, NOW = Date.UTC(2027, 0, 1), T = J('techniques.json').techniques, by = new Map();
for (const t of T) for (const id of t.ids) { if (!by.has(id)) by.set(id, []); by.get(id).push({ id: t.id, main: t.main.includes(id) }); }
const ctx = (t) => M.makeCtx(t, C.entryById, by), fresh = () => ({ log: [], problems: {}, pstat: {}, cards: {} });
const put = (st, p, day, g, o = {}) => { const t = NOW + day * DAY; st.log.push({ p, g, t, sg: g >= 3 ? 'full' : g === 2 ? 'part' : 'none', ...o }); st.problems[p] = { last: t }; st.pstat[p] = S.review(st.pstat[p], g, t); };
const look = (st, t) => M.techMastery(st, t, C.entryById, NOW, ctx(t));
// ---- 復習の時期
for (const g of [1, 2, 3, 4]) { const s = S.review(null, g, 0); ok(Math.abs(S.retrievability(s, S.dueAt(s)) - S.TARGET_R) < 1e-9, `評価${g}：予定の時刻に見込みが 0.9 になる`); }
{ let s = null, t = 0, p = 0; for (let i = 0; i < 6; i++) { s = S.review(s, 3, t); ok(s.S > p, `続けて解けると間隔がのびる ${s.S}`); p = s.S; t = S.dueAt(s); } const f = S.review(s, 1, t); ok(f.S < s.S && f.lapses === 1, '解けないと間隔が縮む'); ok(S.review(s, 2, t).S < S.review(s, 3, t).S && S.review(s, 3, t).S < S.review(s, 4, t).S, '評価がよいほど間隔が長い'); }
// ---- 習得：どの解法も、収録されている問題だけで習得できる
{ const st = fresh(); for (const d of [-10, -5, -1]) for (const e of C.ENTRIES) put(st, e.id, d, 4, { r: 1 });
  for (const t of T) { const m = look(st, t); ok(m.status === 'mastered', `${t.id}（${t.ids.length}問）は、全問を完答しても ${m.status}：${Object.entries(m.checks).filter(x => !x[1]).map(x => x[0])}`); ok(M.masterChecklist(m).every(x => x.ok), `${t.id} の一覧の表示`); }
  // 1問でも足りなければ、まだ習得にしない（問題の少ない解法は全問が必要）
  for (const t of T.filter(t => t.ids.length <= 4)) { const s = { ...st, log: st.log.filter(l => l.p !== t.ids[0]) }, m = look(s, t); ok(m.status !== 'mastered', `${t.id}：1問残っていても習得になる`); }
  const one = fresh(); for (const e of C.ENTRIES) put(one, e.id, -1, 4, { r: 1 }); ok(T.every(t => look(one, t).status === 'learning'), '1回解いただけでは習得にしない'); ok(T.every(t => look(fresh(), t).status === 'none'), '解いていなければ未学習'); }
// ---- 「解けなかった」と言うのは、正解でなかったときだけ
{ const t = T.find(t => t.ids.length >= 4), [a, b] = t.ids, run = (o, g = 2) => { const st = fresh(); put(st, a, -9, 3); put(st, b, -8, 3); put(st, a, -2, g, o); put(st, b, -1, g, o); return st; };
  const low = look(run({ sg: 'full', c: 'low' }), t); ok(low.status === 'learning' && !low.lapses.length && !low.wrong.length && !low.twoMiss, `自信なしで正解：${low.status}`);
  ok(low.full.length === 0, '自信なしの正解は、自力の完答には数えない');
  for (const [o, g] of [[{ sg: 'part' }, 2], [{ sg: 'none' }, 1], [{ sg: undefined }, 2]]) { const m = look(run(o, g), t); ok(m.status === 'review' && m.lapses.length === 2 && m.twoMiss, `正解でない（${o.sg}）：${m.status}`); }
  const D0 = Date.now; Date.now = () => NOW + 30 * DAY; for (const [o, re] of [[{ sg: 'full' }, /^復習の時期$/], [{ sg: 'part' }, /完答できなかった/]]) { const p = C.pickToday(run(o), { size: 8 }).items.find(x => x.pid === a); ok(p && re.test(p.why), `復習の理由（${o.sg}）：${p && p.why}`); } Date.now = D0; }
// ---- 今日の演習を 120日：毎日8問、同じ問題を重ねて出さない、最後には全問に着手する
{ const D0 = Date.now, R0 = Math.random; let seed = 7; Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647; const st = fresh(); let few = 0, dup = 0;
  for (let d = 0; d < 120; d++) { Date.now = () => NOW + d * DAY; const c = M.techCandidates(st, T, C.entryById, Date.now(), ctx), p = C.pickToday(st, { size: 8, tech: { ...c, name: (x) => x, transferWhy: () => '' } }); if (p.steps.length < 8) few++; if (new Set(p.steps.map(x => x.pid)).size < p.steps.length) dup++; for (const x of p.steps) put(st, x.pid, d, Math.random() < 0.8 ? 3 : 1, { r: 1 }); }
  Date.now = D0; Math.random = R0; ok(!few && !dup, `8問に足りない日 ${few}・重複 ${dup}`); ok(Object.keys(st.problems).length === C.ENTRIES.length, `着手 ${Object.keys(st.problems).length} / ${C.ENTRIES.length}`); }
// ---- 並べ方：同じ分野が続くのは、避けられないときだけ（長さ1〜7・3分野のすべての並び）
const runs = (fs) => fs.reduce((k, f, i) => k + (i && f === fs[i - 1] ? 1 : 0), 0), need = (fs) => { const c = {}; for (const f of fs) c[f] = (c[f] || 0) + 1; return Math.max(0, 2 * Math.max(0, ...Object.values(c)) - 1 - fs.length); };
{ let miss = 0, lost = 0, moved = 0; for (let L = 0; L <= 7; L++) for (let k = 0; k < 3 ** L; k++) { const src = [...Array(L)].map((_, i) => ({ id: i, f: 'abc'[Math.floor(k / 3 ** i) % 3] })), o = C.interleave(src), fs = o.map(e => e.f); if (runs(fs) > need(fs)) miss++; if (new Set(o).size !== L) lost++; if (!runs(src.map(e => e.f)) && L && need(fs) === 0 && 2 * Math.max(...'abc'.split('').map(x => fs.filter(f => f === x).length)) <= L && o.some((e, i) => e !== src[i])) moved++; }
  ok(!miss, `避けられるのに同じ分野が続く並び ${miss}`); ok(!lost, `問題の過不足 ${lost}`); ok(!moved, `続いていないのに順を変えた ${moved}`); }
// ---- 今日の演習：1つの分野は、復習と合わせて半分まで・復習以外は3分の1まで。いろいろな記録で確かめる
{ const R0 = Math.random; let seed = 11; Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647; let half = 0, third = 0, row = 0, few = 0;
  for (let i = 0; i < 400; i++) { const st = fresh(), f = C.FIELDS[i % C.FIELDS.length].key, size = [4, 6, 8, 15][i % 4], F = (id) => C.entryById.get(id).f, now = Date.now();
    for (const e of [...C.ENTRIES].sort((a, b) => (b.f === f) - (a.f === f)).slice(0, i % 30)) { const t = now - (1 + Math.random() * 20) * DAY, g = 1 + Math.floor(Math.random() * 4); st.pstat[e.id] = S.review(null, g, t); st.problems[e.id] = { last: t, n: 1 }; st.log.push({ p: e.id, t, g }); }
    const p = C.pickToday(st, { size, weak: f, weakName: 'x' }), fs = p.steps.map(x => F(x.pid)), top = (l) => Math.max(0, ...C.FIELDS.map(x => l.filter(y => y === x.key).length));
    if (top(fs) > Math.max(2, Math.ceil(size / 2))) half++; if (top(p.items.filter(x => x.tag !== 'due').map(x => F(x.pid))) > Math.max(2, Math.ceil(size / 3))) third++; if (runs(fs) > need(fs)) row++; if (fs.length < size) few++; }
  Math.random = R0; ok(!half, `半分を超えた回 ${half}`); ok(!third, `3分の1を超えた回 ${third}`); ok(!row, `避けられるのに続いた回 ${row}`); ok(!few, `数が足りない回 ${few}`); }
{ const st = fresh(), id = C.ENTRIES[0].id; st.pstat[id] = S.review(null, 4, NOW); const t = C.nextReviewTime(st); st.pstat['無い問題'] = S.review(null, 1, NOW - 99 * DAY); ok(C.nextReviewTime(st) === t && t === NOW + 8 * DAY, '今は無い問題を、次の復習の時期に数えない'); }
console.log(`${n - bad} / ${n} 件 OK`); if (bad) process.exit(1);
