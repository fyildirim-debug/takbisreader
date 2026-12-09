/**
 * Biçimden bağımsız tablo kurma.
 *
 * Girdi, pdf.js katmanının verdiği konumlu öğeler ve çizgilerdir; çıktı
 * satırlar ve sütun adlarıyla eşlenmiş hücre metinleridir. Kurallar:
 *
 *   - Sütun sınırları başlık satırını kesen dikey çizgilerden alınır; çizgi
 *     yoksa başlık etiketlerinin x aralıklarından (aradaki boşluğun ortası).
 *     Veri satırlarında iç çizgi olmasa da (Web Tapu ipotek özeti) başlığın
 *     sütunları geçerlidir.
 *   - Satır sınırları tablo genişliğine yayılan yatay çizgilerden alınır;
 *     çizgi yoksa satır çapası (kayıt başlatan hücre, örn. Ş/B/İ) ve dikey
 *     boşluk analizinden. Çapa hücre içinde dikey ortalı olabilir (bankada
 *     "Serh" ortada, açıklamanın ilk satırları çapanın ÜSTÜNDE kalır): satır,
 *     çapanın kendi metin satırından değil boşluk düzeninden kurulur.
 *   - Çapa hücresi boş satır önceki kaydın devamıdır: çok satırlı hücreler ve
 *     sayfa sınırında bölünen satırlar (k1'de bir Beyan 1. ve 2. sayfaya
 *     bölünmüş) böyle tek kayda birleşir. Başlık satırı tekrarı (ya da sayfa
 *     başında kalan başlık artığı) atlanır.
 *   - Hücre metni okuma sırasındadır; satır sonları boşlukla birleşir.
 *     Kod benzeri değerlerde (ada/parsel, blok/kat, pay/payda, tarih, yevmiye;
 *     sütun tanımında `kod: true`) satırın sonunda ya da başında YAPIŞIK duran
 *     ayraç ('/', '-') değerin bölündüğünü gösterir: satırlar boşluksuz birleşir.
 */
import { anahtar, bosluk, kutu, kutulariBirlestir } from './ortak.js';

const TOL = 2;

// ---------------------------------------------------------------------------
// Öğe yardımcıları
// ---------------------------------------------------------------------------
export const ortaX = (o) => o.x + o.w / 2;
export const ortaY = (o) => o.y + o.h / 2;

/** Öğeleri metin satırlarına (taban çizgisine göre) gruplar; yukarıdan aşağı. */
export function metinSatirlari(ogeler) {
  const sirali = ogeler.slice().sort((a, b) => ortaY(a) - ortaY(b) || a.x - b.x);
  const satirlar = [];
  for (const o of sirali) {
    const son = satirlar[satirlar.length - 1];
    // Aynı satır: dikey merkezler yazı boyunun ~yarısından yakın
    if (son && Math.abs(ortaY(o) - son.orta) <= Math.max(2, 0.45 * Math.min(o.boyut || 10, son.boyut))) {
      son.ogeler.push(o);
      son.orta = (son.orta * (son.ogeler.length - 1) + ortaY(o)) / son.ogeler.length;
      son.ust = Math.min(son.ust, o.y);
      son.alt = Math.max(son.alt, o.y + o.h);
    } else {
      satirlar.push({ ogeler: [o], orta: ortaY(o), ust: o.y, alt: o.y + o.h, boyut: o.boyut || 10 });
    }
  }
  for (const s of satirlar) s.ogeler.sort((a, b) => a.x - b.x);
  return satirlar;
}

/** Bir satırdaki öğeleri birleştirir: aralarında boşluk varsa tek boşlukla. */
function satirMetni(ogeler) {
  let metin = '';
  let sag = null;
  for (const o of ogeler) {
    if (sag !== null) {
      const ara = o.x - sag;
      // Bitişik öğeler (aynı kelimenin farklı yazı tipindeki parçaları) boşluksuz
      metin += ara > 0.12 * (o.boyut || 10) ? ' ' : '';
    }
    metin += o.str;
    sag = o.x + o.w;
  }
  return metin;
}

/**
 * Kod benzeri bir değerin iki parçasını birleştirir. Parçanın sonunda ya da
 * başında YAPIŞIK duran ayraç değerin satır sınırında bölündüğünü gösterir;
 * araya boşluk girmez ("A/ZEMİN/" + "/2" → "A/ZEMİN//2", "/" + "ZEMİN//2",
 * "2024-05-" + "06"). Kelimeden boşlukla ayrılmış tire alanlar arası ayraçtır
 * ("Ümraniye -" + "05-04-2017 10:38 -" + "13977"): boşluk kalır.
 */
