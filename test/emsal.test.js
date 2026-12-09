// "emsal" eklentisi: hesap çekirdeği (sayı ayrıştırma, düzeltme, istatistik, yuvarlama, yazıyla
// tutar, Excel yapıştırma, CSV, şablon/rapor verisi, görünüm HTML'i), eklenti kancaları ve Word eki.
//
// public/js/emsal.js bir tarayıcı betiğidir; burada DOM'suz bir vm bağlamında yüklenir
// (window = bağlamın kendisi, document yok). Veriler uydurmadır — gerçek belge içermez.
// Çalıştırma: node --test test/emsal.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const KAYNAK = fs.readFileSync(path.join(KOK, 'public/js/emsal.js'), 'utf8');

function yukle(takbisEk) {
  const ctx = { console };
  ctx.window = ctx;
  if (takbisEk) ctx.TakbisEk = takbisEk;
  vm.createContext(ctx);
  vm.runInContext(KAYNAK, ctx, { filename: 'public/js/emsal.js' });
  return ctx;
}
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırmadan önce düz JSON'a çevrilir
const duz = (x) => JSON.parse(JSON.stringify(x));
const E = yukle().TakbisEmsal;

const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (ad) => `<svg class="ico"><use href="#i-${ad}"/></svg>`;

// Üç geçerli emsal + bir boş + bir hatalı satır
const ORNEK = {
  konuAlan: '120,50',
  satirlar: [
    { adres: 'Örnek Mah. A Sk. 1', nitelik: 'Daire', alan: '100', fiyat: '4.000.000', tarih: '2026-03-12', kaynak: 'İlan', kat: '3', yas: '10', pazarlik: '-5', konum: '2' },
    { adres: 'Örnek Mah. B Sk. 2', nitelik: 'Daire', alan: '120', fiyat: '5.400.000', tarih: '01.02.2026', kaynak: 'Satış', buyukluk: '-3' },
    { adres: 'Örnek Mah. C Sk. 3', nitelik: 'Daire', alan: '95', fiyat: '3.900.000', kaynak: 'İlan', pazarlik: '-5', yasDurum: '5', not: 'site içi' },
    { adres: '', nitelik: '', alan: '', fiyat: '' },
    { adres: 'Okunamayan', alan: 'abc', fiyat: '1.000.000' },
  ],
};

test('çekirdek DOM olmadan yüklenir; TakbisEk yoksa kayıt denemez', () => {
  assert.equal(typeof E.sayiCoz, 'function');
  assert.deepEqual(duz(E.ALANLAR), ['adres', 'nitelik', 'alan', 'fiyat', 'tarih', 'kaynak', 'kat', 'yas', 'not',
    'pazarlik', 'konum', 'buyukluk', 'katCephe', 'yasDurum', 'diger']);
});

test('Türkçe sayı girişi doğru ayrışır', () => {
  const ornek = {
    '1.250.000': 1250000, '1250000': 1250000, '1.250.000,50': 1250000.5, '62,5': 62.5, '%5': 5, '-3': -3,
    '5 %': 5, '−3': -3, '+2,5': 2.5, '-%5': -5, '%-5': -5,
    '1 250 000': 1250000, '1.250.000 TL': 1250000, '₺1.250.000': 1250000, '120 m²': 120, '42.350 TL/m²': 42350,
    '1,250,000.50': 1250000.5, '1,250,000': 1250000,      // Excel'in İngilizce biçimi
    '875.00': 875, '62.5': 62.5, '0.250': 0.25, '1.250': 1250, ',5': 0.5,
    '1.250.': 1250,                                       // yazarken kalan sondaki ayırıcı
  };
  for (const [girdi, beklenen] of Object.entries(ornek)) assert.equal(E.sayiCoz(girdi), beklenen, girdi);
  for (const bos of ['', '   ', null, undefined, '-', '%']) assert.equal(E.sayiCoz(bos), null, String(bos));
  for (const bozuk of ['abc', '12.34.56', '1,2,3', '1.2.3,4', '5-10', '1,250.000,5']) assert.ok(Number.isNaN(E.sayiCoz(bozuk)), bozuk);
  assert.equal(Object.is(E.sayiCoz('-0'), -0), false, 'eksi sıfır düz sıfır olur');
});

test('tr-TR gösterim: binlik nokta, ondalık virgül, Türkçe yüzde', () => {
  assert.equal(E.sayiBicim(1250000), '1.250.000');
  assert.equal(E.sayiBicim(1234567.891, 2), '1.234.567,89');
  assert.equal(E.sayiBicim(62.5, 2), '62,5');
  assert.equal(E.sayiBicim(62.5, 2, 2), '62,50');
  assert.equal(E.sayiBicim(-3), '-3');
  assert.equal(E.sayiBicim(-0.001), '0');
  assert.equal(E.sayiBicim(NaN), '');
  assert.equal(E.paraSayiBicim(1250000), '1.250.000');
  assert.equal(E.paraSayiBicim(1250000.5), '1.250.000,50');
  assert.equal(E.tlBicim(1234567), '1.234.567 TL');
  assert.equal(E.birimBicim(42350.4), '42.350 TL/m²');
  assert.equal(E.alanBicim(120.5), '120,5 m²');
  assert.equal(E.yuzdeBicim(-5), '-%5');
  assert.equal(E.yuzdeBicim(2.5), '+%2,5');
  assert.equal(E.yuzdeBicim(0), '%0');
  assert.equal(E.duzSayi(1250000.5), '1250000,5');
  assert.equal(E.duzSayi(-3), '-3');
});

test('aşırı büyük sayı: üstel gösterim yok, sınır üstü girdi yazıldığı gibi kalıp hatalı sayılır', () => {
  // Biçimleyici 10^21 ve üstünde de basamak basamak yazar ("1e+21" değil)
  assert.equal(E.sayiBicim(1e21), '1.000.000.000.000.000.000.000');
  assert.equal(E.sayiBicim(-2.5e22, 2), '-25.000.000.000.000.000.000.000');
  assert.doesNotMatch(E.duzSayi(1e21), /e/i);
  assert.equal(E.duzSayi(1000, 0), '1000', 'tam sayının sondaki sıfırları atılmaz');
  assert.equal(E.duzSayi(8, 1), '8');
  // 10^15 ve üstü okunamayan sayıdır: yanlış sütuna yapıştırılmış uzun numara
  const uzun = '1234567890123456789012';
  assert.ok(Number.isNaN(E.sayiCoz(uzun)));
  assert.ok(Number.isNaN(E.sayiCoz('1.000.000.000.000.000')));
  assert.equal(E.sayiCoz('999.999.999.999.999'), 999999999999999);
  assert.equal(E.alanDegeriNormalize('alan', uzun), uzun, 'girdi bozulmaz ("1,2345678901234568e+21" olmaz)');
  const h = E.satirHesap({ alan: uzun, fiyat: '1.000.000' });
  assert.ok(h.hatalar.includes('alan'));
  // Hesaplanan dev değer: yazı boşsa paragrafta boş parantez kalmaz, ekranda neden söylenir
  const d = E.durumNormalize({ konuAlan: '1.000.000', yontem: 'elle', elleBirim: '2.000.000.000', satirlar: [{ alan: '1', fiyat: '1' }] });
  const o = E.ozetHesap(d);
  assert.equal(o.tahminiDeger, 2e15);
  assert.equal(o.yazi, '');
  assert.doesNotMatch(E.degerParagrafi(o), /\(\s*\)/);
  assert.match(E.degerParagrafi(o), /tahmini değeri 2\.000\.000\.000\.000\.000 TL olarak hesaplanmıştır\.$/);
  assert.match(E.ozetMetinleri(d, o).yazi, /yazıyla verilemeyecek kadar büyük/);
});

