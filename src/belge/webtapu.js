/**
 * Web Tapu (TKGM) "Tapu Kaydı (Aktif Malikler için Detaylı - ŞBİ var)" ayrıştırıcısı.
 *
 * Belge yapısı (yatay A4):
 *   üst bilgi   : Tarih, (varsa) Kaydı Oluşturan
 *   TAPU KAYIT BİLGİSİ                   iki yan yana etiket:değer ızgarası
 *   TAŞINMAZA AİT ŞERH BEYAN İRTİFAK     Ş/B/İ | Açıklama | Malik/Lehtar | Tesis Kurum Tarih-Yevmiye | Terkin…
 *   MÜLKİYET BİLGİLERİ                   (Hisse) Sistem No | Malik | El Birliği No | Hisse Pay/Payda |
 *                                        Metrekare | Toplam Metrekare | Edinme Sebebi-Tarih-Yevmiye | Terkin…
 *   MÜLKİYETE AİT ŞERH BEYAN İRTİFAK     Ş/B/İ | Açıklama | Kısıtlı Malik (Hisse) Ad Soyad | Malik/Lehtar | …
 *   MÜLKİYETE AİT REHİN BİLGİLERİ        her ipotek bir kutu: Alacaklı | Müşterek Mi? | Borç | Faiz |
 *                                        Derece Sıra | Süre | Tesis Tarih - Yev; içinde "İpoteğin Konulduğu
 *                                        Hisse Bilgisi" tablosu (bir ya da daha çok satır) ve varsa
 *                                        "Rehine Ait Şerh Beyan Bilgisi"
 *
 * Tablolar sayfadan sayfaya taşar; başlık satırı bile sayfa sınırında
 * bölünebilir (ilk satırı bir sayfada, kalanı sonrakinde). Bölüm sınırları
 * başlıkların konumundan, tablo sınırları çizgilerden kurulur; tablo dışında
 * kalan serbest metin (son sayfadaki doğrulama paragrafı) hiçbir bölüme girmez.
 */
import {
  anahtar, bosluk, kutu, ogeKutusu, turNormal, tarihEki, kurumTarihYevmiye,
  sablonAyir, snAyir, adBabaAyir, tireBos, para, temizFaiz, sure, tekilKaynakli,
} from './ortak.js';
import {
  metinSatirlari, hucreMetni, izgaralar, izgaraBul, bantlar, yatayHatlar,
  sutunlariKur, tabloKur, tabloBul, ortaX, ortaY, kodBirlestir, kodDuzelt,
} from './tablo.js';

export const BOLUM_BASLIKLARI = {
  tapuKayit: 'TAPU KAYIT BİLGİSİ',
  tasinmazSerh: 'TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ',
  mulkiyet: 'MÜLKİYET BİLGİLERİ',
  mulkiyetSerh: 'MÜLKİYETE AİT ŞERH BEYAN İRTİFAK BİLGİLERİ',
  rehin: 'MÜLKİYETE AİT REHİN BİLGİLERİ',
  // Bazı bağımsız bölümlerde şerh tablosundan sonra eklenti (otopark, depo…) listesi
  eklenti: 'EKLENTİ BİLGİLERİ',
};

const KAYIT_ALANLARI = [
  ['zeminTipi', 'Zemin Tipi'], ['tasinmazKimlikNo', 'Taşınmaz Kimlik No'], ['ilIlce', 'İl/İlçe'],
  ['kurumAdi', 'Kurum Adı'], ['mahalleKoy', 'Mahalle/Köy Adı'], ['mevkii', 'Mevkii'],
  ['ciltSayfaNo', 'Cilt/Sayfa No'], ['kayitDurum', 'Kayıt Durum'], ['adaParsel', 'Ada/Parsel'],
  ['atYuzolcum', 'AT Yüzölçüm(m2)'], ['bbNitelik', 'Bağımsız Bölüm Nitelik'],
  ['bbBrut', 'Bağımsız Bölüm Brüt YüzÖlçümü'], ['bbNet', 'Bağımsız Bölüm Net YüzÖlçümü'],
  ['blokKatGiris', 'Blok/Kat/Giriş/BBNo'], ['arsaPayPayda', 'Arsa Pay/Payda'],
  ['anaTasinmazNitelik', 'Ana Taşınmaz Nitelik'],
];

