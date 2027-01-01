// GEÇİCİ — yalnız test sitesi; canlıya alınmadan silinecek.
// Aday belediyelerin herkese açık e-İmar açılış sayfasına bir kez bakar: sunucumuzdan açılıyor mu,
// MOSKGIS mi, mahalle listesi okunuyor mu? Parsel sorgusu yapmaz, adresler sabittir.
import dns from 'node:dns';
import { Agent, fetch as ufetch } from 'undici';
import { parselListesiCoz } from '../imar-belediye.js';

const GENEL = new dns.promises.Resolver({ timeout: 3000, tries: 1 });
GENEL.setServers(['1.1.1.1', '8.8.8.8']);
const genelAg = new Agent({ connect: { lookup: (h, o, cb) => GENEL.resolve4(h).then((l) => (o.all ? cb(null, l.map((address) => ({ address, family: 4 }))) : cb(null, l[0], 4)), cb) } });

const ADAYLAR = {
  iznik: 'https://eimar.iznik.bel.tr:5465/', yenisehir: 'https://eimar.yenisehir.bel.tr/', inegol: 'https://eimar.inegol.bel.tr/',
  derince: 'https://eimar.derince.bel.tr/', kinik: 'https://eimar.kinik.bel.tr/', torbali: 'https://eimar.torbali.bel.tr/', ortaca: 'https://eimar.ortaca.bel.tr/',
  korfez: 'https://eimar.korfez.bel.tr/', soma: 'https://eimar.soma.bel.tr/', pamukova: 'https://eimar.pamukova.bel.tr/', sindirgi: 'https://eimar.sindirgi.bel.tr/',
  datca: 'https://eimar.datca.bel.tr/', odemis: 'https://eimar.odemis.bel.tr/',
  tkgm: 'https://cbsapi.tkgm.gov.tr/megsiswebapi.v3/api/idariYapi/ilListe', eplan: 'https://tucbs-public-api.csb.gov.tr/trk_cbsgm_eplanvector_wms?service=WMS&request=GetCapabilities',
};
const SONUC = new Map();

