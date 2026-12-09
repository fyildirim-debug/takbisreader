/**
 * Belge okuma giriş noktası.
 *
 * Sunucu, testler ve araçlar PDF'i yalnızca bu modül üzerinden okur:
 *   belgeOku(buffer) -> { sayfaSayisi, uyari?, veri, kayitlar? }
 *
 * Çok kayıtlı PDF'te (birleştirilmiş Web Tapu çıktıları, TOKİ/VGM kurum
 * raporları) `kayitlar: [{ veri, sayfaAraligi: [ilk, son] }]` her kaydı ayrı
 * verir; `veri` geriye uyum için ilk kayıttır. Tek kayıtlı belgede `kayitlar`
 * yoktur. Kaynak kutularının sayfa numaraları her zaman bütün PDF'e göredir.
 *
 * Akış: yükle (pdf.js 6, konumlu öğeler + tablo çizgileri) → biçim algıla →
 * biçime özel ayrıştır (tabloyu x/y konumlarıyla kurar) → öz denetim.
 * Yükleme dışındaki adımlar `belgeCoz`dadır: konumlu sayfa yapısını başka bir
 * kaynak üretse de (ileride OCR: konumlu kelimeler + rasterdan çizgiler) aynı
 * ayrıştırıcılar ve denetim kullanılır.
 *
 * `veri` şeması v2'dir ve geriye uyumludur: eski alanlar (ustBilgi, tapuKayit,
 * tasinmazSerhBeyan, mulkiyet, mulkiyetSerhBeyan, ipotekler, hamMetin) aynı ad
 * ve biçimde kalır; bicim, sayfalar, kaynak (alan değerinin belgedeki yeri),
 * denetim, eklentiler yeni alanlardır.
 */
import { kayitlaraBol } from './coklu.js';
import { pdfOku } from './pdf.js';
import { bicimSec, BILINMIYOR } from './bicim.js';
import { denetle } from './denetim.js';

// Sayfa başına bu kadar anlamlı karakterin altı "metin katmanı yok" sayılır
const SAYFA_BASINA_EN_AZ = 40;

/**
 * @param {Buffer|Uint8Array} buffer  PDF içeriği (yalnızca bellekte işlenir)
 * @param {object} [secenek]          ileride OCR gibi seçenekler için ayrılmıştır; `ilerleme(sayfa)`
 *   okunan her sayfadan sonra çağrılır (alt süreç havuzunun süre bütçesi için; çıktıyı değiştirmez)
 * @returns {Promise<{ sayfaSayisi: number, uyari?: string, veri: object }>}
 */
export async function belgeOku(buffer, secenek = {}) {
  let belge;
  try {
    belge = await pdfOku(buffer, { ilerleme: typeof secenek.ilerleme === 'function' ? secenek.ilerleme : undefined });
  } catch (err) {
    throw okumaHatasi(err);
  }
  return belgeCoz(belge, secenek);
}

/**
 * Konumlu sayfa yapısından (pdfOku çıktısı biçiminde) veriyi kurar.
 * @param {{ sayfaSayisi: number, sayfalar: object[] }} belge
 */
