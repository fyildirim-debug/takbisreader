/**
 * Yüklenen PDF'lerin şifreli arşivi (yönetim paneli; en çok 30 gün).
 *
 * Neden: okuma doğruluğunu geliştirmenin yolu, hatalı okunan belgenin KENDİSİNİ
 * görmektir. Yüklenen her PDF (okuma başarısız olsa da; analiz için en değerlisi
 * odur) okuma çıktısıyla birlikte saklanır. Kullanıcıya bu açıkça bildirilir
 * (yükleme alanı, gizlilik sayfası); süre dolunca kayıt otomatik ve kalıcı silinir.
 *
 * Diskte DÜZ içerik yoktur. PDF ve okuma çıktısı (dosya adı dahil) AES-256-GCM
 * ile şifrelenir; AAD kayıt kimliğidir: şifreli dosya başka bir kaydın adına
 * taşınırsa çözülmez. Açık dizin (dizin.json) yalnızca kişisel olmayan alanları
 * tutar: zaman, boyut, sayfa/kayıt sayısı, biçim, durum, uyarı kodları, sha256.
 *
 *   DATA_DIR/arsiv/dizin.json                 açık dizin (atomik: geçici dosya + rename)
 *   DATA_DIR/arsiv/<YYYY-MM>/<id>.pdf.enc     'TKA1' | IV (12) | etiket (16) | şifreli PDF
 *   DATA_DIR/arsiv/<YYYY-MM>/<id>.json.enc    aynı biçim: { id, dosyaAdi, sonuclar, sureMs, motor }
 *
 * Anahtar (PDF_ARSIV_ANAHTARI, 32 bayt base64) yoksa ya da geçersizse arşiv
 * KAPALIDIR: yeni kayıt yazılmaz, site çalışmaya devam eder, panel nedenini
 * gösterir. Kapalıyken de saklama süresi işler: daha önce yazılmış kayıtlar
 * süresi dolunca silinir (30 gün sözü anahtardan bağımsızdır).
 *
 * Yazma /api/parse yanıtını bekletmez: kimlik hemen üretilir, şifreleme ve
 * yazma yanıt gönderildikten sonra arka planda, sırayla yapılır. Hata yutulur;
 * günlüğe yalnızca hata KODU yazılır (içerik, dosya adı, yol yok).
 *
 * Yükleme kimliği: aynı PDF yeniden yüklenince yeni dosya yazılmaz, ama yükleyene
 * ilk kaydın kimliği de VERİLMEZ. Kimlik ilk yüklemenin zamanını taşır; başka biri
 * aynı belgeyi yüklediğinde onu alsaydı, belgenin bu sitede daha önce (ve ne zaman)
 * işlendiğini öğrenirdi. Her yinelenen yükleme kendi zamanını taşıyan yeni bir
 * kimlik (takma) alır; takma, kaydın asıl kimliğine çözülür (geri bildirim, panel).
 */
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { dosyaDurumu } from './belge/coklu.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Arşiv kimliği: 'a' + zaman damgası (base36) + 4 bayt rastgele (hex). Her uçta bu desenle doğrulanır. */
export const KIMLIK_RE = /^a[0-9a-z]{8,12}[0-9a-f]{8}$/;

const SIHIR = Buffer.from('TKA1', 'latin1');
const IV_BOYU = 12;
const ETIKET_BOYU = 16;
const BASLIK_BOYU = SIHIR.length + IV_BOYU + ETIKET_BOYU;
const GUN_MS = 86400000;
const SAAT_MS = 3600000;
/**
 * Saklama süresinin üst sınırı. Sitedeki bütün metinler (gizlilik sayfası, SSS, yükleme
 * bildirimi, güncelleme notu) "en çok 30 gün" der; ortam değişkeni bu sözü aşamaz.
 */
export const AZAMI_SAKLAMA_GUN = 30;
/** Kayıt başına saklanan yükleme kimliği (takma) sayısı; fazlası en eskiden düşer. */
const TAKMA_EN_COK = 100;
/** Liste/arama isteği başına en çok bu kadar şifreli kayıt çözülür (büyük arşivde istek kısa kalsın). */
export const ISTEK_BASINA_COZME = 50;
const DOSYA_RE = /^(a[0-9a-z]{8,12}[0-9a-f]{8})\.(pdf|json)\.enc(\.tmp)?$/;
const AY_RE = /^\d{4}-\d{2}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const KOD_RE = /^[a-z0-9-]{1,40}$/;
const DURUMLAR = ['tam', 'kismi', 'bos', 'taranmis', 'hata'];
const SIRALAR = new Set(['yeni', 'eski', 'buyuk']);

/** Motor sürümü: package.json (arşivlenen okumanın hangi sürümle yapıldığı). */
export const MOTOR_SURUMU = (() => {
  try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || ''); } catch { return ''; }
})();

export class ArsivHatasi extends Error {
  /** @param {'gecersiz'|'yok'|'kapali'|'bozuk'} kod */
  constructor(kod, mesaj) {
    super(mesaj);
    this.name = 'ArsivHatasi';
    this.kod = kod;
  }
}

// Günlüğe yalnızca hata KODU (ENOSPC, EACCES…) yazılır: ileti yol ya da içerik taşıyabilir.
const hataKodu = (e) => String((e && (e.code || e.name)) || 'bilinmeyen').replace(/[^\w-]/g, '').slice(0, 40) || 'bilinmeyen';

// Gün ve ay anahtarı Türkiye saatine göre (stats.js ile aynı): gece yarısı yüklenen belge doğru aya düşer.
const GUN_BICIM = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function gunAnahtari(ms) {
  try { return GUN_BICIM.format(new Date(ms)); } catch { return new Date(ms).toISOString().slice(0, 10); }
}
const iso = (ms) => new Date(ms).toISOString();

/**
 * PDF_ARSIV_ANAHTARI değerini çözer. 32 baytlık base64 olmalı; yer tutucu gibi
 * duran (çok az farklı bayt içeren, ör. "AAAA…") anahtar da geçersiz sayılır.
 * @returns {{ anahtar: Buffer|null, neden: string|null }}
 */
export function anahtarCoz(deger) {
  const metin = String(deger ?? '').trim();
  if (!metin) {
    return { anahtar: null, neden: 'PDF_ARSIV_ANAHTARI tanımlı değil; yüklenen PDF’ler arşivlenmiyor.' };
  }
  const bayt = /^[A-Za-z0-9+/_-]{43}=?$/.test(metin) ? Buffer.from(metin, 'base64') : null;
  if (!bayt || bayt.length !== 32 || new Set(bayt).size < 8) {
    return {
      anahtar: null,
      neden: 'PDF_ARSIV_ANAHTARI geçersiz: 32 baytlık rastgele bir base64 anahtar olmalı (openssl rand -base64 32); arşiv kapalı.',
    };
  }
  return { anahtar: bayt, neden: null };
}

