/**
 * Banka TAKBİS raporu: Garanti BBVA "TAŞINMAZA AİT TAPU KAYDI" (dikey A4).
 *
 * Web Tapu'dan farklı bir şablondur:
 *   - üstte "Raporlayan | Tarih / Saat | Başvuru No" ızgarası ve dört sütunlu
 *     etiket/değer tapu kaydı (etiketler iki noktasız; "Sayfa No" iki kez geçer:
 *     sol çiftte taşınmazın, sağ çiftte ana taşınmazın sayfası);
 *   - şerh/beyan TEK tabloda (Ş/B/İ | Açıklama | Malik / Lehdar | Tarih | Yevmiye),
 *     "Serh" hücre içinde dikey ortalı, tarih yyyy-aa-gg;
 *   - mülkiyet tablosu başlığı ızgaranın içinde; malik adı sayfa sınırında bölünür;
 *   - "İpotek" ve "İpoteğin Konulduğu Hisse Bilgisi" ayrı tablolar; sayılar
 *     ondalıklı ("3.000 / 48.000" = 3/48, "2500000.00000").
 * Çıktı Web Tapu ile aynı şemadadır; değer biçimleri eski ayrıştırıcıyla aynıdır.
 */
import {
  anahtar, bosluk, kutu, kutulariBirlestir, turNormal, tarihEki, gunAyYil,
  snAyir, bankaSayi, bankaPay, bankaBorc, bankaKisi, tireBos, tekilKaynakli,
} from './ortak.js';
import { metinSatirlari, izgaralar, bantlar, tabloBul, tabloKur, ortaX, ortaY } from './tablo.js';

export const BASLIK = 'TAŞINMAZA AİT TAPU KAYDI';

// Haciz, satış, konkordato gibi kayıtlar Web Tapu'da mülkiyet hanesindedir;
// banka raporu hepsini tek tabloda verdiği için içerikten ayırıyoruz.
const MULKIYETE_AIT = /Haci[zs]|Haczi|satışına|konkordato|tedbir|iflas|Rehin|İpoteğin paraya/i;

// `kod: true`: tarih/yevmiye/pay/tutar sütunu; hücre satırları ayraçta
// bölündüyse boşluksuz birleşir ("2024-05-" + "06" → "2024-05-06")
const SBI_SUTUNLARI = [
  { ad: 'tur', etiket: 'Ş/B/İ' },
  { ad: 'aciklama', etiket: 'Açıklama' },
  { ad: 'lehtar', etiket: ['Malik / Lehdar', 'Malik / Lehtar'] },
  { ad: 'tarih', etiket: 'Tarih', kod: true },
  { ad: 'yevmiye', etiket: 'Yevmiye', kod: true },
];
const MULKIYET_SUTUNLARI = [
  { ad: 'malik', etiket: 'Malik' },
  { ad: 'hisse', etiket: 'Hisse Pay / Payda', kod: true },
  { ad: 'edinme', etiket: 'Edinme Sebebi' },
  { ad: 'tarih', etiket: 'Tarih', kod: true },
  { ad: 'yevmiye', etiket: 'Yevmiye', kod: true },
];
const IPOTEK_SUTUNLARI = [
  { ad: 'alacakli', etiket: 'Alacaklı' },
  { ad: 'borc', etiket: 'Borç', kod: true },
  { ad: 'derece', etiket: 'Derece', kod: true },
  { ad: 'tarih', etiket: 'Tesis Tarih', kod: true },
  { ad: 'yevmiye', etiket: 'Yevmiye', kod: true },
];
const HISSE_SUTUNLARI = [
  { ad: 'tasinmaz', etiket: 'Taşınmaz' },
  { ad: 'hisse', etiket: 'Hisse Pay / Payda', kod: true },
  { ad: 'borcluMalik', etiket: 'Borçlu Malik' },
  { ad: 'tarih', etiket: 'Tescil Tarih', kod: true },
  { ad: 'yevmiye', etiket: 'Yevmiye', kod: true },
];

