/**
 * Ziyaret istatistikleri + KVKK/5651 amaçlı erişim kayıtları.
 *
 * - PDF içerikleri / takyidat verileri BURADA tutulmaz. Yüklenen PDF'lerin
 *   kendisi ayrı ve şifreli arşivdedir (src/arsiv.js; en çok 30 gün).
 * - Yasal saklama yükümlülüğü (KVKK / 5651) kapsamında erişim kayıtları
 *   tutulur: IP adresi, tarih-saat, tarayıcı (User-Agent), yapılan işlem;
 *   PDF işlemede dosya SAYISI ve arşiv kimlikleri (dosya ADI yazılmaz: adlar
 *   yalnız şifreli arşivde, en çok 30 gün durur). Kayıtlar DATA_DIR/access.jsonl
 *   dosyasına eklenir; sayaçlar DATA_DIR/stats.json'da tutulur. Kalıcılık için
 *   Dokploy'da /app/data dizinine volume bağlayın. Erişim kaydı, IP bazlı ziyaretçi
 *   tablosu ve ayrı tutulan son notlar SAKLAMA_GUN (ERISIM_KAYDI_SAKLAMA_GUN,
 *   varsayılan 180) gün sonra silinir (src/erisim-kaydi.js); eski sürümlerin düz
 *   yazdığı dosya adları erisimKaydiBakimi ile ayıklanır.
 * - Sağlık kontrolü (/healthz) ve bot/monitör istekleri ziyaret SAYILMAZ.
 * - Yönetici panelinde listeler sayfa başına 50 kayıt olarak sayfalanır.
 * - Okuma kalitesi sayaçları (recordOkuma) yalnızca durum ve uyarı KODU
 *   tutar: belge içeriği, dosya adı, IP yazılmaz. Geri bildirim notu kısa,
 *   kullanıcının kendi yazdığı metindir; son 500 not tutulur (isteğe bağlı
 *   arşiv kimliğiyle: yönetim panelinde not, bildirilen belgeye bağlanır).
 * - Yönetim paneli bu verileri JSON olarak alır (okumaOzeti, trafikOzeti,
 *   geriBildirimListesi); eski HTML panosu (renderStatsPage) geriye uyum için durur.
 */
import fs from 'fs';
import path from 'path';
import { UYARI_ADLARI } from './belge/okuma-durumu.js';
import { KIMLIK_RE as ARSIV_KIMLIK_RE } from './arsiv.js';
import { erisimKaydiKur, kirpUa } from './erisim-kaydi.js';
import { istemciAnahtari } from './istemci-ip.js';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const ACCESS_FILE = path.join(DATA_DIR, 'access.jsonl');
const SAYFA_BOYU = 50;
// Saklama: erişim kaydı satırları, IP bazlı ziyaretçi tablosu ve ayrı tutulan son notlar bu kadar gün
// tutulur (varsayılan 180), sonra günde bir budanır (src/erisim-kaydi.js).
const pozitifSayi = (d, v) => (Number.isFinite(Number(d)) && Number(d) > 0 ? Number(d) : v);
export const SAKLAMA_GUN = pozitifSayi(process.env.ERISIM_KAYDI_SAKLAMA_GUN, 180);
const ERISIM_AZAMI_BAYT = pozitifSayi(process.env.ERISIM_KAYDI_AZAMI_MB, 512) * 1024 * 1024;
// Ziyaretçi tablosu (stats.json'da istemci başına bir girdi: IPv4 adresi, IPv6'da /64 öneki) bunu
// aşınca en eski girdiler atılır
const ZIYARETCI_SINIRI = 20000;
const GUN_MS = 86400000;
// Geriye uyum: yönetim paneli ve testler bu adı kullanır; tek saklama süresi SAKLAMA_GUN'dür
export const ERISIM_KAYDI_GUN = SAKLAMA_GUN;
// IP ve tarayıcı bilgisi taşıyan dosyalar yalnız sunucu kullanıcısına açık (0600)
const DOSYA_IZNI = 0o600;

function emptyStats() {
  return {
    totalVisits: 0,
    parseRequests: 0,
    totalParsed: 0,
    botHits: 0,
    firstSeen: new Date().toISOString(),
    lastVisit: null,
    daily: {}, // 'YYYY-MM-DD' -> { visits, parsed, uniq }
    visitors: {}, // ip -> { count, first, last, lastDay, ua }
    okuma: bosOkuma(),
    geriBildirim: bosGeriBildirim(),
  };
}

// --- Okuma kalitesi ---------------------------------------------------------
export const OKUMA_DURUMLARI = ['tam', 'kismi', 'bos', 'taranmis', 'hata'];
export const GERI_BILDIRIM_BOLUMLERI = ['tapu', 'serh', 'malik', 'ipotek', 'diger'];
const SON_SORUN_SINIRI = 100;
// Notlar arşiv kimliğiyle bildirilen belgeye bağlanır; arşivin saklama süresi (30 gün)
// boyunca notların da elde kalması için 100'den yükseltildi (eski pano yine son 100'ü gösterir).
const SON_NOT_SINIRI = 500;
const GUN_SINIRI = 120; // günlük okuma tablosu kaç gün saklanır

const durumSayaci = () => Object.fromEntries(OKUMA_DURUMLARI.map((d) => [d, 0]));
function bosOkuma() {
  return {
    toplam: { ...durumSayaci(), ocr: 0 },
    gunluk: {}, // 'YYYY-MM-DD' -> { tam, kismi, bos, taranmis, hata, ocr }
    bicim: {}, // 'webtapu' -> { toplam, tam, kismi, ... }
    uyari: {}, // 'ipotek-okunamadi' -> adet
    sure: { toplamMs: 0, adet: 0, enCokMs: 0 },
    sonSorunlar: [], // { bicim, durum, uyariKodlari, sayfa, ocr, sureMs } (içeriksiz, zamansız)
  };
}
function bosGeriBildirim() {
  return {
    toplam: 0,
    bolum: Object.fromEntries(GERI_BILDIRIM_BOLUMLERI.map((b) => [b, 0])),
    gunluk: {}, // 'YYYY-MM-DD' -> adet
    son: [], // { ts, bolum, not, bicim }
  };
}
// Eski stats.json'larda olmayan / eksik alanları tamamla
// Son sorunlu okumalar ZAMAN DAMGASIZ tutulur: saate yuvarlanmış damga bile, sessiz bir saatte o saatin
// tek "pdf" erişim satırına (IP, tarayıcı, dosya adları) birebir bağlanıyordu. Sıra (en yeni başta) ve
// içeriksiz özet kalır; günlük sayılar okuma.gunluk'tadır.
function zamansizSorun(e) {
  const { ts, ...kalan } = e; // eslint-disable-line no-unused-vars
  return kalan;
}
function okumaAlanlariniTamamla(st) {
  const o = st.okuma && typeof st.okuma === 'object' ? st.okuma : {};
  const b = bosOkuma();
  st.okuma = {
    toplam: { ...b.toplam, ...(o.toplam || {}) },
    gunluk: o.gunluk && typeof o.gunluk === 'object' ? o.gunluk : {},
    bicim: o.bicim && typeof o.bicim === 'object' ? o.bicim : {},
    uyari: o.uyari && typeof o.uyari === 'object' ? o.uyari : {},
    sure: { ...b.sure, ...(o.sure || {}) },
    // Eski sürümlerin yazdığı zaman damgası atılır (zamansizSorun)
    sonSorunlar: Array.isArray(o.sonSorunlar) ? o.sonSorunlar.slice(0, SON_SORUN_SINIRI).filter((e) => e && typeof e === 'object').map(zamansizSorun) : [],
  };
  const g = st.geriBildirim && typeof st.geriBildirim === 'object' ? st.geriBildirim : {};
  const gb = bosGeriBildirim();
  st.geriBildirim = {
    toplam: Number(g.toplam) || 0,
    bolum: { ...gb.bolum, ...(g.bolum || {}) },
    gunluk: g.gunluk && typeof g.gunluk === 'object' ? g.gunluk : {},
    son: Array.isArray(g.son) ? g.son.slice(0, SON_NOT_SINIRI) : [],
  };
  return st;
}

