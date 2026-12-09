// Çok kayıtlı PDF'ler ve Web Tapu dışı biçimler: depodaki ANONİM fikstürler
// üzerinde anlamsal denetimler (golden'lar alan alan aynılığı ayrıca sınar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { belgeOku } from '../src/belge/index.js';
import { sonucSatirlari, dosyaDurumu } from '../src/belge/coklu.js';
import { BICIMLER } from '../src/belge/bicim.js';

const FIKSTUR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const oku = (ad) => belgeOku(fs.readFileSync(path.join(FIKSTUR, ad)));

// Fikstürleri tek PDF'te birleştirmek için pdf-lib (geliştirme bağımlılığı;
// üretim imajında yoksa birleştirme testleri atlanır)
let pdfLib = null;
try { pdfLib = await import('pdf-lib'); } catch { /* üretim imajında yok */ }
const pdfli = pdfLib ? test : test.skip;

async function birlestir(adlar) {
  const hedef = await pdfLib.PDFDocument.create();
  for (const ad of adlar) {
    const kaynak = await pdfLib.PDFDocument.load(fs.readFileSync(path.join(FIKSTUR, ad)));
    for (const s of await hedef.copyPages(kaynak, kaynak.getPageIndices())) hedef.addPage(s);
  }
  return Buffer.from(await hedef.save());
}

// Birleşik PDF'teki bir kaydın verisi, sayfa numaraları d kadar geri kaydırılmış
// (kaynak kutuları ve sayfa listesi): tek başına okunan belgeyle karşılaştırmak için
function kaydir(x, d) {
  if (Array.isArray(x)) return x.map((y) => kaydir(y, d));
  if (x && typeof x === 'object') {
    if (typeof x.s === 'number' && Array.isArray(x.k)) return { ...x, s: x.s - d };
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = k === 'no' && typeof v === 'number' ? v - d : kaydir(v, d);
    return o;
  }
  return x;
}
const kayitListesi = (o) => o.kayitlar || [{ veri: o.veri, sayfaAraligi: [1, o.sayfaSayisi] }];

// Bir kaydın bütün kaynak kutuları kendi sayfa aralığında olmalı
function kutular(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => kutular(y, out));
  else if (x && typeof x === 'object') {
    if (typeof x.s === 'number' && Array.isArray(x.k)) out.push(x);
    else Object.values(x).forEach((y) => kutular(y, out));
  }
  return out;
}

test('birleştirilmiş Web Tapu: üç kayıt, sayfa aralıkları ve bütün PDF\'e göre kaynak', async () => {
  const o = await oku('webtapu-coklu-uc-kayit.pdf');
  assert.equal(o.sayfaSayisi, 6);
  assert.equal(o.kayitlar.length, 3);
  assert.deepEqual(o.kayitlar.map((k) => k.sayfaAraligi), [[1, 2], [3, 4], [5, 6]]);
  assert.equal(o.veri, o.kayitlar[0].veri, 'veri geriye uyum için ilk kayıttır');
  for (const { veri, sayfaAraligi: [ilk, son] } of o.kayitlar) {
    assert.equal(veri.bicim.id, 'webtapu');
    assert.equal(veri.denetim.durum, 'tam', JSON.stringify(veri.denetim.uyarilar));
    assert.ok(!veri.denetim.uyarilar.some((u) => u.kod === 'coklu-belge'));
    assert.ok(veri.tapuKayit.adaParsel);
    assert.equal(veri.mulkiyet.length, 1);
    const k = kutular([veri.kaynak, veri.tasinmazSerhBeyan, veri.mulkiyet]);
    assert.ok(k.length > 5);
    assert.ok(k.every((b) => b.s >= ilk && b.s <= son), `kutu sayfası ${ilk}-${son} dışında`);
    assert.deepEqual(veri.sayfalar.map((s) => s.no), [ilk, son]);
  }
});

