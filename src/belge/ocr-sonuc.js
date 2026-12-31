/**
 * OCR dalının sonuç işlemleri (belgeOku → OCR): taranmış sayfaları OCR ile
 * okunan belgenin `veri`sini tamamlar, OCR yapılamadıysa nedenini yazar.
 *
 * OCR'dan gelen değer metin katmanından gelen değer kadar güvenilir değildir;
 * kullanıcıya "tam" denmeden önce belgenin kendi iskeletiyle bir kez daha
 * sınanır:
 *   - çapa denetimi: OCR'lı sayfada görülen her satır çapası ("Beyan",
 *     "Şerh", "İrtifak" hücresi, "(SN:…)" ile başlayan malik/lehtar,
 *     ipotek kutusunun "Alacaklı" başlığı) okunan bir kaydın kaynak kutusuna
 *     düşmeli. Düşmüyorsa o satır okunamamıştır (başlık bozulup bölüm hiç
 *     bulunamadığında da çapalar yerinde durur): takyidat kaybı "tam"
 *     görünmesin;
 *   - değer denetimi: ada/parsel, pay/payda, borç, faiz, blok/kat/giriş gibi
 *     alanlar kalıplarına uymalı ("235282b0.00 TL", "Yıllık 436", "B/3/23"
 *     görüntüden yanlış okunmuştur); kalıba uyan ama hücresi çok düşük
 *     güvenle okunan tapu kaydı değeri de bildirilir ("4555/36434", güven %0);
 *   - sayfa güveni: çok düşükse sayfa yan/ters ya da çok bozuk taranmıştır.
 * Bulgular `denetim.uyarilar`a eklenir ve durum "kismi" olur.
 *
 * Ayrıca: yan/ters taranıp döndürülerek okunan sayfaların kaynak kutuları
 * özgün sayfa çerçevesine çevrilir; OCR'ın noktalama farkıyla ikiye böldüğü
 * aynı şerh satırı tekilleştirilir.
 */
import { anahtar, turNormal } from './ortak.js';
import { kutuGeriDondur } from './ocr.js';
import { KAYIT_ALANLARI } from './webtapu.js';

/** Belge başına en çok bu kadar sayfa OCR'lanır (fazlası uyarıyla atlanır). */
export const OCR_EN_COK_SAYFA = 12;

/**
 * "3. sayfa", "1–2. sayfalar (2 sayfa)", "1, 3. sayfalar"; iyelik ekiyle
 * ("Belgenin …"): "3. sayfası", "1–2. sayfaları (2 sayfa)".
 */
export function sayfaListesi(nolar, iyelik = false) {
  const ek = iyelik ? (nolar.length === 1 ? 'sayfası' : 'sayfaları') : (nolar.length === 1 ? 'sayfa' : 'sayfalar');
  if (nolar.length === 1) return `${nolar[0]}. ${ek}`;
  const ardisik = nolar.every((n, i) => i === 0 || n === nolar[i - 1] + 1);
  return ardisik ? `${nolar[0]}–${nolar[nolar.length - 1]}. ${ek} (${nolar.length} sayfa)` : `${nolar.join(', ')}. ${ek}`;
}

// Cümle sonu noktası (sunucunun kota iletisi gibi dışarıdan gelen metinler için)
const cumle = (s) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

// Denetime uyarı ekler; "tam" belge "kismi" olur ("bos" olduğu gibi kalır)
function uyariEkle(veri, yeni) {
  if (!yeni.length) return veri;
  const uyarilar = [...veri.denetim.uyarilar, ...yeni];
  return { ...veri, denetim: { durum: veri.denetim.durum === 'tam' ? 'kismi' : veri.denetim.durum, uyarilar } };
}

const OCRSUZ_NEDEN = {
  'ocr-kapali': 'OCR kapalı.',
  'ocr-sinir': 'OCR sınırına ulaşıldı; birkaç dakika sonra yeniden deneyin.',
  'ocr-mesgul': 'sunucu şu anda başka taranmış belgeleri okuyor; birkaç dakika sonra yeniden deneyin.',
  'ocr-zaman': 'OCR için ayrılan süre doldu; belgeyi tek başına yeniden yükleyin.',
  'ocr-hata': 'OCR bu belgede çalışamadı.',
};