let stats = load();
let saveTimer = null;

function load() {
  try {
    return okumaAlanlariniTamamla(Object.assign(emptyStats(), JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'))));
  } catch {
    return emptyStats();
  }
}
// Dizin bir kez oluşturulur (her yazımda mkdirSync çağırmak gereksiz syscall'dı)
let dizinHazir = false;
function dizinHazirla() {
  if (dizinHazir) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dizinHazir = true;
}
const erisim = erisimKaydiKur({ dosya: ACCESS_FILE, saklamaGun: SAKLAMA_GUN, azamiBayt: ERISIM_AZAMI_BAYT, dizinHazirla });

// ATOMİK yazım: önce geçici dosyaya yaz, sonra rename et.
// Doğrudan writeFileSync sırasında süreç ölürse stats.json yarım kalıyor,
// sonraki açılışta JSON.parse patlıyor ve load() emptyStats()'a düşerek
// TÜM istatistikleri sıfırlıyordu. rename() aynı dosya sisteminde atomiktir.
function save() {
  try {
    dizinHazirla();
    const gecici = STATS_FILE + '.tmp';
    fs.writeFileSync(gecici, JSON.stringify(stats), { mode: DOSYA_IZNI });
    fs.renameSync(gecici, STATS_FILE);
  } catch { /* yoksay */ }
}
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; save(); }, 2000);
  // Zamanlayıcı süreci tek başına ayakta tutmasın (testler, kısa betikler);
  // süreç kapanırken 'beforeExit' / sinyal işleyicisi zaten flushNow() çağırır.
  saveTimer.unref?.();
}
function flushNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  save();
}
let exiting = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { if (exiting) return; exiting = true; flushNow(); process.exit(0); });
}
process.on('beforeExit', flushNow);

// Gün anahtarı TÜRKİYE saatine göre üretilir. Eskiden UTC kullanılıyordu; panel
// ise Europe/Istanbul ile gösterdiği için 00:00–03:00 arasındaki ziyaretler bir
// önceki güne yazılıyordu ("Bugün" kartı sabaha karşı yanlış çıkıyordu).
// 'en-CA' yerel ayarı YYYY-MM-DD biçimini verir.
const GUN_BICIM = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});
function dayKey(d = new Date()) {
  try { return GUN_BICIM.format(d); } catch { return d.toISOString().slice(0, 10); }
}

// Geri bildirim notlarının zaman damgası saate yuvarlanır: milisaniyelik damga, notu erişim
// kaydındaki satıra bağlıyordu (not satırında IP de yazılmaz). Sorunlu okumalar hiç damga taşımaz.
function saatDamgasi(d = new Date()) {
  return d.toISOString().slice(0, 13) + ':00:00.000Z';
}

// Ziyaretçi tablosu sınırı aşınca en eski (son ziyareti en eski) %10 atılır
let ziyaretciSayisi = Object.keys(stats.visitors || {}).length;
function ziyaretciTablosunuDaralt() {
  const sirali = Object.entries(stats.visitors).sort((a, b) => String(a[1].last).localeCompare(String(b[1].last)));
  for (const [ip] of sirali.slice(0, Math.ceil(sirali.length / 10))) delete stats.visitors[ip];
  ziyaretciSayisi = Object.keys(stats.visitors).length;
}

// Saklama süresi dolan IP bazlı ziyaretçi girdileri ve notlar atılır
// (erişim kaydının günlük budamasıyla birlikte). Eski sürümlerin kırpılmamış User-Agent'ı da kısalır.
function eskiKayitlariBuda(sinir) {
  for (const [ip, v] of Object.entries(stats.visitors)) {
    if (!(v && String(v.last) >= sinir)) delete stats.visitors[ip];
    else if (v.ua) v.ua = kirpUa(v.ua);
  }
  ziyaretciSayisi = Object.keys(stats.visitors).length;
  // Son sorunlu okumalar zamansızdır (zamansizSorun): kimseye bağlanmadıkları için süreyle silinmez
  stats.geriBildirim.son = stats.geriBildirim.son.filter((n) => String(n && n.ts) >= sinir);
  scheduleSave();
}
erisim.zamanla(eskiKayitlariBuda);
/** Budamayı hemen çalıştırır (testler ve yönetim için; olağanda günde bir kendiliğinden çalışır). */
export async function kayitlariBuda(simdi = Date.now()) {
  const sonuc = await erisim.buda(simdi);
  eskiKayitlariBuda(erisim.sinirZamani(simdi));
  return sonuc;
}

// Bot / izleme araçları: ziyaret sayılmaz, erişim kaydına "bot" düşülür
const BOT_RE = /bot|crawler|spider|curl|wget|python-requests|go-http|headless|uptime|monitor|pingdom|statuscake|healthcheck/i;
export function isBot(ua) { return BOT_RE.test(String(ua || '')); }

// Erişim kaydı (JSONL): KVKK/5651 amaçlı. Kırpma, seyreltme ve saklama süresi src/erisim-kaydi.js'te.
function appendAccess(entry) {
  try { erisim.ekle(entry); } catch { /* yoksay */ }
}