// `kod: true`: tarih/yevmiye/pay/numara taşıyan sütun; hücre satırları ayraçta
// bölündüyse boşluksuz birleşir (tablo.js kodBirlestir)
const SBI_SUTUNLARI = [
  { ad: 'tur', etiket: 'Ş/B/İ' },
  { ad: 'aciklama', etiket: 'Açıklama' },
  { ad: 'kisitliMalik', etiket: 'Kısıtlı Malik (Hisse) Ad Soyad' },
  { ad: 'lehtar', etiket: ['Malik/Lehtar', 'Malik/Lehdar'] },
  { ad: 'tesis', etiket: ['Tesis Kurum Tarih-Yevmiye', 'Tesis Tarih - Yev', 'Tarih-Yevmiye'], kod: true },
  { ad: 'terkin', etiket: ['Terkin Sebebi-Tarih-Yevmiye', 'Terkin Sebebi Tarih Yev'], kod: true },
];
const MULKIYET_SUTUNLARI = [
  { ad: 'sistemNo', etiket: '(Hisse) Sistem No', kod: true },
  { ad: 'malik', etiket: 'Malik' },
  { ad: 'elBirligiNo', etiket: 'El Birliği No', kod: true },
  { ad: 'hisse', etiket: 'Hisse Pay/Payda', kod: true },
  { ad: 'metrekare', etiket: 'Metrekare', kod: true },
  { ad: 'toplamMetrekare', etiket: 'Toplam Metrekare', kod: true },
  { ad: 'edinme', etiket: 'Edinme Sebebi-Tarih-Yevmiye', kod: true },
  { ad: 'terkin', etiket: 'Terkin Sebebi-Tarih-Yevmiye', kod: true },
];
const IPOTEK_SUTUNLARI = [
  { ad: 'alacakli', etiket: 'Alacaklı' },
  { ad: 'musterek', etiket: 'Müşterek Mi?' },
  { ad: 'borc', etiket: 'Borç', kod: true },
  { ad: 'faiz', etiket: 'Faiz' },
  { ad: 'dereceSira', etiket: 'Derece Sıra', kod: true },
  { ad: 'sure', etiket: 'Süre' },
  { ad: 'tesis', etiket: ['Tesis Tarih - Yev', 'Tesis Kurum Tarih-Yevmiye'], kod: true },
];
const HISSE_SUTUNLARI = [
  { ad: 'tasinmaz', etiket: 'Taşınmaz' },
  { ad: 'hissePayPayda', etiket: 'Hisse Pay/Payda', kod: true },
  { ad: 'borcluMalik', etiket: 'Borçlu Malik' },
  { ad: 'malikBorc', etiket: 'Malik Borç', kod: true },
  { ad: 'tescil', etiket: ['Tescil Tarih - Yev', 'Tescil Tarih-Yevmiye'], kod: true },
  { ad: 'terkin', etiket: ['Terkin Sebebi Tarih Yev', 'Terkin Sebebi-Tarih-Yevmiye'], kod: true },
];

const EKLENTI_SUTUNLARI = [
  { ad: 'sistemNo', etiket: 'Sistem No', kod: true },
  { ad: 'tip', etiket: 'Tip' },
  { ad: 'tanim', etiket: 'Tanım' },
  { ad: 'tesis', etiket: ['Tesis Kurum Tarih-Yevmiye', 'Tesis Tarih - Yev'], kod: true },
];

// Tapu kaydında ayraçlı kod değerleri: satır sınırında ve aynı satırda eğik
// çizgi çevresinde boşluk kalmaz ("/ ZEMİN//2" → "/ZEMİN//2")
const KOD_ALANLARI = new Set([
  'tasinmazKimlikNo', 'ilIlce', 'ciltSayfaNo', 'adaParsel', 'atYuzolcum', 'bbBrut', 'bbNet', 'blokKatGiris', 'arsaPayPayda',
]);
const kayitDegeri = (alan, ogeler, metin) => (KOD_ALANLARI.has(alan) ? kodDuzelt(hucreMetni(ogeler, { kod: true })) : metin);

const HISSE_ALT_BASLIGI = anahtar('İpoteğin Konulduğu Hisse Bilgisi');
const REHIN_SERH_ALT_BASLIGI = anahtar('Rehine Ait Şerh Beyan Bilgisi');

/** Biçim algılama: Web Tapu'ya özgü sabit başlıkların kaçı var (0..1). */
export function algila(belge) {
  const anahtarlar = new Set();
  for (const s of belge.sayfalar.slice(0, 3)) {
    for (const o of [...s.ustBilgi, ...s.ogeler]) anahtarlar.add(anahtar(o.str));
  }
  const isaretler = [
    'TAPUKAYITBİLGİSİ', anahtar(BOLUM_BASLIKLARI.tasinmazSerh), 'MÜLKİYETBİLGİLERİ',
    'ZEMİNTİPİ', 'TAŞINMAZKİMLİKNO', 'ADAPARSEL',
  ];
  let puan = isaretler.filter((k) => anahtarlar.has(k)).length / isaretler.length;
  // "Tapu Kaydı (...)" başlığı Web Tapu'nun imzasıdır
  const imza = [...anahtarlar].some((k) => k.startsWith('TAPUKAYDI'));
  if (imza) puan = Math.min(1, puan + 0.15);
  // Etiketler başka şablonlarda da geçer (UYAP'ın TAKBİS sorgu raporunda
  // "MÜLKİYET BİLGİLERİ", "Zemin Tipi", "Ada / Parsel" var): Web Tapu'ya özgü
  // bölüm başlıklarından biri yoksa belge Web Tapu sayılmaz.
  const ozgu = imza || anahtarlar.has('TAPUKAYITBİLGİSİ') || anahtarlar.has(anahtar(BOLUM_BASLIKLARI.tasinmazSerh));
  return ozgu ? puan : Math.min(puan, 0.3);
}

