#!/usr/bin/env node
/**
 * Yeni okuma motorunu eski çıktıyla ALAN ALAN karşılaştırır.
 *
 *   node scripts/karsilastir.mjs --kulliyat <pdf kök dizini> --taban <eski json dizini> --cikti <rapor dizini>
 *
 * Külliyat kökünün altındaki her klasördeki her PDF okunur; eski çıktı
 * <taban>/<klasör>__<dosya>.json ({ sayfa, veri }) dosyasından alınır.
 * Her alan şu sınıflardan birine düşer (boşluk farkı yok sayılır):
 *   aynı | yeni-doldurdu (eski boştu) | değişti | yeni-boşalttı (eski doluydu)
 * ve her liste için kayıt sayısı farkı ayrıca raporlanır.
 *
 * Rapor (özet tablo + her sınıftan örnekler) --cikti dizinine yazılır.
 * KİŞİSEL VERİ: rapor gerçek belgelerden değer içerir; depo dışında bir dizine
 * yazın (varsayılan yoktur, --cikti zorunludur).
 */
import fs from 'fs';
import path from 'path';
import { belgeOku } from '../src/belge/index.js';

const arg = (ad) => {
  const i = process.argv.indexOf(`--${ad}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const kok = arg('kulliyat');
const taban = arg('taban');
const cikti = arg('cikti');
const ornekSayisi = Number(arg('ornek') || 12);
if (!kok || !taban || !cikti) {
  console.error('Kullanım: node scripts/karsilastir.mjs --kulliyat <dizin> --taban <dizin> --cikti <dizin> [--ornek 12]');
  process.exit(2);
}

const n = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const SINIFLAR = ['aynı', 'yeni-doldurdu', 'değişti', 'yeni-boşalttı'];

// Liste eşleme anahtarları: kayıt eklenip çıktığında sonraki kayıtlar kaymasın
// Eski şemanın alanları: eski ayrıştırıcı boş kalan alanın anahtarını hiç
// yazmayabiliyordu (ör. edinmeSebebi), bu yüzden karşılaştırma bu tam listeyle yapılır.
const SERH_ALANLARI = ['tur', 'aciklama', 'sablon', 'kisitliMalik', 'kurum', 'tarih', 'saat', 'yevmiye'];
const LISTELER = {
  tasinmazSerhBeyan: { anahtar: (e) => `${e.tur}|${e.tarih}|${e.yevmiye}`, alanlar: SERH_ALANLARI },
  mulkiyetSerhBeyan: { anahtar: (e) => `${e.tur}|${e.tarih}|${e.yevmiye}`, alanlar: SERH_ALANLARI },
  mulkiyet: {
    anahtar: (e) => `${e.sn}|${e.hisse}`,
    alanlar: ['sistemNo', 'sn', 'malik', 'adSoyad', 'babaAdi', 'hisse', 'metrekare', 'toplamMetrekare', 'edinmeSebebi', 'edinmeTarihi', 'edinmeYevmiye'],
  },
  ipotekler: {
    anahtar: (e) => `${e.tarih}|${e.yevmiye}`,
    alanlar: ['alacakli', 'musterek', 'borc', 'faiz', 'dereceSira', 'sure', 'kurum', 'tarih', 'saat', 'yevmiye'],
  },
};
const HISSE_ALANLARI = ['tasinmaz', 'hissePayPayda', 'borcluMalik', 'malikBorc', 'kurum', 'tarih', 'saat', 'yevmiye'];
// Yeni şemada eklenen alanlar ayrıca sayılır (eskide karşılığı yok)
const yeniAlanlar = {};
const yeniAlanSay = (ad, kosul) => { if (kosul) yeniAlanlar[ad] = (yeniAlanlar[ad] || 0) + 1; };

function sinifla(eski, yeni) {
  const a = n(eski), b = n(yeni);
  if (a === b) return 'aynı';
  if (!a) return 'yeni-doldurdu';
  if (!b) return 'yeni-boşalttı';
  return 'değişti';
}

// Metin benzerliği (aynı anahtarlı adaylar arasında seçim için)
function benzerlik(a, b) {
  const x = new Set(n(a).toLocaleLowerCase('tr').split(' '));
  const y = new Set(n(b).toLocaleLowerCase('tr').split(' '));
  if (!x.size && !y.size) return 1;
  let ortak = 0;
  for (const k of x) if (y.has(k)) ortak++;
  return ortak / Math.max(x.size, y.size);
}

function listeEsle(eskiler, yeniler, anahtarFn) {
  const kalan = yeniler.map((e, i) => i);
  const ciftler = [];
  for (const e of eskiler) {
    const k = anahtarFn(e);
    let enIyi = -1, puan = -1;
    for (const i of kalan) {
      const y = yeniler[i];
      const ayniAnahtar = anahtarFn(y) === k ? 1 : 0;
      const p = ayniAnahtar * 2 + benzerlik(e.aciklama || e.malik || e.alacakli, y.aciklama || y.malik || y.alacakli);
      if (p > puan) { puan = p; enIyi = i; }
    }
    if (enIyi >= 0 && puan >= 1.2) {
      ciftler.push([e, yeniler[enIyi]]);
      kalan.splice(kalan.indexOf(enIyi), 1);
    } else {
      ciftler.push([e, null]);
    }
  }
  for (const i of kalan) ciftler.push([null, yeniler[i]]);
  return ciftler;
}

const sayac = new Map(); // alan yolu → { sınıf: sayı }
const ornekler = Object.fromEntries([...SINIFLAR, 'kayıt-sayısı'].map((s) => [s, []]));
const belgeSiniflari = new Map(); // belge → Set(sınıf)
const say = (yol, sinif, belge, eski, yeni) => {
  if (!sayac.has(yol)) sayac.set(yol, Object.fromEntries(SINIFLAR.map((s) => [s, 0])));
  sayac.get(yol)[sinif]++;
  if (!belgeSiniflari.has(belge)) belgeSiniflari.set(belge, new Set());
  belgeSiniflari.get(belge).add(sinif);
  if (sinif !== 'aynı') ornekler[sinif].push({ belge, yol, eski: n(eski), yeni: n(yeni) });
};

function nesneKarsilastir(belge, onEk, eski = {}, yeni = {}, alanlar) {
  for (const k of alanlar || Object.keys(eski)) {
    const e = eski[k], y = yeni?.[k];
    if (e && typeof e === 'object') continue; // iç içe nesneler ayrıca
    say(`${onEk}.${k}`, sinifla(e, y), belge, e, y);
  }
}

function listeKarsilastir(belge, ad, eskiler = [], yeniler = []) {
  const sayi = { eski: eskiler.length, yeni: yeniler.length };
  if (sayi.eski !== sayi.yeni) ornekler['kayıt-sayısı'].push({ belge, yol: ad, eski: sayi.eski, yeni: sayi.yeni });
  for (const [e, y] of listeEsle(eskiler, yeniler, LISTELER[ad].anahtar)) {
    if (!e) {
      say(`${ad}[+kayıt]`, 'yeni-doldurdu', belge, '', ozet(y));
      continue;
    }
    if (!y) {
      say(`${ad}[-kayıt]`, 'yeni-boşalttı', belge, ozet(e), '');
      continue;
    }
    nesneKarsilastir(belge, ad, e, y, LISTELER[ad].alanlar);
    if (ad === 'ipotekler') {
      if (e.hisse || y.hisse) nesneKarsilastir(belge, 'ipotekler.hisse', e.hisse || {}, y.hisse || {}, HISSE_ALANLARI);
      const er = e.rehinSerh || [], yr = y.rehinSerh || [];
      if (er.length !== yr.length) ornekler['kayıt-sayısı'].push({ belge, yol: 'ipotekler.rehinSerh', eski: er.length, yeni: yr.length });
    }
  }
  return sayi;
}

const ozet = (e) => n(e.aciklama || e.malik || `${e.alacakli} ${e.borc}`).slice(0, 160);

// ---------------------------------------------------------------------------
const dosyalar = [];
for (const d of fs.readdirSync(kok).sort()) {
  const dz = path.join(kok, d);
  if (!fs.statSync(dz).isDirectory()) continue;
  for (const f of fs.readdirSync(dz).sort()) if (f.toLowerCase().endsWith('.pdf')) dosyalar.push([d, f]);
}

const sureler = [];
const listeSayilari = {};
const hatalar = [];
const denetimler = { tam: 0, kismi: 0, bos: 0 };
const denetimUyarilari = [];
for (const [d, f] of dosyalar) {
  const id = `${d}__${f.replace(/\.pdf$/i, '')}`;
  const tabanDosya = path.join(taban, `${id}.json`);
  if (!fs.existsSync(tabanDosya)) { hatalar.push(`${id}: eski çıktı yok`); continue; }
  const eski = JSON.parse(fs.readFileSync(tabanDosya, 'utf8')).veri;
  let yeni;
  const t0 = performance.now();
  try {
    yeni = (await belgeOku(fs.readFileSync(path.join(kok, d, f)))).veri;
  } catch (err) {
    hatalar.push(`${id}: ${err.message}`);
    continue;
  }
  sureler.push(performance.now() - t0);
  denetimler[yeni.denetim.durum]++;
  for (const u of yeni.denetim.uyarilar) denetimUyarilari.push(`${id}: [${u.kod}] ${u.mesaj}`);

  nesneKarsilastir(id, 'ustBilgi', eski.ustBilgi, yeni.ustBilgi);
  nesneKarsilastir(id, 'tapuKayit', eski.tapuKayit, yeni.tapuKayit,
    [...new Set([...Object.keys(eski.tapuKayit || {}), ...Object.keys(yeni.tapuKayit || {})])]);
  for (const e of [...yeni.tasinmazSerhBeyan, ...yeni.mulkiyetSerhBeyan]) {
    yeniAlanSay('serh.lehtar', e.lehtar);
    yeniAlanSay('serh.terkin', e.terkin);
    yeniAlanSay('serh.kisitliMalik (dolu)', e.kisitliMalik);
  }
  for (const m of yeni.mulkiyet) { yeniAlanSay('malik.elBirligiNo', m.elBirligiNo); yeniAlanSay('malik.terkin', m.terkin); }
  for (const i of yeni.ipotekler) {
    yeniAlanSay('ipotek.hisseler>1', (i.hisseler || []).length > 1);
    yeniAlanSay('ipotek.rehinSerh', (i.rehinSerh || []).length);
  }
  yeniAlanSay('kaynak kutusu olmayan kayıt', [...yeni.tasinmazSerhBeyan, ...yeni.mulkiyet, ...yeni.mulkiyetSerhBeyan, ...yeni.ipotekler].some((e) => !(e.kaynak || []).length));
  for (const ad of Object.keys(LISTELER)) {
    const s = listeKarsilastir(id, ad, eski[ad], yeni[ad]);
    listeSayilari[ad] ||= { eski: 0, yeni: 0, farkliBelge: 0 };
    listeSayilari[ad].eski += s.eski;
    listeSayilari[ad].yeni += s.yeni;
    if (s.eski !== s.yeni) listeSayilari[ad].farkliBelge++;
  }
}

// ---------------------------------------------------------------------------
// Rapor
const toplam = Object.fromEntries(SINIFLAR.map((s) => [s, 0]));
for (const v of sayac.values()) for (const s of SINIFLAR) toplam[s] += v[s];
const ort = sureler.reduce((a, b) => a + b, 0) / Math.max(1, sureler.length);
const sirali = sureler.slice().sort((a, b) => a - b);
const yuzde = (p) => sirali[Math.min(sirali.length - 1, Math.floor(p * sirali.length))] || 0;

const satirlar = [];
satirlar.push('# Eski / yeni motor karşılaştırması', '');
satirlar.push(`Belge: ${dosyalar.length}, okunan: ${sureler.length}, hata: ${hatalar.length}`);
satirlar.push(`Süre (ms/belge): ortalama ${ort.toFixed(1)}, medyan ${yuzde(0.5).toFixed(1)}, p95 ${yuzde(0.95).toFixed(1)}, en çok ${(sirali.at(-1) || 0).toFixed(1)}`);
satirlar.push(`Öz denetim durumu: tam ${denetimler.tam}, kısmi ${denetimler.kismi}, boş ${denetimler.bos}`, '');
satirlar.push('## Sınıf toplamları (alan sayısı)', '');
satirlar.push('| aynı | yeni-doldurdu | değişti | yeni-boşalttı |', '|---|---|---|---|');
satirlar.push(`| ${SINIFLAR.map((s) => toplam[s]).join(' | ')} |`, '');
satirlar.push('## Kayıt sayıları', '', '| liste | eski toplam | yeni toplam | sayısı farklı belge |', '|---|---|---|---|');
for (const [ad, s] of Object.entries(listeSayilari)) satirlar.push(`| ${ad} | ${s.eski} | ${s.yeni} | ${s.farkliBelge} |`);
satirlar.push('', '## Yeni şema alanları (belge/kayıt sayısı)', '', ...Object.entries(yeniAlanlar).map(([k, v]) => `- ${k}: ${v}`));
satirlar.push('', '## Alan bazında', '', '| alan | aynı | yeni-doldurdu | değişti | yeni-boşalttı |', '|---|---|---|---|---|');
for (const [yol, v] of [...sayac.entries()].sort()) satirlar.push(`| ${yol} | ${SINIFLAR.map((s) => v[s]).join(' | ')} |`);
for (const s of [...SINIFLAR.slice(1), 'kayıt-sayısı']) {
  const liste = ornekler[s];
  satirlar.push('', `## Örnekler: ${s} (${liste.length})`, '');
  // Farklı alanlardan örnek: önce her alan yolundan birkaç
  const yolBasina = new Map();
  for (const o of liste) {
    const k = o.yol;
    if (!yolBasina.has(k)) yolBasina.set(k, []);
    yolBasina.get(k).push(o);
  }
  for (const [yol, os] of yolBasina) {
    satirlar.push(`### ${yol} (${os.length})`);
    for (const o of os.slice(0, ornekSayisi)) satirlar.push(`- ${o.belge}: eski «${o.eski}» → yeni «${o.yeni}»`);
  }
}
satirlar.push('', '## Öz denetim uyarıları', '');
for (const u of denetimUyarilari) satirlar.push(`- ${u}`);
if (hatalar.length) satirlar.push('', '## Hatalar', '', ...hatalar.map((h) => `- ${h}`));

fs.mkdirSync(cikti, { recursive: true });
fs.writeFileSync(path.join(cikti, 'rapor.md'), satirlar.join('\n') + '\n');
fs.writeFileSync(path.join(cikti, 'ornekler.json'), JSON.stringify({ toplam, listeSayilari, alanlar: Object.fromEntries(sayac), ornekler, hatalar, sureler: { ort, medyan: yuzde(0.5), p95: yuzde(0.95), enCok: sirali.at(-1) } }, null, 1));

console.log(`Belge ${sureler.length}/${dosyalar.length}, hata ${hatalar.length}; ort ${ort.toFixed(1)} ms, p95 ${yuzde(0.95).toFixed(1)} ms`);
console.log('Toplam:', JSON.stringify(toplam));
console.log('Kayıt:', JSON.stringify(listeSayilari));
console.log('Denetim:', JSON.stringify(denetimler));
console.log('Yeni alanlar:', JSON.stringify(yeniAlanlar));
console.log(`Rapor: ${path.join(cikti, 'rapor.md')}`);