/** 'TKA1' | IV | etiket | AES-256-GCM şifreli veri; AAD = kayıt kimliği. */
export function sifrele(acik, anahtar, id) {
  const iv = crypto.randomBytes(IV_BOYU);
  const c = crypto.createCipheriv('aes-256-gcm', anahtar, iv, { authTagLength: ETIKET_BOYU });
  c.setAAD(Buffer.from(String(id), 'utf8'));
  const govde = Buffer.concat([c.update(acik), c.final()]);
  return Buffer.concat([SIHIR, iv, c.getAuthTag(), govde]);
}

/** sifrele()'nin tersi. Bozuk, kurcalanmış, başka kimliğe taşınmış ya da başka anahtarla yazılmış dosyada ArsivHatasi('bozuk'). */
export function coz(sifreli, anahtar, id) {
  if (!Buffer.isBuffer(sifreli) || sifreli.length < BASLIK_BOYU || !sifreli.subarray(0, SIHIR.length).equals(SIHIR)) {
    throw new ArsivHatasi('bozuk', 'Arşiv dosyası tanınmadı (bozuk).');
  }
  const iv = sifreli.subarray(SIHIR.length, SIHIR.length + IV_BOYU);
  const etiket = sifreli.subarray(SIHIR.length + IV_BOYU, BASLIK_BOYU);
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', anahtar, iv, { authTagLength: ETIKET_BOYU });
    d.setAAD(Buffer.from(String(id), 'utf8'));
    d.setAuthTag(etiket);
    return Buffer.concat([d.update(sifreli.subarray(BASLIK_BOYU)), d.final()]);
  } catch {
    throw new ArsivHatasi('bozuk', 'Arşiv dosyası çözülemedi (bozuk ya da anahtar değişmiş).');
  }
}

/**
 * /api/parse sonuç satırlarından arşivlenen (ve yeniden okumada dönen) sonuçlar:
 * kayıt başına { dosyaAdi, kayit?, sayfaSayisi, uyari?, okuma: { durum, bicim, uyariKodlari }, veri }.
 * Okuma başarısızsa tek sonuç { dosyaAdi, okuma, veri: null, hata }.
 */
export function arsivSonuclari({ dosyaAdi, satirlar = [], durumlar = [], hata = null }) {
  const okuma = (d) => ({ durum: d?.durum ?? 'hata', bicim: d?.bicim ?? 'bilinmiyor', uyariKodlari: d?.uyariKodlari || [] });
  if (hata || !satirlar.length) {
    return [{ dosyaAdi, okuma: okuma(durumlar[0]), veri: null, hata: String(hata?.message || hata || 'Okuma hatası') }];
  }
  return satirlar.map((s, i) => ({
    dosyaAdi: s.dosyaAdi,
    ...(s.kayit ? { kayit: s.kayit } : {}),
    sayfaSayisi: s.sayfaSayisi,
    ...(s.uyari ? { uyari: s.uyari } : {}),
    okuma: okuma(durumlar[i]),
    veri: s.veri,
  }));
}

// Dizin kaydının yalnızca bilinen, kişisel olmayan alanları (dışarıdan gelen
// dizin.json'a da güvenilmez: tür denetlenir, bilinmeyen alan atılır).
function kayitTemizle(k) {
  if (!k || typeof k !== 'object' || !KIMLIK_RE.test(String(k.id))) return null;
  const sayi = (x, ust = Number.MAX_SAFE_INTEGER) => Math.max(0, Math.min(ust, Math.round(Number(x) || 0)));
  const zaman = (x) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? new Date(Date.parse(x)).toISOString() : null);
  const t = zaman(k.t) || iso(kimlikZamani(k.id));
  // Yükleme kimlikleri (takma): yalnız desene uyanlar, tekrarsız, en yeni TAKMA_EN_COK tanesi
  const takma = [...new Set((Array.isArray(k.takma) ? k.takma : [])
    .filter((x) => typeof x === 'string' && KIMLIK_RE.test(x) && x !== k.id))].slice(-TAKMA_EN_COK);
  return {
    id: k.id,
    t,
    sonYukleme: zaman(k.sonYukleme) || t,
    yuklemeSayisi: Math.max(1, sayi(k.yuklemeSayisi)),
    boyut: sayi(k.boyut),
    sayfaSayisi: sayi(k.sayfaSayisi, 100000),
    bicim: KOD_RE.test(String(k.bicim)) ? k.bicim : 'bilinmiyor',
    durum: DURUMLAR.includes(k.durum) ? k.durum : 'hata',
    uyariKodlari: (Array.isArray(k.uyariKodlari) ? k.uyariKodlari : []).filter((x) => KOD_RE.test(String(x))).slice(0, 20),
    kayitSayisi: sayi(k.kayitSayisi, 100000),
    sureMs: sayi(k.sureMs, 3600000),
    sha256: SHA_RE.test(String(k.sha256)) ? k.sha256 : '',
    ay: AY_RE.test(String(k.ay)) ? k.ay : gunAnahtari(Date.parse(t)).slice(0, 7),
    diskBayt: sayi(k.diskBayt),
    ...(takma.length ? { takma } : {}),
  };
}

/** Kimliğin içindeki zaman damgası (ms). */
export function kimlikZamani(id) {
  const n = parseInt(String(id).slice(1, -8), 36);
  return Number.isFinite(n) ? n : 0;
}

