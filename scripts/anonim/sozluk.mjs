/**
 * Anonimleştiricinin sözlüğü: tablo başlıkları, etiketler, korunacak terimler.
 *
 * Buradaki listeler "neyin kişisel veri OLMADIĞINI" söyler. Bir kelime bu
 * listelerde yoksa ve kişi/yer sütununda geçiyorsa takma adla değiştirilir.
 * Yeni bir belge biçiminde sızıntı denetimi bir terimi yanlışlıkla yakalarsa
 * (ör. yeni bir hukuki biçim eki) buraya eklemek yeterlidir.
 */

// Türkçe büyük/küçük harf (İ/ı) doğru dönüşsün diye yerel ayarla
export const ust = (s) => String(s).toLocaleUpperCase('tr-TR');
export const alt = (s) => String(s).toLocaleLowerCase('tr-TR');

// Tablo başlık hücresi -> sütun sınıfı. Hücre metninin BAŞI eşleşir
// (çok satırlı başlıklar birleştirilmiş hâliyle gelir: "Tesis Kurum Tarih- Yevmiye").
//   KISI     : kişi/şirket adı, SN, VKN/TCKN (malik, lehtar, alacaklı, borçlu)
//   NO       : kimliği belirten numara (sistem no, el birliği no, başvuru no)
//   TESCIL   : "Kurum - tarih saat - yevmiye" ya da "sebep tarih yevmiye" hücresi
//   YEVMIYE  : yalnızca yevmiye numarası (banka raporu)
//   TASINMAZ : ipoteğin konulduğu taşınmazın tarifi (mahalle, ada, parsel)
//   ACIKLAMA : serbest metin (haciz yazısı vb.)
//   KORU     : tarih, tutar, pay, tür — olduğu gibi kalır
export const BASLIKLAR = [
  // UYAP icra sorgusu, TOKİ ve VGM kurum raporlarının sütunları (genel
  // kalıplardan ÖNCE: "Edinme Tarihi" TESCIL değil, "Tesis Sebebi" TESCIL)
  [/^Sıra$/, 'KORU'],
  [/^Bölüm$/, 'KORU'],
  [/^Lehtar/, 'KISI'],
  [/^Tesis Sebebi/, 'TESCIL'],
  [/^Tesis Tar-Yev/, 'TESCIL'],
  [/^Tesis tarih\s*-\s*Yevmiye/, 'TESCIL'],
  [/^Tarih Yevm/, 'TESCIL'],
  [/^His\. Pay/, 'KORU'],
  // Word tablosunda iki satırlı başlık iki hücreye bölünür ("TC Kimlik/Vergi" + "No"):
  // ilk satır da tanınmalı
  [/^Hisse(?: (?:Tipi?|Oranı))?$/, 'KORU'],
  [/^Hisse Id$/, 'NO'],
  [/^Hisse Bilgisi$/, 'KISI'],
  [/^İştirak No$/, 'NO'],
  [/^Durumu?$/, 'KORU'],
  [/^(?:Kredi Tipi|Rehin Tipi|SDF Hakkı|Der\. \/ Sıra|Türü|Adet|Değeri|Miktar)$/, 'KORU'],
  [/^Şartlar$/, 'ACIKLAMA'],
  [/^Cümle$/, 'ACIKLAMA'],
  [/^Ad$/, 'KISI'],
  [/^Adı\/Soyadı\/Ünvan/, 'KISI'],
  [/^TC Kimlik\/Vergi/, 'NO'],
  [/^Ana Adı/, 'KISI'],
  [/^Arsa Payı Hisse/, 'KORU'],
  [/^Edinme (?:Şekli|Tarihi)$/, 'KORU'],
  [/^Yevmiye No$/, 'YEVMIYE'],
  [/^Yevmiye Tarihi$/, 'KORU'],
  [/^İşlem(?: (?:Türü|Tarihi))?$/, 'KORU'],
  [/^Ş\/B\/İ/, 'KORU'],
  [/^Açıklama/, 'ACIKLAMA'],
  [/^Kısıtlı Malik/, 'KISI'],
  [/^Malik\s*\/\s*Leh[td]ar/, 'KISI'],
  [/^Malik Borç/, 'KORU'],
  [/^Malik$|^Malik\s/, 'KISI'],
  [/^\(Hisse\) Sistem/, 'NO'],
  [/^Sistem No/, 'NO'], // eklenti tablosu
  [/^Tip$/, 'KORU'],
  [/^Tanım$/, 'ACIKLAMA'],
  [/^El Birliği/, 'NO'],
  [/^Hisse Pay/, 'KORU'],
  [/^Metrekare/, 'KORU'],
  [/^Toplam/, 'KORU'],
  [/^Edinme Sebebi$/, 'KORU'], // banka: sebep ayrı sütun
  [/^Edinme/, 'TESCIL'],
  [/^Terkin/, 'TESCIL'],
  [/^Tesis Kurum/, 'TESCIL'],
  [/^Tesis Tarih\s*-\s*Yev/, 'TESCIL'],
  [/^Tescil Tarih\s*-\s*Yev/, 'TESCIL'],
  [/^Tesis Tarih$|^Tescil Tarih$|^Tarih$|^Tarih \/ Saat/, 'KORU'],
  [/^Yevmiye$/, 'YEVMIYE'],
  [/^Alacaklı/, 'KISI'],
  [/^Borçlu Malik/, 'KISI'],
  [/^Müşterek/, 'KORU'],
  [/^Borç$|^Borç\s/, 'KORU'],
  [/^Faiz/, 'KORU'],
  [/^Derece/, 'KORU'],
  [/^Süre/, 'KORU'],
  [/^Taşınmaz$/, 'TASINMAZ'],
  [/^Raporlayan/, 'KISI'],
  [/^Başvuru No/, 'NO'],
  [/^Makbuz No/, 'NO'],
  [/^Dekont No/, 'KORU'],
];

