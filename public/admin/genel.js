// Genel bakış: KPI'lar, günlük yüklemeler, durum/biçim/uyarı dağılımları, son sorunlu belgeler.
// Kaynak: GET /api/admin/ozet?gun=N (sözleşme §4). Dönem seçici (7/30/90 gün) bütün
// grafikleri birlikte süzer; yeniden yüklemede önceki çizim soluk tutulur (yerleşim zıplamaz).
//
// Grafiklerdeki sayılar OKUMA sayısıdır (aynı PDF her yüklemede bir kez daha sayılır, süresi
// dolan belgeler de sayılmış kalır). Çubuğa tıklayınca açılan liste ise ARŞİVDE kalan tekil
// belgelerdir; bu sayı (ozet.arsivSayim) her çubuğun altında ayrıca yazar.
import {
  h, ikon, yerlestir, sayi, yuzde, boyut, sure, goreli, tarihSaat, durumRozeti, bicimRozeti, bicimAdi,
  uyariAdi, DURUMLAR, bosDurum, hataDurumu, iskeletBlok, bicimAdlariniOgren, uyariAdlariniOgren, gecerliKimlik,
} from './ortak.js';
import * as API from './api.js';
import { gunlukYuklemeGrafigi, gunlukYuklemeTablosu, gunlukLejant, siraliCubuklar, durumOlcerleri, kivilcim, tabloAnahtari } from './grafik.js';

const DONEMLER = [7, 30, 90];
let D = null;   // { kok, baglam, gun, govde, secici, denetci }

export async function goster({ kok, sorgu, signal, baglam }) {
  const gun = DONEMLER.includes(+sorgu.get('gun')) ? +sorgu.get('gun') : 30;
  const govde = h('div', { class: 'yigin' });
  const secici = h('div', { class: 'bolum-secici', role: 'group', 'aria-label': 'Dönem' },
    ...DONEMLER.map((g) => h('button', {
      type: 'button', 'aria-pressed': String(g === gun), dataset: { gun: String(g) },
      on: { click: () => baglam.git(g === 30 ? '#/genel' : `#/genel?gun=${g}`) },
    }, `${g} gün`)));
  const yenile = h('button', { type: 'button', class: 'ikon-dugme cerceve', 'aria-label': 'Yenile', title: 'Yenile', on: { click: () => yukle(true) } }, ikon('refresh'));
  yerlestir(kok,
    h('div', { class: 'sayfa-bas' },
      h('div', null,
        h('h1', { text: 'Genel bakış', tabindex: '-1' }),
        h('p', { class: 'sayfa-alt', text: 'Okuma kalitesi, yüklemeler ve arşiv. Sorunlu okumaları buradan bulup belgeyi okuma çıktısıyla yan yana inceleyin.' })),
      h('div', { class: 'sayfa-eylem' }, secici, yenile)),
    govde);
  D = { kok, baglam, gun, govde, secici, denetci: null, signal };
  iskeletCiz();
  await yukle(false);
  return () => { if (D && D.denetci) D.denetci.abort(); D = null; };
}

export function guncelle(sorgu) {
  if (!D) return;
  const gun = DONEMLER.includes(+sorgu.get('gun')) ? +sorgu.get('gun') : 30;
  if (gun === D.gun) return;
  D.gun = gun;
  D.secici.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.gun === gun)));
  yukle(true);
}

function iskeletCiz() {
  const kpi = h('div', { class: 'kpi-izgara', 'aria-hidden': 'true' },
    ...Array.from({ length: 5 }, (_, i) => h('div', { class: ['kpi', i === 0 && 'hero'] }, iskeletBlok(92))));
  yerlestir(D.govde,
    h('p', { class: 'gizli', role: 'status', text: 'Genel bakış yükleniyor…' }),
    kpi,
    h('div', { class: 'izgara izgara-2-1' },
      h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(260))),
      h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(260)))),
    h('div', { class: 'izgara izgara-2' },
      h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(200))),
      h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(200)))));
}

