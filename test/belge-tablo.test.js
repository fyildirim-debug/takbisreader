// Biçimden bağımsız tablo kurma (src/belge/tablo.js): sentetik konumlu öğelerle
// kenar durumları. Gerçek belge kullanılmaz; koordinatlar pt, sol üst orijinli.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hucreMetni, metinSatirlari, izgaralar, bantlar, sutunlariKur, baslikSatiriMi,
  tabloKur, capayaGoreBol, tabloBul, kodBirlestir, kodDuzelt,
} from '../src/belge/tablo.js';

// Öğe: y metnin ÜSTÜ; yükseklik yazı boyunun 1.17 katı (pdf.js ascent/descent'e yakın)
const oge = (str, x, y, boyut = 10, w = str.length * 0.5 * boyut) =>
  ({ str, x, y, w, h: boyut * 1.17, boyut, aci: 0, taban: y + boyut * 0.93 });
const yatay = (y, x0, x1) => ({ x0, x1, y, k: 0.5 });
const dikey = (x, y0, y1) => ({ x, y0, y1, k: 0.5 });

test('hücre metni okuma sırasındadır, satır sonları boşlukla birleşir', () => {
  const ogeler = [
    oge('devam', 10, 12),
    oge('Planı', 60, 0),
    oge('Yönetim', 10, 0),
    oge('satırı', 50, 12),
  ];
  assert.equal(hucreMetni(ogeler), 'Yönetim Planı devam satırı');
  // Bitişik öğeler (aynı kelimenin parçaları) boşluksuz birleşir
  assert.equal(hucreMetni([oge('https://', 0, 0, 10, 40), oge('webtapu', 40, 0)]), 'https://webtapu');
  assert.equal(hucreMetni([]), '');
});

test('kod benzeri değer: ayraçta bölünen satırlar boşluksuz birleşir', () => {
  // Önceki satır yapışık ayraçla biter ya da sonraki onunla başlar: değer bölünmüştür
  assert.equal(kodBirlestir('/', 'ZEMİN//2'), '/ZEMİN//2');
  assert.equal(kodBirlestir('A/ZEMİN/', '/2'), 'A/ZEMİN//2');
  assert.equal(kodBirlestir('A/ZEMİN', '//2'), 'A/ZEMİN//2');
  assert.equal(kodBirlestir('322/', '110000'), '322/110000');
  assert.equal(kodBirlestir('2024-05-', '06'), '2024-05-06');
  assert.equal(kodBirlestir('06-05', '-2019'), '06-05-2019');
  // Kelimeden boşlukla ayrılmış tire alanlar arası ayraçtır: boşluk kalır
  assert.equal(kodBirlestir('Ümraniye -', '05-04-2017 10:38 -'), 'Ümraniye - 05-04-2017 10:38 -');
  assert.equal(kodBirlestir('05-04-2017 10:38 -', '13977'), '05-04-2017 10:38 - 13977');
  assert.equal(kodBirlestir('Örnek', '- 02-02-2020'), 'Örnek - 02-02-2020');
  assert.equal(kodBirlestir('Satış', '14-11-2022'), 'Satış 14-11-2022');
  assert.equal(kodBirlestir('', '1/2'), '1/2');
  assert.equal(kodBirlestir('1/2', ''), '1/2');
  // Aynı satırda pdf.js'in koyduğu boşluk: yalnızca eğik çizgi çevresinde atılır
  assert.equal(kodDuzelt('/ ZEMİN//2'), '/ZEMİN//2');
  assert.equal(kodDuzelt('İSTANBUL / ÜMRANİYE'), 'İSTANBUL/ÜMRANİYE');
  assert.equal(kodDuzelt('A BLOK/BODRUM KAT//5'), 'A BLOK/BODRUM KAT//5');
});

test('hücre metni: kod sütununda satırlar ayraçta boşluksuz, serbest metinde boşlukla birleşir', () => {
  const blok = [oge('/', 10, 0, 10, 4), oge('ZEMİN//2', 10, 12)];
  assert.equal(hucreMetni(blok, { kod: true }), '/ZEMİN//2');
  assert.equal(hucreMetni(blok), '/ ZEMİN//2');
  const tesis = [oge('Merkez -', 10, 0), oge('02-03-', 10, 12), oge('2021 11:30 -', 10, 24), oge('22', 10, 36)];
  assert.equal(hucreMetni(tesis, { kod: true }), 'Merkez - 02-03-2021 11:30 - 22');
  // Serbest metinde (açıklama, ad) bölünen satır her zaman boşlukla birleşir
  assert.equal(hucreMetni([oge('Örnek - MAH - (Aktif) -', 10, 0), oge('1 Parsel', 10, 12)]), 'Örnek - MAH - (Aktif) - 1 Parsel');
});

