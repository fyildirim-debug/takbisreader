/**
 * Takma ad üreteci ve eşleme defteri.
 *
 * Kurallar:
 *  - Aynı gerçek değer belge içinde HER YERDE aynı sahte değere dönüşür
 *    (ayrıştırıcının çapraz başvuruları — ör. malik adının kısıtlı malik
 *    sütununda yeniden geçmesi — bozulmasın).
 *  - Sahte değer orijinalle AYNI uzunluktadır: hücre taşmaz, satır kırılması
 *    değişmez ve TJ ofsetleri karakter karakter eşlenebilir.
 *  - Eşleme birebirdir (iki farklı gerçek değer aynı sahteye düşmez); yoksa
 *    ayrıştırıcının tekilleştirmesi iki kaydı bire indirebilirdi.
 *  - Sahte değer, belgedeki hiçbir özgün belirteçle çakışmaz.
 *  - Varsayılan tohum rastgeledir: aynı belge iki kez anonimleştirilirse
 *    farklı takma adlar çıkar; böylece kopyadan geriye sözlük saldırısıyla
 *    gerçek ada ulaşılamaz. Tekrarlanabilirlik gerekiyorsa --tohum verilir.
 */
import crypto from 'crypto';
import { ust, alt, AD_HAVUZU, YER_HAVUZU } from './sozluk.mjs';

