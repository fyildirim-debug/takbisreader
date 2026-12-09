'use strict';
/* TAKBIS Okuyucu - alan olcumu proje verisinin dogrulanmasi.
   Iki giris ayni denetimden gecer: "Proje ac" ile secilen (ya da surukle birakilan) .olcum
   dosyasi ve tarayicidaki otomatik kayit (localStorage takbis_olcum:<ad>:<boyut>). Proje dosyasi
   disaridan gelir (baskasi hazirlayip gonderebilir); otomatik kayit da eski bir surumun acigiyla
   zehirlenmis olabilir. Sekil kimligi ve rengi panelde HTML'e, kimlik CSS seciciye yazildigi icin
   her alan beklenen bicimde degilse dosya TUMDEN reddedilir (Turkce gerekceyle): sessizce
   "onarilmis" bir proje kullanicinin gormedigi bir degisiklik olurdu. Ad metni kacislanarak
   basilir; yalniz denetim karakterleri bosluga cevrilir. */
(function (kok) {
  const KATEGORILER = ['Net', 'Brüt', 'Balkon', 'Teras', 'Ortak alan', 'Diğer'];
  const KIMLIK = /^[A-Za-z0-9_-]{1,32}$/;
  const RENK = /^#[0-9a-fA-F]{6}$/;
  // Plan turu: olcum.js openFile'in actigi her plan projeden de acilmali. openFile PDF'e
  // 'application/pdf', gorsele dosyanin kendi turunu (image/* : SVG, AVIF, ICO, HEIC...; tur yoksa
  // 'image/png') yazar; adi gorsel uzantili ama turu genel olan dosyayi (application/octet-stream)
  // da acar. Tur HTML'e basilmaz, yalniz <img>'e verilen Blob'un turudur; yine de bicimi denetlenir
  // ve adi gorsel olan genel turler uzantidan gorsel turune cevrilir.
  const GORSEL_TURU = /^image\/[a-z0-9.+-]{1,100}$/;
  const MIME = /^[a-z0-9!#$&^_.+-]{1,100}\/[a-z0-9!#$&^_.+-]{1,100}$/;
  const UZANTI_TURU = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
  function planTuru(f) {
    const tur = typeof f.type === 'string' ? f.type.split(';')[0].trim().toLowerCase() : null;
    if (tur === 'application/pdf' || (tur && GORSEL_TURU.test(tur))) return tur;
    const uzanti = /\.([a-z0-9]+)$/i.exec(f.name);
    const uzantidan = uzanti && UZANTI_TURU[uzanti[1].toLowerCase()];
    if (uzantidan && (tur === '' || (tur && MIME.test(tur)))) return uzantidan;
    throw new ProjeHatasi('Projedeki plan PDF ya da görsel değil.');
  }
  // Sinirlar yalniz sacma buyuklukteki (hazirlanmis) dosyalari durdurur; uygulamanin kendi
  // urettigi hicbir projeyi reddetmemeli (eski surumde ad kutusunda uzunluk siniri yoktu, plan
  // binlerce sayfa olabilir)
  const AZAMI_SAYFA = 100000, AZAMI_SEKIL = 20000, AZAMI_NOKTA = 20000, AZAMI_AD = 10000;
  const AZAMI_KOORDINAT = 1e9;
  const AZAMI_PROJE_BAYT = 200 * 1024 * 1024;

  class ProjeHatasi extends Error {
    constructor(m) { super(m); this.name = 'ProjeHatasi'; }
  }
  const sonlu = (x) => typeof x === 'number' && Number.isFinite(x);
  const nesneMi = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const tamSayi = (x, enCok) => Number.isInteger(x) && x >= 0 && x <= enCok;

  function nokta(p, yer) {
    if (!nesneMi(p) || !sonlu(p.x) || !sonlu(p.y) || Math.abs(p.x) > AZAMI_KOORDINAT || Math.abs(p.y) > AZAMI_KOORDINAT) {
      throw new ProjeHatasi(`${yer} koordinatı geçerli bir sayı değil.`);
    }
    return { x: p.x, y: p.y };
  }

  function sekil(sh, yer, kimlikler) {
    if (!nesneMi(sh)) throw new ProjeHatasi(`${yer} okunamadı.`);
    if (typeof sh.id !== 'string' || !KIMLIK.test(sh.id)) throw new ProjeHatasi(`${yer} kimliği geçersiz.`);
    if (kimlikler.has(sh.id)) throw new ProjeHatasi(`${yer} kimliği başka bir alanla aynı.`);
    kimlikler.add(sh.id);
    if (sh.kind !== 'area' && sh.kind !== 'line') throw new ProjeHatasi(`${yer} türü tanınmıyor.`);
    if (typeof sh.name !== 'string' || sh.name.length > AZAMI_AD) throw new ProjeHatasi(`${yer} adı geçersiz.`);
    const cat = sh.cat === undefined ? 'Net' : sh.cat;
    if (!KATEGORILER.includes(cat)) throw new ProjeHatasi(`${yer} kategorisi tanınmıyor.`);
    if (sh.sign !== undefined && sh.sign !== 1 && sh.sign !== -1) throw new ProjeHatasi(`${yer} işlem (+/−) değeri geçersiz.`);
    if (typeof sh.color !== 'string' || !RENK.test(sh.color)) throw new ProjeHatasi(`${yer} rengi #rrggbb biçiminde değil.`);
    if (sh.visible !== undefined && typeof sh.visible !== 'boolean') throw new ProjeHatasi(`${yer} görünürlük değeri geçersiz.`);
    const enAz = sh.kind === 'area' ? 3 : 2;
    if (!Array.isArray(sh.pts) || sh.pts.length < enAz || sh.pts.length > AZAMI_NOKTA) {
      throw new ProjeHatasi(`${yer} köşe sayısı geçersiz.`);
    }
    return {
      id: sh.id,
      kind: sh.kind,
      name: sh.name.replace(/[\u0000-\u001f\u007f]+/g, ' '),
      cat,
      sign: sh.sign === -1 ? -1 : 1,
      color: sh.color.toLowerCase(),
      pts: sh.pts.map((p, i) => nokta(p, `${yer} ${i + 1}. köşesinin`)),
      visible: sh.visible !== false,
    };
  }

  function olcek(sc, yer) {
    if (sc === null || sc === undefined) return null;
    if (!nesneMi(sc) || !sonlu(sc.meters) || sc.meters <= 0) {
      throw new ProjeHatasi(`${yer} ölçeği geçersiz.`);
    }
    return { a: nokta(sc.a, `${yer} ölçek çizgisinin başlangıç`), b: nokta(sc.b, `${yer} ölçek çizgisinin bitiş`), meters: sc.meters };
  }

  /**
   * Sayfa ölçümlerini doğrular; yalnız beklenen alanları taşıyan yeni bir nesne döndürür.
   * @param {unknown} sayfalar  { "0": { scale, shapes: [...], seq, lseq }, ... }
   * @returns {object}
   * @throws {ProjeHatasi}
   */
  function sayfalariDogrula(sayfalar) {
    if (sayfalar === undefined || sayfalar === null) return {};
    if (!nesneMi(sayfalar)) throw new ProjeHatasi('Ölçüm sayfaları okunamadı.');
    const anahtarlar = Object.keys(sayfalar);
    if (anahtarlar.length > AZAMI_SAYFA) throw new ProjeHatasi('Projede çok fazla sayfa var.');
    const out = {};
    let toplamSekil = 0;
    for (const k of anahtarlar) {
      if (!/^(0|[1-9]\d{0,5})$/.test(k)) throw new ProjeHatasi('Ölçüm sayfa numarası geçersiz.');
      const p = sayfalar[k];
      const yer = `${Number(k) + 1}. sayfanın`;
      if (!nesneMi(p)) throw new ProjeHatasi(`${yer} ölçümleri okunamadı.`);
      const sekiller = p.shapes === undefined ? [] : p.shapes;
      if (!Array.isArray(sekiller)) throw new ProjeHatasi(`${yer} alan listesi okunamadı.`);
      toplamSekil += sekiller.length;
      if (toplamSekil > AZAMI_SEKIL) throw new ProjeHatasi('Projede çok fazla alan var.');
      const seq = p.seq === undefined ? 0 : p.seq;
      const lseq = p.lseq === undefined ? 0 : p.lseq;
      if (!tamSayi(seq, 1e9) || !tamSayi(lseq, 1e9)) throw new ProjeHatasi(`${yer} sayaçları geçersiz.`);
      const kimlikler = new Set();
      out[k] = {
        scale: olcek(p.scale, yer),
        shapes: sekiller.map((sh, i) => sekil(sh, `${Number(k) + 1}. sayfadaki ${i + 1}. alanın`, kimlikler)),
        seq,
        lseq,
      };
    }
    return out;
  }

  /**
   * "Projeyi kaydet" ile yazılan dosyanın içeriği (JSON metni).
   * @returns {{ ad: string, tur: string, baytlar: Uint8Array, sayfalar: object }}
   * @throws {ProjeHatasi}
   */
  function projeDogrula(metin) {
    let d;
    try { d = JSON.parse(String(metin)); } catch (e) { throw new ProjeHatasi('Dosya bir ölçüm projesi değil (JSON okunamadı).'); }
    if (!nesneMi(d) || !['takbis-olcum', 'elifcad'].includes(d.app)) throw new ProjeHatasi('Dosya bir ölçüm projesi değil.');
    const f = d.file;
    if (!nesneMi(f)) throw new ProjeHatasi('Projede plan dosyası yok.');
    if (typeof f.name !== 'string' || !f.name.trim() || f.name.length > 255) throw new ProjeHatasi('Projedeki plan dosyasının adı geçersiz.');
    const tur = planTuru(f);
    if (typeof f.data !== 'string' || !f.data || f.data.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(f.data)) {
      throw new ProjeHatasi('Projedeki plan verisi bozuk.');
    }
    let bin;
    try { bin = kok.atob(f.data); } catch (e) { throw new ProjeHatasi('Projedeki plan verisi bozuk.'); }
    const baytlar = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) baytlar[i] = bin.charCodeAt(i);
    return { ad: f.name, tur, baytlar, sayfalar: sayfalariDogrula(d.pages) };
  }

  kok.OlcumProje = { sayfalariDogrula, projeDogrula, planTuru, ProjeHatasi, KATEGORILER, RENK, KIMLIK, AZAMI_PROJE_BAYT };
})(typeof window !== 'undefined' ? window : globalThis);
