/**
 * Ağır uçların kapıları ve istek gövdesi korumaları (ek bağımlılık yok).
 *
 *   eszamanlilikKapisi  aynı anda işlenen istek sayısı + bellek bütçesi + istemci başına sınır,
 *                       istemciler arasında adil kuyruk; kapıdan geçen isteğin gövdesi teslim süresi
 *                       ve boşta kalma sınırıyla korunur (yavaş gövdeyle kapıyı tutma).
 *   govdeSayaci         Content-Length bildirmeyen (chunked) gövdede gerçek bayt sayımı.
 *   baglantiSinyali     istemci bağlantıyı yanıttan önce koparınca iptal olan AbortSignal.
 *   govdeHatasiYanitla  gövde okunurken düşen istekler (kopan bağlantı, yarım yükleme,
 *                       sıkıştırılmış gövde) için sessiz ve Türkçe yanıt; yığın izi basılmaz.
 */

// Bildirilen gövdesi bundan küçük istek bellek bütçesine sayılmaz (yalnızca eşzamanlılık sınırına):
// fotoğrafsız Word raporu, tek bir PDF; büyük bir yüklemenin bütçeyi doldurması onları bekletmez.
export const KUCUK_GOVDE = 1024 * 1024;

const YAVAS_ILETI = 'Yükleme çok yavaş ilerlediği için kesildi; bağlantınızı denetleyip yeniden deneyin.';
const BASKI_ILETI = 'Sunucu yoğunken yükleme çok yavaş ilerlediği için kesildi; biraz sonra ya da daha hızlı bir bağlantıyla yeniden deneyin.';
const NEDEN_ADI = { tavan: 'boyut sınırı', teslim: 'teslim süresi', yavas: 'gövde çok yavaş', baski: 'sıra beklenirken gövde çok yavaş' };

// Gövde okunurken isteği keser: yanıt verilebiliyorsa verilir, ardından bağlantı kapanır (gövdenin
// kalanı beklenmez). Gövde ayrıştırıcısının sonradan düşen hatası govdeHatasiYanitla'da sessizce biter.
function govdeyiKes(req, res, durum, neden, ileti) {
  if (req.govdeKesildi) return;
  req.govdeKesildi = neden;
  console.warn(`İstek gövdesi kesildi (${NEDEN_ADI[neden] || neden}): ${req.method} ${req.path}`);
  const kapat = () => { if (req.socket && !req.socket.destroyed) req.socket.destroy(); };
  if (!res.headersSent) {
    res.status(durum).set('Connection', 'close').json({ error: ileti });
    res.once('finish', kapat);
  }
  setTimeout(kapat, 1000).unref();
}

/**
 * Kapıdan geçen isteğin gövdesinin teslim süresi. Bildirilen boyla büyür: sabit 30/45 sn, 1 Mbit/sn'lik
 * meşru bir bağlantıda 8 MB'lık fotoğraflı raporu ya da 5,8 MB'lık PDF'i keserdi (yalnız ~3,7 MB sığıyordu).
 * Süre `teslimMs` + boy / `teslimHizi` (varsayılanı asgari hız; en çok `teslimTavanMs`: Node'un 300 sn'lik
 * requestTimeout'undan önce Türkçe yanıt verilsin). Node o süreyi isteğin başından sayar: kapıda
 * beklenen süre (`oncekiMs`) tavandan düşülür. Boyunu bildirmeyen (chunked) gövdede `teslimMs` kalır.
 */
export function teslimSuresi(bildirilen, { teslimMs, teslimHizi, teslimTavanMs }, oncekiMs = 0) {
  if (!(Number.isFinite(bildirilen) && bildirilen > 0)) return teslimMs;
  const tavan = teslimTavanMs - Math.max(0, Number(oncekiMs) || 0);
  return Math.max(teslimMs, Math.min(tavan, teslimMs + (bildirilen / teslimHizi) * 1000));
}

