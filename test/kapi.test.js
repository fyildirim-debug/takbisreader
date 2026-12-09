// Ağır uçların kapısı ve gövde korumaları (src/kapi.js): bütçe, yavaş gövde, boyla uzayan teslim
// süresi ve sıra beklenirken baskı kuralı, istemci anahtarıyla sınır ve adil sıra, chunked sayaç,
// yarıda kesilen yükleme. Küçük bir Express uygulaması geçici bir portta çalışır.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { once } from 'node:events';
import express from 'express';
import multer from 'multer';
import {
  eszamanlilikKapisi, govdeSayaci, baglantiSinyali, govdeHatasiYanitla, KUCUK_GOVDE, teslimSuresi,
} from '../src/kapi.js';

const beklenmeyen = [];
const iptaller = [];
const sunucular = [];
after(() => Promise.all(sunucular.map((s) => new Promise((tamam) => { s.closeAllConnections?.(); s.close(tamam); }))));

// Günlük satırları sayılır (yığın izi basılmamalı); çıktı test raporunu kirletmesin
const gunluk = [];
for (const ad of ['warn', 'error']) {
  const asil = console[ad];
  console[ad] = (...a) => { gunluk.push([ad, a.map(String).join(' ')]); if (process.env.KAPI_TEST_GUNLUK) asil(...a); };
}

async function uygulama(kapiAyar) {
  const app = express();
  // Gerçek sunucuda src/istemci-ip.js kurar; burada başlıktan (IPv6 /64 anahtarı gibi)
  app.use((req, res, next) => { if (req.headers['x-anahtar']) req.istemciAnahtari = req.headers['x-anahtar']; next(); });
  const kapi = eszamanlilikKapisi({
    butce: 2 * 1024 * 1024, azami: 1, ipBasina: 10, kuyrukSiniri: 4, beklemeMs: 5000, tavan: 4 * 1024 * 1024,
    teslimMs: 600, bostaMs: 5000, asgariHiz: 1, ...kapiAyar,
  });
  // İşlenen isteği bir süre tutan uç: kapı doluluğu böyle sınanır
  app.post('/json', kapi, express.json({ limit: '8mb' }), async (req, res) => {
    if (req.query.bekle) await new Promise((r) => setTimeout(r, Number(req.query.bekle)));
    res.json({ ok: true, kapiBeklemeMs: req.kapiBeklemeMs });
  });
  app.post('/yukle', govdeSayaci(64 * 1024, 'Yükleme çok büyük.'), multer({ storage: multer.memoryStorage() }).array('files', 5),
    (req, res) => res.json({ adet: (req.files || []).length }));
  app.post('/bekle', (req, res) => {
    const sinyal = baglantiSinyali(req, res);
    sinyal.addEventListener('abort', () => iptaller.push(req.query.ad));
    req.resume();
  });
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (govdeHatasiYanitla(err, req, res)) return;
    beklenmeyen.push(err);
    res.status(500).json({ error: 'beklenmeyen' });
  });
  const sunucu = app.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');
  sunucular.push(sunucu);
  return { port: sunucu.address().port, kapi };
}

