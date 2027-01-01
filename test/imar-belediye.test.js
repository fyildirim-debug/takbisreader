// Belediye e-İmar istemcisi (src/imar-belediye.js) ve ucu (src/uclar/imar-belediye.js) testleri.
// Örnek sayfalar sentetiktir: yapı gerçek sayfadan, mahalle/ada/parsel/plan adları uydurma.
// Ağ testi yok; istekler sahte "fetch" ile karşılanır ve giden veri tek tek denetlenir.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  BELEDIYELER, belediyeBul, mahalleListesiCoz, mahalleSec, belgeCoz, imarSorgula,
} from '../src/imar-belediye.js';
import ucKur from '../src/uclar/imar-belediye.js';

const FIKSTUR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'imar');
const sayfa = (ad) => fs.readFileSync(path.join(FIKSTUR, ad), 'utf8');
const ANA = sayfa('mosk-ana.html'), BELGE = sayfa('mosk-belge.html');
const KOK = 'https://eimar.inegol.bel.tr';
const GUID = '00000000-0000-4000-8000-000000000001';
const SORGU = { il: 'BURSA', ilce: 'İNEGÖL', mahalle: 'CUMHURİYET', ada: '101', parsel: '7' };

// Sahte ağ: [yöntem + yol] → yanıt; gelen istekleri kaydeder
function ag(yanitlar) {
  const istekler = [];
  const getir = async (url, secenek = {}) => {
    const u = new URL(url);
    istekler.push({ yontem: secenek.method || 'GET', url: String(url), govde: secenek.body == null ? '' : String(secenek.body), secenek });
    const y = yanitlar[`${secenek.method || 'GET'} ${u.pathname}`];
    if (y instanceof Error) throw y;
    const v = typeof y === 'function' ? y(u, secenek) : y;
    if (!v) return new Response('yok', { status: 404 });
    return v instanceof Response ? v.clone() : new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200, headers: { 'content-type': typeof v === 'string' ? 'text/html; charset=utf-8' : 'application/json' } });
  };
  return { getir, istekler };
}
const TAM = { 'GET /': ANA, 'POST /Home/ParselleriGetir': { tekSonuc: true, guid: GUID }, 'GET /ImarBelgesi': BELGE };

describe('belediye seçimi', () => {
  test('İnegöl il/ilçe yazımından bağımsız bulunur', () => {
    for (const [il, ilce] of [['BURSA', 'İNEGÖL'], ['Bursa', 'İnegöl'], ['bursa', 'Inegol']]) {
      assert.equal(belediyeBul(il, ilce)?.ad, 'İnegöl Belediyesi', `${il}/${ilce}`);
    }
  });
  test('desteklenmeyen ilçe ve aynı adlı başka il için sonuç yok', () => {
    assert.equal(belediyeBul('BURSA', 'OSMANGAZİ'), null);
    assert.equal(belediyeBul('ANKARA', 'İNEGÖL'), null);
    assert.equal(belediyeBul('', ''), null);
    assert.equal(belediyeBul('__proto__', 'constructor'), null);
  });
  test('adreslerin hepsi sabit ve https', () => {
    for (const b of Object.values(BELEDIYELER)) assert.match(b.kok, /^https:\/\/[a-z0-9.-]+\.bel\.tr(:\d+)?$/);
  });
});

describe('mahalle listesi', () => {
  test('yalnız tapu mahallesi listesi okunur, HTML kodları çözülür', () => {
    const l = mahalleListesiCoz(ANA);
    assert.equal(l.length, 6);
    assert.deepEqual(l[0], { id: '900001', ad: 'AKBAŞLAR' });
    assert.deepEqual(l[5], { id: '900006', ad: 'KUŞLU & YAYLA' });
  });
  test('TAKBİS yazımı ("Mah.", "Köyü", büyük/küçük harf) listeyle eşleşir', () => {
    const l = mahalleListesiCoz(ANA);
    assert.deepEqual(mahalleSec(l, 'Cumhuriyet Mah.'), ['900003']);
    assert.deepEqual(mahalleSec(l, 'AŞAĞIBALLIK KÖYÜ'), ['900002']);
    assert.deepEqual(mahalleSec(l, 'akbaşlar mahallesi'), ['900001']);
    assert.deepEqual(mahalleSec(l, 'OLMAYAN'), []);
    assert.deepEqual(mahalleSec(l, ''), []);
  });
  test('aynı adlı iki mahalle varsa ikisi de aday olur', () => {
    assert.deepEqual(mahalleSec(mahalleListesiCoz(ANA), 'HAMİDİYE'), ['900004', '900005']);
  });
});

