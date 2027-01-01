// Kullanıcının belediye sayfasından kopyaladığı metnin ya da PDF'in okunması (public/js/imar-belge.mjs).
// Bütün örnekler yapaydır: yer, parsel, plan ve değerler uydurma; yalnız yaygın sayfa düzenleri taklit edilir.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { metindenCoz, parcalardanCoz, pdfdenCoz } from '../public/js/imar-belge.mjs';

// PDF metin parçaları: satır = y, hücre = x. kelime(): her sözcüğü ayrı parça yazan (eş genişlikli) belge
const hucre = (metin, x, y, h = 7) => [{ metin, x, y, g: metin.length * h * 0.5, h }];
const kelime = (metin, x, y, h = 8) => { let k = x; return metin.split(' ').map((m) => { const p = { metin: m, x: k, y, g: m.length * h * 0.6, h }; k += (m.length + 1) * h * 0.6; return p; }); };
const satirlar = (x, y, ara, ...metinler) => metinler.flatMap((m, i) => hucre(m, x, y - i * ara));
const kosul = ({ taks, kaks, katAdedi, hmax, yapiNizami, onBahce, yanBahce, arkaBahce }) => [taks, kaks, katAdedi, hmax, yapiNizami, onBahce, yanBahce, arkaBahce].join(' | ');

