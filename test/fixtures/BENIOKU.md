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
| SIZINTI | Takma ad verilen hiçbir özgün değer kopyanın metninde (eski hat ve pdf.js 6) geçmez; kopya yeniden sınıflandırıldığında hassas konumlarda yalnızca takma adlar bulunur. |
| SADAKAT | Eski okuma hattının özgün ve kopya üzerindeki çıktısı yapıca aynıdır: bölüm başına kayıt sayıları, tarih/tutar/tür/şablon alanları birebir, hassas alanlar eşlemeyle tutarlı. |
| GÖRÜNÜM | Yeni motorun (pdf.js 6 `getTextContent`) gördüğü öğeler konum, uzunluk ve genişlikle özgünle örtüşür (bu küme için %98,9–100). |

## Belgeler

| Dosya | Biçim | Ne sınar |
|---|---|---|
| `webtapu-ana-tasinmaz-beyanli.pdf` | Web Tapu, 2 sayfa | Ana taşınmaz (tarla), 3 beyan; şerh tablosu sayfa sınırında bölünüyor; malik ve lehtar kurum (adı korunur). Eski hat maliki okuyamıyor: **kısmi**. |
| `webtapu-kat-irtifaki-belediye.pdf` | Web Tapu, 2 sayfa | Kat irtifakı, malik belediye; edinme sebebi ("Kat İrtifakı Tesisi") eski hatta boş. |
| `webtapu-kat-mulkiyeti-mesken.pdf` | Web Tapu, 2 sayfa | Kat mülkiyeti, mesken. Bu üretici etiketle değerini **tek TJ işleminde** büyük ofsetle yazar; irtifak lehtarı başka bir parsel ("… Ada, … Parsel, Cilt: …"). |
| `webtapu-sade-satis.pdf` | Web Tapu, 2 sayfa | En sade belge: ipoteksiz, edinme "Satış" doğru okunuyor (kontrol örneği). |
| `webtapu-ipotek-bir.pdf` | Web Tapu, 4 sayfa | 1 ipotek (yıllık faiz, F.B.K.), edinme okunuyor. |
| `webtapu-ipotek-iki.pdf` | Web Tapu, 4 sayfa | 2 ipotek, banka alacaklı. |
| `webtapu-ipotek-iki-bes-sayfa.pdf` | Web Tapu, 5 sayfa | 2 ipotek; rehin bölümü sayfalara bölünüyor. |
| `webtapu-sbi-cok-sayfa.pdf` | Web Tapu, 4 sayfa | Şerh/beyan tablosu sayfa sınırında bölünüyor; dükkân; 1 ipotek. |
| `webtapu-mulkiyet-serh.pdf` | Web Tapu, 3 sayfa | Mülkiyete ait 2 kayıt (satış vaadi + taahhüt); "Kısıtlı Malik" sütunu; yabancı uyruklu lehtar (KN). |
| `webtapu-mulkiyet-serh-ipotek.pdf` | Web Tapu, 4 sayfa | Mülkiyete ait şerh + 1 ipotek. |
| `webtapu-ipotek-okunamayan-1.pdf` | Web Tapu, 3 sayfa | İpotek başlığı var, eski hat **0 ipotek** okuyor (faizsiz, süresiz satır; alacaklı bir kişi): **kısmi**. |
| `webtapu-ipotek-okunamayan-2.pdf` | Web Tapu, 3 sayfa | Aynı sorun + mülkiyete ait şerh: **kısmi**. |
| `webtapu-edinme-bos-sermaye.pdf` | Web Tapu, 4 sayfa | Edinme sebebi ("Ticaret Şirketlerine Ayni Sermaye Konulması") eski hatta boş; 1 ipotek. |
| `banka-garanti.pdf` | Banka TAKBİS raporu, dikey A4, 8 sayfa | 67 şerh/beyan (haciz, ihtiyati haciz, kamu haczi, konkordato), 1 ipotek; alacaklı adları açıklama metninin içinde ("Alacaklı : …"). Banka raporu `1 Tf` + 10 kat ölçekli metin matrisi kullanır; kopya bunu korur. |
| `taranmis-webtapu-kat-irtifaki.pdf` | Görüntü PDF, 2 sayfa | `webtapu-kat-irtifaki-belediye`nin taranmış hâli. **Metin katmanı yok** (OCR testleri). |
| `taranmis-webtapu-ana-tasinmaz.pdf` | Görüntü PDF, 2 sayfa | `webtapu-ana-tasinmaz-beyanli`nin taranmış hâli. |
| `taranmis-webtapu-ipotek-mulkiyet-serh.pdf` | Görüntü PDF, 3 sayfa | `webtapu-ipotek-okunamayan-2`nin taranmış hâli; **150 dpi, JPEG kalite 60, −0,5° eğik** (düşük çözünürlüklü, ters yöne yamuk tarama). İpotek kutusu, ipoteğin konulduğu hisse tablosu ve mülkiyete ait şerh OCR'dan okunur. |
| `taranmis-webtapu-sade-satis-g4.pdf` | Görüntü PDF, 2 sayfa, 28 KB | `webtapu-sade-satis`in **siyah-beyaz, CCITT Group 4** sıkıştırmalı taraması (200 dpi; ofis tarayıcılarının siyah-beyaz kipi). pdf.js bu görseli WASM çözücüsüyle açar; `wasmUrl` verilmezse sayfa bembeyaz çizilir. |

