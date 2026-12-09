#!/usr/bin/env node
/**
 * Golden çıktılarının yönetimi.
 *
 *   npm run golden:fark                  hizalı fark: belge belge ve alan bazında sayım
 *   npm run golden:fark -- --json        aynısı, makine okunur JSON
 *   npm run golden:fark -- --md          aynısı, Markdown rapor (inceleme notu için)
 *   npm run golden:fark -- --depo        yalnızca depo fikstürleri (--ozel: yalnızca özel külliyat)
 *   npm run golden:fark -- --ayrinti     yeni alanları da tek tek yaz (varsayılan: kalıp özeti)
 *   npm run golden:guncelle              test/golden/*.json'u bugünkü çıktıyla yeniden yazar
 *   npm run golden:guncelle -- --ozel    TAKBIS_OZEL_KULLIYAT golden'larını (<dizin>/.golden/) yazar
 *   npm run golden:guncelle -- ipotek    yalnızca adında "ipotek" geçen belgeler
 *
 * "fark" depo fikstürlerini ve (TAKBIS_OZEL_KULLIYAT verildiyse) özel külliyatı
 * birlikte tarar; uyuşmazlık varsa çıkış kodu 1'dir.
 *
 * Fark HİZALIDIR: listelerin öğeleri sıra numarasıyla değil kimlikle eşlenir
 * (şerh/beyan: tür + yevmiye + tarih; ipotek: yevmiye + tarih, aynı işlemde
 * alacaklı; malik: SN ya da ad + hisse). Yeni okunan bir ipotek "eklenen kayıt"
 * olarak görünür, ardından gelenler "değişti" sayılmaz. Sınıflar: eklenen kayıt,
 * kalkan kayıt, değişen alan (iki tarafta da var, değer farklı), yeni alan
 * (goldenda yok: bicim, kaynak, denetim gibi şema eklemeleri) ve kalkan alan.
 *
 * Okuma motorunu değiştiren kişi için tipik akış: değişikliği yap →
 * `npm run golden:fark` → farkların hepsi bilinçli iyileştirme mi? → evetse
 * `npm run golden:guncelle` (ve özel külliyat için `-- --ozel`).
 */
import fs from 'fs';
import {
  belgeleriBul, okuVeNormallestir, goldenOku, goldenYaz, farklar, alanKalibi, ozelDizinler,
  hizaliFarklar, hizaliFarkSatiri, kayitOzeti, farkGosterimi, FARK_SINIFLARI,
} from '../test/yardimci/golden-ortak.js';

const [komut, ...arg] = process.argv.slice(2);
const bayraklar = new Set(arg.filter((a) => a.startsWith('--')));
const suzgec = arg.filter((a) => !a.startsWith('--'));
const uygun = (b) => !suzgec.length || suzgec.some((s) => b.ad.includes(s));

const SINIF_SIRASI = Object.keys(FARK_SINIFLARI);
const bosSinif = () => Object.fromEntries(SINIF_SIRASI.map((k) => [k, 0]));
const sinifAdlari = (ozet) => SINIF_SIRASI.filter((k) => ozet[k]).map((k) => `${ozet[k]} ${FARK_SINIFLARI[k]}`).join(', ');

// Yeni alanlar çoğunlukla şema eklemesidir (her kayda "kaynak"): belge
// başına kalıp özeti yazılır, ayrıntı --ayrinti ve JSON'dadır
function yeniAlanOzeti(liste) {
  const say = new Map();
  for (const f of liste) {
    const k = alanKalibi(f.yol);
    say.set(k, (say.get(k) || 0) + 1);
  }
  return [...say.entries()].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ');
}