// Kapıdan geçen isteğin gövdesi teslim süresi içinde tamamlanmalı. `bostaMs`ten sonra ortalama hızı
// `asgariHiz`ın (bayt/sn) altında kalan gövde de kesilir: hiç bayt gelmeyen ya da 2 sn'de bir bayt
// yollayan bağlantı slotu teslim süresi dolana kadar tutamaz. Teslim süresi boyla uzadığı için bir kural
// daha var: taban süre (`teslimMs`) geçtikten sonra kuyrukta bekleyen istek varsa, son `baskiPencereMs`
// içinde `baskiHizi`nın altında ilerleyen gövde kesilir (slot, damla damla gövdeyle dakikalarca
// tutulamaz; taban süre içindeki ya da yeterince hızlı yükleme hiç etkilenmez).
// Cloudflare gövdeyi kenarda kısmen tamponlayıp kaynağa yerel ağ hızında iletir; kurallar asıl olarak
// alan adına doğrudan, kasıtlı yavaş gelen gövdeyi keser.
// Soketin okunan bayt sayacına bakılır: akışa dinleyici eklenmez (gövde ayrıştırıcısından önce akış
// başlatılmaz).
function govdeBekcisi(req, res, ayar, baskiVar) {
  const govdeVar = req.headers['transfer-encoding'] != null || Number(req.headers['content-length']) > 0;
  if (!govdeVar || req.complete) return;
  const { teslimMs, bostaMs, asgariHiz, baskiHizi, baskiPencereMs } = ayar;
  const sure = teslimSuresi(Number(req.headers['content-length']), ayar, req.kapiBeklemeMs);
  const soket = req.socket;
  const t0 = Date.now();
  const ilkBayt = soket ? soket.bytesRead : 0;
  const ornekler = [];   // [zaman, alınan]: baskı kuralının kayan penceresi
  const aralik = Math.max(50, Math.min(1000, Math.floor(Math.min(teslimMs, bostaMs) / 4)));
  const z = setInterval(() => {
    if (req.complete || req.destroyed || res.writableEnded) { clearInterval(z); return; }
    const simdi = Date.now();
    const gecen = simdi - t0;
    const alinan = (soket ? soket.bytesRead : 0) - ilkBayt;
    ornekler.push([simdi, alinan]);
    while (ornekler.length > 1 && simdi - ornekler[1][0] >= baskiPencereMs) ornekler.shift();
    const [pt, pa] = ornekler[0];
    let neden = null;
    if (gecen >= sure) neden = 'teslim';
    else if (gecen >= bostaMs && alinan < (asgariHiz * gecen) / 1000) neden = 'yavas';
    else if (gecen >= teslimMs && simdi - pt >= baskiPencereMs * 0.9 && baskiVar()
      && alinan - pa < (baskiHizi * (simdi - pt)) / 1000) neden = 'baski';
    if (!neden) return;
    clearInterval(z);
    govdeyiKes(req, res, 408, neden, neden === 'baski' ? BASKI_ILETI : YAVAS_ILETI);
  }, aralik);
  z.unref();
  res.once('close', () => clearInterval(z));
}

