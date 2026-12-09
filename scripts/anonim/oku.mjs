/**
 * Anonimleştirici için PDF okuyucu (pdfjs-dist 6, legacy derleme).
 *
 * Bir sayfayı "çizim listesi" olarak çıkarır: içerik akışındaki SIRAYLA
 *   - metin koşuları (her Tj/TJ işlemi: dize, dönüşüm matrisi, yazı boyutu,
 *     genişlik, kalın mı, renk/saydamlık, ait olduğu BT..ET bloğu),
 *   - yollar (çizgi, dikdörtgen, dolgu; CTM uygulanmış sayfa koordinatında),
 *   - görseller (logo/karekod; yalnızca kapladığı kutu).
 *
 * Neden getTextContent değil de işlem listesi (getOperatorList)?
 * getTextContent yakın koşuları BİRLEŞTİRİP araya boşluk koyuyor
 * (banka raporunda "2026-03-02" ile "4860" tek öğe "2026-03-02 4860" olur).
 * Eski okuma hattı (pdf-parse içindeki pdf.js 1.10) ise bunları ayrı görüp
 * bitişik okuyor ("2026-03-024860") ve ayrıştırıcının kalıpları buna göre
 * yazılmış. Kopyayı koşu düzeyinde, özgün BT blok yapısıyla yeniden çizersek
 * hem eski hat hem yeni (koordinatlı) motor kopyayı özgünüyle aynı görür.
 * getTextContent yine de okunur: doğrulamada "yeni motor görünümü" bunun
 * üzerinden karşılaştırılır.
 */
import path from 'path';
import { createRequire } from 'module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const { OPS } = pdfjs;
const require = createRequire(import.meta.url);
const PDFJS_KOK = path.dirname(require.resolve('pdfjs-dist/package.json'));

// pdf.js'in Util.transform'u ile AYNI çarpım: önce m2, sonra m1 uygulanır.
// Aynı aritmetik sırası, kayan nokta artıklarının da özgünle aynı çıkmasını sağlar.
export function carp(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}
export const uygula = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const BIRIM = [1, 0, 0, 1, 0, 0];

// Bu eşikten (binde bir em) büyük TJ ofseti "kerning" değil sütun atlamasıdır:
// bazı üreticiler "Zemin Tipi:" ile değerini tek TJ'de ~80 pt ofsetle yazar.
// Sınıflandırıcı koşuyu burada parçalara, yazıcı bölümlere ayırır.
export const BUYUK_OFSET = 150;