async function fark() {
  const json = bayraklar.has('--json');
  const md = bayraklar.has('--md');
  const ayrinti = bayraklar.has('--ayrinti');
  const kapsam = bayraklar.has('--ozel') ? { depo: false, ozel: true } : bayraklar.has('--depo') ? { depo: true, ozel: false } : {};
  if (kapsam.ozel && !ozelDizinler().length) {
    console.error('--ozel için TAKBIS_OZEL_KULLIYAT=dizin1:dizin2 ortam değişkenini verin.');
    process.exit(2);
  }
  const belgeler = belgeleriBul(kapsam).filter(uygun);
  const rapor = {
    belge: belgeler.length, farkli: 0, goldenYok: 0, hata: 0,
    siniflar: Object.fromEntries(SINIF_SIRASI.map((k) => [k, { fark: 0, belge: 0 }])),
    alanlar: {}, belgeler: [],
  };
  for (const b of belgeler) {
    if (!fs.existsSync(b.golden)) {
      rapor.goldenYok++;
      rapor.belgeler.push({ ad: b.ad, durum: 'golden-yok' });
      continue;
    }
    let gercek;
    try {
      gercek = await okuVeNormallestir(b.pdf);
    } catch (e) {
      rapor.hata++;
      rapor.belgeler.push({ ad: b.ad, durum: 'hata', hata: e.message });
      continue;
    }
    const eski = goldenOku(b.golden);
    const f = hizaliFarklar(eski, gercek);
    if (!f.length) {
      // Hizalı fark yoksa yalnızca sıra değişmiş olabilir (golden yine güncellenmeli)
      if (farklar(eski, gercek).length) {
        rapor.farkli++;
        rapor.belgeler.push({ ad: b.ad, durum: 'sira-farkli', ozet: bosSinif(), farkSayisi: 0, farklar: [] });
      }
      continue;
    }
    rapor.farkli++;
    const ozet = bosSinif();
    for (const x of f) {
      ozet[x.sinif]++;
      const k = alanKalibi(x.yol);
      rapor.alanlar[k] ??= { fark: 0, belge: 0, siniflar: {}, _son: null };
      const a = rapor.alanlar[k];
      a.fark++;
      a.siniflar[x.sinif] = (a.siniflar[x.sinif] || 0) + 1;
      if (a._son !== b.ad) { a.belge++; a._son = b.ad; }
    }
    for (const k of SINIF_SIRASI) {
      rapor.siniflar[k].fark += ozet[k];
      if (ozet[k]) rapor.siniflar[k].belge++;
    }
    rapor.belgeler.push({ ad: b.ad, durum: 'farkli', ozet, farkSayisi: f.length, farklar: f });
  }
  for (const v of Object.values(rapor.alanlar)) delete v._son;
  const alanlar = Object.entries(rapor.alanlar).sort((a, b) => b[1].belge - a[1].belge || b[1].fark - a[1].fark);
  const temiz = !rapor.farkli && !rapor.goldenYok && !rapor.hata;
  const baslik = `Golden karşılaştırması (hizalı): ${rapor.belge} belge`
    + (kapsam.depo === false ? ' (özel külliyat)' : ozelDizinler().length && kapsam.ozel !== false ? ` (özel külliyat dahil: ${ozelDizinler().length} dizin)` : '');
  const sonuc = temiz ? 'Temiz: bütün belgeler golden ile birebir aynı.'
    : `Özet: ${rapor.farkli} belge farklı, ${rapor.goldenYok} golden eksik, ${rapor.hata} okuma hatası.`;

  if (json) {
    console.log(JSON.stringify(rapor, null, 1));
  } else if (md) {
    console.log(mdRapor({ rapor, alanlar, baslik, sonuc, ayrinti }));
  } else {
    console.log(baslik);
    for (const b of rapor.belgeler) {
      if (b.durum === 'golden-yok') { console.log(`  ? ${b.ad}: golden yok`); continue; }
      if (b.durum === 'hata') { console.log(`  ! ${b.ad}: okuma hatası: ${b.hata}`); continue; }
      if (b.durum === 'sira-farkli') { console.log(`  ↕ ${b.ad}: yalnızca kayıt sırası farklı`); continue; }
      console.log(`  ✗ ${b.ad}: ${sinifAdlari(b.ozet)}`);
      const yeniler = b.farklar.filter((x) => x.sinif === 'yeni-alan');
      const digerleri = b.farklar.filter((x) => x.sinif !== 'yeni-alan' || ayrinti);
      for (const x of digerleri.slice(0, ayrinti ? Infinity : 12)) console.log(`      ${hizaliFarkSatiri(x)}`);
      if (!ayrinti && digerleri.length > 12) console.log(`      … ve ${digerleri.length - 12} fark daha`);
      if (yeniler.length && !ayrinti) console.log(`      * yeni alan (${yeniler.length}): ${yeniAlanOzeti(yeniler)}`);
    }
    console.log('\nSınıf bazında (sınıf — fark — belge):');
    for (const k of SINIF_SIRASI) {
      const v = rapor.siniflar[k];
      if (v.fark) console.log(`  ${FARK_SINIFLARI[k].padEnd(14)} ${String(v.fark).padStart(6)} ${String(v.belge).padStart(5)}`);
    }
    if (alanlar.length) {
      console.log('\nAlan bazında (alan — farklı belge — toplam fark — sınıflar):');
      const gen = Math.max(...alanlar.map(([k]) => k.length));
      for (const [k, v] of alanlar) {
        console.log(`  ${k.padEnd(gen)}  ${String(v.belge).padStart(4)}  ${String(v.fark).padStart(5)}  ${sinifAdlari(v.siniflar)}`);
      }
    }
    console.log(`\n${sonuc}`);
  }
  process.exit(rapor.farkli || rapor.goldenYok || rapor.hata ? 1 : 0);
}

