# TAKBİS Okuyucu

Tapu kayıt örneği (takyidat, TAKBİS) PDF'ini okuyup içindeki kayıtları tabloya döken küçük bir web uygulaması. Web Tapu çıktısının yanında banka TAKBİS raporlarını (ör. Garanti BBVA), UYAP icra sorgusunu ve TOKİ/VGM kurum raporlarını da okur. Değerleme raporu yazarken takyidatı PDF'ten elle aktarmaktan sıkılınca yazdım.

Canlı: https://takbisci.com.tr

![Örnek bir takyidat belgesinin işlenmiş hali](docs/ekran-goruntusu.png)

*Görseldeki veriler uydurmadır.*

## Ne yapıyor

PDF'i yüklediğinizde şunları çıkarıyor:

- Tapu kayıt bilgisi: il/ilçe, ada/parsel, cilt/sayfa, yüzölçümü, bağımsız bölüm, arsa payı
- Taşınmaza ve mülkiyete ait şerh, beyan ve irtifaklar, tarih ve yevmiye numaralarıyla
- Malikler ve hisseleri
- İpotekler: alacaklı, tutar, derece/sıra, faiz

Bunların üstüne:

- Kütük özeti: kayıtları "devri yasaklayan", "izin ya da ödeme isteyen", "alıcıyı veya değeri etkileyen" ve "incelenmeli" diye ayırıyor (kurallar ve dayanakları `public/js/takyidat-kural.js`), toplam ipotek yükünü hesaplıyor. Tanımadığı bir kaydı temiz saymıyor, incelenmeli'ye atıyor.
- Rapora yapıştırılacak "Tapu Takyidat Bilgileri" metni ve Word (.docx) rapor iskeleti
- Excel/CSV ve JSON dışa aktarma
- Otomatik hazırlık: yeni belge açılınca imar, konum, adres, yakın çevre ve Bölge Özellikleri metni düğmesiz geliyor; izin vermeyen belediyede sonucu kopyalayıp sekmeye dönmek yetiyor (kapatılabilir)
- Parsel konumu: haritada işaretleme, Parsel Sorgu'dan indirilen dosya (GeoJSON, KML) ya da koordinat; dosyadaki yüzölçümünü TAKBİS'teki değerle karşılaştırıyor
- OpenStreetMap üzerinden adres ve yakın çevredeki okul, hastane, market, durak mesafeleri
- Plandan alan ölçümü (`/alan-olcumu`): kat planı PDF'i ya da görseli üzerinde ölçüsü bilinen bir çizgiyle ölçek koyup odaları köşe köşe çiziyorsunuz; m², çevre ve kenar uzunlukları, kategori toplamları, Excel'e kopyalama ve ölçümlü plan görseli. Tamamen tarayıcıda çalışır, plan sunucuya gitmez.

