// 描いた回路の保存（js/lab/saves.js）と、Service Worker が消すキャッシュの範囲（sw.js）
import fs from 'fs';
import vm from 'vm';
import { createSaves, SAVES, LABKEY, SAVE_MAX, AUTO_MAX } from '../js/lab/saves.js';
import { LIB, docFrom } from '../js/lab/library.js';
import { makeBackup, readBackup, freshState } from '../js/store.js';
let n = 0, bad = 0;
const ok = (v, msg) => { n++; if (!v) { bad++; console.log(`✗ ${msg}`); } };
const mem = () => { const m = new Map(); const o = { m, fail: false, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (o.fail) throw new Error('quota'); m.set(k, String(v)); } }; return o; };
const R = (r) => ({ c: [{ id: 'R1', t: 'R', x: 2, y: 2, r: 0, p: { r: r } }], w: [] });
let t = Date.UTC(2026, 11, 29); const mk = (ls = mem()) => ({ ls, s: createSaves(ls, () => (t += 60000)) });
const rs = (s, k = 'a') => s.list(k).map(x => x.doc.c[0].p.r);

{ // 上書きの前の控え
  const { s } = mk();
  ok(s.keepMine('a', R(1)).ok && !s.list('a').length, '描きかけが無ければ何も残さない');
  s.setMine('a', R(100));
  const k = s.keepMine('a', R(200)); s.setMine('a', R(200));
  ok(k.ok && k.kept && rs(s).join() === '100' && s.has('a', k.kept), '別の回路で上書きする前に、描きかけを残す');
  ok(s.keepMine('a', R(200)).kept === null, '同じ回路を開くときは残さない');
  ok(!s.list('d').length, '種類（論理回路）には混ざらない');
  s.setMine('a', R(100)); ok(s.keepMine('a', R(5)).kept === null && s.list('a').length === 1, '保存済みと同じなら重ねて残さない');
  const ex = LIB.find(x => x.kind === 'a'); s.setMine('a', docFrom(ex.src)); ok(s.keepMine('a', R(5)).kept === null, '例のままなら残さない');
}
{ // 自動の控えの整理は自動の控えだけ
  const { s } = mk(); s.add('大事', 'a', R(1));
  for (let i = 0; i < AUTO_MAX + 3; i++) { s.setMine('a', R(1000 + i)); s.keepMine('a', R(9)); }
  ok(s.list('a').filter(x => x.auto).length === AUTO_MAX && s.has('a', '大事'), `自動の控えは${AUTO_MAX}件まで。名前を付けたものは消さない`);
  ok(rs(s)[0] === 1000 + AUTO_MAX + 2, '新しい控えが残る');
  ok(new Set(s.list('a').map(x => x.name)).size === AUTO_MAX + 1, '名前は重ならない');
}
{ // 上限
  const { s, ls } = mk(); for (let i = 0; i < SAVE_MAX; i++) ok(s.add(`c${i}`, 'a', R(i + 1)).ok, `保存 ${i}`);
  const r = s.add('もう1つ', 'a', R(777));
  ok(!r.ok && r.reason === 'full' && s.list('a').length === SAVE_MAX && s.has('a', 'c0'), '上限を超えたら断る（古い回路を黙って消さない）');
  ok(s.add('c0', 'a', R(888)).ok && s.list('a').length === SAVE_MAX, '同じ名前の置き換えは上限でもできる');
  s.setMine('a', R(999)); const k = s.keepMine('a', R(5)); ok(!k.ok && k.reason === 'full' && s.list('a').length === SAVE_MAX, '控えが入らないときは知らせる');
  s.remove('a', 'c3'); ok(s.keepMine('a', R(5)).ok, '1つ消せば残せる');
  ls.fail = true; ok(s.add('c5', 'a', R(3)).reason === 'write', '書き込めないときは write'); ls.fail = false;
}
{ // 壊れた値
  const { s, ls } = mk(); ls.m.set(SAVES, '[null,{"name":1},{"name":"x","kind":"a","doc":{"c":[{"t":"なし"}]}},{"name":"y","kind":"a","doc":{"c":[{"id":"R1","t":"R","x":1,"y":1}]}}]'); ls.m.set(LABKEY.a, '{"c":"?"}');
  ok(s.list('a').length === 1 && s.mine('a') === null, '形の合わない回路は飛ばす');
  ls.m.set(SAVES, '{壊れ'); ok(!s.list('a').length, '読めない一覧で止まらない');
}
{ // バックアップ
  const a = mk().s; ok(a.dump() === null, '回路が無ければ書き出しに入れない');
  a.add('共通', 'a', R(10)); a.add('もう片方', 'd', { c: [{ id: 'A', t: 'IN', x: 1, y: 1 }], w: [] }); a.setMine('a', R(20));
  const file = JSON.parse(JSON.stringify({ ...makeBackup(freshState(), '0.0.0'), circuits: a.dump() }));
  ok(readBackup(file).state.log.length === 0, '回路の入ったファイルも、学習記録として読める');
  const b = mk().s, r = b.merge(file.circuits);
  ok(r.added === 3 && r.left === 0 && b.mine('a').c[0].p.r === 20 && b.has('a', '共通') && b.has('d', 'もう片方'), '新しい端末に、保存した回路と描きかけが移る');
  ok(b.merge(file.circuits).added === 0, 'もう一度読み込んでも増えない');
  { const x = mk().s, set = { win: 0.02, ch: ['V:R1'] }; x.add('設定つき', 'a', { ...R(40), set }); x.setMine('a', { ...R(41), set: { ...set, junk: 1 } }); const y = mk().s; y.merge(JSON.parse(JSON.stringify(x.dump())));
    ok(y.list('a')[0].doc.set.win === 0.02 && y.list('a')[0].doc.set.ch[0] === 'V:R1' && y.mine('a').set.win === 0.02 && !('junk' in y.mine('a').set), '測定の設定もバックアップで移る'); x.setMine('a', { ...R(40), set: { win: 1 } }); ok(x.keepMine('a').kept === null, '設定だけが違う回路は、別の回路として控えを増やさない'); }
  const c = mk().s; c.add('共通', 'a', R(11)); c.setMine('a', R(30)); c.merge(file.circuits);
  ok(c.mine('a').c[0].p.r === 30 && c.list('a').find(x => x.name === '共通').doc.c[0].p.r === 11, '今ある回路・描きかけは置き換えない');
  ok(rs(c).includes(10) && rs(c).includes(20), 'ファイルの分は別の名前で足す');
  const d = mk().s; for (let i = 0; i < SAVE_MAX; i++) d.add(`c${i}`, 'a', R(100 + i)); const f = d.merge(file.circuits);
  ok(f.left === 2 && d.list('a').length === SAVE_MAX, '入りきらない数を返す');
  for (const x of [null, undefined, 5, 'a', {}, { saves: 1, mine: 2 }, { saves: [null, 3], mine: { a: 'x' } }]) { const e = mk().s.merge(x); ok(e.added === 0 && e.left === 0, `正しくない回路のデータ：${JSON.stringify(x)}`); }
}
{ // Service Worker：同じサイト（オリジン）の別のアプリのキャッシュは消さない
  const names = new Set(['faradaya-v0.0.1', 'faradaya-chunks', 'faradaya-data-1', 'butsuriba-v0.7.2', 'spinoza-chunks', 'other']), h = {};
  const caches = { keys: async () => [...names], delete: async (k) => names.delete(k) };
  vm.runInNewContext(fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), { self: { addEventListener: (k, f) => { h[k] = f; }, clients: { claim() {} } }, caches, location: { origin: 'x' }, URL });
  let p; h.activate({ waitUntil: (x) => { p = x; } }); await p;
  ok(!names.has('faradaya-v0.0.1'), 'FARADAYA の古い版のキャッシュは消す');
  ok(names.has('faradaya-chunks') && names.has('faradaya-data-1'), '問題データのキャッシュは残す');
  ok(['butsuriba-v0.7.2', 'spinoza-chunks', 'other'].every(k => names.has(k)), '別のアプリのキャッシュは消さない');
}
console.log(`${n - bad}/${n} 件`); process.exit(bad ? 1 : 0);
