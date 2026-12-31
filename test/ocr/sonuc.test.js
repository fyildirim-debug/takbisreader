/**
 * OCR dalının sonuç denetimleri (src/belge/ocr-sonuc.js), Tesseract'sız ve
 * hızlı: metin katmanlı fikstürün sayfa yapısı "OCR'lanmış gibi" verilir,
 * okunan veri bozularak denetimlerin bunu yakaladığı sınanır.
 *
 * Asıl soru: OCR bir bölümü, bir satırı ya da bir değeri bozduğunda sonuç
 * "tam" görünüyor mu? Görünmemeli (takyidat kaybı sessiz kalmamalı); doğru
 * okumada da yanlış alarm vermemeli.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { pdfOku } from '../../src/belge/pdf.js';
import { belgeCoz } from '../../src/belge/index.js';
import { ocrSonucu, ocrsuzSonuc, sayfaListesi } from '../../src/belge/ocr-sonuc.js';
import { FIKSTUR } from './olcum.js';

async function hazirla(ad) {
  const belge = await pdfOku(fs.readFileSync(path.join(FIKSTUR, `${ad}.pdf`)));
  const sonuc = belgeCoz(belge);
  const ocr = {
    sayfalar: belge.sayfalar.map((s) => ({ no: s.no, ocr: { guven: 90, karakter: 500, yon: 0 } })),
    ortalamaGuven: 90,
    atlanan: [],
  };
  return { belge, sonuc, ocr };
}
const kodlar = (r) => r.veri.denetim.uyarilar.map((u) => u.kod);

test('doğru okumada OCR denetimleri alarm vermez (bütün metin katmanlı fikstürler)', async () => {
  const adlar = fs.readdirSync(FIKSTUR).filter((f) => f.endsWith('.pdf') && !f.startsWith('taranmis')).map((f) => f.replace(/\.pdf$/, ''));
  for (const ad of adlar) {
    const { belge, sonuc, ocr } = await hazirla(ad);
    const r = ocrSonucu(sonuc, ocr, belge);
    const ocrKodlari = kodlar(r).filter((k) => /^ocr-/.test(k));
    assert.deepEqual(ocrKodlari, [], `${ad}: ${JSON.stringify(r.veri.denetim.uyarilar)}`);
    assert.equal(r.veri.denetim.durum, sonuc.veri.denetim.durum, ad);
    assert.deepEqual(r.veri.ocr, { motor: 'tesseract', dil: 'tur', ortalamaGuven: 90, sayfalar: belge.sayfalar.map((s) => s.no) });
    assert.match(r.uyari, /OCR \(optik karakter tanıma\) ile okundu, ortalama güven %90\. Değerleri belgenin aslıyla karşılaştırın\./);
  }
});

test('çapa denetimi: okunamayan şerh/beyan satırı ve kaybolan bölüm "tam" görünmez', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-ana-tasinmaz-beyanli');
  assert.equal(sonuc.veri.tasinmazSerhBeyan.length, 3);
  // Bölüm başlığı bozulup tablo hiç bulunamamış gibi: üç beyan da yok
  const kayip = { ...sonuc, veri: { ...sonuc.veri, tasinmazSerhBeyan: [] } };
  const r = ocrSonucu(kayip, ocr, belge);
  assert.equal(r.veri.denetim.durum, 'kismi');
  const u = r.veri.denetim.uyarilar.find((x) => x.kod === 'ocr-okunmayan-satir');
  assert.ok(u, JSON.stringify(r.veri.denetim.uyarilar));
  assert.equal(u.bolum, 'tasinmazSerh');
  assert.match(u.mesaj, /3 şerh\/beyan\/irtifak satırı görüldü ama okunan kayıtlara girmedi/);
  assert.match(r.uyari, /görüntüden emin okunamadı/);
  // Tek satır eksikse o da yakalanır
  const bir = { ...sonuc, veri: { ...sonuc.veri, tasinmazSerhBeyan: sonuc.veri.tasinmazSerhBeyan.slice(0, 2) } };
  assert.ok(kodlar(ocrSonucu(bir, ocr, belge)).includes('ocr-okunmayan-satir'));
});

test('çapa denetimi: okunamayan ipotek kutusu ve malik satırı', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-ipotek-bir');
  const r = ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, ipotekler: [] } }, ocr, belge);
  assert.equal(r.veri.denetim.durum, 'kismi');
  const bolumler = r.veri.denetim.uyarilar.filter((u) => u.kod === 'ocr-okunmayan-satir').map((u) => u.bolum);
  assert.ok(bolumler.includes('rehin'), JSON.stringify(r.veri.denetim.uyarilar));
  const m = ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, mulkiyet: [] } }, ocr, belge);
  assert.ok(m.veri.denetim.uyarilar.some((u) => u.kod === 'ocr-okunmayan-satir' && u.bolum === 'mulkiyet'));
});

test('değer denetimi: biçimine uymayan borç, faiz, ada/parsel, blok/kat, hisse "kismi" yapar', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-ipotek-bir');
  const v = sonuc.veri;
  assert.equal(ocrSonucu(sonuc, ocr, belge).veri.denetim.durum, 'tam');
  const bozuk = {
    ...sonuc,
    veri: {
      ...v,
      tapuKayit: { ...v.tapuKayit, adaParsel: '0/65O5', blokKatGiris: 'B/3/23', ilIlce: 'İSTANBULÜMRANİYE' },
      mulkiyet: v.mulkiyet.map((m) => ({ ...m, hisse: '11' })),
      ipotekler: v.ipotekler.map((i) => ({
        ...i, borc: '235282b0.00 TL', faiz: 'Yıllık 436',
        hisseler: i.hisseler.map((h) => ({ ...h, malikBorc: '2352825O.00 TL' })),
      })),
    },
  };
  const r = ocrSonucu(bozuk, ocr, belge);
  assert.equal(r.veri.denetim.durum, 'kismi');
  const mesajlar = r.veri.denetim.uyarilar.filter((u) => u.kod === 'ocr-supheli-deger').map((u) => u.mesaj).join('\n');
  for (const parca of ['Ada/Parsel "0/65O5"', 'Blok/Kat/Giriş/BBNo "B/3/23"', 'İl/İlçe "İSTANBULÜMRANİYE"', 'hisse "11"',
    'borç "235282b0.00 TL"', 'faiz "Yıllık 436"', 'malik borcu "2352825O.00 TL"']) {
    assert.ok(mesajlar.includes(parca), `${parca} bekleniyordu:\n${mesajlar}`);
  }
  // Rakamı düşmüş yüzde de şüphelidir
  const rakamsiz = { ...sonuc, veri: { ...v, ipotekler: v.ipotekler.map((i) => ({ ...i, faiz: '%. değişken' })) } };
  assert.ok(ocrSonucu(rakamsiz, ocr, belge).veri.denetim.uyarilar.some((u) => u.mesaj.includes('faiz "%. değişken"')));
  // Doğru biçimdeki faiz ve boş değerler alarm vermez
  const iyi = { ...sonuc, veri: { ...v, ipotekler: v.ipotekler.map((i) => ({ ...i, faiz: 'yıllık %28,50' })) } };
  assert.ok(!kodlar(ocrSonucu(iyi, ocr, belge)).includes('ocr-supheli-deger'));
});

test('değer denetimi: tek harflik kat, harfli bölüm no ve eksik zorunlu tapu kaydı alanı', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-sade-satis');
  const tk = sonuc.veri.tapuKayit;
  const dene = (degisik) => ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, tapuKayit: { ...tk, ...degisik } } }, ocr, belge)
    .veri.denetim.uyarilar.filter((u) => u.kod === 'ocr-supheli-deger').map((u) => u.mesaj);
  assert.equal(dene({ blokKatGiris: 'C/T//32' }).length, 1, '"7" yerine "T" okunmuş kat');
  assert.equal(dene({ blokKatGiris: 'B/6//N61' }).length, 1, 'harfli bölüm no');
  assert.equal(dene({ blokKatGiris: '/ZEMIİN/#/2' }).length, 1, 'işaretli giriş');
  for (const iyi of ['B/ZEMİN+1.BODRUM//108', '/ ZEMİN//2', 'C/99-100//12', 'B/ZEMİN-1. KAT//7', 'A/3/B/12']) {
    assert.deepEqual(dene({ blokKatGiris: iyi }), [], iyi);
  }
  // Edinme tarihi sebepten ayrılamamış malik ("Kat İrtifakı Tesisi 14-02-2018. 7771")
  const malik = { ...sonuc.veri.mulkiyet[0], edinmeSebebi: 'Satış 08-10-2021. 31402', edinmeTarihi: '', edinmeYevmiye: '' };
  const m = ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, mulkiyet: [malik] } }, ocr, belge);
  assert.ok(m.veri.denetim.uyarilar.some((u) => u.bolum === 'mulkiyet' && /edinme tarihi görüntüden ayrılamadı/.test(u.mesaj)));
  const { ciltSayfaNo, ...eksik } = tk; // eslint-disable-line no-unused-vars
  const r = ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, tapuKayit: eksik } }, ocr, belge);
  assert.ok(r.veri.denetim.uyarilar.some((u) => u.mesaj === 'Tapu kaydında Cilt/Sayfa No görüntüden okunamadı; belgeyle karşılaştırın.'));
  assert.equal(r.veri.denetim.durum, 'kismi');
});

test('değer denetimi yalnızca OCR\'lı sayfadan gelen değere bakar', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-ipotek-bir');
  // Tapu kaydı 1. sayfada; yalnızca 3–4. sayfalar OCR'lanmış olsun
  const kismi = { ...ocr, sayfalar: ocr.sayfalar.filter((s) => s.no >= 3) };
  const bozuk = { ...sonuc, veri: { ...sonuc.veri, tapuKayit: { ...sonuc.veri.tapuKayit, adaParsel: 'x' } } };
  assert.ok(!kodlar(ocrSonucu(bozuk, kismi, belge)).includes('ocr-supheli-deger'));
  assert.match(ocrSonucu(sonuc, kismi, belge).uyari, /^Belgenin 3–4\. sayfaları \(2 sayfa\) taranmış görüntü: OCR/);
});

test('OCR noktalamayı farklı okuyunca ikiye bölünen aynı satır tekilleşir', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-sade-satis');
  const e = sonuc.veri.tasinmazSerhBeyan[0];
  const kopya = { ...e, aciklama: `“${e.aciklama.replace(' : ', ': ')}`, kaynak: [{ s: 1, k: [1, 2, 3, 4] }] };
  const r = ocrSonucu({ ...sonuc, veri: { ...sonuc.veri, tasinmazSerhBeyan: [e, kopya] } }, ocr, belge);
  assert.equal(r.veri.tasinmazSerhBeyan.length, 1);
  assert.equal(r.veri.tasinmazSerhBeyan[0].kaynak.length, e.kaynak.length + 1, 'kopyanın kaynak kutusu korunur');
});

test('düşük güvenli sayfa, sınır/süre nedeniyle okunmayan sayfa ve yön notu uyarıya ve denetime girer', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-sade-satis');
  const o = {
    ...ocr,
    // 3. sayfa: neredeyse boş (karekod), birkaç kırıntı düşük güvenle okunmuş: uyarı yok
    sayfalar: [{ no: 1, ocr: { guven: 40, karakter: 300, yon: 0 } }, { no: 2, ocr: { guven: 92, karakter: 300, yon: 0 } },
      { no: 3, ocr: { guven: 30, karakter: 60, yon: 0 } }],
    atlanan: [{ no: 4, neden: 'sinir' }],
  };
  const r = ocrSonucu(sonuc, o, belge);
  assert.equal(r.veri.denetim.durum, 'kismi');
  assert.deepEqual(kodlar(r).filter((k) => /^ocr-/.test(k)).sort(), ['ocr-dusuk-guven', 'ocr-eksik']);
  assert.match(r.uyari, /1\. sayfa çok düşük güvenle okundu; sayfa yan ya da ters taranmış/);
  assert.match(r.uyari, /OCR en çok 12 sayfa okur; 4\. sayfa okunmadı/);
  assert.ok(!/3\. sayfa çok düşük/.test(r.uyari));
});

test('yan/ters okunan sayfanın kaynak kutuları ve ölçüleri özgün çerçeveye döner', async () => {
  const { belge, sonuc, ocr } = await hazirla('webtapu-sade-satis');
  const W = belge.sayfalar[0].genislik, H = belge.sayfalar[0].yukseklik;
  const o = { ...ocr, sayfalar: ocr.sayfalar.map((s) => ({ ...s, ocr: { ...s.ocr, yon: 180, ozgun: { genislik: W, yukseklik: H } } })) };
  const r = ocrSonucu(sonuc, o, belge);
  const [x, y, w, h] = sonuc.veri.kaynak.tapuKayit.adaParsel[0].k;
  const [x2, y2, w2, h2] = r.veri.kaynak.tapuKayit.adaParsel[0].k;
  assert.ok(Math.abs(x2 - (W - x - w)) < 0.2 && Math.abs(y2 - (H - y - h)) < 0.2 && w2 === w && h2 === h);
  const k0 = sonuc.veri.tasinmazSerhBeyan[0].kaynak[0].k, k1 = r.veri.tasinmazSerhBeyan[0].kaynak[0].k;
  assert.ok(Math.abs(k1[1] - (H - k0[1] - k0[3])) < 0.2);
  assert.match(r.uyari, /yan ya da ters taranmış; döndürülerek okundu/);
  // 90°: dikey taranmış yatay sayfa; sayfa ölçüsü özgün (dikey) taramanınki olur
  const o90 = { ...ocr, sayfalar: ocr.sayfalar.map((s) => ({ ...s, ocr: { ...s.ocr, yon: 90, ozgun: { genislik: H, yukseklik: W } } })) };
  const r90 = ocrSonucu(sonuc, o90, belge);
  assert.deepEqual([r90.veri.sayfalar[0].genislik, r90.veri.sayfalar[0].yukseklik], [H, W]);
  const [a, b, c, d] = r90.veri.kaynak.tapuKayit.adaParsel[0].k;
  assert.ok(Math.abs(a - y) < 0.2 && Math.abs(b - (W - x - w)) < 0.2 && c === h && d === w, JSON.stringify([a, b, c, d]));
});

test('OCR yapılamadı: karışık belgede okunmayan taranmış sayfa "kismi"; tamamı taranmışsa eskisi gibi', async () => {
  const { sonuc } = await hazirla('webtapu-ipotek-bir');
  const r = ocrsuzSonuc(sonuc, { kod: 'ocr-sinir', neden: 'OCR sınırına ulaşıldı (deneme)', sayfalar: [3, 4] });
  assert.equal(r.veri.denetim.durum, 'kismi');
  assert.equal(r.veri.denetim.uyarilar.at(-1).kod, 'goruntu-okunmadi');
  assert.equal(r.uyari, 'Belgenin 3–4. sayfaları (2 sayfa) taranmış görüntü ve okunmadı: OCR sınırına ulaşıldı (deneme). '
    + 'Bu sayfalardaki kayıtlar (şerh, malik, ipotek) sonuçta yok.');
  const kapali = ocrsuzSonuc(sonuc, { kod: 'ocr-kapali', sayfalar: [4] });
  assert.match(kapali.uyari, /4\. sayfası taranmış görüntü ve okunmadı: OCR kapalı\./);
  // Tamamı taranmış belge (metin yok): OCR kapalıysa sonuç değişmez, başka nedende neden eklenir
  const bos = belgeCoz({ sayfaSayisi: 1, sayfalar: [{ no: 1, genislik: 100, yukseklik: 100, ogeler: [], cizgiler: { yatay: [], dikey: [] } }] });
  assert.equal(ocrsuzSonuc(bos, { kod: 'ocr-kapali', sayfalar: [1] }), bos);
  const zaman = ocrsuzSonuc(bos, { kod: 'ocr-zaman', sayfalar: [1] });
  assert.equal(zaman.veri.denetim.durum, 'bos');
  assert.match(zaman.uyari, /Taranmış sayfalar okunamadı: OCR için ayrılan süre doldu/);
});

test('sayfaListesi', () => {
  assert.equal(sayfaListesi([3]), '3. sayfa');
  assert.equal(sayfaListesi([3], true), '3. sayfası');
  assert.equal(sayfaListesi([1, 2, 3]), '1–3. sayfalar (3 sayfa)');
  assert.equal(sayfaListesi([1, 3], true), '1, 3. sayfaları');
});
