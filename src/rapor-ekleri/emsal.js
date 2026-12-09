/**
 * Word raporu eki: EMSAL ANALİZİ — "NOTLAR / DÜŞÜNCELER / FİYATLANDIRMA" bölümünün
 * "Emsaller:" alt başlığına girer (konum 'bolum:emsaller').
 *
 * Arayüzdeki "emsal" eklentisi (public/js/emsal.js) "Word raporuna ekle" anahtarı açıksa
 * raporVerisi(item) dönüşünü gönderir; istekte ekler.emsal:
 *   { satirlar: [{ no, adres, nitelik, alan, fiyat, birimFiyat, duzeltmeYuzde, duzeltilmisBirim,
 *                  tarih, kaynak, kat, yas, not, duzeltmeler: { pazarlik, konum, … } }],
 *     ozet: { emsalSayisi, ortalama, medyan, enDusuk, enYuksek, onerilenBirim, konuAlan,
 *             tahminiDeger, tahminiDegerYazi, degisimKatsayisi, yontemAdi, yuvarlama,
 *             hesaplananDeger, kullanilanFaktorler },
 *     paragraf }
 * Hesap tarayıcıda yapılır ve sayılar birimiyle biçimli metin gelir ("1.234.567 TL",
 * "42.350 TL/m²"); burada yalnızca rapora dizilir: emsal tablosu + düzeltme oranları +
 * değer özeti + değer paragrafı.
 *
 * Tablo A4 dikey sayfanın metin genişliğine (docx varsayılanı: 11906 − 2×1440 = 9026 twip)
 * SABİT düzenle sığdırılır; uzun tabloda başlık satırı her sayfada tekrarlanır, satırlar sayfa
 * arasında bölünmez ve gövde 8,5 pt kalır (basılıda okunur).
 *
 * Sayı hücreleri TEK SATIRDA kalır: Word sığmayan bir "sözcüğü" (boşluksuz sayıyı) rakamın
 * ortasından böler ("12.345,6" / "7"), bu da değerlemede yanlış okunur. Bu yüzden sayı
 * sütunlarının genişliği içerikten hesaplanır (Calibri ölçüleriyle, bkz. sutunGenislikleri):
 * sütun en uzun değeri sığdıracak kadar genişler, pay Adres sütunundan (sonra Nitelik'ten)
 * alınır; yer yine yetmezse yalnız sayı hücrelerinin puntosu 8 / 7,5 pt'ye iner.
 *
 * Veri istemciden geldiği için güvenilmez: türler zorlanır, satır sayısı ve metin uzunluğu
 * sınırlanır, XML'de geçersiz denetim karakterleri atılır (Word belgeyi açamazdı).
 */
const EN_COK_SATIR = 200;
const EN_UZUN_METIN = 600;
const METIN_GENISLIGI = 9026;
const PUNTO = 17;         // 8,5 pt (yarım punto birimi)
const BASLIK_PUNTO = 16;  // 8 pt kalın
const IKINCIL_PUNTO = 15; // 7,5 pt — hücre içi ikinci satır (kat/yaş, not)
const SAYI_PUNTOLARI = [PUNTO, 16, 15]; // sayı sığmazsa sırayla denenir; 7,5 pt'nin altına inilmez
const HUCRE_IC_BOSLUK = 120;            // hücre kenar boşluğu: sol 60 + sağ 60 twip
const SIGMA_PAYI = 40;                  // 2 pt: Word ile LibreOffice yerleşim farkına karşı

/**
 * Calibri ilerleme genişlikleri (em/100; normal ile kalının büyüğü, yukarı yuvarlı). LibreOffice
 * Calibri yerine ölçü uyumlu Carlito'yu kullanır; değerler Carlito dosyasından ölçüldü. Tabloda
 * olmayan karakter geniş (0,60 em) sayılır ki hesap hiçbir zaman dar kalmasın.
 */
