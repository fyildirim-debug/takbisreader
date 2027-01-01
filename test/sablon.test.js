// Kendi .docx şablonuyla rapor: motor (src/sablon.js), API uçları (src/uclar/sablon.js) ve
// arayüzün veri modeli (public/js/sablon.js). Gerçek kişi verisi yok; tüm değerler uydurmadır.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import PizZip from 'pizzip';
import express from 'express';
import multer from 'multer';
import {
  Document, Packer, Paragraph, TextRun, Header, Table, TableRow, TableCell, WidthType,
} from 'docx';
import {
  sablonDoldur, ornekSablon, katalogYollari, ETIKET_GRUPLARI, SablonHatasi, SABLON_AZAMI_BAYT, turetilenKosullar,
} from '../src/sablon.js';
import { isciAyarla, isciDurumu } from '../src/sablon-isci.js';
import sablonUclari from '../src/uclar/sablon.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// 48×36 JPEG (yatay) ve 30×40 PNG (dikey) — boyutların görselden okunduğunu da sınar
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAkADADASIAAhEBAxEB/8QAGgAAAgMBAQAAAAAAAAAAAAAAAwYABAUBAv/EAC4QAAIBAwEECQQDAAAAAAAAAAECAAMEBREGITFREhZBVXGBkZTRE0RSU1Sxwf/EABcBAQEBAQAAAAAAAAAAAAAAAAQFAwL/xAAfEQACAwABBQEAAAAAAAAAAAABAgADERIEBRQhUVL/2gAMAwEAAhEDEQA/ANtjBsZ1jMvI5q1sNVZvqVf1qd48eUqsyoNY5I6qznFGy87AAknQDiTBFgRqDqDwIidf5a6yBIqN0KfZTXh585yyylzYkBG6VPtRuHlygx3BOWZ6+xh7fZw3ffyNzGDYynaZa3vAFB6FT8G/znLLGUq3VxqnZNsRkPFhhmmx13RmxGBw1bFW9SpibF3ZdSzWyEnfz0iqxjBj9prWysKVu9GszU10JXTT+4a+ssowRVFgRjpya3V3B9zY/wBqnxJ1dwfc2P8Aap8SgdsbIfb1/RfmeDtnY/x7j0X5hfHf8xfkJ+p6zmCw9HDXNSlibKm6pqGW3QEbx26RGJjXlNq7O9xte1p0KytUXQFgNBv8YosY/pqyinRkn9VYHYYdmm0GxkkmgmRgmMGxkkmgmZgmMG0kk7E4M//Z', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAB4AAAAoCAYAAADpE0oSAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAANrSURBVFiFrVjLalRBED2ZtAGDIYI/4EJBQYLoIi504Te41T8Q9EfyHUJWPnB8JHGMBFQMIZAECSG6cJsZTYighq7j4va9/ao7985oQ7ivSp06VdXVVTPxaH+FBGFFQAAi1l0FBGFtcRUKSPr3IgAAKxYkqu/WfZfkGuknYIQCIQul7r4CISEQUAQCQsTLRfIVCMFKRymn6BeBqWUaWsyS4RDPiMRGaUwDeVPLNGQljIzI5R0rofNM8l7Rb+wwphmTBs+MIG80pmFMSrcJWMT6P8kbm8REZ+KzsZU8AaGTr8lyQxdD1fI0NkH2tpav8YxJszFlasW6/Rpn+cHSWxDE7O2buXwLz5g0a/UsjC3v99YwePMOACCdDmZuzatbSfOMhIxBOgt9Fsb71jPtr33A4HUP5TpcXgUnO5iev5bHstKb5AqQ7OPkn+LYCAZrHzHoLiFdR696EBGcnr9aVa3UzakHTdta+/3ThgparuOlVXDKYGruslqbU/0mrbW+vnrhH+sb6D/u1oKW62d3BVYEp+Yu1dbyUqepq7VljA+3dgpQNuICBH697EGmDCYvnvcVK4s10REKrIiryYWFpRGHWzs4WHzSDjQA//1sGSe7+7BiIRRY5vo7ESikEj7a3i5AZRTUYk0IcfK8B7v7pSBV/tHrDxh7pse7ezhYfDoWaAhuX6zCfv2W6ReRJMYg/vQHOHq/jgtXrte6MrjkH5K1t/kZnD0DOzMdnVom3V+ds7M4d/cO7t+4VyljBBgDkJoJrOQfdBeyU8t1IFattRUEI3UhYsaR7n34rOlXGYflbVyWIXSdfhPW5rBStQWtgsHk2S1VP4d0IBkoFSOGgbrXqn5h2WXmtbkZNPZr/lwsVT/deZzWZqGM7dr0Tu1cRUrgvG9uytoMivG78j6ePLx+fzql2ZeB6lkbgyZGMY2xP9uNtTaYjXwWtnYtM8noQ7qPfQcCX1HCPrgRlDnzFJQuR7TJw3cgyX6rzdoh8UxBAcBS12/qeq1/YRlaqOcQ856rNOJhd6G21jb3zeF8Hc9O8bTYog8etW/WJozw3qQ11FIKRtWUp9fausmj7bwc/yIwpA9Oa23TvJzJp1mdxcY2z7/a5DGqfHYeC/IYarVW90x7eRPFcshEof4GMoZ8+d6o02HD/MuaCWEU+b+175vaYFafwwAAAABJRU5ErkJggg==', 'base64');
const dataUrl = (buf, tur) => `data:image/${tur};base64,${buf.toString('base64')}`;

