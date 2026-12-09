/**
 * Web Tapu dışındaki biçimlerin (UYAP icra sorgusu, TOKİ ve VGM kurum
 * raporları) ortak okuma yardımcıları.
 *
 *   ifadeleriBul / bolge : bölüm başlıklarını (UYAP'ta sayım satırlarını da)
 *       sayfa sırasıyla bulur; bir başlığın bölgesi altından bir sonraki
 *       başlığın üstüne kadardır (tablo.js tabloBul'un "bölge" girdisi).
 *   etiketDegerOku : "Etiket : değer" blokları. Bu biçimlerde tapu kaydı bir
 *       tablo değil, iki üç sütunlu etiket / iki nokta / değer dizisidir; çizgi
 *       ya hiç yoktur (UYAP, TOKİ) ya da yalnızca satır çizgisidir (VGM). Değer,
 *       etiketin sağında, aynı satır bandında ve sağdaki bir sonraki etikete
 *       kadar olan öğelerdir. Jasper değer alanını etiketten 1-2 pt kaydırabilir
 *       (UYAP'ta "Bağ.Böl. Nitelik" değeri): satır, sütundaki EN YAKIN etiketle
 *       eşlenir. İki satıra bölünmüş etiketler ("Ana Taşınmazın / Niteliği")
 *       alt alta iki öğe olarak tanınır.
 *   değer normalleştiriciler: ASCII yazımlar (Serh, Musterek, BagimsizBolum),
 *       gg/aa/yyyy tarih, ondalıklı pay ("21.000 / 128.000"), ondalıklı borç
 *       ("20000000.00000"), Türkçe sayı ("4.677,06"). Çıktı biçimleri Web
 *       Tapu ile aynıdır (tarih gg-aa-yyyy, pay 1/1, borç "1200000.00 TL").
 */
import { anahtar, bosluk, kutu, ogeKutusu, tireBos, bankaSayi } from './ortak.js';
import {
  metinSatirlari, hucreMetni, ortaX, ortaY, tabloBul, tabloKur, yatayHatlar, sutunBul, baslikSatiriMi,
} from './tablo.js';

export const sayfaBul = (sayfalar, no) => sayfalar.find((s) => s.no === no);

// ---------------------------------------------------------------------------
// Başlıklar ve bölgeler
// ---------------------------------------------------------------------------
/**
 * Hedef ifadeleri (bölüm başlığı, sayım satırı) bulur. Bir metin satırında art
 * arda gelen öğelerin birleşik anahtarı hedefle tam eşleşmeli ('^' ile
 * başlayan hedefte: hedefle başlamalı). Başlık tek öğe de olabilir, kelime
 * kelime ayrı öğeler de (üreticiye göre).
 * @param {Array} sayfalar
 * @param {Object<string, string[]>} hedefler  { ad: ['ANAHTAR', '^ÖNEK'] }
 * @param {{ buyukHarf?: boolean }} [secenek]  buyukHarf: yalnızca BÜYÜK harfle yazılmış
 *        ifade (TOKİ'nin "HİSSE BİLGİSİ" bölüm başlığı, "Hisse Bilgisi" sütun başlığı değil)
 * @returns {Array<{ ad, sayfa, ogeler, ust, alt, x0, x1, metin }>} sayfa ve y sırasıyla
 */
