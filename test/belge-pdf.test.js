// pdf.js katmanı (src/belge/pdf.js) ve giriş noktası (src/belge/index.js):
// belgeler test içinde pdf-lib ile üretilir, gerçek TAKBİS belgesi kullanılmaz.
// pdf-lib geliştirme bağımlılığıdır; kurulu değilse (üretim imajı) PDF üreten
// testler atlanır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pdfOku, cizgidenBol } from '../src/belge/pdf.js';
import { belgeOku } from '../src/belge/index.js';

let pdfLib = null;
try { pdfLib = await import('pdf-lib'); } catch { /* üretim imajında yok */ }
const pdfli = pdfLib ? test : test.skip;

const W = 841.89, H = 595.28;

// Web Tapu benzeri tek sayfa: üst bilgi + ayraç çizgisi, çizgili tablo, gri
// başlık zemini, ince dolgu ile çizilmiş alt kenar, çapraz filigran, sayfa no
async function ornekPdf() {
  const { PDFDocument, StandardFonts, rgb, degrees } = pdfLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([W, H]);
  const ust = (y) => H - y; // sol üst orijinden pdf-lib'in sol alt orijinine
  p.drawText('Tarih: 1-2-2024-10:00', { x: 680, y: ust(35), size: 10, font });
  p.drawLine({ start: { x: 40, y: ust(80) }, end: { x: 804, y: ust(80) }, thickness: 1, color: rgb(0.5, 0.5, 0.5) });
  // başlık satırı zemini
  p.drawRectangle({ x: 40, y: ust(140), width: 400, height: 20, color: rgb(0.87, 0.87, 0.87) });
  // tablo çizgileri: her hücre kenarı ayrı parça (Web Tapu gibi)
  for (const y of [120, 140, 170]) {
    for (const [a, b] of [[40, 100], [100, 300], [300, 440]]) {
      p.drawLine({ start: { x: a, y: ust(y) }, end: { x: b, y: ust(y) }, thickness: 0.5, color: rgb(0, 0, 0) });
    }
  }
  for (const x of [40, 100, 300, 440]) {
    for (const [a, b] of [[120, 140], [140, 170]]) {
      p.drawLine({ start: { x, y: ust(a) }, end: { x, y: ust(b) }, thickness: 0.5, color: rgb(0, 0, 0) });
    }
  }
  // alt kenar ince dolgu dikdörtgeniyle
  p.drawRectangle({ x: 40, y: ust(200.4), width: 400, height: 0.8, color: rgb(0, 0, 0) });
  p.drawText('Tur', { x: 45, y: ust(134), size: 10, font });
  p.drawText('Aciklama', { x: 105, y: ust(134), size: 10, font });
  p.drawText('Beyan', { x: 45, y: ust(160), size: 10, font });
  p.drawText('Yonetim Plani', { x: 105, y: ust(160), size: 10, font });
  p.drawText('BILGI AMACLIDIR', { x: 120, y: 20, size: 100, font, rotate: degrees(35), color: rgb(0.9, 0.9, 0.9) });
  p.drawText('1 / 1', { x: 780, y: 28, size: 12, font });
  return { doc, bytes: await doc.save() };
}

pdfli('konumlu öğeler sol üst orijinli; filigran, sayfa no ve üst bilgi bandı ayrılır', async () => {
  const { bytes } = await ornekPdf();
  const b = await pdfOku(bytes);
  assert.equal(b.sayfaSayisi, 1);
  const s = b.sayfalar[0];
  assert.deepEqual([s.genislik, s.yukseklik], [W, H].map((n) => Math.round(n * 100) / 100));
  const beyan = s.ogeler.find((o) => o.str === 'Beyan');
  assert.ok(beyan);
  assert.ok(Math.abs(beyan.x - 45) < 0.01);
  assert.ok(Math.abs(beyan.taban - 160) < 0.01, `taban ${beyan.taban}`);
  assert.ok(beyan.y < 160 && beyan.y + beyan.h > 160);
  assert.equal(beyan.aci, 0);
  assert.ok(s.ustBilgi.some((o) => o.str.startsWith('Tarih:')), 'üst bilgi bandı');
  assert.ok(!s.ogeler.some((o) => o.str.startsWith('Tarih:')));
  const nedenler = s.gurultu.map((g) => `${g.neden}:${g.str}`);
  assert.ok(nedenler.includes('filigran:BILGI AMACLIDIR'), nedenler.join());
  assert.ok(nedenler.includes('altlik:1 / 1'), nedenler.join());
});

pdfli('çizgiler birleşir, ince dolgu çizgi sayılır, gri zemin dolgu olarak gelir', async () => {
  const { bytes } = await ornekPdf();
  const s = (await pdfOku(bytes)).sayfalar[0];
  const y = (yy) => s.cizgiler.yatay.filter((h) => Math.abs(h.y - yy) < 0.6);
  // Hücre hücre çizilen kenarlar tek hatta birleşir
  for (const yy of [120, 140, 170]) {
    assert.equal(y(yy).length, 1, `y=${yy}`);
    assert.deepEqual([y(yy)[0].x0, y(yy)[0].x1], [40, 440]);
  }
  assert.equal(y(200).length, 1, 'ince dolgu → yatay çizgi');
  const x40 = s.cizgiler.dikey.filter((d) => Math.abs(d.x - 40) < 0.6);
  assert.equal(x40.length, 1);
  assert.deepEqual([x40[0].y0, x40[0].y1], [120, 170]);
  assert.ok(s.dolgular.some((d) => Math.abs(d.y - 120) < 0.6 && Math.abs(d.w - 400) < 0.6), 'gri başlık zemini');
});

