/**
 * Biçimlerin ortak kullandığı küçük normalleştiriciler.
 *
 * Çıktı biçimleri eski ayrıştırıcıyla AYNIDIR (arayüz, rapor metni ve geçmiş
 * kayıtları bunlara dayanır): tarih gg-aa-yyyy, borç "1200000.00 TL",
 * pay "1/1", açıklama sonu "(gg.aa.yyyy tarih, N yevmiye)".
 */

/** Boşlukları sadeleştirir (satır sonu, sekme, art arda boşluk → tek boşluk). */
export const bosluk = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const r1 = (n) => Math.round(n * 10) / 10;

/** Kaynak kutusu: s 1 tabanlı sayfa; k [x, y, w, h] pt, sol üst orijinli, 0.1 yuvarlı. */
export function kutu(s, x, y, w, h) {
  return { s, k: [r1(x), r1(y), r1(Math.max(0, w)), r1(Math.max(0, h))] };
}

/** Öğelerin (aynı sayfadaki) sınır kutusu. */
export function ogeKutusu(sayfa, ogeler) {
  if (!ogeler || !ogeler.length) return null;
  const x0 = Math.min(...ogeler.map((o) => o.x));
  const y0 = Math.min(...ogeler.map((o) => o.y));
  const x1 = Math.max(...ogeler.map((o) => o.x + o.w));
  const y1 = Math.max(...ogeler.map((o) => o.y + o.h));
  return kutu(sayfa, x0, y0, x1 - x0, y1 - y0);
}

/** Aynı sayfadaki kutuları tek kutuda birleştirir; sayfa sırası korunur. */
export function kutulariBirlestir(kutular) {
  const sayfaya = new Map();
  for (const b of kutular.filter(Boolean)) {
    const [x, y, w, h] = b.k;
    const m = sayfaya.get(b.s);
    if (!m) { sayfaya.set(b.s, [x, y, x + w, y + h]); continue; }
    m[0] = Math.min(m[0], x); m[1] = Math.min(m[1], y);
    m[2] = Math.max(m[2], x + w); m[3] = Math.max(m[3], y + h);
  }
  return [...sayfaya.entries()].sort((a, b) => a[0] - b[0])
    .map(([s, [x0, y0, x1, y1]]) => kutu(s, x0, y0, x1 - x0, y1 - y0));
}

/**
 * Etiket eşleştirme anahtarı: büyük harf (Türkçe), yalnızca harf ve rakam.
 * "Tesis Kurum Tarih- Yevmiye" ile "TesisKurumTarih-Yevmiye" aynı anahtarı verir;
 * çok satırlı başlık hücreleri böylece tek etiket gibi karşılaştırılabilir.
 */
export const anahtar = (s) => String(s ?? '').toLocaleUpperCase('tr').replace(/[^0-9A-ZÇĞİÖŞÜ]/g, '');

/** Ş/B/İ hücresi → kayıt türü. ASCII yazımlar ("Serh", "Irtifak") düzeltilir. */
export function turNormal(t) {
  const k = anahtar(t);
  if (k === 'BEYAN') return 'Beyan';
  if (k === 'ŞERH' || k === 'SERH') return 'Şerh';
  if (k === 'İRTİFAK' || k === 'IRTIFAK' || k === 'İRTIFAK' || k === 'IRTİFAK') return 'İrtifak';
  return '';
}

/** Açıklamanın sonuna "(gg.aa.yyyy tarih, N yevmiye)" eki (arayüz tekilleştirmesi buna dayanır). */
export function tarihEki(aciklama, tarih, yevmiye) {
  const par = [];
  if (tarih) par.push(`${tarih.replace(/-/g, '.')} tarih`);
  if (yevmiye) par.push(`${yevmiye} yevmiye`);
  if (!par.length) return aciklama;
  return (aciklama ? aciklama + ' ' : '') + `(${par.join(', ')})`;
}

/** "2024-05-06" → "06-05-2024" (Web Tapu biçimi) */
export const gunAyYil = (iso) => String(iso || '').split('-').reverse().join('-');

/**
 * "Kurum - gg-aa-yyyy ss:dd - yevmiye" hücresini çözer. Kurum adı tire ya da
 * parantez içerebilir ("Merkez 1.Bölge(Kapatildi)"), bu yüzden SONDAN okunur.
 * Sayfa kırılmasıyla bölünüp birleştirilmiş hücrelerde de aynı sıra korunur.
 */
export function kurumTarihYevmiye(s) {
  const t = bosluk(s);
  const m = t.match(/^(.*?)\s*-?\s*(\d{1,2}-\d{1,2}-\d{4})\s+(\d{1,2}:\d{2})(?:\s*-\s*(\d+))?\s*-?\s*$/);
  if (!m) return { kurum: t.replace(/\s*-\s*$/, ''), tarih: '', saat: '', yevmiye: '' };
  return { kurum: m[1].replace(/\s*-\s*$/, '').trim(), tarih: m[2], saat: m[3], yevmiye: m[4] || '' };
}

/**
 * Açıklamadan "( Şablon: ... )" kısmını ayırır. Şablon adı parantez içerebilir;
 * bu yüzden parantezler sayılarak eşlenir.
 */