const GENISLIK = (() => {
  const gruplar = {
    23: ' \u00A0', 25: 'ıil', 26: 'j,', 27: 'Iİ.·', 28: ';:', 31: '-', 32: 'f()', 34: 'J²', 35: 't',
    36: 'r', 40: 'sşz', 43: 'cçL/', 46: 'xF', 48: 'gğkvySŞZ', 49: 'E', 50: 'aT+−–', 51: 'e0123456789',
    52: 'Y', 54: 'bdhnoöpuüqCÇP', 55: 'K', 56: 'X', 57: 'BR', 60: 'V', 61: 'A', 64: 'DGĞH', 66: 'NUÜ',
    68: 'OÖ', 69: 'Q', 71: '&', 73: '%', 75: 'w', 82: 'm', 88: 'M', 91: 'W—',
  };
  const m = new Map();
  for (const [g, karakterler] of Object.entries(gruplar)) for (const c of karakterler) m.set(c, Number(g) / 100);
  return m;
})();
/** Metnin twip cinsinden genişliği (punto: yarım punto birimi). */
export function metinGenisligi(s, punto) {
  let em = 0;
  for (const c of String(s)) em += GENISLIK.get(c) ?? 0.6;
  return Math.ceil(em * punto * 10);
}
/** Word yalnız boşlukta satır kırar (bölünmez boşluk \u00A0 kırmaz): "sözcükler". */
const sozcukler = (s) => String(s || '').split(/[ \t\n]+/).filter(Boolean);
/** Sayı gibi okunan sözcük: "12.345,67", "-%12,5", "+%3", "12.03.2026", "11.2025", "200". */
const SAYI_SOZCUGU = /^[-+−]?%?[\d.,]*\d[\d.,]*%?$/;

/**
 * Sütun genişlikleri ve sayı puntosu. Sütun tanımı: { g: tercih edilen genişlik, enAz?: daralabilir
 * metin sütununun en az genişliği, esnek?: kalan payı alan sütun (Adres), sayi?: tek satırda kalması
 * gereken sayı sütunu }. Başlıktaki her sözcük ve sayı sütunlarındaki her sayı-sözcüğü bölünmeden
 * sığacak genişlik aranır; toplam her zaman METIN_GENISLIGI'dir.
 *   satirlar: [[{ t, kalin }]] — hücre metinleri, sütun sırasıyla
 * Dönüş: { genislikler: [twip], sayiPunto }
 */
