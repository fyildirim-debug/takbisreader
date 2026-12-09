// Gerçek istemci IP'si (src/istemci-ip.js): CF-Connecting-IP yalnızca eş Cloudflare'deyse geçerlidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import {
  CLOUDFLARE_ARALIKLARI, aralikListesi, istemciIpBul, istemciIpAraKatmani, istemciAnahtari,
} from '../src/istemci-ip.js';

const { liste: CF } = aralikListesi(CLOUDFLARE_ARALIKLARI);
const istek = (ip, cf) => ({ ip, headers: cf === undefined ? {} : { 'cf-connecting-ip': cf } });

test('eş Cloudflare kenar sunucusuysa CF-Connecting-IP istemcinin IP’sidir (IPv4 ve IPv6)', () => {
  assert.equal(istemciIpBul(istek('172.70.1.1', '198.51.100.20'), CF), '198.51.100.20');
  assert.equal(istemciIpBul(istek('162.158.4.9', '2001:db8::7'), CF), '2001:db8::7');
  assert.equal(istemciIpBul(istek('2400:cb00:2049::1', '203.0.113.5'), CF), '203.0.113.5');
  // IPv4'e eşlenmiş IPv6 biçimindeki eş de tanınır; başlıktaki adres yalınlaştırılır
  assert.equal(istemciIpBul(istek('::ffff:104.16.0.1', '::ffff:203.0.113.9'), CF), '203.0.113.9');
});

test('sahtecilik: eş Cloudflare değilse başlık yok sayılır', () => {
  assert.equal(istemciIpBul(istek('203.0.113.50', '1.2.3.4'), CF), '203.0.113.50');
  assert.equal(istemciIpBul(istek('127.0.0.1', '1.2.3.4'), CF), '127.0.0.1');
  assert.equal(istemciIpBul(istek('::ffff:10.0.0.3', '1.2.3.4'), CF), '::ffff:10.0.0.3', 'Cloudflare dışı eş olduğu gibi kalır');
  // Cloudflare aralığının hemen dışı
  assert.equal(istemciIpBul(istek('172.63.255.255', '1.2.3.4'), CF), '172.63.255.255');
  assert.equal(istemciIpBul(istek('172.72.0.0', '1.2.3.4'), CF), '172.72.0.0');
});

test('geçersiz ya da eksik başlıkta eş IP kalır', () => {
  assert.equal(istemciIpBul(istek('172.70.1.1'), CF), '172.70.1.1');
  assert.equal(istemciIpBul(istek('172.70.1.1', 'bilinmiyor'), CF), '172.70.1.1');
  assert.equal(istemciIpBul(istek('172.70.1.1', '1.2.3.4, 5.6.7.8'), CF), '172.70.1.1');
  assert.equal(istemciIpBul(istek(undefined, '1.2.3.4'), CF), undefined);
});

test('ek aralıklar ortam değişkeniyle verilir; geçersizler atlanır', () => {
  const { liste, gecersiz } = aralikListesi(['198.51.100.0/24', '2001:db8::/32', 'yanlis', '10.0.0.0/40', '1.2.3.4']);
  assert.deepEqual(gecersiz, ['yanlis', '10.0.0.0/40', '1.2.3.4']);
  assert.equal(istemciIpBul(istek('198.51.100.7', '203.0.113.1'), liste), '203.0.113.1');
  assert.equal(istemciIpBul(istek('2001:db8::1', '203.0.113.2'), liste), '203.0.113.2');
});

test('ara katman req.ip’i tek yerden değiştirir (trust proxy ile Traefik’in yazdığı eş)', async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(istemciIpAraKatmani({ ekAraliklar: '' }));
  app.get('/ip', (req, res) => res.json({ ip: req.ip, anahtar: req.istemciAnahtari }));
  const sunucu = app.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');
  const adres = `http://127.0.0.1:${sunucu.address().port}/ip`;
  const ip = async (basliklar) => (await (await fetch(adres, { headers: basliklar })).json()).ip;
  try {
    // Traefik eşi (Cloudflare kenarı) X-Forwarded-For'a yazar; gerçek IP CF-Connecting-IP'de
    assert.equal(await ip({ 'X-Forwarded-For': '172.70.1.1', 'CF-Connecting-IP': '198.51.100.20' }), '198.51.100.20');
    // Alan adına doğrudan gelen saldırgan: Traefik kendi gördüğü IP'yi yazar, CF başlığı uydurmadır
    assert.equal(await ip({ 'X-Forwarded-For': '203.0.113.66', 'CF-Connecting-IP': '198.51.100.20' }), '203.0.113.66');
    // Vekilsiz (soket eşi yerel): başlık yok sayılır
    assert.equal(await ip({ 'CF-Connecting-IP': '198.51.100.20' }), '127.0.0.1');
  } finally {
    sunucu.close();
  }
});

test('istemci anahtarı: IPv4 adresin kendisi, IPv6 /64 öneki (aynı /64 içindeki adresler tek istemci)', () => {
  assert.equal(istemciAnahtari('203.0.113.5'), '203.0.113.5');
  assert.equal(istemciAnahtari('::ffff:203.0.113.5'), '203.0.113.5', 'IPv4’e eşlenmiş biçim yalınlaşır');
  assert.equal(istemciAnahtari('2001:db8:77:1::5'), '2001:db8:77:1::/64');
  assert.equal(istemciAnahtari('2001:db8:77:1:ffff:1:2:3'), '2001:db8:77:1::/64');
  assert.equal(istemciAnahtari('2001:DB8:0:0:8:800:200C:417A'), '2001:db8::/64', 'küçük harf, sıfırlar kısaltılır');
  assert.notEqual(istemciAnahtari('2001:db8:77:1::5'), istemciAnahtari('2001:db8:77:2::5'));
  assert.equal(istemciAnahtari('fe80::1%eth0'), 'fe80::/64', 'bölge kimliği anahtara girmez');
  assert.equal(istemciAnahtari('64:ff9b::192.0.2.1'), '64:ff9b::/64', 'gömülü IPv4');
  // Önek uzunluğu seçilebilir
  assert.equal(istemciAnahtari('2001:db8:77:1ab::5', 56), '2001:db8:77:100::/56');
  assert.equal(istemciAnahtari('2001:db8:77:1::5', 48), '2001:db8:77::/48');
  assert.equal(istemciAnahtari('2001:db8:77:1::5', 128), '2001:db8:77:1::5');
  assert.equal(istemciAnahtari('2001:db8:77:1::5', 7), '2001:db8:77:1::/64', 'geçersiz önek varsayılana döner');
  // IP olmayan girdi olduğu gibi (boşsa "bilinmiyor")
  assert.equal(istemciAnahtari(undefined), 'bilinmiyor');
  assert.equal(istemciAnahtari(''), 'bilinmiyor');
  assert.equal(istemciAnahtari('yerel'), 'yerel');
});

test('ara katman istemci anahtarını da kurar (Cloudflare ardındaki IPv6 istemci)', async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(istemciIpAraKatmani({ ekAraliklar: '' }));
  app.get('/ip', (req, res) => res.json({ ip: req.ip, anahtar: req.istemciAnahtari }));
  const sunucu = app.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');
  try {
    const r = await (await fetch(`http://127.0.0.1:${sunucu.address().port}/ip`, { headers: { 'X-Forwarded-For': '172.70.3.3', 'CF-Connecting-IP': '2001:db8:aa:cc::1f' } })).json();
    assert.deepEqual(r, { ip: '2001:db8:aa:cc::1f', anahtar: '2001:db8:aa:cc::/64' });
  } finally {
    sunucu.close();
  }
});
