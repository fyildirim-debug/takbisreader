# TAKBİS Okuyucu

Web Tapu'dan indirilen tapu kayıt örneği (takyidat) PDF'ini okuyup içindeki kayıtları tabloya döken küçük bir web uygulaması. Değerleme raporu yazarken takyidatı PDF'ten elle aktarmaktan sıkılınca yazdım.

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

- Kütük özeti: kayıtları "devri engelleyen", "değeri etkileyen" ve "incelenmeli" diye ayırıyor, toplam ipotek yükünü hesaplıyor. Tanımadığı bir kaydı temiz saymıyor, incelenmeli'ye atıyor.
- Rapora yapıştırılacak "Tapu Takyidat Bilgileri" metni ve Word (.docx) rapor iskeleti
- Excel/CSV ve JSON dışa aktarma
- TKGM parsel sorgusundan pafta, koordinat ve parsel sınırı; yüzölçümünü TAKBİS'teki değerle karşılaştırıyor
- OpenStreetMap üzerinden adres ve yakın çevredeki okul, hastane, market, durak mesafeleri
- Plandan alan ölçümü (`/alan-olcumu`): kat planı PDF'i ya da görseli üzerinde ölçüsü bilinen bir çizgiyle ölçek koyup odaları köşe köşe çiziyorsunuz; m², çevre ve kenar uzunlukları, kategori toplamları, Excel'e kopyalama ve ölçümlü plan görseli. Tamamen tarayıcıda çalışır, plan sunucuya gitmez.

Birden fazla PDF aynı anda yüklenebilir. Taranmış (metin katmanı olmayan) PDF'ler ve metinli PDF'in arasına eklenmiş taranmış sayfalar OCR ile okunuyor: Tesseract'ın Türkçe modeli sunucuda, ağa çıkmadan çalışıyor; filigran ve toz lekeleri silinip eğiklik düzeltiliyor, yan ya da ters taranmış sayfa döndürülüyor, tablo çizgileri görüntüden bulunuyor ve okunan metin aynı ayrıştırıcıdan geçiyor. Bu belgeler künyede "OCR" damgası ve ortalama tanıma güveniyle işaretleniyor; görüntüden okunamayan satırlar ve biçimine uymayan değerler (ör. harf karışmış tutar) ayrıca uyarılıyor. Değerler görüntüden tanındığı için belgeyle karşılaştırılmalı.

Ayrıştırma metnin sayfadaki konumuyla çalışıyor: pdf.js ile her kelimenin x/y yeri ve tablo çizgileri okunuyor, tablo sütun ve satır sınırlarından kuruluyor. Sayfa arasında bölünen satırlar ve sayfa sonunda bölünen başlıklar birleştiriliyor; çapraz "BİLGİ AMAÇLIDIR" filigranı, sayfa numarası ve doğrulama metni konumlarından ayıklanıyor. Her belge için öz denetim yapılıyor: başlığı olup okunamayan bölüm, belgede görülen satır sayısıyla okunan kayıt sayısının tutmaması gibi durumlar uyarı olarak dönüyor. Yine de çıktıyı belgeyle karşılaştırmadan rapora koymayın. Yakalayamadığı bir belge olursa issue açarsanız bakarım (kişisel bilgileri silerek).

## Gizlilik

Yüklenen PDF'ler bellekte işlenir, diske yazılmaz, sunucuda saklanmaz. İşlenen belgelerin listesi sadece sizin tarayıcınızda (localStorage) durur.

Okuma kalitesini izlemek için her belgenin yalnızca *nasıl* okunduğu sayılır (tam, kısmi, boş, taranmış, hata ve "ipotek okunamadı" gibi uyarı kodları); içerik ve dosya adı tutulmaz. Belge görünümündeki "Hatalı okuma bildir" düğmesi yalnızca seçtiğiniz bölümü ve yazdığınız kısa notu gönderir.

Sunucu, 5651 sayılı kanun gereği erişim kaydı tutar (IP, zaman, tarayıcı, yapılan işlem): `data/access.jsonl`.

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

`/app/data` klasörüne volume bağlamazsanız her yeniden dağıtımda istatistikler ve erişim kayıtları silinir. `docker-compose.yml` bunu zaten yapıyor; Dokploy gibi bir panele de bu dosyayla ya da doğrudan Dockerfile ile kurulabilir.

İmaj iki aşamada derlenir: önce bütün testler koşar, üretim aşaması ancak testler geçerse oluşur. Bir test kırılırsa derleme durur ve panel eski sürümde kalır. Üretim imajına test belgeleri ve betikler girmez.

## Geliştirme ve testler

```bash
npm test                  # birim + sunucu testleri + golden karşılaştırması (~1 sn)
npm run golden:fark       # okuma çıktısı golden'dan nerede ayrılıyor, alan bazında (--json ile makine okunur)
npm run golden:guncelle   # bilinçli bir değişiklikten sonra yeni çıktıyı "doğru" kabul eder
npm run test:ocr          # taranmış belgelerin OCR testleri: doğruluk, OCR golden'ı, yan/ters/lekeli/karışık tarama (yavaş, ~1 dk; npm test'e girmez)
npm run ocr:golden        # OCR golden'larını yeniden üretir, her belgenin doğruluk ölçümünü yazar
```

