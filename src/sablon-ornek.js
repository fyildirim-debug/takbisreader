/**
 * Örnek rapor şablonu — katalogdaki TÜM etiketleri gösterir; kendi motorundan (src/sablon.js)
 * geçince eksiksiz dolar. Görünüşü Word raporuyla (src/rapor.js) aynı: Calibri, gri bölüm
 * başlıkları, cetvelli tablolar.
 *
 * Ayrı modüldür: "docx" kitaplığı yalnızca örnek şablon istendiğinde yüklenir; şablon dolduran
 * iş parçacığı (src/sablon-isci.js) onu hiç yüklemez.
 */
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, BorderStyle, AlignmentType, ShadingType,
} from 'docx';

const FONT = 'Calibri';
const GRI = 'D9D9D9';
const SAYFA_EN = 11906, KENAR_PAY = 1134;          // A4, 2 cm kenar boşluğu
const YAZI_EN = SAYFA_EN - 2 * KENAR_PAY;          // 9638 twip
const KENAR = { style: BorderStyle.SINGLE, size: 4, color: 'A6A6A6' };
const KENARLAR = { top: KENAR, bottom: KENAR, left: KENAR, right: KENAR };

const kos = (text, o = {}) => new TextRun({ text, font: FONT, size: o.size || 21, bold: !!o.bold, italics: !!o.italic, color: o.color });
// Blok etiketleri ({{#…}}, {{^…}}, {{/…}}) şablonda küçük ve gri yazılır: yapıyı gösterir, dar tablo
// hücresini şişirmez; çıktıda zaten silinirler. Değer etiketleri ve metin kendi biçimini korur.
function kosular(metin, o = {}) {
  return String(metin).split(/(\{\{[#^/][^{}]*\}\})/).filter(Boolean)
    .map((t) => (/^\{\{[#^/]/.test(t) ? kos(t, { size: 14, color: '8C8C8C' }) : kos(t, o)));
}
function par(icerik, o = {}) {
  const parcalar = (Array.isArray(icerik) ? icerik : [icerik])
    .flatMap((x) => (typeof x !== 'string' ? [x] : o.blokKucuk ? kosular(x, o) : [kos(x, o)]));
  return new Paragraph({
    spacing: { before: o.before || 0, after: o.after == null ? 80 : o.after },
    alignment: o.align, keepNext: o.keepNext, shading: o.shading, border: o.border, indent: o.indent,
    children: parcalar,
  });
}
const bolumBasligi = (text) => new Paragraph({
  spacing: { before: 320, after: 120 }, keepNext: true,
  shading: { type: ShadingType.CLEAR, fill: GRI },
  children: [kos(text, { bold: true, size: 22 })],
});
const altBaslik = (text) => par(text, { bold: true, keepNext: true, before: 120, after: 60 });

function hucre(icerik, en, o = {}) {
  const paragraflar = (Array.isArray(icerik) ? icerik : [icerik]).map((x) => (x instanceof Paragraph ? x : par(x, { after: 0, size: o.size, bold: o.bold, blokKucuk: true })));
  return new TableCell({
    width: { size: en, type: WidthType.DXA },
    borders: KENARLAR,
    shading: o.zemin ? { type: ShadingType.CLEAR, fill: o.zemin } : undefined,
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    children: paragraflar,
  });
}
function kvTablo(satirlar) {
  const sol = Math.round(YAZI_EN * 0.35), sag = YAZI_EN - sol;
  return new Table({
    width: { size: YAZI_EN, type: WidthType.DXA },
    columnWidths: [sol, sag],
    rows: satirlar.map(([k, v]) => new TableRow({
      cantSplit: true,
      children: [hucre(k, sol, { bold: true, zemin: 'F2F2F2', size: 20 }), hucre(v, sag, { size: 20 })],
    })),
  });
}
// Başlık satırı + tek döngü satırı. Açılış ve kapanış aynı satırın FARKLI hücrelerindeyse
// docxtemplater satırın tamamını çoğaltır (hangi hücreler olduğu fark etmez); açılış dar sıra
// sütunu yerine ilk geniş sütuna konur ki şablonda okunaklı dursun.
function donguTablosu(basliklar, hucreler, genislikler, boyut = 18) {
  return new Table({
    width: { size: YAZI_EN, type: WidthType.DXA },
    columnWidths: genislikler,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: basliklar.map((b, i) => hucre(b, genislikler[i], { bold: true, zemin: 'F2F2F2', size: boyut })) }),
      new TableRow({ cantSplit: true, children: hucreler.map((h, i) => hucre(h, genislikler[i], { size: boyut })) }),
    ],
  });
}

function ornekBelgeKur() {
  const notStil = { shading: { type: ShadingType.CLEAR, fill: 'F2F2F2' }, border: { left: { style: BorderStyle.SINGLE, size: 18, color: '7F7F7F', space: 8 } }, indent: { left: 160 }, size: 19, after: 40 };
  // Blok etiketleri kendi paragraflarında durur: paragraphLoop bu paragrafları çıktıdan
  // tümüyle siler, raporda boş satır kalmaz. (Etiket aynı paragrafta metinle dursaydı
  // koşul yanlışken içi boş bir paragraf geride kalırdı.)
  const etiketSatiri = (t) => par(t, { size: 16, color: '7F7F7F', after: 0 });
  const blok = (acilis, icerik) => {
    const ad = acilis.replace(/^\{\{[#^]|\}\}$/g, '');
    return [etiketSatiri(acilis), ...icerik, etiketSatiri(`{{/${ad}}}`)];
  };
  const soluk = (t) => par(t, { italic: true, color: '808080', size: 20 });
  const madde = (t) => par(t, { size: 20, after: 40 });

  const children = [
    // --- Şablon notu: {{#sablonNotu}} ile {{/sablonNotu}} arası rapora girmez ---
    ...blok('{{#sablonNotu}}', [
      par('ÖRNEK ŞABLON — NASIL KULLANILIR? (bu gri kutu raporda görünmez)', { ...notStil, bold: true }),
      par('Bu belge TAKBİS Okuyucu’nun örnek rapor şablonudur. Çift süslü parantezle yazılmış etiketler rapor oluşturulurken açık belgedeki bilgilerle doldurulur. Bu belgeyi düzenleyerek kullanabilir ya da etiketleri kendi Word şablonunuza kopyalayabilirsiniz; tüm etiketlerin listesi sitedeki “Şablon etiketleri” penceresindedir.', notStil),
      par('Değer: {{tapu.ada}} gibi noktalı ad yazın. Döngü: {{#malikler}} … {{/malikler}} arası her malik için tekrarlanır; açılış ve kapanış bir tablo satırının farklı hücrelerindeyse satırın tamamı çoğalır. Döngü içinde {{ad}} o malikin, {{tapu.ada}} gibi dış alanlar yine belgenin değeridir; {{$sira}} satır numarasıdır. Liste alanları yalnızca kendi bloklarının içinde dolar; blok dışında ilk kayıt için {{malikler.0.ad}} yazın.', notStil),
      par('Koşul: {{#ipotekVar}} … {{/ipotekVar}} yalnızca ipotek varsa, {{^ipotekVar}} … {{/ipotekVar}} yalnızca yoksa görünür. Her etiket koşul olabilir: {{#uzman.bolge}} … {{/uzman.bolge}} alan doluysa görünür. Blok etiketlerini ayrı satırlara yazarsanız raporda boş satır kalmaz.', notStil),
      par('Fotoğraflar: bir paragrafa tek başına @fotograflar etiketini (çift süslü parantez içinde) yazın; fotoğraflar başlıklarıyla iki sütunlu tabloya yerleşir (dar bir tablo hücresinde tek sütun). Aşağıdaki “Fotoğraflar” bölümüne bakın.', notStil),
      par('Yazım hataları rapor oluşturulurken adıyla bildirilir. Şablon yalnızca kendi tarayıcınızda saklanır; sunucuda tutulmaz.', notStil),
    ]),

    par('TAŞINMAZ DEĞERLEME RAPORU', { bold: true, size: 26, align: AlignmentType.CENTER, before: 120, after: 240 }),
    kvTablo([
      ['Rapor No', '{{rapor.no}}'],
      ['Rapor Tarihi', '{{rapor.tarih}}'],
      ['Kaynak Belge', '{{rapor.dosyaAdi}}'],
      ['İl / İlçe', '{{tapu.il}} / {{tapu.ilce}}'],
      ['Ada / Parsel', '{{tapu.ada}} / {{tapu.parsel}}'],
      ['Pafta No', '{{konum.pafta}}'],
      ['Koordinat (Enlem, Boylam)', '{{konum.koordinat}}'],
      ['Adres', '{{konum.adres}}'],
      ['UAVT Kodu', '{{konum.uavt}}'],
    ]),
    ...blok('{{^konumVar}}', [soluk('Konum bilgisi (TKGM) sorgulanmamıştır.')]),

    bolumBasligi('TAPU KAYIT BİLGİSİ'),
    kvTablo([
      ['Zemin Tipi', '{{tapu.zeminTipi}}'],
      ['Taşınmaz Kimlik No', '{{tapu.tasinmazKimlikNo}}'],
      ['İl/İlçe', '{{tapu.ilIlce}}'],
      ['Kurum Adı', '{{tapu.kurumAdi}}'],
      ['Mahalle/Köy', '{{tapu.mahalleKoy}}'],
      ['Mevkii', '{{tapu.mevkii}}'],
      ['Cilt/Sayfa No', '{{tapu.ciltSayfaNo}}'],
      ['Kayıt Durumu', '{{tapu.kayitDurum}}'],
      ['Ada/Parsel', '{{tapu.adaParsel}}'],
      ['AT Yüzölçüm (m²)', '{{tapu.atYuzolcum}}'],
      ['Bağımsız Bölüm Nitelik', '{{tapu.bbNitelik}}'],
      ['B.B. Yüzölçümü', 'Brüt: {{tapu.bbBrut}}    Net: {{tapu.bbNet}}'],
      ['Blok/Kat/Giriş/BBNo', '{{tapu.blokKatGiris}}'],
      ['Blok, Kat, Giriş, B.B. No', 'Blok: {{tapu.blok}}    Kat: {{tapu.kat}}    Giriş: {{tapu.giris}}    B.B. No: {{tapu.bbNo}}'],
      ['Arsa Pay/Payda', '{{tapu.arsaPayPayda}}'],
      ['Ana Taşınmaz Nitelik', '{{tapu.anaTasinmazNitelik}}'],
      ['Zemin No', '{{tapu.zeminNo}}'],
      ['Ana Taşınmaz Cilt/Sayfa No', '{{tapu.anaCiltSayfaNo}}'],
    ]),

    bolumBasligi('MALİKLER'),
    // Tablolar koşul bloğundadır: malik ya da madde yoksa yalnızca başlık satırından oluşan boş
    // tablo kalmaz (taranmış belge, maddesiz Kütük Özeti)
    ...blok('{{#malikVar}}', [
      donguTablosu(
        ['Sıra', 'Malik', 'Baba Adı', 'Hisse', 'Edinme Sebebi', 'Edinme Tarihi', 'Yevmiye'],
        ['{{$sira}}', '{{#malikler}}{{ad}}', '{{babaAdi}}', '{{hisse}}', '{{edinmeSebebi}}', '{{edinmeTarihi}}', '{{edinmeYevmiye}}{{/malikler}}'],
        [500, 2300, 1100, 1000, 2238, 1300, 1200],
      ),
    ]),
    ...blok('{{^malikVar}}', [soluk('Malik bilgisi belgeden okunamamıştır.')]),
    par([kos('Malik(ler): ', { bold: true }), kos('{{malikMetni}}')], { before: 80 }),

    bolumBasligi('TAPU TAKYİDAT BİLGİLERİ'),
    altBaslik('Rapora hazır takyidat metni'),
    par('{{takyidat.metin}}', { size: 20 }),
    ...blok('{{#sablonNotu}}', [par('Aşağıda aynı bilgiler kayıt kayıt listelenmiştir. Raporunuzda hazır metni ya da listeyi kullanıp diğerini silin.', notStil)]),
    altBaslik('Takyidat dökümü (kayıt kayıt)'),
    // Belgedeki kayıtlar okunamadıysa (taranmış ya da TAKBİS olmayan PDF) boş liste "kayıt yok" demek
    // değildir: "… bulunmamaktadır" satırları {{^okunamadi}} içindedir, yerine uyarı yazılır
    ...blok('{{#okunamadi}}', [par('Belgedeki takyidat kayıtları otomatik olarak okunamamıştır; aşağıdaki hanelerde kayıt görünmemesi kayıt bulunmadığı anlamına gelmez. Beyan, şerh ve rehin (ipotek) kayıtları belge üzerinden ayrıca kontrol edilmelidir.', { size: 20, bold: true })]),

    altBaslik('Beyanlar Hanesinde:'),
    ...blok('{{#takyidat.beyanlar}}', [madde('-{{aciklama}}')]),
    ...blok('{{^okunamadi}}', blok('{{^beyanVar}}', [madde('Herhangi bir beyan kaydı bulunmamaktadır.')])),

    altBaslik('Şerhler Hanesinde:'),
    ...blok('{{#takyidat.serhler}}', [madde('-{{aciklama}} [{{tur}}]')]),
    ...blok('{{^okunamadi}}', blok('{{^serhVar}}', [madde('Herhangi bir şerh kaydı bulunmamaktadır.')])),
    ...blok('{{#haczVar}}', [par('Taşınmaz üzerinde {{takyidat.icraiHaciz}} adet icrai haciz, {{takyidat.ihtiyatiHaciz}} adet ihtiyati haciz ve {{takyidat.kamuHaczi}} adet kamu haczi bulunmaktadır.', { size: 20, bold: true })]),

    altBaslik('Rehinler Hanesinde:'),
    ...blok('{{#takyidat.rehinler}}', [madde('-{{metin}}')]),
    ...blok('{{^okunamadi}}', blok('{{^ipotekVar}}', [madde('Herhangi bir rehin (ipotek) kaydı bulunmamaktadır.')])),
    ...blok('{{#ipotekVar}}', [
      par('', { after: 40 }),
      donguTablosu(
        ['Sıra', 'Alacaklı', 'Borç', 'Derece/Sıra', 'Faiz', 'Tarih', 'Yevmiye'],
        ['{{$sira}}', '{{#takyidat.rehinler}}{{alacakli}}', '{{borc}}', '{{dereceSira}}', '{{faiz}}', '{{tarih}}', '{{yevmiye}}{{/takyidat.rehinler}}'],
        [500, 2838, 1500, 1100, 1300, 1300, 1100],
      ),
    ]),

    altBaslik('Rehinlere Ait Şerhler:'),
    ...blok('{{#takyidat.rehinSerhleri}}', [madde('-{{aciklama}}')]),
    ...blok('{{^okunamadi}}', blok('{{^rehinSerhiVar}}', [madde('Rehinlere ait herhangi bir şerh kaydı bulunmamaktadır.')])),

    bolumBasligi('KÜTÜK ÖZETİ (ÖN DEĞERLENDİRME)'),
    kvTablo([
      ['Hüküm', '{{kutukOzeti.hukum}} — {{kutukOzeti.gerekce}}'],
      ['Devri yasaklayan kayıt', '{{kutukOzeti.engel}}'],
      ['İzne ya da ödemeye bağlayan kayıt', '{{kutukOzeti.sart}}'],
      ['Alıcıyı ya da değeri etkileyen kayıt', '{{kutukOzeti.etki}}'],
      ['İncelenmesi gereken kayıt', '{{kutukOzeti.incele}}'],
      ['İpotek', '{{kutukOzeti.ipotekAdet}} kayıt{{#ipotekVar}}, toplam {{kutukOzeti.ipotekYuku}} ({{kutukOzeti.musterekIpotek}} müşterek){{/ipotekVar}}'],
    ]),
    ...blok('{{#sartVar}}', [par('Belgede devri izne, rızaya ya da ödemeye bağlayan kayıt bulunmaktadır; ayrıntılar aşağıdadır.', { bold: true, before: 80 })]),
    ...blok('{{#engelVar}}', [par('Belgede devri yasaklayan kayıt bulunmaktadır; ayrıntılar aşağıdadır.', { bold: true, before: 80 })]),
    ...blok('{{#maddeVar}}', [
      par('', { after: 60 }),
      donguTablosu(
        ['Sıra', 'Tür', 'Kayıt', 'Açıklama', 'Yevmiye'],
        ['{{$sira}}', '{{tur}}', '{{ad}}', '{{#kutukOzeti.maddeler}}{{aciklama}}', '{{yevmiye}}{{/kutukOzeti.maddeler}}'],
        [500, 900, 1800, 5238, 1200],
      ),
    ]),
    altBaslik('Kanaat'),
    par('{{kutukOzeti.kanaat}}', { size: 20 }),

    bolumBasligi('BÖLGE ÖZELLİKLERİ'),
    par('{{uzman.bolge}}'),
    bolumBasligi('GAYRİMENKULÜN TEKNİK ÖZELLİKLERİ'),
    par('{{uzman.teknik}}'),
    bolumBasligi('İSKAN BİLGİSİ'),
    par('{{uzman.iskan}}'),

    bolumBasligi('İMAR DURUMU'),
    ...blok('{{#imarVar}}', [
      kvTablo([
        ['Plan Fonksiyonu', '{{imar.fonksiyon}}'],
        ['TAKS / KAKS / Emsal', '{{imar.taks}} / {{imar.kaks}} / {{imar.emsal}}'],
        ['Hmax / Kat Adedi', '{{imar.hmax}} / {{imar.katAdedi}}'],
        ['Yapı Nizamı', '{{imar.nizam}}'],
        ['Çekme Mesafeleri', '{{imar.cekmeler}}'],
        ['Plan Tarihi / Ölçeği', '{{imar.planTarihi}} / {{imar.planOlcegi}}'],
        ['Plan Notları', '{{imar.planNotlari}}'],
        ['Kaynak', '{{imar.kaynak}}'],
      ]),
    ]),
    ...blok('{{^imarVar}}', [soluk('İmar bilgisi girilmemiştir.')]),
    altBaslik('İmar Durumu Açıklama / Plan Notu:'),
    par('{{uzman.imar}}'),

    bolumBasligi('DEĞERLEMEYİ ETKİLEYEN FAKTÖRLER'),
    altBaslik('Olumlu Faktörler:'),
    par('{{uzman.olumlu}}'),
    altBaslik('Olumsuz Faktörler:'),
    par('{{uzman.olumsuz}}'),

    bolumBasligi('EMSAL KARŞILAŞTIRMASI'),
    ...blok('{{#emsalVar}}', [
      donguTablosu(
        ['No', 'Adres', 'Nitelik', 'Alan (m²)', 'Fiyat', 'Birim Fiyat', 'Düzeltme', 'Düz. Birim', 'Tarih', 'Kaynak'],
        ['{{no}}', '{{#emsal.satirlar}}{{adres}}', '{{nitelik}}', '{{alan}}', '{{fiyat}}', '{{birimFiyat}}', '{{duzeltmeYuzde}}', '{{duzeltilmisBirim}}', '{{tarih}}', '{{kaynak}}{{/emsal.satirlar}}'],
        [450, 1800, 1000, 800, 1100, 1000, 850, 1000, 838, 800],
        16,
      ),
      par('', { after: 60 }),
      kvTablo([
        ['Emsal Sayısı', '{{emsal.ozet.emsalSayisi}}'],
        ['Ortalama / Medyan (TL/m²)', '{{emsal.ozet.ortalama}} / {{emsal.ozet.medyan}}'],
        ['En Düşük / En Yüksek (TL/m²)', '{{emsal.ozet.enDusuk}} / {{emsal.ozet.enYuksek}}'],
        ['Önerilen Birim Değer', '{{emsal.ozet.onerilenBirim}}'],
        ['Konu Taşınmaz Alanı', '{{emsal.ozet.konuAlan}}'],
        ['Tahmini Değer', '{{emsal.ozet.tahminiDeger}} ({{emsal.ozet.tahminiDegerYazi}})'],
      ]),
    ]),
    ...blok('{{^emsalVar}}', [soluk('Emsal tablosu doldurulmamıştır.')]),
    altBaslik('Emsaller:'),
    par('{{uzman.emsaller}}'),
    altBaslik('Emsaller ile ilgili Diğer Açıklamalar:'),
    par('{{uzman.emsalAciklama}}'),

    bolumBasligi('NOTLAR / DÜŞÜNCELER / FİYATLANDIRMA'),
    par('{{uzman.fiyatlandirma}}'),

    bolumBasligi('ÖNCEKİ BELGEYLE KARŞILAŞTIRMA'),
    ...blok('{{#karsilastirmaVar}}', [
      par([kos('Karşılaştırılan belge: ', { bold: true }), kos('{{karsilastirma.onceki.dosyaAdi}} ({{karsilastirma.onceki.tarih}})')]),
      par('{{karsilastirma.ozet}}', { size: 20 }),
      altBaslik('Eklenen kayıtlar:'),
      ...blok('{{#karsilastirma.eklenen}}', [madde('+ {{tur}}: {{aciklama}}')]),
      altBaslik('Kalkan kayıtlar:'),
      ...blok('{{#karsilastirma.kalkan}}', [madde('− {{tur}}: {{aciklama}}')]),
      altBaslik('Değişen alanlar:'),
      donguTablosu(
        ['Alan', 'Önceki', 'Yeni'],
        ['{{#karsilastirma.degisen}}{{alan}}', '{{eski}}', '{{yeni}}{{/karsilastirma.degisen}}'],
        [2638, 3500, 3500],
      ),
    ]),
    ...blok('{{^karsilastirmaVar}}', [soluk('Önceki bir belgeyle karşılaştırma yapılmamıştır.')]),

    bolumBasligi('FOTOĞRAFLAR'),
    ...blok('{{#fotografVar}}', [
      par('{{@fotograflar}}'),
      par('{{#fotograflar}}{{$sira}}. {{baslik}}   {{/fotograflar}}', { size: 18, color: '595959', blokKucuk: true }),
    ]),
    ...blok('{{^fotografVar}}', [soluk('Fotoğraf eklenmemiştir.')]),
  ];

  return new Document({
    creator: 'TAKBİS Okuyucu',
    title: 'TAKBİS Okuyucu örnek rapor şablonu',
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    sections: [{
      properties: { page: { size: { width: SAYFA_EN, height: 16838 }, margin: { top: KENAR_PAY, bottom: KENAR_PAY, left: KENAR_PAY, right: KENAR_PAY } } },
      children,
    }],
  });
}

let onbellek = null;
// Şablon sabittir; ilk istekte bir kez üretilip bellekte tutulur
export function ornekSablonUret() {
  if (!onbellek) {
    onbellek = Packer.toBuffer(ornekBelgeKur());
    onbellek.catch(() => { onbellek = null; });
  }
  return onbellek;
}
