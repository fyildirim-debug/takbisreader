// Takyidat kuralları: bir kaydın devre etkisi ve ipotek tutarının okunması.
//
// Etki düzeyleri (Tapu Sicili Tüzüğü m. 47-49, İİK m. 91 ve özel kanunlar):
//   yasak   yetkili merciin onayı olmadan rızaî devir yapılmaz
//   sart    izin, rıza ya da ödeme gelirse yapılır
//   baglar  devir yapılır; kayıt alıcıyı da bağlar ya da değeri etkiler (icrai haciz, satış vaadi, intifa…)
//   bilgi   tek başına devri ya da hakkı sınırlamaz
//   incele  tanınmadı: temiz SAYILMAZ, uzman bakar
// Hukuki görüş değil ön ayıklamadır. Sıra önemlidir: ilk eşleşen kural geçerlidir, özel kural genelden öncedir.
// Karşılaştırma ASCII versal metinde yapılır (büyük harfle yazılan "İHTİYATİ" de tanınsın). Kural güncellerken
// dayanağı `not` içinde yazın ve test/takyidat-kural.test.js dosyasına örnek cümle ekleyin. Son gözden geçirme: 1 Ocak 2027.
(function () {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;
  const TR = { 'İ': 'I', 'Ş': 'S', 'Ğ': 'G', 'Ü': 'U', 'Ö': 'O', 'Ç': 'C', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
  const ust = (s) => String(s == null ? '' : s).toLocaleUpperCase('tr-TR').replace(/[İŞĞÜÖÇÂÎÛ]/g, (c) => TR[c]).replace(/['’`´]/g, '').replace(/\s+/g, ' ').trim();

  const KAMU = /VERGI DAIRESI|\bS\. ?G\. ?[MK]\b|\bSGK\b|SOSYAL GUVENLIK|BELEDIYE|MAL MUDURLUGU|DEFTERDARLIK|\b6183\b/;
  // İcra dairesi de kamu kurumu da geçiyorsa (ör. alacaklısı belediye olan icra haczi) tek başına karar verilmez
  const KAMU_KOYDU = { test: (t) => KAMU.test(t) && !/\bICRA/.test(t) }, ICRA_KOYDU = { test: (t) => /\bICRA/.test(t) && !KAMU.test(t) };
  const DEVIR_YASAGI = /SATILAMAZ|DEVREDILEMEZ|TEMLIK (EDILEMEZ|OLUNAMAZ)|(DEVR|SATIS|TEMLIK|FERAG)[A-Z]*[^.;]{0,60}(YAPILAMAZ|EDILEMEZ|MUMKUN DEGIL|TUTULAMAZ|YASAK)/;
  const k = (etki, desen, ad, not) => ({ etki, desen, ad, not: not || '' });
  const KURALLAR = [
    // Olumsuz söz yalnız bu kalıplarda temize çıkarır; "devri mümkün değildir" gibi cümleler çıkarmaz
    k('bilgi', /RISKLI YAPI[^.]{0,40}(DEGILDIR|KALDIRILMISTIR|TERKIN)|\b6306\b[^.]{0,60}KAPSAMINDA DEGIL/, 'Riskli yapı değil'),
    k('bilgi', /(ON ?ALIM|SUFA)[^.]*(FERAGAT|VAZGEC)/, 'Önalımdan feragat'),
    k('baglar', /HACIZ VE TEDBIR UYGULANAMAZ/, 'Haciz yasağı (6306)', 'Müteahhidin borcu için haciz konamaz; alıcı için olumlu kayıttır (6306 s. K. m. 6/10).'),
    k('sart', /VATANDASLI.*(TAAHH|SATILM)/, 'Vatandaşlık taahhüdü', 'Taahhüt edilen işlem (satış ya da satış vaadinin devri) süre dolmadan yapılmaz; ipotek kurulabilir (Türk Vatandaşlığı Yönetmeliği m. 20).'),
    k('yasak', /TASARRUF (YETKISI|HAKKI)(NIN)? KALDIRIL/, 'Tasarruf yetkisinin kaldırılması', 'Mahkeme kararı sürdükçe devredilemez (TMK m. 199).'),
    k('incele', /\bTERKIN EDIL|HACZIN KALDIR|KALDIRILMISTIR/, 'Terkin/fek ifadesi içeriyor', 'Kaydın sürüp sürmediğini tapu müdürlüğünden kontrol edin.'),

    // Başında türü yazan kayıtlar: alacaklı adındaki sözcükler sonucu değiştirmesin
    k('yasak', /^KAMU HACZI|AMME ALACAGI/, 'Kamu haczi', 'Haczi koyan idare onay vermeden devredilemez (6183 s. K. m. 73).'),
    k('baglar', /^ICRAI HACIZ/, 'İcrai haciz', 'Devri durdurmaz, alıcıyı da bağlar (Tüzük m. 48, İİK m. 91). Güncel borcu icra dosyasından sorun.'),
    { ...k('incele', /^IHTIYATI HACIZ/, 'İhtiyati haciz (kamu kurumu)', 'Haczi kamu kurumu koymuş; devre etkisini tapu müdürlüğünden sorun.'), ayrica: KAMU_KOYDU },
    k('baglar', /^IHTIYATI HACIZ/, 'İhtiyati haciz', 'Devri durdurmaz, alıcıyı da bağlar (Tüzük m. 48). Kesin hacze dönüşüp dönüşmediğini sorun.'),
    k('yasak', /^IHTIYATI TEDBIR/, 'İhtiyati tedbir', 'Tedbiri koyan mahkemenin izni olmadan devredilemez (Tüzük m. 49).'),
    // Yukarıdakilerin gerekçesinde geçen "terkin davası" gibi sözler sonucu değiştirmesin diye onlardan sonra
    k('incele', /\bTERKIN|\bFEKK/, 'Terkin/fek ifadesi içeriyor', 'Kaydın sürüp sürmediğini tapu müdürlüğünden kontrol edin.'),

    // Takip ve icra satışı (kanun adı açık yazılınca "iflas" sanılmasın)
    k('baglar', /\b150 ?\/ ?C\b|IPOTEGIN PARAYA CEVRILMESI|REHNIN PARAYA CEVRILMESI/, 'İpotek takibi şerhi (İİK 150/c)', 'Devri durdurmaz; zorunlu satış riski yüksektir. Takip aşamasını ve güncel alacağı sorun.'),
    k('baglar', /\b111 ?\/ ?A\b|RIZAEN SATIS/, 'Borçlunun rızaen satış yetkisi', 'Mahkeme onaylarsa taşınmaz hacizlerden arınarak devredilir (İİK m. 111/a).'),

    // Kamulaştırma
    k('yasak', /\b31 ?\/ ?B\b/, 'Kamulaştırma davası şerhi', 'Dava sonuçlanana kadar devredilemez (2942 s. K. m. 31/b).'),
    k('yasak', /ACELE KAMULASTIRMA|\b2942\b[^.]{0,40}\b27\b/, 'Acele kamulaştırma şerhi', 'Devir, ferağ ve temlik yapılamaz (2942 s. K. m. 27).'),
    k('incele', /KAMULASTIRMA[^.]*(DAVA|TESCIL)/, 'Kamulaştırma davası', 'Dava şerhi (m. 31/b) devri yasaklar; kaydın dayanağını belgeden okuyun.'),
    k('baglar', /KAMULASTIR/, 'Kamulaştırma belirtmesi', 'Devri durdurmaz (2942 s. K. m. 7). Alanın ne kadarının kamulaştırılacağını idareden sorun.'),

    // Özel kanun yasakları
    k('yasak', /\b6306\b[^.]*(SATIS ISLEMINE TABI|TUTULAMAZ)/, '6306 pay satışı süreci', 'Yalnız ilgili pay için satış süreci bitene kadar devir yapılmaz (6306 Yönetmeliği m. 15/A).'),
    k('yasak', /ELKON|EL KONUL|\bCMK\b[^.]{0,12}128|\b5549\b/, 'Elkoyma kararı', 'Kararı veren merci kaldırmadan devredilemez (CMK m. 128).'),
    k('yasak', /\b3083\b|TARIM REFORMU/, 'Tarım reformu kaydı', 'Devir izne ya da sürenin bitmesine bağlıdır, dağıtılan toprak devredilemez (3083 s. K. m. 11, 13).'),
    k('yasak', /\b5543\b|ISKAN KANUNU/, 'İskân Kanunu şerhi', 'Borç bitmeden satılamaz ve rehnedilemez (5543 s. K. m. 21).'),
    k('yasak', /\b775\b[^.]{0,40}KANUN|GECEKONDU KANUNU/, 'Gecekondu tahsisi şerhi', 'Tahsisten sonraki on yıl içinde, istisnalar dışında devredilemez (775 s. K. m. 34).'),
    k('yasak', /AILE YURDU/, 'Aile yurdu', 'Devredilemez ve rehnedilemez (TMK m. 391).'),
    k('yasak', /KONKORDATO/, 'Konkordato şerhi', 'Mahkeme izni olmadan devredilemez ve rehnedilemez (İİK m. 297).'),
    k('yasak', /\bIFLAS\b(?! (KANUN|IDARE|DAIRE))/, 'İflas şerhi', 'Taşınmazı iflas masası satar (İİK m. 191).'),

    // Şart
    k('sart', /AILE KONUTU/, 'Aile konutu şerhi', 'Malik olmayan eşin açık rızası gerekir (TMK m. 194).'),
    k('sart', /ICARETEYN|MUKATAA|TAVIZ BEDELI|VAKIF (SERHI|TASINMAZ)/, 'Vakıf şerhi', 'Taviz bedeli ödenmeden devredilemez (5737 s. K. m. 18).'),
    k('sart', /(DUZENLEME ORTAKLIK PAYI|\bDOP\b)[^.]*BEDEL/, 'Düzenleme ortaklık payı bedeli', 'Bedel ödenmeden tapuda işlem yapılamaz (3194 s. K. m. 18).'),
    k('sart', /\bBEDEL[A-Z]* ODENMEDIKCE/, 'Bedel ödenmeden işlem yasağı', 'Belgede yazan bedel ödenmeden tapuda işlem yapılamaz. Güncel tutarı ilgili idareden sorun.'),
    k('sart', /DEGER ARTIS/, 'Değer artış payı', 'Pay ödenmeden satılamaz (3194 s. K. ek m. 8).'),
    k('sart', /IMAR BORCU|\b2464\b|HARCAMALARA KATILMA/, 'Belediye katılma payı (imar borcu)', 'Borç ödenmeden satış yapılmaz (2464 s. K. m. 93). Belediyeden borç yazısı isteyin.'),
    k('sart', /\b5403\b|YETER GELIRLI/, 'Tarım arazisi kaydı', 'Bölme, hisselendirme ve pay devri izne bağlı olabilir (5403 s. K. m. 8).'),
    k('sart', /TOPLULASTIRMA/, 'Arazi toplulaştırma', 'Proje idaresinin izni gerekir (6200 s. K. ek m. 9).'),
    k('sart', /\b4562\b|(\bOSB|ORGANIZE SANAYI)[^.]*(UYGUNLUK|GORUS)/, 'Organize sanayi bölgesi şerhi', 'OSB yönetiminin uygunluk görüşü gerekir (4562 s. K.).'),
    k('sart', /VESAYET|\bVASI\b/, 'Vesayet', 'Vesayet makamının izni gerekir (TMK m. 462).'),
    k('sart', /IZINSIZ[^.]*(DEVR|SATI|TEMLIK|FERAG)|(IZNI?|ONAYI?|MUVAFAKATI?|RIZASI?|GORUSU?) (ALIN|OL)MA(DAN|DIKCA|KSIZIN)[^.]*(DEVR|SATI|TEMLIK|FERAG)/, 'İzne bağlı devir', 'Devir için belgede yazan izin ya da onay gerekir.'),

    // Alıcıyı bağlayanlar ve değeri etkileyenler
    k('baglar', /SATISINA GIDILMISTIR|SATISA ARZ|CEBRI (SATIS|ICRA)|\bIHALE/, 'İcra satışı', 'Devri durdurmaz ama satış günü yakın olabilir; ihale olursa malik değişir. İhale gününü sorun.'),
    k('baglar', /SATIS VAADI|SATIS VADI/, 'Satış vaadi şerhi', 'Devri durdurmaz; lehtar yeni malikten de devir isteyebilir (TMK m. 1009). Sözleşmeyi ve ödemeyi sorun.'),
    k('baglar', /(ARSA PAYI|KAT) KARSILIGI|INSAAT SOZLESMESI/, 'Arsa payı karşılığı inşaat şerhi', 'Devri durdurmaz, alıcıyı da bağlar. Paylaşım oranını ve bitme derecesini sorun.'),
    k('baglar', /GERI ALIM|VEFA HAKKI/, 'Geri alım (vefa) hakkı', 'Süresi içinde her malike karşı kullanılabilir (TMK m. 736).'),
    k('baglar', /ON ?ALIM|\bSUFA/, 'Önalım (şufa) hakkı', 'Satışta hak sahibi öne geçebilir; şerhteki süre ve koşula bakın (TMK m. 735).'),
    k('baglar', /\bISTIRA\b|\bALIM HAKKI/, 'Alım (iştira) hakkı', 'Süresi içinde her malike karşı kullanılabilir (TMK m. 736).'),
    k('baglar', /BAGISLAYANA|BAGISTAN (RUCU|DONME)|RUCU SARTI/, 'Bağışlayana dönme koşulu', 'Bağışlanan önce ölürse taşınmaz geri döner (TBK m. 292).'),
    k('baglar', /FINANSAL KIRALAMA|\b6361\b|LEASING/, 'Finansal kiralama', 'Kiralayanın ve kiracının hakkı alıcıyı bağlar. Kalan borcu ve sözleşmeyi sorun.'),
    k('baglar', /\bKIRA(CI|SI|LAMA)?\b/, 'Kira şerhi', 'Yeni malik sözleşmenin tarafı olur. Süreye ve bedele bakın.'),
    k('baglar', /YARARLANMA,? KULLANMA|YONETIM ANLASMASI|PAYLI MULKIYETIN DEVAMI/, 'Paydaş anlaşması', 'Yeni paydaşı da bağlar (TMK m. 689).'),
    k('baglar', /ON ?MIRASCI|ART ?MIRASCI/, 'Önmirasçı/artmirasçı kaydı', 'Devir artmirasçının hakkını kaldırmaz (TMK m. 521).'),
    k('baglar', /\bINTIFA/, 'İntifa hakkı', 'Alıcı yalnız çıplak mülkiyet edinir. Hak sahibinin yaşına ve süreye bakın.'),
    k('baglar', /\bSUKNA|OTURMA HAKKI/, 'Sükna (oturma) hakkı', 'Hak bitene kadar alıcıyı bağlar; mirasçıya geçmez.'),
    k('baglar', /\bUST HAKKI|DAIMI VE MUSTAKIL|MUSTAKIL VE DAIMI/, 'Üst hakkı', 'Kalan süreye ve yapı iadesi koşullarına bakın.'),
    k('baglar', /GECIT HAKKI|\bMECRA|KAYNAK HAKKI|ENERJI NAKIL|IRTIFAK HAKKI/, 'İrtifak hakkı', 'Yük mü hak mı olduğuna, alanına ve güzergâhına bakın.'),
    k('baglar', /DEVRE ?MULK/, 'Devre mülk', 'Kullanım dönemine göre değerlendirilir.'),
    k('baglar', /\b5393\b|KENTSEL DONUSUM VE GELISIM/, 'Belediye dönüşüm alanı', 'Satış serbesttir; ipotek belediyenin iznine bağlıdır (5393 s. K. m. 73).'),
    k('baglar', /RISKLI YAPI/, 'Riskli yapı beyanı', 'Devri durdurmaz; yapı değeri çok azalır, arsa payı belirler.'),
    k('baglar', /\b6306\b|RISKLI ALAN|REZERV/, '6306 kapsamı belirtmesi', 'Devri durdurmaz. Riskli alan ya da rezerv alan durumunu idareden sorun.'),
    k('baglar', /MEVZUATA AYKIRI|KACAK YAPI|RUHSATSIZ|\b3194\b[^.]{0,40}\b32\b/, 'İmar mevzuatına aykırı yapı', 'Devri durdurmaz. Yıkım ve yasal duruma dönüş giderini hesaba katın.'),
    k('baglar', /MUVAKKAT|GECICI YAPI|\b3194\b[^.]{0,40}\b33\b/, 'Geçici yapı kaydı', 'Yapının değeri kalan süreyle sınırlıdır.'),
    k('baglar', /\b3194\b|IMAR UYGULAMASI/, 'İmar uygulaması belirtmesi', 'Devri durdurmaz; ayırma ve birleştirme durur. Yeni parseli ve kesintiyi sorun.'),
    k('baglar', /\bSIT\b|KULTUR VARLI|ESKI ESER|KORUMA (BOLGESI|ALANI)|\b2863\b/, 'Koruma alanı ya da sit kaydı', 'Devri durdurmaz; yapılaşma kurul kararına ve koruma planına bağlıdır.'),
    k('baglar', /ASKERI (YASAK|GUVENLIK)|\b2565\b/, 'Askeri yasak ya da güvenlik bölgesi', 'Yerli alıcıya devri durdurmaz; yabancının edinmesi ve yapılaşma izne ya da yasağa tabidir.'),
    k('baglar', /\bORMAN\b|\b2 ?\/ ?B\b|\b6831\b|\b6292\b/, 'Orman ya da 2/B kaydı', 'Tapunun iptali riskini orman idaresinden sorun.'),
    k('baglar', /\bMERA\b|KIYI KENAR|SAHIL SERIDI/, 'Kıyı ya da mera kaydı', 'Tapunun dayanağını ve yapı yasağını idareden sorun.'),
    k('baglar', /\b7269\b|AFETE? MARUZ|AFET KONUTU/, 'Afet kaydı', 'Yapı yasağını ve borcu AFAD’dan sorun.'),
    k('baglar', /\b4706\b|AMACI DISINDA|HAZINEYE AIT/, 'Hazine kökenli kayıt', 'Koşulları Milli Emlak’tan sorun.'),
    k('baglar', /DAVALIDIR|DAVA ACIL|CEKISMELI/, 'Dava belirtmesi', 'Devri durdurmaz; davanın sonucu alıcıyı da bağlar (TMK m. 1010).'),
    k('baglar', /GECICI TESCIL/, 'Geçici tescil şerhi', 'Hak gerçekleşirse şerh tarihinden geçerli olur (TMK m. 1011).'),
    k('baglar', /ARABULUCULUK/, 'Arabuluculuk şerhi', 'Kısıtlayıcı sayılır ve en çok üç ay sürer (6325 s. K. m. 17/B). Devre etkisini müdürlükten sorun.'),
    k('baglar', /YOLSUZ TESCIL|HISSE HATASI|YUZOLCUMU?N? DUZELT|\b3402\b[^.]{0,30}\b41\b/, 'Düzeltme belirtmesi', 'Pay ya da yüzölçüm değişebilir; müdürlükten sorun.'),
    k('baglar', /MUHDESAT/, 'Muhdesat beyanı', 'Yapı ya da ağaç başkasına ait olabilir; değeri malike yazmayın.'),
    k('baglar', /BELEDIYE HIZMET/, 'Belediye hizmet alanı', 'Alanın düzenleme ya da kamulaştırma durumunu belediyeden sorun.'),

    // Genel ifadeler: özel kurallardan sonra
    { ...k('yasak', /\bHACIZ|\bHACZI/, 'Kamu haczi', 'Haczi koyan idare onay vermeden devredilemez (6183 s. K. m. 73).'), ayrica: KAMU_KOYDU },
    { ...k('baglar', /\bHACIZ|\bHACZI/, 'İcrai haciz', 'Devri durdurmaz, alıcıyı da bağlar (Tüzük m. 48, İİK m. 91). Güncel borcu icra dosyasından sorun.'), ayrica: ICRA_KOYDU },
    k('incele', /\bHACIZ|\bHACZI/, 'Haciz (türü yazmıyor)', 'İcra haczi devri durdurmaz, kamu haczi durdurur; haczi koyan kurumu belgeden okuyun.'),
    k('yasak', /\bTEDBIR\b/, 'İhtiyati tedbir', 'Tedbiri koyan mahkemenin izni olmadan devredilemez (Tüzük m. 49).'),
    k('incele', /TASARRUF[A-Z ]*KISIT/, 'Tasarruf yetkisi kısıtlaması', 'Etkisi sebebine göre değişir; kararı ya da yazıyı belgeden okuyun.'),

    // Bilgi
    k('bilgi', /YONETIM PLANI/, 'Yönetim planı'),
    k('bilgi', /CINS (DEGIS|TASHIH)/, 'Cins değişikliği'),
    k('bilgi', /KAT (IRTIFAK|MULKIYET)|\bK\.?M\.? ?[NY]E CEVRIL/, 'Kat irtifakı/mülkiyeti'),
    k('bilgi', /EKLENTI|TEFERRUAT|MUSTEMILAT/, 'Eklenti'),
    k('bilgi', /NUMARATAJ|ADRES BEYANI/, 'Numarataj'),

    // Türü başka kuralla anlaşılmayan açık devir yasağı
    k('yasak', DEVIR_YASAGI, 'Devir yasağı içeren kayıt', 'Yasağın dayanağını, süresini ve hangi payı kapsadığını belgeden okuyun.'),
  ];

  const ekAt = (s) => String(s || '').replace(/\s*\([^)]*tarih[^)]*\)\s*$/, '');   // "(.. tarih, .. yevmiye)"
  const ilk = (t) => (t ? KURALLAR.find((r) => r.desen.test(t) && (!r.ayrica || r.ayrica.test(t))) : null);
  /** Kaydın etkisi: { etki, ad, not }. Taraf adlarına bakılmaz; açıklama yetmezse TAKBİS şablon adı kullanılır. */
  function sinifla(e) {
    if (String((e && e.terkin) || '').trim()) return { etki: 'incele', ad: 'Terkin edilmiş görünüyor', not: 'Belgenin terkin sütunu dolu; kaydın kalktığını tapu müdürlüğünden doğrulayın.' };
    const t = ust(ekAt(e && e.aciklama)), r = ilk(t) || ilk(ust(e && e.sablon));
    // Yumuşak bir türle eşleşen kayıtta açık devir yasağı da yazıyorsa karar uzmana kalır
    if (r && (r.etki === 'baglar' || r.etki === 'bilgi') && DEVIR_YASAGI.test(t) && !/^(ICRAI|IHTIYATI) HACIZ/.test(t)) return { etki: 'incele', ad: r.ad, not: 'Kayıtta devri kısıtlayan bir ifade de geçiyor; kapsamını ve süresini belgeden okuyun.' };
    if (r) return { etki: r.etki, ad: r.ad, not: r.not };
    if (e && e.tur === 'İrtifak') return { etki: 'baglar', ad: 'İrtifak hakkı', not: 'Yük mü hak mı olduğuna, alanına ve güzergâhına bakın.' };
    return { etki: 'incele', ad: 'Sınıflandırılamadı', not: '' };
  }

  // --- Para ---
  const BIRIMLER = [['USD', /\bUSD\b|DOLAR|\$/], ['EUR', /\bEUR|\bAVRO|€/], ['GBP', /\bGBP\b|STERLIN|£/], ['CHF', /\bCHF\b|ISVICRE/]];
  /** "1500000.00 TL" → { tutar, birim, okundu }. Birim yazmıyorsa TL sayılır. */
  function paraOku(s) {
    const t = ust(s), m = /\d[\d.,]*/.exec(t.replace(/(\d)\s+(?=\d)/g, '$1'));
    const bilinen = BIRIMLER.find(([, d]) => d.test(t)), kod = /\b(?!TRY|TRL|YTL)([A-Z]{3})\b/.exec(t.replace(/\bTURK LIRASI\b/, ''));
    const birim = bilinen ? bilinen[0] : m && kod ? kod[1] : 'TL';
    if (!m) return { tutar: 0, birim, okundu: false };
    let x = m[0].replace(/[.,]+$/, '');
    const nokta = (x.match(/\./g) || []).length, virgul = (x.match(/,/g) || []).length;
    if (nokta && virgul) { const son = x.lastIndexOf('.') > x.lastIndexOf(',') ? '.' : ','; x = x.split(son === '.' ? ',' : '.').join('').replace(son, '.'); }
    else if (nokta + virgul > 1) x = x.replace(/[.,]/g, '');
    else if (/^\d{1,3}[.,]\d{3}$/.test(x)) x = x.replace(/[.,]/, '');   // "1.500" binliktir
    else x = x.replace(',', '.');
    const n = Number(x);
    return { tutar: Number.isFinite(n) ? n : 0, birim, okundu: Number.isFinite(n) };
  }
  function bicim(tutar, birim) {
    const [tam, kurus] = tutar.toFixed(2).split('.');
    return `${tam.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${kurus !== '00' ? ',' + kurus : ''} ${birim}`;
  }
  function trPara(s) { const p = paraOku(s); return p.okundu ? bicim(p.tutar, p.birim) : s; }
  /** Birim başına toplam; farklı para birimleri birbirine eklenmez. */
  function paraToplam(liste) {
    const t = {};
    for (const x of liste) { const p = paraOku(x); if (p.okundu) t[p.birim] = (t[p.birim] || 0) + p.tutar; }
    return { birimler: t, metin: Object.keys(t).sort((a, b) => (b === 'TL') - (a === 'TL')).map((b) => bicim(t[b], b)).join(' + ') };
  }

  W.TakbisTakyidat = { KURALLAR, sinifla, paraOku, trPara, paraToplam };
})();
