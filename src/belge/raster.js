/**
 * Raster (piksel) işlemleri: taranmış sayfanın görüntüsünü OCR'a hazırlar ve
 * tablo çizgilerini görüntüden çıkarır.
 *
 * Saf işlevlerdir (G/Ç, tuval, işçi yok); gri görüntü üzerinde çalışırlar:
 *   d: Uint8Array (satır satır, 0 siyah … 255 beyaz), w × h piksel.
 * Böylece birim testleri sentetik görüntülerle, hızlıca yazılabilir.
 *
 * Neden ayrı bir katman: metin katmanı olan PDF'te tablo çizgileri pdf.js'in
 * yol işlemlerinden gelir (pdf.js). Taranmış sayfada aynı çizgiler yalnızca
 * pikseldir; ayrıştırıcıların (tablo.js, webtapu.js, banka.js) değişmeden
 * çalışabilmesi için onları burada uzun ince koyu koşulardan geri kurarız.
 */

// Çizgi aramada "koyu" sayılan gri düzey (seviye ayarından sonra)
const KOYU = 150;

/** RGBA (tuval) verisini gri düzeye çevirir (ITU-R BT.601 ağırlıkları). */
export function rgbaGri(rgba, w, h) {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < d.length; i += 4, j++) {
    d[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114 + 500) / 1000;
  }
  return d;
}

/**
 * Kâğıt ve mürekkep düzeyini histogramdan kestirir; açık gri öğelerin
 * (çapraz "BİLGİ AMAÇLIDIR" filigranı, başlık hücrelerinin gri zemini) hangi
 * düzeyin üstünde kaldığını söyler.
 *
 *   kagit    : en kalabalık açık ton (zemin)
 *   murekkep : en koyu %1'lik dilim (yazı)
 *   ust      : bu düzeyin üstü beyaza çekilir
 *   alt      : bu düzeyin altı siyaha çekilir
 *
 * Web Tapu'da filigran ve hücre zemini yazıdan çok açık, zeminden biraz
 * koyudur (kâğıt ~250, zemin ~221, filigran ~226, yazı ~0). Zemin ile
 * mürekkep arasındaki ikinci bir tepe (filigran/hücre zemini kümesi) bulunursa
 * kesim onun altına çekilir: koyu basılmış bir fotokopide de filigran silinir.
 */
export function seviyeler(d) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i++) hist[d[i]]++;
  let kagit = 255, enCok = -1;
  for (let g = 128; g < 256; g++) if (hist[g] > enCok) { enCok = hist[g]; kagit = g; }
  let toplam = 0, murekkep = 0;
  const yuzdeBir = d.length * 0.01;
  for (let g = 0; g < 256; g++) { toplam += hist[g]; if (toplam >= yuzdeBir) { murekkep = g; break; } }
  if (kagit - murekkep < 40) murekkep = Math.max(0, kagit - 40); // neredeyse boş sayfa
  const aralik = kagit - murekkep;
  let ust = Math.round(kagit - 0.15 * aralik);
  // İkinci tepe: zeminin 8 düzey altından aralığın %55'ine kadar; nüfusu
  // anlamlı (sayfanın en az %0,5'i) olan en büyük küme
  let tepe = -1, tepeNufus = 0;
  for (let g = kagit - 8; g >= murekkep + 0.45 * aralik; g--) {
    const n = hist[g - 1] + hist[g] + hist[g + 1];
    if (n > tepeNufus) { tepeNufus = n; tepe = g; }
  }
  if (tepe > 0 && tepeNufus >= d.length * 0.005) ust = Math.min(ust, tepe - 12);
  const alt = Math.round(murekkep + 0.12 * aralik);
  return { kagit, murekkep, ust: Math.max(alt + 20, ust), alt };
}

/**
 * Seviye ayarı (yerinde): ust üstü beyaz, alt altı siyah, arası doğrusal.
 * Filigran ve gri zeminler silinir; yazının kenar yumuşatması korunur
 * (tam ikilileştirme ince harf ayrıntısını yiyebiliyordu).
 */
export function seviyeAyarla(d, { ust, alt }) {
  const tablo = new Uint8Array(256);
  for (let g = 0; g < 256; g++) {
    tablo[g] = g >= ust ? 255 : g <= alt ? 0 : Math.round(((g - alt) * 255) / (ust - alt));
  }
  for (let i = 0; i < d.length; i++) d[i] = tablo[d[i]];
  return d;
}