// İznik belgesi yalnız sunucumuzdan açılıyor: aramada çıkan ilk kayıtların belge yapısının özeti (kişi bilgisi yok)
async function belgeOzeti(ada, parsel) {
  const KOK = 'https://eimar.iznik.bel.tr:5465', o = { dispatcher: genelAg, redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (TAKBIS-Reader; +https://takbisci.com.tr)' } };
  const r = await ufetch(KOK + '/Home/ParselleriGetir', { ...o, signal: AbortSignal.timeout(12000), method: 'POST', headers: { ...o.headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `mahalleid=0&ada=${ada}&parsel=${parsel}` });
  const liste = parselListesiCoz(await r.text()), out = [];
  for (const x of liste.slice(0, 3)) {
    const b = await ufetch(`${KOK}/ImarBelgesi?id=${x.guid}`, { ...o, signal: AbortSignal.timeout(12000) }), m = (await b.text()).slice(0, 3e6);
    const i = m.search(/\bdetails\s*=/);
    out.push({ mahalle: x.mahalle, kod: b.status, bayt: m.length, details: i < 0 ? '' : m.slice(i, i + 700), degiskenler: [...m.matchAll(/(?:var|let|const)\s+(\w+)\s*=/g)].map((y) => y[1]).slice(0, 25), metin: m.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 900) });
  }
  return { adet: liste.length, mahalleler: liste.map((x) => x.mahalle), out };
}

export default function kur(app, { rateLimit }) {
  // Sayfanın kendi "Haritadan Sorgula" isteği, İznik Belediyesi binasının noktasıyla (sabit)
  app.get('/api/deneme/iznik-nokta', rateLimit({ windowMs: 5 * 60e3, max: 10, key: 'deneme-nokta' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const o = { dispatcher: genelAg, redirect: 'manual' };
    const KOK = 'https://eimar.iznik.bel.tr:5465', al = async (u) => { const r = await ufetch(u, { ...o, signal: AbortSignal.timeout(12000) }); return [r.status, await r.text()]; };
    const out = {};
    try {
      const [, ana] = await al(KOK + '/'), js = (/src="(\/js\/index\.js[^"]*)"/.exec(ana) || [])[1];
      const kod = js ? (await al(KOK + js))[1] : '';
      out.ipucu = [...(kod + ana).matchAll(/geoserver[^\n]{0,110}/gi)].slice(0, 6).map((m) => m[0]);
      const taban = (/(https?:\/\/geoserver[^"'`\s]*?)(?:\/wms|["'`])/i.exec(kod + ana) || [])[1] || '';
      out.taban = taban;
      if (taban) {
        const lon = 29.721219, lat = 40.429569, d = 0.0006;
        const u = `${taban}${/\/mosk$/.test(taban) ? '' : '/mosk'}/wms?REQUEST=GetFeatureInfo&SERVICE=WMS&VERSION=1.1.0&LAYERS=mosk:TapuParseller&QUERY_LAYERS=mosk:TapuParseller&STYLES=&SRS=EPSG:4326&BBOX=${lon - d},${lat - d},${lon + d},${lat + d}&WIDTH=101&HEIGHT=101&X=50&Y=50&INFO_FORMAT=application/json&FEATURE_COUNT=5`;
        const [k, m] = await al(u);
        out.gfi = [k, m.slice(0, 200)];
        let j = null;
        try { j = JSON.parse(m); } catch { /* JSON değil */ }
        const p = j && j.features && j.features[0] && j.features[0].properties;
        if (p) {
          out.ozellik = Object.fromEntries(Object.entries(p).slice(0, 14));
          const [bk, bm] = await al(`${KOK}/ImarBelgesi?id=${p.Guid}`), i = bm.search(/\bdetails\s*=/);
          out.belge = { kod: bk, bayt: bm.length, details: i < 0 ? bm.slice(0, 120) : bm.slice(i, i + 900) };
        }
      }
    } catch (e) { out.hata = e.name + ' ' + ((e.cause && e.cause.code) || e.message); }
    res.json(out);
  });
  app.get('/api/deneme/iznik', rateLimit({ windowMs: 5 * 60e3, max: 20, key: 'deneme-iznik' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const [ada, parsel] = [req.query.ada, req.query.parsel].map(String);
    if (!/^\d{1,6}$/.test(ada) || !/^\d{1,6}$/.test(parsel)) return res.status(400).json({});
    try { res.json(await belgeOzeti(ada, parsel)); } catch (e) { res.json({ hata: e.name + ' ' + ((e.cause && e.cause.code) || e.message) }); }
  });
  app.get('/api/deneme/mosk', rateLimit({ windowMs: 5 * 60e3, max: 40, key: 'deneme-mosk' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ad = String(req.query.b || ''), anahtar = ad + (req.query.g ? '|g' : '');
    if (!Object.hasOwn(ADAYLAR, ad)) return res.status(400).json({ adaylar: Object.keys(ADAYLAR) });
    if (SONUC.has(anahtar)) return res.json(SONUC.get(anahtar));
    const t = Date.now();
    let s;
    try {
      const r = await ufetch(ADAYLAR[ad], { dispatcher: req.query.g ? genelAg : undefined, headers: { 'User-Agent': 'Mozilla/5.0 (TAKBIS-Reader; +https://takbisci.com.tr)' }, redirect: 'manual', signal: AbortSignal.timeout(12000) });
      const m = (await r.text()).slice(0, 2e6);
      s = { ad, kod: r.status, yon: r.headers.get('location') || '', tur: r.headers.get('content-type'), bayt: m.length, mosk: /moskbilisim|MOSKGIS/i.test(m), bas: ad === 'tkgm' || ad === 'eplan' ? m.slice(0, 200) : '' };
    } catch (e) { s = { ad, hata: e.name + ' ' + ((e.cause && e.cause.code) || e.message) }; }
    s.ms = Date.now() - t;
    SONUC.set(anahtar, s);
    res.json(s);
  });
}