// Belirteç: harf/rakam dizisi; aralarında . ' ’ / - ve (yalnızca rakamlar
// arasında) : bağlayıcı olabilir. "K.ÖRNEKKÖY", "06-05-2019", "101/7",
// "16:11" tek belirteç; "KN:2080..." iki belirteç ("KN", "2080...").
export const BELIRTEC = /[\p{L}\p{N}]+(?:(?:[.'’/-]|(?<=\p{N}):(?=\p{N}))[\p{L}\p{N}]+)*/gu;

export function belirtecler(metin) {
  const out = [];
  for (const m of String(metin).matchAll(BELIRTEC)) out.push({ bas: m.index, son: m.index + m[0].length, t: m[0] });
  return out;
}

const SESSIZ = 'BCÇDFGĞHKLMNPRSŞTVYZ';
const SESLI = 'AEIİOÖUÜ';
const RAKAM = '0123456789';
const ASCII_BUYUK = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ASCII_KUCUK = 'abcdefghijkmnpqrstuvwxyz';
// Doğrulama kodunda bütün ASCII harfler: en dar harfler (I, l) de aday olsun
const KOD_BUYUK = ASCII_BUYUK + 'IO';
const KOD_KUCUK = ASCII_KUCUK + 'lo';

// Tohumlanabilir sözde rastgele üreteç (mulberry32)
function uretec(tohum) {
  let h = crypto.createHash('sha256').update(String(tohum)).digest().readUInt32LE(0);
  return () => {
    h |= 0; h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Büyük/küçük harf kalıbını korur: "AHMET" -> "KEREM", "Ahmet" -> "Kerem"
export function kalibaUydur(ornek, sahte) {
  const harfler = [...ornek].filter((c) => /\p{L}/u.test(c));
  if (!harfler.length) return sahte;
  const hepsiBuyuk = harfler.every((c) => c === ust(c) && c !== alt(c));
  const hepsiKucuk = harfler.every((c) => c === alt(c) && c !== ust(c));
  if (hepsiBuyuk) return ust(sahte);
  if (hepsiKucuk) return alt(sahte);
  // Baş harf büyük, gerisi küçük (Title)
  const s = [...alt(sahte)];
  if (s.length) s[0] = ust(s[0]);
  return s.join('');
}

export class TakmaAd {
  /**
   * @param tohum  verilirse aynı girdi aynı takma adları üretir
   * @param olcu   (metin) => em cinsinden genişlik; verilirse genişliği
   *               özgüne en yakın takma ad seçilir (kopyada yerleşim ve yeni
   *               motorun öğe birleştirmesi değişmesin diye)
   */
  constructor({ tohum, olcu } = {}) {
    this.olcu = olcu || null;
    this.tohum = tohum ?? crypto.randomBytes(16).toString('hex');
    this.rnd = uretec(this.tohum);
    this.kelime = new Map(); // BÜYÜK özgün belirteç -> BÜYÜK sahte
    this.sayi = new Map(); // "1389" -> "7204"
    this.kod = new Map(); // doğrulama kodu
    this.birlesik = new Map(); // "636/1" -> "471/7" (tam belirteç)
    this.altDize = new Map(); // gömülü yer adı: "ÖRNEKKÖY" ("TMÖRNEKKÖY" içinde)
    this.kullanilan = new Set(); // üretilmiş sahte değerler (büyük harf)
    this.sayiKullanilan = new Set(); // üretilmiş sahte numaralar
    this.ozgun = new Set(); // belgedeki tüm özgün belirteçler (büyük harf)
    this.korunan = new Set(); // asla değiştirilmeyecek kelimeler (büyük harf)
  }

  secim(dizi) { return dizi[Math.floor(this.rnd() * dizi.length)]; }

  /** Belgenin tüm özgün belirteçlerini tanıt (sahte değer bunlarla çakışmasın). */
  ozgunleriTanit(metin) {
    for (const b of belirtecler(metin)) {
      this.ozgun.add(ust(b.t));
      for (const p of b.t.split(/[.'’/:-]/)) if (p) this.ozgun.add(ust(p));
    }
  }

  bos(aday) {
    const u = ust(aday);
    return !this.kullanilan.has(u) && !this.ozgun.has(u) && !this.korunan.has(u);
  }

  // Aynı uzunlukta sahte kelime: önce havuzdan (genişliği yakın olanlar),
  // yoksa hece üreteciyle (adaylar arasından genişliği en yakın olan)
  sahteKelime(uzunluk, hedef = 0, tur = 'ad') {
    const olc = this.olcu && hedef ? this.olcu : null;
    const yakinlik = (a) => (olc ? Math.abs(olc(a) - hedef) / hedef : 0);
    const sec = (adaylar) => {
      const uygun = adaylar.filter((a) => this.bos(a));
      if (!uygun.length) return null;
      if (!olc) return this.secim(uygun);
      const sirali = uygun.map((a) => [a, yakinlik(a)]).filter(([, f]) => f < 0.08).sort((x, y) => x[1] - y[1]);
      return sirali.length ? this.secim(sirali.slice(0, 4).map(([a]) => a)) : null;
    };
    const havuzlar = tur === 'yer' ? [YER_HAVUZU, AD_HAVUZU] : [AD_HAVUZU];
    // 1) Havuzdan aynı uzunlukta bir kelime
    for (const h of havuzlar) {
      const s = sec(h.filter((a) => [...a].length === uzunluk));
      if (s) return s;
    }
    // 2) Uzun adlar için iki havuz kelimesinin birleşimi ("KARA" + "DEREBOYU")
    const ana = havuzlar[0];
    const birlesikler = [];
    for (let deneme = 0; deneme < 400 && birlesikler.length < 40; deneme++) {
      const a = this.secim(ana), b = this.secim(ana);
      if ([...a].length + [...b].length === uzunluk && a !== b) birlesikler.push(a + b);
    }
    const s2 = sec(birlesikler);
    if (s2) return s2;
    // 3) Okunabilir hece üreteci (ünsüz-ünlü sırası)
    let en = null, enFark = Infinity;
    for (let deneme = 0; deneme < 200; deneme++) {
      let s = '';
      let sesli = this.rnd() < 0.3;
      for (let i = 0; i < uzunluk; i++) {
        s += this.secim(sesli ? SESLI : SESSIZ);
        sesli = !sesli;
      }
      if (!this.bos(s)) continue;
      if (!olc) return s;
      const f = Math.abs(olc(s) - hedef);
      if (f < enFark) { en = s; enFark = f; }
      if (deneme > 60 && en) break;
    }
    if (en) return en;
    throw new Error(`Sahte kelime üretilemedi (uzunluk ${uzunluk})`);
  }

  /** Tek bir kelime belirteci (harflerden oluşan parça) için sahte değer. */
  kelimeEsle(parca, tur = 'ad') {
    const anahtar = ust(parca);
    if (this.korunan.has(anahtar)) return parca;
    const uz = [...parca].length;
    let sahte = this.kelime.get(anahtar);
    if (!sahte) {
      if (uz === 1) {
        // Tek harf yalnızca bileşik belirteç içinde değişir ("K.ÖRNEKKÖY");
        // tek başına eşlenmez, yoksa her "A" (ör. "A.Ş.") bozulurdu.
        do { sahte = this.secim(SESSIZ + SESLI); } while (sahte === anahtar);
        return kalibaUydur(parca, sahte);
      }
      sahte = this.sahteKelime(uz, this.olcu ? this.olcu(anahtar) : 0, tur);
      this.kelime.set(anahtar, sahte);
      this.kullanilan.add(sahte);
    }
    const sonuc = kalibaUydur(parca, sahte);
    // Büyük/küçük dönüşümü uzunluğu değiştiremez (ör. Almanca ß); değiştirirse
    // kalıpsız büyük harf sürümü kullanılır.
    return [...sonuc].length === uz ? sonuc : sahte;
  }

  /** Bileşik ya da düz kelime belirteci: harf parçaları tek tek eşlenir. */
  belirtecEsle(t, tur = 'ad') {
    if (/^\p{L}+$/u.test(t)) return this.kelimeEsle(t, tur);
    const anahtar = ust(t);
    if (this.birlesik.has(anahtar)) return kalibaUydur(t, this.birlesik.get(anahtar));
    const sahte = t.replace(/\p{L}+/gu, (p) => this.kelimeEsle(p, tur)).replace(/\p{N}+/gu, (n) => this.sayiEsle(n));
    this.birlesik.set(anahtar, ust(sahte));
    this.kullanilan.add(ust(sahte));
    return sahte;
  }

  /** Aynı basamak sayısında sahte numara. Sıfır(lar) olduğu gibi kalır. */
  sayiEsle(n) {
    if (/^0+$/.test(n)) return n;
    let sahte = this.sayi.get(n);
    if (sahte) return sahte;
    for (let deneme = 0; deneme < 500; deneme++) {
      let s = '';
      for (let i = 0; i < n.length; i++) {
        // İlk hane sıfır değilse sıfır olmasın: uzunluk ve biçim korunur, tek
        // haneli cilt/parsel de "0" (yok) anlamına dönmez
        const havuz = i === 0 && n[0] !== '0' ? '123456789' : RAKAM;
        s += this.secim(havuz);
      }
      // Kısa numaralar (ada, parsel, cilt) belgedeki başka sayılarla zaten
      // çakışır; onlarda yalnızca eşlemenin birebirliği aranır.
      const uygun = n.length <= 3 ? !this.sayiKullanilan.has(s) : this.bos(s);
      if (s !== n && uygun) { sahte = s; break; }
    }
    if (!sahte) throw new Error(`Sahte numara üretilemedi (${n.length} hane)`);
    this.sayi.set(n, sahte);
    this.sayiKullanilan.add(sahte);
    this.kullanilan.add(sahte);
    return sahte;
  }

  /**
   * Doğrulama kodu: her karakter kendi sınıfında (rakam, büyük, küçük harf)
   * rastgele. Ölçü verildiyse her karakter, genişliği özgününe en yakın
   * birkaç aday arasından seçilir: kod serbest metnin içindedir ve kopyada
   * harf harf ayrı bölümlere yazılır; dar bir harfin ("I") yerine geniş bir
   * harf ("G") gelirse bölüm özgün yerine sığmaz.
   */
  kodEsle(k) {
    let sahte = this.kod.get(k);
    if (sahte) return sahte;
    const havuz = (c) => (/[0-9]/.test(c) ? RAKAM : /[A-Z]/.test(c) ? KOD_BUYUK : /[a-z]/.test(c) ? KOD_KUCUK : null);
    const karakter = (c) => {
      const h = havuz(c);
      if (!h) return c;
      if (!this.olcu) return this.secim(h);
      const w = this.olcu(c);
      const sirali = [...h].map((a) => [a, Math.abs(this.olcu(a) - w)]).sort((x, y) => x[1] - y[1]);
      const yakin = sirali.filter(([, f]) => f <= sirali[0][1] + 0.06);
      return this.secim((yakin.length >= 3 ? yakin : sirali.slice(0, 3)).map(([a]) => a));
    };
    for (let deneme = 0; deneme < 100 && (!sahte || sahte === k); deneme++) sahte = [...k].map(karakter).join('');
    if (!sahte || sahte === k) throw new Error('Sahte doğrulama kodu üretilemedi');
    this.kod.set(k, sahte);
    this.kullanilan.add(ust(sahte));
    return sahte;
  }

  /** "636/1" gibi bileşik numara: her sayı parçası eşlenir, tam hâli de kaydedilir. */
  birlesikSayiEsle(t) {
    const sahte = t.replace(/\d+/g, (n) => this.sayiEsle(n));
    if (sahte !== t) this.birlesik.set(ust(t), ust(sahte));
    return sahte;
  }

  /**
   * Önceki bir eşlemeyi (dokum() çıktısı) yükler. Araç iyileşince aynı belgenin
   * kopyası yeniden üretilirken takma adlar değişmesin diye: golden ve testler
   * yalnızca düzelen yerde ayrışır. Eşlemede olmayan yeni değerler yine üretilir
   * ve yüklenen takma adlarla çakışmaz.
   */
  yukle(dokum) {
    const ekle = (hedef, kaynak) => { for (const [k, v] of Object.entries(kaynak || {})) hedef.set(k, String(v)); };
    ekle(this.kelime, dokum.kelime);
    ekle(this.sayi, dokum.sayi);
    ekle(this.kod, dokum.kod);
    ekle(this.birlesik, dokum.birlesik);
    ekle(this.altDize, dokum.altDize);
    for (const v of this.kelime.values()) this.kullanilan.add(ust(v));
    for (const v of this.sayi.values()) { this.sayiKullanilan.add(v); this.kullanilan.add(v); }
    for (const v of this.kod.values()) this.kullanilan.add(ust(v));
    for (const v of this.birlesik.values()) this.kullanilan.add(ust(v));
    return this;
  }

  /** Eşlemenin dökümü (yalnızca --harita ile, depo dışına yazılır). */
  dokum() {
    return {
      tohum: this.tohum,
      kelime: Object.fromEntries(this.kelime),
      sayi: Object.fromEntries(this.sayi),
      kod: Object.fromEntries(this.kod),
      birlesik: Object.fromEntries(this.birlesik),
      altDize: Object.fromEntries(this.altDize),
    };
  }
}