/**
 * OCR yapılamadı (kapalı, kota, süre, hata): metin katmanının sonucu döner.
 * Tamamı taranmış belgede (metin yok) neden uyarıya eklenir (OCR kapalıysa
 * eskisi gibi yalnızca "metin yok"). Karışık belgede metinli sayfalar okunmuş,
 * taranmış sayfalar okunmamıştır: bu sessiz kalmamalı (taranmış sayfadaki
 * ipotek "kayıt yok" görünürdü), uyarı denetime de girer ve durum "kismi" olur.
 * @param {object} sonuc   belgeCoz çıktısı
 * @param {object} p
 * @param {string} p.kod   ocr-kapali | ocr-sinir | ocr-mesgul | ocr-zaman | ocr-hata
 * @param {string} [p.neden]   kodun yerine kullanılacak açıklama (sunucunun kota iletisi)
 * @param {number[]} p.sayfalar  OCR'lanamayan taranmış sayfalar
 */
export function ocrsuzSonuc(sonuc, { kod, neden = '', sayfalar }) {
  const metinYok = sonuc.veri.denetim.uyarilar.some((u) => u.kod === 'metin-yok');
  if (metinYok && kod === 'ocr-kapali') return sonuc;
  const aciklama = cumle(neden || OCRSUZ_NEDEN[kod] || OCRSUZ_NEDEN['ocr-hata']);
  if (metinYok) {
    return { ...sonuc, uyari: [sonuc.uyari, `Taranmış sayfalar okunamadı: ${aciklama}`].filter(Boolean).join(' ') };
  }
  const mesaj = `Belgenin ${sayfaListesi(sayfalar, true)} taranmış görüntü ve okunmadı: ${aciklama}`
    + ' Bu sayfalardaki kayıtlar (şerh, malik, ipotek) sonuçta yok.';
  return {
    ...sonuc,
    uyari: [sonuc.uyari, mesaj].filter(Boolean).join(' '),
    veri: uyariEkle(sonuc.veri, [{ kod: 'goruntu-okunmadi', mesaj, bolum: 'belge' }]),
  };
}

/**
 * OCR'la okunan belgenin sonucunu tamamlar.
 * @param {object} sonuc  belgeCoz çıktısı (OCR sayfaları yerleştirilmiş belgeden)
 * @param {object} ocr    ocrOku çıktısı { sayfalar, ortalamaGuven, atlanan }
 * @param {object} belge  belgeCoz'a verilen sayfa yapısı (OCR sayfaları dahil)
 */