// ---------------------------------------------------------------------------
// Büyük gövdeli istekler için eşzamanlılık kapısı.
// Hız sınırlayıcı istekleri SAYAR, aynı anda kaçının işlendiğini sınırlamaz. Fotoğraflı Word
// isteği 40 MB'a varan gövdeyi belleğe alır, görselleri çözer ve .docx'i sıkıştırır: 39 MB'lık tek
// istekte süreç belleği ~400 MB artıyor, 8 eşzamanlı istekte 1,3 GB'ı aşıyordu. PDF yüklemesi de
// (multer) dosyaların tamamını belleğe alır.
// Kapı gövde OKUNMADAN önce çalışır: bekleyen isteğin gövdesi belleğe alınmaz, ağda (TCP akış
// denetimiyle) bekler. Aynı anda işlenen isteklerin bildirdiği gövde boyları toplamı `butce`yi
// aşmaz; bütçeden büyük tek istek ancak kapı boşken girer. `kucukGovde`den küçük istek bütçeye
// sayılmaz. Bütçe kullanan istekler birbirinin önüne geçmez (kendi aralarında FIFO), böylece bir dizi
// orta boy istek büyüğü aç bırakamaz. İstemci başına işlenen + bekleyen istek sayısı da sınırlıdır.
// Kapıdan geçen isteğin gövdesi teslim süresinde gelmeli (taban `teslimMs`, bildirilen boyla uzar;
// govdeBekcisi): bir bayt bir bayt gövde yollayan birkaç bağlantı kapıyı tutamaz. Kuyrukta bekleme
// süresi (`beklemeMs`) taban teslim süresinden uzun tutulmalı: sıradaki istek, kapıyı tutan bağlantı
// kesilince yerini alır. Bütçe kullanmayan küçük istek, kuyruk başına bir yer bırakarak kuyruğu
// beklemeden geçer: bütçeyi bekleyen büyük istek onu bekletmez.
// IP başına sınır istemci ANAHTARIYLA sayılır (req.istemciAnahtari; IPv6'da /64): aynı /64'ten
// adres değiştiren istemci sınırı aşamaz. Kapıda beklenen süre req.kapiBeklemeMs'e yazılır (istek
// bütçesinden düşülsün diye: src/belge/isci.js topluOkuyucu).
// Yer açılınca sıradaki istek istemciler arasında adil seçilir: önce o an hiç isteği işlenmeyen, en
// uzun süredir hizmet almamış istemcininki (aynı durumdakiler arasında en eskisi). Birkaç istemcinin
// art arda gönderdiği ağır istekler, sonradan gelen başka bir kullanıcıyı sıranın sonunda bekletemez.
// Bütçe kullanan istekler yine birbirinin önüne geçmez; kuyruk başı bütçe beklerken başkası ancak bir
// yer daha boşken geçer.
// ---------------------------------------------------------------------------
export function eszamanlilikKapisi({
  butce, azami, ipBasina, kuyrukSiniri, beklemeMs, tavan,
  teslimMs = 30e3, teslimHizi = null, teslimTavanMs = 280e3,
  bostaMs = 10e3, asgariHiz = 16 * 1024, baskiHizi = 32 * 1024, baskiPencereMs = 10e3,
  kucukGovde = KUCUK_GOVDE, iletiler = {},
}) {
  // Teslim süresinin hızı verilmezse asgari hızdır: asgari hızın üstünde ilerleyen gövde (sıra boşken)
  // teslim süresine de takılmaz (tavana kadar). Eskiden sabit 32 KB/sn'ydi; 16–32 KB/sn arasında ilerleyen ve asgari
  // hız kuralını geçen 2 MB'lık rapor yine ~94. saniyede kesiliyordu. Sıra doluyken yavaş gövdeyi
  // baskı kuralı keser.
  const govdeAyar = {
    teslimMs, teslimHizi: teslimHizi > 0 ? teslimHizi : asgariHiz, teslimTavanMs, bostaMs, asgariHiz, baskiHizi, baskiPencereMs,
  };
  const ileti = {
    yogun: 'Sunucu şu anda çok sayıda rapor hazırlıyor. Lütfen biraz sonra yeniden deneyin.',
    ipSiniri: 'Önceki rapor isteğiniz henüz sürüyor; bitince yeniden deneyin.',
    ...iletiler,
  };
  let kullanilan = 0, calisan = 0;
  const kuyruk = [];
  const ipSayac = new Map();           // istemci → işlenen + bekleyen istek
  const calisanSayac = new Map();      // istemci → işlenen istek
  const sonHizmet = new Map();         // istemci → son isteğinin başladığı an (adil sıra için)
  const sayacAzalt = (m, ip) => {
    const n = (m.get(ip) || 1) - 1;
    if (n > 0) m.set(ip, n); else m.delete(ip);
  };
  const ipAzalt = (ip) => sayacAzalt(ipSayac, ip);
  const sigar = (agirlik) => calisan < azami && (calisan === 0 || kullanilan + agirlik <= butce);
  const yogun = (res) => {
    res.set('Retry-After', '15');
    return res.status(503).json({ error: ileti.yogun });
  };
  function baslat(is) {
    calisan++; kullanilan += is.agirlik;
    const simdi = Date.now();
    is.req.kapiBeklemeMs = simdi - is.gelis;
    calisanSayac.set(is.ip, (calisanSayac.get(is.ip) || 0) + 1);
    sonHizmet.delete(is.ip);
    sonHizmet.set(is.ip, simdi);          // ekleme sırası = zaman sırası (en eskisi başta)
    if (sonHizmet.size > 10000) {         // tablo sınırsız büyümesin: en eski girdiler atılır
      for (const k of sonHizmet.keys()) { if (sonHizmet.size <= 5000) break; if (!ipSayac.has(k)) sonHizmet.delete(k); }
    }
    let birakildi = false;
    const birak = () => {          // yanıt bitince ya da bağlantı kopunca, bir kez
      if (birakildi) return;
      birakildi = true;
      calisan--; kullanilan -= is.agirlik;
      sayacAzalt(calisanSayac, is.ip);
      ipAzalt(is.ip);
      siradakiler();
    };
    is.res.once('finish', birak);
    is.res.once('close', birak);
    govdeBekcisi(is.req, is.res, govdeAyar, () => kuyruk.length > 0);
    is.next();
  }
  // Sıradaki istek (kuyruktaki yeri; yoksa -1): yalnız yerleşebilenler (sigar) aday olur. Bütçe
  // kullananlardan yalnız en öndeki aday olabilir; kuyruk başı bütçe bekliyorsa başkası ancak bir yer
  // daha boşken geçer. Adaylardan işlenen isteği en az, en uzun süredir hizmet almamış istemcininki.
  function siradakiSec() {
    if (!kuyruk.length) return -1;
    const baskasiGecebilir = sigar(kuyruk[0].agirlik) || calisan < azami - 1;
    let secilen = -1, enIyi = null, butceliGoruldu = false;
    for (let i = 0; i < kuyruk.length; i++) {
      const is = kuyruk[i];
      if (i > 0 && !baskasiGecebilir) break;
      if (is.agirlik > 0) { if (butceliGoruldu) continue; butceliGoruldu = true; }
      if (!sigar(is.agirlik)) continue;
      const puan = [calisanSayac.get(is.ip) || 0, sonHizmet.get(is.ip) ?? -Infinity];
      if (!enIyi || puan[0] < enIyi[0] || (puan[0] === enIyi[0] && puan[1] < enIyi[1])) { secilen = i; enIyi = puan; }
    }
    return secilen;
  }
  function siradakiler() {
    for (let i = siradakiSec(); i >= 0; i = siradakiSec()) {
      const [is] = kuyruk.splice(i, 1);
      clearTimeout(is.zamanlayici);
      is.res.removeListener('close', is.vazgecti);
      baslat(is);
    }
  }
  const kapi = (req, res, next) => {
    const ip = req.istemciAnahtari || req.ip || 'bilinmiyor';
    if ((ipSayac.get(ip) || 0) >= ipBasina) {
      res.set('Retry-After', '10');
      return res.status(429).json({ error: ileti.ipSiniri });
    }
    // Ağırlık bildirilen gövde boyudur; bildirmeyen (chunked) istek tavan kadar sayılır.
    // Gerçek boy yine gövde ayrıştırıcısının sınırıyla denetlenir.
    const bildirilen = Number(req.headers['content-length']);
    const uzunluklu = req.headers['content-length'] != null && Number.isFinite(bildirilen);
    const agirlik = uzunluklu && bildirilen <= kucukGovde
      ? 0
      : Math.min(tavan, Math.max(64 * 1024, uzunluklu ? bildirilen : tavan));
    const is = { ip, agirlik, req, res, next, zamanlayici: null, vazgecti: null, gelis: Date.now() };
    ipSayac.set(ip, (ipSayac.get(ip) || 0) + 1);
    if (!kuyruk.length && sigar(agirlik)) return baslat(is);
    // Küçük istek bütçe kullanmaz: kuyruk başı bütçe beklerken boş slot varsa (biri ona ayrılır) geçer
    if (agirlik === 0 && calisan < azami - 1) return baslat(is);
    if (kuyruk.length >= kuyrukSiniri) { ipAzalt(ip); return yogun(res); }
    const cikar = () => {
      const i = kuyruk.indexOf(is);
      if (i < 0) return false;
      kuyruk.splice(i, 1);
      clearTimeout(is.zamanlayici);
      ipAzalt(ip);
      return true;
    };
    // İstemci beklerken bağlantıyı kapattı. Bekleyen soketin okuması durduğu için kopma çoğu zaman
    // ancak sırası gelince anlaşılır: gövde okunamaz, istek hemen düşer ve yerini bırakır.
    is.vazgecti = () => { if (cikar()) siradakiler(); };
    is.zamanlayici = setTimeout(() => {
      res.removeListener('close', is.vazgecti);
      if (cikar()) { yogun(res); siradakiler(); }
    }, beklemeMs);
    res.once('close', is.vazgecti);
    kuyruk.push(is);
  };
  kapi.durum = () => ({ calisan, kullanilan, bekleyen: kuyruk.length });
  return kapi;
}

