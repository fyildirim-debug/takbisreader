// Otomatik hazırlık (public/js/otomatik.js): belge açılınca imar, konum, adres ve çevre düğmesiz gelir.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const duz = (x) => JSON.parse(JSON.stringify(x));
function yukle({ kayit = {}, imar = {}, cevre } = {}) {
  const depo = { ...kayit }, dinle = {}, ekler = [], cagri = [];
  const ctx = {
    console, setTimeout, clearTimeout, Promise,
    localStorage: { getItem: (k) => (k in depo ? depo[k] : null), setItem: (k, v) => { depo[k] = String(v); } },
    TakbisEk: { kaydet: (e) => ekler.push(e), dinle: (o, f) => { dinle[o] = f; }, veriYaz: (item, ad, v) => { item.ekler = item.ekler || {}; if (v === undefined) delete item.ekler[ad]; else item.ekler[ad] = v; }, aktif: () => ctx.__aktif },
    TakbisImar: { otomatikDurumu: () => 'servis', doluMu: (i) => !!(i.ekler && i.ekler.imar), ozet: () => ({ alan: 8, kaynak: 'Örnek Belediyesi e-İmar' }), doldur: async (i) => { cagri.push('imar'); i.ekler = i.ekler || {}; i.ekler.imar = {}; i.konum = { merkez: { lat: 40, lon: 29 }, kaynak: 'belediye' }; return { durum: 'tamam' }; }, ...imar },
    cevreOtomatik: cevre || (async (i) => { cagri.push('cevre'); i.cevre = [{ tur: 'Okul', ad: 'A', mesafe: 120 }]; }),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(KOK, 'public', 'js', 'otomatik.js'), 'utf8'), ctx, { filename: 'otomatik.js' });
  return { O: ctx.TakbisOtomatik, ctx, dinle, ek: ekler[0], cagri, depo };
}
const yeni = (o) => ({ id: 'b' + Math.random(), veri: { tapuKayit: { ilIlce: 'BURSA/İNEGÖL', mahalleKoy: 'X', adaParsel: '1/2' } }, ...o });

describe('akış', () => {
  test('yeni belgede imar, ardından çevre hiçbir düğmeye basılmadan çalışır; ikinci açılışta tekrarlanmaz', async () => {
    const { O, dinle, ctx, cagri } = yukle(), item = yeni();
    ctx.__aktif = item;
    dinle.belgeEklendi({ item });
    await O.yurut(item);
    assert.deepEqual(cagri, ['imar', 'cevre']);
    await O.yurut(item);
    assert.deepEqual(cagri, ['imar', 'cevre']);
  });
  test('eski belgeye kendiliğinden dokunulmaz; kapatılınca yeni belgede de çalışmaz', async () => {
    const { O, cagri, dinle } = yukle();
    await O.yurut(yeni());
    assert.deepEqual(cagri, []);
    const kapali = yukle({ kayit: { takbis_otomatik: '0' } }), item = yeni();
    kapali.dinle.belgeEklendi({ item });
    await kapali.O.yurut(item);
    assert.deepEqual(kapali.cagri, []);
    assert.ok(dinle.gorunum);
  });
  test('servisi olmayan ilçede yalnız konumdan sonrası çalışır; imar hatası çevreyi durdurmaz', async () => {
    const a = yukle({ imar: { otomatikDurumu: () => 'elle' } }), item = yeni();
    a.dinle.belgeEklendi({ item });
    await a.O.yurut(item);
    assert.deepEqual(a.cagri, [], 'konum yokken çevre sorulmaz');
    item.konum = { merkez: { lat: 40, lon: 29 } };
    await a.O.yurut(item);
    assert.deepEqual(a.cagri, ['cevre']);
    const h = yukle({ imar: { doldur: async () => ({ durum: 'hata', ileti: 'belediye yanıt vermedi' }) } }), i2 = yeni({ konum: { merkez: { lat: 40, lon: 29 } } });
    h.dinle.belgeEklendi({ item: i2 });
    await h.O.yurut(i2);
    assert.deepEqual(h.cagri, ['cevre']);
    assert.match(h.ek.html(i2), /belediye yanıt vermedi/);
  });
  test('uzman imar formuna elle yazdıysa üstüne sorgu gönderilmez', async () => {
    const { O, dinle, cagri } = yukle(), item = yeni({ ekler: { imar: { taks: '0,30' } }, konum: { merkez: { lat: 40, lon: 29 } } });
    dinle.belgeEklendi({ item });
    await O.yurut(item);
    assert.deepEqual(cagri, ['cevre']);
  });
  test('konum değişince çevre yeniden sorulur', async () => {
    const { O, dinle, cagri } = yukle(), item = yeni();
    dinle.belgeEklendi({ item });
    await O.yurut(item);
    item.konum = { merkez: { lat: 40.1, lon: 29.1 } }; delete item.cevre;
    await O.yurut(item);
    assert.deepEqual(cagri, ['imar', 'cevre', 'cevre']);
  });
});

describe('yarıda kesilen adım (ikinci denetim)', () => {
  test('sorgu sürerken konum değişirse iptal edilen dolum "yapıldı" sayılmaz; akış bitince bir kez daha döner', async () => {
    let birak, n = 0;
    const bekle = new Promise((t) => { birak = t; });
    const { O, dinle, cagri } = yukle({ imar: { doldur: async (i) => { n++; if (n === 1) { await bekle; return { durum: '' }; } i.ekler.imar = { taks: '0,40' }; return { durum: 'tamam' }; } } });
    const item = yeni({ konum: { merkez: { lat: 40, lon: 29 } } });
    dinle.belgeEklendi({ item });
    const ilk = O.yurut(item);
    item.konum = { merkez: { lat: 40.1, lon: 29.1 } };
    O.yurut(item);                      // 'takbis:konum' olayı akış sürerken geldi
    birak(); await ilk;
    assert.equal(n, 2); assert.equal(item.ekler.otomatik.imar, 'tamam');
    assert.deepEqual(cagri, ['cevre']);
    await O.yurut(item); assert.equal(n, 2);
  });
  test('kendi başına sonuçsuz dönen dolum sonsuz döngü yapmaz', async () => {
    let n = 0;
    const { O, dinle } = yukle({ imar: { doldur: async () => { n++; return { durum: '' }; } } }), item = yeni({ konum: { merkez: { lat: 40, lon: 29 } } });
    dinle.belgeEklendi({ item }); await O.yurut(item);
    assert.equal(n, 1);
  });
});

