/**
 * Karşılama kedisinin ASCII ızgaralarını üretir:
 *   scripts/kedi/kaynak.jpg  → public/js/kedi-veri.js
 *   scripts/kedi/yilbasi.jpg → public/js/kedi-yilbasi-veri.js  (şapkalı; aralık ve ocak başı)
 *
 *   npm run kedi-uret
 *
 * Görsel bu site için üretildi (telifli bir eserin kopyası değil). Her hücre 64 renklik,
 * parlaklığa göre sıralı bir palete iner ve tek karakterle (base64 alfabesi) yazılır; sıra
 * numarası hem rengi hem de çizilecek karakterin yoğunluğunu verir. Çalışma anında görsel yok.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SUTUN = 180, SATIR = 108;          // hücre en/boy oranı 0,6 (tek aralıklı yazı)
const RENK = 64, BOS_ESIK = 0.085;
const ALFABE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
// Doygun renk (kırmızı şapka) parlaklık formülünde karanlık çıkar; göz öyle görmez
const isik = (r, g, b) => Math.max(lum(r, g, b), (0.72 * Math.max(r, g, b)) / 255);
const kis = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

async function hucreler(kaynak) {
  const im = await loadImage(fs.readFileSync(kaynak));
  const c = createCanvas(im.width, im.height), x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  const { data } = x.getImageData(0, 0, im.width, im.height);
  const out = [];
  for (let r = 0; r < SATIR; r++) for (let s = 0; s < SUTUN; s++) {
    const x0 = Math.floor(s * im.width / SUTUN), x1 = Math.max(x0 + 1, Math.floor((s + 1) * im.width / SUTUN));
    const y0 = Math.floor(r * im.height / SATIR), y1 = Math.max(y0 + 1, Math.floor((r + 1) * im.height / SATIR));
    let R = 0, G = 0, B = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let k = x0; k < x1; k++) { const i = (y * im.width + k) * 4; R += data[i]; G += data[i + 1]; B += data[i + 2]; n++; }
    out.push([R / n, G / n, B / n]);
  }
  return out;
}

/**
 * Ton eğrisi + hafif yerel karşıtlık. Tonu karakterden çok RENK taşır (karakterler sık dokuludur);
 * bu yüzden burada yalnız gölgeler derinleşir, kıl ve pati kenarları biraz belirginleşir.
 */
function keskinlestir(h, yaricap = 6, guc = 0.72) {
  const L = h.map((p) => isik(...p));
  return h.map((p, i) => {
    const r = Math.floor(i / SUTUN), s = i % SUTUN;
    let t = 0, n = 0;
    for (let dy = -yaricap; dy <= yaricap; dy++) for (let dx = -yaricap; dx <= yaricap; dx++) {
      const y = r + Math.round(dy * 0.6), k = s + dx;
      if (y < 0 || y >= SATIR || k < 0 || k >= SUTUN) continue;
      t += L[y * SUTUN + k]; n++;
    }
    // Pembe yerlerde (burun, kulak içi) karşıtlık kısılır: beyaz tüyün yanında kararıp kaybolmasınlar
    const pembe = kis(((Math.max(...p) - Math.min(...p)) / Math.max(...p, 1) - 0.24) / 0.12) * (L[i] > 0.2 ? 1 : 0);
    const v = kis((L[i] + guc * (1 - 0.85 * pembe) * (L[i] - t / n) - 0.03) / 0.88 + 0.06 * pembe);
    // Kollar ışığın arkasında kalır: aşağı doğru biraz açılır ki tüy ve kenar okunsun
    const egri = kis(Math.pow(v, 0.84) * (1.04 + 0.3 * kis(((r + 0.5) / SATIR - 0.5) / 0.3)));
    // Gövde alttan ve yanlardan kadraj dışına taşar: kesik durmasın, karanlığa karışsın
    const yum = (a) => a * a * (3 - 2 * a);
    const kose = Math.hypot(Math.max(0, Math.abs((s + 0.5) / SUTUN - 0.5) - 0.3) / 0.2, Math.max(0, (r + 0.5) / SATIR - 0.8) / 0.2);
    const solma = yum(kis((SATIR - r) / 19)) * yum(kis((1.12 - kose) / 0.45));
    // Sarı döküm alınır: krem tüy, soluk pembe-lila gölge
    const [R, G, B] = [p[0] * 0.98, p[1] * 0.93, p[2] * 1.1], g = lum(R, G, B) * 255;
    const oran = (egri * solma) / Math.max(isik(R, G, B), 0.02);
    return [R, G, B].map((k) => kis((g + (k - g) * 1.22) * oran, 0, 255));
  });
}