/**
 * Eğim (derece): koyu piksellerin yatay izdüşümü hangi açıda en keskinse
 * (tablo çizgileri ve metin satırları üst üste biniyorsa) o açı. Pozitif açı,
 * içeriğin saat yönünde döndüğünü (sağa doğru aşağı indiğini) gösterir.
 * Hız için her üçüncü sütun örneklenir (satırlar DEĞİL: satır atlanırsa 0°'de
 * bütün örnekler çift kovalara düşer ve puan yapay olarak 0°'de tepe yapar);
 * kaba (0,1°) sonra ince (0,01°) tarama.
 */
export function egimBul(d, w, h, { enCok = 4 } = {}) {
  const xs = [], ys = [];
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x += 3) if (d[o + x] < KOYU) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 400) return 0;
  const ofset = Math.ceil(Math.tan((enCok * Math.PI) / 180) * w) + 2;
  const kova = new Float64Array(h + 2 * ofset + 2);
  const puan = (aci) => {
    const t = Math.tan((aci * Math.PI) / 180);
    kova.fill(0);
    for (let i = 0; i < xs.length; i++) kova[Math.round(ys[i] - xs[i] * t) + ofset]++;
    let s = 0;
    for (let j = 0; j < kova.length; j++) s += kova[j] * kova[j];
    return s;
  };
  let enIyi = 0, enIyiPuan = puan(0);
  for (let a = -enCok; a <= enCok + 1e-9; a += 0.1) {
    const p = puan(a);
    if (p > enIyiPuan * 1.000001) { enIyiPuan = p; enIyi = a; }
  }
  const kaba = enIyi;
  for (let a = kaba - 0.1; a <= kaba + 0.1 + 1e-9; a += 0.01) {
    const p = puan(a);
    if (p > enIyiPuan * 1.000001) { enIyiPuan = p; enIyi = a; }
  }
  return Math.round(enIyi * 100) / 100;
}

// ---------------------------------------------------------------------------
// Tablo çizgileri
// ---------------------------------------------------------------------------
// Bir satırdaki (ya da sütundaki) koyu koşular; aradaki en çok `bosluk`
// piksellik açıklık (JPEG gürültüsü, ince çizginin kenar yumuşatması) koşuyu
// bölmez. Dönüş: düz dizi [bas, son, konum, bas, son, konum, …].
function yatayKosular(d, w, h, enKisa, bosluk) {
  const out = [];
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let bas = -1, son = -1;
    for (let x = 0; x < w; x++) {
      if (d[o + x] >= KOYU) continue;
      if (bas < 0 || x - son > bosluk + 1) {
        if (bas >= 0 && son - bas + 1 >= enKisa) out.push(bas, son, y);
        bas = x;
      }
      son = x;
    }
    if (bas >= 0 && son - bas + 1 >= enKisa) out.push(bas, son, y);
  }
  return out;
}

// Sütun koşuları satır satır taranır (bellek sırasına uygun): her sütunun
// açık koşusu Int32Array'lerde tutulur.
function dikeyKosular(d, w, h, enKisa, bosluk) {
  const out = [];
  const bas = new Int32Array(w).fill(-1);
  const son = new Int32Array(w).fill(-1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      if (d[o + x] >= KOYU) continue;
      if (bas[x] < 0 || y - son[x] > bosluk + 1) {
        if (bas[x] >= 0 && son[x] - bas[x] + 1 >= enKisa) out.push(bas[x], son[x], x);
        bas[x] = y;
      }
      son[x] = y;
    }
  }
  for (let x = 0; x < w; x++) if (bas[x] >= 0 && son[x] - bas[x] + 1 >= enKisa) out.push(bas[x], son[x], x);
  return out;
}