test('girdi normalleştirme: sayılar biçime oturur, okunamayan olduğu gibi kalır', () => {
  assert.equal(E.alanDegeriNormalize('fiyat', '1250000'), '1.250.000');
  assert.equal(E.alanDegeriNormalize('fiyat', '1,250,000.00'), '1.250.000');
  assert.equal(E.alanDegeriNormalize('alan', '120.5'), '120,5');
  assert.equal(E.alanDegeriNormalize('pazarlik', '%-5'), '-5');
  assert.equal(E.alanDegeriNormalize('pazarlik', 'yüksek'), 'yüksek');
  assert.equal(E.alanDegeriNormalize('tarih', '2026-03-12'), '12.03.2026');
  assert.equal(E.alanDegeriNormalize('tarih', '3/2026'), '03.2026');
  assert.equal(E.alanDegeriNormalize('kaynak', 'sahibinden.com'), 'İlan');
  assert.equal(E.alanDegeriNormalize('kaynak', 'tapu satış değeri'), 'Satış');
  assert.equal(E.alanDegeriNormalize('kaynak', 'BEYAN'), 'Beyan');
  assert.equal(E.alanDegeriNormalize('kaynak', 'komşu'), 'Diğer');
  assert.equal(E.alanDegeriNormalize('kaynak', ''), '');
  assert.equal(E.alanDegeriNormalize('adres', '  Örnek   Mah.  '), 'Örnek Mah.');
});

test('düzeltme: düzeltilmiş birim = birim × (1 + toplam/100)', () => {
  const h = E.satirHesap({ alan: '100', fiyat: '1.000.000', pazarlik: '-5', konum: '10', buyukluk: '', diger: '%2,5' });
  assert.equal(h.birim, 10000);
  assert.equal(h.toplam, 7.5);
  assert.equal(h.duzeltilmis, 10750);
  assert.equal(h.gecerli, true);
  assert.deepEqual(duz(h.hatalar), []);
  assert.equal(E.duzeltilmisBirim(40000, -3), 38800);

  const bozukYuzde = E.satirHesap({ alan: '100', fiyat: '1.000.000', konum: 'çok' });
  assert.equal(bozukYuzde.gecerli, false);
  assert.ok(bozukYuzde.hatalar.includes('konum'));

  const eksiyeDusen = E.satirHesap({ alan: '100', fiyat: '1.000.000', pazarlik: '-60', konum: '-45' });
  assert.equal(eksiyeDusen.duzeltilmis, null);
  assert.ok(eksiyeDusen.hatalar.includes('toplam'));

  const sifirAlan = E.satirHesap({ alan: '0', fiyat: '1.000.000' });
  assert.ok(sifirAlan.hatalar.includes('alan'));
  const yarim = E.satirHesap({ adres: 'yalnız adres' });
  assert.equal(yarim.gecerli, false);
  assert.deepEqual(duz(yarim.hatalar), [], 'boş alan hata değildir');
  assert.equal(yarim.dolu, true);
});