/**
 * Content-Length bildirmeyen (Transfer-Encoding: chunked) gövdenin gerçek boyunu sayar; `azami`yı
 * aşınca 413 ile keser. Bildirilen boy ayrıca (gövde okunmadan) govdeTavani'nda denetlenir.
 * Gövde ayrıştırıcısından HEMEN ÖNCE konmalı: dinleyici akışı başlatır, araya kuyrukta bekleten
 * bir kapı girerse gövde boşa akardı.
 */
export function govdeSayaci(azami, ileti) {
  return (req, res, next) => {
    if (req.headers['content-length'] != null || req.headers['transfer-encoding'] == null) return next();
    let alinan = 0;
    const say = (parca) => {
      alinan += parca.length;
      if (alinan <= azami) return;
      req.removeListener('data', say);
      govdeyiKes(req, res, 413, 'tavan', ileti);
    };
    req.on('data', say);
    next();
  };
}

/** İstemci bağlantıyı yanıt bitmeden kapatınca iptal olan sinyal (uzun işleri durdurmak için). */
export function baglantiSinyali(req, res) {
  const ac = new AbortController();
  if (req.socket && req.socket.destroyed) ac.abort();
  else res.once('close', () => { if (!res.writableFinished) ac.abort(); });
  return ac.signal;
}

