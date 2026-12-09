/**
 * PDF okuma işçileri: belgeOku ayrı ALT SÜREÇLERDE (child_process.fork) çalışır.
 *
 * Neden: pdf.js kötü niyetli küçük bir PDF'te (iç içe form nesneleri, sıkıştırma bombası,
 * binlerce sayfa) dakikalarca kesintisiz çalışabiliyor ya da gigabaytlarca bellek ayırabiliyordu.
 * Ana süreçte bu, sitenin bütün kullanıcılarını bekletiyor ya da süreci bellek taşmasıyla
 * düşürüyordu. İş parçacığı (worker_threads) yetmezdi: pdf.js'in açtığı akış tamponları
 * ArrayBuffer belleğidir, ne resourceLimits'e ne --max-old-space-size'a girer ve aynı süreçte
 * kalır. Alt süreç ise bütünüyle öldürülebilir: süre sınırını ya da bellek (RSS) eşiğini aşan
 * iş, süreciyle birlikte sonlandırılır; gerekince yerine yenisi açılır.
 *
 * Havuz: az sayıda süreç (varsayılan en çok 2) işler arasında yeniden kullanılır; pdf.js her
 * belgede yeniden yüklenmez. İşler tek bir sırada (FIFO) bekler; sıra doluysa iş hemen "yoğun"
 * hatasıyla döner. Bağlantısı kopan isteğin işi sıradaysa çıkarılır, çalışıyorsa süreci
 * durdurulur. Boşta kalan süreç bir süre sonra kapanır; çok iş görmüş ya da şişmiş süreç yenilenir.
 *
 * Gizlilik: PDF baytları IPC ile yalnızca bellekte taşınır, diske yazılmaz. Alt sürecin çıktı
 * akışları bağlanmaz: belge içeriğinden alıntı sunucu günlüğüne geçemez.
 *
 * Genel arayüz: belgeOkuIscide(buffer, secenek, { sinyal, sureMs, duvarMs }) → belgeOku(buffer,
 * secenek) ile birebir aynı sonuç. Taranmış sayfa okuması (OCR) da aynı süreçte, `secenek` ile
 * çalışır; uzun sürecek işler kendi taban süresini `sureMs` ile verir.
 *
 * Süre bütçesi: belgenin taban bütçesi (`sureMs`) okunan her sayfa ve dosyanın her MB'ı için büyür
 * (alt süreç her sayfadan sonra ilerleme bildirir). Linux'ta (/proc) bütçe alt sürecin CPU
 * süresiyle ölçülür: sunucu yoğunken ya da konteyner CPU kotasıyla kısıldığında işin beklediği süre
 * sayılmaz. Eskiden 20 sn'lik duvar saati sınırı, yarım çekirdekte 500 sayfalık meşru belgeyi
 * "olağan dışı" diye reddediyordu. Duvar saati de sınırlıdır (bütçenin `duvarKat` katı ve isteğin
 * kalan süresi); CPU bütçesi bitmeden duvar saatine takılan iş "sunucu yoğun" iletisiyle döner.
 * Belgeye özgü sınırlar (sayfa sayısı, sayfa ve belge başına iş miktarı) src/belge/pdf.js'tedir.
 *
 * Ayarlar (ortam değişkeni, varsayılan): PDF_ISCI_SAYISI (en çok 2, tek çekirdekte 1),
 * PDF_ISCI_SURE_SN (6: taban bütçe), PDF_ISCI_SAYFA_MS (40: sayfa başına ek bütçe),
 * PDF_ISCI_MB_SN (1: dosyanın MB'ı başına ek bütçe), PDF_ISCI_BELLEK_MB (600).
 */
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const COCUK = fileURLToPath(new URL('./isci-surec.js', import.meta.url));
const MB = 1024 * 1024;

const pozitif = (ad, varsayilan) => {
  const n = Number(process.env[ad]);
  return Number.isFinite(n) && n > 0 ? n : varsayilan;
};
const cekirdek = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;