// Komşu satırlardaki (sütunlardaki) örtüşen koşuları tek çizgi parçasında
// toplar. Kalınlık, parçanın koyu piksel alanının uzunluğuna oranıdır:
// eğimi tam düzeltilmemiş ince bir çizgi merdiven gibi çok satıra yayılır,
// satır sayısı onu kalın bir dolgu gibi gösterirdi. Kenar yumuşatmasından
// gelen kısa kenar koşuları uçları belirlemez (en uzun koşunun yarısından
// kısa olanlar uç hesabına girmez).
function kosulariTopla(duz) {
  const kosular = [];
  for (let i = 0; i < duz.length; i += 3) kosular.push({ bas: duz[i], son: duz[i + 1], konum: duz[i + 2] });
  kosular.sort((a, b) => a.konum - b.konum || a.bas - b.bas);
  const gruplar = [];
  let etkin = [];
  for (const k of kosular) {
    etkin = etkin.filter((g) => g.sonKonum >= k.konum - 1);
    let hedef = null;
    for (const g of etkin) {
      const ortak = Math.min(g.son, k.son) - Math.max(g.bas, k.bas);
      if (ortak >= 0.5 * Math.min(g.son - g.bas, k.son - k.bas)) { hedef = g; break; }
    }
    if (!hedef) {
      hedef = { bas: k.bas, son: k.son, ilkKonum: k.konum, sonKonum: k.konum, kosular: [] };
      gruplar.push(hedef);
      etkin.push(hedef);
    }
    hedef.kosular.push(k);
    hedef.bas = Math.min(hedef.bas, k.bas);
    hedef.son = Math.max(hedef.son, k.son);
    hedef.sonKonum = k.konum;
  }
  return gruplar.map((g) => {
    const enUzun = Math.max(...g.kosular.map((k) => k.son - k.bas));
    const ana = g.kosular.filter((k) => k.son - k.bas >= enUzun * 0.5);
    const agirlik = ana.reduce((t, k) => t + (k.son - k.bas + 1), 0);
    const konum = ana.reduce((t, k) => t + k.konum * (k.son - k.bas + 1), 0) / agirlik;
    const bas = Math.min(...ana.map((k) => k.bas));
    const son = Math.max(...ana.map((k) => k.son));
    const alan = g.kosular.reduce((t, k) => t + (k.son - k.bas + 1), 0);
    return {
      bas,
      son,
      konum,
      kalinlik: Math.max(1, Math.round(alan / (son - bas + 1))),
      yayilim: g.sonKonum - g.ilkKonum + 1,
    };
  });
}

/**
 * Tablo çizgilerini bulur (piksel cinsinden).
 *
 * Kurallar (olcek: pt başına piksel, 300 dpi'de ~4,17):
 *   - kalınlığı 3 pt'yi aşan koyu bant çizgi değil dolgudur (logo kutusu, kalın şerit);
 *   - uzun yatay (≥ 30 pt) ve uzun dikey (≥ 36 pt) parçalar doğrudan çizgidir;
 *   - daha kısa parçalar ancak iki ucu da kabul edilmiş dik çizgilere
 *     değiyorsa çizgidir (tek satırlık hücrenin kenarı). Harf gövdeleri
 *     ("l", "İ", "|") hücre içinde boşlukla çevrili olduğundan tablo
 *     kenarına değmez; çizgi sanılıp sütun sınırı üretmezler.
 *
 * @returns {{ yatay: {x0,x1,y,k}[], dikey: {x,y0,y1,k}[] }} piksel
 */
export function cizgiBul(d, w, h, { olcek = 300 / 72 } = {}) {
  const pt = (n) => Math.max(1, Math.round(n * olcek));
  const bosluk = Math.max(1, Math.round(0.5 * olcek));
  const enKalin = pt(3);
  const tol = pt(2.5);
  const parcalarY = kosulariTopla(yatayKosular(d, w, h, pt(6), bosluk))
    .filter((p) => p.kalinlik <= enKalin)
    .map((p) => ({ x0: p.bas, x1: p.son, y: p.konum, k: p.kalinlik }));
  const parcalarD = kosulariTopla(dikeyKosular(d, w, h, pt(5), bosluk))
    .filter((p) => p.kalinlik <= enKalin)
    .map((p) => ({ x: p.konum, y0: p.bas, y1: p.son, k: p.kalinlik }));

  const yatay = parcalarY.filter((p) => p.x1 - p.x0 >= pt(30));
  const dikey = parcalarD.filter((p) => p.y1 - p.y0 >= pt(36));
  const yatayaDeger = (x, y) => yatay.some((c) => Math.abs(c.y - y) <= tol && x >= c.x0 - tol && x <= c.x1 + tol);
  const dikeyeDeger = (x, y) => dikey.some((c) => Math.abs(c.x - x) <= tol && y >= c.y0 - tol && y <= c.y1 + tol);
  // Kısa parçalar: iki ucu da kabul edilmiş çizgilere değmeli (iki tur:
  // kısa dikeyin onayı kısa yatayın onayına dayanabilir)
  for (let tur = 0; tur < 2; tur++) {
    for (const p of parcalarD) {
      if (dikey.includes(p)) continue;
      if (yatayaDeger(p.x, p.y0) && yatayaDeger(p.x, p.y1)) dikey.push(p);
    }
    for (const p of parcalarY) {
      if (yatay.includes(p)) continue;
      if (dikeyeDeger(p.x0, p.y) && dikeyeDeger(p.x1, p.y)) yatay.push(p);
    }
  }
  return { yatay, dikey };
}