/** Web Tapu belgesini v2 veri şemasına ayrıştırır. */
export function ayristir(belge) {
  const sayfalar = belge.sayfalar.map((s) => ({ ...s, izgaralar: izgaralar(s.cizgiler) }));
  const basliklar = basliklariBul(sayfalar);
  const bolge = (ad) => bolgeBul(sayfalar, basliklar, ad);
  const sayim = {};

  const { ustBilgi, kaynak: ustKaynak } = ustBilgiOku(sayfalar, basliklar);
  const { tapuKayit, kaynak: kayitKaynak } = tapuKayitOku(sayfalar, bolge('tapuKayit'));

  const tasinmaz = serhOku(sayfalar, bolge('tasinmazSerh'));
  const eklenti = eklentiOku(sayfalar, bolge('eklenti'));
  const mulkiyet = mulkiyetOku(sayfalar, bolge('mulkiyet'));
  const mulkSerh = serhOku(sayfalar, bolge('mulkiyetSerh'));
  const rehin = rehinOku(sayfalar, bolge('rehin'));

  sayim.tasinmazSerh = tasinmaz.sayim;
  sayim.mulkiyet = mulkiyet.sayim;
  sayim.mulkiyetSerh = mulkSerh.sayim;
  sayim.rehin = rehin.sayim;
  sayim.tapuKayit = { baslik: !!bolge('tapuKayit') };
  // Birden çok Web Tapu çıktısı tek PDF'te birleştirilmiş olabilir (kurum
  // eklerinde sık): her biri kendi "TAPU KAYIT BİLGİSİ" başlığıyla başlar.
  sayim.belge = { tapuKaydi: basliklar.tapuKaydiSayisi };

  return {
    ustBilgi,
    tapuKayit,
    tasinmazSerhBeyan: tasinmaz.kayitlar,
    mulkiyet: mulkiyet.kayitlar,
    mulkiyetSerhBeyan: mulkSerh.kayitlar,
    ipotekler: rehin.kayitlar,
    eklentiler: eklenti.kayitlar,
    kaynak: { ustBilgi: ustKaynak, tapuKayit: kayitKaynak },
    hamMetin: {
      // Eklenti listesi belgede şerh tablosunun hemen ardındadır; arayüzün ham
      // metin görünümünde kaybolmasın diye o bölümün metnine eklenir.
      tasinmazSerh: [tasinmaz.ham, eklenti.ham].filter(Boolean).join('\n\n'),
      mulkiyet: mulkiyet.ham,
      mulkiyetSerh: mulkSerh.ham,
      rehin: rehin.ham,
    },
    _sayim: sayim,
  };
}

// ---------------------------------------------------------------------------
// Bölüm başlıkları ve bölgeler
// ---------------------------------------------------------------------------
function basliklariBul(sayfalar) {
  const hedef = new Map(Object.entries(BOLUM_BASLIKLARI).map(([ad, b]) => [anahtar(b), ad]));
  // Tablo hücrelerinin olağan yazı boyu; bundan belirgin büyük, tablo dışı
  // satırlar (tanınmayan bölüm başlığı, son sayfadaki doğrulama paragrafı)
  // önceki bölümün bittiği yeri gösteren sınırlardır.
  const hucreBoylari = [];
  for (const s of sayfalar) for (const o of s.ogeler) if (izgaraBul(s.izgaralar, o)) hucreBoylari.push(o.boyut);
  hucreBoylari.sort((a, b) => a - b);
  const olagan = hucreBoylari[hucreBoylari.length >> 1] || 12;
  const bulunan = [];
  for (const s of sayfalar) {
    const disarida = s.ogeler.filter((o) => !izgaraBul(s.izgaralar, o));
    for (const satir of metinSatirlari(disarida)) {
      const ad = hedef.get(anahtar(satir.ogeler.map((o) => o.str).join(' '))) || null;
      const iri = Math.max(...satir.ogeler.map((o) => o.boyut)) >= olagan * 1.15;
      if (ad || iri) bulunan.push({ ad, sayfa: s.no, ust: satir.ust, alt: satir.alt });
    }
  }
  bulunan.sort((a, b) => a.sayfa - b.sayfa || a.ust - b.ust);
  // Birden çok Web Tapu çıktısı tek PDF'te birleştirilmişse yalnızca ilki
  // okunur: ikinci "TAPU KAYIT BİLGİSİ" başlığı bütün bölümlerin sınırıdır.
  // Yoksa ilk kayıtta olmayan bir bölüm (ör. rehin) sonraki kayıttan okunurdu.
  const tapuKayitlari = bulunan.filter((b) => b.ad === 'tapuKayit');
  const ikinci = tapuKayitlari[1];
  const ilkKayit = ikinci
    ? [...bulunan.filter((b) => b.sayfa < ikinci.sayfa || (b.sayfa === ikinci.sayfa && b.ust < ikinci.ust)),
      { ad: null, sayfa: ikinci.sayfa, ust: ikinci.ust, alt: ikinci.alt }]
    : bulunan;
  // Aynı başlık iki kez geçerse ilki geçerlidir; adsız sınırların hepsi kalır
  const gorulen = new Set();
  const liste = ilkKayit.filter((b) => {
    if (!b.ad) return true;
    if (gorulen.has(b.ad)) return false;
    gorulen.add(b.ad);
    return true;
  });
  liste.tapuKaydiSayisi = tapuKayitlari.length;
  return liste;
}

// Bir bölümün sayfa sayfa dikey aralıkları: başlığın altından bir sonraki
// başlığın üstüne kadar.
function bolgeBul(sayfalar, basliklar, ad) {
  const i = basliklar.findIndex((b) => b.ad === ad);
  if (i < 0) return null;
  const bas = basliklar[i];
  const son = basliklar[i + 1] || null;
  const parcalar = [];
  for (const s of sayfalar) {
    if (s.no < bas.sayfa) continue;
    if (son && s.no > son.sayfa) break;
    const y0 = s.no === bas.sayfa ? bas.alt : 0;
    const y1 = son && s.no === son.sayfa ? son.ust : s.yukseklik;
    if (y1 > y0) parcalar.push({ sayfa: s.no, y0, y1 });
  }
  return { baslik: bas, parcalar };
}