test('metin satırları taban çizgisine göre gruplanır (küçük dikey kayma tolere edilir)', () => {
  const satirlar = metinSatirlari([oge('a', 0, 0), oge('b', 20, 1.5), oge('c', 0, 14)]);
  assert.equal(satirlar.length, 2);
  assert.deepEqual(satirlar[0].ogeler.map((o) => o.str), ['a', 'b']);
});

test('ızgaralar: değen çizgiler tek ızgara, yan yana iki tablo ve tek başına çizgi ayrı', () => {
  const cizgiler = {
    yatay: [
      yatay(10, 0, 100), yatay(30, 0, 100), yatay(50, 0, 100), // sol tablo
      yatay(10, 106, 200), yatay(40, 106, 200), // sağ tablo (6 pt boşluk)
      yatay(80, 0, 200), // başlık altı ayracı: dikey çizgiye değmez
    ],
    dikey: [dikey(0, 10, 50), dikey(50, 10, 50), dikey(100, 10, 50), dikey(106, 10, 40), dikey(200, 10, 40)],
  };
  const g = izgaralar(cizgiler);
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].x0, g[0].x1], [0, 100]);
  assert.deepEqual([g[1].x0, g[1].x1], [106, 200]);
});

test('bantlar: her bandın kendi sütun düzeni olabilir, öğeler hücrelere yerleşir', () => {
  const izg = izgaralar({
    yatay: [yatay(0, 0, 300), yatay(20, 0, 300), yatay(40, 0, 300)],
    dikey: [dikey(0, 0, 40), dikey(300, 0, 40), dikey(150, 0, 20), dikey(100, 20, 40), dikey(200, 20, 40)],
  })[0];
  const b = bantlar(izg, [oge('Sol', 5, 4), oge('Sağ', 155, 4), oge('A', 5, 24), oge('B', 105, 24), oge('C', 205, 24)]);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0].hucreler.map((h) => h.metin), ['Sol', 'Sağ']);
  assert.deepEqual(b[1].hucreler.map((h) => h.metin), ['A', 'B', 'C']);
});

const SBI = [
  { ad: 'tur', etiket: 'Ş/B/İ' },
  { ad: 'aciklama', etiket: 'Açıklama' },
  { ad: 'tesis', etiket: 'Tesis Kurum Tarih-Yevmiye' },
];

test('sütunlar dikey çizgilerden kurulur, çok satırlı başlık tek etiket olur', () => {
  const ogeler = [oge('Ş/B/İ', 5, 3), oge('Açıklama', 80, 3), oge('Tesis Kurum Tarih-', 205, 3), oge('Yevmiye', 220, 15)];
  const s = sutunlariKur({
    ogeler, dikey: [dikey(0, 0, 30), dikey(50, 0, 30), dikey(200, 0, 30), dikey(320, 0, 30)],
    y0: 0, y1: 30, tanimlar: SBI,
  });
  assert.deepEqual(s.map((c) => c.ad), ['tur', 'aciklama', 'tesis']);
  assert.deepEqual(s.map((c) => [c.x0, c.x1]), [[0, 50], [50, 200], [200, 320]]);
  assert.equal(s[2].etiket, 'Tesis Kurum Tarih- Yevmiye');
});

test('çizgisiz başlıkta sütunlar etiket aralıklarından kurulur (ortalı çok satırlı etiket)', () => {
  // "Tesis Kurum Tarih-" ve altında ortalı "Yevmiye": x aralıkları örtüşür → tek sütun
  const ogeler = [oge('Ş/B/İ', 5, 3), oge('Açıklama', 80, 3), oge('Tesis Kurum Tarih-', 205, 3), oge('Yevmiye', 225, 15)];
  const s = sutunlariKur({ ogeler, dikey: [], y0: 0, y1: 30, x0: 0, x1: 320, tanimlar: SBI });
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((c) => c.ad), ['tur', 'aciklama', 'tesis']);
  assert.equal(s[0].x0, 0);
  assert.equal(s[2].x1, 320);
  // sınır iki etiket arasındaki boşluğun ortasında
  assert.ok(s[1].x0 > 30 && s[1].x0 < 80);
});