export function ifadeleriBul(sayfalar, hedefler, { buyukHarf = false } = {}) {
  const liste = [];
  for (const [ad, kaliplar] of Object.entries(hedefler)) {
    for (const k of kaliplar) liste.push({ ad, k: k.replace(/^\^/, ''), onek: k.startsWith('^') });
  }
  const bulunan = [];
  for (const s of sayfalar) {
    for (const satir of metinSatirlari([...(s.ustBilgi || []), ...s.ogeler])) {
      const o = satir.ogeler;
      for (let i = 0; i < o.length; i++) {
        let birikim = '';
        let eslesme = null;
        for (let j = i; j < Math.min(o.length, i + 10); j++) {
          birikim += anahtar(o[j].str);
          const h = liste.find((x) => (x.onek ? birikim.startsWith(x.k) : birikim === x.k));
          if (h) { eslesme = { h, son: j }; if (!h.onek) break; }
          if (!liste.some((x) => x.k.startsWith(birikim) || (x.onek && birikim.startsWith(x.k)))) break;
        }
        if (!eslesme) continue;
        // Önek eşleşmesinde (sayım satırı) satırın kalanı da ifadeye dahildir
        const ogeler = eslesme.h.onek ? o.slice(i) : o.slice(i, eslesme.son + 1);
        if (buyukHarf && ogeler.some((x) => x.str !== x.str.toLocaleUpperCase('tr'))) continue;
        bulunan.push({
          ad: eslesme.h.ad, sayfa: s.no, ogeler,
          ust: Math.min(...ogeler.map((x) => x.y)), alt: Math.max(...ogeler.map((x) => x.y + x.h)),
          x0: Math.min(...ogeler.map((x) => x.x)), x1: Math.max(...ogeler.map((x) => x.x + x.w)),
          metin: bosluk(ogeler.map((x) => x.str).join(' ')),
        });
        i = eslesme.h.onek ? o.length : eslesme.son;
      }
    }
  }
  return bulunan.sort((a, b) => a.sayfa - b.sayfa || a.ust - b.ust || a.x0 - b.x0);
}

/**
 * Bir başlığın bölgesi: başlığın altından listedeki bir sonraki başlığın
 * üstüne kadar, sayfa sayfa. Son başlığın bölgesi belge sonuna kadar sürer.
 */
export function bolge(sayfalar, basliklar, ad) {
  const i = basliklar.findIndex((b) => b.ad === ad);
  if (i < 0) return null;
  const b = basliklar[i];
  const son = basliklar[i + 1] || null;
  const parcalar = [];
  for (const s of sayfalar) {
    if (s.no < b.sayfa) continue;
    if (son && s.no > son.sayfa) break;
    const y0 = s.no === b.sayfa ? b.alt : 0;
    const y1 = son && s.no === son.sayfa ? son.ust - 0.5 : s.yukseklik;
    if (y1 > y0) parcalar.push({ sayfa: s.no, y0, y1 });
  }
  return parcalar.length ? parcalar : null;
}

/** Bölge parçalarındaki gövde öğeleri (sayfa numarasıyla). */
export function bolgeOgeleri(sayfalar, parcalar) {
  const out = [];
  for (const p of parcalar || []) {
    const s = sayfaBul(sayfalar, p.sayfa);
    if (!s) continue;
    for (const o of s.ogeler) if (ortaY(o) >= p.y0 && ortaY(o) <= p.y1) out.push({ ...o, s: p.sayfa });
  }
  return out;
}

// ---------------------------------------------------------------------------
// "Etiket : değer" blokları
// ---------------------------------------------------------------------------
const ikiNoktaMi = (o) => /^[:：]+$/.test(o.str.trim());

/**
 * @param {Array} sayfalar
 * @param {Array} parcalar  bölge [{ sayfa, y0, y1 }]
 * @param {Array} alanlar   [[alan | null, [etiket yazımları]]] — alanı null olan
 *        etiket tanınır (değer okunmaz) ama komşusunun değerine karışmaz
 * @returns {{ degerler: Object<string,string>, kaynak: Object<string, Kutu[]> }}
 */