test('/api/parse satırları: kayıt başına bir sonuç, dosya sırası ve "kayıt i/n" adı', async () => {
  const coklu = sonucSatirlari(await oku('webtapu-coklu-uc-kayit.pdf'), { dosyaAdi: 'birlesik.pdf', dosyaSira: 1 });
  assert.deepEqual(coklu.map((r) => r.dosyaAdi), ['birlesik.pdf — kayıt 1/3', 'birlesik.pdf — kayıt 2/3', 'birlesik.pdf — kayıt 3/3']);
  assert.deepEqual(coklu.map((r) => r.kayit), [
    { sira: 1, toplam: 3, sayfaAraligi: [1, 2] }, { sira: 2, toplam: 3, sayfaAraligi: [3, 4] }, { sira: 3, toplam: 3, sayfaAraligi: [5, 6] },
  ]);
  assert.ok(coklu.every((r) => r.dosyaSira === 1 && r.basarili && r.sayfaSayisi === 6 && r.veri));
  const tek = sonucSatirlari(await oku('webtapu-sade-satis.pdf'), { dosyaAdi: 'tek.pdf', dosyaSira: 0 });
  assert.equal(tek.length, 1);
  assert.equal(tek[0].dosyaAdi, 'tek.pdf');
  assert.equal(tek[0].kayit, undefined);
});

test('UYAP fikstürü: biçim, bölümlere ayrılan şerhler, rehine bağlı şerh, kesik hücre uyarısı', async () => {
  const { veri, kayitlar } = await oku('uyap-icra-ipotekli.pdf');
  assert.equal(kayitlar, undefined);
  assert.equal(veri.bicim.id, 'uyap-icra');
  assert.equal(veri.tasinmazSerhBeyan.length, 1);
  assert.equal(veri.mulkiyetSerhBeyan.length, 35);
  assert.equal(veri.ipotekler.length, 1);
  assert.equal(veri.ipotekler[0].rehinSerh.length, 1);
  assert.match(veri.ipotekler[0].borc, /^\d+\.00 TL$/);
  assert.equal(veri.mulkiyet.length, 1);
  assert.match(veri.tapuKayit.adaParsel, /^\d+\/\d+$/);
  assert.equal(veri.denetim.durum, 'kismi');
  const kesik = veri.denetim.uyarilar.find((u) => u.kod === 'kesik-hucre');
  assert.match(kesik.mesaj, /^4 şerh\/beyan açıklaması/);
  // Belgenin yazdığı "TOPLAM … : 37" okunanla tutuyor: sayı farkı uyarısı yok
  assert.ok(!veri.denetim.uyarilar.some((u) => u.kod === 'beyan-farki'));
});

test('TOKİ ve VGM fikstürleri: kayıt sayısı ve en iyi çaba alanları', async () => {
  const toki = await oku('kurum-toki-uc-kayit.pdf');
  assert.deepEqual(toki.kayitlar.map((k) => [k.veri.bicim.id, ...k.sayfaAraligi]), [['kurum-toki', 1, 1], ['kurum-toki', 2, 2], ['kurum-toki', 3, 3]]);
  const rehinli = toki.kayitlar[1].veri;
  assert.equal(rehinli.ipotekler.length, 1);
  assert.ok(rehinli.ipotekler[0].alacakli);
  assert.equal(rehinli.ipotekler[0].borc, '5000000.00 TL');
  assert.ok(toki.kayitlar.every((k) => k.veri.ustBilgi.belgeTarihi && k.veri.mulkiyet.length === 1));

  const vgm = await oku('kurum-vgm-iki-kayit.pdf');
  assert.deepEqual(vgm.kayitlar.map((k) => k.sayfaAraligi), [[1, 1], [1, 1]]);
  assert.deepEqual(vgm.kayitlar.map((k) => [k.veri.mulkiyet.length, k.veri.tasinmazSerhBeyan.length]), [[1, 1], [3, 2]]);
  for (const { veri } of vgm.kayitlar) {
    assert.equal(veri.bicim.id, 'kurum-vgm');
    assert.ok(veri.tapuKayit.adaParsel && veri.tapuKayit.ciltSayfaNo && veri.ustBilgi.belgeTarihi);
    // VGM yevmiye vermez: denetim bunu gizlemez
    assert.equal(veri.denetim.durum, 'kismi');
  }
});

