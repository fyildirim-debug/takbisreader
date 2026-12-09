/**
 * Word raporu eki: İMAR DURUMU (arayüzdeki public/js/imar.js eklentisinin raporVerisi'nden).
 *
 * Konum 'bolum:imar': uzman bölümlerindeki "İMAR DURUMU" başlığının altına, uzmanın kendi yazdığı
 * metinden sonra girer. Sıra: plan künyesi tablosu → yapılaşma koşulları tablosu → (birden çok
 * fonksiyon varsa) pay tablosu → plan notları (her satır ayrı paragraf) → kısıtlar (otomatik kısıt
 * sorgusu eksik kaldıysa uyarısıyla) → uyarılar → kaynak ve sorgu tarihi.
 *
 * Veri kullanıcının kendi girdisidir (tarayıcıda tutulur); burada yalnız istek süresince
 * biçimlenir, diske yazılmaz, loglanmaz. Zorunlu "bilgi amaçlıdır" uyarısı istemciden değil
 * buradan gelir: rapordan çıkarılamaz.
 */
const UYARI = 'Bu bilgiler bilgi amaçlıdır; resmî imar durumu belgesi ilgili belediyeden alınmalıdır.';
const BOS = 'planda belirtilmemiş / plan notuna bakınız';
const BOS_KUNYE = 'belirtilmemiş';

// Gelen değeri düz metne indirir: nesne/dizi yok, XML'de geçersiz denetim karakterleri yok
// (Word bozuk belge der), uzunluk sınırlı (40 MB'lık gövde sınırı tek alana harcanmasın).
function metin(x, sinir = 600) {
  if (x == null || typeof x === 'object') return '';
  return String(x)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, sinir);
}
function liste(x, adet = 40) { return Array.isArray(x) ? x.slice(0, adet) : []; }

