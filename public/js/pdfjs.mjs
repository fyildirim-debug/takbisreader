// pdf.js 6 tarayıcı yükleyicisi — kaynak paneli ve alan ölçümü pdf.js'e yalnızca buradan ulaşır.
//
// pdf.js ~1,9 MB'tır; ana sayfanın ilk yüküne girmesin diye ilk gerçekten gerektiğinde (panel
// açılınca, ölçüm sayfasında PDF seçilince) dinamik import() ile yüklenir ve sonra önbellekten
// gelir. Sürüm yolu, worker adresi ve güvenlik ayarları tek yerde durur; sürüm notu
// public/vendor/pdfjs/SURUM.md'de.
const KOK = '/vendor/pdfjs/';

let yukleme = null;

/** pdf.js modülünü (worker adresi ayarlanmış olarak) döndürür. */
export function pdfjsYukle() {
  if (!yukleme) {
    yukleme = import(KOK + 'pdf.min.mjs').then((pdfjs) => {
      // Worker aynı kökenden ve modül olarak açılır (pdf.js 6 yalnızca ESM worker'ı destekler)
      pdfjs.GlobalWorkerOptions.workerSrc = KOK + 'pdf.worker.min.mjs';
      return pdfjs;
    });
    // Ağ hatası önbellekte kalmasın, sonraki çağrı yeniden denesin
    yukleme.catch(() => { yukleme = null; });
  }
  return yukleme;
}

/**
 * getDocument'a her zaman eklenen ayarlar.
 * - isEvalSupported:false — pdf.js 6'da yazı tipi için eval yolu artık yok; yine de açıkça
 *   kapatıyoruz ki eski bir derleme konursa CVE-2024-4367 (kötü niyetli PDF'in yazı tipi
 *   yolundan betik çalıştırması) yolu kapalı kalsın.
 * - Betik/form/XFA katmanları kullanılmıyor; PDF yalnızca canvas'a çizilir.
 */
export const GUVENLI_SECENEK = Object.freeze({
  isEvalSupported: false,
  enableXfa: false,
});
