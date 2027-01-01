/**
 * Kullanıcının kendi Word (.docx) rapor şablonunu doldurma motoru.
 *
 * Uzman kendi büro şablonunu yükler; içine {{tapu.ada}} gibi etiketler yazar. Motor
 * docxtemplater + PizZip ile bu etiketleri belgeden çıkan bilgilerle doldurur.
 *
 * Etiket sözdizimi bilinçli olarak dar tutuldu (açısal ifade ayrıştırıcısı yok):
 *   {{tapu.ada}}                       noktalı yol; döngü içinde bulunamazsa üst kapsama bakılır
 *   {{#malikler}} … {{/malikler}}      döngü (dizi) ya da koşul (doluysa/doğruysa göster)
 *   {{^ipotekVar}} … {{/ipotekVar}}    tersi: boşsa/yanlışsa göster
 *   {{$sira}}                          döngüdeki satırın sıra numarası (1, 2, 3…)
 *   {{malikler.0.ad}}                  dizinin belirli bir öğesi
 *   {{@fotograflar}}                   tek başına bir paragrafta: 2 sütunlu fotoğraf tablosu
 *
 * Kaynak sınırları: şablon dışarıdan gelir ve küçük bir dosya açılınca ya da doldurulunca
 * devleşebilir (zip bombası, binlerce kez dönen döngü gövdesi, satır sonu çoğaltması). Bu yüzden
 * paket açılmadan önce gerçek boyutuyla, derlenmeden önce XML boyutu ve etiket sayısıyla,
 * doldurulurken de üretilen çıktının boyutuyla sınırlanır. Sunucuda motor ayrıca kendi iş
 * parçacığında süre ve bellek sınırıyla çalışır (src/sablon-isci.js).
 *
 * Gizlilik: şablon ve veri yalnızca bu çağrı süresince bellekte işlenir; diske yazılmaz,
 * içerikleri loglanmaz. docxtemplater'ın kendi hata günlüğü kapatılır; XML ayrıştırıcısının
 * (xmldom) içerik alıntılayan uyarıları da çağrı boyunca susturulur.
 */
import zlib from 'zlib';
import crypto from 'crypto';
import path from 'path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';

