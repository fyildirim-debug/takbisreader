#!/usr/bin/env node
/**
 * pdf.js tarayıcı derlemesini kurulu pdfjs-dist paketinden public/vendor/pdfjs/ altına kopyalar.
 *
 *   npm run vendor:pdfjs
 *
 * Tarayıcı tarafı (kaynak paneli, alan ölçümü) pdf.js'i node_modules'tan değil bu kopyadan
 * yükler; üretim imajı node_modules'u statik olarak sunmaz. Kopya paketle bayt bayt aynı
 * kalmalıdır: test/vendor-pdfjs.test.js bunu denetler, sürüm kayarsa npm test kırılır.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAKET = path.dirname(require.resolve('pdfjs-dist/package.json'));
const HEDEF = path.join(KOK, 'public', 'vendor', 'pdfjs');

const DOSYALAR = [
  ['legacy/build/pdf.min.mjs', 'pdf.min.mjs'],
  ['legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['LICENSE', 'LICENSE'],
];

const surum = JSON.parse(fs.readFileSync(path.join(PAKET, 'package.json'), 'utf8')).version;
fs.mkdirSync(HEDEF, { recursive: true });
for (const [kaynak, ad] of DOSYALAR) {
  fs.copyFileSync(path.join(PAKET, kaynak), path.join(HEDEF, ad));
  console.log(`  ${kaynak} -> public/vendor/pdfjs/${ad}`);
}
console.log(`\npdfjs-dist ${surum} kopyalandı. public/vendor/pdfjs/SURUM.md içindeki sürüm satırını güncelleyin.`);
