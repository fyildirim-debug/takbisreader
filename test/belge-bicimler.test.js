// Web Tapu ve Garanti dışındaki biçimler (UYAP icra sorgusu, TOKİ ve VGM kurum
// raporları), biçim algılama ve çok kayıtlı PDF bölme. Pdf katmanının
// çıktısıyla aynı yapıda SENTETİK sayfalar kurulur; bütün ad, numara ve
// değerler uydurmadır, gerçek belge kullanılmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belgeCoz } from '../src/belge/index.js';
import { bicimSec } from '../src/belge/bicim.js';
import { kayitlaraBol, KAYIT_SINIRI } from '../src/belge/coklu.js';
import {
  asciiDuzelt, tarihYevmiye, sebepTarihYevmiye, payKesir, trSayi, borcTL, bolu, etiketDegerOku,
} from '../src/belge/etiketli.js';
import { anahtarDegerAyir } from '../src/belge/kurum.js';

const oge = (str, x, y, boyut = 7) =>
  ({ str, x, y, w: str.length * 0.5 * boyut, h: boyut * 0.95, boyut, aci: 0, taban: y + boyut * 0.75 });
const sayfa = (no, genislik = 842, yukseklik = 595) =>
  ({ no, genislik, yukseklik, ogeler: [], ustBilgi: [], gurultu: [], cizgiler: { yatay: [], dikey: [] }, dolgular: [] });

/** Çizgili tablo: satirlar [{ h, hucreler: [metin | [satır…]], tekHucre? }] */
function tablo(s, { x0, y0, genislikler, satirlar, boyut = 7, satirH = 8.1 }) {
  const xs = [x0];
  for (const g of genislikler) xs.push(xs[xs.length - 1] + g);
  const x1 = xs[xs.length - 1];
  let y = y0;
  s.cizgiler.yatay.push({ x0, x1, y, k: 0.5 });
  for (const r of satirlar) {
    const y1 = y + r.h;
    for (const x of (r.tekHucre ? [x0, x1] : xs)) s.cizgiler.dikey.push({ x, y0: y, y1, k: 0.5 });
    s.cizgiler.yatay.push({ x0, x1, y: y1, k: 0.5 });
    r.hucreler.forEach((h, j) => {
      const metinler = Array.isArray(h) ? h : (h ? [h] : []);
      metinler.forEach((t, k) => s.ogeler.push(oge(t, xs[j] + 2, y + 1.5 + k * satirH, boyut)));
    });
    y = y1;
  }
  return y;
}

// "Etiket : değer" satırı (UYAP düzeni: etiket, ayrı iki nokta, değer)
function etiketSatiri(s, y, ciftler) {
  for (const [ex, etiket, deger, dy = 0] of ciftler) {
    s.ogeler.push(oge(etiket, ex, y), oge(':', ex + 80, y));
    if (deger) s.ogeler.push(oge(deger, ex + 95, y + dy));
  }
}

// ---------------------------------------------------------------------------
// UYAP
// ---------------------------------------------------------------------------
const UZUN = 'İcrai Haciz : Örnek 1. İcra Dairesi nin 01/02/2025 tarih 2025/100 sayılı Haciz Yazısı sayılı yazıları';
const UZUN2 = 'ile 1000.00 TL bedel ile Alacaklı : Örnek Yapı Malzemeleri Ticaret Limited Şirketi lehine';

