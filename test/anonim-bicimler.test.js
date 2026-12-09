/**
 * Anonimleştiricinin Web Tapu dışı biçimler için kuralları (UYAP, TOKİ, VGM):
 * iki satırlı başlığın ayrı hücreye düşen alt satırı, kamu kurumu kısaltmaları,
 * TAKBİS terimleri ve "tarih N sayılı" yazı numarası. Belge pdf-lib ile
 * çizilir; adlar ve numaralar UYDURMADIR. Yalnızca sınıflandırıcı denetlenir
 * (oku → anonimlestir), kopya yazımı ve okuma motoru bu testin konusu değil.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { TakmaAd } from '../scripts/anonim/takma-ad.mjs';
import { kurumMu, COK_SATIRLI_BASLIKLAR, baslikAnahtari } from '../scripts/anonim/sozluk.mjs';
import { YAZI_TIPI_DIZINI } from '../scripts/anonim/yaz.mjs';
import { pdfOku } from '../scripts/anonim/oku.mjs';
import { anonimlestir } from '../scripts/anonim/siniflandir.mjs';

let pdfLib = null, fontkit = null;
try {
  pdfLib = await import('pdf-lib');
  fontkit = (await import('@pdf-lib/fontkit')).default;
} catch { /* üretim imajında geliştirme bağımlılıkları yok */ }
const pdfli = pdfLib ? test : test.skip;

test('sözlük: kamu kurumu kısaltması kurumdur; kısaltma geçen şirket adı değildir', () => {
  assert.equal(kurumMu('SGK'), true);
  assert.equal(kurumMu('SGK )'), true);
  assert.equal(kurumMu('TMSF'), true);
  assert.equal(kurumMu('ÖRNEK SGK DANIŞMANLIK LİMİTED ŞİRKETİ'), false);
  assert.equal(kurumMu('Örnek Vergi Dairesi'), true);
  assert.ok(COK_SATIRLI_BASLIKLAR.has(baslikAnahtari('Ana Adı-' + 'Baba Adı')));
  assert.ok(COK_SATIRLI_BASLIKLAR.has(baslikAnahtari('TC Kimlik/Vergi' + 'No')));
  assert.ok(!COK_SATIRLI_BASLIKLAR.has(baslikAnahtari('Adı/Soyadı/Ünvan' + 'ÖRNEK KİŞİ')));
});

// VGM düzeni: Word tablosunda iki satırlı başlığın satırları ayrı hücrelere
// düşer; altında bir malik satırı. Ardından şerh tablosu: haciz açıklaması ve
// lehtar sütununda adında GAYRİMENKUL geçen bir şirket.
async function sentetikKurumBelgesi() {
  const { PDFDocument, rgb } = pdfLib;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fs.readFileSync(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Regular.ttf')), { subset: true });
  const s = pdf.addPage([841.89, 595.28]);
  const yaz = (t, x, y, size = 7) => s.drawText(t, { x, y, size, font, color: rgb(0, 0, 0) });
  const cizgi = (x0, y0, x1, y1) => s.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 0.5 });

  // Mülkiyet tablosu: başlık iki bant (500-490, 490-480), veri satırı 480-460
  const xs = [40, 200, 280, 360, 420];
  for (const y of [500, 490, 480, 460]) cizgi(xs[0], y, xs[xs.length - 1], y);
  for (const x of xs) cizgi(x, 500, x, 460);
  yaz('Adı/Soyadı/Ünvan', 45, 492);
  yaz('TC Kimlik/Vergi', 205, 492); yaz('No', 205, 482);
  yaz('Ana Adı-', 285, 492); yaz('Baba Adı', 285, 482);
  yaz('Hisse', 365, 492); yaz('Oranı', 365, 482);
  yaz('DENEME KİŞİOĞLU', 45, 466); yaz('12345678901', 205, 466); yaz('/', 285, 466); yaz('1/2', 365, 466);

  // Şerh tablosu
  const ts = [40, 90, 600, 800];
  for (const y of [400, 385, 345]) cizgi(ts[0], y, ts[ts.length - 1], y);
  for (const x of ts) cizgi(x, 400, x, 345);
  yaz('Ş/B/İ', 45, 390); yaz('Açıklama', 95, 390); yaz('Malik/Lehtar', 605, 390);
  yaz('Şerh', 45, 372);
  yaz('Kamu Haczi : Deneme Vergi Dairesi nin 01/02/2025 tarih 654321 sayılı Haciz Yazısı ile (Alacaklı : SGK )', 95, 372);
  yaz('2942 Sayılı Kanun gereği DENEME GAYRİMENKUL SATIŞ İCRA DAİRESİ nin 03/04/2025 tarih 2025/77 sayılı yazısı', 95, 362);
  yaz('DENEME GAYRİMENKUL YATIRIM', 605, 372); yaz('ANONİM ŞİRKETİ', 605, 362);
  return Buffer.from(await pdf.save());
}

pdfli('sınıflandırıcı: başlığın alt satırı, kurum kısaltması, TAKBİS terimi korunur; yazı numarası değişir', async () => {
  const okunan = await pdfOku(await sentetikKurumBelgesi());
  const ta = new TakmaAd({ tohum: 'anonim-bicimler' });
  anonimlestir(okunan, ta);
  const kosular = okunan.sayfalar.flatMap((s) => s.cizim.filter((o) => o.tur === 'metin').map((o) => o.metin));
  const metin = kosular.join('\n');

  // İki satırlı başlığın alt satırları başlıktır ("Baba" bir kişi adı sanılmaz)
  for (const t of ['Ana Adı-', 'Baba Adı', 'TC Kimlik/Vergi', 'No', 'Hisse', 'Oranı']) assert.ok(kosular.includes(t), `başlık değişti: ${t}`);
  // Veri satırı yine anonimleşir
  assert.ok(!/KİŞİOĞLU/.test(metin), 'malik adı değişmeli');
  assert.ok(!/12345678901/.test(metin), 'kimlik numarası değişmeli');

  // Kamu kurumu kısaltması ve "Gayrimenkul Satış İcra Dairesi"
  assert.match(metin, /\(Alacaklı : SGK \)/);
  assert.match(metin, / GAYRİMENKUL SATIŞ İCRA DAİRESİ nin /);
  // Şirket adındaki ayırt edici kelime yine değişir, TAKBİS terimi kalır
  const lehtar = kosular.find((k) => /GAYRİMENKUL/.test(k) && !/DAİRESİ/.test(k));
  assert.ok(lehtar && !/YATIRIM/.test(lehtar), `lehtar: ${lehtar}`);

  // "tarih N sayılı" yazı numarası takma ad alır; kanun numarası ve tarih kalır
  assert.ok(!/654321/.test(metin), 'yazı numarası değişmeli');
  assert.match(metin, /01\/02\/2025 tarih \d{6} sayılı Haciz Yazısı/);
  assert.match(metin, /2942 Sayılı Kanun/);
  assert.match(metin, /tarih 2025\/\d{2} sayılı/);
  assert.ok(!/2025\/77/.test(metin), 'dosya sıra numarası değişmeli');
});