async function yukle(tazele) {
  if (!D) return;
  if (D.denetci) D.denetci.abort();
  const denetci = new AbortController();
  D.denetci = denetci;
  const yerel = D;
  if (tazele) yerel.govde.classList.add('yenileniyor');
  let veri;
  try {
    veri = await API.ozet(yerel.gun, denetci.signal);
  } catch (e) {
    if (e.name === 'AbortError' || yerel !== D) return;
    yerel.govde.classList.remove('yenileniyor');
    yerlestir(yerel.govde, h('div', { class: 'kart' }, hataDurumu(e, () => { iskeletCiz(); yukle(false); })));
    return;
  }
  if (yerel !== D || denetci.signal.aborted) return;
  yerel.govde.classList.remove('yenileniyor');
  ciz(veri || {});
  if (tazele) D.baglam.oturumYenile();
}

function ciz(v) {
  const kpi = v.kpi || {};
  const gunler = Array.isArray(v.gunluk) ? v.gunluk : [];
  bicimAdlariniOgren(v.bicimler);
  uyariAdlariniOgren(v.uyarilar);
  if (v.arsiv) D.baglam.arsivGuncelle(v.arsiv);
  const arsiv = v.arsiv || D.baglam.arsiv;

  // Dönem toplamları (grafiklerle aynı dilim; KPI'ların sabit pencereleri ayrı yazılır)
  const sayim = { tam: 0, kismi: 0, bos: 0, taranmis: 0, hata: 0 };
  for (const g of gunler) for (const k of Object.keys(sayim)) sayim[k] += +g[k] || 0;
  const donemToplam = Object.values(sayim).reduce((a, b) => a + b, 0);

  const parcalar = [];
  if (arsiv && arsiv.acik === false) {
    parcalar.push(h('div', { class: 'uyari-bant', role: 'status' }, ikon('warn'),
      h('div', null, h('b', { text: 'Arşiv kapalı: yeni PDF’ler saklanmıyor.' }),
        h('span', { class: 'alt', text: arsiv.neden ? String(arsiv.neden) : 'PDF_ARSIV_ANAHTARI tanımlı değil ya da geçersiz.' })),
      h('a', { class: 'dugme kucuk', href: '#/ayarlar' }, 'Ayrıntı')));
  } else if (arsiv && arsiv.cozulemeyen > 0) {
    parcalar.push(h('div', { class: 'uyari-bant', role: 'status' }, ikon('warn'),
      h('div', null, h('b', { text: cozulemeyenBaslik(arsiv) }),
        h('span', { class: 'alt', text: 'Bu kayıtların PDF’i ve okuma çıktısı açılamıyor; PDF_ARSIV_ANAHTARI değişmiş ya da dosyalar bozulmuş olabilir.' })),
      h('a', { class: 'dugme kucuk', href: '#/ayarlar' }, 'Ayrıntı')));
  }

  // --- KPI'lar
  const pdfKiv = kivilcim(gunler.map((g) => +g.pdf || ((+g.tam || 0) + (+g.kismi || 0) + (+g.bos || 0) + (+g.taranmis || 0) + (+g.hata || 0))));
  const kpiKutu = ({ etiket, ikonAdi, deger, ek, alt, hero, href, kiv, bos }) => {
    const ic = [
      h('div', { class: 'kpi-etiket' }, ikon(ikonAdi), h('span', { class: 'etiket', text: etiket, title: etiket })),
      h('div', { class: 'kpi-deger' }, deger, ek ? h('small', { text: ek }) : null),
      alt ? h('div', { class: 'kpi-alt' }, alt) : null,
      kiv || null,
    ];
    const sinif = ['kpi', hero && 'hero', bos && 'kpi-bos'];
    return href ? h('a', { class: [...sinif, 'kpi-bag'], href }, ...ic) : h('div', { class: sinif }, ...ic);
  };
  const tamOrani = kpi.tamOrani;
  parcalar.push(h('div', { class: 'kpi-izgara' },
    kpiKutu({
      hero: true, etiket: `Son ${D.gun} gün`, ikonAdi: 'belgeler', deger: sayi(kpi.donemPdf ?? (D.gun === 30 ? kpi.ay : donemToplam) ?? 0), ek: 'PDF',
      alt: [h('span', null, 'Bugün ', h('b', { text: sayi(kpi.bugun ?? 0) })), ' · ', h('span', null, 'son 7 gün ', h('b', { text: sayi(kpi.hafta ?? 0) }))],
      kiv: pdfKiv,
    }),
    kpiKutu({
      etiket: 'Tam okuma', ikonAdi: 'check', deger: yuzde(tamOrani), bos: tamOrani == null, href: '#/belgeler?durum=sorunlu',
      alt: donemToplam ? [`Son ${D.gun} gün · `, h('b', { text: sayi(kpi.sorunlu ?? (donemToplam - sayim.tam)) }), ' sorunlu'] : `Son ${D.gun} günde okuma yok`,
    }),
    kpiKutu({ etiket: 'Ortalama süre', ikonAdi: 'saat', deger: sure(kpi.ortSureMs), bos: !(kpi.ortSureMs > 0), alt: `Son ${D.gun} gün, belge başına` }),
    kpiKutu({
      etiket: 'Arşiv', ikonAdi: 'arsiv', deger: sayi(kpi.arsivAdet ?? (arsiv ? arsiv.adet : 0) ?? 0), ek: 'belge', href: '#/belgeler',
      alt: `${boyut(kpi.arsivBayt ?? (arsiv ? arsiv.toplamBayt : 0))}${arsiv && arsiv.saklamaGun ? ` · ${arsiv.saklamaGun} gün saklama` : ''}`,
    }),
    kpiKutu({ etiket: 'Hata bildirimi', ikonAdi: 'flag', deger: sayi(kpi.geriBildirim ?? 0), href: '#/geri-bildirim', alt: `Son ${D.gun} gün, kullanıcılardan` }),
  ));

  // --- Günlük yüklemeler + durum dağılımı
  const arsivSayim = v.arsivSayim && typeof v.arsivSayim === 'object' ? v.arsivSayim : null;
  const grafikKap = h('div', { class: 'grafik-kap' });
  const grafikKart = h('section', { class: 'kart', 'aria-labelledby': 'gyBaslik' },
    h('div', { class: 'kart-bas' },
      h('div', null, h('h2', { class: 'kart-baslik', id: 'gyBaslik', text: 'Günlük yüklemeler' }),
        h('p', { class: 'kart-alt', text: `Son ${D.gun} gün, okuma durumuna göre` })),
      h('div', { class: 'kart-eylem' }, gunlukLejant(), tabloAnahtari(grafikKap, () => gunlukYuklemeTablosu(gunler)))),
    h('div', { class: 'kart-govde' }, grafikKap));
  const olcer = durumOlcerleri({
    sayimlar: sayim,
    durumlar: [
      { anahtar: 'tam', ad: DURUMLAR.tam.ad, ikon: DURUMLAR.tam.ikon, sinif: 'g-tam' },
      { anahtar: 'kismi', ad: DURUMLAR.kismi.ad, ikon: DURUMLAR.kismi.ikon, sinif: 'g-sorun' },
      { anahtar: 'bos', ad: DURUMLAR.bos.ad, ikon: DURUMLAR.bos.ikon, sinif: 'g-sorun' },
      { anahtar: 'taranmis', ad: DURUMLAR.taranmis.ad, ikon: DURUMLAR.taranmis.ikon, sinif: 'g-sorun' },
      { anahtar: 'hata', ad: DURUMLAR.hata.ad, ikon: DURUMLAR.hata.ikon, sinif: 'g-hata' },
    ],
    hrefFn: (d) => `#/belgeler?durum=${d}`,
    arsivSayim: arsivSayim ? arsivSayim.durum || {} : null,
    birim: 'okuma',
  });
  const durumKart = h('section', { class: 'kart', 'aria-labelledby': 'odBaslik' },
    h('div', { class: 'kart-bas' },
      h('div', null, h('h2', { class: 'kart-baslik', id: 'odBaslik', text: 'Okuma durumu' }),
        h('p', { class: 'kart-alt', text: `Son ${D.gun} gündeki okumalar; altta arşivdeki belge sayısı` }))),
    h('div', { class: 'kart-govde' },
      h('div', { class: 'durum-toplam' }, h('b', { text: sayi(olcer.toplam) }), h('span', { text: 'okuma' }),
        kpi.ocr ? h('span', { class: 'rozet d-taranmis', title: 'Taranmış sayfası OCR ile okunan belge' }, ikon('tarama'), `${sayi(kpi.ocr)} OCR`) : null),
      olcer.liste));
  parcalar.push(h('div', { class: 'izgara izgara-2-1' }, grafikKart, durumKart));

  // --- Biçim ve uyarı dağılımı
  const arsivde = (tur, anahtar) => (arsivSayim && arsivSayim[tur] ? Number(arsivSayim[tur][anahtar]) || 0 : undefined);
  const bicimler = (Array.isArray(v.bicimler) ? v.bicimler : []).map((b) => ({
    ad: b.ad || bicimAdi(b.bicim), deger: +b.adet || 0, href: `#/belgeler?bicim=${encodeURIComponent(b.bicim)}`, title: b.bicim,
    arsiv: arsivde('bicim', b.bicim),
  }));
  const uyarilar = (Array.isArray(v.uyarilar) ? v.uyarilar : []).map((u) => ({
    ad: u.ad || uyariAdi(u.kod), deger: +u.adet || 0, href: `#/belgeler?kod=${encodeURIComponent(u.kod)}`, title: `Kod: ${u.kod}`,
    arsiv: arsivde('kod', u.kod),
  }));
  parcalar.push(h('div', { class: 'izgara izgara-2' },
    h('section', { class: 'kart', 'aria-labelledby': 'bcBaslik' },
      h('div', { class: 'kart-bas' }, h('div', null, h('h2', { class: 'kart-baslik', id: 'bcBaslik', text: 'Belge biçimleri' }),
        h('p', { class: 'kart-alt', text: `Son ${D.gun} gündeki okuma sayısı (aynı PDF her yüklemede sayılır). Tıklayınca arşivde kalan belgeler açılır; sayıları altta.` }))),
      h('div', { class: 'kart-govde' }, siraliCubuklar({ satirlar: bicimler, toplamAdi: 'okuma', bosMetin: 'Henüz okunan belge yok.' }))),
    h('section', { class: 'kart', 'aria-labelledby': 'uyBaslik' },
      h('div', { class: 'kart-bas' }, h('div', null, h('h2', { class: 'kart-baslik', id: 'uyBaslik', text: 'En sık uyarılar' }),
        h('p', { class: 'kart-alt', text: `Son ${D.gun} gündeki okumalarda kaç kez görüldüğü. Tıklayınca o uyarıyı taşıyan, arşivde kalan belgeler açılır.` }))),
      h('div', { class: 'kart-govde' }, siraliCubuklar({ satirlar: uyarilar, toplamAdi: 'kez', bosMetin: donemToplam ? 'Uyarı yok: bu dönemdeki okumaların hepsi temiz.' : 'Henüz okuma yok.' })))));

  // --- Son sorunlu belgeler
  parcalar.push(sorunluKart(Array.isArray(v.sonSorunlular) ? v.sonSorunlular : [], !(arsiv && arsiv.adet > 0)));

  yerlestir(D.govde, ...parcalar);
  if (gunler.length) gunlukYuklemeGrafigi(grafikKap, { gunler, yukseklik: 262 });
  else grafikKap.appendChild(bosDurum({ ikon: 'grafik', baslik: 'Bu dönemde okuma yok', aciklama: 'Ana sayfadan PDF yüklendikçe günlük okuma sayıları burada görünür.', kucuk: true, baslikEtiketi: 'h3' }));
}

