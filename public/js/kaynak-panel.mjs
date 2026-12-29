// Kaynak paneli: PDF'i yan panelde çizer, kaydın belgedeki yerini vurgular.
//
// kaynak.js bu modülü panel ilk açıldığında import() ile yükler; pdf.js de o an gelir (ana
// sayfanın ilk yükü artmaz). Masaüstünde (≥1180 px) panel belge görünümünün yanında bir
// sütundur: içerik daralır, panel yapışkandır, sol kenarındaki cetvel sürüklenerek genişletilir.
// Panel açılırken belge sütununa tabloların yana kaymadan sığacağı genişliği (YERLESIM)
// bırakır; cilt rafıyla birlikte bu sığmıyorsa raf, dar ekrandaki çekmece biçimine geçer
// (DESIGN.md ≤860px kalıbı; menü düğmesiyle açılır) ve panel kapanınca yerine döner. Daha dar
// ekranlarda panel tam ekran bir sayfadır (kapat düğmesi, arka plan kilitli, odak içeride).
//
// Kutu = { s: sayfa (1 tabanlı), k: [x, y, w, h] } — pt, ölçek 1, SOL ÜST orijinli; sayfa
// döndürmesi pdf.js görünümünde (getViewport) hesaba katılmıştır. Vurgu bu yüzden sayfa
// kutusuna göre YÜZDE ile konumlanır ve her yakınlaştırmada kendiliğinden ölçeklenir.
import { pdfjsYukle, GUVENLI_SECENEK } from './pdfjs.mjs';
import { yolDegeri, krefCoz, kutulariBirlestir, sayfaAraligi, kutuKirp, panelYerlesimi } from './kaynak-kutu.mjs';

const TAM_EKRAN = window.matchMedia('(max-width: 1179px)');
const AZ_HAREKET = window.matchMedia('(prefers-reduced-motion: reduce)');
const PT_PX = 96 / 72;                 // %100 = gerçek boyut (1 pt = 1/72 inç)
const ADIMLAR = [25, 33, 50, 67, 75, 90, 100, 125, 150, 175, 200, 250, 300];
const EN_AZ_OLCEK = 0.2, EN_COK_OLCEK = 4;
const KENAR = 12;                      // sayfaların çevresindeki boşluk (px)

// Tuval belleği. Telefonda pdf.js'in kendi görüntüleyicisinin sınırı (5,2 MP) kullanılır;
// iOS Safari tuvallerin toplamı ~384 MB'ı aşınca çizmeyi bırakır. Toplam bütçe 4 bayt/piksel
// ile telefonda ~84 MB, masaüstünde ~190 MB eder; görünür sayfalar her zaman tutulur, bütçeyi
// aşan görünmeyen en eski çizimler bırakılır.
const DOKUNMATIK = window.matchMedia('(pointer: coarse)').matches;
const EN_COK_PIKSEL = DOKUNMATIK ? 5.2e6 : 12e6;   // tek tuval
const TUVAL_BUTCESI = DOKUNMATIK ? 21e6 : 48e6;    // bellekte tutulan çizimlerin toplamı
const EN_COK_TUVAL = 8;
const LS_GENISLIK = 'takbis_kaynak_genislik';
const LS_OLCEK = 'takbis_kaynak_olcek';

let B = null;                          // kaynak.js'in verdiği bağlam (depo, satır işaretleme …)
const D = {
  el: {},
  acik: false,
  item: null, kref: null, tetik: null, cozum: null, kutular: [],
  tetikUst: null,                      // tıklanan satırın panel açılırkenki ekran yeri (px)
  cizilen: [],                         // ekranda çizili (birleştirilmiş, kırpılmış) vurgu kutuları
  // Görünümün bağlı olduğu vurgu: satıra tıklanınca kutulara kaydırılır; kullanıcı kendisi
  // kaydırana dek ölçek ya da kap boyutu değişirse (kaydırma çubuğunun belirmesi, notların
  // açılması, pencere) görünüm vurguyu yeniden ortalar, kaydırma yarıda kalmaz.
  hedef: null,
  belge: null,                         // { itemId, gorev, pdf, sayfalar, nereden, sorunlar, onayli, bekleyen }
  yukleme: 0,                          // yarış belirteci: eski yüklemenin sonucu yenisini ezmesin
  olcek: 1, mod: 'sigdir',             // 'sigdir' (genişliğe sığdır) | 'serbest'
  isci: null,                          // paylaşılan PDFWorker (her belge için yeni worker açılmasın)
  gozlemci: null, sira: 0, gecerli: 0, cizimZamani: 0,
};

const ic = (ad, ek) => B.ic(ad, ek);
const esc = (s) => B.esc(s);

export function kur(baglam) { B = baglam; }

// ---------------------------------------------------------------------------
// Dış arayüz (kaynak.js çağırır)
// ---------------------------------------------------------------------------

/**
 * Paneli açar (ya da açık paneli günceller).
 * @param {{ item, kref?: string|null, tetik?: Element|null }} istek
 *   kref verilmezse belgenin tamamı seçimsiz gösterilir ("Belgeyi göster").
 */
export async function goster({ item, kref = null, tetik = null }) {
  if (!item) return;
  if (!D.el.panel) panelKur();
  const ilkAcilis = !D.acik;
  if (!ilkAcilis && tetik !== D.tetik) D.tetikUst = null;   // açılıştaki satır artık hedef değil
  D.item = item;
  D.kref = kref;
  D.tetik = tetik;
  D.cozum = kref ? krefCoz(item.veri, kref) : { kutular: [], neden: null };
  D.kutular = D.cozum.kutular;
  D.hedef = null;

  panelAc();
  B.dugmeGuncelle(true);   // belge değiştiyse yeni görünümün düğmesi de "açık" desin
  secimYaz();
  B.secimIsaretle(kref);
  notlariYaz();
  // Açılınca odak panele geçer; panel zaten açıkken satırdan satıra gezen kullanıcının
  // odağı satırda kalır (değişiklik canlı bölgeden duyurulur)
  if (ilkAcilis || TAM_EKRAN.matches) D.el.odak.focus({ preventScroll: true });

  const belge = await belgeHazirla(item);
  if (!belge || D.item !== item || D.kref !== kref) return;
  vurgula(true);
}

export function kapat({ odak = true } = {}) {
  if (!D.acik) return;
  const hedef = odak ? odakHedefi() : null;
  // Masaüstünde kapanınca içerik genişler: satır şimdiki yerinde kalsın. Tam ekranda sayfa
  // panelin arkasındaydı ve bu arada üstündeki içerik değişmiş olabilir (TKGM konum sonucu,
  // harita): satır açılıştaki yerine döner.
  const once = !hedef ? null : TAM_EKRAN.matches ? (hedef === D.tetik ? D.tetikUst : null)
    : hedef.getBoundingClientRect().top;
  D.acik = false;
  D.hedef = null;
  D.el.panel.hidden = true;
  rafCekmece(false);
  modGuncelle();
  B.secimIsaretle(null);
  B.dugmeGuncelle(false);
  tuvalleriBosalt();
  if (once != null && hedef.isConnected) window.scrollBy(0, hedef.getBoundingClientRect().top - once);
  D.tetikUst = null;
  if (hedef && hedef.isConnected) hedef.focus({ preventScroll: true });
  boyutDegisti();
}

/** Belge geçmişten silindi (id) ya da geçmiş temizlendi (null). */
export function belgeSilindi(id) {
  if (id !== null && (!D.item || D.item.id !== id)) return;
  kapat({ odak: false });
  belgeBirak();
  D.item = null;
}

