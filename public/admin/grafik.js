// Elle yazılmış SVG grafikler (dış kitaplık yok, CSP'ye uygun).
//
// dataviz yöntemi: biçim önce, renk sonra. Günlük yükleme bir zaman serisidir → yığılı
// sütun; "vurgu" biçimi: Tam okunanlar sakin gri-mavi (bağlam), sorunlular (kısmi · boş ·
// taranmış) amber, hatalar kırmızı — panelin asıl hikâyesi sorunlu okumalardır. Biçim ve
// uyarı dağılımı adlandırılmış (sırasız) kategoriler → tek renkli, büyükten küçüğe sıralı
// yatay çubuklar; değer çubuğun ucunda yazılır. Durum dağılımı bir ölçer listesidir.
//
// Renkler validate_palette.js ile ölçüldü (admin.css --g-*):
//   açık  #7D8BA4 · #B9821A · #A8352A  yüzey #F7F8F3 → CVD ΔE 15.1, normal ΔE 16.9, karşıtlık ≥ 3:1
//   koyu  #71809C · #C5953F · #C9473F  yüzey #182030 → CVD ΔE 12.2, normal ΔE 18.1, karşıtlık ≥ 3:1
// Tek düşük ölçüm, "Tam" serisinin kroma tabanıdır: vurgu biçiminde bağlam serisi bilerek
// gridir (kimlik işini lejant + ipucu + tablo görünümü taşır).
//
// İşaret kuralları: sütun ≤ 24 px, veri ucu 4 px yuvarlak, taban düz; yığında dilimler
// arası 2 px yüzey boşluğu; ızgara 1 px düz, çekingen. Her grafiğin bir tablo görünümü
// vardır; ipucu değeri asla yalnız başına taşımaz. Klavye: grafiğe odaklanıp ok tuşlarıyla
// günler arasında gezilir (Home/End uçlar), ipucu ve canlı bölge aynı bilgiyi verir.
import { h, s, ikon, yerlestir, sayi, yuzde, gunKisa, gunUzun, bugunGun, duyur } from './ortak.js';

const EKSEN_X_Y = 28;      // x ekseni etiket bandı (yüksekliğe dahil)
const UST_PAY = 18;        // en yüksek sütunun üstünde doğrudan etiket payı
const SUTUN_EN_COK = 24;

/** 0'dan başlayan "güzel" tavan ve 3–5 işaret çizgisi */
export function guzelOlcek(enBuyuk, hedefIsaret = 4) {
  if (!(enBuyuk > 0)) return { tavan: 4, isaretler: [0, 1, 2, 3, 4] };
  const kaba = enBuyuk / hedefIsaret;
  const us = Math.pow(10, Math.floor(Math.log10(kaba)));
  const adim = [1, 2, 2.5, 5, 10].map((k) => k * us).find((a) => a >= kaba) || 10 * us;
  const adimTam = adim < 1 ? 1 : adim;
  const tavan = Math.ceil(enBuyuk / adimTam) * adimTam;
  const isaretler = [];
  for (let v = 0; v <= tavan + 1e-9; v += adimTam) isaretler.push(Math.round(v * 100) / 100);
  return { tavan, isaretler };
}

const kisaSayi = (v) => (v >= 10000 ? sayi(Math.round(v / 1000)) + ' B' : sayi(v));

/**
 * Kap genişliğine göre çizer; genişlik değişince yeniden çizer. Kap DOM'dan çıkınca
 * gözlemci kendini kapatır.
 */
function duyarli(kap, ciz) {
  let sonGen = 0;
  const calis = () => {
    const gen = Math.floor(kap.clientWidth);
    if (!gen || Math.abs(gen - sonGen) < 2) return;
    sonGen = gen;
    ciz(gen);
  };
  const go = new ResizeObserver(() => {
    if (!kap.isConnected) { go.disconnect(); return; }
    calis();
  });
  go.observe(kap);
  requestAnimationFrame(calis);
  return () => go.disconnect();
}

