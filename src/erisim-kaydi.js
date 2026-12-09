/**
 * KVKK/5651 erişim kaydı dosyası (DATA_DIR/access.jsonl): ekleme, saklama süresiyle budama ve
 * /stats paneli için sondan okuma.
 *
 *  - Satırlar sınırlıdır: User-Agent ve dosya adları 300 karaktere, dosya listesi 20 ada kırpılır.
 *    Eskiden 15 KB'lık User-Agent'lı istekler saniyede ~1.500 satır, saatte ~80 GB kayıt yazıyordu.
 *  - Ziyaret ve bot satırları istemci başına seyreltilir: aynı istemcinin (IPv4 adresi, IPv6'da /64
 *    öneki: src/istemci-ip.js) aynı türden satırı en çok `seyreltmeMs`de (varsayılan 60 sn) bir
 *    yazılır; sayaçlar (stats.js) yine her isteği sayar. Farklı istemcilerden gelen selde istemci
 *    başına seyreltme yetmez: ziyaret/bot satırları ayrıca bütün site için saniyede `selHizi`
 *    satırla sınırlıdır (kova). Yazılmayan satırların sayısı dakikada en çok bir "atlanan" satırıyla
 *    kayda geçer.
 *  - Saklama süresi (varsayılan 180 gün): süresi dolan satırlar günde bir atılır. Dosya zaman
 *    sıralıdır; baştaki eski kısım atlanır, kalanı geçici dosyaya kopyalanıp atomik olarak yerine
 *    taşınır (rename). Budama sürerken gelen satırlar bellekte bekler ve ardından eklenir.
 *  - Boyut tavanı (varsayılan 512 MB): saldırıyla şişen dosya diski doldurmasın. Tavan aşılınca
 *    ziyaret/bot satırları yazılmaz, budama (en çok dakikada bir) dosyayı tavanın %90'ına indirir:
 *    önce en eski bot, sonra en eski ziyaret satırları atılır; PDF işleme ve geri bildirim
 *    satırlarına (5651 kaydının asıl işlemleri) ancak bunlar yetmezse dokunulur. Budama sürerken
 *    dosya, yalnız öncelikli satırlarla ve en çok tavanın %10'u kadar büyüyebilir; eskiden budama 10
 *    dakikada bir istendiği için dosya tavanın üç katına çıkıyor, selden sonraki budama meşru
 *    kullanıcının PDF satırını siliyordu.
 *  - Okuma: dosya baştan sona okunmaz; sondan geriye yalnızca gerekecek satırların yeri bulunur,
 *    yalnızca gösterilecek satırlar ayrıştırılır. Eskiden dosya bütünüyle tek dizeye okunuyordu;
 *    512 MB'ı aşınca (V8 dize sınırı) panel "0 kayıt" gösteriyordu.
 */
import fs from 'fs';
import { istemciAnahtari } from './istemci-ip.js';

export const UA_SINIRI = 300;
export const DOSYA_ADI_SINIRI = 300;
export const DOSYA_SAYISI_SINIRI = 20;
const SEYRELTILEN = new Set(['ziyaret', 'bot']);
const SEYRELTME_TABLOSU = 20000;      // istemci başına son yazım tablosunun üst sınırı
const OZET_ARALIGI = 60e3;            // yazılmayan satırların özeti en çok bu aralıkla yazılır
const TAVAN_PAYI = 1.1;               // tavan aşıldığında öncelikli satırlar bu kata kadar yazılır
const BUDAMA_ARALIGI = 60e3;          // tavan budaması en sık bu aralıkla istenir
const PARCA = 1 << 20;                // dosya okuma parçası
const OKUMA_PENCERESI = 256 * 1024 * 1024;   // panelin sondan en çok okuyacağı bölüm
const GUN_MS = 864e5;

export const kirpUa = (ua) => String(ua == null ? '' : ua).slice(0, UA_SINIRI);