test('sayfa sonunda bölünen başlığın ilk satırı da eşleşir, sonraki sayfadaki artığı başlık sayılır', () => {
  const tanimlar = [
    { ad: 'sistemNo', etiket: '(Hisse) Sistem No' },
    { ad: 'malik', etiket: 'Malik' },
    { ad: 'hisse', etiket: 'Hisse Pay/Payda' },
    { ad: 'toplam', etiket: 'Toplam Metrekare' },
  ];
  const ogeler = [oge('(Hisse) Sistem', 2, 3), oge('Malik', 120, 3), oge('Hisse Pay/', 252, 3), oge('Toplam', 352, 3)];
  const s = sutunlariKur({
    ogeler, dikey: [0, 100, 250, 350, 450].map((x) => dikey(x, 0, 20)), y0: 0, y1: 20, tanimlar,
  });
  assert.deepEqual(s.map((c) => c.ad), ['sistemNo', 'malik', 'hisse', 'toplam']);
  assert.equal(baslikSatiriMi(s, { sistemNo: 'No', malik: '', hisse: 'Payda', toplam: 'Metrekare' }), true);
  assert.equal(baslikSatiriMi(s, { sistemNo: '500000001', malik: '(SN:1) A', hisse: '1/1', toplam: '0.00' }), false);
  assert.equal(baslikSatiriMi(s, { sistemNo: '', malik: '', hisse: '', toplam: '' }), false);
});

// İki sayfaya yayılan, satır çizgili bir Ş/B/İ tablosu
function cizgiliParcalar() {
  const sutunlar = [
    { ad: 'tur', etiket: 'Ş/B/İ', x0: 0, x1: 50 },
    { ad: 'aciklama', etiket: 'Açıklama', x0: 50, x1: 300 },
    { ad: 'tesis', etiket: 'Tesis', x0: 300, x1: 420 },
  ];
  const p1 = {
    sayfa: 1, x0: 0, x1: 420, y0: 100, y1: 180,
    yatay: [yatay(100, 0, 420), yatay(140, 0, 420), yatay(180, 0, 420)],
    ogeler: [
      oge('Beyan', 5, 105), oge('Yönetim Planı', 55, 105), oge('Merkez -', 305, 105), oge('01-02-2020 10:00 - 11', 305, 117),
      // ikinci kayıt sayfa sonunda bölünüyor: açıklamanın ilk yarısı burada
      oge('Serh', 5, 145), oge('Satış vaadi', 55, 145), oge('Merkez -', 305, 145),
    ],
  };
  const p2 = {
    sayfa: 2, x0: 0, x1: 420, y0: 40, y1: 100,
    yatay: [yatay(40, 0, 420), yatay(70, 0, 420), yatay(100, 0, 420)],
    ogeler: [
      // devam satırı: Ş/B/İ hücresi boş
      oge('vardır.', 55, 45), oge('02-03-2021 11:30 - 22', 305, 45),
      oge('Irtifak', 5, 75), oge('Geçit hakkı', 55, 75), oge('Merkez - 03-04-2022 12:00 - 33', 305, 75),
    ],
  };
  return { sutunlar, parcalar: [p1, p2] };
}

test('tabloKur: çizgili satırlar, sayfa sınırında bölünen satır tek kayda birleşir', () => {
  const { sutunlar, parcalar } = cizgiliParcalar();
  const k = tabloKur({ parcalar, sutunlar, capa: 'tur', capaMi: (m) => /^(Beyan|Serh|Şerh|İrtifak|Irtifak)$/.test(m) });
  assert.equal(k.length, 3);
  assert.equal(k[1].hucreler.aciklama, 'Satış vaadi vardır.');
  assert.equal(k[1].hucreler.tesis, 'Merkez - 02-03-2021 11:30 - 22');
  // kaynak: iki sayfaya taşan kayıt iki kutu taşır
  assert.deepEqual(k[1].kaynak.map((b) => b.s), [1, 2]);
  assert.deepEqual(k[1].kaynak[0].k, [0, 140, 420, 40]);
  assert.equal(k[2].hucreler.tur, 'Irtifak');
});

