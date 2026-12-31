/**
 * Belge okuma giriş noktası.
 *
 * Sunucu, testler ve araçlar PDF'i yalnızca bu modül üzerinden okur:
 *   belgeOku(buffer) -> { sayfaSayisi, uyari?, veri }
 *
 * Akış: yükle (pdf.js 6, konumlu öğeler + tablo çizgileri) → (metin katmanı
 * olmayan sayfalar varsa OCR, ocr.js) → biçim algıla → biçime özel ayrıştır
 * (tabloyu x/y konumlarıyla kurar) → öz denetim.
 * Yükleme dışındaki adımlar `belgeCoz`dadır: konumlu sayfa yapısını OCR
 * üretse de (konumlu kelimeler + rasterdan çizgiler) aynı ayrıştırıcılar ve
 * denetim kullanılır.
 *
 * `veri` şeması v2'dir ve geriye uyumludur: eski alanlar (ustBilgi, tapuKayit,
 * tasinmazSerhBeyan, mulkiyet, mulkiyetSerhBeyan, ipotekler, hamMetin) aynı ad
 * ve biçimde kalır; bicim, sayfalar, kaynak (alan değerinin belgedeki yeri),
 * denetim, eklentiler yeni alanlardır.
 */
import { pdfOku } from './pdf.js';
import { bicimSec, BILINMIYOR } from './bicim.js';
import { denetle } from './denetim.js';
import { ocrOku, taramaAdaylari } from './ocr.js';
import { ocrsuzSonuc, ocrSonucu, OCR_EN_COK_SAYFA } from './ocr-sonuc.js';

// Sayfa başına bu kadar anlamlı karakterin altı "metin katmanı yok" sayılır
const SAYFA_BASINA_EN_AZ = 40;
// OCR süresi: belge başına (ya da çağıranın verdiği son zamana kadar).
// Sınır aşılırsa (sayfa ya da süre) kısmi sonuç ve uyarı döner.
const OCR_SURE_MS = 90e3;

/**
 * @param {Buffer|Uint8Array} buffer  PDF içeriği (yalnızca bellekte işlenir)
 * @param {object} [secenek]
 * @param {boolean} [secenek.ocr]       false: taranmış sayfalara OCR uygulanmaz
 *                                      (ortamda OCR_KAPALI=1 de kapatır)
 * @param {Function} [secenek.ocrIzni]  OCR gerçekten yapılacakken çağrılır; true
 *                                      dönmezse OCR'sız sonuç + uyarı (sunucu hız sınırı)
 * @param {number} [secenek.ocrBitis]   OCR için son zaman (Date.now() cinsinden);
 *                                      bir istekteki bütün belgeler aynı süreyi paylaşır
 * @returns {Promise<{ sayfaSayisi: number, uyari?: string, veri: object }>}
 */
export async function belgeOku(buffer, secenek = {}) {
  let belge;
  try {
    belge = await pdfOku(buffer);
  } catch (err) {
    throw okumaHatasi(err);
  }

  // Metin katmanı olmayan sayfalar. Bunlardan taranmış görüntü (ya da yazıyı
  // çizim olarak taşıyan) olanlar OCR'lanır: belgenin tamamı taranmış da
  // olabilir, metinli sayfaların arasına taranmış sayfa da eklenmiş olabilir.
  // Karışık belgede metin katmanı kendi başına "tam" görünse bile taranmış
  // sayfa okunur (rehin başlığı metinli sayfada, ipotek kutusu taranmış
  // sayfadaysa ipotek sessizce kayboluyordu). Karekod/altlık taşıyan metinsiz
  // son sayfa aday değildir. Aday seçimi görselleri çözmez, ucuzdur.
  const metinsiz = belge.sayfalar.filter((s) => sayfaKarakteri(s) < SAYFA_BASINA_EN_AZ).map((s) => s.no);
  if (!metinsiz.length) return belgeCoz(belge, secenek);
  const yalnizMetin = belgeCoz(belge, secenek);
  const bitis = Number(secenek.ocrBitis) || Date.now() + OCR_SURE_MS;
  let adaylar;
  try {
    adaylar = await taramaAdaylari(buffer, metinsiz, { bitis });
  } catch {
    adaylar = metinsiz;
  }
  if (!adaylar.length) return yalnizMetin;
  const ocrsuz = (kod, neden = '') => ocrsuzSonuc(yalnizMetin, { kod, neden, sayfalar: adaylar });
  if (secenek.ocr === false || process.env.OCR_KAPALI === '1') return ocrsuz('ocr-kapali');

  // Sunucunun OCR hız sınırı: izin yoksa (false ya da nedeni anlatan metin) OCR'sız
  const izin = typeof secenek.ocrIzni === 'function' ? secenek.ocrIzni() : true;
  if (izin !== true) return ocrsuz('ocr-sinir', typeof izin === 'string' ? izin : '');

  let ocr;
  try {
    ocr = await ocrOku(buffer, { sayfalar: adaylar, bitis, enCokSayfa: OCR_EN_COK_SAYFA });
  } catch (err) {
    return ocrsuz(err?.kod || 'ocr-hata');
  }
  if (!ocr.sayfalar.length) return ocrsuz(ocr.atlanan.some((a) => a.neden === 'sure') ? 'ocr-zaman' : 'ocr-hata');

  const okunan = new Map(ocr.sayfalar.map((s) => [s.no, s]));
  const birlesik = { ...belge, sayfalar: belge.sayfalar.map((s) => okunan.get(s.no) || s) };
  return ocrSonucu(belgeCoz(birlesik, secenek), ocr, birlesik);
}

