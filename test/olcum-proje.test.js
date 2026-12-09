// Alan ölçümü proje verisinin denetimi (public/olcum/proje.js): "Proje aç" ile seçilen .olcum
// dosyası ve tarayıcıdaki otomatik kayıt panelde HTML'e yazılmadan önce buradan geçer. Hazırlanmış
// dosyadaki kimlik/renk alanına konan HTML/olay yükü (kalıcı XSS) dosyayı tümden reddettirmeli;
// uygulamanın kendi kaydettiği proje ise olduğu gibi açılmalı.
// Betik DOM'suz bir vm bağlamında yüklenir. Veriler uydurmadır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, atob };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(KOK, 'public/olcum/proje.js'), 'utf8'), ctx, { filename: 'public/olcum/proje.js' });
const P = ctx.OlcumProje;
const duz = (x) => JSON.parse(JSON.stringify(x));

// 1×1 PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const alan = (ek = {}) => ({
  id: 'k3x9a1bq', kind: 'area', name: 'Salon', cat: 'Net', sign: 1, color: '#2459c4',
  pts: [{ x: 5, y: 5 }, { x: 50, y: 5 }, { x: 50.5, y: 49.25 }], visible: true, ...ek,
});
const proje = (sekiller = [alan()], ek = {}) => JSON.stringify({
  app: 'takbis-olcum', v: 1,
  file: { name: 'plan.png', type: 'image/png', data: PNG },
  pages: { 0: { scale: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, meters: 2.6 }, shapes: sekiller, seq: 1, lseq: 0 } },
  ...ek,
});
const reddet = (metin, beklenen) => assert.throws(() => P.projeDogrula(metin), (e) => {
  assert.equal(e.name, 'ProjeHatasi');
  assert.match(e.message, beklenen);
  return true;
});

test('uygulamanın kaydettiği proje olduğu gibi açılır', () => {
  const p = P.projeDogrula(proje([alan(), alan({ id: 'm2', kind: 'line', name: 'Mesafe 1', pts: [{ x: 1, y: 1 }, { x: 9, y: 9 }], sign: undefined, cat: undefined })]));
  assert.equal(p.ad, 'plan.png');
  assert.equal(p.tur, 'image/png');
  assert.equal(p.baytlar.length, 69);
  assert.deepEqual([...p.baytlar.slice(1, 4)].map((b) => String.fromCharCode(b)).join(''), 'PNG');
  const s = duz(p.sayfalar);
  assert.deepEqual(s['0'].scale, { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, meters: 2.6 });
  assert.deepEqual(s['0'].shapes[0], alan());
  assert.equal(s['0'].shapes[1].cat, 'Net');
  assert.equal(s['0'].shapes[1].sign, 1);
  // Eski "elifcad" proje dosyası ve sayfasız proje de açılır
  assert.deepEqual(duz(P.projeDogrula(proje([], { app: 'elifcad', pages: undefined })).sayfalar), {});
});

test('kimliğe konan HTML yükü dosyayı reddettirir', () => {
  reddet(proje([alan({ id: 'a"><img src=x onerror="window.__xss=1">' })]), /1\. sayfadaki 1\. alanın kimliği geçersiz/);
  reddet(proje([alan({ id: '' })]), /kimliği geçersiz/);
  reddet(proje([alan({ id: 7 })]), /kimliği geçersiz/);
  reddet(proje([alan(), alan()]), /kimliği başka bir alanla aynı/);
});