/**
 * Bulunan çizgileri görüntüden siler (yerinde, beyaza boyar). Tesseract
 * hücre kenarını "|", "l", "—" diye okuyup komşu kelimeye yapıştırıyordu
 * ("Ada/Parsel" → "AdalfParsel"); çizgiler ayrıca bilindiği için OCR'a
 * gerekmez.
 */
export function cizgileriSil(d, w, h, { yatay, dikey }) {
  // Kenar yumuşatması ve JPEG hâlesi çizginin iki yanına taşar: kalınlığın
  // yarısı kadar ek pay (en az 2 piksel)
  for (const c of yatay) {
    const pay = Math.max(2, Math.ceil(c.k / 2));
    const y0 = Math.max(0, Math.floor(c.y - c.k / 2) - pay);
    const y1 = Math.min(h - 1, Math.ceil(c.y + c.k / 2) + pay);
    const x0 = Math.max(0, c.x0 - pay), x1 = Math.min(w - 1, c.x1 + pay);
    for (let y = y0; y <= y1; y++) d.fill(255, y * w + x0, y * w + x1 + 1);
  }
  for (const c of dikey) {
    const pay = Math.max(2, Math.ceil(c.k / 2));
    const x0 = Math.max(0, Math.floor(c.x - c.k / 2) - pay);
    const x1 = Math.min(w - 1, Math.ceil(c.x + c.k / 2) + pay);
    const y0 = Math.max(0, c.y0 - pay), y1 = Math.min(h - 1, c.y1 + pay);
    for (let y = y0; y <= y1; y++) d.fill(255, y * w + x0, y * w + x1 + 1);
  }
  return d;
}

/**
 * Benek temizliği (yerinde): yalıtık, çok küçük koyu lekeleri siler.
 *
 * Tarayıcı camındaki toz, fotokopi lekesi ya da faks gürültüsü OCR'ı iki
 * yoldan bozuyordu: (1) Tesseract leke pikselini en yakın kelimeye katıyor,
 * kelime kutusu yukarı/aşağı uzuyor; kutudan kestirilen taban kayınca bölüm
 * başlığı iki satıra bölünüyor ve ayrıştırıcı bölümü hiç bulamıyordu;
 * (2) boş hücredeki leke "N", "V", "." diye okunup değere karışıyordu.
 *
 * Leke, yazıdan iki özelliğiyle ayrılır: çok küçüktür (300 dpi'de 1–4 piksel;
 * en küçük yazı öğesi olan nokta ~11 piksel) ve yalıtıktır (nokta, i'nin
 * noktası ya da ş'nin çengeli harfinin ~1 pt yakınında durur). Görüntü
 * `s` piksellik hücrelere bölünür; 2×2 hücrelik bir pencerenin koyu piksel
 * sayısı `enCokAlan`ı aşmıyor ve çevresindeki 12 hücre bomboşsa penceredeki
 * her şey silinir. Pencere kaydırılarak her konumda denenir: hücre sınırına
 * düşen leke de bir pencereye sığar. Yalıtım yarıçapı en az `s` pikseldir.
 *
 * @returns {number} silinen pencere sayısı
 */