// pdfOku sayfasının anlamlı (boşluksuz) karakter sayısı — belgeCoz'daki ölçütün sayfa başına hâli
const sayfaKarakteri = (s) => [...s.ogeler, ...(s.ustBilgi || []), ...(s.gurultu || [])]
  .reduce((a, o) => a + o.str.replace(/\s/g, '').length, 0);

/**
 * Konumlu sayfa yapısından (pdfOku çıktısı biçiminde) veriyi kurar.
 * @param {{ sayfaSayisi: number, sayfalar: object[] }} belge
 */
export function belgeCoz(belge, secenek = {}) { // eslint-disable-line no-unused-vars
  const sayfaSayisi = belge.sayfaSayisi ?? belge.sayfalar.length;
  const sayfalar = belge.sayfalar.map((s) => ({ no: s.no, genislik: s.genislik, yukseklik: s.yukseklik }));

  // Taranmış (metin katmanı olmayan) PDF tespiti: ayrıştırıcı her bölümü boş
  // verirdi ve arayüz sebebini söylemeden "Kayıt yok" gösterirdi.
  const karakter = belge.sayfalar.reduce((t, s) =>
    t + [...s.ogeler, ...(s.ustBilgi || []), ...(s.gurultu || [])]
      .reduce((a, o) => a + o.str.replace(/\s/g, '').length, 0), 0);
  const metinYok = karakter < SAYFA_BASINA_EN_AZ * Math.max(1, sayfaSayisi);
  const uyari = metinYok ? `Belgeden yalnızca ${karakter} karakter metin okunabildi (${sayfaSayisi} sayfa).` : '';

  const tam = { ...belge, sayfalar: belge.sayfalar.map((s) => ({ ustBilgi: [], gurultu: [], dolgular: [], ...s })) };
  const { bicim, guven } = metinYok ? { bicim: BILINMIYOR, guven: 0 } : bicimSec(tam);
  const ham = bicim.ayristir ? bicim.ayristir(tam) : bosVeri();

  const { _sayim: sayim = {}, ...cekirdek } = ham;
  const denetim = denetle(cekirdek, sayim, { metinYok, bicimBilinmiyor: !metinYok && !bicim.ayristir });

  const veri = {
    bicim: { id: bicim.id, ad: bicim.ad, guven },
    sayfalar,
    ustBilgi: cekirdek.ustBilgi || {},
    tapuKayit: cekirdek.tapuKayit || {},
    tasinmazSerhBeyan: cekirdek.tasinmazSerhBeyan || [],
    mulkiyet: cekirdek.mulkiyet || [],
    mulkiyetSerhBeyan: cekirdek.mulkiyetSerhBeyan || [],
    ipotekler: cekirdek.ipotekler || [],
    eklentiler: cekirdek.eklentiler || [],
    kaynak: cekirdek.kaynak || { ustBilgi: {}, tapuKayit: {} },
    denetim,
    hamMetin: cekirdek.hamMetin || { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
  return { sayfaSayisi, ...(uyari ? { uyari } : {}), veri };
}

function bosVeri() {
  return {
    ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [],
    eklentiler: [],
    kaynak: { ustBilgi: {}, tapuKayit: {} },
    hamMetin: { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
}

// pdf.js hatalarını kullanıcıya anlaşılır Türkçe iletiye çevirir
function okumaHatasi(err) {
  const ad = err?.name || '';
  if (ad === 'PasswordException') return new Error('Belge parola korumalı; parolasız bir kopyasını yükleyin.');
  if (ad === 'InvalidPDFException') return new Error('Dosya geçerli bir PDF değil ya da bozuk.');
  return err instanceof Error ? err : new Error(String(err));
}
