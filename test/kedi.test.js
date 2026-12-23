// Karşılama kedisi: ızgara verisi tutarlı mı, sayfadaki kapı siteyi hiçbir koşulda kapalı bırakmıyor mu?
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const oku = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const html = oku('index.html');
const kapiKodu = html.match(/<script>\s*(\/\/ Karşılama kedisi kapısı[\s\S]*?)<\/script>/)[1];

/** Kapıyı sahte bir tarayıcıda çalıştırır. */
function kapiAc({ kayit = {}, arama = '', webdriver = false, ua = 'Mozilla/5.0 Chrome/140', depoKapali = false, stilGelsin = true, tarih = [2027, 4, 10] } = {}) {
  const sinif = new Set(), olay = [], zaman = [], eklenen = [], hazir = [];
  const depo = {
    getItem: (k) => { if (depoKapali) throw new Error('kapalı'); return kayit[k] ?? null; },
    setItem: (k, v) => { if (depoKapali) throw new Error('kapalı'); kayit[k] = String(v); },
    removeItem: (k) => { delete kayit[k]; },
  };
  const ek = { appendChild: (e) => { if (e.rel !== 'preload') eklenen.push(e); } };
  const w = {
    document: { readyState: 'loading', documentElement: { classList: { add: (s) => sinif.add(s), remove: (s) => sinif.delete(s) } }, head: ek, body: ek, createElement: (ad) => ({ ad }), getElementById: () => null, dispatchEvent: (e) => olay.push(e.type) },
    location: { search: arama }, localStorage: depo, navigator: { webdriver, userAgent: ua },
    Event: class { constructor(t) { this.type = t; } }, addEventListener: (_, f) => hazir.push(f),
    Date: class extends Date { constructor() { super(...tarih); } },
    setTimeout: (f) => { zaman.push(f); return zaman.length; }, clearTimeout: (n) => { if (n) zaman[n - 1] = null; },
  };
  w.window = w;
  vm.runInNewContext(kapiKodu, w);
  if (stilGelsin && eklenen[0]) eklenen[0].onload();
  hazir.forEach((f) => f());
  return { kapi: w.TakbisKedi, gizli: () => sinif.has('kedi-acik'), olay, zaman, eklenen, kayit };
}

for (const dosya of ['js/kedi-veri.js', 'js/kedi-yilbasi-veri.js']) test(`${dosya}: boyutlar, palet, göz ve kalp yerleri tutarlı`, () => {
  const w = {}; vm.runInNewContext(oku(dosya), { window: w });
  const v = w.TAKBIS_KEDI;
  assert.equal(v.izgara.length, v.sutun * v.satir);
  assert.match(v.izgara, /^[A-Za-z0-9+/.]+$/);
  assert.match(v.palet, /^[0-9a-f]{384}$/);
  assert.equal(v.gozler.length, 2);
  assert.ok(v.kalp.length > 25, 'kalp bulunamadı');
  for (const [r, a, b] of v.kalp) assert.ok(r >= 0 && r < v.satir && a >= 0 && a < b && b < v.sutun);
  assert.ok(Buffer.byteLength(oku(dosya)) < 40_000);
});

test('ilk gelişte açılır; girişten sonra bir daha açılmaz', () => {
  const ilk = kapiAc();
  assert.ok(ilk.kapi.acik && ilk.gizli());
  assert.deepEqual(ilk.eklenen.map((e) => e.src || e.href), ['/css/kedi.css', '/js/kedi-veri.js', '/js/kedi.js']);
  ilk.kapi.gorundu(); ilk.kapi.bitir(); ilk.kapi.bitir();
  assert.equal(ilk.gizli(), false);
  assert.deepEqual(ilk.olay, ['takbis-kedi-bitti'], 'bitti olayı bir kez');
  const ikinci = kapiAc({ kayit: ilk.kayit });
  assert.equal(ikinci.kapi.acik, false);
  assert.equal(ikinci.eklenen.length, 0, 'dönen ziyaretçi dosya indirmez');
  assert.ok(kapiAc({ kayit: ilk.kayit, arama: '?kedi' }).kapi.acik, '?kedi yeniden gösterir');
});

test('yılbaşı görünümü yalnız aralıkta ve ocağın ilk yarısında; yıl doğru', () => {
  const bak = (tarih, arama) => { const k = kapiAc({ tarih, arama }); return [k.kapi.yilbasi, k.kapi.yil, k.eklenen[1].src]; };
  assert.deepEqual(bak([2026, 10, 30]).slice(0, 1), [false]);
  assert.deepEqual(bak([2026, 11, 1]), [true, 2027, '/js/kedi-yilbasi-veri.js']);
  assert.deepEqual(bak([2026, 11, 31, 23, 59]), [true, 2027, '/js/kedi-yilbasi-veri.js']);
  assert.deepEqual(bak([2027, 0, 1]), [true, 2027, '/js/kedi-yilbasi-veri.js']);
  assert.deepEqual(bak([2027, 0, 15]), [true, 2027, '/js/kedi-yilbasi-veri.js']);
  assert.deepEqual(bak([2027, 0, 16])[0], false);
  assert.deepEqual(bak([2027, 6, 1], '?kedi=yilbasi').slice(0, 2), [true, 2028]);
  assert.equal(bak([2026, 11, 25], '?kedi=normal')[2], '/js/kedi-veri.js');
});

test('bot, otomasyon ve kapalı depolamada site doğrudan açılır', () => {
  for (const o of [{ webdriver: true }, { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }, { ua: 'Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)' }, { depoKapali: true }]) {
    const k = kapiAc(o);
    assert.ok(!k.kapi.acik && !k.gizli() && !k.eklenen.length, JSON.stringify(o));
  }
});

test('dosya yüklenemez ya da betik başlamazsa site yine açılır', () => {
  const a = kapiAc(); a.eklenen[2].onerror(); assert.equal(a.gizli(), false);
  const s = kapiAc({ stilGelsin: false });
  assert.equal(s.eklenen.length, 1, 'stil gelmeden betik başlamaz'); s.zaman[0](); assert.equal(s.gizli(), false);
  s.eklenen[0].onload(); assert.equal(s.eklenen.length, 1, 'site açıldıktan sonra gelen stil kediyi başlatmaz');
  const b = kapiAc(); b.zaman[0](); assert.equal(b.gizli(), false);
  const c = kapiAc(); c.kapi.basladi(); assert.equal(c.zaman[0], null, 'başlayınca bekçi durur');
});

test('Güncelleme Notları kediden sonra açılır', () => {
  assert.match(html, /TakbisKedi\.acik\) document\.addEventListener\('takbis-kedi-bitti'/);
});
