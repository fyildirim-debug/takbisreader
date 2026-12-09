// Belge ayrıntısının PDF görüntüleyicisi: arşivdeki PDF'i pdf.js ile çizer; sayfa küçük
// resimleri, yakınlaştırma, sayfa gezinme ve kaynak kutusu vurgusu.
//
// pdf.js ve kutu yardımcıları kaynak paneli işinden gelir ve ana sayfayla PAYLAŞILIR:
//   /js/pdfjs.mjs       → pdfjsYukle(), GUVENLI_SECENEK (worker adresi, eval kapalı, XFA kapalı)
//   /js/kaynak-kutu.mjs → krefCoz, kutulariBirlestir, kutuKirp, sayfaAraligi
// İkisi de DİNAMİK içe aktarılır: görüntüleyici yüklenemese bile panelin geri kalanı
// (liste, özet, okunan veri) çalışır ve tarayıcının kendi görüntüleyicisine bağlantı verilir.
//
// PDF baytları /api/admin/belgeler/:id/pdf'ten oturum çereziyle alınır (her erişim
// sunucunun denetim kaydına yazılır). Sayfa her temada beyazdır (DESIGN.md belge adası);
// vurgu rengi de temadan bağımsızdır.
//
// Kutu = { s: sayfa (1 tabanlı), k: [x, y, w, h] } pt, SOL ÜST orijinli. Vurgu sayfa
// kutusuna göre YÜZDE ile konumlanır, böylece her yakınlaştırmada kendiliğinden ölçeklenir.
import { h, ikon, bosDurum, duyur, azHareket, sayi } from './ortak.js';
import * as API from './api.js';

const PT_PX = 96 / 72;                      // %100 = gerçek boyut
const ADIMLAR = [25, 33, 50, 67, 75, 90, 100, 125, 150, 175, 200, 250, 300];
const EN_AZ = 0.2, EN_COK = 4;
const KENAR = 16;
const DOKUNMATIK = window.matchMedia('(pointer: coarse)').matches;
const EN_COK_PIKSEL = DOKUNMATIK ? 5.2e6 : 12e6;
const EN_COK_TUVAL = 10;
const KUCUK_EN = 84;

const sinirla = (o) => Math.min(EN_COK, Math.max(EN_AZ, o));

/**
 * @param {{ id: string, dosyaAdi: string, sayfaSayisi?: number }} o
 * @returns {{ kok: HTMLElement, ac(): Promise<void>, vurgula(kutular, secenek?): void,
 *   kayitAraligi(aralik: [number, number] | null): void, krefGoster(veri, kref, etiket): Promise<object>, temizle(): void }}
 */
