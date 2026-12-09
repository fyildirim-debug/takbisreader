// Belge ayrıntısı: solda PDF (goruntuleyici.js), sağda analiz sekmeleri — Özet, Okunan veri
// (alana tıklanınca PDF'te kaynak kutusu vurgulanır), Uyarılar, Ham JSON, Yeniden oku (fark).
// Kaynak: GET /api/admin/belgeler/:id → { ...dizin kaydı, dosyaAdi, sonuclar, motor }.
//
// PDF'ten gelen her değer (ad, açıklama, tutar…) textContent ile yazılır; HTML olarak
// yorumlanan hiçbir şey yoktur.
import {
  h, ikon, yerlestir, sayi, boyut, sure, goreli, tarihSaat, durumRozeti, bicimAdi, uyariAdi, DURUMLAR,
  bosDurum, hataDurumu, iskeletBlok, onayIste, bildirim, kopyaDugmesi, secimKutusu, duyur, gecerliKimlik, mesgul, yerelDepo,
  GERI_BILDIRIM_BOLUMLERI,
} from './ortak.js';
import * as API from './api.js';
import { goruntuleyiciKur } from './goruntuleyici.js';

const DAR = window.matchMedia('(max-width: 1079px)');

const TAPU_ETIKET = {
  zeminTipi: 'Zemin tipi', tasinmazKimlikNo: 'Taşınmaz kimlik no', ilIlce: 'İl / ilçe', kurumAdi: 'Kurum adı',
  mahalleKoy: 'Mahalle / köy', mevkii: 'Mevkii', ciltSayfaNo: 'Cilt / sayfa no', kayitDurum: 'Kayıt durumu',
  adaParsel: 'Ada / parsel', atYuzolcum: 'Yüzölçümü (m²)', bbNitelik: 'Bağımsız bölüm niteliği', bbBrut: 'BB brüt alan',
  bbNet: 'BB net alan', blokKatGiris: 'Blok / kat / giriş / BB no', arsaPayPayda: 'Arsa pay / payda',
  anaTasinmazNitelik: 'Ana taşınmaz niteliği', zeminNo: 'Zemin no', anaCiltSayfaNo: 'Ana taşınmaz cilt / sayfa',
};
const UST_ETIKET = { belgeTarihi: 'Belge tarihi', kaydiOlusturan: 'Kaydı oluşturan', kaynak: 'Kaynak', sorguTarihi: 'Sorgu tarihi', kurum: 'Kurum' };
const BOLUM_ADI = {
  tapuKayit: 'Tapu kaydı', ustBilgi: 'Üst bilgi', tasinmazSerh: 'Taşınmaza ait şerh/beyan', tasinmazSerhBeyan: 'Taşınmaza ait şerh/beyan',
  mulkiyet: 'Mülkiyet', mulkiyetSerh: 'Mülkiyete ait şerh/beyan', mulkiyetSerhBeyan: 'Mülkiyete ait şerh/beyan',
  rehin: 'İpotekler', ipotekler: 'İpotekler', eklentiler: 'Eklentiler', belge: 'Belge', bicim: 'Biçim',
};
const YOL_ETIKET = {
  ...TAPU_ETIKET, ...UST_ETIKET,
  tapuKayit: 'Tapu kaydı', ustBilgi: 'Üst bilgi', tasinmazSerhBeyan: 'Taşınmaz şerh/beyan', mulkiyet: 'Malik',
  mulkiyetSerhBeyan: 'Mülkiyet şerh/beyan', ipotekler: 'İpotek', eklentiler: 'Eklenti', hisseler: 'Hisse', hisse: 'Hisse',
  rehinSerh: 'Rehin şerhi', denetim: 'Öz denetim', uyarilar: 'Uyarı', durum: 'Durum', bicim: 'Biçim',
  tur: 'Tür', aciklama: 'Açıklama', kisitliMalik: 'Kısıtlı malik', lehtar: 'Lehtar', kurum: 'Kurum', tarih: 'Tarih', saat: 'Saat',
  yevmiye: 'Yevmiye', terkin: 'Terkin', malik: 'Malik', adSoyad: 'Ad soyad', babaAdi: 'Baba adı', hisseOran: 'Hisse',
  metrekare: 'Metrekare', edinmeSebebi: 'Edinme sebebi', edinmeTarihi: 'Edinme tarihi', edinmeYevmiye: 'Edinme yevmiye',
  alacakli: 'Alacaklı', musterek: 'Müşterek', borc: 'Borç', faiz: 'Faiz', dereceSira: 'Derece/sıra', sure: 'Süre',
  rehinTuru: 'Rehin türü', tasinmaz: 'Taşınmaz', hissePayPayda: 'Hisse pay/payda', borcluMalik: 'Borçlu malik', malikBorc: 'Malik borç',
  kaynak: 'Kaynak kutusu', sablon: 'Şablon', sistemNo: 'Sistem no', tip: 'Tip', tanim: 'Tanım',
  okuma: 'Okuma', uyariKodlari: 'Uyarı kodları', sayfaAraligi: 'Sayfa aralığı', hata: 'Hata', mesaj: 'Mesaj', kod: 'Kod',
  bolum: 'Bölüm', sn: 'SN', elBirligiNo: 'El birliği no', toplamMetrekare: 'Toplam metrekare', ocr: 'OCR', id: 'Kimlik', ad: 'Ad',
};

let B = null;

const listeAdresi = () => {
  try { const h2 = sessionStorage.getItem('takbis_admin_liste'); if (h2 && h2.startsWith('#/belgeler')) return h2; } catch (e) { /* yok */ }
  return '#/belgeler';
};

export async function goster({ kok, parca, signal, baglam }) {
  const id = parca[0];
  kok.classList.add('genis', 'belge-modu');
  if (!gecerliKimlik(id)) {
    yerlestir(kok, bosDurum({ ikon: 'warn', baslik: 'Geçersiz belge kimliği', aciklama: 'Adres bozulmuş olabilir. Belge listesinden yeniden seçin.', eylem: h('a', { class: 'dugme', href: '#/belgeler' }, ikon('sol'), 'Belgelere dön') }));
    return null;
  }
  B = { id, kok, baglam, kayit: null, secili: 0, sonuclar: [], yeni: null, yeniGoster: false, sekme: 'ozet', goruntuleyici: null, el: {}, signal, bolme: 'analiz' };
  yerlestir(kok, h('div', { class: 'belge-sayfa' },
    h('a', { class: 'geri-bag', href: listeAdresi() }, ikon('sol'), 'Belgeler'),
    h('div', { class: 'belge-bas', 'aria-busy': 'true' }, h('div', null, h('h1', { text: 'Belge yükleniyor…', tabindex: '-1' }), iskeletBlok(40))),
    h('div', { class: 'belge-duzen' }, h('div', { class: 'kart' }, iskeletBlok(420)), h('span'), h('div', { class: 'kart' }, iskeletBlok(420)))));
  let kayit;
  try {
    kayit = await API.belge(id, signal);
  } catch (e) {
    if (e.name === 'AbortError') return null;
    yerlestir(kok, h('div', { class: 'belge-sayfa' },
      h('a', { class: 'geri-bag', href: listeAdresi() }, ikon('sol'), 'Belgeler'),
      h('div', { class: 'kart' }, e.durum === 404 || e.durum === 410
        ? bosDurum({ ikon: 'arsiv', baslik: 'Belge bulunamadı', aciklama: 'Saklama süresi dolmuş ya da belge silinmiş olabilir.', eylem: h('a', { class: 'dugme', href: listeAdresi() }, ikon('sol'), 'Belgelere dön') })
        : hataDurumu(e, () => baglam.git(location.hash)))));
    return null;
  }
  if (signal.aborted) return null;
  B.kayit = kayit || {};
  // Kullanıcı bildiriminden ya da erişim kaydından gelen kimlik, aynı PDF'in sonraki bir yüklemesine
  // verilmiş yükleme kimliği olabilir: sunucu asıl kayda çözer. Sayfa (indirme, silme, adres) asıl kimlikle sürer.
  if (gecerliKimlik(B.kayit.id) && B.kayit.id !== id) {
    B.id = B.kayit.id;
    history.replaceState(null, '', `#/belge/${B.id}`);
  }
  B.sonuclar = Array.isArray(B.kayit.sonuclar) ? B.kayit.sonuclar : [];
  baglam.ustBaslik(B.kayit.dosyaAdi || 'Belge');
  ciz();
  return () => {
    if (B && B.goruntuleyici) B.goruntuleyici.temizle();
    if (B && B.ayracTemizle) B.ayracTemizle();
    B = null;
  };
}