// İki sütunlu e-imar çıktısı: etiket 10/308, değer 109/407; geniş değer 213. Uzun hücre düşeyde ortalıdır.
// \ue081 gibi kodlar: bazı yazı tipleri versal yanındaki parantez, tire ve iki noktayı böyle yazar.
const IKI_SUTUN = [[
  ...hucre('T.C. ÖRNEKKÖY BELEDİYESİ', 230, 820), ...hucre('1- Bu çıktı örnek olarak düzenlenmiştir.', 10, 800),
  ...hucre('Bu Belge ÖRNEKKÖY Belediyesi Resmi Web Sitesinden 1.01.2027 Tarihinde Hazırlanmıştır.', 60, 500),
  ...hucre("Mer'i İmar Planı", 10, 470), ...satirlar(213, 474, 8.2, '- \ue08111.5.2006\ue082 \ue092 (1/1000 Ölçekli) : ÖRNEKKÖY MERKEZ E\ue0885 BÖLGESİ UYGULAMA İMAR PLANI VE', 'PLAN NOTLARI'),
  ...hucre('Plan Fonksiyon', 10, 449), ...hucre('Konut Alanı', 219, 449, 6), ...hucre('.', 10, 433), ...hucre('-', 213, 433),
  ...hucre('\ue010', 260, 419), ...hucre('KADASTRO PARSELİ', 268, 420),
  ...hucre('Tasdik Tarihi', 10, 407), ...hucre('-', 109, 407), ...hucre('Tapu Mahallesi', 308, 407), ...hucre('ÖRNEKTEPE', 407, 407),
  ...hucre('Ölçeği', 10, 392), ...hucre('-', 109, 392), ...hucre('Pafta', 308, 392), ...hucre('12', 407, 392),
  ...hucre('İlçe', 10, 377), ...hucre('ÖRNEKKÖY', 109, 377), ...hucre('Ada/Parsel', 308, 377), ...hucre('101 / 7', 407, 377),
  ...hucre('İdari Mahalle', 10, 361), ...hucre('ÖRNEKLER', 109, 361),
  ...hucre('Parsel Alanı ( )', 308, 349.6), ...hucre('1', 350, 351.8, 5), ...satirlar(407, 361.4, 8.2, '700,25 m² (Bilgisayar ölçüsüdür, kesin', 'alan röleveden sonra belli', 'olur.)'),
  ...hucre('Bina Yüksekliği', 10, 323), ...hucre('Yençok: 15 Kat', 109, 323), ...hucre('Kat Adedi', 308, 323), ...hucre('-', 407, 323),
  ...hucre('Ön Bahçe', 10, 307), ...hucre('min.5m', 109, 307), ...hucre('İnşaat Nizamı', 308, 307), ...hucre('AYRIK', 407, 307),
  ...hucre('Yan Bahçe', 10, 292), ...hucre('min.4m', 109, 292), ...hucre('T.A.K.S.', 308, 292), ...hucre('max TAKS\ue0920.35', 407, 292),
  ...hucre('Arka Bahçe', 10, 276), ...hucre('min.4m', 109, 276), ...hucre('K.A.K.S.', 308, 276), ...hucre('max KAKS\ue0922.07', 407, 276),
  ...hucre('Bina Derinliği', 10, 261), ...hucre('YÖNETMELİK', 109, 261), ...hucre('Kot Alınacak Nokta', 308, 261), ...hucre('Plan Notu', 407, 261),
  ...hucre('Not', 10, 222), ...satirlar(213, 231, 8.2, '\ue088 Parselde tescilli yapı bulunması halinde kurul', 'görüşü alınacaktır.', '\ue088Komşu parselde tescilli yapı bulunduğundan', 'görüş alınmadan uygulama yapılamaz.'),
  ...hucre('KADASTRO PARSEL KONUM BİLGİSİ (3)', 220, 185),
  ...hucre('Projeksiyon', 10, 173), ...hucre('ITRF96, D.O.M\ue09b30°', 213, 173), ...hucre('Coğrafi Koordinat', 10, 142), ...hucre('40°00\'00.000" N 29°0\'00.000" E', 213, 142),
  ...hucre('Ad SOYAD', 470, 120), ...hucre('YALNIZCA BİLGİ AMAÇLIDIR', 90, 110), ...hucre('Örnekköy Belediye Başkanı', 450, 110),
]];
// Aynı düzen; fonksiyon satırının üstünde açıklama, yanında alan; değer "-m"
const IKI_SUTUN_B = [[
  ...hucre('T.C. ÖRNEKEFENDİ BELEDİYESİ', 230, 820), ...hucre('Bu Belge ÖRNEKEFENDİ Belediyesi Resmi Web Sitesinden 1.01.2027 Tarihinde Hazırlanmıştır.', 60, 500),
  ...hucre('YÜRÜRLÜKTEKİ İMAR PLANI', 240, 486), ...hucre('Ölçeği', 10, 470), ...hucre('1/1000', 213, 470),
  ...hucre('Plan Onay Tarihi ve Karar No', 10, 455), ...hucre('-', 213, 455), ...hucre("Mer'i İmar Planı", 10, 440), ...hucre('ÖRNEKEFENDİ UYGULAMA İMAR PLANI', 213, 440),
  ...hucre('Plan Fonksiyon Uyarı (2)', 10, 425), ...hucre('-', 213, 425),
  ...hucre('Plan Fonksiyonu', 10, 405), ...hucre('- Plan notları ve lejantı ektedir.', 213, 410.5), ...hucre('Konut Alanı (399,785 m²)', 213, 399.5),
  ...hucre('Plan Fonksiyon Açıklama', 10, 384), ...hucre('-', 213, 384),
  ...hucre('Bina Yüksekliği', 10, 353), ...hucre('YÖNETMELİK', 109, 353), ...hucre('Kat Adedi', 308, 353), ...hucre('7', 407, 353),
  ...hucre('Ön Bahçe', 10, 338), ...hucre('-m', 109, 338), ...hucre('İnşaat Nizamı', 308, 338), ...hucre('BLOK', 407, 338),
  ...hucre('Yan Bahçe', 10, 322), ...hucre('-m', 109, 322), ...hucre('T.A.K.S.', 308, 322), ...hucre('-', 407, 322),
  ...hucre('Arka Bahçe', 10, 307), ...hucre('-', 109, 307), ...hucre('K.A.K.S (Emsal)', 308, 307), ...hucre('0', 407, 307),
  ...hucre('İlçe', 10, 270), ...hucre('ÖRNEKEFENDİ', 109, 270), ...hucre('Ada/Parsel', 308, 270), ...hucre('101 / 7', 407, 270),
  ...hucre('Tapu Kütüğü', 10, 255), ...hucre('ÖRNEKKAPI', 109, 255), ...hucre('Parsel Alanı (1)', 308, 255), ...hucre('400,15 m² (Tapu alanı değildir! )', 407, 255),
  ...hucre('İdari Mahalle', 10, 225), ...hucre('ÖRNEKKONAK', 213, 225), ...hucre('Kapı No', 10, 210), ...hucre('4/4', 213, 210),
]];
// Başlık satırlı parsel tablosu, iki satıra bölünmüş etiket, iki ölçek bölümü; sözcükler ayrı parça
const KROKI = [[
  ...kelime('Bu belge Örnekköy Belediyesi Resmi Web Sitesinden 01/01/2027 tarihinde online olarak alınmıştır.', 74, 714),
  ...kelime('Parsel Bilgileri', 260, 397), ...kelime('Mahalle', 52, 383), ...kelime('Pafta', 171, 381), ...kelime('Ada', 291, 381), ...kelime('Parsel', 399, 383), ...kelime('Alan *', 514, 381),
  ...kelime('ÖRNEKTEPE', 49, 368), ...kelime('-', 181, 368), ...kelime('101', 291, 368), ...kelime('7', 412, 368), ...kelime('250.00 m²', 507, 369),
  ...kelime('Plan Bilgileri (1/1000)', 242, 350), ...kelime('Plan Adı', 81, 333), ...kelime('ÖRNEKKÖY 1/1000 ÖLÇEKLİ REVİZYON UYGULAMA İMAR PLANI', 130, 333),
  ...kelime('GBM Onay (Tarih/Sayı)', 19, 312), ...kelime('02.06.2010/182/183', 168, 312), ...kelime('BBBM Onay (Tarih/Sayı)', 302, 312), ...kelime('15.07.2010/606', 465, 312),
  ...kelime('Fonksiyon Adı', 57, 294), ...kelime('PARK', 130, 294),
  ...kelime('Fonksiyon Alanına', 38, 279), ...kelime('Giren (%/m²)', 62, 270), ...kelime('%94.91 - 237.27 m²', 135, 273), ...kelime('Fonksiyon Alanına', 326, 279), ...kelime('Girmeyen (%/m²)', 336, 270), ...kelime('%5.09 - 12.73 m²', 418, 273),
  ...kelime('Kat Adedi', 77, 255), ...kelime('Yönetmelik', 187, 255), ...kelime('İnşaat Nizamı', 345, 255), ...kelime('Yönetmelik', 475, 255),
  ...kelime('Taks', 101, 240), ...kelime('Yönetmelik', 187, 240), ...kelime('Ön Bahçe', 369, 240), ...kelime('Yönetmelik', 475, 240),
  ...kelime('Emsal(Kaks)', 67, 225), ...kelime('Yönetmelik', 187, 225), ...kelime('Arka Bahçe', 360, 225), ...kelime('Yönetmelik', 475, 225),
  ...kelime('Bina Yüksekliği', 48, 210), ...kelime('Yönetmelik', 187, 210), ...kelime('Yan Bahçe', 365, 210), ...kelime('Yönetmelik', 475, 210),
  ...kelime('Jeolojik Durum', 53, 114), ...kelime('Mühendislik Problemleri Açısından Önlem Alınabilecek', 130, 120), ...kelime('Alanlar (ÖA-5.1)', 130, 111),
  ...kelime('Plan Bilgileri (1/5000)', 242, 63), ...kelime('* Grafik alanıdır, tapu alanı değildir!', 11, 33), ...kelime('Sayfa 1', 281, 18),
], [
  ...kelime('Plan Adı', 81, 714), ...kelime('Örnekköy Nazım İmar Planı', 130, 714), ...kelime('BBBM Onay (Tarih;Sayı)', 14, 693), ...kelime('16.10.2008/697', 130, 693),
  ...kelime('Fonksiyon Adı', 57, 675), ...kelime('TALİ İŞ MERKEZİ', 130, 675),
]];
// Değerleme formlarındaki imar tablosu: "TAKS / KAKS", "Çekme Mesafesi (Ön)", "Lejant", "1/1.000"
const FORM = [[
  ...hucre('İl / İlçe', 20, 700), ...hucre('Örnekil / Örnekköy', 120, 700), ...hucre('Ada / Parsel', 300, 700), ...hucre('101 / 7', 400, 700),
  ...hucre('Mahalle / Köy Adı', 20, 685), ...hucre('Örnektepe', 120, 685), ...hucre('AT Yüzölçümü (m2)', 300, 685), ...hucre('1.050,00', 400, 685),
  ...hucre('Mevkii', 20, 670), ...hucre('-', 120, 670), ...hucre('Kapı/', 300, 673), ...hucre('Daire No', 300, 664), ...hucre('5/2', 400, 669),
  ...hucre('Kullanım Şekli', 20, 650), ...hucre('Boş durumda', 120, 650),
  ...hucre('Plan Ölçeği', 20, 600), ...hucre('1/1.000', 120, 600), ...hucre('Lejant', 300, 600), ...hucre('Konut + Ticaret', 400, 600),
  ...hucre('Plan Tarihi / Adı', 20, 585), ...hucre('Uygulama İmar Planı', 120, 585),
  ...hucre('İnşaat Nizamı', 20, 570), ...hucre('Ayrık Nizam', 120, 570), ...hucre('Yükseklik', 300, 570), ...hucre('30,50 m', 400, 570),
  ...hucre('TAKS', 20, 555), ...hucre('0-', 120, 555), ...hucre('KAKS', 200, 555), ...hucre('-', 260, 555), ...hucre('Emsal', 300, 555), ...hucre('1.20', 400, 555),
  ...hucre('Çekme Mesafesi', 20, 541), ...hucre('(Ön)', 20, 532), ...hucre('10', 120, 536.5), ...hucre('Çekme Mesafesi (Yan)', 170, 536.5), ...hucre('5-10', 260, 536.5), ...hucre('Çekme Mesafesi (Arka)', 300, 536.5), ...hucre('4', 400, 536.5),
  ...hucre('Terk Var mı?', 20, 515), ...hucre('Hayır', 120, 515),
]];