export function recordVisit(ip, ua) {
  const now = new Date();
  const iso = now.toISOString();
  ip = String(ip || '').replace(/^::ffff:/, '');
  ua = kirpUa(ua);

  if (isBot(ua)) {
    stats.botHits++;
    appendAccess({ ts: iso, tip: 'bot', ip, ua });
    scheduleSave();
    return;
  }

  appendAccess({ ts: iso, tip: 'ziyaret', ip, ua });

  const dk = dayKey(now);
  stats.totalVisits++;
  stats.lastVisit = iso;
  const d = (stats.daily[dk] = stats.daily[dk] || { visits: 0, parsed: 0, uniq: 0 });
  d.visits++;
  // Ziyaretçi tablosu istemci anahtarıyla (IPv6'da /64): aynı /64'ten dönen adresler tabloyu doldurup
  // gerçek ziyaretçileri itemez; erişim kaydına tam adres yazılır
  const anahtar = istemciAnahtari(ip);
  const v = stats.visitors[anahtar] || { count: 0, first: iso, last: iso, lastDay: '' };
  v.count++; v.last = iso; v.ua = ua;
  if (v.lastDay !== dk) { d.uniq++; v.lastDay = dk; }
  const yeni = !stats.visitors[anahtar];
  stats.visitors[anahtar] = v;
  if (yeni && ++ziyaretciSayisi > ZIYARETCI_SINIRI) ziyaretciTablosunuDaralt();
  scheduleSave();
}

/**
 * PDF işleme erişim kaydı. Dosya ADI yazılmaz (TAKBİS dosya adları çoğu zaman malik adı ya
 * da ada/parsel taşır; adlar yalnız şifreli arşivde, en çok 30 gün durur). Yalnızca dosya
 * sayısı ve yüklenen dosyaların arşiv kimlikleri: yönetici erişim kaydından belgeye gidebilsin.
 * @param {string[]} [arsivIdleri] /api/parse'ın verdiği arşiv (yükleme) kimlikleri
 */
export function recordParse(count, ip, ua, arsivIdleri = []) {
  const iso = new Date().toISOString();
  ip = String(ip || '').replace(/^::ffff:/, '');
  const arsiv = [...new Set((Array.isArray(arsivIdleri) ? arsivIdleri : [])
    .filter((x) => typeof x === 'string' && ARSIV_KIMLIK_RE.test(x)))].slice(0, 50);
  appendAccess({ ts: iso, tip: 'pdf', ip, ua: String(ua || ''), adet: count || 1, ...(arsiv.length ? { arsiv } : {}) });

  const dk = dayKey();
  stats.parseRequests++;
  stats.totalParsed += count || 1;
  const d = (stats.daily[dk] = stats.daily[dk] || { visits: 0, parsed: 0, uniq: 0 });
  d.parsed += count || 1;
  scheduleSave();
}

// ---------------------------------------------------------------------------
// Saklama: erişim kaydı ve IP bazında ziyaretçi sayaçları (ERISIM_KAYDI_GUN)
// ---------------------------------------------------------------------------
// Satırlar ekleme sırasıyla yazılır ve hepsi {"ts":"…" ile başlar: süresi dolanlar dosyanın
// başındadır. Dosya günde bir okunur (panelin Trafik sayfası da her açılışta okur); yalnız
// silinecek satır ya da ayıklanacak dosya adı varsa yeniden yazılır.
const ZAMAN_RE = /^\{"ts":"([^"]{10,40})"/;

/**
 * Süresi dolan erişim kayıtlarını ve ziyaretçi sayaçlarını siler; eski sürümlerin erişim
 * kaydına DÜZ yazdığı dosya adlarını ayıklar (yedekten geri yüklenen dosyada da); dosya
 * izinlerini 0600 yapar. Eşzamanlı (appendAccess de eşzamanlı): yeniden yazım sırasında
 * araya kayıt giremez.
 * @returns {{ silinen: number, ayiklanan: number, ziyaretci: number }}
 */
export function erisimKaydiBakimi(simdi = Date.now()) {
  const sonuc = { silinen: 0, ayiklanan: 0, ziyaretci: 0 };
  const sinir = new Date(simdi - ERISIM_KAYDI_GUN * GUN_MS).toISOString();
  for (const [ip, v] of Object.entries(stats.visitors)) {
    if (String(v?.last || '') < sinir) {
      delete stats.visitors[ip];
      sonuc.ziyaretci++;
    }
  }
  if (sonuc.ziyaretci) scheduleSave();
  let metin = '';
  // Süre ve boyut budamasını src/erisim-kaydi.js akışla yapar; bu işlev yalnız eski sürümlerin
  // düz yazdığı dosya adlarını ayıklar. O kayıtlar küçük olduğundan çok büyük dosyada (yeni sürüm
  // ad yazmaz) olay döngüsünü kilitleyecek bütün dosya okuması yapılmaz.
  let boy = 0;
  try { boy = fs.statSync(ACCESS_FILE).size; } catch { /* dosya yok */ }
  if (boy && boy <= 64 * 1024 * 1024) {
    try { metin = fs.readFileSync(ACCESS_FILE, 'utf8'); } catch { /* dosya yok */ }
  }
  const ilk = ZAMAN_RE.exec(metin);
  if (metin.includes('"dosyalar"') || (ilk && ilk[1] < sinir)) {
    const cikti = [];
    for (const satir of metin.split('\n')) {
      if (!satir) continue;
      const m = ZAMAN_RE.exec(satir);
      if (m && m[1] < sinir) {
        sonuc.silinen++;
        continue;
      }
      if (satir.includes('"dosyalar"')) {
        try {
          const k = JSON.parse(satir);
          if (k && typeof k === 'object' && 'dosyalar' in k) {
            delete k.dosyalar;
            cikti.push(JSON.stringify(k));
            sonuc.ayiklanan++;
            continue;
          }
        } catch { /* bozuk satır olduğu gibi kalır */ }
      }
      cikti.push(satir);
    }
    if (sonuc.silinen || sonuc.ayiklanan) {
      try {
        const gecici = ACCESS_FILE + '.tmp';
        fs.writeFileSync(gecici, cikti.length ? cikti.join('\n') + '\n' : '', { mode: DOSYA_IZNI });
        fs.renameSync(gecici, ACCESS_FILE);
      } catch {
        sonuc.silinen = 0; // yazılamadı (izin, disk): yarın yeniden denenir
        sonuc.ayiklanan = 0;
      }
    }
  }
  // Önceki sürümlerin 0644 açtığı dosyalar
  for (const f of [ACCESS_FILE, STATS_FILE]) {
    try { fs.chmodSync(f, DOSYA_IZNI); } catch { /* yok */ }
  }
  return sonuc;
}

let erisimBakimBasladi = false;
/** Sunucu açılışında: bakım hemen ve günde bir çalışır; yalnız sayılar günlüğe yazılır. */
export function erisimKaydiBaslat() {
  if (erisimBakimBasladi) return;
  erisimBakimBasladi = true;
  const calis = () => {
    try {
      const s = erisimKaydiBakimi();
      if (s.silinen || s.ayiklanan || s.ziyaretci) {
        console.log(`  Erişim kaydı bakımı: ${s.silinen} süresi dolan kayıt silindi, ${s.ayiklanan} kayıttan dosya adı ayıklandı, ${s.ziyaretci} ziyaretçi sayacı silindi`);
      }
    } catch { /* yoksay */ }
  };
  calis();
  setInterval(calis, GUN_MS).unref();
}

