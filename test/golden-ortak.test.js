/**
 * Golden karşılaştırma yardımcıları: normalleştirme ve alan düzeyinde fark.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normallestir, farklar, farkSatiri, alanKalibi } from './yardimci/golden-ortak.js';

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
