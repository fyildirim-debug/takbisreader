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

export async function okuVeNormallestir(pdfYolu) {
  const bayt = fs.readFileSync(pdfYolu);
  return normallestir(await belgeOku(bayt));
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

// ---------------------------------------------------------------------------
// Hizalı fark: liste öğeleri sırayla değil KİMLİKLE eşlenir
// ---------------------------------------------------------------------------
// Sıra numarasıyla eşlemede yeni bulunan bir ipotek, ardından gelen bütün
// ipotekleri "değişti" gösterir. Burada her liste türünün kimliği vardır;
// önce tam kimlik, kimlik alanlarından biri okunamamış/düzelmiş olabileceği
// için sonra kısmi kimlik denenir. Eşleşmeyen öğe eklenen ya da kalkan kayıttır.
export const FARK_SINIFLARI = {
  'eklenen-kayit': 'eklenen kayıt',
  'kalkan-kayit': 'kalkan kayıt',
  'degisen-alan': 'değişen alan',
  'yeni-alan': 'yeni alan',
  'kalkan-alan': 'kalkan alan',
};

const dolu = (...x) => x.every((v) => v !== undefined && v !== null && v !== '');
const kisaltMetin = (v, n = 60) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function serhKimligi(x) {
  return {
    ana: `${x.tur}|${x.yevmiye}|${x.tarih}`,
    yardimci: x.aciklama,
    kismi: [dolu(x.tarih) && `t:${x.tur}|${x.tarih}`, dolu(x.yevmiye) && `y:${x.tur}|${x.yevmiye}`].filter(Boolean),
    etiket: [x.tur, x.tarih, x.yevmiye && `yev ${x.yevmiye}`].filter(Boolean).join(' · '),
  };
}

/** Liste adına göre öğe kimliği: { ana, yardimci?, kismi[], etiket } */
const KIMLIKLER = {
  tasinmazSerhBeyan: serhKimligi,
  mulkiyetSerhBeyan: serhKimligi,
  rehinSerh: serhKimligi,
  // ipotek: yevmiye + tarih; aynı işlemle konan birden çok rehinde alacaklı ayırır
  ipotekler: (x) => ({
    ana: `${x.yevmiye}|${x.tarih}`,
    yardimci: x.alacakli,
    kismi: [dolu(x.yevmiye) && `y:${x.yevmiye}`, dolu(x.tarih, x.borc) && `tb:${x.tarih}|${x.borc}`].filter(Boolean),
    etiket: [x.yevmiye && `yev ${x.yevmiye}`, x.tarih, kisaltMetin(x.alacakli, 30)].filter(Boolean).join(' · '),
  }),
  // malik: SN; yoksa ad + hisse
  mulkiyet: (x) => {
    const ad = x.adSoyad || x.malik;
    return {
      ana: dolu(x.sn) ? `sn:${x.sn}` : `ad:${ad}|${x.hisse}`,
      yardimci: x.hisse,
      kismi: [dolu(x.sn) && `sn:${x.sn}`, dolu(ad) && `ad:${ad}`].filter(Boolean),
      etiket: [x.sn && `SN ${x.sn}`, kisaltMetin(ad, 30), x.hisse].filter(Boolean).join(' · '),
    };
  },
  hisseler: (x) => ({
    ana: `${x.borcluMalik}|${x.hissePayPayda}|${x.yevmiye}`,
    yardimci: x.tasinmaz,
    kismi: [dolu(x.borcluMalik) && `b:${x.borcluMalik}`].filter(Boolean),
    etiket: [kisaltMetin(x.borcluMalik, 30), x.hissePayPayda].filter(Boolean).join(' · '),
  }),
  eklentiler: (x) => ({ ana: `${x.sistemNo}|${x.tip}`, kismi: [], etiket: [x.sistemNo, x.tip].filter(Boolean).join(' · ') }),
  uyarilar: (x) => ({ ana: `${x.kod}|${x.bolum}`, yardimci: x.mesaj, kismi: [], etiket: `${x.kod} · ${x.bolum}` }),
  sayfalar: (x) => ({ ana: String(x.no), kismi: [], etiket: `s${x.no}` }),
};

const esit = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** İki listeyi kimlikle eşler: { ciftler: [[eskiI, yeniI]], kalkan: [eskiI], eklenen: [yeniI] } */
export function listeEsle(eskiDizi, yeniDizi, kimlikFn) {
  const eski = eskiDizi.map((x, i) => ({ x, i, k: kimlikFn(x) }));
  const yeni = yeniDizi.map((x, i) => ({ x, i, k: kimlikFn(x) }));
  const ciftler = [];
  const bagla = (a, b) => { a.es = b; b.es = a; ciftler.push([a.i, b.i]); };
  // Tam kimlik: grup içinde önce birebir aynı öğe, sonra yardımcı alanı aynı, sonra sırayla
  for (const kosul of [(a, b) => esit(a.x, b.x), (a, b) => a.k.yardimci === b.k.yardimci, () => true]) {
    for (const a of eski) {
      if (a.es) continue;
      const b = yeni.find((y) => !y.es && y.k.ana === a.k.ana && kosul(a, y));
      if (b) bagla(a, b);
    }
  }
  // Kısmi kimlik: kimlik alanlarından biri okunamamış ya da düzelmiş olabilir
  for (const a of eski) {
    if (a.es || !a.k.kismi?.length) continue;
    const b = yeni.find((y) => !y.es && y.k.kismi?.some((k) => a.k.kismi.includes(k)));
    if (b) bagla(a, b);
  }
  return {
    ciftler: ciftler.sort((p, q) => p[1] - q[1]),
    kalkan: eski.filter((a) => !a.es).map((a) => a.i),
    eklenen: yeni.filter((b) => !b.es).map((b) => b.i),
  };
}

/**
 * Hizalı farklar.
 * @returns {{ sinif, yol, eski, yeni, kimlik? }[]} sinif: FARK_SINIFLARI anahtarı;
 *   yol'daki [n], eşleşen ve eklenen kayıtta YENİ listedeki, kalkan kayıtta ESKİ listedeki sıradır.
 */
export function hizaliFarklar(eski, yeni, yol = '', kimlik = '') {
  const out = [];
  const tur = (x) => (Array.isArray(x) ? 'dizi' : x === null ? 'null' : typeof x);
  const ad = yol.replace(/\[\d+\]$/, '').split('.').pop();
  if (tur(eski) !== tur(yeni)) {
    out.push({ sinif: 'degisen-alan', yol: yol || '(kök)', eski, yeni, ...(kimlik ? { kimlik } : {}) });
    return out;
  }
  if (Array.isArray(eski)) {
    const kimlikFn = KIMLIKLER[ad];
    // Kimliği tanımlı olmayan listeler (kaynak kutuları, ilerlemeler…) değer olarak karşılaştırılır
    if (!kimlikFn || ![...eski, ...yeni].every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      if (!esit(eski, yeni)) out.push({ sinif: 'degisen-alan', yol, eski, yeni, ...(kimlik ? { kimlik } : {}) });
      return out;
    }
    const e = listeEsle(eski, yeni, kimlikFn);
    for (const i of e.kalkan) out.push({ sinif: 'kalkan-kayit', yol: `${yol}[${i}]`, eski: eski[i], yeni: undefined, kimlik: kimlikFn(eski[i]).etiket });
    for (const [i, j] of e.ciftler) out.push(...hizaliFarklar(eski[i], yeni[j], `${yol}[${j}]`, kimlikFn(yeni[j]).etiket));
    for (const j of e.eklenen) out.push({ sinif: 'eklenen-kayit', yol: `${yol}[${j}]`, eski: undefined, yeni: yeni[j], kimlik: kimlikFn(yeni[j]).etiket });
    return out;
  }
  if (eski && typeof eski === 'object') {
    for (const k of [...new Set([...Object.keys(eski), ...Object.keys(yeni)])].sort()) {
      const alt = yol ? `${yol}.${k}` : k;
      const ek = kimlik ? { kimlik } : {};
      if (!(k in eski)) out.push({ sinif: 'yeni-alan', yol: alt, eski: undefined, yeni: yeni[k], ...ek });
      else if (!(k in yeni)) out.push({ sinif: 'kalkan-alan', yol: alt, eski: eski[k], yeni: undefined, ...ek });
      else out.push(...hizaliFarklar(eski[k], yeni[k], alt, kimlik));
    }
    return out;
  }
  if (eski !== yeni) out.push({ sinif: 'degisen-alan', yol: yol || '(kök)', eski, yeni, ...(kimlik ? { kimlik } : {}) });
  return out;
}

/** Eklenen/kalkan kaydın tek satırlık özeti */
export function kayitOzeti(kayit) {
  if (!kayit || typeof kayit !== 'object') return goster(kayit);
  if ('aciklama' in kayit) return `${kayit.tur || ''}: ${kisaltMetin(kayit.aciklama, 70)}`;
  if ('borc' in kayit) return `${kisaltMetin(kayit.alacakli || kayit.rehinTuru || '', 40)} — ${kayit.borc || ''}`;
  if ('hisse' in kayit && ('malik' in kayit || 'adSoyad' in kayit)) return `${kisaltMetin(kayit.adSoyad || kayit.malik, 40)} — ${kayit.hisse}`;
  return kisaltMetin(JSON.stringify(kayit), 80);
}

/**
 * İki değerin gösterimi. Uzun iki metin ilk ayrıldıkları yerin çevresiyle
 * gösterilir: 300 harflik bir haciz açıklamasında tek eksik boşluk görünsün.
 */
export function farkGosterimi(eski, yeni, n = 80) {
  if (typeof eski !== 'string' || typeof yeni !== 'string' || (eski.length <= n && yeni.length <= n)) {
    return [goster(eski), goster(yeni)];
  }
  let i = 0;
  while (i < eski.length && i < yeni.length && eski[i] === yeni[i]) i++;
  const bas = Math.max(0, i - 30);
  const parca = (t) => `'${bas ? '…' : ''}${t.slice(bas, bas + n - 10).replace(/\s+/g, ' ')}${t.length > bas + n - 10 ? '…' : ''}'`;
  return [parca(eski), parca(yeni)];
}

/** "~ değişen alan  ipotekler[1].borc ‹yev 13977 · …›: 'eski' → 'yeni'" */
export function hizaliFarkSatiri(f) {
  const yol = f.yol.replace(/^veri\./, '');
  const k = f.kimlik ? ` ‹${f.kimlik}›` : '';
  if (f.sinif === 'eklenen-kayit') return `+ eklenen kayıt  ${yol}${k}: ${kayitOzeti(f.yeni)}`;
  if (f.sinif === 'kalkan-kayit') return `- kalkan kayıt   ${yol}${k}: ${kayitOzeti(f.eski)}`;
  if (f.sinif === 'yeni-alan') return `* yeni alan      ${yol}${k}: ${goster(f.yeni)}`;
  if (f.sinif === 'kalkan-alan') return `x kalkan alan    ${yol}${k}: ${goster(f.eski)}`;
  const [a, b] = farkGosterimi(f.eski, f.yeni);
  return `~ değişen alan   ${yol}${k}: ${a} → ${b}`;
}

export function goldenOku(dosya) {
  return JSON.parse(fs.readFileSync(dosya, 'utf8'));
}

export function goldenYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  fs.writeFileSync(dosya, JSON.stringify(veri, null, 1) + '\n');
}
