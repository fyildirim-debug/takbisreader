/**
 * UYAP icra dairesi "TAKBİS sorgu" çıktısı.
 *
 * JasperReports 6.2 + iText ile üretilir; sayfa 595×842 ve /Rotate 90 (yatay
 * görünür; pdf.js katmanı koordinatları görünüme göre verir). Etiket konumları
 * bütün örneklerde aynıdır, sabit bir şablondur:
 *
 *   üst bilgi  : "Dosya No / Türü :", "Sorgulayan Kişi :", "Sorgu Tarihi : gg/aa/yyyy ss:dd",
 *                ortada "T.C. / <Yer> İcra Dairesi", sağda kırmızı uyarı
 *   TAŞINMAZA AİT TAPU KAYDI   çizgisiz, üç sütunlu "Etiket : değer" bloğu
 *   MÜLKİYET BİLGİLERİ         sorgulanan hissenin özeti (aynı düzende)
 *   TAŞINMAZA AİT HİSSELER     Sıra | Sistem No | Malik | Tesis Sebebi - Tarih - Yev. | Terkin … |
 *                              Hisse Tipi | His. Pay / Payda | İştirak No | Durum
 *   sayım satırı + ŞERH / BEYAN / İRTİFAK BİLGİLERİ
 *                              Sıra | Ş/B/İ | Bölüm | Açıklama | Lehtar/lar | Tesis Tar-Yev. | Terkin-Tar.-Yev.
 *                              "Bölüm": Taşınmaz / Hisse / Rehin Üzerinde
 *   sayım satırı + İPOTEK BİLGİSİ
 *                              Alacaklı | Müşterek mi? | Açıklama | Kredi Tipi | Şartlar | Der. / Sıra |
 *                              Rehin Tipi | Durum | SDF Hakkı | Tesis tarih - Yevmiye | Süre | Borç | Faiz
 *   sayım satırı + MUHDESAT / TEFERRUAT / EKLENTİ BİLGİLERİ
 *
 * Değerler sistemin ham yazımıyla gelir ("Serh", "Musterek", "BagimsizBolum",
 * "20000000.00000", "10 / 930", "09/06/2023 - 11616"); burada Web Tapu
 * biçimine çevrilir. Tablo başlığı sonraki sayfada tekrar eder (atlanır).
 *
 * Bilinen veri kaybı: Jasper hücre yüksekliğini sabit tutar, uzun açıklamaları
 * KIRPAR ve kırpılan kısım metin katmanında da yoktur ("… lehine" ile biten
 * haciz). Kırpılmış hücre okunamaz; öz denetim 'kesik-hucre' uyarısıyla
 * hangi satırların eksik olduğunu söyler. Belgenin kendi yazdığı sayılar
 * ("TOPLAM ŞERH/BEYAN/İRTİFAK/DMH SAYISI: 37", "İpotek Sayısı: 1") okunan
 * kayıt sayısıyla karşılaştırılır.
 */
import {
  anahtar, bosluk, kutu, tireBos, turNormal, tarihEki, adBabaAyir, temizFaiz, sure, tekilKaynakli,
} from './ortak.js';
import { metinSatirlari } from './tablo.js';
import {
  ifadeleriBul, bolge, etiketDegerOku, tabloOku, hamSatir, asciiDuzelt, tarihYevmiye,
  sebepTarihYevmiye, payKesir, trSayi, borcTL, bolu, tarihTire,
} from './etiketli.js';

const BASLIKLAR = {
  tapuKayit: ['TAŞINMAZAAİTTAPUKAYDI'],
  mulkiyetOzet: ['MÜLKİYETBİLGİLERİ'],
  hisseler: ['TAŞINMAZAAİTHİSSELER'],
  sbiSayim: ['^ŞERHSAYISI'],
  sbi: ['ŞERHBEYANİRTİFAKBİLGİLERİ'],
  ipotekSayim: ['^İPOTEKSAYISI'],
  ipotek: ['İPOTEKBİLGİSİ', 'REHİNBİLGİSİ'],
  eklentiSayim: ['^TEFERRUATSAYISI'],
  eklenti: ['MUHDESATTEFERRUATEKLENTİBİLGİLERİ'],
};