test('medyan, ortalama, değişim katsayısı ve yuvarlama', () => {
  assert.equal(E.medyan([3, 1, 2]), 2);
  assert.equal(E.medyan([4, 1, 3, 2]), 2.5);
  assert.equal(E.medyan([]), null);
  assert.equal(E.ortalama([1, 2, 3, 4]), 2.5);
  assert.equal(E.ortalama([]), null);
  assert.equal(E.standartSapma([5]), null);
  assert.ok(Math.abs(E.standartSapma([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138089935) < 1e-6, 'örneklem (n−1) sapması');
  assert.ok(Math.abs(E.degisimKatsayisi([90, 100, 110]) - 10) < 1e-9);
  assert.equal(E.degisimKatsayisi([100]), null);
  assert.equal(E.yuvarla(5103175, 100), 5103200);
  assert.equal(E.yuvarla(5103175, 1000), 5103000);
  assert.equal(E.yuvarla(5103175, 10000), 5100000);
  assert.equal(E.yuvarla(1500, 1000), 2000, 'yarım yukarı');
  assert.equal(E.yuvarla(null, 1000), null);
});

test('sayıyı yazıya çevirme', () => {
  assert.equal(E.sayiYazi(0), 'sıfır');
  assert.equal(E.sayiYazi(1000), 'bin');
  assert.equal(E.sayiYazi(1000000), 'bir milyon');
  assert.equal(E.sayiYazi(2500000), 'iki milyon beş yüz bin');
  assert.equal(E.sayiYazi(1234567), 'bir milyon iki yüz otuz dört bin beş yüz altmış yedi');
  assert.equal(E.sayiYazi(101000), 'yüz bir bin');
  assert.equal(E.sayiYazi(1001), 'bin bir');
  assert.equal(E.sayiYazi(110), 'yüz on');
  assert.equal(E.sayiYazi(1100000), 'bir milyon yüz bin');
  assert.equal(E.sayiYazi(2000000000), 'iki milyar');
  assert.equal(E.sayiYazi(1e15), '', 'katrilyon ve üstü desteklenmez');

  assert.equal(E.tutarYazi(0), 'sıfır Türk Lirası');
  assert.equal(E.tutarYazi(1000), 'bin Türk Lirası');
  assert.equal(E.tutarYazi(1000000), 'bir milyon Türk Lirası');
  assert.equal(E.tutarYazi(2500000), 'iki milyon beş yüz bin Türk Lirası');
  assert.equal(E.tutarYazi(1234567.89), 'bir milyon iki yüz otuz dört bin beş yüz altmış yedi Türk Lirası seksen dokuz kuruş');
  assert.equal(E.tutarYazi(E.sayiCoz('1.234.567,89')), 'bir milyon iki yüz otuz dört bin beş yüz altmış yedi Türk Lirası seksen dokuz kuruş');
  assert.equal(E.tutarYazi(0.5), 'elli kuruş');
  assert.equal(E.tutarYazi(-5), '');
  // Kuruş tam kısımdan ayrı hesaplanır: büyük tutarda kayan nokta kuruş uydurmaz
  assert.equal(E.tutarYazi(999999999999999), 'dokuz yüz doksan dokuz trilyon dokuz yüz doksan dokuz milyar dokuz yüz doksan dokuz milyon dokuz yüz doksan dokuz bin dokuz yüz doksan dokuz Türk Lirası');
  assert.equal(E.tutarYazi(0.999), 'bir Türk Lirası', '99,9 kuruş liraya yuvarlanır');
  assert.equal(E.tutarYazi(1e15), '', 'katrilyon ve üstü yazılmaz');
});

test('özet: yalnız geçerli satırlar, medyan önerisi, yuvarlama ve paragraf', () => {
  const o = E.ozetHesap(ORNEK);
  assert.equal(o.sayi, 3);
  assert.equal(o.doluSayi, 4, 'tamamen boş satır sayılmaz, hatalı satır dolu ama geçersizdir');
  // 40.000×0,97 = 38.800; 45.000×0,97 = 43.650; 41.052,63×1,00 = 41.052,63
  assert.equal(o.enDusuk, 38800);
  assert.equal(o.enYuksek, 43650);
  assert.ok(Math.abs(o.medyan - 3900000 / 95) < 1e-9);
  assert.equal(o.onerilenBirim, 41053);
  assert.equal(o.konuAlan, 120.5);
  assert.equal(o.hamDeger, 41053 * 120.5);
  assert.equal(o.tahminiDeger, 4947000);
  assert.equal(o.yazi, 'dört milyon dokuz yüz kırk yedi bin Türk Lirası');
  assert.equal(o.dkYuksek, false);
  assert.deepEqual(duz(o.kullanilanFaktorler.map((f) => f.k)), ['pazarlik', 'konum', 'buyukluk', 'yasDurum']);

  const p = E.degerParagrafi(o);
  assert.match(p, /3 adet emsal/);
  assert.match(p, /pazarlık payı ile konum, büyüklük ve yaş\/durum farkları için düzeltilmiş birim değerleri 38\.800 TL\/m² ile 43\.650 TL\/m²/);
  assert.match(p, /medyanı esas alınarak birim değer 41\.053 TL\/m²/);
  assert.match(p, /4\.947\.000 TL \(dört milyon dokuz yüz kırk yedi bin Türk Lirası\)/);
  assert.match(p, /1\.000 TL’ye yuvarlanmış/);

  const ort = E.ozetHesap(Object.assign({}, ORNEK, { yontem: 'ortalama', yuvarlama: 10000 }));
  assert.equal(ort.onerilenBirim, Math.round((38800 + 43650 + 3900000 / 95) / 3));
  assert.equal(ort.tahminiDeger % 10000, 0);
  const elle = E.ozetHesap(Object.assign({}, ORNEK, { yontem: 'elle', elleBirim: '40.000', konuAlan: '100' }));
  assert.equal(elle.onerilenBirim, 40000);
  assert.equal(elle.tahminiDeger, 4000000);
  assert.match(E.degerParagrafi(elle), /uzman|birlikte değerlendirilerek/);
  const alansiz = E.ozetHesap(Object.assign({}, ORNEK, { konuAlan: '' }));
  assert.equal(alansiz.tahminiDeger, null);
  assert.equal(alansiz.yazi, '');
  assert.equal(E.ozetMetinleri(E.durumNormalize(Object.assign({}, ORNEK, { konuAlan: '' })), alansiz).yazi, 'Tahmini değer için konu taşınmaz alanını girin.');
  const dagnik = E.ozetHesap({ konuAlan: '100', satirlar: [{ alan: '100', fiyat: '1.000.000' }, { alan: '100', fiyat: '3.000.000' }] });
  assert.equal(dagnik.dkYuksek, true, 'yüksek değişim katsayısı uyarı verir');
  assert.equal(E.degerParagrafi(E.ozetHesap({ satirlar: [] })), '');
});

test('elle birim ve konu alanı: okunamayan, eksi ve sıfır girdi işaretlenir, metin nedenini söyler', () => {
  const ozetle = (ham) => { const d = E.durumNormalize(ham); const o = E.ozetHesap(d); return { o, m: E.ozetMetinleri(d, o), d }; };
  const temel = { konuAlan: '100', yontem: 'elle', satirlar: [{ alan: '100', fiyat: '1.000.000' }] };
  for (const [elle, beklenen] of [['abc', /^Elle birim değer okunamadı; 42\.500 gibi bir sayı yazın\.$/], ['-5', /^Elle birim değer sıfırdan büyük olmalı\.$/],
    ['0', /sıfırdan büyük olmalı/], ['1234567890123456789012', /^Elle birim değer çok büyük/]]) {
    const { o, m } = ozetle(Object.assign({}, temel, { elleBirim: elle }));
    assert.equal(o.elleHatali, true, elle);
    assert.equal(o.tahminiDeger, null, elle);
    assert.match(m.yazi, beklenen, elle);
    assert.doesNotMatch(m.yazi, /girin\.$/, 'bir şey yazmış kişiye "girin" denmez');
  }
  assert.equal(ozetle(Object.assign({}, temel, { elleBirim: '' })).m.yazi, 'Elle birim değeri (TL/m²) girin.', 'boş kutu hata değildir');
  assert.equal(ozetle(Object.assign({}, temel, { elleBirim: '' })).o.elleHatali, false);
  assert.equal(ozetle(Object.assign({}, temel, { elleBirim: '40.000' })).o.elleHatali, false);
  // Yöntem medyana dönse de okunamayan yazı işaretli kalır (konu alanıyla aynı davranış)
  assert.equal(ozetle(Object.assign({}, temel, { yontem: 'medyan', elleBirim: 'abc' })).o.elleHatali, true);
  // Konu alanı
  assert.match(ozetle(Object.assign({}, temel, { elleBirim: '40.000', konuAlan: 'abc' })).m.yazi, /^Konu taşınmaz alanı okunamadı/);
  assert.match(ozetle(Object.assign({}, temel, { elleBirim: '40.000', konuAlan: '0' })).m.yazi, /^Konu taşınmaz alanı sıfırdan büyük olmalı/);
  // İlk çizimde de işaretli
  const item = { id: 'd2', veri: { tapuKayit: {} } };
  const html = E.gorunumHtml(E.durumNormalize(Object.assign({}, temel, { elleBirim: 'abc' })), item, { esc, ic }, {});
  assert.match(html, /data-emsal-alan="elleBirim"[^>]*aria-invalid="true"/);
  assert.match(html, /data-emsal-ozet="yazi">Elle birim değer okunamadı/);
  const temiz = E.gorunumHtml(E.durumNormalize(Object.assign({}, temel, { elleBirim: '40.000' })), item, { esc, ic }, {});
  assert.doesNotMatch(temiz, /data-emsal-alan="elleBirim"[^>]*aria-invalid/);
});

test('kuruş: girilen tutar korunur, "yuvarlandı" yalnız yazılan değer gerçekten değiştiyse denir', () => {
  // Fiyat kuruşuyla korunur (eskiden "1.250.001 TL")
  const s = E.sablonVerisiKur({ konuAlan: '100', satirlar: [{ alan: '100', fiyat: '1.250.000,50' }, { alan: '100', fiyat: '187.500.000,50' }] });
  assert.equal(s.satirlar[0].fiyat, '1.250.000,50 TL');
  assert.equal(s.satirlar[1].fiyat, '187.500.000,50 TL');
  assert.equal(E.raporVerisiKur({ satirlar: [{ alan: '100', fiyat: '1.250.000,50' }] }).satirlar[0].fiyat, '1.250.000,50 TL');
  // Elle birim kuruşlu girilirse kuruşuyla kabul edilir
  const elle = E.ozetHesap({ konuAlan: '100', yontem: 'elle', elleBirim: '42.350,50', satirlar: [{ alan: '100', fiyat: '1' }] });
  assert.equal(elle.onerilenBirim, 42350.5);
  assert.match(E.degerParagrafi(elle), /birim değer 42\.350,50 TL\/m² olarak kabul/);
  assert.equal(E.sablonVerisiKur({ konuAlan: '100', yontem: 'elle', elleBirim: '42.350,50', satirlar: [{ alan: '100', fiyat: '1' }] }).ozet.onerilenBirim, '42.350,50 TL/m²');
  // Sınayıcının örneği: 10.007 × 85,7 = 857.599,9 → 100 TL'ye yuvarlanınca 857.600
  const d = E.durumNormalize({ konuAlan: '85,7', yontem: 'elle', elleBirim: '10.007', yuvarlama: 100, satirlar: [{ alan: '100', fiyat: '1.000.000' }] });
  const o = E.ozetHesap(d);
  assert.equal(E.ozetMetinleri(d, o).hesap, '10.007 TL/m² × 85,7 m² = 857.599,90 TL → 100 TL’ye yuvarlandı');
  assert.match(E.degerParagrafi(o), /hesaplanan 857\.599,90 TL değer 100 TL’ye yuvarlanmış; konu taşınmazın tahmini değeri 857\.600 TL/);
  // Kayan nokta kırıntısı (10.000 × 100,1 = 1.001.000,0000000001) "yuvarlandı" dedirtmez
  const d2 = E.durumNormalize({ konuAlan: '100,1', yontem: 'elle', elleBirim: '10.000', yuvarlama: 100, satirlar: [{ alan: '100', fiyat: '1.000.000' }] });
  const o2 = E.ozetHesap(d2);
  assert.equal(o2.hamDeger, o2.tahminiDeger);
  assert.equal(E.ozetMetinleri(d2, o2).hesap, '10.000 TL/m² × 100,1 m² = 1.001.000 TL');
  // Tarama: "yuvarlandı" denen her durumda ekranda yazan hesaplanan değer tahmini değerden farklıdır,
  // denmeyen her durumda aynıdır
  for (const yuv of [100, 1000, 10000]) {
    for (let birim = 10000; birim <= 12000; birim += 7) {
      for (const konu of ['100,1', '120,3', '85,7', '132,45', '99,99', '75,35', '120,5']) {
        const dd = E.durumNormalize({ konuAlan: konu, yontem: 'elle', elleBirim: String(birim), yuvarlama: yuv, satirlar: [{ alan: '100', fiyat: '1.000.000' }] });
        const m = E.ozetMetinleri(dd, E.ozetHesap(dd));
        const ham = m.hesap.match(/= (.+?) TL(?: →|$)/)[1];
        const tahmini = m.tahmini.replace(/ TL$/, '');
        assert.equal(/yuvarlandı/.test(m.hesap), ham !== tahmini, `${birim} × ${konu} / ${yuv}: ${m.hesap} | ${m.tahmini}`);
      }
    }
  }
});

test('Excel tablosu: sekmeler, tırnaklı hücre, sondaki satır sonu', () => {
  const t = E.tabloMetniCoz('a\tb\r\n"çok\nsatır"\t"tırnak ""x"""\r\n');
  assert.deepEqual(duz(t), [['a', 'b'], ['çok\nsatır', 'tırnak "x"']]);
  assert.deepEqual(duz(E.tabloMetniCoz('x;y\n1;2')), [['x', 'y'], ['1', '2']], 'sekme yoksa ; (Türkçe CSV)');
  assert.deepEqual(duz(E.tabloMetniCoz('Lale Sk.; No:4\nGül Sk. 5\nMenekşe Cd. 7')), [['Lale Sk.; No:4'], ['Gül Sk. 5'], ['Menekşe Cd. 7']],
    'tek sütunluk listede rastgele ; sütun açmaz');
});

test('Excel’den yapıştırma: başlıksız sıra, başlık eşleme, sıra no ve özet satırı', () => {
  const basliksiz = E.yapistirmaCoz('Örnek Sk. 5\tDaire\t110\t4.400.000\t12.03.2026\tsahibinden\t2\t8\tnot\t-5\n\n'
    + 'Örnek Sk. 7\tDaire\t90\t3.600.000');
  assert.equal(basliksiz.baslik, false);
  assert.equal(basliksiz.kayitlar.length, 2, 'boş satır atlanır');
  assert.deepEqual(duz(basliksiz.kayitlar[0]), {
    adres: 'Örnek Sk. 5', nitelik: 'Daire', alan: '110', fiyat: '4.400.000', tarih: '12.03.2026', kaynak: 'İlan',
    kat: '2', yas: '8', not: 'not', pazarlik: '-5',
  });

  const baslikli = E.yapistirmaCoz('Fiyat (TL)\tAlan m2\tKonum\tPazarlık %\tKonum (%)\n4.000.000\t100\tA Sk.\t-5\t3');
  assert.equal(baslikli.baslik, true);
  assert.deepEqual(duz(baslikli.kayitlar), [{ fiyat: '4.000.000', alan: '100', adres: 'A Sk.', pazarlik: '-5', konum: '3' }]);

  const siraNolu = E.yapistirmaCoz('1\tA Sk.\tDaire\t100\t4000000\n2\tB Sk.\tDaire\t90\t3500000');
  assert.equal(siraNolu.kayitlar[0].adres, 'A Sk.');
  assert.equal(siraNolu.kayitlar[1].fiyat, '3.500.000');

  // Kendi CSV çıktımız geri yapıştırılabilir; özet bölümü veri sayılmaz
  const csv = E.csvKur(ORNEK);
  const geri = E.yapistirmaCoz(csv);
  assert.equal(geri.baslik, true);
  assert.equal(geri.kayitlar.length, 4);
  assert.equal(geri.kayitlar[0].fiyat, '4.000.000');
  assert.equal(geri.kayitlar[0].pazarlik, '-5');
  assert.equal(geri.kayitlar[0].konum, '2', '"Konum (%)" adres sütunundan sonra düzeltme kalemidir');
});

test('Excel başlıkları: yaygın alan/fiyat adları birimleriyle eşlenir, ilgisizler tanınmaz', () => {
  const beklenen = {
    alan: ['Alan', 'Alan (m²)', 'Alan m2', 'Brüt m²', 'Net m²', 'm² (Brüt)', 'm² (Net)', 'm²', 'Brüt Alan (m²)', 'Net Alan',
      'Yüzölçümü (m²)', 'Yüzölçümü', 'Metrekare', 'Metraj', 'Kullanım Alanı', 'Toplam Alan (m²)', 'Büyüklük (m²)'],
    fiyat: ['Fiyat', 'Fiyat (TL)', 'Fiyatı', 'Satış Fiyatı (TL)', 'İstenen Fiyat (TL)', 'İlan Fiyatı', 'Bedel (TL)', 'Satış Bedeli',
      'Tutar', 'Değer', 'TL', '₺', 'Toplam Fiyat'],
    adres: ['Adres', 'Adres / Konum', 'Lokasyon', 'Mahalle', 'Mevkii', 'İl / İlçe', 'Emsal', 'Emsal Adresi'],
    nitelik: ['Nitelik', 'Niteliği', 'Tür', 'Emlak Tipi', 'Cinsi'],
    tarih: ['Tarih', 'İlan Tarihi', 'Satış Tarihi'],
    kaynak: ['Kaynak', 'Kaynağı'],
    kat: ['Kat', 'Bulunduğu Kat', 'Kat No'],
    yas: ['Yaş', 'Bina Yaşı', 'Bina Yaşı (Yıl)'],
    not: ['Not', 'Açıklama', 'Telefon', 'İlan No', 'Link'],
    pazarlik: ['Pazarlık', 'Pazarlık (%)', 'Pazarlık Payı %'],
    konum: ['Konum (%)', 'Konum Düzeltmesi'],
    buyukluk: ['Büyüklük', 'Büyüklük (%)'],
    katCephe: ['Kat/Cephe (%)', 'Cephe'],
    yasDurum: ['Yaş/Durum (%)', 'Durum'],
    diger: ['Diğer (%)'],
  };
  for (const [alan, basliklar] of Object.entries(beklenen)) {
    for (const b of basliklar) assert.equal(E.baslikAlani(b), alan, b);
  }
  // Tanınır ama alınmaz: sıra no ve yeniden hesaplanan sütunlar
  for (const b of ['No', 'Sıra', '#', 'Emsal No', 'Birim (TL/m²)', 'Birim Fiyat', 'TL/m²', 'm² Fiyatı', 'Fiyat/m²', 'Toplam (%)',
    'Toplam düzeltme (%)', 'Düzeltilmiş birim (TL/m²)']) assert.equal(E.baslikAlani(b), null, b);
  // İlgisiz başlıklar ve veri hücreleri tanınmaz (alan/fiyat sanılmaz)
  for (const b of ['Aidat (TL)', 'Kat Sayısı', 'Oda Sayısı', 'Isıtma', 'Kullanım Durumu', 'Net 120', '4.000.000', 'Daire']) {
    assert.equal(E.baslikAlani(b), undefined, b);
  }
});

test('Excel’den yapıştırma: başlık satırı veri sayılmaz, alınmayan sütunlar bildirilir', () => {
  const coz = (satirlar) => E.yapistirmaCoz(satirlar.map((r) => r.join('\t')).join('\n'));
  // Sınayıcının A ve B örnekleri
  const a = coz([['Adres', 'Brüt m²', 'Fiyat'], ['Örnek Sk. 1', '120', '4.000.000'], ['Örnek Sk. 2', '95', '3.800.000']]);
  assert.equal(a.baslik, true);
  assert.deepEqual(duz(a.kayitlar), [{ adres: 'Örnek Sk. 1', alan: '120', fiyat: '4.000.000' }, { adres: 'Örnek Sk. 2', alan: '95', fiyat: '3.800.000' }]);
  assert.equal(E.yapistirmaNotu(a), '');
  const b = coz([['Adres', 'Brüt Alan (m²)', 'Satış Fiyatı (TL)'], ['Örnek Sk. 3', '120', '4.000.000']]);
  assert.equal(b.baslik, true);
  assert.equal(b.kayitlar.length, 1, 'başlık satırı emsal olarak eklenmez');
  assert.equal(b.kayitlar[0].alan, '120');
  assert.equal(b.kayitlar[0].fiyat, '4.000.000');

  // sahibinden biçimi: Brüt ilk alan sütunudur, Net yineleme; il/ilçe ve mahalle adreste birleşir
  const s = coz([['İlan Tarihi', 'm² (Brüt)', 'm² (Net)', 'Oda Sayısı', 'Aidat (TL)', 'Fiyat', 'İl / İlçe', 'Mahalle'],
    ['12.03.2026', '120', '100', '3+1', '750', '4.250.000', 'Çankaya', 'Örnek Mah.']]);
  assert.equal(s.kayitlar[0].alan, '120');
  assert.equal(s.kayitlar[0].fiyat, '4.250.000');
  assert.equal(s.kayitlar[0].adres, 'Çankaya, Örnek Mah.');
  assert.equal(s.kayitlar[0].tarih, '12.03.2026');
  assert.deepEqual(duz(s.alinmayan), [{ ad: 'm² (Net)', neden: 'yineleme' }, { ad: 'Oda Sayısı', neden: 'taninmadi' }, { ad: 'Aidat (TL)', neden: 'taninmadi' }]);
  const not = E.yapistirmaNotu(s);
  assert.match(not, /Adı tanınmayan sütunlar alınmadı: “Oda Sayısı”, “Aidat \(TL\)”\./);
  assert.match(not, /ilki kullanıldı\): “m² \(Net\)”/);

  // Başlığa benzeyen ama hiçbir adı tanınmayan ilk satır: hiçbir şey eklenmez, neden söylenir
  const t = coz([['Emlak', 'Ölçü', 'Para'], ['A Sk.', '120', '4.000.000'], ['B Sk.', '95', '3.500.000']]);
  assert.equal(t.taninmadi, true);
  assert.equal(t.kayitlar.length, 0);
  assert.match(E.yapistirmaNotu(t), /^İlk satır sütun başlığına benziyor ama sütun adları tanınmadı; satır eklenmedi\./);

  // Tek sütunluk listede ilk hücre tam bir sütun adıysa başlıktır; adres listesi başlık sanılmaz
  assert.deepEqual(duz(E.yapistirmaCoz('Adres\nA Sk.\nB Sk.').kayitlar), [{ adres: 'A Sk.' }, { adres: 'B Sk.' }]);
  assert.equal(E.yapistirmaCoz('Lale Sk.\nGül Sk.').kayitlar.length, 2);

  // Başlıksız veri başlık sanılmaz (ilk satırda sözcük geçse de sayı sütunlarında sayı var)
  const v = coz([['Konum Sk. 5', 'Daire', '100', '4.000.000'], ['B Sk.', 'Daire', '90', '3.500.000']]);
  assert.equal(v.baslik, false);
  assert.equal(v.kayitlar.length, 2);
  assert.equal(v.kayitlar[0].adres, 'Konum Sk. 5');

  // "Konum": altındaki değer sayıysa düzeltme, metinse adres (adres sütunu varsa ona eklenir)
  assert.equal(coz([['Adres', 'Alan', 'Fiyat', 'Konum'], ['Lale Sk. 4', '100', '4.000.000', '-3']]).kayitlar[0].konum, '-3');
  assert.equal(coz([['Konum', 'Adres', 'Alan', 'Fiyat'], ['Merkez', 'Lale Sk. 4', '100', '4.000.000']]).kayitlar[0].adres, 'Merkez, Lale Sk. 4');
  // Not sütunları birleşir; başlıksız veride sütun sırasının dışındaki sütunlar sayılır
  assert.equal(coz([['Adres', 'Alan', 'Fiyat', 'Telefon', 'Açıklama'], ['A', '100', '4.000.000', '0312 000 00 00', 'site içi']]).kayitlar[0].not, '0312 000 00 00 · site içi');
  const fazla = coz([['A Sk.', 'Daire', '100', '4.000.000', '', '', '', '', '', '-5', '0', '0', '0', '0', '0', 'x', 'y']]);
  assert.equal(fazla.fazlaSutun, 2);
  assert.match(E.yapistirmaNotu(fazla), /dışında kalan 2 sütun alınmadı/);

  // Hücreye yapıştırılan düzeltme bloğu başlığıyla gelirse "Konum" düzeltme kalemidir
  const satirlar = [E.bosSatir('İlan'), E.bosSatir('İlan')];
  satirlar[0].adres = 'A';
  const h = E.hucreyeYapistir(satirlar, 0, 'pazarlik', 'Pazarlık\tKonum\tBüyüklük\n-5\t2\t0\n-3\t0\t1');
  assert.equal(h.baslik, true);
  assert.equal(h.satirlar[0].adres, 'A');
  assert.deepEqual([h.satirlar[0].pazarlik, h.satirlar[0].konum, h.satirlar[1].buyukluk], ['-5', '2', '1']);
});

test('hücreye yapıştırma: blok hücreden başlar, satır konumu korunur, gerekirse satır açılır', () => {
  const satirlar = [E.bosSatir('İlan'), E.bosSatir('İlan')];
  satirlar[0].adres = 'A';
  satirlar[1].adres = 'B';
  const r = E.hucreyeYapistir(satirlar, 0, 'alan', '100\t4.000.000\n\t\n90\t3.500.000\n');
  assert.equal(r.guncellenen, 2);
  assert.equal(r.eklenen, 1);
  assert.equal(r.satirlar.length, 3);
  assert.equal(r.satirlar[0].adres, 'A', 'blokta olmayan alan korunur');
  assert.equal(r.satirlar[0].fiyat, '4.000.000');
  assert.equal(r.satirlar[1].alan, '', 'boş satır yerinde kalır (alt satırlar kaymaz)');
  assert.equal(r.satirlar[2].alan, '90');
  assert.equal(r.satirlar[2].fiyat, '3.500.000');
  assert.equal(satirlar[0].fiyat, '', 'girdi dizisi değişmez');

  const dolu = Array.from({ length: E.EN_COK_SATIR }, () => E.bosSatir());
  const sinir = E.hucreyeYapistir(dolu, E.EN_COK_SATIR - 1, 'adres', 'x\ny\nz');
  assert.equal(sinir.satirlar.length, E.EN_COK_SATIR);
  assert.equal(sinir.kesildi, true);
});

test('sıralama: sayısal, tarih, Türkçe harf; boşlar her yönde sonda', () => {
  const s = [
    { id: 'a', adres: 'Çınar', alan: '120', fiyat: '5.000.000', tarih: '01.02.2026' },
    { id: 'b', adres: 'Cami', alan: '', fiyat: '3.000.000', tarih: 'Mart 2026' },
    { id: 'c', adres: 'Dere', alan: '95', fiyat: '', tarih: '' },
    { id: 'd', adres: 'İnci', alan: '1.100', fiyat: '4.000.000', tarih: '2025' },
  ];
  const ids = (x) => x.map((r) => r.id).join('');
  assert.equal(ids(E.siralaSatirlar(s, 'alan', 'artan')), 'cadb');
  assert.equal(ids(E.siralaSatirlar(s, 'alan', 'azalan')), 'dacb');
  assert.equal(ids(E.siralaSatirlar(s, 'fiyat', 'azalan')), 'adbc');
  assert.equal(ids(E.siralaSatirlar(s, 'tarih', 'artan')), 'dabc');
  assert.equal(ids(E.siralaSatirlar(s, 'adres', 'artan')), 'bacd', 'Cami < Çınar < Dere < İnci (Türkçe abece)');
  assert.equal(ids(E.siralaSatirlar(s, 'birim', 'artan')), 'dabc');
  assert.equal(ids(s), 'abcd', 'girdi dizisi değişmez');
});

test('CSV: ; ayraç, ondalık virgül, formül enjeksiyonu kaçırılır, özet sonda', () => {
  const csv = E.csvKur({ konuAlan: '100', satirlar: [
    { adres: '=HYPERLINK("http://x")', nitelik: '+Daire', alan: '100', fiyat: '1.000.000,50', pazarlik: '-5', not: '@not' },
  ] });
  const satirlar = csv.split('\r\n');
  assert.match(satirlar[0], /^"No";"Adres \/ Konum";"Nitelik";"Alan \(m²\)";"Fiyat \(TL\)"/);
  assert.ok(satirlar[1].startsWith('"1";"\'=HYPERLINK(""http://x"")";"\'+Daire";"100";"1000000,5";"10000";'), satirlar[1]);
  assert.ok(satirlar[1].includes('"-5"'), 'eksi yüzde sayıdır, kaçırılmaz');
  assert.ok(satirlar[1].endsWith('"\'@not"'));
  assert.ok(csv.includes('"Özet"'));
  assert.ok(csv.includes('"Tahmini değer (TL) — 1.000 TL’ye yuvarlanmış";"950000"'));
  assert.ok(csv.includes('"Yazıyla";"dokuz yüz elli bin Türk Lirası"'));
});

test('şablon verisi sözleşmedeki biçimde; Word anahtarı kapalıysa ya da satır yoksa null', () => {
  const v = duz(E.sablonIcin(ORNEK));
  assert.deepEqual(Object.keys(v), ['satirlar', 'ozet']);
  assert.deepEqual(Object.keys(v.satirlar[0]), ['no', 'adres', 'nitelik', 'alan', 'fiyat', 'birimFiyat', 'duzeltmeYuzde', 'duzeltilmisBirim', 'tarih', 'kaynak']);
  assert.deepEqual(Object.keys(v.ozet), ['emsalSayisi', 'ortalama', 'medyan', 'enDusuk', 'enYuksek', 'onerilenBirim', 'konuAlan', 'tahminiDeger', 'tahminiDegerYazi']);
  assert.equal(v.satirlar.length, 4, 'boş satır girmez, hatalı satır girer');
  assert.deepEqual(v.satirlar[0], {
    no: '1', adres: 'Örnek Mah. A Sk. 1', nitelik: 'Daire', alan: '100 m²', fiyat: '4.000.000 TL',
    birimFiyat: '40.000 TL/m²', duzeltmeYuzde: '-%3', duzeltilmisBirim: '38.800 TL/m²', tarih: '2026-03-12', kaynak: 'İlan',
  });
  assert.equal(v.satirlar[3].birimFiyat, '', 'hesaplanamayan alan boş metindir');
  assert.deepEqual(v.ozet, {
    emsalSayisi: '3', ortalama: '41.168 TL/m²', medyan: '41.053 TL/m²', enDusuk: '38.800 TL/m²', enYuksek: '43.650 TL/m²',
    onerilenBirim: '41.053 TL/m²', konuAlan: '120,5 m²', tahminiDeger: '4.947.000 TL',
    tahminiDegerYazi: 'dört milyon dokuz yüz kırk yedi bin Türk Lirası',
  });
  assert.equal(E.sablonIcin(Object.assign({}, ORNEK, { rapor: false })), null);
  assert.equal(E.sablonIcin({ satirlar: [{ kaynak: 'İlan' }] }), null, 'yalnız kaynak seçili satır dolu sayılmaz');
  assert.equal(E.raporAcikMi(E.durumNormalize({ satirlar: [{}] })), true, 'satır varsa varsayılan açık');
  assert.equal(E.raporAcikMi(E.durumNormalize({})), false);
});

test('rapor verisi: şablon biçimi + kat/yaş/not, düzeltme kalemleri, özet ekleri ve paragraf', () => {
  const r = duz(E.raporVerisiKur(ORNEK));
  assert.equal(r.satirlar[0].kat, '3');
  assert.equal(r.satirlar[2].not, 'site içi');
  assert.deepEqual(r.satirlar[0].duzeltmeler, { pazarlik: '-%5', konum: '+%2', buyukluk: '', katCephe: '', yasDurum: '', diger: '' });
  assert.equal(r.ozet.degisimKatsayisi, '%5,9');
  assert.equal(r.ozet.yontemAdi, 'medyan');
  assert.equal(r.ozet.yuvarlama, '1.000 TL');
  assert.equal(r.ozet.hesaplananDeger, '4.946.886,50 TL', '41.053 × 120,5: hesaplanan değer kuruşuyla yazılır');
  assert.match(r.paragraf, /^Konu taşınmaza benzer nitelikte 3 adet emsal/);
  assert.equal(E.raporVerisiKur(Object.assign({}, ORNEK, { rapor: false })), null);
});

test('kayıtlı durum normalleştirme: bozuk veri, kimlik tekilleştirme, sınırlar', () => {
  const d = duz(E.durumNormalize({
    konuAlan: 120, yontem: 'kötü', yuvarlama: '10000', rapor: 'evet',
    satirlar: [{ id: 'x', adres: 5, kaynak: 'satış' }, { id: 'x' }, null, 'metin', { id: '<script>' }],
  }));
  assert.equal(d.konuAlan, '120');
  assert.equal(d.yontem, 'medyan');
  assert.equal(d.yuvarlama, 10000);
  assert.equal(d.rapor, undefined);
  assert.equal(d.satirlar.length, 3);
  assert.equal(d.satirlar[0].adres, '5');
  assert.equal(d.satirlar[0].kaynak, 'Satış');
  assert.notEqual(d.satirlar[1].id, 'x', 'yinelenen kimlik yenilenir');
  assert.match(d.satirlar[2].id, /^[A-Za-z0-9_-]+$/);
  assert.equal(E.durumNormalize({ satirlar: Array.from({ length: 500 }, () => ({})) }).satirlar.length, E.EN_COK_SATIR);
  assert.equal(E.durumBosMu(E.durumNormalize({})), true);
  assert.equal(E.durumBosMu(E.durumNormalize({ konuAlan: '100' })), false);
});

test('konu alanı önerisi: bağımsız bölüm brüt/net; parsel alanı yalnız ana taşınmazda', () => {
  assert.deepEqual(duz(E.alanOnerileri({ veri: { tapuKayit: { bbBrut: '125.50', bbNet: '98', atYuzolcum: '875.00', zeminTipi: 'KatIrtifaki' } } })),
    [{ ad: 'Brüt', deger: 125.5 }, { ad: 'Net', deger: 98 }]);
  assert.deepEqual(duz(E.alanOnerileri({ veri: { tapuKayit: { bbBrut: '', atYuzolcum: '875.00', zeminTipi: 'KatIrtifaki' } } })), []);
  assert.deepEqual(duz(E.alanOnerileri({ veri: { tapuKayit: { atYuzolcum: '875.00', zeminTipi: 'AnaTasinmaz' } } })), [{ ad: 'Parsel (AT)', deger: 875 }]);
  assert.deepEqual(duz(E.alanOnerileri({})), []);
});

test('görünüm: etiketli alanlar, düğmeler, kaçırılmış kullanıcı metni', () => {
  const item = { id: 'd1', dosyaAdi: 'x.pdf', veri: { tapuKayit: { bbBrut: '120.50', bbNitelik: 'DAİRE' } } };
  const bos = E.gorunumHtml(E.durumNormalize({}), item, { esc, ic }, {});
  assert.match(bos, /Henüz emsal girilmedi/);
  assert.match(bos, /<label class="etiket" for="emsal-d1-konu">Konu taşınmaz alanı \(m²\)<\/label>/);
  assert.match(bos, /data-emsal-oneri="120.5"/);
  assert.doesNotMatch(bos, /Word raporuna ekle/, 'satır yokken anahtar gösterilmez');

  const kotu = E.durumNormalize({ satirlar: [{ adres: '"><img src=x onerror=alert(1)>', alan: '100', fiyat: '1.000.000' }] });
  const html = E.gorunumHtml(kotu, item, { esc, ic }, {});
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /aria-label="1\. emsal: Adres \/ Konum"/);
  assert.match(html, /aria-label="1\. emsal: Pazarlık düzeltmesi \(%\)"/);
  assert.match(html, /aria-label="1\. emsali sil"/);
  assert.match(html, /<th scope="row" class="no">1<\/th>/);
  assert.match(html, /aria-sort="none"><button type="button" class="emsal-sirala" data-emsal-sirala="fiyat"/);
  assert.match(html, /Word raporuna ekle/);
  assert.match(html, /<option value="Daire">/, 'tapudaki nitelik öneri listesinde');
  assert.match(html, /data-emsal-ozet="tahmini">—</);
  assert.match(html, /data-emsal-ozet="yazi">Tahmini değer için konu taşınmaz alanını girin\.</);
  const sirali = E.gorunumHtml(kotu, item, { esc, ic }, { siralama: { anahtar: 'fiyat', yon: 'azalan', tablo: 'bilgi' } });
  assert.match(sirali, /aria-sort="descending"><button type="button" class="emsal-sirala" data-emsal-sirala="fiyat"[^>]*>Fiyat \(TL\)<span class="emsal-yon" aria-hidden="true">↓/);
});

