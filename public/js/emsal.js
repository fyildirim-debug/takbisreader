// Emsal düzeltme tablosu (yol haritası 6) — "emsal" eklentisi
//
// Değerleme uzmanı piyasa emsallerini (ilan, satış, beyan…) girer; her emsalin birim değeri
// (fiyat ÷ alan) pazarlık, konum, büyüklük, kat/cephe, yaş/durum ve diğer farklar için yüzde
// düzeltmelerle konu taşınmaza uyarlanır: düzeltilmiş birim = birim × (1 + toplam / 100).
// Özet (ortalama, medyan, dağılım) ile tahmini değer kendiliğinden hesaplanır; değer Türkçe
// yazıyla da verilir. İstenirse Word raporunun "Emsaller" alt bölümüne tablo + düzeltme özeti +
// değer paragrafı olarak girer (src/rapor-ekleri/emsal.js).
//
// Dosya iki katmandır:
//  1. Hesap çekirdeği (window.TakbisEmsal): SAF işlevler — Türkçe sayı ayrıştırma/biçimleme,
//     düzeltme, istatistik, yuvarlama, yazıyla tutar, Excel yapıştırma çözümü, CSV, rapor/şablon
//     verisi ve görünüm HTML'i. DOM'a, depolamaya ve ana sayfanın işlevlerine dokunmaz; node'da
//     vm ile yüklenip test edilir (test/emsal.test.js). HTML, dışarıdan verilen esc/ic ile kurulur.
//  2. Tarayıcı bağlantısı (dosyanın sonu): TakbisEk kayıt defterine 'rapor' bölümü olarak
//     kaydolur, kendi CSS'ini ekler, olayları bölüm kabına bağlar ve item.ekler.emsal'a gecikmeli
//     yazar. Veri yalnızca kullanıcının tarayıcısında, belgenin geçmiş kaydında durur.
//
// Kayıtlı veri (item.ekler.emsal) kullanıcının YAZDIĞI metni tutar ("1.250.000", "-5"); sayılar
// her hesapta yeniden çözülür. Böylece yazılan şey ekranda olduğu gibi kalır, okunamayan girdi
// kaybolmaz, yalnızca işaretlenir.
(function (kok) {
  'use strict';

  // ===========================================================================
  // 1. Sabitler
  // ===========================================================================
  /** Düzeltme kalemleri: k = veri anahtarı, ad = sütun adı, metin = paragraf içindeki adı. */
  const FAKTORLER = [
    { k: 'pazarlik', ad: 'Pazarlık', metin: 'pazarlık payı' },
    { k: 'konum', ad: 'Konum', metin: 'konum' },
    { k: 'buyukluk', ad: 'Büyüklük', metin: 'büyüklük' },
    { k: 'katCephe', ad: 'Kat/Cephe', metin: 'kat/cephe' },
    { k: 'yasDurum', ad: 'Yaş/Durum', metin: 'yaş/durum' },
    { k: 'diger', ad: 'Diğer', metin: 'diğer' },
  ];
  const KAYNAKLAR = ['İlan', 'Satış', 'Beyan', 'Diğer'];
  const YUVARLAMALAR = [100, 1000, 10000];
  const VARSAYILAN_YUVARLAMA = 1000;
  const YONTEMLER = ['medyan', 'ortalama', 'elle'];
  const YONTEM_ADI = { medyan: 'medyan', ortalama: 'ortalama', elle: 'uzman takdiri' };
  /** Değişim katsayısı bu yüzdeyi aşarsa emsaller dağınık sayılır ve uyarı çıkar. */
  const DK_ESIK = 15;
  /**
   * Bu ve üstü (mutlak) sayılar okunamayan sayılır: emsal tablosunda böyle bir değer ancak yanlış
   * sütuna yapıştırılmış uzun bir numaradır. Tam sayı hassasiyeti (2^53 ≈ 9·10^15) ve yazıyla tutar
   * da bu sınırda biter. Girdi yazıldığı gibi kalır ve hatalı işaretlenir.
   */
  const SAYI_SINIRI = 1e15;
  /** localStorage'daki geçmiş kaydı şişmesin; 200 emsal bir değerlemede fazlasıyla yeter. */
  const EN_COK_SATIR = 200;
  /**
   * Girdi sütunları ekrandaki okuma sırasıyla: önce emsal bilgileri tablosu, sonra düzeltmeler.
   * Excel'den başlıksız yapıştırmada sütun sırası da budur; bir hücreye yapıştırılan blok o
   * hücreden başlayıp bu sırayla sağa doğru dolar (tablolar arası geçiş dahil).
   */
  const BILGI_ALANLARI = ['adres', 'nitelik', 'alan', 'fiyat', 'tarih', 'kaynak', 'kat', 'yas', 'not'];
  const ALANLAR = BILGI_ALANLARI.concat(FAKTORLER.map((f) => f.k));
  const SUTUN_ADI = {
    adres: 'Adres / Konum', nitelik: 'Nitelik', alan: 'Alan (m²)', fiyat: 'Fiyat (TL)', tarih: 'Tarih',
    kaynak: 'Kaynak', kat: 'Kat', yas: 'Yaş', not: 'Not',
    birim: 'Birim (TL/m²)', toplam: 'Toplam (%)', duzeltilmis: 'Düzeltilmiş birim (TL/m²)',
  };
  FAKTORLER.forEach((f) => { SUTUN_ADI[f.k] = f.ad + ' (%)'; });
  const UZUNLUK = { adres: 300, not: 300, nitelik: 80 };
  const uzunluk = (alan) => UZUNLUK[alan] || 40;
  /** Alanın değer türü: biçimleme ve doğrulama buna göre yapılır. */
  const TUR = { alan: 'alan', konuAlan: 'alan', fiyat: 'para', elleBirim: 'para', tarih: 'tarih', kaynak: 'kaynak', yas: 'yas' };
  FAKTORLER.forEach((f) => { TUR[f.k] = 'yuzde'; });

  const dizi = (x) => (Array.isArray(x) ? x : []);
  const nesneMi = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const metinMi = (x) => typeof x === 'string' || typeof x === 'number';
  const kisalt = (x, n) => (metinMi(x) ? String(x) : '').slice(0, n);

  // ===========================================================================
  // 2. Türkçe sayı girişi ve gösterimi
  // ===========================================================================
  /** "1.250.000" geçerli binlik gruplaması mı: ilk grup 1–3, sonrakiler tam 3 rakam. */
  function binlikGecerli(s, ayirici) {
    const p = s.split(ayirici);
    return /^\d{1,3}$/.test(p[0]) && p.slice(1).every((g) => /^\d{3}$/.test(g));
  }

  /**
   * Türkçe (ve Excel'in İngilizce) yazımıyla girilmiş sayıyı çözer.
   * Boş girdi null, okunamayan girdi NaN döner; "-" gibi yarım girdi de boş sayılır ki yazarken
   * hata görünmesin.
   *   "1.250.000" | "1250000" | "1 250 000" → 1250000    "1.250.000,50" → 1250000.5
   *   "62,5" → 62.5    "%5" | "5 %" → 5    "-3" | "−3" → -3    "1,250,000.50" → 1250000.5
   * Tek nokta belirsizdir: ardından tam üç rakam geliyorsa binlik ayırıcıdır ("1.250" = 1250),
   * değilse ondalıktır ("62.5", tapu kaydındaki "875.00"). Tek virgül her zaman ondalıktır.
   * Mutlak değeri SAYI_SINIRI ve üstü olan sayı da okunamayan (NaN) sayılır.
   */
  function sayiCoz(girdi) {
    const n = sayiCozSinirsiz(girdi);
    return typeof n === 'number' && Math.abs(n) >= SAYI_SINIRI ? NaN : n;
  }
  /** sayiCoz'un sınır denetimi olmayan hâli: "çok büyük" ile "okunamadı" ayrımı için. */
  function sayiCozSinirsiz(girdi) {
    if (typeof girdi === 'number') return Number.isFinite(girdi) ? girdi : NaN;
    let t = (metinMi(girdi) ? String(girdi) : '')
      .replace(/[\s    ]/g, '')
      .replace(/[−–—]/g, '-')
      .replace(/(?:TL|TRY|₺)(?:\/(?:m²|m2))?/gi, '')
      .replace(/m²|m2|metrekare/gi, '')
      .replace(/%/g, '');
    let isaret = 1;
    if (/^[+-]/.test(t)) { if (t[0] === '-') isaret = -1; t = t.slice(1); }
    if (t === '') return null;
    // Yazarken kalan sondaki ayırıcı ("1.250.") sayının parçası değildir
    t = t.replace(/[.,]$/, '');
    if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return NaN;
    const nokta = (t.match(/\./g) || []).length;
    const virgul = (t.match(/,/g) || []).length;
    let tam = t;
    let kesir = '';
    if (nokta && virgul) {
      // İkisi birlikteyse sondaki ondalık ayırıcıdır: 1.250.000,50 (tr) | 1,250,000.50 (en)
      const ond = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
      const bin = ond === ',' ? '.' : ',';
      const i = t.lastIndexOf(ond);
      tam = t.slice(0, i);
      kesir = t.slice(i + 1);
      if (tam.includes(ond) || !binlikGecerli(tam, bin)) return NaN;
      tam = tam.split(bin).join('');
    } else if (virgul) {
      if (virgul === 1) [tam, kesir] = t.split(',');
      else if (binlikGecerli(t, ',')) tam = t.replace(/,/g, '');
      else return NaN;
    } else if (nokta) {
      if (nokta === 1) {
        const [a, b] = t.split('.');
        if (b.length === 3 && /^[1-9]\d{0,2}$/.test(a)) tam = a + b;
        else { tam = a; kesir = b; }
      } else if (binlikGecerli(t, '.')) tam = t.replace(/\./g, '');
      else return NaN;
    }
    if (!/^\d*$/.test(tam) || !/^\d*$/.test(kesir) || (tam === '' && kesir === '')) return NaN;
    const n = isaret * Number((tam || '0') + (kesir ? '.' + kesir : ''));
    if (!Number.isFinite(n)) return NaN;
    return n === 0 ? 0 : n;   // -0 gösterimde "-0" olmasın
  }

  /**
   * Ondalık noktalı düz yazım. toFixed 10^21 ve üstünde üstel gösterime ("1e+21") geçer; orada
   * sayının en kısa yazımının basamakları sıfırla tamamlanır: 2.5e22 → "25000000000000000000000"
   * (BigInt ikili değerin kırıntısını da yazardı: "24999999999999997902848"). O büyüklükte kesir yoktur.
   */
  function duzYazim(m, k) {
    if (Math.abs(m) < 1e21) return m.toFixed(k);
    const [mantis, us] = String(m).split('e+');
    const [t, kesir = ''] = mantis.split('.');
    return t + kesir + '0'.repeat(Number(us) - kesir.length);
  }

  /** Sayıyı tr-TR biçiminde yazar: 1234567.891 → "1.234.567,89" (enCok=2). Eksi sıfır basılmaz. */
  function sayiBicim(n, enCok = 0, enAz = 0) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    const [t, k = ''] = duzYazim(Math.abs(n), enCok).split('.');
    let kesir = k.replace(/0+$/, '');
    while (kesir.length < enAz) kesir += '0';
    const s = t.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (kesir ? ',' + kesir : '');
    return n < 0 && /[1-9]/.test(s) ? '-' + s : s;
  }
  /** Para girdisi: kuruşsuzsa "1.250.000", kuruşluysa "1.250.000,50". */
  function paraSayiBicim(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    return Math.abs(n - Math.round(n)) < 0.005 ? sayiBicim(n, 0) : sayiBicim(n, 2, 2);
  }
  /** Hesaplanan istatistik (birim değer, tahmini değer): tam liraya yuvarlı. */
  const tlBicim = (n) => (Number.isFinite(n) ? sayiBicim(n, 0) + ' TL' : '');
  const birimBicim = (n) => (Number.isFinite(n) ? sayiBicim(n, 0) + ' TL/m²' : '');
  /**
   * Girilen ya da ondan çarpımla gelen tutar: kuruşu varsa korunur ("1.250.000,50 TL").
   * Girilenden farklı bir tam sayı (1.250.000,50 → "1.250.001") yazılmasın diye fiyat, elle birim
   * ve hesaplanan değer bununla yazılır.
   */
  const paraBicim = (n) => (Number.isFinite(n) ? paraSayiBicim(n) + ' TL' : '');
  const paraBirimBicim = (n) => (Number.isFinite(n) ? paraSayiBicim(n) + ' TL/m²' : '');
  const alanBicim = (n) => (Number.isFinite(n) ? sayiBicim(n, 2) + ' m²' : '');
  /** Türkçe yüzde yazımı (işaret önce, % sayıdan önce): -5 → "-%5", 2.5 → "+%2,5", 0 → "%0". */
  function yuzdeBicim(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    const s = sayiBicim(Math.abs(n), 2);
    if (s === '0') return '%0';
    return (n < 0 ? '-' : '+') + '%' + s;
  }
  /** İşaretsiz yüzde metni: 8.24 → "%8,2" (değişim katsayısı gibi). */
  const yuzdeMetin = (n, k = 1) => (Number.isFinite(n) ? '%' + sayiBicim(n, k) : '');
  /** CSV için binlik ayırıcısız, ondalık virgüllü sayı: Türkçe Excel bunu sayı olarak okur. */
  function duzSayi(n, k = 2) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    // Yalnız ondalık noktadan sonraki sıfırlar atılır (k=0'da "1000" → "1" olmasın)
    const s = duzYazim(n, k).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
    return s === '-0' ? '0' : s;
  }

  // ===========================================================================
  // 3. Sayıyı yazıya çevirme (Türk Lirası)
  // ===========================================================================
  const BIRLER = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const ONLAR = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  const BASAMAKLAR = ['', 'bin', 'milyon', 'milyar', 'trilyon'];

  /** 0–999: "yüz" tek başına (bir yüz değil), sözcükler TDK yazımıyla ayrı. */
  function yuzlukYazi(n) {
    const y = Math.floor(n / 100);
    const o = Math.floor((n % 100) / 10);
    const b = n % 10;
    const p = [];
    if (y) p.push(y === 1 ? 'yüz' : BIRLER[y] + ' yüz');
    if (o) p.push(ONLAR[o]);
    if (b) p.push(BIRLER[b]);
    return p.join(' ');
  }
  /**
   * Tam sayıyı yazıya çevirir: 2500000 → "iki milyon beş yüz bin". Binler hanesi yalnızca 1 ise
   * "bin" denir ("bir bin" denmez) ama 101.000 "yüz bir bin"dir. 10^15 ve üstü boş döner
   * (rapor için anlamsız, tam sayı hassasiyeti de orada biter).
   */
  function sayiYazi(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    let x = Math.trunc(Math.abs(n));
    if (x >= 1e15) return '';
    if (x === 0) return 'sıfır';
    const parcalar = [];
    for (let i = 0; x > 0; i++, x = Math.floor(x / 1000)) {
      const g = x % 1000;
      if (!g) continue;
      parcalar.unshift(i === 1 && g === 1 ? 'bin' : yuzlukYazi(g) + (BASAMAKLAR[i] ? ' ' + BASAMAKLAR[i] : ''));
    }
    return (n <= -1 ? 'eksi ' : '') + parcalar.join(' ');
  }
  /** Tutarı yazıyla verir: 1234567.89 → "bir milyon … altmış yedi Türk Lirası seksen dokuz kuruş". */
  function tutarYazi(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '';
    // Kuruş tam kısımdan AYRI hesaplanır: n × 100 büyük tutarda kayan noktada kuruş uydururdu
    // (999.999.999.999.999 → "… Türk Lirası dört kuruş")
    let lira = Math.floor(n);
    let kurus = Math.round((n - lira) * 100);
    if (kurus === 100) { lira += 1; kurus = 0; }
    const liraYazi = sayiYazi(lira);
    if (!liraYazi) return '';
    if (!kurus) return liraYazi + ' Türk Lirası';
    return lira ? `${liraYazi} Türk Lirası ${sayiYazi(kurus)} kuruş` : `${sayiYazi(kurus)} kuruş`;
  }

  // ===========================================================================
  // 4. Metin, tarih ve kaynak normalleştirme
  // ===========================================================================
  const HARF = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  /** Başlık eşleme anahtarı: "Alan (m²)" → "alanm", "Kat/Cephe (%)" → "katcephe". */
  const katla = (s) => String(s == null ? '' : s).toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => HARF[c]).replace(/[^a-z0-9]/g, '');
  const tekBosluk = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const basHarfBuyuk = (s) => { const t = tekBosluk(s).toLocaleLowerCase('tr'); return t ? t[0].toLocaleUpperCase('tr') + t.slice(1) : ''; };

  const AYLAR = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
  const iki = (x) => String(x).padStart(2, '0');
  /** "2026-03-12" (Excel/ISO) ve "12/3/2026" → "12.03.2026"; "3/2026" → "03.2026"; diğerleri olduğu gibi. */
  function tarihNormalize(s) {
    const t = tekBosluk(s);
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
    if (m) return `${iki(m[3])}.${iki(m[2])}.${m[1]}`;
    m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (m) return `${iki(m[1])}.${iki(m[2])}.${m[3]}`;
    m = t.match(/^(\d{1,2})[./-](\d{4})$/);
    if (m) return `${iki(m[1])}.${m[2]}`;
    return t;
  }
  /** Sıralama anahtarı: gg.aa.yyyy, aa.yyyy, yyyy ve "Mart 2026" → yyyymmgg sayısı; okunamazsa null. */
  function tarihAnahtar(s) {
    const t = tarihNormalize(s);
    let m = t.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (m) return +m[3] * 10000 + +m[2] * 100 + +m[1];
    m = t.match(/^(\d{2})\.(\d{4})$/);
    if (m) return +m[2] * 10000 + +m[1] * 100;
    m = t.match(/^(\d{4})$/);
    if (m) return +m[1] * 10000;
    m = katla(t).match(/^([a-z]+)(\d{4})$/);
    if (m) { const ay = AYLAR.indexOf(m[1]); if (ay >= 0) return +m[2] * 10000 + (ay + 1) * 100; }
    return null;
  }
  /** Serbest kaynak yazımını dört türden birine indirger; boş kalır, tanınmayan "Diğer" olur. */
  function kaynakCoz(s) {
    const k = katla(s);
    if (!k) return '';
    if (KAYNAKLAR.includes(tekBosluk(s))) return tekBosluk(s);
    if (/beyan/.test(k)) return 'Beyan';
    if (/^satis|satisbedeli|satildi|tapu|tkgm|gercekles/.test(k)) return 'Satış';
    if (/ilan|sahibinden|emlakjet|hepsiemlak|zingat|satilik|kiralik|portal/.test(k)) return 'İlan';
    if (/diger/.test(k)) return 'Diğer';
    return 'Diğer';
  }

  /**
   * Alanın yazıldığı metni türüne göre düzenler (odak çıkınca ve yapıştırmada):
   * sayılar Türkçe biçime oturur ("1250000" → "1.250.000", "%5" → "5"); okunamayan sayı
   * olduğu gibi bırakılır ki kullanıcı düzeltebilsin.
   */
  function alanDegeriNormalize(alan, ham) {
    const t = tekBosluk(ham);
    switch (TUR[alan]) {
      case 'alan': { const n = sayiCoz(t); return Number.isFinite(n) ? sayiBicim(n, 2) : t.slice(0, 40); }
      case 'para': { const n = sayiCoz(t); return Number.isFinite(n) ? paraSayiBicim(n) : t.slice(0, 40); }
      case 'yuzde': { const n = sayiCoz(t); return Number.isFinite(n) ? sayiBicim(n, 2) : t.slice(0, 40); }
      case 'yas': { const n = sayiCoz(t); return Number.isFinite(n) ? sayiBicim(n, 1) : t.slice(0, 40); }
      case 'tarih': return tarihNormalize(t).slice(0, 40);
      case 'kaynak': return kaynakCoz(t);
      default: return t.slice(0, uzunluk(alan));
    }
  }

  // ===========================================================================
  // 5. Veri modeli ve hesap
  // ===========================================================================
  function yeniId() {
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function bosSatir(kaynak = '') {
    const s = { id: yeniId() };
    for (const a of ALANLAR) s[a] = '';
    s.kaynak = KAYNAKLAR.includes(kaynak) ? kaynak : '';
    return s;
  }
  function satirNormalize(ham) {
    const h = nesneMi(ham) ? ham : {};
    const s = { id: /^[A-Za-z0-9_-]{1,40}$/.test(String(h.id || '')) ? String(h.id) : yeniId() };
    for (const a of ALANLAR) s[a] = kisalt(h[a], uzunluk(a));
    if (s.kaynak && !KAYNAKLAR.includes(s.kaynak)) s.kaynak = kaynakCoz(s.kaynak);
    return s;
  }
  /** Kaynak dışında bir alanı yazılmış satır "dolu"dur; boş satırlar özet ve çıktılara girmez. */
  const satirDoluMu = (s) => ALANLAR.some((a) => a !== 'kaynak' && String(s[a] || '').trim() !== '');

  // Bu dosyanın normalleştirdiği durum nesneleri: hesap işlevleri bunları yeniden kopyalamaz.
  // Tarayıcıda belgenin çalışma durumu bu nesnedir ve yalnız bu dosyanın kodu onu değiştirir.
  const NORMAL = new WeakSet();
  /** Kayıtlı (ya da bozuk/eski) durumu güvenli biçime getirir; kimlikler tekilleştirilir. */
  function durumNormalize(ham) {
    const h = nesneMi(ham) ? ham : {};
    const gorulen = new Set();
    const satirlar = dizi(h.satirlar).filter(nesneMi).slice(0, EN_COK_SATIR).map((x) => {
      const s = satirNormalize(x);
      if (gorulen.has(s.id)) s.id = yeniId();
      gorulen.add(s.id);
      return s;
    });
    const yuv = Number(h.yuvarlama);
    const d = {
      v: 1,
      konuAlan: kisalt(h.konuAlan, 40),
      satirlar,
      yontem: YONTEMLER.includes(h.yontem) ? h.yontem : 'medyan',
      elleBirim: kisalt(h.elleBirim, 40),
      yuvarlama: YUVARLAMALAR.includes(yuv) ? yuv : VARSAYILAN_YUVARLAMA,
      rapor: typeof h.rapor === 'boolean' ? h.rapor : undefined,
    };
    NORMAL.add(d);
    return d;
  }
  const norm = (durum) => (NORMAL.has(durum) ? durum : durumNormalize(durum));
  /** Hiçbir şey girilmemiş durum kaydedilmez (her açılan belgeye boş kayıt yazılmasın). */
  const durumBosMu = (d) => !d.satirlar.length && !d.konuAlan.trim() && !d.elleBirim.trim()
    && d.yontem === 'medyan' && d.yuvarlama === VARSAYILAN_YUVARLAMA && d.rapor === undefined;
  /** "Word raporuna ekle": kullanıcı seçmediyse satır varken açıktır. */
  const raporAcikMi = (d) => (typeof d.rapor === 'boolean' ? d.rapor : d.satirlar.length > 0);

  const birimHesap = (alan, fiyat) => (alan > 0 && fiyat > 0 ? fiyat / alan : null);
  /** Düzeltilmiş birim değer: birim × (1 + toplam düzeltme / 100). */
  const duzeltilmisBirim = (birim, toplamYuzde) =>
    (Number.isFinite(birim) && Number.isFinite(toplamYuzde) ? birim * (1 + toplamYuzde / 100) : null);

  /**
   * Bir emsal satırının hesabı. Boş yüzde 0 sayılır. hatalar: okunamayan ya da anlamsız
   * (sıfır/eksi alan-fiyat, birim değeri eksiye düşüren toplam) alanların adları.
   * gecerli: düzeltilmiş birim değeri olan ve özete giren satır.
   */
  function satirHesap(s) {
    const hatalar = [];
    const alan = sayiCoz(s.alan);
    const fiyat = sayiCoz(s.fiyat);
    if (Number.isNaN(alan) || (alan != null && alan <= 0)) hatalar.push('alan');
    if (Number.isNaN(fiyat) || (fiyat != null && fiyat <= 0)) hatalar.push('fiyat');
    const yuzdeler = {};
    let toplam = 0;
    for (const f of FAKTORLER) {
      const y = sayiCoz(s[f.k]);
      if (Number.isNaN(y)) { hatalar.push(f.k); yuzdeler[f.k] = NaN; toplam = NaN; continue; }
      yuzdeler[f.k] = y == null ? 0 : y;
      toplam += yuzdeler[f.k];
    }
    const birim = birimHesap(alan, fiyat);
    let duzeltilmis = birim != null ? duzeltilmisBirim(birim, toplam) : null;
    if (duzeltilmis != null && !(duzeltilmis > 0)) { hatalar.push('toplam'); duzeltilmis = null; }
    return {
      alan: Number.isFinite(alan) ? alan : null,
      fiyat: Number.isFinite(fiyat) ? fiyat : null,
      birim, yuzdeler, toplam, duzeltilmis,
      gecerli: duzeltilmis != null,
      dolu: satirDoluMu(s),
      hatalar,
    };
  }

  const ortalama = (d) => (d.length ? d.reduce((a, b) => a + b, 0) / d.length : null);
  function medyan(d) {
    if (!d.length) return null;
    const s = [...d].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  /** Örneklem standart sapması (n−1): emsaller piyasanın bir örneğidir. */
  function standartSapma(d) {
    if (d.length < 2) return null;
    const o = ortalama(d);
    return Math.sqrt(d.reduce((a, x) => a + (x - o) ** 2, 0) / (d.length - 1));
  }
  function degisimKatsayisi(d) {
    const o = ortalama(d);
    const ss = standartSapma(d);
    return ss == null || !o ? null : (ss / Math.abs(o)) * 100;
  }
  /** En yakın adıma yuvarlar (yarım yukarı): 5.103.175 → 5.103.000 (1.000). */
  function yuvarla(n, adim) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    if (!(adim > 0)) return n;
    return Math.round(n / adim) * adim;
  }
  /** Tutarı kuruşa yuvarlar; kayan nokta kırıntısı (1.001.000,0000000001) tam liraya oturur. */
  const kurusaYuvarla = (n) => Math.round(n * 100) / 100;
  /** Tek sayılık girdi (konu alanı, elle birim) okunamıyor ya da sıfır/eksi mi; boş hata değildir. */
  const tekGirdiHatali = (n) => Number.isNaN(n) || (n != null && n <= 0);

  /**
   * Tüm özet: satır hesapları, istatistik, önerilen birim ve tahmini değer.
   * Önerilen birim medyan/ortalamadan geliyorsa tam liraya yuvarlanır; ekranda ve raporda
   * yazılan çarpım (birim × alan) böylece kendi içinde tutarlı olur. Elle girilen birim olduğu
   * gibi (kuruşuyla) kullanılır. Hesaplanan değer kuruşa yuvarlanır ve ekranda/raporda kuruşuyla
   * yazılır; "yuvarlandı" kararı da bu yazılan değerle verilir. Yuvarlama (100/1.000/10.000)
   * tahmini değere uygulanır.
   */
  function ozetHesap(durum) {
    const d = norm(durum);
    const hesaplar = d.satirlar.map(satirHesap);
    const gecerliler = hesaplar.filter((h) => h.gecerli);
    const degerler = gecerliler.map((h) => h.duzeltilmis);
    const ort = ortalama(degerler);
    const med = medyan(degerler);
    const dk = degisimKatsayisi(degerler);
    const ka = sayiCoz(d.konuAlan);
    const konuAlan = ka > 0 ? ka : null;
    const elle = sayiCoz(d.elleBirim);
    let onerilenBirim = null;
    if (d.yontem === 'elle') onerilenBirim = elle > 0 ? elle : null;
    else if (d.yontem === 'ortalama') onerilenBirim = ort != null ? Math.round(ort) : null;
    else onerilenBirim = med != null ? Math.round(med) : null;
    const hamDeger = onerilenBirim != null && konuAlan != null ? kurusaYuvarla(onerilenBirim * konuAlan) : null;
    const tahminiDeger = hamDeger != null ? yuvarla(hamDeger, d.yuvarlama) : null;
    return {
      hesaplar,
      sayi: degerler.length,
      doluSayi: hesaplar.filter((h) => h.dolu).length,
      ortalama: ort,
      medyan: med,
      enDusuk: degerler.length ? Math.min(...degerler) : null,
      enYuksek: degerler.length ? Math.max(...degerler) : null,
      dk,
      dkYuksek: dk != null && dk > DK_ESIK,
      yontem: d.yontem,
      onerilenBirim,
      konuAlan,
      konuAlanHatali: tekGirdiHatali(ka),
      // Yöntem ne olursa olsun kutudaki yazı okunamıyorsa işaretlenir (konu alanıyla aynı davranış)
      elleHatali: tekGirdiHatali(elle),
      hamDeger,
      tahminiDeger,
      yuvarlama: d.yuvarlama,
      yazi: tahminiDeger != null ? tutarYazi(tahminiDeger) : '',
      kullanilanFaktorler: FAKTORLER.filter((f) => gecerliler.some((h) => h.yuzdeler[f.k])),
    };
  }

  /** "a, b ve c" */
  function listeMetni(p) {
    return p.length > 1 ? p.slice(0, -1).join(', ') + ' ve ' + p[p.length - 1] : (p[0] || '');
  }
  /** Rapora yapıştırılabilir değer paragrafı; geçerli emsal yoksa boş. */
  function degerParagrafi(o) {
    if (!o || !o.sayi) return '';
    const B = birimBicim;
    // Pazarlık payı bir "fark" değil indirimdir: "pazarlık payı ile konum ve büyüklük farkları için"
    const farklar = o.kullanilanFaktorler.filter((f) => f.k !== 'pazarlik').map((f) => f.metin);
    const farkMetni = farklar.length ? `${listeMetni(farklar)} ${farklar.length > 1 ? 'farkları' : 'farkı'}` : '';
    const pazarlik = o.kullanilanFaktorler.some((f) => f.k === 'pazarlik');
    const kapsam = pazarlik ? (farkMetni ? `pazarlık payı ile ${farkMetni}` : 'pazarlık payı') : farkMetni;
    const nitel = kapsam ? `${kapsam} için düzeltilmiş birim değer` : 'birim değer';
    const c = [];
    if (o.sayi === 1) {
      c.push(`Konu taşınmaza benzer nitelikte 1 adet emsal incelenmiştir. Emsalin ${nitel}i ${B(o.ortalama)} olarak hesaplanmıştır.`);
    } else {
      c.push(`Konu taşınmaza benzer nitelikte ${o.sayi} adet emsal incelenmiştir. Emsallerin ${nitel}leri `
        + `${B(o.enDusuk)} ile ${B(o.enYuksek)} arasında değişmekte olup ortalaması ${B(o.ortalama)}, `
        + `medyanı ${B(o.medyan)} olarak hesaplanmıştır`
        + (o.dk != null ? ` (değişim katsayısı ${yuzdeMetin(o.dk)}).` : '.'));
    }
    if (o.onerilenBirim != null) {
      let dayanak = 'emsallerin medyanı esas alınarak';
      if (o.yontem === 'elle') dayanak = 'emsaller ve taşınmazın özellikleri birlikte değerlendirilerek';
      else if (o.sayi === 1) dayanak = 'emsal değeri esas alınarak';
      else if (o.yontem === 'ortalama') dayanak = 'emsallerin ortalaması esas alınarak';
      c.push(`Konu taşınmaz için ${dayanak} birim değer ${paraBirimBicim(o.onerilenBirim)} olarak kabul edilmiştir.`);
    }
    if (o.tahminiDeger != null) {
      // Yazı yalnız 10^15 TL ve üstünde boştur; o zaman boş parantez yazılmaz
      const deger = tlBicim(o.tahminiDeger) + (o.yazi ? ` (${o.yazi})` : '');
      if (o.hamDeger !== o.tahminiDeger) {
        c.push(`Buna göre ${alanBicim(o.konuAlan)} alan için hesaplanan ${paraBicim(o.hamDeger)} değer `
          + `${sayiBicim(o.yuvarlama)} TL’ye yuvarlanmış; konu taşınmazın tahmini değeri ${deger} olarak bulunmuştur.`);
      } else {
        c.push(`Buna göre ${alanBicim(o.konuAlan)} alan üzerinden konu taşınmazın tahmini değeri ${deger} olarak hesaplanmıştır.`);
      }
    }
    return c.join(' ');
  }

  /**
   * Tek sayılık girdinin (konu alanı, elle birim) sorununu kullanıcıya söyler; sorun yoksa ''.
   * Okunamayan, sınırı aşan ve sıfır/eksi değer ayrı anlatılır: kutuya bir şey yazmış kişiye
   * "girin" denmez.
   */
  function girdiSorunu(ad, ham, ornek) {
    const n = sayiCozSinirsiz(ham);
    if (n == null || (n > 0 && n < SAYI_SINIRI)) return '';
    if (Number.isNaN(n)) return `${ad} okunamadı; ${ornek} gibi bir sayı yazın.`;
    if (n >= SAYI_SINIRI) return `${ad} çok büyük; yazılan sayıyı denetleyin.`;
    return `${ad} sıfırdan büyük olmalı.`;
  }

  /** Ekranda gösterilen özet metinleri (ilk çizim ve canlı güncelleme aynı kaynaktan). */
  function ozetMetinleri(d, o) {
    const B = (n) => (n == null ? '—' : birimBicim(n));
    const disarida = o.doluSayi - o.sayi;
    let yazi = o.yazi;
    if (o.tahminiDeger == null) {
      if (o.konuAlanHatali) yazi = girdiSorunu('Konu taşınmaz alanı', d.konuAlan, '120,50');
      else if (o.yontem === 'elle' && o.elleHatali) yazi = girdiSorunu('Elle birim değer', d.elleBirim, '42.500');
      else if (!o.sayi && o.yontem !== 'elle') yazi = 'Geçerli emsal yok: alanı ve fiyatı girilmiş en az bir satır gerekir.';
      else if (o.onerilenBirim == null) yazi = 'Elle birim değeri (TL/m²) girin.';
      else yazi = 'Tahmini değer için konu taşınmaz alanını girin.';
    } else if (!yazi) {
      yazi = 'Tutar yazıyla verilemeyecek kadar büyük (1 katrilyon TL ve üstü); konu alanını ve birim değeri denetleyin.';
    }
    let hesap = '';
    if (o.hamDeger != null) {
      // Kuruşlu yazılır: 10.007 × 85,7 = 857.599,90 → 857.600 "yuvarlandı" kendi içinde tutarlı okunur
      hesap = `${paraBirimBicim(o.onerilenBirim)} × ${alanBicim(o.konuAlan)} = ${paraBicim(o.hamDeger)}`;
      if (o.hamDeger !== o.tahminiDeger) hesap += ` → ${sayiBicim(o.yuvarlama)} TL’ye yuvarlandı`;
    }
    return {
      sayi: String(o.sayi),
      sayiNot: disarida > 0 ? `${disarida} satır eksik ya da hatalı; hesaba katılmadı` : '',
      ortalama: B(o.ortalama),
      medyan: B(o.medyan),
      enDusuk: B(o.enDusuk),
      enYuksek: B(o.enYuksek),
      dk: o.dk == null ? '—' : yuzdeMetin(o.dk),
      medyanKisa: o.medyan == null ? '' : sayiBicim(o.medyan, 0),
      ortalamaKisa: o.ortalama == null ? '' : sayiBicim(o.ortalama, 0),
      tahmini: o.tahminiDeger == null ? '—' : tlBicim(o.tahminiDeger),
      yazi,
      hesap,
      uyari: o.dkYuksek,
      uyariMetin: o.dk == null ? '' : `Değişim katsayısı ${yuzdeMetin(o.dk)} (eşik %${DK_ESIK}). Aykırı emsalleri ve düzeltme oranlarını gözden geçirin; medyan aykırı değerlerden ortalamaya göre daha az etkilenir.`,
      paragraf: degerParagrafi(o),
    };
  }

  // ===========================================================================
  // 6. Sıralama ve Excel'den yapıştırma
  // ===========================================================================
  const SIRALAMA_ADI = Object.assign({}, SUTUN_ADI);
  /** Satırları bir sütuna göre sıralar (yeni dizi). Boş/okunamayan değerler her iki yönde de sona gider. */
  function siralaSatirlar(satirlar, anahtar, yon) {
    const carpan = yon === 'azalan' ? -1 : 1;
    const deger = (s) => {
      switch (anahtar) {
        case 'alan': case 'fiyat': case 'yas': case 'kat': {
          const n = sayiCoz(s[anahtar]);
          if (Number.isFinite(n)) return n;
          return tekBosluk(s[anahtar]) || null;
        }
        case 'birim': return satirHesap(s).birim;
        case 'toplam': { const t = satirHesap(s).toplam; return Number.isFinite(t) ? t : null; }
        case 'duzeltilmis': return satirHesap(s).duzeltilmis;
        case 'tarih': return tarihAnahtar(s.tarih) ?? (tekBosluk(s.tarih) || null);
        default: return tekBosluk(s[anahtar]) || null;
      }
    };
    const liste = dizi(satirlar).map((s, i) => ({ s, i, v: deger(s) }));
    liste.sort((a, b) => {
      const ab = a.v == null || Number.isNaN(a.v);
      const bb = b.v == null || Number.isNaN(b.v);
      if (ab || bb) return ab === bb ? a.i - b.i : (ab ? 1 : -1);
      const an = typeof a.v === 'number';
      const bn = typeof b.v === 'number';
      let r;
      if (an && bn) r = a.v - b.v;
      else if (an !== bn) r = an ? -1 : 1;   // sayılar metinlerden önce
      else r = String(a.v).localeCompare(String(b.v), 'tr', { numeric: true, sensitivity: 'base' });
      return r * carpan || a.i - b.i;
    });
    return liste.map((x) => x.s);
  }

  /**
   * Excel'in panoya koyduğu sekmeli metni tabloya çevirir. Excel, içinde satır sonu/sekme/
   * tırnak olan hücreyi tırnaklar ("a""b") — bu çözülür. Sekme yoksa, ilk dolu satırda ve dolu
   * satırların en az üçte ikisinde ';' varsa Türkçe CSV sayılır: tek sütunluk bir adres
   * listesindeki rastgele ';' sütun açmaz, kendi CSV'mizin tek hücreli "Özet" satırı da bozmaz.
   * Satırlar konumunu korur (boş satırlar dahil); yalnızca sondaki boş satırlar atılır.
   */
  function tabloMetniCoz(metin) {
    const t = String(metin == null ? '' : metin).replace(/\r\n?/g, '\n');
    const doluSatirlar = t.split('\n').filter((x) => x.trim());
    const noktaliVirgullu = doluSatirlar.filter((x) => x.includes(';')).length;
    const ayirici = t.includes('\t') ? '\t'
      : (doluSatirlar.length && doluSatirlar[0].includes(';') && noktaliVirgullu * 3 >= doluSatirlar.length * 2 ? ';' : '\t');
    const satirlar = [];
    let satir = [];
    let hucre = '';
    let tirnak = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (tirnak) {
        if (c === '"') {
          if (t[i + 1] === '"') { hucre += '"'; i++; } else tirnak = false;
        } else hucre += c;
      } else if (c === '"' && hucre === '') tirnak = true;
      else if (c === ayirici) { satir.push(hucre); hucre = ''; }
      else if (c === '\n') { satir.push(hucre); satirlar.push(satir); satir = []; hucre = ''; }
      else hucre += c;
    }
    satir.push(hucre);
    satirlar.push(satir);
    const sonuc = satirlar.map((r) => r.map((h) => h.trim()));
    while (sonuc.length && sonuc[sonuc.length - 1].every((h) => h === '')) sonuc.pop();
    return sonuc;
  }

  /**
   * Başlık hücresini sözcüklerine ve birimlerine ayırır; birimler anlamı belirler:
   *   "Brüt Alan (m²)" → { k: 'brut alan', m2 }    "m² (Net)" → { k: 'net', m2 }
   *   "Satış Fiyatı (TL)" → { k: 'satis fiyati', tl }    "Birim (TL/m²)" → { k: 'birim', tlm2 }
   *   "Konum (%)" → { k: 'konum', yuzde }    "m²" → { k: '', m2 }  (tek başına birim: alan)
   * Eski tek parça anahtar ("brutm", "istenenfiyattl") bu yüzden tam eşleşmede kaçıyordu.
   */
  function baslikParcala(h) {
    const t = String(h == null ? '' : h).toLocaleLowerCase('tr')
      .replace(/[çğıöşüâîû]/g, (c) => HARF[c]).replace(/²/g, '2').replace(/₺/g, ' tl ');
    const b = { k: '', m2: false, tl: false, yuzde: t.includes('%'), tlm2: /\b(tl|try)\s*\/\s*m2?\b/.test(t) };
    const sozcukler = [];
    for (const s of t.split(/[^a-z0-9]+/)) {
      if (!s) continue;
      if (s === 'm2' || s === 'm') b.m2 = true;
      else if (s === 'tl' || s === 'try') b.tl = true;
      else if (s === 'yuzde') b.yuzde = true;
      else sozcukler.push(s);
    }
    b.k = sozcukler.join(' ');
    return b;
  }

  /** "Konum" tek başına: hem adres sütunu hem düzeltme kalemi olabilir (bkz. baslikCoz). */
  const KONUM_BELIRSIZ = 'konum?';
  /**
   * Başlık kuralları; ilk uyan kazanır, bu yüzden sıra önemlidir: "Satış Tarihi" fiyat değil
   * tarihtir, "m² Fiyatı" alan değil birim fiyattır, "Kat Sayısı" kat değildir (hiçbirine uymaz).
   * re: sözcüklere (k), ek: birimlere bakar. alan null → tanınır ama alınmaz: sıra numarası ve
   * tabloda yeniden hesaplanan birim/toplam/düzeltilmiş değerler.
   */
  const BASLIK_KURALLARI = [
    { re: /^(no|sira|sira no|s no|emsal no)$/, alan: null },
    { re: /\b(birim|duzeltilmis)\b|^(toplam|duzeltme|toplam duzeltme)$/, alan: null },
    { ek: (b) => b.tlm2, alan: null },
    { re: /\b(fiyat\w*|deger|degeri|bedel\w*)\b/, ek: (b) => b.m2, alan: null },
    { re: /\btarih/, alan: 'tarih' },
    { re: /\bkayna(k|g)/, alan: 'kaynak' },
    { re: /\bpazarlik/, alan: 'pazarlik' },
    { re: /^(not|notlar|notu|aciklama\w*|iletisim\w*|telefon\w*|tel|link\w*|baglanti\w*|url|web|ilan no|ilan numarasi|ilan linki)$/, alan: 'not' },
    { re: /^(kat ve cephe|kat cephe|cephe)( duzeltmesi)?$/, alan: 'katCephe' },
    { re: /^(yas ve durum|yas durum|durum|bakim)( duzeltmesi)?$/, alan: 'yasDurum' },
    { re: /^konum duzeltmesi$/, alan: 'konum' },
    { re: /^konum$/, ek: (b) => b.yuzde, alan: 'konum' },
    { re: /^buyukluk( duzeltmesi)?$/, ek: (b) => !b.m2, alan: 'buyukluk' },
    { re: /^diger( duzeltme\w*)?$/, alan: 'diger' },
    { re: /\b(fiyat\w*|bedel\w*|tutar\w*|deger|degeri)\b/, alan: 'fiyat' },
    { re: /^$/, ek: (b) => b.tl && !b.m2, alan: 'fiyat' },
    { re: /\b(alan\w*|metrekare|metraj\w*|yuzolcum\w*|brut|net|buyukluk|buyuklug\w*)\b/, alan: 'alan' },
    { re: /^$/, ek: (b) => b.m2, alan: 'alan' },
    { re: /^konum$/, alan: KONUM_BELIRSIZ },
    { re: /\b(adres\w*|konum\w*|lokasyon\w*|mahalle\w*|mevki\w*|semt|cadde\w*|sokak\w*|ilce\w*|yer|emsal)\b/, alan: 'adres' },
    { re: /^(nitel(ik|ig)\w*|tur|turu|tip|tipi|cins|cinsi|emlak tipi|emlak turu|tasinmaz turu|tasinmaz cinsi|yapi turu)$/, alan: 'nitelik' },
    { re: /^(kat|kati|kat no|bulundugu kat)$/, alan: 'kat' },
    { re: /^(yas|yasi|bina yasi|yapi yasi)( yil)?$/, alan: 'yas' },
  ];
  /** Birden çok sütunu olabilen alanlar birleştirilir ("İl / İlçe" + "Mahalle" + "Adres"); diğerlerinde ilk sütun alınır. */
  const BIRLESTIR = { adres: ', ', not: ' · ' };
  /** Kendi sütun adlarımız (katlanmış): "Adres / Konum", "Alan (m²)", "Pazarlık (%)", "Adres", "Alan"… */
  const KANONIK_ADLAR = new Set(ALANLAR.flatMap((a) => [katla(SUTUN_ADI[a]), katla(SUTUN_ADI[a].replace(/\s*\(.*\)$/, ''))])
    .concat(FAKTORLER.map((f) => katla(f.ad)), ['adres', 'konum']));

  /** Başlık hücresi → alan adı | null (tanındı, alınmaz) | undefined (tanınmadı). */
  function baslikAlani(h) {
    if (/^\s*[#№]\s*$/.test(String(h))) return null;   // sıra numarası
    const b = baslikParcala(h);
    // Rakamlı sözcük ("Net 120", "4 milyon") başlık değil veridir
    if (!b.k && !b.m2 && !b.tl && !b.tlm2) return undefined;
    if (/\d/.test(b.k)) return undefined;
    const kural = BASLIK_KURALLARI.find((r) => (!r.re || r.re.test(b.k)) && (!r.ek || r.ek(b)));
    return kural ? kural.alan : undefined;
  }
  /** Sütundaki dolu değerlerin en az yarısı sayı mı; değer yoksa null. */
  function sutunSayisalMi(govde, j) {
    const d = govde.map((r) => r[j]).filter((x) => x != null && x !== '');
    if (!d.length) return null;
    return d.filter((x) => Number.isFinite(sayiCoz(x))).length * 2 >= d.length;
  }

  /**
   * İlk satır başlık mı; başlıksa sütun → alan eşlemesi. Başlık sayılır:
   *   (a) en az iki sütun adı tanınmış ve dolu hücrelerin %60'ı tanınmışsa, ya da
   *   (b) en az bir ad tanınmış ve satır başlığa BENZİYORSA: altındaki değerleri sayı olan bir
   *       sütunda ilk satır metin, hiçbir sayı sütununda da sayı değil.
   * Başlığa benzeyip kullanılabilir hiçbir sütun adı tanınmayan ilk satır veri SAYILMAZ
   * (taninmadi) — yoksa başlık bir emsal satırı olarak eklenir, sütunlar kayardı.
   * Dönüş: null (başlık yok) | { eslesme, alinmayan: [{ ad, neden: 'taninmadi'|'yineleme' }], taninmadi }
   */
  function baslikCoz(ilk, govde) {
    const doluSayi = ilk.filter((h) => h !== '').length;
    if (!doluSayi) return null;
    let metinKaniti = 0;
    let sayiVar = false;
    ilk.forEach((h, j) => {
      if (h === '' || !sutunSayisalMi(govde, j)) return;
      if (Number.isFinite(sayiCoz(h))) sayiVar = true; else metinKaniti++;
    });
    const benziyor = metinKaniti > 0 && !sayiVar;
    const ham = ilk.map((h) => (h === '' ? undefined : baslikAlani(h)));
    const taninan = ham.filter((a) => a !== undefined).length;
    // Tek sütunluk yapıştırmada ilk hücre tam bir sütun adıysa ("Adres", "Alan (m²)") başlıktır
    const tekAd = doluSayi === 1 && govde.length > 0 && ham.some((a) => a) && KANONIK_ADLAR.has(katla(ilk.find((h) => h !== '')));
    if (!((taninan >= 2 && taninan / doluSayi >= 0.6) || (benziyor && taninan >= 1) || tekAd)) {
      return benziyor ? { eslesme: [], alinmayan: [], taninmadi: true } : null;
    }
    // "Konum": altındaki değerler sayıysa konum düzeltmesi (düzeltme bloğu başlığıyla
    // yapıştırılabilir), metinse adres (başka adres sütunu varsa ona eklenir); değer yoksa
    // adres sütunu olmayan tabloda adres sayılır
    let adresVar = ham.includes('adres');
    const gorulen = new Set();
    const alinmayan = [];
    const eslesme = ham.map((a, j) => {
      if (a === KONUM_BELIRSIZ) {
        const sayisal = sutunSayisalMi(govde, j);
        a = sayisal === true || (sayisal === null && adresVar) ? 'konum' : 'adres';
        if (a === 'adres') adresVar = true;
      }
      if (a === undefined) { if (ilk[j] !== '') alinmayan.push({ ad: ilk[j], neden: 'taninmadi' }); return null; }
      if (a === null) return null;
      if (gorulen.has(a) && !BIRLESTIR[a]) { alinmayan.push({ ad: ilk[j], neden: 'yineleme' }); return null; }
      gorulen.add(a);
      return a;
    });
    return { eslesme, alinmayan, taninmadi: !gorulen.size };
  }
  /** Kopyalanan aralığın ilk sütunu sıra numarasıysa (1, 2, 3…) atılır. */
  function siraNoSutunuMu(tablo) {
    if (tablo.length < 2 || tablo.some((r) => r.length < 2)) return false;
    const ilk = tablo.map((r) => (/^\d{1,4}[.)]?$/.test(r[0]) ? parseInt(r[0], 10) : NaN));
    return ilk.every((n, i) => n === ilk[0] + i);
  }

  /**
   * Yapıştırılan metni emsal kayıtlarına çevirir.
   *   baslangic: başlıksız veride ilk sütunun alanı (hücreye yapıştırmada o hücrenin alanı)
   *   konumKoru: true → boş satırlar yerinde kalır (hücreye yapıştırma), false → atılır (toplu ekleme)
   * Dönüş: { kayitlar: [{ alan: değer }], baslik, taninmadi, alinmayan: [{ ad, neden }], fazlaSutun }
   *   taninmadi: ilk satır başlığa benziyor ama sütunları eşlenemedi — hiçbir kayıt dönmez
   *   alinmayan / fazlaSutun: alınmayan sütunlar; yapistirmaNotu ile kullanıcıya söylenir
   */
  function yapistirmaCoz(metin, baslangic = 'adres', konumKoru = false) {
    let tablo = tabloMetniCoz(metin);
    // Kendi CSV çıktımızın "Özet" bölümü veri değildir
    const ozetI = tablo.findIndex((r) => katla(r[0]) === 'ozet');
    if (ozetI >= 0) tablo = tablo.slice(0, ozetI);
    while (tablo.length && tablo[tablo.length - 1].every((h) => h === '')) tablo.pop();
    const sonuc = { kayitlar: [], baslik: false, taninmadi: false, alinmayan: [], fazlaSutun: 0 };
    if (!tablo.length) return sonuc;
    const b = baslikCoz(tablo[0], tablo.slice(1));
    let eslesme;
    if (b) {
      sonuc.baslik = true;
      sonuc.alinmayan = b.alinmayan;
      if (b.taninmadi) { sonuc.taninmadi = true; return sonuc; }
      eslesme = b.eslesme;
      tablo = tablo.slice(1);
    } else {
      if (baslangic === 'adres' && siraNoSutunuMu(tablo)) tablo = tablo.map((r) => r.slice(1));
      eslesme = ALANLAR.slice(Math.max(0, ALANLAR.indexOf(baslangic)));
      // Sütun sırasının sağına taşan dolu sütunlar alınmaz; sessiz kalmasın diye sayılır
      const genislik = tablo.reduce((en, r) => {
        let son = r.length;
        while (son > 0 && r[son - 1] === '') son--;
        return Math.max(en, son);
      }, 0);
      sonuc.fazlaSutun = Math.max(0, genislik - eslesme.length);
    }
    for (const r of tablo) {
      const k = {};
      const parcalar = {};
      r.forEach((h, j) => {
        const a = eslesme[j];
        if (!a) return;
        const v = alanDegeriNormalize(a, h);
        if (BIRLESTIR[a]) { parcalar[a] = parcalar[a] || []; if (v) parcalar[a].push(v); } else k[a] = v;
      });
      for (const [a, p] of Object.entries(parcalar)) k[a] = kisalt(p.join(BIRLESTIR[a]), uzunluk(a));
      const bos = !Object.values(k).some((v) => v !== '');
      if (bos && !konumKoru) continue;
      sonuc.kayitlar.push(k);
    }
    return sonuc;
  }

  /** Yapıştırmada alınmayan sütunları ve tanınmayan başlığı anlatan cümleler; yoksa ''. */
  function yapistirmaNotu(r) {
    if (!r) return '';
    if (r.taninmadi) {
      return 'İlk satır sütun başlığına benziyor ama sütun adları tanınmadı; satır eklenmedi. '
        + `Başlıkları şu adlarla yazın ya da başlık satırını silip sütunları bu sırayla yapıştırın: ${BILGI_ALANLARI.map((a) => SUTUN_ADI[a]).join(', ')}.`;
    }
    const adlar = (liste) => {
      const a = liste.map((x) => `“${kisalt(tekBosluk(x.ad), 40)}”`);
      return a.length > 5 ? `${a.slice(0, 5).join(', ')} ve ${a.length - 5} sütun daha` : a.join(', ');
    };
    const taninmayan = dizi(r.alinmayan).filter((x) => x.neden === 'taninmadi');
    const yinelenen = dizi(r.alinmayan).filter((x) => x.neden === 'yineleme');
    const p = [];
    if (taninmayan.length) p.push(`Adı tanınmayan ${taninmayan.length > 1 ? 'sütunlar' : 'sütun'} alınmadı: ${adlar(taninmayan)}.`);
    if (yinelenen.length) p.push(`Aynı bilgiyi taşıyan ikinci ${yinelenen.length > 1 ? 'sütunlar' : 'sütun'} alınmadı (ilki kullanıldı): ${adlar(yinelenen)}.`);
    if (r.fazlaSutun) p.push(`Sütun sırasının dışında kalan ${r.fazlaSutun} sütun alınmadı.`);
    return p.join(' ');
  }

  /**
   * Hücreye yapıştırma: blok, hücrenin satırından başlayıp aşağı doğru yazılır; tablo bitince
   * yeni satır açılır (en çok EN_COK_SATIR). Var olan satırların yalnızca bloktaki alanları değişir.
   */
  function hucreyeYapistir(satirlar, satirIndeks, alan, metin) {
    const r = yapistirmaCoz(metin, alan, true);
    const yeni = dizi(satirlar).slice();
    let eklenen = 0;
    let guncellenen = 0;
    let kesildi = false;
    const bas = Math.max(0, Math.min(satirIndeks, yeni.length));
    r.kayitlar.forEach((k, j) => {
      const hedef = bas + j;
      if (hedef < yeni.length) { yeni[hedef] = Object.assign({}, yeni[hedef], k); guncellenen++; }
      else if (yeni.length < EN_COK_SATIR) { yeni.push(Object.assign(bosSatir(), k)); eklenen++; }
      else kesildi = true;
    });
    return { satirlar: yeni, eklenen, guncellenen, kesildi, baslik: r.baslik, taninmadi: r.taninmadi, not: yapistirmaNotu(r) };
  }

  // ===========================================================================
  // 7. Çıktılar: CSV, şablon verisi, Word raporu verisi
  // ===========================================================================
  /** Metin hücresi: formül enjeksiyonuna karşı =,+,-,@ ile başlayan metin kaçırılır (Excel). */
  const csvMetin = (s) => {
    const t = tekBosluk(s);
    return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
  };
  const csvHucre = (s) => `"${String(s).replace(/"/g, '""')}"`;

  /** Excel (Türkçe) için ';' ayraçlı CSV; BOM'u indiren taraf ekler. Sonunda özet bölümü vardır. */
  function csvKur(durum) {
    const d = norm(durum);
    const o = ozetHesap(d);
    const baslik = ['No', SUTUN_ADI.adres, SUTUN_ADI.nitelik, SUTUN_ADI.alan, SUTUN_ADI.fiyat, SUTUN_ADI.birim,
      SUTUN_ADI.tarih, SUTUN_ADI.kaynak, SUTUN_ADI.kat, SUTUN_ADI.yas,
      ...FAKTORLER.map((f) => SUTUN_ADI[f.k]), 'Toplam düzeltme (%)', SUTUN_ADI.duzeltilmis, SUTUN_ADI.not];
    const satirlar = [baslik];
    let no = 0;
    d.satirlar.forEach((s, i) => {
      const h = o.hesaplar[i];
      if (!h.dolu) return;
      const sayiVeyaMetin = (alan, n) => (Number.isFinite(n) ? duzSayi(n) : csvMetin(s[alan]));
      satirlar.push([
        String(++no), csvMetin(s.adres), csvMetin(s.nitelik),
        sayiVeyaMetin('alan', h.alan), sayiVeyaMetin('fiyat', h.fiyat), duzSayi(h.birim),
        csvMetin(s.tarih), csvMetin(s.kaynak),
        // Kat "-1" (bodrum) gibi sayıysa sayı olarak yazılır; metin kaçışı ona kesme işareti eklerdi
        Number.isFinite(sayiCoz(s.kat)) ? duzSayi(sayiCoz(s.kat)) : csvMetin(s.kat),
        Number.isFinite(sayiCoz(s.yas)) ? duzSayi(sayiCoz(s.yas)) : csvMetin(s.yas),
        ...FAKTORLER.map((f) => (Number.isFinite(h.yuzdeler[f.k]) ? duzSayi(h.yuzdeler[f.k]) : csvMetin(s[f.k]))),
        duzSayi(h.toplam), duzSayi(h.duzeltilmis), csvMetin(s.not),
      ]);
    });
    satirlar.push([]);
    satirlar.push(['Özet']);
    satirlar.push(['Hesaba katılan emsal', String(o.sayi)]);
    satirlar.push(['Ortalama (TL/m²)', duzSayi(o.ortalama)]);
    satirlar.push(['Medyan (TL/m²)', duzSayi(o.medyan)]);
    satirlar.push(['En düşük (TL/m²)', duzSayi(o.enDusuk)]);
    satirlar.push(['En yüksek (TL/m²)', duzSayi(o.enYuksek)]);
    satirlar.push(['Değişim katsayısı (%)', duzSayi(o.dk, 1)]);
    satirlar.push([`Önerilen birim (TL/m²) — ${YONTEM_ADI[o.yontem]}`, duzSayi(o.onerilenBirim)]);
    satirlar.push(['Konu taşınmaz alanı (m²)', duzSayi(o.konuAlan)]);
    satirlar.push(['Hesaplanan değer (TL)', duzSayi(o.hamDeger)]);
    satirlar.push([`Tahmini değer (TL) — ${sayiBicim(o.yuvarlama)} TL’ye yuvarlanmış`, duzSayi(o.tahminiDeger)]);
    satirlar.push(['Yazıyla', o.yazi]);
    return satirlar.map((r) => r.map(csvHucre).join(';')).join('\r\n');
  }

  /**
   * Kullanıcının .docx şablonuna giden veri (sözleşme 5. bölüm):
   *   { satirlar: [{ no, adres, nitelik, alan, fiyat, birimFiyat, duzeltmeYuzde, duzeltilmisBirim, tarih, kaynak }],
   *     ozet: { emsalSayisi, ortalama, medyan, enDusuk, enYuksek, onerilenBirim, konuAlan, tahminiDeger, tahminiDegerYazi } }
   * Sayılar birimiyle Türkçe biçimli metindir ("1.234.567 TL", "42.350 TL/m²", "120,5 m²", "-%5").
   * Dolu satır yoksa null.
   */
  function sablonVerisiKur(durum) {
    const p = sablonParcalari(norm(durum));
    return p ? { satirlar: p.satirlar, ozet: p.ozet } : null;
  }
  /** Şablon biçimi + Word eki için gereken ara sonuçlar (özet hesabı, dolu satırlar). */
  function sablonParcalari(d) {
    const o = ozetHesap(d);
    const dolular = d.satirlar.map((s, i) => ({ s, h: o.hesaplar[i] })).filter((x) => x.h.dolu);
    if (!dolular.length) return null;
    const satirlar = dolular.map(({ s, h }, i) => ({
      no: String(i + 1),
      adres: tekBosluk(s.adres),
      nitelik: tekBosluk(s.nitelik),
      alan: h.alan > 0 ? alanBicim(h.alan) : tekBosluk(s.alan),
      // Girilen tutar kuruşuyla korunur: "1.250.000,50 TL" ("1.250.001 TL" değil)
      fiyat: h.fiyat > 0 ? paraBicim(h.fiyat) : tekBosluk(s.fiyat),
      birimFiyat: birimBicim(h.birim),
      duzeltmeYuzde: h.birim != null ? yuzdeBicim(h.toplam) : '',
      duzeltilmisBirim: birimBicim(h.duzeltilmis),
      tarih: tekBosluk(s.tarih),
      kaynak: tekBosluk(s.kaynak),
    }));
    const ozet = {
      emsalSayisi: String(o.sayi),
      ortalama: birimBicim(o.ortalama),
      medyan: birimBicim(o.medyan),
      enDusuk: birimBicim(o.enDusuk),
      enYuksek: birimBicim(o.enYuksek),
      onerilenBirim: paraBirimBicim(o.onerilenBirim),
      konuAlan: alanBicim(o.konuAlan),
      tahminiDeger: tlBicim(o.tahminiDeger),
      tahminiDegerYazi: o.yazi,
    };
    return { satirlar, ozet, o, dolular };
  }
  /** Kullanıcının şablonuna giden veri: "Word raporuna ekle" kapalıysa ya da dolu satır yoksa null. */
  function sablonIcin(durum) {
    const d = norm(durum);
    return raporAcikMi(d) ? sablonVerisiKur(d) : null;
  }
  /**
   * Word raporu verisi (src/rapor-ekleri/emsal.js): şablon biçimine ek olarak satır başına kat,
   * yaş, not ve düzeltme kalemleri; özet için dağılım, yöntem, yuvarlama, hesaplanan değer ve
   * hazır değer paragrafı. Anahtar kapalıysa ya da dolu satır yoksa null.
   */
  function raporVerisiKur(durum) {
    const d = norm(durum);
    if (!raporAcikMi(d)) return null;
    const v = sablonParcalari(d);
    if (!v) return null;
    const o = v.o;
    const satirlar = v.satirlar.map((x, i) => {
      const { s, h } = v.dolular[i];
      const duzeltmeler = {};
      for (const f of FAKTORLER) {
        const y = h.yuzdeler[f.k];
        duzeltmeler[f.k] = Number.isFinite(y) ? (y ? yuzdeBicim(y) : '') : tekBosluk(s[f.k]);
      }
      return Object.assign({}, x, { kat: tekBosluk(s.kat), yas: tekBosluk(s.yas), not: tekBosluk(s.not), duzeltmeler });
    });
    const ozet = Object.assign({}, v.ozet, {
      degisimKatsayisi: o.dk == null ? '' : yuzdeMetin(o.dk),
      yontem: o.yontem,
      yontemAdi: YONTEM_ADI[o.yontem],
      yuvarlama: sayiBicim(o.yuvarlama) + ' TL',
      hesaplananDeger: paraBicim(o.hamDeger),
      kullanilanFaktorler: o.kullanilanFaktorler.map((f) => f.k),
    });
    return { satirlar, ozet, paragraf: degerParagrafi(o) };
  }

  // ===========================================================================
  // 8. Görünüm HTML'i (saf: esc/ic dışarıdan gelir)
  // ===========================================================================
  const kimlikOnek = (item) => 'emsal-' + String((item && item.id) || 'x').replace(/[^A-Za-z0-9_-]/g, '');

  /** Tapu kaydından konu alanı önerileri: bağımsız bölüm brüt/net; ana taşınmazda parsel yüzölçümü. */
  function alanOnerileri(item) {
    const t = (item && item.veri && nesneMi(item.veri.tapuKayit)) ? item.veri.tapuKayit : {};
    const out = [];
    const ekle = (ad, ham) => { const n = sayiCoz(ham); if (n > 0) out.push({ ad, deger: n }); };
    ekle('Brüt', t.bbBrut);
    ekle('Net', t.bbNet);
    // Kat mülkiyetinde AT yüzölçümü bütün parselindir; yalnız ana taşınmazda (arsa/tarla) önerilir
    if (!out.length && /ana/i.test(String(t.zeminTipi || ''))) ekle('Parsel (AT)', t.atYuzolcum);
    return out;
  }
  const NITELIKLER = ['Daire', 'Dubleks daire', 'Dükkan', 'Ofis', 'Depo', 'Villa', 'Müstakil ev', 'Arsa', 'Tarla', 'Bahçe'];
  const aynaMetni = (s) => tekBosluk(s.adres) || tekBosluk(s.nitelik) || '—';

  function gorunumHtml(durum, item, y, ui) {
    const { esc, ic } = y;
    const u = ui || {};
    const d = norm(durum);
    const o = ozetHesap(d);
    const m = ozetMetinleri(d, o);
    const kid = kimlikOnek(item);
    const satirVar = d.satirlar.length > 0;
    const oneriler = alanOnerileri(item);
    const konuYerTutucu = oneriler.length ? 'ör. ' + sayiBicim(oneriler[0].deger, 2) : 'ör. 120,50';
    const tablolar = satirVar ? tablolarHtml(d, o, kid, y, u) + sonucHtml(d, o, m, kid, y) : bosHtml(y);
    const tapuNitelik = basHarfBuyuk(item && item.veri && item.veri.tapuKayit && item.veri.tapuKayit.bbNitelik);
    const nitelikler = [...new Set([tapuNitelik, ...NITELIKLER].filter(Boolean))];

    return `<div class="emsal" data-emsal>
  <p class="emsal-ipucu">Piyasa emsallerini girin; her emsalin birim değeri yüzde düzeltmelerle konu taşınmaza uyarlanır, özet ve tahmini değer kendiliğinden hesaplanır. Girdiler yalnızca bu cihazda, belgenin geçmiş kaydıyla saklanır; sunucuya yalnızca Word raporu indirilirken gider.</p>
  <div class="emsal-ust">
    <div class="emsal-konu">
      <label class="etiket" for="${kid}-konu">Konu taşınmaz alanı (m²)</label>
      <input type="text" id="${kid}-konu" class="emsal-girdi sayi" data-emsal-alan="konuAlan" inputmode="decimal" autocomplete="off" value="${esc(d.konuAlan)}" placeholder="${esc(konuYerTutucu)}"${o.konuAlanHatali ? ' aria-invalid="true"' : ''} aria-describedby="${kid}-konu-ipucu">
      <span class="emsal-oneri" id="${kid}-konu-ipucu">${oneriler.length
    ? 'Tapu kaydından: ' + oneriler.map((x) => `<button type="button" class="emsal-cip" data-emsal-oneri="${x.deger}" aria-label="Konu alanı olarak ${esc(x.ad)} ${esc(sayiBicim(x.deger, 2))} m² kullan">${esc(x.ad)} <span class="veri">${esc(sayiBicim(x.deger, 2))} m²</span></button>`).join(' ')
    : 'Tapu kaydında bağımsız bölüm alanı yok; elle girin.'}</span>
    </div>
    ${satirVar ? `<div class="emsal-rapor">
      <label class="switch"><input type="checkbox" id="${kid}-rapor" data-emsal-alan="rapor"${raporAcikMi(d) ? ' checked' : ''}><span class="sl"></span></label>
      <label for="${kid}-rapor">${ic('word')} Word raporuna ekle</label>
    </div>` : ''}
  </div>
  <div class="emsal-arac">
    <button type="button" class="copybtn wide" data-emsal-islem="ekle">${ic('plus')} Emsal ekle</button>
    <button type="button" class="copybtn wide" data-emsal-islem="yapistir" aria-expanded="${u.yapistirAcik ? 'true' : 'false'}" aria-controls="${kid}-yapistir">${ic('clipboard')} Excel’den yapıştır</button>
    ${satirVar ? `<button type="button" class="copybtn wide" data-emsal-islem="csv">${ic('download')} CSV indir</button>` : ''}
    <span class="emsal-durum" role="status" aria-live="polite" data-emsal-durum></span>
  </div>
  <div class="emsal-yapistir" id="${kid}-yapistir"${u.yapistirAcik ? '' : ' hidden'}>
    <label class="etiket blok" for="${kid}-yapistir-metin">Excel’den kopyalanan satırlar</label>
    <textarea id="${kid}-yapistir-metin" class="emsal-yapistir-metin" rows="5" spellcheck="false" data-emsal-yapistir-metin aria-describedby="${kid}-yapistir-ipucu" placeholder="Excel’de satırları seçip kopyalayın (Ctrl+C), buraya yapıştırın (Ctrl+V)">${esc(u.yapistirMetin || '')}</textarea>
    <p class="emsal-yapistir-ipucu" id="${kid}-yapistir-ipucu">Sütun sırası: ${ALANLAR.slice(0, BILGI_ALANLARI.length).map((a) => esc(SUTUN_ADI[a])).join(' · ')}; ardından istenirse düzeltmeler (%): ${FAKTORLER.map((f) => esc(f.ad)).join(' · ')}. İlk satır başlıksa sütunlar başlık adlarından eşlenir (ör. “Brüt m²”, “Satış Fiyatı (TL)”); adı tanınmayan sütun alınmaz ve bildirilir. Bir tablo hücresine doğrudan yapıştırdığınızda da blok o hücreden başlayarak dolar.</p>
    <div class="emsal-yapistir-dugmeler">
      <button type="button" class="copybtn wide" data-emsal-islem="yapistir-ekle">${ic('plus')} Satırları ekle</button>
      <button type="button" class="copybtn wide" data-emsal-islem="yapistir-kapat">Vazgeç</button>
    </div>
  </div>
  <datalist id="${kid}-nitelikler">${nitelikler.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
  ${tablolar}
</div>`;
  }

  function bosHtml(y) {
    return `<div class="emsal-bos">${y.ic('scale')}<p>Henüz emsal girilmedi. <b>Emsal ekle</b> ile satır açın ya da Excel’de seçip kopyaladığınız satırları <b>Excel’den yapıştır</b> ile toplu ekleyin.</p></div>`;
  }

  /** Sıralanabilir sütun başlığı: düğme + aria-sort (ekran okuyucu sıralamayı duyar). */
  function siralaTh(anahtar, ad, tablo, ui, ek = '') {
    const s = ui.siralama && ui.siralama.anahtar === anahtar && ui.siralama.tablo === tablo ? ui.siralama.yon : '';
    const aria = s === 'artan' ? 'ascending' : (s === 'azalan' ? 'descending' : 'none');
    const isaret = s === 'artan' ? '↑' : (s === 'azalan' ? '↓' : '');
    return `<th scope="col"${ek} aria-sort="${aria}"><button type="button" class="emsal-sirala" data-emsal-sirala="${anahtar}" title="${ad} sütununa göre sırala">${ad}<span class="emsal-yon" aria-hidden="true">${isaret}</span></button></th>`;
  }

  function girdiHtml(s, i, alan, y, ekSinif = '', ekOz = '') {
    const sayisal = TUR[alan] === 'alan' || TUR[alan] === 'para' || TUR[alan] === 'yuzde' || TUR[alan] === 'yas';
    const etiket = FAKTORLER.some((f) => f.k === alan)
      ? `${i + 1}. emsal: ${FAKTORLER.find((f) => f.k === alan).ad} düzeltmesi (%)`
      : `${i + 1}. emsal: ${SUTUN_ADI[alan]}`;
    return `<input type="text" class="emsal-girdi${sayisal ? ' sayi' : ''}${ekSinif}" data-emsal-alan="${alan}" value="${y.esc(s[alan])}" maxlength="${uzunluk(alan)}" autocomplete="off" aria-label="${y.esc(etiket)}"${ekOz}>`;
  }

  function tablolarHtml(d, o, kid, y, ui) {
    const { esc, ic } = y;
    const bilgi = d.satirlar.map((s, i) => {
      const h = o.hesaplar[i];
      const hata = (a) => (h.hatalar.includes(a) ? ' aria-invalid="true"' : '');
      const kaynak = `<select class="emsal-girdi" data-emsal-alan="kaynak" aria-label="${i + 1}. emsal: Kaynak">
          <option value=""${s.kaynak ? '' : ' selected'}>—</option>${KAYNAKLAR.map((k) => `<option${s.kaynak === k ? ' selected' : ''}>${k}</option>`).join('')}</select>`;
      return `<tr data-sid="${s.id}">
        <th scope="row" class="no">${i + 1}</th>
        <td>${girdiHtml(s, i, 'adres', y)}</td>
        <td>${girdiHtml(s, i, 'nitelik', y, '', ` list="${kid}-nitelikler"`)}</td>
        <td>${girdiHtml(s, i, 'alan', y, '', ` inputmode="decimal"${hata('alan')}`)}</td>
        <td>${girdiHtml(s, i, 'fiyat', y, '', ` inputmode="decimal"${hata('fiyat')}`)}</td>
        <td>${girdiHtml(s, i, 'tarih', y, ' veri', ' placeholder="gg.aa.yyyy"')}</td>
        <td>${kaynak}</td>
        <td>${girdiHtml(s, i, 'kat', y)}</td>
        <td>${girdiHtml(s, i, 'yas', y)}</td>
        <td>${girdiHtml(s, i, 'not', y)}</td>
        <td class="islem"><button type="button" class="copybtn" data-emsal-islem="cogalt" title="Satırı çoğalt" aria-label="${i + 1}. emsali çoğalt">${ic('copy')}</button><button type="button" class="copybtn emsal-sil" data-emsal-islem="sil" title="Satırı sil" aria-label="${i + 1}. emsali sil">${ic('trash')}</button></td>
      </tr>`;
    }).join('');

    const duzeltme = d.satirlar.map((s, i) => {
      const h = o.hesaplar[i];
      const hata = (a) => (h.hatalar.includes(a) ? ' aria-invalid="true"' : '');
      return `<tr data-sid="${s.id}">
        <th scope="row" class="no">${i + 1}</th>
        <td class="emsal-ayna" data-emsal-ayna title="${esc(aynaMetni(s))}">${esc(aynaMetni(s))}</td>
        <td class="hesap" data-emsal-hesap="birim">${h.birim != null ? sayiBicim(h.birim, 0) : '—'}</td>
        ${FAKTORLER.map((f) => `<td>${girdiHtml(s, i, f.k, y, '', hata(f.k))}</td>`).join('')}
        <td class="hesap" data-emsal-hesap="toplam">${h.dolu && Number.isFinite(h.toplam) ? yuzdeBicim(h.toplam) : '—'}</td>
        <td class="hesap guclu" data-emsal-hesap="duzeltilmis">${h.duzeltilmis != null ? sayiBicim(h.duzeltilmis, 0) : '—'}</td>
      </tr>`;
    }).join('');

    return `<h4 class="emsal-alt-baslik" id="${kid}-t1">Emsal bilgileri</h4>
  <div class="emsal-kaydir" role="region" tabindex="0" aria-labelledby="${kid}-t1">
    <table class="emsal-tablo emsal-bilgi" data-emsal-tablo="bilgi">
      <colgroup><col class="c-no"><col><col class="c-nitelik"><col class="c-alan"><col class="c-fiyat"><col class="c-tarih"><col class="c-kaynak"><col class="c-kat"><col class="c-yas"><col class="c-not"><col class="c-islem"></colgroup>
      <thead><tr>
        <th scope="col" class="no">No</th>
        ${siralaTh('adres', SUTUN_ADI.adres, 'bilgi', ui)}
        ${siralaTh('nitelik', SUTUN_ADI.nitelik, 'bilgi', ui)}
        ${siralaTh('alan', SUTUN_ADI.alan, 'bilgi', ui, ' class="sag"')}
        ${siralaTh('fiyat', SUTUN_ADI.fiyat, 'bilgi', ui, ' class="sag"')}
        ${siralaTh('tarih', SUTUN_ADI.tarih, 'bilgi', ui)}
        ${siralaTh('kaynak', SUTUN_ADI.kaynak, 'bilgi', ui)}
        ${siralaTh('kat', SUTUN_ADI.kat, 'bilgi', ui)}
        ${siralaTh('yas', SUTUN_ADI.yas, 'bilgi', ui, ' class="sag"')}
        <th scope="col">Not</th>
        <th scope="col" class="islem"><span class="emsal-gizli">İşlemler</span></th>
      </tr></thead>
      <tbody>${bilgi}</tbody>
    </table>
  </div>
  <h4 class="emsal-alt-baslik" id="${kid}-t2">Düzeltmeler (%)</h4>
  <p class="emsal-not-satiri">Düzeltilmiş birim = birim × (1 + toplam düzeltme ÷ 100). Konu taşınmaza göre üstün emsale eksi, zayıf emsale artı yazın; ilanlarda pazarlık payı genellikle eksidir (ör. -5).</p>
  <div class="emsal-kaydir" role="region" tabindex="0" aria-labelledby="${kid}-t2">
    <table class="emsal-tablo emsal-duzeltme" data-emsal-tablo="duzeltme">
      <colgroup><col class="c-no"><col><col class="c-birim">${FAKTORLER.map(() => '<col class="c-yuzde">').join('')}<col class="c-toplam"><col class="c-duz"></colgroup>
      <thead><tr>
        <th scope="col" class="no">No</th>
        <th scope="col">Emsal</th>
        ${siralaTh('birim', SUTUN_ADI.birim, 'duzeltme', ui, ' class="sag"')}
        ${FAKTORLER.map((f) => `<th scope="col" class="sag">${esc(SUTUN_ADI[f.k])}</th>`).join('')}
        ${siralaTh('toplam', SUTUN_ADI.toplam, 'duzeltme', ui, ' class="sag"')}
        ${siralaTh('duzeltilmis', SUTUN_ADI.duzeltilmis, 'duzeltme', ui, ' class="sag"')}
      </tr></thead>
      <tbody>${duzeltme}</tbody>
    </table>
  </div>`;
  }

  function sonucHtml(d, o, m, kid, y) {
    const { esc, ic } = y;
    const satir = (ad, anahtar, deger, not = '') => `<div class="emsal-satir"><span class="ad">${ad}</span><span class="deger veri" data-emsal-ozet="${anahtar}">${esc(deger)}</span>${not}</div>`;
    const secenek = (deger, ad, kisa) => `<label class="cv-cat"><input type="radio" name="${kid}-yontem" value="${deger}" data-emsal-alan="yontem"${d.yontem === deger ? ' checked' : ''}> ${ad}${kisa ? ` <span class="veri" data-emsal-ozet="${kisa}">${esc(m[kisa])}</span>` : ''}</label>`;
    return `<div class="emsal-sonuc">
    <div class="emsal-sonuc-baslik">Özet ve değer<span class="kaynak">yalnız alanı ve fiyatı girilmiş satırlar</span></div>
    <div class="emsal-sonuc-govde">
      <div class="emsal-istat">
        ${satir('Emsal sayısı', 'sayi', m.sayi, `<span class="emsal-satir-not" data-emsal-ozet="sayiNot">${esc(m.sayiNot)}</span>`)}
        ${satir('Ortalama', 'ortalama', m.ortalama)}
        ${satir('Medyan', 'medyan', m.medyan)}
        ${satir('En düşük', 'enDusuk', m.enDusuk)}
        ${satir('En yüksek', 'enYuksek', m.enYuksek)}
        ${satir('Değişim katsayısı', 'dk', m.dk)}
      </div>
      <div class="emsal-deger">
        <fieldset class="emsal-yontem">
          <legend class="etiket">Önerilen birim değer (TL/m²)</legend>
          <div class="emsal-yontem-secenek">
            ${secenek('medyan', 'Medyan', 'medyanKisa')}
            ${secenek('ortalama', 'Ortalama', 'ortalamaKisa')}
            ${secenek('elle', 'Elle', '')}
            <input type="text" class="emsal-girdi sayi emsal-elle" data-emsal-alan="elleBirim" inputmode="decimal" autocomplete="off" value="${esc(d.elleBirim)}" placeholder="TL/m²" aria-label="Elle birim değer (TL/m²)"${o.elleHatali ? ' aria-invalid="true"' : ''}>
          </div>
        </fieldset>
        <div class="emsal-yuvarlama">
          <label class="etiket" for="${kid}-yuvarlama">Yuvarlama</label>
          <select id="${kid}-yuvarlama" class="emsal-secim" data-emsal-alan="yuvarlama">${YUVARLAMALAR.map((n) => `<option value="${n}"${d.yuvarlama === n ? ' selected' : ''}>${sayiBicim(n)} TL</option>`).join('')}</select>
        </div>
        <div class="emsal-tahmini">
          <span class="etiket">Tahmini değer</span>
          <b class="emsal-tahmini-sayi veri" data-emsal-ozet="tahmini">${esc(m.tahmini)}</b>
          <span class="emsal-yazi" data-emsal-ozet="yazi">${esc(m.yazi)}</span>
          <span class="emsal-hesap veri" data-emsal-ozet="hesap">${esc(m.hesap)}</span>
        </div>
      </div>
    </div>
    <div class="plaka emsal-uyari" data-emsal-ozet-uyari${m.uyari ? '' : ' hidden'}>${ic('warn')}<div><b>Emsaller arasında dağılım yüksek.</b><span class="alt" data-emsal-ozet="uyariMetin">${esc(m.uyariMetin)}</span></div></div>
    <div class="emsal-paragraf"${m.paragraf ? '' : ' hidden'} data-emsal-paragraf>
      <div class="govde"><span class="etiket blok">Rapor paragrafı</span><p data-emsal-ozet="paragraf">${esc(m.paragraf)}</p></div>
      <button type="button" class="copybtn" data-emsal-islem="paragraf" title="Paragrafı kopyala" aria-label="Değer paragrafını kopyala">${ic('copy')}</button>
    </div>
    <p class="emsal-sorumluluk">${ic('scale')}<span>Hesap bir yardımcıdır; emsal seçimi, düzeltme oranları ve takdir edilen değer uzmanın sorumluluğundadır.</span></p>
  </div>`;
  }

  // ===========================================================================
  // Çekirdeğin dışa açılan yüzü (node testleri ve diğer betikler için)
  // ===========================================================================
  const cekirdek = Object.freeze({
    FAKTORLER, KAYNAKLAR, YUVARLAMALAR, ALANLAR, DK_ESIK, EN_COK_SATIR, SAYI_SINIRI,
    sayiCoz, sayiBicim, paraSayiBicim, tlBicim, birimBicim, paraBicim, paraBirimBicim, alanBicim, yuzdeBicim, duzSayi,
    sayiYazi, tutarYazi, tarihNormalize, tarihAnahtar, kaynakCoz, alanDegeriNormalize,
    bosSatir, satirDoluMu, durumNormalize, durumBosMu, raporAcikMi,
    birimHesap, duzeltilmisBirim, satirHesap, ortalama, medyan, standartSapma, degisimKatsayisi, yuvarla,
    ozetHesap, ozetMetinleri, degerParagrafi, girdiSorunu, siralaSatirlar,
    tabloMetniCoz, baslikAlani, yapistirmaCoz, yapistirmaNotu, hucreyeYapistir,
    csvKur, sablonVerisiKur, sablonIcin, raporVerisiKur,
    alanOnerileri, gorunumHtml,
  });
  kok.TakbisEmsal = cekirdek;

  // ===========================================================================
  // 9. Tarayıcı bağlantısı
  // ===========================================================================
  if (typeof document !== 'undefined' && !document.querySelector('link[href="/css/emsal.css"]')) {
    // Eklenti sözleşmesi: CSS'ini kendisi ekler
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/css/emsal.css';
    document.head.appendChild(l);
  }

  if (!kok.TakbisEk || typeof kok.TakbisEk.kaydet !== 'function') return;

  // DİKKAT: kok.TakbisEk yükleme anında yalnızca bir kuyruktur; ana betik onu gerçek kayıt
  // defteriyle DEĞİŞTİRİR. Bu yüzden geri çağrılarda her seferinde kok.TakbisEk okunur.
  const ek = () => kok.TakbisEk;
  const yardimci = () => ek().yardimci || {};

  // Belge başına çalışma durumu: kayıttaki veri bir kez normalleştirilir, sonra AYNI nesne
  // üzerinde çalışılır (item.ekler.emsal o nesnedir). Ekran durumu (açık panel, sıralama,
  // geri al) kaydedilmez.
  const DURUMLAR = new WeakMap();
  const ARAYUZ = new Map();
  // Yapıştırılıp eklenmemiş satırlar yalnız bellektedir (belge değişse de durur): yenilemede silinmesin
  (window.TakbisEngel = window.TakbisEngel || []).push(() => ([...ARAYUZ.values()].some((u) => u.yapistirAcik && u.yapistirMetin.trim())
    ? 'Emsal bölümüne yapıştırıp eklemediğiniz satırlar yenilemede silinir.' : ''));
  let bekleyen = null;
  let zamanlayici = null;

  function durumAl(item) {
    let d = DURUMLAR.get(item);
    if (!d) {
      d = durumNormalize(item && item.ekler && item.ekler.emsal);
      DURUMLAR.set(item, d);
    }
    return d;
  }
  function arayuzAl(item) {
    const id = (item && item.id) || '';
    let u = ARAYUZ.get(id);
    if (!u) { u = { yapistirAcik: false, yapistirMetin: '', siralama: null, mesaj: '', geriAl: null }; ARAYUZ.set(id, u); }
    return u;
  }

  // --- Gecikmeli kayıt: her tuşta bütün geçmişi localStorage'a yazmamak için ---
  function simdiYaz() {
    clearTimeout(zamanlayici);
    zamanlayici = null;
    const item = bekleyen;
    bekleyen = null;
    if (!item) return;
    const d = durumAl(item);
    ek().veriYaz(item, 'emsal', durumBosMu(d) ? undefined : d);
  }
  function gecikmeliYaz(item) {
    if (bekleyen && bekleyen !== item) simdiYaz();
    // Bellekteki kayıt hemen güncellenir: yeniden çizim ve Word isteği beklemeden son hali görür
    const d = durumAl(item);
    item.ekler = item.ekler || {};
    if (durumBosMu(d)) delete item.ekler.emsal; else item.ekler.emsal = d;
    bekleyen = item;
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(simdiYaz, 600);
  }
  if (typeof kok.addEventListener === 'function') {
    kok.addEventListener('pagehide', simdiYaz);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') simdiYaz(); });
    }
  }

  // --- Ekran güncelleme ---
  const satirBul = (item, sid) => durumAl(item).satirlar.find((s) => s.id === sid) || null;
  const sidSec = (sid) => `tr[data-sid="${sid}"]`;

  /** Durum mesajı (ve varsa "Geri al") canlı bölgeye yazılır; yeniden çizimden sonra da kalır. */
  function mesajGoster(bolum, item) {
    const u = arayuzAl(item);
    const el = bolum.querySelector('[data-emsal-durum]');
    if (!el) return;
    const { esc, ic } = yardimci();
    // Canlı bölge yeni çizildiyse ekran okuyucu ancak içerik SONRADAN değişince duyar
    setTimeout(() => {
      el.innerHTML = u.mesaj ? esc(u.mesaj) + (u.geriAl ? ` <button type="button" class="emsal-geri" data-emsal-islem="geri-al">${ic('undo')} Geri al</button>` : '') : '';
    }, 40);
  }
  function mesaj(item, bolum, metin, geriAl = null) {
    const u = arayuzAl(item);
    u.mesaj = metin;
    u.geriAl = geriAl;
    mesajGoster(bolum, item);
  }

  function yenidenCiz(item, bolum, odak) {
    const govde = bolum.querySelector('.ek-govde');
    if (!govde) return;
    govde.innerHTML = gorunumHtml(durumAl(item), item, yardimci(), arayuzAl(item));
    if (odak) {
      const el = govde.querySelector(odak);
      if (el) {
        el.focus();
        if (el.tagName === 'INPUT' && el.type === 'text') el.select();
      }
    }
    mesajGoster(bolum, item);
  }

  /** Hesaplanan hücreleri ve özeti, girdilere dokunmadan günceller (odak ve imleç yerinde kalır). */
  function hesapGuncelle(item, bolum, isaretle) {
    const d = durumAl(item);
    const o = ozetHesap(d);
    d.satirlar.forEach((s, i) => {
      const h = o.hesaplar[i];
      bolum.querySelectorAll(sidSec(s.id)).forEach((tr) => {
        const yaz = (k, v) => { const c = tr.querySelector(`[data-emsal-hesap="${k}"]`); if (c) c.textContent = v; };
        yaz('birim', h.birim != null ? sayiBicim(h.birim, 0) : '—');
        yaz('toplam', h.dolu && Number.isFinite(h.toplam) ? yuzdeBicim(h.toplam) : '—');
        yaz('duzeltilmis', h.duzeltilmis != null ? sayiBicim(h.duzeltilmis, 0) : '—');
        const ayna = tr.querySelector('[data-emsal-ayna]');
        if (ayna) { ayna.textContent = aynaMetni(s); ayna.title = aynaMetni(s); }
        tr.querySelectorAll('[data-emsal-alan]').forEach((g) => {
          // Yazarken hata işareti konmaz (yarım "1.250." geçici olarak okunamaz);
          // düzelen alanın işareti ise hemen kalkar
          const hatali = h.hatalar.includes(g.getAttribute('data-emsal-alan'));
          if (hatali && isaretle) g.setAttribute('aria-invalid', 'true');
          else if (!hatali) g.removeAttribute('aria-invalid');
        });
      });
    });
    // Tek sayılık alanlar da satır girdileri gibi: yazarken işaret konmaz, düzelince hemen kalkar
    for (const [ad, hatali] of [['konuAlan', o.konuAlanHatali], ['elleBirim', o.elleHatali]]) {
      const g = bolum.querySelector(`[data-emsal-alan="${ad}"]`);
      if (!g) continue;
      if (hatali && isaretle) g.setAttribute('aria-invalid', 'true');
      else if (!hatali) g.removeAttribute('aria-invalid');
    }
    const m = ozetMetinleri(d, o);
    bolum.querySelectorAll('[data-emsal-ozet]').forEach((el) => {
      const k = el.getAttribute('data-emsal-ozet');
      if (k in m && typeof m[k] === 'string') el.textContent = m[k];
    });
    const uyari = bolum.querySelector('[data-emsal-ozet-uyari]');
    if (uyari) uyari.hidden = !m.uyari;
    const par = bolum.querySelector('[data-emsal-paragraf]');
    if (par) par.hidden = !m.paragraf;
    const rapor = bolum.querySelector('[data-emsal-alan="rapor"]');
    if (rapor) rapor.checked = raporAcikMi(d);
  }

  /** Bir girdinin değerini duruma yazar; normalize=true ise önce Türkçe biçime oturtur. */
  function girdiyiIsle(item, el, normalize) {
    const alan = el.getAttribute('data-emsal-alan');
    const d = durumAl(item);
    const tr = el.closest('tr[data-sid]');
    let deger = el.value;
    if (normalize && (el.tagName === 'INPUT' || el.tagName === 'SELECT')) {
      deger = alanDegeriNormalize(alan, deger);
      if (deger !== el.value) el.value = deger;
    }
    if (tr) {
      const s = satirBul(item, tr.getAttribute('data-sid'));
      if (!s || !ALANLAR.includes(alan)) return false;
      s[alan] = kisalt(deger, uzunluk(alan));
      return true;
    }
    if (alan === 'konuAlan' || alan === 'elleBirim') { d[alan] = kisalt(deger, 40); return true; }
    return false;
  }
  /** Yapısal bir işlemden önce odaktaki girdinin son halini işler (yeniden çizimde change kaybolur). */
  function odaktakiniIsle(item, bolum) {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    if (el && bolum.contains(el) && el.matches('input[type="text"][data-emsal-alan]')) girdiyiIsle(item, el, true);
  }

  function girdi(item, bolum, ev) {
    const el = ev.target;
    if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-emsal-yapistir-metin')) { arayuzAl(item).yapistirMetin = el.value; return; }
    if (!el.hasAttribute('data-emsal-alan') || el.type === 'radio' || el.type === 'checkbox') return;
    if (el.getAttribute('data-emsal-alan') === 'yuvarlama') return;
    if (!girdiyiIsle(item, el, false)) return;
    const d = durumAl(item);
    // Elle birim yazılmaya başlanınca yöntem de "elle"ye geçer
    if (el.getAttribute('data-emsal-alan') === 'elleBirim' && el.value.trim() && d.yontem !== 'elle') {
      d.yontem = 'elle';
      const r = bolum.querySelector('input[data-emsal-alan="yontem"][value="elle"]');
      if (r) r.checked = true;
    }
    // Değer değişince eski sıralama artık doğru olmayabilir; başlık işaretleri kalkar
    const u = arayuzAl(item);
    if (u.siralama && el.closest('tr[data-sid]')) {
      u.siralama = null;
      bolum.querySelectorAll('th[aria-sort]').forEach((th) => th.setAttribute('aria-sort', 'none'));
      bolum.querySelectorAll('.emsal-yon').forEach((x) => { x.textContent = ''; });
    }
    hesapGuncelle(item, bolum, false);
    gecikmeliYaz(item);
  }

  function degisti(item, bolum, ev) {
    const el = ev.target;
    if (!el || !el.getAttribute || !el.hasAttribute('data-emsal-alan')) return;
    const alan = el.getAttribute('data-emsal-alan');
    const d = durumAl(item);
    if (alan === 'yontem') { if (el.checked && YONTEMLER.includes(el.value)) d.yontem = el.value; }
    else if (alan === 'rapor') d.rapor = !!el.checked;
    else if (alan === 'yuvarlama') { const n = Number(el.value); if (YUVARLAMALAR.includes(n)) d.yuvarlama = n; }
    else if (!girdiyiIsle(item, el, true)) return;
    hesapGuncelle(item, bolum, true);
    gecikmeliYaz(item);
  }

  function tiklandi(item, bolum, ev) {
    const b = ev.target && ev.target.closest && ev.target.closest('[data-emsal-islem], [data-emsal-sirala], [data-emsal-oneri]');
    if (!b || !bolum.contains(b)) return;
    const d = durumAl(item);
    const u = arayuzAl(item);
    const { doCopy, download } = yardimci();

    if (b.hasAttribute('data-emsal-oneri')) {
      const n = Number(b.getAttribute('data-emsal-oneri'));
      if (!(n > 0)) return;
      d.konuAlan = sayiBicim(n, 2);
      const g = bolum.querySelector('[data-emsal-alan="konuAlan"]');
      if (g) g.value = d.konuAlan;
      hesapGuncelle(item, bolum, true);
      gecikmeliYaz(item);
      mesaj(item, bolum, `Konu alanı ${d.konuAlan} m² olarak alındı.`);
      return;
    }
    if (b.hasAttribute('data-emsal-sirala')) {
      odaktakiniIsle(item, bolum);
      const anahtar = b.getAttribute('data-emsal-sirala');
      const tabloEl = b.closest('[data-emsal-tablo]');
      const tablo = tabloEl ? tabloEl.getAttribute('data-emsal-tablo') : 'bilgi';
      const yon = u.siralama && u.siralama.anahtar === anahtar && u.siralama.yon === 'artan' ? 'azalan' : 'artan';
      d.satirlar = siralaSatirlar(d.satirlar, anahtar, yon);
      u.siralama = { anahtar, yon, tablo };
      u.mesaj = `Sıralama: ${SIRALAMA_ADI[anahtar] || anahtar}, ${yon}.`;
      u.geriAl = null;
      gecikmeliYaz(item);
      yenidenCiz(item, bolum, `[data-emsal-tablo="${tablo}"] [data-emsal-sirala="${anahtar}"]`);
      return;
    }

    const islem = b.getAttribute('data-emsal-islem');
    const tr = b.closest('tr[data-sid]');
    const sid = tr ? tr.getAttribute('data-sid') : null;
    const indeks = sid ? d.satirlar.findIndex((s) => s.id === sid) : -1;

    switch (islem) {
      case 'ekle': {
        odaktakiniIsle(item, bolum);
        if (d.satirlar.length >= EN_COK_SATIR) { mesaj(item, bolum, `En çok ${EN_COK_SATIR} emsal girilebilir.`); return; }
        // Kaynak bir önceki satırdan devralınır (aynı portaldan art arda ilan girilir)
        const onceki = d.satirlar[d.satirlar.length - 1];
        const s = bosSatir(onceki ? onceki.kaynak || 'İlan' : 'İlan');
        d.satirlar.push(s);
        u.siralama = null;
        u.mesaj = '';
        u.geriAl = null;
        gecikmeliYaz(item);
        yenidenCiz(item, bolum, `${sidSec(s.id)} [data-emsal-alan="adres"]`);
        return;
      }
      case 'cogalt': {
        if (indeks < 0) return;
        odaktakiniIsle(item, bolum);
        if (d.satirlar.length >= EN_COK_SATIR) { mesaj(item, bolum, `En çok ${EN_COK_SATIR} emsal girilebilir.`); return; }
        const kopya = Object.assign({}, d.satirlar[indeks], { id: yeniId() });
        d.satirlar.splice(indeks + 1, 0, kopya);
        u.siralama = null;
        u.mesaj = `${indeks + 1}. emsal çoğaltıldı; kopyası ${indeks + 2}. satırda.`;
        u.geriAl = null;
        gecikmeliYaz(item);
        yenidenCiz(item, bolum, `${sidSec(kopya.id)} [data-emsal-alan="adres"]`);
        return;
      }
      case 'sil': {
        if (indeks < 0) return;
        odaktakiniIsle(item, bolum);
        const [silinen] = d.satirlar.splice(indeks, 1);
        u.mesaj = `${indeks + 1}. emsal silindi.`;
        u.geriAl = { satir: silinen, indeks };
        gecikmeliYaz(item);
        // Odak komşu satırın sil düğmesine (art arda silme), satır kalmadıysa "Emsal ekle"ye geçer
        const komsu = d.satirlar[indeks] || d.satirlar[indeks - 1];
        yenidenCiz(item, bolum, komsu ? `[data-emsal-tablo="bilgi"] ${sidSec(komsu.id)} [data-emsal-islem="sil"]` : '[data-emsal-islem="ekle"]');
        return;
      }
      case 'geri-al': {
        const g = u.geriAl;
        if (!g || d.satirlar.length >= EN_COK_SATIR) return;
        const yer = Math.min(g.indeks, d.satirlar.length);
        d.satirlar.splice(yer, 0, g.satir);
        u.geriAl = null;
        u.mesaj = `${yer + 1}. emsal geri getirildi.`;
        gecikmeliYaz(item);
        yenidenCiz(item, bolum, `${sidSec(g.satir.id)} [data-emsal-alan="adres"]`);
        return;
      }
      case 'yapistir': {
        const panel = bolum.querySelector('.emsal-yapistir');
        if (!panel) return;
        u.yapistirAcik = panel.hidden;
        panel.hidden = !u.yapistirAcik;
        b.setAttribute('aria-expanded', u.yapistirAcik ? 'true' : 'false');
        if (u.yapistirAcik) { const t = panel.querySelector('textarea'); if (t) t.focus(); }
        return;
      }
      case 'yapistir-kapat': {
        u.yapistirAcik = false;
        const panel = bolum.querySelector('.emsal-yapistir');
        if (panel) panel.hidden = true;
        const ac = bolum.querySelector('[data-emsal-islem="yapistir"]');
        if (ac) { ac.setAttribute('aria-expanded', 'false'); ac.focus(); }
        return;
      }
      case 'yapistir-ekle': {
        odaktakiniIsle(item, bolum);
        const t = bolum.querySelector('[data-emsal-yapistir-metin]');
        const r = yapistirmaCoz(t ? t.value : '', 'adres', false);
        const { kayitlar } = r;
        const not = yapistirmaNotu(r);
        if (!kayitlar.length) {
          // Panel açık kalır, metin silinmez: kullanıcı başlığı düzeltip yeniden deneyebilir
          mesaj(item, bolum, r.taninmadi ? not : 'Yapıştırılan metinde emsal satırı bulunamadı.' + (not ? ' ' + not : ''));
          if (t) t.focus();
          return;
        }
        const yer = EN_COK_SATIR - d.satirlar.length;
        const alinan = kayitlar.slice(0, Math.max(0, yer)).map((k) => Object.assign(bosSatir(), k));
        d.satirlar.push(...alinan);
        u.yapistirAcik = false;
        u.yapistirMetin = '';
        u.siralama = null;
        u.geriAl = null;
        u.mesaj = `${alinan.length} satır eklendi${r.baslik ? ' (başlık satırı tanındı)' : ''}`
          + (alinan.length < kayitlar.length ? `; ${EN_COK_SATIR} satır sınırı nedeniyle ${kayitlar.length - alinan.length} satır alınmadı.` : '.')
          + (not ? ' ' + not : '');
        gecikmeliYaz(item);
        yenidenCiz(item, bolum, alinan.length ? `${sidSec(alinan[0].id)} [data-emsal-alan="adres"]` : '[data-emsal-islem="ekle"]');
        return;
      }
      case 'csv': {
        odaktakiniIsle(item, bolum);
        const ad = String((item && item.dosyaAdi) || 'emsal').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'emsal';
        if (typeof download === 'function') download(`Emsal - ${ad}.csv`, '﻿' + csvKur(d), 'text/csv;charset=utf-8');
        mesaj(item, bolum, 'CSV dosyası indirildi (Excel için ; ayraçlı).');
        return;
      }
      case 'paragraf': {
        const p = degerParagrafi(ozetHesap(d));
        // Kare düğmede yalnız onay simgesi döner (metin 27 px'e sığmaz)
        if (p && typeof doCopy === 'function') doCopy(p, b);
        return;
      }
      default:
    }
  }

  function tus(item, bolum, ev) {
    const el = ev.target;
    if (!el || !el.matches) return;
    if (ev.key === 'Escape' && el.matches('[data-emsal-yapistir-metin]')) {
      ev.preventDefault();
      const k = bolum.querySelector('[data-emsal-islem="yapistir-kapat"]');
      if (k) k.click();
      return;
    }
    if (ev.key !== 'Enter' || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (!el.matches('input[type="text"][data-emsal-alan]')) return;
    const tr = el.closest('tr[data-sid]');
    if (!tr) return;
    // Tablolarda Enter bir alt satırın aynı hücresine geçer (Shift+Enter: üst satır)
    ev.preventDefault();
    const alan = el.getAttribute('data-emsal-alan');
    const satirlar = [...tr.parentElement.querySelectorAll('tr[data-sid]')];
    const i = satirlar.indexOf(tr);
    const hedef = ev.shiftKey ? satirlar[i - 1] : satirlar[i + 1];
    if (hedef) {
      const g = hedef.querySelector(`[data-emsal-alan="${alan}"]`);
      if (g) { g.focus(); g.select(); }
      return;
    }
    if (ev.shiftKey) return;
    // Son satırda: satır doluysa yeni satır açılır (hızlı ardışık giriş)
    girdiyiIsle(item, el, true);
    const s = satirBul(item, tr.getAttribute('data-sid'));
    const d = durumAl(item);
    if (!s || !satirDoluMu(s) || d.satirlar.length >= EN_COK_SATIR) return;
    const yeni = bosSatir(s.kaynak || 'İlan');
    d.satirlar.push(yeni);
    arayuzAl(item).siralama = null;
    gecikmeliYaz(item);
    const tablo = el.closest('[data-emsal-tablo]');
    yenidenCiz(item, bolum, `${tablo ? `[data-emsal-tablo="${tablo.getAttribute('data-emsal-tablo')}"] ` : ''}${sidSec(yeni.id)} [data-emsal-alan="${alan}"]`);
  }

  function yapistirildi(item, bolum, ev) {
    const el = ev.target;
    if (!el || !el.matches || !el.matches('input[type="text"][data-emsal-alan]')) return;
    const tr = el.closest('tr[data-sid]');
    if (!tr) return;
    const pano = ev.clipboardData || kok.clipboardData;
    const metin = pano ? (pano.getData('text/plain') || pano.getData('text')) : '';
    // Tek hücrelik metin tarayıcının olağan yapıştırmasına bırakılır
    if (!metin || !/[\t\n]/.test(metin.replace(/[\r\n]+$/, ''))) return;
    ev.preventDefault();
    const d = durumAl(item);
    const alan = el.getAttribute('data-emsal-alan');
    const indeks = d.satirlar.findIndex((s) => s.id === tr.getAttribute('data-sid'));
    if (indeks < 0) return;
    const r = hucreyeYapistir(d.satirlar, indeks, alan, metin);
    if (!r.eklenen && !r.guncellenen) {
      mesaj(item, bolum, r.taninmadi ? r.not : 'Yapıştırılan metinde değer bulunamadı.' + (r.not ? ' ' + r.not : ''));
      return;
    }
    d.satirlar = r.satirlar;
    const u = arayuzAl(item);
    u.siralama = null;
    u.geriAl = null;
    const p = [];
    if (r.guncellenen) p.push(`${r.guncellenen} satır güncellendi`);
    if (r.eklenen) p.push(`${r.eklenen} satır eklendi`);
    u.mesaj = p.join(', ') + (r.baslik ? ' (başlık satırı tanındı)' : '') + (r.kesildi ? `; ${EN_COK_SATIR} satır sınırını aşan kısım alınmadı.` : '.')
      + (r.not ? ' ' + r.not : '');
    gecikmeliYaz(item);
    const tablo = el.closest('[data-emsal-tablo]');
    yenidenCiz(item, bolum, `${tablo ? `[data-emsal-tablo="${tablo.getAttribute('data-emsal-tablo')}"] ` : ''}${sidSec(d.satirlar[indeks].id)} [data-emsal-alan="${alan}"]`);
  }

  function baglan(item, bolum) {
    if (!bolum || !item) return;
    // Olaylar bölüm kabına bağlanır: gövde yeniden çizilse de dinleyiciler yerinde kalır
    bolum.addEventListener('input', (ev) => girdi(item, bolum, ev));
    bolum.addEventListener('change', (ev) => degisti(item, bolum, ev));
    bolum.addEventListener('click', (ev) => tiklandi(item, bolum, ev));
    bolum.addEventListener('keydown', (ev) => tus(item, bolum, ev));
    bolum.addEventListener('paste', (ev) => yapistirildi(item, bolum, ev));
    // Belge görünümü baştan kurulduysa eski işlem mesajı ve "Geri al" artık bağlamsızdır
    const u = arayuzAl(item);
    u.mesaj = '';
    u.geriAl = null;
  }

  kok.TakbisEk.kaydet({
    ad: 'emsal',
    baslik: 'Emsal Analizi',
    ikon: 'scale',
    yer: 'rapor',
    sira: 20,
    html(item) {
      // Başka belgeye geçilirken öncekinin bekleyen kaydı hemen yazılır
      if (bekleyen && bekleyen !== item) simdiYaz();
      return gorunumHtml(durumAl(item), item, yardimci(), arayuzAl(item));
    },
    baglan,
    raporVerisi: (item) => raporVerisiKur(durumAl(item)),
    sablonVerisi: (item) => sablonIcin(durumAl(item)),
  });
  kok.TakbisEk.dinle('belgeSilindi', (o) => {
    const id = o && o.id;
    if (bekleyen && bekleyen.id === id) { clearTimeout(zamanlayici); zamanlayici = null; bekleyen = null; }
    ARAYUZ.delete(id);
  });
  kok.TakbisEk.dinle('gecmisTemizlendi', () => {
    clearTimeout(zamanlayici);
    zamanlayici = null;
    bekleyen = null;
    ARAYUZ.clear();
  });
})(typeof window !== 'undefined' ? window : globalThis);
