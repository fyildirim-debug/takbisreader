/**
 * Yönetim paneli oturumu (src/admin/oturum.js): şifre özeti, giriş, yanlış şifre
 * gecikmesi, IP ve süreç geneli hız sınırı, oturum süreleri (60 dk hareketsizlik,
 * 8 saat mutlak), CSRF (X-Admin + Origin), çerez öznitelikleri, güvenlik
 * başlıkları, yapılandırılmamış panel ve scripts/admin-sifre.mjs betiği.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { once } from 'events';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import {
  oturumYoneticisi, sifreOzetiUret, sifreOzetiCoz, sifreDogrula, sifreGucu,
  CEREZ_ADI, OTURUM_MUTLAK_MS, OTURUM_HAREKETSIZ_MS,
} from '../src/admin/oturum.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIFRE = 'Deneme-Şifre-2026!x';
const OZET = sifreOzetiUret(SIFRE, { N: 2 ** 14 });
const sessiz = () => {};

function saat(bas = Date.UTC(2026, 11, 9, 10)) {
  let t = bas;
  const f = () => t;
  f.ilerle = (ms) => { t += ms; };
  return f;
}

// Oturum yöneticisini taşıyan küçük uygulama. trust proxy açık: X-Forwarded-For ile farklı IP denenir.
async function kur(secenek = {}) {
  const olaylar = [];
  const o = oturumYoneticisi({ sifreOzeti: OZET, yedekSifre: '', gecikmeMs: 0, gunluk: sessiz, denetle: (x) => olaylar.push(x), ...secenek });
  const app = express();
  app.set('trust proxy', true);
  app.use('/api', o.basliklar, o.yapilandirmaGerekli, o.csrf);
  app.post('/api/giris', express.json(), o.giris);
  app.post('/api/cikis', o.cikis);
  app.get('/api/korumali', o.oturumGerekli, (req, res) => res.json({ ok: true, oturum: o.oturumBilgisi(req) }));
  app.post('/api/degistir', o.oturumGerekli, (req, res) => res.json({ ok: true }));
  const sunucu = app.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');
  const taban = `http://127.0.0.1:${sunucu.address().port}`;
  const giris = (sifre, basliklar = {}) => fetch(`${taban}/api/giris`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin': '1', ...basliklar },
    body: JSON.stringify({ sifre }),
  });
  const cerez = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
  return { o, taban, giris, cerez, olaylar, kapat: () => new Promise((c) => sunucu.close(c)) };
}

test('şifre özeti: üret → çöz → doğrula; varsayılan maliyet N=2^17; bozuk biçimler reddedilir', async () => {
  const c = sifreOzetiCoz(OZET);
  assert.deepEqual([c.N, c.r, c.p, c.tuz.length, c.ozet.length], [2 ** 14, 8, 1, 16, 32]);
  assert.equal(await sifreDogrula(SIFRE, c), true);
  assert.equal(await sifreDogrula('Deneme-Şifre-2026!y', c), false);
  // Unicode normalleştirme: aynı şifrenin ayrıştırılmış (NFD) yazımı da kabul edilir
  assert.equal(await sifreDogrula(SIFRE.normalize('NFD'), c), true);
  const varsayilan = sifreOzetiUret(SIFRE);
  assert.match(varsayilan, /^scrypt\$131072\$8\$1\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*$/);
  assert.equal(await sifreDogrula(SIFRE, sifreOzetiCoz(varsayilan)), true);
  for (const bozuk of ['', 'duz-sifre', 'scrypt$16384$8$1$abc', 'bcrypt$16384$8$1$YWJjZGVmZ2g=$YWJjZGVmZ2hpamtsbW5vcA==',
    'scrypt$1000$8$1$YWJjZGVmZ2g=$YWJjZGVmZ2hpamtsbW5vcA==', 'scrypt$2097152$8$1$YWJjZGVmZ2g=$YWJjZGVmZ2hpamtsbW5vcA==',
    'scrypt$16384$64$1$YWJjZGVmZ2g=$YWJjZGVmZ2hpamtsbW5vcA==', 'scrypt$16384$8$1$!!$YWJjZGVmZ2hpamtsbW5vcA==']) {
    assert.equal(sifreOzetiCoz(bozuk), null, bozuk);
  }
});

test('sifreGucu: kısa, tekdüze ya da tek sınıflı şifre reddedilir; parola cümlesi kabul', () => {
  assert.equal(sifreGucu('Kisa1!').yeterli, false);
  assert.equal(sifreGucu('aaaaaaaaaaaaaaaa').yeterli, false);
  assert.equal(sifreGucu('kucukharflerdenibaret').yeterli, true, '20+ karakterlik parola cümlesi');
  assert.equal(sifreGucu('kucukharfler').yeterli, false);
  assert.equal(sifreGucu('Buyuk-kucuk-9').yeterli, true);
  assert.equal(sifreGucu(SIFRE).yeterli, true);
});

test('giriş: doğru şifre 204 + çerez (HttpOnly, SameSite=Strict, Path=/, Max-Age=28800); Secure yalnız HTTPS’te', async () => {
  const k = await kur();
  try {
    const r = await k.giris(SIFRE);
    assert.equal(r.status, 204);
    const sc = r.headers.get('set-cookie');
    assert.match(sc, new RegExp(`^${CEREZ_ADI}=[A-Za-z0-9_-]{43}; `));
    for (const oz of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=28800']) assert.ok(sc.split('; ').includes(oz), oz);
    assert.ok(!/Secure/.test(sc), 'düz HTTP’de Secure yok');
    assert.deepEqual(k.olaylar.map((x) => x.olay), ['giris']);
    const korumali = await fetch(`${k.taban}/api/korumali`, { headers: { Cookie: k.cerez(r) } });
    assert.equal(korumali.status, 200);
    assert.match((await korumali.json()).oturum.bitis, /^\d{4}-\d{2}-\d{2}T/);
    // Ters vekilin bildirdiği HTTPS: çerez Secure
    const https = await k.giris(SIFRE, { 'X-Forwarded-Proto': 'https' });
    assert.ok(https.headers.get('set-cookie').split('; ').includes('Secure'));
    // Her girişte yeni, tahmin edilemez belirteç
    assert.notEqual(k.cerez(https), k.cerez(r));
  } finally { await k.kapat(); }
});

test('yanlış şifre: 401 ve ~400 ms gecikme; denetim kaydı giris-hata', async () => {
  const k = await kur({ gecikmeMs: 400 });
  try {
    const t0 = performance.now();
    const r = await k.giris('yanlis-sifre');
    const sure = performance.now() - t0;
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: 'Şifre yanlış.' });
    assert.equal(r.headers.get('set-cookie'), null);
    assert.ok(sure >= 390, `gecikme ${sure.toFixed(0)} ms`);
    assert.deepEqual(k.olaylar.map((x) => x.olay), ['giris-hata']);
    // Boş/eksik şifre deneme sayılmaz, 400 döner
    const bos = await fetch(`${k.taban}/api/giris`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: '{}' });
    assert.equal(bos.status, 400);
  } finally { await k.kapat(); }
});

test('hız sınırı: IP başına 15 dakikada 5 deneme, sonra 429 + Retry-After; başka IP etkilenmez; başarı sayacı sıfırlar', async () => {
  const s = saat();
  const k = await kur({ simdi: s });
  try {
    const ip1 = { 'X-Forwarded-For': '10.0.0.1' };
    for (let i = 0; i < 5; i++) assert.equal((await k.giris('yanlis', ip1)).status, 401, `deneme ${i + 1}`);
    const engel = await k.giris(SIFRE, ip1); // doğru şifre de beklemeli
    assert.equal(engel.status, 429);
    const retry = Number(engel.headers.get('retry-after'));
    assert.ok(retry > 800 && retry <= 900, `Retry-After ${retry}`);
    assert.match((await engel.json()).error, /Çok fazla giriş denemesi/);
    assert.equal((await k.giris(SIFRE, { 'X-Forwarded-For': '10.0.0.2' })).status, 204, 'başka IP');
    s.ilerle(15 * 60e3 + 1);
    assert.equal((await k.giris(SIFRE, ip1)).status, 204, 'pencere geçince açılır');
    // Başarılı giriş sayacı sıfırlar: 4 yanlış + doğru + 4 yanlış engellenmez
    for (let i = 0; i < 4; i++) await k.giris('yanlis', ip1);
    assert.equal((await k.giris(SIFRE, ip1)).status, 204);
    for (let i = 0; i < 4; i++) assert.equal((await k.giris('yanlis', ip1)).status, 401);
  } finally { await k.kapat(); }
});

test('hız sınırı: süreç genelinde dakikada 30 deneme (farklı IP’lerden de)', async () => {
  const s = saat();
  const k = await kur({ simdi: s });
  try {
    for (let i = 0; i < 30; i++) assert.equal((await k.giris('yanlis', { 'X-Forwarded-For': `10.1.0.${i}` })).status, 401);
    const r = await k.giris(SIFRE, { 'X-Forwarded-For': '10.2.0.1' });
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) <= 60);
    s.ilerle(60e3 + 1);
    assert.equal((await k.giris(SIFRE, { 'X-Forwarded-For': '10.2.0.1' })).status, 204);
  } finally { await k.kapat(); }
});

test('eşzamanlı denemeler sınırı aşamaz (deneme doğrulamadan önce sayılır)', async () => {
  const k = await kur();
  try {
    const sonuc = await Promise.all(Array.from({ length: 12 }, () => k.giris('yanlis', { 'X-Forwarded-For': '10.3.0.1' })));
    const kodlar = sonuc.map((r) => r.status);
    assert.equal(kodlar.filter((x) => x === 401).length, 5);
    assert.equal(kodlar.filter((x) => x === 429).length, 7);
  } finally { await k.kapat(); }
});

test('oturum süresi: 60 dakika hareketsizlik ve 8 saat mutlak sınır', async () => {
  const s = saat();
  const k = await kur({ simdi: s });
  const korumali = (c) => fetch(`${k.taban}/api/korumali`, { headers: { Cookie: c } }).then((r) => r.status);
  try {
    const c1 = k.cerez(await k.giris(SIFRE));
    s.ilerle(OTURUM_HAREKETSIZ_MS - 1000);
    assert.equal(await korumali(c1), 200, 'hareketsizlik sınırına bir saniye kala');
    s.ilerle(OTURUM_HAREKETSIZ_MS - 1000);
    assert.equal(await korumali(c1), 200, 'her istek hareketsizlik süresini yeniler');
    s.ilerle(OTURUM_HAREKETSIZ_MS);
    assert.equal(await korumali(c1), 401, '60 dk hareketsiz kalan oturum düşer');
    assert.equal(await korumali(c1), 401);

    const c2 = k.cerez(await k.giris(SIFRE));
    // 8 saat boyunca 50 dakikada bir istek: hareketsizlik sınırına hiç takılmaz ama mutlak sınır düşürür
    let gecen = 0;
    while (gecen + 50 * 60e3 < OTURUM_MUTLAK_MS) {
      s.ilerle(50 * 60e3);
      gecen += 50 * 60e3;
      assert.equal(await korumali(c2), 200, `${gecen / 60e3}. dakika`);
    }
    s.ilerle(OTURUM_MUTLAK_MS - gecen);
    assert.equal(await korumali(c2), 401, '8 saat dolunca düşer');
    // Uydurma ya da biçimsiz çerez
    assert.equal(await korumali(`${CEREZ_ADI}=${'A'.repeat(43)}`), 401);
    assert.equal(await korumali(`${CEREZ_ADI}=../../x`), 401);
    assert.equal(await korumali(''), 401);
  } finally { await k.kapat(); }
});

test('CSRF: değiştiren istekte X-Admin yoksa ya da Origin yabancıysa 403; aynı köken ve Origin’siz istek geçer', async () => {
  const k = await kur();
  try {
    const c = k.cerez(await k.giris(SIFRE));
    const post = (basliklar) => fetch(`${k.taban}/api/degistir`, { method: 'POST', headers: { Cookie: c, ...basliklar } });
    const r1 = await post({});
    assert.equal(r1.status, 403);
    assert.match((await r1.json()).error, /X-Admin/);
    assert.equal((await post({ 'X-Admin': '0' })).status, 403);
    assert.equal((await post({ 'X-Admin': '1', Origin: 'https://kotu.example' })).status, 403);
    assert.equal((await post({ 'X-Admin': '1', Origin: 'null' })).status, 403);
    assert.equal((await post({ 'X-Admin': '1' })).status, 200);
    const host = new URL(k.taban).host;
    assert.equal((await post({ 'X-Admin': '1', Origin: `http://${host}` })).status, 200);
    // Girişin kendisi de korunur (giriş CSRF'i): başlıksız giriş 403
    const g = await fetch(`${k.taban}/api/giris`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sifre: SIFRE }) });
    assert.equal(g.status, 403);
    // DELETE de değiştiren istektir
    assert.equal((await fetch(`${k.taban}/api/degistir`, { method: 'DELETE', headers: { Cookie: c } })).status, 403);
    // GET serbesttir
    assert.equal((await fetch(`${k.taban}/api/korumali`, { headers: { Cookie: c } })).status, 200);
  } finally { await k.kapat(); }
});

test('çıkış: oturum silinir, çerez Max-Age=0 ile temizlenir; güvenlik başlıkları', async () => {
  const k = await kur();
  try {
    const c = k.cerez(await k.giris(SIFRE));
    const r = await fetch(`${k.taban}/api/cikis`, { method: 'POST', headers: { Cookie: c, 'X-Admin': '1' } });
    assert.equal(r.status, 204);
    assert.match(r.headers.get('set-cookie'), new RegExp(`^${CEREZ_ADI}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`));
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal((await fetch(`${k.taban}/api/korumali`, { headers: { Cookie: c } })).status, 401);
    assert.deepEqual(k.olaylar.map((x) => x.olay), ['giris', 'cikis']);
  } finally { await k.kapat(); }
});

test('yapılandırma: özet yoksa güçlü STATS_PASS geçerli; zayıf STATS_PASS, ikisi de yoksa ya da özet bozuksa 503 JSON', async () => {
  const GUCLU = 'Eski-Stats-Sifresi-42';
  const yedek = await kur({ sifreOzeti: '', yedekSifre: GUCLU });
  try {
    assert.equal(yedek.o.kaynak, 'stats');
    assert.equal((await yedek.giris(GUCLU)).status, 204);
    assert.equal((await yedek.giris('baska')).status, 401);
  } finally { await yedek.kapat(); }
  for (const secenek of [
    { sifreOzeti: '', yedekSifre: '' },
    { sifreOzeti: 'scrypt$bozuk', yedekSifre: GUCLU },
    { sifreOzeti: '', yedekSifre: 'abc' },
    { sifreOzeti: '', yedekSifre: 'eski-stats-sifresi' },
  ]) {
    const gunluk = [];
    const k = await kur({ ...secenek, gunluk: (m) => gunluk.push(m) });
    try {
      assert.equal(k.o.yapilandirildi, false, JSON.stringify(secenek));
      const r = await k.giris(secenek.yedekSifre || SIFRE);
      assert.equal(r.status, 503);
      const j = await r.json();
      assert.equal(j.error, 'Yönetim paneli yapılandırılmamış');
      assert.equal(typeof j.neden, 'string');
      assert.equal((await fetch(`${k.taban}/api/korumali`)).status, 503);
      if (secenek.yedekSifre && !secenek.sifreOzeti) {
        // Zayıf eski şifre: neden söylenir ama şifrenin niteliği (uzunluk vb.) herkese açık yanıta girmez
        assert.match(j.neden, /STATS_PASS yönetim paneli için yeterince güçlü değil/);
        assert.doesNotMatch(j.neden, /karakter/);
        assert.match(gunluk.join('\n'), /Yönetim paneli kapalı: STATS_PASS .*\(Şifre/);
      }
    } finally { await k.kapat(); }
  }
});

test('scripts/admin-sifre.mjs: standart girdiden özet üretir; zayıf şifreyi reddeder', async () => {
  const calistir = (girdi, ...arg) => spawnSync(process.execPath, ['scripts/admin-sifre.mjs', ...arg], { cwd: KOK, input: girdi, encoding: 'utf8' });
  const r = calistir(`${SIFRE}\n`, '--maliyet', '14');
  assert.equal(r.status, 0, r.stderr);
  const ozet = r.stdout.trim();
  assert.match(ozet, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await sifreDogrula(SIFRE, sifreOzetiCoz(ozet)), true, 'sondaki satır sonu şifreye girmez');
  assert.match(r.stderr, /ADMIN_SIFRE_OZETI/);
  const zayif = calistir('kisa', '--maliyet', '14');
  assert.equal(zayif.status, 1);
  assert.match(zayif.stderr, /güçlü değil/);
  assert.equal(zayif.stdout, '');
  assert.equal(calistir(SIFRE, '--maliyet', '5').status, 1, 'çok düşük maliyet reddedilir');
});
