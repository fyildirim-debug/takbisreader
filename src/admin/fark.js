/**
 * Yeniden okuma farkı: arşivdeki okuma ile güncel motorun okuması arasında ALAN
 * düzeyinde fark; liste kayıtları sırayla değil KİMLİKLE hizalanır.
 *
 * Sıra numarasıyla eşlemede başa eklenen bir ipotek, ardından gelen bütün
 * ipotekleri "değişti" gösterirdi. Her liste türünün bir kimliği vardır (şerh/
 * beyan: tür + yevmiye + tarih; ipotek: yevmiye + tarih, aynı işlemde alacaklı;
 * malik: SN ya da ad + hisse …). Önce tam kimlik, sonra kısmi kimlik denenir
 * (kimlik alanlarından biri okunamamış ya da düzelmiş olabilir); eşleşmeyen öğe
 * eklenen ya da kalkan kayıttır. Çok kayıtlı PDF'te kayıtların kendisi de
 * (taşınmaz kimlik no, ada/parsel, sayfa aralığı) aynı yolla hizalanır.
 *
 * Kaynak kutuları, ham metin, sayfa ölçüleri ve biçim güveni karşılaştırılmaz:
 * motor değişikliğinde oynarlar ama okunan veri değildirler.
 *
 * Mantık test/yardimci/golden-ortak.js'teki hizalı farkla aynıdır; üretim
 * imajında test/ ve scripts/ bulunmadığı için burada ayrıca yaşar.
 */
import { dosyaDurumu } from '../belge/coklu.js';

/** Karşılaştırmaya girmeyen alanlar (her derinlikte). */
export const YOKSAYILAN_ALANLAR = new Set(['kaynak', 'hamMetin', 'sayfalar', 'guven']);

// golden-ortak.js sınıfı → sözleşmedeki tür
const TUR = {
  'eklenen-kayit': 'eklenen',
  'yeni-alan': 'eklenen',
  'kalkan-kayit': 'kalkan',
  'kalkan-alan': 'kalkan',
  'degisen-alan': 'degisen',
};

const dolu = (...x) => x.every((v) => v !== undefined && v !== null && v !== '');
const kisalt = (v, n = 60) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const esit = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
    etiket: [x.yevmiye && `yev ${x.yevmiye}`, x.tarih, kisalt(x.alacakli, 30)].filter(Boolean).join(' · '),
  }),
  // malik: SN; yoksa ad + hisse
  mulkiyet: (x) => {
    const ad = x.adSoyad || x.malik;
    return {
      ana: dolu(x.sn) ? `sn:${x.sn}` : `ad:${ad}|${x.hisse}`,
      yardimci: x.hisse,
      kismi: [dolu(x.sn) && `sn:${x.sn}`, dolu(ad) && `ad:${ad}`].filter(Boolean),
      etiket: [x.sn && `SN ${x.sn}`, kisalt(ad, 30), x.hisse].filter(Boolean).join(' · '),
    };
  },
  hisseler: (x) => ({
    ana: `${x.borcluMalik}|${x.hissePayPayda}|${x.yevmiye}`,
    yardimci: x.tasinmaz,
    kismi: [dolu(x.borcluMalik) && `b:${x.borcluMalik}`].filter(Boolean),
    etiket: [kisalt(x.borcluMalik, 30), x.hissePayPayda].filter(Boolean).join(' · '),
  }),
  eklentiler: (x) => ({ ana: `${x.sistemNo}|${x.tip}`, kismi: [], etiket: [x.sistemNo, x.tip].filter(Boolean).join(' · ') }),
  uyarilar: (x) => ({ ana: `${x.kod}|${x.bolum}`, yardimci: x.mesaj, kismi: [], etiket: `${x.kod} · ${x.bolum}` }),
};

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

/** Yoksayılan alanları her derinlikte atar (eklenen/kalkan kaydın değeri yalın dönsün). */
export function yalinlastir(deger) {
  if (Array.isArray(deger)) return deger.map(yalinlastir);
  if (deger && typeof deger === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(deger)) if (!YOKSAYILAN_ALANLAR.has(k) && v !== undefined) out[k] = yalinlastir(v);
    return out;
  }
  return deger;
}

const n = (v) => (v === undefined ? null : yalinlastir(v));

