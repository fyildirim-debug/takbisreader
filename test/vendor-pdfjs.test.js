/**
 * Tarayıcıdaki pdf.js kopyası (public/vendor/pdfjs) kurulu pdfjs-dist ile aynı mı?
 *
 * Sunucu tarafı pdfjs-dist'i node_modules'tan, tarayıcı tarafı (kaynak paneli, alan ölçümü)
 * public/vendor/pdfjs kopyasından kullanır. Paket bir güvenlik güncellemesiyle yükseltilip
 * kopya unutulursa tarayıcı eski (açıklı) sürümde kalırdı; bu test o kaymayı yakalar.
 * Çözüm: `npm run vendor:pdfjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAKET = path.dirname(require.resolve('pdfjs-dist/package.json'));
const VENDOR = path.join(KOK, 'public', 'vendor', 'pdfjs');
const ozet = (dosya) => crypto.createHash('sha256').update(fs.readFileSync(dosya)).digest('hex');

test('vendor kopyası kurulu pdfjs-dist ile bayt bayt aynı', () => {
  const surum = JSON.parse(fs.readFileSync(path.join(PAKET, 'package.json'), 'utf8')).version;
  for (const [kaynak, ad] of [
    ['legacy/build/pdf.min.mjs', 'pdf.min.mjs'],
    ['legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
    ['LICENSE', 'LICENSE'],
  ]) {
    const kopya = path.join(VENDOR, ad);
    assert.ok(fs.existsSync(kopya), `${ad} yok — npm run vendor:pdfjs`);
    assert.equal(ozet(kopya), ozet(path.join(PAKET, kaynak)),
      `public/vendor/pdfjs/${ad} kurulu pdfjs-dist ${surum} ile aynı değil — npm run vendor:pdfjs`);
  }
  const not = fs.readFileSync(path.join(VENDOR, 'SURUM.md'), 'utf8');
  assert.ok(not.includes(surum), `SURUM.md sürüm satırı ${surum} değil`);
});

test('eski pdf.js 3.x kopyaları geri gelmedi', () => {
  // Alan ölçümü eskiden kendi pdf.js 3.11.174 UMD kopyasını taşıyordu (CVE-2024-4367)
  for (const ad of ['pdf.min.js', 'pdf.worker.min.js']) {
    assert.ok(!fs.existsSync(path.join(KOK, 'public', 'olcum', ad)), `public/olcum/${ad} silinmeli`);
  }
  const html = fs.readFileSync(path.join(KOK, 'public', 'alan-olcumu.html'), 'utf8');
  assert.ok(!/pdf(\.worker)?\.min\.js/.test(html), 'alan-olcumu.html eski pdf.js betiğini yüklüyor');
});

// Modül betikleri (import()) yalnızca JavaScript MIME türüyle çalışır; sunucu
// X-Content-Type-Options: nosniff gönderdiği için yanlış tür sayfayı sessizce bozardı.
let sunucu, taban, veriDizini;
const bosPort = () => new Promise((coz) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => coz(port)); });
});
before(async () => {
  const port = await bosPort();
  veriDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-vendor-'));
  taban = `http://127.0.0.1:${port}`;
  sunucu = spawn(process.execPath, ['src/server.js'], {
    cwd: KOK,
    env: { ...process.env, PORT: String(port), DATA_DIR: veriDizini, TRUST_PROXY: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((coz, red) => {
    const zaman = setTimeout(() => red(new Error('sunucu 15 sn içinde açılmadı')), 15000);
    sunucu.stdout.on('data', (d) => { if (String(d).includes('çalışıyor')) { clearTimeout(zaman); coz(); } });
    sunucu.on('exit', (k) => { clearTimeout(zaman); red(new Error(`sunucu kapandı (${k})`)); });
  });
});
// Sunucu SIGTERM'de istatistikleri diske yazar: dizin, süreç kapandıktan sonra silinir (yoksa ENOTEMPTY)
after(async () => {
  if (sunucu && sunucu.exitCode === null && sunucu.signalCode === null) {
    const kapandi = new Promise((coz) => sunucu.once('exit', coz));
    sunucu.kill('SIGTERM');
    await Promise.race([kapandi, new Promise((coz) => setTimeout(coz, 10000).unref())]);
  }
  if (veriDizini) fs.rmSync(veriDizini, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('pdf.js modülleri JavaScript MIME türüyle sunuluyor', async () => {
  for (const yol of ['/vendor/pdfjs/pdf.min.mjs', '/vendor/pdfjs/pdf.worker.min.mjs', '/js/pdfjs.mjs', '/js/kaynak-panel.mjs', '/js/kaynak-kutu.mjs']) {
    const r = await fetch(taban + yol);
    assert.equal(r.status, 200, yol);
    assert.match(r.headers.get('content-type') || '', /javascript/, yol);
    await r.arrayBuffer();
  }
});