function uyapBelgesi({ toplam = 3 } = {}) {
  const s = sayfa(1);
  s.ogeler.push(oge('Dosya No / Türü :', 36, 23), oge('2025/1 - Talimat Dosyası', 109, 23), oge('T.C.', 412, 23, 10));
  s.ogeler.push(oge('Bu rapor bilgi amaçlıdır. UYAP raporu ile Gerçek', 646, 22));
  s.ogeler.push(oge('Sorgulayan Kişi', 36, 37, 6), oge(':', 89, 37, 6), oge('11111 - ICRMDR', 109, 37, 6));
  s.ogeler.push(oge('Örnek İcra Dairesi', 380, 39, 10));
  s.ogeler.push(oge('Sorgu Tarihi', 36, 46, 6), oge(':', 89, 46, 6), oge('26/12/2025 15:27', 109, 46, 6));
  s.ogeler.push(oge('TAŞINMAZA AİT TAPU KAYDI', 367, 66, 8));
  etiketSatiri(s, 81, [[35, 'Kayıt Durum', 'Aktif'], [248, 'İl / İlçe', 'ÖRNEKİL / ÖRNEKİLÇE'], [526, 'Arsa Pay/Payda', '120 / 9000']]);
  // Jasper değer alanını 1,5 pt yukarı kaydırır: yine de kendi etiketiyle eşleşmeli
  etiketSatiri(s, 89, [[35, 'Zemin Tipi', 'BagimsizBolum'], [248, 'Mahalle / Köy', 'MERKEZ'], [526, 'Bağ.Böl. Nitelik', 'MESKEN', -1.5]]);
  etiketSatiri(s, 97, [[35, 'Zemin No', '100200300'], [248, 'Mevkii', ''], [526, 'Ana Taş. Nitelik', 'ARSA']]);
  etiketSatiri(s, 105, [[35, 'Cilt No / Sayfa No', '10 / 930'], [248, 'Ada / Parsel', '101 / 5'], [526, 'Yüzölçüm', '0,00']]);
  etiketSatiri(s, 113, [[35, 'Kurum Adı', 'Örnek'], [248, 'Blok/Kat/Giriş-BBNo', '- / 2 / - / 7'], [526, 'Ana Taş. Yüzölçüm', '4.677,06']]);
  s.ogeler.push(oge('MÜLKİYET BİLGİLERİ', 382, 131, 8));
  let y = tablo(s, {
    x0: 31, y0: 178, genislikler: [20, 70, 290, 90, 90, 51, 60, 69, 40],
    satirlar: [
      { h: 10, tekHucre: true, hucreler: ['TAŞINMAZA AİT HİSSELER'] },
      { h: 10, hucreler: ['Sıra', 'Sistem No', 'Malik', 'Tesis Sebebi - Tarih - Yev.', 'Terkin Seb. -Tarih - Yev.', 'Hisse Tipi', 'His. Pay / Payda', 'İştirak No', 'Durum'] },
      { h: 16, hucreler: ['1', '500000001', ['ÖRNEK KİŞİ : BABA Oğlu', 'KN:00000000000(SN:42)'], 'Satış-14/11/2022-5151', '', 'Musterek', '1 / 1', '0', 'Aktif'] },
    ],
  });
  y = tablo(s, {
    x0: 31, y0: y + 10, genislikler: [20, 48, 81, 341, 119, 85, 85],
    satirlar: [
      { h: 10, tekHucre: true, hucreler: [`Şerh Sayısı :2, Beyan Sayısı:1, İrtifak Sayısı:0, DMH Sayısı: 0, TOPLAM ŞERH/BEYAN/İRTİFAK/DMH SAYISI: ${toplam}`] },
      { h: 10, tekHucre: true, hucreler: ['ŞERH / BEYAN / İRTİFAK BİLGİLERİ'] },
      { h: 10, hucreler: ['Sıra', 'Ş/B/İ', 'Bölüm', 'Açıklama', 'Lehtar/lar', 'Tesis Tar-Yev.', 'Terkin-Tar.-Yev.'] },
      { h: 10, hucreler: ['1', 'Beyan', 'Taşınmaz Üzerinde', 'Yönetim Planı : 20/08/2019', '', '29/08/2019 - 32345', ''] },
      // Kırpılmış hücre: iki satır hücreyi doldurur, cümle "lehine" ile yarım kalır
      { h: 16.5, hucreler: ['2', 'Serh', 'Hisse Üzerinde', [UZUN, UZUN2], '', '13/12/2024 - 77003', ''] },
      { h: 16.5, hucreler: ['3', 'Serh', 'Rehin Üzerinde', ['777 - 01/01/2022 rehinine ait, İİK 150/c Md. Gereği İpoteğin paraya', 'çevrilmesi için takibe geçilmiştir.'], '', '15/05/2025 - 29964', ''] },
    ],
  });
  tablo(s, {
    x0: 31, y0: y + 10, genislikler: [130, 50, 90, 51, 50, 39, 59, 41, 39, 70, 43, 56, 62],
    satirlar: [
      { h: 10, tekHucre: true, hucreler: ['İpotek Sayısı: 1, Rehin Sayısı: 0'] },
      { h: 10, tekHucre: true, hucreler: ['İPOTEK BİLGİSİ'] },
      { h: 10, hucreler: ['Alacaklı', 'Müşterek mi?', 'Açıklama', 'Kredi Tipi', 'Şartlar', 'Der. / Sıra', 'Rehin Tipi', 'Durum', 'SDF Hakkı', 'Tesis tarih - Yevmiye', 'Süre', 'Borç', 'Faiz'] },
      { h: 17, hucreler: [['ÖRNEK BANKASI A.Ş.', 'VKN:0000000000(SN:31),'], 'Hayır', '', 'DigerKredi', '', '1 / 0', 'Ipotek', 'Aktif', 'Yok', '01/01/2022 - 777', 'F.B.K', '5000.00000', '% 22 DEĞİŞKEN'] },
    ],
  });
  s.gurultu.push({ ...oge('Sayfa 1 / 1', 408, 572), neden: 'altlik' });
  return { sayfaSayisi: 1, sayfalar: [s] };
}

test('UYAP: biçim, üst bilgi ve çizgisiz "Etiket : değer" tapu kaydı', () => {
  const { veri } = belgeCoz(uyapBelgesi());
  assert.equal(veri.bicim.id, 'uyap-icra');
  assert.equal(veri.bicim.ad, 'UYAP icra TAKBİS sorgusu');
  // Ortadaki "T.C." ve sağdaki uyarı metni değere karışmaz
  assert.deepEqual(veri.ustBilgi, {
    belgeTarihi: '26-12-2025 15:27', icraDairesi: 'Örnek İcra Dairesi', dosyaNo: '2025/1 - Talimat Dosyası', sorgulayan: '11111 - ICRMDR',
  });
  assert.deepEqual(veri.tapuKayit, {
    zeminTipi: 'Bağımsız Bölüm', ilIlce: 'ÖRNEKİL/ÖRNEKİLÇE', kurumAdi: 'Örnek', mahalleKoy: 'MERKEZ', mevkii: '',
    ciltSayfaNo: '10/930', kayitDurum: 'Aktif', adaParsel: '101/5', atYuzolcum: '4677.06', bbNitelik: 'MESKEN',
    blokKatGiris: '/2//7', arsaPayPayda: '120/9000', anaTasinmazNitelik: 'ARSA', zeminNo: '100200300',
  });
  assert.equal(veri.kaynak.tapuKayit.adaParsel[0].s, 1);
});

test('UYAP: hisseler, Bölüm sütunuyla ayrılan şerh/beyan, rehine bağlı şerh ve ipotek', () => {
  const { veri } = belgeCoz(uyapBelgesi());
  assert.equal(veri.mulkiyet.length, 1);
  const m = veri.mulkiyet[0];
  assert.deepEqual([m.sn, m.malik, m.adSoyad, m.babaAdi, m.hisse, m.edinmeSebebi, m.edinmeTarihi, m.edinmeYevmiye, m.sistemNo],
    ['42', 'ÖRNEK KİŞİ : BABA Oğlu KN:00000000000', 'ÖRNEK KİŞİ', 'BABA Oğlu', '1/1', 'Satış', '14-11-2022', '5151', '500000001']);
  assert.equal(m.elBirligiNo, undefined, 'İştirak No 0 el birliği değildir');

  assert.equal(veri.tasinmazSerhBeyan.length, 1);
  assert.equal(veri.tasinmazSerhBeyan[0].aciklama, 'Yönetim Planı : 20/08/2019 (29.08.2019 tarih, 32345 yevmiye)');
  assert.equal(veri.mulkiyetSerhBeyan.length, 1);
  const h = veri.mulkiyetSerhBeyan[0];
  assert.deepEqual([h.tur, h.tarih, h.yevmiye], ['Şerh', '13-12-2024', '77003']);

  assert.equal(veri.ipotekler.length, 1);
  const ip = veri.ipotekler[0];
  assert.deepEqual(
    [ip.rehinTuru, ip.alacakli, ip.musterek, ip.borc, ip.faiz, ip.dereceSira, ip.sure, ip.tarih, ip.yevmiye],
    ['İpotek', 'ÖRNEK BANKASI A.Ş. VKN:0000000000', 'Hayır', '5000.00 TL', '%22 DEĞİŞKEN', '1/0', 'F.B.K.', '01-01-2022', '777'],
  );
  // "777 - 01/01/2022 rehinine ait" satırı o ipoteğe bağlanır (Web Tapu'daki "Rehine Ait Şerh")
  assert.equal(ip.rehinSerh.length, 1);
  assert.match(ip.rehinSerh[0].aciklama, /^777 - 01\/01\/2022 rehinine ait, İİK 150\/c/);
  assert.equal(ip.hisse, null);
});

