// Otomatik hazırlık: yeni belge açılınca imar, konum, adres ve yakın çevre düğmeye basılmadan gelir;
// üstteki kısa liste ne geldiğini ve (varsa) kullanıcıya kalan tek adımı söyler.
//
// Sınırlar: yalnız yeni yüklenen ve ekranda açılan belgede çalışır (50 PDF birden yüklense de dış
// servislere toplu istek gitmez), her adım belge başına bir kez denenir, uzmanın yazdığına dokunulmaz.
// Otomatik sorguya izin vermeyen belediyeye istek gönderilmez; sonucu kullanıcı kopyalar, sekmeye
// dönünce okunur (imar.js panoBekle). Gelen değerler öneridir, uzman onaylar.
//
// Durum belgeyle saklanır: item.ekler.otomatik = { t, imar, ileti, cevre, iz, bolge }
(function () {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;
  const LS = 'takbis_otomatik';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (ad) => { const y = W.TakbisEk && W.TakbisEk.yardimci; return y && y.ic ? y.ic(ad) : ''; };
  const acikMi = () => { try { return W.localStorage.getItem(LS) !== '0'; } catch (e) { return true; } };
  const kayit = (item) => (item && item.ekler && item.ekler.otomatik) || null;
  const yaz = (item, d) => W.TakbisEk.veriYaz(item, 'otomatik', { ...(kayit(item) || {}), ...d });
  const merkez = (item) => (item && item.konum && item.konum.merkez) || null;

  // --- Bölge metni ---
  function cevreMetni(noktalar) {
    const l = noktalar || [];
    if (!l.length) return '';
    const parca = l.map((p) => `${String(p.tur).toLocaleLowerCase('tr-TR')}${p.ad ? ` (${p.ad})` : ''} yaklaşık ${p.mesafe} m`).join(', ');
    const durak = l.some((p) => /durak|durağ|metro|tramvay/i.test(p.tur)) ? ' Bölgeye toplu taşıma araçları ve özel araçlar ile ulaşım mümkündür.' : '';
    return `Taşınmazın yakın çevresinde; ${parca} mesafede bulunmaktadır.${durak} Uzaklıklar kuş uçuşu ve yaklaşıktır (kaynak: OpenStreetMap).`;
  }
  const KARAKTER = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
  const duzYazi = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, k) => KARAKTER[k]).replace(/\s+/g, ' ').trim();
  // Konum değişince eski yerin uzaklıkları raporda kalmaz: yalnız dokunulmamış kendi paragrafımız çıkarılır
  function cevreAyikla(html, metin) {
    const m = String(metin || '').replace(/\s+/g, ' ').trim();
    return m ? String(html || '').replace(/<div>([^<]*)<\/div>/g, (blok, ic2) => (duzYazi(ic2) === m ? '' : blok)) : html;
  }
  // Bölüm boşsa ya da içinde yalnız bizim önceki metnimiz duruyorsa yazılabilir; uzmanın yazısına dokunulmaz
  function bolgeBosMu(item) {
    const simdi = duzYazi(item.bolumler && item.bolumler.bolge), bizim = duzYazi((kayit(item) || {}).bolge);
    return !simdi || (!!bizim && simdi === bizim);
  }

  // --- Akış ---
  const SUREN = new Map(), TEKRAR = new Set();   // belge kimliği → süren adım; akış sürerken gelen istek bitince bir kez işlenir
  async function yurut(item) {
    if (!item || !kayit(item) || !acikMi()) return;
    if (SUREN.has(item.id)) { TEKRAR.add(item.id); return; }
    const imar = W.TakbisImar;
    SUREN.set(item.id, '');
    try {
      if (!kayit(item).imar && imar && imar.otomatikDurumu(item) === 'servis') {
        if (imar.doluMu(item)) yaz(item, { imar: 'uzman' });
        else {
          SUREN.set(item.id, 'imar'); ciz(item);
          let s;
          try { s = await imar.doldur(item); } catch (e) { s = { durum: 'hata', ileti: e && e.message }; }
          yaz(item, { imar: s && typeof s.durum === 'string' ? s.durum : 'hata', ileti: (s && s.durum !== 'tamam' && s.ileti) || '' });
        }
      }
      const m = merkez(item), iz = m ? `${m.lat},${m.lon}` : '';
      if (m && !item.cevre && kayit(item).iz !== iz && typeof W.cevreOtomatik === 'function') {
        SUREN.set(item.id, 'cevre'); ciz(item);
        let sonuc = 'tamam';
        try { await W.cevreOtomatik(item); } catch (e) { sonuc = 'hata'; }
        yaz(item, { cevre: sonuc, iz });
      }
      // Konum hiçbir yerden gelmediyse harita mahallede hazır açılır: parsele bir tıklama yeter
      if (!merkez(item) && W.TakbisKonum && W.TakbisKonum.haritayiAc) W.TakbisKonum.haritayiAc(item.id);
    } finally {
      SUREN.delete(item.id);
      ciz(item);
    }
    if (TEKRAR.delete(item.id)) await yurut(item);
  }

  // --- Liste ---
  const KONUM_SOZU = { belediye: 'belediyenin sonucundan geldi', elle: 'haritada işaretlendi', dosya: 'parsel dosyasından geldi', koordinat: 'girilen koordinattan alındı' };
  const SIMGE = { tamam: 'check', bekler: 'refresh', is: 'flag', hata: 'warn' };
  function satir(tur, metin, ek) {
    const simge = tur === 'suruyor' ? '<span class="spin mini" aria-hidden="true"></span>' : ic(SIMGE[tur] || 'check');
    return `<li class="oto-${tur}">${simge}<span>${metin}</span>${ek || ''}</li>`;
  }
  function imarSatiri(item, d, suren) {
    const imar = W.TakbisImar;
    if (!imar) return '';
    const durum = imar.otomatikDurumu(item), bag = (imar.belediyeBaglantisi && imar.belediyeBaglantisi(item)) || null;
    if (suren === 'imar') return satir('suruyor', '<b>İmar:</b> belediyenin imar sayfası sorgulanıyor…');
    if (imar.doluMu(item)) {
      const o = (imar.ozet && imar.ozet(item)) || {};
      return satir('tamam', o.alan ? `<b>İmar:</b> ${esc(o.alan)} alan ${esc(o.kaynak)} geldi, kontrol edip onaylayın.` : '<b>İmar:</b> form dolduruldu.');
    }
    if (d.imar && d.imar !== 'tamam') return satir('hata', `<b>İmar:</b> ${esc(d.ileti || 'belediyeden bilgi alınamadı.')}`);
    if (durum === 'konum-bekler') return satir('bekler', '<b>İmar:</b> konum eklenince kendiliğinden gelir.');
    if (durum === 'servis') return satir('bekler', '<b>İmar:</b> sırada.');
    return satir('is', `<b>İmar:</b> ${bag ? esc(bag.ad) : 'Belediye'} otomatik sorguya açık değil. Sayfasında parseli sorgulayın, sonucun tümünü kopyalayıp bu sekmeye dönün; kalanı kendiliğinden dolar.`,
      bag ? `<a class="copybtn wide" href="${esc(bag.url)}" target="_blank" rel="noopener" data-oto-belediye>${ic('bank')} Belediyede sorgula</a>` : '');
  }
  function html(item) {
    const d = kayit(item), suren = SUREN.get(item && item.id);
    const anahtar = `<label class="oto-anahtar"><input type="checkbox" data-oto-acik${acikMi() ? ' checked' : ''}> Yeni belgelerde otomatik çalışsın</label>`;
    if (!d) return `<div class="oto oto-eski"><button type="button" class="copybtn wide" data-oto="baslat">${ic('refresh')} Bu belge için çalıştır</button><span>İmar, konum, adres ve yakın çevre tek seferde alınır.</span></div>`;
    const m = merkez(item), adres = m && item.konum.adres && item.konum.adres.adres;
    const konum = m ? satir('tamam', `<b>Konum:</b> ${KONUM_SOZU[item.konum.kaynak] || 'belli'}${adres ? ` (${esc(adres)})` : ''}.`)
      : suren === 'imar' ? satir('bekler', '<b>Konum:</b> belediyenin yanıtı bekleniyor.')
        : satir('is', '<b>Konum:</b> haritada parselin üstüne bir kez tıklayın; belediyenin sonucunda koordinat varsa o da yeter.', `<button type="button" class="copybtn wide" data-oto="harita">${ic('pin')} Haritaya git</button>`);
    const n = (item.cevre || []).length, bolge = d.bolge && duzYazi(item.bolumler && item.bolumler.bolge) === duzYazi(d.bolge);
    const cevre = suren === 'cevre' ? satir('suruyor', '<b>Yakın çevre:</b> okul, hastane, durak ve diğerleri aranıyor…')
      : item.cevre ? satir('tamam', `<b>Yakın çevre:</b> ${n ? `${n} nokta bulundu${bolge ? ', Bölge Özellikleri bölümüne yazıldı' : ''}.` : 'seçilen türlerde nokta bulunamadı.'}`)
        : d.cevre === 'hata' && m ? satir('hata', '<b>Yakın çevre:</b> servis yanıt vermedi; Konum bölümündeki düğmeyle yeniden deneyin.')
          : satir('bekler', '<b>Adres ve yakın çevre:</b> konum gelince kendiliğinden.');
    return `<div class="oto"><ul class="oto-liste" role="status" aria-live="polite">${imarSatiri(item, d, suren)}${konum}${cevre}</ul>${anahtar}</div>`;
  }

  let kokler = null;   // { item, kok } — ekrandaki görünüm
  function ciz(item) {
    if (!kokler || kokler.item !== item || !kokler.kok || !kokler.kok.isConnected) return;
    const g = kokler.kok.querySelector('.ek-govde'), yeni = html(item);
    if (g && g.dataset.son !== yeni) { g.dataset.son = yeni; g.innerHTML = yeni; }
  }
  function baglan(item, kok) {
    kokler = { item, kok };
    if (!kok || kok.dataset.otoBagli) return;
    kok.dataset.otoBagli = '1';
    kok.addEventListener('change', (e) => { if (e.target.matches('[data-oto-acik]')) { try { W.localStorage.setItem(LS, e.target.checked ? '1' : '0'); } catch (x) { /* özel kip */ } if (e.target.checked) yurut(item); } });
    kok.addEventListener('click', (e) => {
      if (e.target.closest('[data-oto-belediye]')) { if (W.TakbisImar && W.TakbisImar.panoBekle) W.TakbisImar.panoBekle(item); return; }
      const b = e.target.closest('[data-oto]');
      if (!b) return;
      if (b.dataset.oto === 'baslat') { yaz(item, { t: Date.now() }); ciz(item); yurut(item); }
      if (b.dataset.oto === 'harita') { const h = document.getElementById('konumBody'); if (W.TakbisKonum && W.TakbisKonum.haritayiAc) W.TakbisKonum.haritayiAc(item.id); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  }

  W.TakbisOtomatik = { yurut, ciz, cevreMetni, cevreAyikla, duzYazi, bolgeBosMu, acikMi };
  if (!W.TakbisEk) return;
  if (typeof document !== 'undefined' && document.head && !document.querySelector('link[data-oto-stil]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/css/otomatik.css'; l.dataset.otoStil = '1';
    document.head.appendChild(l);
  }
  W.TakbisEk.kaydet({ ad: 'otomatik', baslik: 'Otomatik Hazırlık', ikon: 'refresh', yer: 'analiz', sira: -10, html, baglan });
  W.TakbisEk.dinle('belgeEklendi', ({ item }) => { if (acikMi()) yaz(item, { t: Date.now() }); });
  W.TakbisEk.dinle('gorunum', ({ item }) => { yurut(item); });
  W.TakbisEk.dinle('belgeSilindi', ({ id }) => { SUREN.delete(id); TEKRAR.delete(id); });
  if (typeof document !== 'undefined' && document.addEventListener) {
    // Konum geldi ya da değişti: kalan adımlar sürer. İşaret sürüklenirken art arda sorgu gitmesin diye beklenir.
    let bekle = 0;
    document.addEventListener('takbis:konum', (e) => {
      const item = W.TakbisEk.aktif && W.TakbisEk.aktif();
      if (!item || item.id !== (e.detail && e.detail.id)) return;
      ciz(item);
      clearTimeout(bekle);
      bekle = setTimeout(() => yurut(item), 1200);
    });
    document.addEventListener('takbis:imar', (e) => { const item = W.TakbisEk.aktif && W.TakbisEk.aktif(); if (item && item.id === (e.detail && e.detail.id)) ciz(item); });
  }
})();
