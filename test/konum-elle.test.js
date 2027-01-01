// Parsel konumunu kullanıcının getirmesi (public/js/konum.js): koordinat, harita bağlantısı, GeoJSON ve KML.
// Parseller uydurma; kare biçimli alanlar Türkiye içinde boş noktalardır.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, setTimeout, clearTimeout, URLSearchParams, URL };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(KOK, 'public', 'js', 'konum.js'), 'utf8'), ctx, { filename: 'konum.js' });
const K = ctx.TakbisKonum;
const duz = (x) => JSON.parse(JSON.stringify(x));
const ANA = fs.readFileSync(path.join(KOK, 'public', 'index.html'), 'utf8');

describe('koordinat ve harita bağlantısı', () => {
  const iyi = { lat: 40.188889, lon: 29.061111 };
  test('ondalık, virgüllü, derece-dakika-saniye ve Türkçe yön harfleri okunur', () => {
    for (const x of ['40.188889, 29.061111', '40.188889 29.061111', '40,188889 29,061111', '40,188889; 29,061111', '(40.188889, 29.061111)', '40°11\'20"N 29°03\'40"E', '40°11′20″ K 29°3′40″ D', 'Enlem: 40.188889 Boylam: 29.061111'])
      assert.deepEqual(duz(K.koordinatCoz(x)), iyi, x);
  });
  test('boylam önce yazılmışsa yer değiştirir', () => assert.deepEqual(duz(K.koordinatCoz('29.061111, 40.188889')), iyi));
  test('Google Haritalar bağlantısında işaretli yer, yoksa ekran ortası alınır', () => {
    assert.deepEqual(duz(K.koordinatCoz('https://www.google.com/maps/place/X/@40.1,29.0,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d40.188889!4d29.061111!16s')), iyi);
    assert.deepEqual(duz(K.koordinatCoz('https://www.google.com/maps/@40.188889,29.061111,18z')), iyi);
    assert.deepEqual(duz(K.koordinatCoz('https://maps.google.com/?q=40.188889,29.061111')), iyi);
    assert.deepEqual(duz(K.koordinatCoz('https://www.google.com/maps/search/?api=1&query=40.188889%2C29.061111')), iyi);
  });
  test('Türkiye dışı, eksik ya da çözülemeyen girdi alınmaz', () => {
    for (const x of ['', 'merhaba', '40.1', '48.85, 2.35', '400000 4500000', 'https://maps.app.goo.gl/abc']) assert.equal(K.koordinatCoz(x), null, x);
  });
});