// Bir başlık hücresi birden çok başlık içerebilir (bazı üreticilerde dikey
// çizgi eksik: "Ş/B/İ" ile "Açıklama" tek hücre). O zaman hücrenin verisi
// daha hassas olan sütunun verisidir: kişi > açıklama.
function tekBaslikSinifi(t) {
  for (const [re, sinif] of BASLIKLAR) if (re.test(t)) return sinif;
  return null;
}

export function baslikSinifi(metin) {
  const t = String(metin || '').replace(/\s+/g, ' ').trim();
  const s = tekBaslikSinifi(t);
  if (!s) return null; // hücre bir başlıkla BAŞLAMIYORSA başlık değildir
  if (s !== 'KISI' && /Malik\s*\/\s*Leh[td]ar|Kısıtlı Malik|Alacaklı|Borçlu Malik/.test(t)) return 'KISI';
  if (s === 'KORU' && /Açıklama/.test(t)) return 'ACIKLAMA';
  return s;
}

// Bölüm ve alt tablo başlıkları (tam satır). Bunlar veri hücresi sayılmaz:
// Web Tapu'da "İpoteğin Konulduğu Hisse Bilgisi" çizgisiz rehin satırının
// içinde durur ve sütunlara dağıtılırsa ad sanılabilirdi.
export const BOLUM_BASLIGI = new RegExp('^(?:' + [
  'TAPU KAYIT BİLGİSİ', 'TAŞINMAZA AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 'MÜLKİYET BİLGİLERİ', 'EKLENTİ BİLGİLERİ',
  'MÜLKİYETE AİT ŞERH BEYAN İRTİFAK BİLGİLERİ', 'MÜLKİYETE AİT REHİN BİLGİLERİ', 'TAŞINMAZA AİT TAPU KAYDI',
  'Ipotek', 'İpotek', 'İpoteğin Konulduğu Hisse Bilgisi', 'Rehine Ait Şerh Beyan Bilgisi', 'Tapu Kaydı \\(.*\\)',
  // UYAP, TOKİ, VGM
  'TAŞINMAZA AİT HİSSELER', 'ŞERH / BEYAN / İRTİFAK BİLGİLERİ', 'İPOTEK BİLGİSİ', 'MUHDESAT / TEFERRUAT / EKLENTİ BİLGİLERİ',
  '(?:HİSSE|ŞERH|BEYAN|İRTİFAK|REHİN) BİLGİSİ(?: --)?', 'Alacaklılar', 'Mülkiyet Bilgileri',
  'Taşınmaz Üzerindeki Şerh/Beyan/İrtifak Bilgileri', 'Muhdesatlar \\(.*\\)', 'TOPLU KONUT İDARESİ BAŞKANLIĞI',
  // UYAP'ın sayım satırları ("Şerh Sayısı :3, …, TOPLAM …: 3"): ayrıştırıcı sayıları okur
  '(?:Şerh|İpotek|Teferruat) Sayısı.*',
].join('|') + ')$', 'u');

