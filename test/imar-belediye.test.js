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
  BELEDIYELER, belediyeBul, parselListesiCoz, mahalleAyni, belgeCoz, imarSorgula, adresCozucu,
} from '../src/imar-belediye.js';
import ucKur from '../src/uclar/imar-belediye.js';

const FIKSTUR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'imar');
const sayfa = (ad) => fs.readFileSync(path.join(FIKSTUR, ad), 'utf8');
const LISTE = sayfa('mosk-liste.html'), BELGE = sayfa('mosk-belge.html');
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
const TAM = { 'POST /Home/ParselleriGetir': LISTE, 'GET /ImarBelgesi': BELGE };
const BOS = '<script>$("#x").modal()</script><div>Kayıt bulunamadı</div>';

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

describe('parsel listesi', () => {
  test('tapu mahallesi, ada/parsel ve belge numarası birlikte okunur', () => {
    assert.deepEqual(parselListesiCoz(LISTE), [
      { mahalle: 'AŞAĞI BALLIK', adaParsel: '101/7', guid: '00000000-0000-4000-8000-000000000002' },
      { mahalle: 'CUMHURİYET', adaParsel: '101/7', guid: GUID },
    ]);
    assert.deepEqual(parselListesiCoz(BOS), []);
  });
  test('tapu mahallesi boşsa idari mahalle adı kullanılır (İznik)', () => {
    const l = parselListesiCoz(LISTE.replace('A&#x15E;A&#x11E;I BALLIK', ''));
    assert.deepEqual(l.map((x) => x.mahalle), ['YENİ', 'CUMHURİYET']);
  });
  test('TAKBİS yazımı ("Mah.", "Köyü", büyük/küçük harf, bitişik yazım) aynı mahalle sayılır', () => {
    for (const [a, b] of [['Cumhuriyet Mah.', 'CUMHURİYET'], ['AŞAĞIBALLIK KÖYÜ', 'AŞAĞI BALLIK'], ['akbaşlar mahallesi', 'AKBAŞLAR']]) assert.ok(mahalleAyni(a, b), `${a} ~ ${b}`);
    for (const [a, b] of [['YENİ', 'YENİCE'], ['', ''], ['CUMA', '']]) assert.ok(!mahalleAyni(a, b), `${a} ≠ ${b}`);
  });
});

describe('adres çözücü', () => {
  // Node'un "lookup" sözleşmesi: (ad, seçenek, geri çağrı)
  const coz = (c, secenek = {}) => new Promise((tamam, ret) => c('x.bel.tr', secenek, (e, adres, aile) => (e ? ret(e) : tamam([adres, aile]))));
  const sistemYok = () => { throw new Error('sistem çözücüye gidilmemeli'); };
  test('önce genel çözücü kullanılır; tek adres ve "all" biçimi desteklenir', async () => {
    const c = adresCozucu({ genel: async () => ['192.0.2.1', '192.0.2.2'], sistem: sistemYok });
    assert.deepEqual(await coz(c), ['192.0.2.1', 4]);
    assert.deepEqual(await coz(c, { all: true }), [[{ address: '192.0.2.1', family: 4 }, { address: '192.0.2.2', family: 4 }], undefined]);
  });
  test('genel çözücü yanıt vermezse sistemin çözücüsü denenir, o da olmazsa onun hatası döner', async () => {
    const duser = async () => { throw new Error('genel'); };
    assert.deepEqual(await coz(adresCozucu({ genel: duser, sistem: (ad, o, cb) => cb(null, '192.0.2.9', 4) })), ['192.0.2.9', 4]);
    await assert.rejects(coz(adresCozucu({ genel: duser, sistem: (ad, o, cb) => cb(new Error('EAI_AGAIN')) })), /EAI_AGAIN/);
  });
});

