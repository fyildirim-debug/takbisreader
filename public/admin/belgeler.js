// Belgeler: arşivdeki PDF'lerin listesi. Süzgeçler adres çubuğundadır (#/belgeler?durum=…)
// ki geri/ileri ve paylaşılan bağlantı aynı listeyi açsın. Kaynak:
// GET /api/admin/belgeler?durum=&bicim=&kod=&bas=&son=&ara=&sayfa=&boyut=&sira= (sözleşme §4).
import {
  h, ikon, yerlestir, sayi, boyut, goreli, tarihSaat, durumRozeti, bicimRozeti, uyariAdi, bicimAdi,
  DURUMLAR, DURUM_SIRASI, bosDurum, hataDurumu, iskeletSatirlar, sayfalama, secimKutusu, duyur,
  bilinenBicimler, bilinenUyarilar, gecerliKimlik, bugunGun,
} from './ortak.js';
import * as API from './api.js';

const BOYUT = 50;
// "Sorunlu": tam okunmayan her şey (sunucu durum süzgecinde virgüllü liste kabul eder)
const SORUNLU = 'kismi,bos,taranmis,hata';
const SIRALAR = [['yeni', 'En yeni'], ['eski', 'En eski'], ['buyuk', 'En büyük']];
const TARIH_DESENI = /^\d{4}-\d{2}-\d{2}$/;
let D = null;

function sorguOku(p) {
  const durum = DURUMLAR[p.get('durum')] || p.get('durum') === 'sorunlu' ? p.get('durum') : '';
  const sira = SIRALAR.some(([k]) => k === p.get('sira')) ? p.get('sira') : 'yeni';
  const tarih = (k) => (TARIH_DESENI.test(p.get(k) || '') ? p.get(k) : '');
  const sayfa = Math.max(1, parseInt(p.get('sayfa'), 10) || 1);
  return {
    durum, sira, sayfa,
    bicim: /^[a-z0-9-]{1,40}$/.test(p.get('bicim') || '') ? p.get('bicim') : '',
    kod: /^[a-z0-9-]{1,40}$/.test(p.get('kod') || '') ? p.get('kod') : '',
    bas: tarih('bas'), son: tarih('son'),
    ara: (p.get('ara') || '').slice(0, 120),
  };
}

function hashKur(s) {
  const p = new URLSearchParams();
  for (const k of ['durum', 'bicim', 'kod', 'bas', 'son', 'ara']) if (s[k]) p.set(k, s[k]);
  if (s.sira && s.sira !== 'yeni') p.set('sira', s.sira);
  if (s.sayfa > 1) p.set('sayfa', String(s.sayfa));
  const q = p.toString();
  return '#/belgeler' + (q ? '?' + q : '');
}

const suzgecVar = (s) => !!(s.durum || s.bicim || s.kod || s.bas || s.son || s.ara);

export async function goster({ kok, sorgu, baglam }) {
  D = { kok, baglam, s: sorguOku(sorgu), denetci: null, el: {}, ilk: true };
  yerlestir(kok,
    h('div', { class: 'sayfa-bas' },
      h('div', null,
        h('h1', { text: 'Belgeler', tabindex: '-1' }),
        h('p', { class: 'sayfa-alt', text: arsivAltMetni(baglam.arsiv) }))),
    suzgecKur(),
    tabloKartKur());
  await yukle();
  return () => { if (D && D.denetci) D.denetci.abort(); D = null; };
}

export function guncelle(sorgu) {
  if (!D) return;
  D.s = sorguOku(sorgu);
  suzgecYansit();
  yukle();
}

function arsivAltMetni(a) {
  if (a && a.acik === false) return 'Arşiv kapalı: yeni yüklenen PDF’ler saklanmıyor. Var olan kayıtlar aşağıda.';
  const gun = (a && a.saklamaGun) || 30;
  return `Ana sayfadan yüklenen PDF’ler şifreli olarak ${gun} gün saklanır. Bir belgeye tıklayınca PDF ve okuma çıktısı yan yana açılır.`;
}

// ---------------------------------------------------------------------------
// Süzgeç çubuğu
// ---------------------------------------------------------------------------
function git(degisen, { sayfaSifirla = true, degistir = false } = {}) {
  const yeni = { ...D.s, ...degisen };
  if (sayfaSifirla) yeni.sayfa = 1;
  const hash = hashKur(yeni);
  if (degistir) {
    history.replaceState(null, '', hash);
    guncelle(new URLSearchParams(hash.split('?')[1] || ''));
  } else if (location.hash !== hash) location.hash = hash;
}