const UST_ETIKETLER = [
  ['dosyaNo', 'Dosya No / Türü'], ['sorgulayan', 'Sorgulayan Kişi'], ['sorguTarihi', 'Sorgu Tarihi'],
];

const KAYIT_ETIKETLERI = [
  ['kayitDurum', ['Kayıt Durum', 'Kayıt Durumu']], ['zeminTipi', 'Zemin Tipi'], ['zeminNo', 'Zemin No'],
  ['ciltSayfaNo', ['Cilt No / Sayfa No', 'Cilt / Sayfa No']], ['kurumAdi', 'Kurum Adı'],
  ['ilIlce', 'İl / İlçe'], ['mahalleKoy', ['Mahalle / Köy', 'Mahalle / Köy Adı']], ['mevkii', 'Mevkii'],
  ['adaParsel', 'Ada / Parsel'], ['blokKatGiris', ['Blok/Kat/Giriş-BBNo', 'Blok/Kat/Giriş/BBNo']],
  ['arsaPayPayda', ['Arsa Pay/Payda', 'Arsa Pay / Payda']],
  ['bbNitelik', ['Bağ.Böl. Nitelik', 'Bağımsız Bölüm Nitelik']],
  ['anaTasinmazNitelik', ['Ana Taş. Nitelik', 'Ana Taşınmaz Nitelik']],
  ['yuzolcum', 'Yüzölçüm'], ['anaYuzolcum', ['Ana Taş. Yüzölçüm', 'Ana Taşınmaz Yüzölçüm']],
];

const MULKIYET_ETIKETLERI = [
  ['sistemNo', 'Sistem No'], ['istirakNo', 'İştirak No'], ['hisse', 'Pay / Payda'], ['durum', 'Durum'],
  ['hisseTipi', 'Hisse Tipi'], ['malik', 'Malik'], ['tesis', 'Tesis İşl. / Tarih / No'],
  ['terkin', ['Terkin İşl. /Tarih / No', 'Terkin İşl. / Tarih / No']],
];

const HISSE_SUTUNLARI = [
  { ad: 'sira', etiket: 'Sıra' }, { ad: 'sistemNo', etiket: 'Sistem No' }, { ad: 'malik', etiket: 'Malik' },
  { ad: 'tesis', etiket: ['Tesis Sebebi - Tarih - Yev.', 'Tesis Sebebi-Tarih-Yev'] },
  { ad: 'terkin', etiket: ['Terkin Seb. -Tarih - Yev.', 'Terkin Sebebi-Tarih-Yev'] },
  { ad: 'hisseTipi', etiket: 'Hisse Tipi' }, { ad: 'hisse', etiket: ['His. Pay / Payda', 'Hisse Pay / Payda'] },
  { ad: 'istirakNo', etiket: 'İştirak No' }, { ad: 'durum', etiket: 'Durum' },
];
const SBI_SUTUNLARI = [
  { ad: 'sira', etiket: 'Sıra' }, { ad: 'tur', etiket: 'Ş/B/İ' }, { ad: 'bolum', etiket: 'Bölüm' },
  { ad: 'aciklama', etiket: 'Açıklama' }, { ad: 'lehtar', etiket: ['Lehtar/lar', 'Lehtar'] },
  { ad: 'tesis', etiket: ['Tesis Tar-Yev.', 'Tesis Tarih-Yevmiye'] },
  { ad: 'terkin', etiket: ['Terkin-Tar.-Yev.', 'Terkin Tarih-Yevmiye'] },
];
const IPOTEK_SUTUNLARI = [
  { ad: 'alacakli', etiket: 'Alacaklı' }, { ad: 'musterek', etiket: 'Müşterek mi?' },
  { ad: 'aciklama', etiket: 'Açıklama' }, { ad: 'krediTipi', etiket: 'Kredi Tipi' }, { ad: 'sartlar', etiket: 'Şartlar' },
  { ad: 'dereceSira', etiket: 'Der. / Sıra' }, { ad: 'rehinTipi', etiket: 'Rehin Tipi' }, { ad: 'durum', etiket: 'Durum' },
  { ad: 'sdf', etiket: 'SDF Hakkı' }, { ad: 'tesis', etiket: 'Tesis tarih - Yevmiye' }, { ad: 'sure', etiket: 'Süre' },
  { ad: 'borc', etiket: 'Borç' }, { ad: 'faiz', etiket: 'Faiz' },
];
const EKLENTI_SUTUNLARI = [
  { ad: 'sira', etiket: 'Sıra' }, { ad: 'tur', etiket: 'Türü' }, { ad: 'aciklama', etiket: 'Açıklama' },
  { ad: 'adet', etiket: 'Adet' }, { ad: 'deger', etiket: 'Değeri' }, { ad: 'tarihYev', etiket: ['Tarih Yevm.No:', 'Tarih Yevm.No'] },
];

