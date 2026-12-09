// "karsilastir" eklentisi: fark çekirdeği, aday seçimi, eklenti kancaları ve Word eki.
//
// public/js/karsilastir.js bir tarayıcı betiğidir; burada DOM'suz bir vm bağlamında yüklenir
// (window = bağlamın kendisi, document yok). Veriler uydurmadır — gerçek belge içermez.
// Çalıştırma: node --test test/karsilastir.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const KAYNAK = fs.readFileSync(path.join(KOK, 'public/js/karsilastir.js'), 'utf8');

function yukle(takbisEk) {
  const ctx = { console };
  ctx.window = ctx;
  if (takbisEk) ctx.TakbisEk = takbisEk;
  vm.createContext(ctx);
  vm.runInContext(KAYNAK, ctx, { filename: 'public/js/karsilastir.js' });
  return ctx;
}
// vm bağlamındaki nesnelerin prototipi farklıdır; karşılaştırmadan önce düz JSON'a çevrilir
const duz = (x) => JSON.parse(JSON.stringify(x));
const K = yukle().TakbisKarsilastir;
const kopya = (x) => JSON.parse(JSON.stringify(x));

// --- Uydurma belgeler -------------------------------------------------------
// Eski ayrıştırıcı biçiminde (kaynak/bicim/denetim/hisseler yok) Web Tapu belgesi
const ESKI = {
  ustBilgi: { belgeTarihi: '2-3-2024-09:15' },
  tapuKayit: {
    zeminTipi: 'KatIrtifaki', tasinmazKimlikNo: '100200300', ilIlce: 'İZMİR/KARŞIYAKA', kurumAdi: 'Karşıyaka',
    mahalleKoy: 'ÖRNEKKÖY Mah.', mevkii: '-', ciltSayfaNo: '12/1150', kayitDurum: 'Aktif', adaParsel: '101/7',
    atYuzolcum: '850.00', bbNitelik: 'MESKEN', bbBrut: '', bbNet: '', blokKatGiris: 'A/3//9',
    arsaPayPayda: '40/850', anaTasinmazNitelik: 'ARSA',
  },
  tasinmazSerhBeyan: [
    { tur: 'Beyan', aciklama: 'Yönetim Planı : 01/02/2019 - (05.02.2019 tarih, 1111 yevmiye)', kurum: 'Karşıyaka', tarih: '05-02-2019', saat: '10:00', yevmiye: '1111' },
    { tur: 'Şerh', aciklama: 'İcrai Haciz : Örnek 3. İcra Dairesi nin 10/01/2024 tarih 2024/55 sayılı Haciz Yazısı sayılı yazıları ile. Borç : 120000 TL (11.01.2024 tarih, 2222 yevmiye)', tarih: '11-01-2024', yevmiye: '2222' },
    // Yevmiyesi okunamamış eski kayıt: açıklamayla eşleşmeli
    { tur: 'Beyan', aciklama: 'Riskli yapı değildir -', tarih: '', yevmiye: '' },
  ],
  mulkiyet: [
    { sistemNo: '1', sn: '5550001', malik: 'DENEME KİŞİ', adSoyad: 'DENEME KİŞİ', babaAdi: 'X', hisse: '1/1', edinmeSebebi: 'Satış', edinmeTarihi: '01-06-2018', edinmeYevmiye: '3333' },
  ],
  mulkiyetSerhBeyan: [],
  ipotekler: [
    {
      alacakli: 'ÖRNEK BANKASI A.Ş. VKN:1234567890', musterek: 'Hayır', borc: '1500000.00 TL', faiz: '%20 değişken',
      dereceSira: '1/0', sure: 'F.B.K.', kurum: 'Karşıyaka', tarih: '01-06-2018', saat: '11:00', yevmiye: '3334',
      hisse: { tasinmaz: '-', hissePayPayda: '1/1', borcluMalik: 'DENEME KİŞİ', malikBorc: '1500000.00 TL', tarih: '01-06-2018', yevmiye: '3334' },
      rehinSerh: [
        { tur: 'Şerh', aciklama: 'İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir. (15.02.2024 tarih, 2500 yevmiye)', tarih: '15-02-2024', yevmiye: '2500' },
      ],
    },
  ],
  hamMetin: { tasinmazSerh: 'Şerh Beyan İrtifak Bilgileri', mulkiyet: 'Mülkiyet Bilgileri', mulkiyetSerh: '', rehin: 'Ipotek Alacaklı Müşterek' },
};

// Yeni şema (bicim, kaynak, denetim, hisseler, terkin) ve biraz farklı yazım
const YENI = {
  bicim: { id: 'webtapu', ad: 'Web Tapu (TKGM)', guven: 0.98 },
  sayfalar: [{ no: 1, genislik: 841.89, yukseklik: 595.28 }],
  ustBilgi: { belgeTarihi: '1-12-2026-11:27' },
  tapuKayit: {
    zeminTipi: 'Kat Mülkiyeti', tasinmazKimlikNo: '100200300', ilIlce: 'İzmir / Karşıyaka', kurumAdi: 'Karşıyaka(İZMİR)',
    mahalleKoy: 'ÖRNEKKÖY', mevkii: '', ciltSayfaNo: '13/1290', adaParsel: '101/7',
    atYuzolcum: '850.00000', bbNitelik: 'MESKEN', blokKatGiris: 'A/3/1/9', arsaPayPayda: '40.000 / 850.000',
    anaTasinmazNitelik: 'Arsa',
  },
  tasinmazSerhBeyan: [
    // Aynı beyan: farklı ayraç ve harf büyüklüğü, aynı yevmiye/tarih → değişmemiş
    { tur: 'Beyan', aciklama: 'YÖNETİM PLANI : 01/02/2019 (05.02.2019 tarih, 1111 yevmiye)', tarih: '05-02-2019', yevmiye: '1111', kaynak: [{ s: 1, k: [1, 2, 3, 4] }] },
    // Haciz yeni belgede terkin hücresi dolu: kalkan + terkin bilgisi
    { tur: 'Şerh', aciklama: 'İcrai Haciz : Örnek 3. İcra Dairesi nin 10/01/2024 tarih 2024/55 sayılı Haciz Yazısı sayılı yazıları ile. Borç : 120000 TL (11.01.2024 tarih, 2222 yevmiye)', tarih: '11-01-2024', yevmiye: '2222', terkin: 'Haczin Kaldırılması 02-10-2025 7777' },
    // Yeni ihtiyati haciz
    { tur: 'Şerh', aciklama: 'İhtiyati Haciz : Örnek 1. İcra Dairesi nin 03/03/2025 tarih 2025/9 sayılı Haciz Yazısı. Borç : 50000 TL (04.03.2025 tarih, 4444 yevmiye)', tarih: '04-03-2025', yevmiye: '4444' },
    // Yevmiyesiz kayıt: harf/boşluk farkıyla aynı
    { tur: 'Beyan', aciklama: 'RİSKLİ  YAPI DEĞİLDİR', tarih: '', yevmiye: '' },
  ],
  mulkiyet: [
    { sistemNo: '1', sn: '5550001', malik: 'Deneme Kişi', adSoyad: 'Deneme Kişi', hisse: '1 / 1', edinmeSebebi: 'Satış', edinmeTarihi: '01-06-2018', edinmeYevmiye: '3333', kaynak: [] },
  ],
  // İİK 150/c şerhi burada mülkiyet şerhi olarak duruyor (eski belgede rehin şerhiydi)
  mulkiyetSerhBeyan: [
    { tur: 'Serh', aciklama: 'İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir. (15.02.2024 tarih, 2500 yevmiye)', tarih: '15-02-2024', yevmiye: '2500' },
  ],
  ipotekler: [
    // Eski ipotek kalktı; yerine başka bankanın ipoteği geldi
    {
      alacakli: 'İKİNCİ KATILIM BANKASI ANONİM ŞİRKETİ', musterek: '', borc: '2.750.000,50 TL', faiz: '', dereceSira: '1/0',
      sure: '', tarih: '20-05-2025', yevmiye: '5555', hisse: null, hisseler: [], rehinSerh: [], kaynak: [],
    },
  ],
  kaynak: { ustBilgi: {}, tapuKayit: {} },
  denetim: { durum: 'tam', uyarilar: [] },
  hamMetin: { tasinmazSerh: 'x', mulkiyet: 'x', mulkiyetSerh: 'x', rehin: 'Ipotek' },
};

