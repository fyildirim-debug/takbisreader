/**
 * Çok kayıtlı PDF: tek dosyada birden çok tapu kaydı.
 *
 * Kurumlar ve belediyeler Web Tapu çıktılarını tek PDF'te birleştirir (14 kayıt,
 * 28 sayfa); TOKİ'nin kurum raporu her taşınmazı yeni sayfada başlatır; VGM'nin
 * şartname ekinde aynı sayfada iki kayıt alt alta durur. Birleştirilmiş bir
 * dosyada BİÇİMLER de karışık olabilir (Garanti raporunun arkasına eklenmiş bir
 * UYAP sorgusu). Eskiden yalnızca ilk kayıt okunuyor, kalanlar sessizce
 * kayboluyordu.
 *
 * Kayıt sınırı, BÜTÜN biçimlerin kayıt çapalarıdır (bicim.js KAYIT_CAPALARI: Web
 * Tapu'da "TAPU KAYIT BİLGİSİ", diğerlerinde "TAŞINMAZA AİT TAPU KAYDI"). Bir
 * kaydın başı, çapanın BAŞLIK BLOĞUNUN üstüdür: çapanın üstünde, arada tablo
 * kalmadan duran metin kayda aittir (Web Tapu'da "Tapu Kaydı (…)" başlığı ve
 * "Kaydı Oluşturan", TOKİ'de kurum adı, VGM'de başlığın yanındaki gri not).
 * Önceki kaydın son tablosu ile bu blok arasındaki boşluğun ortası sınırdır;
 * ilk kayıt ya da üstünde tablo olmayan kayıt sayfa başından başlar.
 *
 * Her kayıt için iki görünüm kurulur:
 *   belge : ALT BELGE — kaydın sayfaları, yalnızca kayda ait öğeler, çizgiler ve
 *           dolgularla. Sayfa numaraları ÖZGÜNDÜR: kaynak kutuları bütün PDF'e
 *           göredir (kaynak paneli tek PDF'i açar). Biçim ayrıştırıcısına tek
 *           kayıtlı bir belge gibi verilir.
 *   algi  : kaydın dokunduğu sayfaların TAMAMI. Biçim bununla algılanır: imza
 *           çoğu zaman kaydın dışında, sayfanın başında ya da altlığındadır
 *           (TOKİ'nin "Takbis Sorgu Zamanı"). Birleştirilmiş PDF'te farklı
 *           biçimler aynı sayfayı paylaşmaz: her belge yeni sayfada başlar.
 */
import { izgaralar } from './tablo.js';
import { ifadeleriBul } from './etiketli.js';
import { KAYIT_CAPALARI } from './bicim.js';

/**
 * Bir PDF'ten en çok bu kadar kayıt kurulur. Bilinen en büyük gerçek örnek
 * 626 sayfada 189 Web Tapu kaydıdır; arayüzün geçmişi de 200 belge tutar.
 * Fazlası okunmaz, kayıtların öz denetimi bunu söyler (kayit-siniri). Sınır,
 * sayfa başına onlarca çapa taşıyan bir PDF'in binlerce sonuç üretmesini de önler.
 */
export const KAYIT_SINIRI = 200;

const yarim = (o) => o.y + o.h / 2;

/**
 * @param {{ sayfalar: object[] }} belge   pdf katmanı biçiminde belge
 * @param {string[] | { kayitCapasi?: string[] }} [kaliplar]  kayıt çapaları (ya da bir biçim tanımı);
 *        verilmezse bütün biçimlerinki
 * @param {{ sinir?: number }} [secenek]
 * @returns {null | { kayitlar: Array<{ belge, algi, sayfaAraligi: [number, number] }>, toplam: number }}
 *          iki ya da daha çok kayıt yoksa null; toplam, sınırdan önceki kayıt sayısıdır
 */
