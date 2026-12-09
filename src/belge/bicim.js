/**
 * Biçim kayıt defteri.
 *
 * Her biçim { id, ad, algila(belge) → 0..1, ayristir(belge) → veri } sunar.
 * Algılama yalnızca sabit başlık/etiket anahtarlarına bakar (metin kalıbı
 * değil, belgenin kendi iskeleti); en yüksek puanı alan biçim seçilir. Yeni
 * bir banka şablonu eklemek, buraya bir satır ve kendi ayrıştırıcı dosyası
 * eklemek demektir.
 */
import * as webtapu from './webtapu.js';
import * as banka from './banka.js';

export const BICIMLER = [
  { id: 'webtapu', ad: 'Web Tapu (TKGM)', algila: webtapu.algila, ayristir: webtapu.ayristir },
  { id: 'banka-garanti', ad: 'Garanti BBVA TAKBİS raporu', algila: banka.algila, ayristir: banka.ayristir },
];

export const BILINMIYOR = { id: 'bilinmiyor', ad: 'Tanınmayan belge' };

// Bu puanın altında belge tanınmamış sayılır (yanlış biçimle ayrıştırıp
// güvenle "kayıt yok" demektense biçimin tanınmadığını söylemek doğrudur).
const ESIK = 0.34;

/** @returns {{ bicim: object, guven: number }} */
export function bicimSec(belge) {
  let enIyi = null;
  let puan = 0;
  for (const b of BICIMLER) {
    let p = 0;
    try { p = b.algila(belge); } catch { p = 0; }
    if (p > puan) { puan = p; enIyi = b; }
  }
  if (!enIyi || puan < ESIK) return { bicim: BILINMIYOR, guven: Math.round(puan * 100) / 100 };
  return { bicim: enIyi, guven: Math.round(puan * 100) / 100 };
}
