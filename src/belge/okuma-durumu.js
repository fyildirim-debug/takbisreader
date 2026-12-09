/**
 * Okuma kalitesi: bir belgenin ne kadar okunabildiğini tek bir duruma indirir.
 *
 *   tam      : bölümler beklendiği gibi okundu
 *   kismi    : belge okundu ama bir kısmı eksik (ör. ipotek başlığı var, ipotek 0)
 *   bos      : metin var ama hiçbir bölüm tanınmadı (başka bir belge türü olabilir)
 *   taranmis : metin katmanı yok (taranmış / fotoğraf PDF)
 *   hata     : okuma istisnayla bitti
 *
 * SAF fonksiyondur: içerik saklamaz, yalnızca sayaca gidecek durum ve uyarı
 * KODLARINI üretir (değer, ad, dosya adı yok). Okuma motoru `veri.denetim`
 * üretiyorsa (src/belge/denetim.js) onun kodları panelin kod sözlüğüne
 * eşlenir; yoksa (eski motorun geçmiş kayıtları) sezgisel denetim.
 */

// Eski motorda bölüm başlığının varlığı ham metinden anlaşılır
const IPOTEK_BASLIGI = /\bIpotek\b|^İpotek\s*$/m;
const SERH_KAYDI = /^(?:Beyan|Serh|Şerh|İrtifak)/m;

// Öz denetim uyarısı (kod + bölüm) → panelin uyarı kodu. Bölüme bağlı
// uyarılar bölümüyle tek koda iner: eski motorla aynı anlamdaki durumlar aynı
// kodu taşır ("kayit-yok" + rehin → "ipotek-okunamadi"), böylece sayaçlar motor
// değişiminde kesintisiz kalır ve panel hangi bölümün okunamadığını söyler.
// Tanınmayan kodlar (yeni bir biçimin ya da OCR'ın uyarıları) olduğu gibi geçer.
const OKUNAMADI = {
  tasinmazSerh: 'serh-okunamadi', mulkiyet: 'malik-okunamadi', mulkiyetSerh: 'mulkiyet-serh-okunamadi', rehin: 'ipotek-okunamadi',
};
const BOLUM_KISA = { tasinmazSerh: 'serh', mulkiyet: 'malik', mulkiyetSerh: 'mulkiyet-serh', rehin: 'ipotek' };

/** Okuma motorunun öz denetim uyarılarından panelin uyarı kodları (tekil, sıralı). */
export function denetimKodlari(veri) {
  const out = [];
  const tk = veri?.tapuKayit || {};
  for (const u of veri?.denetim?.uyarilar || []) {
    const kod = String(u?.kod || '');
    const bolum = String(u?.bolum || '');
    if (!kod) continue;
    if ((kod === 'kayit-yok' || kod === 'bolum-yok') && OKUNAMADI[bolum]) {
      out.push(OKUNAMADI[bolum]);
    } else if (kod === 'alan-yok' && bolum === 'tapuKayit') {
      // Ada/parsel ve il/ilçe aynı kodla gelir; hangisi olduğu veriden okunur
      const eksik = [...(tk.adaParsel ? [] : ['ada-parsel-yok']), ...(tk.ilIlce ? [] : ['il-ilce-yok'])];
      out.push(...(eksik.length ? eksik : ['alan-yok']));
    } else if (kod === 'alan-yok' && bolum === 'ustBilgi') {
      out.push('belge-tarihi-yok');
    } else if ((kod === 'sayi-farki' || kod === 'eksik-alan') && BOLUM_KISA[bolum]) {
      out.push(`${kod}-${BOLUM_KISA[bolum]}`);
    } else {
      out.push(kod);
    }
  }
  return [...new Set(out)];
}

/** Okunan veriden belge biçimi (eski motor biçim bildirmez). */
export function bicimBul(veri) {
  if (veri?.bicim?.id) return veri.bicim.id;
  if (!veri) return 'bilinmiyor';
  if (veri.ustBilgi?.kaynak === 'Banka TAKBİS raporu') return 'banka';
  const tk = veri.tapuKayit || {};
  const doluMu = Object.values(tk).some(Boolean)
    || ['tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan', 'ipotekler'].some((k) => veri[k]?.length);
  return doluMu ? 'webtapu' : 'bilinmiyor';
}

/**
 * @param {object|null} okunan  belgeOku() sonucu ({ sayfaSayisi, uyari?, veri })
 * @param {Error|null}  hata    okuma istisnası (varsa)
 * @returns {{ durum, uyariKodlari: string[], bicim, sayfa, ocr }}
 */