const sayfaBul = (sayfalar, no) => sayfalar.find((s) => s.no === no);
const bolgedeMi = (o, p) => ortaY(o) >= p.y0 && ortaY(o) <= p.y1;

// ---------------------------------------------------------------------------
// Üst bilgi
// ---------------------------------------------------------------------------
function ustBilgiOku(sayfalar, basliklar) {
  const ustBilgi = {};
  const kaynak = {};
  const ilk = sayfalar[0];
  if (!ilk) return { ustBilgi, kaynak };
  // Tapu kaydı başlığının üstündeki serbest metin (üst bant + gövde başı)
  const sinir = basliklar.find((b) => b.ad === 'tapuKayit');
  const adaylar = [...ilk.ustBilgi, ...ilk.ogeler.filter((o) => !sinir || sinir.sayfa !== ilk.no || o.y < sinir.ust)];
  const satirlar = metinSatirlari(adaylar);

  const etiketli = (etiket, alan) => {
    const ek = anahtar(etiket);
    for (const satir of satirlar) {
      const i = satir.ogeler.findIndex((o) => anahtar(o.str).startsWith(ek));
      if (i < 0) continue;
      const ilkOge = satir.ogeler[i];
      // Etiketten sonraki metin: aynı öğenin kalanı + sağındaki öğeler
      const bas = ilkOge.str.indexOf(':');
      const parcalar = [bas >= 0 ? ilkOge.str.slice(bas + 1) : '', ...satir.ogeler.slice(i + 1).map((o) => o.str)];
      const deger = bosluk(parcalar.join(' '));
      if (!deger) continue;
      ustBilgi[alan] = deger;
      kaynak[alan] = [ogeKutusu(ilk.no, satir.ogeler.slice(i))];
      return;
    }
  };
  etiketli('Tarih:', 'belgeTarihi');
  etiketli('Kaydı Oluşturan:', 'kaydiOlusturan');

  // Bazı Web Tapu çıktılarında "Makbuz No | Dekont No | Başvuru No" başlıkları
  // ve altında değerleri bulunur: değer, etiketin hemen altındaki satırdadır.
  for (const [alan, etiket] of [['makbuzNo', 'Makbuz No'], ['dekontNo', 'Dekont No'], ['basvuruNo', 'Başvuru No']]) {
    const e = adaylar.find((o) => anahtar(o.str) === anahtar(etiket));
    if (!e) continue;
    const alt = adaylar
      .filter((o) => o.y > e.y + e.h * 0.5 && o.y < e.y + e.h * 2.5 && ortaX(o) >= e.x - 10 && ortaX(o) <= e.x + e.w + 10)
      .sort((a, b) => a.y - b.y)[0];
    if (alt && bosluk(alt.str)) {
      ustBilgi[alan] = bosluk(alt.str);
      kaynak[alan] = [ogeKutusu(ilk.no, [alt])];
    }
  }
  return { ustBilgi, kaynak };
}

// ---------------------------------------------------------------------------
// Tapu kayıt bilgisi: etiket:değer ızgaraları
// ---------------------------------------------------------------------------
function tapuKayitOku(sayfalar, bolgeBilgisi) {
  const tapuKayit = {};
  const kaynak = {};
  if (!bolgeBilgisi) return { tapuKayit, kaynak };
  const etiketler = new Map(KAYIT_ALANLARI.map(([alan, e]) => [anahtar(e), alan]));
  const bulunan = new Map();

  for (const p of bolgeBilgisi.parcalar) {
    const s = sayfaBul(sayfalar, p.sayfa);
    const ogeler = s.ogeler.filter((o) => bolgedeMi(o, p));
    const izg = s.izgaralar.filter((g) => g.y0 >= p.y0 - 2 && g.y1 <= p.y1 + 2)
      .sort((a, b) => a.x0 - b.x0);
    for (const g of izg) {
      for (const bant of bantlar(g, ogeler)) {
        const h = bant.hucreler;
        for (let j = 0; j + 1 < h.length; j += 2) {
          const alan = etiketler.get(anahtar(h[j].metin));
          if (!alan || bulunan.has(alan)) continue;
          const d = h[j + 1];
          bulunan.set(alan, { deger: kayitDegeri(alan, d.ogeler, d.metin), kutu: kutu(p.sayfa, d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0) });
        }
      }
    }
    if (!izg.length) cizgisizEtiketDeger(ogeler, etiketler, bulunan, p.sayfa);
  }
  for (const [alan] of KAYIT_ALANLARI) {
    if (!bulunan.has(alan)) continue;
    tapuKayit[alan] = bulunan.get(alan).deger;
    kaynak[alan] = [bulunan.get(alan).kutu];
  }
  return { tapuKayit, kaynak };
}

