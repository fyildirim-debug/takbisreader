/**
 * Word raporu eki: TAKYİDAT DEĞİŞİKLİKLERİ (önceki takyidatla karşılaştırma).
 *
 * Arayüzdeki "karsilastir" eklentisi (public/js/karsilastir.js) kullanıcı "Word raporuna
 * ekle" anahtarını açtıysa raporVerisi(item) dönüşünü gönderir; istekte ekler.karsilastir:
 *   { ozet, eklenen: [{ tur, aciklama }], kalkan: [{ tur, aciklama }],
 *     degisen: [{ alan, eski, yeni }], onceki: { dosyaAdi, tarih }, ayniTarih?, … }
 * Fark tarayıcıda hesaplanır; burada yalnızca rapora dizilir. Bölüm, rapor metniyle aynı
 * görünsün diye ortak yardımcılarla (baslik, p) kurulur ve takyidat metninin hemen ardına
 * girer.
 *
 * Veri istemciden geldiği için güvenilmez: türler zorlanır, madde sayısı ve metin
 * uzunluğu sınırlanır (gövde 40 MB'a kadar çıkabildiği için sınırsız dizi raporu şişirirdi),
 * XML'de yazılamayan karakterler atılır.
 */
const EN_COK_MADDE = 500;
const EN_UZUN_METIN = 4000;
// XML 1.0'da geçersiz karakterler (C0 denetim karakterleri, U+FFFE/U+FFFF): biri bile
// document.xml'i bozar ve Word belgeyi açamaz. Karşılaştırma başka bir geçmiş belgenin
// metnini rapora taşıdığı için bunlar burada atılır; sekme/satır sonu zaten boşluğa iner.
const XML_DISI = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

// Grup başlıkları — public/js/karsilastir.js grupBasliklari ile aynı metinler (testte denetlenir).
// Belge tarihleri eşitse (ayniTarih) iki belge çoğunlukla aynı belgenin iki okumasıdır:
// "eklenen/terkin" yerine önce ve sonra yüklenen belgeye göre tarafsız başlıklar kullanılır.
const BASLIKLAR = {
  zaman: ['Eklenen kayıtlar:', 'Kalkan (terkin edilen) kayıtlar:', 'Değişen bilgiler:'],
  ayniTarih: ['Yalnızca sonra yüklenen belgede yer alan kayıtlar:', 'Yalnızca önce yüklenen belgede yer alan kayıtlar:',
    'İki belgede farklı olan bilgiler:'],
};

function metin(x) {
  if (typeof x !== 'string' && typeof x !== 'number') return '';
  return String(x).replace(XML_DISI, '').replace(/\s+/g, ' ').trim().slice(0, EN_UZUN_METIN);
}
function liste(x) {
  return Array.isArray(x) ? x.filter((e) => e && typeof e === 'object').slice(0, EN_COK_MADDE) : [];
}

export default {
  ad: 'karsilastir',
  konum: 'takyidat-sonrasi',
  sira: 10,
  kur(veri, y) {
    if (!veri || typeof veri !== 'object') return [];
    const { Paragraph, TextRun } = y.docx;
    // Madde imli satır: takyidat paragraflarıyla aynı yazı boyu
    const madde = (t) => new Paragraph({
      bullet: { level: 0 },
      spacing: { after: 60 },
      children: [new TextRun({ text: t, font: y.FONT, size: 20 })],
    });

    const ozet = metin(veri.ozet);
    const [bEklenen, bKalkan, bDegisen] = veri.ayniTarih === true ? BASLIKLAR.ayniTarih : BASLIKLAR.zaman;
    const gruplar = [
      [bEklenen, liste(veri.eklenen).map((e) => satir(e.tur, e.aciklama))],
      [bKalkan, liste(veri.kalkan).map((e) => satir(e.tur, e.aciklama))],
      [bDegisen, liste(veri.degisen).map((e) => {
        const alan = metin(e.alan);
        return alan ? `${alan}: ${metin(e.eski) || '-'} → ${metin(e.yeni) || '-'}` : '';
      })],
    ].map(([baslik, satirlar]) => [baslik, satirlar.filter(Boolean)]);
    // Ne özet ne okunur madde varsa boş başlık basılmaz
    if (!ozet && gruplar.every(([, s]) => !s.length)) return [];

    const out = [y.baslik('TAKYİDAT DEĞİŞİKLİKLERİ')];
    if (ozet) out.push(y.p(ozet));
    for (const [baslik, satirlar] of gruplar) {
      if (!satirlar.length) continue;
      out.push(y.p(baslik, { bold: true }));
      for (const s of satirlar) out.push(madde(s));
    }
    return out;
  },
};

function satir(tur, aciklama) {
  const t = metin(tur), a = metin(aciklama);
  if (!a) return '';
  return t ? `${t}: ${a}` : a;
}