export function sablonAyir(metin) {
  const t = bosluk(metin);
  const re = /\(\s*Şablon\s*:/g;
  let m, son = null;
  while ((m = re.exec(t))) son = m;
  if (!son) return { aciklama: t, sablon: '' };
  let derinlik = 1, i = son.index + son[0].length;
  for (; i < t.length && derinlik > 0; i++) {
    if (t[i] === '(') derinlik++;
    else if (t[i] === ')') derinlik--;
  }
  const ic = t.slice(son.index + son[0].length, derinlik === 0 ? i - 1 : t.length);
  const aciklama = bosluk(t.slice(0, son.index) + ' ' + t.slice(i));
  return { aciklama, sablon: bosluk(ic) };
}

/** "(SN:123) AD SOYAD ..." → { sn, ad } ; SN yoksa ad metnin tamamıdır. */
export function snAyir(metin) {
  const t = bosluk(metin);
  const m = t.match(/^\(SN:\s*(\d+)\)\s*/);
  if (!m) return { sn: '', ad: t };
  return { sn: m[1], ad: t.slice(m[0].length).trim() };
}

/**
 * Malik adını ad-soyad ve baba adına böler: "AD SOYAD : BABA Oğlu KN:..." →
 * adSoyad "AD SOYAD", babaAdi "BABA Oğlu". Ayırıcı yalnızca BOŞLUKLU iki
 * noktadır; "VKN:478..." gibi kimlik numaraları bölünmez (eski ayrıştırıcı
 * kurum adlarını "... VKN" / "478..." diye ikiye ayırıyordu).
 */
export function adBabaAyir(malik) {
  const t = bosluk(malik);
  const kimliksiz = (s) => s.replace(/\s*\b(?:V?KN|TCKN)\s*:\s*\d*\s*$/i, '').trim();
  const m = t.match(/^(.*?\S)\s+:\s+(.+)$/);
  if (!m) return { adSoyad: kimliksiz(t), babaAdi: '' };
  return { adSoyad: kimliksiz(m[1]), babaAdi: kimliksiz(m[2]) };
}

/** Sayısal alanlarda "-" (değer yok) boş sayılır. */
export const tireBos = (s) => {
  const t = bosluk(s);
  return /^-+$/.test(t) ? '' : t;
};

/** Para: "1200000.00 TL", "1200000.00" + "TL" (iki satır) → "1200000.00 TL" */
export function para(s) {
  const t = bosluk(s);
  const m = t.match(/^([\d.,]+)\s*(?:TL)?$/i);
  return m ? `${m[1]} TL` : t;
}

/**
 * Faiz metnini sadeleştirir: "yıllık % 28" → "yıllık %28", "%19,75akd i" gibi
 * satır kırılmasıyla bölünmüş kelimeleri birleştirir (eski çıktıyla aynı kural).
 */
export function temizFaiz(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/%\s+(?=\d)/g, '%')
    .replace(/(\d)(?=[A-Za-zÇĞİÖŞÜçğıöşü])/g, '$1 ')
    .replace(/\b([A-Za-zÇĞİÖŞÜçğıöşü]{2,}) ([a-zçğıöşü])\b/g, '$1$2')
    .trim();
}

/** Süre: "F.B.K", "FBK", "F.B.K." → "F.B.K." (eski çıktıyla aynı); diğerleri olduğu gibi */
export function sure(s) {
  const t = bosluk(s);
  return /^F\.?\s?B\.?\s?K\.?$/i.test(t) ? 'F.B.K.' : t;
}

/** Banka sayıları: "1.000" → "1", "1500.25000" → "1500.25", "0.50000" → "0.5" */
export function bankaSayi(s) {
  const t = bosluk(s);
  if (!/^\d+\.\d+$/.test(t)) return t;
  return t.replace(/\.?0+$/, '');
}
/** "3.000 / 48.000" → "3/48" */
export const bankaPay = (s) => bosluk(s).split('/').map((p) => bankaSayi(p)).join('/');

/** Banka borcu: "2500000.00000" → "2500000.00 TL" */
export function bankaBorc(s) {
  const t = bosluk(s).replace(/\s*TL$/i, '');
  if (!t) return '';
  const n = t.includes('.') ? t.replace(/(\.\d{2})\d*$/, '$1') : t;
  return `${n} TL`;
}

/** Banka kişi/kurum adı: VKN etiketini atar, "A. Ş." → "A.Ş." */
export function bankaKisi(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*VKN:\s*\d*\s*/g, ' ')
    .replace(/\bA\.\s*Ş\./g, 'A.Ş.')
    .replace(/\bT\.\s*A\.\s*Ş\./g, 'T.A.Ş.')
    .trim();
}

/**
 * Kayıtları tekilleştirir; atılan kopyanın kaynak kutuları kalan kayda eklenir.
 * Belgede birebir aynı satır iki kez yazılmış olabilir (aynı tür, açıklama ve
 * yevmiye); rapor tek kayıt sayar, "kaynağı göster" iki satırı da gösterir.
 */
export function tekilKaynakli(arr, anahtarFn) {
  const ilk = new Map();
  const out = [];
  for (const x of arr) {
    const k = anahtarFn(x);
    const var_ = ilk.get(k);
    if (!var_) { ilk.set(k, x); out.push(x); continue; }
    if (x.kaynak?.length) var_.kaynak = [...(var_.kaynak || []), ...x.kaynak];
  }
  return out;
}

/** Diziyi anahtar fonksiyonuna göre tekilleştirir (ilk görülen kalır). */
export function tekil(arr, anahtarFn) {
  const gorulen = new Set();
  return arr.filter((x) => {
    const k = anahtarFn(x);
    if (gorulen.has(k)) return false;
    gorulen.add(k);
    return true;
  });
}