test('tabloKur: sayfa sınırında bölünen kod hücresi (sütunu kod işaretli) boşluksuz birleşir', () => {
  const sutunlar = [
    { ad: 'tur', etiket: 'Ş/B/İ', x0: 0, x1: 50 },
    { ad: 'aciklama', etiket: 'Açıklama', x0: 50, x1: 300 },
    { ad: 'tarih', etiket: 'Tarih', x0: 300, x1: 380, kod: true },
    { ad: 'pay', etiket: 'Pay', x0: 380, x1: 440, kod: true },
  ];
  const p1 = {
    sayfa: 1, x0: 0, x1: 440, y0: 100, y1: 140, yatay: [yatay(100, 0, 440), yatay(140, 0, 440)],
    ogeler: [oge('Serh', 5, 105), oge('İhtiyati Haciz : Örnek', 55, 105), oge('2024-05-', 305, 105), oge('322/', 385, 105)],
  };
  const p2 = {
    sayfa: 2, x0: 0, x1: 440, y0: 40, y1: 70, yatay: [yatay(40, 0, 440), yatay(70, 0, 440)],
    ogeler: [oge('İcra Dairesi', 55, 45), oge('06', 305, 45), oge('110000', 385, 45)],
  };
  const [k] = tabloKur({ parcalar: [p1, p2], sutunlar, capa: 'tur', capaMi: (m) => m === 'Serh' });
  assert.equal(k.hucreler.tarih, '2024-05-06');
  assert.equal(k.hucreler.pay, '322/110000');
  assert.equal(k.hucreler.aciklama, 'İhtiyati Haciz : Örnek İcra Dairesi');
});

test('tabloKur: çizgisiz tabloda çapaya göre satır (üste yaslı çapa, çok satırlı açıklama)', () => {
  const sutunlar = [{ ad: 'tur', etiket: 'Ş/B/İ', x0: 0, x1: 50 }, { ad: 'aciklama', etiket: 'Açıklama', x0: 50, x1: 300 }];
  const ogeler = [];
  let y = 0;
  for (const [tur, satirlar] of [['Beyan', 3], ['Serh', 1], ['Beyan', 2]]) {
    ogeler.push(oge(tur, 5, y));
    for (let i = 0; i < satirlar; i++) ogeler.push(oge(`${tur} satır ${i + 1}`, 55, y + i * 12));
    y += satirlar * 12 + 6; // hücre dolgusu kadar ek boşluk
  }
  const k = tabloKur({
    parcalar: [{ sayfa: 1, x0: 0, x1: 300, y0: -2, y1: y, ogeler, yatay: [] }],
    sutunlar, capa: 'tur', capaMi: (m) => /^(Beyan|Serh)$/.test(m),
  });
  assert.deepEqual(k.map((r) => r.hucreler.aciklama), [
    'Beyan satır 1 Beyan satır 2 Beyan satır 3', 'Serh satır 1', 'Beyan satır 1 Beyan satır 2',
  ]);
});

test('tabloKur: çapa hücre içinde DİKEY ORTALI (banka) — açıklamanın üstteki satırları doğru kayda düşer', () => {
  const sutunlar = [
    { ad: 'tur', etiket: 'Ş/B/İ', x0: 0, x1: 50 },
    { ad: 'aciklama', etiket: 'Açıklama', x0: 50, x1: 300 },
    { ad: 'tarih', etiket: 'Tarih', x0: 300, x1: 380 },
  ];
  const ogeler = [];
  let y = 0;
  const kayitlar = [['A', 5], ['B', 1], ['C', 4], ['D', 2]];
  for (const [ad, n] of kayitlar) {
    for (let i = 0; i < n; i++) ogeler.push(oge(`${ad}${i + 1}`, 55, y + i * 12));
    const orta = y + ((n - 1) * 12) / 2; // çapa ve tarih satır bloğunun ortasında
    ogeler.push(oge('Serh', 5, orta), oge(`tarih-${ad}`, 305, orta));
    y += n * 12 + 5; // satırlar arası hücre dolgusu
  }
  const k = tabloKur({
    parcalar: [{ sayfa: 1, x0: 0, x1: 380, y0: -2, y1: y, ogeler, yatay: [] }],
    sutunlar, capa: 'tur', capaMi: (m) => m === 'Serh',
  });
  assert.equal(k.length, 4);
  assert.deepEqual(k.map((r) => r.hucreler.aciklama), ['A1 A2 A3 A4 A5', 'B1', 'C1 C2 C3 C4', 'D1 D2']);
  assert.deepEqual(k.map((r) => r.hucreler.tarih), ['tarih-A', 'tarih-B', 'tarih-C', 'tarih-D']);
});

