// Yönetim paneli ortak parçaları: DOM kurucu, biçimleyiciler, sözlükler ve küçük bileşenler.
//
// GÜVENLİK: arşivdeki PDF'lerden ve kullanıcı notlarından gelen hiçbir değer HTML olarak
// yorumlanmaz. Bütün metin h() ile textContent/metin düğümü olarak yazılır; panelde
// innerHTML hiç kullanılmaz (ikonlar da createElementNS ile kurulur). CSP satır içi stile
// izin vermez: konum/genişlik gibi değerler CSSOM ile (el.style.width) verilir, style
// özniteliği yazılmaz.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Öğe kurar. oz: { class, text, on: { olay: fn }, ...öznitelik }. Öznitelik değeri
 * false/null/undefined ise yazılmaz; true ise boş öznitelik olur.
 * Çocuklar: dize (metin düğümü), Node, dizi (düzleştirilir), null/false (atlanır).
 */
export function h(etiket, oz, ...cocuklar) {
  const el = document.createElement(etiket);
  if (oz) ozellikYaz(el, oz);
  ekle(el, cocuklar);
  return el;
}

function ozellikYaz(el, oz) {
  for (const [ad, deger] of Object.entries(oz)) {
    if (deger === undefined || deger === null || deger === false) continue;
    if (ad === 'class') el.className = Array.isArray(deger) ? deger.filter(Boolean).join(' ') : deger;
    else if (ad === 'text') el.textContent = String(deger);
    else if (ad === 'on') for (const [olay, fn] of Object.entries(deger)) el.addEventListener(olay, fn);
    else if (ad === 'dataset') Object.assign(el.dataset, deger);
    else if (ad === 'value' && 'value' in el) el.value = deger;
    else if (ad === 'checked' || ad === 'selected' || ad === 'disabled' || ad === 'hidden') el[ad] = !!deger;
    else el.setAttribute(ad, deger === true ? '' : String(deger));
  }
}

export function ekle(el, cocuklar) {
  for (const c of cocuklar) {
    if (c === null || c === undefined || c === false || c === true) continue;
    if (Array.isArray(c)) ekle(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
  return el;
}

/** Kabın içeriğini verilen çocuklarla değiştirir. */
export function yerlestir(kap, ...cocuklar) {
  kap.replaceChildren();
  return ekle(kap, cocuklar);
}

/** SVG öğesi (grafikler için): öznitelikler setAttribute ile. */
export function s(etiket, oz, ...cocuklar) {
  const el = document.createElementNS(SVG_NS, etiket);
  if (oz) {
    for (const [ad, deger] of Object.entries(oz)) {
      if (deger === undefined || deger === null || deger === false) continue;
      if (ad === 'class') el.setAttribute('class', Array.isArray(deger) ? deger.filter(Boolean).join(' ') : deger);
      else if (ad === 'text') el.textContent = String(deger);
      else if (ad === 'on') for (const [olay, fn] of Object.entries(deger)) el.addEventListener(olay, fn);
      else el.setAttribute(ad, String(deger));
    }
  }
  for (const c of cocuklar.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Sayfadaki <symbol id="i-…"> ikonunu basar (aria-hidden). */
export function ikon(ad, sinif) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ico' + (sinif ? ' ' + sinif : ''));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-' + ad);
  svg.appendChild(use);
  return svg;
}

// ---------------------------------------------------------------------------
// Biçimleyiciler (tr-TR, Türkiye saati)
// ---------------------------------------------------------------------------
const SAYI = new Intl.NumberFormat('tr-TR');
const SAYI1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const TARIH_SAAT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const TARIH = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });
const GUN_AY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const GUN_AY_HAFTA = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const GORELI = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });

export const sayi = (n) => (Number.isFinite(Number(n)) ? SAYI.format(Number(n)) : '—');

/** 0..1 oranı "%93,4"; 1'den büyük gelirse zaten yüzde sayılır. */
export function yuzde(x, basamak = 1) {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return '—';
  let v = Number(x);
  if (v > 1.0001) v /= 100;
  const f = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: basamak });
  return '%' + f.format(v * 100);
}

