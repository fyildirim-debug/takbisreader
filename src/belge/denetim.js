/**
 * Öz denetim: ayrıştırma sonucunu belgenin kendi iskeletiyle karşılaştırır.
 *
 * Amaç, kullanıcıya "Kayıt yok" ile "okuyamadım" arasındaki farkı söylemek:
 *   - gereken alan yok (ada/parsel, belge tarihi, malik)
 *   - bölüm başlığı var ama hiç kayıt çıkmadı
 *   - satır çapası sayısı (Ş/B/İ hücresi, "(SN:" ile başlayan malik, "Ipotek"
 *     kutu başlığı) ile ayrıştırılan kayıt sayısı farklı
 *   - kayıtta tarih/yevmiye gibi temel alan boş
 * Çıktı: { durum: 'tam' | 'kismi' | 'bos', uyarilar: [{ kod, mesaj, bolum }] }
 */

const BOLUM_ADI = {
  ustBilgi: 'Üst bilgi',
  tapuKayit: 'Tapu kayıt bilgisi',
  tasinmazSerh: 'Taşınmaza ait şerh/beyan/irtifak',
  mulkiyet: 'Mülkiyet bilgileri',
  mulkiyetSerh: 'Mülkiyete ait şerh/beyan/irtifak',
  rehin: 'Rehin (ipotek) bilgileri',
};

const KAYIT_ALANI = {
  tasinmazSerh: 'tasinmazSerhBeyan',
  mulkiyet: 'mulkiyet',
  mulkiyetSerh: 'mulkiyetSerhBeyan',
  rehin: 'ipotekler',
};

/**
 * @param {object} veri   ayrıştırılmış veri (v2)
 * @param {object} sayim  ayrıştırıcının bölüm sayımları { bolum: { baslik, capa, kayit } }
 * @param {object} [bilgi] { metinYok, bicimBilinmiyor }
 */
export function denetle(veri, sayim = {}, bilgi = {}) {
  const uyarilar = [];
  const ekle = (kod, bolum, mesaj) => uyarilar.push({ kod, mesaj, bolum });

  if (bilgi.metinYok) {
    ekle('metin-yok', 'belge', 'Belgede okunabilir metin katmanı yok (taranmış PDF olabilir); alanlar okunamadı.');
    return { durum: 'bos', uyarilar };
  }
  if (bilgi.bicimBilinmiyor) {
    ekle('bicim-bilinmiyor', 'belge', 'Belge biçimi tanınamadı; desteklenen TAKBİS çıktılarından (Web Tapu, Garanti BBVA '
      + 'raporu, UYAP icra sorgusu, TOKİ ya da VGM kurum raporu) biri değil.');
    return { durum: 'bos', uyarilar };
  }

  if (sayim.belge?.tapuKaydi > 1) {
    ekle('coklu-belge', 'belge', `PDF'te ${sayim.belge.tapuKaydi} ayrı tapu kaydı var; yalnızca ilki okundu. Belgeleri ayrı ayrı yükleyin.`);
  }

  const tk = veri.tapuKayit || {};
  if (!tk.adaParsel) ekle('alan-yok', 'tapuKayit', 'Ada/parsel okunamadı.');
  if (!tk.ilIlce) ekle('alan-yok', 'tapuKayit', 'İl/ilçe okunamadı.');
  if (!(veri.ustBilgi || {}).belgeTarihi) ekle('alan-yok', 'ustBilgi', 'Belge tarihi okunamadı.');

  // Bölüm sayımları: ayrıştırıcı her tablo için belgede gördüğü satır çapası
  // sayısını (capa) ve okuduğu kayıt sayısını (kayit; tekilleştirilen tekrarlar
  // ayrıca) bildirir. Banka raporunda şerh/beyan tek tablodadır; sayım o
  // tablonun tamamı içindir (taşınmaz/mülkiyet ayrımından önce).
  for (const [bolum, s] of Object.entries(sayim)) {
    if (!s || s.capa === undefined || !BOLUM_ADI[bolum]) continue;
    if (s.baslik && s.capa > 0 && s.kayit === 0) {
      ekle('kayit-yok', bolum, `${BOLUM_ADI[bolum]} başlığı ve ${s.capa} satır var ama hiç kayıt okunamadı.`);
    } else if (s.capa !== s.kayit + (s.tekrar || 0)) {
      ekle('sayi-farki', bolum, `${BOLUM_ADI[bolum]}: belgede ${s.capa} satır görüldü, ${s.kayit} kayıt okundu.`);
    }
  }

  // Belgenin kendi yazdığı sayılar (UYAP: "TOPLAM ŞERH/BEYAN/İRTİFAK/DMH SAYISI: 37",
  // "İpotek Sayısı: 1") okunan kayıt sayısıyla tutmuyorsa
  for (const b of sayim.beyan || []) {
    if (b.beyan === b.okunan && !b.ayrinti) continue;
    ekle('beyan-farki', b.bolum, `${b.ad}: belgede ${b.beyan} kayıt yazıyor, ${b.okunan} kayıt okundu`
      + `${b.ayrinti ? ` (${b.ayrinti})` : ''}.`);
  }
  // Ayrıştırıcının kendi tespitleri (ör. UYAP çıktısında kırpılmış hücre)
  for (const u of sayim.uyarilar || []) ekle(u.kod, u.bolum, u.mesaj);

  if (!(veri.mulkiyet || []).length) {
    if (!sayim.mulkiyet?.baslik) ekle('bolum-yok', 'mulkiyet', 'Mülkiyet bölümü bulunamadı; malik okunamadı.');
    else if (!uyarilar.some((u) => u.bolum === 'mulkiyet')) ekle('kayit-yok', 'mulkiyet', 'Mülkiyet bölümünde malik okunamadı.');
  }

  // Kayıt içi temel alanlar
  const eksik = (dizi, kosul) => (dizi || []).filter(kosul).length;
  const serhEksik = eksik(veri.tasinmazSerhBeyan, (e) => !e.tarih || !e.yevmiye)
    + eksik(veri.mulkiyetSerhBeyan, (e) => !e.tarih || !e.yevmiye);
  if (serhEksik) ekle('eksik-alan', 'tasinmazSerh', `${serhEksik} şerh/beyan kaydında tarih ya da yevmiye okunamadı.`);
  const malikEksik = eksik(veri.mulkiyet, (m) => !m.hisse || !m.edinmeSebebi);
  if (malikEksik) ekle('eksik-alan', 'mulkiyet', `${malikEksik} malik kaydında hisse ya da edinme sebebi okunamadı.`);
  // Boş rehin (alacaklısız ayrılmış derece) kaydında alacaklı olmaması doğaldır
  const ipotekEksik = eksik(veri.ipotekler, (i) => !i.borc || !i.yevmiye
    || (!i.alacakli && (!i.rehinTuru || i.rehinTuru === 'İpotek')));
  if (ipotekEksik) ekle('eksik-alan', 'rehin', `${ipotekEksik} ipotek kaydında alacaklı, borç ya da yevmiye okunamadı.`);

  const kayitVar = Object.values(KAYIT_ALANI).some((a) => (veri[a] || []).length) || Object.keys(tk).length > 0;
  const durum = !kayitVar ? 'bos' : uyarilar.length ? 'kismi' : 'tam';
  return { durum, uyarilar };
}