test('eklenti kaydı: yer, başlık, rapor/şablon verisi kancaları', () => {
  const kayitlar = [];
  const dinleyiciler = [];
  const sahte = {
    kaydet: (e) => kayitlar.push(e),
    dinle: (o, f) => dinleyiciler.push([o, f]),
    yardimci: { esc, ic },
    veriYaz: () => {},
  };
  yukle(sahte);
  assert.equal(kayitlar.length, 1);
  const ek = kayitlar[0];
  assert.equal(ek.ad, 'emsal');
  assert.equal(ek.yer, 'rapor');
  assert.equal(ek.baslik, 'Emsal Analizi');
  assert.deepEqual(dinleyiciler.map((x) => x[0]), ['belgeSilindi', 'gecmisTemizlendi']);
  const item = { id: 'd9', veri: { tapuKayit: {} }, ekler: { emsal: ORNEK } };
  assert.match(ek.html(item), /Emsal bilgileri/);
  assert.equal(duz(ek.raporVerisi(item)).ozet.tahminiDeger, '4.947.000 TL');
  assert.deepEqual(Object.keys(duz(ek.sablonVerisi(item))), ['satirlar', 'ozet']);
  assert.equal(ek.raporVerisi({ id: 'bos', veri: {} }), null, 'emsal girilmemiş belge rapora bir şey eklemez');
});

