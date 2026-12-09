#!/usr/bin/env node
/**
 * Gerçek bir TAKBİS PDF'inden depoya girebilecek "konumu korunmuş anonim
 * kopya" üretir.
 *
 *   npm run anonimlestir -- <girdi.pdf> <çıktı.pdf> [--harita <yol>] [--harita-oku <yol>] [--tohum <metin>] [--zorla]
 *
 * Kopyada her metin koşusu özgün konum ve sırada, tablo çizgileri ve gri
 * dolgular özgün yerinde durur; logo/karekod yerine gri kutu çizilir. Kişi ve
 * şirket adları, TCKN/VKN, SN, taşınmaz kimlik/zemin no, ada/parsel, cilt/sayfa,
 * mahalle/mevki, yevmiye, icra/esas dosya numarası ve doğrulama kodu aynı
 * uzunlukta takma adlarla değişir (aynı değer belgenin her yerinde aynı
 * takma ada). Tarih, tutar, faiz, şablon adları ve TAKBİS terimleri korunur.
 *
 * Araç kendi denetimlerini yapar; biri bile geçmezse çıkış kodu 1'dir:
 *   SIZINTI  özgün hassas değerlerin hiçbiri kopyanın metninde (pdf.js 6
 *            öğeleri, içerik akışındaki koşular, okuma çıktısı) yok
 *   SADAKAT  okuma motorunun özgün ve kopya üzerindeki okuması aynı: belgeOku
 *            çıktısı yapıca (YAPI), pdf.js 6 sayfa yapısı konumca (KONUM)
 *   GÖRÜNÜM  pdf.js 6'nın gördüğü ham metin öğeleri özgünle örtüşüyor
 * SIZINTI geçmezse kopya HİÇ yazılmaz; diğerleri geçmezse yalnızca --zorla ile.
 *
 * Eşleme haritası (özgün değerleri içerir!) yalnızca --harita ile ve yalnızca
 * depo DIŞINA yazılır. --harita-oku önceki bir haritayı (yine depo dışından)
 * yükler: araç iyileştikten sonra aynı belgenin kopyası AYNI takma adlarla
 * yeniden üretilir, golden yalnızca düzelen yerde değişir. Kopyayı depoya
 * eklemeden önce yine de açıp göz atın:
 * araç bilmediği bir kalıptaki adı yakalayamayabilir (sonda "gözden geçir"
 * listesi basılır).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { belgeOku } from '../src/belge/index.js';
import { pdfOku, ogeleriOku } from './anonim/oku.mjs';
import { pdfYaz, genislikOlcer } from './anonim/yaz.mjs';
import { TakmaAd } from './anonim/takma-ad.mjs';
import { anonimlestir } from './anonim/siniflandir.mjs';
import { sizintiDenetimi, sadakatDenetimi, gorunumDenetimi, sayfaYapisi } from './anonim/dogrula.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEPO_KOKU = path.resolve(__dirname, '..');
const GORUNUM_ALT_SINIR = 0.97;

function kullanim(mesaj) {
  if (mesaj) console.error(`Hata: ${mesaj}\n`);
  console.error('Kullanım: npm run anonimlestir -- <girdi.pdf> <çıktı.pdf> [--harita <depo-dışı-yol.json>] '
    + '[--harita-oku <önceki-harita.json>] [--tohum <metin>] [--zorla]');
  process.exit(2);
}

function argumanlar(argv) {
  const a = { konum: [], harita: null, haritaOku: null, tohum: undefined, zorla: false, sessiz: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--harita') a.harita = argv[++i];
    else if (x === '--harita-oku') a.haritaOku = argv[++i];
    else if (x === '--tohum') a.tohum = argv[++i];
    else if (x === '--zorla') a.zorla = true;
    else if (x === '--sessiz') a.sessiz = true;
    else if (x === '-h' || x === '--yardim') kullanim();
    else if (x.startsWith('--')) kullanim(`bilinmeyen seçenek ${x}`);
    else a.konum.push(x);
  }
  if (a.konum.length !== 2) kullanim('girdi ve çıktı yolu gerekli');
  return a;
}

// Yolun depo içinde olup olmadığı (sembolik bağlar çözülerek)
function depoIcindeMi(hedef) {
  const kok = fs.realpathSync(DEPO_KOKU);
  let dizin = path.resolve(path.dirname(hedef));
  while (!fs.existsSync(dizin)) dizin = path.dirname(dizin);
  const gercek = path.join(fs.realpathSync(dizin), path.relative(dizin, path.resolve(path.dirname(hedef))));
  const rel = path.relative(kok, gercek);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * @param girdiBayt   özgün PDF
 * @param [tohum]     takma ad üretecinin tohumu (verilmezse rastgele; harita verildiyse onunki)
 * @param [harita]    önceki eşlemenin dökümü (TakmaAd.dokum()): aynı takma adlar kullanılır
 */