// Çizgi yoksa (ör. ileride OCR'dan gelen sayfa): her metin satırında etiket
// öğesini bul, değer aynı satırda sağındaki öğelerdir (bir sonraki etikete dek).
function cizgisizEtiketDeger(ogeler, etiketler, bulunan, sayfa) {
  for (const satir of metinSatirlari(ogeler)) {
    const o = satir.ogeler;
    for (let i = 0; i < o.length; i++) {
      const k = anahtar(o[i].str);
      const alan = etiketler.get(k);
      if (!alan || bulunan.has(alan)) continue;
      const degerler = [];
      for (let j = i + 1; j < o.length && !etiketler.has(anahtar(o[j].str)); j++) degerler.push(o[j]);
      bulunan.set(alan, { deger: kayitDegeri(alan, degerler, hucreMetni(degerler)), kutu: ogeKutusu(sayfa, degerler.length ? degerler : [o[i]]) });
    }
  }
}

const hamSatir = (sutunlar, hucreler) => sutunlar.map((c) => hucreler[c.ad ?? c.etiket] || '').join(' | ');

// ---------------------------------------------------------------------------
// Şerh / Beyan / İrtifak tabloları (taşınmaza ve mülkiyete ait)
// ---------------------------------------------------------------------------
function serhOku(sayfalar, bolgeBilgisi) {
  const sayim = { baslik: !!bolgeBilgisi, capa: 0, kayit: 0 };
  const t = bolgeBilgisi && tabloBul(sayfalar, bolgeBilgisi.parcalar, SBI_SUTUNLARI);
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = [t.baslik.metin];
  const kayitlar = [];
  const satirlar = tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'tur', capaMi: (m) => !!turNormal(m) });
  for (const r of satirlar) {
    ham.push(hamSatir(t.sutunlar, r.hucreler));
    const e = serhKaydi(r.hucreler, r.kaynak);
    if (e) kayitlar.push(e);
  }
  // Öz denetim için çapa sayımı: Ş/B/İ sütunundaki tür sözcükleri
  const turSutun = t.sutunlar.find((c) => c.ad === 'tur');
  if (turSutun) {
    for (const p of t.parcalar) {
      sayim.capa += metinSatirlari(p.ogeler.filter((o) => ortaX(o) >= turSutun.x0 && ortaX(o) <= turSutun.x1))
        .filter((s) => turNormal(s.ogeler.map((o) => o.str).join(' '))).length;
    }
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => [e.tur, e.aciklama, e.yevmiye, e.kisitliMalik, e.lehtar || ''].join('|'));
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

/** Ş/B/İ tablosunun bir satırından kayıt (rehine ait şerh de aynı yapıdadır). */
export function serhKaydi(h, kaynak) {
  const tur = turNormal(h.tur);
  if (!tur) return null;
  const { aciklama: ham, sablon } = sablonAyir(h.aciklama || '');
  const { kurum, tarih, saat, yevmiye } = kurumTarihYevmiye(h.tesis || '');
  const e = {
    tur,
    aciklama: tarihEki(ham, tarih, yevmiye),
    sablon,
    kisitliMalik: tireBos(h.kisitliMalik),
    kurum,
    tarih,
    saat,
    yevmiye,
  };
  // Lehtar hücresi "(SN:…) AD …" diye başlar: sistem numarası alacaklıda olduğu
  // gibi atılır (rapor metnine ve tabloya yalnız kişi/kurum/parsel tanımı girer)
  const lehtar = snAyir(tireBos(h.lehtar)).ad;
  if (lehtar) e.lehtar = lehtar;
  const terkin = tireBos(h.terkin);
  if (terkin) e.terkin = terkin;
  e.kaynak = kaynak;
  return e;
}

// ---------------------------------------------------------------------------
// Mülkiyet
// ---------------------------------------------------------------------------
function mulkiyetOku(sayfalar, bolgeBilgisi) {
  const sayim = { baslik: !!bolgeBilgisi, capa: 0, kayit: 0 };
  const t = bolgeBilgisi && tabloBul(sayfalar, bolgeBilgisi.parcalar, MULKIYET_SUTUNLARI);
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = [t.baslik.metin];
  const kayitlar = [];
  const snMi = (m) => /^\(SN:\s*\d+\)/.test(m || '');
  for (const r of tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'malik', capaMi: snMi })) {
    ham.push(hamSatir(t.sutunlar, r.hucreler));
    const h = r.hucreler;
    const { sn, ad } = snAyir(h.malik);
    // Web Tapu'da her malik hücresi "(SN:…)" ile başlar; SN'siz satır kayıt
    // değildir (tanınmamış başlık artığı ya da bozuk satır) — öz denetim uyarır.
    if (!sn) continue;
    const { adSoyad, babaAdi } = adBabaAyir(ad);
    const ed = edinmeAyir(h.edinme);
    const e = {
      sistemNo: tireBos(h.sistemNo),
      sn,
      malik: ad,
      adSoyad,
      babaAdi,
      hisse: tireBos(h.hisse),
      metrekare: tireBos(h.metrekare),
      toplamMetrekare: tireBos(h.toplamMetrekare),
      edinmeSebebi: ed.sebep,
      edinmeTarihi: ed.tarih,
      edinmeYevmiye: ed.yevmiye,
    };
    const eb = tireBos(h.elBirligiNo);
    if (eb) e.elBirligiNo = eb;
    const terkin = tireBos(h.terkin);
    if (terkin) e.terkin = terkin;
    e.kaynak = r.kaynak;
    kayitlar.push(e);
  }
  const malikSutun = t.sutunlar.find((c) => c.ad === 'malik');
  if (malikSutun) {
    for (const p of t.parcalar) {
      sayim.capa += p.ogeler.filter((o) => ortaX(o) >= malikSutun.x0 && ortaX(o) <= malikSutun.x1 && snMi(o.str)).length;
    }
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.sn}|${e.hisse}|${e.sistemNo}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

