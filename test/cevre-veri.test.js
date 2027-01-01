// Yakın çevre verisi (src/cevre-veri.js): OpenStreetMap'ten derlenen Türkiye noktaları kendi sunucumuzda durur;
// parsel konumu üçüncü tarafa gitmez. Testler küçük yapay veriyle çalışır.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paketle, cevreVerisi, KATEGORILER, cevreBul } from '../src/cevre-veri.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOKTALAR = [
  ['okul', 40.1009, 29.1, 'Yakın Okul'], ['okul', 40.1045, 29.1, 'Uzak Okul'], ['eczane', 40.1, 29.1012, ''],
  ['durak', 40.0995, 29.1, 'Çarşı Durağı'], ['cami', 40.13, 29.1, 'Menzil Dışı Camii'], ['okul', 36.2, 36.16, 'Başka İl'],
];
const veri = cevreVerisi(paketle(NOKTALAR, { tarih: '2027-01-01' }));

describe('paket', () => {
  test('sıkıştırılmış paket geri okununca noktalar, adlar ve tarih aynıdır', () => {
    assert.equal(veri.adet, NOKTALAR.length);
    assert.equal(veri.tarih, '2027-01-01');
    assert.match(veri.kaynak, /OpenStreetMap/);
  });
  test('bozuk ya da başka biçimde dosya açık hata verir', () => {
    assert.throws(() => cevreVerisi(Buffer.from('bozuk')), /çevre verisi/i);
  });
  test('sayfadaki bütün çevre türleri pakette tanımlıdır', () => {
    const ana = fs.readFileSync(path.join(KOK, 'public', 'index.html'), 'utf8'), b = ana.slice(ana.indexOf('const CEVRE_KAT = ['), ana.indexOf('const CEVRE_VARSAYILAN'));
    assert.deepEqual([...b.matchAll(/k:'(\w+)', l:'([^']+)'/g)].map((m) => [m[1], m[2]]), Object.entries(KATEGORILER));
  });
});

describe('arama', () => {
  test('tür başına en yakını uzaklığa göre sıralı döner; yarıçap dışı gelmez', () => {
    const l = cevreBul(veri, 40.1, 29.1, ['okul', 'eczane', 'durak', 'cami'], 1000);
    assert.deepEqual(l.map((x) => [x.tur, x.ad]), [['Otobüs Durağı', 'Çarşı Durağı'], ['Okul', 'Yakın Okul'], ['Eczane', '']]);
    assert.ok(Math.abs(l[1].mesafe - 100) <= 2, String(l[1].mesafe));
    assert.ok(Math.abs(l[2].mesafe - 102) <= 2, String(l[2].mesafe));
  });
  test('yarıçap ve tür sınırlanır; hücre sınırındaki nokta kaçmaz', () => {
    assert.deepEqual(cevreBul(veri, 40.1, 29.1, ['okul'], 50), []);
    assert.equal(cevreBul(veri, 40.1, 29.1, ['cami'], 99999).length, 0, 'yarıçap en çok 3000 m');
    assert.equal(cevreBul(veri, 40.1, 29.1, ['yok'], 1000).length, 0);
    const s = cevreVerisi(paketle([['park', 40.04999, 29.04999, 'Sınır'], ['park', 40.05001, 29.05001, 'Öte']], { tarih: 'x' }));
    assert.equal(cevreBul(s, 40.0500, 29.0500, ['park'], 300)[0].tur, 'Park');
    assert.ok(cevreBul(s, 40.0520, 29.0520, ['park'], 400).length === 1);
  });
  test('Türkiye dışı ve geçersiz koordinat boş döner', () => {
    // Kutuplarda boylam payı sonsuza gider: sınır denetimi yoksa tek istek sunucuyu kilitler
    for (const [la, lo] of [[90, 29], [-90, 29], [450, 29], [1e15, 29], [40, 1e15], [40, -1e15], [Infinity, 29]]) assert.deepEqual(cevreBul(veri, la, lo, ['okul'], 1000), [], `${la},${lo}`);
    assert.deepEqual(cevreBul(veri, 10, 10, ['okul'], 1000), []);
    assert.deepEqual(cevreBul(veri, NaN, 29, ['okul'], 1000), []);
  });
});

test('çevre kutusunda OpenStreetMap kaynağı ve lisans bağlantısı görünür (ODbL koşulu)', () => {
  const ana = fs.readFileSync(path.join(KOK, 'public', 'index.html'), 'utf8'), i = ana.indexOf('<div class="cevre-box">');
  assert.match(ana.slice(i, i + 1600), /href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>OpenStreetMap katkıda bulunanlar</);
});

describe('gerçek veri dosyası', () => {
  const dosya = path.join(KOK, 'src', 'veri', 'cevre-tr.bin.gz');
  test('depodadır, makul sayıda nokta içerir ve hızlı aranır', () => {
    const d = cevreVerisi(fs.readFileSync(dosya));
    assert.ok(d.adet > 100000, String(d.adet));
    const t = Date.now();
    const l = cevreBul(d, 40.080049, 29.508841, Object.keys(KATEGORILER), 1500);   // İnegöl merkez
    assert.ok(Date.now() - t < 100);
    for (const tur of ['Cami', 'Eczane', 'Okul']) assert.ok(l.some((x) => x.tur === tur), tur);
  });
  test('sayfa ve sunucu çevre için dış servise istek göndermez', () => {
    for (const f of ['public/index.html', 'src/konum.js', 'src/server.js']) assert.doesNotMatch(fs.readFileSync(path.join(KOK, f), 'utf8'), /overpass/i, f);
  });
});