Taranmış kopyalar `scripts/taranmis-uret.mjs` ile üretildi: anonim kopya
200 dpi'de çizilir, 0,25° eğilir (tarayıcıya yamuk konmuş kâğıt) ve JPEG olarak
gömülür (ipotekli olan 150 dpi, kalite 60, −0,5°). G4 kopyası poppler ile 200
dpi gri çizilip 160 eşiğiyle siyah-beyaza çevrildi ve ImageMagick ile
(`convert … -compress Group4`) PDF'e yazıldı. Kaynak her zaman zaten anonim
olan kopyadır.

Yan/ters (90° ve 180° döndürülmüş) ve lekeli (tarayıcı camında toz: piksellerin
%0,02'si tek piksellik siyah leke) taramalar depoya girmez: OCR testleri
onları çalışma anında mevcut fikstürlerden üretir (`test/ocr/tarama.js`).

Taranmış belgelerin `test/golden/` altındaki golden'ı **OCR kapalı** okumadır
("metin katmanı yok"; `npm test` hızlı kalsın diye). OCR ile okunuşlarının
golden'ı `test/ocr/golden/` altındadır ve `npm run test:ocr` her birini metin
katmanlı ikiziyle de alan alan karşılaştırır (ikiz eşlemesi:
`test/ocr/olcum.js`). Yeni taranmış fikstür eklerseniz ikizini oraya yazın ve
`npm run ocr:golden` ile OCR golden'ını üretin.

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
   (kullanmayın, önce nedenini anlayın). Eşlemeyi görmek isterseniz
   `--harita /depo/disinda/harita.json` verin; harita gerçek değerleri içerdiği
   için araç onu depo içine yazmayı reddeder.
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

Toplam boyutu küçük tutun (bu klasör şu an ~1,9 MB): metin katmanlı bir kopya
30–50 KB, taranmış (JPEG) bir sayfa ~200–250 KB, siyah-beyaz G4 bir sayfa ~15 KB'tır.

## Depoya giremeyen belgeler (özel külliyat)

Elinizde depoya konamayacak çok sayıda gerçek belge varsa onları da aynı
golden düzeneğinden geçirebilirsiniz; çıktılar o klasörün içinde kalır:

```bash
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run golden:guncelle -- --ozel   # bir kez: /yol/belgeler/.golden/
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run test:golden                 # her değişiklikte
TAKBIS_OZEL_KULLIYAT=/yol/belgeler npm run golden:fark                 # nerede ayrıldığı, alan bazında
```

Birden çok klasör `:` ile ayrılır (Windows'ta `;`).