const jsonGonder = (port, govde, yol = '/json') => fetch(`http://127.0.0.1:${port}${yol}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde),
});

// Başlığı bildirip gövdeyi parça parça (ya da hiç) yollayan istemci
function yavasIstemci(port, { boy = 1000, aralikMs = 100, parca = 'a', yol = '/json', tur = 'application/json' } = {}) {
  const soket = net.connect(port, '127.0.0.1');
  soket.write(`POST ${yol} HTTP/1.1\r\nHost: deneme\r\nContent-Type: ${tur}\r\nContent-Length: ${boy}\r\n\r\n`);
  const z = aralikMs ? setInterval(() => { if (!soket.destroyed) soket.write(parca); }, aralikMs) : null;
  let yanit = '';
  soket.on('data', (d) => { yanit += d; });
  soket.on('error', () => {});
  const t0 = Date.now();
  const kapandi = new Promise((coz) => soket.on('close', () => { clearInterval(z); coz({ yanit, ms: Date.now() - t0 }); }));
  return { soket, kapandi };
}

test('küçük istek (≤ 1 MB) bayt bütçesine sayılmaz; büyük istek bütçeyi doldurur', async () => {
  const { port, kapi } = await uygulama({ azami: 3, butce: 2 * 1024 * 1024, teslimMs: 5000 });
  // 1,5 MB bildiren yavaş istek bütçenin çoğunu tutar
  const buyuk = yavasIstemci(port, { boy: 1.5 * 1024 * 1024, aralikMs: 50 });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(kapi.durum().calisan, 1);
  // Küçük istekler beklemeden geçer (eskiden 64 KB sayılıp bütçeyi paylaşıyordu)
  const t0 = Date.now();
  const kucuk = await Promise.all([1, 2].map(() => jsonGonder(port, { x: 'a'.repeat(1000) })));
  assert.deepEqual(kucuk.map((r) => r.status), [200, 200]);
  assert.ok(Date.now() - t0 < 1000);
  // 1 MB'tan büyük ikinci istek bütçeye sığmaz: sırada bekler
  const orta = jsonGonder(port, { x: 'b'.repeat(KUCUK_GOVDE + 1000) });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(kapi.durum().bekleyen, 1);
  buyuk.soket.destroy();
  assert.equal((await orta).status, 200);
});

test('yavaş gövde: teslim süresinde gelmeyen gövde kesilir, sıradaki istek yerini alır', async () => {
  // Asgari hız burada 1 bayt/sn (kuralı devre dışı); teslim hızı açıkça verilir (varsayılanı asgari hızdır)
  const { port, kapi } = await uygulama({ azami: 1, teslimMs: 600, teslimHizi: 32 * 1024 });
  const saldiri = yavasIstemci(port, { boy: 1000, aralikMs: 100 });     // 100 ms'de bir bayt: boşta sayılmaz
  await new Promise((r) => setTimeout(r, 100));
  const t0 = Date.now();
  const sira = jsonGonder(port, { a: 1 });                               // kapı dolu: bekler
  const { yanit, ms } = await saldiri.kapandi;
  assert.ok(ms < 2500, `yavaş bağlantı ${ms} ms sonra kesildi`);
  assert.ok(!yanit || /^HTTP\/1\.1 408/.test(yanit), yanit.slice(0, 80));
  const r = await sira;
  assert.equal(r.status, 200);
  assert.ok(Date.now() - t0 < 2500);
  assert.equal(kapi.durum().calisan, 0);
  assert.ok(gunluk.some(([, s]) => /İstek gövdesi kesildi \(teslim süresi\): POST \/json/.test(s)));
});

test('yavaş ya da boşta gövde teslim süresinden önce kesilir (asgari hız)', async () => {
  const { port } = await uygulama({ azami: 1, teslimMs: 10000, bostaMs: 300, asgariHiz: 1024 });
  const sessiz = yavasIstemci(port, { boy: 1000, aralikMs: 0 });             // hiç bayt yok
  const damla = yavasIstemci(port, { boy: 100000, aralikMs: 100 });          // 10 bayt/sn
  const [a, b] = await Promise.all([sessiz.kapandi, damla.kapandi]);
  assert.ok(a.ms < 3000 && b.ms < 3000, `${a.ms} / ${b.ms} ms`);
  assert.ok(gunluk.some(([, s]) => /gövde çok yavaş/.test(s)));
  // Hızı yeten gövde kesilmez
  const r = await jsonGonder(port, { x: 'a'.repeat(50000) });
  assert.equal(r.status, 200);
});

test('küçük istek, bütçeyi bekleyen büyük isteğin arkasında beklemez (bir yer kuyruk başına kalır)', async () => {
  const { port, kapi } = await uygulama({ azami: 3, butce: 2 * 1024 * 1024, teslimMs: 5000 });
  const tutan = yavasIstemci(port, { boy: 1900000, aralikMs: 50 });   // bütçenin çoğu
  await new Promise((r) => setTimeout(r, 150));
  const buyuk = jsonGonder(port, { x: 'b'.repeat(KUCUK_GOVDE + 1000) });      // bütçe bekler
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(kapi.durum().bekleyen, 1);
  const t0 = Date.now();
  assert.equal((await jsonGonder(port, { k: 1 })).status, 200);
  assert.ok(Date.now() - t0 < 1500, 'küçük istek kuyruk başını beklemedi');
  // Slotların sonuncusu kuyruk başına ayrılır: ikinci küçük istek de geçerse (2 çalışan + 1 boş) sorun yok
  tutan.soket.destroy();
  assert.equal((await buyuk).status, 200);
});

test('kuyruk dolu: 503 + Retry-After; IP sınırı: 429; iletiler kapıya özgü', async () => {
  const { port } = await uygulama({
    azami: 1, kuyrukSiniri: 1, ipBasina: 10, teslimMs: 5000,
    iletiler: { yogun: 'Sunucu şu anda çok sayıda belge okuyor.', ipSiniri: 'Önceki yüklemeniz sürüyor.' },
  });
  const ilk = jsonGonder(port, {}, '/json?bekle=600');
  await new Promise((r) => setTimeout(r, 100));
  const ikinci = jsonGonder(port, {});
  await new Promise((r) => setTimeout(r, 100));
  const ucuncu = await jsonGonder(port, {});
  assert.equal(ucuncu.status, 503);
  assert.equal(ucuncu.headers.get('retry-after'), '15');
  assert.deepEqual(await ucuncu.json(), { error: 'Sunucu şu anda çok sayıda belge okuyor.' });
  assert.equal((await ilk).status, 200);
  assert.equal((await ikinci).status, 200);

  const { port: p2 } = await uygulama({ azami: 1, ipBasina: 1, teslimMs: 5000, iletiler: { ipSiniri: 'Önceki yüklemeniz sürüyor.' } });
  const tutan = jsonGonder(p2, {}, '/json?bekle=400');
  await new Promise((r) => setTimeout(r, 100));
  const r = await jsonGonder(p2, {});
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: 'Önceki yüklemeniz sürüyor.' });
  assert.equal((await tutan).status, 200);
});

// Content-Length'siz (chunked) çok parçalı gövde
function chunkedYukle(port, parcalar, sinir = '----deneme') {
  return new Promise((coz) => {
    const istek = http.request({
      host: '127.0.0.1', port, method: 'POST', path: '/yukle',
      headers: { 'Content-Type': `multipart/form-data; boundary=${sinir}`, 'Transfer-Encoding': 'chunked' },
    }, (res) => {
      let govde = '';
      res.on('data', (d) => { govde += d; });
      res.on('end', () => coz({ durum: res.statusCode, govde }));
    });
    istek.on('error', () => coz({ durum: 0, govde: '' }));
    (async () => {
      for (const p of parcalar) {
        if (!istek.write(p)) await once(istek, 'drain').catch(() => {});
        await new Promise((r) => setImmediate(r));
      }
      istek.end();
    })().catch(() => {});
  });
}
const dosyaParcasi = (sinir, ad, bayt) => Buffer.concat([
  Buffer.from(`--${sinir}\r\nContent-Disposition: form-data; name="files"; filename="${ad}"\r\nContent-Type: application/pdf\r\n\r\n`),
  bayt, Buffer.from('\r\n'),
]);

test('chunked yükleme gerçek bayt sayısıyla sınırlanır (413); sınır altı geçer', async () => {
  const { port } = await uygulama({});
  const s = '----deneme';
  const kucuk = await chunkedYukle(port, [dosyaParcasi(s, 'a.pdf', Buffer.alloc(10 * 1024, 1)), Buffer.from(`--${s}--\r\n`)]);
  assert.deepEqual([kucuk.durum, JSON.parse(kucuk.govde)], [200, { adet: 1 }]);
  const parcalar = Array.from({ length: 40 }, (_, i) => dosyaParcasi(s, `b${i}.pdf`, Buffer.alloc(8 * 1024, 2)));
  const buyuk = await chunkedYukle(port, [...parcalar, Buffer.from(`--${s}--\r\n`)]);
  assert.ok(buyuk.durum === 413 || buyuk.durum === 0, `durum ${buyuk.durum}`);
  if (buyuk.durum === 413) assert.match(buyuk.govde, /Yükleme çok büyük/);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(gunluk.some(([, l]) => /İstek gövdesi kesildi \(boyut sınırı\)/.test(l)));
  assert.equal(beklenmeyen.length, 0, beklenmeyen.map(String).join('; '));
});

test('yarım çok parçalı gövde 400 ve Türkçe ileti; kopan yükleme 500 değil, yığın izi yok', async () => {
  const { port } = await uygulama({});
  // Kapanış sınırı olmayan gövde (bağlantı açık)
  const govde = '------z\r\nContent-Disposition: form-data; name="files"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 kesik';
  const r = await fetch(`http://127.0.0.1:${port}/yukle`, {
    method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=----z' }, body: govde,
  });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'Yükleme yarıda kesildi; dosyayı yeniden yükleyin.' });
  // Gövdenin yarısını yollayıp bağlantıyı kapatan istemci (sekme kapandı, mobil ağ koptu)
  const kopan = yavasIstemci(port, { yol: '/yukle', tur: 'multipart/form-data; boundary=----z', boy: 5000, aralikMs: 0 });
  kopan.soket.write(govde);
  await new Promise((r2) => setTimeout(r2, 100));
  kopan.soket.destroy();
  await new Promise((r2) => setTimeout(r2, 200));
  assert.equal(beklenmeyen.length, 0, beklenmeyen.map(String).join('; '));
  assert.ok(gunluk.some(([ad, l]) => ad === 'warn' && /^Yükleme yarıda kesildi \(istemci bağlantıyı kapattı\): POST \/yukle$/.test(l)));
  assert.ok(!gunluk.some(([, l]) => /\n\s+at /.test(l)), 'günlüğe yığın izi basılmamalı');
});

