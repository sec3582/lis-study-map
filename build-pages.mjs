// 產生 GitHub Pages 用的靜態網站（_site/）。
// GitHub Pages 沒有 worker，因此不包含 Notion 同步；地圖資料來自 dist/data.json。
// 請先執行 node build.mjs。
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const source = new URL('./dist/', import.meta.url);
const output = new URL('./_site/', import.meta.url);
const staticFiles = ['app.js', 'reader-resize.js', 'style.css', 'data.json'];

function replaceOnce(text, search, replacement, label) {
  const parts = text.split(search);
  if (parts.length !== 2) throw new Error(`dist/index.html: expected exactly one ${label}`);
  return parts.join(replacement);
}

try {
  let html = await readFile(new URL('index.html', source), 'utf8');
  html = replaceOnce(html, /^[ \t]*<script type="module" src="\.\/notion-sync\.js"><\/script>\r?\n/m, '',
    'notion-sync.js script tag');
  html = replaceOnce(html, '<button id="sync-open" ', '<button id="sync-open" hidden ', 'sync-open button');

  // 網站發布在 /<repo>/ 子路徑下，資源必須用相對路徑。
  const rootPaths = [...html.matchAll(/\b(?:href|src)="(\/[^"]*)"/g)].map((match) => match[1]);
  if (rootPaths.length) throw new Error(`dist/index.html uses root-relative paths: ${rootPaths.join(', ')}`);
  for (const file of ['app.js', 'reader-resize.js']) {
    const script = await readFile(new URL(file, source), 'utf8');
    const rootFetch = script.match(/fetch\(\s*["'`]\/[^"'`]*/);
    if (rootFetch) throw new Error(`dist/${file} fetches a root-relative path: ${rootFetch[0]}`);
  }

  // 檔案內容一變，網址就跟著變，瀏覽器不會繼續使用舊的樣式與程式。
  for (const file of ['style.css', 'app.js', 'reader-resize.js']) {
    const version = createHash('sha256').update(await readFile(new URL(file, source))).digest('hex').slice(0, 10);
    html = replaceOnce(html, `"./${file}"`, `"./${file}?v=${version}"`, `reference to ${file}`);
  }

  const data = JSON.parse(await readFile(new URL('data.json', source), 'utf8'));
  if (!Array.isArray(data.pages) || !data.pages.length) throw new Error('dist/data.json has no pages; run node build.mjs first');

  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await writeFile(new URL('index.html', output), html, 'utf8');
  await Promise.all(staticFiles.map((file) => copyFile(new URL(file, source), new URL(file, output))));
  console.log(`Built _site/ for GitHub Pages with ${staticFiles.length + 1} files and ${data.pages.length} notes.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