export function boyut(bayt) {
  const b = Number(bayt);
  if (!Number.isFinite(b) || b < 0) return '—';
  if (b < 1024) return `${SAYI.format(b)} B`;
  if (b < 1024 * 1024) return `${SAYI.format(Math.round(b / 1024))} KB`;
  if (b < 1024 ** 3) return `${SAYI1.format(b / 1024 / 1024)} MB`;
  return `${SAYI1.format(b / 1024 ** 3)} GB`;
}

export function sure(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v < 1000) return `${Math.round(v)} ms`;
  if (v < 60000) return `${SAYI1.format(v / 1000)} sn`;
  return `${SAYI1.format(v / 60000)} dk`;
}

/** Zaman damgası (ISO dize ya da ms) → Date; geçersizse null. */
export function zaman(t) {
  if (t === null || t === undefined || t === '') return null;
  const d = typeof t === 'number' ? new Date(t) : new Date(String(t));
  return Number.isNaN(d.getTime()) ? null : d;
}
export const tarihSaat = (t) => { const d = zaman(t); return d ? TARIH_SAAT.format(d) : '—'; };
export const tarihUzun = (t) => { const d = zaman(t); return d ? TARIH.format(d) : '—'; };

/** "3 dk önce", "dün", "4 gün önce" */
export function goreli(t, simdi = Date.now()) {
  const d = zaman(t);
  if (!d) return '—';
  const fark = (d.getTime() - simdi) / 1000;
  const mutlak = Math.abs(fark);
  if (mutlak < 45) return 'az önce';
  if (mutlak < 3600) return GORELI.format(Math.round(fark / 60), 'minute');
  if (mutlak < 86400) return GORELI.format(Math.round(fark / 3600), 'hour');
  if (mutlak < 86400 * 30) return GORELI.format(Math.round(fark / 86400), 'day');
  return TARIH.format(d);
}

/** 'YYYY-MM-DD' günü → "9 Ara" / uzun "Çarşamba, 9 Aralık" */
export function gunKisa(gun) {
  const d = zaman(String(gun) + 'T00:00:00Z');
  return d ? GUN_AY.format(d) : String(gun);
}
export function gunUzun(gun) {
  const d = zaman(String(gun) + 'T00:00:00Z');
  if (!d) return String(gun);
  const m = GUN_AY_HAFTA.format(d);
  return m.charAt(0).toLocaleUpperCase('tr') + m.slice(1);
}

/** Bugünün Türkiye tarihi 'YYYY-MM-DD' */
export function bugunGun() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// ---------------------------------------------------------------------------
// Sözlükler
// ---------------------------------------------------------------------------
export const DURUMLAR = {
  tam:      { ad: 'Tam',      ikon: 'check',  aciklama: 'Bölümler beklendiği gibi okundu' },
  kismi:    { ad: 'Kısmi',    ikon: 'warn',   aciklama: 'Belge okundu ama bir kısmı eksik' },
  bos:      { ad: 'Boş',      ikon: 'bos',    aciklama: 'Metin var ama hiçbir bölüm tanınmadı' },
  taranmis: { ad: 'Taranmış', ikon: 'tarama', aciklama: 'Metin katmanı yok (taranmış ya da fotoğraf PDF)' },
  hata:     { ad: 'Hata',     ikon: 'block',  aciklama: 'Okuma istisnayla bitti' },
};
export const DURUM_SIRASI = ['tam', 'kismi', 'bos', 'taranmis', 'hata'];

// Sunucu ad gönderirse o kullanılır (bicimAdlariniOgren); bunlar yedek
const BICIMLER = {
  webtapu: { ad: 'Web Tapu (TKGM)', kisa: 'Web Tapu' },
  'banka-garanti': { ad: 'Garanti BBVA TAKBİS raporu', kisa: 'Garanti BBVA' },
  'banka-genel': { ad: 'Banka TAKBİS raporu', kisa: 'Banka' },
  banka: { ad: 'Banka TAKBİS raporu', kisa: 'Banka' },
  'uyap-icra': { ad: 'UYAP icra TAKBİS sorgusu', kisa: 'UYAP icra' },
  'kurum-toki': { ad: 'TOKİ TAKBİS kurum raporu', kisa: 'TOKİ' },
  'kurum-vgm': { ad: 'Vakıflar Genel Müdürlüğü TAKBİS raporu', kisa: 'VGM' },
  karisik: { ad: 'Karışık biçim (çok kayıtlı)', kisa: 'Karışık' },
  bilinmiyor: { ad: 'Tanınmayan belge', kisa: 'Tanınmayan' },
};
export function bicimAdi(id, kisa = false) {
  const b = BICIMLER[id];
  if (b) return kisa ? b.kisa : b.ad;
  return id ? String(id) : '—';
}
export function bicimAdlariniOgren(liste) {
  for (const b of liste || []) {
    if (!b || !b.bicim || !b.ad) continue;
    const eski = BICIMLER[b.bicim];
    BICIMLER[b.bicim] = { ad: String(b.ad), kisa: eski ? eski.kisa : String(b.ad) };
  }
}
export const bilinenBicimler = () => Object.keys(BICIMLER).filter((k) => k !== 'banka');