/**
 * Hizalı alan farkları.
 * @returns {{ tur, sinif, yol, eski, yeni, kimlik? }[]}  yol'daki [n], eşleşen ve eklenen kayıtta
 *   YENİ listedeki, kalkan kayıtta ESKİ listedeki sıradır.
 */
export function hizaliFark(eski, yeni, yol = '', kimlik = '') {
  const out = [];
  const ekle = (sinif, y, e, ye, k = kimlik) => out.push({
    tur: TUR[sinif], sinif, yol: y || '(kök)', eski: n(e), yeni: n(ye), ...(k ? { kimlik: k } : {}),
  });
  const tur = (x) => (Array.isArray(x) ? 'dizi' : x === null ? 'null' : typeof x);
  const ad = yol.replace(/\[\d+\]$/, '').split('.').pop();
  if (tur(eski) !== tur(yeni)) {
    ekle('degisen-alan', yol, eski, yeni);
    return out;
  }
  if (Array.isArray(eski)) {
    const kimlikFn = KIMLIKLER[ad];
    // Kimliği tanımlı olmayan listeler (uyarı kodları, sayfa aralığı…) değer olarak karşılaştırılır
    if (!kimlikFn || ![...eski, ...yeni].every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      if (!esit(yalinlastir(eski), yalinlastir(yeni))) ekle('degisen-alan', yol, eski, yeni);
      return out;
    }
    const e = listeEsle(eski, yeni, kimlikFn);
    for (const i of e.kalkan) ekle('kalkan-kayit', `${yol}[${i}]`, eski[i], undefined, kimlikFn(eski[i]).etiket);
    for (const [i, j] of e.ciftler) out.push(...hizaliFark(eski[i], yeni[j], `${yol}[${j}]`, kimlikFn(yeni[j]).etiket));
    for (const j of e.eklenen) ekle('eklenen-kayit', `${yol}[${j}]`, undefined, yeni[j], kimlikFn(yeni[j]).etiket);
    return out;
  }
  if (eski && typeof eski === 'object') {
    const anahtarlar = [...new Set([...Object.keys(eski), ...Object.keys(yeni)])].filter((k) => !YOKSAYILAN_ALANLAR.has(k)).sort();
    for (const k of anahtarlar) {
      const alt = yol ? `${yol}.${k}` : k;
      if (!(k in eski) || eski[k] === undefined) {
        if (yeni[k] !== undefined) ekle('yeni-alan', alt, undefined, yeni[k]);
      } else if (!(k in yeni) || yeni[k] === undefined) {
        ekle('kalkan-alan', alt, eski[k], undefined);
      } else {
        out.push(...hizaliFark(eski[k], yeni[k], alt, kimlik));
      }
    }
    return out;
  }
  if (eski !== yeni) ekle('degisen-alan', yol, eski, yeni);
  return out;
}

// --- Belge düzeyi: çok kayıtlı PDF'te kayıtların kendisi de hizalanır --------
function kayitKimligi(s) {
  const tk = s?.veri?.tapuKayit || {};
  const aralik = Array.isArray(s?.kayit?.sayfaAraligi) ? s.kayit.sayfaAraligi.join('-') : '';
  const yer = [tk.ilIlce, tk.mahalleKoy, tk.adaParsel, tk.blokKatGiris].filter(Boolean).join('|');
  return {
    ana: tk.tasinmazKimlikNo ? `tk:${tk.tasinmazKimlikNo}` : yer ? `yer:${yer}` : `s:${aralik}`,
    yardimci: aralik,
    kismi: [dolu(tk.adaParsel) && `ap:${tk.ilIlce}|${tk.adaParsel}`, aralik && `s:${aralik}`].filter(Boolean),
    etiket: [tk.adaParsel && `ada/parsel ${tk.adaParsel}`, aralik && `s. ${aralik}`].filter(Boolean).join(' · '),
  };
}

// Kaydın karşılaştırılan yüzü: okuma özeti + sayfa aralığı + okunan veri (yoksayılanlar hariç)
function yuz(s) {
  if (!s) return {};
  return {
    ...(s.hata ? { hata: s.hata } : {}),
    okuma: { durum: s.okuma?.durum ?? null, bicim: s.okuma?.bicim ?? null, uyariKodlari: s.okuma?.uyariKodlari || [] },
    ...(Array.isArray(s.kayit?.sayfaAraligi) ? { sayfaAraligi: s.kayit.sayfaAraligi } : {}),
    ...(s.veri && typeof s.veri === 'object' ? s.veri : {}),
  };
}