// ---------------------------------------------------------------------------
// Düzen
// ---------------------------------------------------------------------------
function ciz() {
  const k = B.kayit;
  const ad = k.dosyaAdi || `Belge ${B.id}`;
  const ilk = B.sonuclar[0] || {};
  const durum = k.durum || (ilk.okuma && ilk.okuma.durum);
  const bicim = k.bicim || (ilk.okuma && ilk.okuma.bicim);
  const kayitSayisi = k.kayitSayisi || B.sonuclar.length;

  const kunye = [
    h('span', { title: 'Arşiv kimliği' }, ikon('kod'), h('span', { class: 'mono', text: B.id })),
    h('span', { title: `İlk yükleme ${tarihSaat(k.t)} · son yükleme ${tarihSaat(k.sonYukleme || k.t)}` }, ikon('takvim'), 'Son yükleme ', h('b', { text: goreli(k.sonYukleme || k.t) })),
    (+k.yuklemeSayisi || 1) > 1 ? h('span', null, ikon('katman'), h('b', { text: sayi(k.yuklemeSayisi) }), ' kez yüklendi') : null,
    h('span', null, ikon('file'), h('b', { text: k.sayfaSayisi ? sayi(k.sayfaSayisi) : '—' }), ' sayfa'),
    h('span', null, ikon('arsiv'), h('b', { text: boyut(k.boyut) })),
    k.sureMs ? h('span', null, ikon('saat'), h('b', { text: sure(k.sureMs) }), ' okuma') : null,
  ];

  const silDugme = h('button', { type: 'button', class: 'dugme yikici', 'aria-label': 'Belgeyi sil', on: { click: silOnay } }, ikon('trash'), h('span', { 'aria-hidden': 'true', text: 'Sil' }));
  const bas = h('div', { class: 'belge-bas' },
    h('div', null,
      h('h1', { text: ad, tabindex: '-1' }),
      h('div', { class: 'belge-rozetler' },
        durumRozeti(durum),
        h('span', { class: 'rozet bicim yalin', title: bicim || '' }, bicimAdi(bicim)),
        kayitSayisi > 1 ? h('span', { class: 'rozet yalin' }, ikon('katman'), `${kayitSayisi} kayıt`) : null,
        ilkOcr() ? h('span', { class: 'rozet d-taranmis' }, ikon('tarama'), 'OCR') : null,
        bildirimler().length ? h('button', { type: 'button', class: 'rozet d-kismi rozet-dugme', title: 'Kullanıcıların bu belge için gönderdiği hatalı okuma bildirimleri',
          on: { click: () => { if (DAR.matches) bolmeSec('analiz'); sekmeSec('uyarilar'); } } }, ikon('flag'), `${sayi(bildirimler().length)} kullanıcı bildirimi`) : null),
      h('div', { class: 'belge-kunye' }, ...kunye.filter(Boolean))),
    h('div', { class: 'belge-eylem' },
      h('a', { class: 'dugme', href: API.pdfAdresi(B.id, true), download: '', 'aria-label': 'PDF’i indir', title: 'PDF’i indir' }, ikon('download'), h('span', { class: 'uzun', 'aria-hidden': 'true', text: 'PDF’i indir' })),
      silDugme));

  // Dar ekranda bölmeler arasında geçiş
  const bolmeSecici = h('div', { class: 'bolum-secici bolme-secici', role: 'group', 'aria-label': 'Görünüm' },
    h('button', { type: 'button', dataset: { bolme: 'pdf' }, on: { click: () => bolmeSec('pdf') } }, ikon('file'), 'PDF'),
    h('button', { type: 'button', dataset: { bolme: 'analiz' }, on: { click: () => bolmeSec('analiz') } }, ikon('tablo'), 'Analiz'));

  B.goruntuleyici = goruntuleyiciKur({ id: B.id, dosyaAdi: ad, sayfaSayisi: k.sayfaSayisi });
  const ayrac = h('div', {
    class: 'ayrac', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'PDF ve analiz bölmesi genişliği',
    'aria-valuemin': '30', 'aria-valuemax': '70', title: 'Sürükleyerek genişliği değiştirin · çift tık: varsayılan',
  });
  const analiz = analizKur();
  const duzen = h('div', { class: 'belge-duzen', dataset: { bolme: B.bolme } }, B.goruntuleyici.kok, ayrac, analiz);
  B.el.duzen = duzen;
  B.el.bolmeSecici = bolmeSecici;
  yerlestir(B.kok, h('div', { class: 'belge-sayfa' },
    h('a', { class: 'geri-bag', href: listeAdresi() }, ikon('sol'), 'Belgeler'),
    bas, bolmeSecici, duzen));
  ayracBagla(ayrac, duzen);
  bolmeSec(DAR.matches ? (yerelDepo('takbis_admin_bolme_dar') === 'pdf' ? 'pdf' : 'analiz') : 'analiz', { odak: false });
  if (!DAR.matches) B.goruntuleyici.ac();
  const dinle = () => { if (B && !DAR.matches) B.goruntuleyici.ac(); };
  DAR.addEventListener('change', dinle);
  const eskiTemizle = B.ayracTemizle;
  B.ayracTemizle = () => { DAR.removeEventListener('change', dinle); if (eskiTemizle) eskiTemizle(); };
  kayitSec(0, { kaydir: false });
}

const bildirimler = () => (B && Array.isArray(B.kayit.geriBildirimler) ? B.kayit.geriBildirimler : []);

function ilkOcr() { const v = gecerliSonuc() && gecerliSonuc().veri; return !!(v && v.ocr); }

function bolmeSec(bolme, { odak = true } = {}) {
  B.bolme = bolme;
  B.el.duzen.dataset.bolme = bolme;
  B.el.bolmeSecici.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bolme === bolme)));
  if (DAR.matches) yerelDepo('takbis_admin_bolme_dar', bolme === 'pdf' ? 'pdf' : null);
  if (bolme === 'pdf') B.goruntuleyici.ac();
  if (odak && DAR.matches) duyur(bolme === 'pdf' ? 'PDF görünümü' : 'Analiz görünümü');
}

function ayracBagla(ayrac, duzen) {
  const uygula = (oran) => {
    const o = Math.min(70, Math.max(30, Math.round(oran)));
    duzen.style.setProperty('--sol', o + 'fr');
    duzen.style.setProperty('--sag', (100 - o) + 'fr');
    ayrac.setAttribute('aria-valuenow', String(o));
    ayrac.setAttribute('aria-valuetext', `PDF yüzde ${o}, analiz yüzde ${100 - o}`);
    return o;
  };
  let oran = parseFloat(yerelDepo('takbis_admin_bolme')) || 55;
  oran = uygula(oran);
  ayrac.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { ayrac.setPointerCapture(e.pointerId); } catch (x) { /* yok */ }
    const r = duzen.getBoundingClientRect();
    ayrac.classList.add('surukleniyor');
    document.documentElement.classList.add('ayrac-suruklen');
    const denetci = new AbortController();
    ayrac.addEventListener('pointermove', (ev) => { oran = uygula(((ev.clientX - r.left) / r.width) * 100); }, { signal: denetci.signal });
    const bitir = () => {
      denetci.abort();
      ayrac.classList.remove('surukleniyor');
      document.documentElement.classList.remove('ayrac-suruklen');
      yerelDepo('takbis_admin_bolme', String(oran));
    };
    ayrac.addEventListener('pointerup', bitir, { signal: denetci.signal });
    ayrac.addEventListener('pointercancel', bitir, { signal: denetci.signal });
  });
  ayrac.addEventListener('keydown', (e) => {
    let yeni = oran;
    if (e.key === 'ArrowLeft') yeni = oran - 5;
    else if (e.key === 'ArrowRight') yeni = oran + 5;
    else if (e.key === 'Home') yeni = 30;
    else if (e.key === 'End') yeni = 70;
    else if (e.key === 'Enter') yeni = 55;
    else return;
    e.preventDefault();
    oran = uygula(yeni);
    yerelDepo('takbis_admin_bolme', String(oran));
  });
  ayrac.addEventListener('dblclick', () => { oran = uygula(55); yerelDepo('takbis_admin_bolme', null); });
}

