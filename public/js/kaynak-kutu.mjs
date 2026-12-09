// Kaynak kutuları: veri yolu (data-kref) → kutular ve gösterim için birleştirme; panelin
// masaüstü yerleşim hesabı.
//
// DOM'a dokunmayan saf işlevler; kaynak paneli (kaynak-panel.mjs) kullanır, testler
// (test/kaynak-kutu.test.js) Node'da doğrudan içe aktarır.
//
// Kutu = { s: sayfa (1 tabanlı), k: [x, y, w, h] } — pt, ölçek 1, SOL ÜST orijinli; okuma
// motoru src/belge/ortak.js kutu() ile üretir.

export const gecerliKutu = (b) => !!b && Number.isInteger(b.s) && b.s >= 1 && Array.isArray(b.k) &&
  b.k.length === 4 && b.k.every(Number.isFinite) && b.k[2] >= 0 && b.k[3] >= 0;

/** veri içinde noktalı yolu izler ("ipotekler.0.hisseler.1"); sayısal parçalar dizi sırasıdır. */
export function yolDegeri(veri, parcalar) {
  let o = veri;
  for (const p of parcalar) {
    if (o == null) return undefined;
    o = o[/^\d+$/.test(p) ? Number(p) : p];
  }
  return o;
}

/**
 * 'tapuKayit.<alan>' → veri.kaynak.tapuKayit[alan]; diğerleri kaydın kendi kaynak dizisi:
 * 'tasinmazSerhBeyan.3', 'mulkiyet.1', 'mulkiyetSerhBeyan.0', 'ipotekler.0',
 * 'ipotekler.0.hisseler.1', 'ipotekler.0.hisse', 'ipotekler.0.rehinSerh.2'.
 * Eski motorun (pdf-parse) kayıtlarında konum yoktur: veri.kaynak hiç bulunmaz → neden 'eski'.
 * @returns {{ kutular: object[], neden: null|'eski'|'bulunamadi' }}
 */
export function krefCoz(veri, kref) {
  if (!veri || !kref) return { kutular: [], neden: 'bulunamadi' };
  const p = String(kref).split('.');
  let kutular;
  if (p[0] === 'tapuKayit' || p[0] === 'ustBilgi') {
    kutular = veri.kaynak && veri.kaynak[p[0]] ? veri.kaynak[p[0]][p[1]] : undefined;
  } else {
    const kayit = yolDegeri(veri, p);
    kutular = kayit && typeof kayit === 'object' ? kayit.kaynak : undefined;
  }
  kutular = (Array.isArray(kutular) ? kutular : []).filter(gecerliKutu);
  if (kutular.length) return { kutular, neden: null };
  return { kutular: [], neden: veri.kaynak ? 'bulunamadi' : 'eski' };
}

/**
 * Aynı sayfada birbirine değen kutuları tek çerçevede birleştirir: banka raporunda Ada ve
 * Parsel ayrı hücrelerdir, tekilleştirilen kayıt iki komşu satır taşır; iç içe iki çerçeve
 * yerine kaydın kapladığı alan tek çerçeve olur. Sayfaya taşan kaydın parçaları ayrı kalır.
 */
export function kutulariBirlestir(kutular) {
  const out = [];
  const sirali = [...kutular].sort((a, b) => a.s - b.s || a.k[1] - b.k[1] || a.k[0] - b.k[0]);
  for (const k of sirali) {
    const [x, y, w, h] = k.k;
    const o = out.find((m) => {
      if (m.s !== k.s) return false;
      const [mx, my, mw, mh] = m.k;
      const yatayOrtak = Math.min(mx + mw, x + w) - Math.max(mx, x);
      const dikeyBosluk = Math.max(my, y) - Math.min(my + mh, y + h);
      const dikeyOrtak = Math.min(my + mh, y + h) - Math.max(my, y);
      const yatayBosluk = Math.max(mx, x) - Math.min(mx + mw, x + w);
      return (yatayOrtak > 0.5 * Math.min(mw, w) && dikeyBosluk <= 4) ||
        (dikeyOrtak > 0.5 * Math.min(mh, h) && yatayBosluk <= 4);
    });
    if (!o) { out.push({ s: k.s, k: [x, y, w, h] }); continue; }
    const [mx, my, mw, mh] = o.k;
    const x0 = Math.min(mx, x), y0 = Math.min(my, y);
    o.k = [x0, y0, Math.max(mx + mw, x + w) - x0, Math.max(my + mh, y + h) - y0];
  }
  return out;
}

/** "s. 3" ya da sayfaya taşan kayıtta "s. 1–2" */
export function sayfaAraligi(kutular) {
  const s = [...new Set(kutular.map((k) => k.s))].sort((a, b) => a - b);
  if (!s.length) return '';
  return s.length === 1 ? `s. ${s[0]}` : `s. ${s[0]}–${s[s.length - 1]}`;
}

/** Kutuyu sayfa kutusuyla (0,0 – w,h pt) keser; kesişim yoksa null (yanlış PDF, yuvarlama). */
export function kutuKirp(kutu, w, h) {
  const [x, y, kw, kh] = kutu.k;
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(w, x + kw), y1 = Math.min(h, y + kh);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  return { s: kutu.s, k: [x0, y0, x1 - x0, y1 - y0] };
}

// ---------------------------------------------------------------------------
// Masaüstü yerleşimi (px)
// ---------------------------------------------------------------------------
// Belge sütunu (dolgu dahil) BELGE_EN_AZ'dan dara inerse ipotek özeti ve malik tablosu kendi
// kabında yana kayar: 61 belgelik ölçümde en geniş ipotek kartı 769 px istiyor. Panelin
// varsayılan genişliği belge sütununa bu kadar yer bırakır; kullanıcı tutamakla paneli daha da
// genişletebilir (kendi seçimi), ama sütun BELGE_SERT_EN_AZ'ın altına inmez.
export const YERLESIM = Object.freeze({
  BELGE_EN_AZ: 770,
  BELGE_SERT_EN_AZ: 560,
  PANEL_EN_AZ: 400,
  PANEL_VARSAYILAN_EN_COK: 900,   // ilk açılış genişliği bundan büyük olmaz
  RAF_PANEL_ESIGI: 560,           // raf yerinde kalırsa panel en az bu kadar alabilmeli; yoksa raf çekmeceye geçer
});

/**
 * Pencere (W, kaydırma çubuğu hariç) ve cilt rafı genişliğine göre: raf yerinde kalır mı,
 * panel genişliğinin aralığı ve varsayılanı. raf = 0: sayfada raf yok.
 * @returns {{ rafYerinde: boolean, min: number, max: number, varsayilan: number }}
 */
export function panelYerlesimi(W, raf) {
  const Y = YERLESIM;
  const rafYerinde = !raf || W - raf - Y.BELGE_EN_AZ >= Y.RAF_PANEL_ESIGI;
  const kalan = raf && rafYerinde ? W - raf : W;
  const max = Math.max(Y.PANEL_EN_AZ, Math.round(kalan - Y.BELGE_SERT_EN_AZ));
  const tablolarSigar = Math.max(Y.PANEL_EN_AZ, Math.round(kalan - Y.BELGE_EN_AZ));
  const varsayilan = Math.min(tablolarSigar, Y.PANEL_VARSAYILAN_EN_COK, Math.max(Y.PANEL_EN_AZ, Math.round(kalan / 2)));
  return { rafYerinde, min: Y.PANEL_EN_AZ, max, varsayilan };
}