function kayitOzeti(s) {
  const tk = s?.veri?.tapuKayit || {};
  return {
    dosyaAdi: s?.dosyaAdi ?? null,
    ...(s?.kayit?.sayfaAraligi ? { sayfaAraligi: s.kayit.sayfaAraligi } : {}),
    ...(tk.adaParsel ? { adaParsel: tk.adaParsel } : {}),
    ...(tk.ilIlce ? { ilIlce: tk.ilIlce } : {}),
    durum: s?.okuma?.durum ?? null,
  };
}

const DURUM_ADI = { tam: 'tam', kismi: 'kısmi', bos: 'boş', taranmis: 'taranmış', hata: 'hata' };
const dosyaDurumuBul = (sonuclar) => (sonuclar.length
  ? dosyaDurumu(sonuclar.map((s) => ({ durum: s?.okuma?.durum, bicim: s?.okuma?.bicim, uyariKodlari: s?.okuma?.uyariKodlari || [], sayfa: 0 }))).durum
  : null);

/**
 * Arşivdeki okuma (eski) ile yeniden okuma (yeni) arasındaki fark.
 * @param {object[]} eskiSonuclar  arşivlenmiş sonuçlar ({ dosyaAdi, kayit?, okuma, veri })
 * @param {object[]} yeniSonuclar  güncel motorun sonuçları (aynı biçim)
 * @returns {{ fark: { kayit, yol, tur, sinif, eski, yeni, kimlik? }[], ozet: string,
 *   sayim: { eklenen, kalkan, degisen }, kayitEski, kayitYeni, durumEski, durumYeni }}
 */
export function belgeFarki(eskiSonuclar, yeniSonuclar) {
  const eski = Array.isArray(eskiSonuclar) ? eskiSonuclar : [];
  const yeni = Array.isArray(yeniSonuclar) ? yeniSonuclar : [];
  const sira = (s, i) => Number(s?.kayit?.sira) || i + 1;
  const eslesme = eski.length === 1 && yeni.length === 1
    ? { ciftler: [[0, 0]], kalkan: [], eklenen: [] }
    : listeEsle(eski, yeni, kayitKimligi);

  const fark = [];
  for (const i of eslesme.kalkan) {
    fark.push({ kayit: sira(eski[i], i), yol: '(kayıt)', tur: 'kalkan', sinif: 'kalkan-kayit', eski: kayitOzeti(eski[i]), yeni: null, kimlik: kayitKimligi(eski[i]).etiket });
  }
  for (const [i, j] of eslesme.ciftler) {
    for (const f of hizaliFark(yuz(eski[i]), yuz(yeni[j]))) fark.push({ kayit: sira(yeni[j], j), ...f });
  }
  for (const j of eslesme.eklenen) {
    fark.push({ kayit: sira(yeni[j], j), yol: '(kayıt)', tur: 'eklenen', sinif: 'eklenen-kayit', eski: null, yeni: kayitOzeti(yeni[j]), kimlik: kayitKimligi(yeni[j]).etiket });
  }
  fark.sort((a, b) => a.kayit - b.kayit);

  const sayim = { eklenen: 0, kalkan: 0, degisen: 0 };
  for (const f of fark) sayim[f.tur]++;
  const durumEski = dosyaDurumuBul(eski);
  const durumYeni = dosyaDurumuBul(yeni);
  const parcalar = [];
  if (durumEski !== durumYeni) parcalar.push(`Okuma durumu ${DURUM_ADI[durumEski] || durumEski || '—'} → ${DURUM_ADI[durumYeni] || durumYeni || '—'}.`);
  if (eski.length !== yeni.length) parcalar.push(`Kayıt sayısı ${eski.length} → ${yeni.length}.`);
  const toplam = sayim.eklenen + sayim.kalkan + sayim.degisen;
  if (toplam) parcalar.push(`${toplam} fark: ${sayim.degisen} değişen, ${sayim.eklenen} eklenen, ${sayim.kalkan} kalkan.`);
  const ozet = parcalar.length ? parcalar.join(' ') : 'Fark yok: güncel motor arşivdeki okumayla aynı veriyi üretiyor.';
  return { fark, ozet, sayim, kayitEski: eski.length, kayitYeni: yeni.length, durumEski, durumYeni };
}
