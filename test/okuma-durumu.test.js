/**
 * Okuma durumu (src/belge/okuma-durumu.js): saf fonksiyon, sayaçların girdisi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { okumaDurumu, bicimBul, denetimKodlari, UYARI_ADLARI } from '../src/belge/okuma-durumu.js';
import { belgeCoz } from '../src/belge/index.js';

const bosVeri = () => ({
  ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [],
  hamMetin: { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
});
const okunan = (veri, ek = {}) => ({ sayfaSayisi: 3, veri, ...ek });

test('istisna: hata', () => {
  const d = okumaDurumu(null, new Error('bad XRef entry'));
  assert.equal(d.durum, 'hata');
  assert.deepEqual(d.uyariKodlari, ['istisna']);
});

test('metin katmanı yok: taranmış', () => {
  const d = okumaDurumu(okunan(bosVeri(), { uyari: 'Belgeden yalnızca 0 karakter metin okunabildi (2 sayfa).' }));
  assert.equal(d.durum, 'taranmis');
  assert.deepEqual(d.uyariKodlari, ['metin-yok']);
});

test('hiçbir bölüm yok: boş', () => {
  assert.equal(okumaDurumu(okunan(bosVeri())).durum, 'bos');
});

test('ada/parsel yoksa kısmi', () => {
  const v = bosVeri();
  v.tapuKayit = { zeminTipi: 'KatIrtifaki', ilIlce: 'X/Y' };
  const d = okumaDurumu(okunan(v));
  assert.equal(d.durum, 'kismi');
  assert.ok(d.uyariKodlari.includes('ada-parsel-yok'));
});

test('ipotek başlığı var ama ipotek 0: kısmi', () => {
  const v = bosVeri();
  v.tapuKayit = { adaParsel: '101/7' };
  v.hamMetin.rehin = 'Ipotek\nAlacaklıMüşterek\n(SN:1) ÖRNEK BANKASI A.Ş.';
  const d = okumaDurumu(okunan(v));
  assert.equal(d.durum, 'kismi');
  assert.deepEqual(d.uyariKodlari, ['ipotek-okunamadi']);
  // Banka biçiminin "İpotek" satırı da başlık sayılır
  v.hamMetin.rehin = 'İpotek\nAlacaklıBorçDerece';
  assert.deepEqual(okumaDurumu(okunan(v)).uyariKodlari, ['ipotek-okunamadi']);
});

test('malik ve şerh başlığı varken kayıt 0: kısmi', () => {
  const v = bosVeri();
  v.tapuKayit = { adaParsel: '101/7' };
  v.hamMetin.mulkiyet = '(Hisse) Sistem No\n123(SN:9) ÖRNEK';
  v.hamMetin.tasinmazSerh = 'Ş/B/İ Açıklama\nBeyanYönetim Planı';
  const d = okumaDurumu(okunan(v));
  assert.equal(d.durum, 'kismi');
  assert.deepEqual(d.uyariKodlari.sort(), ['malik-okunamadi', 'serh-okunamadi']);
});

test('her şey yerinde: tam', () => {
  const v = bosVeri();
  v.tapuKayit = { adaParsel: '101/7' };
  v.mulkiyet = [{ sn: '1', hisse: '1/1' }];
  v.ipotekler = [{ borc: '1000.00 TL' }];
  v.hamMetin.rehin = 'Ipotek\n...';
  v.hamMetin.mulkiyet = '(SN:1) ÖRNEK';
  const d = okumaDurumu(okunan(v));
  assert.equal(d.durum, 'tam');
  assert.deepEqual(d.uyariKodlari, []);
  assert.equal(d.bicim, 'webtapu');
  assert.equal(d.sayfa, 3);
});

test('yeni motorun öz denetimi varsa o kullanılır', () => {
  const v = bosVeri();
  v.bicim = { id: 'banka-garanti', ad: 'Garanti', guven: 0.9 };
  v.ocr = { motor: 'tesseract', dil: 'tur', ortalamaGuven: 88, sayfalar: [1] };
  v.denetim = { durum: 'kismi', uyarilar: [{ kod: 'edinme-eksik', mesaj: '…', bolum: 'mulkiyet' }, { kod: 'edinme-eksik' }] };
  const d = okumaDurumu(okunan(v, { uyari: 'OCR ile okundu' }));
  assert.equal(d.durum, 'kismi');
  assert.deepEqual(d.uyariKodlari, ['edinme-eksik']);
  assert.equal(d.bicim, 'banka-garanti');
  assert.equal(d.ocr, true);
});

test('biçim tahmini (eski motor)', () => {
  assert.equal(bicimBul({ ...bosVeri(), ustBilgi: { kaynak: 'Banka TAKBİS raporu' } }), 'banka');
  assert.equal(bicimBul(bosVeri()), 'bilinmiyor');
  assert.equal(bicimBul({ ...bosVeri(), tapuKayit: { adaParsel: '1/1' } }), 'webtapu');
});

test('her uyarı kodunun Türkçe adı var', () => {
  for (const k of ['istisna', 'metin-yok', 'bolum-yok', 'ada-parsel-yok', 'ipotek-okunamadi', 'malik-okunamadi', 'serh-okunamadi']) {
    assert.ok(UYARI_ADLARI[k], k);
  }
});

// ---------------------------------------------------------------------------
// Okuma motorunun öz denetimi (src/belge/denetim.js) → panel kodları
// ---------------------------------------------------------------------------
const denetimli = (uyarilar, durum = 'kismi', ek = {}) => ({
  ...bosVeri(), bicim: { id: 'webtapu', ad: 'Web Tapu (TKGM)', guven: 1 }, tapuKayit: { adaParsel: '101/7', ilIlce: 'X/Y' },
  denetim: { durum, uyarilar: uyarilar.map(([kod, bolum]) => ({ kod, bolum, mesaj: '…' })) }, ...ek,
});

test('öz denetim: metin katmanı olmayan belge "boş" değil "taranmış"', () => {
  // Gerçek akış: sayfalarda metin yok → belgeCoz uyarı ve denetim üretir
  const bos = { no: 1, genislik: 595, yukseklik: 842, ogeler: [], cizgiler: { yatay: [], dikey: [] } };
  const okunan = belgeCoz({ sayfaSayisi: 2, sayfalar: [bos, { ...bos, no: 2 }] });
  assert.equal(okunan.veri.denetim.durum, 'bos');
  assert.deepEqual(okumaDurumu(okunan), { durum: 'taranmis', uyariKodlari: ['metin-yok'], bicim: 'bilinmiyor', sayfa: 2, ocr: false });
  // OCR ile okunmuşsa denetimin kendi durumu geçerlidir
  const ocrli = okunan.veri;
  ocrli.ocr = { motor: 'tesseract', dil: 'tur', ortalamaGuven: 80, sayfalar: [1, 2] };
  assert.equal(okumaDurumu({ ...okunan, veri: ocrli }).durum, 'bos');
});

test('öz denetim: tanınmayan biçim boş, birden çok tapu kaydı kısmi', () => {
  assert.deepEqual(okumaDurumu(okunan(denetimli([['bicim-bilinmiyor', 'belge']], 'bos'))).uyariKodlari, ['bicim-bilinmiyor']);
  assert.equal(okumaDurumu(okunan(denetimli([['bicim-bilinmiyor', 'belge']], 'bos'))).durum, 'bos');
  const d = okumaDurumu(okunan(denetimli([['coklu-belge', 'belge']])));
  assert.equal(d.durum, 'kismi');
  assert.deepEqual(d.uyariKodlari, ['coklu-belge']);
});

test('öz denetim: bölüme bağlı uyarılar eski motorla aynı anlamdaki koda iner', () => {
  const v = denetimli([
    ['kayit-yok', 'rehin'], ['kayit-yok', 'mulkiyet'], ['bolum-yok', 'mulkiyet'], ['kayit-yok', 'tasinmazSerh'],
    ['kayit-yok', 'mulkiyetSerh'], ['sayi-farki', 'rehin'], ['sayi-farki', 'tasinmazSerh'], ['eksik-alan', 'mulkiyet'],
  ]);
  assert.deepEqual(denetimKodlari(v), [
    'ipotek-okunamadi', 'malik-okunamadi', 'serh-okunamadi', 'mulkiyet-serh-okunamadi',
    'sayi-farki-ipotek', 'sayi-farki-serh', 'eksik-alan-malik',
  ]);
});

test('öz denetim: eksik temel alan veriden ayırt edilir; tanınmayan kod olduğu gibi geçer', () => {
  const v = denetimli([['alan-yok', 'tapuKayit'], ['alan-yok', 'tapuKayit'], ['alan-yok', 'ustBilgi'], ['ocr-guven-dusuk', 'belge']]);
  v.tapuKayit = { zeminTipi: 'KatIrtifaki' };
  assert.deepEqual(denetimKodlari(v), ['ada-parsel-yok', 'il-ilce-yok', 'belge-tarihi-yok', 'ocr-guven-dusuk']);
  v.tapuKayit = { adaParsel: '1/2' };
  assert.deepEqual(denetimKodlari(v), ['il-ilce-yok', 'belge-tarihi-yok', 'ocr-guven-dusuk']);
});

test('öz denetimden çıkabilecek her kodun panelde Türkçe adı var', () => {
  const bolumler = ['belge', 'ustBilgi', 'tapuKayit', 'tasinmazSerh', 'mulkiyet', 'mulkiyetSerh', 'rehin'];
  const kodlar = ['metin-yok', 'bicim-bilinmiyor', 'coklu-belge', 'alan-yok', 'kayit-yok', 'sayi-farki', 'bolum-yok', 'eksik-alan'];
  const v = denetimli(kodlar.flatMap((k) => bolumler.map((b) => [k, b])));
  v.tapuKayit = {};
  for (const k of denetimKodlari(v)) {
    assert.ok(UYARI_ADLARI[k], `adı yok: ${k}`);
    assert.match(k, /^[a-z0-9-]{1,40}$/, 'sayaç kodu biçimi');
  }
});