// ---------------------------------------------------------------------------
// Eklenti bilgileri (Sistem No | Tip | Tanım | Tesis Kurum Tarih-Yevmiye)
// ---------------------------------------------------------------------------
function eklentiOku(sayfalar, bolgeBilgisi) {
  const t = bolgeBilgisi && tabloBul(sayfalar, bolgeBilgisi.parcalar, EKLENTI_SUTUNLARI);
  if (!t) return { kayitlar: [], ham: '' };
  const ham = [BOLUM_BASLIKLARI.eklenti, t.baslik.metin];
  const kayitlar = [];
  for (const r of tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'sistemNo', capaMi: (m) => /^\d+$/.test(m || '') })) {
    ham.push(hamSatir(t.sutunlar, r.hucreler));
    const h = r.hucreler;
    const { kurum, tarih, saat, yevmiye } = kurumTarihYevmiye(h.tesis || '');
    kayitlar.push({
      sistemNo: tireBos(h.sistemNo), tip: bosluk(h.tip), tanim: bosluk(h.tanim),
      kurum, tarih, saat, yevmiye, kaynak: r.kaynak,
    });
  }
  return { kayitlar, ham: ham.join('\n') };
}

/** "Satış 14-11-2022 5151" → sebep / tarih / yevmiye */
export function edinmeAyir(s) {
  const t = bosluk(s);
  const m = t.match(/^(.*?)\s*(\d{1,2}-\d{1,2}-\d{4})\s*(\d*)\s*$/);
  if (!m) return { sebep: tireBos(t), tarih: '', yevmiye: '' };
  return { sebep: m[1].replace(/\s*-\s*$/, '').trim(), tarih: m[2], yevmiye: m[3] };
}

// ---------------------------------------------------------------------------
// Rehin (ipotek) kutuları
// ---------------------------------------------------------------------------
// Rehin hanesindeki her kayıt bir kutudur: en üstte rehin türü ("Ipotek",
// "BosRehin" …), altında Alacaklı | Müşterek Mi? | … sütun başlığı, özet satırı
// ve iç tablolar. Kutu, başlık metnine göre DEĞİL kendi sütun başlığı bandına
// göre tanınır: bilinmeyen bir rehin türü de kayıt olarak okunur. Sütun
// başlığı olmayan kutu, sayfa sınırında bölünmüş önceki kutunun devamıdır.
// (anahtar Türkçe büyük harfe çevirir: "BosRehin" → "BOSREHİN")
const REHIN_TURLERI = { IPOTEK: 'İpotek', İPOTEK: 'İpotek', BOSREHİN: 'Boş Rehin', BOŞREHİN: 'Boş Rehin' };

