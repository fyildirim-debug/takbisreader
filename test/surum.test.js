// Açık kalan sekmenin yeni sürüme geçmesi: ne zaman kendiliğinden, ne zaman yalnız şeritle; iş kaybolmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { surumHesapla } from '../src/surum.js';

const KOD = fs.readFileSync(new URL('../public/js/surum.js', import.meta.url), 'utf8');
const DK = 60e3;

/** Sahte saatli tarayıcı sekmesi. */
function sekme({ oturum = {}, depoKapali = false, sayfa = 'A', sunucu = 'A', adres = '', ua = 'Mozilla/5.0 Chrome/140' } = {}) {
  let simdi = 1e12, no = 0, isler = [];
  const olay = {}, govde = [], d = { yenileme: 0, engel: '', hazirlik: 0, sunucu, depoUyarisi: false, gizli: false, sorgu: 0, cevrimdisi: false };
  const kur = (f, ms, tekrar) => { isler.push({ no: ++no, f, z: simdi + ms, tekrar }); return no; };
  const dinle = (ad, f) => (olay[ad] ||= []).push(f);
  const oge = () => { const alt = {}; return { dataset: {}, hidden: false, setAttribute() {}, addEventListener(a, f) { this['on' + a] = f; }, querySelector: (q) => (alt[q] ||= {}) }; };
  const w = {
    Date: class extends Date { static now() { return simdi; } }, Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    setTimeout: (f, ms) => kur(f, ms), clearTimeout: (n) => { isler = isler.filter((i) => i.no !== n); }, setInterval: (f, ms) => kur(f, ms, ms),
    navigator: { userAgent: ua, get onLine() { return !d.cevrimdisi; } }, addEventListener: dinle, JSON, Object,
    document: { documentElement: { dataset: sayfa ? { surum: sayfa } : {} }, querySelectorAll: () => (d.depoUyarisi ? [{ hidden: false }] : []), get hidden() { return d.gizli; }, addEventListener: dinle, createElement: oge, body: { appendChild: (e) => govde.push(e) } },
    sessionStorage: { getItem: (k) => { if (depoKapali) throw new Error('kapalı'); return oturum[k] ?? null; }, setItem: (k, v) => { if (depoKapali) throw new Error('kapalı'); oturum[k] = v; } },
    location: { pathname: '/', search: adres, replace: (a) => { assert.equal(a, '/?yenileme'); d.yenileme++; } }, history: { replaceState: (x, y, a) => { d.temizAdres = a; } }, RegExp,
    fetch: async (yol, sec) => { if (yol === '/') { d.tazelenen = sec; return { ok: true }; } d.sorgu++; if (d.cevrimdisi) throw new Error('ağ yok'); return { ok: true, json: async () => ({ surum: d.sunucu }) }; },
  };
  w.window = w;
  vm.runInNewContext(KOD, w);
  const bekle = () => new Promise((c) => setImmediate(c));
  d.basla = async () => { w.TakbisSurum.kur({ mesgul: () => d.engel, hazirla: () => { d.hazirlik++; }, konum: () => ({ id: 'd1', y: 40 }) }); await bekle(); };
  d.gec = async (ms) => {
    for (const son = simdi + ms; ;) {
      const i = isler.filter((x) => x.z <= son).sort((a, b) => a.z - b.z)[0];
      if (!i) { simdi = son; break; }
      simdi = i.z; if (i.tekrar) i.z += i.tekrar; else isler = isler.filter((x) => x !== i);
      i.f(); await bekle();
    }
  };
  d.dokun = (belgede, type = 'pointerdown') => olay[type].forEach((f) => f({ type, target: { closest: (q) => (belgede && q.includes('#current') ? {} : null) } }));
  d.gorun = async (g) => { d.gizli = !g; olay.visibilitychange.forEach((f) => f({})); await bekle(); };
  d.serit = () => govde.find((e) => !e.hidden) || null;
  d.tikla = (ne) => d.serit().onclick({ target: { closest: () => ({ dataset: { surum: ne } }) } });
  return Object.assign(d, { oturum, donus: () => w.TakbisSurum.donus() });
}

test('sürüm değişmedikçe hiçbir şey olmaz; durgun sekme yeni sürümde kendini yeniler', async () => {
  const s = sekme(); await s.basla();
  await s.gec(40 * DK);
  assert.equal(s.yenileme, 0); assert.equal(s.serit(), null);
  assert.ok(s.sorgu >= 7 && s.sorgu <= 10, `sorgu sayısı ${s.sorgu}`);
  s.sunucu = 'B'; await s.gec(7 * DK);
  assert.equal(s.yenileme, 1); assert.equal(s.hazirlik, 1, 'bekleyen yazımlar önce tamamlanır');
});