test('UYAP: kırpılmış hücre ve belgenin yazdığı sayıyla okunan sayının farkı öz denetime düşer', () => {
  const { veri } = belgeCoz(uyapBelgesi({ toplam: 4 }));
  assert.equal(veri.denetim.durum, 'kismi');
  const kesik = veri.denetim.uyarilar.find((u) => u.kod === 'kesik-hucre');
  assert.ok(kesik, JSON.stringify(veri.denetim.uyarilar));
  assert.match(kesik.mesaj, /sıra 2\)/);
  const fark = veri.denetim.uyarilar.find((u) => u.kod === 'beyan-farki');
  assert.ok(fark);
  assert.match(fark.mesaj, /belgede 4 kayıt yazıyor, 3 kayıt okundu/);

  // Sayılar tutuyorsa yalnızca kırpılmış hücre uyarısı kalır
  const tutan = belgeCoz(uyapBelgesi({ toplam: 3 })).veri;
  assert.deepEqual(tutan.denetim.uyarilar.map((u) => u.kod), ['kesik-hucre']);
});

// ---------------------------------------------------------------------------
// Biçim algılama
// ---------------------------------------------------------------------------
test('algılama: "TAŞINMAZA AİT TAPU KAYDI" tek başına hiçbir biçime puan vermez', () => {
  const s = sayfa(1);
  for (const [i, t] of ['TAŞINMAZA AİT TAPU KAYDI', 'Zemin Tipi', 'Zemin No', 'Ada / Parsel', 'MÜLKİYET BİLGİLERİ'].entries()) {
    s.ogeler.push(oge(t, 40, 60 + i * 20, 8));
  }
  s.ogeler.push(oge('Bu belge bir TAKBİS çıktısına benzer; ama hiçbir biçimin ayırt edici başlıkları yoktur.', 40, 300, 8));
  const { bicim, guven } = bicimSec({ sayfalar: [s] });
  assert.equal(bicim.id, 'bilinmiyor');
  assert.ok(guven < 0.5, String(guven));
  const { veri } = belgeCoz({ sayfaSayisi: 1, sayfalar: [s] });
  assert.equal(veri.denetim.uyarilar[0].kod, 'bicim-bilinmiyor');
  assert.match(veri.denetim.uyarilar[0].mesaj, /UYAP icra sorgusu, TOKİ ya da VGM/);
});

test('algılama: her biçim kendi zorunlu çapalarıyla; tek çapa yetmez', () => {
  const belge = (satirlar) => {
    const s = sayfa(1);
    satirlar.forEach((t, i) => s.ogeler.push(oge(t, 40, 40 + i * 14, 8)));
    s.ogeler.push(oge('Bu satır yalnızca metin katmanı yeterli olsun diye eklenmiş, anlamsız bir dolgu cümlesidir.', 40, 400, 8));
    return { sayfalar: [s] };
  };
  const id = (satirlar) => bicimSec(belge(satirlar)).bicim.id;
  assert.equal(id(['Sorgulayan Kişi :', 'Sorgu Tarihi : 01/01/2025', 'TOPLAM ŞERH/BEYAN/İRTİFAK/DMH SAYISI: 3']), 'uyap-icra');
  assert.equal(id(['Sorgulayan Kişi :']), 'bilinmiyor');
  assert.equal(id(['HİSSE BİLGİSİ', 'Takbis Sorgu Zamanı: 04/09/2025 3.19 PM', 'Taşınmaz Durumu']), 'kurum-toki');
  // Garanti/Web Tapu'daki "İpoteğin Konulduğu Hisse Bilgisi" TOKİ'nin "HİSSE BİLGİSİ" sayılmaz
  assert.equal(id(['İpoteğin Konulduğu Hisse Bilgisi', 'Takbis Sorgu Zamanı: 04/09/2025 3.19 PM']), 'bilinmiyor');
  assert.equal(id(['Bu belge Örnek Kurumca 01/01/2025 tarihli TAKBİS verileri kullanılarak üretilmiştir.',
    'Taşınmaz Üzerindeki Şerh/Beyan/İrtifak Bilgileri', 'Mülkiyet Bilgileri']), 'kurum-vgm');
  assert.equal(id(['Raporlayan', 'Tarih / Saat', 'Başvuru No', 'TAŞINMAZA AİT TAPU KAYDI']), 'banka-garanti');
  // Web Tapu'da da "Başvuru No" geçer; tek başına Garanti yapmaz
  assert.equal(id(['Makbuz No', 'Dekont No', 'Başvuru No', 'TAŞINMAZA AİT TAPU KAYDI']), 'bilinmiyor');
  // Bankanın imzası var ama TAKBİS içeriği yok (başka bir banka raporu)
  assert.equal(id(['Raporlayan', 'Tarih / Saat', 'Başvuru No', 'EKSPERTİZ RAPORU']), 'bilinmiyor');
});

