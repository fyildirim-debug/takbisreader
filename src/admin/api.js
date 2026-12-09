/**
 * Yönetim paneli: /admin sayfaları ve /api/admin/* uçları.
 *
 *   GET  /admin                         oturum yoksa → 302 /admin/giris (sayfa: public/admin/index.html)
 *   GET  /admin/giris                   giriş sayfası (oturum varsa → 302 /admin)
 *   POST /api/admin/giris {sifre}       → 204 + tk_admin çerezi        POST /api/admin/cikis → 204
 *   GET  /api/admin/oturum              → { giris, arsiv: durum(), … }
 *   GET  /api/admin/ozet?gun=30         → { kpi, gunluk, bicimler, uyarilar, sonSorunlular }
 *   GET  /api/admin/belgeler?…          → { toplam, sayfa, boyut, kayitlar }
 *   GET  /api/admin/belgeler/:id        → { …dizin kaydı, dosyaAdi, sonuclar, motor }
 *   GET  /api/admin/belgeler/:id/pdf    → application/pdf (?indir=1 → ek olarak)
 *   POST /api/admin/belgeler/:id/yeniden-oku → { sonuclar, fark, ozet }
 *   DELETE /api/admin/belgeler/:id      → 204           POST /api/admin/arsiv/temizle { onay } → { silinen }
 *   GET  /api/admin/geri-bildirimler    GET /api/admin/trafik?gun=30    GET /api/admin/denetim
 *
 * Her yanıt: Cache-Control: no-store, nosniff, Referrer-Policy: no-referrer,
 * X-Frame-Options: SAMEORIGIN; HTML'de sıkı CSP. Değiştiren istekler X-Admin: 1
 * ister (CSRF). Belgeye her erişim (ayrıntı, PDF, yeniden okuma, silme) denetim
 * kaydına yazılır.
 *
 * DİKKAT: /admin yolları server.js'te statik dosya sunucusundan ÖNCE
 * bağlanmalıdır; aksi hâlde public/admin/index.html oturum denetimi olmadan sunulurdu.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import {
  arsiv as varsayilanArsiv, arsivSonuclari, KIMLIK_RE, ArsivHatasi, MOTOR_SURUMU, ISTEK_BASINA_COZME,
} from '../arsiv.js';
import { oturumYoneticisi, ADMIN_CSP, istemciIp } from './oturum.js';
import { denetimOlustur } from './denetim.js';
import { belgeFarki } from './fark.js';
// Yeniden okuma da /api/parse gibi ALT SÜREÇTE, süre ve bellek sınırıyla yapılır: arşiv okunamayan
// (saldırı amaçlı olabilecek) PDF'leri de saklar; ana süreçte okunursa sunucuyu kilitleyebilirdi.
import { belgeOkuIscide } from '../belge/isci.js';
import { sonucSatirlari, dosyaDurumu } from '../belge/coklu.js';
import { okumaDurumu, UYARI_ADLARI } from '../belge/okuma-durumu.js';
import { BICIMLER, BILINMIYOR } from '../belge/bicim.js';
import {
  okumaOzeti, trafikOzeti, geriBildirimListesi, geriBildirimleriBul, OKUMA_DURUMLARI,
} from '../stats.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_KAMU = path.join(__dirname, '..', '..', 'public', 'admin');
const GUN_MS = 86400000;

export const DURUM_ADLARI = Object.freeze({ tam: 'Tam', kismi: 'Kısmi', bos: 'Boş', taranmis: 'Taranmış', hata: 'Hata' });
export const BICIM_ADLARI = Object.freeze({
  ...Object.fromEntries(BICIMLER.map((b) => [b.id, b.ad])),
  [BILINMIYOR.id]: BILINMIYOR.ad,
  banka: 'Banka TAKBİS raporu (eski motor)',
  karisik: 'Karışık biçimli PDF',
});
const bicimAdi = (id) => BICIM_ADLARI[id] || id;
const uyariListesi = (kodlar = []) => kodlar.map((kod) => ({ kod, ad: UYARI_ADLARI[kod] || kod }));

const ARSIV_DURUM_KODU = { gecersiz: 400, yok: 404, kapali: 503, bozuk: 500 };

const tamSayi = (x, varsayilan, alt, ust) => {
  const n = Math.floor(Number(x));
  return Number.isFinite(n) ? Math.max(alt, Math.min(ust, n)) : varsayilan;
};
const metin = (x, azami = 200) => (typeof x === 'string' ? x.slice(0, azami) : undefined);

// Express 4 async işleyicideki reddi yakalamaz: hata yönlendiriciye iletilir
const sar = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** RFC 5987/6266: ASCII yedek ad + UTF-8 ad. Başlık enjeksiyonuna karşı denetim karakterleri atılır. */
export function icerikYerlesimi(tur, ad) {
  let temiz = String(ad || '').replace(/[\u0000-\u001f\u007f"\\]/g, '').replace(/[/]/g, '_').trim() || 'belge.pdf';
  if (!/\.pdf$/i.test(temiz)) temiz += '.pdf';
  const ascii = temiz.replace(/ı/g, 'i').replace(/İ/g, 'I').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_').replace(/[%;]/g, '_');
  const utf8 = encodeURIComponent(temiz).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${tur}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/**
 * @param {import('express').Express} app
 * @param {object} y  server.js yardımcıları ({ express, rateLimit }); testler arsiv/oturum/denetim/kamuDizini verebilir
 */
export function adminKur(app, {
  express,
  rateLimit,
  arsiv = varsayilanArsiv(),
  veriDizini = process.env.DATA_DIR || path.join(process.cwd(), 'data'),
  denetim = denetimOlustur({ veriDizini }),
  oturum = oturumYoneticisi({ denetle: denetim.kaydet }),
  kamuDizini = ADMIN_KAMU,
} = {}) {
  denetim.buda();
  setInterval(() => denetim.buda(), GUN_MS).unref();

  // --- Sayfalar -------------------------------------------------------------
  const sayfaGonder = (dosya, res) => {
    res.set('Content-Security-Policy', ADMIN_CSP);
    // root verilir: nokta dosyası denetimi yalnız göreli yola uygulanır (kurulum dizininde ".…" olabilir)
    res.sendFile(dosya, { root: kamuDizini, dotfiles: 'deny', headers: { 'Cache-Control': 'no-store' } }, (err) => {
      if (err && !res.headersSent) res.status(404).type('text/plain').send('Yönetim arayüzü bulunamadı.');
    });
  };
  app.use('/admin', oturum.basliklar);
  app.get(['/admin', '/admin/', '/admin/index', '/admin/index.html'], (req, res) => {
    if (!oturum.oturumVarMi(req)) return res.redirect(302, '/admin/giris');
    return sayfaGonder('index.html', res);
  });
  app.get(['/admin/giris', '/admin/giris.html'], (req, res) => {
    if (oturum.oturumVarMi(req)) return res.redirect(302, '/admin');
    return sayfaGonder('giris.html', res);
  });
  // Arayüzün CSS/JS dosyaları (veri içermez). HTML buradan ASLA sunulmaz: oturum denetimi atlanamasın.
  const statik = express.static(kamuDizini, {
    index: false, redirect: false, dotfiles: 'deny', extensions: false,
    setHeaders: (res) => res.set('Cache-Control', 'no-store'),
  });
  app.use('/admin', (req, res, next) => {
    let yol = req.path;
    try { yol = decodeURIComponent(yol); } catch { return next(); }
    if (/\.html?$/i.test(path.posix.normalize(yol))) return next();
    return statik(req, res, next);
  });
  app.use('/admin', (req, res) => res.status(404).type('text/plain').send('Bulunamadı.'));

  // --- API --------------------------------------------------------------------
  const api = express.Router();
  const limitAdmin = rateLimit({ windowMs: 5 * 60e3, max: 1200, key: 'admin' });
  const limitYenidenOku = rateLimit({ windowMs: 5 * 60e3, max: 30, key: 'admin-yeniden-oku' });
  const govde = express.json({ limit: '4kb' });
  const ip = (req) => istemciIp(req);
  const kimlik = (req) => {
    const id = req.params.id;
    if (typeof id !== 'string' || !KIMLIK_RE.test(id)) throw new ArsivHatasi('gecersiz', 'Geçersiz belge kimliği.');
    return id;
  };

  api.use(oturum.basliklar);
  api.use(oturum.yapilandirmaGerekli);
  api.use(oturum.csrf);
  api.use(limitAdmin);
  api.post('/giris', govde, sar(oturum.giris));
  api.post('/cikis', oturum.cikis);
  api.use(oturum.oturumGerekli);

  api.get('/oturum', (req, res) => {
    res.json({
      giris: true,
      arsiv: arsiv.durum(),
      oturum: oturum.oturumBilgisi(req),
      sifreKaynagi: oturum.kaynak,
      sozluk: { durumlar: DURUM_ADLARI, bicimler: BICIM_ADLARI, uyarilar: UYARI_ADLARI },
    });
  });

  api.get('/ozet', sar(async (req, res) => {
    res.json(await ozetKur(tamSayi(req.query.gun, 30, 1, 120)));
  }));

  api.get('/belgeler', sar(async (req, res) => {
    const q = req.query;
    const s = await arsiv.liste({
      durum: metin(q.durum), bicim: metin(q.bicim), kod: metin(q.kod), bas: metin(q.bas, 10), son: metin(q.son, 10),
      ara: metin(q.ara), sayfa: tamSayi(q.sayfa, 1, 1, 1e6), boyut: tamSayi(q.boyut, 50, 1, 50), sira: metin(q.sira, 10),
    });
    res.json({ ...s, kayitlar: s.kayitlar.map(kayitZenginlestir) });
  }));

  // Kimlik, aynı PDF'in sonraki bir yüklemesine verilmiş yükleme kimliği de olabilir (kullanıcı
  // bildiriminden gelen bağlantı): arşiv asıl kayda çözer, denetime asıl kimlik yazılır.
  api.get('/belgeler/:id', sar(async (req, res) => {
    const a = await arsiv.ayrinti(kimlik(req));
    denetim.kaydet({ olay: 'ayrinti', id: a.id, ip: ip(req) });
    res.json({ ...kayitZenginlestir(a), geriBildirimler: geriBildirimleriBul([a.id, ...(a.takma || [])]) });
  }));

  api.get('/belgeler/:id/pdf', sar(async (req, res) => {
    const istenen = kimlik(req);
    const { bayt, dosyaAdi, id = istenen } = await arsiv.pdf(istenen);
    const indir = req.query.indir === '1' || req.query.indir === 'true';
    denetim.kaydet({ olay: indir ? 'pdf-indir' : 'pdf-goruntule', id, ip: ip(req) });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(bayt.length),
      'Content-Disposition': icerikYerlesimi(indir ? 'attachment' : 'inline', dosyaAdi || `${id}.pdf`),
    });
    res.end(bayt);
  }));

  // Yeniden okuma CPU yoğundur (büyük PDF birkaç saniye): aynı anda tek okuma
  let okumaSirasi = Promise.resolve();
  api.post('/belgeler/:id/yeniden-oku', limitYenidenOku, sar(async (req, res) => {
    const id = kimlik(req);
    const eski = await arsiv.ayrinti(id);
    const { bayt } = await arsiv.pdf(id);
    const dosyaAdi = eski.dosyaAdi || `${id}.pdf`;
    const is = okumaSirasi.then(async () => {
      const t0 = performance.now();
      let okunan = null;
      let hata = null;
      try { okunan = await belgeOkuIscide(bayt); } catch (e) { hata = e; }
      return { okunan, hata, sureMs: Math.round(performance.now() - t0) };
    });
    okumaSirasi = is.catch(() => {});
    const { okunan, hata, sureMs } = await is;
    const satirlar = hata ? [] : sonucSatirlari(okunan, { dosyaAdi, dosyaSira: 0 });
    const durumlar = hata ? [okumaDurumu(null, hata)] : satirlar.map((r) => okumaDurumu(r, null));
    const sonuclar = arsivSonuclari({ dosyaAdi, satirlar, durumlar, hata });
    const f = belgeFarki(eski.sonuclar, sonuclar);
    denetim.kaydet({ olay: 'yeniden-oku', id: eski.id, ip: ip(req) });
    res.json({
      sonuclar,
      fark: f.fark,
      ozet: f.ozet,
      sayim: f.sayim,
      durum: { eski: eski.durum, yeni: dosyaDurumu(durumlar).durum },
      kayitSayisi: { eski: f.kayitEski, yeni: f.kayitYeni },
      motor: { eski: eski.motor, yeni: MOTOR_SURUMU },
      sureMs,
    });
  }));

  api.delete('/belgeler/:id', sar(async (req, res) => {
    const istenen = kimlik(req);
    const id = typeof arsiv.asilKimlik === 'function' ? arsiv.asilKimlik(istenen) : istenen;
    if (!(await arsiv.sil(istenen))) throw new ArsivHatasi('yok', 'Belge bulunamadı (silinmiş ya da saklama süresi dolmuş olabilir).');
    denetim.kaydet({ olay: 'sil', id, ip: ip(req) });
    res.status(204).end();
  }));

  api.post('/arsiv/temizle', govde, sar(async (req, res) => {
    const onay = typeof req.body?.onay === 'string' ? req.body.onay.normalize('NFC').trim() : '';
    if (onay !== 'TÜMÜNÜ SİL') {
      return res.status(400).json({ error: 'Onay metni hatalı: bütün arşivi silmek için TÜMÜNÜ SİL yazın.' });
    }
    const silinen = await arsiv.hepsiniSil();
    denetim.kaydet({ olay: 'hepsini-sil', ip: ip(req) });
    return res.json({ silinen });
  }));

  api.get('/geri-bildirimler', (req, res) => {
    const l = geriBildirimListesi({ sayfa: tamSayi(req.query.sayfa, 1, 1, 1e6), boyut: tamSayi(req.query.boyut, 50, 1, 100) });
    res.json({ ...l, kayitlar: l.kayitlar.map((k) => (k.arsivId ? { ...k, arsivVar: arsiv.varMi(k.arsivId) } : k)) });
  });

  api.get('/trafik', sar(async (req, res) => {
    const t = trafikOzeti({
      gun: tamSayi(req.query.gun, 30, 1, 365),
      zsayfa: tamSayi(req.query.zsayfa, 1, 1, 1e6),
      esayfa: tamSayi(req.query.esayfa, 1, 1, 1e6),
      boyut: tamSayi(req.query.boyut, 50, 1, 100),
    });
    // Erişim kaydında dosya adı yoktur, yalnız arşiv kimliği: adlar (yalnız bu panelde) şifreli
    // arşivden çözülür. Arşivden silinmiş belgenin adı artık hiçbir yerde yoktur.
    const butce = { kalan: ISTEK_BASINA_COZME };
    for (const k of t.erisim.kayitlar) {
      if (Array.isArray(k.arsiv) && k.arsiv.length && typeof arsiv.belgeAdlari === 'function') {
        k.belgeler = await arsiv.belgeAdlari(k.arsiv, butce);
      }
    }
    res.json(t);
  }));

  api.get('/denetim', (req, res) => {
    res.json(denetim.liste({
      sayfa: tamSayi(req.query.sayfa, 1, 1, 1e6), boyut: tamSayi(req.query.boyut, 50, 1, 100), olay: metin(req.query.olay, 20),
    }));
  });

  api.use((req, res) => res.status(404).json({ error: 'Bulunamadı.' }));
  // Yönetim API'sinin hataları JSON döner; yığın izi istemciye gitmez
  api.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof ArsivHatasi) return res.status(ARSIV_DURUM_KODU[err.kod] || 500).json({ error: err.message });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Gönderilen veri çok büyük.' });
    if (err?.status === 400 || err?.statusCode === 400 || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Geçersiz istek gövdesi.' });
    }
    console.error('Yönetim API hatası:', err?.code || err?.name || 'bilinmeyen');
    return res.status(500).json({ error: 'Sunucu hatası' });
  });
  app.use('/api/admin', api);

  // --- Yardımcılar ----------------------------------------------------------
  // Yükleme kimlikleri (takma) yalnız sunucuda çözümleme içindir; yanıta girmez
  function kayitZenginlestir({ takma, ...k }) { // eslint-disable-line no-unused-vars
    return { ...k, bicimAdi: bicimAdi(k.bicim), uyarilar: uyariListesi(k.uyariKodlari) };
  }

  async function ozetKur(gun) {
    const o = okumaOzeti(Math.max(gun, 30));
    const gunler = o.gunler; // eskiden yeniye, bugün dahil
    const pdfSay = (g) => OKUMA_DURUMLARI.reduce((a, d) => a + (Number(g?.[d]) || 0), 0);
    const topla = (dizi, f) => dizi.reduce((a, g) => a + f(g), 0);
    const son = (n) => gunler.slice(-n);
    const donem = son(gun);
    const donemPdf = topla(donem, pdfSay);
    const donemTam = topla(donem, (g) => Number(g.tam) || 0);
    let sureToplam = 0;
    let sureAdet = 0;
    const bicimSay = {};
    const uyariSay = {};
    for (const g of donem) {
      if (Number.isFinite(g.sureMs)) { sureToplam += g.sureMs; sureAdet += pdfSay(g); }
      for (const [b, n] of Object.entries(g.bicim || {})) bicimSay[b] = (bicimSay[b] || 0) + (Number(n) || 0);
      for (const [k, n] of Object.entries(g.uyari || {})) uyariSay[k] = (uyariSay[k] || 0) + (Number(n) || 0);
    }
    const gbGunluk = o.geriBildirim?.gunluk || {};
    const sorunlu = await arsiv.liste({ durum: 'kismi,bos,taranmis,hata', sayfa: 1, boyut: 10, sira: 'yeni' });
    const a = arsiv.durum();
    return {
      kpi: {
        bugun: pdfSay(son(1)[0]),
        hafta: topla(son(7), pdfSay),
        ay: topla(son(30), pdfSay),
        tamOrani: donemPdf ? donemTam / donemPdf : null,
        // Günlük süre dökümü olmayan eski günlerde tüm zamanların ortalaması
        ortSureMs: donemPdf ? (sureAdet ? Math.round(sureToplam / sureAdet) : (o.ortalamaMs || null)) : null,
        geriBildirim: donem.reduce((t, g) => t + (Number(gbGunluk[g.tarih]) || 0), 0),
        arsivAdet: a.adet,
        arsivBayt: a.toplamBayt,
        gun,
        donemPdf,
        sorunlu: donemPdf - donemTam,
        ocr: topla(donem, (g) => Number(g.ocr) || 0),
      },
      gunluk: donem.map((g) => ({
        tarih: g.tarih, pdf: pdfSay(g), tam: g.tam || 0, kismi: g.kismi || 0, bos: g.bos || 0,
        taranmis: g.taranmis || 0, hata: g.hata || 0, ocr: g.ocr || 0,
      })),
      bicimler: Object.entries(bicimSay).map(([bicim, adet]) => ({ bicim, ad: bicimAdi(bicim), adet }))
        .sort((x, y) => y.adet - x.adet || x.bicim.localeCompare(y.bicim)),
      uyarilar: Object.entries(uyariSay).map(([kod, adet]) => ({ kod, ad: UYARI_ADLARI[kod] || kod, adet }))
        .sort((x, y) => y.adet - x.adet || x.kod.localeCompare(y.kod)),
      sonSorunlular: sorunlu.kayitlar.map(kayitZenginlestir),
      arsiv: a,
      // Grafiklerdeki sayılar OKUMA sayısıdır (aynı PDF her yüklemede sayılır); çubuğa tıklayınca
      // açılan liste ise arşivde kalan TEKİL belgelerdir. Panel ikisini yan yana gösterir.
      arsivSayim: typeof arsiv.sayim === 'function' ? arsiv.sayim() : null,
    };
  }

  return { oturum, denetim, arsiv };
}
