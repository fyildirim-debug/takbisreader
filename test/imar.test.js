// İmar durumu eklentisi (public/js/imar.js) ve Word eki (src/rapor-ekleri/imar.js) testleri.
// Eklenti tarayıcı betiğidir: node:vm ile sahte bir window içinde yüklenir, saf işlevleri
// window.TakbisImar.saf üzerinden sınanır. Fikstürler test/fixtures/imar/ altında: ABB'nin gerçek
// yanıtlarından kişisel/iç alanları atılmış küçük kopyalar ve sentetik (gerçek parsel olmayan) geometri.
// Ağ testleri isteğe bağlıdır: IMAR_AG_TESTI=1 npm run test:imar
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';
import { metindenCoz } from '../public/js/imar-belge.mjs';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIKSTUR = path.join(KOK, 'test', 'fixtures', 'imar');
const fikstur = (ad) => JSON.parse(fs.readFileSync(path.join(FIKSTUR, ad), 'utf8'));

function eklentiyiYukle() {
  const kayitlar = [];
  const dinleyiciler = [];
  const ctx = {
    console, URLSearchParams, URL, AbortController, setTimeout, clearTimeout, fetch: globalThis.fetch,
    TakbisEk: { kaydet: (e) => kayitlar.push(e), dinle: (o, f) => dinleyiciler.push([o, f]) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(KOK, 'public', 'js', 'imar.js'), 'utf8'), ctx, { filename: 'imar.js' });
  return { ...ctx.TakbisImar, kayitlar, dinleyiciler };
}
const { saf, sabit, kayitlar, dinleyiciler } = eklentiyiYukle();
// vm bağlamında üretilen nesneler başka bir realm'dendir; derin karşılaştırma için düz JSON'a çevrilir
const duz = (x) => JSON.parse(JSON.stringify(x));
const yakin = (gercek, beklenen, pay, mesaj) => assert.ok(Math.abs(gercek - beklenen) <= pay, `${mesaj}: ${gercek} ≉ ${beklenen}`);

const parsel = fikstur('parsel-sentetik.json');
const parselHalkalari = saf.esriHalkalar(parsel);
const uipSozluk = saf.sozlukKur(fikstur('uip-katman-meta.json'));
const nip5Sozluk = saf.sozlukKur(fikstur('nip5-katman-meta.json'));
const mahkemeSozluk = saf.sozlukKur(fikstur('mahkeme-katman-meta.json')).mahkeme;

describe('eklenti kaydı', () => {
  test('imar eklentisi rapor yerinde, gerekli kancalarla kaydolur', () => {
    assert.equal(kayitlar.length, 1);
    const e = kayitlar[0];
    assert.equal(e.ad, 'imar');
    assert.equal(e.yer, 'rapor');
    for (const fn of ['html', 'baglan', 'raporVerisi', 'sablonVerisi']) assert.equal(typeof e[fn], 'function', fn);
    assert.deepEqual(dinleyiciler.map(([o]) => o).sort(), ['belgeSilindi', 'gecmisTemizlendi']);
  });
  test('ekler yokken rapor/şablon verisi üretilmez, hata da atılmaz', () => {
    const e = kayitlar[0];
    for (const item of [{}, { ekler: {} }, { ekler: { imar: null } }, { ekler: { imar: 'bozuk' } }, null]) {
      assert.equal(e.raporVerisi(item), null);
      assert.equal(e.sablonVerisi(item), null);
    }
  });
});

describe('tarih ve metin yardımcıları', () => {
  test('ArcGIS tarihleri gg-aa-yyyy olur; UTC gece yarısı da Türkiye gece yarısı da aynı güne düşer', () => {
    assert.equal(saf.tarihGAY(Date.UTC(2025, 3, 21)), '21-04-2025');
    assert.equal(saf.tarihGAY(Date.UTC(2025, 3, 20, 21, 0, 0)), '21-04-2025');   // TR 00:00 (UTC+3)
    assert.equal(saf.tarihGAY(Date.UTC(2010, 0, 9, 22, 0, 0)), '10-01-2010');    // eski kış saati (UTC+2)
    assert.equal(saf.tarihGAY(Date.UTC(1991, 10, 21)), '21-11-1991');
    for (const bos of [null, undefined, '', 'abc', NaN, true]) assert.equal(saf.tarihGAY(bos), '');
  });
  test('elle yazılan tarih biçimi düzelir', () => {
    assert.equal(saf.tarihNormalize('21.04.2025'), '21-04-2025');
    assert.equal(saf.tarihNormalize('1/4/2025'), '01-04-2025');
    assert.equal(saf.tarihNormalize('2025-04-21'), '21-04-2025');
    assert.equal(saf.tarihNormalize('belirsiz'), 'belirsiz');
  });
  test('versal ABB adları okunur yazıma döner, kısaltmalar korunur', () => {
    assert.equal(saf.trBaslik('YERLEŞİK KONUT ALANI'), 'Yerleşik Konut Alanı');
    assert.equal(saf.trBaslik('TİCARET-KONUT ALANI'), 'Ticaret-Konut Alanı');
    assert.equal(saf.trBaslik('MERKEZİ İŞ ALANI (MİA)'), 'Merkezi İş Alanı (MİA)');
    assert.equal(saf.trBaslik('TİCARET - T1'), 'Ticaret - T1');
    assert.equal(saf.trBaslik('ÇOCUK BAHÇESİ VE OYUN ALANI'), 'Çocuk Bahçesi ve Oyun Alanı');
    assert.equal(saf.trBaslik('Ticaret ve Hizmet Alanı'), 'Ticaret ve Hizmet Alanı');
    assert.equal(saf.temizMetin('Kırsal Turizm\nKırsal Turizm\n'), 'Kırsal Turizm');
  });
  test('sayılar Türkçe ondalıkla, birimler yalnız sayıya eklenir', () => {
    assert.equal(saf.sayiMetni(0.35), '0,35');
    assert.equal(saf.sayiMetni(1.5), '1,5');
    assert.equal(saf.sayiMetni(null), '');
    assert.equal(saf.birimli('5', 'm'), '5 m');
    assert.equal(saf.birimli('H/2', 'm'), 'H/2');
    assert.equal(saf.yuzde(0.604), '60');
    assert.equal(saf.yuzde(0.003), '<1');
  });
});

describe('geometri', () => {
  test('Web Mercator dönüşümü bilinen değerleri verir', () => {
    const [x0, y0] = saf.webMercator(0, 0);
    yakin(x0, 0, 1e-6, 'x(0)');
    yakin(y0, 0, 1e-6, 'y(0)');
    yakin(saf.webMercator(0, 180)[0], 20037508.342789244, 1e-6, 'x(180)');
    yakin(saf.webMercator(85.0511287798, 0)[1], 20037508.34, 0.5, 'y(85.05)');
    // Ankara civarı: x = R·λ, y = R·ln(tan(π/4 + φ/2))
    const [x, y] = saf.webMercator(39.9, 32.85);
    yakin(x, 3656845.2725590374, 1e-6, 'x(Ankara)');      // bağımsız hesap (Python math)
    yakin(y, 4851421.175183359, 1e-6, 'y(Ankara)');
  });
  test('GeoJSON halkaları ArcGIS yönüne çevrilir: dış halka saat yönünde, delik ters', () => {
    assert.ok(saf.halkaAlani(parsel.coordinates[0]) > 0, 'fikstür GeoJSON yönünde olmalı');
    assert.ok(saf.halkaAlani(parselHalkalari[0]) < 0, 'dış halka saat yönünde değil');
    const delikli = saf.esriHalkalar({ type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[2, 2], [2, 4], [4, 4], [4, 2], [2, 2]]] });
    assert.ok(saf.halkaAlani(delikli[0]) < 0);
    assert.ok(saf.halkaAlani(delikli[1]) > 0);
    const coklu = saf.esriHalkalar({ type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] });
    assert.equal(coklu.length, 2);
    assert.deepEqual(duz(saf.esriHalkalar(null)), []);
    assert.deepEqual(duz(saf.esriHalkalar({ type: 'Point', coordinates: [1, 2] })), []);
  });
  test('parsel içi örnek noktalar parselin içinde kalır', () => {
    const noktalar = saf.icNoktalar(parselHalkalari);
    assert.ok(noktalar.length >= 20);
    for (const [x, y] of noktalar) assert.ok(saf.noktaIcinde(x, y, parselHalkalari));
  });
});