// "#rrggbb" -> [r, g, b] (0..1)
function hexRenk(h) {
  if (typeof h !== 'string' || !/^#[0-9a-f]{6}$/i.test(h)) return [0, 0, 0];
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export async function belgeAc(veri) {
  const gorev = pdfjs.getDocument({
    data: new Uint8Array(veri),
    isEvalSupported: false,
    verbosity: 0,
    fontExtraProperties: true,
    useSystemFonts: false,
    disableFontFace: true,
    cMapUrl: path.join(PDFJS_KOK, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(PDFJS_KOK, 'standard_fonts') + path.sep,
  });
  const belge = await gorev.promise;
  // Kapatma yükleme görevinden yapılır (çalışan iş parçacığı da kapanır)
  belge.kapat = () => gorev.destroy();
  return belge;
}

function yaziTipiBilgisi(sayfa, ad) {
  try {
    if (!sayfa.commonObjs.has(ad)) return { ad: '', kalin: false, olcek: 0.001 };
    const f = sayfa.commonObjs.get(ad);
    const isim = String(f?.name || f?.loadedName || '');
    return {
      ad: isim,
      kalin: !!f?.bold || /bold|black|heavy|medium|semibold|demi/i.test(isim),
      olcek: Array.isArray(f?.fontMatrix) ? f.fontMatrix[0] : 0.001,
      dikey: !!f?.vertical,
    };
  } catch {
    return { ad: '', kalin: false, olcek: 0.001 };
  }
}

/**
 * Bir sayfanın çizim listesini çıkarır.
 * @returns {{ no, kutu:[x0,y0,x1,y1], genislik, yukseklik, donme, cizim:[], ogeler:[] }}
 */
export async function sayfaOku(belge, no) {
  const sayfa = await belge.getPage(no);
  const ol = await sayfa.getOperatorList();
  const [x0, y0, x1, y1] = sayfa.view;
  const cizim = [];

  // Grafik durumu; q/Q ile yığına alınır. Metin durumu da (Tc, Tz, Tf ...)
  // PDF'te grafik durumunun parçasıdır, o yüzden birlikte saklanır.
  let d = {
    ctm: BIRIM.slice(), dolgu: [0, 0, 0], cizgi: [0, 0, 0], ca: 1, CA: 1,
    kalinlik: 1, kesik: [[], 0], uc: 0, birlesim: 0,
    yazi: null, boyut: 0, tc: 0, tw: 0, th: 1, tl: 0, ts: 0, tr: 0,
  };
  const yigin = [];
  let tm = BIRIM.slice(), tlm = BIRIM.slice();
  let btNo = 0;
  const yaziTipleri = new Map();

  const yazi = (ad) => {
    if (!yaziTipleri.has(ad)) yaziTipleri.set(ad, yaziTipiBilgisi(sayfa, ad));
    return yaziTipleri.get(ad);
  };
  const metinMatrisi = () => carp(d.ctm, carp(tm, [d.boyut * d.th, 0, 0, d.boyut, 0, d.ts]));
  const tasi = (tx, ty) => {
    tlm = [tlm[0], tlm[1], tlm[2], tlm[3], tlm[0] * tx + tlm[2] * ty + tlm[4], tlm[1] * tx + tlm[3] * ty + tlm[5]];
    tm = tlm.slice();
  };
  const metinIlerlet = (tx) => {
    tm = [tm[0], tm[1], tm[2], tm[3], tm[0] * tx + tm[4], tm[1] * tx + tm[5]];
  };
  const gorsel = (m) => {
    const k = [uygula(m, 0, 0), uygula(m, 1, 0), uygula(m, 0, 1), uygula(m, 1, 1)];
    const xs = k.map((p) => p[0]), ys = k.map((p) => p[1]);
    cizim.push({ tur: 'gorsel', kutu: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  };

  for (let i = 0; i < ol.fnArray.length; i++) {
    const f = ol.fnArray[i];
    const a = ol.argsArray[i];
    switch (f) {
      case OPS.save: yigin.push({ ...d, ctm: d.ctm.slice() }); break;
      case OPS.restore: if (yigin.length) d = yigin.pop(); break;
      case OPS.transform: d.ctm = carp(d.ctm, a); break;
      case OPS.paintFormXObjectBegin:
        yigin.push({ ...d, ctm: d.ctm.slice() });
        if (Array.isArray(a?.[0]) || a?.[0] instanceof Float32Array) d.ctm = carp(d.ctm, Array.from(a[0]));
        break;
      case OPS.paintFormXObjectEnd: if (yigin.length) d = yigin.pop(); break;
      case OPS.setFillRGBColor: d.dolgu = hexRenk(a[0]); break;
      case OPS.setStrokeRGBColor: d.cizgi = hexRenk(a[0]); break;
      case OPS.setLineWidth: d.kalinlik = a[0]; break;
      case OPS.setDash: d.kesik = [Array.isArray(a[0]) ? a[0].slice() : [], a[1] || 0]; break;
      case OPS.setLineCap: d.uc = a[0]; break;
      case OPS.setLineJoin: d.birlesim = a[0]; break;
      case OPS.setGState:
        for (const [k, v] of a[0] || []) {
          if (k === 'ca') d.ca = v;
          else if (k === 'CA') d.CA = v;
          else if (k === 'LW') d.kalinlik = v;
          else if (k === 'Font' && Array.isArray(v)) { d.yazi = v[0]?.loadedName || d.yazi; d.boyut = v[1]; }
        }
        break;
      case OPS.beginText: tm = BIRIM.slice(); tlm = BIRIM.slice(); btNo++; break;
      case OPS.endText: break;
      case OPS.setFont: d.yazi = a[0]; d.boyut = a[1]; break;
      case OPS.setCharSpacing: d.tc = a[0]; break;
      case OPS.setWordSpacing: d.tw = a[0]; break;
      case OPS.setHScale: d.th = a[0] / 100; break;
      case OPS.setLeading: d.tl = a[0]; break;
      case OPS.setTextRise: d.ts = a[0]; break;
      case OPS.setTextRenderingMode: d.tr = a[0]; break;
      case OPS.moveText: tasi(a[0], a[1]); break;
      case OPS.setLeadingMoveText: d.tl = -a[1]; tasi(a[0], a[1]); break;
      case OPS.nextLine: tasi(0, -d.tl); break;
      case OPS.setTextMatrix: {
        const m = Array.from(a[0]);
        tm = m.slice(); tlm = m.slice();
        break;
      }
      case OPS.showText:
      case OPS.showSpacedText: {
        const yt = yazi(d.yazi);
        const baslangic = metinMatrisi();
        const [bx, by] = [baslangic[4], baslangic[5]];
        const yon = Math.hypot(baslangic[0], baslangic[1]) || 1;
        // Taban çizgisi boyunca başlangıca uzaklık (döndürülmüş metinde de doğru)
        const uzaklik = () => {
          const m = metinMatrisi();
          return ((m[4] - bx) * baslangic[0] + (m[5] - by) * baslangic[1]) / yon;
        };
        const ilerlemeler = []; // her karakterin başlangıca uzaklığı (pt)
        const ofsetler = []; // karakterden HEMEN ÖNCEKİ TJ ofseti (binde bir em)
        let metin = '';
        let glifSayisi = 0;
        let bekleyenOfset = 0;
        for (const g of a[0]) {
          if (typeof g === 'number') {
            bekleyenOfset += g;
            // TJ ofseti: binde bir em kadar geri (sola) kaydırır
            metinIlerlet((-g / 1000) * d.boyut * d.th);
            continue;
          }
          if (!g) continue;
          const u = g.unicode ?? '';
          const konum = uzaklik();
          for (let c = 0; c < u.length; c++) {
            ilerlemeler.push(konum);
            ofsetler.push(c === 0 ? bekleyenOfset : 0);
          }
          bekleyenOfset = 0;
          metin += u;
          glifSayisi++;
          let ilerle = g.width * yt.olcek * d.boyut + d.tc;
          if (g.isSpace) ilerle += d.tw;
          metinIlerlet(ilerle * d.th);
        }
        const genislik = uzaklik();
        ilerlemeler.push(genislik);
        ofsetler.push(bekleyenOfset); // son glifin ardından kalan ofset
        cizim.push({
          tur: 'metin', bt: btNo, matris: baslangic, metin, glifSayisi, ilerlemeler, ofsetler, tf: d.boyut,
          genislik, kalin: yt.kalin, yaziTipi: yt.ad, kip: d.tr,
          renk: d.dolgu.slice(), ca: d.ca, CA: d.CA,
        });
        break;
      }
      case OPS.constructPath: {
        const [islem, [veri]] = a;
        if (!veri || !veri.length) break;
        const komutlar = [];
        for (let j = 0; j < veri.length;) {
          const op = veri[j++];
          if (op === 0 || op === 1) {
            komutlar.push([op === 0 ? 'M' : 'L', ...uygula(d.ctm, veri[j], veri[j + 1])]);
            j += 2;
          } else if (op === 2) {
            komutlar.push(['C', ...uygula(d.ctm, veri[j], veri[j + 1]), ...uygula(d.ctm, veri[j + 2], veri[j + 3]),
              ...uygula(d.ctm, veri[j + 4], veri[j + 5])]);
            j += 6;
          } else if (op === 3) {
            // İkinci dereceden eğri: kübik eğriye çevir (pdf-lib'de Q yok)
            const onceki = komutlar[komutlar.length - 1];
            const [px, py] = onceki ? onceki.slice(-2) : [0, 0];
            const [qx, qy] = uygula(d.ctm, veri[j], veri[j + 1]);
            const [ex, ey] = uygula(d.ctm, veri[j + 2], veri[j + 3]);
            komutlar.push(['C', px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py),
              ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]);
            j += 4;
          } else if (op === 4) {
            komutlar.push(['Z']);
          } else {
            break; // bilinmeyen komut: yolun kalanını bırak
          }
        }
        // Çizgi kalınlığı CTM ile ölçeklenir (eşit ölçek varsayımı)
        const olcek = Math.sqrt(Math.abs(d.ctm[0] * d.ctm[3] - d.ctm[1] * d.ctm[2])) || 1;
        cizim.push({
          tur: 'yol', islem, komutlar,
          dolgu: d.dolgu.slice(), cizgi: d.cizgi.slice(), ca: d.ca, CA: d.CA,
          kalinlik: d.kalinlik * olcek,
          kesik: [d.kesik[0].map((n) => n * olcek), d.kesik[1] * olcek], uc: d.uc, birlesim: d.birlesim,
        });
        break;
      }
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
      case OPS.paintSolidColorImageMask:
        gorsel(d.ctm);
        break;
      case OPS.paintImageXObjectRepeat:
      case OPS.paintImageMaskXObjectRepeat: {
        // [nesne, ölçekX, ölçekY, konumlar[]] — her konum ayrı bir kopya
        const [, sx, sy, konumlar = []] = a;
        for (let j = 0; j + 1 < konumlar.length; j += 2) gorsel(carp(d.ctm, [sx, 0, 0, sy, konumlar[j], konumlar[j + 1]]));
        break;
      }
      case OPS.paintInlineImageXObjectGroup:
      case OPS.paintImageMaskXObjectGroup:
        gorsel(d.ctm);
        break;
      default:
        break;
    }
  }

  // Yeni motorun göreceği öğeler (yalnızca doğrulama için)
  const icerik = await sayfa.getTextContent();
  const ogeler = icerik.items
    .filter((o) => o.str !== undefined)
    .map((o) => ({ str: o.str, transform: o.transform.slice(), width: o.width, height: o.height, hasEOL: !!o.hasEOL }));

  sayfa.cleanup();
  return {
    no, kutu: [x0, y0, x1, y1], genislik: x1 - x0, yukseklik: y1 - y0,
    donme: sayfa.rotate || 0, cizim, ogeler,
  };
}

/** Tüm belgeyi okur. */
export async function pdfOku(veri) {
  const belge = await belgeAc(veri);
  try {
    const sayfalar = [];
    for (let no = 1; no <= belge.numPages; no++) sayfalar.push(await sayfaOku(belge, no));
    return { sayfaSayisi: belge.numPages, sayfalar };
  } finally {
    await belge.kapat();
  }
}

/** Yalnızca getTextContent öğeleri (kopyanın yeni motor görünümü için). */
export async function ogeleriOku(veri) {
  const belge = await belgeAc(veri);
  try {
    const sayfalar = [];
    for (let no = 1; no <= belge.numPages; no++) {
      const s = await belge.getPage(no);
      const ic = await s.getTextContent();
      sayfalar.push(ic.items.filter((o) => o.str !== undefined)
        .map((o) => ({ str: o.str, transform: o.transform.slice(), width: o.width, height: o.height, hasEOL: !!o.hasEOL })));
      s.cleanup();
    }
    return sayfalar;
  } finally {
    await belge.kapat();
  }
}