/** Ana sayfa belge görünümünü yeniden çizdi (aynı ya da başka belge). */
export function gorunumDegisti(item) {
  B.dugmeGuncelle(D.acik && !!item && !!D.item && D.item.id === item.id);
  if (!D.acik) return;
  if (!item) { kapat({ odak: false }); return; }
  if (!D.item || D.item.id !== item.id) { goster({ item, kref: null }); return; }
  D.item = item;
  // Satırlar yeniden çizildi: kapanınca odak, tıklanan öğenin yeni kopyasına dönsün
  // (Ada/Parsel hem künyede hem tapu kaydı satırında; aynı türdekini seç)
  const eski = D.tetik;
  const els = B.secimIsaretle(D.kref);
  D.tetik = els.find((x) => eski && x.tagName === eski.tagName) || els[0] || D.tetik;
}

// ---------------------------------------------------------------------------
// Seçimin okunur adı ("Taşınmaza ait şerh/beyan · 2. kayıt (Beyan)")
// ---------------------------------------------------------------------------
function krefEtiketi(kref) {
  const p = kref.split('.');
  const n = (i) => Number(p[i]) + 1;
  const kayit = D.item ? yolDegeri(D.item.veri, p) : null;
  const tur = kayit && kayit.tur ? ` (${kayit.tur})` : '';
  switch (p[0]) {
    case 'tapuKayit':
    case 'ustBilgi': {
      const el = B.satirBul(kref);
      const ad = el && el.querySelector('.k, .etiket');
      return 'Tapu kaydı · ' + (ad ? ad.textContent.trim() : p[1]);
    }
    case 'tasinmazSerhBeyan': return `Taşınmaza ait şerh/beyan · ${n(1)}. kayıt${tur}`;
    case 'mulkiyetSerhBeyan': return `Mülkiyete ait şerh/beyan · ${n(1)}. kayıt${tur}`;
    case 'mulkiyet': return `Malik · ${n(1)}. kayıt`;
    case 'ipotekler':
      if (p[2] === 'hisseler') return `İpotek ${n(1)} · ${n(3)}. hisse`;
      if (p[2] === 'hisse') return `İpotek ${n(1)} · hisse`;
      if (p[2] === 'rehinSerh') return `İpotek ${n(1)} · rehin şerhi ${n(3)}`;
      return `İpotek ${n(1)}`;
    default: return kref;
  }
}

// ---------------------------------------------------------------------------
// Panel iskeleti
// ---------------------------------------------------------------------------
function ikonlariEkle() {
  if (document.getElementById('i-kp-onceki')) return;
  const semboller = `
    <symbol id="i-kp-onceki" viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5"/></symbol>
    <symbol id="i-kp-sonraki" viewBox="0 0 24 24"><path d="M9.5 5.5 16 12l-6.5 6.5"/></symbol>
    <symbol id="i-kp-eksi" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
    <symbol id="i-kp-sigdir" viewBox="0 0 24 24"><path d="M4 5v14M20 5v14"/><path d="M7.5 12h9M10 9.5 7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/></symbol>
    <symbol id="i-kp-hedef" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></symbol>`;
  const defs = document.querySelector('svg defs');
  if (defs) { defs.insertAdjacentHTML('beforeend', semboller); return; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0';
  svg.innerHTML = `<defs>${semboller}</defs>`;
  document.body.prepend(svg);
}

function panelKur() {
  ikonlariEkle();
  const p = document.createElement('aside');
  p.className = 'kp-panel rr-block'; // oturum kaydına girmez (bkz. index.html, Umami)
  p.id = 'kaynakPanel';
  p.hidden = true;
  p.setAttribute('aria-labelledby', 'kpBaslik');
  p.innerHTML = `
    <div class="kp-ic">
      <div class="kp-tutamak" role="separator" aria-orientation="vertical" aria-controls="kaynakPanel"
        aria-label="Panel genişliği" tabindex="0" title="Sürükleyerek genişletin · çift tık: varsayılan"></div>
      <div class="kp-bas">
        <div class="kp-bas-metin" id="kpOdak" tabindex="-1">
          <h2 class="kp-baslik" id="kpBaslik">Kaynak belge</h2>
          <div class="kp-dosya" id="kpDosya"></div>
        </div>
        <button type="button" class="copybtn kp-kapat" id="kpKapat" aria-label="Paneli kapat" title="Kapat (Esc)">${ic('close')}</button>
      </div>
      <div class="kp-secim" id="kpSecim"></div>
      <div class="kp-arac" role="group" aria-label="Sayfa ve yakınlaştırma">
        <button type="button" class="copybtn" id="kpOnceki" aria-label="Önceki sayfa" title="Önceki sayfa">${ic('kp-onceki')}</button>
        <input id="kpSayfaNo" type="text" inputmode="numeric" autocomplete="off" aria-label="Sayfa numarası" value="1">
        <span class="kp-sayfa-say" id="kpSayfaSay" aria-hidden="true">/ 1</span>
        <button type="button" class="copybtn" id="kpSonraki" aria-label="Sonraki sayfa" title="Sonraki sayfa">${ic('kp-sonraki')}</button>
        <span class="kp-ayrac" aria-hidden="true"></span>
        <button type="button" class="copybtn" id="kpUzak" aria-label="Uzaklaştır" title="Uzaklaştır (−)">${ic('kp-eksi')}</button>
        <span class="kp-yuzde" id="kpYuzde" title="Yakınlaştırma (gerçek boyuta göre)">%100</span>
        <button type="button" class="copybtn" id="kpYakin" aria-label="Yakınlaştır" title="Yakınlaştır (+)">${ic('plus')}</button>
        <button type="button" class="copybtn wide kp-sigdir" id="kpSigdir" aria-pressed="true"
          aria-label="Sayfa genişliğine sığdır" title="Sayfa genişliğine sığdır (0)">${ic('kp-sigdir')}<span>Sığdır</span></button>
      </div>
      <div class="kp-durum" id="kpDurum"></div>
      <div class="kp-sayfalar" id="kpSayfalar" role="region" tabindex="0" aria-label="PDF sayfaları"><div class="kp-tuval" id="kpTuval"></div></div>
      <p class="kp-not">${ic('lock')}<span>Paneldeki PDF kopyası bu tarayıcıda tutulur.</span></p>
      <div class="kp-gizli" id="kpDuyuru" aria-live="polite"></div>
    </div>`;
  (document.querySelector('.layout') || document.body).appendChild(p);

  const $ = (id) => p.querySelector('#' + id);
  D.el = {
    panel: p, ic: p.querySelector('.kp-ic'), tutamak: p.querySelector('.kp-tutamak'),
    odak: $('kpOdak'), dosya: $('kpDosya'), kapat: $('kpKapat'), secim: $('kpSecim'),
    onceki: $('kpOnceki'), sonraki: $('kpSonraki'), sayfaNo: $('kpSayfaNo'), sayfaSay: $('kpSayfaSay'),
    uzak: $('kpUzak'), yakin: $('kpYakin'), yuzde: $('kpYuzde'), sigdir: $('kpSigdir'),
    durum: $('kpDurum'), sayfalar: $('kpSayfalar'), tuval: $('kpTuval'), duyuru: $('kpDuyuru'),
  };
  olaylariBagla();
  birakmayiBagla();
  aracDurumu();
}

function olaylariBagla() {
  const e = D.el;
  e.kapat.addEventListener('click', () => kapat());
  e.onceki.addEventListener('click', () => sayfayaGit(D.gecerli - 1));
  e.sonraki.addEventListener('click', () => sayfayaGit(D.gecerli + 1));
  e.sayfaNo.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); sayfayaGit(parseInt(e.sayfaNo.value, 10)); }
  });
  e.sayfaNo.addEventListener('change', () => sayfayaGit(parseInt(e.sayfaNo.value, 10)));
  e.sayfaNo.addEventListener('blur', () => { e.sayfaNo.value = String(D.gecerli || 1); });
  e.uzak.addEventListener('click', () => olcekAdim(-1));
  e.yakin.addEventListener('click', () => olcekAdim(1));
  e.sigdir.addEventListener('click', () => sigdir());
  e.secim.addEventListener('click', (ev) => {
    if (ev.target.closest('.kp-secim-dugme')) vurgula(true);
  });

  let takipBekliyor = false;
  e.sayfalar.addEventListener('scroll', () => {
    if (takipBekliyor) return;
    takipBekliyor = true;
    requestAnimationFrame(() => { takipBekliyor = false; sayfaTakip(); });
  }, { passive: true });

  // Kullanıcı kendisi kaydırınca görünüm artık vurguya bağlı değildir. (scroll olayı
  // programlı kaydırmada da geldiği için girdi olaylarına bakılır; kaydırma çubuğu da
  // pointerdown üretir.)
  const birak = () => { D.hedef = null; };
  for (const ad of ['wheel', 'touchstart', 'pointerdown']) e.sayfalar.addEventListener(ad, birak, { passive: true });
  e.sayfalar.addEventListener('keydown', (ev) => {
    if (/^(Arrow|Page|Home$|End$| $)/.test(ev.key)) birak();
  });

  // Ctrl + tekerlek (ve dokunmatik yüzeyde iki parmak) belgeyi yakınlaştırır, sayfayı değil
  e.sayfalar.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey || !D.belge) return;
    ev.preventDefault();
    const r = e.sayfalar.getBoundingClientRect();
    const yeni = sinirla(D.olcek * Math.exp(-ev.deltaY * 0.0025));
    serbestOlcek(yeni, noktaAl(ev.clientX - r.left, ev.clientY - r.top));
  }, { passive: false });

  e.panel.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab' && TAM_EKRAN.matches) { odakTuzagi(ev); return; }
    const hedef = ev.target;
    if (ev.ctrlKey || ev.metaKey || ev.altKey || hedef.matches('input, textarea')) return;
    if (hedef === e.tutamak) return;
    if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); olcekAdim(1); }
    else if (ev.key === '-' || ev.key === '_' || ev.key === '−') { ev.preventDefault(); olcekAdim(-1); }
    else if (ev.key === '0') { ev.preventDefault(); sigdir(); }
  });

  // Esc paneli kapatır. Açık bir kip pencere (Yenilikler, Hatalı okuma bildir) varsa önce o
  // kapanmalı: sayfanın kendi Esc dinleyicisi kipi kapattıktan sonra bu dinleyici paneli de
  // kapatmasın diye yakalama evresinde, ondan önce çalışır. Çekmeceye geçmiş cilt rafı
  // açıksa Esc önce onu kapatır.
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !D.acik || ev.defaultPrevented) return;
    if (document.querySelector('.wn-overlay.show')) return;
    if (rafCekmecedeAcik()) { ev.preventDefault(); rafiKapat(); return; }
    const a = document.activeElement;
    const panelde = a && e.panel.contains(a);
    if (!panelde && a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    ev.preventDefault();
    kapat();
  }, true);

  window.addEventListener('scroll', ustAyarla, { passive: true });
  window.addEventListener('resize', () => {
    if (D.acik) yerlesimUygula();
    ustAyarla();
  });
  TAM_EKRAN.addEventListener('change', () => { if (D.acik) { yerlesimUygula(); modGuncelle(); } });

  // Kap boyutu değişince: sığdır kipinde ölçek yeniden hesaplanır (pencere, tutamak, kaydırma
  // çubuğunun belirmesi); görünüm bir vurguya bağlıysa vurgu yeniden ortalanır (notlar açılıp
  // kap kısaldığında da)
  let rz = 0;
  new ResizeObserver(() => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!D.acik || !D.belge) return;
      if (D.mod === 'sigdir') {
        const y = sigdirOlcegi();
        if (Math.abs(y - D.olcek) / D.olcek > 0.005) { olcekUygula(y); return; }
      }
      if (D.hedef) kutularaKaydir(D.hedef);
    }, 90);
  }).observe(e.sayfalar);

  tutamakBagla();
}

