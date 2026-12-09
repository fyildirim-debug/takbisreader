#!/usr/bin/env node
/**
 * Golden çıktılarının yönetimi.
 *
 *   npm run golden:fark                  tüm uyuşmazlıkların özeti + alan bazında sayım
 *   npm run golden:fark -- --json        aynısı, makine okunur JSON
 *   npm run golden:guncelle              test/golden/*.json'u bugünkü çıktıyla yeniden yazar
 *   npm run golden:guncelle -- --ozel    TAKBIS_OZEL_KULLIYAT golden'larını (<dizin>/.golden/) yazar
 *   npm run golden:guncelle -- ipotek    yalnızca adında "ipotek" geçen belgeler
 *
 * "fark" depo fikstürlerini ve (TAKBIS_OZEL_KULLIYAT verildiyse) özel külliyatı
 * birlikte tarar; uyuşmazlık varsa çıkış kodu 1'dir.
 *
 * Okuma motorunu değiştiren kişi için tipik akış: değişikliği yap →
 * `npm run golden:fark` → farkların hepsi bilinçli iyileştirme mi? → evetse
 * `npm run golden:guncelle` (ve özel külliyat için `-- --ozel`).
 */
import fs from 'fs';
import {
  belgeleriBul, okuVeNormallestir, goldenOku, goldenYaz, farklar, farkSatiri, alanKalibi, ozelDizinler,
} from '../test/yardimci/golden-ortak.js';

const [komut, ...arg] = process.argv.slice(2);
const bayraklar = new Set(arg.filter((a) => a.startsWith('--')));
const suzgec = arg.filter((a) => !a.startsWith('--'));
const uygun = (b) => !suzgec.length || suzgec.some((s) => b.ad.includes(s));

async function fark() {
  const json = bayraklar.has('--json');
  const belgeler = belgeleriBul().filter(uygun);
  const rapor = { belge: belgeler.length, farkli: 0, goldenYok: 0, hata: 0, alanlar: {}, belgeler: [] };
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
    const f = farklar(goldenOku(b.golden), gercek);
    if (!f.length) continue;
    rapor.farkli++;
    for (const x of f) {
      const k = alanKalibi(x.yol);
      rapor.alanlar[k] ??= { fark: 0, belge: 0, _son: null };
      rapor.alanlar[k].fark++;
      if (rapor.alanlar[k]._son !== b.ad) { rapor.alanlar[k].belge++; rapor.alanlar[k]._son = b.ad; }
    }
    rapor.belgeler.push({ ad: b.ad, durum: 'farkli', farkSayisi: f.length, farklar: f });
  }
  for (const v of Object.values(rapor.alanlar)) delete v._son;

  if (json) {
    console.log(JSON.stringify(rapor, null, 1));
  } else {
    console.log(`Golden karşılaştırması: ${rapor.belge} belge`
      + (ozelDizinler().length ? ` (özel külliyat dahil: ${ozelDizinler().length} dizin)` : ''));
    for (const b of rapor.belgeler) {
      if (b.durum === 'golden-yok') console.log(`  ? ${b.ad}: golden yok`);
      else if (b.durum === 'hata') console.log(`  ! ${b.ad}: okuma hatası: ${b.hata}`);
      else {
        console.log(`  ✗ ${b.ad}: ${b.farkSayisi} fark`);
        for (const x of b.farklar.slice(0, 6)) console.log(`      ${farkSatiri('', x).trim()}`);
        if (b.farkSayisi > 6) console.log(`      … ve ${b.farkSayisi - 6} fark daha`);
      }
    }
    const alanlar = Object.entries(rapor.alanlar).sort((a, b) => b[1].belge - a[1].belge || b[1].fark - a[1].fark);
    if (alanlar.length) {
      console.log('\nAlan bazında (alan — farklı belge — toplam fark):');
      const gen = Math.max(...alanlar.map(([k]) => k.length));
      for (const [k, v] of alanlar) console.log(`  ${k.padEnd(gen)}  ${String(v.belge).padStart(4)}  ${String(v.fark).padStart(5)}`);
    }
    const temiz = !rapor.farkli && !rapor.goldenYok && !rapor.hata;
    console.log(temiz ? '\nTemiz: bütün belgeler golden ile birebir aynı.'
      : `\nÖzet: ${rapor.farkli} belge farklı, ${rapor.goldenYok} golden eksik, ${rapor.hata} okuma hatası.`);
  }
  process.exit(rapor.farkli || rapor.goldenYok || rapor.hata ? 1 : 0);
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