test('baglantiSinyali: istemci yanıt beklerken giderse iptal olur', async () => {
  const { port } = await uygulama({});
  const istemci = yavasIstemci(port, { yol: '/bekle?ad=giden', boy: 2, aralikMs: 0 });
  istemci.soket.write('{}');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(iptaller, []);
  istemci.soket.destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(iptaller, ['giden']);
});

// Geçerli JSON gövdesini belirli hızda (bayt/sn) yollayan istemci
function hizliIstemci(port, { boy, hiz, adimMs = 50 }) {
  const govde = Buffer.from(JSON.stringify({ x: 'a'.repeat(Math.max(0, boy - 8)) }));
  const soket = net.connect(port, '127.0.0.1');
  soket.write(`POST /json HTTP/1.1\r\nHost: deneme\r\nContent-Type: application/json\r\nContent-Length: ${govde.length}\r\nConnection: close\r\n\r\n`);
  let i = 0;
  const adim = Math.max(1, Math.round((hiz * adimMs) / 1000));
  const z = setInterval(() => {
    if (soket.destroyed || i >= govde.length) { clearInterval(z); return; }
    soket.write(govde.subarray(i, i + adim)); i += adim;
  }, adimMs);
  let yanit = '';
  soket.on('data', (d) => { yanit += d; });
  soket.on('error', () => {});
  const t0 = Date.now();
  return new Promise((coz) => soket.on('close', () => { clearInterval(z); coz({ yanit, ms: Date.now() - t0, gonderilen: i }); }));
}

