/**
 * Hassas değerleri bulur ve metin koşularında takma adla değiştirir.
 *
 * Yaklaşım: önce sayfanın tablo çizgilerinden her koşunun HÜCRESİ bulunur;
 * başlık satırları (Malik/Lehtar, Alacaklı, Yevmiye ...) sütunlara sınıf
 * verir, tapu kaydı tablosunda etiket hücresinin sağındaki hücre değerdir.
 * Sınıfa göre:
 *   KISI     kişi/şirket adı kelimeleri + SN/VKN/TCKN numaraları
 *   NO       numaralar (sistem no, el birliği no, başvuru no)
 *   TESCIL   tarih/saat dışındaki numara (yevmiye); kurum adı KORUNUR
 *   YEVMIYE  numara
 *   TASINMAZ mahalle/ada/parsel (tapu kaydındaki eşlemeyle tutarlı)
 *   ACIKLAMA "Alacaklı : <ad>" gibi bağlamlar, icra/esas dosya numarası
 * Ardından belge genelinde: SN, VKN/TCKN, doğrulama kodu, "Kaydı Oluşturan".
 * En sonda güvenlik ağı: bir yerde takma ad verilmiş her kelime/numara belgenin
 * HER yerinde aynı takma adla değiştirilir (çapraz başvurular tutarlı kalsın).
 *
 * Tüm değişiklikler AYNI UZUNLUKTADIR: koşunun TJ ofsetleri karakter
 * konumlarına bağlı olduğundan aynen kalır.
 */
import {
  ust, baslikSinifi, etiketSinifi, cizgisizEtiketSinifi, HUKUKI_TERIMLER, GENEL_KORUNAN, BELGE_SOZLUGU,
  kurumMu, KISI_BAGLAMI, DOGRULAMA, BOLUM_BASLIGI, COK_SATIRLI_BASLIKLAR, baslikAnahtari,
} from './sozluk.mjs';
import { belirtecler } from './takma-ad.mjs';
import { BUYUK_OFSET, carp, uygula } from './oku.mjs';

const TOL = 2.5; // çizgi/kenar eşleştirme toleransı (pt)

// ---------------------------------------------------------------------------
// Geometri: çizgiler ve hücreler
// ---------------------------------------------------------------------------
// Sayfanın görünüm dönüşümü (PDF kullanıcı uzayı → döndürülmüş GÖRÜNEN sayfa,
// y yukarı). UYAP çıktısı /Rotate 90 ile yatay görünür: içerik akışında bütün
// metin 90° dönük yazılır. Sınıflandırma görünen düzende (satır, sütun, hücre)
// yapılmalıdır; yoksa her koşu "dönük" sayılıp hiçbir değer anonimleşmezdi.
export function gorunumDonusumu(sayfa) {
  const [x0, y0, x1, y1] = sayfa.kutu || [0, 0, sayfa.genislik, sayfa.yukseklik];
  switch ((((sayfa.donme || 0) % 360) + 360) % 360) {
    case 90: return [0, -1, 1, 0, -y0, x1];
    case 180: return [-1, 0, 0, -1, x1, y1];
    case 270: return [0, 1, -1, 0, y1, -x0];
    default: return [1, 0, 0, 1, -x0, -y0];
  }
}

export function cizgileriTopla(sayfa) {
  const yatay = [], dikey = [];
  const R = gorunumDonusumu(sayfa);
  const nokta = (x, y) => uygula(R, x, y);
  const ekle = (x0, y0, x1, y1) => {
    if (Math.abs(y1 - y0) < 0.8 && Math.abs(x1 - x0) > 1) yatay.push({ y: (y0 + y1) / 2, x0: Math.min(x0, x1), x1: Math.max(x0, x1) });
    else if (Math.abs(x1 - x0) < 0.8 && Math.abs(y1 - y0) > 1) dikey.push({ x: (x0 + x1) / 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1) });
  };
  for (const o of sayfa.cizim) {
    if (o.tur !== 'yol') continue;
    const dolgu = [22, 23, 24, 25, 26, 27].includes(o.islem);
    let bas = null, onceki = null;
    const noktalar = [];
    for (const k of o.komutlar) {
      if (k[0] === 'M') { bas = nokta(k[1], k[2]); onceki = bas; noktalar.push(bas); continue; }
      if (k[0] === 'L' && onceki) { const p = nokta(k[1], k[2]); ekle(onceki[0], onceki[1], p[0], p[1]); onceki = p; noktalar.push(onceki); continue; }
      if (k[0] === 'Z' && onceki && bas) { ekle(onceki[0], onceki[1], bas[0], bas[1]); onceki = bas; continue; }
      if (k[0] === 'C') { onceki = nokta(k[5], k[6]); }
    }
    // İnce dolu dikdörtgen = çizgi (bazı üreticiler kenarlığı böyle çizer)
    if (dolgu && noktalar.length >= 4) {
      const xs = noktalar.map((p) => p[0]), ys = noktalar.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (y1 - y0 < 2.5 && x1 - x0 > 2) yatay.push({ y: (y0 + y1) / 2, x0, x1 });
      if (x1 - x0 < 2.5 && y1 - y0 > 2) dikey.push({ x: (x0 + x1) / 2, y0, y1 });
    }
  }
  return { yatay, dikey };
}

export function hucreBul(cz, px, py) {
  let sol = -Infinity, sag = Infinity, ustK = Infinity, altK = -Infinity;
  for (const d of cz.dikey) {
    if (py < d.y0 - TOL || py > d.y1 + TOL) continue;
    if (d.x <= px && d.x > sol) sol = d.x;
    if (d.x > px && d.x < sag) sag = d.x;
  }
  for (const h of cz.yatay) {
    if (px < h.x0 - TOL || px > h.x1 + TOL) continue;
    if (h.y >= py && h.y < ustK) ustK = h.y;
    if (h.y < py && h.y > altK) altK = h.y;
  }
  if (!Number.isFinite(sol) || !Number.isFinite(sag) || !Number.isFinite(ustK) || !Number.isFinite(altK)) return null;
  return { sol, sag, ust: ustK, alt: altK };
}