describe('imar belgesi', () => {
  const b = belgeCoz(BELGE, KOK);
  test('plan künyesi: ad, ölçek, tarih ve karar numarası ayrılır', () => {
    assert.deepEqual(b.plan, { ad: 'ÖRNEK "MERKEZ" REVİZYON UYGULAMA İMAR PLANI [2024]', olcek: '1/1000', onayTarihi: '15-08-2024', karar: '404' });
  });
  test('fonksiyonlar paylarıyla gelir; "0", "-", "***" ve boş değer yazılmaz', () => {
    assert.equal(b.parcalar.length, 2);
    assert.deepEqual(b.parcalar[0], { ad: 'TİCARET ALANI', oran: 0.6005, alan: 600.5, taks: '', kaks: '', katAdedi: '4', hmax: '', yapiNizami: 'Bitişik', onBahce: '', yanBahce: '', arkaBahce: '' });
    assert.deepEqual(b.parcalar[1], { ad: 'YERLEŞİK KONUT ALANI', oran: 0.38, alan: 380, taks: '0,40', kaks: '0,80', katAdedi: '2', hmax: '6,50', yapiNizami: 'Ayrık', onBahce: '5', yanBahce: '3', arkaBahce: '' });
  });
  test('terk uyarısı, bahçe notu ve afet durumu alınır; "bilgi amaçlıdır" uyarı sayılmaz', () => {
    assert.deepEqual(b.uyarilar, [
      '1,95 m² kadar kamuya terki bulunmakta olup, detay için Harita Birimi ile iletişime geçiniz.',
      'Ön bahçe ve yan bahçe mesafeleri resmi imar durumunda belirlenecektir.',
    ]);
    assert.equal(b.afetDurumu, 'Önlemli Alan');
  });
  test('parsel bilgisi, sınırı ve plan notu adresi gelir', () => {
    assert.equal(b.parsel.adaParsel, '101/7');
    assert.equal(b.parsel.mahalle, 'CUMHURİYET');
    assert.equal(b.parsel.alan, '1000,00');
    assert.equal(b.parsel.pafta, 'H00A00A0A');
    assert.equal(b.geometri.type, 'Polygon');
    assert.equal(b.planNotuUrl, `${KOK}/Uploads/PlanNotlar/${encodeURIComponent('ÖRNEK_PLAN_NOTLARI_1.pdf')}`);
  });
  test('"07/07/2005" biçimli tarih de okunur', () => {
    const x = belgeCoz(BELGE.replaceAll('2024-08-15 | 404', '07/07/2005'), KOK);
    assert.equal(x.plan.onayTarihi, '07-07-2005');
    assert.equal(x.plan.karar, '');
  });
  test('plan notu: bazı belediyeler tam yol verir; klasör dışına çıkan ya da PDF olmayan yol kabul edilmez', () => {
    const url = (x) => belgeCoz(BELGE.replaceAll('ÖRNEK_PLAN_NOTLARI_1.pdf', x), KOK).planNotuUrl;
    assert.equal(url('/Uploads/Planlar/örnek plan.pdf'), `${KOK}/Uploads/Planlar/${encodeURIComponent('örnek plan.pdf')}`);
    for (const kotu of ['../../gizli.pdf', '/Uploads/../gizli.pdf', '//ornek.com/a.pdf', 'https://ornek.com/a.pdf', '/Uploads/a.exe', '/etc/a.pdf']) assert.equal(url(kotu), '', kotu);
  });
  test('veri bloğu yoksa ya da bozuksa anlaşılır hata verir', () => {
    assert.throws(() => belgeCoz('<html><body>Bakım</body></html>', KOK), /İmar belgesi okunamadı/);
    assert.throws(() => belgeCoz(BELGE.replace('}];', '}'), KOK), /İmar belgesi okunamadı/);
  });
  test('hiç fonksiyon yoksa boş liste döner (plan dışı parsel)', () => {
    assert.deepEqual(belgeCoz(BELGE.replace(/var details = \[.*?\}\];/s, 'var details = [];'), KOK).parcalar, []);
  });
});