describe('parsel dosyası', () => {
  const kare = (x, y, d = 0.001) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
  const gj = (ozellik, koordinat = [kare(29.06, 40.18)], tip = 'Polygon') => JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: ozellik, geometry: { type: tip, coordinates: koordinat } }] });
  test('GeoJSON: sınır, merkez ve parsel bilgileri okunur', () => {
    const p = K.parselDosyasiCoz('parsel.geojson', gj({ AdaNo: '101', ParselNo: '7', Alan: '700,25', Mevkii: 'ÖRNEK', Nitelik: 'Arsa', Pafta: 'H21C', Il: 'Bursa', Ilce: 'Osmangazi', Mahalle: 'Örnektepe' }));
    assert.deepEqual([p.ada, p.parsel, p.alan, p.nitelik, p.pafta, p.mevkii], ['101', '7', '700,25', 'Arsa', 'H21C', 'ÖRNEK']);
    assert.deepEqual(duz(p.merkez), { lat: 40.1805, lon: 29.0605 });
    assert.equal(p.geometry.type, 'Polygon');
    assert.equal(p.geometry.coordinates[0].length, 5);
  });
  test('alan yazmıyorsa sınırdan hesaplanır ve yaklaşık olduğu belirtilir', () => {
    const p = K.parselDosyasiCoz('a.json', gj({}));
    assert.ok(Math.abs(p.hesapAlani - 9447) < 60, String(p.hesapAlani));
    assert.equal(p.alan, '');
  });
  test('çok parçalı ve girintili parselde merkez parselin içine düşer', () => {
    const L = [[29, 40], [29.004, 40], [29.004, 40.001], [29.001, 40.001], [29.001, 40.004], [29, 40.004], [29, 40]];
    const p = K.parselDosyasiCoz('l.geojson', gj({}, [[kare(29.1, 40.1, 0.0001)], [L]], 'MultiPolygon'));
    assert.ok(K.icindeMi(p.merkez.lon, p.merkez.lat, [L]), JSON.stringify(p.merkez));
  });
  test('birden çok parsel varsa belgedeki ada/parsele uyanı seçilir', () => {
    const d = JSON.stringify({ type: 'FeatureCollection', features: [[1, 29.06], [7, 29.08]].map(([n, x]) => ({ type: 'Feature', properties: { ada: 101, parsel: n }, geometry: { type: 'Polygon', coordinates: [kare(x, 40.18)] } })) });
    assert.equal(K.parselDosyasiCoz('x.json', d, { ada: '101', parsel: '7' }).merkez.lon, 29.0805);
  });
  test('hazır sınırdan (belediye sonucu) merkez ve alan çıkar; bozuk sınır yok sayılır', () => {
    const k = K.sinirdanKonum({ type: 'Polygon', coordinates: [kare(29.06, 40.18)] });
    assert.deepEqual(duz(k.merkez), { lat: 40.1805, lon: 29.0605 });
    assert.ok(k.hesapAlani > 9000 && k.geometry.type === 'Polygon');
    for (const g of [null, {}, { type: 'Point', coordinates: [29, 40] }, { type: 'Polygon', coordinates: [[[400000, 4500000], [400001, 4500000], [400001, 4500001]]] }]) assert.equal(K.sinirdanKonum(g), null);
  });
  test('KML: sınır ve alan adları okunur', () => {
    const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>101/7</name><ExtendedData><Data name="Ada"><value>101</value></Data><Data name="Parsel"><value>7</value></Data><SchemaData><SimpleData name="Alan">700.25</SimpleData></SchemaData></ExtendedData>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>29.06,40.18,0 29.061,40.18,0 29.061,40.181,0 29.06,40.181,0 29.06,40.18,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
    const p = K.parselDosyasiCoz('parsel.kml', kml);
    assert.deepEqual([p.ada, p.parsel, p.alan], ['101', '7', '700.25']);
    assert.deepEqual(duz(p.merkez), { lat: 40.1805, lon: 29.0605 });
  });
  test('okunamayan dosyada ne yapılacağı söylenir', () => {
    assert.throws(() => K.parselDosyasiCoz('parsel.dxf', '0\nSECTION'), /GeoJSON ya da KML/);
    assert.throws(() => K.parselDosyasiCoz('parsel.kmz', 'PK\u0003\u0004'), /GeoJSON ya da KML/);
    assert.throws(() => K.parselDosyasiCoz('a.geojson', '{bozuk'), /okunamadı/);
    assert.throws(() => K.parselDosyasiCoz('a.geojson', gj({}, [[29, 40]], 'Point')), /parsel sınırı yok/);
    assert.throws(() => K.parselDosyasiCoz('a.geojson', gj({}, [[[400000, 4500000], [400010, 4500000], [400010, 4500010], [400000, 4500000]]])), /WGS84/);
  });
});