const yakin = (a, b, t = TOL) => Math.abs(a - b) <= t;

// ---------------------------------------------------------------------------
// Koşuların düzenlenebilir görünümü
// ---------------------------------------------------------------------------
// Sınıflandırma birimi "parça"dır: bir koşu, büyük TJ ofsetlerinde (etiket ile
// değerini tek TJ'de yazan üreticiler) ayrı parçalara bölünür; her parçanın
// kendi konumu ve hücresi olur. Değişiklik yine koşunun metnine yazılır.
function kosulariHazirla(okunan) {
  const kosular = [];
  for (const s of okunan.sayfalar) {
    const cz = cizgileriTopla(s);
    const R = gorunumDonusumu(s);
    for (const o of s.cizim) {
      if (o.tur !== 'metin') continue;
      const m = carp(R, o.matris);
      const boyut = Math.hypot(m[2], m[3]) || 1;
      const donuk = Math.abs(m[1]) > 0.01 * boyut || m[0] < 0;
      const ana = { o, metin: o.metin, yeni: o.metin };
      const sinirlar = [0];
      if (!donuk && o.ofsetler) {
        for (let i = 1; i < o.metin.length; i++) if (Math.abs(o.ofsetler[i] || 0) >= BUYUK_OFSET) sinirlar.push(i);
      }
      sinirlar.push(o.metin.length);
      const yon = Math.hypot(m[0], m[1]) || 1;
      for (let j = 0; j + 1 < sinirlar.length; j++) {
        const [bas, son] = [sinirlar[j], sinirlar[j + 1]];
        const il = o.ilerlemeler;
        const ofs = il ? il[bas] : 0;
        const w = il ? il[son] - il[bas] : o.genislik;
        const x = m[4] + (m[0] / yon) * ofs, y = m[5] + (m[1] / yon) * ofs;
        const k = {
          sira: kosular.length, sayfa: s.no, ana, bas, son, metin: o.metin.slice(bas, son),
          x, y: m[5], w, boyut, donuk, kalin: o.kalin, hucre: null, sinif: null,
        };
        if (!donuk) k.hucre = hucreBul(cz, x + Math.max(0.5, w / 2), y + boyut * 0.35);
        kosular.push(k);
      }
    }
  }
  return kosular;
}

const yeniMetin = (k) => k.ana.yeni.slice(k.bas, k.son);

// Aynı uzunlukta bir aralığı değiştir (koşunun yeni metninde)
function degistir(k, bas, son, yeni) {
  if (yeni.length !== son - bas) throw new Error(`Uzunluk değişti: "${k.metin.slice(bas, son)}" -> "${yeni}"`);
  const a = k.ana;
  a.yeni = a.yeni.slice(0, k.bas + bas) + yeni + a.yeni.slice(k.bas + son);
}

// Hücre metni (koşular birleşik) + karakter -> (koşu, ofset) haritası.
// Aynı satırdaki koşular bitişik yazılır (kalıplar "SN:123" gibi bitişik
// biçime göre yazılmıştır), satır değişince araya '\n' girer.
function birlesikMetin(kosular) {
  let metin = '';
  const harita = [];
  let sonY = null;
  for (const k of kosular) {
    if (sonY !== null && k.y !== sonY) { metin += '\n'; harita.push(null); }
    for (let i = 0; i < k.metin.length; i++) harita.push([k, i]);
    metin += k.metin;
    sonY = k.y;
  }
  return { metin, harita };
}

// Birleşik metindeki bir aralığı koşulara dağıtarak değiştir
function aralikDegistir(bm, bas, son, yeni) {
  for (let i = bas; i < son; i++) {
    const h = bm.harita[i];
    if (!h) continue;
    const [k, ofs] = h;
    degistir(k, ofs, ofs + 1, yeni[i - bas]);
  }
}

// ---------------------------------------------------------------------------
// Sınıf işleyicileri
// ---------------------------------------------------------------------------
const tekHarf = (t) => /^\p{L}$/u.test(t);