const belge = (id, veri, ek = {}) => ({ id, dosyaAdi: id + '.pdf', sayfaSayisi: 2, eklenme: '09.12.2026 10:00:00', veri, ...ek });

// --- Normalleştirme ve tarih --------------------------------------------------
test('tarihCoz: Web Tapu, banka, eklenme ve ISO biçimleri', () => {
  assert.equal(K.tarihCoz('3-5-2025-14:07').metin, '03.05.2025');
  assert.equal(K.tarihCoz('3-5-2025-14:07').saat, '14:07');
  assert.equal(K.tarihCoz('07-11-2026 16:42:05').metin, '07.11.2026');
  assert.equal(K.tarihCoz('09.12.2026 07:05:03').saat, '07:05');
  assert.equal(K.tarihCoz('2026-11-07 16:42').metin, '07.11.2026');
  assert.equal(K.tarihCoz('tarih yok'), null);
  assert.equal(K.tarihCoz('31-13-2024'), null);
  assert.ok(K.tarihCoz('2-3-2024-09:15').zaman < K.tarihCoz('1-12-2026-11:27').zaman);
});

test('belgeTarihi: belge tarihi yoksa eklenme zamanı, o da yoksa kimlikteki zaman damgası', () => {
  assert.equal(K.belgeTarihi(belge('a', ESKI)).kaynak, 'belge');
  const tarihsiz = belge('b', { ...kopya(ESKI), ustBilgi: {} }, { eklenme: '03.04.2025 08:00:00' });
  assert.equal(K.belgeTarihi(tarihsiz).kaynak, 'eklenme');
  assert.equal(K.belgeTarihi(tarihsiz).metin, '03.04.2025');
  const damgali = { id: 'd' + Date.UTC(2025, 0, 15, 12) + '123', veri: { ustBilgi: {} } };
  assert.equal(K.belgeTarihi(damgali).kaynak, 'eklenme');
  assert.equal(K.belgeTarihi({ id: 'x', veri: {} }).kaynak, 'yok');
});

test('katla/anahtar: Türkçe harf ve büyük/küçük harf farkı silinir', () => {
  assert.equal(K.anahtar('Örnekbahçe Mah.'), K.anahtar('ORNEKBAHCE MAH'));
  assert.equal(K.anahtar('İĞDIR / ışık'), 'IGDIR ISIK');
  assert.equal(K.paraMetni('1500000.00 TL'), '1.500.000 TL');
  assert.equal(K.paraMetni('2.750.000,50 TL'), '2.750.000,50 TL');
});

// --- Aynı taşınmaz -------------------------------------------------------------
test('eslesme: kimlik no eşitse kesin, farklıysa adres eşit olsa da farklı', () => {
  assert.equal(K.eslesme(ESKI, YENI), 'kimlik');
  const baska = kopya(YENI);
  baska.tapuKayit.tasinmazKimlikNo = '999';
  assert.equal(K.eslesme(ESKI, baska), null);
});

test('eslesme: kimlik yoksa il/ilçe + mahalle + ada/parsel + blok/kat/BB (giriş hariç)', () => {
  const a = kopya(ESKI), b = kopya(YENI);
  delete a.tapuKayit.tasinmazKimlikNo;
  delete b.tapuKayit.tasinmazKimlikNo;
  assert.equal(K.eslesme(a, b), 'adres');   // giriş "" ↔ "1" farkı ve yazım farkları yok sayılır
  const bb = kopya(b); bb.tapuKayit.blokKatGiris = 'A/3/1/10';
  assert.equal(K.eslesme(a, bb), null);     // başka bağımsız bölüm
  const mah = kopya(b); mah.tapuKayit.mahalleKoy = 'BAŞKAKÖY';
  assert.equal(K.eslesme(a, mah), null);
  const mahYok = kopya(b); mahYok.tapuKayit.mahalleKoy = '';
  assert.equal(K.eslesme(a, mahYok), null); // ada numarası mahalleye özgü: mahallesiz eşleme yok
  const ana = kopya(b); ana.tapuKayit.zeminTipi = 'AnaTasinmaz';
  assert.equal(K.eslesme(a, ana), null);    // ana taşınmaz ile bağımsız bölüm ayrı
});

test('eslesme: banka raporu (zemin no) ve Web Tapu adresle eşleşir; iki banka raporu zemin no ile', () => {
  const banka = {
    ustBilgi: { kaynak: 'Banka TAKBİS raporu', belgeTarihi: '07-11-2026 16:42:05' },
    tapuKayit: { zeminTipi: 'Kat İrtifakı', zeminNo: '777', ilIlce: 'IZMIR/KARSIYAKA', mahalleKoy: 'Örnekköy', adaParsel: '101/7', blokKatGiris: 'A/3//9' },
  };
  assert.equal(K.eslesme(ESKI, banka), 'adres');
  const banka2 = kopya(banka); banka2.tapuKayit.mahalleKoy = '';
  assert.equal(K.eslesme(banka, banka2), 'zemin');
  banka2.tapuKayit.zeminNo = '778';
  assert.equal(K.eslesme(banka, banka2), null);
  assert.equal(K.bicim(banka), 'banka');
  assert.equal(K.bicim(ESKI), 'webtapu');
});