export function sutunGenislikleri(sutunlar, satirlar) {
  // Tablo hem normal hem kalın yüze yettiği için kalınlık ayrıca hesaba katılmaz
  const hucreGenisligi = (s, punto) => metinGenisligi(s, punto) + HUCRE_IC_BOSLUK + SIGMA_PAYI;
  // Başlık sözcükleri hiçbir koşulda bölünmesin (8 pt kalın)
  const baslikEnAz = sutunlar.map((s) => Math.max(0, ...sozcukler(s.ad).map((w) => hucreGenisligi(w, BASLIK_PUNTO))));
  const sayiIhtiyaci = (j, punto) => {
    let en = 0;
    for (const r of satirlar) {
      const h = r[j];
      if (!h) continue;
      for (const w of sozcukler(h.t)) if (SAYI_SOZCUGU.test(w)) en = Math.max(en, hucreGenisligi(w, punto));
    }
    return en;
  };
  const esnekJ = sutunlar.findIndex((s) => s.esnek);
  const dene = (punto) => {
    const g = sutunlar.map((s, j) => Math.max(s.g, baslikEnAz[j], s.sayi ? sayiIhtiyaci(j, punto) : 0));
    const esnekEnAz = Math.max(sutunlar[esnekJ].enAz || 0, baslikEnAz[esnekJ]);
    const kalan = () => METIN_GENISLIGI - g.reduce((a, x, j) => (j === esnekJ ? a : a + x), 0);
    // Pay önce daralabilen metin sütunlarından (Nitelik) alınır, Adres en az genişliğinde kalsın diye
    for (let j = 0; j < g.length && kalan() < esnekEnAz; j++) {
      const s = sutunlar[j];
      if (j === esnekJ || s.sayi || !s.enAz) continue;
      g[j] = Math.max(s.enAz, baslikEnAz[j], g[j] - (esnekEnAz - kalan()));
    }
    g[esnekJ] = kalan();
    return { g, sigdi: g[esnekJ] >= esnekEnAz };
  };
  for (const punto of SAYI_PUNTOLARI) {
    const { g, sigdi } = dene(punto);
    if (sigdi) return { genislikler: g, sayiPunto: punto };
  }
  // Son çare (ancak anlamsız uzunlukta değerlerde): Adres en az genişliğinde; sayı sütunları önce
  // başlık sözcüklerini sığdıracak tabanı alır, kalan yeri taşan kısımları oranında paylaşır.
  // Bu durumda bir sayı bölünebilir ama tablo sayfadan taşmaz.
  const punto = SAYI_PUNTOLARI[SAYI_PUNTOLARI.length - 1];
  const { g } = dene(punto);
  const esnekEnAz = Math.max(sutunlar[esnekJ].enAz || 0, baslikEnAz[esnekJ]);
  const sabit = g.reduce((a, x, j) => (j === esnekJ || sutunlar[j].sayi ? a : a + x), 0);
  const taban = g.map((x, j) => (sutunlar[j].sayi ? Math.min(x, baslikEnAz[j]) : 0));
  const tabanToplam = taban.reduce((a, x) => a + x, 0);
  const fazlaToplam = g.reduce((a, x, j) => (sutunlar[j].sayi ? a + x - taban[j] : a), 0);
  const yer = METIN_GENISLIGI - sabit - esnekEnAz - tabanToplam;
  let dagitilan = 0;
  const sonuc = g.map((x, j) => {
    if (!sutunlar[j].sayi) return x;
    const y = yer > 0
      ? taban[j] + Math.floor(((x - taban[j]) * yer) / Math.max(1, fazlaToplam))
      : Math.floor((x * (METIN_GENISLIGI - sabit - esnekEnAz)) / Math.max(1, tabanToplam + fazlaToplam));
    dagitilan += y;
    return y;
  });
  sonuc[esnekJ] = METIN_GENISLIGI - sabit - dagitilan;
  return { genislikler: sonuc, sayiPunto: punto };
}

const FAKTORLER = [
  ['pazarlik', 'Pazarlık'], ['konum', 'Konum'], ['buyukluk', 'Büyüklük'],
  ['katCephe', 'Kat/Cephe'], ['yasDurum', 'Yaş/Durum'], ['diger', 'Diğer'],
];

// XML 1.0'da yasak denetim karakterleri ve eşsiz vekil (surrogate) yarımları
const XML_DISI = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function metin(x, uz = EN_UZUN_METIN) {
  if (typeof x !== 'string' && typeof x !== 'number') return '';
  return String(x).replace(XML_DISI, '').replace(/\s+/g, ' ').trim().slice(0, uz);
}
const nesne = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
/** Tablo hücresinde birim başlıkta yazılı: "42.350 TL/m²" → "42.350". */
const birimsiz = (s) => metin(s).replace(/\s*(TL\/m²|TL|m²)$/u, '');

