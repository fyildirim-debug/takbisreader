/**
 * Sunucu korumaları, uçtan uca (gerçek süreç, geçici veri dizini, TRUST_PROXY=1 ile Traefik gibi):
 *  - gerçek istemci IP'si: Cloudflare eşinden CF-Connecting-IP, başka eşten gelen başlık yok sayılır;
 *    kotalar kullanıcılar arasında paylaşılmaz
 *  - açık yönlendirme yok
 *  - /api/rapor: anlamsız büyüklük 413, sıkıştırılmış gövde 415, iç hata iletisi sızmaz
 *  - /api/parse: okuma alt süreçte; ağır PDF okunurken /healthz bekletilmez, belge Türkçe hatayla
 *    döner; sınırın altındaki ağır sayfaları çoğaltan belge iş bütçesiyle hemen reddedilir; sayfa
 *    sınırı; chunked tavan; yarım yükleme 400; istemci giderse okuma durur
 *  - IPv6 istemci /64 önekiyle tanınır: aynı /64'te adres değiştirerek hız sınırı aşılamaz
 *  - sunucu günlüğüne yığın izi düşmez
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { ortakSayfaPdf, cokOgeIcerigi, formDagPdf } from './yardimci/kotu-pdf.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KULLANICI = 'test-yonetici';
const SIFRE = 'test-sifre-' + Math.random().toString(36).slice(2);
// İşçinin taban süre bütçesi (Linux'ta CPU süresi): olağan bir belge çok yavaş (kotalı) bir derleme
// makinesinde de bunun çok altında okunur; ağır belge bunu aşar. Testin süresi bu kadar uzar.
const SURE_SN = 10;
// Tek sayfası pdf.js'i kilitleyen belge: iç içe form nesneleri (2^22 çizim). Sayfa hiç bitmez; iş süre
// bütçesiyle durdurulur. Bellek eşiği testte yüksek tutulur: iş her makinede süre bütçesine takılır.
const AGIR = formDagPdf(22);
// Sınırın altındaki ağır sayfaları çoğaltan belge: 300 sayfa aynı 19.000 öğeli akışı paylaşır (sayfa
// sınırının altında, sayfa başı ~0,1 sn, 100 KB). Belge başına iş bütçesi birkaç sayfada reddeder.
const COGALTILMIS = ortakSayfaPdf(300, cokOgeIcerigi(19000));
let sunucu, taban, port, veriDizini;
let gunluk = '';

const bosPort = () => new Promise((coz) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => coz(p)); });
});

before(async () => {
  port = await bosPort();
  veriDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-koruma-'));
  taban = `http://127.0.0.1:${port}`;
  sunucu = spawn(process.execPath, ['src/server.js'], {
    cwd: KOK,
    env: {
      ...process.env, PORT: String(port), DATA_DIR: veriDizini, STATS_USER: KULLANICI, STATS_PASS: SIFRE,
      TRUST_PROXY: '1', MAX_UPLOAD_MB: '2', PDF_ISCI_SAYISI: '1', PDF_ISCI_SURE_SN: String(SURE_SN), PDF_ISCI_BELLEK_MB: '1500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  sunucu.stderr.on('data', (d) => { gunluk += d; });
  await new Promise((coz, red) => {
    const zaman = setTimeout(() => red(new Error('sunucu 15 sn içinde açılmadı')), 15000);
    sunucu.stdout.on('data', (d) => { if (String(d).includes('çalışıyor')) { clearTimeout(zaman); coz(); } });
    sunucu.on('exit', (k) => { clearTimeout(zaman); red(new Error(`sunucu kapandı (${k})`)); });
  });
});

// Sunucu SIGTERM'de istatistikleri diske yazar: dizin, süreç kapandıktan sonra silinir (yavaş ya da
// kotalı bir makinede yazım silmeyle yarışıp ENOTEMPTY veriyordu)
after(async () => {
  if (sunucu && sunucu.exitCode === null && sunucu.signalCode === null) {
    const kapandi = new Promise((coz) => sunucu.once('exit', coz));
    sunucu.kill('SIGTERM');
    await Promise.race([kapandi, new Promise((coz) => setTimeout(coz, 10000).unref())]);
  }
  if (veriDizini) fs.rmSync(veriDizini, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const erisimSatirlari = () => {
  try { return fs.readFileSync(path.join(veriDizini, 'access.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
};
const fikstur = (ad) => fs.readFileSync(path.join(KOK, 'test', 'fixtures', ad));
// Traefik'in yazdığı eş (X-Forwarded-For) + Cloudflare'in başlığı
const cf = (kenar, istemci) => ({ 'X-Forwarded-For': kenar, 'CF-Connecting-IP': istemci });
const TARAYICI = 'Mozilla/5.0 (X11; Linux x86_64) Deneme';

function yukle(dosyalar, ek = {}) {
  const fd = new FormData();
  for (const [ad, bayt] of dosyalar) fd.append('files', new Blob([bayt], { type: 'application/pdf' }), ad);
  return fetch(`${taban}/api/parse`, { method: 'POST', body: fd, ...ek });
}

// Ham HTTP isteği (yol olduğu gibi gider; yönlendirme izlenmez)
function hamGet(yol) {
  return new Promise((coz, red) => {
    http.get({ host: '127.0.0.1', port, path: yol }, (res) => { res.resume(); coz({ durum: res.statusCode, konum: res.headers.location }); }).on('error', red);
  });
}

test('gerçek IP: Cloudflare eşinden CF-Connecting-IP; başka eşten gelen başlık yok sayılır', async () => {
  await fetch(`${taban}/`, { headers: { ...cf('172.70.1.1', '198.51.100.20'), 'User-Agent': TARAYICI } });
  await fetch(`${taban}/`, { headers: { ...cf('203.0.113.66', '198.51.100.99'), 'User-Agent': TARAYICI } });
  await new Promise((r) => setTimeout(r, 50));
  const ipler = erisimSatirlari().filter((k) => k.tip === 'ziyaret').map((k) => k.ip);
  assert.ok(ipler.includes('198.51.100.20'), ipler.join(','));
  assert.ok(ipler.includes('203.0.113.66'), 'Cloudflare dışı eş: kendi IP’si yazılır');
  assert.ok(!ipler.includes('198.51.100.99'), 'uydurma CF-Connecting-IP yazılmamalı');
  assert.ok(!ipler.includes('172.70.1.1'), 'kenar sunucusunun IP’si yazılmamalı');
});

test('kendini yenileyen açık sekme ziyaret sayılmaz', async () => {
  const say = () => erisimSatirlari().filter((k) => k.tip === 'ziyaret' && k.ip === '198.51.100.77').length;
  const git = (yol) => fetch(taban + yol, { headers: { ...cf('172.70.1.1', '198.51.100.77'), 'User-Agent': TARAYICI } });
  assert.equal((await git('/?yenileme')).status, 200);
  await fetch(`${taban}/`, { headers: { ...cf('172.70.1.1', '198.51.100.77'), 'User-Agent': TARAYICI, 'X-Yenileme': '1' } }); await new Promise((r) => setTimeout(r, 50));
  assert.equal(say(), 0);
  await git('/'); await new Promise((r) => setTimeout(r, 50));
  assert.equal(say(), 1);
});

test('kotalar kullanıcı başınadır: aynı Cloudflare kenarından gelen ikinci kullanıcı 429 almaz', async () => {
  const gonder = (istemci) => fetch(`${taban}/api/geri-bildirim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...cf('172.70.1.1', istemci) },
    body: JSON.stringify({ bolum: 'diger', not: 'deneme' }),
  });
  for (let i = 0; i < 10; i++) assert.equal((await gonder('198.51.100.10')).status, 200);
  assert.equal((await gonder('198.51.100.10')).status, 429);
  assert.equal((await gonder('198.51.100.21')).status, 200, 'B, A’nın kotasından etkilenmemeli');
});

test('açık yönlendirme yok: "//alan", "\\alan" ve kodlu biçimler yönlendirilmez', async () => {
  for (const yol of ['//evil.example.com.html', '/%5Cevil.example.com.html', '/%2F%2Fevil.example.com.html', '/\\evil.example.com.html']) {
    const r = await hamGet(yol);
    assert.ok(!(r.durum >= 300 && r.durum < 400), `${yol} → ${r.durum} ${r.konum}`);
  }
  assert.deepEqual(await hamGet('/gizlilik.html'), { durum: 301, konum: '/gizlilik' });
  assert.deepEqual(await hamGet('/index.html'), { durum: 301, konum: '/' });
});

test('/api/rapor: büyük metin 413, gzip gövde 415, tür hatası genel Türkçe ileti; olağan rapor üretilir', async () => {
  const rapor = (govde, basliklar = {}) => fetch(`${taban}/api/rapor`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...basliklar }, body: govde,
  });
  const buyuk = JSON.stringify({ dosyaAdi: 'x.pdf', raporMetni: '\n'.repeat(300000) });
  const t0 = Date.now();
  const r1 = await rapor(buyuk);
  assert.equal(r1.status, 413);
  assert.match((await r1.json()).error, /Rapor metni çok uzun/);
  assert.ok(Date.now() - t0 < 10000);
  const r2 = await rapor(zlib.gzipSync(buyuk), { 'Content-Encoding': 'gzip' });
  assert.equal(r2.status, 415);
  assert.match((await r2.json()).error, /Sıkıştırılmış/);
  const r3 = await rapor(JSON.stringify({ dosyaAdi: 'x.pdf', mulkiyet: 'abc' }));
  assert.equal(r3.status, 400);
  const j3 = await r3.json();
  assert.doesNotMatch(j3.error, /is not a function|Cannot read/);
  assert.match(j3.error, /Rapor verisi okunamadı/);
  const r4 = await rapor(JSON.stringify({ dosyaAdi: '2026-ABC-17.pdf', raporMetni: 'TAPU TAKYİDAT BİLGİLERİ\nDeneme', mulkiyet: [{ adSoyad: 'ÖRNEK' }] }));
  assert.equal(r4.status, 200);
  assert.equal(r4.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
});

test('/api/parse: sayfa sınırını aşan PDF Türkçe hatayla döner, öteki dosya okunur', async () => {
  const r = await yukle([['cok-sayfa.pdf', ortakSayfaPdf(1001)], ['banka-garanti.pdf', fikstur('banka-garanti.pdf')]]);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.sonuclar[0].basarili, false);
  assert.match(j.sonuclar[0].hata, /en çok 1000 sayfa/);
  assert.equal(j.sonuclar[1].basarili, true);
  assert.equal(j.sonuclar[1].okuma.bicim, 'banka-garanti');
});

test('/api/parse: ağır PDF alt süreçte okunurken /healthz bekletilmez; belge süre bütçesiyle reddedilir', async () => {
  const t0 = Date.now();
  const parse = yukle([['agir.pdf', AGIR]]);
  await new Promise((r) => setTimeout(r, 300));
  const sureler = [];
  for (let i = 0; i < 5; i++) {
    const s0 = Date.now();
    assert.equal(await (await fetch(`${taban}/healthz`)).text(), 'ok');
    sureler.push(Date.now() - s0);
    await new Promise((r) => setTimeout(r, 200));
  }
  // Okuma ana süreçte olsaydı /healthz saniyelerce beklerdi; eşik yoğun makinede de yanlış alarm vermesin diye geniş
  assert.ok(Math.max(...sureler) < 1500, `/healthz süreleri: ${sureler.join(', ')} ms`);
  const r = await parse;
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.sonuclar[0].basarili, false);
  assert.equal(j.sonuclar[0].hata, 'Belge olağan dışı büyük ya da karmaşık; okunamadı.');
  assert.equal(j.sonuclar[0].okuma.durum, 'hata');
  // Bütçe CPU süresiyle ölçülür: çok iş parçacıklı çöp toplama CPU'yu duvar saatinden hızlı tüketebilir,
  // kotalı makinede yavaş; duvar saati üst sınırı bütçenin 4 katı
  const ms = Date.now() - t0;
  assert.ok(ms >= SURE_SN * 1000 * 0.4 && ms < SURE_SN * 1000 * 4 + 10000, `${ms} ms`);
  assert.match(gunluk, /PDF okuma durduruldu: süre bütçesi/);
});

test('/api/parse: sınırın altındaki ağır sayfaları çoğaltan belge iş bütçesiyle hemen reddedilir', async () => {
  // Eskiden 300 sayfanın hepsi okunuyordu (sayfa başı ~0,1 sn); birkaç istemci /api/parse'ı dakikalarca kilitliyordu
  const t0 = Date.now();
  const r = await yukle([['cogaltilmis.pdf', COGALTILMIS], ['webtapu-sade-satis.pdf', fikstur('webtapu-sade-satis.pdf')]]);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.sonuclar[0].basarili, false);
  assert.equal(j.sonuclar[0].hata, 'Belge olağan dışı büyük ya da karmaşık; okunamadı.');
  assert.equal(j.sonuclar[1].basarili, true, 'öteki dosya okunur');
  assert.ok(Date.now() - t0 < SURE_SN * 1000 * 0.5, `${Date.now() - t0} ms: süre bütçesini beklemeden`);
});

test('IPv6: aynı /64 içinde adres değiştiren istemci hız sınırını aşamaz; başka /64 etkilenmez', async () => {
  const gonder = (istemci) => fetch(`${taban}/api/geri-bildirim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...cf('172.70.3.3', istemci) },
    body: JSON.stringify({ bolum: 'diger', not: 'deneme' }),
  });
  const durumlar = [];
  for (let i = 1; i <= 12; i++) durumlar.push((await gonder(`2001:db8:aa:cc::${i.toString(16)}`)).status);
  assert.deepEqual(durumlar, [...new Array(10).fill(200), 429, 429]);
  assert.equal((await gonder('2001:db8:aa:cd::1')).status, 200, 'komşu /64 ayrı istemcidir');
});

test('/api/parse: istemci bağlantıyı koparınca süren okuma durdurulur, kalan dosyalar okunmaz', async () => {
  const ac = new AbortController();
  const p = yukle([['agir1.pdf', AGIR], ['agir2.pdf', AGIR], ['agir3.pdf', AGIR]], { signal: ac.signal });
  await new Promise((r) => setTimeout(r, 500));
  ac.abort();
  await assert.rejects(p);
  // Tek işçi var; okuma durdurulmasaydı sonraki belge en az ilk ağır işin süre bütçesini (10 sn) beklerdi
  const t0 = Date.now();
  const r = await yukle([['webtapu-sade-satis.pdf', fikstur('webtapu-sade-satis.pdf')]]);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).sonuclar[0].basarili, true);
  assert.ok(Date.now() - t0 < SURE_SN * 1000 - 3000, `${Date.now() - t0} ms`);
});

test('/api/parse: chunked yükleme gerçek boyuyla sınırlanır; yarım gövde 400 Türkçe', async () => {
  // MAX_UPLOAD_MB=2: Content-Length'siz 3 MB
  const durum = await new Promise((coz) => {
    const istek = http.request({
      host: '127.0.0.1', port, method: 'POST', path: '/api/parse',
      headers: { 'Content-Type': 'multipart/form-data; boundary=----s', 'Transfer-Encoding': 'chunked' },
    }, (res) => { res.resume(); coz(res.statusCode); });
    istek.on('error', () => coz(0));
    istek.write('------s\r\nContent-Disposition: form-data; name="files"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n');
    let n = 0;
    const yaz = () => {
      while (n < 48) { n++; if (!istek.write(Buffer.alloc(64 * 1024, 0x41))) { istek.once('drain', yaz); return; } }
      istek.end('\r\n------s--\r\n');
    };
    yaz();
  });
  assert.ok(durum === 413 || durum === 0, `durum ${durum}`);
  const yarim = await fetch(`${taban}/api/parse`, {
    method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=zzz' },
    body: '--zzz\r\nContent-Disposition: form-data; name="files"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 kesik',
  });
  assert.equal(yarim.status, 400);
  assert.deepEqual(await yarim.json(), { error: 'Yükleme yarıda kesildi; dosyayı yeniden yükleyin.' });
  assert.equal(await (await fetch(`${taban}/healthz`)).text(), 'ok');
});

test('trafik paneli büyük erişim kaydında çalışır; sunucu günlüğünde yığın izi ve "Beklenmeyen hata" yok', async () => {
  // /stats artık yönetim panelinin Trafik sayfasına yönlenir; veri oturumlu /api/admin/trafik'ten gelir
  // (ADMIN_SIFRE_OZETI yokken panel şifresi güçlüyse STATS_PASS'tır)
  const y = await fetch(`${taban}/stats`, { redirect: 'manual' });
  assert.equal(y.status, 302);
  const g = await fetch(`${taban}/api/admin/giris`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify({ sifre: SIFRE }),
  });
  assert.equal(g.status, 204);
  const cerez = g.headers.get('set-cookie').split(';')[0];
  const r = await fetch(`${taban}/api/admin/trafik`, { headers: { Cookie: cerez } });
  assert.equal(r.status, 200);
  const metin = await r.text();
  assert.match(metin, /198\.51\.100\.20/, 'Cloudflare arkasındaki gerçek ziyaretçi IP\'si kayıtta');
  assert.doesNotMatch(gunluk, /Beklenmeyen hata/);
  assert.doesNotMatch(gunluk, /\n\s+at /, gunluk.slice(0, 500));
  assert.match(gunluk, /PDF okuma durduruldu: süre bütçesi/);
});
