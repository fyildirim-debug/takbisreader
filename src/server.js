import express from 'express';
import multer from 'multer';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
import { topluOkuyucu } from './belge/isci.js';
import { sonucSatirlari, dosyaDurumu } from './belge/coklu.js';
import { okumaDurumu } from './belge/okuma-durumu.js';
import {
  recordVisit, recordParse, recordOkuma, recordGeriBildirim, erisimKaydiBaslat, GERI_BILDIRIM_BOLUMLERI,
} from './stats.js';
import { olusturRapor, raporNo } from './rapor.js';
import { parselSorgu, adresBul, cevreAnaliz, uavtSorgu } from './konum.js';
import { arsivle, arsivBaslat, varMi as arsivdeVarMi, KIMLIK_RE as ARSIV_KIMLIK_RE } from './arsiv.js';
import { adminKur } from './admin/api.js';
import { eszamanlilikKapisi, govdeSayaci, baglantiSinyali, govdeHatasiYanitla } from './kapi.js';
import { istemciIpAraKatmani } from './istemci-ip.js';
import { raporGirdisiniDenetle, RAPOR_GENEL_HATA } from './rapor-girdi.js';
import { surumHesapla } from './surum.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// Gerçek ziyaretçi IP'si için (Dokploy/Traefik arkasında X-Forwarded-For).
// DİKKAT: 'true' = "her proxy'ye güven" demektir; o durumda istemci kendi
// X-Forwarded-For başlığını uydurup KVKK/5651 erişim kaydına sahte IP
// yazdırabilir. Uygulama tek bir ters vekilin (Traefik) arkasında olduğu için
// yalnızca EN YAKIN atlama güvenilir sayılır. Cloudflare'in arkasında da 1 kalır: Traefik'in
// gördüğü eş Cloudflare kenar sunucusuysa gerçek IP CF-Connecting-IP'den alınır (aşağıda).
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
// req.ip = gerçek ziyaretçi IP'si (src/istemci-ip.js); hız sınırları, kapılar ve erişim kaydı bunu kullanır
app.use(istemciIpAraKatmani());

// Güvenlik başlıkları. CSP bilerek EKLENMEDİ: arayüz satır içi <script>,
// satır içi onclick ve satır içi stil kullanıyor; CSP eklemek 'unsafe-inline'
// olmadan sayfayı bozardı (özellik kaybı).
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=()',
  });
  next();
});

// ---------------------------------------------------------------------------
// Basit bellek içi hız sınırlayıcı (ek bağımlılık yok).
// Sınırlar normal kullanımın çok üzerindedir; gerçek kullanıcı görmez —
// yalnızca otomatik kötüye kullanımı keser.
// ---------------------------------------------------------------------------
const rlBuckets = new Map();
function rateLimit({ windowMs, max, key = 'g' }) {
  return (req, res, next) => {
    const now = Date.now();
    // Periyodik temizlik (Map sınırsız büyümesin)
    if (rlBuckets.size > 20000) {
      for (const [k, v] of rlBuckets) if (v.reset <= now) rlBuckets.delete(k);
      if (rlBuckets.size > 20000) rlBuckets.clear();
    }
    const id = key + '|' + (req.istemciAnahtari || req.ip || 'bilinmiyor');   // IPv6'da /64 (src/istemci-ip.js)
    let b = rlBuckets.get(id);
    if (!b || b.reset <= now) { b = { count: 0, reset: now + windowMs }; rlBuckets.set(id, b); }
    b.count++;
    const kalan = Math.max(0, max - b.count);
    res.set({ 'RateLimit-Limit': String(max), 'RateLimit-Remaining': String(kalan) });
    if (b.count > max) {
      const saniye = Math.ceil((b.reset - now) / 1000);
      res.set('Retry-After', String(saniye));
      return res.status(429).json({
        error: `Çok fazla istek gönderildi. Lütfen ${saniye} saniye sonra tekrar deneyin.`,
      });
    }
    next();
  };
}
const limitParse = rateLimit({ windowMs: 5 * 60e3, max: 60, key: 'parse' });
const limitRapor = rateLimit({ windowMs: 5 * 60e3, max: 120, key: 'rapor' });
const limitUavt = rateLimit({ windowMs: 5 * 60e3, max: 60, key: 'uavt' });
const limitKonum = rateLimit({ windowMs: 5 * 60e3, max: 300, key: 'konum' });
const limitGeriBildirim = rateLimit({ windowMs: 10 * 60e3, max: 10, key: 'geri-bildirim' });