// E-imar sonuç sayfasında Ctrl+A, Ctrl+C ile kopyalanan metnin düzeni: etiket bir satır, değer alt satır
const KOPYA = `Ana içeriğe geç
İmar Durumu
T.C. ÖRNEKKÖY BELEDİYESİ
Ana Sayfa
Plan Notları
Yazdır
1- Bu çıktı örnek olarak düzenlenmiştir.

Mer'i İmar Planı
- (11.5.2006) : (1/1000 Ölçekli) : ÖRNEKKÖY MERKEZ BÖLGESİ UYGULAMA İMAR PLANI VE PLAN NOTLARI-
Plan Fonksiyon
Konut Alanı
.
-
KADASTRO PARSELİ
EMPTYROW
Ölçeği
-
İlçe
ÖRNEKKÖY
İdari Mahalle
ÖRNEKLER
Tapu Mahallesi
ÖRNEKTEPE
Pafta
12
Ada/Parsel
101 / 7
Harita
Parsel Alanı (1)
700,25 m² (Bilgisayar ölçüsüdür.)
Bina Yüksekliği
Yençok: 15 Kat
Ön Bahçe
min.5m
Yan Bahçe
min.4m
Arka Bahçe
min.4m
Bina Derinliği
YÖNETMELİK
Kat Adedi
-
İnşaat Nizamı
AYRIK
T.A.K.S.
max TAKS:0.35
K.A.K.S.
max KAKS:2.07
Kot Alınacak Nokta
Plan Notu
Not
- Parselde tescilli yapı bulunması halinde kurul görüşü alınacaktır.
-Kat sınırı 15 kattır.
Kısıtlama
KADASTRO PARSEL KONUM BİLGİSİ (3)
Kartezyen Koordinat
SAĞA (Y) = 400000.00m - YUKARI (X) = 4500000.00m
Google Maps
Ad SOYAD
Örnekköy Belediye Başkanı`;

describe('belediye PDF’i: iki sütunlu e-imar düzeni', () => {
  test('koşullar, plan künyesi ve parsel okunur', () => {
    const b = parcalardanCoz(IKI_SUTUN);
    assert.equal(b.belediye, 'Örnekköy Belediyesi');
    assert.equal(b.belgeTarihi, '01-01-2027');
    assert.equal(b.parcalar.length, 1);
    assert.equal(b.parcalar[0].ad, 'Konut Alanı');
    assert.equal(kosul(b.parcalar[0]), '0,35 | 2,07 | 15 |  | AYRIK | 5 | 4 | 4');
    assert.equal(b.plan.ad, 'ÖRNEKKÖY MERKEZ E-5 BÖLGESİ UYGULAMA İMAR PLANI VE PLAN NOTLARI');
    assert.deepEqual([b.plan.olcek, b.plan.onayTarihi], ['1/1000', '11-05-2006']);
    assert.deepEqual([b.parsel.ada, b.parsel.parsel, b.parsel.alan, b.parsel.ilce], ['101', '7', 700.25, 'ÖRNEKKÖY']);
    assert.deepEqual(b.parsel.mahalleler, ['ÖRNEKTEPE', 'ÖRNEKLER']);
    assert.deepEqual(b.konum, { lat: 40, lon: 29 }, 'belgedeki coğrafi koordinat');
  });
  test('hücrede ortalanmış çok satırlı notlar doğru etikete bağlanır ve satırları birleşir', () => {
    assert.deepEqual(parcalardanCoz(IKI_SUTUN).uyarilar, ['Parselde tescilli yapı bulunması halinde kurul görüşü alınacaktır.', 'Komşu parselde tescilli yapı bulunduğundan görüş alınmadan uygulama yapılamaz.']);
  });
  test('kat ile yükseklik karışmaz; yazılmayan değer boş kalır, alan payı hesaplanır', () => {
    const b = parcalardanCoz(IKI_SUTUN_B);
    assert.equal(b.belediye, 'Örnekefendi Belediyesi');
    assert.equal(kosul(b.parcalar[0]), ' |  | 7 | Yönetmeliğe göre | BLOK |  |  | ');
    assert.deepEqual([b.parcalar[0].ad, b.parcalar[0].alan, b.parcalar[0].oran], ['Konut Alanı', 399.79, 0.9991]);
    assert.deepEqual([b.plan.ad, b.plan.olcek, b.plan.onayTarihi], ['ÖRNEKEFENDİ UYGULAMA İMAR PLANI', '1/1000', '']);
    assert.deepEqual(b.parsel.mahalleler, ['ÖRNEKKAPI', 'ÖRNEKKONAK']);
  });
});

