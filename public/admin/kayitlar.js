// Kayıt görünümleri: geri bildirim notları, site trafiği (eski /stats'ın JSON karşılığı) ve
// yönetici denetim kaydı. Üçü de sayfalıdır; sayfa adres çubuğundadır.
//   GET /api/admin/geri-bildirimler?sayfa=   → { toplam, sayfa, boyut, tumu, bolumler, kayitlar: [{ t, bolum, not, bicim, arsivId?, arsivVar?, arsivVardi? }] }
//   GET /api/admin/trafik?gun=&zsayfa=&esayfa= → { ozet, gunluk, ziyaretciler, erisim: { kayitlar: [{ …, belgeler?: [{ id, kimlik, var, dosyaAdi }] }] } }
//   GET /api/admin/denetim?sayfa=&olay=       → { toplam, sayfa, boyut, kayitlar: [{ t, olay, id?, ip }] }
//
// Tablolar kabı daralınca (≤ 720 px; telefon ya da kenar çubuğu açık dar pencere) etiket–değer
// kartlarına döner (admin.css .kart-kap/.kart-tablo): her hücre başlığını data-etiket'ten alır,
// içeriği tek bir kapta durur (kart ızgarası bozulmasın).
import {
  h, ikon, yerlestir, sayi, goreli, tarihSaat, tarihUzun, bicimAdi, GERI_BILDIRIM_BOLUMLERI, DENETIM_OLAYLARI,
  bosDurum, hataDurumu, iskeletSatirlar, iskeletBlok, sayfalama, gecerliKimlik, secimKutusu, duyur,
} from './ortak.js';
import * as API from './api.js';
import { alanGrafigi, tabloAnahtari } from './grafik.js';

const sayfaOku = (p, ad = 'sayfa') => Math.max(1, parseInt(p.get(ad), 10) || 1);

function sayfaBasi(baslik, alt, ...eylem) {
  return h('div', { class: 'sayfa-bas' },
    h('div', null, h('h1', { text: baslik, tabindex: '-1' }), alt ? h('p', { class: 'sayfa-alt', text: alt }) : null),
    eylem.length ? h('div', { class: 'sayfa-eylem' }, ...eylem) : null);
}

// Satırın her hücresine sütun başlığını (dar ekran kartının etiketi) yazar ve içeriğini tek kapta toplar
function kartHucreleri(tr, basliklar) {
  [...tr.children].forEach((td, i) => {
    td.dataset.etiket = (basliklar[i] && basliklar[i][0]) || '';
    const kap = h('div', { class: 'hd' });
    kap.append(...td.childNodes);
    td.appendChild(kap);
  });
  return tr;
}

function tabloKart({ basliklar, satirlar, caption, alt, bos, sinif }) {
  if (!satirlar.length) return bos;
  return [h('div', { class: 'tablo-kap kart-kap' }, h('table', { class: ['tablo', 'kart-tablo', sinif] },
    h('caption', { class: 'gizli', text: caption }),
    h('thead', null, h('tr', null, ...basliklar.map(([b, sinifB]) => h('th', { scope: 'col', class: sinifB || null, text: b })))),
    h('tbody', null, satirlar.map((tr) => kartHucreleri(tr, basliklar))))), alt || null];
}

function altBilgi({ toplam, sayfa, boyut, git, birim, etiket }) {
  const ilk = (sayfa - 1) * boyut + 1;
  const son = Math.min(toplam, sayfa * boyut);
  return h('div', { class: 'tablo-alt' },
    h('span', null, toplam ? h('span', { class: 'mono', text: `${sayi(ilk)}–${sayi(son)}` }) : '0', ` / ${sayi(toplam)} ${birim}`),
    sayfalama({ toplam, sayfa, boyut, git, etiket }));
}

const zamanHucre = (t) => h('td', { class: 'dar zaman', title: tarihSaat(t) }, goreli(t), h('small', { text: tarihSaat(t) }));

