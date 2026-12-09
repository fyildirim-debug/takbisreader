/**
 * Kurumların TAKBİS raporları: TOKİ ve Vakıflar Genel Müdürlüğü (VGM).
 *
 * İkisi de "TAŞINMAZA AİT TAPU KAYDI" başlığıyla başlar ama Web Tapu ile de,
 * birbirleriyle de aynı değildir. Okuma EN İYİ ÇABADIR: belgede olmayan alan
 * (VGM'de yevmiye, TOKİ'de mülkiyet metrekaresi) boş kalır ve öz denetim bunu
 * eksik alan olarak söyler; tahminle doldurulmaz.
 *
 * TOKİ (JasperReports "tkgm_tasinmaz", 595×942 pt, her taşınmaz yeni sayfada):
 *   üst: logo, "T.C. TOPLU KONUT İDARESİ BAŞKANLIĞI"; altlıkta "Takbis Sorgu Zamanı"
 *   tapu kaydı : iki sütunlu "Etiket : değer" (Zemin Tipi … Cilt / Sayfa No |
 *                Ada / Parsel, Arsa Alanı, Nitelik, Taşınmaz Durumu)
 *   HİSSE BİLGİSİ  Ad | Hisse Pay / Payda (ondalıklı) | Edinme Tarihi | İştirak No |
 *                  Hisse Tipi | Yevmiye No | Edinme Şekli
 *   ŞERH / BEYAN / İRTİFAK BİLGİSİ  Hisse Id | Durumu | Hisse Bilgisi | Hisse Pay/Payda |
 *                  İştirak No | Hisse Tip | Yevmiye No | Yevmiye Tarihi | Cümle
 *   REHİN BİLGİSİ  Yevmiye No | Yevmiye Tarihi | Cümle | Miktar | Derece, ardından
 *                  "Alacaklılar" ve "(SN:…) ÜNVAN VKN:…" satırları
 *   Boş bölüm başlığın sonundaki "--" ile gösterilir ("ŞERH BİLGİSİ --").
 *
 * VGM (Word'e yapıştırılmış kurum çıktısı, aynı sayfada birden çok kayıt):
 *   sağ üstte gri not: "… gg/aa/yyyy tarihli TAKBİS verileri kullanılarak
 *   üretilmiştir", "Bu belge gg.aa.yyyy tarihinde, saat ss:dd'da <ad> tarafından
 *   oluşturulmuştur."
 *   tapu kaydı : iki sütunlu "Etiket : değer"; etiketler iki satıra bölünebilir
 *   Mülkiyet Bilgileri  Adı/Soyadı/Ünvan | TC Kimlik/Vergi No | Ana Adı-Baba Adı |
 *                  Hisse Oranı | Arsa Payı Hisse Miktarı | Edinme Şekli | Edinme Tarihi |
 *                  Yevmiye No; hisseye bağlı şerh/beyan malik satırının ALTINDA, sütun
 *                  çizgisiz gri satırdır
 *   Taşınmaz Üzerindeki Şerh/Beyan/İrtifak Bilgileri  İşlem Türü | İşlem Tarihi | Açıklama
 *   Muhdesatlar (Ağaç, Konut, …)  Türü | Açıklama | Tanım | Yevmiye Tarihi | Yevmiye No
 *   Şerh/beyan açıklaması ham "anahtar=değer" listesidir: "Şablon=…, Cümle=…,
 *   Malik/Lehtar=(SN:…) …, Başlama Tarihi=…, Bitiş Tarihi=01.01.3000 …".
 */
import {
  bosluk, ogeKutusu, tireBos, turNormal, tarihEki, snAyir, adBabaAyir, temizFaiz, tekilKaynakli,
} from './ortak.js';
import { metinSatirlari, hucreMetni } from './tablo.js';
import {
  sayfaBul, ifadeleriBul, bolge, bolgeOgeleri, etiketDegerOku, bantliTabloOku, hamSatir, satirOgeleri,
  asciiDuzelt, tarihTire, bosTarihMi, payKesir, trSayi, borcTL, bolu,
} from './etiketli.js';

const NOT_BOS = /--\s*$/;

// ===========================================================================
// TOKİ
// ===========================================================================
const TOKI_BASLIKLAR = {
  tapuKayit: ['TAŞINMAZAAİTTAPUKAYDI'],
  hisse: ['HİSSEBİLGİSİ'],
  serh: ['ŞERHBİLGİSİ'],
  beyan: ['BEYANBİLGİSİ'],
  irtifak: ['İRTİFAKBİLGİSİ'],
  rehin: ['REHİNBİLGİSİ'],
};