describe('sorgu akışı', () => {
  test('üç istekle sonuca varır; giden veri yalnız mahalle, ada ve parseldir', async () => {
    const { getir, istekler } = ag(TAM);
    const s = await imarSorgula(SORGU, { getir, onbellek: new Map() });
    assert.equal(s.belediye, 'İnegöl Belediyesi');
    assert.equal(s.belgeUrl, `${KOK}/ImarBelgesi?id=${GUID}`);
    assert.equal(s.parcalar.length, 2);
    assert.deepEqual(istekler.map((i) => `${i.yontem} ${i.url}`), [`GET ${KOK}/`, `POST ${KOK}/Home/ParselleriGetir`, `GET ${KOK}/ImarBelgesi?id=${GUID}`]);
    assert.equal(istekler[1].govde, 'mahalleid=900003&ada=101&parsel=7');
    for (const i of istekler) { assert.equal(i.secenek.redirect, 'manual', 'yönlendirme izlenmemeli'); assert.ok(i.secenek.signal, 'süre sınırı olmalı'); }
  });
  test('aynı parsel yeniden sorulunca belediyeye istek gitmez', async () => {
    const { getir, istekler } = ag(TAM);
    const onbellek = new Map();
    await imarSorgula(SORGU, { getir, onbellek });
    await imarSorgula({ ...SORGU, mahalle: 'Cumhuriyet Mahallesi' }, { getir, onbellek });
    assert.equal(istekler.length, 3);
  });
  test('aynı adlı iki mahallede parsel hangisindeyse o bulunur', async () => {
    const { getir, istekler } = ag({ ...TAM, 'POST /Home/ParselleriGetir': (u, s) => (String(s.body).includes('900005') ? { tekSonuc: true, guid: GUID } : '<div>Kayıt bulunamadı</div>') });
    const s = await imarSorgula({ ...SORGU, mahalle: 'HAMİDİYE' }, { getir, onbellek: new Map() });
    assert.equal(s.parcalar.length, 2);
    assert.equal(istekler.filter((i) => i.yontem === 'POST').length, 2);
  });
  test('parsel iki aynı adlı mahallede de varsa seçim yapılmaz', async () => {
    const { getir } = ag({ ...TAM, 'POST /Home/ParselleriGetir': (u, s) => ({ tekSonuc: true, guid: String(s.body).includes('900005') ? GUID : GUID.replace(/1$/, '2') }) });
    await assert.rejects(imarSorgula({ ...SORGU, mahalle: 'HAMİDİYE' }, { getir, onbellek: new Map() }), (e) => e.durum === 409 && /birden çok/i.test(e.message));
  });
  test('parsel yoksa 404, mahalle yoksa 404 ve nedeni söylenir', async () => {
    const yok = ag({ ...TAM, 'POST /Home/ParselleriGetir': '<div>Kayıt bulunamadı</div>' });
    await assert.rejects(imarSorgula(SORGU, { getir: yok.getir, onbellek: new Map() }), (e) => e.durum === 404 && /101\/7/.test(e.message));
    const { getir, istekler } = ag(TAM);
    await assert.rejects(imarSorgula({ ...SORGU, mahalle: 'OLMAYAN' }, { getir, onbellek: new Map() }), (e) => e.durum === 404 && /mahalle/i.test(e.message));
    assert.equal(istekler.length, 1, 'mahalle bulunamadıysa parsel sorulmaz');
  });
  test('mahalle listesi okunamadıysa "mahalle yok" denmez, sayfa sorunu olduğu söylenir ve saklanmaz', async () => {
    const { getir, istekler } = ag({ ...TAM, 'GET /': '<html><body>Bakımdayız</body></html>' });
    const onbellek = new Map();
    for (let i = 0; i < 2; i++) await assert.rejects(imarSorgula(SORGU, { getir, onbellek }), (e) => e.durum === 503 && /mahalle listesi/i.test(e.message));
    assert.equal(istekler.length, 2, 'boş liste önbelleğe girmemeli');
  });
  test('geçersiz ada/parsel ve desteklenmeyen ilçe ağa çıkmadan reddedilir', async () => {
    const { getir, istekler } = ag(TAM);
    for (const k of [{ ada: '12a' }, { parsel: '../7' }, { ada: '' }, { parsel: '12345678901' }, { mahalle: 'x'.repeat(121) }]) {
      await assert.rejects(imarSorgula({ ...SORGU, ...k }, { getir, onbellek: new Map() }), (e) => e.durum === 400, JSON.stringify(k));
    }
    await assert.rejects(imarSorgula({ ...SORGU, ilce: 'NİLÜFER' }, { getir, onbellek: new Map() }), (e) => e.durum === 422);
    assert.equal(istekler.length, 0);
  });
  test('belediye başka parselin belgesini döndürürse veri kullanılmaz', async () => {
    const { getir } = ag(TAM);
    await assert.rejects(imarSorgula({ ...SORGU, parsel: '8' }, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /başka bir parsel/i.test(e.message));
  });
  test('giriş ya da güvenlik kodu isteyen sayfada durulur', async () => {
    for (const ek of ['<input type="password" name="p">', '<div class="g-recaptcha" data-sitekey="x"></div>', '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>']) {
      const { getir, istekler } = ag({ ...TAM, 'GET /': ANA.replace('</body>', ek + '</body>') });
      await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /giriş ya da güvenlik kodu/i.test(e.message), ek);
      assert.equal(istekler.length, 1);
    }
  });
  test('yönlendirme, sunucu hatası, kopma ve zaman aşımı 503 olur; iletide belediye adı geçer', async () => {
    const asim = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    for (const y of [new Response('', { status: 302, headers: { location: 'https://ornek.com/' } }), new Response('x', { status: 500 }), new TypeError('fetch failed'), asim]) {
      const { getir } = ag({ ...TAM, 'GET /': y });
      await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /İnegöl Belediyesi/.test(e.message));
    }
  });
  test('aşırı büyük yanıt okunmadan bırakılır', async () => {
    const { getir } = ag({ ...TAM, 'GET /ImarBelgesi': () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1 << 20)); } }), { status: 200, headers: { 'content-type': 'text/html' } }) });
    await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /büyük/i.test(e.message));
  });
});