export function kodBirlestir(a, b) {
  const x = bosluk(a), y = bosluk(b);
  if (!x || !y) return x || y;
  const bitisik = /\/$/.test(x) || /\S-$/.test(x) || /^\//.test(y) || /^-\S/.test(y);
  return bitisik ? x + y : `${x} ${y}`;
}

/**
 * Kod değerinde eğik çizgi çevresindeki boşluğu atar: pdf.js yan yana iki
 * koşuyu yazı tipinin genişliğine bağlı bir eşikle birleştirir ve aynı satırda
 * "/ ZEMİN//2" okuyabilir. Yalnızca ayraçlı kod alanları içindir (blok/kat/giriş,
 * ada/parsel, cilt/sayfa, pay/payda); serbest metne uygulanmaz.
 */
export const kodDuzelt = (s) => bosluk(s).replace(/\s*\/\s*/g, '/');

/** Hücre metni: okuma sırası (satırlar yukarıdan aşağı, satır içi soldan sağa). */
export function hucreMetni(ogeler, { kod = false } = {}) {
  if (!ogeler || !ogeler.length) return '';
  const satirlar = metinSatirlari(ogeler).map((s) => satirMetni(s.ogeler));
  return kod ? satirlar.reduce(kodBirlestir, '') : bosluk(satirlar.join(' '));
}

// ---------------------------------------------------------------------------
// Izgaralar (birbirine değen çizgi kümeleri)
// ---------------------------------------------------------------------------
/**
 * Çizgileri birbirine değen kümelere ayırır. En az bir yatay ve bir dikey
 * çizgi içeren küme bir ızgaradır (tablo/kutu). Başlık altı ayraçları gibi
 * tek başına duran çizgiler ızgara sayılmaz.
 */