const SIRA_MI = (m) => /^\d+$/.test(bosluk(m));

/** UYAP sorgu çıktısını v2 veri şemasına ayrıştırır. */
export function ayristir(belge) {
  const sayfalar = belge.sayfalar;
  const basliklar = ifadeleriBul(sayfalar, BASLIKLAR);
  const bolgesi = (ad) => bolge(sayfalar, basliklar, ad);
  const sayim = { uyarilar: [], beyan: [] };

  const { ustBilgi, kaynak: ustKaynak } = ustBilgiOku(sayfalar, basliklar);
  const { tapuKayit, kaynak: kayitKaynak } = tapuKayitOku(sayfalar, bolgesi('tapuKayit'));
  sayim.tapuKayit = { baslik: !!bolgesi('tapuKayit') };

  const mulkiyet = mulkiyetOku(sayfalar, bolgesi('hisseler'), bolgesi('mulkiyetOzet'));
  sayim.mulkiyet = mulkiyet.sayim;
  const rehin = ipotekOku(sayfalar, bolgesi('ipotek'));
  sayim.rehin = rehin.sayim;
  const sbi = sbiOku(sayfalar, bolgesi('sbi'), rehin.kayitlar, sayim);
  sayim.tasinmazSerh = sbi.sayim;
  const eklenti = eklentiOku(sayfalar, bolgesi('eklenti'));

  // Belgenin kendi yazdığı sayılar
  const sayimSatiri = (ad) => basliklar.find((b) => b.ad === ad);
  const s1 = sayimSatiri('sbiSayim');
  if (s1) {
    const n = sayilar(s1.metin);
    const okunan = sbi.turSayilari;
    const toplam = n.TOPLAM ?? ((n.ŞERH || 0) + (n.BEYAN || 0) + (n.İRTİFAK || 0) + (n.DMH || 0));
    const okunanToplam = okunan.Şerh + okunan.Beyan + okunan.İrtifak;
    if (toplam !== okunanToplam || (n.ŞERH ?? okunan.Şerh) !== okunan.Şerh || (n.BEYAN ?? okunan.Beyan) !== okunan.Beyan
      || (n.İRTİFAK ?? okunan.İrtifak) !== okunan.İrtifak) {
      sayim.beyan.push({
        bolum: 'tasinmazSerh', ad: 'Şerh/beyan/irtifak', beyan: toplam, okunan: okunanToplam,
        ayrinti: `belgede ${n.ŞERH ?? '?'} şerh, ${n.BEYAN ?? '?'} beyan, ${n.İRTİFAK ?? '?'} irtifak`
          + `${n.DMH ? `, ${n.DMH} DMH` : ''}; okunan ${okunan.Şerh} şerh, ${okunan.Beyan} beyan, ${okunan.İrtifak} irtifak`,
      });
    }
  }
  const s2 = sayimSatiri('ipotekSayim');
  if (s2) {
    const n = sayilar(s2.metin);
    const beyan = (n.İPOTEK || 0) + (n.REHİN || 0);
    if (beyan !== rehin.kayitlar.length) sayim.beyan.push({ bolum: 'rehin', ad: 'İpotek/rehin', beyan, okunan: rehin.kayitlar.length });
  }
  const s3 = sayimSatiri('eklentiSayim');
  if (s3) {
    const n = sayilar(s3.metin);
    const beyan = n.TOPLAM ?? ((n.TEFERRUAT || 0) + (n.EKLENTİ || 0) + (n.MUHDESAT || 0));
    if (beyan !== eklenti.kayitlar.length) sayim.beyan.push({ bolum: 'eklenti', ad: 'Muhdesat/teferruat/eklenti', beyan, okunan: eklenti.kayitlar.length });
  }

  return {
    ustBilgi,
    tapuKayit,
    tasinmazSerhBeyan: sbi.tasinmaz,
    mulkiyet: mulkiyet.kayitlar,
    mulkiyetSerhBeyan: sbi.mulkiyet,
    ipotekler: rehin.kayitlar,
    eklentiler: eklenti.kayitlar,
    kaynak: { ustBilgi: ustKaynak, tapuKayit: kayitKaynak },
    hamMetin: {
      tasinmazSerh: [sbi.ham, eklenti.ham].filter(Boolean).join('\n\n'),
      mulkiyet: mulkiyet.ham,
      mulkiyetSerh: '',
      rehin: rehin.ham,
    },
    _sayim: sayim,
  };
}