// Çizgisiz "Etiket : değer" blokları (UYAP üst bilgi ve tapu kaydı, TOKİ ve VGM
// tapu kaydı): hücre olmadığı için etiket koşusu tanınır, değeri aynı satırda
// sağındaki koşulardır. KORU etiketler değere dokunulmasın ve komşu değerin
// sınırı olsun diye listededir.
//   DOSYA : icra/esas dosya numarası ("2025/677 - Talimat Dosyası": sıra no değişir)
export const CIZGISIZ_ETIKETLER = [
  [/^Dosya No\s*\/\s*Türü$/, 'DOSYA'],
  [/^Sorgulayan Kişi$/, 'NO'],
  [/^(?:Zemin No|Taşınmaz Kimlik No|Sistem No|İştirak No)$/, 'NO'],
  [/^Cilt(?: No)?\s*\/\s*Sayfa(?: No)?$/, 'CILTSAYFA'],
  [/^Ada\s*\/\s*Parsel$/, 'ADAPARSEL'],
  [/^(?:Mahalle(?:\s*\/\s*Köy(?: Adı)?)?|Mevkii)$/, 'YER'],
  [/^Malik$/, 'KISI'],
  [/^(?:Tesis|Terkin) İşl\.\s*\/\s*Tarih\s*\/\s*No$/, 'TESCIL'],
  [/^(?:Kayıt Durumu?|Kayıt|Zemin Tipi|Kurum Adı|İl\s*\/\s*[İi]lçe|Blok\/Kat\/Giriş.*|Arsa Pay.*|Bağ\.Böl\. Nitelik|Ana Taş\. (?:Nitelik|Yüzölçüm)|Yüzölçümü?|Pay\s*\/\s*Payda|Durum|Hisse Tipi|Sorgu Tarihi|Arsa Alanı|Nitelik|Taşınmaz Durumu|Ana Taşınmazın|Bağımsız Bölüm)$/, 'KORU'],
];

export function cizgisizEtiketSinifi(metin) {
  const t = String(metin || '').replace(/\s+/g, ' ').replace(/\s*:\s*$/, '').trim();
  for (const [re, sinif] of CIZGISIZ_ETIKETLER) if (re.test(t)) return sinif;
  return null;
}

// Tapu kaydı tablosu: etiket hücresi -> sağındaki değer hücresinin sınıfı
//   NO   : numara (taşınmaz kimlik / zemin no)
//   YER  : mahalle, mevki (kelimeler takma adla)
//   CILT / SAYFA / ADA / PARSEL / CILTSAYFA / ADAPARSEL : numara(lar)
export const ETIKETLER = [
  [/^Taşınmaz Kimlik No:?$/, 'NO'],
  [/^Zemin No$/, 'NO'],
  // İki nokta isteğe bağlı: VGM ve TOKİ etiketi iki noktasız, değerin önüne yazar
  [/^Mahalle(?:\s*\/\s*Köy(?: Adı)?)?:?$/, 'YER'],
  [/^Mevkii:?$/, 'YER'],
  [/^Cilt\s*\/\s*Sayfa(?: No)?:?$/, 'CILTSAYFA'],
  [/^Ada\s*\/\s*Parsel:?$/, 'ADAPARSEL'],
  [/^Cilt No$/, 'CILT'],
  [/^Ana Taşınmaz Cilt No$/, 'CILT'],
  [/^Sayfa No$/, 'SAYFA'],
  [/^Ada$/, 'ADA'],
  [/^Parsel$/, 'PARSEL'],
];