// Arama için: Türkçe büyük/küçük harf ve aksan farkı gözetilmez ("IPOTEK" ~ "ipotek", "Şişli" ~ "sisli").
const katla = (s) => String(s || '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

/**
 * @param {object} o
 * @param {string} o.veriDizini   DATA_DIR
 * @param {Buffer|null} [o.anahtar]  32 bayt; yoksa arşiv kapalı
 * @param {string|null} [o.neden]    kapalıysa nedeni (panelde gösterilir)
 * @param {number} [o.saklamaGun]   son yüklemeden bu kadar gün sonra silinir (en çok AZAMI_SAKLAMA_GUN)
 * @param {number} [o.azamiBayt]    toplam disk tavanı; aşılırsa en eski kayıtlar silinir
 * @param {string} [o.motor]        okumanın yapıldığı motor sürümü
 * @param {() => number} [o.simdi]  saat (testler için)
 * @param {(m: string) => void} [o.gunluk]
 */
export function arsivOlustur({
  veriDizini,
  anahtar = null,
  neden = null,
  saklamaGun = AZAMI_SAKLAMA_GUN,
  azamiBayt = 4096 * 1048576,
  motor = MOTOR_SURUMU,
  simdi = Date.now,
  gunluk = (m) => console.warn(m),
} = {}) {
  const kok = path.join(veriDizini, 'arsiv');
  const dizinYolu = path.join(kok, 'dizin.json');
  const acik = Buffer.isBuffer(anahtar) && anahtar.length === 32;
  const kapaliNeden = acik ? null : (neden || anahtarCoz('').neden);
  // Saklama süresi kısaltılabilir, uzatılamaz: kullanıcıya verilen söz "en çok 30 gün"
  const istenenGun = Number(saklamaGun);
  const saklama = istenenGun > 0 ? Math.min(AZAMI_SAKLAMA_GUN, istenenGun) : AZAMI_SAKLAMA_GUN;
  if (istenenGun > AZAMI_SAKLAMA_GUN) {
    gunluk(`arsiv: saklama süresi ${istenenGun} gün istendi; sitedeki gizlilik metinleri en çok ${AZAMI_SAKLAMA_GUN} gün dediği için ${AZAMI_SAKLAMA_GUN} gün kullanılıyor`);
  }

  const kayitlar = new Map(); // id → dizin kaydı (kişisel olmayan alanlar)
  const shaKimlik = new Map(); // sha256 → id (tekilleştirme)
  const takmaKimlik = new Map(); // yinelenen yüklemenin kimliği (takma) → kaydın asıl kimliği
  const adlar = new Map(); // id → dosya adı: YALNIZ bellekte, diske düz yazılmaz
  const cozulemeyen = new Set(); // çözülemeyen kayıtlar (her istekte yeniden denenmesin)
  const siliniyor = new Set(); // dizinden çıkarılmış, dosyaları silinmekte olan kayıtlar
  const bekleyen = new Map(); // id → yazılmayı bekleyen iş
  const bekleyenSha = new Map(); // sha256 → iş
  const kuyruk = []; // yazılacak işler: kapısı açık (hazir) ya da yanıtın bitmesini bekleyen
  let isleniyor = false;
  let bosalinca = []; // kuyruk tümden boşalınca
  let hazirlarBitince = []; // kapısı açık iş kalmayınca
  let toplamBayt = 0;
  let kirli = false;
  let kayitZamanlayici = null;
  let kayitZinciri = Promise.resolve();
  let dizinGuvenilir = true; // dizin.json okunamadıysa dosyalardan yeniden kurulur
  let bakimSuruyor = null;
  let isitiliyor = null;

  const dosyaYollari = (id, ay) => ({
    pdf: path.join(kok, ay, `${id}.pdf.enc`),
    json: path.join(kok, ay, `${id}.json.enc`),
  });

  function ekle(k) {
    const eski = kayitlar.get(k.id);
    if (eski) {
      toplamBayt -= eski.diskBayt || 0;
      takmalariBirak(eski.takma, k.id);
    }
    kayitlar.set(k.id, k);
    if (k.sha256) shaKimlik.set(k.sha256, k.id);
    for (const t of k.takma || []) if (!kayitlar.has(t)) takmaKimlik.set(t, k.id);
    toplamBayt += k.diskBayt || 0;
  }
  function cikar(id) {
    const k = kayitlar.get(id);
    if (!k) return null;
    kayitlar.delete(id);
    if (k.sha256 && shaKimlik.get(k.sha256) === id) shaKimlik.delete(k.sha256);
    takmalariBirak(k.takma, id);
    toplamBayt -= k.diskBayt || 0;
    adlar.delete(id);
    cozulemeyen.delete(id);
    return k;
  }
  function takmalariBirak(takma, id) {
    for (const t of takma || []) if (takmaKimlik.get(t) === id) takmaKimlik.delete(t);
  }
  /** Yükleme kimliğini (takma) kaydın asıl kimliğine çözer; bilinmeyen kimlik olduğu gibi döner. */
  const asilKimlik = (id) => (kayitlar.has(id) || bekleyen.has(id) ? id : takmaKimlik.get(id) || id);

  // --- Dizin ---------------------------------------------------------------
  function arsivDosyasiVarMi() {
    try {
      return fs.readdirSync(kok).filter((a) => AY_RE.test(a))
        .some((a) => fs.readdirSync(path.join(kok, a)).some((f) => DOSYA_RE.test(f)));
    } catch {
      return false;
    }
  }
  (function dizinYukle() {
    let ham;
    try {
      ham = fs.readFileSync(dizinYolu, 'utf8');
    } catch (e) {
      // Dizin yok ama arşiv dosyası var: dizin silinmiş; dosyalar sahipsiz bırakılmaz, yeniden kurulur
      if (e.code !== 'ENOENT' || arsivDosyasiVarMi()) dizinGuvenilir = false;
      return;
    }
    try {
      const j = JSON.parse(ham);
      for (const k of Array.isArray(j?.kayitlar) ? j.kayitlar : []) {
        const temiz = kayitTemizle(k);
        if (temiz) ekle(temiz);
      }
    } catch {
      gunluk('arsiv: dizin okunamadı, dosyalardan yeniden kurulacak');
      dizinGuvenilir = false;
    }
  })();

  const dizinMetni = () => JSON.stringify({ surum: 1, kayitlar: [...kayitlar.values()] });

  function kaydetPlanla() {
    kirli = true;
    if (kayitZamanlayici) return;
    kayitZamanlayici = setTimeout(() => { kayitZamanlayici = null; kaydet(); }, 1000);
    kayitZamanlayici.unref?.();
  }
  // Atomik yazım: geçici dosya + rename. Yazımlar sıraya girer (iki yazım aynı geçici dosyayı ezmesin).
  function kaydet() {
    kayitZinciri = kayitZinciri.then(async () => {
      if (!kirli) return;
      kirli = false;
      const gecici = `${dizinYolu}.tmp`;
      try {
        await fsp.mkdir(kok, { recursive: true, mode: 0o700 });
        await fsp.writeFile(gecici, dizinMetni(), { mode: 0o600 });
        await fsp.rename(gecici, dizinYolu);
      } catch (e) {
        kirli = true;
        gunluk(`arsiv: dizin yazılamadı (${hataKodu(e)})`);
      }
    });
    return kayitZinciri;
  }
  /** Süreç kapanırken (eşzamanlı): bekleyen dizin değişikliği kaybolmasın. */
  function kaydetSimdi() {
    if (!kirli) return;
    try {
      const gecici = `${dizinYolu}.tmp`;
      fs.mkdirSync(kok, { recursive: true, mode: 0o700 });
      fs.writeFileSync(gecici, dizinMetni(), { mode: 0o600 });
      fs.renameSync(gecici, dizinYolu);
      kirli = false;
    } catch { /* yoksay */ }
  }

  // --- Yazma ----------------------------------------------------------------
  function yeniKimlik(t) {
    for (;;) {
      const id = `a${Math.max(0, Math.floor(t)).toString(36)}${crypto.randomBytes(4).toString('hex')}`;
      if (KIMLIK_RE.test(id) && !kayitlar.has(id) && !bekleyen.has(id) && !takmaKimlik.has(id)) return id;
    }
  }

  // Yinelenen yüklemeye kendi zamanını taşıyan yeni kimlik verir (bkz. dosya başı)
  function takmaVer(kayitId, liste, t) {
    const takma = yeniKimlik(t);
    liste.push(takma);
    takmaKimlik.set(takma, kayitId);
    while (liste.length > TAKMA_EN_COK) {
      const dusen = liste.shift();
      if (takmaKimlik.get(dusen) === kayitId) takmaKimlik.delete(dusen);
    }
    return takma;
  }

  /**
   * Bir yüklemeyi arşive alır. Kimliği HEMEN döndürür; şifreleme ve yazma arka
   * plandadır (`sonra` verilmişse o söz yerine gelince başlar: /api/parse yanıtı
   * gönderildikten sonra). Asla hata fırlatmaz. Aynı PDF daha önce arşivlendiyse
   * yeni dosya yazılmaz; dönen kimlik bu yüklemenin kendi kimliğidir (takma) ve
   * kaydın asıl kimliğine çözülür.
   * @returns {Promise<{ id: string } | null>} arşiv kapalıysa null
   */
  async function arsivle({ buffer, dosyaAdi, satirlar = [], durumlar = [], sureMs = 0, hata = null, sonra = null } = {}) {
    if (!acik || !buffer?.length) return null;
    try {
      const t = simdi();
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      // Tekilleştirme: aynı PDF yeniden yazılmaz; kaydın yükleme sayısı ve son yükleme zamanı güncellenir
      const varolan = kayitlar.get(shaKimlik.get(sha256));
      if (varolan) {
        varolan.yuklemeSayisi += 1;
        if (t > Date.parse(varolan.sonYukleme)) varolan.sonYukleme = iso(t);
        varolan.takma = varolan.takma || [];
        const takma = takmaVer(varolan.id, varolan.takma, t);
        kaydetPlanla();
        return { id: takma };
      }
      const yaziliyor = bekleyenSha.get(sha256);
      if (yaziliyor) {
        yaziliyor.ekYukleme += 1;
        yaziliyor.sonYukleme = Math.max(yaziliyor.sonYukleme, t);
        return { id: takmaVer(yaziliyor.id, yaziliyor.takma, t) };
      }
      const id = yeniKimlik(t);
      const ozet = dosyaDurumu(durumlar.length ? durumlar : [{ durum: 'hata', uyariKodlari: ['istisna'], bicim: 'bilinmiyor', sayfa: 0 }]);
      const kayit = kayitTemizle({
        id,
        t: iso(t),
        sonYukleme: iso(t),
        yuklemeSayisi: 1,
        boyut: buffer.length,
        sayfaSayisi: satirlar[0]?.sayfaSayisi ?? ozet.sayfa ?? 0,
        bicim: ozet.bicim,
        durum: ozet.durum,
        uyariKodlari: ozet.uyariKodlari,
        kayitSayisi: hata ? 0 : satirlar.length,
        sureMs,
        sha256,
        ay: gunAnahtari(t).slice(0, 7),
      });
      const is = {
        id, sha256, buffer, kayit,
        dosyaAdi: String(dosyaAdi || ''),
        sonuclar: arsivSonuclari({ dosyaAdi: String(dosyaAdi || ''), satirlar, durumlar, hata }),
        ekYukleme: 0, sonYukleme: t, iptal: false, hazir: false, takma: [],
      };
      is.bitti = new Promise((coz) => { is.bittiCoz = coz; });
      bekleyen.set(id, is);
      bekleyenSha.set(sha256, is);
      adlar.set(id, is.dosyaAdi);
      kuyruk.push(is);
      // Kapı: verilmişse (yanıt gönderilince) açılır. İşçi bu çağrının içinde değil,
      // sonraki turda başlar: şifreleme çağıranı bekletmesin.
      const ac = () => { is.hazir = true; setImmediate(isle); };
      if (sonra) zamanAsimli(sonra, 60000).then(ac);
      else ac();
      return { id };
    } catch (e) {
      gunluk(`arsiv: yazılamadı (${hataKodu(e)})`);
      return null;
    }
  }

  // Kapısı açılan iş sıradan bağımsız işlenir: uzun süren bir yüklemenin (50 PDF)
  // işleri, yanıtı çoktan gitmiş kısa bir yüklemenin arşivlenmesini bekletmez.
  async function isle() {
    if (isleniyor) return;
    isleniyor = true;
    try {
      for (;;) {
        const i = kuyruk.findIndex((j) => j.hazir);
        if (i < 0) break;
        const [is] = kuyruk.splice(i, 1);
        await yaz(is);
      }
    } finally {
      isleniyor = false;
      const h = hazirlarBitince;
      hazirlarBitince = [];
      for (const f of h) f();
      if (!kuyruk.length) {
        const b = bosalinca;
        bosalinca = [];
        for (const f of b) f();
      }
    }
  }

  async function yaz(is) {
    const { id, kayit } = is;
    const y = dosyaYollari(id, kayit.ay);
    const temizle = () => Promise.all([y.pdf, y.json].flatMap((f) => [f, `${f}.tmp`])
      .map((f) => fsp.rm(f, { force: true }).catch(() => {})));
    try {
      await yazIc(is, y, temizle);
    } finally {
      is.bittiCoz();
    }
  }

  async function yazIc(is, y, temizle) {
    const { id, kayit } = is;
    try {
      if (is.iptal) return;
      const meta = Buffer.from(JSON.stringify({ id, dosyaAdi: is.dosyaAdi, sonuclar: is.sonuclar, sureMs: kayit.sureMs, motor }), 'utf8');
      const pdfSifreli = sifrele(is.buffer, anahtar, id);
      const metaSifreli = sifrele(meta, anahtar, id);
      is.buffer = null; // büyük tamponları erken bırak
      is.sonuclar = null;
      await fsp.mkdir(path.dirname(y.pdf), { recursive: true, mode: 0o700 });
      await fsp.writeFile(`${y.pdf}.tmp`, pdfSifreli, { mode: 0o600 });
      await fsp.writeFile(`${y.json}.tmp`, metaSifreli, { mode: 0o600 });
      await fsp.rename(`${y.pdf}.tmp`, y.pdf);
      await fsp.rename(`${y.json}.tmp`, y.json);
      // Bekleyenden dizine geçiş tek eşzamanlı blokta: bakım bu arada dosyayı yetim sanmaz
      bekleyen.delete(id);
      bekleyenSha.delete(is.sha256);
      takmalariBirak(is.takma, id);
      if (is.iptal) {
        await temizle();
        return;
      }
      ekle({
        ...kayit,
        yuklemeSayisi: kayit.yuklemeSayisi + is.ekYukleme,
        sonYukleme: iso(Math.max(Date.parse(kayit.sonYukleme), is.sonYukleme)),
        diskBayt: pdfSifreli.length + metaSifreli.length,
        ...(is.takma.length ? { takma: is.takma } : {}),
      });
      kaydetPlanla();
      await tavaniUygula();
    } catch (e) {
      bekleyen.delete(id);
      bekleyenSha.delete(is.sha256);
      takmalariBirak(is.takma, id);
      adlar.delete(id);
      gunluk(`arsiv: yazılamadı (${hataKodu(e)})`);
      await temizle();
    }
  }

  /** Kuyruktaki bütün yazımlar (kapısı henüz açılmamışlar dahil) bitince çözülür (testler için). */
  function bosalt() {
    return new Promise((coz) => {
      if (!isleniyor && !kuyruk.length) coz();
      else bosalinca.push(coz);
    });
  }
  /**
   * Kapısı açık (yüklemesi tamamlanmış) bütün yazımlar bitince çözülür. Liste bunu
   * bekler: yanıtı gitmiş bir yükleme bir an sonra panelde görünür; hâlâ süren bir
   * yüklemenin işleri beklenmez (panel isteği uzun bir yüklemeye takılmasın).
   */
  function hazirlariBekle() {
    return new Promise((coz) => {
      if (!isleniyor && !kuyruk.some((j) => j.hazir)) coz();
      else hazirlarBitince.push(coz);
    });
  }

  // --- Silme ----------------------------------------------------------------
  async function dosyalariSil(id, ay) {
    const y = dosyaYollari(id, ay);
    await Promise.all([y.pdf, y.json].flatMap((f) => [f, `${f}.tmp`])
      .map((f) => fsp.rm(f, { force: true }).catch(() => {})));
  }
  // Dizinden hemen (eşzamanlı) çıkar, dosyaları sonra siler: silinen kayıt bir an bile listelenmez.
  // Silme sürerken kimlik `siliniyor`dadır: bakım o dosyaları yetim sanıp bir daha saymaz.
  function kayitSil(id) {
    const k = cikar(id);
    if (!k) return Promise.resolve(false);
    kaydetPlanla();
    siliniyor.add(id);
    return dosyalariSil(id, k.ay).then(() => true).finally(() => siliniyor.delete(id));
  }

  /** Toplam boyut tavanı aşıyorsa en eski kayıtları siler; dosyalar silinince çözülür. @returns {Promise<number>} */
  async function tavaniUygula() {
    if (toplamBayt <= azamiBayt) return 0;
    const silinen = [];
    const sirali = [...kayitlar.values()].sort((a, b) => a.sonYukleme.localeCompare(b.sonYukleme));
    for (const k of sirali) {
      if (toplamBayt <= azamiBayt) break;
      silinen.push(kayitSil(k.id)); // dizinden hemen çıkar: toplamBayt bu döngüde düşer
    }
    if (silinen.length) gunluk(`arsiv: boyut tavanı aşıldı, en eski ${silinen.length} kayıt silindi`);
    await Promise.all(silinen);
    return silinen.length;
  }

  function kimlikDogrula(id) {
    if (typeof id !== 'string' || !KIMLIK_RE.test(id)) throw new ArsivHatasi('gecersiz', 'Geçersiz belge kimliği.');
  }

  /** @returns {Promise<boolean>} kayıt vardı ve silindiyse true (kimlik bir yükleme kimliği de olabilir) */
  async function sil(id) {
    kimlikDogrula(id);
    const asil = asilKimlik(id);
    const is = bekleyen.get(asil);
    if (is) {
      is.iptal = true;
      bekleyen.delete(asil);
      bekleyenSha.delete(is.sha256);
      takmalariBirak(is.takma, asil);
      adlar.delete(asil);
      return true;
    }
    return kayitSil(asil);
  }

  /** Bütün arşivi siler (bekleyen yazımlar dahil). @returns {Promise<number>} silinen kayıt sayısı */
  async function hepsiniSil() {
    let n = 0;
    for (const is of bekleyen.values()) {
      is.iptal = true;
      n++;
    }
    bekleyen.clear();
    bekleyenSha.clear();
    takmaKimlik.clear();
    const silinecek = [...kayitlar.keys()].map((id) => kayitSil(id));
    n += silinecek.length;
    await Promise.all(silinecek);
    adlar.clear();
    cozulemeyen.clear();
    await yetimleriTemizle({ hepsi: true });
    kirli = true;
    await kaydet();
    return n;
  }

  // --- Okuma ----------------------------------------------------------------
  async function dosyaOku(k, tur) {
    try {
      return await fsp.readFile(dosyaYollari(k.id, k.ay)[tur]);
    } catch (e) {
      if (e.code === 'ENOENT') throw new ArsivHatasi('yok', 'Belgenin arşiv dosyası bulunamadı.');
      throw new ArsivHatasi('bozuk', `Arşiv dosyası okunamadı (${hataKodu(e)}).`);
    }
  }
  async function metaOku(k) {
    const acikMetin = coz(await dosyaOku(k, 'json'), anahtar, k.id);
    try {
      const m = JSON.parse(acikMetin.toString('utf8'));
      if (!m || typeof m !== 'object') throw new Error('nesne değil');
      return m;
    } catch {
      throw new ArsivHatasi('bozuk', 'Arşiv kaydının içeriği okunamadı (bozuk).');
    }
  }
  // Dosya adı: önbellekten, yoksa şifreli içerik çözülerek. Çözülemezse null.
  async function adCoz(k) {
    if (adlar.has(k.id)) return adlar.get(k.id);
    if (!acik || cozulemeyen.has(k.id)) return null;
    try {
      const ad = String((await metaOku(k)).dosyaAdi ?? '');
      if (kayitlar.has(k.id)) adlar.set(k.id, ad);
      return ad;
    } catch {
      if (kayitlar.has(k.id)) cozulemeyen.add(k.id);
      return null;
    }
  }

  // Kaydı bul (yükleme kimliği asıl kayda çözülür): yazılmayı bekliyorsa önce (yalnız) onun yazımını bekle
  async function kayitBul(id) {
    kimlikDogrula(id);
    const asil = asilKimlik(id);
    const is = bekleyen.get(asil);
    if (is) await is.bitti;
    const k = kayitlar.get(asil);
    if (!k) throw new ArsivHatasi('yok', 'Belge bulunamadı (silinmiş ya da saklama süresi dolmuş olabilir).');
    if (!acik) throw new ArsivHatasi('kapali', `Arşiv kapalı: ${kapaliNeden}`);
    return k;
  }

  /** @returns {Promise<object>} { ...dizin kaydı, dosyaAdi, sonuclar, motor } */
  async function ayrinti(id) {
    const k = await kayitBul(id);
    let meta;
    try {
      meta = await metaOku(k);
    } catch (e) {
      cozulemeyen.add(k.id);
      throw e;
    }
    const dosyaAdi = meta.dosyaAdi == null ? null : String(meta.dosyaAdi);
    if (dosyaAdi != null) adlar.set(k.id, dosyaAdi);
    return { ...k, dosyaAdi, sonuclar: Array.isArray(meta.sonuclar) ? meta.sonuclar : [], motor: meta.motor ?? null };
  }

  /** @returns {Promise<{ id: string, bayt: Buffer, dosyaAdi: string|null }>} çözülmüş PDF (id: asıl kimlik) */
  async function pdf(id) {
    const k = await kayitBul(id);
    let bayt;
    try {
      bayt = coz(await dosyaOku(k, 'pdf'), anahtar, k.id);
    } catch (e) {
      if (e instanceof ArsivHatasi && e.kod === 'bozuk') cozulemeyen.add(k.id);
      throw e;
    }
    return { id: k.id, bayt, dosyaAdi: await adCoz(k) };
  }

  /** Kayıt (ya da o kayda çözülen yükleme kimliği) arşivde mi (yazımı sürüyor olsa da)? */
  const varMi = (id) => typeof id === 'string' && (kayitlar.has(id) || bekleyen.has(id) || takmaKimlik.has(id));

  /**
   * Erişim kaydındaki yükleme kimliklerinin arşivdeki karşılığı (yönetim paneli, Trafik):
   * [{ id, kimlik: asıl kimlik | null, var, dosyaAdi }]. Ad önbellekten gelir; yoksa en çok
   * `butce.kalan` kayıt çözülür (aynı bütçe nesnesi bir isteğin bütün çağrılarında paylaşılır).
   */
  async function belgeAdlari(idler, butce = { kalan: ISTEK_BASINA_COZME }) {
    const sonuc = [];
    for (const id of Array.isArray(idler) ? idler : []) {
      if (typeof id !== 'string' || !KIMLIK_RE.test(id)) continue;
      const asil = asilKimlik(id);
      if (!kayitlar.has(asil) && !bekleyen.has(asil)) {
        sonuc.push({ id, kimlik: null, var: false, dosyaAdi: null });
        continue;
      }
      let ad = adlar.get(asil);
      if (ad === undefined && kayitlar.has(asil) && butce.kalan > 0) {
        butce.kalan--;
        ad = await adCoz(kayitlar.get(asil));
      }
      sonuc.push({ id, kimlik: asil, var: true, dosyaAdi: ad ?? null });
    }
    return sonuc;
  }

  /** Arşivdeki kayıtların durum, biçim ve uyarı koduna göre sayımı (panelde "arşivde N belge"). */
  function sayim() {
    const durum = {};
    const bicim = {};
    const kod = {};
    for (const k of kayitlar.values()) {
      durum[k.durum] = (durum[k.durum] || 0) + 1;
      bicim[k.bicim] = (bicim[k.bicim] || 0) + 1;
      for (const x of new Set(k.uyariKodlari)) kod[x] = (kod[x] || 0) + 1;
    }
    return { toplam: kayitlar.size, durum, bicim, kod };
  }

  /**
   * Sayfalı liste. Süzgeçler açık dizinde çalışır (çözme gerekmez); `ara` dosya
   * adında arar: ad önbellekte yoksa şifreli içerik çözülür, istek başına en çok
   * ISTEK_BASINA_COZME çözme yapılır. Sınır dolunca sonuç `eksik: true` ile
   * döner ve adlar arka planda çözülmeye başlar (sonraki arama tam olur).
   */
  async function liste({ durum, bicim, kod, bas, son, ara, sayfa = 1, boyut = 50, sira = 'yeni' } = {}) {
    await hazirlariBekle();
    const coklu = (x) => {
      const dizi = String(x ?? '').split(',').map((s) => s.trim()).filter((s) => KOD_RE.test(s));
      return dizi.length ? new Set(dizi) : null;
    };
    const durumlar = coklu(durum);
    const bicimler = coklu(bicim);
    const kodlar = coklu(kod);
    const gun = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x ?? '')) ? String(x) : null);
    const basGun = gun(bas);
    const sonGun = gun(son);
    let adaylar = [...kayitlar.values()].filter((k) => {
      if (durumlar && !durumlar.has(k.durum)) return false;
      if (bicimler && !bicimler.has(k.bicim)) return false;
      if (kodlar && !k.uyariKodlari.some((x) => kodlar.has(x))) return false;
      if (basGun || sonGun) {
        const g = gunAnahtari(Date.parse(k.sonYukleme));
        if (basGun && g < basGun) return false;
        if (sonGun && g > sonGun) return false;
      }
      return true;
    });
    const siralama = SIRALAR.has(sira) ? sira : 'yeni';
    adaylar.sort(siralama === 'buyuk'
      ? (a, b) => b.boyut - a.boyut || b.sonYukleme.localeCompare(a.sonYukleme)
      : siralama === 'eski'
        ? (a, b) => a.sonYukleme.localeCompare(b.sonYukleme)
        : (a, b) => b.sonYukleme.localeCompare(a.sonYukleme));

    let butce = ISTEK_BASINA_COZME;
    let eksik = false;
    const aranan = katla(String(ara ?? '').trim().slice(0, 200));
    if (aranan) {
      const eslesen = [];
      for (const k of adaylar) {
        let ad = adlar.get(k.id);
        if (ad === undefined && acik && !cozulemeyen.has(k.id)) {
          if (butce <= 0) {
            eksik = true;
            continue;
          }
          butce--;
          ad = await adCoz(k);
        }
        if (ad && katla(ad).includes(aranan)) eslesen.push(k);
      }
      adaylar = eslesen;
      if (eksik) adlariIsit();
    }

    const b = Math.max(1, Math.min(50, Math.floor(Number(boyut)) || 50));
    const sayfaSayisi = Math.max(1, Math.ceil(adaylar.length / b));
    const s = Math.max(1, Math.min(sayfaSayisi, Math.floor(Number(sayfa)) || 1));
    const dilim = adaylar.slice((s - 1) * b, s * b);
    const sonuc = [];
    for (const k of dilim) {
      let ad = adlar.get(k.id);
      if (ad === undefined) ad = butce-- > 0 ? await adCoz(k) : null;
      sonuc.push({ ...k, dosyaAdi: ad ?? null });
    }
    return { toplam: adaylar.length, sayfa: s, boyut: b, kayitlar: sonuc, ...(eksik ? { eksik: true } : {}) };
  }

  /** Bütün kayıtların dosya adını arka planda çözer (arama tam olsun). */
  function adlariIsit() {
    if (!acik) return Promise.resolve();
    if (isitiliyor) return isitiliyor;
    isitiliyor = (async () => {
      let n = 0;
      for (const k of [...kayitlar.values()]) {
        if (adlar.has(k.id) || cozulemeyen.has(k.id) || !kayitlar.has(k.id)) continue;
        await adCoz(k);
        if (++n % 25 === 0) await new Promise((r) => setImmediate(r));
      }
    })().catch(() => {}).finally(() => { isitiliyor = null; });
    return isitiliyor;
  }

  function durumBilgisi() {
    let enEski = null;
    let enYeni = null;
    for (const k of kayitlar.values()) {
      if (!enEski || k.sonYukleme < enEski) enEski = k.sonYukleme;
      if (!enYeni || k.sonYukleme > enYeni) enYeni = k.sonYukleme;
    }
    return {
      acik,
      neden: kapaliNeden,
      adet: kayitlar.size,
      toplamBayt,
      saklamaGun: saklama,
      azamiMB: Math.round((azamiBayt / 1048576) * 1000) / 1000,
      enEski,
      enYeni,
      // Şifresi bu anahtarla çözülemeyen kayıt sayısı (açılışta bütün adlar çözülmeye
      // çalışılır). Kayıtların hepsi çözülemiyorsa büyük olasılıkla anahtar değişmiştir.
      cozulemeyen: acik ? cozulemeyen.size : 0,
    };
  }

  // --- Bakım: saklama süresi, boyut tavanı, yarım/yetim dosyalar --------------
  async function aylariOku() {
    try {
      return (await fsp.readdir(kok)).filter((a) => AY_RE.test(a)).sort();
    } catch {
      return null;
    }
  }

  // Dizin güvenilmezse (silinmiş/bozuk) dosyalardan yeniden kurulur. Anahtar varsa
  // içerik çözülerek tam kayıt; yoksa (ya da çözülemezse) kimlikteki zaman ve dosya
  // tarihiyle en az bilgili kayıt: böylece listede görünür, elle silinebilir ve
  // saklama süresi dolunca silinir — dosya sahipsiz kalmaz.
  async function yenidenKur() {
    const aylar = await aylariOku();
    let n = 0;
    for (const ay of aylar || []) {
      let dosyalar;
      try { dosyalar = await fsp.readdir(path.join(kok, ay)); } catch { continue; }
      const turler = new Map();
      for (const f of dosyalar) {
        const m = DOSYA_RE.exec(f);
        if (m && !m[3]) turler.set(m[1], (turler.get(m[1]) || 0) + 1);
      }
      for (const [id, adet] of turler) {
        if (adet < 2 || kayitlar.has(id) || bekleyen.has(id)) continue;
        const y = dosyaYollari(id, ay);
        let st;
        try { st = await Promise.all([fsp.stat(y.pdf), fsp.stat(y.json)]); } catch { continue; }
        const enAz = {
          id, t: iso(kimlikZamani(id)), sonYukleme: iso(Math.max(kimlikZamani(id), st[0].mtimeMs)),
          yuklemeSayisi: 1, boyut: Math.max(0, st[0].size - BASLIK_BOYU), durum: 'hata', bicim: 'bilinmiyor',
          ay, diskBayt: st[0].size + st[1].size,
        };
        let kayit = enAz;
        if (acik) {
          try {
            const pdfBayt = coz(await fsp.readFile(y.pdf), anahtar, id);
            const meta = JSON.parse(coz(await fsp.readFile(y.json), anahtar, id).toString('utf8'));
            const sonuclar = Array.isArray(meta.sonuclar) ? meta.sonuclar : [];
            const ozet = dosyaDurumu(sonuclar.length
              ? sonuclar.map((s) => ({ ...(s.okuma || {}), sayfa: s.sayfaSayisi || 0 }))
              : [{ durum: 'hata', uyariKodlari: [], bicim: 'bilinmiyor', sayfa: 0 }]);
            kayit = {
              ...enAz,
              boyut: pdfBayt.length,
              sayfaSayisi: sonuclar[0]?.sayfaSayisi || 0,
              bicim: ozet.bicim,
              durum: ozet.durum,
              uyariKodlari: ozet.uyariKodlari,
              kayitSayisi: sonuclar.filter((s) => s.veri).length,
              sureMs: meta.sureMs,
              sha256: crypto.createHash('sha256').update(pdfBayt).digest('hex'),
            };
            adlar.set(id, String(meta.dosyaAdi ?? ''));
          } catch { /* en az bilgili kayıt kalır */ }
        }
        const temiz = kayitTemizle(kayit);
        if (temiz) {
          ekle(temiz);
          n++;
        }
      }
    }
    dizinGuvenilir = true;
    kirli = true;
    if (n) gunluk(`arsiv: dizin dosyalardan yeniden kuruldu (${n} kayıt)`);
    return n;
  }

  /**
   * Yarım (.tmp) ve yetim (dizinde olmayan) dosyaları siler; dosyası eksik dizin
   * kaydını kaldırır; boş ay dizinlerini siler. Yalnızca arşivin kendi adlandırma
   * kalıbına uyan dosyalara dokunur. hepsi: dizindeki kayıtlar da dahil her şey.
   */
  async function yetimleriTemizle({ hepsi = false } = {}) {
    const aylar = await aylariOku();
    if (!aylar) return 0;
    let silinen = 0;
    const gorulen = new Map(); // id → bulunan tür sayısı
    let tamTarandi = true;
    for (const ay of aylar) {
      const ayDizini = path.join(kok, ay);
      let dosyalar;
      try {
        dosyalar = await fsp.readdir(ayDizini);
      } catch {
        tamTarandi = false;
        continue;
      }
      for (const f of dosyalar) {
        const m = DOSYA_RE.exec(f);
        if (!m) continue;
        const [, id, , gecici] = m;
        const k = kayitlar.get(id);
        let sahipli;
        if (hepsi) sahipli = false;
        else if (bekleyen.has(id) || siliniyor.has(id)) sahipli = true; // yazılıyor ya da başka iş siliyor
        else if (gecici) sahipli = false; // yazan iş yok: yarım kalmış
        else sahipli = !!k && k.ay === ay;
        if (sahipli) {
          if (!gecici && k) gorulen.set(id, (gorulen.get(id) || 0) + 1);
          continue;
        }
        await fsp.rm(path.join(ayDizini, f), { force: true }).catch(() => {});
        silinen++;
      }
      // Boşsa silinir; yazımı süren bir iş bu aya yazacaksa dokunulmaz (mkdir ile yazım arasında kaybolmasın)
      if (![...bekleyen.values()].some((is) => is.kayit.ay === ay)) await fsp.rmdir(ayDizini).catch(() => {});
    }
    // Dosyalarından biri ya da ikisi eksik dizin kaydı: kayıt da artığı da silinir
    if (tamTarandi && !hepsi) {
      for (const k of [...kayitlar.values()]) {
        if (bekleyen.has(k.id) || (gorulen.get(k.id) || 0) >= 2) continue;
        await kayitSil(k.id);
        silinen++;
      }
    }
    return silinen;
  }

  /** Açılışta ve saatte bir çalışır. @returns {Promise<{ suresiDolan, tavan, yetim, kurulan }>} */
  function bakim() {
    if (bakimSuruyor) return bakimSuruyor;
    bakimSuruyor = (async () => {
      const sonuc = { suresiDolan: 0, tavan: 0, yetim: 0, kurulan: 0 };
      try {
        if (!dizinGuvenilir) sonuc.kurulan = await yenidenKur();
        const sinir = simdi() - saklama * GUN_MS;
        const dolan = [...kayitlar.values()].filter((k) => Date.parse(k.sonYukleme) < sinir);
        await Promise.all(dolan.map((k) => kayitSil(k.id)));
        sonuc.suresiDolan = dolan.length;
        // Tavanın sildiği dosyalar beklenir: yetim taraması onları bir daha bulup "yetim" saymasın
        sonuc.tavan = await tavaniUygula();
        sonuc.yetim = await yetimleriTemizle();
        if (kirli) await kaydet();
      } catch (e) {
        gunluk(`arsiv: bakım tamamlanamadı (${hataKodu(e)})`);
      }
      if (sonuc.suresiDolan) gunluk(`arsiv: saklama süresi dolan ${sonuc.suresiDolan} kayıt silindi`);
      if (sonuc.yetim) gunluk(`arsiv: ${sonuc.yetim} yarım/yetim dosya temizlendi`);
      return sonuc;
    })().finally(() => { bakimSuruyor = null; });
    return bakimSuruyor;
  }

  return {
    acik,
    kok,
    arsivle,
    liste,
    ayrinti,
    pdf,
    sil,
    hepsiniSil,
    durum: durumBilgisi,
    varMi,
    asilKimlik,
    belgeAdlari,
    sayim,
    bakim,
    bosalt,
    kaydet,
    kaydetSimdi,
    adlariIsit,
  };
}

