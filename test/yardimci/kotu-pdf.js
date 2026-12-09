/**
 * Sınır testleri için bellekte PDF üreticisi (ek bağımlılık yok, üretim imajında da çalışır).
 * Kötü niyetli belgelerin kalıpları: çok sayfa, sayfa başına binlerce metin öğesi ya da çizgi,
 * iç içe form nesneleriyle üstel çoğalan çizim, sıkıştırma bombası. Gerçek belge içeriği yok.
 */
import zlib from 'node:zlib';
import { once } from 'node:events';

function pdfYaz(nesneler) {
  const parcalar = [];
  let konum = 0;
  const ekle = (b) => {
    const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1');
    parcalar.push(buf);
    konum += buf.length;
  };
  ekle('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  const xref = [];
  nesneler.forEach((n, i) => { xref.push(konum); ekle(`${i + 1} 0 obj\n`); ekle(n); ekle('\nendobj\n'); });
  const xrefKonum = konum;
  let x = `xref\n0 ${nesneler.length + 1}\n0000000000 65535 f \n`;
  for (const o of xref) x += `${String(o).padStart(10, '0')} 00000 n \n`;
  ekle(x);
  ekle(`trailer\n<< /Size ${nesneler.length + 1} /Root 1 0 R >>\nstartxref\n${xrefKonum}\n%%EOF\n`);
  return Buffer.concat(parcalar);
}

function akis(sozluk, veri, sikistir = true) {
  let b = Buffer.isBuffer(veri) ? veri : Buffer.from(veri, 'latin1');
  if (sikistir) { b = zlib.deflateSync(b); sozluk += ' /Filter /FlateDecode'; }
  return Buffer.concat([Buffer.from(`<< ${sozluk} /Length ${b.length} >>\nstream\n`, 'latin1'), b, Buffer.from('\nendstream', 'latin1')]);
}

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
const KAYNAK = '<< /Font << /F1 4 0 R >> >>';

// Sayfalar (her biri kendi içerik akışıyla ya da hepsi aynı akışla)
function belge(icerikler, { ortak = false } = {}) {
  const sayfaSayisi = ortak ? icerikler.sayfa : icerikler.length;
  const akislar = ortak ? [icerikler.icerik] : icerikler;
  const ilkAkis = 5;
  const ilkSayfa = ilkAkis + akislar.length;
  const kids = Array.from({ length: sayfaSayisi }, (_, i) => `${ilkSayfa + i} 0 R`).join(' ');
  const nesneler = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${sayfaSayisi} >>`,
    KAYNAK,
    FONT,
    ...akislar.map((s) => akis('', s)),
  ];
  for (let i = 0; i < sayfaSayisi; i++) {
    const a = ilkAkis + (ortak ? 0 : i);
    nesneler.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents ${a} 0 R >>`);
  }
  return pdfYaz(nesneler);
}

/** Sıradan metin: her satır ayrı öğe (pdf.js birleştirmesin diye satırlar arası boşluklu). */
export function metinIcerigi(satirlar) {
  return satirlar.map((t, i) => `BT /F1 10 Tf 50 ${800 - i * 14} Td (${t}) Tj ET\n`).join('');
}

/** `n` metin öğesi: ardışık öğeler 37 pt dikey sıçrar, pdf.js tek öğede birleştiremez. */
export function cokOgeIcerigi(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += `BT /F1 6 Tf ${20 + (i % 80) * 7} ${60 + ((i * 37) % 700)} Td (a${i % 10}) Tj ET\n`;
  return s;
}

/** `m` dikey çizgi: 2 pt aralıklı, birleşmez. */
export function dikeyCizgiIcerigi(m) {
  let s = '';
  for (let j = 0; j < m; j++) s += `${30 + (j % 260) * 2} ${100 + Math.floor(j / 260) * 30} m ${30 + (j % 260) * 2} ${120 + Math.floor(j / 260) * 30} l\n`;
  return `${s}S\n`;
}

/** Aynı yatay çizgi `n` kez: birleşince tek çizgidir ama işlenecek parça sayısı n'dir. */
export function tekrarCizgiIcerigi(n) {
  return `${'50 400 m 500 400 l\n'.repeat(n)}S\n`;
}

export const sayfalarPdf = (icerikler) => belge(icerikler);
/** `sayfa` sayfa, hepsi aynı (küçük) içerik akışını paylaşır: dosya küçük kalır. */
export const ortakSayfaPdf = (sayfa, icerik = metinIcerigi(['Deneme sayfasi'])) => belge({ sayfa, icerik }, { ortak: true });

/** İç içe form nesneleri: her düzey bir sonrakini iki kez çizer (2^duzey çizim, döngü değil). */
export function formDagPdf(duzey) {
  const nesneler = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /X 6 0 R >> /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    FONT,
    akis('', 'BT /F1 12 Tf 50 800 Td (Deneme) Tj ET\n/X Do\n', false),
  ];
  for (let k = 0; k < duzey; k++) {
    nesneler.push(akis(`/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /XObject << /X ${7 + k} 0 R >> >>`, '/X Do /X Do\n', false));
  }
  nesneler.push(akis('/Type /XObject /Subtype /Form /BBox [0 0 595 842]', '0 0 m 100 0 l S\n', false));
  return pdfYaz(nesneler);
}

/**
 * Sıkıştırma bombası: içerik akışı `mb` MB boşluğa açılır. Akış parça parça sıkıştırılır: testin
 * kendisi yüzlerce MB ayırmaz (600 MB → ~600 KB).
 */
export async function bombaPdf(mb) {
  const d = zlib.createDeflate({ level: 9 });
  const cikti = [];
  d.on('data', (p) => cikti.push(p));
  const bitti = once(d, 'end');
  const bosluk = Buffer.alloc(1024 * 1024, 0x20);
  if (!d.write(Buffer.from('BT /F1 12 Tf 50 800 Td (Deneme) Tj ET\n', 'latin1'))) await once(d, 'drain');
  for (let i = 0; i < mb; i++) if (!d.write(bosluk)) await once(d, 'drain');
  d.end();
  await bitti;
  const sikistirilmis = Buffer.concat(cikti);
  const nesneler = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [6 0 R] /Count 1 >>',
    KAYNAK,
    FONT,
    Buffer.concat([Buffer.from(`<< /Filter /FlateDecode /Length ${sikistirilmis.length} >>\nstream\n`, 'latin1'), sikistirilmis, Buffer.from('\nendstream', 'latin1')]),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 5 0 R >>',
  ];
  return pdfYaz(nesneler);
}