// ---------------------------------------------------------------------------
// Açma, kapama, düzen
// ---------------------------------------------------------------------------
let rafGenisligi = 274;   // .sidebar; çekmeceye geçmeden önce ölçülür

/** Pencere genişliğine göre: raf yerinde kalır mı, panelin alabileceği genişlik aralığı
 *  (hesap kaynak-kutu.mjs panelYerlesimi; ölçüler ve gerekçeleri orada). */
function yerlesimHesapla() {
  const raf = document.getElementById('sidebar');
  if (raf && !document.documentElement.classList.contains('kp-raf-cekmece')) {
    const g = raf.getBoundingClientRect().width;
    if (g > 0) rafGenisligi = g;
  }
  return panelYerlesimi(document.documentElement.clientWidth, raf ? rafGenisligi : 0);
}

function kayitliGenislik(y = yerlesimHesapla()) {
  try { const g = parseInt(localStorage.getItem(LS_GENISLIK), 10); if (g > 0) return g; } catch (e) { /* yok */ }
  return y.varsayilan;
}

function genislikUygula(px, kaydet, y = yerlesimHesapla()) {
  const g = Math.round(Math.min(y.max, Math.max(y.min, px)));
  D.el.panel.style.setProperty('--kp-genislik', g + 'px');
  const t = D.el.tutamak;
  t.setAttribute('aria-valuemin', String(y.min));
  t.setAttribute('aria-valuemax', String(y.max));
  t.setAttribute('aria-valuenow', String(g));
  t.setAttribute('aria-valuetext', `Panel genişliği ${g} piksel`);
  if (kaydet) { try { localStorage.setItem(LS_GENISLIK, String(g)); } catch (e) { /* yok */ } }
  return g;
}

/** Raf kipi ve panel genişliği; panel açılırken ve pencere değişince. */
function yerlesimUygula() {
  const y = yerlesimHesapla();
  const yan = D.acik && !TAM_EKRAN.matches;
  rafCekmece(yan && !y.rafYerinde);
  if (yan) genislikUygula(kayitliGenislik(y), false, y);
}

// Cilt rafı çekmece kipinde (yalnızca panel açıkken ve yer darken). Çekmece geçişi kipe
// girdikten bir kare sonra açılır: raf kipe girerken ekranda kayarak çıkmasın.
function rafCekmece(acik) {
  const h = document.documentElement;
  if (h.classList.contains('kp-raf-cekmece') === acik) return;
  if (!acik) { rafiKapat(); h.classList.remove('kp-raf-gecis'); }
  h.classList.toggle('kp-raf-cekmece', acik);
  if (acik) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (h.classList.contains('kp-raf-cekmece')) h.classList.add('kp-raf-gecis');
    }));
  }
}
const rafCekmecedeAcik = () => document.documentElement.classList.contains('kp-raf-cekmece') &&
  !!document.querySelector('#sidebar.open');
function rafiKapat() {
  // Sayfanın kendi işlevi (perdeyi de kaldırır); yoksa aynısını elle
  if (typeof window.closeSidebar === 'function') { window.closeSidebar(); return; }
  const raf = document.getElementById('sidebar'), perde = document.getElementById('overlay');
  if (raf) raf.classList.remove('open');
  if (perde) perde.classList.remove('show');
}

function panelAc() {
  if (D.acik) return;
  const tetik = D.tetik && D.tetik.isConnected ? D.tetik : null;
  const once = tetik ? tetik.getBoundingClientRect().top : null;
  D.tetikUst = once;   // tam ekranda kapanınca satır buraya döner (kapat)
  D.acik = true;
  yerlesimUygula();   // raf kipi ve genişlik panel görünmeden: düzen bir kez değişsin
  D.el.panel.hidden = false;
  modGuncelle();
  // Masaüstünde içerik daralır ve satırlar yeniden dizilir: tıklanan satır ekranda yerinde kalsın
  if (once != null && !TAM_EKRAN.matches) window.scrollBy(0, tetik.getBoundingClientRect().top - once);
  ustAyarla();
  B.dugmeGuncelle(true);
  boyutDegisti();
}