/** Üstü yuvarlak (r), tabanı düz sütun yolu */
function sutunYolu(x, y, g, yk, r) {
  if (yk <= 0 || g <= 0) return '';
  const rr = Math.min(r, g / 2, yk);
  return `M${x},${y + yk}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + g - rr}Q${x + g},${y} ${x + g},${y + rr}V${y + yk}Z`;
}

function ipucuKonumla(ipucu, kap, x, y) {
  const kg = kap.clientWidth;
  const ig = ipucu.offsetWidth || 180;
  const iy = ipucu.offsetHeight || 80;
  let sol = x + 14;
  if (sol + ig > kg - 4) sol = x - ig - 14;
  if (sol < 4) sol = Math.max(4, Math.min(kg - ig - 4, x - ig / 2));
  let ust = y - iy - 10;
  if (ust < -8) ust = y + 14;
  ipucu.style.left = Math.round(sol) + 'px';
  ipucu.style.top = Math.round(ust) + 'px';
}

/**
 * Günlük yüklemeler: yığılı sütun.
 * @param {HTMLElement} kap
 * @param {{ gunler: Array<{tarih, pdf?, tam, kismi, bos, taranmis, hata}>, yukseklik?: number }} o
 */
export function gunlukYuklemeGrafigi(kap, { gunler, yukseklik = 232 }) {
  const veri = gunler.map((g) => {
    const tam = +g.tam || 0, kismi = +g.kismi || 0, bos = +g.bos || 0, taranmis = +g.taranmis || 0, hata = +g.hata || 0;
    const toplam = tam + kismi + bos + taranmis + hata;
    return { tarih: g.tarih, tam, kismi, bos, taranmis, hata, sorun: kismi + bos + taranmis, toplam, pdf: Number.isFinite(+g.pdf) ? +g.pdf : toplam };
  });
  const seriler = [
    { anahtar: 'tam', ad: 'Tam', sinif: 'g-tam' },
    { anahtar: 'sorun', ad: 'Sorunlu', sinif: 'g-sorun' },
    { anahtar: 'hata', ad: 'Hata', sinif: 'g-hata' },
  ];
  const bugun = bugunGun();
  const ozet = () => {
    const t = veri.reduce((a, d) => a + d.toplam, 0);
    const sorun = veri.reduce((a, d) => a + d.sorun + d.hata, 0);
    return `${veri.length} günde ${sayi(t)} belge okundu, ${sayi(sorun)} tanesi sorunlu ya da hatalı.`;
  };

  const kok = h('div', {
    class: 'grafik', tabindex: '0', role: 'group',
    'aria-label': 'Günlük yüklemeler grafiği. Ok tuşlarıyla günler arasında gezinin.',
    'aria-describedby': null,
  });
  const ipucu = h('div', { class: 'ipucu', 'aria-hidden': 'true' });
  const aciklama = h('p', { class: 'gizli', text: ozet() });
  kok.append(aciklama, ipucu);
  kap.appendChild(kok);

  let etkin = -1;
  let geometri = null;

  // yerlestir() koşulu tutmayan (null) satırları atlar; replaceChildren null'u "null" metnine çevirirdi
  function ipucuYaz(i) {
    const d = veri[i];
    yerlestir(ipucu,
      h('div', { class: 'ip-baslik' }, h('span', { text: d.tarih === bugun ? 'Bugün' : gunUzun(d.tarih) }), h('span', { class: 'toplam', text: sayi(d.toplam) })),
      ...[['hata', 'Hata', 'g-hata', d.hata], ['sorun', 'Sorunlu', 'g-sorun', d.sorun], ['tam', 'Tam', 'g-tam', d.tam]].map(([, ad, sinif, v]) =>
        h('div', { class: 'ip-satir' }, h('span', { class: `anahtar-cizgi ${sinif}` }), h('span', { text: ad }), h('b', { text: sayi(v) }))),
      d.sorun ? h('div', { class: 'ip-satir alt' }, h('span', { class: 'anahtar-cizgi bos' }),
        h('span', { text: `kısmi ${sayi(d.kismi)} · boş ${sayi(d.bos)} · taranmış ${sayi(d.taranmis)}` }), h('b', { text: '' })) : null,
      d.pdf !== d.toplam ? h('div', { class: 'ip-satir alt' }, h('span', { class: 'anahtar-cizgi bos' }), h('span', { text: 'Yüklenen PDF' }), h('b', { text: sayi(d.pdf) })) : null,
    );
  }
  function etkinlestir(i, { klavye = false } = {}) {
    if (!geometri || i < 0 || i >= veri.length) return;
    etkin = i;
    kok.classList.add('uzerinde');
    geometri.sutunlar.forEach((g, j) => g.classList.toggle('etkin', j === i));
    geometri.bantlar.forEach((b, j) => b.classList.toggle('etkin', j === i));
    ipucuYaz(i);
    ipucu.classList.add('gorunur');
    const { x, y } = geometri.konum(i);
    ipucuKonumla(ipucu, kok, x, y);
    if (klavye) {
      const d = veri[i];
      duyur(`${d.tarih === bugun ? 'Bugün' : gunUzun(d.tarih)}: ${sayi(d.toplam)} belge; ${sayi(d.tam)} tam, ${sayi(d.sorun)} sorunlu, ${sayi(d.hata)} hata.`);
    }
  }
  function birak() {
    etkin = -1;
    kok.classList.remove('uzerinde');
    ipucu.classList.remove('gorunur');
    if (geometri) {
      geometri.sutunlar.forEach((g) => g.classList.remove('etkin'));
      geometri.bantlar.forEach((b) => b.classList.remove('etkin'));
    }
  }

  function ciz(W) {
    const eski = kok.querySelector('svg');
    const enBuyuk = Math.max(0, ...veri.map((d) => d.toplam));
    const { tavan, isaretler } = guzelOlcek(enBuyuk);
    const solPay = Math.max(22, String(kisaSayi(tavan)).length * 7 + 10);
    const H = yukseklik;
    const plotY0 = UST_PAY, plotY1 = H - EKSEN_X_Y;
    const plotH = plotY1 - plotY0;
    const plotX0 = solPay, plotX1 = W - 4;
    const bant = (plotX1 - plotX0) / Math.max(1, veri.length);
    const g = Math.max(2, Math.min(SUTUN_EN_COK, bant * 0.62));
    const yOl = (v) => plotY1 - (v / tavan) * plotH;

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, 'aria-hidden': 'true' });
    const izgara = s('g', { class: 'g-izgara' });
    const yazilar = s('g');
    for (const v of isaretler) {
      const y = Math.round(yOl(v)) + 0.5;
      if (v > 0) izgara.appendChild(s('line', { x1: plotX0, x2: plotX1, y1: y, y2: y }));
      yazilar.appendChild(s('text', { class: 'g-yazi sag', x: plotX0 - 8, y: y + 4, text: kisaSayi(v) }));
    }
    svg.append(izgara, s('g', { class: 'g-eksen' }, s('line', { x1: plotX0, x2: plotX1, y1: plotY1 + 0.5, y2: plotY1 + 0.5 })), yazilar);

    // x etiketleri: sığdığı kadar, uçlar öncelikli
    const etiketEn = 44;
    const adim = Math.max(1, Math.ceil(etiketEn / bant));
    const xEtiket = s('g');
    for (let i = veri.length - 1; i >= 0; i -= adim) {
      const cx = plotX0 + bant * i + bant / 2;
      const metin = veri[i].tarih === bugun ? 'Bugün' : gunKisa(veri[i].tarih);
      xEtiket.appendChild(s('text', { class: 'g-yazi orta', x: Math.min(Math.max(cx, plotX0 + 18), W - 22), y: H - 8, text: metin }));
    }
    svg.appendChild(xEtiket);

    const bantlar = [], sutunlar = [];
    const govde = s('g');
    let tepe = -1;
    veri.forEach((d, i) => { if (d.toplam > 0 && (tepe < 0 || d.toplam > veri[tepe].toplam)) tepe = i; });
    veri.forEach((d, i) => {
      const bx = plotX0 + bant * i;
      const x = bx + (bant - g) / 2;
      const b = s('rect', { class: 'g-bant', x: bx, y: plotY0, width: bant, height: plotH });
      bantlar.push(b);
      govde.appendChild(b);
      const grup = s('g', { class: 'g-sutun' });
      let taban = plotY1;
      const dilimler = seriler.map((sr) => ({ ...sr, v: d[sr.anahtar] })).filter((x2) => x2.v > 0);
      dilimler.forEach((dl, j) => {
        const ust = j === dilimler.length - 1;
        const yuk = Math.max(2, (dl.v / tavan) * plotH);
        const y = taban - yuk;
        const bosluk = j > 0 ? 2 : 0;   // dilimler arası 2 px yüzey boşluğu
        const gercekYuk = Math.max(1, yuk - bosluk);
        if (ust) grup.appendChild(s('path', { class: dl.sinif, d: sutunYolu(x, y, g, gercekYuk, 4) }));
        else grup.appendChild(s('rect', { class: dl.sinif, x, y, width: g, height: gercekYuk }));
        taban = y;
      });
      sutunlar.push(grup);
      govde.appendChild(grup);
    });
    svg.appendChild(govde);
    // Seçici doğrudan etiket: yalnız dönemin tepe günü
    if (tepe >= 0 && bant >= 12) {
      const cx = plotX0 + bant * tepe + bant / 2;
      svg.appendChild(s('text', { class: 'g-yazi orta', x: cx, y: yOl(veri[tepe].toplam) - 6, text: sayi(veri[tepe].toplam) }));
    }
    // Vuruş alanları (sütundan büyük: tüm bant × çizim yüksekliği)
    const vurus = s('g');
    veri.forEach((d, i) => {
      const r = s('rect', { class: 'g-vurus', x: plotX0 + bant * i, y: 0, width: bant, height: H });
      r.addEventListener('pointerenter', () => etkinlestir(i));
      r.addEventListener('pointermove', () => { if (etkin !== i) etkinlestir(i); });
      vurus.appendChild(r);
    });
    svg.appendChild(vurus);
    svg.addEventListener('pointerleave', birak);

    geometri = {
      bantlar, sutunlar,
      konum: (i) => ({ x: plotX0 + bant * i + bant / 2, y: yOl(veri[i].toplam) }),
    };
    if (eski) eski.replaceWith(svg); else kok.insertBefore(svg, ipucu);
    if (etkin >= 0) etkinlestir(etkin);
  }

  kok.addEventListener('keydown', (e) => {
    let i = etkin < 0 ? veri.length - 1 : etkin;
    if (e.key === 'ArrowRight') i = Math.min(veri.length - 1, i + (etkin < 0 ? 0 : 1));
    else if (e.key === 'ArrowLeft') i = Math.max(0, i - (etkin < 0 ? 0 : 1));
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = veri.length - 1;
    else if (e.key === 'Escape') { birak(); return; }
    else return;
    e.preventDefault();
    etkinlestir(i, { klavye: true });
  });
  kok.addEventListener('focus', () => { if (etkin < 0 && veri.length) etkinlestir(veri.length - 1, { klavye: true }); });
  kok.addEventListener('blur', birak);

  const kapat = duyarli(kok, ciz);
  return { kok, kapat };
}

