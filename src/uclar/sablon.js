// Kullanıcının kendi .docx şablonuyla rapor (yol haritası 6) — API uçları.
//
//   POST /api/sablon-rapor     multipart: "sablon" (.docx, ≤ 5 MB) + "veri" (JSON) → doldurulmuş .docx
//   GET  /api/ornek-sablon     tüm etiketleri gösteren örnek şablon (.docx)
//   GET  /api/sablon-etiketleri etiket kataloğu (arayüzdeki "Şablon etiketleri" penceresi için)
//
// Gizlilik: şablon ve veri yalnızca istek süresince bellekte tutulur (multer memoryStorage);
// diske yazılmaz, içerikleri loglanmaz. Doldurma ayrı bir iş parçacığında, süre ve bellek
// sınırıyla yapılır (src/sablon-isci.js). Uyarı listesi yanıt başlığında döner, saklanmaz.
import {
  ornekSablon, ETIKET_GRUPLARI, SablonHatasi, SABLON_AZAMI_BAYT,
} from '../sablon.js';
import { sablonDoldurIscide } from '../sablon-isci.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Fotoğraflar tarayıcıda küçültülüp data URL olarak "veri" alanında gelir (/api/rapor ile aynı tavan)
const VERI_AZAMI_BAYT = 40 * 1024 * 1024;
const GOVDE_AZAMI_BAYT = SABLON_AZAMI_BAYT + VERI_AZAMI_BAYT + 1024 * 1024;
// Uyarı başlığının üst sınırı: ters vekiller (Traefik, Cloudflare) büyük yanıt başlıklarında
// isteği 502 ile düşürebilir; sığmayan uyarılar kırpılıp sayısı bildirilir.
const UYARI_BASLIGI_AZAMI = 8 * 1024;

const MB = (b) => Math.round(b / 1048576);
const MULTER_MESAJ = {
  LIMIT_FILE_SIZE: [413, `Şablon dosyası çok büyük (en çok ${MB(SABLON_AZAMI_BAYT)} MB).`],
  LIMIT_FIELD_VALUE: [413, `Gönderilen rapor verisi çok büyük (en çok ${MB(VERI_AZAMI_BAYT)} MB); daha az fotoğrafla deneyin.`],
  LIMIT_FILE_COUNT: [400, 'Tek seferde yalnızca bir şablon gönderilebilir.'],
  LIMIT_PART_COUNT: [400, 'İstekte beklenmeyen sayıda alan var.'],
  LIMIT_FIELD_COUNT: [400, 'İstekte beklenmeyen sayıda alan var.'],
  LIMIT_FIELD_KEY: [400, 'İstekte geçersiz bir alan adı var.'],
  LIMIT_UNEXPECTED_FILE: [400, 'Beklenmeyen dosya alanı; şablon "sablon" alanında gönderilmeli.'],
};

function hataYaz(res, err) {
  if (err instanceof SablonHatasi) {
    if (err.durum === 503) res.set('Retry-After', '15');
    return res.status(err.durum || 400).json({ error: err.message, hatalar: err.hatalar });
  }
  const m = err && MULTER_MESAJ[err.code];
  if (m) return res.status(m[0]).json({ error: m[1], hatalar: [m[1]] });
  // Beklenmeyen hata: yalnızca türü loglanır (ileti şablon/veri içeriği taşıyabilir)
  console.error('Şablon raporu üretilemedi:', (err && (err.code || err.name)) || 'bilinmeyen hata');
  return res.status(500).json({ error: 'Şablon raporu oluşturulamadı (sunucu hatası).' });
}

// Dosya adı: rapor numarası varsa onunla; başlıkta yalnızca güvenli karakterler
function dosyaAdlari(raporNo) {
  const no = String(raporNo || '').replace(/[^\p{L}\p{N}_-]+/gu, '').slice(0, 40);
  const ascii = `rapor-sablon${no ? '-' + no.replace(/[^\w-]/g, '_') : ''}.docx`;
  const utf8 = `${no || 'TAKBIS'} - Sablon Raporu.docx`;
  return { ascii, utf8 };
}

// Uyarılar başlığa sığdığı kadar konur; kırpılanların sayısı "eksik" alanında döner
function uyariBasligi(uyarilar, bilinmeyen) {
  const u = [...uyarilar], b = [...bilinmeyen];
  let eksik = 0;
  for (;;) {
    const govde = { uyarilar: u, bilinmeyen: b, ...(eksik ? { eksik } : {}) };
    let metin;
    try { metin = encodeURIComponent(JSON.stringify(govde)); } catch { return null; }
    if (metin.length <= UYARI_BASLIGI_AZAMI) return metin;
    if (b.length) b.pop(); else if (u.length) u.pop(); else return null;
    eksik++;
  }
}