// Tam ekran kipinde panel bir kip penceredir: rolü, arka plan kilidi ve inert
function modGuncelle() {
  const p = D.el.panel;
  const tam = D.acik && TAM_EKRAN.matches;
  if (tam) { p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); }
  else { p.removeAttribute('role'); p.removeAttribute('aria-modal'); }
  document.documentElement.classList.toggle('kp-kilit', tam);
  document.querySelectorAll('body > header, #sidebar, .layout > .main').forEach((el) => { el.inert = tam; });
  ustAyarla();
}

// Yapışkan panel başlık bandı ekrandayken onun altından başlar; aşağı kayınca tam boy olur
function ustAyarla() {
  if (!D.acik || TAM_EKRAN.matches) return;
  const t = D.el.panel.getBoundingClientRect().top;
  D.el.panel.style.setProperty('--kp-ust', Math.max(0, Math.round(t)) + 'px');
}

// İçerik genişliği değişti: pencere boyutunu dinleyenler (Leaflet haritası) yeniden ölçsün
let boyutZamani = 0;
function boyutDegisti() {
  clearTimeout(boyutZamani);
  boyutZamani = setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
}

function odakHedefi() {
  if (D.tetik && D.tetik.isConnected) return D.tetik;
  return B.satirBul(D.kref) || document.querySelector('#current .kp-belge-ac') || null;
}

function odakTuzagi(ev) {
  const liste = [...D.el.panel.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((x) => x.getClientRects().length);
  if (!liste.length) return;
  const ilk = liste[0], son = liste[liste.length - 1];
  if (ev.shiftKey && (document.activeElement === ilk || document.activeElement === D.el.odak)) { ev.preventDefault(); son.focus(); }
  else if (!ev.shiftKey && document.activeElement === son) { ev.preventDefault(); ilk.focus(); }
}

function tutamakBagla() {
  const t = D.el.tutamak;
  t.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    try { t.setPointerCapture(ev.pointerId); } catch (e) { /* sentetik olay */ }
    const x0 = ev.clientX;
    const g0 = D.el.panel.getBoundingClientRect().width;
    const y = yerlesimHesapla();   // sürükleme boyunca raf kipi değişmez
    t.classList.add('surukle');
    document.documentElement.classList.add('kp-surukle');
    const surukleme = new AbortController();
    const bitir = () => {
      surukleme.abort();
      t.classList.remove('surukle');
      document.documentElement.classList.remove('kp-surukle');
      genislikUygula(D.el.panel.getBoundingClientRect().width, true, y);
      boyutDegisti();
    };
    t.addEventListener('pointermove', (e) => genislikUygula(g0 + (x0 - e.clientX), false, y), { signal: surukleme.signal });
    t.addEventListener('pointerup', bitir, { signal: surukleme.signal });
    t.addEventListener('pointercancel', bitir, { signal: surukleme.signal });
  });
  t.addEventListener('keydown', (ev) => {
    const g = D.el.panel.getBoundingClientRect().width;
    const y = yerlesimHesapla();
    let yeni;
    if (ev.key === 'ArrowLeft') yeni = g + 40;
    else if (ev.key === 'ArrowRight') yeni = g - 40;
    else if (ev.key === 'Home') yeni = y.max;
    else if (ev.key === 'End') yeni = y.min;
    else if (ev.key === 'Enter') yeni = y.varsayilan;
    else return;
    ev.preventDefault();
    genislikUygula(yeni, true, y);
    boyutDegisti();
  });
  t.addEventListener('dblclick', () => {
    try { localStorage.removeItem(LS_GENISLIK); } catch (e) { /* yok */ }
    genislikUygula(yerlesimHesapla().varsayilan, false);
    boyutDegisti();
  });
}

// ---------------------------------------------------------------------------
// Başlık, seçim satırı, notlar
// ---------------------------------------------------------------------------
function secimYaz() {
  D.el.dosya.textContent = (D.item && D.item.dosyaAdi) || '';
  if (!D.kref) {
    D.el.secim.innerHTML = `<span class="kp-secim-metin">${ic('file')}<span>Belgenin tamamı</span></span>`;
    return;
  }
  const etiket = esc(krefEtiketi(D.kref));
  if (!D.kutular.length) {
    D.el.secim.innerHTML = `<span class="kp-secim-metin">${ic('kp-hedef')}<span>${etiket}</span></span>`;
    return;
  }
  D.el.secim.innerHTML = `<button type="button" class="kp-secim-dugme" title="Vurgulanan yere dön">${ic('kp-hedef')}<span>${etiket}</span></button>
    <span class="kp-sayfa-etiket">${esc(sayfaAraligi(D.kutular))}</span>`;
}

// Gösterilen belge bu kayda mı ait (başka belgenin yüklemesi sürerken eski not kalmasın)
const gecerliBelge = () => (D.belge && D.item && D.belge.itemId === D.item.id ? D.belge : null);
// Vurgu çizilmez: PDF bu kayıtla eşleşmiyor ve kullanıcı yine de göstermeyi seçmedi
const vurguKapali = (b) => !!b && b.sorunlar.length > 0 && !b.onayli;

function notlariYaz() {
  const out = [];
  const c = D.cozum || {};
  if (D.kref && c.neden === 'eski' && D.item && D.item.kucultuldu) {
    // Yer bilgisi kota dolunca silindi (public/js/gecmis-depo.js küçültme); eski motor değil
    out.push(bilgi('eye', `Tarayıcı depolaması dolduğu için bu kaydın belgedeki yer bilgisi silindi; satırın yeri gösterilemiyor. Belgenin tamamı açıldı. Cilt rafından artık gerekmeyen belgeleri silip bu belgeyi yeniden yüklerseniz yerler de saklanır.`));
  } else if (D.kref && c.neden === 'eski') {
    out.push(bilgi('eye', `Bu kayıt, konum bilgisi tutmayan eski okuma motoruyla işlendi; satırın belgedeki yeri gösterilemiyor. Belgenin tamamı açıldı. Belgeyi yeniden yüklerseniz (yeni bir kayıt olarak) yerler de okunur.`));
  } else if (D.kref && c.neden === 'bulunamadi') {
    out.push(bilgi('eye', `Bu satırın belgedeki yeri okunamadı; belgenin tamamı açıldı.`));
  }
  const b = gecerliBelge();
  if (b && b.sorunlar.length) {
    const neden = b.sorunlar.join('; ');
    if (b.bekleyen) {
      out.push(plaka('Seçilen PDF bu kayıtla eşleşmiyor olabilir.',
        `${neden}. Bu yüzden bu tarayıcıya kaydedilmedi ve kayıtların yeri gösterilmiyor.`,
        [['kp-yine-kullan', 'Yine de bu kayda bağla'], ['kp-baska-sec', 'Başka PDF seç']]));
    } else if (!b.onayli) {
      out.push(plaka('Bu PDF okunan belgeyle eşleşmiyor olabilir.',
        `${neden}. Kayıtların yeri bu yüzden gösterilmiyor.`,
        [['kp-yine-goster', 'Yine de göster'], ['kp-baska-sec', 'Başka PDF seç']]));
    } else {
      out.push(plaka('Bu PDF okunan belgeyle eşleşmiyor olabilir.',
        `${neden}. Vurgular yanlış yere düşebilir.`, [['kp-baska-sec', 'Başka PDF seç']]));
    }
  }
  if (b && b.nereden !== 'depo' && !b.bekleyen && B.depoNedeni(D.item)) {
    out.push(plaka('PDF bu tarayıcıya kaydedilemedi.',
      `Neden: ${B.NEDEN[B.depoNedeni(D.item)] || B.NEDEN.hata}. Bu oturumda gösteriliyor; sayfa yenilenince PDF’i yeniden seçmeniz gerekir.`));
  }
  D.el.durum.innerHTML = out.join('');
  const bagla = (sinif, fn) => { const d = D.el.durum.querySelector('.' + sinif); if (d) d.addEventListener('click', fn); };
  bagla('kp-baska-sec', () => dosyaSec());
  bagla('kp-yine-goster', () => {
    const belge = gecerliBelge();
    if (!belge) return;
    belge.onayli = true;
    B.onayVer(D.item);
    notlariYaz();
    vurgula(true);
  });
  bagla('kp-yine-kullan', () => bekleyeniKaydet());
}
const bilgi = (ikon, metin) => `<p class="kp-bilgi">${ic(ikon)}<span>${esc(metin)}</span></p>`;
// Sayfanın tehlike plakası (DESIGN.md .plaka): tek cümle hüküm + nötr açıklama + metin düğmeleri
const plaka = (baslik, aciklama, dugmeler = []) => `<div class="plaka">${ic('warn')}<div><b>${esc(baslik)}</b>
  <span class="alt">${esc(aciklama)}${dugmeler.map(([sinif, ad]) => ` <button type="button" class="cv-mini ${sinif}">${esc(ad)}</button>`).join('')}</span></div></div>`;

