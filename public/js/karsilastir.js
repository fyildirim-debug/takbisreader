// İki takyidatı karşılaştırma (yol haritası 6) — "karsilastir" eklentisi
//
// Açık belgeyle AYNI TAŞINMAZA ait, cilt rafındaki (geçmişteki) başka bir belgeyi bulur ve
// ikisi arasında eklenen, kalkan (terkin edilen) ve değişen kayıtları listeler. Özet rapora
// yapıştırılmak üzere kopyalanabilir; istenirse Word raporuna "TAKYİDAT DEĞİŞİKLİKLERİ"
// bölümü olarak girer (src/rapor-ekleri/karsilastir.js).
//
// Dosya iki katmandır:
//  1. Fark çekirdeği (window.TakbisKarsilastir): SAF işlevler. DOM'a, depolamaya ve ana
//     sayfanın işlevlerine dokunmaz; node'da vm ile yüklenip test edilir
//     (test/karsilastir.test.js). Görünüm HTML'i de burada, dışarıdan verilen esc/ic ile
//     düz metin olarak kurulur.
//  2. Tarayıcı bağlantısı (dosyanın sonu): TakbisEk kayıt defterine 'analiz' bölümü olarak
//     kaydolur, kendi CSS'ini ve simgelerini ekler, seçim/anahtar olaylarını bağlar.
//
// Geçmiş kayıtları farklı ayrıştırıcı sürümlerinden gelir: eski kayıtlarda kaynak, hisseler,
// terkin, denetim, bicim alanları yoktur; Web Tapu ile banka raporu da şerhleri farklı
// bölümlere koyar. Çekirdek her alanın yokluğuna dayanıklıdır, bölüm ayrımına bakmaz ve bir
// belgede hiç okunamamış bölümü "değişti" diye raporlamaz.
(function (kok) {
  'use strict';

  // ===========================================================================
  // 1. Normalleştiriciler
  // ===========================================================================
  const HARF = {
    'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O',
    'ş': 's', 'Ş': 'S', 'ü': 'u', 'Ü': 'U', 'â': 'a', 'Â': 'A', 'î': 'i', 'Î': 'I', 'û': 'u', 'Û': 'U',
  };

  /** Büyük/küçük ve Türkçe harf farkını siler: "Örnekbahçe Mah." ile "ORNEKBAHCE MAH." aynı olur. */
  function katla(s) {
    return String(s == null ? '' : s)
      .replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (c) => HARF[c])
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toUpperCase();
  }
  /** Karşılaştırma anahtarı: harf katlanır; harf/rakam dışındaki her şey tek boşluğa iner. */
  const anahtar = (s) => katla(s).replace(/[^A-Z0-9]+/g, ' ').trim();
  /** Boşluksuz anahtar: "Y.ÖRNEKLİ", "Y ÖRNEKLİ" ve "yörnekli" aynıdır. */
  const bitisik = (s) => anahtar(s).replace(/ /g, '');
  /** Belgelerde boş hücre "-" ya da "—" olarak da basılır. */
  const bosMu = (s) => { const t = String(s == null ? '' : s).trim(); return !t || /^[-–—.\s]+$/.test(t); };
  const temiz = (s) => (bosMu(s) ? '' : String(s).replace(/\s+/g, ' ').trim());
  /** Yalnız rakamlar, baştaki sıfırlar atılmış: yevmiye, kimlik no, SN. */
  const rakam = (s) => String(s == null ? '' : s).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const dizi = (x) => (Array.isArray(x) ? x : []);
  const nesne = (x) => (x && typeof x === 'object' ? x : {});
  /** Terkin alanı yeni şemada metindir ("Terkin Sebebi-Tarih-Yevmiye" hücresi); false/boş = etkin kayıt. */
  const terkinVar = (x) => x != null && x !== false && !bosMu(x);

  /** "1250.50000" | "1.250,50" | "1.000" → sayı. Ondalık ayırıcı nokta ya da virgül olabilir. */
  function ondalik(s) {
    const m = String(s == null ? '' : s).replace(/\s/g, '').match(/\d[\d.,]*/);
    if (!m) return null;
    let x = m[0].replace(/[.,]$/, '');
    if (x.includes(',') && x.includes('.')) x = x.replace(/\./g, '').replace(',', '.');
    else if ((x.match(/\./g) || []).length > 1) x = x.replace(/\./g, '');
    else x = x.replace(',', '.');
    const n = parseFloat(x);
    return Number.isFinite(n) ? n : null;
  }
  /** "1500000.00 TL" | "1.500.000,00 TL" → 1500000 (index.html paraSayi ile aynı kural). */
  function para(s) {
    const m = String(s == null ? '' : s).replace(/\s/g, '').match(/\d[\d.,]*/);
    if (!m) return null;
    let x = m[0].replace(/[.,]$/, '');
    if (/,\d{1,2}$/.test(x)) x = x.replace(/\./g, '').replace(',', '.');
    else if ((x.match(/\./g) || []).length > 1) x = x.replace(/[.,]/g, '');
    else x = x.replace(/,/g, '');
    const n = parseFloat(x);
    return Number.isFinite(n) ? n : null;
  }
  /** 1500000 → "1.500.000 TL"; kuruş varsa "1.500,50 TL" (rapor metnindeki trPara biçimi). */
  function paraMetni(s) {
    const n = para(s);
    if (n == null) return temiz(s);
    if (kok.TakbisTakyidat) return kok.TakbisTakyidat.trPara(s);   // para birimi korunur
    const [tam, kurus] = n.toFixed(2).split('.');
    return tam.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (kurus !== '00' ? ',' + kurus : '') + ' TL';
  }
  /** "40.000 / 850.000" = "40/850". Sayıya çevrilemeyen pay boşluksuz metin olarak karşılaştırılır. */
  function pay(s) {
    if (bosMu(s)) return '';
    const p = String(s).split('/');
    if (p.length !== 2) return bitisik(s);
    const n = p.map(ondalik);
    return n.every((x) => x != null) ? `${n[0]}/${n[1]}` : bitisik(s);
  }
  /** "12/1150", "0042/07" → parça parça; sayılar baştaki sıfırsız. */
  const parcali = (s) => (bosMu(s) ? '' : String(s).split('/')
    .map((x) => (/^\s*\d+\s*$/.test(x) ? rakam(x) : bitisik(x))).join('/'));
  /** Ada 0 = adasız parsel; Web Tapu "0/1234", başka biçim "/1234" yazabilir. */
  const adaParselAnahtari = (s) => parcali(s).replace(/^0\//, '/');
  const sayiAnahtari = (s) => { const n = ondalik(s); return n == null ? bitisik(s) : String(Math.round(n * 100) / 100); };
  const ilIlceAnahtari = (s) => (bosMu(s) ? '' : String(s).split('/').map(bitisik).join('/'));
  /** "ÖRNEKBAHÇE Mah." = "Örnekbahçe" = "ORNEKBAHCE MAHALLESİ" */
  const mahalleAnahtari = (s) => anahtar(s)
    .replace(/ (MAHALLESI|MAHALLE|MAH SI|MAHSI|MAH|MH|KOYU|KOY)$/, '').replace(/ /g, '');
  /** Kurum adı biçime göre "Karşıyaka" ya da "Karşıyaka(İZMİR)" yazılır. */
  const kurumAnahtari = (s) => bitisik(String(s == null ? '' : s).replace(/\([^)]*\)/g, ' '));

  /** "A/3//9" → blok / kat / giriş / bağımsız bölüm. */
  function bbParcalari(s) {
    if (bosMu(s)) return null;
    const p = String(s).split('/');
    if (p.length !== 4) return { tam: bitisik(s) };
    const n = (x) => (/^\s*\d+\s*$/.test(x) ? rakam(x) : bitisik(x));
    return { blok: n(p[0]), kat: n(p[1]), giris: n(p[2]), bb: n(p[3]) };
  }
  /** Taşınmaz kimliği için blok/kat/BB; giriş biçimler arasında farklı yazılabildiği için dışarıda. */
  function bbKimlik(s) {
    const b = bbParcalari(s);
    if (!b) return '';
    return b.tam != null ? b.tam : [b.blok, b.kat, b.bb].join('/');
  }
  /** Blok/kat/giriş/BB parça parça: bir parça yalnız bir belgede yazılmışsa (ör. giriş) fark sayılmaz. */
  function bbFarkli(x, y) {
    const a = bbParcalari(x), b = bbParcalari(y);
    if (!a || !b) return false;
    if (a.tam != null || b.tam != null) return bitisik(x) !== bitisik(y);
    return ['blok', 'kat', 'giris', 'bb'].some((k) => a[k] && b[k] && a[k] !== b[k]);
  }

  // ---------------------------------------------------------------------------
  // Tarih
  // ---------------------------------------------------------------------------
  const iki = (n) => String(n).padStart(2, '0');
  function tarihParcalari(y, a, g, sa, dk, sn) {
    if (!(y >= 1900 && y <= 2200 && a >= 1 && a <= 12 && g >= 1 && g <= 31)) return null;
    const saatVar = sa != null && dk != null && +sa <= 23 && +dk <= 59;
    const h = saatVar ? +sa : 0, d = saatVar ? +dk : 0, s = saatVar && sn != null ? +sn : 0;
    return {
      zaman: Date.UTC(y, a - 1, g, h, d, s),   // yalnız sıralama için; tüm tarihler aynı yolla çözülür
      metin: `${iki(g)}.${iki(a)}.${y}`,
      saat: saatVar ? `${iki(h)}:${iki(d)}` : '',
      gun: `${y}-${iki(a)}-${iki(g)}`,
    };
  }
  /**
   * Belgedeki tarih biçimleri: "3-5-2025-14:07" (Web Tapu), "07-11-2026 16:42:05" (banka),
   * "09.12.2026 10:15:30" (geçmişteki eklenme, tr-TR), "2026-11-07 16:42" (ISO).
   * → { zaman, metin "gg.aa.yyyy", saat "ss:dd" | '', gun "yyyy-aa-gg" } | null
   */
  function tarihCoz(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return null;
    let m = t.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:\D+?(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/);
    if (m) return tarihParcalari(+m[1], +m[2], +m[3], m[4], m[5], m[6]);
    m = t.match(/(\d{1,2})[-./](\d{1,2})[-./](\d{4})(?:\D+?(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/);
    if (m) return tarihParcalari(+m[3], +m[2], +m[1], m[4], m[5], m[6]);
    return null;
  }
  const tarihAnahtari = (s) => { const t = tarihCoz(s); return t ? t.gun : ''; };
  /** Kimlik "d" + Date.now() + rastgele 0-3 hane: içindeki yükleme anı (ms) ya da 0. */
  const kimlikDamgasi = (it) => { const m = String(nesne(it).id || '').match(/^d(\d{13})/); return m ? +m[1] : 0; };

  /**
   * Belgenin tarihi: üst bilgideki belge tarihi; yoksa geçmişe eklenme zamanı (kaynak
   * 'eklenme' olarak işaretlenir ve arayüzde "yüklenen" diye söylenir).
   */
  function belgeTarihi(item) {
    const it = nesne(item);
    let t = tarihCoz(nesne(nesne(it.veri).ustBilgi).belgeTarihi);
    if (t) return Object.assign(t, { kaynak: 'belge' });
    t = tarihCoz(it.eklenme);
    if (t) return Object.assign(t, { kaynak: 'eklenme' });
    // Eklenme metni bozulmuşsa son çare kimlikteki zaman damgası
    const damga = kimlikDamgasi(it);
    if (damga) {
      const d = new Date(damga);
      t = tarihParcalari(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
      if (t) return Object.assign(t, { kaynak: 'eklenme' });
    }
    return { zaman: 0, metin: '', saat: '', gun: '', kaynak: 'yok' };
  }

  /**
   * Yükleme sırası (< 0: a önce yüklenmiş). Belge tarihleri eşit iki belgede yönü belirler; açık
   * belgeden bağımsız olduğu için iki taraftan bakıldığında da aynı fark çıkar. Sıra: eklenme
   * zamanı (saniye), eşitse kimlikteki zaman damgası (ms; aynı anda yüklenen dosyalar), o da
   * yoksa kimlik metni (keyfî ama sabit).
   */
  function yuklemeSirasi(a, b) {
    const ea = tarihCoz(nesne(a).eklenme), eb = tarihCoz(nesne(b).eklenme);
    if (ea && eb && ea.zaman !== eb.zaman) return ea.zaman - eb.zaman;
    const da = kimlikDamgasi(a), db = kimlikDamgasi(b);
    if (da && db && da !== db) return da - db;
    const ia = String(nesne(a).id == null ? '' : nesne(a).id), ib = String(nesne(b).id == null ? '' : nesne(b).id);
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }

  // ===========================================================================
  // 2. Aynı taşınmaz mı?
  // ===========================================================================
  function kimlik(v) {
    const t = nesne(nesne(v).tapuKayit);
    // Banka raporu taşınmaz kimlik no yerine bağımsız bölüme özgü "Zemin No" verir
    return { tkn: rakam(t.tasinmazKimlikNo), zemin: rakam(t.zeminNo) };
  }
  function zeminSinifi(t) {
    const z = bitisik(t.zeminTipi);
    if (!z) return '';
    if (z.includes('ANATASINMAZ')) return 'ana';
    if (z.includes('KAT')) return 'bb';   // kat irtifakı / kat mülkiyeti: bağımsız bölüm
    return '';
  }
  function adresParcalari(v) {
    const t = nesne(nesne(v).tapuKayit);
    return {
      il: ilIlceAnahtari(t.ilIlce),
      mahalle: mahalleAnahtari(t.mahalleKoy),
      adaParsel: adaParselAnahtari(t.adaParsel),
      bb: bbKimlik(t.blokKatGiris),
      sinif: zeminSinifi(t),
    };
  }
  function adresEsit(a, b) {
    // Ada numaraları mahalleye özgüdür: mahallesi okunamamış belge adresle eşlenmez
    if (!a.il || !a.mahalle || !a.adaParsel || !b.il || !b.mahalle || !b.adaParsel) return false;
    if (a.il !== b.il || a.mahalle !== b.mahalle || a.adaParsel !== b.adaParsel || a.bb !== b.bb) return false;
    // Ana taşınmaz ile üzerindeki bağımsız bölüm ayrı taşınmazdır
    return !(a.sinif && b.sinif && a.sinif !== b.sinif);
  }
  /**
   * İki belgenin aynı taşınmaza ait olup olmadığı:
   *   'kimlik' — taşınmaz kimlik no eşit: kesin
   *   'zemin'  — iki banka raporunda zemin no eşit: kesin (bu rapor kimlik no basmaz)
   *   'adres'  — il/ilçe + mahalle + ada/parsel + blok/kat/BB eşit (harf ve yazım farkına dayanıklı)
   *   null     — farklı taşınmaz ya da karar verecek kadar bilgi yok
   * İki tarafta da kimlik numarası varsa ve farklıysa adres eşit olsa bile aynı sayılmaz.
   * Web Tapu kimlik no ile banka zemin no birbirine karşılaştırılmaz (aynı numara olduğu
   * belgelerden doğrulanamadı); o durumda adres eşleşmesi kullanılır.
   */
  function eslesme(va, vb) {
    const ka = kimlik(va), kb = kimlik(vb);
    if (ka.tkn && kb.tkn) return ka.tkn === kb.tkn ? 'kimlik' : null;
    if (ka.zemin && kb.zemin) return ka.zemin === kb.zemin ? 'zemin' : null;
    return adresEsit(adresParcalari(va), adresParcalari(vb)) ? 'adres' : null;
  }

  /** 'webtapu' | 'banka' | başka. Eski kayıtlarda bicim yoktur; banka okuması ustBilgi.kaynak bırakır. */
  function bicim(v) {
    const o = nesne(v);
    const id = String(nesne(o.bicim).id || '');
    if (/^banka/.test(id) || /banka/i.test(String(nesne(o.ustBilgi).kaynak || ''))) return 'banka';
    return id && id !== 'webtapu' ? id : 'webtapu';
  }

  // ===========================================================================
  // 3. Kayıtlar ve eşleştirme
  // ===========================================================================
  const TUR = { SERH: 'Şerh', BEYAN: 'Beyan', IRTIFAK: 'İrtifak' };
  const turNormal = (s) => TUR[bitisik(s)] || temiz(s);

  /** Açıklamanın sonundaki "(05.02.2019 tarih, 1111 yevmiye)" ekini ayırır. */
  function ekAyir(aciklama) {
    const s = String(aciklama == null ? '' : aciklama);
    const m = s.match(/\(\s*([^()]*\b(?:tarih|yevmiye)\b[^()]*)\)\s*$/i);
    if (!m) return { govde: temiz(s), tarih: '', yevmiye: '' };
    const t = m[1].match(/\d{1,2}[.\-/]\d{1,2}[.\-/]\d{4}/);
    const y = m[1].match(/(\d+)\s*yevmiye/i);
    return {
      govde: temiz(s.slice(0, m.index).replace(/[\s\-–—]+$/, '')),
      tarih: t ? t[0] : '',
      yevmiye: y ? y[1] : '',
    };
  }

  function serhHazirla(e, bolum) {
    const ek = ekAyir(e.aciklama);
    const cekirdek = anahtar(ek.govde);
    return {
      tur: turNormal(e.tur),
      // Alan boşsa (eski kayıt) açıklamanın sonundaki ekten
      yev: rakam(e.yevmiye) || rakam(ek.yevmiye),
      tarih: tarihAnahtari(e.tarih) || tarihAnahtari(ek.tarih),
      bitisik: cekirdek.replace(/ /g, ''),
      jeton: new Set(cekirdek.split(' ').filter(Boolean)),
      kisitli: bitisik(e.kisitliMalik),
      govde: ek.govde,
      terkin: terkinVar(e.terkin) ? temiz(e.terkin) : '',
      bolum, kayit: e,
    };
  }
  /**
   * Alacaklının yalnız adı: sistem no öneki ("(SN:12) …") ve sondaki vergi/kimlik numarası
   * ("… A.Ş. VKN:123", "… Oğlu KN:123") atılır. VKN etiketi numarasız da kalmış olabilir
   * ("… ŞİRKETİ VKN"); kişi kimlik no'su yalnız numarasıyla birlikte atılır.
   */
  function alacakliAdi(s) {
    return String(s == null ? '' : s)
      .replace(/\(\s*SN\s*:\s*\d+\s*\)/gi, ' ')
      .replace(/\s*\(?\s*(?:\bV\.?\s*K\.?\s*N\b.*|\b(?:T\.?\s*C\.?\s*)?K\.?\s*N\s*[:.]\s*\d+\s*\)?)\s*$/i, '');
  }
  // Ticaret unvanında aynı şeyin yazım biçimleri: "A.Ş." = "ANONİM ŞİRKETİ", "T.A.O." = "TÜRK ANONİM
  // ORTAKLIĞI", "SAN. VE TİC." = "SANAYİ VE TİCARET". Uzun biçim önce: "TÜRK ANONİM ŞİRKETİ" "TÜRK AŞ" olmasın.
  const UNVAN = [
    [/\bTURK ANONIM ORTAKLIGI\b|\bT A O\b/g, 'TAO'],
    [/\bTURK ANONIM SIRKETI\b|\bT A S\b/g, 'TAS'],
    [/\bANONIM SIRKETI\b|\bA S\b/g, 'AS'],
    [/\bLIMITED SIRKETI\b|\bLTD STI\b/g, 'LTDSTI'],
    [/\bSANAYI\b/g, 'SAN'], [/\bTICARET\b/g, 'TIC'], [/\bINSAAT\b/g, 'INS'],
  ];
  /** VKN'siz, harf ve unvan yazımı normalize alacaklı: "…A.Ş. VKN:123" = "…ANONİM ŞİRKETİ" */
  function alacakliAnahtari(s) {
    let t = anahtar(alacakliAdi(s));
    for (const [kalip, kisa] of UNVAN) t = t.replace(kalip, kisa);
    return t.replace(/ /g, '');
  }
  const alacakliMetni = (i) => temiz(alacakliAdi(nesne(i).alacakli));
  function ipotekHazirla(i) {
    const hisseler = dizi(i.hisseler).filter((h) => h && typeof h === 'object');
    // Yeni şemada terkin hisse satırındadır: tüm hisselerden terkin edilen ipotek kalkmıştır
    const hisseTerkin = hisseler.length && hisseler.every((h) => terkinVar(h.terkin));
    return {
      al: alacakliAnahtari(i.alacakli),
      yev: rakam(i.yevmiye),
      tarih: tarihAnahtari(i.tarih),
      borc: para(i.borc),
      derece: bitisik(i.dereceSira),
      terkin: terkinVar(i.terkin) ? temiz(i.terkin) : hisseTerkin ? temiz(hisseler[0].terkin) : '',
      kayit: i,
    };
  }
  const malikAdi = (m) => temiz(String(m.adSoyad || m.malik || '').replace(/\(\s*SN\s*:\s*\d+\s*\)/gi, ' '));
  function malikHazirla(m) {
    return {
      sn: rakam(m.sn),
      ad: bitisik(malikAdi(m)),
      hisse: pay(m.hisse),
      // Aynı kişinin eşit iki hissesini ayırt eder (ayrı edinmeler)
      edinme: rakam(m.edinmeYevmiye),
      edinmeTarih: tarihAnahtari(m.edinmeTarihi),
      terkin: terkinVar(m.terkin) ? temiz(m.terkin) : '',
      kayit: m,
    };
  }

  /**
   * Bir belgenin etkin ve terkinli kayıtları. Aynı kayıt (imza) iki AYRI bölümde geçiyorsa bir
   * kez sayılır: bir biçim aynı şerhi hem rehin hem mülkiyet bölümüne koyabilir. Aynı bölümde
   * birden çok geçiyorsa her satır ayrı kayıttır: aynı haciz iki ortağın hissesinde ayrı satırdır,
   * aynı kişinin eşit iki hissesi ayrı satırdır; katlanırsa birinin kalkması görünmezdi.
   * `tekrar`: aynı bölümde aynı imzalı başka satır var (görünümde ayırt edici bilgi gösterilir).
   */
  function havuz(liste, imza) {
    const imzalar = liste.map(imza);
    const bolumdeki = liste.map((k, i) => `${k.bolum || ''}|${imzalar[i]}`);
    const toplam = new Map();
    for (const b of bolumdeki) toplam.set(b, (toplam.get(b) || 0) + 1);
    const sira = new Map(), gorulen = new Set();
    const aktif = [], terkinli = [];
    liste.forEach((k, i) => {
      const n = (sira.get(bolumdeki[i]) || 0) + 1;   // bu bölümde bu imzanın kaçıncı satırı
      sira.set(bolumdeki[i], n);
      k.tekrar = toplam.get(bolumdeki[i]) > 1;
      const tekil = `${imzalar[i]}#${n}`;
      if (gorulen.has(tekil)) return;
      gorulen.add(tekil);
      (k.terkin ? terkinli : aktif).push(k);
    });
    return { aktif, terkinli };
  }
  function serhHavuzu(v) {
    // Taşınmaz, mülkiyet ve rehin şerhleri tek havuzdadır: Web Tapu ile banka raporu aynı
    // kaydı farklı bölümlere koyar (ör. İİK 150/c şerhi rehin altında ya da şerhler arasında)
    // Her ipoteğin rehin şerhleri ayrı bölüm sayılır: iki ipotekte aynı şerh bir kez sayılır
    const ham = [];
    for (const e of dizi(v.tasinmazSerhBeyan)) ham.push([e, 'tasinmaz']);
    for (const e of dizi(v.mulkiyetSerhBeyan)) ham.push([e, 'mulkiyet']);
    dizi(v.ipotekler).forEach((i, n) => { for (const e of dizi(nesne(i).rehinSerh)) ham.push([e, `rehin:${n}`]); });
    const liste = ham.filter(([e]) => e && typeof e === 'object').map(([e, b]) => serhHazirla(e, b))
      .filter((k) => k.bitisik || k.yev);
    return havuz(liste, (k) => [k.tur, k.yev, k.tarih, k.bitisik].join('|'));
  }
  function ipotekHavuzu(v) {
    const liste = dizi(v.ipotekler).filter((i) => i && typeof i === 'object').map(ipotekHazirla);
    return havuz(liste, (k) => [k.al, k.yev, k.tarih, k.borc, k.derece].join('|'));
  }
  function malikHavuzu(v) {
    const liste = dizi(v.mulkiyet).filter((m) => m && typeof m === 'object').map(malikHazirla)
      .filter((k) => k.sn || k.ad);
    return havuz(liste, (k) => [k.sn, k.ad, k.hisse].join('|'));
  }

  /** Açıklama benzerliği 0..1 (sözcük kümesi örtüşmesi; biri ötekini içeriyorsa yüksek). */
  function benzer(a, b) {
    if (!a.bitisik || !b.bitisik) return 0;
    if (a.bitisik === b.bitisik) return 1;
    if (a.bitisik.includes(b.bitisik) || b.bitisik.includes(a.bitisik)) return 0.9;
    let ortak = 0;
    for (const j of a.jeton) if (b.jeton.has(j)) ortak++;
    const birlesim = a.jeton.size + b.jeton.size - ortak;
    return birlesim ? ortak / birlesim : 0;
  }
  const tarihUyar = (a, b) => !a.tarih || !b.tarih || a.tarih === b.tarih;

  // Eşleştirme geçişleri: önce kesin, sonra gevşek. Her geçiş yalnız önceki geçişlerde
  // eşleşmeyenlere bakar; böylece biçim farkı (ör. Web Tapu " - " ayraçları, banka
  // raporunda farklı tür yazımı) bir kaydı hem "kalkan" hem "eklenen" göstermez.
  const ayniSerh = (a, b) => a.tur === b.tur && a.yev === b.yev && a.tarih === b.tarih && a.bitisik === b.bitisik;
  const ayniKisi = (a, b) => (a.sn && b.sn ? a.sn === b.sn : !!a.ad && a.ad === b.ad);
  const SERH_GECISLERI = [
    // Aynı kayıt birden çok hissede ayrı satırsa (ör. iki ortağın hissesindeki aynı haciz) önce
    // kısıtlı maliki de tutan satırla eşlenir; böylece hangi hisseden kalktığı doğru görünür
    (a, b) => !!a.kisitli && a.kisitli === b.kisitli && ayniSerh(a, b),
    // Kısıtlı malik biçimler/motorlar arasında farklı okunabilir: içerik eşleşmesi yeter
    ayniSerh,
    // Sözleşme anahtarı: tür + yevmiye + tarih
    (a, b) => !!a.yev && a.yev === b.yev && a.tur === b.tur && tarihUyar(a, b),
    // Tür iki biçimde farklı okunmuş olabilir: aynı yevmiye/tarih + benzer açıklama
    (a, b) => !!a.yev && a.yev === b.yev && tarihUyar(a, b) && benzer(a, b) >= 0.5,
    // Yevmiye yoksa: tür + ekten arındırılmış, boşluk/harf normalize açıklama
    (a, b) => (!a.yev || !b.yev) && !!a.bitisik && a.tur === b.tur && a.bitisik === b.bitisik,
  ];
  const IPOTEK_GECISLERI = [
    // Sözleşme anahtarı: alacaklı (VKN'siz, normalize) + yevmiye
    (a, b) => !!a.yev && a.yev === b.yev && a.al === b.al && tarihUyar(a, b),
    // Aynı tesis (yevmiye + tesis tarihi), başka alacaklı: aynı ipotek başka alacaklıya geçmiştir
    // (ör. temlik). Eşlenir ve alacaklı farkı ipotekDegisen'de "değişen" olarak listelenir;
    // "kalkan + eklenen" göstermek ipoteğin terkin edilip yenisinin kurulduğunu düşündürürdü.
    (a, b) => !!a.yev && a.yev === b.yev && !!a.tarih && a.tarih === b.tarih,
    (a, b) => (!a.yev || !b.yev) && !!a.al && a.al === b.al && a.derece === b.derece
      && a.borc != null && a.borc === b.borc,
  ];
  const MALIK_GECISLERI = [
    // Aynı kişinin eşit büyüklükte birden çok hissesi olabilir (ayrı edinmeler): önce edinme
    // yevmiyesi de tutan satırla eşlenir; böylece satılan hisse doğru satır olarak kalkar
    (a, b) => ayniKisi(a, b) && a.hisse === b.hisse && !!a.edinme && a.edinme === b.edinme
      && (!a.edinmeTarih || !b.edinmeTarih || a.edinmeTarih === b.edinmeTarih),
    // Sözleşme anahtarı: SN ya da normalize ad + hisse (hisse değişimi = eski kayıt kalkar, yenisi eklenir)
    (a, b) => !!a.sn && a.sn === b.sn && a.hisse === b.hisse,
    (a, b) => (!a.sn || !b.sn) && !!a.ad && a.ad === b.ad && a.hisse === b.hisse,
    // Hisse bir belgede okunamamışsa kişi eşleşmesi yeter
    (a, b) => (!a.hisse || !b.hisse) && ayniKisi(a, b),
  ];

  /** Geçiş geçiş eşleştirme; her geçişte koşulu sağlayan adaylardan en benzeri seçilir. */
  function eslestir(A, B, gecisler, benzerlik) {
    const ae = A.map(() => false), be = B.map(() => false);
    const ciftler = [];
    for (const kosul of gecisler) {
      A.forEach((a, i) => {
        if (ae[i]) return;
        let en = -1, puan = -1;
        B.forEach((b, j) => {
          if (be[j] || !kosul(a, b)) return;
          const p = benzerlik ? benzerlik(a, b) : 0;
          if (p > puan) { puan = p; en = j; }
        });
        if (en >= 0) { ae[i] = true; be[en] = true; ciftler.push([a, B[en]]); }
      });
    }
    return { ciftler, yalnizA: A.filter((_, i) => !ae[i]), yalnizB: B.filter((_, j) => !be[j]) };
  }

  /**
   * Bölümün okunma durumu: 'yok' (hiç okunamamış), 'eksik' (bir kısmı okunamamış) ya da 'tam'.
   * Okunamamış bölümü karşılaştırmak ayrıştırma boşluğunu "kayıt kalktı/eklendi" diye
   * gösterirdi: eski ayrıştırıcı bazı belgelerde ipoteklerin hepsini ya da bir kısmını, bir
   * belgede de malikleri çıkaramıyordu. Yeni şemada öz denetim (denetim.uyarilar) aynı şeyi
   * bölüm bölüm söyler: 'kayit-yok' = başlık var kayıt yok, 'sayi-farki' = satır sayısı tutmuyor.
   */
  function bolumDurumu(v, bolum) {
    const uyarilar = dizi(nesne(v.denetim).uyarilar).filter((u) => u && typeof u === 'object');
    const uyari = (adlar, kodlar) => uyarilar.some((u) => adlar.includes(u.bolum) && kodlar.includes(u.kod));
    const YOK = ['kayit-yok', 'bolum-yok'], EKSIK = ['sayi-farki'];
    if (bolum === 'serh') {
      const adlar = ['tasinmazSerh', 'mulkiyetSerh'];
      return uyari(adlar, YOK) ? 'yok' : uyari(adlar, EKSIK) ? 'eksik' : 'tam';
    }
    if (bolum === 'malik') {
      // Her taşınmazın en az bir maliki vardır: hiç malik yoksa okunamamıştır
      if (!dizi(v.mulkiyet).length || uyari(['mulkiyet'], YOK)) return 'yok';
      return uyari(['mulkiyet'], EKSIK) ? 'eksik' : 'tam';
    }
    if (bolum === 'ipotek') {
      // Rehin ham metninde her ipotek kutusu tek başına bir "Ipotek" satırıyla başlar;
      // okunan ipotek sayısı bundan azsa bir kısmı kaçmıştır
      const ham = String(nesne(v.hamMetin).rehin || '');
      const n = dizi(v.ipotekler).length;
      const baslik = (ham.match(/^\s*[İI]potek\s*$/gim) || []).length;
      if ((!n && (baslik || /ipotek|alacakl/i.test(ham))) || uyari(['rehin'], YOK)) return 'yok';
      return baslik > n || uyari(['rehin'], EKSIK) ? 'eksik' : 'tam';
    }
    return 'tam';
  }
  const DURUM_SIRASI = { tam: 0, eksik: 1, yok: 2 };
  const enKotu = (a, b) => (DURUM_SIRASI[a] >= DURUM_SIRASI[b] ? a : b);
  /** Yeni okuma motorunun kayıtları bicim/denetim taşır; eski motorunkiler taşımaz. */
  const motor = (v) => (nesne(v).bicim || nesne(v).denetim ? 'koordinat' : 'eski');
  /** Hiçbir şey okunamamış belge (taranmış PDF, tanınmayan biçim). */
  function veriBosMu(v) {
    if (nesne(v.denetim).durum === 'bos') return true;
    const tk = nesne(v.tapuKayit);
    const alanVar = Object.keys(tk).some((k) => typeof tk[k] !== 'object' && !bosMu(tk[k]));
    const kayitVar = ['tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan', 'ipotekler'].some((a) => dizi(v[a]).length);
    return !alanVar && !kayitVar;
  }

  // ---------------------------------------------------------------------------
  // Çıktı kayıtları
  // ---------------------------------------------------------------------------
  function serhKategorisi(k) {
    const s = katla(k.govde);
    if (/ICRAI\s*HACIZ/.test(s)) return 'icrai haciz';
    if (/IHTIYATI\s*HACIZ/.test(s)) return 'ihtiyati haciz';
    if (/KAMU\s*HACZI|AMME\s*ALACA/.test(s)) return 'kamu haczi';
    if (/\bHACIZ\b|\bHACZI\b/.test(s)) return 'haciz';
    if (/IHTIYATI\s*TEDBIR/.test(s)) return 'ihtiyati tedbir';
    return { 'Şerh': 'şerh', 'Beyan': 'beyan', 'İrtifak': 'irtifak' }[k.tur] || 'kayıt';
  }
  function serhCikti(k, sinif, terkin) {
    const e = k.kayit;
    const t = tarihCoz(e.tarih) || tarihCoz(ekAyir(e.aciklama).tarih);
    const o = {
      sinif, bolum: 'serh', tur: k.tur || 'Kayıt', kategori: serhKategorisi(k),
      aciklama: temiz(e.aciklama) || k.govde,   // rapor metniyle aynı biçim: "(… tarih, … yevmiye)" ekiyle
      govde: k.govde || temiz(e.aciklama),       // görünüm: tarih ve yevmiye ayrı sütunda
      tarih: t ? t.metin : '', yevmiye: temiz(e.yevmiye) || k.yev,
    };
    // Aynı kayıt aynı bölümde birden çok satırsa (birden çok hisse) hangisi olduğu kısıtlı malikle ayırt edilir
    if (k.tekrar && !bosMu(e.kisitliMalik)) o.kisitliMalik = temiz(e.kisitliMalik);
    // Koordinatlı motor lehtarı (Malik/Lehtar sütunu) açıklamadan ayırır; rapor metni gibi listede de görünsün.
    // Sondaki boş "VKN/KN" etiketi atılır (index.html tarafMetni ile aynı kural).
    const lehtar = temiz(String(e.lehtar || '').replace(/\s*\b(?:V?KN|TCKN)\s*:?\s*$/i, ''));
    if (lehtar && lehtar !== o.kisitliMalik) o.lehtar = lehtar;
    if (terkin) o.terkin = terkin;
    return o;
  }
  /** İpoteğin tesisi: "01.06.2018 tarih, 3334 yevmiye". Alacaklı değişse (temlik) de aynı kalır. */
  function tesisMetni(i) {
    const ek = [];
    const t = tarihCoz(i.tarih);
    if (t) ek.push(`${t.metin} tarih`);
    if (!bosMu(i.yevmiye)) ek.push(`${temiz(i.yevmiye)} yevmiye`);
    return ek.join(', ');
  }
  /** Fark listesindeki ipotek cümlesi. "mevcuttur" demez: kayıt kalkmış da olabilir. */
  function ipotekMetni(i, ekli) {
    const al = alacakliMetni(i);
    const derece = temiz(String(i.dereceSira || '').split('/')[0]);
    const bedel = bosMu(i.borc) ? '' : paraMetni(i.borc);
    let s = `${al || 'Alacaklısı okunamayan'} lehine ${derece ? derece + '. dereceden ' : ''}${bedel ? bedel + ' bedelli ' : ''}ipotek`;
    const tesis = ekli ? tesisMetni(i) : '';
    if (tesis) s += ` (${tesis})`;
    return s;
  }
  function ipotekCikti(k, sinif, terkin) {
    const i = k.kayit;
    const t = tarihCoz(i.tarih);
    const o = {
      sinif, bolum: 'ipotek', tur: 'İpotek', kategori: 'ipotek',
      aciklama: ipotekMetni(i, true), govde: ipotekMetni(i, false),
      tarih: t ? t.metin : '', yevmiye: temiz(i.yevmiye),
    };
    if (terkin) o.terkin = terkin;
    return o;
  }
  function malikMetni(m, ekli) {
    const ad = malikAdi(m) || 'Adı okunamayan malik';
    let s = ad + (bosMu(m.hisse) ? '' : ` (${temiz(m.hisse)} hisse)`);
    if (!bosMu(m.edinmeSebebi)) s += ` — ${temiz(m.edinmeSebebi)}`;
    if (ekli) {
      const ek = [];
      const t = tarihCoz(m.edinmeTarihi);
      if (t) ek.push(`${t.metin} tarih`);
      if (!bosMu(m.edinmeYevmiye)) ek.push(`${temiz(m.edinmeYevmiye)} yevmiye`);
      if (ek.length) s += ` (${ek.join(', ')})`;
    }
    return s;
  }
  function malikCikti(k, sinif, terkin) {
    const m = k.kayit;
    const t = tarihCoz(m.edinmeTarihi);
    const o = {
      sinif, bolum: 'malik', tur: 'Malik', kategori: 'malik kaydı',
      aciklama: malikMetni(m, true), govde: malikMetni(m, false),
      tarih: t ? t.metin : '', yevmiye: temiz(m.edinmeYevmiye),
    };
    if (terkin) o.terkin = terkin;
    return o;
  }

  // Tapu kaydı alanları — index.html KAYIT_LABELS ile aynı sıra ve etiketler; her alanın
  // kendi normalleştiricisi biçim farkını (ör. "KatMulkiyeti" / "Kat Mülkiyeti",
  // "1250.5" / "1250.50000") değişiklik saymaz. Dördüncü öğe varsa karşılaştırıcıdır.
  const KAYIT_ALANLARI = [
    ['zeminTipi', 'Zemin Tipi', bitisik],
    ['tasinmazKimlikNo', 'Taşınmaz Kimlik No', rakam],
    ['ilIlce', 'İl/İlçe', ilIlceAnahtari],
    ['kurumAdi', 'Kurum Adı', kurumAnahtari],
    ['mahalleKoy', 'Mahalle/Köy Adı', mahalleAnahtari],
    ['mevkii', 'Mevkii', bitisik],
    ['ciltSayfaNo', 'Cilt/Sayfa No', parcali],
    ['kayitDurum', 'Kayıt Durum', bitisik],
    ['adaParsel', 'Ada/Parsel', adaParselAnahtari],
    ['atYuzolcum', 'AT Yüzölçüm (m²)', sayiAnahtari],
    ['bbNitelik', 'Bağımsız Bölüm Nitelik', bitisik],
    ['bbBrut', 'B.B. Brüt Yüzölçümü', sayiAnahtari],
    ['bbNet', 'B.B. Net Yüzölçümü', sayiAnahtari],
    ['blokKatGiris', 'Blok/Kat/Giriş/BBNo', bitisik, bbFarkli],
    ['arsaPayPayda', 'Arsa Pay/Payda', pay],
    ['anaTasinmazNitelik', 'Ana Taşınmaz Nitelik', bitisik],
    ['zeminNo', 'Zemin No', rakam],
    ['anaCiltSayfaNo', 'Ana Taşınmaz Cilt/Sayfa No', parcali],
  ];
  /** Yalnızca iki tarafta da dolu olup farklı olan alanlar: bir biçimde hiç bulunmayan alan değişmiş sayılmaz. */
  function tapuDegisen(ta, tb) {
    const out = [];
    for (const [alan, etiket, norm, farkli] of KAYIT_ALANLARI) {
      const x = ta[alan], y = tb[alan];
      if (typeof x === 'object' || typeof y === 'object' || bosMu(x) || bosMu(y)) continue;
      if (farkli ? !farkli(x, y) : norm(x) === norm(y)) continue;
      out.push({ bolum: 'tapu', anahtar: alan, alan: etiket, kisa: etiket, eski: temiz(x), yeni: temiz(y) });
    }
    return out;
  }
  const IPOTEK_ALANLARI = [
    ['borc', 'bedeli', (s) => { const n = para(s); return n == null ? bitisik(s) : n + (kok.TakbisTakyidat ? kok.TakbisTakyidat.paraOku(s).birim : ''); }, paraMetni],
    ['dereceSira', 'derece/sırası', bitisik, temiz],
    ['faiz', 'faizi', bitisik, temiz],
    ['sure', 'süresi', bitisik, temiz],
  ];
  /**
   * Aynı ipotek iki belgede farklı alacaklı (ör. temlik), bedel ya da derece (ör. ipotek tadili)
   * taşıyorsa. Alacaklı yalnız iki tarafta da okunmuş ve unvan yazımı dışında farklıysa sayılır.
   */
  function ipotekDegisen(a, b) {
    const out = [];
    const x0 = a.kayit, y0 = b.kayit;
    if (a.al && b.al && a.al !== b.al) {
      out.push({ bolum: 'ipotek', anahtar: 'alacakli', alan: `İpotek alacaklısı (${tesisMetni(y0) || tesisMetni(x0)})`,
        kisa: 'ipotek alacaklısı', eski: alacakliMetni(x0), yeni: alacakliMetni(y0) });
    }
    const kim = `${alacakliMetni(y0) || alacakliMetni(x0) || 'alacaklısı okunamayan'}${bosMu(y0.yevmiye) ? '' : `, ${temiz(y0.yevmiye)} yevmiye`}`;
    for (const [alan, etiket, norm, goster] of IPOTEK_ALANLARI) {
      const x = x0[alan], y = y0[alan];
      if (bosMu(x) || bosMu(y) || norm(x) === norm(y)) continue;
      out.push({ bolum: 'ipotek', anahtar: alan, alan: `İpotek ${etiket} (${kim})`, kisa: `ipotek ${etiket}`, eski: goster(x), yeni: goster(y) });
    }
    return out;
  }

  const BOLUMLER = [
    { ad: 'serh', havuz: serhHavuzu, gecis: SERH_GECISLERI, benzerlik: benzer, cikti: serhCikti },
    { ad: 'ipotek', havuz: ipotekHavuzu, gecis: IPOTEK_GECISLERI, cikti: ipotekCikti, degisen: ipotekDegisen },
    { ad: 'malik', havuz: malikHavuzu, gecis: MALIK_GECISLERI, cikti: malikCikti },
  ];

  /**
   * FARK ÇEKİRDEĞİ — eski ve yeni belgenin `veri`si arasındaki fark.
   * → { eklenen: [Kayit], kalkan: [Kayit], degisen: [Degisen], atlanan: [Bolum], supheli: [Bolum], sayi }
   *   Kayit   = { sinif, bolum: 'serh'|'ipotek'|'malik', tur, kategori, aciklama, govde, tarih, yevmiye, terkin? }
   *   Degisen = { bolum: 'tapu'|'ipotek', anahtar, alan, kisa, eski, yeni }
   *   atlanan = bir belgede tam okunamadığı için karşılaştırılmayan bölümler
   *   supheli = karşılaştırılan ama bir belgede eksik okunmuş olabilecek bölümler (uyarı)
   * Eklenen yeni belgenin, kalkan eski belgenin sırasıyla gelir.
   */
  function farkBul(eskiVeri, yeniVeri) {
    const ve = nesne(eskiVeri), vy = nesne(yeniVeri);
    const eklenen = [], kalkan = [], degisen = [], atlanan = [], supheli = [];
    const bos = veriBosMu(ve) || veriBosMu(vy);
    for (const b of BOLUMLER) {
      const durum = bos ? 'yok' : enKotu(bolumDurumu(ve, b.ad), bolumDurumu(vy, b.ad));
      // İpotek ve malik listeleri kısadır: eksik okunmuşsa atlamak, kaçan kaydı "eklendi"
      // göstermekten iyidir. Uzun şerh listesi eksikse yine karşılaştırılır, uyarıyla.
      if (durum === 'yok' || (durum === 'eksik' && b.ad !== 'serh')) { atlanan.push(b.ad); continue; }
      if (durum === 'eksik') supheli.push(b.ad);
      const he = b.havuz(ve), hy = b.havuz(vy);
      const r = eslestir(he.aktif, hy.aktif, b.gecis, b.benzerlik);
      for (const k of r.yalnizB) eklenen.push(b.cikti(k, 'eklenen'));
      // Yeni belgede "terkin" hücresi dolu duran kayıt: terkin bilgisi gösterilir
      const t = eslestir(r.yalnizA, hy.terkinli, b.gecis, b.benzerlik);
      const terkinBilgisi = new Map(t.ciftler.map(([a, x]) => [a, x.terkin]));
      for (const k of r.yalnizA) kalkan.push(b.cikti(k, 'kalkan', terkinBilgisi.get(k)));
      if (b.degisen) for (const [a, x] of r.ciftler) degisen.push(...b.degisen(a, x));
    }
    if (!bos) degisen.unshift(...tapuDegisen(nesne(ve.tapuKayit), nesne(vy.tapuKayit)));
    return {
      eklenen, kalkan, degisen, atlanan, supheli,
      sayi: { eklenen: eklenen.length, kalkan: kalkan.length, degisen: degisen.length },
    };
  }

  // ===========================================================================
  // 4. Karşılaştırma, özet ve rapor verisi
  // ===========================================================================
  const KATEGORI_SIRASI = ['icrai haciz', 'ihtiyati haciz', 'kamu haczi', 'haciz', 'ihtiyati tedbir',
    'şerh', 'beyan', 'irtifak', 'ipotek', 'malik kaydı', 'kayıt'];
  function veIle(p) {
    if (p.length <= 1) return p[0] || '';
    return `${p.slice(0, -1).join(', ')} ve ${p[p.length - 1]}`;
  }
  function dagilim(liste) {
    const say = new Map();
    for (const k of liste) say.set(k.kategori, (say.get(k.kategori) || 0) + 1);
    const p = KATEGORI_SIRASI.filter((k) => say.has(k)).map((k) => `${say.get(k)} ${k}`);
    for (const [k, n] of say) if (!KATEGORI_SIRASI.includes(k)) p.push(`${n} ${k}`);
    return veIle(p);
  }
  const buyukBas = (s) => (s ? s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1) : s);

  /** Tarih aralığı parçaları: [{ d: '02.03.2024', son: ' tarihli belgeden' }, …] — metin ve HTML aynı kaynaktan. */
  function aralikParcalari(k) {
    if (k.esTarih) {
      // Aynı tarihli iki belge: "…den …ye" bir zaman aralığı değildir; yön yükleme sırasıdır
      const t = k.eski.tarih;
      const d = t.metin ? `${t.metin}${t.saat ? ` ${t.saat}` : ''}` : '';
      const son = t.kaynak === 'belge' ? ' tarihli iki belge'
        : t.kaynak === 'eklenme' ? ' tarihinde yüklenen iki belge' : 'tarihi bilinmeyen iki belge';
      return [{ d, son }, { d: '', son: '(önce yüklenenden sonra yüklenene)' }];
    }
    const ayniGun = !!k.eski.tarih.metin && k.eski.tarih.metin === k.yeni.tarih.metin;
    const parca = (t, ek) => {
      const d = t.metin ? (ayniGun && t.saat ? `${t.metin} ${t.saat}` : t.metin) : '';
      if (t.kaynak === 'belge') return { d, son: ` tarihli belge${ek}` };
      if (t.kaynak === 'eklenme') return { d, son: ` tarihinde yüklenen belge${ek}` };
      return { d: '', son: `tarihi bilinmeyen belge${ek}` };
    };
    return [parca(k.eski.tarih, 'den'), parca(k.yeni.tarih, 'ye')];
  }
  const aralikMetni = (k) => aralikParcalari(k).map((p) => p.d + p.son).join(' ');

  function belgeIfadesi(t) {
    if (t.kaynak === 'belge') return `${t.metin} tarihli takyidat belgesi`;
    if (t.kaynak === 'eklenme') return `${t.metin} tarihinde yüklenen takyidat belgesi`;
    return 'tarihi bilinmeyen takyidat belgesi';
  }
  function ikiBelgeIfadesi(t) {
    const d = `${t.metin}${t.saat ? ` ${t.saat}` : ''}`;
    if (t.kaynak === 'belge') return `${d} tarihli iki takyidat belgesi`;
    if (t.kaynak === 'eklenme') return `${d} tarihinde yüklenen iki takyidat belgesi`;
    return 'tarihi bilinmeyen iki takyidat belgesi';
  }
  const BOLUM_ADI = { serh: 'şerh, beyan ve irtifak kayıtları', ipotek: 'ipotek kayıtları', malik: 'malik bilgileri' };

  // Özet cümleleri. Belge tarihleri eşitse (esit) iki belge arasında zaman geçmemiştir: büyük
  // olasılıkla aynı belgenin iki okumasıdır (ör. okuma motoru güncellemesinden önce ve sonra).
  // O zaman "eklendi/terkin edildi/değişti" denmez; farklar önce ve sonra yüklenen belgeye göre anlatılır.
  const CUMLE = {
    zaman: {
      ek: (n, d) => `Bu süre içinde ${n} adet takyidat kaydı eklenmiştir (${d}).`,
      kalk: (n, d) => `${n} adet takyidat kaydı terkin edilmiş ya da yeni belgede yer almamaktadır (${d}).`,
      malik: (e, k) => `Mülkiyet bilgilerinde değişiklik vardır: ${e && k ? `${e} malik kaydı eklenmiş, ${k} malik kaydı kalkmıştır`
        : e ? `${e} malik kaydı eklenmiştir` : `${k} malik kaydı kalkmıştır`}.`,
      tapu: (n, d) => `Tapu kaydında ${n} bilgi değişmiştir (${d}).`,
      ipotek: (n, d) => `İpotek kayıtlarında ${n} bilgi değişmiştir (${d}).`,
      yok: 'değişiklik',
    },
    esit: {
      ek: (n, d) => `Sonra yüklenen belgede ${n} adet takyidat kaydı fazladır (${d}).`,
      kalk: (n, d) => `Önce yüklenen belgedeki ${n} adet takyidat kaydı sonra yüklenen belgede yer almamaktadır (${d}).`,
      malik: (e, k) => `Mülkiyet bilgilerinde fark vardır: sonra yüklenen belgede ${e && k ? `${e} malik kaydı fazla, ${k} malik kaydı eksiktir`
        : e ? `${e} malik kaydı fazladır` : `${k} malik kaydı eksiktir`}.`,
      tapu: (n, d) => `Tapu kaydında ${n} bilgi iki belgede farklıdır (${d}).`,
      ipotek: (n, d) => `İpotek kayıtlarında ${n} bilgi iki belgede farklıdır (${d}).`,
      yok: 'fark',
    },
  };

  /** Rapora yapıştırılabilir özet paragrafı. */
  function ozetMetni(k) {
    const f = k.fark;
    const C = k.esTarih ? CUMLE.esit : CUMLE.zaman;
    const c = [k.esTarih
      ? `${buyukBas(ikiBelgeIfadesi(k.eski.tarih))} karşılaştırılmıştır. Belgelerin tarihi aynı olduğundan farklar tapu kaydındaki `
        + 'bir değişikliği değil, aynı belgenin farklı okunmasını gösteriyor olabilir; karşılaştırma önce yüklenen belgeden sonra yüklenene doğrudur.'
      : `${buyukBas(belgeIfadesi(k.eski.tarih))} ile ${belgeIfadesi(k.yeni.tarih)} karşılaştırılmıştır.`];
    // Eşleşmeyen belge elle seçilmişse rapora giden metin de bunu söyler
    if (!k.eslesme) c.push('İki belgenin taşınmaz bilgileri eşleşmemektedir; farklar farklı taşınmazlara ait olmalarından kaynaklanıyor olabilir.');
    const takEk = f.eklenen.filter((e) => e.bolum !== 'malik');
    const takKalk = f.kalkan.filter((e) => e.bolum !== 'malik');
    const malikEk = f.eklenen.length - takEk.length, malikKalk = f.kalkan.length - takKalk.length;
    if (takEk.length) c.push(C.ek(takEk.length, dagilim(takEk)));
    if (takKalk.length) c.push(C.kalk(takKalk.length, dagilim(takKalk)));
    if (malikEk || malikKalk) c.push(C.malik(malikEk, malikKalk));
    const tapu = f.degisen.filter((d) => d.bolum === 'tapu');
    const ipo = f.degisen.filter((d) => d.bolum !== 'tapu');
    if (tapu.length) c.push(C.tapu(tapu.length, veIle(tapu.map((d) => d.kisa))));
    if (ipo.length) c.push(C.ipotek(ipo.length, veIle([...new Set(ipo.map((d) => d.kisa))])));
    if (!f.eklenen.length && !f.kalkan.length && !f.degisen.length) {
      c.push(f.atlanan.length
        ? `Karşılaştırılabilen bilgilerde ${C.yok} tespit edilmemiştir.`
        : `İki belge arasında takyidat, mülkiyet ve tapu kaydı bilgilerinde ${C.yok} tespit edilmemiştir.`);
    }
    if (f.atlanan.length) {
      c.push(`${buyukBas(veIle(f.atlanan.map((a) => BOLUM_ADI[a])))} belgelerden birinde tam okunamadığından karşılaştırılmamıştır.`);
    }
    if (dizi(f.supheli).length) {
      c.push(`${buyukBas(veIle(f.supheli.map((a) => BOLUM_ADI[a])))} belgelerden birinde eksik okunmuş olabileceğinden listelenen farklar belgeyle doğrulanmalıdır.`);
    }
    if (k.bicimFarki) {
      const ikisi = [k.eski.bicim, k.yeni.bicim].sort().join('+');
      c.push(ikisi === 'banka+webtapu'
        ? 'Belgelerden biri Web Tapu, diğeri banka TAKBİS raporu olduğundan yalnızca iki belgede de yer alan bilgiler karşılaştırılmıştır.'
        : 'Belgeler farklı biçimlerde olduğundan yalnızca iki belgede de yer alan bilgiler karşılaştırılmıştır.');
    }
    return c.join(' ');
  }

  /**
   * Açık belge (item) ile diğer belge arasındaki karşılaştırma. Yön her zaman tarih
   * sırasıdır (eskiden yeniye): açık belge daha eskiyse liste ondan SONRAKİ değişiklikleri
   * gösterir. Belge tarihleri eşitse (esTarih) yön yükleme sırasıdır; hangi belge açık olursa
   * olsun aynı fark çıkar ve metinler "eklendi/terkin edildi" yerine tarafsız dil kullanır.
   */
  function karsilastirmaKur(item, diger) {
    const ta = belgeTarihi(item), tb = belgeTarihi(diger);
    const esTarih = ta.zaman === tb.zaman;
    const mevcutEski = esTarih ? yuklemeSirasi(item, diger) < 0 : ta.zaman < tb.zaman;
    const eskiI = mevcutEski ? item : diger, yeniI = mevcutEski ? diger : item;
    const kunye = (it, t) => ({ id: it.id, dosyaAdi: it.dosyaAdi || '', tarih: t, bicim: bicim(it.veri) });
    const k = {
      eski: kunye(eskiI, mevcutEski ? ta : tb),
      yeni: kunye(yeniI, mevcutEski ? tb : ta),
      mevcutEski,
      esTarih,
      eslesme: eslesme(nesne(item).veri, nesne(diger).veri),
      fark: farkBul(eskiI.veri, yeniI.veri),
    };
    k.bicimFarki = k.eski.bicim !== k.yeni.bicim;
    // Biri eski okuma motoruyla işlenmişse farkların bir kısmı okuma iyileştirmesindendir
    k.motorFarki = motor(eskiI.veri) !== motor(yeniI.veri);
    k.baslik = aralikMetni(k);
    k.ozet = ozetMetni(k);
    return k;
  }

  /** Liste satırı: açıklama + (birden çok hissedeyse) kısıtlı malik + (varsa) terkin bilgisi. */
  const maddeMetni = (e) => `${e.aciklama}${e.kisitliMalik ? ` (kısıtlı malik: ${e.kisitliMalik})` : ''}`
    + `${e.lehtar ? ` (lehtar: ${e.lehtar})` : ''}${e.terkin ? ` (terkin: ${e.terkin})` : ''}`;
  /**
   * Liste grup başlıkları. Aynı tarihli iki belgede "eklenen/terkin" denmez: büyük olasılıkla aynı
   * belgenin iki okumasıdır. src/rapor-ekleri/karsilastir.js aynı metinleri kullanır (testte denetlenir).
   */
  function grupBasliklari(k) {
    return k.esTarih
      ? { eklenen: 'Yalnızca sonra yüklenen belgede yer alan kayıtlar:', kalkan: 'Yalnızca önce yüklenen belgede yer alan kayıtlar:', degisen: 'İki belgede farklı olan bilgiler:' }
      : { eklenen: 'Eklenen kayıtlar:', kalkan: 'Kalkan (terkin edilen) kayıtlar:', degisen: 'Değişen bilgiler:' };
  }

  /** "Metni kopyala": özet paragrafı + madde listeleri (rapor metnindeki "-" maddeleriyle). */
  function kopyaMetni(k) {
    const L = [k.ozet];
    const B = grupBasliklari(k);
    const grup = (baslik, liste, satir) => {
      if (!liste.length) return;
      L.push('', baslik);
      for (const x of liste) L.push('-' + satir(x));
    };
    grup(B.eklenen, k.fark.eklenen, (e) => `${e.tur}: ${maddeMetni(e)}`);
    grup(B.kalkan, k.fark.kalkan, (e) => `${e.tur}: ${maddeMetni(e)}`);
    grup(B.degisen, k.fark.degisen, (d) => `${d.alan}: ${d.eski} → ${d.yeni}`);
    return L.join('\n');
  }

  /**
   * Word eki (raporVerisi) ve kullanıcı şablonu (sablonVerisi) verisi — PLAN.md §5 biçimi:
   *   { onceki: { dosyaAdi, tarih }, eklenen: [{ tur, aciklama }], kalkan: [{ tur, aciklama }],
   *     degisen: [{ alan, eski, yeni }], ozet }
   * `onceki` tarih sırasıyla ESKİ belgedir. Sözleşmeye ek: baslik (tarih aralığı), yeni { dosyaAdi, tarih },
   * ayniTarih (yalnız belge tarihleri eşitse true: Word eki tarafsız grup başlıkları kullanır).
   */
  function raporVerisiKur(k) {
    const r = {
      onceki: { dosyaAdi: k.eski.dosyaAdi, tarih: k.eski.tarih.metin || '' },
      eklenen: k.fark.eklenen.map((e) => ({ tur: e.tur, aciklama: maddeMetni(e) })),
      kalkan: k.fark.kalkan.map((e) => ({ tur: e.tur, aciklama: maddeMetni(e) })),
      degisen: k.fark.degisen.map((d) => ({ alan: d.alan, eski: d.eski, yeni: d.yeni })),
      ozet: k.ozet,
      baslik: k.baslik,
      yeni: { dosyaAdi: k.yeni.dosyaAdi, tarih: k.yeni.tarih.metin || '' },
    };
    if (k.esTarih) r.ayniTarih = true;
    return r;
  }

  // ===========================================================================
  // 5. Aday seçimi
  // ===========================================================================
  /**
   * Açık belge için cilt rafındaki adaylar ve seçili karşılaştırma.
   *   adaylar   — aynı taşınmaza ait belgeler (tarihe göre yeniden eskiye)
   *   digerleri — eşleşmeyen belgeler (elle seçilebilir; arayüz uyarır)
   *   secili    — item.ekler.karsilastir.oncekiId; yoksa varsayılan: bir önceki (daha eski)
   *               belge, o da yoksa aynı tarihli, o da yoksa en yakın daha yeni belge
   *   tur       — 'secilen' | 'elle' (eşleşmeyen belge seçilmiş) | 'varsayilan' | null
   */
  function secimDurumu(item, gecmis) {
    const it = nesne(item);
    const ayar = nesne(nesne(it.ekler).karsilastir);
    const adaylar = [], digerleri = [];
    dizi(gecmis).forEach((h, sira) => {
      if (!h || h === item || (it.id != null && h.id === it.id) || !h.veri) return;
      const e = eslesme(it.veri, h.veri);
      (e ? adaylar : digerleri).push({ item: h, eslesme: e, tarih: belgeTarihi(h), sira });
    });
    const sirala = (a, b) => (b.tarih.zaman - a.tarih.zaman) || (a.sira - b.sira);
    adaylar.sort(sirala);
    digerleri.sort(sirala);
    const t = belgeTarihi(it);
    let secili = null, tur = null;
    if (ayar.oncekiId) {
      const a = adaylar.find((x) => x.item.id === ayar.oncekiId);
      const d = a ? null : digerleri.find((x) => x.item.id === ayar.oncekiId);
      if (a) { secili = a; tur = 'secilen'; } else if (d) { secili = d; tur = 'elle'; }
    }
    if (!secili && adaylar.length) {
      const yeniler = adaylar.filter((a) => a.tarih.zaman > t.zaman);
      secili = adaylar.find((a) => a.tarih.zaman < t.zaman)
        || adaylar.find((a) => a.tarih.zaman === t.zaman)
        || yeniler[yeniler.length - 1];
      tur = 'varsayilan';
    }
    return { adaylar, digerleri, secili, tur, tarih: t, rapora: !!ayar.rapora };
  }

  /** Word raporuna/şablona gidecek veri: anahtar açık değilse ya da karşılaştırılacak belge yoksa null. */
  function raporIcin(item, gecmis) {
    const ayar = nesne(nesne(nesne(item).ekler).karsilastir);
    if (!ayar.rapora) return null;
    const d = secimDurumu(item, gecmis);
    return d.secili ? raporVerisiKur(karsilastirmaKur(item, d.secili.item)) : null;
  }

  // ===========================================================================
  // 6. Görünüm (HTML metni; esc ve ic dışarıdan gelir — DOM yok)
  // ===========================================================================
  const ESIK_KAYDIR = 14;   // bundan fazla madde varsa liste kendi içinde kayar
  // ad/cip: farklı tarihli belgeler; esAd/esCip: aynı tarihli iki belge (önce → sonra yüklenen)
  const SINIF = {
    eklenen: { cls: 'kr-ek', ikon: 'plus', ad: 'Eklenen', cip: 'eklenen', esAd: 'Sonrakinde', esCip: 'yalnız sonrakinde' },
    kalkan: { cls: 'kr-kalkan', ikon: 'eksi', ad: 'Kalkan', cip: 'kalkan (terkin)', esAd: 'Öncekinde', esCip: 'yalnız öncekinde' },
    degisen: { cls: 'kr-degis', ikon: 'degis', ad: 'Değişen', cip: 'değişen', esAd: 'Farklı', esCip: 'farklı' },
  };

  function secenekHtml(a, seciliId, t, esc) {
    const yon = a.tarih.zaman < t.zaman ? 'daha eski' : a.tarih.zaman > t.zaman ? 'daha yeni' : 'aynı tarihli';
    const ad = `${a.tarih.metin || 'tarihsiz'} · ${a.item.dosyaAdi || 'adsız belge'} · ${yon}`;
    return `<option value="${esc(a.item.id)}"${a.item.id === seciliId ? ' selected' : ''}>${esc(ad)}</option>`;
  }
  function secimHtml(d, kid, esc, bos) {
    const seciliId = d.secili ? d.secili.item.id : null;
    let s = `<select id="${kid}-sec" data-kr="secim">`;
    if (bos) s += '<option value="">Belge seçin…</option>';
    if (d.adaylar.length) s += `<optgroup label="Aynı taşınmaz">${d.adaylar.map((a) => secenekHtml(a, seciliId, d.tarih, esc)).join('')}</optgroup>`;
    if (d.digerleri.length) s += `<optgroup label="Eşleşmeyen belgeler">${d.digerleri.map((a) => secenekHtml(a, seciliId, d.tarih, esc)).join('')}</optgroup>`;
    return s + '</select>';
  }
  function maddeHtml(e, esc, ic, es) {
    const S = SINIF[e.sinif];
    const meta = [];
    if (e.tarih) meta.push(`<span class="veri">${esc(e.tarih)}</span>`);
    if (e.yevmiye) meta.push(`yevmiye <span class="yev">${esc(e.yevmiye)}</span>`);
    if (e.kisitliMalik) meta.push(`kısıtlı malik: ${esc(e.kisitliMalik)}`);
    if (e.lehtar) meta.push(`lehtar: ${esc(e.lehtar)}`);
    if (e.terkin) meta.push(`terkin: ${esc(e.terkin)}`);
    return `<li class="karne-madde kr-m ${S.cls}"><span class="isaret">${ic(S.ikon)}${es ? S.esAd : S.ad}</span>`
      + `<span class="metin"><span class="tag ${esc(e.tur)}">${esc(e.tur)}</span> <span class="kr-govde">${esc(e.govde)}</span>`
      + `${meta.length ? ` <span class="kaynak">· ${meta.join(' · ')}</span>` : ''}</span></li>`;
  }
  function degisenHtml(g, esc, ic, es) {
    const S = SINIF.degisen;
    return `<li class="karne-madde kr-m ${S.cls}"><span class="isaret">${ic(S.ikon)}${es ? S.esAd : S.ad}</span>`
      + `<span class="metin"><b class="kr-alan">${esc(g.alan)}</b> `
      + `<span class="kr-eski"><span class="kr-gizli">${es ? 'önce yüklenen belgede' : 'önceki değer'}: </span>${esc(g.eski)}</span> `
      + '<span class="kr-ok" aria-hidden="true">→</span> '
      + `<span class="kr-yeni"><span class="kr-gizli">${es ? 'sonra yüklenen belgede' : 'yeni değer'}: </span>${esc(g.yeni)}</span></span></li>`;
  }

  /** Bölüm gövdesi (eklenti html(item) dönüşü). Açık belge yoksa ''. */
  function bolumHtml(item, gecmis, y) {
    if (!item || !item.veri) return '';
    const esc = y.esc, ic = y.ic;
    const d = secimDurumu(item, gecmis);
    const kid = 'kr-' + String(item.id || 'belge').replace(/[^\w-]/g, '');

    if (!d.secili) {
      let h = `<div class="kr"><p class="kr-ipucu">${ic('search')}<span>Geçmişte bu taşınmaza ait başka belge yok. `
        + 'Aynı taşınmazın başka tarihli bir takyidat belgesini yüklediğinizde eklenen, kalkan ve değişen kayıtlar burada listelenir.</span></p>';
      if (d.digerleri.length) {
        h += `<div class="kr-ust kr-elle"><label class="etiket" for="${kid}-sec">Başka bir belgeyle karşılaştır</label>${secimHtml(d, kid, esc, true)}</div>`;
      }
      return h + '</div>';
    }

    const k = karsilastirmaKur(item, d.secili.item);
    const f = k.fark;
    const es = !!k.esTarih;
    const out = ['<div class="kr">'];

    // Seçim satırı ve eşleşme dayanağı
    const dayanak = d.tur === 'elle' ? ''
      : d.secili.eslesme === 'kimlik' ? 'Aynı taşınmaz: taşınmaz kimlik numarası eşleşti'
        : d.secili.eslesme === 'zemin' ? 'Aynı taşınmaz: zemin numarası eşleşti'
          : 'Aynı taşınmaz: il/ilçe, mahalle, ada/parsel ve bağımsız bölüm eşleşti';
    // Aynı taşınmaz adayı yoksa (eşleşmeyen belge elle seçilmiş) seçimi bırakmak mümkün olsun
    out.push(`<div class="kr-ust"><label class="etiket" for="${kid}-sec">Karşılaştırılan belge</label>${secimHtml(d, kid, esc, !d.adaylar.length)}`
      + `${dayanak ? `<span class="kr-eslesme">${ic('check')}${dayanak}</span>` : ''}</div>`);
    if (es) {
      out.push(`<div class="plaka">${ic('warn')}<div><b>İki belgenin tarihi aynı.</b>`
        + '<span class="alt">Büyük olasılıkla aynı belgenin iki ayrı okumasıdır (ör. uygulama güncellemesinden önce ve sonra yüklenmiş). '
        + 'Farklar tapu kaydındaki bir değişikliği değil okuma farkını gösterir; liste önce yüklenen belgeden sonra yüklenene doğrudur.</span></div></div>');
    }
    if (d.tur === 'elle') {
      out.push(`<div class="plaka">${ic('warn')}<div><b>Seçilen belge bu taşınmaza ait görünmüyor.</b>`
        + '<span class="alt">Taşınmaz kimlik numarası ya da il/ilçe, mahalle, ada/parsel ve bağımsız bölüm bilgileri eşleşmedi; karşılaştırma yanıltıcı olabilir.</span></div></div>');
    }
    if (f.atlanan.length) {
      out.push(`<div class="plaka">${ic('warn')}<div><b>Bazı bölümler karşılaştırılmadı.</b>`
        + `<span class="alt">${esc(buyukBas(veIle(f.atlanan.map((a) => BOLUM_ADI[a]))))} belgelerden birinde tam okunamadığı için değişmiş gibi gösterilmedi.</span></div></div>`);
    }
    if (dizi(f.supheli).length) {
      out.push(`<div class="plaka">${ic('warn')}<div><b>Bazı kayıtlar eksik okunmuş olabilir.</b>`
        + `<span class="alt">${esc(buyukBas(veIle(f.supheli.map((a) => BOLUM_ADI[a]))))} belgelerden birinde eksik okunmuş görünüyor; listelenen farkları belgeyle doğrulayın.</span></div></div>`);
    }

    // Karşılaştırma bloğu
    // kr-esit: aynı tarihli iki belge; kalkan satırına terkin çizgisi çekilmez (CSS)
    out.push(`<div class="kr-blok${es ? ' kr-esit' : ''}">`);
    const aralik = aralikParcalari(k).map((p) => (p.d ? `<b class="veri">${esc(p.d)}</b>` : '') + esc(p.son)).join(' ');
    const yon = es ? `Açık belge ${k.mevcutEski ? 'önce' : 'sonra'} yüklenen belgedir.`
      : k.mevcutEski ? 'Açık belge daha eski: liste bu belgeden sonraki değişiklikleri gösterir.' : '';
    out.push(`<div class="kr-aralik"><span class="kr-aralik-metin">${aralik}</span>`
      + `${yon ? `<span class="kr-yon">${yon}</span>` : ''}</div>`);

    const cip = (sinif, n) => `<span class="kr-cip ${SINIF[sinif].cls}${n ? '' : ' sifir'}">${ic(SINIF[sinif].ikon)}<b>${n}</b> `
      + `${es ? SINIF[sinif].esCip : SINIF[sinif].cip}</span>`;
    out.push(`<p class="kr-sayac">${cip('eklenen', f.sayi.eklenen)}${cip('kalkan', f.sayi.kalkan)}${cip('degisen', f.sayi.degisen)}</p>`);

    const maddeler = [
      ...f.eklenen.map((e) => maddeHtml(e, esc, ic, es)),
      ...f.kalkan.map((e) => maddeHtml(e, esc, ic, es)),
      ...f.degisen.map((g) => degisenHtml(g, esc, ic, es)),
    ];
    if (!maddeler.length) {
      out.push(`<div class="empty kr-bos">${f.atlanan.length ? 'Karşılaştırılabilen bilgilerde' : 'İki belge arasında'} ${es ? 'fark' : 'değişiklik'} bulunamadı.</div>`);
    } else if (maddeler.length > ESIK_KAYDIR) {
      out.push(`<div class="kr-kaydir" tabindex="0" role="region" aria-label="${es ? 'Fark' : 'Değişiklik'} listesi, ${maddeler.length} madde"><ul class="kr-liste">${maddeler.join('')}</ul></div>`);
    } else {
      out.push(`<ul class="kr-liste">${maddeler.join('')}</ul>`);
    }

    out.push(`<div class="karne-kanaat kr-metin"><div class="govde"><span class="etiket blok">Rapora hazır özet</span><p class="acik-txt">${esc(k.ozet)}</p></div>`
      + `<button type="button" class="copybtn wide" data-kr="kopyala" title="Özeti ve madde listesini kopyala">${ic('copy')} Metni kopyala</button></div>`);
    out.push(`<div class="kr-rapor"><label class="switch"><input type="checkbox" role="switch" id="${kid}-rapor" data-kr="rapora"${d.rapora ? ' checked' : ''}><span class="sl"></span></label>`
      + `<label class="kr-rapor-ad" for="${kid}-rapor">${ic('word')} Word raporuna ekle</label>`
      + '<span class="kr-rapor-not">Takyidat bilgilerinin ardına “Takyidat Değişiklikleri” bölümü olarak girer</span></div>');
    if (k.motorFarki) {
      out.push(`<div class="karne-not">${ic('refresh')}<span>Belgelerden biri uygulamanın önceki okuma motoruyla işlenmiş; farkların bir kısmı okuma iyileştirmesinden kaynaklanabilir. `
        + 'Eski PDF elinizdeyse yeniden yükleyerek doğrulayın.</span></div>');
    }
    out.push(`<div class="karne-not">${ic('scale')}<span>Karşılaştırma iki belgenin otomatik ayrıştırılmasına dayanır; kayıtlar tür, tarih ve yevmiye numarasıyla eşleştirilir. `
      + 'Bilgi amaçlıdır; kesin bilgi için tapu kütüğü esastır.</span></div>');
    out.push('</div></div>');
    return out.join('');
  }

  const cekirdek = Object.freeze({
    katla, anahtar, tarihCoz, belgeTarihi, eslesme, adresParcalari, bicim,
    farkBul, karsilastirmaKur, ozetMetni, kopyaMetni, raporVerisiKur, secimDurumu, raporIcin,
    bolumHtml, paraMetni, ipotekMetni,
  });
  kok.TakbisKarsilastir = cekirdek;

  // ===========================================================================
  // 7. Tarayıcı bağlantısı
  // ===========================================================================
  if (typeof document !== 'undefined') {
    // Kendi stil dosyası (eklenti sözleşmesi: CSS'ini kendisi ekler)
    if (!document.querySelector('link[href="/css/karsilastir.css"]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/css/karsilastir.css';
      document.head.appendChild(l);
    }
    // Yeni simgeler sayfanın simge kümesine eklenir; böylece ic('eksi') gibi her yerde aynı
    // yoldan basılır (24×24 ızgara, çizgi kalınlığı .ico'dan gelir)
    const SIMGELER = {
      'i-eksi': '<path d="M5 12h14"/>',
      'i-degis': '<path d="M4.5 8.5h14M15 5l3.5 3.5L15 12"/><path d="M19.5 15.5h-14M9 12l-3.5 3.5L9 19"/>',
      'i-fark': '<rect x="3.5" y="4" width="7" height="16" rx="1"/><rect x="13.5" y="4" width="7" height="16" rx="1"/><path d="M6 9h2M6 12.5h2M16 9h2M16 12.5h2M16 16h2"/>',
    };
    const kume = document.getElementById('i-arma');
    if (kume && kume.parentNode) {
      for (const [id, govde] of Object.entries(SIMGELER)) {
        if (document.getElementById(id)) continue;
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
        s.setAttribute('id', id);
        s.setAttribute('viewBox', '0 0 24 24');
        s.innerHTML = govde;   // SVG öğesinin innerHTML'i SVG ad alanında ayrıştırılır
        kume.parentNode.appendChild(s);
      }
    }
  }

  if (kok.TakbisEk && typeof kok.TakbisEk.kaydet === 'function') {
    // DİKKAT: kok.TakbisEk yükleme anında yalnızca bir kuyruktur; ana betik onu gerçek kayıt
    // defteriyle DEĞİŞTİRİR. Bu yüzden geri çağrılarda her seferinde kok.TakbisEk okunur.
    const ek = () => kok.TakbisEk;

    function ayarYaz(item, degisim) {
      const once = nesne(nesne(item.ekler).karsilastir);
      const yeni = Object.assign({ oncekiId: once.oncekiId || null, rapora: !!once.rapora }, degisim);
      yeni.oncekiId = yeni.oncekiId || null;
      yeni.rapora = !!yeni.rapora;
      ek().veriYaz(item, 'karsilastir', yeni.oncekiId || yeni.rapora ? yeni : undefined);
    }
    function yenidenCiz(item, bolum) {
      const govde = bolum.querySelector('.ek-govde');
      const html = bolumHtml(item, ek().gecmis(), ek().yardimci);
      if (!govde || !html) { ek().yenile(); return; }
      govde.innerHTML = html;
    }
    function baglan(item, bolum) {
      if (!bolum) return;
      // Olaylar bölüm kabına bağlanır: gövde yeniden çizilse de dinleyici yerinde kalır
      bolum.addEventListener('change', (ev) => {
        const el = ev.target;
        const ne = el && el.getAttribute && el.getAttribute('data-kr');
        if (ne === 'secim') {
          ayarYaz(item, { oncekiId: el.value || null });
          yenidenCiz(item, bolum);
          const yeniSecim = bolum.querySelector('[data-kr="secim"]');
          if (yeniSecim) yeniSecim.focus();   // klavyeyle gezen kullanıcı yerini kaybetmesin
        } else if (ne === 'rapora') {
          // Rapora giren karşılaştırma ekranda görüleniyle aynı kalsın: belge sabitlenir
          const d = secimDurumu(item, ek().gecmis());
          ayarYaz(item, { rapora: el.checked, oncekiId: d.secili ? d.secili.item.id : null });
        }
      });
      bolum.addEventListener('click', (ev) => {
        const b = ev.target && ev.target.closest && ev.target.closest('[data-kr="kopyala"]');
        if (!b) return;
        const d = secimDurumu(item, ek().gecmis());
        if (d.secili) ek().yardimci.doCopy(kopyaMetni(karsilastirmaKur(item, d.secili.item)), b, 'Kopyalandı');
      });
    }

    kok.TakbisEk.kaydet({
      ad: 'karsilastir',
      baslik: 'Önceki Takyidatla Karşılaştırma',
      ikon: 'fark',
      yer: 'analiz',
      sira: 10,
      html: (item) => bolumHtml(item, ek().gecmis(), ek().yardimci),
      baglan,
      raporVerisi: (item) => raporIcin(item, ek().gecmis()),
      sablonVerisi: (item) => raporIcin(item, ek().gecmis()),
    });
    // Karşılaştırılan belge silinince ona bağlı seçimler bırakılır (varsayılana döner)
    kok.TakbisEk.dinle('belgeSilindi', (o) => {
      const id = o && o.id;
      for (const h of dizi(ek().gecmis())) {
        const a = h && h.ekler && h.ekler.karsilastir;
        if (a && a.oncekiId === id) ek().veriYaz(h, 'karsilastir', a.rapora ? { oncekiId: null, rapora: true } : undefined);
      }
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
