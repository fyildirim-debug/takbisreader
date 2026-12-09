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
| `uyap-icra-ipotekli.pdf` | UYAP icra TAKBİS sorgusu, 2 sayfa, `/Rotate 90` | Jasper çıktısı; çizgisiz "Etiket : değer" tapu kaydı, hisseler, 37 şerh/beyan (Bölüm: taşınmaz / hisse / **rehin üzerinde** — rehine ait şerh ipoteğe bağlanır), sayfada tekrar eden başlık, 1 ipotek (`20000000.00000` borç, `% 65 DEĞİŞKEN`). Dört açıklama hücresi Jasper'da **kesik** (metin katmanında da yok): öz denetim `kesik-hucre` der, durum **kısmi**. Sayım satırı ("TOPLAM …: 37") okunan sayıyla karşılaştırılır. |
| `webtapu-coklu-uc-kayit.pdf` | Web Tapu, 6 sayfa, 3 kayıt | Kurumların birleştirdiği çok kayıtlı PDF'in (14 kayıt, 28 sayfa) ilk üç kaydı; ABBYY'den geçmiş, metin **harf harf** koşularla yazılı. `kayitlar[]` üç kayıt, sayfa aralıkları 1–2, 3–4, 5–6. |
| `kurum-toki-uc-kayit.pdf` | TOKİ kurum raporu, 595×942 pt, 3 sayfa | Her taşınmaz yeni sayfada; ondalıklı pay (`1.000 / 1.000`), boş bölüm "--", altlıktaki "Takbis Sorgu Zamanı"; ikinci kayıtta rehin ve "Alacaklılar". |
| `kurum-vgm-iki-kayit.pdf` | VGM kurum raporu (Word), 1 sayfa, 2 kayıt | Aynı sayfada iki kayıt (sınır, ikinci başlığın yanındaki gri notun üstü); iki satıra bölünmüş etiketler; "Şablon=…, Cümle=…, Malik/Lehtar=…" açıklamaları; hisse altında tekrarlanan şerh/beyan. VGM yevmiye vermez: öz denetim **kısmi** der. |

Taranmış kopyalar `scripts/taranmis-uret.mjs` ile üretildi: anonim kopya
200 dpi'de çizilir, 0,25° eğilir (tarayıcıya yamuk konmuş kâğıt) ve JPEG olarak
gömülür. Kaynak her zaman zaten anonim olan kopyadır.

Son dört kopya (UYAP, çok kayıtlı Web Tapu, TOKİ, VGM) gerçek belgelerden
pdf.js 6 tabanlı bugünkü araçla (`scripts/anonimlestir.mjs`, `--tohum
takbis-<dosya adı>`) üretildi; eşleme haritaları gerçek değer içerdiği için depo
dışında saklanır, `--harita-oku` ile aynı takma adlarla, bayt bayt aynı kopya
yeniden üretilir. Web Tapu dışı biçimler için sınıflandırıcı genişletildi
(`scripts/anonim/siniflandir.mjs`, `sozluk.mjs`):

- döndürülmüş sayfa (`/Rotate 90`: sınıflandırma görünen düzende yapılır, yoksa
  hiçbir değer değişmiyordu), çizgisiz "Etiket : değer" blokları, ayrı hücredeki
  iki nokta, UYAP/TOKİ/VGM sütun başlıkları, "Malik/Lehtar=", şirket ekiyle
  biten bağlamsız şirket adı, tarihe bitişik yevmiye, harf harf yazılmış koşular;
- iki satırlı başlığın ayrı hücreye düşen alt satırı (VGM'de "Ana Adı-" +
  "Baba Adı"): üstüyle birlikte bilinen TAM bir başlıksa başlıktır, veri sayılıp
  takma ad almaz;
- kamu kurumu kısaltmaları ("Alacaklı : SGK", TMSF …) ve TAKBİS terimleri
  (Gayrimenkul, Satış, Vaadi) bir şirket adında geçse de hiçbir yerde değişmez
  ("… GAYRİMENKUL SATIŞ İCRA DAİRESİ" ve "Gayrimenkul Satış Vaadi" bozulmasın);
- "… tarih 123456 sayılı Haciz Yazısı" gibi yalın yazı numarası takma ad alır
  ("2942 Sayılı Kanun" gibi kanun numarası "tarih" ile başlamadığı için kalır).

Bu dört kopyanın denetimi BÜTÜN kayıtlar üzerinde yapıldı (çok kayıtlı PDF'te
`veri` yalnızca ilk kayıttır): dördünün de hiçbir kaydının okuma çıktısında özgün değer yok
(SIZINTI geçti) ve her kayıt, kaynak kutuları dışında, özgünüyle alan alan aynı
okunur (ham metin dahil). SADAKAT yalnızca kaynak kutularının koordinatından
kaldı, GÖRÜNÜM yalnızca VGM'de; kopyalar `--zorla` ile yazıldı:

- Özgün yazı tipi gömülü değil (UYAP/TOKİ'de ArialMT); kopyanın Liberation
  Sans'ı farklı yükseklik bildirir. Metin öğesinden kurulan kutuların üst kenarı
  ve yüksekliği kayar: UYAP'ta 57 kutunun 18'inde en çok 1,8 pt, TOKİ'de 41
  kutunun 37'sinde en çok 1,4 pt (x ve genişlik aynı; tablo hücresi kutuları aynı).
- VGM kopyasında Word'ün parçalı metin koşuları pdf.js'te farklı birleşir (13
  birleşme farkı; ham öğe örtüşmesi %85,9): "Etiket : değer" kutularının x'i ve
  genişliği en çok 4,9 pt kayar (37 kutunun 20'si). Öğeler yine aynı yerdedir.
- Web Tapu kopyasında "Kaydı Oluşturan" adı harf harf koşulardan oluşur; takma
  adın harf genişlikleri farklı olduğundan pdf.js bir harf arasına boşluk koyar
  (`ustBilgi.kaydiOlusturan`, 3 kayıtta; kutular en çok 0,8 pt).

Web Tapu kopyalarında çok malikli belge ve "Rehine Ait Şerh Beyan" içeren belge
yok (UYAP kopyasında rehine bağlı bir şerh, VGM kopyasında üç malikli bir kayıt
var); elinize geçerse eklemeye değer.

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

Toplam boyutu küçük tutun (bu klasör şu an ~1,7 MB): metin katmanlı bir kopya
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
