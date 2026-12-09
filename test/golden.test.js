/**
 * Golden testleri: her test belgesinin bugünkü okuma çıktısı "doğru kabul"
 * olarak test/golden/ altında dondurulmuştur; her değişiklikte birebir
 * karşılaştırılır. Fark varsa alan düzeyinde kısa bir döküm basılır:
 *
 *   webtapu-ipotek-iki ipotekler[1].borc: '25000.00 TL' → '250000.00 TL'
 *
 * Fark BİLEREK yapılmış bir iyileştirmeyse: `npm run golden:fark` ile hepsini
 * gözden geçirin, sonra `npm run golden:guncelle` ile yeni çıktıyı kabul edin
 * (golden dosyalarındaki değişiklik de kod incelemesine girer).
 *
 * TAKBIS_OZEL_KULLIYAT=dizin1:dizin2 verilirse o dizinlerdeki PDF'ler de
 * koşulur; golden'ları <dizin>/.golden/ altındadır ve depoya girmez.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import {
  belgeleriBul, okuVeNormallestir, goldenOku, farklar, farkSatiri, hizaliFarklar, hizaliFarkSatiri, alanKalibi, FARK_SINIFLARI,
} from './yardimci/golden-ortak.js';

const belgeler = belgeleriBul();

test('test belgeleri bulundu', () => {
  assert.ok(belgeler.some((b) => !b.ozel), 'test/fixtures altında PDF yok');
});

for (const b of belgeler) {
  test(`golden: ${b.ad}`, async () => {
    if (!fs.existsSync(b.golden)) {
      assert.fail(`${b.ad}: golden yok (${b.golden}). Çıktıyı inceleyip `
        + `\`npm run golden:guncelle${b.ozel ? ' -- --ozel' : ''}\` ile oluşturun.`);
    }
    const gercek = await okuVeNormallestir(b.pdf);
    const golden = goldenOku(b.golden);
    // Ölçüt birebir eşitlik (kayıt sırası dahil); döküm hizalıdır: listeler
    // kimlikle eşlenir, yeni bulunan bir kayıt sonrakileri "değişti" göstermez
    const fark = farklar(golden, gercek);
    if (fark.length) {
      const hizali = hizaliFarklar(golden, gercek);
      const yeniAlan = hizali.filter((f) => f.sinif === 'yeni-alan');
      const digerleri = hizali.filter((f) => f.sinif !== 'yeni-alan');
      const satirlar = digerleri.slice(0, 12).map((f) => `${b.ad} ${hizaliFarkSatiri(f)}`);
      if (digerleri.length > 12) satirlar.push(`… ve ${digerleri.length - 12} fark daha (npm run golden:fark)`);
      if (yeniAlan.length) satirlar.push(`${b.ad} * yeni alan (${yeniAlan.length}): ${[...new Set(yeniAlan.map((f) => alanKalibi(f.yol)))].join(', ')}`);
      if (!hizali.length) satirlar.push(...fark.slice(0, 6).map((f) => `${farkSatiri(b.ad, f)} (yalnızca kayıt sırası)`));
      const ozet = Object.entries(FARK_SINIFLARI)
        .map(([k, ad]) => [hizali.filter((f) => f.sinif === k).length, ad]).filter(([n]) => n).map(([n, ad]) => `${n} ${ad}`);
      assert.fail(`golden'dan farklı (${ozet.join(', ') || 'yalnızca kayıt sırası'}):\n  ${satirlar.join('\n  ')}`);
    }
  });
}