// "Şerh Sayısı :36, Beyan Sayısı:1, … TOPLAM ŞERH/BEYAN/İRTİFAK/DMH SAYISI: 37"
// → { ŞERH: 36, BEYAN: 1, …, TOPLAM: 37 }
function sayilar(metin) {
  const k = anahtar(metin);
  const n = {};
  for (const ad of ['ŞERH', 'BEYAN', 'İRTİFAK', 'DMH', 'İPOTEK', 'REHİN', 'TEFERRUAT', 'EKLENTİ', 'MUHDESAT']) {
    const m = k.match(new RegExp(`(?:^|\\d)${ad}SAYISI(\\d+)`));
    if (m) n[ad] = Number(m[1]);
  }
  const t = k.match(/TOPLAM[A-ZÇĞİÖŞÜ]+SAYISI(\d+)/);
  if (t) n.TOPLAM = Number(t[1]);
  return n;
}

// ---------------------------------------------------------------------------
// Üst bilgi
// ---------------------------------------------------------------------------
function ustBilgiOku(sayfalar, basliklar) {
  const ustBilgi = {};
  const kaynak = {};
  const ilk = sayfalar[0];
  if (!ilk) return { ustBilgi, kaynak };
  const sinir = basliklar.find((b) => b.ad === 'tapuKayit' && b.sayfa === ilk.no);
  const parca = [{ sayfa: ilk.no, y0: 0, y1: sinir ? sinir.ust - 0.5 : ilk.yukseklik * 0.2 }];
  const { degerler, kaynak: k } = etiketDegerOku(sayfalar, parca, UST_ETIKETLER);
  const tarih = degerler.sorguTarihi && degerler.sorguTarihi.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s*(\d{1,2}[:.]\d{2})?/);
  if (tarih) {
    ustBilgi.belgeTarihi = `${tarihTire(tarih[1])}${tarih[2] ? ' ' + tarih[2].replace('.', ':') : ''}`;
    kaynak.belgeTarihi = k.sorguTarihi;
  }
  // Ortadaki "<Yer> İcra Dairesi": sorguyu yapan birim
  const birim = ilk.ogeler.find((o) => o.y < parca[0].y1 && /(İcra|İflas)\s+(Dairesi|Müdürlüğü)|Satış\s+Memurluğu/.test(o.str));
  if (birim) {
    ustBilgi.icraDairesi = bosluk(birim.str);
    kaynak.icraDairesi = [kutu(ilk.no, birim.x, birim.y, birim.w, birim.h)];
  }
  for (const alan of ['dosyaNo', 'sorgulayan']) {
    const d = tireBos(String(degerler[alan] || '').replace(/\s*-\s*$/, ''));
    if (d) { ustBilgi[alan] = d; if (k[alan]) kaynak[alan] = k[alan]; }
  }
  return { ustBilgi, kaynak };
}

