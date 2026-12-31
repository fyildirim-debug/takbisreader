/**
 * OCR katmanının saf parçaları (Tesseract'sız, hızlı): raster işlemleri
 * sentetik görüntülerle, belge sözlüğü, belirteç düzeltmeleri ve kelime →
 * pdf.js öğesi dönüşümü. Gerçek OCR uçtan uca testleri ocr.test.js'tedir.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rgbaGri, seviyeler, seviyeAyarla, egimBul, cizgiBul, cizgileriSil, pgm, buyut, bilesenler, egikCizgiMi,
  benekSil, dondur, kucult,
} from '../../src/belge/raster.js';
import {
  sozlukDuzelt, belirtecDuzelt, sayfaYapisi, kelimeTabani, harfBoyu, sayiCekirdegi, kutuGeriDondur,
} from '../../src/belge/ocr.js';

// Beyaz (kâğıt 250) sentetik görüntü ve çizim yardımcıları
function goruntu(w, h, kagit = 250) {
  const d = new Uint8Array(w * h).fill(kagit);
  const boya = (x, y, g = 0) => { if (x >= 0 && x < w && y >= 0 && y < h) d[y * w + x] = g; };
  const kutu = (x0, y0, x1, y1, g = 0) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) boya(x, y, g); };
  return { d, w, h, boya, kutu };
}

test('rgbaGri: BT.601 ağırlıkları', () => {
  const d = rgbaGri(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]), 4, 1);
  assert.deepEqual([...d], [76, 150, 29, 255]);
});

test('seviyeler + seviyeAyarla: açık gri filigran ve hücre zemini silinir, yazı siyah kalır', () => {
  const g = goruntu(200, 100);
  g.kutu(10, 10, 60, 40, 221); // gri başlık zemini
  for (let i = 0; i < 80; i++) g.kutu(70 + i, 20 + Math.floor(i / 2), 72 + i, 26 + Math.floor(i / 2), 226); // çapraz filigran
  g.kutu(20, 60, 120, 66, 0); // yazı
  const s = seviyeler(g.d);
  assert.ok(s.kagit >= 248 && s.murekkep <= 10, JSON.stringify(s));
  assert.ok(s.ust < 221, `filigran/zemin kesimin üstünde kalmalı: ${JSON.stringify(s)}`);
  seviyeAyarla(g.d, s);
  assert.equal(g.d[20 * 200 + 20], 255, 'gri zemin beyaza');
  assert.equal(g.d[30 * 200 + 90], 255, 'filigran beyaza');
  assert.equal(g.d[62 * 200 + 50], 0, 'yazı siyah kalır');
});

test('egimBul: yamuk taranmış tablo çizgilerinin eğimini bulur', () => {
  for (const aci of [0, 0.5, -0.8]) {
    const g = goruntu(1200, 600);
    const t = Math.tan((aci * Math.PI) / 180);
    for (const y0 of [100, 180, 260, 340, 420, 500]) {
      for (let x = 50; x < 1150; x++) for (let k = 0; k < 3; k++) g.boya(x, Math.round(y0 + x * t) + k);
    }
    assert.ok(Math.abs(egimBul(g.d, g.w, g.h) - aci) <= 0.05, `beklenen ${aci}°`);
  }
});

test('cizgiBul: ızgarayı bulur; hücre içindeki harf gövdesi çizgi sayılmaz', () => {
  const olcek = 300 / 72;
  const g = goruntu(1000, 500);
  // 3 satırlı, 2 sütunlu ızgara (3 px çizgi); ortadaki dikey yalnızca 2. satırda
  for (const y of [50, 150, 250, 350]) g.kutu(50, y, 950, y + 3);
  for (const x of [50, 500, 947]) g.kutu(x, 50, x + 3, 353);
  g.kutu(300, 150, 303, 253); // tek satırlık (kısa) hücre kenarı: iki ucu yatay çizgiye değer
  // Hücre içinde dik harf gövdeleri ("l", "I"): 4 px kalın, 40 px boy, kenarlara değmiyor
  for (const x of [120, 140, 620, 640]) g.kutu(x, 80, x + 4, 120);
  const c = cizgiBul(g.d, g.w, g.h, { olcek });
  assert.equal(c.yatay.length, 4, JSON.stringify(c.yatay));
  const xs = c.dikey.map((d) => Math.round(d.x)).sort((a, b) => a - b);
  assert.deepEqual(xs, [51, 301, 501, 948], JSON.stringify(c.dikey));
  cizgileriSil(g.d, g.w, g.h, c);
  assert.equal(g.d[51 * 1000 + 400], 255, 'yatay çizgi silindi');
  assert.equal(g.d[100 * 1000 + 501], 255, 'dikey çizgi silindi');
  assert.equal(g.d[100 * 1000 + 121], 0, 'harf gövdesi yerinde');
});

test('bilesenler + egikCizgiMi: "/" eğik çizgidir; "1" ve "7" değildir', () => {
  const g = goruntu(120, 40, 255);
  for (let y = 3; y < 37; y++) { const x = 5 + Math.round((36 - y) * 0.35); g.kutu(x, y, x + 4, y + 1); } // "/"
  g.kutu(50, 3, 54, 37); for (let k = 0; k < 6; k++) g.kutu(44 + k, 8 - k, 45 + k, 11 - k); // "1"
  g.kutu(80, 3, 100, 7); for (let y = 7; y < 37; y++) { const x = 96 - Math.round((y - 7) * 0.4); g.kutu(x, y, x + 4, y + 1); } // "7"
  const b = bilesenler(g.d, g.w, { x0: 0, y0: 0, x1: g.w, y1: g.h }).sort((p, q) => p.x0 - q.x0);
  assert.deepEqual(b.map((x) => egikCizgiMi(x, 45)), [true, false, false]);
});

test('pgm ve buyut', () => {
  const d = new Uint8Array([0, 128, 255, 10, 20, 30]);
  const p = pgm(d, 3, 2);
  assert.equal(p.subarray(0, 11).toString('ascii'), 'P5\n3 2\n255\n');
  assert.deepEqual([...p.subarray(11)], [...d]);
  const b = buyut(new Uint8Array([0, 255, 255, 0]), 2, 2, 2.5);
  assert.equal(b.w, 5);
  assert.equal(b.h, 5);
  assert.equal(b.d[0], 0);
  assert.equal(b.d[4], 255);
});

test('sozlukDuzelt: sabit etiket ve sayılı değerler oturtulur, değerlere dokunulmaz', () => {
  const vaka = [
    ['Adal/Parsel:', 0, 'Ada/Parsel:'], ['ŞIB/İ', 49, 'Ş/B/İ'], ['ŞIBİİ', 12, 'Ş/B/İ'], ['S/B/İ', 80, 'Ş/B/İ'],
    ['Katlrtifaki', 90, 'KatIrtifaki'], ['|potek', 90, 'Ipotek'], ['Bevan', 60, 'Beyan'],
    ['Blok/KatlGiriş/BBNo:', 60, 'Blok/Kat/Giriş/BBNo:'], ['MÜLKİYET BİLGİLER', 80, 'MÜLKİYET BİLGİLERİ'],
    ['Mevkii :', 95, 'Mevkii:'], ['Serh', 90, 'Serh'], ['Tarih', 80, 'Tarih'],
    // değerler ve emin okunmuş sözcükler aynen kalır
    ['AVCI YAYLA ORAL', 90, 'AVCI YAYLA ORAL'], ['8371/6', 40, '8371/6'], ['1/1', 50, '1/1'],
    ['İNCESU', 90, 'İNCESU'], ['Bayan', 95, 'Bayan'], ['Hayri', 60, 'Hayri'], ['NE', 30, 'NE'],
    // açıklama satırındaki çekimli sözcük etikete çevrilmez; anlamlı noktalama korunur
    ['Beyanı', 80, 'Beyanı'], ['Tarihi', 70, 'Tarihi'], ['Kat Mülkiyetine', 80, 'Kat Mülkiyetine'], ['İrtifakı', 80, 'İrtifakı'],
    ['(Alacaklı :', 92, '(Alacaklı :'], ['Alacaklı :', 92, 'Alacaklı :'], ['(Alacakli :', 70, '(Alacakli :'],
  ];
  for (const [girdi, guven, beklenen] of vaka) assert.equal(sozlukDuzelt(girdi, guven), beklenen, girdi);
});

test('belirtecDuzelt: (SN:…), VKN: ve T.A.Ş. kalıpları', () => {
  assert.equal(belirtecDuzelt('(5N:263) ÖZTÜRK TA.Ş. VKN:2579942794'), '(SN:263) ÖZTÜRK T.A.Ş. VKN:2579942794');
  assert.equal(belirtecDuzelt('ÖZTÜRK T “A.Ş. VEN:6975684168,'), 'ÖZTÜRK T.A.Ş. VKN:6975684168,');
  assert.equal(belirtecDuzelt('(8N:263) X VKN22579942794'), '(SN:263) X VKN:2579942794');
  assert.equal(belirtecDuzelt('ATLA.Ş. ve KN:56424452100'), 'ATLA.Ş. ve KN:56424452100');
  assert.equal(belirtecDuzelt('..“KM ne Çevrilmiştir.'), '...KM ne Çevrilmiştir.');
  assert.equal(belirtecDuzelt('"Yönetim Planı" ve.. "X"'), '"Yönetim Planı" ve.. "X"');
});

test('sayfaYapisi: kelimeler pdf.js öğesine dönüşür (çizgi ve geniş boşluk ayırır)', () => {
  const olcek = 300 / 72;
  const px = (pt) => Math.round(pt * olcek);
  const satir = (y, kelimeler) => ({
    kelimeler: kelimeler.map(([str, x0, x1, guven = 95]) => ({ str, guven, x0: px(x0), x1: px(x1), y0: px(y - 9), y1: px(y) })),
    taban: { x0: px(40), y0: px(y), x1: px(800), y1: px(y) },
    yuk: 12 * 0.928 * olcek,
  });
  const sonuc = {
    satirlar: [
      satir(190, [['Zemin', 50, 80], ['Tipi:', 82.5, 109], ['KatIrtifaki', 189, 241]]),
      satir(209, [['İl/İlçe:', 50, 83], ['KAYSERİ', 100, 140]]),
      satir(580, [['1', 780, 784], ['/', 786, 789], ['2', 791, 795]]),
    ],
    cizgiler: {
      yatay: [{ x0: px(45), x1: px(419), y: px(176), k: 3 }, { x0: px(45), x1: px(419), y: px(214), k: 3 }],
      dikey: [{ x: px(45), y0: px(176), y1: px(214), k: 3 }, { x: px(95), y0: px(195), y1: px(214), k: 3 }, { x: px(419), y0: px(176), y1: px(214), k: 3 }],
    },
    guven: 95, karakter: 40, psm: '3',
  };
  const s = sayfaYapisi(sonuc, { no: 1, genislik: 841.89, yukseklik: 595.28, olcek });
  const metin = s.ogeler.map((o) => o.str);
  assert.deepEqual(metin, ['Zemin Tipi:', 'KatIrtifaki', 'İl/İlçe:', 'KAYSERİ']);
  const zemin = s.ogeler[0];
  assert.ok(Math.abs(zemin.boyut - 12) < 0.2, `boyut ${zemin.boyut}`);
  assert.ok(Math.abs(zemin.taban - 190) < 0.5, `taban ${zemin.taban}`);
  // pdf.js öğesiyle aynı kutu: üst = taban − 0,905·boyut, yükseklik = 1,1175·boyut
  assert.ok(Math.abs(zemin.y - (zemin.taban - 0.905 * zemin.boyut)) < 0.05 && Math.abs(zemin.h - 1.1175 * zemin.boyut) < 0.05);
  assert.equal(zemin.aci, 0);
  assert.deepEqual(s.gurultu.map((o) => [o.str, o.neden]), [['1 / 2', 'altlik']]);
  assert.equal(s.cizgiler.dikey.length, 3);
  assert.deepEqual(s.dolgular, []);
});

test('sayfaYapisi: parçalanmış etiket sözlükle tek öğe olur, çizginin öbür yanındaki değer ayrı kalır', () => {
  const olcek = 300 / 72;
  const px = (pt) => Math.round(pt * olcek);
  // Tesseract'ın ikiz okumasından kalan parçalar: ilk harfi eksik etiket + fazladan "N"
  const kelimeler = [['ilt//Sayfa', 51, 96, 90], ['N', 106, 113, 92], ['No:', 114, 123, 96], ['12/345', 190, 222, 92]]
    .map(([str, x0, x1, guven]) => ({ str, guven, x0: px(x0), x1: px(x1), y0: px(262), y1: px(271) }));
  const sonuc = {
    satirlar: [{ kelimeler, taban: { x0: px(40), y0: px(271), x1: px(800), y1: px(271) }, yuk: 9.6 * 0.928 * olcek }],
    cizgiler: {
      yatay: [{ x0: px(45), x1: px(419), y: px(258), k: 3 }, { x0: px(45), x1: px(419), y: px(276), k: 3 }],
      dikey: [{ x: px(45), y0: px(258), y1: px(276), k: 3 }, { x: px(185), y0: px(258), y1: px(276), k: 3 }, { x: px(419), y0: px(258), y1: px(276), k: 3 }],
    },
    guven: 92, karakter: 20, psm: '3',
  };
  const s = sayfaYapisi(sonuc, { no: 1, genislik: 841.89, yukseklik: 595.28, olcek });
  assert.deepEqual(s.ogeler.map((o) => o.str), ['Cilt/Sayfa No:', '12/345']);
  assert.ok(Math.abs(s.ogeler[0].x - 51) < 0.5 && Math.abs(s.ogeler[0].x + s.ogeler[0].w - 123) < 0.5);
});

test('sayfaYapisi: tek başına nokta öğesi atılır, öğe başındaki kopuk nokta silinir; tire kalır', () => {
  const olcek = 300 / 72;
  const px = (pt) => Math.round(pt * olcek);
  const satir = (y, kelimeler) => ({
    kelimeler: kelimeler.map(([str, x0, x1]) => ({ str, guven: 90, x0: px(x0), x1: px(x1), y0: px(y - 9), y1: px(y) })),
    taban: { x0: px(40), y0: px(y), x1: px(800), y1: px(y) },
    yuk: 12 * 0.928 * olcek,
  });
  const dikey = [45, 185, 419].map((x) => ({ x: px(x), y0: px(170), y1: px(240), k: 3 }));
  const sonuc = {
    satirlar: [
      satir(190, [['BB', 50, 70], ['.', 200, 202]]),
      satir(209, [['Blok', 50, 75], ['.', 190, 192], ['/A//12', 195, 225]]),
      satir(228, [['Kat', 50, 70], ['-', 200, 204]]),
    ],
    cizgiler: { yatay: [], dikey },
    guven: 90, karakter: 20, psm: '3',
  };
  const s = sayfaYapisi(sonuc, { no: 1, genislik: 841.89, yukseklik: 595.28, olcek });
  assert.deepEqual(s.ogeler.map((o) => o.str), ['BB', 'Blok', '/A//12', 'Kat', '-']);
});

test('benekSil: yalıtık leke silinir; harfin yanındaki nokta ve boş hücredeki tire kalır', () => {
  const olcek = 300 / 72;
  const g = goruntu(400, 200, 255);
  g.kutu(20, 40, 44, 75); // harf gövdesi
  g.kutu(47, 71, 50, 75); // gövdenin hemen yanındaki nokta (12 piksel)
  g.kutu(300, 60, 311, 63); // boş hücrede tek başına "-" (33 piksel)
  g.kutu(150, 120, 152, 122); // yalıtık leke (4 piksel)
  g.boya(220, 30); // tek piksellik leke
  g.kutu(240, 150, 241, 152); // hücre sınırına düşen 2 piksellik leke
  assert.equal(benekSil(g.d, g.w, g.h, { olcek }), 3);
  assert.equal(g.d[121 * 400 + 151], 255, 'leke silindi');
  assert.equal(g.d[30 * 400 + 220], 255, 'tek piksel silindi');
  assert.equal(g.d[151 * 400 + 240], 255, 'sınırdaki leke silindi');
  assert.equal(g.d[73 * 400 + 48], 0, 'nokta yerinde');
  assert.equal(g.d[61 * 400 + 305], 0, 'tire yerinde');
  assert.equal(g.d[50 * 400 + 30], 0, 'harf yerinde');
});

test('dondur ve kucult: 90/180/270 derece, genişlik/yükseklik yer değiştirir', () => {
  // 3×2 görüntü: 1 2 3 / 4 5 6
  const d = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const d90 = dondur(d, 3, 2, 90);
  assert.deepEqual([d90.w, d90.h, ...d90.d], [2, 3, 4, 1, 5, 2, 6, 3]);
  const d180 = dondur(d, 3, 2, 180);
  assert.deepEqual([...d180.d], [6, 5, 4, 3, 2, 1]);
  const d270 = dondur(d, 3, 2, 270);
  assert.deepEqual([d270.w, d270.h, ...d270.d], [2, 3, 3, 6, 2, 5, 1, 4]);
  const k = kucult(new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]), 4, 2, 2);
  assert.deepEqual([k.w, k.h, ...k.d], [2, 1, 0, 255]);
});

test('kutuGeriDondur: döndürülmüş çerçevedeki kutu özgün sayfaya döner', () => {
  // Özgün sayfa 600×800 (dikey), içerik saat yönünde 90° döndürülerek okundu (yeni çerçeve 800×600)
  const W = 600, H = 800;
  // Özgün sayfada (100, 50) noktasının döndürülmüş çerçevedeki yeri: (H − y, x) = (750, 100)
  const [x, y, w, h] = kutuGeriDondur([740, 90, 20, 30], 90, W, H);
  assert.deepEqual([x, y, w, h], [90, 40, 30, 20]);
  assert.deepEqual(kutuGeriDondur([10, 20, 30, 40], 180, W, H), [560, 740, 30, 40]);
  assert.deepEqual(kutuGeriDondur([10, 20, 30, 40], 270, W, H), [540, 10, 40, 30]);
  assert.deepEqual(kutuGeriDondur([10, 20, 30, 40], 0, W, H), [10, 20, 30, 40]);
});

test('kelimeTabani ve harfBoyu: lekeyle uzayan harf kutusu tabanı ve boyu şaşırtmaz', () => {
  // "TAŞINMAZA": harflerin çoğu 1551–1595; lekeyle uzamış "M" ve "A", çengelli "Ş"
  const harf = (str, x0, y0, x1, y1) => ({ str, x0, y0, x1, y1 });
  const k = {
    str: 'TAŞINMAZA', x0: 166, y0: 1488, x1: 517, y1: 1640,
    semboller: [harf('T', 166, 1551, 204, 1595), harf('A', 201, 1506, 243, 1595), harf('Ş', 246, 1524, 282, 1608),
      harf('I', 288, 1551, 297, 1595), harf('N', 304, 1551, 340, 1595), harf('M', 348, 1488, 391, 1595),
      harf('A', 396, 1551, 438, 1640), harf('Z', 439, 1551, 474, 1595), harf('A', 475, 1551, 517, 1595)],
  };
  assert.equal(kelimeTabani(k), 1595);
  const em = harfBoyu([k]);
  assert.ok(Math.abs(em - 44 / 0.7) < 1, `em ${em}`);
  assert.equal(kelimeTabani({ str: '-', semboller: [] }), null);
  assert.equal(harfBoyu([{ str: 'A', semboller: [harf('A', 0, 0, 10, 10)] }]), null, 'tek harften boy kestirilmez');
});

test('sayfaYapisi: lekeyle uzamış kelime kutuları başlığı satırlara bölmez', () => {
  const olcek = 300 / 72;
  // Başlık kelimeleri: kelime kutuları lekeyle yukarı/aşağı uzamış, harf kutuları sağlam
  const kelime = (str, x0, x1, y0, y1) => {
    const n = str.length, gw = (x1 - x0) / n;
    return {
      str, guven: 95, x0, x1, y0, y1,
      semboller: [...str].map((c, i) => ({ str: c, x0: Math.round(x0 + i * gw), x1: Math.round(x0 + (i + 1) * gw), y0: 1551, y1: 1595 })),
    };
  };
  const sonuc = {
    satirlar: [{
      kelimeler: [kelime('TAŞINMAZA', 166, 517, 1488, 1640), kelime('AİT', 535, 630, 1541, 1595), kelime('ŞERH', 648, 802, 1551, 1608),
        kelime('BEYAN', 822, 1012, 1551, 1625), kelime('İRTİFAK', 1032, 1249, 1523, 1650), kelime('BİLGİLERİ', 1269, 1539, 1537, 1614)],
      taban: { x0: 166, y0: 1595, x1: 1539, y1: 1595 },
      yuk: 59.6,
    }],
    cizgiler: { yatay: [], dikey: [] },
    guven: 95, karakter: 40, psm: '3',
  };
  const s = sayfaYapisi(sonuc, { no: 1, genislik: 841.89, yukseklik: 595.28, olcek });
  assert.deepEqual(s.ogeler.map((o) => o.str), ['TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ']);
  assert.ok(Math.abs(s.ogeler[0].boyut - 44 / 0.7 / olcek) < 0.3, `boyut ${s.ogeler[0].boyut}`);
});

test('belirtecDuzelt: VEKN/VEN, "+" yerine "*", kesme lekesi, sayının sonundaki iki nokta', () => {
  assert.equal(belirtecDuzelt('BAYRAK T.A.Ş. VEKN:6611670907,'), 'BAYRAK T.A.Ş. VKN:6611670907,');
  assert.equal(belirtecDuzelt('KADASTRO BİRİMİ VEN:'), 'KADASTRO BİRİMİ VKN:');
  assert.equal(belirtecDuzelt('B/ZEMİN*1.BODRUM//108'), 'B/ZEMİN+1.BODRUM//108');
  assert.equal(belirtecDuzelt('B/ZEMİN4*1.BODRUM//108'), 'B/ZEMİN+1.BODRUM//108');
  assert.equal(belirtecDuzelt("C/1'1//47"), 'C/11//47');
  assert.equal(belirtecDuzelt("1990'lı yıllar"), "1990'lı yıllar");
  assert.equal(belirtecDuzelt('0.00:'), '0.00');
  assert.equal(belirtecDuzelt('14:07'), '14:07');
});

test('sayiCekirdegi: sayının ekleri ayrılır, harf ağırlıklı metin sayı sayılmaz', () => {
  assert.deepEqual(sayiCekirdegi('23528250.00TL'), { on: '', ic: '23528250.00', son: 'TL' });
  assert.deepEqual(sayiCekirdegi('VKN:6611670907,'), { on: 'VKN:', ic: '6611670907', son: ',' });
  assert.deepEqual(sayiCekirdegi('235282b0.00'), { on: '', ic: '235282b0.00', son: '' });
  assert.equal(sayiCekirdegi('22/A'), null);
  assert.equal(sayiCekirdegi('1/1'), null);
  assert.equal(sayiCekirdegi('Yönetim'), null);
});