describe('ABB yanıtı → form verisi', () => {
  test('kod→ad: kullanım türü, alt kullanım ve nizam meta veriden çözülür', () => {
    const oz = saf.adaOzeti(fikstur('uip-ada-nokta.json').features[0].attributes, uipSozluk);
    assert.equal(oz.fonksiyon, 'Konut');
    assert.equal(oz.altFonksiyon, 'Yerleşik Konut Alanı');
    assert.equal(oz.katAdedi, '5');
    assert.equal(oz.taks, '');      // planda yok: boş kalır, raporda "planda belirtilmemiş" yazılır
    const ticaret = saf.adaOzeti({ kullanim: 2, altkullanim: 1020201002, yapiduzeni: 702010103, emsal: 2 }, uipSozluk);
    assert.equal(ticaret.fonksiyon, 'Ticaret + Konut');
    assert.equal(ticaret.yapiNizami, 'Bitişik');
    // Sözlükte olmayan kod: alt kullanım adı kaydın kendi metninden, nizam yedek listeden
    const yedek = saf.adaOzeti({ kullanim: 99, altkullanim: 123, yapiduzeni: 702010107, plannotuadi: 'ÖZEL PROJE ALANI' }, {});
    assert.equal(yedek.altFonksiyon, 'Özel Proje Alanı');
    assert.equal(yedek.fonksiyon, 'Özel proje / karma kullanım');
    assert.equal(yedek.yapiNizami, 'İkiz');
  });
  test('fonksiyon sınıfı sıraya duyarlı kurallarla bulunur', () => {
    const s = (alt, tur = '') => saf.fonksiyonSinifi(tur, alt);
    assert.equal(s('Konut Dışı Kentsel Çalışma Alanı'), 'Kentsel çalışma');
    assert.equal(s('KENT ORMANI'), 'Açık ve yeşil alan');
    assert.equal(s('ORMAN ALANI'), 'Tarım / doğal alan');
    assert.equal(s('DOĞALGAZ İLETİM/DAĞITIM TESİSİ ALANI'), 'Teknik altyapı');
    assert.equal(s('Genel Otopark'), 'Ulaşım');
    assert.equal(s('Dere', 'Kentsel Teknik Altyapı'), 'Teknik altyapı');
    assert.equal(s('', 'Kentsel Teknik Altyapı (Ulaşım)'), 'Ulaşım');
    assert.equal(s('MEVCUT KONUT ALANI (ORTA)', 'Yerleşik Konut Alanları'), 'Konut');
  });
  test('nizam adları form listesine eşlenir; bilinmeyen kod olduğu gibi kalır', () => {
    assert.equal(saf.nizamCevir('Ayrık Düzen'), 'Ayrık');
    assert.equal(saf.nizamCevir('Bitisik Düzen'), 'Bitişik');
    assert.equal(saf.nizamCevir('Ikiz Düzen'), 'İkiz');
    assert.equal(saf.nizamCevir('Ayrık-İkiz Düzen'), 'Ayrık-İkiz');
    assert.equal(saf.nizamCevir('Av'), 'Avlu');
    assert.equal(saf.nizamCevir('A,B'), 'A,B');
  });
  test('birden çok fonksiyon paylarıyla listelenir; edilgin kayıt ve sınır kırıntısı dışlanır', () => {
    const ada = saf.adalariAyikla(fikstur('uip-ada-coklu.json'), uipSozluk, parselHalkalari);
    assert.equal(ada.parcalar.length, 2, 'yalnız iki etkin, anlamlı pay kalmalı');
    const [a, b] = ada.parcalar;
    assert.equal(a.altFonksiyon, 'Yerleşik Konut Alanı');
    yakin(a.oran, 0.60, 0.01, 'A payı');
    assert.equal(b.fonksiyon, 'Ticaret + Konut');
    yakin(b.oran, 0.35, 0.01, 'B payı');
    yakin(ada.disarida, 0.05, 0.01, 'plan adası dışı');
    // Parsel ~85 m × ~89 m: alan kabaca 7.600 m²; payların alanı tutarlı
    yakin(ada.parselAlani, 85.3 * 88.8, 150, 'parsel alanı');
    yakin(a.alan, ada.parselAlani * 0.6, 100, 'A alanı');
    assert.ok(!ada.parcalar.some((p) => p.altFonksiyon.includes('Gelişme')), 'edilgin kayıt sızdı');
    assert.ok(!ada.parcalar.some((p) => p.fonksiyon === 'Açık ve yeşil alan'), 'kırıntı sızdı');
  });
  test('aynı koşullu komşu adalar tek fonksiyonda birleşir', () => {
    const ada = saf.adalariAyikla(fikstur('uip-ada-uc-ayni.json'), uipSozluk, null);
    assert.equal(ada.parcalar.length, 1);
    assert.equal(ada.parcalar[0].katAdedi, '5');
    assert.equal(ada.disarida, null);
  });
  test('plan künyesi: adanın başlangıç günü onaylanan plan seçilir, edilgin plan dışlanır', () => {
    const kunye = saf.kunyeSec(fikstur('sinir-kunye.json'), { tur: 'UİP', olcek: '1/1000', adaTarihleri: [Date.UTC(2025, 3, 21)] });
    assert.equal(kunye.ad, 'ÖRNEK İLÇE TÜM PLAN');
    assert.equal(kunye.onayTarihi, '21-04-2025');
    assert.equal(kunye.tur, 'UİP');
    assert.equal(kunye.digerPlanlar.length, 2);
    assert.equal(kunye.digerPlanlar[0].ad, 'ÖRNEK MAHALLE UİP DEĞİŞİKLİĞİ');
    assert.equal(kunye.digerPlanlar[0].meclisKarar,
      'Büyükşehir Belediye Meclisi 10-09-2021 tarihli 345 sayılı kararı; İlçe Belediye Meclisi 01-06-2021 tarihli 67 sayılı kararı');
    assert.equal(kunye.digerPlanlar[1].ad, 'Örnek Mahallesi Islah İmar Planı');
    assert.ok(!JSON.stringify(duz(kunye)).includes('EDİLGİN'));
    // Eşleşen gün yoksa en yeni etkin plan
    assert.equal(saf.kunyeSec(fikstur('sinir-kunye.json'), { adaTarihleri: [] }).ad, 'ÖRNEK İLÇE TÜM PLAN');
    assert.equal(saf.kunyeSec({ features: [] }), null);
    assert.equal(saf.kunyeSec(null), null);
  });
  test('mahkeme: en ağır etkin kayıt uyarı olur, tarih gg-aa-yyyy', () => {
    const m = saf.mahkemeOzeti([fikstur('mahkeme.json')], mahkemeSozluk);
    assert.equal(m.kod, 11);
    assert.equal(m.durum, 'Yürütmeyi Durdurma');
    assert.equal(m.tarih, '15-11-2023');
    assert.equal(m.uyari, true);
    assert.match(m.metin, /^Yürütmeyi Durdurma \(15-11-2023\) — ÖRNEK KAVŞAK/);
    const yururlukte = saf.mahkemeOzeti([{ features: [fikstur('mahkeme.json').features[0]] }], mahkemeSozluk);
    assert.equal(yururlukte.uyari, false);
    // Sözlük yoksa yedek adlar; "Ka." kısaltması açılır
    assert.equal(saf.mahkemeOzeti([{ features: [{ attributes: { mahkemedurumu: 14 } }] }], { 14: 'Mahkeme Ka. Vardır' }).durum, 'Mahkeme kararı Vardır');
    assert.equal(saf.mahkemeOzeti([{ features: [{ attributes: { mahkemedurumu: 12 } }] }], null).durum, 'Kısmi iptal');
    assert.equal(saf.mahkemeOzeti([null, { features: [] }], mahkemeSozluk), null);
  });
  test('kısıt katmanları adla ve önem sırasıyla seçilir; olumlu/sembol/çizgi katmanlar alınmaz', () => {
    const k = saf.kisitKatmanlariSec(fikstur('nip5-servis-meta.json'));
    const adlar = k.map((x) => x.ad);
    assert.match(adlar[0], /Yapı Yasaklı/, 'yapı yasağı katmanları önce sorulmalı');
    assert.ok(adlar.includes('Yapı Yasaklı Alan (NİP 1/5000)'));
    assert.ok(adlar.indexOf('Afete Maruz Bölge (NİP 1/5000)') < adlar.indexOf('Taşkına Maruz Alan (NİP 1/5000)'));
    assert.ok(adlar.indexOf('Taşkına Maruz Alan (NİP 1/5000)') < adlar.findIndex((a) => a.includes('Koruma Kuşağı')));
    assert.ok(adlar.includes('Afete Maruz Bölge (NİP 1/5000)'));
    assert.equal(adlar.filter((a) => a.startsWith('Afete Maruz')).length, 1, 'aynı adlı katman tekrarlandı');
    assert.ok(!adlar.some((a) => /Uygun|Sembol|Kentsel Kullanım/i.test(a)));
    assert.ok(k.every((x) => /^NIP5000Etkin_Goruntuleme\/MapServer\/\d+$/.test(x.yol)));
  });
});