// ===========================================================================
// Geri bildirim
// ===========================================================================
export async function geriBildirimGoster({ kok, sorgu, signal, baglam }) {
  const sayfa = sayfaOku(sorgu);
  const kart = h('section', { class: 'kart', 'aria-label': 'Geri bildirim notları' },
    h('table', { class: 'tablo' }, iskeletSatirlar(6, 5)));
  const ozet = h('div', { hidden: true });
  yerlestir(kok,
    sayfaBasi('Geri bildirim', 'Kullanıcıların “Hatalı okuma bildir” ile gönderdiği notlar. Belgesi arşivdeyse not belgeye bağlanır; açıp PDF ile karşılaştırın.'),
    ozet, kart);
  let v;
  try { v = await API.geriBildirimler(sayfa, signal); } catch (e) {
    if (e.name === 'AbortError') return null;
    yerlestir(kart, hataDurumu(e, () => baglam.git(location.hash)));
    return null;
  }
  v = v || {};
  const bolumler = v.bolumler || {};
  const toplamBolum = Object.values(bolumler).reduce((a, b) => a + (+b || 0), 0);
  if (toplamBolum) {
    ozet.hidden = false;
    yerlestir(ozet, h('div', { class: 'kpi-izgara' },
      h('div', { class: 'kpi hero' }, h('div', { class: 'kpi-etiket' }, ikon('flag'), h('span', { class: 'etiket', text: 'Toplam' })),
        h('div', { class: 'kpi-deger', text: sayi(v.tumu ?? v.toplam ?? 0) }),
        h('div', { class: 'kpi-alt', text: `son ${sayi(v.toplam || 0)} not listede` })),
      ...Object.entries(GERI_BILDIRIM_BOLUMLERI).map(([k, ad]) => h('div', { class: 'kpi' },
        h('div', { class: 'kpi-etiket' }, h('span', { class: 'etiket', text: ad })),
        h('div', { class: 'kpi-deger', text: sayi(bolumler[k] || 0) }),
        h('div', { class: 'kpi-alt', text: toplamBolum ? `%${Math.round(((bolumler[k] || 0) / toplamBolum) * 100)}` : '' })))));
    ozet.lastChild.classList.add('kpi-sik');
  }
  const kayitlar = Array.isArray(v.kayitlar) ? v.kayitlar : [];
  const satirlar = kayitlar.map((n) => {
    const id = gecerliKimlik(n.arsivId) ? n.arsivId : null;
    let belge;
    if (id && n.arsivVar !== false) belge = h('a', { class: 'dugme kucuk', href: `#/belge/${id}` }, ikon('file'), 'Belgeyi aç');
    // "Silinmiş" yalnız bildirim geldiğinde belge arşivdeyse doğrudur. Uç herkese açık olduğundan
    // kimlik uydurma da olabilir; bilinmiyorsa (eski bildirim) nötr ifade
    else if (id && n.arsivVardi === true) belge = h('span', { class: 'soluk', title: 'Bildirim geldiğinde belge arşivdeydi; sonra silindi ya da saklama süresi doldu.', text: 'Arşivden silinmiş' });
    else if (id) belge = h('span', { class: 'soluk', title: 'Bu kimlikte belge arşivde yok: hiç arşivlenmemiş, silinmiş ya da saklama süresi dolmuş olabilir.', text: 'Arşivde yok' });
    else belge = h('span', { class: 'soluk', text: '—' });
    return h('tr', null,
      zamanHucre(n.t),
      h('td', { class: 'dar' }, h('span', { class: 'rozet yalin', text: GERI_BILDIRIM_BOLUMLERI[n.bolum] || n.bolum || '—' })),
      h('td', { class: 'not-hucre' }, n.not ? n.not : h('span', { class: 'soluk', text: '(not yazılmamış)' })),
      h('td', { class: 'dar', title: n.bicim || '' }, n.bicim ? bicimAdi(n.bicim, true) : h('span', { class: 'soluk', text: '—' })),
      h('td', { class: 'dar' }, belge));
  });
  const git = (p) => baglam.git(p > 1 ? `#/geri-bildirim?sayfa=${p}` : '#/geri-bildirim');
  yerlestir(kart, ...[tabloKart({
    caption: 'Geri bildirim notları',
    basliklar: [['Zaman'], ['Bölüm'], ['Not'], ['Biçim'], ['Belge']],
    sinif: 'not-tablo',
    satirlar,
    alt: altBilgi({ toplam: +v.toplam || 0, sayfa: +v.sayfa || sayfa, boyut: +v.boyut || 50, git, birim: 'not', etiket: 'Not sayfaları' }),
    bos: bosDurum({ ikon: 'mesaj', baslik: 'Henüz geri bildirim yok', aciklama: 'Kullanıcılar ana sayfadaki “Hatalı okuma bildir” düğmesiyle not gönderdikçe burada listelenir.' }),
  })].flat());
  return null;
}