// Testler isciAyarla() ile daraltır
const AYAR = {
  surec: Math.max(1, Math.floor(pozitif('PDF_ISCI_SAYISI', Math.min(2, cekirdek)))),
  // Belgenin süre bütçesi: taban + okunan sayfa başına + dosyanın MB'ı başına. Gerçek belgeler bunun
  // çok altındadır (626 sayfalık birleşik belge ~4–9 sn CPU; bütçesi ~36 sn); tek sayfası pdf.js'i
  // kilitleyen küçük bir dosya en çok tabanı (6 sn) harcar.
  sureMs: pozitif('PDF_ISCI_SURE_SN', 6) * 1000,
  sayfaMs: pozitif('PDF_ISCI_SAYFA_MS', 40),
  mbMs: pozitif('PDF_ISCI_MB_SN', 1) * 1000,
  duvarKat: 4,         // duvar saati sınırı = bütçe × duvarKat (CPU'yu bekleyen iş için pay)
  bellekMb: pozitif('PDF_ISCI_BELLEK_MB', 600),      // sürecin RSS eşiği; aşan iş süreciyle durdurulur
  yiginMb: 512,        // V8 yığını (--max-old-space-size); dış belleği (ArrayBuffer) RSS bekçisi tutar
  kuyruk: 32,          // sırada bekleyebilecek iş
  yoklamaMs: 100,      // süre ve RSS bekçisinin yoklama aralığı
  bostaMs: 5 * 60e3,   // boşta kalan süreç kapatılır (belleği bırakılır)
  enCokIs: 500,        // süreç bu kadar işten sonra yenilenir (pdf.js önbellekleri birikmesin)
  dinlenikMb: 400,     // iş bitince RSS'i bunun üstünde kalan süreç yenilenir
};
export function isciAyarla(yeni = {}) {
  for (const k of Object.keys(AYAR)) if (Number.isFinite(yeni[k]) && yeni[k] > 0) AYAR[k] = yeni[k];
  AYAR.surec = Math.max(1, Math.floor(AYAR.surec));
  return { ...AYAR };
}

// src/belge/pdf.js'teki iletiyle aynıdır; ana süreç pdf.js'i (pdfjs-dist) hiç yüklemesin diye burada ayrıca durur
export const KARMASIK_ILETI = 'Belge olağan dışı büyük ya da karmaşık; okunamadı.';
// Bütçe CPU süresiyle ölçülemiyorsa (/proc yok) süre aşımının nedeni bilinemez
export const SURE_ILETI = 'Belge süre sınırı içinde okunamadı; sunucu yoğun olabilir ya da belge olağan dışı karmaşık. Biraz sonra yeniden deneyin.';
export const YOGUN_SURE_ILETI = 'Sunucu şu anda yoğun olduğu için belge zamanında okunamadı; lütfen biraz sonra yeniden deneyin.';
const hataKur = (ileti, kod, ek = {}) => Object.assign(new Error(ileti), { code: kod, ...ek });
// `agir`: belgenin kendisi yüzünden kesilen iş (süre bütçesi, bellek, beklenmedik çıkış, pdf.js'teki iş
// bütçesi); toplu okuyucu bunları sayar
const sinirHatasi = (neden) => hataKur(neden === 'sure' && !PROC ? SURE_ILETI : KARMASIK_ILETI, 'BELGE_SINIR', { agir: true, neden });
// Duvar saatine takılan iş: bütçe bitmemişti, süreyi CPU'yu beklerken harcadı (sunucu yoğun) ya da
// isteğin kalan süresi doldu (`disSinir`: toplu okuyucu kendi iletisine çevirir)
const duvarHatasi = (disSinir) => hataKur(YOGUN_SURE_ILETI, 'ISCI_YOGUN', { durum: 503, neden: 'duvar', disSinir });
const iptalHatasi = () => hataKur('İstek iptal edildi.', 'ISCI_IPTAL');
const yogunHatasi = () => hataKur('Sunucu şu anda çok sayıda belge okuyor; lütfen biraz sonra yeniden deneyin.', 'ISCI_YOGUN', { durum: 503 });
const acilamadiHatasi = () => hataKur('Belge okunamadı (okuma süreci başlatılamadı); lütfen biraz sonra yeniden deneyin.', 'ISCI_ACILAMADI', { durum: 503 });

const surecler = new Set();
const sira = [];
let sonId = 0;