`test/fixtures/` altındaki PDF'ler gerçek belgelerin anonim kopyaları: tablo çizgileri ve her metin parçası özgün yerinde duruyor, kişi/şirket adları, TCKN/VKN, ada/parsel, yevmiye gibi değerler aynı uzunlukta takma adlarla değiştirilmiş. Her birinin bugünkü okuma çıktısı `test/golden/` altında dondurulmuş; ayrıştırıcıdaki her değişiklik bu çıktılarla karşılaştırılıyor. Fark bilinçli bir iyileştirmeyse `golden:fark` ile gözden geçirip `golden:guncelle` ile kabul edin; golden dosyalarındaki değişiklik de incelemeye girer.

Kendi belgenizden test belgesi üretmek:

```bash
npm run anonimlestir -- /depo/disinda/gercek.pdf test/fixtures/webtapu-yeni-durum.pdf
npm run golden:guncelle -- webtapu-yeni-durum
```

Araç sızıntı, eski okuma hattıyla sadakat ve yeni motor görünümü denetimlerini kendisi yapar, biri geçmezse dosyayı yazmaz. Yine de çıkan PDF'e göz atmadan eklemeyin; ayrıntılar [`test/fixtures/BENIOKU.md`](test/fixtures/BENIOKU.md)'de. Depoya giremeyecek gerçek belgeleriniz varsa `TAKBIS_OZEL_KULLIYAT=/yol/belgeler` ile aynı golden testinden geçirebilirsiniz; çıktılar o klasörün `.golden/` alt klasöründe kalır.

Testler GitHub Actions'ta her push ve pull request'te, ayrıca Docker imajı derlenirken koşar.

### Ortam değişkenleri

| Değişken | Açıklama |
|---|---|
| `PORT` | Varsayılan 3000 |
| `DATA_DIR` | İstatistik ve erişim kaydı klasörü, Docker'da `/app/data` |
| `STATS_USER`, `STATS_PASS` | `/stats` panelinin kullanıcı adı ve şifresi. Verilmezse panel kapalı kalır. |
| `TRUST_PROXY` | Önündeki ters vekil sayısı, varsayılan 1. Traefik'in önünde Cloudflare da varsa 2. Gereğinden büyük verirseniz istemci `X-Forwarded-For` ile sahte IP yazdırabilir. |
| `MAX_UPLOAD_MB` | Bir istekteki toplam yükleme sınırı, varsayılan 150. Dosya başına sınır 25 MB. |
| `OCR_KAPALI` | `1` verilirse taranmış PDF'ler OCR'lanmaz; "metin katmanı yok" uyarısıyla döner. |
| `OCR_SINIR` | IP başına 10 dakikada OCR'lanan en çok taranmış belge, varsayılan 10. Aşılınca belge OCR'sız ve nedeni yazılı döner. OCR belge başına en çok 12 sayfa ve istek başına ~90 sn okur. |
| `NVI_PROXY` | İsteğe bağlı. NVİ adres (UAVT) sorgusu için çıkış proxy'si, `http://kullanici:sifre@host:port`. NVİ sunucu IP'sini engellerse ve bu verilmemişse uygulama ücretsiz Türkiye proxy listelerini deniyor; o yol yavaş ve güvenilmez. |

## Dosyalar

```
src/
  server.js    Express sunucusu ve API uçları
  belge/       PDF okuma: pdf.js 6 ile konumlu metin ve tablo çizgileri (pdf.js),
               tablo kurma (tablo.js), biçim algılama (bicim.js), Web Tapu ve
               banka ayrıştırıcıları (webtapu.js, banka.js), öz denetim (denetim.js)
  konum.js     TKGM parsel, Nominatim, Overpass, NVİ UAVT
  rapor.js     Word raporu
  stats.js     Ziyaret sayacı, okuma kalitesi ve geri bildirim sayaçları, erişim kayıtları, /stats paneli
  belge/       Okuma giriş noktası (belgeOku) ve okuma durumu (tam/kısmi/boş/taranmış/hata)
scripts/
  anonimlestir.mjs + anonim/   Gerçek PDF'ten konumu korunmuş anonim test belgesi
  taranmis-uret.mjs            Test belgesinin taranmış (yalnızca görüntü) sürümü
  golden.mjs                   golden:fark ve golden:guncelle
test/          node:test testleri, fixtures/ (anonim PDF'ler), golden/ (beklenen çıktılar)
public/
  index.html   Arayüzün tamamı (tek dosya, framework yok)
  alan-olcumu.html + olcum/   Plandan alan ölçümü (pdf.js 3.11 ile tarayıcıda)
  *.html       Takyidat, şerh/beyan, haciz/ipotek, SSS ve gizlilik sayfaları
```

Arayüz tasarım kuralları `DESIGN.md`'de, ürünün neyi yapıp neyi yapmadığı `PRODUCT.md`'de.

## Yasal not

Bu uygulamanın Tapu ve Kadastro Genel Müdürlüğü ya da başka bir resmî kurumla ilgisi yok. Kimse adına e-Devlet'e veya Web Tapu'ya giriş yapmaz, tapu kaydı sorgulamaz. Sadece sizin kendi indirdiğiniz PDF'i okur. Çıktılar bilgi amaçlıdır, resmî belge yerine geçmez; güncel ve resmî kayıt için [Web Tapu](https://webtapu.tkgm.gov.tr/) esastır.

Parsel bilgisi TKGM'nin herkese açık [Parsel Sorgu](https://parselsorgu.tkgm.gov.tr/) servisinden, adres ve çevre bilgisi OpenStreetMap'ten geliyor.

## İletişim

Furkan Yıldırım · https://furkanyildirim.com
