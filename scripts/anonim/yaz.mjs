/**
 * Anonim kopyayı pdf-lib ile yeniden çizer.
 *
 * Girdi, oku.mjs'in çıkardığı çizim listesidir (metin koşuları anonimleştirici
 * tarafından değiştirilmiş olabilir). Her öğe ÖZGÜN SIRASIYLA ve özgün
 * konumunda çizilir:
 *   - Metin koşuları özgün BT..ET gruplarıyla yazılır; her koşu kendi Tm'i,
 *     yazı boyutu ve (TJ ise) ofsetleriyle. Yazı tipi farkından doğan genişlik
 *     farkı karakter aralığıyla (Tc) kapatılır; böylece koşu özgünüyle aynı
 *     yeri kaplar ve okuma motoru (pdf.js 6) satır/sütun ilişkilerini
 *     özgündeki gibi görür.
 *   - Yollar (tablo çizgileri, gri başlık dolguları) sayfa koordinatında.
 *   - Görseller (logo, karekod) yerine düz gri kutu.
 *
 * Türkçe karakterler için Liberation Sans (SIL OFL 1.1, scripts/yazitipi/).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument, PDFOperator, PDFOperatorNames as Op, PDFNumber, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { BUYUK_OFSET } from './oku.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const YAZI_TIPI_DIZINI = path.join(__dirname, '..', 'yazitipi');

// Bitişik harf (fi, fl) ve kerning kapalı: her karakter tek glif olmalı ki
// genişlik hesabı ve metin çıkarımı karakter karakter özgünle örtüşsün.
const OZELLIKLER = { liga: false, clig: false, dlig: false, rlig: false, calt: false, kern: false };

// Genişlik farkı önce karakter aralığıyla (Tc) kapatılır. pdf.js'in metin
// birleştirme eşikleri yazı boyutuna oranlıdır (izleme boşluğu ~0,1 em) ve Tc
// her harfin ARDINA eklenir: Tc bu eşiğin altında kalmalı, yoksa okuma motoru
// harflerin arasına boşluk koyar. Daraltırken de sınırlıdır: eksi Tc kelime
// arasındaki boşluk harfini de kısaltır (iki Tc kadar); 0,1 em'in altına inen
// boşluğu pdf.js görmez ve iki kelime bitişir ("AHMET YILMAZ" → "AHMETYILMAZ").
const TC_ALT = -0.04;
const TC_UST = 0.09;
// Tc'ye sığmayan fark yatay ölçekle (Tz) kapatılır: Tz harfin kendisini
// genişletir/daraltır, harfler arasında boşluk açmaz. Tek harflik bir koşu
// ("/") özgün yazı tipinde belirgin genişse Tc'yle genişletilen kopyada harfin
// ardında boşluk kalır ve pdf.js sonraki koşuyla arasına boşluk koyardı
// ("/ZEMİN//2" → "/ ZEMİN//2"). Ölçek bu aralıkta tutulur; aşan fark kalır.
const TH_ALT = 0.6;
const TH_UST = 1.8;

// Logo/karekod yerine çizilen kutunun gri tonu (0..1). Okuma motoru bunu bir
// hücre dolgusu olarak görür; sadakat denetimi bu kutuları fark saymaz.
export const GORSEL_YERINE_GRI = 0.82;

const sayi = (n, basamak) => {
  if (!Number.isFinite(n)) return PDFNumber.of(0);
  if (basamak === undefined) return PDFNumber.of(n);
  const k = 10 ** basamak;
  return PDFNumber.of(Math.round(n * k) / k || 0);
};
const op = (ad, ...arg) => PDFOperator.of(ad, arg);

/** Kopyada kullanılan yazı tipiyle metin genişliği (em). Takma ad seçimi içindir. */
export function genislikOlcer() {
  const font = fontkit.create(fs.readFileSync(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Regular.ttf')));
  const onbellek = new Map();
  return (metin) => {
    if (!onbellek.has(metin)) onbellek.set(metin, font.layout(metin, OZELLIKLER).advanceWidth / font.unitsPerEm);
    return onbellek.get(metin);
  };
}

/** Koşunun özgün genişliğini koruyacak karakter aralığı (Tc), sınırlı. */
export function karakterAraligi({ dogalGenislik, hedefGenislik, glifSayisi, boyut, xOlcek = 1 }) {
  if (!glifSayisi || !Number.isFinite(hedefGenislik) || hedefGenislik <= 0) return 0;
  const tc = (hedefGenislik / xOlcek - dogalGenislik) / glifSayisi;
  return Math.max(TC_ALT * boyut, Math.min(TC_UST * boyut, tc));
}

export async function pdfYaz(okunan, { baslik = 'Anonim TAKBİS test belgesi' } = {}) {
  const belge = await PDFDocument.create({ updateMetadata: false });
  belge.registerFontkit(fontkit);
  belge.setTitle(baslik);
  belge.setProducer('TAKBİS Okuyucu anonimleştirici (pdf-lib)');
  const yt = {
    normal: await belge.embedFont(fs.readFileSync(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Regular.ttf')),
      { subset: true, features: OZELLIKLER }),
    kalin: await belge.embedFont(fs.readFileSync(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Bold.ttf')),
      { subset: true, features: OZELLIKLER }),
  };
  const dizi = (ogeler) => {
    const d = belge.context.obj([]);
    for (const e of ogeler) d.push(e);
    return d;
  };
  const desteklenmeyen = new Set();
  const tcTasma = { adet: 0, enBuyuk: 0 };
  const tzSayac = { adet: 0 };

  for (const s of okunan.sayfalar) {
    const sayfa = belge.addPage([s.genislik, s.yukseklik]);
    sayfa.setMediaBox(s.kutu[0], s.kutu[1], s.genislik, s.yukseklik);
    if (s.donme) sayfa.setRotation(degrees(s.donme));
    const anahtar = {
      normal: sayfa.node.newFontDictionary('F', yt.normal.ref),
      kalin: sayfa.node.newFontDictionary('F', yt.kalin.ref),
    };
    // Saydamlık için ExtGState'ler (ca/CA çiftine göre önbellekli)
    const gsOnbellek = new Map();
    const gs = (ca, CA) => {
      const k = `${ca}|${CA}`;
      if (!gsOnbellek.has(k)) {
        const ref = belge.context.register(belge.context.obj({ Type: 'ExtGState', ca, CA }));
        gsOnbellek.set(k, sayfa.node.newExtGState('GS', ref));
      }
      return gsOnbellek.get(k);
    };
    const ortam = { yt, anahtar, gs, dizi, desteklenmeyen, tcTasma, tzSayac };

    const ops = [];
    const c = s.cizim;
    for (let i = 0; i < c.length; i++) {
      const o = c[i];
      if (o.tur === 'yol') {
        yolYaz(ops, o, ortam);
      } else if (o.tur === 'gorsel') {
        const [x0, y0, x1, y1] = o.kutu;
        const g = sayi(GORSEL_YERINE_GRI);
        ops.push(op(Op.PushGraphicsState), op(Op.NonStrokingColorRgb, g, g, g),
          op(Op.AppendRectangle, sayi(x0, 3), sayi(y0, 3), sayi(x1 - x0, 3), sayi(y1 - y0, 3)),
          op(Op.FillNonZero), op(Op.PopGraphicsState));
      } else if (o.tur === 'metin') {
        // Aynı BT bloğundaki ardışık koşular tek BT..ET içinde yazılır
        const grup = [o];
        while (i + 1 < c.length && c[i + 1].tur === 'metin' && c[i + 1].bt === o.bt) grup.push(c[++i]);
        metinBloguYaz(ops, grup, ortam);
      }
    }
    sayfa.pushOperators(...ops);
  }
  const bayt = await belge.save({ useObjectStreams: true });
  return { bayt, desteklenmeyen: [...desteklenmeyen], tcTasma, tzSayac };
}

const BOYA = {
  20: Op.StrokePath, 21: Op.CloseAndStroke, 22: Op.FillNonZero, 23: Op.FillEvenOdd,
  24: Op.FillNonZeroAndStroke, 25: Op.FillEvenOddAndStroke, 26: Op.CloseFillNonZeroAndStroke,
  27: Op.CloseFillEvenOddAndStroke,
};

function yolYaz(ops, o, { gs, dizi }) {
  const boya = BOYA[o.islem];
  if (!boya) return; // endPath (kırpma yolu vb.) çizilmez
  ops.push(op(Op.PushGraphicsState));
  if (o.ca < 1 || o.CA < 1) ops.push(op(Op.SetGraphicsStateParams, gs(o.ca, o.CA)));
  ops.push(op(Op.NonStrokingColorRgb, ...o.dolgu.map((v) => sayi(v, 4))));
  ops.push(op(Op.StrokingColorRgb, ...o.cizgi.map((v) => sayi(v, 4))));
  ops.push(op(Op.SetLineWidth, sayi(o.kalinlik, 3)));
  if (o.kesik[0].length) {
    ops.push(op(Op.SetLineDashPattern, dizi(o.kesik[0].map((n) => sayi(n, 3))), sayi(o.kesik[1], 3)));
  }
  if (o.uc) ops.push(op(Op.SetLineCapStyle, sayi(o.uc)));
  if (o.birlesim) ops.push(op(Op.SetLineJoinStyle, sayi(o.birlesim)));
  for (const k of o.komutlar) {
    if (k[0] === 'M') ops.push(op(Op.MoveTo, sayi(k[1], 3), sayi(k[2], 3)));
    else if (k[0] === 'L') ops.push(op(Op.LineTo, sayi(k[1], 3), sayi(k[2], 3)));
    else if (k[0] === 'C') ops.push(op(Op.AppendBezierCurve, ...k.slice(1).map((n) => sayi(n, 3))));
    else if (k[0] === 'Z') ops.push(op(Op.ClosePath));
  }
  ops.push(op(boya), op(Op.PopGraphicsState));
}

// Koşuyu bölümlere ayırır: BÜYÜK TJ ofsetlerinde (bazı üreticiler "Zemin
// Tipi:" ile değerini tek TJ'de 80 pt'lik ofsetle yazar) ve takma ad yazılmış
// aralıkların sınırlarında. Her bölüm kendi karakter aralığıyla (Tc) özgün
// genişliğine oturur ve bölümler aynı BT içinde ARDIŞIK gösterme işlemleri
// olarak (araya Tm koymadan) yazılır. Böylece yazı tipi farkı birikip uzaktaki
// değeri kaydırmaz, takma adın genişlik farkı koşunun kalanını kaydırmaz ve
// TJ ofsetleri özgün değerleriyle kalır (pdf.js'in ofsetten boşluk çıkarma
// kararı özgündekiyle aynı olur). Küçük ofsetler (harf aralığı/kerning) bölüm
// içinde kalır: tek harflik bölümlerin Tc payı dar olduğundan bölmek zarar verir.
function bolumler(o, metin) {
  const n = metin.length;
  const ofs = o.ofsetler || [];
  const sinirlar = new Set([0, n]);
  for (let i = 1; i < n; i++) if (Math.abs(ofs[i] || 0) >= BUYUK_OFSET) sinirlar.add(i);
  for (const [b, e] of o.degisen || []) { sinirlar.add(b); sinirlar.add(e); }
  const sirali = [...sinirlar].sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i + 1 < sirali.length; i++) {
    const [b, e] = [sirali[i], sirali[i + 1]];
    if (b >= e) continue;
    // TJ dizisi: "metin" [iç ofset] "metin" ... [ardından gelen ofset].
    // Bölümler arası ofset bir ÖNCEKİ bölümün sonuna yazılır: pdf.js 6, TJ'nin
    // başındaki sayıya o anki Tc'yi de ekliyor; sondaki sayı ise özgündeki gibi
    // son glifin ardına uygulanır.
    const ogeler = [];
    let parca = '';
    let icOfset = 0;
    for (let j = b; j < e; j++) {
      if (j > b && ofs[j]) { if (parca) ogeler.push(parca); parca = ''; ogeler.push(ofs[j]); icOfset += ofs[j]; }
      parca += metin[j];
    }
    if (parca) ogeler.push(parca);
    if (ofs[e]) ogeler.push(ofs[e]);
    out.push({ b, e, metin: metin.slice(b, e), ogeler, icOfset, oncu: b === 0 ? (ofs[0] || 0) : 0 });
  }
  return out;
}

function metinBloguYaz(ops, grup, { yt, anahtar, gs, dizi, desteklenmeyen, tcTasma, tzSayac }) {
  ops.push(op(Op.PushGraphicsState));
  const ilk = grup[0];
  let gsSon = null;
  if (ilk.ca < 1 || ilk.CA < 1) {
    gsSon = `${ilk.ca}|${ilk.CA}`;
    ops.push(op(Op.SetGraphicsStateParams, gs(ilk.ca, ilk.CA)));
  }
  ops.push(op(Op.BeginText));
  let renkSon = null, yaziSon = null, tcSon = 0, thSon = 1, kipSon = 0;
  for (const o of grup) {
    const m = o.matris;
    // Özgündeki Tf boyutu korunur, ölçeğin kalanı Tm'e geçer (banka raporu
    // "1 Tf" + 10 kat Tm kullanır). Hem görünüm aynı kalır hem de pdf.js'in
    // metin uzayında verdiği ölçüler (boşluk öğesi genişliği) özgünle örtüşür.
    const boyut = Math.abs(o.tf) > 1e-6 ? Math.abs(o.tf) : (Math.hypot(m[2], m[3]) || 1);
    const tm = [m[0] / boyut, m[1] / boyut, m[2] / boyut, m[3] / boyut, m[4], m[5]];
    const xOlcek = Math.hypot(tm[0], tm[1]) || 1;
    const font = o.kalin ? yt.kalin : yt.normal;

    // Yazı tipinde olmayan karakterler '?' olur (görünmez glif yerine). Aynı
    // UTF-16 uzunluğu korunur: ofset ve konum dizileri karakter sırasına bağlı.
    const metin = [...o.metin].map((ch) => {
      if (font.embedder.font.hasGlyphForCodePoint(ch.codePointAt(0))) return ch;
      desteklenmeyen.add(ch);
      return '?'.repeat(ch.length);
    }).join('');
    if (!metin.length) continue;

    if (o.ca !== ilk.ca || o.CA !== ilk.CA) {
      const k = `${o.ca}|${o.CA}`;
      if (k !== gsSon) { ops.push(op(Op.SetGraphicsStateParams, gs(o.ca, o.CA))); gsSon = k; }
    }
    const renk = o.renk.map((v) => Math.round(v * 1e4) / 1e4);
    if (renk.join(' ') !== renkSon) { ops.push(op(Op.NonStrokingColorRgb, ...renk.map((v) => sayi(v)))); renkSon = renk.join(' '); }
    const yaziK = `${o.kalin}|${boyut}`;
    if (yaziK !== yaziSon) {
      ops.push(op(Op.SetFontAndSize, o.kalin ? anahtar.kalin : anahtar.normal, sayi(boyut)));
      yaziSon = yaziK;
    }
    if ((o.kip || 0) !== kipSon) { ops.push(op(Op.SetTextRenderingMode, sayi(o.kip || 0))); kipSon = o.kip || 0; }
    // Konum TAM hassasiyetle yazılır: aynı satırdaki koşuların taban çizgisi
    // özgündeki gibi birebir eşit kalsın (pdf.js öğe birleştirmesi buna bakar)
    ops.push(op(Op.SetTextMatrix, ...tm.slice(0, 4).map((v) => sayi(v, 6)), sayi(tm[4]), sayi(tm[5])));

    // TJ ofsetinin taban çizgisindeki etkisi (pt)
    const ofsetEtkisi = (ofs) => (-ofs / 1000) * boyut * xOlcek;
    const il = o.ilerlemeler;
    for (const b of bolumler(o, metin)) {
      const glif = [...b.metin].length;
      // Özgün glif genişliği: bölüm boyu, iç ofsetler ve ardındaki ofset hariç
      const hedef = il
        ? il[b.e] - il[b.b] - ofsetEtkisi(o.ofsetler?.[b.e] || 0) - ofsetEtkisi(b.icOfset)
        : o.genislik;
      const dogal = font.widthOfTextAtSize(b.metin, boyut);
      const tcHam = (hedef / xOlcek - dogal) / glif;
      let tc = karakterAraligi({ dogalGenislik: dogal, hedefGenislik: hedef, glifSayisi: glif, boyut, xOlcek });
      let th = 1;
      if (Math.abs(tc - tcHam) > 1e-6 && hedef > 0 && dogal > 0) {
        th = Math.round(Math.min(TH_UST, Math.max(TH_ALT, hedef / (xOlcek * dogal))) * 1e4) / 1e4;
        tc = 0;
        tzSayac.adet++;
        const kalan = Math.abs(hedef - th * xOlcek * dogal);
        if (kalan > 0.05) {
          tcTasma.adet++;
          tcTasma.enBuyuk = Math.max(tcTasma.enBuyuk, kalan);
        }
      }
      // Koşunun başındaki ofset ayrı ve Tc=0, Tz=100 iken yazılır (yukarıdaki pdf.js 6 notu)
      if (b.oncu) {
        if (tcSon !== 0) { ops.push(op(Op.SetCharacterSpacing, sayi(0))); tcSon = 0; }
        if (thSon !== 1) { ops.push(op(Op.SetTextHorizontalScaling, sayi(100))); thSon = 1; }
        ops.push(op(Op.ShowTextAdjusted, dizi([sayi(b.oncu, 3)])));
      }
      const tcY = Math.round(tc * 1e5) / 1e5;
      if (tcY !== tcSon) { ops.push(op(Op.SetCharacterSpacing, sayi(tcY))); tcSon = tcY; }
      if (th !== thSon) { ops.push(op(Op.SetTextHorizontalScaling, sayi(th * 100, 2))); thSon = th; }
      // TJ ofseti de yatay ölçekle çarpılır: özgün kaydırma korunsun diye bölünür
      const ofsetYaz = (x) => sayi(x / th, 3);
      if (b.ogeler.some((x) => typeof x === 'number')) {
        ops.push(op(Op.ShowTextAdjusted, dizi(b.ogeler.map((x) => (typeof x === 'number' ? ofsetYaz(x) : font.encodeText(x))))));
      } else {
        ops.push(op(Op.ShowText, font.encodeText(b.metin)));
      }
    }
  }
  ops.push(op(Op.EndText), op(Op.PopGraphicsState));
}