export function ocrSonucu(sonuc, ocr, belge) {
  const nolar = ocr.sayfalar.map((s) => s.no);
  const ocrSayfasi = new Set(nolar);
  let veri = {
    ...sonuc.veri,
    ocr: { motor: 'tesseract', dil: 'tur', ortalamaGuven: ocr.ortalamaGuven, sayfalar: nolar },
  };
  // Web Tapu belge tarihi küçük puntolu: OCR rakamların arasına boşluk
  // koyabiliyor ("12-3-2025-14:0 5"); biçime oturuyorsa boşluksuz yazılır
  const bt = String(veri.ustBilgi?.belgeTarihi || '').replace(/\s+/g, '');
  if (/^\d{1,2}-\d{1,2}-\d{4}-\d{1,2}:\d{2}$/.test(bt)) veri.ustBilgi = { ...veri.ustBilgi, belgeTarihi: bt };

  // Yan/ters taranıp döndürülerek okunan sayfalar: kaynak kutuları en sonda
  // (denetimlerden sonra; öğeler ve kutular o zamana dek aynı çerçevede) özgün
  // sayfa çerçevesine çevrilir
  const donuk = ocr.sayfalar.filter((s) => s.ocr?.yon);
  const cerceve = (v) => (donuk.length ? cerceveyeDondur(v, donuk) : v);

  const notlar = [];
  if (donuk.length) {
    notlar.push(`${sayfaListesi(donuk.map((s) => s.no))} yan ya da ters taranmış; döndürülerek okundu.`);
  }
  // Güveni çok düşük sayfa: yan/ters (ve döndürme de kurtaramadı) ya da çok bozuk
  // tarama. Neredeyse boş sayfa (yalnızca karekod ve altlık; OCR orada birkaç
  // kırıntı okur) sayılmaz: gerçek bir TAKBİS sayfasında yüzlerce karakter vardır
  const zayif = ocr.sayfalar.filter((s) => s.ocr && s.ocr.karakter >= 150 && s.ocr.guven < 55).map((s) => s.no);
  const zayifMesaj = zayif.length
    ? `${sayfaListesi(zayif)} çok düşük güvenle okundu; sayfa yan ya da ters taranmış, çok bulanık ya da lekeli olabilir. Taramayı düz ve en az 200 dpi ile yineleyin.`
    : '';

  // OCR çalıştı ama sayfada okunabilir yazı yok (boş ya da yazısız tarama):
  // belgeCoz zaten "metin yok" diyor; nedeni OCR notuyla birlikte kalır
  if (veri.denetim.uyarilar.some((u) => u.kod === 'metin-yok')) {
    const uyari = [sonuc.uyari, `OCR denendi (${sayfaListesi(nolar)}) ama okunabilir yazı bulunamadı.`, ...notlar, zayifMesaj]
      .filter(Boolean).join(' ');
    return { ...sonuc, uyari, veri: cerceve(veri) };
  }

  veri = ocrTekillestir(veri);

  const ek = [];
  const sinir = ocr.atlanan.filter((a) => a.neden === 'sinir').map((a) => a.no);
  const sure = ocr.atlanan.filter((a) => a.neden === 'sure').map((a) => a.no);
  const eksik = [];
  if (sinir.length) eksik.push(`OCR en çok ${OCR_EN_COK_SAYFA} sayfa okur; ${sayfaListesi(sinir)} okunmadı.`);
  if (sure.length) eksik.push(`OCR süre sınırı nedeniyle ${sayfaListesi(sure)} okunmadı.`);
  if (eksik.length) ek.push({ kod: 'ocr-eksik', mesaj: eksik.join(' '), bolum: 'belge' });
  if (zayifMesaj) ek.push({ kod: 'ocr-dusuk-guven', mesaj: zayifMesaj, bolum: 'belge' });
  // Tanınmayan biçimde hiçbir bölüm okunmaz (bilerek): çapa ve değer sınamasının anlamı yok
  if (veri.bicim?.id !== 'bilinmiyor') {
    ek.push(...capaDenetimi(veri, belge, ocrSayfasi));
    const deger = degerDenetimi(veri, ocrSayfasi);
    const guven = guvenDenetimi(veri, belge, ocrSayfasi, new Set(deger.map((u) => u.alan)));
    // Uyarı şeması { kod, mesaj, bolum }: iç kullanım için taşınan alan adı atılır
    ek.push(...[...deger, ...guven].map(({ kod, mesaj, bolum }) => ({ kod, mesaj, bolum })));
  }
  veri = uyariEkle(veri, ek);

  const tumu = nolar.length === belge.sayfalar.length;
  const parcalar = [
    tumu
      ? `Belge taranmış görüntü: ${nolar.length} sayfa OCR (optik karakter tanıma) ile okundu, ortalama güven %${ocr.ortalamaGuven}.`
      : `Belgenin ${sayfaListesi(nolar, true)} taranmış görüntü: OCR (optik karakter tanıma) ile okundu, ortalama güven %${ocr.ortalamaGuven}.`,
    'Değerleri belgenin aslıyla karşılaştırın.',
    ...notlar,
    ...eksik,
    zayifMesaj,
  ];
  const supheli = ek.filter((u) => u.kod === 'ocr-supheli-deger' || u.kod === 'ocr-okunmayan-satir').length;
  if (supheli) parcalar.push(`${supheli} değer ya da satır görüntüden emin okunamadı (ayrıntı denetim uyarılarında).`);
  return { ...sonuc, uyari: parcalar.filter(Boolean).join(' '), veri: cerceve(veri) };
}

