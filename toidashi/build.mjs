// src/ と PDF.js を1つの index.html にまとめる:npm install && npm run build
import fs from 'node:fs'; import { gzipSync } from 'node:zlib';
const r = f => fs.readFileSync(new URL(f, import.meta.url)), z = b => gzipSync(b, { level: 9 }).toString('base64');
const strip = s => s.replace(/^import .*$/gm, '').replace(/^export /gm, '');
const P = './node_modules/pdfjs-dist/', maps = {};
for (const f of fs.readdirSync(new URL(P + 'cmaps/', import.meta.url))) if (/^(H|V|EUC-|Ext-|Add-|RKSJ-|78|83pv|90|UniJIS|Adobe-Japan1)/.test(f)) maps[f.replace('.bcmap', '')] = r(P + 'cmaps/' + f).toString('base64');
const app = ['extract', 'typos', 'output', 'app'].map(f => strip(r(`./src/${f}.js`).toString())).join('\n');
const put = { CSS: r('./src/style.css').toString(), PDF: z(r(P + 'legacy/build/pdf.min.mjs')), WORKER: z(r(P + 'legacy/build/pdf.worker.min.mjs')), CMAP: z(Buffer.from(JSON.stringify(maps))), APP: app };
let h = r('./src/index.html').toString(); for (const k in put) h = h.split(`/*${k}*/`).join(put[k]);
fs.writeFileSync(new URL('./index.html', import.meta.url), h); console.log('index.html', (h.length / 1e6).toFixed(2), 'MB');