describe('Ankara akışı (sahte servisle)', () => {
  const sozluk = { uip: uipSozluk, nip5: nip5Sozluk, nip25: {}, mahkeme: mahkemeSozluk, kisitKatmanlari: saf.kisitKatmanlariSec(fikstur('nip5-servis-meta.json')) };
  const KISISEL = /\*|user_|e_sayisi|duzenleyen|globalid|kontrol/;
  function sahteServis(yanitlar) {
    const cagrilar = [];
    const sorgu = async (yol, secenek) => {
      // Her istek gerçek gövde kurucusundan geçer: '*' ya da kişisel alan istenirse burada patlar
      const govde = saf.abbSorguGovdesi(secenek);
      cagrilar.push({ yol, govde: Object.fromEntries(govde) });
      if (secenek.sayim) return { count: yanitlar.kisit && yanitlar.kisit.includes(yol) ? 1 : 0 };
      const y = yanitlar[yol];
      if (y instanceof Error) throw y;
      return y || { features: [] };
    };
    return { sorgu, cagrilar };
  }
  test('UİP adası varsa öneri kurulur; istekler beyaz liste alanlarla gider', async () => {
    const { sorgu, cagrilar } = sahteServis({
      'UIP_Goruntuleme/MapServer/19': fikstur('uip-ada-coklu.json'),
      'sinirSorgula_Goruntuleme/MapServer/2': fikstur('sinir-kunye.json'),
      'mahkemeDurumu/MapServer/0': fikstur('mahkeme.json'),
      kisit: ['NIP5000Etkin_Goruntuleme/MapServer/67'],
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: '09-12-2026' });
    assert.equal(o.kaynak, 'ankara-abb');
    assert.equal(o.kademe, 'uip');
    assert.equal(o.sorguTarihi, '09-12-2026');
    assert.equal(o.alanlar.fonksiyon, 'Konut');
    assert.equal(o.alanlar.taks, '0,35');
    assert.equal(o.alanlar.kaks, '1,4');
    assert.equal(o.alanlar.hmax, '12,5');
    assert.equal(o.alanlar.yapiNizami, 'Ayrık');
    assert.equal(o.alanlar.onBahce, '5');
    assert.equal(o.alanlar.emsal, undefined, 'boş alan öneriye girmemeli');
    assert.equal(o.fonksiyonlar.length, 2);
    assert.equal(o.plan.tur, 'UİP');
    assert.equal(o.plan.olcek, '1/1000');
    assert.equal(o.plan.ad, 'ÖRNEK İLÇE TÜM PLAN');
    assert.match(o.plan.mahkemeDurumu, /^Yürütmeyi Durdurma/);
    assert.equal(o.mahkemeUyari, true);
    assert.ok(o.kisitlar.includes('Taşkına Maruz Alan (NİP 1/5000)'));
    assert.ok(o.kisitlar.some((k) => k.includes('plan adası dışında')), 'plan dışı pay kısıt olarak önerilmeli');
    assert.ok(o.notlar.some((n) => n.includes('2 farklı plan fonksiyonuna')));
    for (const c of cagrilar) {
      assert.ok(c.govde.outFields && !KISISEL.test(c.govde.outFields), `${c.yol}: ${c.govde.outFields}`);
      assert.equal(c.govde.inSR, '4326');
    }
    const ada = cagrilar.find((c) => c.yol.endsWith('/19'));
    assert.equal(ada.govde.geometryType, 'esriGeometryPolygon');
    assert.equal(ada.govde.returnGeometry, 'true');
    assert.equal(ada.govde.outSR, '4326');
    // Künye/mahkeme/kısıt parsel içi noktalarla sorulur: sınıra değen komşu kayıtlar gelmez
    assert.ok(cagrilar.filter((c) => !c.yol.endsWith('/19')).every((c) => c.govde.geometryType === 'esriGeometryMultipoint'));
  });
  test('UİP adası yoksa NİP 1/5000 kademesine iner', async () => {
    const { sorgu, cagrilar } = sahteServis({
      'UIP_Goruntuleme/MapServer/19': { features: [] },
      'NIP5000Etkin_Goruntuleme/MapServer/54': fikstur('nip5-ada.json'),
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: '09-12-2026' });
    assert.equal(o.kademe, 'nip5');
    assert.equal(o.plan.tur, 'NİP');
    assert.equal(o.plan.olcek, '1/5000');
    assert.equal(o.alanlar.fonksiyon, 'Konut');
    assert.equal(o.alanlar.altFonksiyon, 'Mevcut Konut Alanı (ORTA)');
    assert.equal(o.alanlar.yogunluk, '250');
    // Mahkeme katmanı soruldu, kayıt yok: kaynağıyla birlikte öneri olarak yazılır
    assert.equal(o.plan.mahkemeDurumu, 'Ankara BB mahkeme katmanında parselle kesişen kayıt görünmüyor');
    assert.ok(o.notlar.some((n) => n.includes('uygulama imar planı (1/1000) kaydı bulunamadı')));
    assert.ok(o.notlar.some((n) => n.includes('Plan künyesi')), 'künye yoksa not düşülmeli');
    assert.ok(cagrilar.some((c) => c.yol === 'sinirSorgula_Goruntuleme/MapServer/3'));
  });
  test('kısıtlar beklenmeden öneri döner; sonradan gelen kısıtlar uzmanınkine eklenir', async () => {
    const { sorgu } = sahteServis({
      'UIP_Goruntuleme/MapServer/19': fikstur('uip-ada-nokta.json'),
      kisit: ['NIP5000Etkin_Goruntuleme/MapServer/57'],
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: 'x', kisitBekle: false });
    assert.deepEqual(duz(o.kisitlar), []);
    assert.equal(o.kisitSorgu.durum, 'bekliyor', 'kısıt sorgusu sürerken bu bilinmeli');
    let v = saf.oneriUygula({ kisitlar: ['Kıyı kenar çizgisi'] }, o);
    assert.equal(v.kisitSorgu.durum, 'bekliyor');
    const gec = await o.kisitSozu;
    assert.deepEqual(duz(gec.bulunan), ['Afete Maruz Bölge (NİP 1/5000)']);
    assert.equal(gec.hatali, 0);
    assert.equal(gec.toplam, sozluk.kisitKatmanlari.length + 1, 'UİP yapı yasağı + NİP katmanları');
    v = saf.kisitSonucuUygula(v, gec);
    assert.deepEqual(duz(v.kisitlar), ['Kıyı kenar çizgisi', 'Afete Maruz Bölge (NİP 1/5000)']);
    assert.deepEqual(duz(v.abbKisitlar), ['Afete Maruz Bölge (NİP 1/5000)']);
    assert.equal(v.alanKaynak.kisitlar, 'ankara-abb');
    assert.equal(v.kisitSorgu.durum, 'tamam');
    assert.equal(v.kisitSorgu.bulunan, 1);
    // Yeniden doldurmada eski ABB kısıtı gider, uzmanınki kalır
    const v2 = saf.oneriUygula(v, { ...o, kisitlar: [] });
    assert.deepEqual(duz(v2.kisitlar), ['Kıyı kenar çizgisi']);
    assert.equal(v2.alanKaynak.kisitlar, undefined);
    assert.deepEqual(duz(saf.kisitSonucuUygula(v2, { bulunan: [], hatali: 0, toplam: 3 }).kisitlar), ['Kıyı kenar çizgisi']);
  });
  test('kısıt sayımları: yanıt vermeyen katman sayılır, bir kez yeniden denenir; "kayıt yok" yalnız hepsi yanıt verince', async () => {
    const kisitSozluk = { kisitKatmanlari: [{ yol: 'K/1', ad: 'Bir' }, { yol: 'K/2', ad: 'İki' }, { yol: 'K/3', ad: 'Üç' }] };
    const sayac = {};
    const sorguYap = (davranis) => async (yol, s) => {
      saf.abbSorguGovdesi(s);
      sayac[yol] = (sayac[yol] || 0) + 1;
      return davranis(yol, sayac[yol]);
    };
    // K/2 hep düşer, K/3 ilk denemede düşüp ikincide yanıt verir (ve kesişir)
    const kismi = await saf.kisitlariSorgula([[32.85, 39.9]], kisitSozluk, sorguYap((yol, kacinci) => {
      if (yol === 'K/2') throw new Error('zaman aşımı');
      if (yol === 'K/3' && kacinci === 1) throw new Error('zaman aşımı');
      return { count: yol === 'K/3' ? 2 : 0 };
    }));
    assert.deepEqual(duz(kismi), { bulunan: ['Üç'], hatali: 1, toplam: 4, listeYok: false });
    assert.equal(sayac['K/3'], 2, 'düşen katman ikinci kez sorulmalı');
    assert.equal(sayac['K/1'], 1, 'yanıt veren katman yeniden sorulmamalı');
    const ks = saf.kisitSorguOzeti(kismi);
    assert.equal(ks.durum, 'kismi');
    assert.match(saf.kisitSorguMetni(ks, false), /4 kısıt katmanından 1 tanesi sorgulanamadı/);
    assert.match(saf.kisitSorguMetni(ks, false), /e-Plan/);
    assert.doesNotMatch(saf.kisitSorguMetni(ks, false), /kesişen kayıt yok/);
    // Hepsi düşerse ikinci tur denenmez (servis kapalı), durum "hata"
    for (const k of Object.keys(sayac)) delete sayac[k];
    const hepsi = await saf.kisitlariSorgula([[32.85, 39.9]], kisitSozluk, sorguYap(() => { throw new Error('kapalı'); }));
    assert.equal(hepsi.hatali, 4);
    assert.ok(Object.values(sayac).every((n) => n === 1), 'hepsi düşünce yeniden deneme olmamalı');
    assert.equal(saf.kisitSorguOzeti(hepsi).durum, 'hata');
    assert.match(saf.kisitSorguMetni(saf.kisitSorguOzeti(hepsi), false), /sorgulanamadı/);
    // Sayım yerine boş/bozuk yanıt da yanıt vermemek sayılır
    const bozuk = await saf.kisitlariSorgula(null, kisitSozluk, sorguYap(() => ({})));
    assert.equal(bozuk.hatali, 4);
    // Katman listesi (meta) yoksa yalnız UİP yapı yasağı sorulur ve sonuç "kısmi"dir
    const listesiz = await saf.kisitlariSorgula(null, {}, sorguYap(() => ({ count: 0 })));
    assert.deepEqual(duz(listesiz), { bulunan: [], hatali: 0, toplam: 1, listeYok: true });
    assert.equal(saf.kisitSorguOzeti(listesiz).durum, 'kismi');
    // Hepsi yanıt verdiyse ve kesişme yoksa "kayıt yok"
    const temiz = saf.kisitSorguOzeti({ bulunan: [], hatali: 0, toplam: 4 });
    assert.equal(temiz.durum, 'tamam');
    assert.match(saf.kisitSorguMetni(temiz, false), /parselle kesişen kayıt yok/);
    assert.equal(saf.kisitSorguOzeti(null).durum, 'hata');
  });
  test('kısıt sayımları kısmen düşerse öneri bunu taşır, rapora uyarı girer', async () => {
    const { sorgu } = sahteServis({ 'UIP_Goruntuleme/MapServer/19': fikstur('uip-ada-nokta.json') });
    const dusuren = async (yol, s) => {
      if (s.sayim && yol !== sabit.KATMAN.uipYasak.yol) throw new Error('zaman aşımı');
      return sorgu(yol, s);
    };
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu: dusuren, sorguTarihi: '09-12-2026' });
    assert.equal(o.kisitSorgu.durum, 'kismi');
    assert.equal(o.kisitSorgu.hatali, sozluk.kisitKatmanlari.length);
    const v = saf.oneriUygula({}, o);
    const r = saf.raporVerisiKur(v);
    assert.match(r.kisitNotu, /sorgulanamamıştır/);
    assert.match(r.kisitNotu, /e-Plan/);
    // Kısıt sorgusu tamamlanmadan (sayfa yenilendi) kalan veri de raporda uyarı taşır
    assert.match(saf.raporVerisiKur({ ...v, kisitSorgu: { durum: 'bekliyor' } }).kisitNotu, /sorgulanamamıştır/);
    assert.equal(saf.raporVerisiKur({ ...v, kisitSorgu: { durum: 'tamam', toplam: 4 } }).kisitNotu, '');
    assert.equal(saf.raporVerisiKur({ taks: '0,3' }).kisitNotu, '', 'elle doldurulan formda kısıt notu olmaz');
  });
  test('sözlük bir söz (Promise) olabilir; alınamazsa sözlüksüz devam edilir', async () => {
    const { sorgu } = sahteServis({ 'UIP_Goruntuleme/MapServer/19': fikstur('uip-ada-nokta.json') });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk: Promise.resolve(sozluk), sorgu, sorguTarihi: 'x' });
    assert.equal(o.alanlar.fonksiyon, 'Konut');
    const r = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk: Promise.reject(new Error('meta yok')), sorgu, sorguTarihi: 'x' });
    assert.equal(r.alanlar.altFonksiyon, 'Yerleşik Konut Alanı', 'kod çözülemezse kayıttaki ad kullanılır');
    assert.equal(r.kisitSorgu.durum, 'kismi', 'katman listesi yoksa kısıt sorgusu eksik sayılır');
  });
  test('parsel geçerli bir UİP sınırı içinde ama plan adası dışındaysa nazım plana inilmez', async () => {
    const { sorgu, cagrilar } = sahteServis({
      'UIP_Goruntuleme/MapServer/19': { features: [] },
      'sinirSorgula_Goruntuleme/MapServer/2': fikstur('sinir-kunye.json'),
      'NIP5000Etkin_Goruntuleme/MapServer/54': fikstur('nip5-ada.json'),
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: 'x' });
    assert.equal(o.kademe, 'uip');
    assert.equal(o.plan.tur, 'UİP');
    assert.equal(o.plan.ad, 'ÖRNEK İLÇE TÜM PLAN');
    assert.equal(o.alanlar.fonksiyon, undefined, 'fonksiyon önerilmemeli');
    assert.deepEqual(duz(o.fonksiyonlar), []);
    assert.equal(o.planDisiOran, 1);
    assert.ok(o.notlar.some((n) => n.includes('plan adalarının dışında')));
    assert.ok(!o.notlar.some((n) => n.includes('kaydı bulunamadı')), 'UİP var: "UİP kaydı bulunamadı" denmemeli');
    assert.ok(o.kisitlar.some((k) => k.includes('plan adası dışında')));
    assert.equal(o.kisitlar.filter((k) => k.includes('plan adası dışında')).length, 1, 'aynı uyarı iki kez yazılmamalı');
    assert.ok(!cagrilar.some((c) => c.yol.startsWith('NIP5000Etkin_Goruntuleme/MapServer/54')), 'NİP adası sorulmamalı');
    // Parsel formda: plan künyesi dolar, fonksiyon boş kalır; raporda "planda belirtilmemiş"
    const s = saf.sablonVerisiKur(saf.oneriUygula({}, o));
    assert.equal(s.fonksiyon, sabit.BOS_METIN);
    assert.equal(s.planAdi, 'ÖRNEK İLÇE TÜM PLAN');
  });
  test('UİP adası sınır kırıntısıysa (%1 altı) da nazım plana inilmez', async () => {
    // Parselin yalnız ~%0,6'sına giren ada: payı eşik altında kalır
    const kirinti = { features: [{ attributes: { kullanim: 1, altkullanim: 1020101001, katadedi: 5, etkinmi: 0 },
      geometry: { rings: [[[32.85, 39.9], [32.85, 39.9008], [32.850006, 39.9008], [32.850006, 39.9], [32.85, 39.9]]] } }] };
    const { sorgu } = sahteServis({
      'UIP_Goruntuleme/MapServer/19': kirinti,
      'sinirSorgula_Goruntuleme/MapServer/2': fikstur('sinir-kunye.json'),
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: 'x' });
    assert.equal(o.kademe, 'uip');
    assert.equal(o.alanlar.katAdedi, undefined);
    assert.ok(o.planDisiOran > 0.98);
  });
  test('UİP sınırı yalnız iptal edilmiş planlardansa ya da sorgulanamadıysa nazım plana inilir', async () => {
    const iptal = { features: [{ attributes: { ad: 'ÖRNEK İPTAL UİP', onaytarihi: 1600000000000, etkinmi: 0, mahkemedurumu: 10 } }] };
    const a = sahteServis({
      'UIP_Goruntuleme/MapServer/19': { features: [] },
      'sinirSorgula_Goruntuleme/MapServer/2': iptal,
      'NIP5000Etkin_Goruntuleme/MapServer/54': fikstur('nip5-ada.json'),
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu: a.sorgu, sorguTarihi: 'x' });
    assert.equal(o.kademe, 'nip5');
    assert.equal(saf.gecerliPlanVar(iptal), false);
    assert.equal(saf.gecerliPlanVar(fikstur('sinir-kunye.json')), true);
    const b = sahteServis({
      'UIP_Goruntuleme/MapServer/19': { features: [] },
      'sinirSorgula_Goruntuleme/MapServer/2': new Error('kapalı'),
      'NIP5000Etkin_Goruntuleme/MapServer/54': fikstur('nip5-ada.json'),
    });
    const o2 = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu: b.sorgu, sorguTarihi: 'x' });
    assert.equal(o2.kademe, 'nip5');
    assert.ok(o2.notlar.some((n) => n.startsWith('Uygulama imar planı sınırı sorgulanamadı')), 'belirsizlik nota düşmeli');
  });
  test('hiçbir kademede kayıt yoksa null döner', async () => {
    const { sorgu } = sahteServis({});
    assert.equal(await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu, sorguTarihi: 'x' }), null);
  });
  test('plan adası sorgusu hata verirse akış hatayla durur; künye hatası yalnız not olur', async () => {
    const bozuk = sahteServis({ 'UIP_Goruntuleme/MapServer/19': new Error('zaman aşımı') });
    await assert.rejects(saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu: bozuk.sorgu, sorguTarihi: 'x' }), /zaman aşımı/);
    const yarim = sahteServis({
      'UIP_Goruntuleme/MapServer/19': fikstur('uip-ada-nokta.json'),
      'sinirSorgula_Goruntuleme/MapServer/2': new Error('kapalı'),
      'mahkemeDurumu/MapServer/0': new Error('kapalı'),
    });
    const o = await saf.ankaraSorgula({ halkalar: parselHalkalari, sozluk, sorgu: yarim.sorgu, sorguTarihi: 'x' });
    assert.equal(o.alanlar.katAdedi, '5');
    assert.equal(o.plan.ad, '');
    assert.ok(o.notlar.some((n) => n.startsWith('Mahkeme durumu alınamadı')));
    assert.equal(o.notlar.filter((n) => n.includes('Plan künyesi')).length, 1);
  });
  test('outFields asla yıldız olamaz', () => {
    assert.throws(() => saf.abbSorguGovdesi({ halkalar: [], alanlar: '*' }), /beyaz liste/);
    assert.throws(() => saf.abbSorguGovdesi({ halkalar: [], alanlar: '' }), /beyaz liste/);
    for (const [ad, k] of Object.entries(sabit.KATMAN)) {
      if (!k.alanlar) continue;
      assert.ok(!KISISEL.test(k.alanlar), `${ad} katmanı kişisel/iç alan istiyor: ${k.alanlar}`);
    }
  });
});

