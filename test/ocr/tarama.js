/**
 * OCR testleri için çalışma anında "taranmış" belge üretimi (depoya dosya
 * eklemeden): verilen (anonim) PDF'in sayfaları çizilir, istenirse
 * döndürülür ya da lekelenir ve JPEG görüntü olarak yeni bir PDF'e gömülür.
 * Çıktıda metin katmanı yoktur.
 */
import path from 'path';
import { createRequire } from 'module';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const PDFJS_KOK = path.dirname(require.resolve('pdfjs-dist/package.json'));

// Belirlenimci sözde rastgele sayılar (aynı tohum → aynı lekeler)
function lcg(tohum) {
  let s = tohum >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * @param {Uint8Array|Buffer} bayt  kaynak PDF (görüntü PDF'i de olabilir)
 * @param {object} [p]
 * @param {number} [p.dpi]     çizim çözünürlüğü
 * @param {number} [p.aci]     içerik saat yönünün tersine bu kadar döndürülür (90: yatay sayfa dikey taranmış)
 * @param {number} [p.leke]    piksellerin bu oranı tek piksellik siyah leke olur (tarayıcı camındaki toz)
 * @param {number} [p.kalite]  JPEG kalitesi
 * @param {number[]} [p.sayfalar]  yalnızca bu sayfalar (1 tabanlı)
 */
export async function taramaUret(bayt, { dpi = 200, aci = 0, leke = 0, kalite = 80, sayfalar = null, tohum = 7 } = {}) {
  const yukleme = getDocument({
    data: new Uint8Array(bayt), isEvalSupported: false, disableFontFace: true,
    standardFontDataUrl: path.join(PDFJS_KOK, 'standard_fonts') + path.sep,
    wasmUrl: path.join(PDFJS_KOK, 'wasm') + path.sep,
  });
  const kaynak = await yukleme.promise;
  const cikti = await PDFDocument.create({ updateMetadata: false });
  const rastgele = lcg(tohum);
  try {
    for (let no = 1; no <= kaynak.numPages; no++) {
      if (sayfalar && !sayfalar.includes(no)) continue;
      const sayfa = await kaynak.getPage(no);
      const vp = sayfa.getViewport({ scale: dpi / 72 });
      const w = Math.ceil(vp.width), h = Math.ceil(vp.height);
      const tuval = createCanvas(w, h);
      const ctx = tuval.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      await sayfa.render({ canvas: tuval, canvasContext: ctx, viewport: vp }).promise;
      if (leke) {
        const img = ctx.getImageData(0, 0, w, h);
        const n = Math.round(w * h * leke);
        for (let i = 0; i < n; i++) {
          const p = Math.floor(rastgele() * w * h) * 4;
          img.data[p] = img.data[p + 1] = img.data[p + 2] = 0;
        }
        ctx.putImageData(img, 0, 0);
      }
      let son = tuval;
      if (aci) {
        const yan = aci % 180 !== 0;
        son = createCanvas(yan ? h : w, yan ? w : h);
        const c2 = son.getContext('2d');
        c2.fillStyle = '#ffffff';
        c2.fillRect(0, 0, son.width, son.height);
        c2.translate(son.width / 2, son.height / 2);
        c2.rotate((-aci * Math.PI) / 180);
        c2.drawImage(tuval, -w / 2, -h / 2);
      }
      const gorsel = await cikti.embedJpg(await son.encode('jpeg', kalite));
      const pw = (son.width * 72) / dpi, ph = (son.height * 72) / dpi;
      cikti.addPage([pw, ph]).drawImage(gorsel, { x: 0, y: 0, width: pw, height: ph });
      sayfa.cleanup();
    }
  } finally {
    await yukleme.destroy();
  }
  return cikti.save();
}
