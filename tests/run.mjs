// 検査をまとめて実行：node tests/run.mjs [--e2e]。1つでも失敗したら終了コード 1
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const steps = [['data/ が content/ と同じ', 'tools/build_data.mjs', '--check'], ['数式を KaTeX で描画できる', 'tools/check_katex.cjs'], ['全問の答えの照合', 'tests/problems.test.mjs'], ['グラフの式と線', 'tests/graph.test.mjs'], ['回路・論理・半導体の計算', 'tests/lab.test.mjs'], ['計算トレーニング', 'tests/drill.test.mjs'], ['計算トレーニングの検算', 'tests/drill_answers.test.mjs'], ['復習の時期と定着度', 'tests/mastery.test.mjs'], ['学習記録の保存', 'tests/store.test.mjs'], ['学習記録の保全（境界条件）', 'tests/store_edge.test.mjs'], ['描いた回路の保存とオフライン用キャッシュ', 'tests/saves.test.mjs'], ['検索', 'tests/search.test.mjs'], ['ホーム画面アプリのはね返り止め', 'tests/page_bounce.test.mjs'], ['配信用 dist/', 'tools/build_dist.mjs'],
  ...(process.argv.includes('--e2e') ? [['ブラウザでの通し操作', 'tests/e2e.mjs'], ['dist/ を CSP つきで', 'tests/e2e.mjs', '--dist']] : [])];
let bad = 0;
for (const [name, ...a] of steps) { const r = spawnSync('node', a, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 }); const ok = r.status === 0; if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '\n' + (r.stdout + r.stderr).slice(-4000)}`); }
process.exit(bad ? 1 : 0);