// --- Fark çekirdeği -----------------------------------------------------------------
test('farkBul: eklenen, kalkan (terkin bilgisiyle) ve yalnızca iki tarafta dolu olup değişen alanlar', () => {
  const f = duz(K.farkBul(ESKI, YENI));
  assert.deepEqual(f.atlanan, []);

  assert.deepEqual(f.eklenen.map((e) => [e.tur, e.kategori, e.yevmiye]), [
    ['Şerh', 'ihtiyati haciz', '4444'],
    ['İpotek', 'ipotek', '5555'],
  ]);
  assert.match(f.eklenen[1].aciklama, /^İKİNCİ KATILIM BANKASI ANONİM ŞİRKETİ lehine 1\. dereceden 2\.750\.000,50 TL bedelli ipotek \(20\.05\.2025 tarih, 5555 yevmiye\)$/);

  assert.deepEqual(f.kalkan.map((e) => [e.tur, e.kategori, e.yevmiye]), [
    ['Şerh', 'icrai haciz', '2222'],
    ['İpotek', 'ipotek', '3334'],
  ]);
  assert.equal(f.kalkan[0].terkin, 'Haczin Kaldırılması 02-10-2025 7777');
  assert.doesNotMatch(f.kalkan[1].aciklama, /VKN/);   // alacaklı VKN'siz

  // Değişen: zemin tipi ve cilt/sayfa; biçim farkları (yüzölçüm "850.00000", "Arsa",
  // kurum "(İZMİR)", mahalle "Mah.", pay "40.000 / 850.000", il/ilçe yazımı) değişiklik değil.
  // Blok/kat/giriş/BB: giriş yalnızca yeni belgede yazılı → fark değil. kayitDurum yeni
  // belgede yok → listelenmez.
  assert.deepEqual(f.degisen.map((d) => [d.anahtar, d.eski, d.yeni]), [
    ['zeminTipi', 'KatIrtifaki', 'Kat Mülkiyeti'],
    ['ciltSayfaNo', '12/1150', '13/1290'],
  ]);
  assert.deepEqual(f.sayi, { eklenen: 2, kalkan: 2, degisen: 2 });

  const katDegisti = kopya(YENI);
  katDegisti.tapuKayit.blokKatGiris = 'A/4/1/9';
  assert.ok(duz(K.farkBul(ESKI, katDegisti)).degisen.some((d) => d.anahtar === 'blokKatGiris' && d.yeni === 'A/4/1/9'));
});

test('farkBul: koordinatlı motorun ayrı lehtar alanı listede ve Word metninde görünür; boş VKN etiketi atılır', () => {
  const eski = { ustBilgi: { belgeTarihi: '01-01-2025' }, tapuKayit: { adaParsel: '1/2' }, mulkiyetSerhBeyan: [] };
  const yeni = kopya(eski);
  yeni.ustBilgi.belgeTarihi = '01-06-2025';
  yeni.mulkiyetSerhBeyan = [{ tur: 'Şerh', aciklama: 'Satış vaadi vardır. (01.05.2025 tarih, 9191 yevmiye)', kisitliMalik: 'ÖRNEK YAPI ANONİM ŞİRKETİ VKN', lehtar: 'Deneme Kişi : Baba Oğlu', tarih: '01-05-2025', yevmiye: '9191' }];
  const f = duz(K.farkBul(eski, yeni));
  assert.equal(f.eklenen.length, 1);
  assert.equal(f.eklenen[0].lehtar, 'Deneme Kişi : Baba Oğlu');
  const ayni = kopya(yeni);
  ayni.mulkiyetSerhBeyan[0].lehtar = 'ÖRNEK YAPI ANONİM ŞİRKETİ VKN';
  assert.equal(duz(K.farkBul(eski, ayni)).eklenen[0].lehtar, 'ÖRNEK YAPI ANONİM ŞİRKETİ', 'sondaki boş VKN etiketi atılır');
});

test('farkBul: rehin şerhi ile mülkiyet şerhi aynı havuzda; tür yazımı (Serh) normalize', () => {
  const f = duz(K.farkBul(ESKI, YENI));
  assert.ok(!f.eklenen.concat(f.kalkan).some((e) => /150\/c/.test(e.aciklama)));
});

test('farkBul: yevmiye yoksa ekten arındırılmış normalize açıklama ile eşleşir', () => {
  const f = duz(K.farkBul(ESKI, YENI));
  assert.ok(!f.eklenen.concat(f.kalkan).some((e) => /RISKLI|Riskli|RİSKLİ/.test(e.aciklama)));
  const yeni = kopya(YENI);
  yeni.tasinmazSerhBeyan[3].aciklama = 'Riskli yapı kapsamındadır';
  const f2 = duz(K.farkBul(ESKI, yeni));
  assert.ok(f2.eklenen.some((e) => e.aciklama === 'Riskli yapı kapsamındadır'));
  assert.ok(f2.kalkan.some((e) => /Riskli yapı değildir/.test(e.aciklama)));
});

test('farkBul: hisse değişimi eski kaydı kaldırır, yenisini ekler; SN eşitse ad yazımı önemsiz', () => {
  const yeni = kopya(YENI);
  yeni.mulkiyet = [
    { sn: '5550001', adSoyad: 'Deneme Kişi', hisse: '1/2', edinmeSebebi: 'Hisse Satışı', edinmeTarihi: '01-02-2026', edinmeYevmiye: '6000' },
    { sn: '5550002', adSoyad: 'İkinci Kişi', hisse: '1/2', edinmeSebebi: 'Hisse Satışı', edinmeTarihi: '01-02-2026', edinmeYevmiye: '6000' },
  ];
  const f = duz(K.farkBul(ESKI, yeni));
  assert.deepEqual(f.eklenen.filter((e) => e.bolum === 'malik').map((e) => e.aciklama), [
    'Deneme Kişi (1/2 hisse) — Hisse Satışı (01.02.2026 tarih, 6000 yevmiye)',
    'İkinci Kişi (1/2 hisse) — Hisse Satışı (01.02.2026 tarih, 6000 yevmiye)',
  ]);
  assert.deepEqual(f.kalkan.filter((e) => e.bolum === 'malik').map((e) => e.tur), ['Malik']);
});

test('farkBul: okunamamış bölüm değişmiş gibi gösterilmez (eski ayrıştırıcı boşlukları)', () => {
  const eski = kopya(ESKI);
  eski.mulkiyet = [];                 // k1 gibi: malik hiç çıkmamış
  eski.ipotekler = [];                // rehin başlığı var ama ipotek çıkmamış
  eski.hamMetin.rehin = 'Ipotek\nAlacaklı Müşterek Mi? Borç';
  const f = duz(K.farkBul(eski, YENI));
  assert.deepEqual(f.atlanan, ['ipotek', 'malik']);
  assert.ok(!f.eklenen.concat(f.kalkan).some((e) => e.bolum === 'ipotek' || e.bolum === 'malik'));
  // Yeni şemanın öz denetimi de bölümü okunamamış sayar
  const yeni = kopya(YENI);
  yeni.denetim = { durum: 'kismi', uyarilar: [{ kod: 'kayit-yok', bolum: 'tasinmazSerh', mesaj: '…' }] };
  assert.ok(duz(K.farkBul(ESKI, yeni)).atlanan.includes('serh'));
  // İpoteklerin bir kısmı kaçmış: ham metinde iki "Ipotek" kutusu, okunan bir ipotek
  const kismi = kopya(ESKI);
  kismi.hamMetin.rehin = 'Ipotek\nAlacaklı\n3334\nIpotek\nAlacaklı\n5555';
  const fk = duz(K.farkBul(kismi, YENI));
  assert.ok(fk.atlanan.includes('ipotek'));
  assert.ok(!fk.eklenen.some((e) => e.bolum === 'ipotek'));
  // Öz denetim şerh satır sayısı tutmuyor dediyse şerhler yine karşılaştırılır, uyarıyla
  const sayiFarki = kopya(YENI);
  sayiFarki.denetim = { durum: 'kismi', uyarilar: [{ kod: 'sayi-farki', bolum: 'mulkiyetSerh', mesaj: '…' }] };
  const fs2 = duz(K.farkBul(ESKI, sayiFarki));
  assert.deepEqual(fs2.supheli, ['serh']);
  assert.ok(fs2.eklenen.some((e) => e.bolum === 'serh'));
  const ks = K.karsilastirmaKur(belge('y', sayiFarki), belge('e', ESKI));
  assert.match(ks.ozet, /Şerh, beyan ve irtifak kayıtları belgelerden birinde eksik okunmuş olabileceğinden/);
  // Hiç okunamamış belge (taranmış PDF): hiçbir şey değişmiş sayılmaz
  const bos = duz(K.farkBul(ESKI, { ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [] }));
  assert.deepEqual([bos.eklenen.length, bos.kalkan.length, bos.degisen.length], [0, 0, 0]);
  assert.deepEqual(bos.atlanan, ['serh', 'ipotek', 'malik']);
});