// Kişi/şirket adı içeren metinde kelimeleri eşle (hukuki terimler kalır)
function kisiKelimeleri(bm, bas, son, ta, sayac) {
  const parca = bm.metin.slice(bas, son);
  for (const b of belirtecler(parca)) {
    const g = bas + b.bas;
    if (/^\d+$/.test(b.t)) {
      // Kişi hücresindeki uzun numaralar kimliktir (SN, VKN, TCKN, yabancı KN)
      if (b.t.length >= 5) { aralikDegistir(bm, g, g + b.t.length, ta.sayiEsle(b.t)); sayac.sayi++; }
      continue;
    }
    // Bileşik belirteç parça parça: "Tic.Ltd.Şti" -> hepsi hukuki terim, kalır
    let ofs = 0;
    for (const p of b.t.split(/([.'’/:-])/)) {
      const pg = g + ofs;
      ofs += p.length;
      if (!p || /^[.'’/:-]$/.test(p)) continue;
      if (/^\d+$/.test(p)) continue;
      const u = ust(p);
      if (tekHarf(p) || HUKUKI_TERIMLER.has(u) || GENEL_KORUNAN.has(u) || ta.korunan.has(u)) continue;
      if (!/^\p{L}+$/u.test(p)) continue;
      aralikDegistir(bm, pg, pg + p.length, ta.kelimeEsle(p));
      sayac.kelime++;
    }
  }
}

// Kanun numarası ("3402 S.Y.nın 22/A Md.", "2942 Sayılı Kanun") kişisel veri
// değildir; edinme sebebinde yevmiyeyle aynı hücrede geçer ama korunur.
const KANUN_NO_SONRASI = /^\s*(?:S\.\s?[YK]\.?|Sayılı|sayılı|SAYILI|nolu\s+Kanun|No\.?\s*lu\s+Kanun)/u;

function numaralar(bm, ta, sayac, { enAz = 1 } = {}) {
  for (const b of belirtecler(bm.metin)) {
    if (!/^\d+$/.test(b.t) || b.t.length < enAz) continue;
    if (KANUN_NO_SONRASI.test(bm.metin.slice(b.son))) continue;
    aralikDegistir(bm, b.bas, b.son, ta.sayiEsle(b.t));
    sayac.sayi++;
  }
}

// SN ve kimlik numaraları (her bağlamda, uzunluktan bağımsız)
const SN_RE = /SN[ \t]*:[ \t]*(\d+)/gu;
const KIMLIK_RE = /\b(?:VKN|TCKN|YKN|KN|TC|T\.C\.)[ \t]*:?[ \t]*(\d{6,})/gu;
// İcra/esas dosya numarası: "2025/8862" -> yıl kalır, sıra numarası değişir
const DOSYA_RE = /\b((?:19|20)\d{2})\/(\d+)\b/gu;

function kimlikNumaralari(bm, ta, sayac) {
  for (const re of [SN_RE, KIMLIK_RE]) {
    for (const m of bm.metin.matchAll(re)) {
      const bas = m.index + m[0].length - m[1].length;
      aralikDegistir(bm, bas, bas + m[1].length, ta.sayiEsle(m[1]));
      sayac.sayi++;
    }
  }
}

// ---------------------------------------------------------------------------
// Ana akış
// ---------------------------------------------------------------------------
/**
 * @param okunan  oku.mjs çıktısı (yerinde değiştirilir: koşuların metni)
 * @param ta      TakmaAd
 * @returns rapor { sayac, incele[], hucreSiniflari }
 */
export function anonimlestir(okunan, ta) {
  const kosular = kosulariHazirla(okunan);
  for (const k of kosular) ta.ozgunleriTanit(k.metin);
  // Harf harf yazılmış koşularda (ABBYY'den geçmiş Web Tapu çıktısı) sözcükler
  // ancak satır birleşince görünür; özgün sayılmazlarsa takma ad olarak
  // kendileri seçilebilirdi (gerçek soyadı "değişmeden" kalırdı).
  ta.ozgunleriTanit(birlesikMetin(kosular.filter((k) => !k.donuk)).metin);
  const sayac = { kelime: 0, sayi: 0, kod: 0, koru: 0 };

  // 0) Bölüm başlığı satırları: hücreye girmez, sözcükleri korunur
  for (let i = 0; i < kosular.length;) {
    let j = i;
    while (j + 1 < kosular.length && kosular[j + 1].sayfa === kosular[i].sayfa && kosular[j + 1].y === kosular[i].y) j++;
    const satir = kosular.slice(i, j + 1);
    if (BOLUM_BASLIGI.test(satir.map((k) => k.metin).join('').replace(/\s+/g, ' ').trim())) {
      for (const k of satir) {
        k.bolumBasligi = true;
        for (const b of belirtecler(k.metin)) if (/^\p{L}+$/u.test(b.t)) ta.korunan.add(ust(b.t));
      }
    }
    i = j + 1;
  }

  // 1) Hücrelere grupla (sayfa + kenarlar)
  const hucreler = new Map();
  for (const k of kosular) {
    if (!k.hucre || k.bolumBasligi) continue;
    const h = k.hucre;
    const anahtar = `${k.sayfa}|${h.sol.toFixed(1)}|${h.sag.toFixed(1)}|${h.ust.toFixed(1)}|${h.alt.toFixed(1)}`;
    if (!hucreler.has(anahtar)) hucreler.set(anahtar, { anahtar, sayfa: k.sayfa, ...h, kosular: [], sira: k.sira });
    hucreler.get(anahtar).kosular.push(k);
  }
  for (const h of hucreler.values()) {
    h.metin = birlesikMetin(h.kosular).metin.replace(/\s+/g, ' ').trim();
  }
  let hucreListesi = [...hucreler.values()].sort((a, b) => a.sira - b.sira);

  // 2) Başlık satırları: aynı bantta en az iki başlık hücresi
  const basliklar = hucreListesi.filter((h) => baslikSinifi(h.metin));
  const satirlar = [];
  for (const h of basliklar) {
    let s = satirlar.find((r) => r.sayfa === h.sayfa && yakin(r.ust, h.ust) && yakin(r.alt, h.alt));
    if (!s) { s = { sayfa: h.sayfa, ust: h.ust, alt: h.alt, sira: h.sira, sutunlar: [] }; satirlar.push(s); }
    s.sutunlar.push({ sol: h.sol, sag: h.sag, sinif: baslikSinifi(h.metin), metin: h.metin });
  }
  const baslikSatirlari = satirlar.filter((s) => s.sutunlar.length >= 2);
  const baslikHucresi = new Set();
  for (const s of baslikSatirlari) {
    for (const h of hucreListesi) if (h.sayfa === s.sayfa && yakin(h.ust, s.ust) && yakin(h.alt, s.alt)) baslikHucresi.add(h);
  }
  // İki satırlı başlığın ayrı hücreye düşen alt satırı (VGM: "Ana Adı-" + "Baba Adı"):
  // hemen altındaki, aynı kenarlı hücre; üstüyle birlikte TAM bir başlık oluşturuyorsa
  for (const u of [...baslikHucresi]) {
    const d = hucreListesi.find((h) => h !== u && h.sayfa === u.sayfa && !baslikHucresi.has(h)
      && yakin(h.sol, u.sol) && yakin(h.sag, u.sag) && yakin(h.ust, u.alt));
    if (d && COK_SATIRLI_BASLIKLAR.has(baslikAnahtari(u.metin + d.metin))) baslikHucresi.add(d);
  }

  const basliklarSira = kosular.filter((k) => k.bolumBasligi).map((k) => k.sira);
  const sonBolumBasligi = (sira) => {
    let son = -1;
    for (const b of basliklarSira) if (b < sira) son = b;
    return son;
  };

  // 3) Veri hücrelerine sütun sınıfı: en yakın önceki başlık satırında aynı
  //    kenarlı sütun (çok sayfalı tablolarda başlık önceki sayfada kalabilir)
  for (const h of hucreListesi) {
    if (h.sinif || baslikHucresi.has(h)) continue;
    const sinir = sonBolumBasligi(h.sira);
    for (let i = baslikSatirlari.length - 1; i >= 0; i--) {
      const s = baslikSatirlari[i];
      if (s.sira > h.sira) continue;
      if (s.sira < sinir) break; // başka bölümün tablosu
      const sut = s.sutunlar.find((c) => yakin(c.sol, h.sol) && yakin(c.sag, h.sag));
      if (sut) { h.sinif = sut.sinif; break; }
    }
  }

  // 3a) VGM'nin ham "anahtar=değer" açıklaması (Şablon=…, Cümle=…, Malik/Lehtar=…)
  //     sütun sınırlarını aşan tek hücredir: sütunlara dağıtılmaz, açıklamadır.
  for (const h of hucreListesi) {
    if (!h.sinif && !baslikHucresi.has(h) && ANAHTAR_DEGER_RE.test(h.metin)) h.sinif = 'ACIKLAMA';
  }

  // 3b) Dikey çizgisi olmayan veri satırı (Web Tapu'da rehin satırları tek
  //     geniş hücre olarak çizilir): parçalar x konumlarıyla en yakın önceki
  //     başlık satırının sütunlarına dağıtılır ve her sütun ayrı işlenir.
  const sanal = [];
  for (const h of hucreListesi) {
    if (h.sinif || baslikHucresi.has(h)) continue;
    let satir = null;
    const sinir = sonBolumBasligi(h.sira);
    for (let i = baslikSatirlari.length - 1; i >= 0; i--) {
      const s = baslikSatirlari[i];
      if (s.sira > h.sira) continue;
      if (s.sira < sinir) break; // başka bölümün tablosu
      const sol = Math.min(...s.sutunlar.map((c) => c.sol)), sag = Math.max(...s.sutunlar.map((c) => c.sag));
      if (Math.min(sag, h.sag) - Math.max(sol, h.sol) > 0.5 * (h.sag - h.sol)) { satir = s; break; }
    }
    if (!satir) continue;
    const kapsanan = satir.sutunlar.filter((c) => c.sol >= h.sol - TOL && c.sag <= h.sag + TOL);
    if (kapsanan.length < 2) continue;
    const gruplar = new Map();
    for (const k of h.kosular) {
      const cx = k.x + k.w / 2;
      const sut = satir.sutunlar.find((c) => cx >= c.sol - TOL && cx <= c.sag + TOL);
      const anahtar = sut ? `${sut.sol}|${sut.sag}` : '-';
      if (!gruplar.has(anahtar)) gruplar.set(anahtar, { sinif: sut ? sut.sinif : null, kosular: [] });
      gruplar.get(anahtar).kosular.push(k);
    }
    h.bolundu = true;
    for (const g of gruplar.values()) {
      sanal.push({ ...h, kosular: g.kosular, sinif: g.sinif, bolundu: false, sira: g.kosular[0].sira,
        metin: birlesikMetin(g.kosular).metin.replace(/\s+/g, ' ').trim() });
    }
  }
  hucreListesi = hucreListesi.filter((h) => !h.bolundu).concat(sanal).sort((a, b) => a.sira - b.sira);

  // 4) Etiket -> değer hücreleri (tapu kaydı tablosu; sütun başlığı olmayan
  //    tablolar). Başlıktan sınıf almış hücre etiket sayılmaz: "... VKN:" ile
  //    biten bir alacaklı hücresi etiket değildir. Bilinen hassas
  //    etiketlerin değeri kendi sınıfını alır; diğer etiketlerin (Web Tapu'da
  //    ':' ile biten, bankada kalın yazılan) değeri KORU olur: nitelik,
  //    yüzölçüm, arsa payı gibi alanlara güvenlik ağı bile dokunmasın.
  const etiketHucresi = new Set();
  for (const h of hucreListesi) {
    // Yalnızca iki noktalık hücre (VGM'de etiketle değer arasında) etiket değildir
    if (baslikHucresi.has(h) || h.sinif || /^[:：]+$/.test(h.metin)) continue;
    const sinif = etiketSinifi(h.metin);
    const etiketBicimi = /:$/.test(h.metin) || (h.kosular.length && h.kosular.every((k) => k.kalin));
    if (!sinif && !etiketBicimi) continue;
    const d = degerHucresi(h, hucreListesi);
    if (!d || baslikHucresi.has(d) || etiketSinifi(d.metin)) continue;
    if (!sinif && d.kosular.every((k) => k.kalin)) continue; // iki etiket yan yana
    etiketHucresi.add(h);
    if (!d.sinif) d.sinif = sinif ? 'ETIKET:' + sinif : 'KORU';
  }

  for (const h of hucreListesi) for (const k of h.kosular) k.sinif = baslikHucresi.has(h) || etiketHucresi.has(h) ? 'BASLIK' : h.sinif;
  for (const k of kosular) if (k.bolumBasligi) k.sinif = 'BASLIK';

  // 4b) Çizgisiz "Etiket : değer" blokları (UYAP, TOKİ, VGM): hücresi olmayan
  //     ya da sınıfsız koşular; etiket korunur, değer etiketin sınıfını alır.
  const cizgisiz = cizgisizEtiketleriBul(kosular);
  for (const e of cizgisiz) {
    e.k.sinif = e.satirIci === null ? 'BASLIK' : e.sinif;
    for (const k of e.degerler) k.sinif = e.sinif;
  }
  // TOKİ rehin tablosu: "Alacaklılar" satırının altındaki "(SN:…) ÜNVAN" satırları
  for (const k of kosular) {
    if (k.donuk || k.bolumBasligi || !/^\(SN:\s*\d+\)/.test(k.metin.trim()) || k.sinif === 'KISI') continue;
    const ustte = kosular.some((a) => a.sayfa === k.sayfa && a.bolumBasligi && /^Alacaklılar$/.test(a.metin.trim())
      && a.y > k.y && a.y - k.y < 4 * k.boyut);
    if (ustte) { k.sinif = 'KISI'; cizgisiz.push({ k, sinif: 'KISI', satirIci: 0, tekKosu: true, degerler: [] }); }
  }

  // 5) Korunanlar: kişi bağlamı DIŞINDA geçen kelimeler (başlıklar, etiketler,
  // korunan değerler, tescil hücresindeki kurum ve edinme sebebi) hiçbir yerde
  // değiştirilmez. Böylece "NAKLİYAT" gibi bir kelime şirket adında eşlenip
  // nitelik alanında bozulmaz; tutarlılık için ad içinde de aynen kalır.
  for (const k of kosular) {
    if (k.sinif === 'BASLIK' || k.sinif === 'KORU' || k.sinif === 'TESCIL' || k.sinif === 'YEVMIYE') {
      for (const b of belirtecler(k.metin)) {
        if (/\p{L}/u.test(b.t)) for (const p of b.t.split(/[.'’/:()-]/)) if (p && /^\p{L}+$/u.test(p)) ta.korunan.add(ust(p));
      }
    }
  }

  // 6) Sınıf işleyicileri (önce tapu kaydı değerleri: sonraki eşlemeler bunlarla tutarlı olsun)
  const sirali = [...hucreListesi].sort((a, b) => (String(a.sinif).startsWith('ETIKET') ? 0 : 1) - (String(b.sinif).startsWith('ETIKET') ? 0 : 1) || a.sira - b.sira);
  for (const h of sirali) {
    if (!h.sinif || h.sinif === 'KORU') continue;
    const bm = birlesikMetin(h.kosular);
    switch (h.sinif) {
      case 'ETIKET:NO':
      case 'ETIKET:CILT':
      case 'ETIKET:SAYFA':
      case 'ETIKET:ADA':
      case 'ETIKET:PARSEL':
        numaralar(bm, ta, sayac);
        break;
      case 'ETIKET:CILTSAYFA':
      case 'ETIKET:ADAPARSEL':
        for (const b of belirtecler(bm.metin)) {
          if (!/^\d+(?:\/\d+)*$/.test(b.t)) continue;
          aralikDegistir(bm, b.bas, b.son, ta.birlesikSayiEsle(b.t));
          sayac.sayi++;
        }
        break;
      case 'ETIKET:YER':
        yerKelimeleri(bm, ta, sayac);
        break;
      case 'KISI':
        kimlikNumaralari(bm, ta, sayac);
        adaParselNumaralari(bm, ta, sayac); // lehtar bir parsel olabilir (irtifak)
        if (kurumMu(bm.metin)) { sayac.koru++; break; }
        kisiKelimeleri(bm, 0, bm.metin.length, ta, sayac);
        break;
      case 'NO':
        numaralar(bm, ta, sayac, { enAz: 2 });
        break;
      case 'TESCIL':
      case 'YEVMIYE':
        // Kurum adı ön geçişte korunanlara eklendi; yalnızca yevmiye değişir
        numaralar(bm, ta, sayac);
        tarihYevmiyeNumaralari(bm, ta, sayac);
        break;
      case 'TASINMAZ':
        tasinmazTarifi(bm, ta, sayac);
        break;
      case 'ACIKLAMA':
        aciklama(bm, ta, sayac);
        break;
      default:
        break;
    }
  }

  // 6b) Çizgisiz etiketlerin hassas değerleri
  for (const e of cizgisiz) {
    if (e.sinif === 'KORU') continue;
    const bm = e.satirIci !== null ? altBirlesik(e.k, e.satirIci) : birlesikMetin(e.degerler);
    if (bm.metin.trim()) cizgisizIsle(e.sinif, bm, ta, sayac);
  }

  // 7) Belge geneli: satırlar (tablo dışı metin dahil)
  const satirMetni = birlesikMetin(kosular.filter((k) => !k.donuk));
  kimlikNumaralari(satirMetni, ta, sayac);
  // Kurum raporunu oluşturan kişi: "… saat 15:34'da AD SOYAD tarafından oluşturulmuştur."
  for (const m of satirMetni.metin.matchAll(OLUSTURAN_RE)) {
    const bas = m.index + m[0].indexOf(m[1], m[0].indexOf('saat') + 6);
    kisiKelimeleri(satirMetni, bas, bas + m[1].length, ta, sayac);
  }
  // Kaydı Oluşturan: <AD SOYAD> ( <kurum> )
  for (const m of satirMetni.metin.matchAll(/Kaydı Oluşturan:\s*([^\n]*)/gu)) {
    const bas = m.index + m[0].length - m[1].length;
    const ic = m[1];
    const p = ic.indexOf('(');
    const kisiSon = p >= 0 ? p : ic.length;
    kisiKelimeleri(satirMetni, bas, bas + kisiSon, ta, sayac);
    if (p >= 0 && !kurumMu(ic.slice(p))) kisiKelimeleri(satirMetni, bas + p, bas + ic.length, ta, sayac);
  }
  // Doğrulama kodu
  for (const m of satirMetni.metin.matchAll(new RegExp(DOGRULAMA.source, 'gu'))) {
    aralikDegistir(satirMetni, m.index, m.index + m[1].length, ta.kodEsle(m[1]));
    sayac.kod++;
  }
  // Makbuz/Başvuru numaraları (Web Tapu üst bilgisi: başlığın altındaki satır)
  const satirListesi = satirMetni.metin.split('\n');
  let ofset = 0;
  for (let i = 0; i < satirListesi.length; i++) {
    if (/Makbuz No/.test(satirListesi[i]) && /Başvuru No/.test(satirListesi[i]) && i + 1 < satirListesi.length) {
      const bas = ofset + satirListesi[i].length + 1;
      const hedef = satirListesi[i + 1];
      // Dekont numarası (zaman damgası biçimi) korunur; yalnız saf rakam dizileri
      for (const b of belirtecler(hedef)) {
        if (/^\d+$/.test(b.t) && b.t.length >= 4) aralikDegistir(satirMetni, bas + b.bas, bas + b.son, ta.sayiEsle(b.t));
      }
    }
    ofset += satirListesi[i].length + 1;
  }

  // 8) Güvenlik ağı: eşlenmiş her kelime/numara belgenin her yerinde
  for (const k of kosular) {
    if (k.donuk || k.sinif === 'BASLIK' || k.sinif === 'KORU') continue;
    for (const b of belirtecler(k.metin)) {
      if (yeniMetin(k).slice(b.bas, b.son) !== k.metin.slice(b.bas, b.son)) continue; // zaten değişti
      const yeni = genelEsle(b.t, ta);
      if (yeni !== b.t) degistir(k, b.bas, b.son, yeni);
    }
  }

  // 9) Yeni metni koşuya yaz; değişen aralıkları işaretle (yazıcı bu
  //    aralıkları özgün konumlarına ve genişliklerine ayrı ayrı oturtur)
  const analar = new Set(kosular.map((k) => k.ana));
  for (const a of analar) {
    if (a.yeni === a.metin) continue;
    // Aralık belirteç düzeyindedir: takma adla özgünün tesadüfen aynı kalan
    // harfi ("Kerem"/"Deniz"deki 'e') kelimeyi bölmesin. Arada yalnızca
    // boşluk kalan iki aralık birleşir (salt boşluk bölümü yeni motorun
    // boşluk sezgisini bozar).
    const araliklar = [];
    for (const b of belirtecler(a.metin)) {
      if (a.metin.slice(b.bas, b.son) === a.yeni.slice(b.bas, b.son)) continue;
      const son = araliklar[araliklar.length - 1];
      if (son && /^\s*$/.test(a.metin.slice(son[1], b.bas))) son[1] = b.son; else araliklar.push([b.bas, b.son]);
    }
    a.o.degisen = araliklar;
    a.o.metin = a.yeni;
  }

  if (process.env.ANONIM_AYIKLA) {
    // Geliştirici için: hücre sınıfları (YEREL çıktı; gerçek değer içerir)
    for (const h of hucreListesi) console.error(`[hücre] s${h.sayfa} ${h.sol.toFixed(0)}-${h.sag.toFixed(0)} ${h.alt.toFixed(0)}-${h.ust.toFixed(0)} ${h.sinif || (baslikHucresi.has(h) ? 'BAŞLIK' : etiketHucresi.has(h) ? 'ETİKET' : '-')} ${JSON.stringify(h.metin.slice(0, 60))}`);
  }
  return {
    sayac,
    hucreSiniflari: hucreListesi.filter((h) => h.sinif).length,
    incele: inceleListesi(kosular, ta),
  };
}

function degerHucresi(etiket, liste) {
  const sagdaki = (h) => liste.find((d) => d !== h && d.sayfa === h.sayfa && yakin(d.sol, h.sag)
    && Math.min(d.ust, h.ust) - Math.max(d.alt, h.alt) > 0.5 * Math.min(d.ust - d.alt, h.ust - h.alt));
  const d = sagdaki(etiket);
  // VGM'de iki nokta kendi hücresindedir: değer onun sağındaki hücre
  if (d && /^[:：]+$/.test(d.metin)) return sagdaki(d) || d;
  return d;
}

// Mahalle/mevki: "ÖRNEKKÖY Mah." -> yer adı değişir, "Mah." kalır
function yerKelimeleri(bm, ta, sayac) {
  for (const b of belirtecler(bm.metin)) {
    const u = ust(b.t);
    if (GENEL_KORUNAN.has(u) || ta.korunan.has(u) || /^\d+$/.test(b.t)) continue;
    if (tekHarf(b.t)) continue;
    aralikDegistir(bm, b.bas, b.son, ta.belirtecEsle(b.t, 'yer'));
    sayac.kelime++;
  }
}

// "101 Ada", "6 Parsel", "101 ada 5 parsel" — ada/parsel numarası her
// bağlamda (taşınmaz tarifi, irtifak lehtarı, açıklama) aynı takma adı alır
export const ADA_PARSEL_RE = /(\d+)(\s*(?:Ada|ADA|ada|Parsel|PARSEL|parsel)(?![\p{L}]))/gu;
// Önde etiketli konum numaraları: "Cilt:10", "Sayfa: 892", "Pafta: 12"
export const KONUM_NO_RE = /((?:Cilt|CİLT|Sayfa|SAYFA|Pafta|PAFTA)[ \t]*:?[ \t]*)(\d+)(?![\d.,])/gu;
function adaParselNumaralari(bm, ta, sayac) {
  for (const m of bm.metin.matchAll(ADA_PARSEL_RE)) {
    if (/^0+$/.test(m[1])) continue;
    aralikDegistir(bm, m.index, m.index + m[1].length, ta.sayiEsle(m[1]));
    sayac.sayi++;
  }
  for (const m of bm.metin.matchAll(KONUM_NO_RE)) {
    const bas = m.index + m[1].length;
    aralikDegistir(bm, bas, bas + m[2].length, ta.sayiEsle(m[2]));
    sayac.sayi++;
  }
}

// İpoteğin konulduğu taşınmaz: "<kurum> - <MAHALLE> - (Aktif) - 1234 Parsel" ya da
// banka: "TMÖRNEKKÖY 101 Ada 2 Parsel blok: C/ ..."
function tasinmazTarifi(bm, ta, sayac) {
  adaParselNumaralari(bm, ta, sayac);
  // Önüne kısaltma yapışmış yer adı ("TM" + mahalle): yalnızca bilinen eşlemeler
  for (const b of belirtecler(bm.metin)) {
    if (!/^\p{Lu}{4,}$/u.test(b.t) || ta.korunan.has(ust(b.t)) || ta.kelime.has(ust(b.t))) continue;
    for (let n = 1; n <= 3; n++) {
      const govde = b.t.slice(n);
      const sahte = govde.length >= 3 ? ta.kelime.get(ust(govde)) : null;
      if (!sahte) continue;
      aralikDegistir(bm, b.bas + n, b.son, sahte);
      ta.altDize.set(ust(govde), sahte);
      sayac.kelime++;
      break;
    }
  }
}

function aciklama(bm, ta, sayac) {
  kimlikNumaralari(bm, ta, sayac);
  adaParselNumaralari(bm, ta, sayac);
  // "Alacaklı : <ad> )" ya da "Alacaklı : <ad> lehine haciz işlenmiştir."
  // Ad, büyük harfle başlayan kelimelerden oluşur; küçük harfle başlayan ilk
  // kelimede ("lehine", "adına"), kapanan parantezde ya da ';' de biter.
  for (const m of bm.metin.matchAll(KISI_BAGLAMI)) {
    const bas = m.index + m[0].length;
    let son = bas;
    const kalan = bm.metin.slice(bas);
    const kesme = kalan.search(/[);]/);
    const sinir = kesme >= 0 ? kesme : kalan.length;
    for (const b of belirtecler(kalan.slice(0, sinir))) {
      if (/^\p{Ll}/u.test(b.t)) break;
      son = bas + b.son;
    }
    if (son > bas && !kurumMu(bm.metin.slice(bas, son))) kisiKelimeleri(bm, bas, son, ta, sayac);
  }
  for (const m of bm.metin.matchAll(DOSYA_RE)) {
    const bas = m.index + m[1].length + 1;
    aralikDegistir(bm, bas, bas + m[2].length, ta.sayiEsle(m[2]));
    sayac.sayi++;
  }
  // Bağlamsız şirket adı ("… davası nedeniyle Örnek Gıda Ticaret Anonim Şirketi
  // hissesinin"): şirket ekinden önceki büyük harfle başlayan kelimeler
  for (const m of bm.metin.matchAll(SIRKET_RE)) {
    if (!kurumMu(m[1])) kisiKelimeleri(bm, m.index, m.index + m[1].length, ta, sayac);
  }
  // Yazı numarası: "… Vergi Dairesi nin 12/05/2023 tarih 123456 sayılı Haciz Yazısı"
  // (yalın numara; "2025/100 sayılı" dosya numarası yukarıda). "2942 Sayılı Kanun"
  // gibi kanun numarası "tarih" ile başlamadığı için kalır.
  for (const m of bm.metin.matchAll(TARIH_SAYILI_RE)) {
    const bas = m.index + m[0].length - m[1].length - m[2].length;
    aralikDegistir(bm, bas, bas + m[1].length, ta.sayiEsle(m[1]));
    sayac.sayi++;
  }
  // 32 haneli onaltılık belge kimliği (SGK haciz yazısı numarası)
  for (const m of bm.metin.matchAll(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g)) {
    aralikDegistir(bm, m.index, m.index + 32, ta.kodEsle(m[0]));
    sayac.kod++;
  }
}

// ---------------------------------------------------------------------------
// UYAP / TOKİ / VGM ekleri
// ---------------------------------------------------------------------------
const ANAHTAR_DEGER_RE = /(?:^|[\s,])(?:Şablon|Cümle|Malik\/Lehtar)=/u;
const TARIH_SAYILI_RE = /\btarih(?:li)?\s+(?:ve\s+)?(\d{2,})(\s+say[ıi]l[ıi])/giu;
const SIRKET_RE = /((?:\p{Lu}[\p{L}'’.&-]*\s+){1,8})(?=(?:Anonim|Limited|Kollektif|Komandit)\s+Şirketi|A\.\s?Ş\.|Ltd\.?\s*Şti)/gu;
const OLUSTURAN_RE = /saat\s+\d{1,2}[:.]\d{2}\S*\s+((?:[\p{L}.'’-]+\s+){0,4}[\p{L}.'’-]+)\s+tarafından\s+oluşturul/gu;

// "Satış-16/01/2024-3554", "27/09/2024 - 26014": tarihe bitişik yevmiye tek
// belirteçte kalır; numaralar() onu görmez.
function tarihYevmiyeNumaralari(bm, ta, sayac) {
  for (const m of bm.metin.matchAll(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s*-\s*(\d{2,})(?!\d)/g)) {
    const bas = m.index + m[0].length - m[2].length;
    aralikDegistir(bm, bas, bas + m[2].length, ta.sayiEsle(m[2]));
    sayac.sayi++;
  }
}

// Tek koşunun bir bölümü (satır içi "Etiket : değer") için birleşik metin
function altBirlesik(k, bas) {
  const harita = [];
  for (let i = bas; i < k.metin.length; i++) harita.push([k, i]);
  return { metin: k.metin.slice(bas), harita };
}

/**
 * Çizgisiz "Etiket : değer" çiftleri: etiket koşusu sözlükten tanınır, değeri
 * aynı satır bandında sağındaki koşulardır (iki noktalar atlanır; bir sonraki
 * etikete ya da büyük bir boşluğa kadar). "Zemin Tipi : AnaTasinmaz" gibi tek
 * koşuda yazılmış çift de tanınır (satirIci: değerin koşudaki başlangıcı).
 */
function cizgisizEtiketleriBul(kosular) {
  const sayfalar = new Map();
  for (const k of kosular) {
    if (k.donuk || k.bolumBasligi || !k.metin.trim()) continue;
    if (!sayfalar.has(k.sayfa)) sayfalar.set(k.sayfa, []);
    sayfalar.get(k.sayfa).push(k);
  }
  const sonuc = [];
  for (const liste of sayfalar.values()) {
    const etiketler = [];
    for (const k of liste) {
      // Etiket ya sınıfsız koşudur (UYAP, TOKİ) ya da değeri bulunamamış bir etiket
      // hücresi (VGM'de iki nokta ayrı hücrede olabilir); tablo başlığındaki "Malik"
      // gibi başlıkların sağındaki koşu da başlıktır, aşağıda değer sayılmaz.
      if (k.sinif && k.sinif !== 'BASLIK') continue;
      const t = k.metin.replace(/\s+/g, ' ').trim();
      const sinif = cizgisizEtiketSinifi(t);
      if (sinif) { etiketler.push({ k, sinif, satirIci: null }); continue; }
      if (k.sinif) continue;
      const m = t.match(/^(.+?)\s*:\s*(\S.*)$/);
      const s2 = m && cizgisizEtiketSinifi(m[1]);
      if (s2) etiketler.push({ k, sinif: s2, satirIci: k.metin.indexOf(':') + 1 });
    }
    const etiketKosusu = new Set(etiketler.map((e) => e.k));
    for (const e of etiketler) {
      if (e.satirIci !== null) { sonuc.push({ ...e, degerler: [] }); continue; }
      const { k } = e;
      const tol = 0.75 * k.boyut;
      const sag = k.x + k.w;
      const adaylar = liste.filter((x) => x !== k && Math.abs(x.y - k.y) <= tol && x.x >= sag - 1).sort((a, b) => a.x - b.x);
      const degerler = [];
      let son = null;
      for (const x of adaylar) {
        if (etiketKosusu.has(x)) break;
        if (/^[:：]+$/.test(x.metin.trim())) continue;
        // Sınıflanmış koşu (tablo hücresi, değeri zaten işlenmiş etiket) değer değildir
        if (x.sinif) break;
        if (son && x.x - (son.x + son.w) > Math.max(20, 3 * x.boyut)) break;
        degerler.push(x);
        son = x;
      }
      sonuc.push({ ...e, degerler });
    }
  }
  return sonuc;
}

function cizgisizIsle(sinif, bm, ta, sayac) {
  switch (sinif) {
    case 'NO':
      numaralar(bm, ta, sayac, { enAz: 2 });
      break;
    case 'CILTSAYFA':
    case 'ADAPARSEL':
      // "817 / 8" (boşluklu): her numara ayrı eşlenir. Boşluksuz "817/8" Web
      // Tapu gibi bileşik kaydedilirdi; boşluklu yazımda bileşik anahtar tek
      // başına "8" olur ve sızıntı denetimi onu her yerde arardı.
      for (const m of bm.metin.matchAll(/\d+/g)) {
        aralikDegistir(bm, m.index, m.index + m[0].length, ta.sayiEsle(m[0]));
        sayac.sayi++;
      }
      break;
    case 'YER':
      yerKelimeleri(bm, ta, sayac);
      break;
    case 'KISI':
      kimlikNumaralari(bm, ta, sayac);
      if (kurumMu(bm.metin)) { sayac.koru++; break; }
      kisiKelimeleri(bm, 0, bm.metin.length, ta, sayac);
      break;
    case 'TESCIL':
      numaralar(bm, ta, sayac);
      tarihYevmiyeNumaralari(bm, ta, sayac);
      break;
    case 'DOSYA':
      for (const m of bm.metin.matchAll(DOSYA_RE)) {
        const bas = m.index + m[1].length + 1;
        aralikDegistir(bm, bas, bas + m[2].length, ta.sayiEsle(m[2]));
        sayac.sayi++;
      }
      break;
    default:
      break;
  }
}

/** Güvenlik ağı eşlemesi: belirtecin daha önce verilmiş takma adı (varsa). */
export function genelEsle(t, ta) {
  const u = ust(t);
  if (ta.korunan.has(u)) return t;
  if (ta.birlesik.has(u)) return kalibaKoru(t, ta.birlesik.get(u));
  if (/^\p{L}+$/u.test(t)) return [...t].length > 1 && ta.kelime.has(u) ? ta.kelimeEsle(t) : t;
  if (/^\d+$/.test(t)) return t.length >= 4 && ta.sayi.has(t) ? ta.sayi.get(t) : t;
  // Bileşik belirteç ("Abc.Örn.San"): harf parçaları tek tek; sayı parçalarına
  // dokunulmaz (tarihin yıl kısmı bir yevmiyeyle çakışabilir)
  if (/\p{L}/u.test(t)) {
    return t.replace(/\p{L}+/gu, (p) => ([...p].length > 1 && ta.kelime.has(ust(p)) && !ta.korunan.has(ust(p)) ? ta.kelimeEsle(p) : p));
  }
  return t;
}

function kalibaKoru(ornek, sahteUst) {
  // Bileşik belirteçte harf kalıbı: her harf kendi büyük/küçük hâlini korur
  const a = [...ornek], s = [...sahteUst];
  if (a.length !== s.length) return ornek;
  return s.map((c, i) => (a[i] === ust(a[i]) ? c : c.toLocaleLowerCase('tr-TR'))).join('');
}

// Elle gözden geçirilecekler: açıklama sütunundaki ya da tablo dışındaki,
// eşlenmemiş, tamamı büyük harf kelimeler (olası unutulmuş ad). Kurum
// adları ve sabit belge metni de çıkabilir; bu bir hata değil, rapordur.
function inceleListesi(kosular, ta) {
  const say = new Map();
  for (const k of kosular) {
    if (k.donuk || (k.sinif && k.sinif !== 'ACIKLAMA')) continue;
    for (const b of belirtecler(yeniMetin(k))) {
      if (!/^\p{Lu}{3,}$/u.test(b.t)) continue;
      const u = ust(b.t);
      if (ta.kullanilan.has(u) || ta.korunan.has(u) || HUKUKI_TERIMLER.has(u) || GENEL_KORUNAN.has(u) || BELGE_SOZLUGU.has(u)) continue;
      if ([...ta.altDize.values()].some((v) => u.endsWith(v))) continue;
      say.set(b.t, (say.get(b.t) || 0) + 1);
    }
  }
  return [...say.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}×${n}`);
}