function suzgecKur() {
  const e = D.el;
  e.cipler = h('div', { class: 'cipler', role: 'group', 'aria-label': 'Okuma durumu' },
    h('button', { type: 'button', class: 'cip', dataset: { durum: '' }, on: { click: () => git({ durum: '' }) } }, 'Tümü'),
    h('button', { type: 'button', class: 'cip', dataset: { durum: 'sorunlu' }, title: 'Tam okunmayan bütün belgeler', on: { click: () => git({ durum: D.s.durum === 'sorunlu' ? '' : 'sorunlu' }) } }, ikon('flag'), 'Sorunlu'),
    ...DURUM_SIRASI.map((d) => h('button', {
      type: 'button', class: 'cip', dataset: { durum: d }, title: DURUMLAR[d].aciklama,
      on: { click: () => git({ durum: D.s.durum === d ? '' : d }) },
    }, ikon(DURUMLAR[d].ikon), DURUMLAR[d].ad)));

  e.ara = h('input', { class: 'girdi', type: 'search', id: 'bAra', placeholder: 'Dosya adında ara', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  let zaman = 0;
  e.ara.addEventListener('input', () => {
    clearTimeout(zaman);
    zaman = setTimeout(() => git({ ara: e.ara.value.trim() }, { degistir: true }), 380);
  });
  e.ara.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(zaman); git({ ara: e.ara.value.trim() }, { degistir: true }); }
  });

  const bicim = secimKutusu({
    id: 'bBicim', etiket: 'Biçim',
    secenekler: [['', 'Bütün biçimler'], ...bilinenBicimler().map((b) => [b, bicimAdi(b)])],
    deger: D.s.bicim, on: () => git({ bicim: bicim.sel.value }),
  });
  e.bicim = bicim.sel;
  const kod = secimKutusu({
    id: 'bKod', etiket: 'Uyarı kodu',
    secenekler: [['', 'Bütün uyarılar'], ...bilinenUyarilar().map((k) => [k, uyariAdi(k)])],
    deger: D.s.kod, on: () => git({ kod: kod.sel.value }),
  });
  e.kod = kod.sel;
  const sira = secimKutusu({ id: 'bSira', etiket: 'Sıralama', secenekler: SIRALAR, deger: D.s.sira, on: () => git({ sira: sira.sel.value }) });
  e.sira = sira.sel;
  const bugun = bugunGun();
  e.bas = h('input', { class: 'girdi', type: 'date', id: 'bBas', max: bugun, 'aria-label': 'Başlangıç tarihi' });
  e.son = h('input', { class: 'girdi', type: 'date', id: 'bSon', max: bugun, 'aria-label': 'Bitiş tarihi' });
  e.bas.addEventListener('change', () => git({ bas: TARIH_DESENI.test(e.bas.value) ? e.bas.value : '' }));
  e.son.addEventListener('change', () => git({ son: TARIH_DESENI.test(e.son.value) ? e.son.value : '' }));

  e.ozet = h('div', { class: 'suzgec-ozet', 'aria-live': 'polite' });
  const kart = h('section', { class: 'kart', 'aria-label': 'Süzgeçler' },
    h('div', { class: 'suzgec' },
      e.cipler,
      h('div', { class: 'suzgec-satir' },
        h('label', { class: 'alan-etiket ara-girdi', for: 'bAra' }, h('span', { class: 'etiket', text: 'Dosya adı' }),
          h('span', { class: 'girdi-ikon' }, ikon('search'), e.ara)),
        h('label', { class: 'alan-etiket bicim-sec', for: 'bBicim' }, h('span', { class: 'etiket', text: 'Biçim' }), bicim.kap),
        h('label', { class: 'alan-etiket kod-sec', for: 'bKod' }, h('span', { class: 'etiket', text: 'Uyarı' }), kod.kap),
        h('div', { class: 'alan-etiket tarih-alan', role: 'group', 'aria-label': 'Son yükleme tarihi aralığı' },
          h('span', { class: 'etiket', text: 'Son yükleme' }),
          h('span', { class: 'tarih-aralik' }, e.bas, h('span', { class: 'tire', 'aria-hidden': 'true', text: '–' }), e.son))),
      h('div', { class: 'suzgec-alt' }, e.ozet,
        h('label', { class: 'sira-sec', for: 'bSira' }, h('span', { class: 'etiket', text: 'Sırala' }), sira.kap))));
  suzgecYansit();
  return kart;
}

function suzgecYansit() {
  const { s, el: e } = D;
  e.cipler.querySelectorAll('.cip').forEach((c) => c.setAttribute('aria-pressed', String((c.dataset.durum || '') === s.durum)));
  if (document.activeElement !== e.ara) e.ara.value = s.ara;
  for (const [sel, deger] of [[e.bicim, s.bicim], [e.kod, s.kod]]) {
    if (deger && ![...sel.options].some((o) => o.value === deger)) sel.appendChild(h('option', { value: deger }, deger));
    sel.value = deger;
  }
  e.sira.value = s.sira;
  e.bas.value = s.bas;
  e.son.value = s.son;
  e.son.min = s.bas || '';
  e.bas.max = s.son || bugunGun();
}