test('renk yalnız #rrggbb; olay özniteliği eklenen renk reddedilir', () => {
  reddet(proje([alan({ color: '#c00" onmouseover="window.__xss=1' })]), /rengi #rrggbb biçiminde değil/);
  reddet(proje([alan({ color: 'red' })]), /rengi/);
  reddet(proje([alan({ color: '#c00' })]), /rengi/);
  assert.equal(duz(P.projeDogrula(proje([alan({ color: '#ABCDEF' })])).sayfalar)['0'].shapes[0].color, '#abcdef');
});

test('sayılar sonlu olmalı; tür, kategori, işlem ve ölçek denetlenir', () => {
  reddet(proje([alan({ pts: [{ x: 1, y: 1 }, { x: '2', y: 2 }, { x: 3, y: 3 }] })]), /2\. köşesinin koordinatı/);
  reddet(proje([alan({ pts: [{ x: 1, y: 1 }, { x: 1e400, y: 2 }, { x: 3, y: 3 }] })]), /koordinatı geçerli bir sayı değil/);
  reddet(proje([alan({ pts: [{ x: 1, y: 1 }, { x: 2, y: 2 }] })]), /köşe sayısı geçersiz/);
  reddet(proje([alan({ kind: 'script' })]), /türü tanınmıyor/);
  reddet(proje([alan({ cat: '<b>Net</b>' })]), /kategorisi tanınmıyor/);
  reddet(proje([alan({ sign: 'x' })]), /işlem/);
  reddet(proje([alan({ visible: 'evet' })]), /görünürlük/);
  reddet(proje([alan({ name: { toString: 1 } })]), /adı geçersiz/);
  reddet(proje([alan()], { pages: { 0: { scale: { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: -1 }, shapes: [] } } }), /ölçeği geçersiz/);
  reddet(proje([alan()], { pages: { __proto__x: { shapes: [] } } }), /sayfa numarası geçersiz/);
  reddet(proje([alan()], { pages: { 0: { shapes: {} } } }), /alan listesi/);
  reddet(proje([alan()], { pages: { 0: { shapes: [], seq: -1 } } }), /sayaçları/);
  reddet(proje([alan()], { pages: [] }), /sayfaları okunamadı/);
});

test('dosya düzeyi: JSON, uygulama, plan türü ve base64 denetimi', () => {
  reddet('<html>', /JSON okunamadı/);
  reddet(JSON.stringify({ app: 'baska', file: {} }), /ölçüm projesi değil/);
  reddet(proje([], { file: undefined }), /plan dosyası yok/);
  reddet(proje([], { file: { name: 'plan.html', type: 'text/html', data: PNG } }), /PDF ya da görsel/);
  reddet(proje([], { file: { name: 'plan', type: 'application/octet-stream', data: PNG } }), /PDF ya da görsel/);
  reddet(proje([], { file: { name: 'plan.png', type: 'image/png"><script>', data: PNG } }), /PDF ya da görsel/);
  reddet(proje([], { file: { name: 'plan.png', type: 5, data: PNG } }), /PDF ya da görsel/);
  reddet(proje([], { file: { name: 'plan.png', type: 'image/png', data: '<svg onload=1>' } }), /plan verisi bozuk/);
  reddet(proje([], { file: { name: '', type: 'image/png', data: PNG } }), /adı geçersiz/);
});

test('plan açan her görsel türüyle kaydedilen proje açılır (SVG, AVIF, ICO; adı görsel, türü genel)', () => {
  // olcum.js openFile her image/* türünü açıyor ve türünü projeye yazıyordu; proje denetimi yalnız
  // PNG/JPG/WEBP/GIF/BMP kabul ettiği için kullanıcının SVG planlı kendi projesi açılmıyordu
  const tur = (name, type) => P.projeDogrula(proje([], { file: { name, type, data: PNG } })).tur;
  assert.equal(tur('plan.svg', 'image/svg+xml'), 'image/svg+xml');
  assert.equal(tur('plan.avif', 'image/avif'), 'image/avif');
  assert.equal(tur('plan.ico', 'image/vnd.microsoft.icon'), 'image/vnd.microsoft.icon');
  assert.equal(tur('plan.ico', 'image/x-icon'), 'image/x-icon');
  assert.equal(tur('plan.pdf', 'application/pdf'), 'application/pdf');
  assert.equal(tur('Plan.SVG', 'IMAGE/SVG+XML'), 'image/svg+xml', 'tür küçük harfe indirilir');
  // Adı görsel uzantılı, türü genel ya da boş: openFile adından açar; tür uzantıdan kurulur
  assert.equal(tur('plan.png', 'application/octet-stream'), 'image/png');
  assert.equal(tur('plan.JPG', ''), 'image/jpeg');
  assert.equal(tur('plan.png', 'text/html'), 'image/png', 'HTML türü görsel olarak açılır (yalnız <img>e gider)');
});

test('ad metni korunur; yalnız denetim karakterleri boşluğa çevrilir', () => {
  const s = duz(P.projeDogrula(proje([alan({ name: 'Salon\t"<b>"\nKöşe' })])).sayfalar);
  assert.equal(s['0'].shapes[0].name, 'Salon "<b>" Köşe');
});

test('tarayıcıdaki otomatik kayıt (sayfalar nesnesi) aynı denetimden geçer', () => {
  const zehirli = { 0: { scale: null, shapes: [alan({ id: 'a"><img src=x onerror=alert(1)>' })], seq: 1, lseq: 0 } };
  assert.throws(() => P.sayfalariDogrula(zehirli), /kimliği geçersiz/);
  assert.deepEqual(duz(P.sayfalariDogrula({ 2: { scale: null, shapes: [alan()], seq: 1, lseq: 0 } }))['2'].shapes[0].id, 'k3x9a1bq');
  assert.deepEqual(duz(P.sayfalariDogrula(null)), {});
});
