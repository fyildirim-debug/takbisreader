# Test belgeleri (fikstürler)

Bu klasördeki PDF'ler gerçek TAKBİS belgelerinin **anonim kopyalarıdır**. Gerçek
belgenin kendisi depoya hiç girmez (`.gitignore` bütün `*.pdf`'leri dışarıda
tutar; yalnızca bu klasör istisnadır).

Kopyalar `scripts/anonimlestir.mjs` ile üretildi. Araç belgeyi pdf.js 6 ile
okur ve pdf-lib ile **aynı sayfa boyutunda** yeniden çizer:

- her metin parçası (PDF'teki her Tj/TJ işlemi) özgün konumunda, sırasında ve
  BT..ET grubunda durur; yazı tipi farkı karakter aralığıyla kapatılır, yani
  parça özgünüyle aynı genişliği kaplar,
- tablo çizgileri, gri başlık dolguları ve çapraz "BİLGİ AMAÇLIDIR" filigranı
  (döndürülmüş metin olarak) yerinde kalır; logo ve karekod yerine gri kutu
  çizilir,
- kişi/şirket adları (malik, lehtar, alacaklı, borçlu, kısıtlı malik, kaydı
  oluşturan, haciz metnindeki "Alacaklı : …"), TCKN/VKN/KN, SN, sistem no,
  taşınmaz kimlik/zemin no, ada/parsel, cilt/sayfa, mahalle/mevki, yevmiye,
  icra/esas dosya numarası ve doğrulama kodu **aynı uzunlukta** takma adlarla
  değişir. Aynı gerçek değer belgenin her yerinde aynı takma adı alır,
- tarih, saat, tutar, faiz, pay/payda, şablon adları, il/ilçe, tapu müdürlüğü,
  kamu kurumu/dernek adları ve TAKBİS terimleri (ANONİM ŞİRKETİ, BANKASI,
  Beyan, Şerh, Yönetim Planı …) olduğu gibi kalır.

Yazı tipi Liberation Sans'tır (SIL OFL 1.1, `scripts/yazitipi/`).

Her kopya, yazılmadan önce aracın kendi denetimlerinden geçti:

| Denetim | Ne doğrular |
|---|---|
| SIZINTI | Takma ad verilen hiçbir özgün değer kopyanın metninde geçmez: pdf.js 6 öğeleri, içerik akışındaki tek tek metin koşuları ve kopyanın okuma çıktısı (`belgeOku`) taranır. Kopya yeniden sınıflandırıldığında hassas konumlarda yalnızca takma adlar bulunur. |
| SADAKAT | Okuma motorunun özgün ve kopya üzerindeki okuması aynıdır. **Yapı:** `belgeOku` çıktısı alan alan aynı (kayıt sayıları; tarih/tutar/tür/şablon alanları birebir; hassas alanlar eşlemeyle tutarlı; kaynak kutuları 1 pt içinde; biçim ve öz denetim aynı). **Konum:** pdf.js 6 katmanının (`src/belge/pdf.js`) sayfa yapısı aynı: her öğe aynı yerde (x ve taban çizgisi), aynı uzunlukta; tablo çizgileri ve hücre dolguları aynı. |
| GÖRÜNÜM | pdf.js 6 `getTextContent` ham öğeleri konum, uzunluk ve genişlikle özgünle örtüşür (bilgi + %97 alt sınırı). |

Kopyanın her metin bölümü özgün genişliğine önce karakter aralığıyla (Tc),
sığmazsa yatay ölçekle (Tz) oturur: Tc harflerin arasına boşluk açtığından
geniş farkta pdf.js'in iki koşuyu birleştirme kararı değişebilirdi.

Bu kümedeki kopyaların çoğu eski metin hattı (pdf-parse) zamanında, yalnız Tc
ile üretildi. `banka-garanti` bugünkü araçla, ilk üretimin eşlemesiyle
(`--harita-oku`, takma adlar aynı) yeniden üretildi: eski kopyada eksi Tc iki
takma adın arasındaki boşluğu yutuyordu ve iki haciz açıklamasında alacaklı adı
bitişik okunuyordu ("…AdSoyad…"). Bugünkü motorla her kopyanın okunuşu, özgün
belgenin okunuşuyla eşleme altında aynıdır. İki kopyada yalnız iz kalır, ikisi de
taranmış kopyaların kaynağı olduğu için yeniden üretilmedi:

- `webtapu-kat-irtifaki-belediye`: pdf.js blok/kat değerini aynı satırda
  "/ ZEMİN//2" diye birleştirir. Kod alanında eğik çizgi çevresi boşluksuz
  okunduğundan değer doğru çıkar ("/ZEMİN//2").
- `webtapu-ana-tasinmaz-beyanli`: edinme sebebindeki kanun numarası takma ad
  almıştı ("9990 S.Y.nın 22/A Md. …"). Bugünkü araç kanun numarasını korur.

## Belgeler

| Dosya | Biçim | Ne sınar |
|---|---|---|
| `webtapu-ana-tasinmaz-beyanli.pdf` | Web Tapu, 2 sayfa | Ana taşınmaz (tarla), 3 beyan; şerh tablosu sayfa sınırında bölünüyor; malik ve lehtar kurum (adı korunur). Eski hat maliki okuyamıyordu (**kısmi**); koordinatlı motor okuyor. |
| `webtapu-kat-irtifaki-belediye.pdf` | Web Tapu, 2 sayfa | Kat irtifakı, malik belediye; edinme sebebi ("Kat İrtifakı Tesisi") eski hatta boştu. Blok/kat/giriş değeri tek eğik çizgiyle başlar ("/ZEMİN//2"). |
| `webtapu-kat-mulkiyeti-mesken.pdf` | Web Tapu, 2 sayfa | Kat mülkiyeti, mesken. Bu üretici etiketle değerini **tek TJ işleminde** büyük ofsetle yazar; irtifak lehtarı başka bir parsel ("… Ada, … Parsel, Cilt: …"). |
| `webtapu-sade-satis.pdf` | Web Tapu, 2 sayfa | En sade belge: ipoteksiz, edinme "Satış" doğru okunuyor (kontrol örneği). |
| `webtapu-ipotek-bir.pdf` | Web Tapu, 4 sayfa | 1 ipotek (yıllık faiz, F.B.K.), edinme okunuyor. |
| `webtapu-ipotek-iki.pdf` | Web Tapu, 4 sayfa | 2 ipotek, banka alacaklı. |
| `webtapu-ipotek-iki-bes-sayfa.pdf` | Web Tapu, 5 sayfa | 2 ipotek; rehin bölümü sayfalara bölünüyor. |
| `webtapu-sbi-cok-sayfa.pdf` | Web Tapu, 4 sayfa | Şerh/beyan tablosu sayfa sınırında bölünüyor; dükkân; 1 ipotek. |
| `webtapu-mulkiyet-serh.pdf` | Web Tapu, 3 sayfa | Mülkiyete ait 2 kayıt (satış vaadi + taahhüt); "Kısıtlı Malik" sütunu; yabancı uyruklu lehtar (KN). |
| `webtapu-mulkiyet-serh-ipotek.pdf` | Web Tapu, 4 sayfa | Mülkiyete ait şerh + 1 ipotek. |
| `webtapu-ipotek-okunamayan-1.pdf` | Web Tapu, 3 sayfa | İpotek başlığı var, eski hat **0 ipotek** okuyordu (faizsiz, süresiz satır; alacaklı bir kişi); koordinatlı motor 1 ipotek okuyor. |
| `webtapu-ipotek-okunamayan-2.pdf` | Web Tapu, 3 sayfa | Aynı durum + mülkiyete ait şerh (kısıtlı malik ve lehtar ayrı sütunlarda). |
| `webtapu-edinme-bos-sermaye.pdf` | Web Tapu, 4 sayfa | Edinme sebebi ("Ticaret Şirketlerine Ayni Sermaye Konulması") eski hatta boştu; 1 ipotek. |
| `banka-garanti.pdf` | Banka TAKBİS raporu, dikey A4, 8 sayfa | 67 şerh/beyan (haciz, ihtiyati haciz, kamu haczi, konkordato), 1 ipotek; alacaklı adları açıklama metninin içinde ("Alacaklı : …"). Banka raporu `1 Tf` + 10 kat ölçekli metin matrisi kullanır; kopya bunu korur. |
| `taranmis-webtapu-kat-irtifaki.pdf` | Görüntü PDF, 2 sayfa | `webtapu-kat-irtifaki-belediye`nin taranmış hâli. **Metin katmanı yok** (OCR testleri). |
| `taranmis-webtapu-ana-tasinmaz.pdf` | Görüntü PDF, 2 sayfa | `webtapu-ana-tasinmaz-beyanli`nin taranmış hâli. |

Taranmış kopyalar `scripts/taranmis-uret.mjs` ile üretildi: anonim kopya
200 dpi'de çizilir, 0,25° eğilir (tarayıcıya yamuk konmuş kâğıt) ve JPEG olarak
gömülür. Kaynak her zaman zaten anonim olan kopyadır.

Bu kümede çok malikli belge ve "Rehine Ait Şerh Beyan" içeren belge yok;
elinize geçerse eklemeye değer.

Her belgenin bugünkü okuma çıktısı `test/golden/<ad>.json` altında "doğru
kabul" olarak durur ve `npm test` her değişiklikte karşılaştırır.

## Kendi belgenizden yeni fikstür eklemek

1. Gerçek PDF'i depo DIŞINDA bir yerde tutun.
2. Kopyayı üretin:

   ```bash
   npm run anonimlestir -- /depo/disinda/gercek.pdf test/fixtures/webtapu-yeni-durum.pdf
   ```

   Araç SIZINTI, SADAKAT ve GÖRÜNÜM denetimlerini yazdırır. SIZINTI geçmezse
   kopya **hiç yazılmaz**; diğerleri geçmezse yalnızca `--zorla` ile yazılır
   (kullanmayın, önce nedenini anlayın). Eşlemeyi saklamak için
   `--harita /depo/disinda/harita.json` verin; harita gerçek değerleri içerdiği
   için araç onu depo içine yazmayı (ve depo içinden okumayı) reddeder. Araç
   ileride iyileşirse kopyayı aynı takma adlarla yeniden üretebilirsiniz:
   `--harita-oku /depo/disinda/harita.json`. Golden yalnızca düzelen yerde
   değişir.
3. Kopyayı açıp **gözle bakın**. Araç sonda "Gözden geçir" başlığıyla
   eşlemediği büyük harfli kelimeleri listeler; orada bir kişi ya da şirket adı
   görürseniz kopyayı eklemeyin, `scripts/anonim/sozluk.mjs`'e kalıbı ekleyip
   yeniden üretin. Araç tanımadığı bir bağlamdaki adı yakalayamayabilir.
4. Golden'ı üretin ve dosyaları birlikte inceleyin:

   ```bash
   npm run golden:guncelle -- webtapu-yeni-durum
   npm test
   ```

5. Bu tabloya bir satır ekleyin: belge ne sınıyor?

Taranmış bir sürüm de isterseniz:

```bash
npm run taranmis-uret -- test/fixtures/webtapu-yeni-durum.pdf test/fixtures/taranmis-webtapu-yeni-durum.pdf
```

Toplam boyutu küçük tutun (bu klasör şu an ~1,5 MB): metin katmanlı bir kopya
30–50 KB, taranmış bir sayfa ~200–250 KB'tır.

## Depoya giremeyen belgeler (özel külliyat)

Elinizde depoya konamayacak çok sayıda gerçek belge varsa onları da aynı
golden düzeneğinden geçirebilirsiniz; çıktılar o klasörün içinde kalır:

```bash
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run golden:guncelle -- --ozel   # bir kez: /yol/belgeler/.golden/
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run test:golden                 # her değişiklikte
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run golden:fark                 # nerede ayrıldığı, alan bazında
```

Birden çok klasör `:` ile ayrılır (Windows'ta `;`).