// ---------------------------------------------------------------------------
// Analiz paneli: kayıt seçici + sekmeler
// ---------------------------------------------------------------------------
const SEKMELER = [
  ['ozet', 'Özet', 'panel'], ['veri', 'Okunan veri', 'tablo'], ['uyarilar', 'Uyarılar', 'warn'],
  ['json', 'Ham JSON', 'kod'], ['yeniden', 'Yeniden oku', 'refresh'],
];

/** Çok kayıtlı PDF'te kayıt seçici (gösterilen sonuç listesine göre; tek kayıtta yok) */
function kayitSeciciKur() {
  const e = B.el;
  const liste = gosterilenSonuclar();
  e.kayitSel = null;
  if (liste.length < 2) { e.kayitSecici = h('div', { hidden: true }); return e.kayitSecici; }
  const sec = secimKutusu({
    id: 'kayitSec', etiket: 'Kayıt seçin',
    secenekler: liste.map((r, i) => [String(i), kayitEtiketi(r, i)]),
    deger: String(Math.min(B.secili, liste.length - 1)), on: () => kayitSec(+sec.sel.value),
  });
  e.kayitSel = sec.sel;
  e.oncekiKayit = h('button', { type: 'button', class: 'ikon-dugme kucuk cerceve', 'aria-label': 'Önceki kayıt', on: { click: () => kayitSec(B.secili - 1) } }, ikon('sol'));
  e.sonrakiKayit = h('button', { type: 'button', class: 'ikon-dugme kucuk cerceve', 'aria-label': 'Sonraki kayıt', on: { click: () => kayitSec(B.secili + 1) } }, ikon('sag'));
  e.kayitSecici = h('div', { class: 'kayit-secici' },
    h('label', { class: 'etiket', for: 'kayitSec', text: 'Kayıt' }), sec.kap, e.oncekiKayit, e.sonrakiKayit);
  return e.kayitSecici;
}

function analizKur() {
  const e = B.el;
  const ust = h('div', { class: 'analiz-bas' }, kayitSeciciKur());
  e.sekmeler = h('div', { class: 'sekmeler', role: 'tablist', 'aria-label': 'Analiz' },
    ...SEKMELER.map(([anahtar, ad, ik]) => h('button', {
      type: 'button', role: 'tab', class: 'sekme', id: `sekme-${anahtar}`, 'aria-controls': 'analizGovde',
      'aria-selected': String(anahtar === B.sekme), tabindex: anahtar === B.sekme ? '0' : '-1', dataset: { sekme: anahtar },
      on: { click: () => sekmeSec(anahtar) },
    }, ikon(ik), h('span', { text: ad }), anahtar === 'uyarilar' ? h('span', { class: 'sekme-sayi', hidden: true }) : null)));
  e.sekmeler.addEventListener('keydown', (ev) => {
    const sira = SEKMELER.map(([a]) => a);
    let i = sira.indexOf(B.sekme);
    if (ev.key === 'ArrowRight') i = (i + 1) % sira.length;
    else if (ev.key === 'ArrowLeft') i = (i - 1 + sira.length) % sira.length;
    else if (ev.key === 'Home') i = 0;
    else if (ev.key === 'End') i = sira.length - 1;
    else return;
    ev.preventDefault();
    sekmeSec(sira[i]);
    e.sekmeler.querySelector(`[data-sekme="${sira[i]}"]`).focus();
  });
  ust.appendChild(e.sekmeler);
  e.govde = h('div', { class: 'analiz-govde', id: 'analizGovde', role: 'tabpanel', tabindex: '0', 'aria-labelledby': `sekme-${B.sekme}` });
  return h('section', { class: 'analiz', 'aria-label': 'Okuma analizi' }, ust, e.govde);
}

function kayitEtiketi(r, i) {
  const k = r.kayit || {};
  const ar = Array.isArray(k.sayfaAraligi) ? (k.sayfaAraligi[0] === k.sayfaAraligi[1] ? `s. ${k.sayfaAraligi[0]}` : `s. ${k.sayfaAraligi[0]}–${k.sayfaAraligi[1]}`) : '';
  const d = r.okuma && DURUMLAR[r.okuma.durum] ? DURUMLAR[r.okuma.durum].ad : '';
  return [`${k.sira || i + 1}. kayıt`, ar, d].filter(Boolean).join(' · ');
}

const gosterilenSonuclar = () => (B.yeniGoster && B.yeni ? B.yeni : B.sonuclar);
function gecerliSonuc() {
  if (!B) return null;
  const l = gosterilenSonuclar();
  return l[Math.min(B.secili, l.length - 1)] || null;
}

function kayitSec(i, { kaydir = true } = {}) {
  const l = gosterilenSonuclar();
  if (!l.length) { sekmeCiz(); return; }
  B.secili = Math.max(0, Math.min(l.length - 1, i));
  if (B.el.kayitSel) {
    B.el.kayitSel.value = String(B.secili);
    B.el.oncekiKayit.disabled = B.secili === 0;
    B.el.sonrakiKayit.disabled = B.secili === l.length - 1;
  }
  const r = gecerliSonuc();
  const aralik = r && r.kayit && Array.isArray(r.kayit.sayfaAraligi) ? r.kayit.sayfaAraligi : null;
  B.goruntuleyici.vurgula([], { kaydir: false });
  B.goruntuleyici.kayitAraligi(l.length > 1 ? aralik : null, { kaydir, etiket: l.length > 1 ? `Kayıt ${B.secili + 1}/${l.length}` : '' });
  // Uyarı sayacı
  const say = uyariSayisi(r);
  const rozet = B.el.sekmeler.querySelector('.sekme-sayi');
  rozet.hidden = !say;
  rozet.textContent = String(say);
  rozet.classList.toggle('dikkat', say > 0);
  sekmeCiz();
  if (kaydir && l.length > 1) duyur(`${kayitEtiketi(r, B.secili)} seçildi.`);
}

function uyariSayisi(r) {
  if (!r) return bildirimler().length;
  const d = r.veri && r.veri.denetim && Array.isArray(r.veri.denetim.uyarilar) ? r.veri.denetim.uyarilar.length : 0;
  const k = r.okuma && Array.isArray(r.okuma.uyariKodlari) ? r.okuma.uyariKodlari.length : 0;
  return (d || k) + (r.kayit && r.kayit.okunmayan ? 1 : 0) + bildirimler().length;
}

function sekmeSec(anahtar) {
  B.sekme = anahtar;
  B.el.sekmeler.querySelectorAll('[role="tab"]').forEach((t) => {
    const secili = t.dataset.sekme === anahtar;
    t.setAttribute('aria-selected', String(secili));
    t.tabIndex = secili ? 0 : -1;
  });
  B.el.govde.setAttribute('aria-labelledby', `sekme-${anahtar}`);
  sekmeCiz();
  B.el.govde.scrollTop = 0;
}