test('algılama: biçime özgü olmayan ortak metinler başka şablonu tanıtmaz (EDAŞ portalı, UYAP araç sorgusu)', () => {
  const belge = (satirlar) => {
    const s = sayfa(1);
    satirlar.forEach((t, i) => s.ogeler.push(oge(t, 40, 40 + i * 14, 8)));
    s.ogeler.push(oge('Bu satır yalnızca metin katmanı yeterli olsun diye eklenmiş, anlamsız bir dolgu cümlesidir.', 40, 400, 8));
    return { sayfaSayisi: 1, sayfalar: [s] };
  };
  // EDAŞ kurum portalı: VGM ile ortak altlık notu ve genel "MÜLKİYET BİLGİLERİ"; VGM'nin
  // kendi şerh/beyan bölümü ("Taşınmaz Üzerindeki …") yok
  const edas = belge(['Taşınmaz Tip', 'Ada/Parsel', 'TAŞINMAZ ŞERH/BEYAN/İRTİFAK', 'MÜLKİYET BİLGİLERİ', 'TÜZEL KİŞİ',
    'Bu belge "TAKBİS" verileri kullanılarak üretilmiştir. İhtilaf halinde tapu kütükleri esas alınır']);
  // UYAP'ın TAKBİS dışı bir sorgusu: üst bilgi ve kırmızı uyarı aynı, TAKBİS bölümü yok
  const arac = belge(['Dosya No / Türü : 2025/1 - Talimat Dosyası', 'Sorgulayan Kişi : 11111 - ICRMDR', 'Sorgu Tarihi : 26/12/2025 15:27',
    'Bu rapor bilgi amaçlıdır. UYAP raporu ile Gerçek', 'EGM ARAÇ SORGU SONUCU', 'Plaka Marka Model']);
  for (const b of [edas, arac]) {
    const { bicim, guven } = bicimSec(b);
    assert.equal(bicim.id, 'bilinmiyor');
    assert.ok(guven < 0.5);
    const { veri } = belgeCoz(b);
    assert.deepEqual(veri.denetim.uyarilar.map((u) => u.kod), ['bicim-bilinmiyor']);
    assert.equal(veri.denetim.durum, 'bos');
  }
  // UYAP üst bilgisine TAKBİS bölümü eklenince UYAP TAKBİS sorgusudur
  const takbis = belge(['Sorgulayan Kişi : 11111 - ICRMDR', 'Sorgu Tarihi : 26/12/2025 15:27', 'TAŞINMAZA AİT TAPU KAYDI']);
  assert.equal(bicimSec(takbis).bicim.id, 'uyap-icra');
});

// ---------------------------------------------------------------------------
// TOKİ ve VGM
// ---------------------------------------------------------------------------
function tokiSayfasi(no, { ada, rehin = false }) {
  const s = sayfa(no, 595, 942);
  s.ogeler.push(oge('T.C.', 112, 43, 14), oge('TOPLU KONUT İDARESİ BAŞKANLIĞI', 112, 59, 14));
  tablo(s, { x0: 20, y0: 108, genislikler: [555], boyut: 8, satirlar: [{ h: 15, hucreler: ['TAŞINMAZA AİT TAPU KAYDI'] }] });
  const sol = [['Zemin Tipi', 'AnaTasinmaz'], ['Zemin No', '64000001'], ['İl / İlçe', 'ÖRNEKİL / ÖRNEKİLÇE'], ['Kurum Adı', 'Örnek'],
    ['Mahalle / Köy Adı', 'MERKEZ'], ['Mevkii', 'ÖRNEKMEVKİ'], ['Cilt / Sayfa No', '12 / 1095']];
  sol.forEach(([e, d], i) => s.ogeler.push(oge(e, 22, 130 + i * 15, 8), oge(':', 132, 130 + i * 15, 8), oge(d, 135, 130 + i * 15, 8)));
  const sag = [['Ada / Parsel', `${ada} / 20`], ['Arsa Alanı', '3138.29'], ['Nitelik', 'TARLA'], ['Taşınmaz Durumu', 'Aktif']];
  sag.forEach(([e, d], i) => s.ogeler.push(oge(e, 288, 130 + i * 15, 8), oge(':', 392, 130 + i * 15, 8), oge(d, 395, 130 + i * 15, 8)));
  let y = tablo(s, {
    x0: 22, y0: 272, genislikler: [133, 71, 64, 50, 60, 60, 115], boyut: 8, satirH: 9.2,
    satirlar: [
      { h: 20, tekHucre: true, hucreler: ['HİSSE BİLGİSİ'] },
      { h: 20, hucreler: ['Ad', 'Hisse Pay / Payda', 'Edinme Tarihi', 'İştirak No', 'Hisse Tipi', 'Yevmiye No', 'Edinme Şekli'] },
      { h: 20, hucreler: [['(SN:111) ÖRNEK KİŞİ :', 'BABA Oğlu KN:00000000000'], '21.000 / 128.000', '12/12/2014', '', 'Paylı Mülkiyet', '5951', 'Satış'] },
      { h: 20, hucreler: [['(SN:112) DİĞER KİŞİ :', 'BABA Kızı KN:00000000001'], ['107.000 /', '1920.000'], '05/08/2021', ['995179', '37'], 'Elbirliği', '18206', 'İntikal'] },
    ],
  });
  for (const b of ['ŞERH BİLGİSİ --', 'BEYAN BİLGİSİ --', 'İRTİFAK BİLGİSİ --']) {
    y = tablo(s, { x0: 22, y0: y + 3, genislikler: [553], boyut: 8, satirlar: [{ h: 20, hucreler: [b] }] });
  }
  if (rehin) {
    y = tablo(s, {
      x0: 22, y0: y + 4, genislikler: [134, 100, 80, 70, 169], boyut: 8, satirH: 9.2,
      satirlar: [
        { h: 20, tekHucre: true, hucreler: ['REHİN BİLGİSİ'] },
        { h: 20, hucreler: ['Yevmiye No', 'Yevmiye Tarihi', 'Cümle', 'Miktar', 'Derece'] },
        { h: 20, hucreler: ['2540', '31/01/2024', ['Faiz Oranı', 'Değişkendir.'], '5000000 TL', ''] },
        { h: 20, tekHucre: true, hucreler: ['Alacaklılar'] },
        { h: 20, tekHucre: true, hucreler: ['(SN:99) ÖRNEK KREDİ KOOPERATİFİ VKN:0000000000'] },
      ],
    });
  } else {
    tablo(s, { x0: 22, y0: y + 3, genislikler: [553], boyut: 8, satirlar: [{ h: 20, hucreler: ['REHİN BİLGİSİ --'] }] });
  }
  s.gurultu.push({ ...oge('Takbis Sorgu Zamanı:', 381, 914, 8), neden: 'altlik' }, { ...oge('04/09/2025 3.19 PM', 475, 914, 8), neden: 'altlik' });
  return s;
}