describe('form verisi, öneri uygulama ve rapor verisi', () => {
  test('normalleştirme yokluğa ve bozuk veriye dayanıklı', () => {
    for (const ham of [undefined, null, 'x', 42, [], { plan: 'x', kisitlar: 'y', fonksiyonlar: [null, 3], alanKaynak: { taks: 'kotu' } }]) {
      const v = saf.imarNormalize(ham);
      assert.equal(v.kaynak, 'elle');
      assert.equal(v.rapora, true);
      assert.equal(v.onaylandi, false);
      assert.deepEqual(duz(v.kisitlar), []);
      assert.deepEqual(duz(v.alanKaynak), {});
      assert.equal(v.plan.ad, '');
      assert.equal(saf.icerikVarMi(v), false);
    }
    assert.equal(saf.imarNormalize({ plan: { planIslemNo: 'P-1' } }).plan.pin, 'P-1');
  });
  test('öneri uygulanır: uzmanın elle girdiği alan korunur, eski ABB değeri temizlenir, onay sıfırlanır', () => {
    const once = {
      taks: '0,30', kaks: '9', alanKaynak: { taks: 'elle', kaks: 'ankara-abb' },
      kisitlar: ['Sit alanı / tescilli yapı', 'Eski ABB kısıtı'], abbKisitlar: ['Eski ABB kısıtı'], onaylandi: true,
    };
    const oneri = { alanlar: { fonksiyon: 'Konut', katAdedi: '4' }, plan: { tur: 'UİP', ad: 'Örnek Plan', digerPlanlar: [] }, kisitlar: ['Yeni kısıt'], fonksiyonlar: [], sorguTarihi: '09-12-2026', notlar: ['not'] };
    const v = saf.oneriUygula(once, oneri);
    assert.equal(v.taks, '0,30', 'elle değer silinmemeli (ABB vermedi)');
    assert.equal(v.kaks, '', 'eski ABB değeri, yeni öneride yoksa kalkmalı');
    assert.equal(v.alanKaynak.kaks, undefined);
    assert.equal(v.fonksiyon, 'Konut');
    assert.equal(v.alanKaynak.fonksiyon, 'ankara-abb');
    assert.equal(v.alanKaynak['plan.ad'], 'ankara-abb');
    assert.deepEqual(duz(v.kisitlar), ['Sit alanı / tescilli yapı', 'Yeni kısıt']);
    assert.equal(v.kaynak, 'ankara-abb');
    assert.equal(v.onaylandi, false);
    assert.equal(v.sorguTarihi, '09-12-2026');
    assert.deepEqual(duz(v.abbFarklar), {});
  });
  test('yeniden doldurma uzmanın düzelttiği değeri ezmez; ABB’nin farklı değeri ayrıca saklanır', () => {
    const ilk = saf.oneriUygula({}, { alanlar: { katAdedi: '4', taks: '0,35', yapiNizami: 'Ayrık' }, plan: { tur: 'UİP', ad: 'Örnek Plan' }, sorguTarihi: '09-12-2026' });
    assert.equal(ilk.katAdedi, '4');
    // Uzman kat adedini 5 yapar (arayüz kaynağı "elle" işaretler), nizamı siler, plan adını düzeltir
    const duzeltilmis = { ...duz(ilk), katAdedi: '5', yapiNizami: '', plan: { ...duz(ilk).plan, ad: 'Örnek Plan (değişiklik)' },
      alanKaynak: { ...duz(ilk).alanKaynak, katAdedi: 'elle', yapiNizami: 'elle', 'plan.ad': 'elle' }, onaylandi: true, onBahce: '7' };
    const v = saf.oneriUygula(duzeltilmis, { alanlar: { katAdedi: '4', taks: '0,40', yapiNizami: 'Ayrık', onBahce: '5' }, plan: { tur: 'UİP', ad: 'Örnek Plan' }, sorguTarihi: '10-12-2026' });
    assert.equal(v.katAdedi, '5', 'elle düzeltilen kat adedi korunmalı');
    assert.equal(v.alanKaynak.katAdedi, 'elle');
    assert.equal(v.yapiNizami, '', 'uzmanın sildiği ABB değeri geri gelmemeli');
    assert.equal(v.plan.ad, 'Örnek Plan (değişiklik)');
    assert.equal(v.onBahce, '7', 'ABB öncesi elle girilen değer de korunmalı');
    assert.equal(v.taks, '0,40', 'ABB önerisi olan alan yeni öneriyle güncellenir');
    assert.equal(v.alanKaynak.taks, 'ankara-abb');
    assert.deepEqual(duz(v.abbFarklar), { katAdedi: '4', yapiNizami: 'Ayrık', onBahce: '5', 'plan.ad': 'Örnek Plan' });
    assert.equal(v.onaylandi, false);
    // Aynı değer farklı yazımla geldiyse fark sayılmaz
    const ayni = saf.oneriUygula({ taks: '0.3', emsal: '1.250', yapiNizami: 'ayrık' }, { alanlar: { taks: '0,30', emsal: '1250', yapiNizami: 'Ayrık' } });
    assert.deepEqual(duz(ayni.abbFarklar), {});
    assert.equal(ayni.taks, '0.3');
    assert.ok(saf.degerEsit('0,35', '0.350') && saf.degerEsit('1.250', '1250') && !saf.degerEsit('4', '5') && saf.degerEsit('İKİZ', 'ikiz'));
    // Saklanan fark normalleşir: bilinmeyen anahtar ve boş değer atılır
    const n = saf.imarNormalize({ abbFarklar: { katAdedi: 4, kotu: 'x', taks: '', 'plan.ad': 'P' } });
    assert.deepEqual(duz(n.abbFarklar), { katAdedi: '4', 'plan.ad': 'P' });
  });
  test('kısıtlar sonradan gelince onay kalkar; yeni kısıt yoksa onay kalır', () => {
    const v = saf.oneriUygula({}, { alanlar: { fonksiyon: 'Konut' }, kisitSorgu: { durum: 'bekliyor' } });
    const onayli = { ...duz(v), onaylandi: true };
    const yeni = saf.kisitSonucuUygula(onayli, { bulunan: ['Taşkına Maruz Alan (NİP 1/5000)'], hatali: 0, toplam: 5 });
    assert.equal(yeni.onaylandi, false);
    assert.equal(yeni.alanKaynak.kisitlar, 'ankara-abb');
    const bos = saf.kisitSonucuUygula(onayli, { bulunan: [], hatali: 0, toplam: 5 });
    assert.equal(bos.onaylandi, true);
    assert.equal(bos.kisitSorgu.durum, 'tamam');
    // Aynı kısıt ikinci kez gelirse yeni sayılmaz
    assert.equal(saf.kisitSonucuUygula({ ...duz(yeni), onaylandi: true }, { bulunan: ['Taşkına Maruz Alan (NİP 1/5000)'], hatali: 0, toplam: 5 }).onaylandi, true);
    assert.equal(saf.kisitSonucuUygula(onayli, null).kisitSorgu.durum, 'hata');
  });
  test('plan notlarının satır yapısı korunur, aynı satırlar silinmez', () => {
    const notlar = '1. A\n2. B\n-\n3. C\n-';
    assert.equal(saf.raporVerisiKur({ planNotlari: notlar }).planNotlari, notlar);
    assert.equal(saf.sablonVerisiKur({ planNotlari: notlar }).planNotlari, notlar);
    assert.equal(saf.cokSatirliMetin('\r\n  Madde 1:   bodrum \r\n\r\n\r\n Madde 2 \n\n'), 'Madde 1: bodrum\n\nMadde 2');
    assert.equal(saf.cokSatirliMetin(null), '');
    assert.equal(saf.sablonVerisiKur({ taks: '0,3', planNotlari: ' \n ' }).planNotlari, sabit.BOS_METIN);
  });
  test('plan künyesinde aynı planın kopyası "diğer planlar"a girmez', () => {
    const y = fikstur('sinir-kunye.json');
    const kopya = { features: [...y.features, y.features[0], { attributes: { ...y.features[2].attributes, ad: 'örnek mahalle uip değişikliği ' } }] };
    const k = saf.kunyeSec(kopya, { adaTarihleri: [Date.UTC(2025, 3, 21)] });
    assert.equal(k.ad, 'ÖRNEK İLÇE TÜM PLAN');
    assert.deepEqual(duz(k.digerPlanlar.map((p) => p.ad)), ['ÖRNEK MAHALLE UİP DEĞİŞİKLİĞİ', 'Örnek Mahallesi Islah İmar Planı']);
  });
  test('eski kayıtta sayı olarak saklanan değer Türkçe ondalıkla okunur', () => {
    const v = saf.imarNormalize({ taks: 0.35, katAdedi: 4, kisitSorgu: { durum: 'uydurma', toplam: -1 } });
    assert.equal(v.taks, '0,35');
    assert.equal(v.katAdedi, '4');
    assert.deepEqual(duz(v.kisitSorgu), { durum: '', toplam: 0, hatali: 0, bulunan: 0, listeYok: false, nokta: false });
  });
  test('şablon verisi sözleşme alanlarını taşır; boş alan "planda belirtilmemiş / plan notuna bakınız"', () => {
    const s = saf.sablonVerisiKur({ fonksiyon: 'Konut', altFonksiyon: 'Yerleşik Konut Alanı', taks: '0,35', emsal: '1,40', onBahce: '5', yanBahce: '3', plan: { olcek: '1/1000', onayTarihi: '21-04-2025', tur: 'UİP' } });
    for (const k of ['fonksiyon', 'taks', 'kaks', 'emsal', 'hmax', 'katAdedi', 'nizam', 'cekmeler', 'planTarihi', 'planOlcegi', 'planNotlari', 'kaynak']) {
      assert.equal(typeof s[k], 'string', k);
      assert.ok(s[k].length, k);
    }
    assert.equal(s.fonksiyon, 'Yerleşik Konut Alanı');
    assert.equal(s.kaks, '1,40', 'KAKS boşsa emsal yazılır');
    assert.equal(s.hmax, sabit.BOS_METIN);
    assert.equal(s.katAdedi, sabit.BOS_METIN);
    assert.equal(s.planNotlari, sabit.BOS_METIN);
    assert.equal(s.cekmeler, 'Ön bahçe 5 m, yan bahçe 3 m, arka bahçe planda belirtilmemiş', 'boş mesafe sessizce düşmez');
    assert.equal(saf.sablonVerisiKur({ taks: '0,3' }).cekmeler, sabit.BOS_METIN, 'hiç mesafe yoksa tek boş ifade');
    assert.equal(s.planTarihi, '21-04-2025');
    assert.equal(s.planTuru, 'Uygulama imar planı (UİP)');
    assert.equal(s.planIslemNo, sabit.BOS_KUNYE);
    assert.equal(s.uyari, sabit.UYARI);
    assert.match(s.kaynak, /^Uzman girişi/);
    assert.equal(saf.sablonVerisiKur({}), null);
  });
  test('rapor verisi: Word anahtarı kapalıysa gitmez; çoklu fonksiyon ve onay bilgisi taşınır', () => {
    assert.equal(saf.raporVerisiKur({ taks: '0,3', rapora: false }), null);
    const v = saf.oneriUygula({}, {
      alanlar: { fonksiyon: 'Konut', taks: '0,35' }, plan: { tur: 'UİP', olcek: '1/1000', ad: 'Örnek', digerPlanlar: [{ ad: 'Eski', onayTarihi: '01-01-2000', meclisKarar: '' }] },
      fonksiyonlar: [{ fonksiyon: 'Konut', altFonksiyon: 'Yerleşik Konut Alanı', oran: 0.6, taks: '0,35', katAdedi: '4' }, { fonksiyon: 'Ticaret + Konut', oran: 0.35, emsal: '2', hmax: '15.50' }],
      planDisiOran: 0.05, kisitlar: ['Taşkın alanı'], mahkemeUyari: true, sorguTarihi: '09-12-2026',
    });
    const r = saf.raporVerisiKur(v);
    assert.equal(r.otomatik, true);
    assert.equal(r.onaylandi, false);
    assert.equal(r.mahkemeUyari, true);
    assert.equal(r.fonksiyonlar.length, 2);
    assert.equal(r.fonksiyonlar[0].pay, '%60');
    assert.equal(r.fonksiyonlar[0].katHmax, '4 kat');
    assert.equal(r.fonksiyonlar[1].katHmax, 'Hmax 15.50 m');
    assert.equal(r.planDisi, '%5');
    assert.deepEqual(duz(r.kisitlarListe), ['Taşkın alanı']);
    assert.match(r.kaynak, /Ankara Büyükşehir Belediyesi CBS plan servisi \(sorgu tarihi 09-12-2026\), otomatik öneri; uzman onayı bekliyor/);
    const onayli = saf.raporVerisiKur({ ...v, onaylandi: true });
    assert.match(onayli.kaynak, /uzman tarafından kontrol edildi/);
  });
  test('rapor verisi: tek fonksiyon + plan adası dışı pay varsa fonksiyonun payı da taşınır', () => {
    const v = saf.oneriUygula({}, {
      alanlar: { fonksiyon: 'Konut' }, plan: { tur: 'UİP', olcek: '1/1000' },
      fonksiyonlar: [{ fonksiyon: 'Konut', oran: 0.9 }], planDisiOran: 0.1, sorguTarihi: '09-12-2026',
    });
    const r = saf.raporVerisiKur(v);
    assert.equal(r.planDisi, '%10');
    assert.equal(r.fonksiyonlar.length, 1, 'tablo yalnız "plan adası dışı" satırından ibaret kalmaz');
    assert.equal(r.fonksiyonlar[0].pay, '%90');
    const tek = saf.raporVerisiKur(saf.oneriUygula({}, { alanlar: { fonksiyon: 'Konut' }, fonksiyonlar: [{ fonksiyon: 'Konut', oran: 1 }], planDisiOran: 0 }));
    assert.equal(tek.fonksiyonlar.length, 0, 'tek fonksiyon, plan dışı pay yoksa tablo gerekmez');
  });
});