export function kayitlaraBol(belge, kaliplar = KAYIT_CAPALARI, { sinir = KAYIT_SINIRI } = {}) {
  const liste = Array.isArray(kaliplar) ? kaliplar : (kaliplar?.kayitCapasi || []);
  const capalar = capalariBul(belge, liste);
  if (capalar.length < 2) return null;
  const izgaraOnbellek = new Map();
  const izg = (s) => {
    if (!izgaraOnbellek.has(s.no)) izgaraOnbellek.set(s.no, izgaralar(s.cizgiler));
    return izgaraOnbellek.get(s.no);
  };
  const baslar = capalar.map((c, i) => (i === 0 ? { sayfa: c.sayfa, y: 0 } : kayitBasi(belge, c, capalar[i - 1], izg)));
  const kayitlar = [];
  let toplam = 0;
  for (let i = 0; i < baslar.length; i++) {
    const alt = altBelge(belge, baslar[i], baslar[i + 1] || null, kayitlar.length < sinir);
    if (!alt) continue;
    toplam++;
    if (alt.belge) kayitlar.push(alt);
  }
  return toplam >= 2 ? { kayitlar, toplam } : null;
}

// Çapa: satırda art arda öğelerin birleşik anahtarı çapaya tam eşit
// ('=' öneki bicim.js yazımıdır, burada hep tam eşleşme aranır).
function capalariBul(belge, kaliplar) {
  if (!kaliplar.length) return [];
  const hedef = { capa: [...new Set(kaliplar.map((k) => k.replace(/^[=^]/, '')))] };
  return ifadeleriBul(belge.sayfalar, hedef);
}

/**
 * Kaydın başladığı yer { sayfa, y }. Çapanın üstündeki en yakın tablo (çapayı
 * içermeyen ızgara) ya da aynı sayfadaki önceki çapa sınırdır; ikisi de yoksa
 * kayıt sayfa başından başlar.
 */
function kayitBasi(belge, capa, onceki, izg) {
  const s = belge.sayfalar.find((x) => x.no === capa.sayfa);
  const T = capa.ust;
  const engeller = izg(s).filter((g) => g.y1 < T - 0.5).map((g) => g.y1);
  if (onceki && onceki.sayfa === capa.sayfa) engeller.push(onceki.alt);
  if (!engeller.length) return { sayfa: capa.sayfa, y: 0 };
  const ust = Math.max(...engeller);
  // Başlık bloğu: engel ile çapa arasında kalan metnin en üstü
  const blok = [...(s.ustBilgi || []), ...s.ogeler].filter((o) => yarim(o) > ust && o.y < T + 0.5).map((o) => o.y);
  const blokUstu = Math.min(T, ...blok);
  return { sayfa: capa.sayfa, y: Math.max(0, (ust + blokUstu) / 2) };
}

// [bas, son) aralığındaki sayfa parçalarından alt belge. kur=false: yalnızca
// kaydın içeriği olup olmadığına bakılır (sınırı aşan kayıtlar sayılır, kurulmaz).
function altBelge(belge, bas, son, kur = true) {
  const sayfalar = [];
  for (const s of belge.sayfalar) {
    if (s.no < bas.sayfa) continue;
    if (son && s.no > son.sayfa) break;
    const y0 = s.no === bas.sayfa ? bas.y : 0;
    const y1 = son && s.no === son.sayfa ? son.y : Infinity;
    if (y1 <= y0 + 0.5) continue;
    if (!kur) {
      if (s.ogeler.some((o) => yarim(o) >= y0 && yarim(o) < y1)) return { sayfaAraligi: null };
      continue;
    }
    sayfalar.push(y0 <= 0 && y1 === Infinity ? s : sayfaKes(s, y0, y1));
  }
  // İçeriksiz parça (yalnızca sayfa başlığı bandı) kayıt sayılmaz
  if (!sayfalar.some((s) => s.ogeler.length)) return null;
  const ilk = sayfalar[0].no;
  const sonNo = sayfalar[sayfalar.length - 1].no;
  return {
    belge: { sayfaSayisi: sayfalar.length, sayfalar },
    algi: { sayfaSayisi: sonNo - ilk + 1, sayfalar: belge.sayfalar.filter((s) => s.no >= ilk && s.no <= sonNo) },
    sayfaAraligi: [ilk, sonNo],
  };
}