// RSS ve CPU süresi /proc'tan okunur (Linux, Docker). Başka sistemde (geliştirme) bellek bekçisi
// kapalıdır ve süre bütçesi duvar saatiyle ölçülür; iş yine süre ve V8 yığın sınırıyla korunur.
const PROC = fs.existsSync('/proc/self/status') && fs.existsSync('/proc/self/stat');
const rssAyikla = (metin) => {
  const m = /^VmRSS:\s*(\d+)\s*kB/m.exec(metin);
  return m ? Number(m[1]) * 1024 : null;
};
async function rssOku(pid) {
  try { return rssAyikla(await fs.promises.readFile(`/proc/${pid}/status`, 'utf8')); } catch { return null; }
}
function rssOkuSenkron(pid) {
  try { return rssAyikla(fs.readFileSync(`/proc/${pid}/status`, 'utf8')); } catch { return null; }
}
// /proc/<pid>/stat: 14. ve 15. alan (utime, stime) saat tıkı (USER_HZ = 100) cinsinden; bütün
// iş parçacıkları dahil. Süreç adı (2. alan) boşluk ve parantez içerebilir: son ')'den sonrası sayılır.
const SAAT_TIKI = 100;
const cpuAyikla = (metin) => {
  const i = metin.lastIndexOf(')');
  if (i < 0) return null;
  const alan = metin.slice(i + 2).split(' ');
  const ms = ((Number(alan[11]) + Number(alan[12])) * 1000) / SAAT_TIKI;
  return Number.isFinite(ms) ? ms : null;
};
async function cpuOku(pid) {
  try { return cpuAyikla(await fs.promises.readFile(`/proc/${pid}/stat`, 'utf8')); } catch { return null; }
}
function cpuOkuSenkron(pid) {
  try { return cpuAyikla(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return null; }
}

// Boşta bekleyen süreç (ve IPC kanalı) ana sürecin kapanmasını engellemesin
function baglantiTut(s, tut) {
  try {
    if (tut) { s.cocuk.ref(); s.cocuk.channel?.ref?.(); } else { s.cocuk.unref(); s.cocuk.channel?.unref?.(); }
  } catch { /* kanal kapanmış */ }
}

function surecAc() {
  let cocuk;
  try {
    cocuk = fork(COCUK, [], {
      serialization: 'advanced',   // yapısal klon: belgeOku'nun nesnesi olduğu gibi döner, Buffer kopyalanır
      execArgv: [`--max-old-space-size=${AYAR.yiginMb}`],   // ana sürecin bayrakları (ör. --test) geçmez
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
  } catch (e) {
    console.error('PDF okuma süreci açılamadı:', (e && (e.code || e.name)) || 'hata');
    return null;
  }
  const s = { cocuk, hazir: false, is: null, isSayisi: 0, durdurma: null, kapandi: false, rss: 0, bosta: null, yoklaniyor: false };
  surecler.add(s);
  cocuk.on('message', (m) => iletiAl(s, m));
  // Süreç hiç açılamadıysa 'exit' gelmez; ileti gönderme hataları send() geri çağrısında ele alınır
  cocuk.on('error', () => { if (!cocuk.pid) surecKapandi(s, null, 'açılamadı'); });
  cocuk.on('exit', (kod, sinyal) => surecKapandi(s, kod, sinyal));
  return s;
}

function iletiAl(s, m) {
  if (!m || typeof m !== 'object') return;
  if (m.tur === 'hazir') {
    s.hazir = true;
    dagit();
    if (!s.is && !s.durdurma) bostaBekle(s);   // işi açılırken iptal edilmiş olabilir
    return;
  }
  const is = s.is;
  if (!is || m.id !== is.id) return;
  if (m.tur === 'ilerleme') {
    // Okunan her sayfa bütçeyi büyütür (yalnız ileri)
    if (Number.isInteger(m.sayfa) && m.sayfa > is.sayfa) is.sayfa = m.sayfa;
    return;
  }
  if (m.tur === 'sonuc') {
    isBitir(s, is, null, m.sonuc);
  } else if (m.tur === 'hata') {
    const h = m.hata || {};
    const e = new Error(String(h.mesaj || 'Belge okunamadı.'));
    if (typeof h.ad === 'string' && h.ad) e.name = h.ad;
    if (typeof h.kod === 'string' && h.kod) e.code = h.kod;
    // pdf.js katmanının iş bütçesine takılan belge de ağırdır (toplu okuyucu sayar)
    if (h.agir === true) e.agir = true;
    isBitir(s, is, e);
  } else {
    return;
  }
  surecSerbest(s);
}

// İşin süre bütçesi (ms): taban + okunan sayfa başına + dosyanın MB'ı başına
const butce = (is) => is.sureMs + AYAR.sayfaMs * is.sayfa + (AYAR.mbMs * is.bayt) / (1024 * 1024);
// İsteğin son anına kadar, iş başladıktan sonra kalan süre (son an yoksa sınırsız). Son an iş
// SIRAYA girerken kurulur: sırada beklenen süre de isteğin süresinden düşer.
const istekPayi = (is) => (is.sonAn != null ? is.sonAn - is.t0 : Infinity);
// Duvar saatine takılan işte asıl sınır isteğin son anı mıydı (yoksa CPU'yu beklerken mi geçti)
const istekSiniri = (is) => istekPayi(is) <= butce(is) * AYAR.duvarKat;

function isAta(s, is) {
  clearTimeout(is.siraSuresi);
  s.is = is;
  s.isSayisi++;
  clearTimeout(s.bosta);
  s.bosta = null;
  baglantiTut(s, true);
  is.t0 = Date.now();
  is.cpu0 = PROC ? cpuOkuSenkron(s.cocuk.pid) : null;
  is.bekci = setInterval(() => yokla(s), AYAR.yoklamaMs);
  const veri = is.veri;
  is.veri = null;   // tampon ana süreçte işten ayrıca tutulmaz
  try {
    s.cocuk.send({ tur: 'oku', id: is.id, veri, secenek: is.secenek }, (e) => { if (e) surecDurdur(s, 'cikis'); });
  } catch {
    surecDurdur(s, 'cikis');
  }
}

// Süre ve bellek bekçisi: süre bütçesi (Linux'ta CPU süresi), duvar saati sınırı ve RSS eşiği
function yokla(s) {
  const is = s.is;
  if (!is || s.durdurma) return;
  const gecen = Date.now() - is.t0;
  const b = butce(is);
  // Duvar saati: bütçenin duvarKat katı; isteğin son anı daha yakınsa o
  const duvar = Math.min(b * AYAR.duvarKat, istekPayi(is));
  if (gecen >= duvar) { surecDurdur(s, 'duvar'); return; }
  if (!PROC || is.cpu0 == null) {
    if (gecen >= b) surecDurdur(s, 'sure');
    return;
  }
  if (s.yoklaniyor) return;
  s.yoklaniyor = true;
  Promise.all([cpuOku(s.cocuk.pid), rssOku(s.cocuk.pid)]).then(([cpu, rss]) => {
    s.yoklaniyor = false;
    if (s.is !== is || s.durdurma) return;
    if (rss != null) {
      s.rss = rss;
      if (rss > AYAR.bellekMb * MB) { surecDurdur(s, 'bellek'); return; }
    }
    if (cpu != null && cpu - is.cpu0 >= butce(is)) surecDurdur(s, 'sure');
  });
}

function isBitir(s, is, hata, sonuc) {
  if (is.bitti) return;
  is.bitti = true;
  clearInterval(is.bekci);
  clearTimeout(is.siraSuresi);
  if (is.sinyal && is.iptal) is.sinyal.removeEventListener('abort', is.iptal);
  if (s && s.is === is) s.is = null;
  if (hata) is.reddet(hata); else is.coz(sonuc);
}

// İş bitti: süreç ya yenilenir (çok iş gördü ya da şişti) ya da sıradaki işi alır / boşta bekler
function surecSerbest(s) {
  if (s.durdurma || s.kapandi) return;
  const rss = PROC ? rssOkuSenkron(s.cocuk.pid) : null;
  if (rss != null) s.rss = rss;
  if (s.isSayisi >= AYAR.enCokIs || (rss != null && rss > AYAR.dinlenikMb * MB)) {
    surecDurdur(s, 'yenile');
    return;
  }
  dagit();
  if (!s.is) bostaBekle(s);
}

// Boşta: ana süreci ayakta tutmaz, bir süre iş gelmezse kapanır
function bostaBekle(s) {
  baglantiTut(s, false);
  clearTimeout(s.bosta);
  s.bosta = setTimeout(() => surecDurdur(s, 'bosta'), AYAR.bostaMs);
  s.bosta.unref();
}

function surecDurdur(s, neden) {
  if (s.durdurma || s.kapandi) return;
  s.durdurma = neden;
  clearTimeout(s.bosta);
  const is = s.is;
  if (is) {
    const sn = (ms) => (ms / 1000).toFixed(1);
    if (neden === 'sure') console.warn(`PDF okuma durduruldu: süre bütçesi (${sn(butce(is))} sn${PROC ? ' CPU' : ''}; ${is.sayfa} sayfa okunmuştu)`);
    else if (neden === 'duvar') console.warn(`PDF okuma durduruldu: duvar saati (${sn(Date.now() - is.t0)} sn; ${istekSiniri(is) ? 'isteğin süresi doldu' : 'sunucu yoğun'})`);
    else if (neden === 'bellek') console.warn(`PDF okuma durduruldu: bellek sınırı (${Math.round(s.rss / MB)} MB)`);
    let hata;
    if (neden === 'iptal') hata = iptalHatasi();
    else if (neden === 'duvar') hata = duvarHatasi(istekSiniri(is));
    else hata = sinirHatasi(neden);
    isBitir(s, is, hata);
  }
  try { s.cocuk.kill('SIGKILL'); } catch { /* zaten kapanmış */ }
  // Havuzdan 'exit' ile çıkar; yerine gerekirse dagit() yenisini açar
}

function surecKapandi(s, kod, sinyal) {
  if (s.kapandi) return;
  s.kapandi = true;
  surecler.delete(s);
  clearTimeout(s.bosta);
  if (s.is) {
    // İş sürerken kendiliğinden kapandı: çoğunlukla V8 yığın sınırı (bellek taşması, SIGABRT)
    console.warn(`PDF okuma süreci beklenmedik biçimde kapandı (${sinyal || `kod ${kod}`})`);
    isBitir(s, s.is, sinirHatasi('cikis'));
  } else if (!s.durdurma && !s.hazir) {
    // Açılırken kapandı: sıradakiler sonsuza dek beklemesin
    console.error(`PDF okuma süreci açılamadı (${sinyal || `kod ${kod}`})`);
    for (const is of sira.splice(0)) isBitir(null, is, acilamadiHatasi());
  }
  dagit();
}

// Sıradaki işleri boş süreçlere verir; gerekiyorsa (sınıra kadar) yeni süreç açar
function dagit() {
  for (const s of surecler) {
    if (!sira.length) return;
    if (s.hazir && !s.is && !s.durdurma) isAta(s, sira.shift());
  }
  if (!sira.length) return;
  const acilan = [...surecler].filter((s) => !s.hazir && !s.durdurma).length;
  for (let gerek = sira.length - acilan; gerek > 0 && surecler.size < AYAR.surec; gerek--) {
    if (!surecAc()) {
      for (const is of sira.splice(0)) isBitir(null, is, acilamadiHatasi());
      return;
    }
  }
}

function isIptal(is) {
  if (is.bitti) return;
  const i = sira.indexOf(is);
  if (i >= 0) {
    sira.splice(i, 1);
    isBitir(null, is, iptalHatasi());
    return;
  }
  for (const s of surecler) {
    if (s.is === is) { surecDurdur(s, 'iptal'); return; }
  }
}

/**
 * PDF'i bir alt süreçte okur.
 * @param {Buffer|Uint8Array} buffer  PDF içeriği (IPC ile kopyalanır; çağıranın tamponu değişmez)
 * @param {object} [secenek]          belgeOku'ya olduğu gibi geçer
 * @param {{ sinyal?: AbortSignal, sureMs?: number, duvarMs?: number }} [denetim]  iptal; bu işin taban
 *   süre bütçesi (okunan sayfa ve dosya boyuyla büyür); duvar saati üst sınırı (ör. isteğin kalan süresi;
 *   bu çağrıdan sayılır, sırada beklenen süre dahil)
 * @returns {Promise<object>} belgeOku(buffer, secenek) ile aynı sonuç. Hatalar: belgeOku'nun
 *   kendi (Türkçe) hataları; `code` BELGE_SINIR (süre bütçesi/bellek/sayfa ve iş sınırı; `agir`
 *   belgenin kendisi yüzünden kesildiyse), ISCI_YOGUN (sıra dolu ya da sunucu yoğunken duvar saatine
 *   takıldı, `durum` 503; isteğin süresi dolduysa `disSinir`), ISCI_IPTAL (sinyal), ISCI_ACILAMADI.
 */
export function belgeOkuIscide(buffer, secenek = {}, { sinyal, sureMs, duvarMs } = {}) {
  return new Promise((coz, reddet) => {
    if (sinyal && sinyal.aborted) { reddet(iptalHatasi()); return; }
    if (sira.length >= AYAR.kuyruk) { reddet(yogunHatasi()); return; }
    const is = {
      id: ++sonId, veri: buffer, secenek, sureMs: sureMs > 0 ? sureMs : AYAR.sureMs,
      // duvarMs çağrı anından sayılır: süre sırada beklerken de akar (eskiden iş başlayınca
      // başlıyordu; sırada bekleyen istek kendi süresini aşıp Cloudflare'in 100 sn'sini geçebiliyordu)
      sonAn: duvarMs > 0 ? Date.now() + duvarMs : null, siraSuresi: null,
      bayt: (buffer && buffer.length) || 0, sayfa: 0,
      coz, reddet, sinyal, bitti: false, t0: 0, cpu0: null, bekci: null, iptal: null,
    };
    if (sinyal) {
      is.iptal = () => isIptal(is);
      sinyal.addEventListener('abort', is.iptal, { once: true });
    }
    sira.push(is);
    // İsteğin son anı sırada beklerken gelirse iş alt sürece hiç gönderilmez
    if (is.sonAn != null) {
      is.siraSuresi = setTimeout(() => {
        const i = sira.indexOf(is);
        if (i >= 0) { sira.splice(i, 1); isBitir(null, is, duvarHatasi(true)); }
      }, duvarMs);
      is.siraSuresi.unref?.();
    }
    dagit();
  });
}

/**
 * Bir istekteki dosyaları sırayla okuyan yardımcı. İstek başına iki bütçe uygular:
 *  - belgenin kendisi yüzünden kesilen (süre bütçesi, bellek, iş sınırı) belge sayısı: varsayılan
 *    2'den sonra kalan dosyalar okunmaz. 50 kötü niyetli dosyalık tek istek işçileri tutamaz.
 *  - toplam süre: varsayılan 90 sn (Cloudflare kaynağı 100 sn'de keser). Kapıda (src/kapi.js)
 *    beklenen süre `gecenMs` ile bütçeden düşülür: eskiden 60 sn sırada bekleyen istek 90 sn daha
 *    okunabiliyor, yanıt 100 sn'yi aşıyordu. Alt süreç sırasında beklenen süre de sayılır (son an
 *    belgeOkuIscide'de iş sıraya girerken kurulur). Süre dolunca kalan dosyalar okunmadan yanıt döner,
 *    okunanlar kaybolmaz.
 * İstemci giderse (sinyal) sıradaki ya da süren okuma durdurulur.
 */
export function topluOkuyucu({ sinyal, azamiAgir = 2, toplamSureMs = 90e3, gecenMs = 0 } = {}) {
  const t0 = Date.now() - Math.max(0, Number(gecenMs) || 0);
  let agir = 0;
  return {
    async oku(buffer, secenek = {}) {
      if (sinyal && sinyal.aborted) throw iptalHatasi();
      if (agir >= azamiAgir) {
        throw hataKur('Bu yüklemedeki önceki belgeler olağan dışı büyük ya da karmaşık olduğu için bu belge okunmadı; onu ayrı yükleyin.', 'TOPLU_SINIR');
      }
      const kalan = toplamSureMs - (Date.now() - t0);
      const sureDoldu = () => hataKur('Yükleme işlenirken süre sınırı doldu; bu belge okunmadı. Kalan belgeleri ayrı yükleyin.', 'TOPLU_SURE');
      if (kalan <= 0) throw sureDoldu();
      try {
        return await belgeOkuIscide(buffer, secenek, { sinyal, duvarMs: kalan });
      } catch (e) {
        // İsteğin kalan süresi dolduysa belge değil süre suçludur
        if (e && e.neden === 'duvar' && e.disSinir) throw sureDoldu();
        if (e && e.agir) agir++;
        throw e;
      }
    },
  };
}

/** Havuzun anlık durumu (izleme ve testler için). */
export function isciDurumu() {
  const liste = [...surecler];
  return { surec: liste.length, calisan: liste.filter((s) => s.is).length, bekleyen: sira.length };
}

/** Bütün süreçleri durdurur, bekleyen işleri reddeder (testler ve kapanış için). */
export function isciKapat() {
  for (const is of sira.splice(0)) isBitir(null, is, iptalHatasi());
  for (const s of surecler) surecDurdur(s, 'iptal');
}

// Ana süreç kapanırken alt süreçler de kapanır (IPC kopunca zaten çıkarlar; bu ikinci emniyettir)
process.once('exit', () => {
  for (const s of surecler) { try { s.cocuk.kill('SIGKILL'); } catch { /* yoksay */ } }
});