test('farkBul: eksik alanlara ve bozuk girdiye dayanıklı', () => {
  assert.doesNotThrow(() => K.farkBul(undefined, null));
  assert.doesNotThrow(() => K.farkBul({ tapuKayit: null, tasinmazSerhBeyan: [null, 5, 'x'] }, { ipotekler: [{}] }));
  const f = duz(K.farkBul(ESKI, kopya(ESKI)));
  assert.deepEqual(f.sayi, { eklenen: 0, kalkan: 0, degisen: 0 });
});

test('farkBul: aynı ipotekte bedel değişimi (ipotek tadili) değişen olarak listelenir', () => {
  const yeni = kopya(ESKI);
  yeni.ipotekler[0].borc = '2100000.00 TL';
  yeni.ipotekler[0].alacakli = 'ÖRNEK BANKASI ANONİM ŞİRKETİ';
  const f = duz(K.farkBul(ESKI, yeni));
  assert.deepEqual(f.eklenen, []);
  assert.deepEqual(f.kalkan, []);
  assert.deepEqual(f.degisen.map((d) => [d.anahtar, d.eski, d.yeni]), [['borc', '1.500.000 TL', '2.100.000 TL']]);
});

test('farkBul: aynı tesisli ipotekte yalnız alacaklı değişirse (ör. temlik) değişen olarak listelenir', () => {
  const yeni = kopya(ESKI);
  yeni.ustBilgi.belgeTarihi = '1-12-2026-11:27';
  yeni.ipotekler[0].alacakli = 'BAŞKA ÖRNEK BANKASI A.Ş. VKN:3333333333';   // aynı yevmiye ve tarih
  const f = duz(K.farkBul(ESKI, yeni));
  assert.deepEqual(f.eklenen, []);
  assert.deepEqual(f.kalkan, []);
  assert.deepEqual(f.degisen.map((d) => [d.anahtar, d.alan, d.eski, d.yeni]), [
    ['alacakli', 'İpotek alacaklısı (01.06.2018 tarih, 3334 yevmiye)', 'ÖRNEK BANKASI A.Ş.', 'BAŞKA ÖRNEK BANKASI A.Ş.'],
  ]);
  const k = K.karsilastirmaKur(belge('y', yeni), belge('e', ESKI));
  assert.match(k.ozet, /İpotek kayıtlarında 1 bilgi değişmiştir \(ipotek alacaklısı\)\./);
  assert.doesNotMatch(k.ozet, /tespit edilmemiştir/);
  assert.match(K.kopyaMetni(k), /\n-İpotek alacaklısı \(01\.06\.2018 tarih, 3334 yevmiye\): ÖRNEK BANKASI A\.Ş\. → BAŞKA ÖRNEK BANKASI A\.Ş\./);
  // Bedel de değiştiyse iki satır; alacaklı adı satır etiketinde yeni alacaklıdır
  yeni.ipotekler[0].borc = '2100000.00 TL';
  assert.deepEqual(duz(K.farkBul(ESKI, yeni)).degisen.map((d) => d.alan), [
    'İpotek alacaklısı (01.06.2018 tarih, 3334 yevmiye)',
    'İpotek bedeli (BAŞKA ÖRNEK BANKASI A.Ş., 3334 yevmiye)',
  ]);
});

test('farkBul: alacaklıda yalnız şirket türü yazımı, VKN ya da kimlik no farkı değişiklik sayılmaz', () => {
  for (const [a, b] of [
    ['ÖRNEK BANKASI A.Ş. VKN:1234567890', 'Örnek Bankası Anonim Şirketi'],
    ['ÖRNEK BANKASI T.A.O.', 'ÖRNEK BANKASI TÜRK ANONİM ORTAKLIĞI VKN:1234567890'],
    ['ÖRNEK BANKASI T.A.Ş.', 'Örnek Bankası Türk Anonim Şirketi'],
    ['ÖRNEK YAPI LTD. ŞTİ.', 'ÖRNEK YAPI LİMİTED ŞİRKETİ'],
    ['DENEME KİŞİ : ALİ Oğlu KN:11111111111', 'DENEME KİŞİ : ALİ Oğlu'],
  ]) {
    const eski = kopya(ESKI), yeni = kopya(ESKI);
    eski.ipotekler[0].alacakli = a;
    yeni.ipotekler[0].alacakli = b;
    assert.deepEqual(duz(K.farkBul(eski, yeni)).sayi, { eklenen: 0, kalkan: 0, degisen: 0 }, `${a} ↔ ${b}`);
  }
  // Kişi alacaklının kimlik numarası fark listesine taşınmaz
  const yeni = kopya(ESKI);
  yeni.ipotekler.push({ alacakli: 'DENEME KİŞİ : ALİ Oğlu KN:11111111111', borc: '50000.00 TL', dereceSira: '2/0', tarih: '03-03-2025', yevmiye: '777' });
  const eklenen = duz(K.farkBul(ESKI, yeni)).eklenen;
  assert.equal(eklenen.length, 1);
  assert.match(eklenen[0].aciklama, /^DENEME KİŞİ : ALİ Oğlu lehine 2\. dereceden/);
  assert.doesNotMatch(eklenen[0].aciklama, /KN|11111111111/);
});