// ---------------------------------------------------------------------------
// Word eki (src/rapor-ekleri/emsal.js)
// ---------------------------------------------------------------------------
const { default: wordEki, sutunGenislikleri, metinGenisligi } = await import('../src/rapor-ekleri/emsal.js');
const { olusturRapor } = await import('../src/rapor.js');

async function belgeXml(ekler) {
  const buf = await olusturRapor({ dosyaAdi: '2026-ORN-1 x.pdf', raporMetni: 'Takyidat', tapuKayit: {}, mulkiyet: [], bolumler: {}, ekler });
  return new PizZip(buf).file('word/document.xml').asText();
}

test('Word eki: sözleşmedeki ad ve konum', () => {
  assert.equal(wordEki.ad, 'emsal');
  assert.equal(wordEki.konum, 'bolum:emsaller');
});

test('Word eki: tablo sayfaya sığar, başlık tekrarlanır, özet ve paragraf girer', async () => {
  const veri = duz(E.raporVerisiKur(ORNEK));
  const xml = await belgeXml({ emsal: veri });
  for (const t of ['Emsal karşılaştırma tablosu', 'Düzeltme oranları (%)', 'Değer özeti', 'Örnek Mah. A Sk. 1',
    '4.000.000', '38.800', '-%3', 'Kat:\u00A03 · Yaş:\u00A010', 'site içi', '4.947.000 TL (1.000 TL’ye yuvarlanmış)',
    'dört milyon dokuz yüz kırk yedi bin Türk Lirası', 'Konu taşınmaza benzer nitelikte 3 adet emsal']) {
    assert.ok(xml.includes(t), `belgede yok: ${t}`);
  }
  // "Emsaller:" alt başlığı ile tablo arasında "(Uzman tarafından doldurulacaktır.)" yer tutucusu olmamalı
  const arada = xml.slice(xml.indexOf('>Emsaller:<'), xml.indexOf('Emsal karşılaştırma tablosu'));
  assert.ok(arada.length > 0 && !arada.includes('doldurulacaktır'), 'eki olan alt bölüme yer tutucu konmaz');
  // Her tablonun sütunları metin genişliğine (9026 twip) tam oturur ve düzen sabittir
  const tablolar = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g).filter((t) => t.includes('Adres / Konum') || t.includes('>Pazarlık<'));
  assert.equal(tablolar.length, 2);
  for (const t of tablolar) {
    const toplam = [...t.matchAll(/<w:gridCol w:w="(\d+)"/g)].reduce((a, m) => a + Number(m[1]), 0);
    assert.equal(toplam, 9026);
    assert.match(t, /<w:tblLayout w:type="fixed"\/>/);
    assert.match(t, /<w:tblHeader\/>/);
    assert.match(t, /<w:cantSplit\/>/);
    assert.match(t, /<w:sz w:val="17"\/>/, 'gövde 8,5 pt');
  }
});