export function belgeCoz(belge, secenek = {}) { // eslint-disable-line no-unused-vars
  const sayfaSayisi = belge.sayfaSayisi ?? belge.sayfalar.length;

  // Taranmış (metin katmanı olmayan) PDF tespiti: ayrıştırıcı her bölümü boş
  // verirdi ve arayüz sebebini söylemeden "Kayıt yok" gösterirdi.
  const karakter = belge.sayfalar.reduce((t, s) =>
    t + [...s.ogeler, ...(s.ustBilgi || []), ...(s.gurultu || [])]
      .reduce((a, o) => a + o.str.replace(/\s/g, '').length, 0), 0);
  // Olağan dışı karmaşık olduğu için okunmayan sayfalar (pdf.js katmanı boş döndürür) "metin
  // katmanı yok" sayılmaz; nedenleri kendi uyarılarıyla söylenir.
  const karmasik = belge.sayfalar.filter((s) => s.atlandi).map((s) => s.no);
  const metinYok = karakter < SAYFA_BASINA_EN_AZ * Math.max(1, sayfaSayisi - karmasik.length);
  const uyari = metinYok ? `Belgeden yalnızca ${karakter} karakter metin okunabildi (${sayfaSayisi} sayfa).` : '';
  const ek = uyari ? { uyari } : {};

  const tam = { ...belge, sayfalar: belge.sayfalar.map((s) => ({ ustBilgi: [], gurultu: [], dolgular: [], ...s })) };
  if (metinYok) {
    return { sayfaSayisi, ...ek, veri: veriKur(tam, BILINMIYOR, 0, { metinYok, ekUyarilar: karmasikUyarisi(karmasik, sayfaSayisi) }) };
  }
  const donuk = donukSayfalar(tam);

  // Çok kayıtlı PDF: sınırlar BÜTÜN biçimlerin kayıt çapalarıyla bulunur ve
  // her kayıt kendi sayfalarındaki çapalarla AYRI algılanır (birleştirilmiş
  // PDF'te Garanti raporunun arkasında UYAP sorgusu olabilir); sonra yalnızca
  // kendi sayfa parçalarıyla (özgün sayfa numaralarıyla) ayrıştırılır ve denetlenir.
  const bolum = kayitlaraBol(tam);
  const parcalar = bolum ? bolum.kayitlar.map((p) => ({ ...p, ...bicimSec(p.algi) })) : [];
  // Hiçbir parça tanınmadıysa bölme bir tahmindir: belge tek parça kalır ve
  // tanınmadığı tek bir uyarıyla söylenir.
  if (parcalar.some((p) => p.bicim.ayristir)) {
    const okunmayan = bolum.toplam - parcalar.length;
    const sinir = okunmayan > 0 ? [kayitSiniriUyarisi(bolum.toplam, parcalar.length)] : [];
    const kayitlar = parcalar.map((p, i) => {
      // Dönük ya da okunmayan sayfa, onu kapsayan kaydı eksik bırakır (ilk kaydın önündekiler ilk kayda)
      const [ilk, son] = p.sayfaAraligi;
      const kendi = (nolar) => nolar.filter((n) => n <= son && (n >= ilk || i === 0));
      const ekUyarilar = [...donukUyarisi(kendi(donuk), sayfaSayisi), ...karmasikUyarisi(kendi(karmasik), sayfaSayisi), ...sinir];
      return { veri: guvenliKur(p.belge, p.bicim, p.guven, ekUyarilar), sayfaAraligi: p.sayfaAraligi };
    });
    return { sayfaSayisi, ...ek, veri: kayitlar[0].veri, kayitlar, ...(okunmayan > 0 ? { okunmayanKayit: okunmayan } : {}) };
  }
  const { bicim, guven } = bicimSec(tam);
  return {
    sayfaSayisi, ...ek,
    veri: guvenliKur(tam, bicim, guven, [...donukUyarisi(donuk, sayfaSayisi), ...karmasikUyarisi(karmasik, sayfaSayisi)]),
  };
}

// Bir kaydın ayrıştırıcısı beklenmedik bir yapıda düşerse bütün dosya düşmesin
// (birleştirilmiş PDF'te öteki kayıtlar da kaybolurdu): o kayıt boş döner, öz
// denetim nedenini Türkçe söyler. Hatanın iletisi içerik taşıyabileceği için
// yanıta ve günlüğe yazılmaz.
function guvenliKur(belge, bicim, guven, ekUyarilar) {
  try {
    return veriKur(belge, bicim, guven, { ekUyarilar });
  } catch {
    return veriKur(belge, bicim, guven, { ekUyarilar, hata: true });
  }
}

