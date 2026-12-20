// 配信用の dist/ を作る（アプリが動くのに必要なファイルだけ）：node tools/build_dist.mjs [出力先]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.resolve(process.argv[2] || path.join(root, 'dist'));
const PAGES = ['index.html', 'privacy.html', 'terms.html', 'manifest.webmanifest', 'sw.js'], DIRS = ['css', 'js', 'vendor', 'icons', 'data'], bad = [];
// script-src の 'unsafe-eval' は js/parser.js が式を関数にするため、style-src の 'unsafe-inline' は KaTeX と図が style 属性を使うため
const url = /SUPABASE_URL = '(https:\/\/[^/']+)/.exec(fs.readFileSync(path.join(root, 'js/config.js'), 'utf8'));
const csp = ["default-src 'self'", "script-src 'self' 'unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", `connect-src 'self'${url ? ' ' + url[1] : ''}`, "manifest-src 'self'", "worker-src 'self'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"].join('; ');
if (out === root || root.startsWith(out + path.sep)) throw new Error('出力先が正しくありません');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
for (const f of PAGES) { let s = fs.readFileSync(path.join(root, f), 'utf8'); if (f.endsWith('.html')) { if (!s.includes('<meta charset="utf-8">')) bad.push(`${f} に <meta charset> が無い`); s = s.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`); } fs.writeFileSync(path.join(out, f), s); }
for (const d of DIRS) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
fs.writeFileSync(path.join(out, '_headers'), `/*\n  Content-Security-Policy: ${csp}; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n`);
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// 確かめる：sw.js の一覧と実際のファイル・版
const sw = fs.readFileSync(path.join(out, 'sw.js'), 'utf8'), list = [...sw.slice(sw.indexOf('const FILES'), sw.indexOf('];')).matchAll(/"([^"]+)"/g)].map(m => m[1]);
const walk = (d) => fs.readdirSync(path.join(out, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
for (const f of list) if (f !== './' && !fs.existsSync(path.join(out, f))) bad.push(`sw.js の FILES にある ${f} が無い`);
for (const f of walk('js')) if (!list.includes(f)) bad.push(`${f} が sw.js の FILES に無い`);
const v = /const VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(out, 'js/app.js'), 'utf8'))[1];
if (!sw.includes(`'faradaya-v${v}'`)) bad.push(`sw.js の版が ${v} と違う`);
if (!fs.readFileSync(path.join(out, 'css/style.css'), 'utf8').includes(`--faradaya-version: '${v}'`)) bad.push(`style.css の版が ${v} と違う`);
for (const f of walk('js')) { const m = /export const FILE_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(out, f), 'utf8')); if (m && m[1] !== v) bad.push(`${f} の版 ${m[1]} が ${v} と違う`); }
bad.forEach(b => console.log('✗', b)); console.log(`dist を作りました（v${v}）→ ${out}`); process.exit(bad.length ? 1 : 0);