export function izgaralar(cizgiler) {
  const { yatay, dikey } = cizgiler;
  const n = yatay.length + dikey.length;
  const ata = Array.from({ length: n }, (_, i) => i);
  const bul = (i) => {
    while (ata[i] !== i) { ata[i] = ata[ata[i]]; i = ata[i]; }
    return i;
  };
  // Dikey çizgiler bir kez x'e göre sıralanır; her yatay çizgi yalnızca kendi x aralığındaki
  // dikeylere bakar (ikili arama). Eskiden her yatay bütün dikeyleri geziyordu: yatay × dikey.
  // Birleştirme sırası değişse de kümeler (bağlı bileşenler) ve aşağıdaki çıktı sırası aynıdır.
  // x'i NaN olan dikey hiçbir yataya değmez; sıralamayı bozmasın diye baştan dışarıda kalır.
  const sira = [];
  for (let j = 0; j < dikey.length; j++) if (dikey[j].x === dikey[j].x) sira.push(j);
  sira.sort((p, q) => dikey[p].x - dikey[q].x);
  for (let i = 0; i < yatay.length; i++) {
    const h = yatay[i];
    const sol = h.x0 - TOL, sag = h.x1 + TOL;
    let a0 = 0, b0 = sira.length;               // x >= sol olan ilk dikey
    while (a0 < b0) {
      const m = (a0 + b0) >> 1;
      if (dikey[sira[m]].x >= sol) b0 = m; else a0 = m + 1;
    }
    for (let k = a0; k < sira.length && dikey[sira[k]].x <= sag; k++) {
      const j = sira[k];
      const d = dikey[j];
      if (h.y >= d.y0 - TOL && h.y <= d.y1 + TOL) {
        const a = bul(i), b = bul(yatay.length + j);
        if (a !== b) ata[a] = b;
      }
    }
  }
  const kumeler = new Map();
  for (let i = 0; i < n; i++) {
    const k = bul(i);
    if (!kumeler.has(k)) kumeler.set(k, { yatay: [], dikey: [] });
    if (i < yatay.length) kumeler.get(k).yatay.push(yatay[i]);
    else kumeler.get(k).dikey.push(dikey[i - yatay.length]);
  }
  const sonuc = [];
  for (const { yatay: ya, dikey: di } of kumeler.values()) {
    if (!ya.length || !di.length) continue;
    const x0 = Math.min(...ya.map((h) => h.x0), ...di.map((d) => d.x));
    const x1 = Math.max(...ya.map((h) => h.x1), ...di.map((d) => d.x));
    const y0 = Math.min(...ya.map((h) => h.y), ...di.map((d) => d.y0));
    const y1 = Math.max(...ya.map((h) => h.y), ...di.map((d) => d.y1));
    sonuc.push({ x0, x1, y0, y1, yatay: ya, dikey: di });
  }
  return sonuc.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** Verilen x aralığının en az `oran` kadarını kaplayan yatay hatların y'leri (sıralı, tekil). */
export function yatayHatlar(yatay, x0, x1, { oran = 0.5, y0 = -Infinity, y1 = Infinity } = {}) {
  const genislik = Math.max(1, x1 - x0);
  const ys = yatay
    .filter((h) => h.y >= y0 - 0.5 && h.y <= y1 + 0.5)
    .filter((h) => Math.min(h.x1, x1) - Math.max(h.x0, x0) >= genislik * oran)
    .map((h) => h.y)
    .sort((a, b) => a - b);
  const tekil = [];
  for (const y of ys) if (!tekil.length || y - tekil[tekil.length - 1] > 1) tekil.push(y);
  return tekil;
}

/** Bir y bandını kesen dikey çizgilerin x'leri (sıralı, tekil). */
export function dikeyHatlar(dikey, y0, y1, { x0 = -Infinity, x1 = Infinity } = {}) {
  const orta = (y0 + y1) / 2;
  const xs = dikey
    .filter((d) => d.y0 <= orta + 0.5 && d.y1 >= orta - 0.5 && d.x >= x0 - TOL && d.x <= x1 + TOL)
    .map((d) => d.x)
    .sort((a, b) => a - b);
  const tekil = [];
  for (const x of xs) if (!tekil.length || x - tekil[tekil.length - 1] > 1.5) tekil.push(x);
  return tekil;
}

/**
 * Izgaranın satır bantları ve her bandın hücreleri. Bant sınırı, ızgara
 * genişliğinin yarısından fazlasını kaplayan yatay hatlardır; hücre sınırı
 * bandı kesen dikey çizgilerdir (her bandın kendi sütun düzeni olabilir:
 * banka raporunda üst bilgi 3 sütun, tapu kaydı 4 sütundur).
 */
export function bantlar(izgara, ogeler = []) {
  const ys = yatayHatlar(izgara.yatay, izgara.x0, izgara.x1);
  const sonuc = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    if (y1 - y0 < 1.5) continue;
    const xs = dikeyHatlar(izgara.dikey, y0, y1, izgara);
    const hucreler = [];
    for (let j = 0; j + 1 < xs.length; j++) {
      if (xs[j + 1] - xs[j] < 1.5) continue;
      hucreler.push({ x0: xs[j], x1: xs[j + 1], y0, y1, ogeler: [] });
    }
    sonuc.push({ y0, y1, hucreler });
  }
  for (const o of ogeler) {
    const xo = ortaX(o), yo = ortaY(o);
    const b = sonuc.find((s) => yo >= s.y0 && yo <= s.y1);
    const h = b?.hucreler.find((c) => xo >= c.x0 && xo <= c.x1);
    if (h) h.ogeler.push(o);
  }
  for (const b of sonuc) for (const h of b.hucreler) h.metin = hucreMetni(h.ogeler);
  return sonuc;
}

/** Bir öğenin içinde bulunduğu ızgara (yoksa null). */
export function izgaraBul(izgaraListesi, o) {
  const xo = ortaX(o), yo = ortaY(o);
  return izgaraListesi.find((g) => xo >= g.x0 - 0.5 && xo <= g.x1 + 0.5 && yo >= g.y0 - 0.5 && yo <= g.y1 + 0.5) || null;
}

// ---------------------------------------------------------------------------
// Sütunlar
// ---------------------------------------------------------------------------
/**
 * Başlık bandından sütunları kurar.
 * @param {object} p
 * @param {Array} p.ogeler    başlık bandındaki öğeler
 * @param {Array} p.dikey     sayfanın dikey çizgileri
 * @param {number} p.y0       başlık bandı üstü
 * @param {number} p.y1       başlık bandı altı
 * @param {number} [p.x0]     tablo solu (çizgi yoksa)
 * @param {number} [p.x1]     tablo sağı (çizgi yoksa)
 * @param {Array} p.tanimlar  [{ ad, etiket }] — etiket eşleşmesi harf/rakam anahtarıyla
 * @returns {Array} [{ ad, etiket, x0, x1 }] (eşleşmeyen sütunun adı null)
 */
