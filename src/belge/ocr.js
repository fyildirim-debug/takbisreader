/**
 * Taranmış (metin katmanı olmayan) sayfaları OCR ile okur.
 *
 * Çıktı, pdf.js katmanının (pdf.js → pdfOku) verdiği sayfa yapısının AYNISIDIR:
 *   { no, genislik, yukseklik, ogeler, ustBilgi, gurultu, cizgiler, dolgular }
 * öğeler { str, x, y, w, h, boyut, aci: 0, taban } (pt, sol üst orijinli).
 * Böylece belgeCoz ve bütün biçim ayrıştırıcıları (webtapu, banka …) taranmış
 * sayfayı metin katmanlı sayfadan ayırt etmeden okur.
 *
 * Hangi sayfa: metin katmanı olmayan sayfalardan büyük görsel (tarama) ya da
 * çok sayıda çizim (yazıyı eğri olarak taşıyan sayfa) içerenler
 * (taramaAdaylari; görseller çözülmeden karar verilir, ucuzdur).
 *
 * Akış (sayfa başına):
 *   1. pdf.js 6 + @napi-rs/canvas ile ~300 dpi çiz (düşük çözünürlüklü
 *      gömülü görsel bu sırada büyütülür; CCITT G4, JBIG2 ve JPEG 2000
 *      görseller pdf.js'in WASM çözücüleriyle açılır), gri düzeye çevir;
 *   2. eğimi bul, düzelt (yamuk taranmış kâğıt: 0,25°'lik eğim bile sayfa
 *      boyunca ~15 piksel kayma demek; tablo çizgisi yatay koşu olarak bulunamaz);
 *   3. seviye ayarı: açık gri çapraz filigran ("BİLGİ AMAÇLIDIR") ve gri
 *      başlık zeminleri beyaza, yazı siyaha;
 *   4. tablo çizgilerini rasterdan bul (uzun ince koyu koşular → cizgiler, pt)
 *      ve OCR görüntüsünden sil; yalıtık toz/leke beneklerini sil;
 *   5. Tesseract (tesseract.js 7, 'tur' LSTM 4.0.0_best_int, yerel dosyadan;
 *      ağ yok): önce otomatik sayfa bölütleme (PSM 3), güven düşükse seyrek
 *      metin (PSM 11); beklenen doğru karakter sayısı yüksek olan seçilir;
 *   6. yön: güven çok düşükse ya da yazı dikine okunduysa sayfa yan/ters
 *      taranmıştır; dört yön yarım çözünürlükte denenip en iyisine döndürülür;
 *   7. ikinci görüşler: zayıf kelime kendi kesitinden yeniden okunur; sayı
 *      LSTM, rakam beyaz listeli LSTM ve eski motorun oylamasıyla (iki rakam
 *      arasındaki mürekkepsiz "hayalet" harf atılır); mürekkebi olmayan
 *      "hayalet" kelime atılır, düzen çözümlemesinin atladığı mürekkep
 *      bölgeleri okunur (komşu kelimenin yarım kalmış harfi hariç);
 *   8. eğik çizgi ("/", "//") ve yüzde ("%") işaretleri geometriyle düzeltilir
 *      (Türkçe model rakam yanındaki "/" işaretini "1", "%" işaretini "4" okuyor);
 *   9. kelimeler → satır satır öğeler: taban ve yazı boyu harf kutularından
 *      (kelime kutusu lekeyle uzayabiliyor); çizgiyle ya da geniş boşlukla
 *      ayrılmayanlar pdf.js'teki gibi tek öğe; belgenin sabit etiketleri ve
 *      sayılı değerleri sözlükle, kalıplaşmış belirteçler (SN, VKN, T.A.Ş.)
 *      kalıpla düzeltilir.
 * Okunan veri ayrıca belgenin iskeletiyle sınanır (ocr-sonuc.js).
 *
 * İşçiler: tembel başlatılan, yeniden kullanılan iki Tesseract işçisi
 * (worker_threads; LSTM ve eski motor). Küresel kuyruk aynı anda tek OCR
 * işi çalıştırır: OCR CPU'yu doldurur, sunucunun diğer istekleri yanıt
 * verebilsin; çizim ve raster adımları arasında olay döngüsüne nefes
 * aldırılır. Boşta kalan işçiler 5 dakika sonra kapatılır (ikisi ~230 MB).
 * OCR belirlenimcidir: aynı girdi her zaman aynı çıktıyı verir (süre sınırına
 * yaklaşıldığında atlanan ikinci görüşler dışında).
 *
 * Gizlilik: görüntüler yalnızca bellekte işlenir; Tesseract'ın dil verisi
 * önbelleği kapalıdır (cacheMethod 'none'), diske hiçbir şey yazılmaz.
 */
import path from 'path';
import { createRequire } from 'module';
import { getDocument, OPS, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { gurultuAyikla } from './pdf.js';
import { anahtar } from './ortak.js';
import {
  rgbaGri, seviyeler, seviyeAyarla, egimBul, cizgiBul, cizgileriSil, benekSil, pgm, bilesenler, egikCizgiMi,
  dondur, kucult,
} from './raster.js';

const require = createRequire(import.meta.url);
const PDFJS_KOK = path.dirname(require.resolve('pdfjs-dist/package.json'));
// Türkçe LSTM modeli, tamsayı ("best_int") sürümü: 2,1 MB, doğrulukta "best"e
// yakın ve WASM'da belirgin hızlı. Paketten okunur; CDN'e hiç gidilmez.
const DIL_KOK = path.dirname(require.resolve('@tesseract.js-data/tur/package.json'));
const DIL_YOLU = path.join(DIL_KOK, '4.0.0_best_int');
// Eski motor için aynı paketteki tam veri (eski motorun şablonlarını içerir)
const ESKI_DIL_YOLU = path.join(DIL_KOK, '4.0.0');

/** Ayarlar (testler ve ölçüm betikleri değiştirebilir; üretimde sabittir). */
export const OCR_AYAR = {
  dpi: 300,
  // Çok büyük sayfa boyutu bildiren PDF bellek tüketmesin: piksel tavanı
  enCokPiksel: 16e6,
  // Denenecek sayfa bölütleme kipleri; ilk kipin güveni `yeterliGuven`i
  // geçerse diğerleri denenmez (hız). Sıra ölçümle seçildi (test/ocr).
  psmSirasi: ['3', '11'],
  yeterliGuven: 88,
  // Güveni bunun altındaki kelime kendi kesitinden tek satır kipinde
  // (PSM 7) yeniden okunur; ikinci okuma da zayıfsa kelime atılır (çizgi
  // artığından ya da filigran kırıntısından doğan "kelimeler").
  zayifGuven: 75,
  copGuven: 30,
  enCokOnarim: 40,
  // Boşta kalan işçi bu süre sonra kapatılır
  bostaKapatMs: 5 * 60e3,
  // Kuyrukta bekleyebilecek en çok belge; fazlası "meşgul" uyarısıyla OCR'sız döner
  enCokBekleyen: 3,
  // Karışık belgede sayfa ancak görseller sayfanın bu kadarını kaplıyorsa OCR'lanır
  enAzGorselOrani: 0.25,
  // Sayfa okuma güveni bunun altındaysa yan/ters taranmış olabilir: yön denenir
  yonGuveni: 55,
};

// OCR satırının yazı boyu ↔ Tesseract satır yüksekliği (x yüksekliği +
// çıkıntılar + inişler). Liberation Sans/Arial için 0,519 + 0,197 + 0,212 em.
const SATIR_EM = 0.928;
// pdf.js öğe kutusu: üst = taban − 0,905·boyut, yükseklik = 1,1175·boyut
// (Liberation Sans yükselme/iniş ölçüleri); OCR öğeleri aynı kutuyu alır.
const YUKSELME = 0.905;
const KUTU_YUK = 1.1175;
// Yalnızca çizgi artığından oluşan "kelimeler"
const CIZGI_ARTIGI = /^[|¦_—–=~‖]+$/;
// Tek başına nokta/virgül: zayıf okunduysa toz ya da filigran kırıntısıdır
// ("-" bu kümede değil: Web Tapu boş hücreye tire yazar, değerdir)
const NOKTA_KIRINTISI = /^[.,;:'"`´^~°]+$/;
// Satır ortasında duran işaretler (kutusu tabana değmez)
const ORTA_ISARET = /^[-–—=+~*·]+$/;

const yuvarla = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// İşçiler ve kuyruk
// ---------------------------------------------------------------------------
// İki motor, ikisi de tembel başlatılır ve yeniden kullanılır:
//   lstm : ana okuma (LSTM, "best_int" Türkçe modeli);
//   eski : ikinci görüş — eski (şablon tabanlı) Tesseract motoru, aynı
//          paketteki 4.0.0 Türkçe verisiyle. LSTM modeli temiz basılmış bazı
//          rakam dizilerinde çuvallıyor ("7771" → "Tın", "45856" → "4b58b6");
//          eski motor aynı kesiti doğru ve emin okuyor. Yalnızca zayıf
//          kelimelerde, rakam ağırlıklı sonuç için kullanılır.
const MOTORLAR = {
  lstm: { oem: 'LSTM_ONLY', dilYolu: DIL_YOLU, ek: {} },
  eski: { oem: 'TESSERACT_ONLY', dilYolu: ESKI_DIL_YOLU, ek: { legacyCore: true, legacyLang: true } },
};
const isciler = new Map(); // motor adı → Promise<Tesseract.Worker>
let bostaZamanlayici = null;
let kuyruk = Promise.resolve();
let bekleyen = 0;
let calisanIs = null; // { red } — işçi çökerse bekleyen işi hemen düşürmek için

/** Kodlu hata: belgeOku nedenine göre kullanıcıya uygun uyarıyı yazar. */
export class OcrHatasi extends Error {
  constructor(kod, mesaj) {
    super(mesaj);
    this.name = 'OcrHatasi';
    this.kod = kod;
  }
}

function isciAl(motor = 'lstm') {
  if (!isciler.has(motor)) {
    const m = MOTORLAR[motor];
    const Tesseract = require('tesseract.js');
    const soz = Tesseract.createWorker('tur', Tesseract.OEM[m.oem], {
      langPath: m.dilYolu,
      cacheMethod: 'none',
      gzip: true,
      logger: () => {},
      // Tanımlanmazsa tesseract.js iş reddini ana iş parçacığında fırlatır
      // (sunucu düzeyinde yakalanmamış istisna); ret zaten işin sözüne gider.
      errorHandler: () => {},
      ...m.ek,
    }).then((isci) => {
      // tesseract.js Node'da worker_threads'in 'error'/'exit' olaylarını
      // dinlemiyor: işçi çökerse bekleyen iş sonsuza dek asılı kalırdı.
      const dus = (neden) => {
        if (isciler.get(motor) === soz) isciler.delete(motor);
        calisanIs?.red(new OcrHatasi('ocr-hata', `OCR işçisi durdu: ${neden}`));
      };
      isci.worker?.on?.('error', (e) => dus(e?.message || 'hata'));
      isci.worker?.on?.('exit', () => dus('çıkış'));
      return isci;
    }, (e) => {
      if (isciler.get(motor) === soz) isciler.delete(motor);
      throw new OcrHatasi('ocr-hata', `OCR başlatılamadı: ${e?.message || e}`);
    });
    isciler.set(motor, soz);
  }
  return isciler.get(motor);
}

/** İşçileri kapatır (testler, kapanış, zaman aşımı). Sonraki iş yenisini başlatır. */
export async function ocrKapat() {
  clearTimeout(bostaZamanlayici);
  const sozler = [...isciler.values()];
  isciler.clear();
  await Promise.all(sozler.map(async (soz) => {
    try {
      const isci = await soz;
      isci.worker?.removeAllListeners?.('exit');
      await isci.terminate();
    } catch { /* zaten kapanmış */ }
  }));
}

function isBasladi(isci) {
  clearTimeout(bostaZamanlayici);
  isci.worker?.ref?.();
}

function isBitti() {
  for (const soz of isciler.values()) soz.then((isci) => isci.worker?.unref?.(), () => {});
  clearTimeout(bostaZamanlayici);
  bostaZamanlayici = setTimeout(() => { ocrKapat(); }, OCR_AYAR.bostaKapatMs);
  bostaZamanlayici.unref?.();
}

// Küresel kuyruk: aynı anda tek OCR işi
function sirayaKoy(is) {
  if (bekleyen >= OCR_AYAR.enCokBekleyen) {
    return Promise.reject(new OcrHatasi('ocr-mesgul', 'OCR kuyruğu dolu'));
  }
  bekleyen++;
  const sonuc = kuyruk.then(is).finally(() => { bekleyen--; });
  kuyruk = sonuc.catch(() => {});
  return sonuc;
}

// Süre sınırı: aşılırsa işçi kapatılır (WASM içindeki tanıma başka türlü
// kesilemez); sıradaki iş temiz bir işçiyle başlar.
function sureli(soz, ms, kapat = true) {
  let zamanlayici;
  const sinir = new Promise((_, red) => {
    zamanlayici = setTimeout(() => {
      if (kapat) ocrKapat();
      red(new OcrHatasi('ocr-zaman', 'OCR süre sınırı aşıldı'));
    }, Math.max(1, ms));
  });
  return Promise.race([soz, sinir]).finally(() => clearTimeout(zamanlayici));
}

// ---------------------------------------------------------------------------
// Belge düzeyi
// ---------------------------------------------------------------------------
/**
 * Verilen sayfaları OCR ile okur.
 * @param {Buffer|Uint8Array} buffer
 * @param {object} p
 * @param {number[]} p.sayfalar      OCR'lanacak aday sayfa numaraları (1 tabanlı, sıralı)
 * @param {number} p.bitis           son zaman (Date.now() cinsinden); aşılırsa kalan sayfalar atlanır
 * @param {number} [p.enCokSayfa]    en çok bu kadar sayfa OCR'lanır
 * @returns {Promise<{ sayfalar: object[], ortalamaGuven: number, atlanan: {no, neden}[], sureMs: number }>}
 */
export function ocrOku(buffer, { sayfalar, bitis, enCokSayfa = 12 }) {
  if (Date.now() >= bitis) return Promise.reject(new OcrHatasi('ocr-zaman', 'OCR süresi kalmadı'));
  // pdf.js veriyi devralır: çağıranın tamponuna dokunmamak için kopya
  const veri = new Uint8Array(buffer);
  return sirayaKoy(() => ocrIsi(veri, { sayfalar, bitis, enCokSayfa }));
}

// pdf.js belge açma seçenekleri (çizim için: görseller ve yazı tipleri açık)
const PDFJS_SECENEK = {
  isEvalSupported: false,
  disableFontFace: true,
  useSystemFonts: false,
  // Az sayıda metin içeren sayfa da düzgün çizilsin (yerel dosyalar)
  standardFontDataUrl: path.join(PDFJS_KOK, 'standard_fonts') + path.sep,
  cMapUrl: path.join(PDFJS_KOK, 'cmaps') + path.sep,
  cMapPacked: true,
  // Tarayıcıların siyah-beyaz kipi CCITT G4 ya da JBIG2, bazı tarayıcılar
  // JPEG 2000 üretir: pdf.js 6 bunları WASM çözücülerle (wasm/jbig2.wasm,
  // openjpeg.wasm) açar; yol verilmezse görsel hiç çizilmez, sayfa bembeyaz
  // kalır ("okunabilir yazı bulunamadı"). CMYK görseller için ICC profili.
  wasmUrl: path.join(PDFJS_KOK, 'wasm') + path.sep,
  iccUrl: path.join(PDFJS_KOK, 'iccs') + path.sep,
  verbosity: VerbosityLevel.ERRORS,
};
function belgeAc(veri) {
  // Sıkıştırma bombasına karşı: ~600 dpi A4 taramadan büyük görsel çizilmez
  return getDocument({ ...PDFJS_SECENEK, data: veri, maxImageSize: 50e6 });
}

// Olay döngüsüne nefes aldırır: pdf.js çizimi ve raster işlemleri ana iş
// parçacığında koşar; sayfalar arasında bekleyen istekler (sağlık denetimi,
// metin katmanlı belgeler) yanıtlanabilsin
const nefes = () => new Promise((coz) => setImmediate(coz));

// Bu kadar pikselden büyük görsel "taranmış sayfa" adayıdır (çözülmeden)
const BUYUK_GORSEL = 250000;
// Yazıyı çizim (yol) olarak taşıyan sayfa: bu kadar çizim işleminden fazlası
const VEKTOR_YAZI = 100;

/**
 * Metinsiz sayfalardan hangileri OCR'lanmalı? Taranmış görüntü (büyük
 * görsel) ya da yazıyı çizim olarak taşıyan sayfalar. Web Tapu'nun son
 * sayfasında yalnızca karekod ve altlık bulunabiliyor; o sayfa metinsizdir
 * ama OCR'lanacak bir şey yoktur.
 *
 * Görseller ÇÖZÜLMEDEN karar verilir: pdf.js işlem listesini kurarken her
 * görseli çözer (60 sayfalık, 4000×5600 JPEG'li bir PDF'te olay döngüsü 17 sn
 * kilitleniyordu). Belge `maxImageSize` + `stopAtErrors` ile açılır: büyük
 * görsel çözülmeden işlem listesini durdurur (liste boş döner); küçük görseller
 * (karekod, logo) çözülür ve kapladıkları alan CTM'den hesaplanır. Boş liste
 * gerçekten boş bir sayfa da olabilir: o zaman görselleri hiç açmayan ikinci
 * bir okuma sayfada çizim olup olmadığını söyler.
 *
 * Ucuzdur (sayfa başına birkaç ms): kuyruktan ve OCR kotasından önce çalışır;
 * kota yalnızca OCR gerçekten gerekiyorsa düşer.
 * @param {number[]} nolar          metinsiz sayfalar
 * @param {object} [p]
 * @param {number} [p.bitis]        bu zamandan sonra kalan sayfalar denetlenmeden aday sayılır
 * @param {number} [p.enCokDenetim] en çok bu kadar sayfa denetlenir (kalanı aday sayılır)
 * @returns {Promise<number[]>}
 */
export async function taramaAdaylari(buffer, nolar, { bitis = Infinity, enCokDenetim = 60 } = {}) {
  const siki = getDocument({ ...PDFJS_SECENEK, data: new Uint8Array(buffer), maxImageSize: BUYUK_GORSEL, stopAtErrors: true });
  let gevsek = null;
  const out = [];
  try {
    const belge = await siki.promise;
    for (let i = 0; i < nolar.length; i++) {
      const no = nolar[i];
      if (no < 1 || no > belge.numPages) continue;
      if (i >= enCokDenetim || Date.now() >= bitis) { out.push(...nolar.slice(i)); break; }
      const sayfa = await belge.getPage(no);
      try {
        const liste = await sayfa.getOperatorList();
        let aday;
        if (!liste.fnArray.length) {
          // Boş liste: büyük görselde durdu mu, sayfa mı boş? Görseller açılmadan bak
          gevsek ||= getDocument({ ...PDFJS_SECENEK, data: new Uint8Array(buffer), maxImageSize: 1 });
          const g = await (await gevsek.promise).getPage(no);
          aday = (await g.getOperatorList()).fnArray.length > 0;
          g.cleanup();
        } else {
          aday = gorselKaplar(sayfa, liste);
        }
        if (aday) out.push(no);
      } catch {
        out.push(no); // anlaşılamayan sayfa: OCR denesin
      } finally {
        sayfa.cleanup();
      }
      await nefes();
    }
    return out;
  } finally {
    await siki.destroy();
    if (gevsek) await gevsek.destroy();
  }
}

// Sayfadaki görseller sayfanın belli bir oranını kaplıyor ya da sayfa çok sayıda çizim taşıyor mu?
const GORSEL_ISLEMLERI = new Set([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
  OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintInlineImageXObjectGroup,
  OPS.paintImageMaskXObjectGroup, OPS.paintSolidColorImageMask,
].filter((x) => x !== undefined));

function gorselKaplar(sayfa, { fnArray, argsArray }) {
  const [x0, y0, x1, y1] = sayfa.view;
  const sayfaAlani = Math.abs((x1 - x0) * (y1 - y0)) || 1;
  let ctm = [1, 0, 0, 1, 0, 0];
  const yigin = [];
  let alan = 0, yol = 0;
  const carp = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i];
    if (fn === OPS.save) yigin.push(ctm);
    else if (fn === OPS.restore) ctm = yigin.pop() || ctm;
    else if (fn === OPS.transform) ctm = carp(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      yigin.push(ctm);
      if (Array.isArray(args?.[0]) || ArrayBuffer.isView(args?.[0])) ctm = carp(ctm, Array.from(args[0]));
    } else if (fn === OPS.paintFormXObjectEnd) ctm = yigin.pop() || ctm;
    else if (fn === OPS.constructPath) yol++;
    else if (GORSEL_ISLEMLERI.has(fn)) {
      // Görsel birim kareye çizilir: kapladığı alan CTM'nin determinantıdır
      alan += Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]);
    }
  }
  return alan >= sayfaAlani * OCR_AYAR.enAzGorselOrani || yol >= VEKTOR_YAZI;
}