// ===========================================================================
// Trafik
// ===========================================================================
const TRAFIK_DONEM = [7, 30, 90];
const ERISIM_TIP = { ziyaret: ['Ziyaret', 'eye'], pdf: ['PDF işleme', 'file'], bot: ['Bot / izleme', 'warn'], 'geri-bildirim': ['Geri bildirim', 'flag'] };

export async function trafikGoster({ kok, sorgu, signal, baglam }) {
  const gun = TRAFIK_DONEM.includes(+sorgu.get('gun')) ? +sorgu.get('gun') : 30;
  const zsayfa = sayfaOku(sorgu, 'zsayfa');
  const esayfa = sayfaOku(sorgu, 'esayfa');
  const adres = (deg) => {
    const p = new URLSearchParams({ gun: String(gun), zsayfa: String(zsayfa), esayfa: String(esayfa), ...deg });
    if (p.get('gun') === '30') p.delete('gun');
    if (p.get('zsayfa') === '1') p.delete('zsayfa');
    if (p.get('esayfa') === '1') p.delete('esayfa');
    const q = p.toString();
    return '#/trafik' + (q ? '?' + q : '');
  };
  const secici = h('div', { class: 'bolum-secici', role: 'group', 'aria-label': 'Dönem' },
    ...TRAFIK_DONEM.map((g) => h('button', { type: 'button', 'aria-pressed': String(g === gun), on: { click: () => baglam.git(adres({ gun: String(g), zsayfa: '1', esayfa: '1' })) } }, `${g} gün`)));
  const govde = h('div', { class: 'yigin' },
    h('div', { class: 'kpi-izgara', 'aria-hidden': 'true' }, ...Array.from({ length: 4 }, () => h('div', { class: 'kpi' }, iskeletBlok(90)))),
    h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(240))));
  yerlestir(kok,
    sayfaBasi('Trafik', 'Ziyaret ve PDF işleme sayaçları, IP bazında ziyaretçiler ve KVKK/5651 erişim kayıtları. IP adresleri yalnızca bu panelde görünür; kayıtlar 180 gün tutulur.', secici),
    govde);
  let v;
  try { v = await API.trafik({ gun, zsayfa, esayfa }, signal); } catch (e) {
    if (e.name === 'AbortError') return null;
    yerlestir(govde, h('div', { class: 'kart' }, hataDurumu(e, () => baglam.git(location.hash))));
    return null;
  }
  v = v || {};
  const o = v.ozet || {};
  const kpi = (etiket, ikonAdi, deger, alt, hero) => h('div', { class: ['kpi', hero && 'hero'] },
    h('div', { class: 'kpi-etiket' }, ikon(ikonAdi), h('span', { class: 'etiket', text: etiket })),
    h('div', { class: 'kpi-deger', text: sayi(deger ?? 0) }), alt ? h('div', { class: 'kpi-alt' }, alt) : null);

  const gunluk = Array.isArray(v.gunluk) ? v.gunluk : [];
  const grafikKap = h('div');
  const tabloFn = () => h('div', { class: 'tablo-gorunum' }, h('table', { class: 'tablo' },
    h('caption', { class: 'gizli', text: 'Günlük ziyaret' }),
    h('thead', null, h('tr', null, ...['Gün', 'Ziyaret', 'Tekil', 'PDF'].map((b, i) => h('th', { scope: 'col', class: i ? 'sag' : null, text: b })))),
    h('tbody', null, [...gunluk].reverse().map((d) => h('tr', null, h('td', { class: 'mono', text: d.tarih }),
      ...[d.ziyaret, d.tekil, d.pdf].map((x) => h('td', { class: 'sayi-hucre', text: sayi(x || 0) })))))));

  const ziyaretci = v.ziyaretciler || {};
  const zSatir = (Array.isArray(ziyaretci.kayitlar) ? ziyaretci.kayitlar : []).map((z) => h('tr', null,
    h('td', { class: 'mono', text: z.ip || '—' }),
    h('td', { class: 'sayi-hucre', text: sayi(z.adet || 0) }),
    h('td', { class: 'dar zaman', title: tarihSaat(z.ilk) }, tarihSaat(z.ilk)),
    h('td', { class: 'dar zaman', title: tarihSaat(z.son) }, goreli(z.son), h('small', { text: tarihSaat(z.son) })),
    h('td', { text: z.tarayici || '—' })));
  const erisim = v.erisim || {};
  const eSatir = (Array.isArray(erisim.kayitlar) ? erisim.kayitlar : []).map((k) => {
    const [ad, ik] = ERISIM_TIP[k.tip] || [k.tip || '—', 'bilgi'];
    return h('tr', null,
      zamanHucre(k.t),
      h('td', { class: 'mono', text: k.ip || '—' }),
      h('td', null, h('span', { class: 'rozet yalin' }, ikon(ik), k.tip === 'pdf' && k.adet ? `${ad} (${k.adet})` : ad), erisimBelgeleri(k)),
      h('td', { text: k.tarayici || '—' }));
  });

  yerlestir(govde,
    h('div', { class: 'kpi-izgara' },
      kpi(`Son ${gun} gün`, 'eye', o.donemZiyaret, [h('span', null, 'Bugün ', h('b', { text: sayi(o.bugunZiyaret || 0) })), ' · ', h('span', null, 'tekil ', h('b', { text: sayi(o.bugunTekil || 0) }))], true),
      kpi('Tekil ziyaretçi', 'kullanici', o.tekilZiyaretci, [h('b', { text: sayi(o.tekrarEden || 0) }), ' tekrar eden']),
      kpi('İşlenen PDF', 'file', o.islenenPdf, [`Son ${gun} günde `, h('b', { text: sayi(o.donemPdf || 0) })]),
      kpi('Toplam ziyaret', 'trafik', o.toplamZiyaret, o.ilkKayit ? ['İlk kayıt ', h('b', { text: tarihUzun(o.ilkKayit) })] : null),
      kpi('Bot / izleme', 'warn', o.bot, 'Ziyarete sayılmayan istek')),
    h('section', { class: 'kart', 'aria-labelledby': 'tzBaslik' },
      h('div', { class: 'kart-bas' },
        h('div', null, h('h2', { class: 'kart-baslik', id: 'tzBaslik', text: 'Günlük ziyaret' }), h('p', { class: 'kart-alt', text: `Son ${gun} gün; üzerine gelince tekil ziyaretçi ve PDF sayısı` })),
        h('div', { class: 'kart-eylem' }, tabloAnahtari(grafikKap, tabloFn))),
      h('div', { class: 'kart-govde' }, grafikKap)),
    h('section', { class: 'kart', 'aria-labelledby': 'tvBaslik' },
      h('div', { class: 'kart-bas cizgili' }, h('div', null, h('h2', { class: 'kart-baslik', id: 'tvBaslik', text: 'Ziyaretçiler' }),
        h('p', { class: 'kart-alt', text: 'IP bazında, son ziyarete göre' }))),
      ...[tabloKart({
        caption: 'Ziyaretçiler', basliklar: [['IP adresi'], ['Ziyaret', 'sag'], ['İlk giriş'], ['Son giriş'], ['Tarayıcı / cihaz']], satirlar: zSatir,
        alt: altBilgi({ toplam: +ziyaretci.toplam || 0, sayfa: +ziyaretci.sayfa || 1, boyut: +ziyaretci.boyut || 50, git: (p) => baglam.git(adres({ zsayfa: String(p) })), birim: 'IP', etiket: 'Ziyaretçi sayfaları' }),
        bos: bosDurum({ ikon: 'kullanici', kucuk: true, baslik: 'Ziyaretçi kaydı yok', baslikEtiketi: 'h3' }),
      })].flat()),
    h('section', { class: 'kart', 'aria-labelledby': 'teBaslik' },
      h('div', { class: 'kart-bas cizgili' }, h('div', null, h('h2', { class: 'kart-baslik', id: 'teBaslik', text: 'Erişim kayıtları' }),
        h('p', { class: 'kart-alt', text: 'KVKK / 5651 kapsamında, 180 gün tutulur; en yeni başta. Dosya adı kayda yazılmaz: belge arşivdeyse adı ve bağlantısı buradan açılır.' }))),
      ...[tabloKart({
        caption: 'Erişim kayıtları', basliklar: [['Zaman'], ['IP adresi'], ['İşlem'], ['Tarayıcı / cihaz']], satirlar: eSatir,
        alt: altBilgi({ toplam: +erisim.toplam || 0, sayfa: +erisim.sayfa || 1, boyut: +erisim.boyut || 50, git: (p) => baglam.git(adres({ esayfa: String(p) })), birim: 'kayıt', etiket: 'Erişim kaydı sayfaları' }),
        bos: bosDurum({ ikon: 'trafik', kucuk: true, baslik: 'Erişim kaydı yok', baslikEtiketi: 'h3' }),
      })].flat()));
  if (gunluk.length) alanGrafigi(grafikKap, { noktalar: gunluk.map((d) => ({ tarih: d.tarih, deger: d.ziyaret || 0, ek: [['Tekil ziyaretçi', d.tekil || 0], ['İşlenen PDF', d.pdf || 0]] })), ad: 'Ziyaret' });
  else grafikKap.appendChild(bosDurum({ ikon: 'grafik', kucuk: true, baslik: 'Bu dönemde ziyaret yok', baslikEtiketi: 'h3' }));
  return null;
}