function duyur(metin) {
  // Aynı metin art arda gelirse de okunsun diye önce boşaltılır
  D.el.duyuru.textContent = '';
  setTimeout(() => { D.el.duyuru.textContent = metin; }, 30);
}

// ---------------------------------------------------------------------------
// Belge yükleme
// ---------------------------------------------------------------------------
async function belgeHazirla(item) {
  if (D.belge && D.belge.itemId === item.id) {
    aracDurumu();
    return D.belge;
  }
  belgeBirak();
  const no = ++D.yukleme;
  yukleniyorGoster();
  let sonuc;
  try { sonuc = await B.pdfAl(item); } catch (e) { sonuc = { blob: null }; }
  if (no !== D.yukleme) return null;
  if (!sonuc.blob) { eksikGoster(item, sonuc.depoNedeni); return null; }
  return pdfAc(item, sonuc.blob, no, sonuc.nereden);
}

/**
 * PDF'i açar ve sayfaları kurar. Sayfa sayısı/boyutu hemen, kimlik metni sonradan denetlenir
 * (belge.dogrulama); eşleşmezse not çıkar ve vurgular kalkar.
 * @param tekrar ağ hatasında "Tekrar dene" düğmesinin yapacağı iş
 */
async function pdfAc(item, blob, no, nereden, tekrar = null) {
  let gorev = null;
  try {
    let pdfjs;
    try { pdfjs = await pdfjsYukle(); } catch (err) { err.kpGoruntuleyici = true; throw err; }
    if (!D.isci || D.isci.destroyed) D.isci = new pdfjs.PDFWorker({ name: 'takbis-kaynak' });
    const veri = new Uint8Array(await blob.arrayBuffer());
    if (no !== D.yukleme) return null;
    gorev = pdfjs.getDocument({ data: veri, worker: D.isci, ...GUVENLI_SECENEK });
    const pdf = await gorev.promise;
    const sayfalar = await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
      const sayfa = await pdf.getPage(i + 1);
      const g = sayfa.getViewport({ scale: 1 });
      return { no: i + 1, sayfa, w: g.width, h: g.height, el: null, cizili: 0, cizilen: 0, piksel: 0, gorev: null, gorunur: false, sira: 0 };
    }));
    if (no !== D.yukleme) { gorev.destroy().catch(() => {}); return null; }
    const belge = { itemId: item.id, gorev, pdf, sayfalar, nereden, sorunlar: [], onayli: false, bekleyen: null };
    belge.sorunlar = yapiSorunlari(item, belge);
    if (nereden === 'secilen') belge.bekleyen = blob;   // doğrulanınca kaydedilir (dosyaKabul)
    // Kullanıcı daha önce "Yine de göster" dediyse (kayıtlı kopya için) vurgu çizilir
    else belge.onayli = B.onayli(item);
    D.belge = belge;
    sayfalariKur();
    notlariYaz();
    // Metin denetimi çizimi bekletmez; eşleşmezse not sonradan çıkar
    belge.dogrulama = (belge.sorunlar.length ? Promise.resolve([]) : metinSorunlari(item, belge))
      .catch(() => [])
      .then((ek) => {
        if (ek.length) belge.sorunlar.push(...ek);
        if (D.belge === belge && ek.length) {
          notlariYaz();
          if (vurguKapali(belge)) { vurgula(false); D.hedef = null; }
        }
        return belge.sorunlar;
      });
    return belge;
  } catch (err) {
    if (gorev) gorev.destroy().catch(() => {});
    if (no !== D.yukleme) return null;
    console.error('Kaynak PDF açılamadı:', err);
    hataGoster(err, tekrar || (() => {
      const { item: it, kref, tetik } = D;
      if (it && it.id === item.id) goster({ item: it, kref, tetik });
    }));
    return null;
  }
}

function belgeBirak() {
  if (D.gozlemci) { D.gozlemci.disconnect(); D.gozlemci = null; }
  clearTimeout(D.cizimZamani);
  if (D.belge) {
    for (const s of D.belge.sayfalar) { if (s.gorev) s.gorev.cancel(); }
    D.belge.gorev.destroy().catch(() => {});
    D.belge = null;
  }
  D.hedef = null;
  D.cizilen = [];
  if (D.el.tuval) D.el.tuval.textContent = '';
  D.gecerli = 0;
  if (D.el.panel) aracDurumu();
}

/**
 * PDF gerçekten bu kayda mı ait? Panelde başka bir dosya seçilebildiği (ya da yanlış dosya
 * saklanmış olabileceği) için sayfa sayısı/boyutu ve taşınmaz kimlik no / ada-parsel metinde
 * aranır. Eski kayıtlarda da çalışır (veri.sayfalar yoksa yalnızca sayı ve metin).
 */
function yapiSorunlari(item, belge) {
  const v = item.veri || {};
  if (item.sayfaSayisi && belge.sayfalar.length !== item.sayfaSayisi) {
    return [`sayfa sayısı farklı (okunan belge ${item.sayfaSayisi}, bu dosya ${belge.sayfalar.length} sayfa)`];
  }
  if (Array.isArray(v.sayfalar) && v.sayfalar.some((s) => {
    const b = belge.sayfalar[s.no - 1];
    return !b || Math.abs(b.w - s.genislik) > 1 || Math.abs(b.h - s.yukseklik) > 1;
  })) return ['sayfa boyutları farklı'];
  return [];
}

async function metinSorunlari(item, belge) {
  const sade = (s) => String(s == null ? '' : s).replace(/\s+/g, '').toLocaleUpperCase('tr');
  const t = (item.veri || {}).tapuKayit || {};
  const imler = [t.tasinmazKimlikNo, t.adaParsel, t.zeminNo].map(sade).filter((s) => s.length >= 3 && s !== '-');
  if (!imler.length) return [];
  let metinVar = false;
  for (const s of belge.sayfalar.slice(0, 3)) {
    const icerik = await s.sayfa.getTextContent();
    const metin = sade(icerik.items.map((x) => x.str || '').join(''));
    if (metin.length > 40) metinVar = true;
    if (imler.some((im) => metin.includes(im))) return [];
  }
  // Taranmış (metin katmanı olmayan) belgede denetlenemez; "eşleşmiyor" demek yanlış olurdu
  if (!metinVar) return [];
  return ['taşınmaz kimlik no ve ada/parsel bu dosyanın metninde geçmiyor'];
}

// ---------------------------------------------------------------------------
// Durum görünümleri: yükleniyor, eksik PDF, hata
// ---------------------------------------------------------------------------
function yukleniyorGoster() {
  D.el.tuval.innerHTML = `<div class="kp-yukleniyor" role="status"><div class="spin"></div><span>Belge açılıyor…</span></div>`;
  aracDurumu();
}

function eksikGoster(item, depoNedeni) {
  const neden = B.depoNedeni(item) || depoNedeni;
  const aciklama = neden
    ? `PDF okunurken bu tarayıcıya kaydedilemedi: ${B.NEDEN[neden] || B.NEDEN.hata}.`
    : 'Belge başka bir cihazda ya da tarayıcı verileri temizlenmeden önce okunmuş olabilir.';
  birakmaAlaniGoster(`Bu belgenin PDF’i bu tarayıcıda yok.`, aciklama);
  duyur(`Bu belgenin PDF’i bu tarayıcıda yok. PDF’i seçin ya da panele bırakın.`);
}