describe('liste', () => {
  const metin = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  test('biten belge: her adım ne geldiğini söyler', async () => {
    const { O, dinle, ek } = yukle(), item = yeni();
    dinle.belgeEklendi({ item });
    await O.yurut(item);
    const m = metin(ek.html(item));
    assert.match(m, /8 alan Örnek Belediyesi e-İmar/);
    assert.match(m, /Konum/);
    assert.match(m, /1 nokta/);
  });
  test('izin vermeyen belediyede kalan tek adım açıkça yazar, düğmesi vardır', () => {
    const { dinle, ek } = yukle({ imar: { otomatikDurumu: () => 'elle', belediyeBaglantisi: () => ({ ad: 'Örnek Belediyesi', url: 'https://www.ornek.bel.tr/' }) } }), item = yeni();
    dinle.belgeEklendi({ item });
    const h = ek.html(item);
    assert.match(metin(h), /kopyalayıp bu sekmeye dönün/);
    assert.match(h, /href="https:\/\/www\.ornek\.bel\.tr\/"[^>]*data-oto-belediye/);
    assert.match(h, /data-oto="harita"/);
  });
  test('Ankara’da imarın konumu beklediği söylenir', () => {
    const { dinle, ek } = yukle({ imar: { otomatikDurumu: () => 'konum-bekler' } }), item = yeni();
    dinle.belgeEklendi({ item });
    assert.match(metin(ek.html(item)), /konum eklenince kendiliğinden/i);
  });
  test('eski belgede yalnız başlatma düğmesi görünür; belgedeki yazı HTML olarak çalışmaz', () => {
    const { ek, dinle } = yukle({ imar: { otomatikDurumu: () => 'elle', belediyeBaglantisi: () => ({ ad: '<img src=x onerror=1>', url: 'https://a.bel.tr/' }) } });
    assert.match(ek.html(yeni()), /data-oto="baslat"/);
    const item = yeni(); dinle.belgeEklendi({ item });
    assert.doesNotMatch(ek.html(item), /<img src=x/);
  });
});

describe('bölge metni', () => {
  const { O } = yukle();
  test('uzaklıkların kuş uçuşu olduğu ve kaynağı yazar; toplu taşıma yalnız durak varsa söylenir', () => {
    const a = O.cevreMetni([{ tur: 'Okul', ad: 'Örnek İlkokulu', mesafe: 240 }, { tur: 'Otobüs Durağı', ad: '', mesafe: 90 }]);
    assert.match(a, /okul \(Örnek İlkokulu\) yaklaşık 240 m/);
    assert.match(a, /kuş uçuşu/);
    assert.match(a, /OpenStreetMap/);
    assert.match(a, /toplu taşıma/);
    assert.doesNotMatch(O.cevreMetni([{ tur: 'Okul', ad: '', mesafe: 240 }]), /toplu taşıma/);
    assert.equal(O.cevreMetni([]), '');
  });
  test('konum değişince eski yerin cümlesi ayıklanır; uzmanın yazısı ve düzelttiği cümle kalır', () => {
    const m = O.cevreMetni([{ tur: 'Market', ad: "A'la & \"B\"", mesafe: 38 }]), kacis = m.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'), dom = m.replace(/&/g, '&amp;');
    assert.equal(O.cevreAyikla(`<div>${kacis}</div>`, m), '');
    assert.equal(O.cevreAyikla(`Uzman notu<div>${dom}</div><p>Son</p>`, m), 'Uzman notu<p>Son</p>');
    const duzeltilmis = `<div>${dom.replace('38 m', '40 m')}</div>`;
    assert.equal(O.cevreAyikla(duzeltilmis, m), duzeltilmis);
    assert.equal(O.cevreAyikla('<div>Başka yazı</div>', ''), '<div>Başka yazı</div>');
    // Tarayıcı kayıtta kesme işaretini açık yazar: metin yine bizimdir
    assert.equal(O.bolgeBosMu({ bolumler: { bolge: `<div>${dom}</div>` }, ekler: { otomatik: { bolge: `<div>${kacis}</div>` } } }), true);
  });
  test('yalnız boş bölüme yazılır, uzmanın yazısına dokunulmaz', () => {
    assert.equal(O.bolgeBosMu({}), true);
    assert.equal(O.bolgeBosMu({ bolumler: { bolge: '<div><br></div>&nbsp;' } }), true);
    assert.equal(O.bolgeBosMu({ bolumler: { bolge: '<p>Uzman notu</p>' } }), false);
    // Konum değişirse bizim eski metnimiz yenilenir; uzman düzenlediyse kalır
    assert.equal(O.bolgeBosMu({ bolumler: { bolge: '<div>Okul 100 m</div>' }, ekler: { otomatik: { bolge: '<div>Okul 100 m</div>' } } }), true);
    assert.equal(O.bolgeBosMu({ bolumler: { bolge: '<div>Okul 100 m, uzman eki</div>' }, ekler: { otomatik: { bolge: '<div>Okul 100 m</div>' } } }), false);
  });
});