test('teslim süresi bildirilen boyla uzar (taban ile tavan arasında); boyu bilinmeyen gövdede taban', () => {
  const ayar = { teslimMs: 30e3, teslimHizi: 32 * 1024, teslimTavanMs: 280e3 };
  assert.equal(teslimSuresi(1024, ayar), 30e3 + 31.25);
  // 5,8 MB PDF (100 KB/sn'de 58 sn) ve 8 MB rapor (200 KB/sn'de 41 sn) sığar
  assert.ok(teslimSuresi(5.8 * 1048576, { ...ayar, teslimMs: 45e3 }) > 58e3 * 2);
  assert.equal(teslimSuresi(8 * 1048576, ayar), 280e3, 'tavan');
  assert.equal(teslimSuresi(NaN, ayar), 30e3);
  assert.equal(teslimSuresi(0, ayar), 30e3);
  // Node'un requestTimeout'u isteğin başından sayar: kapıda beklenen süre tavandan düşülür
  assert.equal(teslimSuresi(8 * 1048576, ayar, 45e3), 235e3);
  assert.equal(teslimSuresi(1024, ayar, 45e3), 30e3 + 31.25, 'tavana varmayan süre değişmez');
  assert.equal(teslimSuresi(8 * 1048576, ayar, 400e3), 30e3, 'taban her zaman kalır');
});

test('yavaş ama ilerleyen meşru yükleme taban teslim süresinden sonra kesilmez', async () => {
  // Taban 400 ms; 1.500 baytlık gövde 1.000 bayt/sn'de ~1,5 sn sürer (eskiden 400 ms'de 408)
  const { port } = await uygulama({ azami: 1, teslimMs: 400, teslimHizi: 500, teslimTavanMs: 10000, bostaMs: 200, asgariHiz: 500 });
  const { yanit, ms } = await hizliIstemci(port, { boy: 1500, hiz: 1000 });
  assert.match(yanit, /^HTTP\/1\.1 200/, yanit.slice(0, 120));
  assert.ok(ms > 1000, `${ms} ms`);
});