// src/belge/okuma-durumu.js UYARI_ADLARI'nın yedeği; sunucu /ozet'te ad gönderirse o geçerlidir
const UYARI_ADLARI = {
  'kesik-hucre': 'UYAP çıktısında kesik açıklama hücresi',
  'beyan-farki': 'Belgenin yazdığı kayıt sayısı okunanla tutmuyor',
  'ayristirma-hatasi': 'Kayıt okunurken beklenmeyen hata',
  'kayit-siniri': 'PDF’te kayıt sınırından fazla kayıt (fazlası okunmadı)',
  'sayfa-donuk': 'Sayfa yan ya da ters dönük kaydedilmiş',
  'istisna': 'Okuma hatası (istisna)',
  'metin-yok': 'Metin katmanı yok (taranmış)',
  'bolum-yok': 'Hiçbir bölüm tanınmadı',
  'bicim-bilinmiyor': 'Belge biçimi tanınmadı',
  'coklu-belge': 'Tek PDF’te birden çok tapu kaydı (yalnızca ilki okundu)',
  'ada-parsel-yok': 'Ada/parsel okunamadı',
  'il-ilce-yok': 'İl/ilçe okunamadı',
  'belge-tarihi-yok': 'Belge tarihi okunamadı',
  'ipotek-okunamadi': 'İpotek başlığı var, ipotek okunamadı',
  'malik-okunamadi': 'Malik okunamadı',
  'serh-okunamadi': 'Şerh/beyan okunamadı',
  'mulkiyet-serh-okunamadi': 'Mülkiyete ait şerh okunamadı',
  'sayi-farki-serh': 'Şerh/beyan: satır ve kayıt sayısı farklı',
  'sayi-farki-malik': 'Mülkiyet: satır ve kayıt sayısı farklı',
  'sayi-farki-mulkiyet-serh': 'Mülkiyete ait şerh: satır ve kayıt sayısı farklı',
  'sayi-farki-ipotek': 'İpotek: kutu ve kayıt sayısı farklı',
  'eksik-alan-serh': 'Şerh/beyan kaydında tarih ya da yevmiye eksik',
  'eksik-alan-mulkiyet-serh': 'Mülkiyete ait şerh kaydında tarih ya da yevmiye eksik',
  'eksik-alan-malik': 'Malik kaydında hisse ya da edinme sebebi eksik',
  'eksik-alan-ipotek': 'İpotek kaydında alacaklı, borç ya da yevmiye eksik',
  'alan-yok': 'Temel alan okunamadı',
  'kayit-yok': 'Bölüm başlığı var, kayıt okunamadı',
  'sayi-farki': 'Satır ve kayıt sayısı farklı',
  'eksik-alan': 'Kayıtta temel alan eksik',
};
export const uyariAdi = (kod) => UYARI_ADLARI[kod] || String(kod || '');
export function uyariAdlariniOgren(liste) {
  for (const u of liste || []) if (u && u.kod && u.ad) UYARI_ADLARI[u.kod] = String(u.ad);
}
export const bilinenUyarilar = () => Object.keys(UYARI_ADLARI);

/** /api/admin/oturum sözlüğü: { durumlar, bicimler: {id: ad}, uyarilar: {kod: ad} } */
export function sozlukOgren(sozluk) {
  if (!sozluk || typeof sozluk !== 'object') return;
  if (sozluk.bicimler) bicimAdlariniOgren(Object.entries(sozluk.bicimler).map(([bicim, ad]) => ({ bicim, ad })));
  if (sozluk.uyarilar) uyariAdlariniOgren(Object.entries(sozluk.uyarilar).map(([kod, ad]) => ({ kod, ad })));
}