describe('belediye PDF’i: imar durum krokisi düzeni', () => {
  test('başlık satırlı parsel tablosu, iki meclis onayı ve fonksiyon payı okunur', () => {
    const b = parcalardanCoz(KROKI);
    assert.deepEqual([b.belediye, b.belgeTarihi], ['Örnekköy Belediyesi', '01-01-2027']);
    assert.deepEqual([b.parsel.ada, b.parsel.parsel, b.parsel.alan, b.parsel.mahalleler], ['101', '7', 250, ['ÖRNEKTEPE']]);
    assert.equal(b.plan.ad, 'ÖRNEKKÖY 1/1000 ÖLÇEKLİ REVİZYON UYGULAMA İMAR PLANI');
    assert.deepEqual([b.plan.olcek, b.plan.onayTarihi, b.plan.kararMetni], ['1/1000', '15-07-2010', 'GBM 02.06.2010/182/183; BBBM 15.07.2010/606']);
    assert.deepEqual([b.parcalar[0].ad, b.parcalar[0].oran, b.parcalar[0].alan], ['PARK', 0.9491, 237.27]);
    assert.equal(kosul(b.parcalar[0]), Array(8).fill('Yönetmeliğe göre').join(' | '));
  });
  test('1/5000 bölümü ana planı ezmez, diğer plan olarak listelenir; jeolojik durum uyarıya düşer', () => {
    const b = parcalardanCoz(KROKI);
    assert.deepEqual(b.plan.diger.map((p) => [p.ad, p.onayTarihi]), [['Örnekköy Nazım İmar Planı', '16-10-2008']]);
    assert.ok(b.uyarilar.includes('Jeolojik durum: Mühendislik Problemleri Açısından Önlem Alınabilecek Alanlar (ÖA-5.1)'), b.uyarilar.join('\n'));
  });
});

describe('değerleme formlarındaki imar tablosu', () => {
  test('birleşik etiketler, yöne göre çekme mesafesi ve binlik noktalı ölçek okunur', () => {
    const b = parcalardanCoz(FORM);
    assert.equal(b.parcalar[0].ad, 'Konut + Ticaret');
    assert.equal(kosul(b.parcalar[0]), ' | 1,20 |  | 30,50 | Ayrık | 10 | 5-10 | 4');
    assert.deepEqual([b.plan.ad, b.plan.olcek], ['Uygulama İmar Planı', '1/1000']);
    assert.deepEqual([b.parsel.ada, b.parsel.parsel, b.parsel.alan, b.parsel.il, b.parsel.ilce, b.parsel.mahalleler[0]], ['101', '7', 1050, 'Örnekil', 'Örnekköy', 'Örnektepe']);
  });
  test('tek hücrede toplanan değerler ayrılır', () => {
    const b = metindenCoz('LEJANT:\tKonut\nTAKS / KAKS\t0,30 / 0,60\nÇEKME MESAFESİ\tÖn: 5 / Yan: 3 / Arka: -\nHMAKS:\t6,50 m\nİnşaat Nizamı\tBitişik Nizam');
    assert.equal(kosul(b.parcalar[0]), '0,30 | 0,60 |  | 6,50 | Bitişik | 5 | 3 | ');
  });
  test('sayı beklenen alana başka hücrenin yazısı girmez', () => {
    const b = metindenCoz('Lejant\tKonut\nTAKS\tTerk Var mı\nKAKS\tbelirtilmemiş alan\nÖn Bahçe\tCadde cephesi\nKat Adedi\tbilinmiyor\nYükseklik\tuygun\nİlçe\tKapı/\nMahalle\tSokak:');
    assert.equal(kosul(b.parcalar[0]), ' |  |  |  |  |  |  | ');
    assert.deepEqual([b.parsel.ilce, b.parsel.mahalleler], ['', []]);
  });
  test('fiilî kullanım plan fonksiyonu sayılmaz; tek etiketle imar belgesi olduğuna karar verilmez', () => {
    assert.throws(() => metindenCoz('Kullanım Şekli\nBoş durumda mesken\nAda\n101\nParsel\n7'), /bulunamadı/);
    assert.throws(() => metindenCoz('Fonksiyon\nSatış müdürlüğü'), /bulunamadı/);
  });
});

