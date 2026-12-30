// 描いた回路の保存（この端末の中だけ。同期しない）。画面には触らない（Node で試せるよう、保存先 storage を受け取る）
//   方針：描いた回路を黙って消さない。上書きの前に控えを残し、入りきらないときは断る
import { cleanDoc, cleanSet } from './editor.js';
import { LIB, docFrom } from './library.js';

export const LABKEY = { a: 'faradaya.lab.analog.v1', d: 'faradaya.lab.digital.v1' };   // 描きかけの回路（種類ごとに1つ）
export const SAVES = 'faradaya.lab.saves.v1';   // 名前を付けて保存した回路 [{ name, kind, doc, t, auto? }]
export const SAVE_MAX = 50, AUTO_MAX = 5;       // 全体の上限／自動で残す描きかけ（種類ごとに新しい順）

const sig = (doc) => { const d = cleanDoc(doc); return JSON.stringify([d.c, d.w]); };
const withSet = (c, doc) => { const s = cleanSet(doc.set); return Object.keys(s).length ? { ...c, set: s } : c; };   // 測定の設定もいっしょに
const filled = (doc) => cleanDoc(doc).c.length > 0;
let examples = null;
const isExample = (s) => (examples ||= new Set(LIB.map(x => sig(docFrom(x.src))))).has(s);
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return `描きかけ ${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

export function createSaves(storage, now = () => Date.now()) {
  const read = (k, d) => { try { return JSON.parse(storage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const usable = (x) => !!x && typeof x === 'object' && typeof x.name === 'string' && (x.kind === 'a' || x.kind === 'd') && filled(x.doc);
  const all = () => { const a = read(SAVES, []); return Array.isArray(a) ? a.filter(usable) : []; };
  const list = (kind) => all().filter(x => x.kind === kind);
  const mine = (kind) => { const d = read(LABKEY[kind], null); return d && filled(d) ? d : null; };
  const setMine = (kind, doc) => write(LABKEY[kind], doc);
  const has = (kind, name) => list(kind).some(x => x.name === name);
  const unique = (a, kind, name) => { const used = new Set(a.filter(x => x.kind === kind).map(x => x.name)); let n = name; for (let i = 2; used.has(n); i++) n = `${name}（${i}）`; return n; };

  // 名前を付けて保存。同じ名前は置き換える（確かめるのは画面側）。戻り値 { ok, reason?: 'full' | 'write' }
  function add(name, kind, doc) {
    const a = all().filter(x => !(x.name === name && x.kind === kind));
    if (a.length >= SAVE_MAX) return { ok: false, reason: 'full' };
    return write(SAVES, [{ name, kind, doc, t: now() }, ...a]) ? { ok: true } : { ok: false, reason: 'write' };
  }
  const remove = (kind, name) => write(SAVES, all().filter(x => !(x.name === name && x.kind === kind)));

  // 描きかけを別の回路 next で上書きする前に、控えを残す。戻り値 { ok, kept: 残した名前 | null }
  //   空・next と同じ・例のまま・保存済みと同じ なら残さない（もう一度開けるため）
  function keepMine(kind, next = null) {
    const d = mine(kind); if (!d) return { ok: true, kept: null };
    const s = sig(d);
    if ((next && sig(next) === s) || isExample(s) || list(kind).some(x => sig(x.doc) === s)) return { ok: true, kept: null };
    let a = all(); const autos = a.filter(x => x.auto && x.kind === kind).sort((x, y) => y.t - x.t);
    const old = new Set(autos.slice(AUTO_MAX - 1)); a = a.filter(x => !old.has(x));
    if (a.length >= SAVE_MAX) return { ok: false, reason: 'full', kept: null };
    const t = now(), name = unique(a, kind, stamp(t));
    return write(SAVES, [{ name, kind, doc: d, t, auto: 1 }, ...a]) ? { ok: true, kept: name } : { ok: false, reason: 'write', kept: null };
  }

  // バックアップのファイルに入れる分（無ければ null）
  function dump() {
    const m = {}; for (const k of ['a', 'd']) { const d = mine(k); if (d) m[k] = d; }
    const saves = all();
    return saves.length || Object.keys(m).length ? { saves, mine: m } : null;
  }
  // ファイルの回路を足す。今ある回路は消さない・置き換えない（足した分は、自動の整理で消えないよう auto を付けない）。戻り値 { added, left（入りきらない・保存できない数） }
  function merge(d) {
    if (!d || typeof d !== 'object') return { added: 0, left: 0 };
    const a = all(), seen = new Set(a.map(x => x.kind + sig(x.doc))); let added = 0, left = 0;
    const put = (name, kind, doc, t) => {
      const c = cleanDoc(doc), key = kind + sig(c); if (seen.has(key)) return;
      if (a.length >= SAVE_MAX) { left++; return; }
      seen.add(key); a.push({ name: unique(a, kind, String(name).slice(0, 40)), kind, doc: withSet(c, doc), t: Number.isFinite(t) ? t : now() }); added++;
    };
    for (const x of Array.isArray(d.saves) ? d.saves.slice(0, 1000) : []) if (usable(x)) put(x.name, x.kind, x.doc, x.t);
    const direct = [];
    for (const kind of ['a', 'd']) {
      const m = d.mine && d.mine[kind]; if (!m || !filled(m)) continue;
      const cur = mine(kind);
      if (!cur) direct.push([kind, withSet(cleanDoc(m), m)]); else if (sig(cur) !== sig(m) && !isExample(sig(m))) put('ファイルの描きかけ', kind, m);
    }
    if (added && !write(SAVES, a)) { left += added; added = 0; }
    for (const [kind, doc] of direct) if (setMine(kind, doc)) added++; else left++;
    return { added, left };
  }
  return { list, mine, setMine, has, add, remove, keepMine, dump, merge };
}
