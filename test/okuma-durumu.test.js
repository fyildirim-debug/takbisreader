/**
 * Okuma durumu (src/belge/okuma-durumu.js): saf fonksiyon, sayaçların girdisi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { okumaDurumu, bicimBul, UYARI_ADLARI } from '../src/belge/okuma-durumu.js';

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
