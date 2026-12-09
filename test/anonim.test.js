/**
 * Anonimleştirici: takma ad kuralları ve uçtan uca bir sentetik belge.
 * Sentetik belge bu testte pdf-lib ile çizilir; içindeki adlar UYDURMADIR.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { TakmaAd, kalibaUydur, belirtecler } from '../scripts/anonim/takma-ad.mjs';
import { baslikSinifi, etiketSinifi } from '../scripts/anonim/sozluk.mjs';
import { YAZI_TIPI_DIZINI, GORSEL_YERINE_GRI, pdfYaz } from '../scripts/anonim/yaz.mjs';
import { ogeleriOku } from '../scripts/anonim/oku.mjs';
import { konumKarsilastir, veriMetinleri, kayitVerileri } from '../scripts/anonim/dogrula.mjs';
import { anonimKopyaUret } from '../scripts/anonimlestir.mjs';

// Kopyanın pdf.js 6 ile görülen metni (okuma motorunun gördüğü)
const kopyaMetni = async (bayt) => (await ogeleriOku(bayt)).flat().map((o) => o.str).join('\n');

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

test('takma ad: önceki eşleme yüklenince aynı takma adlar çıkar, yeni değer çakışmaz', () => {
  const ilk = new TakmaAd({ tohum: 'ilk-uretim' });
  ilk.ozgunleriTanit('AHMET ÖRNEKOĞLU 1234567 101/7');
  const ad = ilk.kelimeEsle('ÖRNEKOĞLU');
  const no = ilk.sayiEsle('1234567');
  const ap = ilk.birlesikSayiEsle('101/7');
  const kod = ilk.kodEsle('Ab12Cd34');
  // Dosyaya yazılıp okunmuş gibi (JSON) ve BAŞKA tohumla
  const ikinci = new TakmaAd({ tohum: 'yeniden-uretim' }).yukle(JSON.parse(JSON.stringify(ilk.dokum())));
  assert.equal(ikinci.kelimeEsle('ÖRNEKOĞLU'), ad);
  assert.equal(ikinci.kelimeEsle('Örnekoğlu'), kalibaUydur('Örnekoğlu', ad));
  assert.equal(ikinci.sayiEsle('1234567'), no);
  assert.equal(ikinci.birlesikSayiEsle('101/7'), ap);
  assert.equal(ikinci.kodEsle('Ab12Cd34'), kod);
  // Eşlemede olmayan değer yeni takma ad alır; yüklenenlerle çakışmaz (eşleme birebir kalır)
  const yeni = ikinci.kelimeEsle('DENEMECİOĞLU'.slice(0, 9));
  assert.notEqual(yeni, ad);
  assert.ok(ikinci.kullanilan.has(ad) && ikinci.kullanilan.has(no));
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
  // Sadakat okuma motoruna dayanır: biçim ve kayıtlar aynı, pdf.js 6 öğelerinin hepsi aynı yerde
  assert.equal(s.kopyaCikti.veri.bicim.id, 'webtapu');
  const [serh] = s.kopyaCikti.veri.tasinmazSerhBeyan;
  assert.equal(s.kopyaCikti.veri.tasinmazSerhBeyan.length, 1);
  assert.match(serh.aciklama, /^Satış vaadi vardır\. \(Alacaklı : \p{Lu}\p{Ll}{4} \p{Lu}\p{Ll}{9} \) \(01\.02\.2020 tarih, \d{5} yevmiye\)$/u);
  assert.notEqual(serh.yevmiye, '45678');
  assert.ok(s.sadakat.konum.oge > 10);
  assert.equal(s.sadakat.konum.eslesen, s.sadakat.konum.oge);

  const metin = await kopyaMetni(s.bayt);
  const cikti = veriMetinleri(s.kopyaCikti.veri).join('\n');
  for (const gizli of ['VELİ', 'TESTOĞLU', '123456789', 'DENEMEKÖY', '101/7', 'Ahmet', 'Denemeoğlu',
    '1234567', 'KEMAL', 'DENEMECİ', '12345678901', '45678', 'Ab12Cd34Ef']) {
    assert.ok(!metin.includes(gizli), `kopyada kaldı: ${gizli}`);
    assert.ok(!cikti.includes(gizli), `kopyanın okuma çıktısında kaldı: ${gizli}`);
  }
  for (const kalan of ['Örnekköy', 'Belediyesi', 'Satış vaadi vardır.', '01-02-2020 10:00', 'Beyan', 'Mah.', 'Oğlu', 'Alacaklı']) {
    assert.ok(metin.includes(kalan), `korunması gereken metin yok: ${kalan}`);
  }
});

// --- Konum sadakati: kopya, okuma motoruna özgünle aynı görünmeli -----------
// Özgün yazı tipinde geniş, Liberation Sans'ta dar bir tek harflik koşu ("/")
// ardından bitişik başka bir koşu. Kopya genişliği karakter aralığıyla (Tc)
// kapatsaydı harfin ARDINDA boşluk kalır ve pdf.js "/ ZEMİN//2" okurdu.
function kosu(metin, x, genislikler, bt, { y = 700, boyut = 12 } = {}) {
  const ilerlemeler = [0];
  for (const g of genislikler) ilerlemeler.push(ilerlemeler[ilerlemeler.length - 1] + g);
  return {
    tur: 'metin', bt, matris: [boyut, 0, 0, boyut, x, y], metin, glifSayisi: metin.length, ilerlemeler,
    ofsetler: new Array(metin.length + 1).fill(0), tf: boyut, genislik: ilerlemeler[ilerlemeler.length - 1],
    kalin: false, yaziTipi: 'Ozgun', kip: 0, renk: [0, 0, 0], ca: 1, CA: 1,
  };
}

test('kopya: Tc\'ye sığmayan genişlik yatay ölçekle kapanır, bitişik koşular boşluksuz kalır', async () => {
  // Liberation Sans 12 pt: "/" 3,34 pt; özgünde 4,95 pt (Tc sınırı 0,09 em = 1,08 pt)
  const zemin = 'ZEMİN//2';
  const okunan = {
    sayfaSayisi: 1,
    sayfalar: [{
      no: 1, kutu: [0, 0, 595.28, 841.89], genislik: 595.28, yukseklik: 841.89, donme: 0,
      cizim: [kosu('/', 100, [4.95], 1), kosu(zemin, 104.95, [8.0, 8.0, 3.34, 8.67, 8.67, 3.34, 3.34, 6.67], 2)],
    }],
  };
  const { bayt, tzSayac } = await pdfYaz(okunan);
  assert.ok(tzSayac.adet >= 1, 'yatay ölçek kullanılmalı');
  const ogeler = (await ogeleriOku(bayt)).flat().filter((o) => o.str.trim());
  assert.deepEqual(ogeler.map((o) => o.str), ['/ZEMİN//2']);
  assert.ok(Math.abs(ogeler[0].transform[4] - 100) < 0.01);
});

test('konum karşılaştırması: aynı yer geçer; kayan öğe ve eksik çizgi yakalanır; görsel yerine kutu sayılmaz', () => {
  const oge = (str, x, taban, w) => ({ str, x, y: taban - 9, w, h: 12, boyut: 12, aci: 0, taban });
  const sayfa = (ogeler, ek = {}) => ({
    no: 1, genislik: 595.28, yukseklik: 841.89, ogeler, ustBilgi: [], gurultu: [],
    cizgiler: { yatay: [{ x0: 40, x1: 500, y: 100, k: 0.5 }], dikey: [{ x: 40, y0: 100, y1: 200, k: 0.5 }] },
    dolgular: [], ...ek,
  });
  const ozgun = [sayfa([oge('Beyan', 50, 120, 30), oge('Satış vaadi vardır.', 100, 120, 90)])];
  // Takma ad aynı uzunlukta, aynı yerde: geçer. Yazı tipi farkı y/h'yi oynatır, taban aynı kalır.
  const ayni = [sayfa([{ ...oge('Beyan', 50, 120, 30.4), y: 110.6, h: 11.2 }, oge('Satış vaadi vardır.', 100, 120, 90.8)])];
  assert.deepEqual(konumKarsilastir(ozgun, ayni).sorunlar, []);
  // pdf.js iki koşuyu kopyada ayrı bıraktıysa (birleşme farkı) kayıt kaybolmaz
  const bolunmus = [sayfa([oge('Beyan', 50, 120, 30), oge('Satış', 100, 120, 25), oge('vaadi vardır.', 128, 120, 62)])];
  const b = konumKarsilastir(ozgun, bolunmus);
  assert.deepEqual(b.sorunlar, []);
  assert.equal(b.ozet.birlesme, 1);
  // Kayan öğe, eksik çizgi
  const kayan = [sayfa([oge('Beyan', 50, 120, 30), oge('Satış vaadi vardır.', 104, 120, 90)], {
    cizgiler: { yatay: [{ x0: 40, x1: 500, y: 100, k: 0.5 }], dikey: [] },
  })];
  const k = konumKarsilastir(ozgun, kayan).sorunlar.join('\n');
  assert.match(k, /gövde öğesi kopyada aynı yerde yok/);
  assert.match(k, /dikey çizgiler farklı \(1 eksik, 0 fazla\)/);
  // Logo/karekod yerine çizilen gri kutu fark sayılmaz; başka bir dolgu sayılır
  const gri = '#' + Math.round(GORSEL_YERINE_GRI * 255).toString(16).repeat(3);
  const kutulu = [sayfa(ayni[0].ogeler, { dolgular: [{ x: 700, y: 10, w: 80, h: 30, renk: gri }] })];
  assert.deepEqual(konumKarsilastir(ozgun, kutulu).sorunlar, []);
  const dolgulu = [sayfa(ayni[0].ogeler, { dolgular: [{ x: 40, y: 100, w: 460, h: 20, renk: '#eeeeee' }] })];
  assert.match(konumKarsilastir(ozgun, dolgulu).sorunlar.join(), /dolgular farklı \(0 eksik, 1 fazla\)/);
});

test('denetimler çok kayıtlı okuma çıktısının bütün kayıtlarına bakar', () => {
  const v = (ad) => ({ mulkiyet: [{ malik: ad }], tasinmazSerhBeyan: [], mulkiyetSerhBeyan: [], ipotekler: [] });
  const cikti = { veri: v('BİRİNCİ'), kayitlar: [{ veri: v('BİRİNCİ') }, { veri: v('İKİNCİ') }] };
  assert.deepEqual(kayitVerileri(cikti).map((d) => d.mulkiyet[0].malik), ['BİRİNCİ', 'İKİNCİ']);
  assert.equal(kayitVerileri({ veri: v('TEK') }).length, 1);
  // SIZINTI'nın taradığı çıktı metni ikinci kaydı da içerir
  assert.match(kayitVerileri(cikti).flatMap((d) => veriMetinleri(d)).join(' '), /İKİNCİ/);
});