// Sayfanın [y0, y1) bandı: öğeler orta noktalarına göre, çizgiler banda
// kırpılarak. Sayfa başlığı bandı (ustBilgi) sayfanın başında açık olan kayda aittir.
function sayfaKes(s, y0, y1) {
  const icinde = (y) => y >= y0 && y < y1;
  return {
    ...s,
    ogeler: s.ogeler.filter((o) => icinde(yarim(o))),
    ustBilgi: y0 <= 0 ? (s.ustBilgi || []) : [],
    gurultu: (s.gurultu || []).filter((o) => icinde(yarim(o))),
    cizgiler: {
      yatay: s.cizgiler.yatay.filter((c) => icinde(c.y)),
      dikey: s.cizgiler.dikey
        .filter((c) => c.y1 > y0 && c.y0 < y1)
        .map((c) => ({ ...c, y0: Math.max(c.y0, y0), y1: Math.min(c.y1, y1) })),
    },
    dolgular: (s.dolgular || []).filter((d) => icinde(d.y + d.h / 2)),
  };
}

/**
 * belgeOku sonucunu /api/parse sonuç satırlarına açar: çok kayıtlı PDF'in her
 * kaydı ayrı satırdır (dosyaAdi "… — kayıt i/n", kayit { sira, toplam,
 * sayfaAraligi, okunmayan? }); tek kayıtlı belge tek satırdır. dosyaSira,
 * satırın hangi yüklenen dosyadan geldiğini söyler (arayüz PDF'i bununla eşler).
 * okunmayan: kayıt sınırı yüzünden okunmayan kayıt sayısı (yalnızca varsa).
 */
export function sonucSatirlari(okunan, { dosyaAdi, dosyaSira }) {
  const kayitlar = okunan.kayitlar?.length > 1 ? okunan.kayitlar : null;
  const okunmayan = okunan.okunmayanKayit > 0 ? { okunmayan: okunan.okunmayanKayit } : {};
  return (kayitlar || [{ veri: okunan.veri }]).map((k, i) => ({
    dosyaAdi: kayitlar ? `${dosyaAdi} — kayıt ${i + 1}/${kayitlar.length}` : dosyaAdi,
    dosyaSira,
    ...(kayitlar ? { kayit: { sira: i + 1, toplam: kayitlar.length, sayfaAraligi: k.sayfaAraligi, ...okunmayan } } : {}),
    sayfaSayisi: okunan.sayfaSayisi,
    basarili: true,
    ...(okunan.uyari ? { uyari: okunan.uyari } : {}),
    veri: k.veri,
  }));
}

/**
 * Okuma kalitesi sayacı DOSYA başınadır (paneldeki "İşlenen PDF" ile aynı
 * birim): çok kayıtlı bir PDF'in kayıt durumları tek duruma indirilir. Hepsi
 * aynıysa o; aksi hâlde dosya kısmen okunmuştur. Biçimler farklıysa 'karisik'.
 * @param {Array<{ durum, uyariKodlari, bicim, sayfa, ocr }>} durumlar  okumaDurumu() çıktıları
 */
export function dosyaDurumu(durumlar) {
  if (durumlar.length === 1) return durumlar[0];
  const tekil = (dizi) => [...new Set(dizi)];
  const d = tekil(durumlar.map((x) => x.durum));
  const b = tekil(durumlar.map((x) => x.bicim));
  return {
    durum: d.length === 1 ? d[0] : 'kismi',
    bicim: b.length === 1 ? b[0] : 'karisik',
    uyariKodlari: tekil(durumlar.flatMap((x) => x.uyariKodlari || [])),
    sayfa: durumlar[0].sayfa,
    ocr: durumlar.some((x) => x.ocr),
  };
}