// ---------------------------------------------------------------------------
// Döndürülmüş sayfalar: kaynak kutuları ve sayfa ölçüleri özgün çerçeveye
// ---------------------------------------------------------------------------
function cerceveyeDondur(veri, donuk) {
  const bilgi = new Map(donuk.map((s) => [s.no, { aci: s.ocr.yon, W: s.ocr.ozgun.genislik, H: s.ocr.ozgun.yukseklik }]));
  const r1 = (n) => Math.round(n * 10) / 10;
  const kutu = (b) => {
    const d = b && bilgi.get(b.s);
    return d ? { ...b, k: kutuGeriDondur(b.k, d.aci, d.W, d.H).map(r1) } : b;
  };
  const kutular = (dizi) => (Array.isArray(dizi) ? dizi.map(kutu) : dizi);
  const kayit = (e) => (e && e.kaynak ? { ...e, kaynak: kutular(e.kaynak) } : e);
  const alanlar = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, kutular(v)]));
  return {
    ...veri,
    sayfalar: veri.sayfalar.map((s) => (bilgi.has(s.no) ? { ...s, genislik: bilgi.get(s.no).W, yukseklik: bilgi.get(s.no).H } : s)),
    kaynak: { ...veri.kaynak, ustBilgi: alanlar(veri.kaynak?.ustBilgi), tapuKayit: alanlar(veri.kaynak?.tapuKayit) },
    tasinmazSerhBeyan: veri.tasinmazSerhBeyan.map(kayit),
    mulkiyet: veri.mulkiyet.map(kayit),
    mulkiyetSerhBeyan: veri.mulkiyetSerhBeyan.map(kayit),
    eklentiler: (veri.eklentiler || []).map(kayit),
    ipotekler: veri.ipotekler.map((i) => {
      const hisseler = (i.hisseler || []).map(kayit);
      return { ...kayit(i), hisseler, hisse: hisseler[0] || null, rehinSerh: (i.rehinSerh || []).map(kayit) };
    }),
  };
}

// ---------------------------------------------------------------------------
// Tekilleştirme: belge aynı satırı iki kez yazmış olabilir (ayrıştırıcı birebir
// aynılarını birleştirir); OCR iki kopyanın noktalamasını farklı okuyunca
// ("....KM ne" ↔ "“KM ne" ↔ "AKM ne") ikisi ayrı kayıt sayılıyordu. Türü,
// tarihi, saati ve yevmiyesi aynı, açıklaması harf/rakam olarak birkaç harf
// farkla aynı iki kayıt tekdir. Aynı yevmiyedeki gerçekten farklı iki kayıt
// (ör. yönetim planı ve kat irtifakı) açıklamada çok farklıdır, birleşmez.
// ---------------------------------------------------------------------------
function ocrTekillestir(veri) {
  const tekil = (dizi) => {
    const out = [];
    for (const e of dizi) {
      const k = anahtar(e.aciklama);
      const i = out.findIndex((o) => o.tur === e.tur && o.tarih === e.tarih && o.saat === e.saat && o.yevmiye === e.yevmiye
        && benzer(anahtar(o.aciklama), k));
      if (i < 0) { out.push(e); continue; }
      // Atılan kopyanın kaynak kutusu kalan kayda eklenir ("kaynağı göster" iki satırı da gösterir)
      if (e.kaynak?.length) out[i] = { ...out[i], kaynak: [...(out[i].kaynak || []), ...e.kaynak] };
    }
    return out;
  };
  return { ...veri, tasinmazSerhBeyan: tekil(veri.tasinmazSerhBeyan), mulkiyetSerhBeyan: tekil(veri.mulkiyetSerhBeyan) };
}

// İki anahtar, uzunluğun %8'i kadar (en az 2) harf farkıyla aynı mı (Levenshtein, sınırlı)
function benzer(a, b) {
  if (a === b) return true;
  const sinir = Math.max(2, Math.floor(0.08 * Math.max(a.length, b.length)));
  if (Math.abs(a.length - b.length) > sinir) return false;
  let onceki = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let enAz = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(onceki[j] + 1, cur[j - 1] + 1, onceki[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      enAz = Math.min(enAz, cur[j]);
    }
    if (enAz > sinir) return false;
    onceki = cur;
  }
  return onceki[b.length] <= sinir;
}