export function sutunlariKur({ ogeler, dikey = [], y0, y1, x0, x1, tanimlar }) {
  const xs = dikeyHatlar(dikey, y0, y1, { x0: x0 ?? -Infinity, x1: x1 ?? Infinity });
  let araliklar = [];
  if (xs.length >= 2) {
    for (let j = 0; j + 1 < xs.length; j++) {
      if (xs[j + 1] - xs[j] >= 1.5) araliklar.push([xs[j], xs[j + 1]]);
    }
  } else {
    araliklar = etiketAraliklari(ogeler, x0, x1);
  }
  const sutunlar = araliklar.map(([a, b]) => {
    const icindekiler = ogeler.filter((o) => ortaX(o) >= a && ortaX(o) <= b && ortaY(o) >= y0 && ortaY(o) <= y1);
    return { ad: null, etiket: hucreMetni(icindekiler), x0: a, x1: b };
  });
  etiketEsle(sutunlar, tanimlar);
  return sutunlar;
}

// Çizgisiz başlık: etiketleri x örtüşmesine göre kümeler (çok satırlı ortalı
// etiketlerin satırları üst üste biner), sınırları kümeler arası boşluğun
// ortasına koyar.
function etiketAraliklari(ogeler, x0, x1) {
  const sirali = ogeler.slice().sort((a, b) => a.x - b.x);
  const kumeler = [];
  for (const o of sirali) {
    const son = kumeler[kumeler.length - 1];
    if (son && o.x <= son.x1 + 1) {
      son.x1 = Math.max(son.x1, o.x + o.w);
    } else {
      kumeler.push({ x0: o.x, x1: o.x + o.w });
    }
  }
  if (!kumeler.length) return [];
  const sinirlar = [x0 ?? kumeler[0].x0 - 2];
  for (let i = 0; i + 1 < kumeler.length; i++) sinirlar.push((kumeler[i].x1 + kumeler[i + 1].x0) / 2);
  sinirlar.push(x1 ?? kumeler[kumeler.length - 1].x1 + 2);
  return sinirlar.slice(0, -1).map((a, i) => [a, sinirlar[i + 1]]);
}

// Sütun başlığını tanımlara eşler: önce tam anahtar, sonra "başlar ile" ve
// "içerir" (başlık sayfa sonunda bölünmüşse yalnızca ilk satırı vardır:
// "Hisse Pay/" → "Hisse Pay/Payda"). Eşleşen sütun tanımdaki tam etiketleri
// de taşır; sonraki sayfadaki başlık artığı ("Payda") bunlarla tanınır.
function etiketEsle(sutunlar, tanimlar) {
  const kalan = new Set(tanimlar.map((t, i) => i));
  const anahtarlar = tanimlar.map((t) => (Array.isArray(t.etiket) ? t.etiket : [t.etiket]).map(anahtar));
  const dene = (kosul) => {
    for (const s of sutunlar) {
      if (s.ad !== null) continue;
      const k = anahtar(s.etiket);
      if (!k) continue;
      for (const i of kalan) {
        if (anahtarlar[i].some((a) => kosul(k, a))) {
          s.ad = tanimlar[i].ad;
          s.tamEtiketler = anahtarlar[i];
          if (tanimlar[i].kod) s.kod = true;
          kalan.delete(i);
          break;
        }
      }
    }
  };
  dene((k, a) => k === a);
  dene((k, a) => a.startsWith(k) && k.length >= 3);
  dene((k, a) => k.startsWith(a) && a.length >= 3);
}

/**
 * Başlık tekrarı / başlık artığı mı: dolu her hücre kendi sütun etiketinin
 * (görülen ya da tanımdaki tam etiketin) parçası.
 */
export function baslikSatiriMi(sutunlar, metinler) {
  let dolu = 0;
  for (const s of sutunlar) {
    const m = anahtar(metinler[s.ad ?? s.etiket]);
    if (!m) continue;
    dolu++;
    const etiketler = [anahtar(s.etiket), ...(s.tamEtiketler || [])];
    if (!etiketler.some((e) => e.includes(m))) return false;
  }
  return dolu > 0;
}