async function ocrIsi(veri, { sayfalar, bitis, enCokSayfa }) {
  const t0 = Date.now();
  if (t0 >= bitis) throw new OcrHatasi('ocr-zaman', 'OCR sırası beklenirken süre doldu');
  const yukleme = belgeAc(veri);
  const okunan = [];
  const atlanan = [];
  try {
    const belge = await yukleme.promise;
    for (const no of sayfalar) {
      if (no < 1 || no > belge.numPages) continue;
      if (okunan.length >= enCokSayfa) { atlanan.push({ no, neden: 'sinir' }); continue; }
      // Tek sayfa ~2-5 sn; son birkaç saniyede yeni sayfaya başlanmaz
      if (bitis - Date.now() < 2500) { atlanan.push({ no, neden: 'sure' }); continue; }
      await nefes();
      const sayfa = await belge.getPage(no);
      try {
        const onceki = okunan[okunan.length - 1];
        okunan.push(await sayfaOcr(sayfa, no, bitis, onceki?.ocr?.yon || 0));
      } catch (e) {
        if (!(e instanceof OcrHatasi)) throw e;
        if (e.kod !== 'ocr-zaman') throw e;
        atlanan.push({ no, neden: 'sure' });
      } finally {
        sayfa.cleanup();
      }
    }
  } finally {
    await yukleme.destroy();
    isBitti();
  }
  // Ortalama güven: karakter sayısıyla ağırlıklı
  let pay = 0, payda = 0;
  for (const s of okunan) { pay += s.ocr.guven * s.ocr.karakter; payda += s.ocr.karakter; }
  return {
    sayfalar: okunan,
    ortalamaGuven: payda ? Math.round(pay / payda) : 0,
    atlanan,
    sureMs: Date.now() - t0,
  };
}

// ---------------------------------------------------------------------------
// Sayfa düzeyi
// ---------------------------------------------------------------------------
/**
 * Bir sayfayı OCR'lar. Sayfa yan ya da ters taranmışsa (yatay A4 Web Tapu
 * çıktısı dikey taranınca sık) okuma güveni çok düşük çıkar: o zaman
 * yarım çözünürlükte dört yön denenir, en iyi okunan yöne döndürülüp sayfa
 * yeniden okunur (yonBul). Önceki sayfa döndürüldüyse (ipucu) aynı yön önce
 * denenir: çok sayfalı belgede her sayfa ayrıca yoklanmasın.
 * Döndürülmüş sayfanın yapısı döndürülmüş çerçevededir (ayrıştırıcılar yatay
 * yazı bekler); `ocr.yon` ve `ocr.ozgun` ile kaynak kutuları belgeOku'da
 * özgün sayfa çerçevesine geri çevrilir.
 */
async function sayfaOcr(sayfa, no, bitis, ipucu = 0) {
  const t0 = Date.now();
  const vp1 = sayfa.getViewport({ scale: 1 });
  const olcek = Math.min(OCR_AYAR.dpi / 72, Math.sqrt(OCR_AYAR.enCokPiksel / (vp1.width * vp1.height)));
  const { gri, w, h, egim } = await sayfaGoruntusu(sayfa, olcek, bitis);
  await nefes();
  const yedek = gri.slice(); // goruntuOku görüntüyü yerinde değiştirir
  // 0°: çizilen görüntünün kendisi (bir kez okunur); öbür yönler bozulmamış yedekten
  const oku = async (aci) => {
    const g = aci ? dondur(yedek, w, h, aci) : { d: gri, w, h };
    return { aci, sonuc: await goruntuOku({ gri: g.d, w: g.w, h: g.h, olcek, bitis }) };
  };
  // Yön şüphesi: güven düşük ya da okunan yazının önemli kısmı dikine duruyor
  // (Tesseract yan duran satırı "dikey yazı" sanıp kendisi döndürerek
  // okuyabiliyor: güven yüksek çıkar ama kelimeler satır düzenine oturmaz)
  const yanlisYon = (o) => o.sonuc.guven < OCR_AYAR.yonGuveni || yatayPuan(o.sonuc.satirlar).oran < 0.7;
  let okuma = null;
  if (ipucu) {
    okuma = await oku(ipucu);
    if (yanlisYon(okuma)) okuma = null;
  }
  if (!okuma) {
    okuma = await oku(0);
    if (yanlisYon(okuma) && okuma.sonuc.karakter >= 5 && bitis - Date.now() > 8000) {
      const yon = await yonBul(yedek, w, h, olcek, bitis);
      if (yon) okuma = await oku(yon);
    }
  }
  const yan = okuma.aci % 180 !== 0;
  const yapi = sayfaYapisi(okuma.sonuc, {
    no, genislik: yuvarla(yan ? vp1.height : vp1.width), yukseklik: yuvarla(yan ? vp1.width : vp1.height), olcek,
  });
  yapi.ocr = {
    ...yapi.ocr, egim, yon: okuma.aci, ozgun: { genislik: yuvarla(vp1.width), yukseklik: yuvarla(vp1.height) },
    sureMs: Date.now() - t0,
  };
  return yapi;
}

/**
 * Sayfa yönü: görüntü yarım çözünürlükte (seviye ayarı ve çizgi silme
 * sonrası) 0, 90, 180 ve 270 derece döndürülerek okunur; en çok doğru
 * karakter (güven × karakter) veren yön seçilir. Tesseract'ın yön bulma
 * verisi (osd) yerel paketlerde yok; ters/yan yazıda Türkçe modelin güveni
 * %20'lere düşüyor, doğru yönde %85'in üstüne çıkıyor: fark belirgin.
 * Döndürmek gerekmiyorsa ya da hiçbir yön belirgin iyi değilse null.
 */
async function yonBul(gri, w, h, olcek, bitis) {
  const k = kucult(gri, w, h, 2);
  const o2 = olcek / 2;
  seviyeAyarla(k.d, seviyeler(k.d));
  cizgileriSil(k.d, k.w, k.h, cizgiBul(k.d, k.w, k.h, { olcek: o2 }));
  const dpi = String(Math.round(o2 * 72));
  const sonuclar = [];
  for (const aci of [0, 90, 180, 270]) {
    if (bitis - Date.now() < 6000) return null;
    const g = aci ? dondur(k.d, k.w, k.h, aci) : k;
    const veri = await tanima(pgm(g.d, g.w, g.h), { psm: '3', dpi }, bitis - Date.now());
    const satirlar = satirlariTopla(veri.blocks);
    const { guven } = guvenOlc(satirlar);
    // Puan yalnızca yatay duran kelimelerden: dikine okunan (Tesseract'ın
    // kendi döndürdüğü) yazı doğru yön sayılmasın
    sonuclar.push({ aci, guven, puan: yatayPuan(satirlar).puan });
    await nefes();
  }
  const sifir = sonuclar[0];
  const enIyi = sonuclar.reduce((a, b) => (b.puan > a.puan ? b : a));
  if (enIyi.aci === 0 || enIyi.guven < 60 || enIyi.puan < 1.3 * sifir.puan) return null;
  return enIyi.aci;
}