export function okumaDurumu(okunan, hata = null) {
  const sayfa = Number(okunan?.sayfaSayisi) || 0;
  if (hata || !okunan) {
    return { durum: 'hata', uyariKodlari: ['istisna'], bicim: 'bilinmiyor', sayfa, ocr: false };
  }
  const veri = okunan.veri || {};
  const bicim = bicimBul(veri);
  const ocr = !!veri.ocr;

  // Okuma motoru kendi öz denetimini yapıyorsa ona güven
  if (veri.denetim?.durum) {
    const kodlar = denetimKodlari(veri);
    let durum = ['tam', 'kismi', 'bos', 'taranmis', 'hata'].includes(veri.denetim.durum) ? veri.denetim.durum : 'kismi';
    // Metin katmanı olmayan belge "boş" değil "taranmış"tır (OCR ile okunduysa
    // denetim zaten metin-yok demez)
    if (durum === 'bos' && kodlar.includes('metin-yok') && !ocr) durum = 'taranmis';
    return { durum, uyariKodlari: kodlar, bicim, sayfa, ocr };
  }

  // Eski motor: metin katmanı yoksa belgeOku "uyari" döndürür
  if (okunan.uyari && !ocr) {
    return { durum: 'taranmis', uyariKodlari: ['metin-yok'], bicim, sayfa, ocr };
  }

  const ham = veri.hamMetin || {};
  const tk = veri.tapuKayit || {};
  const say = (k) => (Array.isArray(veri[k]) ? veri[k].length : 0);
  const bolumVar = Object.values(tk).some(Boolean)
    || ['tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan', 'ipotekler'].some((k) => say(k) > 0)
    || Object.values(ham).some((m) => String(m || '').trim());
  if (!bolumVar) return { durum: 'bos', uyariKodlari: ['bolum-yok'], bicim, sayfa, ocr };

  const kodlar = [];
  if (!tk.adaParsel) kodlar.push('ada-parsel-yok');
  if (IPOTEK_BASLIGI.test(ham.rehin || '') && say('ipotekler') === 0) kodlar.push('ipotek-okunamadi');
  if (/\(SN:/.test(ham.mulkiyet || '') && say('mulkiyet') === 0) kodlar.push('malik-okunamadi');
  if (SERH_KAYDI.test(ham.tasinmazSerh || '') && say('tasinmazSerhBeyan') === 0) kodlar.push('serh-okunamadi');
  if (SERH_KAYDI.test(ham.mulkiyetSerh || '') && say('mulkiyetSerhBeyan') === 0) kodlar.push('mulkiyet-serh-okunamadi');
  return { durum: kodlar.length ? 'kismi' : 'tam', uyariKodlari: kodlar, bicim, sayfa, ocr };
}

// Panelde gösterilecek Türkçe karşılıklar
export const UYARI_ADLARI = {
  // Web Tapu dışı biçimlerin ve çok kayıtlı PDF'in öz denetim kodları
  'kesik-hucre': 'UYAP çıktısında kesik açıklama hücresi',
  'beyan-farki': 'Belgenin yazdığı kayıt sayısı okunanla tutmuyor',
  'ayristirma-hatasi': 'Kayıt okunurken beklenmeyen hata',
  'kayit-siniri': 'PDF’te kayıt sınırından fazla kayıt (fazlası okunmadı)',
  'sayfa-donuk': 'Sayfa yan ya da ters dönük kaydedilmiş',
  'sayfa-karmasik': 'Sayfa olağan dışı karmaşık olduğu için okunmadı',
  'istisna': 'Okuma hatası (istisna)',
  'metin-yok': 'Metin katmanı yok (taranmış)',
  'bolum-yok': 'Hiçbir bölüm tanınmadı',
  'bicim-bilinmiyor': 'Belge biçimi tanınmadı',
  'coklu-belge': 'Tek PDF’te birden çok tapu kaydı (yalnızca ilki okundu)',
  'ada-parsel-yok': 'Ada/parsel okunamadı',
  'il-ilce-yok': 'İl/ilçe okunamadı',
  'belge-tarihi-yok': 'Belge tarihi okunamadı',
  'ipotek-okunamadi': 'İpotek başlığı var, ipotek okunamadı',
  'malik-okunamadi': 'Malik okunamadı',
  'serh-okunamadi': 'Şerh/beyan okunamadı',
  'mulkiyet-serh-okunamadi': 'Mülkiyete ait şerh okunamadı',
  'sayi-farki-serh': 'Şerh/beyan: satır ve kayıt sayısı farklı',
  'sayi-farki-malik': 'Mülkiyet: satır ve kayıt sayısı farklı',
  'sayi-farki-mulkiyet-serh': 'Mülkiyete ait şerh: satır ve kayıt sayısı farklı',
  'sayi-farki-ipotek': 'İpotek: kutu ve kayıt sayısı farklı',
  'eksik-alan-serh': 'Şerh/beyan kaydında tarih ya da yevmiye eksik',
  'eksik-alan-mulkiyet-serh': 'Mülkiyete ait şerh kaydında tarih ya da yevmiye eksik',
  'eksik-alan-malik': 'Malik kaydında hisse ya da edinme sebebi eksik',
  'eksik-alan-ipotek': 'İpotek kaydında alacaklı, borç ya da yevmiye eksik',
  // Bölümü bilinmeyen uyarılar için genel adlar
  'alan-yok': 'Temel alan okunamadı',
  'kayit-yok': 'Bölüm başlığı var, kayıt okunamadı',
  'sayi-farki': 'Satır ve kayıt sayısı farklı',
  'eksik-alan': 'Kayıtta temel alan eksik',
};