/** Günlük yüklemelerin tablo görünümü (grafiğin erişilebilir ikizi) */
export function gunlukYuklemeTablosu(gunler) {
  const bugun = bugunGun();
  const satirlar = [...gunler].reverse().map((g) => {
    const tam = +g.tam || 0, kismi = +g.kismi || 0, bos = +g.bos || 0, taranmis = +g.taranmis || 0, hata = +g.hata || 0;
    const top = tam + kismi + bos + taranmis + hata;
    return h('tr', null,
      h('td', { class: 'mono', text: g.tarih === bugun ? 'Bugün' : gunKisa(g.tarih) }),
      ...[top, tam, kismi, bos, taranmis, hata].map((v) => h('td', { class: 'sayi-hucre', text: sayi(v) })),
      h('td', { class: 'sayi-hucre', text: top ? yuzde(tam / top) : '—' }));
  });
  return h('div', { class: 'tablo-gorunum' }, h('table', { class: 'tablo' },
    h('caption', { class: 'gizli', text: 'Günlük yüklemeler, okuma durumuna göre' }),
    h('thead', null, h('tr', null, ...['Gün', 'Toplam', 'Tam', 'Kısmi', 'Boş', 'Taranmış', 'Hata', 'Tam oranı'].map((b, i) => h('th', { class: i ? 'sag' : null, scope: 'col', text: b })))),
    h('tbody', null, satirlar)));
}