// ---------------------------------------------------------------------------
// Çapa denetimi
// ---------------------------------------------------------------------------
const CAPALAR = [
  { ad: 'şerh/beyan/irtifak satırı', bolum: 'tasinmazSerh', mi: (o) => !!turNormal(o.str) },
  { ad: 'malik/lehtar satırı', bolum: 'mulkiyet', mi: (o) => /^\(SN:\s*\d+\)/.test(o.str) },
  // Web Tapu'da her ipotek kutusu "Alacaklı" sütun başlığını içerir (banka
  // raporunda başlık kutunun üstündedir; orada bankanın kendi sayımı geçerli)
  { ad: 'ipotek kutusu', bolum: 'rehin', mi: (o) => anahtar(o.str) === 'ALACAKLI', bicim: 'webtapu' },
];

function capaDenetimi(veri, belge, ocrSayfasi) {
  // Okunan bütün kayıtların kaynak kutuları (sayfa → kutular)
  const kutular = new Map();
  const ekle = (dizi) => {
    for (const e of dizi || []) for (const b of e?.kaynak || []) {
      if (!b?.k) continue;
      if (!kutular.has(b.s)) kutular.set(b.s, []);
      kutular.get(b.s).push(b.k);
    }
  };
  ekle(veri.tasinmazSerhBeyan); ekle(veri.mulkiyet); ekle(veri.mulkiyetSerhBeyan); ekle(veri.eklentiler);
  ekle(veri.ipotekler);
  for (const i of veri.ipotekler) { ekle(i.hisseler); ekle(i.rehinSerh); }
  const say = new Map(); // çapa adı → { bolum, sayfalar:Set, n }
  for (const s of belge.sayfalar) {
    if (!ocrSayfasi.has(s.no)) continue;
    const sayfaKutulari = kutular.get(s.no) || [];
    for (const o of s.ogeler) {
      const capa = CAPALAR.find((c) => (!c.bicim || c.bicim === veri.bicim?.id) && c.mi(o));
      if (!capa) continue;
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      const kapsandi = sayfaKutulari.some(([x, y, w, h]) => cx >= x - 1 && cx <= x + w + 1 && cy >= y - 1 && cy <= y + h + 1);
      if (kapsandi) continue;
      if (!say.has(capa.ad)) say.set(capa.ad, { bolum: capa.bolum, sayfalar: new Set(), n: 0 });
      const k = say.get(capa.ad);
      k.n++;
      k.sayfalar.add(s.no);
    }
  }
  return [...say.entries()].map(([ad, k]) => ({
    kod: 'ocr-okunmayan-satir',
    bolum: k.bolum,
    mesaj: `Taranmış görüntüde ${k.n} ${ad} görüldü ama okunan kayıtlara girmedi (${sayfaListesi([...k.sayfalar].sort((a, b) => a - b))}); bu satırlar sonuçta eksik olabilir.`,
  }));
}

// ---------------------------------------------------------------------------
// Değer denetimi: OCR'lı sayfadan gelen alanlar kalıplarına uymalı
// ---------------------------------------------------------------------------
const PAY = /^\d+\/\d+$/;
const TUTAR = /^\d+(\.\d+)? TL$/;
const DEGER_KALIPLARI = {
  tapuKayit: [
    ['ilIlce', 'İl/İlçe', /^[^/\d]+\/[^/\d]+$/],
    ['adaParsel', 'Ada/Parsel', PAY],
    ['ciltSayfaNo', 'Cilt/Sayfa No', PAY],
    ['arsaPayPayda', 'Arsa pay/payda', PAY],
    ['atYuzolcum', 'Yüzölçüm', /^\d+([.,]\d+)?$/],
    // Web Tapu: Blok/Kat/Giriş/BBNo dört alandır, boş olanlar arada "//" bırakır
    ['blokKatGiris', 'Blok/Kat/Giriş/BBNo', blokKatGirisMi, 'webtapu'],
  ],
  mulkiyet: [['hisse', 'hisse', PAY]],
  ipotek: [
    ['borc', 'borç', TUTAR],
    // Faizde rakam ya da "%" varsa "%" ve ardından rakam olmalı (model "%36"yı
    // "436" okuyabiliyor; "%17. değişken" lekede "%. değişken" kalabiliyor)
    ['faiz', 'faiz', (v) => !/[\d%]/.test(v) || /%\s*\d/.test(v)],
    ['dereceSira', 'derece/sıra', PAY],
  ],
  hisse: [['hissePayPayda', 'hisse pay/payda', PAY], ['malikBorc', 'malik borcu', TUTAR]],
};