// Word tablosunda (VGM) iki satırlı sütun başlığının satırları ayrı hücrelere
// düşer: "TC Kimlik/Vergi" + "No", "Ana Adı-" + "Baba Adı". Alt satır başlığın
// devamıdır, veri değil ("Baba" kişi adı sayılıp takma ad alıyordu). Yalnızca
// üst hücreyle birleşik metni bu listedeki TAM başlıklardan biri olan hücre
// başlık sayılır: başlığın önekiyle başlayan bir veri hücresi ("Adı/Soyadı/Ünvan"
// altındaki ad) böylece başlık sanılıp anonimleşmeden kalamaz.
export const baslikAnahtari = (s) => ust(s).replace(/[^\p{L}\p{N}]/gu, '');
export const COK_SATIRLI_BASLIKLAR = new Set([
  'TC Kimlik/Vergi No', 'Ana Adı-Baba Adı', 'Hisse Oranı', 'Arsa Payı Hisse Miktarı', 'Edinme Tarihi', 'Edinme Şekli',
  'Yevmiye No', 'Yevmiye Tarihi', 'İşlem Türü', 'İşlem Tarihi', 'Hisse Pay/Payda', 'Tesis Tarih-Yevmiye',
].map(baslikAnahtari));

export function etiketSinifi(metin) {
  const t = String(metin || '').replace(/\s+/g, ' ').trim();
  for (const [re, sinif] of ETIKETLER) if (re.test(t)) return sinif;
  return null;
}

// Hukuki biçim ve genel terimler: şirket/kurum adlarının içinde korunur.
// Yalnızca hukuki biçim ve kalıp kelimeler: sektör kelimeleri (İNŞAAT, GIDA,
// NAKLİYAT ...) BİLEREK yok — "<marka> İNŞAAT GIDA NAKLİYAT ... LİMİTED ŞİRKETİ"
// gibi bir dizilim ilçe bilgisiyle birlikte ticaret sicilinde aranıp şirketi
// ele verebilir. Belgede kişi bağlamı DIŞINDA da geçen kelimeler (nitelik,
// edinme sebebi ...) zaten korunanlara eklenir.
export const HUKUKI_TERIMLER = new Set([
  'ANONİM', 'ŞİRKETİ', 'ŞİRKET', 'LİMİTED', 'LTD', 'ŞTİ', 'A.Ş', 'T.A.Ş', 'AŞ', 'TAŞ', 'KOLLEKTİF',
  'KOMANDİT', 'KOOPERATİFİ', 'BANKASI', 'BANK', 'KATILIM', 'VE', 'İLE', 'TİC', 'SAN', 'TİCARET', 'SANAYİ',
  'TÜRKİYE', 'T.C', 'TC', 'VKN', 'TCKN', 'YKN', 'KN', 'SN', 'OĞLU', 'KIZI', 'MİRASÇILARI', 'VEKİLİ', 'VASİSİ',
  'GENEL', 'MÜDÜRLÜĞÜ', 'ŞUBESİ', 'MERKEZ',
]);

