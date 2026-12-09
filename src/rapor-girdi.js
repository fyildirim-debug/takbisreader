/**
 * Word raporu (/api/rapor) isteğinin doğrulanması: türler ve boyut sınırları.
 *
 * Neden: rapor kitaplığının (docx Packer) maliyeti TOPLAM paragraf ve koşu (run) sayısıyla büyür.
 * Gövde sınırı (40 MB, fotoğraflar için) içinde kalan 586 KB'lık bir istek ("\n" × 300.000)
 * sunucuyu 53 sn kilitliyor, 2 milyon satır süreci bellek taşmasıyla düşürüyordu; 2.000 paragraf ×
 * 100 koşu 9 sn ve 2,4 GB tutuyordu. Gerçek bir rapor birkaç yüz satır takyidat metni ve birkaç yüz
 * paragraf uzman metnidir; sınırlar bunun çok üstündedir. Koşuların paragraflara dağılımı maliyeti
 * değiştirmez (10.000 koşu tek paragrafta ~0,6 sn, 100 × 100'de ~0,5 sn): paragraf başına ayrı bir
 * sınır yoktur. Eskiden paragraf başına 100 koşu sınırı vardı; editöre yapıştırılan tablo (25 × 5
 * hücre) ya da Google Docs metni tek blokta 100'ü aştığı için Word raporu 413 ile reddediliyordu.
 * Aşan istek rapor kurulmadan 413 alır (ileti aşılan sınırı söyler); beklenmeyen türler (dizi
 * yerine metin, null kayıt) 400.
 *
 * Fotoğraf, emsal, imar ve karşılaştırma ekleri (src/rapor-ekleri) kendi sınırlarını uygular.
 */
export const RAPOR_SINIRLARI = {
  metinBayt: 200 * 1024,   // rapora hazır takyidat metni
  metinSatir: 5000,
  blok: 2000,              // uzman bölümlerindeki paragraf/madde toplamı
  kosu: 10000,             // bütün bölümlerdeki biçim parçası (koşu) toplamı
  malik: 500,
  dosyaAdi: 500,
};

export const RAPOR_GENEL_HATA = 'Rapor verisi okunamadı; sayfayı yenileyip yeniden deneyin.';

const duzNesne = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const sayi = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');   // 5000 → "5.000"
const bos = (x) => x === undefined || x === null;
const hata = (durum, error) => ({ durum, error });

function satirSayisi(metin) {
  let n = 1;
  for (let i = metin.indexOf('\n'); i >= 0; i = metin.indexOf('\n', i + 1)) n++;
  return n;
}

/**
 * @param {unknown} govde  express.json ile ayrıştırılmış istek gövdesi
 * @returns {null | { durum: 400 | 413, error: string }}  null: geçerli
 */
export function raporGirdisiniDenetle(govde) {
  const S = RAPOR_SINIRLARI;
  if (!duzNesne(govde)) return hata(400, RAPOR_GENEL_HATA);
  const { dosyaAdi, raporMetni, tapuKayit, mulkiyet, bolumler, konum, ekler } = govde;

  if (!bos(dosyaAdi) && (typeof dosyaAdi !== 'string' || dosyaAdi.length > S.dosyaAdi)) return hata(400, RAPOR_GENEL_HATA);

  if (!bos(raporMetni)) {
    if (typeof raporMetni !== 'string') return hata(400, RAPOR_GENEL_HATA);
    if (Buffer.byteLength(raporMetni, 'utf8') > S.metinBayt || satirSayisi(raporMetni) > S.metinSatir) {
      return hata(413, `Rapor metni çok uzun (en çok ${S.metinBayt / 1024} KB ve ${sayi(S.metinSatir)} satır); metni kısaltıp yeniden deneyin.`);
    }
  }

  if (!bos(tapuKayit) && !duzNesne(tapuKayit)) return hata(400, RAPOR_GENEL_HATA);
  if (!bos(konum) && !duzNesne(konum)) return hata(400, RAPOR_GENEL_HATA);
  if (!bos(ekler) && !duzNesne(ekler)) return hata(400, RAPOR_GENEL_HATA);

  if (!bos(mulkiyet)) {
    if (!Array.isArray(mulkiyet) || !mulkiyet.every(duzNesne)) return hata(400, RAPOR_GENEL_HATA);
    if (mulkiyet.length > S.malik) return hata(413, `Malik listesi çok uzun (en çok ${S.malik} malik).`);
  }

  if (!bos(bolumler)) {
    if (!duzNesne(bolumler)) return hata(400, RAPOR_GENEL_HATA);
    let blok = 0, kosu = 0;
    for (const bloklar of Object.values(bolumler)) {
      if (bos(bloklar)) continue;
      if (!Array.isArray(bloklar)) return hata(400, RAPOR_GENEL_HATA);
      blok += bloklar.length;
      if (blok > S.blok) {
        return hata(413, `Uzman bölümlerinde çok fazla paragraf var (en çok ${sayi(S.blok)} paragraf ve madde); metni kısaltıp yeniden deneyin.`);
      }
      for (const b of bloklar) {
        if (!duzNesne(b)) return hata(400, RAPOR_GENEL_HATA);
        if (bos(b.runs)) continue;
        if (!Array.isArray(b.runs)) return hata(400, RAPOR_GENEL_HATA);
        kosu += b.runs.length;
        // Toplam aşıldıysa kalan koşular gezilmez (milyonlarca koşuluk gövde)
        if (kosu > S.kosu) {
          return hata(413, `Uzman bölümlerinde çok fazla biçim parçası var (en çok ${sayi(S.kosu)}; her kalın, renkli ya da yapıştırılmış metin parçası birdir); biçimlendirmeyi sadeleştirip yeniden deneyin.`);
        }
        // Koşu nesne olmalı, metni varsa metin (rapor "dolu mu" diye her koşunun metnine bakar)
        if (!b.runs.every((r) => duzNesne(r) && (bos(r.text) || typeof r.text === 'string'))) return hata(400, RAPOR_GENEL_HATA);
      }
    }
  }
  return null;
}