/**
 * Blok/Kat/Giriş/BBNo: dört parça; blok ve giriş kısa (harf/rakam, çoğu kez
 * boş), kat rakam ("3", "9-10") ya da sözcük içerir ("ZEMİN", "ZEMİN+1.BODRUM"),
 * bağımsız bölüm no rakamdır. Model "C/7//32" değerini "C/T//32", "B/6//61"
 * değerini "B/6//N61" okuyabiliyor: tek harflik kat ve harfli bölüm no
 * görüntüden yanlış okunmuştur.
 */
function blokKatGirisMi(v) {
  const p = v.split('/');
  if (p.length !== 4) return false;
  const [blok, kat, giris, bbno] = p.map((x) => x.trim());
  const kisa = /^[0-9A-ZÇĞİÖŞÜ]{0,3}$/;
  const katGecerli = !kat || /^\d+([-+]\d+)*$/.test(kat) || /[A-ZÇĞİÖŞÜ]{3,}/.test(kat);
  return kisa.test(blok) && kisa.test(giris) && katGecerli && /^\d*$/.test(bbno);
}

// Web Tapu tapu kaydında her zaman bulunan alanlar (külliyattaki 207 belgenin hepsinde)
const WEBTAPU_ZORUNLU = ['zeminTipi', 'tasinmazKimlikNo', 'ilIlce', 'kurumAdi', 'mahalleKoy', 'mevkii', 'ciltSayfaNo', 'kayitDurum', 'adaParsel', 'atYuzolcum'];