// Etiket/değer çiftleri; "Sayfa No" sağ çiftte ana taşınmazındır.
const KAYIT_ETIKETLERI = {
  sol: {
    'ZEMİNTİPİ': 'zeminTipi', 'ZEMİNNO': 'zeminNo', 'İLİLÇE': 'ilIlce', 'KURUMADI': 'kurumAdi',
    'MAHALLEKÖYADI': 'mahalleKoy', 'MEVKİİ': 'mevkii', 'CİLTNO': 'cilt', 'SAYFANO': 'sayfa',
    'ADA': 'ada', 'PARSEL': 'parsel',
  },
  sag: {
    'YÜZÖLÇÜMÜ': 'yuzolcum', 'BLOKNO': 'blok', 'KATNO': 'kat', 'GİRİŞNO': 'giris',
    'BAĞIMSIZBÖLÜMNO': 'bbNo', 'ARSAPAYPAYDA': 'arsaPay', 'BAĞIMSIZBÖLÜMNİTELİK': 'bbNitelik',
    'ANATAŞINMAZNİTELİK': 'anaNitelik', 'ANATAŞINMAZCİLTNO': 'anaCilt', 'SAYFANO': 'anaSayfa',
  },
};

/** Biçim algılama puanı (0..1) */
export function algila(belge) {
  const anahtarlar = new Set();
  for (const s of belge.sayfalar.slice(0, 2)) for (const o of s.ogeler) anahtarlar.add(anahtar(o.str));
  const isaretler = ['TAŞINMAZAAİTTAPUKAYDI', 'RAPORLAYAN', 'TARİHSAAT', 'BAŞVURUNO', 'ZEMİNNO', 'ANATAŞINMAZCİLTNO'];
  return isaretler.filter((k) => anahtarlar.has(k)).length / isaretler.length;
}

export function ayristir(belge) {
  const sayfalar = belge.sayfalar.map((s) => ({ ...s, izgaralar: izgaralar(s.cizgiler) }));
  // Bölüm sınırları: tablo içindeki başlık hücreleri
  const isaret = (k) => {
    for (const s of sayfalar) {
      const o = s.ogeler.filter((x) => anahtar(x.str) === k).sort((a, b) => a.y - b.y)[0];
      if (o) return { sayfa: s.no, ust: o.y, alt: o.y + o.h, oge: o };
    }
    return null;
  };
  const kayitBas = isaret(anahtar(BASLIK));
  const sbiBas = isaret('ŞBİ');
  const mulkBas = isaret('MÜLKİYETBİLGİLERİ');
  const ipotekBas = isaret('İPOTEK');
  const sonNokta = { sayfa: Infinity, ust: Infinity };
  const bolge = (bas, son) => bolgeKur(sayfalar, bas, son || sonNokta);

  const { ustBilgi, kaynak: ustKaynak } = ustBilgiOku(sayfalar);
  const { tapuKayit, kaynak: kayitKaynak } = tapuKayitOku(sayfalar, kayitBas, sbiBas);

  const sayim = { tapuKayit: { baslik: !!kayitBas } };
  // Şerh/beyan tablosu: Ş/B/İ başlığından mülkiyet başlığına kadar
  const sbi = serhOku(sayfalar, sbiBas ? bolge({ sayfa: sbiBas.sayfa, alt: sbiBas.ust - 1 }, mulkBas || ipotekBas) : null);
  sayim.tasinmazSerh = sbi.sayim;
  const mulk = mulkiyetOku(sayfalar, mulkBas ? bolge(mulkBas, ipotekBas) : null);
  sayim.mulkiyet = mulk.sayim;
  const rehin = ipotekOku(sayfalar, ipotekBas ? bolge({ sayfa: ipotekBas.sayfa, alt: ipotekBas.ust - 1 }, null) : null);
  sayim.rehin = rehin.sayim;

  const tumSerh = sbi.kayitlar;
  return {
    ustBilgi,
    tapuKayit,
    tasinmazSerhBeyan: tumSerh.filter((e) => !MULKIYETE_AIT.test(e.aciklama)),
    mulkiyet: mulk.kayitlar,
    mulkiyetSerhBeyan: tumSerh.filter((e) => MULKIYETE_AIT.test(e.aciklama)),
    ipotekler: rehin.kayitlar,
    kaynak: { ustBilgi: ustKaynak, tapuKayit: kayitKaynak },
    hamMetin: { tasinmazSerh: sbi.ham, mulkiyet: mulk.ham, mulkiyetSerh: '', rehin: rehin.ham },
    _sayim: sayim,
  };
}

function bolgeKur(sayfalar, bas, son) {
  const parcalar = [];
  for (const s of sayfalar) {
    if (s.no < bas.sayfa || s.no > son.sayfa) continue;
    const y0 = s.no === bas.sayfa ? bas.alt : 0;
    const y1 = s.no === son.sayfa ? son.ust : s.yukseklik;
    if (y1 > y0) parcalar.push({ sayfa: s.no, y0, y1 });
  }
  return parcalar;
}

