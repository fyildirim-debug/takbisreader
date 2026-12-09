// Okuma motorunun kaynak sınırları (src/belge/pdf.js, index.js) ve karesel taramaların
// n·log n karşılıkları (cizgidenBol, gurultuAyikla, tablo.js izgaralar).
//
// Eşdeğerlik: değişiklikten önceki (öğe × çizgi gezen) sürümler aşağıda BAŞVURU olarak durur;
// yenileri rastgele girdilerde (NaN, Infinity, eşit konumlar dahil) birebir aynı çıktıyı vermeli.
// Gerçek belgelerdeki eşitliği golden testleri (depo + gizli külliyat) ayrıca sınar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pdfOku, cizgidenBol, gurultuAyikla, SAYFA_SINIRI, belgeIsButcesi, BELGE_IS_TABANI } from '../src/belge/pdf.js';
import { izgaralar } from '../src/belge/tablo.js';
import { belgeOku } from '../src/belge/index.js';
import { UYARI_ADLARI } from '../src/belge/okuma-durumu.js';
import {
  sayfalarPdf, ortakSayfaPdf, metinIcerigi, cokOgeIcerigi, dikeyCizgiIcerigi, tekrarCizgiIcerigi,
} from './yardimci/kotu-pdf.js';

// ---------------------------------------------------------------------------
// Başvuru: değişiklik öncesi sürümler (yalnızca karşılaştırma için)
// ---------------------------------------------------------------------------
const EGIK_ACI = 1, ALT_BANT = 0.075, UST_BANT = 0.22, TOL = 2;
const yuvarla = (n) => Math.round(n * 100) / 100;
const DAR = new Set([...' .,:;!|\'`ijlıİI'.split('')]);
const ORTA_DAR = new Set([...'()-/[]{}*"frtJ'.split('')]);
const GENIS = new Set([...'mwMWŞĞÖÇÜ%@'.split('')]);
function harfGenisligi(ch) {
  if (DAR.has(ch)) return 0.27;
  if (ORTA_DAR.has(ch)) return 0.33;
  if (GENIS.has(ch)) return 0.83;
  if (/[0-9]/.test(ch)) return 0.556;
  if (/[A-ZÂÎÛ]/.test(ch)) return 0.68;
  return 0.53;
}
function eskiCizgidenBol(ogeler, dikey) {
  if (!dikey.length) return ogeler;
  const out = [];
  for (const o of ogeler) {
    const yo = o.y + o.h / 2;
    const kesen = dikey
      .filter((d) => yo >= d.y0 - 1 && yo <= d.y1 + 1 && d.x > o.x + 1.5 && d.x < o.x + o.w - 1.5)
      .map((d) => d.x)
      .sort((a, b) => a - b);
    if (!kesen.length || Math.abs(o.aci) > EGIK_ACI) { out.push(o); continue; }
    const g = [...o.str].map(harfGenisligi);
    const toplam = g.reduce((a, b) => a + b, 0) || 1;
    const olcek = o.w / toplam;
    const konum = [];
    let x = o.x;
    for (const w of g) { konum.push(x); x += w * olcek; }
    const harfler = [...o.str];
    const kesimler = [];
    for (const cx of kesen) {
      let enIyi = -1, enAz = Infinity;
      harfler.forEach((ch, i) => {
        if (ch !== ' ') return;
        const orta = konum[i] + (g[i] * olcek) / 2;
        const uzak = Math.abs(orta - cx);
        if (uzak < enAz) { enAz = uzak; enIyi = i; }
      });
      if (enIyi >= 0 && enAz <= Math.max(4, o.boyut * 0.6) && !kesimler.includes(enIyi)) kesimler.push(enIyi);
    }
    if (!kesimler.length) { out.push(o); continue; }
    kesimler.sort((a, b) => a - b);
    let bas = 0;
    for (const k of [...kesimler, harfler.length]) {
      const parca = harfler.slice(bas, k).join('');
      const sol = parca.length - parca.trimStart().length;
      const metin = parca.trim();
      if (metin) {
        const px0 = konum[bas + sol];
        const sonHarf = bas + sol + [...metin].length - 1;
        const px1 = konum[sonHarf] + g[sonHarf] * olcek;
        out.push({ ...o, str: metin, x: yuvarla(px0), w: yuvarla(px1 - px0) });
      }
      bas = k + 1;
    }
  }
  return out;
}
function eskiIzgaraKapsami(cizgiler) {
  const dikey = cizgiler.dikey;
  return (o) => {
    const yo = o.y + o.h / 2;
    const xo = o.x + o.w / 2;
    let sol = false, sag = false;
    for (const d of dikey) {
      if (yo < d.y0 - 1 || yo > d.y1 + 1) continue;
      if (d.x <= xo) sol = true; else sag = true;
      if (sol && sag) return true;
    }
    return false;
  };
}
function eskiGurultuAyikla(ham, sayfa) {
  const { genislik: W, yukseklik: H, cizgiler } = sayfa;
  const boylar = ham.filter((o) => Math.abs(o.aci) <= EGIK_ACI).map((o) => o.boyut).sort((a, b) => a - b);
  const olagan = boylar[boylar.length >> 1] || 0;
  const ayrac = cizgiler.yatay
    .filter((c) => c.y < H * UST_BANT && c.x1 - c.x0 >= W * 0.7)
    .filter((c) => !cizgiler.dikey.some((d) => d.x >= c.x0 - 2 && d.x <= c.x1 + 2 && d.y0 <= c.y + 2 && d.y1 >= c.y - 2))
    .filter((c) => !ham.some((o) => Math.abs(o.aci) <= EGIK_ACI && o.y + o.h / 2 < c.y && o.boyut > olagan * 1.15))
    .sort((a, b) => a.y - b.y)[0];
  const izgaraIci = eskiIzgaraKapsami(cizgiler);
  const ogeler = [], ustBilgi = [], gurultu = [];
  for (const o of ham) {
    const orta = o.y + o.h / 2;
    if (Math.abs(o.aci) > EGIK_ACI) gurultu.push({ ...o, neden: 'filigran' });
    else if (orta > H * (1 - ALT_BANT) && !izgaraIci(o)) gurultu.push({ ...o, neden: 'altlik' });
    else if (ayrac && orta < ayrac.y) ustBilgi.push(o);
    else ogeler.push(o);
  }
  return { ogeler, ustBilgi, gurultu };
}
function eskiIzgaralar(cizgiler) {
  const { yatay, dikey } = cizgiler;
  const n = yatay.length + dikey.length;
  const ata = Array.from({ length: n }, (_, i) => i);
  const bul = (i) => { while (ata[i] !== i) { ata[i] = ata[ata[i]]; i = ata[i]; } return i; };
  for (let i = 0; i < yatay.length; i++) {
    const h = yatay[i];
    for (let j = 0; j < dikey.length; j++) {
      const d = dikey[j];
      if (d.x >= h.x0 - TOL && d.x <= h.x1 + TOL && h.y >= d.y0 - TOL && h.y <= d.y1 + TOL) {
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

// ---------------------------------------------------------------------------
// Rastgele girdi (tohumlu, her koşuda aynı)
// ---------------------------------------------------------------------------
function uretec(tohum) {
  let s = tohum >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function girdiKur(r, { oge = 120, dikey = 40, yatay = 30 } = {}) {
  // Az sayıda konum değeri: eşit x/y ve sınıra denk gelen karşılaştırmalar sık olsun
  const deger = (max) => {
    const z = r();
    if (z < 0.01) return NaN;
    if (z < 0.015) return Infinity;
    if (z < 0.02) return -Infinity;
    return Math.round(r() * max * 2) / 2;
  };
  const metinler = ['Beyan', 'İpotek 12 Ada', 'A B C D', 'Tarih 2024-05-06 1111', 'x', 'Ç Ş Ğ Ü Ö İ', ' bosluklu  metin '];
  const ogeler = Array.from({ length: oge }, () => ({
    str: metinler[Math.floor(r() * metinler.length)],
    x: deger(800), y: deger(590), w: deger(200), h: deger(14),
    boyut: r() < 0.2 ? 14 : 9, aci: r() < 0.1 ? 35 : r() < 0.05 ? NaN : 0, taban: 0,
  }));
  const dikeyler = Array.from({ length: dikey }, () => {
    const y0 = deger(590);
    return { x: deger(800), y0, y1: y0 + deger(120), k: 0.5, renk: null };
  });
  const yataylar = Array.from({ length: yatay }, () => {
    const x0 = deger(800);
    return { x0, x1: r() < 0.3 ? x0 + 700 : x0 + deger(300), y: deger(590), k: 0.5, renk: null };
  });
  return { ogeler, dikeyler, yataylar };
}

test('cizgidenBol: sıralı + ikili aramalı sürüm eskisiyle birebir aynı (rastgele girdiler)', () => {
  for (let t = 1; t <= 300; t++) {
    const { ogeler, dikeyler } = girdiKur(uretec(t), { oge: 60, dikey: (t % 7) * 6 });
    assert.deepStrictEqual(cizgidenBol(ogeler, dikeyler), eskiCizgidenBol(ogeler, dikeyler), `tohum ${t}`);
  }
});

test('izgaralar: ikili aramalı sürüm eskisiyle birebir aynı (kümeler ve sıra)', () => {
  for (let t = 1; t <= 300; t++) {
    const { dikeyler, yataylar } = girdiKur(uretec(1000 + t), { dikey: 5 + (t % 40), yatay: 5 + (t % 30) });
    const cizgiler = { yatay: yataylar, dikey: dikeyler };
    assert.deepStrictEqual(izgaralar(cizgiler), eskiIzgaralar(cizgiler), `tohum ${t}`);
  }
});

test('gurultuAyikla: önceden hesaplanan başlık ve alt bant süzgeci eskisiyle birebir aynı', () => {
  for (let t = 1; t <= 300; t++) {
    const { ogeler, dikeyler, yataylar } = girdiKur(uretec(5000 + t), { oge: 80, dikey: t % 25, yatay: t % 20 });
    const sayfa = { genislik: 841.89, yukseklik: t % 50 === 0 ? NaN : 595.28, cizgiler: { yatay: yataylar, dikey: dikeyler } };
    assert.deepStrictEqual(gurultuAyikla(ogeler, sayfa), eskiGurultuAyikla(ogeler, sayfa), `tohum ${t}`);
  }
});

// ---------------------------------------------------------------------------
// Sınırlar (pdf.js katmanı ve giriş noktası)
// ---------------------------------------------------------------------------
test(`sayfa sınırı: ${SAYFA_SINIRI} sayfayı aşan PDF sayfaları okunmadan reddedilir`, async () => {
  await assert.rejects(pdfOku(ortakSayfaPdf(SAYFA_SINIRI + 1)), (e) => {
    assert.equal(e.code, 'BELGE_SINIR');
    assert.match(e.message, /en çok 1000 sayfa/);
    return true;
  });
  const sinirda = await pdfOku(ortakSayfaPdf(SAYFA_SINIRI));
  assert.equal(sinirda.sayfaSayisi, SAYFA_SINIRI);
  assert.ok(sinirda.sayfalar.every((s) => !s.atlandi));
});

test('sayfa başına öğe/çizgi sınırını aşan sayfa atlanır; öteki sayfalar okunur', async () => {
  const b = await pdfOku(sayfalarPdf([
    cokOgeIcerigi(21000),                  // metin öğesi sınırı (20.000)
    dikeyCizgiIcerigi(6000),               // birleşmiş dikey çizgi sınırı (5.000)
    tekrarCizgiIcerigi(120000),            // birleşmeden önceki çizim parçası sınırı (100.000)
    metinIcerigi(['Deneme satiri']),
  ]));
  assert.deepEqual(b.sayfalar.map((s) => s.atlandi || 'okundu'), ['karmasik', 'karmasik', 'karmasik', 'okundu']);
  for (const s of b.sayfalar.slice(0, 3)) {
    // Ölçüler korunur, içerik boştur
    assert.deepEqual([s.genislik, s.yukseklik, s.ogeler.length, s.cizgiler.dikey.length], [595, 842, 0, 0]);
  }
  assert.deepEqual(b.sayfalar[3].ogeler.map((o) => o.str), ['Deneme satiri']);
  // Sınırın hemen altı okunur
  const alt = await pdfOku(sayfalarPdf([dikeyCizgiIcerigi(4000)]));
  assert.equal(alt.sayfalar[0].cizgiler.dikey.length, 4000);
});

test('belgeOku: atlanan sayfa öz denetimde "sayfa-karmasik" uyarısıdır; hepsi atlanırsa Türkçe hata', async () => {
  const r = await belgeOku(sayfalarPdf([
    cokOgeIcerigi(21000),
    metinIcerigi(Array.from({ length: 12 }, (_, i) => `Deneme metni satiri ${i}`)),
  ]));
  const u = r.veri.denetim.uyarilar.find((x) => x.kod === 'sayfa-karmasik');
  assert.ok(u, JSON.stringify(r.veri.denetim));
  assert.match(u.mesaj, /1\. sayfası olağan dışı karmaşık/);
  assert.ok(!r.uyari, 'atlanan sayfa "metin katmanı yok" sayılmaz');
  assert.ok(UYARI_ADLARI['sayfa-karmasik']);
  await assert.rejects(belgeOku(sayfalarPdf([cokOgeIcerigi(21000)])), (e) => {
    assert.equal(e.code, 'BELGE_SINIR');
    assert.equal(e.message, 'Belge olağan dışı büyük ya da karmaşık; okunamadı.');
    return true;
  });
});

test('çok sayfalı okumada olay döngüsü sayfalar arasında serbest kalır', async () => {
  let tik = 0;
  const z = setInterval(() => { tik++; }, 0);
  try {
    await pdfOku(ortakSayfaPdf(300));
  } finally {
    clearInterval(z);
  }
  // Sayfa arasında setImmediate: zamanlayıcı okuma sürerken defalarca çalışır (eskiden 0-1 kez)
  assert.ok(tik >= 20, `zamanlayıcı ${tik} kez çalıştı`);
});

test('belge başına iş bütçesi: sınırın altındaki ağır sayfaları çoğaltan belge birkaç sayfada reddedilir', async () => {
  // 300 sayfa aynı 19.000 öğeli akışı paylaşır: sayfa başı sınırların altında ama bütün belge ~30 sn
  const pdf = ortakSayfaPdf(300, cokOgeIcerigi(19000));
  const okunan = [];
  const t0 = performance.now();
  await assert.rejects(pdfOku(pdf, { ilerleme: (n) => okunan.push(n) }), (e) => {
    assert.equal(e.code, 'BELGE_SINIR');
    assert.equal(e.message, 'Belge olağan dışı büyük ya da karmaşık; okunamadı.');
    assert.equal(e.agir, true, 'alt süreç havuzu ağır belge sayar');
    return true;
  });
  assert.ok(okunan.length > 0 && okunan.length < 10, `${okunan.length} sayfa okundu`);
  assert.ok(performance.now() - t0 < 5000, `${Math.round(performance.now() - t0)} ms`);
  // Bütçe dosya boyuyla büyür
  assert.equal(belgeIsButcesi(0), BELGE_IS_TABANI);
  assert.ok(belgeIsButcesi(1024 * 1024) > belgeIsButcesi(100 * 1024));
});

test('iş bütçesi meşru çok sayfalı belgeyi etkilemez; ilerleme her sayfada bildirilir', async () => {
  const pdf = ortakSayfaPdf(SAYFA_SINIRI, metinIcerigi(Array.from({ length: 40 }, (_, i) => `Deneme satiri ${i}`)));
  const okunan = [];
  const b = await pdfOku(pdf, { ilerleme: (n) => okunan.push(n) });
  assert.equal(b.sayfaSayisi, SAYFA_SINIRI);
  assert.deepEqual(okunan, Array.from({ length: SAYFA_SINIRI }, (_, i) => i + 1));
});