test('TOKİ: kayıt başına sayfa; ondalıklı pay, bölünmüş iştirak no, rehin ve alacaklısı', () => {
  const sonuc = belgeCoz({ sayfaSayisi: 2, sayfalar: [tokiSayfasi(1, { ada: 304 }), tokiSayfasi(2, { ada: 306, rehin: true })] });
  assert.equal(sonuc.kayitlar.length, 2);
  assert.deepEqual(sonuc.kayitlar.map((k) => k.sayfaAraligi), [[1, 1], [2, 2]]);
  const [a, b] = sonuc.kayitlar.map((k) => k.veri);
  assert.equal(a.bicim.id, 'kurum-toki');
  assert.deepEqual(a.ustBilgi, { kurum: 'TOPLU KONUT İDARESİ BAŞKANLIĞI', belgeTarihi: '04-09-2025 15:19' });
  assert.deepEqual(a.tapuKayit, {
    zeminTipi: 'Ana Taşınmaz', ilIlce: 'ÖRNEKİL/ÖRNEKİLÇE', kurumAdi: 'Örnek', mahalleKoy: 'MERKEZ', mevkii: 'ÖRNEKMEVKİ',
    ciltSayfaNo: '12/1095', kayitDurum: 'Aktif', adaParsel: '304/20', atYuzolcum: '3138.29', anaTasinmazNitelik: 'TARLA', zeminNo: '64000001',
  });
  assert.deepEqual(a.mulkiyet.map((m) => [m.sn, m.adSoyad, m.babaAdi, m.hisse, m.edinmeTarihi, m.edinmeYevmiye, m.edinmeSebebi, m.elBirligiNo]), [
    ['111', 'ÖRNEK KİŞİ', 'BABA Oğlu', '21/128', '12-12-2014', '5951', 'Satış', undefined],
    ['112', 'DİĞER KİŞİ', 'BABA Kızı', '107/1920', '05-08-2021', '18206', 'İntikal', '99517937'],
  ]);
  assert.equal(a.ipotekler.length, 0);
  assert.equal(b.tapuKayit.adaParsel, '306/20');
  assert.equal(b.ipotekler.length, 1);
  const ip = b.ipotekler[0];
  assert.deepEqual([ip.alacakli, ip.borc, ip.faiz, ip.tarih, ip.yevmiye], ['ÖRNEK KREDİ KOOPERATİFİ VKN:0000000000', '5000000.00 TL', 'Faiz Oranı Değişkendir.', '31-01-2024', '2540']);
  assert.deepEqual(a.denetim, { durum: 'tam', uyarilar: [] });
});