describe('uyarılar sessizce kaybolmaz (bağımsız denetim bulguları)', () => {
  const ankara = () => saf.oneriUygula({ katAdedi: '3' }, { alanlar: { taks: '0,40', kaks: '1,20' }, plan: { ad: 'A PLANI', mahkemeDurumu: 'İptal' }, kisitlar: ['Taşkın alanı'], mahkemeUyari: true, notlar: [] });
  test('yargı kaydı başka kaynaktan doldurunca kaldırılmaz, korunduğu yazılır', () => {
    const v = saf.oneriUygula(duz(ankara()), { kaynak: 'belge', kaynakAd: 'Örnek Belediyesi', alanlar: { taks: '0,30' }, plan: { ad: 'B PLANI' }, kisitlar: [], notlar: [] });
    assert.equal(v.taks, '0,30');
    assert.equal(v.mahkemeUyari, true);
    assert.equal(v.plan.mahkemeDurumu, 'İptal');
    assert.ok(v.kisitlar.includes('Taşkın alanı'));
    assert.ok(v.abbNotlari.some((n) => /önceki sorgu/i.test(n)), duz(v.abbNotlari).join('|'));
  });
  test('konum değişince Ankara değerleri ve onay kalkar; uzmanın değeri kalır, nedeni yazılır', () => {
    const v = saf.konumDegisti({ ...duz(ankara()), onaylandi: true });
    assert.deepEqual([v.taks, v.kaks, v.katAdedi, v.plan.ad, v.onaylandi, v.mahkemeUyari], ['', '', '3', '', false, false]);
    assert.ok(!v.kisitlar.includes('Taşkın alanı'));
    assert.match(v.abbNotlari[0], /konumu değiştiği için/i);
    const b = saf.oneriUygula({}, { kaynak: 'belediye', kaynakAd: 'X e-İmar', alanlar: { taks: '0,30' }, plan: {} });
    assert.equal(saf.konumDegisti(duz(b)), null, 'ada/parselle gelen belediye değeri konuma bağlı değildir');
  });
  const belge = (v, ek = {}) => duz(saf.oneriUygula(v, { kaynak: 'belge', kaynakAd: 'Örnek Belediyesi', alanlar: { taks: '0,30' }, plan: { ad: 'B PLANI' }, kisitlar: [], notlar: [], ...ek }));
  test('belediye sonucu ikinci kez gelince de yargı kaydı ve kısıt korunur', () => {
    const v = belge(belge(duz(ankara())), { alanlar: { taks: '0,35' } });
    assert.deepEqual([v.taks, v.mahkemeUyari, v.plan.mahkemeDurumu, v.kisitlar.includes('Taşkın alanı')], ['0,35', true, 'İptal', true]);
    assert.ok(v.abbNotlari.some((n) => /önceki sorgu/i.test(n)));
  });
  test('korunan kayıt eski konumundur: konum düzeltilince kalkar, belediyenin ve uzmanın yazdığı kalır', () => {
    const once = belge(duz(ankara()), { kisitlar: ['Sit alanı'] });
    once.kisitlar.push('Uzman kısıtı'); once.onaylandi = true;
    const v = duz(saf.konumDegisti(once));
    assert.deepEqual([v.taks, v.plan.ad, v.katAdedi, v.onaylandi, v.mahkemeUyari, v.plan.mahkemeDurumu], ['0,30', 'B PLANI', '3', false, false, '']);
    assert.deepEqual([...v.kisitlar].sort(), ['Sit alanı', 'Uzman kısıtı']);
    assert.ok(!v.abbNotlari.some((n) => /önceki sorgu/i.test(n)) && v.abbNotlari.some((n) => /konumu değiştiği için/i.test(n)), v.abbNotlari.join('|'));
    assert.equal(saf.konumDegisti(v), null, 'bir kez temizlenir');
  });
  test('uzmanın kaldırdığı korunmuş kısıt geri gelmez, düzelttiği yargı metni silinmez', () => {
    const a = belge(duz(ankara())); a.kisitlar = []; a.plan.mahkemeDurumu = 'Uzman: dava sürüyor';
    const b = belge(a);
    assert.deepEqual([b.kisitlar, b.plan.mahkemeDurumu], [[], 'Uzman: dava sürüyor']);
    assert.equal(duz(saf.konumDegisti(b)).plan.mahkemeDurumu, 'Uzman: dava sürüyor');
  });
  test('Ankara yeniden sorgulanınca korunan eski kayıt taşınmaz', () => {
    const v = duz(saf.oneriUygula(belge(duz(ankara())), { kaynak: 'ankara-abb', alanlar: { taks: '0,50' }, plan: {}, kisitlar: [], notlar: [] }));
    assert.deepEqual([v.taks, v.mahkemeUyari, v.plan.mahkemeDurumu, v.kisitlar], ['0,50', false, '', []]);
  });
  test('uyum uyarıları öneri notlarına da yazılır, sayfa yenilenince kaybolmaz', () => {
    const o = saf.belediyeOneriKur({ belediye: 'Örnek Belediyesi', belgeden: true, plan: {}, parcalar: [{ ad: 'Konut', taks: '0,30' }], uyarilar: [], parsel: {}, dikkat: ['sonuçtaki mahalle farklı'] }, 'x');
    assert.match(o.notlar[0], /^Kontrol edin: sonuçtaki mahalle farklı/);
  });
  test('nokta sorgusunda parselin tamamı hakkında cümle kurulmaz', () => {
    const o = saf.noktaOnerisi({ fonksiyonlar: [], kisitlar: [], notlar: ['Parselin yaklaşık %55 kadarı plan adalarının dışında kalıyor (yol, meydan vb. olabilir).', 'Başka not'], kisitSorgu: { durum: 'tamam', toplam: 5, hatali: 0, bulunan: 0 } });
    assert.ok(!o.notlar.some((n) => /%55/.test(n)));
    assert.equal(o.kisitSorgu.nokta, true);
    const v = saf.imarNormalize({ kisitSorgu: duz(o.kisitSorgu), rapora: true, taks: '0,3' });
    assert.equal(v.kisitSorgu.nokta, true);
    assert.match(saf.kisitSorguMetni(v.kisitSorgu), /işaretlenen noktada/);
    assert.match(saf.kisitRaporNotu(v.kisitSorgu), /yalnız işaretlenen nokta/);
  });
});

describe('parsel sınırı yokken Ankara sorgusu', () => {
  test('işaretlenen noktanın çevresindeki birkaç metrelik kare sorulur', () => {
    const [h] = saf.noktaKaresi({ lat: 39.9, lon: 32.85 });
    assert.ok(saf.noktaIcinde(32.85, 39.9, [h]));
    assert.ok(Math.abs(saf.halkaAlani(h.map(([x, y]) => saf.webMercator(y, x)))) < 15, 'parselin kendisi sanılmayacak kadar küçük');
    assert.equal(saf.noktaKaresi({ lat: 39.9, lon: 32.85 }).noktadan, true);
  });
  test('pay, alan ve plan dışı oran yazılmaz; yalnız nokta bilgisi olduğu söylenir', () => {
    const o = saf.noktaOnerisi({ fonksiyonlar: [{ fonksiyon: 'Konut', oran: 1, alan: 4 }], planDisiOran: 0, kisitlar: ['Parselin yaklaşık %10 kadarı plan adası dışında (yola terk)', 'Koruma kuşağı'], notlar: ['x'] });
    assert.deepEqual(duz(o.fonksiyonlar), [{ fonksiyon: 'Konut', oran: null, alan: null }]);
    assert.equal(o.planDisiOran, null);
    assert.deepEqual(duz(o.kisitlar), ['Koruma kuşağı']);
    assert.match(o.notlar[0], /yalnız işaretlenen noktanın/);
  });
});

