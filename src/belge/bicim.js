/**
 * Biçim kayıt defteri ve algılama.
 *
 * Her biçim { id, ad, capalar, kayitCapasi, algila(belge) → 0..1, ayristir(belge) → veri }
 * sunar. Algılama belgenin kendi iskeletine (sabit başlık ve etiketlerine)
 * bakar, alan değerlerine değil:
 *
 *   zorunlu : çapa grupları; HEPSİ bulunmalıdır (bir gruptaki seçeneklerden
 *             biri yeter). Her biçimin grupları hem kendine özgü bir imza
 *             (kurumun ya da şablonun sabit metni: "Raporlayan", "Sorgulayan
 *             Kişi", "Takbis Sorgu Zamanı", "Taşınmaz Üzerindeki Şerh/Beyan/
 *             İrtifak Bilgileri") hem de bir TAKBİS içeriği (bölüm başlığı,
 *             sayım satırı) içerir. Eksik grubu olan biçim aday olmaz: tanınmayan
 *             bir şablon (EDAŞ kurum portalı, UYAP'ın araç sorgusu gibi TAKBİS dışı
 *             çıktıları) 'bilinmiyor' olur ve öz denetim bunu söyler; benzer
 *             başlıklı başka bir biçimin ayrıştırıcısına gidip yarım okunmaz.
 *   yardimci: aynı şablonda sık geçen ama ayırt etmeyen işaretler. İki biçim
 *             birden tam eşleşirse sıralamayı, hiçbiri eşleşmezse en yakın
 *             adayın (bilgi amaçlı) puanını belirler.
 *
 * "TAŞINMAZA AİT TAPU KAYDI" başlığı TEK BAŞINA hiçbir biçime puan vermez:
 * Garanti raporu, UYAP icra sorgusu, TOKİ ve VGM kurum raporları ile TAKPAS
 * aynı başlığı kullanır; yalnızca bir imzanın yanında "TAKBİS içeriği" sayılır.
 * Eskiden bu başlık belgeyi Garanti ayrıştırıcısına gönderiyor, tapu kaydı
 * alanlarına yüzlerce karakterlik yapışık (kişisel veri içeren) metin
 * yazılıyordu.
 *
 * Çapa yazımı (anahtar(): büyük harf, yalnızca harf ve rakam):
 *   'ABC'   bir metin satırının anahtarı ABC'yi İÇERİR
 *   '=ABC'  bir satırın ya da tek bir öğenin anahtarı tam olarak ABC
 *   '^ABC'  bir satırın anahtarı ABC ile BAŞLAR
 * Satırlar sayfa başlığı ve altlık dahil bütün sayfalardan kurulur (VGM'de
 * tapu kaydı şartnamenin 4. sayfasında, TOKİ'nin sorgu zamanı altlıktadır).
 *
 * Çok kayıtlı PDF'te algılama KAYIT BAŞINA yapılır (index.js, coklu.js): kayıt
 * sınırları bütün biçimlerin kayıt çapalarıyla (KAYIT_CAPALARI) bulunur, her
 * kayıt kendi sayfalarındaki çapalarla ayrı algılanır. Birleştirilmiş bir PDF'te
 * Garanti raporunun arkasında UYAP sorgusu olabilir.
 *
 * Yeni bir şablon eklemek: buraya bir satır (çapaları ve ayrıştırıcısı) ve
 * kendi ayrıştırıcı dosyası.
 */
import * as webtapu from './webtapu.js';
import * as banka from './banka.js';
import * as uyap from './uyap.js';
import * as kurum from './kurum.js';
import { metinSatirlari } from './tablo.js';
import { anahtar } from './ortak.js';

const TASINMAZA_AIT_TAPU_KAYDI = '=TAŞINMAZAAİTTAPUKAYDI';

