// Yönetim paneli giriş noktası: kabuk (kenar çubuğu, üst çubuk, tema, arama, çıkış) ve
// hash yönlendirici. Görünümler: #/genel, #/belgeler, #/belge/<id>, #/geri-bildirim,
// #/trafik, #/denetim, #/ayarlar (sözleşme ADMIN.md §6).
//
// Her görünüm modülü goster({ kok, sorgu, parca, signal, baglam }) dışa aktarır ve
// isteğe bağlı bir temizlik işlevi döndürür (PDF görüntüleyici, gözlemciler). Aynı
// görünümde yalnızca sorgu değişirse (belgeler süzgeci, sayfa) görünüm guncelle(sorgu)
// sunuyorsa yeniden kurulmaz: önceki içerik soluk tutulur, yerleşim zıplamaz.
import { h, ikon, yerlestir, duyur, bildirim, yerelDepo, sayi, boyut, sozlukOgren } from './ortak.js';
import * as API from './api.js';
import * as genel from './genel.js';
import * as belgeler from './belgeler.js';
import * as belge from './belge.js';
import * as kayitlar from './kayitlar.js';
import * as ayarlar from './ayarlar.js';

const GORUNUMLER = {
  genel: { modul: genel, baslik: 'Genel bakış', nav: 'genel' },
  belgeler: { modul: belgeler, baslik: 'Belgeler', nav: 'belgeler' },
  belge: { modul: belge, baslik: 'Belge', nav: 'belgeler' },
  'geri-bildirim': { modul: { goster: kayitlar.geriBildirimGoster }, baslik: 'Geri bildirim', nav: 'geri-bildirim' },
  trafik: { modul: { goster: kayitlar.trafikGoster }, baslik: 'Trafik', nav: 'trafik' },
  denetim: { modul: { goster: kayitlar.denetimGoster }, baslik: 'Denetim kaydı', nav: 'denetim' },
  ayarlar: { modul: ayarlar, baslik: 'Ayarlar', nav: 'ayarlar' },
};

const el = (id) => document.getElementById(id);
const DAR = window.matchMedia('(max-width: 860px)');

/** Paylaşılan bağlam: arşiv durumu, başlık güncelleme, tema */
const baglam = {
  arsiv: null,
  ustBaslik(metin) {
    el('ustBaslik').textContent = metin || '';
    document.title = (metin ? metin + ' — ' : '') + 'Yönetim — TAKBİS Okuyucu';
  },
  arsivGuncelle(durum) { arsivDurumYaz(durum); },
  async oturumYenile() {
    try {
      const o = await API.oturum();
      arsivDurumYaz(o && o.arsiv);
    } catch (e) { /* 401 kendi penceresini açar */ }
  },
  tema: () => temaAl(),
  temaKoy: (t) => temaKoy(t),
  git: (hash) => { if (location.hash === hash) yonlendir(); else location.hash = hash; },
};

// ---------------------------------------------------------------------------
// Yönlendirici
// ---------------------------------------------------------------------------
let gecerli = { ad: null, temizle: null, denetci: null, modul: null, anahtar: '' };