describe('yanlış yerin verisi kalmasın (bağımsız denetim bulguları)', () => {
  const kare = (x, y, d = 0.001) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
  test('konum değişince ona bağlı adres kodu ve çevre silinir, belge verisi kalır', () => {
    const item = { uavt: '1', uavtSecili: {}, uavtAdres: 'A', uavtListe: [1], uavtHata: 'x', cevre: [1], veri: { a: 1 }, bolumler: { bolge: 'x' } };
    K.konumaBagliSil(item);
    assert.deepEqual(item, { veri: { a: 1 }, bolumler: { bolge: 'x' } });
    for (const f of ['konumVer', 'konumSil']) assert.match(ANA.slice(ANA.indexOf(`function ${f}(`), ANA.indexOf(`function ${f}(`) + 420), /konumaBagliSil\(item\)/, f);
  });
  test('dosyanın ili ya da ilçesi farklıysa reddedilir; mahalle farkı ve eksik numara söylenir', () => {
    const belge = { il: 'ANKARA', ilce: 'ÇANKAYA', mahalle: 'KIZILAY Mah.', ada: '101', parsel: '7' };
    const d = { ada: '101', parsel: '7', il: 'Ankara', ilce: 'Çankaya', mahalle: 'Kızılay' };
    assert.equal(K.dosyaUyumu(d, belge), '');
    assert.match(K.dosyaUyumu({ ...d, ilce: 'Yenimahalle' }, belge), /Yenimahalle/);
    assert.match(K.dosyaUyumu({ ...d, il: 'Bursa' }, belge), /Bursa/);
    assert.equal(K.dosyaUyumu({ ...d, ilce: 'Merkez', il: 'Yalova' }, { ...belge, il: 'YALOVA', ilce: 'MERKEZ' }), '');
    assert.equal(K.dosyaUyarisi(d, belge), '');
    assert.match(K.dosyaUyarisi({ ...d, mahalle: 'Batıkent' }, belge), /Batıkent/);
    assert.match(K.dosyaUyarisi({ ...d, ada: '', parsel: '' }, belge), /ada ve parsel yazmıyor/);
  });
  test('enlem ve boylam etiketi ya da yön harfi varsa sıra ona göre okunur', () => {
    assert.deepEqual(duz(K.koordinatCoz('Boylam: 40.2306 Enlem: 37.9144')), { lat: 37.9144, lon: 40.2306 });
    assert.deepEqual(duz(K.koordinatCoz('40°13\'50" E 37°54\'52" N')), { lat: 37.914444, lon: 40.230556 });
    assert.deepEqual(duz(K.koordinatCoz('40°13\'50" D, 37°54\'52" K')), { lat: 37.914444, lon: 40.230556 });
    for (const x of ['D 40°13\'50" K 37°54\'52"', 'E 40°13\'50", N 37°54\'52"', 'Doğu: 40°13\'50" Kuzey: 37°54\'52"', '40°13\'50"D 37°54\'52"K']) assert.deepEqual(duz(K.koordinatCoz(x)), { lat: 37.914444, lon: 40.230556 }, x);
    for (const x of ['E 40.2306 N 37.9144', '40.2306D, 37.9144K']) assert.deepEqual(duz(K.koordinatCoz(x)), { lat: 37.9144, lon: 40.2306 }, x);
    assert.deepEqual(duz(K.koordinatCoz('K 37°54\'52" D 40°13\'50"')), { lat: 37.914444, lon: 40.230556 });
    assert.deepEqual(duz(K.koordinatCoz('37.9144, 40.2306')), { lat: 37.9144, lon: 40.2306 });
  });
  test('çok köşeli sınır silinmez, biçimi korunarak sadeleşir', () => {
    const n = 4000, h = Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [Number((29 + 0.002 * Math.cos(a)).toFixed(7)), Number((40 + 0.0015 * Math.sin(a)).toFixed(7))]; });
    const g = K.sadelestir({ type: 'Polygon', coordinates: [[...h, h[0]]] });
    assert.ok(JSON.stringify(g).length <= 20000, String(JSON.stringify(g).length));
    assert.ok(Math.abs(K.sinirdanKonum(g).hesapAlani / K.sinirdanKonum({ type: 'Polygon', coordinates: [[...h, h[0]]] }).hesapAlani - 1) < 0.005);
    const kucuk = { type: 'Polygon', coordinates: [kare(29, 40)] };
    assert.deepEqual(duz(K.sadelestir(kucuk)), kucuk);
  });
});