function sekmeCiz() {
  const g = B.el.govde;
  const r = gecerliSonuc();
  if (B.sekme === 'yeniden') { yerlestir(g, yenidenOkuPanel()); return; }
  if (!r) {
    yerlestir(g, bosDurum({ ikon: 'file', baslik: 'Okuma sonucu yok', aciklama: 'Bu kayıt için saklanmış bir okuma çıktısı bulunamadı.', kucuk: true, baslikEtiketi: 'h3' }));
    return;
  }
  if (B.sekme === 'ozet') yerlestir(g, ozetPanel(r));
  else if (B.sekme === 'veri') yerlestir(g, veriPanel(r));
  else if (B.sekme === 'uyarilar') yerlestir(g, uyariPanel(r));
  else if (B.sekme === 'json') yerlestir(g, jsonPanel(r));
}

// ---------------------------------------------------------------------------
// Kaynak vurgusu
// ---------------------------------------------------------------------------
function kaynakVar(veri, kref) {
  if (!veri || !kref) return false;
  const p = kref.split('.');
  let kutular;
  if (p[0] === 'tapuKayit' || p[0] === 'ustBilgi') kutular = veri.kaynak && veri.kaynak[p[0]] ? veri.kaynak[p[0]][p[1]] : null;
  else {
    let o = veri;
    for (const x of p) { if (o == null) break; o = o[/^\d+$/.test(x) ? Number(x) : x]; }
    kutular = o && typeof o === 'object' ? o.kaynak : null;
  }
  return Array.isArray(kutular) && kutular.length > 0;
}

async function kaynakGoster(kref, etiket, tetik) {
  const r = gecerliSonuc();
  if (!r || !r.veri) return;
  B.el.govde.querySelectorAll('.secili').forEach((x) => x.classList.remove('secili'));
  if (tetik) tetik.classList.add('secili');
  if (DAR.matches && B.bolme !== 'pdf') bolmeSec('pdf');
  const cozum = await B.goruntuleyici.krefGoster(r.veri, kref, etiket);
  if (!cozum.kutular.length) {
    bildirim(cozum.neden === 'eski' ? 'Bu kayıt konum bilgisi tutmayan eski motorla okunmuş.' : 'Bu alanın belgedeki yeri okunamadı.', 'bilgi');
  }
}

/** Etiket–değer alanı; kaynağı varsa düğmedir (tıklayınca PDF'te vurgular) */
function alan(etiket, deger, kref, veri) {
  const v = deger === undefined || deger === null || deger === '' ? '—' : String(deger);
  if (kref && kaynakVar(veri, kref)) {
    const d = h('button', { type: 'button', class: 'alan', title: 'PDF’te göster', 'aria-label': `${etiket}: ${v}. PDF’te göster` },
      h('span', { class: 'k', text: etiket }), h('span', { class: 'v', text: v }), ikon('hedef', 'hedef-ikon'));
    d.addEventListener('click', () => kaynakGoster(kref, etiket, d));
    return d;
  }
  return h('div', { class: 'alan konumsuz' }, h('span', { class: 'k', text: etiket }), h('span', { class: 'v', text: v }), h('span'));
}

function bolum(baslik, ikonAdi, sayiMetni, ...govde) {
  return h('section', { class: 'bolum', 'aria-label': baslik },
    h('div', { class: 'bolum-bas' }, ikon(ikonAdi), h('h3', { text: baslik }), sayiMetni != null ? h('span', { class: 'sayi', text: sayiMetni }) : null),
    ...govde);
}

// ---------------------------------------------------------------------------
// Özet
// ---------------------------------------------------------------------------
const DURUM_BASLIK = {
  tam: 'Tam okundu', kismi: 'Kısmen okundu', bos: 'Hiçbir bölüm tanınmadı', taranmis: 'Taranmış belge: metin katmanı yok', hata: 'Okuma hatayla bitti',
};

function ozetPanel(r) {
  const v = r.veri || {};
  const o = r.okuma || {};
  const d = DURUMLAR[o.durum] || null;
  const bicim = (v.bicim && v.bicim.id) || o.bicim;
  const guven = v.bicim && Number.isFinite(+v.bicim.guven) ? ` · algılama güveni %${Math.round(+v.bicim.guven * 100)}` : '';
  const ocr = v.ocr ? ` · OCR (ortalama güven %${Math.round(+v.ocr.ortalamaGuven || 0)})` : '';
  const kodlar = Array.isArray(o.uyariKodlari) ? o.uyariKodlari : [];
  const okuma = h('div', { class: ['okuma-ozet', o.durum && `d-${o.durum}`] },
    ikon(d ? d.ikon : 'bilgi', 'buyuk'),
    h('div', null,
      h('b', { text: DURUM_BASLIK[o.durum] || 'Okuma durumu bilinmiyor' }),
      h('p', { text: `${bicimAdi(bicim)}${guven}${ocr}` }),
      kodlar.length ? h('p', { text: kodlar.map(uyariAdi).join(' · ') }) : null,
      r.hata ? h('p', { text: `Hata: ${r.hata}` }) : null));

  const sayilar = [
    ['tasinmazSerhBeyan', 'Taşınmaz şerh/beyan'],
    ['mulkiyet', 'Malik'],
    ['mulkiyetSerhBeyan', 'Mülkiyet şerh/beyan'],
    ['ipotekler', 'İpotek'],
    ...(Array.isArray(v.eklentiler) && v.eklentiler.length ? [['eklentiler', 'Eklenti']] : []),
  ].map(([anahtar, ad]) => h('button', {
    type: 'button', class: 'ozet-kart', title: 'Okunan veride göster', on: { click: () => { sekmeSec('veri'); setTimeout(() => bolumeGit(anahtar), 30); } },
    'aria-label': `${ad}: ${sayi((v[anahtar] || []).length)} kayıt. Okunan veride göster`,
  }, h('b', { text: sayi((v[anahtar] || []).length) }), h('span', { text: ad })));

  const t = v.tapuKayit || {};
  const kimlikAlanlari = ['ilIlce', 'mahalleKoy', 'adaParsel', 'ciltSayfaNo', 'zeminTipi', 'bbNitelik', 'anaTasinmazNitelik', 'tasinmazKimlikNo']
    .filter((a) => t[a]).map((a) => alan(TAPU_ETIKET[a], t[a], `tapuKayit.${a}`, v));

  const k = B.kayit;
  const dosya = h('div', { class: 'dosya-bilgi' },
    kopyaliAlan('Arşiv kimliği', B.id),
    k.sha256 ? kopyaliAlan('SHA-256', k.sha256) : null,
    alan('Dosya boyutu', boyut(k.boyut)),
    alan('Sayfa sayısı', k.sayfaSayisi ? sayi(k.sayfaSayisi) : '—'),
    alan('İlk yükleme', tarihSaat(k.t)),
    alan('Son yükleme', tarihSaat(k.sonYukleme || k.t)),
    alan('Yükleme sayısı', `${sayi(k.yuklemeSayisi || 1)} kez`),
    alan('Okuma süresi', sure(k.sureMs)),
    alan('Okuma motoru', k.motor ? `sürüm ${k.motor}` : '—'),
    r.kayit ? alan('Bu kayıt', `${r.kayit.sira}/${r.kayit.toplam}${Array.isArray(r.kayit.sayfaAraligi) ? ` · s. ${r.kayit.sayfaAraligi.join('–')}` : ''}`) : null);

  return h('div', null,
    okuma,
    bolum('Kayıt sayıları', 'katman', null, h('div', { class: 'ozet-kartlar' }, ...sayilar)),
    kimlikAlanlari.length ? bolum('Taşınmaz', 'file', null, h('div', { class: 'alanlar' }, ...kimlikAlanlari)) : null,
    bolum('Dosya', 'arsiv', null, dosya));
}

