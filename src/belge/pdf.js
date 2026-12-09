/**
 * PDF okuma katmanı (pdf.js 6, worker'sız Node kullanımı).
 *
 * Eski motor (pdf-parse içindeki pdf.js 1.10) yalnızca düz metin veriyordu;
 * tablo hücreleri birbirine yapışıyor, sütun sınırı kayboluyordu. Burada her
 * sayfa için konumlu öğeler ve tablo çizgileri çıkarılır, tabloyu biçime özel
 * katmanlar (webtapu.js, banka.js) x/y konumlarıyla kurar.
 *
 * Koordinatlar pt cinsindendir ve SOL ÜST köşe orijinlidir (y aşağı doğru
 * büyür); sayfa döndürmesi (/Rotate) görünüme göre hesaba katılır.
 *
 * Sayfa çıktısı:
 *   ogeler   : [{ str, x, y, w, h, boyut, aci, taban }]   gövde metni
 *   ustBilgi : sayfa başlığı bandındaki öğeler (Web Tapu'da logo çizgisinin üstü)
 *   gurultu  : ayıklanan öğeler ({ ...oge, neden }) — tanı ve test için
 *   cizgiler : { yatay: [{ x0, x1, y, k, renk }], dikey: [{ x, y0, y1, k, renk }] }
 *   dolgular : [{ x, y, w, h, renk }]  hücre zeminleri (başlık satırı gri gibi)
 */
import { getDocument, OPS, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Bir dolgu dikdörtgeni bu kalınlıktan inceyse tablo çizgisi sayılır
// (bazı üreticiler kenarlığı "stroke" yerine ince bir "fill" ile çizer).
const INCE_DOLGU = 3;
// Çizgi kabul edilmeyecek kadar kısa parçalar (yazı tipi süsü, işaret)
const EN_KISA_CIZGI = 2;
// Aynı doğrultudaki parçaları birleştirme toleransları
const AYNI_HAT = 0.8;
const BIRLESME_BOSLUGU = 1.5;
// Eğik metin eşiği (derece): çapraz "BİLGİ AMAÇLIDIR" filigranı ~35°
const EGIK_ACI = 1;

const CIZEN = new Set([
  OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke,
  OPS.closeFillStroke, OPS.closeEOFillStroke,
]);
const DOLDURAN = new Set([
  OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke,
  OPS.closeFillStroke, OPS.closeEOFillStroke,
]);

// pdf.js 6 yol verisindeki komut kodları (DrawOPS)
const YOL = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 };

const yuvarla = (n) => Math.round(n * 100) / 100;

// 2B afin dönüşüm çarpımı: önce m2, sonra m1 uygulanır (PDF "cm" anlamı).
// pdf.js'in Util yardımcıları sürümler arasında imza değiştirdiği için
// (applyTransform 6.x'te yerinde yazıyor) kendi küçük sürümümüzü kullanıyoruz.
function carp(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}
const uygula = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/**
 * PDF'i okur ve sayfa sayfa konumlu öğeleri döndürür.
 * @param {Buffer|Uint8Array} buffer
 * @returns {Promise<{ sayfaSayisi: number, sayfalar: object[] }>}
 */