test('farkBul: aynı kişinin eşit büyüklükte iki hissesinden satılanı kalkan olarak görünür', () => {
  const ortak = { sn: '111', adSoyad: 'BİRİNCİ ORTAK', hisse: '1/4' };
  const ikinci = { sn: '222', adSoyad: 'İKİNCİ ORTAK', hisse: '1/2', edinmeSebebi: 'Satış', edinmeTarihi: '01-02-2015', edinmeYevmiye: '100' };
  const eski = kopya(ESKI), yeni = kopya(YENI);
  eski.mulkiyet = [
    { ...ortak, edinmeSebebi: 'Satış', edinmeTarihi: '01-02-2015', edinmeYevmiye: '100' },
    { ...ortak, edinmeSebebi: 'İntikal', edinmeTarihi: '05-06-2018', edinmeYevmiye: '200' },
    ikinci,
  ];
  yeni.mulkiyet = [
    { ...ortak, edinmeSebebi: 'İntikal', edinmeTarihi: '05-06-2018', edinmeYevmiye: '200' },
    ikinci,
    { sn: '333', adSoyad: 'ALICI KİŞİ', hisse: '1/4', edinmeSebebi: 'Satış', edinmeTarihi: '03-03-2025', edinmeYevmiye: '300' },
  ];
  const f = duz(K.farkBul(eski, yeni));
  assert.deepEqual(f.eklenen.filter((e) => e.bolum === 'malik').map((e) => e.aciklama),
    ['ALICI KİŞİ (1/4 hisse) — Satış (03.03.2025 tarih, 300 yevmiye)']);
  // Satılan, edinme bilgisi yeni belgede bulunmayan hissedir (İntikal ile edinilen kaldı)
  assert.deepEqual(f.kalkan.filter((e) => e.bolum === 'malik').map((e) => e.aciklama),
    ['BİRİNCİ ORTAK (1/4 hisse) — Satış (01.02.2015 tarih, 100 yevmiye)']);
  assert.match(K.karsilastirmaKur(belge('y', yeni), belge('e', eski)).ozet, /1 malik kaydı eklenmiş, 1 malik kaydı kalkmıştır/);
});

test('farkBul: aynı haciz iki ortağın hissesinde ayrı satırsa birinden kalkması görünür; bölümler arası tekrar bir kez sayılır', () => {
  const haciz = (kisitliMalik) => ({
    tur: 'Şerh', aciklama: 'İcrai Haciz : Örnek 2. İcra Dairesi nin 2025/7 sayılı yazısı (12.03.2025 tarih, 8642 yevmiye)',
    tarih: '12-03-2025', yevmiye: '8642', kisitliMalik,
  });
  const eski = kopya(ESKI), yeni = kopya(ESKI);
  yeni.ustBilgi.belgeTarihi = '1-12-2026-11:27';
  eski.mulkiyetSerhBeyan = [haciz('BİRİNCİ ORTAK'), haciz('İKİNCİ ORTAK')];
  yeni.mulkiyetSerhBeyan = [haciz('İKİNCİ ORTAK')];   // birincinin hissesindeki haciz kalktı
  const f = duz(K.farkBul(eski, yeni));
  assert.deepEqual(f.eklenen, []);
  assert.deepEqual(f.kalkan.map((e) => [e.kategori, e.kisitliMalik]), [['icrai haciz', 'BİRİNCİ ORTAK']]);
  const k = K.karsilastirmaKur(belge('y', yeni), belge('e', eski));
  assert.match(K.kopyaMetni(k), /\n-Şerh: İcrai Haciz .*8642 yevmiye\) \(kısıtlı malik: BİRİNCİ ORTAK\)/);
  assert.match(duz(K.raporVerisiKur(k)).kalkan[0].aciklama, /\(kısıtlı malik: BİRİNCİ ORTAK\)$/);
  // Tek satırlık kayıtta kısıtlı malik metne eklenmez (ayırt etmek gerekmez)
  assert.equal(duz(K.farkBul(ESKI, yeni)).eklenen[0].kisitliMalik, undefined);
  // Kısıtlı maliki okunmamış satırlar (eski ayrıştırıcı): sayı yine doğru
  const e2 = kopya(eski), y2 = kopya(yeni);
  for (const s of [...e2.mulkiyetSerhBeyan, ...y2.mulkiyetSerhBeyan]) s.kisitliMalik = '';
  assert.equal(duz(K.farkBul(e2, y2)).kalkan.length, 1);
  // Aynı kayıt iki bölümde (rehin şerhi ve mülkiyet şerhi) geçiyorsa bir kez sayılır
  const cift = kopya(ESKI);
  cift.mulkiyetSerhBeyan = [kopya(ESKI.ipotekler[0].rehinSerh[0])];
  assert.deepEqual(duz(K.farkBul(cift, ESKI)).sayi, { eklenen: 0, kalkan: 0, degisen: 0 });
  assert.deepEqual(duz(K.farkBul(ESKI, cift)).sayi, { eklenen: 0, kalkan: 0, degisen: 0 });
  // İki ayrı ipoteğin altında aynı rehin şerhi: bölümler arası tekrar gibi bir kez sayılır
  const ikiIpotek = kopya(ESKI);
  ikiIpotek.ipotekler.push({ ...kopya(ESKI.ipotekler[0]), dereceSira: '2/0', yevmiye: '3335' });
  const tekSerh = kopya(ikiIpotek);
  tekSerh.ipotekler[1].rehinSerh = [];
  assert.deepEqual(duz(K.farkBul(ikiIpotek, tekSerh)).sayi, { eklenen: 0, kalkan: 0, degisen: 0 });
});

// --- Karşılaştırma, yön ve özet ------------------------------------------------------
test('karsilastirmaKur: yön her zaman eskiden yeniye; açık belge hangisi olursa olsun aynı fark', () => {
  const e = belge('eski', ESKI), y = belge('yeni', YENI);
  const a = duz(K.karsilastirmaKur(y, e));   // yeni açık, eskiyle karşılaştır
  const b = duz(K.karsilastirmaKur(e, y));   // eski açık, yeniyle karşılaştır
  assert.equal(a.mevcutEski, false);
  assert.equal(b.mevcutEski, true);
  assert.deepEqual(a.fark, b.fark);
  assert.equal(a.eski.id, 'eski');
  assert.equal(b.eski.id, 'eski');
  assert.equal(a.baslik, '02.03.2024 tarihli belgeden 01.12.2026 tarihli belgeye');
  assert.equal(a.eslesme, 'kimlik');
  // ESKI eski okuma motorunun, YENI yeni motorun şemasında: arayüz bunu söyler
  assert.equal(a.motorFarki, true);
  assert.equal(K.karsilastirmaKur(belge('a', ESKI), belge('b', kopya(ESKI))).motorFarki, false);
});

