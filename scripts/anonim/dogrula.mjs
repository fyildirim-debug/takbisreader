/**
 * Anonim kopyanın denetimleri. Hepsi bugünkü okuma motoruna dayanır (pdf.js 6
 * ve belgeOku); eski metin hattı (pdf-parse) artık kullanılmaz.
 *
 *  SIZINTI  (a) Takma ad verilmiş hiçbir özgün kelime/numara/kod kopyanın
 *               metninde geçmez. Kopyanın metni üç yerden okunur:
 *                 - pdf.js 6 getTextContent öğeleri (okuma motorunun gördüğü),
 *                 - içerik akışındaki tek tek metin koşuları (her Tj/TJ),
 *                 - kopyanın okuma çıktısındaki (belgeOku → veri) bütün metin
 *                   değerleri: golden dosyası depoya bu çıktıdan girer.
 *               Belirteçlerin yanında harf ve rakam DİZİLERİ de aranır: yan
 *               yana iki koşu boşluksuz birleşirse ("4062391Diğer") numara tek
 *               başına belirteç olmaz ama yine de metindedir.
 *           (b) Kopya aynı sınıflandırmadan yeniden geçirildiğinde hassas
 *               konumlarda bulunan her değer, üretilmiş bir takma addır
 *               (kısa numaralar — ada, parsel, cilt, kısa yevmiye — bu yolla
 *               denetlenir; metin aramasıyla denetlenemezler).
 *  SADAKAT  Okuma motorunun özgün ve kopya üzerindeki okuması aynıdır:
 *           (a) YAPI: belgeOku çıktısı alan alan aynı — bölüm başına kayıt
 *               sayıları, tarih/tutar/tür/şablon alanları birebir, hassas
 *               alanlar eşlemeyle tutarlı, kaynak kutuları 1 pt içinde, biçim
 *               ve öz denetim sonucu aynı.
 *           (b) KONUM: pdf.js 6 katmanının (src/belge/pdf.js) sayfa yapısı
 *               aynı — her sayfada gövde / sayfa başlığı / gürültü öğelerinin
 *               her biri kopyada aynı yerde (x, taban çizgisi) ve aynı
 *               uzunlukta (pdf.js iki koşuyu farklı birleştirdiyse öğe grubu aynı
 *               aralığı kaplar: "birleşme farkı", sayılır ama sorun değildir);
 *               tablo çizgileri ve hücre dolguları aynı (logo/karekod yerine
 *               çizilen gri kutu hariç). Tabloyu bu çizgiler ve konumlar kurar;
 *               burada bir sapma, bugün sonuç değiştirmese de motorun bir
 *               sonraki sürümünde değiştirebilir.
 *  GÖRÜNÜM  pdf.js 6 getTextContent öğelerinin ham örtüşme oranı (sayı, konum,
 *           uzunluk ve genişlik): bilgi + alt sınır.
 */
import { ust } from './sozluk.mjs';
import { TakmaAd, belirtecler } from './takma-ad.mjs';
import { genelEsle, anonimlestir, ADA_PARSEL_RE, KONUM_NO_RE } from './siniflandir.mjs';
import { pdfOku, ogeleriOku } from './oku.mjs';
import { GORSEL_YERINE_GRI } from './yaz.mjs';
import { pdfOku as motorSayfalari } from '../../src/belge/pdf.js';

// ---------------------------------------------------------------------------
// SIZINTI
// ---------------------------------------------------------------------------
// Okuma çıktısının BELGEDEN gelen bölümleri. biçim adı, öz denetim iletileri ve
// sayfa ölçüleri kodun ürettiği sabit metinlerdir ("Garanti BBVA TAKBİS raporu"):
// takma ad verilmiş bir kelimeyle tesadüfen örtüşmeleri sızıntı değildir.
const BELGE_BOLUMLERI = [
  'ustBilgi', 'tapuKayit', 'tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan', 'ipotekler', 'eklentiler', 'hamMetin',
];

/**
 * belgeOku çıktısının bütün kayıtlarının verisi: çok kayıtlı PDF'te (birleştirilmiş
 * Web Tapu, TOKİ/VGM kurum raporu) her kayıt `kayitlar[i].veri`dir, `veri` yalnızca
 * ilki. Denetimler hepsine bakar; yoksa ikinci ve sonraki kayıtların sızıntısı görülmez.
 */