describe('API ucu', () => {
  async function sunucu(sorgula, is) {
    const app = express();
    ucKur(app, { express, rateLimit: () => (req, res, next) => next(), imarSorgula: sorgula });
    const s = app.listen(0, '127.0.0.1');
    await new Promise((r) => s.once('listening', r));
    try {
      return await is((govde, tur = 'application/json') => fetch(`http://127.0.0.1:${s.address().port}/api/imar-belediye`, { method: 'POST', headers: { 'content-type': tur }, body: typeof govde === 'string' ? govde : JSON.stringify(govde) }));
    } finally { s.close(); }
  }
  test('sonuç JSON döner, önbelleğe girmez, yalnız beklenen alanlar iletilir', async () => {
    let gelen;
    await sunucu(async (g) => { gelen = g; return { belediye: 'X', parcalar: [] }; }, async (iste) => {
      const r = await iste({ ...SORGU, malik: 'AD SOYAD', kok: 'https://ornek.com' });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await r.json(), { belediye: 'X', parcalar: [] });
      assert.deepEqual(gelen, SORGU);
    });
  });
  test('sorgu hatasının durumu ve iletisi aynen gider', async () => {
    await sunucu(async () => { throw Object.assign(new Error('101/7 bulunamadı'), { durum: 404 }); }, async (iste) => {
      const r = await iste(SORGU);
      assert.equal(r.status, 404);
      assert.deepEqual(await r.json(), { error: '101/7 bulunamadı' });
    });
  });
  test('beklenmeyen hatada ayrıntı sızmaz', async () => {
    await sunucu(async () => { throw new Error('iç ayrıntı /root/x'); }, async (iste) => {
      const r = await iste(SORGU);
      assert.equal(r.status, 500);
      assert.doesNotMatch((await r.json()).error, /root/);
    });
  });
});