/**
 * Yatay duran kelimelerin güvenle ağırlıklı karakter toplamı (puan) ve
 * bunun bütün okumaya oranı. Tek harflik kelimenin yönü belirsizdir, yatay sayılır.
 */
function yatayPuan(satirlar) {
  let puan = 0, toplam = 0;
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      const n = k.str.length;
      toplam += k.guven * n;
      if (n < 2 || k.x1 - k.x0 >= k.y1 - k.y0) puan += k.guven * n;
    }
  }
  return { puan, oran: toplam ? puan / toplam : 1 };
}

/**
 * Döndürülmüş sayfanın çerçevesindeki bir kutuyu ([x, y, w, h], pt) özgün
 * sayfa çerçevesine çevirir. `aci`: sayfanın okunurken saat yönünde
 * döndürüldüğü açı; W, H: özgün sayfanın genişliği ve yüksekliği (pt).
 */
export function kutuGeriDondur([x, y, w, h], aci, W, H) {
  if (aci === 90) return [y, H - x - w, h, w];
  if (aci === 180) return [W - x - w, H - y - h, w, h];
  if (aci === 270) return [W - y - h, x, h, w];
  return [x, y, w, h];
}

// Sayfayı çizer, eğimini düzeltir, gri görüntüyü döndürür. Eğim yarım
// çözünürlüklü bir kopyadan kestirilir: tam boy RGBA (A4 300 dpi'de ~35 MB)
// yalnızca bir kez okunur (döndürme gerekirse döndürülmüş tuvalden).
async function sayfaGoruntusu(sayfa, olcek, bitis) {
  const { createCanvas } = require('@napi-rs/canvas');
  const vp = sayfa.getViewport({ scale: olcek });
  const w = Math.ceil(vp.width), h = Math.ceil(vp.height);
  let tuval = createCanvas(w, h);
  const ctx = tuval.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const gorev = sayfa.render({ canvas: tuval, canvasContext: ctx, viewport: vp });
  try {
    await sureli(gorev.promise, bitis - Date.now(), false);
  } catch (e) {
    gorev.cancel();
    throw e;
  }
  await nefes();
  const kw = Math.ceil(w / 2), kh = Math.ceil(h / 2);
  const kucuk = createCanvas(kw, kh);
  const kc = kucuk.getContext('2d');
  kc.drawImage(tuval, 0, 0, kw, kh);
  const egim = egimBul(rgbaGri(kc.getImageData(0, 0, kw, kh).data, kw, kh), kw, kh);
  await nefes();
  if (Math.abs(egim) >= 0.05) {
    // Sayfa merkezinde ters yöne döndür; tuval kendi çift doğrusal örneklemesini yapar
    const duz = createCanvas(w, h);
    const c2 = duz.getContext('2d');
    c2.fillStyle = '#ffffff';
    c2.fillRect(0, 0, w, h);
    c2.translate(w / 2, h / 2);
    c2.rotate((-egim * Math.PI) / 180);
    c2.translate(-w / 2, -h / 2);
    c2.drawImage(tuval, 0, 0);
    tuval = duz;
  }
  const gri = rgbaGri(tuval.getContext('2d').getImageData(0, 0, w, h).data, w, h);
  return { gri, w, h, egim };
}

/**
 * Gri görüntüden OCR: ön işleme, çizgiler, Tesseract (PSM seçimi).
 * Sayfa dışı kullanım (ölçüm betikleri, gömülü görsel) için de dışa açıktır.
 * @returns {Promise<{ satirlar, cizgiler, guven, karakter, psm }>} piksel cinsinden
 */
export async function goruntuOku({ gri, w, h, olcek = OCR_AYAR.dpi / 72, bitis = Date.now() + 60e3 }) {
  const seviye = seviyeler(gri);
  seviyeAyarla(gri, seviye);
  await nefes();
  const cizgiler = cizgiBul(gri, w, h, { olcek });
  await nefes();
  cizgileriSil(gri, w, h, cizgiler);
  // Toz/leke (ve çizgi silmeden kalan kırıntı) temizliği: bkz. raster.benekSil
  const benek = benekSil(gri, w, h, { olcek });
  await nefes();
  const goruntu = pgm(gri, w, h);
  const dpi = String(Math.round(olcek * 72));

  let enIyi = null;
  for (const psm of OCR_AYAR.psmSirasi) {
    const kalan = bitis - Date.now();
    if (kalan <= 0) {
      if (enIyi) break;
      throw new OcrHatasi('ocr-zaman', 'OCR süre sınırı aşıldı');
    }
    const veri = await tanima(goruntu, { psm, dpi }, kalan);
    const satirlar = satirlariTopla(veri.blocks);
    const { guven, karakter } = guvenOlc(satirlar);
    // Puan: beklenen doğru karakter sayısı. Yalnızca güvene bakmak metni
    // atlayan (az ama emin kelime veren) kipi ödüllendirirdi.
    const puan = guven * karakter;
    if (!enIyi || puan > enIyi.puan) enIyi = { psm, satirlar, guven, karakter, puan };
    if (guven >= OCR_AYAR.yeterliGuven) break;
  }
  sahteEgikIsaretle(gri, w, enIyi.satirlar);
  hayaletHarfleriAt(gri, w, enIyi.satirlar);
  supheliSayilariIsaretle(enIyi.satirlar);
  const onarilmis = await zayiflariOnar(gri, w, h, enIyi.satirlar, { dpi, bitis });
  const satirlar = cakisanlariAt([...onarilmis, ...await kayiplariKurtar(gri, w, h, onarilmis, { dpi, bitis })]);
  egikCizgileriDuzelt(gri, w, satirlar);
  const { guven, karakter } = guvenOlc(satirlar);
  return { satirlar, cizgiler, guven, karakter, psm: enIyi.psm, benek };
}

// Aynı yeri iki kez okumuş kelimeler: Tesseract tam sayfa kipinde bir etiketi
// bazen iki ayrı satırda iki kez veriyor ("Cilt/Sayfa" ve "ilt//Sayfa"); hücre
// metni "Cilt/Sayfailt//Sayfa NNo:" olup etiket tanınmıyordu. Yatayda dar
// olanının, dikeyde kısa olanının %60'ından fazla örtüşen kelimelerden güveni
// yüksek olan kalır (iki okumanın kutu yükseklikleri farklı olabiliyor:
// "Cilt/S" eğik çizginin boyunu, "ilt//Sayfa" yalnızca x yüksekliğini alıyor).
function cakisanlariAt(satirlar) {
  const alan = (k) => Math.max(1, (k.x1 - k.x0) * (k.y1 - k.y0));
  const sirali = satirlar.flatMap((s) => s.kelimeler).sort((a, b) => b.guven - a.guven || alan(b) - alan(a));
  const kabul = [];
  const atilan = new Set();
  for (const k of sirali) {
    const cakisiyor = kabul.some((n) => {
      const ox = Math.min(n.x1, k.x1) - Math.max(n.x0, k.x0);
      const oy = Math.min(n.y1, k.y1) - Math.max(n.y0, k.y0);
      return ox > 0.6 * Math.min(n.x1 - n.x0, k.x1 - k.x0) && oy > 0.6 * Math.min(n.y1 - n.y0, k.y1 - k.y0);
    });
    if (cakisiyor) atilan.add(k); else kabul.push(k);
  }
  if (!atilan.size) return satirlar;
  return satirlar.map((s) => ({ ...s, kelimeler: s.kelimeler.filter((k) => !atilan.has(k)) })).filter((s) => s.kelimeler.length);
}

// Kelimenin mürekkebinin başladığı x. Tesseract bazen ilk harfi metne koyup
// kutusunu bir iki piksele indiriyor (kelime kutusu ikinci harften başlıyor);
// o harfin mürekkebi "kimsenin okumadığı" sanılıp bir daha okununca belge
// tarihinin günü üç haneli çıkıyordu ("1" + "12-3-…"). Böyle kelimenin
// kapsamı bir harf genişliği sola uzatılır.
function kapsamBasi(k) {
  const s = k.semboller || [];
  if (s.length < 2) return k.x0;
  const genislik = s.slice(1).map((x) => x.x1 - x.x0).sort((a, b) => a - b);
  const ortanca = genislik[genislik.length >> 1];
  return s[0].x1 - s[0].x0 <= Math.max(2, 0.2 * ortanca) ? k.x0 - Math.round(1.3 * ortanca) : k.x0;
}

// Gri görüntüden bir dikdörtgeni keser; verilen kelimelerin kutuları beyaza
// boyanır (komşu metin ikinci okumaya karışmasın)
function kesitAl(gri, w, { x0, y0, x1, y1 }, boyanacak) {
  const kw = x1 - x0, kh = y1 - y0;
  const kesit = new Uint8Array(kw * kh);
  for (let y = 0; y < kh; y++) kesit.set(gri.subarray((y0 + y) * w + x0, (y0 + y) * w + x1), y * kw);
  for (const n of boyanacak) {
    if (n.x1 <= x0 || n.x0 >= x1 || n.y1 <= y0 || n.y0 >= y1) continue;
    for (let y = Math.max(n.y0, y0); y < Math.min(n.y1, y1); y++) {
      kesit.fill(255, (y - y0) * kw + Math.max(n.x0, x0) - x0, (y - y0) * kw + Math.min(n.x1, x1) - x0);
    }
  }
  return { kesit, kw, kh };
}

// Tam sayfa kipinin hiç görmediği kısa hücre değerleri: Tesseract'ın düzen
// çözümlemesi dar sütundaki yalnız "1/1", "-", "Payda" gibi kısa metinleri
// bazen tümden atlıyor (ipotekli belgelerde malikin hissesi böyle kayboldu).
// Hiçbir kelimenin kutusuna düşmeyen mürekkep bölgeleri bulunur ve yalnızca
// onlar tek satır kipinde okunur.
async function kayiplariKurtar(gri, w, h, satirlar, { dpi, bitis }) {
  const kelimeler = satirlar.flatMap((s) => s.kelimeler);
  const yukler = satirlar.map((s) => s.yuk).filter((y) => y > 0).sort((a, b) => a - b);
  const yuk = yukler[yukler.length >> 1] || 40;
  const hucre = Math.max(4, Math.round(yuk * 0.15));
  const gw = Math.ceil(w / hucre), gh = Math.ceil(h / hucre);
  const ortu = new Uint8Array(gw * gh);
  // Kelimenin yatay kapsamı iki yanına ~0,2 em payla: Tesseract'ın harf
  // bölütlemesi bazen kutuyu son harfin ortasında bitiriyor ("BEYAN" kutusu
  // N'nin yarısında bitti); kalan yarım harf "okunmamış mürekkep" sanılıp
  // ayrıca "N" diye okununca başlık satırı "… BEYAN İRTİFAK BİLGİLERİ N"
  // oluyor, bölüm bulunamıyordu. Pay, iki kelime arasındaki boşluktan
  // (~0,28 em) dardır: komşu hücredeki kısa değer örtülmez.
  for (const s of satirlar) {
    const pay = Math.max(2, Math.round(0.2 * (s.yuk > 0 ? s.yuk : yuk)));
    for (const k of s.kelimeler) {
      const x0 = kapsamBasi(k);
      for (let gy = Math.max(0, Math.floor((k.y0 - 2) / hucre)); gy <= Math.min(gh - 1, Math.floor((k.y1 + 2) / hucre)); gy++) {
        ortu.fill(1, gy * gw + Math.max(0, Math.floor((x0 - pay) / hucre)), gy * gw + Math.min(gw - 1, Math.floor((k.x1 + pay) / hucre)) + 1);
      }
    }
  }
  // Örtülmemiş hücrelerdeki koyu piksel sayısı
  const say = new Uint16Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const o = y * w, go = Math.floor(y / hucre) * gw;
    for (let x = 0; x < w; x++) {
      if (gri[o + x] >= 128) continue;
      const g = go + Math.floor(x / hucre);
      if (!ortu[g]) say[g]++;
    }
  }
  // Mürekkepli hücrelerden bileşenler (yatayda iki hücreye kadar boşluk aynı kelime)
  const etiket = new Int32Array(gw * gh).fill(-1);
  const bolgeler = [];
  for (let i = 0; i < say.length; i++) {
    if (say[i] < 2 || etiket[i] >= 0) continue;
    const b = { gx0: Infinity, gy0: Infinity, gx1: -1, gy1: -1, murekkep: 0 };
    const yigin = [i];
    etiket[i] = bolgeler.length;
    while (yigin.length) {
      const j = yigin.pop();
      const gx = j % gw, gy = (j - gx) / gw;
      b.gx0 = Math.min(b.gx0, gx); b.gx1 = Math.max(b.gx1, gx);
      b.gy0 = Math.min(b.gy0, gy); b.gy1 = Math.max(b.gy1, gy);
      b.murekkep += say[j];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = gx + dx, ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const n = ny * gw + nx;
          if (say[n] >= 2 && etiket[n] < 0) { etiket[n] = bolgeler.length; yigin.push(n); }
        }
      }
    }
    bolgeler.push(b);
  }
  const yeniSatirlar = [];
  let sayac = 0;
  for (const b of bolgeler) {
    const bx0 = b.gx0 * hucre, by0 = b.gy0 * hucre, bx1 = (b.gx1 + 1) * hucre, by1 = (b.gy1 + 1) * hucre;
    const bw = bx1 - bx0, bh = by1 - by0;
    // Toz ve kırıntı değil, satır boyunda; logo/karekod gibi büyük bölge de değil
    if (b.murekkep < 15 || bh > 3 * yuk || bw > w * 0.5 || (bw < 0.15 * yuk && bh < 0.3 * yuk)) continue;
    if (sayac++ >= OCR_AYAR.enCokOnarim || bitis - Date.now() < 1500) break;
    const pay = Math.round(0.4 * yuk);
    const kutu = {
      x0: Math.max(0, bx0 - pay), y0: Math.max(0, by0 - pay), x1: Math.min(w, bx1 + pay), y1: Math.min(h, by1 + pay),
    };
    const { kesit, kw, kh } = kesitAl(gri, w, kutu, kelimeler);
    const veri = await tanima(pgm(kesit, kw, kh), { psm: '7', dpi }, bitis - Date.now());
    const hedef = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
    // Tek harflik buluntu ancak emin okunduysa (ya da boş hücre tiresiyse)
    // kabul: leke ve yarım harf kırıntısı çoğu kez tek harf ve düşük güvenle okunuyor
    let bulunan = satirlariTopla(veri.blocks, kutu.x0, kutu.y0).flatMap((l) => l.kelimeler)
      .filter((n) => icinde(n, hedef, hucre) && n.guven >= 50 && !NOKTA_KIRINTISI.test(n.str)
        && (n.str.length > 1 || n.str === '-' || n.guven >= 70));
    const { guven } = guvenOlc([{ kelimeler: bulunan }]);
    if (!bulunan.length || guven < OCR_AYAR.zayifGuven) {
      const eski = eskiGorusu(await eskiMotorOku(kesit, kw, kh, kutu, hedef, hucre, { dpi, bitis }));
      if (eski && eski.guven > guven) bulunan = eski.kelimeler;
    }
    bulunan = bulunan.filter((n) => !yarimHarfMi(n, kelimeler, yuk));
    if (bulunan.length) yeniSatirlar.push({ kelimeler: bulunan, taban: null, yuk: 0 });
  }
  return yeniSatirlar;
}