const TOKI_KAYIT = [
  ['zeminTipi', 'Zemin Tipi'], ['zeminNo', 'Zemin No'], ['ilIlce', ['İl / İlçe', 'İl/İlçe']],
  ['kurumAdi', 'Kurum Adı'], ['mahalleKoy', ['Mahalle / Köy Adı', 'Mahalle/Köy Adı']], ['mevkii', 'Mevkii'],
  ['ciltSayfaNo', ['Cilt / Sayfa No', 'Cilt/Sayfa No']], ['adaParsel', ['Ada / Parsel', 'Ada/Parsel']],
  ['arsaAlani', 'Arsa Alanı'], ['nitelik', 'Nitelik'], ['kayitDurum', 'Taşınmaz Durumu'],
  ['blokKatGiris', ['Blok / Kat / Giriş / BB No', 'Blok/Kat/Giriş-B.B.No']], ['arsaPayPayda', ['Arsa Pay / Payda', 'Arsa Pay/Payda']],
];

const TOKI_HISSE = [
  { ad: 'ad', etiket: 'Ad' }, { ad: 'hisse', etiket: 'Hisse Pay / Payda' }, { ad: 'edinmeTarihi', etiket: 'Edinme Tarihi' },
  { ad: 'istirakNo', etiket: 'İştirak No' }, { ad: 'hisseTipi', etiket: 'Hisse Tipi' }, { ad: 'yevmiye', etiket: 'Yevmiye No' },
  { ad: 'edinme', etiket: 'Edinme Şekli' },
];
const TOKI_SBI = [
  { ad: 'hisseId', etiket: 'Hisse Id' }, { ad: 'durum', etiket: 'Durumu' }, { ad: 'hisseBilgisi', etiket: 'Hisse Bilgisi' },
  { ad: 'hisse', etiket: 'Hisse Pay/Payda' }, { ad: 'istirakNo', etiket: 'İştirak No' }, { ad: 'hisseTipi', etiket: 'Hisse Tip' },
  { ad: 'yevmiye', etiket: 'Yevmiye No' }, { ad: 'tarih', etiket: 'Yevmiye Tarihi' }, { ad: 'cumle', etiket: 'Cümle' },
];
const TOKI_REHIN = [
  { ad: 'yevmiye', etiket: 'Yevmiye No' }, { ad: 'tarih', etiket: 'Yevmiye Tarihi' }, { ad: 'cumle', etiket: 'Cümle' },
  { ad: 'miktar', etiket: 'Miktar' }, { ad: 'derece', etiket: 'Derece' },
];