/** Kayıt satırına girecek alanları kırpar (yeni nesne döner). */
export function kayitKirp(kayit) {
  const k = { ...kayit };
  if (k.ua != null) k.ua = kirpUa(k.ua);
  if (Array.isArray(k.dosyalar)) {
    k.dosyalar = k.dosyalar.slice(0, DOSYA_SAYISI_SINIRI).map((d) => String(d).slice(0, DOSYA_ADI_SINIRI));
  }
  return k;
}

// Satırın zaman damgası eşik öncesindeyse (ya da satır okunamıyorsa) atılabilir. Satırlar
// JSON.stringify({ ts, tip, ... }) ile yazıldığı için ts ilk, tip ikinci alandır; ayrıştırmaya
// çoğunlukla gerek kalmaz.
const TS = /^\{"ts":"([^"\\]*)"/;
const TS_TIP = /^\{"ts":"([^"\\]*)","tip":"([^"\\]*)"/;
function eskiSatir(satir, sinir) {
  if (!satir.trim()) return true;
  const m = TS.exec(satir);
  let ts = m ? m[1] : undefined;
  if (ts === undefined) {
    try { ts = JSON.parse(satir).ts; } catch { return true; }
  }
  return typeof ts !== 'string' || ts < sinir;
}

// Tavan budaması için satırın sınıfı: 'eski' (süresi dolmuş ya da okunamayan; her zaman atılır),
// 'bot' ve 'ziyaret' (önce bunlar atılır), 'diger' (PDF işleme, geri bildirim, özet satırları).
// `bas` satırın başı (en çok 512 bayt): tip çoğunlukla ondan okunur; okunamazsa `tamFn` bütün satırı verir.
function satirSinifi(bas, sinir, tamFn) {
  let ts, tip;
  const m = TS_TIP.exec(bas);
  if (m) { ts = m[1]; tip = m[2]; } else {
    const tam = tamFn();
    if (tam == null || !tam.trim()) return 'eski';
    try { const o = JSON.parse(tam); ts = o && o.ts; tip = o && o.tip; } catch { return 'eski'; }
  }
  if (typeof ts !== 'string' || ts < sinir) return 'eski';
  return tip === 'bot' || tip === 'ziyaret' ? tip : 'diger';
}

/**
 * @param {object} o
 * @param {string} o.dosya            access.jsonl yolu
 * @param {number} o.saklamaGun       satırların saklanacağı gün sayısı
 * @param {number} o.azamiBayt        dosya boyut tavanı
 * @param {number} [o.seyreltmeMs]    ziyaret/bot satırları için istemci başına en kısa aralık (0: kapalı)
 * @param {number} [o.selHizi]        ziyaret/bot satırlarının bütün site için saniyedeki ortalama üst sınırı
 * @param {number} [o.selKovasi]      ani yığılmada yazılabilecek ziyaret/bot satırı
 * @param {Function} [o.dizinHazirla] yazmadan önce veri dizinini oluşturur
 */
export function erisimKaydiKur({
  dosya, saklamaGun, azamiBayt, seyreltmeMs = 60e3, selHizi = 20, selKovasi = 600, dizinHazirla = () => {},
}) {
  const sonYazim = new Map();   // "tip|istemci anahtarı" → son yazım zamanı
  let boyut = -1;               // dosyanın bilinen boyu (-1: bilinmiyor)
  let budama = null;            // süren budama (Promise)
  let sonBudamaIstegi = 0;
  let bekleyen = [];            // budama sürerken gelen satırlar
  let kova = selKovasi, kovaZamani = Date.now();   // ziyaret/bot satırlarının genel hız sınırı
  const atlanan = { sel: 0, tavan: 0 };             // yazılmayan satırlar (bir sonraki özete kadar)
  let sonOzet = 0, sonTavanUyarisi = 0;

  const sinirZamani = (simdi = Date.now()) => new Date(simdi - saklamaGun * GUN_MS).toISOString();

  // İstemci başına seyreltme: yazılabilirse anahtarı döner (yazım kaydı yazıldıktan sonra tutulur),
  // istemcinin aynı türden satırı yakın zamanda yazıldıysa null. Seyreltilmeyen türde ''.
  function seyreltmeAnahtari(k, simdi) {
    if (!(seyreltmeMs > 0) || !SEYRELTILEN.has(k.tip)) return '';
    const anahtar = `${k.tip}|${istemciAnahtari(k.ip)}`;
    const son = sonYazim.get(anahtar);
    return son !== undefined && simdi - son < seyreltmeMs ? null : anahtar;
  }
  function seyreltmeKaydet(anahtar, simdi) {
    if (!anahtar) return;
    sonYazim.set(anahtar, simdi);
    if (sonYazim.size > SEYRELTME_TABLOSU) {
      for (const [a, t] of sonYazim) if (simdi - t >= seyreltmeMs) sonYazim.delete(a);
      if (sonYazim.size > SEYRELTME_TABLOSU) sonYazim.clear();
    }
  }

  // Bütün site için ziyaret/bot satırı hakkı (kova saniyede selHizi dolar, en çok selKovasi birikir)
  function kovadan(simdi) {
    if (!(selHizi > 0)) return true;
    kova = Math.min(selKovasi, kova + ((simdi - kovaZamani) * selHizi) / 1000);
    kovaZamani = simdi;
    if (kova < 1) return false;
    kova -= 1;
    return true;
  }

  function boyutBil() {
    if (boyut < 0) { try { boyut = fs.statSync(dosya).size; } catch { boyut = 0; } }
    return boyut;
  }

  function yaz(metin) {
    try {
      dizinHazirla();
      boyutBil();
      // IP ve tarayıcı bilgisi taşır: yalnız sunucu kullanıcısına açık (0600; mod yalnız oluştururken işler)
      fs.appendFileSync(dosya, metin, { mode: 0o600 });
      boyut += Buffer.byteLength(metin);
    } catch { /* yoksay: erişim kaydı isteği düşürmez */ }
  }

  function budamaIste(simdi) {
    if (budama || simdi - sonBudamaIstegi < BUDAMA_ARALIGI) return;
    sonBudamaIstegi = simdi;
    buda().catch(() => {});
  }

  // Yazılmayan satırların sayısı: dakikada en çok bir satır (kayıt eksikse nedeni kayıtta görünsün)
  function ozetSatiri(simdi) {
    if (!(atlanan.sel || atlanan.tavan) || simdi - sonOzet < OZET_ARALIGI) return '';
    sonOzet = simdi;
    const satir = JSON.stringify({ ts: new Date(simdi).toISOString(), tip: 'atlanan', sel: atlanan.sel, tavan: atlanan.tavan }) + '\n';
    atlanan.sel = 0; atlanan.tavan = 0;
    return satir;
  }

  /** Bir erişim satırı ekler; seyreltmeye, sel sınırına ya da boyut tavanına takılırsa false döner. */
  function ekle(kayit) {
    const k = kayitKirp(kayit);
    const dusuk = SEYRELTILEN.has(k.tip);
    const simdi = Date.now();
    const anahtar = seyreltmeAnahtari(k, simdi);
    if (anahtar === null) return false;
    // Sel: genel hakkı kalmayan satır yazılmaz (istemcinin seyreltme süresi de başlamaz)
    if (dusuk && !kovadan(simdi)) { atlanan.sel++; return false; }
    // Tavan aşıldı: budama bitene kadar ziyaret/bot satırı yazılmaz; öncelikli satırlar en çok tavanın
    // %10'u kadar daha yazılır (disk dolmasın)
    const boy = budama ? -1 : boyutBil();
    if (boy > azamiBayt && (dusuk || boy > azamiBayt * TAVAN_PAYI)) {
      atlanan.tavan++;
      if (simdi - sonTavanUyarisi >= OZET_ARALIGI) {
        sonTavanUyarisi = simdi;
        console.warn(`Erişim kaydı boyut tavanında (${+(azamiBayt / 1048576).toFixed(1)} MB): budama bitene kadar ${dusuk ? 'ziyaret/bot' : 'yeni'} satırları yazılmıyor`);
      }
      budamaIste(simdi);
      return false;
    }
    seyreltmeKaydet(anahtar, simdi);
    const satir = ozetSatiri(simdi) + JSON.stringify(k) + '\n';
    if (budama) { bekleyen.push(satir); return true; }
    yaz(satir);
    if (boyut > azamiBayt) budamaIste(simdi);
    return true;
  }

  // Dosyanın [0, boy) aralığındaki tam satırları sırayla gezer: fn(tampon, bas, son, mutlakBas)
  // (satır sonu hariç). 1 MB'ı aşan satır (bozuk; satırlar birkaç KB'tır) okunmadan 'uzun' diye
  // bildirilir: fn(null, 0, uzunluk, mutlakBas). Dosya sonundaki yarım satırın başını döndürür.
  async function satirlariGez(fh, boy, fn) {
    const tampon = Buffer.allocUnsafe(PARCA);
    let konum = 0;
    while (konum < boy) {
      const { bytesRead } = await fh.read(tampon, 0, Math.min(PARCA, boy - konum), konum);
      if (!bytesRead) break;
      let i = 0;
      for (let nl = tampon.indexOf(0x0a, 0); nl >= 0 && nl < bytesRead; nl = tampon.indexOf(0x0a, i)) {
        const r = fn(tampon, i, nl, konum + i);
        if (r && typeof r.then === 'function') await r;   // yalnız yazan geçiş bekler (milyonlarca satır)
        i = nl + 1;
      }
      if (i > 0) { konum += i; continue; }
      // Parçada satır sonu yok: dosya sonundaysa yarım satırdır; değilse bir sonraki satır sonuna kadar
      if (konum + bytesRead >= boy) break;
      let ileri = konum + bytesRead, son = -1;
      while (son < 0 && ileri < boy) {
        const r = await fh.read(tampon, 0, Math.min(PARCA, boy - ileri), ileri);
        if (!r.bytesRead) break;
        const nl = tampon.subarray(0, r.bytesRead).indexOf(0x0a);
        if (nl >= 0) son = ileri + nl; else ileri += r.bytesRead;
      }
      if (son < 0) break;
      const r = fn(null, 0, son - konum, konum);
      if (r && typeof r.then === 'function') await r;
      konum = son + 1;
    }
    return konum;
  }

  // Tavanı aşan dosya: süresi dolan satırlar ve dosyayı tavanın %90'ına indirecek kadar satır atılır;
  // önce en eski bot, sonra en eski ziyaret, en son en eski öteki satırlar. İki geçiş: önce sınıfların
  // boyu ölçülür, sonra kalanlar geçici dosyaya yazılıp atomik olarak yerine taşınır.
  async function tavanBudamasi(fh, boy, sinir, gecici) {
    const sinifBoyu = { bot: 0, ziyaret: 0, diger: 0 };
    const sinifOku = (tampon, bas, son) => (tampon
      ? satirSinifi(tampon.toString('utf8', bas, Math.min(son, bas + 512)), sinir, () => tampon.toString('utf8', bas, son))
      : 'eski');
    const yarimBas = await satirlariGez(fh, boy, (tampon, bas, son) => {
      const sinif = sinifOku(tampon, bas, son);
      if (sinif !== 'eski') sinifBoyu[sinif] += son - bas + 1;
    });
    const kalan = sinifBoyu.bot + sinifBoyu.ziyaret + sinifBoyu.diger + (boy - yarimBas);
    let fazla = Math.max(0, kalan - Math.floor(azamiBayt * 0.9));
    const kota = {};
    for (const sinif of ['bot', 'ziyaret', 'diger']) { kota[sinif] = Math.min(sinifBoyu[sinif], fazla); fazla -= kota[sinif]; }
    let atilan = 0, yazilan = 0;
    const yazici = await fs.promises.open(gecici, 'w');
    try {
      const cikti = Buffer.allocUnsafe(PARCA);
      let dolu = 0;
      const bosalt = async () => { if (dolu) { await yazici.write(cikti, 0, dolu); yazilan += dolu; dolu = 0; } };
      await satirlariGez(fh, boy, (tampon, bas, son) => {
        const sinif = sinifOku(tampon, bas, son);
        const uzunluk = son - bas + 1;
        if (sinif === 'eski' || kota[sinif] > 0) {
          if (sinif !== 'eski') kota[sinif] -= uzunluk;
          atilan++;
          return undefined;
        }
        const kopyala = () => { tampon.copy(cikti, dolu, bas, son + 1); dolu += uzunluk; };
        if (dolu + uzunluk <= PARCA) { kopyala(); return undefined; }
        return bosalt().then(kopyala);   // tampon geçerli: satirlariGez sonraki okumadan önce bekler
      });
      await bosalt();
      // Dosya sonundaki yarım satıra dokunulmaz
      for (let k = yarimBas; k < boy;) {
        const { bytesRead } = await fh.read(cikti, 0, Math.min(PARCA, boy - k), k);
        if (!bytesRead) break;
        await yazici.write(cikti, 0, bytesRead);
        yazilan += bytesRead;
        k += bytesRead;
      }
      await yazici.datasync();
    } finally {
      await yazici.close();
    }
    await fs.promises.rename(gecici, dosya);
    boyut = yazilan;
    return { atilan };
  }

  async function budamaYap(simdi) {
    const sinir = sinirZamani(simdi);
    let fh;
    try { fh = await fs.promises.open(dosya, 'r'); } catch { return { atilan: 0 }; }
    const gecici = `${dosya}.tmp`;
    try {
      const boy = (await fh.stat()).size;
      if (boy > azamiBayt) return await tavanBudamasi(fh, boy, sinir, gecici);
      // Tavan altında yalnız baştaki süresi dolan satırlar atılır (dosya zaman sıralıdır)
      const tampon = Buffer.allocUnsafe(PARCA);
      let atilan = 0;
      let bas = 0;   // incelenecek ilk satırın başı
      // 1) Kesim noktası: baştaki eski (ya da okunamayan) satırların sonu
      for (let dur = false; !dur && bas < boy;) {
        const { bytesRead } = await fh.read(tampon, 0, Math.min(PARCA, boy - bas), bas);
        if (!bytesRead) break;
        const parca = tampon.subarray(0, bytesRead);
        let i = 0;
        for (let nl = parca.indexOf(0x0a, 0); nl >= 0; nl = parca.indexOf(0x0a, i)) {
          if (eskiSatir(parca.toString('utf8', i, nl), sinir)) { atilan++; i = nl + 1; continue; }
          dur = true;
          break;
        }
        if (i === 0 && !dur) {
          // Parçada satır sonu yok: dosya sonundaki yarım satıra dokunulmaz; 1 MB'ı aşan bozuk
          // satır (satırlar birkaç KB'tır) bir sonraki satır sonuna kadar atılır
          if (bas + bytesRead >= boy) break;
          let ileri = bas + bytesRead, son = -1;
          while (son < 0 && ileri < boy) {
            const r = await fh.read(tampon, 0, Math.min(PARCA, boy - ileri), ileri);
            if (!r.bytesRead) break;
            const nl = tampon.subarray(0, r.bytesRead).indexOf(0x0a);
            if (nl >= 0) son = ileri + nl + 1; else ileri += r.bytesRead;
          }
          if (son < 0) break;
          atilan++;
          bas = son;
          continue;
        }
        bas += i;
      }
      if (!atilan) return { atilan: 0 };
      // 2) Kalan kısım geçici dosyaya, ardından atomik olarak yerine
      const yazici = await fs.promises.open(gecici, 'w');
      try {
        for (let k = bas; k < boy;) {
          const { bytesRead } = await fh.read(tampon, 0, Math.min(PARCA, boy - k), k);
          if (!bytesRead) break;
          await yazici.write(tampon, 0, bytesRead);
          k += bytesRead;
        }
        await yazici.datasync();
      } finally {
        await yazici.close();
      }
      await fs.promises.rename(gecici, dosya);
      boyut = boy - bas;
      return { atilan };
    } catch {
      try { await fs.promises.unlink(gecici); } catch { /* yok */ }
      boyut = -1;
      return { atilan: 0, hata: true };
    } finally {
      await fh.close();
    }
  }

  /** Süresi dolan ve tavanı aşan satırları atar. Aynı anda tek budama çalışır. */
  function buda(simdi = Date.now()) {
    if (budama) return budama;
    budama = budamaYap(simdi).finally(() => {
      const satirlar = bekleyen;
      bekleyen = [];
      budama = null;
      if (satirlar.length) yaz(satirlar.join(''));
    });
    return budama;
  }

  // Kapanırken budama sürüyorsa bekleyen satırlar kaybolmasın (rename öncesiyse eski dosyaya gider)
  process.on('exit', () => {
    if (bekleyen.length) { try { fs.appendFileSync(dosya, bekleyen.join(''), { mode: 0o600 }); } catch { /* yoksay */ } }
  });

  /**
   * Erişim kaydından TEK BİR SAYFA (en yeni başta) + toplam kayıt sayısı. Yalnızca son `tavan`
   * satır sayılır; `offsetFn(toplam)` sayfanın başını seçer, yalnızca o satırlar ayrıştırılır.
   */
  function sayfa(offsetFn, limit = 50, tavan = 100000) {
    let fd;
    try { fd = fs.openSync(dosya, 'r'); } catch { return { toplam: 0, rows: [] }; }
    try {
      const boy = fs.fstatSync(fd).size;
      const tampon = Buffer.allocUnsafe(PARCA);
      const araliklar = [];   // boş olmayan satırlar [bas, son), sondan başa
      let son = boy;          // geçerli satırın sonu (satır sonu hariç)
      let konum = boy;
      while (konum > 0 && araliklar.length < tavan && boy - konum < OKUMA_PENCERESI) {
        const n = Math.min(PARCA, konum);
        konum -= n;
        fs.readSync(fd, tampon, 0, n, konum);
        for (let i = n - 1; i >= 0 && araliklar.length < tavan; i--) {
          if (tampon[i] !== 0x0a) continue;
          const bas = konum + i + 1;
          if (son > bas) araliklar.push([bas, son]);
          son = konum + i;
        }
      }
      if (konum === 0 && son > 0 && araliklar.length < tavan) araliklar.push([0, son]);
      const toplam = araliklar.length;
      const offset = Math.max(0, offsetFn(toplam) | 0);
      const rows = [];
      for (let j = offset; j < araliklar.length && rows.length < limit; j++) {
        const [bas, bit] = araliklar[j];
        const b = Buffer.allocUnsafe(bit - bas);
        fs.readSync(fd, b, 0, b.length, bas);
        try { rows.push(JSON.parse(b.toString('utf8'))); } catch { /* bozuk satır atlanır */ }
      }
      return { toplam, rows };
    } catch {
      return { toplam: 0, rows: [] };
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Açılıştan bir dakika sonra ve günde bir budar; ardından `ekBudama(sinirZamani)` çağrılır. */
  function zamanla(ekBudama) {
    const calis = () => {
      const simdi = Date.now();
      buda(simdi).catch(() => {}).finally(() => {
        try { if (ekBudama) ekBudama(sinirZamani(simdi)); } catch { /* yoksay */ }
      });
    };
    setTimeout(calis, 60e3).unref();
    setInterval(calis, GUN_MS).unref();
  }

  return { ekle, buda, sayfa, zamanla, sinirZamani, bekleyenSayisi: () => bekleyen.length };
}