function kopyaliAlan(etiket, deger) {
  return h('div', { class: 'alan konumsuz' }, h('span', { class: 'k', text: etiket }),
    h('span', { class: 'kopyala-satir' }, h('span', { class: 'v', title: deger, text: deger }), kopyaDugmesi(deger, { etiket: `${etiket} kopyala`, yalnizIkon: true })), h('span'));
}

function bolumeGit(anahtar) {
  const hedef = B.el.govde.querySelector(`[data-bolum="${anahtar}"]`);
  if (!hedef) return;
  hedef.scrollIntoView({ block: 'start' });
  const baslik = hedef.querySelector('h3');
  if (baslik) { baslik.tabIndex = -1; baslik.focus({ preventScroll: true }); }
}

// ---------------------------------------------------------------------------
// Okunan veri
// ---------------------------------------------------------------------------
function veriPanel(r) {
  const v = r.veri;
  if (!v) {
    return bosDurum({ ikon: 'warn', hata: true, kucuk: true, baslik: 'Okunan veri yok', baslikEtiketi: 'h3', aciklama: r.hata ? `Okuma hatası: ${r.hata}` : 'Bu kayıt okunamadı.' });
  }
  const parcalar = [];
  const ust = v.ustBilgi || {};
  const ustAlanlar = Object.keys(ust).filter((a) => ust[a] !== '' && ust[a] != null && typeof ust[a] !== 'object');
  if (ustAlanlar.length) {
    parcalar.push(bolumKap('ustBilgi', bolum('Üst bilgi', 'bilgi', null,
      h('div', { class: 'alanlar' }, ...ustAlanlar.map((a) => alan(UST_ETIKET[a] || insanca(a), ust[a], `ustBilgi.${a}`, v))))));
  }
  const t = v.tapuKayit || {};
  const tapuAlanlar = Object.keys(TAPU_ETIKET).filter((a) => t[a] !== undefined && t[a] !== '');
  const digerTapu = Object.keys(t).filter((a) => !TAPU_ETIKET[a] && t[a] !== '' && typeof t[a] !== 'object');
  parcalar.push(bolumKap('tapuKayit', bolum('Tapu kaydı', 'file', null,
    tapuAlanlar.length || digerTapu.length
      ? h('div', { class: 'alanlar' }, ...tapuAlanlar.map((a) => alan(TAPU_ETIKET[a], t[a], `tapuKayit.${a}`, v)), ...digerTapu.map((a) => alan(insanca(a), t[a], `tapuKayit.${a}`, v)))
      : h('p', { class: 'bolum-bos', text: 'Tapu kaydı alanı okunamadı.' }))));

  parcalar.push(bolumKap('tasinmazSerhBeyan', bolum('Taşınmaza ait şerh / beyan / irtifak', 'tag', kayitSayi(v.tasinmazSerhBeyan), serhTablosu(v.tasinmazSerhBeyan, 'tasinmazSerhBeyan', v))));
  if (Array.isArray(v.eklentiler) && v.eklentiler.length) {
    parcalar.push(bolumKap('eklentiler', bolum('Eklentiler', 'katman', kayitSayi(v.eklentiler), tablo(v, 'eklentiler', v.eklentiler,
      [['Tip', (e) => e.tip], ['Tanım', (e) => e.tanim], ['Kurum', (e) => e.kurum], ['Tarih', (e) => [e.tarih, e.saat].filter(Boolean).join(' '), 'veri'], ['Yevmiye', (e) => e.yevmiye, 'yev']],
      (e, i) => `Eklenti ${i + 1}`))));
  }
  parcalar.push(bolumKap('mulkiyet', bolum('Mülkiyet — malikler', 'kullanici', kayitSayi(v.mulkiyet), tablo(v, 'mulkiyet', v.mulkiyet,
    [['Malik', (e) => e.adSoyad || e.malik], ['Baba adı', (e) => e.babaAdi], ['Hisse', (e) => e.hisse, 'veri'], ['Edinme sebebi', (e) => e.edinmeSebebi],
      ['Tarih', (e) => e.edinmeTarihi, 'veri'], ['Yevmiye', (e) => e.edinmeYevmiye, 'yev']],
    (e, i) => `Malik ${i + 1}`))));
  parcalar.push(bolumKap('mulkiyetSerhBeyan', bolum('Mülkiyete ait şerh / beyan', 'tag', kayitSayi(v.mulkiyetSerhBeyan), serhTablosu(v.mulkiyetSerhBeyan, 'mulkiyetSerhBeyan', v))));
  parcalar.push(bolumKap('ipotekler', bolum('İpotekler', 'bank', kayitSayi(v.ipotekler), ipotekler(v))));

  const ham = v.hamMetin || {};
  const hamParca = [['tasinmazSerh', 'Taşınmaz şerh/beyan'], ['mulkiyet', 'Mülkiyet'], ['mulkiyetSerh', 'Mülkiyet şerh/beyan'], ['rehin', 'Rehin / ipotek']]
    .filter(([a]) => String(ham[a] || '').trim());
  if (hamParca.length) {
    parcalar.push(bolum('Okuma sırasındaki ham metin', 'kod', null,
      ...hamParca.map(([a, ad]) => h('details', { class: 'ham-metin' }, h('summary', { text: ad }), h('pre', { class: 'json-kutu', text: String(ham[a]) })))));
  }
  return h('div', null, ...parcalar);
}

const kayitSayi = (l) => `${sayi(Array.isArray(l) ? l.length : 0)} kayıt`;
const bolumKap = (anahtar, el) => { el.dataset.bolum = anahtar; return el; };
/** "kaydiOlusturan" → "Kaydi olusturan" (etiket sözlüğünde olmayan alan adları için) */
const insanca = (a) => {
  const m = String(a).replace(/([a-zçğıöşü0-9])([A-ZÇĞİÖŞÜ])/g, '$1 $2').toLocaleLowerCase('tr');
  return m.charAt(0).toLocaleUpperCase('tr') + m.slice(1);
};

function tarafMetni(x) {
  if (!x) return '';
  if (Array.isArray(x)) return x.filter(Boolean).join(', ');
  return String(x).trim();
}

/** Satırları tıklanır tablo: ilk hücrede "PDF'te göster" düğmesi */
function tablo(veri, kok, liste, sutunlar, etiketFn, krefFn = (i) => `${kok}.${i}`) {
  if (!Array.isArray(liste) || !liste.length) return h('p', { class: 'bolum-bos', text: 'Kayıt yok.' });
  const tbody = h('tbody');
  liste.forEach((e, i) => {
    const kref = krefFn(i);
    const var_ = kaynakVar(veri, kref);
    const etiket = etiketFn(e, i);
    const tr = h('tr', { class: var_ ? 'tiklanir' : null });
    const dugme = h('button', { type: 'button', class: 'konum-dugme', 'aria-label': `${etiket}: PDF’te göster`, title: var_ ? 'PDF’te göster' : 'Belgedeki yeri bilinmiyor', disabled: !var_ }, ikon('hedef'));
    if (var_) {
      dugme.addEventListener('click', () => kaynakGoster(kref, etiket, tr));
      tr.addEventListener('click', (ev) => { if (!ev.target.closest('button, a, summary')) kaynakGoster(kref, etiket, tr); });
    }
    tr.appendChild(h('td', { class: 'konum-hucre' }, dugme));
    for (const [baslik, fn, sinif] of sutunlar) {
      const deger = fn(e);
      const metin = deger === undefined || deger === null || deger === '' ? '—' : String(deger);
      tr.appendChild(h('td', { class: [sinif === 'veri' && 'veri', e.terkin && 'terkin'], 'data-etiket': baslik }, sinif === 'yev' ? h('span', { class: 'yev', text: metin }) : metin));
    }
    tbody.appendChild(tr);
  });
  return h('div', { class: 'veri-tablo-kap' }, h('table', { class: 'veri-tablo' },
    h('thead', null, h('tr', null, h('th', null, h('span', { class: 'gizli', text: 'Konum' })), ...sutunlar.map(([b]) => h('th', { scope: 'col', text: b })))), tbody));
}