describe('imar planı paftası', () => {
  // Leaflet'in kullanılan yüzü: katman haritaya değil yalnız denetime eklenmeli
  const sahteL = () => { const k = { eklenen: [], olay: {} }; const wms = { on: (o, f) => { k.olay[o] = f; return wms; } }; return { k, tileLayer: { wms: (url, s) => { k.url = url; k.secenek = s; return wms; } }, control: { layers: (taban, ust, s) => { k.ust = ust; k.denetim = s; return { addTo: (h) => { k.eklenen.push(h); } }; } } }; };
  test('kutu işaretlenmeden istek gitmez; katman adı ve kaynağı yazar', () => {
    const L = sahteL(), harita = {}, yazi = [];
    K.paftaEkle(harita, L, (m) => yazi.push(m));
    assert.equal(L.k.url, 'https://tucbs-public-api.csb.gov.tr/trk_eplan_kesinlesmis_uip_wms');
    assert.deepEqual([L.k.secenek.layers, L.k.secenek.version, L.k.secenek.transparent], ['tucbs_UIP', '1.3.0', true]);
    assert.match(L.k.secenek.attribution, /Bakanlığı/);
    assert.deepEqual(Object.keys(L.k.ust), ['İmar planı paftası']);
    assert.deepEqual(L.k.eklenen, [harita]);
    assert.deepEqual(yazi, [], 'açılmadan ileti de yok');
  });
  test('açılınca ne göründüğü, servis yanıt vermezse o söylenir; kapanınca ileti kalkar', () => {
    const L = sahteL(), yazi = [];
    K.paftaEkle({}, L, (m) => yazi.push(m));
    L.k.olay.add(); assert.match(yazi.at(-1), /yüklenmemiş olabilir/);
    L.k.olay.tileerror(); L.k.olay.load(); assert.match(yazi.at(-1), /yanıt vermedi/);
    L.k.olay.add(); L.k.olay.tileload(); L.k.olay.tileerror(); L.k.olay.load(); assert.match(yazi.at(-1), /yüklenmemiş olabilir/, 'bazı karolar geldiyse servis çalışıyordur');
    L.k.olay.remove(); assert.equal(yazi.at(-1), '');
  });
  test('sayfada haritaya bağlıdır; gizlilik sayfasında yazar', () => {
    assert.match(ANA, /TakbisKonum\.paftaEkle\(m, L,/);
    assert.match(fs.readFileSync(path.join(KOK, 'public', 'gizlilik.html'), 'utf8'), /tucbs-public-api\.csb\.gov\.tr/);
  });
});

describe('ekran', () => {
  test('TKGM kapalıyken sayfa otomatik sorgu yapmaz, beklemeden üç yol sunar', () => {
    assert.equal(K.TKGM_ACIK, false);
    assert.doesNotMatch(ANA, /preconnect" href="https:\/\/cbsapi\.tkgm/);
    assert.match(ANA, /TakbisKonum\.TKGM_ACIK && !item\.konumHata\) fetchKonum/);
    const h = K.panelHtml({ id: 'b1' });
    for (const d of [/data-konum="harita"/, /data-konum="dosya"/, /data-konum-form/, /e-Devlet/, /parselsorgu\.tkgm\.gov\.tr/, /class="rr-ignore"/]) assert.match(h, d);
    assert.doesNotMatch(h, /Tekrar dene/);
  });
  test('dosya ada/parseli belgeyle uyuşmuyorsa kabul edilmez', () => {
    assert.match(K.dosyaUyumu({ ada: '101', parsel: '8' }, { ada: '101', parsel: '7' }), /101\/8.*101\/7/);
    assert.equal(K.dosyaUyumu({ ada: '0101', parsel: '7' }, { ada: '101', parsel: '7' }), '');
    assert.equal(K.dosyaUyumu({ ada: '', parsel: '' }, { ada: '101', parsel: '7' }), '');
  });
});