// Markdown rapor: inceleme notuna olduğu gibi konabilir
function mdRapor({ rapor, alanlar, baslik, sonuc, ayrinti }) {
  const kod = (v) => '`' + String(v).replace(/`/g, "'") + '`';
  const L = [`# ${baslik}`, '', sonuc, ''];
  L.push('Listeler kimlikle eşlenmiştir (şerh/beyan: tür + yevmiye + tarih; ipotek: yevmiye + tarih (+ alacaklı); '
    + 'malik: SN ya da ad + hisse). "Yeni alan" goldenda hiç bulunmayan alandır: şema eklemesi (biçim, kaynak, '
    + 'öz denetim…) ya da goldenı üreten okumanın hiç yazmadığı alan (ör. bulunamayan edinme sebebi).', '');
  L.push('## Sınıf bazında', '', '| Sınıf | Fark | Belge |', '|---|---:|---:|');
  for (const k of SINIF_SIRASI) L.push(`| ${FARK_SINIFLARI[k]} | ${rapor.siniflar[k].fark} | ${rapor.siniflar[k].belge} |`);
  L.push('');
  // Alan tablosu: önce kayıt ve değer farkları (inceleme bunlar içindir), sonra yeni alanlar
  const degerAlanlari = alanlar.filter(([, v]) => Object.keys(v.siniflar).some((s) => s !== 'yeni-alan'));
  const yeniAlanlar = alanlar.filter(([, v]) => Object.keys(v.siniflar).every((s) => s === 'yeni-alan'));
  if (degerAlanlari.length) {
    L.push('## Kayıt ve değer farkları (alan bazında)', '', '| Alan | Belge | Fark | Sınıflar |', '|---|---:|---:|---|');
    for (const [k, v] of degerAlanlari) L.push(`| ${kod(k)} | ${v.belge} | ${v.fark} | ${sinifAdlari(v.siniflar)} |`);
    L.push('');
  }
  if (yeniAlanlar.length) {
    L.push('## Yeni alanlar (goldenda olmayan)', '', '| Alan | Belge | Fark |', '|---|---:|---:|');
    for (const [k, v] of yeniAlanlar) L.push(`| ${kod(k)} | ${v.belge} | ${v.fark} |`);
    L.push('');
  }
  L.push('## Belgeler', '');
  for (const b of rapor.belgeler) {
    if (b.durum === 'golden-yok') { L.push(`### ${b.ad}`, '', 'Golden yok.', ''); continue; }
    if (b.durum === 'hata') { L.push(`### ${b.ad}`, '', `Okuma hatası: ${b.hata}`, ''); continue; }
    if (b.durum === 'sira-farkli') { L.push(`### ${b.ad}`, '', 'Yalnızca kayıt sırası farklı.', ''); continue; }
    L.push(`### ${b.ad}`, '', `${sinifAdlari(b.ozet)}.`, '');
    const yer = (x) => `${kod(x.yol.replace(/^veri\./, ''))}${x.kimlik ? ` ‹${x.kimlik}›` : ''}`;
    const deger = (v) => kod(typeof v === 'string' ? `'${v.length > 90 ? v.slice(0, 89) + '…' : v}'` : JSON.stringify(v)?.slice(0, 90) ?? '(yok)');
    for (const x of b.farklar) {
      if (x.sinif === 'eklenen-kayit') L.push(`- **eklenen kayıt** ${yer(x)}: ${kayitOzeti(x.yeni)}`);
      else if (x.sinif === 'kalkan-kayit') L.push(`- **kalkan kayıt** ${yer(x)}: ${kayitOzeti(x.eski)}`);
      else if (x.sinif === 'degisen-alan') {
        const [a, c] = farkGosterimi(x.eski, x.yeni, 90);
        L.push(`- **değişen alan** ${yer(x)}: ${kod(a)} → ${kod(c)}`);
      }
      else if (x.sinif === 'kalkan-alan') L.push(`- **kalkan alan** ${yer(x)}: ${deger(x.eski)}`);
      else if (ayrinti) L.push(`- **yeni alan** ${yer(x)}: ${deger(x.yeni)}`);
    }
    const yeniler = b.farklar.filter((x) => x.sinif === 'yeni-alan');
    if (yeniler.length && !ayrinti) L.push(`- **yeni alan** (${yeniler.length}): ${yeniAlanOzeti(yeniler)}`);
    L.push('');
  }
  return L.join('\n');
}

async function guncelle() {
  const ozel = bayraklar.has('--ozel');
  if (ozel && !ozelDizinler().length) {
    console.error('--ozel için TAKBIS_OZEL_KULLIYAT=dizin1:dizin2 ortam değişkenini verin.');
    process.exit(2);
  }
  const belgeler = belgeleriBul({ depo: !ozel, ozel }).filter(uygun);
  let yeni = 0, degisen = 0, ayni = 0;
  for (const b of belgeler) {
    const gercek = await okuVeNormallestir(b.pdf);
    if (fs.existsSync(b.golden)) {
      const f = farklar(goldenOku(b.golden), gercek);
      if (!f.length) { ayni++; continue; }
      degisen++;
      console.log(`  ~ ${b.ad}: ${f.length} alan güncellendi`);
    } else {
      yeni++;
      console.log(`  + ${b.ad}`);
    }
    goldenYaz(b.golden, gercek);
  }
  console.log(`Golden güncellendi: ${yeni} yeni, ${degisen} değişen, ${ayni} aynı (${ozel ? 'özel külliyat' : 'test/golden'}).`);
}

if (komut === 'fark') await fark();
else if (komut === 'guncelle') await guncelle();
else {
  console.error('Kullanım: node scripts/golden.mjs fark [--json] [süzgeç] | guncelle [--ozel] [süzgeç]');
  process.exit(2);
}