// Erişim kaydındaki PDF işlemenin belgeleri. Kayıtta dosya adı tutulmaz (gizlilik sözü), yalnız
// arşiv kimliği: ad, belge arşivdeyken sunucuda şifreli arşivden çözülür ve belgeye bağlanır.
function erisimBelgeleri(k) {
  const belgeler = (Array.isArray(k.belgeler) ? k.belgeler : []).filter((b) => b && gecerliKimlik(b.id));
  if (belgeler.length) {
    const goster = belgeler.slice(0, 3);
    const parca = [];
    goster.forEach((b, i) => {
      if (i) parca.push(', ');
      const ad = b.dosyaAdi || 'Adı çözülemedi';
      if (b.var && gecerliKimlik(b.kimlik)) parca.push(h('a', { href: `#/belge/${b.kimlik}`, title: `${ad} — belgeyi aç`, text: ad }));
      else parca.push(h('span', { class: 'soluk', title: 'Belge artık arşivde yok (silinmiş ya da saklama süresi dolmuş)', text: 'arşivde yok' }));
    });
    if (belgeler.length > 3) parca.push(h('span', { class: 'soluk', text: ` +${belgeler.length - 3}` }));
    return h('span', { class: 'taraf belge-bag' }, ...parca);
  }
  // Eski sürümün düz yazdığı adlar (sunucu açılışta ayıklar; burada yalnız geçiş dönemi için)
  const dosyalar = Array.isArray(k.dosyalar) ? k.dosyalar : [];
  if (!dosyalar.length) return null;
  return h('span', { class: 'taraf', title: dosyalar.join('\n'), text: dosyalar.slice(0, 3).join(', ') + (dosyalar.length > 3 ? ` +${dosyalar.length - 3}` : '') });
}