export default {
  ad: 'emsal',
  konum: 'bolum:emsaller',
  sira: 10,
  kur(veri, y) {
    if (!veri || typeof veri !== 'object') return [];
    const satirlar = (Array.isArray(veri.satirlar) ? veri.satirlar : [])
      .filter((s) => s && typeof s === 'object').slice(0, EN_COK_SATIR);
    if (!satirlar.length) return [];
    const ozet = nesne(veri.ozet);
    const {
      Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
      AlignmentType, TableLayoutType, VerticalAlign,
    } = y.docx;

    const hucre = (icerik, genislik, { baslik = false, sag = false, kalin = false, ikincil = '', punto = PUNTO } = {}) => {
      const paragraflar = [new Paragraph({
        alignment: sag ? AlignmentType.RIGHT : AlignmentType.LEFT,
        spacing: { before: 0, after: 0 },
        children: [new TextRun({
          text: icerik || (baslik ? '' : '—'), font: y.FONT,
          size: baslik ? BASLIK_PUNTO : punto, bold: baslik || kalin,
        })],
      })];
      if (ikincil) {
        paragraflar.push(new Paragraph({
          spacing: { before: 20, after: 0 },
          children: [new TextRun({ text: ikincil, font: y.FONT, size: IKINCIL_PUNTO, color: '595959' })],
        }));
      }
      return new TableCell({
        width: { size: genislik, type: WidthType.DXA },
        borders: y.KENARLAR,
        shading: baslik ? { type: ShadingType.CLEAR, fill: 'F2F2F2' } : undefined,
        margins: { top: 40, bottom: 40, left: 60, right: 60 },
        verticalAlign: baslik ? VerticalAlign.BOTTOM : VerticalAlign.TOP,
        children: paragraflar,
      });
    };
    // Sabit düzenli, metin genişliğine tam oturan tablo; başlık satırı her sayfada tekrarlanır.
    // Genişlikler içerikten: sayı hücreleri tek satırda kalır (bkz. sutunGenislikleri)
    const tablo = (sutunlar, govdeSatirlari) => {
      const { genislikler, sayiPunto } = sutunGenislikleri(sutunlar, govdeSatirlari);
      return new Table({
        width: { size: METIN_GENISLIGI, type: WidthType.DXA },
        columnWidths: genislikler,
        layout: TableLayoutType.FIXED,
        rows: [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: sutunlar.map((s, i) => hucre(s.ad, genislikler[i], { baslik: true, sag: s.sag })),
          }),
          ...govdeSatirlari.map((hucreler) => new TableRow({
            cantSplit: true,
            children: hucreler.map((h, i) => hucre(h.t, genislikler[i], {
              sag: sutunlar[i].sag, kalin: h.kalin, ikincil: h.ikincil, punto: sutunlar[i].sayi ? sayiPunto : PUNTO,
            })),
          })),
        ],
      });
    };
    // keepNext: alt başlık sayfa sonunda yalnız kalmasın, tablosuyla aynı sayfaya geçsin
    const altBaslik = (t) => new Paragraph({
      keepNext: true,
      keepLines: true,
      spacing: { before: 160, after: 80 },
      children: [new TextRun({ text: t, font: y.FONT, size: 20, bold: true })],
    });
    const bosluk = () => new Paragraph({ spacing: { after: 60 }, children: [] });

    const out = [];

    // 1) Emsal tablosu — g: tercih edilen genişlik (toplamı METIN_GENISLIGI); sayı sütunları
    // içeriğe göre genişler, Adres (esnek) kalanı alır, Nitelik gerekirse enAz'a kadar daralır
    const S1 = [
      { ad: 'No', g: 360, sayi: true },
      { ad: 'Adres / Konum', g: 1826, esnek: true, enAz: 1300 },
      { ad: 'Nitelik', g: 1000, enAz: 760 },
      { ad: 'Alan (m²)', g: 760, sag: true, sayi: true },
      { ad: 'Fiyat (TL)', g: 1000, sag: true, sayi: true },
      { ad: 'Birim (TL/m²)', g: 860, sag: true, sayi: true },
      { ad: 'Düzeltme', g: 760, sag: true, sayi: true },
      { ad: 'Düzeltilmiş birim (TL/m²)', g: 900, sag: true, sayi: true },
      { ad: 'Tarih', g: 900, sayi: true },
      { ad: 'Kaynak', g: 660 },
    ];
    out.push(altBaslik('Emsal karşılaştırma tablosu'));
    out.push(tablo(S1, satirlar.map((s, i) => {
      // Bölünmez boşluk: dar hücrede satır "Kat: 6 ·" / "Yaş: 16" diye kırılsın, etiket değerinden ayrılmasın
      const katYas = [metin(s.kat, 40) && `Kat: ${metin(s.kat, 40)}`, metin(s.yas, 40) && `Yaş: ${metin(s.yas, 40)}`].filter(Boolean).join(' · ');
      return [
        { t: metin(s.no, 6) || String(i + 1) },
        { t: metin(s.adres), ikincil: metin(s.not) },
        { t: metin(s.nitelik, 120), ikincil: katYas },
        { t: birimsiz(s.alan) },
        { t: birimsiz(s.fiyat) },
        { t: birimsiz(s.birimFiyat) },
        { t: metin(s.duzeltmeYuzde, 20) },
        { t: birimsiz(s.duzeltilmisBirim), kalin: true },
        { t: metin(s.tarih, 40) },
        { t: metin(s.kaynak, 20) },
      ];
    })));

    // 2) Düzeltme oranları — yalnız en az bir satırda düzeltme yapılmışsa
    const duzeltmeVar = satirlar.some((s) => FAKTORLER.some(([k]) => metin(nesne(s.duzeltmeler)[k], 20)));
    if (duzeltmeVar) {
      const S2 = [
        { ad: 'No', g: 360, sayi: true },
        { ad: 'Emsal', g: 3346, esnek: true, enAz: 1600 },
        ...FAKTORLER.map(([, ad]) => ({ ad, g: 760, sag: true, sayi: true })),
        { ad: 'Toplam', g: 760, sag: true, sayi: true },
      ];
      out.push(bosluk());
      out.push(altBaslik('Düzeltme oranları (%)'));
      out.push(tablo(S2, satirlar.map((s, i) => [
        { t: metin(s.no, 6) || String(i + 1) },
        { t: metin(s.adres) || metin(s.nitelik, 120) },
        ...FAKTORLER.map(([k]) => ({ t: metin(nesne(s.duzeltmeler)[k], 20) })),
        { t: metin(s.duzeltmeYuzde, 20), kalin: true },
      ])));
    }

    // 3) Değer özeti
    const satir = (k, v) => (metin(v) ? [k, metin(v)] : null);
    const ortMed = [metin(ozet.ortalama, 60), metin(ozet.medyan, 60)];
    const kv = [
      satir('Hesaba katılan emsal sayısı', ozet.emsalSayisi),
      metin(ozet.enDusuk) && metin(ozet.enYuksek)
        ? ['Düzeltilmiş birim değer aralığı', `${metin(ozet.enDusuk, 60)} – ${metin(ozet.enYuksek, 60)}`] : null,
      ortMed[0] ? ['Ortalama / medyan', ortMed.filter(Boolean).join(' / ')] : null,
      satir('Değişim katsayısı', ozet.degisimKatsayisi),
      metin(ozet.onerilenBirim)
        ? ['Kabul edilen birim değer', metin(ozet.onerilenBirim, 60) + (metin(ozet.yontemAdi, 30) ? ` (${metin(ozet.yontemAdi, 30)})` : '')] : null,
      satir('Konu taşınmaz alanı', ozet.konuAlan),
      satir('Hesaplanan değer', ozet.hesaplananDeger),
      metin(ozet.tahminiDeger)
        ? ['Tahmini değer', metin(ozet.tahminiDeger, 60) + (metin(ozet.yuvarlama, 30) ? ` (${metin(ozet.yuvarlama, 30)}’ye yuvarlanmış)` : '')] : null,
      satir('Yazıyla', ozet.tahminiDegerYazi),
    ].filter(Boolean);
    out.push(bosluk());
    out.push(altBaslik('Değer özeti'));
    const gecerliSayi = parseInt(metin(ozet.emsalSayisi, 6), 10) || 0;
    if (gecerliSayi > 0 || metin(ozet.tahminiDeger)) out.push(y.kvTable(kv));
    else out.push(y.p('Alanı ve fiyatı girilmiş geçerli emsal bulunmadığından birim değer hesaplanmamıştır.', { italic: true, color: '808080' }));

    // 4) Değer paragrafı (tarayıcıda hesaplanan sayılarla kurulmuş hazır metin)
    const paragraf = metin(veri.paragraf, 3000);
    if (paragraf) {
      out.push(bosluk());
      out.push(y.p(paragraf));
    }
    return out;
  },
};