export const GERI_BILDIRIM_BOLUMLERI = { tapu: 'Tapu kaydı', serh: 'Şerh / beyan', malik: 'Malik', ipotek: 'İpotek', diger: 'Diğer' };

export const DENETIM_OLAYLARI = {
  giris: { ad: 'Giriş', ikon: 'lock' },
  'giris-hata': { ad: 'Hatalı giriş', ikon: 'warn', uyari: true },
  cikis: { ad: 'Çıkış', ikon: 'cikis' },
  ayrinti: { ad: 'Ayrıntı açıldı', ikon: 'eye' },
  'pdf-goruntule': { ad: 'PDF görüntülendi', ikon: 'file' },
  'pdf-indir': { ad: 'PDF indirildi', ikon: 'download' },
  'yeniden-oku': { ad: 'Yeniden okundu', ikon: 'refresh' },
  sil: { ad: 'Belge silindi', ikon: 'trash', yikici: true },
  'hepsini-sil': { ad: 'Tüm arşiv silindi', ikon: 'trash', yikici: true },
};

/** Arşiv kimliği deseni (sözleşme §2); bağlantı kurmadan önce doğrulanır. */
export const KIMLIK_DESENI = /^a[0-9a-z]{8,12}[0-9a-f]{8}$/;
export const gecerliKimlik = (id) => typeof id === 'string' && KIMLIK_DESENI.test(id);

// ---------------------------------------------------------------------------
// Bileşenler
// ---------------------------------------------------------------------------
export function durumRozeti(durum, { kisa = false } = {}) {
  const d = DURUMLAR[durum];
  if (!d) return h('span', { class: 'rozet yalin', text: durum || '—' });
  return h('span', { class: `rozet d-${durum}`, title: kisa ? d.ad : d.aciklama }, ikon(d.ikon), d.ad);
}

export function bicimRozeti(bicim, ad) {
  return h('span', { class: 'rozet bicim yalin', title: ad || bicimAdi(bicim) }, bicimAdi(bicim, true));
}

export function bosDurum({ ikon: ik = 'file', baslik, aciklama, eylem, kucuk = false, hata = false, baslikEtiketi = 'h2' }) {
  return h('div', { class: ['bos-durum', kucuk && 'kucuk', hata && 'hata'], role: hata ? 'alert' : null },
    h('div', { class: 'bd-ikon' }, ikon(ik)),
    h(baslikEtiketi, { text: baslik }),
    aciklama ? h('p', { text: aciklama }) : null,
    eylem || null);
}

export function hataDurumu(hata, tekrar, { kucuk = false } = {}) {
  const mesaj = (hata && hata.message) || 'Beklenmeyen bir hata oluştu.';
  return bosDurum({
    ikon: 'warn', hata: true, kucuk,
    baslik: hata && hata.durum === 404 ? 'Bulunamadı' : 'Yüklenemedi',
    aciklama: mesaj,
    eylem: tekrar ? h('button', { type: 'button', class: 'dugme', on: { click: tekrar } }, ikon('refresh'), 'Tekrar dene') : null,
  });
}

export function iskeletSatirlar(adet = 6, sutun = 5) {
  const govde = h('tbody');
  for (let i = 0; i < adet; i++) {
    const tr = h('tr');
    for (let j = 0; j < sutun; j++) {
      const sp = h('span', { class: 'iskelet satir' });
      sp.style.width = (j === 0 ? 70 + ((i * 13) % 25) : 40 + ((i * 7 + j * 11) % 45)) + '%';
      tr.appendChild(h('td', null, sp));
    }
    govde.appendChild(tr);
  }
  return govde;
}

export function iskeletBlok(yukseklik = 160) {
  const el = h('span', { class: 'iskelet blok', 'aria-hidden': 'true' });
  el.style.minHeight = yukseklik + 'px';
  return el;
}