describe('kopyalanan metin', () => {
  test('PDF ile aynı değerler çıkar', () => {
    const b = metindenCoz(KOPYA);
    assert.equal(b.belediye, 'Örnekköy Belediyesi');
    assert.equal(b.parcalar[0].ad, 'Konut Alanı');
    assert.equal(kosul(b.parcalar[0]), '0,35 | 2,07 | 15 |  | AYRIK | 5 | 4 | 4');
    assert.deepEqual([b.plan.ad, b.plan.olcek, b.plan.onayTarihi], ['ÖRNEKKÖY MERKEZ BÖLGESİ UYGULAMA İMAR PLANI VE PLAN NOTLARI', '1/1000', '11-05-2006']);
    assert.deepEqual([b.parsel.ada, b.parsel.parsel, b.parsel.alan], ['101', '7', 700.25]);
    assert.deepEqual(b.uyarilar, ['Parselde tescilli yapı bulunması halinde kurul görüşü alınacaktır.', 'Kat sınırı 15 kattır.']);
  });
  test('değeri boş bırakılmış etiket sonrakinin adını değer diye almaz; yinelenen fonksiyon teke iner', () => {
    const b = metindenCoz('T.C. ÖRNEKALTI BELEDİYESİ\nFonksiyon\nKısmen Konut AlanıKısmen Konut Alanı\nÖlçeği\n1/1000\nTapu Mahallesi\nKat Adedi\n-\nBina Yüksekliği\n-\nAda\n101\nParsel\n7\nHesap Alanı\n339,92 m²\nTAKS %\n-\nKAKS (Emlsal) %\n- (-)\nİnşaat Nizamı\n-');
    assert.deepEqual(b.parsel.mahalleler, []);
    assert.deepEqual(b.parcalar.map((p) => p.ad), ['Konut Alanı']);
    assert.ok(b.uyarilar.some((u) => /yalnız bir bölümü/.test(u)));
    assert.equal(kosul(b.parcalar[0]), ' |  |  |  |  |  |  | ');
  });
  test('sekmeli tablo, iki noktalı yazım ve başka etiket adları da tanınır', () => {
    const b = metindenCoz('Ada No\t101\tParsel No\t7\nMahalle: ÖRNEK MAH.\nArazi Kullanımı\tTicaret + Konut\nYapı Düzeni\tBitişik\tMaksimum Kat Adedi\t4\nYapı Yüksekliği\t12.50 m\nEmsal : 1.50\nTAKS\t%40\nÖn Bahçe Mesafesi (m)\t5.00\nPlan Adı\tÖRNEK UİP\tOnay Tarihi\t3.2.2021');
    assert.deepEqual([b.parsel.ada, b.parsel.parsel, b.parsel.mahalleler[0]], ['101', '7', 'ÖRNEK MAH.']);
    assert.equal(b.parcalar[0].ad, 'Ticaret + Konut');
    assert.equal(kosul(b.parcalar[0]), '0,40 | 1,50 | 4 | 12,50 | Bitişik | 5 |  | ');
    assert.deepEqual([b.plan.ad, b.plan.onayTarihi], ['ÖRNEK UİP', '03-02-2021']);
  });
  test('"A-3" kısaltması nizam ve kat olarak açılır; serbest metin değerler korunur', () => {
    const coz = (nizam, ek = '') => metindenCoz(`Fonksiyon\nKonut Alanı\nİnşaat Nizamı\n${nizam}\nTAKS\n-${ek}`).parcalar[0];
    assert.deepEqual([coz('A-3').yapiNizami, coz('A-3').katAdedi], ['Ayrık', '3']);
    assert.deepEqual([coz('BL-5').yapiNizami, coz('BL-5').katAdedi], ['Blok', '5']);
    assert.equal(coz('B-4', '\nKat Adedi\n6').katAdedi, '6', 'açık yazılan kat öncelikli');
    assert.equal(metindenCoz('Fonksiyon\nKonut\nBina Yüksekliği\nSerbest\nArka Bahçe\nH/2').parcalar[0].hmax, 'Serbest');
    assert.equal(metindenCoz('Fonksiyon\nKonut\nBina Yüksekliği\nYençok: 9.50 m\nArka Bahçe\nH/2').parcalar[0].arkaBahce, 'H/2');
    assert.equal(metindenCoz('Fonksiyon\nKonut\nBina Yüksekliği\nYençok: 9.50 m\nArka Bahçe\nH/2').parcalar[0].hmax, '9,50');
  });
  test('birden çok fonksiyon alanlarına göre paylarıyla gelir', () => {
    const b = metindenCoz('Plan Fonksiyonu\n- Uygulama İmar Planı genel plan notları ve lejantı ektedir.\nYol (100,000 m²)\nKonut Alanı (300,000 m²)\nParsel Alanı\n400,00 m²\nKat Adedi\n4');
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.alan, p.oran]), [['Yol', 100, 0.25], ['Konut Alanı', 300, 0.75]]);
  });
});

describe('belgedeki koordinat', () => {
  const k = (x) => metindenCoz(`Fonksiyon\nKonut\nKat Adedi\n4\nCoğrafi Koordinat\n${x}`).konum;
  test('derece-dakika-saniye ve ondalık yazım okunur', () => {
    assert.deepEqual(k('40°57\'58.164" N 29°3\'42.248" E'), { lat: 40.966157, lon: 29.061736 });
    assert.deepEqual(k('40.966157 , 29.061736'), { lat: 40.966157, lon: 29.061736 });
  });
  test('Türkiye dışına düşen ya da bozuk koordinat alınmaz', () => {
    for (const x of ['-', '4537238.87 421018.08', '12.5, 3.1', '40°']) assert.equal(k(x), null, x);
  });
});