// ---------------------------------------------------------------------------
// Üst bilgi: "Raporlayan | Tarih / Saat | Başvuru No" başlık bandı ve altındaki değerler
// ---------------------------------------------------------------------------
function ustBilgiOku(sayfalar) {
  const ustBilgi = { kaynak: 'Banka TAKBİS raporu' };
  const kaynak = {};
  const s = sayfalar[0];
  if (!s) return { ustBilgi, kaynak };
  for (const g of s.izgaralar) {
    const b = bantlar(g, s.ogeler);
    const i = b.findIndex((x) => x.hucreler.some((c) => anahtar(c.metin) === 'TARİHSAAT'));
    if (i < 0 || !b[i + 1]) continue;
    b[i].hucreler.forEach((c, j) => {
      const deger = b[i + 1].hucreler[j];
      if (!deger) return;
      const k = anahtar(c.metin);
      const kutusu = kutu(s.no, deger.x0, deger.y0, deger.x1 - deger.x0, deger.y1 - deger.y0);
      if (k === 'TARİHSAAT') {
        const m = deger.metin.match(/(\d{4}-\d{2}-\d{2})\s*\/\s*(\d{2}:\d{2}:\d{2})/);
        if (m) { ustBilgi.belgeTarihi = `${gunAyYil(m[1])} ${m[2]}`; kaynak.belgeTarihi = [kutusu]; }
      } else if (k === 'RAPORLAYAN' && tireBos(deger.metin)) {
        ustBilgi.raporlayan = tireBos(deger.metin); kaynak.raporlayan = [kutusu];
      } else if (k === 'BAŞVURUNO' && tireBos(deger.metin)) {
        ustBilgi.basvuruNo = tireBos(deger.metin); kaynak.basvuruNo = [kutusu];
      }
    });
    break;
  }
  return { ustBilgi, kaynak };
}

// ---------------------------------------------------------------------------
// Tapu kaydı: dört sütunlu etiket/değer bantları
// ---------------------------------------------------------------------------
function tapuKayitOku(sayfalar, kayitBas, sbiBas) {
  const v = {};
  const kutular = {};
  if (kayitBas) {
    const s = sayfalar.find((x) => x.no === kayitBas.sayfa);
    const altSinir = sbiBas && sbiBas.sayfa === s.no ? sbiBas.ust : s.yukseklik;
    for (const g of s.izgaralar) {
      for (const b of bantlar(g, s.ogeler)) {
        if (b.y0 < kayitBas.alt - 1 || b.y1 > altSinir + 1) continue;
        const h = b.hucreler;
        for (let j = 0; j + 1 < h.length; j += 2) {
          const taraf = j === 0 ? 'sol' : 'sag';
          const alan = KAYIT_ETIKETLERI[taraf][anahtar(h[j].metin)];
          if (!alan || alan in v) continue;
          v[alan] = h[j + 1].metin;
          kutular[alan] = kutu(s.no, h[j + 1].x0, h[j + 1].y0, h[j + 1].x1 - h[j + 1].x0, h[j + 1].y1 - h[j + 1].y0);
        }
      }
    }
  }
  // Eski ayrıştırıcıyla aynı birleştirme kuralları
  const r = {};
  const kaynak = {};
  const koy = (k, val, ...alanlar) => {
    if (!val) return;
    r[k] = val;
    const b = alanlar.map((a) => kutular[a]).filter(Boolean);
    if (b.length) kaynak[k] = b;
  };
  koy('zeminTipi', v.zeminTipi, 'zeminTipi');
  koy('zeminNo', v.zeminNo, 'zeminNo');
  koy('ilIlce', (v.ilIlce || '').replace(/\s*\/\s*/g, '/'), 'ilIlce');
  koy('kurumAdi', v.kurumAdi, 'kurumAdi');
  koy('mahalleKoy', v.mahalleKoy, 'mahalleKoy');
  koy('mevkii', v.mevkii, 'mevkii');
  if (v.cilt || v.sayfa) koy('ciltSayfaNo', `${v.cilt || ''}/${v.sayfa || ''}`, 'cilt', 'sayfa');
  if (v.ada || v.parsel) koy('adaParsel', `${v.ada || ''}/${v.parsel || ''}`, 'ada', 'parsel');
  koy('atYuzolcum', bankaSayi(v.yuzolcum), 'yuzolcum');
  koy('bbNitelik', v.bbNitelik, 'bbNitelik');
  if (v.blok || v.kat || v.bbNo) {
    koy('blokKatGiris', [v.blok, v.kat, v.giris, v.bbNo].map((x) => x || '').join('/'), 'blok', 'kat', 'giris', 'bbNo');
  }
  koy('arsaPayPayda', bankaPay(v.arsaPay), 'arsaPay');
  koy('anaTasinmazNitelik', v.anaNitelik, 'anaNitelik');
  if (v.anaCilt || v.anaSayfa) koy('anaCiltSayfaNo', `${v.anaCilt || ''}/${v.anaSayfa || ''}`, 'anaCilt', 'anaSayfa');
  return { tapuKayit: r, kaynak };
}