/** « ‹ 1 … 4 5 6 … 20 › » — git(sayfa) çağrılır */
export function sayfalama({ toplam, sayfa, boyut: b, git, etiket = 'Sayfalar' }) {
  const sayfaSayisi = Math.max(1, Math.ceil((Number(toplam) || 0) / (Number(b) || 50)));
  const nav = h('nav', { class: 'sayfalama', 'aria-label': etiket });
  if (sayfaSayisi <= 1) return nav;
  const dugme = (no, icerik, ozel = {}) => h('button', {
    type: 'button', 'aria-label': ozel.aria || `Sayfa ${no}`, 'aria-current': no === sayfa && !ozel.yon ? 'page' : null,
    disabled: ozel.disabled, on: { click: () => git(no) },
  }, icerik);
  nav.appendChild(dugme(sayfa - 1, ikon('sol'), { aria: 'Önceki sayfa', yon: true, disabled: sayfa <= 1 }));
  const goster = [...new Set([1, 2, sayfa - 1, sayfa, sayfa + 1, sayfaSayisi - 1, sayfaSayisi])]
    .filter((p) => p >= 1 && p <= sayfaSayisi).sort((a, c) => a - c);
  let onceki = 0;
  for (const p of goster) {
    if (p - onceki > 1) nav.appendChild(h('span', { class: 'ucnokta', 'aria-hidden': 'true', text: '…' }));
    nav.appendChild(dugme(p, String(p)));
    onceki = p;
  }
  nav.appendChild(dugme(sayfa + 1, ikon('sag'), { aria: 'Sonraki sayfa', yon: true, disabled: sayfa >= sayfaSayisi }));
  return nav;
}

/** Ekran okuyucuya kısa duyuru (aynı metin art arda da okunsun diye önce boşaltılır). */
export function duyur(metin) {
  const el = document.getElementById('duyuru');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = metin; }, 40);
}

/** Köşede kısa bildirim. tur: 'tamam' | 'hata' | 'bilgi' */
export function bildirim(metin, tur = 'tamam') {
  const kap = document.getElementById('bildirimler');
  if (!kap) return;
  const ik = tur === 'tamam' ? 'check' : tur === 'hata' ? 'warn' : 'bilgi';
  const el = h('div', { class: `bildirim ${tur}`, role: tur === 'hata' ? 'alert' : 'status' }, ikon(ik), h('span', { text: metin }));
  kap.appendChild(el);
  const kaldir = () => { el.classList.add('cikiyor'); setTimeout(() => el.remove(), 220); };
  setTimeout(kaldir, tur === 'hata' ? 6500 : 4000);
}

/**
 * Onay penceresi (<dialog>). yaziliOnay verilirse kullanıcı o metni aynen yazmadan
 * onay düğmesi açılmaz. Promise<boolean>.
 */
export function onayIste({ baslik, metin, onayMetni = 'Onayla', yikici = false, ikonAdi, yaziliOnay }) {
  return new Promise((coz) => {
    const girdi = yaziliOnay ? h('input', {
      class: 'girdi', type: 'text', autocomplete: 'off', spellcheck: 'false',
      'aria-label': `Onaylamak için ${yaziliOnay} yazın`, placeholder: yaziliOnay,
    }) : null;
    const onay = h('button', { type: 'submit', class: ['dugme', yikici ? 'yikici dolu' : 'birincil'], value: 'evet', disabled: !!yaziliOnay }, onayMetni);
    const vazgec = h('button', { type: 'button', class: 'dugme hayalet', value: 'hayir' }, 'Vazgeç');
    const baslikId = 'pb' + Math.random().toString(36).slice(2, 8);
    const form = h('form', { method: 'dialog' },
      h('div', { class: 'pencere-govde' },
        h('div', { class: 'pencere-ikon' }, ikon(ikonAdi || (yikici ? 'trash' : 'bilgi'))),
        h('div', null,
          h('h2', { id: baslikId, text: baslik }),
          metin ? h('p', { text: metin }) : null,
          girdi ? h('div', { class: 'pencere-ek' }, h('label', { class: 'alan-etiket' },
            h('span', { class: 'etiket', text: `Onay için “${yaziliOnay}” yazın` }), girdi)) : null)),
      h('div', { class: 'pencere-alt' }, vazgec, onay));
    const pencere = h('dialog', { class: ['pencere', yikici && 'yikici-pencere'], 'aria-labelledby': baslikId }, form);
    if (girdi) girdi.addEventListener('input', () => { onay.disabled = girdi.value.trim() !== yaziliOnay; });
    vazgec.addEventListener('click', () => pencere.close('hayir'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (yaziliOnay && girdi.value.trim() !== yaziliOnay) return;
      pencere.close('evet');
    });
    pencere.addEventListener('close', () => { coz(pencere.returnValue === 'evet'); pencere.remove(); });
    document.body.appendChild(pencere);
    pencere.showModal();
    (girdi || vazgec).focus();
  });
}

