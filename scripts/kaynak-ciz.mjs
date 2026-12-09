#!/usr/bin/env node
/**
 * Geliştirici aracı: okuma motorunun "kaynak" kutularını PDF'in üstüne çizer.
 *
 *   npm run kaynak-ciz -- <belge.pdf> [<belge2.pdf> …] --cikti <dizin> [--olcek 1.5] [--etiketsiz]
 *
 * Her sayfa pdf.js 6 + @napi-rs/canvas ile PNG'ye çizilir; üstüne belgeOku
 * çıktısındaki kaynak kutuları renkli dikdörtgen ve küçük bir etiketle
 * (alan adı ya da kayıt yolu) basılır:
 *   - veri.kaynak.ustBilgi.<alan>, veri.kaynak.tapuKayit.<alan>  → "tapuKayit.adaParsel"
 *   - kayıtların kaynak kutuları → arayüzün data-kref yolu ("tasinmazSerhBeyan.3",
 *     "ipotekler.0.hisseler.1", "ipotekler.0.rehinSerh.0")
 * Çıktı: <dizin>/<belge adı>/s<N>.png. Sayfa dışına taşan ya da boş kutu varsa
 * uyarı yazılır (çıkış kodu 1): kaynak paneli o alanı yanlış yere götürür.
 *
 * Gerçek belgelerle kullanırken çıktı dizinini depo DIŞINDA tutun: PNG'ler
 * belgenin kendisini (kişisel veriyi) içerir.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { belgeOku } from '../src/belge/index.js';
import { belgeAc } from './anonim/oku.mjs';
import { YAZI_TIPI_DIZINI } from './anonim/yaz.mjs';

// Etiket yazı tipi: sistemde yazı tipi olmasa da (Alpine) Türkçe harfler çizilsin
GlobalFonts.registerFromPath(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Regular.ttf'), 'KaynakEtiket');
GlobalFonts.registerFromPath(path.join(YAZI_TIPI_DIZINI, 'LiberationSans-Bold.ttf'), 'KaynakEtiket');

// Bölüm → renk (koyu ve açık zeminde okunur, birbirinden ayrışır)
export const RENKLER = {
  ustBilgi: '#7b3fa0',
  tapuKayit: '#1f5fbf',
  tasinmazSerhBeyan: '#d9730d',
  mulkiyet: '#2e8b3e',
  mulkiyetSerhBeyan: '#8a5a1f',
  ipotekler: '#c62828',
  hisseler: '#d0407a',
  rehinSerh: '#6d1b1b',
  eklentiler: '#00838f',
};

/**
 * belgeOku çıktısından çizilecek kutular: [{ s, k, etiket, grup }]
 * Etiket, arayüzün data-kref yoludur (kaynak paneli bununla kutuyu bulur).
 */
export function kutulariTopla(veri) {
  const out = [];
  const ekle = (grup, etiket, kutular) => {
    for (const b of kutular || []) if (b && Array.isArray(b.k)) out.push({ s: b.s, k: b.k, etiket, grup });
  };
  for (const bolum of ['ustBilgi', 'tapuKayit']) {
    for (const [alan, kutular] of Object.entries(veri?.kaynak?.[bolum] || {})) ekle(bolum, `${bolum}.${alan}`, kutular);
  }
  for (const liste of ['tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan', 'eklentiler']) {
    (veri?.[liste] || []).forEach((x, i) => ekle(liste, `${liste}.${i}`, x.kaynak));
  }
  (veri?.ipotekler || []).forEach((ip, i) => {
    ekle('ipotekler', `ipotekler.${i}`, ip.kaynak);
    (ip.hisseler || []).forEach((h, j) => ekle('hisseler', `ipotekler.${i}.hisseler.${j}`, h.kaynak));
    (ip.rehinSerh || []).forEach((r, j) => ekle('rehinSerh', `ipotekler.${i}.rehinSerh.${j}`, r.kaynak));
  });
  return out;
}

/** Sayfa dışına taşan, boş ya da sayfası olmayan kutular (insan okur uyarılar). */
export function kutuDenetimi(kutular, sayfalar) {
  const uyarilar = [];
  for (const b of kutular) {
    const s = sayfalar.find((p) => p.no === b.s);
    const [x, y, w, h] = b.k;
    if (!s) { uyarilar.push(`${b.etiket}: sayfa ${b.s} yok`); continue; }
    if (!(w > 0 && h > 0)) uyarilar.push(`${b.etiket}: s${b.s} boş kutu [${b.k.join(', ')}]`);
    if (x < -1 || y < -1 || x + w > s.genislik + 1 || y + h > s.yukseklik + 1) {
      uyarilar.push(`${b.etiket}: s${b.s} kutu sayfa dışına taşıyor [${b.k.join(', ')}]`);
    }
  }
  return uyarilar;
}

function argumanlar(argv) {
  const a = { pdfler: [], cikti: null, olcek: 1.5, etiket: true };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--cikti') a.cikti = argv[++i];
    else if (x === '--olcek') a.olcek = Number(argv[++i]);
    else if (x === '--etiketsiz') a.etiket = false;
    else if (x.startsWith('--')) a.hata = `bilinmeyen seçenek ${x}`;
    else a.pdfler.push(x);
  }
  if (!a.pdfler.length || !a.cikti || !(a.olcek > 0) || a.hata) {
    if (a.hata) console.error(`Hata: ${a.hata}\n`);
    console.error('Kullanım: npm run kaynak-ciz -- <belge.pdf> [<belge2.pdf> …] --cikti <dizin> [--olcek 1.5] [--etiketsiz]');
    process.exit(2);
  }
  return a;
}