// Kamu kurumu / dernek / vakıf: bu kelimelerden birini içeren kişi hücresi
// kişisel veri değildir; adı korunur (numaraları yine değiştirilir).
// ("VAKIFLAR" bilerek yok: Türkiye Vakıflar Bankası bir şirkettir; Vakıflar
// Genel Müdürlüğü zaten "MÜDÜRLÜĞÜ" ile yakalanır.)
export const KURUM_ANAHTARLARI = [
  'BELEDİYE', 'HAZİNE', 'MALİYE', 'BAKANLIĞI', 'MÜDÜRLÜĞÜ', 'BAŞKANLIĞI', 'KURUMU', 'İDARESİ', 'DERNEĞİ',
  'VAKFI', 'KADASTRO', 'BİRİMİ', 'ÜNİVERSİTESİ', 'REKTÖRLÜĞÜ', 'VALİLİĞİ', 'KAYMAKAMLIĞI',
  'MUHTARLIĞI', 'CUMHURİYETİ', 'MAHKEMESİ', 'DAİRESİ', 'KOMUTANLIĞI', 'MÜFTÜLÜĞÜ', 'İL ÖZEL',
];
// Kamu kurumlarının kısaltmaları ("Alacaklı : SGK )" haciz alacaklısı): kişisel
// veri değildir, kısaltmanın kendisi bir kişi hücresi ya da bağlamı olsa da kalır.
// Kelime olarak aranır (bir adın içinde geçen harf dizisi kurum yapmaz).
export const KAMU_KISALTMALARI = new Set([
  'SGK', 'SSK', 'TMSF', 'TCDD', 'PTT', 'TRT', 'TOKİ', 'İSKİ', 'ASKİ', 'İZSU', 'BOTAŞ', 'TEDAŞ', 'TMO', 'DSİ', 'KGM',
  'TKGM', 'TCMB', 'GİB', 'SPK', 'BDDK', 'VGM', 'MKE', 'EÜAŞ', 'TEİAŞ', 'İLBANK',
]);
export const kurumMu = (metin) => {
  const t = ust(metin);
  if (KURUM_ANAHTARLARI.some((k) => t.includes(k))) return true;
  // Yalnızca kısaltmadan oluşan ad ("SGK", "SGK )"); kısaltma geçen bir şirket adı kurum değildir
  const kelimeler = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return kelimeler.length > 0 && kelimeler.every((k) => KAMU_KISALTMALARI.has(k));
};

// Serbest metinde "bundan sonra gelen ad kişidir" diyen bağlamlar.
// (/i bayrağı Türkçe ı/İ'yi katlamadığı için büyük harfli biçimler ayrıca yazılı.)
// VGM açıklaması anahtar=değer yazar: "Malik/Lehtar=(SN:…) AD SOYAD"
export const KISI_BAGLAMI = new RegExp(
  '(?:' + ['Alacaklı', 'Alacaklılar', 'Borçlu', 'Borçlular', 'Lehtar', 'Lehdar', 'Davacı', 'Davalı',
    'Mirasçı', 'Mirasçılar', 'Kiracı', 'Vekili', 'Kısıtlı']
    .flatMap((k) => [k, k.toLocaleUpperCase('tr-TR')]).join('|') + ')\\s*[:=]\\s*', 'gu');

// Doğrulama kodu: "... <kod> kodunu Online İşlemler ..."
export const DOGRULAMA = /(\S+)(\s+kodunu\s+Online)/u;