test('Word eki: düzeltmesiz veride düzeltme tablosu atlanır; geçerli emsal yoksa not düşer', async () => {
  const sade = duz(E.raporVerisiKur({ konuAlan: '100', satirlar: [{ adres: 'A', alan: '100', fiyat: '1.000.000' }] }));
  const xml = await belgeXml({ emsal: sade });
  assert.ok(!xml.includes('Düzeltme oranları'));
  assert.ok(xml.includes('Konu taşınmaza benzer nitelikte 1 adet emsal incelenmiştir. Emsalin birim değeri 10.000 TL/m²'));
  const gecersiz = duz(E.raporVerisiKur({ satirlar: [{ adres: 'yalnız adres' }] }));
  const xml2 = await belgeXml({ emsal: gecersiz });
  assert.ok(xml2.includes('geçerli emsal bulunmadığından birim değer hesaplanmamıştır'));
});

test('Word eki: güvenilmez veri raporu düşürmez; sınırlar ve denetim karakterleri', async () => {
  const y = await import('docx').then((docx) => ({ docx, FONT: 'Calibri', KENARLAR: {}, p: () => 'p', kvTable: () => 'kv' }));
  assert.deepEqual(wordEki.kur(null, y), []);
  assert.deepEqual(wordEki.kur('x', y), []);
  assert.deepEqual(wordEki.kur({ satirlar: 'x' }, y), []);
  assert.deepEqual(wordEki.kur({ satirlar: [null, 5] }, y), []);
  const cok = { satirlar: Array.from({ length: 500 }, (_, i) => ({ no: String(i + 1), adres: 'A\u0001\u0008B', duzeltmeler: 'x' })), ozet: 'x', paragraf: { a: 1 } };
  const xml = await belgeXml({ emsal: cok });
  assert.ok(!/[\u0001\u0008]/.test(xml), 'XML dışı karakterler atılır');
  assert.ok(xml.includes('>AB<'));
  const tablo = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g).find((t) => t.includes('Adres / Konum'));
  assert.equal((tablo.match(/<w:tr[ >]/g) || []).length, 201, 'başlık + en çok 200 satır');
});

