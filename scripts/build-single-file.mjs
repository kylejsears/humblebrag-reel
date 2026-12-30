// Packs everything into one HTML file that can be emailed and double-clicked.
// Needs: npm i --no-save esbuild
import fs from 'node:fs';
import { build } from 'esbuild';
const js = (await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', write: false, legalComments: 'inline' })).outputFiles[0].text;
const css = fs.readFileSync('style.css', 'utf8').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')})`)
  .replace(/url\((assets\/[^)]+\.jpg)\)/g, (_, f) => `url(data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')})`);
const html = fs.readFileSync('index.html', 'utf8')
  // Everything is inline in this version, so the privacy lock has to allow that. Outside requests stay blocked.
  .replace("script-src 'self'; style-src 'self'; font-src 'self'", "script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:")
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace('<script type="module" src="src/main.js"></script>', () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/humblebrag.html', html);
console.log('dist/humblebrag.html', (html.length / 1e6).toFixed(1) + ' MB');
