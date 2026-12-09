// "kolaj" eklentisi: Word raporunun sonundaki FOTOĞRAFLAR bölümü (src/rapor-ekleri/kolaj.js)
// ve arayüz eklentisinin (public/js/kolaj.js) rapora giden veri biçimi.
//
// Görseller sentetiktir (ImageMagick ile üretilmiş düz renk/geçiş); gerçek fotoğraf içermez.
// Çalıştırma: node --test test/kolaj-rapor.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';
import { olusturRapor } from '../src/rapor.js';
import kolaj, { gorselCoz, gorselBoyutu } from '../src/rapor-ekleri/kolaj.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// 4×2 düz mavi PNG (en-boy 2:1) ve 30×40 geçişli JPEG (dikey, 3:4)
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACAQMAAABFZu8gAAAAA1BMVEUzZswgIiSpAAAADElEQVQI12NgYGAAAAAEAAEnNCcKAAAAAElFTkSuQmCC';
const JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAoAB4DASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAQD/8QAFhABAQEAAAAAAAAAAAAAAAAAABIT/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAYF/8QAGBEBAQEBAQAAAAAAAAAAAAAAABQCE2H/2gAMAwEAAhEDEQA/AMbLTaGiflVlfqmy02hoSlfqay0uhopJUxWqstLoaEpWmssG9zynemiywOeTpp//2Q==';
const PNG = 'data:image/png;base64,' + PNG_B64;
const JPEG = 'data:image/jpeg;base64,' + JPEG_B64;

const TABAN = { dosyaAdi: '2026-ABC-1 deneme.pdf', raporMetni: 'Takyidat yoktur.', tapuKayit: { ilIlce: 'İZMİR/KONAK' } };

function docxAc(buf) {
  const zip = new PizZip(buf);
  return {
    belge: zip.file('word/document.xml').asText(),
    iliskiler: zip.file('word/_rels/document.xml.rels').asText(),
    medya: Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !zip.files[f].dir),
    zip,
  };
}
const say = (metin, desen) => (metin.match(desen) || []).length;
// <wp:extent cx=".." cy=".."/> → [cx, cy] (EMU) — görselin belgede görünen boyutu
const olculer = (belge) => [...belge.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])]);