/** TOKİ kurum raporunu (tek kayıt) v2 veri şemasına ayrıştırır. */
export function ayristirToki(belge) {
  const sayfalar = belge.sayfalar;
  const basliklar = ifadeleriBul(sayfalar, TOKI_BASLIKLAR, { buyukHarf: true });
  const bolgesi = (ad) => bolge(sayfalar, basliklar, ad);
  const bosMu = (ad) => basliklar.some((b) => b.ad === ad && NOT_BOS.test(b.metin));
  const sayim = {};

  // Üst bilgi: kurum adı ve altlıktaki sorgu zamanı
  const ustBilgi = {};
  const ustKaynak = {};
  const ilk = sayfalar[0];
  const kurumOgesi = ilk && ilk.ogeler.find((o) => /BAŞKANLIĞI|MÜDÜRLÜĞÜ|BAKANLIĞI/.test(o.str) && o.y < ilk.yukseklik * 0.2);
  if (kurumOgesi) ustBilgi.kurum = bosluk(kurumOgesi.str);
  for (const s of sayfalar) {
    const altlik = metinSatirlari([...(s.gurultu || []), ...s.ogeler].filter((o) => o.y > s.yukseklik * 0.85))
      .map((st) => ({ st, metin: bosluk(st.ogeler.map((o) => o.str).join(' ')) }))
      .find((x) => /Takbis Sorgu Zamanı/i.test(x.metin));
    if (!altlik) continue;
    const m = altlik.metin.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s+(\d{1,2})[.:](\d{2})\s*(AM|PM|ÖÖ|ÖS)?/i);
    if (m) {
      let saat = Number(m[2]);
      if (/PM|ÖS/i.test(m[4] || '') && saat < 12) saat += 12;
      if (/AM|ÖÖ/i.test(m[4] || '') && saat === 12) saat = 0;
      ustBilgi.belgeTarihi = `${tarihTire(m[1])} ${String(saat).padStart(2, '0')}:${m[3]}`;
      const o = altlik.st.ogeler;
      ustKaynak.belgeTarihi = [ogeKutusu(s.no, o)];
    }
    break;
  }

  const { tapuKayit, kaynak: kayitKaynak } = tokiTapuKaydi(sayfalar, bolgesi('tapuKayit'));
  sayim.tapuKayit = { baslik: !!bolgesi('tapuKayit') };

  const mulk = tokiMulkiyet(sayfalar, bosMu('hisse') ? null : bolgesi('hisse'));
  sayim.mulkiyet = mulk.sayim;

  const tasinmaz = [], mulkiyetSerh = [], hamSbi = [];
  const sbiSayim = { baslik: false, capa: 0, kayit: 0, tekrar: 0 };
  for (const [ad, tur] of [['serh', 'Şerh'], ['beyan', 'Beyan'], ['irtifak', 'İrtifak']]) {
    if (bosMu(ad) || !bolgesi(ad)) continue;
    sbiSayim.baslik = true;
    const r = tokiSbi(sayfalar, bolgesi(ad), tur);
    tasinmaz.push(...r.tasinmaz);
    mulkiyetSerh.push(...r.mulkiyet);
    sbiSayim.capa += r.capa;
    hamSbi.push(r.ham);
  }
  const anahtarFn = (e) => [e.tur, e.aciklama, e.yevmiye, e.kisitliMalik].join('|');
  const tTekil = tekilKaynakli(tasinmaz, anahtarFn);
  const mTekil = tekilKaynakli(mulkiyetSerh, anahtarFn);
  sbiSayim.kayit = tTekil.length + mTekil.length;
  sbiSayim.tekrar = tasinmaz.length + mulkiyetSerh.length - sbiSayim.kayit;
  sayim.tasinmazSerh = sbiSayim;

  const rehin = bosMu('rehin') ? { kayitlar: [], ham: '', sayim: { baslik: true, capa: 0, kayit: 0 } }
    : tokiRehin(sayfalar, bolgesi('rehin'));
  sayim.rehin = rehin.sayim;

  return {
    ustBilgi, tapuKayit,
    tasinmazSerhBeyan: tTekil, mulkiyet: mulk.kayitlar, mulkiyetSerhBeyan: mTekil, ipotekler: rehin.kayitlar,
    eklentiler: [],
    kaynak: { ustBilgi: ustKaynak, tapuKayit: kayitKaynak },
    hamMetin: { tasinmazSerh: hamSbi.filter(Boolean).join('\n\n'), mulkiyet: mulk.ham, mulkiyetSerh: '', rehin: rehin.ham },
    _sayim: sayim,
  };
}

function tokiTapuKaydi(sayfalar, parcalar) {
  const tapuKayit = {};
  const kaynak = {};
  if (!parcalar) return { tapuKayit, kaynak };
  const { degerler: v, kaynak: k } = etiketDegerOku(sayfalar, parcalar, TOKI_KAYIT);
  const koy = (alan, deger, kutular) => {
    if (deger === undefined) return;
    tapuKayit[alan] = deger;
    if (kutular) kaynak[alan] = kutular;
  };
  const zemin = v.zeminTipi === undefined ? undefined : asciiDuzelt(v.zeminTipi);
  koy('zeminTipi', zemin, k.zeminTipi);
  koy('ilIlce', v.ilIlce === undefined ? undefined : bolu(v.ilIlce), k.ilIlce);
  koy('kurumAdi', v.kurumAdi, k.kurumAdi);
  koy('mahalleKoy', v.mahalleKoy, k.mahalleKoy);
  koy('mevkii', v.mevkii === undefined ? undefined : tireBos(v.mevkii), k.mevkii);
  koy('ciltSayfaNo', v.ciltSayfaNo === undefined ? undefined : bolu(v.ciltSayfaNo), k.ciltSayfaNo);
  koy('kayitDurum', v.kayitDurum, k.kayitDurum);
  koy('adaParsel', v.adaParsel === undefined ? undefined : bolu(v.adaParsel), k.adaParsel);
  koy('atYuzolcum', v.arsaAlani === undefined ? undefined : trSayi(v.arsaAlani), k.arsaAlani);
  // Tek "Nitelik" alanı: ana taşınmazda taşınmazın, bağımsız bölümde bölümün niteliği
  if (v.nitelik !== undefined) {
    if (zemin && zemin !== 'Ana Taşınmaz') koy('bbNitelik', v.nitelik, k.nitelik);
    else koy('anaTasinmazNitelik', v.nitelik, k.nitelik);
  }
  koy('blokKatGiris', v.blokKatGiris === undefined ? undefined : bolu(v.blokKatGiris), k.blokKatGiris);
  koy('arsaPayPayda', v.arsaPayPayda === undefined ? undefined : payKesir(v.arsaPayPayda), k.arsaPayPayda);
  koy('zeminNo', v.zeminNo, k.zeminNo);
  return { tapuKayit, kaynak };
}