// ---------------------------------------------------------------------------
// Tapu kaydı
// ---------------------------------------------------------------------------
// Web Tapu ile aynı alan adları ve sırası; UYAP'ın kendi yazımı Web Tapu
// biçimine çevrilir ("10 / 930" → "10/930", "4.677,06" → "4677.06").
function tapuKayitOku(sayfalar, parcalar) {
  const tapuKayit = {};
  const kaynak = {};
  if (!parcalar) return { tapuKayit, kaynak };
  const { degerler: v, kaynak: k } = etiketDegerOku(sayfalar, parcalar, KAYIT_ETIKETLERI);
  const anaMi = asciiDuzelt(v.zeminTipi) === 'Ana Taşınmaz' || anahtar(v.zeminTipi) === 'ANATAŞINMAZ';
  // Ana taşınmazın niteliğini UYAP "Bağ.Böl. Nitelik" alanında, yüzölçümünü
  // "Yüzölçüm" alanında verir; Web Tapu'da ikisi de ana taşınmaz alanıdır.
  let bbNitelik = v.bbNitelik, anaNitelik = v.anaTasinmazNitelik, bbKaynak = k.bbNitelik, anaKaynak = k.anaTasinmazNitelik;
  if (anaMi && bbNitelik && !anaNitelik) { anaNitelik = bbNitelik; anaKaynak = bbKaynak; bbNitelik = ''; bbKaynak = null; }
  let yuzolcum = trSayi(v.anaYuzolcum), yKaynak = k.anaYuzolcum;
  if (!yuzolcum && anaMi) { yuzolcum = trSayi(v.yuzolcum); yKaynak = k.yuzolcum; }
  const koy = (alan, deger, kutular) => {
    if (deger === undefined) return;
    tapuKayit[alan] = deger;
    if (kutular && kutular.length) kaynak[alan] = kutular;
  };
  koy('zeminTipi', v.zeminTipi === undefined ? undefined : asciiDuzelt(v.zeminTipi), k.zeminTipi);
  koy('ilIlce', v.ilIlce === undefined ? undefined : bolu(v.ilIlce), k.ilIlce);
  koy('kurumAdi', v.kurumAdi, k.kurumAdi);
  koy('mahalleKoy', v.mahalleKoy, k.mahalleKoy);
  koy('mevkii', v.mevkii === undefined ? undefined : tireBos(v.mevkii), k.mevkii);
  koy('ciltSayfaNo', v.ciltSayfaNo === undefined ? undefined : bolu(v.ciltSayfaNo), k.ciltSayfaNo);
  koy('kayitDurum', v.kayitDurum, k.kayitDurum);
  koy('adaParsel', v.adaParsel === undefined ? undefined : bolu(v.adaParsel), k.adaParsel);
  if (v.anaYuzolcum !== undefined || v.yuzolcum !== undefined) koy('atYuzolcum', yuzolcum, yKaynak);
  if (v.bbNitelik !== undefined) koy('bbNitelik', bbNitelik, bbKaynak);
  koy('blokKatGiris', v.blokKatGiris === undefined ? undefined : bolu(v.blokKatGiris).replace(/^\/+$/, ''), k.blokKatGiris);
  koy('arsaPayPayda', v.arsaPayPayda === undefined ? undefined : payKesir(v.arsaPayPayda), k.arsaPayPayda);
  if (v.anaTasinmazNitelik !== undefined || anaNitelik) koy('anaTasinmazNitelik', anaNitelik || '', anaKaynak);
  koy('zeminNo', v.zeminNo, k.zeminNo);
  return { tapuKayit, kaynak };
}

// ---------------------------------------------------------------------------
// Mülkiyet: "TAŞINMAZA AİT HİSSELER" tablosu (yoksa MÜLKİYET BİLGİLERİ özeti)
// ---------------------------------------------------------------------------
// "AD SOYAD : BABA Oğlu KN:…(SN:123)" / "ÜNVAN VKN:…(SN:123)," → { sn, ad }
function snSonda(metin) {
  const t = bosluk(metin);
  const m = t.match(/\(SN:\s*(\d+)\)\s*,?/);
  if (!m) return { sn: '', ad: t.replace(/,\s*$/, '') };
  return { sn: m[1], ad: bosluk(t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/,\s*$/, '') };
}