function zamanAsimli(soz, ms) {
  return new Promise((coz) => {
    const z = setTimeout(coz, ms);
    z.unref?.();
    Promise.resolve(soz).then(() => { clearTimeout(z); coz(); }, () => { clearTimeout(z); coz(); });
  });
}

// ---------------------------------------------------------------------------
// Ortamdan kurulan varsayılan arşiv (sunucu bunu kullanır)
// ---------------------------------------------------------------------------
const pozitif = (x, varsayilan) => (Number(x) > 0 ? Number(x) : varsayilan);

export function ortamdanArsiv(ortam = process.env) {
  const { anahtar, neden } = anahtarCoz(ortam.PDF_ARSIV_ANAHTARI);
  return arsivOlustur({
    veriDizini: ortam.DATA_DIR || path.join(process.cwd(), 'data'),
    anahtar,
    neden,
    // 30'dan büyük değer verilirse arsivOlustur 30'a indirir ve günlüğe yazar
    saklamaGun: pozitif(ortam.ARSIV_SAKLAMA_GUN, AZAMI_SAKLAMA_GUN),
    azamiBayt: pozitif(ortam.ARSIV_AZAMI_MB, 4096) * 1048576,
  });
}

let varsayilan = null;
let basladi = false;
/** Sunucunun arşivi (ilk kullanımda ortam değişkenlerinden kurulur). */
export function arsiv() {
  if (!varsayilan) varsayilan = ortamdanArsiv();
  return varsayilan;
}

