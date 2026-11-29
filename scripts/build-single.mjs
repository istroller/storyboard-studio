// Bundles the website into ONE html file that runs from a double-click (file://),
// with no server: the JS and CSS are inlined. Run after `npm run build:web`.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = 'dist-web';
let html = await readFile(join(dir, 'index.html'), 'utf8');

const scriptTag = html.match(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/);
const cssTag = html.match(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/);
if (!scriptTag || !cssTag) throw new Error('Unexpected dist-web/index.html — run npm run build:web first.');

const js = (await readFile(join(dir, scriptTag[1]), 'utf8')).replace(/<\/script/gi, '<\\/script');
const css = await readFile(join(dir, cssTag[1]), 'utf8');
html = html
  .replace(cssTag[0], () => `<style>${css}</style>`)
  .replace(scriptTag[0], () => `<script type="module">${js}</script>`);

const out = join(dir, 'storyboard-studio.html');
await writeFile(out, html);
console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB — open it in any browser`);