export function gunlukLejant() {
  return h('div', { class: 'lejant', 'aria-label': 'Lejant' },
    h('span', null, h('i', { class: 'g-tam' }), 'Tam'),
    h('span', { title: 'Kısmi, boş ve taranmış okumalar' }, h('i', { class: 'g-sorun' }), 'Sorunlu'),
    h('span', null, h('i', { class: 'g-hata' }), 'Hata'));
}

// Çubuk değerleri OKUMA sayısıdır; tıklayınca açılan liste arşivde kalan tekil belgelerdir.
// İkincisi değerin altında küçük yazılır ki tıklamadan önce ne açılacağı bilinsin.
const arsivMetni = (n) => (n > 0 ? `${sayi(n)} arşivde` : 'arşivde yok');

/**
 * Sıralı yatay çubuklar (HTML): ad · çubuk · değer. Tek seri tek renk; ilk `enCok`
 * satırdan sonrası "Diğer" satırında toplanır.
 * satirlar: [{ ad, deger, href?, title?, ikon?, arsiv? }]  (arsiv: arşivdeki tekil belge sayısı)
 */
export function siraliCubuklar({ satirlar, enCok = 8, sinif = '', bosMetin = 'Kayıt yok', toplamAdi = 'belge' }) {
  const sirali = [...satirlar].filter((r) => r.deger > 0).sort((a, b) => b.deger - a.deger);
  if (!sirali.length) return h('p', { class: 'bolum-bos', text: bosMetin });
  let gosterilen = sirali;
  if (sirali.length > enCok) {
    const kalan = sirali.slice(enCok - 1);
    gosterilen = [...sirali.slice(0, enCok - 1), { ad: `Diğer (${kalan.length} tür)`, deger: kalan.reduce((a, r) => a + r.deger, 0), title: kalan.map((r) => r.ad).join(', ') }];
    // "Diğer" tek bir listeye gitmez: arşiv sayısı ve bağlantı yok
  }
  const enBuyuk = Math.max(...gosterilen.map((r) => r.deger));
  const toplam = sirali.reduce((a, r) => a + r.deger, 0);
  const liste = h('div', { class: 'cubuklar', role: 'list' });
  for (const r of gosterilen) {
    const dolgu = h('div', { class: ['cubuk-dolgu', sinif] });
    dolgu.style.width = Math.max(1, (r.deger / enBuyuk) * 100) + '%';
    const arsivVar = Number.isFinite(r.arsiv);
    const etiket = `${r.ad}: ${sayi(r.deger)} ${toplamAdi} (${yuzde(r.deger / toplam)})${arsivVar ? `; ${r.arsiv > 0 ? `arşivde ${sayi(r.arsiv)} belge` : 'arşivde belge yok'}` : ''}`;
    const ic = [
      h('span', { class: 'cubuk-ad' }, r.ikon ? ikon(r.ikon) : null, h('span', { class: 'metin', text: r.ad })),
      h('span', { class: 'cubuk-ray', 'aria-hidden': 'true' }, dolgu),
      h('span', { class: 'cubuk-deger' }, sayi(r.deger), arsivVar ? h('small', { text: arsivMetni(r.arsiv) }) : null),
    ];
    const ozel = { class: 'cubuk-satir', role: 'listitem', title: r.title ? `${etiket}\n${r.title}` : etiket, 'aria-label': etiket };
    // Arşivde o türde belge kalmadıysa bağlantı boş bir listeye gitmesin
    const bagla = r.href && !(arsivVar && r.arsiv <= 0);
    liste.appendChild(bagla ? h('a', { ...ozel, href: r.href }, ...ic) : h('div', ozel, ...ic));
  }
  return liste;
}

