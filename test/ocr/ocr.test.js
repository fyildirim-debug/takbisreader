/**
 * OCR testleri — ŞİMDİLİK YER TUTUCU.
 *
 * test/fixtures/taranmis-*.pdf yalnızca görüntüden oluşan (metin katmanı
 * olmayan) anonim belgelerdir (scripts/taranmis-uret.mjs). Bugünkü okuma hattı
 * bunları okuyamaz; burada yalnızca bunu AÇIKÇA söylediği doğrulanır:
 * belgeOku bir uyarı döndürür ve okuma durumu "taranmis" çıkar.
 *
 * OCR (yol haritası 5. madde) eklendiğinde bu dosya gerçek beklentilerle
 * değiştirilecek: tapu kaydı alanları ve şerh/beyan sayıları, aynı belgenin
 * metin katmanlı kopyasının golden çıktısıyla karşılaştırılacak
 * (taranmis-webtapu-kat-irtifaki <-> webtapu-kat-irtifaki-belediye,
 *  taranmis-webtapu-ana-tasinmaz <-> webtapu-ana-tasinmaz-beyanli).
 * OCR yavaş olduğundan bu testler `npm test`e değil `npm run test:ocr`a aittir.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { belgeOku } from '../../src/belge/index.js';
import { okumaDurumu } from '../../src/belge/okuma-durumu.js';

const FIKSTUR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const taranmis = fs.readdirSync(FIKSTUR).filter((f) => /^taranmis-.*\.pdf$/.test(f));

test('taranmış test belgeleri mevcut', () => {
  assert.ok(taranmis.length >= 2, 'test/fixtures altında en az iki taranmis-*.pdf bekleniyor');
});

for (const ad of taranmis) {
  test(`${ad}: metin katmanı yok, okuyucu bunu bildiriyor`, async () => {
    const okunan = await belgeOku(fs.readFileSync(path.join(FIKSTUR, ad)));
    assert.ok(okunan.sayfaSayisi >= 1);
    if (okunan.veri?.ocr) {
      // OCR geldiğinde bu yer tutucu artık geçerli değildir: dosyayı gerçek testlerle değiştirin
      assert.fail('Okuma hattı OCR yapıyor; test/ocr/ocr.test.js gerçek beklentilerle güncellenmeli.');
    }
    assert.match(String(okunan.uyari || ''), /metin|taranm/i, 'taranmış belge için uyarı bekleniyor');
    assert.equal(okumaDurumu(okunan).durum, 'taranmis');
  });
}