export function benekSil(d, w, h, { olcek = 300 / 72 } = {}) {
  const s = Math.max(3, Math.round(1.5 * olcek));
  const enCokAlan = Math.max(2, Math.round(0.45 * olcek * olcek));
  const gw = Math.ceil(w / s), gh = Math.ceil(h / s);
  const say = new Uint32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const o = y * w, go = Math.floor(y / s) * gw;
    for (let x = 0; x < w; x++) if (d[o + x] < 128) say[go + Math.floor(x / s)]++;
  }
  const hucre = (cx, cy) => (cx < 0 || cy < 0 || cx >= gw || cy >= gh ? 0 : say[cy * gw + cx]);
  let silinen = 0;
  for (let cy = 0; cy + 1 < gh; cy++) {
    for (let cx = 0; cx + 1 < gw; cx++) {
      const toplam = hucre(cx, cy) + hucre(cx + 1, cy) + hucre(cx, cy + 1) + hucre(cx + 1, cy + 1);
      if (!toplam || toplam > enCokAlan) continue;
      let bos = true;
      for (let yy = cy - 1; yy <= cy + 2 && bos; yy++) {
        for (let xx = cx - 1; xx <= cx + 2; xx++) {
          if (yy >= cy && yy <= cy + 1 && xx >= cx && xx <= cx + 1) continue;
          if (hucre(xx, yy)) { bos = false; break; }
        }
      }
      if (!bos) continue;
      // Penceredeki her şey (lekenin gri hâlesi dahil) beyaza; komşu yazı en
      // az bir hücre uzakta olduğundan onun kenar yumuşatmasına dokunulmaz
      const x0 = cx * s, x1 = Math.min(w, (cx + 2) * s);
      for (let y = cy * s, y1 = Math.min(h, (cy + 2) * s); y < y1; y++) d.fill(255, y * w + x0, y * w + x1);
      say[cy * gw + cx] = 0; say[cy * gw + cx + 1] = 0; say[(cy + 1) * gw + cx] = 0; say[(cy + 1) * gw + cx + 1] = 0;
      silinen++;
    }
  }
  return silinen;
}