function malikKaydi(h, kaynak) {
  const { sn, ad } = snSonda(h.malik);
  if (!ad) return null;
  const { adSoyad, babaAdi } = adBabaAyir(ad);
  const ed = sebepTarihYevmiye(h.tesis || '');
  const e = {
    sistemNo: tireBos(h.sistemNo),
    sn,
    malik: ad,
    adSoyad,
    babaAdi,
    hisse: payKesir(h.hisse),
    metrekare: '',
    toplamMetrekare: '',
    edinmeSebebi: ed.sebep,
    edinmeTarihi: ed.tarih,
    edinmeYevmiye: ed.yevmiye,
  };
  // İştirak No elbirliği mülkiyetinin numarasıdır; 0 "yok" demektir
  const istirak = tireBos(h.istirakNo);
  if (istirak && !/^0+$/.test(istirak)) e.elBirligiNo = istirak;
  const terkin = tireBos(h.terkin);
  if (terkin) e.terkin = terkin;
  e.kaynak = kaynak;
  return e;
}

function mulkiyetOku(sayfalar, hisseBolgesi, ozetBolgesi) {
  const sayim = { baslik: !!(hisseBolgesi || ozetBolgesi), capa: 0, kayit: 0 };
  const t = tabloOku(sayfalar, hisseBolgesi, HISSE_SUTUNLARI, 'sira', SIRA_MI);
  if (t) {
    const ham = ['TAŞINMAZA AİT HİSSELER', t.baslik.metin];
    const kayitlar = [];
    for (const r of t.satirlar) {
      ham.push(hamSatir(t.sutunlar, r.hucreler));
      if (!SIRA_MI(r.hucreler.sira)) continue;
      sayim.capa++;
      const e = malikKaydi(r.hucreler, r.kaynak);
      if (e) kayitlar.push(e);
    }
    const sonuc = tekilKaynakli(kayitlar, (e) => `${e.sn}|${e.sistemNo}|${e.hisse}`);
    sayim.kayit = sonuc.length;
    sayim.tekrar = kayitlar.length - sonuc.length;
    return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
  }
  // Hisse tablosu yoksa: MÜLKİYET BİLGİLERİ özetindeki tek malik
  if (!ozetBolgesi) return { kayitlar: [], ham: '', sayim };
  const { degerler: v, kaynak: k } = etiketDegerOku(sayfalar, ozetBolgesi, MULKIYET_ETIKETLERI);
  if (!v.malik) return { kayitlar: [], ham: '', sayim };
  sayim.capa = 1;
  const kutular = Object.values(k).flat();
  const e = malikKaydi(v, kutular.length ? [kutular.find((x) => x === k.malik?.[0]) || kutular[0]] : []);
  sayim.kayit = e ? 1 : 0;
  const ham = ['MÜLKİYET BİLGİLERİ', ...MULKIYET_ETIKETLERI.map(([a, e2]) => `${[].concat(e2)[0]} : ${v[a] || ''}`)];
  return { kayitlar: e ? [e] : [], ham: ham.join('\n'), sayim };
}