export function etiketDegerOku(sayfalar, parcalar, alanlar) {
  const hedef = new Map();
  for (const [alan, yazimlar] of alanlar) for (const e of [].concat(yazimlar)) hedef.set(anahtar(e), alan);
  const degerler = {};
  const kaynak = {};
  for (const p of parcalar || []) {
    const s = sayfaBul(sayfalar, p.sayfa);
    if (!s) continue;
    const ogeler = s.ogeler.filter((o) => ortaY(o) >= p.y0 && ortaY(o) <= p.y1);
    const etiketler = etiketleriBul(ogeler, hedef);
    if (!etiketler.length) continue;
    // Her etiketin sağ sınırı: aynı satır bandında sağındaki ilk etiket
    for (const e of etiketler) {
      const sagdakiler = etiketler.filter((f) => f !== e && f.x0 > e.x1 - 1 && f.ust < e.alt + 1 && f.alt > e.ust - 1);
      e.sinir = sagdakiler.length ? Math.min(...sagdakiler.map((f) => f.x0)) : Infinity;
      e.degerOgeleri = e.satirIci ? [e.satirIci] : [];
    }
    const etiketOgesi = new Set(etiketler.flatMap((e) => e.ogeler));
    for (const o of ogeler) {
      if (etiketOgesi.has(o) || ikiNoktaMi(o)) continue;
      const cx = ortaX(o), cy = ortaY(o);
      const tol = Math.max(3, 0.6 * (o.boyut || o.h));
      const adaylar = etiketler.filter((e) => !e.satirIci && e.x1 <= o.x + 1.5 && cx < e.sinir
        && cy >= e.ust - tol && cy <= e.alt + tol);
      if (!adaylar.length) continue;
      adaylar.sort((a, b) => Math.abs(cy - a.cy) - Math.abs(cy - b.cy) || b.x1 - a.x1);
      adaylar[0].degerOgeleri.push(o);
    }
    for (const e of etiketler) {
      if (!e.alan || e.alan in degerler) continue;
      if (!e.satirIci) e.degerOgeleri = degerKosusu(e.degerOgeleri);
      const deger = e.degerOgeleri.length
        ? bosluk(hucreMetni(e.degerOgeleri).replace(/^\s*[:：]\s*/, '')) : '';
      degerler[e.alan] = deger;
      const kutu = ogeKutusu(p.sayfa, e.degerOgeleri.length ? e.degerOgeleri : e.ogeler);
      if (kutu) kaynak[e.alan] = [kutu];
    }
  }
  return { degerler, kaynak };
}

// Değer, etikete en yakın (en soldaki) öğeden başlayan bitişik koşudur: aynı
// satır bandına düşen ama uzaktaki metin (UYAP'ta ortadaki "T.C.", sağdaki
// kırmızı uyarı) değere karışmaz. Alt satıra kaydırılmış değer, ilk satırla
// aynı x'ten başlıyorsa devam sayılır.
function degerKosusu(ogeler) {
  if (!ogeler.length) return [];
  const satirlar = metinSatirlari(ogeler);
  const enSol = ogeler.reduce((a, b) => (b.x < a.x ? b : a));
  const ilk = satirlar.findIndex((s) => s.ogeler.includes(enSol));
  const out = [];
  const kosu = (o, bas) => {
    out.push(o[bas]);
    for (let j = bas + 1; j < o.length; j++) {
      if (o[j].x - (o[j - 1].x + o[j - 1].w) > Math.max(20, 3 * (o[j].boyut || 8))) break;
      out.push(o[j]);
    }
  };
  kosu(satirlar[ilk].ogeler, 0);
  for (const yon of [-1, 1]) {
    for (let i = ilk + yon, onceki = satirlar[ilk]; i >= 0 && i < satirlar.length; i += yon) {
      const s = satirlar[i];
      const bas = s.ogeler.findIndex((o) => Math.abs(o.x - enSol.x) <= 3);
      const ara = yon > 0 ? s.ust - onceki.alt : onceki.ust - s.alt;
      if (bas < 0 || ara > 0.8 * (onceki.alt - onceki.ust)) break;
      kosu(s.ogeler, bas);
      onceki = s;
    }
  }
  return out;
}