// Yalnızca rakam ve sayı ayırıcılarından oluşan kelime (tutar, tarih, pay/payda, yevmiye …)
const SAYI_KARAKTERI = /^[0-9.,/:-]+$/;
const HARF = /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]/;
const sayiIskeleti = (str) => String(str || '').replace(/[^0-9]/g, '');

/**
 * Kelimenin sayı çekirdeği: ilk rakamdan son rakama kadarki kısım ve iki
 * yanındaki ekler ("23528250.00TL" → "" + "23528250.00" + "TL"; "VKN:66116,"
 * → "VKN:" + "66116" + ","). Çekirdekte en az 3 rakam, en çok 2 harf olmalı
 * ve rakamlar (ayırıcılar hariç) çoğunlukta olmalı; değilse null.
 */
export function sayiCekirdegi(str) {
  const m = String(str || '').match(/^(\D*)(\d(?:.*\d)?)(\D*)$/s);
  if (!m) return null;
  const ic = m[2];
  const rakam = (ic.match(/\d/g) || []).length;
  const harf = (ic.match(/[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]/g) || []).length;
  if (rakam < 3 || harf > 2 || /\s/.test(ic) || rakam < 0.6 * ic.replace(/[.,/:-]/g, '').length) return null;
  return { on: m[1], ic, son: m[3] };
}

/**
 * Sayısal kelime için üç görüşlü oylama. Türkçe LSTM modeli temiz basılmış
 * tutarları bile bozabiliyor: "23528250.00" → "235282b50.00" (araya hayalet
 * harf) ya da "235282b0.00" (rakam yerine harf); aynı kesit iki kez
 * okunduğunda bile sonuç değişebiliyor. Kesit üç kez okunur: LSTM (zaten
 * okundu: `temiz`), rakam beyaz listeli LSTM ve eski (şablon tabanlı) motor.
 * Eski motor bağımsız bir görüştür: sayı çekirdeğinin rakam iskeleti
 * (yalnızca rakamlar) eski motorla LSTM okumalarından biri arasında birebir
 * tutuyorsa, o iskeleti taşıyan ve harfleri atılınca yalnızca rakam ve
 * ayırıcıdan oluşan en çok ayırıcılı çekirdek seçilir (eski motor küçük
 * noktayı yutabiliyor: "23528250.00" → "2352825000"); kelimenin ekleri
 * (sayfa okumasındaki "TL", "VKN:") korunur. Tutmazsa null: kelime olduğu gibi
 * kalır ve değer denetimi (belgeOku) şüpheli alanı bildirir.
 */
async function sayiOylamasi(kesit, kw, kh, kutu, k, pay, temiz, eski, { dpi, bitis }) {
  const ana = sayiCekirdegi(k.str);
  if (!ana || bitis - Date.now() < 2500) return null;
  const metin = (kel) => kel.map((n) => n.str).join('');
  const iskelet = (m) => sayiIskeleti(sayiCekirdegi(m)?.ic || '');
  const eskiIskelet = iskelet(eski ? metin(eski.kelimeler) : '');
  if (eskiIskelet.length < 3) return null;
  const beyazVeri = await tanima(pgm(kesit, kw, kh), { psm: '7', dpi, beyazListe: '0123456789.,/:-' }, bitis - Date.now());
  const beyaz = satirlariTopla(beyazVeri.blocks, kutu.x0, kutu.y0).flatMap((l) => l.kelimeler).filter((n) => icinde(n, k, pay));
  const gorusler = [metin(temiz), metin(beyaz)];
  // Seçilen iskelet en az bir yeni LSTM görüşüyle tutmalı (sayfa okuması tek başına yetmez)
  if (!gorusler.some((m) => iskelet(m) === eskiIskelet)) return null;
  // Adaylar öncelik sırasıyla: LSTM'in yeni okuması, sayfa okuması, beyaz
  // listeli okuma. Çekirdeğindeki harf atılır ("235282b50.00" → "23528250.00");
  // ekler adayın kendisinden gelir ("(8N:8333302)" sayfa okumasında "SN:"
  // bozuk, yeni okumada sağlam). Beyaz listeli okuma harf taşıyamaz: ekleri
  // (TL, VKN:) sayfa okumasından alınır, sayfa okumasının çekirdeği de
  // harfliyse (ekin sınırı belirsiz) alınmaz.
  const kaynaklar = [[gorusler[0], null], [k.str, null], [gorusler[1], ana]];
  const adaylar = [];
  for (const [m, ekler] of kaynaklar) {
    const c = sayiCekirdegi(m);
    if (!c || sayiIskeleti(c.ic) !== eskiIskelet) continue;
    const ic = c.ic.replace(/[^0-9.,/:-]/g, '');
    if (!SAYI_KARAKTERI.test(ic)) continue;
    if (ekler && harfliSayi(k.str)) continue;
    adaylar.push({ ic, on: (ekler || c).on, son: (ekler || c).son });
  }
  if (!adaylar.length) return null;
  // Ayırıcılar (rakamlar atılınca kalan ".", "/", ".,"…) çoğunluğa göre;
  // eşitlikte öncelik sırası (eski motor noktayı yutar; LSTM ise bazen
  // fazladan "," ekliyor: "120050.,43")
  const imza = (ic) => ic.replace(/\d/g, '');
  const say = new Map();
  for (const a of adaylar) say.set(imza(a.ic), (say.get(imza(a.ic)) || 0) + 1);
  const enCok = Math.max(...say.values());
  const secilen = adaylar.find((a) => say.get(imza(a.ic)) === enCok);
  return secilen.on + secilen.ic + secilen.son;
}

// Sayı çekirdeğinin içinde harf var mı ("235282b0.00")
const harfliSayi = (str) => /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]/.test(sayiCekirdegi(str)?.ic || '');

/**
 * Rakamların arasına karışmış harf (yerinde işaretler): "235282b0.00",
 * "4b58b6". Böyle kelime zayıf sayılıp ikinci görüşe (sayiOylamasi) gider.
 * Harf yalnızca rakamların arasında olmalı: "22/A", "3.BODRUM" değerdir.
 */
function supheliSayilariIsaretle(satirlar) {
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      const yalin = k.str.replace(/[.,/:-]/g, '');
      if (!/\d[A-Za-zÇĞİÖŞÜçğıöşü]{1,2}\d/.test(k.str) || (yalin.match(/\d/g) || []).length < 3) continue;
      if (/^[A-Za-zÇĞİÖŞÜçğıöşü]|[A-Za-zÇĞİÖŞÜçğıöşü]$/.test(yalin)) continue;
      k.sayiSupheli = true;
      k.guven = Math.min(k.guven, OCR_AYAR.zayifGuven - 1);
    }
  }
}

/**
 * Hayalet harfler (yerinde siler): LSTM bazen iki rakamın arasına, kendi
 * mürekkebi olmayan bir harf ya da rakam koyuyor ("23528250.00" →
 * "235282b50.00", "455/36434" → "4555/36434", "110000" → "1100900"); o harfin
 * kutusu dardır ve komşularının kutularıyla örtüşür. Rakam içeren kelimede,
 * kutusunun yalnızca kendine ait sütunlarında (komşu harflerin kutularına
 * girmeyen kısım) hiç koyu piksel bulunmayan harf atılır: iki rakam
 * arasındaki harf ya da dar (rakamların ortanca genişliğinin %70'inden dar)
 * rakam. Tesseract böyle kelimenin güvenini %0–30 verir (hayalet yolu
 * bozuyor; harflerin kendi güvenleri %80'in üstünde). Hayalet atılınca
 * kelimenin güveni zayıf eşiğinin hemen altına çekilir: kelimede başka bir
 * bozukluk da olabilir ("74557" → "TAB5T7"), ikinci görüş yine alınır; ama
 * yeniden okuma atılan rakamı geri getiriyorsa ("4555/36434") alınmaz
 * (zayiflariOnar) ve değer, kalan okuma geometriyle doğrulandığı için düşük
 * güvenli sayılmaz.
 */
function hayaletHarfleriAt(gri, w, satirlar) {
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      const sem = k.semboller || [];
      if (sem.length < 3 || (k.str.match(/\d/g) || []).length < 2 || sem.map((x) => x.str).join('') !== k.str) continue;
      const rakamGen = sem.filter((x) => /[0-9]/.test(x.str)).map((x) => x.x1 - x.x0).sort((a, b) => a - b);
      const ortancaGen = rakamGen[rakamGen.length >> 1] || 0;
      const atilan = new Set();
      for (let i = 0; i < sem.length; i++) {
        const x = sem[i];
        const genislik = x.x1 - x.x0;
        // İki rakamın arasındaki harf ("(8SN:" gibi bir yerde S gerçektir) ya da dar rakam
        const harf = HARF.test(x.str) && /[0-9]/.test(sem[i - 1]?.str || '') && /[0-9]/.test(sem[i + 1]?.str || '');
        const darRakam = /[0-9]/.test(x.str) && i > 0 && i + 1 < sem.length && genislik < 0.7 * ortancaGen;
        if (!harf && !darRakam) continue;
        const sol = i > 0 ? sem[i - 1].x1 : -Infinity;
        const sag = i + 1 < sem.length ? sem[i + 1].x0 : Infinity;
        const a = Math.max(x.x0, sol), b = Math.min(x.x1, sag);
        // Kutunun en az %40'ı komşularla örtüşmeli (gerçek harf yan yana durur)
        if (genislik <= 0 || (b - a) > 0.6 * genislik) continue;
        let koyu = 0;
        for (let y = Math.max(0, k.y0); y < k.y1 && !koyu; y++) {
          for (let xx = Math.max(0, Math.ceil(a)); xx < Math.floor(b); xx++) if (gri[y * w + xx] < 128) { koyu++; break; }
        }
        if (!koyu) atilan.add(i);
      }
      if (!atilan.size) continue;
      k.semboller = sem.filter((_, i) => !atilan.has(i));
      k.str = k.semboller.map((x) => x.str).join('');
      k.guven = Math.max(k.guven, OCR_AYAR.zayifGuven - 1);
      k.hayalet = true;
    }
  }
}

/**
 * Kurtarılan kısa kelime, komşu kelimenin yarım kalan harfinin ikinci okunuşu
 * mu? LSTM'in harf kutuları bazen kaymış: "BEYAN" kelimesinin kutusu N'nin
 * ortasında bitiyor, kalan yarım "N" ayrıca okunuyor ve başlık "… BEYAN N
 * İRTİFAK …" olup bölüm bulunamıyordu. Aynı satırda, araya kelime boşluğu
 * girmeden duran ve komşunun sonuyla (ya da başıyla) aynı harfleri taşıyan
 * kısa buluntu atılır.
 */
function yarimHarfMi(n, kelimeler, yuk) {
  if (n.str.length > 3) return false;
  const bosluk = 0.3 * yuk;
  return kelimeler.some((k) => {
    const oy = Math.min(k.y1, n.y1) - Math.max(k.y0, n.y0);
    if (oy < 0.5 * Math.min(k.y1 - k.y0, n.y1 - n.y0)) return false;
    if (n.x0 >= k.x1 - bosluk && n.x0 - k.x1 <= bosluk) return k.str.endsWith(n.str);
    if (n.x1 <= k.x0 + bosluk && k.x0 - n.x1 <= bosluk) return k.str.startsWith(n.str);
    return false;
  });
}