function degerDenetimi(veri, ocrSayfasi) {
  const out = [];
  const ocrdan = (kaynak) => (kaynak || []).some((b) => ocrSayfasi.has(b?.s));
  const uy = (v, kalip) => (typeof kalip === 'function' ? kalip(v) : kalip.test(v));
  const bicim = veri.bicim?.id;
  const ekle = (bolum, yer, etiket, deger, alan) => out.push({
    kod: 'ocr-supheli-deger',
    bolum,
    mesaj: `${yer}${etiket} "${deger}" beklenen biçimde değil; görüntüden yanlış okunmuş olabilir, belgeyle karşılaştırın.`,
    ...(alan ? { alan } : {}),
  });
  for (const [alan, etiket, kalip, yalniz] of DEGER_KALIPLARI.tapuKayit) {
    const v = veri.tapuKayit?.[alan];
    if (!v || (yalniz && yalniz !== bicim) || !ocrdan(veri.kaynak?.tapuKayit?.[alan])) continue;
    if (!uy(v, kalip)) ekle('tapuKayit', 'Tapu kaydında ', etiket, v, alan);
  }
  // Web Tapu tapu kaydı OCR'lı sayfadan okunduysa her zaman bulunan alanlar eksik olmamalı
  // (ada/parsel ve il/ilçe eksikliğini genel denetim zaten bildiriyor)
  const tk = veri.tapuKayit || {};
  const tkOcr = Object.values(veri.kaynak?.tapuKayit || {}).some((k) => ocrdan(k));
  if (bicim === 'webtapu' && tkOcr && Object.keys(tk).length >= 5) {
    for (const alan of WEBTAPU_ZORUNLU) {
      if (tk[alan] || alan === 'adaParsel' || alan === 'ilIlce') continue;
      out.push({
        kod: 'ocr-supheli-deger', bolum: 'tapuKayit', alan,
        mesaj: `Tapu kaydında ${TAPU_ETIKETI[alan] || alan} görüntüden okunamadı; belgeyle karşılaştırın.`,
      });
    }
  }
  veri.mulkiyet.forEach((m, i) => {
    if (!ocrdan(m.kaynak)) return;
    for (const [alan, etiket, kalip] of DEGER_KALIPLARI.mulkiyet) if (m[alan] && !uy(m[alan], kalip)) ekle('mulkiyet', `${i + 1}. malikte `, etiket, m[alan]);
    // Web Tapu'da edinme hücresi her zaman "sebep tarih yevmiye"dir: tarih ayrılamadıysa
    // (OCR tarihin yanına nokta koymuş: "… 14-02-2018. 7771") sebep, tarih ve yevmiye karışmıştır
    if (bicim === 'webtapu' && !/^\d{1,2}-\d{1,2}-\d{4}$/.test(m.edinmeTarihi || '')) {
      out.push({
        kod: 'ocr-supheli-deger', bolum: 'mulkiyet',
        mesaj: `${i + 1}. malikte edinme tarihi görüntüden ayrılamadı ("${m.edinmeSebebi || ''}"); belgeyle karşılaştırın.`,
      });
    }
  });
  veri.ipotekler.forEach((ip, i) => {
    if (!ocrdan(ip.kaynak)) return;
    for (const [alan, etiket, kalip] of DEGER_KALIPLARI.ipotek) if (ip[alan] && !uy(ip[alan], kalip)) ekle('rehin', `${i + 1}. ipotekte `, etiket, ip[alan]);
    for (const h of ip.hisseler || []) {
      for (const [alan, etiket, kalip] of DEGER_KALIPLARI.hisse) if (h[alan] && !uy(h[alan], kalip)) ekle('rehin', `${i + 1}. ipoteğin hissesinde `, etiket, h[alan]);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Güven denetimi: biçimi doğru ama görüntüden çok düşük güvenle okunmuş tapu
// kaydı değeri. Model bir rakamı fazladan okuyabiliyor ("455/36434" →
// "4555/36434", "110000" → "1100900"); değer kalıba uyar ama Tesseract'ın o
// hücredeki güveni %0–30'dur. Doğru okunan değerlerde güven %75'in üstünde.
// Blok/Kat/Giriş/BBNo hariç: model art arda eğik çizgilerde ("B/3//24")
// doğru okunan değerde bile güveni %12–60'a düşürüyor; o alanı biçim
// denetimi (üç eğik çizgi) ve geometrik "/" düzeltmesi karşılar.
// ---------------------------------------------------------------------------
const GUVEN_DISI = new Set(['blokKatGiris']);
const DUSUK_GUVEN = 60;
const TAPU_ETIKETI = {
  ...Object.fromEntries(KAYIT_ALANLARI),
  ...Object.fromEntries(DEGER_KALIPLARI.tapuKayit.map(([alan, etiket]) => [alan, etiket])),
  zeminNo: 'Zemin No', anaCiltSayfaNo: 'Ana Taşınmaz Cilt/Sayfa No',
};

function guvenDenetimi(veri, belge, ocrSayfasi, zatenUyarilan) {
  const out = [];
  for (const [alan, deger] of Object.entries(veri.tapuKayit || {})) {
    const kutu = veri.kaynak?.tapuKayit?.[alan]?.[0];
    if (!deger || !kutu || !ocrSayfasi.has(kutu.s) || zatenUyarilan.has(alan) || GUVEN_DISI.has(alan)) continue;
    const s = belge.sayfalar.find((x) => x.no === kutu.s);
    const [x, y, w, h] = kutu.k;
    const guvenler = (s?.ogeler || []).filter((o) => {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      return cx >= x - 1 && cx <= x + w + 1 && cy >= y - 1 && cy <= y + h + 1;
    }).map((o) => o.guven).filter((g) => Number.isFinite(g));
    if (!guvenler.length || Math.min(...guvenler) >= DUSUK_GUVEN) continue;
    out.push({
      kod: 'ocr-supheli-deger',
      bolum: 'tapuKayit',
      alan,
      mesaj: `Tapu kaydında ${TAPU_ETIKETI[alan] || alan} "${deger}" görüntüden düşük güvenle okundu (%${Math.round(Math.min(...guvenler))}); belgeyle karşılaştırın.`,
    });
  }
  return out;
}
