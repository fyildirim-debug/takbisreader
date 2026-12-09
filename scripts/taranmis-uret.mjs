#!/usr/bin/env node
/**
 * Bir PDF'in "taranmış" (yalnızca görüntü) sürümünü üretir: OCR testleri için.
 *
 *   npm run taranmis-uret -- <girdi.pdf> <çıktı.pdf> [--dpi 200] [--egim 0.25] [--kalite 72]
 *
 * Her sayfa pdf.js 6 + @napi-rs/canvas ile verilen çözünürlükte çizilir, hafif
 * eğilir (tarayıcıya yamuk konmuş kâğıt gibi; --egim 0 ile kapatılır) ve JPEG
 * olarak aynı boyutta yeni bir sayfaya gömülür. Çıktıda METİN KATMANI YOKTUR;
 * okuma motoru bu belgeyi ancak OCR ile okuyabilir.
 *
 * Girdi olarak YALNIZCA anonim kopya verin (test/fixtures içindekiler gibi):
 * görüntüye dönüşen metin, sızıntı denetiminden geçmiş olmalı.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { belgeAc } from './anonim/oku.mjs';

function argumanlar(argv) {
  const a = { konum: [], dpi: 200, egim: 0.25, kalite: 72 };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--dpi') a.dpi = Number(argv[++i]);
    else if (x === '--egim') a.egim = Number(argv[++i]);
    else if (x === '--kalite') a.kalite = Number(argv[++i]);
    else a.konum.push(x);
  }
  if (a.konum.length !== 2 || !(a.dpi > 0) || !Number.isFinite(a.egim) || !(a.kalite > 0 && a.kalite <= 100)) {
    console.error('Kullanım: npm run taranmis-uret -- <girdi.pdf> <çıktı.pdf> [--dpi 200] [--egim 0.25] [--kalite 72]');
    process.exit(2);
  }
  return a;
}

export async function taranmisUret(girdiBayt, { dpi = 200, egim = 0.25, kalite = 72 } = {}) {
  const kaynak = await belgeAc(girdiBayt);
  const cikti = await PDFDocument.create({ updateMetadata: false });
  cikti.setTitle('Taranmış test belgesi (anonim)');
  cikti.setProducer('TAKBİS Okuyucu taranmış belge üreteci');
  try {
    for (let no = 1; no <= kaynak.numPages; no++) {
      const sayfa = await kaynak.getPage(no);
      const vp = sayfa.getViewport({ scale: dpi / 72 });
      const tuval = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      const ctx = tuval.getContext('2d');
      // Tarayıcı kâğıdı: hafif kırık beyaz zemin; sayfa ortası etrafında döndürülür
      ctx.fillStyle = '#fbfaf6';
      ctx.fillRect(0, 0, tuval.width, tuval.height);
      ctx.translate(tuval.width / 2, tuval.height / 2);
      ctx.rotate((egim * Math.PI) / 180);
      ctx.translate(-tuval.width / 2, -tuval.height / 2);
      await sayfa.render({ canvas: tuval, canvasContext: ctx, viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
      const jpeg = await tuval.encode('jpeg', kalite);
      const gorsel = await cikti.embedJpg(jpeg);
      const [x0, y0, x1, y1] = sayfa.view;
      const yeni = cikti.addPage([x1 - x0, y1 - y0]);
      yeni.drawImage(gorsel, { x: 0, y: 0, width: x1 - x0, height: y1 - y0 });
      sayfa.cleanup();
    }
  } finally {
    await kaynak.kapat();
  }
  return cikti.save({ useObjectStreams: true });
}

async function main() {
  const a = argumanlar(process.argv.slice(2));
  const [girdi, hedef] = a.konum;
  const bayt = await taranmisUret(fs.readFileSync(girdi), a);
  fs.mkdirSync(path.dirname(path.resolve(hedef)), { recursive: true });
  fs.writeFileSync(hedef, bayt);
  console.log(`Taranmış kopya: ${hedef} (${(bayt.length / 1024).toFixed(0)} KB, ${a.dpi} dpi, eğim ${a.egim}°)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('Hata:', e.message); process.exit(1); });
}