// Kısa, güvenli belirteç: biçim kimliği ve uyarı kodları yalnızca [a-z0-9-]
const KOD_RE = /^[a-z0-9-]{1,40}$/;
const kod = (x, yedek = '') => (typeof x === 'string' && KOD_RE.test(x) ? x : yedek);

// Eski günleri at (günlük tablolar sınırsız büyümesin)
function gunleriBuda(gunluk) {
  const anahtarlar = Object.keys(gunluk).sort();
  for (const k of anahtarlar.slice(0, Math.max(0, anahtarlar.length - GUN_SINIRI))) delete gunluk[k];
}

/**
 * Bir belgenin okuma sonucunu sayar. İÇERİK ve DOSYA ADI almaz; yalnızca
 * okuma-durumu.js'in ürettiği durum ve uyarı kodları.
 * @param {{ bicim, durum, uyariKodlari, sayfa, ocr, sureMs }} o
 */
export function recordOkuma(o = {}) {
  const durum = OKUMA_DURUMLARI.includes(o.durum) ? o.durum : 'hata';
  const bicim = kod(o.bicim, 'bilinmiyor');
  const kodlar = (Array.isArray(o.uyariKodlari) ? o.uyariKodlari : []).map((x) => kod(x)).filter(Boolean).slice(0, 10);
  const sayfa = Math.max(0, Math.min(100000, Math.round(Number(o.sayfa) || 0)));
  const ocr = !!o.ocr;
  const sureMs = Math.max(0, Math.min(600000, Math.round(Number(o.sureMs) || 0)));

  const ok = stats.okuma;
  ok.toplam[durum]++;
  if (ocr) ok.toplam.ocr++;
  const dk = dayKey();
  const g = (ok.gunluk[dk] = ok.gunluk[dk] || { ...durumSayaci(), ocr: 0 });
  g[durum] = (g[durum] || 0) + 1;
  if (ocr) g.ocr = (g.ocr || 0) + 1;
  // Günlük süre, biçim ve uyarı dökümü: yönetim paneli seçilen döneme göre özetler
  g.sureMs = (Number(g.sureMs) || 0) + sureMs;
  g.bicim = g.bicim && typeof g.bicim === 'object' ? g.bicim : {};
  g.bicim[bicim] = (g.bicim[bicim] || 0) + 1;
  g.uyari = g.uyari && typeof g.uyari === 'object' ? g.uyari : {};
  for (const k of kodlar) g.uyari[k] = (g.uyari[k] || 0) + 1;
  gunleriBuda(ok.gunluk);
  const b = (ok.bicim[bicim] = ok.bicim[bicim] || { toplam: 0, ...durumSayaci() });
  b.toplam++;
  b[durum] = (b[durum] || 0) + 1;
  for (const k of kodlar) ok.uyari[k] = (ok.uyari[k] || 0) + 1;
  ok.sure.toplamMs += sureMs;
  ok.sure.adet++;
  ok.sure.enCokMs = Math.max(ok.sure.enCokMs, sureMs);
  if (durum !== 'tam') {
    ok.sonSorunlar.unshift({ bicim, durum, uyariKodlari: kodlar, sayfa, ocr, sureMs });
    if (ok.sonSorunlar.length > SON_SORUN_SINIRI) ok.sonSorunlar.length = SON_SORUN_SINIRI;
  }
  scheduleSave();
}

/**
 * Kullanıcının "Hatalı okuma bildir" notu. Not, kişisel veri içermemesi
 * istenerek alınır; yine de yalnızca son 500 not tutulur ve erişim kaydına
 * not YAZILMAZ (yalnızca işlemin yapıldığı).
 */
export function recordGeriBildirim({ bolum, not = '', bicim, arsivId, arsivVardi } = {}, ip, ua) {
  if (!GERI_BILDIRIM_BOLUMLERI.includes(bolum)) throw new Error('Geçersiz bölüm');
  const temizNot = String(not).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
  const gb = stats.geriBildirim;
  gb.toplam++;
  gb.bolum[bolum] = (gb.bolum[bolum] || 0) + 1;
  const dk = dayKey();
  gb.gunluk[dk] = (gb.gunluk[dk] || 0) + 1;
  gunleriBuda(gb.gunluk);
  // Arşiv kimliği yalnızca desene uyuyorsa saklanır (bildirilen belge panelde açılabilsin).
  // arsivVardi: bildirim geldiğinde kimlik arşivde var mıydı (uç herkese açık; uydurma ya da
  // süresi çoktan dolmuş kimlik panelde "silinmiş" diye gösterilmesin)
  const arsiv = typeof arsivId === 'string' && ARSIV_KIMLIK_RE.test(arsivId)
    ? { arsivId, ...(typeof arsivVardi === 'boolean' ? { arsivVardi } : {}) } : {};
  // Zaman damgası saate yuvarlanır: not erişim kaydındaki tek bir satıra bağlanamasın
  gb.son.unshift({ ts: saatDamgasi(), bolum, not: temizNot, bicim: kod(bicim, ''), ...arsiv });
  if (gb.son.length > SON_NOT_SINIRI) gb.son.length = SON_NOT_SINIRI;
  // Erişim kaydına yalnızca işlemin yapıldığı yazılır; IP ve tarayıcı YAZILMAZ: notlar ve erişim
  // satırları aynı sırayla eklendiği için saatlik damga bile bir günün k'ıncı notunu k'ıncı
  // satırın IP'sine bağlamaya yeterdi.
  appendAccess({ ts: new Date().toISOString(), tip: 'geri-bildirim' });
  scheduleSave();
}

/** Okuma kalitesi özeti (panel ve testler için). */
export function okumaOzeti(gun = 14) {
  const ok = stats.okuma;
  const t = ok.toplam;
  const toplam = OKUMA_DURUMLARI.reduce((a, d) => a + (t[d] || 0), 0);
  const gunler = [];
  const bugun = new Date(dayKey() + 'T00:00:00Z');
  for (let i = gun - 1; i >= 0; i--) {
    const k = new Date(bugun.getTime() - i * 86400000).toISOString().slice(0, 10);
    gunler.push({ tarih: k, ...durumSayaci(), ocr: 0, ...(ok.gunluk[k] || {}) });
  }
  return {
    toplam, ...t,
    tamOrani: toplam ? t.tam / toplam : null,
    ortalamaMs: ok.sure.adet ? Math.round(ok.sure.toplamMs / ok.sure.adet) : 0,
    enCokMs: ok.sure.enCokMs,
    gunler,
    bicim: ok.bicim,
    uyari: ok.uyari,
    sonSorunlar: ok.sonSorunlar,
    geriBildirim: stats.geriBildirim,
  };
}