function tokiMulkiyet(sayfalar, parcalar) {
  const sayim = { baslik: !!parcalar, capa: 0, kayit: 0 };
  const t = bantliTabloOku(sayfalar, parcalar, TOKI_HISSE);
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = ['HİSSE BİLGİSİ', t.baslik.metin];
  const kayitlar = [];
  for (const r of t.satirlar) {
    const h = r.hucreler;
    ham.push(hamSatir(t.sutunlar, h));
    if (!bosluk(h.ad)) continue;
    sayim.capa++;
    const { sn, ad } = snAyir(h.ad);
    const { adSoyad, babaAdi } = adBabaAyir(ad);
    const tarih = tarihTire(h.edinmeTarihi);
    const e = {
      sistemNo: '', sn, malik: ad, adSoyad, babaAdi,
      hisse: payKesir(h.hisse), metrekare: '', toplamMetrekare: '',
      edinmeSebebi: bosluk(h.edinme), edinmeTarihi: bosTarihMi(tarih) ? '' : tarih,
      edinmeYevmiye: ((h.yevmiye || '').match(/\d+/) || [''])[0],
    };
    // İştirak No sayfada iki satıra kayabilir ("995179" + "37")
    const istirak = (h.istirakNo || '').replace(/\s+/g, '');
    if (/^\d+$/.test(istirak) && !/^0+$/.test(istirak)) e.elBirligiNo = istirak;
    e.kaynak = r.kaynak;
    kayitlar.push(e);
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.sn}|${e.hisse}|${e.edinmeYevmiye}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

// Şerh / beyan / irtifak tabloları: hisseye bağlı satır (Hisse Id dolu) mülkiyete ait sayılır
function tokiSbi(sayfalar, parcalar, tur) {
  const t = bantliTabloOku(sayfalar, parcalar, TOKI_SBI);
  if (!t) return { tasinmaz: [], mulkiyet: [], capa: 0, ham: '' };
  const ham = [`${tur.toLocaleUpperCase('tr')} BİLGİSİ`, t.baslik.metin];
  const tasinmaz = [], mulkiyet = [];
  let capa = 0;
  for (const r of t.satirlar) {
    const h = r.hucreler;
    ham.push(hamSatir(t.sutunlar, h));
    if (!bosluk(h.cumle) && !bosluk(h.hisseId)) continue;
    capa++;
    const tarih0 = tarihTire(h.tarih);
    const tarih = bosTarihMi(tarih0) ? '' : tarih0;
    const yevmiye = ((h.yevmiye || '').match(/\d+/) || [''])[0];
    const e = {
      tur, aciklama: tarihEki(bosluk(h.cumle), tarih, yevmiye), sablon: '',
      // "(SN:…) KURUM VKN:" — numarası boş kimlik etiketi atılır
      kisitliMalik: snAyir(h.hisseBilgisi).ad.replace(/\s*\b(?:V?KN|TCKN)\s*:\s*$/, ''), kurum: '', tarih, saat: '', yevmiye,
    };
    e.kaynak = r.kaynak;
    (bosluk(h.hisseId) ? mulkiyet : tasinmaz).push(e);
  }
  return { tasinmaz, mulkiyet, capa, ham: ham.join('\n') };
}

// Rehin tablosu ve altındaki "Alacaklılar" satırları
function tokiRehin(sayfalar, parcalar) {
  const sayim = { baslik: !!parcalar, capa: 0, kayit: 0 };
  if (!parcalar) return { kayitlar: [], ham: '', sayim };
  // "Alacaklılar" etiketi rehin satırlarını alacaklı satırlarından ayırır
  const alanSayfalar = parcalar.map((p) => ({ ...sayfaBul(sayfalar, p.sayfa), ogeler: bolgeOgeleri(sayfalar, [p]) }));
  const etiket = ifadeleriBul(alanSayfalar, { alacaklilar: ['ALACAKLILAR'] })[0] || null;
  const rehinParcalari = etiket ? kes(parcalar, null, etiket) : parcalar;
  const t = bantliTabloOku(sayfalar, rehinParcalari, TOKI_REHIN);
  const ham = ['REHİN BİLGİSİ'];
  const kayitlar = [];
  if (t) {
    ham.push(t.baslik.metin);
    for (const r of t.satirlar) {
      const h = r.hucreler;
      ham.push(hamSatir(t.sutunlar, h));
      if (!bosluk(h.yevmiye) && !bosluk(h.miktar)) continue;
      sayim.capa++;
      const tarih = tarihTire(h.tarih);
      const derece = ((h.derece || '').match(/\d+/) || [''])[0];
      const cumle = bosluk(h.cumle);
      kayitlar.push({
        rehinTuru: 'İpotek', alacakli: '', musterek: '', borc: borcTL(h.miktar),
        // Cümle çoğunlukla faiz notudur ("Faiz Oranı Değişkendir.")
        faiz: /faiz/i.test(cumle) ? temizFaiz(cumle) : '',
        dereceSira: derece ? `${derece}/0` : '', sure: '', kurum: '',
        tarih: bosTarihMi(tarih) ? '' : tarih, saat: '', yevmiye: ((h.yevmiye || '').match(/\d+/) || [''])[0],
        hisse: null, hisseler: [], rehinSerh: [], kaynak: r.kaynak,
      });
    }
  }
  if (etiket && kayitlar.length) {
    // "(SN:…) ÜNVAN VKN:…" satırları; alt satıra kayan ünvan bir öncekine eklenir
    const ogeler = bolgeOgeleri(sayfalar, kes(parcalar, etiket, null));
    const adlar = [];
    for (const st of metinSatirlari(ogeler)) {
      const metin = bosluk(st.ogeler.map((o) => o.str).join(' '));
      if (/^\(SN:/.test(metin) || !adlar.length) adlar.push({ metin, ogeler: st.ogeler });
      else { adlar[adlar.length - 1].metin += ' ' + metin; adlar[adlar.length - 1].ogeler.push(...st.ogeler); }
    }
    ham.push('Alacaklılar', ...adlar.map((a) => a.metin));
    const temiz = adlar.map((a) => snAyir(a.metin).ad).filter(Boolean);
    // Rehin satırı kadar alacaklı varsa sırayla; yoksa hepsi son rehinin
    if (temiz.length === kayitlar.length) temiz.forEach((a, i) => { kayitlar[i].alacakli = a; });
    else kayitlar[kayitlar.length - 1].alacakli = temiz.join(', ');
    const son = kayitlar[kayitlar.length - 1];
    for (const a of adlar) {
      const s = a.ogeler[0].s;
      son.kaynak = [...son.kaynak, ogeKutusu(s, a.ogeler)];
    }
  }
  sayim.kayit = kayitlar.length;
  return { kayitlar, ham: ham.join('\n'), sayim };
}

// Bölge parçalarını bir ifadenin altından / üstünden keser
function kes(parcalar, bas, son) {
  return parcalar.map((p) => {
    let { y0, y1 } = p;
    if (bas) { if (p.sayfa < bas.sayfa) return null; if (p.sayfa === bas.sayfa) y0 = Math.max(y0, bas.alt); }
    if (son) { if (p.sayfa > son.sayfa) return null; if (p.sayfa === son.sayfa) y1 = Math.min(y1, son.ust - 0.5); }
    return y1 > y0 ? { ...p, y0, y1 } : null;
  }).filter(Boolean);
}

// ===========================================================================
// VGM
// ===========================================================================
const VGM_BASLIKLAR = {
  tapuKayit: ['TAŞINMAZAAİTTAPUKAYDI'],
  mulkiyet: ['MÜLKİYETBİLGİLERİ'],
  sbi: ['TAŞINMAZÜZERİNDEKİŞERHBEYANİRTİFAKBİLGİLERİ'],
  muhdesat: ['^MUHDESATLAR'],
};

const VGM_KAYIT = [
  ['zeminTipi', 'Zemin Tipi'], ['zeminNo', 'Zemin No'], ['ilIlce', ['İl/ilçe', 'İl/İlçe']], ['mahalleKoy', ['Mahalle', 'Mahalle/Köy']],
  ['mevkii', 'Mevkii'], ['ciltSayfaNo', 'Cilt/Sayfa No'], ['kayitDurum', 'Kayıt Durumu'],
  ['adaParsel', 'Ada/Parsel'], ['yuzolcum', 'Yüzölçümü'], ['anaTasinmazNitelik', 'Ana Taşınmazın Niteliği'],
  ['blokKatGiris', 'Blok/Kat/Giriş-B.B.No'], ['arsaPayPayda', 'Arsa Pay/Payda'], [null, 'Arsa Payına Düşen m2'],
  ['bbNitelik', 'Bağımsız Bölüm Niteliği'],
];

const VGM_MULKIYET = [
  { ad: 'ad', etiket: 'Adı/Soyadı/Ünvan' }, { ad: 'kimlik', etiket: 'TC Kimlik/Vergi No' },
  { ad: 'anaBaba', etiket: 'Ana Adı-Baba Adı' }, { ad: 'hisse', etiket: 'Hisse Oranı' },
  { ad: 'metrekare', etiket: 'Arsa Payı Hisse Miktarı' }, { ad: 'edinme', etiket: 'Edinme Şekli' },
  { ad: 'edinmeTarihi', etiket: 'Edinme Tarihi' }, { ad: 'yevmiye', etiket: 'Yevmiye No' },
];
const VGM_SBI = [
  { ad: 'tur', etiket: 'İşlem Türü' }, { ad: 'tarih', etiket: 'İşlem Tarihi' }, { ad: 'aciklama', etiket: 'Açıklama' },
];
const VGM_MUHDESAT = [
  { ad: 'tur', etiket: 'Türü' }, { ad: 'aciklama', etiket: 'Açıklama' }, { ad: 'tanim', etiket: 'Tanım' },
  { ad: 'tarih', etiket: 'Yevmiye Tarihi' }, { ad: 'yevmiye', etiket: 'Yevmiye No' },
];

/**
 * VGM'nin ham "anahtar=değer" açıklaması: "Şablon=…, Cümle=…, Malik/Lehtar=…".
 * Değer virgül içerebilir ("…VARDIR.,"); ayırıcı yalnızca ardından "Anahtar="
 * gelen virgüldür.
 */
export function anahtarDegerAyir(metin) {
  const t = bosluk(metin);
  const re = /(?:^|,\s*)([A-ZÇĞİÖŞÜ][\p{L}/ .]{0,30}?)=/gu;
  const anahtarlar = [...t.matchAll(re)].map((m) => ({ ad: m[1].trim(), bas: m.index, deger: m.index + m[0].length }));
  const sonuc = {};
  anahtarlar.forEach((a, i) => {
    const son = i + 1 < anahtarlar.length ? anahtarlar[i + 1].bas : t.length;
    sonuc[a.ad] = bosluk(t.slice(a.deger, son)).replace(/,\s*$/, '');
  });
  return sonuc;
}

function vgmSerh(tur, tarihMetni, aciklamaMetni) {
  const kd = anahtarDegerAyir(aciklamaMetni);
  const cumle = kd['Cümle'] || bosluk(aciklamaMetni);
  let tarih = tarihTire(tarihMetni);
  if (!tarih && kd['Başlama Tarihi']) tarih = tarihTire(kd['Başlama Tarihi']);
  if (bosTarihMi(tarih)) tarih = '';
  const e = {
    tur, aciklama: tarihEki(cumle.replace(/,\s*$/, ''), tarih, ''), sablon: kd['Şablon'] || '',
    kisitliMalik: '', kurum: '', tarih, saat: '', yevmiye: '',
  };
  // Lehtar sözleşmedeki gibi '(SN:…)' öneki atılmış olarak (Web Tapu ile aynı: snAyir)
  const lehtar = snAyir(kd['Malik/Lehtar'] || kd['Lehtar'] || '').ad;
  if (lehtar) e.lehtar = lehtar;
  return e;
}

/** VGM kurum raporunu (tek kayıt) v2 veri şemasına ayrıştırır. */
export function ayristirVgm(belge) {
  const sayfalar = belge.sayfalar;
  const basliklar = ifadeleriBul(sayfalar, VGM_BASLIKLAR);
  const bolgesi = (ad) => bolge(sayfalar, basliklar, ad);
  const sayim = {};

  const { ustBilgi, kaynak: ustKaynak } = vgmUstBilgi(sayfalar, basliklar);
  const { tapuKayit, kaynak: kayitKaynak } = vgmTapuKaydi(sayfalar, bolgesi('tapuKayit'));
  sayim.tapuKayit = { baslik: !!bolgesi('tapuKayit') };

  // Taşınmaz üzerindeki şerh/beyan/irtifak
  const sbiT = bantliTabloOku(sayfalar, bolgesi('sbi'), VGM_SBI);
  const tasinmaz = [];
  const hamSbi = [];
  const sbiSayim = { baslik: !!bolgesi('sbi'), capa: 0, kayit: 0 };
  if (sbiT) {
    hamSbi.push('Taşınmaz Üzerindeki Şerh/Beyan/İrtifak Bilgileri', sbiT.baslik.metin);
    for (const r of sbiT.satirlar) {
      const h = r.hucreler;
      hamSbi.push(hamSatir(sbiT.sutunlar, h));
      const tur = turNormal(h.tur);
      if (!tur) continue;
      sbiSayim.capa++;
      const e = vgmSerh(tur, h.tarih, h.aciklama);
      e.kaynak = r.kaynak;
      tasinmaz.push(e);
    }
  }

  // Mülkiyet ve hisseye bağlı şerh/beyan satırları
  const mulkT = bantliTabloOku(sayfalar, bolgesi('mulkiyet'), VGM_MULKIYET);
  const mulkiyet = [];
  const mulkiyetSerh = [];
  const hamMulk = [];
  const hamMulkSerh = [];
  const mSayim = { baslik: !!bolgesi('mulkiyet'), capa: 0, kayit: 0 };
  if (mulkT) {
    hamMulk.push('Mülkiyet Bilgileri', mulkT.baslik.metin);
    let sonMalik = null;
    for (const r of mulkT.satirlar) {
      // Hisseye bağlı satır: en soldaki öğe şerh türü, yanında (varsa) tarih; kalanı
      // açıklamadır (tür hücresi dikeyde ortalı olduğundan okuma sırası öğelerden kurulur)
      const ogeler = satirOgeleri(r);
      const ilk = ogeler.reduce((a, b) => (b.x < a.x ? b : a), ogeler[0]);
      const tur = ilk && turNormal(ilk.str);
      if (tur) {
        const tarihOgesi = ogeler.find((o) => o !== ilk && /^\d{1,2}[./]\d{1,2}[./]\d{4}$/.test(o.str.trim()) && o.x < ilk.x + 60);
        const metin = hucreMetni(ogeler.filter((o) => o !== ilk && o !== tarihOgesi));
        hamMulkSerh.push(bosluk(`${ilk.str} ${tarihOgesi ? tarihOgesi.str : ''} ${metin}`));
        const e = vgmSerh(tur, tarihOgesi ? tarihOgesi.str : '', metin);
        e.kisitliMalik = sonMalik ? sonMalik.adSoyad : '';
        e.kaynak = r.kaynak;
        // Aynı kayıt taşınmaz tablosunda da yazılıysa orada kalır (çift sayılmasın);
        // hangi hisseye bağlı olduğu bilgisi o kayda eklenir.
        const ayni = tasinmaz.find((x) => x.tur === e.tur && x.aciklama === e.aciklama && x.sablon === e.sablon);
        if (ayni) { if (!ayni.kisitliMalik) ayni.kisitliMalik = e.kisitliMalik; } else mulkiyetSerh.push(e);
        continue;
      }
      const h = r.hucreler;
      hamMulk.push(hamSatir(mulkT.sutunlar, h));
      const ad = bosluk(h.ad);
      if (!ad) continue;
      mSayim.capa++;
      const kimlik = (h.kimlik || '').replace(/\s+/g, '');
      const etiket = /^\d{11}$/.test(kimlik) ? 'KN' : /^\d{10}$/.test(kimlik) ? 'VKN' : '';
      const [, baba = ''] = bosluk(h.anaBaba).split('/').map((x) => x.trim());
      const tarih = tarihTire(h.edinmeTarihi);
      sonMalik = {
        sistemNo: '', sn: '', malik: etiket ? `${ad} ${etiket}:${kimlik}` : ad, adSoyad: ad, babaAdi: baba,
        hisse: payKesir(h.hisse), metrekare: trSayi(h.metrekare), toplamMetrekare: '',
        // "Satış Açıklama: Tip=Musterek" → "Satış"
        edinmeSebebi: bosluk(String(h.edinme || '').replace(/\s*Açıklama\s*:.*$/i, '')),
        edinmeTarihi: bosTarihMi(tarih) ? '' : tarih,
        edinmeYevmiye: ((h.yevmiye || '').match(/\d+/) || [''])[0],
        kaynak: r.kaynak,
      };
      mulkiyet.push(sonMalik);
    }
  }
  mSayim.kayit = mulkiyet.length;
  sayim.mulkiyet = mSayim;
  sbiSayim.kayit = tasinmaz.length;
  sayim.tasinmazSerh = sbiSayim;

  // Muhdesatlar → eklentiler
  const muhT = bantliTabloOku(sayfalar, bolgesi('muhdesat'), VGM_MUHDESAT);
  const eklentiler = [];
  const hamMuh = [];
  if (muhT) {
    hamMuh.push('Muhdesatlar', muhT.baslik.metin);
    for (const r of muhT.satirlar) {
      const h = r.hucreler;
      hamMuh.push(hamSatir(muhT.sutunlar, h));
      if (!bosluk(h.tur) && !bosluk(h.aciklama)) continue;
      const tarih = tarihTire(h.tarih);
      eklentiler.push({
        sistemNo: '', tip: bosluk(h.tur), tanim: bosluk([h.aciklama, h.tanim].filter(Boolean).join(' ')),
        kurum: '', tarih: bosTarihMi(tarih) ? '' : tarih, saat: '', yevmiye: ((h.yevmiye || '').match(/\d+/) || [''])[0],
        kaynak: r.kaynak,
      });
    }
  }
  sayim.rehin = { baslik: false, capa: 0, kayit: 0 };

  return {
    ustBilgi, tapuKayit,
    tasinmazSerhBeyan: tasinmaz, mulkiyet, mulkiyetSerhBeyan: mulkiyetSerh, ipotekler: [], eklentiler,
    kaynak: { ustBilgi: ustKaynak, tapuKayit: kayitKaynak },
    hamMetin: {
      tasinmazSerh: [hamSbi.join('\n'), hamMuh.join('\n')].filter(Boolean).join('\n\n'),
      mulkiyet: hamMulk.join('\n'), mulkiyetSerh: hamMulkSerh.join('\n'), rehin: '',
    },
    _sayim: sayim,
  };
}

// Gri not: "… 28/04/2025 tarihli TAKBİS verileri …", "Bu belge 28.04.2025 tarihinde,
// saat 15:34'da AD SOYAD tarafından oluşturulmuştur."
function vgmUstBilgi(sayfalar, basliklar) {
  const ustBilgi = {};
  const kaynak = {};
  const capa = basliklar.find((b) => b.ad === 'tapuKayit');
  if (!capa) return { ustBilgi, kaynak };
  const s = sayfaBul(sayfalar, capa.sayfa);
  const yakin = s.ogeler.filter((o) => o.y < capa.alt + 12 && o.y + o.h > capa.ust - 14 && o.x > capa.x1);
  for (const o of yakin) {
    const t = bosluk(o.str);
    const veri = t.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s+tarihli\s+TAKBİS/i);
    if (veri) ustBilgi.veriTarihi = tarihTire(veri[1]);
    const olus = t.match(/(\d{1,2}[./]\d{1,2}[./]\d{4})\s+tarihinde,?\s*saat\s+(\d{1,2}[:.]\d{2})\S*\s+(.+?)\s+tarafından\s+oluşturul/i);
    if (olus) {
      ustBilgi.belgeTarihi = `${tarihTire(olus[1])} ${olus[2].replace('.', ':')}`;
      ustBilgi.kaydiOlusturan = `${bosluk(olus[3])} ( Vakıflar Genel Müdürlüğü )`;
      kaynak.belgeTarihi = [ogeKutusu(s.no, [o])];
      kaynak.kaydiOlusturan = kaynak.belgeTarihi;
    }
  }
  if (!ustBilgi.belgeTarihi && ustBilgi.veriTarihi) ustBilgi.belgeTarihi = ustBilgi.veriTarihi;
  return { ustBilgi, kaynak };
}

function vgmTapuKaydi(sayfalar, parcalar) {
  const tapuKayit = {};
  const kaynak = {};
  if (!parcalar) return { tapuKayit, kaynak };
  const { degerler: v, kaynak: k } = etiketDegerOku(sayfalar, parcalar, VGM_KAYIT);
  const koy = (alan, deger, kutular) => {
    if (deger === undefined) return;
    tapuKayit[alan] = deger;
    if (kutular) kaynak[alan] = kutular;
  };
  koy('zeminTipi', v.zeminTipi === undefined ? undefined : asciiDuzelt(v.zeminTipi), k.zeminTipi);
  koy('ilIlce', v.ilIlce === undefined ? undefined : bolu(v.ilIlce), k.ilIlce);
  koy('mahalleKoy', v.mahalleKoy, k.mahalleKoy);
  koy('mevkii', v.mevkii === undefined ? undefined : tireBos(v.mevkii), k.mevkii);
  koy('ciltSayfaNo', v.ciltSayfaNo === undefined ? undefined : bolu(v.ciltSayfaNo), k.ciltSayfaNo);
  koy('kayitDurum', v.kayitDurum, k.kayitDurum);
  koy('adaParsel', v.adaParsel === undefined ? undefined : bolu(v.adaParsel), k.adaParsel);
  koy('atYuzolcum', v.yuzolcum === undefined ? undefined : trSayi(v.yuzolcum), k.yuzolcum);
  koy('bbNitelik', v.bbNitelik, k.bbNitelik);
  koy('blokKatGiris', v.blokKatGiris === undefined ? undefined : bolu(v.blokKatGiris), k.blokKatGiris);
  koy('arsaPayPayda', v.arsaPayPayda === undefined ? undefined : payKesir(v.arsaPayPayda), k.arsaPayPayda);
  koy('anaTasinmazNitelik', v.anaTasinmazNitelik, k.anaTasinmazNitelik);
  koy('zeminNo', v.zeminNo, k.zeminNo);
  return { tapuKayit, kaynak };
}