const TANIMLAR = [
  {
    id: 'webtapu', ad: 'Web Tapu (TKGM)', ayristir: webtapu.ayristir,
    capalar: {
      // Kayıt başlığı ("TAPU KAYIT BİLGİSİ"; öteki biçimler "TAŞINMAZA AİT TAPU
      // KAYDI" yazar) ve Web Tapu'nun kendi metinlerinden biri: rapor başlığı,
      // altlık, doğrulama paragrafı, şerh bölümünün başlığı ya da kimlik no
      // etiketi. 2020 tarihli bir çıktıda "Tapu Kaydı (" başlığı yok; ikinci
      // grup bu yüzden seçeneklidir.
      zorunlu: [
        ['=TAPUKAYITBİLGİSİ'],
        ['TAŞINMAZKİMLİKNO', '^TAPUKAYDI', 'BUBELGETOPLAM', 'DOĞRULAYABİLİRSİNİZ', 'TAŞINMAZAAİTŞERHBEYANİRTİFAKBİLGİLERİ'],
      ],
      yardimci: ['TAŞINMAZKİMLİKNO', 'ZEMİNTİPİ', 'ADAPARSEL', '=MÜLKİYETBİLGİLERİ', 'MÜLKİYETEAİTREHİNBİLGİLERİ', 'KAYDIOLUŞTURAN'],
    },
    // Birleştirilmiş Web Tapu çıktılarında her kayıt kendi başlığıyla başlar
    kayitCapasi: ['=TAPUKAYITBİLGİSİ'],
  },
  {
    id: 'banka-garanti', ad: 'Garanti BBVA TAKBİS raporu', ayristir: banka.ayristir,
    capalar: {
      // İmza: rapor başlığının "Raporlayan / Tarih/Saat / Başvuru No" satırı
      // (Web Tapu'da da "Başvuru No" geçer, tek başına yetmez). İçerik: tapu
      // kaydı başlığı ya da bankanın kendi tapu kaydı etiketleri.
      zorunlu: [
        ['RAPORLAYAN'], ['TARİHSAAT'], ['BAŞVURUNO'],
        [TASINMAZA_AIT_TAPU_KAYDI, 'ANATAŞINMAZCİLTNO', 'MALİKLEHDAR'],
      ],
      yardimci: ['ANATAŞINMAZCİLTNO', 'MALİKLEHDAR', 'İPOTEĞİNKONULDUĞUHİSSEBİLGİSİ', '=ZEMİNNO'],
    },
    kayitCapasi: [TASINMAZA_AIT_TAPU_KAYDI],
  },
  {
    id: 'uyap-icra', ad: 'UYAP icra TAKBİS sorgusu', ayristir: uyap.ayristir,
    capalar: {
      // İmza UYAP'ın üst bilgisidir; ama o bütün UYAP sorgularında (araç, banka,
      // SGK) aynıdır. TAKBİS sorgusu olduğunu sayım satırı ya da bir TAKBİS
      // bölümü söyler. Sağdaki kırmızı uyarı ("UYAP raporu ile Gerçek rapor
      // arasında …") her UYAP çıktısında var: yalnızca yardımcıdır.
      zorunlu: [
        ['SORGULAYANKİŞİ'], ['SORGUTARİHİ'],
        ['TOPLAMŞERHBEYANİRTİFAKDMHSAYISI', '=TAŞINMAZAAİTHİSSELER', TASINMAZA_AIT_TAPU_KAYDI],
      ],
      yardimci: ['UYAPRAPORUİLEGERÇEK', 'DOSYANOTÜRÜ', 'İPOTEKSAYISI', '=ŞERHBEYANİRTİFAKBİLGİLERİ', '=TAŞINMAZAAİTHİSSELER'],
    },
    kayitCapasi: [TASINMAZA_AIT_TAPU_KAYDI],
  },
  {
    id: 'kurum-toki', ad: 'TOKİ TAKBİS kurum raporu', ayristir: kurum.ayristirToki,
    capalar: {
      // Kurum adı yardımcıdır: aynı "tkgm_tasinmaz" şablonunu başka bir kurum
      // kendi adıyla basarsa da okunabilsin. İmza altlıktaki sorgu zamanıdır.
      zorunlu: [['TAKBİSSORGUZAMANI'], ['=HİSSEBİLGİSİ'], ['=TAŞINMAZDURUMU', '=ARSAALANI']],
      yardimci: [TASINMAZA_AIT_TAPU_KAYDI, 'TOPLUKONUTİDARESİBAŞKANLIĞI', '=ŞERHBİLGİSİ', '=BEYANBİLGİSİ', '=REHİNBİLGİSİ'],
    },
    kayitCapasi: [TASINMAZA_AIT_TAPU_KAYDI],
  },
  {
    id: 'kurum-vgm', ad: 'Vakıflar Genel Müdürlüğü TAKBİS raporu', ayristir: kurum.ayristirVgm,
    capalar: {
      // "TAKBİS verileri kullanılarak üretilmiştir" notu EDAŞ kurum portalının
      // altlığında da, "Mülkiyet Bilgileri" Web Tapu ve UYAP'ta da geçer; VGM'ye
      // özgü olan şerh/beyan bölümünün başlığıdır ve o da zorunludur.
      zorunlu: [['TAKBİSVERİLERİKULLANILARAKÜRETİLMİŞTİR'], ['TAŞINMAZÜZERİNDEKİŞERHBEYANİRTİFAKBİLGİLERİ'], ['=MÜLKİYETBİLGİLERİ']],
      yardimci: [TASINMAZA_AIT_TAPU_KAYDI, 'VAKIFLARGENELMÜDÜRLÜĞÜ', 'MUHDESATLARAĞAÇ', 'ADISOYADIÜNVAN', 'ARSAPAYINADÜŞEN'],
    },
    kayitCapasi: [TASINMAZA_AIT_TAPU_KAYDI],
  },
];