// Yüklenen PDF'lerin şifreli arşivi (src/arsiv.js): PDF_ARSIV_ANAHTARI yoksa kapalıdır,
// site aynen çalışır. Açılışta ve saatte bir saklama süresi dolan kayıtlar silinir.
arsivBaslat();
// Erişim kaydı (access.jsonl): 2 yılı dolan satırlar ve eski sürümlerin düz yazdığı dosya
// adları açılışta ve günde bir ayıklanır (src/stats.js erisimKaydiBakimi).
erisimKaydiBaslat();

// Multer dosyayı bellekte tutar (düz kopya diske yazılmaz; arşiv kopyası şifrelidir),
// dosya başına 25MB sınır, sadece PDF
const upload = multer({
  storage: multer.memoryStorage(),
  // Tarayıcılar dosya adını UTF-8 gönderir; varsayılan (latin1) çözüm Türkçe adları
  // bozuyordu ("Kaydı" → "KaydÄ±"): geçmişte, erişim kaydında ve arşivde.
  defParamCharset: 'utf8',
  limits: { fileSize: 25 * 1024 * 1024, files: 50, fields: 10, parts: 60 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Sadece PDF dosyaları kabul edilir'));
    }
  },
});

// Multer dosyaları tamamen BELLEĞE alır; dosya başına sınır 25MB × 50 dosya =
// tek istekte 1,25 GB RAM demekti. Gövdenin tamamı için de bir tavan koyuyoruz.
// TAKBIS takyidat PDF'leri tipik olarak 50 KB - 3 MB arasıdır; 150 MB, 50
// dosyalık bir yığın için bile fazlasıyla yeterlidir. Gerekirse MAX_UPLOAD_MB
// ortam değişkeniyle büyütülebilir.
const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_MB) || 150) * 1024 * 1024;
function govdeTavani(req, res, next) {
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_UPLOAD_BYTES) {
    return res.status(413).json({
      error: `Yükleme çok büyük (toplam sınır ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB). Dosyaları birkaç partide yükleyin.`,
    });
  }
  next();
}
// Content-Length bildirmeyen (chunked) yüklemenin gerçek boyu da aynı sınırla sayılır (src/kapi.js)
const parseGovdeSayaci = govdeSayaci(MAX_UPLOAD_BYTES,
  `Yükleme çok büyük (toplam sınır ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB). Dosyaları birkaç partide yükleyin.`);
// PDF yüklemelerinin kapısı (src/kapi.js): aynı anda en çok 4 yükleme belleğe alınır (≤ 1 MB'lık
// yüklemeler bayt bütçesine sayılmaz), fazlası ağda sırada bekler. Okumanın kendisi ayrıca alt
// süreç havuzunda (src/belge/isci.js) süre ve bellek sınırıyla yapılır.
const parseKapi = eszamanlilikKapisi({
  butce: MAX_UPLOAD_BYTES, azami: 4, ipBasina: 2, kuyrukSiniri: 16, beklemeMs: 60e3, tavan: MAX_UPLOAD_BYTES,
  teslimMs: 45e3,
  iletiler: {
    yogun: 'Sunucu şu anda çok sayıda belge okuyor. Lütfen biraz sonra yeniden deneyin.',
    ipSiniri: 'Önceki yüklemeniz henüz işleniyor; bitince yeniden deneyin.',
  },
});