export const SABLON_AZAMI_BAYT = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Etiket kataloğu — örnek şablon, "Şablon etiketleri" penceresi ve tanınmayan etiket
// uyarısı AYNI listeden beslenir; arayüzdeki veri modeli (public/js/sablon.js) de
// testte bu listeye karşı denetlenir. Yeni alan eklenecekse önce buraya yazılır.
//   tur: (yok) düz değer | 'dongu' dizi, alanlar[] her öğede | 'kosul' doğru/yanlış
//        | 'ham' paragrafın yerine geçen özel içerik | 'ozel' motorun kendi etiketi
// ---------------------------------------------------------------------------
export const ETIKET_GRUPLARI = [
  { baslik: 'Rapor', etiketler: [
    { yol: 'rapor.no', aciklama: 'Rapor numarası; dosya adındaki 2026-ABC-123 biçiminden alınır (yoksa boş)' },
    { yol: 'rapor.tarih', aciklama: 'Raporun üretildiği gün (gg.aa.yyyy)' },
    { yol: 'rapor.dosyaAdi', aciklama: 'Okunan TAKBİS PDF dosyasının adı' },
  ]},
  { baslik: 'Tapu kaydı', etiketler: [
    { yol: 'tapu.zeminTipi', aciklama: 'Zemin tipi (ana taşınmaz, kat irtifakı, kat mülkiyeti…)' },
    { yol: 'tapu.tasinmazKimlikNo', aciklama: 'Taşınmaz kimlik numarası' },
    { yol: 'tapu.ilIlce', aciklama: 'İl/İlçe, belgedeki gibi birlikte' },
    { yol: 'tapu.il', aciklama: 'İl' },
    { yol: 'tapu.ilce', aciklama: 'İlçe' },
    { yol: 'tapu.kurumAdi', aciklama: 'Tapu müdürlüğü (kurum adı)' },
    { yol: 'tapu.mahalleKoy', aciklama: 'Mahalle / köy adı' },
    { yol: 'tapu.mevkii', aciklama: 'Mevkii' },
    { yol: 'tapu.ciltSayfaNo', aciklama: 'Cilt / sayfa numarası' },
    { yol: 'tapu.kayitDurum', aciklama: 'Kayıt durumu' },
    { yol: 'tapu.adaParsel', aciklama: 'Ada/parsel, birlikte' },
    { yol: 'tapu.ada', aciklama: 'Ada numarası' },
    { yol: 'tapu.parsel', aciklama: 'Parsel numarası' },
    { yol: 'tapu.atYuzolcum', aciklama: 'Ana taşınmaz yüzölçümü (m²)' },
    { yol: 'tapu.bbNitelik', aciklama: 'Bağımsız bölüm niteliği' },
    { yol: 'tapu.bbBrut', aciklama: 'Bağımsız bölüm brüt yüzölçümü' },
    { yol: 'tapu.bbNet', aciklama: 'Bağımsız bölüm net yüzölçümü' },
    { yol: 'tapu.blokKatGiris', aciklama: 'Blok/Kat/Giriş/BB No, birlikte' },
    { yol: 'tapu.blok', aciklama: 'Blok' },
    { yol: 'tapu.kat', aciklama: 'Kat' },
    { yol: 'tapu.giris', aciklama: 'Giriş' },
    { yol: 'tapu.bbNo', aciklama: 'Bağımsız bölüm numarası' },
    { yol: 'tapu.arsaPayPayda', aciklama: 'Arsa pay/payda' },
    { yol: 'tapu.anaTasinmazNitelik', aciklama: 'Ana taşınmaz niteliği' },
    { yol: 'tapu.zeminNo', aciklama: 'Zemin numarası (banka raporlarında)' },
    { yol: 'tapu.anaCiltSayfaNo', aciklama: 'Ana taşınmaz cilt/sayfa (banka raporlarında)' },
  ]},
  { baslik: 'Malikler', etiketler: [
    { yol: 'malikler', tur: 'dongu', aciklama: 'Her malik için tekrarlanır (tablo satırında kullanılırsa satır çoğalır)', alanlar: [
      { yol: 'ad', aciklama: 'Malikin adı soyadı / unvanı' },
      { yol: 'babaAdi', aciklama: 'Baba adı' },
      { yol: 'hisse', aciklama: 'Hisse (pay/payda)' },
      { yol: 'edinmeSebebi', aciklama: 'Edinme sebebi' },
      { yol: 'edinmeTarihi', aciklama: 'Edinme tarihi' },
      { yol: 'edinmeYevmiye', aciklama: 'Edinme yevmiye numarası' },
    ]},
    { yol: 'malikMetni', aciklama: 'Tüm malikler tek satırda: Ad Soyad (hisse), …' },
  ]},
  { baslik: 'Takyidat', etiketler: [
    { yol: 'takyidat.metin', aciklama: 'Rapora hazır takyidat metni (sayfadaki kutuda düzenlediğiniz hâliyle, satır sonlarıyla)' },
    { yol: 'takyidat.beyanlar', tur: 'dongu', aciklama: 'Beyanlar hanesindeki her kayıt', alanlar: [
      { yol: 'aciklama', aciklama: 'Beyan metni; sonunda (tarih, yevmiye) eki' },
    ]},
    { yol: 'takyidat.serhler', tur: 'dongu', aciklama: 'Şerhler hanesindeki her kayıt (irtifaklar ve rehin şerhleri dahil)', alanlar: [
      { yol: 'tur', aciklama: 'Kayıt türü (Şerh / İrtifak)' },
      { yol: 'aciklama', aciklama: 'Şerh metni; sonunda (tarih, yevmiye) eki' },
    ]},
    { yol: 'takyidat.rehinler', tur: 'dongu', aciklama: 'Her ipotek kaydı', alanlar: [
      { yol: 'metin', aciklama: 'Standart ipotek cümlesi' },
      { yol: 'alacakli', aciklama: 'Alacaklı' },
      { yol: 'borc', aciklama: 'Borç tutarı' },
      { yol: 'dereceSira', aciklama: 'Derece / sıra' },
      { yol: 'faiz', aciklama: 'Faiz' },
      { yol: 'tarih', aciklama: 'Tesis tarihi' },
      { yol: 'yevmiye', aciklama: 'Yevmiye numarası' },
    ]},
    { yol: 'takyidat.rehinSerhleri', tur: 'dongu', aciklama: 'Rehinlere ait şerhler', alanlar: [
      { yol: 'aciklama', aciklama: 'Şerh metni; sonunda (tarih, yevmiye) eki' },
    ]},
    { yol: 'takyidat.icraiHaciz', aciklama: 'İcrai haciz sayısı' },
    { yol: 'takyidat.ihtiyatiHaciz', aciklama: 'İhtiyati haciz sayısı' },
    { yol: 'takyidat.kamuHaczi', aciklama: 'Kamu haczi sayısı' },
  ]},
  { baslik: 'Kütük özeti', etiketler: [
    { yol: 'kutukOzeti.hukum', aciklama: 'Ön değerlendirme hükmü (Devre engel var / Payda devre engel var / Devir şarta bağlı / Dikkat gerekiyor / Engel görünmüyor)' },
    { yol: 'kutukOzeti.gerekce', aciklama: 'Hükmün kısa gerekçesi' },
    { yol: 'kutukOzeti.kanaat', aciklama: 'Rapora hazır kanaat paragrafı' },
    { yol: 'kutukOzeti.engel', aciklama: 'Devri yasaklayan kayıt sayısı' },
    { yol: 'kutukOzeti.sart', aciklama: 'Devri izne, rızaya ya da ödemeye bağlayan kayıt sayısı' },
    { yol: 'kutukOzeti.etki', aciklama: 'Devri durdurmayan, alıcıyı ya da değeri etkileyen kayıt sayısı' },
    { yol: 'kutukOzeti.incele', aciklama: 'Uzmanın incelemesi gereken kayıt sayısı' },
    { yol: 'kutukOzeti.ipotekAdet', aciklama: 'İpotek kaydı sayısı' },
    { yol: 'kutukOzeti.ipotekYuku', aciklama: 'Toplam ipotek bedeli (para birimi başına)' },
    { yol: 'kutukOzeti.musterekIpotek', aciklama: 'Müşterek ipotek sayısı' },
    { yol: 'kutukOzeti.maddeler', tur: 'dongu', aciklama: 'Kütük özetindeki her madde', alanlar: [
      { yol: 'tur', aciklama: 'Engel / Şart / Dikkat / İncele' },
      { yol: 'ad', aciklama: 'Kaydın sınıflandırılmış adı (ör. İcrai haciz)' },
      { yol: 'aciklama', aciklama: 'Kayıt metni' },
      { yol: 'yevmiye', aciklama: 'Yevmiye numarası' },
    ]},
  ]},
  { baslik: 'Konum (TKGM)', etiketler: [
    { yol: 'konum.pafta', aciklama: 'Pafta numarası' },
    { yol: 'konum.koordinat', aciklama: 'Parsel merkezi (enlem, boylam)' },
    { yol: 'konum.adres', aciklama: 'Adres (seçili UAVT adresi ya da OSM adresi)' },
    { yol: 'konum.uavt', aciklama: 'UAVT (bina / bağımsız bölüm) kodu' },
  ]},
  { baslik: 'Uzman bölümleri', etiketler: [
    { yol: 'uzman.bolge', aciklama: 'Bölge özellikleri' },
    { yol: 'uzman.teknik', aciklama: 'Gayrimenkulün teknik özellikleri' },
    { yol: 'uzman.iskan', aciklama: 'İskan / ruhsata uygunluk açıklaması' },
    { yol: 'uzman.imar', aciklama: 'İmar durumu açıklaması' },
    { yol: 'uzman.olumlu', aciklama: 'Olumlu faktörler' },
    { yol: 'uzman.olumsuz', aciklama: 'Olumsuz faktörler' },
    { yol: 'uzman.fiyatlandirma', aciklama: 'Notlar / düşünceler / fiyatlandırma' },
    { yol: 'uzman.emsaller', aciklama: 'Emsaller (serbest metin)' },
    { yol: 'uzman.emsalAciklama', aciklama: 'Emsallerle ilgili diğer açıklamalar' },
  ]},
  { baslik: 'İmar durumu', etiketler: [
    { yol: 'imar.fonksiyon', aciklama: 'Plan fonksiyonu' },
    { yol: 'imar.taks', aciklama: 'TAKS' },
    { yol: 'imar.kaks', aciklama: 'KAKS' },
    { yol: 'imar.emsal', aciklama: 'Emsal' },
    { yol: 'imar.hmax', aciklama: 'Azami yükseklik (Hmax)' },
    { yol: 'imar.katAdedi', aciklama: 'Kat adedi' },
    { yol: 'imar.nizam', aciklama: 'Yapı nizamı' },
    { yol: 'imar.cekmeler', aciklama: 'Çekme mesafeleri' },
    { yol: 'imar.planTarihi', aciklama: 'Plan onay tarihi' },
    { yol: 'imar.planOlcegi', aciklama: 'Plan ölçeği' },
    { yol: 'imar.planNotlari', aciklama: 'Plan notları' },
    { yol: 'imar.kaynak', aciklama: 'Bilginin kaynağı' },
  ]},
  { baslik: 'Emsaller', etiketler: [
    { yol: 'emsal.satirlar', tur: 'dongu', aciklama: 'Emsal tablosunun her satırı', alanlar: [
      { yol: 'no', aciklama: 'Emsal numarası' },
      { yol: 'adres', aciklama: 'Adres / konum' },
      { yol: 'nitelik', aciklama: 'Nitelik' },
      { yol: 'alan', aciklama: 'Alan (m²)' },
      { yol: 'fiyat', aciklama: 'İstenen / satış fiyatı' },
      { yol: 'birimFiyat', aciklama: 'Birim fiyat (TL/m²)' },
      { yol: 'duzeltmeYuzde', aciklama: 'Toplam düzeltme (%)' },
      { yol: 'duzeltilmisBirim', aciklama: 'Düzeltilmiş birim fiyat' },
      { yol: 'tarih', aciklama: 'Emsal tarihi' },
      { yol: 'kaynak', aciklama: 'Kaynak' },
    ]},
    { yol: 'emsal.ozet.emsalSayisi', aciklama: 'Emsal sayısı' },
    { yol: 'emsal.ozet.ortalama', aciklama: 'Düzeltilmiş birim fiyat ortalaması' },
    { yol: 'emsal.ozet.medyan', aciklama: 'Düzeltilmiş birim fiyat medyanı' },
    { yol: 'emsal.ozet.enDusuk', aciklama: 'En düşük düzeltilmiş birim fiyat' },
    { yol: 'emsal.ozet.enYuksek', aciklama: 'En yüksek düzeltilmiş birim fiyat' },
    { yol: 'emsal.ozet.onerilenBirim', aciklama: 'Önerilen birim değer' },
    { yol: 'emsal.ozet.konuAlan', aciklama: 'Konu taşınmazın alanı' },
    { yol: 'emsal.ozet.tahminiDeger', aciklama: 'Tahmini değer' },
    { yol: 'emsal.ozet.tahminiDegerYazi', aciklama: 'Tahmini değer (yazıyla)' },
  ]},
  { baslik: 'Önceki belgeyle karşılaştırma', etiketler: [
    { yol: 'karsilastirma.onceki.dosyaAdi', aciklama: 'Karşılaştırılan önceki belgenin dosya adı' },
    { yol: 'karsilastirma.onceki.tarih', aciklama: 'Önceki belgenin tarihi' },
    { yol: 'karsilastirma.ozet', aciklama: 'Karşılaştırma özeti' },
    { yol: 'karsilastirma.eklenen', tur: 'dongu', aciklama: 'Yeni eklenen kayıtlar', alanlar: [
      { yol: 'tur', aciklama: 'Kayıt türü' },
      { yol: 'aciklama', aciklama: 'Kayıt metni' },
    ]},
    { yol: 'karsilastirma.kalkan', tur: 'dongu', aciklama: 'Kalkan (terkin edilen) kayıtlar', alanlar: [
      { yol: 'tur', aciklama: 'Kayıt türü' },
      { yol: 'aciklama', aciklama: 'Kayıt metni' },
    ]},
    { yol: 'karsilastirma.degisen', tur: 'dongu', aciklama: 'Değişen alanlar', alanlar: [
      { yol: 'alan', aciklama: 'Alan adı' },
      { yol: 'eski', aciklama: 'Önceki değer' },
      { yol: 'yeni', aciklama: 'Yeni değer' },
    ]},
  ]},
  { baslik: 'Fotoğraflar', etiketler: [
    { yol: '@fotograflar', tur: 'ham', aciklama: 'Fotoğraflar başlıklarıyla 2 sütunlu tabloda (dar bir tablo hücresinde tek sütun); etiket bir paragrafta TEK BAŞINA durmalı' },
    { yol: 'fotograflar', tur: 'dongu', aciklama: 'Belgeye yerleşen her fotoğraf (ör. fotoğraf listesi için)', alanlar: [
      { yol: 'baslik', aciklama: 'Fotoğraf başlığı (başlıksız fotoğrafta “Fotoğraf 2” gibi sırası)' },
    ]},
  ]},
  { baslik: 'Koşullar', etiketler: [
    { yol: 'okunamadi', tur: 'kosul', aciklama: 'Belgedeki kayıtlar okunamadıysa (taranmış ya da TAKBİS olmayan PDF): boş listeler “kayıt yok” demek değildir; “… bulunmamaktadır” satırlarını {{^okunamadi}} … {{/okunamadi}} içine alın' },
    { yol: 'ipotekVar', tur: 'kosul', aciklama: 'İpotek kaydı varsa' },
    { yol: 'haczVar', tur: 'kosul', aciklama: 'İcrai, ihtiyati ya da kamu haczi varsa' },
    { yol: 'beyanVar', tur: 'kosul', aciklama: 'Beyan kaydı varsa' },
    { yol: 'serhVar', tur: 'kosul', aciklama: 'Şerh kaydı varsa' },
    { yol: 'rehinSerhiVar', tur: 'kosul', aciklama: 'Rehinlere ait şerh varsa' },
    { yol: 'engelVar', tur: 'kosul', aciklama: 'Kütük özetinde devri yasaklayan kayıt varsa' },
    { yol: 'sartVar', tur: 'kosul', aciklama: 'Kütük özetinde devri izne ya da ödemeye bağlayan kayıt varsa' },
    { yol: 'maddeVar', tur: 'kosul', aciklama: 'Kütük özetinde en az bir madde varsa (madde tablosu için)' },
    { yol: 'malikVar', tur: 'kosul', aciklama: 'Malik bilgisi okunduysa' },
    { yol: 'konumVar', tur: 'kosul', aciklama: 'TKGM konum bilgisi alındıysa' },
    { yol: 'imarVar', tur: 'kosul', aciklama: 'İmar bilgisi girildiyse' },
    { yol: 'emsalVar', tur: 'kosul', aciklama: 'Emsal tablosu doluysa' },
    { yol: 'fotografVar', tur: 'kosul', aciklama: 'Belgeye en az bir fotoğraf yerleştiyse' },
    { yol: 'karsilastirmaVar', tur: 'kosul', aciklama: 'Önceki bir belgeyle karşılaştırma yapıldıysa' },
  ]},
  { baslik: 'Özel etiketler', etiketler: [
    { yol: '$sira', tur: 'ozel', aciklama: 'Döngüdeki satırın sıra numarası (1, 2, 3…)' },
    { yol: 'sablonNotu', tur: 'ozel', aciklama: '{{#sablonNotu}} ile {{/sablonNotu}} arasına yazılan açıklama rapora girmez' },
  ]},
];