// VGM: aynı sayfada iki kayıt; etiketler iki satıra bölünmüş; hisseye bağlı şerh satırı
function vgmKaydi(s, y0, { ada, ikinciMalik = false }) {
  s.ogeler.push(oge('TAŞINMAZA AİT TAPU KAYDI', 72, y0, 12));
  // Sağdaki gri not başlıktan biraz yukarıda başlar: kayıt sınırı notun üstünde olmalı
  s.ogeler.push(oge('Bu belge Örnek Genel Müdürlüğünce 28/04/2025 tarihli TAKBİS verileri kullanılarak üretilmiştir.', 267, y0 - 4, 5));
  s.ogeler.push(oge('Bu belge 28.04.2025 tarihinde, saat 15:34\'da ÖRNEK KULLANICI tarafından oluşturulmuştur.', 375, y0 + 2, 5));
  const y = y0 + 15;
  s.cizgiler.yatay.push({ x0: 71, x1: 552, y, k: 0.7 }, { x0: 71, x1: 552, y: y + 110, k: 0.7 });
  s.cizgiler.dikey.push({ x: 71, y0: y, y1: y + 110, k: 0.7 }, { x: 552, y0: y, y1: y + 110, k: 0.7 });
  const sol = [['Zemin Tipi', 'Ana Taşınmaz'], ['Zemin No', '16000001'], ['İl/ilçe', 'ÖRNEKİL/ÖRNEKİLÇE'], ['Mahalle', 'MERKEZ']];
  sol.forEach(([e, d], i) => s.ogeler.push(oge(e, 74, y + 4 + i * 15), oge(':', 112, y + 4 + i * 15), oge(d, 117, y + 4 + i * 15)));
  // iki satırlık etiketler
  s.ogeler.push(oge('Cilt/Sayfa', 74, y + 64), oge('No', 74, y + 72), oge(':', 112, y + 68), oge('2/175', 117, y + 68));
  s.ogeler.push(oge('Ada/Parsel', 304, y + 4), oge(':', 362, y + 3, 11), oge(`${ada}/3`, 367, y + 3, 11));
  s.ogeler.push(oge('Yüzölçümü', 304, y + 19), oge(':', 362, y + 18, 11), oge('539 m2', 367, y + 18, 11));
  s.ogeler.push(oge('Ana Taşınmazın', 304, y + 30), oge('Niteliği', 304, y + 38), oge(':', 362, y + 34), oge('ARSA', 367, y + 34));
  s.ogeler.push(oge('Mülkiyet Bilgileri', 71, y + 113, 10));
  const satirlar = [
    { h: 17, hucreler: ['Adı/Soyadı/Ünvan', 'TC Kimlik/Vergi No', ['Ana Adı-', 'Baba Adı'], 'Hisse Oranı', ['Arsa Payı Hisse', 'Miktarı'], 'Edinme Şekli', 'Edinme Tarihi', 'Yevmiye No'] },
    { h: 25, hucreler: [['ÖRNEK VAKFI'], '1000000001', '/', '1/2', '270 m2', ['Satış', 'Açıklama: Tip=Musterek'], '16/12/2021', '64393'] },
    // hisseye bağlı beyan: sütun çizgisiz, tür sol başta, açıklama satır boyu
    { h: 18, tekHucre: true, hucreler: ['Beyan', '', 'Şablon=Örnek Şablon, Cümle=ÖRNEK BELEDİYESİNE İMAR BORCU VARDIR., Malik/Lehtar=(SN:3) ÖRNEK BELEDİYESİ'] },
  ];
  if (ikinciMalik) {
    satirlar.push({ h: 25, hucreler: [['DİĞER', 'ŞİRKETİ'], '1000000002', '/', '1/2', '98,73 m2', 'Satış', '25/01/2024', '5069'] });
  }
  let yy = tablo(s, { x0: 71, y0: y + 126, genislikler: [134, 57, 36, 42, 48, 88, 41, 35], satirlar });
  s.ogeler.push(oge('Taşınmaz Üzerindeki Şerh/Beyan/İrtifak Bilgileri', 71, yy + 2, 10));
  yy = tablo(s, {
    x0: 71, y0: yy + 14, genislikler: [24, 35, 422],
    satirlar: [
      { h: 17, hucreler: [['İşlem', 'Türü'], ['İşlem', 'Tarihi'], 'Açıklama'] },
      { h: 18, hucreler: ['Beyan', '', ['Şablon=Örnek Şablon, Cümle=ÖRNEK BELEDİYESİNE İMAR BORCU VARDIR.,', 'Malik/Lehtar=(SN:3) ÖRNEK BELEDİYESİ']] },
      { h: 18, hucreler: ['Şerh', '31/10/2024', 'Şablon=İhtiyati Tedbir, Cümle=İhtiyati Tedbir: ÖRNEK MAHKEMESİ, Başlama Tarihi=31.10.2024 00:00:00, Bitiş Tarihi=01.01.3000 00:00:00'] },
    ],
  });
  s.ogeler.push(oge('Muhdesatlar (Ağaç, Konut, Müştemilat, Dalyan Ve Voli Mahali, Diğer)', 71, yy + 2, 10));
  return tablo(s, { x0: 71, y0: yy + 14, genislikler: [53, 94, 66, 150, 118], satirlar: [{ h: 10, hucreler: ['Türü', 'Açıklama', 'Tanım', 'Yevmiye Tarihi', 'Yevmiye No'] }] });
}

test('VGM: aynı sayfadaki iki kayıt ayrılır; anahtar=değer açıklama ve hisseye bağlı tekrar', () => {
  const s = sayfa(1, 595, 842);
  s.ogeler.push(oge('EK:4 VAKIF TAŞINMAZLARI TAPU KAYIT ÖRNEKLERİ', 70, 40, 12));
  const son = vgmKaydi(s, 70, { ada: 6504 });
  vgmKaydi(s, son + 40, { ada: 6505, ikinciMalik: true });
  const sonuc = belgeCoz({ sayfaSayisi: 1, sayfalar: [s] });
  assert.equal(sonuc.kayitlar.length, 2);
  assert.deepEqual(sonuc.kayitlar.map((k) => k.sayfaAraligi), [[1, 1], [1, 1]]);
  const [a, b] = sonuc.kayitlar.map((k) => k.veri);
  assert.equal(a.bicim.id, 'kurum-vgm');
  // Kayıt sınırı başlığın üstündeki gri notun da üstünde: ikinci kaydın üst bilgisi kendi notundan
  assert.deepEqual(b.ustBilgi, {
    veriTarihi: '28-04-2025', belgeTarihi: '28-04-2025 15:34', kaydiOlusturan: 'ÖRNEK KULLANICI ( Vakıflar Genel Müdürlüğü )',
  });
  assert.equal(a.tapuKayit.adaParsel, '6504/3');
  assert.equal(b.tapuKayit.adaParsel, '6505/3');
  assert.deepEqual(
    [a.tapuKayit.zeminTipi, a.tapuKayit.ciltSayfaNo, a.tapuKayit.atYuzolcum, a.tapuKayit.anaTasinmazNitelik],
    ['Ana Taşınmaz', '2/175', '539', 'ARSA'],
  );
  assert.equal(a.mulkiyet.length, 1);
  assert.deepEqual(
    [a.mulkiyet[0].malik, a.mulkiyet[0].hisse, a.mulkiyet[0].metrekare, a.mulkiyet[0].edinmeSebebi, a.mulkiyet[0].edinmeTarihi],
    ['ÖRNEK VAKFI VKN:1000000001', '1/2', '270', 'Satış', '16-12-2021'],
  );
  assert.equal(b.mulkiyet.length, 2, 'hisseye bağlı beyan satırı malik sayılmaz');
  assert.equal(b.mulkiyet[1].metrekare, '98.73');
  // Taşınmaz tablosundaki kayıtlar; hisse altındaki aynı beyan ikinci kez sayılmaz, hissesi eklenir
  assert.deepEqual(a.tasinmazSerhBeyan.map((e) => [e.tur, e.sablon, e.aciklama]), [
    ['Beyan', 'Örnek Şablon', 'ÖRNEK BELEDİYESİNE İMAR BORCU VARDIR.'],
    ['Şerh', 'İhtiyati Tedbir', 'İhtiyati Tedbir: ÖRNEK MAHKEMESİ (31.10.2024 tarih)'],
  ]);
  // '(SN:…)' öneki atılır (Web Tapu gibi; veri sözleşmesi)
  assert.equal(a.tasinmazSerhBeyan[0].lehtar, 'ÖRNEK BELEDİYESİ');
  assert.equal(a.tasinmazSerhBeyan[0].kisitliMalik, 'ÖRNEK VAKFI');
  assert.equal(a.mulkiyetSerhBeyan.length, 0);
  // VGM yevmiye vermez: öz denetim bunu saklamaz
  assert.equal(a.denetim.durum, 'kismi');
  assert.ok(a.denetim.uyarilar.some((u) => u.kod === 'eksik-alan' && u.bolum === 'tasinmazSerh'));
});