// Bir (alt) belgeyi seçilen biçimle ayrıştırır, öz denetimden geçirir ve v2 veriyi kurar.
// ekUyarilar: dosya düzeyindeki uyarılar (kayıt sınırı, dönük sayfa); her kaydın
// denetimine eklenir, tam okunmuş kaydı da "kısmi" yapar (dosyanın bir kısmı okunmadı).
function veriKur(belge, bicim, guven, { metinYok = false, hata = false, ekUyarilar = [] } = {}) {
  const sayfalar = belge.sayfalar.map((s) => ({ no: s.no, genislik: s.genislik, yukseklik: s.yukseklik }));
  const ham = bicim.ayristir && !hata ? bicim.ayristir(belge) : bosVeri();

  const { _sayim: sayim = {}, ...cekirdek } = ham;
  let denetim = hata
    ? { durum: 'bos', uyarilar: [ayristirmaHatasi(bicim)] }
    : denetle(cekirdek, sayim, { metinYok, bicimBilinmiyor: !metinYok && !bicim.ayristir });
  if (ekUyarilar.length) {
    denetim = { durum: denetim.durum === 'tam' ? 'kismi' : denetim.durum, uyarilar: [...denetim.uyarilar, ...ekUyarilar] };
  }

  return {
    bicim: { id: bicim.id, ad: bicim.ad, guven },
    sayfalar,
    ustBilgi: cekirdek.ustBilgi || {},
    tapuKayit: cekirdek.tapuKayit || {},
    tasinmazSerhBeyan: cekirdek.tasinmazSerhBeyan || [],
    mulkiyet: cekirdek.mulkiyet || [],
    mulkiyetSerhBeyan: cekirdek.mulkiyetSerhBeyan || [],
    ipotekler: cekirdek.ipotekler || [],
    eklentiler: cekirdek.eklentiler || [],
    kaynak: cekirdek.kaynak || { ustBilgi: {}, tapuKayit: {} },
    denetim,
    hamMetin: cekirdek.hamMetin || { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
}

function bosVeri() {
  return {
    ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [],
    eklentiler: [],
    kaynak: { ustBilgi: {}, tapuKayit: {} },
    hamMetin: { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
}

const ayristirmaHatasi = (bicim) => ({
  kod: 'ayristirma-hatasi',
  bolum: 'belge',
  mesaj: `Bu kayıt ${bicim.ad} olarak tanındı ama okunurken beklenmeyen bir hata oluştu; hiçbir alanı okunamadı. `
    + 'Belgeyi "Hatalı okuma bildir" ile bildirebilir, kaydı Web Tapu çıktısından okutabilirsiniz.',
});

const kayitSiniriUyarisi = (toplam, okunan) => ({
  kod: 'kayit-siniri',
  bolum: 'belge',
  mesaj: `Bu PDF'te ${toplam} tapu kaydı var; ilk ${okunan} kayıt okundu, kalan ${toplam - okunan} kayıt okunmadı. `
    + 'Kalan sayfaları ayrı bir PDF olarak yükleyin.',
});

// Sayfası yan ya da ters dönük kaydedilmiş PDF (bir görüntüleyicide çevrilip
// kaydedilmiş): pdf.js katmanı dik olmayan metni filigran sayıp ayıklar, belge
// "biçim tanınmadı" ile boş kalırdı. Neden ve çaresi açıkça söylenir.
const DONUK_ACI = 60;
const karakterSay = (dizi) => dizi.reduce((t, o) => t + o.str.replace(/\s/g, '').length, 0);
function donukSayfalar(belge) {
  return belge.sayfalar.filter((s) => {
    const yatik = karakterSay((s.gurultu || []).filter((o) => o.neden === 'filigran' && Math.abs(o.aci) >= DONUK_ACI));
    return yatik >= SAYFA_BASINA_EN_AZ && yatik > karakterSay([...s.ogeler, ...(s.ustBilgi || [])]);
  }).map((s) => s.no);
}
function donukUyarisi(nolar, sayfaSayisi) {
  if (!nolar.length) return [];
  const hangi = nolar.length === sayfaSayisi ? 'Belgenin sayfaları' : `Belgenin ${nolar.join(', ')}. sayfası`;
  return [{
    kod: 'sayfa-donuk',
    bolum: 'belge',
    mesaj: `${hangi} yan ya da ters dönük kaydedilmiş; bu sayfalardaki metin okunamadı. PDF’i bir görüntüleyicide `
      + 'düz çevirip yeniden kaydedin ya da belgeyi kaynağından yeniden indirin.',
  }];
}

// Sayfa başına metin öğesi ya da çizgi sınırını aşan sayfa okunmaz (pdf.js katmanı): kurgulanmış ya
// da bozuk bir çizimdir, okumaya kalkmak sunucuyu dakikalarca meşgul ederdi.
function karmasikUyarisi(nolar, sayfaSayisi) {
  if (!nolar.length) return [];
  const hangi = nolar.length === sayfaSayisi ? 'Belgenin sayfaları' : `Belgenin ${nolar.join(', ')}. sayfası`;
  return [{
    kod: 'sayfa-karmasik',
    bolum: 'belge',
    mesaj: `${hangi} olağan dışı karmaşık (çok sayıda metin parçası ya da çizgi) olduğu için okunmadı. `
      + 'Belgeyi kaynağından yeniden indirip yükleyin.',
  }];
}

// pdf.js hatalarını kullanıcıya anlaşılır Türkçe iletiye çevirir
function okumaHatasi(err) {
  const ad = err?.name || '';
  if (ad === 'PasswordException') return new Error('Belge parola korumalı; parolasız bir kopyasını yükleyin.');
  if (ad === 'InvalidPDFException') return new Error('Dosya geçerli bir PDF değil ya da bozuk.');
  return err instanceof Error ? err : new Error(String(err));
}