test('karsilastirmaKur: aynı tarihli iki belgede yön yükleme sırasıdır, açık belgeden bağımsızdır ve "terkin" denmez', () => {
  // Aynı belge tarihi: büyük olasılıkla aynı belgenin iki okuması (ör. motor güncellemesinden önce/sonra)
  const ikinci = kopya(ESKI);
  ikinci.tasinmazSerhBeyan.push({ tur: 'İrtifak', aciklama: 'Kaynak hakkı vardır (02.02.2020 tarih, 900 yevmiye)', tarih: '02-02-2020', yevmiye: '900' });
  const once = belge('d1764500000000' + '5', ESKI, { eklenme: '01.12.2026 09:00:00' });
  const sonra = belge('d1765200000000' + '7', ikinci, { eklenme: '09.12.2026 09:00:00' });
  const a = duz(K.karsilastirmaKur(sonra, once)), b = duz(K.karsilastirmaKur(once, sonra));
  assert.equal(a.esTarih, true);
  assert.deepEqual(a.fark, b.fark);
  assert.equal(a.eski.id, once.id);
  assert.equal(b.eski.id, once.id);
  assert.deepEqual(a.fark.sayi, { eklenen: 1, kalkan: 0, degisen: 0 });
  assert.equal(a.baslik, '02.03.2024 09:15 tarihli iki belge (önce yüklenenden sonra yüklenene)');
  assert.equal(a.baslik, b.baslik);
  assert.equal(a.ozet, b.ozet);
  assert.match(a.ozet, /^02\.03\.2024 09:15 tarihli iki takyidat belgesi karşılaştırılmıştır\. Belgelerin tarihi aynı/);
  assert.match(a.ozet, /Sonra yüklenen belgede 1 adet takyidat kaydı fazladır \(1 irtifak\)\./);
  assert.doesNotMatch(a.ozet, /terkin|eklenmiştir|kalkmıştır|değişmiştir|Bu süre içinde/);

  // Ters durum: sonra yüklenen okumada bir kayıt eksik → "terkin edilmiş" denmez, Word verisi işaretlidir
  const ters = K.karsilastirmaKur(
    belge('d1765200000000' + '9', ESKI, { eklenme: '09.12.2026 10:00:00' }),
    belge('d1764500000000' + '1', ikinci, { eklenme: '01.12.2026 09:00:00' }));
  assert.match(ters.ozet, /Önce yüklenen belgedeki 1 adet takyidat kaydı sonra yüklenen belgede yer almamaktadır \(1 irtifak\)\./);
  const kopyaM = K.kopyaMetni(ters);
  assert.doesNotMatch(ters.ozet + kopyaM, /terkin/);
  assert.match(kopyaM, /\nYalnızca önce yüklenen belgede yer alan kayıtlar:\n-İrtifak: Kaynak hakkı/);
  assert.equal(duz(K.raporVerisiKur(ters)).ayniTarih, true);
  assert.equal(duz(K.raporVerisiKur(K.karsilastirmaKur(belge('y', YENI), belge('e', ESKI)))).ayniTarih, undefined);

  // Eklenme metni de eşitse kimlikteki zaman damgası, o da yoksa kimlik belirler: yön yine sabit
  const x = belge('x', ESKI), y = belge('y', ikinci);
  assert.equal(K.karsilastirmaKur(x, y).eski.id, K.karsilastirmaKur(y, x).eski.id);
  const d1 = belge('d1765200000000' + '12', ESKI), d2 = belge('d1765200000999' + '3', ikinci);
  assert.equal(K.karsilastirmaKur(d1, d2).eski.id, d1.id);
  assert.equal(K.karsilastirmaKur(d2, d1).eski.id, d1.id);
  // Farklı tarihli belgeler: tarih sırası ve "eklenen/terkin" dili sürer
  assert.equal(K.karsilastirmaKur(belge('y', YENI), belge('e', ESKI)).esTarih, false);
});

test('özet metni: tarihler, sınıf sayıları, kategori dağılımı', () => {
  const k = K.karsilastirmaKur(belge('yeni', YENI), belge('eski', ESKI));
  assert.equal(k.ozet,
    '02.03.2024 tarihli takyidat belgesi ile 01.12.2026 tarihli takyidat belgesi karşılaştırılmıştır. '
    + 'Bu süre içinde 2 adet takyidat kaydı eklenmiştir (1 ihtiyati haciz ve 1 ipotek). '
    + '2 adet takyidat kaydı terkin edilmiş ya da yeni belgede yer almamaktadır (1 icrai haciz ve 1 ipotek). '
    + 'Tapu kaydında 2 bilgi değişmiştir (Zemin Tipi ve Cilt/Sayfa No).');
  const sonraki = kopya(ESKI); sonraki.ustBilgi.belgeTarihi = '5-6-2025-10:00';
  const ayni = K.karsilastirmaKur(belge('a', ESKI), belge('b', sonraki));
  assert.match(ayni.ozet, /bilgilerinde değişiklik tespit edilmemiştir\.$/);
  // Aynı belge tarihi: "değişiklik" değil "fark" denir (aynı belgenin iki okuması olabilir)
  assert.match(K.karsilastirmaKur(belge('a', ESKI), belge('b', kopya(ESKI))).ozet, /bilgilerinde fark tespit edilmemiştir\.$/);
  // Elle seçilmiş eşleşmeyen belge: metin bunu açıkça söyler
  const yabanci = kopya(ESKI); yabanci.tapuKayit.tasinmazKimlikNo = '42';
  assert.match(K.karsilastirmaKur(belge('a', ESKI), belge('y', yabanci)).ozet, /taşınmaz bilgileri eşleşmemektedir/);
  assert.doesNotMatch(k.ozet, /eşleşmemektedir/);
  // Belge tarihi yoksa yükleme tarihi olduğu söylenir
  const tarihsiz = belge('t', { ...kopya(ESKI), ustBilgi: {} }, { eklenme: '05.05.2025 10:00:00' });
  assert.equal(K.karsilastirmaKur(belge('y', YENI), tarihsiz).baslik,
    '05.05.2025 tarihinde yüklenen belgeden 01.12.2026 tarihli belgeye');
});

test('özet metni: farklı biçimler (Web Tapu / banka) belirtilir', () => {
  const banka = kopya(YENI);
  delete banka.bicim;
  banka.ustBilgi = { kaynak: 'Banka TAKBİS raporu', belgeTarihi: '07-11-2026 16:42:05' };
  const k = K.karsilastirmaKur(belge('b', banka), belge('e', ESKI));
  assert.match(k.ozet, /biri Web Tapu, diğeri banka TAKBİS raporu/);
});

test('kopyaMetni ve raporVerisiKur: PLAN.md §5 şablon biçimi', () => {
  const k = K.karsilastirmaKur(belge('yeni', YENI), belge('eski', ESKI));
  const metin = K.kopyaMetni(k);
  assert.ok(metin.startsWith(k.ozet));
  assert.match(metin, /\nEklenen kayıtlar:\n-Şerh: İhtiyati Haciz/);
  assert.match(metin, /\nKalkan \(terkin edilen\) kayıtlar:\n-Şerh: İcrai Haciz .* \(terkin: Haczin Kaldırılması 02-10-2025 7777\)/);
  assert.match(metin, /\nDeğişen bilgiler:\n-Zemin Tipi: KatIrtifaki → Kat Mülkiyeti/);

  const r = duz(K.raporVerisiKur(k));
  assert.deepEqual(Object.keys(r).sort(), ['baslik', 'degisen', 'eklenen', 'kalkan', 'onceki', 'ozet', 'yeni']);
  assert.deepEqual(r.onceki, { dosyaAdi: 'eski.pdf', tarih: '02.03.2024' });
  assert.deepEqual(Object.keys(r.eklenen[0]), ['tur', 'aciklama']);
  assert.deepEqual(Object.keys(r.degisen[0]), ['alan', 'eski', 'yeni']);
  assert.equal(r.ozet, k.ozet);
});

