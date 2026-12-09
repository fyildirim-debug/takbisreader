/**
 * Anonim kopyanın denetimleri.
 *
 *  SIZINTI  (a) Takma ad verilmiş hiçbir özgün kelime/numara/kod kopyanın
 *               çıkarılan metninde (eski hat + pdf.js 6) geçmez.
 *           (b) Kopya aynı sınıflandırmadan yeniden geçirildiğinde hassas
 *               konumlarda bulunan her değer, üretilmiş bir takma addır
 *               (kısa numaralar — ada, parsel, cilt, kısa yevmiye — bu yolla
 *               denetlenir; metin aramasıyla denetlenemezler).
 *  SADAKAT  Eski okuma hattının (belgeOku) özgün ve kopya üzerindeki çıktısı
 *           yapıca aynıdır: bölüm başına kayıt sayıları ve tarih/tutar/tür/
 *           şablon alanları birebir; hassas alanlar eşlemeyle tutarlı.
 *  GÖRÜNÜM  Yeni motorun (pdf.js 6 getTextContent) gördüğü öğeler: sayı, konum
 *           ve uzunluk olarak özgünle örtüşme oranı (bilgi + alt sınır).
 */
import { createRequire } from 'module';
import { ust } from './sozluk.mjs';
import { TakmaAd, belirtecler } from './takma-ad.mjs';
import { genelEsle, anonimlestir, ADA_PARSEL_RE, KONUM_NO_RE } from './siniflandir.mjs';
import { pdfOku, ogeleriOku } from './oku.mjs';

const require = createRequire(import.meta.url);

// Eski hattın ham metni (pdf-parse içindeki pdf.js 1.10)
export async function eskiHamMetin(bayt) {
  const pdfParse = require('pdf-parse');
  return (await pdfParse(new Uint8Array(bayt))).text;
}

// ---------------------------------------------------------------------------
// SIZINTI
// ---------------------------------------------------------------------------
export async function sizintiDenetimi(kopyaBayt, ta) {
  const sorunlar = [];
  const eski = await eskiHamMetin(kopyaBayt);
  const yeniOgeler = await ogeleriOku(kopyaBayt);
  const metinler = [eski, yeniOgeler.map((s) => s.map((o) => o.str).join('\n')).join('\n')];
  const kopyaBelirtec = new Set();
  for (const m of metinler) {
    for (const b of belirtecler(m)) {
      kopyaBelirtec.add(ust(b.t));
      for (const p of b.t.split(/[.'’/:-]/)) if (p) kopyaBelirtec.add(ust(p));
    }
  }
  for (const k of ta.kelime.keys()) if (kopyaBelirtec.has(k)) sorunlar.push(`kelime kaldı: ${k}`);
  for (const n of ta.sayi.keys()) if (n.length >= 4 && kopyaBelirtec.has(n)) sorunlar.push(`numara kaldı: ${n}`);
  for (const b of ta.birlesik.keys()) if (kopyaBelirtec.has(b)) sorunlar.push(`bileşik değer kaldı: ${b}`);
  for (const k of ta.kod.keys()) if (metinler.some((m) => m.includes(k))) sorunlar.push(`doğrulama kodu kaldı: ${k}`);

  // (b) Yeniden sınıflandırma: hassas konumlarda yalnızca takma ad olmalı
  const yeniden = new TakmaAd({ tohum: 'denetim' });
  const okunan = await pdfOku(kopyaBayt);
  anonimlestir(okunan, yeniden);
  const uretilen = ta.kullanilan;
  for (const k of yeniden.kelime.keys()) if (!uretilen.has(k)) sorunlar.push(`hassas konumda takma ad olmayan kelime: ${k}`);
  for (const n of yeniden.sayi.keys()) if (!uretilen.has(n)) sorunlar.push(`hassas konumda takma ad olmayan numara: ${n}`);
  for (const k of yeniden.kod.keys()) if (![...ta.kod.values()].includes(k)) sorunlar.push(`doğrulama kodu takma ad değil: ${k}`);
  return { gecti: sorunlar.length === 0, sorunlar };
}

// ---------------------------------------------------------------------------
// SADAKAT
// ---------------------------------------------------------------------------
// Olduğu gibi kalması gereken alanlar (tarih, tutar, tür, şablon, nitelik ...)
const KORUNAN_ALANLAR = new Set([
  'tarih', 'saat', 'borc', 'malikBorc', 'faiz', 'tur', 'sablon', 'dereceSira', 'sure', 'musterek',
  'hisse', 'hissePayPayda', 'metrekare', 'toplamMetrekare', 'edinmeSebebi', 'edinmeTarihi',
  'zeminTipi', 'ilIlce', 'kurumAdi', 'kayitDurum', 'atYuzolcum', 'bbNitelik', 'bbBrut', 'bbNet',
  'blokKatGiris', 'arsaPayPayda', 'anaTasinmazNitelik', 'kurum', 'belgeTarihi', 'dekontNo', 'kaynak',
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
  // Eski hat bitişik hücreleri tek belirteçte birleştirebilir ("4062391Diğer…"):
  // uzun numaralar (5+ hane; tarihin yılı 4 hanedir) belirteç içinde de aranır
  out = out.replace(/\d{5,}/g, (n) => ta.sayi.get(n) ?? n);
  // Kısaltmaya yapışık yer adı ("TM" + mahalle)
  for (const [k, v] of ta.altDize) out = out.replace(new RegExp(`(?<=\\p{Lu}{1,3})${k}(?![\\p{L}])`, 'gu'), v);
  return out;
}

function tip(x) { return Array.isArray(x) ? 'dizi' : x === null ? 'null' : typeof x; }

/**
 * Özgün ve kopya çıktılarını karşılaştırır.
 * @returns {{ gecti, sorunlar: string[], bilgi: string[] }}
 */
export function sadakatDenetimi(ozgun, kopya, ta) {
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
    // Yeni motorun kaynak kutuları (pt): yazı tipi farkı genişliği onda bir
    // pt düzeyinde oynatabilir; 1 pt'ye kadar fark aynı konum sayılır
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

  // Özet sayımlar (rapora)
  const v = ozgun.veri || {};
  const say = (d) => ({
    tasinmazSerhBeyan: d.tasinmazSerhBeyan?.length ?? 0, mulkiyet: d.mulkiyet?.length ?? 0,
    mulkiyetSerhBeyan: d.mulkiyetSerhBeyan?.length ?? 0, ipotekler: d.ipotekler?.length ?? 0,
  });
  return { gecti: sorunlar.length === 0, sorunlar, bilgi, sayilar: { ozgun: say(v), kopya: say(kopya.veri || {}) } };
}

// ---------------------------------------------------------------------------
// GÖRÜNÜM (yeni motorun gördüğü öğeler)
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