// User-Agent'ı kısa, okunur metne çevir: "Chrome · Windows · Mobil"
export function uaToText(ua = '') {
  ua = String(ua);
  if (!ua) return '—';
  let b = 'Diğer';
  if (/edg(a|ios)?\//i.test(ua)) b = 'Edge';
  else if (/opr\/|opera/i.test(ua)) b = 'Opera';
  else if (/samsungbrowser/i.test(ua)) b = 'Samsung Internet';
  else if (/firefox\//i.test(ua)) b = 'Firefox';
  else if (/chrome\//i.test(ua)) b = 'Chrome';
  else if (/safari\//i.test(ua)) b = 'Safari';
  else if (/wget|curl|python|bot|spider|crawler/i.test(ua)) b = 'Bot/Araç';
  let os = '';
  if (/windows nt/i.test(ua)) os = 'Windows';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/mac os x/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';
  const mob = /mobile/i.test(ua) && !/ipad/i.test(ua) ? ' · Mobil' : '';
  return b + (os ? ' · ' + os : '') + mob;
}

// Erişim kaydından TEK BİR SAYFA oku (en yeni başta) + toplam kayıt sayısı.
//
// Eskiden accessAll() son 100.000 satırın TAMAMINI JSON.parse ediyor, sonra
// bunlardan yalnızca 50'si gösteriliyordu; her /stats görüntülemesi yüzlerce MB
// geçici nesne üretiyordu. Artık yalnızca istenen 50 satır ayrıştırılır.
// Görünen çıktı birebir aynıdır (en yeni kayıt en üstte).
// `offsetFn(toplam)` sayfayı toplam kayıt sayısına göre seçer. Dosya artık bütünüyle okunmaz:
// sondan geriye yalnızca gereken satırların yeri bulunur (src/erisim-kaydi.js); 512 MB'ı aşan
// kayıtta panel "0 kayıt" göstermez.
function accessSayfa(offsetFn, limit = 50, tavan = 100000) {
  return erisim.sayfa(offsetFn, limit, tavan);
}

function lastNDays(n) {
  const out = [];
  const today = new Date(dayKey() + 'T00:00:00Z');
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const k = d.toISOString().slice(0, 10);
    const e = stats.daily[k] || { visits: 0, parsed: 0, uniq: 0 };
    out.push({ date: k, visits: e.visits, parsed: e.parsed, uniq: e.uniq });
  }
  return out;
}

export function snapshot() {
  const visitorCount = Object.keys(stats.visitors).length;
  let returning = 0;
  for (const v of Object.values(stats.visitors)) if (v.count > 1) returning++;
  const days14 = lastNDays(14);
  const last7 = lastNDays(7).reduce((s, d) => s + d.visits, 0);
  const today = stats.daily[dayKey()] || { visits: 0, parsed: 0, uniq: 0 };
  return {
    totalVisits: stats.totalVisits,
    uniqueVisitors: visitorCount,
    returningVisitors: returning,
    totalParsed: stats.totalParsed,
    parseRequests: stats.parseRequests,
    botHits: stats.botHits || 0,
    lastVisit: stats.lastVisit,
    firstSeen: stats.firstSeen,
    todayVisits: today.visits,
    todayUniq: today.uniq,
    todayParsed: today.parsed,
    last7Visits: last7,
    daily: days14,
  };
}

// ---------------------------------------------------------------------------
// Yönetim paneli (JSON): eski /stats sayfasının gösterdiği her şey
// ---------------------------------------------------------------------------
const tamSayi = (x, varsayilan, alt, ust) => {
  const n = Math.floor(Number(x));
  return Number.isFinite(n) ? Math.max(alt, Math.min(ust, n)) : varsayilan;
};

/**
 * Trafik: ziyaret/PDF sayaçları, günlük seri, IP bazında ziyaretçiler ve
 * KVKK/5651 erişim kayıtları (ikisi de sayfalı, en yeni başta). IP'ler yalnızca
 * oturum açmış yöneticiye gider.
 */
export function trafikOzeti({ gun = 30, zsayfa = 1, esayfa = 1, boyut = SAYFA_BOYU } = {}) {
  const s = snapshot();
  const g = tamSayi(gun, 30, 1, 365);
  const b = tamSayi(boyut, SAYFA_BOYU, 1, 100);
  const gunluk = lastNDays(g).map((d) => ({ tarih: d.date, ziyaret: d.visits, tekil: d.uniq, pdf: d.parsed }));

  const tumZiyaretci = Object.entries(stats.visitors)
    .map(([ip, v]) => ({ ip, ...v }))
    .sort((a, c) => String(c.last).localeCompare(String(a.last)));
  const zSayfaSayisi = Math.max(1, Math.ceil(tumZiyaretci.length / b));
  const zs = clampPage(zsayfa, zSayfaSayisi);

  let es = 1;
  const log = accessSayfa((toplam) => {
    es = clampPage(esayfa, Math.max(1, Math.ceil(toplam / b)));
    return (es - 1) * b;
  }, b);

  return {
    ozet: {
      toplamZiyaret: s.totalVisits,
      tekilZiyaretci: s.uniqueVisitors,
      tekrarEden: s.returningVisitors,
      bugunZiyaret: s.todayVisits,
      bugunTekil: s.todayUniq,
      bugunPdf: s.todayParsed,
      son7Ziyaret: s.last7Visits,
      islenenPdf: s.totalParsed,
      islemSayisi: s.parseRequests,
      bot: s.botHits,
      ilkKayit: s.firstSeen,
      sonZiyaret: s.lastVisit,
      donemZiyaret: gunluk.reduce((a, d) => a + d.ziyaret, 0),
      donemPdf: gunluk.reduce((a, d) => a + d.pdf, 0),
    },
    gunluk,
    ziyaretciler: {
      toplam: tumZiyaretci.length,
      sayfa: zs,
      boyut: b,
      kayitlar: tumZiyaretci.slice((zs - 1) * b, zs * b).map((v) => ({
        ip: v.ip, adet: v.count, ilk: v.first, son: v.last, tarayici: uaToText(v.ua),
      })),
    },
    erisim: {
      toplam: log.toplam,
      sayfa: es,
      boyut: b,
      kayitlar: log.rows.map((k) => ({
        t: k.ts,
        tip: k.tip,
        ip: k.ip,
        tarayici: uaToText(k.ua),
        ...(k.adet ? { adet: k.adet } : {}),
        ...(Array.isArray(k.arsiv) && k.arsiv.length ? { arsiv: k.arsiv.filter((x) => typeof x === 'string' && ARSIV_KIMLIK_RE.test(x)) } : {}),
        // Eski sürümün düz yazdığı adlar (erisimKaydiBakimi ayıklayana dek)
        ...(Array.isArray(k.dosyalar) && k.dosyalar.length ? { dosyalar: k.dosyalar } : {}),
      })),
    },
  };
}

const gbKaydi = (n) => ({
  t: n.ts, bolum: n.bolum, not: n.not, bicim: n.bicim,
  ...(n.arsivId ? { arsivId: n.arsivId } : {}),
  ...(n.arsivId && typeof n.arsivVardi === 'boolean' ? { arsivVardi: n.arsivVardi } : {}),
});

/** "Hatalı okuma bildir" notları, en yeni başta, sayfalı. toplam: listelenebilen not; tumu: bugüne kadarki bildirim. */
export function geriBildirimListesi({ sayfa = 1, boyut = SAYFA_BOYU } = {}) {
  const gb = stats.geriBildirim;
  const b = tamSayi(boyut, SAYFA_BOYU, 1, 100);
  const sayfaSayisi = Math.max(1, Math.ceil(gb.son.length / b));
  const s = clampPage(sayfa, sayfaSayisi);
  return {
    toplam: gb.son.length,
    sayfa: s,
    boyut: b,
    tumu: gb.toplam,
    bolumler: { ...gb.bolum },
    kayitlar: gb.son.slice((s - 1) * b, s * b).map(gbKaydi),
  };
}

/**
 * Bir arşiv kaydına bağlı notlar (belge ayrıntısında gösterilir). Kimlik listesi verilebilir:
 * kaydın asıl kimliği + aynı PDF'in sonraki yüklemelerine verilen yükleme kimlikleri.
 */
export function geriBildirimleriBul(arsivIdleri) {
  const idler = new Set((Array.isArray(arsivIdleri) ? arsivIdleri : [arsivIdleri])
    .filter((x) => typeof x === 'string' && ARSIV_KIMLIK_RE.test(x)));
  if (!idler.size) return [];
  return stats.geriBildirim.son.filter((n) => idler.has(n.arsivId)).map(gbKaydi);
}

// ---------------------------------------------------------------------------
// İstatistik sayfası (HTML) — sayfalamalı listeler
// ---------------------------------------------------------------------------
function fmtDate(iso) {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }); } catch { return iso; }
}
function escH(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function clampPage(p, pages) {
  p = parseInt(p, 10);
  if (!Number.isFinite(p) || p < 1) p = 1;
  return Math.min(p, pages);
}

// « ‹ 1 … 4 5 6 … 99 › » biçiminde sayfalama bağlantıları
function pagerHtml(page, pages, hrefFor) {
  if (pages <= 1) return '';
  const parts = [];
  const add = (p, label, cur) => parts.push(
    cur ? `<span class="cur">${label}</span>` : `<a href="${hrefFor(p)}">${label}</a>`
  );
  if (page > 1) add(page - 1, '‹ Önceki', false);
  const around = [...new Set(
    [1, 2, page - 1, page, page + 1, pages - 1, pages].filter((p) => p >= 1 && p <= pages)
  )].sort((a, b) => a - b);
  let last = 0;
  for (const p of around) {
    if (p - last > 1) parts.push('<span class="dots">…</span>');
    add(p, String(p), p === page);
    last = p;
  }
  if (page < pages) add(page + 1, 'Sonraki ›', false);
  return `<div class="pager">${parts.join('')}</div>`;
}

export function renderStatsPage(query = {}) {
  const s = snapshot();

  // --- Ziyaretçi listesi (IP bazında), sayfalı ---
  const allVisitors = Object.entries(stats.visitors)
    .map(([ip, v]) => ({ ip, ...v }))
    .sort((a, b) => String(b.last).localeCompare(String(a.last)));
  const vPages = Math.max(1, Math.ceil(allVisitors.length / SAYFA_BOYU));
  const vp = clampPage(query.vp, vPages);
  const visitorsPage = allVisitors.slice((vp - 1) * SAYFA_BOYU, vp * SAYFA_BOYU);

  // --- Erişim kayıtları, sayfalı (dosya tek okunur, yalnızca 50 satır ayrıştırılır) ---
  let lp = 1, lPages = 1;
  const log = accessSayfa((toplam) => {
    lPages = Math.max(1, Math.ceil(toplam / SAYFA_BOYU));
    lp = clampPage(query.lp, lPages);
    return (lp - 1) * SAYFA_BOYU;
  }, SAYFA_BOYU);
  const logsPage = log.rows;
  const logToplam = log.toplam;

  const vHref = (p) => `/stats?vp=${p}&lp=${lp}#ips`;
  const lHref = (p) => `/stats?vp=${vp}&lp=${p}#log`;

  const maxV = Math.max(1, ...s.daily.map((d) => d.visits));
  const bars = s.daily.map((d) => {
    const h = Math.round((d.visits / maxV) * 100);
    const label = d.date.slice(5).replace('-', '/');
    return `<div class="bar"><div class="bcount">${d.visits}</div><div class="bfill" style="height:${h}%"></div><div class="blabel">${label}</div></div>`;
  }).join('');

  const card = (label, value, sub) =>
    `<div class="card"><div class="cv">${value}</div><div class="cl">${label}</div>${sub ? `<div class="cs">${sub}</div>` : ''}</div>`;

  const visitorRows = visitorsPage.map((v) => `<tr>
    <td class="mono">${escH(v.ip)}</td><td>${v.count}</td>
    <td>${fmtDate(v.first)}</td><td>${fmtDate(v.last)}</td>
    <td>${escH(uaToText(v.ua))}</td></tr>`).join('') ||
    '<tr><td colspan="5" class="dim">Kayıt yok</td></tr>';

  const logRows = logsPage.map((k) => {
    const tip = k.tip === 'pdf'
      ? `PDF İşleme (${k.adet || 1})${k.dosyalar?.length ? ': ' + escH(k.dosyalar.join(', ')) : ''}`
      : k.tip === 'bot' ? 'Bot/İzleme' : k.tip === 'geri-bildirim' ? 'Geri Bildirim'
        : k.tip === 'atlanan' ? `Yazılmayan satır: ${Number(k.sel) || 0} (istek seli) · ${Number(k.tavan) || 0} (boyut tavanı)` : 'Ziyaret';
    const cls = k.tip === 'pdf' ? 'tp' : k.tip === 'bot' || k.tip === 'atlanan' ? 'tb' : k.tip === 'geri-bildirim' ? 'tg' : 'tz';
    return `<tr><td>${fmtDate(k.ts)}</td><td class="mono">${escH(k.ip)}</td>
      <td><span class="chip ${cls}">${tip}</span></td><td>${escH(uaToText(k.ua))}</td></tr>`;
  }).join('') || '<tr><td colspan="4" class="dim">Kayıt yok</td></tr>';

  // --- Okuma kalitesi ---
  const ok = okumaOzeti(14);
  const yuzde = (x) => (x == null ? '—' : `%${(x * 100).toFixed(1).replace('.', ',')}`);
  const DURUM_ADI = { tam: 'Tam', kismi: 'Kısmi', bos: 'Boş', taranmis: 'Taranmış', hata: 'Hata' };
  const durumChip = (d) => `<span class="chip d-${escH(d)}">${escH(DURUM_ADI[d] || d)}</span>`;
  const okumaGunRows = [...ok.gunler].reverse().map((g) => {
    const top = g.tam + g.kismi + g.bos + g.taranmis + g.hata;
    return `<tr><td class="mono">${escH(g.tarih)}</td><td>${g.tam}</td><td>${g.kismi}</td><td>${g.bos}</td>
      <td>${g.taranmis}</td><td>${g.hata}</td><td>${g.ocr || 0}</td><td>${top ? yuzde(g.tam / top) : '—'}</td></tr>`;
  }).join('');
  const bicimRows = Object.entries(ok.bicim).sort((a, b) => b[1].toplam - a[1].toplam).map(([b, v]) =>
    `<tr><td class="mono">${escH(b)}</td><td>${v.toplam}</td><td>${v.tam || 0}</td><td>${v.kismi || 0}</td>
      <td>${v.bos || 0}</td><td>${v.taranmis || 0}</td><td>${v.hata || 0}</td><td>${yuzde(v.toplam ? (v.tam || 0) / v.toplam : null)}</td></tr>`).join('')
    || '<tr><td colspan="8" class="dim">Henüz okuma yok</td></tr>';
  const uyariRows = Object.entries(ok.uyari).sort((a, b) => b[1] - a[1]).map(([k, n]) =>
    `<tr><td>${escH(UYARI_ADLARI[k] || k)} <span class="mono dimm">${escH(k)}</span></td><td>${n}</td></tr>`).join('')
    || '<tr><td colspan="2" class="dim">Uyarı yok</td></tr>';
  const sorunRows = ok.sonSorunlar.slice(0, 100).map((e) => `<tr><td class="mono">${escH(e.bicim)}</td>
      <td>${durumChip(e.durum)}</td><td>${(e.uyariKodlari || []).map((k) => escH(UYARI_ADLARI[k] || k)).join(', ') || '—'}</td>
      <td>${e.sayfa || '—'}</td><td>${e.ocr ? 'evet' : '—'}</td><td>${e.sureMs ? `${e.sureMs} ms` : '—'}</td></tr>`).join('')
    || '<tr><td colspan="6" class="dim">Sorunlu okuma yok</td></tr>';
  const gb = ok.geriBildirim;
  const BOLUM_ADI = { tapu: 'Tapu kaydı', serh: 'Şerh / beyan', malik: 'Malik', ipotek: 'İpotek', diger: 'Diğer' };
  const gbBolum = Object.entries(gb.bolum).map(([b, n]) => `<span class="pill">${escH(BOLUM_ADI[b] || b)} <b>${n}</b></span>`).join('');
  const gbRows = gb.son.slice(0, 100).map((n) => `<tr><td>${fmtDate(n.ts)}</td><td>${escH(BOLUM_ADI[n.bolum] || n.bolum)}</td>
      <td class="mono">${escH(n.bicim || '—')}</td><td class="not">${escH(n.not) || '<span class="dim">(not yok)</span>'}</td></tr>`).join('')
    || '<tr><td colspan="4" class="dim">Geri bildirim yok</td></tr>';
  const sorunlu = ok.kismi + ok.bos + ok.taranmis + ok.hata;

  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta name="robots" content="noindex, nofollow"/>
<title>TAKBIS — İstatistikler</title>
<style>
  :root{--bg:#0f172a;--card:#1e293b;--card2:#273449;--line:#334155;--txt:#e2e8f0;--muted:#94a3b8;--accent:#38bdf8;--green:#22c55e;--amber:#f59e0b;--pink:#f0abfc;}
  *{box-sizing:border-box;} body{margin:0;background:var(--bg);color:var(--txt);font-family:"Segoe UI",system-ui,sans-serif;}
  header{padding:18px 28px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;background:linear-gradient(90deg,#0c1a33,#0f172a);}
  header h1{font-size:18px;margin:0;} header .sub{color:var(--muted);font-size:12px;}
  .wrap{max-width:1100px;margin:0 auto;padding:24px 20px 60px;}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;margin-bottom:26px;}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;}
  .card .cv{font-size:28px;font-weight:800;color:var(--accent);line-height:1.1;}
  .card .cl{color:var(--muted);font-size:13px;margin-top:6px;}
  .card .cs{color:#64748b;font-size:11px;margin-top:3px;}
  .panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px 20px;margin-bottom:22px;}
  .panel h2{font-size:14px;margin:0 0 14px;color:var(--accent);text-transform:uppercase;letter-spacing:.5px;}
  .panel h2 .meta{color:#64748b;font-weight:400;text-transform:none;letter-spacing:0;font-size:12px;}
  .chart{display:flex;align-items:flex-end;gap:8px;height:170px;padding-top:18px;}
  .bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;}
  .bfill{width:70%;max-width:34px;background:linear-gradient(180deg,var(--accent),#0ea5e9);border-radius:5px 5px 0 0;min-height:2px;}
  .bcount{font-size:11px;color:var(--muted);margin-bottom:4px;}
  .blabel{font-size:10px;color:#64748b;margin-top:6px;white-space:nowrap;}
  table{width:100%;border-collapse:collapse;font-size:12.5px;}
  th,td{text-align:left;padding:7px 9px;border:1px solid var(--line);vertical-align:top;}
  th{background:var(--card2);color:var(--muted);font-weight:600;white-space:nowrap;}
  .mono{font-family:Consolas,monospace;font-size:12px;color:#7dd3fc;white-space:nowrap;}
  .dim{color:var(--muted);font-style:italic;}
  .chip{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:700;}
  .chip.tz{background:#1e3a5f;color:#7dd3fc;} .chip.tp{background:#143824;color:#86efac;} .chip.tb{background:#3a2e10;color:#fcd34d;}
  .note{color:#64748b;font-size:11.5px;text-align:center;margin-top:20px;line-height:1.7;}
  .top{display:flex;gap:10px;align-items:center;margin-bottom:18px;}
  .top a{margin-left:auto;color:var(--accent);text-decoration:none;font-size:13px;border:1px solid var(--line);padding:6px 12px;border-radius:7px;}
  .top a:hover{border-color:var(--accent);}
  .pager{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:14px;align-items:center;}
  .pager a,.pager .cur{min-width:34px;text-align:center;padding:6px 10px;border-radius:7px;border:1px solid var(--line);color:var(--txt);text-decoration:none;font-size:12.5px;}
  .pager a:hover{border-color:var(--accent);color:var(--accent);}
  .pager .cur{background:var(--accent);color:#04263a;border-color:var(--accent);font-weight:700;}
  .pager .dots{color:var(--muted);padding:6px 2px;}
  .chip.tg{background:#3b2350;color:#f0abfc;}
  .chip.d-tam{background:#143824;color:#86efac;} .chip.d-kismi{background:#3a2e10;color:#fcd34d;}
  .chip.d-bos{background:#273449;color:#cbd5e1;} .chip.d-taranmis{background:#1e3a5f;color:#7dd3fc;} .chip.d-hata{background:#4a1d1d;color:#fca5a5;}
  .card.kalite .cv{color:var(--green);} .card.uyari .cv{color:var(--amber);} .card.gb .cv{color:var(--pink);}
  .two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:22px;} .two .panel{margin-bottom:0;min-width:0;}
  .dimm{color:#64748b;font-size:11px;} .pill{display:inline-block;border:1px solid var(--line);border-radius:99px;padding:3px 10px;margin:0 6px 6px 0;font-size:12px;color:var(--muted);}
  .pill b{color:var(--txt);} td.not{max-width:520px;white-space:pre-wrap;word-break:break-word;}
  .scroll{overflow-x:auto;max-width:100%;}
  @media (max-width:760px){.two{grid-template-columns:minmax(0,1fr);} header{padding:14px 16px;} .wrap{padding:18px 12px 40px;}
    .grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;} .card{padding:14px;} .card .cv{font-size:24px;}
    .chart{gap:4px;overflow-x:auto;} .bar{min-width:22px;}}
</style></head><body>
<header><div style="font-size:24px">📊</div><div><h1>TAKBIS İstatistikleri</h1><div class="sub">Yönetici paneli · ${fmtDate(new Date().toISOString())}</div></div></header>
<div class="wrap">
  <div class="top"><a href="/stats">↻ Yenile</a></div>
  <div class="grid">
    ${card('Toplam Ziyaret', s.totalVisits)}
    ${card('Tekil Ziyaretçi', s.uniqueVisitors, 'farklı IP (IPv6’da /64)')}
    ${card('Tekrar Eden', s.returningVisitors)}
    ${card('Bugün', s.todayVisits, s.todayUniq + ' tekil')}
    ${card('Son 7 Gün', s.last7Visits, 'ziyaret')}
    ${card('İşlenen PDF', s.totalParsed, s.parseRequests + ' işlem')}
    ${card('Bot/İzleme', s.botHits, 'sayılmayan istek')}
  </div>
  <div class="grid">
    <div class="card kalite"><div class="cv">${yuzde(ok.tamOrani)}</div><div class="cl">Okuma Kalitesi</div><div class="cs">${ok.toplam} belgenin ${ok.tam} tanesi tam okundu</div></div>
    <div class="card uyari"><div class="cv">${sorunlu}</div><div class="cl">Sorunlu Okuma</div><div class="cs">${ok.kismi} kısmi · ${ok.bos} boş · ${ok.taranmis} taranmış · ${ok.hata} hata</div></div>
    ${card('OCR ile Okunan', ok.ocr || 0, 'taranmış sayfa okuması')}
    ${card('Ortalama Süre', ok.ortalamaMs ? `${ok.ortalamaMs} ms` : '—', ok.enCokMs ? `en uzun ${ok.enCokMs} ms` : '')}
    <div class="card gb"><div class="cv">${gb.toplam}</div><div class="cl">Hatalı Okuma Bildirimi</div><div class="cs">kullanıcı geri bildirimi</div></div>
  </div>

  <div class="panel" id="okuma"><h2>📑 Okuma Kalitesi — Son 14 Gün <span class="meta">— durumlar belge başına; içerik ve dosya adı tutulmaz</span></h2>
    <div class="scroll"><table><thead><tr><th>Gün</th><th>Tam</th><th>Kısmi</th><th>Boş</th><th>Taranmış</th><th>Hata</th><th>OCR</th><th>Tam oranı</th></tr></thead>
    <tbody>${okumaGunRows}</tbody></table></div></div>

  <div class="two">
    <div class="panel"><h2>Biçime Göre</h2><div class="scroll"><table><thead><tr><th>Biçim</th><th>Toplam</th><th>Tam</th><th>Kısmi</th><th>Boş</th><th>Taranmış</th><th>Hata</th><th>Tam oranı</th></tr></thead>
      <tbody>${bicimRows}</tbody></table></div></div>
    <div class="panel"><h2>Uyarı Kodları</h2><table><thead><tr><th>Uyarı</th><th>Adet</th></tr></thead><tbody>${uyariRows}</tbody></table></div>
  </div>
  <div style="height:22px"></div>

  <div class="panel" id="sorunlar"><h2>Son Sorunlu Okumalar <span class="meta">— en fazla 100, en yenisi üstte; içeriksiz özet, zamanı tutulmaz</span></h2>
    <div class="scroll"><table><thead><tr><th>Biçim</th><th>Durum</th><th>Uyarılar</th><th>Sayfa</th><th>OCR</th><th>Süre</th></tr></thead>
    <tbody>${sorunRows}</tbody></table></div></div>

  <div class="panel" id="geri-bildirim"><h2>📮 Hatalı Okuma Bildirimleri <span class="meta">— toplam ${gb.toplam}; son 100 not</span></h2>
    <div>${gbBolum}</div>
    <div class="scroll"><table><thead><tr><th>Tarih · Saat</th><th>Bölüm</th><th>Biçim</th><th>Not</th></tr></thead>
    <tbody>${gbRows}</tbody></table></div></div>
  <div class="panel"><h2>Son 14 Gün — Günlük Ziyaret</h2><div class="chart">${bars}</div></div>

  <div class="panel" id="ips"><h2>👥 Ziyaretçiler (IP Bazında)
    <span class="meta">— toplam ${allVisitors.length} IP · sayfa ${vp}/${vPages}</span></h2>
    <div class="scroll"><table><thead><tr><th>IP Adresi / IPv6 Bloğu</th><th>Ziyaret</th><th>İlk Giriş</th><th>Son Giriş</th><th>Tarayıcı / Cihaz</th></tr></thead>
    <tbody>${visitorRows}</tbody></table></div>
    ${pagerHtml(vp, vPages, vHref)}</div>

  <div class="panel" id="log"><h2>🗂️ Erişim Kayıtları — KVKK/5651
    <span class="meta">— toplam ${logToplam} kayıt · sayfa ${lp}/${lPages}</span></h2>
    <div class="scroll"><table><thead><tr><th>Tarih · Saat</th><th>IP Adresi</th><th>İşlem</th><th>Tarayıcı / Cihaz</th></tr></thead>
    <tbody>${logRows}</tbody></table></div>
    ${pagerHtml(lp, lPages, lHref)}</div>

  <div class="note">🔒 Yüklenen PDF’ler şifrelenmiş olarak en çok 30 gün saklanır ve süre sonunda otomatik silinir; erişim yalnızca yönetim panelinden ve kayıt altındadır.<br>
  Erişim kayıtları (IP, tarih-saat, tarayıcı, işlem) yasal saklama yükümlülüğü (KVKK / 5651 sayılı Kanun) kapsamında tutulur.<br>
  Sağlık kontrolü ve bot/izleme istekleri ziyaret sayılarına dahil edilmez.</div>
</div></body></html>`;
}