// --- Aday seçimi -------------------------------------------------------------------
test('secimDurumu: varsayılan bir önceki belge; yoksa en yakın daha yeni; seçim kalıcı', () => {
  const tarihli = (id, t) => belge(id, { ...kopya(ESKI), ustBilgi: { belgeTarihi: t } });
  const b2022 = tarihli('b2022', '1-1-2022-10:00');
  const b2024 = tarihli('b2024', '1-1-2024-10:00');
  const b2025 = tarihli('b2025', '1-1-2025-10:00');
  const b2026 = tarihli('b2026', '1-1-2026-10:00');
  const yabanci = belge('yabanci', { ...kopya(ESKI), tapuKayit: { ...ESKI.tapuKayit, tasinmazKimlikNo: '42' } });
  const gecmis = [b2026, yabanci, b2022, b2025, b2024];

  let d = K.secimDurumu(b2025, gecmis);
  assert.equal(d.secili.item.id, 'b2024');
  assert.equal(d.tur, 'varsayilan');
  assert.deepEqual(duz(d.adaylar.map((a) => a.item.id)), ['b2026', 'b2024', 'b2022']);
  assert.deepEqual(duz(d.digerleri.map((a) => a.item.id)), ['yabanci']);

  d = K.secimDurumu(b2022, gecmis);   // en eskisi açık: en yakın daha yeni
  assert.equal(d.secili.item.id, 'b2024');

  b2025.ekler = { karsilastir: { oncekiId: 'b2022', rapora: true } };
  d = K.secimDurumu(b2025, gecmis);
  assert.equal(d.secili.item.id, 'b2022');
  assert.equal(d.tur, 'secilen');
  assert.equal(d.rapora, true);

  b2025.ekler.karsilastir.oncekiId = 'yabanci';   // eşleşmeyen belge elle seçilmiş
  assert.equal(K.secimDurumu(b2025, gecmis).tur, 'elle');

  b2025.ekler.karsilastir.oncekiId = 'silinmis';  // seçilen belge geçmişten silinmiş
  assert.equal(K.secimDurumu(b2025, gecmis).secili.item.id, 'b2024');

  assert.equal(K.secimDurumu(yabanci, gecmis).secili, null);
});

// --- Eklenti kancaları (sahte kayıt defteriyle) --------------------------------------
test('eklenti: kaydolur; html adaysız ipucu / karşılaştırma gösterir; rapor verisi anahtara bağlı', () => {
  const kayit = [];
  const dinleyici = [];
  const gecmis = [];
  const yardimci = {
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    ic: (ad) => `<svg class="ico"><use href="#i-${ad}"/></svg>`,
  };
  const ek = {
    kaydet: (e) => kayit.push(e),
    dinle: (o, f) => dinleyici.push([o, f]),
    gecmis: () => gecmis,
    yardimci,
    veriYaz(item, ad, deger) { item.ekler = item.ekler || {}; if (deger === undefined) delete item.ekler[ad]; else item.ekler[ad] = deger; },
  };
  yukle(ek);
  assert.equal(kayit.length, 1);
  const e = kayit[0];
  assert.equal(e.ad, 'karsilastir');
  assert.equal(e.yer, 'analiz');
  assert.equal(e.baslik, 'Önceki Takyidatla Karşılaştırma');

  const yeni = belge('yeni', YENI);
  gecmis.push(yeni);
  assert.match(e.html(yeni), /Geçmişte bu taşınmaza ait başka belge yok/);
  assert.equal(e.raporVerisi(yeni), null);

  const eski = belge('eski', ESKI);
  gecmis.push(eski);
  const h = e.html(yeni);
  assert.match(h, /<b class="veri">02\.03\.2024<\/b> tarihli belgeden <b class="veri">01\.12\.2026<\/b> tarihli belgeye/);
  assert.match(h, /<b>2<\/b> eklenen/);
  assert.match(h, /class="karne-madde kr-m kr-kalkan"/);
  assert.match(h, /data-kr="rapora"/);
  assert.match(h, /<label class="etiket" for="kr-yeni-sec">Karşılaştırılan belge<\/label>/);
  assert.match(h, /önceki okuma motoruyla işlenmiş/);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  assert.equal(e.raporVerisi(yeni), null);   // anahtar kapalı

  yeni.ekler = { karsilastir: { oncekiId: 'eski', rapora: true } };
  const r = duz(e.raporVerisi(yeni));
  assert.equal(r.onceki.dosyaAdi, 'eski.pdf');
  assert.equal(r.eklenen.length, 2);
  assert.deepEqual(duz(e.sablonVerisi(yeni)), r);

  // Karşılaştırılan belge silinince seçim bırakılır, anahtar korunur
  const [olay, fn] = dinleyici.find(([o]) => o === 'belgeSilindi');
  assert.equal(olay, 'belgeSilindi');
  gecmis.splice(gecmis.indexOf(eski), 1);
  fn({ id: 'eski' });
  assert.deepEqual(duz(yeni.ekler.karsilastir), { oncekiId: null, rapora: true });
  assert.equal(e.raporVerisi(yeni), null);   // başka aday yok
});

test('eklenti html: kullanıcı verisi kaçışlanır', () => {
  const kayit = [];
  const gecmis = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  yukle({ kaydet: (x) => kayit.push(x), dinle() {}, gecmis: () => gecmis, yardimci: { esc, ic: () => '' } });
  const kotu = kopya(YENI);
  kotu.tasinmazSerhBeyan.push({ tur: '<img src=x onerror=alert(1)>', aciklama: '<script>alert(1)</script>', yevmiye: '9', tarih: '01-01-2026' });
  const a = belge('a"x', kotu, { dosyaAdi: '<b>kotu</b>.pdf' });
  gecmis.push(a, belge('b', ESKI));
  const h = kayit[0].html(a);
  assert.doesNotMatch(h, /<script>|<img |<b>kotu/);
  assert.match(h, /&lt;script&gt;/);
});

