/**
 * Fotoğraf kolajı → Word raporunun sonunda "FOTOĞRAFLAR" bölümü (eklenti "kolaj", konum 'son').
 *
 * Arayüz (public/js/kolaj.js) fotoğrafları tarayıcıda hazırlar (EXIF yönü düzeltilmiş, uzun kenar
 * ≤ 1600 px, JPEG) ve istekte şu biçimde gönderir:
 *   ekler.kolaj = { duzen: 2 | 3, fotograflar: [{ baslik, dataUrl: 'data:image/jpeg;base64,…', en, boy }] }
 * Görseller yalnızca bu istek süresince bellekte çözülür; diske yazılmaz, loglanmaz.
 *
 * İstek gövdesi kullanıcıdan gelir, güvenilmez: yalnızca baytları gerçekten JPEG/PNG olan görseller
 * alınır ve boyut istemcinin en/boy değerinden değil görselin kendi başlığından okunur (yanlış ya
 * da kasıtlı bozuk bir en/boy görseli belgede ezip büzmesin).
 *
 * Düzen: seçilen sütun sayısında tablo. Her fotoğraf bir çerçevedir: üstte görsel, altta başlık.
 * Başlıklar ayrı satırda durur ki aynı sıradaki fotoğrafların boyu farklı olsa da (yatay/dikey)
 * başlıklar hizalı kalsın.
 */

const AZAMI_FOTO = 24;
const AZAMI_BAYT = 8 * 1024 * 1024;      // çözülmüş tek görsel; 1600 px JPEG tipik olarak 0,2–1 MB
const AZAMI_BASLIK = 120;
const PX_TWIP = 15;                      // docx görsel ölçüsü piksel (96 dpi) alır: 1 px = 15 twip
const HUCRE_BOSLUK = 90;                 // hücre iç kenar boşluğu (twip)
const ERKEN_SON = 4;                     // JPEG'de SOF aranırken bayt sınırı denetimi payı
// Sayfa başına hedef sıra: 2 sütunda 3 sıra (6 fotoğraf), 3 sütunda 4 sıra (12 fotoğraf). Görsel
// yüksekliği buna göre sınırlanır; yoksa dikey fotoğraflı bir sıra uzar, sayfaya bir sıra eksik
// sığar ve sayfa sonunda büyük boşluk kalır.
const SAYFA_SIRA = { 2: 3, 3: 4 };
const BASLIK_PAYI = 760;                 // twip: sayfa sonu paragrafı + gri başlık (320 önce, 120 sonra, 11 pt)
const SIRA_PAYI = 560;                   // twip: görsel hücresi boşlukları + başlık satırı (9,5 pt) + pay
// Çizim kimliği (wp:docPr id) belgede benzersiz olmalı (ECMA-376). docx 9.7 kimlik verilmeyen her
// görsele 1 yazıyor (sayacı her görselde sıfırdan başlıyor); 24 fotoğrafın hepsi id="1" olunca
// belge şemaya uymuyor. Kolaj kendi aralığını kullanır: kimlik verilmeyen başka bir görselin
// 1'iyle de çakışmaz.
const CIZIM_KIMLIK_TABANI = 1000;