const hamSatir = (sutunlar, h) => sutunlar.map((c) => h[c.ad ?? c.etiket] || '').join(' | ');

// ---------------------------------------------------------------------------
// Şerh / beyan tablosu
// ---------------------------------------------------------------------------
function serhOku(sayfalar, bolge) {
  const sayim = { baslik: !!bolge, capa: 0, kayit: 0 };
  const t = tabloBul(sayfalar, bolge, SBI_SUTUNLARI);
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = [t.baslik.metin];
  const kayitlar = [];
  for (const r of tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'tur', capaMi: (m) => !!turNormal(m) })) {
    ham.push(hamSatir(t.sutunlar, r.hucreler));
    const h = r.hucreler;
    const tur = turNormal(h.tur);
    if (!tur) continue;
    const iso = (h.tarih || '').match(/\d{4}-\d{2}-\d{2}/);
    const tarih = iso ? gunAyYil(iso[0]) : '';
    const yevmiye = ((h.yevmiye || '').match(/\d+/) || [''])[0];
    const malik = tireBos(h.lehtar);
    const aciklama = bosluk(h.aciklama);
    if (!aciklama) continue;
    const e = {
      tur,
      aciklama: tarihEki(aciklama, tarih, yevmiye),
      sablon: '',
      kisitliMalik: malik,
      kurum: '',
      tarih,
      saat: '',
      yevmiye,
    };
    if (malik) e.lehtar = malik;
    e.kaynak = r.kaynak;
    kayitlar.push(e);
  }
  const turSutun = t.sutunlar.find((c) => c.ad === 'tur');
  for (const p of t.parcalar) {
    sayim.capa += metinSatirlari(p.ogeler.filter((o) => ortaX(o) >= turSutun.x0 && ortaX(o) <= turSutun.x1))
      .filter((s) => turNormal(s.ogeler.map((o) => o.str).join(' '))).length;
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.tur}|${e.aciklama}|${e.yevmiye}|${e.kisitliMalik}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

// ---------------------------------------------------------------------------
// Mülkiyet
// ---------------------------------------------------------------------------
function mulkiyetOku(sayfalar, bolge) {
  const sayim = { baslik: !!bolge, capa: 0, kayit: 0 };
  const t = tabloBul(sayfalar, bolge, MULKIYET_SUTUNLARI);
  if (!t) return { kayitlar: [], ham: '', sayim };
  const ham = ['MÜLKİYET BİLGİLERİ', t.baslik.metin];
  const kayitlar = [];
  const snMi = (m) => /^\(SN:\s*\d+\)/.test(m || '');
  for (const r of tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa: 'malik', capaMi: snMi })) {
    ham.push(hamSatir(t.sutunlar, r.hucreler));
    const h = r.hucreler;
    const { sn, ad } = snAyir(h.malik);
    if (!sn) continue;
    const malik = bankaKisi(ad);
    let adSoyad = malik, babaAdi = '';
    const p = malik.split(/\s+:\s+/);
    if (p.length === 2) { adSoyad = p[0].trim(); babaAdi = p[1].trim(); }
    const iso = (h.tarih || '').match(/\d{4}-\d{2}-\d{2}/);
    kayitlar.push({
      sistemNo: '',
      sn,
      malik,
      adSoyad,
      babaAdi,
      hisse: bankaPay(h.hisse),
      metrekare: '',
      toplamMetrekare: '',
      edinmeSebebi: bosluk(h.edinme),
      edinmeTarihi: iso ? gunAyYil(iso[0]) : '',
      edinmeYevmiye: ((h.yevmiye || '').match(/\d+/) || [''])[0],
      kaynak: r.kaynak,
    });
  }
  // Malik sütunu bulunamadıysa (bozuk ya da beklenmedik tablo) çapa sayımı yapılmaz; denetim
  // kayıt sayısıyla yetinir. Eskiden burada TypeError ile bütün belge düşüyordu.
  const malikSutun = t.sutunlar.find((c) => c.ad === 'malik');
  if (malikSutun) {
    for (const p of t.parcalar) {
      sayim.capa += p.ogeler.filter((o) => ortaX(o) >= malikSutun.x0 && ortaX(o) <= malikSutun.x1 && snMi(o.str)).length;
    }
  }
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.sn}|${e.hisse}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

