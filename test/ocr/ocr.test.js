/**
 * OCR uçtan uca testleri (yavaş: sayfa başına ~2 sn; `npm run test:ocr`,
 * `npm test`e girmez).
 *
 * test/fixtures/taranmis-*.pdf yalnızca görüntüden oluşan (metin katmanı
 * olmayan) anonim belgelerdir (scripts/taranmis-uret.mjs). Her biri:
 *   - OCR ile okunur ve aynı belgenin metin katmanlı ikiziyle alan alan
 *     karşılaştırılır (test/ocr/olcum.js): tapu kaydı alanlarında ≥ %90 tam
 *     eşleşme, bölüm kayıt sayıları eşit, tarih/yevmiye ≥ %95;
 *   - OCR golden'ıyla birebir karşılaştırılır (test/ocr/golden/<ad>.json).
 *     OCR belirlenimcidir (aynı sürüm, aynı girdi → aynı çıktı); golden farkı
 *     bilinçli bir iyileştirmeyse `npm run ocr:golden` ile yeniden üretin.
 *     Farklı bir işlemcide (WASM SIMD yolu) birkaç harf oynayabilir: o zaman
 *     doğruluk testleri belirleyicidir.
 * Ayrıca seçenekler (ocr:false, OCR_KAPALI, hız sınırı, süre, kuyruk),
 * karışık belge (metinli + taranmış sayfa), sayfa sınırı, taranmış sayfa
 * adayı seçimi (görsel çözülmeden), yan/ters ve lekeli tarama sınanır
 * (bu son ikisi çalışma anında üretilir: test/ocr/tarama.js).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { belgeOku } from '../../src/belge/index.js';
import { ocrOku, ocrKapat, taramaAdaylari, OCR_AYAR } from '../../src/belge/ocr.js';
import { okumaDurumu } from '../../src/belge/okuma-durumu.js';
import { normallestir, farklar, farkSatiri } from '../yardimci/golden-ortak.js';
import { FIKSTUR, OCR_GOLDEN, IKIZLER, taranmisFiksturler, olc, ozet } from './olcum.js';
import { taramaUret } from './tarama.js';

after(() => ocrKapat());

const oku = (ad, secenek) => belgeOku(fs.readFileSync(path.join(FIKSTUR, `${ad}.pdf`)), secenek);
// Her taranmış fikstür bir kez OCR'lanır, testler sonucu paylaşır
const onbellek = new Map();
const ocrSonucu = (ad) => {
  if (!onbellek.has(ad)) onbellek.set(ad, oku(ad));
  return onbellek.get(ad);
};

const taranmis = taranmisFiksturler();

test('taranmış test belgeleri ve ikizleri mevcut', () => {
  assert.ok(taranmis.length >= 3, 'test/fixtures altında en az üç taranmis-*.pdf bekleniyor');
  for (const ad of taranmis) {
    assert.ok(IKIZLER[ad], `${ad}: metin katmanlı ikizi test/ocr/olcum.js IKIZLER'de tanımlı değil`);
    assert.ok(fs.existsSync(path.join(FIKSTUR, `${IKIZLER[ad]}.pdf`)), `${ad}: ikizi yok`);
  }
});

const toplam = { tk: 0, tkTam: 0, ty: 0, tyTam: 0 };
for (const ad of taranmis) {
  test(`${ad}: OCR ile okunur, ikiziyle alan alan örtüşür`, async (t) => {
    const okunan = await ocrSonucu(ad);
    const v = okunan.veri;
    assert.ok(v.ocr, 'veri.ocr bekleniyor');
    assert.equal(v.ocr.motor, 'tesseract');
    assert.equal(v.ocr.dil, 'tur');
    assert.deepEqual(v.ocr.sayfalar, v.sayfalar.map((s) => s.no), 'bütün sayfalar OCR ile okunmalı');
    assert.ok(v.ocr.ortalamaGuven >= 80, `ortalama güven düşük: ${v.ocr.ortalamaGuven}`);
    assert.equal(v.bicim.id, 'webtapu');
    assert.match(okunan.uyari, /OCR/);
    assert.ok(!/metin katmanı yok/i.test(okunan.uyari), 'OCR başarılıysa "metin yok" uyarısı olmamalı');
    assert.equal(okumaDurumu(okunan).ocr, true);

    const ikiz = (await oku(IKIZLER[ad], { ocr: false })).veri;
    const o = olc(v, ikiz);
    t.diagnostic(ozet(ad, o, v.ocr));
    for (const f of [...o.tapuKayit.farkli, ...o.tarihYevmiye.farkli]) t.diagnostic(`  fark ${f.alan}: ${JSON.stringify(f.ocr)} ≠ ${JSON.stringify(f.metin)}`);
    toplam.tk += o.tapuKayit.toplam; toplam.tkTam += o.tapuKayit.tam;
    toplam.ty += o.tarihYevmiye.toplam; toplam.tyTam += o.tarihYevmiye.tam;
    assert.ok(o.sayilarEsit, `bölüm kayıt sayıları farklı: ${JSON.stringify(o.sayilar)}`);
    assert.ok(o.tapuKayit.tam >= o.tapuKayit.toplam - 1, `tapu kaydında birden çok alan farklı: ${JSON.stringify(o.tapuKayit.farkli)}`);
    assert.equal(ikiz.ustBilgi.belgeTarihi, v.ustBilgi.belgeTarihi);
    assert.equal(v.denetim.durum, 'tam', JSON.stringify(v.denetim.uyarilar));
  });

  test(`${ad}: OCR golden'ı ile aynı`, async () => {
    const dosya = path.join(OCR_GOLDEN, `${ad}.json`);
    assert.ok(fs.existsSync(dosya), `${ad}: OCR golden'ı yok; \`npm run ocr:golden\` ile üretin`);
    const fark = farklar(JSON.parse(fs.readFileSync(dosya, 'utf8')), normallestir(await ocrSonucu(ad)));
    if (fark.length) {
      const satirlar = fark.slice(0, 12).map((f) => farkSatiri(ad, f));
      assert.fail(`${fark.length} alan OCR golden'ından farklı:\n  ${satirlar.join('\n  ')}\n`
        + 'Bilinçli bir değişiklikse `npm run ocr:golden` ile golden\'ları yeniden üretin.');
    }
  });
}

test('toplam doğruluk: tapu kaydı ≥ %90 tam eşleşme, tarih/yevmiye ≥ %95', (t) => {
  assert.ok(toplam.tk > 0, 'önce fikstür testleri koşmalı');
  t.diagnostic(`tapu kaydı ${toplam.tkTam}/${toplam.tk}, tarih/yevmiye ${toplam.tyTam}/${toplam.ty}`);
  assert.ok(toplam.tkTam / toplam.tk >= 0.9);
  assert.ok(toplam.tyTam / toplam.ty >= 0.95);
});

test('ocr:false ve OCR_KAPALI: taranmış belge eskisi gibi "metin yok" döner', async () => {
  const ad = taranmis[0];
  for (const secenek of [{ ocr: false }, null]) {
    if (!secenek) process.env.OCR_KAPALI = '1';
    try {
      const r = await oku(ad, secenek || {});
      assert.equal(r.veri.ocr, undefined);
      assert.match(r.uyari, /yalnızca 0 karakter/);
      assert.equal(r.veri.denetim.durum, 'bos');
    } finally {
      delete process.env.OCR_KAPALI;
    }
  }
});

test('hız sınırı: ocrIzni izin vermezse OCR yapılmaz, nedeni uyarıda', async () => {
  const r = await oku(taranmis[0], { ocrIzni: () => 'OCR sınırına ulaşıldı (deneme).' });
  assert.equal(r.veri.ocr, undefined);
  assert.match(r.uyari, /Taranmış sayfalar okunamadı: OCR sınırına ulaşıldı \(deneme\)\./);
  let cagri = 0;
  const metinli = await oku('webtapu-sade-satis', { ocrIzni: () => { cagri++; return false; } });
  assert.equal(cagri, 0, 'metin katmanlı belge OCR kotasından düşmemeli');
  assert.equal(metinli.uyari, undefined);
});

test('süre sınırı ve dolu kuyruk: OCR\'sız sonuç + anlaşılır uyarı', async () => {
  const zaman = await oku(taranmis[0], { ocrBitis: Date.now() + 1000 });
  assert.equal(zaman.veri.ocr, undefined);
  assert.match(zaman.uyari, /süre doldu/);
  const eski = OCR_AYAR.enCokBekleyen;
  OCR_AYAR.enCokBekleyen = 0;
  try {
    const mesgul = await oku(taranmis[0]);
    assert.match(mesgul.uyari, /başka taranmış belgeleri okuyor/);
  } finally {
    OCR_AYAR.enCokBekleyen = eski;
  }
});

test('sayfa sınırı: sınırı aşan sayfalar atlanır ve bildirilir', async () => {
  const bayt = fs.readFileSync(path.join(FIKSTUR, `${taranmis[0]}.pdf`));
  const r = await ocrOku(bayt, { sayfalar: [1, 2], bitis: Date.now() + 60e3, enCokSayfa: 1 });
  assert.deepEqual(r.sayfalar.map((s) => s.no), [1]);
  assert.deepEqual(r.atlanan, [{ no: 2, neden: 'sinir' }]);
  // Sayfa yapısı pdf.js katmanıyla aynı biçimde
  const s = r.sayfalar[0];
  for (const k of ['no', 'genislik', 'yukseklik', 'ogeler', 'ustBilgi', 'gurultu', 'cizgiler', 'dolgular']) assert.ok(k in s, k);
  const o = s.ogeler[0];
  for (const k of ['str', 'x', 'y', 'w', 'h', 'boyut', 'aci', 'taban']) assert.ok(k in o, `öğe.${k}`);
  assert.ok(s.cizgiler.yatay.length > 10 && s.cizgiler.dikey.length > 5, 'tablo çizgileri rasterdan bulunmalı');
});

test('karışık belge: yalnızca metinsiz (taranmış) sayfa OCR\'lanır', async () => {
  // 1. sayfa metin katmanlı, 2. sayfa aynı belgenin taranmış hâli: malik tablosu taranmış sayfada
  const metinli = await PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, 'webtapu-kat-irtifaki-belediye.pdf')));
  const tarama = await PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, 'taranmis-webtapu-kat-irtifaki.pdf')));
  const karisik = await PDFDocument.create();
  const [s1] = await karisik.copyPages(metinli, [0]);
  const [s2] = await karisik.copyPages(tarama, [1]);
  karisik.addPage(s1);
  karisik.addPage(s2);
  const bayt = await karisik.save();
  const r = await belgeOku(bayt);
  assert.deepEqual(r.veri.ocr?.sayfalar, [2]);
  const ikiz = (await oku('webtapu-kat-irtifaki-belediye', { ocr: false })).veri;
  assert.equal(r.veri.mulkiyet.length, 1);
  for (const k of ['sn', 'hisse', 'edinmeSebebi', 'edinmeTarihi', 'edinmeYevmiye']) {
    assert.equal(r.veri.mulkiyet[0][k], ikiz.mulkiyet[0][k], `mulkiyet[0].${k}`);
  }
  assert.deepEqual(r.veri.tapuKayit, ikiz.tapuKayit, 'metinli sayfa olduğu gibi okunur');
});

test('taramaAdaylari: karekodlu/boş sayfa aday değil; taranmış sayfa aday; görseller çözülmez', async () => {
  const tarama = await PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, 'taranmis-webtapu-kat-irtifaki.pdf')));
  const belge = await PDFDocument.create();
  const [tam] = await belge.copyPages(tarama, [0]);
  belge.addPage(tam);
  // Karekod büyüklüğünde (sayfanın ~%2'si) görsel taşıyan metinsiz sayfa (Web Tapu'nun son sayfası gibi)
  const tuval = createCanvas(64, 64);
  const ctx = tuval.getContext('2d');
  for (let i = 0; i < 64; i += 8) for (let j = 0; j < 64; j += 8) {
    ctx.fillStyle = (i + j) % 16 ? '#000' : '#fff';
    ctx.fillRect(i, j, 8, 8);
  }
  const jpeg = await belge.embedJpg(await tuval.encode('jpeg', 80));
  belge.addPage([841.89, 595.28]).drawImage(jpeg, { x: 700, y: 40, width: 100, height: 100 });
  belge.addPage([841.89, 595.28]); // boş sayfa
  assert.deepEqual(await taramaAdaylari(await belge.save(), [1, 2, 3]), [1]);

  // Büyük görseller çözülmeden karar verilir: 12 sayfa, her birinde farklı
  // 4000×5600 JPEG (çözülseydi her biri olay döngüsünü ~300 ms kilitlerdi;
  // 61 sayfalık böyle bir PDF sunucuyu 17 sn donduruyordu)
  const cok = await PDFDocument.create();
  for (let i = 0; i < 12; i++) {
    const t = createCanvas(4000, 5600);
    const c = t.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, 4000, 5600);
    c.fillStyle = '#000'; c.fillRect(100 + i * 50, 200, 900, 40);
    const g = await cok.embedJpg(await t.encode('jpeg', 70));
    cok.addPage([595.28, 841.89]).drawImage(g, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  const bayt = await cok.save();
  let enUzun = 0, son = Date.now();
  const zaman = setInterval(() => { const n = Date.now(); enUzun = Math.max(enUzun, n - son - 5); son = n; }, 5);
  const t0 = Date.now();
  const adaylar = await taramaAdaylari(bayt, Array.from({ length: 12 }, (_, i) => i + 1));
  const sure = Date.now() - t0;
  clearInterval(zaman);
  assert.equal(adaylar.length, 12);
  assert.ok(sure < 1500, `aday seçimi ${sure} ms sürdü (görseller çözülmüş olabilir)`);
  assert.ok(enUzun < 250, `olay döngüsü ${enUzun} ms kilitlendi`);
});

test('karışık belge: metin katmanı "tam" görünse de taranmış sayfa okunur; OCR yoksa "kismi"', async () => {
  // 1–2. sayfa metin katmanlı (tapu kaydı, malik, mülkiyet şerhi), 3. sayfa
  // taranmış: ipotek kutusu yalnızca görüntüde. Metin katmanı tek başına
  // "tam" görünüyordu ve ipotek sessizce kayboluyordu.
  const metinli = await PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, 'webtapu-ipotek-okunamayan-2.pdf')));
  const tarama = await PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, 'taranmis-webtapu-ipotek-mulkiyet-serh.pdf')));
  const karisik = await PDFDocument.create();
  for (const s of await karisik.copyPages(metinli, [0, 1])) karisik.addPage(s);
  const [s3] = await karisik.copyPages(tarama, [2]);
  karisik.addPage(s3);
  const bayt = await karisik.save();
  const ikiz = (await oku('webtapu-ipotek-okunamayan-2', { ocr: false })).veri;
  assert.equal(ikiz.ipotekler.length, 1);

  const r = await belgeOku(bayt);
  assert.deepEqual(r.veri.ocr?.sayfalar, [3]);
  assert.equal(r.veri.ipotekler.length, 1);
  for (const k of ['borc', 'faiz', 'dereceSira', 'tarih', 'yevmiye']) assert.equal(r.veri.ipotekler[0][k], ikiz.ipotekler[0][k], `ipotekler[0].${k}`);
  assert.match(r.uyari, /^Belgenin 3\. sayfası taranmış görüntü: OCR \(optik karakter tanıma\) ile okundu/);

  const kapali = await belgeOku(bayt, { ocr: false });
  assert.equal(kapali.veri.ipotekler.length, 0);
  assert.equal(kapali.veri.denetim.durum, 'kismi');
  assert.ok(kapali.veri.denetim.uyarilar.some((u) => u.kod === 'goruntu-okunmadi'));
  assert.match(kapali.uyari, /3\. sayfası taranmış görüntü ve okunmadı: OCR kapalı/);
  const kota = await belgeOku(bayt, { ocrIzni: () => 'OCR sınırına ulaşıldı (deneme).' });
  assert.equal(kota.veri.denetim.durum, 'kismi');
  assert.match(kota.uyari, /okunmadı: OCR sınırına ulaşıldı \(deneme\)\./);
});

for (const aci of [90, 180]) {
  test(`${aci}° döndürülmüş tarama: yön bulunur, döndürülerek okunur, kaynak kutuları özgün sayfada`, async () => {
    const bayt = await taramaUret(fs.readFileSync(path.join(FIKSTUR, 'taranmis-webtapu-kat-irtifaki.pdf')), { aci, kalite: 80 });
    const r = await belgeOku(bayt);
    const v = r.veri;
    const ikiz = (await oku('webtapu-kat-irtifaki-belediye', { ocr: false })).veri;
    assert.equal(v.bicim.id, 'webtapu');
    assert.ok(v.ocr.ortalamaGuven >= 80, `güven ${v.ocr.ortalamaGuven}`);
    assert.match(r.uyari, /1–2\. sayfalar \(2 sayfa\) yan ya da ters taranmış; döndürülerek okundu\./);
    const o = olc(v, ikiz);
    assert.ok(o.sayilarEsit, JSON.stringify(o.sayilar));
    assert.ok(o.tapuKayit.tam >= o.tapuKayit.toplam - 1, JSON.stringify(o.tapuKayit.farkli));
    // Sayfa ölçüleri taramanın kendisininki (90°: dikey sayfa); kaynak kutusu sayfanın içinde
    const s1 = v.sayfalar[0];
    assert.ok(aci === 90 ? s1.genislik < s1.yukseklik : s1.genislik > s1.yukseklik, JSON.stringify(s1));
    const [x, y, w, h] = v.kaynak.tapuKayit.adaParsel[0].k;
    assert.ok(x >= 0 && y >= 0 && x + w <= s1.genislik + 1 && y + h <= s1.yukseklik + 1, JSON.stringify([x, y, w, h]));
    // 180°: Ada/Parsel değeri yatay sayfanın sağ üst yarısında yazılır; ters taramada sol alt yarıda görünür
    if (aci === 180) assert.ok(x < s1.genislik / 2 && y > s1.yukseklik / 2, JSON.stringify([x, y]));
  });
}

test('lekeli tarama (tarayıcı camında toz): bölüm başlığı bölünmez, şerh/beyan kaybolmaz', async () => {
  const bayt = await taramaUret(fs.readFileSync(path.join(FIKSTUR, 'webtapu-ana-tasinmaz-beyanli.pdf')), { leke: 0.0002, kalite: 75 });
  const r = await belgeOku(bayt);
  const v = r.veri;
  const ikiz = (await oku('webtapu-ana-tasinmaz-beyanli', { ocr: false })).veri;
  const o = olc(v, ikiz);
  assert.equal(v.tasinmazSerhBeyan.length, 3, JSON.stringify(v.denetim));
  assert.ok(o.sayilarEsit, JSON.stringify(o.sayilar));
  assert.ok(o.tapuKayit.tam >= o.tapuKayit.toplam - 1, JSON.stringify(o.tapuKayit.farkli));
  for (const e of v.tasinmazSerhBeyan) assert.ok(e.tarih && e.yevmiye, JSON.stringify(e));
});