/** Emsal tablosunun ızgarası ve gövde hücreleri: [{ metin, punto }] satır satır. */
function tabloCoz(xml, isaret) {
  const tablo = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g).find((t) => t.includes(isaret));
  const izgara = [...tablo.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
  const satirlar = tablo.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g).slice(1).map((tr) => tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g).map((tc) => {
    const run = tc.match(/<w:r>[\s\S]*?<\/w:r>/)[0];   // hücrenin ilk satırı (ikincil not/kat satırı değil)
    return {
      metin: (run.match(/<w:t[^>]*>([^<]*)<\/w:t>/) || [])[1] || '',
      punto: Number((run.match(/<w:sz w:val="(\d+)"/) || [])[1]),
      tcW: Number((tc.match(/<w:tcW [^>]*w:w="(\d+)"/) || [])[1]),
    };
  }));
  return { izgara, satirlar };
}

test('Word eki: büyük alan/fiyat, kuruş ve üç haneli sıra no rakamın ortasından bölünmez', async () => {
  const satirlar = [
    { adres: 'Büyük arsa', nitelik: 'Arsa', alan: '12.345,67', fiyat: '1.250.000.000', tarih: '12.03.2026', kaynak: 'İlan', pazarlik: '-10' },
    { adres: 'Tarla', nitelik: 'Tarla', alan: '123.456,78', fiyat: '987.654.321,99', tarih: '01.02.2026', kaynak: 'Satış', buyukluk: '-12,5' },
    { adres: 'Kuruşlu', nitelik: 'Daire', alan: '100', fiyat: '1.250.000,50', kaynak: 'Beyan' },
  ];
  for (let i = 0; i < 120; i++) satirlar.push({ adres: `Örnek ${i + 1}`, nitelik: 'Daire', alan: '100', fiyat: '4.000.000', pazarlik: '-5' });
  const xml = await belgeXml({ emsal: duz(E.raporVerisiKur({ konuAlan: '100', satirlar })) });
  assert.ok(xml.includes('>987.654.321,99<') && xml.includes('>1.250.000,50<'), 'fiyat kuruşuyla yazılır');
  for (const isaret of ['Adres / Konum', '>Pazarlık<']) {
    const { izgara, satirlar: govde } = tabloCoz(xml, isaret);
    assert.equal(izgara.reduce((a, b) => a + b, 0), 9026, 'tablo metin genişliğine tam oturur');
    let denetlenen = 0;
    for (const r of govde) {
      r.forEach((h, j) => {
        assert.equal(h.tcW, izgara[j], 'hücre genişliği ızgarayla aynı');
        for (const w of h.metin.split(' ')) {
          if (!/^[-+−]?%?[\d.,]*\d[\d.,]*%?$/.test(w)) continue;
          // Hücre iç genişliği = sütun − 120 twip kenar boşluğu
          assert.ok(metinGenisligi(w, h.punto) <= izgara[j] - 120, `"${w}" (${h.punto / 2} pt) ${izgara[j]} twip sütuna sığmaz`);
          denetlenen++;
        }
      });
    }
    assert.ok(denetlenen > 100, isaret);
  }
  // Gerçekçi arsa değerlerinde sayılar 8,5 pt kalır, Adres en az 1300 twip
  const { izgara, satirlar: govde } = tabloCoz(xml, 'Adres / Konum');
  assert.ok(izgara[1] >= 1300, `Adres ${izgara[1]}`);
  assert.equal(govde[1][4].punto, 17);
  assert.equal(govde[102][0].metin, '103');
});