/**
 * Durum dağılımı (ölçer listesi): her durum için ad + yüzde · çubuk (toplama oran) · adet.
 * Renk grafikle aynı: tam gri-mavi, kısmi/boş/taranmış amber (sorunlu), hata kırmızı.
 * arsivSayim verilirse ({ tam: 3, … }) adedin altında arşivdeki tekil belge sayısı yazar.
 */
export function durumOlcerleri({ sayimlar, durumlar, hrefFn, arsivSayim = null, birim = 'belge' }) {
  const toplam = durumlar.reduce((a, d) => a + (sayimlar[d.anahtar] || 0), 0);
  const liste = h('div', { class: 'cubuklar olcer-liste', role: 'list' });
  for (const d of durumlar) {
    const v = sayimlar[d.anahtar] || 0;
    const dolgu = h('div', { class: ['cubuk-dolgu', d.sinif] });
    dolgu.style.width = toplam ? Math.max(v ? 1 : 0, (v / toplam) * 100) + '%' : '0%';
    if (!v) dolgu.style.minWidth = '0';
    const oran = toplam ? yuzde(v / toplam, 0) : '—';
    const arsivN = arsivSayim ? Number(arsivSayim[d.anahtar]) || 0 : null;
    const etiket = `${d.ad}: ${sayi(v)} ${birim} (${toplam ? yuzde(v / toplam) : '%0'})${arsivN === null ? '' : `; ${arsivN > 0 ? `arşivde ${sayi(arsivN)} belge` : 'arşivde belge yok'}`}`;
    const ic = [
      h('span', { class: 'cubuk-ad' }, ikon(d.ikon), h('span', { class: 'metin', text: d.ad }),
        arsivN === null ? null : h('small', { class: 'oran', text: oran })),
      h('span', { class: 'cubuk-ray', 'aria-hidden': 'true' }, dolgu),
      h('span', { class: 'cubuk-deger' }, sayi(v), h('small', { text: arsivN === null ? oran : (v || arsivN ? arsivMetni(arsivN) : '—') })),
    ];
    const ozel = { class: 'cubuk-satir', role: 'listitem', 'aria-label': etiket, title: etiket };
    // Bağlantı arşivdeki listeye gider: sayım biliniyorsa arşivde o durumda belge varken bağlanır
    // (dönemde okuması olmasa da, daha önce yüklenip arşivde duran belge olabilir)
    const bagla = hrefFn && (arsivN === null ? v > 0 : arsivN > 0);
    liste.appendChild(bagla ? h('a', { ...ozel, href: hrefFn(d.anahtar) }, ...ic) : h('div', ozel, ...ic));
  }
  return { liste, toplam };
}

