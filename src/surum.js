/**
 * Yayındaki arayüzün sürüm kimliği (GET /surum): açık kalan sekmeler bunu ara sıra sorar, değişince
 * kendilerini yeniler (public/js/surum.js).
 *
 * Kimlik, ziyaretçiye giden arayüz dosyalarının içeriğinden hesaplanır: yalnız sunucu kodu değişen
 * bir yayında kimlik aynı kalır, kimsenin sayfası boş yere yenilenmez.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** @param {string} kok  public dizini */
export function surumHesapla(kok) {
  const ozet = createHash('sha256');
  const ekle = (yol) => { ozet.update(path.relative(kok, yol)).update('\0').update(fs.readFileSync(yol)).update('\0'); };
  ekle(path.join(kok, 'index.html'));
  for (const dizin of ['css', 'js']) {
    for (const ad of fs.readdirSync(path.join(kok, dizin)).sort()) if (/\.(css|m?js)$/.test(ad)) ekle(path.join(kok, dizin, ad));
  }
  return ozet.digest('hex').slice(0, 12);
}