export async function anonimKopyaUret(girdiBayt, { tohum, harita } = {}) {
  const ozgunCikti = await belgeOku(girdiBayt);
  const ozgunSayfalar = await sayfaYapisi(girdiBayt);
  const okunan = await pdfOku(girdiBayt);
  const metinVar = okunan.sayfalar.some((s) => s.cizim.some((o) => o.tur === 'metin' && o.metin.trim()));
  if (!metinVar) throw new Error('Belgede metin katmanı yok (taranmış PDF); anonimleştirilecek metin bulunamadı.');
  const ozgunOgeler = okunan.sayfalar.map((s) => s.ogeler);

  const ta = new TakmaAd({ tohum: tohum ?? harita?.tohum, olcu: genislikOlcer() });
  if (harita) ta.yukle(harita);
  const rapor = anonimlestir(okunan, ta);
  const { bayt, desteklenmeyen, tcTasma, tzSayac } = await pdfYaz(okunan);

  const kopyaCikti = await belgeOku(Buffer.from(bayt));
  const sizinti = await sizintiDenetimi(bayt, ta, kopyaCikti);
  const sadakat = sadakatDenetimi(ozgunCikti, kopyaCikti, ta, { ozgun: ozgunSayfalar, kopya: await sayfaYapisi(bayt) });
  const gorunum = gorunumDenetimi(ozgunOgeler, await ogeleriOku(bayt));
  return { bayt, ta, rapor, desteklenmeyen, tcTasma, tzSayac, sizinti, sadakat, gorunum, ozgunCikti, kopyaCikti };
}