test('eklenti html: aynı tarihli belgede tarafsız etiketler; çok satırlı şerhte kısıtlı malik görünür', () => {
  const kayit = [];
  const gecmis = [];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  yukle({ kaydet: (x) => kayit.push(x), dinle() {}, gecmis: () => gecmis, yardimci: { esc, ic: (ad) => `[${ad}]` } });
  const ikinci = kopya(ESKI);
  ikinci.tasinmazSerhBeyan.push({ tur: 'İrtifak', aciklama: 'Kaynak hakkı vardır (02.02.2020 tarih, 900 yevmiye)', tarih: '02-02-2020', yevmiye: '900' });
  const once = belge('d1764500000000' + '5', ESKI, { eklenme: '01.12.2026 09:00:00' });
  const sonra = belge('d1765200000000' + '7', ikinci, { eklenme: '09.12.2026 09:00:00' });
  gecmis.push(sonra, once);
  for (const acik of [sonra, once]) {
    const h = kayit[0].html(acik);
    assert.match(h, /class="kr-blok kr-esit"/);
    assert.match(h, /İki belgenin tarihi aynı/);
    assert.match(h, /<b>1<\/b> yalnız sonrakinde/);
    assert.match(h, /<b>0<\/b> yalnız öncekinde/);
    assert.match(h, /\[plus\]Sonrakinde/);
    assert.doesNotMatch(h, /kalkan \(terkin\)|Açık belge daha eski|terkin edilmiş/);
  }
  // Farklı tarihli belgeler: alışılmış etiketler
  const yeni = belge('yeni', YENI);
  gecmis.push(yeni);
  kayit[0].html(yeni);
  const h2 = kayit[0].html(Object.assign(yeni, { ekler: { karsilastir: { oncekiId: once.id } } }));
  assert.match(h2, /<b>2<\/b> kalkan \(terkin\)/);
  assert.doesNotMatch(h2, /kr-esit|İki belgenin tarihi aynı/);
  // İki ortağın hissesindeki aynı haciz: kalkan satırında kısıtlı malik meta bilgisi
  const haciz = (km) => ({ tur: 'Şerh', aciklama: 'İcrai Haciz : Örnek dosya 2025/7 (12.03.2025 tarih, 8642 yevmiye)', tarih: '12-03-2025', yevmiye: '8642', kisitliMalik: km });
  const e2 = kopya(ESKI), y2 = kopya(ESKI);
  y2.ustBilgi.belgeTarihi = '1-12-2026-11:27';
  e2.mulkiyetSerhBeyan = [haciz('BİRİNCİ ORTAK'), haciz('İKİNCİ ORTAK')];
  y2.mulkiyetSerhBeyan = [haciz('İKİNCİ ORTAK')];
  gecmis.length = 0;
  const yb = belge('yb', y2), eb = belge('eb', e2);
  gecmis.push(yb, eb);
  assert.match(kayit[0].html(yb), /kısıtlı malik: BİRİNCİ ORTAK/);
});

// --- Word eki --------------------------------------------------------------------
test('Word eki: TAKYİDAT DEĞİŞİKLİKLERİ bölümü takyidat metninin ardına girer', async () => {
  const { olusturRapor } = await import('../src/rapor.js');
  const k = K.karsilastirmaKur(belge('yeni', YENI), belge('eski', ESKI));
  const veri = duz(K.raporVerisiKur(k));
  const buf = await olusturRapor({
    dosyaAdi: '2026-DNM-1 takbis.pdf', raporMetni: 'TAPU TAKYİDAT BİLGİLERİ\nTakyidatlar', tapuKayit: {}, mulkiyet: [],
    ekler: { karsilastir: veri },
  });
  const xml = new PizZip(buf).file('word/document.xml').asText();
  const metin = xml.replace(/<[^>]+>/g, '');
  const i = metin.indexOf('TAKYİDAT DEĞİŞİKLİKLERİ');
  assert.ok(i > metin.indexOf('Takyidatlar'), 'bölüm takyidat metninin ardında');
  assert.ok(i < metin.indexOf('BÖLGE ÖZELLİKLERİ'), 'uzman bölümlerinden önce');
  assert.ok(metin.includes('Bu süre içinde 2 adet takyidat kaydı eklenmiştir'));
  assert.ok(metin.includes('Eklenen kayıtlar:'));
  assert.ok(metin.includes('Zemin Tipi: KatIrtifaki → Kat Mülkiyeti'));
  assert.ok(xml.includes('<w:numPr>'), 'maddeler madde imli');
});

async function raporXml(veri) {
  const { olusturRapor } = await import('../src/rapor.js');
  const buf = await olusturRapor({
    dosyaAdi: '2026-DNM-1 takbis.pdf', raporMetni: 'TAPU TAKYİDAT BİLGİLERİ\nTakyidatlar', tapuKayit: {}, mulkiyet: [],
    ekler: { karsilastir: veri },
  });
  return new PizZip(buf).file('word/document.xml').asText();
}

test('Word eki: aynı tarihli iki belgede tarafsız grup başlıkları; başlıklar kopya metniyle aynı', async () => {
  const ikinci = kopya(ESKI);
  ikinci.tasinmazSerhBeyan.push({ tur: 'İrtifak', aciklama: 'Kaynak hakkı vardır (02.02.2020 tarih, 900 yevmiye)', tarih: '02-02-2020', yevmiye: '900' });
  ikinci.tapuKayit.ciltSayfaNo = '12/1151';
  for (const [k, beklenen, olmamali] of [
    [K.karsilastirmaKur(belge('b', ESKI, { eklenme: '09.12.2026 10:00:00' }), belge('a', ikinci, { eklenme: '01.12.2026 09:00:00' })),
      ['Yalnızca önce yüklenen belgede yer alan kayıtlar:', 'İki belgede farklı olan bilgiler:'], /terkin|Kalkan|Değişen bilgiler|eklenmiştir/],
    [K.karsilastirmaKur(belge('y', YENI), belge('e', ESKI)),
      ['Eklenen kayıtlar:', 'Kalkan (terkin edilen) kayıtlar:', 'Değişen bilgiler:'], /Yalnızca|farklı olan/],
  ]) {
    const metin = (await raporXml(duz(K.raporVerisiKur(k)))).replace(/<[^>]+>/g, '');
    const bolum = metin.slice(metin.indexOf('TAKYİDAT DEĞİŞİKLİKLERİ'), metin.indexOf('BÖLGE ÖZELLİKLERİ'));
    for (const b of beklenen) assert.ok(bolum.includes(b), b);
    assert.doesNotMatch(bolum, olmamali);
    for (const satir of K.kopyaMetni(k).split('\n').filter((s) => /:$/.test(s))) assert.ok(bolum.includes(satir), satir);
  }
});

test('Word eki: XML 1.0 da geçersiz denetim karakterleri atılır, belge bozulmaz', async () => {
  const xml = await raporXml({
    ozet: 'Kontrol \u0001 \u0008 karakteri￾￿', eklenen: [{ tur: 'Şerh\u0002', aciklama: 'x\u0000y\u001Fz' }],
    degisen: [{ alan: 'a\u0007b', eski: '1\u000B', yeni: '2\u000C' }],
  });
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/);
  const metin = xml.replace(/<[^>]+>/g, '');
  assert.ok(metin.includes('Kontrol karakteri'));
  assert.ok(metin.includes('Şerh: xyz'));
  assert.ok(metin.includes('ab: 1 → 2'));
});

test('Word eki: bozuk/boş veri raporu düşürmez, boş bölüm basılmaz', async () => {
  const ek = (await import('../src/rapor-ekleri/karsilastir.js')).default;
  const docx = await import('docx');
  const y = {
    docx, FONT: 'Calibri',
    baslik: (t) => new docx.Paragraph({ children: [new docx.TextRun(t)] }),
    p: (t) => new docx.Paragraph({ children: [new docx.TextRun(t)] }),
  };
  assert.deepEqual(ek.kur(null, y), []);
  assert.deepEqual(ek.kur({ eklenen: 'x', kalkan: [null], degisen: [{}] }, y), []);
  assert.equal(ek.kur({ ozet: 'Değişiklik yok.', eklenen: [{ tur: 5, aciklama: { a: 1 } }] }, y).length, 2);
  const uzun = ek.kur({ eklenen: Array.from({ length: 2000 }, (_, i) => ({ tur: 'Şerh', aciklama: 'k' + i })) }, y);
  assert.equal(uzun.length, 1 + 1 + 500);   // başlık + grup başlığı + en çok 500 madde
});