// Baytların ilk imzasından tür: istemcinin bildirdiği MIME türüne güvenilmez
function turBul(b) {
  if (b.length >= 24 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' && b.toString('latin1', 12, 16) === 'IHDR') return 'png';
  if (b.length >= 4 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpg';
  return null;
}

// JPEG: işaretçileri sırayla gez, ilk SOFn (C0–CF; C4/C8/CC hariç) bölümünden yükseklik/genişlik
function jpegBoyut(b) {
  let i = 2;
  while (i + ERKEN_SON < b.length) {
    if (b[i] !== 0xFF) return null;                       // bozuk akış
    const isaret = b[i + 1];
    if (isaret === 0xFF) { i++; continue; }               // dolgu baytı
    if (isaret === 0x01 || (isaret >= 0xD0 && isaret <= 0xD8)) { i += 2; continue; }   // uzunluksuz işaretçiler
    if (isaret === 0xD9 || isaret === 0xDA) return null;  // görüntü verisine geldik ama SOF yok
    const uzunluk = b.readUInt16BE(i + 2);
    if (uzunluk < 2) return null;
    if (isaret >= 0xC0 && isaret <= 0xCF && isaret !== 0xC4 && isaret !== 0xC8 && isaret !== 0xCC) {
      if (i + 9 > b.length) return null;
      return { en: b.readUInt16BE(i + 7), boy: b.readUInt16BE(i + 5) };
    }
    i += 2 + uzunluk;
  }
  return null;
}

/** Baytlardan { tur: 'png'|'jpg', en, boy } ya da null */
export function gorselBoyutu(b) {
  const tur = turBul(b);
  if (!tur) return null;
  const boyut = tur === 'png' ? { en: b.readUInt32BE(16), boy: b.readUInt32BE(20) } : jpegBoyut(b);
  if (!boyut || !(boyut.en > 0 && boyut.boy > 0)) return null;
  return { tur, en: boyut.en, boy: boyut.boy };
}

/** data URL → { buf, tur, en, boy } ya da null (görsel değilse, bozuksa, çok büyükse) */
export function gorselCoz(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:image\/(?:jpeg|jpg|png);base64,/i.exec(dataUrl.slice(0, 32));
  if (!m) return null;
  const b64 = dataUrl.slice(m[0].length);
  if (!b64 || b64.length > Math.ceil(AZAMI_BAYT / 3) * 4) return null;
  const buf = Buffer.from(b64, 'base64');
  const boyut = gorselBoyutu(buf);
  return boyut ? { buf, ...boyut } : null;
}

// Başlık: düz metin, denetim karakterleri (XML'de geçersiz olanlar dahil) ayıklanır, kısaltılır
function baslikTemizle(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001F\u007F-\u009F\uFFFE\uFFFF]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > AZAMI_BASLIK ? t.slice(0, AZAMI_BASLIK - 1).trimEnd() + '…' : t;
}

function fotograflariHazirla(liste) {
  const out = [];
  // İstemci en çok 24 gönderir; geçersiz öğelerle şişirilmiş bir istekte iş sınırlı kalsın
  for (const f of Array.isArray(liste) ? liste.slice(0, AZAMI_FOTO * 4) : []) {
    if (out.length >= AZAMI_FOTO) break;
    if (!f || typeof f !== 'object') continue;
    const g = gorselCoz(f.dataUrl);
    if (g) out.push({ ...g, baslik: baslikTemizle(f.baslik) });
  }
  return out;
}

export default {
  ad: 'kolaj',
  konum: 'son',
  sira: 90,
  kur(veri, y) {
    const fotolar = fotograflariHazirla(veri && veri.fotograflar);
    if (!fotolar.length) return [];
    const { docx, FONT, KENAR, baslik } = y;
    const {
      Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType,
      VerticalAlign, BorderStyle, TableLayoutType, sectionPageSizeDefaults, sectionMarginDefaults,
    } = docx;
    const duzen = Number(veri.duzen) === 3 ? 3 : 2;

    // Rapor belgesi varsayılan sayfa ayarını kullanır (A4 dikey, 1 inç kenar; bkz. src/rapor.js).
    // Tablo genişliği twip olarak sabitlenir: yüzde genişlikli tablolarda LibreOffice sütunları
    // içeriğe göre daraltabiliyor, sabit düzende her sütun eşit kalır.
    const sayfa = sectionPageSizeDefaults || { WIDTH: 11906, HEIGHT: 16838 };
    const kenar = sectionMarginDefaults || { TOP: 1440, RIGHT: 1440, BOTTOM: 1440, LEFT: 1440 };
    const yaziAlani = sayfa.WIDTH - kenar.LEFT - kenar.RIGHT;
    const yaziBoyu = sayfa.HEIGHT - kenar.TOP - kenar.BOTTOM;
    const sutun = Math.floor(yaziAlani / duzen);
    // Görsel en çok sütun genişliğinde (px) ve en çok sayfaya SAYFA_SIRA sıra sığacak yükseklikte:
    // yatay fotoğraf sütunu doldurur, dikey fotoğraf sırayı (ve sayfa düzenini) uzatmaz
    const azamiEn = Math.floor((sutun - 2 * HUCRE_BOSLUK) / PX_TWIP) - 1;
    const azamiBoy = Math.min(azamiEn, Math.floor(((yaziBoyu - BASLIK_PAYI) / SAYFA_SIRA[duzen] - SIRA_PAYI) / PX_TWIP));

    const YOK = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const bosHucre = () => new TableCell({
      width: { size: sutun, type: WidthType.DXA },
      borders: { top: YOK, bottom: YOK, left: YOK, right: YOK },
      children: [new Paragraph({})],
    });

    const satirlar = [];
    for (let i = 0; i < fotolar.length; i += duzen) {
      const grup = fotolar.slice(i, i + duzen);
      const gorseller = [];
      const basliklar = [];
      grup.forEach((f, j) => {
        const olcek = Math.min(azamiEn / f.en, azamiBoy / f.boy);
        const en = Math.max(1, Math.round(f.en * olcek));
        const boy = Math.max(1, Math.round(f.boy * olcek));
        const no = i + j + 1;
        gorseller.push(new TableCell({
          width: { size: sutun, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          borders: { top: KENAR, left: KENAR, right: KENAR, bottom: YOK },
          margins: { top: HUCRE_BOSLUK, bottom: 40, left: HUCRE_BOSLUK, right: HUCRE_BOSLUK },
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            keepNext: true,                       // görsel satırı başlığından sayfa sonunda ayrılmasın
            spacing: { before: 0, after: 0 },
            children: [new ImageRun({
              type: f.tur, data: f.buf,
              transformation: { width: en, height: boy },
              altText: {
                id: CIZIM_KIMLIK_TABANI + no,
                name: `Fotoğraf ${no}`, title: f.baslik || `Fotoğraf ${no}`, description: f.baslik || `Fotoğraf ${no}`,
              },
            })],
          })],
        }));
        basliklar.push(new TableCell({
          width: { size: sutun, type: WidthType.DXA },
          borders: { top: YOK, left: KENAR, right: KENAR, bottom: KENAR },
          margins: { top: 20, bottom: 70, left: HUCRE_BOSLUK, right: HUCRE_BOSLUK },
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 0 },
            children: f.baslik ? [new TextRun({ text: f.baslik, font: FONT, size: 19, color: '404040' })] : [],
          })],
        }));
      });
      // Son satır eksikse boş, kenarsız hücrelerle tamamlanır (kenarlı boş hücre eksik fotoğraf gibi görünür)
      while (gorseller.length < duzen) { gorseller.push(bosHucre()); basliklar.push(bosHucre()); }
      satirlar.push(new TableRow({ cantSplit: true, children: gorseller }));
      satirlar.push(new TableRow({ cantSplit: true, children: basliklar }));
    }

    return [
      // Fotoğraflar rapora ek sayfa(lar) olarak girer: bölüm yeni sayfada başlar. Ayrı bir
      // 1 pt'lik paragraf kullanılır ki başlık ortak biçimden (y.baslik) çıkmasın.
      new Paragraph({ pageBreakBefore: true, spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [] }),
      baslik('FOTOĞRAFLAR'),
      new Table({
        width: { size: sutun * duzen, type: WidthType.DXA },
        columnWidths: Array(duzen).fill(sutun),
        layout: TableLayoutType.FIXED,
        borders: { top: YOK, bottom: YOK, left: YOK, right: YOK, insideHorizontal: YOK, insideVertical: YOK },
        rows: satirlar,
      }),
    ];
  },
};
