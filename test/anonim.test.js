/**
 * Anonimleştirici: takma ad kuralları ve uçtan uca bir sentetik belge.
 * Sentetik belge bu testte pdf-lib ile çizilir; içindeki adlar UYDURMADIR.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { TakmaAd, kalibaUydur, belirtecler } from '../scripts/anonim/takma-ad.mjs';
import { baslikSinifi, etiketSinifi } from '../scripts/anonim/sozluk.mjs';
import { YAZI_TIPI_DIZINI } from '../scripts/anonim/yaz.mjs';
import { anonimKopyaUret } from '../scripts/anonimlestir.mjs';

const require = createRequire(import.meta.url);

test('takma ad: aynı uzunluk, aynı kalıp, belge içinde tutarlı ve birebir', () => {
  const ta = new TakmaAd({ tohum: 'birim-testi' });
  ta.ozgunleriTanit('AHMET ÖRNEKOĞLU Ahmet MEHMET');
  const a1 = ta.kelimeEsle('AHMET');
  const a2 = ta.kelimeEsle('Ahmet');
  const m = ta.kelimeEsle('MEHMET');
  assert.equal([...a1].length, 5);
  assert.equal(a1, a1.toLocaleUpperCase('tr-TR'));
  assert.equal(a2, kalibaUydur('Ahmet', a1)); // aynı ad, Başlık Biçiminde
  assert.notEqual(a1, 'AHMET');
  assert.notEqual(a1, m.slice(0, 5));
  assert.equal(ta.kelimeEsle('AHMET'), a1, 'aynı değer her yerde aynı takma ad');
  // Sahte değer belgedeki özgün belirteçlerle çakışmaz
  assert.ok(!['AHMET', 'ÖRNEKOĞLU', 'MEHMET'].includes(ta.kelimeEsle('ÖRNEKOĞLU')));
});

test('takma ad: numara, bileşik değer ve doğrulama kodu biçimi korunur', () => {
  const ta = new TakmaAd({ tohum: 'birim-testi-2' });
  const n = ta.sayiEsle('1234567');
  assert.match(n, /^[1-9]\d{6}$/);
  assert.notEqual(n, '1234567');
  assert.equal(ta.sayiEsle('1234567'), n);
  assert.equal(ta.sayiEsle('0'), '0', 'sıfır (ada yok) değişmez');
  assert.match(ta.sayiEsle('7'), /^[1-9]$/, 'tek haneli cilt/parsel sıfıra dönmez');
  const ap = ta.birlesikSayiEsle('101/7');
  assert.match(ap, /^\d{3}\/\d$/);
  const kod = ta.kodEsle('Ab12_Cd34');
  assert.match(kod, /^[A-Z][a-z]\d\d_[A-Z][a-z]\d\d$/);
  assert.deepEqual(belirtecler('(SN:123) A.ÖRNEK 06-05-2019 16:11').map((b) => b.t), ['SN', '123', 'A.ÖRNEK', '06-05-2019', '16:11']);
});

test('sözlük: başlık ve etiket sınıfları', () => {
  assert.equal(baslikSinifi('Malik/Lehtar'), 'KISI');
  assert.equal(baslikSinifi('Malik Borç'), 'KORU');
  assert.equal(baslikSinifi('Tesis Kurum Tarih- Yevmiye'), 'TESCIL');
  assert.equal(baslikSinifi('Ş/B/İAçıklama'), 'ACIKLAMA'); // dikey çizgisi eksik birleşik başlık
  assert.equal(baslikSinifi('Yevmiye'), 'YEVMIYE');
  assert.equal(baslikSinifi('Beyan'), null);
  assert.equal(etiketSinifi('Ada/Parsel:'), 'ADAPARSEL');
  assert.equal(etiketSinifi('Mahalle / Köy Adı'), 'YER');
  assert.equal(etiketSinifi('Zemin Tipi:'), null);
});

// --- Uçtan uca: sentetik Web Tapu benzeri belge -----------------------------
async function sentetikBelge() {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fs.readFileSync(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Regular.ttf')), { subset: true });
  const s = pdf.addPage([841.89, 595.28]);
  const yaz = (t, x, y, size = 10) => s.drawText(t, { x, y, size, font, color: rgb(0, 0, 0) });
  const cizgi = (x0, y0, x1, y1) => s.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 1 });
  const tablo = (xs, ys) => {
    for (const y of ys) cizgi(xs[0], y, xs[xs.length - 1], y);
    for (const x of xs) cizgi(x, ys[0], x, ys[ys.length - 1]);
  };
  yaz('Kaydı Oluşturan: VELİ TESTOĞLU ( Örnek Belediyesi )', 40, 560, 12);
  yaz('TAPU KAYIT BİLGİSİ', 40, 530, 12);
  // Etiket | değer tablosu
  tablo([45, 185, 420], [520, 500, 480, 460, 440]);
  [['Taşınmaz Kimlik No:', '123456789'], ['Mahalle/Köy Adı:', 'DENEMEKÖY Mah.'], ['Kurum Adı:', 'Örnekköy'], ['Ada/Parsel:', '101/7']]
    .forEach(([e, d], i) => { yaz(e, 50, 506 - i * 20); yaz(d, 190, 506 - i * 20); });
  yaz('TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 40, 410, 12);
  // Başlıklı şerh tablosu
  const xs = [45, 110, 420, 600, 780];
  tablo(xs, [395, 375, 315]);
  ['Ş/B/İ', 'Açıklama', 'Malik/Lehtar', 'Tesis Kurum Tarih-'].forEach((t, i) => yaz(t, xs[i] + 5, 381));
  yaz('Beyan', 50, 355);
  yaz('Satış vaadi vardır. (Alacaklı : Ahmet Denemeoğlu )', 115, 355);
  yaz('(SN:1234567) KEMAL DENEMECİ : ALİ', 425, 355);
  yaz('Oğlu KN:12345678901', 425, 341);
  yaz('Örnekköy -', 605, 355);
  yaz('01-02-2020 10:00 -', 605, 341);
  yaz('45678', 605, 327);
  yaz('veya Web Tapu anasayfasından (https://webtapu.tkgm.gov.tr adresinden) Ab12Cd34Ef kodunu Online İşlemler', 40, 280);
  return Buffer.from(await pdf.save());
}

test('uçtan uca: sentetik belgede hassas değerler değişir, gerisi korunur', async () => {
  const s = await anonimKopyaUret(await sentetikBelge(), { tohum: 'uctan-uca' });
  assert.ok(s.sizinti.gecti, `sızıntı: ${s.sizinti.sorunlar.join('; ')}`);
  assert.ok(s.sadakat.gecti, `sadakat: ${s.sadakat.sorunlar.join('; ')}`);
  assert.ok(s.gorunum.oran >= 0.97, `görünüm %${(s.gorunum.oran * 100).toFixed(1)}`);

  const metin = (await require('pdf-parse')(new Uint8Array(s.bayt))).text;
  for (const gizli of ['VELİ', 'TESTOĞLU', '123456789', 'DENEMEKÖY', '101/7', 'Ahmet', 'Denemeoğlu',
    '1234567', 'KEMAL', 'DENEMECİ', '12345678901', '45678', 'Ab12Cd34Ef']) {
    assert.ok(!metin.includes(gizli), `kopyada kaldı: ${gizli}`);
  }
  for (const kalan of ['Örnekköy', 'Belediyesi', 'Satış vaadi vardır.', '01-02-2020 10:00', 'Beyan', 'Mah.', 'Oğlu', 'Alacaklı']) {
    assert.ok(metin.includes(kalan), `korunması gereken metin yok: ${kalan}`);
  }
});