// Zayıf kelimeler için ikinci görüş: kelimenin çevresinden alınan kesit tek
// satır kipinde (PSM 7) yeniden okunur; daha güvenli okuma eskisinin yerine
// geçer. Tam sayfa kipleri kısa, bağlamsız hücre metinlerinde (Ş/B/İ,
// Ada/Parsel, tek başına "-") birbirinin tersi hatalar yapıyor; kesit okuması
// ikisinden de iyi. İki okumada da zayıf kalan kısa "kelime" çöptür.
async function zayiflariOnar(gri, w, h, satirlar, { dpi, bitis }) {
  const adaylar = [];
  for (const s of satirlar) for (const k of s.kelimeler) if (k.guven < OCR_AYAR.zayifGuven) adaylar.push({ s, k });
  // Önce şüpheli sayılar (tutar, yevmiye), sonra en zayıftan başlayarak
  adaylar.sort((a, b) => (b.k.sayiSupheli ? 1 : 0) - (a.k.sayiSupheli ? 1 : 0) || a.k.guven - b.k.guven);
  const atilacak = new Set();
  const yerine = new Map();
  const tumKelimeler = satirlar.flatMap((s) => s.kelimeler);
  for (const { s, k } of adaylar.slice(0, OCR_AYAR.enCokOnarim)) {
    if (bitis - Date.now() < 1500) break;
    const yuk = s.yuk > 0 ? s.yuk : k.y1 - k.y0;
    const kutu = {
      x0: Math.max(0, Math.floor(k.x0 - 0.6 * yuk)), x1: Math.min(w, Math.ceil(k.x1 + 0.6 * yuk)),
      y0: Math.max(0, Math.floor(k.y0 - 0.4 * yuk)), y1: Math.min(h, Math.ceil(k.y1 + 0.4 * yuk)),
    };
    if (kutu.x1 - kutu.x0 < 4 || kutu.y1 - kutu.y0 < 4) continue;
    // Kesite taşan komşu kelimeler beyaza boyanır: yoksa ikinci okuma
    // komşunun parçasını bu kelimenin yerine koyabiliyordu ("Aktif" → "Aktiftif").
    // Aynı yeri büyük ölçüde kaplayan "ikiz" okuma boyanmaz.
    const komsular = tumKelimeler.filter((n) => {
      if (n === k) return false;
      const ortak = Math.max(0, Math.min(n.x1, k.x1) - Math.max(n.x0, k.x0)) * Math.max(0, Math.min(n.y1, k.y1) - Math.max(n.y0, k.y0));
      return ortak <= 0.3 * (n.x1 - n.x0) * (n.y1 - n.y0);
    });
    const { kesit, kw, kh } = kesitAl(gri, w, kutu, komsular);
    // Komşular silinince kutusunda mürekkep kalmayan "kelime" hayalettir:
    // tam sayfa kipi iki satırın kırıntılarından ya da çizgi artığından üretmiş
    if (murekkepOrani(kesit, kw, k, kutu.x0, kutu.y0) < 0.02) { atilacak.add(k); continue; }
    const veri = await tanima(pgm(kesit, kw, kh), { psm: '7', dpi }, bitis - Date.now());
    // Kesitteki kelimelerden yalnızca özgün kutunun içine düşenler
    const pay = 0.3 * yuk;
    const yeni = satirlariTopla(veri.blocks, kutu.x0, kutu.y0).flatMap((l) => l.kelimeler)
      .filter((n) => icinde(n, k, pay));
    const temiz = yeni.filter((n) => !(n.guven < 60 && NOKTA_KIRINTISI.test(n.str)));
    const { guven } = guvenOlc([{ kelimeler: temiz }]);
    // Eski motorun görüşü: rakam ağırlıklı ve emin okuma, iki LSTM okumasından
    // da güvenliyse. Eski motor küçük noktalamayı yutabiliyor ("120050.43" →
    // "12005043"): LSTM okumasındaki ayırıcılardan eksik olan görüş alınmaz.
    const eskiHam = await eskiMotorOku(kesit, kw, kh, kutu, k, pay, { dpi, bitis });
    const eski = eskiGorusu(eskiHam);
    const eskiMetin = eski ? eski.kelimeler.map((n) => n.str).join('') : '';
    const ayirici = (str) => (str.match(/[.,/:-]/g) || []).length;
    const lstmAyirici = Math.max(ayirici(k.str), ayirici(temiz.map((n) => n.str).join('')));
    if (k.sahteEgik) {
      // Görüntüde eğik çizgi olmayan "/": yalnızca o konumları rakamla dolduran okuma kabul
      if (eski && egikYerineRakam(k.str, eskiMetin)) yerine.set(k, eski.kelimeler);
      else if (temiz.length === 1 && egikYerineRakam(k.str, temiz[0].str)) yerine.set(k, temiz);
      continue;
    }
    if (sayiCekirdegi(k.str)) {
      let secim = await sayiOylamasi(kesit, kw, kh, kutu, k, pay, temiz, eskiHam, { dpi, bitis });
      if (secim !== null && k.hayalet && sayiIskeleti(secim).length > sayiIskeleti(k.str).length) secim = k.str;
      if (secim !== null) {
        if (secim !== k.str) yerine.set(k, [{ ...k, str: secim, guven: Math.max(k.guven, OCR_AYAR.zayifGuven), semboller: [] }]);
        continue;
      }
      // Oylama sonuçsuz: yeni LSTM okuması sayının içine harf sokuyorsa alınmaz
      // (doğru okunmuş "23528250.00TL" → "235282b50.00 TL" olmasın)
      if (harfliSayi(temiz.map((n) => n.str).join('')) && !harfliSayi(k.str)) continue;
    }
    // Hayaleti atılmış kelimede, atılan rakamı geri getiren okuma alınmaz
    const temizMetin = temiz.map((n) => n.str).join('');
    if (k.hayalet && sayiIskeleti(temizMetin).length > sayiIskeleti(k.str).length) continue;
    if (eski && eski.guven > Math.max(guven, k.guven) && ayirici(eskiMetin) >= lstmAyirici) yerine.set(k, eski.kelimeler);
    else if (temiz.length && guven > k.guven && guven >= OCR_AYAR.copGuven) yerine.set(k, temiz);
    else if (k.guven < OCR_AYAR.copGuven && k.str.length <= 3) atilacak.add(k);
    else if (k.guven < 60 && NOKTA_KIRINTISI.test(k.str)) atilacak.add(k);
  }
  return satirlar
    .map((s) => ({
      ...s,
      kelimeler: s.kelimeler.filter((k) => !atilacak.has(k)).flatMap((k) => yerine.get(k) || [k]),
    }))
    .filter((s) => s.kelimeler.length);
}

async function tanima(goruntu, { psm, dpi, motor = 'lstm', beyazListe = '' }, kalanMs) {
  const isci = await sureli(isciAl(motor), kalanMs);
  isBasladi(isci);
  const is = (async () => {
    // debug_file: Tesseract'ın tanı çıktısı (boş kesitte "Total count=0 …"
    // istatistik dökümü) sunucu günlüğüne değil hiçliğe yazılsın
    // classify_enable_learning: eski motorun uyarlamalı sınıflandırıcısı her
    // okumadan öğreniyor; sonuç belgelerin işlenme sırasına bağlı olmasın
    // (aynı belge her zaman aynı okunsun) diye kapalı.
    // tessedit_char_whitelist işçide kalıcıdır: her çağrıda (boş da olsa) yazılır.
    await isci.setParameters({
      tessedit_pageseg_mode: psm, user_defined_dpi: dpi, debug_file: '/dev/null',
      tessedit_char_whitelist: beyazListe,
      ...(motor === 'eski' ? { classify_enable_learning: '0' } : {}),
    });
    const { data } = await isci.recognize(goruntu, {}, { text: false, blocks: true });
    return data;
  })();
  // İşçi çökerse (WASM bellek hatası vb.) iş hemen düşsün
  const cokus = new Promise((_, red) => { calisanIs = { red }; });
  try {
    return await sureli(Promise.race([is, cokus]), kalanMs);
  } catch (e) {
    throw e instanceof OcrHatasi ? e : new OcrHatasi('ocr-hata', `OCR başarısız: ${e?.message || e}`);
  } finally {
    calisanIs = null;
  }
}

// Tesseract blok ağacından satırlar: [{ kelimeler: [{ str, guven, x0, y0, x1, y1 }], taban, yuk }]
// Kesitten okunduysa (dx, dy) kesitin sayfadaki yeri: kutular sayfa pikseline taşınır.
// Harf (sembol) kutuları eğik çizgi denetimi için saklanır.
function satirlariTopla(bloklar, dx = 0, dy = 0) {
  const satirlar = [];
  const kutu = (b) => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
  for (const b of bloklar || []) {
    for (const p of b.paragraphs || []) {
      for (const l of p.lines || []) {
        const kelimeler = [];
        for (const k of l.words || []) {
          const str = String(k.text || '').replace(/\s+/g, ' ').trim();
          if (!str || CIZGI_ARTIGI.test(str)) continue;
          const semboller = (k.symbols || []).filter((x) => x.text).map((x) => ({ str: x.text, guven: x.confidence, ...kutu(x.bbox) }));
          kelimeler.push({ str, guven: k.confidence, ...kutu(k.bbox), semboller });
        }
        if (!kelimeler.length) continue;
        const bl = l.baseline;
        const taban = bl ? { x0: bl.x0 + dx, y0: bl.y0 + dy, x1: bl.x1 + dx, y1: bl.y1 + dy } : null;
        // Satır yüksekliği harflerden (bkz. harfBoyu); Tesseract'ın rowHeight'ı yedek
        const em = harfBoyu(kelimeler);
        satirlar.push({ kelimeler, taban, yuk: em ? em * SATIR_EM : Number(l.rowAttributes?.rowHeight) || 0 });
      }
    }
  }
  return satirlar;
}

// Kelimenin merkezi hedef kutunun (pay kadar genişletilmiş) içinde mi
const icinde = (n, k, pay) => {
  const cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2;
  return cx >= k.x0 - pay && cx <= k.x1 + pay && cy >= k.y0 - pay && cy <= k.y1 + pay;
};

// Rakam ağırlıklı mı (yevmiye, tarih, pay/payda, sistem numarası …)
function rakamAgirlikli(str) {
  const rakam = (str.match(/[0-9]/g) || []).length;
  const harf = (str.match(/[A-Za-zÇĞİÖŞÜçğıöşü]/g) || []).length;
  return rakam >= 2 && rakam >= 0.6 * (rakam + harf);
}

/**
 * Kesiti eski motorla (PSM 7) okur: { kelimeler, guven } (kesit hedef kutuya
 * süzülmüş), okunamazsa null. Görüş olarak kullanılmadan önce eskiGorusu'ndan
 * geçer (harf ağırlıklı metinde eski motora güvenilmez: Türkçe harfleri LSTM
 * daha iyi okuyor); sayı oylamasında ham hâli bağımsız bir oydur.
 */
async function eskiMotorOku(kesit, kw, kh, { x0, y0 }, hedef, pay, { dpi, bitis }) {
  if (bitis - Date.now() < 1500) return null;
  let veri;
  try {
    veri = await tanima(pgm(kesit, kw, kh), { psm: '7', dpi, motor: 'eski' }, bitis - Date.now());
  } catch (e) {
    if (e?.kod === 'ocr-zaman') throw e;
    return null; // ikinci görüş alınamadı: LSTM sonucu geçerli kalır
  }
  const kelimeler = satirlariTopla(veri.blocks, x0, y0).flatMap((l) => l.kelimeler)
    .filter((n) => icinde(n, hedef, pay) && !NOKTA_KIRINTISI.test(n.str));
  const { guven } = guvenOlc([{ kelimeler }]);
  return kelimeler.length ? { kelimeler, guven } : null;
}

/** Eski motorun görüşü yalnızca rakam ağırlıklı ve en az `zayifGuven` güvenliyse geçerlidir. */
function eskiGorusu(ham) {
  if (!ham || ham.guven < OCR_AYAR.zayifGuven) return null;
  return rakamAgirlikli(ham.kelimeler.map((n) => n.str).join('')) ? ham : null;
}

// İkinci okuma, ilk okumadaki "/" konumlarını rakamla doldurmuş, gerisi aynı mı
function egikYerineRakam(ilk, ikinci) {
  if (!ikinci || ilk.length !== ikinci.length || ilk === ikinci) return false;
  for (let i = 0; i < ilk.length; i++) {
    if (ilk[i] === ikinci[i]) continue;
    if (ilk[i] !== '/' || !/[0-9]/.test(ikinci[i])) return false;
  }
  return true;
}

/**
 * Sahte eğik çizgi (yerinde işaretler): Türkçe model Roboto gibi yazı
 * tiplerinde bazı rakamları ("7" …) emin biçimde "/" okuyor; yevmiye "#####"
 * yerine "###/#" olunca hücrenin tarih/saat/yevmiyesi topluca okunamıyordu.
 * "/" harfinin kutusunda eğik çizgi biçiminde bileşen yoksa ama harf boyunda
 * başka bir bileşen varsa kelime ikinci görüşe gönderilir (zayiflariOnar).
 */
function sahteEgikIsaretle(gri, w, satirlar) {
  const h = Math.floor(gri.length / w);
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      if (!/[0-9]\/|\/[0-9]/.test(k.str) || !k.semboller?.some((x) => x.str === '/')) continue;
      const yuk = s.yuk > 0 ? s.yuk : (k.y1 - k.y0) / 0.8;
      const kutu = { x0: Math.max(0, k.x0 - 2), y0: Math.max(0, k.y0 - 2), x1: Math.min(w, k.x1 + 2), y1: Math.min(h, k.y1 + 2) };
      const bil = bilesenler(gri, w, kutu).filter((b) => b.alan >= 6);
      const ortusme = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const sahte = k.semboller.some((x) => {
        if (x.str !== '/') return false;
        // Bu harfin bileşenleri: yatayda en çok bu harfle örtüşenler
        const kendi = bil.filter((b) => {
          const o = ortusme(x, b);
          return o > 0 && k.semboller.every((y) => y === x || ortusme(y, b) <= o);
        });
        return kendi.length > 0 && kendi.every((b) => !egikCizgiMi(b, yuk))
          && kendi.some((b) => b.y1 - b.y0 + 1 >= 0.55 * yuk);
      });
      if (sahte) {
        k.sahteEgik = true;
        k.guven = Math.min(k.guven, OCR_AYAR.zayifGuven - 1);
      }
    }
  }
}

// Eğik çizgi yerine okunabilen harfler ("40757/3" → "4075713", "/1//11" → "/1411")
const EGIK_YERINE = /^[1lIİi|!/4L]$/;

/**
 * Eğik çizgi düzeltmesi (yerinde). Türkçe model rakam yanındaki "/" işaretini
 * temiz görüntüde bile "1", "l" ya da "4" (çift çizgi) okuyor ya da hiç
 * okumuyor; ada/parsel, pay/payda, blok/kat değerleri bozuluyordu. Kelimenin
 * görüntüsündeki her bileşen geometrik olarak sınanır (raster.egikCizgiMi):
 *   - bileşenleri yalnızca eğik çizgiden oluşan harf "/" olur (iki bileşen "//");
 *   - eğik çizginin üstüne düşen ama kendi bileşeni olmayan harf (aynı
 *     çizgiyi ikinci kez okumuş "hayalet" harf) atılır;
 *   - hiçbir harfe düşmeyen ya da başka bir harfin kutusuna taşmış eğik
 *     çizgi kendi yerine "/" olarak eklenir ("1/1" → "11" okunmuştu).
 * Yalnızca rakam ya da "/" içeren kelimelere uygulanır (değerler); sabit
 * etiketleri sözlük düzeltir.
 */
