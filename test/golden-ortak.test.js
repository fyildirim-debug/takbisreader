/**
 * Golden karşılaştırma yardımcıları: normalleştirme ve alan düzeyinde fark.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normallestir, farklar, farkSatiri, alanKalibi, hizaliFarklar, hizaliFarkSatiri, listeEsle, farkGosterimi,
} from './yardimci/golden-ortak.js';

test('normalleştirme: anahtar sırası sabit, kaynak 0,1 pt, oynak alan yok', () => {
  const n = normallestir({
    veri: {
      z: 1, a: 2, sureMs: 812,
      kaynak: { tapuKayit: { adaParsel: [{ s: 1, k: [588.04999, 400.9301, 31.93, 12.0001] }] } },
      ipotekler: [{ borc: '1.00 TL', kaynak: [{ s: 2, k: [10.26, 20.24, 5, 5] }], sure: 'F.B.K.' }],
    },
  });
  assert.deepEqual(Object.keys(n.veri), ['a', 'ipotekler', 'kaynak', 'z']);
  assert.deepEqual(n.veri.kaynak.tapuKayit.adaParsel[0].k, [588, 400.9, 31.9, 12]);
  assert.deepEqual(n.veri.ipotekler[0].kaynak[0].k, [10.3, 20.2, 5, 5]);
  assert.ok(!('sureMs' in n.veri));
  // İpoteğin süresi ("F.B.K.") veridir; ölçülen süreyle (sureMs) karıştırılmamalı
  assert.equal(n.veri.ipotekler[0].sure, 'F.B.K.');
});

test('farklar: alan yolu, kayıt sayısı ve eklenen/çıkan kayıt', () => {
  const eski = { veri: { ipotekler: [{ borc: '25000.00 TL' }, { borc: '1.00 TL' }], tapuKayit: { adaParsel: '101/7' } } };
  const yeni = { veri: { ipotekler: [{ borc: '250000.00 TL' }, { borc: '1.00 TL' }, { borc: '2.00 TL' }], tapuKayit: {} } };
  const f = farklar(eski, yeni);
  const yollar = f.map((x) => x.yol);
  assert.ok(yollar.includes('veri.ipotekler[0].borc'));
  assert.ok(yollar.includes('veri.ipotekler[uzunluk]'));
  assert.ok(yollar.includes('veri.ipotekler[2]'));
  assert.ok(yollar.includes('veri.tapuKayit.adaParsel'));
  const satir = farkSatiri('webtapu-ipotek-iki', f.find((x) => x.yol === 'veri.ipotekler[0].borc'));
  assert.equal(satir, "webtapu-ipotek-iki ipotekler[0].borc: '25000.00 TL' → '250000.00 TL'");
  assert.equal(alanKalibi('veri.ipotekler[12].hisse.tasinmaz'), 'ipotekler[*].hisse.tasinmaz');
  assert.deepEqual(farklar({ a: [1, { b: 'x' }] }, { a: [1, { b: 'x' }] }), []);
});

// ---------------------------------------------------------------------------
// Hizalı fark
// ---------------------------------------------------------------------------
const ipotek = (yevmiye, tarih, alacakli, borc) => ({ yevmiye, tarih, alacakli, borc, faiz: '' });
const serh = (tur, tarih, yevmiye, aciklama) => ({ tur, tarih, yevmiye, aciklama });

test('hizalı fark: başa eklenen ipotek yalnızca "eklenen kayıt"; sonrakiler değişmiş görünmez', () => {
  const eski = { veri: { ipotekler: [ipotek('111', '01-01-2020', 'A BANKASI', '10.00 TL'), ipotek('222', '02-02-2021', 'B BANKASI', '20.00 TL')] } };
  const yeni = { veri: { ipotekler: [ipotek('99', '05-05-2019', 'C KİŞİ', '5.00 TL'), ...eski.veri.ipotekler] } };
  // Sırayla eşleme her alanı "değişti" sayardı
  assert.ok(farklar(eski, yeni).length > 4);
  const f = hizaliFarklar(eski, yeni);
  assert.deepEqual(f.map((x) => [x.sinif, x.yol]), [['eklenen-kayit', 'veri.ipotekler[0]']]);
  assert.equal(f[0].kimlik, 'yev 99 · 05-05-2019 · C KİŞİ');
  assert.match(hizaliFarkSatiri(f[0]), /^\+ eklenen kayıt {2}ipotekler\[0\] ‹yev 99 · 05-05-2019 · C KİŞİ›: C KİŞİ — 5\.00 TL$/);
});

test('hizalı fark: şerh/beyan tür + yevmiye + tarih ile eşlenir; sınıflar', () => {
  const eski = {
    veri: {
      tasinmazSerhBeyan: [serh('Beyan', '01-01-2020', '10', 'Yönetim Planı - (01.01.2020 tarih, 10 yevmiye)'), serh('Şerh', '02-02-2020', '20', 'Haciz')],
      mulkiyet: [{ sn: '5', adSoyad: 'ÖRNEK', hisse: '1/2', edinmeSebebi: '' }, { sn: '6', adSoyad: 'DİĞER', hisse: '1/2', edinmeSebebi: 'Satış' }],
      hamMetin: { rehin: 'eski' },
    },
  };
  const yeni = {
    veri: {
      // sıra değişti, birinin açıklaması düzeldi, bir kayıt kalktı, biri eklendi
      tasinmazSerhBeyan: [serh('İrtifak', '03-03-2020', '30', 'Geçit hakkı'), serh('Beyan', '01-01-2020', '10', 'Yönetim Planı (01.01.2020 tarih, 10 yevmiye)')],
      mulkiyet: [{ sn: '6', adSoyad: 'DİĞER', hisse: '1/2', edinmeSebebi: 'Satış', kaynak: [] }, { sn: '5', adSoyad: 'ÖRNEK', hisse: '1/2', edinmeSebebi: 'Miras', kaynak: [] }],
      hamMetin: { rehin: 'yeni' },
      bicim: { id: 'webtapu' },
    },
  };
  const f = hizaliFarklar(eski, yeni);
  const ozet = f.map((x) => `${x.sinif} ${alanKalibi(x.yol)}`);
  assert.deepEqual(ozet.sort(), [
    'degisen-alan hamMetin.rehin',
    'degisen-alan mulkiyet[*].edinmeSebebi',
    'degisen-alan tasinmazSerhBeyan[*].aciklama',
    'eklenen-kayit tasinmazSerhBeyan[*]',
    'kalkan-kayit tasinmazSerhBeyan[*]',
    'yeni-alan bicim',
    'yeni-alan mulkiyet[*].kaynak',
    'yeni-alan mulkiyet[*].kaynak',
  ]);
  // Malik SN ile eşlendi: SN 5 artık ikinci sırada
  const ed = f.find((x) => x.yol.endsWith('edinmeSebebi'));
  assert.deepEqual([ed.yol, ed.eski, ed.yeni, ed.kimlik], ['veri.mulkiyet[1].edinmeSebebi', '', 'Miras', 'SN 5 · ÖRNEK · 1/2']);
  // Kalkan kayıt ESKİ listedeki sırasıyla
  assert.equal(f.find((x) => x.sinif === 'kalkan-kayit').yol, 'veri.tasinmazSerhBeyan[1]');
  // Aynı olan iki belge: fark yok; yalnızca sıra değişmişse de hizalı fark yok
  assert.deepEqual(hizaliFarklar(yeni, structuredClone(yeni)), []);
  const ters = structuredClone(yeni);
  ters.veri.mulkiyet.reverse();
  assert.deepEqual(hizaliFarklar(yeni, ters), []);
  assert.ok(farklar(yeni, ters).length > 0);
});

test('hizalı fark: kimlik alanı düzelen kayıt kısmi kimlikle eşlenir; aynı işlemde alacaklı ayırır', () => {
  // Eski motor yevmiyeyi okuyamamış: tam kimlik tutmaz, tür + tarih tutar
  const e = listeEsle([serh('Beyan', '01-01-2020', '', 'X')], [serh('Beyan', '01-01-2020', '4141', 'X')],
    (x) => ({ ana: `${x.tur}|${x.yevmiye}|${x.tarih}`, kismi: [`t:${x.tur}|${x.tarih}`] }));
  assert.deepEqual(e, { ciftler: [[0, 0]], kalkan: [], eklenen: [] });
  // Aynı yevmiye ve tarihli iki ipotek: alacaklı ile eşlenir
  const eski = { ipotekler: [ipotek('7', '01-01-2020', 'A', '1.00 TL'), ipotek('7', '01-01-2020', 'B', '2.00 TL')] };
  const yeni = { ipotekler: [ipotek('7', '01-01-2020', 'B', '2.00 TL'), ipotek('7', '01-01-2020', 'A', '1.50 TL')] };
  const f = hizaliFarklar(eski, yeni);
  assert.deepEqual(f.map((x) => [x.sinif, x.yol, x.eski, x.yeni]), [['degisen-alan', 'ipotekler[1].borc', '1.00 TL', '1.50 TL']]);
});

test('hizalı fark: uzun metinde ilk ayrılan yer gösterilir', () => {
  const a = `${'Haciz yazısı '.repeat(10)}Alacaklı : Örnek Yapı Ticaret Limited Şirketi lehine`;
  const b = a.replace('Örnek Yapı', 'ÖrnekYapı');
  const [x, y] = farkGosterimi(a, b);
  assert.ok(x.startsWith("'…") && x.includes('Örnek Yapı'), x);
  assert.ok(y.includes('ÖrnekYapı'), y);
});