/**
 * KPI kutusu için kıvılcım çizgisi: kutunun altında tam genişlikte, bağlam gri, son
 * gün vurgulu nokta. SVG genişliğe esner (preserveAspectRatio none); çizgi kalınlığı
 * esnemez (non-scaling-stroke), nokta HTML olduğu için yuvarlak kalır.
 */
export function kivilcim(degerler, { boy = 30 } = {}) {
  const v = degerler.map((x) => (Number.isFinite(+x) ? +x : 0));
  if (v.length < 2) return null;
  const EN = 100;
  const enBuyuk = Math.max(...v, 1);
  const nokta = v.map((d, i) => [(i / (v.length - 1)) * EN, boy - 3 - (d / enBuyuk) * (boy - 8)]);
  const yol = nokta.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join('');
  const svg = s('svg', { class: 'kv-svg', viewBox: `0 0 ${EN} ${boy}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    s('path', { class: 'kv-alan', d: `${yol}L${EN},${boy}L0,${boy}Z` }),
    s('path', { class: 'kv-cizgi', d: yol }));
  const son = h('span', { class: 'kv-nokta', 'aria-hidden': 'true' });
  son.style.top = ((nokta[nokta.length - 1][1] / boy) * 100) + '%';
  return h('div', { class: 'kivilcim', 'aria-hidden': 'true' }, svg, son);
}

/**
 * Tek seri alan grafiği (trafik): 2 px çizgi + %12 yıkama, artı çizgisi en yakın güne
 * yapışır; ipucu o günün bütün değerlerini listeler.
 * noktalar: [{ tarih, deger, ek: [[ad, değer], ...] }]
 */
export function alanGrafigi(kap, { noktalar, ad = 'Ziyaret', yukseklik = 220 }) {
  const bugun = bugunGun();
  const kok = h('div', { class: 'grafik', tabindex: '0', role: 'group', 'aria-label': `${ad} grafiği. Ok tuşlarıyla günler arasında gezinin.` });
  const ipucu = h('div', { class: 'ipucu', 'aria-hidden': 'true' });
  const toplam = noktalar.reduce((a, n) => a + (+n.deger || 0), 0);
  kok.append(h('p', { class: 'gizli', text: `${noktalar.length} günde toplam ${sayi(toplam)} ${ad.toLocaleLowerCase('tr')}.` }), ipucu);
  kap.appendChild(kok);
  let etkin = -1, geo = null;

  function etkinlestir(i, klavye = false) {
    if (!geo || i < 0 || i >= noktalar.length) return;
    etkin = i;
    const n = noktalar[i];
    const { x, y } = geo.konum(i);
    geo.artici.setAttribute('x1', x); geo.artici.setAttribute('x2', x);
    geo.artici.removeAttribute('visibility');
    geo.isaret.setAttribute('cx', x); geo.isaret.setAttribute('cy', y);
    geo.isaret.removeAttribute('visibility');
    yerlestir(ipucu,
      h('div', { class: 'ip-baslik' }, h('span', { text: n.tarih === bugun ? 'Bugün' : gunUzun(n.tarih) })),
      h('div', { class: 'ip-satir' }, h('span', { class: 'anahtar-cizgi g-tek' }), h('span', { text: ad }), h('b', { text: sayi(n.deger) })),
      ...(n.ek || []).map(([eAd, eV]) => h('div', { class: 'ip-satir alt' }, h('span', { class: 'anahtar-cizgi bos' }), h('span', { text: eAd }), h('b', { text: sayi(eV) }))));
    ipucu.classList.add('gorunur');
    ipucuKonumla(ipucu, kok, x, y);
    if (klavye) duyur(`${n.tarih === bugun ? 'Bugün' : gunUzun(n.tarih)}: ${sayi(n.deger)} ${ad.toLocaleLowerCase('tr')}.`);
  }
  function birak() {
    etkin = -1;
    ipucu.classList.remove('gorunur');
    if (geo) { geo.artici.setAttribute('visibility', 'hidden'); geo.isaret.setAttribute('visibility', 'hidden'); }
  }

  function ciz(W) {
    const eski = kok.querySelector('svg');
    const v = noktalar.map((n) => +n.deger || 0);
    const { tavan, isaretler } = guzelOlcek(Math.max(0, ...v));
    const solPay = Math.max(22, String(kisaSayi(tavan)).length * 7 + 10);
    const sagPay = 40;
    const H = yukseklik, y0 = UST_PAY, y1 = H - EKSEN_X_Y, x0 = solPay, x1 = W - sagPay;
    const xOl = (i) => (noktalar.length > 1 ? x0 + (i / (noktalar.length - 1)) * (x1 - x0) : (x0 + x1) / 2);
    const yOl = (d) => y1 - (d / tavan) * (y1 - y0);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, 'aria-hidden': 'true' });
    const izgara = s('g', { class: 'g-izgara' });
    const yazilar = s('g');
    for (const t of isaretler) {
      const y = Math.round(yOl(t)) + 0.5;
      if (t > 0) izgara.appendChild(s('line', { x1: x0, x2: x1, y1: y, y2: y }));
      yazilar.appendChild(s('text', { class: 'g-yazi sag', x: x0 - 8, y: y + 4, text: kisaSayi(t) }));
    }
    svg.append(izgara, s('g', { class: 'g-eksen' }, s('line', { x1: x0, x2: x1, y1: y1 + 0.5, y2: y1 + 0.5 })), yazilar);
    const nokta = v.map((d, i) => [xOl(i), yOl(d)]);
    if (nokta.length) {
      const yol = nokta.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
      svg.appendChild(s('path', { class: 'g-alan', d: `${yol}L${nokta[nokta.length - 1][0].toFixed(1)},${y1}L${nokta[0][0].toFixed(1)},${y1}Z` }));
      svg.appendChild(s('path', { class: 'g-cizgi', d: yol }));
      const [sx, sy] = nokta[nokta.length - 1];
      svg.appendChild(s('circle', { class: 'g-nokta', cx: sx, cy: sy, r: 4 }));
      svg.appendChild(s('text', { class: 'g-son-etiket', x: sx + 8, y: sy + 4, text: sayi(v[v.length - 1]) }));
    }
    const etiketEn = 46;
    const adim = Math.max(1, Math.ceil(etiketEn / ((x1 - x0) / Math.max(1, noktalar.length - 1))));
    const xEt = s('g');
    for (let i = noktalar.length - 1; i >= 0; i -= adim) {
      xEt.appendChild(s('text', { class: 'g-yazi orta', x: Math.min(Math.max(xOl(i), x0 + 18), W - 22), y: H - 8, text: noktalar[i].tarih === bugun ? 'Bugün' : gunKisa(noktalar[i].tarih) }));
    }
    svg.appendChild(xEt);
    const artici = s('line', { class: 'g-artici', y1: y0 - 6, y2: y1, x1: 0, x2: 0, visibility: 'hidden' });
    const isaret = s('circle', { class: 'g-nokta', r: 4.5, cx: 0, cy: 0, visibility: 'hidden' });
    svg.append(artici, isaret);
    const vurus = s('rect', { class: 'g-vurus', x: 0, y: 0, width: W, height: H });
    vurus.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.round(((px - x0) / Math.max(1, x1 - x0)) * (noktalar.length - 1));
      etkinlestir(Math.max(0, Math.min(noktalar.length - 1, i)));
    });
    vurus.addEventListener('pointerleave', birak);
    svg.appendChild(vurus);
    geo = { artici, isaret, konum: (i) => ({ x: xOl(i), y: yOl(v[i]) }) };
    if (eski) eski.replaceWith(svg); else kok.insertBefore(svg, ipucu);
    if (etkin >= 0) etkinlestir(etkin);
  }

  kok.addEventListener('keydown', (e) => {
    let i = etkin < 0 ? noktalar.length - 1 : etkin;
    if (e.key === 'ArrowRight') i = Math.min(noktalar.length - 1, i + (etkin < 0 ? 0 : 1));
    else if (e.key === 'ArrowLeft') i = Math.max(0, i - (etkin < 0 ? 0 : 1));
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = noktalar.length - 1;
    else if (e.key === 'Escape') { birak(); return; }
    else return;
    e.preventDefault();
    etkinlestir(i, true);
  });
  kok.addEventListener('focus', () => { if (etkin < 0 && noktalar.length) etkinlestir(noktalar.length - 1, true); });
  kok.addEventListener('blur', birak);
  const kapat = duyarli(kok, ciz);
  return { kok, kapat };
}

/** Grafik kartının "Tablo" anahtarı: grafik ↔ tablo görünümü */
export function tabloAnahtari(grafikKap, tabloFn) {
  const d = h('button', { type: 'button', class: 'ikon-dugme kucuk', 'aria-pressed': 'false', 'aria-label': 'Tablo olarak göster', title: 'Tablo olarak göster' }, ikon('tablo'));
  let tablo = null;
  d.addEventListener('click', () => {
    const acik = d.getAttribute('aria-pressed') === 'true';
    d.setAttribute('aria-pressed', String(!acik));
    d.setAttribute('aria-label', acik ? 'Tablo olarak göster' : 'Grafik olarak göster');
    d.title = d.getAttribute('aria-label');
    d.replaceChildren(ikon(acik ? 'tablo' : 'grafik'));
    if (!acik) {
      tablo = tabloFn();
      [...grafikKap.children].forEach((c) => { c.hidden = true; });
      grafikKap.appendChild(tablo);
    } else {
      if (tablo) tablo.remove();
      tablo = null;
      [...grafikKap.children].forEach((c) => { c.hidden = false; });
    }
  });
  return d;
}

