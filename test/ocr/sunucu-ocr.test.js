/**
 * Sunucu + OCR uçtan uca (yavaş; `npm run test:ocr`): /api/parse taranmış
 * belgeyi OCR ile okur, OCR'ın ayrı hız sınırı aşılınca belge OCR'sız ve
 * nedeni yazılı döner (metin katmanlı belge etkilenmez), /stats OCR'ı sayar.
 * Bağlantı noktası boş bir porttan seçilir (OCR_TEST_PORT ile sabitlenebilir).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { KOK, FIKSTUR } from './olcum.js';

const KULLANICI = 'ocr-test';
const SIFRE = 'ocr-sifre-' + Math.random().toString(36).slice(2);
let sunucu, taban, veriDizini;

const bosPort = () => new Promise((coz) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => coz(port)); });
});

before(async () => {
  const port = Number(process.env.OCR_TEST_PORT) || await bosPort();
  veriDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-ocr-'));
  taban = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), DATA_DIR: veriDizini, STATS_USER: KULLANICI, STATS_PASS: SIFRE, TRUST_PROXY: '0', OCR_SINIR: '1' };
  delete env.OCR_KAPALI;
  sunucu = spawn(process.execPath, ['src/server.js'], { cwd: KOK, env, stdio: ['ignore', 'pipe', 'pipe'] });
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

async function yukle(...adlar) {
  const fd = new FormData();
  for (const ad of adlar) fd.append('files', new Blob([fs.readFileSync(path.join(FIKSTUR, ad))], { type: 'application/pdf' }), ad);
  const r = await fetch(`${taban}/api/parse`, { method: 'POST', body: fd });
  assert.equal(r.status, 200);
  return Object.fromEntries((await r.json()).sonuclar.map((s) => [s.dosyaAdi, s]));
}

test('/api/parse: taranmış belge OCR ile okunur; OCR sınırı aşılınca OCR\'sız ve nedeniyle döner', async () => {
  const ilk = await yukle('taranmis-webtapu-kat-irtifaki.pdf', 'webtapu-sade-satis.pdf');
  const t = ilk['taranmis-webtapu-kat-irtifaki.pdf'];
  assert.ok(t.veri.ocr, 'veri.ocr bekleniyor');
  assert.equal(t.veri.ocr.motor, 'tesseract');
  assert.equal(t.okuma.durum, 'tam');
  assert.equal(t.veri.tapuKayit.adaParsel, '8371/6');
  assert.match(t.uyari, /OCR \(optik karakter tanıma\) ile okundu/);
  assert.equal(ilk['webtapu-sade-satis.pdf'].veri.ocr, undefined);

  // OCR_SINIR=1: ikinci taranmış belge OCR'sız; metin katmanlı belge etkilenmez
  const ikinci = await yukle('taranmis-webtapu-kat-irtifaki.pdf', 'webtapu-sade-satis.pdf');
  const t2 = ikinci['taranmis-webtapu-kat-irtifaki.pdf'];
  assert.equal(t2.veri.ocr, undefined);
  assert.match(t2.uyari, /OCR sınırına ulaşıldı \(10 dakikada en çok 1 taranmış belge\)/);
  assert.equal(t2.okuma.durum, 'bos');
  assert.equal(ikinci['webtapu-sade-satis.pdf'].okuma.durum, ilk['webtapu-sade-satis.pdf'].okuma.durum);
});

test('/stats: OCR ile okunan belge sayılır', async () => {
  const r = await fetch(`${taban}/stats`, { headers: { Authorization: 'Basic ' + Buffer.from(`${KULLANICI}:${SIFRE}`).toString('base64') } });
  assert.equal(r.status, 200);
  const html = await r.text();
  const m = html.match(/<div class="cv">(\d+)<\/div><div class="cl">OCR ile Okunan/);
  assert.ok(m, 'OCR kartı bulunamadı');
  assert.equal(Number(m[1]), 1);
});