// --- Arayüzdeki bir geçmiş kaydı ve eklenti verileri (uydurma) ---
function ornekItem() {
  return {
    id: 'd1',
    dosyaAdi: '2026-ABC-17 takbis.pdf',
    veri: {
      tapuKayit: {
        zeminTipi: 'Kat Mülkiyeti', tasinmazKimlikNo: '998877', ilIlce: 'ANKARA/ÇANKAYA', kurumAdi: 'Çankaya Tapu Müdürlüğü',
        mahalleKoy: 'ÖRNEK MAHALLESİ', mevkii: 'Bağlar', ciltSayfaNo: '12/345', kayitDurum: 'Aktif', adaParsel: '1234/5',
        atYuzolcum: '1.250,00', bbNitelik: 'Mesken', bbBrut: '120,00', bbNet: '98,50', blokKatGiris: 'A/3/1/12',
        arsaPayPayda: '40/1250', anaTasinmazNitelik: 'Betonarme Apartman', zeminNo: '554433', anaCiltSayfaNo: '7/89',
      },
      mulkiyet: [
        { adSoyad: 'ÖRNEK KİŞİ BİR', babaAdi: 'BABA1', hisse: '1/2', edinmeSebebi: 'Satış', edinmeTarihi: '12-03-2015', edinmeYevmiye: '4567' },
        { malik: 'ÖRNEK KİŞİ İKİ', babaAdi: 'BABA2', hisse: '1/2', edinmeSebebi: 'İntikal', edinmeTarihi: '01-02-2020', edinmeYevmiye: '890' },
      ],
      tasinmazSerhBeyan: [
        { tur: 'Beyan', aciklama: 'Yönetim planı beyanı (01.01.2010 tarih, 11 yevmiye)', yevmiye: '11' },
        { tur: 'Şerh', aciklama: 'İcrai Haciz: Örnek İcra Dairesi 2024/123 dosya (05.05.2024 tarih, 222 yevmiye)', yevmiye: '222' },
      ],
      mulkiyetSerhBeyan: [],
      ipotekler: [{
        alacakli: 'ÖRNEK BANKASI A.Ş. VKN:1111111111', borc: '2500000.00 TL', faiz: 'Değişken', dereceSira: '1/0',
        tarih: '10-10-2021', yevmiye: '3333', rehinSerh: [{ tur: 'Şerh', aciklama: 'Rehin şerhi örneği (11.10.2021 tarih, 3334 yevmiye)', yevmiye: '3334' }],
      }],
    },
    bolumler: {
      bolge: '<div>Bölge <b>konut</b> ağırlıklı.</div><div>İkinci&nbsp;satır</div>',
      teknik: '<ul><li>Asansör</li><li>Kalorifer</li></ul>', iskan: '<div>İskanlı.</div>', imar: '<div>Konut alanı.</div>',
      olumlu: '<div>Merkezi konum</div>', olumsuz: '<div>Otopark yok</div>', fiyatlandirma: '<div>Pazar yaklaşımı.</div>',
      emsaller: '<div>3 emsal incelendi.</div>', emsalAciklama: '<div>Emsaller aynı sokakta.</div>',
    },
    konum: { pafta: 'F12-A', merkez: { lat: 39.9123456, lon: 32.8543219 }, adres: { adres: 'OSM adresi' } },
    uavt: '1234567890', uavtAdres: 'Örnek Mah. 1. Sok. No:3 İç Kapı:12',
  };
}
function ornekEkVeri() {
  return {
    emsal: {
      satirlar: [
        { no: '1', adres: 'Örnek Sok. 5', nitelik: 'Mesken', alan: '110', fiyat: '5.500.000 TL', birimFiyat: '50.000 TL', duzeltmeYuzde: '%5', duzeltilmisBirim: '52.500 TL', tarih: '11.2026', kaynak: 'İlan' },
        { no: '2', adres: 'Örnek Cad. 9', nitelik: 'Mesken', alan: '125', fiyat: '6.000.000 TL', birimFiyat: '48.000 TL', duzeltmeYuzde: '%-2', duzeltilmisBirim: '47.040 TL', tarih: '10.2026', kaynak: 'Emlakçı' },
      ],
      ozet: { emsalSayisi: '2', ortalama: '49.770 TL', medyan: '49.770 TL', enDusuk: '47.040 TL', enYuksek: '52.500 TL', onerilenBirim: '50.000 TL', konuAlan: '120', tahminiDeger: '6.000.000 TL', tahminiDegerYazi: 'Altımilyon Türk Lirası' },
    },
    kolaj: { fotograflar: [
      { baslik: 'Ön cephe', dataUrl: dataUrl(JPEG, 'jpeg'), en: 48, boy: 36 },
      { baslik: 'Salon', dataUrl: dataUrl(PNG, 'png'), en: 30, boy: 40 },
      { baslik: 'Mutfak', dataUrl: dataUrl(JPEG, 'jpeg'), en: 48, boy: 36 },
    ] },
    karsilastir: {
      onceki: { dosyaAdi: 'eski-takbis.pdf', tarih: '01.06.2026' },
      eklenen: [{ tur: 'Şerh', aciklama: 'Yeni haciz kaydı' }], kalkan: [{ tur: 'Beyan', aciklama: 'Eski beyan' }],
      degisen: [{ alan: 'Hisse', eski: '1/1', yeni: '1/2' }], ozet: '1 kayıt eklendi, 1 kayıt kalktı.',
    },
    imar: { fonksiyon: 'Konut', taks: '0,30', kaks: '1,50', emsal: '1,50', hmax: '15,50 m', katAdedi: '5', nizam: 'Ayrık', cekmeler: 'Ön 5 m, yan 3 m', planTarihi: '12.04.2019', planOlcegi: '1/1000', planNotlari: 'Plan notu örneği', kaynak: 'Belediye e-imar' },
  };
}
// index.html'deki yardımcıların sade karşılıkları (modelin eşlemesini sınamak için yeterli)
const sahteYardimci = {
  trPara: (b) => `${String(b).replace(/\.00\s*TL$/, '')} TL`,
  ipotekStandart: (ip) => `${ip.alacakli.replace(/\s*VKN:.*$/, '')} lehine 1. dereceden ipotek mevcuttur.`,
  raporMetni: () => 'TAPU TAKYİDAT BİLGİLERİ\nBeyanlar Hanesinde:\n-Yönetim planı beyanı',
  takyidatKumeleri: (v) => ({
    beyanlar: v.tasinmazSerhBeyan.filter((e) => e.tur === 'Beyan'),
    serhler: v.tasinmazSerhBeyan.filter((e) => e.tur !== 'Beyan'),
    rehinS: v.ipotekler.flatMap((i) => i.rehinSerh || []),
    icrai: 1, ihtiyati: 0, kamu: 2,
  }),
  riskKarnesi: () => ({
    soz: 'Devre engel var', not: 'Devri engelleyici kayıt bulundu', kanaat: 'Taşınmaz üzerinde 1 adet icrai haciz bulunmaktadır.',
    engel: [{ ad: 'İcrai haciz', aciklama: 'İcrai Haciz: Örnek İcra Dairesi 2024/123', yevmiye: '222' }],
    etki: [{ ad: 'İpotek', aciklama: 'Örnek Bankası lehine ipotek', yevmiye: '3333' }],
    incele: [{ ad: 'Sınıflandırılamadı', aciklama: 'Rehin şerhi örneği', yevmiye: '3334' }],
    sart: [{ ad: 'Aile konutu şerhi', aciklama: 'Aile konutu örneği', yevmiye: '3335' }],
    ipotekAdet: 1, ipotekYuku: '2.500.000 TL',
  }),
};

// public/js/sablon.js sayfa olmadan (Node vm içinde) yüklenir; yalnızca saf işlevler kullanılır
function arayuzYukle() {
  const kod = fs.readFileSync(path.join(KOK, 'public/js/sablon.js'), 'utf8');
  const kayitlar = [];
  const pencere = { TakbisEk: { kaydet: (e) => kayitlar.push(e), dinle() {} } };
  vm.runInNewContext(kod, { window: pencere, console });
  return { ...pencere.TakbisSablon, kayitlar };
}
test('arayüz modeli: yardimci.kayitMetni varsa beyan/şerh açıklaması tarafları da içerir', () => {
  const { modelKur } = arayuzYukle();
  const y = { ...sahteYardimci, kayitMetni: (e) => `${e.aciklama} Lehtar: Deneme Kişi` };
  const m = JSON.parse(JSON.stringify(modelKur(ornekItem(), { yardimci: y, ekVeri: ornekEkVeri() })));
  const hepsi = [...m.takyidat.beyanlar, ...m.takyidat.serhler];
  assert.ok(hepsi.length > 0);
  for (const e of hepsi) assert.match(e.aciklama, /Lehtar: Deneme Kişi$/);
});

function arayuzModeli() {
  const { modelKur } = arayuzYukle();
  // HTTP üzerinden gider gibi JSON'dan geçir (vm bağlamının nesneleri de sadeleşir)
  return JSON.parse(JSON.stringify(modelKur(ornekItem(), { yardimci: sahteYardimci, ekVeri: ornekEkVeri() })));
}

async function basitSablon(paragraflar) {
  const d = new Document({ sections: [{ children: paragraflar.map((t) => new Paragraph({ children: [new TextRun(t)] })) }] });
  return Packer.toBuffer(d);
}
// Gövdeye ham XML ekleyerek şablon (sınır denemeleri için)
async function govdeliSablon(govdeXml) {
  const z = new PizZip(await basitSablon(['x']));
  z.file('word/document.xml', z.file('word/document.xml').asText().replace('<w:body>', `<w:body>${govdeXml}`));
  return z.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}