test('yenilenen sayfa aynı belgeye ve yere bir kez döner; ardından 10 dk yeniden yenilenmez', async () => {
  const s = sekme(); await s.basla(); s.sunucu = 'B'; await s.gec(7 * DK);
  const y = sekme({ oturum: s.oturum, sayfa: 'B', adres: '?yenileme' });
  // yeni sayfanın saati aynı andan sürer
  y.oturum.takbis_yenileme = JSON.stringify({ ...JSON.parse(s.oturum.takbis_yenileme), z: 1e12 });
  assert.deepEqual({ ...y.donus() }, { id: 'd1', y: 40 }); assert.equal(y.donus(), null); assert.equal(y.temizAdres, '/', 'adres temizlenir');
  assert.equal(y.tazelenen.cache, 'reload', 'önbellekteki eski ana sayfa tazelenir'); assert.equal(y.tazelenen.headers['X-Yenileme'], '1');
  y.sunucu = 'B'; await y.basla(); y.sunucu = 'C'; await y.gec(7 * DK);
  assert.equal(y.yenileme, 0, 'yayın sırasında döngüye girmez');
  await y.gec(6 * DK); assert.ok(y.yenileme >= 1);
});

test('açık belgede çalışan kullanıcı: şerit çıkar, 30 dk dokunulmadan yenilenmez', async () => {
  const s = sekme(); await s.basla(); s.dokun(true); s.sunucu = 'B';
  await s.gec(20 * DK);
  assert.equal(s.yenileme, 0); assert.ok(s.serit());
  s.dokun(true); await s.gec(28 * DK); assert.equal(s.yenileme, 0, 'her dokunuş süreyi baştan başlatır');
  await s.gec(4 * DK); assert.ok(s.yenileme >= 1);
});

test('kaybolacak iş varken kendiliğinden hiç yenilenmez; kullanıcı isterse yenilenir', async () => {
  const s = sekme(); await s.basla(); s.engel = 'Rapor metni silinir'; s.sunucu = 'B';
  await s.gec(6 * 60 * DK);
  assert.equal(s.yenileme, 0);
  assert.equal(s.serit().querySelector('[data-surum="neden"]').textContent, 'Rapor metni silinir');
  s.tikla('yenile'); assert.equal(s.yenileme, 1);
});

test('"Sonra" şeridi kapatır, aynı sürüm için yeniden çıkmaz; geri dönülen sürümde uyarı kalkar', async () => {
  const s = sekme(); await s.basla(); s.engel = 'x'; s.sunucu = 'B'; await s.gec(7 * DK);
  s.tikla('sonra'); await s.gec(30 * DK); assert.equal(s.serit(), null);
  s.sunucu = 'C'; await s.gec(7 * DK); assert.ok(s.serit());
  s.sunucu = 'A'; await s.gec(7 * DK); assert.equal(s.serit(), null);
});

test('önbellekten geri açılan eski sayfa kendi sürümünü bilir ve beklemeden yenilenir', async () => {
  const s = sekme({ sayfa: 'A', sunucu: 'B' }); await s.basla(); await s.gec(1000);
  assert.equal(s.yenileme, 1);
  const d = sekme({ sayfa: 'A', sunucu: 'B' }); d.cevrimdisi = true; await d.basla(); d.dokun(true); d.cevrimdisi = false;
  await d.gec(20 * DK); assert.equal(d.yenileme, 0, 'kullanıcı çalışmaya başladıysa beklenir'); assert.ok(d.serit());
});

test('sayfa ile /surum hiç uyuşmazsa ve oturum deposu her seferinde boşsa bile döngüye girmez', async () => {
  const s = sekme({ sayfa: 'B', sunucu: 'A', adres: '?yenileme' }); await s.basla(); await s.gec(3 * 60 * DK);
  assert.equal(s.yenileme, 0); assert.ok(s.serit());
  s.sunucu = 'C'; await s.gec(8 * DK); assert.equal(s.yenileme, 1, 'sonraki gerçek yayında yine yenilenir');
});

test('"Sonra" diyen kullanıcının sayfası bir dakika sonra yenilenmez', async () => {
  const s = sekme(); await s.basla(); s.sunucu = 'B';
  for (let i = 0; i < 14; i++) { s.dokun(false); await s.gec(30e3); }
  assert.ok(s.serit()); s.tikla('sonra');
  await s.gec(25 * DK); assert.equal(s.yenileme, 0);
  await s.gec(8 * DK); assert.equal(s.yenileme, 1);
});