// ---------------------------------------------------------------------------
// Satırlar
// ---------------------------------------------------------------------------
/**
 * Çizgisiz bölgede satırları çapa + dikey boşluk analizi ile kurar.
 * @returns {Array<[number, number]>} satır bantları [y0, y1]
 */
export function capayaGoreBol(ogeler, capaOgeleri, y0, y1) {
  const satirlar = metinSatirlari(ogeler);
  if (!satirlar.length) return [];
  const capalar = capaOgeleri.map(ortaY).sort((a, b) => a - b);
  if (capalar.length <= 1) return [[y0, y1]];

  // Ardışık metin satırları arasındaki boşluklar (hücre içinde dar, iki
  // kaydın arasında hücre dolgusu kadar geniş)
  const bosluklar = [];
  for (let i = 0; i + 1 < satirlar.length; i++) {
    bosluklar.push({ i, ara: satirlar[i + 1].ust - satirlar[i].alt, y: (satirlar[i].alt + satirlar[i + 1].ust) / 2 });
  }
  const sinirlar = [];
  for (let k = 0; k + 1 < capalar.length; k++) {
    const a = capalar[k], b = capalar[k + 1];
    // İki çapanın arasındaki en geniş boşluk satır sınırıdır. Çapalar üste
    // yaslıysa bu, ikinci çapanın hemen üstündeki boşluktur; ortalıysa
    // hücrelerin arasındaki dolgu boşluğudur. Eşitlikte ortaya en yakını.
    const adaylar = bosluklar.filter((g) => g.y > a && g.y < b);
    if (!adaylar.length) { sinirlar.push((a + b) / 2); continue; }
    const enBuyuk = Math.max(...adaylar.map((g) => g.ara));
    const esit = adaylar.filter((g) => g.ara >= enBuyuk - 0.6);
    const orta = (a + b) / 2;
    esit.sort((p, q) => Math.abs(p.y - orta) - Math.abs(q.y - orta));
    sinirlar.push(esit[0].y);
  }
  const ys = [y0, ...sinirlar, y1];
  return ys.slice(0, -1).map((y, i) => [y, ys[i + 1]]);
}

/**
 * Tablo parçalarından kayıtları kurar.
 * @param {object} p
 * @param {Array} p.parcalar  [{ sayfa, x0, x1, y0, y1, ogeler, yatay }] — tablonun
 *        sayfa sayfa veri bölgesi (başlığın altı); ogeler bölgeye göre süzülmüş olmalı
 * @param {Array} p.sutunlar  sutunlariKur çıktısı
 * @param {string} p.capa     kayıt başlatan sütunun adı
 * @param {Function} [p.capaMi]  (hücreMetni) → bool; varsayılan: dolu
 * @returns {Array} [{ hucreler: {ad: metin}, ogeler: {ad: [oge]}, kaynak: [Kutu], devamMi }]
 *   Sütunu `kod` işaretli hücrelerin satırları kodBirlestir ile birleşir.
 */
export function tabloKur({ parcalar, sutunlar, capa, capaMi = (m) => !!m }) {
  const kayitlar = [];
  let son = null;
  const adlar = sutunlar.map((s) => s.ad ?? s.etiket);
  const kodlu = new Set(sutunlar.filter((s) => s.kod).map((s) => s.ad ?? s.etiket));
  for (const p of parcalar) {
    for (const satir of parcaSatirlari(p, sutunlar, capa, capaMi)) {
      const metinler = {};
      for (const ad of adlar) metinler[ad] = hucreMetni(satir.hucreler[ad], { kod: kodlu.has(ad) });
      if (adlar.every((ad) => !metinler[ad])) continue;
      if (baslikSatiriMi(sutunlar, metinler)) continue;
      const k = kutu(p.sayfa, p.x0, satir.y0, p.x1 - p.x0, satir.y1 - satir.y0);
      if (capaMi(metinler[capa]) || !son) {
        son = { hucreler: { ...metinler }, ogeler: {}, kaynak: [k], devamMi: !capaMi(metinler[capa]) };
        for (const ad of adlar) son.ogeler[ad] = (satir.hucreler[ad] || []).map((o) => ({ ...o, s: p.sayfa }));
        kayitlar.push(son);
      } else {
        // Çapasız satır: önceki kaydın devamı (çok satırlı hücre ya da sayfa
        // sınırında bölünen satır) — hücre hücre sona eklenir.
        for (const ad of adlar) {
          if (metinler[ad]) {
            son.hucreler[ad] = kodlu.has(ad)
              ? kodBirlestir(son.hucreler[ad], metinler[ad])
              : bosluk(`${son.hucreler[ad] || ''} ${metinler[ad]}`);
          }
          son.ogeler[ad].push(...(satir.hucreler[ad] || []).map((o) => ({ ...o, s: p.sayfa })));
        }
        son.kaynak.push(k);
      }
    }
  }
  for (const k of kayitlar) k.kaynak = kutulariBirlestir(k.kaynak);
  return kayitlar;
}