pdfli('sayfanın en üstüne düşen bölüm başlığı ve alt çizgisi sayfa başlığı sanılmaz', async () => {
  const { PDFDocument, StandardFonts, rgb } = pdfLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([W, H]);
  const ust = (y) => H - y;
  p.drawText('MULKIYET BILGILERI', { x: 40, y: ust(50), size: 15, font });
  p.drawLine({ start: { x: 40, y: ust(60) }, end: { x: 804, y: ust(60) }, thickness: 1, color: rgb(0.5, 0.5, 0.5) });
  for (let i = 0; i < 6; i++) p.drawText(`Hucre metni ${i}`, { x: 45, y: ust(90 + i * 14), size: 12, font });
  const s = (await pdfOku(await doc.save())).sayfalar[0];
  assert.deepEqual(s.ustBilgi, []);
  assert.ok(s.ogeler.some((o) => o.str === 'MULKIYET BILGILERI'));
});

pdfli('döndürülmüş sayfada (/Rotate 90, içerik ters çizilmiş) koordinatlar görünüme göredir', async () => {
  const { PDFDocument, degrees } = pdfLib;
  const { bytes } = await ornekPdf();
  const kaynak = await PDFDocument.load(bytes);
  const yeni = await PDFDocument.create();
  const [gomulu] = await yeni.embedPages(kaynak.getPages());
  const p = yeni.addPage([H, W]);
  p.drawPage(gomulu, { x: H, y: 0, rotate: degrees(90) });
  p.setRotation(degrees(90));
  const a = (await pdfOku(bytes)).sayfalar[0];
  const b = (await pdfOku(await yeni.save())).sayfalar[0];
  assert.ok(Math.abs(b.genislik - W) < 0.01 && Math.abs(b.yukseklik - H) < 0.01);
  for (const o of a.ogeler) {
    const k = b.ogeler.find((x) => x.str === o.str);
    assert.ok(k, o.str);
    assert.ok(Math.abs(k.x - o.x) < 0.05 && Math.abs(k.taban - o.taban) < 0.05, `${o.str}: ${k.x},${k.taban} ≠ ${o.x},${o.taban}`);
    assert.equal(k.aci, 0);
  }
  assert.equal(b.cizgiler.yatay.length, a.cizgiler.yatay.length);
  assert.equal(b.cizgiler.dikey.length, a.cizgiler.dikey.length);
});

test('hücre sınırını aşan birleşik öğe çizginin hizasındaki boşluktan bölünür', () => {
  // pdf.js bankada Tarih ve Yevmiye hücrelerini "2024-05-06 1111" diye tek öğe verir
  const o = { str: '2024-05-06 1111', x: 428, y: 100, w: 79, h: 11.7, boyut: 10, aci: 0, taban: 109.3 };
  const out = cizgidenBol([o], [{ x: 481.9, y0: 90, y1: 120 }]);
  assert.deepEqual(out.map((p) => p.str), ['2024-05-06', '1111']);
  assert.ok(out[0].x + out[0].w <= 481.9 + 1 && out[1].x >= 481.9 - 1);
  // boşluk çizgiye yakın değilse (taşan uzun kelime) bölünmez
  const uzun = { ...o, str: 'ÇOKUZUNKELİME devam', w: 120 };
  assert.equal(cizgidenBol([uzun], [{ x: 450, y0: 90, y1: 120 }]).length, 1);
  // çizgi öğenin yüksekliğini kesmiyorsa dokunulmaz
  assert.equal(cizgidenBol([o], [{ x: 481.9, y0: 0, y1: 50 }]).length, 1);
});

test('PDF olmayan dosya anlaşılır Türkçe hata verir', async () => {
  await assert.rejects(() => belgeOku(Buffer.from('bu bir PDF değil')), /geçerli bir PDF değil/);
});

pdfli('metin katmanı olmayan belge: uyarı, biçim bilinmiyor, denetim boş', async () => {
  const { PDFDocument, rgb } = pdfLib;
  const doc = await PDFDocument.create();
  const p = doc.addPage([W, H]);
  p.drawRectangle({ x: 50, y: 50, width: 200, height: 100, color: rgb(0.2, 0.2, 0.2) }); // "taranmış" görüntü yerine
  const r = await belgeOku(Buffer.from(await doc.save()));
  assert.equal(r.sayfaSayisi, 1);
  assert.match(r.uyari, /karakter metin okunabildi \(1 sayfa\)/);
  assert.equal(r.veri.bicim.id, 'bilinmiyor');
  assert.equal(r.veri.denetim.durum, 'bos');
  assert.equal(r.veri.denetim.uyarilar[0].kod, 'metin-yok');
  assert.deepEqual(r.veri.mulkiyet, []);
});

pdfli('tanınmayan metinli belge: biçim bilinmiyor uyarısı, alanlar boş', async () => {
  const { PDFDocument, StandardFonts } = pdfLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([W, H]);
  for (let i = 0; i < 10; i++) p.drawText(`Siradan bir yazi satiri numara ${i} ve biraz daha metin`, { x: 40, y: 500 - i * 20, size: 12, font });
  const r = await belgeOku(Buffer.from(await doc.save()));
  assert.equal(r.uyari, undefined);
  assert.equal(r.veri.bicim.id, 'bilinmiyor');
  assert.equal(r.veri.denetim.uyarilar[0].kod, 'bicim-bilinmiyor');
  assert.deepEqual(r.veri.tapuKayit, {});
});