test('teslim süresi asgari hızla uyumlu: asgari hızın üstünde ilerleyen gövde (kuyruk boşken) kesilmez', async () => {
  // teslimHizi verilmezse asgari hızdır. Eskiden sabit 32 KB/sn'ydi: 16–32 KB/sn arasında ilerleyen
  // (asgari hız kuralını geçen) 2 MB'lık rapor ~94. saniyede 408 alıyordu. Burada ölçek küçük:
  // asgari 500 bayt/sn, gövde 2.000 bayt, 700 bayt/sn'de ~2,9 sn sürer (taban 400 ms).
  const { port } = await uygulama({ azami: 1, teslimMs: 400, teslimTavanMs: 10000, bostaMs: 300, asgariHiz: 500 });
  const { yanit, ms } = await hizliIstemci(port, { boy: 2000, hiz: 700 });
  assert.match(yanit, /^HTTP\/1\.1 200/, yanit.slice(0, 120));
  assert.ok(ms > 2000, `${ms} ms`);
  // Asgari hızın altında kalan gövde yine kesilir
  const yavas = await hizliIstemci(port, { boy: 2000, hiz: 250 });
  assert.match(yavas.yanit, /^HTTP\/1\.1 408/);
  assert.ok(yavas.ms < 1500, `${yavas.ms} ms`);
});

test('sırada bekleyen varken taban süreyi aşan yavaş gövde kesilir (baskı); sıradaki istek yerini alır', async () => {
  const { port, kapi } = await uygulama({
    azami: 1, teslimMs: 400, teslimHizi: 100, teslimTavanMs: 30000, bostaMs: 200, asgariHiz: 100, baskiHizi: 4000, baskiPencereMs: 500,
  });
  const yavas = hizliIstemci(port, { boy: 20000, hiz: 1000 });     // 20 sn sürerdi; teslim süresi 30 sn
  await new Promise((r) => setTimeout(r, 150));
  const t0 = Date.now();
  const sira = jsonGonder(port, { a: 1 });                          // kapı dolu: bekler → baskı
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(kapi.durum().bekleyen, 1);
  const { yanit, ms } = await yavas;
  assert.match(yanit, /^HTTP\/1\.1 408/);
  assert.match(yanit, /Sunucu yoğunken yükleme çok yavaş/);
  assert.ok(ms < 3000, `${ms} ms`);
  const r = await sira;
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.ok(j.kapiBeklemeMs >= 200 && Date.now() - t0 < 3000, `kapıda ${j.kapiBeklemeMs} ms beklendi`);
  assert.ok(gunluk.some(([, s2]) => /İstek gövdesi kesildi \(sıra beklenirken gövde çok yavaş\)/.test(s2)));
});

test('IP başına sınır istemci anahtarıyla sayılır (IPv6 /64 içinde adres değiştirmek yetmez)', async () => {
  const { port } = await uygulama({ azami: 4, ipBasina: 1, teslimMs: 5000 });
  const gonder = (anahtar, yol = '/json') => fetch(`http://127.0.0.1:${port}${yol}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-anahtar': anahtar }, body: '{}',
  });
  const tutan = gonder('2001:db8:aa:cc::/64', '/json?bekle=400');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await gonder('2001:db8:aa:cc::/64')).status, 429);
  assert.equal((await gonder('2001:db8:aa:cd::/64')).status, 200);
  assert.equal((await tutan).status, 200);
});

test('adil sıra: yer açılınca önce en uzun süredir hizmet almamış istemcinin isteği geçer', async () => {
  // Birkaç istemcinin art arda gönderdiği ağır istekler sonradan gelen kullanıcıyı sıranın sonunda bekletemez
  const { port } = await uygulama({ azami: 1, ipBasina: 5, kuyrukSiniri: 10, teslimMs: 5000 });
  const bitenler = [];
  const gonder = (anahtar, ad, bekle) => fetch(`http://127.0.0.1:${port}/json?bekle=${bekle}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-anahtar': anahtar }, body: '{}',
  }).then((r) => { bitenler.push(ad); return r.status; });
  const istekler = [gonder('A', 'A1', 300)];
  await new Promise((r) => setTimeout(r, 50));
  istekler.push(gonder('A', 'A2', 100), gonder('A', 'A3', 100));
  await new Promise((r) => setTimeout(r, 50));
  istekler.push(gonder('B', 'B1', 100));
  assert.deepEqual(await Promise.all(istekler), [200, 200, 200, 200]);
  assert.deepEqual(bitenler, ['A1', 'B1', 'A2', 'A3']);
});