function serhTablosu(liste, kok, veri) {
  if (!Array.isArray(liste) || !liste.length) return h('p', { class: 'bolum-bos', text: 'Kayıt yok.' });
  const tbody = h('tbody');
  liste.forEach((e, i) => {
    const kref = `${kok}.${i}`;
    const var_ = kaynakVar(veri, kref);
    const etiket = `${e.tur || 'Kayıt'} ${i + 1}`;
    const tr = h('tr', { class: var_ ? 'tiklanir' : null });
    const dugme = h('button', { type: 'button', class: 'konum-dugme', 'aria-label': `${etiket}: PDF’te göster`, title: var_ ? 'PDF’te göster' : 'Belgedeki yeri bilinmiyor', disabled: !var_ }, ikon('hedef'));
    if (var_) {
      dugme.addEventListener('click', () => kaynakGoster(kref, etiket, tr));
      tr.addEventListener('click', (ev) => { if (!ev.target.closest('button, a')) kaynakGoster(kref, etiket, tr); });
    }
    const turSinif = String(e.tur || '').toLocaleLowerCase('tr').replace('ş', 's').replace('İ', 'i');
    const kisitli = tarafMetni(e.kisitliMalik), lehtar = tarafMetni(e.lehtar);
    const taraflar = [];
    if (kisitli && kisitli === lehtar) taraflar.push(['Malik/Lehtar', kisitli]);
    else {
      if (kisitli) taraflar.push(['Kısıtlı malik', kisitli]);
      if (lehtar) taraflar.push(['Lehtar', lehtar]);
    }
    tr.append(
      h('td', { class: 'konum-hucre' }, dugme),
      h('td', { 'data-etiket': 'Tür' }, h('span', null, h('span', { class: ['tag', turSinif.startsWith('beyan') && 'beyan', turSinif.startsWith('irtifak') && 'irtifak'] }, e.tur || '—'))),
      h('td', { class: [e.terkin && 'terkin'], 'data-etiket': 'Açıklama' }, h('span', { class: 'acik' }, e.aciklama || '—',
        ...taraflar.map(([k, val]) => h('span', { class: 'taraf' }, h('b', { text: k + ': ' }), val)))),
      h('td', { 'data-etiket': 'Kurum' }, e.kurum || '—'),
      h('td', { class: 'veri', 'data-etiket': 'Tarih' }, [e.tarih, e.saat].filter(Boolean).join(' ') || '—'),
      h('td', { 'data-etiket': 'Yevmiye' }, h('span', { class: 'yev', text: e.yevmiye || '—' })));
    tbody.appendChild(tr);
  });
  return h('div', { class: 'veri-tablo-kap' }, h('table', { class: 'veri-tablo' },
    h('thead', null, h('tr', null, h('th', null, h('span', { class: 'gizli', text: 'Konum' })), ...['Tür', 'Açıklama', 'Kurum', 'Tarih', 'Yevmiye'].map((b) => h('th', { scope: 'col', text: b })))), tbody));
}

function ipotekler(v) {
  const liste = Array.isArray(v.ipotekler) ? v.ipotekler : [];
  if (!liste.length) return h('p', { class: 'bolum-bos', text: 'İpotek kaydı yok.' });
  return h('div', null, ...liste.map((e, i) => {
    const kref = `ipotekler.${i}`;
    const var_ = kaynakVar(v, kref);
    const bas = h('div', { class: 'ipotek-kutu-bas' },
      var_ ? h('button', { type: 'button', class: 'konum-dugme', 'aria-label': `İpotek ${i + 1}: PDF’te göster`, title: 'PDF’te göster', on: { click: (ev) => kaynakGoster(kref, `İpotek ${i + 1}`, ev.currentTarget.closest('.ipotek-kutu')) } }, ikon('hedef')) : null,
      h('span', { text: `İpotek ${i + 1}` }), e.rehinTuru ? h('span', { class: 'rozet yalin', text: e.rehinTuru }) : null,
      h('span', { class: 'borc', text: e.borc || '' }));
    const alanlar = h('div', { class: 'alanlar' },
      ...[['Alacaklı', e.alacakli], ['Müşterek', e.musterek], ['Borç', e.borc], ['Faiz', e.faiz], ['Derece / sıra', e.dereceSira], ['Süre', e.sure],
        ['Kurum', e.kurum], ['Tarih', [e.tarih, e.saat].filter(Boolean).join(' ')], ['Yevmiye', e.yevmiye]].map(([k2, val]) => alan(k2, val)));
    // Bir ipotek birden çok hisseye konulmuş olabilir (hisseler[]); eski kayıtlarda yalnız `hisse` vardır
    const coklu = Array.isArray(e.hisseler) && e.hisseler.length;
    const hisseler = coklu ? e.hisseler : (e.hisse ? [e.hisse] : []);
    const hisseTablo = hisseler.length ? [h('div', { class: 'alt-baslik', text: 'İpoteğin konulduğu hisse' }),
      tablo(v, `ipotekler.${i}.hisseler`, hisseler,
        [['Taşınmaz', (x) => x.tasinmaz], ['Hisse', (x) => x.hissePayPayda, 'veri'], ['Borçlu malik', (x) => x.borcluMalik],
          ['Malik borç', (x) => x.malikBorc, 'veri'], ['Tarih', (x) => [x.tarih, x.saat].filter(Boolean).join(' '), 'veri'], ['Yevmiye', (x) => x.yevmiye, 'yev']],
        (x, j) => `İpotek ${i + 1}, hisse ${j + 1}`,
        (j) => (coklu ? `ipotekler.${i}.hisseler.${j}` : `ipotekler.${i}.hisse`))] : [];
    const rehin = Array.isArray(e.rehinSerh) && e.rehinSerh.length
      ? [h('div', { class: 'alt-baslik', text: 'Rehne ait şerh / beyan' }), serhTablosu(e.rehinSerh, `ipotekler.${i}.rehinSerh`, v)] : [];
    return h('div', { class: 'ipotek-kutu', dataset: { kref } }, bas, alanlar, ...hisseTablo, ...rehin);
  }));
}

