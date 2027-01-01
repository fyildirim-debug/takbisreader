/**
 * Bağımsız bölüm adres kodu (NVİ UAVT) ve yer adı karşılaştırması.
 * Sonuçlar bellekte önbelleklenir; dış servise yalnızca koordinat gider.
 */

import crypto from 'crypto';

const UA = { 'User-Agent': 'TAKBIS-Reader/1.0 (+https://takbisci.com.tr)' };
const UA_NVI = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36' };

// ---- basit TTL önbelleği ----
const cache = new Map();
function cGet(k) {
  const e = cache.get(k);
  if (e && e.exp > Date.now()) return e.val;
  cache.delete(k);
  return undefined;
}
function cSet(k, val, ttlMs) {
  if (cache.size > 1000) cache.clear();
  cache.set(k, { val, exp: Date.now() + ttlMs });
}

// "KÜÇÜKKUMLA" ~ "Küçükkumla Köyü" ~ "Bağlarbaşı Mahallesi" eşleştirme.
// Resmî servisler ilçe/mahalle adlarında Türkçe harfleri tutarsız yazar: "Kizilay",
// "Altindağ", "Gölbaşi", "Polatli" (ı yerine i; ş/ğ/ç yerinde). TAKBİS ise
// "KIZILAY" der. tr-TR büyük harfte "Kizilay" → "KİZİLAY" olduğu için birebir
// karşılaştırma adında "ı" geçen her yerde "mahalle bulunamadı" veriyordu.
// Çözüm: iki tarafı da ASCII'ye katlayıp karşılaştırmak.
const TR_ASCII = { 'İ': 'I', 'I': 'I', 'Ş': 'S', 'Ğ': 'G', 'Ü': 'U', 'Ö': 'O', 'Ç': 'C', 'Â': 'A', 'Î': 'I', 'Û': 'U' };
export function norm(s) {
  return String(s || '')
    .toLocaleUpperCase('tr-TR')
    .replace(/\s+(MAHALLESİ|MAHALLESI|MAH\.?|KÖYÜ|KOYU|KÖY)$/u, '')
    .replace(/[İIŞĞÜÖÇÂÎÛ]/g, (c) => TR_ASCII[c])
    .replace(/[-_./]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// NVİ Adres Veri Tabanı (UAVT) — koordinattan bağımsız bölümleri çek
// Captcha YOK (numarataj uçu). NVİ oturum cookie'si + anti-forgery token
// gerektirir; CORS kapalı olduğundan sunucu tarafından yapılır, önbelleklenir.
// ÖNEMLİ: NVİ parametreleri ters bekler -> latitude=BOYLAM, longitude=ENLEM.
// ---------------------------------------------------------------------------
import { ProxyAgent, fetch as ufetch } from 'undici';

const NVI_BASE = 'https://adres.nvi.gov.tr';

// F5 WAF bot tespitine karşı gerçek tarayıcı başlıkları
const NVI_BROWSER = {
  'User-Agent': UA_NVI['User-Agent'],
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'sec-ch-ua': '"Chromium";v="126", "Google Chrome";v="126", "Not-A.Brand";v="99"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
};

// ---- Ücretsiz Türkiye proxy listesi (NVİ devlet IP engelini aşmak için) ----
let workingProxy = null; // son çalışan proxy (öncelikli denenir)

async function trProxyListFresh() {
  const srcs = [
    'https://api.proxyscrape.com/v2/?request=getproxies&protocol=http&timeout=10000&country=tr',
    'https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&country=tr&protocol=http&proxy_format=ipport&format=text',
    'https://proxylist.geonode.com/api/proxy-list?country=TR&protocols=http,https&limit=200&page=1&sort_by=lastChecked&sort_type=desc',
    'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/countries/TR/data.txt',
    'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt', // ülke filtresiz; doğrulama elerse kalanı TR
    'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt',
  ];
  const set = new Set();
  for (const s of srcs) {
    try {
      const r = await fetch(s, { headers: UA, signal: AbortSignal.timeout(10000) });
      const ct = r.headers.get('content-type') || '';
      if (ct.includes('json')) {
        const j = await r.json();
        for (const p of j.data || []) set.add(`${p.ip}:${p.port}`);
      } else {
        for (const line of (await r.text()).split(/\s+/)) {
          const m = line.replace(/^https?:\/\//, '').match(/^(\d+\.\d+\.\d+\.\d+:\d+)$/);
          if (m) set.add(m[1]);
        }
      }
    } catch { /* kaynak atlanır */ }
  }
  return [...set];
}

async function trProxyList() {
  const hit = cGet('trproxies');
  if (hit) return hit;
  const list = await trProxyListFresh();
  cSet('trproxies', list, 10 * 60e3);
  return list;
}

// ---- Arka plan proxy sağlık kontrolü: NVİ'ye erişebilen proxy havuzu ----
let goodProxies = [];       // NVİ auth'u geçen, doğrulanmış proxy'ler
let validating = false;

async function validateProxies() {
  if (validating) return;
  validating = true;
  try {
    const list = await trProxyListFresh();
    // önce mevcut iyi proxy'ler tekrar test edilsin, sonra yeniler
    const adaylar = [...new Set([...goodProxies, ...list])].slice(0, 40);
    const sonuc = await Promise.allSettled(
      adaylar.map(async (p) => {
        await nviAuthVia(agentFor(p)); // auth geçerse proxy NVİ'ye erişebiliyor
        return p;
      }),
    );
    const ok = sonuc.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (ok.length) goodProxies = ok.slice(0, 12);
  } catch { /* yoksay */ } finally {
    validating = false;
  }
}

// Proxy havuzu tazeleme — TEMBEL başlar, boşta durunca kendini kapatır.
//
// Eskiden bu görev modül yüklenir yüklenmez başlıyor ve 3 dakikada bir, hiç
// UAVT sorgusu yapılmasa bile 6 proxy listesi indirip 40 adaya NVİ auth
// deneniyordu (günde ~19.000 istek). Artık:
//   - ilk UAVT sorgusunda başlar,
//   - son UAVT sorgusundan 30 dk sonra kendini durdurur,
//   - bir sonraki sorguda yeniden başlar.
// Davranış aynı (sorgu anında havuz hazırdır), boştaki maliyet sıfırdır.
const PROXY_TAZELEME_MS = 3 * 60e3;
const PROXY_BOSTA_MS = 30 * 60e3;
let proxyTimer = null;
let sonUavtAt = 0;

function proxyDaemonBaslat() {
  if (process.env.NVI_PROXY) return; // paralı proxy varsa serbest havuza gerek yok
  sonUavtAt = Date.now();
  if (proxyTimer) return;
  validateProxies();
  proxyTimer = setInterval(() => {
    if (Date.now() - sonUavtAt > PROXY_BOSTA_MS) {
      clearInterval(proxyTimer);
      proxyTimer = null;
      return;
    }
    validateProxies();
  }, PROXY_TAZELEME_MS);
  proxyTimer.unref?.();
}

// NVİ oturumu (cookie + anti-forgery token) — verilen yol (proxy/doğrudan) üzerinden
async function nviAuthVia(dispatcher) {
  const base = dispatcher ? { dispatcher } : {};
  const pg = await ufetch(`${NVI_BASE}/VatandasIslemleri/AdresSorgu`, {
    ...base,
    headers: { ...NVI_BROWSER, 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none' },
    signal: AbortSignal.timeout(11000),
  });
  const cookie = (pg.headers.getSetCookie ? pg.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
  const token = ((await pg.text()).match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/) || [])[1] || '';
  if (!cookie || !token) throw new Error('oturum/token alınamadı');
  return { cookie, token };
}

// Tek koordinat için numarataj (bağımsız bölüm listesi) — NVİ parametreleri TERS
async function nviNumarataj(dispatcher, cookie, token, lat, lon) {
  const base = dispatcher ? { dispatcher } : {};
  const r = await ufetch(`${NVI_BASE}/Harita/NumaratajListesiByGeometry`, {
    ...base,
    method: 'POST',
    headers: {
      ...NVI_BROWSER,
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      __RequestVerificationToken: token,
      Cookie: cookie,
      Origin: NVI_BASE,
      Referer: `${NVI_BASE}/VatandasIslemleri/AdresSorgu`,
    },
    body: `latitude=${lon}&longitude=${lat}`,
    signal: AbortSignal.timeout(11000),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  if (!(r.headers.get('content-type') || '').includes('json')) throw new Error('engellendi');
  const j = await r.json();
  if (j && j.success === false) throw new Error(j.message || 'NVİ hata');
  return j;
}

// Bir yolu (proxy/doğrudan) tek noktayla dene: çalışırsa oturumu+sonucu döndür
async function routeTry(proxy, lat, lon) {
  const dispatcher = agentFor(proxy);
  const { cookie, token } = await nviAuthVia(dispatcher);
  const j = await nviNumarataj(dispatcher, cookie, token, lat, lon);
  return { proxy, dispatcher, cookie, token, j };
}

function parseBB(j) {
  const liste = [];
  for (const b of Array.isArray(j) ? j : []) {
    for (const x of b.bagimsizBolumler || []) {
      const a = x.acikAdresModel || {};
      liste.push({
        uavt: String(x.adresNo || a.adresNo || ''),
        kat: x.katNo || '',
        icKapi: x.icKapiNo || '',
        disKapi: String(x.disKapiNo || a.disKapiNo1 || ''),
        kullanim: x.yapiKullanimAmacFormatted || '',
        site: x.siteAdi || '',
        blok: x.blokAdi || '',
        adres: (a.acikAdresAciklama || '').replace(/\s+/g, ' ').trim(),
      });
    }
  }
  return liste;
}

// ProxyAgent önbelleği — LRU + gecikmeli kapatma.
// Serbest proxy listeleri sürekli döndüğü için her yeni IP:port bir ProxyAgent
// yaratıyordu ve hiçbiri kapatılmadığından soket/bellek sınırsız büyüyordu.
// Artık en fazla AGENT_TAVAN ajan tutulur; tahliye edilen ajan HEMEN değil,
// uçuştaki istekler (en fazla 11 sn zaman aşımı) bitsin diye 60 sn sonra
// kapatılır — böylece devam eden bir sorgu asla yarıda kesilmez.
const AGENT_TAVAN = 60;
const agentCache = new Map();

function agentKorumali(proxy) {
  // Aktif kullanımdaki yollar asla tahliye edilmez
  return proxy === workingProxy || goodProxies.includes(proxy);
}
function agentFor(proxy) {
  if (!proxy) return null;
  const mevcut = agentCache.get(proxy);
  if (mevcut) {
    agentCache.delete(proxy); // LRU: en son kullanılanı sona taşı
    agentCache.set(proxy, mevcut);
    return mevcut;
  }
  const ajan = new ProxyAgent('http://' + proxy);
  agentCache.set(proxy, ajan);
  if (agentCache.size > AGENT_TAVAN) {
    for (const [k, v] of agentCache) {
      if (agentCache.size <= AGENT_TAVAN) break;
      if (k === proxy || agentKorumali(k)) continue;
      agentCache.delete(k);
      setTimeout(() => { try { v.close?.(); } catch { /* yoksay */ } }, 60e3).unref?.();
    }
  }
  return ajan;
}

// points: [[lat,lon], ...] — ilk nokta parsel merkezi; çok bloklu parsellerde
// farklı noktalar farklı blokları (A/B/C/D) yakalar.
export async function uavtSorgu(points, force = false) {
  if (!Array.isArray(points) || !points.length) throw new Error('Koordinat yok');
  // Serbest proxy havuzunu (varsa) bu andan itibaren canlı tut
  proxyDaemonBaslat();
  const [lat0, lon0] = points[0];
  // Önbellek anahtarı TÜM noktalardan türetilir. Eskiden yalnızca ilk nokta ve
  // nokta SAYISI kullanılıyordu; aynı merkezden farklı ızgara üreten iki sorgu
  // (ör. geometri güncellenince) birbirinin sonucunu döndürebiliyordu.
  const imza = crypto.createHash('sha1')
    .update(points.map((p) => `${(+p[0]).toFixed(6)},${(+p[1]).toFixed(6)}`).join(';'))
    .digest('hex').slice(0, 16);
  const key = `u|${(+lat0).toFixed(6)}|${(+lon0).toFixed(6)}|${points.length}|${imza}`;
  if (force) {
    // "Tekrar sorgula": önbelleği, proxy listesini ve çalışan proxy'yi sıfırla → sıfırdan dene
    cache.delete(key);
    cache.delete('trproxies');
    workingProxy = null;
  } else {
    const hit = cGet(key);
    if (hit) return hit;
  }

  // Paralı proxy (NVI_PROXY): auth+userinfo dahil "user:pass@host:port" biçimi
  const PAID = process.env.NVI_PROXY ? process.env.NVI_PROXY.replace(/^https?:\/\//, '') : null;

  // 1) Çalışan yolu bul.
  let candidates = [];
  if (PAID) {
    // Paralı proxy önce (oynaklığa karşı 3 şans), sonra doğrudan yedek
    candidates = [PAID, PAID, PAID, null];
  } else {
    const ekle = (p) => { if (!candidates.includes(p)) candidates.push(p); };
    for (const p of goodProxies) ekle(p);   // doğrulanmış havuz
    if (workingProxy) ekle(workingProxy);
    ekle(null);                              // doğrudan
    for (const p of await trProxyList()) ekle(p);
    candidates = candidates.slice(0, 20);
  }

  let route;
  try {
    route = await Promise.any(candidates.map((p) => routeTry(p, lat0, lon0)));
  } catch {
    if (!PAID) validateProxies(); // serbest havuzu arka planda tazele
    throw new Error('NVİ tüm yollardan engellendi/erişilemedi — birkaç saniye sonra "Tekrar sorgula" deyin');
  }
  workingProxy = route.proxy; // çalışan yolu hatırla

  // 2) Diğer noktaları birden çok yola (proxy) DAĞITARAK sorgula. Tek flaky
  //    proxy'ye 28 paralel istek atmak çoğunu düşürüyordu; bu yüzden ek
  //    doğrulanmış proxy'lerden de oturum açıp yükü bölüyoruz ve eşzamanlılığı
  //    sınırlıyoruz. Başarısız noktalar tekrar denenir.
  const workers = [route];
  const withT = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  // Doğrudan erişim çalışıyorsa (route.proxy === null) ek yola GEREK YOK.
  // Proxy üzerinden gidiyorsak yükü bölmek için ek oturumlar/işçiler aç:
  //  - Paralı proxy: aynı proxy üzerinden 3 ek bağımsız oturum (rotating exit)
  //  - Serbest proxy: doğrulanmış havuzdan farklı proxy'ler
  if (route.proxy) {
    const ekUcler = PAID
      ? [PAID, PAID, PAID]
      : goodProxies.filter((p) => p && p !== route.proxy).slice(0, 4);
    const ekRoutes = await Promise.allSettled(
      ekUcler.map(async (p) => {
        const { cookie, token } = await withT(nviAuthVia(agentFor(p)), 8000);
        return { proxy: p, dispatcher: agentFor(p), cookie, token };
      }),
    );
    for (const r of ekRoutes) if (r.status === 'fulfilled') workers.push(r.value);
  }

  const tumJson = [route.j];
  const kalan = points.slice(1);
  if (kalan.length) {
    let idx = 0;
    // Doğrudan erişimde yüksek paralellik; proxy üzerinden sınırlı (proxy'yi boğma)
    const C = route.proxy ? Math.min(8, Math.max(4, workers.length * 2)) : 12;
    async function slot() {
      while (idx < kalan.length) {
        const i = idx++;
        const [la, lo] = kalan[i];
        let ok = false;
        for (let deneme = 0; deneme < 2 && !ok; deneme++) {
          const w = workers[(i + deneme) % workers.length];
          try {
            tumJson.push(await nviNumarataj(w.dispatcher, w.cookie, w.token, la, lo));
            ok = true;
          } catch { /* sonraki worker ile tekrar */ }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(C, kalan.length) }, slot));
  }

  // 3) Birleştir + UAVT'ye göre tekilleştir
  const seen = new Set();
  const liste = [];
  for (const j of tumJson) {
    for (const bb of parseBB(j)) {
      if (!bb.uavt || seen.has(bb.uavt)) continue;
      seen.add(bb.uavt);
      liste.push(bb);
    }
  }
  // Blok, sonra kat, sonra iç kapıya göre sırala
  liste.sort((a, b) =>
    String(a.blok).localeCompare(String(b.blok), 'tr') ||
    (parseInt(a.kat) || 0) - (parseInt(b.kat) || 0) ||
    String(a.icKapi).localeCompare(String(b.icKapi), 'tr', { numeric: true }));
  cSet(key, liste, 6 * 3600e3);
  return liste;
}