// ---------------------------------------------------------------------------
// Karışık biçimli ve çok kayıtlı PDF
// ---------------------------------------------------------------------------
test('karışık PDF: TOKİ sayfası, UYAP sorgusu ve iki VGM kaydı — her kayıt kendi biçimiyle', () => {
  const uyap = uyapBelgesi().sayfalar[0];
  const vgm = sayfa(3, 595, 842);
  vgmKaydi(vgm, vgmKaydi(vgm, 70, { ada: 6504 }) + 40, { ada: 6505, ikinciMalik: true });
  const sonuc = belgeCoz({ sayfaSayisi: 3, sayfalar: [tokiSayfasi(1, { ada: 304 }), { ...uyap, no: 2 }, vgm] });
  assert.deepEqual(sonuc.kayitlar.map((k) => [k.veri.bicim.id, ...k.sayfaAraligi]),
    [['kurum-toki', 1, 1], ['uyap-icra', 2, 2], ['kurum-vgm', 3, 3], ['kurum-vgm', 3, 3]]);
  const [toki, u, v1, v2] = sonuc.kayitlar.map((k) => k.veri);
  assert.equal(toki.tapuKayit.adaParsel, '304/20');
  assert.equal(u.tapuKayit.adaParsel, '101/5');
  assert.equal(u.ipotekler.length, 1);
  assert.deepEqual([v1.tapuKayit.adaParsel, v2.tapuKayit.adaParsel], ['6504/3', '6505/3']);
  // UYAP kaydının kaynak kutuları bütün belgenin 2. sayfasında
  assert.equal(u.kaynak.tapuKayit.adaParsel[0].s, 2);
});

test('çok kayıtlı PDF: tanınmayan kayıt "bilinmiyor" olur, tanınanlar okunur; hiçbiri tanınmazsa tek kayıt', () => {
  // İkinci kayıt yalnızca "TAŞINMAZA AİT TAPU KAYDI" başlığı taşıyan tanınmayan bir şablon
  const yabanci = sayfa(2, 595, 942);
  for (const [i, t] of ['TAŞINMAZA AİT TAPU KAYDI', 'TAŞINMAZ NO', 'ADA / PARSEL', 'EKLENTİ BİLGİLERİ'].entries()) yabanci.ogeler.push(oge(t, 40, 60 + i * 20, 8));
  yabanci.ogeler.push(oge('Bu bilgiler bir sorgulama sistemi aracılığıyla üretilmiş, örnek amaçlı bir dolgu metnidir.', 40, 200, 8));
  const sonuc = belgeCoz({ sayfaSayisi: 2, sayfalar: [tokiSayfasi(1, { ada: 304 }), yabanci] });
  assert.deepEqual(sonuc.kayitlar.map((k) => k.veri.bicim.id), ['kurum-toki', 'bilinmiyor']);
  assert.equal(sonuc.kayitlar[0].veri.tapuKayit.adaParsel, '304/20');
  const yabanciVeri = sonuc.kayitlar[1].veri;
  assert.equal(yabanciVeri.denetim.durum, 'bos');
  assert.deepEqual(yabanciVeri.denetim.uyarilar.map((u) => u.kod), ['bicim-bilinmiyor']);
  // İki tanınmayan kayıt: bölme bir tahmin olurdu, belge tek parça ve tek uyarıyla döner
  const iki = belgeCoz({ sayfaSayisi: 2, sayfalar: [{ ...yabanci, no: 1 }, yabanci] });
  assert.equal(iki.kayitlar, undefined);
  assert.equal(iki.veri.bicim.id, 'bilinmiyor');
});

test(`kayıt sınırı: bir PDF'ten en çok ${KAYIT_SINIRI} kayıt kurulur, fazlası sayılır ve söylenir`, () => {
  const sayfalar = Array.from({ length: KAYIT_SINIRI + 3 }, (_, i) => tokiSayfasi(i + 1, { ada: 300 + i }));
  const sonuc = belgeCoz({ sayfaSayisi: sayfalar.length, sayfalar });
  assert.equal(sonuc.kayitlar.length, KAYIT_SINIRI);
  assert.equal(sonuc.okunmayanKayit, 3);
  assert.deepEqual(sonuc.kayitlar[KAYIT_SINIRI - 1].sayfaAraligi, [KAYIT_SINIRI, KAYIT_SINIRI]);
  for (const k of [sonuc.kayitlar[0], sonuc.kayitlar[KAYIT_SINIRI - 1]]) {
    assert.equal(k.veri.denetim.durum, 'kismi', 'kayıt tam okundu ama dosyanın kalanı okunmadı');
    const u = k.veri.denetim.uyarilar.find((x) => x.kod === 'kayit-siniri');
    assert.match(u.mesaj, new RegExp(`${KAYIT_SINIRI + 3} tapu kaydı var; ilk ${KAYIT_SINIRI} kayıt okundu, kalan 3 kayıt`));
  }
  // Bölücünün kendisi: sınır parametresi, toplam sınırdan önceki kayıt sayısıdır
  const b = kayitlaraBol({ sayfalar: sayfalar.slice(0, 5) }, undefined, { sinir: 2 });
  assert.deepEqual([b.kayitlar.length, b.toplam], [2, 5]);
});