test('PNG ve JPEG data URL’leri word/media altına girer, FOTOĞRAFLAR başlığı ve başlıklar yazılır', async () => {
  const buf = await olusturRapor({
    ...TABAN,
    ekler: { kolaj: { duzen: 2, fotograflar: [
      { baslik: 'Dış Cephe', dataUrl: PNG, en: 4, boy: 2 },
      { baslik: 'Salon', dataUrl: JPEG, en: 30, boy: 40 },
    ] } },
  });
  const { belge, iliskiler, medya, zip } = docxAc(buf);
  assert.equal(medya.length, 2, 'iki ayrı görsel dosyası beklenir: ' + medya.join(', '));
  assert.ok(medya.some((f) => f.endsWith('.png')), 'PNG uzantılı medya yok');
  assert.ok(medya.some((f) => f.endsWith('.jpg')), 'JPEG (.jpg) uzantılı medya yok');
  // Medya içeriği gönderilen baytların aynısı olmalı (yeniden kodlanmaz)
  const png = zip.file(medya.find((f) => f.endsWith('.png'))).asUint8Array();
  assert.deepEqual(Buffer.from(png), Buffer.from(PNG_B64, 'base64'));
  // Belge ilişkileri görsellere bağlanır ve gövdede iki çizim var
  assert.equal(say(iliskiler, /relationships\/image"/g), 2);
  assert.equal(say(belge, /<pic:pic\b/g), 2);
  assert.match(belge, /FOTOĞRAFLAR/);
  assert.match(belge, /Dış Cephe/);
  assert.match(belge, /Salon/);
  // Bölüm raporun SONUNDA: uzman bölümlerinin (son başlık) ardından gelir ve yeni sayfada başlar
  assert.ok(belge.indexOf('FOTOĞRAFLAR') > belge.indexOf('NOTLAR / DÜŞÜNCELER / FİYATLANDIRMA'));
  assert.match(belge.slice(0, belge.indexOf('FOTOĞRAFLAR')), /<w:pageBreakBefore\/>/);
  // 2 sütun: tabloda iki ızgara sütunu
  const tablo = belge.slice(belge.indexOf('FOTOĞRAFLAR'));
  assert.equal(say(tablo.slice(0, tablo.indexOf('</w:tblGrid>')), /<w:gridCol\b/g), 2);
});

test('en-boy oranı korunur ve görsel sütuna sığar (genişlik ya da yükseklik sınırı)', async () => {
  const buf = await olusturRapor({
    ...TABAN,
    ekler: { kolaj: { duzen: 2, fotograflar: [
      { baslik: 'Yatay', dataUrl: PNG, en: 999, boy: 1 },   // istemcinin en/boy değeri yanlış olsa da başlıktan okunur
      { baslik: 'Dikey', dataUrl: JPEG },
    ] } },
  });
  const [[cx1, cy1], [cx2, cy2]] = olculer(docxAc(buf).belge);
  const CM = 360000;   // EMU
  assert.ok(Math.abs(cx1 / cy1 - 2) < 0.02, `PNG 4×2 oranı bozuldu: ${cx1}×${cy1}`);
  assert.ok(Math.abs(cx2 / cy2 - 0.75) < 0.02, `JPEG 30×40 oranı bozuldu: ${cx2}×${cy2}`);
  // A4 dikey, 2,54 cm kenar: yazı alanı ~15,9 cm. 2 sütunda yatay görsel sütunu doldurur (~7,6 cm)
  assert.ok(cx1 > 7.3 * CM && cx1 < 8 * CM, `beklenmeyen görsel eni: ${cx1 / CM} cm`);
  // Dikey görselin boyu, sayfaya 3 sıra sığacak sınırda kalır (~6,8 cm) ve sütun eninden kısadır
  assert.ok(cy2 < cx1, 'dikey görsel sütun eninden uzun olmamalı');
  assert.ok(cy2 > 6 * CM && cy2 <= 6.9 * CM, `beklenmeyen dikey görsel boyu: ${cy2 / CM} cm`);
});

test('sayfa başına sıra hedefi: en uzun sıra (görsel + başlık) 2 sütunda 3, 3 sütunda 4 kez sığar', async () => {
  // A4 yazı alanı yüksekliği 13958 twip ≈ 24,6 cm; başlık ve hücre payları düşülünce sığmalı
  const YAZI_CM = 13958 / 567;
  for (const [duzen, sira] of [[2, 3], [3, 4]]) {
    const buf = await olusturRapor({ ...TABAN, ekler: { kolaj: { duzen, fotograflar: [{ baslik: 'Dikey', dataUrl: JPEG }] } } });
    const [[, cy]] = olculer(docxAc(buf).belge);
    const siraCm = cy / 360000 + 1.0;    // görsel + hücre boşlukları + 9,5 pt başlık satırı (cömert pay)
    assert.ok(sira * siraCm + 1.3 <= YAZI_CM, `${duzen} sütun: ${sira} sıra sığmıyor (${(sira * siraCm + 1.3).toFixed(2)} cm)`);
  }
});

test('3 sütun düzeni: tablo üç sütunlu, görseller daha dar', async () => {
  const ekle = (duzen) => olusturRapor({ ...TABAN, ekler: { kolaj: { duzen, fotograflar: [
    { baslik: 'A', dataUrl: PNG }, { baslik: 'B', dataUrl: PNG }, { baslik: 'C', dataUrl: PNG }, { baslik: 'D', dataUrl: JPEG },
  ] } } });
  const uc = docxAc(await ekle(3)).belge;
  const iki = docxAc(await ekle('2')).belge;
  const grid = (b) => { const t = b.slice(b.indexOf('FOTOĞRAFLAR')); return say(t.slice(0, t.indexOf('</w:tblGrid>')), /<w:gridCol\b/g); };
  assert.equal(grid(uc), 3);
  assert.equal(grid(iki), 2);
  assert.equal(say(uc, /<pic:pic\b/g), 4);
  assert.ok(olculer(uc)[0][0] < olculer(iki)[0][0], '3 sütunda görsel 2 sütundakinden dar olmalı');
  // Tanımsız düzen 2 sütuna düşer
  assert.equal(grid(docxAc(await ekle(7)).belge), 2);
});

test('görsel olmayan, bozuk ya da sahte veriler atlanır; geçerli olan kalır', async () => {
  const buf = await olusturRapor({
    ...TABAN,
    ekler: { kolaj: { fotograflar: [
      { baslik: 'html', dataUrl: 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') },
      { baslik: 'sahte png', dataUrl: 'data:image/png;base64,' + Buffer.from('bu bir png degil').toString('base64') },
      { baslik: 'svg', dataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') },
      { baslik: 'url', dataUrl: 'https://ornek.invalid/foto.jpg' },
      { baslik: 'yarim jpeg', dataUrl: 'data:image/jpeg;base64,' + JPEG_B64.slice(0, 40) },
      null, 42, 'metin',
      { baslik: 'Mutfak', dataUrl: JPEG },
    ] } },
  });
  const { belge, medya } = docxAc(buf);
  assert.equal(medya.length, 1);
  assert.equal(say(belge, /<pic:pic\b/g), 1);
  assert.match(belge, /Mutfak/);
  for (const ad of ['sahte png', 'yarim jpeg', '>svg<', '>url<']) assert.ok(!belge.includes(ad), ad + ' rapora girmemeli');
});

test('geçerli fotoğraf yoksa bölüm hiç eklenmez, rapor yine üretilir', async () => {
  for (const kolajVeri of [{ fotograflar: [] }, { fotograflar: [{ dataUrl: 'data:,x' }] }, {}, { fotograflar: 'x' }]) {
    const { belge, medya } = docxAc(await olusturRapor({ ...TABAN, ekler: { kolaj: kolajVeri } }));
    assert.equal(medya.length, 0);
    assert.ok(!belge.includes('FOTOĞRAFLAR'));
    assert.match(belge, /TAPU TAKYİDAT BİLGİLERİ/);
  }
});

test('belge başına en çok 24 fotoğraf; başlık kısaltılır ve denetim karakterlerinden arındırılır', async () => {
  const fotograflar = Array.from({ length: 30 }, (_, i) => ({ baslik: `Foto ${i + 1}`, dataUrl: i % 2 ? JPEG : PNG }));
  fotograflar[0].baslik = 'Uzun\u0007 ' + 'x'.repeat(400);
  const { belge, medya } = docxAc(await olusturRapor({ ...TABAN, ekler: { kolaj: { duzen: 3, fotograflar } } }));
  assert.equal(say(belge, /<pic:pic\b/g), 24);
  assert.equal(medya.length, 2, 'aynı görsel tek medya dosyası olarak paylaşılır');
  // Her çizimin wp:docPr kimliği belgede benzersiz olmalı (ECMA-376); docx'in varsayılanı hepsine 1 yazıyordu
  const kimlikler = [...belge.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(kimlikler.length, 24);
  assert.equal(new Set(kimlikler).size, 24, 'yinelenen docPr kimliği: ' + kimlikler.join(','));
  assert.match(belge, /Foto 24</);
  assert.ok(!belge.includes('Foto 25<'));
  assert.ok(!belge.includes('\u0007'));
  assert.ok(!belge.includes('x'.repeat(200)), 'başlık kısaltılmalı');
});

test('kur() doğrudan: konum son, düzen ve öğe sayısı', () => {
  assert.equal(kolaj.ad, 'kolaj');
  assert.equal(kolaj.konum, 'son');
  assert.equal(typeof kolaj.kur, 'function');
});

test('görsel başlığından boyut okuma: PNG IHDR, JPEG SOF; tür baytlardan', () => {
  assert.deepEqual(gorselBoyutu(Buffer.from(PNG_B64, 'base64')), { tur: 'png', en: 4, boy: 2 });
  assert.deepEqual(gorselBoyutu(Buffer.from(JPEG_B64, 'base64')), { tur: 'jpg', en: 30, boy: 40 });
  assert.equal(gorselBoyutu(Buffer.from('GIF89a......')), null);
  // MIME türü yalan söylese de (PNG verisi "jpeg" diye gelse) tür baytlardan belirlenir
  const ters = gorselCoz('data:image/jpeg;base64,' + PNG_B64);
  assert.equal(ters && ters.tur, 'png');
  assert.equal(gorselCoz('data:image/gif;base64,R0lGODlhAQABAAAAACw='), null);
});

// ---------------------------------------------------------------------------
// Arayüz → Word sözleşmesi: public/js/kolaj.js'in raporVerisi/sablonVerisi çıktısı
// src/rapor-ekleri/kolaj.js'e verildiğinde görseller rapora girmeli.
// Tarayıcı betiği DOM'suz bir vm bağlamında yüklenir; IndexedDB yerine bellek içi sahte depo.
// ---------------------------------------------------------------------------
function eklentiYukle() {
  const kayitlar = new Map();
  const sahteDepo = {
    al: async (d, k) => kayitlar.get(d + ':' + k),
    koy: async (d, k, v) => { kayitlar.set(d + ':' + k, v); },
    sil: async (d, k) => { kayitlar.delete(d + ':' + k); },
    anahtarlar: async (d, onEk = '') => [...kayitlar.keys()].filter((x) => x.startsWith(d + ':' + onEk)).map((x) => x.slice(d.length + 1)),
    onEkSil: async (d, onEk) => { for (const x of [...kayitlar.keys()]) if (x.startsWith(d + ':' + onEk)) kayitlar.delete(x); },
  };
  const ekler = [];
  const ctx = { console, Blob, TextDecoder, Uint8Array, ArrayBuffer, Promise, Map, setTimeout, clearTimeout, btoa, atob };
  ctx.window = ctx;
  ctx.TakbisDepo = sahteDepo;
  ctx.TakbisEk = { kaydet: (e) => ekler.push(e), dinle: () => {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(KOK, 'public/js/kolaj.js'), 'utf8'), ctx, { filename: 'public/js/kolaj.js' });
  return { ek: ekler.find((e) => e.ad === 'kolaj'), kayitlar };
}

test('arayüz eklentisi: kayıt, raporVerisi → olusturRapor uçtan uca', async () => {
  const { ek, kayitlar } = eklentiYukle();
  assert.ok(ek, 'eklenti TakbisEk.kaydet ile kaydolmalı');
  assert.equal(ek.yer, 'rapor');
  assert.equal(ek.baslik, 'Fotoğraflar');
  const item = { id: 'd1', ekler: { kolaj: { duzen: 3 } } };
  // Fotoğraf yokken Word'e ek gitmez; şablona boş liste gider
  assert.equal(await ek.raporVerisi(item), null);
  assert.deepEqual(JSON.parse(JSON.stringify(await ek.sablonVerisi(item))), { fotograflar: [] });

  const jpeg = new Blob([Buffer.from(JPEG_B64, 'base64')], { type: 'image/jpeg' });
  const png = new Blob([Buffer.from(PNG_B64, 'base64')], { type: 'image/png' });
  kayitlar.set('foto:d1/b', { blob: png, baslik: 'Salon', sira: 2, en: 4, boy: 2 });
  kayitlar.set('foto:d1/a', { blob: jpeg, baslik: ' Dış Cephe ', sira: 1, en: 30, boy: 40 });
  kayitlar.set('foto:d10/x', { blob: jpeg, baslik: 'Başka belge', sira: 0, en: 30, boy: 40 });   // önek d1 ile karışmamalı
  // Türü boş Blob: data URL yine image/… önekiyle kurulmalı (yoksa sunucu ve şablon eklentisi atlar)
  kayitlar.set('foto:d1/c', { blob: new Blob([Buffer.from(JPEG_B64, 'base64')]), baslik: 'Türsüz', sira: 3, en: 30, boy: 40 });

  const veri = JSON.parse(JSON.stringify(await ek.raporVerisi(item)));
  assert.equal(veri.duzen, 3);
  assert.deepEqual(veri.fotograflar.map((f) => f.baslik), ['Dış Cephe', 'Salon', 'Türsüz'], 'sıra ve kırpılmış başlık');
  assert.equal(veri.fotograflar[0].dataUrl, JPEG);
  assert.equal(veri.fotograflar[1].dataUrl, PNG);
  assert.equal(veri.fotograflar[2].dataUrl, JPEG);
  assert.deepEqual([veri.fotograflar[0].en, veri.fotograflar[0].boy], [30, 40]);

  const sablon = JSON.parse(JSON.stringify(await ek.sablonVerisi(item)));
  assert.deepEqual(Object.keys(sablon), ['fotograflar']);
  assert.equal(sablon.fotograflar.length, 3);

  const { belge, medya } = docxAc(await olusturRapor({ ...TABAN, ekler: { kolaj: veri } }));
  assert.equal(say(belge, /<pic:pic\b/g), 3);
  assert.equal(medya.length, 2, 'aynı JPEG baytları tek medya dosyasını paylaşır');
  assert.match(belge, /Dış Cephe/);
  assert.ok(!belge.includes('Başka belge'));
});
