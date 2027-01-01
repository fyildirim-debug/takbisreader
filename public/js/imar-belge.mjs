// Belediyenin imar durumu çıktısını okur: sonuç sayfasından kopyalanan metin ya da PDF.
//
// Neden var: çoğu belediyenin e-imar sayfası başka sitelerin sorgu yapmasını yasaklıyor. Sorguyu
// kullanıcı belediyenin kendi sayfasında yapar; çıkan sonucu buraya yapıştırır ya da PDF'ini seçer.
// Okuma tarayıcıda biter, belge ve metin hiçbir yere gönderilmez.
//
// Çıktı, sunucudaki belediye sorgusunun (src/imar-belediye.js) sonucuyla aynı biçimdedir; formu
// dolduran kod (imar.js belediyeOneriKur) ikisini ayırt etmez. Değer uydurulmaz: etiketi tanınmayan
// ya da "-" yazılan alan boş kalır.

const TR = { 'İ': 'I', 'Ş': 'S', 'Ğ': 'G', 'Ü': 'U', 'Ö': 'O', 'Ç': 'C', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
const ust = (s) => String(s == null ? '' : s).toLocaleUpperCase('tr-TR').replace(/[İŞĞÜÖÇÂÎÛ]/g, (c) => TR[c]).replace(/\s+/g, ' ').trim();
const tek = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const MAX_METIN = 200000, MAX_SAYFA = 8, MAX_DEGER = 1500;

export const YOK = 'Bu içerikte imar durumu bilgisi bulunamadı. Belediyenin sonuç sayfasını açıp tümünü kopyaladığınızdan (Ctrl+A, Ctrl+C) ya da doğru PDF’i seçtiğinizden emin olun.';

// --- Etiketler -------------------------------------------------------------
// Karşılaştırma ASCII versalde, noktalama ve parantez içi atılarak yapılır: "T.A.K.S." → TAKS,
// "Parsel Alanı (1)" → PARSEL ALANI, "K.A.K.S (Emsal)" → KAKS.
const etiketMetni = (s) => ust(s).replace(/\([^)]*\)/g, ' ').replace(/[.'’`´*%]/g, '').replace(/[:\s]+$/, '').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
const ETIKETLER = [
  ['adaParsel', /^ADA( NO)? ?[/-] ?PARSEL( NO)?$/],
  ['ilIlce', /^IL ?\/ ?ILCE( ADI)?$/],
  ['ada', /^ADA( NO| NUMARASI)?$/],
  ['parsel', /^PARSEL( NO| NUMARASI)?$/],
  ['pafta', /^PAFTA( NO| ADI)?$/],
  ['il', /^ILI?( ADI)?$/],
  ['ilce', /^ILCE(SI| ADI)?$/],
  ['tapuMahalle', /^TAPU (MAHALLESI|MAHALLE|KUTUGU)$/],
  ['mahalle', /^(IDARI )?MAHALLE(SI| ADI|\/KOY( ADI)?)?$/],
  ['alan', /^(PARSEL ALANI|ALAN|HESAP ALANI|TAPU ALANI|KADASTRO ALANI|(PARSEL |AT )?YUZOLCUMU?)( M2| M²)?$/],
  ['planAd', /^((MERI|YURURLUKTEKI|MEVCUT|GECERLI) (UYGULAMA )?IMAR PLANI|(IMAR )?PLAN(IN)? ADI|PLAN TARIHI\/ADI|UYGULAMA IMAR PLANI ADI)$/],
  ['onay', /^((IMAR )?PLAN(I)? )?(ONAY|TASDIK) TARIHI( VE KARAR NO| VE SAYISI|\/SAYISI)?$|^[A-Z]{2,5} ONAY(I)?$/],
  ['karar', /^(MECLIS )?KARAR (NO|SAYISI)$/],
  ['olcek', /^(PLAN(IN)? )?OLCE(GI|K)$/],
  // "Kullanım şekli/amacı" binanın fiilî kullanımıdır, plan fonksiyonu sayılmaz
  ['fonksiyon', /^(IMAR |PLAN )?FONKSIYON(U|LARI| ADI)?$|^(ARAZI|PLAN|PLANDAKI|ALAN) KULLANIMI$|^KULLANIM KARARI$|^LEJANT(I)?$/],
  ['giren', /^FONKSIYON ALANINA GIREN$/],
  ['katAdedi', /^((MAX|MAKS|MAKSIMUM|AZAMI|EN COK|YENCOK) )?KAT (ADEDI|SAYISI)$/],
  ['yukseklik', /^((MAX|MAKS|MAKSIMUM|AZAMI|EN COK) )?(BINA |YAPI )?YUKSEKLI(GI|K)( M)?$|^H ?MA(X|KS)$|^YENCOK( M)?$|^GABARI(SI)?$|^SACAK (SEVIYESI|YUKSEKLIGI)$/],
  ['yapiNizami', /^(INSAAT|YAPI|YAPILASMA|BINA) (NIZAMI|DUZENI|TARZI)$|^NIZAM(I)?$/],
  ['taks', /^(MAX |MAKS |AZAMI )?(TAKS|TABAN ALANI KAT ?SAYISI)$/],
  ['kaks', /^(MAX |MAKS |AZAMI )?(KAKS|EMSAL|KAT ALANI KAT ?SAYISI|KAKS\/EMSAL|EMSAL\/KAKS)$/],
  ['taksKaks', /^TAKS\/(KAKS|EMSAL)$/],
  ['cekme', /^CEKME MESAFE(SI|LERI)$/],
  ['onBahce', /^ON BAHCE( MESAFESI| CEKME MESAFESI)?( M)?$/],
  ['yanBahce', /^YAN BAHCE( MESAFESI| CEKME MESAFESI)?( M)?$/],
  ['arkaBahce', /^ARKA BAHCE( MESAFESI| CEKME MESAFESI)?( M)?$/],
  ['jeolojik', /^(JEOLOJIK|JEOTEKNIK) DURUM(U)?$|^YERLESIME UYGUNLUK( DURUMU)?$/],
  ['not', /^(PARSEL )?(NOT|NOTLAR|NOTU)$|^ACIKLAMA(LAR|SI)?( \d)?$|^KISITLAMA(LAR)?$|^KISITLILIK ACIKLAMASI$|^PLAN FONKSIYON (UYARI|ACIKLAMA)$/],
  ['cografi', /^COGRAFI KOORDINAT(LAR|I)?$|^KOORDINAT$|^ENLEM ?\/? ?BOYLAM$/],
  // Tanınan ama alınmayan etiketler ve bölüm başlıkları: önceki etiketin değeri buraya taşmasın
  ['-', /^(\.|IMAR DURUMU|BINA (DERINLIGI|GENISLIGI)|KOT ALINACAK NOKTA|SU BASMAN KOTU|CADDE\/SOKAK|SOKAK|KAPI NO|PROJEKSIYON|KARTEZYEN KOORDINAT|FONKSIYON ALANINA GIRMEYEN|JEOLOJIK FORMASYON|KADASTRO PARSEL(I| KONUM BILGISI| ADRESI)|PARSEL BILGILERI|PLAN ACIKLAMALARI|ADRES BILGILERI|YALNIZCA BILGI AMACLIDIR)$/],
  ['-', /^(KAPI\/?|DAIRE NO|MEVKI(I)?|BUCAGI|KOYU|CILT(\/SAYFA)?( NO)?|TASINMAZ ID|ARSA PAYI?(\/PAYDA)?|KULLANIM (SEKLI|AMACI|TURU)|TERK VAR MI|TERK SONRASI ALAN|PLAN TURU VE OLCEGI)$/],
  ['bolum', /^PLAN BILGILERI$/],
];
// Sayfadaki düğme ve bağlantı yazıları: ne etiket ne değer
const GURULTU = /^(EMPTYROW|HARITA|YAZDIR|ANA SAYFA|PLAN NOTLARI|SECINIZ|SORGULA|ANA ICERIGE GEC|(GOOGLE|YANDEX|OPENSTREET) MAPS|MEGSIS PARSEL|TKGM ?\| ?PARSEL SORGU)$/;
function etiketBul(s) {
  if (!s || s.length > 60) return '';
  if (s.trim() === '.') return '-';
  const yon = /^CEKME MESAFESI ?\( ?(ON|YAN|ARKA) ?\)$/.exec(ust(s).replace(/[:\s]+$/, ''));
  if (yon) return { ON: 'onBahce', YAN: 'yanBahce', ARKA: 'arkaBahce' }[yon[1]];
  const t = etiketMetni(s).replace(/\?$/, '').trim();
  for (const [k, desen] of ETIKETLER) if (desen.test(t)) return k;
  return '';
}
// "TAKS:0.35", "Yençok: 15 Kat" bir etiketin DEĞERİ olarak da yazılır
const KENDINI_ANLATAN = /^(MAX|MIN|MAKS)? ?(TAKS|KAKS|EMSAL|YENCOK|H ?MAX)$/;
// Tek hücredeki "Etiket: değer" ve "TAKS 0.40"
function ikiliHucre(s) {
  const k = s.indexOf(':');
  if (k > 0 && k <= 48) {
    const e = etiketBul(s.slice(0, k)), d = s.slice(k + 1).trim();
    if (e && d) return [e, d, KENDINI_ANLATAN.test(etiketMetni(s.slice(0, k)))];
  }
  const m = s.length < 70 && /^(\D{2,40}?)\s+(%?\d[\d.,]*\s*(?:m²|m|%|kat)?)$/i.exec(s);
  const e = m && etiketBul(m[1]);
  return e && e !== '-' && e !== 'not' ? [e, m[2], false] : null;
}

// --- Metin → (etiket, değerler) çiftleri -------------------------------------
// "Etiket | değer | etiket | değer" satırı tablo başlığı değildir
const ciftliSatir = (h) => h.length % 2 === 0 && h.some((x) => x && !etiketBul(x)) && h.every((x, n) => !x || !!etiketBul(x) === (n % 2 === 0));
const parselNo = (s) => String(s || '').replace(/\s/g, '').replace('-', '/').replace(/(^|\/)0+(?=\d)/g, '$1');
// Ada/parsel sütunu olan tabloda yalnız istenen (yoksa ilk) parselin satırları kalır; boş hücre üsttekinin devamıdır
function parselSatirlari(baslik, veri, istenen) {
  const yer = (k) => baslik.findIndex((b) => etiketBul(b) === k), ap = yer('adaParsel'), a = yer('ada'), p = yer('parsel');
  if (!veri.length || (ap < 0 && (a < 0 || p < 0))) return { veri, parsel: '' };
  let sonAda = '', sonParsel = '';
  const no = veri.map((v) => {
    if (ap >= 0) return (sonParsel = parselNo(v[ap]) || sonParsel);
    sonAda = v[a] || sonAda; sonParsel = v[p] || sonParsel;
    return parselNo(`${sonAda}/${sonParsel}`);
  });
  const hedef = no.includes(istenen) ? istenen : no[0], kalan = veri.filter((_, i) => no[i] === hedef);
  return { veri: kalan, parsel: kalan.length < veri.length ? hedef : '' };
}
function metinCiftleri(metin, istenen) {
  const out = [];
  let aktif = null;
  // yan: değeri etiketle aynı satırda yazan düzen (tek hücreli "Etiket: değer" dahil)
  const baslat = (k, ham, deger, satir) => { aktif = { k, ham, d: deger ? [deger] : [], satir, yan: !!deger }; out.push(aktif); };
  const satirlar = String(metin).slice(0, MAX_METIN).split(/\r?\n/).map((x) => x.split(/\t| {3,}/).map(tek)).filter((h) => h.some(Boolean));
  const etiketsiz = (h) => !h.some((x) => etiketBul(x) || ikiliHucre(x));
  for (let i = 0; i < satirlar.length; i++) {
    const ham = satirlar[i], dolu = ham.filter(Boolean), alt = satirlar[i + 1] || [];
    // Başlık satırlı tablo: rakamsız satırda en az iki etiket, altında aynı sayıda hücreli etiketsiz satır(lar).
    // Başlıkta tanınmayan sütun da yer tutar; yoksa değerler yan sütuna kayar.
    if (dolu.filter(etiketBul).length >= 2 && !dolu.some((h) => /\d/.test(h)) && alt.length === ham.length && !ciftliSatir(ham) && etiketsiz(alt)) {
      const hepsi = [], tablo = i;
      while (satirlar[i + 1] && satirlar[i + 1].length === ham.length && etiketsiz(satirlar[i + 1])) hepsi.push(satirlar[++i]);
      const { veri, parsel } = parselSatirlari(ham, hepsi, istenen);
      if (parsel) out.push({ k: 'baskaParsel', ham: '', d: [parsel] });
      ham.forEach((b, n) => { const k = etiketBul(b); if (k) out.push({ k, ham: b, d: veri.map((v) => v[n]), tablo }); });
      aktif = null;
      continue;
    }
    // Değeriyle aynı satırda duran tanınmayan etiket ("Yol Cephesi | 12 m") önceki etiketin devamı değildir
    if (aktif && aktif.yan && ham[0] && dolu.length > 1 && !etiketBul(ham[0]) && !ikiliHucre(ham[0]) && !etiketBul(ham[1]) && !/^[:=]$/.test(ham[0])) { aktif = null; if (!dolu.some((h) => etiketBul(h) || ikiliHucre(h))) continue; }
    for (const h of dolu) {
      if (GURULTU.test(ust(h)) || /^[:=]$/.test(h)) continue;
      const e = etiketBul(h);
      if (e) { baslat(e, h, '', i); continue; }
      const iki = ikiliHucre(h);
      // "TAKS: 0.35" ancak TAKS etiketinin kendi değeriyse değer sayılır; başka boş etikete yazılmaz
      if (iki && !(iki[2] && aktif && !aktif.d.length && aktif.k === iki[0])) { baslat(iki[0], h, iki[1], i); continue; }
      if (aktif) { aktif.d.push(h.slice(0, MAX_DEGER)); if (aktif.satir === i) aktif.yan = true; }
    }
  }
  return out;
}

// --- PDF metin parçaları → (etiket, değerler) çiftleri -----------------------
// Inter gibi yazı tipleri versal yanındaki noktalamayı özel kodla yazar; diğer özel kodlar simgedir
const OZEL = { '\ue081': '(', '\ue082': ')', '\ue088': '-', '\ue092': ':', '\ue09b': '=' };
const ozelCoz = (s) => s.replace(/[\ue000-\uf8ff]/g, (c) => OZEL[c] || '');
function hucreler(parcalar) {
  const p = parcalar.map((x) => ({ ...x, metin: ozelCoz(x.metin) })).filter((x) => x.metin.trim() && x.h > 0);
  const boylar = p.map((x) => x.h).sort((a, b) => a - b), orta = boylar[boylar.length >> 1] || 8;
  const satirlar = [];
  for (const x of p.sort((a, b) => b.y - a.y || a.x - b.x)) {
    if (x.h < orta * 0.8 && /^\(?\d\)?$/.test(x.metin.trim())) continue;   // üst simge dipnot numarası
    const s = satirlar[satirlar.length - 1];
    if (s && Math.abs(s.y - x.y) <= x.h * 0.3) s.p.push(x); else satirlar.push({ y: x.y, p: [x] });
  }
  const out = [];
  for (const s of satirlar) {
    let h = null;
    for (const x of s.p.sort((a, b) => a.x - b.x)) {
      const bosluk = h ? x.x - h.x1 : 0;
      if (h && bosluk <= x.h * 0.95) { h.metin += (bosluk > x.h * 0.12 ? ' ' : '') + x.metin; h.x1 = Math.max(h.x1, x.x + x.g); } else {
        h = { metin: x.metin, x0: x.x, x1: x.x + x.g, y: x.y, h: x.h };
        out.push(h);
      }
    }
  }
  for (const h of out) {
    h.metin = tek(h.metin); h.etiket = etiketBul(h.metin);
    const iki = !h.etiket && ikiliHucre(h.metin);
    if (iki && !iki[2]) { [h.etiket, h.ic] = iki; }
  }
  // "Çekme Mesafesi" etiketinin yönü alt satırda yazılabilir
  for (const h of out) {
    const yon = h.etiket ? '' : (/^\(\s*(ON|YAN|ARKA)\s*\)$/.exec(ust(h.metin)) || [])[1];
    const e = yon && out.find((x) => x.etiket === 'cekme' && !x.ic && x.y > h.y && x.y - h.y <= h.h * 1.6 && Math.abs(x.x0 - h.x0) <= 30);
    if (e) { e.etiket = { ON: 'onBahce', YAN: 'yanBahce', ARKA: 'arkaBahce' }[yon]; e.altY = h.y; h.metin = ''; }
  }
  return out.filter((h) => h.metin && !/^[:=]$/.test(h.metin));
}
// Hücreleri bloklara toplar: çok satırlı değer ve iki satıra bölünmüş etiket tek blok olur
function bloklar(hc) {
  const etiketli = (h) => hc.some((e) => e.etiket && e.x1 <= h.x0 + 2 && Math.abs(e.y - h.y) < h.h * 0.35);
  const out = [];
  for (const h of hc) {
    if (h.etiket) { out.push({ satirlar: [h], x0: h.x0, x1: h.x1, ust: h.y, alt: h.altY || h.y, h: h.h, etiket: h.etiket, ic: h.ic }); continue; }
    const kendi = etiketli(h);
    const b = out.find((o) => !o.etiket && o.alt > h.y && o.alt - h.y <= h.h * 1.45 && !(kendi && o.kendi)
      && (Math.abs(o.x0 - h.x0) <= 4 || Math.abs(o.x1 - h.x1) <= 4 || Math.abs((o.x0 + o.x1) - (h.x0 + h.x1)) <= 8));
    if (b) { b.satirlar.push(h); b.x0 = Math.min(b.x0, h.x0); b.x1 = Math.max(b.x1, h.x1); b.alt = h.y; b.kendi = b.kendi || kendi; } else out.push({ satirlar: [h], x0: h.x0, x1: h.x1, ust: h.y, alt: h.y, h: h.h, etiket: '', kendi });
  }
  for (const b of out) if (!b.etiket && b.satirlar.length > 1 && b.satirlar.length <= 3) b.etiket = etiketBul(b.satirlar.map((s) => s.metin).join(' '));
  return out;
}
function sayfaCiftleri(parcalar) {
  const bl = bloklar(hucreler(parcalar));
  const etiketler = bl.filter((b) => b.etiket).map((b) => ({ ...b, orta: (b.ust + b.alt) / 2, degerler: [] }));
  const bos = [];
  for (const v of bl.filter((b) => !b.etiket)) {
    const orta = (v.ust + v.alt) / 2, yari = (v.ust - v.alt) / 2;
    // Soldaki en yakın etiket; düşeyde bloğun hizasında olmalı
    const kendi = v.satirlar.length === 1 && ikiliHucre(v.satirlar[0].metin);
    const aday = etiketler.filter((e) => !e.ic && !(kendi && kendi[2] && kendi[0] !== e.etiket) && e.x1 <= v.x0 + 2 && Math.abs(e.orta - orta) - yari <= v.h * 0.9)
      .sort((a, b) => (Math.abs(a.x1 - b.x1) > 40 ? b.x1 - a.x1 : Math.abs(a.orta - orta) - Math.abs(b.orta - orta)))[0];
    if (aday) aday.degerler.push(v); else bos.push(v);
  }
  // Başlık satırlı tablo: sağında değeri olmayan etiketin değeri hemen altındadır
  for (const e of etiketler) {
    if (e.degerler.length || e.ic) continue;
    // Alt alta birden çok satır olabilir (fonksiyon başına bir satır); ilk etikette durulur
    for (let taban = e.alt; ;) {
      const altta = (b) => b.ust < taban && taban - b.ust <= e.h * 3.2 && Math.abs((b.x0 + b.x1) - (e.x0 + e.x1)) / 2 <= Math.max(b.x1 - b.x0, e.x1 - e.x0) / 2 + 6;
      const ilk = [...bos, ...etiketler].filter(altta).sort((a, b) => b.ust - a.ust)[0];
      if (!ilk || ilk.etiket) break;
      e.degerler.push(ilk); bos.splice(bos.indexOf(ilk), 1); taban = ilk.alt;
      e.tablo = (etiketler.find((x) => x.tablo != null && Math.abs(x.orta - e.orta) <= e.h) || { tablo: e.orta }).tablo;
    }
  }
  // Hücreleri boş kalan sütun da tablonundur: eksikliği söylenebilsin
  for (const e of etiketler) if (e.tablo == null && !e.ic && !e.degerler.length) e.tablo = (etiketler.find((x) => x.tablo != null && Math.abs(x.orta - e.orta) <= e.h) || {}).tablo;
  // Etiketsiz duran "TAKS: 0.40" kendi başına bir çifttir
  for (const v of bos) { const iki = v.satirlar.length === 1 && ikiliHucre(v.satirlar[0].metin); if (iki) etiketler.push({ ...v, etiket: iki[0], ic: iki[1], degerler: [] }); }
  // Başlığın altında birden çok değer bloğu varsa tablodur ve her blok bir satırıdır; tek blok sarılmış değerdir
  const cokSatir = (e) => e.tablo != null && etiketler.some((x) => x.tablo === e.tablo && x.degerler.length > 1 && (x.etiket === 'fonksiyon' || KOSUL_ETIKETI.includes(x.etiket)));
  return etiketler.sort((a, b) => (Math.abs(a.ust - b.ust) > 4 ? b.ust - a.ust : a.x0 - b.x0)).map((e) => {
    const l = e.degerler.sort((a, b) => b.ust - a.ust || a.x0 - b.x0).map((b) => b.satirlar.map((s) => s.metin)), tablo = cokSatir(e);
    return { k: e.etiket, ham: e.satirlar.map((s) => s.metin).join(' '), sarili: true, tablo: tablo ? e.tablo : undefined, d: e.ic ? [e.ic] : tablo ? l.map((x) => x.join(' ')) : l.flat() };
  });
}

// --- Değerler ----------------------------------------------------------------
const bosMu = (s) => /^(0([.,]0+)?)?$/.test(ust(s).replace(/M²|M2|\bM\b|[\s.\-–—()*%:]/g, (x) => (x === '.' ? '.' : '')).replace(/^\.+$/, ''));
const SOZLU = [[/YONETMELI/, 'Yönetmeliğe göre'], [/PLAN NOTU?/, 'Plan notuna bakınız'], [/^SERBEST$/, 'Serbest']];
function sozluDeger(s) { const t = ust(s), x = SOZLU.find(([d]) => d.test(t)); return x ? x[1] : ''; }
const sayilar = (s) => [...new Set(String(s).match(/\d+(?:[.,]\d+)?/g) || [])];
// Birden çok sayı ("1.20 - 0.20", "5-10") ve "H/2", "Z+4" gibi ifadeler; düz yazı değil
const ifadeMi = (s) => /\d/.test(s) && !/[A-Z]{2,}/.test(ust(s).replace(/\b(MAX|MAKS|MIN|TAKS|KAKS|EMSAL|KAT|ZEMIN|BODRUM|CEKME|HMAX|HMAKS|YENCOK|VE)\b/g, ''));
const ilkDeger = (d) => tek((d || [])[0]);
// "34.421,40" → 34421.4, "226.46" → 226.46, "1.250" → 1250
function alanOku(s) {
  const m = /\d[\d.,]*/.exec(String(s || ''));
  if (!m) return null;
  const t = m[0].replace(/[.,]$/, '');
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}
function katsayi(d, etiket) {
  const s = ilkDeger(d).replace(/(^|[\s:=])[.,](?=\d)/g, (_, a) => a + '0.');   // ".40"
  if (bosMu(s)) return '';
  const n = sayilar(s);
  if (!n.length) return sozluDeger(s);
  if (n.length > 1) return ifadeMi(s) ? s.slice(0, 60) : '';
  if (!ifadeMi(s)) return '';
  const x = Number(n[0].replace(',', '.'));
  if (/%/.test(s) || (/%/.test(etiket) && x > (/KAKS|EMSAL/.test(ust(etiket).replace(/\./g, '')) ? 10 : 1))) return (x / 100).toFixed(2).replace('.', ',');
  return n[0].replace('.', ',');
}
function katOku(s) {
  if (bosMu(s)) return '';
  const n = sayilar(s);
  if (!n.length || !ifadeMi(s)) return sozluDeger(s);
  return n.length > 1 || /\+/.test(s) ? tek(s).slice(0, 40) : String(parseInt(n[0], 10));
}
// "Yençok: 15 Kat" yükseklik değil kat sınırıdır; "15.50 m (5 Kat)" ikisini birden verir
function yukseklikOku(s) {
  if (bosMu(s)) return { hmax: '', kat: '' };
  const m = /(\d+(?:[.,]\d+)?)\s*KAT\b/.exec(ust(s));
  // "Z+4 Kat", "9.50 m (3 kat) - 12.50 m (4 kat)": tek sayıya indirgenmez
  if (m && ifadeMi(s) && (/\+/.test(s) || ust(s).match(/\d\s*KAT\b/g).length > 1)) return { hmax: '', kat: tek(s).replace(/^YEN[ÇC]OK\s*:?\s*/i, '').slice(0, 60) };
  const kalan = m ? ust(s).replace(m[0], ' ') : ust(s), n = sayilar(kalan);
  const hmax = n.length === 1 && ifadeMi(s) ? n[0].replace('.', ',') : n.length > 1 && ifadeMi(s) ? tek(s).slice(0, 60) : m ? '' : sozluDeger(s);
  return { hmax, kat: m ? m[1].replace('.', ',') : '' };
}
function mesafeOku(s) {
  if (bosMu(s)) return '';
  const n = sayilar(s);
  if (!n.length || !ifadeMi(s)) return sozluDeger(s);
  if (n.length === 1 && !/\//.test(s)) return n[0].replace('.', ',').replace(/,0+$/, '').replace(/(,\d*?)0+$/, '$1');
  return tek(s).slice(0, 40);
}
const NIZAM_KODU = { A: 'Ayrık', B: 'Bitişik', BL: 'Blok' };
function nizamOku(s) {
  if (bosMu(s)) return { nizam: '', kat: '' };
  const m = /^(A|BL|B)(?:\s*-?\s*(\d{1,2}))?$/.exec(ust(s));
  return m ? { nizam: NIZAM_KODU[m[1]], kat: m[2] || '' } : { nizam: sozluDeger(s) || tek(s).replace(/\s+(N[İIiı]ZAM|D[ÜUüu]ZEN)[Iİıi]?$/i, '').slice(0, 40), kat: '' };
}
const TARIH = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/;
function tarihOku(s) { const m = TARIH.exec(String(s || '')); return m ? `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3]}` : ''; }
const tarihSira = (g) => g.split('-').reverse().join('');
const olcekOku = (s) => { const m = /1\s*\/\s*(\d{1,3}\.\d{3}|\d{3,6})\b/.exec(String(s || '')); return m ? `1/${m[1].replace('.', '')}` : ''; };
// Yer adı: harfle başlar, "Kapı/" ya da "Sokak:" gibi yarım etiket değildir
const yerAdi = (s, n) => (/^[A-ZÇĞİÖŞÜa-zçğıöşü]/.test(s) && !/[/:]$/.test(s) && !etiketBul(s) ? s.slice(0, n) : '');
const kenarsiz = (s) => tek(s).replace(/^[-–•*\s]+/, '').replace(/[-–\s]+$/, '');
function baslikYap(s) { return tek(s).split(' ').map((k) => k.charAt(0).toLocaleUpperCase('tr-TR') + k.slice(1).toLocaleLowerCase('tr-TR')).join(' '); }

// 40°57'58.164" N 29°3'42.248" E ya da 40.966157, 29.061736; Türkiye dışındaki değer alınmaz
function koordinatOku(s) {
  const t = String(s || ''), dms = [...t.matchAll(/(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)/g)].map((m) => Number(m[1]) + Number(m[2]) / 60 + Number(m[3].replace(',', '.')) / 3600);
  const n = dms.length === 2 ? dms : (/^\D*(\d{2}\.\d{3,})\D+(\d{2}\.\d{3,})\D*$/.exec(t) || []).slice(1).map(Number);
  if (n.length !== 2) return null;
  const [lat, lon] = n.map((x) => Number(x.toFixed(6)));
  return lat >= 35 && lat <= 43 && lon >= 25 && lon <= 46 ? { lat, lon } : null;
}

// "- (11.5.2006) : (1/1000 Ölçekli) : … PLANI" kayıtları; birden çok plan art arda yazılabilir
function planKayitlari(d) {
  const t = tek((d || []).join(' '));
  if (bosMu(t)) return [];
  const bas = [...t.matchAll(/-?\s*\((\d{1,2}[./]\d{1,2}[./]\d{4})\)\s*:\s*\((1\s*\/\s*\d+)[^)]*\)\s*:\s*/g)];
  if (!bas.length) return [{ ad: kenarsiz(t).slice(0, 300), olcek: olcekOku(t), onayTarihi: '' }];
  return bas.map((m, i) => ({
    ad: kenarsiz(t.slice(m.index + m[0].length, i + 1 < bas.length ? bas[i + 1].index : undefined)).slice(0, 300), olcek: olcekOku(m[2]), onayTarihi: tarihOku(m[1]),
  }));
}
function onayKayitlari(ciftler) {
  const out = [];
  for (const c of ciftler.filter((x) => x.k === 'onay')) {
    const s = ilkDeger(c.d), tarih = tarihOku(s);
    if (!tarih) continue;
    const kurum = (/^([A-Z]{2,5}) ONAY/.exec(etiketMetni(c.ham)) || [])[1] || '';
    out.push({ kurum: kurum === 'PLAN' ? '' : kurum, ham: s, tarih, no: s.replace(TARIH, '').replace(/^[\s/;,–-]+|[\s/;,–-]+$/g, '').slice(0, 60) });
  }
  return out;
}
// İlk satırdan sonrakiler ancak kullanım adına benziyorsa alınır; sayfanın başka satırları fonksiyon olmasın
const KULLANIM_DEGIL = /CEPHE|GENISLI|DERINLI|TABAN|\bKOT|ORAN|SAYI|SINIF|DURUM|INSAAT|TOPLAM|PARK YERI|\bNO$|[.:]$/;
const KULLANIM_SOZU = /ALAN|KONUT|TICARET|SANAYI|DEPOLAMA|TURIZM|PARK|YESIL|\bYOL|OKUL|EGITIM|SAGLIK|HASTANE|IBADET|CAMI|SPOR|TESIS|MERKEZ|TARIM|ORMAN|HIZMET|AKARYAKIT|KENTSEL|MEYDAN|REKREASYON|MEZARLIK|PAZAR|TRAFO/;
function fonksiyonlar(d) {
  const out = [];
  let kismen = false;
  for (const satir of d || []) {
    let s = kenarsiz(satir);
    if (!s || bosMu(s) || /\bEKTED|PLAN NOTLARI|LEJANT|BASVURU/.test(ust(s))) continue;
    // Sayfa aynı adı iki kez yazabiliyor: "Konut AlanıKonut Alanı"
    if (s.length % 2 === 0 && s.slice(0, s.length / 2) === s.slice(s.length / 2)) s = s.slice(0, s.length / 2);
    const m = /^(.*?)\s*\(\s*([\d.,]+)\s*m(?:²|2)\s*\)$/i.exec(s);
    let ad = tek(m ? m[1] : s.replace(/\(\s*m(?:²|2)\s*\)$/i, ''));
    if (/^K[ıi]smen/.test(ad)) { kismen = true; ad = ad.replace(/^K[ıi]smen\s*/, ''); }
    if (ad && (!out.length || m || (KULLANIM_SOZU.test(ust(ad)) && !KULLANIM_DEGIL.test(ust(ad)))) && !out.some((f) => f.ad === ad)) out.push({ ad: ad.slice(0, 200), alan: m ? alanOku(m[2]) : null });
  }
  return { liste: out.slice(0, 12), kismen };
}
// Kopyalanan sayfada notlardan sonra sayfanın alt yazıları gelir; orada durulur
const ALT_BILGI = /©|\bTELIF|TUM HAKLARI|KISISEL VERI|\bKVKK|CEREZ|KOPYALA|AMACLIDIR|RESMI (BELGE|ISLEM|EVRAK)|HUKUKI|SORUMLU|KULLANIM KOSUL|NETCAD|ILETISIM/;
const NOT_CUMLESI = /(\.|[DT][IU]R|MAZ|MEZ|MALI|MELI|YOR)$|\bENH\b|ENERJI NAKIL|\bTERK|\bSIT\b|KORUMA|TASKIN|HEYELAN|\bFAY\b|KAMULASTIRMA|YAPI YASAGI|IRTIFAK/;
function notlar(tum) {
  // Tapu ya da adres tablosundaki "Açıklama" alınmaz: notlar ilk imar etiketinden sonra gelir
  const ciftler = tum.slice(Math.max(0, tum.findIndex((c) => IMAR_ETIKETI.has(c.k)))), out = [];
  for (const c of ciftler.filter((x) => x.k === 'not')) {
    if (!c.d.length || bosMu(c.d[0])) continue;
    // PDF'te satırlar sarılmıştır: madde işaretiyle başlamayan satır öncekinin devamıdır
    const maddeler = [];
    for (const s of c.d) {
      // Kopyalanan metinde ilk satırdan sonra maddeler, cümleler ve kısıt sözleri alınır
      if (!maddeler.length || /^(-|•|\(\*\)|\d+[-.)]\s)/.test(s)) maddeler.push(s);
      else if (c.sarili) maddeler[maddeler.length - 1] += ' ' + s;
      else if (ALT_BILGI.test(ust(s))) break;
      else if (NOT_CUMLESI.test(ust(s))) maddeler.push(s);
    }
    out.push(...maddeler.map(kenarsiz).filter((s) => !bosMu(s) && !/LEJANT|\bEKTEDIR\b/.test(ust(s))));
  }
  return [...new Set(out)].map((s) => s.slice(0, 400)).slice(0, 8);
}

// --- Birleştirme -------------------------------------------------------------
const IMAR_ETIKETI = new Set(['planAd', 'onay', 'olcek', 'fonksiyon', 'katAdedi', 'yukseklik', 'yapiNizami', 'taks', 'kaks', 'taksKaks', 'cekme', 'onBahce', 'yanBahce', 'arkaBahce', 'giren']);
const KOSUL_ETIKETI = ['taks', 'kaks', 'taksKaks', 'katAdedi', 'yukseklik', 'yapiNizami', 'cekme', 'onBahce', 'yanBahce', 'arkaBahce'];
const KOSUL = ['taks', 'kaks', 'katAdedi', 'hmax', 'yapiNizami', 'onBahce', 'yanBahce', 'arkaBahce'];
function derle(ciftler, tumMetin) {
  // Parsel bilgisi geneldir; plan bilgisi bölüm bölümdür ("Plan Bilgileri (1/1000)", "(1/5000)")
  const bolumler = [{ olcek: '', c: [] }];
  for (const c of ciftler) {
    if (c.k === 'bolum') bolumler.push({ olcek: olcekOku(c.ham), c: [] }); else bolumler[bolumler.length - 1].c.push(c);
  }
  const planli = bolumler.filter((b) => b.c.some((c) => IMAR_ETIKETI.has(c.k)));
  const ana = planli.find((b) => b.olcek === '1/1000') || planli[0] || bolumler[0];
  const bul = (k) => ana.c.find((c) => c.k === k && c.d.length && !bosMu(c.d[0])) || { d: [], ham: '' };
  // Kullanım başına bir satır yazan tablo: yalnız aynı başlık satırının sütunları satır satır eşleşir
  const fSutun = ana.c.find((c) => c.k === 'fonksiyon' && c.d.length > 1 && c.tablo != null) || null;
  const ayniTablo = (c) => !!fSutun && c.tablo === fSutun.tablo;
  const tabloAlan = ana.c.find((c) => c.k === 'alan' && ayniTablo(c)) || null;
  const genel = (k) => { const c = ciftler.find((x) => x.k === k && x !== tabloAlan && x.d.length && !bosMu(x.d[0])); return c ? ilkDeger(c.d) : ''; };
  const ada = genel('ada'), ap = /(\d+)\s*[/-]\s*(\d+)/.exec(genel('adaParsel')) || [];
  const ilIlce = genel('ilIlce').split('/').map(tek);
  const parsel = {
    ada: (/^\d+/.exec(ada) || [ap[1] || ''])[0], parsel: (/^\d+/.exec(genel('parsel')) || [ap[2] || ''])[0], pafta: genel('pafta').slice(0, 60),
    alan: alanOku(genel('alan')), il: yerAdi(genel('il') || ilIlce[0] || '', 40), ilce: yerAdi(genel('ilce') || ilIlce[1] || '', 40), mahalleler: [...new Set([yerAdi(genel('tapuMahalle'), 80), yerAdi(genel('mahalle'), 80)].filter(Boolean))],
  };
  // Plan künyesi
  const kayitlar = planKayitlari(bul('planAd').d), onaylar = onayKayitlari(ana.c);
  kayitlar.sort((a, b) => (b.olcek === '1/1000') - (a.olcek === '1/1000'));
  const ilk = kayitlar[0] || { ad: '', olcek: '', onayTarihi: '' };
  const sonOnay = [...onaylar].sort((a, b) => (tarihSira(a.tarih) < tarihSira(b.tarih) ? 1 : -1))[0];
  const kurumlu = onaylar.filter((o) => o.kurum);
  const plan = {
    ad: ilk.ad, olcek: olcekOku(ilkDeger(bul('olcek').d)) || ana.olcek || ilk.olcek, onayTarihi: (sonOnay && sonOnay.tarih) || ilk.onayTarihi,
    karar: kurumlu.length ? '' : (onaylar.find((o) => o.no) || {}).no || (bosMu(ilkDeger(bul('karar').d)) ? '' : ilkDeger(bul('karar').d).slice(0, 60)),
    kararMetni: kurumlu.map((o) => `${o.kurum} ${o.ham}`).join('; ').slice(0, 200),
    diger: kayitlar.slice(1).map((k) => ({ ad: k.ad, onayTarihi: k.onayTarihi })),
  };
  for (const b of planli) {
    if (b === ana) continue;
    const k = planKayitlari((b.c.find((c) => c.k === 'planAd' && c.d.length) || { d: [] }).d)[0], o = onayKayitlari(b.c)[0];
    if (k) plan.diger.push({ ad: k.ad, onayTarihi: (o && o.tarih) || k.onayTarihi });
  }
  // Yapılaşma koşulları
  const kosulOku = (al) => {
    const [taksD, kaksD] = al('taksKaks').d.join(' ').split('/').map(tek);
    const cekme = (yon) => (new RegExp(`\\b${yon}\\s*:?\\s*([^/;]+)`).exec(ust(al('cekme').d.join(' '))) || [])[1] || '';
    const d = (k) => tek(al(k).d[0]), yuk = yukseklikOku(d('yukseklik')), niz = nizamOku(d('yapiNizami'));
    return {
      taks: katsayi(al('taks').d, al('taks').ham) || katsayi([taksD], ''), kaks: katsayi(al('kaks').d, al('kaks').ham) || katsayi([kaksD], ''), katAdedi: katOku(d('katAdedi')) || yuk.kat || niz.kat,
      hmax: yuk.hmax, yapiNizami: niz.nizam, onBahce: mesafeOku(d('onBahce') || cekme('ON')), yanBahce: mesafeOku(d('yanBahce') || cekme('YAN')), arkaBahce: mesafeOku(d('arkaBahce') || cekme('ARKA')),
    };
  };
  const kosul = kosulOku(bul), bosKosul = Object.fromEntries(KOSUL.map((k) => [k, '']));
  const f = fonksiyonlar(bul('fonksiyon').d), giren = ilkDeger(bul('giren').d), payda = f.liste.reduce((t, x) => t + (x.alan || 0), 0);
  const coklu = ana.c.filter((c) => (c.tablo != null ? KOSUL_ETIKETI : ['taks', 'kaks', 'katAdedi']).includes(c.k)
    && c.d.filter((x) => !bosMu(x) && (sayilar(x).length ? ifadeMi(x) : sozluDeger(x) || (c.tablo != null && c.k === 'yapiNizami'))).length > 1);
  const satirSatir = ana.c.some((c) => ayniTablo(c) && (c === tabloAlan || KOSUL_ETIKETI.includes(c.k)) && c.d.some((x) => !bosMu(x)));
  const eksikSutun = satirSatir && ana.c.some((c) => ayniTablo(c) && KOSUL_ETIKETI.includes(c.k) && c.d.length !== fSutun.d.length);
  let parcalar;
  if (satirSatir) {
    const alanlar = fSutun.d.map((_, n) => (tabloAlan && tabloAlan.d.length === fSutun.d.length ? alanOku(tabloAlan.d[n]) : null)), toplam = Math.max(parsel.alan || 0, alanlar.reduce((t, x) => t + (x || 0), 0));
    const enBuyuk = alanlar.reduce((en, x, n) => ((x || 0) > (alanlar[en] || 0) ? n : en), 0);
    // Tablonun dışında bir kez yazan koşul en büyük (alan yoksa ilk) kullanıma yazılır; satırı belli olmayan, boş hücreli sütun yazılmaz
    const al = (n) => (k) => {
      const c = ana.c.find((x) => x.k === k && ayniTablo(x)) || ana.c.find((x) => x.k === k && x.d.length);
      return { ham: c ? c.ham : '', d: !c ? [] : ayniTablo(c) ? (c.d.length === fSutun.d.length ? [c.d[n]] : []) : n === enBuyuk ? c.d : [] };
    };
    parcalar = fSutun.d.map((ad, n) => ({ ad: kenarsiz(ad).slice(0, 200), oran: alanlar[n] && toplam ? Math.round((alanlar[n] / toplam) * 1e4) / 1e4 : null, alan: alanlar[n], ...kosulOku(al(n)) })).filter((x) => x.ad);
  } else {
    const liste = f.liste.length ? f.liste : KOSUL.some((k) => kosul[k]) ? [{ ad: '', alan: null }] : [];
    const enBuyuk = liste.reduce((en, x, n) => ((x.alan || 0) > (liste[en].alan || 0) ? n : en), 0);
    parcalar = liste.map((x, n) => {
      let { alan } = x, oran = alan && (parsel.alan || payda) ? Math.min(1, Math.round((alan / Math.max(parsel.alan || 0, payda)) * 1e4) / 1e4) : null;
      const g = f.liste.length === 1 && /%\s*([\d.,]+)[^\d]+([\d.,]+)\s*m/i.exec(giren);
      if (g) { oran = Math.round(Number(g[1].replace(',', '.')) * 100) / 1e4; alan = alanOku(g[2]); }
      // Çıktıda koşullar bir kez yazar: en büyük paylı fonksiyonundur, yola ya da parka yazılmaz
      return { ad: x.ad, oran, alan, ...(n === enBuyuk ? kosul : bosKosul) };
    });
  }
  const uyarilar = notlar(ana.c), jeo = tek(bul('jeolojik').d.join(' '));
  if (eksikSutun) uyarilar.unshift('Tabloda boş hücre var; hangi kullanıma ait olduğu anlaşılmayan koşullar yazılmadı, belgeden tamamlayın.');
  const baska = ciftler.find((c) => c.k === 'baskaParsel');
  if (baska) uyarilar.unshift(`Çıktıda başka parseller de var; yalnız ${baska.d[0]} okundu.`);
  if (coklu.length && !satirSatir) uyarilar.unshift('Çıktıda birden çok koşul satırı var; forma ilk satır yazıldı, diğerlerini belgeden kontrol edin.');
  if (f.kismen) uyarilar.unshift('Parselin yalnız bir bölümü bu plan fonksiyonuna giriyor; diğer bölüm için belediyeden bilgi alın.');
  if (!bosMu(jeo)) uyarilar.push(`Jeolojik durum: ${jeo.slice(0, 300)}`);

  const okunan = KOSUL.filter((k) => kosul[k]).length + f.liste.length + [plan.ad, plan.olcek, plan.onayTarihi].filter(Boolean).length;
  // Tek bir benzer sözcük belgeyi imar belgesi yapmaz: en az iki ayrı imar etiketi ve bir değer gerekir
  const tanik = new Set(ciftler.map((c) => c.k).filter((k) => IMAR_ETIKETI.has(k)));
  if (tanik.size < 2 || !(f.liste.length || plan.ad || KOSUL.some((k) => kosul[k]))) throw new Error(YOK);
  const cumle = /Bu [Bb]elge (.{2,50}?) Belediyesi Resm[iî] Web Sitesinden (\d{1,2}[./]\d{1,2}[./]\d{4})/.exec(tumMetin);
  const ad = (cumle && cumle[1]) || (/T\.?\s*C\.?\s+([^\n]{2,50}?)\s+BELED[İI]YES[İI]/.exec(tumMetin) || [])[1] || '';
  return {
    belediye: ad ? `${baslikYap(ad)} Belediyesi` : '', belgeTarihi: cumle ? tarihOku(cumle[2]) : '', belgeUrl: '', planNotuUrl: '',
    plan, parcalar, uyarilar, afetDurumu: '', parsel, okunan, konum: koordinatOku(genel('cografi')),
  };
}

/** Belediyenin sonuç sayfasından kopyalanan düz metin. istenen: { ada, parsel } — çok parselli tabloda hangisi okunsun. */
export function metindenCoz(metin, istenen) {
  const t = String(metin == null ? '' : metin);
  return derle(metinCiftleri(t, istenen ? parselNo(`${istenen.ada || ''}/${istenen.parsel || ''}`) : ''), t.slice(0, MAX_METIN));
}
/** PDF metin parçaları: sayfa başına [{ metin, x, y, g, h }] (y yukarı doğru artar). */
export function parcalardanCoz(sayfalar) {
  const dolu = (sayfalar || []).slice(0, MAX_SAYFA).map((s) => s.slice(0, 6000));
  if (!dolu.some((s) => s.some((p) => p.metin && p.metin.trim()))) throw new Error('Bu PDF’te okunabilir metin yok; taranmış görüntü olabilir. Sonuç sayfasını kopyalayıp yapıştırmayı deneyin.');
  const metin = dolu.map((s) => hucreler(s).map((h) => h.metin).join('\n')).join('\n');
  return derle(dolu.flatMap(sayfaCiftleri), metin);
}
/** PDF baytları; pdfjs modülü dışarıdan verilir (tarayıcıda /js/pdfjs.mjs yükler). */
export async function pdfdenCoz(veri, pdfjs, secenek = {}) {
  const gorev = pdfjs.getDocument({ data: veri, ...secenek });
  try {
    let belge;
    try { belge = await gorev.promise; } catch (e) {
      throw new Error(e && e.name === 'PasswordException' ? 'Bu PDF parolalı; parolasız kaydedip yeniden seçin.' : 'PDF açılamadı; dosya bozuk olabilir.');
    }
    const sayfalar = [];
    for (let n = 1; n <= Math.min(belge.numPages, MAX_SAYFA); n++) {
      const { items } = await (await belge.getPage(n)).getTextContent();
      sayfalar.push(items.filter((i) => i.str && i.transform).map((i) => ({ metin: i.str, x: i.transform[4], y: i.transform[5], g: i.width, h: Math.hypot(i.transform[2], i.transform[3]) })));
    }
    return parcalardanCoz(sayfalar);
  } finally { await gorev.destroy(); }
}