function kutuCiz(ctx, b, olcek, etiketli) {
  const renk = RENKLER[b.grup] || '#333333';
  const [x, y, w, h] = b.k.map((v) => v * olcek);
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = renk;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1, 1.2 * olcek);
  ctx.strokeStyle = renk;
  ctx.strokeRect(x, y, w, h);
  if (etiketli) {
    const boy = Math.max(8, 6 * olcek);
    ctx.font = `bold ${boy}px KaynakEtiket`;
    const g = ctx.measureText(b.etiket).width + 4;
    // Etiket kutunun SAĞ üst köşesine: hücre değerleri sola yaslıdır, okunur
    // kalsın. Kutu çok alçak ya da dar ise kutunun üstüne.
    const iceri = h >= boy * 2 && w >= g + 4;
    const ex = iceri ? x + w - g : x;
    const ey = iceri ? y : Math.max(0, y - boy - 2);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = renk;
    ctx.fillRect(ex, ey, g, boy + 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.fillText(b.etiket, ex + 2, ey + 1);
  }
  ctx.restore();
}

// Sol alt köşede renk anahtarı (yalnızca sayfada geçen gruplar); sayfa
// altlığının sol yanı belgelerde boştur, üst köşede belge tarihi durur
function anahtarCiz(ctx, gruplar, olcek, yukseklik) {
  if (!gruplar.length) return;
  const boy = Math.max(8, 6.5 * olcek);
  ctx.save();
  ctx.font = `${boy}px KaynakEtiket`;
  const g = Math.max(...gruplar.map((x) => ctx.measureText(x).width)) + boy * 2.4;
  const yuk = gruplar.length * (boy + 4) + 6;
  const x0 = 8, y0 = yukseklik - yuk - 8;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, y0, g, yuk);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#999999';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0, y0, g, yuk);
  ctx.textBaseline = 'top';
  gruplar.forEach((ad, i) => {
    const y = y0 + 4 + i * (boy + 4);
    ctx.fillStyle = RENKLER[ad] || '#333333';
    ctx.fillRect(x0 + 5, y + 1, boy, boy);
    ctx.fillStyle = '#222222';
    ctx.fillText(ad, x0 + 8 + boy, y);
  });
  ctx.restore();
}

/**
 * Bir PDF'in sayfalarını kutularla çizer.
 * @returns {{ sayfalar: { no, dosya, kutu }[], uyarilar: string[], bicim, durum }}
 */
export async function kaynakCiz(bayt, cikti, { olcek = 1.5, etiket = true } = {}) {
  const okunan = await belgeOku(bayt);
  const kutular = kutulariTopla(okunan.veri);
  const uyarilar = kutuDenetimi(kutular, okunan.veri.sayfalar || []);
  fs.mkdirSync(cikti, { recursive: true });
  const belge = await belgeAc(bayt);
  const sayfalar = [];
  try {
    for (let no = 1; no <= belge.numPages; no++) {
      const sayfa = await belge.getPage(no);
      const vp = sayfa.getViewport({ scale: olcek });
      const tuval = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      const ctx = tuval.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, tuval.width, tuval.height);
      await sayfa.render({ canvas: tuval, canvasContext: ctx, viewport: vp }).promise;
      const bunlar = kutular.filter((b) => b.s === no);
      // Büyük kutular önce: küçükler (hücreler) üstte kalsın, etiketleri görünsün
      for (const b of bunlar.slice().sort((p, q) => q.k[2] * q.k[3] - p.k[2] * p.k[3])) kutuCiz(ctx, b, olcek, etiket);
      anahtarCiz(ctx, [...new Set(bunlar.map((b) => b.grup))], olcek, tuval.height);
      const dosya = path.join(cikti, `s${no}.png`);
      fs.writeFileSync(dosya, await tuval.encode('png'));
      sayfalar.push({ no, dosya, kutu: bunlar.length });
      sayfa.cleanup();
    }
  } finally {
    await belge.kapat();
  }
  return { sayfalar, uyarilar, bicim: okunan.veri.bicim?.id, durum: okunan.veri.denetim?.durum };
}

async function main() {
  const a = argumanlar(process.argv.slice(2));
  let sorun = 0;
  for (const pdf of a.pdfler) {
    const ad = path.basename(pdf).replace(/\.pdf$/i, '');
    const hedef = path.join(a.cikti, ad);
    const r = await kaynakCiz(fs.readFileSync(pdf), hedef, { olcek: a.olcek, etiket: a.etiket });
    const toplam = r.sayfalar.reduce((t, s) => t + s.kutu, 0);
    console.log(`${ad}: ${r.bicim}, ${r.durum}; ${r.sayfalar.length} sayfa, ${toplam} kutu → ${hedef}/`
      + ` (${r.sayfalar.map((s) => `s${s.no}:${s.kutu}`).join(' ')})`);
    for (const u of r.uyarilar) console.log(`  ! ${u}`);
    sorun += r.uyarilar.length;
  }
  process.exit(sorun ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('Hata:', e.message); process.exit(1); });
}