export const kayitVerileri = (cikti) => (cikti?.kayitlar?.length ? cikti.kayitlar.map((k) => k.veri) : [cikti?.veri ?? cikti]);

/** Okuma çıktısının belgeden gelen bütün metin değerleri (sayılar — kaynak kutuları — hariç). */
export function veriMetinleri(veri, out = []) {
  const gez = (d) => {
    if (typeof d === 'string') out.push(d);
    else if (Array.isArray(d)) d.forEach(gez);
    else if (d && typeof d === 'object') Object.values(d).forEach(gez);
  };
  for (const b of BELGE_BOLUMLERI) gez(veri?.[b]);
  return out;
}

/**
 * @param kopyaBayt   kopyanın PDF baytları
 * @param ta          TakmaAd (özgün → takma ad eşlemesi)
 * @param [kopyaCikti] kopyanın belgeOku çıktısı (verilirse onun metni de taranır)
 */
export async function sizintiDenetimi(kopyaBayt, ta, kopyaCikti = null) {
  const sorunlar = [];
  // Yeniden sınıflandırma için okunan çizim listesi koşu metinlerini de verir
  const okunan = await pdfOku(kopyaBayt);
  const yeniOgeler = await ogeleriOku(kopyaBayt);
  const metinler = [
    yeniOgeler.map((s) => s.map((o) => o.str).join('\n')).join('\n'),
    okunan.sayfalar.map((s) => s.cizim.filter((o) => o.tur === 'metin').map((o) => o.metin).join('\n')).join('\n'),
    ...(kopyaCikti ? [kayitVerileri(kopyaCikti).flatMap((v) => veriMetinleri(v)).join('\n')] : []),
  ];
  const kopyaBelirtec = new Set();
  for (const m of metinler) {
    for (const b of belirtecler(m)) {
      kopyaBelirtec.add(ust(b.t));
      for (const p of b.t.split(/[.'’/:-]/)) if (p) kopyaBelirtec.add(ust(p));
    }
    // Boşluksuz birleşmiş koşular: harf ve rakam dizileri ayrıca
    for (const d of m.match(/\p{L}+|\p{N}+/gu) || []) kopyaBelirtec.add(ust(d));
  }
  for (const k of ta.kelime.keys()) if (kopyaBelirtec.has(k)) sorunlar.push(`kelime kaldı: ${k}`);
  for (const n of ta.sayi.keys()) if (n.length >= 4 && kopyaBelirtec.has(n)) sorunlar.push(`numara kaldı: ${n}`);
  for (const b of ta.birlesik.keys()) if (kopyaBelirtec.has(b)) sorunlar.push(`bileşik değer kaldı: ${b}`);
  for (const k of ta.kod.keys()) if (metinler.some((m) => m.includes(k))) sorunlar.push(`doğrulama kodu kaldı: ${k}`);

  // (b) Yeniden sınıflandırma: hassas konumlarda yalnızca takma ad olmalı
  const yeniden = new TakmaAd({ tohum: 'denetim' });
  anonimlestir(okunan, yeniden);
  const uretilen = ta.kullanilan;
  for (const k of yeniden.kelime.keys()) if (!uretilen.has(k)) sorunlar.push(`hassas konumda takma ad olmayan kelime: ${k}`);
  for (const n of yeniden.sayi.keys()) if (!uretilen.has(n)) sorunlar.push(`hassas konumda takma ad olmayan numara: ${n}`);
  for (const k of yeniden.kod.keys()) if (![...ta.kod.values()].includes(k)) sorunlar.push(`doğrulama kodu takma ad değil: ${k}`);
  return { gecti: sorunlar.length === 0, sorunlar };
}

// ---------------------------------------------------------------------------
// SADAKAT (a): okuma çıktısının yapısı
// ---------------------------------------------------------------------------
// Olduğu gibi kalması gereken alanlar (tarih, tutar, tür, şablon, nitelik ...)
const KORUNAN_ALANLAR = new Set([
  'tarih', 'saat', 'borc', 'malikBorc', 'faiz', 'tur', 'sablon', 'dereceSira', 'sure', 'musterek',
  'hisse', 'hissePayPayda', 'metrekare', 'toplamMetrekare', 'edinmeSebebi', 'edinmeTarihi',
  'zeminTipi', 'ilIlce', 'kurumAdi', 'kayitDurum', 'atYuzolcum', 'bbNitelik', 'bbBrut', 'bbNet',
  'blokKatGiris', 'arsaPayPayda', 'anaTasinmazNitelik', 'kurum', 'belgeTarihi', 'dekontNo', 'kaynak',
  // yeni motorun alanları: rehin türü, eklenti tipi
  'rehinTuru', 'tip',
]);
// Değerin tamamı tek numara olan alanlar
const NUMARA_ALANLARI = new Set([
  'yevmiye', 'edinmeYevmiye', 'sn', 'sistemNo', 'tasinmazKimlikNo', 'zeminNo', 'makbuzNo', 'basvuruNo', 'elBirligiNo',
]);
const BILESIK_NUMARA_ALANLARI = new Set(['adaParsel', 'ciltSayfaNo', 'anaCiltSayfaNo']);

/** Özgün çıktıdaki bir metin değerine kopyada beklenen karşılık. */
export function beklenenDeger(anahtar, deger, ta) {
  if (typeof deger !== 'string') return deger;
  if (NUMARA_ALANLARI.has(anahtar) && /^\d+$/.test(deger)) return ta.sayi.get(deger) ?? deger;
  if (BILESIK_NUMARA_ALANLARI.has(anahtar)) return deger.replace(/\d+/g, (n) => ta.sayi.get(n) ?? n);
  return metniDonustur(deger, ta);
}

/** Serbest metne aynı eşlemeyi uygular (bağlamlı kalıplar + belirteç düzeyi). */
export function metniDonustur(metin, ta) {
  let s = metin;
  const sayiAyni = (n) => ta.sayi.get(n) ?? n;
  s = s.replace(/(SN[ \t]*:[ \t]*)(\d+)/gu, (_, a, n) => a + sayiAyni(n));
  s = s.replace(/(\b(?:VKN|TCKN|YKN|KN|TC|T\.C\.)[ \t]*:?[ \t]*)(\d{6,})/gu, (_, a, n) => a + sayiAyni(n));
  s = s.replace(/\b((?:19|20)\d{2}\/)(\d+)\b/gu, (_, a, n) => a + sayiAyni(n));
  s = s.replace(ADA_PARSEL_RE, (_, n, b) => sayiAyni(n) + b);
  s = s.replace(KONUM_NO_RE, (_, a, n) => a + sayiAyni(n));
  s = s.replace(/(\d+)(\s+yevmiye\b)/gu, (_, n, b) => sayiAyni(n) + b);
  s = s.replace(/(-\s*\d{2}-\d{2}-\d{4}\s+\d{1,2}:\d{2}\s*-\s*)(\d+)/gu, (_, a, n) => a + sayiAyni(n));
  for (const [k, v] of ta.kod) s = s.split(k).join(v);
  // Belirteç düzeyi: daha önce verilmiş takma adlar
  let out = '', son = 0;
  for (const b of belirtecler(s)) {
    out += s.slice(son, b.bas) + genelEsle(b.t, ta);
    son = b.son;
  }
  out += s.slice(son);
  // Yan yana iki koşu boşluksuz birleşmiş olabilir ("4062391Diğer…"): uzun
  // numaralar (5+ hane; tarihin yılı 4 hanedir) belirteç içinde de aranır
  out = out.replace(/\d{5,}/g, (n) => ta.sayi.get(n) ?? n);
  // Kısaltmaya yapışık yer adı ("TM" + mahalle)
  for (const [k, v] of ta.altDize) out = out.replace(new RegExp(`(?<=\\p{Lu}{1,3})${k}(?![\\p{L}])`, 'gu'), v);
  return out;
}

function tip(x) { return Array.isArray(x) ? 'dizi' : x === null ? 'null' : typeof x; }

/** Okuma çıktılarının yapısal karşılaştırması: { sorunlar, bilgi } */
export function yapiKarsilastir(ozgun, kopya, ta) {
  const sorunlar = [];
  const bilgi = [];
  const yaz = (s) => { if (sorunlar.length < 40) sorunlar.push(s); };
  const kisalt = (v) => JSON.stringify(v).slice(0, 90);
  // İki metnin ilk farklı yerini bağlamıyla göster
  const farkYeri = (x, y) => {
    x = String(x); y = String(y);
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    const b = Math.max(0, i - 25);
    return `…${JSON.stringify(x.slice(b, i + 25))} ≠ …${JSON.stringify(y.slice(b, i + 25))}`;
  };

  function gez(a, b, yol, anahtar) {
    // Kodun ürettiği bölümler (biçim, öz denetim, sayfa ölçüleri) birebir aynı olmalı
    if (/^cikti(?:\.kayitlar\[\d+\])?\.veri\.(bicim|denetim|sayfalar)$/.test(yol)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) yaz(`${yol}: ${kisalt(a)} → ${kisalt(b)}`);
      return;
    }
    if (/\.hamMetin(\.|$)/.test(yol)) {
      // Ham metin bilgi amaçlı: kısa yevmiye gibi konumla değişen numaralar
      // serbest metinde bağlamsız göründüğü için birebir beklenmez.
      const n = (x) => String(x ?? '').replace(/\s+/g, ' ').trim();
      if (n(metniDonustur(String(a ?? ''), ta)) !== n(b)) bilgi.push(`${yol} ham metin farklı`);
      return;
    }
    if (tip(a) !== tip(b)) { yaz(`${yol}: tür ${tip(a)} → ${tip(b)}`); return; }
    if (Array.isArray(a)) {
      if (a.length !== b.length) { yaz(`${yol}: kayıt sayısı ${a.length} → ${b.length}`); return; }
      a.forEach((x, i) => gez(x, b[i], `${yol}[${i}]`, anahtar));
      return;
    }
    if (a && typeof a === 'object') {
      const ka = Object.keys(a).sort().join(','), kb = Object.keys(b).sort().join(',');
      if (ka !== kb) yaz(`${yol}: alanlar farklı (${ka} | ${kb})`);
      for (const k of Object.keys(a)) if (k in b) gez(a[k], b[k], `${yol}.${k}`, k);
      return;
    }
    // Kaynak kutuları (pt): yazı tipi farkı genişliği onda bir pt düzeyinde
    // oynatabilir; 1 pt'ye kadar fark aynı konum sayılır
    if (typeof a === 'number' && typeof b === 'number' && /\.kaynak\b/.test(yol)) {
      if (Math.abs(a - b) > 1) yaz(`${yol}: konum ${a} → ${b}`);
      return;
    }
    if (KORUNAN_ALANLAR.has(anahtar)) {
      if (a !== b) yaz(`${yol}: ${kisalt(a)} → ${kisalt(b)} (korunan alan değişti)`);
      return;
    }
    const beklenen = beklenenDeger(anahtar, a, ta);
    if (beklenen !== b) yaz(`${yol}: beklenen/kopya ${farkYeri(beklenen, b)}`);
  }
  gez(ozgun, kopya, 'cikti', null);
  return { sorunlar, bilgi };
}

// ---------------------------------------------------------------------------
// SADAKAT (b): pdf.js 6 katmanının sayfa yapısı
// ---------------------------------------------------------------------------
// Konum toleransları (pt). Metin koşusu kopyada özgün Tm'iyle yazılır: x ve
// taban çizgisi kayan nokta düzeyinde aynıdır. Öğenin üstü (y) ve yüksekliği
// (h) yazı tipinin çıkıntı/iniş ölçüsünden gelir; Liberation Sans özgün yazı
// tipinden farklı olduğundan bunlar değil, satır/hücre atamasının baktığı
// DİKEY ORTA karşılaştırılır. Genişlik yazı tipi farkını karakter aralığı ve
// yatay ölçekle kapatır ama ikisi de sınırlıdır (yaz.mjs TC_*/TH_*): koşu
// birkaç pt şaşabilir; çizginin böldüğü öğenin (cizgidenBol) konumu da tahmini
// harf genişliğine bağlı olduğu için onunla kayar.
const X_TOL = 0.5;
const TABAN_TOL = 0.1;
const ORTA_TOL = 1;
const GENISLIK_TOL = (w) => Math.max(1.5, 0.03 * w);
const BOLME_TOL = 2.5;
const CIZGI_TOL = 0.25;
const OGE_TURLERI = [['ogeler', 'gövde öğesi'], ['ustBilgi', 'sayfa başlığı öğesi'], ['gurultu', 'gürültü öğesi']];
const GORSEL_YERINE_RENK = '#' + Math.round(GORSEL_YERINE_GRI * 255).toString(16).padStart(2, '0').repeat(3);

const ortaY = (o) => o.y + o.h / 2;
const doluUzunluk = (o) => o.str.replace(/\s/g, '').length;

// Öğeleri KONUMLA eşler (sırayla değil): bir öğedeki sapma sonrakileri kaydırmasın.
// Birebir eşleşmeyenler için ikinci geçiş: pdf.js yan yana iki koşuyu yazı tipine
// bağlı bir boşluk eşiğiyle tek öğede birleştirir; özgünde tek olan öğe kopyada
// aynı taban çizgisinde, aynı aralığı kaplayan birkaç öğe olabilir (ya da tersi).
// Metin aynı yerde ve aynı uzunlukta durduğu için bu bir "birleşme farkı"dır.
function ogeleriEsle(a, b, bolunmus) {
  const kalan = b.slice();
  const kalanA = [];
  let enBuyukKayma = 0;
  for (const x of a) {
    const uz = [...x.str].length;
    const tol = bolunmus(x) ? BOLME_TOL : X_TOL;
    const i = kalan.findIndex((y) => [...y.str].length === uz && (x.neden ?? '') === (y.neden ?? '')
      && Math.abs(y.x - x.x) <= tol && Math.abs(y.taban - x.taban) <= TABAN_TOL
      && Math.abs(ortaY(y) - ortaY(x)) <= ORTA_TOL
      && Math.abs(y.w - x.w) <= GENISLIK_TOL(x.w) + (bolunmus(x) ? BOLME_TOL : 0));
    if (i < 0) { kalanA.push(x); continue; }
    enBuyukKayma = Math.max(enBuyukKayma, Math.abs(kalan[i].w - x.w), Math.abs(kalan[i].x - x.x));
    kalan.splice(i, 1);
  }
  // Birleşme farkı: bir öğe ile karşı taraftaki bir öğe grubu aynı yeri kaplıyor
  let birlesme = 0;
  const grupla = (tekler, cokluHavuz) => {
    const kalanTek = [];
    for (const x of tekler) {
      const sag = x.x + x.w;
      const grup = cokluHavuz.filter((y) => (x.neden ?? '') === (y.neden ?? '') && Math.abs(y.taban - x.taban) <= TABAN_TOL
        && y.x + y.w / 2 >= x.x - 1 && y.x + y.w / 2 <= sag + 1);
      const gx0 = Math.min(...grup.map((y) => y.x));
      const gx1 = Math.max(...grup.map((y) => y.x + y.w));
      const tamam = grup.length > 1 && grup.reduce((t, y) => t + doluUzunluk(y), 0) === doluUzunluk(x)
        && Math.abs(gx0 - x.x) <= BOLME_TOL && Math.abs(gx1 - sag) <= GENISLIK_TOL(x.w) + BOLME_TOL;
      if (!tamam) { kalanTek.push(x); continue; }
      birlesme++;
      for (const y of grup) cokluHavuz.splice(cokluHavuz.indexOf(y), 1);
    }
    return kalanTek;
  };
  const eslesmeyen = grupla(kalanA, kalan);
  const fazla = grupla(kalan.slice(), eslesmeyen);
  return { eslesmeyen, fazla, birlesme, enBuyukKayma };
}

function hatlariEsle(a, b, alanlar) {
  const kalan = b.slice();
  let eksik = 0;
  for (const x of a) {
    const i = kalan.findIndex((y) => alanlar.every((k) => Math.abs((y[k] ?? 0) - (x[k] ?? 0)) <= CIZGI_TOL));
    if (i < 0) eksik++; else kalan.splice(i, 1);
  }
  return { eksik, fazla: kalan };
}

/**
 * İki belgenin pdf.js 6 sayfa yapısını karşılaştırır (src/belge/pdf.js çıktısı).
 * @returns {{ sorunlar: string[], ozet: { oge, eslesen, birlesme, cizgi, dolgu, gorselKutusu, enBuyukKayma } }}
 */
export function konumKarsilastir(ozgunSayfalar, kopyaSayfalar, ta = null) {
  const sorunlar = [];
  const yaz = (s) => { if (sorunlar.length < 40) sorunlar.push(s); };
  const ozet = { oge: 0, eslesen: 0, birlesme: 0, cizgi: 0, dolgu: 0, gorselKutusu: 0, enBuyukKayma: 0 };
  // Rapor özgün metni değil takma adlı karşılığını yazar (çıktı sızdırmasın)
  const goster = (o) => JSON.stringify((ta ? metniDonustur(o.str, ta) : o.str).slice(0, 40));
  if (ozgunSayfalar.length !== kopyaSayfalar.length) {
    yaz(`sayfa sayısı ${ozgunSayfalar.length} → ${kopyaSayfalar.length}`);
    return { sorunlar, ozet };
  }
  ozgunSayfalar.forEach((s, i) => {
    const k = kopyaSayfalar[i];
    const yer = `s${s.no}`;
    if (Math.abs(s.genislik - k.genislik) > 0.01 || Math.abs(s.yukseklik - k.yukseklik) > 0.01) {
      yaz(`${yer}: sayfa boyutu ${s.genislik}×${s.yukseklik} → ${k.genislik}×${k.yukseklik}`);
    }
    // Çizginin kestiği (bölünmüş) öğenin konumu harf genişliği tahminine bağlıdır
    const kesen = (o) => (s.cizgiler?.dikey || []).some((d) => d.x > o.x - 3 && d.x < o.x + o.w + 3
      && ortaY(o) >= d.y0 - 1 && ortaY(o) <= d.y1 + 1);
    for (const [tur, ad] of OGE_TURLERI) {
      const a = s[tur] || [], b = k[tur] || [];
      ozet.oge += a.length;
      const e = ogeleriEsle(a, b, kesen);
      ozet.eslesen += a.length - e.eslesmeyen.length;
      ozet.birlesme += e.birlesme;
      ozet.enBuyukKayma = Math.max(ozet.enBuyukKayma, e.enBuyukKayma);
      for (const o of e.eslesmeyen.slice(0, 3)) {
        yaz(`${yer}: ${ad} kopyada aynı yerde yok: ${goster(o)} (x ${o.x.toFixed(1)}, taban ${o.taban.toFixed(1)}, g ${o.w.toFixed(1)})`);
      }
      if (e.eslesmeyen.length > 3) yaz(`${yer}: … ve ${e.eslesmeyen.length - 3} ${ad} daha`);
      for (const o of e.fazla.slice(0, 3)) {
        yaz(`${yer}: kopyada fazladan ${ad}: ${JSON.stringify(o.str.slice(0, 40))} (x ${o.x.toFixed(1)}, taban ${o.taban.toFixed(1)})`);
      }
      if (e.fazla.length > 3) yaz(`${yer}: … ve ${e.fazla.length - 3} fazladan ${ad} daha`);
    }
    const cy = hatlariEsle(s.cizgiler.yatay, k.cizgiler.yatay, ['x0', 'x1', 'y', 'k']);
    const cd = hatlariEsle(s.cizgiler.dikey, k.cizgiler.dikey, ['x', 'y0', 'y1', 'k']);
    const dl = hatlariEsle(s.dolgular, k.dolgular, ['x', 'y', 'w', 'h']);
    // Logo/karekod yerine çizilen gri kutu kopyada fazladan bir dolgudur
    const gorsel = dl.fazla.filter((d) => d.renk === GORSEL_YERINE_RENK);
    ozet.gorselKutusu += gorsel.length;
    const dlFazla = dl.fazla.length - gorsel.length;
    ozet.cizgi += s.cizgiler.yatay.length + s.cizgiler.dikey.length;
    ozet.dolgu += s.dolgular.length;
    if (cy.eksik || cy.fazla.length) yaz(`${yer}: yatay çizgiler farklı (${cy.eksik} eksik, ${cy.fazla.length} fazla)`);
    if (cd.eksik || cd.fazla.length) yaz(`${yer}: dikey çizgiler farklı (${cd.eksik} eksik, ${cd.fazla.length} fazla)`);
    if (dl.eksik || dlFazla) yaz(`${yer}: dolgular farklı (${dl.eksik} eksik, ${dlFazla} fazla)`);
  });
  return { sorunlar, ozet };
}

/** pdf.js 6 katmanının sayfa yapısı (src/belge/pdf.js), konum denetimi için. */
export async function sayfaYapisi(bayt) {
  return (await motorSayfalari(bayt)).sayfalar;
}

/**
 * Özgün ve kopyanın okumasını karşılaştırır.
 * @param ozgun, kopya   belgeOku çıktıları
 * @param ta             TakmaAd
 * @param [sayfalar]     { ozgun, kopya }: sayfaYapisi() çıktıları (verilirse KONUM da denetlenir)
 * @returns {{ gecti, sorunlar: string[], bilgi: string[], sayilar, konum }}
 */
export function sadakatDenetimi(ozgun, kopya, ta, sayfalar = null) {
  const yapi = yapiKarsilastir(ozgun, kopya, ta);
  const konum = sayfalar ? konumKarsilastir(sayfalar.ozgun, sayfalar.kopya, ta) : null;
  const sorunlar = [...yapi.sorunlar, ...(konum ? konum.sorunlar.map((s) => `konum ${s}`) : [])];

  // Özet sayımlar (rapora): bütün kayıtların toplamı
  const say = (cikti) => {
    const veriler = kayitVerileri(cikti).map((d) => d || {});
    const top = (ad) => veriler.reduce((t, d) => t + (d[ad]?.length ?? 0), 0);
    return {
      kayit: veriler.length, tasinmazSerhBeyan: top('tasinmazSerhBeyan'), mulkiyet: top('mulkiyet'),
      mulkiyetSerhBeyan: top('mulkiyetSerhBeyan'), ipotekler: top('ipotekler'),
    };
  };
  return {
    gecti: sorunlar.length === 0,
    sorunlar,
    bilgi: yapi.bilgi,
    sayilar: { ozgun: say(ozgun), kopya: say(kopya) },
    konum: konum ? konum.ozet : null,
  };
}

// ---------------------------------------------------------------------------
// GÖRÜNÜM (pdf.js 6 getTextContent öğelerinin ham örtüşmesi)
// ---------------------------------------------------------------------------
export function gorunumDenetimi(ozgunSayfalar, kopyaSayfalar) {
  // Öğeler sırayla değil KONUMLA eşlenir: bir birleştirme farkı sonraki
  // bütün öğeleri kaydırıp oranı yapay biçimde düşürmesin.
  let eslesen = 0, toplam = 0, enBuyukKayma = 0;
  const dolu = (o) => o.str && o.str.trim();
  for (let i = 0; i < Math.max(ozgunSayfalar.length, kopyaSayfalar.length); i++) {
    const a = (ozgunSayfalar[i] || []).filter(dolu);
    const b = (kopyaSayfalar[i] || []).filter(dolu);
    toplam += Math.max(a.length, b.length);
    const kova = new Map();
    const anahtar = (o) => `${Math.round(o.transform[5] * 10)}|${Math.round(o.transform[4])}`;
    for (const y of b) {
      const k = anahtar(y);
      if (!kova.has(k)) kova.set(k, []);
      kova.get(k).push(y);
    }
    for (const x of a) {
      const adaylar = [];
      for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
        adaylar.push(...(kova.get(`${Math.round(x.transform[5] * 10) + dy}|${Math.round(x.transform[4]) + dx}`) || []));
      }
      const y = adaylar.find((c) => !c.kullanildi && c.str.length === x.str.length
        && Math.abs(c.transform[4] - x.transform[4]) < 0.5 && Math.abs(c.transform[5] - x.transform[5]) < 0.05);
      if (!y) continue;
      const dw = Math.abs(x.width - y.width);
      if (dw < Math.max(1.5, 0.03 * x.width)) {
        y.kullanildi = true;
        eslesen++;
        enBuyukKayma = Math.max(enBuyukKayma, dw);
      }
    }
  }
  const oran = toplam ? eslesen / toplam : 1;
  return { oran, eslesen, toplam, enBuyukGenislikFarki: enBuyukKayma };
}
