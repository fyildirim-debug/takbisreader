/**
 * Sunucu tümleşik testi: gerçek süreç, boş bir bağlantı noktası ve geçici
 * veri dizini. /api/parse okuma özetini döndürür ve sayaca yazar;
 * /api/geri-bildirim doğrular ve hız sınırlıdır; /stats yeni kartı gösterir.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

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
    // OCR_KAPALI: taranmış fikstür bu hızlı testte OCR'lanmaz (OCR uçtan uca test/ocr/sunucu-ocr.test.js'te)
    env: { ...process.env, PORT: String(port), DATA_DIR: veriDizini, STATS_USER: KULLANICI, STATS_PASS: SIFRE, TRUST_PROXY: '0', OCR_KAPALI: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((coz, red) => {
    const zaman = setTimeout(() => red(new Error('sunucu 15 sn içinde açılmadı')), 15000);
    sunucu.stdout.on('data', (d) => { if (String(d).includes('çalışıyor')) { clearTimeout(zaman); coz(); } });
    sunucu.on('exit', (k) => { clearTimeout(zaman); red(new Error(`sunucu kapandı (${k})`)); });
  });
});

after(() => {
  sunucu?.kill('SIGTERM');
  if (veriDizini) fs.rmSync(veriDizini, { recursive: true, force: true });
});

test('/healthz', async () => {
  const r = await fetch(`${taban}/healthz`);
  assert.equal(await r.text(), 'ok');
});

test('/api/parse: her dosya için okuma özeti döner', async () => {
  const fd = new FormData();
  for (const ad of ['webtapu-ipotek-okunamayan-1.pdf', 'taranmis-webtapu-kat-irtifaki.pdf', 'banka-garanti.pdf']) {
    fd.append('files', new Blob([fs.readFileSync(path.join(KOK, 'test', 'fixtures', ad))], { type: 'application/pdf' }), ad);
  }
  const r = await fetch(`${taban}/api/parse`, { method: 'POST', body: fd });
  assert.equal(r.status, 200);
  const j = await r.json();
  const durum = Object.fromEntries(j.sonuclar.map((s) => [s.dosyaAdi, s.okuma]));
  assert.deepEqual(durum['webtapu-ipotek-okunamayan-1.pdf'], { durum: 'kismi', bicim: 'webtapu', uyariKodlari: ['ipotek-okunamadi'] });
  assert.equal(durum['taranmis-webtapu-kat-irtifaki.pdf'].durum, 'taranmis');
  assert.equal(durum['banka-garanti.pdf'].durum, 'tam');
  assert.equal(durum['banka-garanti.pdf'].bicim, 'banka');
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

test('/stats: yetkisiz 401; yetkili sayfada okuma kalitesi ve notlar', async () => {
  assert.equal((await fetch(`${taban}/stats`)).status, 401);
  const r = await fetch(`${taban}/stats`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${KULLANICI}:${SIFRE}`).toString('base64') },
  });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Okuma Kalitesi/);
  assert.match(html, /İpotek başlığı var, ipotek okunamadı/);
  assert.match(html, /deneme notu 7/);
});
