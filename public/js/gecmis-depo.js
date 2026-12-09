// Belge geçmişinin tarayıcıdaki deposu (localStorage 'takbis_history_v1').
//
// Geçmiş tek bir JSON dizisi olarak kalır (biçim değişmedi: eski sürümler, "JSON" dışa aktarımı ve
// kaynak.js aynı diziyi okur). Bu modül o diziyi yazmanın üç sorununu çözer:
//
// 1) Çok sekme. Her sekme bellekteki kopyasını BÜTÜN dizi olarak yazıyordu: bir sekmede yüklenen
//    belge öteki sekmenin kaydıyla siliniyor, silinen belge geri yazılıyordu. Artık yazmadan önce
//    depodaki güncel diziyle KİMLİĞE GÖRE birleştirilir: yalnız bu sekmede değişen kayıtlar yerelden,
//    gerisi depodan gelir. Silinen kimliklerin özetleri küçük bir "mezar taşı" kaydında tutulur
//    (takbis_history_silinen_v1); eski kopyası olan bir sekme onları geri yazamaz. Öteki sekmenin
//    yazdığı 'storage' olayıyla hemen belleğe alınır (uygula geri çağrısı).
// 2) Kota. localStorage yaklaşık 5 milyon karakterle sınırlı. Yazma kotaya takılırsa en eski
//    kayıtların ağır alanları (bölüm bölüm ham metin, kaynak kutuları) atılıp yeniden denenir; yine
//    sığmazsa kullanıcı BİR KEZ uyarılır (uyari geri çağrısı). Yazılamayan değişiklik bellekte bekler;
//    yer açılınca ilk yazmayla depoya geçer. Bu oturumda eklenip henüz yazılamamış belge küçültülmez:
//    kullanıcı uyarılır ve eski belgeleri silerek yer açabilir (eskiden yeni belge sessizce küçülüyor,
//    arayüz onu "eski kayıt" diye anlatıyordu). Yalnız sayfa kapanırken, hiç kaydedilmeyip kaybolmasın
//    diye son çare olarak o da küçültülür.
// 3) Sıklık. Her tuş duraklamasında 5 MB'lık diziyi yeniden kurmak yerine değişiklikler birleştirilip
//    ertelenir (en geç AZAMI_BEKLEME ms, tarayıcı boştayken); değişmeyen kayıtların JSON'u önbellekten
//    gelir. Sayfa kapanırken (pagehide) ya da arka plana geçerken bekleyen her şey hemen yazılır.
// 4) Yazım maliyeti. Dizi büyükken (GUNLUK_ESIGI) yalnız düzenlenen kayıtlar (uzman notu, imar, emsal…)
//    önce küçük bir "değişenler günlüğüne" (takbis_history_degisen_v1: { kimlik: kayıt }) yazılır;
//    dizinin tamamı ancak ekleme/silmede, sayfa kapanırken ya da arka plana geçerken, günlük büyüyünce
//    yeniden yazılır ve günlük boşalır. Okuyan her yer (açılış, öteki sekme) diziyi günlükle birlikte
//    okur. Eskiden 5 milyon karakterlik geçmişte her yazım (dizinin tamamı: setItem + birleştirme +
//    çöp toplama) 4 kat yavaş işlemcide yazarken ~200 ms'lik kilitler yaratıyordu. Dizinin biçimi aynı
//    kalır: kimliklere bakan öteki okuyucular (kaynak.js, depo.js temizliği) etkilenmez.
//
// Yerel Storage'da sekmeler arası işlem (transaction) yoktur; iki sekmenin aynı anda yazması hâlâ
// mümkündür. Birleştirme bunun penceresini yazma anına indirir ve aynı belgede son yazan kazanır.
//
// Kullanım (public/index.html):
//   const depo = TakbisGecmis.olustur({ depolama: localStorage, liste: () => history, uygula, uyari, pencere: window });
//   history = depo.yukle();
//   depo.degisti(item)   bir kaydın alanı değişti (ertelenmiş yazma)
//   depo.eklendi(items)  yeni kayıtlar (hemen yazılır)     depo.silindi(ids)  silinen kimlikler (hemen)
//   depo.temizle(ids)    bütün geçmiş silindi               depo.yaz()         bekleyeni şimdi yaz
(function (kok) {
  'use strict';

  const ANAHTAR = 'takbis_history_v1';
  const MEZAR_ANAHTAR = 'takbis_history_silinen_v1';
  const SURUM_ANAHTAR = 'takbis_history_surum_v1';
  const GUNLUK_ANAHTAR = 'takbis_history_degisen_v1';
  const GUNLUK_ESIGI = 1000000;                  // dizi bundan büyükse düzenlemeler önce günlüğe yazılır
  const GUNLUK_AZAMI = 600000;                   // günlük bundan büyüyecekse dizi yeniden yazılır
  const MEZAR_AZAMI = 500;                       // en çok bu kadar silinen kimlik hatırlanır
  const MEZAR_OMRU = 60 * 24 * 3600 * 1000;      // 60 gün
  const ERTELEME = 1500;                         // son değişiklikten sonra bekleme
  const AZAMI_BEKLEME = 5000;                    // sürekli yazılsa bile en geç bu kadar sonra yaz
  const KOTA_BEKLEME = 10000;                    // kota hatasından sonra kendiliğinden yeniden deneme aralığı

  function kotaHatasiMi(e) {
    return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
      || e.code === 22 || e.code === 1014 || /quota|kota/i.test(String(e.message || '')));
  }
  const nesneMi = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const kayitMi = (h) => nesneMi(h) && typeof h.id === 'string' && h.id !== '';

  // Elle ya da başka bir sürümle bozulmuş kayıt görünümü çökertmesin: veri ve tapuKayit her zaman nesne
  function kayitDuzelt(h) {
    if (!nesneMi(h.veri)) h.veri = {};
    if (!nesneMi(h.veri.tapuKayit)) h.veri.tapuKayit = {};
    return h;
  }

  const dahaYeniDamga = (a, b) => String(a || '') > String(b || '');

  /** Değişenler günlüğü: kimlik → kayıt (geçersizler ayıklanır) */
  function gunlukOku(D) {
    let ham = null;
    try { ham = D.getItem(GUNLUK_ANAHTAR); } catch (e) { return new Map(); }
    if (!ham) return new Map();
    try {
      const d = JSON.parse(ham);
      return nesneMi(d) ? new Map(Object.entries(d).filter(([id, h]) => kayitMi(h) && h.id === id)) : new Map();
    } catch (e) { return new Map(); }
  }

  /**
   * Depodaki diziyi okur: geçersiz ve aynı kimlikli tekrar kayıtlar ayıklanır; değişenler günlüğündeki
   * daha yeni sürümler dizidekinin yerine geçer. `bilgi.boyut` dizinin karakter sayısını alır.
   */
  function diziOku(D, bilgi) {
    let ham = null;
    try { ham = D.getItem(ANAHTAR); } catch (e) { return []; }
    if (bilgi) bilgi.boyut = ham ? ham.length : 0;
    if (!ham) return [];
    let d;
    try { d = JSON.parse(ham); } catch (e) { return []; }
    if (!Array.isArray(d)) return [];
    const gunluk = gunlukOku(D);
    const gorulen = new Set();
    const liste = [];
    for (const h of d) {
      if (!kayitMi(h) || gorulen.has(h.id)) continue;
      gorulen.add(h.id);
      const g = gunluk.get(h.id);
      liste.push(kayitDuzelt(g && dahaYeniDamga(g._damga, h._damga) ? g : h));
    }
    return liste;
  }

  // Mezar taşında kimliğin kendisi değil özeti tutulur: kimlik belgenin yüklendiği anı taşır; geçmişi
  // temizlenmiş tarayıcıda hangi zamanlarda belge işlendiği okunamasın (53 bitlik cyrb53 özeti).
  function ozet(id) {
    const s = String(id);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'm' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  /** Mezar taşları: { özet(kimlik): silinme zamanı (ms) }; has/set kimlikle çağrılır */
  class Mezar {
    constructor() { this.m = new Map(); }
    has(id) { return this.m.has(ozet(id)); }
    set(id, t) { this.m.set(ozet(id), t); return this; }
  }
  function mezarOku(D) {
    const m = new Mezar();
    try {
      const d = JSON.parse(D.getItem(MEZAR_ANAHTAR) || '{}');
      if (nesneMi(d)) for (const [o, t] of Object.entries(d)) if (Number.isFinite(t)) m.m.set(o, t);
    } catch (e) { /* bozuksa boş say */ }
    return m;
  }
  function mezarMetni(m, simdi) {
    const kalan = [...m.m].filter(([, t]) => simdi - t < MEZAR_OMRU).sort((a, b) => b[1] - a[1]).slice(0, MEZAR_AZAMI);
    return JSON.stringify(Object.fromEntries(kalan));
  }

  // Kota dolunca atılabilen ağır alanlar: bölüm bölüm ham metin (rehin bölümü kalır; karşılaştırma
  // ipoteklerin tam okunup okunmadığını ondan anlar) ve kaydın PDF'teki yerini gösteren kaynak kutuları
  // (kayıtların kaynak dizileri ve veri.kaynak). Okunan değerlerin hiçbiri atılmaz.
  // Not: ustBilgi.kaynak gibi metin alanları kutu değildir, kalır.
  function kucult(h) {
    const v = h && h.veri;
    if (!nesneMi(v)) return false;
    let degisti = false;
    if (nesneMi(v.hamMetin)) {
      for (const k of Object.keys(v.hamMetin)) {
        if (k !== 'rehin' && v.hamMetin[k]) { v.hamMetin[k] = ''; degisti = true; }
      }
    }
    if (nesneMi(v.kaynak)) { delete v.kaynak; degisti = true; }
    (function gez(o, derinlik) {
      if (!o || typeof o !== 'object' || derinlik > 8) return;
      if (Array.isArray(o)) { for (const x of o) gez(x, derinlik + 1); return; }
      if (Array.isArray(o.kaynak)) { delete o.kaynak; degisti = true; }
      for (const x of Object.values(o)) gez(x, derinlik + 1);
    })(v, 0);
    if (degisti) h.kucultuldu = true;
    return degisti;
  }

  // Depodan gelen sürümü yerel nesneye işler; nesnenin kimliği korunur (eklentiler ona bağlıdır).
  // İki düzeyde yalnız DEĞİŞEN alanlar değiştirilir: ör. item.ekler.imar değişmediyse aynı nesne
  // kalır, imar eklentisinin "başkası yeni nesne yazdı" denetimi boşuna tetiklenmez.
  function nesneyiGuncelle(hedef, kaynak) {
    const ayni = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
    for (const k of Object.keys(hedef)) if (!Object.prototype.hasOwnProperty.call(kaynak, k)) delete hedef[k];
    for (const [k, yeni] of Object.entries(kaynak)) {
      const eski = hedef[k];
      if (ayni(eski, yeni)) continue;
      if (nesneMi(eski) && nesneMi(yeni)) {
        for (const a of Object.keys(eski)) if (!Object.prototype.hasOwnProperty.call(yeni, a)) delete eski[a];
        for (const [a, x] of Object.entries(yeni)) if (!ayni(eski[a], x)) eski[a] = x;
      } else hedef[k] = yeni;
    }
  }

  // Aynı kaydı iki sekme birden değiştirdiyse (ör. bu sekmede not yazılırken öteki sekmede o belgenin
  // konum sorgusu bitti) üç yönlü birleştirme: ortak ata (taban: bu sekmenin değiştirmeden önce bildiği
  // sürüm) ile karşılaştırılır; bu sekmenin değiştirdiği alan yerelden, öbür alanlar depodan gelir.
  // İki düzeyde (item.ekler.<eklenti>, item.bolumler.<alan>) ayrı ayrı bakılır; aynı alanı ikisi de
  // değiştirdiyse bu sekmeninki kalır.
  // Boş değerler (yok, null, '') birbirine eşit sayılır: editör alanları kaydedilince boş metinle gelir.
  function ucYonlu(yerel, depodaki, taban, derinlik = 0) {
    const bos = (x) => x === undefined || x === null || x === '';
    const ayni = (a, b) => a === b || (bos(a) && bos(b)) || JSON.stringify(a) === JSON.stringify(b);
    const anahtarlar = new Set([...Object.keys(taban), ...Object.keys(depodaki), ...Object.keys(yerel)]);
    for (const k of anahtarlar) {
      if (k === '_damga') continue;
      const y = yerel[k], d = depodaki[k], t = taban[k];
      if (ayni(d, t) || ayni(y, d)) continue;                 // öteki sekme bu alana dokunmadı
      if (ayni(y, t)) {                                       // yalnız öteki sekme değiştirdi
        if (d === undefined) delete yerel[k]; else yerel[k] = d;
      } else if (derinlik === 0 && nesneMi(y) && nesneMi(d) && (nesneMi(t) || t === undefined)) {
        ucYonlu(y, d, t || {}, 1);                            // ikisi de değiştirdi: bir alt düzeyde
      }
    }
  }

  function olustur(o) {
    const D = o.depolama;
    const liste = o.liste;                                   // () => sayfanın bellekteki dizisi
    const uygula = o.uygula || (() => {});                   // (yeniDizi, fark) — başka sekmeden gelen değişiklik
    const uyari = o.uyari || (() => {});                     // ({ tur: 'kota' | 'hata' | 'tamam', ... })
    const aktifId = o.aktifId || (() => null);               // kota küçültmesinde en sona bırakılacak kayıt
    const simdi = o.simdi || (() => Date.now());
    // Damga saati: mikrosaniye çözünürlüklü (aynı milisaniyede iki sekmenin yazımı da sıralansın)
    const damgaSaati = o.damgaSaati || (() => (typeof performance !== 'undefined' && performance.timeOrigin
      ? Math.floor((performance.timeOrigin + performance.now()) * 1000) : simdi() * 1000));
    const zamanla = o.zamanla || ((fn, ms) => setTimeout(fn, ms));
    const iptal = o.iptal || ((t) => clearTimeout(t));
    const bosta = o.bosta || ((fn) => (typeof requestIdleCallback === 'function'
      ? requestIdleCallback(fn, { timeout: 500 }) : zamanla(fn, 0)));

    const kirli = new Set();          // bu sekmede değişip henüz yazılmamış kayıtlar
    const yeniler = new Set();        // bu sekmede eklenip henüz depoya hiç yazılamamış kayıtlar
    const yerelMezar = new Map();     // bu sekmede silinip henüz yazılmamış kimlikler
    const jsonOnbellek = new WeakMap(); // kayıt nesnesi -> JSON (değişmeyen kayıt yeniden çevrilmez)
    const taban = new Map();          // değişen kaydın değişmeden önceki (depodaki) hâli: { json, damga }
    const kucukOnbellek = new WeakMap(); // kayıt -> küçültülmüş kopya { kopya, json } ya da null (küçülmez)
    let yapisal = false;              // ekleme/silme bekliyor
    let disaridan = false;            // başka sekme yazdı: yazmadan önce depoyla birleştir
    let sonSurum = null;              // depodaki dizinin bu sekmenin bildiği sürümü
    let zaman = null, ilkBekleyen = 0, esitlemeZamani = null, hemenBekliyor = false;
    let kotaZamani = 0, uyarildi = false, kapaniyor = false;
    let diziBoyu = 0;                 // depodaki dizinin bilinen karakter sayısı (günlük eşiği için)

    // Sürüm ve kayıt damgası: başta sabit genişlikte zaman (metin olarak sıralanır), sonra rastgele ek.
    // Kayıt damgası (_damga) kaydın son YAZILDIĞI anı gösterir; birleştirmede yenisi kazanır.
    const yeniSurum = () => damgaSaati().toString(36).padStart(11, '0') + '-' + Math.random().toString(36).slice(2, 10);
    function damgala(h) { h._damga = yeniSurum(); }
    const dahaYeni = dahaYeniDamga;
    function surumOku() { try { return D.getItem(SURUM_ANAHTAR); } catch (e) { return null; } }
    // Dizi günlükle birlikte okunur; bilinen boyu güncellenir
    function depoDizisi() { const bilgi = {}; const d = diziOku(D, bilgi); diziBoyu = bilgi.boyut; return d; }

    // --- Birleştirme -------------------------------------------------------------------------
    //   depoda olup mezar taşı olan: eski kopyalı bir sekme geri yazmış → düşer
    //   iki yerde de olan: bu sekmede yazılmayı bekleyen değişikliği varsa yerel (yazılırken yeni
    //     damga alır: aynı kayıtta son yazan kazanır). Yoksa damgası yeni olan: depodaki yeniyse
    //     belleğe alınır; ESKİYSE başka bir sekme bayat kopyasını yazmıştır (iki sekme aynı anda
    //     yazınca kaçınılmaz yarış) → bu sekmedeki yeni sürüm yeniden yazılır, değişiklik kaybolmaz.
    //     Eski sürümle açık sekme damgayı bilmez: onun yazımında (sürüm kaydı değişmez) damgası aynı
    //     kalan kaydın içeriği karşılaştırılır.
    //   depoda olmayan yerel kayıt: mezar taşı varsa başka sekmede silinmiştir → düşer. Depo
    //     bütünüyle temizlendiyse (localStorage.clear, site verisini silme) bu sekmenin henüz
    //     yazılmamış yeni kayıtları dışındakiler de düşer. Mezar taşı olmadan kaybolan kayıt
    //     (eski sürümle açık kalmış bir sekmenin bayat yazımı) KORUNUR ve yeniden yazılır:
    //     belirsiz durumda veri kaybı, geri gelen bir kayıttan daha kötüdür. Yerel sırasını korur
    //     (yeni kayıtlar en üstte kalır).
    function birlestir(yerel, depodaki, mezar, temizlendi, icerikBak) {
      const yerelMap = new Map(yerel.map((h) => [h.id, h]));
      const depoIdleri = new Set(depodaki.map((h) => h.id));
      const sonuc = [];
      const fark = { eklenen: [], silinen: [], guncellenen: [] };
      let korunan = 0, yenidenYaz = 0;
      for (const d of depodaki) {
        if (mezar.has(d.id)) continue;
        const y = yerelMap.get(d.id);
        if (!y) { sonuc.push(d); fark.eklenen.push(d.id); continue; }
        if (kirli.has(d.id)) {
          // İki sekme de değiştirdi: depodaki sürüm bu sekmenin tabanından farklıysa üç yönlü
          const t = taban.get(d.id);
          if (t && d._damga !== t.damga) {
            try { ucYonlu(y, d, JSON.parse(t.json)); } catch (e) { /* taban okunamadı: yerel kalır */ }
            taban.set(d.id, { json: JSON.stringify(d), damga: d._damga });
            jsonOnbellek.delete(y);
            kucukOnbellek.delete(y);
            fark.guncellenen.push(d.id);
          }
        } else {
          const farkli = dahaYeni(d._damga, y._damga) || (icerikBak && d._damga === y._damga
            && JSON.stringify(d) !== (jsonOnbellek.get(y) ?? JSON.stringify(y)));
          if (farkli) {
            nesneyiGuncelle(y, d);
            kucukOnbellek.delete(y);
            jsonOnbellek.set(y, JSON.stringify(y));
            fark.guncellenen.push(d.id);
          } else if (dahaYeni(y._damga, d._damga)) {
            kirli.add(d.id);
            yenidenYaz++;
          }
        }
        sonuc.push(y);
      }
      for (let i = yerel.length - 1; i >= 0; i--) {
        const h = yerel[i];
        if (depoIdleri.has(h.id) && !mezar.has(h.id)) continue;
        if (mezar.has(h.id) || (temizlendi && !yeniler.has(h.id))) { fark.silinen.push(h.id); continue; }
        if (!yeniler.has(h.id)) korunan++;
        // Yerelde kendisinden sonra gelen ilk kaydın önüne
        let j = -1;
        for (let k = i + 1; k < yerel.length && j < 0; k++) j = sonuc.indexOf(yerel[k]);
        if (j < 0) sonuc.push(h); else sonuc.splice(j, 0, h);
      }
      // Depodan gelen yeni kayıtların JSON'u da önbelleğe (ve değişirlerse taban olarak) girer
      for (const d of depodaki) if (!yerelMap.has(d.id) && !mezar.has(d.id)) jsonOnbellek.set(d, JSON.stringify(d));
      fark.silinen.reverse();
      const degisti = fark.eklenen.length > 0 || fark.silinen.length > 0 || fark.guncellenen.length > 0
        || sonuc.length !== yerel.length || sonuc.some((h, i) => h !== yerel[i]);
      return { liste: sonuc, fark, degisti, korunan, yenidenYaz };
    }
    // Depo bütünüyle silinmiş mi: bu sekme bir sürüm biliyordu, şimdi sürüm kaydı yok
    const temizlendiMi = (depoSurum) => depoSurum === null && sonSurum !== null;

    // --- Yazma -------------------------------------------------------------------------------
    function serilestir(dizi, onbelleksiz) {
      const parcalar = new Array(dizi.length);
      for (let i = 0; i < dizi.length; i++) {
        const h = dizi[i];
        let s = onbelleksiz ? undefined : jsonOnbellek.get(h);
        if (s === undefined) { s = JSON.stringify(h); jsonOnbellek.set(h, s); }
        parcalar[i] = s;
      }
      return '[' + parcalar.join(',') + ']';
    }
    function dene(metin) {
      try { D.setItem(ANAHTAR, metin); return { tamam: true, boyut: metin.length }; }
      catch (e) { return { tamam: false, kota: kotaHatasiMi(e), hata: e, boyut: metin.length }; }
    }
    // Kota: en eskiden başlayarak dörtte bir, yarı, dörtte üç, hepsi küçültülüp yeniden denenir.
    // Ekrandaki kayıt en sona kalır; bu oturumda eklenip henüz yazılamamış kayıt hiç küçültülmez
    // (sayfa kapanırken son çare olarak küçültülür). Denemeler kopyalar üzerinde yapılır: yazım
    // başarılı olursa küçültülen kayıtlar bellekte de küçülür (görülen = saklanan); hiçbiri yetmezse
    // hiçbir kayıt boşuna küçülmez.
    function diziyiYaz(dizi, onbelleksiz, gunlukMetni) {
      const metin = serilestir(dizi, onbelleksiz);
      let r = dene(metin);
      if (r.tamam || !r.kota) return r;
      // Günlük yer tutuyor: dizi günlüktekileri zaten içerir; günlük kaldırılıp yeniden denenir
      // (yazım yine olmazsa günlük geri konur)
      if (gunlukMetni) {
        try { D.removeItem(GUNLUK_ANAHTAR); } catch (e) { /* yok */ }
        r = dene(metin);
        if (r.tamam) return r;
        try { D.setItem(GUNLUK_ANAHTAR, gunlukMetni); } catch (e) { /* kayıtlar bellekte bekliyor (kirli) */ }
        if (!r.kota) return r;
      }
      const aktif = aktifId();
      const adaylar = dizi.slice().reverse().filter((h) => !h.kucultuldu && (kapaniyor || !yeniler.has(h.id)))
        .sort((a, b) => (a.id === aktif) - (b.id === aktif));
      const kucukler = new Map();                     // kayıt -> { kopya, json }
      let i = 0;
      for (const oran of [0.25, 0.5, 0.75, 1]) {
        const son = Math.ceil(adaylar.length * oran);
        let yeni = 0;
        for (; i < son; i++) {
          const h = adaylar[i];
          // Kota dolu kaldıkça yazım yeniden denenir: kayıt değişmedikçe küçük kopyası yeniden kurulmaz
          let k = kucukOnbellek.get(h);
          if (k === undefined) {
            const kopya = JSON.parse(jsonOnbellek.get(h) ?? JSON.stringify(h));
            k = kucult(kopya) ? { kopya, json: null } : null;
            kucukOnbellek.set(h, k);
          }
          if (!k) continue;
          k.kopya._damga = yeniSurum();
          k.json = JSON.stringify(k.kopya);
          kucukler.set(h, k);
          yeni++;
        }
        if (!yeni) continue;
        r = dene('[' + dizi.map((h) => (kucukler.has(h) ? kucukler.get(h).json : jsonOnbellek.get(h) ?? JSON.stringify(h))).join(',') + ']');
        if (r.tamam) {
          for (const [h, { kopya, json }] of kucukler) { nesneyiGuncelle(h, kopya); jsonOnbellek.set(h, json); kucukOnbellek.delete(h); }
          r.kucultulen = kucukler.size;
          return r;
        }
        if (!r.kota) return r;
      }
      return r;
    }

    // Değişen kayıtları günlüğe yazar (dizinin tamamı yazılmaz). Yazılamadıysa null: dizi yazılır.
    function gunlugeYaz(dizi) {
      const parcalar = new Map();                       // kimlik → kaydın JSON'u
      const depodaki = gunlukOku(D);
      const idler = new Set(dizi.map((h) => h.id));
      for (const [id, h] of depodaki) if (idler.has(id)) parcalar.set(id, JSON.stringify(h));   // silinmiş kayıt kalmaz
      const yazilan = [];
      for (const h of dizi) {
        if (!kirli.has(h.id)) continue;
        damgala(h);
        const json = JSON.stringify(h);
        parcalar.set(h.id, json);
        yazilan.push([h, json]);
      }
      const metin = '{' + [...parcalar].map(([id, json]) => JSON.stringify(id) + ':' + json).join(',') + '}';
      if (metin.length > GUNLUK_AZAMI) return null;
      try { D.setItem(GUNLUK_ANAHTAR, metin); } catch (e) { return null; }
      const surum = yeniSurum();
      try { D.setItem(SURUM_ANAHTAR, surum); sonSurum = surum; } catch (e) { sonSurum = null; }
      // Yazılan hâl bir sonraki değişikliğin üç yönlü birleştirme tabanıdır (dizi yazımındaki gibi)
      for (const [h, json] of yazilan) jsonOnbellek.set(h, json);
      kirli.clear(); taban.clear(); kotaZamani = 0;
      if (uyarildi) { uyarildi = false; uyari({ tur: 'tamam' }); }
      return { tamam: true, gunluk: true, boyut: metin.length };
    }

    function planla(hemen) {
      if (kapaniyor) { yaz({ son: true }); return; }
      // Ekleme/silme yazımı sıradayken gelen düzenleme onu ertelemez, o yazıma girer
      if (hemenBekliyor) return;
      iptal(zaman);
      if (hemen) { hemenBekliyor = true; zaman = zamanla(() => { zaman = null; yaz(); }, 0); return; }
      const t = simdi();
      if (!ilkBekleyen) ilkBekleyen = t;
      let kalan = Math.max(0, Math.min(ERTELEME, ilkBekleyen + AZAMI_BEKLEME - t));
      // Kota hatasından hemen sonra her düzenlemede yeniden denemek (küçültme denemeleri dahil)
      // yazarken takılma yaratır: yalnız düzenlemeler için seyrek dene
      if (kotaZamani) kalan = Math.max(kalan, kotaZamani + KOTA_BEKLEME - t);
      zaman = zamanla(() => { zaman = null; bosta(() => yaz()); }, kalan);
    }

    /**
     * Bekleyen değişiklikleri depoya yazar.
     * @param {{son?: boolean, zorla?: boolean, bildir?: boolean}} [s]  son: sayfa kapanıyor/arka plana
     *   geçiyor (önbelleksiz tam yazım); bildir: kullanıcının eylemi sonrası, başarısızlık yeniden bildirilir
     * @returns {{tamam: boolean, kota?: boolean, bos?: boolean, kucultulen?: number}}
     */
    function yaz(s = {}) {
      iptal(zaman); zaman = null; ilkBekleyen = 0; hemenBekliyor = false;
      // Kapanışta (ya da arka plana geçerken) değişenler günlüğü de diziye geçirilir
      const gunlukBirlesecek = !!s.son && (() => { try { return D.getItem(GUNLUK_ANAHTAR) != null; } catch (e) { return false; } })();
      if (!kirli.size && !yapisal && !yerelMezar.size && !disaridan && !s.zorla && !gunlukBirlesecek) return { tamam: true, bos: true };
      const yerel = liste();
      const mezar = mezarOku(D);
      for (const [id, t] of yerelMezar) mezar.set(id, t);
      const depoSurum = surumOku();
      let dizi = yerel, b = null;
      if (disaridan || depoSurum !== sonSurum) {
        b = birlestir(yerel, depoDizisi(), mezar, temizlendiMi(depoSurum));
        dizi = b.liste;
        sonSurum = depoSurum;
        disaridan = false;
      } else if (yerel.some((h) => mezar.has(h.id))) {
        // Depo değişmedi ama bellekte mezar taşlı kayıt kalmış: yazılmaz, sayfaya da bildirilir
        dizi = yerel.filter((h) => !mezar.has(h.id));
        b = { liste: dizi, fark: { eklenen: [], silinen: yerel.filter((h) => mezar.has(h.id)).map((h) => h.id), guncellenen: [] }, degisti: true };
      }
      // Yalnız düzenleme (ekleme, silme, başka sekmeyle birleştirme yok) ve dizi büyük: değişen kayıtlar
      // küçük günlüğe yazılır. Kapanışta ya da günlük yazılamazsa (kota, büyüdü) dizinin tamamı yazılır.
      if (!s.son && !s.zorla && !b && !yapisal && !yerelMezar.size && kirli.size && diziBoyu >= GUNLUK_ESIGI) {
        const g = gunlugeYaz(dizi);
        if (g) return g;
      }
      // Günlükteki kayıtlar bu yazımla diziye geçer (bellekteki hâlleri en yenidir: başka sekmenin
      // yazdıkları yukarıda birleştirildi); yazım başarısız olursa bekleyen sayılsınlar
      const gunlukMetni = (() => { try { return D.getItem(GUNLUK_ANAHTAR); } catch (e) { return null; } })();
      if (gunlukMetni) {
        const idler = new Set(dizi.map((h) => h.id));
        for (const id of gunlukOku(D).keys()) if (idler.has(id)) kirli.add(id);
      }
      // Bu yazımla depoya giden değişmiş kayıtlar yazım anının damgasını alır
      for (const h of dizi) if (kirli.has(h.id)) { damgala(h); jsonOnbellek.delete(h); }
      const r = diziyiYaz(dizi, !!s.son, gunlukMetni);
      if (r.tamam) {
        const surum = yeniSurum();
        // Dizi günlükteki her şeyi içerir (yazmadan önce depodakiyle birleştirildi): günlük boşalır
        try { D.removeItem(GUNLUK_ANAHTAR); } catch (e) { /* yok */ }
        diziBoyu = r.boyut;
        try { D.setItem(MEZAR_ANAHTAR, mezarMetni(mezar, simdi())); } catch (e) { /* mezar kaydı fırsatçıdır */ }
        try { D.setItem(SURUM_ANAHTAR, surum); sonSurum = surum; } catch (e) { sonSurum = null; }
        kirli.clear(); yeniler.clear(); yerelMezar.clear(); taban.clear(); yapisal = false; kotaZamani = 0;
        if (uyarildi) { uyarildi = false; uyari({ tur: 'tamam' }); }
      } else {
        // Silme başka sekmede ve yenilemede geri gelmesin: küçük mezar kaydı yine de denenir
        if (yerelMezar.size) {
          try { D.setItem(MEZAR_ANAHTAR, mezarMetni(mezar, simdi())); yerelMezar.clear(); } catch (e) { /* kota */ }
        }
        kotaZamani = simdi();
        if (!uyarildi || s.bildir) {
          uyarildi = true;
          uyari({ tur: r.kota ? 'kota' : 'hata', yeniBelge: yeniler.size, boyut: r.boyut, hata: r.hata });
        }
      }
      if (b && b.degisti) uygula(b.liste, b.fark);
      return r;
    }

    // --- Başka sekmeden gelen değişiklik -----------------------------------------------------
    function esitle() {
      esitlemeZamani = null;
      if (!disaridan) return;
      const depoSurum = surumOku();
      const mezar = mezarOku(D);
      for (const [id, t] of yerelMezar) mezar.set(id, t);
      // Dizi değiştiği hâlde sürüm kaydı aynıysa yazan, damgayı bilmeyen eski sürümlü bir sekmedir
      const eskiYazar = depoSurum !== null && depoSurum === sonSurum;
      const b = birlestir(liste(), depoDizisi(), mezar, temizlendiMi(depoSurum), eskiYazar);
      sonSurum = depoSurum;
      disaridan = false;
      // Depoda olmayıp korunan ya da bayat sürümle ezilmiş kayıtlar yeniden yazılsın
      if (b.korunan) yapisal = true;
      if (b.korunan || b.yenidenYaz) planla(true);
      if (b.degisti) uygula(b.liste, b.fark);
    }
    // 'storage' olayı: dizi, mezar ve sürüm art arda değişir; tek eşitlemede toplanır
    function disaridanGeldi(anahtar) {
      if (anahtar !== null && anahtar !== undefined && anahtar !== ANAHTAR && anahtar !== MEZAR_ANAHTAR
        && anahtar !== SURUM_ANAHTAR && anahtar !== GUNLUK_ANAHTAR) return;
      disaridan = true;
      if (esitlemeZamani == null) esitlemeZamani = zamanla(esitle, 30);
    }
    // Sekme dondurulup geri gelince (bfcache) ya da öne gelince: olay kaçmış olabilir
    function surumKontrol() {
      if (surumOku() !== sonSurum) { disaridan = true; esitle(); }
    }

    // --- Dış API -----------------------------------------------------------------------------
    function yukle() {
      const d = depoDizisi();
      const mezar = mezarOku(D);
      sonSurum = surumOku();
      const temiz = d.filter((h) => !mezar.has(h.id));
      // Her kaydın depodaki hâli önbelleğe alınır: değişmeyen kayıt yeniden çevrilmez, değişen kaydın
      // üç yönlü birleştirme tabanı olur. Açılışta ekrana gelecek kayıt hemen, kalanı açılışı
      // uzatmasın diye tarayıcı boştayken parça parça (değişmiş kaydın tabanı tahmin edilmez).
      if (temiz.length) jsonOnbellek.set(temiz[0], JSON.stringify(temiz[0]));
      const kuyruk = temiz.slice(1);
      const doldur = (son) => {
        while (kuyruk.length) {
          if (son && typeof son.timeRemaining === 'function' && son.timeRemaining() < 3) break;
          const h = kuyruk.shift();
          if (!jsonOnbellek.has(h) && !kirli.has(h.id)) jsonOnbellek.set(h, JSON.stringify(h));
        }
        if (kuyruk.length) bosta(doldur);
      };
      if (kuyruk.length) bosta(doldur);
      // Silinmiş kaydı eski kopyalı bir sekme geri yazmışsa depodan da çıkar
      if (temiz.length !== d.length) { yapisal = true; disaridan = true; planla(true); }
      return temiz;
    }
    function degisti(ogeler) {
      let var_ = false;
      for (const h of [].concat(ogeler || [])) {
        if (!kayitMi(h)) continue;
        // İlk değişiklikte, depodaki son bilinen hâli üç yönlü birleştirme için saklanır
        if (!kirli.has(h.id) && !taban.has(h.id) && jsonOnbellek.has(h)) taban.set(h.id, { json: jsonOnbellek.get(h), damga: h._damga });
        kirli.add(h.id); jsonOnbellek.delete(h); kucukOnbellek.delete(h); damgala(h); var_ = true;
      }
      if (var_) planla(false);
    }
    function eklendi(ogeler) {
      for (const h of [].concat(ogeler || [])) {
        if (!kayitMi(h)) continue;
        yeniler.add(h.id); kirli.add(h.id); jsonOnbellek.delete(h);
        if (!h._damga) damgala(h);
      }
      yapisal = true;
      planla(true);
    }
    function silindi(idler) {
      const t = simdi();
      for (const id of [].concat(idler || [])) {
        if (id == null || id === '') continue;
        yerelMezar.set(String(id), t); kirli.delete(id); yeniler.delete(id);
      }
      yapisal = true;
      kotaZamani = 0;       // silme yer açar: bekleyen yazım hemen yeniden denensin
      planla(true);
    }
    /** "Temizle": depodaki ve yereldeki bütün kimlikler mezar taşı olur, dizi boşaltılır. */
    function temizle(idler) {
      const t = simdi();
      const mezar = mezarOku(D);
      for (const h of diziOku(D)) mezar.set(h.id, t);
      for (const id of [].concat(idler || [])) if (id) mezar.set(String(id), t);
      for (const [id, tt] of yerelMezar) mezar.set(id, tt);
      iptal(zaman); zaman = null; ilkBekleyen = 0; hemenBekliyor = false;
      kirli.clear(); yeniler.clear(); yerelMezar.clear(); taban.clear(); yapisal = false; disaridan = false; kotaZamani = 0;
      let tamam = true;
      try { D.setItem(ANAHTAR, '[]'); } catch (e) { try { D.removeItem(ANAHTAR); } catch (e2) { tamam = false; } }
      try { D.removeItem(GUNLUK_ANAHTAR); } catch (e) { tamam = false; }
      diziBoyu = 2;
      try { D.setItem(MEZAR_ANAHTAR, mezarMetni(mezar, t)); } catch (e) { /* kota: dizi zaten boş */ }
      const surum = yeniSurum();
      try { D.setItem(SURUM_ANAHTAR, surum); sonSurum = surum; } catch (e) { sonSurum = null; }
      if (uyarildi) { uyarildi = false; uyari({ tur: 'tamam' }); }
      return tamam;
    }

    /**
     * Kota dolunca yer açmak için silinmesi gereken en eski kayıt sayısı (tahmin). Tarayıcıların
     * sınırı yaklaşık 5 milyon karakterdir (anahtar + değer, bütün site için); diğer anahtarlar düşülür.
     */
    function yerAcmakIcinGereken(tavan = 5100000) {
      const dizi = liste();
      let digerleri = 0;
      try {
        for (let i = 0; i < D.length; i++) {
          const k = D.key(i);
          if (k === ANAHTAR || k === GUNLUK_ANAHTAR) continue;   // günlük, dizi yeniden yazılınca boşalır
          digerleri += k.length + String(D.getItem(k) || '').length;
        }
      } catch (e) { /* okunamazsa yalnız dizi hesaba katılır */ }
      const boyutlar = dizi.map((h) => { let s = jsonOnbellek.get(h); if (s === undefined) { s = JSON.stringify(h); jsonOnbellek.set(h, s); } return s.length + 1; });
      let toplam = boyutlar.reduce((a, b) => a + b, 2) + ANAHTAR.length;
      const hedef = Math.max(0, tavan - digerleri);
      let n = 0;
      while (toplam > hedef && n < dizi.length) { toplam -= boyutlar[dizi.length - 1 - n]; n++; }
      return n;
    }

    if (o.pencere && typeof o.pencere.addEventListener === 'function') {
      const W = o.pencere;
      W.addEventListener('storage', (e) => {
        if (e.storageArea && e.storageArea !== D) return;
        disaridanGeldi(e.key);
      });
      // Kapanırken bekleyen her şey önbelleksiz yazılır. Bu dinleyici eklenti betiklerinden SONRA
      // kurulur; onların pagehide'da yaptığı son kayıtlar (emsal) bu yazıma girer. Daha sonra gelen
      // bir kayıt için kapaniyor bayrağı yazımı hemen yaptırır.
      W.addEventListener('pagehide', () => { kapaniyor = true; yaz({ son: true }); });
      W.addEventListener('pageshow', (e) => { kapaniyor = false; if (e && e.persisted) surumKontrol(); });
      const B = W.document;
      if (B && typeof B.addEventListener === 'function') {
        B.addEventListener('visibilitychange', () => {
          if (B.visibilityState === 'hidden') yaz({ son: true });
          else { kapaniyor = false; surumKontrol(); }
        });
      }
    }

    return {
      yukle, degisti, eklendi, silindi, temizle, yaz, esitle, disaridanGeldi, surumKontrol, yerAcmakIcinGereken,
      kirliMi: (id) => kirli.has(id),
      bekliyorMu: () => !!(kirli.size || yapisal || yerelMezar.size),
      yeniBelgeSayisi: () => yeniler.size,
    };
  }

  kok.TakbisGecmis = { olustur, kucult, kotaHatasiMi, ozet, ANAHTAR, MEZAR_ANAHTAR, SURUM_ANAHTAR, GUNLUK_ANAHTAR, GUNLUK_ESIGI };
})(typeof window !== 'undefined' ? window : globalThis);
