// İmar durumu bölümü (yol haritası 6)
//
// Her taşınmaz için yapılandırılmış "İmar Durumu" formu, resmî kaynaklara derin bağlantılar ve
// taşınmaz Ankara'daysa Ankara Büyükşehir Belediyesi'nin herkese açık ArcGIS plan servisinden,
// desteklenen ilçelerde (BELEDIYE_SERVIS) belediyenin herkese açık e-İmar sayfasından ÖNERİ doldurma.
// Otomatik gelen her değer kaynak rozetiyle görünür; uzman düzeltir ve onaylar.
//
// Veri item.ekler.imar altında yalnız bu cihazın tarayıcısında saklanır (TakbisEk.veriYaz).
// Sunucuya yalnız Word raporu üretilirken rapor verisi olarak gider (src/rapor-ekleri/imar.js)
// ve orada saklanmaz. Ankara servisine yalnız parselin sınır koordinatları gönderilir. Belediye e-İmar
// sayfaları tarayıcıya kapalı olduğu için sunucumuz aracılığıyla (/api/imar-belediye) sorulur: belediyeye
// yalnız ada ve parsel gider, yanıt sunucuda saklanmaz.
//
// Dosyanın üst yarısı DOM'a dokunmayan saf işlevlerdir: test/imar.test.js bu dosyayı node:vm ile
// yükleyip window.TakbisImar.saf üzerinden sınar. Kod listeleri MPYY (Mekânsal Planlar Yapım
// Yönetmeliği) sınıflamasından uyarlanmış kendi ifademizdir.
(function () {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;

  // ===========================================================================
  // Sabitler
  // ===========================================================================
  const BOS_METIN = 'planda belirtilmemiş / plan notuna bakınız';
  const BOS_KUNYE = 'belirtilmemiş';
  const UYARI = 'Bu bilgiler bilgi amaçlıdır; resmî imar durumu belgesi ilgili belediyeden alınmalıdır.';
  const ZAMAN_ASIMI = 8000;          // tek ağ isteğinin üst sınırı (ms)
  // Kısıt sayımları arka planda sürer; bazı katmanlar ~5 sn yanıt verdiği için aynı üst sınır
  // kullanılır ve düşen katmanlar bir kez daha sorulur (bkz. kisitlariSorgula)
  const KISIT_ZAMAN = 8000;
  const KISIT_ISCI = 6;              // aynı anda en çok bu kadar sayım isteği
  const SOZLUK_OMRU = 24 * 3600e3;   // ABB kod→ad sözlüğü 24 saat önbellekte
  const TKGM_BEKLEME = 10 * 60e3;    // TKGM hata verdiyse (günlük sınır) bu süre yeniden sorulmaz
  const PAY_ESIGI = 0.01;            // parsele %1'den az giren plan adası sınır kırıntısıdır
  const LS_SOZLUK = 'takbis_imar_abb_sozluk_v1';
  const LS_TKGM = 'takbis_imar_tkgm_v1';
  const ABB = 'https://baskentcbs.ankara.bel.tr/server/rest/services/plan/';
  const TKGM_KOORDINAT = 'https://cbsapi.tkgm.gov.tr/megsiswebapi.v3.1/api/parsel/';
  const EPLAN = 'https://e-plan.gov.tr/e-plan/html/';
  const EPLAN_SORGU = 'https://e-plan.gov.tr/imar';   // il, ilçe, mahalle, ada ve parselle sorgu
  const PARSEL_SORGU = 'https://parselsorgu.tkgm.gov.tr/';
  const EDEVLET = 'https://www.turkiye.gov.tr/';

  // Otomatik kaynaklar. Alan rozetleri, öneri kutusu, farklar ve rapordaki kaynak satırı adı buradan alır.
  // 'belediye' birden çok belediyeye ortaktır: hangisi olduğu kayıttaki oneriKaynakAd'dadır.
  const OTO_KAYNAK = {
    'ankara-abb': { ad: 'Ankara Büyükşehir Belediyesi CBS plan servisi', uzun: 'Ankara Büyükşehir Belediyesi plan servisi', uzundan: 'Ankara Büyükşehir Belediyesi plan servisinden', kisa: 'Ankara BB', rozet: 'ABB', kisit: 'Ankara BB kısıt katmanları' },
    belge: { ad: 'Belediyenin imar durumu çıktısı', uzun: 'Belediyenin imar durumu çıktısı', uzundan: 'Belediyenin imar durumu çıktısından', kisa: 'Belediye çıktısı', rozet: 'Belge', kisit: 'Belgedeki kısıtlar' },
    belediye: { ad: 'Belediye e-İmar sayfası', uzun: 'Belediye e-İmar sayfası', uzundan: 'Belediye e-İmar sayfasından', kisa: 'Belediye', rozet: 'Belediye', kisit: 'Belediyenin uyarıları' },
  };
  const tkgmAcik = () => !!(W.TakbisKonum && W.TakbisKonum.TKGM_ACIK);   // kapalıyken TKGM'ye istek gitmez (js/konum.js)
  const otoMu = (k) => Object.prototype.hasOwnProperty.call(OTO_KAYNAK, k);
  function oneriKaynagi(v) {
    const t = OTO_KAYNAK[v && otoMu(v.oneriKaynak) ? v.oneriKaynak : 'ankara-abb'];
    if (!v || !v.oneriKaynakAd || t === OTO_KAYNAK['ankara-abb']) return t;
    if (v.oneriKaynak === 'belge') { const ad = `${v.oneriKaynakAd} imar durumu çıktısı`; return { ...t, ad, uzun: ad, uzundan: ad + 'ndan', kisa: v.oneriKaynakAd }; }
    return { ...t, ad: `${v.oneriKaynakAd} sayfası`, uzun: `${v.oneriKaynakAd} sayfası`, uzundan: `${v.oneriKaynakAd} sayfasından`, kisa: v.oneriKaynakAd };
  }
  // Sunucunun e-İmar sayfasını okuyabildiği belediyeler (src/imar-belediye.js ile aynı; testi var)
  const BELEDIYE_SERVIS = {
    'BURSA/INEGOL': 'İnegöl Belediyesi', 'BURSA/IZNIK': 'İznik Belediyesi', 'ISTANBUL/ESENYURT': 'Esenyurt Belediyesi',
    'IZMIR/KINIK': 'Kınık Belediyesi', 'KOCAELI/DERINCE': 'Derince Belediyesi',
  };

  // ABB katmanları ve istenecek alanların BEYAZ LİSTESİ. Bu katmanlarda personel adı-soyadı ve iç
  // ağ adresi gibi alanlar da var; outFields hiçbir koşulda '*' olmaz (bkz. abbSorguGovdesi).
  const NIP5_SERVIS = 'NIP5000Etkin_Goruntuleme/MapServer';
  const SINIR_UIP = 'pin,ad,planno,onaytarihi,etkinmi,mahkemedurumu,buyuksehirmecliskarartarihi,buyuksehirmecliskararsayi,ilcemecliskarartarihi,ilcemecliskararsayi';
  const SINIR_NIP = 'pin,ad,planno,onaytarihi,etkinmi,mahkemedurumu,buyuksehirmecliskarartarihi,buyuksehirmecliskararsayi,ilcemecliskarartarihi';
  const MAHKEME_ALAN = 'pin,ad,mahkemedurumu,mahkemetarihi,etkinmi';
  const KATMAN = {
    uipAda: { yol: 'UIP_Goruntuleme/MapServer/19', alanlar: 'kullanim,altkullanim,yapiduzeni,taks,kaks,emsal,katadedi,maksbinayukseklik,hmax,onbahcemesafesi,yanbahcemesafesi,arkabahcemesafesi,plannotuadi,etkinmi,baslangictarihi' },
    nip5Ada: { yol: NIP5_SERVIS + '/54', alanlar: 'kullanim,altkullanim,yogunluk,plannotuadi,etkinmi,baslangictarihi' },
    nip25Ada: { yol: 'NIP25000Etkin/MapServer/4', alanlar: 'kullanim,altkullanim,yogunluk,plannotuadi,etkinmi,baslangictarihi' },
    uipSinir: { yol: 'sinirSorgula_Goruntuleme/MapServer/2', alanlar: SINIR_UIP },
    nip5Sinir: { yol: 'sinirSorgula_Goruntuleme/MapServer/3', alanlar: SINIR_NIP },
    nip25Sinir: { yol: 'sinirSorgula_Goruntuleme/MapServer/4', alanlar: SINIR_NIP },
    uipMahkeme: { yol: 'mahkemeDurumu/MapServer/0', alanlar: MAHKEME_ALAN },
    nipMahkeme: { yol: 'mahkemeDurumu/MapServer/1', alanlar: MAHKEME_ALAN },
    uipYasak: { yol: 'UIP_Goruntuleme/MapServer/9', ad: 'Yapı yasaklı alan (UİP)' },
  };
  // CBSİMAR ile aynı kademe: önce uygulama planı adası, yoksa 1/5000, o da yoksa 1/25000 nazım plan.
  // sapma: dönen geometrinin sadeleştirme payı (derece; ~0,2 m ve ~1 m) — yalnız pay hesabı için.
  const KADEME = [
    { ad: 'uip', tur: 'UİP', olcek: '1/1000', ada: KATMAN.uipAda, sinir: KATMAN.uipSinir, mahkeme: KATMAN.uipMahkeme, sozluk: 'uip', sapma: '0.000002' },
    { ad: 'nip5', tur: 'NİP', olcek: '1/5000', ada: KATMAN.nip5Ada, sinir: KATMAN.nip5Sinir, mahkeme: KATMAN.nipMahkeme, sozluk: 'nip5', sapma: '0.00001' },
    { ad: 'nip25', tur: 'NİP', olcek: '1/25000', ada: KATMAN.nip25Ada, sinir: KATMAN.nip25Sinir, mahkeme: KATMAN.nipMahkeme, sozluk: 'nip25', sapma: '0.00001' },
  ];
  // Meta veri alınamazsa kullanılan asgari çeviriler (ABB kod listelerinden)
  const NIZAM_YEDEK = { 702010101: 'Ayrık', 702010102: 'Blok', 702010103: 'Bitişik', 702010104: 'Serbest', 702010107: 'İkiz', 702010114: 'Avlu', 702010115: 'Ayrık-İkiz' };
  const MAHKEME_YEDEK = { 10: 'İptal', 11: 'Yürütmeyi durdurma', 12: 'Kısmi iptal', 13: 'Yürürlükte', 14: 'Mahkeme kararı var' };
  // Birden çok mahkeme kaydı varsa en ağır olanı gösterilir
  const MAHKEME_AGIRLIK = { 10: 5, 11: 4, 12: 3, 14: 2, 13: 1 };
  // NİP 1/5000 kısıt katmanlarından sorulanlar: ad eşleşmesiyle seçilir (numara değişse de bulunur),
  // önem sırasıyla dizilir. "Jeolojik açıdan uygun alan" gibi olumlu katmanlar kısıt değildir.
  const KISIT_ONCELIK = [/YAPI YASA/, /AFET/, /TASKIN/, /ONLEMLI/, /JEOLOJIK/, /JEOTEKNIK/, /KORUMA KUSA|KORUMA BANDI/, /HAVAALANI HAVA|MANIA/, /MADEN/];
  const KISIT_DISI = /UYGUN|SEMBOL/;

  // --- Kod listeleri (MPYY'den uyarlanmış, kendi ifademizle) ---
  // [kod, seçim etiketi (dar ekranda kesilse de kod okunur), rapordaki ad]
  const PLAN_TURLERI = [
    ['UİP', 'UİP — uygulama imar planı', 'Uygulama imar planı (UİP)'],
    ['NİP', 'NİP — nazım imar planı', 'Nazım imar planı (NİP)'],
    ['ÇDP', 'ÇDP — çevre düzeni planı', 'Çevre düzeni planı (ÇDP)'],
    ['KAİP', 'KAİP — koruma amaçlı imar planı', 'Koruma amaçlı imar planı (KAİP)'],
    ['Mevzi', 'Mevzi imar planı', 'Mevzi imar planı'],
    ['Islah', 'Islah imar planı', 'Islah imar planı'],
  ];
  const OLCEKLER = ['1/500', '1/1000', '1/2000', '1/5000', '1/25000', '1/50000', '1/100000'];
  const NIZAMLAR = ['Ayrık', 'Bitişik', 'Blok', 'İkiz', 'Serbest', 'Ayrık-İkiz', 'Avlu'];
  const FONKSIYONLAR = ['Konut', 'Ticaret', 'Ticaret + Konut', 'Kentsel çalışma', 'Sanayi / depolama', 'Turizm',
    'Sosyal altyapı', 'Açık ve yeşil alan', 'Teknik altyapı', 'Ulaşım', 'Tarım / doğal alan', 'Özel proje / karma kullanım'];
  const ALT_ONERI = {
    'Konut': ['Yerleşik konut alanı', 'Gelişme konut alanı', 'Kentsel dönüşüm / yenileme alanı', 'Düşük yoğunluklu konut alanı'],
    'Ticaret': ['Ticaret alanı', 'Merkezi iş alanı (MİA)', 'Toptan ticaret alanı', 'Pazar alanı'],
    'Ticaret + Konut': ['Ticaret-konut alanı', 'Zemin kat ticaret, üst katlar konut'],
    'Kentsel çalışma': ['Konut dışı kentsel çalışma alanı', 'İdari hizmet alanı', 'Belediye hizmet alanı', 'Resmî kurum alanı', 'Akaryakıt ve servis istasyonu alanı'],
    'Sanayi / depolama': ['Sanayi alanı', 'Küçük sanayi alanı', 'Depolama alanı', 'Lojistik tesis alanı', 'Organize sanayi bölgesi'],
    'Turizm': ['Turizm tesis alanı', 'Otel alanı', 'Günübirlik tesis alanı', 'Ticaret-turizm alanı'],
    'Sosyal altyapı': ['Eğitim tesis alanı', 'Sağlık tesis alanı', 'Sosyal tesis alanı', 'Kültürel tesis alanı', 'İbadet alanı', 'Spor tesis alanı', 'Kreş / gündüz bakımevi'],
    'Açık ve yeşil alan': ['Park', 'Çocuk bahçesi / oyun alanı', 'Rekreasyon alanı', 'Meydan', 'Ağaçlandırılacak alan', 'Mezarlık alanı'],
    'Teknik altyapı': ['Teknik altyapı alanı', 'Trafo alanı', 'Su deposu / arıtma alanı', 'Enerji üretim alanı'],
    'Ulaşım': ['Taşıt yolu', 'Yaya yolu', 'Otopark alanı', 'Terminal alanı', 'Raylı sistem istasyonu'],
    'Tarım / doğal alan': ['Tarım alanı', 'Orman alanı', 'Mera alanı', 'Doğal karakteri korunacak alan', 'Bağ-bahçe alanı'],
    'Özel proje / karma kullanım': ['Özel proje alanı', 'Karma kullanım alanı'],
  };
  // MPYY "değer tipi" karşılıkları: sayısal alan bir sayı, "Serbest" ya da "Geçerli değil" olabilir
  const DEGER_ONERI = ['Serbest', 'Geçerli değil', 'Plan notuna bakınız'];
  const KISIT_ONERI = [
    'Sit alanı / tescilli yapı', 'Koruma kuşağı', 'Afete maruz bölge', 'Önlemli alan (jeolojik)',
    'Taşkın alanı / dere koruma bandı', 'Yapı yasaklı alan', 'Kıyı kenar çizgisi', 'Askerî yasak / güvenlik bölgesi',
    'Özel çevre koruma bölgesi', 'Havaalanı mania sınırı', 'Kamulaştırma / terk alanı (yol, yeşil alan)',
  ];

  // --- Belediye kataloğu (araştırmada açılıp doğrulanan adresler; statik) ---
  // Anahtar ASCII'ye katlanmış il adıdır (TAKBİS "İZMİR", TKGM "Izmir" yazabilir).
  const BELEDIYE_IL = {
    ANKARA: [{ ad: 'Ankara BB CBS İmar', url: 'https://eimar.ankara.bel.tr/', not: 'Ankara Büyükşehir Belediyesi’nin parsel bazlı imar sorgusu.' }],
    ISTANBUL: [
      { ad: 'İBB Şehir Haritası', url: 'https://sehirharitasi.ibb.gov.tr/', not: 'İBB adresleri yalnızca Türkiye’deki bağlantılardan açılır.' },
      { ad: 'İBB askıdaki planlar', url: 'https://planaski.ibb.gov.tr/' },
    ],
    IZMIR: [{ ad: 'İzmir BB Kent Rehberi', url: 'https://kentrehberi.izmir.bel.tr/izmirkentrehberi', not: 'Haritada parseli seçip “Plan Karar Sorgulama” ile imar özetini görün.' }],
    ANTALYA: [{ ad: 'Antalya BB Kent Bilgi Sistemi', url: 'https://kbs.antalya.bel.tr/', not: 'Açılan sayfadan “E-İmar” bölümüne geçin.' }],
    KAYSERI: [{ ad: 'Kayseri BB Kent Rehberi', url: 'https://cbs.kayseri.bel.tr/Kayseri-Kent-Rehberi' }],
  };
  // İlçe belediyeleri: 'İL/İLÇE' → [ad, adres, tarif]. Netcad e-imar kullanan belediyelerin koşulları
  // ("adresine sadece www.….bel.tr sayfası üzerinden bağlanılabilir") doğrudan bağlantıya izin vermiyor;
  // bu yüzden belediyenin ana sayfası açılır ve düğmenin adı söylenir. Adresler 2027-01-01'de açıldı.
  // Bursa BB Kent Rehberi listede yok: plan katmanları kaldırıldı, imar bilgisi vermiyor.
  const ANA_SAYFADA = (dugme) => `Ana sayfadaki “${dugme}” düğmesinden ada/parselle sorgulayın, çıkan sonucu aşağıya yapıştırın.`;
  const GIRISSIZ = 'Girişsiz ada/parsel sorgusu; imar durum belgesi yazdırılabilir.';
  const BELEDIYE_ILCE = {
    'BURSA/INEGOL': ['İnegöl Belediyesi e-İmar', 'https://eimar.inegol.bel.tr/', GIRISSIZ],
    'ISTANBUL/ESENYURT': ['Esenyurt Belediyesi e-İmar', 'https://e-imar.esenyurt.bel.tr/', GIRISSIZ],
    'IZMIR/KINIK': ['Kınık Belediyesi e-İmar', 'https://eimar.kinik.bel.tr/', GIRISSIZ],
    'KOCAELI/DERINCE': ['Derince Belediyesi e-İmar', 'https://eimar.derince.bel.tr/', GIRISSIZ],
    'BURSA/GEMLIK': ['Gemlik Belediyesi e-İmar', 'https://cbs.gemlik.bel.tr/GiSoftGis/#/ezoning', 'Girişsiz; ada, parsel ve mahalleyi tek satıra yazın.'],
    'BURSA/OSMANGAZI': ['Osmangazi Belediyesi', 'https://www.osmangazi.bel.tr/', ANA_SAYFADA('İmar Durumu Sorgu')],
    'BURSA/NILUFER': ['Nilüfer Belediyesi', 'https://www.nilufer.bel.tr/', ANA_SAYFADA('Nilüfer Belediyesi Kent Rehberi')],
    'BURSA/YILDIRIM': ['Yıldırım Belediyesi', 'https://www.yildirim.bel.tr/', ANA_SAYFADA('E-İmar')],
    'BURSA/MUDANYA': ['Mudanya Belediyesi', 'https://mudanya.bel.tr/', ANA_SAYFADA('İmar Durumu Sorgulama')],
    'BURSA/GURSU': ['Gürsu Belediyesi', 'https://www.gursu.bel.tr/', ANA_SAYFADA('E-İmar')],
    'BURSA/KESTEL': ['Kestel Belediyesi', 'https://www.kestel.bel.tr/', ANA_SAYFADA('E-İMAR')],
    'BURSA/KARACABEY': ['Karacabey Belediyesi', 'https://www.karacabey.bel.tr/', ANA_SAYFADA('E-İmar')],
    'BURSA/ORHANGAZI': ['Orhangazi Belediyesi', 'https://www.orhangazi.bel.tr/', ANA_SAYFADA('E-İmar')],
    'BURSA/IZNIK': ['İznik Belediyesi e-İmar', 'https://eimar.iznik.bel.tr:5465/', GIRISSIZ],
    'BURSA/YENISEHIR': ['Yenişehir Belediyesi', 'https://www.yenisehir.bel.tr/', ANA_SAYFADA('E-İmar')],
    'BURSA/MUSTAFAKEMALPASA': ['Mustafakemalpaşa Belediyesi', 'https://www.mustafakemalpasa.bel.tr/', ANA_SAYFADA('İmar Sorgulama')],
  };
  // e-Devlet'te girişsiz "İmar Durum Bilgisi Sorgulama" sunan belediyeler: 'İL/İLÇE' → [ad, hizmet yolu]
  // (turkiye.gov.tr arama sonuçlarından; her adres 2026-12'de açılıp başlığı denetlendi)
  const EDEVLET_IMAR = {
    'ANKARA/CANKAYA': ['Çankaya', 'cankaya-belediyesi-imar-durum-sorgulama'],
    'ANKARA/KECIOREN': ['Keçiören', 'kecioren-belediyesi-kecioren-belediyesi-imar-sorgulama'],
    'SAKARYA/ADAPAZARI': ['Adapazarı', 'adapazari-belediyesi-imar-durum-sorgulama'],
    'SAKARYA/SAPANCA': ['Sapanca', 'sapanca-belediyesi-imar-durum-sorgulama-v3'],
    'ORDU/ALTINORDU': ['Altınordu', 'altinordu-belediyesi-imar-durum-sorgulama-v3'],
    'ISTANBUL/ARNAVUTKOY': ['Arnavutköy', 'arnavutkoy-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/BAGCILAR': ['Bağcılar', 'bagcilar-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/BAHCELIEVLER': ['Bahçelievler', 'bahcelievler-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/BEYLIKDUZU': ['Beylikdüzü', 'beylikduzu-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/BUYUKCEKMECE': ['Büyükçekmece', 'buyukcekmece-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/CEKMEKOY': ['Çekmeköy', 'cekmekoy-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/ESENYURT': ['Esenyurt', 'esenyurt-belediyesi-imar-durum-sorgulama-v3'],
    'ISTANBUL/KUCUKCEKMECE': ['Küçükçekmece', 'kucukcekmece-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/PENDIK': ['Pendik', 'pendik-belediyesi-imar-sorgulama'],
    'ISTANBUL/SANCAKTEPE': ['Sancaktepe', 'sancaktepe-belediyesi-imar-durum-sorgulama'],
    'ISTANBUL/SILIVRI': ['Silivri', 'silivri-belediyesi-imar-durum-sorgulama'],
    'ADANA/CUKUROVA': ['Çukurova', 'cukurova-belediyesi-imar-durum-sorgulama-v3'],
    'TEKIRDAG/ERGENE': ['Ergene', 'ergene-belediyesi-imar-durum-sorgulama'],
    'BURSA/INEGOL': ['İnegöl', 'inegol-belediyesi-imar-durum-sorgulama'],
    'BURSA/YILDIRIM': ['Yıldırım', 'yildirim-belediyesi-imar-durum-sorgulama'],
    'GAZIANTEP/SAHINBEY': ['Şahinbey', 'sahinbey-belediyesi-imar-durum-sorgulama'],
    'GAZIANTEP/SEHITKAMIL': ['Şehitkamil', 'sehitkamil-belediyesi-imar-durum-sorgulama'],
    'IZMIR/TIRE': ['Tire', 'tire-belediyesi-imar-durum-sorgulama-v3'],
    'TRABZON/ORTAHISAR': ['Ortahisar', 'trabzon-ortahisar-belediyesi-imar-durum-sorgulama'],
  };

  // --- Form alanları ---
  const KOSUL_ANAHTARLARI = ['fonksiyon', 'altFonksiyon', 'taks', 'kaks', 'emsal', 'katAdedi', 'hmax', 'yapiNizami', 'onBahce', 'yanBahce', 'arkaBahce', 'yogunluk'];
  const METIN_ANAHTARLARI = [...KOSUL_ANAHTARLARI, 'planNotlari'];
  const PLAN_ANAHTARLARI = ['tur', 'olcek', 'ad', 'pin', 'onayTarihi', 'meclisKarar', 'mahkemeDurumu'];
  // t: secim | metin | sayi | tarih; genis: satırın tamamı; veri: ölçülen değer → mono
  const KUNYE_ALANLARI = [
    { k: 'plan.tur', e: 'Plan türü', t: 'secim', liste: PLAN_TURLERI },
    { k: 'plan.olcek', e: 'Ölçek', t: 'secim', liste: OLCEKLER.map((o) => [o, o]) },
    { k: 'plan.onayTarihi', e: 'Onay tarihi', t: 'tarih' },
    { k: 'plan.pin', e: 'Plan işlem no (PİN)', t: 'metin', veri: true },
    { k: 'plan.ad', e: 'Plan adı', t: 'metin', genis: true },
    { k: 'plan.meclisKarar', e: 'Meclis kararı', t: 'metin', genis: true },
    { k: 'plan.mahkemeDurumu', e: 'Mahkeme durumu', t: 'metin', genis: true },
  ];
  const KOSUL_ALANLARI = [
    { k: 'fonksiyon', e: 'Plan fonksiyonu', t: 'secim', liste: FONKSIYONLAR.map((f) => [f, f]) },
    { k: 'altFonksiyon', e: 'Plandaki kullanım adı', t: 'metin', liste: 'imar-dl-alt' },
    { k: 'yapiNizami', e: 'Yapı nizamı', t: 'secim', liste: NIZAMLAR.map((n) => [n, n]) },
    { k: 'taks', e: 'TAKS', t: 'sayi', ondalik: true },
    { k: 'kaks', e: 'KAKS', t: 'sayi', ondalik: true },
    { k: 'emsal', e: 'Emsal', t: 'sayi', ondalik: true },
    { k: 'katAdedi', e: 'Kat adedi', t: 'sayi' },
    { k: 'hmax', e: 'Hmax (m)', t: 'sayi', ondalik: true },
    { k: 'onBahce', e: 'Ön bahçe (m)', t: 'sayi' },
    { k: 'yanBahce', e: 'Yan bahçe (m)', t: 'sayi' },
    { k: 'arkaBahce', e: 'Arka bahçe (m)', t: 'sayi' },
    { k: 'yogunluk', e: 'Yoğunluk (kişi/ha)', t: 'sayi', ondalik: true },
  ];

  // ===========================================================================
  // Saf yardımcılar (DOM yok; test/imar.test.js sınar)
  // ===========================================================================
  const TR_ASCII = { 'İ': 'I', 'I': 'I', 'Ş': 'S', 'Ğ': 'G', 'Ü': 'U', 'Ö': 'O', 'Ç': 'C', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
  // TAKBİS "KEÇİÖREN", TKGM "Keçiören", ABB "TASKINA" yazabilir: karşılaştırma ASCII versalde yapılır
  function asciiUst(s) {
    return String(s == null ? '' : s).toLocaleUpperCase('tr-TR')
      .replace(/[İIŞĞÜÖÇÂÎÛ]/g, (c) => TR_ASCII[c]).replace(/\s+/g, ' ').trim();
  }

  // Tek satırlık değer: boşlukları toplar; ABB bazı adları satır satır tekrarlar ("X\nX\nX") — tekrarı
  // atar. Serbest metin (plan notları) için KULLANILMAZ: orada satır yapısı ve tekrarlar anlamlıdır.
  function temizMetin(s) {
    if (s == null || typeof s === 'object') return '';
    const satirlar = String(s).split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return [...new Set(satirlar)].join(' ');
  }
  // Serbest metin: her satır kendi içinde toplanır, satır sonları korunur; baştaki/sondaki boş
  // satırlar atılır, art arda boş satırlar teke iner. Aynı iki madde (ör. iki "-" satırı) silinmez.
  function cokSatirliMetin(s) {
    if (s == null || typeof s === 'object') return '';
    const out = [];
    for (const satir of String(s).replace(/\r\n?/g, '\n').split('\n')) {
      const x = satir.replace(/[ \t ]+/g, ' ').trim();
      if (!x && (!out.length || out[out.length - 1] === '')) continue;
      out.push(x);
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  }

  // Tamamı versal ABB adlarını okunur yazıma çevirir ("YERLEŞİK KONUT ALANI" → "Yerleşik Konut Alanı").
  // Parantez içi kısaltmalar (MİA) ve rakamlı kodlar (T1) olduğu gibi kalır; karışık yazım dokunulmaz.
  const KUCUK_KALIR = new Set(['VE', 'İLE', 'VEYA', 'DA', 'DE', 'İÇİN']);
  function trBaslik(s) {
    const t = temizMetin(s);
    if (!t || t !== t.toLocaleUpperCase('tr-TR') || !/[A-ZÇĞİÖŞÜ]/.test(t)) return t;
    let parantezde = false;
    return t.split(' ').map((kelime, i) => {
      const acik = parantezde || kelime.startsWith('(');
      if (kelime.includes('(')) parantezde = true;
      if (kelime.includes(')')) parantezde = false;
      if (acik || /\d/.test(kelime)) return kelime;
      if (i > 0 && KUCUK_KALIR.has(kelime)) return kelime.toLocaleLowerCase('tr-TR');
      return kelime.split(/([-/])/).map((p) => (p.length > 1 ? p.charAt(0) + p.slice(1).toLocaleLowerCase('tr-TR') : p)).join('');
    }).join(' ');
  }

  const iki = (x) => String(x).padStart(2, '0');
  // ArcGIS tarihleri UTC milisaniyedir; bazı kayıtlar Türkiye gece yarısını (UTC 21:00/22:00) tutar.
  // +3 saat kaydırıp UTC'den okumak iki durumda da doğru takvim gününü verir (sözleşme: gg-aa-yyyy).
  function tarihGAY(ms) {
    if (ms == null || ms === '' || typeof ms === 'boolean') return '';
    const n = Number(ms);
    if (!Number.isFinite(n)) return '';
    const d = new Date(n + 3 * 3600e3);
    return `${iki(d.getUTCDate())}-${iki(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
  }
  function bugunGAY(simdi) {
    const d = simdi ? new Date(simdi) : new Date();
    return `${iki(d.getDate())}-${iki(d.getMonth() + 1)}-${d.getFullYear()}`;
  }
  // Elle yazılan tarihi sözleşme biçimine getirir: 21.04.2025, 21/4/2025, 2025-04-21 → 21-04-2025
  function tarihNormalize(s) {
    const t = String(s == null ? '' : s).trim();
    let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (m) return `${iki(m[1])}-${iki(m[2])}-${m[3]}`;
    m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return `${iki(m[3])}-${iki(m[2])}-${m[1]}`;
    return t;
  }

  // Sayıları Türkçe ondalıkla yazar (0.35 → "0,35"); metin gelirse temizler
  function sayiMetni(x) {
    if (x == null || x === '') return '';
    if (typeof x === 'number') return Number.isFinite(x) ? x.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : '';
    return temizMetin(x);
  }
  // Yalnız sayıdan oluşan değere birim ekler ("5" → "5 m"); "H/2", "Serbest" olduğu gibi kalır
  function birimli(x, birim) {
    const t = temizMetin(x);
    return t && /^\d+([.,]\d+)?$/.test(t) ? `${t} ${birim}` : t;
  }
  function yuzde(oran) {
    if (oran == null || !Number.isFinite(oran)) return '';
    const y = Math.round(oran * 100);
    return y < 1 && oran > 0 ? '<1' : String(y);
  }
  // Uzmanın yazdığı değer ile ABB'ninki aynı mı? "0,30" = "0.3", "1.250" (binlik) = "1250";
  // sayı değilse Türkçe harf ve büyük/küçük farkı gözetilmez.
  function sayiOku(x) {
    const t = temizMetin(x).replace(/\s/g, '');
    if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
    if (/^-?\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
    return null;
  }
  function degerEsit(a, b) {
    const x = sayiOku(a), y = sayiOku(b);
    if (x != null && y != null) return Math.abs(x - y) < 1e-9;
    return asciiUst(a) === asciiUst(b);
  }

  // --- Geometri ---
  // Küresel Web Mercator (EPSG:3857). Pay hesabı metrik düzlemde yapılır; e-Plan WMS de bu düzlemi ister.
  const R_YERKURE = 6378137;
  function webMercator(enlem, boylam) {
    const e = Math.max(-85.05112878, Math.min(85.05112878, Number(enlem)));
    return [R_YERKURE * Number(boylam) * Math.PI / 180, R_YERKURE * Math.log(Math.tan(Math.PI / 4 + e * Math.PI / 360))];
  }
  // İşaretli alan (shoelace): pozitif = saat yönünün tersi (y yukarı)
  function halkaAlani(h) {
    let a = 0;
    for (let i = 0; i < h.length; i++) {
      const [x1, y1] = h[i], [x2, y2] = h[(i + 1) % h.length];
      a += x1 * y2 - x2 * y1;
    }
    return a / 2;
  }
  // GeoJSON Polygon/MultiPolygon → ArcGIS halkaları. ArcGIS dış halkayı SAAT YÖNÜNDE bekler;
  // GeoJSON'da dış halka ters yöndedir ve olduğu gibi gönderilirse "delik" sayılabilir.
  function esriHalkalar(geometri) {
    if (!geometri || typeof geometri !== 'object') return [];
    let poligonlar = [];
    if (geometri.type === 'Polygon') poligonlar = [geometri.coordinates];
    else if (geometri.type === 'MultiPolygon') poligonlar = geometri.coordinates;
    else if (Array.isArray(geometri.rings)) return geometri.rings.filter((h) => Array.isArray(h) && h.length >= 3);
    const out = [];
    for (const pol of Array.isArray(poligonlar) ? poligonlar : []) {
      (Array.isArray(pol) ? pol : []).forEach((h, i) => {
        if (!Array.isArray(h)) return;
        const halka = h.filter((c) => Array.isArray(c) && Number.isFinite(+c[0]) && Number.isFinite(+c[1])).map((c) => [+c[0], +c[1]]);
        if (halka.length < 3) return;
        const saatYonunde = halkaAlani(halka) < 0;
        out.push((i === 0) === saatYonunde ? halka : halka.slice().reverse());
      });
    }
    return out;
  }
  // Çift-tek kuralı: tüm halkalara birlikte bakar (delikleri ve çok parçalı parselleri doğru sayar)
  function noktaIcinde(x, y, halkalar) {
    let ic = false;
    for (const h of halkalar) {
      for (let i = 0, j = h.length - 1; i < h.length; j = i++) {
        const [xi, yi] = h[i], [xj, yj] = h[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ic = !ic;
      }
    }
    return ic;
  }
  function kutu(halkalar) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const h of halkalar) for (const [x, y] of h) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, y0, x1, y1];
  }
  // Parsel içinden düzenli örnek noktalar (boylam, enlem). Kısıt/künye/mahkeme sorguları bu noktalarla
  // yapılır: sınırdan "değen" komşu poligonlar yanlış uyarı üretmesin.
  function icNoktalar(halkalar, n = 7) {
    if (!halkalar || !halkalar.length) return [];
    const [x0, y0, x1, y1] = kutu(halkalar);
    const out = [];
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= n; j++) {
        const x = x0 + (x1 - x0) * i / (n + 1), y = y0 + (y1 - y0) * j / (n + 1);
        if (noktaIcinde(x, y, halkalar)) out.push([+x.toFixed(7), +y.toFixed(7)]);
      }
    }
    return out.length || n >= 28 ? out : icNoktalar(halkalar, n * 2);
  }
  // Parselin her plan parçasına düşen payı: parsel üzerinde düzenli ızgara örneklenir, her nokta
  // parçaların içinde mi diye sayılır. Genel poligon kesişimi yazmadan içbükey parsel, delikli ada
  // ve çok parçalı geometride sağlam ve yeterince hassas (≥300 nokta → ±%0,5) sonuç verir.
  function kesisimPaylari(parselHalkalari, parcaHalkalari, cozunurluk = 60) {
    const merc = (halkalar) => halkalar.map((h) => h.map(([lon, lat]) => webMercator(lat, lon)));
    const P = merc(parselHalkalari || []);
    if (!P.length) return null;
    const Q = (parcaHalkalari || []).map((h) => merc(h || []));
    const Qk = Q.map((q) => (q.length ? kutu(q) : null));
    const [x0, y0, x1, y1] = kutu(P);
    let sonuc = null;
    for (let n = cozunurluk; n <= 240; n *= 2) {
      const dx = (x1 - x0) / n, dy = (y1 - y0) / n;
      let toplam = 0, disarida = 0;
      const sayac = Q.map(() => 0);
      for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) * dx;
        for (let j = 0; j < n; j++) {
          const y = y0 + (j + 0.5) * dy;
          if (!noktaIcinde(x, y, P)) continue;
          toplam++;
          let biri = false;
          for (let k = 0; k < Q.length; k++) {
            const b = Qk[k];
            if (!b || x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
            if (noktaIcinde(x, y, Q[k])) { sayac[k]++; biri = true; }
          }
          if (!biri) disarida++;
        }
      }
      sonuc = { toplam, dx, dy, sayac, disarida };
      if (toplam >= 300) break;   // ince-uzun parselde ızgarayı sıklaştır
    }
    if (!sonuc || !sonuc.toplam) return null;
    // Web Mercator ölçeği enlemle büyür: gerçek alan = düzlem alanı × cos²(enlem)
    const enlem = parselHalkalari[0].reduce((s, c) => s + c[1], 0) / parselHalkalari[0].length;
    const hucre = sonuc.dx * sonuc.dy * Math.cos(enlem * Math.PI / 180) ** 2;
    return {
      parselAlani: sonuc.toplam * hucre,
      paylar: sonuc.sayac.map((s) => s / sonuc.toplam),
      alanlar: sonuc.sayac.map((s) => s * hucre),
      disarida: sonuc.disarida / sonuc.toplam,
    };
  }

  // --- ABB kod → ad sözlükleri ---
  // Katman meta verisinden (?f=json) yalnız kod listeleri alınır: tür (kullanim) adları, türe göre
  // alt kullanım ve yapı düzeni adları, alan düzeyindeki nizam/etkinlik/mahkeme listeleri.
  function sozlukKur(meta) {
    const out = { tur: {}, nizam: {}, etkin: {}, mahkeme: {} };
    if (!meta || typeof meta !== 'object') return out;
    const cevir = (liste) => {
      const o = {};
      for (const c of Array.isArray(liste) ? liste : []) if (c && c.code != null) o[c.code] = temizMetin(c.name);
      return o;
    };
    for (const f of Array.isArray(meta.fields) ? meta.fields : []) {
      const hedef = { yapiduzeni: 'nizam', etkinmi: 'etkin', mahkemedurumu: 'mahkeme' }[String(f && f.name).toLowerCase()];
      if (hedef && f.domain && f.domain.codedValues) out[hedef] = cevir(f.domain.codedValues);
    }
    for (const t of Array.isArray(meta.types) ? meta.types : []) {
      if (!t || t.id == null) continue;
      const d = t.domains || {};
      out.tur[t.id] = {
        ad: temizMetin(t.name),
        alt: cevir(d.altkullanim && d.altkullanim.codedValues),
        nizam: cevir(d.yapiduzeni && d.yapiduzeni.codedValues),
      };
    }
    return out;
  }
  // NİP 1/5000 servis meta verisinden kısıt katmanlarını adla seçer (önem sırasıyla, en çok 24)
  function kisitKatmanlariSec(servisMeta) {
    const gorulen = new Set();
    const out = [];
    for (const l of (servisMeta && Array.isArray(servisMeta.layers)) ? servisMeta.layers : []) {
      if (!l || !Number.isInteger(l.id) || (l.subLayerIds && l.subLayerIds.length)) continue;
      if (l.geometryType && l.geometryType !== 'esriGeometryPolygon') continue;
      const anahtar = asciiUst(l.name);
      const oncelik = KISIT_ONCELIK.findIndex((d) => d.test(anahtar));
      if (oncelik < 0 || KISIT_DISI.test(anahtar) || gorulen.has(anahtar)) continue;
      gorulen.add(anahtar);
      out.push({ yol: `${NIP5_SERVIS}/${l.id}`, ad: `${trBaslik(l.name)} (NİP 1/5000)`, oncelik });
    }
    return out.sort((a, b) => a.oncelik - b.oncelik).slice(0, 24).map(({ yol, ad }) => ({ yol, ad }));
  }

  function nizamCevir(ad) {
    const k = asciiUst(ad).replace(/\bDUZEN[I]?\b/g, '').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();
    const harita = { AYRIK: 'Ayrık', BITISIK: 'Bitişik', BLOK: 'Blok', IKIZ: 'İkiz', SERBEST: 'Serbest', AVLU: 'Avlu', AV: 'Avlu', 'AYRIK-IKIZ': 'Ayrık-İkiz' };
    return harita[k] || temizMetin(ad);
  }

  // Plan kullanım adından formdaki ana fonksiyon sınıfı. Önce alt kullanım adına, o bir şey
  // söylemiyorsa tür adına bakılır; sıra önemlidir (ör. "Konut dışı kentsel çalışma" konut değildir,
  // "Kent ormanı" orman değil yeşil alandır, "Doğalgaz" doğal alan değil altyapıdır).
  const SINIF_KURALLARI = [
    [/TICARET.*KONUT|KONUT.*TICARET/, 'Ticaret + Konut'],
    [/AKARYAKIT|SERVIS ISTASYON|IDARI|RESMI|BELEDIYE HIZMET|YONETIM MERKEZ|KAMU KURULUS|KONUT DISI|CALISMA/, 'Kentsel çalışma'],
    [/TICARET|MERKEZI IS|IS MERKEZ|PAZAR|TOPTAN|\(MIA\)/, 'Ticaret'],
    [/SANAYI|DEPOLAMA|LOJISTIK|IMALAT|ENDUSTRI|ORGANIZE|TEKNOLOJI GELISTIRME|SERBEST BOLGE|BETON SANTRAL/, 'Sanayi / depolama'],
    [/OZEL PROJE|KARMA/, 'Özel proje / karma kullanım'],
    [/TURIZM|OTEL|MOTEL|KONAKLAMA|GUNUBIRLIK|TATIL|KAMPING|PANSIYON|HOSTEL/, 'Turizm'],
    [/KONUT/, 'Konut'],
    [/EGITIM|OKUL|OGRETIM|SAGLIK|HASTANE|SOSYAL|KULTUR|IBADET|DINI|CAMI|MESCIT|KILISE|SINAGOG|SPOR|KRES|YURT|BAKIMEVI|KONGRE/, 'Sosyal altyapı'],
    [/ULASIM|OTOPARK|TERMINAL|OTOGAR|\bYOL|YAYA|ISTASYON|\bGAR\b|LIMAN|HAVAALANI|HAVA LIMANI|RAYLI|DEMIRYOLU|ISKELE|BISIKLET|GARAJ/, 'Ulaşım'],
    [/YESIL|PARK|REKREASYON|MEYDAN|AGACLANDIR|MEZARLIK|COCUK BAHCE|FUAR|MESIRE|HAYVANAT|HIPODROM|SEYIR|KENT ORMANI|ARBORETUM|BOTANIK|MILLET BAHCE/, 'Açık ve yeşil alan'],
    [/TEKNIK|ALTYAPI|TRAFO|ENERJI|SANTRAL|ARITMA|SU DEPO|ICME SUYU|ATIK|REGULATOR|DOGALGAZ|HABERLESME|KAPTAJ/, 'Teknik altyapı'],
    [/TARIM|ORMAN|MERA|ZEYTIN|DOGAL|KORUNACAK|BAG BAHCE|BAG-BAHCE|SAZLIK|SERA|MAKILIK|SU YUZEYI|KUMSAL|ARAZI KULLANIMI/, 'Tarım / doğal alan'],
  ];
  function sinifBul(ad) {
    const k = asciiUst(ad);
    if (!k) return '';
    for (const [desen, sinif] of SINIF_KURALLARI) if (desen.test(k)) return sinif;
    return '';
  }
  function fonksiyonSinifi(turAd, altAd) {
    return sinifBul(altAd) || sinifBul(turAd) || trBaslik(turAd || altAd);
  }
  // "Yerleşik Konut Alanı" zaten "Konut"u anlatır; aksi hâlde "Ticaret — Merkezi İş Alanı"
  function fonksiyonMetni(v) {
    const f = temizMetin(v && v.fonksiyon), a = temizMetin(v && v.altFonksiyon);
    if (!a) return f;
    if (!f) return a;
    const ilk = asciiUst(f).split(/[^A-Z]+/).find(Boolean) || '';
    return ilk && asciiUst(a).includes(ilk) ? a : `${f} — ${a}`;
  }

  // Tek bir ABB plan adası kaydını form alanlarına çevirir
  function adaOzeti(oz, sozluk) {
    const tur = sozluk && sozluk.tur ? sozluk.tur[oz.kullanim] : null;
    const turAd = temizMetin(tur && tur.ad);
    const altAd = temizMetin((tur && tur.alt && tur.alt[oz.altkullanim]) || oz.plannotuadi);
    let nizamAd = '';
    if (oz.yapiduzeni != null) {
      nizamAd = (tur && tur.nizam && tur.nizam[oz.yapiduzeni]) || (sozluk && sozluk.nizam && sozluk.nizam[oz.yapiduzeni])
        || NIZAM_YEDEK[oz.yapiduzeni] || '';
    }
    return {
      fonksiyon: fonksiyonSinifi(turAd, altAd),
      altFonksiyon: trBaslik(altAd || turAd),
      taks: sayiMetni(oz.taks),
      kaks: sayiMetni(oz.kaks),
      emsal: sayiMetni(oz.emsal),
      katAdedi: sayiMetni(oz.katadedi),
      // Sayısal "maksimum bina yüksekliği" varsa o; yoksa plandaki serbest metin (ör. "Hmax=12.50")
      hmax: sayiMetni(oz.maksbinayukseklik) || temizMetin(oz.hmax),
      yapiNizami: nizamAd ? nizamCevir(nizamAd) : '',
      onBahce: sayiMetni(oz.onbahcemesafesi),
      yanBahce: sayiMetni(oz.yanbahcemesafesi),
      arkaBahce: sayiMetni(oz.arkabahcemesafesi),
      yogunluk: sayiMetni(oz.yogunluk),
      baslangic: Number.isFinite(oz.baslangictarihi) ? oz.baslangictarihi : null,
    };
  }

  // ABB plan adası yanıtı → parselle kesişen fonksiyonlar (paylarıyla, büyükten küçüğe).
  // Edilgin (etkinmi = 1) kayıtlar dışlanır; aynı koşullu komşu adalar tek satırda birleşir.
  function adalariAyikla(yanit, sozluk, parselHalkalari) {
    const ozellikler = (yanit && Array.isArray(yanit.features) ? yanit.features : [])
      .filter((f) => f && f.attributes && f.attributes.etkinmi !== 1);
    const halkalar = ozellikler.map((f) => (f.geometry && Array.isArray(f.geometry.rings) ? f.geometry.rings : []));
    const pay = parselHalkalari && parselHalkalari.length && ozellikler.length && halkalar.every((h) => h.length)
      ? kesisimPaylari(parselHalkalari, halkalar) : null;
    let parcalar = ozellikler.map((f, i) => ({
      ...adaOzeti(f.attributes, sozluk),
      oran: pay ? pay.paylar[i] : (ozellikler.length === 1 ? 1 : null),
      alan: pay ? pay.alanlar[i] : null,
    }));
    if (pay) parcalar = parcalar.filter((p) => p.oran >= PAY_ESIGI);
    const birlesik = new Map();
    for (const p of parcalar) {
      const anahtar = KOSUL_ANAHTARLARI.map((k) => p[k]).join('|');
      const var_ = birlesik.get(anahtar);
      if (!var_) { birlesik.set(anahtar, { ...p }); continue; }
      if (var_.oran != null && p.oran != null) var_.oran += p.oran;
      if (var_.alan != null && p.alan != null) var_.alan += p.alan;
      if (p.baslangic && (!var_.baslangic || p.baslangic > var_.baslangic)) var_.baslangic = p.baslangic;
    }
    const sirali = [...birlesik.values()].sort((a, b) => (b.oran == null ? -1 : b.oran) - (a.oran == null ? -1 : a.oran));
    return {
      parcalar: sirali,
      disarida: pay ? pay.disarida : null,
      parselAlani: pay ? pay.parselAlani : null,
    };
  }

  function meclisMetni(a) {
    const parca = [];
    const yaz = (kurul, tarih, sayi) => {
      const t = tarihGAY(tarih), s = temizMetin(sayi);
      if (t || s) parca.push(`${kurul}${t ? ` ${t} tarihli` : ''}${s ? ` ${s} sayılı` : ''} kararı`);
    };
    yaz('Büyükşehir Belediye Meclisi', a.buyuksehirmecliskarartarihi, a.buyuksehirmecliskararsayi);
    yaz('İlçe Belediye Meclisi', a.ilcemecliskarartarihi, a.ilcemecliskararsayi);
    return parca.join('; ');
  }
  // Plan sınırı kayıtlarından künye: parseldeki plan adasının başlangıç tarihiyle aynı gün onaylanan
  // plan o adayı üreten plandır (ör. "… TÜM PLAN"); yoksa en yeni onaylı plan. Diğerleri listelenir.
  function kunyeSec(yanit, { tur = '', olcek = '', adaTarihleri = [] } = {}) {
    const kayitlar = (yanit && Array.isArray(yanit.features) ? yanit.features : [])
      .map((f) => (f && f.attributes) || {})
      .filter((a) => a.etkinmi !== 1 && temizMetin(a.ad || a.planno));
    if (!kayitlar.length) return null;
    kayitlar.sort((a, b) => (Number(b.onaytarihi) || 0) - (Number(a.onaytarihi) || 0));
    const gunler = new Set(adaTarihleri.filter((x) => x != null).map(tarihGAY));
    const ana = kayitlar.find((a) => a.onaytarihi != null && gunler.has(tarihGAY(a.onaytarihi))) || kayitlar[0];
    const kunye = (a) => ({ ad: temizMetin(a.ad || a.planno), onayTarihi: tarihGAY(a.onaytarihi), meclisKarar: meclisMetni(a) });
    // Aynı plan birden çok sınır poligonuyla kayıtlı olabilir (ör. "… TÜM PLAN" iki parça): ad ve onay
    // günü aynı olan kayıt bir kez listelenir, ana planın kopyası "diğer planlar"a girmez
    const anahtar = (a) => `${asciiUst(temizMetin(a.ad || a.planno))}|${tarihGAY(a.onaytarihi)}`;
    const gorulen = new Set([anahtar(ana)]);
    const digerPlanlar = [];
    for (const a of kayitlar) {
      if (a === ana || gorulen.has(anahtar(a)) || digerPlanlar.length >= 6) continue;
      gorulen.add(anahtar(a));
      digerPlanlar.push(kunye(a));
    }
    return { tur, olcek, ...kunye(ana), pin: temizMetin(ana.pin), digerPlanlar };
  }
  // Plan sınırı yanıtında geçerli (etkin ve mahkemece iptal edilmemiş) bir plan var mı?
  function gecerliPlanVar(yanit) {
    return (yanit && Array.isArray(yanit.features) ? yanit.features : []).some((f) => {
      const a = (f && f.attributes) || {};
      return a.etkinmi !== 1 && a.mahkemedurumu !== 10 && !!temizMetin(a.ad || a.planno);
    });
  }

  // Mahkeme kaydı: en ağır durum öne alınır; "Yürürlükte" dışındaki her durum uyarıdır
  function mahkemeOzeti(yanitlar, sozluk) {
    const kayitlar = [];
    for (const y of Array.isArray(yanitlar) ? yanitlar : [yanitlar]) {
      for (const f of (y && Array.isArray(y.features)) ? y.features : []) {
        const a = (f && f.attributes) || {};
        if (a.etkinmi === 1 || a.mahkemedurumu == null) continue;
        kayitlar.push(a);
      }
    }
    if (!kayitlar.length) return null;
    kayitlar.sort((a, b) => (MAHKEME_AGIRLIK[b.mahkemedurumu] || 0) - (MAHKEME_AGIRLIK[a.mahkemedurumu] || 0));
    const a = kayitlar[0];
    const ham = (sozluk && sozluk[a.mahkemedurumu]) || MAHKEME_YEDEK[a.mahkemedurumu] || `kod ${a.mahkemedurumu}`;
    const durum = temizMetin(ham).replace(/\bKa\.\s*/u, 'kararı ').replace(/\s+/g, ' ').trim();
    const tarih = tarihGAY(a.mahkemetarihi);
    const plan = temizMetin(a.ad);
    return {
      kod: a.mahkemedurumu, durum, tarih, plan,
      uyari: a.mahkemedurumu !== 13,
      metin: `${durum}${tarih ? ` (${tarih})` : ''}${plan ? ` — ${plan}` : ''}`,
    };
  }

  // Sorgu sonuçlarından forma gidecek öneri. Alanlar en büyük paylı fonksiyondan gelir.
  // adaDisi: parsel geçerli bir UİP'nin sınırı içinde ama hiçbir plan adasına (anlamlı payla) girmiyor;
  // yol, meydan, yeşil alan gibi kamu kullanımı olabilir. Nazım plana İNİLMEZ (nazım planın fonksiyonu
  // uygulama planındaki kamu alanını yanlış biçimde "konut" ya da "sanayi" gösterir); fonksiyon boş kalır.
  function oneriKur({ kademe, ada, kunye, mahkeme, kisitlar = [], sorguTarihi = '', eksikler = [], mahkemeSoruldu = false, adaDisi = false, kisitSorgu = null }) {
    const ana = (ada && ada.parcalar && ada.parcalar[0]) || {};
    const alanlar = {};
    for (const k of KOSUL_ANAHTARLARI) if (ana[k]) alanlar[k] = ana[k];
    const plan = {
      tur: (kunye && kunye.tur) || (kademe && kademe.tur) || '',
      olcek: (kunye && kunye.olcek) || (kademe && kademe.olcek) || '',
      ad: (kunye && kunye.ad) || '', pin: (kunye && kunye.pin) || '',
      onayTarihi: (kunye && kunye.onayTarihi) || '', meclisKarar: (kunye && kunye.meclisKarar) || '',
      mahkemeDurumu: (mahkeme && mahkeme.metin) || (mahkemeSoruldu ? 'Ankara BB mahkeme katmanında parselle kesişen kayıt görünmüyor' : ''),
      digerPlanlar: (kunye && kunye.digerPlanlar) || [],
    };
    const notlar = [];
    const parcalar = (ada && ada.parcalar) || [];
    if (parcalar.length > 1) {
      notlar.push(`Parsel ${parcalar.length} farklı plan fonksiyonuna giriyor; form en büyük paya${ana.oran != null ? ` (yaklaşık %${yuzde(ana.oran)})` : ''} göre dolduruldu. Diğerleri aşağıdaki tabloda.`);
    }
    const ek = [...kisitlar];
    if (adaDisi) {
      notlar.push('Parsel uygulama imar planı sınırları içinde ama plan adalarının dışında kalıyor: yol, meydan, yeşil alan gibi kamu kullanımına ayrılmış olabilir. Fonksiyon önerilmedi; plan paftasından ve belediyeden kontrol edin.');
      ek.push('Parsel uygulama imar planında plan adası dışında (yol ya da kamu alanı olabilir; terk ve kamulaştırma durumunu belediyeden teyit edin)');
    } else if (ada && ada.disarida != null && ada.disarida >= 0.03) {
      notlar.push(`Parselin yaklaşık %${yuzde(ada.disarida)} kadarı plan adalarının dışında kalıyor (yol, meydan vb. olabilir).`);
      ek.push(`Parselin yaklaşık %${yuzde(ada.disarida)} kadarı plan adası dışında (yola veya kamu alanına terk söz konusu olabilir)`);
    }
    if (kademe && kademe.ad !== 'uip') {
      notlar.push(`Parsel için uygulama imar planı (1/1000) kaydı bulunamadı; ${kademe.olcek} nazım plan kararı gösteriliyor. Yapılaşma koşulları uygulama planı ve plan notlarıyla belirlenir.`);
    }
    if (mahkeme && mahkeme.uyari) notlar.push(`Mahkeme kaydı: ${mahkeme.metin}.`);
    if (!kunye) notlar.push('Plan künyesi (plan adı, onay tarihi) servisten alınamadı; e-Plan ya da belediyeden tamamlayın.');
    for (const e of eksikler) notlar.push(e);
    return {
      kaynak: 'ankara-abb',
      sorguTarihi,
      kademe: kademe ? kademe.ad : '',
      plan,
      alanlar,
      fonksiyonlar: parcalar.map((p) => {
        const f = { oran: p.oran, alan: p.alan };
        for (const k of KOSUL_ANAHTARLARI) f[k] = p[k] || '';
        return f;
      }),
      planDisiOran: ada ? ada.disarida : null,
      kisitlar: [...new Set(ek)],
      mahkemeUyari: !!(mahkeme && mahkeme.uyari),
      notlar,
      kisitSorgu: kisitSorgu || { durum: '' },
    };
  }

  // --- Kısıt sorgusunun sonucu ---
  // Sayımların ne kadarının gerçekten yanıt verdiği saklanır: "kesişen kayıt yok" yalnız bütün
  // katmanlar yanıt verdiyse söylenir; eksik sorgu raporda da uyarı olarak yer alır.
  const KISIT_DURUMLARI = ['bekliyor', 'tamam', 'kismi', 'hata'];
  function kisitSorguOzeti(s) {
    if (!s || typeof s !== 'object') return { durum: 'hata', toplam: 0, hatali: 0, bulunan: 0, listeYok: false };
    const toplam = Number(s.toplam) || 0, hatali = Number(s.hatali) || 0;
    const bulunan = Array.isArray(s.bulunan) ? s.bulunan.length : 0;
    const durum = !toplam || hatali >= toplam ? 'hata' : (hatali || s.listeYok ? 'kismi' : 'tamam');
    return { durum, toplam, hatali, bulunan, listeYok: !!s.listeYok };
  }
  // Arayüzde öneri kutusunda gösterilen satır (canli: sorgu bu sayfada hâlâ sürüyor mu)
  function kisitSorguMetni(ks, canli) {
    const k = ks || {};
    if (k.nokta) return kisitSorguMetni({ ...k, nokta: false }, canli).replace(/parselle kesişiyor/g, 'işaretlenen noktada var').replace(/parselle kesişen kayıt yok/g, 'işaretlenen noktada kayıt yok; parselin diğer bölümleri sorulmadı');
    const eksik = 'kısıtları e-Plan’dan ya da belediyeden kontrol edin';
    switch (k.durum) {
      case 'bekliyor':
        return canli ? 'Kısıt katmanları (afet, taşkın, yapı yasağı, koruma kuşakları) sorgulanıyor; sonuç gelince onay kutusu açılır.'
          : `Kısıt sorgusu tamamlanmadı (sayfa yenilendi ya da bağlantı kesildi); yeniden doldurun ya da ${eksik}.`;
      case 'hata':
        return `Ankara BB kısıt katmanları sorgulanamadı (servis yanıt vermedi); kesişen kısıt olup olmadığı bilinmiyor, ${eksik}.`;
      case 'kismi': {
        const parcalar = [];
        if (k.listeYok) parcalar.push('NİP 1/5000 kısıt katmanlarının listesi alınamadı, yalnız UİP yapı yasağı katmanı soruldu');
        if (k.hatali) parcalar.push(`${k.toplam} kısıt katmanından ${k.hatali} tanesi sorgulanamadı`);
        if (k.bulunan) parcalar.push(`yanıt verenlerden ${k.bulunan} tanesi parselle kesişiyor (aşağıda)`);
        return `${parcalar.join('; ')}. Eksik kalan katmanlar için ${eksik}.`.replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));
      }
      case 'tamam':
        return k.bulunan ? `Sorulan ${k.toplam} kısıt katmanından ${k.bulunan} tanesi parselle kesişiyor (aşağıda “Ankara BB kısıt katmanları”).`
          : `Ankara BB kısıt katmanlarında (${k.toplam} katman: afet, taşkın, yapı yasağı, koruma kuşakları vb.) parselle kesişen kayıt yok.`;
      default: return '';
    }
  }
  // Word raporuna giden uyarı: yalnız sorgu eksik kaldıysa
  function kisitRaporNotu(ks) {
    const k = ks || {};
    const ek = k.nokta ? 'Parsel sınırı bulunmadığından plan ve kısıt bilgisi yalnız işaretlenen nokta için alınmıştır.' : '';
    if (ek) return [ek, kisitRaporNotu({ ...k, nokta: false })].filter(Boolean).join(' ');
    if (k.durum === 'hata' || k.durum === 'bekliyor') return 'Ankara BB kısıt katmanları (afet, taşkın, yapı yasağı, koruma kuşakları vb.) sorgulanamamıştır; plan kısıtları e-Plan ya da ilgili belediyeden teyit edilmelidir.';
    if (k.durum === 'kismi') {
      const ne = k.hatali ? `${k.toplam} kısıt katmanından ${k.hatali} tanesi` : 'NİP 1/5000 kısıt katmanları';
      return `Ankara BB ${ne} sorgulanamamıştır; plan kısıtları e-Plan ya da ilgili belediyeden teyit edilmelidir.`;
    }
    return '';
  }

  // --- Form verisi (item.ekler.imar) ---
  // Eski kayıtlarda, elle bozulmuş localStorage'da ya da hiç yokken bile güvenle okunur.
  // Sayı olarak saklanmış eski değer ("taks": 0.35) Türkçe ondalıkla metne döner.
  const FARK_ANAHTARLARI = new Set([...KOSUL_ANAHTARLARI, ...PLAN_ANAHTARLARI.map((k) => 'plan.' + k)]);
  function imarNormalize(ham) {
    const g = ham && typeof ham === 'object' && !Array.isArray(ham) ? ham : {};
    const p = g.plan && typeof g.plan === 'object' && !Array.isArray(g.plan) ? g.plan : {};
    const s = (x) => (typeof x === 'number' ? sayiMetni(x) : (x == null || typeof x === 'object' ? '' : String(x)));
    const sayi = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const adet = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);
    const v = {
      kaynak: 'elle',
      sorguTarihi: s(g.sorguTarihi),
      plan: {},
      kisitlar: Array.isArray(g.kisitlar) ? [...new Set(g.kisitlar.map((x) => s(x).trim()).filter(Boolean))].slice(0, 40) : [],
      alanKaynak: {},
      onaylandi: g.onaylandi === true,
      rapora: g.rapora !== false,
      fonksiyonlar: [],
      planDisiOran: sayi(g.planDisiOran),
      mahkemeUyari: g.mahkemeUyari === true,
      abbKisitlar: Array.isArray(g.abbKisitlar) ? g.abbKisitlar.map(s).filter(Boolean).slice(0, 40) : [],
      abbNotlari: Array.isArray(g.abbNotlari) ? g.abbNotlari.map(s).filter(Boolean).slice(0, 8) : [],
      // Ankara'dan kalıp belediye sonucuna taşınan yargı kaydı ve kısıtlar (bkz. oneriUygula)
      ankaraKalan: g.ankaraKalan && typeof g.ankaraKalan === 'object'
        ? { uyari: g.ankaraKalan.uyari === true, mahkeme: s(g.ankaraKalan.mahkeme).slice(0, 300), kisitlar: Array.isArray(g.ankaraKalan.kisitlar) ? g.ankaraKalan.kisitlar.map(s).filter(Boolean).slice(0, 40) : [] } : null,
      oneriKaynak: '',
      oneriKaynakAd: s(g.oneriKaynakAd).slice(0, 80),
      // Belediye belgesi ve plan notu bağlantıları: yalnız https ve .bel.tr adresi
      oneriBaglantilar: (Array.isArray(g.oneriBaglantilar) ? g.oneriBaglantilar : [])
        .filter((b) => b && typeof b === 'object' && /^https:\/\/[a-z0-9.-]+\.bel\.tr(?::\d+)?\//i.test(s(b.url)))
        .slice(0, 4).map((b) => ({ ad: s(b.ad).slice(0, 80), url: s(b.url).slice(0, 500) })),
    };
    for (const k of PLAN_ANAHTARLARI) v.plan[k] = s(p[k]);
    if (!v.plan.pin) v.plan.pin = s(p.planIslemNo);
    v.plan.digerPlanlar = Array.isArray(p.digerPlanlar)
      ? p.digerPlanlar.filter((x) => x && typeof x === 'object').slice(0, 10)
        .map((x) => ({ ad: s(x.ad), onayTarihi: s(x.onayTarihi), meclisKarar: s(x.meclisKarar) }))
      : [];
    for (const k of METIN_ANAHTARLARI) v[k] = s(g[k]);
    if (Array.isArray(g.fonksiyonlar)) {
      v.fonksiyonlar = g.fonksiyonlar.filter((f) => f && typeof f === 'object').slice(0, 12).map((f) => {
        const o = { oran: sayi(f.oran), alan: sayi(f.alan) };
        for (const k of KOSUL_ANAHTARLARI) o[k] = s(f[k]);
        return o;
      });
    }
    if (g.alanKaynak && typeof g.alanKaynak === 'object') {
      for (const [k, x] of Object.entries(g.alanKaynak)) if (x === 'elle' || otoMu(x)) v.alanKaynak[k] = x;
    }
    // Yeniden doldurmada uzmanın değeri korunduğunda ABB'nin farklı değeri: { alan: değer }
    v.abbFarklar = {};
    if (g.abbFarklar && typeof g.abbFarklar === 'object' && !Array.isArray(g.abbFarklar)) {
      for (const [k, x] of Object.entries(g.abbFarklar)) {
        const t = temizMetin(s(x)).slice(0, 300);
        if (FARK_ANAHTARLARI.has(k) && t) v.abbFarklar[k] = t;
      }
    }
    const ks = g.kisitSorgu && typeof g.kisitSorgu === 'object' ? g.kisitSorgu : {};
    v.kisitSorgu = {
      durum: KISIT_DURUMLARI.includes(ks.durum) ? ks.durum : '',
      toplam: adet(ks.toplam), hatali: adet(ks.hatali), bulunan: adet(ks.bulunan), listeYok: ks.listeYok === true, nokta: ks.nokta === true,
    };
    v.kaynak = kaynakHesapla(v);
    // Kaynak adı tutulmadan önceki kayıtlar yalnız Ankara'dan doldurulabiliyordu
    if (otoMu(g.oneriKaynak)) v.oneriKaynak = g.oneriKaynak;
    else if (v.kaynak !== 'elle') v.oneriKaynak = v.kaynak;
    else if (v.abbNotlari.length || v.abbKisitlar.length || Object.keys(v.abbFarklar).length || v.kisitSorgu.durum) v.oneriKaynak = 'ankara-abb';
    return v;
  }
  function alanDegeri(v, anahtar) {
    return anahtar.startsWith('plan.') ? (v.plan || {})[anahtar.slice(5)] : v[anahtar];
  }
  function alanYaz(v, anahtar, deger) {
    if (anahtar.startsWith('plan.')) v.plan[anahtar.slice(5)] = deger; else v[anahtar] = deger;
  }
  function icerikVarMi(v) {
    return METIN_ANAHTARLARI.some((k) => temizMetin(v[k])) || PLAN_ANAHTARLARI.some((k) => temizMetin(v.plan[k]))
      || v.kisitlar.length > 0;
  }
  function kaynakHesapla(v) {
    return Object.values(v.alanKaynak || {}).find(otoMu) || 'elle';
  }
  function oneriSayisi(v) {
    return Object.entries(v.alanKaynak || {}).filter(([k, x]) => otoMu(x) && k !== 'kisitlar').length;
  }

  // Kısıt alanının kaynağı: işaretli bir otomatik kısıt varsa öneri rozeti taşır
  function kisitKaynaginiGuncelle(v) {
    if (v.abbKisitlar.some((k) => v.kisitlar.includes(k))) v.alanKaynak.kisitlar = v.oneriKaynak || 'ankara-abb';
    else delete v.alanKaynak.kisitlar;
  }

  // Korunan Ankara kaydını formdan çıkarır; belediyenin de yazdığı kısıt ve uzmanın değiştirdiği metin kalır
  function ankaraKalaniSil(v) {
    const k = v.ankaraKalan;
    if (!k) return;
    v.kisitlar = v.kisitlar.filter((x) => !k.kisitlar.includes(x) || v.abbKisitlar.includes(x));
    if (k.mahkeme && v.plan.mahkemeDurumu === k.mahkeme) { v.plan.mahkemeDurumu = ''; delete v.alanKaynak['plan.mahkemeDurumu']; }
    if (k.uyari) v.mahkemeUyari = false;
    v.ankaraKalan = null;
  }

  // Öneriyi forma uygular. Kural: uzmanın girdiği ya da düzelttiği değer KORUNUR (boşalttığı otomatik
  // değer dahil); kaynak orada farklı bir değer verdiyse abbFarklar'a yazılır ve alanın altında
  // "Bunu kullan" ile gösterilir. Yalnız boş ya da önceki otomatik öneri olan alanlar güncellenir;
  // önceki otomatik değer artık gelmiyorsa (kaynak değişse de) silinir. Onay sıfırlanır.
  // Formda aynı anda tek otomatik kaynak bulunur. ("abb…" alan adları ilk kaynaktan kalmadır; kayıtlı
  // veriyi bozmamak için değiştirilmedi, bütün otomatik kaynaklar için kullanılır.)
  function oneriUygula(ham, oneri) {
    const v = imarNormalize(ham);
    const kaynakKodu = otoMu(oneri.kaynak) ? oneri.kaynak : 'ankara-abb';
    // Yargı kaydı ve kısıt parselin gerçeğidir; belediye çıktısında yazmaması kalktığı anlamına gelmez. Ayrı tutulur:
    // sonraki belediye dolumlarında korunur, konum değişince ya da Ankara yeniden sorulunca kalkar.
    const secili = (l) => l.filter((k) => v.kisitlar.includes(k));
    const kalan = kaynakKodu === 'ankara-abb' ? null : v.ankaraKalan ? { ...v.ankaraKalan, kisitlar: secili(v.ankaraKalan.kisitlar) }
      : v.oneriKaynak === 'ankara-abb' ? { uyari: v.mahkemeUyari, mahkeme: otoMu(v.alanKaynak['plan.mahkemeDurumu']) ? v.plan.mahkemeDurumu : '', kisitlar: secili(v.abbKisitlar) } : null;
    ankaraKalaniSil(v);
    v.oneriKaynak = kaynakKodu;
    v.oneriKaynakAd = oneri.kaynakAd || '';
    v.oneriBaglantilar = oneri.baglantilar || [];
    const farklar = {};
    const uygula = (anahtar, yeni) => {
      const temiz = temizMetin(yeni);
      const mevcut = temizMetin(alanDegeri(v, anahtar));
      const kaynak = v.alanKaynak[anahtar];
      const uzmanin = kaynak === 'elle' || (!!mevcut && !otoMu(kaynak));
      if (uzmanin) {
        if (temiz && !degerEsit(mevcut, temiz)) farklar[anahtar] = temiz;
        return;
      }
      if (temiz) { alanYaz(v, anahtar, temiz); v.alanKaynak[anahtar] = kaynakKodu; }
      else if (otoMu(kaynak)) { alanYaz(v, anahtar, ''); delete v.alanKaynak[anahtar]; }
    };
    for (const k of KOSUL_ANAHTARLARI) uygula(k, oneri.alanlar ? oneri.alanlar[k] : '');
    for (const k of PLAN_ANAHTARLARI) uygula('plan.' + k, oneri.plan ? oneri.plan[k] : '');
    v.abbFarklar = farklar;
    v.plan.digerPlanlar = (oneri.plan && oneri.plan.digerPlanlar) || [];
    // Kısıtlar: önceki ABB kısıtları yenisiyle değişir, uzmanın eklediği kısıtlar kalır
    const eskiAbb = new Set(v.abbKisitlar);
    const yeniAbb = [...new Set((oneri.kisitlar || []).map(temizMetin).filter(Boolean))];
    v.kisitlar = [...new Set([...v.kisitlar.filter((k) => !eskiAbb.has(k)), ...yeniAbb])];
    v.abbKisitlar = yeniAbb;
    kisitKaynaginiGuncelle(v);
    v.fonksiyonlar = (oneri.fonksiyonlar || []).map((f) => ({ ...f }));
    v.planDisiOran = Number.isFinite(oneri.planDisiOran) ? oneri.planDisiOran : null;
    v.mahkemeUyari = !!oneri.mahkemeUyari;
    const notlar = [...(oneri.notlar || [])];
    if (kalan && (kalan.uyari || kalan.kisitlar.length)) {
      v.ankaraKalan = kalan;
      v.kisitlar = [...new Set([...v.kisitlar, ...kalan.kisitlar])];
      if (kalan.uyari) { v.mahkemeUyari = true; if (!v.plan.mahkemeDurumu && kalan.mahkeme) { v.plan.mahkemeDurumu = kalan.mahkeme; v.alanKaynak['plan.mahkemeDurumu'] = 'elle'; } }
      notlar.unshift(`${KALAN_NOTU} gelen ${[kalan.uyari && 'yargı kaydı', kalan.kisitlar.length && 'kısıtlar'].filter(Boolean).join(' ve ')} korundu; geçerliliğini kontrol edin.`);
    }
    v.abbNotlari = notlar.slice(0, 8);
    v.sorguTarihi = oneri.sorguTarihi || '';
    v.kisitSorgu = { ...(oneri.kisitSorgu || { durum: '' }) };
    v.onaylandi = false;
    v.kaynak = kaynakHesapla(v);
    return imarNormalize(v);
  }

  // Konumla gelen (Ankara BB) değerler başka yerin olur: kaldırılır, onay kalkar; uzmanın yazdığı kalır.
  // Ada/parselle gelen belediye değerleri konuma bağlı değildir; yanlarında Ankara'dan korunan kayıt varsa
  // yalnız o kalkar, yoksa → null (değişiklik yok).
  const KALAN_NOTU = 'Önceki sorgudan (Ankara BB)';
  function konumDegisti(ham) {
    const v = imarNormalize(ham);
    if (v.oneriKaynak !== 'ankara-abb') {
      if (!v.ankaraKalan) return null;
      ankaraKalaniSil(v);
      v.abbNotlari = ['Parselin konumu değiştiği için Ankara BB planlarından korunan yargı kaydı ve kısıtlar kaldırıldı.', ...v.abbNotlari.filter((n) => !n.startsWith(KALAN_NOTU))].slice(0, 8);
      v.onaylandi = false;
      return imarNormalize(v);
    }
    const t = oneriUygula(v, { kaynak: 'ankara-abb', alanlar: {}, plan: {}, kisitlar: [], notlar: ['Parselin konumu değiştiği için Ankara BB planlarından gelen değerler kaldırıldı; yeniden doldurun.'], kisitSorgu: { durum: '' } });
    return t;
  }

  // Arka planda biten kısıt sayımını forma işler. Yeni bulunan kısıtlar ABB kısıtı olarak eklenir
  // (uzmanın kısıtlarına dokunulmaz); yeni kısıt geldiyse onay kalkar. sonuc: kisitlariSorgula
  // çıktısı { bulunan, hatali, toplam, listeYok } ya da null (sorgu hiç yapılamadı).
  function kisitSonucuUygula(ham, sonuc) {
    const v = imarNormalize(ham);
    v.kisitSorgu = { ...kisitSorguOzeti(sonuc), nokta: v.kisitSorgu.nokta === true };
    const bulunan = sonuc && Array.isArray(sonuc.bulunan) ? sonuc.bulunan : [];
    const yeni = [...new Set(bulunan.map(temizMetin).filter(Boolean))].filter((k) => !v.abbKisitlar.includes(k));
    if (yeni.length) {
      v.kisitlar = [...new Set([...v.kisitlar, ...yeni])];
      v.abbKisitlar = [...v.abbKisitlar, ...yeni].slice(0, 40);
      v.onaylandi = false;
    }
    kisitKaynaginiGuncelle(v);
    v.kaynak = kaynakHesapla(v);
    return v;
  }

  function kaynakMetni(v) {
    if (kaynakHesapla(v) === 'elle') return 'Uzman girişi (resmî plan kaynaklarından derlenmiştir).';
    const elleVar = [...METIN_ANAHTARLARI, ...PLAN_ANAHTARLARI.map((k) => 'plan.' + k)]
      .some((k) => temizMetin(alanDegeri(v, k)) && !otoMu(v.alanKaynak[k]));
    return `${oneriKaynagi(v).ad}${v.sorguTarihi ? ` (sorgu tarihi ${v.sorguTarihi})` : ''}`
      + (v.onaylandi ? ', uzman tarafından kontrol edildi' : ', otomatik öneri; uzman onayı bekliyor')
      + (elleVar ? '; diğer alanlar uzman girişi.' : '.');
  }
  function planTuruAdi(tur) {
    const t = PLAN_TURLERI.find(([k]) => k === tur);
    return t ? t[2] : temizMetin(tur);
  }
  // En az bir mesafe girildiyse boş olanlar da "planda belirtilmemiş" diye yazılır: okuyucu
  // yazılmayan mesafeyi "koşul yok" sanmasın. Hiçbiri yoksa boş döner (çağıran BOS_METIN koyar).
  function cekmeMetni(v) {
    const liste = [['Ön bahçe', v.onBahce], ['yan bahçe', v.yanBahce], ['arka bahçe', v.arkaBahce]];
    if (!liste.some(([, x]) => temizMetin(x))) return '';
    return liste.map(([k, x]) => (temizMetin(x) ? `${k} ${birimli(x, 'm')}` : `${k} planda belirtilmemiş`)).join(', ')
      .replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));
  }

  // Şablon verisi (sözleşme 5. bölüm) — düz metin; boş alanlar sözleşmedeki ifadeyle dolar
  function sablonVerisiKur(ham) {
    const v = imarNormalize(ham);
    if (!icerikVarMi(v)) return null;
    const d = (x) => temizMetin(x) || BOS_METIN;
    const k = (x) => temizMetin(x) || BOS_KUNYE;
    return {
      fonksiyon: d(fonksiyonMetni(v)),
      taks: d(v.taks),
      // KAKS ve emsal Planlı Alanlar İmar Yönetmeliği'nde aynı katsayıdır: biri boşsa diğeri yazılır
      kaks: d(v.kaks || v.emsal),
      emsal: d(v.emsal || v.kaks),
      hmax: d(birimli(v.hmax, 'm')),
      katAdedi: d(v.katAdedi),
      nizam: d(v.yapiNizami),
      cekmeler: d(cekmeMetni(v)),
      planTarihi: k(v.plan.onayTarihi),
      planOlcegi: k(v.plan.olcek),
      // Serbest metin: satır sonları korunur (Word eki her maddeyi ayrı paragraf yapar)
      planNotlari: cokSatirliMetin(v.planNotlari) || BOS_METIN,
      kaynak: kaynakMetni(v),
      // ek alanlar
      planTuru: k(planTuruAdi(v.plan.tur)),
      planAdi: k(v.plan.ad),
      planIslemNo: k(v.plan.pin),
      meclisKarar: k(v.plan.meclisKarar),
      mahkemeDurumu: k(v.plan.mahkemeDurumu),
      altFonksiyon: d(v.altFonksiyon),
      onBahce: d(birimli(v.onBahce, 'm')),
      yanBahce: d(birimli(v.yanBahce, 'm')),
      arkaBahce: d(birimli(v.arkaBahce, 'm')),
      yogunluk: d(birimli(v.yogunluk, 'kişi/ha')),
      kisitlar: v.kisitlar.length ? v.kisitlar.join('; ') : BOS_KUNYE,
      // ABB kısıt sorgusu eksik kaldıysa "kısıt yok" sanılmasın diye rapora giren uyarı
      kisitNotu: kisitRaporNotu(v.kisitSorgu),
      sorguTarihi: v.sorguTarihi,
      uyari: UYARI,
    };
  }
  // Word eki verisi: şablon verisi + tablo/liste alanları. "Word raporuna ekle" kapalıysa hiç gitmez.
  function raporVerisiKur(ham) {
    const v = imarNormalize(ham);
    if (!v.rapora) return null;
    const temel = sablonVerisiKur(v);
    if (!temel) return null;
    const ikili = (a, b, ayrac) => [temizMetin(a), temizMetin(b)].filter(Boolean).join(ayrac);
    return {
      ...temel,
      kisitlarListe: v.kisitlar.slice(),
      fonksiyonlar: v.fonksiyonlar.length > 1 || (v.planDisiOran != null && v.planDisiOran >= PAY_ESIGI) ? v.fonksiyonlar.map((f) => ({
        fonksiyon: fonksiyonMetni(f) || BOS_KUNYE,
        pay: f.oran == null ? '' : `%${yuzde(f.oran)}`,
        taks: temizMetin(f.taks),
        kaksEmsal: temizMetin(f.kaks || f.emsal),
        katHmax: ikili(f.katAdedi ? `${f.katAdedi} kat` : '', f.hmax ? `Hmax ${birimli(f.hmax, 'm')}` : '', ', '),
        nizam: temizMetin(f.yapiNizami),
      })) : [],
      planDisi: v.planDisiOran != null && v.planDisiOran >= PAY_ESIGI ? `%${yuzde(v.planDisiOran)}` : '',
      digerPlanlar: v.plan.digerPlanlar.map((p) => ({ ad: p.ad, onayTarihi: p.onayTarihi, meclisKarar: p.meclisKarar })),
      otomatik: kaynakHesapla(v) !== 'elle',
      onaylandi: v.onaylandi,
      mahkemeUyari: v.mahkemeUyari,
    };
  }

  // --- Derin bağlantılar ---
  function belediyeBaglantilari(il, ilce) {
    const ilK = asciiUst(il), ilceK = asciiUst(ilce);
    const out = (BELEDIYE_IL[ilK] || []).map((b) => ({ tur: 'belediye', ...b }));
    const ib = BELEDIYE_ILCE[`${ilK}/${ilceK}`];
    if (ib) out.unshift({ tur: 'belediye', ad: ib[0], url: ib[1], not: ib[2] });
    const ed = EDEVLET_IMAR[`${ilK}/${ilceK}`];
    if (ed) out.push({ tur: 'edevlet', ad: `${ed[0]} Belediyesi imar durumu (e-Devlet)`, url: EDEVLET + ed[1], not: 'e-Devlet’te girişsiz ada/parsel sorgusu.' });
    return out;
  }
  // g: { il, ilce, mahalleId, ada, parsel, lat, lon } — hepsi isteğe bağlı
  function derinBaglantilar(g = {}) {
    const out = [];
    const mahalleId = /^\d+$/.test(String(g.mahalleId == null ? '' : g.mahalleId)) ? String(g.mahalleId) : '';
    const ada = temizMetin(g.ada), parsel = temizMetin(g.parsel);
    const lat = Number(g.lat), lon = Number(g.lon);
    const koordinat = g.lat != null && g.lon != null && Number.isFinite(lat) && Number.isFinite(lon)
      && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    out.push({ tur: 'eplan', ad: 'e-Plan İmar Durumu', url: EPLAN_SORGU, not: 'Çevre, Şehircilik ve İklim Değişikliği Bakanlığı; il, ilçe, mahalle, ada ve parseli sayfada girin. Her belediyenin planı yüklü değildir.' });
    if (mahalleId && ada && parsel) {
      out.push({
        tur: 'eplan-parsel', ad: 'e-Plan (parsel ile, deneysel)',
        url: EPLAN + 'imarDurumu.html?' + new URLSearchParams({ mahalle: mahalleId, ada, parsel }).toString(),
        not: 'Parametreli adres Türkiye dışından doğrulanamadı; parsel açılmazsa e-Plan İmar Durumu bağlantısını kullanın.',
      });
    }
    out.push({ tur: 'eplan-aski', ad: 'e-Plan askıdaki planlar', url: EPLAN + 'acikPlanlar.html?filter=aski' });
    if (mahalleId && ada && parsel) {
      out.push({ tur: 'tkgm', ad: 'TKGM Parsel Sorgu', url: `${PARSEL_SORGU}#ara/idari/${mahalleId}/${encodeURIComponent(ada)}/${encodeURIComponent(parsel)}` });
    } else if (koordinat) {
      out.push({ tur: 'tkgm', ad: 'TKGM Parsel Sorgu (koordinatla)', url: `${PARSEL_SORGU}#ara/cografi/${lat}/${lon}` });
    } else {
      out.push({ tur: 'tkgm', ad: 'TKGM Parsel Sorgu', url: PARSEL_SORGU });
    }
    out.push(...belediyeBaglantilari(g.il, g.ilce));
    return out;
  }

  // ArcGIS sorgu gövdesi. outFields her zaman açık bir beyaz listedir; '*' istenirse hata fırlatır.
  function abbSorguGovdesi({ halkalar, noktalar, alanlar, geometri = false, sayim = false, sapma = '' }) {
    if (!alanlar || /\*/.test(alanlar)) throw new Error('ABB sorgusunda alanlar beyaz liste olmalı');
    const p = {
      f: 'json', where: '1=1', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: alanlar, returnGeometry: geometri ? 'true' : 'false',
    };
    if (noktalar && noktalar.length) {
      p.geometry = JSON.stringify({ points: noktalar, spatialReference: { wkid: 4326 } });
      p.geometryType = 'esriGeometryMultipoint';
    } else {
      p.geometry = JSON.stringify({ rings: halkalar || [], spatialReference: { wkid: 4326 } });
      p.geometryType = 'esriGeometryPolygon';
    }
    if (geometri) Object.assign(p, { outSR: '4326', geometryPrecision: '7' }, sapma ? { maxAllowableOffset: sapma } : {});
    if (sayim) p.returnCountOnly = 'true';
    return new URLSearchParams(p);
  }

  // Kısıt katmanlarını yalnız SAYIM olarak sorar (öznitelik hiç dönmez); en çok KISIT_ISCI istek aynı
  // anda. Yanıt vermeyen katman SAYILIR: sonuç { bulunan, hatali, toplam, listeYok } olur ki "kesişen
  // kayıt yok" yalnız bütün katmanlar yanıt verdiyse söylensin. Düşenler bir kez daha sorulur (tek tük
  // yavaş katman ikinci denemede çoğunlukla yanıt verir); hepsi düştüyse servis kapalıdır, beklenmez.
  async function kisitlariSorgula(noktalar, sozluk, sorgu) {
    const listeYok = !(sozluk && Array.isArray(sozluk.kisitKatmanlari) && sozluk.kisitKatmanlari.length);
    const katmanlar = [{ yol: KATMAN.uipYasak.yol, ad: KATMAN.uipYasak.ad }, ...(listeYok ? [] : sozluk.kisitKatmanlari)];
    const bulunan = new Set();
    const tur = async (liste) => {
      const dusen = [];
      let sira = 0;
      const isci = async () => {
        while (sira < liste.length) {
          const k = liste[sira++];
          try {
            const j = await sorgu(k.yol, { noktalar, alanlar: 'objectid', sayim: true, zaman: KISIT_ZAMAN });
            if (!j || typeof j.count !== 'number') throw new Error('sayım dönmedi');
            if (j.count > 0) bulunan.add(k.ad);
          } catch (e) { dusen.push(k); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(KISIT_ISCI, liste.length) }, isci));
      return dusen;
    };
    let dusen = await tur(katmanlar);
    if (dusen.length && dusen.length < katmanlar.length) dusen = await tur(dusen);
    return {
      bulunan: katmanlar.map((k) => k.ad).filter((ad) => bulunan.has(ad)),
      hatali: dusen.length, toplam: katmanlar.length, listeYok,
    };
  }

  // Ankara akışı: kademe kademe sorgular, ilk dolu kademeden öneri kurar. sorgu(yol, secenek) dışarıdan
  // verilir (tarayıcıda fetch; testte sahte yanıt). sozluk bir söz (Promise) olabilir: kod sözlükleri
  // inerken plan sorguları da yola çıkar (önbellek yokken bekleme iki zaman aşımına uzamasın).
  // Plan adası sorgusu hata verirse akış durur; künye/mahkeme/kısıt hataları yalnız not olarak düşülür.
  // kisitBekle=false iken kısıt sayımları beklenmez: öneri hemen döner, sayımlar oneri.kisitSozu'ndan
  // (hiç reddedilmez) gelir ve arayüz onları sonradan işler (kisitSonucuUygula).
  // CBSİMAR kademesi: UİP plan adası → yoksa NİP 1/5000 → NİP 1/25000. Parsel geçerli bir UİP'nin
  // sınırı içindeyse ama plan adası yoksa nazım plana İNİLMEZ (yol/kamu alanı; bkz. oneriKur adaDisi).
  async function ankaraSorgula({ halkalar, sozluk, sorgu, sorguTarihi, kisitBekle = true }) {
    const noktalar = icNoktalar(halkalar);
    const nokta = noktalar.length ? { noktalar } : { halkalar };
    const sozlukSozu = Promise.resolve(sozluk).then((s) => s || {}, () => ({}));
    const kisitSozu = sozlukSozu
      .then((s) => kisitlariSorgula(noktalar.length ? noktalar : null, s, (yol, sec) => sorgu(yol, { ...sec, ...nokta })))
      .catch(() => null);
    const onceki = [];   // üst kademeden alt kademeye taşınan notlar
    for (const kademe of KADEME) {
      const eksikler = [];
      const ikincil = (yol, alanlar, ne) => sorgu(yol, { ...nokta, alanlar }).catch(() => { eksikler.push(`${ne} alınamadı (servis yanıt vermedi).`); return null; });
      const [adaY, sinirY, mahkemeY] = await Promise.all([
        sorgu(kademe.ada.yol, { halkalar, alanlar: kademe.ada.alanlar, geometri: true, sapma: kademe.sapma }),
        ikincil(kademe.sinir.yol, kademe.sinir.alanlar, 'Plan künyesi'),
        ikincil(kademe.mahkeme.yol, kademe.mahkeme.alanlar, 'Mahkeme durumu'),
      ]);
      const s = await sozlukSozu;
      const ada = adalariAyikla(adaY, s[kademe.sozluk], halkalar);
      let adaDisi = false;
      if (!ada.parcalar.length) {
        if (kademe.ad !== 'uip') continue;
        if (sinirY === null) {
          onceki.push('Uygulama imar planı sınırı sorgulanamadı; parsel bir uygulama planı içinde olabilir, nazım plan kararını buna göre değerlendirin.');
          continue;
        }
        if (!gecerliPlanVar(sinirY)) continue;
        adaDisi = true;
        // Hiç ada kesişmediyse pay hesaplanmamıştır: parselin tamamı plan adası dışındadır
        if (ada.disarida == null) ada.disarida = 1;
      }
      const kunye = kunyeSec(sinirY, { tur: kademe.tur, olcek: kademe.olcek, adaTarihleri: ada.parcalar.map((p) => p.baslangic) });
      const mahkeme = mahkemeOzeti([mahkemeY, sinirY], s.mahkeme);
      // Künye yoksa oneriKur zaten not düşer; aynı şey iki kez yazılmasın
      const temel = {
        kademe, ada, kunye, mahkeme, sorguTarihi, adaDisi, mahkemeSoruldu: mahkemeY !== null,
        eksikler: [...onceki, ...eksikler.filter((e) => !e.startsWith('Plan künyesi'))],
      };
      if (!kisitBekle) return Object.assign(oneriKur({ ...temel, kisitSorgu: { durum: 'bekliyor' } }), { kisitSozu });
      const sonuc = await kisitSozu;
      return oneriKur({ ...temel, kisitlar: sonuc ? sonuc.bulunan : [], kisitSorgu: kisitSorguOzeti(sonuc) });
    }
    return null;
  }

  // Belediye e-İmar yanıtı (src/imar-belediye.js) → forma gidecek öneri. Alanlar en büyük paylı
  // fonksiyondan gelir. Belediyenin boş bıraktığı koşul "yok" ya da "serbest" demek değildir: alan boş
  // kalır ve plan notlarından tamamlanması istenir.
  // Belediye sayfasındaki serbest metinlerden hangisi plan kısıtıdır (gerisi not olarak gösterilir)
  const KISIT_IFADESI = /TERK|KAMULASTIR|YASAK|KORUMA|\bSIT\b|TESCILLI|ONLEMLI|MARUZ|TASKIN|HEYELAN|SIVILASMA|RISKLI|UYGUN OLMAYAN|ONLEM ALIN|ENERJI NAKIL|BORU HATTI/;
  // "… bulunması halinde görüş alınır" her parsele yazılan genel şarttır, bu parselin kısıtı değildir
  const SARTLI_IFADE = /\b(HALINDE|DURUMUNDA|TAKDIRDE)\b/;
  function belediyeServisi(il, ilce) {
    const k = `${asciiUst(il)}/${asciiUst(ilce)}`;
    return Object.prototype.hasOwnProperty.call(BELEDIYE_SERVIS, k) ? BELEDIYE_SERVIS[k] : '';
  }
  function belediyeOneriKur(y, sorguTarihi, belgeYuzolcumu = '') {
    const parcalar = (y.parcalar || []).map((p) => ({
      fonksiyon: fonksiyonSinifi('', p.ad), altFonksiyon: trBaslik(p.ad), taks: p.taks, kaks: p.kaks, katAdedi: p.katAdedi, hmax: p.hmax,
      yapiNizami: p.yapiNizami ? nizamCevir(p.yapiNizami) : '', onBahce: p.onBahce, yanBahce: p.yanBahce, arkaBahce: p.arkaBahce,
      oran: p.oran, alan: p.alan,
    })).sort((a, b) => (b.oran == null ? -1 : b.oran) - (a.oran == null ? -1 : a.oran));
    const ana = parcalar[0] || {};
    const alanlar = {};
    for (const k of KOSUL_ANAHTARLARI) if (ana[k]) alanlar[k] = ana[k];
    const plan = y.plan || {};
    const kisitMi = (x) => KISIT_IFADESI.test(asciiUst(x)) && !SARTLI_IFADE.test(asciiUst(x));
    const nerede = y.belgeden ? 'Belediyenin çıktısında' : 'Belediye sayfasında';
    const kisitlar = (y.uyarilar || []).filter(kisitMi), notlar = (y.dikkat || []).map((x) => `Kontrol edin: ${x}.`);
    if (parcalar.length > 1) notlar.push(`Parsel ${parcalar.length} farklı plan fonksiyonuna giriyor; form en büyük paya${ana.oran != null ? ` (yaklaşık %${yuzde(ana.oran)})` : ''} göre dolduruldu. Diğerleri aşağıdaki tabloda.`);
    const toplam = parcalar.length && parcalar.every((p) => p.oran != null) ? parcalar.reduce((t, p) => t + p.oran, 0) : null;
    const ortusuyor = toplam != null && toplam > 1.02;
    const disarida = toplam == null || ortusuyor ? null : Math.max(0, 1 - toplam);
    if (ortusuyor) notlar.push('Belediye kaydında aynı alan için birden çok kullanım adı var; hangisinin geçerli olduğunu plan paftasından kontrol edin.');
    const belediyeAlani = y.parsel && Number(y.parsel.alan), belgeAlani = sayiOku(belgeYuzolcumu);
    if (belediyeAlani > 0 && belgeAlani > 0 && Math.abs(belediyeAlani - belgeAlani) / belgeAlani > 0.01) {
      const m2 = (x) => `${x.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} m²`;
      notlar.push(`Belediye kaydındaki parsel alanı (${m2(belediyeAlani)}) belgedeki yüzölçümle (${m2(belgeAlani)}) uyuşmuyor; doğru parsel olduğunu kontrol edin.`);
    }
    if (disarida != null && disarida >= 0.03) kisitlar.push(`Parselin yaklaşık %${yuzde(disarida)} kadarı plan adası dışında (yola veya kamu alanına terk söz konusu olabilir)`);
    if (y.afetDurumu && kisitMi(y.afetDurumu)) kisitlar.push(`Afet durumu: ${y.afetDurumu}`);
    const bos = [['taks', 'TAKS'], ['kaks', 'KAKS'], ['katAdedi', 'kat adedi'], ['hmax', 'yükseklik']].filter(([k]) => parcalar.length && !ana[k]).map(([, ad]) => ad);
    if (bos.length) notlar.push(`${nerede} belirtilmemiş: ${bos.join(', ')}. Bu, koşul olmadığı anlamına gelmez; plan notlarından ya da belediyeden tamamlayın.`);
    notlar.push(...(y.uyarilar || []).filter((x) => !kisitMi(x)));
    if (y.afetDurumu && !kisitMi(y.afetDurumu)) notlar.push(`Belediye sayfasındaki afet durumu: ${y.afetDurumu}.`);
    return {
      kaynak: y.belgeden ? 'belge' : 'belediye', kaynakAd: y.belgeden ? y.belediye || '' : `${y.belediye} e-İmar`, sorguTarihi,
      plan: {
        tur: { '1/1000': 'UİP', '1/5000': 'NİP', '1/25000': 'NİP' }[plan.olcek] || '',
        olcek: OLCEKLER.includes(plan.olcek) ? plan.olcek : '', ad: plan.ad, onayTarihi: plan.onayTarihi, meclisKarar: plan.kararMetni || (plan.karar ? `${plan.karar} sayılı karar` : ''),
        digerPlanlar: (plan.diger || []).map((x) => ({ ad: x.ad, onayTarihi: x.onayTarihi, meclisKarar: '' })),
      },
      alanlar,
      fonksiyonlar: parcalar.map((p) => { const f = { oran: p.oran, alan: p.alan }; for (const k of KOSUL_ANAHTARLARI) f[k] = p[k] || ''; return f; }),
      planDisiOran: disarida, kisitlar, notlar,
      baglantilar: [y.belgeUrl && { ad: 'Belediyenin imar durum belgesi', url: y.belgeUrl }, y.planNotuUrl && { ad: 'Plan notları (PDF)', url: y.planNotuUrl }].filter(Boolean),
    };
  }

  // Kullanıcının getirdiği sonuç belgedeki parsele mi ait? engel: forma yazılmaz; uyarilar: yazılır, söylenir
  function belgeUyumu(b, { il = '', ilce = '', mahalle = '', ada = '', parsel = '' }) {
    const p = b.parsel || {}, uyarilar = [];
    const no = (x) => String(x || '').trim().replace(/^0+(?=\d)/, '');
    const yer = (x) => asciiUst(x).replace(/\b(MAHALLESI|MAHALLE|MAH|KOYU|KOY|BELEDIYESI)\b\.?/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
    // Merkez ilçenin belediyesi ve çıktısı il adını taşır: "YALOVA/MERKEZ" ↔ "Yalova Belediyesi"
    // ya da "YALOVA MERKEZ", "MERKEZ (YALOVA)" diye yazılır: il adı atılınca geriye kalan karşılaştırılır
    const ilceAdi = (x) => ` ${yer(x)} `.replace(` ${yer(il)} `, ' ').trim() || 'MERKEZ';
    const ayniIlce = (x) => yer(x) === yer(ilce) || ilceAdi(x) === ilceAdi(ilce);
    const belediyeIlcesi = /BUYUKSEHIR/.test(asciiUst(b.belediye)) ? '' : String(b.belediye || '').replace(/ Belediyesi$/, '').replace(/^.*\s[İIiı]l[İIiı]\s+/, '');
    if (p.ada && p.parsel && ada && parsel && (no(p.ada) !== no(ada) || no(p.parsel) !== no(parsel)))
      return { engel: `Bu sonuç ${p.ada}/${p.parsel} parseline ait, belgenizdeki parsel ise ${ada}/${parsel}. Forma yazılmadı; belediyenin sayfasında doğru parseli sorgulayın.`, uyarilar };
    if (p.ilce && ilce && !ayniIlce(p.ilce))
      return { engel: `Bu sonuç ${p.ilce} ilçesine ait, belgeniz ${ilce} ilçesinde. Forma yazılmadı.`, uyarilar };
    if (!p.ilce && belediyeIlcesi && ilce && !ayniIlce(belediyeIlcesi)) uyarilar.push(`sonuç ${b.belediye} adına, belgeniz ${ilce} ilçesinde; aynı yer olduğunu kontrol edin`);
    if (!p.ada || !p.parsel) uyarilar.push('sonuçta ada ve parsel okunamadı, doğru parsele ait olduğunu kontrol edin');
    const mahalleler = p.mahalleler || [];
    if (mahalle && mahalleler.length && !mahalleler.some((m) => { const x = yer(m), y = yer(mahalle); return !!x && (` ${y} `.includes(` ${x} `) || ` ${x} `.includes(` ${y} `)); }))
      uyarilar.push(`sonuçtaki mahalle (${mahalleler.join(', ')}) belgenizdekinden (${mahalle}) farklı, aynı ada/parsel numarası başka mahallede de olabilir`);
    return { engel: '', uyarilar };
  }

  const saf = {
    belediyeServisi, belediyeOneriKur, belgeUyumu, noktaKaresi, noktaOnerisi,
    asciiUst, temizMetin, cokSatirliMetin, trBaslik, tarihGAY, bugunGAY, tarihNormalize, sayiMetni, birimli, yuzde,
    sayiOku, degerEsit, webMercator, halkaAlani, esriHalkalar, noktaIcinde, icNoktalar, kesisimPaylari,
    sozlukKur, kisitKatmanlariSec, nizamCevir, fonksiyonSinifi, fonksiyonMetni, adaOzeti, adalariAyikla,
    meclisMetni, kunyeSec, gecerliPlanVar, mahkemeOzeti, oneriKur, oneriUygula, konumDegisti, kisitSonucuUygula,
    kisitSorguOzeti, kisitSorguMetni, kisitRaporNotu, ankaraSorgula, kisitlariSorgula,
    imarNormalize, icerikVarMi, kaynakHesapla, kaynakMetni, sablonVerisiKur, raporVerisiKur,
    belediyeBaglantilari, derinBaglantilar, abbSorguGovdesi,
  };
  const sabit = {
    BOS_METIN, BOS_KUNYE, UYARI, KATMAN, KADEME, PLAN_TURLERI, OLCEKLER, NIZAMLAR, FONKSIYONLAR,
    KISIT_ONERI, BELEDIYE_IL, BELEDIYE_ILCE, BELEDIYE_SERVIS, EDEVLET_IMAR, KOSUL_ANAHTARLARI, PLAN_ANAHTARLARI, ABB, TKGM_KOORDINAT,
    ZAMAN_ASIMI, KISIT_ZAMAN,
  };

  // ===========================================================================
  // Ağ (yalnız tarayıcıda; çerez gönderilmez)
  // ===========================================================================
  // ad: iletide hangi servisin yanıt vermediği söylenir ("plan servisi", "TKGM parsel servisi").
  // sinyal: dolum iptal edilince (form temizlendi, yeni dolum başladı, belge silindi) istek de kesilir.
  async function jsonAl(url, { yontem = 'GET', govde = null, basliklar = undefined, zaman = ZAMAN_ASIMI, sinyal = null, ad = 'servis' } = {}) {
    const ctrl = new AbortController();
    let zamanDoldu = false;
    const t = setTimeout(() => { zamanDoldu = true; ctrl.abort(); }, zaman);
    const kes = () => ctrl.abort();
    if (sinyal) { if (sinyal.aborted) ctrl.abort(); else sinyal.addEventListener('abort', kes, { once: true }); }
    try {
      const r = await fetch(url, { method: yontem, headers: basliklar, body: govde, signal: ctrl.signal, credentials: 'omit' });
      if (!r.ok) {
        let metin = '';
        try { metin = (await r.text()).slice(0, 600); } catch (e) { /* gövde okunamadı */ }
        throw Object.assign(new Error(`${ad} HTTP ${r.status} döndü`), { durumKodu: r.status, govde: metin });
      }
      if (!/json/i.test(r.headers.get('content-type') || '')) throw new Error(`${ad} veri yerine bir sayfa döndü (bakım ya da geçici engel olabilir)`);
      return await r.json();
    } catch (e) {
      if (e && e.name === 'AbortError') {
        if (zamanDoldu) throw new Error(`${ad} ${Math.round(zaman / 1000)} saniyede yanıt vermedi (zaman aşımı)`);
        throw Object.assign(new Error('sorgu iptal edildi'), { iptal: true });
      }
      if (e instanceof TypeError) throw new Error(`${ad} yanıt vermiyor (bağlantı kurulamadı; ağ ya da tarayıcı engeli)`);
      throw e;
    } finally {
      clearTimeout(t);
      if (sinyal) sinyal.removeEventListener('abort', kes);
    }
  }
  async function abbSorgu(yol, secenek) {
    const j = await jsonAl(ABB + yol + '/query', {
      yontem: 'POST', govde: abbSorguGovdesi(secenek), zaman: secenek.zaman || ZAMAN_ASIMI, sinyal: secenek.sinyal, ad: 'plan servisi',
    });
    if (j && j.error) throw new Error(`plan servisi hata verdi (${temizMetin(j.error.message) || j.error.code})`);
    return j;
  }
  function lsOku(anahtar) { try { return JSON.parse(W.localStorage.getItem(anahtar)); } catch (e) { return null; } }
  function lsYaz(anahtar, deger) { try { W.localStorage.setItem(anahtar, JSON.stringify(deger)); } catch (e) { /* kota/özel kip: önbelleksiz devam */ } }

  // ABB kod→ad sözlükleri: 24 saat bu cihazın localStorage'ında. Biri alınamazsa eksik sözlükle
  // devam edilir (alt kullanım adı zaten kayıtta metin olarak da var) ve önbelleğe yazılmaz.
  // Aynı anda iki dolum (iki belge) aynı indirmeyi paylaşır; indirme dolum iptalinden etkilenmez.
  let sozlukSuren = null;
  function abbSozlukleri() {
    const eski = lsOku(LS_SOZLUK);
    if (eski && eski.t && Date.now() - eski.t < SOZLUK_OMRU) return Promise.resolve(eski);
    if (sozlukSuren) return sozlukSuren;
    sozlukSuren = (async () => {
      const al = (yol) => jsonAl(ABB + yol + '?f=json', { ad: 'plan servisi' });
      const s = await Promise.allSettled([al(KATMAN.uipAda.yol), al(KATMAN.nip5Ada.yol), al(KATMAN.nip25Ada.yol), al(KATMAN.uipMahkeme.yol), al(NIP5_SERVIS)]);
      const deger = (i) => (s[i].status === 'fulfilled' && !(s[i].value && s[i].value.error) ? s[i].value : null);
      if (!deger(0) && eski) return eski;   // ağ yoksa bayat sözlük, hiç yoktan iyidir
      const yeni = {
        t: Date.now(),
        uip: sozlukKur(deger(0)), nip5: sozlukKur(deger(1)), nip25: sozlukKur(deger(2)),
        mahkeme: sozlukKur(deger(3)).mahkeme, kisitKatmanlari: kisitKatmanlariSec(deger(4)),
      };
      if (s.every((x, i) => deger(i))) lsYaz(LS_SOZLUK, yeni);
      return yeni;
    })();
    const bitti = () => { sozlukSuren = null; };
    sozlukSuren.then(bitti, bitti);
    return sozlukSuren;
  }

  function tapu(item) { return (item && item.veri && item.veri.tapuKayit) || {}; }
  function ilIlce(item) { const [il = '', ilce = ''] = String(tapu(item).ilIlce || '').split('/'); return [il.trim(), ilce.trim()]; }
  function adaParsel(item) { const [ada = '', parsel = ''] = String(tapu(item).adaParsel || '').split('/'); return [ada.trim(), parsel.trim()]; }
  function ankaraMi(item) { return asciiUst(ilIlce(item)[0]) === 'ANKARA'; }

  // TKGM koordinat sorgusu: mahalle kimliği (derin bağlantı) ve gerekirse parsel geometrisi.
  // Merkez içbükey parselde dışarı düşebilir: ada/parsel tutmazsa parsel içi örnek noktalar denenir.
  // TKGM'nin günlük sorgu sınırı dar: aynı belge için yanıt bu sayfa açıkken bellekte tutulur
  // (geometri SAKLANMAZ), süren istek paylaşılır, hata alınınca bir süre yeniden sorulmaz.
  const TKGM_BELLEK = new Map();   // item.id → { mahalleId, ilceId, ilId, eslesti, geometry }
  const TKGM_SUREN = new Map();    // item.id → süren istek
  let tkgmBekle = 0, tkgmSonHata = '';
  function tkgmOnbellek(item) { const t = lsOku(LS_TKGM); return (t && item && t[item.id]) || null; }
  function tkgmOnbellekYaz(item, kayit) {
    const t = lsOku(LS_TKGM) || {};
    t[item.id] = { mahalleId: kayit.mahalleId, ilceId: kayit.ilceId, ilId: kayit.ilId, eslesti: kayit.eslesti, t: Date.now() };
    const anahtarlar = Object.keys(t);
    if (anahtarlar.length > 300) anahtarlar.sort((a, b) => (t[a].t || 0) - (t[b].t || 0)).slice(0, anahtarlar.length - 300).forEach((k) => delete t[k]);
    lsYaz(LS_TKGM, t);
  }
  function tkgmKaydi(item) { return tkgmOnbellek(item) || TKGM_BELLEK.get(item.id) || null; }
  function tkgmHataMetni(e) {
    if (e && e.durumKodu === 403) {
      return /limit|sınır/i.test(e.govde || '') ? 'TKGM günlük sorgu sınırı dolmuş görünüyor (HTTP 403)' : 'TKGM isteği reddetti (HTTP 403)';
    }
    return (e && e.message) || 'TKGM parsel servisi yanıt vermedi';
  }
  function tkgmKimlik(item) {
    const k = item && item.konum;
    if (!k || !k.merkez) return Promise.resolve(null);
    if (TKGM_BELLEK.has(item.id)) return Promise.resolve(TKGM_BELLEK.get(item.id));
    if (TKGM_SUREN.has(item.id)) return TKGM_SUREN.get(item.id);
    if (Date.now() < tkgmBekle) return Promise.reject(new Error(`${tkgmSonHata}; birkaç dakika sonra yeniden deneyin`));
    const soz = (async () => {
      const [ada, parsel] = adaParsel(item);
      const noktalar = [[k.merkez.lat, k.merkez.lon], ...(Array.isArray(k.points) ? k.points.slice(1, 3) : [])];
      let ilk = null;
      for (const [lat, lon] of noktalar) {
        if (!Number.isFinite(+lat) || !Number.isFinite(+lon)) continue;
        let j;
        try { j = await jsonAl(`${TKGM_KOORDINAT}${+lat}/${+lon}/`, { ad: 'TKGM parsel servisi' }); }
        catch (e) { tkgmSonHata = tkgmHataMetni(e); tkgmBekle = Date.now() + TKGM_BEKLEME; throw new Error(tkgmSonHata); }
        const p = j && j.properties;
        if (!p) continue;
        const eslesti = String(p.adaNo) === ada && String(p.parselNo) === parsel;
        const kayit = { mahalleId: p.mahalleId, ilceId: p.ilceId, ilId: p.ilId, eslesti, geometry: eslesti ? j.geometry : null };
        if (eslesti) { TKGM_BELLEK.set(item.id, kayit); return kayit; }
        ilk = ilk || kayit;
      }
      if (ilk) TKGM_BELLEK.set(item.id, ilk);
      return ilk;
    })();
    TKGM_SUREN.set(item.id, soz);
    const bitti = () => { TKGM_SUREN.delete(item.id); };
    soz.then(bitti, bitti);
    return soz;
  }
  // Parsel sınırı: konumdaki geometri; yoksa (ana sayfa çok büyük geometriyi saklamaz) TKGM'den.
  // Hata TKGM'den geldiyse ileti bunu söyler (kaynak: 'tkgm'), Ankara BB'ye yüklenmez.
  // Sınır bilinmiyorsa işaretlenen noktanın çevresindeki 2 m'lik kare sorulur: o noktanın plan bilgisi gelir
  function noktaKaresi({ lat, lon }) {
    const y = 1 / 111320, x = y / Math.cos((lat * Math.PI) / 180);
    const h = [[lon - x, lat - y], [lon - x, lat + y], [lon + x, lat + y], [lon + x, lat - y], [lon - x, lat - y]];
    return Object.assign([h], { noktadan: true });
  }
  // Noktadan gelen öneride pay ve alan parsele ait değildir; yazılmaz ve bu söylenir
  function noktaOnerisi(oneri) {
    oneri.fonksiyonlar = (oneri.fonksiyonlar || []).map((f) => ({ ...f, oran: null, alan: null }));
    oneri.planDisiOran = null;
    oneri.kisitlar = (oneri.kisitlar || []).filter((k) => !/plan adası dışında/.test(k));
    if (oneri.kisitSorgu) oneri.kisitSorgu = { ...oneri.kisitSorgu, nokta: true };
    oneri.notlar = ['Parsel sınırı yüklenmediği için yalnız işaretlenen noktanın plan bilgisi alındı; parselin başka bölümü farklı fonksiyonda olabilir. Sınır için parsel dosyasını ekleyin.', ...(oneri.notlar || []).filter((n) => !/Parselin yaklaşık %|farklı plan fonksiyonuna giriyor/.test(n))];
    return oneri;
  }
  async function parselHalkalari(item) {
    if (item.konum && item.konum.geometry) {
      const h = esriHalkalar(item.konum.geometry);
      if (h.length) return h;
    }
    if (!tkgmAcik()) {
      const m = item.konum && item.konum.merkez;
      if (m) return noktaKaresi(m);
      throw Object.assign(new Error('parsel konumu yok; “Konum ve Parsel Bilgisi” bölümünden ekleyin'), { kaynak: 'tkgm' });
    }
    let k;
    try { k = await tkgmKimlik(item); }
    catch (e) { throw Object.assign(new Error(`parsel sınırı TKGM’den alınamadı — ${e.message}`), { kaynak: 'tkgm' }); }
    const h = k && k.geometry ? esriHalkalar(k.geometry) : [];
    if (h.length) return h;
    throw Object.assign(new Error(k ? 'TKGM koordinat sorgusu bu ada/parseli döndürmedi, parsel sınırı alınamadı' : 'parsel konumu yok'), { kaynak: 'tkgm' });
  }

  // ===========================================================================
  // Arayüz
  // ===========================================================================
  // Sorgular belgeye aittir, görünüme değil. Ana sayfa bölümü her çizimde (belge değiştirme, başka bir
  // eklentinin TakbisEk.yenile() çağrısı, belge silme/yükleme) baştan kurar ve eski DOM kopar. Süren
  // bir sorgunun sonucu, o anda açık olan görünüme (varsa) yazılır; yeni görünüm de süren sorguyu bilir
  // (düğme meşgul, kısıt bekleniyor). Böylece ekranda görünmeyen bir değer bayat bir görünümden
  // rapora sızmaz, bayat görünümde yapılan düzenleme de yeni veriyi ezmez.
  const DURUMLAR = new Map();     // item.id → son sorgu iletisi { tur, metin } (yeniden çizimde kalır)
  const ISLER = new Map();        // item.id → { no, dolduruluyor, kisitBekleniyor, iptal, tkgmHata }
  const GORUNUMLER = new Map();   // item.id → son bağlanan görünüm { item, kok, v, sonKayit, zamanlayici }
  function isAl(id) {
    let s = ISLER.get(id);
    if (!s) ISLER.set(id, (s = { no: 0, dolduruluyor: false, kisitBekleniyor: false, iptal: null, tkgmHata: '' }));
    return s;
  }
  function canliGorunum(id) {
    const d = GORUNUMLER.get(id);
    return d && d.kok && d.kok.isConnected ? d : null;
  }
  const Y = () => (W.TakbisEk && W.TakbisEk.yardimci) || {};
  const esc = (s) => (Y().esc ? Y().esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const ic = (ad) => (Y().ic ? Y().ic(ad) : '');
  const kimlik = (anahtar) => 'imar-' + anahtar.replace(/\./g, '-');

  // Bir bölgeyi yeniden çizer; odak oradaysa aynı kimlikli öğeye imleci ve kaydırmasıyla geri döner
  // (arka planda biten sorgu, yazan ya da düğmeye basmış kullanıcının yerini kaybettirmesin)
  function oku(el, ad) { try { return el[ad]; } catch (e) { return null; } }
  const anlam = (s) => String(s).split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
  function odakKoruyarakCiz(kap, html) {
    if (!kap) return;
    const odak = document.activeElement;
    const metinAlani = odak && (odak.tagName === 'TEXTAREA' || (odak.tagName === 'INPUT' && odak.type === 'text'));
    const geri = odak && odak.id && kap.contains(odak)
      ? { id: odak.id, bas: oku(odak, 'selectionStart'), son: oku(odak, 'selectionEnd'), yon: oku(odak, 'selectionDirection'), kaydirma: odak.scrollTop, deger: metinAlani ? odak.value : null }
      : null;
    kap.innerHTML = html;
    if (!geri) return;
    const el = document.getElementById(geri.id);
    if (!el || !kap.contains(el) || el.disabled) return;
    // Yazılan ham metin (ör. "Diğer kısıtlar"da yeni açılan boş satır) veriden kurulan metinle aynı
    // anlamdaysa ham hâli korunur; veri gerçekten değiştiyse (ABB doldurdu) yeni değer kalır
    if (geri.deger != null && el.value !== geri.deger && anlam(el.value) === anlam(geri.deger)) el.value = geri.deger;
    el.focus({ preventScroll: true });
    if (geri.bas != null && typeof el.setSelectionRange === 'function') {
      try { el.setSelectionRange(geri.bas, geri.son, geri.yon || 'none'); } catch (e) { /* seçimi olmayan alan */ }
    }
    if (geri.kaydirma) el.scrollTop = geri.kaydirma;
  }

  function rozetHtml(v, anahtar) {
    if (!otoMu(v.alanKaynak[anahtar])) return '';
    const onay = v.onaylandi, kay = oneriKaynagi(v);
    return ` <span class="imar-rozet${onay ? ' onayli' : ''}" data-imar-rozet="${esc(anahtar)}">${onay ? ic('check') + esc(kay.rozet) : 'öneri'}<span class="imar-gizli"> — ${esc(kay.uzun)}${v.sorguTarihi ? ', ' + esc(v.sorguTarihi) : ''}${onay ? ', uzman onaylı' : ''}</span></span>`;
  }
  function farkEtiketi(a, deger) {
    if (a.t === 'secim') { const s = a.liste.find(([k]) => k === deger); if (s) return s[1]; }
    return deger;
  }
  function alanHtml(v, a) {
    const id = kimlik(a.k);
    const deger = alanDegeri(v, a.k) || '';
    const oneri = otoMu(v.alanKaynak[a.k]);
    const fark = v.abbFarklar[a.k];
    const tarif = [a.t === 'tarih' ? `${id}-ipucu` : '', fark ? `${id}-fark` : ''].filter(Boolean).join(' ');
    const tarifNit = tarif ? ` aria-describedby="${tarif}"` : '';
    let girdi;
    if (a.t === 'secim') {
      const liste = a.liste.slice();
      // Planda listede olmayan bir değer yazıyorsa (ör. "A,B" nizam kodu) seçenek olarak eklenir
      if (deger && !liste.some(([k]) => k === deger)) liste.push([deger, deger]);
      girdi = `<select id="${id}" data-imar-alan="${a.k}"${tarifNit}><option value="">— seçin —</option>${liste.map(([k, ad]) => `<option value="${esc(k)}"${k === deger ? ' selected' : ''}>${esc(ad)}</option>`).join('')}</select>`;
    } else {
      const ekler = [];
      if (a.t === 'sayi') ekler.push(`list="imar-dl-deger"`, 'class="veri"', 'autocomplete="off"', a.ondalik ? 'inputmode="decimal"' : '');
      if (a.t === 'tarih') ekler.push('class="veri"', 'placeholder="gg-aa-yyyy"', 'inputmode="numeric"', 'autocomplete="off"');
      if (a.t === 'metin' && a.veri) ekler.push('class="veri"');
      if (a.t === 'metin' && typeof a.liste === 'string') ekler.push(`list="${a.liste}"`, 'autocomplete="off"');
      girdi = `<input type="text" id="${id}" data-imar-alan="${a.k}" value="${esc(deger)}" ${ekler.filter(Boolean).join(' ')}${tarifNit}>`;
      if (a.t === 'tarih') girdi += `<span class="imar-gizli" id="${id}-ipucu">Gün-ay-yıl biçiminde, ör. 21-04-2025</span>`;
    }
    // Yeniden doldurmada uzmanın değeri korunduysa kaynağın farklı değeri burada, tek tıkla alınabilir
    if (fark) {
      const kisa = esc(oneriKaynagi(v).kisa);
      const goster = farkEtiketi(a, fark);
      const sinif = a.t === 'sayi' || a.t === 'tarih' || a.veri ? ' class="veri"' : '';
      girdi += `<div class="imar-fark" id="${id}-fark"><span>${kisa}: <span${sinif}>${esc(goster)}</span></span>
        <button type="button" class="cv-mini" id="${id}-fark-al" data-imar-fark="${esc(a.k)}" aria-label="${esc(a.e)} için ${kisa} değerini kullan: ${esc(goster)}">Bunu kullan</button></div>`;
    }
    return `<div class="imar-alan${a.genis ? ' genis' : ''}${oneri ? ' oneri' : ''}" data-imar-kutu="${a.k}">
      <label class="imar-etiket" for="${id}">${esc(a.e)}${rozetHtml(v, a.k)}</label>${girdi}</div>`;
  }
  function baglantiGirdisi(item) {
    const [il, ilce] = ilIlce(item), [ada, parsel] = adaParsel(item);
    const m = item.konum && item.konum.merkez;
    const tkgm = tkgmKaydi(item);
    return { il, ilce, ada, parsel, mahalleId: tkgm && tkgm.mahalleId, lat: m ? m.lat : null, lon: m ? m.lon : null };
  }
  function durumIcHtml(item) {
    const d = DURUMLAR.get(item.id);
    if (!d) return '';
    if (d.tur === 'yukleniyor') return `<span class="spin mini" aria-hidden="true"></span> <span>${esc(d.metin)}</span>`;
    if (d.tur === 'hata') return `${ic('warn')}<span class="err">${esc(d.metin)}</span>`;
    if (d.tur === 'uyari') return `${ic('warn')}<span class="imar-dikkat">${esc(d.metin)}</span>`;
    return `<span>${esc(d.metin)}</span>`;
  }
  function kaynaklarHtml(item) {
    const is = isAl(item.id);
    const baglantilar = derinBaglantilar(baglantiGirdisi(item));
    const linkler = baglantilar.map((b) => `<a href="${esc(b.url)}" target="_blank" rel="noopener"${b.tur === 'belediye' || b.tur === 'eplan' ? ' data-imar-belediye' : ''}>${ic(b.tur === 'tkgm' ? 'map' : 'bank')} ${esc(b.ad)}<span class="imar-gizli"> (yeni sekmede açılır)</span></a>`).join('');
    const notlar = baglantilar.filter((b) => b.not).map((b) => `<li><b>${esc(b.ad)}:</b> ${esc(b.not)}</li>`);
    let dugme = '';
    if (ankaraMi(item)) {
      const k = item.konum;
      const hazir = !!(k && (k.geometry || k.merkez));
      const sebep = hazir ? '' : !tkgmAcik() ? 'Önce “Konum ve Parsel Bilgisi” bölümünde parselin konumunu ekleyin.' : (item.konumHata ? 'Parsel konumu alınamadı; “Konum ve Parsel Bilgisi” bölümünden tekrar deneyin.' : 'Parsel konumu TKGM’den bekleniyor…');
      // Sorgu sürerken düğme odağı kaybetmesin diye aria-disabled (disabled değil): yanıt gelince
      // klavye kullanıcısı aynı yerde kalır; ikinci tıklama yok sayılır
      dugme = `<button type="button" class="copybtn wide" id="imar-doldur" data-imar-eylem="doldur"${hazir ? '' : ' disabled'}${is.dolduruluyor ? ' aria-disabled="true"' : ''} aria-describedby="imar-doldur-not">${ic('search')} Ankara BB planlarından doldur</button>`;
      notlar.unshift(`<li id="imar-doldur-not">${sebep ? esc(sebep) + ' ' : ''}Otomatik doldurma Ankara Büyükşehir Belediyesi’nin herkese açık plan servisini sorgular; servise yalnız parselin sınır koordinatları gider. Gelen değerler öneridir.</li>`);
    } else if (belediyeServisi(...ilIlce(item))) {
      const ad = belediyeServisi(...ilIlce(item));
      const hazir = belediyeGirdisi(item) !== null;
      dugme = `<button type="button" class="copybtn wide" id="imar-doldur" data-imar-eylem="doldur"${hazir ? '' : ' disabled'}${is.dolduruluyor ? ' aria-disabled="true"' : ''} aria-describedby="imar-doldur-not">${ic('search')} ${esc(ad)} e-İmar’dan doldur</button>`;
      notlar.unshift(`<li id="imar-doldur-not">${hazir ? '' : 'Belgede mahalle, ada ya da parsel okunamadı; formu elle doldurun. '}Otomatik doldurma ${esc(ad)}’nin herkese açık e-İmar sayfasını sunucumuz aracılığıyla sorgular; belediyeye yalnız ada ve parsel gider. Gelen değerler öneridir.</li>`);
    } else {
      const ilceler = Object.values(BELEDIYE_SERVIS).map((x) => x.replace(/ Belediyesi$/, '')).join(', ');
      notlar.push(`<li>Otomatik doldurma şimdilik Ankara Büyükşehir sınırlarında ve şu ilçelerde var: ${esc(ilceler)}. Diğer yerlerde belediyenin sonucunu aşağıya yapıştırın; alanlar dolar.</li>`);
    }
    // TKGM mahalle kimliği alınamadıysa Parsel Sorgu bağlantısının neden koordinatlı olduğu söylenir
    if (is.tkgmHata && item.konum && item.konum.merkez && !(tkgmKaydi(item) || {}).mahalleId) {
      notlar.push(`<li><b>TKGM:</b> mahalle kimliği alınamadı — ${esc(is.tkgmHata)}. Parsel Sorgu bağlantısı bu yüzden koordinatla açılır.</li>`);
    }
    return `<div class="imar-ust-satir"><span class="etiket">Resmî kaynaklar</span>${dugme}</div>
      <div class="konum-links imar-linkler">${linkler}</div>
      <ul class="imar-notlar">${notlar.join('')}</ul>
      <div class="imar-durum" role="status" aria-live="polite">${durumIcHtml(item)}</div>`;
  }
  // Belediyenin sonucunu kullanıcı getirir: kopyalanan metin ya da PDF. Okuma tarayıcıdadır (imar-belge.mjs).
  function belgeAlaniHtml(item, v) {
    const oto = ankaraMi(item) || !!belediyeServisi(...ilIlce(item));
    return `<details class="imar-belge"${!oto && !icerikVarMi(v) ? ' open' : ''}><summary>Belediyenin sonucundan doldur</summary>
      <p id="imar-belge-not">Belediyenin imar sayfasında parseli sorgulayın. Çıkan sayfanın tümünü kopyalayıp (Ctrl+A, Ctrl+C) kutuya yapıştırın ya da elinizdeki imar durumu PDF’ini seçin. Buradaki bağlantıyla gidip sonucu kopyaladıysanız bu sekmeye dönmeniz yeter; tarayıcı pano izni isterse “İzin ver” deyin. Metin ve PDF bu cihazda okunur, sunucuya gönderilmez.</p>
      <div class="imar-belge-giris">
        <textarea data-imar-belge-metin rows="2" aria-label="Belediyenin imar sonucu" aria-describedby="imar-belge-not" placeholder="Kopyaladığınız sonucu buraya yapıştırın"></textarea>
        <button type="button" class="copybtn wide" data-imar-eylem="belge-pdf">${ic('file')} PDF seç</button>
        <input type="file" class="rr-ignore" accept="application/pdf,.pdf" data-imar-belge-pdf hidden>
      </div></details>`;
  }
  function oneriHtml(v, item) {
    const n = oneriSayisi(v);
    const abbKisitVar = otoMu(v.alanKaynak.kisitlar);
    const kay = oneriKaynagi(v);
    const ks = v.kisitSorgu;
    // Kısıt sayımı bu sayfada hâlâ sürüyorsa onay beklenir: kısıtlar gelmeden "kontrol ettim" denmesin
    const bekliyor = ks.durum === 'bekliyor' && !!(item && isAl(item.id).kisitBekleniyor);
    const kisitSatiri = kisitSorguMetni(ks, bekliyor);
    const farkSayisi = Object.keys(v.abbFarklar).length;
    if (!n && !abbKisitVar && !v.abbNotlari.length && !kisitSatiri && !farkSayisi) return '';
    const maddeler = v.abbNotlari.map((x) => `<li>${esc(x)}</li>`);
    if (farkSayisi) maddeler.push(`<li>${farkSayisi} alanda sizin girdiğiniz değer korundu; ${esc(kay.kisa)} kaynağındaki farklı değer alanın altında, “Bunu kullan” ile alınabilir.</li>`);
    if (kisitSatiri) {
      const eksik = ks.durum === 'hata' || ks.durum === 'kismi' || (ks.durum === 'bekliyor' && !bekliyor);
      maddeler.push(`<li id="imar-kisit-durum" class="imar-kisit-durum${eksik ? ' eksik' : ''}">${bekliyor ? '<span class="spin mini" aria-hidden="true"></span> ' : ''}${eksik ? ic('warn') : ''}<span>${esc(kisitSatiri)}</span></li>`);
    }
    const onayGerekir = n > 0 || abbKisitVar;
    return `<div class="imar-oneri">
      <p>${n ? `<span class="imar-rozet${v.onaylandi ? ' onayli' : ''}" data-imar-rozet-kutu>${v.onaylandi ? ic('check') + esc(kay.rozet) : 'öneri'}</span> ${n} alan ${esc(kay.uzundan)} dolduruldu${v.sorguTarihi ? ` (sorgu: <span class="veri">${esc(v.sorguTarihi)}</span>)` : ''}. Değerleri plan ve plan notlarıyla karşılaştırın; düzelttiğiniz alanın rozeti kalkar.` : `${esc(kay.uzun)} notları:`}</p>
      ${v.oneriBaglantilar.length ? `<div class="konum-links imar-linkler">${v.oneriBaglantilar.map((b) => `<a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">${ic('file')} ${esc(b.ad)}<span class="imar-gizli"> (yeni sekmede açılır)</span></a>`).join('')}</div>` : ''}
      ${maddeler.length ? `<ul class="imar-oneri-notlar">${maddeler.join('')}</ul>` : ''}
      ${onayGerekir ? `<label class="imar-onay"><input type="checkbox" id="imar-onay" data-imar-onay${v.onaylandi ? ' checked' : ''}${bekliyor ? ' disabled aria-describedby="imar-kisit-durum"' : ''}> Önerilen değerleri kontrol ettim, doğru.</label>` : ''}
    </div>`;
  }
  function mahkemeHtml(v) {
    if (!v.mahkemeUyari) return '';
    return `<div class="plaka">${ic('warn')}<div><b>Plan hakkında yargı kaydı var: ${esc(v.plan.mahkemeDurumu || 'ayrıntı servisten alınamadı')}</b>
      <span class="alt">Mahkeme kararı planın uygulanmasını etkileyebilir; güncel durumu ilgili belediyeden teyit edin.</span></div></div>`;
  }
  function fonksiyonTablosuHtml(v) {
    const disarida = v.planDisiOran != null && v.planDisiOran >= PAY_ESIGI;
    // Tek fonksiyon varken plan dışı pay gösteriliyorsa fonksiyonun kendi payı da yazılır
    const satirlar = v.fonksiyonlar.length > 1 || disarida ? v.fonksiyonlar : [];
    if (!satirlar.length && !disarida) return '';
    const m2 = (x) => (x == null ? '' : ` <span class="imar-alan-m2">≈ ${Math.round(x).toLocaleString('tr-TR')} m²</span>`);
    const govde = satirlar.map((f) => `<tr><td>${esc(fonksiyonMetni(f) || '—')}</td><td class="veri">${f.oran == null ? '—' : '%' + esc(yuzde(f.oran))}${m2(f.alan)}</td>
      <td class="veri">${esc(f.taks || '—')}</td><td class="veri">${esc(f.kaks || f.emsal || '—')}</td>
      <td class="veri">${esc([f.katAdedi ? f.katAdedi + ' kat' : '', f.hmax ? 'Hmax ' + birimli(f.hmax, 'm') : ''].filter(Boolean).join(', ') || '—')}</td><td>${esc(f.yapiNizami || '—')}</td></tr>`).join('')
      + (disarida ? `<tr><td>Plan adası dışı (yol, meydan vb.)</td><td class="veri">%${esc(yuzde(v.planDisiOran))}</td><td colspan="4">—</td></tr>` : '');
    return `<div class="imar-tablo"><span class="etiket blok">Parselle kesişen plan fonksiyonları (yaklaşık pay)</span>
      <table><thead><tr><th scope="col">Fonksiyon</th><th scope="col">Pay</th><th scope="col">TAKS</th><th scope="col">KAKS / Emsal</th><th scope="col">Kat / Hmax</th><th scope="col">Nizam</th></tr></thead><tbody>${govde}</tbody></table></div>`;
  }
  // ABB'nin bulduğu kısıtlar uzmanın serbest metninden AYRI bir grupta, işaretli kutular olarak durur:
  // sonradan gelen kısıt bu gruba eklenir, kullanıcının o an yazdığı "Diğer kısıtlar" alanına dokunulmaz.
  // İşareti kaldırılan ABB kısıtı rapora girmez ama listede kalır.
  function abbKisitHtml(v) {
    const liste = v.abbKisitlar.filter((k) => !KISIT_ONERI.includes(k));
    if (!liste.length) return '';
    const secili = new Set(v.kisitlar);
    return `<span class="imar-etiket" id="imar-abb-kisit-baslik">${esc(oneriKaynagi(v).kisit)}${rozetHtml(v, 'kisitlar')}</span>
      <div class="cv-opts" role="group" aria-labelledby="imar-abb-kisit-baslik">${liste.map((k, i) => `<label class="cv-cat"><input type="checkbox" data-imar-abb-kisit value="${esc(k)}" id="imar-abb-kisit-${i}"${secili.has(k) ? ' checked' : ''}>${esc(k)}</label>`).join('')}</div>`;
  }
  function kisitHtml(v) {
    const secili = new Set(v.kisitlar);
    const abb = new Set(v.abbKisitlar);
    const ciplar = KISIT_ONERI.map((k, i) => `<label class="cv-cat"><input type="checkbox" data-imar-kisit value="${esc(k)}" id="imar-kisit-${i}"${secili.has(k) ? ' checked' : ''}>${esc(k)}</label>`).join('');
    const diger = v.kisitlar.filter((k) => !KISIT_ONERI.includes(k) && !abb.has(k)).join('\n');
    return `<div class="imar-alan genis"><span class="imar-etiket" id="imar-kisit-baslik">Kısıtlar</span>
      <div class="cv-opts" role="group" aria-labelledby="imar-kisit-baslik">${ciplar}</div></div>
      <div class="imar-alan genis imar-abb-kisit" data-imar-abb-kisitlar>${abbKisitHtml(v)}</div>
      <div class="imar-alan genis"><label class="imar-etiket" for="imar-kisit-diger">Diğer kısıtlar (her satıra bir tane)</label>
      <textarea id="imar-kisit-diger" data-imar-kisit-diger rows="3">${esc(diger)}</textarea></div>`;
  }
  function govdeHtml(item, v) {
    const altListe = ALT_ONERI[v.fonksiyon] || [].concat(...Object.values(ALT_ONERI));
    return `<div class="imar">
      <p class="imar-giris">Plan künyesi ve yapılaşma koşulları. Değerleri resmî kaynaklardan doğrulayarak girin; Word raporunda “İmar Durumu” başlığı altında tablo olarak yer alır.</p>
      <div class="imar-kaynaklar" data-imar-kaynaklar>${kaynaklarHtml(item)}</div>
      ${belgeAlaniHtml(item, v)}
      <div data-imar-oneri>${oneriHtml(v, item)}</div>
      ${mahkemeHtml(v)}
      ${fonksiyonTablosuHtml(v)}
      <fieldset class="imar-grup"><legend>Plan künyesi</legend>
        <div class="imar-izgara">${KUNYE_ALANLARI.map((a) => alanHtml(v, a)).join('')}</div>
        ${v.plan.digerPlanlar.length ? `<details class="imar-diger"><summary>Parselle kesişen diğer plan kayıtları (${v.plan.digerPlanlar.length})</summary><ul>${v.plan.digerPlanlar.map((p) => `<li>${esc(p.ad)}${p.onayTarihi ? ` — onay <span class="veri">${esc(p.onayTarihi)}</span>` : ''}${p.meclisKarar ? `; ${esc(p.meclisKarar)}` : ''}</li>`).join('')}</ul></details>` : ''}
      </fieldset>
      <fieldset class="imar-grup"><legend>Yapılaşma koşulları</legend>
        <div class="imar-izgara">${KOSUL_ALANLARI.map((a) => alanHtml(v, a)).join('')}</div>
        <p class="imar-ipucu">KAKS ile emsal aynı katsayıdır; planda hangisi yazıyorsa onu girin. Sayısal alanlara “Serbest” ya da “Geçerli değil” de yazılabilir. Boş bırakılan alan raporda “${BOS_METIN}” olarak yazılır.</p>
      </fieldset>
      <fieldset class="imar-grup"><legend>Plan notları ve kısıtlar</legend>
        <div class="imar-izgara">
          <div class="imar-alan genis${otoMu(v.alanKaynak.planNotlari) ? ' oneri' : ''}"><label class="imar-etiket" for="imar-planNotlari">Plan notları (parsele uygulanan maddeler; her madde ayrı satırda)</label>
            <textarea id="imar-planNotlari" data-imar-alan="planNotlari" rows="4">${esc(v.planNotlari)}</textarea></div>
          <div class="imar-sarmal" data-imar-kisitlar>${kisitHtml(v)}</div>
        </div>
      </fieldset>
      <div class="imar-alt">
        <label class="imar-anahtar"><span class="switch"><input type="checkbox" data-imar-rapora${v.rapora ? ' checked' : ''}><span class="sl"></span></span><span>Word raporuna ekle</span></label>
        <button type="button" class="cv-mini imar-temizle" data-imar-eylem="temizle">Formu temizle</button>
      </div>
      <p class="imar-uyari">${ic('scale')}<span><b>${esc(UYARI)}</b> Girdiğiniz değerler yalnız bu cihazın tarayıcısında, belgeyle birlikte saklanır; sunucuya yalnız Word raporu oluşturulurken gönderilir ve orada saklanmaz.</span></p>
      <datalist id="imar-dl-deger">${DEGER_ONERI.map((d) => `<option value="${esc(d)}"></option>`).join('')}</datalist>
      <datalist id="imar-dl-alt">${altListe.map((d) => `<option value="${esc(d)}"></option>`).join('')}</datalist>
    </div>`;
  }

  // --- Veri, kayıt ve görünüm güncelleme ---
  // Yazarken kayıt 400 ms ertelenir. Bu arada başka bir yazıcı (form temizleme, arka planda biten
  // sorgu, dışarıdan TakbisEk.veriYaz) daha yeni bir nesne yazdıysa eski kopya onu EZMEZ.
  function kaydet(d, gecikme) {
    clearTimeout(d.zamanlayici);
    d.zamanlayici = null;
    const yaz = () => {
      d.zamanlayici = null;
      const kayitli = d.item.ekler && d.item.ekler.imar;
      if (kayitli !== d.sonKayit && kayitli !== d.v) { d.v = imarNormalize(kayitli); d.sonKayit = kayitli; return; }
      d.v.kaynak = kaynakHesapla(d.v);
      if (W.TakbisEk && W.TakbisEk.veriYaz) W.TakbisEk.veriYaz(d.item, 'imar', d.v);
      d.sonKayit = d.v;
    };
    if (gecikme) d.zamanlayici = setTimeout(yaz, gecikme); else yaz();
  }
  // Görünümün bekleyen (ertelenmiş) kaydını hemen yapar: yeniden çizimden ve rapor verisinden önce
  function bekleyenKaydiYap(item) {
    const d = item && GORUNUMLER.get(item.id);
    if (d && d.zamanlayici) kaydet(d, 0);
  }
  // Görünümün çalışma kopyası; tek kaynak item.ekler.imar'dır, başkası yeni nesne yazdıysa ondan yenilenir
  function guncelDurumVerisi(d) {
    const kayitli = d.item.ekler && d.item.ekler.imar;
    if (kayitli !== d.sonKayit && kayitli !== d.v) {
      clearTimeout(d.zamanlayici);
      d.zamanlayici = null;
      d.v = imarNormalize(kayitli);
      d.sonKayit = kayitli;
    }
    return d.v;
  }
  // Belgenin güncel verisi: açık görünüm varsa onun (ekrandaki) kopyası, yoksa kayıt
  function guncelVeri(item) {
    const d = canliGorunum(item.id);
    return d ? guncelDurumVerisi(d) : imarNormalize(item.ekler && item.ekler.imar);
  }
  // Arka planda biten işin sonucu: kayda yazılır, açık görünüm varsa onun kopyası da bu olur
  function veriKaydet(item, v) {
    v.kaynak = kaynakHesapla(v);
    const d = canliGorunum(item.id);
    if (d) { clearTimeout(d.zamanlayici); d.zamanlayici = null; d.v = v; }
    if (W.TakbisEk && W.TakbisEk.veriYaz) W.TakbisEk.veriYaz(item, 'imar', v);
    if (d) d.sonKayit = v;
    if (typeof document !== 'undefined' && document.dispatchEvent) document.dispatchEvent(new CustomEvent('takbis:imar', { detail: { id: item.id } }));
  }
  function dugmeyiGuncelle(d) {
    const b = d.kok.querySelector('[data-imar-eylem="doldur"]');
    if (!b) return;
    if (isAl(d.item.id).dolduruluyor) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  }
  function durumYaz(item, tur, metin) {
    if (tur) DURUMLAR.set(item.id, { tur, metin }); else DURUMLAR.delete(item.id);
    const d = canliGorunum(item.id);
    if (!d) return;
    const el = d.kok.querySelector('.imar-durum');
    if (el) el.innerHTML = durumIcHtml(item);
    dugmeyiGuncelle(d);
  }
  function govdeYenile(d) { odakKoruyarakCiz(d.kok.querySelector('.ek-govde'), govdeHtml(d.item, d.v)); }
  function kaynaklariYenile(d) { odakKoruyarakCiz(d.kok.querySelector('[data-imar-kaynaklar]'), kaynaklarHtml(d.item)); }
  function oneriBilgisiniYenile(d) { odakKoruyarakCiz(d.kok.querySelector('[data-imar-oneri]'), oneriHtml(d.v, d.item)); }
  function abbKisitlariYenile(d) { odakKoruyarakCiz(d.kok.querySelector('[data-imar-abb-kisitlar]'), abbKisitHtml(d.v)); }
  // Onay değişince bütün alan rozetleri birlikte değişir (kesik kenar öneri, düz kenar onaylı)
  function rozetleriYenile(d) {
    d.kok.querySelectorAll('[data-imar-rozet]').forEach((r) => {
      const yeni = rozetHtml(d.v, r.dataset.imarRozet).trim();
      if (yeni) r.outerHTML = yeni; else r.remove();
    });
  }
  function rozetiKaldir(d, anahtar) {
    d.kok.querySelectorAll(`[data-imar-rozet="${CSS.escape(anahtar)}"]`).forEach((r) => r.remove());
    const kutu = d.kok.querySelector(`[data-imar-kutu="${CSS.escape(anahtar)}"]`);
    if (kutu) kutu.classList.remove('oneri');
  }
  // Kısıt listesi ekrandan kurulur: hazır kutular + ABB kutuları + serbest satırlar. Ekranda henüz
  // kutusu olmayan (arka planda yeni gelmiş) ABB kısıtı korunur; yani yazma sırasında kaybolmaz.
  function kisitlariDomdanKur(d, v) {
    const kok = d.kok;
    const hazir = [...kok.querySelectorAll('[data-imar-kisit]:checked')].map((c) => c.value);
    const abbKutular = [...kok.querySelectorAll('[data-imar-abb-kisit]')];
    const gorunen = new Set([...abbKutular.map((c) => c.value), ...KISIT_ONERI]);
    const bekleyen = v.kisitlar.filter((k) => v.abbKisitlar.includes(k) && !gorunen.has(k));
    const diger = ((kok.querySelector('[data-imar-kisit-diger]') || {}).value || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return [...new Set([...hazir, ...abbKutular.filter((c) => c.checked).map((c) => c.value), ...bekleyen, ...diger])];
  }

  function alanDegisti(d, el, kesin) {
    const v = guncelDurumVerisi(d);
    if (el.matches('[data-imar-alan]')) {
      const anahtar = el.dataset.imarAlan;
      alanYaz(v, anahtar, el.value);
      if (otoMu(v.alanKaynak[anahtar])) {
        // Uzman otomatik değeri değiştirdi ya da sildi: yeniden doldurmada bu alan korunur
        v.alanKaynak[anahtar] = 'elle';
        rozetiKaldir(d, anahtar);
        oneriBilgisiniYenile(d);
      }
      if (anahtar === 'fonksiyon') {
        const dl = d.kok.querySelector('#imar-dl-alt');
        if (dl) dl.innerHTML = (ALT_ONERI[el.value] || []).map((x) => `<option value="${esc(x)}"></option>`).join('');
      }
      kaydet(d, kesin ? 0 : 400);
    } else if (el.matches('[data-imar-kisit], [data-imar-abb-kisit], [data-imar-kisit-diger]')) {
      const onceki = v.alanKaynak.kisitlar;
      v.kisitlar = kisitlariDomdanKur(d, v);
      kisitKaynaginiGuncelle(v);
      if (v.alanKaynak.kisitlar !== onceki) { abbKisitlariYenile(d); oneriBilgisiniYenile(d); }
      kaydet(d, kesin ? 0 : 400);
    } else if (el.matches('[data-imar-onay]') && kesin) {
      v.onaylandi = el.checked;
      rozetleriYenile(d);
      oneriBilgisiniYenile(d);
      kaydet(d, 0);
    } else if (el.matches('[data-imar-rapora]') && kesin) {
      v.rapora = el.checked;
      kaydet(d, 0);
    }
  }
  // "Bunu kullan": uzmanın değeri yerine kaynağın farklı değeri alınır (öneri rozetiyle)
  function farkiUygula(d, anahtar) {
    const v = guncelDurumVerisi(d);
    const deger = v.abbFarklar[anahtar];
    if (deger == null) return;
    alanYaz(v, anahtar, deger);
    v.alanKaynak[anahtar] = v.oneriKaynak || 'ankara-abb';
    delete v.abbFarklar[anahtar];
    kaydet(d, 0);
    govdeYenile(d);
    const el = document.getElementById(kimlik(anahtar));
    if (el) el.focus();
  }
  function formuTemizle(d) {
    const { item } = d;
    const is = isAl(item.id);
    is.no++;   // süren sorgunun geç gelen sonucu temiz formu doldurmasın
    if (is.iptal) is.iptal.abort();
    Object.assign(is, { iptal: null, dolduruluyor: false, kisitBekleniyor: false });
    clearTimeout(d.zamanlayici);
    d.zamanlayici = null;
    if (W.TakbisEk && W.TakbisEk.veriYaz) W.TakbisEk.veriYaz(item, 'imar', undefined);
    d.v = imarNormalize(null);
    d.sonKayit = undefined;
    DURUMLAR.delete(item.id);
    govdeYenile(d);
  }

  function hataMetni(e) {
    const m = (e && e.message) || 'bilinmeyen hata';
    if (e && e.kaynak === 'tkgm') return `Ankara BB planlarından doldurulamadı: ${m}. Formu resmî kaynaklardan elle doldurabilirsiniz.`;
    return `Ankara BB planları alınamadı: ${m}. Formu resmî kaynaklardan elle doldurabilirsiniz.`;
  }
  // Ankara doldurma. İş belgeye aittir (ISLER): sonuç geldiğinde o belgenin açık görünümü (varsa)
  // güncellenir; görünüm bu arada yeniden çizildiyse yenisi, belge kapalıysa yalnız kayıt.
  async function ankaraDoldur(item) {
    const is = isAl(item.id);
    if (is.dolduruluyor) return;
    if (is.iptal) is.iptal.abort();   // önceki dolumun süren kısıt sayımları boşa çalışmasın
    const iptal = new AbortController();
    const no = ++is.no;
    Object.assign(is, { iptal, dolduruluyor: true, kisitBekleniyor: false });
    durumYaz(item, 'yukleniyor', 'Ankara BB plan servisleri sorgulanıyor…');
    try {
      // Kod sözlükleri (meta veri) plan sorgularıyla aynı anda iner
      const sozluk = abbSozlukleri();
      const halkalar = await parselHalkalari(item);
      const sorgu = (yol, s) => abbSorgu(yol, { ...s, sinyal: iptal.signal });
      const oneri = await ankaraSorgula({ halkalar, sozluk, sorgu, sorguTarihi: bugunGAY(), kisitBekle: false });
      if (no !== is.no) return;   // bu arada form temizlendi, belge silindi ya da yeni dolum başladı
      is.dolduruluyor = false;
      if (oneri && halkalar.noktadan) noktaOnerisi(oneri);
      if (!oneri) {
        iptal.abort();
        is.iptal = null;
        durumYaz(item, 'bilgi', 'Bu parsel için Ankara BB plan servisinde etkin plan kaydı bulunamadı (plan sayısallaştırılmamış ya da parsel yol/kamu alanında olabilir). e-Plan’dan ve belediyeden kontrol edin.');
        return;
      }
      const v = oneriUygula(guncelVeri(item), oneri);
      veriKaydet(item, v);
      const korunan = Object.keys(v.abbFarklar).length;
      const ozet = `${oneriSayisi(v)} alan Ankara BB planlarından önerildi (sorgu: ${oneri.sorguTarihi})`
        + (korunan ? `; ${korunan} alanda sizin girdiğiniz değer korundu` : '');
      is.kisitBekleniyor = true;
      durumYaz(item, 'yukleniyor', `${ozet}. Kısıt katmanları (afet, taşkın, yapı yasağı, koruma kuşakları) sorgulanıyor…`);
      const d = canliGorunum(item.id);
      if (d) govdeYenile(d);
      oneri.kisitSozu.then((sonuc) => kisitlarGeldi(item, is, no, ozet, sonuc));
    } catch (e) {
      if (no !== is.no) return;   // iptal eden (temizleme, yeni dolum, silme) durumu zaten sıfırladı
      iptal.abort();              // süren yan sorgular (kısıt sayımları) boşa çalışmasın
      Object.assign(is, { iptal: null, dolduruluyor: false, kisitBekleniyor: false });
      durumYaz(item, 'hata', hataMetni(e));
    }
  }
  // Belediye e-İmar doldurması (sunucumuz aracılığıyla). Parsel sınırı gerekmez: mahalle, ada ve parsel yeter.
  function belediyeGirdisi(item) {
    const [il, ilce] = ilIlce(item), [ada, parsel] = adaParsel(item);
    const mahalle = temizMetin(tapu(item).mahalleKoy);
    return il && ilce && mahalle && /^\d+$/.test(ada) && /^\d+$/.test(parsel) ? { il, ilce, mahalle, ada, parsel } : null;
  }
  async function belediyeDoldur(item) {
    const is = isAl(item.id), ad = belediyeServisi(...ilIlce(item)), girdi = belediyeGirdisi(item);
    if (is.dolduruluyor || !ad || !girdi) return;
    if (is.iptal) is.iptal.abort();
    const iptal = new AbortController();
    const no = ++is.no;
    Object.assign(is, { iptal, dolduruluyor: true, kisitBekleniyor: false });
    durumYaz(item, 'yukleniyor', `${ad} e-İmar sayfası sorgulanıyor; yanıt 5-10 saniye sürebilir…`);
    try {
      const y = await jsonAl('/api/imar-belediye', {
        yontem: 'POST', basliklar: { 'Content-Type': 'application/json' }, govde: JSON.stringify(girdi), zaman: 45000, sinyal: iptal.signal, ad: 'imar sorgusu',
      });
      if (no !== is.no) return;
      Object.assign(is, { iptal: null, dolduruluyor: false });
      if (!(y.parcalar || []).length) {
        if (y.geometri) konumOner(item, { geometry: y.geometri });   // plan bilgisi yoksa da parselin yeri işe yarar
        durumYaz(item, 'bilgi', `${ad} kaydında bu parsel için plan fonksiyonu görünmüyor (yol, kamu alanı ya da plansız alan olabilir). İmar durumunu belediyeden kontrol edin.`);
        return;
      }
      const v = oneriUygula(guncelVeri(item), belediyeOneriKur(y, bugunGAY(), tapu(item).atYuzolcum));
      veriKaydet(item, v);
      if (y.geometri) konumOner(item, { geometry: y.geometri });
      const korunan = Object.keys(v.abbFarklar).length;
      durumYaz(item, 'tamam', `${oneriSayisi(v)} alan ${ad} e-İmar sayfasından önerildi (sorgu: ${v.sorguTarihi})${korunan ? `; ${korunan} alanda sizin girdiğiniz değer korundu` : ''}. Değerleri kontrol edip onaylayın.`);
      const d = canliGorunum(item.id);
      if (d) govdeYenile(d);
    } catch (e) {
      if (no !== is.no) return;
      Object.assign(is, { iptal: null, dolduruluyor: false });
      let ileti = '';
      try { ileti = JSON.parse(e.govde).error; } catch (x) { /* yanıt bizim ucumuzdan değil */ }
      durumYaz(item, 'hata', ileti || `${ad} imar bilgisi alınamadı: ${(e && e.message) || 'bilinmeyen hata'}. Formu resmî kaynaklardan elle doldurabilirsiniz.`);
    }
  }
  // Belediyenin sonucunda parselin yeri de varsa konum bölümü onunla açılır (belgede konum yoksa)
  function konumOner(item, k) { document.dispatchEvent(new CustomEvent('takbis:konum-onerisi', { detail: { id: item.id, kaynak: 'belediye', ...k } })); }
  // Kullanıcının getirdiği sonuç: oku(modul) → imar-belge.mjs çıktısı. Ağ isteği yoktur (modül dosyası dışında).
  let belgeModulu = null;
  function belgeModuluAl() {
    if (!belgeModulu) {
      belgeModulu = import('/js/imar-belge.mjs');
      belgeModulu.catch(() => { belgeModulu = null; });
    }
    return belgeModulu.catch(() => { throw new Error('Okuyucu yüklenemedi; bağlantınızı kontrol edip yeniden deneyin.'); });
  }
  async function belgedenDoldur(item, oku) {
    const is = isAl(item.id);
    const mesgul = is.dolduruluyor || is.kisitBekleniyor;
    if (!mesgul) durumYaz(item, 'yukleniyor', 'Belediyenin sonucu okunuyor…');
    try {
      const b = { ...await oku(await belgeModuluAl()), belgeden: true };
      const [ada, parsel] = adaParsel(item), uyum = belgeUyumu(b, { il: ilIlce(item)[0], ilce: ilIlce(item)[1], mahalle: temizMetin(tapu(item).mahalleKoy), ada, parsel });
      if (uyum.engel) { durumYaz(item, 'hata', uyum.engel); return; }
      // Geçerli sonuç geldi: süren Ankara/belediye sorgusu bırakılır. Okunamayan metin süren işe dokunmaz.
      if (is.iptal) is.iptal.abort();
      is.no++;
      Object.assign(is, { iptal: null, dolduruluyor: false, kisitBekleniyor: false });
      const v = oneriUygula(guncelVeri(item), belediyeOneriKur({ ...b, dikkat: uyum.uyarilar }, b.belgeTarihi || bugunGAY(), tapu(item).atYuzolcum));
      veriKaydet(item, v);
      const korunan = Object.keys(v.abbFarklar).length;
      durumYaz(item, uyum.uyarilar.length ? 'uyari' : 'tamam', `${oneriSayisi(v)} alan ${oneriKaynagi(v).uzundan} dolduruldu${korunan ? `; ${korunan} alanda sizin girdiğiniz değer korundu` : ''}${uyum.uyarilar.map((u) => `; ${u}`).join('')}. Değerleri kontrol edip onaylayın.`);
      const d = canliGorunum(item.id);
      if (d) govdeYenile(d);
      if (b.konum) konumOner(item, { merkez: b.konum });
    } catch (e) {
      durumYaz(item, 'hata', (e && e.message) || 'Belediyenin sonucu okunamadı.');
    }
  }
  const PDF_SINIR = 25 * 1024 * 1024;
  async function belgePdfOku(modul, dosya) {
    if (dosya.size > PDF_SINIR) throw new Error('PDF çok büyük (en çok 25 MB).');
    const veri = new Uint8Array(await dosya.arrayBuffer());
    if (String.fromCharCode(...veri.subarray(0, 1024)).indexOf('%PDF') < 0) throw new Error('Seçtiğiniz dosya PDF değil.');
    const { pdfjsYukle, GUVENLI_SECENEK } = await import('/js/pdfjs.mjs');
    return modul.pdfdenCoz(veri, await pdfjsYukle(), GUVENLI_SECENEK);
  }

  // Arka planda biten kısıt sayımı: o anki veriye işlenir ve açık görünümde gösterilir
  function kisitlarGeldi(item, is, no, ozet, sonuc) {
    if (no !== is.no) return;
    is.kisitBekleniyor = false;
    is.iptal = null;
    const once = guncelVeri(item);
    const onayliydi = once.onaylandi;
    const eskiAbb = new Set(once.abbKisitlar);
    const v = kisitSonucuUygula(once, sonuc);
    veriKaydet(item, v);
    const yeni = v.abbKisitlar.filter((k) => !eskiAbb.has(k));
    const ks = v.kisitSorgu;
    const kontrol = 'kısıtları e-Plan’dan ya da belediyeden kontrol edin';
    let ek;
    if (ks.durum === 'hata') ek = `kısıt katmanları sorgulanamadı, ${kontrol}`;
    else if (ks.durum === 'kismi') {
      ek = `${ks.hatali ? `${ks.toplam} kısıt katmanından ${ks.hatali} tanesi sorgulanamadı` : 'kısıt katman listesi alınamadı'}`
        + `${ks.bulunan ? ` (yanıt verenlerden ${ks.bulunan} tanesi parselle kesişiyor)` : ''}, eksikler için ${kontrol}`;
    } else ek = ks.bulunan ? `${ks.bulunan} kısıt katmanı parselle kesişiyor` : 'kısıt katmanlarında parselle kesişen kayıt yok';
    const sonu = onayliydi && !v.onaylandi
      ? ' Yeni kısıtlar geldiği için önceki onayınız kaldırıldı; kısıtları kontrol edip yeniden onaylayın.'
      : ' Değerleri kontrol edip onaylayın.';
    durumYaz(item, ks.durum === 'tamam' ? 'tamam' : 'uyari', `${ozet}; ${ek}.${sonu}`);
    const d = canliGorunum(item.id);
    if (!d) return;
    // Hazır listedeki bir kısıtla aynı adı taşıyan ABB kısıtı varsa o kutu da işaretlenir
    d.kok.querySelectorAll('[data-imar-kisit]').forEach((c) => { if (yeni.includes(c.value)) c.checked = true; });
    abbKisitlariYenile(d);
    rozetleriYenile(d);
    oneriBilgisiniYenile(d);
  }

  // Konum sonradan gelir (kullanıcı ekler ya da TKGM yanıt verir): bağlantılar ve düğme tazelenir
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('takbis:konum', (e) => {
      const d = canliGorunum(e.detail && e.detail.id);
      if (!d) return;
      kaynaklariYenile(d);
      mahalleKimligiTamamla(d.item);
    });
  }
  // TKGM mahalle kimliği derin bağlantılar içindir; belge başına bir kez sorulur ve önbelleğe alınır.
  // Alınamazsa nedeni kaynaklar kutusunda söylenir (Parsel Sorgu bağlantısı koordinatlı kalır).
  async function mahalleKimligiTamamla(item) {
    if (!tkgmAcik() || !(item.konum && item.konum.merkez) || tkgmOnbellek(item)) return;
    const is = isAl(item.id);
    let degisti = false;
    try {
      const k = await tkgmKimlik(item);
      if (k && k.mahalleId) { tkgmOnbellekYaz(item, k); degisti = true; }
      if (is.tkgmHata) { is.tkgmHata = ''; degisti = true; }
    } catch (e) {
      degisti = is.tkgmHata !== e.message;
      is.tkgmHata = e.message;
    }
    const d = degisti && canliGorunum(item.id);
    if (d) kaynaklariYenile(d);
  }

  function baglan(item, kok) {
    if (!kok || kok.dataset.imarBagli) return;
    kok.dataset.imarBagli = '1';
    const kayitli = item.ekler && item.ekler.imar;
    const d = { item, kok, v: imarNormalize(kayitli), sonKayit: kayitli, zamanlayici: null };
    GORUNUMLER.set(item.id, d);
    kok.addEventListener('input', (e) => { if (e.target.matches('input[type="text"], textarea')) alanDegisti(d, e.target, false); });
    kok.addEventListener('change', (e) => {
      const pdf = e.target.matches('[data-imar-belge-pdf]') && e.target.files[0];
      if (pdf) { e.target.value = ''; belgedenDoldur(item, (m) => belgePdfOku(m, pdf)); return; }
      alanDegisti(d, e.target, true);
    });
    // Yapıştırma, sürükleyip bırakma ve telefondaki yapıştır menüsü hep 'input' üretir; yazarken beklenir
    let belgeBekle = 0;
    kok.addEventListener('input', (e) => {
      if (!e.target.matches('[data-imar-belge-metin]')) return;
      const metin = e.target.value;
      clearTimeout(belgeBekle);
      if (metin.trim().length > 20) belgeBekle = setTimeout(() => belgedenDoldur(item, (m) => m.metindenCoz(metin, parselNesnesi(item))), /insertText|deleteContent/.test(e.inputType || '') ? 1200 : 50);
    });
    kok.addEventListener('focusout', (e) => {
      const el = e.target;
      if (el.matches && el.matches('[data-imar-alan="plan.onayTarihi"]')) {
        const n = tarihNormalize(el.value);
        if (n !== el.value) { el.value = n; alanDegisti(d, el, true); }
      }
      if (d.zamanlayici) kaydet(d, 0);   // yazarken başka yere geçildiyse beklemeden kaydet
    });
    kok.addEventListener('click', (e) => {
      if (e.target.closest('[data-imar-belediye]')) { panoBekle(item); return; }
      const f = e.target.closest('[data-imar-fark]');
      if (f) { farkiUygula(d, f.dataset.imarFark); return; }
      const b = e.target.closest('[data-imar-eylem]');
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return;
      if (b.dataset.imarEylem === 'doldur') { if (ankaraMi(item)) ankaraDoldur(item); else belediyeDoldur(item); }
      if (b.dataset.imarEylem === 'belge-pdf') { const g = kok.querySelector('[data-imar-belge-pdf]'); if (g) g.click(); }
      if (b.dataset.imarEylem === 'temizle' && W.confirm('İmar formundaki tüm değerler silinsin mi? Bu işlem geri alınamaz.')) formuTemizle(d);
    });
    mahalleKimligiTamamla(item);
  }

  // Bölüm başlığı ikonu: ana sayfanın ikon dizisine bir plan paftası sembolü eklenir (24×24, 1.6 çizgi)
  if (typeof document !== 'undefined' && document.body && !document.getElementById('i-imar')) {
    document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs><symbol id="i-imar" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/><path d="M4 10.5h7V20M11 4v6.5M15 4v9.5h5M15 13.5V20"/></symbol></defs></svg>');
  }
  // Eklenti kendi stilini getirir (sözleşme: index.html'e dokunulmaz)
  if (typeof document !== 'undefined' && document.head && !document.querySelector('link[data-imar-stil]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/css/imar.css'; l.dataset.imarStil = '1';
    document.head.appendChild(l);
  }
  // Sayfa kapanırken yazılmakta olan değer kaybolmasın
  if (typeof W.addEventListener === 'function') {
    W.addEventListener('pagehide', () => { for (const d of GORUNUMLER.values()) if (d.zamanlayici) kaydet(d, 0); });
  }

  // --- Otomatik hazırlık kancaları (js/otomatik.js) ---
  // 'servis': düğmesiz doldurulabilir; 'konum-bekler': Ankara, önce parselin yeri gerekir; 'elle': belediye açık değil
  function otomatikDurumu(item) {
    if (ankaraMi(item)) return item.konum && (item.konum.geometry || item.konum.merkez) ? 'servis' : 'konum-bekler';
    return belediyeServisi(...ilIlce(item)) && belediyeGirdisi(item) ? 'servis' : 'elle';
  }
  async function otomatikDoldur(item) {
    const is = isAl(item.id), once = is.no;
    if (ankaraMi(item)) await ankaraDoldur(item); else await belediyeDoldur(item);
    if (is.no !== once + 1) return { durum: '', ileti: '' };   // başlamadı ya da (konum değişti, sonuç yapıştırıldı) iptal edildi: yapılmış sayılmaz
    const d = DURUMLAR.get(item.id) || {};
    return { durum: d.tur === 'hata' ? 'hata' : d.tur === 'bilgi' ? 'bos' : 'tamam', ileti: d.metin || '' };
  }
  function belediyeBaglantisi(item) {
    const [il, ilce] = ilIlce(item), b = BELEDIYE_ILCE[`${asciiUst(il)}/${asciiUst(ilce)}`] || null;
    if (b) return { ad: b[0], url: b[1], not: b[2] };
    return { ad: 'Bakanlık e-Plan', url: EPLAN_SORGU, not: '' };
  }
  function ozet(item) { const v = guncelVeri(item); return { alan: oneriSayisi(v), kaynak: oneriKaynagi(v).uzundan }; }

  // Belediyenin sayfasına bizden gidilip sonuç kopyalanınca, sekmeye dönüldüğünde panodaki metin okunur.
  // Yalnız bu bağlantıdan sonra, yalnız tarayıcı izin verirse; imar sonucu değilse metne dokunulmaz.
  // Kendiliğinden yalnız bu belgenin ada ve parselini taşıyan sonuç alınır; başarılı dolumdan sonra bekleme biter.
  const PANO_SURE = 30 * 60e3, panoSon = new Map();   // belge → son okunan metin
  let pano = null, panoGenel = '';
  const parselNesnesi = (item) => { const [ada, parsel] = adaParsel(item); return { ada, parsel }; };
  function panoBekle(item) { pano = { item, t: Date.now() }; }
  async function panoyaBak() {
    const p = pano, item = p && p.item;
    if (!p || Date.now() - p.t > PANO_SURE || isAl(item.id).dolduruluyor || !canliGorunum(item.id)) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.clipboard.readText) return;
    let metin = '';
    try { metin = await navigator.clipboard.readText(); } catch (e) { return; }   // izin verilmedi: kutuya yapıştırılabilir
    if (metin.length < 40 || metin === panoSon.get(item.id)) return;
    const aranan = parselNesnesi(item), no = (x) => String(x || '').replace(/^0+(?=\d)/, '');
    let p2;
    try { p2 = (await belgeModuluAl()).metindenCoz(metin, aranan).parsel; } catch (e) { return; }
    const ayni = !!no(aranan.ada) && no(p2.ada) === no(aranan.ada) && no(p2.parsel) === no(aranan.parsel);
    if (!ayni && metin === panoGenel) return;   // önceki belgenin sonucu panoda kalmış
    panoSon.set(item.id, metin); panoGenel = metin;
    if (!p2.ada || !p2.parsel) { durumYaz(item, 'bilgi', 'Kopyaladığınız metinde ada ve parsel yok; doğru parsel olduğu anlaşılamadığı için forma yazılmadı. Sonuç sayfasının tümünü kopyalayın ya da metni aşağıdaki kutuya yapıştırın.'); return; }
    await belgedenDoldur(item, (m) => m.metindenCoz(metin, aranan));
    if (ayni) pano = null;
  }
  if (typeof W.addEventListener === 'function') W.addEventListener('focus', () => { if (pano) setTimeout(panoyaBak, 200); });

  // Konum eklendi, değişti ya da silindi (ana sayfa çağırır)
  function konumDegistiUygula(item) {
    if (!ankaraMi(item)) return;
    const is = isAl(item.id), v = konumDegisti(guncelVeri(item));
    if (is.iptal) is.iptal.abort();
    is.no++;
    Object.assign(is, { iptal: null, dolduruluyor: false, kisitBekleniyor: false });
    if ((DURUMLAR.get(item.id) || {}).tur === 'yukleniyor') durumYaz(item, '');   // iptal edilen sorgunun "sorgulanıyor" yazısı kalmasın
    if (!v) return;
    DURUMLAR.delete(item.id);
    if (icerikVarMi(v) || oneriSayisi(guncelVeri(item))) { veriKaydet(item, v); const d = canliGorunum(item.id); if (d) govdeYenile(d); }
    const o = item.ekler && item.ekler.otomatik;
    if (o && o.imar) W.TakbisEk.veriYaz(item, 'otomatik', { ...o, imar: '', ileti: '' });   // yeni yerde yeniden doldurulsun
  }
  W.TakbisImar = { saf, sabit, konumDegisti: konumDegistiUygula, otomatikDurumu, doldur: otomatikDoldur, doluMu: (item) => icerikVarMi(guncelVeri(item)), ozet, belediyeBaglantisi, panoBekle };
  if (W.TakbisEk && typeof W.TakbisEk.kaydet === 'function') {
    W.TakbisEk.kaydet({
      ad: 'imar', baslik: 'İmar Durumu', ikon: 'imar', yer: 'rapor', sira: 20,
      // Yeniden çizimden önce eski görünümün bekleyen kaydı yapılır: yeni görünüm son yazılanı gösterir
      html: (item) => { bekleyenKaydiYap(item); return govdeHtml(item, imarNormalize(item.ekler && item.ekler.imar)); },
      baglan,
      raporVerisi: (item) => { bekleyenKaydiYap(item); return raporVerisiKur(item && item.ekler && item.ekler.imar); },
      sablonVerisi: (item) => {
        bekleyenKaydiYap(item);
        const v = imarNormalize(item && item.ekler && item.ekler.imar);
        return v.rapora ? sablonVerisiKur(v) : null;
      },
    });
    // Belge silinince ona ait TKGM önbellek kaydı ve süren sorgular da gider (imar verisi item ile silinir)
    W.TakbisEk.dinle('belgeSilindi', ({ id }) => {
      const t = lsOku(LS_TKGM);
      if (t && t[id]) { delete t[id]; lsYaz(LS_TKGM, t); }
      const is = ISLER.get(id);
      if (is) { is.no++; if (is.iptal) is.iptal.abort(); }
      for (const m of [ISLER, DURUMLAR, GORUNUMLER, TKGM_BELLEK]) m.delete(id);
    });
    W.TakbisEk.dinle('gecmisTemizlendi', () => {
      try { W.localStorage.removeItem(LS_TKGM); } catch (e) { /* yoksay */ }
      for (const is of ISLER.values()) { is.no++; if (is.iptal) is.iptal.abort(); }
      for (const m of [ISLER, DURUMLAR, GORUNUMLER, TKGM_BELLEK]) m.clear();
    });
  }
})();