const par = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
// Merkez dizindeki (ve istenirse yerel başlıktaki) bir girdi alanını değiştir
function girdiYamala(buf, parca, fn) {
  const imza = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  for (let i = buf.indexOf(imza); i >= 0; i = buf.indexOf(imza, i + 4)) {
    if (buf.toString('utf8', i + 46, i + 46 + buf.readUInt16LE(i + 28)) === parca) { fn(i, buf.readUInt32LE(i + 42)); return buf; }
  }
  throw new Error('parça yok: ' + parca);
}
const fotoVerisi = (liste) => liste.map(([baslik, buf, tur]) => ({ baslik, dataUrl: dataUrl(buf, tur) }));
const tabloBasliklari = (xml) => [...xml.matchAll(/<w:sz w:val="18"\/><w:szCs w:val="18"\/><\/w:rPr><w:t xml:space="preserve">([^<]*)</g)].map((m) => m[1]);
// document.xml → paragraf ve satır sonlarıyla düz metin
function belgeMetni(buf, parca = 'word/document.xml') {
  return new PizZip(buf).file(parca).asText()
    .replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
function hataBekle(fn, durum, ...parcalar) {
  try { fn(); } catch (e) {
    assert.ok(e instanceof SablonHatasi, `SablonHatasi bekleniyordu: ${e && e.message}`);
    assert.equal(e.durum, durum);
    const metin = [e.message, ...e.hatalar].join(' | ');
    for (const p of parcalar) assert.ok(metin.includes(p), `"${p}" iletide yok: ${metin}`);
    return e;
  }
  assert.fail('hata bekleniyordu');
}

// ---------------------------------------------------------------------------
// Örnek şablon
// ---------------------------------------------------------------------------
test('örnek şablon katalogdaki TÜM etiketleri içerir', async () => {
  // Satır döngüsü satırın tamamını kapsar (açılış hangi hücrede olursa olsun): tarama için
  // açılış satır başına, kapanış satır sonuna alınır.
  const xml = new PizZip(await ornekSablon()).file('word/document.xml').asText();
  const metin = xml.replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, (satir) => {
    const t = satir.replace(/<[^>]+>/g, '');
    const ac = t.match(/\{\{#([^{}]+)\}\}/);
    if (!ac || !t.includes(`{{/${ac[1]}}}`)) return t;
    return `{{#${ac[1]}}}${t.replace(ac[0], '').replace(`{{/${ac[1]}}}`, '')}{{/${ac[1]}}}`;
  }).replace(/<[^>]+>/g, '');
  const katalog = new Set(katalogYollari());
  const yigin = [];
  const gorulen = new Set();
  const tamYol = (ad) => {
    for (let i = yigin.length - 1; i >= 0; i--) if (katalog.has(`${yigin[i]}.${ad}`)) return `${yigin[i]}.${ad}`;
    return ad;
  };
  for (const [, onek, ad] of metin.matchAll(/\{\{([#^/@]?)([^{}]*?)\}\}/g)) {
    if (onek === '/') {
      const acik = yigin.pop();
      assert.ok(acik === ad || acik.endsWith(`.${ad}`), `{{/${ad}}} yanlış bloğu kapatıyor (${acik})`);
      continue;
    }
    if (onek === '@') { gorulen.add('@' + ad); continue; }
    const yol = tamYol(ad);
    gorulen.add(yol);
    if (onek) yigin.push(yol);
  }
  assert.equal(yigin.length, 0, 'açık kalan blok var');
  const eksik = [...katalog].filter((y) => !gorulen.has(y));
  assert.deepEqual(eksik, [], `örnek şablonda gösterilmeyen etiketler: ${eksik.join(', ')}`);
});

test('örnek şablon arayüzün veri modeliyle eksiksiz dolar', async () => {
  const veri = arayuzModeli();
  const { buffer, uyarilar, bilinmeyen } = sablonDoldur(await ornekSablon(), veri);
  assert.deepEqual(uyarilar, []);
  assert.deepEqual(bilinmeyen, []);
  const metin = belgeMetni(buffer);
  assert.doesNotMatch(metin, /\{\{|\}\}/, 'doldurulmamış etiket kaldı');
  assert.doesNotMatch(metin, /NASIL KULLANILIR|diğerini silin/, 'şablon notu rapora girmemeli');
  assert.doesNotMatch(metin, /undefined|\[object Object\]/);
  for (const beklenen of [
    '2026-ABC-17', 'ANKARA / ÇANKAYA', '1234 / 5', 'Blok: A    Kat: 3    Giriş: 1    B.B. No: 12', 'Brüt: 120,00    Net: 98,50', '40/1250', 'F12-A', '39.912346, 32.854322',
    'Örnek Mah. 1. Sok. No:3 İç Kapı:12', '1234567890',
    'ÖRNEK KİŞİ BİR', 'ÖRNEK KİŞİ İKİ', '12.03.2015', 'ÖRNEK KİŞİ BİR (1/2), ÖRNEK KİŞİ İKİ (1/2)',
    '-Yönetim planı beyanı (01.01.2010 tarih, 11 yevmiye)', 'Örnek İcra Dairesi 2024/123',
    'Taşınmaz üzerinde 1 adet icrai haciz, 0 adet ihtiyati haciz ve 2 adet kamu haczi', 'ÖRNEK BANKASI A.Ş. lehine 1. dereceden ipotek',
    '2500000 TL', '10.10.2021', 'Rehin şerhi örneği',
    'Devre engel var — Devri engelleyici kayıt bulundu', '1 kayıt, toplam 2.500.000 TL', 'Belgede devri yasaklayan kayıt bulunmaktadır',
    'Sınıflandırılamadı', 'İncele',
    'Bölge konut ağırlıklı.\nİkinci satır', '• Asansör\n• Kalorifer', 'Otopark yok', 'Pazar yaklaşımı.',
    'Konut', '0,30 / 1,50 / 1,50', 'Belediye e-imar', 'Örnek Cad. 9', '47.040 TL', 'Altımilyon Türk Lirası',
    'eski-takbis.pdf (01.06.2026)', '+ Şerh: Yeni haciz kaydı', '− Beyan: Eski beyan', '1/1',
    '1. Ön cephe', '2. Salon', '3. Mutfak',
  ]) assert.ok(metin.includes(beklenen), `çıktıda yok: ${beklenen}`);
  // Malik tablosunda satır çoğalır ve {{$sira}} numaralar
  assert.match(metin, /\n1\nÖRNEK KİŞİ BİR\n/);
  assert.match(metin, /\n2\nÖRNEK KİŞİ İKİ\n/);
  // Koşullar: "yok" metinleri ve boş koşul paragrafları kalmaz
  for (const yok of ['bulunmamaktadır.', 'sorgulanmamıştır', 'girilmemiştir', 'doldurulmamıştır', 'eklenmemiştir', 'yapılmamıştır']) {
    assert.ok(!metin.includes(yok), `doluyken görünmemeli: ${yok}`);
  }
  // Takyidat metni satır sonlarını korur
  assert.ok(metin.includes('TAPU TAKYİDAT BİLGİLERİ\nBeyanlar Hanesinde:\n-Yönetim planı beyanı'));
});

test('fotoğraflar media, ilişki ve içerik türü kayıtlarıyla 2 sütunlu tabloya yerleşir', async () => {
  const { buffer } = sablonDoldur(await ornekSablon(), arayuzModeli());
  const zip = new PizZip(buffer);
  const medya = Object.keys(zip.files).filter((f) => f.startsWith('word/media/tkfoto')).sort();
  assert.deepEqual(medya, ['word/media/tkfoto1.jpeg', 'word/media/tkfoto2.png', 'word/media/tkfoto3.jpeg']);
  assert.ok(zip.file('word/media/tkfoto1.jpeg').asNodeBuffer().equals(JPEG));
  const rels = zip.file('word/_rels/document.xml.rels').asText();
  for (const [i, ad] of [[1, 'tkfoto1.jpeg'], [2, 'tkfoto2.png'], [3, 'tkfoto3.jpeg']]) {
    assert.match(rels, new RegExp(`Id="rIdTkFoto${i}"[^>]*relationships/image"[^>]*Target="media/${ad.replace('.', '\\.')}"`));
  }
  const turler = zip.file('[Content_Types].xml').asText();
  assert.match(turler, /<Default\b[^>]*Extension="jpeg"/);
  assert.match(turler, /<Default\b[^>]*Extension="png"/);
  const xml = zip.file('word/document.xml').asText();
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 3);
  for (let i = 1; i <= 3; i++) assert.ok(xml.includes(`r:embed="rIdTkFoto${i}"`));
  // 2 sütunlu tablo: 3 fotoğraf → 2 satır, son hücre boş
  const tablo = xml.slice(xml.lastIndexOf('<w:tbl>', xml.indexOf('rIdTkFoto1')), xml.indexOf('</w:tbl>', xml.indexOf('rIdTkFoto3')));
  assert.equal((tablo.match(/<w:gridCol /g) || []).length, 2);
  assert.equal((tablo.match(/<w:tr>/g) || []).length, 2);
  // Boyut görselden okunur: yatay JPEG genişliği dolu, dikey PNG daha dar
  const olcu = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(Math.abs(olcu[0][1] / olcu[0][0] - 36 / 48) < 0.01);
  assert.ok(olcu[1][0] < olcu[0][0] && Math.abs(olcu[1][1] / olcu[1][0] - 40 / 30) < 0.01);
  // docPr kimlikleri tekil
  const kimlikler = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(kimlikler).size, kimlikler.length);
});

test('örnek şablon: malik ya da Kütük Özeti maddesi yoksa yalnızca başlıktan oluşan tablo kalmaz', async () => {
  const model = arayuzModeli();
  const bos = { ...model, malikler: [], malikVar: false, kutukOzeti: { ...model.kutukOzeti, maddeler: [] } };
  const metin = belgeMetni(sablonDoldur(await ornekSablon(), bos).buffer);
  const xml = new PizZip(sablonDoldur(await ornekSablon(), bos).buffer).file('word/document.xml').asText();
  const basliklar = tabloBasliklari(xml);
  assert.ok(!basliklar.includes('Edinme Sebebi'), 'malik tablosu kalmamalı');
  assert.ok(!basliklar.includes('Yevmiye') || basliklar.filter((b) => b === 'Yevmiye').length === 1, 'madde tablosu kalmamalı');
  assert.ok(!(basliklar.includes('Kayıt') && basliklar.includes('Açıklama')), `madde tablosu başlığı kalmamalı: ${basliklar.join(' | ')}`);
  assert.ok(metin.includes('Malik bilgisi belgeden okunamamıştır.'));
  // Doluyken iki tablo da çıkar
  const dolu = tabloBasliklari(new PizZip(sablonDoldur(await ornekSablon(), model).buffer).file('word/document.xml').asText());
  assert.ok(dolu.includes('Edinme Sebebi') && dolu.includes('Kayıt') && dolu.includes('Açıklama'), dolu.join(' | '));
  assert.equal(turetilenKosullar({}).maddeVar, false);
  assert.equal(turetilenKosullar({ kutukOzeti: { maddeler: [{}] } }).maddeVar, true);
});

test('örnek şablon: okunamayan belgede "… kaydı bulunmamaktadır" yazılmaz, uyarı yazılır', async () => {
  // Taranmış ya da TAKBİS olmayan belge: listeler boştur ama "kayıt yok" demek değildir. Word raporu ve
  // hazır metin "okunamamıştır" diyordu; örnek şablonun dökümü ise dört satır "bulunmamaktadır" yazıyordu
  const model = arayuzModeli();
  const okunamayan = {
    ...model, okunamadi: true,
    takyidat: { metin: 'Belgedeki takyidat kayıtları otomatik olarak okunamamıştır.', beyanlar: [], serhler: [], rehinler: [], rehinSerhleri: [], icraiHaciz: 0, ihtiyatiHaciz: 0 },
    ipotekVar: false, haczVar: false, beyanVar: false, serhVar: false, rehinSerhiVar: false,
  };
  const { buffer, bilinmeyen } = sablonDoldur(await ornekSablon(), okunamayan);
  assert.deepEqual(bilinmeyen, [], 'okunamadi katalogdadır');
  const metin = belgeMetni(buffer);
  assert.doesNotMatch(metin, /kaydı bulunmamaktadır/);
  assert.match(metin, /Belgedeki takyidat kayıtları otomatik olarak okunamamıştır; aşağıdaki hanelerde kayıt görünmemesi/);
  assert.doesNotMatch(metin, /\{\{|\}\}/);
  // Okunan (boş) belgede "bulunmamaktadır" satırları durur, uyarı yoktur
  const okunan = belgeMetni(sablonDoldur(await ornekSablon(), { ...okunamayan, okunamadi: false }).buffer);
  for (const t of ['Herhangi bir beyan kaydı bulunmamaktadır.', 'Herhangi bir şerh kaydı bulunmamaktadır.',
    'Herhangi bir rehin (ipotek) kaydı bulunmamaktadır.', 'Rehinlere ait herhangi bir şerh kaydı bulunmamaktadır.']) assert.ok(okunan.includes(t), t);
  assert.doesNotMatch(okunan, /otomatik olarak okunamamıştır; aşağıdaki/);
});

test('boş veriyle de bozulmadan dolar; "yok" metinleri görünür', async () => {
  const { buffer, bilinmeyen } = sablonDoldur(await ornekSablon(), {});
  assert.deepEqual(bilinmeyen, []);
  const metin = belgeMetni(buffer);
  assert.doesNotMatch(metin, /\{\{|\}\}|undefined/);
  for (const t of ['Herhangi bir beyan kaydı bulunmamaktadır.', 'Konum bilgisi (TKGM) sorgulanmamıştır.', 'Fotoğraf eklenmemiştir.',
    'Önceki bir belgeyle karşılaştırma yapılmamıştır.', 'Emsal tablosu doldurulmamıştır.']) assert.ok(metin.includes(t), t);
  assert.equal(Object.keys(new PizZip(buffer).files).filter((f) => f.includes('tkfoto')).length, 0);
});

// ---------------------------------------------------------------------------
// Ayrıştırıcı: noktalı yol, üst kapsam, $sira, dizi öğesi, değer biçimleri
// ---------------------------------------------------------------------------
test('noktalı yol, döngüde üst kapsam, $sira ve dizi öğesi', async () => {
  const sablon = await basitSablon([
    'Ada {{tapu.ada}} parsel {{tapu.parsel}}',
    '{{#malikler}}',
    '{{$sira}}) {{ad}} [{{tapu.ada}}] {{#kosul}}<{{$sira}}>{{/kosul}}',
    '{{/malikler}}',
    'İlk: {{malikler.0.ad}} | ipotek: {{ipotekVar}} | sayı: {{sayi}} | sıfır: {{sifir}} | liste: {{liste}}',
    '{{^bos}}boş liste{{/bos}}',
  ]);
  const { buffer, bilinmeyen } = sablonDoldur(sablon, {
    tapu: { ada: '101', parsel: '7' }, kosul: true, ipotekVar: false, sayi: 3, sifir: 0, liste: [{ aciklama: 'a' }, 'b'], bos: [],
    malikler: [{ ad: 'X' }, { ad: 'Y' }],
  });
  const metin = belgeMetni(buffer);
  assert.ok(metin.includes('Ada 101 parsel 7'));
  assert.ok(metin.includes('1) X [101] <1>\n2) Y [101] <2>'));
  assert.ok(metin.includes('İlk: X | ipotek: Hayır | sayı: 3 | sıfır: 0 | liste: a\nb'));
  assert.ok(metin.includes('boş liste'));
  // "kosul", "sayi" gibi katalog dışı adlar uyarıya düşer (yazım hatası olabilir)
  assert.ok(bilinmeyen.some((b) => b.etiket === '{{sayi}}'));
  assert.ok(!bilinmeyen.some((b) => b.etiket === '{{tapu.ada}}' || b.etiket === '{{malikler.0.ad}}'));
});

test('tanınmayan etiket uyarısı en yakın doğru yazımı önerir; grup etiketi uyarılır', async () => {
  const sablon = await basitSablon(['{{tapu.adaa}} {{tapu.ilçe}} {{#Malikler}}{{/Malikler}} {{tapu}} {{uzmanAdi}}']);
  const { buffer, bilinmeyen, uyarilar } = sablonDoldur(sablon, { tapu: { ada: '1' } });
  const bul = (e) => bilinmeyen.find((b) => b.etiket === e);
  assert.equal(bul('{{tapu.adaa}}').oneri, '{{tapu.ada}}');
  assert.equal(bul('{{tapu.ilçe}}').oneri, '{{tapu.ilce}}');
  assert.equal(bul('{{#Malikler}}').oneri, '{{#malikler}}');
  assert.ok(bul('{{uzmanAdi}}'));
  assert.ok(uyarilar.some((u) => u.startsWith('{{tapu}} bir grup adı')));
  assert.doesNotMatch(belgeMetni(buffer), /\{\{|object/);
});

// Bütçenin erken kestiği, geçen süreyle değil yapılan İŞLE ölçülür: döngülerin dolaştığı dizi
// öğeleri sayılır. Süre ölçümü yoğun ya da kotalı bir derleme makinesinde (Docker test aşaması,
// paylaşılan VPS) yanlış alarm veriyordu.
function sayanDizi(n) {
  const sayac = { okunan: 0 };
  const dizi = new Proxy(Array.from({ length: n }, () => ({})), {
    get(hedef, ad, alici) {
      if (typeof ad === 'string' && /^\d+$/.test(ad)) sayac.okunan++;
      return Reflect.get(hedef, ad, alici);
    },
  });
  return { dizi, sayac };
}

test('iç içe döngülerle şişirilen şablon iş bütçesinde kesilir (413)', async () => {
  const sablon = await basitSablon(['{{#a}}{{#a}}{{#a}}x{{/a}}{{/a}}{{/a}}']);
  const { dizi, sayac } = sayanDizi(100);
  hataBekle(() => sablonDoldur(sablon, { a: dizi }), 413, 'olağan dışı büyük');
  // Bütçesiz doldurma 100 + 100² + 100³ ≈ 1.010.100 öğe dolaşırdı; iş bütçesi (100.000) ondan çok önce keser
  assert.ok(sayac.okunan < 250000, `bütçe erken kesmeli (${sayac.okunan} öğe dolaşıldı)`);
  // Olağan boyutta veri sorunsuz
  const { buffer } = sablonDoldur(sablon, { a: [{}, {}] });
  assert.ok(belgeMetni(buffer).includes('xxxxxxxx'));
});

test('etiketsiz belge olduğu gibi döner ve uyarılır', async () => {
  const { uyarilar } = sablonDoldur(await basitSablon(['Düz metin']), {});
  assert.ok(uyarilar[0].includes('hiç {{…}} etiketi bulunamadı'));
});

// ---------------------------------------------------------------------------
// Bozuk şablon → Türkçe, etiket adıyla 400
// ---------------------------------------------------------------------------
test('şablon hataları Türkçe ve etiket adıyla bildirilir (400)', async () => {
  const durumlar = [
    [['{{#malikler}}', '{{ad}}'], '{{#malikler}} bloğu kapatılmamış', '{{/malikler}}'],
    [['x {{/malikler}}'], '{{/malikler}} kapanışının açılışı yok'],
    [['{{#a}}', 'x', '{{/b}}'], '{{#a}} bloğu {{/b}} ile kapatılmış'],
    [['{{tapu.ada'], '{{tapu.ada etiketi kapatılmamış'],
    [['tapu.ada}} x'], 'tapu.ada}} etiketinin açılışı yok'],
    [['{{tapu ada}}'], '{{tapu ada}} etiketi anlaşılamadı', 'boşluk'],
    [['{{%resim}}'], '{{%resim}}', '{{@fotograflar}}'],
    [['{{tapu.ada | upper}}'], 'Süzgeç'],
    [['{{a+b}}'], 'İşlem'],
    [['{{}}'], 'içi boş'],
    [['Fotoğraflar: {{@fotograflar}}'], '{{@fotograflar}} etiketi paragrafta tek başına'],
    [['{{@resim}}'], 'yalnızca {{@fotograflar}}'],
  ];
  for (const [paragraflar, ...beklenen] of durumlar) {
    const b = await basitSablon(paragraflar);
    hataBekle(() => sablonDoldur(b, {}), 400, ...beklenen);
  }
  // Birden çok hata tek yanıtta listelenir
  const coklu = await basitSablon(['{{#malikler}}', '{{tapu ada}}']);
  const e = hataBekle(() => sablonDoldur(coklu, {}), 400, 'Şablonda 2 sorun bulundu.');
  assert.equal(e.hatalar.length, 2);
});

test('dosya denetimi: docx olmayan, gövdesiz, 5 MB üstü ve zip bombası', async () => {
  hataBekle(() => sablonDoldur(Buffer.alloc(0), {}), 400, 'boş');
  hataBekle(() => sablonDoldur(Buffer.from('%PDF-1.4 sahte'), {}), 400, 'Word (.docx) belgesi değil');
  hataBekle(() => sablonDoldur(Buffer.from('PK\x03\x04bozuk-zip-verisi'), {}), 400, 'açılamadı');
  const zipsiz = new PizZip(); zipsiz.file('notlar.txt', 'merhaba');
  hataBekle(() => sablonDoldur(zipsiz.generate({ type: 'nodebuffer' }), {}), 400, 'word/document.xml');
  const buyuk = Buffer.alloc(SABLON_AZAMI_BAYT + 1); buyuk.write('PK\x03\x04', 0, 'latin1');
  hataBekle(() => sablonDoldur(buyuk, {}), 413, '5 MB');
  const duz = await basitSablon(['x']);
  hataBekle(() => sablonDoldur(duz, null), 400, 'veri');
  // Merkez dizinindeki açılmış boyutu değiştir (zip bombası benzetimi; gerçekten açmadan)
  const boyutYaz = (buf, parca, boyut) => {
    const imza = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
    for (let i = buf.indexOf(imza); i >= 0; i = buf.indexOf(imza, i + 4)) {
      if (buf.toString('utf8', i + 46, i + 46 + buf.readUInt16LE(i + 28)) === parca) { buf.writeUInt32LE(boyut, i + 24); return buf; }
    }
    throw new Error('parça yok: ' + parca);
  };
  // Bildirilen açılmış toplam 60 MB'ı aşarsa hiçbir şey açılmadan reddedilir
  const sisik = boyutYaz(await basitSablon(['x']), 'word/styles.xml', 61 * 1024 * 1024);
  hataBekle(() => sablonDoldur(sisik, {}), 413, 'çok büyük');
  // Boyutunu küçük gösteren (yalan söyleyen) parça: zlib bildirilen sınırda keser
  const yalanci = boyutYaz(await basitSablon(['x'.repeat(5000)]), 'word/document.xml', 100);
  hataBekle(() => sablonDoldur(yalanci, {}), 400, 'olağan dışı sıkıştırılmış');
});

test('zip bombası: adı .xml olmayan ama XML türüyle bildirilen parça da gerçek boyutuyla sınanır', async () => {
  // docxtemplater, [Content_Types].xml'de üst bilgi türüyle bildirilen her parçayı uzantısına
  // bakmadan açar. 8 MB'lık "a" dizisi, merkez dizinde ve yerel başlıkta 100 bayt gösterilir.
  const z = new PizZip(await basitSablon(['x']));
  z.file('[Content_Types].xml', z.file('[Content_Types].xml').asText().replace('</Types>',
    '<Override PartName="/word/ek9.bin" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>'));
  z.file('word/ek9.bin', `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>${'a'.repeat(8 * 1024 * 1024)}</w:t></w:r></w:p></w:hdr>`);
  const buf = z.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
  girdiYamala(buf, 'word/ek9.bin', (i, yerel) => { buf.writeUInt32LE(100, i + 24); buf.writeUInt32LE(100, yerel + 22); });
  assert.ok(buf.length < 100 * 1024, 'sıkıştırılmış bomba küçük olmalı');
  // Açma işi sayılır (süre değil): hiçbir parça bildirilen boyunun bir bayt fazlasından öteye açılmaz
  const asilAc = zlib.inflateRawSync;
  const sinirlar = [];
  zlib.inflateRawSync = (veri, secenek) => { sinirlar.push(secenek && secenek.maxOutputLength); return asilAc(veri, secenek); };
  try {
    hataBekle(() => sablonDoldur(buf, {}), 400, 'olağan dışı sıkıştırılmış');
  } finally {
    zlib.inflateRawSync = asilAc;
  }
  assert.ok(sinirlar.length > 0 && sinirlar.every((n) => Number.isFinite(n) && n <= 1024 * 1024),
    `parça açılmadan reddedilmeli (açma sınırları: ${sinirlar.join(', ')})`);
  // Desteklenmeyen sıkıştırma yöntemi (ör. bzip2 = 12) açılmaya çalışılmaz (PizZip paketi
  // yüklerken reddeder; motorun kendi denetimi ikinci emniyettir)
  const bz = Buffer.from(await basitSablon(['x']));
  girdiYamala(bz, 'word/styles.xml', (i, yerel) => { bz.writeUInt16LE(12, i + 10); bz.writeUInt16LE(12, yerel + 8); });
  hataBekle(() => sablonDoldur(bz, {}), 400, 'açılamadı');
});

test('derleme maliyeti sınırları: XML boyutu, öğe sayısı, etiket sayısı ve blok derinliği (413)', async () => {
  const lorem = par('Lorem ipsum dolor sit amet '.repeat(10));
  const buyuk = await govdeliSablon(lorem.repeat(Math.ceil(8.2 * 1048576 / lorem.length)));
  assert.ok(buyuk.length < SABLON_AZAMI_BAYT, 'sıkıştırılmış hâli 5 MB altında');
  hataBekle(() => sablonDoldur(buyuk, {}), 413, 'belge içeriği çok büyük');
  const ogeli = await govdeliSablon('<w:p/>'.repeat(410000));
  hataBekle(() => sablonDoldur(ogeli, {}), 413, 'olağan dışı karmaşık');
  const etiketli = await govdeliSablon(par('{{tapu.ada}}'.repeat(10001)));
  hataBekle(() => sablonDoldur(etiketli, {}), 413, 'olağan dışı sayıda etiket');
  // İç içe blok derinliği: docxtemplater'ın derlemesi derinlikle karesel büyür (2.000 düzey ≈ 9 sn).
  // Etiket koşulara bölünmüş olsa da sayılır.
  const derin = await govdeliSablon(par('{{#a}}'.repeat(41) + 'x' + '{{/a}}'.repeat(41)));
  hataBekle(() => sablonDoldur(derin, { a: true }), 413, 'derinlikte iç içe blok');
  const bolunmus = await govdeliSablon(`<w:p>${'<w:r><w:t>{{</w:t></w:r><w:r><w:t>#a}}</w:t></w:r>'.repeat(41)}${'<w:r><w:t>{{/a}}</w:t></w:r>'.repeat(41)}</w:p>`);
  hataBekle(() => sablonDoldur(bolunmus, { a: true }), 413, 'derinlikte iç içe blok');
  assert.ok(belgeMetni(sablonDoldur(await govdeliSablon(par('{{#a}}'.repeat(40) + 'x' + '{{/a}}'.repeat(40))), { a: true }).buffer).includes('x'));
  // Sınırların altında kalan büyük ama olağan şablon dolar
  const { buffer } = sablonDoldur(await govdeliSablon(par('Ada {{tapu.ada}}').repeat(3000) + lorem.repeat(5000)), { tapu: { ada: '7' } });
  assert.ok(belgeMetni(buffer).includes('Ada 7'));
});

test('çıktı bütçesi: tek düz döngünün gövdesi ve satır sonu çoğaltması sayılır (413)', async () => {
  // 8 KB'lık şablon, 6 KB'lık gövdeyi 5.000 kez yazdırmak ister (≈30 MB XML)
  const sablon = await govdeliSablon(`${par('{{#a}}')}${par('x'.repeat(6000))}${par('{{/a}}')}`);
  const { dizi, sayac } = sayanDizi(5000);
  hataBekle(() => sablonDoldur(sablon, { a: dizi }), 413, 'olağan dışı büyük');
  assert.equal(sayac.okunan, 0, `bütçe döngüye girmeden kesmeli (${sayac.okunan} öğe dolaşıldı)`);
  const { buffer } = sablonDoldur(sablon, { a: [{}, {}, {}] });
  assert.equal((belgeMetni(buffer).match(/x{6000}/g) || []).length, 3);
  // Her satır sonu koşuyu biçimiyle (w:rPr) yeniden açar: 200 KB'lık biçim × 200 satır ≈ 40 MB
  const rpr = await govdeliSablon(`<w:p><w:r><w:rPr><w:rFonts w:ascii="${'A'.repeat(200000)}"/></w:rPr><w:t>{{x}}</w:t></w:r></w:p>`);
  hataBekle(() => sablonDoldur(rpr, { x: 'a\n'.repeat(200) }), 413, 'olağan dışı büyük');
  assert.ok(belgeMetni(sablonDoldur(rpr, { x: 'bir\niki' }).buffer).includes('bir\niki'));
});

test('bozuk paket XML’i: xmldom uyarıları konsola/loga düşmez, şablon 400 ile reddedilir', async () => {
  const z = new PizZip(await basitSablon(['{{tapu.ada}}']));
  z.file('[Content_Types].xml', z.file('[Content_Types].xml').asText().replace('<Types ', '<Types musteri=GIZLI_ICERIK x="&TANIMSIZ;" '));
  const sablon = z.generate({ type: 'nodebuffer' });
  const yazilan = [];
  const asil = { error: console.error, warn: console.warn, log: console.log, stderr: process.stderr.write };
  console.error = console.warn = console.log = (...a) => { yazilan.push(a.join(' ')); };
  process.stderr.write = function (...a) { yazilan.push(String(a[0])); return true; };
  try {
    hataBekle(() => sablonDoldur(sablon, { tapu: { ada: '1' } }), 400, 'geçersiz XML');
  } finally {
    Object.assign(console, { error: asil.error, warn: asil.warn, log: asil.log });
    process.stderr.write = asil.stderr;
  }
  assert.deepEqual(yazilan, [], 'şablon içeriği loga yazılmamalı');
  // Çağrıdan sonra konsol eski hâline döner
  assert.equal(console.error, asil.error);
});

test('motor diske yazmaz ve konsola hiçbir şey yazmaz', async () => {
  const sablon = await ornekSablon();
  const yamalar = [];
  let yazma = 0, konsol = 0;
  for (const [nesne, ad] of [[fs, 'writeFile'], [fs, 'writeFileSync'], [fs, 'createWriteStream'], [fs, 'open'], [fs, 'openSync'], [fs.promises, 'writeFile'], [fs.promises, 'open']]) {
    const a = nesne[ad];
    nesne[ad] = function (...x) { yazma++; return a.apply(this, x); };
    yamalar.push(() => { nesne[ad] = a; });
  }
  for (const ad of ['log', 'warn', 'error', 'info']) {
    const a = console[ad];
    console[ad] = () => { konsol++; };
    yamalar.push(() => { console[ad] = a; });
  }
  try {
    sablonDoldur(sablon, arayuzModeli());
  } finally { yamalar.reverse().forEach((g) => g()); }
  assert.equal(yazma, 0);
  assert.equal(konsol, 0);
});

test('XML’de geçersiz karakterler (U+FFFE, U+FFFF, eşsiz vekil, denetim) temizlenir', async () => {
  const { buffer } = sablonDoldur(await ornekSablon(), {
    tapu: { ada: 'A\uFFFEB', parsel: 'C\uFFFFD', il: 'E\uD800F', ilce: 'G\u0001H\uDC00I' },
    takyidat: { metin: 'satır1\r\nsatır2\rsatır3' },
  });
  const zip = new PizZip(buffer);
  const ham = zip.file('word/document.xml').asNodeBuffer();
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(ham);   // bozuk UTF-8 olsaydı atardı
  assert.doesNotMatch(xml, /[\uFFFE\uFFFF\u0001]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  const metin = belgeMetni(buffer);
  for (const t of ['AB / CD', 'EF / GHI', 'satır1\nsatır2\nsatır3']) assert.ok(metin.includes(t), t);
  // Eşli vekil (emoji vb. düzlem dışı karakter) korunur
  assert.ok(belgeMetni(sablonDoldur(await basitSablon(['{{tapu.ada}}']), { tapu: { ada: 'x\u{1F3E0}y' } }).buffer).includes('x\u{1F3E0}y'));
});

// ---------------------------------------------------------------------------
// Etiket kapsamı: liste alanları yalnızca kendi döngülerinde
// ---------------------------------------------------------------------------
test('liste alanı döngü dışında yazılırsa nedeni ve doğru yazımı bildirilir', async () => {
  const sablon = await basitSablon([
    'A {{Malikler.0.ad}} B {{malikler.ad}} C {{ad}} D {{aciklama}} E {{takyidat.rehinler.borc}} F {{ada}} G {{$sira}}',
    '{{#malikler}}',
    '{{ad}} {{malikler.ad}} {{tapu.ada}} {{$sira}}',
    '{{/malikler}}',
    '{{#imar}}{{taks}}{{/imar}} {{#emsal.ozet}}{{ortalama}}{{/emsal.ozet}} {{malikler.0.ad}}',
    '{{#Malikler}}{{ad}}{{/Malikler}}',
    '{{#takyidat.rehinler}}{{borcc}}{{/takyidat.rehinler}}',
    '{{#sablonNotu}}{{ad}} {{yokBoyleBirSey}}{{/sablonNotu}}',
  ]);
  const { buffer, bilinmeyen } = sablonDoldur(sablon, { malikler: [{ ad: 'X' }], tapu: { ada: '5' }, takyidat: { rehinler: [] } });
  const bul = (e) => bilinmeyen.find((b) => b.etiket === e);
  assert.equal(bul('{{Malikler.0.ad}}').oneri, '{{malikler.0.ad}}');
  assert.equal(bul('{{malikler.ad}}').oneri, '{{malikler.0.ad}}');
  assert.match(bul('{{malikler.ad}}').neden, /yalnızca \{\{#malikler\}\} … \{\{\/malikler\}\} bloğunun içinde \{\{ad\}\} olarak ya da ilk kayıt için \{\{malikler\.0\.ad\}\}/);
  assert.match(bul('{{ad}}').neden, /\{\{#malikler\}\} ya da \{\{#kutukOzeti\.maddeler\}\}/);
  assert.match(bul('{{aciklama}}').neden, /Liste alanı/);
  assert.equal(bul('{{takyidat.rehinler.borc}}').oneri, '{{takyidat.rehinler.0.borc}}');
  assert.equal(bul('{{ada}}').oneri, '{{tapu.ada}}');
  assert.match(bul('{{$sira}}').neden, /döngü bloğunun/);
  assert.equal(bul('{{#Malikler}}').oneri, '{{#malikler}}');
  // Boş döngünün içindeki yazım hatası da yakalanır; öneri döngü öğesinin alanıdır
  assert.equal(bul('{{borcc}}').oneri, '{{borc}}');
  // Döngünün içinde, kendi alanına tam yolla erişmek de boş kalır: öneri {{ad}}
  const icerde = bilinmeyen.filter((b) => b.etiket === '{{malikler.ad}}');
  assert.equal(icerde.length, 1, 'aynı etiket bir kez listelenir');
  // Geçerli kullanımlar uyarı üretmez; yanlış yazılmış döngünün içi ayrıca uyarılmaz;
  // {{#sablonNotu}} açıklaması denetlenmez
  const etiketler = bilinmeyen.map((b) => b.etiket);
  for (const e of ['{{taks}}', '{{ortalama}}', '{{tapu.ada}}', '{{#imar}}', '{{#emsal.ozet}}', '{{yokBoyleBirSey}}']) assert.ok(!etiketler.includes(e), e);
  assert.equal(etiketler.filter((e) => e === '{{ad}}').length, 1);
  const metin = belgeMetni(buffer);
  assert.ok(metin.includes('X  5 1'), metin);
  assert.doesNotMatch(metin, /yokBoyleBirSey/);
});

// ---------------------------------------------------------------------------
// Fotoğraflar: liste/tablo tutarlılığı, üst bilgi, rId çakışması, hücre genişliği
// ---------------------------------------------------------------------------
test('fotoğraf listesi, tablo ve fotografVar yalnızca belgeye yerleşen fotoğraflara dayanır', async () => {
  const sablon = await basitSablon(['{{@fotograflar}}', '{{#fotograflar}}{{$sira}}. {{baslik}} | {{/fotograflar}}', 'VAR:{{fotografVar}}']);
  const gif = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  const r = sablonDoldur(sablon, { fotografVar: true, fotograflar: [{ baslik: 'gif', dataUrl: gif }, { baslik: '', dataUrl: dataUrl(JPEG, 'jpeg') }, { baslik: 'üç', dataUrl: dataUrl(PNG, 'png') }] });
  const xml = new PizZip(r.buffer).file('word/document.xml').asText();
  assert.deepEqual(tabloBasliklari(xml), ['Fotoğraf 1', 'üç']);
  assert.ok(belgeMetni(r.buffer).includes('1. Fotoğraf 1 | 2. üç | '));
  assert.deepEqual(r.uyarilar, ['1 fotoğraf okunamadığı ya da desteklenmeyen biçimde olduğu için eklenmedi (JPEG ve PNG desteklenir).']);
  // Hiçbiri yerleşmezse fotografVar yanlıştır: örnek şablonda "Fotoğraf eklenmemiştir." görünür
  const hic = sablonDoldur(await ornekSablon(), { fotografVar: true, fotograflar: [{ baslik: 'a', dataUrl: gif }] });
  assert.ok(belgeMetni(hic.buffer).includes('Fotoğraf eklenmemiştir.'));
  assert.equal(Object.keys(new PizZip(hic.buffer).files).filter((f) => f.includes('tkfoto')).length, 0);
  // Sayı sınırı kendi iletisiyle bildirilir
  const cok = sablonDoldur(sablon, { fotograflar: Array.from({ length: 62 }, (_, i) => ({ baslik: `F${i}`, dataUrl: dataUrl(JPEG, 'jpeg') })) });
  assert.deepEqual(cok.uyarilar, ['Rapora en çok 60 fotoğraf eklenebilir; 2 fotoğraf eklenmedi.']);
  assert.ok(belgeMetni(cok.buffer).includes('60. F59 | '));
  // Fotoğrafa değinmeyen şablonda fotoğraf uyarısı çıkmaz
  assert.deepEqual(sablonDoldur(await basitSablon(['{{tapu.ada}}']), { fotograflar: [{ dataUrl: gif }] }).uyarilar, []);
});

test('üst bilgideki {{@fotograflar}}: kendiliğinden kapanan .rels köküne ilişkiler eklenir', async () => {
  const d = new Document({ sections: [{
    headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun('{{@fotograflar}}')] })] }) },
    children: [new Paragraph({ children: [new TextRun('Gövde {{tapu.ada}}')] })],
  }] });
  const sablon = await Packer.toBuffer(d);
  const relsAd = Object.keys(new PizZip(sablon).files).find((f) => /^word\/_rels\/header\d+\.xml\.rels$/.test(f));
  assert.match(new PizZip(sablon).file(relsAd).asText(), /<Relationships\b[^>]*\/>/, 'docx kitaplığı boş ilişkiyi kendiliğinden kapanan yazar');
  const { buffer } = sablonDoldur(sablon, { tapu: { ada: '7' }, fotograflar: fotoVerisi([['Bir', JPEG, 'jpeg'], ['İki', PNG, 'png']]) });
  const zip = new PizZip(buffer);
  const baslikAd = relsAd.replace('_rels/', '').replace(/\.rels$/, '');
  const embed = [...zip.file(baslikAd).asText().matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(embed.length, 2);
  const rels = zip.file(relsAd).asText();
  for (const id of embed) {
    const hedef = (rels.match(new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`)) || [])[1];
    assert.ok(hedef && zip.file(`word/${hedef}`), `${id} ilişkisi ve görseli olmalı`);
  }
  assert.doesNotMatch(rels, /<Relationships\b[^>]*\/>/);
});

test('fotoğraflı bir çıktı yeniden şablon yapılınca yeni fotoğrafların kimliği eskilerle çakışmaz', async () => {
  // İlk çıktı: tkfoto1.jpeg, tkfoto2.jpeg, tkfoto3.png ve rIdTkFoto1..3
  const ilk = sablonDoldur(await basitSablon(['{{@fotograflar}}']), { fotograflar: fotoVerisi([['a', JPEG, 'jpeg'], ['b', JPEG, 'jpeg'], ['c', PNG, 'png']]) });
  const z = new PizZip(ilk.buffer);
  z.file('word/document.xml', z.file('word/document.xml').asText().replace(/(<w:sectPr[\s>])/, `${par('{{@fotograflar}}')}$1`));
  const { buffer } = sablonDoldur(z.generate({ type: 'nodebuffer' }), { fotograflar: fotoVerisi([['YENİ', JPEG, 'jpeg']]) });
  const zip = new PizZip(buffer);
  const xml = zip.file('word/document.xml').asText();
  const yeniId = xml.match(/descr="YENİ"[\s\S]*?r:embed="([^"]+)"/)[1];
  const rels = zip.file('word/_rels/document.xml.rels').asText();
  assert.equal((rels.match(new RegExp(`Id="${yeniId}"`, 'g')) || []).length, 1, 'kimlik tekil');
  const hedef = rels.match(new RegExp(`Id="${yeniId}"[^>]*Target="([^"]+)"`))[1];
  assert.ok(zip.file(`word/${hedef}`).asNodeBuffer().equals(JPEG), 'yeni fotoğraf kendi görseline bağlı');
  // Eski fotoğraflar eski görsellerinde kalır
  assert.ok(zip.file('word/media/tkfoto3.png').asNodeBuffer().equals(PNG));
});

test('tablo hücresindeki {{@fotograflar}} hücre genişliğine sığar (dar hücrede tek sütun)', async () => {
  const hucre = (en, t) => new TableCell({ width: { size: en, type: WidthType.DXA }, children: [new Paragraph({ children: [new TextRun(t)] })] });
  const d = new Document({ sections: [{ children: [
    new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: [6000, 3000], rows: [new TableRow({ children: [hucre(6000, 'Sol'), hucre(3000, '{{@fotograflar}}')] })] }),
    new Paragraph({ children: [new TextRun('{{@fotograflar}}')] }),
  ] }] });
  const { buffer } = sablonDoldur(await Packer.toBuffer(d), { fotograflar: fotoVerisi([['A', JPEG, 'jpeg'], ['B', JPEG, 'jpeg']]) });
  const xml = new PizZip(buffer).file('word/document.xml').asText();
  const tablolar = [...xml.matchAll(/<w:tbl><w:tblPr><w:tblW w:w="(\d+)"[\s\S]*?<\/w:tbl>/g)];
  assert.equal(tablolar.length, 2);
  const [icTablo, govdeTablo] = tablolar;
  assert.ok(Number(icTablo[1]) <= 3000 - 216, `iç tablo hücreye sığmalı (${icTablo[1]})`);
  assert.equal((icTablo[0].match(/<w:gridCol /g) || []).length, 1, 'dar hücrede tek sütun');
  for (const m of icTablo[0].matchAll(/<wp:extent cx="(\d+)"/g)) assert.ok(Number(m[1]) <= Number(icTablo[1]) * 635);
  assert.ok(Number(govdeTablo[1]) > 8000, 'gövdede sayfa genişliği');
  assert.equal((govdeTablo[0].match(/<w:gridCol /g) || []).length, 2);
});

// ---------------------------------------------------------------------------
// Arayüzün veri modeli (public/js/sablon.js) — katalogla eşleşme
// ---------------------------------------------------------------------------
test('arayüzün veri modeli katalogdaki her etikete değer üretir', () => {
  // Motorun doldururken veriden türettiği koşullar (maddeVar) da hesaba katılır: şablonun gördüğü kapsam
  const arayuz = arayuzModeli();
  const model = { ...arayuz, ...turetilenKosullar(arayuz) };
  const { yolDegeri } = arayuzYukle();
  // Tam okunmuş belgede YANLIŞ olması gereken koşullar (okunamayan belgede doğru olur)
  const tersKosullar = new Set(['okunamadi']);
  const bos = [];
  for (const g of ETIKET_GRUPLARI) {
    for (const e of g.etiketler) {
      if (e.tur === 'ozel') continue;
      if (e.tur === 'ham') { if (!model.fotograflar.length) bos.push(e.yol); continue; }
      const d = yolDegeri(model, e.yol);
      if (e.tur === 'kosul') { if (d !== !tersKosullar.has(e.yol)) bos.push(e.yol); continue; }
      if (e.tur === 'dongu') {
        if (!Array.isArray(d) || !d.length) { bos.push(e.yol); continue; }
        for (const a of e.alanlar) if (d[0][a.yol] == null || String(d[0][a.yol]) === '') bos.push(`${e.yol}.${a.yol}`);
        continue;
      }
      if (d == null || String(d) === '' || typeof d === 'object') bos.push(e.yol);
    }
  }
  assert.deepEqual(bos, [], `modelde boş kalan etiketler: ${bos.join(', ')}`);
  assert.equal(model.rapor.no, '2026-ABC-17');
  assert.deepEqual([model.tapu.il, model.tapu.ilce, model.tapu.ada, model.tapu.parsel], ['ANKARA', 'ÇANKAYA', '1234', '5']);
  assert.deepEqual([model.tapu.blok, model.tapu.kat, model.tapu.giris, model.tapu.bbNo], ['A', '3', '1', '12']);
  assert.equal(model.takyidat.rehinler[0].alacakli, 'ÖRNEK BANKASI A.Ş.', 'VKN rapora taşınmaz');
  assert.ok(model.fotograflar[0].dataUrl.startsWith('data:image/jpeg;base64,'));
});

test('arayüz eklentisi yalnızca kayıt yapar; sayfa yokken DOM’a dokunmaz', () => {
  const { kayitlar } = arayuzYukle();
  assert.equal(kayitlar.length, 1);
  assert.equal(kayitlar[0].ad, 'sablon');
  assert.equal(typeof kayitlar[0].dugme, 'function');
});

test('uzman editörü HTML’i düz metne çevrilir', () => {
  const { htmlDuzMetin } = arayuzYukle();
  assert.equal(htmlDuzMetin('<div>Bir</div><div><br></div><div>İki&nbsp;&amp;   <b>üç</b></div>'), 'Bir\n\nİki & üç');
  assert.equal(htmlDuzMetin('Giriş<ul><li>a</li><li>b <i>c</i></li></ul><ol><li>x</li><li>y</li></ol>Son'), 'Giriş\n• a\n• b c\n1. x\n2. y\nSon');
  assert.equal(htmlDuzMetin('<p>a<br>b</p><script>alert(1)</script><!-- not -->'), 'a\nb');
  assert.equal(htmlDuzMetin(undefined), '');
  // Word/Excel'den yapıştırılan tablo: hücreler " | " ile ayrılır, satırlar alt alta
  assert.equal(htmlDuzMetin('<table><tr><th>Oda</th><th>Alan</th></tr><tr><td>Salon</td><td>35 m²</td></tr></table>'), 'Oda | Alan\nSalon | 35 m²');
});

test('blok/kat/giriş ve eksik alanlar dayanıklı ayrışır', () => {
  const { modelKur } = arayuzYukle();
  const m = (bkg) => modelKur({ dosyaAdi: 'x.pdf', veri: { tapuKayit: { blokKatGiris: bkg } } }, {}).tapu;
  assert.deepEqual(['blok', 'kat', 'giris', 'bbNo'].map((k) => m('C/4. KAT//13')[k]), ['C', '4. KAT', '', '13']);
  assert.deepEqual(['blok', 'kat', 'giris', 'bbNo'].map((k) => m('')[k]), ['', '', '', '']);
  // Eski geçmiş kaydı: yeni alanlar yok, yardımcılar yok → yine tam iskelet
  const bos = modelKur({ dosyaAdi: 'eski.pdf', veri: {} }, {});
  assert.equal(bos.malikVar, false);
  assert.equal(bos.takyidat.beyanlar.length, 0);
  assert.equal(bos.kutukOzeti.engel, 0);
  assert.equal(bos.uzman.bolge, '');
});

// ---------------------------------------------------------------------------
// HTTP uçları: multipart, 5 MB sınırı, Türkçe hata yanıtları, diske yazmama
// ---------------------------------------------------------------------------
const uygulama = express();
sablonUclari(uygulama, { express, multer, rateLimit: () => (req, res, next) => next(), govdeTavani: (req, res, next) => next() });
const sunucu = uygulama.listen(0, '127.0.0.1');
await once(sunucu, 'listening');
const ADRES = `http://127.0.0.1:${sunucu.address().port}`;
after(() => new Promise((tamam) => sunucu.close(tamam)));

function gonder(sablonBuf, veri, ad = 'rapor-sablonu.docx') {
  const fd = new FormData();
  if (veri !== undefined) fd.append('veri', typeof veri === 'string' ? veri : JSON.stringify(veri));
  if (sablonBuf) fd.append('sablon', new Blob([sablonBuf]), ad);
  return fetch(`${ADRES}/api/sablon-rapor`, { method: 'POST', body: fd });
}

test('GET /api/ornek-sablon ve /api/sablon-etiketleri', async () => {
  const r = await fetch(`${ADRES}/api/ornek-sablon`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /wordprocessingml/);
  assert.match(r.headers.get('content-disposition'), /attachment/);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  const e = await (await fetch(`${ADRES}/api/sablon-etiketleri`)).json();
  assert.ok(e.gruplar.some((g) => g.etiketler.some((x) => x.yol === 'tapu.ada')));
});

test('POST /api/sablon-rapor doldurulmuş .docx döndürür, uyarıları başlıkta taşır, diske yazmaz', async () => {
  // Bu istek boyunca dosya sistemine yazma girişimi sayılır (multer yalnızca bellek kullanmalı)
  const yamalar = [];
  let yazma = 0;
  for (const [nesne, ad] of [[fs, 'writeFile'], [fs, 'writeFileSync'], [fs, 'createWriteStream'], [fs, 'open'], [fs, 'openSync'], [fs.promises, 'writeFile'], [fs.promises, 'open']]) {
    const asil = nesne[ad];
    nesne[ad] = function (...a) { yazma++; return asil.apply(this, a); };
    yamalar.push(() => { nesne[ad] = asil; });
  }
  let r;
  try {
    const sablonBuf = await basitSablon(['Rapor {{rapor.no}} — {{tapu.adaa}}', '{{@fotograflar}}']);
    r = await gonder(sablonBuf, arayuzModeli());
  } finally { yamalar.forEach((g) => g()); }
  assert.equal(r.status, 200);
  assert.equal(yazma, 0, 'sunucu diske yazmamalı');
  assert.match(r.headers.get('content-disposition'), /2026-ABC-17/);
  const uyari = JSON.parse(decodeURIComponent(r.headers.get('x-sablon-uyari')));
  assert.deepEqual(uyari.bilinmeyen, [{ etiket: '{{tapu.adaa}}', oneri: '{{tapu.ada}}' }]);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.ok(belgeMetni(buf).includes('Rapor 2026-ABC-17'));
  assert.equal(Object.keys(new PizZip(buf).files).filter((f) => f.startsWith('word/media/tkfoto')).length, 3);
});

test('POST /api/sablon-rapor hata yanıtları Türkçe', async () => {
  const buyuk = Buffer.alloc(SABLON_AZAMI_BAYT + 10); buyuk.write('PK\x03\x04', 0, 'latin1');
  let r = await gonder(buyuk, {});
  assert.equal(r.status, 413);
  assert.match((await r.json()).error, /çok büyük \(en çok 5 MB\)/);

  r = await gonder(Buffer.from('eski'), {}, 'rapor.doc');
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Eski \.doc biçimi/);

  r = await gonder(Buffer.from('x'), {}, 'rapor.pdf');
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /\.docx uzantılı/);

  r = await gonder(await basitSablon(['{{#malikler}}', '{{tapu ada}}']), {});
  assert.equal(r.status, 400);
  const j = await r.json();
  assert.equal(j.hatalar.length, 2);
  assert.ok(j.hatalar.some((h) => h.includes('{{#malikler}} bloğu kapatılmamış')));

  r = await gonder(null, {});
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Şablon dosyası gönderilmedi/);

  r = await gonder(await basitSablon(['x']), '{bozuk');
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Rapor verisi okunamadı/);
});

test('iş parçacığı: süre sınırı ve dolu kuyruk Türkçe 503 döner; sıra sayacı sıfırlanır', async () => {
  const onceki = isciAyarla({});
  // ≈ 0,5 sn süren meşru iş: ikinci istek geldiğinde ilki hâlâ çalışır
  const agir = await govdeliSablon(`${par('{{#a}}')}${par('x'.repeat(6000))}${par('{{/a}}')}`);
  const agirVeri = { a: Array.from({ length: 3000 }, () => ({})) };
  try {
    isciAyarla({ sureMs: 1 });
    let r = await gonder(agir, agirVeri);
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /saniyede oluşturulamadı/);

    isciAyarla({ sureMs: 20000, esZamanli: 1, kuyruk: 0 });
    const sonuclar = await Promise.all([gonder(agir, agirVeri), gonder(agir, agirVeri)]);
    const durumlar = sonuclar.map((x) => x.status).sort();
    assert.deepEqual(durumlar, [200, 503]);
    const yogun = sonuclar.find((x) => x.status === 503);
    assert.equal(yogun.headers.get('retry-after'), '15');
    assert.match((await yogun.json()).error, /çok yoğun/);
    r = sonuclar.find((x) => x.status === 200);
    assert.ok(Buffer.from(await r.arrayBuffer()).length > 1000);
  } finally {
    isciAyarla(onceki);
  }
  assert.deepEqual(isciDurumu(), { etkin: 0, bekleyen: 0 });
});

test('uyarı başlığı ters vekillere sığacak boyutta kalır; kırpılanların sayısı bildirilir', async () => {
  const alanlar = ['ad', 'babaAdi', 'hisse', 'edinmeSebebi', 'edinmeTarihi', 'edinmeYevmiye', 'aciklama', 'tur', 'metin', 'alacakli',
    'borc', 'dereceSira', 'faiz', 'tarih', 'yevmiye', 'no', 'adres', 'nitelik', 'alan', 'fiyat', 'birimFiyat', 'duzeltmeYuzde',
    'duzeltilmisBirim', 'kaynak', 'eski', 'yeni', 'baslik', 'malikler.ad', 'malikler.hisse', 'takyidat.serhler.tur'];
  const r = await gonder(await basitSablon([alanlar.map((a) => `{{${a}}}`).join(' ')]), arayuzModeli());
  assert.equal(r.status, 200);
  const baslik = r.headers.get('x-sablon-uyari');
  assert.ok(baslik && baslik.length <= 8192, `başlık ${baslik && baslik.length} bayt`);
  const uyari = JSON.parse(decodeURIComponent(baslik));
  assert.ok(uyari.eksik > 0);
  assert.equal(uyari.bilinmeyen.length + uyari.eksik, alanlar.length);
  assert.ok(uyari.bilinmeyen.every((b) => b.neden && /Liste alanı/.test(b.neden)));
});

test('arayüz modeli: yalnızca JPEG/PNG fotoğraflar fotografVar’ı doğru yapar', () => {
  const { modelKur } = arayuzYukle();
  const kolaj = (liste) => modelKur({ dosyaAdi: 'x.pdf', veri: {} }, { ekVeri: { kolaj: { fotograflar: liste } } });
  const webp = { baslik: 'w', dataUrl: 'data:image/webp;base64,UklGRg==' };
  assert.equal(kolaj([webp]).fotografVar, false);
  assert.equal(kolaj([webp, { baslik: 'j', dataUrl: dataUrl(JPEG, 'jpeg') }]).fotografVar, true);
  // Desteklenmeyen fotoğraf da sunucuya gider: atlanıp uyarılsın diye (sessizce düşmesin)
  assert.equal(kolaj([webp]).fotograflar.length, 1);
});