function ozetYaz(toplam, eksik) {
  const e = D.el;
  const parcalar = [h('span', null, h('b', { text: sayi(toplam) }), ' belge')];
  if (eksik) {
    parcalar.push(h('span', { class: 'rozet d-kismi', title: 'Dosya adları şifreli saklandığı için ilk aramada yalnızca bir kısmı çözüldü; adlar arka planda çözülüyor.' },
      ikon('saat'), 'Arama sürüyor: sonuçlar eksik olabilir'),
    h('button', { type: 'button', class: 'dugme hayalet kucuk', on: { click: () => yukle() } }, ikon('refresh'), 'Yeniden ara'));
  }
  if (suzgecVar(D.s)) {
    parcalar.push(h('span', { class: 'soluk', text: '· süzgeç uygulandı' }));
    parcalar.push(h('button', { type: 'button', class: 'dugme hayalet kucuk temizle', 'aria-label': 'Süzgeçleri temizle', on: { click: temizle } }, ikon('close'), 'Temizle'));
  }
  yerlestir(e.ozet, ...parcalar);
}

function temizle() {
  D.el.ara.value = '';
  git({ durum: '', bicim: '', kod: '', bas: '', son: '', ara: '' });
}

// ---------------------------------------------------------------------------
// Tablo
// ---------------------------------------------------------------------------
function tabloKartKur() {
  D.el.tabloGovde = h('div', { class: 'tablo-kap' });
  D.el.tabloAlt = h('div', { class: 'tablo-alt', hidden: true });
  return h('section', { class: 'kart', 'aria-labelledby': 'bListeBaslik' },
    h('h2', { class: 'gizli', id: 'bListeBaslik', text: 'Belge listesi' }),
    D.el.tabloGovde, D.el.tabloAlt);
}

const BASLIKLAR = [
  ['Belge', 'h-belge'], ['Durum', 'h-durum'], ['Biçim', 'h-bicim'], ['Uyarılar', 'h-uyari'],
  ['Dosya', 'h-dosya sag'], ['Son yükleme', 'h-zaman'],
];
const thead = () => h('thead', null, h('tr', null, ...BASLIKLAR.map(([b, sinif]) => h('th', { scope: 'col', class: sinif, text: b }))));

async function yukle() {
  if (!D) return;
  if (D.denetci) D.denetci.abort();
  const denetci = new AbortController();
  D.denetci = denetci;
  const yerel = D;
  const govde = yerel.el.tabloGovde;
  if (yerel.ilk) {
    yerlestir(govde, h('table', { class: 'tablo liste-tablo belge-listesi', 'aria-busy': 'true' }, thead(), iskeletSatirlar(8, 6)));
  } else {
    govde.classList.add('yenileniyor');
  }
  const s = yerel.s;
  let veri;
  try {
    veri = await API.belgeler({
      durum: s.durum === 'sorunlu' ? SORUNLU : s.durum, bicim: s.bicim, kod: s.kod, bas: s.bas, son: s.son, ara: s.ara,
      sayfa: s.sayfa, boyut: BOYUT, sira: s.sira,
    }, denetci.signal);
  } catch (e) {
    if (e.name === 'AbortError' || yerel !== D) return;
    govde.classList.remove('yenileniyor');
    yerel.ilk = true;
    yerel.el.tabloAlt.hidden = true;
    yerlestir(govde, hataDurumu(e, () => yukle()));
    return;
  }
  if (yerel !== D || denetci.signal.aborted) return;
  yerel.ilk = false;
  govde.classList.remove('yenileniyor');
  ciz(veri || {});
}

