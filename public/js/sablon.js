// Kullanıcının kendi .docx rapor şablonu (yol haritası 6)
//
// "Şablonla İndir": uzmanın kendi Word şablonundaki {{tapu.ada}} gibi etiketler açık belgenin
// bilgileriyle doldurulur (sunucuda src/sablon.js). Şablon YALNIZCA bu cihazın tarayıcısında
// (TakbisDepo 'sablon' deposu, IndexedDB) saklanır; rapor oluşturulurken sunucuya gider, orada
// bellekte doldurulup bırakılır.
//
// Veri modeli (ortak sözleşme 5. bölüm) modelKur() ile kurulur. modelKur saf bir işlevdir:
// sayfaya dokunmaz, testte Node içinde de çalışır (test/sablon.test.js etiket kataloğuna karşı
// denetler). Sayfadan okunan her şey (düzenlenmiş takyidat metni, açık editörler, eklenti
// verileri) ona "ortam" olarak verilir.
(() => {
  'use strict';

  const DEPO = 'sablon';
  const AZAMI_SABLON = 5 * 1024 * 1024;
  const AZAMI_VERI = 40 * 1024 * 1024;

  // ---------------------------------------------------------------------------
  // Veri modeli
  // ---------------------------------------------------------------------------
  const TAPU_ALANLARI = ['zeminTipi', 'tasinmazKimlikNo', 'ilIlce', 'kurumAdi', 'mahalleKoy', 'mevkii',
    'ciltSayfaNo', 'kayitDurum', 'adaParsel', 'atYuzolcum', 'bbNitelik', 'bbBrut', 'bbNet', 'blokKatGiris',
    'arsaPayPayda', 'anaTasinmazNitelik', 'zeminNo', 'anaCiltSayfaNo'];
  // Uzman editörlerinin anahtarları (index.html ED_BOLUMLER ile aynı)
  const UZMAN_ALANLARI = ['bolge', 'teknik', 'iskan', 'imar', 'olumlu', 'olumsuz', 'fiyatlandirma', 'emsaller', 'emsalAciklama'];
  const IMAR_ALANLARI = ['fonksiyon', 'taks', 'kaks', 'emsal', 'hmax', 'katAdedi', 'nizam', 'cekmeler',
    'planTarihi', 'planOlcegi', 'planNotlari', 'kaynak'];

  const s = (x) => (x == null ? '' : String(x));
  const dizi = (x) => (Array.isArray(x) ? x : []);
  const nesneMi = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  // Word belgesine yalnızca JPEG ve PNG konur (sunucu src/sablon.js ile aynı kural)
  const DESTEKLENEN_FOTO = /^data:image\/(?:jpeg|jpg|png);base64,/i;
  const desteklenenFoto = (f) => nesneMi(f) && typeof f.dataUrl === 'string' && DESTEKLENEN_FOTO.test(f.dataUrl);
  // Belgede tarih "gg-aa-yyyy"; raporda alışılmış yazım "gg.aa.yyyy"
  const tarihNokta = (x) => (/^\d{2}-\d{2}-\d{4}$/.test(s(x).trim()) ? s(x).trim().replace(/-/g, '.') : s(x));
  // Yalnızca düz değerler kopyalanır (iç içe nesne şablona "[object Object]" diye düşmesin)
  function duzNesne(o, alanlar) {
    const out = {};
    if (nesneMi(o)) for (const [k, v] of Object.entries(o)) if (v == null || typeof v !== 'object') out[k] = s(v);
    for (const k of alanlar || []) if (!(k in out)) out[k] = '';
    return out;
  }
  function ikiyeBol(x) {
    const t = s(x), i = t.indexOf('/');
    return i < 0 ? [t.trim(), ''] : [t.slice(0, i).trim(), t.slice(i + 1).trim()];
  }

  const VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function varlikCoz(t) {
    return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k) => {
      if (k[0] === '#') {
        const n = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
      }
      const v = VARLIK[k.toLowerCase()];
      return v != null ? v : m;
    });
  }
  const BLOK_ETIKETLER = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr',
    'table', 'section', 'article', 'header', 'footer', 'hr']);
  // Uzman editörünün HTML'i → düz metin. DOM kullanmaz (Node testinde de çalışır, HTML
  // yürütülmez): satır/blok sonları satır sonuna, liste öğeleri "• " / "1. " önekine döner.
  function htmlDuzMetin(html) {
    const satirlar = [];
    const listeler = [];
    let satir = '';
    const bitir = () => { satirlar.push(satir.replace(/[ \t]+$/, '')); satir = ''; };
    const blokSonu = () => { if (satir.trim()) bitir(); else satir = ''; };
    const kaynak = s(html).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    const re = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>|([^<]+)/gi;
    let m;
    while ((m = re.exec(kaynak))) {
      if (m[3] != null) {
        // HTML gibi: boşluklar tek boşluğa iner, satır başında (ve öneki izleyen) boşluk düşer
        let metin = varlikCoz(m[3]).replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ');
        if (!satir || / $/.test(satir)) metin = metin.replace(/^ +/, '');
        satir += metin;
        continue;
      }
      const kapanis = m[1] === '/';
      const ad = m[2].toLowerCase();
      if (ad === 'br') { bitir(); continue; }
      if (ad === 'ul' || ad === 'ol') {
        blokSonu();
        if (kapanis) listeler.pop(); else listeler.push({ sirali: ad === 'ol', n: 0 });
        continue;
      }
      if (ad === 'li') {
        blokSonu();
        if (!kapanis) {
          const l = listeler[listeler.length - 1];
          if (l) l.n++;
          satir = '  '.repeat(Math.max(0, listeler.length - 1)) + (l && l.sirali ? `${l.n}. ` : '• ');
        }
        continue;
      }
      // Tablo hücreleri aynı satırda " | " ile ayrılır ("Oda | 20 m²"), satır sonu tr'den gelir
      if ((ad === 'td' || ad === 'th') && !kapanis) {
        if (satir.trim()) satir = satir.replace(/ +$/, '') + ' | ';
        continue;
      }
      if (BLOK_ETIKETLER.has(ad)) blokSonu();
    }
    if (satir.trim()) bitir();
    return satirlar.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /**
   * Şablon veri modeli. item: geçmiş kaydı; ortam: {
   *   yardimci   TakbisEk.yardimci (raporMetni, takyidatKumeleri, riskKarnesi, ipotekStandart, trPara)
   *   raporMetni sayfadaki düzenlenmiş takyidat metni (yoksa veriden üretilir)
   *   editorler  açık uzman editörlerinin HTML'i { anahtar: html } (yoksa item.bolumler)
   *   ekVeri     TakbisEk.sablonVerisi(item) sonucu { emsal, kolaj, karsilastir, imar, … }
   *   bugun      rapor tarihi (Date) }
   */
  function modelKur(item, ortam = {}) {
    const y = ortam.yardimci || {};
    const v = (item && item.veri) || {};
    const t = v.tapuKayit || {};

    const no = (s(item && item.dosyaAdi).match(/\d{4}-[A-Za-zÇĞİÖŞÜçğıöşü]+-\d+/u) || [''])[0].toUpperCase();
    const bugun = ortam.bugun instanceof Date ? ortam.bugun : new Date();
    const rapor = {
      no,
      tarih: bugun.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
      dosyaAdi: s(item && item.dosyaAdi),
    };

    const tapu = duzNesne(t, TAPU_ALANLARI);
    [tapu.il, tapu.ilce] = ikiyeBol(t.ilIlce);
    [tapu.ada, tapu.parsel] = ikiyeBol(t.adaParsel);
    // "Blok/Kat/Giriş/BBNo": kat adı "/" içerebilir; blok ilk, giriş ve BB no son iki parça
    const bkg = s(t.blokKatGiris).split('/').map((x) => x.trim());
    if (bkg.length >= 4) {
      tapu.blok = bkg[0]; tapu.kat = bkg.slice(1, -2).join('/'); tapu.giris = bkg[bkg.length - 2]; tapu.bbNo = bkg[bkg.length - 1];
    } else {
      [tapu.blok = '', tapu.kat = '', tapu.giris = '', tapu.bbNo = ''] = s(t.blokKatGiris) ? bkg : [];
    }

    const mulkiyet = dizi(v.mulkiyet);
    const malikler = mulkiyet.map((m) => ({
      ad: s(m.adSoyad || m.malik), babaAdi: s(m.babaAdi), hisse: s(m.hisse),
      edinmeSebebi: s(m.edinmeSebebi), edinmeTarihi: tarihNokta(m.edinmeTarihi), edinmeYevmiye: s(m.edinmeYevmiye),
    }));
    // Word raporuyla (src/rapor.js) aynı biçim
    const malikMetni = mulkiyet.map((m) => `${s(m.adSoyad || m.malik)}${m.hisse ? ` (${m.hisse})` : ''}`).join(', ');

    const K = typeof y.takyidatKumeleri === 'function' ? y.takyidatKumeleri(v)
      : { beyanlar: [], serhler: [], rehinS: [], icrai: 0, ihtiyati: 0 };
    // Koordinatlı motor kısıtlı malik ve lehtarı açıklamadan ayırır; rapor metniyle aynı biçimde geri katılır
    const kayitAciklama = (e) => (typeof y.kayitMetni === 'function' ? y.kayitMetni(e) : e.aciklama);
    const kayit = (e) => ({ aciklama: s(kayitAciklama(e)), tur: s(e.tur), yevmiye: s(e.yevmiye) });
    const ipotekler = dizi(v.ipotekler);
    const takyidat = {
      metin: ortam.raporMetni != null ? s(ortam.raporMetni) : (typeof y.raporMetni === 'function' ? y.raporMetni(v) : ''),
      beyanlar: dizi(K.beyanlar).map(kayit),
      serhler: dizi(K.serhler).map(kayit),
      rehinler: ipotekler.map((ip) => ({
        metin: typeof y.ipotekStandart === 'function' ? y.ipotekStandart(ip) : '',
        alacakli: s(ip.alacakli).replace(/\s*VKN:.*$/i, '').replace(/\s+/g, ' ').trim(),
        borc: typeof y.trPara === 'function' && ip.borc ? y.trPara(ip.borc) : s(ip.borc),
        dereceSira: s(ip.dereceSira), faiz: s(ip.faiz), tarih: tarihNokta(ip.tarih), yevmiye: s(ip.yevmiye),
      })),
      rehinSerhleri: dizi(K.rehinS).map(kayit),
      icraiHaciz: Number(K.icrai) || 0,
      ihtiyatiHaciz: Number(K.ihtiyati) || 0,
      kamuHaczi: Number(K.kamu) || 0,
    };

    const r = typeof y.riskKarnesi === 'function' ? y.riskKarnesi(v) : null;
    const madde = (tur) => (k) => ({ tur, ad: s(k.ad), aciklama: s(k.aciklama), yevmiye: s(k.yevmiye) });
    const kutukOzeti = r ? {
      hukum: s(r.soz), gerekce: s(r.not), kanaat: s(r.kanaat),
      engel: dizi(r.engel).length, sart: dizi(r.sart).length, etki: dizi(r.etki).length, incele: dizi(r.incele).length,
      ipotekAdet: Number(r.ipotekAdet) || 0,
      ipotekYuku: r.ipotekAdet ? s(r.ipotekYuku) : '', musterekIpotek: Number(r.musterek) || 0,
      maddeler: [...dizi(r.engel).map(madde('Engel')), ...dizi(r.sart).map(madde('Şart')), ...dizi(r.etki).map(madde('Dikkat')), ...dizi(r.incele).map(madde('İncele'))],
    } : { hukum: '', gerekce: '', kanaat: '', engel: 0, sart: 0, etki: 0, incele: 0, ipotekAdet: 0, ipotekYuku: '', musterekIpotek: 0, maddeler: [] };

    const k = (item && item.konum) || {};
    const merkez = k.merkez && Number.isFinite(Number(k.merkez.lat)) && Number.isFinite(Number(k.merkez.lon)) ? k.merkez : null;
    const konum = {
      pafta: s(k.pafta),
      koordinat: merkez ? `${Number(merkez.lat).toFixed(6)}, ${Number(merkez.lon).toFixed(6)}` : '',
      adres: s((item && item.uavtAdres) || (k.adres && k.adres.adres)),
      uavt: s(item && item.uavt),
    };

    const kaynakHtml = ortam.editorler || (item && item.bolumler) || {};
    const uzman = {};
    for (const a of UZMAN_ALANLARI) uzman[a] = htmlDuzMetin(kaynakHtml[a]);

    // Eklentilerden gelenler (sözleşme 5. bölümdeki biçimler); eklenti yoksa boş iskelet
    const ek = nesneMi(ortam.ekVeri) ? ortam.ekVeri : {};
    const imar = duzNesne(ek.imar, IMAR_ALANLARI);
    const emsalHam = nesneMi(ek.emsal) ? ek.emsal : {};
    const emsal = {
      satirlar: dizi(emsalHam.satirlar).filter(nesneMi).map((x) => duzNesne(x)),
      ozet: duzNesne(emsalHam.ozet),
    };
    const fotograflar = dizi(ek.kolaj && ek.kolaj.fotograflar)
      .filter((f) => nesneMi(f) && typeof f.dataUrl === 'string' && f.dataUrl.startsWith('data:image/'))
      .map((f) => ({ baslik: s(f.baslik), dataUrl: f.dataUrl, en: Number(f.en) || 0, boy: Number(f.boy) || 0 }));
    const kh = nesneMi(ek.karsilastir) ? ek.karsilastir : null;
    const karsilastirma = {
      onceki: duzNesne(kh && kh.onceki, ['dosyaAdi', 'tarih']),
      eklenen: dizi(kh && kh.eklenen).filter(nesneMi).map((x) => duzNesne(x)),
      kalkan: dizi(kh && kh.kalkan).filter(nesneMi).map((x) => duzNesne(x)),
      degisen: dizi(kh && kh.degisen).filter(nesneMi).map((x) => duzNesne(x)),
      ozet: s(kh && kh.ozet),
    };

    return {
      rapor, tapu, malikler, malikMetni, takyidat, kutukOzeti, konum, uzman,
      imar, emsal, fotograflar, karsilastirma,
      // Koşul bayrakları: {{#ipotekVar}} … {{/ipotekVar}}
      // okunamadi: belgedeki kayıtlar okunamadı (taranmış/TAKBİS olmayan PDF; Kütük Özeti "Hüküm
      // verilemez"). Bu durumda boş listeler "kayıt yok" anlamına gelmez; şablon "… kaydı
      // bulunmamaktadır" satırlarını {{^okunamadi}} … {{/okunamadi}} içine almalıdır.
      okunamadi: !!(r && r.hukum === 'okunamadi'),
      ipotekVar: ipotekler.length > 0,
      haczVar: takyidat.icraiHaciz + takyidat.ihtiyatiHaciz + takyidat.kamuHaczi > 0,
      beyanVar: takyidat.beyanlar.length > 0,
      serhVar: takyidat.serhler.length > 0,
      rehinSerhiVar: takyidat.rehinSerhleri.length > 0,
      engelVar: kutukOzeti.engel > 0,
      sartVar: kutukOzeti.sart > 0,
      malikVar: malikler.length > 0,
      konumVar: !!(konum.pafta || konum.koordinat || konum.adres || konum.uavt),
      imarVar: Object.values(imar).some((x) => x.trim()),
      emsalVar: emsal.satirlar.length > 0,
      // Sunucu da yalnızca belgeye yerleşen fotoğraflara bakar; burada aynı kural önizlenir
      fotografVar: fotograflar.some(desteklenenFoto),
      karsilastirmaVar: !!kh,
    };
  }

  // Katalogdaki bir yolun modeldeki değeri ("emsal.ozet.ortalama")
  function yolDegeri(model, yol) {
    let d = model;
    for (const p of String(yol).split('.')) {
      if (d == null || typeof d !== 'object' || !Object.prototype.hasOwnProperty.call(d, p)) return undefined;
      d = d[p];
    }
    return d;
  }

  window.TakbisSablon = { modelKur, htmlDuzMetin, yolDegeri };

  // ---------------------------------------------------------------------------
  // Tarayıcı tarafı (Node testinde sayfa yoktur; buradan sonrası yalnızca kayıt yapar)
  // ---------------------------------------------------------------------------
  const sayfaVar = typeof document !== 'undefined' && !!document.head && typeof document.querySelector === 'function';
  const Ek = () => window.TakbisEk;
  const Y = () => (window.TakbisEk && window.TakbisEk.yardimci) || {};
  const esc = (x) => (Y().esc ? Y().esc(x) : s(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const ic = (ad) => (Y().ic ? Y().ic(ad) : '');

  if (sayfaVar) {
    // Eklentinin kendi stili
    if (!document.querySelector('link[href="/css/sablon.css"]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = '/css/sablon.css';
      document.head.appendChild(l);
    }
    // Ek simgeler sayfanın simge takımına aynı ızgarayla (24×24, çizgi) eklenir; ic('ad') ile basılır
    const SEMBOLLER = {
      'i-asagi': ['m6.5 9.5 5.5 5.5 5.5-5.5'],
      'i-yukle': ['M12 15.5v-11M7.5 9 12 4.5 16.5 9', 'M4 19.5h16'],
      'i-ayrac': ['M8.5 4.5c-2 0-3 1-3 3v2.3c0 1.2-.8 2.2-2 2.2 1.2 0 2 1 2 2.2v2.3c0 2 1 3 3 3',
        'M15.5 4.5c2 0 3 1 3 3v2.3c0 1.2.8 2.2 2 2.2-1.2 0-2 1-2 2.2v2.3c0 2-1 3-3 3'],
    };
    const defs = document.querySelector('svg defs');
    if (defs) {
      const NS = 'http://www.w3.org/2000/svg';
      for (const [id, yollar] of Object.entries(SEMBOLLER)) {
        if (document.getElementById(id)) continue;
        const sembol = document.createElementNS(NS, 'symbol');
        sembol.setAttribute('id', id);
        sembol.setAttribute('viewBox', '0 0 24 24');
        for (const d of yollar) {
          const p = document.createElementNS(NS, 'path');
          p.setAttribute('d', d);
          sembol.appendChild(p);
        }
        defs.appendChild(sembol);
      }
    }
  }

  // --- Yerel depo: tek etkin şablon. Depo açılamazsa (gizli pencere vb.) bu oturumda bellekte kalır.
  let bellekSablon = null;
  async function sablonAl() {
    if (!window.TakbisDepo) return bellekSablon;
    try {
      let en = null;
      for (const anahtar of await window.TakbisDepo.anahtarlar(DEPO)) {
        const k = await window.TakbisDepo.al(DEPO, anahtar);
        if (k && k.blob && (!en || (Number(k.tarih) || 0) >= (Number(en.tarih) || 0))) en = k;
      }
      return yeniOlan(en, bellekSablon);
    } catch { return bellekSablon; }
  }
  // Depoya yazma başarısızsa (kota vb.) bu oturumda yüklenen şablon depodaki eski kayıttan yenidir
  function yeniOlan(a, b) {
    if (!a) return b;
    if (!b) return a;
    return (Number(b.tarih) || 0) > (Number(a.tarih) || 0) ? b : a;
  }
  async function sablonKaydet(dosya) {
    const kayit = { ad: dosya.name, blob: dosya, tarih: Date.now(), boyut: dosya.size };
    bellekSablon = kayit;
    if (!window.TakbisDepo) return false;
    try {
      const eskiler = await window.TakbisDepo.anahtarlar(DEPO);
      await window.TakbisDepo.koy(DEPO, kayit.ad, kayit);
      // Önce yenisi yazılır, sonra eskiler silinir: yazma başarısızsa eski şablon kaybolmaz
      for (const a of eskiler) if (a !== kayit.ad) await window.TakbisDepo.sil(DEPO, a);
      return true;
    } catch { return false; }
  }
  async function sablonSil() {
    bellekSablon = null;
    if (window.TakbisDepo) { try { await window.TakbisDepo.temizle(DEPO); } catch { /* yoksay */ } }
  }

  const kb = (b) => (b >= 1048576 ? `${(b / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const gun = (z) => { try { return new Date(z).toLocaleDateString('tr-TR'); } catch { return ''; } };

  // ---------------------------------------------------------------------------
  // Rapor başlığındaki düğme
  // ---------------------------------------------------------------------------
  function dugme() {
    return `<span class="sablon-grup">
      <button type="button" class="copybtn wide" data-sablon="indir" title="Kendi Word şablonunuzla rapor indirin">${ic('word')} Şablonla İndir</button>
      <button type="button" class="copybtn sablon-ok" data-sablon="menu" id="sablonMenuDugme" aria-haspopup="true" aria-expanded="false" aria-controls="sablonMenu" title="Şablon seçenekleri" aria-label="Şablon seçenekleri">${ic('asagi')}</button>
      <div class="sablon-menu" id="sablonMenu" hidden>
        <button type="button" class="sablon-menu-oge" data-sablon="yukle">${ic('yukle')} Şablon yükle / değiştir</button>
        <a class="sablon-menu-oge" href="/api/ornek-sablon" download data-sablon="ornek">${ic('download')} Örnek şablonu indir</a>
        <button type="button" class="sablon-menu-oge" data-sablon="etiketler">${ic('ayrac')} Şablon etiketleri</button>
        <div class="sablon-menu-not" id="sablonMenuNot">${ic('lock')}<span>Şablon yalnızca bu cihazın tarayıcısında saklanır.</span></div>
      </div>
    </span>`;
  }

  // Kayıtlı şablonun adı düğme ipucunda ve menü notunda görünür
  async function dugmeBilgisiniTazele() {
    const kayit = await sablonAl();
    const anaDugme = document.querySelector('[data-sablon="indir"]');
    const not = document.getElementById('sablonMenuNot');
    if (anaDugme) anaDugme.title = kayit ? `Şablon: ${kayit.ad}` : 'Kendi Word şablonunuzla rapor indirin (önce şablon yüklenir)';
    if (not) {
      not.innerHTML = `${ic('lock')}<span>${kayit
        ? `Kayıtlı şablon: <b>${esc(kayit.ad)}</b> — yalnızca bu cihazın tarayıcısında saklanır.`
        : 'Henüz şablon yüklenmedi. Şablon yalnızca bu cihazın tarayıcısında saklanır.'}</span>`;
    }
  }

  // --- Açılır seçenek listesi (açıklama örüntüsü: aria-expanded + klavye) ---
  const menuOgeleri = () => [...document.querySelectorAll('#sablonMenu .sablon-menu-oge')];
  function menuAcikMi() { const m = document.getElementById('sablonMenu'); return !!m && !m.hidden; }
  function menuAc() {
    const m = document.getElementById('sablonMenu'), d = document.getElementById('sablonMenuDugme');
    if (!m || !d) return;
    m.hidden = false; d.setAttribute('aria-expanded', 'true');
    dugmeBilgisiniTazele();
    const ilk = menuOgeleri()[0];
    if (ilk) ilk.focus();
  }
  function menuKapat(odakla) {
    const m = document.getElementById('sablonMenu'), d = document.getElementById('sablonMenuDugme');
    if (!m || m.hidden) return;
    m.hidden = true;
    if (d) { d.setAttribute('aria-expanded', 'false'); if (odakla) d.focus(); }
  }

  // ---------------------------------------------------------------------------
  // Kip pencereleri (.wn-overlay / .wn-modal yeniden kullanılır)
  // ---------------------------------------------------------------------------
  let kip = null;   // { perde, oncekiOdak, kapaninca }
  // Pencere kapanınca odak açan düğmeye döner; açılır listeden açıldıysa (liste artık gizli)
  // liste düğmesine.
  function odakDonusu() {
    const a = document.activeElement;
    if (a && a !== document.body && !a.closest('#sablonMenu') && !a.closest('.sablon-perde')) return a;
    return document.getElementById('sablonMenuDugme') || document.querySelector('[data-sablon="indir"]');
  }
  function kipKapat() {
    if (!kip) return;
    const { perde, oncekiOdak, kapaninca } = kip;
    kip = null;
    perde.remove();
    if (typeof kapaninca === 'function') kapaninca();
    if (oncekiOdak && document.contains(oncekiOdak)) oncekiOdak.focus();
    else { const d = document.querySelector('[data-sablon="indir"]'); if (d) d.focus(); }
  }
  function kipAc({ baslik, ikon = 'word', govde, ayak, genis = false, odak, kapaninca }) {
    const oncekiOdak = kip ? kip.oncekiOdak : odakDonusu();
    if (kip) { kip.kapaninca = null; kip.perde.remove(); kip = null; }
    const perde = document.createElement('div');
    perde.className = 'wn-overlay show sablon-perde';
    perde.innerHTML = `<div class="wn-modal sablon-kip${genis ? ' genis' : ''}" role="dialog" aria-modal="true" aria-labelledby="sablonKipBaslik">
      <div class="wn-head">${ic(ikon).replace('class="ico"', 'class="ico bas"')}
        <h2 id="sablonKipBaslik">${esc(baslik)}</h2>
        <button type="button" class="wn-x" data-kip-kapat title="Kapat" aria-label="Kapat">${ic('close')}</button>
      </div>
      <div class="sablon-govde">${govde}</div>
      ${ayak ? `<div class="sablon-ayak">${ayak}</div>` : ''}
    </div>`;
    perde.addEventListener('mousedown', (e) => { if (e.target === perde) kipKapat(); });
    perde.addEventListener('click', (e) => { if (e.target.closest('[data-kip-kapat]')) kipKapat(); });
    document.body.appendChild(perde);
    kip = { perde, oncekiOdak, kapaninca };
    const hedef = (odak && perde.querySelector(odak)) || perde.querySelector('.wn-x');
    if (hedef) hedef.focus();
    return perde;
  }
  // Odak pencerenin içinde döner; Esc kapatır. Açılır listede oklar gezdirir.
  function tusIsle(e) {
    if (kip) {
      if (e.key === 'Escape') { e.preventDefault(); kipKapat(); return; }
      if (e.key === 'Tab') {
        const odaklanabilir = [...kip.perde.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
          .filter((x) => x.offsetParent !== null);
        if (!odaklanabilir.length) return;
        const ilk = odaklanabilir[0], son = odaklanabilir[odaklanabilir.length - 1];
        if (!kip.perde.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? son : ilk).focus(); }
        else if (e.shiftKey && document.activeElement === ilk) { e.preventDefault(); son.focus(); }
        else if (!e.shiftKey && document.activeElement === son) { e.preventDefault(); ilk.focus(); }
      }
      return;
    }
    if (menuAcikMi()) {
      const ogeler = menuOgeleri();
      const i = ogeler.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); menuKapat(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); ogeler[(i + 1) % ogeler.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ogeler[(i - 1 + ogeler.length) % ogeler.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); ogeler[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); ogeler[ogeler.length - 1].focus(); }
    }
  }

  // ---------------------------------------------------------------------------
  // Şablon yükleme penceresi
  // ---------------------------------------------------------------------------
  async function dosyaDenetle(dosya) {
    if (!dosya) return 'Dosya seçilmedi.';
    const ad = dosya.name.toLowerCase();
    if (/\.(doc|dot)$/.test(ad)) return 'Eski .doc biçimi desteklenmiyor; Word’de “Farklı Kaydet → Word Belgesi (.docx)” ile kaydedip seçin.';
    if (!ad.endsWith('.docx')) return 'Şablon .docx uzantılı bir Word belgesi olmalı.';
    if (dosya.size > AZAMI_SABLON) return `Şablon dosyası çok büyük (${kb(dosya.size)}); en çok 5 MB olabilir.`;
    if (dosya.size < 100) return 'Dosya boş ya da bozuk görünüyor.';
    try {
      const b = new Uint8Array(await dosya.slice(0, 4).arrayBuffer());
      if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04)) return 'Dosya bir Word (.docx) belgesi değil ya da bozuk.';
    } catch { /* okunamadıysa sunucu yine denetler */ }
    return null;
  }

  async function yuklemeAc({ sonra } = {}) {
    const kayit = await sablonAl();
    const kaydetMetni = sonra === 'indir' ? 'Kaydet ve raporu indir' : 'Şablonu kaydet';
    const perde = kipAc({
      baslik: 'Rapor Şablonu',
      ikon: 'word',
      odak: '#sablonDosya',
      govde: `<p>Kendi Word (.docx) rapor şablonunuzu yükleyin. Şablondaki <code>{{tapu.ada}}</code> gibi etiketler, açık belgenin bilgileriyle doldurulur; hazır başlamak için örnek şablonu indirip düzenleyebilirsiniz.</p>
        ${kayit ? `<div class="sablon-kayitli">${ic('file')}<span class="ad">${esc(kayit.ad)}</span>
          <span class="veri">${kayit.boyut ? kb(kayit.boyut) + ' · ' : ''}${esc(gun(kayit.tarih))}</span>
          <button type="button" class="copybtn wide sablon-kaldir" data-sablon-kaldir>${ic('trash')} Kaldır</button></div>` : ''}
        <div class="sablon-alan">
          <label class="etiket blok" for="sablonDosya">${kayit ? 'Yeni şablon dosyası' : 'Şablon dosyası'} (.docx, en çok 5 MB)</label>
          <div class="sablon-dosya">
            <input type="file" id="sablonDosya" class="rr-ignore sablon-dosya-girdi" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-describedby="sablonDosyaDurum sablonDosyaHata">
            <span class="sablon-dosya-dugme" aria-hidden="true">${ic('yukle')} Dosya seç</span>
            <span class="sablon-dosya-durum" id="sablonDosyaDurum">Dosya seçilmedi — dosyayı buraya da sürükleyebilirsiniz.</span>
          </div>
          <p class="err" id="sablonDosyaHata" role="alert" hidden></p>
        </div>
        <div class="sablon-baglantilar">
          <a class="copybtn wide" href="/api/ornek-sablon" download>${ic('download')} Örnek şablonu indir</a>
          <button type="button" class="copybtn wide" data-sablon="etiketler">${ic('ayrac')} Şablon etiketleri</button>
        </div>
        <p class="sablon-gizlilik">${ic('lock')}<span>Şablon yalnızca bu cihazın tarayıcısında saklanır. Rapor oluştururken şablon ve belge bilgileri sunucuya gönderilir; orada yalnızca bellekte işlenir, saklanmaz.</span></p>`,
      ayak: `<button type="button" class="copybtn wide" data-kip-kapat>Vazgeç</button>
        <button type="button" class="copybtn wide birincil" id="sablonKaydet" disabled>${ic('check')} ${kaydetMetni}</button>`,
    });

    const girdi = perde.querySelector('#sablonDosya');
    const kaydet = perde.querySelector('#sablonKaydet');
    const hata = perde.querySelector('#sablonDosyaHata');
    const durum = perde.querySelector('#sablonDosyaDurum');
    const alan = perde.querySelector('.sablon-dosya');
    const durumIlk = durum.textContent;
    let secili = null;
    // Yerel dosya girdisi alanın tamamını kaplar (saydam): tıklama, klavye ve sürükle-bırak
    // tarayıcının kendisinde kalır; görünen metin Türkçe olur.
    ['dragenter', 'dragover'].forEach((o) => girdi.addEventListener(o, () => alan.classList.add('surukle')));
    ['dragleave', 'drop'].forEach((o) => girdi.addEventListener(o, () => alan.classList.remove('surukle')));
    girdi.addEventListener('change', async () => {
      secili = null; kaydet.disabled = true; hata.hidden = true; durum.textContent = durumIlk;
      const dosya = girdi.files && girdi.files[0];
      if (!dosya) return;
      const sorun = await dosyaDenetle(dosya);
      if (sorun) { hata.textContent = sorun; hata.hidden = false; girdi.value = ''; return; }
      secili = dosya;
      durum.innerHTML = `Seçilen: <b>${esc(dosya.name)}</b> · ${kb(dosya.size)}`;
      kaydet.disabled = false;
    });
    kaydet.addEventListener('click', async () => {
      if (!secili) return;
      kaydet.disabled = true;
      const kalici = await sablonKaydet(secili);
      dugmeBilgisiniTazele();
      kipKapat();
      if (!kalici) {
        bilgiGoster('Şablon bu tarayıcıda kalıcı saklanamadı',
          'Yerel depo kullanılamıyor (gizli pencere ya da tarayıcı ayarı olabilir). Şablon bu sayfa açık kaldıkça kullanılabilir; sayfa yenilenince yeniden yüklemeniz gerekir.');
      }
      if (sonra === 'indir') {
        const d = document.querySelector('[data-sablon="indir"]');
        if (d) sablonlaIndir(d);
      }
    });
    const kaldir = perde.querySelector('[data-sablon-kaldir]');
    if (kaldir) {
      kaldir.addEventListener('click', async () => {
        await sablonSil();
        dugmeBilgisiniTazele();
        yuklemeAc({ sonra });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // "Şablon etiketleri" penceresi: tüm etiketler, açıklaması ve açık belgedeki değeri
  // ---------------------------------------------------------------------------
  let katalog = null;
  async function katalogAl() {
    if (katalog) return katalog;
    const res = await fetch('/api/sablon-etiketleri');
    if (!res.ok) throw new Error(`Etiket listesi alınamadı (${res.status}).`);
    katalog = (await res.json()).gruplar || [];
    return katalog;
  }

  function ornekMetni(deger) {
    if (deger == null || deger === '') return null;
    if (typeof deger === 'boolean') return deger ? 'Evet' : 'Hayır';
    const t = s(deger).replace(/\n{2,}/g, '\n');
    return t.length > 160 ? t.slice(0, 157).trimEnd() + '…' : t;
  }
  const ornekHucre = (t) => (t == null
    ? '<span class="ornek bos">bu belgede boş</span>'
    : `<span class="ornek">${esc(t)}</span>`);

  function etiketSatiri({ gorunen, kopya, aciklama, ek, ornek, alan }) {
    const ara = `${gorunen} ${aciklama} ${ek || ''}`.toLocaleLowerCase('tr-TR');
    return `<div class="sablon-etiket-satir${alan ? ' alan' : ''}" data-ara="${esc(ara)}">
      <button type="button" class="sablon-kopya" data-kopya="${esc(kopya)}" title="Panoya kopyala">${esc(gorunen)}</button>
      <span class="aciklama">${esc(aciklama)}${ek ? `<span class="ek">${esc(ek)}</span>` : ''}</span>
      ${ornekHucre(ornek)}
    </div>`;
  }

  // Belgeye yerleşecek fotoğraflar (JPEG/PNG) ve yerleşmeyecek olanların sayısı
  function fotoSayimi(model) {
    const tum = dizi(model && model.fotograflar);
    const uygun = tum.filter(desteklenenFoto);
    return { uygun, disarida: tum.length - uygun.length };
  }

  function etiketListesiHtml(gruplar, model) {
    const deger = (yol) => (model ? yolDegeri(model, yol) : undefined);
    const foto = fotoSayimi(model);
    return gruplar.map((g) => {
      const satirlar = g.etiketler.map((e) => {
        if (e.tur === 'ham') {
          const n = foto.uygun.length, k = foto.disarida;
          const ornek = n ? `${n} fotoğraf${k ? ` (${k} tanesi desteklenmeyen biçimde; eklenmez)` : ''}`
            : k ? `${k} fotoğraf desteklenmeyen biçimde; eklenmez` : null;
          return etiketSatiri({ gorunen: `{{${e.yol}}}`, kopya: `{{${e.yol}}}`, aciklama: e.aciklama, ornek: model ? ornek : null });
        }
        if (e.tur === 'kosul') {
          return etiketSatiri({ gorunen: `{{#${e.yol}}} … {{/${e.yol}}}`, kopya: `{{#${e.yol}}}\n{{/${e.yol}}}`,
            aciklama: e.aciklama, ek: `Tersi: {{^${e.yol}}} … {{/${e.yol}}}`, ornek: model ? (deger(e.yol) ? 'Evet' : 'Hayır') : null });
        }
        if (e.tur === 'ozel') {
          if (e.yol === '$sira') return etiketSatiri({ gorunen: '{{$sira}}', kopya: '{{$sira}}', aciklama: e.aciklama, ornek: '1, 2, 3…' });
          return etiketSatiri({ gorunen: `{{#${e.yol}}} … {{/${e.yol}}}`, kopya: `{{#${e.yol}}}\n{{/${e.yol}}}`, aciklama: e.aciklama, ornek: 'rapora girmez' });
        }
        if (e.tur === 'dongu') {
          // Fotoğraf listesi yalnızca belgeye yerleşenleri sayar; başlıksız olan "Fotoğraf N" adını alır
          const fotoMu = e.yol === 'fotograflar';
          const liste = fotoMu ? foto.uygun.map((f, i) => ({ baslik: s(f.baslik).trim() || `Fotoğraf ${i + 1}` })) : dizi(deger(e.yol));
          const ilk = liste[0];
          const bas = etiketSatiri({ gorunen: `{{#${e.yol}}} … {{/${e.yol}}}`, kopya: `{{#${e.yol}}}\n{{/${e.yol}}}`,
            aciklama: e.aciklama, ek: 'Açılış ve kapanış ayrı satırlara ya da bir tablo satırının farklı hücrelerine yazılır.',
            ornek: model ? (liste.length ? `${liste.length} kayıt` : null) : null });
          const alanlar = (e.alanlar || []).map((a) => etiketSatiri({
            gorunen: `{{${a.yol}}}`, kopya: `{{${a.yol}}}`, aciklama: a.aciklama, ek: `{{#${e.yol}}} içinde`, alan: true,
            ornek: ilk && typeof ilk === 'object' ? ornekMetni(ilk[a.yol]) : null,
          }));
          return bas + alanlar.join('');
        }
        return etiketSatiri({ gorunen: `{{${e.yol}}}`, kopya: `{{${e.yol}}}`, aciklama: e.aciklama, ornek: model ? ornekMetni(deger(e.yol)) : null });
      }).join('');
      return `<section class="sablon-etiket-grup" aria-label="${esc(g.baslik)}"><h3>${esc(g.baslik)}</h3>
        <div class="sablon-etiket-basliklar" aria-hidden="true"><span>Etiket</span><span>Açıklama</span><span>Bu belgede</span></div>
        ${satirlar}</section>`;
    }).join('');
  }

  async function etiketlerAc() {
    const item = Ek() && Ek().aktif ? Ek().aktif() : null;
    const perde = kipAc({
      baslik: 'Şablon Etiketleri',
      ikon: 'file',
      genis: true,
      odak: '#sablonAra',
      govde: `<p>Etiketi tıklayınca panoya kopyalanır; Word şablonunuza yapıştırın. “Bu belgede” sütunu açık belgedeki değeri gösterir${item ? `: <b>${esc(item.dosyaAdi)}</b>` : ''}.</p>
        <details class="sablon-sozdizimi"><summary>Yazım kuralları</summary><dl>
          <dt><code>{{tapu.ada}}</code></dt><dd>Değer: noktalı ad. Büyük/küçük harf önemlidir, Türkçe karakter kullanılmaz.</dd>
          <dt><code>{{#malikler}} … {{/malikler}}</code></dt><dd>Döngü: aradaki kısım her kayıt için tekrarlanır. Açılış ve kapanış bir tablo satırının farklı hücrelerindeyse (ör. ilk ve son hücre) satırın tamamı çoğalır. İçeride <code>{{ad}}</code> o kaydın alanıdır (liste alanları yalnızca kendi bloklarının içinde dolar); <code>{{tapu.ada}}</code> gibi dış alanlar da kullanılabilir.</dd>
          <dt><code>{{#ipotekVar}} … {{/ipotekVar}}</code></dt><dd>Koşul: yalnızca doğruysa/doluysa görünür. Her etiket koşul olabilir: <code>{{#uzman.bolge}} … {{/uzman.bolge}}</code>.</dd>
          <dt><code>{{^ipotekVar}} … {{/ipotekVar}}</code></dt><dd>Tersi: yalnızca yanlışsa/boşsa görünür.</dd>
          <dt><code>{{$sira}}</code></dt><dd>Döngüdeki sıra numarası (1, 2, 3…).</dd>
          <dt><code>{{malikler.0.ad}}</code></dt><dd>Listenin belirli bir öğesi (0 ilk kayıttır); blok dışında bir liste alanına böyle ulaşılır.</dd>
          <dt><code>{{@fotograflar}}</code></dt><dd>Bir paragrafta tek başına durmalı; fotoğraflar başlıklarıyla 2 sütunlu tabloya yerleşir (dar bir tablo hücresinde tek sütun).</dd>
        </dl><p>Blok etiketlerini (#, ^, /) ayrı satırlara yazarsanız raporda boş satır kalmaz. Yazım hataları rapor oluşturulurken etiket adıyla bildirilir.</p></details>
        <div class="sablon-ara-satir"><label class="etiket" for="sablonAra">Etiket ara</label>
          <input type="search" id="sablonAra" class="sablon-ara" placeholder="ör. ada, malik, ipotek, emsal" autocomplete="off"></div>
        <p class="sablon-durum" id="sablonEtiketDurum" role="status"><span class="spin mini"></span> Etiketler hazırlanıyor…</p>
        <div id="sablonEtiketListe"></div>`,
      ayak: `<a class="copybtn wide bosluk" href="/api/ornek-sablon" download>${ic('download')} Örnek şablonu indir</a>
        <button type="button" class="copybtn wide" data-kip-kapat>Kapat</button>`,
    });
    const liste = perde.querySelector('#sablonEtiketListe');
    const durum = perde.querySelector('#sablonEtiketDurum');
    const ara = perde.querySelector('#sablonAra');

    liste.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kopya]');
      if (b && Y().doCopy) Y().doCopy(b.dataset.kopya, b, 'Kopyalandı');
    });
    const suz = () => {
      const q = ara.value.trim().toLocaleLowerCase('tr-TR');
      let gorunen = 0;
      liste.querySelectorAll('.sablon-etiket-grup').forEach((g) => {
        let n = 0;
        g.querySelectorAll('.sablon-etiket-satir').forEach((r) => {
          const uygun = !q || r.dataset.ara.includes(q);
          r.hidden = !uygun;
          if (uygun) n++;
        });
        g.hidden = !n;
        gorunen += n;
      });
      let bos = liste.querySelector('.sablon-bos-sonuc');
      if (!gorunen) {
        if (!bos) { bos = document.createElement('p'); bos.className = 'sablon-bos-sonuc'; liste.appendChild(bos); }
        bos.textContent = `“${ara.value.trim()}” ile eşleşen etiket yok.`;
      } else if (bos) bos.remove();
    };
    ara.addEventListener('input', suz);

    try {
      const [gruplar, model] = await Promise.all([
        katalogAl(),
        item ? modelHazirla(item).catch(() => null) : Promise.resolve(null),
      ]);
      if (!document.contains(liste)) return;   // bu arada pencere kapandı
      liste.innerHTML = etiketListesiHtml(gruplar, model);
      durum.textContent = model ? '' : 'Açık belge yok; yalnızca etiketler listelendi.';
      if (ara.value) suz();
    } catch (e) {
      if (!document.contains(liste)) return;
      durum.innerHTML = `<span class="err">${esc(e.message || 'Etiket listesi alınamadı.')}</span>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Hata / uyarı / bilgi pencereleri
  // ---------------------------------------------------------------------------
  function bilgiGoster(baslik, metin) {
    kipAc({
      baslik, ikon: 'warn',
      govde: `<p>${esc(metin)}</p>`,
      ayak: '<button type="button" class="copybtn wide birincil" data-kip-kapat>Tamam</button>',
      odak: '.sablon-ayak .birincil',
    });
  }

  function hataGoster(e) {
    const hatalar = Array.isArray(e && e.hatalar) && e.hatalar.length ? e.hatalar : null;
    const sablonHatasi = !!hatalar && e.durum === 400;
    let metin = (e && e.message) || 'Bilinmeyen hata.';
    if (e && e.name === 'AbortError') metin = 'İşlem zaman aşımına uğradı (sunucu yanıt vermedi). Lütfen tekrar deneyin.';
    const govde = sablonHatasi
      ? `<p class="err">${hatalar.length > 1 ? `Şablonda ${hatalar.length} sorun bulundu:` : 'Şablonda bir sorun bulundu:'}</p>
         <ul class="sablon-liste hata">${hatalar.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
         <p>Şablonu Word’de düzeltip yeniden yükleyin. Doğru yazımlar “Şablon etiketleri” listesindedir.</p>`
      : `<p class="err">${esc(metin)}</p>${hatalar && hatalar.length > 1 ? `<ul class="sablon-liste hata">${hatalar.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}`;
    kipAc({
      baslik: sablonHatasi ? 'Şablonda düzeltilecek yerler var' : 'Rapor oluşturulamadı',
      ikon: 'warn',
      govde,
      ayak: `<button type="button" class="copybtn wide bosluk" data-sablon="etiketler">${ic('ayrac')} Şablon etiketleri</button>
        <button type="button" class="copybtn wide" data-sablon="yukle">${ic('yukle')} Şablonu değiştir</button>
        <button type="button" class="copybtn wide birincil" data-kip-kapat>Kapat</button>`,
      odak: '.sablon-ayak .birincil',
    });
  }

  function uyariGoster({ uyarilar = [], bilinmeyen = [], eksik = 0 }) {
    // Yazım hatasında öneri, döngü dışında kalan liste alanında ise nedeni ve doğru yazımı gösterilir
    const kopya = (oneri) => `<button type="button" class="sablon-kopya" data-kopya="${esc(oneri)}" title="Doğru yazımı kopyala">${esc(oneri)}</button>`;
    const satir = (b) => {
      if (b.neden) {
        return `<li><code>${esc(b.etiket)}</code> <span class="oneri">— ${esc(b.neden)}</span>${b.oneri
          ? ` <span class="oneri">Örnek:</span> ${kopya(b.oneri)}` : ''}</li>`;
      }
      return `<li><code>${esc(b.etiket)}</code>${b.oneri ? ` <span class="oneri">— şunu mu demek istediniz:</span> ${kopya(b.oneri)}` : ''}</li>`;
    };
    const kapsamDisi = bilinmeyen.some((b) => b.neden);
    const perde = kipAc({
      baslik: 'Rapor indirildi',
      ikon: 'check',
      govde: `${bilinmeyen.length ? `<div class="plaka">${ic('warn')}<div><b>${bilinmeyen.length} etiket doldurulamadı ve boş bırakıldı.</b>
          <span class="alt">Etiket adlarında Türkçe karakter yoktur ve büyük/küçük harf önemlidir.${kapsamDisi ? ' Liste alanları ({{ad}} gibi) yalnızca kendi döngü bloklarının içinde dolar.' : ''} Şablonu düzeltip yeniden yükleyebilirsiniz.</span></div></div>
          <ul class="sablon-liste">${bilinmeyen.map(satir).join('')}</ul>` : ''}
        ${uyarilar.length ? `<ul class="sablon-liste">${uyarilar.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
        ${Number(eksik) > 0 ? `<p class="sablon-not">Liste kısaltıldı: ${Number(eksik)} uyarı daha var.</p>` : ''}`,
      ayak: `<button type="button" class="copybtn wide bosluk" data-sablon="etiketler">${ic('ayrac')} Şablon etiketleri</button>
        <button type="button" class="copybtn wide" data-sablon="yukle">${ic('yukle')} Şablonu değiştir</button>
        <button type="button" class="copybtn wide birincil" data-kip-kapat>Tamam</button>`,
      odak: '.sablon-ayak .birincil',
    });
    perde.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kopya]');
      if (b && Y().doCopy) Y().doCopy(b.dataset.kopya, b, 'Kopyalandı');
    });
  }

  // ---------------------------------------------------------------------------
  // Rapor üretimi
  // ---------------------------------------------------------------------------
  async function modelHazirla(item) {
    const T = Ek();
    const aktif = T && T.aktif ? T.aktif() : null;
    const sayfada = !!aktif && aktif.id === item.id;
    const ta = sayfada ? document.getElementById('raporText') : null;
    let editorler = null;
    if (sayfada) {
      const ed = document.querySelectorAll('#current .ed[data-key]');
      if (ed.length) { editorler = {}; ed.forEach((x) => { editorler[x.dataset.key] = x.innerHTML; }); }
    }
    let ekVeri = {};
    try { ekVeri = (T && T.sablonVerisi ? await T.sablonVerisi(item) : null) || {}; } catch { ekVeri = {}; }
    ekVeri = await fotograflariUyumla(ekVeri);
    return modelKur(item, { yardimci: Y(), raporMetni: ta ? ta.value : null, editorler, ekVeri, bugun: new Date() });
  }

  // Word belgesine yalnızca JPEG ve PNG konabilir. Tarayıcının açabildiği başka biçimler (WebP,
  // GIF, BMP…) burada JPEG'e çevrilir ki fotoğraf rapordan düşmesin; çevrilemeyen olduğu gibi
  // gider, sunucu onu atlayıp uyarır.
  async function fotograflariUyumla(ekVeri) {
    const kolaj = nesneMi(ekVeri) && nesneMi(ekVeri.kolaj) ? ekVeri.kolaj : null;
    if (!kolaj || !Array.isArray(kolaj.fotograflar) || !kolaj.fotograflar.some((f) => nesneMi(f) && !desteklenenFoto(f))) return ekVeri;
    const fotograflar = await Promise.all(kolaj.fotograflar.map(async (f) => {
      if (!nesneMi(f) || desteklenenFoto(f) || typeof f.dataUrl !== 'string' || !/^data:image\//i.test(f.dataUrl)) return f;
      try { return { ...f, dataUrl: await jpegeCevir(f.dataUrl) }; } catch { return f; }
    }));
    return { ...ekVeri, kolaj: { ...kolaj, fotograflar } };
  }
  function jpegeCevir(dataUrl) {
    return new Promise((coz, reddet) => {
      const img = new Image();
      const zaman = setTimeout(() => reddet(new Error('zaman aşımı')), 15000);
      img.onload = () => {
        clearTimeout(zaman);
        try {
          // Uzun kenar 2400 px ile sınırlanır: büyük görsel JPEG'de sunucunun 8 MB sınırını aşmasın
          const oran = Math.min(1, 2400 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const tuval = document.createElement('canvas');
          tuval.width = Math.round(img.naturalWidth * oran);
          tuval.height = Math.round(img.naturalHeight * oran);
          if (!tuval.width || !tuval.height) throw new Error('boyutsuz görsel');
          const c = tuval.getContext('2d');
          c.fillStyle = '#fff';                          // saydam alanlar JPEG'de siyah olmasın
          c.fillRect(0, 0, tuval.width, tuval.height);
          c.drawImage(img, 0, 0, tuval.width, tuval.height);
          coz(tuval.toDataURL('image/jpeg', 0.9));
        } catch (e) { reddet(e); }
      };
      img.onerror = () => { clearTimeout(zaman); reddet(new Error('görsel çözülemedi')); };
      img.src = dataUrl;
    });
  }

  function dosyaIndir(blob, ad) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = ad;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  class IstekHatasi extends Error {
    constructor(mesaj, hatalar, durum) { super(mesaj); this.name = 'IstekHatasi'; this.hatalar = hatalar; this.durum = durum; }
  }

  let mesgul = false;
  async function sablonlaIndir(btn) {
    const item = Ek() && Ek().aktif ? Ek().aktif() : null;
    if (!item || mesgul || btn.getAttribute('aria-disabled') === 'true') return;
    const kayit = await sablonAl();
    if (!kayit) { yuklemeAc({ sonra: 'indir' }); return; }

    mesgul = true;
    const asil = btn.innerHTML;
    btn.innerHTML = '<span class="spin mini"></span> Hazırlanıyor…';
    // disabled odağı BODY'ye düşürür; meşgulken ikinci basışı `mesgul` engeller
    btn.setAttribute('aria-disabled', 'true'); btn.setAttribute('aria-busy', 'true');
    const birak = () => { btn.removeAttribute('aria-disabled'); btn.removeAttribute('aria-busy'); };
    try {
      const model = await modelHazirla(item);
      const json = JSON.stringify(model);
      if (json.length > AZAMI_VERI) throw new IstekHatasi('Gönderilecek veri çok büyük (fotoğraflar 40 MB’ı aşıyor). Daha az fotoğrafla deneyin.');
      const fd = new FormData();
      fd.append('veri', json);
      fd.append('sablon', kayit.blob, /\.docx$/i.test(kayit.ad) ? kayit.ad : 'sablon.docx');
      const ctrl = new AbortController();
      const zaman = setTimeout(() => ctrl.abort(), 120000);
      let res;
      try { res = await fetch('/api/sablon-rapor', { method: 'POST', body: fd, signal: ctrl.signal }); }
      catch (ag) {
        throw ag && ag.name === 'AbortError' ? ag : new IstekHatasi('Sunucuya ulaşılamadı. Bağlantınızı denetleyip tekrar deneyin.');
      } finally { clearTimeout(zaman); }
      if (!res.ok) {
        let j = {};
        try { j = await res.json(); } catch { /* gövde JSON değil */ }
        throw new IstekHatasi(j.error || `Sunucu hatası (${res.status}).`, j.hatalar, res.status);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      dosyaIndir(blob, m ? decodeURIComponent(m[1]) : 'sablon-raporu.docx');
      let uyari = null;
      try { const h = res.headers.get('X-Sablon-Uyari'); if (h) uyari = JSON.parse(decodeURIComponent(h)); } catch { /* yoksay */ }

      btn.innerHTML = `${ic('check')} İndirildi`;
      btn.classList.add('ok');
      setTimeout(() => { btn.innerHTML = asil; btn.classList.remove('ok'); birak(); }, 1500);
      if (uyari && ((uyari.uyarilar || []).length || (uyari.bilinmeyen || []).length)) uyariGoster(uyari);
    } catch (e) {
      btn.innerHTML = asil;
      birak();
      hataGoster(e);
    } finally {
      mesgul = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Olaylar (tek dinleyici: düğmeler her görünümde yeniden çizilir)
  // ---------------------------------------------------------------------------
  if (sayfaVar) {
    document.addEventListener('keydown', tusIsle);
    document.addEventListener('click', (e) => {
      const hedef = e.target.closest && e.target.closest('[data-sablon]');
      if (!hedef) {
        if (menuAcikMi() && !(e.target.closest && e.target.closest('.sablon-grup'))) menuKapat(false);
        return;
      }
      const eylem = hedef.dataset.sablon;
      if (eylem === 'menu') { menuAcikMi() ? menuKapat(true) : menuAc(); return; }
      menuKapat(false);
      if (eylem === 'indir') sablonlaIndir(hedef);
      else if (eylem === 'yukle') yuklemeAc({});
      else if (eylem === 'etiketler') etiketlerAc();
      // 'ornek' bir indirme bağlantısıdır; varsayılan davranış sürer
    });
    // Odak gruptan çıkınca liste kapanır (Tab ile ayrılma)
    document.addEventListener('focusout', (e) => {
      if (!menuAcikMi()) return;
      const grup = e.target.closest && e.target.closest('.sablon-grup');
      if (grup && !(e.relatedTarget && grup.contains(e.relatedTarget)) && e.relatedTarget) menuKapat(false);
    });
  }

  window.TakbisEk.kaydet({
    ad: 'sablon',
    baslik: 'Rapor şablonu',
    yer: 'rapor',
    sira: 90,
    dugme,
  });
  // Kayıt defteri eklenti düğmelerini "Raporu Kopyala"nın arkasına dizer; iki indirme eylemi
  // yan yana dursun diye grup Word düğmesinin hemen yanına alınır.
  window.TakbisEk.dinle('gorunum', ({ kok } = {}) => {
    if (!sayfaVar) return;
    const bas = kok && kok.querySelector ? kok : document;
    const word = bas.querySelector('.rapor-head .copybtn.birincil');
    const grup = bas.querySelector('.rapor-head .sablon-grup');
    if (word && grup && word.nextElementSibling !== grup) word.after(grup);
    dugmeBilgisiniTazele();
  });
})();