// pdf.js ya da worker'ı inemedi (ağ): dosya seçmek çözmez, yeniden denemek çözer ("Tekrar dene",
// sayfanın konum hatasındaki gibi)
function goruntuleyiciHatasi(err) {
  if (!err) return false;
  if (err.kpGoruntuleyici) return true;
  if (/^(PasswordException|InvalidPDFException|MissingPDFException|FormatError|ResponseException|UnexpectedResponseException)$/.test(err.name)) return false;
  return /import|module|fetch|worker|network|load/i.test(String(err.message || ''));
}

function hataGoster(err, tekrar) {
  const ad = err && err.name;
  if (goruntuleyiciHatasi(err)) {
    // Bozulmuş worker yeniden kullanılmasın
    if (D.isci) { try { D.isci.destroy(); } catch (e) { /* yok */ } D.isci = null; }
    if (D.gozlemci) { D.gozlemci.disconnect(); D.gozlemci = null; }
    D.el.tuval.innerHTML = `
      <div class="kp-eksik">
        <p class="kp-eksik-baslik">${ic('warn')}<span>PDF görüntüleyici yüklenemedi.</span></p>
        <p>Bağlantınızı kontrol edip yeniden deneyin. Belgenin kendisinde bir sorun yok.</p>
        <button type="button" class="copybtn wide kp-yeniden">${ic('refresh')} Tekrar dene</button>
      </div>`;
    const d = D.el.tuval.querySelector('.kp-yeniden');
    d.addEventListener('click', () => {
      belgeBirak();
      tekrar();
    });
    aracDurumu();
    duyur('PDF görüntüleyici yüklenemedi. Bağlantınızı kontrol edip Tekrar dene düğmesine basın.');
    return;
  }
  let metin = 'PDF açılamadı.';
  if (ad === 'PasswordException') metin = 'Belge parola korumalı; parolasız bir kopyasını seçin.';
  else if (ad === 'InvalidPDFException') metin = 'Dosya geçerli bir PDF değil ya da bozuk.';
  birakmaAlaniGoster(metin, 'Başka bir dosya seçebilirsiniz.');
  duyur(metin);
}

function birakmaAlaniGoster(baslik, aciklama) {
  if (D.gozlemci) { D.gozlemci.disconnect(); D.gozlemci = null; }
  D.el.tuval.innerHTML = `
    <div class="kp-eksik">
      <p class="kp-eksik-baslik">${ic('file')}<span>${esc(baslik)}</span></p>
      <p>${esc(aciklama)} Aynı PDF’i seçerseniz bu tarayıcıda saklanır ve kayıtların yeri gösterilir; dosya sunucuya gönderilmez.</p>
      <div class="kp-birak" role="button" tabindex="0" aria-label="PDF seçin ya da buraya sürükleyip bırakın">
        ${ic('download')}<b>PDF’i buraya bırakın</b><span>veya seçmek için tıklayın</span>
      </div>
    </div>`;
  const alan = D.el.tuval.querySelector('.kp-birak');
  alan.addEventListener('click', () => dosyaSec());
  alan.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); dosyaSec(); }
  });
  aracDurumu();
}

// Panelin tamamı bırakma hedefidir ve dinleyiciler panelle birlikte bir kez kurulur: panele
// bırakılan dosyayı tarayıcı kendisi açıp sayfadan çıkmasın. Dosya yalnızca PDF yokken ya da
// açılamadığında (bırakma alanı görünürken) ve gösterilen PDF'in bu kayda ait olmadığı
// saptandığında kabul edilir; doğru PDF gösterilirken bırakılan dosya reddedilir (imleç
// "bırakılamaz" olur), depodaki kopyanın üzerine onaysız yazılmaz.
function birakmaKabul() {
  if (!D.item) return false;
  if (D.el.tuval.querySelector('.kp-birak')) return true;
  const b = gecerliBelge();
  return !!b && b.sorunlar.length > 0;
}
function birakmayiBagla() {
  const p = D.el.panel;
  const dosyaVar = (ev) => !!ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  const isaret = (acik) => { const b = D.el.tuval.querySelector('.kp-birak'); if (b) b.classList.toggle('surukleniyor', acik); };
  p.addEventListener('dragover', (ev) => {
    if (!dosyaVar(ev)) return;
    ev.preventDefault();
    const kabul = birakmaKabul();
    ev.dataTransfer.dropEffect = kabul ? 'copy' : 'none';
    isaret(kabul);
  });
  p.addEventListener('dragleave', (ev) => { if (!p.contains(ev.relatedTarget)) isaret(false); });
  p.addEventListener('drop', (ev) => {
    if (!dosyaVar(ev)) return;
    ev.preventDefault();
    isaret(false);
    if (!birakmaKabul()) {
      duyur('Bu kaydın PDF’i zaten gösteriliyor; bırakılan dosya kullanılmadı.');
      return;
    }
    if (ev.dataTransfer.files.length) dosyaKabul(ev.dataTransfer.files[0]);
  });
}

function dosyaSec() {
  const girdi = document.createElement('input');
  girdi.type = 'file';
  girdi.accept = 'application/pdf,.pdf';
  girdi.addEventListener('change', () => { if (girdi.files && girdi.files[0]) dosyaKabul(girdi.files[0]); });
  girdi.click();
}

async function pdfMi(dosya) {
  if (dosya.type === 'application/pdf') return true;
  try {
    const bas = new Uint8Array(await dosya.slice(0, 1024).arrayBuffer());
    return new TextDecoder('latin1').decode(bas).includes('%PDF-');
  } catch (e) { return false; }
}

// Panelde seçilen/bırakılan dosya önce açılıp doğrulanır; bu kayda aitse yerel depoya yazılır.
// Eşleşmiyorsa yalnızca gösterilir: kullanıcı "Yine de bu kayda bağla" demeden depodaki
// kopyanın yerine geçmez.
async function dosyaKabul(dosya) {
  const item = D.item;
  if (!item || !dosya) return;
  if (D.item !== item) return;
  // Gösterilen (eşleşmeyen) belge bırakılır: bırakma alanı açıkken eski belge arkada kalıp
  // bir sonraki açılışta görünmeyen sayfalara vurgu çizilmesin
  belgeBirak();
  const no = ++D.yukleme;
  if (!(await pdfMi(dosya))) {
    if (no !== D.yukleme) return;
    birakmaAlaniGoster('Seçilen dosya PDF değil.', 'TAKBİS / Web Tapu belgesinin PDF dosyasını seçin.');
    duyur('Seçilen dosya PDF değil.');
    return;
  }
  if (no !== D.yukleme || D.item !== item) return;
  yukleniyorGoster();
  const belge = await pdfAc(item, dosya, no, 'secilen', () => dosyaKabul(dosya));
  if (!belge || no !== D.yukleme) return;
  const sorunlar = await belge.dogrulama;
  if (D.belge !== belge) return;
  if (sorunlar.length) {
    notlariYaz();
    vurgula(true);
    return;
  }
  belge.bekleyen = null;
  const sonuc = await B.pdfKaydet(item, dosya);
  if (D.belge !== belge) return;
  if (sonuc && !sonuc.tamam) notlariYaz();
  vurgula(true);
}

// "Yine de bu kayda bağla": eşleşmediği söylenen dosya kullanıcının onayıyla kaydedilir
async function bekleyeniKaydet() {
  const belge = gecerliBelge();
  if (!belge || !belge.bekleyen) return;
  const dosya = belge.bekleyen;
  belge.bekleyen = null;
  belge.onayli = true;
  const sonuc = await B.pdfKaydet(D.item, dosya, { onay: true });
  if (D.belge !== belge) return;
  notlariYaz();
  vurgula(true);
  duyur(sonuc && sonuc.tamam ? 'PDF bu kayda bağlandı.' : 'PDF bu oturumda gösteriliyor; bu tarayıcıya kaydedilemedi.');
}