test('Word eki: sütun genişliği hesabı — tipik veride düzen korunur, akıl dışı veride tablo taşmaz', () => {
  const S = [
    { ad: 'No', g: 360, sayi: true }, { ad: 'Adres / Konum', g: 1826, esnek: true, enAz: 1300 }, { ad: 'Nitelik', g: 1000, enAz: 760 },
    { ad: 'Alan (m²)', g: 760, sayi: true }, { ad: 'Fiyat (TL)', g: 1000, sayi: true }, { ad: 'Birim (TL/m²)', g: 860, sayi: true },
    { ad: 'Düzeltme', g: 760, sayi: true }, { ad: 'Düzeltilmiş birim (TL/m²)', g: 900, sayi: true }, { ad: 'Tarih', g: 900, sayi: true }, { ad: 'Kaynak', g: 660 },
  ];
  const satir = (alan, fiyat) => [{ t: '1' }, { t: 'Örnek Mah. Lale Sk. 4' }, { t: 'Daire' }, { t: alan }, { t: fiyat }, { t: '40.000' }, { t: '-%5' }, { t: '38.000', kalin: true }, { t: '12.03.2026' }, { t: 'İlan' }];
  const tipik = sutunGenislikleri(S, [satir('120', '4.250.000'), satir('95,5', '3.900.000')]);
  assert.equal(tipik.sayiPunto, 17);
  assert.equal(tipik.genislikler.reduce((a, b) => a + b, 0), 9026);
  assert.ok(tipik.genislikler[1] > 1600, 'tipik daire verisinde Adres geniş kalır');
  const uc = sutunGenislikleri(S, [satir('1.234.567,89', '12.500.000.000,75')]);
  assert.equal(uc.sayiPunto, 16, 'yer yetmezse önce sayı puntosu küçülür');
  assert.ok(uc.genislikler[1] >= 1300);
  const akilDisi = sutunGenislikleri(S, [satir('99.999.999.999.999,99', '999.999.999.999.999.999.999,99')]);
  assert.equal(akilDisi.genislikler.reduce((a, b) => a + b, 0), 9026, 'tablo sayfadan taşmaz');
  assert.ok(akilDisi.genislikler[1] >= 1300 && akilDisi.sayiPunto === 15);
  assert.ok(akilDisi.genislikler.every((g) => g > 300));
});