// Takma ad havuzları (aynı uzunlukta ve genişliği yakın olan seçilir, yoksa
// harf/hece üreteci devreye girer). Kişi/şirket adı ile yer adı ayrı havuzdan
// gelir: mahalleye "AHMET", malike "ÇAMLIK" yazılmasın.
export const AD_HAVUZU = [
  'ALİ', 'CAN', 'EDA', 'ECE', 'NUR', 'ONUR', 'SELİN', 'AHMET', 'AYŞE', 'BURAK', 'CEREN', 'DENİZ', 'EMRE',
  'ELİF', 'FATMA', 'GÖKHAN', 'HAKAN', 'İREM', 'KEREM', 'LEYLA', 'MELİS', 'MURAT', 'NAZLI', 'OSMAN', 'ÖZGE',
  'SİNAN', 'TUBA', 'UMUT', 'VOLKAN', 'YASEMİN', 'ZEYNEP', 'KADİR', 'MERVE', 'SEVGİ', 'ERKAN', 'BERNA',
  'HALUK', 'NESRİN', 'TANER', 'GÜLAY', 'METİN', 'SERKAN', 'BAHAR', 'CEMİL', 'DİLEK', 'EBRU', 'FERHAT',
  'GÜLSÜM', 'HÜLYA', 'İLKER', 'KÜBRA', 'LEVENT', 'MUSTAFA', 'NERMİN', 'ORHAN', 'PINAR', 'RECEP', 'SEDA',
  'TURGUT', 'ÜMİT', 'YUSUF', 'ZAFER', 'ABDULLAH', 'BÜŞRA', 'CANSU', 'DOĞAN', 'ESRA', 'FIRAT', 'GİZEM',
  'HASAN', 'İBRAHİM', 'KEMAL', 'MELEK', 'NECATİ', 'OĞUZ', 'RAMAZAN', 'SEMRA', 'TOLGA', 'ŞÜKRÜ', 'HATİCE',
  'SÜLEYMAN', 'GÜLSEREN', 'ABDURRAHMAN', 'MUHAMMED', 'KÜRŞAT', 'EY', 'AS', 'YILMAZ', 'KAYA', 'DEMİR',
  'ŞAHİN', 'ÇELİK', 'YILDIZ', 'YILDIRIM', 'ÖZTÜRK', 'AYDIN', 'ÖZDEMİR', 'ARSLAN', 'KILIÇ', 'ASLAN',
  'ÇETİN', 'KARA', 'KOÇ', 'KURT', 'ÖZKAN', 'ŞİMŞEK', 'POLAT', 'ÖZCAN', 'KORKMAZ', 'ÇAKIR', 'ERDOĞAN',
  'YAVUZ', 'ACAR', 'ŞEN', 'AKTAŞ', 'GÜLER', 'YALÇIN', 'GÜNEŞ', 'BOZKURT', 'BULUT', 'KESKİN', 'ÜNAL',
  'TURAN', 'GÜL', 'ÖZER', 'IŞIK', 'KAPLAN', 'AVCI', 'SARI', 'TAŞ', 'KARATAŞ', 'ERDEM', 'KOÇAK', 'TEKİN',
  'AKIN', 'ALTUN', 'UYSAL', 'DURMAZ', 'SEVİNÇ', 'KARAKAYA', 'KARADENİZ', 'ÇİFTÇİ', 'AKBULUT', 'KAHRAMAN',
  'KARAKUŞ', 'GÜNDOĞDU', 'KARAMAN', 'ÇALIŞKAN', 'DEMİRCİ', 'OKUMUŞ', 'KARABULUT', 'SÖNMEZ', 'AKGÜL',
  'ÖRNEK', 'DENEME', 'MAVİ', 'ÇINAR', 'YAMAÇ', 'KUZEY', 'GÜNEY', 'DORUK', 'ATLAS', 'PUSULA', 'ERGÜN',
  'TOPRAK', 'AKSOY', 'BAYRAK', 'COŞKUN', 'DUMAN', 'EREN', 'GENÇ', 'İNCE', 'KOCA', 'ORAL', 'SAYGIN',
];
export const YER_HAVUZU = [
  'ÇAMLIK', 'YENİKÖY', 'KARAAĞAÇ', 'ÇINARLI', 'DEREBOYU', 'YAZIBAŞI', 'BAĞLARBAŞI', 'ESENTEPE', 'GÜLTEPE',
  'KAVAKLI', 'SÖĞÜTLÜ', 'IHLAMUR', 'PAPATYA', 'MENEKŞE', 'LALEZAR', 'SELVİLİ', 'ÇAYIRLI', 'PINARBAŞI',
  'BAYIRKÖY', 'KÖPRÜBAŞI', 'ÇEŞMELİ', 'ARMUTLU', 'ELMALI', 'KAYABAŞI', 'YAYLA', 'ÇAMLICA', 'BAHÇELİ',
  'DEREKÖY', 'ÇİFTLİK', 'GÜNEŞLİ', 'ÇİÇEKLİ', 'YILDIZTEPE', 'AKPINAR', 'ÇAYBAŞI', 'TEPECİK', 'OVACIK',
  'KIRAZLI', 'DUT', 'ÇAM', 'GÖL', 'SU', 'BAĞ', 'TAŞLI', 'KUMLU', 'İNCİRLİ', 'NARLI', 'ZEYTİNLİ', 'ÜZÜMLÜ',
  'KESTANELİ', 'GÜZELYURT', 'YEŞİLYURT', 'BEŞEVLER', 'YENİDOĞAN', 'SARIKAYA', 'AKTEPE', 'KARATEPE',
];