// Katalogdaki her etiketin tam yolu (döngü alanları "malikler.ad" biçiminde)
export function katalogYollari() {
  const out = [];
  for (const g of ETIKET_GRUPLARI) {
    for (const e of g.etiketler) {
      out.push(e.yol);
      for (const a of e.alanlar || []) out.push(`${e.yol}.${a.yol}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Katalog ağacı: etiket denetimi ve yazım önerileri bunun üzerinde yürür.
// Düğüm = { tur, alt: Map(ad → düğüm), oge: dizinin öğesi (yalnızca döngülerde) }.
// Döngü alanları (malikler.ad) kökten değil, yalnızca döngünün öğesinden erişilir: böylece
// döngü dışında yazılan {{ad}} ya da {{malikler.ad}} "tanınmış" sayılıp sessizce boş kalmaz.
// ---------------------------------------------------------------------------
const dugum = (tur) => ({ tur, alt: new Map(), oge: null });
const KOK = dugum('grup');
const BOS = dugum('bos');            // koşul/değer bloğu: yeni ad açmaz, arama dış kapsama düşer
const DONGULER = new Map();          // tam yol → döngü düğümü ('takyidat.beyanlar' …)
for (const g of ETIKET_GRUPLARI) {
  for (const e of g.etiketler) {
    if (e.tur === 'ham' || e.yol === '$sira') continue;
    let d = KOK;
    for (const p of e.yol.split('.')) {
      if (!d.alt.has(p)) d.alt.set(p, dugum('grup'));
      d = d.alt.get(p);
    }
    d.tur = e.tur || 'deger';
    if (e.tur === 'dongu') {
      d.oge = dugum('oge');
      for (const a of e.alanlar || []) d.oge.alt.set(a.yol, dugum('deger'));
      DONGULER.set(e.yol, d);
    }
  }
}
const FOTO_DUGUMLERI = new Set([KOK.alt.get('fotograflar'), KOK.alt.get('fotograflar').oge, KOK.alt.get('fotografVar')]);
const SAYI = /^\d+$/;

// Adı bir düğümden başlayarak yürü; sayı parçası (malikler.0) yalnızca dizide geçerlidir
function yuru(d, parcalar) {
  for (const p of parcalar) {
    if (SAYI.test(p)) {
      if (!d.oge) return null;
      d = d.oge;
      continue;
    }
    d = d.alt.get(p);
    if (!d) return null;
  }
  return d;
}
// docxtemplater gibi: en içteki kapsamdan dışa doğru ilk bulunan
function coz(parcalar, yigin) {
  for (let i = yigin.length - 1; i >= 0; i--) {
    const r = yuru(yigin[i], parcalar);
    if (r) return r;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hata
// ---------------------------------------------------------------------------
export class SablonHatasi extends Error {
  constructor(mesaj, { durum = 400, hatalar } = {}) {
    super(mesaj);
    this.name = 'SablonHatasi';
    this.durum = durum;
    this.hatalar = hatalar && hatalar.length ? hatalar : [mesaj];
  }
}

// ---------------------------------------------------------------------------
// Ayrıştırıcı (docxtemplater parser): noktalı yol, üst kapsam, $sira
// ---------------------------------------------------------------------------
// Ad parçası harfle başlar (Türkçe harf yazım hatası sayılır, sözdizimi hatası değil);
// ilk parçadan sonra sayı da olabilir: {{malikler.0.ad}}
const YOL_RE = /^[\p{L}_][\p{L}\p{N}_]*(?:\.(?:[\p{L}_][\p{L}\p{N}_]*|\d+))*$/u;
const sahip = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// XML 1.0'ın kabul etmediği karakterler: denetim karakterleri, U+FFFE/U+FFFF ve eşi olmayan
// vekil (surrogate) yarımları. docxtemplater'ın stripInvalidXMLChars'ı yalnızca ilkini siler;
// kalanlar PDF'ten ya da yapıştırılan metinden gelirse Word belgeyi "bozuk" diye açmazdı.
const GECERSIZ_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const metinTemizle = (t) => t.replace(/\r\n?/g, '\n').replace(GECERSIZ_XML, '');

function yolAl(kapsam, parcalar) {
  let d = kapsam;
  for (const p of parcalar) {
    if (d == null || typeof d !== 'object' || !sahip(d, p)) return undefined;
    d = d[p];
  }
  return d;
}

// Düz etikete gelen değer metne çevrilir: doğru/yanlış "Evet/Hayır", dizi satır satır;
// grup (nesne) yazdırılmaz — "[object Object]" yerine boş kalır, uyarı listesine düşer.
function duzMetin(d, baglam, gorunum) {
  if (d == null) return undefined;               // üst kapsama bakılsın
  if (typeof d === 'boolean') return d ? 'Evet' : 'Hayır';
  if (typeof d === 'number') return Number.isFinite(d) ? String(d) : '';
  if (typeof d === 'string') return metinTemizle(d);
  if (Array.isArray(d)) {
    return metinTemizle(d.map((x) => {
      if (x == null) return '';
      if (typeof x !== 'object') return String(x);
      const alan = ['metin', 'aciklama', 'ad', 'baslik'].find((k) => typeof x[k] === 'string');
      return alan ? x[alan] : '';
    }).filter(Boolean).join('\n'));
  }
  baglam.grupEtiketleri.add(gorunum);
  return '';
}

// Döngüdeki sıra: en içteki DİZİ döngüsünün 1 tabanlı sırası. Koşul blokları da kapsam
// açar ama dizi değildir; onlar atlanır ki {{#malikler}}{{#x}}{{$sira}}… yine malik sırası olsun.
function siraNo(ctx) {
  const tipler = (ctx && ctx.scopeTypes) || [];
  const sira = (ctx && ctx.scopePathItem) || [];
  for (let i = tipler.length - 1; i >= 0; i--) if (tipler[i] === 'array') return String(sira[i] + 1);
  return '';
}

function etiketGorunumu(parca, ad) {
  if (parca && parca.module === 'loop') return `{{${parca.inverted ? '^' : '#'}${ad}}}`;
  if (parca && parca.module === 'rawxml') return `{{@${ad}}}`;
  return `{{${ad}}}`;
}

// Yaygın yazım yanlışlarını adıyla söyle; "geçersiz etiket" demek kullanıcıya yetmez
function sozdizimiAciklamasi(ad) {
  if (/^%/.test(ad)) return 'Görsel etiketi ({{%…}}) desteklenmez; fotoğraflar için tek başına bir paragrafa {{@fotograflar}} yazın.';
  if (/\|/.test(ad)) return 'Süzgeç (|) desteklenmez; yalnızca etiket adını yazın.';
  if (/\s/.test(ad)) return 'Etiket adında boşluk olamaz (ör. {{tapu.ada}}).';
  if (/\.\.|^\.|\.$/.test(ad)) return 'Noktaların iki yanında ad olmalı (ör. {{tapu.ada}}).';
  if (/[+\-*/=<>!?:()[\]"'’]/.test(ad)) return 'İşlem, karşılaştırma ya da tırnak desteklenmez; yalnızca etiket adını yazın.';
  if (/^\d/.test(ad)) return 'Etiket adı rakamla başlayamaz.';
  return 'Etiket adı yalnızca harf, rakam, alt çizgi ve nokta içerebilir (ör. {{tapu.ada}}).';
}

// ---------------------------------------------------------------------------
// Doldurma bütçesi. İki ölçü tutulur:
//   iş   — her değer okuması ve döngünün her turu bir birim (iç içe aynı listeyi dolaşan
//          {{#a}}{{#a}}{{#a}}… şablonu çarpımsal büyür);
//   bayt — üretilecek XML'in kestirimi: döngü gövdesinin durağan içeriği × tur sayısı, her
//          değerin kaçışlı uzunluğu ve satır sonlarının yeniden açtığı biçim (run) kopyaları.
// Gerçek bir rapor birkaç bin birim ve birkaç MB'tır; tek düz bir döngüyle 6 KB'lık gövdeyi
// 99.000 kez yazdıran 8 KB'lık bir şablon ise sunucuyu dakikalarca meşgul ederdi.
// ---------------------------------------------------------------------------
const AZAMI_IS = 100000;
const AZAMI_CIKTI = 25 * 1024 * 1024;
const BUTCE_ILETISI = 'Şablon olağan dışı büyük bir çıktı üretiyor (çok kayıtlı ya da iç içe döngüler?); döngüleri ve tekrarlanan içeriği sadeleştirin.';

// Döngü gövdesinin bir turda yazdığı durağan XML (iç döngüler kendi turlarında sayılır)
function govdeBoyu(parca) {
  let n = 0;
  for (const q of parca.subparsed || []) if (q.type !== 'placeholder' && typeof q.value === 'string') n += q.value.length;
  return n;
}
// Döngünün kaç tur döneceği (docxtemplater'ın loopOverValue kuralı)
function turSayisi(d, ters) {
  if (d == null || !d || (Array.isArray(d) && d.length === 0)) return ters ? 1 : 0;
  if (ters) return 0;
  return Array.isArray(d) ? d.length : 1;
}
// Değerin XML'de kapladığı yer: kaçış dizileri (&amp; …) ve satır sonları. Her satır sonu koşuyu
// (run) kapatıp aynı biçimle yeniden açar; biçimi (w:rPr) şişirilmiş bir şablonda tek bir satır
// sonu kilobaytlar yazar.
function degerBoyu(t, rprBoyu) {
  let kacis = 0, satir = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 10) satir++;
    else if (c === 38 || c === 60 || c === 62 || c === 34 || c === 39) kacis++;
  }
  return t.length + 5 * kacis + satir * (100 + rprBoyu);
}

function ayristiriciKur(baglam) {
  // Sınır aşılınca hata fırlatılmaz: docxtemplater her etiketin hatasını toplayıp işi sürdürürdü.
  // Bayrak kalkar; sonraki her okuma boş döner (döngüler dönmez), iş çabucak biter ve
  // sablonDoldur bayrağı görüp 413 döndürür.
  const harca = (is, bayt) => {
    baglam.is += is;
    baglam.bayt += bayt;
    if (baglam.is > AZAMI_IS || baglam.bayt > AZAMI_CIKTI) baglam.asildi = true;
    return !baglam.asildi;
  };
  return function ayristirici(etiket, meta) {
    const parca = (meta && meta.tag) || {};
    const tek = ayristiriciTek(etiket, parca);
    const dongu = parca.module === 'loop';
    let govde = -1;
    return {
      get(kapsam, ctx) {
        if (baglam.asildi) return undefined;
        const d = tek.get(kapsam, ctx);
        // Bulunamayan ad dış kapsamlarda yeniden sorulur; maliyet yalnızca son sözde yazılır
        if (d == null && ctx && ctx.num > 0) {
          harca(1, 0);
          return undefined;
        }
        let tur = 0, bayt = 0;
        if (dongu) {
          if (govde < 0) govde = govdeBoyu(parca);
          tur = turSayisi(d, parca.inverted);
          bayt = tur * govde;
        } else if (parca.module === 'rawxml') {
          bayt = baglam.fotoMaliyeti || (typeof d === 'string' ? d.length : 0);
        } else if (typeof d === 'string') {
          bayt = degerBoyu(d, baglam.maksRpr);
        }
        return harca(1 + tur, bayt) ? d : undefined;
      },
    };
  };

  function ayristiriciTek(etiket, parca) {
    const modul = parca.module;
    const ad = String(etiket == null ? '' : etiket).trim();
    if (modul === 'rawxml') {
      if (ad !== 'fotograflar') throw new Error('«@» ile yalnızca {{@fotograflar}} kullanılabilir.');
      return { get: () => baglam.fotografXml() };
    }
    if (!ad) throw new Error('Etiketin içi boş.');
    if (ad === '.') return { get: (kapsam) => (modul === 'loop' ? kapsam : duzMetin(kapsam, baglam, '{{.}}')) };
    if (ad === '$sira') return { get: (kapsam, ctx) => siraNo(ctx) };
    if (!YOL_RE.test(ad)) throw new Error(sozdizimiAciklamasi(ad));
    const gorunum = etiketGorunumu(parca, ad);
    const parcalar = ad.split('.');
    if (modul === 'loop') return { get: (kapsam) => yolAl(kapsam, parcalar) };
    return { get: (kapsam) => duzMetin(yolAl(kapsam, parcalar), baglam, gorunum) };
  }
}

// ---------------------------------------------------------------------------
// Şablon taraması: derlenmiş ağaçta (docxtemplater'ın postparsed çıktısı) her etiket, içinde
// yazıldığı döngülerle birlikte katalogla karşılaştırılır. Veriden bağımsızdır: boş bir
// döngünün içindeki yazım hatası da yakalanır. Ayrıca bütçe için en uzun biçim (w:rPr)
// ölçülür ve şablonun fotoğraflara değinip değinmediği bulunur.
// ---------------------------------------------------------------------------
const AZAMI_BILINMEYEN = 30;

function sablonuTara(doc) {
  const s = { etiketSayisi: 0, bilinmeyen: new Map(), maksRpr: 0, foto: false };
  let rpr = -1;                                  // açık w:rPr'nin uzunluğu (-1: dışında)
  const gez = (parcalar, yigin, aciklama) => {
    for (const q of parcalar) {
      if (q.type !== 'placeholder') {
        if (q.type === 'tag' && q.tag === 'w:rPr') {
          if (q.position === 'start') { rpr = String(q.value).length; continue; }
          s.maksRpr = Math.max(s.maksRpr, Math.max(rpr, 0) + String(q.value).length);
          rpr = -1;
          continue;
        }
        if (rpr >= 0 && typeof q.value === 'string') rpr += q.value.length;
        continue;
      }
      s.etiketSayisi++;
      const ad = String(q.value == null ? '' : q.value).trim();
      if (q.module === 'rawxml') { s.foto = true; continue; }
      if (q.module && q.module !== 'loop') continue;
      const dongu = q.module === 'loop';
      if (ad === '$sira' && !dongu) {
        if (!aciklama && !yigin.some((d) => d.tur === 'oge')) {
          bilinmeyenKaydet(s, q, ad, { neden: 'Sıra numarası yalnızca bir döngü bloğunun ({{#malikler}} … {{/malikler}} gibi) içinde verilir.' });
        }
        continue;
      }
      const parcalar = ad === '.' ? [] : ad.split('.');
      let d = parcalar.length ? coz(parcalar, yigin) : yigin[yigin.length - 1];
      if (d && FOTO_DUGUMLERI.has(d)) s.foto = true;
      // {{#sablonNotu}} … {{/sablonNotu}} açıklamadır: rapora girmez, içi denetlenmez
      if (!d && !aciklama) d = bilinmeyenIncele(s, q, ad, parcalar, yigin);
      if (dongu) {
        const ic = !d || q.inverted ? BOS : d.oge || (d.alt.size ? d : BOS);
        gez(q.subparsed || [], [...yigin, ic], aciklama || (ad === 'sablonNotu' && !q.inverted));
      }
    }
  };
  for (const xt of Object.values(doc.compiled || {})) gez((xt && xt.postparsed) || [], [KOK], false);
  return s;
}

function bilinmeyenKaydet(s, q, ad, ek) {
  const etiket = etiketGorunumu(q, ad);
  if (!s.bilinmeyen.has(etiket) && s.bilinmeyen.size < AZAMI_BILINMEYEN) s.bilinmeyen.set(etiket, { etiket, ...ek });
}

// Bulunamayan ad: liste alanının döngü dışında yazılması mı, yazım hatası mı? Yazım hatasında
// önerilen yazım bir döngüyü gösteriyorsa (ör. {{#Malikler}}) içerisi o döngüye göre denetlenir;
// tek hata iki uyarı doğurmasın.
function bilinmeyenIncele(s, q, ad, parcalar, yigin) {
  const etiket = etiketGorunumu(q, ad);
  if (s.bilinmeyen.has(etiket)) return s.bilinmeyen.get(etiket).dugum || null;
  if (s.bilinmeyen.size >= AZAMI_BILINMEYEN) return null;
  const onek = q.module === 'loop' ? (q.inverted ? '^' : '#') : '';
  const kd = kapsamDisi(parcalar, yigin, onek);
  const kayit = kd || oneriBul(parcalar, yigin, onek);
  s.bilinmeyen.set(etiket, { etiket, ...kayit });
  return kayit.dugum || null;
}

const blokAdi = (yol) => `{{#${yol}}} … {{/${yol}}}`;

// Döngü alanı döngünün dışında: "{{malikler.ad}}" (döngü yolu + alan) ya da çıplak "{{ad}}"
function kapsamDisi(parcalar, yigin, onek) {
  if (!parcalar.length || parcalar.some((p) => SAYI.test(p))) return null;
  const ad = parcalar.join('.');
  for (const [yol, d] of DONGULER) {
    if (!ad.startsWith(`${yol}.`)) continue;
    const alan = ad.slice(yol.length + 1);
    if (!yuru(d.oge, alan.split('.'))) continue;
    return {
      neden: `Liste alanı; yalnızca ${blokAdi(yol)} bloğunun içinde {{${alan}}} olarak ya da ilk kayıt için {{${yol}.0.${alan}}} biçiminde kullanılır.`,
      oneri: yigin.includes(d.oge) ? `{{${onek}${alan}}}` : `{{${onek}${yol}.0.${alan}}}`,
    };
  }
  const donguler = [...DONGULER].filter(([, d]) => yuru(d.oge, parcalar)).map(([yol]) => yol);
  if (!donguler.length) return null;
  let yer;
  if (donguler.length === 1) yer = `${blokAdi(donguler[0])} bloğunun`;
  else if (donguler.length <= 3) yer = `${donguler.slice(0, -1).map((y) => `{{#${y}}}`).join(', ')} ya da {{#${donguler[donguler.length - 1]}}} bloklarından birinin`;
  else yer = `${donguler.slice(0, 3).map((y) => `{{#${y}}}`).join(', ')} gibi bir liste bloğunun`;
  return {
    neden: `Liste alanı; yalnızca ${yer} içinde kullanılır.`,
    ...(donguler.length === 1 ? { oneri: `{{${onek}${donguler[0]}.0.${ad}}}` } : {}),
  };
}

// Tanınmayan etikete o konumda geçerli en yakın yazımı öner ({{tapu.adaa}} → {{tapu.ada}},
// {{tapu.ilçe}} → {{tapu.ilce}}, {{Malikler.0.ad}} → {{malikler.0.ad}}). Türkçe harfler
// katlanır, büyük/küçük harf yok sayılır; dizi sırası (0, 1…) korunur.
const katla = (t) => t.toLocaleLowerCase('tr-TR')
  .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
function mesafe(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}
// Bir kapsamdan yazılabilecek tüm yollar; dizi sırası "#" ile (malikler.#.ad)
const ADAYLAR = new WeakMap();
function adayListesi(d) {
  let liste = ADAYLAR.get(d);
  if (!liste) {
    liste = [];
    const topla = (x, onek, derinlik) => {
      if (derinlik > 8) return;
      for (const [ad, c] of x.alt) {
        const yol = onek ? `${onek}.${ad}` : ad;
        liste.push({ yol, katli: katla(yol) });
        topla(c, yol, derinlik + 1);
        if (c.oge) topla(c.oge, `${yol}.#`, derinlik + 1);
      }
    };
    topla(d, '', 0);
    ADAYLAR.set(d, liste);
  }
  return liste;
}
function oneriBul(parcalar, yigin, onek) {
  const sayilar = parcalar.filter((p) => SAYI.test(p));
  const hedef = katla(parcalar.map((p) => (SAYI.test(p) ? '#' : p)).join('.'));
  let en = null, enMesafe = 3, enDuzey = -1;
  for (let i = yigin.length - 1; i >= 0; i--) {
    for (const a of adayListesi(yigin[i])) {
      const k = mesafe(hedef, a.katli);
      if (k < enMesafe || (k === enMesafe && en && a.yol.length > en.length)) { en = a.yol; enMesafe = k; enDuzey = i; }
    }
  }
  // Yakın yazım yoksa son ek: {{ada}} → {{tapu.ada}}, {{taks}} → {{imar.taks}} (tek aday varsa)
  if (!en && hedef) {
    const ekler = new Map();
    for (let i = yigin.length - 1; i >= 0; i--) {
      for (const a of adayListesi(yigin[i])) if (a.katli.endsWith(`.${hedef}`) && !ekler.has(a.yol)) ekler.set(a.yol, i);
    }
    if (ekler.size === 1) [[en, enDuzey]] = [...ekler];
  }
  if (!en) return {};
  let j = 0;
  const yazim = en.split('.').map((p) => (p === '#' ? (sayilar[j++] || '0') : p));
  return { oneri: `{{${onek}${yazim.join('.')}}}`, dugum: yuru(yigin[enDuzey], yazim) };
}

// ---------------------------------------------------------------------------
// docxtemplater hatalarını Türkçeye çevir
// ---------------------------------------------------------------------------
function yerEki(dosya) {
  const f = String(dosya || '');
  if (/word\/header\d*\.xml$/.test(f)) return ' (üst bilgide)';
  if (/word\/footer\d*\.xml$/.test(f)) return ' (alt bilgide)';
  if (/word\/footnotes\.xml$/.test(f)) return ' (dipnotlarda)';
  if (/word\/endnotes\.xml$/.test(f)) return ' (son notlarda)';
  if (/word\/comments\.xml$/.test(f)) return ' (açıklamalarda)';
  if (/^docProps\//.test(f)) return ' (belge özelliklerinde)';
  return '';
}
const ayracSiz = (s) => String(s == null ? '' : s).replace(/^\{+|\}+$/g, '').trim();
// Yanıta geri yansıyan etiket adları ve iletiler kısaltılır (uyarılar başlıkta taşınır)
const kisalt = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const BOZUK_XML = 'Şablonun içeriği bozuk (geçersiz XML). Belgeyi Word’de açıp “Farklı Kaydet → Word Belgesi (.docx)” ile yeniden kaydedin.';

function tekHata(err) {
  const p = (err && err.properties) || {};
  const yer = yerEki(p.file);
  const t = ayracSiz(p.xtag);
  switch (p.id) {
    case 'unclosed_loop':
      return `{{#${t}}} bloğu kapatılmamış${yer}: bitmesi gereken yere {{/${t}}} yazın.`;
    case 'unopened_loop':
      return `{{/${t}}} kapanışının açılışı yok${yer}: bloğun başına {{#${t}}} yazın ya da fazla kapanışı silin.`;
    case 'closing_tag_does_not_match_opening_tag':
      return `{{#${ayracSiz(p.openingtag)}}} bloğu {{/${ayracSiz(p.closingtag)}}} ile kapatılmış${yer}; kapanış {{/${ayracSiz(p.openingtag)}}} olmalı (iç içe bloklar ters sırayla kapanır).`;
    case 'unclosed_tag': {
      const c = ayracSiz(p.context || p.xtag);
      return c ? `{{${c} etiketi kapatılmamış${yer}: sonuna }} ekleyin.` : `Fazladan ya da eşleşmeyen {{ ayracı var${yer}.`;
    }
    case 'unopened_tag': {
      const c = ayracSiz(p.context || p.xtag);
      return c ? `${c}}} etiketinin açılışı yok${yer}: başına {{ ekleyin.` : `Fazladan ya da eşleşmeyen }} ayracı var${yer}.`;
    }
    case 'duplicate_open_tag':
      return `Bir etiket iki kez açılmış${yer}: «${String(p.context || p.xtag || '').slice(0, 40)}» — tek {{ kullanın.`;
    case 'duplicate_close_tag':
      return `Bir etiket iki kez kapatılmış${yer}: «${String(p.context || p.xtag || '').slice(0, 40)}» — tek }} kullanın.`;
    case 'raw_xml_tag_should_be_only_text_in_paragraph':
      return `{{@${t}}} etiketi paragrafta tek başına durmalı${yer}: önünde ya da arkasında metin, boşluk veya başka etiket olmasın.`;
    case 'raw_tag_outerxml_invalid':
      return `{{@${t}}} etiketi bir paragrafın içinde olmalı${yer}.`;
    case 'unbalanced_loop_tags':
      return `Bloklar birbirine geçmiş${yer}: {{#${ayracSiz(p.lastPair && p.lastPair.left)}}} … {{/${ayracSiz(p.lastPair && p.lastPair.right)}}} ile {{#${ayracSiz(p.pair && p.pair.left)}}} … {{/${ayracSiz(p.pair && p.pair.right)}}} çakışıyor. Tablo satırı döngüsünün açılış ve kapanışını aynı satıra koyun; başka bir bloğu kesmesin.`;
    case 'loop_position_invalid':
      return `{{#${t}}} bloğunun açılışı ile kapanışı uyumsuz yerlerde${yer} (ör. biri tablonun içinde, diğeri dışında). İkisini aynı tabloya ya da ikisini de tablo dışına alın.`;
    case 'scopeparser_compilation_failed': {
      const neden = (p.rootError && p.rootError.message) || 'etiket anlaşılamadı.';
      return `{{${String(p.xtag == null ? '' : p.xtag).trim()}}} etiketi anlaşılamadı${yer}: ${neden}`;
    }
    case 'scopeparser_execution_failed':
      if (p.rootError instanceof SablonHatasi) return p.rootError.message;
      return `{{${t}}} etiketi doldurulamadı${yer}.`;
    case 'invalid_xml_characters':
      return `{{${t}}} değerinde Word belgesine yazılamayan karakterler var${yer}.`;
    case 'file_has_invalid_xml':
    case 'malformed_xml':
      return BOZUK_XML;
    case 'filetype_not_identified':
    case 'filetype_not_handled':
      return 'Dosya bir Word belgesi olarak tanınmadı; Word’de “Word Belgesi (.docx)” olarak kaydedip yeniden yükleyin.';
    default:
      return null;
  }
}

function hataCevir(e) {
  if (e instanceof SablonHatasi) return e;
  const p = e && e.properties;
  if (!p) {
    // Kitaplığın beklenmedik iç hatası: içerik sızdırmadan genel ileti
    return new SablonHatasi('Şablon işlenemedi; dosya bozuk ya da desteklenmeyen bir Word özelliği içeriyor olabilir.', { durum: 400 });
  }
  const liste = p.id === 'multi_error' && Array.isArray(p.errors) ? p.errors : [e];
  // Bütçe aşımı bir yazım hatası değildir; kendi durum koduyla döner
  const kok = liste.map((x) => x && x.properties && x.properties.rootError).find((r) => r instanceof SablonHatasi);
  if (kok) return kok;
  const hatalar = [...new Set(liste.map(tekHata).filter(Boolean))].slice(0, 25).map((h) => kisalt(h, 400));
  if (!hatalar.length) hatalar.push('Şablon işlenemedi: etiketlerde tanınmayan bir yazım var.');
  const mesaj = hatalar.length === 1 ? hatalar[0] : `Şablonda ${hatalar.length} sorun bulundu.`;
  return new SablonHatasi(mesaj, { durum: 400, hatalar });
}

// ---------------------------------------------------------------------------
// Paket denetimi: ZIP imzası, word/document.xml, zip bombası, derleme maliyeti.
// docxtemplater, [Content_Types].xml'de XML türüyle bildirilen her parçayı uzantısına bakmadan
// metin olarak açar; bildirilen açılmış boyut ise yalan olabilir. Bu yüzden her parça gerçek
// boyutuyla (bildirilenin bir bayt fazlasında kesilerek) açılıp sınanır; motorun derleyeceği
// XML'in toplamı, öğe sayısı ve içindeki "{" sayısı (etiket sayısının üst sınırı) da sınırlanır:
// 10 MB'lık etiketli bir gövdenin derlenmesi tek başına 1-2 GB bellek tutuyordu; 7 MB'lık
// "<w:p/>" yığını da (1,3 milyon öğe) 400 MB'ı aşıyordu. docxtemplater'ın derlemesi iç içe blok
// derinliğiyle karesel büyür (2.000 düzey: 9 sn, ardından yığın taşması); derinlik de derlemeden
// önce, parçanın düz metninde sayılır.
// ---------------------------------------------------------------------------
const AZAMI_GIRDI = 2000;
const AZAMI_ACIK_BAYT = 60 * 1024 * 1024;   // tüm parçaların açılmış toplamı
const AZAMI_XML_BAYT = 8 * 1024 * 1024;     // metin olarak derlenecek (XML) parçaların toplamı
const AZAMI_AYRAC = 20000;                  // XML parçalarındaki "{" sayısı (≈ 2 × etiket sayısı)
const AZAMI_OGE = 400000;                   // XML parçalarındaki "<" sayısı (öğe sayısı; Word'de öğe başına ≈ 40 bayt)
const AZAMI_DERINLIK = 40;                  // iç içe blok ({{#…}} / {{^…}}) derinliği; gerçek şablonlarda ≤ 5
const SAKLI = '\x00\x00';
const DEFLATE = '\x08\x00';
const PAKET_BOZUK = 'Şablon paketi bozuk ya da olağan dışı sıkıştırılmış.';

function gercekIcerik(f) {
  const d = f._data;
  const boy = d.uncompressedSize;
  let icerik = null;
  try {
    const ham = d.getCompressedContent();
    icerik = d.compressionMethod === DEFLATE
      ? zlib.inflateRawSync(ham, { maxOutputLength: boy + 1 })
      : Buffer.from(ham);
  } catch { /* aşağıda bozuk sayılır */ }
  if (!icerik || icerik.length !== boy) throw new SablonHatasi(PAKET_BOZUK);
  return icerik;
}

const parcaAdi = (p) => {
  let t = String(p).replace(/^\/+/, '');
  try { t = decodeURIComponent(t); } catch { /* olduğu gibi */ }
  return t.toLowerCase();
};
// [Content_Types].xml: parça adı ya da uzantı → içerik türü (düzenli ifadeyle; xmldom'a girmeden)
function icerikTurleri(metin) {
  const parca = new Map(), uzanti = new Map();
  const nitelik = (s, ad) => {
    const m = s.match(new RegExp(`\\b${ad}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
    return m ? (m[1] != null ? m[1] : m[2]) : null;
  };
  for (const m of metin.matchAll(/<(?:[\w.-]+:)?(Override|Default)\b([^>]*)>/g)) {
    const tur = nitelik(m[2], 'ContentType');
    if (!tur) continue;
    if (m[1] === 'Override') {
      const p = nitelik(m[2], 'PartName');
      if (p) parca.set(parcaAdi(p), tur);
    } else {
      const e = nitelik(m[2], 'Extension');
      if (e) uzanti.set(e.toLowerCase(), tur);
    }
  }
  return { parca, uzanti };
}
function xmlParcasiMi(ad, turler) {
  if (/\.(xml|rels)$/i.test(ad)) return true;
  const kucuk = ad.toLowerCase();
  const nokta = kucuk.lastIndexOf('.');
  const tur = turler.parca.get(kucuk) || (nokta >= 0 ? turler.uzanti.get(kucuk.slice(nokta + 1)) : undefined);
  return !!tur && /xml\s*$/i.test(tur);
}

// Parçanın düz metninde (öğeler çıkarılınca; etiket koşulara bölünmüş olsa da birleşir) en derin
// blok iç içeliği. docxtemplater'ın gördüğünden genişçe bir üst sınırdır: alan kodları gibi
// onun okumadığı metinler de sayılır.
function blokDerinligi(icerik) {
  const duz = icerik.toString('utf8').replace(/<[^>]*>/g, '');
  let derinlik = 0, enDerin = 0;
  for (const m of duz.matchAll(/\{\{\s*([#^/]?)/g)) {
    if (m[1] === '#' || m[1] === '^') enDerin = Math.max(enDerin, ++derinlik);
    else if (m[1] === '/') derinlik = Math.max(0, derinlik - 1);
  }
  return enDerin;
}

function zipAc(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) throw new SablonHatasi('Şablon dosyası boş.');
  if (buf.length > SABLON_AZAMI_BAYT) {
    throw new SablonHatasi(`Şablon dosyası çok büyük (en çok ${SABLON_AZAMI_BAYT / 1048576} MB).`, { durum: 413 });
  }
  // .docx bir ZIP paketidir; "PK\x03\x04" ile başlamayan dosya (ör. eski .doc, PDF) reddedilir
  if (!(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) {
    throw new SablonHatasi('Dosya bir Word (.docx) belgesi değil. Eski .doc biçimindeyse Word’de “Farklı Kaydet → Word Belgesi (.docx)” ile kaydedin.');
  }
  let zip;
  try { zip = new PizZip(buf); } catch {
    throw new SablonHatasi('Şablon dosyası açılamadı; .docx paketi bozuk görünüyor.');
  }
  const girdiler = Object.values(zip.files).filter((f) => !f.dir);
  if (girdiler.length > AZAMI_GIRDI) throw new SablonHatasi('Şablon paketinde olağan dışı sayıda dosya var.');
  if (!zip.file('word/document.xml')) {
    throw new SablonHatasi('Dosyada Word belge gövdesi (word/document.xml) yok; geçerli bir .docx değil.');
  }
  // 1) Bildirilen boyutlarla kaba eleme: hiçbir şey açılmadan
  let bildirilen = 0;
  for (const f of girdiler) {
    const d = f._data;
    if (!d || typeof d.getCompressedContent !== 'function' || !(d.uncompressedSize >= 0)) {
      throw new SablonHatasi('Şablon dosyası açılamadı; .docx paketi bozuk görünüyor.');
    }
    if (d.compressionMethod !== DEFLATE && d.compressionMethod !== SAKLI) {
      throw new SablonHatasi('Şablon paketi desteklenmeyen bir yöntemle sıkıştırılmış; belgeyi Word’de açıp yeniden kaydedin.');
    }
    bildirilen += d.uncompressedSize;
    if (bildirilen > AZAMI_ACIK_BAYT) throw new SablonHatasi('Şablonun açılmış içeriği çok büyük.', { durum: 413 });
  }
  // 2) Gerçek boyut (her parça) ve derlenecek XML'in ölçüsü
  const turDosyasi = zip.files['[Content_Types].xml'];
  const turler = icerikTurleri(turDosyasi && !turDosyasi.dir ? gercekIcerik(turDosyasi).toString('utf8') : '');
  let xmlBayt = 0, ayrac = 0, oge = 0;
  const say = (icerik, bayt, sinir, sayac) => {
    for (let i = icerik.indexOf(bayt); i >= 0; i = icerik.indexOf(bayt, i + 1)) if (++sayac > sinir) return sayac;
    return sayac;
  };
  for (const f of girdiler) {
    const icerik = gercekIcerik(f);
    if (!xmlParcasiMi(f.name, turler)) continue;
    xmlBayt += icerik.length;
    if (xmlBayt > AZAMI_XML_BAYT) {
      throw new SablonHatasi(`Şablonun belge içeriği çok büyük (açıldığında ${AZAMI_XML_BAYT / 1048576} MB’ı aşıyor); şablonu sadeleştirin.`, { durum: 413 });
    }
    oge = say(icerik, 0x3c, AZAMI_OGE, oge);
    if (oge > AZAMI_OGE) {
      throw new SablonHatasi('Şablonun belge içeriği olağan dışı karmaşık (çok sayıda biçim öğesi); şablonu sadeleştirin ya da Word’de yeniden kaydedin.', { durum: 413 });
    }
    const onceki = ayrac;
    ayrac = say(icerik, 0x7b, AZAMI_AYRAC, ayrac);
    if (ayrac > AZAMI_AYRAC) {
      throw new SablonHatasi('Şablonda olağan dışı sayıda etiket ya da süslü parantez var; şablonu sadeleştirin.', { durum: 413 });
    }
    if (ayrac > onceki && blokDerinligi(icerik) > AZAMI_DERINLIK) {
      throw new SablonHatasi(`Şablonda olağan dışı derinlikte iç içe blok var (en çok ${AZAMI_DERINLIK}); blokları sadeleştirin.`, { durum: 413 });
    }
  }
  return zip;
}

// ---------------------------------------------------------------------------
// Fotoğraflar: {{@fotograflar}} → 2 sütunlu tablo (docxtemplater'ın açık kaynak ham XML
// etiketi). Etiket doldurulurken yalnızca bir yer tutucu paragraf yazılır; tablo render
// SONRASINDA, yer tutucunun bulunduğu yere göre (tablo hücresinde mi, hangi bölümde) ölçülerek
// kurulur. Görseller word/media'ya, ilişkileri onları kullanan parçanın .rels'ine, türleri
// [Content_Types].xml'e de render sonrasında eklenir: docxtemplater render sırasında içerik
// türlerini kendi kopyasından yeniden yazar, önce eklenen kayıt ezilirdi.
// ---------------------------------------------------------------------------
const AZAMI_FOTO = 60;
const AZAMI_FOTO_BAYT = 8 * 1024 * 1024;
const NS = {
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  resim: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
};
const MIME = { jpeg: 'image/jpeg', png: 'image/png' };
const xmlKac = (s) => metinTemizle(String(s == null ? '' : s))
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function resimTuru(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
  return null;
}

// Piksel boyutu görselin kendisinden okunur; istemcinin bildirdiğine yalnızca yedek olarak güvenilir
function resimBoyutu(b, tur) {
  try {
    if (tur === 'png') return { en: b.readUInt32BE(16), boy: b.readUInt32BE(20) };
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { boy: b.readUInt16BE(i + 5), en: b.readUInt16BE(i + 7) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  } catch { /* bozuk başlık: yedeğe düş */ }
  return null;
}

// Belgeye yerleşecek fotoğraflar ve yerleşemeyenlerin nedenleri. Tablo, {{#fotograflar}} listesi
// ve fotografVar AYNI listeden beslenir; başlıksız fotoğraf yerleştiği sırayla adlandırılır.
function fotograflariHazirla(liste) {
  const s = { fotolar: [], bicimDisi: 0, buyuk: 0, fazla: 0 };
  for (const f of Array.isArray(liste) ? liste : []) {
    const m = f && typeof f.dataUrl === 'string' ? f.dataUrl.match(/^data:image\/(?:jpeg|jpg|png);base64,/i) : null;
    if (!m) { s.bicimDisi++; continue; }
    // Boyut base64 uzunluğundan kestirilir: sınırı aşan ya da sayı sınırından sonraki fotoğraf çözülmez
    if ((f.dataUrl.length - m[0].length) * 0.75 > AZAMI_FOTO_BAYT + 3) { s.buyuk++; continue; }
    if (s.fotolar.length >= AZAMI_FOTO) { s.fazla++; continue; }
    const buf = Buffer.from(f.dataUrl.slice(m[0].length), 'base64');
    const tur = resimTuru(buf);
    if (!tur) { s.bicimDisi++; continue; }
    if (buf.length > AZAMI_FOTO_BAYT) { s.buyuk++; continue; }
    let boyut = resimBoyutu(buf, tur);
    if (!boyut || !(boyut.en > 0 && boyut.boy > 0)) {
      boyut = Number(f.en) > 0 && Number(f.boy) > 0 ? { en: Number(f.en), boy: Number(f.boy) } : { en: 4, boy: 3 };
    }
    const baslik = metinTemizle(String(f.baslik == null ? '' : f.baslik)).trim().slice(0, 300);
    s.fotolar.push({ buf, tur, en: boyut.en, boy: boyut.boy, baslik });
  }
  s.fotolar.forEach((f, i) => { if (!f.baslik) f.baslik = `Fotoğraf ${i + 1}`; });
  return s;
}

// Sayfanın yazı alanı genişliği (twip): konumdan sonraki ilk bölüm ayarından (bir paragrafın
// bölümü kendisinden sonra gelen w:sectPr'dir); yoksa gövdenin son bölümünden; bulunamazsa
// A4 / 2,5 cm. Tarama doğrusaldır (tembel [\s\S]*? kapanışsız açılışlarla dolu bir belgede
// karesel zamana düşerdi).
function yaziGenisligi(belgeXml, konum = Infinity) {
  const xml = String(belgeXml);
  const re = /<w:sectPr[\s>]/g;
  let bas = -1, son = -1;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    son = m.index;
    if (m.index >= konum) { bas = m.index; break; }
  }
  if (bas < 0) bas = son;
  const bitis = bas >= 0 ? xml.indexOf('</w:sectPr>', bas) : -1;
  const s = bitis > bas ? xml.slice(bas, bitis) : '';
  const nitelik = (etiket, ad) => {
    const m = s.match(new RegExp(`<w:${etiket}\\b[^>]*\\bw:${ad}="(-?\\d+)"`));
    return m ? Number(m[1]) : NaN;
  };
  const sayfa = nitelik('pgSz', 'w');
  const sol = Number.isFinite(nitelik('pgMar', 'left')) ? nitelik('pgMar', 'left') : nitelik('pgMar', 'start');
  const sag = Number.isFinite(nitelik('pgMar', 'right')) ? nitelik('pgMar', 'right') : nitelik('pgMar', 'end');
  const cilt = Number.isFinite(nitelik('pgMar', 'gutter')) ? nitelik('pgMar', 'gutter') : 0;
  const g = sayfa - sol - sag - cilt;
  return Number.isFinite(g) && g > 2000 && g < 30000 ? g : 9026;
}

const KENAR_BOSLUK = 80;            // fotoğraf hücresinin iç boşluğu (twip)
const TEK_SUTUN_ALTI = 4500;        // bu genişlikten (≈ 7,9 cm) dar yerde fotoğraflar tek sütun dizilir
const HUCRE_PAYI = 2 * 108;         // Word'ün olağan tablo hücresi iç boşluğu (sol + sağ)
const FOTO_HUCRE_XML = 1900;        // bir fotoğraf hücresinin başlık dışındaki XML'i (bütçe kestirimi)

function fotoTablosuTahmini(fotolar) {
  return 600 + fotolar.reduce((t, f) => t + FOTO_HUCRE_XML + 2 * xmlKac(f.baslik).length, 0);
}

function fotoTablosu(fotolar, rIdler, genislik, yeniKimlik) {
  const sutunSayisi = genislik >= TEK_SUTUN_ALTI ? 2 : 1;
  const sutun = Math.floor(genislik / sutunSayisi);
  const azamiEn = Math.max(200, sutun - 2 * KENAR_BOSLUK) * 635;   // 1 twip = 635 EMU
  const azamiBoy = Math.round(azamiEn * 0.8);                       // dikey fotoğraf sayfayı doldurmasın
  const hucre = (f, i) => {
    if (!f) return `<w:tc><w:tcPr><w:tcW w:w="${sutun}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
    const oran = f.boy / f.en;
    let cx = azamiEn, cy = Math.round(azamiEn * oran);
    if (cy > azamiBoy) { cy = azamiBoy; cx = Math.round(azamiBoy / oran); }
    const id = yeniKimlik();
    const resim = `<w:r><w:drawing><wp:inline xmlns:wp="${NS.wp}" distT="0" distB="0" distL="0" distR="0">`
      + `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>`
      + `<wp:docPr id="${id}" name="Fotoğraf ${id}" descr="${xmlKac(f.baslik)}"/>`
      + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
      + `<a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}"><pic:pic xmlns:pic="${NS.pic}">`
      + `<pic:nvPicPr><pic:cNvPr id="${id}" name="Fotoğraf ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip xmlns:r="${NS.r}" r:embed="${rIdler[i]}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
      + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    return `<w:tc><w:tcPr><w:tcW w:w="${sutun}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>`
      + `<w:p><w:pPr><w:spacing w:before="0" w:after="60"/><w:jc w:val="center"/></w:pPr>${resim}</w:p>`
      + '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr>'
      + `<w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${xmlKac(f.baslik)}</w:t></w:r></w:p></w:tc>`;
  };
  const kenar = (ad) => `<w:${ad} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
  let satirlar = '';
  for (let i = 0; i < fotolar.length; i += sutunSayisi) {
    let hucreler = '';
    for (let j = 0; j < sutunSayisi; j++) hucreler += hucre(fotolar[i + j], i + j);
    satirlar += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${hucreler}</w:tr>`;
  }
  // Tablodan sonra boş paragraf: tablo hücresinde hücre paragrafla bitmeli, gövdede ise ardışık
  // iki tablo birbirine yapışmasın.
  return '<w:tbl><w:tblPr>'
    + `<w:tblW w:w="${sutun * sutunSayisi}" w:type="dxa"/><w:jc w:val="center"/>`
    + `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(kenar).join('')}</w:tblBorders>`
    + '<w:tblLayout w:type="fixed"/>'
    + `<w:tblCellMar><w:top w:w="${KENAR_BOSLUK}" w:type="dxa"/><w:left w:w="${KENAR_BOSLUK}" w:type="dxa"/>`
    + `<w:bottom w:w="${KENAR_BOSLUK}" w:type="dxa"/><w:right w:w="${KENAR_BOSLUK}" w:type="dxa"/></w:tblCellMar>`
    + '<w:tblLook w:val="0000"/></w:tblPr>'
    + `<w:tblGrid>${`<w:gridCol w:w="${sutun}"/>`.repeat(sutunSayisi)}</w:tblGrid>`
    + `${satirlar}</w:tbl><w:p/>`;
}

// Bir parçadaki yer tutucuları tabloya çevirir. Yer tutucu bir tablo hücresindeyse kullanılabilir
// genişlik o hücreninkidir: hücrenin tcW'si, yoksa tablo ızgarasında kapladığı sütunların toplamı.
// Izgara anlamsız küçükse (docx kitaplığı genişlik verilmemiş "otomatik" tabloya 100 twip yazar)
// sayfa genişliğinin hücreye düşen payı kullanılır. Hücrede değilse uret() sayfa genişliğini
// kullanır. Tek geçişte açık tablo/hücre yığını tutulur.
const YAPI_RE = /<(\/?)w:(tbl|tr|tc|gridCol|gridSpan|tcW)\b([^>]*)>/g;
const ANLAMLI_IZGARA = 1000;        // twip (≈ 1,8 cm): bundan dar sütun gerçek bir ölçü sayılmaz
function yerTutuculariDegistir(xml, yerTutucu, uret) {
  const tablolar = [], hucreler = [];
  const nitelik = (s, ad) => { const m = s.match(new RegExp(`\\bw:${ad}="([^"]*)"`)); return m ? m[1] : null; };
  const re = new RegExp(YAPI_RE.source, 'g');
  let cikti = '', son = 0;
  for (let i = xml.indexOf(yerTutucu); i >= 0; i = xml.indexOf(yerTutucu, son)) {
    re.lastIndex = son;
    for (let m = re.exec(xml); m && m.index < i; m = re.exec(xml)) {
      const [, kapanis, ad, nit] = m;
      const ustTablo = tablolar[tablolar.length - 1];
      const ustHucre = hucreler[hucreler.length - 1];
      const kendiKapali = /\/\s*$/.test(nit);
      if (ad === 'tbl') {
        if (kapanis) tablolar.pop();
        else if (!kendiKapali) tablolar.push({ izgara: [], sutun: 0 });
      } else if (ad === 'tr') {
        if (!kapanis && ustTablo) ustTablo.sutun = 0;
      } else if (ad === 'tc') {
        if (kapanis) { const h = hucreler.pop(); if (h) h.tablo.sutun += h.yayilim; }
        else if (!kendiKapali && ustTablo) hucreler.push({ tablo: ustTablo, bas: ustTablo.sutun, yayilim: 1, gen: 0 });
      } else if (kapanis) {
        continue;
      } else if (ad === 'gridCol') {
        if (ustTablo) ustTablo.izgara.push(Math.max(0, Number(nitelik(nit, 'w')) || 0));
      } else if (ad === 'gridSpan') {
        if (ustHucre) ustHucre.yayilim = Math.max(1, Number(nitelik(nit, 'val')) || 1);
      } else if (ad === 'tcW') {
        const tip = nitelik(nit, 'type');
        const w = Number(nitelik(nit, 'w'));
        if (ustHucre && w > 0 && (!tip || tip === 'dxa')) ustHucre.gen = w;
      }
    }
    const h = hucreler[hucreler.length - 1];
    let hucre = null;
    if (h && h.tablo === tablolar[tablolar.length - 1]) {
      const izgara = h.tablo.izgara.slice(h.bas, h.bas + h.yayilim).reduce((a, b) => a + b, 0);
      const g = h.gen || (izgara >= ANLAMLI_IZGARA ? izgara : 0);
      hucre = g > 0
        ? { genislik: Math.max(600, g - HUCRE_PAYI) }
        : { pay: Math.min(1, h.yayilim / Math.max(1, h.tablo.izgara.length)) };
    }
    cikti += xml.slice(son, i) + uret(i, hucre);
    son = i + yerTutucu.length;
  }
  return cikti + xml.slice(son);
}

// Kök öğenin sonuna içerik ekler; kök kendiliğinden kapanan biçimdeyse (<Relationships …/>,
// docx kitaplığının boş üst bilgi ilişkileri böyledir) açılıp kapanan biçime genişletilir.
function kokeEkle(xml, kok, icerik) {
  const kapanis = xml.lastIndexOf(`</${kok}>`);
  if (kapanis >= 0) return xml.slice(0, kapanis) + icerik + xml.slice(kapanis);
  const m = new RegExp(`<${kok}\\b([^>]*?)\\s*/>`).exec(xml);
  if (m) return `${xml.slice(0, m.index)}<${kok}${m[1]}>${icerik}</${kok}>${xml.slice(m.index + m[0].length)}`;
  return null;
}

// Yeni görsellerin numaraları: hiçbir uzantıdaki tkfotoN medyasıyla ve hiçbir .rels'teki
// rIdTkFotoN kimliğiyle çakışmaz (fotoğraflı bir çıktı yeniden şablon yapılmış olabilir).
function fotoNumaralari(zip, adet) {
  const dolu = new Set();
  for (const ad of Object.keys(zip.files)) {
    if (zip.files[ad].dir) continue;
    const m = ad.match(/^word\/media\/tkfoto(\d+)\./i);
    if (m) dolu.add(Number(m[1]));
    if (/\.rels$/i.test(ad)) {
      for (const r of zip.file(ad).asText().matchAll(/\bId\s*=\s*["']rIdTkFoto(\d+)["']/g)) dolu.add(Number(r[1]));
    }
  }
  const out = [];
  for (let n = 1; out.length < adet; n++) if (!dolu.has(n)) out.push(n);
  return out;
}

function fotograflariYerlestir(zip, parcalar, foto, yerTutucu) {
  const numaralar = fotoNumaralari(zip, foto.fotolar.length);
  const medyaAdlari = foto.fotolar.map((f, i) => `word/media/tkfoto${numaralar[i]}.${f.tur}`);
  const rIdler = numaralar.map((n) => `rIdTkFoto${n}`);

  // Çizim kimlikleri (docPr) belgedeki en büyüğün üstünden sürer
  let kimlik = 0;
  const metinler = new Map();
  for (const ad of parcalar) {
    const f = zip.file(ad);
    if (!f) continue;
    const xml = f.asText();
    metinler.set(ad, xml);
    for (const m of xml.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)) kimlik = Math.max(kimlik, Number(m[1]));
  }
  const yeniKimlik = () => ++kimlik;
  const belge = metinler.get('word/document.xml') || '';

  const kullanan = [];
  for (const [ad, xml] of metinler) {
    if (!xml.includes(yerTutucu)) continue;
    const govdeMi = ad === 'word/document.xml';
    const yeni = yerTutuculariDegistir(xml, yerTutucu, (konum, hucre) => {
      const sayfa = govdeMi ? yaziGenisligi(xml, konum) : yaziGenisligi(belge);
      let gen = sayfa;
      if (hucre && hucre.genislik) gen = Math.min(hucre.genislik, sayfa);
      else if (hucre && hucre.pay) gen = Math.max(600, Math.floor(sayfa * hucre.pay) - HUCRE_PAYI);
      return fotoTablosu(foto.fotolar, rIdler, gen, yeniKimlik);
    });
    zip.file(ad, yeni);
    kullanan.push(ad);
  }
  if (!kullanan.length) return;

  foto.fotolar.forEach((f, i) => zip.file(medyaAdlari[i], f.buf));

  const turDosyasi = zip.file('[Content_Types].xml');
  if (turDosyasi) {
    const once = turDosyasi.asText();
    let turler = once;
    for (const tur of new Set(foto.fotolar.map((f) => f.tur))) {
      if (new RegExp(`<Default\\b[^>]*\\bExtension="${tur}"`, 'i').test(turler)) continue;
      turler = kokeEkle(turler, 'Types', `<Default Extension="${tur}" ContentType="${MIME[tur]}"/>`) || turler;
    }
    if (turler !== once) zip.file('[Content_Types].xml', turler);
  }

  // Görsellerin ilişkileri, onları kullanan her parçanın kendi .rels'ine (gövde, üst/alt bilgi…)
  for (const ad of kullanan) {
    const klasor = path.posix.dirname(ad);
    const relsAd = `${klasor}/_rels/${path.posix.basename(ad)}.rels`;
    const ekler = rIdler.map((r, i) => `<Relationship Id="${r}" Type="${NS.resim}" Target="${path.posix.relative(klasor, medyaAdlari[i])}"/>`).join('');
    const mevcut = zip.file(relsAd);
    if (!mevcut) {
      zip.file(relsAd, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS.rel}">${ekler}</Relationships>`);
      continue;
    }
    // Tanınmayan biçimdeki bir ilişki dosyası ezilmez: içindeki diğer ilişkiler (biçemler,
    // üst bilgiler…) kaybolursa belge tümden bozulurdu.
    const yeni = kokeEkle(mevcut.asText(), 'Relationships', ekler);
    if (yeni) zip.file(relsAd, yeni);
  }
}

// ---------------------------------------------------------------------------
// Konsol susturma: xmldom bozuk XML'i düzeltmeye çalışırken içerikten alıntıyla console.error'a
// yazar (öznitelik değeri, varlık adı). Bu çağrı eşzamanlıdır; süresince başka kod çalışmaz,
// bu yüzden konsolu geçici olarak değiştirmek güvenlidir. Yakalanan xmldom iletisi paketin
// bozuk olduğunu gösterir: Word de böyle bir dosyayı açmaz, şablon reddedilir.
// ---------------------------------------------------------------------------
const KONSOL = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
function sessiz(fn) {
  const asil = KONSOL.map((ad) => console[ad]);
  let xmlBozuk = false;
  for (const ad of KONSOL) {
    console[ad] = (ilk) => { if (typeof ilk === 'string' && ilk.startsWith('[xmldom')) xmlBozuk = true; };
  }
  let sonuc, hata, hatali = false;
  try {
    sonuc = fn();
  } catch (e) {
    hata = e;
    hatali = true;
  } finally {
    KONSOL.forEach((ad, i) => { console[ad] = asil[i]; });
  }
  if (xmlBozuk) throw new SablonHatasi(BOZUK_XML);
  if (hatali) throw hata;
  return sonuc;
}

// ---------------------------------------------------------------------------
// Doldurma
// ---------------------------------------------------------------------------
/**
 * @param {Buffer} sablonBuf  kullanıcının .docx şablonu
 * @param {object} veri       şablon veri modeli (bkz. ETIKET_GRUPLARI)
 * @returns {{ buffer: Buffer, uyarilar: string[], bilinmeyen: {etiket: string, oneri?: string, neden?: string}[] }}
 */
export function sablonDoldur(sablonBuf, veri) {
  if (!veri || typeof veri !== 'object' || Array.isArray(veri)) throw new SablonHatasi('Şablon verisi okunamadı.');
  const zip = zipAc(sablonBuf);
  return sessiz(() => doldur(zip, veri));
}

function doldur(zip, veri) {
  const baglam = {
    is: 0, bayt: 0, asildi: false, maksRpr: 0, fotoMaliyeti: 0,
    grupEtiketleri: new Set(),
    fotografXml: () => '<w:p/>',
  };
  let doc;
  try {
    doc = new Docxtemplater(zip, {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: { start: '{{', end: '}}' },
      parser: ayristiriciKur(baglam),
      nullGetter: () => '',
      errorLogging: false,           // varsayılan: hata JSON'unu (şablon metniyle) konsola basar
      warnFn: () => {},
      stripInvalidXMLChars: true,
      syntax: { changeDelimiterPrefix: null },
    });
  } catch (e) {
    throw hataCevir(e);
  }

  const tarama = sablonuTara(doc);
  baglam.maksRpr = tarama.maksRpr;

  // Fotoğraflar yalnızca şablon onlara değiniyorsa çözülür ({{@fotograflar}}, {{#fotograflar}},
  // {{#fotografVar}}); base64 verisi şablon metnine hiçbir yoldan düşmez, döngü yalnızca başlık görür.
  const foto = tarama.foto ? fotograflariHazirla(veri.fotograflar) : { fotolar: [], bicimDisi: 0, buyuk: 0, fazla: 0 };
  let yerTutucu = null;
  if (foto.fotolar.length) {
    yerTutucu = `<w:p><w:r><w:t>TKFOTO-${crypto.randomBytes(8).toString('hex')}</w:t></w:r></w:p>`;
    baglam.fotoMaliyeti = fotoTablosuTahmini(foto.fotolar);
    baglam.fotografXml = () => yerTutucu;
  }
  const kapsam = {
    ...veri,
    ...turetilenKosullar(veri),
    sablonNotu: false,               // açıklama blokları hiçbir veriyle rapora girmez
    fotograflar: foto.fotolar.map((f) => ({ baslik: f.baslik })),
    fotografVar: foto.fotolar.length > 0,
  };

  try {
    doc.render(kapsam);
  } catch (e) {
    if (!baglam.asildi) throw hataCevir(e);
  }
  if (baglam.asildi) throw new SablonHatasi(BUTCE_ILETISI, { durum: 413 });

  const cikti = doc.getZip();
  if (yerTutucu) fotograflariYerlestir(cikti, Object.keys(doc.compiled || {}), foto, yerTutucu);

  const uyarilar = [];
  if (!tarama.etiketSayisi) uyarilar.push('Şablonda hiç {{…}} etiketi bulunamadı; belge değiştirilmeden döndü.');
  if (tarama.foto) {
    if (foto.bicimDisi) uyarilar.push(`${foto.bicimDisi} fotoğraf okunamadığı ya da desteklenmeyen biçimde olduğu için eklenmedi (JPEG ve PNG desteklenir).`);
    if (foto.buyuk) uyarilar.push(`${foto.buyuk} fotoğraf ${AZAMI_FOTO_BAYT / 1048576} MB’tan büyük olduğu için eklenmedi.`);
    if (foto.fazla) uyarilar.push(`Rapora en çok ${AZAMI_FOTO} fotoğraf eklenebilir; ${foto.fazla} fotoğraf eklenmedi.`);
  }
  for (const g of [...baglam.grupEtiketleri].slice(0, 10)) {
    uyarilar.push(`${kisalt(g, 100)} bir grup adı; içindeki alanı yazın (ör. {{tapu.ada}}) ya da {{#…}} bloğu olarak kullanın.`);
  }
  const bilinmeyen = [...tarama.bilinmeyen.values()].map(({ etiket, oneri, neden }) => ({
    etiket: kisalt(etiket, 100),
    ...(oneri && etiket.length <= 100 ? { oneri } : {}),
    ...(neden ? { neden } : {}),
  }));

  return {
    buffer: cikti.generate({ type: 'nodebuffer', compression: 'DEFLATE' }),
    uyarilar: uyarilar.slice(0, 20),
    bilinmeyen,
  };
}

/**
 * Motorun veriden kendisi türettiği koşullar. Arayüzün modeli (public/js/sablon.js) göndermese de
 * (eski arayüz sürümü, başka istemci) doğru olsunlar diye doldurmadan hemen önce kurulur.
 */
export function turetilenKosullar(veri) {
  const maddeler = veri && veri.kutukOzeti && veri.kutukOzeti.maddeler;
  return { maddeVar: Array.isArray(maddeler) && maddeler.length > 0 };
}

// Örnek şablon (src/sablon-ornek.js): "docx" kitaplığı yalnızca istendiğinde yüklenir
export async function ornekSablon() {
  const { ornekSablonUret } = await import('./sablon-ornek.js');
  return ornekSablonUret();
}