// Sağlık kontrolü — ziyaret SAYILMAZ (Docker healthcheck / izleme araçları için)
app.get('/healthz', (req, res) => res.type('text/plain').send('ok'));

// Yayındaki arayüzün kimliği: açık kalan sekmeler değişince kendini yeniler. Ziyaret SAYILMAZ, kayda geçmez.
const SURUM = surumHesapla(path.join(__dirname, '..', 'public'));
app.get('/surum', (req, res) => res.set('Cache-Control', 'no-store').json({ surum: SURUM }));

// Ana sayfa ziyaretini say, sonra index.html'i sun.
// Kendini yenileyen sekme '/?yenileme' ile gelir: ziyaretçi yeniden gelmiş değildir, sayılmaz.
// Sayfa kendi sürümünü taşır (data-surum): tarayıcının önbellekten geri açtığı eski sekme de eski
// olduğunu anlar.
const ANA_SAYFA = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').replace('<html ', `<html data-surum="${SURUM}" `);
app.get('/', (req, res) => {
  if (req.query.yenileme === undefined && !req.get('X-Yenileme')) {
    try { recordVisit(req.ip, req.headers['user-agent']); } catch { /* yoksay */ }
  }
  res.set('Cache-Control', 'public, max-age=0, must-revalidate').type('html').send(ANA_SAYFA);
});

// Eski istatistik panosu yönetim panelinin "Trafik" bölümüne taşındı. Yönlendirme
// kimlik sormaz; veriyi panelin oturumu korur (src/admin/).
app.get('/stats', (req, res) => res.redirect(302, '/admin#/trafik'));

// Yönetim paneli (/admin, /api/admin/*). Statik dosya sunucusundan ÖNCE bağlanır:
// public/admin/index.html oturum denetimi olmadan sunulmasın.
adminKur(app, { express, rateLimit });

// public/admin/ YALNIZCA yönetim yönlendiricisinden sunulur: orada sayfalar oturum denetiminden
// geçer, HTML dışındaki dosyalar (CSS/JS) sunulur. Yönlendirici HAM yolla eşler; aşağıdaki statik
// sunucu ise yolu ÇÖZEREK (/%61dmin/ → /admin/, /admin%2Findex → /admin/index) dosya arar ve
// public/admin/index.html'i oturumsuz, CSP'siz verirdi. Çözülmüş yolu /admin altında kalıp
// yönlendiriciye takılmayan istek (yalnızca kodlanmış yol atlatmaları) buradan öteye geçmez.
app.use((req, res, next) => {
  let yol;
  try { yol = decodeURIComponent(req.path); } catch { return next(); }
  yol = path.posix.normalize(yol.replace(/\\/g, '/')).toLowerCase();
  if (/^\/admin(\/|$)/.test(yol)) return res.status(404).type('text/plain').send('Bulunamadı.');
  return next();
});

// .html uzantılı adresler uzantısız kanonik adrese yönlendirilir (çift içerik olmasın)
app.get(/^\/(.+)\.html$/, (req, res, next) => {
  const ad = req.params[0];
  // Yalnızca site içi sayfa adı: "//alan.html", "/%5Calan.html" gibi istekler başka alan adına
  // yönlendirme (açık yönlendirme) üretiyordu
  if (!/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i.test(ad)) return next();
  if (ad === 'index') return res.redirect(301, '/');
  return res.redirect(301, '/' + ad);
});

// Statik dosyalar.
// `extensions: ['html']` sayesinde /takyidat-nedir adresi takyidat-nedir.html'i
// sunar — SEO için temiz URL, ek yönlendirme koduna gerek yok.
// Değişmeyen varlıklar (yazı tipi, simge) uzun; HTML kısa önbelleklenir.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders(res, dosya) {
    if (/\.(woff2|png|ico|svg)$/i.test(dosya)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/\.html$/i.test(dosya)) {
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (/\.(css|m?js)$/i.test(dosya) && !dosya.includes(`${path.sep}vendor${path.sep}`)) {
      // Her kullanımda sunucuya sorulur (değişmediyse 304). 'private': Cloudflare bu dosyaları tutup
      // tarayıcıya 4 saatlik ömür yazıyordu; yenilenen sayfa eski betik ve stille karışıyordu.
      res.set('Cache-Control', 'private, no-cache');
    } else if (/\.webmanifest$/i.test(dosya)) {
      res.set('Cache-Control', 'public, max-age=3600');
    }
  },
}));