export default function kur(app, { rateLimit, multer, agirKapi }) {
  // Ortak bellek bütçesi (src/server.js agirKapi): fotoğraflı şablon isteği de Word raporu gibi
  // gövdesi belleğe alınmadan ÖNCE sıraya girer. Kapı verilmemişse (birim testi) geçilir.
  const kapi = typeof agirKapi === 'function' ? agirKapi : (req, res, next) => next();
  const sinirRapor = rateLimit({ windowMs: 5 * 60e3, max: 30, key: 'sablon' });
  const sinirBilgi = rateLimit({ windowMs: 5 * 60e3, max: 120, key: 'sablon-bilgi' });

  const yukle = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: SABLON_AZAMI_BAYT, files: 1, fields: 2, parts: 4,
      fieldSize: VERI_AZAMI_BAYT, fieldNameSize: 64,
    },
    fileFilter: (req, file, cb) => {
      if (file.fieldname !== 'sablon') return cb(Object.assign(new Error('beklenmeyen dosya'), { code: 'LIMIT_UNEXPECTED_FILE' }));
      const ad = String(file.originalname || '').toLowerCase();
      if (/\.doc$|\.dot$/.test(ad)) {
        return cb(new SablonHatasi('Eski .doc biçimi desteklenmiyor; Word’de “Farklı Kaydet → Word Belgesi (.docx)” ile kaydedip yükleyin.'));
      }
      if (!ad.endsWith('.docx')) return cb(new SablonHatasi('Şablon .docx uzantılı bir Word belgesi olmalı.'));
      cb(null, true);
    },
  }).single('sablon');

  // Gövde tavanı: genel 150 MB tavanı bu uç için gereğinden geniş; erken kes
  function govdeSiniri(req, res, next) {
    if (Number(req.headers['content-length'] || 0) > GOVDE_AZAMI_BAYT) {
      return res.status(413).json({ error: `Gönderilen veri çok büyük (en çok ${MB(GOVDE_AZAMI_BAYT)} MB).` });
    }
    next();
  }

  app.post('/api/sablon-rapor', sinirRapor, govdeSiniri, kapi, (req, res) => {
    yukle(req, res, async (yuklemeHatasi) => {
      if (yuklemeHatasi) return hataYaz(res, yuklemeHatasi);
      // Bağlantı koparsa iş bırakılır: sıradaysa çıkar, çalışıyorsa iş parçacığı durdurulur
      const iptal = new AbortController();
      res.on('close', () => { if (!res.writableEnded) iptal.abort(); });
      try {
        if (!req.file) throw new SablonHatasi('Şablon dosyası gönderilmedi.');
        const veriMetni = String((req.body && req.body.veri) || '');
        if (!veriMetni) throw new SablonHatasi('Rapor verisi okunamadı.');
        const { buffer, uyarilar, bilinmeyen, raporNo } = await sablonDoldurIscide(req.file.buffer, veriMetni, { sinyal: iptal.signal });
        if (iptal.signal.aborted) return;
        const { ascii, utf8 } = dosyaAdlari(raporNo);
        const basliklar = {
          'Content-Type': DOCX_MIME,
          'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`,
          'Cache-Control': 'no-store',
        };
        // Tanınmayan etiketler ve uyarılar arayüze başlıkla döner (gövde .docx'tir)
        if (uyarilar.length || bilinmeyen.length) {
          const baslik = uyariBasligi(uyarilar, bilinmeyen);
          if (baslik) basliklar['X-Sablon-Uyari'] = baslik;
        }
        res.set(basliklar);
        res.send(buffer);
      } catch (err) {
        if (iptal.signal.aborted || res.headersSent) return;   // istemci gitti; yanıtlanacak kimse yok
        hataYaz(res, err);
      }
    });
  });

  app.get('/api/ornek-sablon', sinirBilgi, async (req, res) => {
    try {
      const buf = await ornekSablon();
      res.set({
        'Content-Type': DOCX_MIME,
        'Content-Disposition': `attachment; filename="takbis-ornek-sablon.docx"; filename*=UTF-8''${encodeURIComponent('TAKBİS örnek rapor şablonu.docx')}`,
        'Cache-Control': 'public, max-age=3600',
      });
      res.send(buf);
    } catch (err) {
      hataYaz(res, err);
    }
  });

  app.get('/api/sablon-etiketleri', sinirBilgi, (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ gruplar: ETIKET_GRUPLARI });
  });
}
