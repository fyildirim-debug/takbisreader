#!/usr/bin/env node
/**
 * Yönetim paneli şifresinin özetini üretir (ADMIN_SIFRE_OZETI).
 *
 *   node scripts/admin-sifre.mjs                         şifreyi sorar (iki kez; ekrana basılmaz)
 *   printf '%s' 'şifre' | node scripts/admin-sifre.mjs   standart girdiden
 *   node scripts/admin-sifre.mjs 'şifre'                 argümandan (kabuk geçmişine düşer!)
 *   --maliyet 17                                         scrypt N = 2^maliyet (varsayılan 17)
 *
 * Çıktı tek satırdır: scrypt$N$r$p$tuzB64$ozetB64. Sunucuya ADMIN_SIFRE_OZETI
 * ortam değişkeniyle verilir; şifrenin kendisi hiçbir yerde saklanmaz. Yalnızca
 * güçlü şifre kabul edilir (src/admin/oturum.js sifreGucu).
 *
 * Not: üretim imajında scripts/ yoktur; betik depo kopyasında çalıştırılır.
 */
import { sifreOzetiUret, sifreOzetiCoz, sifreGucu } from '../src/admin/oturum.js';

const hata = (m, kod = 1) => {
  process.stderr.write(`${m}\n`);
  process.exit(kod);
};

function argumanlar(argv) {
  const out = { sifre: null, maliyet: 17 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--maliyet') out.maliyet = Number(argv[++i]);
    else if (a.startsWith('--maliyet=')) out.maliyet = Number(a.slice(10));
    else if (a === '-h' || a === '--yardim' || a === '--help') out.yardim = true;
    else if (out.sifre === null) out.sifre = a;
    else hata('Fazla argüman. Kullanım: node scripts/admin-sifre.mjs [şifre] [--maliyet 17]');
  }
  return out;
}

// Ekrana basmadan satır okur (TTY)
function gizliSor(soru) {
  return new Promise((coz) => {
    const girdi = process.stdin;
    process.stderr.write(soru);
    girdi.setRawMode(true);
    girdi.resume();
    girdi.setEncoding('utf8');
    let deger = [];
    const dinle = (parca) => {
      for (const c of parca) {
        if (c === '\r' || c === '\n') {
          girdi.setRawMode(false);
          girdi.pause();
          girdi.removeListener('data', dinle);
          process.stderr.write('\n');
          return coz(deger.join(''));
        }
        if (c === '\u0003') { // Ctrl+C
          girdi.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') deger = deger.slice(0, -1);
        else deger.push(c);
      }
      return undefined;
    };
    girdi.on('data', dinle);
  });
}

async function tumGirdi() {
  const parcalar = [];
  for await (const p of process.stdin) parcalar.push(p);
  // Yalnızca sondaki tek satır sonu atılır (şifrenin kendi boşlukları korunur)
  return Buffer.concat(parcalar).toString('utf8').replace(/\r?\n$/, '');
}

const arg = argumanlar(process.argv.slice(2));
if (arg.yardim) {
  process.stdout.write('Kullanım: node scripts/admin-sifre.mjs [şifre] [--maliyet 17]\n'
    + 'Şifre verilmezse sorulur ya da standart girdiden okunur. Çıktı ADMIN_SIFRE_OZETI değeridir.\n');
  process.exit(0);
}
if (!Number.isInteger(arg.maliyet) || arg.maliyet < 14 || arg.maliyet > 20) {
  hata('--maliyet 14 ile 20 arasında bir tam sayı olmalı (N = 2^maliyet).');
}

let sifre = arg.sifre;
if (sifre === null) {
  if (process.stdin.isTTY) {
    sifre = await gizliSor('Yönetici şifresi: ');
    const tekrar = await gizliSor('Şifre (tekrar): ');
    if (sifre !== tekrar) hata('Şifreler aynı değil.');
  } else {
    sifre = await tumGirdi();
  }
} else {
  process.stderr.write('Uyarı: argümanla verilen şifre kabuk geçmişine yazılır; standart girdiyi tercih edin.\n');
}

const guc = sifreGucu(sifre);
if (!guc.yeterli) hata(`Şifre yeterince güçlü değil: ${guc.neden}`);
if (arg.maliyet < 17) process.stderr.write('Uyarı: --maliyet 17’nin altı yalnızca deneme içindir.\n');

const ozet = sifreOzetiUret(sifre, { N: 2 ** arg.maliyet });
if (!sifreOzetiCoz(ozet)) hata('Özet üretilemedi.');
process.stdout.write(`${ozet}\n`);
process.stderr.write(`
Bu satırı sunucuda ADMIN_SIFRE_OZETI ortam değişkenine yazın (şifrenin kendisini değil).
Docker Compose / Dokploy .env dosyasında $ işareti değişken sayılır; değeri düz tek
tırnak içine alın:  ADMIN_SIFRE_OZETI='scrypt$…'  ya da her $ yerine $$ yazın.
`);