// Etiket öğelerini bulur: aynı satırda art arda öğeler, alt alta iki öğe
// (iki satıra bölünmüş etiket) ya da "Etiket : değer" tek öğesi.
function etiketleriBul(ogeler, hedef) {
  const satirlar = metinSatirlari(ogeler);
  const kullanilan = new Set();
  const etiketler = [];
  const onekMi = (k) => [...hedef.keys()].some((h) => h.startsWith(k));
  const ekle = (alan, liste, satirIci = null) => {
    for (const o of liste) kullanilan.add(o);
    const ust = Math.min(...liste.map((o) => o.y));
    const alt = Math.max(...liste.map((o) => o.y + o.h));
    etiketler.push({
      alan, ogeler: liste, satirIci, ust, alt, cy: (ust + alt) / 2,
      x0: Math.min(...liste.map((o) => o.x)), x1: Math.max(...liste.map((o) => o.x + o.w)),
    });
  };
  satirlar.forEach((satir) => {
    const o = satir.ogeler;
    for (let i = 0; i < o.length; i++) {
      if (kullanilan.has(o[i])) continue;
      // (a) aynı satırda art arda öğeler
      let birikim = '';
      let enUzun = null;
      for (let j = i; j < Math.min(o.length, i + 5); j++) {
        if (j > i && o[j].x - (o[j - 1].x + o[j - 1].w) > 2.5 * (o[j].boyut || 8)) break;
        birikim += anahtar(o[j].str);
        if (hedef.has(birikim)) enUzun = j;
        if (!onekMi(birikim)) break;
      }
      // (b) alt alta iki öğe: "Ana Taşınmazın" + "Niteliği". Alt satır, aradaki
      // komşu sütunun satırıyla aynı metin satırına düşmeyebilir; bütün öğelerde aranır.
      let alttaki = null;
      const a = ogeler.find((x) => x !== o[i] && !kullanilan.has(x) && Math.abs(x.x - o[i].x) <= 2.5
        && x.y > o[i].y && x.y - (o[i].y + o[i].h) < 0.8 * o[i].h);
      if (a && hedef.has(anahtar(o[i].str) + anahtar(a.str))) alttaki = a;
      if (alttaki && (enUzun === null || enUzun === i)) {
        ekle(hedef.get(anahtar(o[i].str) + anahtar(alttaki.str)), [o[i], alttaki]);
        continue;
      }
      if (enUzun !== null) {
        ekle(hedef.get(anahtarlar(o, i, enUzun)), o.slice(i, enUzun + 1));
        i = enUzun;
        continue;
      }
      // (c) "Zemin Tipi : AnaTasinmaz" tek öğede
      const m = o[i].str.match(/^(.+?)\s*[:：]\s*(.*)$/);
      if (m && hedef.has(anahtar(m[1]))) {
        const deger = m[2].trim();
        const pay = deger ? { ...o[i], str: deger, x: o[i].x + o[i].w * (1 - deger.length / o[i].str.length), w: o[i].w * (deger.length / o[i].str.length) } : null;
        ekle(hedef.get(anahtar(m[1])), [o[i]], pay);
      }
    }
  });
  return etiketler;
}

const anahtarlar = (o, i, j) => o.slice(i, j + 1).map((x) => anahtar(x.str)).join('');

// ---------------------------------------------------------------------------
// Tablolar
// ---------------------------------------------------------------------------
/**
 * Bir bölgedeki başlıklı tabloyu okur (tablo.js: sütunlar başlık bandını kesen
 * dikey çizgilerden, satırlar yatay çizgilerden; sayfa başında tekrar eden
 * başlık satırı atlanır).
 * @returns {null | { sutunlar, parcalar, baslik, satirlar }}
 */
export function tabloOku(sayfalar, parcalar, tanimlar, capa, capaMi) {
  const t = parcalar && tabloBul(sayfalar, parcalar, tanimlar);
  if (!t) return null;
  const satirlar = tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa, capaMi });
  return { ...t, satirlar };
}