// ---------------------------------------------------------------------------
// Karışık biçimli PDF'ler: her kayıt kendi biçimiyle, tek başına okunmuş gibi
// ---------------------------------------------------------------------------
// Eskiden biçim bütün PDF için bir kez seçiliyordu: Garanti raporunun arkasına
// eklenmiş UYAP sorgusu Garanti ayrıştırıcısına gidiyor ve bütün dosya bir
// TypeError ile okunamıyordu; Web Tapu + UYAP'ta UYAP kaydı sessizce kayboluyordu.
for (const adlar of [
  ['banka-garanti.pdf', 'uyap-icra-ipotekli.pdf'],
  ['uyap-icra-ipotekli.pdf', 'webtapu-sade-satis.pdf'],
  ['webtapu-sade-satis.pdf', 'uyap-icra-ipotekli.pdf'],
  ['banka-garanti.pdf', 'kurum-toki-uc-kayit.pdf'],
  ['kurum-toki-uc-kayit.pdf', 'kurum-vgm-iki-kayit.pdf'],
  ['banka-garanti.pdf', 'kurum-vgm-iki-kayit.pdf'],
]) {
  pdfli(`karışık PDF (${adlar.join(' + ')}): kayıtlar ayrı ayrı okunmuşlarıyla birebir aynı`, async () => {
    const birlesik = await belgeOku(await birlestir(adlar));
    const beklenen = [];
    let ofset = 0;
    for (const ad of adlar) {
      const tek = await oku(ad);
      for (const k of kayitListesi(tek)) beklenen.push({ ...k, ofset, ad });
      ofset += tek.sayfaSayisi;
    }
    assert.equal(birlesik.sayfaSayisi, ofset);
    assert.equal(birlesik.kayitlar.length, beklenen.length);
    birlesik.kayitlar.forEach((k, i) => {
      const e = beklenen[i];
      assert.deepEqual(k.sayfaAraligi, e.sayfaAraligi.map((n) => n + e.ofset), `${i + 1}. kaydın sayfa aralığı`);
      assert.deepEqual(kaydir(k.veri, e.ofset), e.veri, `${i + 1}. kayıt (${e.ad}) tek başına okunanla aynı değil`);
    });
  });
}

test('ayrıştırıcısı düşen kayıt boş döner, öteki kayıtlar ve dosya okunur', async () => {
  const toki = BICIMLER.find((b) => b.id === 'kurum-toki');
  const eski = toki.ayristir;
  toki.ayristir = (belge) => {
    if (belge.sayfalar[0].no === 2) throw new TypeError("Cannot read properties of undefined (reading 'x0')");
    return eski(belge);
  };
  try {
    const o = await oku('kurum-toki-uc-kayit.pdf');
    assert.equal(o.kayitlar.length, 3);
    const [a, b, c] = o.kayitlar.map((k) => k.veri);
    assert.equal(a.denetim.durum, 'tam');
    assert.equal(c.denetim.durum, 'tam');
    assert.equal(b.bicim.id, 'kurum-toki', 'biçim tanındı; yalnızca okuma düştü');
    assert.equal(b.denetim.durum, 'bos');
    assert.equal(b.denetim.uyarilar[0].kod, 'ayristirma-hatasi');
    assert.match(b.denetim.uyarilar[0].mesaj, /TOKİ TAKBİS kurum raporu olarak tanındı ama okunurken beklenmeyen bir hata/);
    assert.ok(!/Cannot read|undefined/.test(JSON.stringify(b)), 'teknik İngilizce ileti veriye girmez');
    assert.deepEqual([b.mulkiyet, b.tapuKayit], [[], {}]);
  } finally {
    toki.ayristir = eski;
  }
});

test('dosya düzeyi okuma durumu: sayaç PDF başına bir kez, kayıt durumlarından', () => {
  const d = (durum, bicim, kodlar = []) => ({ durum, bicim, uyariKodlari: kodlar, sayfa: 9, ocr: false });
  assert.deepEqual(dosyaDurumu([d('tam', 'webtapu')]), d('tam', 'webtapu'));
  assert.deepEqual(dosyaDurumu([d('tam', 'webtapu'), d('tam', 'webtapu')]), d('tam', 'webtapu'));
  assert.deepEqual(dosyaDurumu([d('tam', 'banka-garanti'), d('kismi', 'uyap-icra', ['kesik-hucre'])]),
    d('kismi', 'karisik', ['kesik-hucre']));
  assert.deepEqual(dosyaDurumu([d('bos', 'bilinmiyor', ['bicim-bilinmiyor']), d('bos', 'bilinmiyor', ['bicim-bilinmiyor'])]),
    d('bos', 'bilinmiyor', ['bicim-bilinmiyor']));
  assert.equal(dosyaDurumu([d('tam', 'webtapu'), d('bos', 'bilinmiyor')]).durum, 'kismi');
});