// Bir parçanın satır bantları ve hücre öğeleri
function parcaSatirlari(p, sutunlar, capa, capaMi) {
  const capaSutun = sutunlar.find((s) => (s.ad ?? s.etiket) === capa);
  const icerde = p.ogeler.filter((o) => ortaY(o) >= p.y0 && ortaY(o) <= p.y1
    && ortaX(o) >= p.x0 - TOL && ortaX(o) <= p.x1 + TOL);
  const ys = yatayHatlar(p.yatay || [], p.x0, p.x1, { y0: p.y0, y1: p.y1 });
  let bantListesi = [];
  const sinirlar = [p.y0, ...ys.filter((y) => y > p.y0 + 1 && y < p.y1 - 1), p.y1];
  for (let i = 0; i + 1 < sinirlar.length; i++) bantListesi.push([sinirlar[i], sinirlar[i + 1]]);

  // Bir bantta birden çok çapa varsa (satır çizgisi yok) bant çapalarla bölünür
  const capaOgeleri = (y0, y1) => {
    if (!capaSutun) return [];
    const hucre = icerde.filter((o) => ortaY(o) >= y0 && ortaY(o) <= y1
      && ortaX(o) >= capaSutun.x0 && ortaX(o) <= capaSutun.x1);
    // Çapa hücresi birden çok satırsa her metin satırı ayrı çapa adayı;
    // yalnızca kayıt başlatan satırlar (capaMi) çapadır.
    return metinSatirlari(hucre).filter((s) => capaMi(hucreMetni(s.ogeler))).map((s) => s.ogeler[0]);
  };
  const yeni = [];
  for (const [y0, y1] of bantListesi) {
    const bantOgeleri = icerde.filter((o) => ortaY(o) >= y0 && ortaY(o) <= y1);
    if (!bantOgeleri.length) continue;
    const capalar = capaOgeleri(y0, y1);
    if (capalar.length > 1) yeni.push(...capayaGoreBol(bantOgeleri, capalar, y0, y1));
    else yeni.push([y0, y1]);
  }
  bantListesi = yeni;

  return bantListesi.map(([y0, y1]) => {
    const hucreler = {};
    for (const o of icerde) {
      const yo = ortaY(o);
      if (yo < y0 || yo > y1) continue;
      const s = sutunBul(sutunlar, o);
      if (!s) continue;
      const ad = s.ad ?? s.etiket;
      (hucreler[ad] ||= []).push(o);
    }
    return { y0, y1, hucreler };
  });
}

// ---------------------------------------------------------------------------
// Başlığıyla birlikte, sayfadan sayfaya taşan tablo
// ---------------------------------------------------------------------------
/**
 * Bir bölgede (sayfa sayfa dikey aralıklar) ilk sütun etiketiyle başlayan
 * tabloyu bulur ve tabloKur'a hazır veri parçalarını döndürür.
 *
 * Başlık bandı, ilk sütun etiketini çevreleyen yatay çizgilerdir; çizgi yoksa
 * etiketten başlayan sıkı metin satırları. Sütunlar bandı kesen dikey
 * çizgilerden (yoksa etiket aralıklarından) kurulur ve sonraki sayfalarda da
 * aynen kullanılır (başlık tekrar etmese bile). Her parçanın altı tablonun son
 * yatay çizgisidir: tablodan sonra gelen serbest metin (ör. son sayfadaki
 * doğrulama paragrafı) tabloya karışmaz.
 *
 * @param {Array} sayfalar  pdf katmanının sayfaları
 * @param {Array} bolge     [{ sayfa, y0, y1 }]
 * @param {Array} tanimlar  [{ ad, etiket }] — ilki tablonun ilk sütunu
 * @returns {null | { sutunlar, parcalar, baslik: { sayfa, y0, y1, metin } }}
 */