// busboy'un eksik/bozuk çok parçalı gövde iletileri (bağlantı açıkken yarım kalan yükleme)
const YARIM_GOVDE = /^(Unexpected end of (form|file|multipart)|Malformed part header)/;
const KOPUK = new Set(['Request aborted', 'Request closed', 'aborted']);

/**
 * Merkezî hata yakalayıcısının ilk satırı: gövde okunurken düşen istekleri yanıtlar ve true döner.
 * Kullanıcı kaynaklıdır: 500 ve yığın izi yerine 400/415 ya da (istemci gitmişse) sessiz 499, günlüğe
 * tek satır. Kapının ya da gövde sayacının kestiği istek zaten yanıtlanmıştır.
 */
export function govdeHatasiYanitla(err, req, res) {
  if (req.govdeKesildi) return true;
  const ileti = String((err && err.message) || '');
  const kopuk = (err && (err.type === 'request.aborted' || err.code === 'ECONNRESET' || err.code === 'ECONNABORTED')) || KOPUK.has(ileti);
  if (kopuk) {
    console.warn(`Yükleme yarıda kesildi (istemci bağlantıyı kapattı): ${req.method} ${req.path}`);
    if (!res.headersSent && req.socket && !req.socket.destroyed) res.status(499).end();
    return true;
  }
  if (res.headersSent) return false;
  if (YARIM_GOVDE.test(ileti)) {
    console.warn(`Yükleme yarıda kesildi (eksik gövde): ${req.method} ${req.path}`);
    res.status(400).json({ error: 'Yükleme yarıda kesildi; dosyayı yeniden yükleyin.' });
    return true;
  }
  if (err && err.type === 'encoding.unsupported') {
    res.status(415).json({ error: 'Sıkıştırılmış istek gövdesi desteklenmiyor.' });
    return true;
  }
  return false;
}