// ---------------------------------------------------------------------------
// Sayfalar: yerleşim, tembel çizim, ölçek
// ---------------------------------------------------------------------------
function sayfalariKur() {
  const b = D.belge;
  D.el.tuval.textContent = '';
  if (D.gozlemci) D.gozlemci.disconnect();
  // Görünür alanın bir ekran üstü/altı önceden çizilir; uzaktaki sayfalar çizilmez
  D.gozlemci = new IntersectionObserver(gorunurlukDegisti, { root: D.el.sayfalar, rootMargin: '100% 0px' });
  for (const s of b.sayfalar) {
    const el = document.createElement('div');
    el.className = 'kp-sayfa';
    el.dataset.no = String(s.no);
    el.setAttribute('role', 'img');
    s.el = el;
    D.el.tuval.appendChild(el);
    D.gozlemci.observe(el);
  }
  D.el.sayfaSay.textContent = `/ ${b.sayfalar.length}`;
  let ilk = sigdirOlcegi();
  D.mod = 'sigdir';
  try {
    const kayitli = parseFloat(localStorage.getItem(LS_OLCEK));
    if (kayitli > 0) { ilk = sinirla(kayitli); D.mod = 'serbest'; }
  } catch (e) { /* yok */ }
  boyutlariYaz(ilk);
  D.gecerli = 0;
  sayfaTakip();
  aracDurumu();
}

function sigdirOlcegi() {
  const b = D.belge;
  if (!b) return 1;
  const gen = D.el.sayfalar.clientWidth - 2 * KENAR - 2;   // 2: sayfa kenar çizgileri
  const enGenis = Math.max(...b.sayfalar.map((s) => s.w));
  return sinirla(gen / enGenis);
}
const sinirla = (o) => Math.min(EN_COK_OLCEK, Math.max(EN_AZ_OLCEK, o));

function boyutlariYaz(olcek) {
  D.olcek = olcek;
  for (const s of D.belge.sayfalar) {
    s.el.style.width = (s.w * olcek).toFixed(2) + 'px';
    s.el.style.height = (s.h * olcek).toFixed(2) + 'px';
  }
  D.el.yuzde.textContent = '%' + Math.round((olcek / PT_PX) * 100);
  D.el.sigdir.setAttribute('aria-pressed', String(D.mod === 'sigdir'));
  sayfaEtiketleri();
  aracDurumu();
}

// Ekrandaki bir noktanın belge karşılığı: { s, x, y } pt + kaptaki yeri (ox, oy)
function noktaAl(ox, oy) {
  const b = D.belge;
  if (!b) return null;
  const kap = D.el.sayfalar;
  const y = kap.scrollTop + oy;
  let s = b.sayfalar[0];
  for (const x of b.sayfalar) { if (sayfaUst(x) <= y) s = x; else break; }
  return { s, x: (kap.scrollLeft + ox - sayfaSol(s)) / D.olcek, y: (y - sayfaUst(s)) / D.olcek, ox, oy };
}
const sayfaUst = (s) => s.el.offsetTop + s.el.clientTop;
const sayfaSol = (s) => s.el.offsetLeft + s.el.clientLeft;

/**
 * Ölçeği değiştirir. Görünüm bir vurguya bağlıysa vurgu ortada kalır; değilse capa noktası
 * (varsayılan: görünür alanın ortası) ekranda yerinde kalır.
 */
function olcekUygula(yeni, capa) {
  if (!D.belge) return;
  const kap = D.el.sayfalar;
  const vurguya = !capa && D.hedef;
  const nokta = vurguya ? null : (capa || noktaAl(kap.clientWidth / 2, kap.clientHeight / 2));
  boyutlariYaz(yeni);
  // scrollTop'u doğrudan atamak süren yumuşak kaydırmayı keser; vurguya bağlı görünümde
  // kaydırma vurgunun yeni yerine yeniden verilir
  if (vurguya) kutularaKaydir(D.hedef);
  else if (nokta) {
    kap.scrollLeft = sayfaSol(nokta.s) + nokta.x * yeni - nokta.ox;
    kap.scrollTop = sayfaUst(nokta.s) + nokta.y * yeni - nokta.oy;
  }
  // Eski tuval CSS ile esner (anında geri bildirim); keskin çizim kısa bir beklemeden sonra
  clearTimeout(D.cizimZamani);
  D.cizimZamani = setTimeout(gorunurleriCiz, 110);
  sayfaTakip();
}

function serbestOlcek(yeni, capa) {
  D.mod = 'serbest';
  try { localStorage.setItem(LS_OLCEK, String(yeni)); } catch (e) { /* yok */ }
  olcekUygula(yeni, capa);
}

function olcekAdim(yon) {
  if (!D.belge) return;
  const yuzde = (D.olcek / PT_PX) * 100;
  const hedef = yon > 0
    ? (ADIMLAR.find((a) => a > yuzde + 0.5) || ADIMLAR[ADIMLAR.length - 1])
    : ([...ADIMLAR].reverse().find((a) => a < yuzde - 0.5) || ADIMLAR[0]);
  serbestOlcek(sinirla((hedef / 100) * PT_PX));
}

function sigdir() {
  if (!D.belge) return;
  D.mod = 'sigdir';
  try { localStorage.removeItem(LS_OLCEK); } catch (e) { /* yok */ }
  olcekUygula(sigdirOlcegi());
}

function gorunurlukDegisti(girdiler) {
  for (const g of girdiler) {
    const s = D.belge && D.belge.sayfalar[Number(g.target.dataset.no) - 1];
    if (!s || s.el !== g.target) continue;
    s.gorunur = g.isIntersecting;
    if (s.gorunur) sayfaCiz(s);
  }
}

function gorunurleriCiz() {
  if (!D.belge) return;
  for (const s of D.belge.sayfalar) if (s.gorunur) sayfaCiz(s);
}

async function sayfaCiz(s) {
  const olcek = D.olcek;
  if (!D.acik || s.cizili === olcek || s.cizilen === olcek) return;
  if (s.gorev) s.gorev.cancel();
  const gorunum = s.sayfa.getViewport({ scale: olcek });
  let oran = window.devicePixelRatio || 1;
  if (gorunum.width * gorunum.height * oran * oran > EN_COK_PIKSEL) {
    oran = Math.sqrt(EN_COK_PIKSEL / (gorunum.width * gorunum.height));
  }
  const tuval = document.createElement('canvas');
  tuval.width = Math.max(1, Math.floor(gorunum.width * oran));
  tuval.height = Math.max(1, Math.floor(gorunum.height * oran));
  tuval.setAttribute('aria-hidden', 'true');
  // Her çizim yeni tuvale yapılır: pdf.js 6 aynı tuvale eşzamanlı iki çizime izin vermez ve
  // eski tuval yenisi hazır olana dek ekranda (esneyerek) kalır
  const gorev = s.sayfa.render({
    canvas: tuval,
    viewport: gorunum,
    transform: oran !== 1 ? [oran, 0, 0, oran, 0, 0] : null,
  });
  s.gorev = gorev;
  s.cizilen = olcek;
  try {
    await gorev.promise;
  } catch (err) {
    if (!err || err.name !== 'RenderingCancelledException') console.warn('Sayfa çizilemedi:', s.no, err);
    return;
  } finally {
    if (s.gorev === gorev) { s.gorev = null; s.cizilen = 0; }
  }
  if (!s.el || !s.el.isConnected) { tuval.width = 0; tuval.height = 0; return; }
  const eski = s.el.querySelector('canvas');
  s.el.prepend(tuval);
  if (eski) { eski.remove(); eski.width = 0; eski.height = 0; }
  s.cizili = olcek;
  s.piksel = tuval.width * tuval.height;
  s.sira = ++D.sira;
  tuvalSinirla();
}