// ---------------------------------------------------------------------------
// Uyarılar
// ---------------------------------------------------------------------------
function uyariPanel(r) {
  const v = r.veri || {};
  const denetim = v.denetim && Array.isArray(v.denetim.uyarilar) ? v.denetim.uyarilar : [];
  const kodlar = r.okuma && Array.isArray(r.okuma.uyariKodlari) ? r.okuma.uyariKodlari : [];
  const okunmayan = r.kayit && r.kayit.okunmayan;
  const notlar = bildirimler();
  const notBolumu = notlar.length ? h('section', { class: 'bolum', 'aria-label': 'Kullanıcı bildirimleri' },
    h('div', { class: 'bolum-bas' }, ikon('flag'), h('h3', { text: 'Kullanıcı bildirimleri' }), h('span', { class: 'sayi', text: `${sayi(notlar.length)} not` })),
    h('ul', { class: 'uyari-liste' }, ...notlar.map((n) => h('li', { class: 'uyari-oge not-oge' }, ikon('flag'),
      h('div', null,
        h('b', { text: GERI_BILDIRIM_BOLUMLERI[n.bolum] || n.bolum || 'Bildirim' }),
        h('p', { text: n.not || '(not yazılmamış)' }),
        h('code', { title: tarihSaat(n.t), text: goreli(n.t) })),
      h('span'))))) : null;
  if (!denetim.length && !kodlar.length && !okunmayan) {
    return h('div', null, notBolumu,
      bosDurum({ ikon: 'check', kucuk: true, baslik: 'Öz denetim uyarısı yok', baslikEtiketi: 'h3', aciklama: 'Okuma motorunun öz denetimi bu kayıtta sorun bulmadı.' }));
  }
  const liste = h('ul', { class: 'uyari-liste' });
  for (const u of denetim) {
    const bolumAnahtar = { tasinmazSerh: 'tasinmazSerhBeyan', mulkiyetSerh: 'mulkiyetSerhBeyan', rehin: 'ipotekler', mulkiyet: 'mulkiyet', tapuKayit: 'tapuKayit', ustBilgi: 'ustBilgi' }[u.bolum];
    liste.appendChild(h('li', { class: 'uyari-oge' }, ikon('warn'),
      h('div', null,
        h('b', { text: BOLUM_ADI[u.bolum] ? `${BOLUM_ADI[u.bolum]}: ${uyariAdi(u.kod)}` : uyariAdi(u.kod) }),
        u.mesaj ? h('p', { text: String(u.mesaj) }) : null,
        h('code', { text: [u.kod, u.bolum].filter(Boolean).join(' · ') })),
      bolumAnahtar ? h('button', { type: 'button', class: 'dugme kucuk', on: { click: () => { sekmeSec('veri'); setTimeout(() => bolumeGit(bolumAnahtar), 30); } } }, 'Bölüme git') : h('span')));
  }
  // Panel kodları öz denetimden türetilir (okuma-durumu.js); öz denetim yoksa (eski motor) liste kodlardır
  if (!denetim.length) {
    for (const k of kodlar) {
      liste.appendChild(h('li', { class: 'uyari-oge' }, ikon('warn'),
        h('div', null, h('b', { text: uyariAdi(k) }), h('code', { text: k })), h('span')));
    }
  }
  if (okunmayan) {
    liste.appendChild(h('li', { class: 'uyari-oge' }, ikon('warn'),
      h('div', null, h('b', { text: `${sayi(okunmayan)} kayıt okunmadı` }), h('p', { text: 'PDF’teki kayıt sayısı okuma sınırını aşıyor; sınırdan sonraki kayıtlar okunmadı.' })), h('span')));
  }
  const kodCipleri = kodlar.length ? h('div', { class: 'kod-cipleri' },
    h('span', { class: 'etiket', text: 'Aynı uyarılı belgeler' }),
    ...kodlar.map((k) => h('a', { class: 'cip', href: `#/belgeler?kod=${encodeURIComponent(k)}`, title: `${uyariAdi(k)}: bu uyarıyı taşıyan bütün belgeleri listele` }, ikon('search'), k))) : null;
  return h('div', null,
    notBolumu,
    h('section', { class: 'bolum', 'aria-label': 'Öz denetim' },
      h('div', { class: 'bolum-bas' }, ikon('warn'), h('h3', { text: 'Öz denetim' }), h('span', { class: 'sayi', text: `${sayi(liste.children.length)} uyarı` })),
      h('p', { class: 'sayfa-alt', text: 'Eksik alanlar, sayım tutarsızlıkları ve tanınmayan bölümler. Bölüme gidip PDF ile karşılaştırın.' }),
      liste, kodCipleri));
}

