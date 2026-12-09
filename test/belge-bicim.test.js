// Biçim ayrıştırıcıları (webtapu.js, banka.js) + denetim: pdf katmanının
// çıktısıyla aynı yapıda SENTETİK sayfalar kurulur ve belgeCoz'a verilir.
// Tüm ad, numara ve değerler uydurmadır; gerçek belge kullanılmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belgeCoz } from '../src/belge/index.js';

const oge = (str, x, y, boyut = 12) =>
  ({ str, x, y, w: str.length * 0.5 * boyut, h: boyut * 1.17, boyut, aci: 0, taban: y + boyut * 0.93 });
const sayfa = (no, genislik = 841.89, yukseklik = 595.28) =>
  ({ no, genislik, yukseklik, ogeler: [], ustBilgi: [], gurultu: [], cizgiler: { yatay: [], dikey: [] }, dolgular: [] });

/**
 * Çizgili tablo çizer. satirlar: [{ h, hucreler: [metin | [satır, satır…]], icCizgisiz?, ortali? }]
 * icCizgisiz: yalnızca dış kenar dikeyleri (Web Tapu ipotek özeti / iç tablo veri satırı)
 * ortali: hücre metni dikeyde ortalı (banka "Serh" hücresi)
 */
function tablo(s, { x0, y0, genislikler, satirlar, boyut = 12 }) {
  const xs = [x0];
  for (const g of genislikler) xs.push(xs[xs.length - 1] + g);
  const x1 = xs[xs.length - 1];
  let y = y0;
  s.cizgiler.yatay.push({ x0, x1, y, k: 0.5 });
  for (const r of satirlar) {
    const y1 = y + r.h;
    for (const x of (r.icCizgisiz ? [x0, x1] : xs)) s.cizgiler.dikey.push({ x, y0: y, y1, k: 0.5 });
    s.cizgiler.yatay.push({ x0, x1, y: y1, k: 0.5 });
    r.hucreler.forEach((h, j) => {
      const metinler = Array.isArray(h) ? h : (h ? [h] : []);
      const satirH = boyut * 1.17;
      const bas = r.ortali ? y + (r.h - metinler.length * satirH) / 2 : y + 3;
      metinler.forEach((t, k) => s.ogeler.push(oge(t, xs[j] + 3, bas + k * satirH, boyut)));
    });
    y = y1;
  }
  return y;
}

// ---------------------------------------------------------------------------
// Web Tapu
// ---------------------------------------------------------------------------
const SBI_G = [89, 377, 154, 109, 69];
const MULK_G = [90, 220, 60, 60, 60, 60, 120, 94];
const IPOTEK_G = [219, 69, 109, 69, 49, 49, 199];
const HISSE_G = [189, 69, 209, 89, 109, 69];

function ipotekKutusu(s, y0, { baslik, ozet, hisseler }) {
  const ozetBas = y0 + 29 + 33;
  const icBas = ozetBas + 60;
  const kutuSonu = icBas + 47 + hisseler.length * 40 + 12;
  tablo(s, {
    x0: 40, y0, genislikler: IPOTEK_G,
    satirlar: [
      { h: 29, icCizgisiz: true, hucreler: [baslik] },
      { h: 33, hucreler: ['Alacaklı', ['Müşterek', 'Mi?'], 'Borç', 'Faiz', ['Derece', 'Sıra'], 'Süre', 'Tesis Tarih - Yev'] },
      { h: kutuSonu - ozetBas, icCizgisiz: true, hucreler: ozet },
    ],
  });
  s.ogeler.push(oge('İpoteğin Konulduğu Hisse Bilgisi', 70, icBas - 20, 11));
  tablo(s, {
    x0: 55, y0: icBas, genislikler: HISSE_G,
    satirlar: [
      { h: 47, hucreler: ['Taşınmaz', ['Hisse Pay/', 'Payda'], 'Borçlu Malik', 'Malik Borç', 'Tescil Tarih - Yev', ['Terkin', 'Sebebi', 'Tarih Yev']] },
      ...hisseler.map((h) => ({ h: 40, icCizgisiz: true, hucreler: h })),
    ],
  });
  return kutuSonu;
}