/** Gri görüntüyü PGM (P5) olarak kodlar: Leptonica sıkıştırmasız okur, PNG kodlamasından ~20 kat hızlı. */
export function pgm(d, w, h) {
  return Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`, 'ascii'), Buffer.from(d.buffer, d.byteOffset, d.byteLength)]);
}

/**
 * Gri görüntüyü tam sayı olmayan bir oranla büyütür (çift doğrusal).
 * Düşük çözünürlüklü gömülü görsellerde yazı yüksekliği ~20 pikselin altına
 * düşünce Tesseract'ın güveni belirgin düşüyor; büyütmek bunu geri kazandırır.
 */
export function buyut(d, w, h, oran) {
  const W = Math.max(1, Math.round(w * oran)), H = Math.max(1, Math.round(h * oran));
  const out = new Uint8Array(W * H);
  for (let Y = 0; Y < H; Y++) {
    const sy = Math.min(h - 1, Math.max(0, (Y + 0.5) / oran - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
    for (let X = 0; X < W; X++) {
      const sx = Math.min(w - 1, Math.max(0, (X + 0.5) / oran - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
      const ust = d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx;
      const alt = d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx;
      out[Y * W + X] = ust * (1 - fy) + alt * fy + 0.5;
    }
  }
  return { d: out, w: W, h: H };
}

/**
 * Görüntüyü saat yönünde 90, 180 ya da 270 derece döndürür (yan ya da ters
 * taranmış sayfa için). 90/270'te genişlik ile yükseklik yer değiştirir.
 * Saat yönünde 90°: eski (x, y) → yeni (h − 1 − y, x).
 */
export function dondur(d, w, h, aci) {
  const out = new Uint8Array(w * h);
  if (aci === 180) {
    for (let i = 0, n = w * h; i < n; i++) out[i] = d[n - 1 - i];
    return { d: out, w, h };
  }
  if (aci === 90) {
    for (let y = 0; y < h; y++) for (let x = 0, o = y * w; x < w; x++) out[x * h + (h - 1 - y)] = d[o + x];
    return { d: out, w: h, h: w };
  }
  if (aci === 270) {
    for (let y = 0; y < h; y++) for (let x = 0, o = y * w; x < w; x++) out[(w - 1 - x) * h + y] = d[o + x];
    return { d: out, w: h, h: w };
  }
  return { d: d.slice(), w, h };
}

/** Görüntüyü tam sayı oranla küçültür (kutu ortalaması; yön denemesi için hızlı önizleme). */
export function kucult(d, w, h, oran = 2) {
  const W = Math.max(1, Math.floor(w / oran)), H = Math.max(1, Math.floor(h / oran));
  const out = new Uint8Array(W * H);
  const n = oran * oran;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      let t = 0;
      for (let dy = 0; dy < oran; dy++) {
        const o = (Y * oran + dy) * w + X * oran;
        for (let dx = 0; dx < oran; dx++) t += d[o + dx];
      }
      out[Y * W + X] = (t / n + 0.5) | 0;
    }
  }
  return { d: out, w: W, h: H };
}

// ---------------------------------------------------------------------------
// Bağlı bileşenler ve eğik çizgi ("/") sınaması
// ---------------------------------------------------------------------------
/**
 * Dikdörtgen içindeki koyu bağlı bileşenler (8-komşuluk), sayfa pikseli cinsinden.
 * Her bileşen satır satır x listesi taşır (şekil sınamaları için).
 * @returns {{ x0, y0, x1, y1, alan, satirlar: Map<number, number[]> }[]}
 */
export function bilesenler(d, w, { x0, y0, x1, y1 }, esik = 128) {
  const bw = x1 - x0, bh = y1 - y0;
  if (bw <= 0 || bh <= 0) return [];
  const etiket = new Int32Array(bw * bh).fill(-1);
  const koyu = (i) => d[(y0 + Math.floor(i / bw)) * w + x0 + (i % bw)] < esik;
  const out = [];
  for (let i = 0; i < bw * bh; i++) {
    if (etiket[i] >= 0 || !koyu(i)) continue;
    const no = out.length;
    const b = { x0: Infinity, y0: Infinity, x1: -1, y1: -1, alan: 0, satirlar: new Map() };
    const yigin = [i];
    etiket[i] = no;
    while (yigin.length) {
      const j = yigin.pop();
      const jx = j % bw, jy = (j - jx) / bw;
      const px = x0 + jx, py = y0 + jy;
      b.alan++;
      if (px < b.x0) b.x0 = px;
      if (px > b.x1) b.x1 = px;
      if (py < b.y0) b.y0 = py;
      if (py > b.y1) b.y1 = py;
      if (!b.satirlar.has(py)) b.satirlar.set(py, []);
      b.satirlar.get(py).push(px);
      for (let dy = -1; dy <= 1; dy++) {
        const ny = jy + dy;
        if (ny < 0 || ny >= bh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = jx + dx;
          if (nx < 0 || nx >= bw) continue;
          const n = ny * bw + nx;
          if (etiket[n] < 0 && koyu(n)) { etiket[n] = no; yigin.push(n); }
        }
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * Bileşen eğik çizgi ("/") mi: satır boyunda, ince (her satırda tek ve dar
 * bir koşu), sağ üstten sol alta doğrusal inen bir çizgi. "1", "l", "I" dik
 * durur; "7"nin üst çubuğu, "4"ün yatay kolu, "V/A/y"nin iki kolu ayrı koşu
 * ya da geniş satır verir; "(" doğrusal değildir.
 * @param {object} b    bilesenler() öğesi
 * @param {number} yuk  satır yüksekliği (piksel; Tesseract satır yüksekliği)
 */
export function egikCizgiMi(b, yuk) {
  const cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1;
  if (ch < 0.55 * yuk || ch > 1.4 * yuk || cw < 0.15 * ch || cw > 0.8 * ch) return false;
  let satir = 0, tek = 0, enGenis = 0;
  let n = 0, sy = 0, sx = 0, syy = 0, sxy = 0, sxx = 0;
  for (const [y, xler] of b.satirlar) {
    xler.sort((a, c) => a - c);
    let kosu = 1;
    for (let k = 1; k < xler.length; k++) if (xler[k] - xler[k - 1] > 1) kosu++;
    satir++;
    if (kosu === 1) tek++;
    enGenis = Math.max(enGenis, xler[xler.length - 1] - xler[0] + 1);
    const x = (xler[0] + xler[xler.length - 1]) / 2;
    n++; sy += y; sx += x; syy += y * y; sxy += x * y; sxx += x * x;
  }
  if (tek < 0.9 * satir || enGenis > 0.5 * cw) return false;
  const vy = syy - (sy * sy) / n, vx = sxx - (sx * sx) / n, cxy = sxy - (sx * sy) / n;
  if (vy <= 0 || vx <= 0) return false;
  const egim = -cxy / vy; // y aşağı arttıkça x'in azalma hızı
  const r = -cxy / Math.sqrt(vx * vy);
  return egim >= 0.12 && egim <= 0.9 && r >= 0.95;
}