// ===========================================================================
// Denetim kaydı
// ===========================================================================
export async function denetimGoster({ kok, sorgu, signal, baglam }) {
  const sayfa = sayfaOku(sorgu);
  const olay = DENETIM_OLAYLARI[sorgu.get('olay')] ? sorgu.get('olay') : '';
  const adres = (p, o = olay) => {
    const q = new URLSearchParams();
    if (o) q.set('olay', o);
    if (p > 1) q.set('sayfa', String(p));
    const s = q.toString();
    return '#/denetim' + (s ? '?' + s : '');
  };
  const secim = secimKutusu({
    id: 'dOlay', etiket: 'Olay türü', deger: olay,
    secenekler: [['', 'Bütün olaylar'], ...Object.entries(DENETIM_OLAYLARI).map(([k, d]) => [k, d.ad])],
    on: () => baglam.git(adres(1, secim.sel.value)),
  });
  const kart = h('section', { class: 'kart', 'aria-label': 'Denetim kaydı' }, h('table', { class: 'tablo' }, iskeletSatirlar(8, 4)));
  yerlestir(kok,
    sayfaBasi('Denetim kaydı', 'Arşivdeki belgelere her erişim ve her giriş denemesi kayda geçer (içerik tutulmaz: olay, belge kimliği, IP ve zaman). Kayıtlar 90 gün saklanır.',
      h('label', { class: 'alan-etiket', for: 'dOlay' }, h('span', { class: 'gizli', text: 'Olay türü' }), secim.kap)),
    kart);
  let v;
  try { v = await API.denetim(sayfa, signal, olay); } catch (e) {
    if (e.name === 'AbortError') return null;
    yerlestir(kart, hataDurumu(e, () => baglam.git(location.hash)));
    return null;
  }
  v = v || {};
  const satirlar = (Array.isArray(v.kayitlar) ? v.kayitlar : []).map((k) => {
    const d = DENETIM_OLAYLARI[k.olay] || { ad: k.olay || '—', ikon: 'bilgi' };
    const sinif = d.yikici ? 'd-hata' : d.uyari ? 'd-kismi' : 'yalin';
    return h('tr', null,
      zamanHucre(k.t),
      h('td', null, h('span', { class: ['rozet', sinif] }, ikon(d.ikon), d.ad)),
      h('td', null, gecerliKimlik(k.id)
        ? (d.yikici ? h('span', { class: 'mono soluk', title: 'Silinmiş belge', text: k.id }) : h('a', { class: 'mono', href: `#/belge/${k.id}`, text: k.id }))
        : h('span', { class: 'soluk', text: '—' })),
      h('td', { class: 'mono', text: k.ip || '—' }));
  });
  yerlestir(kart, ...[tabloKart({
    caption: 'Denetim kaydı', basliklar: [['Zaman'], ['Olay'], ['Belge'], ['IP adresi']], satirlar,
    alt: altBilgi({ toplam: +v.toplam || 0, sayfa: +v.sayfa || sayfa, boyut: +v.boyut || 50, git: (p) => { baglam.git(adres(p)); duyur(`Sayfa ${p}`); }, birim: 'olay', etiket: 'Denetim sayfaları' }),
    bos: bosDurum({ ikon: 'kalkan', baslik: olay ? 'Bu türde olay yok' : 'Denetim kaydı boş', aciklama: 'Girişler, belge görüntülemeleri, indirmeler ve silmeler burada listelenir.' }),
  })].flat());
  return null;
}
