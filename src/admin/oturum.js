/**
 * Yönetim paneli oturumu: tek yönetici, yalnız güçlü şifre (iki adımlı doğrulama yok).
 *
 * Şifre koda ya da depoya girmez: ADMIN_SIFRE_OZETI ortam değişkeni scrypt özetini
 * taşır (`scrypt$N$r$p$tuzB64$ozetB64`, `node scripts/admin-sifre.mjs` üretir).
 * Özet yoksa geriye uyum için eski /stats şifresi (STATS_PASS) geçerlidir, ama
 * yalnız güçlüyse (sifreGucu); zayıfsa ya da ikisi de yoksa panel kapalıdır (503).
 *
 * Kaba kuvvete karşı: yanlış şifrede ~400 ms gecikme, IP başına 15 dakikada 5
 * deneme, süreç genelinde dakikada 30 deneme (sonra 429 + Retry-After). Deneme
 * şifre DOĞRULANMADAN sayılır: aynı anda gönderilen istekler sınırı aşamaz.
 * scrypt doğrulamaları sıraya girer (her biri onlarca MB bellek ister).
 *
 * Oturum bellektedir (süreç yeniden başlayınca yeniden giriş gerekir): 8 saat
 * mutlak, 60 dakika hareketsizlik sınırı. Çerez HttpOnly + SameSite=Strict
 * (+ HTTPS'te Secure). Değiştiren isteklerde (POST/DELETE) X-Admin: 1 başlığı
 * ZORUNLUDUR ve Origin varsa aynı köken olmalıdır: başka bir siteden gelen form
 * ya da fetch bu başlığı ekleyemez (özel başlık CORS ön uçuşu ister, verilmez).
 */
import crypto from 'crypto';

export const CEREZ_ADI = 'tk_admin';
export const OTURUM_MUTLAK_MS = 8 * 3600e3;
export const OTURUM_HAREKETSIZ_MS = 60 * 60e3;
const IP_PENCERE_MS = 15 * 60e3;
const IP_AZAMI = 5;
const GENEL_PENCERE_MS = 60e3;
const GENEL_AZAMI = 30;
const AZAMI_OTURUM = 20;
const BELIRTEC_RE = /^[A-Za-z0-9_-]{43}$/;

/** /admin HTML sayfalarının içerik güvenliği ilkesi (satır içi betik/stil yok). */
export const ADMIN_CSP = "default-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'self'";

// --- Şifre özeti ------------------------------------------------------------
const scryptBellek = (N, r) => 256 * N * r;

/**
 * Şifrenin scrypt özeti: `scrypt$N$r$p$tuzB64$ozetB64`. Varsayılan maliyet
 * OWASP önerisidir (N=2^17, r=8, p=1; ~128 MB, birkaç yüz ms).
 */
export function sifreOzetiUret(sifre, { N = 2 ** 17, r = 8, p = 1, tuz = crypto.randomBytes(16), uzunluk = 32 } = {}) {
  if (typeof sifre !== 'string' || !sifre) throw new Error('Şifre boş olamaz.');
  const ozet = crypto.scryptSync(sifre.normalize('NFC'), tuz, uzunluk, { N, r, p, maxmem: scryptBellek(N, r) });
  return ['scrypt', N, r, p, tuz.toString('base64'), ozet.toString('base64')].join('$');
}

/** ADMIN_SIFRE_OZETI'ni çözer; biçim ya da parametreler geçersizse null. */
export function sifreOzetiCoz(metin) {
  const parca = String(metin ?? '').trim().split('$');
  if (parca.length !== 6 || parca[0] !== 'scrypt') return null;
  const [N, r, p] = parca.slice(1, 4).map((x) => (/^\d{1,8}$/.test(x) ? Number(x) : NaN));
  // N ikinin kuvveti; aşırı değerler (yanlış yapıştırma) sunucuyu kilitlemesin
  if (!(N >= 2 ** 10 && N <= 2 ** 20 && (N & (N - 1)) === 0)) return null;
  if (!(r >= 1 && r <= 32 && p >= 1 && p <= 16)) return null;
  const b64 = /^[A-Za-z0-9+/]+={0,2}$/;
  if (!b64.test(parca[4]) || !b64.test(parca[5])) return null;
  const tuz = Buffer.from(parca[4], 'base64');
  const ozet = Buffer.from(parca[5], 'base64');
  if (tuz.length < 8 || ozet.length < 16 || ozet.length > 64) return null;
  return { N, r, p, tuz, ozet };
}