function rotaCoz() {
  const ham = location.hash.replace(/^#/, '');
  const [yol, sorguMetni = ''] = ham.split('?');
  const parcalar = yol.split('/').filter(Boolean);
  const ad = parcalar[0] || 'genel';
  return { ad, parca: parcalar.slice(1), sorgu: new URLSearchParams(sorguMetni), yol };
}

async function yonlendir() {
  const rota = rotaCoz();
  if (!location.hash || location.hash === '#' || location.hash === '#/') {
    history.replaceState(null, '', '#/genel');
    rota.ad = 'genel';
  }
  const tanim = GORUNUMLER[rota.ad];
  navIsaretle(tanim ? tanim.nav : null);
  kenarKapat();
  aramaKapat();

  // Aynı görünüm, yalnızca sorgu değişti
  const anahtar = rota.ad + '/' + rota.parca.join('/');
  if (tanim && gecerli.ad === rota.ad && gecerli.anahtar === anahtar && gecerli.modul && typeof gecerli.modul.guncelle === 'function') {
    gecerli.modul.guncelle(rota.sorgu);
    return;
  }

  // Yalnız sorgu değişti ama görünüm guncelle() sunmuyor (trafik/denetim sayfalaması): yeniden
  // kurulur, fakat kaydırma konumu korunur; alttaki tablonun sayfasını değiştiren başa fırlamasın
  const ayniGorunum = !!tanim && gecerli.ad === rota.ad && gecerli.anahtar === anahtar;
  const eskiKaydirma = window.scrollY;
  if (gecerli.denetci) gecerli.denetci.abort();
  if (typeof gecerli.temizle === 'function') { try { gecerli.temizle(); } catch (e) { /* yok say */ } }
  const denetci = new AbortController();
  const kok = el('icerik');
  kok.classList.remove('genis', 'belge-modu');
  gecerli = { ad: rota.ad, temizle: null, denetci, modul: tanim ? tanim.modul : null, anahtar };

  if (!tanim) {
    baglam.ustBaslik('Bulunamadı');
    yerlestir(kok, h('div', { class: 'bos-durum' },
      h('div', { class: 'bd-ikon' }, ikon('warn')),
      h('h1', { text: 'Sayfa bulunamadı', tabindex: '-1' }),
      h('p', { text: 'Aradığınız bölüm yok. Soldaki menüden bir bölüm seçin.' }),
      h('a', { class: 'dugme', href: '#/genel' }, ikon('panel'), 'Genel bakışa dön')));
    odakla(kok);
    return;
  }
  baglam.ustBaslik(tanim.baslik);
  // Aynı görünümde eski içerik soluk kalır (yerleşim zıplamaz); değilse temizlenir
  if (ayniGorunum) kok.classList.add('yenileniyor');
  else kok.replaceChildren();
  try {
    const temizle = await tanim.modul.goster({ kok, sorgu: rota.sorgu, parca: rota.parca, signal: denetci.signal, baglam });
    if (denetci.signal.aborted) { if (typeof temizle === 'function') temizle(); return; }
    gecerli.temizle = temizle;
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    console.error(e);
  } finally {
    kok.classList.remove('yenileniyor');
  }
  if (denetci.signal.aborted) return;
  if (ayniGorunum) {
    window.scrollTo(0, eskiKaydirma);
    const baslik = kok.querySelector('h1');
    if (baslik) baslik.focus({ preventScroll: true });
    return;
  }
  odakla(kok);
  window.scrollTo(0, 0);
}

// Görünüm değişince odak sayfa başlığına gider (klavye/ekran okuyucu kullanıcısı yeni
// içeriğin başındadır); fare kullanıcısında görünür bir halka çıkmaz (tabindex=-1, odak-görünür değil)
let ilkYukleme = true;
function odakla(kok) {
  const baslik = kok.querySelector('h1');
  if (ilkYukleme) { ilkYukleme = false; return; }
  if (baslik) {
    if (!baslik.hasAttribute('tabindex')) baslik.setAttribute('tabindex', '-1');
    baslik.focus({ preventScroll: true });
    duyur(baslik.textContent);
  }
}

function navIsaretle(ad) {
  document.querySelectorAll('.nav-oge').forEach((a) => {
    if (a.dataset.rota === ad) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// ---------------------------------------------------------------------------
// Kenar çubuğu: daraltma (masaüstü) ve çekmece (dar ekran)
// ---------------------------------------------------------------------------
function kenarDaraltGuncelle() {
  const dar = document.documentElement.classList.contains('kenar-dar');
  const d = el('kenarDaralt');
  d.setAttribute('aria-expanded', String(!dar));
  d.setAttribute('aria-label', dar ? 'Menüyü genişlet' : 'Menüyü daralt');
  d.dataset.ipucu = dar ? 'Menüyü genişlet' : 'Menüyü daralt';
  d.querySelector('span').textContent = dar ? 'Menüyü genişlet' : 'Menüyü daralt';
}
function kenarDaraltDegistir() {
  const dar = document.documentElement.classList.toggle('kenar-dar');
  yerelDepo('takbis_admin_kenar', dar ? 'dar' : null);
  kenarDaraltGuncelle();
  window.dispatchEvent(new Event('resize'));
}

let kenarOncekiOdak = null;
function kenarAc() {
  const kenar = el('kenar');
  kenarOncekiOdak = document.activeElement;
  kenar.classList.add('acik');
  el('perde').hidden = false;
  el('menuAc').setAttribute('aria-expanded', 'true');
  kenar.setAttribute('role', 'dialog');
  kenar.setAttribute('aria-modal', 'true');
  document.querySelectorAll('.ana').forEach((x) => { x.inert = true; });
  setTimeout(() => (kenar.querySelector('[aria-current="page"]') || kenar.querySelector('.nav-oge')).focus(), 30);
}
function kenarKapat({ odakGeri = false } = {}) {
  const kenar = el('kenar');
  if (!kenar.classList.contains('acik')) return;
  kenar.classList.remove('acik');
  el('perde').hidden = true;
  el('menuAc').setAttribute('aria-expanded', 'false');
  kenar.removeAttribute('role');
  kenar.removeAttribute('aria-modal');
  document.querySelectorAll('.ana').forEach((x) => { x.inert = false; });
  if (odakGeri && kenarOncekiOdak && kenarOncekiOdak.isConnected) kenarOncekiOdak.focus();
}
function kenarOdakTuzagi(e) {
  const kenar = el('kenar');
  if (e.key !== 'Tab' || !kenar.classList.contains('acik')) return;
  const odaklanir = [...kenar.querySelectorAll('a[href], button:not([disabled])')].filter((x) => x.getClientRects().length);
  if (!odaklanir.length) return;
  const ilk = odaklanir[0], son = odaklanir[odaklanir.length - 1];
  if (e.shiftKey && document.activeElement === ilk) { e.preventDefault(); son.focus(); }
  else if (!e.shiftKey && document.activeElement === son) { e.preventDefault(); ilk.focus(); }
}

// ---------------------------------------------------------------------------
// Tema: sistem → açık → koyu
// ---------------------------------------------------------------------------
const TEMALAR = { sistem: { ad: 'Sistem', ikon: 'ekran' }, acik: { ad: 'Açık', ikon: 'gunes' }, koyu: { ad: 'Koyu', ikon: 'ay' } };
function temaAl() {
  const t = yerelDepo('takbis_admin_tema');
  return t === 'acik' || t === 'koyu' ? t : 'sistem';
}
function temaKoy(t) {
  const kok = document.documentElement;
  if (t === 'acik') kok.setAttribute('data-theme', 'light');
  else if (t === 'koyu') kok.setAttribute('data-theme', 'dark');
  else kok.removeAttribute('data-theme');
  yerelDepo('takbis_admin_tema', t === 'sistem' ? null : t);
  temaDugmeGuncelle();
  const koyu = t === 'koyu' || (t === 'sistem' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', koyu ? '#0E1626' : '#1B2740');
}
function temaDugmeGuncelle() {
  const t = temaAl();
  const sira = ['sistem', 'acik', 'koyu'];
  const sonraki = sira[(sira.indexOf(t) + 1) % sira.length];
  const d = el('temaDugme');
  d.replaceChildren(ikon(TEMALAR[t].ikon));
  const etiket = `Tema: ${TEMALAR[t].ad}. ${TEMALAR[sonraki].ad} temaya geç`;
  d.setAttribute('aria-label', etiket);
  d.title = etiket;
}

// ---------------------------------------------------------------------------
// Arama ve kısayollar
// ---------------------------------------------------------------------------
function aramaKapat() { el('ust').classList.remove('ara-acik'); }
function aramaAc() {
  el('ust').classList.add('ara-acik');
  el('genelAraGirdi').focus();
}

function kisayollar(e) {
  const hedef = e.target;
  const yaziyor = hedef && (hedef.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(hedef.tagName));
  if (e.key === 'Escape') {
    if (el('kenar').classList.contains('acik')) { e.preventDefault(); kenarKapat({ odakGeri: true }); return; }
    if (el('ust').classList.contains('ara-acik')) { aramaKapat(); el('araAc').focus(); return; }
  }
  if (yaziyor || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') {
    e.preventDefault();
    if (DAR.matches) aramaAc(); else el('genelAraGirdi').focus();
  }
}

// ---------------------------------------------------------------------------
// Arşiv durumu (kenar çubuğu altı)
// ---------------------------------------------------------------------------
function arsivDurumYaz(durum) {
  baglam.arsiv = durum || null;
  const kap = el('arsivDurum');
  kap.classList.remove('acik', 'kapali', 'uyari');
  if (!durum) { el('arsivDurumBaslik').textContent = 'Arşiv'; el('arsivDurumAlt').textContent = 'durum bilinmiyor'; return; }
  const cozulemeyen = durum.acik ? Number(durum.cozulemeyen) || 0 : 0;
  if (durum.acik && cozulemeyen) {
    // Anahtar geçerli biçimde ama kayıtları açamıyor (değiştirilmiş anahtar ya da bozuk dosya)
    kap.classList.add('uyari');
    el('arsivDurumBaslik').textContent = 'Arşiv açık · dikkat';
    el('arsivDurumAlt').textContent = `${sayi(cozulemeyen)} kayıt çözülemiyor`;
    kap.dataset.ipucu = `Arşiv: ${sayi(cozulemeyen)}/${sayi(durum.adet || 0)} kayıt bu anahtarla çözülemiyor`;
  } else if (durum.acik) {
    kap.classList.add('acik');
    el('arsivDurumBaslik').textContent = 'Arşiv açık';
    el('arsivDurumAlt').textContent = `${sayi(durum.adet || 0)} belge · ${boyut(durum.toplamBayt || 0)}`;
    kap.dataset.ipucu = `Arşiv açık: ${sayi(durum.adet || 0)} belge`;
  } else {
    kap.classList.add('kapali');
    el('arsivDurumBaslik').textContent = 'Arşiv kapalı';
    el('arsivDurumAlt').textContent = durum.neden ? String(durum.neden) : 'PDF’ler saklanmıyor';
    kap.dataset.ipucu = 'Arşiv kapalı';
  }
  const navSayi = el('navBelgeSayi');
  if (durum.acik && Number.isFinite(+durum.adet)) { navSayi.textContent = sayi(durum.adet); navSayi.hidden = false; }
  else navSayi.hidden = true;
}

// ---------------------------------------------------------------------------
// Açılış
// ---------------------------------------------------------------------------
async function basla() {
  temaDugmeGuncelle();
  kenarDaraltGuncelle();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (temaAl() === 'sistem') temaKoy('sistem'); });

  el('temaDugme').addEventListener('click', () => {
    const sira = ['sistem', 'acik', 'koyu'];
    const t = sira[(sira.indexOf(temaAl()) + 1) % sira.length];
    temaKoy(t);
    duyur(`Tema: ${TEMALAR[t].ad}`);
  });
  el('kenarDaralt').addEventListener('click', kenarDaraltDegistir);
  el('menuAc').addEventListener('click', kenarAc);
  el('kenarKapat').addEventListener('click', () => kenarKapat({ odakGeri: true }));
  el('perde').addEventListener('click', () => kenarKapat({ odakGeri: true }));
  el('kenar').addEventListener('keydown', kenarOdakTuzagi);
  DAR.addEventListener('change', () => kenarKapat());
  el('araAc').addEventListener('click', aramaAc);
  el('genelAra').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = el('genelAraGirdi').value.trim();
    const p = new URLSearchParams();
    if (q) p.set('ara', q);
    baglam.git('#/belgeler' + (p.toString() ? '?' + p : ''));
    el('genelAraGirdi').blur();
  });
  el('genelAraGirdi').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { el('genelAraGirdi').value = ''; el('genelAraGirdi').blur(); aramaKapat(); }
  });
  el('cikisDugme').addEventListener('click', async () => {
    const d = el('cikisDugme');
    d.disabled = true;
    try { await API.cikis(); } catch (e) {
      if (e.durum !== 401) { bildirim('Çıkış yapılamadı: ' + e.message, 'hata'); d.disabled = false; return; }
    }
    location.replace('/admin/giris');
  });
  document.addEventListener('keydown', kisayollar);
  window.addEventListener('scroll', () => el('ust').classList.toggle('kaydi', window.scrollY > 4), { passive: true });
  window.addEventListener('hashchange', yonlendir);

  // Oturumu ve arşiv durumunu doğrula (oturum yoksa giriş sayfasına)
  try {
    const o = await API.oturum();
    if (o) sozlukOgren(o.sozluk);
    arsivDurumYaz(o && o.arsiv);
  } catch (e) {
    if (e.durum === 401) return;   // oturum penceresi açıldı
    if (e.durum === 503) {
      yerlestir(el('icerik'), h('div', { class: 'bos-durum' },
        h('div', { class: 'bd-ikon' }, ikon('lock')),
        h('h1', { text: 'Yönetim paneli yapılandırılmamış' }),
        h('p', { text: e.message })));
      return;
    }
    arsivDurumYaz(null);
  }
  yonlendir();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', basla);
else basla();