function egikCizgileriDuzelt(gri, w, satirlar) {
  const h = Math.floor(gri.length / w);
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      // Değerler: rakam, "/" ya da "%" (ve modelin "%" yerine okuduğu işaretler) içeren kelimeler
      if (!/[0-9/%&»«$#]/.test(k.str) || !k.semboller?.length) continue;
      const yuk = s.yuk > 0 ? s.yuk : (k.y1 - k.y0) / 0.8;
      const kutu = { x0: Math.max(0, k.x0 - 2), y0: Math.max(0, k.y0 - 2), x1: Math.min(w, k.x1 + 2), y1: Math.min(h, k.y1 + 2) };
      const tum = bilesenler(gri, w, kutu)
        .filter((b) => b.alan >= 6)
        .map((b) => ({ ...b, egik: egikCizgiMi(b, yuk), cx: (b.x0 + b.x1) / 2 }));
      // "%" işaretleri ayrıca tanınır; parçaları (eğik çizgi + iki halka) aşağıdaki "/" kurallarına girmez
      const yuzdeler = yuzdeleriBul(tum);
      const yuzdeParcasi = new Set(yuzdeler.flatMap((y) => y.parcalar));
      const bil = tum.filter((b) => !yuzdeParcasi.has(b));
      if (!bil.some((b) => b.egik) && !yuzdeler.length) continue;
      const sem = k.semboller.map((x) => ({ ...x, bil: [] }));
      const ortusme = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const yetim = [];
      const sahip = new Map(); // bileşen → harf
      for (const b of bil) {
        let enIyi = null, enCok = 0;
        for (const x of sem) { const o = ortusme(x, b); if (o > enCok) { enCok = o; enIyi = x; } }
        if (enIyi) { enIyi.bil.push(b); sahip.set(b, enIyi); } else if (b.egik) yetim.push(b);
      }
      // "%": merkezi işaretin içine düşen ilk harf "%" olur, ötekiler (aynı
      // işaretin "9/6" gibi ikinci okunuşu) düşer. Model "%36"yı "436" okuyor.
      const parcalar = [];
      for (const y of yuzdeler) {
        const icindekiler = sem.filter((x) => (x.x0 + x.x1) / 2 >= y.x0 && (x.x0 + x.x1) / 2 <= y.x1);
        icindekiler.forEach((x, i) => { x.yuzde = i === 0 ? '%' : ''; });
        if (!icindekiler.length) parcalar.push({ x: (y.x0 + y.x1) / 2, str: '%' });
      }
      for (const x of sem) {
        let yeni = x.str;
        const egik = x.bil.filter((b) => b.egik);
        const kendi = x.bil.filter((b) => !b.egik);
        // Harfin kutusu yanındaki eğik çizgiyi de kapsamış olabilir ("1/1" → "11"):
        // çizgi harfin kendi bileşenleriyle yatayda belirgin örtüşmüyorsa ayrı "/"
        // sayılır. Örtüşüyorsa harfin kopmuş parçasıdır (kolu ayrılmış "4" ya da "7").
        const ayri = egik.filter((b) => kendi.every((c) => ortusme(b, c) <= 0.3 * (b.x1 - b.x0 + 1)));
        if (x.yuzde !== undefined) {
          yeni = x.yuzde;
        } else if (x.str === '/') {
          // Model art arda iki eğik çizgiyi ("B/3//23") tek "/" okuyabiliyor: bileşen sayısı kadar
          if (egik.length >= 2 && !kendi.length) yeni = '/'.repeat(egik.length);
        } else if (EGIK_YERINE.test(x.str)) {
          // "4" ancak iki çizgiyse "//" olur (tek kolu kopmuş gerçek "4" değil)
          if (x.bil.length && egik.length === x.bil.length && (x.str !== '4' || egik.length >= 2)) yeni = '/'.repeat(x.bil.length);
          else if (!x.bil.length && bil.some((b) => b.egik && ortusme(x, b) > 0)) yeni = '';
          else if (kendi.length) yetim.push(...ayri);
        } else if (!x.bil.length && HARF.test(x.str) && bil.some((b) => b.egik && ortusme(x, b) > 0.3 * (x.x1 - x.x0))) {
          // Kendi mürekkebi olmayan, eğik çizginin üstüne düşmüş harf: çizginin
          // ikinci okunuşu ("C/7//32" → "C/TİN32": "//" hem "İ" hem "N" okunmuş)
          yeni = '';
        } else if (!/[%‰½¼¾]/.test(x.str)) {
          yetim.push(...ayri);
        }
        // Harfin konumu kendi (eğik olmayan) bileşenlerinden: kutusu çizgiyi de kapsıyorsa sıra şaşmasın
        const cx = kendi.length ? kendi.reduce((t, b) => t + b.cx, 0) / kendi.length : (x.x0 + x.x1) / 2;
        x.parca = { x: cx, str: yeni };
        parcalar.push(x.parca);
      }
      // Sahipsiz eğik çizgi kendi yerine "/" olur; ama mürekkepsiz okunmuş bir
      // "/" harfinin hemen yanındaysa o çizgi zaten okunmuştur (harf kutusu
      // kaymış): ikinci kez eklenirse "İSTANBUL/ÜMRANİYE" → "İSTANBUL//ÜMRANİYE"
      const bosEgikler = sem.filter((x) => x.str === '/' && x.yuzde === undefined && !x.bil.some((b) => b.egik));
      for (const b of yetim) {
        const sahibi = bosEgikler.find((x) => ortusme(x, b) > -0.3 * yuk);
        if (sahibi) { bosEgikler.splice(bosEgikler.indexOf(sahibi), 1); continue; }
        parcalar.push({ x: b.cx, str: '/' });
      }
      // Kalan mürekkepsiz "/" harfi, başka bir harfin "/" olarak okuduğu
      // çizginin üstündeyse aynı çizginin ikinci okunuşudur ("B/3//24" →
      // "B/34/24": "4" iki çizgiyle "//" olunca ardındaki "/" fazladan kalıyordu)
      for (const x of bosEgikler) {
        const ustundeki = bil.filter((b) => b.egik && ortusme(x, b) > 0.3 * (x.x1 - x.x0));
        if (ustundeki.length && ustundeki.every((b) => sahip.get(b)?.parca?.str.includes('/'))) x.parca.str = '';
      }
      parcalar.sort((a, b) => a.x - b.x);
      const yeniMetin = parcalar.map((p) => p.str).join('');
      if (yeniMetin && yeniMetin !== k.str && yeniMetin.replace(/\//g, '').length > 0) k.str = yeniMetin;
    }
  }
}

/**
 * "%" işaretleri: bir eğik çizgi, sol üstünde ve sağ altında birer küçük
 * halka (delikli bileşen). Türkçe model "%" işaretini neredeyse hiç
 * tanımıyor ("%36" → "436", "9/636", "& 36"); eski düzeltme de içindeki eğik
 * çizgiyi "/" sanıp "/436" yapıyordu. Halka, çizginin boyunun %75'inden
 * kısadır: yanındaki rakamlar (çizgi boyunda) halka sayılmaz.
 * @returns {{ x0, x1, parcalar }[]}
 */
function yuzdeleriBul(bil) {
  const out = [];
  for (const e of bil) {
    if (!e.egik) continue;
    const eh = e.y1 - e.y0 + 1;
    const ecx = (e.x0 + e.x1) / 2, ecy = (e.y0 + e.y1) / 2;
    const halka = (b) => !b.egik && b !== e && b.y1 - b.y0 + 1 <= 0.75 * eh && b.x1 - b.x0 + 1 <= 0.9 * eh
      && b.x1 >= e.x0 - 0.3 * eh && b.x0 <= e.x1 + 0.3 * eh && delikVar(b);
    const ust = bil.filter((b) => halka(b) && (b.x0 + b.x1) / 2 < ecx && (b.y0 + b.y1) / 2 < ecy && b.y0 <= e.y0 + 0.25 * eh);
    const alt = bil.filter((b) => halka(b) && (b.x0 + b.x1) / 2 > ecx && (b.y0 + b.y1) / 2 > ecy && b.y1 >= e.y1 - 0.25 * eh);
    if (ust.length !== 1 || alt.length !== 1) continue;
    out.push({ x0: Math.min(e.x0, ust[0].x0), x1: Math.max(e.x1, alt[0].x1), parcalar: [e, ust[0], alt[0]] });
  }
  return out;
}

// Bileşenin içinde kapalı bir boşluk (delik) var mı: kutunun kenarından
// başlayan doldurmanın ulaşamadığı bileşen dışı piksel
function delikVar(b) {
  const bw = b.x1 - b.x0 + 3, bh = b.y1 - b.y0 + 3;
  const d = new Uint8Array(bw * bh); // 1: bileşen, 2: dışarıdan ulaşılan
  for (const [y, xs] of b.satirlar) for (const x of xs) d[(y - b.y0 + 1) * bw + (x - b.x0 + 1)] = 1;
  const yigin = [0];
  d[0] = 2;
  while (yigin.length) {
    const i = yigin.pop();
    const x = i % bw, y = (i - x) / bw;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
      const n = ny * bw + nx;
      if (!d[n]) { d[n] = 2; yigin.push(n); }
    }
  }
  for (let i = 0; i < d.length; i++) if (!d[i]) return true;
  return false;
}

// Kelime kutusunun, komşular beyaza boyandıktan sonra kalan koyu piksel
// oranı. Tam sayfa kipi bazen iki satırın arasındaki boşluktan, üstteki ve
// alttaki satırın kırıntılarını birleştirip "hayalet" bir kelime üretiyor
// (iki komşu satır silinince kutunun içi boş kalır).
function murekkepOrani(kesit, kw, k, x0, y0) {
  let koyu = 0, toplam = 0;
  for (let y = k.y0 - y0; y < k.y1 - y0; y++) {
    for (let x = k.x0 - x0; x < k.x1 - x0; x++) {
      toplam++;
      if (kesit[y * kw + x] < 128) koyu++;
    }
  }
  return toplam ? koyu / toplam : 0;
}

function guvenOlc(satirlar) {
  let pay = 0, karakter = 0;
  for (const s of satirlar) {
    for (const k of s.kelimeler) {
      const n = k.str.length;
      pay += k.guven * n;
      karakter += n;
    }
  }
  return { guven: karakter ? pay / karakter : 0, karakter };
}

// ---------------------------------------------------------------------------
// Kelimeler → pdf.js biçiminde sayfa yapısı
// ---------------------------------------------------------------------------
/**
 * OCR sonucunu (piksel) pdfOku sayfa yapısına (pt) çevirir.
 * @param {{ satirlar, cizgiler, guven, karakter, psm }} sonuc  goruntuOku çıktısı
 * @param {{ no, genislik, yukseklik, olcek }} sayfa
 */
export function sayfaYapisi(sonuc, { no, genislik, yukseklik, olcek }) {
  const pt = (px) => px / olcek;
  const cizgiler = {
    yatay: hatBirlestir(sonuc.cizgiler.yatay.map((c) => ({
      x0: pt(c.x0), x1: pt(c.x1), y: pt(c.y), k: pt(c.k), renk: '#000000',
    })), 'y', 'x0', 'x1'),
    dikey: hatBirlestir(sonuc.cizgiler.dikey.map((c) => ({
      x: pt(c.x), y0: pt(c.y0), y1: pt(c.y1), k: pt(c.k), renk: '#000000',
    })), 'x', 'y0', 'y1'),
  };
  // Tek başına nokta/virgül öğesi ve öğe başındaki kopuk nokta: tablo çizgisi
  // kavşağının ya da tozun okunuşu (boş hücre "." okunuyordu); değer taşımaz
  const ham = ifadeleriBirlestir(ogeleriKur(sonuc.satirlar, cizgiler, pt), cizgiler)
    .map((o) => ({ ...o, str: o.str.replace(/^[.,]\s+(?=\S)/, '') }))
    .filter((o) => !/^[.,\s]*$/.test(o.str));
  for (const o of ham) o.str = belirtecDuzelt(sozlukDuzelt(o.str, o.guven));
  const yapi = { no, genislik, yukseklik, cizgiler, dolgular: [] };
  Object.assign(yapi, gurultuAyikla(ham, yapi));
  yapi.ocr = { guven: Math.round(sonuc.guven), karakter: sonuc.karakter, psm: sonuc.psm };
  return yapi;
}

// Etiket parçalara bölünmüş olabilir: Tesseract bir etiketi iki örtüşen satırda
// yarım yarım okuyunca hücre "Cilt/Sayfa" + "NNo:" gibi parçalardan kuruluyor.
// Aynı metin satırında, aralarında tablo çizgisi olmayan ardışık 2-3 öğenin
// birleşimi uzun bir sözlük girdisine oturuyorsa (≥ 8 harf) tek öğe olur.
// Yalnızca sözlük eşleşmesi varsa birleştirilir: değerlere dokunulmaz.
function ifadeleriBirlestir(ogeler, cizgiler) {
  // Soldan sağa: bir etiketin parçaları en soldaki parçadan başlayarak toplanır
  // (taban sırası, birkaç onda bir pt yukarıdaki ikiz parçayı önce tüketiyordu)
  const sirali = ogeler.slice().sort((a, b) => a.x - b.x || a.taban - b.taban);
  const kullanildi = new Set();
  const birlesen = new Map(); // ilk parça → birleşik öğe
  for (let i = 0; i < sirali.length; i++) {
    const a = sirali[i];
    if (kullanildi.has(a)) continue;
    // Aynı satırdaki sağ komşular (soldan sağa)
    const komsu = sirali.filter((b) => b !== a && !kullanildi.has(b) && b.x > a.x
      && Math.abs(b.taban - a.taban) <= 0.35 * Math.min(a.boyut, b.boyut)).sort((p, q) => p.x - q.x);
    let birlesik = null;
    for (let n = Math.min(2, komsu.length); n >= 1 && !birlesik; n--) {
      const grup = [a, ...komsu.slice(0, n)];
      const bitisik = grup.every((g, j) => j === 0 || (g.x - (grup[j - 1].x + grup[j - 1].w) <= 1.5 * a.boyut
        && !cizgiler.dikey.some((d) => d.x > grup[j - 1].x + grup[j - 1].w - 0.5 && d.x < g.x + 0.5
          && d.y0 <= a.y + a.h / 2 && d.y1 >= a.y + a.h / 2)));
      if (!bitisik) continue;
      const metin = grup.map((g) => g.str).join(' ');
      if (anahtar(metin).length < 8 || grup.some((g) => SOZLUK_TAM.has(anahtar(g.str)) && anahtar(g.str).length >= 8)) continue;
      const guven = Math.min(...grup.map((g) => g.guven));
      const duz = sozlukDuzelt(metin, Math.min(guven, 89), { ifade: true });
      if (duz !== metin && SOZLUK_TAM.has(anahtar(duz)) && anahtar(duz).length >= 8) {
        const son = grup[grup.length - 1];
        birlesik = { ...a, str: duz, w: yuvarla(son.x + son.w - a.x), guven, parcalar: grup };
        for (const g of grup) kullanildi.add(g);
      }
    }
    if (birlesik) birlesen.set(a, birlesik);
    else kullanildi.add(a);
  }
  // Özgün sıra korunur: birleşik öğe ilk parçanın yerinde, öbür parçalar düşer
  const dusen = new Set();
  for (const b of birlesen.values()) for (const g of b.parcalar) dusen.add(g);
  return ogeler.flatMap((o) => {
    if (birlesen.has(o)) {
      const { parcalar, ...oge } = birlesen.get(o); // eslint-disable-line no-unused-vars
      return [oge];
    }
    return dusen.has(o) ? [] : [o];
  });
}

// Harf ölçüleri (Liberation Sans/Arial; 300 dpi taramada ölçüldü): büyük
// harf ve rakam yüksekliği 0,70 em, küçük harf x yüksekliği 0,55 em.
// Tesseract'ın satır yüksekliği (rowHeight) lekeye ve komşu satırın
// kırıntısına çok duyarlı (aynı 12 pt satırlar 39–68 piksel ölçülüyordu);
// harflerin kendi yüksekliği ise birkaç pikselde sabit kalıyor.
const BUYUK_HARF = /^[A-HJ-NP-RT-Z0-9]$/; // noktalı/çengelli harfler, I, O, Q, S dışarıda
const KUCUK_HARF = /^[acemnorsuvwxzı]$/;
const BUYUK_EM = 0.70;
const KUCUK_EM = 0.55;
// Tabanın altına inen harfler ve işaretler (kelime tabanı hesabına girmez)
const INISLI = /[gğjpqyşçŞÇ,;()[\]{}|]/;
const TABANA_OTURAN = /^[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû%#&@?!]$/;

const ortanca = (dizi) => {
  const a = dizi.slice().sort((x, y) => x - y);
  return a.length ? (a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null;
};

/**
 * Kelimenin tabanı, harflerinin alt kenarlarının ortancasından (iniş yapan
 * harfler hariç). Kelime kutusu, harfe yapışan tek bir lekeyle satır boyu
 * kadar uzayabiliyor (kutu 152 piksel, harfler 44 piksel); ortanca bundan
 * etkilenmez. Harf bilgisi yoksa null.
 */
export function kelimeTabani(k) {
  const alt = (k.semboller || []).filter((x) => TABANA_OTURAN.test(x.str) && !INISLI.test(x.str)).map((x) => x.y1);
  return ortanca(alt);
}

/**
 * Kelimelerin yazı boyu (em, piksel) harf yüksekliklerinden: en az iki büyük
 * harf/rakam ya da üç küçük harf gerekir; yoksa null. `taban(k)` kelimenin tabanı.
 */
export function harfBoyu(kelimeler, taban = kelimeTabani) {
  const buyuk = [], kucuk = [];
  for (const k of kelimeler) {
    const t = taban(k);
    if (t === null || t === undefined) continue;
    for (const x of k.semboller || []) {
      if (BUYUK_HARF.test(x.str)) buyuk.push((t - x.y0) / BUYUK_EM);
      else if (KUCUK_HARF.test(x.str)) kucuk.push((t - x.y0) / KUCUK_EM);
    }
  }
  if (buyuk.length >= 2) return ortanca(buyuk);
  if (kucuk.length >= 3) return ortanca(kucuk);
  return null;
}

// Satırları öğelere çevirir. Yazı boyu harf yüksekliklerinden (yoksa
// Tesseract'ın satır yüksekliğinden) gelir; aynı sayfadaki olağan metin tek
// bir boya oturtulur (pdf.js'te aynı puntodaki öğeler aynı boyu taşır ve
// başlık tanıma "olağandan %15 büyük" kuralına dayanır).
function ogeleriKur(satirlar, cizgiler, pt) {
  const yukler = satirlar.map((s) => s.yuk).filter((y) => y > 0).sort((a, b) => a - b);
  const altlar = altSatirlar(satirlar, yukler[yukler.length >> 1] || 0);
  // Sayfanın olağan yazı boyu: harften ölçülen alt satırların ortancası
  const olcumlu = altlar.filter((s) => s.harften).map((s) => s.em);
  const medyan = ortanca(olcumlu) || ortanca(altlar.map((s) => s.em).filter((e) => e > 0)) || 0;
  const ogeler = [];
  for (const satir of altlar) {
    let em = satir.em;
    // Harf ölçüsü olmayan satırın (yalnızca "-", "/" …) boyu güvenilmez: olağan boy
    if (!satir.harften && medyan) em = medyan;
    if (medyan && Math.abs(em - medyan) <= 0.12 * medyan) em = medyan;
    if (!(em > 0)) em = Math.max(...satir.kelimeler.map((k) => k.y1 - k.y0)) / SATIR_EM;
    const boyutPx = em;
    for (const parca of parcala(satir.kelimeler, boyutPx, cizgiler, pt)) {
      const ilk = parca[0], son = parca[parca.length - 1];
      const tabanPx = satir.tabanY(ilk.x0);
      const boyut = pt(boyutPx);
      const taban = pt(tabanPx);
      let pay = 0, n = 0;
      for (const k of parca) { pay += k.guven * k.str.length; n += k.str.length; }
      ogeler.push({
        str: parca.map((k) => k.str).join(' '),
        x: yuvarla(pt(ilk.x0)),
        y: yuvarla(taban - YUKSELME * boyut),
        w: yuvarla(pt(son.x1 - ilk.x0)),
        h: yuvarla(KUTU_YUK * boyut),
        boyut: yuvarla(boyut),
        aci: 0,
        taban: yuvarla(taban),
        guven: Math.round(pay / (n || 1)),
      });
    }
  }
  return ogeler;
}

// Tesseract satırını taban çizgisine göre alt satırlara böler. Çizgiler
// silinince yan yana iki hücrenin satırları bazen tek satırda birleşiyor;
// biri ötekinden yarım satır aşağıdaysa (çok satırlı komşu hücre) kendi
// tabanını almalı ki metinSatirlari onu doğru satıra koysun.
function altSatirlar(satirlar, medyan) {
  const out = [];
  for (const s of satirlar) {
    const yuk = s.yuk > 0 ? s.yuk : medyan || 20;
    const bl = s.taban;
    const gecerli = bl && Number.isFinite(bl.x0) && Number.isFinite(bl.y0) && bl.x1 > bl.x0;
    const cizgiTaban = (x) => (gecerli ? bl.y0 + ((bl.y1 - bl.y0) * (x - bl.x0)) / (bl.x1 - bl.x0) : null);
    const harfEm = harfBoyu(s.kelimeler);
    const em = harfEm || yuk / SATIR_EM;
    // Kelime başına taban. Önce harflerin alt kenarları (kelimeTabani):
    // Tesseract'ın satır tabanıyla 0,25 em içinde uyuşuyorsa satır tabanı
    // alınır (aynı satırdaki kelimeler aynı tabanı alsın), uyuşmuyorsa
    // kelime gerçekten başka bir satırdadır (çizgiler silinince yan yana iki
    // hücrenin satırları Tesseract'ta tek satırda birleşebiliyor). Harf
    // bilgisi yoksa kelime kutusu: üst kenar tabanın 0,45–1,1 em üstünde ya
    // da alt kenar (iniş payıyla) tabana 0,15 satır boyu yakınsa satır tabanı,
    // değilse kutudan kestirilen taban. Yalnız kutuya güvenmek, lekeyle
    // uzayan kutular yüzünden "TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ"
    // başlığını üç ayrı satıra bölüyordu (bölüm hiç bulunamıyordu).
    const kelimeler = s.kelimeler.map((k) => {
      const t = cizgiTaban((k.x0 + k.x1) / 2);
      const harften = kelimeTabani(k);
      if (harften !== null) {
        return { ...k, t: t !== null && Math.abs(harften - t) <= 0.25 * em ? t : harften, satirTabani: t !== null && Math.abs(harften - t) <= 0.25 * em };
      }
      const inisli = INISLI.test(k.str);
      const kutudan = ORTA_ISARET.test(k.str) ? (k.y0 + k.y1) / 2 + 0.3 * em : k.y1 - (inisli ? 0.2 * yuk : 0);
      if (t === null) return { ...k, t: kutudan };
      const ustUyumlu = !ORTA_ISARET.test(k.str) && t - k.y0 >= 0.45 * em && t - k.y0 <= 1.1 * em;
      const altUyumlu = Math.abs(t - kutudan) <= 0.15 * yuk;
      return { ...k, t: ustUyumlu || altUyumlu ? t : kutudan, satirTabani: ustUyumlu || altUyumlu };
    });
    // Tabanları yakın kelimeler aynı alt satırda
    const sirali = kelimeler.slice().sort((a, b) => a.t - b.t);
    const gruplar = [];
    for (const k of sirali) {
      const g = gruplar.find((x) => Math.abs(x.t - k.t) <= 0.33 * em);
      if (g) { g.kelimeler.push(k); g.t = (g.t * (g.kelimeler.length - 1) + k.t) / g.kelimeler.length; } else gruplar.push({ t: k.t, kelimeler: [k] });
    }
    for (const g of gruplar) {
      g.kelimeler.sort((a, b) => a.x0 - b.x0);
      const tek = gruplar.length === 1 && gecerli && g.kelimeler.every((k) => k.satirTabani);
      // Alt satırın kendi harf boyu (iki farklı punto aynı Tesseract satırına düşmüş olabilir)
      const grupEm = gruplar.length > 1 ? harfBoyu(g.kelimeler, (k) => k.t) : harfEm;
      out.push({
        kelimeler: g.kelimeler,
        yuk: s.yuk,
        em: grupEm || em,
        harften: !!grupEm,
        // Tek grup ve geçerli satır tabanı: eğimli taban korunur; yoksa grup ortalaması
        tabanY: tek ? (x) => cizgiTaban(x) : () => g.t,
      });
    }
  }
  return out;
}

// Bir satırdaki kelimeleri pdf.js öğesi gibi parçalara ayırır: aralarında
// bir tablo çizgisi ya da sözcük arasından belirgin geniş boşluk varsa ayrı öğe.
function parcala(kelimeler, boyutPx, cizgiler, pt) {
  const parcalar = [];
  let cur = null;
  for (const k of kelimeler) {
    if (cur) {
      const onceki = cur[cur.length - 1];
      const bosluk = k.x0 - onceki.x1;
      const ortaY = pt((Math.min(onceki.y0, k.y0) + Math.max(onceki.y1, k.y1)) / 2);
      const xa = pt(onceki.x1), xb = pt(k.x0);
      const cizgiVar = cizgiler.dikey.some((d) => d.x >= xa - 0.5 && d.x <= xb + 0.5 && d.y0 <= ortaY && d.y1 >= ortaY);
      if (!cizgiVar && bosluk <= 0.6 * boyutPx) { cur.push(k); continue; }
    }
    cur = [k];
    parcalar.push(cur);
  }
  return parcalar;
}

// Aynı hat üzerindeki bitişik/örtüşen parçaları birleştirir (pdf.js'teki
// hatBirlestir'in raster karşılığı: JPEG gürültüsü uzun bir kenarı bölebilir).
function hatBirlestir(parcalar, eksen, bas, son) {
  const sirali = parcalar.slice().sort((a, b) => a[eksen] - b[eksen]);
  const kumeler = [];
  for (const p of sirali) {
    const k = kumeler[kumeler.length - 1];
    if (k && p[eksen] - k.konum <= 1) k.parcalar.push(p);
    else kumeler.push({ konum: p[eksen], parcalar: [p] });
  }
  const hatlar = [];
  for (const k of kumeler) {
    k.parcalar.sort((a, b) => a[bas] - b[bas]);
    let cur = null;
    for (const p of k.parcalar) {
      if (cur && p[bas] <= cur[son] + 2) {
        cur[son] = Math.max(cur[son], p[son]);
        cur.k = Math.max(cur.k, p.k);
      } else {
        cur = { ...p };
        hatlar.push(cur);
      }
    }
  }
  return hatlar.map((h) => ({
    ...h, [eksen]: yuvarla(h[eksen]), [bas]: yuvarla(h[bas]), [son]: yuvarla(h[son]), k: yuvarla(h.k),
  }));
}

// ---------------------------------------------------------------------------
// Belge sözlüğü: TAKBİS çıktılarının sabit etiketleri, başlıkları ve sayılı değerleri
// ---------------------------------------------------------------------------
// Ayrıştırıcılar etiketleri harf harf eşler ("ADAPARSEL"); tek harflik bir OCR
// hatası koca bir bölümü kaybettirir (Ş/B/İ başlığı okunmazsa şerh tablosu
// hiç bulunmaz). Türkçe modelin bilinen zaafları: eğik çizgi ("Ada/Parsel" →
// "Adal/Parsel"), küçük L ile büyük ı ("KatIrtifaki" → "Katlrtifaki") ve
// küçük çengel/nokta ("Ş/B/İ" → "S/B/İ"). Sözlük yalnızca belgenin kendi
// sabit metinlerini düzeltir; ad, numara ve tutar gibi değerlere dokunmaz
// (rakam içeren öğe, rakamsız bir sözlük girdisine dönüştürülmez).
const SOZLUK = [
  // Web Tapu: başlıklar ve tapu kayıt etiketleri
  'TAPU KAYIT BİLGİSİ', 'Tapu Kaydı (Aktif Malikler için Detaylı - ŞBİ var)',
  'TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 'MÜLKİYET BİLGİLERİ',
  'MÜLKİYETE AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 'MÜLKİYETE AİT REHİN BİLGİLERİ', 'EKLENTİ BİLGİLERİ',
  'Zemin Tipi:', 'Taşınmaz Kimlik No:', 'İl/İlçe:', 'Kurum Adı:', 'Mahalle/Köy Adı:', 'Mevkii:',
  'Cilt/Sayfa No:', 'Kayıt Durum:', 'Ada/Parsel:', 'AT Yüzölçüm(m2):', 'Bağımsız Bölüm Nitelik:',
  'Bağımsız Bölüm Brüt', 'Bağımsız Bölüm Net', 'YüzÖlçümü:', 'Blok/Kat/Giriş/BBNo:', 'Arsa Pay/Payda:',
  'Ana Taşınmaz Nitelik:', 'Kaydı Oluşturan:',
  // Web Tapu: tablo sütun başlıkları (çok satırlı başlıkların satır parçaları dahil)
  'Ş/B/İ', 'Açıklama', 'Malik/Lehtar', 'Tesis Kurum Tarih-', 'Tesis Kurum Tarih-Yevmiye', 'Yevmiye',
  'Terkin', 'Sebebi-', 'Tarih-', 'Terkin Sebebi-', 'Sebebi-Tarih-', 'Tarih-Yevmiye', 'Kısıtlı Malik',
  '(Hisse) Ad', 'Soyad', '(Hisse) Sistem', '(Hisse) Sistem No', 'El Birliği', 'El Birliği No', 'Hisse Pay/',
  'Payda', 'Hisse Pay/Payda', 'Metrekare', 'Toplam', 'Toplam Metrekare', 'Edinme',
  'Alacaklı', 'Müşterek', 'Mi?', 'Müşterek Mi?', 'Borç', 'Faiz', 'Derece', 'Sıra', 'Süre',
  'Tesis Tarih - Yev', 'İpoteğin Konulduğu Hisse Bilgisi', 'Rehine Ait Şerh Beyan Bilgisi',
  'Taşınmaz', 'Borçlu Malik', 'Malik Borç', 'Tescil Tarih - Yev', 'Sebebi', 'Tarih Yev', 'Sistem No', 'Tanım',
  // Banka TAKBİS raporu (Garanti)
  'Raporlayan', 'Tarih / Saat', 'Başvuru No', 'TAŞINMAZA AİT TAPU KAYDI', 'Zemin Tipi', 'Yüzölçümü',
  'Zemin No', 'Blok No', 'İl / İlçe', 'Kat No', 'Kurum Adı', 'Giriş No', 'Mahalle / Köy Adı',
  'Bağımsız Bölüm No', 'Mevkii', 'Arsa Pay / Payda', 'Cilt No', 'Bağımsız Bölüm Nitelik', 'Sayfa No',
  'Ana Taşınmaz Nitelik', 'Ana Taşınmaz Cilt No', 'Parsel', 'Malik / Lehdar', 'Hisse Pay / Payda',
  'Edinme Sebebi', 'İpotek', 'Tesis Tarih', 'Tescil Tarih', 'İhtiyati Haciz :', 'İcrai Haciz :', 'Kamu Haczi :',
  // Sayılı değerler (TAKBİS sistem adları)
  'Tarih', 'Beyan', 'Şerh', 'Serh', 'İrtifak', 'Ipotek', 'BosRehin', 'KatIrtifaki', 'KatMulkiyeti', 'AnaTasinmaz',
  'Kat Mülkiyeti', 'Kat İrtifakı', 'Aktif', 'Pasif', 'F.B.K.', 'Evet', 'Hayır', 'FAİZSİZ',
];

// Görsel olarak karışan harfler aynı sınıfa iner (anahtar büyük harflidir:
// küçük L "L", büyük ı "I", i "İ" olur)
const SINIF = { İ: 'I', L: 'I', 1: 'I', Ş: 'S', Ö: 'O', 0: 'O', Ü: 'U', Ç: 'C', Ğ: 'G' };
const sinifla = (k) => [...k].map((c) => SINIF[c] || c).join('');
// "1" I sınıfındadır (eğik çizgi de çoğu kez "1" okunuyor): rakam sayısına girmez
const rakamSay = (k) => (k.match(/[02-9]/g) || []).length;
// Eğik çizgi Türkçe modelde çoğu kez "I", "l", "1", "İ" okunuyor ya da hiç
// okunmuyor: sözlük deseninde her "/" isteğe bağlı bir I sınıfı harfidir
// ("Ş/B/İ" → /^SI?BI?I$/ ; "ŞIB/İ", "ŞIBİİ", "S/B/İ" hepsi eşleşir).
function sinifDeseni(metin) {
  let d = '';
  for (const ch of metin) {
    const k = anahtar(ch);
    if (k) d += sinifla(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '/') d += 'I?';
  }
  return new RegExp(`^${d}$`);
}
// Aynı anahtarlı yazımlar (Web Tapu "Mevkii:", banka "Mevkii") tek girdide
const SOZLUK_TAM = new Map();
for (const metin of SOZLUK) {
  const k = anahtar(metin);
  if (!SOZLUK_TAM.has(k)) SOZLUK_TAM.set(k, { k, sinif: sinifla(k), rakam: rakamSay(k), desenler: [], yazimlar: [] });
  const g = SOZLUK_TAM.get(k);
  g.yazimlar.push(metin);
  g.desenler.push(sinifDeseni(metin));
}
const SOZLUK_ANAHTAR = [...SOZLUK_TAM.values()];
// Noktalama iskeleti: aynı anahtarın yazımları arasından OCR metnine en
// yakın olanı seçmek için ("Mevkii :" → "Mevkii:", "Mevkii" → "Mevkii")
const iskelet = (s) => String(s).replace(/[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû\s]/g, '');
// Metinde anlam taşıyan işaretler: OCR metninde sözlük yazımındakinden fazla
// geçiyorsa öğe etiket değil, serbest metindir; düzeltilmez
const ANLAMLI_NOKTALAMA = ['(', ')', ':'];
const kacKez = (s, c) => s.split(c).length - 1;

function mesafe(a, b, sinir) {
  if (Math.abs(a.length - b.length) > sinir) return sinir + 1;
  let onceki = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let enAz = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(onceki[j] + 1, cur[j - 1] + 1, onceki[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      enAz = Math.min(enAz, cur[j]);
    }
    if (enAz > sinir) return sinir + 1;
    onceki = cur;
  }
  return onceki[b.length];
}

/**
 * OCR öğesinin metnini sözlükteki sabit metne oturtur (bulamazsa aynen döner).
 *   - görsel sınıf eşitliği (l↔I, S↔Ş, O↔0 …; "/" yerine I sınıfı harf ya
 *     da hiçbir şey): her uzunlukta ve güvende;
 *   - 5 harf ve üstü girdilerde, güveni 90'ın altındaki okumaya her 6 harf
 *     için bir (en az bir) harf hatası payı ("Adal/Parsel:" → "Ada/Parsel:",
 *     "Bevan" → "Beyan").
 * Birden çok girdi aynı uzaklıktaysa ham harflerle (sınıfsız) en yakın
 * olan seçilir ("Katlrtifaki" hem "KatIrtifaki" hem "Kat İrtifakı" sınıfında;
 * ham uzaklık birincisine 1, ikincisine 3); o da eşitse düzeltilmez.
 * Sözlük sözcüğünün çekimli hâli ("Beyanı", "Tarihi", "Kat Mülkiyetine":
 * girdiden sonra küçük harfli, ünlü içeren ek) ve sözlük yazımında olmayan
 * parantez/iki nokta taşıyan öğe ("(Alacaklı :") açıklama metninin
 * parçasıdır; etikete çevrilmez.
 * @param {object} [secenek]
 * @param {boolean} [secenek.ifade]  parçalardan birleştirilen ifade: 10 harf ve
 *   üstü girdilerde en az iki harf hatası payı (eksik ilk harf + ikiz harf:
 *   "ilt//Sayfa N No:" → "Cilt/Sayfa No:")
 */
export function sozlukDuzelt(str, guven = 0, { ifade = false } = {}) {
  // Dikey çizgi/ünlem çoğu kez büyük I'nın yanlış okunuşu ("|potek" → "Ipotek")
  const k = anahtar(str.replace(/[|!]/g, 'I'));
  if (k.length < 2) return str;
  const isk = iskelet(str);
  const yazim = (g) => {
    if (g.yazimlar.includes(str)) return str;
    const y = g.yazimlar.slice().sort((a, b) => mesafe(iskelet(a), isk, 9) - mesafe(iskelet(b), isk, 9))[0];
    // OCR'ın gördüğü anlamlı noktalama düzeltmede kaybolmaz: "(Alacaklı :"
    // açıklama satırının başıdır, "Alacaklı" sütun başlığı değil
    return ANLAMLI_NOKTALAMA.some((c) => kacKez(str, c) > kacKez(y, c)) ? str : y;
  };
  if (SOZLUK_TAM.has(k)) return yazim(SOZLUK_TAM.get(k));
  const s = sinifla(k);
  const rakam = rakamSay(k);
  let enIyi = null, enAz = Infinity, esit = false;
  for (const g of SOZLUK_ANAHTAR) {
    if (g.rakam !== rakam || Math.abs(g.k.length - k.length) > 3) continue;
    let d;
    if (g.sinif === s || g.desenler.some((r) => r.test(s))) d = 0;
    else if (g.k.length >= 5 && guven < 90) {
      const sinir = Math.max(1, Math.floor(g.k.length / 6), ifade && g.k.length >= 10 ? 2 : 0);
      d = mesafe(s, g.sinif, sinir);
      if (d > sinir || cekimliMi(str, s, g)) continue;
    } else continue;
    // Eşitlikte ham harf uzaklığı belirler (binde bir ağırlık: sınıf uzaklığını
    // geçemez). Sınıfça birebir aynı girdiler ("Ipotek"/"İpotek") eşit kalırsa
    // sözlükte önce gelen seçilir: ayrıştırıcılar ikisini aynı okur.
    d += mesafe(k, g.k, 9) / 1000;
    if (d < enAz) { enAz = d; enIyi = g; esit = false; } else if (d === enAz && d >= 1) esit = true;
  }
  if (!enIyi || esit) return str;
  return yazim(enIyi);
}

// OCR metni sözlük girdisiyle başlayıp küçük harfli, ünlü içeren bir ekle
// sürüyorsa çekimli sözcüktür (s: metnin sınıf anahtarı, g: sözlük girdisi)
function cekimliMi(str, s, g) {
  if (s.length <= g.sinif.length || !s.startsWith(g.sinif)) return false;
  // Anahtara giren karakterler, anahtarla birebir sırada
  const harfler = [...str.replace(/[|!]/g, 'I')].filter((c) => anahtar(c) !== '');
  if (harfler.length !== s.length) return false;
  const ek = harfler.slice(g.sinif.length).join('');
  return /^[a-zçğıöşü]+$/.test(ek) && /[aeıioöuü]/.test(ek);
}

/**
 * TAKBİS'in kalıplaşmış belirteçleri (kişi/kurum hücrelerinde): Türkçe model
 * küçük noktaları ve S/5'i karıştırıyor. Yalnızca kalıbın tamamı tutarsa düzeltilir.
 *   "(5N:263)" → "(SN:263)"   "VEN:7813055150", "VKN27813055150" → "VKN:7813055150"
 *   "ÖZTÜRK TA.Ş." / "T “A.Ş." / "T LA.Ş." → "T.A.Ş."
 *   "..“KM ne Çevrilmiştir" → "...KM ne Çevrilmiştir" (nokta dizisindeki tırnak
 *   bir noktanın okunuşudur; aynı açıklamalı iki satır farklı okunursa
 *   ayrıştırıcının tekrar ayıklaması onları eşleyemiyordu)
 */
export function belirtecDuzelt(str) {
  return str
    .replace(/(\.{2,})[“”"'`´](?=[^\s“”"'`´])/g, '$1.')
    .replace(/\(\s*[S5$8]\s*N\s*[:;.]\s*(\d+)\s*\)/g, '(SN:$1)')
    // VKN on hanedir: önündeki fazladan karakter iki noktanın yanlış okunuşudur;
    // K bazen "E", "EK", "X" okunuyor ("VEKN:", "VEN:")
    .replace(/\bV\s?(?:[KEX]|EK|KE)\s?N\s?[:;2]?\s?(?=\d{10}\b)/g, 'VKN:')
    .replace(/\bV(?:E|EK|KE|X)N:/g, 'VKN:')
    .replace(/\bT ?[“”"'.,:] ?L?A\.Ş\.|\bT ?L?A\.Ş\./g, 'T.A.Ş.')
    // Kat değerindeki "+" ("ZEMİN+1.BODRUM") "*" ya da "4*" okunuyor; TAKBİS değerlerinde "*" yok
    .replace(/([A-ZÇĞİÖŞÜ])4?\*(?=\d)/g, '$1+')
    // Rakam ya da eğik çizgiler arasındaki kesme lekedir ("C/1'1//47"; "1990'lı" etkilenmez)
    .replace(/(?<=[\d/])['’‘`´](?=[\d/])/g, '')
    // Sayının sonuna yapışmış iki nokta lekedir ("0.00:"); saat "14:07" etkilenmez
    .replace(/^(\d+(?:[.,]\d+)?)[:;]$/, '$1');
}