async function main() {
  const a = argumanlar(process.argv.slice(2));
  const [girdi, cikti] = a.konum;
  if (!fs.existsSync(girdi)) kullanim(`girdi bulunamadı: ${girdi}`);
  if (a.harita && depoIcindeMi(a.harita)) {
    console.error('Hata: eşleme haritası gerçek değerleri içerir; depo İÇİNE yazılamaz. Depo dışında bir yol verin.');
    process.exit(2);
  }
  // Depo içinde bir harita zaten bir sızıntıdır: okumak yerine durup söyleriz
  if (a.haritaOku && (!fs.existsSync(a.haritaOku) || depoIcindeMi(a.haritaOku))) {
    console.error(fs.existsSync(a.haritaOku)
      ? 'Hata: eşleme haritası gerçek değerleri içerir ve depo İÇİNDE duruyor; depo dışına taşıyın (ve depodan silin).'
      : `Hata: harita bulunamadı: ${a.haritaOku}`);
    process.exit(2);
  }

  const t0 = Date.now();
  const harita = a.haritaOku ? JSON.parse(fs.readFileSync(a.haritaOku, 'utf8')) : null;
  const s = await anonimKopyaUret(fs.readFileSync(girdi), { tohum: a.tohum, harita });
  const g = s.gorunum;
  const gorunumGecti = g.oran >= GORUNUM_ALT_SINIR;
  const log = (...x) => { if (!a.sessiz) console.log(...x); };

  log(`Girdi: ${path.basename(girdi)} (${s.ozgunCikti.sayfaSayisi} sayfa)`);
  if (harita) log(`  Önceki eşleme yüklendi: ${Object.keys(harita.kelime || {}).length} kelime, ${Object.keys(harita.sayi || {}).length} numara`);
  log(`  Takma ad: ${s.ta.kelime.size} kelime, ${s.ta.sayi.size} numara, ${s.ta.kod.size} kod `
    + `(${s.rapor.sayac.kelime} kelime / ${s.rapor.sayac.sayi} numara değişikliği, ${s.rapor.sayac.koru} kurum adı korundu)`);
  const sy = s.sadakat.sayilar;
  log(`  Kayıtlar (özgün → kopya${sy.ozgun.kayit > 1 || sy.kopya.kayit > 1 ? `, ${sy.ozgun.kayit}→${sy.kopya.kayit} tapu kaydının toplamı` : ''}): `
    + `şerh/beyan ${sy.ozgun.tasinmazSerhBeyan}→${sy.kopya.tasinmazSerhBeyan}, `
    + `malik ${sy.ozgun.mulkiyet}→${sy.kopya.mulkiyet}, mülkiyete ait şerh ${sy.ozgun.mulkiyetSerhBeyan}→${sy.kopya.mulkiyetSerhBeyan}, `
    + `ipotek ${sy.ozgun.ipotekler}→${sy.kopya.ipotekler}`);
  log(`  SIZINTI : ${s.sizinti.gecti ? 'GEÇTİ' : 'KALDI'}`);
  for (const x of s.sizinti.sorunlar.slice(0, 20)) log(`    - ${x}`);
  const kz = s.sadakat.konum;
  log(`  SADAKAT : ${s.sadakat.gecti ? 'GEÇTİ' : 'KALDI'} (okuma çıktısı alan alan aynı; pdf.js 6 öğeleri `
    + `${kz.eslesen}/${kz.oge} aynı yerde${kz.birlesme ? `, ${kz.birlesme} birleşme farkı` : ''}; `
    + `${kz.cizgi} çizgi, ${kz.dolgu} dolgu aynı)`
    + `${s.sadakat.bilgi.length ? ` (bilgi: ${s.sadakat.bilgi.length} ham metin bölümü farklı)` : ''}`);
  for (const x of s.sadakat.sorunlar.slice(0, 20)) log(`    - ${x}`);
  log(`  GÖRÜNÜM : ${gorunumGecti ? 'GEÇTİ' : 'KALDI'} (pdf.js 6 ham öğeleri %${(g.oran * 100).toFixed(1)} örtüşüyor, `
    + `${g.eslesen}/${g.toplam}; en büyük genişlik farkı ${g.enBuyukGenislikFarki.toFixed(2)} pt)`);
  if (s.tzSayac.adet) log(`  Not: ${s.tzSayac.adet} bölümde genişlik farkı karakter aralığına sığmadı, yatay ölçekle (Tz) kapatıldı.`);
  if (s.tcTasma.adet) log(`  Not: ${s.tcTasma.adet} bölümde genişlik farkı kapatılamadı (en çok ${s.tcTasma.enBuyuk.toFixed(1)} pt).`);
  if (s.desteklenmeyen.length) log(`  Not: yazı tipinde olmayan karakterler '?' yapıldı: ${s.desteklenmeyen.join(' ')}`);
  if (s.rapor.incele.length) log(`  Gözden geçir (eşlenmemiş büyük harfli kelimeler): ${s.rapor.incele.slice(0, 30).join(', ')}`);

  const tumu = s.sizinti.gecti && s.sadakat.gecti && gorunumGecti;
  if (s.sizinti.gecti && (tumu || a.zorla)) {
    fs.mkdirSync(path.dirname(path.resolve(cikti)), { recursive: true });
    fs.writeFileSync(cikti, s.bayt);
    log(`Çıktı: ${cikti} (${(s.bayt.length / 1024).toFixed(1)} KB, ${Date.now() - t0} ms)`);
  } else {
    log(`Çıktı YAZILMADI${s.sizinti.gecti ? ' (--zorla ile yazdırılabilir)' : ' (sızıntı var)'}.`);
  }
  if (a.harita) {
    fs.writeFileSync(a.harita, JSON.stringify(s.ta.dokum(), null, 1), { mode: 0o600 });
    log(`Eşleme haritası (GERÇEK değerler içerir): ${a.harita}`);
  }
  process.exit(tumu ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('Hata:', e.message); process.exit(1); });
}