// ---------------------------------------------------------------------------
// İpotek ve ipoteğin konulduğu hisse
// ---------------------------------------------------------------------------
function ipotekOku(sayfalar, bolge) {
  const sayim = { baslik: !!bolge, capa: 0, kayit: 0 };
  if (!bolge) return { kayitlar: [], ham: '', sayim };
  const kayitlar = [];
  const ham = [];
  // Her "İpotek" tablosu ve onu izleyen "İpoteğin Konulduğu Hisse Bilgisi" tablosu
  for (const p of bolge) {
    const s = sayfalar.find((x) => x.no === p.sayfa);
    const ogeler = s.ogeler.filter((o) => ortaY(o) >= p.y0 && ortaY(o) <= p.y1);
    const basliklar = ogeler
      .filter((o) => ['İPOTEK', anahtar('İpoteğin Konulduğu Hisse Bilgisi')].includes(anahtar(o.str)))
      .sort((a, b) => a.y - b.y);
    for (const b of basliklar) {
      const ipotekMi = anahtar(b.str) === 'İPOTEK';
      if (ipotekMi) sayim.capa++;
      // Başlık satırının altından bir sonraki başlığa/bölge sonuna kadar
      const sonraki = basliklar.find((x) => x.y > b.y + 1);
      const altBolge = [{ sayfa: s.no, y0: b.y + b.h, y1: sonraki ? sonraki.y : p.y1 }];
      const t = tabloBul(sayfalar, altBolge, ipotekMi ? IPOTEK_SUTUNLARI : HISSE_SUTUNLARI);
      if (!t) continue;
      ham.push(bosluk(b.str), t.baslik.metin);
      const capa = ipotekMi ? 'alacakli' : 'hisse';
      const capaMi = ipotekMi ? (m) => /^\(SN:/.test(m || '') : (m) => /\d/.test(m || '');
      for (const r of tabloKur({ parcalar: t.parcalar, sutunlar: t.sutunlar, capa, capaMi })) {
        ham.push(hamSatir(t.sutunlar, r.hucreler));
        const h = r.hucreler;
        const iso = (h.tarih || '').match(/\d{4}-\d{2}-\d{2}/);
        const tarih = iso ? gunAyYil(iso[0]) : '';
        const yevmiye = ((h.yevmiye || '').match(/\d+/) || [''])[0];
        if (ipotekMi) {
          const { ad } = snAyir(h.alacakli);
          const derece = ((h.derece || '').match(/\d+/) || [''])[0];
          kayitlar.push({
            alacakli: bankaKisi(ad),
            musterek: '',
            borc: bankaBorc(h.borc),
            faiz: '',
            dereceSira: derece ? `${derece}/0` : '',
            sure: '',
            kurum: '',
            tarih,
            saat: '',
            yevmiye,
            hisse: null,
            hisseler: [],
            rehinSerh: [],
            kaynak: r.kaynak,
          });
        } else if (kayitlar.length) {
          const hs = {
            tasinmaz: bosluk(h.tasinmaz),
            hissePayPayda: bankaPay(h.hisse),
            borcluMalik: bankaKisi(snAyir(h.borcluMalik).ad),
            malikBorc: '',
            kurum: '',
            tarih,
            saat: '',
            yevmiye,
            kaynak: r.kaynak,
          };
          // Birden çok ipotek varsa hisse, tescil yevmiyesi tutan ipoteğe; yoksa sonuncuya
          const hedef = kayitlar.find((k) => k.yevmiye && k.yevmiye === yevmiye && k.tarih === tarih) || kayitlar[kayitlar.length - 1];
          hedef.hisseler.push(hs);
          hedef.kaynak = kutulariBirlestir([...hedef.kaynak, ...hs.kaynak]);
        }
      }
    }
  }
  for (const k of kayitlar) k.hisse = k.hisseler[0] || null;
  const sonuc = tekilKaynakli(kayitlar, (e) => `${e.alacakli}|${e.borc}|${e.yevmiye}`);
  sayim.kayit = sonuc.length;
  sayim.tekrar = kayitlar.length - sonuc.length;
  return { kayitlar: sonuc, ham: ham.join('\n'), sayim };
}

