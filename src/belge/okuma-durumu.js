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
 * KODLARINI üretir (değer, ad, dosya adı yok). Yeni okuma motoru `veri.denetim`
 * üretiyorsa doğrudan o kullanılır; yoksa eski motor için sezgisel denetim.
 */

// Eski motorda bölüm başlığının varlığı ham metinden anlaşılır
const IPOTEK_BASLIGI = /\bIpotek\b|^İpotek\s*$/m;
const SERH_KAYDI = /^(?:Beyan|Serh|Şerh|İrtifak)/m;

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

  // Yeni motor kendi öz denetimini yapıyorsa ona güven
  if (veri.denetim?.durum) {
    const kodlar = [...new Set((veri.denetim.uyarilar || []).map((u) => String(u.kod || '')).filter(Boolean))];
    const durum = ['tam', 'kismi', 'bos', 'taranmis', 'hata'].includes(veri.denetim.durum) ? veri.denetim.durum : 'kismi';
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
  'istisna': 'Okuma hatası (istisna)',
  'metin-yok': 'Metin katmanı yok (taranmış)',
  'bolum-yok': 'Hiçbir bölüm tanınmadı',
  'ada-parsel-yok': 'Ada/parsel okunamadı',
  'ipotek-okunamadi': 'İpotek başlığı var, ipotek okunamadı',
  'malik-okunamadi': 'Malik okunamadı',
  'serh-okunamadi': 'Şerh/beyan okunamadı',
  'mulkiyet-serh-okunamadi': 'Mülkiyete ait şerh okunamadı',
};
