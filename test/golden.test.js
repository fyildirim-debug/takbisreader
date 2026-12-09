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
  belgeleriBul, okuVeNormallestir, goldenOku, farklar, farkSatiri,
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
    const fark = farklar(goldenOku(b.golden), gercek);
    if (fark.length) {
      const satirlar = fark.slice(0, 12).map((f) => farkSatiri(b.ad, f));
      if (fark.length > 12) satirlar.push(`… ve ${fark.length - 12} fark daha (npm run golden:fark)`);
      assert.fail(`${fark.length} alan golden'dan farklı:\n  ${satirlar.join('\n  ')}`);
    }
  });
}