/**
 * Satırları çizilmiş tablo: her yatay çizgi bandı bir satırdır (çapa sütunu
 * aranmaz). Word'den gelen VGM tablosunda ad hücresi iki satıra kaydığı ve
 * hisseye bağlı şerh satırı sütun çizgisiz olduğu için çapayla bölme yanlış
 * satır üretirdi. Sayfa başında tekrar eden başlık satırı atlanır.
 * @returns {null | { sutunlar, parcalar, baslik, satirlar: [{ hucreler, ogeler, kaynak, metin }] }}
 */
export function bantliTabloOku(sayfalar, parcalar, tanimlar) {
  const t = parcalar && tabloBul(sayfalar, parcalar, tanimlar);
  if (!t) return null;
  const adlar = t.sutunlar.map((s) => s.ad ?? s.etiket);
  const satirlar = [];
  for (const p of t.parcalar) {
    const icerde = p.ogeler.filter((o) => ortaX(o) >= p.x0 - 2 && ortaX(o) <= p.x1 + 2);
    const ys = [p.y0, ...yatayHatlar(p.yatay || [], p.x0, p.x1, { y0: p.y0, y1: p.y1 }).filter((y) => y > p.y0 + 1 && y < p.y1 - 1), p.y1];
    for (let i = 0; i + 1 < ys.length; i++) {
      const bant = icerde.filter((o) => ortaY(o) >= ys[i] && ortaY(o) <= ys[i + 1]);
      if (!bant.length) continue;
      const ogeler = {};
      for (const o of bant) {
        const s = sutunBul(t.sutunlar, o);
        if (s) (ogeler[s.ad ?? s.etiket] ||= []).push({ ...o, s: p.sayfa });
      }
      const hucreler = {};
      for (const ad of adlar) hucreler[ad] = hucreMetni(ogeler[ad]);
      if (baslikSatiriMi(t.sutunlar, hucreler)) continue;
      satirlar.push({
        hucreler, ogeler, metin: hucreMetni(bant),
        kaynak: [kutu(p.sayfa, p.x0, ys[i], p.x1 - p.x0, ys[i + 1] - ys[i])],
      });
    }
  }
  return { ...t, satirlar };
}

export const hamSatir = (sutunlar, h) => sutunlar.map((c) => h[c.ad ?? c.etiket] || '').join(' | ');

/** Bir tablo satırının bütün öğeleri (sütunlardan bağımsız, sayfa numarasıyla). */
export const satirOgeleri = (r) => Object.values(r.ogeler || {}).flat();

// ---------------------------------------------------------------------------
// Değer normalleştiriciler
// ---------------------------------------------------------------------------
// Sistemin ASCII yazdığı değerler (enum adları) → okunur Türkçe
const ASCII = new Map(Object.entries({
  SERH: 'Şerh', MUSTEREK: 'Müşterek', ISTIRAK: 'İştirak', IRTIFAK: 'İrtifak',
  BAGIMSIZBOLUM: 'Bağımsız Bölüm', ANATASINMAZ: 'Ana Taşınmaz', KATIRTIFAKI: 'Kat İrtifakı',
  KATMULKIYETI: 'Kat Mülkiyeti', IPOTEK: 'İpotek', BOSREHIN: 'Boş Rehin', TEMINATIPOTEGI: 'Teminat İpoteği',
  DIGERKREDI: 'Diğer Kredi', ELBIRLIGI: 'Elbirliği', PAYLIMULKIYET: 'Paylı Mülkiyet',
}));

/**
 * Tek sözcüklük ASCII değerleri düzeltir: "Serh" → "Şerh", "Musterek" →
 * "Müşterek", "BagimsizBolum" → "Bağımsız Bölüm". Başka metne dokunmaz.
 */
export function asciiDuzelt(s) {
  const t = bosluk(s);
  if (!t || /\s/.test(t)) return t;
  return ASCII.get(t.toUpperCase().replace(/[^A-Z]/g, '')) || t;
}