/** Panoya kopyalar; navigator.clipboard yoksa geçici textarea ile. */
export async function kopyala(metin) {
  try {
    await navigator.clipboard.writeText(metin);
    return true;
  } catch (e) {
    const ta = h('textarea', { class: 'gizli', 'aria-hidden': 'true' });
    ta.value = metin;
    document.body.appendChild(ta);
    ta.select();
    let tamam = false;
    try { tamam = document.execCommand('copy'); } catch (e2) { tamam = false; }
    ta.remove();
    return tamam;
  }
}

/** Kopyalama düğmesi: başarıda ikon kısa süre onay işaretine döner (DESIGN.md flash). */
export function kopyaDugmesi(metinFn, { etiket = 'Kopyala', kucuk = true, yalnizIkon = false } = {}) {
  const ik = ikon('copy');
  const yazi = yalnizIkon ? null : h('span', { text: etiket });
  const d = h('button', {
    type: 'button', class: yalnizIkon ? ['ikon-dugme', 'kucuk'] : ['dugme', kucuk && 'kucuk'],
    'aria-label': yalnizIkon ? etiket : null, title: yalnizIkon ? etiket : null,
  }, ik, yazi);
  d.addEventListener('click', async () => {
    const tamam = await kopyala(typeof metinFn === 'function' ? metinFn() : String(metinFn));
    const yeni = ikon(tamam ? 'check' : 'warn');
    d.replaceChild(yeni, d.firstChild);
    if (yazi) yazi.textContent = tamam ? 'Kopyalandı' : 'Kopyalanamadı';
    duyur(tamam ? 'Panoya kopyalandı.' : 'Kopyalanamadı.');
    setTimeout(() => {
      d.replaceChild(ikon('copy'), d.firstChild);
      if (yazi) yazi.textContent = etiket;
    }, 1300);
  });
  return d;
}

/** Seçim kutusu (görünüm: .secici sarmalayıcı + ok ikonu). secenekler: [[deger, etiket], ...] */
export function secimKutusu({ id, ad, secenekler, deger, etiket, on }) {
  const sel = h('select', { id, name: ad, 'aria-label': etiket || null });
  for (const [d, e] of secenekler) sel.appendChild(h('option', { value: d, selected: String(d) === String(deger ?? '') }, e));
  if (on) sel.addEventListener('change', on);
  return { kap: h('span', { class: 'secici' }, sel, ikon('asagi')), sel };
}

/** Uzun süren işlemde düğmeyi meşgul gösterir; dönen işlev eski hâline getirir. */
export function mesgul(dugme, metin) {
  const eski = [...dugme.childNodes];
  const eskiDisabled = dugme.disabled;
  dugme.disabled = true;
  dugme.setAttribute('aria-busy', 'true');
  yerlestir(dugme, h('span', { class: 'donen', 'aria-hidden': 'true' }), metin ? h('span', { text: metin }) : null);
  return () => {
    dugme.replaceChildren(...eski);
    dugme.disabled = eskiDisabled;
    dugme.removeAttribute('aria-busy');
  };
}

/** İki öğe arasında, ekranda yeterince yer varsa tam ad; yoksa CSS kısaltır (title tam adı taşır). */
export function kisalt(metin, en = 80) {
  const m = String(metin || '');
  return m.length > en ? m.slice(0, en - 1) + '…' : m;
}

export function yerelDepo(anahtar, deger) {
  try {
    if (deger === undefined) return localStorage.getItem(anahtar);
    if (deger === null) localStorage.removeItem(anahtar);
    else localStorage.setItem(anahtar, deger);
  } catch (e) { /* depolama kapalı */ }
  return null;
}

/** Hareket azaltma tercihi */
export const azHareket = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