describe('yanlış değer yazmama (bağımsız denetim bulguları)', () => {
  const oku = (m) => kosul(metindenCoz(m).parcalar[0]);
  test('başlık satırlı tabloda değer kendi sütununa gider, başlıkta tanınmayan sütun kaydırmaz', () => {
    assert.equal(oku('TAKS\tKAKS\n0.40\t1.20\nKat Adedi\tYükseklik\n4\t12.50'), '0,40 | 1,20 | 4 | 12,50 |  |  |  | ');
    assert.equal(oku('TAKS\tEmsal Türü\tKAKS\n0.40\tnet\t1.20'), '0,40 | 1,20 |  |  |  |  |  | ');
    const b = metindenCoz('Ada\tParsel\n205\t3\nTAKS\tKAKS\n0.40\t1.20');
    assert.deepEqual([b.parsel.ada, b.parsel.parsel], ['205', '3'], 'yanlış parsel engeli çalışabilsin');
  });
  test('boş etiketten sonra gelen "TAKS: 0.35" önceki etiketin değeri sayılmaz', () => {
    assert.equal(oku('Kat Adedi:\nTAKS: 0.35\nKAKS: 1.05'), '0,35 | 1,05 |  |  |  |  |  | ');
    assert.equal(oku('TAKS\n0.30\nÖn Bahçe\nKAKS: 1.50'), '0,30 | 1,50 |  |  |  |  |  | ');
    assert.equal(oku('Yükseklik\nKAKS: 1.50\nTAKS\n0.30'), '0,30 | 1,50 |  |  |  |  |  | ');
    const p = parcalardanCoz([[...hucre('Kat Adedi', 10, 100), ...hucre('TAKS: 0.35', 109, 100), ...hucre('Ön Bahçe', 10, 80), ...hucre('5', 109, 80)]]);
    assert.equal(kosul(p.parcalar[0]), '0,35 |  |  |  |  | 5 |  | ');
  });
  test('düz yazıdaki sayı yükseklik olmaz', () => {
    assert.equal(oku('Yükseklik\nPlan notlarının 7. maddesine göre\nTAKS\n0.30').split(' | ')[3], 'Plan notuna bakınız');
    assert.equal(oku('Yükseklik:\nParsel Cephesi: 18.50 m\nTAKS\n0.30').split(' | ')[3], '');
  });
  test('birleşik kat ifadesi eksik okunmaz', () => {
    const kat = (x) => { const p = metindenCoz(`Yükseklik\n${x}\nTAKS\n0.30`).parcalar[0]; return [p.katAdedi, p.hmax]; };
    assert.deepEqual(kat('Yençok: Z+4 Kat'), ['Z+4 Kat', '']);
    assert.deepEqual(kat('9.50 m (3 kat) - 12.50 m (4 kat)'), ['9.50 m (3 kat) - 12.50 m (4 kat)', '']);
    assert.deepEqual(kat('Yençok: 2.5 Kat'), ['2,5', '']);
    assert.deepEqual(kat('15.50 m (5 Kat)'), ['5', '15,50']);
  });
  test('emsal yüzde sanılmaz, baştaki nokta düşmez', () => {
    assert.equal(oku('KAKS (Emsal) %\n2.07\nTAKS\n.40'), '0,40 | 2,07 |  |  |  |  |  | ');
    assert.equal(oku('TAKS %\n35\nKAKS %\n105'), '0,35 | 1,05 |  |  |  |  |  | ');
  });
  test('tek satır koşul yalnız en büyük paylı fonksiyona yazılır', () => {
    const b = metindenCoz('Plan Fonksiyonu\nYol (100,000 m²)\nKonut Alanı (300,000 m²)\nTAKS\n0.40\nKAKS\n1.20\nKat Adedi\n4');
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks, p.katAdedi]), [['Yol', '', '', ''], ['Konut Alanı', '0,40', '1,20', '4']]);
  });
  test('çok satırlı koşul tablosunda her fonksiyon kendi değerini alır (metin ve PDF)', () => {
    const beklenen = [['Ticaret Alanı', '0,60', '2,40', '6'], ['Konut Alanı', '0,40', '1,20', '4']];
    const al = (b) => b.parcalar.map((p) => [p.ad, p.taks, p.kaks, p.katAdedi]);
    assert.deepEqual(al(metindenCoz('Fonksiyon\tTAKS\tKAKS\tKat Adedi\nTicaret Alanı\t0.60\t2.40\t6\nKonut Alanı\t0.40\t1.20\t4')), beklenen);
    const satir = (y, h) => h.flatMap((m, i) => hucre(m, 10 + i * 120, y));
    assert.deepEqual(al(parcalardanCoz([[...satir(100, ['Fonksiyon', 'TAKS', 'KAKS', 'Kat Adedi']), ...satir(86, ['Ticaret Alanı', '0.60', '2.40', '6']), ...satir(72, ['Konut Alanı', '0.40', '1.20', '4'])]])), beklenen);
  });
  test('koşul satırı birden çok ama fonksiyonla eşleşmiyorsa bu söylenir', () => {
    const b = metindenCoz('TAKS\tKAKS\n0.60\t2.40\n0.40\t1.20');
    assert.deepEqual([b.parcalar[0].taks, b.parcalar[0].kaks], ['0,60', '2,40']);
    assert.ok(b.uyarilar.some((u) => /birden çok/.test(u)), b.uyarilar.join('|'));
  });
  test('tanınmayan satırlar fonksiyon, sayfa altı yazıları kısıt olmaz', () => {
    const b = metindenCoz('Plan Fonksiyonu\tKonut Alanı\nYapı Sınıfı\t3-B\nParsel Cephesi\t18 m\nTAKS\t0.40\nAçıklama\tİmar yolundan cephe alır.\nKişisel Verileri Koruma Politikası\nİzinsiz kopyalanması yasaktır');
    assert.deepEqual(b.parcalar.map((p) => p.ad), ['Konut Alanı']);
    assert.deepEqual(b.uyarilar, ['İmar yolundan cephe alır.']);
    assert.deepEqual(metindenCoz('Plan Fonksiyonu\nKonut Alanı\nTicaret Alanı\nTAKS\n0.40').parcalar.map((p) => p.ad), ['Konut Alanı', 'Ticaret Alanı']);
  });
  test('iki nokta ayrı hücredeyse de okunur', () => {
    assert.equal(oku('TAKS\t:\t0.40\nKAKS\t:\t1.20'), '0,40 | 1,20 |  |  |  |  |  | ');
    assert.equal(kosul(parcalardanCoz([[...hucre('TAKS', 10, 100), ...hucre(':', 60, 100), ...hucre('0.40', 80, 100), ...hucre('KAKS', 10, 85), ...hucre(':', 60, 85), ...hucre('1.20', 80, 85)]]).parcalar[0]), '0,40 | 1,20 |  |  |  |  |  | ');
  });
});