export function tabloBul(sayfalar, bolge, tanimlar) {
  if (!bolge || !bolge.length) return null;
  const sayfaBul = (no) => sayfalar.find((s) => s.no === no);
  const ilk = tanimlar[0].etiket;
  const ilkEtiket = anahtar(Array.isArray(ilk) ? ilk[0] : ilk);
  const etiketMi = (o) => {
    const k = anahtar(o.str);
    // Başlık sayfa sonunda bölünebilir: "(Hisse) Sistem" gibi ilk satır da kabul
    return k === ilkEtiket || (k.length >= 4 && ilkEtiket.startsWith(k)) || (k.length > ilkEtiket.length && k.startsWith(ilkEtiket) && ilkEtiket.length >= 4);
  };
  for (let pi = 0; pi < bolge.length; pi++) {
    const p = bolge[pi];
    const s = sayfaBul(p.sayfa);
    if (!s) continue;
    const ogeler = s.ogeler.filter((o) => ortaY(o) >= p.y0 && ortaY(o) <= p.y1);
    const etiket = ogeler.filter(etiketMi).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!etiket) continue;

    const cx = ortaX(etiket), cy = ortaY(etiket);
    const kapsayan = s.cizgiler.yatay.filter((h) => h.x0 - 1 <= cx && h.x1 + 1 >= cx);
    const ust = Math.max(p.y0, ...kapsayan.filter((h) => h.y <= cy).map((h) => h.y));
    const altlar = kapsayan.filter((h) => h.y > cy && h.y <= p.y1 + 0.5).map((h) => h.y);
    let alt = altlar.length ? Math.min(...altlar) : null;
    if (alt === null) {
      // Çizgisiz başlık: etiketten başlayan, aralarında boşluk olmayan satırlar
      const satirlar = metinSatirlari(ogeler.filter((o) => o.y >= etiket.y - 1));
      let k = 1;
      while (k < satirlar.length && satirlar[k].ust - satirlar[k - 1].alt < etiket.h * 0.5) k++;
      alt = Math.min(p.y1, satirlar[k] ? (satirlar[k - 1].alt + satirlar[k].ust) / 2 : satirlar[k - 1].alt + 1);
    }
    const baslikOgeleri = ogeler.filter((o) => ortaY(o) >= ust && ortaY(o) <= alt);
    const sutunlar = sutunlariKur({ ogeler: baslikOgeleri, dikey: s.cizgiler.dikey, y0: ust, y1: alt, tanimlar });
    if (!sutunlar.length) return null;
    const x0 = sutunlar[0].x0;
    const x1 = sutunlar[sutunlar.length - 1].x1;

    const parcalar = [];
    for (let pj = pi; pj < bolge.length; pj++) {
      const q = bolge[pj];
      const sq = sayfaBul(q.sayfa);
      if (!sq) continue;
      const y0 = pj === pi ? alt : q.y0;
      let y1 = q.y1;
      const hatlar = yatayHatlar(sq.cizgiler.yatay, x0, x1, { y0, y1, oran: 0.6 });
      if (hatlar.length) y1 = Math.min(y1, hatlar[hatlar.length - 1]);
      else if (sq.cizgiler.dikey.some((d) => d.x >= x0 - 2 && d.x <= x1 + 2 && d.y1 > y0 && d.y0 < y1)) continue;
      if (y1 - y0 < 2) continue;
      parcalar.push({
        sayfa: q.sayfa, x0, x1, y0, y1,
        ogeler: sq.ogeler.filter((o) => ortaY(o) >= y0 && ortaY(o) <= y1),
        yatay: sq.cizgiler.yatay,
      });
    }
    return {
      sutunlar,
      parcalar,
      baslik: { sayfa: p.sayfa, y0: ust, y1: alt, metin: sutunlar.map((c) => c.etiket).join(' | ') },
    };
  }
  return null;
}

/** Öğenin sütunu: merkezi içinde kalan sütun, yoksa en yakın sütun. */
export function sutunBul(sutunlar, o) {
  const xo = ortaX(o);
  let enIyi = null, enAz = Infinity;
  for (const s of sutunlar) {
    if (xo >= s.x0 && xo <= s.x1) return s;
    const uzak = xo < s.x0 ? s.x0 - xo : xo - s.x1;
    if (uzak < enAz) { enAz = uzak; enIyi = s; }
  }
  return enAz <= 6 ? enIyi : null;
}
