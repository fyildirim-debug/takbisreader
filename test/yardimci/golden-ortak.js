/**
 * Golden (doğru kabul edilen çıktı) karşılaştırmasının ortak parçaları.
 * Hem test/golden.test.js hem de scripts/golden.mjs kullanır.
 *
 * Golden = belgeOku() çıktısının NORMALLEŞTİRİLMİŞ hâli:
 *   - nesne anahtarları her düzeyde alfabetik (dosya farkları okunur kalsın),
 *   - kaynak koordinatları 0,1 pt'ye yuvarlı (kayan nokta gürültüsü yok),
 *   - süre/zaman gibi her koşuda değişen alanlar çıkarılmış.
 * Depodaki fikstürlerin golden'ları test/golden/<ad>.json; özel (gizli)
 * külliyatınki <dizin>/.golden/<ad>.json (depoya girmez).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { belgeOku } from '../../src/belge/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const KOK = path.resolve(__dirname, '..', '..');
export const FIKSTUR_DIZINI = path.join(KOK, 'test', 'fixtures');
export const GOLDEN_DIZINI = path.join(KOK, 'test', 'golden');

// Her okumada değişebilecek, karşılaştırmaya girmeyecek alanlar (ölçülen süre,
// zaman damgası). DİKKAT: ipoteğin "sure" alanı (F.B.K.) veridir, burada YOK.
const OYNAK_ALANLAR = new Set(['sureMs', 'okumaSuresiMs', 'zaman', 'zamanDamgasi', 'olusturulma']);

const yuvarla = (n) => Math.round(n * 10) / 10;

export function normallestir(deger, kaynakIcinde = false) {
  if (Array.isArray(deger)) return deger.map((x) => normallestir(x, kaynakIcinde));
  if (deger && typeof deger === 'object') {
    const out = {};
    for (const k of Object.keys(deger).sort()) {
      if (OYNAK_ALANLAR.has(k) || deger[k] === undefined) continue;
      out[k] = normallestir(deger[k], kaynakIcinde || k === 'kaynak');
    }
    return out;
  }
  if (typeof deger === 'number' && kaynakIcinde) return yuvarla(deger);
  return deger;
}

// OCR kapalı: golden'lar metin katmanı okumasını sınar ve `npm test`te hızlı
// kalır. Taranmış fikstürlerin OCR golden'ları test/ocr/golden/ altındadır
// (`npm run test:ocr`, yavaş; npm test'e girmez).
export async function okuVeNormallestir(pdfYolu) {
  const bayt = fs.readFileSync(pdfYolu);
  return normallestir(await belgeOku(bayt, { ocr: false }));
}

/** Depodaki fikstürler + TAKBIS_OZEL_KULLIYAT dizinlerindeki PDF'ler. */
export function belgeleriBul({ depo = true, ozel = true } = {}) {
  const liste = [];
  if (depo && fs.existsSync(FIKSTUR_DIZINI)) {
    for (const f of fs.readdirSync(FIKSTUR_DIZINI).filter((x) => x.toLowerCase().endsWith('.pdf')).sort()) {
      const ad = f.replace(/\.pdf$/i, '');
      liste.push({ ad, pdf: path.join(FIKSTUR_DIZINI, f), golden: path.join(GOLDEN_DIZINI, `${ad}.json`), ozel: false });
    }
  }
  if (ozel) {
    for (const dizin of ozelDizinler()) {
      for (const f of fs.readdirSync(dizin).filter((x) => x.toLowerCase().endsWith('.pdf')).sort()) {
        const ad = f.replace(/\.pdf$/i, '');
        liste.push({
          ad: `${path.basename(dizin)}/${ad}`, pdf: path.join(dizin, f),
          golden: path.join(dizin, '.golden', `${ad}.json`), ozel: true,
        });
      }
    }
  }
  return liste;
}

export function ozelDizinler() {
  const deger = process.env.TAKBIS_OZEL_KULLIYAT || '';
  return deger.split(path.delimiter).map((d) => d.trim()).filter(Boolean).map((d) => path.resolve(d))
    .filter((d) => {
      if (fs.existsSync(d) && fs.statSync(d).isDirectory()) return true;
      console.warn(`TAKBIS_OZEL_KULLIYAT: dizin bulunamadı, atlanıyor: ${d}`);
      return false;
    });
}

/**
 * Alan düzeyinde farklar. Diziler sırayla karşılaştırılır; kayıt sayısı
 * değişirse ayrıca "[uzunluk]" farkı yazılır.
 * @returns {{ yol: string, eski: any, yeni: any }[]}
 */
export function farklar(eski, yeni, yol = '') {
  const out = [];
  const tur = (x) => (Array.isArray(x) ? 'dizi' : x === null ? 'null' : typeof x);
  if (tur(eski) !== tur(yeni)) {
    out.push({ yol: yol || '(kök)', eski, yeni });
    return out;
  }
  if (Array.isArray(eski)) {
    if (eski.length !== yeni.length) out.push({ yol: `${yol}[uzunluk]`, eski: eski.length, yeni: yeni.length });
    const n = Math.max(eski.length, yeni.length);
    for (let i = 0; i < n; i++) {
      if (i >= eski.length) out.push({ yol: `${yol}[${i}]`, eski: undefined, yeni: yeni[i] });
      else if (i >= yeni.length) out.push({ yol: `${yol}[${i}]`, eski: eski[i], yeni: undefined });
      else out.push(...farklar(eski[i], yeni[i], `${yol}[${i}]`));
    }
    return out;
  }
  if (eski && typeof eski === 'object') {
    const anahtarlar = [...new Set([...Object.keys(eski), ...Object.keys(yeni)])].sort();
    for (const k of anahtarlar) {
      const alt = yol ? `${yol}.${k}` : k;
      if (!(k in yeni)) out.push({ yol: alt, eski: eski[k], yeni: undefined });
      else if (!(k in eski)) out.push({ yol: alt, eski: undefined, yeni: yeni[k] });
      else out.push(...farklar(eski[k], yeni[k], alt));
    }
    return out;
  }
  if (eski !== yeni) out.push({ yol: yol || '(kök)', eski, yeni });
  return out;
}

function goster(v) {
  if (v === undefined) return '(yok)';
  const s = typeof v === 'string' ? `'${v}'` : JSON.stringify(v);
  const tek = s.replace(/\s+/g, ' ');
  return tek.length > 80 ? `${tek.slice(0, 77)}…` : tek;
}

/** "<fikstür> ipotekler[1].borc: 'eski' → 'yeni'" */
export function farkSatiri(ad, f) {
  const yol = f.yol.replace(/^veri\./, '');
  return `${ad} ${yol}: ${goster(f.eski)} → ${goster(f.yeni)}`;
}

/** Sayım tablosu için alan kalıbı: ipotekler[3].borc -> ipotekler[*].borc */
export const alanKalibi = (yol) => yol.replace(/^veri\./, '').replace(/\[\d+\]/g, '[*]');

export function goldenOku(dosya) {
  return JSON.parse(fs.readFileSync(dosya, 'utf8'));
}

export function goldenYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  fs.writeFileSync(dosya, JSON.stringify(veri, null, 1) + '\n');
}