// Tek veya çoklu PDF yükleme -> ayrıştırılmış JSON döndür
app.post('/api/parse', limitParse, govdeTavani, parseKapi, parseGovdeSayaci, upload.array('files', 50), async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'PDF dosyası yüklenmedi' });
  }

  // Okuma alt süreçte, süre ve bellek sınırıyla (src/belge/isci.js). İstemci giderse kalan dosyalar
  // okunmaz, süren okuma durdurulur; istek başına süre (kapıda beklenen süre dahil) ve "olağan dışı
  // belge" bütçesi de vardır.
  const kopma = baglantiSinyali(req, res);
  const okuyucu = topluOkuyucu({ sinyal: kopma, gecenMs: req.kapiBeklemeMs });
  const results = [];
  // Arşiv yazımı (şifreleme + disk) yanıt GİTTİKTEN sonra başlar: okuma süresine eklenmez
  const yanitBitti = new Promise((coz) => { res.once('finish', coz); res.once('close', coz); });
  for (const file of req.files) {
    if (kopma.aborted) break;
    const t0 = performance.now();
    let okunan = null, hata = null;
    try {
      okunan = await okuyucu.oku(file.buffer);
    } catch (err) {
      hata = err;
    }
    if (kopma.aborted) break;
    if (hata?.durum === 503 && !results.length) {
      res.set('Retry-After', '15');
      return res.status(503).json({ error: hata.message });
    }
    const sureMs = performance.now() - t0;
    // Çok kayıtlı PDF'in (birleştirilmiş Web Tapu çıktıları, TOKİ/VGM kurum
    // raporları) her kaydı AYRI sonuçtur: dosyaAdi "… — kayıt i/n", `kayit`
    // { sira, toplam, sayfaAraligi, okunmayan? }. `dosyaSira` sonucun hangi
    // yüklenen dosyadan geldiğini söyler (arayüz PDF'i bununla eşler; sonuç sayısı
    // dosya sayısından fazla olabilir). Kaynak kutularının sayfa numaraları bütün PDF'e göredir.
    const dosyaSira = req.files.indexOf(file);
    const satirlar = hata ? [] : sonucSatirlari(okunan, { dosyaAdi: file.originalname, dosyaSira });
    // Okuma kalitesi sayacı: yalnızca durum + uyarı kodları (içerik, dosya adı YOK).
    // Sayaç DOSYA başınadır ("İşlenen PDF" ile aynı birim): çok kayıtlı PDF'in kayıt
    // durumları tek duruma indirilir; her kaydın kendi durumu yanıtta `okuma`dır.
    const durumlar = hata ? [okumaDurumu(null, hata)] : satirlar.map((r) => okumaDurumu(r, null));
    try { recordOkuma({ ...dosyaDurumu(durumlar), sureMs }); } catch { /* yoksay */ }
    // Şifreli arşiv (okunamayan PDF de saklanır). Kimlik hemen döner; arşiv kapalıysa null.
    // Çok kayıtlı PDF'in bütün kayıtları aynı arsivId'yi taşır (arşiv dosya başınadır).
    const arsiv = await arsivle({ buffer: file.buffer, dosyaAdi: file.originalname, satirlar, durumlar, sureMs, hata, sonra: yanitBitti });
    const arsivEk = arsiv ? { arsivId: arsiv.id } : {};
    const okuma = (d) => ({ durum: d.durum, bicim: d.bicim, uyariKodlari: d.uyariKodlari });
    if (hata) {
      results.push({ dosyaAdi: file.originalname, dosyaSira, basarili: false, hata: hata.message, okuma: okuma(durumlar[0]), ...arsivEk });
      continue;
    }
    satirlar.forEach(({ veri, ...ust }, i) => results.push({ ...ust, okuma: okuma(durumlar[i]), ...arsivEk, veri }));
  }

  try {
    // Erişim kaydı dosya düzeyindedir: okunan PDF sayısı ve yüklenenlerin arşiv kimlikleri.
    // Dosya ADI yazılmaz: adlar yalnız şifreli arşivde, en çok 30 gün durur (gizlilik sayfası).
    const okunanPdf = new Set(results.filter((r) => r.basarili !== false).map((r) => r.dosyaSira)).size;
    recordParse(okunanPdf, req.ip, req.headers['user-agent'], [...new Set(results.map((r) => r.arsivId).filter(Boolean))]);
  } catch { /* yoksay */ }
  if (kopma.aborted) return;   // istemci gitti: yanıtlanacak kimse yok
  res.json({ adet: results.length, sonuclar: results });
});