function rehinOku(sayfalar, bolgeBilgisi) {
  const sayim = { baslik: !!bolgeBilgisi, capa: 0, kayit: 0 };
  if (!bolgeBilgisi) return { kayitlar: [], ham: '', sayim };
  const kayitlar = [];
  const ham = [];
  let onceki = null; // sayfa sınırında bölünen kutunun devamı için

  for (const p of bolgeBilgisi.parcalar) {
    const s = sayfaBul(sayfalar, p.sayfa);
    const ogeler = s.ogeler.filter((o) => bolgedeMi(o, p));
    // Öz denetim çapası: kutu tanımadan bağımsız olarak "Alacaklı" sütun başlıkları
    sayim.capa += ogeler.filter((o) => anahtar(o.str) === 'ALACAKLI').length;
    const kutular = s.izgaralar.filter((g) => g.y0 >= p.y0 - 2 && g.y0 <= p.y1);
    const disKutular = kutular.filter((g) => !kutular.some((d) => d !== g && icinde(g, d)));
    for (const g of disKutular) {
      const ip = rehinKutusu(s, g, ogeler, kutular, ham);
      if (ip) { kayitlar.push(ip); onceki = ip; }
      else if (onceki) kutuDevami(s, g, ogeler, kutular, onceki, ham);
    }
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.rehinTuru}|${e.alacakli}|${e.borc}|${e.yevmiye}|${e.dereceSira}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  for (const e of sonuc) {
    e.hisse = e.hisseler[0] || null;
    delete e._sutunlar;
    delete e._son;
  }
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

const icinde = (ic, dis) => ic.x0 >= dis.x0 - 1 && ic.x1 <= dis.x1 + 1 && ic.y0 >= dis.y0 - 1 && ic.y1 <= dis.y1 + 1;
const icindeOge = (o, g) => ortaX(o) >= g.x0 && ortaX(o) <= g.x1 && ortaY(o) >= g.y0 && ortaY(o) <= g.y1;

function rehinKutusu(s, kutuIzg, ogeler, kutular, ham) {
  const icOgeler = ogeler.filter((o) => icindeOge(o, kutuIzg));
  const ic = kutular.filter((g) => g !== kutuIzg && icinde(g, kutuIzg)).sort((a, b) => a.y0 - b.y0);
  const icIzgaraOgesi = (o) => ic.some((g) => icindeOge(o, g));

  // Sütun başlığı bandı: kutunun kendi yatay hatları arasında, etiketlerinin
  // en az üçü Alacaklı/Borç/Derece… ile eşleşen ilk bant
  const ys = yatayHatlar(kutuIzg.yatay, kutuIzg.x0, kutuIzg.x1);
  let sutunlar = null, bandUst, bandAlt;
  for (let i = 0; i + 1 < ys.length && !sutunlar; i++) {
    const bOgeler = icOgeler.filter((o) => ortaY(o) >= ys[i] && ortaY(o) <= ys[i + 1] && !icIzgaraOgesi(o));
    if (!bOgeler.length) continue;
    const aday = sutunlariKur({ ogeler: bOgeler, dikey: kutuIzg.dikey, y0: ys[i], y1: ys[i + 1], tanimlar: IPOTEK_SUTUNLARI });
    if (aday.filter((c) => c.ad).length >= 3) { sutunlar = aday; bandUst = ys[i]; bandAlt = ys[i + 1]; }
  }
  if (!sutunlar) return null;
  // Rehin türü: sütun başlığının üstündeki başlık satırı
  const baslikMetni = hucreMetni(icOgeler.filter((o) => ortaY(o) < bandUst && !icIzgaraOgesi(o)));
  const rehinTuru = REHIN_TURLERI[anahtar(baslikMetni)] || baslikMetni;

  // Özet satırı: sütun başlığının altından ilk iç tabloya/alt başlığa kadar
  const altBasliklar = icOgeler.filter((o) => [HISSE_ALT_BASLIGI, REHIN_SERH_ALT_BASLIGI].includes(anahtar(o.str)));
  const ozetSonu = Math.min(kutuIzg.y1, ...ic.map((g) => g.y0), ...altBasliklar.map((o) => o.y));
  const ozetOgeleri = icOgeler.filter((o) => ortaY(o) > bandAlt && ortaY(o) < ozetSonu && !icIzgaraOgesi(o));
  const satir = tabloKur({
    parcalar: [{ sayfa: s.no, x0: kutuIzg.x0, x1: kutuIzg.x1, y0: bandAlt, y1: ozetSonu, ogeler: ozetOgeleri, yatay: [] }],
    sutunlar, capa: 'alacakli', capaMi: (m) => /^\(SN:/.test(m || ''),
  });
  const h = satir.length ? birlestir(satir, sutunlar) : {};
  ham.push(baslikMetni || 'Rehin');
  ham.push(sutunlar.map((c) => c.etiket).join(' | '));
  ham.push(hamSatir(sutunlar, h));

  const { ad } = snAyir(h.alacakli);
  const tesis = kurumTarihYevmiye(h.tesis || '');
  const ip = {
    rehinTuru,
    alacakli: ad,
    musterek: bosluk(h.musterek),
    borc: para(h.borc),
    faiz: temizFaiz(h.faiz),
    dereceSira: bosluk(h.dereceSira),
    sure: sure(h.sure),
    kurum: tesis.kurum,
    tarih: tesis.tarih,
    saat: tesis.saat,
    yevmiye: tesis.yevmiye,
    hisse: null,
    hisseler: [],
    rehinSerh: [],
    kaynak: [kutu(s.no, kutuIzg.x0, kutuIzg.y0, kutuIzg.x1 - kutuIzg.x0, kutuIzg.y1 - kutuIzg.y0)],
  };
  if (!ad && !ip.borc && !ip.yevmiye) return null;
  icTablolar(s, ic, icOgeler, altBasliklar, ip, ham);
  return ip;
}

// Kutunun içindeki "İpoteğin Konulduğu Hisse Bilgisi" ve "Rehine Ait Şerh
// Beyan Bilgisi" tabloları. Tablonun türü üstündeki alt başlıktan, alt başlık
// yoksa başlık satırının etiketlerinden anlaşılır.
function icTablolar(s, ic, icOgeler, altBasliklar, ip, ham) {
  for (const g of ic) {
    const ustteki = altBasliklar.filter((o) => o.y < g.y0 + 2).sort((a, b) => b.y - a.y)[0];
    const ogeler = icOgeler.filter((o) => icindeOge(o, g));
    let tur = ustteki ? (anahtar(ustteki.str) === REHIN_SERH_ALT_BASLIGI ? 'serh' : 'hisse') : null;
    const bant = bantlar(g, ogeler);
    if (!bant.length) continue;
    const ilkBant = bant[0];
    if (!tur) tur = ilkBant.hucreler.some((c) => anahtar(c.metin) === 'ŞBİ') ? 'serh' : 'hisse';
    icTabloOku(s, g, ogeler, ilkBant, tur, ip, ham, ustteki);
  }
}

function icTabloOku(s, g, ogeler, ilkBant, tur, ip, ham, altBaslik) {
  const tanimlar = tur === 'serh' ? SBI_SUTUNLARI : HISSE_SUTUNLARI;
  let sutunlar = sutunlariKur({ ogeler: ilkBant.hucreler.flatMap((c) => c.ogeler), dikey: g.dikey, y0: ilkBant.y0, y1: ilkBant.y1, tanimlar });
  // Başlık eşleşmediyse (devam sayfası, başlık tekrarı yok) önceki sütunlar
  const eslesen = sutunlar.filter((c) => c.ad).length;
  let y0 = ilkBant.y1;
  if (eslesen < 2 && ip._sutunlar?.[tur]) {
    sutunlar = ip._sutunlar[tur];
    y0 = g.y0;
  }
  ip._sutunlar = { ...(ip._sutunlar || {}), [tur]: sutunlar };
  const satirlar = tabloKur({
    parcalar: [{ sayfa: s.no, x0: g.x0, x1: g.x1, y0, y1: g.y1, ogeler, yatay: g.yatay }],
    sutunlar,
    capa: tur === 'serh' ? 'tur' : 'hissePayPayda',
    capaMi: tur === 'serh' ? (m) => !!turNormal(m) : (m) => /\d+\s*\/\s*\d+/.test(m || ''),
  });
  if (altBaslik) ham.push(bosluk(altBaslik.str));
  if (eslesen >= 2) ham.push(sutunlar.map((c) => c.etiket).join(' | '));
  const dizi = tur === 'serh' ? ip.rehinSerh : ip.hisseler;
  const kur = tur === 'serh' ? serhKaydi : hisseKaydi;
  ip._son ||= {};
  for (const r of satirlar) {
    ham.push(hamSatir(sutunlar, r.hucreler));
    const onceki = ip._son[tur];
    if (r.devamMi && onceki) {
      // Sayfa başında çapasız satır: önceki sayfadaki son satırın devamı.
      // Hücreler birleştirilip kayıt yeniden kurulur (tescil/tarih hücresi de
      // bölünmüş olabilir).
      const birlesik = {};
      const kodlu = new Set(sutunlar.filter((c) => c.kod).map((c) => c.ad));
      for (const k of new Set([...Object.keys(onceki.hucreler), ...Object.keys(r.hucreler)])) {
        birlesik[k] = kodlu.has(k)
          ? kodBirlestir(onceki.hucreler[k], r.hucreler[k])
          : bosluk(`${onceki.hucreler[k] || ''} ${r.hucreler[k] || ''}`);
      }
      const kayit = kur(birlesik, [...onceki.kaynak, ...r.kaynak]);
      if (kayit) {
        dizi[onceki.indeks] = kayit;
        ip._son[tur] = { hucreler: birlesik, kaynak: kayit.kaynak, indeks: onceki.indeks };
      }
      continue;
    }
    const kayit = kur(r.hucreler, r.kaynak);
    if (!kayit) continue;
    dizi.push(kayit);
    ip._son[tur] = { hucreler: r.hucreler, kaynak: r.kaynak, indeks: dizi.length - 1 };
  }
}

/** "İpoteğin Konulduğu Hisse Bilgisi" tablosunun bir satırından hisse kaydı. */
function hisseKaydi(h, kaynak) {
  const tescil = kurumTarihYevmiye(h.tescil || '');
  const hs = {
    tasinmaz: bosluk(h.tasinmaz),
    hissePayPayda: bosluk(h.hissePayPayda),
    borcluMalik: snAyir(h.borcluMalik).ad,
    malikBorc: para(h.malikBorc),
    kurum: tescil.kurum,
    tarih: tescil.tarih,
    saat: tescil.saat,
    yevmiye: tescil.yevmiye,
  };
  const terkin = tireBos(h.terkin);
  if (terkin) hs.terkin = terkin;
  hs.kaynak = kaynak;
  return hs;
}

// Sayfa başındaki başlıksız kutu: önceki ipoteğin iç tablolarının devamı
function kutuDevami(s, g, ogeler, kutular, ip, ham) {
  const icOgeler = ogeler.filter((o) => icindeOge(o, g));
  const ic = kutular.filter((d) => d !== g && icinde(d, g)).sort((a, b) => a.y0 - b.y0);
  const altBasliklar = icOgeler.filter((o) => [HISSE_ALT_BASLIGI, REHIN_SERH_ALT_BASLIGI].includes(anahtar(o.str)));
  ip.kaynak.push(kutu(s.no, g.x0, g.y0, g.x1 - g.x0, g.y1 - g.y0));
  if (!ic.length) return;
  // Alt başlıksız ilk iç tablo, önceki sayfada son okunan tablonun devamıdır
  const sonTur = ip.rehinSerh.length && !altBasliklar.length ? 'serh' : 'hisse';
  for (const d of ic) {
    const ustteki = altBasliklar.filter((o) => o.y < d.y0 + 2).sort((a, b) => b.y - a.y)[0];
    const dOgeler = icOgeler.filter((o) => icindeOge(o, d));
    const bant = bantlar(d, dOgeler);
    if (!bant.length) continue;
    const tur = ustteki ? (anahtar(ustteki.str) === REHIN_SERH_ALT_BASLIGI ? 'serh' : 'hisse') : sonTur;
    icTabloOku(s, d, dOgeler, bant[0], tur, ip, ham, ustteki);
  }
}

// Birden çok satır (özet satırında beklenmez ama olursa) tek hücre kümesine
function birlestir(satirlar, sutunlar = []) {
  const kodlu = new Set(sutunlar.filter((c) => c.kod).map((c) => c.ad));
  const h = {};
  for (const r of satirlar) {
    for (const [k, v] of Object.entries(r.hucreler)) {
      if (v) h[k] = kodlu.has(k) ? kodBirlestir(h[k], v) : bosluk(`${h[k] || ''} ${v}`);
    }
  }
  return h;
}

export { KAYIT_ALANLARI };