// Hiç değiştirilmeyecek kısa/genel belirteçler (tek harfler ayrıca korunur)
// (Taşınmaz tarifinde ve irtifak lehtarı olarak yazılan parsel tarifinde
// geçen terimler: "ÖRNEK Mah.si Pafta, 101 Ada, 6 Parsel, Cilt:10 ...")
export const GENEL_KORUNAN = new Set([
  'MAH', 'MAHALLESİ', 'MAHALLE', 'Sİ', 'SI', 'KÖY', 'KÖYÜ', 'MEVKİİ', 'MEVKİ', 'SOK', 'SOKAK', 'CAD', 'CADDESİ',
  'NO', 'NOLU', 'PAFTA', 'ADA', 'PARSEL', 'CİLT', 'SAYFA', 'ANA', 'YÜZÖLÇÜM', 'YÜZÖLÇÜMÜ', 'BLOK', 'KAT',
  'GİRİŞ', 'BAĞ', 'BAĞIMSIZ', 'BÖLÜM', 'AKTİF', 'PASİF', 'TM',
  // "Yönetim Planı" beyanı en sık TAKBİS kaydıdır; bir şirket adında ("… Varlık
  // Yönetim A.Ş.") geçen "Yönetim" eşlenince beyan metni de bozuluyordu
  'YÖNETİM', 'PLANI',
  // Aynı nedenle: "Gayrimenkul Satış Vaadi" şerhi ve "… GAYRİMENKUL SATIŞ İCRA
  // DAİRESİ" kurum adı; bir emlak şirketinin adında eşlenince ikisi de bozuluyordu
  'GAYRİMENKUL', 'GAYRIMENKUL', 'SATIŞ', 'VAADİ',
  ...KAMU_KISALTMALARI,
]);

// Belgelerin sabit metnindeki büyük harfli kelimeler: "gözden geçir"
// listesinde gürültü yapmasın (hassas değil, yalnızca raporlama içindir)
export const BELGE_SOZLUGU = new Set([
  'BU', 'BELGE', 'TOPLAM', 'SAYFADAN', 'OLUŞMAKTADIR', 'BİLGİ', 'AMAÇLIDIR', 'TAPU', 'KAYIT', 'KAYDI',
  'BİLGİSİ', 'BİLGİLERİ', 'TAŞINMAZA', 'TAŞINMAZ', 'AİT', 'ŞERH', 'BEYAN', 'İRTİFAK', 'MÜLKİYET', 'MÜLKİYETE',
  'REHİN', 'ŞBİ', 'İPOTEK', 'TL', 'İİK', 'ESAS', 'İCRA', 'DAİRESİ', 'MÜDÜRLÜĞÜ', 'MAHKEMESİ', 'ASLİYE',
  'HUKUK', 'TİCARET', 'SULH', 'GAYRİMENKUL', 'SATIŞ', 'HACİZ', 'İHTİYATİ', 'İCRAİ', 'KAMU', 'HACZİ',
  'VERGİ', 'KONKORDATO', 'TEDBİR', 'FAİZSİZ', 'DAİRE', 'ARSA', 'KONUT', 'MESKEN', 'DÜKKAN', 'İŞYERİ',
  'APARTMAN', 'BETONARME', 'KATLI', 'ARSASI', 'BAHÇELİ', 'KARGİR', 'AHŞAP', 'TARLA', 'BAĞ', 'BAHÇE',
]);