// "Hatalı okuma bildir": hangi bölümün yanlış okunduğu + kısa not. Belge ya da
// içeriği GÖNDERİLMEZ; arayüz nota kişisel veri yazılmamasını ister. İsteğe bağlı
// arsivId (/api/parse yanıtındaki) notu yönetim panelinde arşivdeki belgeye bağlar.
app.post('/api/geri-bildirim', limitGeriBildirim, express.json({ limit: '4kb' }), (req, res) => {
  const { bolum, not = '', bicim = '', arsivId } = req.body || {};
  if (arsivId != null && arsivId !== '' && !(typeof arsivId === 'string' && ARSIV_KIMLIK_RE.test(arsivId))) {
    return res.status(400).json({ error: 'Geçersiz arşiv kimliği.' });
  }
  if (!GERI_BILDIRIM_BOLUMLERI.includes(bolum)) {
    return res.status(400).json({ error: 'Geçersiz bölüm. Tapu kaydı, şerh, malik, ipotek ya da diğer seçin.' });
  }
  if (typeof not !== 'string' || not.length > 500) {
    return res.status(400).json({ error: 'Not en çok 500 karakter olabilir.' });
  }
  if (typeof bicim !== 'string' || bicim.length > 40) {
    return res.status(400).json({ error: 'Geçersiz biçim.' });
  }
  try {
    // Uç herkese açıktır: kimliğin o anda arşivde olup olmadığı da yazılır (panel, uydurma ya da
    // çoktan silinmiş kimliği "arşivden silinmiş" diye göstermesin)
    const arsivVardi = arsivId ? arsivdeVarMi(arsivId) : undefined;
    recordGeriBildirim({ bolum, not, bicim, arsivId: arsivId || undefined, arsivVardi }, req.ip, req.headers['user-agent']);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  res.json({ ok: true });
});

// TKGM parsel + Nominatim adres (önbellekli) — pafta, koordinat, geometri
// Dış servis hataları 503 ile döner: Cloudflare, origin'den gelen 502/504'ü kendi
// düz metin "error code: 502" sayfasıyla değiştirir ve JSON'daki hata mesajı
// istemciye hiç ulaşmaz; 503 olduğu gibi geçer.
app.get('/api/konum', limitKonum, async (req, res) => {
  try {
    const { il, ilce, mahalle, ada, parsel } = req.query;
    if (!il || !ilce || !ada || !parsel) {
      return res.status(400).json({ error: 'Eksik parametre (il, ilçe, ada, parsel gerekli)' });
    }
    const k = await parselSorgu({ il, ilce, mahalle, ada, parsel });
    let adres = null;
    if (k.merkez) {
      try { adres = await adresBul(k.merkez.lat, k.merkez.lon); } catch { /* adres opsiyonel */ }
    }
    res.json({ ...k, adres });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// Overpass çevre analizi — yakın okul/hastane/market/durak vb.
app.get('/api/cevre', limitKonum, async (req, res) => {
  const lat = parseFloat(req.query.lat);
  const lon = parseFloat(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: 'Geçersiz koordinat' });
  }
  const keys = String(req.query.kat || '').split(',').map((s) => s.trim()).filter(Boolean);
  try {
    const pois = await cevreAnaliz(lat, lon, keys, req.query.r);
    res.json({ pois });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// NVİ UAVT sorgusu — parselin birden çok noktasından bağımsız bölümler (captcha yok)
app.post('/api/uavt', limitUavt, express.json({ limit: '256kb' }), async (req, res) => {
  try {
    let points = req.body && Array.isArray(req.body.points) ? req.body.points : null;
    if (!points) {
      const lat = parseFloat(req.body?.lat);
      const lon = parseFloat(req.body?.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) points = [[lat, lon]];
    }
    // Güvenlik: yalnızca [sayı, sayı] biçimindeki noktalar, en fazla 32 tanesi.
    // Array.isArray denetimi ŞART: `{"points":[null]}` gibi bir gövdede p[0]
    // TypeError fırlatır ve Express 4 async handler'daki senkron hatayı
    // yakalamadığı için süreç tamamen çökerdi.
    points = (points || [])
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => [parseFloat(p[0]), parseFloat(p[1])])
      .filter(([la, lo]) =>
        Number.isFinite(la) && Number.isFinite(lo) &&
        la >= -90 && la <= 90 && lo >= -180 && lo <= 180)
      .slice(0, 32);
    if (!points.length) return res.status(400).json({ error: 'Geçersiz koordinat' });
    const liste = await uavtSorgu(points, !!(req.body && req.body.nocache));
    res.json({ liste });
  } catch (err) {
    res.status(503).json({ error: err.message });
  }
});

// Word raporu ve (src/uclar üzerinden) fotoğraf/şablon taşıyan diğer ağır uçlar aynı kapıyı paylaşır:
// bellek bütçesi süreç için ortaktır. Arayüzün gönderdiği en büyük gövde ~30 MB'tır (kolaj bütçesi).
const RAPOR_GOVDE_TAVANI = 40 * 1024 * 1024;
// Kapı (src/kapi.js): bellek bütçesi, eşzamanlılık, IP başına sınır, FIFO kuyruk; kapıdan geçen isteğin
// gövdesi teslim süresinde gelmeli (taban 30 sn, bildirilen boyla uzar). Kuyrukta bekleme tabandan
// uzun: kapıyı yavaş gövdeyle tutan bağlantı kesilince sıradaki istek yerini alır.
const agirKapi = eszamanlilikKapisi({
  butce: 48 * 1024 * 1024, azami: 4, ipBasina: 3, kuyrukSiniri: 16, beklemeMs: 45e3, tavan: RAPOR_GOVDE_TAVANI,
  teslimMs: 30e3,
});

// Word (.docx) değerleme raporu iskeleti üret (veri saklanmaz, anında üretilip döner)
// Gövde sınırı fotoğraf kolajı için yükseltildi: fotoğraflar tarayıcıda küçültülüp
// (uzun kenar ~1600 px JPEG) data URL olarak gelir; 24 fotoğraf ~10 MB eder.
// Sıkıştırılmış gövde açılmaz (inflate: false): 658 baytlık gzip gövde 586 KB'a açılıp sınırları
// atlıyordu; arayüz sıkıştırılmış gövde göndermez. Tür ve boyut sınırları src/rapor-girdi.js'te.
app.post('/api/rapor', limitRapor, agirKapi, express.json({ limit: RAPOR_GOVDE_TAVANI, inflate: false }), async (req, res) => {
  const sorun = raporGirdisiniDenetle(req.body);
  if (sorun) return res.status(sorun.durum).json({ error: sorun.error });
  try {
    const { dosyaAdi, raporMetni, tapuKayit, mulkiyet, bolumler, konum, ekler } = req.body;
    const buf = await olusturRapor({ dosyaAdi, raporMetni, tapuKayit, mulkiyet, bolumler, konum, ekler });
    const no = raporNo(dosyaAdi) || 'takbis';
    const ascii = `rapor-${no.replace(/[^\w-]/g, '_')}.docx`;
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(no + ' - Degerleme Raporu.docx')}`,
    });
    res.send(buf);
  } catch (err) {
    // İç hata iletisi istemciye dönmez (içerik taşıyabilir); günlüğe yalnızca türü
    console.error('Rapor üretilemedi:', (err && (err.code || err.name)) || 'hata');
    res.status(400).json({ error: RAPOR_GENEL_HATA });
  }
});

// Merkezî hata yakalayıcı. Multer'ın teknik kodlarını anlaşılır Türkçeye
// çevirir; beklenmeyen hatalarda yığın izini istemciye sızdırmaz.
const MULTER_MESAJ = {
  LIMIT_FILE_SIZE: 'Dosya çok büyük (dosya başına en fazla 25 MB).',
  LIMIT_FILE_COUNT: 'Tek seferde en fazla 50 PDF yükleyebilirsiniz.',
  LIMIT_PART_COUNT: 'Tek seferde en fazla 50 PDF yükleyebilirsiniz.',
  LIMIT_UNEXPECTED_FILE: 'Beklenmeyen dosya alanı.',
};
// Ek API uçları (src/uclar/*.js): her dosya varsayılan olarak kur(app, yardimci) dışa aktarır.
// Yeni özellikler (şablon raporu, imar sorgusu…) uçlarını buraya dosya bırakarak ekler;
// sunucu dosyası her özellikte büyümesin. Hata yakalayıcıdan ÖNCE bağlanmalı.
// Büyük gövdeli uçlar (fotoğraf, şablon) agirKapi'yı gövde ayrıştırıcısından ÖNCE koyar.
{
  const ucDizin = path.join(__dirname, 'uclar');
  const yardimci = { express, rateLimit, govdeTavani, multer, agirKapi };
  for (const f of (fs.existsSync(ucDizin) ? fs.readdirSync(ucDizin) : []).filter((f) => f.endsWith('.js')).sort()) {
    const m = await import(pathToFileURL(path.join(ucDizin, f)).href);
    if (typeof m.default === 'function') m.default(app, yardimci);
  }
}

// Bulunamayan adres önbelleğe girmesin: yayın değişirken yeni sayfa yeni betiği eski sunucudan isteyebilir;
// Cloudflare o 404'ü dakikalarca saklayıp yeni dosyayı herkese "yok" gösteriyordu
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  // Yarıda kesilen yükleme, kopan bağlantı, sıkıştırılmış gövde: sessiz 400/415/499, tek satır günlük
  if (govdeHatasiYanitla(err, req, res)) return;
  if (err?.code && MULTER_MESAJ[err.code]) {
    return res.status(413).json({ error: MULTER_MESAJ[err.code] });
  }
  // Gövde ayrıştırma hataları (bozuk JSON, çok büyük gövde) kullanıcı kaynaklı
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Gönderilen veri çok büyük.' });
  }
  if (err?.status === 400 || err?.statusCode === 400 || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Geçersiz istek gövdesi.' });
  }
  if (err?.message === 'Sadece PDF dosyaları kabul edilir') {
    return res.status(400).json({ error: err.message });
  }
  console.error('Beklenmeyen hata:', err);
  return res.status(500).json({ error: 'Sunucu hatası' });
});

// Yakalanmamış hatalarda süreç sessizce ölmesin: logla, ayakta kal.
// (Express 4 async handler'lardaki reddedilmiş promise'leri yakalamaz.)
process.on('unhandledRejection', (sebep) => {
  console.error('Yakalanmamış promise reddi:', sebep);
});
process.on('uncaughtException', (err) => {
  console.error('Yakalanmamış istisna:', err);
});

app.listen(PORT, () => {
  console.log(`\n  TAKBIS Ayrıştırıcı çalışıyor:  http://localhost:${PORT}\n`);
});