test('capayaGoreBol: boşluk düzeni tekdüze ise sınır çapalar arasının ortasına en yakın boşluktur', () => {
  // eşit satır sayılı, dolgusuz kayıtlar: boşluklar eşit, karar ortaya göre
  const ogeler = [];
  for (let i = 0; i < 6; i++) ogeler.push(oge(`s${i}`, 55, i * 12));
  const capalar = [oge('Serh', 5, 12), oge('Serh', 5, 48)]; // her biri 3 satırlık bloğun ortasında
  const bantlar = capayaGoreBol(ogeler, capalar, 0, 72);
  assert.equal(bantlar.length, 2);
  assert.ok(bantlar[0][1] > 30 && bantlar[0][1] < 37, `sınır ${bantlar[0][1]}`);
});

test('tabloKur: satır çizgisi eksik bantta iki çapa varsa bant çapalarla bölünür', () => {
  const sutunlar = [{ ad: 'tur', etiket: 'Ş/B/İ', x0: 0, x1: 50 }, { ad: 'aciklama', etiket: 'Açıklama', x0: 50, x1: 300 }];
  const ogeler = [oge('Beyan', 5, 5), oge('birinci', 55, 5), oge('Beyan', 5, 25), oge('ikinci', 55, 25), oge('Beyan', 5, 55), oge('üçüncü', 55, 55)];
  const k = tabloKur({
    parcalar: [{ sayfa: 1, x0: 0, x1: 300, y0: 0, y1: 70, ogeler, yatay: [yatay(0, 0, 300), yatay(50, 0, 300), yatay(70, 0, 300)] }],
    sutunlar, capa: 'tur', capaMi: (m) => m === 'Beyan',
  });
  assert.deepEqual(k.map((r) => r.hucreler.aciklama), ['birinci', 'ikinci', 'üçüncü']);
});

test('tabloKur: başlık tekrarı ve sayfa başındaki başlık artığı atlanır', () => {
  const sutunlar = sutunlariKur({
    ogeler: [oge('Ş/B/İ', 5, 3), oge('Açıklama', 80, 3)],
    dikey: [dikey(0, 0, 20), dikey(50, 0, 20), dikey(300, 0, 20)], y0: 0, y1: 20, tanimlar: SBI,
  });
  const k = tabloKur({
    parcalar: [{
      sayfa: 2, x0: 0, x1: 300, y0: 0, y1: 60,
      yatay: [yatay(0, 0, 300), yatay(20, 0, 300), yatay(40, 0, 300), yatay(60, 0, 300)],
      ogeler: [oge('Ş/B/İ', 5, 3), oge('Açıklama', 80, 3), oge('Beyan', 5, 23), oge('kayıt', 55, 23), oge('Serh', 5, 43), oge('ikinci', 55, 43)],
    }],
    sutunlar, capa: 'tur', capaMi: (m) => /^(Beyan|Serh)$/.test(m),
  });
  assert.deepEqual(k.map((r) => r.hucreler.tur), ['Beyan', 'Serh']);
});

test('tabloBul: başlığı bulur, sonraki sayfada tablo sonrası serbest metni dışarıda bırakır', () => {
  const sayfa = (no, ogeler, yatayCizgiler, dikeyCizgiler) => ({
    no, genislik: 600, yukseklik: 400, ogeler, cizgiler: { yatay: yatayCizgiler, dikey: dikeyCizgiler },
  });
  const xs = [0, 50, 300];
  const s1 = sayfa(1,
    [oge('Ş/B/İ', 5, 103), oge('Açıklama', 80, 103), oge('Beyan', 5, 123), oge('ilk', 55, 123)],
    [yatay(100, 0, 300), yatay(120, 0, 300), yatay(140, 0, 300)],
    xs.map((x) => dikey(x, 100, 140)));
  const s2 = sayfa(2,
    [oge('Serh', 5, 23), oge('ikinci', 55, 23), oge('Bu belgeyi doğrulayabilirsiniz', 10, 80, 15)],
    [yatay(20, 0, 300), yatay(40, 0, 300)],
    xs.map((x) => dikey(x, 20, 40)));
  const t = tabloBul([s1, s2], [{ sayfa: 1, y0: 90, y1: 400 }, { sayfa: 2, y0: 0, y1: 400 }], SBI);
  assert.ok(t);
  assert.deepEqual(t.sutunlar.map((c) => c.ad), ['tur', 'aciklama']);
  assert.deepEqual(t.parcalar.map((p) => [p.sayfa, p.y0, p.y1]), [[1, 120, 140], [2, 0, 40]]);
  const k = tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'tur', capaMi: (m) => /^(Beyan|Serh)$/.test(m) });
  assert.deepEqual(k.map((r) => r.hucreler.aciklama), ['ilk', 'ikinci']);
});