// ---------------------------------------------------------------------------
// Şerh / beyan / irtifak (tek tablo, "Bölüm" sütunuyla ayrılır)
// ---------------------------------------------------------------------------
function sbiOku(sayfalar, parcalar, ipotekler, sayimGenel) {
  const turSayilari = { Şerh: 0, Beyan: 0, İrtifak: 0 };
  const sayim = { baslik: !!parcalar, capa: 0, kayit: 0 };
  const bos = { tasinmaz: [], mulkiyet: [], ham: '', sayim, turSayilari };
  const t = tabloOku(sayfalar, parcalar, SBI_SUTUNLARI, 'sira', SIRA_MI);
  if (!t) return bos;
  const ham = ['ŞERH / BEYAN / İRTİFAK BİLGİLERİ', t.baslik.metin];
  const aciklamaSutunu = t.sutunlar.find((c) => c.ad === 'aciklama');
  const kesikler = [];
  const tasinmaz = [], mulkiyet = [], hepsi = [];
  for (const r of t.satirlar) {
    const h = r.hucreler;
    ham.push(hamSatir(t.sutunlar, h));
    if (!SIRA_MI(h.sira)) continue;
    sayim.capa++;
    const tur = turNormal(h.tur);
    if (!tur) continue;
    turSayilari[tur]++;
    const { tarih, yevmiye } = tarihYevmiye(h.tesis || '');
    const aciklama = bosluk(h.aciklama);
    const e = {
      tur,
      aciklama: tarihEki(aciklama, tarih, yevmiye),
      sablon: '',
      kisitliMalik: '',
      kurum: '',
      tarih,
      saat: '',
      yevmiye,
    };
    const lehtar = tireBos(h.lehtar);
    if (lehtar) e.lehtar = lehtar;
    const terkin = tireBos(h.terkin);
    if (terkin) e.terkin = terkin;
    e.kaynak = r.kaynak;
    if (aciklamaSutunu && kesikMi(r, aciklamaSutunu, aciklama)) kesikler.push(bosluk(h.sira));
    const bolum = anahtar(h.bolum);
    hepsi.push(e);
    if (bolum.includes('REHİN')) {
      // "26014 - 27/09/2024 rehinine ait, …": tesis yevmiyesi tutan ipoteğe bağlanır
      const m = aciklama.match(/^(\d+)\s*-\s*(\d{1,2}[./]\d{1,2}[./]\d{4})/);
      const ip = m && ipotekler.find((x) => x.yevmiye === m[1] && (!x.tarih || x.tarih === tarihTire(m[2])));
      if (ip) { ip.rehinSerh.push(e); continue; }
      mulkiyet.push(e);
    } else if (bolum.includes('HİSSE')) {
      mulkiyet.push(e);
    } else {
      tasinmaz.push(e);
    }
  }
  const anahtarFn = (e) => [e.tur, e.aciklama, e.yevmiye, e.lehtar || ''].join('|');
  const tTekil = tekilKaynakli(tasinmaz, anahtarFn);
  const mTekil = tekilKaynakli(mulkiyet, anahtarFn);
  const rehinSayisi = hepsi.length - tasinmaz.length - mulkiyet.length;
  sayim.kayit = tTekil.length + mTekil.length + rehinSayisi;
  sayim.tekrar = tasinmaz.length - tTekil.length + mulkiyet.length - mTekil.length;
  if (kesikler.length) {
    sayimGenel.uyarilar.push({
      kod: 'kesik-hucre', bolum: 'tasinmazSerh',
      mesaj: `${kesikler.length} şerh/beyan açıklaması UYAP çıktısında kesik (sıra ${kesikler.join(', ')}): `
        + 'hücreye sığmayan kısım belgede de yok. Bu kayıtları Web Tapu ya da tapu müdürlüğü kaydından tamamlayın.',
    });
  }
  return { tasinmaz: tTekil, mulkiyet: mTekil, ham: ham.join('\n'), sayim, turSayilari };
}

/**
 * Jasper'ın kırptığı hücre: metin hücrenin alt kenarına dayanıyor, son satır
 * sağ kenara kadar dolu (sözcük kaydırılmış) ve metin bir cümle sonuyla
 * bitmiyor. Kısa tek satırlık açıklama ("Yönetim Planı : 20/08/2019") kesik
 * sayılmaz.
 */