// ---------------------------------------------------------------------------
// Ham JSON
// ---------------------------------------------------------------------------
let jsonKapsam = 'kayit';
function jsonPanel(r) {
  const nesne = () => (jsonKapsam === 'kayit' ? r : { ...B.kayit, sonuclar: gosterilenSonuclar() });
  const metin = () => JSON.stringify(nesne(), null, 2);
  const kutu = h('pre', { class: 'json-kutu', tabindex: '0', 'aria-label': 'Ham JSON' });
  const yaz = () => jsonBoya(kutu, metin());
  const secici = h('div', { class: 'bolum-secici', role: 'group', 'aria-label': 'JSON kapsamı' },
    ...[['kayit', 'Seçili kayıt'], ['tum', 'Tüm yanıt']].map(([a, ad]) => h('button', {
      type: 'button', 'aria-pressed': String(jsonKapsam === a), dataset: { k: a },
      on: { click: (e) => { jsonKapsam = a; secici.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === a))); yaz(); } },
    }, ad)));
  const indir = h('button', { type: 'button', class: 'dugme kucuk', on: { click: () => {
    const blob = new Blob([metin()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `${B.id}${jsonKapsam === 'kayit' ? '-kayit-' + (B.secili + 1) : ''}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } } }, ikon('download'), 'İndir');
  yaz();
  return h('div', null,
    h('div', { class: 'json-arac' }, secici, h('span', { class: 'bosluk' }), kopyaDugmesi(metin, { etiket: 'Kopyala' }), indir),
    kutu);
}

/** JSON'u renkli yazar; her parça textContent'tir. Çok büyük metin düz yazılır. */
function jsonBoya(kutu, metin) {
  if (metin.length > 400000) { kutu.textContent = metin; return; }
  const parcalar = [];
  const desen = /("(?:\\.|[^"\\])*")(\s*:)?|\b(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b(true|false|null)\b/g;
  let son = 0, m;
  while ((m = desen.exec(metin))) {
    if (m.index > son) parcalar.push(document.createTextNode(metin.slice(son, m.index)));
    if (m[1]) {
      parcalar.push(h('span', { class: m[2] ? 'jk' : 'js', text: m[1] }));
      if (m[2]) parcalar.push(document.createTextNode(m[2]));
    } else parcalar.push(h('span', { class: 'jn', text: m[3] || m[4] }));
    son = desen.lastIndex;
  }
  if (son < metin.length) parcalar.push(document.createTextNode(metin.slice(son)));
  kutu.replaceChildren(...parcalar);
}

// ---------------------------------------------------------------------------
// Yeniden oku (fark görünümü)
// ---------------------------------------------------------------------------
function yenidenOkuPanel() {
  const kap = h('div');
  const dugme = h('button', { type: 'button', class: 'dugme birincil' }, ikon('refresh'), 'Güncel motorla yeniden oku');
  const giris = h('div', { class: 'yeniden-oku-giris' },
    h('p', { text: 'Arşivdeki PDF sunucudaki güncel okuma motoruyla yeniden okunur ve sonuç, saklanan okumayla alan alan karşılaştırılır. Ayrıştırıcıdaki bir düzeltmenin bu belgeyi nasıl etkilediğini görmek için kullanın.' }),
    h('div', { class: 'sayfa-eylem' }, dugme,
      B.kayit.motor ? h('span', { class: 'soluk', text: `Saklanan okuma: motor ${B.kayit.motor}` }) : null));
  const sonuc = h('div', { 'aria-live': 'polite' });
  dugme.addEventListener('click', async () => {
    const geri = mesgul(dugme, 'Okunuyor…');
    try {
      const yanit = await API.yenidenOku(B.id);
      B.fark = yanit || {};
      B.yeni = Array.isArray(B.fark.sonuclar) ? B.fark.sonuclar : null;
      farkCiz(sonuc);
    } catch (e) {
      sonuc.replaceChildren(h('div', { class: 'uyari-bant hata', role: 'alert' }, ikon('warn'), h('div', null, h('b', { text: 'Yeniden okunamadı' }), h('span', { class: 'alt', text: e.message }))));
    } finally { geri(); }
  });
  kap.append(giris, sonuc);
  if (B.fark) farkCiz(sonuc);
  return kap;
}

function farkCiz(kap) {
  const f = B.fark || {};
  const fark = Array.isArray(f.fark) ? f.fark : [];
  const say = { eklenen: 0, kalkan: 0, degisen: 0, ...(f.sayim || {}) };
  if (!f.sayim) for (const x of fark) if (say[x.tur] !== undefined) say[x.tur]++;
  const yeniGosterDugme = B.yeni ? h('button', {
    type: 'button', class: 'dugme kucuk', 'aria-pressed': String(B.yeniGoster),
    on: { click: () => {
      B.yeniGoster = !B.yeniGoster;
      yeniGosterDugme.setAttribute('aria-pressed', String(B.yeniGoster));
      yeniGosterDugme.lastChild.textContent = B.yeniGoster ? 'Saklanan okumaya dön' : 'Yeni sonucu incele';
      bildirim(B.yeniGoster ? 'Özet, okunan veri ve JSON artık yeni okumayı gösteriyor.' : 'Saklanan okuma gösteriliyor.', 'bilgi');
      // Yeni okuma farklı sayıda kayıt üretmiş olabilir: seçici gösterilen listeye göre yeniden kurulur
      const eski = B.el.kayitSecici;
      const yeni = kayitSeciciKur();
      if (eski && eski.isConnected) eski.replaceWith(yeni);
      kayitSec(B.secili, { kaydir: false });
    } },
  }, ikon('eye'), h('span', { text: B.yeniGoster ? 'Saklanan okumaya dön' : 'Yeni sonucu incele' })) : null;

  const motor = f.motor && typeof f.motor === 'object' ? f.motor : { yeni: f.motor };
  const motorMetni = motor.eski && motor.yeni && motor.eski !== motor.yeni ? `Motor ${motor.eski} → ${motor.yeni}`
    : motor.yeni ? `Motor ${motor.yeni}` : '';
  const durum = f.durum && typeof f.durum === 'object' ? f.durum : null;
  const ks = f.kayitSayisi && typeof f.kayitSayisi === 'object' ? f.kayitSayisi : null;
  const ust = h('div', { class: 'fark-ozet' },
    h('span', { class: 'rozet f-degisen' }, ikon('fark'), `${sayi(say.degisen)} değişen`),
    h('span', { class: 'rozet f-eklenen' }, ikon('plus'), `${sayi(say.eklenen)} eklenen`),
    h('span', { class: 'rozet f-kalkan' }, ikon('minus'), `${sayi(say.kalkan)} kalkan`),
    durum && durum.eski !== durum.yeni ? h('span', { class: 'rozet yalin' }, 'Durum: ', durumAdi(durum.eski), h('span', { 'aria-hidden': 'true', text: ' → ' }), durumAdi(durum.yeni)) : null,
    ks && ks.eski !== ks.yeni ? h('span', { class: 'rozet yalin', text: `Kayıt ${ks.eski} → ${ks.yeni}` }) : null,
    yeniGosterDugme,
    h('span', { class: 'motor', text: [motorMetni, f.sureMs ? sure(f.sureMs) : ''].filter(Boolean).join(' · ') }));
  if (!fark.length) {
    // Fark yoksa sayaç çipleri ve "yeni sonucu incele" gürültüdür: tek bir sonuç bloğu yeter
    kap.replaceChildren(bosDurum({
      ikon: 'check', kucuk: true, baslik: 'Fark yok', baslikEtiketi: 'h3',
      aciklama: [typeof f.ozet === 'string' && f.ozet ? f.ozet : 'Güncel motor, saklanan okumayla aynı veriyi üretti.',
        [motorMetni, f.sureMs ? sure(f.sureMs) : ''].filter(Boolean).join(' · ')].filter(Boolean).join(' '),
    }));
    return;
  }
  const parcalar = [ust];
  if (typeof f.ozet === 'string' && f.ozet) parcalar.push(h('p', { class: 'sayfa-alt', text: f.ozet }));
  // Kayda göre grupla (kayit: 1 tabanlı sıra; çok kayıtlı PDF'te kayıtlar kimlikle hizalanır)
  const gruplar = new Map();
  for (const x of fark) {
    const k = Number.isFinite(+x.kayit) ? +x.kayit : 1;
    if (!gruplar.has(k)) gruplar.set(k, []);
    gruplar.get(k).push(x);
  }
  const cokKayit = gruplar.size > 1 || B.sonuclar.length > 1 || (B.yeni && B.yeni.length > 1);
  for (const [k, liste] of gruplar) {
    if (cokKayit) parcalar.push(h('div', { class: 'fark-grup-bas', text: `${k}. kayıt · ${sayi(liste.length)} fark` }));
    parcalar.push(h('ul', { class: 'fark-liste' }, ...liste.slice(0, 400).map(farkOge)));
    if (liste.length > 400) parcalar.push(h('p', { class: 'sayfa-alt', text: `İlk 400 fark gösteriliyor (toplam ${sayi(liste.length)}). Tamamı Ham JSON sekmesinde.` }));
  }
  kap.replaceChildren(...parcalar);
}

const durumAdi = (d) => (DURUMLAR[d] ? DURUMLAR[d].ad : String(d || '—'));

const FARK_TUR = {
  eklenen: { ad: 'Eklenen', ikon: 'plus', sinif: 'f-eklenen' },
  kalkan: { ad: 'Kalkan', ikon: 'minus', sinif: 'f-kalkan' },
  degisen: { ad: 'Değişen', ikon: 'fark', sinif: 'f-degisen' },
};

function farkOge(x) {
  const t = FARK_TUR[x.tur] || { ad: String(x.tur || 'Fark'), ikon: 'fark', sinif: '' };
  const degerKutu = (deger, sinif) => {
    if (deger === undefined || deger === null || deger === '') return h('div', { class: ['fark-deger', 'yok'], text: deger === '' ? '(boş)' : '(yok)' });
    if (Array.isArray(deger) && !deger.length) return h('div', { class: ['fark-deger', sinif, 'yok'], text: '(boş liste)' });
    return h('div', { class: ['fark-deger', sinif] }, degerMetni(deger));
  };
  return h('li', { class: 'fark-oge' },
    h('div', { class: 'fark-ust' }, h('span', { class: ['rozet', t.sinif] }, ikon(t.ikon), t.ad),
      h('span', { class: 'fark-yol' }, yolEtiketi(x.yol),
        h('span', { class: 'yol-ham', text: [x.kimlik, String(x.yol || '')].filter(Boolean).join(' · ') }))),
    h('div', { class: 'fark-degerler' },
      degerKutu(x.eski, 'eski'), ikon('ok-sag'), degerKutu(x.yeni, 'yeni')));
}

/** Fark değeri: ilkel dizi virgüllü, nesne "Alan: değer" satırları, iç içe olan JSON */
function degerMetni(d) {
  if (Array.isArray(d) && d.every((x) => x === null || typeof x !== 'object')) return d.join(', ');
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    return Object.entries(d).map(([k, v]) => `${YOL_ETIKET[k] || insanca(k)}: ${v && typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
  }
  if (typeof d === 'object') return JSON.stringify(d, null, 1);
  return String(d);
}

/** "ipotekler.0.hisseler.1.malikBorc" → "İpotek 1 › Hisse 2 › Malik borç" */
function yolEtiketi(yol) {
  if (yol === '(kayıt)') return 'Kaydın tamamı';
  if (yol === '(kök)') return 'Belge';
  const p = String(yol || '').replace(/^\//, '').split(/[./[\]]+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const ad = p[i];
    if (/^\d+$/.test(ad)) {
      if (out.length) out[out.length - 1] += ` ${Number(ad) + 1}`;
      else out.push(`${Number(ad) + 1}.`);
    } else out.push(YOL_ETIKET[ad] || insanca(ad));
  }
  return out.join(' › ') || '—';
}

// ---------------------------------------------------------------------------
// Silme
// ---------------------------------------------------------------------------
async function silOnay() {
  const ad = B.kayit.dosyaAdi || B.id;
  const tamam = await onayIste({
    baslik: 'Belge silinsin mi?',
    metin: `“${ad}” PDF’i ve okuma çıktısı arşivden kalıcı olarak silinir. Bu işlem geri alınamaz ve denetim kaydına yazılır.`,
    onayMetni: 'Kalıcı olarak sil', yikici: true,
  });
  if (!tamam || !B) return;
  try {
    await API.belgeSil(B.id);
    bildirim('Belge arşivden silindi.', 'tamam');
    B.baglam.oturumYenile();
    location.hash = listeAdresi();
  } catch (e) {
    bildirim(`Silinemedi: ${e.message}`, 'hata');
  }
}