describe('belediye sonucunu kullanıcının getirmesi (yapıştırılan metin ya da PDF)', () => {
  const METIN = `T.C. ÖRNEKKÖY BELEDİYESİ
Mer'i İmar Planı\n- (11.5.2006) : (1/1000 Ölçekli) : ÖRNEK UYGULAMA İMAR PLANI- (3.2.2001) : (1/5000 Ölçekli) : ÖRNEK NAZIM PLANI
Plan Fonksiyon\nKonut Alanı
İlçe\nÖRNEKKÖY\nTapu Mahallesi\nÖRNEKTEPE\nAda/Parsel\n101 / 7\nParsel Alanı (1)\n700,25 m²
Bina Yüksekliği\nYençok: 15 Kat\nÖn Bahçe\nmin.5m\nİnşaat Nizamı\nAYRIK\nT.A.K.S.\nmax TAKS:0.35\nK.A.K.S.\nmax KAKS:2.07
Not\n- Parselde tescilli eski eser bulunması halinde Koruma Kurulundan görüş alınacaktır.\n- Komşu parselde tescilli bina bulunduğundan Koruma Kurulu görüşü alınmadan uygulama yapılamaz.`;
  const sonuc = () => ({ ...metindenCoz(METIN), belgeden: true });
  const tapu = { ilce: 'ÖRNEKKÖY', mahalle: 'ÖRNEKTEPE', ada: '101', parsel: '7' };

  test('değerler öneri olarak yazılır; kaynak belediyenin çıktısı olarak anılır', () => {
    const o = saf.belediyeOneriKur(sonuc(), '01-01-2027', '700,25');
    assert.deepEqual([o.kaynak, o.kaynakAd], ['belge', 'Örnekköy Belediyesi']);
    const v = saf.oneriUygula({ taks: '0,30' }, o);
    assert.deepEqual([v.fonksiyon, v.taks, v.kaks, v.katAdedi, v.yapiNizami, v.onBahce], ['Konut', '0,30', '2,07', '15', 'Ayrık', '5']);
    assert.equal(v.abbFarklar.taks, '0,35', 'uzmanın değeri korunur, farklı değer gösterilir');
    assert.deepEqual([v.plan.ad, v.plan.tur, v.plan.olcek, v.plan.onayTarihi], ['ÖRNEK UYGULAMA İMAR PLANI', 'UİP', '1/1000', '11-05-2006']);
    assert.deepEqual(duz(v.plan.digerPlanlar).map((x) => x.ad), ['ÖRNEK NAZIM PLANI']);
    assert.match(saf.kaynakMetni(v), /^Örnekköy Belediyesi imar durumu çıktısı \(sorgu tarihi 01-01-2027\), otomatik öneri; uzman onayı bekliyor/);
    const tekrar = saf.imarNormalize(duz(v));
    assert.deepEqual([tekrar.kaynak, tekrar.oneriKaynak, tekrar.oneriKaynakAd], ['belge', 'belge', 'Örnekköy Belediyesi']);
  });
  test('belediye adı okunamadıysa kaynak adı uydurulmaz', () => {
    const v = saf.oneriUygula({}, saf.belediyeOneriKur({ ...sonuc(), belediye: '' }, '01-01-2027'));
    assert.match(saf.kaynakMetni(v), /^Belediyenin imar durumu çıktısı \(/);
  });
  test('kesin kısıt kısıtlara, şarta bağlı genel not notlara gider; iki meclis onayı olduğu gibi yazılır', () => {
    const o = saf.belediyeOneriKur({ ...sonuc(), plan: { ...sonuc().plan, karar: '', kararMetni: 'ABM 02.06.2010/182; BBM 15.07.2010/606' } }, 'x');
    assert.ok(o.kisitlar.some((k) => /uygulama yapılamaz/.test(k)));
    assert.ok(!o.kisitlar.some((k) => /bulunması halinde/.test(k)));
    assert.ok(o.notlar.some((k) => /bulunması halinde/.test(k)));
    assert.equal(o.plan.meclisKarar, 'ABM 02.06.2010/182; BBM 15.07.2010/606');
  });
  test('başka parselin sonucu forma yazılmaz', () => {
    const u = (b, t) => saf.belgeUyumu({ ...sonuc(), ...b }, { ...tapu, ...t });
    assert.deepEqual(duz(u({}, {})), { engel: '', uyarilar: [] });
    assert.match(u({}, { parsel: '8' }).engel, /101\/7 parseline ait.*101\/8/);
    assert.match(u({}, { ilce: 'BAŞKAKÖY' }).engel, /ÖRNEKKÖY/);
    const ada = u({ parsel: { ...sonuc().parsel, ilce: '' } }, { ilce: 'BAŞKAKÖY' });
    assert.equal(ada.engel, '', 'ilçe yazmıyorsa belediye adı tek başına engel değildir (belde belediyesi olabilir)');
    assert.match(ada.uyarilar[0], /Örnekköy Belediyesi/);
    assert.deepEqual(duz(u({ belediye: 'Yalova Belediyesi', parsel: { ...sonuc().parsel, ilce: '' } }, { il: 'YALOVA', ilce: 'MERKEZ' })), { engel: '', uyarilar: [] }, 'merkez ilçenin belediyesi il adını taşır');
    assert.equal(u({ parsel: { ...sonuc().parsel, ilce: 'YALOVA' } }, { il: 'YALOVA', ilce: 'MERKEZ' }).engel, '');
    for (const ilce of ['YALOVA MERKEZ', 'MERKEZ (YALOVA)', 'Merkez / Yalova', 'Merkez']) assert.equal(u({ parsel: { ...sonuc().parsel, ilce } }, { il: 'YALOVA', ilce: 'MERKEZ' }).engel, '', ilce);
    assert.match(u({ parsel: { ...sonuc().parsel, ilce: 'YALOVA ÇINARCIK' } }, { il: 'YALOVA', ilce: 'MERKEZ' }).engel, /ÇINARCIK/);
    assert.equal(u({ belediye: 'Örnekil İli Örnekköy Belediyesi', parsel: { ...sonuc().parsel, ilce: '' } }, {}).uyarilar.length, 0);
    assert.match(u({ parsel: { ...sonuc().parsel, mahalleler: ['YENİ'] } }, { mahalle: 'YENİCE' }).uyarilar[0], /YENİ/, 'benzer ad aynı mahalle değildir');
    assert.match(u({ parsel: { ...sonuc().parsel, mahalleler: ['UZAKTEPE'] } }, {}).uyarilar[0], /UZAKTEPE/);
    assert.match(u({ parsel: { ...sonuc().parsel, ada: '', parsel: '' } }, {}).uyarilar[0], /ada ve parsel okunamadı/);
    assert.equal(u({ parsel: { ...sonuc().parsel, mahalleler: ['Örnektepe Mah.'] } }, {}).uyarilar.length, 0);
    assert.equal(u({ belediye: 'Örnekil Büyükşehir Belediyesi', parsel: { ...sonuc().parsel, ilce: '' } }, {}).engel, '', 'büyükşehir adı ilçeyle karşılaştırılmaz');
  });
  test('otomatik sorgusu olmayan ilçede alan açık, olanda kapalı gelir; belgenin cihazda okunduğu yazar', () => {
    const ciz = (ilIlce) => kayitlar[0].html({ id: 'y-' + ilIlce, veri: { tapuKayit: { ilIlce, mahalleKoy: 'X', adaParsel: '101/7' } } });
    const osmangazi = ciz('BURSA/OSMANGAZİ');
    assert.match(osmangazi, /<details class="imar-belge" open>/);
    assert.match(osmangazi, /data-imar-belge-metin/);
    assert.match(osmangazi, /data-imar-eylem="belge-pdf"/);
    assert.match(osmangazi, /sunucuya gönderilmez/);
    assert.match(ciz('BURSA/İNEGÖL'), /<details class="imar-belge">/);
  });
});

describe('belediye e-İmar kaynağı (İnegöl)', () => {
  // src/imar-belediye.js çıktısının biçimi; değerler uydurma
  const yanit = {
    belediye: 'İnegöl Belediyesi', belgeUrl: 'https://eimar.inegol.bel.tr/ImarBelgesi?id=1', planNotuUrl: 'https://eimar.inegol.bel.tr/Uploads/PlanNotlar/ORNEK.pdf',
    plan: { ad: 'ÖRNEK REVİZYON UYGULAMA İMAR PLANI', olcek: '1/1000', onayTarihi: '15-08-2024', karar: '404' },
    parcalar: [
      { ad: 'TİCARET ALANI', oran: 0.6005, alan: 600.5, taks: '', kaks: '', katAdedi: '4', hmax: '', yapiNizami: 'Bitişik', onBahce: '', yanBahce: '', arkaBahce: '' },
      { ad: 'YERLEŞİK KONUT ALANI', oran: 0.33, alan: 330, taks: '0,40', kaks: '0,80', katAdedi: '2', hmax: '6,50', yapiNizami: 'Ayrık', onBahce: '5', yanBahce: '3', arkaBahce: '' },
    ],
    uyarilar: ['1,95 m² kadar kamuya terki bulunmakta olup, detay için Harita Birimi ile iletişime geçiniz.', 'Ön bahçe ve yan bahçe mesafeleri resmi imar durumunda belirlenecektir.'], afetDurumu: 'Önlemli Alan',
    parsel: { adaParsel: '101/7', mahalle: 'ÖRNEK', alan: 1000, pafta: 'X' }, geometri: null,
  };
  const oneri = saf.belediyeOneriKur(yanit, '01-01-2027');

  test('en büyük paylı fonksiyon forma, hepsi paylarıyla tabloya gider', () => {
    assert.equal(oneri.kaynak, 'belediye');
    assert.equal(oneri.kaynakAd, 'İnegöl Belediyesi e-İmar');
    assert.equal(oneri.sorguTarihi, '01-01-2027');
    assert.deepEqual(duz(oneri.alanlar), { fonksiyon: 'Ticaret', altFonksiyon: 'Ticaret Alanı', katAdedi: '4', yapiNizami: 'Bitişik' });
    assert.equal(oneri.fonksiyonlar.length, 2);
    assert.equal(oneri.fonksiyonlar[1].taks, '0,40');
    assert.equal(oneri.fonksiyonlar[1].fonksiyon, 'Konut');
    yakin(oneri.planDisiOran, 0.0695, 0.0001, 'plan dışı pay');
  });
  test('plan künyesi: 1/1000 ölçek uygulama imar planıdır, karar numarası yazılır', () => {
    assert.equal(oneri.plan.tur, 'UİP');
    assert.equal(oneri.plan.olcek, '1/1000');
    assert.equal(oneri.plan.onayTarihi, '15-08-2024');
    assert.equal(oneri.plan.meclisKarar, '404 sayılı karar');
    assert.equal(saf.belediyeOneriKur({ ...yanit, plan: { ...yanit.plan, olcek: '1/5000', karar: '' } }, 'x').plan.tur, 'NİP');
    assert.equal(saf.belediyeOneriKur({ ...yanit, plan: { ...yanit.plan, olcek: '', karar: '' } }, 'x').plan.tur, '');
  });
  test('terk uyarısı, afet durumu ve plan dışı pay kısıt olarak önerilir', () => {
    assert.ok(oneri.kisitlar.some((k) => k.startsWith('1,95 m² kadar kamuya terki')));
    assert.ok(oneri.kisitlar.includes('Afet durumu: Önlemli Alan'));
    assert.ok(oneri.kisitlar.some((k) => k.includes('plan adası dışında')));
    assert.ok(oneri.notlar.some((n) => n.includes('2 farklı plan fonksiyonuna')));
  });
  test('kısıt olmayan bilgi kısıt listesine değil nota yazılır', () => {
    const bahce = 'Ön bahçe ve yan bahçe mesafeleri resmi imar durumunda belirlenecektir.';
    assert.ok(!oneri.kisitlar.includes(bahce));
    assert.ok(oneri.notlar.includes(bahce));
    const kirsal = saf.belediyeOneriKur({ ...yanit, afetDurumu: 'Kırsal Alan' }, 'x');
    assert.ok(!kirsal.kisitlar.some((k) => k.includes('Kırsal')));
    assert.ok(kirsal.notlar.includes('Belediye sayfasındaki afet durumu: Kırsal Alan.'));
  });
  test('belediyedeki parsel alanı belgedeki yüzölçümden farklıysa uyarır', () => {
    const not = (belge) => saf.belediyeOneriKur(yanit, 'x', belge).notlar.find((n) => /yüzölçüm/.test(n));
    assert.match(not('1250.00'), /1\.000 m².*1\.250 m²/);
    assert.equal(not('1000.00'), undefined);
    assert.equal(not('1004,5'), undefined, 'yüzde 1 altı fark ölçüm farkıdır');
    assert.equal(not(''), undefined);
    assert.equal(saf.belediyeOneriKur({ ...yanit, parsel: {} }, 'x', '1250').notlar.find((n) => /yüzölçüm/.test(n)), undefined);
  });
  test('aynı alana iki kullanım adı verilmişse paylar toplanıp yanıltmaz, not düşülür', () => {
    const p = yanit.parcalar[0];
    const o = saf.belediyeOneriKur({ ...yanit, parcalar: [{ ...p, ad: 'YÖNETİM MERKEZLERİ', oran: 0.98 }, { ...p, ad: 'Belediye Hizmet Alanı', oran: 0.98 }] }, 'x');
    assert.ok(o.notlar.some((n) => /aynı alan için birden çok kullanım/.test(n)));
    assert.equal(o.planDisiOran, null, 'paylar örtüşüyorsa plan dışı pay hesaplanamaz');
  });
  test('boş gelen koşullar "serbest" ya da "yok" sayılmaz; kontrol notu düşülür', () => {
    assert.ok(oneri.notlar.some((n) => /TAKS, KAKS/.test(n) && /plan notlarından/.test(n)), duz(oneri.notlar).join(' | '));
    const dolu = saf.belediyeOneriKur({ ...yanit, parcalar: [{ ...yanit.parcalar[1], oran: 1 }] }, 'x');
    assert.ok(!dolu.notlar.some((n) => /TAKS, KAKS/.test(n)));
  });
  test('forma belediye kaynağıyla yazılır; rapor kaynağı belediyeyi söyler', () => {
    const v = saf.oneriUygula({}, oneri);
    assert.equal(v.katAdedi, '4');
    assert.equal(v.alanKaynak.katAdedi, 'belediye');
    assert.equal(v.alanKaynak.kisitlar, 'belediye');
    assert.equal(v.kaynak, 'belediye');
    assert.match(saf.kaynakMetni(v), /^İnegöl Belediyesi e-İmar sayfası \(sorgu tarihi 01-01-2027\), otomatik öneri; uzman onayı bekliyor/);
    assert.equal(saf.raporVerisiKur(v).otomatik, true);
    assert.match(saf.sablonVerisiKur({ ...duz(v), onaylandi: true }).kaynak, /uzman tarafından kontrol edildi/);
    assert.deepEqual(duz(v.oneriBaglantilar).map((b) => b.url), [yanit.belgeUrl, yanit.planNotuUrl]);
  });
  test('kaydedilip yeniden okununca kaynak, ad ve bağlantılar korunur', () => {
    const v = saf.imarNormalize(duz(saf.oneriUygula({}, oneri)));
    assert.equal(v.oneriKaynak, 'belediye');
    assert.equal(v.oneriKaynakAd, 'İnegöl Belediyesi e-İmar');
    assert.equal(v.oneriBaglantilar.length, 2);
    const kotu = saf.imarNormalize({ oneriBaglantilar: [{ ad: 'x', url: 'javascript:alert(1)' }, { ad: 'y', url: 'https://ornek.com/a' }, { ad: 'z', url: 'https://eimar.inegol.bel.tr.ornek.com/' }, null], alanKaynak: { taks: 'uydurma', kaks: 'belediye' } });
    assert.deepEqual(duz(kotu.oneriBaglantilar), []);
    assert.deepEqual(duz(kotu.alanKaynak), { kaks: 'belediye' });
  });
  test('kaynak değişince eski otomatik değerler kalkar, uzmanınki kalır; farklar yeni kaynağındır', () => {
    const ankara = saf.oneriUygula({ taks: '0,30' }, { alanlar: { kaks: '1,5', katAdedi: '5' }, plan: { ad: 'ESKİ' }, kisitlar: ['Eski kısıt'] });
    assert.equal(ankara.alanKaynak.kaks, 'ankara-abb');
    const v = saf.oneriUygula(duz(ankara), { ...oneri, alanlar: { ...oneri.alanlar, taks: '0,40' } });
    assert.equal(v.kaks, '', 'önceki kaynağın değeri yeni kaynağınmış gibi kalmamalı');
    assert.equal(v.katAdedi, '4');
    assert.equal(v.taks, '0,30');
    assert.equal(v.abbFarklar.taks, '0,40');
    assert.ok(v.kisitlar.includes('Eski kısıt'), 'kısıt parselin gerçeğidir, kaynak değişince kaybolmaz');
    assert.ok(!v.abbKisitlar.includes('Eski kısıt'));
    assert.equal(v.oneriKaynak, 'belediye');
  });
  test('kaynak adı olmayan eski kayıtlar Ankara olarak okunur', () => {
    const v = saf.imarNormalize({ kaks: '1,5', alanKaynak: { kaks: 'ankara-abb' }, abbNotlari: ['n'] });
    assert.equal(v.oneriKaynak, 'ankara-abb');
    assert.match(saf.kaynakMetni(v), /^Ankara Büyükşehir Belediyesi CBS plan servisi/);
    assert.equal(saf.imarNormalize({}).oneriKaynak, '');
  });
  test('bölümde İnegöl için belediye düğmesi, diğer Bursa ilçesinde açıklama görünür', () => {
    const ciz = (ilIlce, ek) => kayitlar[0].html({ id: 'b-' + ilIlce, veri: { tapuKayit: { ilIlce, mahalleKoy: 'CUMA', adaParsel: '101/7' } }, ...ek });
    const inegol = ciz('BURSA/İNEGÖL');
    assert.match(inegol, /id="imar-doldur"[^>]*data-imar-eylem="doldur"/);
    assert.match(inegol, /İnegöl Belediyesi e-İmar’dan doldur/);
    assert.match(inegol, /belediyeye yalnız ada ve parsel gider/i);
    assert.match(ciz('BURSA/NİLÜFER'), /şu ilçelerde var: İnegöl, İznik, Esenyurt, Kınık, Derince/);
    assert.doesNotMatch(ciz('BURSA/OSMANGAZİ'), /id="imar-doldur"/);
    assert.match(ciz('ANKARA/ÇANKAYA'), /Ankara BB planlarından doldur/);
    // Ada/parsel okunamadıysa düğme kapalıdır ve nedeni yazar
    const eksik = kayitlar[0].html({ id: 'b-eksik', veri: { tapuKayit: { ilIlce: 'BURSA/İNEGÖL', mahalleKoy: '', adaParsel: '101/7' } } });
    assert.match(eksik, /id="imar-doldur"[^>]* disabled/);
    assert.match(eksik, /mahalle, ada ya da parsel okunamadı/i);
  });
  test('doldurulmuş formda rozet, fark ve kısıt başlığı belediyeyi gösterir; "Ankara" geçmez', () => {
    const v = saf.oneriUygula({ hmax: '9' }, { ...oneri, alanlar: { ...oneri.alanlar, hmax: '6,50' } });
    const h = kayitlar[0].html({ id: 'b-dolu', veri: { tapuKayit: { ilIlce: 'BURSA/İNEGÖL', mahalleKoy: 'CUMA', adaParsel: '101/7' } }, ekler: { imar: duz(v) } });
    assert.match(h, /alan İnegöl Belediyesi e-İmar sayfasından dolduruldu/);
    assert.match(h, /İnegöl Belediyesi e-İmar: <span class="veri">6,50/);
    assert.match(h, /href="https:\/\/eimar\.inegol\.bel\.tr\/ImarBelgesi\?id=1"/);
    assert.doesNotMatch(h, /Ankara/);
  });
  test('Ankara önerisinin metni değişmedi', () => {
    const v = saf.oneriUygula({}, { alanlar: { kaks: '1,5' }, plan: {}, sorguTarihi: '01-01-2027' });
    const h = kayitlar[0].html({ id: 'a-dolu', veri: { tapuKayit: { ilIlce: 'ANKARA/ÇANKAYA', adaParsel: '1/2' } }, ekler: { imar: duz(v) } });
    assert.match(h, /1 alan Ankara Büyükşehir Belediyesi plan servisinden dolduruldu/);
  });
  test('istemcideki belediye listesi sunucudakiyle aynıdır', async () => {
    const { BELEDIYELER } = await import('../src/imar-belediye.js');
    assert.deepEqual(duz(sabit.BELEDIYE_SERVIS), Object.fromEntries(Object.entries(BELEDIYELER).map(([k, b]) => [k, b.ad])));
    // Otomatik doldurulan her belediyenin kendi sayfasına da bağlantı verilir; gizlilik sayfası hepsini adıyla sayar
    const gizlilik = fs.readFileSync(path.join(KOK, 'public', 'gizlilik.html'), 'utf8');
    for (const [k, b] of Object.entries(BELEDIYELER)) {
      assert.equal((sabit.BELEDIYE_ILCE[k] || [])[1], b.kok + '/', k);
      assert.ok(gizlilik.includes(new URL(b.kok).hostname), `gizlilik sayfasında ${b.ad} yok`);
    }
  });
});

describe('derin bağlantılar', () => {
  const bul = (liste, tur) => liste.find((b) => b.tur === tur);
  test('mahalle kimliği varsa TKGM idari ve e-Plan parametreli bağlantı', () => {
    const l = saf.derinBaglantilar({ il: 'ANKARA', ilce: 'ETİMESGUT', mahalleId: 98765, ada: '101', parsel: '7', lat: 39.9, lon: 32.85 });
    assert.equal(bul(l, 'tkgm').url, 'https://parselsorgu.tkgm.gov.tr/#ara/idari/98765/101/7');
    assert.equal(bul(l, 'eplan').url, 'https://e-plan.gov.tr/imar');
    assert.equal(bul(l, 'eplan-parsel').url, 'https://e-plan.gov.tr/e-plan/html/imarDurumu.html?mahalle=98765&ada=101&parsel=7');
    assert.match(bul(l, 'eplan-parsel').not, /doğrulanamadı/);
    assert.equal(bul(l, 'eplan-aski').url, 'https://e-plan.gov.tr/e-plan/html/acikPlanlar.html?filter=aski');
    assert.equal(bul(l, 'belediye').url, 'https://eimar.ankara.bel.tr/');
    assert.equal(bul(l, 'edevlet'), undefined, 'Etimesgut e-Devlet listesinde yok');
  });
  test('mahalle kimliği yoksa koordinatlı, o da yoksa yalın TKGM bağlantısı; e-Plan parametresiz', () => {
    const k = saf.derinBaglantilar({ il: 'İZMİR', ilce: 'KARABURUN', ada: '1', parsel: '2', lat: 38.48, lon: 26.41 });
    assert.equal(bul(k, 'tkgm').url, 'https://parselsorgu.tkgm.gov.tr/#ara/cografi/38.48/26.41');
    assert.equal(bul(k, 'eplan-parsel'), undefined);
    assert.equal(bul(k, 'belediye').url, 'https://kentrehberi.izmir.bel.tr/izmirkentrehberi');
    const y = saf.derinBaglantilar({ il: 'BİLİNMEYEN', ada: '1', parsel: '2', mahalleId: 'x1' });
    assert.equal(bul(y, 'tkgm').url, 'https://parselsorgu.tkgm.gov.tr/');
    assert.equal(bul(y, 'belediye'), undefined);
    assert.equal(saf.derinBaglantilar({ lat: 999, lon: 0 }).find((b) => b.tur === 'tkgm').url, 'https://parselsorgu.tkgm.gov.tr/');
    assert.ok(saf.derinBaglantilar().length >= 3, 'girdisiz çağrı da çalışmalı');
  });
  test('e-Devlet belediye hizmeti il/ilçe yazımından bağımsız bulunur', () => {
    for (const [il, ilce] of [['ANKARA', 'ÇANKAYA'], ['Ankara', 'Cankaya'], ['ankara', 'çankaya']]) {
      assert.equal(bul(saf.belediyeBaglantilari(il, ilce), 'edevlet').url, 'https://www.turkiye.gov.tr/cankaya-belediyesi-imar-durum-sorgulama');
    }
    assert.equal(bul(saf.belediyeBaglantilari('İSTANBUL', 'PENDİK'), 'edevlet').url, 'https://www.turkiye.gov.tr/pendik-belediyesi-imar-sorgulama');
    assert.equal(bul(saf.belediyeBaglantilari('TRABZON', 'ORTAHİSAR'), 'edevlet').url, 'https://www.turkiye.gov.tr/trabzon-ortahisar-belediyesi-imar-durum-sorgulama');
    assert.equal(Object.keys(sabit.EDEVLET_IMAR).length, 24);
    for (const [, [, yol]] of Object.entries(sabit.EDEVLET_IMAR)) assert.match(yol, /^[a-z0-9-]+$/);
  });
  test('Bursa: ilçe belediyesinin imar sayfası önde gelir, düğmenin adı tarif edilir', () => {
    const ilceler = ['OSMANGAZİ', 'NİLÜFER', 'YILDIRIM', 'İNEGÖL', 'GEMLİK', 'MUDANYA', 'GÜRSU', 'KESTEL', 'KARACABEY', 'ORHANGAZİ', 'İZNİK', 'YENİŞEHİR', 'MUSTAFAKEMALPAŞA'];
    for (const ilce of ilceler) {
      const l = saf.belediyeBaglantilari('BURSA', ilce);
      assert.equal(l[0].tur, 'belediye', ilce);
      assert.match(l[0].ad, /Belediyesi/, ilce);
      assert.match(l[0].url, /\.bel\.tr/, ilce);
    }
    assert.match(saf.belediyeBaglantilari('BURSA', 'OSMANGAZİ')[0].not, /“İmar Durumu Sorgu”/);
    assert.equal(saf.belediyeBaglantilari('BURSA', 'İNEGÖL')[0].url, 'https://eimar.inegol.bel.tr/');
  });
  test('üçüncü taraf bağlantısını yasaklayan Netcad e-imar adreslerine doğrudan gidilmez', () => {
    const hepsi = [...Object.values(sabit.BELEDIYE_IL).flat(), ...Object.values(sabit.BELEDIYE_ILCE).map(([, url]) => ({ url }))];
    for (const b of hepsi) assert.doesNotMatch(b.url, /imardurumu|keos\./i, b.url);
  });
  test('kataloktaki tüm adresler https', () => {
    for (const liste of Object.values(sabit.BELEDIYE_IL)) for (const b of liste) assert.match(b.url, /^https:\/\//);
  });
});

describe('Word eki', () => {
  test('rapor imar bölümünü künye, koşullar, notlar, kısıtlar, uyarı ve kaynakla üretir', async () => {
    const { olusturRapor } = await import('../src/rapor.js');
    const v = saf.oneriUygula({ planNotlari: 'Madde 1: Bodrum katlar iskân edilemez.\nMadde 2: Çatı arası bağımsız bölüm olamaz.' }, {
      alanlar: { fonksiyon: 'Konut', altFonksiyon: 'Yerleşik Konut Alanı', taks: '0,35', katAdedi: '4', yapiNizami: 'Ayrık', onBahce: '5', yanBahce: '3' },
      plan: { tur: 'UİP', olcek: '1/1000', ad: 'ÖRNEK İLÇE TÜM PLAN', onayTarihi: '21-04-2025', digerPlanlar: [{ ad: 'ÖRNEK UİP DEĞİŞİKLİĞİ', onayTarihi: '10-09-2021', meclisKarar: '' }] },
      fonksiyonlar: [{ fonksiyon: 'Konut', oran: 0.6 }, { fonksiyon: 'Ticaret', oran: 0.4 }],
      kisitlar: ['Taşkına Maruz Alan (NİP 1/5000)'], mahkemeUyari: false, sorguTarihi: '09-12-2026',
    });
    const buf = await olusturRapor({ dosyaAdi: 'deneme.pdf', raporMetni: '', tapuKayit: {}, mulkiyet: [], bolumler: {}, ekler: { imar: saf.raporVerisiKur(v) } });
    const xml = new PizZip(buf).file('word/document.xml').asText();
    const metin = xml.replace(/<[^>]+>/g, '');
    for (const parca of ['İMAR DURUMU', 'Plan Künyesi', 'ÖRNEK İLÇE TÜM PLAN', '21-04-2025', 'Yapılaşma Koşulları', 'Yerleşik Konut Alanı',
      'Ön bahçe 5 m, yan bahçe 3 m', 'Plan Notları', 'Madde 2: Çatı arası', 'Kısıtlar', 'Taşkına Maruz Alan', 'Parsel birden çok plan fonksiyonuna',
      sabit.UYARI, 'Kaynak: Ankara Büyükşehir Belediyesi CBS plan servisi', 'uzman tarafından henüz onaylanmamıştır', sabit.BOS_METIN]) {
      assert.ok(metin.includes(parca), `Word metninde yok: ${parca}`);
    }
    // "Doldurulacaktır" yer tutucusu imar bölümünde görünmemeli (eklenti içerik verdi)
    const imarBolumu = metin.slice(metin.indexOf('İMAR DURUMU'), metin.indexOf('DEĞERLEMEYİ ETKİLEYEN'));
    assert.ok(!imarBolumu.includes('Uzman tarafından doldurulacaktır'));
    // Her plan notu maddesi ayrı paragraf; tekrar eden satır da kalır
    const paragraflar = xml.split('</w:p>').map((p) => p.replace(/<[^>]+>/g, ''));
    assert.ok(paragraflar.includes('Madde 1: Bodrum katlar iskân edilemez.'), 'madde 1 kendi paragrafında değil');
    assert.ok(paragraflar.includes('Madde 2: Çatı arası bağımsız bölüm olamaz.'), 'madde 2 kendi paragrafında değil');
    // Kısıt sorgusu tamamlandıysa kısıt uyarısı yok
    assert.ok(!imarBolumu.includes('sorgulanamamıştır'));
  });
  test('kısıt sorgusu eksikse Word’de Kısıtlar altında uyarı yer alır; tekrar eden not satırları kalır', async () => {
    const { olusturRapor } = await import('../src/rapor.js');
    const v = saf.oneriUygula({ planNotlari: '-\nA maddesi\n-' }, { alanlar: { fonksiyon: 'Konut' }, plan: { tur: 'UİP' }, kisitSorgu: { durum: 'kismi', toplam: 25, hatali: 3, bulunan: 0 }, sorguTarihi: '09-12-2026' });
    const buf = await olusturRapor({ dosyaAdi: 'deneme.pdf', raporMetni: '', tapuKayit: {}, mulkiyet: [], bolumler: {}, ekler: { imar: saf.raporVerisiKur(v) } });
    const xml = new PizZip(buf).file('word/document.xml').asText();
    const paragraflar = xml.split('</w:p>').map((p) => p.replace(/<[^>]+>/g, ''));
    assert.ok(paragraflar.includes('Ankara BB 25 kısıt katmanından 3 tanesi sorgulanamamıştır; plan kısıtları e-Plan ya da ilgili belediyeden teyit edilmelidir.'));
    const notlar = paragraflar.slice(paragraflar.indexOf('Plan Notları') + 1, paragraflar.indexOf('Kısıtlar'));
    assert.deepEqual(notlar, ['-', 'A maddesi', '-'], 'her not satırı ayrı paragraf, tekrar eden satır da yazılmalı');
  });
  test('Word eki bozuk/kötü niyetli veride çökmez, denetim karakterlerini atar', async () => {
    const ek = (await import('../src/rapor-ekleri/imar.js')).default;
    assert.equal(ek.konum, 'bolum:imar');
    const sahteY = {
      docx: await import('docx'), FONT: 'Calibri', KENARLAR: {},
      p: (t) => ({ t }), kvTable: (r) => ({ r }),
    };
    assert.deepEqual(ek.kur(null, sahteY), []);
    assert.deepEqual(ek.kur([1, 2], sahteY), []);
    const cikti = ek.kur({ planAdi: 'A\u0001B\u0007C', fonksiyonlar: 'x', kisitlarListe: [{ a: 1 }, 'K\u0000'], digerPlanlar: [null, { ad: 5 }] }, sahteY);
    const tablo = cikti.find((x) => x.r);
    assert.equal(tablo.r.find(([k]) => k === 'Plan Adı')[1], 'ABC');
    assert.ok(cikti.some((x) => x.t === 'Bu bilgiler bilgi amaçlıdır; resmî imar durumu belgesi ilgili belediyeden alınmalıdır.'));
  });
});

// --- İsteğe bağlı ağ testi: gerçek ABB ve TKGM servisleri (IMAR_AG_TESTI=1) ---
const AG = process.env.IMAR_AG_TESTI === '1';
describe('ağ (isteğe bağlı)', { skip: !AG && 'IMAR_AG_TESTI=1 ile çalışır' }, () => {
  const ABB = sabit.ABB;
  const jsonAl = async (url, init) => {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    assert.ok(r.ok, `${url} → ${r.status}`);
    return r.json();
  };
  test('ABB meta verisinden sözlük kurulur ve Çankaya örnek alanında UİP adası bulunur', async () => {
    const meta = await jsonAl(ABB + sabit.KATMAN.uipAda.yol + '?f=json');
    const s = saf.sozlukKur(meta);
    assert.ok(Object.keys(s.tur).length >= 5, 'kullanım türleri gelmedi');
    assert.ok(Object.keys(s.nizam).length >= 5, 'nizam listesi gelmedi');
    // Araştırmadaki örnek nokta çevresinde ~70 m'lik sentetik kare (bir parsel değil)
    const [x, y, d] = [32.8530, 39.9035, 0.0004];
    const halkalar = saf.esriHalkalar({ type: 'Polygon', coordinates: [[[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d], [x - d, y - d]]] });
    const sorgu = async (yol, secenek) => {
      const j = await jsonAl(ABB + yol + '/query', { method: 'POST', body: saf.abbSorguGovdesi(secenek) });
      assert.ok(!j.error, `${yol}: ${JSON.stringify(j.error)}`);
      return j;
    };
    const o = await saf.ankaraSorgula({ halkalar, sozluk: { uip: s, kisitKatmanlari: [] }, sorgu, sorguTarihi: saf.bugunGAY() });
    assert.ok(o, 'öneri gelmedi');
    assert.equal(o.kaynak, 'ankara-abb');
    assert.ok(o.fonksiyonlar.length >= 1);
    assert.ok(o.alanlar.fonksiyon, 'fonksiyon boş');
  });
  test('TKGM koordinat servisi mahalle kimliği döndürür (CORS açık)', async () => {
    const r = await fetch(`${sabit.TKGM_KOORDINAT}39.9035/32.8530/`, { headers: { Origin: 'https://takbisci.com.tr' }, signal: AbortSignal.timeout(15000) });
    assert.ok(r.ok);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    const j = await r.json();
    assert.ok(Number.isInteger(j.properties.mahalleId));
  });
});