function ciz(v) {
  // Ayrıntıdaki "Belgeler" bağlantısı aynı süzgeçli listeye dönsün
  try { sessionStorage.setItem('takbis_admin_liste', location.hash || '#/belgeler'); } catch (e) { /* yok */ }
  const kayitlar = Array.isArray(v.kayitlar) ? v.kayitlar : [];
  const toplam = Number(v.toplam) || 0;
  const sayfa = Number(v.sayfa) || D.s.sayfa;
  const boyutS = Number(v.boyut) || BOYUT;
  ozetYaz(toplam, !!v.eksik);
  const govde = D.el.tabloGovde;
  const alt = D.el.tabloAlt;

  if (!kayitlar.length) {
    alt.hidden = true;
    if (toplam > 0 && sayfa > 1) {
      // Silme/süre dolumu sonrası boş kalan son sayfa: ilk sayfaya dön
      git({ sayfa: 1 }, { sayfaSifirla: false, degistir: true });
      return;
    }
    const a = D.baglam.arsiv;
    let bos;
    if (suzgecVar(D.s)) {
      bos = bosDurum({
        ikon: 'search', baslik: 'Bu süzgeçlere uyan belge yok',
        aciklama: D.s.ara ? `“${D.s.ara}” dosya adında bulunamadı. Arama yalnızca dosya adında yapılır.` : 'Süzgeçleri gevşetin ya da temizleyin.',
        eylem: h('button', { type: 'button', class: 'dugme', on: { click: temizle } }, ikon('close'), 'Süzgeçleri temizle'),
      });
    } else if (a && a.acik === false) {
      bos = bosDurum({ ikon: 'lock', baslik: 'Arşiv kapalı', aciklama: a.neden ? String(a.neden) : 'Arşiv anahtarı tanımlanınca yüklenen PDF’ler burada listelenir.', eylem: h('a', { class: 'dugme', href: '#/ayarlar' }, 'Arşiv ayarları') });
    } else {
      bos = bosDurum({ ikon: 'arsiv', baslik: 'Arşivde henüz belge yok', aciklama: 'Ana sayfadan PDF yüklendikçe burada listelenir; kayıtlar süre dolunca kendiliğinden silinir.' });
    }
    yerlestir(govde, bos);
    return;
  }

  const tbody = h('tbody');
  for (const k of kayitlar) tbody.appendChild(satir(k));
  yerlestir(govde, h('table', { class: 'tablo liste-tablo belge-listesi' }, h('caption', { class: 'gizli', text: `Belgeler, sayfa ${sayfa}` }), thead(), tbody));

  const ilk = (sayfa - 1) * boyutS + 1;
  const son = Math.min(toplam, ilk + kayitlar.length - 1);
  alt.hidden = false;
  yerlestir(alt,
    h('span', null, h('span', { class: 'mono', text: `${sayi(ilk)}–${sayi(son)}` }), ` / ${sayi(toplam)} belge`),
    sayfalama({ toplam, sayfa, boyut: boyutS, git: (p) => { git({ sayfa: p }, { sayfaSifirla: false }); duyur(`Sayfa ${p}`); }, etiket: 'Belge sayfaları' }));
}

function satir(k) {
  const id = gecerliKimlik(k.id) ? k.id : null;
  const href = id ? `#/belge/${id}` : null;
  const kodlar = Array.isArray(k.uyariKodlari) ? k.uyariKodlari : [];
  const ad = k.dosyaAdi || (id ? `Adı çözülemedi (${id})` : 'Adsız belge');
  const altParca = [id ? h('span', { class: 'mono', text: id }) : null, k.kayitSayisi > 1 ? ` · ${k.kayitSayisi} kayıt` : null];
  const yuklenme = (+k.yuklemeSayisi || 1) > 1
    ? h('span', { class: 'rozet-sayi', title: `Aynı PDF ${k.yuklemeSayisi} kez yüklendi; tek kopya saklanıyor` }, ` · ${sayi(k.yuklemeSayisi)} kez yüklendi`) : null;
  const tr = h('tr', { class: href ? 'tiklanir' : null },
    h('td', { class: 'h-belge' }, h('div', { class: 'belge-ad' },
      href ? h('a', { href, title: ad, text: ad }) : h('span', { text: ad }),
      h('span', { class: 'alt' }, ...altParca, yuklenme))),
    h('td', { class: 'dar h-durum' }, durumRozeti(k.durum)),
    h('td', { class: 'dar h-bicim' }, bicimRozeti(k.bicim, k.bicimAdi)),
    h('td', { class: ['h-uyari', !kodlar.length && 'bos'] }, kodlar.length
      ? h('div', { class: 'uyari-ozet', title: kodlar.map((x) => `${uyariAdi(x)} (${x})`).join('\n') },
        ikon('warn'), h('span', { class: 'metin', text: (Array.isArray(k.uyarilar) && k.uyarilar[0] && k.uyarilar[0].ad) || uyariAdi(kodlar[0]) }),
        kodlar.length > 1 ? h('span', { class: 'rozet-sayi', text: `+${kodlar.length - 1}` }) : null)
      : h('span', { class: 'soluk', text: '—' })),
    h('td', { class: 'h-dosya sag zaman' }, h('span', { class: 'mono', text: boyut(k.boyut) }), h('small', { text: k.sayfaSayisi ? `${sayi(k.sayfaSayisi)} sayfa` : '—' })),
    h('td', { class: 'zaman h-zaman', title: tarihSaat(k.sonYukleme || k.t) },
      goreli(k.sonYukleme || k.t), h('small', { text: tarihSaat(k.sonYukleme || k.t) })));
  if (href) {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button, input, select')) return;
      if (window.getSelection && String(window.getSelection()).length) return;   // metin seçen kullanıcıyı kaçırma
      location.hash = href;
    });
  }
  return tr;
}