describe('yanlış değer yazmama (ikinci denetim)', () => {
  const sat = (...l) => l.map((x) => x.join('\t')).join('\n');
  test('düz etiket/değer çıktısı tablo sanılmaz: koşullar düşmez, tanınmayan satır fonksiyon olmaz', () => {
    const b = metindenCoz(sat(['Plan Fonksiyonu', 'Konut Alanı'], ['Yapı Sınıfı', '3-B'], ['İnşaat Nizamı', 'Ayrık'], ['Cephe Hattı', 'Kuzey'], ['TAKS', '0.40'], ['KAKS', '1.20'], ['Kat Adedi', '4']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks, p.katAdedi, p.yapiNizami]), [['Konut Alanı', '0,40', '1,20', '4', 'Ayrık']]);
  });
  test('tablonun altına tek yazılan koşul kaybolmaz', () => {
    const b = metindenCoz(sat(['Plan Fonksiyonu', 'TAKS', 'KAKS'], ['Konut Alanı', '0.40', '1.20'], ['Ticaret Alanı', '0.60', '2.40'], ['Kat Adedi', '4'], ['Ön Bahçe', '5 m']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks, p.katAdedi, p.onBahce]), [['Konut Alanı', '0,40', '1,20', '4', '5'], ['Ticaret Alanı', '0,60', '2,40', '', '']]);
  });
  test('"etiket değer etiket değer" satırı başlık sayılmaz', () => {
    const b = metindenCoz(sat(['Plan Fonksiyonu', 'Konut Alanı', 'İnşaat Nizamı', 'Ayrık'], ['Yapı Sınıfı', '3-B', 'Cephe Hattı', 'Kuzey'], ['TAKS', '0.40', 'KAKS', '1.20']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks, p.yapiNizami]), [['Konut Alanı', '0,40', '1,20', 'Ayrık']]);
    const c = metindenCoz(sat(['İlçe', 'OSMANGAZİ', 'Mahalle', 'DEMİRTAŞ'], ['Bina Yaşı', 'yeni', 'Cephe', 'Kuzey'], ['Plan Fonksiyonu', 'Konut Alanı', 'TAKS', '0.40']));
    assert.equal(c.parsel.ilce, 'OSMANGAZİ'); assert.deepEqual(c.parsel.mahalleler, ['DEMİRTAŞ']);
  });
  test('başlığında tanınmayan sütun çok olan tablo yine tablodur', () => {
    const b = metindenCoz(sat(['Sıra', 'Plan Fonksiyonu', 'TAKS', 'Bilgi'], ['bir', 'Konut Alanı', '0.40', 'yok'], ['iki', 'Ticaret Alanı', '0.60', 'yok']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks]), [['Konut Alanı', '0,40'], ['Ticaret Alanı', '0,60']]);
  });
  test('tabloda başka parsel de varsa yalnız belgedeki parselin satırları okunur ve bu söylenir', () => {
    const m = sat(['Ada', 'Parsel', 'Fonksiyon', 'TAKS', 'KAKS'], ['101', '7', 'Konut Alanı', '0.40', '1.20'], ['101', '8', 'Ticaret Alanı', '0.60', '2.40']);
    const b = metindenCoz(m);
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks]), [['Konut Alanı', '0,40', '1,20']]);
    assert.match(b.uyarilar.join(' '), /başka parsel/i);
    const c = metindenCoz(m, { ada: '101', parsel: '8' });
    assert.deepEqual([c.parsel.ada, c.parsel.parsel, c.parcalar.map((p) => p.ad)], ['101', '8', ['Ticaret Alanı']]);
    // Aranan parsel yoksa sonuç değişmez: uyumsuzluğu çağıran söyler
    assert.equal(metindenCoz(m, { ada: '5', parsel: '5' }).parsel.parsel, '7');
    // Birleşik hücre: boş ada/parsel bir önceki parselin devamıdır
    const d = metindenCoz(sat(['Ada', 'Parsel', 'Fonksiyon', 'TAKS'], ['101', '7', 'Konut Alanı', '0.40'], ['', '', 'Ticaret Alanı', '0.60'], ['101', '8', 'Park Alanı', '-']));
    assert.deepEqual(d.parcalar.map((p) => p.ad), ['Konut Alanı', 'Ticaret Alanı']);
  });
  test('değeriyle aynı satırdaki ya da altındaki tanınmayan etiket, kullanım sözü içerse de fonksiyon olmaz', () => {
    for (const m of ['Plan Fonksiyonu\tKonut Alanı\nYol Cephesi\t12 m\nBina Taban Alanı\t120 m²\nTAKS\t0.40', 'Plan Fonksiyonu\nKonut Alanı\nYol Cephesi\n12 m\nBina Taban Alanı\n120\nTAKS\n0.40']) {
      assert.deepEqual(metindenCoz(m).parcalar.map((p) => [p.ad, p.taks]), [['Konut Alanı', '0,40']], m);
    }
  });
  test('PDF tablosunda boş hücre değeri başka kullanıma kaydırmaz', () => {
    const satir = (y, h) => h.flatMap((m, i) => (m ? hucre(m, 10 + i * 120, y) : []));
    const b = parcalardanCoz([[...satir(100, ['Fonksiyon', 'TAKS', 'KAKS']), ...satir(86, ['Konut Alanı', '', '1.20']), ...satir(72, ['Ticaret Alanı', '0.60', '2.40'])]]);
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks]), [['Konut Alanı', '', '1,20'], ['Ticaret Alanı', '', '2,40']]);
    assert.match(b.uyarilar.join(' '), /boş hücre/);
  });
  test('PDF’te satırı sarılan fonksiyon ve nizam tablo sanılmaz', () => {
    const b = parcalardanCoz([[...hucre('Plan Fonksiyonu', 10, 100), ...hucre('Konut Dışı Kentsel', 213, 100), ...hucre('Çalışma Alanı', 213, 90), ...hucre('İnşaat Nizamı', 10, 70), ...hucre('Ayrık', 213, 70), ...hucre('Yönetmeliğe göre', 213, 60), ...hucre('TAKS', 10, 40), ...hucre('0.40', 213, 40)]]);
    assert.equal(b.parcalar[0].taks, '0,40'); assert.equal(b.parcalar[0].yapiNizami, 'Ayrık');
  });
  test('tabloda koşulu "-" olan kullanım önce gelse de değer kendi kullanımına gider', () => {
    const b = metindenCoz(sat(['Fonksiyon', 'TAKS', 'KAKS'], ['Park Alanı', '-', '-'], ['Konut Alanı', '0.40', '1.20']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks]), [['Park Alanı', '', ''], ['Konut Alanı', '0,40', '1,20']]);
  });
  test('tablodaki alan sütunu kullanımın alanıdır, parsel alanı sanılmaz; tek yazan koşul en büyük kullanımındır', () => {
    const b = metindenCoz(sat(['Parsel Alanı', '400,00 m²'], ['Fonksiyon', 'Alan', 'TAKS'], ['Yol', '100', '-'], ['Konut Alanı', '300', '0.40'], ['Kat Adedi', '4']));
    assert.equal(b.parsel.alan, 400);
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.alan, p.oran, p.taks, p.katAdedi]), [['Yol', 100, 0.25, '', ''], ['Konut Alanı', 300, 0.75, '0,40', '4']]);
    assert.equal(metindenCoz(sat(['Fonksiyon', 'Alan', 'TAKS'], ['Yol', '100', '-'], ['Konut Alanı', '300', '0.40'])).parsel.alan, null);
    const c = metindenCoz(sat(['Fonksiyon', 'Alan'], ['Yol', '100'], ['Konut Alanı', '300'], ['TAKS', '0.40']));
    assert.deepEqual(c.parcalar.map((p) => [p.ad, p.oran, p.taks]), [['Yol', 0.25, ''], ['Konut Alanı', 0.75, '0,40']]);
  });
  test('etiketin altındaki iki sütunlu liste (kullanım ve alanı) atılmaz', () => {
    const b = metindenCoz('Plan Fonksiyonu\nKonut Alanı\t300 m²\nYol\t100 m²\nTAKS\n0.40');
    assert.deepEqual(b.parcalar.map((p) => p.ad), ['Konut Alanı', 'Yol']); assert.equal(b.parcalar[0].taks, '0,40');
  });
  test('PDF’te etiketin altında sarılan iki satır, tablo satırı sanılmaz', () => {
    const b = parcalardanCoz([[...hucre('Plan Fonksiyonu', 10, 100), ...hucre('İnşaat Nizamı', 213, 100), ...hucre('TAKS', 400, 100), ...hucre('Konut Dışı Kentsel', 10, 88), ...hucre('Çalışma Alanı', 10, 78), ...hucre('Ayrık', 213, 88), ...hucre('Yönetmeliğe göre', 213, 78), ...hucre('0.40', 400, 88)]]);
    assert.equal(b.parcalar[0].taks, '0,40'); assert.ok(!b.parcalar.some((p) => p.yapiNizami === 'Yönetmeliğe göre'), JSON.stringify(b.parcalar));
  });
  test('birleşik "TAKS/KAKS" sütunu da satır satır okunur', () => {
    const b = metindenCoz(sat(['Fonksiyon', 'TAKS/KAKS'], ['Konut Alanı', '0.40/1.20'], ['Ticaret Alanı', '0.60/2.40']));
    assert.deepEqual(b.parcalar.map((p) => [p.ad, p.taks, p.kaks]), [['Konut Alanı', '0,40', '1,20'], ['Ticaret Alanı', '0,60', '2,40']]);
  });
  test('notun sonraki satırlarındaki kısıtlar atılmaz, sayfa altı yazıları girmez', () => {
    const b = metindenCoz('Plan Fonksiyonu\nKonut Alanı\nTAKS\n0.40\nAçıklama\nKöşe kotu yoldan alınacaktır.\nParsel üzerinden enerji nakil hattı geçmektedir.\nParselin bir kısmı yola terk edilecektir.\nYazdır\nKişisel Verileri Koruma Politikası gereği çerez kullanılmaktadır.\nİletişim formu yola çıkmadan önce doldurulmalıdır.');
    assert.deepEqual(b.uyarilar, ['Köşe kotu yoldan alınacaktır.', 'Parsel üzerinden enerji nakil hattı geçmektedir.', 'Parselin bir kısmı yola terk edilecektir.']);
  });
});

