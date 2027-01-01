// Parsel konumunu kullanıcı getirir: haritada işaretler, Parsel Sorgu'dan indirdiği dosyayı seçer ya da
// koordinat / Google Haritalar bağlantısı yapıştırır.
//
// Neden otomatik değil: TKGM, Parsel Sorgu'yu Aralık 2026'da e-Devlet girişine bağladı; sitenin kullandığı
// açık servis o günden beri yanıt vermiyor ve kullanım koşulları izinsiz servis erişimini yasaklıyor.
// TKGM_ACIK=false iken siteden TKGM'ye hiç istek gitmez (ana sayfa ve imar.js bu bayrağa bakar); servis
// yeniden açılır ya da protokol yapılırsa tek satırla eski akış döner.
//
// Saf işlevler window.TakbisKonum üzerindedir; test/konum-elle.test.js sınar. Dosya tarayıcıda okunur.
(function () {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;
  const TKGM_ACIK = false;
  const PARSEL_SORGU = 'https://parselsorgu.tkgm.gov.tr/';
  const KAYNAK_ADI = { elle: 'Haritada işaretlendi', koordinat: 'Girilen koordinat', dosya: 'Parsel dosyası', belediye: 'Belediyenin imar sonucu' };
  const DOSYA_SINIRI = 3 * 1024 * 1024, KOSE_SINIRI = 8000;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (ad) => { const y = W.TakbisEk && W.TakbisEk.yardimci; return y && y.ic ? y.ic(ad) : ''; };
  const ust = (s) => String(s == null ? '' : s).toLocaleUpperCase('tr-TR').replace(/[İŞĞÜÖÇÂ]/g, (c) => ({ 'İ': 'I', 'Ş': 'S', 'Ğ': 'G', 'Ü': 'U', 'Ö': 'O', 'Ç': 'C', 'Â': 'A' }[c])).trim();

  // --- Koordinat ---
  const trIci = (lat, lon) => lat >= 35 && lat <= 43 && lon >= 25 && lon <= 46;
  function sinirla(a, b) {
    const [x, y] = [Number(a), Number(b)].map((n) => Number(n.toFixed(6)));
    if (trIci(x, y)) return { lat: x, lon: y };
    return trIci(y, x) ? { lat: y, lon: x } : null;   // boylam önce yazılmış
  }
  function koordinatCoz(girdi) {
    const s = String(girdi == null ? '' : girdi).trim().slice(0, 2000);
    if (/^https?:/i.test(s)) {
      let t = s;
      try { t = decodeURIComponent(s); } catch (e) { /* bozuk kodlama: olduğu gibi aranır */ }
      const m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(t) || /[?&](?:q|query|ll|center|destination)=\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/.exec(t) || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(t);
      return m ? sinirla(m[1], m[2]) : null;
    }
    // Etiket ("Boylam:") ya da yön harfi (E/D doğu, N/K kuzey) varsa sıra ona göre; yoksa enlem önce sayılır
    // Harf sayının önünde de arkasında da olabilir; iki yazımda da ilk harf ilk sayınındır.
    const etiket = ust(s), yon = /(?:^|[^A-Z])(N|K|E|D|KUZEY|NORTH|DOGU|EAST)(?![A-Z])/.exec(etiket);
    const ters = (etiket.indexOf('BOYLAM') >= 0 && etiket.indexOf('ENLEM') > etiket.indexOf('BOYLAM')) || (!!yon && /^[ED]/.test(yon[1]));
    const derece = [...s.matchAll(/(\d{1,3})\s*°\s*(\d{1,2})\s*['’′](?:\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:"|”|″|'')?)?\s*([NKED])?/gi)];
    const dms = derece.map((m) => Number(m[1]) + Number(m[2]) / 60 + Number((m[3] || '0').replace(',', '.')) / 3600);
    if (dms.length === 2) return ters ? sinirla(dms[1], dms[0]) : sinirla(dms[0], dms[1]);
    let n = s.match(/\d{1,3}\.\d{2,}/g) || [];
    if (!n.length) n = (s.match(/\d{1,3},\d{2,}/g) || []).map((x) => x.replace(',', '.'));
    return n.length !== 2 ? null : ters ? sinirla(n[1], n[0]) : sinirla(n[0], n[1]);
  }

  // --- Geometri ---
  function icindeMi(x, y, halkalar) {
    let ic2 = false;
    for (const h of halkalar) for (let i = 0, j = h.length - 1; i < h.length; j = i++) {
      const [xi, yi] = h[i], [xj, yj] = h[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ic2 = !ic2;
    }
    return ic2;
  }
  function halka(h) {   // işaretli alan (derece²) ve ağırlık merkezi
    let a = 0, cx = 0, cy = 0;
    const [x0, y0] = h[0];
    for (let i = 0, j = h.length - 1; i < h.length; j = i++) {
      const x1 = h[j][0] - x0, y1 = h[j][1] - y0, x2 = h[i][0] - x0, y2 = h[i][1] - y0, k = x1 * y2 - x2 * y1;
      a += k / 2; cx += (x1 + x2) * k; cy += (y1 + y2) * k;
    }
    return { a: Math.abs(a), x: a ? x0 + cx / (6 * a) : x0, y: a ? y0 + cy / (6 * a) : y0 };
  }
  // En büyük parçanın ağırlık merkezi; girintili parselde dışarı düşerse içteki en geniş kesitin ortası
  function merkezBul(parcalar) {
    const p = parcalar.map((h) => ({ h, ...halka(h[0]) })).sort((a, b) => b.a - a.a)[0];
    let { x, y } = p;
    if (!icindeMi(x, y, p.h)) {
      const ys = p.h[0].map((k) => k[1]), alt = Math.min(...ys), ust2 = Math.max(...ys);
      let en = 0;
      for (let i = 1; i < 12; i++) {
        const yy = alt + ((ust2 - alt) * (i + 0.013)) / 12, xs = [];
        for (const h of p.h) for (let a = 0, b = h.length - 1; a < h.length; b = a++) if ((h[a][1] > yy) !== (h[b][1] > yy)) xs.push(((h[b][0] - h[a][0]) * (yy - h[a][1])) / (h[b][1] - h[a][1]) + h[a][0]);
        xs.sort((a, b) => a - b);
        for (let a = 0; a + 1 < xs.length; a += 2) if (xs[a + 1] - xs[a] > en) { en = xs[a + 1] - xs[a]; x = (xs[a] + xs[a + 1]) / 2; y = yy; }
      }
    }
    return { lat: Number(y.toFixed(6)), lon: Number(x.toFixed(6)) };
  }
  function alanM2(parcalar, lat) {
    const f = (lat * Math.PI) / 180, mLat = 111132.95 - 559.82 * Math.cos(2 * f) + 1.175 * Math.cos(4 * f), mLon = 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f);
    return Math.round(parcalar.reduce((t, h) => t + h.reduce((s, r, i) => s + (i ? -1 : 1) * halka(r).a, 0), 0) * mLat * mLon * 100) / 100;
  }

  // GeoJSON sınırı → { merkez, hesapAlani, geometry }. Türkiye dışı ya da bozuk sınırda hata adı döner.
  function sinirCoz(g) {
    const ham = g && g.type === 'Polygon' ? [g.coordinates] : g && g.type === 'MultiPolygon' ? g.coordinates : [];
    const yuvarla = (h) => (Array.isArray(h) ? h : []).filter((k) => Array.isArray(k) && Number.isFinite(k[0]) && Number.isFinite(k[1])).map((k) => [Number(k[0].toFixed(7)), Number(k[1].toFixed(7))]);
    const parcalar = ham.map((p) => (Array.isArray(p) ? p : []).map(yuvarla).filter((h) => h.length > 2)).filter((p) => p.length), koseler = parcalar.flat(2);
    if (!parcalar.length) return 'yok';
    if (koseler.length > KOSE_SINIRI) return 'cok';
    if (!koseler.every(([x, y]) => trIci(y, x))) return 'sistem';
    const merkez = merkezBul(parcalar);
    return { merkez, hesapAlani: alanM2(parcalar, merkez.lat), geometry: parcalar.length === 1 ? { type: 'Polygon', coordinates: parcalar[0] } : { type: 'MultiPolygon', coordinates: parcalar } };
  }
  function sinirdanKonum(g) { const k = sinirCoz(g); return typeof k === 'string' ? null : k; }

  // --- Parsel dosyası: GeoJSON ya da KML ---
  const ALANLAR = {
    ada: /^(ADA|ADANO|ADA NO)$/, parsel: /^(PARSEL|PARSELNO|PARSEL NO)$/, alan: /^(ALAN|TAPUALAN|TAPU ALANI|YUZOLCUM|YUZOLCUMU|PARSELALAN)$/, nitelik: /^(NITELIK|CINS|CINSI)$/,
    mevkii: /^MEVKII?$/, pafta: /^(PAFTA|PAFTANO|PAFTA NO)$/, zeminKmdurum: /^(ZEMINKMDURUM|ZEMIN KM DURUM)$/, il: /^(IL|ILAD|IL ADI)$/, ilce: /^(ILCE|ILCEAD|ILCE ADI)$/, mahalle: /^(MAHALLE|MAHALLEAD|MAHALLE ADI)$/,
  };
  function bilgiler(oz) {
    const out = {};
    for (const [k, desen] of Object.entries(ALANLAR)) {
      const a = Object.keys(oz || {}).find((x) => desen.test(ust(x).replace(/[_\s]+/g, ' ')));
      out[k] = a && oz[a] != null && typeof oz[a] !== 'object' ? String(oz[a]).trim().slice(0, 120) : '';
    }
    return out;
  }
  function geojsonKayitlari(metin) {
    let j;
    try { j = JSON.parse(metin); } catch (e) { throw new Error('Dosya okunamadı; GeoJSON bozuk görünüyor. Parsel Sorgu’dan yeniden indirin.'); }
    const oz = Array.isArray(j && j.features) ? j.features : [j && j.type === 'Feature' ? j : { geometry: j, properties: {} }];
    return oz.filter((f) => f && f.geometry && /^(Multi)?Polygon$/.test(f.geometry.type)).map((f) => ({
      bilgi: bilgiler(f.properties), sinir: f.geometry,
    }));
  }
  function kmlKayitlari(metin) {
    const coz = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    const halkaOku = (s) => s.trim().split(/\s+/).map((k) => k.split(',').slice(0, 2).map(Number));
    return (metin.match(/<Placemark[\s>][\s\S]*?<\/Placemark>/gi) || []).map((p) => {
      const oz = {};
      for (const m of p.matchAll(/<Data\s+name="([^"]*)"[^>]*>[\s\S]*?<value>([\s\S]*?)<\/value>/gi)) oz[m[1]] = coz(m[2]);
      for (const m of p.matchAll(/<SimpleData\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/SimpleData>/gi)) oz[m[1]] = coz(m[2]);
      const bilgi = bilgiler(oz), ad = coz((/<name>([\s\S]*?)<\/name>/i.exec(p) || [])[1] || ''), not = coz((/<description>([\s\S]*?)<\/description>/i.exec(p) || [])[1] || '');
      const iki = /^(\d+)\s*\/\s*(\d+)$/.exec(ad);
      bilgi.ada = bilgi.ada || (iki && iki[1]) || (/\bAda(?: No)?\b\D{0,8}(\d+)/i.exec(not) || [])[1] || '';
      bilgi.parsel = bilgi.parsel || (iki && iki[2]) || (/\bParsel(?: No)?\b\D{0,8}(\d+)/i.exec(not) || [])[1] || '';
      const parcalar = (p.match(/<Polygon[\s>][\s\S]*?<\/Polygon>/gi) || []).map((g) => [...g.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/gi)].map((m) => halkaOku(m[1])));
      return { bilgi, sinir: { type: 'MultiPolygon', coordinates: parcalar } };
    }).filter((k) => k.sinir.coordinates.length);
  }
  const no = (x) => String(x || '').trim().replace(/^0+(?=\d)/, '');
  const ayni = (a, b) => no(a.ada) === no(b.ada) && no(a.parsel) === no(b.parsel);
  function parselDosyasiCoz(ad, metin, beklenen = {}) {
    const t = String(metin || '').replace(/^\ufeff/, '').trim();
    const kml = /<kml[\s>]/i.test(t.slice(0, 2000)) || /\.kml$/i.test(ad);
    if (!kml && !/^[[{]/.test(t)) throw new Error('Bu dosya türü okunmuyor. Parsel Sorgu’dan parseli GeoJSON ya da KML olarak indirin.');
    const kayitlar = kml ? kmlKayitlari(t) : geojsonKayitlari(t);
    const kayit = (beklenen.ada && kayitlar.find((k) => ayni(k.bilgi, beklenen))) || kayitlar[0];
    if (!kayit) throw new Error('Dosyada parsel sınırı yok. Parseli seçip yeniden indirin.');
    const k = sinirCoz(kayit.sinir);
    if (k === 'yok') throw new Error('Dosyada parsel sınırı yok. Parseli seçip yeniden indirin.');
    if (k === 'cok') throw new Error('Dosya çok ayrıntılı; yalnız tek parseli içeren dosyayı seçin.');
    if (k === 'sistem') throw new Error('Dosyadaki koordinatlar enlem/boylam (WGS84) değil ya da Türkiye dışında. GeoJSON’u WGS84 olarak indirin.');
    return { ...kayit.bilgi, ...k };
  }
  const yer = (x) => ust(x).replace(/\b(MAHALLESI|MAHALLE|MAH|KOYU|KOY)\b\.?/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
  function dosyaUyumu(d, belge) {
    for (const [k, ad] of [['il', 'ilindeki'], ['ilce', 'ilçesindeki']]) {
      if (d[k] && belge[k] && yer(d[k]) !== yer(belge[k])) return `Bu dosya ${d[k]} ${ad} bir parsele ait, belgeniz ise ${belge[k]}. Doğru parselin dosyasını seçin.`;
    }
    if (!d.ada || !d.parsel || !belge.ada || !belge.parsel || ayni(d, belge)) return '';
    return `Bu dosya ${d.ada}/${d.parsel} parseline ait, belgenizdeki parsel ise ${belge.ada}/${belge.parsel}. Doğru parselin dosyasını seçin.`;
  }

  // Reddedilmeyen ama doğrulanamayan dosya: konumla birlikte saklanıp ekranda gösterilir
  function dosyaUyarisi(d, belge) {
    const u = [];
    if (!d.ada || !d.parsel) u.push('dosyada ada ve parsel yazmıyor, doğru parsel olduğu doğrulanamadı');
    const a = yer(d.mahalle), b = yer(belge.mahalle);
    if (a && b && a !== b && !` ${a} `.includes(` ${b} `) && !` ${b} `.includes(` ${a} `)) u.push(`dosyadaki mahalle (${d.mahalle}) belgenizdekinden (${belge.mahalle}) farklı`);
    return u.join('; ');
  }
  // Konum değişince eski yere ait bilgiler (adres kodu, yakın çevre) kalmasın
  function konumaBagliSil(item) { for (const k of ['uavt', 'uavtSecili', 'uavtAdres', 'uavtListe', 'uavtHata', 'cevre']) delete item[k]; return item; }
  // Çok köşeli sınır tarayıcı deposunu şişirmesin: biçimi koruyarak köşe azaltılır (Douglas-Peucker, ~0,2 m'den başlar)
  function seyrelt(h, tol) {
    const tut = new Uint8Array(h.length), yigin = [[0, h.length - 1]], k = Math.cos((h[0][1] * Math.PI) / 180);
    tut[0] = tut[h.length - 1] = 1;
    while (yigin.length) {
      const [a, b] = yigin.pop(), [x1, y1] = h[a], dx = (h[b][0] - x1) * k, dy = h[b][1] - y1, u = Math.hypot(dx, dy);
      let en = 0, yerI = -1;
      for (let i = a + 1; i < b; i++) { const px = (h[i][0] - x1) * k, py = h[i][1] - y1, d = u ? Math.abs(px * dy - py * dx) / u : Math.hypot(px, py); if (d > en) { en = d; yerI = i; } }
      if (en > tol && yerI > 0) { tut[yerI] = 1; yigin.push([a, yerI], [yerI, b]); }
    }
    return h.filter((_, i) => tut[i]);
  }
  function sadelestir(g, sinir = 19000) {
    let son = g;
    for (let tol = 2e-6; JSON.stringify(son).length > sinir && tol < 1e-4; tol *= 1.6) {
      const f = (h) => { const y = seyrelt(h, tol); return y.length > 3 ? y : h; };
      son = { type: g.type, coordinates: g.type === 'Polygon' ? g.coordinates.map(f) : g.coordinates.map((p) => p.map(f)) };
    }
    return son;
  }

  // --- İmar planı paftası (Bakanlık, kesinleşmiş uygulama imar planı) ---
  // Yalnız resimdir: servis okunmasına izin vermez, rapora da girmez. Kutu işaretlenmeden istek gitmez.
  const PAFTA = {
    url: 'https://tucbs-public-api.csb.gov.tr/trk_eplan_kesinlesmis_uip_wms', ad: 'İmar planı paftası',
    secenek: { layers: 'tucbs_UIP', version: '1.3.0', format: 'image/png', transparent: true, opacity: 0.8, maxZoom: 19, attribution: 'İmar planı: Çevre, Şehircilik ve İklim Değişikliği Bakanlığı' },
  };
  const PAFTA_NOT = 'Pafta Bakanlığın e-Plan servisinden gelir ve bilgi amaçlıdır. Çizim görünmüyorsa belediyenin planı oraya yüklenmemiş olabilir.';
  function paftaEkle(harita, L, yaz) {
    let gelen = 0, dusen = 0;
    const katman = L.tileLayer.wms(PAFTA.url, { ...PAFTA.secenek });
    katman.on('add', () => { gelen = 0; dusen = 0; yaz(PAFTA_NOT); });
    katman.on('tileload', () => { gelen++; });
    katman.on('tileerror', () => { dusen++; });
    katman.on('load', () => yaz(dusen && !gelen ? 'Bakanlığın pafta servisi yanıt vermedi; biraz sonra yeniden deneyin.' : PAFTA_NOT));
    katman.on('remove', () => yaz(''));
    L.control.layers(null, { [PAFTA.ad]: katman }, { collapsed: false }).addTo(harita);
  }

  // --- Ekran ---
  function panelHtml(item) {
    return `<div class="konum-ekle" data-konum-id="${esc(item && item.id)}">
      <p>TKGM, Parsel Sorgu’yu Aralık 2026’da e-Devlet girişine bağladığı için parsel konumu artık kendiliğinden gelmiyor. Konumu bir kez ekleyin; harita, adres ve yakın çevre açılır.</p>
      <div class="konum-yollar">
        <button type="button" class="copybtn wide" data-konum="harita">${ic('pin')} Haritada işaretle</button>
        <button type="button" class="copybtn wide" data-konum="dosya" aria-describedby="konum-dosya-not">${ic('file')} Parsel dosyası seç</button>
        <input type="file" class="rr-ignore" data-konum-dosya accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml" hidden>
        <form data-konum-form><input type="text" data-konum-metin autocomplete="off" aria-label="Koordinat ya da Google Haritalar bağlantısı" placeholder="Koordinat ya da Google Haritalar bağlantısı"><button type="submit" class="copybtn wide">Ekle</button></form>
      </div>
      <div class="konum-durum" role="status" aria-live="polite"></div>
      <div class="konum-sec" data-konum-sec hidden><div class="konum-sec-harita" data-konum-harita></div></div>
      <p id="konum-dosya-not" class="alt">Parsel dosyası sınırı ve yüzölçümü de getirir: <a href="${PARSEL_SORGU}" target="_blank" rel="noopener">Parsel Sorgu</a>’ya e-Devlet ile girip parseli açın, GeoJSON ya da KML olarak indirin. Dosya bu cihazda okunur, sunucuya gönderilmez.</p>
    </div>`;
  }

  W.TakbisKonum = { TKGM_ACIK, KAYNAK_ADI, koordinatCoz, parselDosyasiCoz, sinirdanKonum, sadelestir, konumaBagliSil, dosyaUyumu, dosyaUyarisi, icindeMi, paftaEkle, panelHtml };
  if (typeof document === 'undefined' || !document.addEventListener) return;

  const durumYaz = (kok, metin, hata) => { const d = kok.querySelector('.konum-durum'); if (d) d.innerHTML = metin ? `${hata ? ic('warn') + ' ' : ''}<span${hata ? ' class="err"' : ''}>${esc(metin)}</span>` : ''; };
  const kokBul = (el) => el.closest && el.closest('.konum-ekle');
  const belgeBul = (kok) => (typeof W.konumBelgesi === 'function' ? W.konumBelgesi(kok.dataset.konumId) : null) || {};
  const ver = (kok, konum) => W.konumVer(kok.dataset.konumId, konum);

  // Mahallenin yaklaşık yeri (OpenStreetMap); yalnız yer adıyla ve aynı mahalle için sayfa başına bir kez sorulur
  const MAHALLE = new Map();
  function mahalleYeri(b, yeniden) {
    const a = ust([b.il, b.ilce, b.mahalle].join('|'));
    if (!MAHALLE.has(a) || (yeniden && MAHALLE.get(a).bos)) { const k = { soz: null, bos: false }; k.soz = mahalleMerkezi(b).then((y) => { k.bos = !y; return y; }); MAHALLE.set(a, k); }
    return MAHALLE.get(a).soz;
  }
  async function mahalleMerkezi({ il, ilce, mahalle }) {
    let ilk = true;
    const m = String(mahalle || '').replace(/\s+(MAHALLES[İI]|MAH\.?|K[ÖO]Y[ÜU])\s*$/i, '').trim();
    for (const [q, zoom] of [[m && `${m} Mahallesi, ${ilce}, ${il}`, 16], [m && `${m}, ${ilce}, ${il}`, 16], [ilce && `${ilce}, ${il}`, 13], [il, 11]]) {
      if (!q) continue;
      if (!ilk) await new Promise((t) => setTimeout(t, 1100));   // servis saniyede bir istek kabul ediyor
      ilk = false;
      try {
        const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: '1', countrycodes: 'tr', 'accept-language': 'tr', q }), { signal: AbortSignal.timeout(8000) });
        const [x] = r.ok ? await r.json() : [];
        const k = x && sinirla(x.lat, x.lon);
        if (k) return { ...k, zoom };
      } catch (e) { return null; }
    }
    return null;
  }
  async function haritaAc(kok, elle) {
    const kap = kok.querySelector('[data-konum-sec]'), el = kok.querySelector('[data-konum-harita]');
    if (!kap.hidden) return;
    kap.hidden = false;
    durumYaz(kok, 'Mahalle haritada aranıyor…');
    const yer = await mahalleYeri(belgeBul(kok), elle);
    if (!kok.isConnected) return;
    if (typeof W.loadLeaflet !== 'function') { durumYaz(kok, 'Harita açılamadı.', true); return; }
    W.loadLeaflet((hata) => {
      if (hata) { kap.hidden = true; durumYaz(kok, 'Harita açılamadı (ağ engeli olabilir). Koordinat yapıştırabilir ya da parsel dosyası seçebilirsiniz.', true); return; }
      if (!kok.isConnected || el.dataset.hazir) return;
      el.dataset.hazir = '1';
      const h = W.L.map(el).setView(yer ? [yer.lat, yer.lon] : [39, 35], yer ? yer.zoom : 6);
      W.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(h);
      h.on('click', (e) => {
        const k = sinirla(e.latlng.lat, e.latlng.lng);
        if (k) ver(kok, { merkez: k, kaynak: 'elle' }); else durumYaz(kok, 'İşaretlenen nokta Türkiye dışında.', true);
      });
      setTimeout(() => h.invalidateSize(), 200);
      durumYaz(kok, yer ? 'Harita mahallenin yaklaşık ortasında açıldı. Parselin üstüne tıklayın; işareti sonra sürükleyip düzeltebilirsiniz.' : 'Parselin yerini bulup üstüne tıklayın; işareti sonra sürükleyip düzeltebilirsiniz.');
    });
  }
  W.TakbisKonum.haritayiAc = (id) => { const kok = document.querySelector(`.konum-ekle[data-konum-id="${CSS.escape(String(id))}"]`); if (kok) haritaAc(kok); };
  W.TakbisKonum.suruklendi = (id, n) => { const k = sinirla(n.lat, n.lng); if (k) W.konumVer(id, { merkez: k, kaynak: 'elle' }); };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-konum]'), kok = b && kokBul(b);
    if (!kok || b.disabled) return;
    const is = b.dataset.konum;
    if (is === 'harita') haritaAc(kok, true);
    if (is === 'dosya') kok.querySelector('[data-konum-dosya]').click();
  });
  document.addEventListener('submit', (e) => {
    const kok = e.target.matches('[data-konum-form]') && kokBul(e.target);
    if (!kok) return;
    e.preventDefault();
    const metin = kok.querySelector('[data-konum-metin]').value, k = koordinatCoz(metin);
    if (k) ver(kok, { merkez: k, kaynak: 'koordinat' });
    else durumYaz(kok, /goo\.gl/.test(metin) ? 'Kısa bağlantı açılamıyor. Bağlantıyı tarayıcıda açıp adres çubuğundaki uzun adresi yapıştırın.' : 'Koordinat okunamadı. Örnek: 40.1885, 29.0610', true);
  });
  document.addEventListener('change', async (e) => {
    const kok = e.target.matches('[data-konum-dosya]') && kokBul(e.target), dosya = kok && e.target.files[0];
    if (!dosya) return;
    e.target.value = '';
    try {
      if (dosya.size > DOSYA_SINIRI) throw new Error('Dosya çok büyük; yalnız tek parseli içeren dosyayı seçin.');
      const belge = belgeBul(kok), d = parselDosyasiCoz(dosya.name, await dosya.text(), belge), engel = dosyaUyumu(d, belge);
      if (engel) throw new Error(engel);
      const { merkez, geometry, pafta, nitelik, mevkii, zeminKmdurum } = d;
      ver(kok, { kaynak: 'dosya', merkez, geometry, pafta, nitelik, mevkii, zeminKmdurum, alan: d.alan, hesapAlani: d.hesapAlani, uyari: dosyaUyarisi(d, belge) });
    } catch (x) { durumYaz(kok, x.message, true); }
  });
  // İmar bölümü belediyenin sonucunda konum bulduysa ve belgede konum yoksa o kullanılır
  document.addEventListener('takbis:konum-onerisi', (e) => { if (typeof W.konumOner === 'function') W.konumOner(e.detail); });
})();