test('dönük kaydedilmiş sayfa: neden ve çaresi söylenir; yalnızca onu kapsayan kayda', () => {
  // Yan çevrilip kaydedilmiş sayfada pdf.js katmanı metni 90° dönük görür ve filigran sayar
  const donuk = sayfa(2, 595, 842);
  for (let i = 0; i < 20; i++) donuk.gurultu.push({ ...oge(`Dönük satır ${i} örnek metin`, 300, 40 + i * 30), aci: -90, neden: 'filigran' });
  const tek = belgeCoz({ sayfaSayisi: 1, sayfalar: [{ ...donuk, no: 1 }] });
  assert.deepEqual(tek.veri.denetim.uyarilar.map((u) => u.kod), ['bicim-bilinmiyor', 'sayfa-donuk']);
  assert.match(tek.veri.denetim.uyarilar[1].mesaj, /^Belgenin sayfaları yan ya da ters dönük kaydedilmiş/);
  // İki TOKİ kaydı arasında dönük sayfa: önceki kaydın aralığına düşer, yalnızca o uyarılır
  const sonuc = belgeCoz({ sayfaSayisi: 3, sayfalar: [tokiSayfasi(1, { ada: 304 }), donuk, tokiSayfasi(3, { ada: 306 })] });
  assert.deepEqual(sonuc.kayitlar.map((k) => k.sayfaAraligi), [[1, 2], [3, 3]]);
  assert.deepEqual(sonuc.kayitlar.map((k) => k.veri.denetim.uyarilar.map((u) => u.kod)), [['sayfa-donuk'], []]);
  assert.match(sonuc.kayitlar[0].veri.denetim.uyarilar[0].mesaj, /^Belgenin 2\. sayfası yan ya da ters dönük/);
  // Olağan filigran (çapraz "BİLGİ AMAÇLIDIR", ~35°) dönük sayfa değildir
  const filigranli = tokiSayfasi(1, { ada: 304 });
  filigranli.gurultu.push({ ...oge('BİLGİ AMAÇLIDIR BİLGİ AMAÇLIDIR', 100, 400, 40), aci: 35, neden: 'filigran' });
  assert.deepEqual(belgeCoz({ sayfaSayisi: 1, sayfalar: [filigranli] }).veri.denetim.uyarilar, []);
});

// ---------------------------------------------------------------------------
// Değer normalleştiriciler
// ---------------------------------------------------------------------------
test('normalleştiriciler: ASCII yazım, tarih-yevmiye, pay, sayı, borç', () => {
  assert.equal(asciiDuzelt('Serh'), 'Şerh');
  assert.equal(asciiDuzelt('Musterek'), 'Müşterek');
  assert.equal(asciiDuzelt('BagimsizBolum'), 'Bağımsız Bölüm');
  assert.equal(asciiDuzelt('AnaTasinmaz'), 'Ana Taşınmaz');
  assert.equal(asciiDuzelt('Ipotek'), 'İpotek');
  assert.equal(asciiDuzelt('Kat Mülkiyeti'), 'Kat Mülkiyeti', 'Türkçe yazılmış değere dokunulmaz');
  assert.deepEqual(tarihYevmiye('09/06/2023 - 11616'), { tarih: '09-06-2023', yevmiye: '11616' });
  assert.deepEqual(tarihYevmiye('Tss. Yev.No:24/03/2014-9601'), { tarih: '24-03-2014', yevmiye: '9601' });
  assert.deepEqual(tarihYevmiye('1.01.0001/0'), { tarih: '', yevmiye: '0' });
  assert.deepEqual(sebepTarihYevmiye('Satış-30/11/2022-28029'), { sebep: 'Satış', tarih: '30-11-2022', yevmiye: '28029' });
  assert.deepEqual(sebepTarihYevmiye('Satış - 16/01/2024-3554'), { sebep: 'Satış', tarih: '16-01-2024', yevmiye: '3554' });
  assert.equal(payKesir('21.000 / 128.000'), '21/128');
  assert.equal(payKesir('1 / 1'), '1/1');
  assert.equal(payKesir('73158262 / 4786510000'), '73158262/4786510000');
  assert.equal(trSayi('4.677,06'), '4677.06');
  assert.equal(trSayi('516,70'), '516.70');
  assert.equal(trSayi('539 m2'), '539');
  assert.equal(trSayi('1.250.000'), '1250000');
  assert.equal(borcTL('20000000.00000'), '20000000.00 TL');
  assert.equal(borcTL('5000000 TL'), '5000000.00 TL');
  assert.equal(borcTL('1.250.000,50 TL'), '1250000.50 TL');
  assert.equal(bolu('- / 11+ÇATI / - / 103'), '/11+ÇATI//103');
  assert.equal(bolu('ANTALYA / ALANYA'), 'ANTALYA/ALANYA');
});

test('VGM açıklaması: anahtar=değer; değerdeki virgül ayırıcı sayılmaz', () => {
  assert.deepEqual(anahtarDegerAyir('Şablon=2464 Sayılı Kanuna Göre Belirtme, Cümle=ÖRNEK BELEDİYESİNE 7546 İMAR BORCU VARDIR., '
    + 'Malik/Lehtar=(SN:3) ÖRNEK BELEDİYESİ VKN:0000000000, Başlama Tarihi=31.10.2024 00:00:00, Bitiş Tarihi=01.01.3000 00:00:00'), {
    'Şablon': '2464 Sayılı Kanuna Göre Belirtme',
    'Cümle': 'ÖRNEK BELEDİYESİNE 7546 İMAR BORCU VARDIR.',
    'Malik/Lehtar': '(SN:3) ÖRNEK BELEDİYESİ VKN:0000000000',
    'Başlama Tarihi': '31.10.2024 00:00:00',
    'Bitiş Tarihi': '01.01.3000 00:00:00',
  });
});

test('"Etiket : değer": tek öğede etiket ve değer, iki satırlık etiket', () => {
  const s = sayfa(1);
  s.ogeler.push(oge('Zemin Tipi : AnaTasinmaz', 40, 40));
  s.ogeler.push(oge('Kayıt', 40, 60), oge('Durumu', 40, 66.7), oge(':', 90, 63), oge('Aktif', 100, 63));
  const { degerler } = etiketDegerOku([s], [{ sayfa: 1, y0: 0, y1: 595 }], [['zeminTipi', 'Zemin Tipi'], ['kayitDurum', 'Kayıt Durumu']]);
  assert.deepEqual(degerler, { zeminTipi: 'AnaTasinmaz', kayitDurum: 'Aktif' });
});