function kesikMi(r, sutun, metin) {
  if (!metin || /[.)]\s*$/.test(metin)) return false;
  const son = r.kaynak[r.kaynak.length - 1];
  if (!son) return false;
  const ogeler = (r.ogeler.aciklama || []).filter((o) => o.s === son.s);
  if (!ogeler.length) return false;
  const satirlar = metinSatirlari(ogeler);
  const sonSatir = satirlar[satirlar.length - 1];
  const satirAraligi = satirlar.length > 1
    ? (satirlar[satirlar.length - 1].ust - satirlar[0].ust) / (satirlar.length - 1)
    : sonSatir.alt - sonSatir.ust + 1.5;
  const hucreAlti = son.k[1] + son.k[3];
  const altBosluk = hucreAlti - sonSatir.alt;
  const sag = Math.max(...sonSatir.ogeler.map((o) => o.x + o.w));
  const sagBosluk = sutun.x1 - sag;
  return altBosluk < 0.75 * satirAraligi && sagBosluk < 0.2 * (sutun.x1 - sutun.x0);
}

// ---------------------------------------------------------------------------
// İpotek
// ---------------------------------------------------------------------------
// Alacaklı hücresi: "ÜNVAN VKN:…(SN:1), DİĞER ÜNVAN VKN:…(SN:2)," → SN'ler atılır
function alacaklilar(metin) {
  const t = bosluk(metin);
  const adlar = [];
  let son = 0;
  for (const m of t.matchAll(/\(SN:\s*\d+\)\s*,?/g)) {
    adlar.push(t.slice(son, m.index));
    son = m.index + m[0].length;
  }
  adlar.push(t.slice(son));
  return adlar.map((a) => bosluk(a).replace(/^,\s*|,\s*$/g, '')).filter(Boolean).join(', ');
}

function ipotekOku(sayfalar, parcalar) {
  const sayim = { baslik: !!parcalar, capa: 0, kayit: 0 };
  // Satır çapası tesis tarihi: alacaklı hücresi çok satırlıdır (ünvan + "VKN:…(SN:…),"),
  // her satırını kayıt başı sanmamak için tek satırlık bir sütun seçildi.
  const t = tabloOku(sayfalar, parcalar, IPOTEK_SUTUNLARI, 'tesis', (m) => /\d{1,2}[./]\d{1,2}[./]\d{4}/.test(m || ''));
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = ['İPOTEK BİLGİSİ', t.baslik.metin];
  const kayitlar = [];
  for (const r of t.satirlar) {
    const h = r.hucreler;
    ham.push(hamSatir(t.sutunlar, h));
    if (!bosluk(h.alacakli) && !bosluk(h.borc)) continue;
    sayim.capa++;
    const { tarih, yevmiye } = tarihYevmiye(h.tesis || '');
    const rehinTuru = asciiDuzelt(h.rehinTipi) || 'İpotek';
    kayitlar.push({
      rehinTuru,
      alacakli: alacaklilar(h.alacakli),
      musterek: bosluk(h.musterek),
      borc: borcTL(h.borc),
      faiz: temizFaiz(h.faiz),
      dereceSira: bolu(h.dereceSira),
      sure: sure(h.sure),
      kurum: '',
      tarih,
      saat: '',
      yevmiye,
      hisse: null,
      hisseler: [],
      rehinSerh: [],
      kaynak: r.kaynak,
    });
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.alacakli}|${e.borc}|${e.yevmiye}|${e.dereceSira}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

// ---------------------------------------------------------------------------
// Muhdesat / teferruat / eklenti
// ---------------------------------------------------------------------------
function eklentiOku(sayfalar, parcalar) {
  const t = tabloOku(sayfalar, parcalar, EKLENTI_SUTUNLARI, 'sira', SIRA_MI);
  if (!t) return { kayitlar: [], ham: '' };
  const ham = ['MUHDESAT / TEFERRUAT / EKLENTİ BİLGİLERİ', t.baslik.metin];
  const kayitlar = [];
  for (const r of t.satirlar) {
    const h = r.hucreler;
    ham.push(hamSatir(t.sutunlar, h));
    if (!SIRA_MI(h.sira)) continue;
    const { tarih, yevmiye } = tarihYevmiye(h.tarihYev || '');
    kayitlar.push({
      sistemNo: '', tip: bosluk(h.tur), tanim: bosluk(h.aciklama),
      kurum: '', tarih, saat: '', yevmiye, kaynak: r.kaynak,
    });
  }
  return { kayitlar, ham: ham.join('\n') };
}