function webTapuBelgesi() {
  const s1 = sayfa(1), s2 = sayfa(2), s3 = sayfa(3), s4 = sayfa(4);
  s1.ustBilgi.push(oge('BU BELGE TOPLAM 4 SAYFADAN OLUŞMAKTADIR BİLGİ AMAÇLIDIR.', 40, 25), oge('Tarih: 1-2-2024-10:00', 682, 24));
  s1.ogeler.push(oge('Kaydı Oluşturan: ÖRNEK KULLANICI ( Örnek Kurum )', 40, 88, 15));
  s1.ogeler.push(oge('Tapu Kaydı (Aktif Malikler için Detaylı - ŞBİ var)', 40, 110, 15));
  s1.ogeler.push(oge('TAPU KAYIT BİLGİSİ', 40, 132));
  tablo(s1, {
    x0: 45, y0: 150, genislikler: [139, 234],
    satirlar: [['Zemin Tipi:', 'KatIrtifaki'], ['İl/İlçe:', 'ÖRNEKİL/ÖRNEKİLÇE'], ['Kurum Adı:', 'Örnek'], ['Kayıt Durum:', 'Aktif']]
      .map((h) => ({ h: 19, hucreler: h })),
  });
  tablo(s1, {
    x0: 424, y0: 150, genislikler: [159, 214],
    satirlar: [
      { h: 19, hucreler: ['Ada/Parsel:', '101/5'] },
      { h: 33, hucreler: [['Bağımsız Bölüm Brüt', 'YüzÖlçümü:'], ''] },
      { h: 19, hucreler: ['Arsa Pay/Payda:', '120/9000'] },
      { h: 19, hucreler: ['Ana Taşınmaz Nitelik:', 'ARSA'] },
    ],
  });
  s1.ogeler.push(oge('TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 40, 262, 15));
  s1.cizgiler.yatay.push({ x0: 40, x1: 804, y: 282, k: 0.5 }); // başlık altı ayracı (ızgara değil)
  tablo(s1, {
    x0: 40, y0: 295, genislikler: SBI_G,
    satirlar: [
      { h: 62, hucreler: ['Ş/B/İ', 'Açıklama', 'Malik/Lehtar', ['Tesis Kurum Tarih-', 'Yevmiye'], ['Terkin', 'Sebebi-', 'Tarih-', 'Yevmiye']] },
      { h: 48, hucreler: ['Beyan', 'Yönetim Planı : 01/02/2020( Şablon: Yönetim Planının Belirtilmesi)', '', ['Örnek -', '02-02-2020 10:00 -', '111'], '-'] },
      // sayfa sınırında bölünen satırın ilk yarısı
      { h: 30, hucreler: ['Beyan', '2. Derece Askeri Yasak Bölge İçerisinde Kalmaktadır.( Şablon: 2. Derece', '', 'Örnek -', ''] },
    ],
  });
  s1.gurultu.push({ ...oge('1 / 4', 779, 556), neden: 'altlik' });

  tablo(s2, {
    x0: 40, y0: 40, genislikler: SBI_G,
    satirlar: [
      { h: 36, hucreler: ['', 'Askeri Yasak Bölge İçerisinde Kalmaktadır Beyan Tanımı)', '', ['07-07-2019 10:05 -', '901'], ''] },
      { h: 48, hucreler: ['Irtifak', 'Geçit hakkı vardır.( Şablon: Geçit Hakkı)', ['(SN:1) ÖRNEK', 'PARSEL'], ['Örnek -', '08-08-2018 16:49 -', '4242'], '-'] },
    ],
  });
  s2.ogeler.push(oge('MÜLKİYET BİLGİLERİ', 40, 150, 15));
  // mülkiyet başlığının yalnızca ilk satırı bu sayfada (sayfa sınırında bölünür)
  tablo(s2, {
    x0: 40, y0: 530, genislikler: MULK_G,
    satirlar: [{ h: 20, hucreler: ['(Hisse) Sistem', 'Malik', 'El Birliği', 'Hisse Pay/', 'Metrekare', 'Toplam', 'Edinme', 'Terkin Sebebi-'] }],
  });

  tablo(s3, {
    x0: 40, y0: 40, genislikler: MULK_G,
    satirlar: [
      { h: 34, hucreler: ['No', '', 'No', 'Payda', '', 'Metrekare', ['Sebebi-Tarih-', 'Yevmiye'], 'Tarih-Yevmiye'] },
      { h: 90, hucreler: ['500000001', ['(SN:4000001) ÖRNEK YAPI VE', 'YATIRIM ANONİM ŞİRKETİ'], '-', '1/2', '0.00', '0.00', ['Ticaret', 'Şirketlerine', 'Ayni Sermaye', 'Konulması', '14-11-2022', '5151'], '-'] },
      { h: 46, hucreler: ['500000002', ['(SN:5) KİŞİ ADI : BABA Oğlu', 'KN:00000000000'], '7', '1/2', '-', '-', ['Satış', '15-12-2022', '6262'], '-'] },
    ],
  });
  s3.ogeler.push(oge('MÜLKİYETE AİT REHİN BİLGİLERİ', 40, 225, 15));
  ipotekKutusu(s3, 255, {
    baslik: 'Ipotek',
    ozet: [['(SN:31) ÖRNEK BANKASI A.Ş.', 'VKN:0000000000'], 'Evet', '1200000.00 TL', ['%22', 'değişken'], '1/0', 'F.B.K.', ['Örnek - 03-03-2021 15:53 -', '2468']],
    hisseler: [
      [['Örnek - MAH - (Aktif) -', '1 Parsel - 21 nolu Bağ. Bölüm'], '1/2', ['(SN:4000001) ÖRNEK YAPI VE', 'YATIRIM ANONİM ŞİRKETİ'], ['600000.00', 'TL'], ['Örnek -', '03-03-2021 15:53 -', '2468'], '-'],
      [['Örnek - MAH - (Aktif) -', '1 Parsel - 21 nolu Bağ. Bölüm'], '1/2', '(SN:5) KİŞİ ADI', ['600000.00', 'TL'], ['Örnek -', '03-03-2021 15:53 -', '2468'], '-'],
    ],
  });

  const son = ipotekKutusu(s4, 40, {
    baslik: 'BosRehin',
    ozet: ['', 'Evet', '900000.00 TL', '', '1/0', '', ['Örnek - 09-09-2022 15:54 -', '3690']],
    hisseler: [[['Örnek - MAH - (Aktif) -', '1 Parsel - 21 nolu Bağ. Bölüm'], '1/2', '(SN:5) KİŞİ ADI', ['900000.00', 'TL'], ['Örnek -', '09-09-2022 15:54 -', '3690'], '-']],
  });
  // tablo sonrası doğrulama paragrafı: hiçbir bölüme girmemeli
  s4.ogeler.push(oge('Bu belgeyi akıllı telefonunuzdan karekod tarama programları ile aşağıdaki barkodu taratarak;', 40, son + 20, 15));
  s4.ogeler.push(oge('alanına yazarak doğrulayabilirsiniz.', 40, son + 40, 15));
  return { sayfaSayisi: 4, sayfalar: [s1, s2, s3, s4] };
}

test('Web Tapu: biçim, üst bilgi, tapu kaydı ve kaynak kutusu', () => {
  const { veri } = belgeCoz(webTapuBelgesi());
  assert.equal(veri.bicim.id, 'webtapu');
  assert.deepEqual(veri.denetim, { durum: 'tam', uyarilar: [] });
  assert.deepEqual(veri.ustBilgi, { belgeTarihi: '1-2-2024-10:00', kaydiOlusturan: 'ÖRNEK KULLANICI ( Örnek Kurum )' });
  assert.deepEqual(veri.tapuKayit, {
    zeminTipi: 'KatIrtifaki', ilIlce: 'ÖRNEKİL/ÖRNEKİLÇE', kurumAdi: 'Örnek', kayitDurum: 'Aktif',
    adaParsel: '101/5', bbBrut: '', arsaPayPayda: '120/9000', anaTasinmazNitelik: 'ARSA',
  });
  assert.deepEqual(veri.kaynak.tapuKayit.adaParsel, [{ s: 1, k: [583, 150, 214, 19] }]);
  assert.deepEqual(veri.sayfalar.map((s) => s.no), [1, 2, 3, 4]);
});

// Tek sayfalık, yalnızca tapu kaydı olan kısa bir Web Tapu çıktısı
function kisaWebTapu(no = 1, adaParsel = '101/5') {
  const s = sayfa(no);
  s.ustBilgi.push(oge('Tarih: 1-2-2024-10:00', 682, 24));
  s.ogeler.push(oge('Tapu Kaydı (Aktif Malikler için Detaylı - ŞBİ var)', 40, 110, 15));
  s.ogeler.push(oge('TAPU KAYIT BİLGİSİ', 40, 132));
  tablo(s, {
    x0: 45, y0: 150, genislikler: [159, 234],
    satirlar: [{ h: 19, hucreler: ['Zemin Tipi:', 'KatIrtifaki'] }, { h: 19, hucreler: ['Ada/Parsel:', adaParsel] }],
  });
  s.ogeler.push(oge('TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 40, 220, 15));
  return s;
}

test('tek PDF\'te birden çok tapu kaydı: ilk kayıtta olmayan bölüm sonrakinden okunmaz', () => {
  // İlk kayıtta rehin ve mülkiyet yok; ikinci kaydın ipoteği ilkine karışmamalı
  const ikinci = webTapuBelgesi().sayfalar.map((s) => ({ ...s, no: s.no + 1 }));
  const sonuc = belgeCoz({ sayfaSayisi: 5, sayfalar: [kisaWebTapu(1, '202/9'), ...ikinci] });
  const { veri } = sonuc;
  assert.equal(veri.tapuKayit.adaParsel, '202/9');
  assert.equal(veri.ipotekler.length, 0);
  assert.equal(veri.mulkiyet.length, 0);
  assert.equal(veri.tasinmazSerhBeyan.length, 0);
  // PDF kayıtlara bölünür: ikinci kayıt kendi bölümleriyle ayrı okunur; bölme
  // başarılı olduğu için "coklu-belge" uyarısı yok
  assert.deepEqual(sonuc.kayitlar.map((k) => k.sayfaAraligi), [[1, 1], [2, 5]]);
  assert.equal(sonuc.kayitlar[1].veri.ipotekler.length, 2);
  assert.ok(!veri.denetim.uyarilar.some((u) => u.kod === 'coklu-belge'));
});

test('Web Tapu: tapu kaydında bölünen kod değeri boşluksuz, serbest metin boşlukla birleşir', () => {
  const s = sayfa(1);
  s.ustBilgi.push(oge('Tarih: 1-2-2024-10:00', 682, 24));
  s.ogeler.push(oge('Tapu Kaydı (Aktif Malikler için Detaylı - ŞBİ var)', 40, 110, 15));
  s.ogeler.push(oge('TAPU KAYIT BİLGİSİ', 40, 132));
  tablo(s, {
    x0: 45, y0: 150, genislikler: [159, 234],
    satirlar: [
      { h: 19, hucreler: ['Zemin Tipi:', 'KatIrtifaki'] },
      { h: 19, hucreler: ['Ada/Parsel:', '101/5'] },
      // değer hücrede iki satıra bölünmüş: blok boş, kat ZEMİN, giriş boş, bb 2
      { h: 33, hucreler: ['Blok/Kat/Giriş/BBNo:', ['/', 'ZEMİN//2']] },
      { h: 33, hucreler: ['Arsa Pay/Payda:', ['322/', '110000']] },
      // aynı satırda pdf.js'in koyduğu boşluk (yan yana iki koşu)
      { h: 19, hucreler: ['Cilt/Sayfa No:', '455 / 36434'] },
      // serbest metin: satır sonu boşlukla birleşir
      { h: 33, hucreler: ['Mahalle/Köy Adı:', ['ÖRNEKKÖY', 'Mah.']] },
    ],
  });
  s.ogeler.push(oge('TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 40, 320, 15));
  const { veri } = belgeCoz({ sayfaSayisi: 1, sayfalar: [s] });
  assert.equal(veri.bicim.id, 'webtapu');
  assert.equal(veri.tapuKayit.blokKatGiris, '/ZEMİN//2');
  assert.equal(veri.tapuKayit.arsaPayPayda, '322/110000');
  assert.equal(veri.tapuKayit.ciltSayfaNo, '455/36434');
  assert.equal(veri.tapuKayit.mahalleKoy, 'ÖRNEKKÖY Mah.');
});

test('Web Tapu: şerh/beyan — bölünen satır birleşir, ASCII "Irtifak", lehtar ayrı alan', () => {
  const { veri } = belgeCoz(webTapuBelgesi());
  const ts = veri.tasinmazSerhBeyan;
  assert.equal(ts.length, 3);
  assert.deepEqual({ ...ts[0], kaynak: undefined }, {
    tur: 'Beyan', aciklama: 'Yönetim Planı : 01/02/2020 (02.02.2020 tarih, 111 yevmiye)',
    sablon: 'Yönetim Planının Belirtilmesi', kisitliMalik: '', kurum: 'Örnek', tarih: '02-02-2020', saat: '10:00', yevmiye: '111',
    kaynak: undefined,
  });
  assert.equal(ts[1].aciklama, '2. Derece Askeri Yasak Bölge İçerisinde Kalmaktadır. (07.07.2019 tarih, 901 yevmiye)');
  assert.equal(ts[1].sablon, '2. Derece Askeri Yasak Bölge İçerisinde Kalmaktadır Beyan Tanımı');
  assert.equal(ts[1].kurum, 'Örnek');
  assert.deepEqual(ts[1].kaynak.map((k) => k.s), [1, 2]);
  assert.equal(ts[2].tur, 'İrtifak');
  // Hücredeki "(SN:1)" sistem numarası alacaklıda olduğu gibi atılır
  assert.equal(ts[2].lehtar, 'ÖRNEK PARSEL');
  assert.equal(ts[2].aciklama, 'Geçit hakkı vardır. (08.08.2018 tarih, 4242 yevmiye)');
  assert.equal(veri.mulkiyetSerhBeyan.length, 0);
});

test('Web Tapu: mülkiyet — sayfada bölünen başlık, edinme sebebi, baba adı, el birliği', () => {
  const { veri } = belgeCoz(webTapuBelgesi());
  assert.equal(veri.mulkiyet.length, 2);
  const [a, b] = veri.mulkiyet;
  assert.deepEqual({ ...a, kaynak: undefined }, {
    sistemNo: '500000001', sn: '4000001', malik: 'ÖRNEK YAPI VE YATIRIM ANONİM ŞİRKETİ',
    adSoyad: 'ÖRNEK YAPI VE YATIRIM ANONİM ŞİRKETİ', babaAdi: '', hisse: '1/2', metrekare: '0.00', toplamMetrekare: '0.00',
    edinmeSebebi: 'Ticaret Şirketlerine Ayni Sermaye Konulması', edinmeTarihi: '14-11-2022', edinmeYevmiye: '5151',
    kaynak: undefined,
  });
  assert.equal(b.adSoyad, 'KİŞİ ADI');
  assert.equal(b.babaAdi, 'BABA Oğlu');
  assert.equal(b.elBirligiNo, '7');
  assert.equal(b.metrekare, '');
  assert.equal(b.edinmeSebebi, 'Satış');
});

test('Web Tapu: rehin kutuları — iki hisseli ipotek ve başlığı "BosRehin" olan kutu', () => {
  const { veri } = belgeCoz(webTapuBelgesi());
  assert.equal(veri.ipotekler.length, 2);
  const [ip, bos] = veri.ipotekler;
  assert.equal(ip.rehinTuru, 'İpotek');
  assert.equal(ip.alacakli, 'ÖRNEK BANKASI A.Ş. VKN:0000000000');
  assert.equal(ip.musterek, 'Evet');
  assert.equal(ip.borc, '1200000.00 TL');
  assert.equal(ip.faiz, '%22 değişken');
  assert.equal(ip.dereceSira, '1/0');
  assert.equal(ip.sure, 'F.B.K.');
  assert.deepEqual([ip.kurum, ip.tarih, ip.saat, ip.yevmiye], ['Örnek', '03-03-2021', '15:53', '2468']);
  assert.equal(ip.hisseler.length, 2);
  assert.equal(ip.hisse, ip.hisseler[0]);
  assert.deepEqual({ ...ip.hisseler[0], kaynak: undefined }, {
    tasinmaz: 'Örnek - MAH - (Aktif) - 1 Parsel - 21 nolu Bağ. Bölüm', hissePayPayda: '1/2',
    borcluMalik: 'ÖRNEK YAPI VE YATIRIM ANONİM ŞİRKETİ', malikBorc: '600000.00 TL',
    kurum: 'Örnek', tarih: '03-03-2021', saat: '15:53', yevmiye: '2468', kaynak: undefined,
  });
  assert.equal(ip.hisseler[1].borcluMalik, 'KİŞİ ADI');
  assert.equal(bos.rehinTuru, 'Boş Rehin');
  assert.equal(bos.alacakli, '');
  assert.equal(bos.borc, '900000.00 TL');
  assert.equal(bos.hisseler.length, 1);
  // tablo sonrası doğrulama metni hiçbir bölüme karışmaz
  assert.ok(!veri.hamMetin.rehin.includes('doğrulayabilirsiniz'));
  assert.ok(veri.hamMetin.tasinmazSerh.includes('Yönetim Planı'));
});

test('Web Tapu: eksik bölümde öz denetim uyarır', () => {
  const b = webTapuBelgesi();
  // mülkiyet verisini sil: başlık kalsın, satırlar gitsin
  b.sayfalar[2].ogeler = b.sayfalar[2].ogeler.filter((o) => !/^\(SN:|^613663/.test(o.str));
  const { veri } = belgeCoz(b);
  assert.equal(veri.mulkiyet.length, 0);
  assert.equal(veri.denetim.durum, 'kismi');
  assert.ok(veri.denetim.uyarilar.some((u) => u.bolum === 'mulkiyet'));
});

// ---------------------------------------------------------------------------
// Banka (Garanti BBVA "TAŞINMAZA AİT TAPU KAYDI")
// ---------------------------------------------------------------------------
function bankaBelgesi() {
  const A4 = [595.28, 841.89];
  const s1 = sayfa(1, ...A4), s2 = sayfa(2, ...A4), s3 = sayfa(3, ...A4);
  const b = 10;
  let y = tablo(s1, {
    x0: 28.35, y0: 128, genislikler: [181.41, 181.41, 181.42], boyut: b,
    satirlar: [{ h: 14, hucreler: ['Raporlayan', 'Tarih / Saat', 'Başvuru No'] }, { h: 14, hucreler: ['-', '2026-01-02 / 10:11:12.123456', '-'] }],
  });
  y = tablo(s1, { x0: 28.35, y0: y, genislikler: [544.25], boyut: b, satirlar: [{ h: 17, hucreler: ['TAŞINMAZA AİT TAPU KAYDI'] }] });
  y = tablo(s1, {
    x0: 28.35, y0: y, genislikler: [136.06, 136.06, 136.06, 136.07], boyut: b,
    satirlar: [
      ['Zemin Tipi', 'Kat Mülkiyeti', 'Yüzölçümü', '1500.25000'], ['Zemin No', '1234', 'Blok No', 'A'],
      ['İl / İlçe', 'ÖRNEKİL/ÖRNEKİLÇE', 'Kat No', '2'], ['Kurum Adı', 'Örnek(İL)', 'Giriş No', ''],
      ['Mahalle / Köy Adı', 'MAHALLE', 'Bağımsız Bölüm No', '7'], ['Mevkii', 'MEVKİ', 'Arsa Pay / Payda', '3.000 / 48.000'],
      ['Cilt No', '12', 'Bağımsız Bölüm Nitelik', 'KONUT'], ['Sayfa No', '345', 'Ana Taşınmaz Nitelik', ['Betonarme', 'Apartman']],
      ['Ada', '202', 'Ana Taşınmaz Cilt No', '9'], ['Parsel', '7', 'Sayfa No', '876'],
    ].map((h) => ({ h: Array.isArray(h[3]) ? 30 : 14, hucreler: h })),
  });
  const SBI = [51.03, 221.1, 96.38, 56.69, 62.36];
  tablo(s1, {
    x0: 56.69, y0: y, genislikler: SBI, boyut: b,
    satirlar: [
      { h: 14, hucreler: ['Ş/B/İ', 'Açıklama', 'Malik / Lehdar', 'Tarih', 'Yevmiye'] },
      { h: 62, ortali: true, hucreler: ['Serh', ['İİK 150/c Md. Gereği İpoteğin paraya', 'çevrilmesi için takibe geçilmiştir.', 'ÖRNEK İCRA DAİRESİ'], '-', '2024-05-06', '1111'] },
      { h: 16, ortali: true, hucreler: ['Beyan', 'Yönetim Planı : 01/03/2021', '-', '2021-04-05', '2222'] },
      { h: 62, ortali: true, hucreler: ['Serh', ['İhtiyati Haciz : Örnek 3. İcra Dairesi nin', '07/07/2024 tarih 2024/1000 sayılı Haciz Yazısı', 'sayılı yazıları ile. Borç : 50000.00 TL .', '(Alacaklı : Örnek Ltd.Şti. )'], '-', '2024-07-07', '3333'] },
    ],
  });
  // ikinci sayfa: başlık tekrarı YOK, satırlar doğrudan sürer
  y = tablo(s2, {
    x0: 56.69, y0: 128, genislikler: SBI, boyut: b,
    satirlar: [{ h: 62, ortali: true, hucreler: ['Serh', ['İcrai Haciz : Örnek 2. İcra Dairesi nin', '08/08/2024 tarih 2024/2000 sayılı Haciz Yazısı', 'sayılı yazıları ile 75000.50 TL bedel ile', 'Alacaklı : Örnek lehine haciz işlenmiştir.'], '-', '2024-08-08', '4444'] }],
  });
  y = tablo(s2, { x0: 28.35, y0: y + 15, genislikler: [756.0 - 211.75], boyut: b, satirlar: [{ h: 14, hucreler: ['MÜLKİYET BİLGİLERİ'] }] });
  tablo(s2, {
    x0: 28.35, y0: y, genislikler: [108.85, 108.85, 108.85, 108.85, 108.85], boyut: b,
    satirlar: [
      { h: 14, hucreler: ['Malik', 'Hisse Pay / Payda', 'Edinme Sebebi', 'Tarih', 'Yevmiye'] },
      { h: 60, hucreler: [['(SN:61) ÖRNEK TARIM', 'GIDA SANAYİ', 'TİCARET'], '1.000 / 1.000', 'Satış-Malikin Talebiyle', '2023-02-03', '5555'] },
    ],
  });
  // üçüncü sayfa: malik adının devamı (sayfa sınırında bölünmüş satır), ipotek ve hisse tabloları
  y = tablo(s3, { x0: 28.35, y0: 128, genislikler: [108.85, 108.85, 108.85, 108.85, 108.85], boyut: b, satirlar: [{ h: 28, hucreler: [['LİMİTED ŞİRKETİ', 'VKN:0000000000'], '', '', '', ''] }] });
  y = tablo(s3, {
    x0: 28.35, y0: y + 15, genislikler: [544.25], boyut: b, satirlar: [{ h: 14, hucreler: ['İpotek'] }],
  });
  y = tablo(s3, {
    x0: 28.35, y0: y, genislikler: [108.85, 108.85, 108.85, 108.85, 108.85], boyut: b,
    satirlar: [
      { h: 14, hucreler: ['Alacaklı', 'Borç', 'Derece', 'Tesis Tarih', 'Yevmiye'] },
      { h: 40, hucreler: [['(SN:73) ÖRNEK', 'BANKASI A.', 'Ş. VKN:'], '2500000.00000', '1', '2023-06-07', '6666'] },
    ],
  });
  y = tablo(s3, { x0: 28.35, y0: y + 15, genislikler: [544.25], boyut: b, satirlar: [{ h: 14, hucreler: ['İpoteğin Konulduğu Hisse Bilgisi'] }] });
  tablo(s3, {
    x0: 28.35, y0: y, genislikler: [108.85, 108.85, 108.85, 108.85, 108.85], boyut: b,
    satirlar: [
      { h: 14, hucreler: ['Taşınmaz', 'Hisse Pay / Payda', 'Borçlu Malik', 'Tescil Tarih', 'Yevmiye'] },
      { h: 52, hucreler: [['Örnek(İL)', 'MAHALLE 202', 'Ada 7 Parsel'], '1.000 / 1.000', ['ÖRNEK TARIM', 'LİMİTED ŞİRKETİ'], '2023-06-07', '6666'] },
    ],
  });
  return { sayfaSayisi: 3, sayfalar: [s1, s2, s3] };
}

test('Banka: tapu kaydı ve üst bilgi eski kurallarla aynı biçimde', () => {
  const { veri } = belgeCoz(bankaBelgesi());
  assert.equal(veri.bicim.id, 'banka-garanti');
  assert.deepEqual(veri.ustBilgi, { kaynak: 'Banka TAKBİS raporu', belgeTarihi: '02-01-2026 10:11:12' });
  assert.deepEqual(veri.tapuKayit, {
    zeminTipi: 'Kat Mülkiyeti', zeminNo: '1234', ilIlce: 'ÖRNEKİL/ÖRNEKİLÇE', kurumAdi: 'Örnek(İL)', mahalleKoy: 'MAHALLE',
    mevkii: 'MEVKİ', ciltSayfaNo: '12/345', adaParsel: '202/7', atYuzolcum: '1500.25', bbNitelik: 'KONUT',
    blokKatGiris: 'A/2//7', arsaPayPayda: '3/48', anaTasinmazNitelik: 'Betonarme Apartman', anaCiltSayfaNo: '9/876',
  });
  assert.equal(veri.kaynak.tapuKayit.adaParsel.length, 2, 'ada ve parsel hücreleri');
});

test('Banka: tek şerh tablosu içerikten taşınmaz/mülkiyet hanesine ayrılır, ortalı "Serh"', () => {
  const { veri } = belgeCoz(bankaBelgesi());
  assert.deepEqual(veri.tasinmazSerhBeyan.map((e) => e.aciklama), ['Yönetim Planı : 01/03/2021 (05.04.2021 tarih, 2222 yevmiye)']);
  assert.equal(veri.mulkiyetSerhBeyan.length, 3);
  assert.ok(veri.mulkiyetSerhBeyan.every((e) => e.tur === 'Şerh' && e.kisitliMalik === '' && e.sablon === ''));
  assert.equal(veri.mulkiyetSerhBeyan[0].aciklama,
    'İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir. ÖRNEK İCRA DAİRESİ (06.05.2024 tarih, 1111 yevmiye)');
  assert.deepEqual(veri.mulkiyetSerhBeyan.map((e) => [e.tarih, e.yevmiye]), [['06-05-2024', '1111'], ['07-07-2024', '3333'], ['08-08-2024', '4444']]);
  assert.deepEqual(veri.mulkiyetSerhBeyan[2].kaynak.map((k) => k.s), [2]);
});

test('Banka: sayfada bölünen malik adı birleşir; ipotek ve hissesi', () => {
  const { veri } = belgeCoz(bankaBelgesi());
  assert.equal(veri.mulkiyet.length, 1);
  const m = veri.mulkiyet[0];
  assert.equal(m.malik, 'ÖRNEK TARIM GIDA SANAYİ TİCARET LİMİTED ŞİRKETİ');
  assert.deepEqual([m.sn, m.hisse, m.edinmeSebebi, m.edinmeTarihi, m.edinmeYevmiye], ['61', '1/1', 'Satış-Malikin Talebiyle', '03-02-2023', '5555']);
  assert.deepEqual(m.kaynak.map((k) => k.s), [2, 3]);
  assert.equal(veri.ipotekler.length, 1);
  const ip = veri.ipotekler[0];
  assert.deepEqual([ip.alacakli, ip.borc, ip.dereceSira, ip.tarih, ip.yevmiye], ['ÖRNEK BANKASI A.Ş.', '2500000.00 TL', '1/0', '07-06-2023', '6666']);
  assert.deepEqual({ ...ip.hisse, kaynak: undefined }, {
    tasinmaz: 'Örnek(İL) MAHALLE 202 Ada 7 Parsel', hissePayPayda: '1/1', borcluMalik: 'ÖRNEK TARIM LİMİTED ŞİRKETİ',
    malikBorc: '', kurum: '', tarih: '07-06-2023', saat: '', yevmiye: '6666', kaynak: undefined,
  });
  assert.equal(veri.denetim.durum, 'tam', JSON.stringify(veri.denetim.uyarilar));
});

// ---------------------------------------------------------------------------
// Biçim algılama ve belge düzeyi denetim
// ---------------------------------------------------------------------------
test('başka şablonda geçen ortak etiketler Web Tapu sanılmaz (UYAP sorgu raporu benzeri)', () => {
  const s = sayfa(1);
  for (const [i, t] of ['MÜLKİYET BİLGİLERİ', 'Zemin Tipi', 'Ada / Parsel', 'İl / İlçe', 'Mahalle / Köy', 'Sorgu Tarihi', 'Dosya No / Türü :']
    .entries()) s.ogeler.push(oge(t, 40, 60 + i * 20, 8));
  s.ogeler.push(oge('Bu rapor bilgi amaçlıdır ve tapu kaydının yerine geçmez; ayrıntı için ilgili kurum kaydına bakınız.', 40, 300, 8));
  const { veri } = belgeCoz({ sayfaSayisi: 1, sayfalar: [s] });
  assert.equal(veri.bicim.id, 'bilinmiyor');
  assert.equal(veri.denetim.uyarilar[0].kod, 'bicim-bilinmiyor');
});

test('tek PDF\'te birden çok tapu kaydı: her kayıt ayrı okunur, veri ilk kayıttır', () => {
  const a = webTapuBelgesi();
  const b = webTapuBelgesi();
  const sayfalar = [...a.sayfalar, ...b.sayfalar.map((s) => ({ ...s, no: s.no + 4 }))];
  const sonuc = belgeCoz({ sayfaSayisi: 8, sayfalar });
  assert.equal(sonuc.kayitlar.length, 2);
  assert.deepEqual(sonuc.kayitlar.map((k) => k.sayfaAraligi), [[1, 4], [5, 8]]);
  assert.equal(sonuc.veri, sonuc.kayitlar[0].veri);
  for (const k of sonuc.kayitlar) {
    // Bölme başarılı: eski "coklu-belge" uyarısı yok, her kayıt kendi başına tam
    assert.deepEqual(k.veri.denetim, { durum: 'tam', uyarilar: [] });
    assert.equal(k.veri.tapuKayit.adaParsel, '101/5');
    assert.equal(k.veri.ipotekler.length, 2);
  }
  // Kaynak kutuları bütün PDF'in sayfa numaralarıyla
  const ikinci = sonuc.kayitlar[1].veri;
  assert.deepEqual(ikinci.kaynak.tapuKayit.adaParsel, [{ s: 5, k: [583, 150, 214, 19] }]);
  assert.deepEqual(ikinci.sayfalar.map((s) => s.no), [5, 6, 7, 8]);
});

test('Web Tapu: iki sayfaya bölünen ipotek kutusu — bölünmüş hisse satırı ve rehine ait şerh', () => {
  const b = webTapuBelgesi();
  // 4. sayfadaki boş rehin kutusunu çıkar, yerine bölünen bir ipotek koy
  const s4 = sayfa(4), s5 = sayfa(5);
  const ozetBas = 40 + 29 + 33;
  tablo(s4, {
    x0: 40, y0: 40, genislikler: IPOTEK_G,
    satirlar: [
      { h: 29, icCizgisiz: true, hucreler: ['Ipotek'] },
      { h: 33, hucreler: ['Alacaklı', ['Müşterek', 'Mi?'], 'Borç', 'Faiz', ['Derece', 'Sıra'], 'Süre', 'Tesis Tarih - Yev'] },
      // kutu sayfanın altına kadar sürer (alt kenarı sayfa sonunda)
      { h: 590 - ozetBas, icCizgisiz: true, hucreler: [['(SN:7) DİĞER BANKA A.Ş.'], 'Hayır', '5000.00 TL', 'FAİZSİZ', '3/0', '', ['Örnek - 01-01-2022 09:00 -', '777']] },
    ],
  });
  s4.ogeler.push(oge('İpoteğin Konulduğu Hisse Bilgisi', 70, ozetBas + 40, 11));
  tablo(s4, {
    x0: 55, y0: ozetBas + 60, genislikler: HISSE_G,
    satirlar: [
      { h: 47, hucreler: ['Taşınmaz', ['Hisse Pay/', 'Payda'], 'Borçlu Malik', 'Malik Borç', 'Tescil Tarih - Yev', ['Terkin', 'Sebebi', 'Tarih Yev']] },
      // sayfa sonunda bölünen satır: tescil hücresinin yalnızca kurumu bu sayfada
      { h: 585 - (ozetBas + 60 + 47), icCizgisiz: true, hucreler: [['Örnek - MAH - (Aktif) -'], '1/2', '(SN:5) KİŞİ ADI', ['2500.00', 'TL'], 'Örnek -', ''] },
    ],
  });
  // 5. sayfa: başlıksız kutu devamı
  tablo(s5, { x0: 40, y0: 40, genislikler: IPOTEK_G, satirlar: [{ h: 260, icCizgisiz: true, hucreler: [] }] });
  tablo(s5, {
    x0: 55, y0: 45, genislikler: HISSE_G,
    satirlar: [
      { h: 30, icCizgisiz: true, hucreler: [['1 Parsel - 21 nolu Bağ. Bölüm'], '', '', '', ['01-01-2022 09:00 -', '777'], ''] },
      { h: 40, icCizgisiz: true, hucreler: [['Örnek - MAH - (Aktif) -'], '1/2', '(SN:9) DİĞER KİŞİ', ['2500.00', 'TL'], ['Örnek -', '01-01-2022 09:00 -', '777'], '-'] },
    ],
  });
  s5.ogeler.push(oge('Rehine Ait Şerh Beyan Bilgisi', 70, 130, 11));
  tablo(s5, {
    x0: 55, y0: 150, genislikler: [80, 300, 120, 150, 84],
    satirlar: [
      { h: 47, hucreler: ['Ş/B/İ', 'Açıklama', 'Malik/Lehtar', ['Tesis Kurum Tarih-', 'Yevmiye'], ['Terkin', 'Sebebi']] },
      { h: 44, hucreler: ['Serh', 'İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir.', '', ['Örnek -', '10-10-2023 10:36 -', '1357'], ''] },
    ],
  });
  const belge = { sayfaSayisi: 5, sayfalar: [...b.sayfalar.slice(0, 3), s4, s5] };
  const { veri } = belgeCoz(belge);
  assert.equal(veri.ipotekler.length, 2, JSON.stringify(veri.denetim));
  const ip = veri.ipotekler[1];
  assert.equal(ip.alacakli, 'DİĞER BANKA A.Ş.');
  assert.equal(ip.hisseler.length, 2);
  const [h1, h2] = ip.hisseler;
  assert.equal(h1.tasinmaz, 'Örnek - MAH - (Aktif) - 1 Parsel - 21 nolu Bağ. Bölüm');
  assert.deepEqual([h1.kurum, h1.tarih, h1.saat, h1.yevmiye], ['Örnek', '01-01-2022', '09:00', '777']);
  assert.deepEqual(h1.kaynak.map((k) => k.s), [4, 5]);
  assert.equal(h2.borcluMalik, 'DİĞER KİŞİ');
  assert.equal(ip.rehinSerh.length, 1);
  assert.equal(ip.rehinSerh[0].tur, 'Şerh');
  assert.equal(ip.rehinSerh[0].aciklama, 'İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir. (10.10.2023 tarih, 1357 yevmiye)');
  assert.deepEqual(ip.kaynak.map((k) => k.s), [4, 5]);
  assert.equal(veri.denetim.durum, 'tam', JSON.stringify(veri.denetim.uyarilar));
});