// Çok sayfalı belgede bellek şişmesin: toplam piksel bütçeyi (ya da tuval sayısı sınırı)
// aşınca görünmeyen en eski çizimler bırakılır
function tuvalSinirla() {
  const b = D.belge;
  if (!b) return;
  const cizili = b.sayfalar.filter((s) => s.cizili);
  let toplam = cizili.reduce((t, s) => t + s.piksel, 0);
  let fazla = cizili.length - EN_COK_TUVAL;
  for (const s of cizili.filter((x) => !x.gorunur).sort((a, c) => a.sira - c.sira)) {
    if (fazla <= 0 && toplam <= TUVAL_BUTCESI) break;
    const c = s.el.querySelector('canvas');
    if (c) { c.remove(); c.width = 0; c.height = 0; }
    toplam -= s.piksel;
    s.cizili = 0;
    s.piksel = 0;
    fazla--;
  }
}

function tuvalleriBosalt() {
  if (!D.belge) return;
  clearTimeout(D.cizimZamani);
  for (const s of D.belge.sayfalar) {
    if (s.gorev) s.gorev.cancel();
    const c = s.el && s.el.querySelector('canvas');
    if (c) { c.remove(); c.width = 0; c.height = 0; }
    s.cizili = 0;
    s.piksel = 0;
    s.gorunur = false;
  }
}

// ---------------------------------------------------------------------------
// Gezinme ve vurgu
// ---------------------------------------------------------------------------
// Geçerli sayfa: görünür alanda en çok yer kaplayan sayfa (vurgu 3. sayfanın ortasındayken
// üstte 2. sayfanın dibi görünse de gösterge 3 der)
function sayfaTakip() {
  const b = D.belge;
  if (!b) return;
  const kap = D.el.sayfalar;
  const ust = kap.scrollTop, alt = ust + kap.clientHeight;
  let no = 1, enCok = -1;
  for (const s of b.sayfalar) {
    const sUst = sayfaUst(s), sAlt = sUst + s.el.clientHeight;
    if (sUst > alt) break;
    const gorunen = Math.min(sAlt, alt) - Math.max(sUst, ust);
    if (gorunen > enCok + 1) { enCok = gorunen; no = s.no; }
  }
  if (no === D.gecerli) return;
  D.gecerli = no;
  if (document.activeElement !== D.el.sayfaNo) D.el.sayfaNo.value = String(no);
  aracDurumu();
}

function sayfayaGit(no) {
  const b = D.belge;
  if (!b || !Number.isFinite(no)) { D.el.sayfaNo.value = String(D.gecerli || 1); return; }
  D.hedef = null;
  const s = b.sayfalar[Math.min(b.sayfalar.length, Math.max(1, no)) - 1];
  D.el.sayfalar.scrollTo({ top: Math.max(0, sayfaUst(s) - KENAR), behavior: AZ_HAREKET.matches ? 'auto' : 'smooth' });
  D.el.sayfaNo.value = String(s.no);
}

function aracDurumu() {
  const e = D.el, b = D.belge;
  const var_ = !!b;
  e.sayfaNo.disabled = !var_;
  // Düğmeler adım dizisinin uçlarında durur (tekerlekle daha da küçültülebilir)
  const yuzde = (D.olcek / PT_PX) * 100;
  e.uzak.disabled = !var_ || yuzde <= ADIMLAR[0] + 0.5;
  e.yakin.disabled = !var_ || yuzde >= ADIMLAR[ADIMLAR.length - 1] - 0.5;
  e.sigdir.disabled = !var_;
  e.onceki.disabled = !var_ || D.gecerli <= 1;
  e.sonraki.disabled = !var_ || D.gecerli >= b.sayfalar.length;
  if (!var_) { e.sayfaSay.textContent = '/ –'; e.sayfaNo.value = ''; e.yuzde.textContent = '%–'; }
}

function sayfaEtiketleri() {
  const b = D.belge;
  if (!b) return;
  const n = b.sayfalar.length;
  const vurgulu = new Set(D.cizilen.map((k) => k.s));
  for (const s of b.sayfalar) {
    s.el.setAttribute('aria-label', `Sayfa ${s.no} / ${n}` + (vurgulu.has(s.no) ? ' · seçili kayıt bu sayfada' : ''));
  }
}

/** Kutuları çizer; kaydir ise kutulara kaydırır ve kısa bir nabızla dikkat çeker. */
function vurgula(kaydir) {
  const b = D.belge;
  if (!b) return;
  D.el.tuval.querySelectorAll('.kp-vurgu').forEach((v) => v.remove());
  const kapali = vurguKapali(b);
  const kutular = kapali ? [] : kutulariBirlestir(D.kutular.filter((k) => b.sayfalar[k.s - 1]))
    .map((k) => kutuKirp(k, b.sayfalar[k.s - 1].w, b.sayfalar[k.s - 1].h)).filter(Boolean);   // sayfanın dışına taşmasın
  for (const k of kutular) {
    const s = b.sayfalar[k.s - 1];
    const [x, y, w, h] = k.k;
    const v = document.createElement('div');
    v.className = 'kp-vurgu';
    v.style.left = (x / s.w) * 100 + '%';
    v.style.top = (y / s.h) * 100 + '%';
    v.style.width = (w / s.w) * 100 + '%';
    v.style.height = (h / s.h) * 100 + '%';
    s.el.appendChild(v);
  }
  D.cizilen = kutular;
  sayfaEtiketleri();
  if (!kaydir) return;
  if (!kutular.length) {
    D.hedef = null;
    D.el.sayfalar.scrollTo({ top: 0, left: 0 });
    if (kapali && D.kref) duyur(`${krefEtiketi(D.kref)}: PDF bu kayıtla eşleşmiyor olabilir; yeri gösterilmiyor.`);
    else duyur(D.kref ? `${krefEtiketi(D.kref)}: belgedeki yeri gösterilemiyor; belgenin tamamı açıldı.`
      : `Belge açıldı, ${b.sayfalar.length} sayfa.`);
    return;
  }
  D.hedef = kutular;
  kutularaKaydir(kutular);
  // Hedef sayfa öncelikli çizilsin (gözlemci kaydırma bitince de yakalar)
  sayfaCiz(b.sayfalar[kutular[0].s - 1]);
  if (!AZ_HAREKET.matches) {
    D.el.tuval.querySelectorAll('.kp-vurgu').forEach((v) => {
      v.classList.remove('nabiz');
      void v.offsetWidth;            // animasyon yeniden başlasın
      v.classList.add('nabiz');
    });
  }
  duyur(`${krefEtiketi(D.kref)} vurgulandı, ${sayfaAraligi(kutular).replace('s.', 'sayfa')}.`);
}

// Tüm kutuları (sayfaya taşan kayıtta iki sayfadaki parçaları) birlikte ortalar; sığmazsa
// ilk parçayı görünür alanın üst çeyreğine getirir
function kutularaKaydir(kutular) {
  const b = D.belge, o = D.olcek, kap = D.el.sayfalar;
  let ust = Infinity, alt = -Infinity, sol = Infinity, sag = -Infinity;
  for (const k of kutular) {
    const s = b.sayfalar[k.s - 1];
    const [x, y, w, h] = k.k;
    ust = Math.min(ust, sayfaUst(s) + y * o);
    alt = Math.max(alt, sayfaUst(s) + (y + h) * o);
    sol = Math.min(sol, sayfaSol(s) + x * o);
    sag = Math.max(sag, sayfaSol(s) + (x + w) * o);
  }
  const ilk = kutular[0];
  const ilkUst = sayfaUst(b.sayfalar[ilk.s - 1]) + ilk.k[1] * o;
  const yH = kap.clientHeight, yW = kap.clientWidth;
  const top = alt - ust <= yH - 4 * KENAR ? ust - (yH - (alt - ust)) / 2 : ilkUst - Math.max(2 * KENAR, yH / 4);
  const left = sag - sol <= yW - 2 * KENAR ? sol - (yW - (sag - sol)) / 2 : sol - 2 * KENAR;
  kap.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: AZ_HAREKET.matches ? 'auto' : 'smooth' });
}