function cozulemeyenBaslik(a) {
  const n = Number(a.cozulemeyen) || 0;
  return n >= (Number(a.adet) || 0)
    ? `Arşivdeki ${sayi(n)} kaydın hiçbiri bu anahtarla çözülemiyor.`
    : `${sayi(n)} kayıt bu anahtarla çözülemiyor.`;
}

function sorunluKart(liste, arsivBos) {
  const kart = h('section', { class: 'kart', 'aria-labelledby': 'ssBaslik' },
    h('div', { class: 'kart-bas cizgili' },
      h('div', null, h('h2', { class: 'kart-baslik', id: 'ssBaslik', text: 'Son sorunlu belgeler' }),
        h('p', { class: 'kart-alt', text: 'Tam okunamayan son belgeler; açıp PDF ile yan yana inceleyin' })),
      h('div', { class: 'kart-eylem' }, h('a', { class: 'dugme kucuk', href: '#/belgeler?durum=sorunlu' }, 'Bütün sorunlu belgeler', ikon('sag')))));
  if (!liste.length) {
    kart.appendChild(arsivBos
      ? bosDurum({ ikon: 'arsiv', baslik: 'Arşivde belge yok', aciklama: 'PDF’ler yüklendikçe tam okunamayanlar burada listelenir.', kucuk: true, baslikEtiketi: 'h3' })
      : bosDurum({ ikon: 'check', baslik: 'Sorunlu belge yok', aciklama: 'Arşivdeki belgelerin hepsi tam okundu.', kucuk: true, baslikEtiketi: 'h3' }));
    return kart;
  }
  const govde = h('tbody');
  for (const k of liste.slice(0, 10)) {
    const id = gecerliKimlik(k.id) ? k.id : null;
    const href = id ? `#/belge/${id}` : null;
    const kodlar = Array.isArray(k.uyariKodlari) ? k.uyariKodlari : [];
    const tr = h('tr', { class: href ? 'tiklanir' : null },
      h('td', { class: 'h-belge' }, h('div', { class: 'belge-ad' },
        href ? h('a', { href, text: k.dosyaAdi || `Adı çözülemedi (${id})`, title: k.dosyaAdi || '' }) : h('span', { text: k.dosyaAdi || '—' }),
        h('span', { class: 'alt', text: [k.sayfaSayisi ? `${k.sayfaSayisi} sayfa` : null, k.kayitSayisi > 1 ? `${k.kayitSayisi} kayıt` : null].filter(Boolean).join(' · ') || ' ' }))),
      h('td', { class: 'dar h-durum' }, durumRozeti(k.durum)),
      h('td', { class: 'dar h-bicim' }, bicimRozeti(k.bicim, k.bicimAdi)),
      h('td', { class: ['h-uyari', !kodlar.length && 'bos'] }, kodlar.length
        ? h('div', { class: 'uyari-ozet', title: kodlar.map(uyariAdi).join('\n') }, ikon('warn'), h('span', { class: 'metin', text: uyariAdi(kodlar[0]) }),
          kodlar.length > 1 ? h('span', { class: 'rozet-sayi', text: `+${kodlar.length - 1}` }) : null)
        : h('span', { class: 'soluk', text: '—' })),
      h('td', { class: 'dar zaman h-zaman', title: tarihSaat(k.sonYukleme || k.t) }, goreli(k.sonYukleme || k.t)));
    if (href) tr.addEventListener('click', (e) => { if (!e.target.closest('a, button')) location.hash = href; });
    govde.appendChild(tr);
  }
  kart.appendChild(h('div', { class: 'tablo-kap' }, h('table', { class: 'tablo liste-tablo sorun-listesi' },
    h('thead', null, h('tr', null, ...[['Belge', 'h-belge'], ['Durum', 'h-durum'], ['Biçim', 'h-bicim'], ['Uyarı', 'h-uyari'], ['Zaman', 'h-zaman']].map(([b, c]) => h('th', { scope: 'col', class: c, text: b })))),
    govde)));
  return kart;
}