test('"Yenile": şeritte yazandan başka bir kayıp doğduysa önce söyler, ikinci tıklamada yeniler', async () => {
  const s = sekme(); await s.basla(); s.dokun(true); s.sunucu = 'B'; await s.gec(7 * DK);
  assert.match(s.serit().querySelector('[data-surum="neden"]').textContent, /kaldığınız yerden/);
  s.engel = 'Rapor metni silinir'; s.tikla('yenile');
  assert.equal(s.yenileme, 0); assert.equal(s.serit().querySelector('[data-surum="neden"]').textContent, 'Rapor metni silinir');
  s.tikla('yenile'); assert.equal(s.yenileme, 1);
});

test('yenilemeden hemen önce sunucu yanıt vermiyorsa ya da eski sürüme dönülmüşse yenilenmez', async () => {
  const s = sekme(); await s.basla(); s.dokun(true); s.sunucu = 'B'; await s.gec(29 * DK);
  s.cevrimdisi = true; await s.gec(3 * DK); assert.equal(s.yenileme, 0);
  s.cevrimdisi = false; s.sunucu = 'A'; await s.gec(3 * DK); assert.equal(s.yenileme, 0);
  s.sunucu = 'B'; await s.gec(8 * DK); assert.equal(s.yenileme, 1);
});

test('depolama uyarısı görünürken şerit onun üstüne açılmaz', async () => {
  const s = sekme(); await s.basla(); s.dokun(true); s.engel = 'x'; s.depoUyarisi = true; s.sunucu = 'B';
  await s.gec(10 * DK); assert.equal(s.serit(), null);
  s.depoUyarisi = false; await s.gec(2 * DK); assert.ok(s.serit());
});

test('uzun süre arka planda kalan sekme, dönülünce hemen yenilenir', async () => {
  const s = sekme(); await s.basla(); await s.gorun(false);
  s.sunucu = 'B'; s.cevrimdisi = true; await s.gec(3 * 60 * DK); assert.equal(s.yenileme, 0, 'ağ yokken yenilenmez');
  s.cevrimdisi = false; await s.gorun(true); await s.gec(50e3);
  assert.equal(s.yenileme, 1);
});

test('oturum deposu kapalıysa kendiliğinden yenilenmez, şerit yine çalışır', async () => {
  const s = sekme({ depoKapali: true }); await s.basla(); s.sunucu = 'B'; await s.gec(60 * DK);
  assert.equal(s.yenileme, 0); assert.ok(s.serit());
  s.tikla('yenile'); assert.equal(s.yenileme, 1);
});

test('sürüm kimliği yalnız arayüz dosyalarıyla değişir', () => {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'surum-'));
  try {
    for (const d of ['js', 'css', 'admin']) fs.mkdirSync(path.join(k, d));
    const yaz = (ad, ic) => fs.writeFileSync(path.join(k, ad), ic);
    yaz('index.html', 'a'); yaz('js/x.js', '1'); yaz('css/x.css', '1'); yaz('admin/index.html', '1');
    const ilk = surumHesapla(k);
    assert.match(ilk, /^[0-9a-f]{12}$/);
    yaz('admin/index.html', '2'); yaz('robots.txt', 'x'); assert.equal(surumHesapla(k), ilk);
    yaz('js/x.js', '2'); assert.notEqual(surumHesapla(k), ilk);
  } finally { fs.rmSync(k, { recursive: true, force: true }); }
});

test('sayfa bağlantısı: yenilemeden önce yalnız BEKLEYEN düzenleme yazılır (başka sekmenin yeni notu ezilmez)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const kur = html.slice(html.indexOf('TakbisSurum.kur({'), html.indexOf('TakbisSurum.donus()'));
  assert.match(kur, /editorleriHemenYaz\(\)/); assert.doesNotMatch(kur, /flushEditors|saveEditors/);
});

test('robotlarda yenileme çalışmaz; süren işler belge değişse de bildirilir', async () => {
  const r = sekme({ sunucu: 'B', ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }); await r.basla(); await r.gec(60 * DK);
  assert.deepEqual([r.sorgu, r.yenileme], [0, 0]);
  const oku = (y) => fs.readFileSync(new URL(`../public/${y}`, import.meta.url), 'utf8');
  assert.match(oku('robots.txt'), /^Disallow: \/surum$/m);
  for (const y of ['js/kolaj.js', 'js/emsal.js']) assert.match(oku(y), /TakbisEngel = window\.TakbisEngel \|\| \[\]\)\.push/);
});