export const BICIMLER = TANIMLAR.map((t) => ({ ...t, algila: (belge) => capaPuani(belgeAnahtarlari(belge), t.capalar) }));

export const BILINMIYOR = { id: 'bilinmiyor', ad: 'Tanınmayan belge' };

/** Bütün biçimlerin kayıt çapaları: çok kayıtlı PDF bunlarla kayıtlara bölünür. */
export const KAYIT_CAPALARI = [...new Set(TANIMLAR.flatMap((t) => t.kayitCapasi || []))];

// Bu puanın altında belge tanınmamış sayılır. Bütün zorunlu grupları bulunan
// biçim 1 alır; eksik grubu olanın puanı (bilgi amaçlı) her zaman bunun altındadır.
const ESIK = 0.5;

// Sayfa başına anahtarlar (algılama aynı sayfaya kayıt başına yeniden bakar:
// çok kayıtlı PDF'te her kaydın sayfaları ayrı algılanır)
const SAYFA_ANAHTARLARI = new WeakMap();
function sayfaAnahtarlari(s) {
  let a = SAYFA_ANAHTARLARI.get(s);
  if (a) return a;
  const hepsi = [...(s.ustBilgi || []), ...s.ogeler, ...(s.gurultu || []).filter((o) => o.neden !== 'filigran')];
  a = {
    satirlar: metinSatirlari(hepsi).map((st) => anahtar(st.ogeler.map((o) => o.str).join(' '))),
    ogeler: hepsi.map((o) => anahtar(o.str)),
  };
  SAYFA_ANAHTARLARI.set(s, a);
  return a;
}

/**
 * Belgenin satır ve öğe anahtarları (algılama ve kayıt bölme aynı kümeyi
 * kullanır). Filigran (eğik "BİLGİ AMAÇLIDIR") dışarıda kalır.
 */
export function belgeAnahtarlari(belge) {
  if (belge._anahtarlar) return belge._anahtarlar;
  const satirlar = [];
  const ogeler = new Set();
  for (const s of belge.sayfalar) {
    const a = sayfaAnahtarlari(s);
    satirlar.push(...a.satirlar);
    for (const k of a.ogeler) ogeler.add(k);
  }
  const sonuc = { satirlar, satirKumesi: new Set(satirlar), ogeler };
  // Aynı belge nesnesinde tekrar hesaplanmasın (sayılmayan, gizli alan)
  Object.defineProperty(belge, '_anahtarlar', { value: sonuc, enumerable: false, configurable: true });
  return sonuc;
}

/** Tek bir çapa yazımı belgede var mı? */
export function capaVarMi(a, c) {
  if (c.startsWith('=')) {
    const k = c.slice(1);
    return a.satirKumesi.has(k) || a.ogeler.has(k);
  }
  if (c.startsWith('^')) {
    const k = c.slice(1);
    return a.satirlar.some((s) => s.startsWith(k));
  }
  return a.satirlar.some((s) => s.includes(c));
}

const yardimciOrani = (a, yardimci) => (yardimci.length ? yardimci.filter((c) => capaVarMi(a, c)).length / yardimci.length : 0);

/**
 * Çapa puanı: bütün zorunlu grupları bulunan biçim 1 alır. Eksik grubu olan
 * aday eşiğin altında kalır (0,4 × bulunan grup oranı + 0,1 × yardımcı oranı
 * < 0,5): puanı yalnızca "en yakın aday" bilgisidir.
 */
export function capaPuani(a, { zorunlu, yardimci = [] }) {
  const bulunan = zorunlu.filter((grup) => grup.some((c) => capaVarMi(a, c))).length;
  if (bulunan === zorunlu.length) return 1;
  return Math.min(ESIK - 0.01, 0.4 * (bulunan / zorunlu.length) + 0.1 * yardimciOrani(a, yardimci));
}

/** @returns {{ bicim: object, guven: number }} */
export function bicimSec(belge) {
  let enIyi = null;
  let puan = 0;
  let sira = -1;
  for (const b of BICIMLER) {
    let p = 0;
    try { p = b.algila(belge); } catch { p = 0; }
    // İki biçim birden tam eşleşirse yardımcı işaretleri daha çok olan seçilir
    const s = p >= 1 ? yardimciOrani(belgeAnahtarlari(belge), b.capalar.yardimci || []) : -1;
    if (p > puan || (p === puan && p >= 1 && s > sira)) { puan = p; enIyi = b; sira = s; }
  }
  const guven = Math.round(puan * 100) / 100;
  if (!enIyi || puan < ESIK) return { bicim: BILINMIYOR, guven };
  return { bicim: enIyi, guven };
}