export default {
  ad: 'imar',
  konum: 'bolum:imar',
  sira: 10,
  kur(veri, y) {
    if (!veri || typeof veri !== 'object' || Array.isArray(veri)) return [];
    const { docx, FONT, KENARLAR, p, kvTable } = y;
    const { Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType } = docx;
    const d = (x, bos = BOS) => metin(x) || bos;
    const out = [];
    const altBaslik = (t) => new Paragraph({
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: t, bold: true, font: FONT, size: 21 })],
    });
    const not = (t) => new Paragraph({
      spacing: { before: 120, after: 60 },
      children: [new TextRun({ text: t, italics: true, font: FONT, size: 20 })],
    });
    const madde = (t) => new Paragraph({
      spacing: { after: 40 }, bullet: { level: 0 },
      children: [new TextRun({ text: t, font: FONT, size: 20 })],
    });

    // --- Plan künyesi ---
    out.push(altBaslik('Plan Künyesi'));
    out.push(kvTable([
      ['Plan Türü', d(veri.planTuru, BOS_KUNYE)],
      ['Plan Ölçeği', d(veri.planOlcegi, BOS_KUNYE)],
      ['Plan Adı', d(veri.planAdi, BOS_KUNYE)],
      ['Plan İşlem Numarası (PİN)', d(veri.planIslemNo, BOS_KUNYE)],
      ['Plan Onay Tarihi', d(veri.planTarihi, BOS_KUNYE)],
      ['Meclis Kararı', d(veri.meclisKarar, BOS_KUNYE)],
      ['Mahkeme Durumu', d(veri.mahkemeDurumu, BOS_KUNYE)],
    ]));
    const digerPlanlar = liste(veri.digerPlanlar, 10).filter((x) => x && metin(x.ad));
    if (digerPlanlar.length) {
      out.push(not('Parselle kesişen diğer plan kayıtları:'));
      for (const x of digerPlanlar) {
        const onay = metin(x.onayTarihi), karar = metin(x.meclisKarar);
        out.push(madde(`${metin(x.ad)}${onay ? ` — onay ${onay}` : ''}${karar ? `; ${karar}` : ''}`));
      }
    }

    // --- Yapılaşma koşulları ---
    out.push(altBaslik('Yapılaşma Koşulları'));
    const kaks = d(veri.kaks), emsal = d(veri.emsal);
    const satirlar = [
      ['Plan Fonksiyonu', d(veri.fonksiyon)],
      ['TAKS', d(veri.taks)],
      // KAKS ve emsal aynı katsayıdır; ikisi farklı girildiyse ikisi de yazılır
      ['KAKS (Emsal)', kaks === emsal ? kaks : `KAKS ${kaks}; emsal ${emsal}`],
      ['Kat Adedi', d(veri.katAdedi)],
      ['Bina Yüksekliği (Hmax)', d(veri.hmax)],
      ['Yapı Nizamı', d(veri.nizam)],
      ['Bahçe (Çekme) Mesafeleri', d(veri.cekmeler)],
    ];
    const yogunluk = metin(veri.yogunluk);
    if (yogunluk && yogunluk !== BOS) satirlar.push(['Yoğunluk', yogunluk]);
    out.push(kvTable(satirlar));

    // --- Birden çok fonksiyon ---
    const fonksiyonlar = liste(veri.fonksiyonlar, 12).filter((f) => f && typeof f === 'object');
    const planDisiPay = metin(veri.planDisi, 20);
    if (fonksiyonlar.length > 1 || (fonksiyonlar.length && planDisiPay)) {
      out.push(not(fonksiyonlar.length > 1
        ? 'Parsel birden çok plan fonksiyonuna girmektedir (paylar plan adası sınırlarından yaklaşık hesaplanmıştır):'
        : 'Parselin bir kısmı plan adası dışında kalmaktadır (paylar plan adası sınırlarından yaklaşık hesaplanmıştır):'));
      const basliklar = ['Fonksiyon', 'Pay', 'TAKS', 'KAKS / Emsal', 'Kat / Hmax', 'Nizam'];
      const genislik = [34, 10, 12, 14, 18, 12];
      const hucre = (t, i, baslik) => new TableCell({
        width: { size: genislik[i], type: WidthType.PERCENTAGE },
        borders: KENARLAR,
        shading: baslik ? { type: ShadingType.CLEAR, fill: 'F2F2F2' } : undefined,
        margins: { top: 50, bottom: 50, left: 80, right: 80 },
        children: [new Paragraph({ children: [new TextRun({ text: t || '-', font: FONT, size: 18, bold: !!baslik })] })],
      });
      const satir = (dizi, baslik) => new TableRow({ tableHeader: !!baslik, children: dizi.map((t, i) => hucre(t, i, baslik)) });
      const govde = fonksiyonlar.map((f) => [metin(f.fonksiyon), metin(f.pay, 20), metin(f.taks, 40), metin(f.kaksEmsal, 40), metin(f.katHmax, 80), metin(f.nizam, 60)]);
      if (planDisiPay) govde.push(['Plan adası dışı (yol, meydan vb.)', planDisiPay, '', '', '', '']);
      out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [satir(basliklar, true), ...govde.map((g) => satir(g, false))] }));
    }

    // --- Plan notları ---
    out.push(altBaslik('Plan Notları'));
    const notlar = metin(veri.planNotlari, 20000);
    const notSatirlari = (notlar && notlar !== BOS ? notlar : '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (notSatirlari.length) for (const s of notSatirlari.slice(0, 200)) out.push(p(s));
    else out.push(p(BOS, { italic: true }));

    // --- Kısıtlar ---
    out.push(altBaslik('Kısıtlar'));
    const kisitlar = liste(veri.kisitlarListe).map((k) => metin(k, 300)).filter(Boolean);
    if (kisitlar.length) for (const k of kisitlar) out.push(madde(k));
    else out.push(p(BOS_KUNYE, { italic: true }));
    // Otomatik kısıt sorgusu eksik kaldıysa "kısıt yok" sanılmasın
    const kisitNotu = metin(veri.kisitNotu, 400);
    if (kisitNotu) out.push(p(kisitNotu, { italic: true, color: '8A5A00' }));

    // --- Uyarılar ve kaynak ---
    if (veri.mahkemeUyari === true) {
      out.push(p(`Plan hakkında yargı kaydı bulunmaktadır (${d(veri.mahkemeDurumu, BOS_KUNYE)}); güncel durum ilgili belediyeden teyit edilmelidir.`, { bold: true, color: '8A5A00' }));
    }
    if (veri.otomatik === true && veri.onaylandi !== true) {
      out.push(p('Otomatik doldurulan değerler uzman tarafından henüz onaylanmamıştır.', { italic: true, color: '8A5A00' }));
    }
    out.push(p(UYARI, { italic: true, color: '595959' }));
    out.push(p(`Kaynak: ${d(veri.kaynak, 'Uzman girişi.')}`, { italic: true, color: '808080' }));
    return out;
  },
};