/** @returns {Promise<boolean>} sabit zamanlı karşılaştırma */
export function sifreDogrula(sifre, cozulmus) {
  return new Promise((coz) => {
    if (typeof sifre !== 'string' || !cozulmus) return coz(false);
    const { N, r, p, tuz, ozet } = cozulmus;
    crypto.scrypt(sifre.normalize('NFC'), tuz, ozet.length, { N, r, p, maxmem: scryptBellek(N, r) }, (err, tureyen) => {
      coz(!err && crypto.timingSafeEqual(tureyen, ozet));
    });
  });
}

// Uzunluk sızdırmayan sabit zamanlı karşılaştırma (STATS_PASS geriye uyumu için)
function esitMi(a, b) {
  const ha = crypto.createHash('sha256').update(String(a).normalize('NFC'), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b).normalize('NFC'), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Güçlü şifre denetimi (scripts/admin-sifre.mjs): en az 12 karakter ve dört
 * karakter sınıfından (küçük, büyük, rakam, simge) en az üçü; 20 karakter ve
 * üstü parola cümlesinde sınıf aranmaz. Tek karakterin tekrarı ya da çok az
 * farklı karakter kabul edilmez.
 * @returns {{ yeterli: boolean, neden?: string }}
 */
export function sifreGucu(sifre) {
  const s = String(sifre ?? '');
  const harfler = [...s];
  if (harfler.length < 12) return { yeterli: false, neden: 'Şifre en az 12 karakter olmalı.' };
  if (new Set(harfler).size < 6) return { yeterli: false, neden: 'Şifrede çok az farklı karakter var.' };
  const siniflar = [/\p{Ll}/u, /\p{Lu}/u, /\p{Nd}/u, /[^\p{L}\p{Nd}]/u].filter((re) => re.test(s)).length;
  if (harfler.length < 20 && siniflar < 3) {
    return { yeterli: false, neden: 'Şifre küçük harf, büyük harf, rakam ve simgeden en az üçünü içermeli (ya da en az 20 karakterlik bir parola cümlesi olmalı).' };
  }
  return { yeterli: true };
}

// --- Yardımcılar --------------------------------------------------------------
export const istemciIp = (req) => String(req.ip || req.socket?.remoteAddress || 'bilinmiyor').replace(/^::ffff:/, '');

/** İstek HTTPS üzerinden mi (doğrudan ya da ters vekilin X-Forwarded-Proto'su)? */
export function guvenliMi(req) {
  if (req.secure) return true;
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
}

function cerezOku(req) {
  for (const parca of String(req.headers.cookie || '').split(';')) {
    const i = parca.indexOf('=');
    if (i < 0 || parca.slice(0, i).trim() !== CEREZ_ADI) continue;
    const deger = parca.slice(i + 1).trim();
    return BELIRTEC_RE.test(deger) ? deger : null;
  }
  return null;
}

const cerezMetni = (deger, saniye, guvenli) =>
  `${CEREZ_ADI}=${deger}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${saniye}${guvenli ? '; Secure' : ''}`;

// Origin (varsa) isteğin kendi ana makinesi olmalı. Şema karşılaştırılmaz: TLS
// ters vekilde biter, uygulama düz HTTP görür; asıl koruma X-Admin başlığıdır.
function ayniKokenMi(req) {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  const adaylar = [req.headers.host];
  // Ters vekil Host'u değiştiriyorsa özgün ad X-Forwarded-Host'tadır (yalnız vekile güveniliyorsa)
  const vekil = req.app?.get?.('trust proxy');
  if (vekil && vekil !== 0 && req.headers['x-forwarded-host']) adaylar.push(String(req.headers['x-forwarded-host']).split(',')[0]);
  return adaylar.some((h) => h && String(h).trim().toLowerCase() === u.host.toLowerCase());
}

const bekle = (ms) => new Promise((coz) => setTimeout(coz, ms));

/**
 * @param {object} o
 * @param {string} [o.sifreOzeti]  ADMIN_SIFRE_OZETI
 * @param {string} [o.yedekSifre]  STATS_PASS (özet yoksa)
 * @param {() => number} [o.simdi] saat (testler için)
 * @param {number} [o.gecikmeMs]   yanlış şifrede gecikme
 * @param {(olay: { olay, ip }) => void} [o.denetle]  denetim kaydı
 */
export function oturumYoneticisi({
  sifreOzeti = process.env.ADMIN_SIFRE_OZETI,
  yedekSifre = process.env.STATS_PASS,
  simdi = Date.now,
  gecikmeMs = 400,
  denetle = () => {},
  gunluk = (m) => console.warn(m),
} = {}) {
  let kaynak = null;
  let neden = null;
  let cozuk = null;
  let ayrinti = '';
  if (sifreOzeti) {
    cozuk = sifreOzetiCoz(sifreOzeti);
    if (cozuk) kaynak = 'ozet';
    else neden = 'ADMIN_SIFRE_OZETI biçimi geçersiz; node scripts/admin-sifre.mjs ile yeniden üretin.';
  } else if (yedekSifre) {
    // Geriye uyum yalnız güçlü şifreyle (ürün kararı: panele yalnız güçlü şifreyle girilir).
    // Zayıflığın NEDENİ (ör. uzunluk) yalnız sunucu günlüğüne yazılır: 503 yanıtı herkese açıktır.
    const guc = sifreGucu(yedekSifre);
    if (guc.yeterli) kaynak = 'stats';
    else {
      neden = 'STATS_PASS yönetim paneli için yeterince güçlü değil; node scripts/admin-sifre.mjs ile ADMIN_SIFRE_OZETI üretin.';
      ayrinti = ` (${guc.neden})`;
    }
  } else {
    neden = 'ADMIN_SIFRE_OZETI (ya da eski STATS_PASS) tanımlı değil.';
  }
  if (neden) gunluk(`  Yönetim paneli kapalı: ${neden}${ayrinti}`);
  else if (kaynak === 'stats') gunluk('  Yönetim paneli: ADMIN_SIFRE_OZETI tanımlı değil, giriş şifresi geçici olarak STATS_PASS.');

  const oturumlar = new Map(); // belirteç → { olusturma, sonErisim }
  const ipDenemeleri = new Map(); // ip → [zaman damgaları] (başarısız + süren)
  const genelDenemeler = [];
  let dogrulamaSirasi = Promise.resolve();

  const buda = (dizi, alt) => { while (dizi.length && dizi[0] <= alt) dizi.shift(); };

  function oturumBul(req) {
    const b = cerezOku(req);
    if (!b) return null;
    const o = oturumlar.get(b);
    if (!o) return null;
    const t = simdi();
    if (t - o.olusturma >= OTURUM_MUTLAK_MS || t - o.sonErisim >= OTURUM_HAREKETSIZ_MS) {
      oturumlar.delete(b);
      return null;
    }
    o.sonErisim = t;
    return o;
  }

  function oturumlariBuda() {
    const t = simdi();
    for (const [b, o] of oturumlar) {
      if (t - o.olusturma >= OTURUM_MUTLAK_MS || t - o.sonErisim >= OTURUM_HAREKETSIZ_MS) oturumlar.delete(b);
    }
    // Üst sınır: en eski oturum düşer (Map ekleme sırasını korur)
    while (oturumlar.size >= AZAMI_OTURUM) oturumlar.delete(oturumlar.keys().next().value);
  }

  // scrypt doğrulamaları tek tek: eşzamanlı denemeler belleği şişirmesin
  function dogrula(sifre) {
    const is = dogrulamaSirasi.then(() => (kaynak === 'ozet' ? sifreDogrula(sifre, cozuk) : esitMi(sifre, yedekSifre)));
    dogrulamaSirasi = is.catch(() => false);
    return is.catch(() => false);
  }

  function cokDeneme(res, kalanMs) {
    const saniye = Math.max(1, Math.ceil(kalanMs / 1000));
    res.set('Retry-After', String(saniye));
    const dakika = Math.max(1, Math.ceil(saniye / 60));
    return res.status(429).json({ error: `Çok fazla giriş denemesi. ${dakika} dakika sonra yeniden deneyin.` });
  }

  /** POST /api/admin/giris { sifre } → 204 + çerez */
  async function giris(req, res) {
    const ip = istemciIp(req);
    const t = simdi();
    buda(genelDenemeler, t - GENEL_PENCERE_MS);
    if (genelDenemeler.length >= GENEL_AZAMI) return cokDeneme(res, genelDenemeler[0] + GENEL_PENCERE_MS - t);
    const ipDeneme = ipDenemeleri.get(ip) || [];
    buda(ipDeneme, t - IP_PENCERE_MS);
    if (ipDeneme.length >= IP_AZAMI) return cokDeneme(res, ipDeneme[0] + IP_PENCERE_MS - t);

    const sifre = req.body?.sifre;
    if (typeof sifre !== 'string' || !sifre || sifre.length > 1024) {
      return res.status(400).json({ error: 'Şifre gerekli.' });
    }
    genelDenemeler.push(t);
    ipDeneme.push(t);
    ipDenemeleri.set(ip, ipDeneme);
    if (ipDenemeleri.size > 10000) {
      for (const [k, v] of ipDenemeleri) if (!v.length || v[v.length - 1] <= t - IP_PENCERE_MS) ipDenemeleri.delete(k);
    }

    if (!(await dogrula(sifre))) {
      denetle({ olay: 'giris-hata', ip });
      if (gecikmeMs > 0) await bekle(gecikmeMs + Math.floor(Math.random() * gecikmeMs * 0.2));
      return res.status(401).json({ error: 'Şifre yanlış.' });
    }
    ipDenemeleri.delete(ip); // başarılı giriş IP'nin sayacını sıfırlar
    oturumlariBuda();
    const belirtec = crypto.randomBytes(32).toString('base64url');
    const an = simdi();
    oturumlar.set(belirtec, { olusturma: an, sonErisim: an });
    denetle({ olay: 'giris', ip });
    res.set('Set-Cookie', cerezMetni(belirtec, OTURUM_MUTLAK_MS / 1000, guvenliMi(req)));
    return res.status(204).end();
  }

  /** POST /api/admin/cikis → 204, çerez silinir (oturum yoksa da) */
  function cikis(req, res) {
    const b = cerezOku(req);
    if (b && oturumlar.delete(b)) denetle({ olay: 'cikis', ip: istemciIp(req) });
    res.set('Set-Cookie', cerezMetni('', 0, guvenliMi(req)));
    return res.status(204).end();
  }

  function oturumGerekli(req, res, next) {
    const o = oturumBul(req);
    if (!o) return res.status(401).json({ error: 'Oturum gerekli. Lütfen yeniden giriş yapın.' });
    req.adminOturum = o;
    return next();
  }

  /** Panel yapılandırılmamışsa 503 (JSON). */
  function yapilandirmaGerekli(req, res, next) {
    if (kaynak) return next();
    return res.status(503).json({ error: 'Yönetim paneli yapılandırılmamış', neden });
  }

  /** Değiştiren isteklerde X-Admin: 1 zorunlu, Origin (varsa) aynı köken. */
  function csrf(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.get('x-admin') !== '1') return res.status(403).json({ error: 'İstek reddedildi: X-Admin başlığı eksik.' });
    if (!ayniKokenMi(req)) return res.status(403).json({ error: 'İstek reddedildi: farklı kökenden gelen istek.' });
    return next();
  }

  /** Bütün yönetim yanıtlarının güvenlik başlıkları. */
  function basliklar(req, res, next) {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    next();
  }

  function oturumBilgisi(req) {
    const o = req.adminOturum || oturumBul(req);
    if (!o) return null;
    return {
      bitis: new Date(o.olusturma + OTURUM_MUTLAK_MS).toISOString(),
      hareketsizlikDk: OTURUM_HAREKETSIZ_MS / 60e3,
    };
  }

  return {
    get yapilandirildi() { return !!kaynak; },
    kaynak,
    neden,
    giris,
    cikis,
    oturumGerekli,
    oturumVarMi: (req) => !!oturumBul(req),
    yapilandirmaGerekli,
    csrf,
    basliklar,
    oturumBilgisi,
    oturumSayisi: () => oturumlar.size,
  };
}