/** "24/12/2024", "24.12.2024", "2024-12-24" → "24-12-2024"; eşleşmezse ''. */
export function tarihTire(s) {
  const t = bosluk(s);
  let m = t.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3]}`;
  m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// .NET'in boş tarihleri (DateTime.MinValue, süresiz bitiş) değer sayılmaz
export const bosTarihMi = (t) => /^(01-01-0001|01-01-1900|01-01-3000)$/.test(t);

/** "09/06/2023 - 11616" → { tarih: '09-06-2023', yevmiye: '11616' } */
export function tarihYevmiye(s) {
  const t = bosluk(s);
  const m = t.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})(?:\s*[-/]\s*(\d+))?/);
  if (!m) return { tarih: '', yevmiye: ((t.match(/\b\d+\b/) || [''])[0]) };
  const tarih = tarihTire(m[1]);
  return { tarih: bosTarihMi(tarih) ? '' : tarih, yevmiye: m[2] || '' };
}

/** "Satış-30/11/2022-28029", "Satış - 16/01/2024-3554" → { sebep, tarih, yevmiye } */
export function sebepTarihYevmiye(s) {
  const t = bosluk(s);
  const m = t.match(/^(.*?)\s*-?\s*(\d{1,2}[./]\d{1,2}[./]\d{4})\s*(?:-\s*(\d*))?\s*$/);
  if (!m) return { sebep: tireBos(t), tarih: '', yevmiye: '' };
  return { sebep: m[1].replace(/\s*-\s*$/, '').trim(), tarih: tarihTire(m[2]), yevmiye: m[3] || '' };
}

/** Pay: "21.000 / 128.000" → "21/128", "1 / 1" → "1/1"; ayrıştırılamazsa olduğu gibi. */
export function payKesir(s) {
  const t = bosluk(s);
  const m = t.match(/^([\d.,]+)\s*\/\s*([\d.,]+)$/);
  if (!m) return tireBos(t);
  return `${bankaSayi(m[1].replace(/,/g, '.'))}/${bankaSayi(m[2].replace(/,/g, '.'))}`;
}

/**
 * Türkçe yazılmış sayı → noktalı ondalık: "4.677,06" → "4677.06", "516,70" →
 * "516.70", "539 m2" → "539", "1.250.000" → "1250000". Sayı değilse metin
 * olduğu gibi kalır ("-" boş sayılır).
 */
export function trSayi(s) {
  const t = bosluk(s).replace(/\s*m\s*[²2]\s*$/i, '');
  if (!/^[\d.,]+$/.test(t)) return t ? tireBos(t) : '';
  if (t.includes(',')) return t.replace(/\./g, '').replace(',', '.');
  // Yalnızca nokta: binlik ayırıcı mı ondalık mı? Üç haneli gruplar binliktir.
  return /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
}

/**
 * Borç/miktar → "20000000.00 TL": "20000000.00000", "5000000 TL",
 * "1.250.000,50 TL" hepsi aynı biçime. Sayı yoksa metin olduğu gibi.
 */
export function borcTL(s) {
  const t = bosluk(s).replace(/\s*(TL|TRY)\.?$/i, '');
  if (!t) return '';
  if (!/^[\d.,]+$/.test(t)) return bosluk(s);
  let n;
  if (t.includes(',')) n = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) n = t.replace(/\./g, '');
  else n = t;
  const [tam, kesir = ''] = n.split('.');
  return `${tam}.${(kesir + '00').slice(0, 2)} TL`;
}

/** "ANTALYA / ALANYA" → "ANTALYA/ALANYA"; "- / 11+ÇATI / - / 103" → "/11+ÇATI//103" */
export function bolu(s) {
  const t = bosluk(s);
  if (!t) return '';
  return t.split(/\s*\/\s*/).map((p) => tireBos(p)).join('/');
}