export function goruntuleyiciKur({ id, dosyaAdi, sayfaSayisi = 0 }) {
  const V = {
    acildi: false, kapandi: false, modul: null, kutu: null, gorev: null, pdf: null,
    sayfalar: [], olcek: 1, mod: 'sigdir', gecerli: 0, gozlemci: null, kucukGozlemci: null,
    vurgu: [], bekleyen: null, aralik: null, sira: 0, cizimZamani: 0, denetci: new AbortController(),
    kucukAcik: true,
    deneme: 0,     // modül yüklenemediyse yeniden denemede önbelleği aşmak için
    hedef: null,   // görünümün bağlı olduğu vurgu: kullanıcı kendisi kaydırana dek ölçek değişince yeniden ortalanır
  };

  // --- iskelet
  const dugme = (ad, etiket, fn, ek = {}) => {
    const d = h('button', { type: 'button', class: ['ikon-dugme', 'kucuk', ek.sinif], 'aria-label': etiket, title: ek.title || etiket, on: { click: fn } }, ikon(ad));
    if (ek.pressed !== undefined) d.setAttribute('aria-pressed', String(ek.pressed));
    return d;
  };
  const el = {};
  el.kucukDugme = dugme('kucuk', 'Sayfa küçük resimleri', () => kucukDegistir(), { pressed: true, sinif: 'yalniz-genis' });
  el.onceki = dugme('sol', 'Önceki sayfa', () => sayfayaGit(V.gecerli - 1));
  el.sonraki = dugme('sag', 'Sonraki sayfa', () => sayfayaGit(V.gecerli + 1));
  el.sayfaNo = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Sayfa numarası', value: '1' });
  el.sayfaSay = h('span', { 'aria-hidden': 'true', text: '/ –' });
  el.uzak = dugme('minus', 'Uzaklaştır', () => olcekAdim(-1), { title: 'Uzaklaştır (−)' });
  el.yakin = dugme('plus', 'Yakınlaştır', () => olcekAdim(1), { title: 'Yakınlaştır (+)' });
  el.yuzde = h('span', { class: 'pg-yuzde', 'aria-live': 'off', title: 'Yakınlaştırma (gerçek boyuta göre)', text: '%–' });
  el.sigdir = dugme('sigdir', 'Sayfa genişliğine sığdır', () => sigdir(), { pressed: true, title: 'Genişliğe sığdır (0)' });
  el.kayit = h('span', { class: 'rozet mor pg-kayit', hidden: true });
  el.yeniSekme = h('a', { class: 'ikon-dugme kucuk', href: API.pdfAdresi(id), target: '_blank', rel: 'noopener', 'aria-label': 'PDF’i yeni sekmede aç', title: 'PDF’i yeni sekmede aç' }, ikon('dis'));
  el.arac = h('div', { class: 'pg-arac', role: 'toolbar', 'aria-label': 'PDF araçları' },
    el.kucukDugme, h('span', { class: 'ayir yalniz-genis', 'aria-hidden': 'true' }),
    el.onceki, h('span', { class: 'pg-sayfa-no' }, el.sayfaNo, el.sayfaSay), el.sonraki,
    h('span', { class: 'ayir', 'aria-hidden': 'true' }),
    el.uzak, el.yuzde, el.yakin, el.sigdir,
    h('span', { class: 'bosluk' }), el.kayit, el.yeniSekme);
  el.kucukler = h('nav', { class: 'pg-kucukler', 'aria-label': 'Sayfa küçük resimleri' });
  el.tuval = h('div', { class: 'pg-tuval' });
  el.sayfalar = h('div', { class: 'pg-sayfalar', tabindex: '0', 'aria-label': `${dosyaAdi || 'PDF'} sayfaları` }, el.tuval);
  el.not = h('div', { class: 'pg-not' }, ikon('lock'), h('span', null, 'Şifreli arşivden açıldı; her görüntüleme ', h('b', { text: 'denetim kaydına' }), ' yazılır.'));
  el.not.hidden = true;
  const kok = h('section', { class: 'pg', 'aria-label': 'PDF görüntüleyici' },
    el.arac, h('div', { class: 'pg-govde' }, el.kucukler, el.sayfalar), el.not);

  // Küçük resim şeridi: kullanıcının seçimi saklanır; seçim yoksa bölme genişse açık, darsa kapalı
  // (dar bölmede şerit sayfanın kendisinden yer çalar)
  let kucukTercih = null;
  try { kucukTercih = localStorage.getItem('takbis_admin_kucuk'); } catch (e) { /* yok */ }
  V.kucukAcik = kucukTercih ? kucukTercih !== 'kapali' : true;
  kucukYansit();
  aracDurumu();
  yukleniyor();

  // --- olaylar
  el.sayfaNo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sayfayaGit(parseInt(el.sayfaNo.value, 10)); } });
  el.sayfaNo.addEventListener('change', () => sayfayaGit(parseInt(el.sayfaNo.value, 10)));
  el.sayfaNo.addEventListener('blur', () => { el.sayfaNo.value = String(V.gecerli || 1); });
  let takip = false;
  el.sayfalar.addEventListener('scroll', () => {
    if (takip) return;
    takip = true;
    requestAnimationFrame(() => { takip = false; sayfaTakip(); });
  }, { passive: true });
  // Kullanıcı kendisi kaydırınca görünüm artık vurguya bağlı değildir (scroll olayı programlı
  // kaydırmada da geldiği için girdi olaylarına bakılır)
  const birak = () => { V.hedef = null; };
  for (const ad of ['wheel', 'touchstart', 'pointerdown']) el.sayfalar.addEventListener(ad, birak, { passive: true });
  el.sayfalar.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home$|End$| $)/.test(e.key)) birak(); });
  el.sayfalar.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !V.pdf) return;
    e.preventDefault();
    const r = el.sayfalar.getBoundingClientRect();
    serbestOlcek(sinirla(V.olcek * Math.exp(-e.deltaY * 0.0025)), noktaAl(e.clientX - r.left, e.clientY - r.top));
  }, { passive: false });
  kok.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); olcekAdim(1); }
    else if (e.key === '-' || e.key === '_' || e.key === '−') { e.preventDefault(); olcekAdim(-1); }
    else if (e.key === '0') { e.preventDefault(); sigdir(); }
  });
  let rz = 0;
  const boyutGozlemci = new ResizeObserver(() => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!V.pdf || V.kapandi) return;
      if (V.mod === 'sigdir') {
        const y = sigdirOlcegi();
        if (Math.abs(y - V.olcek) / V.olcek > 0.005) { olcekUygula(y); return; }
      }
      if (V.hedef) kutularaKaydir(V.hedef, false);
    }, 90);
  });
  boyutGozlemci.observe(el.sayfalar);

  // -------------------------------------------------------------------------
  function yukleniyor() {
    el.tuval.replaceChildren(h('div', { class: 'pg-orta', role: 'status' },
      h('div', { class: 'pg-yukleniyor' }, h('span', { class: 'donen', 'aria-hidden': 'true' }), h('span', { text: 'Belge açılıyor…' }))));
  }

  function hataGoster(tur, hata) {
    if (V.gozlemci) { V.gozlemci.disconnect(); V.gozlemci = null; }
    const tekrar = h('button', { type: 'button', class: 'dugme', on: { click: () => { V.acildi = false; ac(); } } }, ikon('refresh'), 'Tekrar dene');
    const disari = h('a', { class: 'dugme', href: API.pdfAdresi(id), target: '_blank', rel: 'noopener' }, ikon('dis'), 'Tarayıcıda aç');
    let icerik;
    if (tur === 'modul') {
      icerik = bosDurum({ ikon: 'warn', hata: true, kucuk: true, baslik: 'PDF görüntüleyici yüklenemedi', baslikEtiketi: 'h3',
        aciklama: 'Belgenin kendisinde sorun yok. Bağlantıyı denetleyip yeniden deneyin ya da PDF’i tarayıcının kendi görüntüleyicisinde açın.',
        eylem: h('div', { class: 'sayfa-eylem' }, tekrar, disari) });
    } else if (hata && (hata.durum === 404 || hata.durum === 410)) {
      icerik = bosDurum({ ikon: 'arsiv', kucuk: true, baslik: 'PDF arşivde yok', baslikEtiketi: 'h3',
        aciklama: 'Saklama süresi dolmuş ya da belge silinmiş olabilir. Okuma çıktısı yandaki panelde görünmeye devam eder.' });
    } else if (hata && hata.name === 'PasswordException') {
      icerik = bosDurum({ ikon: 'lock', kucuk: true, baslik: 'PDF parola korumalı', baslikEtiketi: 'h3', aciklama: 'Bu belge parolasız açılamıyor.', eylem: disari });
    } else if (hata && /InvalidPDF|FormatError/.test(hata.name || '')) {
      icerik = bosDurum({ ikon: 'warn', hata: true, kucuk: true, baslik: 'PDF bozuk ya da geçersiz', baslikEtiketi: 'h3', aciklama: 'pdf.js dosyayı açamadı. Tarayıcının kendi görüntüleyicisini deneyebilirsiniz.', eylem: disari });
    } else {
      icerik = bosDurum({ ikon: 'warn', hata: true, kucuk: true, baslik: 'PDF açılamadı', baslikEtiketi: 'h3',
        aciklama: (hata && hata.message) || 'Beklenmeyen bir hata oluştu.', eylem: h('div', { class: 'sayfa-eylem' }, tekrar, disari) });
    }
    el.tuval.replaceChildren(h('div', { class: 'pg-orta' }, icerik));
    aracDurumu();
  }

  async function ac() {
    if (V.acildi || V.kapandi) return;
    V.acildi = true;
    yukleniyor();
    let modul, kutu;
    // Tarayıcı başarısız dinamik import'u önbellekte tutabilir: yeniden denemede adres değişir
    const ek = V.deneme ? `?yeniden=${V.deneme}` : '';
    try {
      [modul, kutu] = await Promise.all([import('/js/pdfjs.mjs' + ek), import('/js/kaynak-kutu.mjs' + ek)]);
    } catch (e) {
      if (V.kapandi) return;
      console.error('PDF görüntüleyici modülleri yüklenemedi:', e);
      V.deneme++;
      hataGoster('modul', e);
      return;
    }
    V.modul = modul;
    V.kutu = kutu;
    if (!kucukTercih && kok.clientWidth && kok.clientWidth < 680) { V.kucukAcik = false; kucukYansit(); }
    let veri;
    try {
      const yanit = await API.api(API.pdfAdresi(id), { ham: true, signal: V.denetci.signal });
      veri = new Uint8Array(await yanit.arrayBuffer());
    } catch (e) {
      if (V.kapandi || (e && e.name === 'AbortError')) return;
      hataGoster('pdf', e);
      return;
    }
    if (V.kapandi) return;
    try {
      let pdfjs;
      try { pdfjs = await modul.pdfjsYukle(); } catch (e) { e.modul = true; throw e; }
      V.gorev = pdfjs.getDocument({ data: veri, ...modul.GUVENLI_SECENEK });
      const pdf = await V.gorev.promise;
      if (V.kapandi) { V.gorev.destroy().catch(() => {}); return; }
      V.pdf = pdf;
      V.sayfalar = await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
        const sayfa = await pdf.getPage(i + 1);
        const g = sayfa.getViewport({ scale: 1 });
        return { no: i + 1, sayfa, w: g.width, h: g.height, el: null, kucuk: null, cizili: 0, cizilen: 0, piksel: 0, gorev: null, gorunur: false, sira: 0, kucukCizildi: false };
      }));
      if (V.kapandi) return;
      sayfalariKur();
      kucukYansit();
      el.not.hidden = false;
      if (V.bekleyen) { const b = V.bekleyen; V.bekleyen = null; vurgula(b.kutular, b.secenek); }
      else if (V.aralik) kayitAraligi(V.aralik);
      duyur(`PDF açıldı, ${V.sayfalar.length} sayfa.`);
    } catch (e) {
      if (V.kapandi) return;
      console.error('PDF açılamadı:', e);
      hataGoster(e && e.modul ? 'modul' : 'pdf', e);
    }
  }

  // -------------------------------------------------------------------------
  // Sayfalar
  function sayfalariKur() {
    el.tuval.replaceChildren();
    el.kucukler.replaceChildren();
    if (V.gozlemci) V.gozlemci.disconnect();
    if (V.kucukGozlemci) V.kucukGozlemci.disconnect();
    V.gozlemci = new IntersectionObserver(gorunurluk, { root: el.sayfalar, rootMargin: '100% 0px' });
    V.kucukGozlemci = new IntersectionObserver(kucukGorunurluk, { root: el.kucukler, rootMargin: '200px 0px' });
    const n = V.sayfalar.length;
    for (const s of V.sayfalar) {
      s.el = h('div', { class: 'pg-sayfa', role: 'img', 'aria-label': `Sayfa ${s.no} / ${n}`, dataset: { no: String(s.no) } });
      el.tuval.appendChild(s.el);
      V.gozlemci.observe(s.el);
      const kr = h('span', { class: 'kr' });
      kr.style.height = Math.round((KUCUK_EN * s.h) / s.w) + 'px';
      s.kucuk = h('button', { type: 'button', class: 'pg-kucuk', 'aria-label': `Sayfa ${s.no}`, dataset: { no: String(s.no) }, on: { click: () => sayfayaGit(s.no) } },
        kr, h('span', { text: String(s.no) }));
      el.kucukler.appendChild(s.kucuk);
      V.kucukGozlemci.observe(s.kucuk);
    }
    el.sayfaSay.textContent = `/ ${n}`;
    V.mod = 'sigdir';
    boyutlariYaz(sigdirOlcegi());
    V.gecerli = 0;
    sayfaTakip();
    aracDurumu();
  }

  function sigdirOlcegi() {
    if (!V.sayfalar.length) return 1;
    const gen = el.sayfalar.clientWidth - 2 * KENAR - 2;
    return sinirla(gen / Math.max(...V.sayfalar.map((s) => s.w)));
  }

  function boyutlariYaz(olcek) {
    V.olcek = olcek;
    for (const s of V.sayfalar) {
      s.el.style.width = (s.w * olcek).toFixed(2) + 'px';
      s.el.style.height = (s.h * olcek).toFixed(2) + 'px';
    }
    el.yuzde.textContent = '%' + Math.round((olcek / PT_PX) * 100);
    el.sigdir.setAttribute('aria-pressed', String(V.mod === 'sigdir'));
    aracDurumu();
  }

  const sayfaUst = (s) => s.el.offsetTop;
  const sayfaSol = (s) => s.el.offsetLeft;

  function noktaAl(ox, oy) {
    if (!V.sayfalar.length) return null;
    const kap = el.sayfalar;
    const y = kap.scrollTop + oy;
    let s = V.sayfalar[0];
    for (const x of V.sayfalar) { if (sayfaUst(x) <= y) s = x; else break; }
    return { s, x: (kap.scrollLeft + ox - sayfaSol(s)) / V.olcek, y: (y - sayfaUst(s)) / V.olcek, ox, oy };
  }

  function olcekUygula(yeni, capa) {
    if (!V.pdf) return;
    const kap = el.sayfalar;
    const vurguya = !capa && V.hedef;
    const nokta = vurguya ? null : (capa || noktaAl(kap.clientWidth / 2, kap.clientHeight / 2));
    boyutlariYaz(yeni);
    if (vurguya) kutularaKaydir(V.hedef, false);
    else if (nokta) {
      kap.scrollLeft = sayfaSol(nokta.s) + nokta.x * yeni - nokta.ox;
      kap.scrollTop = sayfaUst(nokta.s) + nokta.y * yeni - nokta.oy;
    }
    clearTimeout(V.cizimZamani);
    V.cizimZamani = setTimeout(gorunurleriCiz, 110);
    sayfaTakip();
  }
  function serbestOlcek(yeni, capa) { V.mod = 'serbest'; olcekUygula(yeni, capa); }
  function olcekAdim(yon) {
    if (!V.pdf) return;
    const yuzde = (V.olcek / PT_PX) * 100;
    const hedef = yon > 0
      ? (ADIMLAR.find((a) => a > yuzde + 0.5) || ADIMLAR[ADIMLAR.length - 1])
      : ([...ADIMLAR].reverse().find((a) => a < yuzde - 0.5) || ADIMLAR[0]);
    serbestOlcek(sinirla((hedef / 100) * PT_PX));
    duyur(`Yakınlaştırma yüzde ${hedef}`);
  }
  function sigdir() {
    if (!V.pdf) return;
    V.mod = 'sigdir';
    olcekUygula(sigdirOlcegi());
  }

  function gorunurluk(girdiler) {
    for (const g of girdiler) {
      const s = V.sayfalar[Number(g.target.dataset.no) - 1];
      if (!s || s.el !== g.target) continue;
      s.gorunur = g.isIntersecting;
      if (s.gorunur) sayfaCiz(s);
    }
  }
  function gorunurleriCiz() { for (const s of V.sayfalar) if (s.gorunur) sayfaCiz(s); }

  async function sayfaCiz(s) {
    const olcek = V.olcek;
    if (V.kapandi || s.cizili === olcek || s.cizilen === olcek) return;
    if (s.gorev) s.gorev.cancel();
    const gorunum = s.sayfa.getViewport({ scale: olcek });
    let oran = window.devicePixelRatio || 1;
    if (gorunum.width * gorunum.height * oran * oran > EN_COK_PIKSEL) oran = Math.sqrt(EN_COK_PIKSEL / (gorunum.width * gorunum.height));
    const tuval = document.createElement('canvas');
    tuval.width = Math.max(1, Math.floor(gorunum.width * oran));
    tuval.height = Math.max(1, Math.floor(gorunum.height * oran));
    tuval.setAttribute('aria-hidden', 'true');
    const gorev = s.sayfa.render({ canvas: tuval, viewport: gorunum, transform: oran !== 1 ? [oran, 0, 0, oran, 0, 0] : null });
    s.gorev = gorev;
    s.cizilen = olcek;
    try {
      await gorev.promise;
    } catch (e) {
      if (!e || e.name !== 'RenderingCancelledException') console.warn('Sayfa çizilemedi:', s.no, e);
      return;
    } finally {
      if (s.gorev === gorev) { s.gorev = null; s.cizilen = 0; }
    }
    if (V.kapandi || !s.el.isConnected) { tuval.width = 0; tuval.height = 0; return; }
    const eski = s.el.querySelector('canvas');
    s.el.prepend(tuval);
    if (eski) { eski.remove(); eski.width = 0; eski.height = 0; }
    s.cizili = olcek;
    s.piksel = tuval.width * tuval.height;
    s.sira = ++V.sira;
    tuvalSinirla();
  }

  // Bellek: görünmeyen en eski çizimler bırakılır
  function tuvalSinirla() {
    const cizili = V.sayfalar.filter((s) => s.cizili);
    let fazla = cizili.length - EN_COK_TUVAL;
    for (const s of cizili.filter((x) => !x.gorunur).sort((a, b) => a.sira - b.sira)) {
      if (fazla <= 0) break;
      const c = s.el.querySelector('canvas');
      if (c) { c.remove(); c.width = 0; c.height = 0; }
      s.cizili = 0; s.piksel = 0;
      fazla--;
    }
  }

  // Küçük resimler (yalnız görünürken, bir kez)
  function kucukGorunurluk(girdiler) {
    for (const g of girdiler) {
      if (!g.isIntersecting) continue;
      const s = V.sayfalar[Number(g.target.dataset.no) - 1];
      if (s && !s.kucukCizildi) kucukCiz(s);
    }
  }
  async function kucukCiz(s) {
    s.kucukCizildi = true;
    const oran = Math.min(2, window.devicePixelRatio || 1);
    const olcek = (KUCUK_EN / s.w) * oran;
    const gorunum = s.sayfa.getViewport({ scale: olcek });
    const tuval = document.createElement('canvas');
    tuval.width = Math.floor(gorunum.width);
    tuval.height = Math.floor(gorunum.height);
    tuval.setAttribute('aria-hidden', 'true');
    try { await s.sayfa.render({ canvas: tuval, viewport: gorunum }).promise; } catch (e) { s.kucukCizildi = false; return; }
    if (V.kapandi) return;
    s.kucuk.querySelector('.kr').prepend(tuval);
  }

  function kucukDegistir() {
    V.kucukAcik = !V.kucukAcik;
    try { localStorage.setItem('takbis_admin_kucuk', V.kucukAcik ? 'acik' : 'kapali'); } catch (e) { /* yok */ }
    kucukYansit();
  }
  function kucukYansit() {
    el.kucukler.hidden = !V.kucukAcik || !V.pdf;
    el.kucukler.classList.toggle('zorla', V.kucukAcik);
    el.kucukDugme.setAttribute('aria-pressed', String(V.kucukAcik));
  }

  // -------------------------------------------------------------------------
  // Gezinme
  function sayfaTakip() {
    if (!V.sayfalar.length) return;
    const kap = el.sayfalar;
    const ust = kap.scrollTop, alt = ust + kap.clientHeight;
    let no = 1, enCok = -1;
    for (const s of V.sayfalar) {
      const sUst = sayfaUst(s), sAlt = sUst + s.el.offsetHeight;
      if (sUst > alt) break;
      const gorunen = Math.min(sAlt, alt) - Math.max(sUst, ust);
      if (gorunen > enCok + 1) { enCok = gorunen; no = s.no; }
    }
    if (no === V.gecerli) return;
    V.gecerli = no;
    if (document.activeElement !== el.sayfaNo) el.sayfaNo.value = String(no);
    for (const s of V.sayfalar) {
      if (s.no === no) {
        s.kucuk.setAttribute('aria-current', 'true');
        if (!el.kucukler.hidden) {
          const k = s.kucuk, kap2 = el.kucukler;
          if (k.offsetTop < kap2.scrollTop || k.offsetTop + k.offsetHeight > kap2.scrollTop + kap2.clientHeight) {
            kap2.scrollTo({ top: k.offsetTop - kap2.clientHeight / 3, behavior: azHareket() ? 'auto' : 'smooth' });
          }
        }
      } else s.kucuk.removeAttribute('aria-current');
    }
    aracDurumu();
  }

  function sayfayaGit(no) {
    if (!V.pdf || !Number.isFinite(no)) { el.sayfaNo.value = String(V.gecerli || 1); return; }
    V.hedef = null;
    const s = V.sayfalar[Math.min(V.sayfalar.length, Math.max(1, no)) - 1];
    el.sayfalar.scrollTo({ top: Math.max(0, sayfaUst(s) - KENAR), behavior: azHareket() ? 'auto' : 'smooth' });
    el.sayfaNo.value = String(s.no);
  }

  function aracDurumu() {
    const var_ = !!V.pdf;
    const yuzde = (V.olcek / PT_PX) * 100;
    el.sayfaNo.disabled = !var_;
    el.uzak.disabled = !var_ || yuzde <= ADIMLAR[0] + 0.5;
    el.yakin.disabled = !var_ || yuzde >= ADIMLAR[ADIMLAR.length - 1] - 0.5;
    el.sigdir.disabled = !var_;
    el.onceki.disabled = !var_ || V.gecerli <= 1;
    el.sonraki.disabled = !var_ || V.gecerli >= V.sayfalar.length;
    if (!var_) { el.sayfaSay.textContent = sayfaSayisi ? `/ ${sayi(sayfaSayisi)}` : '/ –'; el.yuzde.textContent = '%–'; }
  }

  // -------------------------------------------------------------------------
  // Vurgu
  /**
   * Kutuları çizer. kutular boşsa vurgu kalkar. secenek: { kaydir = true, etiket }
   */
  function vurgula(kutular, secenek = {}) {
    const { kaydir = true, etiket = '' } = secenek;
    if (!V.pdf || !V.kutu) { V.bekleyen = { kutular, secenek }; return; }
    el.tuval.querySelectorAll('.pg-vurgu').forEach((v) => v.remove());
    el.kucukler.querySelectorAll('.kr-vurgu').forEach((v) => v.remove());
    const { kutulariBirlestir, kutuKirp, sayfaAraligi } = V.kutu;
    const cizilen = kutulariBirlestir((kutular || []).filter((k) => V.sayfalar[k.s - 1]))
      .map((k) => kutuKirp(k, V.sayfalar[k.s - 1].w, V.sayfalar[k.s - 1].h)).filter(Boolean);
    for (const k of cizilen) {
      const s = V.sayfalar[k.s - 1];
      const [x, y, w, hh] = k.k;
      const yuzdeKonum = (d) => {
        d.style.left = (x / s.w) * 100 + '%';
        d.style.top = (y / s.h) * 100 + '%';
        d.style.width = (w / s.w) * 100 + '%';
        d.style.height = (hh / s.h) * 100 + '%';
        return d;
      };
      s.el.appendChild(yuzdeKonum(h('div', { class: 'pg-vurgu' })));
      s.kucuk.querySelector('.kr').appendChild(yuzdeKonum(h('span', { class: 'kr-vurgu' })));
    }
    V.vurgu = cizilen;
    if (!kaydir) { if (!cizilen.length) V.hedef = null; return; }
    if (!cizilen.length) {
      V.hedef = null;
      if (etiket) duyur(`${etiket}: belgedeki yeri bilinmiyor.`);
      return;
    }
    V.hedef = cizilen;
    kutularaKaydir(cizilen);
    sayfaCiz(V.sayfalar[cizilen[0].s - 1]);
    if (!azHareket()) {
      el.tuval.querySelectorAll('.pg-vurgu').forEach((v) => { v.classList.remove('nabiz'); void v.offsetWidth; v.classList.add('nabiz'); });
    }
    duyur(`${etiket ? etiket + ' ' : ''}vurgulandı, ${sayfaAraligi(cizilen).replace('s.', 'sayfa')}.`);
  }

  function kutularaKaydir(kutular, yumusak = true) {
    const o = V.olcek, kap = el.sayfalar;
    if (!kap.clientHeight) return;   // bölme gizli (dar ekranda Analiz açık): görünür olunca yeniden ortalanır
    let ust = Infinity, alt = -Infinity, sol = Infinity, sag = -Infinity;
    for (const k of kutular) {
      const s = V.sayfalar[k.s - 1];
      const [x, y, w, hh] = k.k;
      ust = Math.min(ust, sayfaUst(s) + y * o);
      alt = Math.max(alt, sayfaUst(s) + (y + hh) * o);
      sol = Math.min(sol, sayfaSol(s) + x * o);
      sag = Math.max(sag, sayfaSol(s) + (x + w) * o);
    }
    const yH = kap.clientHeight, yW = kap.clientWidth;
    const ilk = kutular[0];
    const ilkUst = sayfaUst(V.sayfalar[ilk.s - 1]) + ilk.k[1] * o;
    const top = alt - ust <= yH - 4 * KENAR ? ust - (yH - (alt - ust)) / 2 : ilkUst - Math.max(2 * KENAR, yH / 4);
    const left = sag - sol <= yW - 2 * KENAR ? sol - (yW - (sag - sol)) / 2 : sol - 2 * KENAR;
    kap.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: yumusak && !azHareket() ? 'smooth' : 'auto' });
  }

  /** Çok kayıtlı PDF'te seçili kaydın sayfa aralığı: küçük resimlerde işaret, rozet, kaydırma */
  function kayitAraligi(aralik, { kaydir = true, etiket = '' } = {}) {
    V.aralik = Array.isArray(aralik) && aralik.length === 2 ? aralik : null;
    if (V.aralik) {
      const [a, b] = V.aralik;
      el.kayit.hidden = false;
      el.kayit.textContent = (etiket ? etiket + ' · ' : '') + (a === b ? `s. ${a}` : `s. ${a}–${b}`);
    } else el.kayit.hidden = true;
    if (!V.pdf) return;
    for (const s of V.sayfalar) s.kucuk.classList.toggle('kayitta', !!V.aralik && s.no >= V.aralik[0] && s.no <= V.aralik[1]);
    if (V.aralik && kaydir) sayfayaGit(V.aralik[0]);
  }

  /** Veri yolundan (kref) kutuları çözer ve vurgular; { kutular, neden } döner */
  async function krefGoster(veri, kref, etiket) {
    let kutu = V.kutu;
    if (!kutu) {
      try { kutu = await import('/js/kaynak-kutu.mjs'); V.kutu = kutu; } catch (e) { return { kutular: [], neden: 'modul' }; }
    }
    const cozum = kutu.krefCoz(veri, kref);
    vurgula(cozum.kutular, { kaydir: true, etiket });
    if (!V.acildi) ac();
    return cozum;
  }

  function temizle() {
    V.kapandi = true;
    V.denetci.abort();
    boyutGozlemci.disconnect();
    if (V.gozlemci) V.gozlemci.disconnect();
    if (V.kucukGozlemci) V.kucukGozlemci.disconnect();
    clearTimeout(V.cizimZamani);
    for (const s of V.sayfalar) {
      if (s.gorev) s.gorev.cancel();
      const c = s.el && s.el.querySelector('canvas');
      if (c) { c.width = 0; c.height = 0; }
    }
    if (V.gorev) V.gorev.destroy().catch(() => {});
    V.pdf = null;
  }

  return { kok, ac, vurgula, kayitAraligi, krefGoster, temizle, acildiMi: () => V.acildi };
}