describe('imar belgesi', () => {
  const b = belgeCoz(BELGE, KOK);
  test('plan künyesi: ad, ölçek, tarih ve karar numarası ayrılır', () => {
    assert.deepEqual(b.plan, { ad: 'ÖRNEK "MERKEZ" REVİZYON UYGULAMA İMAR PLANI [2024]', olcek: '1/1000', onayTarihi: '15-08-2024', karar: '404', diger: [] });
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
    assert.equal(b.parsel.alan, 1000);
    assert.equal(b.parsel.pafta, 'H00A00A0A');
    assert.equal(b.geometri.type, 'Polygon');
    assert.equal(b.planNotuUrl, `${KOK}/Uploads/PlanNotlar/${encodeURIComponent('ÖRNEK_PLAN_NOTLARI_1.pdf')}`);
  });
  test('parsel alanı belediyenin yazımından bağımsız sayıya çevrilir', () => {
    const alan = (x) => belgeCoz(BELGE.replace(' 1000,00m² ', x), KOK).parsel.alan;
    for (const [yazi, sayi] of [['651,24m²', 651.24], ['4.181,00 m²', 4181], ['11,500.82m²', 11500.82], ['715,50', 715.5], ['12.500', 12500], ['900', 900], ['-', null], ['', null]]) assert.equal(alan(yazi), sayi, yazi);
  });
  test('ölçek "1000" da gelse 1/1000 olur; "Belirtilmemiş" nizam boş sayılır', () => {
    const x = belgeCoz(BELGE.replaceAll('"Olcek":"1/1000"', '"Olcek":"1000"').replaceAll('"Bitişik"', '"Belirtilmemiş"'), KOK);
    assert.equal(x.plan.olcek, '1/1000');
    assert.equal(x.parcalar[0].yapiNizami, '');
  });
  test('"07/07/2005" biçimli tarih de okunur', () => {
    const x = belgeCoz(BELGE.replaceAll('2024-08-15 | 404', '07/07/2005'), KOK);
    assert.equal(x.plan.onayTarihi, '07-07-2005');
    assert.equal(x.plan.karar, '');
  });
  test('plan notu: bazı belediyeler tam yol verir; klasör dışına çıkan ya da PDF olmayan yol kabul edilmez', () => {
    const url = (x) => belgeCoz(BELGE.replaceAll('ÖRNEK_PLAN_NOTLARI_1.pdf', x), KOK).planNotuUrl;
    assert.equal(url('ÖRNEK_PLAN_1000'), `${KOK}/Uploads/PlanNotlar/${encodeURIComponent('ÖRNEK_PLAN_1000')}.pdf`, 'uzantısız ad: sayfa da .pdf ekliyor');
    assert.equal(url('/Uploads/Planlar/örnek plan.pdf'), `${KOK}/Uploads/Planlar/${encodeURIComponent('örnek plan.pdf')}`);
    for (const kotu of ['../../gizli.pdf', '/Uploads/../gizli.pdf', '//ornek.com/a.pdf', 'https://ornek.com/a.pdf', '/Uploads/a.exe', '/etc/a.pdf']) assert.equal(url(kotu), '', kotu);
  });
  test('plan notu dosyası yazılmamışsa bağlantı üretilmez', () => {
    for (const x of ['null', '""', '"  "']) assert.equal(belgeCoz(BELGE.replaceAll('"ÖRNEK_PLAN_NOTLARI_1.pdf"', x), KOK).planNotuUrl, '', x);
  });
  // İznik: kullanım adı yerine e-Plan sınıf kodu, plan adı başka alanda, koşullar boş
  const kodlu = (kayitlar) => belgeCoz(`<script>var details = ${JSON.stringify(kayitlar.map((k) => ({ KesisimAlani: 100, KesisimOraniYuzde: 100, Olcek: null, TasdikTarihi: ' | ', FonksiyonAdi: 'Örnek Uygulama İmar Planı', Yukseklik: '0', KatAdedi: '0', InsaatNizam: 'Ayrik', OnBahce: null, YanBahce: null, ArkaBahce: null, Taks: '0', Kaks: '0', PlanSinirAd: null, PlanSinirDosyaYolu: null, ...k })))};</script>`, KOK);
  test('e-Plan sınıf kodları okunur ada çevrilir; plan adı FonksiyonAdi alanından alınır', () => {
    const b = kodlu([{ TamAd: 'AcikYesilAlan, FonksiyonluCalisma' }]);
    assert.equal(b.parcalar[0].ad, 'Açık ve Yeşil Alan / Fonksiyonlu Çalışma Alanı');
    assert.equal(b.plan.ad, 'Örnek Uygulama İmar Planı');
    assert.equal(kodlu([{ TamAd: 'Konut' }]).parcalar[0].ad, 'Konut Alanı');
    assert.equal(kodlu([{ TamAd: 'TİCARET ALANI', FonksiyonAdi: 'TİCARET' }]).parcalar[0].ad, 'TİCARET ALANI', 'belediyenin kendi adı değişmez');
  });
  test('başka hiçbir koşul yokken gelen "Ayrik" varsayılan değerdir, yazılmaz; koşul varsa kalır', () => {
    assert.equal(kodlu([{ TamAd: 'KentselCalisma' }]).parcalar[0].yapiNizami, '');
    assert.equal(kodlu([{ TamAd: 'Konut', KatAdedi: '3' }]).parcalar[0].yapiNizami, 'Ayrik');
    assert.equal(kodlu([{ TamAd: 'Konut', InsaatNizam: 'Bitişik' }]).parcalar[0].yapiNizami, 'Bitişik');
  });
  test('aynı koşullu kayıtlar birleşir: yan yana alanların payı toplanır, üst üste binenler bir kez sayılır', () => {
    assert.deepEqual(kodlu([{ TamAd: 'Konut', KatAdedi: '3', KesisimOraniYuzde: 40 }, { TamAd: 'Konut', KatAdedi: '3', KesisimOraniYuzde: 30 }]).parcalar.map((x) => x.oran), [0.7]);
    assert.deepEqual(kodlu([{ TamAd: 'Konut' }, { TamAd: 'Konut' }]).parcalar.map((x) => x.oran), [1]);
    assert.equal(kodlu([{ TamAd: 'Konut', KatAdedi: '3' }, { TamAd: 'Konut', KatAdedi: '4' }]).parcalar.length, 2);
  });
  test('plan künyesi ve plan notu en büyük paylı kayıttan gelir; diğer planlar ayrıca yazılır', () => {
    const k = (ek) => ({ TamAd: 'X', KesisimAlani: 10, KesisimOraniYuzde: 6, Olcek: '1000', TasdikTarihi: '01.02.1994 | 12', Yukseklik: '0', KatAdedi: '0', InsaatNizam: '', OnBahce: null, YanBahce: null, ArkaBahce: null, Taks: '0', Kaks: '0', PlanSinirAd: 'ESKİ MEVZİ PLAN', PlanSinirDosyaYolu: 'eski.pdf', ...ek });
    const b = belgeCoz(`<script>var details = ${JSON.stringify([k({ TamAd: 'PARK' }), k({ TamAd: 'KONUT', KesisimOraniYuzde: 94, KesisimAlani: 150, TasdikTarihi: '03.04.2021 | 55', Taks: '0.40', PlanSinirAd: 'YENİ REVİZYON PLANI', PlanSinirDosyaYolu: 'yeni.pdf' })])};</script>`, KOK);
    assert.equal(b.plan.ad, 'YENİ REVİZYON PLANI');
    assert.match(b.plan.onayTarihi, /2021/);
    assert.match(b.planNotuUrl, /yeni\.pdf$/);
    assert.deepEqual(b.plan.diger.map((p) => p.ad), ['ESKİ MEVZİ PLAN']);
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
  test('iki istekle sonuca varır; giden veri yalnız ada ve parseldir', async () => {
    const { getir, istekler } = ag(TAM);
    const s = await imarSorgula(SORGU, { getir, onbellek: new Map() });
    assert.equal(s.belediye, 'İnegöl Belediyesi');
    assert.equal(s.belgeUrl, `${KOK}/ImarBelgesi?id=${GUID}`);
    assert.equal(s.parcalar.length, 2);
    assert.deepEqual(istekler.map((i) => `${i.yontem} ${i.url}`), [`POST ${KOK}/Home/ParselleriGetir`, `GET ${KOK}/ImarBelgesi?id=${GUID}`]);
    assert.equal(istekler[0].govde, 'mahalleid=0&ada=101&parsel=7');
    for (const i of istekler) { assert.equal(i.secenek.redirect, 'manual', 'yönlendirme izlenmemeli'); assert.ok(i.secenek.signal, 'süre sınırı olmalı'); }
  });
  test('aynı parsel yeniden sorulunca belediyeye istek gitmez', async () => {
    const { getir, istekler } = ag(TAM);
    const onbellek = new Map();
    await imarSorgula(SORGU, { getir, onbellek });
    await imarSorgula({ ...SORGU, mahalle: 'Cumhuriyet Mahallesi' }, { getir, onbellek });
    assert.equal(istekler.length, 2);
  });
  test('parsel yoksa 404; başka mahalledeyse hangi mahallede olduğu söylenir, kendiliğinden seçilmez', async () => {
    const yok = ag({ ...TAM, 'POST /Home/ParselleriGetir': BOS });
    await assert.rejects(imarSorgula(SORGU, { getir: yok.getir, onbellek: new Map() }), (e) => e.durum === 404 && /101\/7/.test(e.message));
    const { getir, istekler } = ag(TAM);
    await assert.rejects(imarSorgula({ ...SORGU, mahalle: 'YENİCE' }, { getir, onbellek: new Map() }), (e) => e.durum === 404 && /YENİCE/.test(e.message) && /AŞAĞI BALLIK, CUMHURİYET/.test(e.message));
    assert.equal(istekler.length, 1, 'mahalle uyuşmuyorsa belge açılmaz');
  });
  test('aynı mahalle adında iki ayrı parsel varsa seçim yapılmaz', async () => {
    const { getir } = ag({ ...TAM, 'POST /Home/ParselleriGetir': LISTE.replace('A&#x15E;A&#x11E;I BALLIK', 'CUMHUR&#x130;YET') });
    await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 409 && /birden çok/i.test(e.message));
  });
  test('geçersiz ada/parsel ve desteklenmeyen ilçe ağa çıkmadan reddedilir', async () => {
    const { getir, istekler } = ag(TAM);
    for (const k of [{ ada: '12a' }, { parsel: '../7' }, { ada: '' }, { parsel: '12345678901' }, { mahalle: 'x'.repeat(121) }]) {
      await assert.rejects(imarSorgula({ ...SORGU, ...k }, { getir, onbellek: new Map() }), (e) => e.durum === 400, JSON.stringify(k));
    }
    await assert.rejects(imarSorgula({ ...SORGU, ilce: 'NİLÜFER' }, { getir, onbellek: new Map() }), (e) => e.durum === 422);
    assert.equal(istekler.length, 0);
  });
  test('belediye başka parselin ya da mahallenin belgesini döndürürse veri kullanılmaz', async () => {
    for (const bozuk of [BELGE.replace('   101/7\n', '   101/8\n'), BELGE.replace('<div class="grid-value bg-light">CUMHUR&#x130;YET</div>', '<div class="grid-value bg-light">BA&#x15E;KA</div>')]) {
      assert.notEqual(bozuk, BELGE, 'örnek gerçekten değişmeli');
      const { getir } = ag({ ...TAM, 'GET /ImarBelgesi': bozuk });
      await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /başka bir parsel/i.test(e.message));
    }
  });
  test('belgede tapu mahallesi boşsa idari mahalleye bakılır, o da yoksa ada/parsel yeterlidir', async () => {
    const bos = '<div class="grid-value bg-light"></div>', dolu = '<div class="grid-value bg-light">CUMHUR&#x130;YET</div>';
    const idari = (ad) => BELGE.replace(dolu, `${bos}\n<div class="grid-label bg-secondary fw-bold">İdari Mh.</div><div class="grid-value bg-light">${ad}</div>`);
    for (const [belge, olur] of [[idari('CUMHUR&#x130;YET'), true], [idari('BA&#x15E;KA'), false], [BELGE.replace(dolu, bos), true]]) {
      const { getir } = ag({ ...TAM, 'GET /ImarBelgesi': belge });
      const s = imarSorgula(SORGU, { getir, onbellek: new Map() });
      if (olur) assert.equal((await s).parcalar.length, 2); else await assert.rejects(s, /başka bir parsel/i);
    }
  });
  test('belediyede imar belgesi olmayan parselde bu açıkça söylenir', async () => {
    const { getir } = ag({ ...TAM, 'GET /ImarBelgesi': 'Bulunamadı' });
    await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 404 && /101\/7/.test(e.message) && /plansız/.test(e.message));
  });
  test('giriş ya da güvenlik kodu isteyen sayfada durulur', async () => {
    for (const ek of ['<input type="password" name="p">', '<div class="g-recaptcha" data-sitekey="x"></div>', '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>']) {
      const { getir, istekler } = ag({ ...TAM, 'POST /Home/ParselleriGetir': LISTE + ek });
      await assert.rejects(imarSorgula(SORGU, { getir, onbellek: new Map() }), (e) => e.durum === 503 && /giriş ya da güvenlik kodu/i.test(e.message), ek);
      assert.equal(istekler.length, 1);
    }
  });
  test('yönlendirme, sunucu hatası, kopma ve zaman aşımı 503 olur; iletide belediye adı geçer', async () => {
    const asim = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    for (const y of [new Response('', { status: 302, headers: { location: 'https://ornek.com/' } }), new Response('x', { status: 500 }), new TypeError('fetch failed'), asim]) {
      const { getir } = ag({ ...TAM, 'POST /Home/ParselleriGetir': y });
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

describe('parsel listesi dayanıklılığı', () => {
  const kayit = (m, dugme = '') => `<div><span>x</span><span class="a">Mahalle:</span>${m}<br><span>Tapu Mahalle:</span>${m}<br><span>Ada/Parsel:</span>101/7<br>${dugme}</div>`;
  const G = '11111111-2222-3333-4444-555555555555';
  test('belge düğmesi olmayan kayıt sonrakinin belgesini almaz', () => {
    const l = parselListesiCoz(kayit('BİR') + kayit('İKİ', `<a onclick="ParselBelgeGetir('${G}')">x</a>`));
    assert.deepEqual(l.map((x) => [x.mahalle, x.guid]), [['İKİ', G]]);
  });
  test('uzun ve eşleşmeyen liste sunucuyu oyalamaz', () => {
    const t = Date.now();
    parselListesiCoz(kayit('ÖRNEK').repeat(3000));
    assert.ok(Date.now() - t < 500, `${Date.now() - t} ms`);
  });
});
