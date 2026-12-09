/**
 * Belge okuma giriş noktası.
 *
 * Sunucu, testler ve araçlar PDF'i yalnızca bu modül üzerinden okur:
 *   belgeOku(buffer) -> { sayfaSayisi, uyari?, veri }
 *
 * `veri`, arayüzün ve rapor üreticisinin beklediği yapıdır (ustBilgi, tapuKayit,
 * tasinmazSerhBeyan, mulkiyet, mulkiyetSerhBeyan, ipotekler, hamMetin).
 * Okuma motoru değişse de bu imza sabit kalır.
 */
import { createRequire } from 'module';
import { parseTakbis } from '../parser.js';

// pdf-parse CommonJS olduğu için require ile yüklüyoruz
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

export async function belgeOku(buffer) {
  // pdf-parse'a Buffer DEĞİL, sıfırdan hizalı bir Uint8Array veriyoruz.
  //
  // Neden: multer'ın memoryStorage'ı parçaları Buffer.concat ile birleştirir
  // ve küçük dosyalarda (~4 KB altı) sonuç Node'un paylaşımlı buffer
  // havuzundan gelir; yani byteOffset > 0 olur. pdf.js bu kaydırmayı doğru
  // ele almadığı için PDF'i yanlış konumdan okuyup "bad XRef entry" /
  // "Invalid number" gibi anlamsız hatalar veriyordu. Üstelik hata havuzun
  // o anki durumuna bağlı olduğundan AYNI dosya bazen okunup bazen
  // okunamıyordu. new Uint8Array(...) içeriği sıfır offset'li taze bir
  // ArrayBuffer'a kopyalar; büyük dosyalarda davranış zaten aynıydı.
  const data = await pdfParse(new Uint8Array(buffer));
  const veri = parseTakbis(data.text);

  // Taranmış (metin katmanı olmayan) PDF tespiti.
  // pdf-parse böyle belgelerde boş metin döndürür; ayrıştırıcı da her bölümü
  // boş verir ve arayüz sebebini söylemeden "Kayıt yok" gösterirdi.
  // Sayfa başına anlamlı karakter sayısı eşiğin altındaysa uyarı ekliyoruz.
  const metin = (data.text || '').replace(/\s/g, '');
  const sayfa = Math.max(1, data.numpages || 1);
  let uyari = '';
  if (metin.length < 40 * sayfa) {
    uyari = `Belgeden yalnızca ${metin.length} karakter metin okunabildi (${sayfa} sayfa).`;
  }

  return { sayfaSayisi: data.numpages, ...(uyari ? { uyari } : {}), veri };
}