/** Açılış: durum günlüğe yazılır, bakım hemen ve saatte bir çalışır, kapanışta dizin yazılır. */
export function arsivBaslat() {
  const a = arsiv();
  if (basladi) return a;
  basladi = true;
  const d = a.durum();
  console.log(d.acik
    ? `  Arşiv açık: ${d.adet} kayıt, saklama ${d.saklamaGun} gün, tavan ${d.azamiMB} MB`
    : `  Arşiv kapalı: ${d.neden}`);
  // Adlar ısınınca anahtar denetlenmiş olur: kayıtlar bu anahtarla çözülemiyorsa yöneticiye söyle
  a.bakim().then(() => a.adlariIsit()).then(() => {
    const { adet, cozulemeyen } = a.durum();
    if (!cozulemeyen) return;
    console.warn(cozulemeyen === adet
      ? `  Arşiv: ${adet} kaydın hiçbiri bu PDF_ARSIV_ANAHTARI ile çözülemiyor; anahtar değişmiş olabilir.`
      : `  Arşiv: ${cozulemeyen}/${adet} kayıt bu anahtarla çözülemiyor (anahtar değişmiş ya da dosya bozuk olabilir).`);
  });
  setInterval(() => { a.bakim(); }, SAAT_MS).unref();
  process.on('exit', () => a.kaydetSimdi());
  return a;
}

export const arsivle = (o) => arsiv().arsivle(o);
export const liste = (o) => arsiv().liste(o);
export const ayrinti = (id) => arsiv().ayrinti(id);
export const pdf = (id) => arsiv().pdf(id);
export const sil = (id) => arsiv().sil(id);
export const hepsiniSil = () => arsiv().hepsiniSil();
export const durum = () => arsiv().durum();
export const varMi = (id) => arsiv().varMi(id);
