/**
 * Sunucu tümleşik testi: gerçek süreç, boş bir bağlantı noktası ve geçici
 * veri dizini. /api/parse okuma özetini (okuma motorunun öz denetiminden)
 * döndürür ve sayaca yazar; /api/geri-bildirim doğrular ve hız sınırlıdır;
 * /stats okuma kalitesini ve uyarı adlarını gösterir.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import http from 'http';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument } from 'pdf-lib';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KULLANICI = 'test-yonetici';
const SIFRE = 'test-sifre-' + Math.random().toString(36).slice(2);
let sunucu, taban, veriDizini;

const bosPort = () => new Promise((coz) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => coz(port)); });
});

before(async () => {
  const port = await bosPort();
  veriDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-sunucu-'));
  taban = `http://127.0.0.1:${port}`;
  sunucu = spawn(process.execPath, ['src/server.js'], {
    cwd: KOK,
    env: { ...process.env, PORT: String(port), DATA_DIR: veriDizini, STATS_USER: KULLANICI, STATS_PASS: SIFRE, TRUST_PROXY: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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

test('/healthz', async () => {
  const r = await fetch(`${taban}/healthz`);
  assert.equal(await r.text(), 'ok');
});

test('/surum: arayüz kimliği döner, önbelleğe girmez; betik ve stiller her kullanımda sorulur', async () => {
  const r = await fetch(`${taban}/surum`);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match((await r.json()).surum, /^[0-9a-f]{12}$/);
  for (const yol of ['/js/surum.js', '/js/kaynak-panel.mjs', '/css/ekler.css', '/olcum/olcum.js']) {
    const y = await fetch(taban + yol);
    assert.equal(y.headers.get('cache-control'), 'private, no-cache', yol);
    // fetch koşullu isteğe kendisi "no-cache" ekler ve 304 alamaz; tarayıcı gibi düz istek gönderilir
    const kod = await new Promise((c, red) => http.get(taban + yol, { headers: { 'If-None-Match': y.headers.get('etag') } }, (x) => { x.resume(); c(x.statusCode); }).on('error', red));
    assert.equal(kod, 304, yol);
  }
  assert.doesNotMatch((await fetch(`${taban}/vendor/pdfjs/pdf.min.mjs`)).headers.get('cache-control'), /no-cache/);
  // Sayfa yayındaki sürümü taşır; değişmediyse 304
  const { surum } = await (await fetch(`${taban}/surum`)).json();
  const ana = await fetch(`${taban}/`);
  assert.match(await ana.text(), new RegExp(`^<!DOCTYPE html>\\s*<html data-surum="${surum}" lang="tr">`, 'i'));
  assert.equal(ana.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  const yok = await fetch(`${taban}/js/olmayan.js`);
  assert.deepEqual([yok.status, yok.headers.get('cache-control')], [404, 'no-store'], '404 vekilde saklanmaz');
});

const fikstur = (ad) => fs.readFileSync(path.join(KOK, 'test', 'fixtures', ad));

// Kurum eklerinde sık: birden çok Web Tapu çıktısı tek PDF'te birleştirilmiş
async function birlesikBelge(...adlar) {
  const pdf = await PDFDocument.create();
  for (const ad of adlar) {
    const kaynak = await PDFDocument.load(fikstur(ad));
    for (const s of await pdf.copyPages(kaynak, kaynak.getPageIndices())) pdf.addPage(s);
  }
  return Buffer.from(await pdf.save());
}

test('/api/parse: her dosya için okuma özeti döner', async () => {
  const fd = new FormData();
  const ekle = (bayt, ad) => fd.append('files', new Blob([bayt], { type: 'application/pdf' }), ad);
  // Eski motor bu belgede ipoteği okuyamıyordu ("kısmi"); koordinatlı motor okuyor
  for (const ad of ['webtapu-ipotek-okunamayan-1.pdf', 'taranmis-webtapu-kat-irtifaki.pdf', 'banka-garanti.pdf']) ekle(fikstur(ad), ad);
  ekle(await birlesikBelge('webtapu-sade-satis.pdf', 'webtapu-ipotek-bir.pdf'), 'iki-kayit.pdf');
  const r = await fetch(`${taban}/api/parse`, { method: 'POST', body: fd });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.sonuclar.map((s) => s.dosyaAdi), ['webtapu-ipotek-okunamayan-1.pdf', 'taranmis-webtapu-kat-irtifaki.pdf',
    'banka-garanti.pdf', 'iki-kayit.pdf — kayıt 1/2', 'iki-kayit.pdf — kayıt 2/2']);
  const sonuc = Object.fromEntries(j.sonuclar.map((s) => [s.dosyaAdi, s]));
  const durum = (ad) => sonuc[ad].okuma;

  assert.deepEqual(durum('webtapu-ipotek-okunamayan-1.pdf'), { durum: 'tam', bicim: 'webtapu', uyariKodlari: [] });
  assert.equal(sonuc['webtapu-ipotek-okunamayan-1.pdf'].veri.ipotekler.length, 1);
  // Metin katmanı yok: "boş" değil "taranmış"; belge yine başarıyla döner, uyarısıyla
  assert.deepEqual(durum('taranmis-webtapu-kat-irtifaki.pdf'), { durum: 'taranmis', bicim: 'bilinmiyor', uyariKodlari: ['metin-yok'] });
  assert.equal(sonuc['taranmis-webtapu-kat-irtifaki.pdf'].basarili, true);
  assert.match(sonuc['taranmis-webtapu-kat-irtifaki.pdf'].uyari, /karakter metin/);
  assert.deepEqual(durum('banka-garanti.pdf'), { durum: 'tam', bicim: 'banka-garanti', uyariKodlari: [] });
  // Çok kayıtlı PDF: her kayıt ayrı sonuç (aynı dosyadan: dosyaSira), kendi okuma özetiyle
  for (const [i, ad] of ['iki-kayit.pdf — kayıt 1/2', 'iki-kayit.pdf — kayıt 2/2'].entries()) {
    assert.deepEqual(durum(ad), { durum: 'tam', bicim: 'webtapu', uyariKodlari: [] });
    assert.deepEqual(sonuc[ad].kayit, { sira: i + 1, toplam: 2, sayfaAraligi: i ? [3, 6] : [1, 2] });
    assert.equal(sonuc[ad].dosyaSira, 3);
    assert.equal(sonuc[ad].sayfaSayisi, 6);
  }
});

test('/api/geri-bildirim: doğrulama ve 10/10 dk hız sınırı', async () => {
  const gonder = (govde) => fetch(`${taban}/api/geri-bildirim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde),
  });
  assert.equal((await gonder({ bolum: 'yok' })).status, 400);
  assert.equal((await gonder({ bolum: 'ipotek', not: 'x'.repeat(501) })).status, 400);
  // Hatalı istekler de sınırdan düşer: 10 - 2 = 8 başarılı istek hakkı kalır
  for (let i = 0; i < 8; i++) {
    const r = await gonder({ bolum: 'malik', not: `deneme notu ${i}`, bicim: 'webtapu' });
    assert.equal(r.status, 200, `istek ${i}`);
    assert.deepEqual(await r.json(), { ok: true });
  }
  const sinir = await gonder({ bolum: 'malik', not: 'fazla' });
  assert.equal(sinir.status, 429);
  assert.ok(sinir.headers.get('retry-after'));
});

// Eski /stats panosu yönetim paneline taşındı (/admin#/trafik). Aynı veri artık
// oturumlu JSON API'den gelir; ADMIN_SIFRE_OZETI yoksa giriş şifresi STATS_PASS'tir.
test('/stats yönetim paneline yönlenir; okuma kalitesi ve notlar yönetim API’sinde (STATS_PASS ile giriş)', async () => {
  const y = await fetch(`${taban}/stats`, { redirect: 'manual' });
  assert.equal(y.status, 302);
  assert.equal(y.headers.get('location'), '/admin#/trafik');
  assert.equal((await fetch(`${taban}/api/admin/ozet`)).status, 401);
  const g = await fetch(`${taban}/api/admin/giris`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify({ sifre: SIFRE }),
  });
  assert.equal(g.status, 204);
  const Cookie = g.headers.get('set-cookie').split(';')[0];
  const al = async (yol) => (await fetch(`${taban}${yol}`, { headers: { Cookie } })).json();
  const o = await al('/api/admin/ozet?gun=1');
  // Sayaç DOSYA başınadır: 4 PDF'in 3'ü tam (iki kayıtlı PDF bir kez sayılır), 1 taranmış
  assert.equal(o.kpi.bugun, 4);
  const { tam, kismi, bos, taranmis, hata } = o.gunluk.at(-1);
  assert.deepEqual({ tam, kismi, bos, taranmis, hata }, { tam: 3, kismi: 0, bos: 0, taranmis: 1, hata: 0 });
  assert.ok(o.uyarilar.some((u) => u.kod === 'metin-yok' && u.ad === 'Metin katmanı yok (taranmış)'));
  assert.ok(o.bicimler.some((b) => b.bicim === 'banka-garanti'));
  assert.ok((await al('/api/admin/geri-bildirimler')).kayitlar.some((k) => k.not === 'deneme notu 7'));
});

test('yakın çevre yalnız her projeye açık Overpass sunucusuna sorulur', () => {
  const ana = fs.readFileSync(path.join(KOK, 'public', 'index.html'), 'utf8'), konum = fs.readFileSync(path.join(KOK, 'src', 'konum.js'), 'utf8');
  for (const s of [ana, konum]) { assert.doesNotMatch(s, /overpass-api\.de/); assert.match(s, /https:\/\/overpass\.private\.coffee\/api\/interpreter/); }
});

test('/api/konum kapalıdır: TKGM’ye sunucudan da istek gitmez', () => {
  const sunucu = fs.readFileSync(path.join(KOK, 'src', 'server.js'), 'utf8'), konum = fs.readFileSync(path.join(KOK, 'src', 'konum.js'), 'utf8');
  assert.doesNotMatch(sunucu, /parselSorgu/);
  assert.doesNotMatch(konum, /cbsapi\.tkgm\.gov\.tr/);
});

test('Umami: ziyaretçi sayfalarında yalnız istatistik; oturum kaydedici ve yönetim panelinde Umami yok', () => {
  const pub = path.join(KOK, 'public'); const oku = (y) => fs.readFileSync(path.join(pub, y), 'utf8');
  for (const f of fs.readdirSync(pub).filter((x) => x.endsWith('.html'))) {
    assert.equal(oku(f).split('<script defer src="https://stats.arnexlab.com/script.js" data-website-id="').length, 2, f);
    assert.doesNotMatch(oku(f), /stats\.arnexlab\.com\/recorder/, `${f}: oturum kaydedici olmamalı`);
  }
  // Yönetim paneli PDF'lerin kendisini gösterir: oraya hiç konmaz
  for (const f of fs.readdirSync(path.join(pub, 'admin'))) assert.doesNotMatch(oku(`admin/${f}`), /stats\.arnexlab/, f);
  // Kaydedici bir gün eklenirse belge verisi yine korunsun: rr-block alanı kaydedilmez, rr-mask altındaki yazıyı yıldızlar, rr-ignore dosya kutusunun adını yazmaz
  const ana = oku('index.html');
  assert.match(ana, /<div id="current" class="rr-block">/); assert.match(ana, /<div id="histList" class="rr-block">/);
  for (const f of ['index.html', 'alan-olcumu.html']) assert.match(oku(f), /<body class="rr-mask">/, f);
  assert.match(oku('alan-olcumu.html').match(/<[a-z]+[^>]*id="fileName"[^>]*>/)[0], /rr-block/, 'plan dosyasının adı (ipucu metni dahil)');
  assert.match(oku('js/kaynak-panel.mjs'), /className = 'kp-panel rr-block'/);
  const kaynaklar = [...fs.readdirSync(pub).filter((x) => x.endsWith('.html')), ...['js', 'olcum'].flatMap((d) => fs.readdirSync(path.join(pub, d)).filter((x) => /\.m?js$/.test(x)).map((x) => `${d}/${x}`))];
  for (const f of kaynaklar) for (const [kutu] of oku(f).matchAll(/<input[^>]*type="file"[^>]*>/g)) assert.match(kutu, /rr-ignore/, `${f}: ${kutu.slice(0, 80)}`);
});