- Kaynağı göster: bir kayda tıklayınca PDF yan panelde açılır, o bilginin belgedeki yeri vurgulanır.
- Rapor araçları: aynı taşınmazın önceki takyidatıyla karşılaştırma, İmar Durumu bölümü (Ankara'da belediye plan servisinden, İnegöl, İznik, Esenyurt, Kınık ve Derince'de belediyenin e-İmar sayfasından, her yerde kullanıcının yapıştırdığı belediye sonucundan ya da imar PDF'inden öneriyle), emsal tablosu, fotoğraf kolajı ve kullanıcının kendi .docx şablonuyla rapor (`{{tapu.ada}}` gibi etiketler).
- Yönetim paneli (`/admin`): okuma kalitesi, şifreli PDF arşivi, arşivdeki PDF'i okuma çıktısıyla yan yana inceleme ve güncel motorla yeniden okuma.

Birden fazla PDF aynı anda yüklenebilir; birden çok tapu kaydı içeren PDF kayıtlarına ayrılır. Taranmış (metin katmanı olmayan) PDF'lerde neden okuyamadığını söylüyor.

Ayrıştırma metnin sayfadaki konumuyla çalışıyor: pdf.js ile her kelimenin x/y yeri ve tablo çizgileri okunuyor, tablo sütun ve satır sınırlarından kuruluyor. Sayfa arasında bölünen satırlar ve sayfa sonunda bölünen başlıklar birleştiriliyor; çapraz "BİLGİ AMAÇLIDIR" filigranı, sayfa numarası ve doğrulama metni konumlarından ayıklanıyor. Her belge için öz denetim yapılıyor: başlığı olup okunamayan bölüm, belgede görülen satır sayısıyla okunan kayıt sayısının tutmaması gibi durumlar uyarı olarak dönüyor. Yine de çıktıyı belgeyle karşılaştırmadan rapora koymayın. Yakalayamadığı bir belge olursa issue açarsanız bakarım (kişisel bilgileri silerek).

## Gizlilik

Yüklenen PDF'ler, okuma doğruluğunu geliştirmek amacıyla sunucuda **şifrelenmiş** olarak en çok **30 gün** saklanır ve süre sonunda otomatik olarak silinir. Bu kopyalara yalnızca yetkili yönetici erişebilir; her erişim kayıt altına alınır. Okuma geçmişi yalnızca kullanıcının tarayıcısında (localStorage, IndexedDB) durur. Bu, sitede açıkça yazar: yükleme alanının altında, ana sayfa ve bilgi sayfalarının alt bilgisinde, "Yenilikler" notunda ve [gizlilik sayfasında](https://takbisci.com.tr/gizlilik) (KVKK aydınlatma metni).

- Arşiv `DATA_DIR/arsiv/` altındadır. PDF ve okuma çıktısı (dosya adı dahil) AES-256-GCM ile şifrelenir; diske düz PDF, dosya adı ya da okunan veri yazılmaz. Açık dizinde (`dizin.json`) yalnızca kişisel olmayan alanlar durur: zaman, boyut, sayfa ve kayıt sayısı, biçim, okuma durumu, uyarı kodları, sha256. Aynı dosya ikinci kez saklanmaz; süre son yüklemeden itibaren işler. Okunamayan PDF'ler de saklanır, analiz için en değerlisi onlardır.
- `PDF_ARSIV_ANAHTARI` tanımlı değilse arşiv kapalıdır: hiçbir şey yazılmaz, site aynen çalışır.
- Yönetim paneli (`/admin`) arşivdeki PDF'i okuma çıktısıyla yan yana gösterir, güncel motorla yeniden okuyup farkı çıkarır. Belgeye her erişim (görüntüleme, indirme, yeniden okuma, silme) ve her giriş `DATA_DIR/admin-denetim.jsonl`'a yazılır; bu kayıtlar 90 gün tutulur.
- Okuma kalitesi için her belgenin *nasıl* okunduğu da sayılır (tam, kısmi, boş, taranmış, hata ve "ipotek okunamadı" gibi uyarı kodları); bu sayaçlarda içerik ve dosya adı yoktur. "Hatalı okuma bildir" düğmesi seçilen bölümü, kısa notu ve belge arşivlendiyse arşiv kimliğini gönderir; not panelde o belgeye bağlanır.
- Word raporu, rapora eklenen fotoğraflar ve kullanıcının kendi Word şablonu yalnızca istek süresince bellekte işlenir; bunlar arşive girmez, diske yazılmaz.

Sunucu, 5651 sayılı kanun gereği erişim kaydı tutar (IP, zaman, tarayıcı, yapılan işlem; PDF işlemede dosya sayısı ve arşiv kimlikleri): `data/access.jsonl`. Erişim kaydına dosya adı yazılmaz, adlar yalnızca şifreli arşivde durur. Erişim kayıtları, IP bazında ziyaret sayaçları ve ayrı tutulan son notlar 180 gün tutulur (`ERISIM_KAYDI_SAKLAMA_GUN`); süresi dolanlar günde bir silinir, dosya 512 MB'ı aşarsa en eski satırlar atılır. Eski sürümlerin erişim kaydına düz yazdığı dosya adları ilk açılışta ayıklanır.

## Çalıştırma

Node.js 22 (22.13 veya üstü) gerekiyor.

```bash
npm install
npm start
```

Uygulama http://localhost:3000 adresinde açılır.

Docker ile:

```bash
docker build -t takbis-reader .
docker run -p 3000:3000 -v takbis-data:/app/data takbis-reader
```

`/app/data` klasörüne volume bağlamazsanız her yeniden dağıtımda istatistikler, erişim kayıtları ve PDF arşivi silinir. `docker-compose.yml` bunu zaten yapıyor; Dokploy gibi bir panele de bu dosyayla ya da doğrudan Dockerfile ile kurulabilir. Bu klasörü yedekliyorsanız yedekler de 30 günlük saklama sözüne uymalı: `arsiv/` alt klasörünü yedeğe almayın ya da yedekleri 30 günde döndürün.

Dokploy'un "Compose" dağıtımında Environment sekmesine yazılan değerler konteynere yalnızca `docker-compose.yml`'nin `environment:` listesinde adı geçiyorsa ulaşır. Aşağıdaki tablodaki değişkenlerin hepsi orada listelidir; yeni bir değişken eklerseniz oraya da ekleyin, yoksa sessizce boş kalır (ör. `PDF_ARSIV_ANAHTARI` boş kalırsa arşiv kapalı açılır ve hiçbir PDF saklanmaz). Doğrulamak için: `docker compose config` çıktısında `environment` altında görünmeleri gerekir; açılış günlüğünde "Arşiv açık: …" satırı çıkar.

Yönetim paneli için iki sır gerekir; ikisi de yalnızca ortam değişkeniyle verilir, koda ya da depoya girmez:

```bash
openssl rand -base64 32           # PDF_ARSIV_ANAHTARI
node scripts/admin-sifre.mjs      # şifreyi iki kez sorar, ADMIN_SIFRE_OZETI değerini yazar
```

Betik yalnızca güçlü şifre kabul eder (en az 12 karakter; küçük/büyük harf, rakam ve simgeden en az üçü ya da en az 20 karakterlik bir parola cümlesi). Üretim imajında `scripts/` yoktur, betiği depo kopyasında çalıştırın. Özette `$` işaretleri vardır: Docker Compose / Dokploy `.env` dosyasında değeri düz tek tırnak içine alın (`ADMIN_SIFRE_OZETI='scrypt$…'`) ya da her `$` yerine `$$` yazın; tırnaksız ya da çift tırnaklı yazılırsa `$…` parçaları değişken sayılıp silinir, panel "ADMIN_SIFRE_OZETI biçimi geçersiz" diye kapalı kalır. Anahtarı kaybederseniz ya da değiştirirseniz arşivdeki kayıtlar okunamaz (panel kaç kaydın çözülemediğini gösterir); kayıtlar yine süresi dolunca silinir.

İmaj iki aşamada derlenir: önce bütün testler koşar, üretim aşaması ancak testler geçerse oluşur. Bir test kırılırsa derleme durur ve panel eski sürümde kalır. Üretim imajına test belgeleri ve betikler girmez.

## Geliştirme ve testler

```bash
npm test                  # birim + sunucu testleri + golden karşılaştırması (~10–15 sn)
npm run golden:fark       # okuma çıktısı golden'dan nerede ayrılıyor: kayıtlar kimlikle hizalı, alan bazında (--json, --md)
npm run golden:guncelle   # bilinçli bir değişiklikten sonra yeni çıktıyı "doğru" kabul eder
npm run kaynak-ciz -- belge.pdf --cikti /depo/disinda/kutular   # kaynak kutularını sayfa görüntüsüne çizer (PNG)
npm run test:ocr          # taranmış belge testleri (OCR gelene kadar yer tutucu)
```

`test/fixtures/` altındaki PDF'ler gerçek belgelerin anonim kopyaları: tablo çizgileri ve her metin parçası özgün yerinde duruyor, kişi/şirket adları, TCKN/VKN, ada/parsel, yevmiye gibi değerler aynı uzunlukta takma adlarla değiştirilmiş. Her birinin bugünkü okuma çıktısı `test/golden/` altında dondurulmuş; ayrıştırıcıdaki her değişiklik bu çıktılarla karşılaştırılıyor. Fark bilinçli bir iyileştirmeyse `golden:fark` ile gözden geçirip `golden:guncelle` ile kabul edin; golden dosyalarındaki değişiklik de incelemeye girer.

Kendi belgenizden test belgesi üretmek:

```bash
npm run anonimlestir -- /depo/disinda/gercek.pdf test/fixtures/webtapu-yeni-durum.pdf
npm run golden:guncelle -- webtapu-yeni-durum
```

Araç sızıntı, sadakat (okuma motorunun özgün ve kopya üzerindeki çıktısı ve pdf.js 6 öğe konumları aynı) ve görünüm denetimlerini kendisi yapar, biri geçmezse dosyayı yazmaz. Yine de çıkan PDF'e göz atmadan eklemeyin; ayrıntılar [`test/fixtures/BENIOKU.md`](test/fixtures/BENIOKU.md)'de. Depoya giremeyecek gerçek belgeleriniz varsa `TAKBIS_OZEL_KULLIYAT=/yol/belgeler` ile aynı golden testinden geçirebilirsiniz; çıktılar o klasörün `.golden/` alt klasöründe kalır.

Testler GitHub Actions'ta her push ve pull request'te, ayrıca Docker imajı derlenirken koşar.

### Ortam değişkenleri

| Değişken | Açıklama |
|---|---|
| `PORT` | Varsayılan 3000 |
| `DATA_DIR` | İstatistik, erişim kaydı ve şifreli PDF arşivi klasörü, Docker'da `/app/data` |
| `PDF_ARSIV_ANAHTARI` | PDF arşivinin şifreleme anahtarı: 32 bayt, base64 (`openssl rand -base64 32`). Yoksa ya da geçersizse arşiv kapalı kalır, arşive hiçbir PDF yazılmaz; site çalışmaya devam eder, panel nedenini gösterir. |
| `ARSIV_SAKLAMA_GUN` | Arşivde saklama süresi (gün), varsayılan ve en çok 30. Kısaltılabilir; sitedeki gizlilik metinleri "en çok 30 gün" dediği için daha büyük bir değer verilirse 30 kullanılır ve günlüğe uyarı yazılır. |
| `ARSIV_AZAMI_MB` | Arşivin disk tavanı, varsayılan 4096. Aşılırsa en eski kayıtlar silinir. |
| `ADMIN_SIFRE_OZETI` | Yönetim paneli şifresinin scrypt özeti (`scrypt$N$r$p$tuz$ozet`, `node scripts/admin-sifre.mjs` üretir). Şifrenin kendisi hiçbir yerde saklanmaz. |
| `STATS_USER`, `STATS_PASS` | Eski `/stats` kimliği. `ADMIN_SIFRE_OZETI` yoksa geriye uyum için panel şifresi `STATS_PASS` olur, ama yalnızca güçlüyse (betiğin kuralı); zayıfsa ya da ikisi de yoksa panel kapalı kalır ve nedenini söyler. `/stats` artık `/admin#/trafik`'e yönlenir. |
| `TRUST_PROXY` | Uygulamanın güvendiği ters vekil (atlama) sayısı, varsayılan 1 (Traefik). Önde Cloudflare olsa da 1 bırakın: Traefik'in gördüğü eş Cloudflare'in yayımladığı IP aralıklarındaysa gerçek ziyaretçi IP'si `CF-Connecting-IP` başlığından alınır; eş Cloudflare değilse (alan adına doğrudan erişim) bu başlık yok sayılır, yani istemci uyduramaz. Hız sınırları, yükleme/rapor kapıları ve erişim kaydı bu IP'yi kullanır. 2 yalnızca Traefik Cloudflare'e güvenecek biçimde ayarlıysa (`forwardedHeaders.trustedIPs`) doğru olur; gereğinden büyük verirseniz istemci `X-Forwarded-For` ile sahte IP yazdırabilir. |
| `CLOUDFLARE_EK_ARALIKLAR` | İsteğe bağlı. Cloudflare IP listesini (kodda sabit, https://www.cloudflare.com/ips/) genişletir: virgül ya da boşlukla ayrılmış CIDR, ör. `198.51.100.0/24, 2001:db8::/32`. |
| `ERISIM_KAYDI_SAKLAMA_GUN` | Erişim kaydı, IP bazlı ziyaretçi tablosu ve ayrı tutulan son notların saklama süresi (gün), varsayılan 180. Gizlilik sayfası bu süreyi yazar; değiştirirseniz orayı da güncelleyin. |
| `ERISIM_KAYDI_AZAMI_MB` | Erişim kaydının (access.jsonl) boyut tavanı, varsayılan 512; aşılınca en eski satırlar atılır. |
| `PDF_ISCI_SAYISI`, `PDF_ISCI_BELLEK_MB` | PDF okuma alt süreçleri: sayı (varsayılan en çok 2) ve süreç başına bellek eşiği (varsayılan 600). Kötü niyetli ya da aşırı karmaşık PDF süreci ve sunucuyu kilitleyemez; eşiği aşan okuma Türkçe hatayla reddedilir. |
| `MAX_UPLOAD_MB` | Bir istekteki toplam yükleme sınırı, varsayılan 150. Dosya başına sınır 25 MB. |
| `NVI_PROXY` | İsteğe bağlı. NVİ adres (UAVT) sorgusu için çıkış proxy'si, `http://kullanici:sifre@host:port`. NVİ sunucu IP'sini engellerse ve bu verilmemişse uygulama ücretsiz Türkiye proxy listelerini deniyor; o yol yavaş ve güvenilmez. |

## Dosyalar

```
src/
  server.js    Express sunucusu ve API uçları
  belge/       PDF okuma: pdf.js 6 ile konumlu metin ve tablo çizgileri (pdf.js),
               tablo kurma (tablo.js), biçim algılama (bicim.js), Web Tapu, banka,
               UYAP ve kurum ayrıştırıcıları (webtapu.js, banka.js, uyap.js, kurum.js),
               çok kayıtlı PDF (coklu.js), öz denetim (denetim.js)
  rapor-ekleri/ Word raporuna eklentilerin bölümleri (karşılaştırma, imar, emsal, kolaj)
  sablon*.js   Kullanıcının .docx şablonuyla rapor (docxtemplater, ayrı iş parçacığında)
  uclar/       Ek API uçları (ör. /api/sablon-rapor); dosya başına otomatik yüklenir
  konum.js     NVİ UAVT (TKGM parsel sorgusu kapalı: public/js/konum.js, TKGM_ACIK)
  cevre-veri.js  Yakın çevre: src/veri/cevre-tr.bin.gz (OpenStreetMap, ODbL; yenileme scripts/cevre-veri/)
  imar-belediye.js  Belediye e-İmar sayfasından (MOSKGIS) tek parselin imar durumu
  rapor.js     Word raporu
  stats.js     Ziyaret sayacı, okuma kalitesi ve geri bildirim sayaçları, erişim kayıtları
  arsiv.js     Yüklenen PDF'lerin şifreli arşivi (AES-256-GCM, en çok 30 gün)
  admin/       Yönetim paneli: oturum, API, yeniden okuma farkı, denetim kaydı
  belge/       Okuma giriş noktası (belgeOku) ve okuma durumu (tam/kısmi/boş/taranmış/hata)
scripts/
  admin-sifre.mjs              Yönetim paneli şifresinin özeti (ADMIN_SIFRE_OZETI)
  anonimlestir.mjs + anonim/   Gerçek PDF'ten konumu korunmuş anonim test belgesi
  taranmis-uret.mjs            Test belgesinin taranmış (yalnızca görüntü) sürümü
  golden.mjs                   golden:fark (hizalı fark) ve golden:guncelle
  kaynak-ciz.mjs               Geliştirici aracı: kaynak kutularını sayfa görüntüsüne çizer (PNG)
test/          node:test testleri, fixtures/ (anonim PDF'ler), golden/ (beklenen çıktılar)
public/
  index.html   Ana arayüz (framework yok); eklentiler public/js/*.js ve public/css/*.css
  js/          Eklentiler: kaynak paneli, karşılaştırma, imar, emsal, kolaj, şablon, depo (IndexedDB)
  vendor/pdfjs/ pdf.js 6 (değiştirilmemiş kopya; npm run vendor:pdfjs ile yenilenir)
  alan-olcumu.html + olcum/   Plandan alan ölçümü (pdf.js 6 ile tarayıcıda)
  *.html       Takyidat, şerh/beyan, haciz/ipotek, SSS ve gizlilik sayfaları
  admin/       Yönetim paneli arayüzü (/admin): arşivdeki PDF ve okuma çıktısı yan yana
```

Arayüz tasarım kuralları `DESIGN.md`'de, ürünün neyi yapıp neyi yapmadığı `PRODUCT.md`'de.

## Yasal not

Bu uygulamanın Tapu ve Kadastro Genel Müdürlüğü ya da başka bir resmî kurumla ilgisi yok. Kimse adına e-Devlet'e veya Web Tapu'ya giriş yapmaz, tapu kaydı sorgulamaz. Sadece sizin kendi indirdiğiniz PDF'i okur. Çıktılar bilgi amaçlıdır, resmî belge yerine geçmez; güncel ve resmî kayıt için [Web Tapu](https://webtapu.tkgm.gov.tr/) esastır.

Parsel konumunu kullanıcı ekliyor; TKGM [Parsel Sorgu](https://parselsorgu.tkgm.gov.tr/) Aralık 2026'dan beri e-Devlet girişi istediği için oraya otomatik sorgu gönderilmiyor. Adres ve çevre bilgisi OpenStreetMap'ten geliyor.

## İletişim

Furkan Yıldırım · https://furkanyildirim.com