/** Tüy kumlanmasını düzler, kenarları korur: yalnız yakın parlaklıktaki komşularla ortalama. */
function duzle(h, tur = 2, fark = 0.1) {
  for (let n = 0; n < tur; n++) {
    const L = h.map((p) => lum(...p));
    h = h.map((p, i) => {
      const r = Math.floor(i / SUTUN), s = i % SUTUN, t = [0, 0, 0]; let a = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        const y = r + dy, k = s + dx, j = y * SUTUN + k;
        if (y < 0 || y >= SATIR || k < 0 || k >= SUTUN || Math.abs(L[j] - L[i]) > fark) continue;
        for (const c of [0, 1, 2]) t[c] += h[j][c]; a++;
      }
      return t.map((v) => v / a);
    });
  }
  return h;
}

/** Sabit tohumlu k-ortalama: aynı görselden hep aynı çıktı. */
function palet(renkler) {
  const sirali = [...renkler].sort((a, b) => isik(...a) - isik(...b));
  let m = Array.from({ length: RENK }, (_, i) => sirali[Math.floor((i + 0.5) * sirali.length / RENK)]);
  for (let tur = 0; tur < 18; tur++) {
    const t = m.map(() => [0, 0, 0, 0]);
    for (const p of renkler) { const k = enYakin(p, m); t[k][0] += p[0]; t[k][1] += p[1]; t[k][2] += p[2]; t[k][3]++; }
    m = m.map((e, i) => (t[i][3] ? [t[i][0] / t[i][3], t[i][1] / t[i][3], t[i][2] / t[i][3]] : e));
  }
  return m.sort((a, b) => isik(...a) - isik(...b));
}
function enYakin(p, m) {
  let en = 0, d = Infinity;
  for (let i = 0; i < m.length; i++) {
    const q = m[i], e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
    if (e < d) { d = e; en = i; }
  }
  return en;
}

// Görseldeki yerler (0–1): çalışma anında canlanan parçalar
const GOZLER = [[0.337, 0.243, 0.088, 0.063], [0.6925, 0.2445, 0.088, 0.063]];   // x, y, yarıçap x, y
const KALP = { x: 0.4925, ust: 0.5, alt: 0.835, yari: 0.2 };                    // patilerin arasındaki kalp boşluğu

/** Kalbin hücreleri, satır satır [satır, ilk, son]. Kalbi patilerin kendisi çizer; aradaki koyu boşluk pembe ışır. */
function kalpBul() {
  const seritler = [];
  for (let r = 0; r < SATIR; r++) {
    let ilk = -1;
    for (let s = 0; s <= SUTUN; s++) {
      const x = ((s + 0.5) / SUTUN - KALP.x) / KALP.yari * 1.139;
      const y = 1.236 - ((r + 0.5) / SATIR - KALP.ust) / (KALP.alt - KALP.ust) * 2.236;
      const v = s < SUTUN && (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0;
      if (v && ilk < 0) ilk = s;
      if (!v && ilk >= 0) { if (s - ilk > 1) seritler.push([r, ilk, s - 1]); ilk = -1; }
    }
  }
  return seritler;
}

export async function uret(kaynak = path.join(KOK, 'scripts/kedi/kaynak.jpg')) {
  const h = keskinlestir(duzle(await hucreler(kaynak)));
  const gozde = (i) => GOZLER.some(([x, y, rx, ry]) => ((i % SUTUN + 0.5) / SUTUN - x) ** 2 / (rx * 0.9) ** 2 + ((Math.floor(i / SUTUN) + 0.5) / SATIR - y) ** 2 / (ry * 0.9) ** 2 < 1);
  // Göz içi boş kalır: parıltıyı ve göz kapağını kedi.js çizer
  const dolu = h.map((p, i) => isik(...p) >= BOS_ESIK && !gozde(i));
  const m = palet(h.filter((_, i) => dolu[i]));
  const izgara = h.map((p, i) => (dolu[i] ? ALFABE[enYakin(p, m)] : '.')).join('');
  const hex = m.map((p) => p.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')).join('');
  return { sutun: SUTUN, satir: SATIR, palet: hex, izgara, gozler: GOZLER, kalp: kalpBul() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [kaynak, hedef] of [['kaynak.jpg', 'kedi-veri.js'], ['yilbasi.jpg', 'kedi-yilbasi-veri.js']]) {
    const v = await uret(path.join(KOK, 'scripts/kedi', kaynak));
    const govde = `// scripts/kedi-uret.mjs üretir (npm run kedi-uret); elle düzenlemeyin.\nwindow.TAKBIS_KEDI = ${JSON.stringify(v)};\n`;
    fs.writeFileSync(path.join(KOK, 'public/js', hedef), govde);
    console.log(`public/js/${hedef}: ${v.sutun}×${v.satir}, ${Math.round(govde.length / 1024)} KB`);
  }
}
