#!/usr/bin/env node
/**
 * Taranmış fikstürlerin OCR golden'larını üretir (test/ocr/golden/<ad>.json)
 * ve her biri için metin katmanlı ikiziyle doğruluk ölçümünü yazdırır.
 *
 *   npm run ocr:golden            hepsi
 *   npm run ocr:golden -- ipotek  yalnızca adında "ipotek" geçenler
 *
 * Golden = belgeOku() çıktısının normalleştirilmiş hâli (test/golden ile aynı
 * kurallar). OCR belirlenimcidir; golden farkı OCR'da ya da ayrıştırıcıda
 * bilinçli bir değişikliğin sonucuysa yeniden üretin ve farkı incelemeye sunun.
 */
import fs from 'fs';
import path from 'path';
import { belgeOku } from '../../src/belge/index.js';
import { ocrKapat } from '../../src/belge/ocr.js';
import { normallestir, goldenYaz, goldenOku, farklar } from '../yardimci/golden-ortak.js';
import { FIKSTUR, OCR_GOLDEN, IKIZLER, taranmisFiksturler, olc, ozet } from './olcum.js';

const suzgec = process.argv.slice(2).filter((a) => !a.startsWith('--'));
let yeni = 0, degisen = 0, ayni = 0;
for (const ad of taranmisFiksturler().filter((a) => !suzgec.length || suzgec.some((s) => a.includes(s)))) {
  const t0 = Date.now();
  const okunan = await belgeOku(fs.readFileSync(path.join(FIKSTUR, `${ad}.pdf`)));
  const sure = Date.now() - t0;
  const dosya = path.join(OCR_GOLDEN, `${ad}.json`);
  const veri = normallestir(okunan);
  if (fs.existsSync(dosya)) {
    const f = farklar(goldenOku(dosya), veri);
    if (!f.length) ayni++; else { degisen++; console.log(`  ~ ${ad}: ${f.length} alan güncellendi`); }
  } else {
    yeni++;
    console.log(`  + ${ad}`);
  }
  goldenYaz(dosya, veri);
  if (IKIZLER[ad]) {
    const ikiz = (await belgeOku(fs.readFileSync(path.join(FIKSTUR, `${IKIZLER[ad]}.pdf`)), { ocr: false })).veri;
    console.log(`    ${ozet(ad, olc(okunan.veri, ikiz), okunan.veri.ocr)} (${sure} ms)`);
  }
}
console.log(`OCR golden'ları: ${yeni} yeni, ${degisen} değişen, ${ayni} aynı (test/ocr/golden).`);
await ocrKapat();