export async function pdfOku(buffer) {
  // pdf.js'e Buffer DEĞİL, sıfırdan hizalı taze bir Uint8Array veriyoruz.
  //
  // Neden: multer'ın memoryStorage'ı parçaları Buffer.concat ile birleştirir
  // ve küçük dosyalarda (~4 KB altı) sonuç Node'un paylaşımlı buffer
  // havuzundan gelir; yani byteOffset > 0 olur. pdf.js bu kaydırmayı doğru
  // ele almadığında PDF'i yanlış konumdan okuyup "bad XRef entry" gibi
  // anlamsız hatalar veriyordu. Ayrıca pdf.js verinin sahipliğini alır
  // (ArrayBuffer'ı devreder); kopya, çağıranın tamponunu korur.
  const data = new Uint8Array(buffer);
  const yukleme = getDocument({
    data,
    // Yazı tipi yolu için eval kullanılmasın (güvenlik: kötü niyetli PDF'te
    // kod çalıştırma açığı CVE-2024-4367 bu yoldan geliyordu).
    isEvalSupported: false,
    // Görüntülere (logo, karekod, taranmış sayfa) ihtiyacımız yok: işlem
    // listesi kurulurken çözülmezler. Taranmış sayfalı bir belgede okuma ~4
    // kat hızlanıyor; metin ve çizgi işlemleri etkilenmez.
    maxImageSize: 1,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const belge = await yukleme.promise;
    const sayfalar = [];
    for (let no = 1; no <= belge.numPages; no++) {
      const sayfa = await belge.getPage(no);
      sayfalar.push(await sayfaOku(sayfa, no));
      sayfa.cleanup();
    }
    return { sayfaSayisi: belge.numPages, sayfalar };
  } finally {
    await yukleme.destroy();
  }
}

async function sayfaOku(sayfa, no) {
  const gorunum = sayfa.getViewport({ scale: 1 });
  const [icerik, islemler] = await Promise.all([
    sayfa.getTextContent(),
    sayfa.getOperatorList(),
  ]);
  const { cizgiler, dolgular } = yollar(islemler, gorunum.transform);
  const ham = cizgidenBol(metinOgeleri(icerik, gorunum.transform), cizgiler.dikey);
  const sonuc = {
    no,
    genislik: yuvarla(gorunum.width),
    yukseklik: yuvarla(gorunum.height),
    cizgiler,
    dolgular,
  };
  Object.assign(sonuc, gurultuAyikla(ham, sonuc));
  return sonuc;
}

// ---------------------------------------------------------------------------
// Metin öğeleri
// ---------------------------------------------------------------------------
function metinOgeleri(icerik, gorunumDonusumu) {
  const out = [];
  for (const it of icerik.items) {
    if (typeof it.str !== 'string') continue; // işaretli içerik başlangıç/bitişi
    const str = it.str.replace(/\s+/g, ' ');
    const kirpik = str.trim();
    if (!kirpik) continue; // pdf.js'in boşluk öğeleri (hücre arası boşluk)

    const m = carp(gorunumDonusumu, it.transform);
    const boyut = Math.hypot(m[2], m[3]) || Math.abs(it.height) || 1;
    // Görsel açı (saat yönünün tersi pozitif); y aşağı baktığı için -m[1]
    const aci = (Math.atan2(-m[1], m[0]) * 180) / Math.PI;
    const stil = icerik.styles[it.fontName] || {};
    let ust = Number(stil.ascent);
    let alt = Number(stil.descent);
    if (!(ust > 0.3 && ust < 1.5)) ust = 0.8;
    if (!(alt < 0 && alt > -0.6)) alt = -0.2;

    // Baştaki/sondaki boşlukları genişlikten orantılı düş
    let x = m[4];
    let w = Math.abs(it.width);
    const bas = str.length - str.trimStart().length;
    const son = str.length - str.trimEnd().length;
    if (bas || son) {
      x += (w * bas) / str.length;
      w = (w * (str.length - bas - son)) / str.length;
    }
    const taban = m[5];
    out.push({
      str: kirpik,
      x: yuvarla(x),
      y: yuvarla(taban - ust * boyut),
      w: yuvarla(w),
      h: yuvarla((ust - alt) * boyut),
      boyut: yuvarla(boyut),
      aci: yuvarla(aci) || 0, // -0 → 0
      taban: yuvarla(taban),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Hücre sınırını aşan öğeler
// ---------------------------------------------------------------------------
// pdf.js yakın duran iki hücrenin metnini tek öğede birleştirebilir (banka
// raporunda Tarih ve Yevmiye sütunları "2024-05-06 1111" diye tek öğe gelir).
// Öğeyi kesen bir tablo çizgisi varsa öğe, çizginin hizasındaki boşluktan
// bölünür. Harf konumları pdf.js'ten gelmediği için Helvetica/Arial benzeri
// göreli genişliklerle tahmin edilir; bölme yalnızca çizgiye yakın bir boşluk
// varsa yapılır (kelimenin ortasından asla bölünmez).
const DAR = new Set([...' .,:;!|\'`ijlıİI'.split('')]);
const ORTA_DAR = new Set([...'()-/[]{}*"frtJ'.split('')]);
const GENIS = new Set([...'mwMWŞĞÖÇÜ%@'.split('')]);
function harfGenisligi(ch) {
  if (DAR.has(ch)) return 0.27;
  if (ORTA_DAR.has(ch)) return 0.33;
  if (GENIS.has(ch)) return 0.83;
  if (/[0-9]/.test(ch)) return 0.556;
  if (/[A-ZÂÎÛ]/.test(ch)) return 0.68;
  return 0.53;
}

export function cizgidenBol(ogeler, dikey) {
  if (!dikey.length) return ogeler;
  const out = [];
  for (const o of ogeler) {
    const yo = o.y + o.h / 2;
    const kesen = dikey
      .filter((d) => yo >= d.y0 - 1 && yo <= d.y1 + 1 && d.x > o.x + 1.5 && d.x < o.x + o.w - 1.5)
      .map((d) => d.x)
      .sort((a, b) => a - b);
    if (!kesen.length || Math.abs(o.aci) > EGIK_ACI) { out.push(o); continue; }
    // Her harfin tahmini başlangıç konumu
    const g = [...o.str].map(harfGenisligi);
    const toplam = g.reduce((a, b) => a + b, 0) || 1;
    const olcek = o.w / toplam;
    const konum = [];
    let x = o.x;
    for (const w of g) { konum.push(x); x += w * olcek; }
    const harfler = [...o.str];
    const kesimler = [];
    for (const cx of kesen) {
      let enIyi = -1, enAz = Infinity;
      harfler.forEach((ch, i) => {
        if (ch !== ' ') return;
        const orta = konum[i] + (g[i] * olcek) / 2;
        const uzak = Math.abs(orta - cx);
        if (uzak < enAz) { enAz = uzak; enIyi = i; }
      });
      // Boşluk çizgiye yakın değilse bölme (taşan uzun kelime olabilir)
      if (enIyi >= 0 && enAz <= Math.max(4, o.boyut * 0.6) && !kesimler.includes(enIyi)) kesimler.push(enIyi);
    }
    if (!kesimler.length) { out.push(o); continue; }
    kesimler.sort((a, b) => a - b);
    let bas = 0;
    for (const k of [...kesimler, harfler.length]) {
      const parca = harfler.slice(bas, k).join('');
      const sol = parca.length - parca.trimStart().length;
      const metin = parca.trim();
      if (metin) {
        const px0 = konum[bas + sol];
        const sonHarf = bas + sol + [...metin].length - 1;
        const px1 = konum[sonHarf] + g[sonHarf] * olcek;
        out.push({ ...o, str: metin, x: yuvarla(px0), w: yuvarla(px1 - px0) });
      }
      bas = k + 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Çizgiler ve dolgular (getOperatorList → constructPath)
// ---------------------------------------------------------------------------
// pdf.js 6'da yol işlemleri tek bir constructPath'te toplanır:
//   args = [boyamaIslemi, [Float32Array yol verisi | null], minMax | null]
// Yol koordinatları o anki CTM'ye göredir; CTM'yi save/restore/transform ve
// form XObject sınırlarıyla izleyip görünüm (sol üst orijin) uzayına çeviriyoruz.
function yollar(islemler, gorunumDonusumu) {
  const yatay = [];
  const dikey = [];
  const dolgular = [];
  let durum = { ctm: [1, 0, 0, 1, 0, 0], dolgu: '#000000', cizgi: '#000000', kalinlik: 1 };
  const yigin = [];
  const { fnArray, argsArray } = islemler;

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i];
    switch (fn) {
      case OPS.save:
        yigin.push(durum);
        durum = { ...durum };
        break;
      case OPS.restore:
        if (yigin.length) durum = yigin.pop();
        break;
      case OPS.transform:
        durum.ctm = carp(durum.ctm, args);
        break;
      case OPS.paintFormXObjectBegin:
        yigin.push(durum);
        durum = { ...durum };
        if (Array.isArray(args?.[0]) || ArrayBuffer.isView(args?.[0])) {
          durum.ctm = carp(durum.ctm, Array.from(args[0]));
        }
        break;
      case OPS.paintFormXObjectEnd:
        if (yigin.length) durum = yigin.pop();
        break;
      case OPS.setLineWidth:
        durum.kalinlik = Number(args?.[0]) || 0;
        break;
      case OPS.setFillRGBColor:
        durum.dolgu = renkKodu(args);
        break;
      case OPS.setStrokeRGBColor:
        durum.cizgi = renkKodu(args);
        break;
      case OPS.setFillColorN:
      case OPS.setFillColor:
        durum.dolgu = null; // desen/özel renk uzayı: rengi bilinmiyor
        break;
      case OPS.setStrokeColorN:
      case OPS.setStrokeColor:
        durum.cizgi = null;
        break;
      case OPS.constructPath: {
        const [boya, yolVerisi] = args || [];
        const veri = yolVerisi?.[0];
        if (!veri || !(CIZEN.has(boya) || DOLDURAN.has(boya))) break;
        const donusum = carp(gorunumDonusumu, durum.ctm);
        const altYollar = yolAyir(veri, donusum);
        if (CIZEN.has(boya)) {
          // Çizgi kalınlığı CTM ölçeğiyle görünüm uzayına taşınır
          const olcek = Math.hypot(donusum[0], donusum[1]) || 1;
          const k = yuvarla(Math.max(durum.kalinlik, 0.1) * olcek);
          for (const yol of altYollar) parcalaraAyir(yol, k, durum.cizgi, yatay, dikey);
        }
        if (DOLDURAN.has(boya)) {
          for (const yol of altYollar) {
            const d = dikdortgen(yol);
            if (!d) continue;
            if (d.h < INCE_DOLGU && d.w >= EN_KISA_CIZGI) {
              yatay.push({ x0: d.x, x1: d.x + d.w, y: d.y + d.h / 2, k: d.h, renk: durum.dolgu });
            } else if (d.w < INCE_DOLGU && d.h >= EN_KISA_CIZGI) {
              dikey.push({ x: d.x + d.w / 2, y0: d.y, y1: d.y + d.h, k: d.w, renk: durum.dolgu });
            } else if (d.w >= INCE_DOLGU && d.h >= INCE_DOLGU) {
              dolgular.push({ x: yuvarla(d.x), y: yuvarla(d.y), w: yuvarla(d.w), h: yuvarla(d.h), renk: durum.dolgu });
            }
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return { cizgiler: { yatay: hatBirlestir(yatay, 'y', 'x0', 'x1'), dikey: hatBirlestir(dikey, 'x', 'y0', 'y1') }, dolgular };
}

function renkKodu(args) {
  const a = args?.[0];
  if (typeof a === 'string') return a.toLowerCase();
  if (Array.isArray(args) && args.length >= 3 && args.every((n) => typeof n === 'number')) {
    return '#' + args.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  }
  return null;
}

// Yol verisini alt yollara (nokta dizileri) ayırır; eğriler yalnızca uç
// noktalarıyla temsil edilir (tablo çizgisi olamazlar, aşağıda elenirler).
function yolAyir(veri, donusum) {
  const altYollar = [];
  let cur = null;
  const nokta = (x, y) => uygula(donusum, x, y);
  for (let i = 0; i < veri.length;) {
    const op = veri[i++];
    if (op === YOL.moveTo) {
      cur = { noktalar: [nokta(veri[i], veri[i + 1])], kapali: false, egri: false };
      altYollar.push(cur);
      i += 2;
    } else if (op === YOL.lineTo) {
      if (!cur) { cur = { noktalar: [], kapali: false, egri: false }; altYollar.push(cur); }
      cur.noktalar.push(nokta(veri[i], veri[i + 1]));
      i += 2;
    } else if (op === YOL.curveTo) {
      if (cur) { cur.egri = true; cur.noktalar.push(nokta(veri[i + 4], veri[i + 5])); }
      i += 6;
    } else if (op === YOL.quadraticCurveTo) {
      if (cur) { cur.egri = true; cur.noktalar.push(nokta(veri[i + 2], veri[i + 3])); }
      i += 4;
    } else if (op === YOL.closePath) {
      // Kapatınca geçerli nokta alt yolun başına döner; ardından moveTo'suz
      // gelen lineTo oradan yeni bir alt yol başlatır.
      if (cur) {
        cur.kapali = true;
        cur = { noktalar: [cur.noktalar[0]], kapali: false, egri: false };
        altYollar.push(cur);
      }
    } else {
      break; // bilinmeyen kod: yolun kalanı okunamaz
    }
  }
  return altYollar.filter((y) => y.noktalar.length > 1 || y.kapali);
}

// Çizilen (stroke) bir alt yolu yatay/dikey parçalara böler
function parcalaraAyir(yol, k, renk, yatay, dikey) {
  if (yol.egri) return;
  const p = yol.noktalar.slice();
  if (yol.kapali && p.length > 2) p.push(p[0]);
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1];
    const [x1, y1] = p[i];
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    if (dy <= 0.5 && dx >= EN_KISA_CIZGI) {
      yatay.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y: (y0 + y1) / 2, k, renk });
    } else if (dx <= 0.5 && dy >= EN_KISA_CIZGI) {
      dikey.push({ x: (x0 + x1) / 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1), k, renk });
    }
  }
}

// Eksenlere paralel dört köşeli kapalı yol ise dikdörtgeni döndürür
function dikdortgen(yol) {
  if (yol.egri) return null;
  let p = yol.noktalar;
  if (p.length === 5 && Math.abs(p[0][0] - p[4][0]) < 0.01 && Math.abs(p[0][1] - p[4][1]) < 0.01) p = p.slice(0, 4);
  if (p.length === 2) {
    // pdf.js sıfır genişlikli/yükseklikli "re" işlemini iki noktayla yazar
    const [[x0, y0], [x1, y1]] = p;
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
  }
  if (p.length !== 4) return null;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const xa = Math.min(...xs), xb = Math.max(...xs), ya = Math.min(...ys), yb = Math.max(...ys);
  // Her köşe dikdörtgenin bir köşesine oturmalı (döndürülmüş şekil değil)
  const kose = p.every(([x, y]) => (Math.abs(x - xa) < 0.5 || Math.abs(x - xb) < 0.5)
    && (Math.abs(y - ya) < 0.5 || Math.abs(y - yb) < 0.5));
  if (!kose) return null;
  return { x: xa, y: ya, w: xb - xa, h: yb - ya };
}

// Aynı hat üzerindeki bitişik/örtüşen parçaları tek çizgide birleştirir.
// Web Tapu her hücre kenarını ayrı parça çizer; birleşmiş hat, satır ve
// sütun sınırını tek nesne olarak verir. Önce hat konumuna göre kümelenir,
// sonra küme içinde başlangıca göre süpürülür (n log n: binlerce parçalı
// vektör çizimlerde de hızlı).
function hatBirlestir(parcalar, eksen, bas, son) {
  const sirali = parcalar.slice().sort((a, b) => a[eksen] - b[eksen]);
  const kumeler = [];
  for (const p of sirali) {
    const k = kumeler[kumeler.length - 1];
    if (k && p[eksen] - k.konum <= AYNI_HAT) k.parcalar.push(p);
    else kumeler.push({ konum: p[eksen], parcalar: [p] });
  }
  const hatlar = [];
  for (const k of kumeler) {
    k.parcalar.sort((a, b) => a[bas] - b[bas]);
    let cur = null;
    for (const p of k.parcalar) {
      if (cur && p[bas] <= cur[son] + BIRLESME_BOSLUGU) {
        cur[son] = Math.max(cur[son], p[son]);
        cur.k = Math.max(cur.k, p.k);
        cur.renk = cur.renk || p.renk;
      } else {
        cur = { ...p };
        hatlar.push(cur);
      }
    }
  }
  return hatlar.map((h) => ({ ...h, [eksen]: yuvarla(h[eksen]), [bas]: yuvarla(h[bas]), [son]: yuvarla(h[son]), k: yuvarla(h.k) }));
}

// ---------------------------------------------------------------------------
// Gürültü: filigran, sayfa başlığı/altlığı
// ---------------------------------------------------------------------------
// Metin kalıbıyla değil konumla ayıklanır:
//   - eğik yazılmış her öğe filigrandır (çapraz "BİLGİ AMAÇLIDIR");
//   - sayfanın alt bandında olup hiçbir tablo ızgarasının içinde kalmayan öğe
//     sayfa altlığıdır ("1 / 4" sayfa numarası);
//   - sayfanın üst bölümünde sayfa genişliğine yayılan bir ayraç çizgisi varsa
//     (Web Tapu'da logonun altındaki gri çizgi) üstündeki öğeler sayfa
//     başlığıdır: belge tarihi gibi üst bilgi buradan okunur, tabloya karışmaz.
//     Ayraç bir tablo kenarı olamaz (dikey çizgiye değmez) ve üstünde başlık
//     puntosunda metin bulunamaz: sayfanın en üstüne düşen bir bölüm başlığı
//     ve onun alt çizgisi sayfa başlığı sanılmasın.
const ALT_BANT = 0.075;
const UST_BANT = 0.22;

export function gurultuAyikla(ham, sayfa) {
  const { genislik: W, yukseklik: H, cizgiler } = sayfa;
  const boylar = ham.filter((o) => Math.abs(o.aci) <= EGIK_ACI).map((o) => o.boyut).sort((a, b) => a - b);
  const olagan = boylar[boylar.length >> 1] || 0;
  const ayrac = cizgiler.yatay
    .filter((c) => c.y < H * UST_BANT && c.x1 - c.x0 >= W * 0.7)
    .filter((c) => !cizgiler.dikey.some((d) => d.x >= c.x0 - 2 && d.x <= c.x1 + 2 && d.y0 <= c.y + 2 && d.y1 >= c.y - 2))
    .filter((c) => !ham.some((o) => Math.abs(o.aci) <= EGIK_ACI && o.y + o.h / 2 < c.y && o.boyut > olagan * 1.15))
    .sort((a, b) => a.y - b.y)[0];
  const izgaraIci = izgaraKapsami(cizgiler);
  const ogeler = [];
  const ustBilgi = [];
  const gurultu = [];
  for (const o of ham) {
    const orta = o.y + o.h / 2;
    if (Math.abs(o.aci) > EGIK_ACI) {
      gurultu.push({ ...o, neden: 'filigran' });
    } else if (orta > H * (1 - ALT_BANT) && !izgaraIci(o)) {
      gurultu.push({ ...o, neden: 'altlik' });
    } else if (ayrac && orta < ayrac.y) {
      ustBilgi.push(o);
    } else {
      ogeler.push(o);
    }
  }
  return { ogeler, ustBilgi, gurultu };
}

// Bir öğenin, dikey çizgilerle sınırlanmış bir tablo bandının içinde olup
// olmadığını söyleyen yardımcı (alt bantta tablo satırı varsa korunur).
function izgaraKapsami(cizgiler) {
  const dikey = cizgiler.dikey;
  return (o) => {
    const yo = o.y + o.h / 2;
    const xo = o.x + o.w / 2;
    let sol = false, sag = false;
    for (const d of dikey) {
      if (yo < d.y0 - 1 || yo > d.y1 + 1) continue;
      if (d.x <= xo) sol = true; else sag = true;
      if (sol && sag) return true;
    }
    return false;
  };
}