describe('okunamayan girdi', () => {
  test('imar bilgisi olmayan metin anlaşılır hata verir', () => {
    for (const x of ['', '   ', 'merhaba', 'TAPU KAYIT BİLGİSİ\nAda/Parsel: 101/7\nİl/İlçe: ÖRNEK/ÖRNEK\nAT Yüzölçüm(m2): 700'])
      assert.throws(() => metindenCoz(x), /imar durumu bilgisi bulunamadı/i, JSON.stringify(x));
  });
  test('taranmış (metinsiz) PDF ayrı anlatılır', () => {
    assert.throws(() => parcalardanCoz([[], []]), /okunabilir metin yok/);
  });
  test('sonuç çıkmamış arama sayfası değer uydurmaz', () => {
    assert.throws(() => metindenCoz('T.C. ÖRNEK BELEDİYESİ\nAdres Bilgileri\nAda/Parsel\nMahalle\nSeçiniz\nSokak\nSeçiniz\nKapı No\nSeçiniz'), /bulunamadı/i);
  });
  test('çok uzun metin sınırlanır ve çabuk biter', () => {
    const t = Date.now();
    assert.throws(() => metindenCoz('Ön Bahçe '.repeat(60000)), /bulunamadı/i);
    assert.ok(Date.now() - t < 1500);
  });
});

describe('PDF açma', () => {
  const sahte = (sayfalar, hata) => ({ getDocument: () => ({ promise: hata ? Promise.reject(hata) : Promise.resolve({
    numPages: sayfalar.length, getPage: async (n) => ({ getTextContent: async () => ({ items: sayfalar[n - 1] }) }),
  }), destroy: async () => {} }) });
  const parca = (str, x, y, width = str.length * 4) => ({ str, width, transform: [7, 0, 0, 7, x, y] });
  test('pdf.js parçaları okunur', async () => {
    const b = await pdfdenCoz(new Uint8Array(4), sahte([[parca('Fonksiyon', 10, 100), parca('Konut Alanı', 110, 100), parca('Kat Adedi', 10, 85), parca('4', 110, 85)]]));
    assert.deepEqual([b.parcalar[0].ad, b.parcalar[0].katAdedi], ['Konut Alanı', '4']);
  });
  test('parolalı ve bozuk PDF için ne yapılacağı söylenir', async () => {
    await assert.rejects(pdfdenCoz(new Uint8Array(4), sahte([], Object.assign(new Error('x'), { name: 'PasswordException' }))), /parola/i);
    await assert.rejects(pdfdenCoz(new Uint8Array(4), sahte([], new Error('bozuk'))), /açılamadı/i);
  });
});
