/**
 * Belediye e-İmar istemcisi — MOSKGIS e-İmar yazılımını kullanan belediyeler.
 *
 * Kullanıcı düğmeye bastığında TEK parsel için, belediyenin herkese açık e-İmar sayfasındaki
 * ada/parsel sorgusunu yapar ve "İmar Durum Belgesi" sayfasındaki veriyi İmar Durumu formuna uygun
 * alanlara çevirir. İstek sunucudan gider, çünkü belediye sayfası başka sitelere okuma izni (CORS)
 * vermiyor.
 *
 * Sınırlar (bilinçli):
 *  - Yalnız girişsiz ve güvenlik kodsuz sayfalar. Sayfa bunlardan birini isterse sorgu durur; aşılmaz.
 *  - Kullanım koşulu üçüncü taraf kullanımını yasaklayan sistemler (ör. Netcad "/imardurumu/") eklenmez.
 *  - Giden veri yalnız mahalle, ada ve parseldir; kişi bilgisi gitmez.
 *  - Yanıt diske yazılmaz ve loglanmaz; aynı parsel için belediyeye yeniden gitmemek üzere 10 dakika
 *    bellekte kalır.
 *  - Adresler sabittir: istekten gelen hiçbir değer hangi sunucuya gidileceğini belirlemez.
 */
import { norm } from './konum.js';

// 'İL/İLÇE' (ASCII'ye katlanmış). Bir belediye ancak gerçek bir parselle denenip doğrulandıktan sonra eklenir.
export const BELEDIYELER = {
  'BURSA/INEGOL': { ad: 'İnegöl Belediyesi', kok: 'https://eimar.inegol.bel.tr' },   // 2027-01-01'de denendi
};

const ZAMAN_ASIMI = 12000;
const AZAMI_BAYT = 4 * 1024 * 1024;      // gerçek belge ~320 KB; bozuk ya da sonsuz yanıt belleği doldurmasın
const SAYFA_OMRU = 24 * 3600e3;          // mahalle listesi
const SONUC_OMRU = 10 * 60e3;
const BASLIKLAR = { 'User-Agent': 'Mozilla/5.0 (TAKBIS-Reader; +https://takbisci.com.tr)' };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hata = (durum, ileti) => Object.assign(new Error(ileti), { durum });

export function belediyeBul(il, ilce) {
  const k = `${norm(il)}/${norm(ilce)}`;
  return Object.hasOwn(BELEDIYELER, k) ? BELEDIYELER[k] : null;
}

const HTML_ADLARI = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlCoz(s) {
  return String(s || '').replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (tum, onalti, on, ad) => {
    if (ad) return HTML_ADLARI[ad.toLowerCase()] ?? tum;
    const kod = onalti ? parseInt(onalti, 16) : Number(on);
    return kod > 0 && kod <= 0x10FFFF ? String.fromCodePoint(kod) : '';
  });
}
const duzMetin = (html) => htmlCoz(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// Tapu mahallesi listesi (#mahalleid); adres sekmesindeki ikinci liste okunmaz
export function mahalleListesiCoz(html) {
  const m = /<select\b[^>]*\bid="mahalleid"[^>]*>([\s\S]*?)<\/select>/i.exec(String(html || ''));
  if (!m) return [];
  return [...m[1].matchAll(/<option\b[^>]*\bvalue="(\d{1,12})"[^>]*>([^<]*)/gi)]
    .map(([, id, ad]) => ({ id, ad: htmlCoz(ad).replace(/\s+/g, ' ').trim() }));
}

// Aynı adı taşıyan birden çok mahalle olabilir (İnegöl'de iki "Hamidiye" var): hepsi aday döner.
// Boşluksuz karşılaştırma: TAKBİS "AŞAĞIBALLIK", belediye "AŞAĞI BALLIK" yazabiliyor.
export function mahalleSec(liste, mahalle) {
  const anahtar = (s) => norm(s).replace(/\s+/g, '');
  const aranan = anahtar(mahalle);
  return aranan ? liste.filter((x) => anahtar(x.ad) === aranan).map((x) => x.id) : [];
}

// "var ad = [...]" / "{...}" bloğunu ayraçları sayarak alır: değerlerin içinde "]" ve tırnak geçebiliyor
function jsonBlogu(html, ad) {
  const m = new RegExp(`\\b(?:var|let|const)\\s+${ad}\\s*=\\s*(?=[\\[{])`).exec(html);
  if (!m) return undefined;
  const bas = m.index + m[0].length;
  let derinlik = 0, metinde = false;
  for (let i = bas; i < html.length; i++) {
    const c = html[i];
    if (metinde) { if (c === '\\') i++; else if (c === '"') metinde = false; continue; }
    if (c === '"') metinde = true;
    else if (c === '[' || c === '{') derinlik++;
    else if ((c === ']' || c === '}') && --derinlik === 0) {
      try { return JSON.parse(html.slice(bas, i + 1)); } catch { return undefined; }
    }
  }
  return undefined;
}

// "0", "-" ve "***" belediye sayfasında "belirtilmemiş" demektir; değer diye yazılmaz
function deger(x) {
  const s = duzMetin(x == null ? '' : x);
  return !s || /^(?:-+|\*+|0+(?:[.,]0+)?)$/.test(s) ? '' : s.replace(/^(\d+)\.(\d+)$/, '$1,$2').slice(0, 120);
}
function tarihCoz(s) {
  const [tarih = '', karar = ''] = duzMetin(s).split('|').map((x) => x.trim());
  const a = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(tarih), b = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(tarih);
  const iki = (x) => x.padStart(2, '0');
  return {
    onayTarihi: a ? `${iki(a[3])}-${iki(a[2])}-${a[1]}` : b ? `${iki(b[1])}-${iki(b[2])}-${b[3]}` : '',
    karar: deger(karar),
  };
}
function etiketDegeri(html, etiket) {
  const m = new RegExp(`class="grid-label[^"]*"[^>]*>\\s*${etiket}\\s*</div>\\s*<div\\b[^>]*>([\\s\\S]*?)</div>`, 'i').exec(html);
  return m ? duzMetin(m[1]) : '';
}

// Belediyeye göre yalnız dosya adı ("X.pdf") ya da tam yol ("/Uploads/Planlar/X.pdf") gelir
function planNotuAdresi(dosya, kok) {
  const yol = dosya.startsWith('/') ? dosya.split('/').slice(1) : ['Uploads', 'PlanNotlar', dosya];
  const gecerli = yol[0] === 'Uploads' && yol.every((x) => /^[^\\/:*?"<>|]+$/.test(x) && !/^\.+$/.test(x) && !x.startsWith('..')) && /\.pdf$/i.test(yol.at(-1));
  return gecerli ? `${kok}/${yol.map(encodeURIComponent).join('/')}` : '';
}

/** "İmar Durum Belgesi" sayfasını çözer. kok: belediye adresi (plan notu bağlantısı için). */
export function belgeCoz(html, kok) {
  const metin = String(html || '');
  const ham = jsonBlogu(metin, 'details');
  if (!Array.isArray(ham)) throw hata(503, 'İmar belgesi okunamadı (sayfa biçimi değişmiş ya da bakımda olabilir)');
  const kayitlar = ham.filter((d) => d && typeof d === 'object');
  const ilk = kayitlar[0] || {};
  const dosya = String(ilk.PlanSinirDosyaYolu || '').trim();
  const geometri = jsonBlogu(metin, 'parselGeojson');
  const uyarilar = [...metin.matchAll(/<strong class="text-danger">([\s\S]*?)<\/strong>/gi)]
    .map(([, x]) => duzMetin(x).replace(/^\*+\s*/, '')).filter(Boolean);
  return {
    plan: { ad: duzMetin(ilk.PlanSinirAd).slice(0, 300), olcek: deger(ilk.Olcek), ...tarihCoz(ilk.TasdikTarihi) },
    parcalar: kayitlar.slice(0, 12).map((d) => ({
      ad: duzMetin(d.TamAd || d.FonksiyonAdi).slice(0, 200),
      oran: Number.isFinite(d.KesisimOraniYuzde) ? Math.round(d.KesisimOraniYuzde * 100) / 10000 : null,
      alan: Number.isFinite(d.KesisimAlani) ? Math.round(d.KesisimAlani * 100) / 100 : null,
      taks: deger(d.Taks), kaks: deger(d.Kaks), katAdedi: deger(d.KatAdedi), hmax: deger(d.Yukseklik), yapiNizami: deger(d.InsaatNizam),
      onBahce: deger(d.OnBahce), yanBahce: deger(d.YanBahce), arkaBahce: deger(d.ArkaBahce),
    })),
    uyarilar: [...new Set(uyarilar)].slice(0, 10),
    afetDurumu: deger(etiketDegeri(metin, 'Afet Durumu')),
    parsel: {
      adaParsel: etiketDegeri(metin, 'Ada/Parsel').replace(/\s+/g, ''), mahalle: etiketDegeri(metin, 'Tapu Mh\\.'),
      alan: etiketDegeri(metin, 'Alan').replace(/\s*m²?$/i, ''), pafta: etiketDegeri(metin, 'Pafta'),
    },
    geometri: geometri && /^(Multi)?Polygon$/.test(geometri.type) ? geometri : null,
    planNotuUrl: planNotuAdresi(dosya, kok),
  };
}

// Yanıtı boyut sınırıyla okur (content-length'e güvenmez)
async function metinOku(r) {
  const okuyucu = r.body ? r.body.getReader() : null;
  if (!okuyucu) return '';
  const parcalar = [];
  let toplam = 0;
  for (;;) {
    const { done, value } = await okuyucu.read();
    if (done) break;
    toplam += value.length;
    if (toplam > AZAMI_BAYT) { okuyucu.cancel().catch(() => {}); throw hata(503, 'yanıt beklenenden büyük'); }   // kapanması beklenmez
    parcalar.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(parcalar));
}

const ENGEL = /type="password"|g-recaptcha"[^>]*data-sitekey|recaptcha\/(?:api|enterprise)|hcaptcha\.com|challenges\.cloudflare\.com/i;

async function iste(b, yol, secenek, getir) {
  let r;
  try {
    r = await getir(b.kok + yol, { ...secenek, headers: { ...BASLIKLAR, ...(secenek && secenek.headers) }, redirect: 'manual', signal: AbortSignal.timeout(ZAMAN_ASIMI) });
    if (r.status !== 200) throw hata(503, `HTTP ${r.status}`);
    const metin = await metinOku(r);
    if (ENGEL.test(metin)) throw hata(503, 'sayfa giriş ya da güvenlik kodu istiyor');
    return metin;
  } catch (e) {
    const neden = e.durum ? e.message : /Timeout|Abort/.test(e.name) ? `${ZAMAN_ASIMI / 1000} saniyede yanıt gelmedi` : 'bağlantı kurulamadı';
    throw hata(503, `${b.ad} e-İmar sayfası okunamadı: ${neden}`);
  }
}

const ONBELLEK = new Map();
function oku(onbellek, k) {
  const e = onbellek.get(k);
  if (e && e.son > Date.now()) return e.deger;
  onbellek.delete(k);
  return undefined;
}
function yaz(onbellek, k, v, omur) {
  if (onbellek.size > 300) onbellek.clear();
  onbellek.set(k, { deger: v, son: Date.now() + omur });
  return v;
}

/**
 * Tek parselin imar durumu. Hata nesnesinin `durum` alanı HTTP kodudur:
 * 400 geçersiz girdi, 404 bulunamadı, 409 belirsiz mahalle, 422 desteklenmeyen belediye, 503 belediye yanıt vermedi.
 */
export async function imarSorgula({ il, ilce, mahalle, ada, parsel }, { getir = fetch, onbellek = ONBELLEK } = {}) {
  const a = String(ada ?? '').trim(), p = String(parsel ?? '').trim(), m = String(mahalle ?? '').trim();
  if (!/^\d{1,7}$/.test(a) || !/^\d{1,7}$/.test(p)) throw hata(400, 'Ada ve parsel yalnız rakamlardan oluşmalı.');
  if (!m || m.length > 120) throw hata(400, 'Mahalle adı gerekli.');
  const b = belediyeBul(il, ilce);
  if (!b) throw hata(422, 'Bu belediye için otomatik imar sorgusu yok.');

  const anahtar = `${b.kok}|${norm(m).replace(/\s+/g, '')}|${a}/${p}`;
  const hazir = oku(onbellek, anahtar);
  if (hazir) return hazir;

  let liste = oku(onbellek, b.kok);
  if (!liste) {
    liste = mahalleListesiCoz(await iste(b, '/', {}, getir));
    if (!liste.length) throw hata(503, `${b.ad} e-İmar sayfasında mahalle listesi okunamadı (sayfa değişmiş ya da bakımda olabilir).`);
    yaz(onbellek, b.kok, liste, SAYFA_OMRU);
  }
  const adaylar = mahalleSec(liste, m);
  if (!adaylar.length) throw hata(404, `${b.ad} listesinde “${m}” mahallesi bulunamadı; imar durumunu belediyenin sayfasından sorgulayın.`);

  const guidler = new Set();
  for (const id of adaylar) {
    const y = await iste(b, '/Home/ParselleriGetir', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ mahalleid: id, ada: a, parsel: p }).toString(),
    }, getir);
    let j = null;
    try { j = JSON.parse(y); } catch { /* bulunamayınca HTML parçası döner */ }
    if (j && j.tekSonuc && GUID.test(j.guid)) guidler.add(j.guid);
  }
  if (!guidler.size) throw hata(404, `${b.ad} e-İmar kayıtlarında ${m} mahallesi ${a}/${p} bulunamadı.`);
  if (guidler.size > 1) throw hata(409, `${a}/${p} birden çok “${m}” mahallesinde var; imar durumunu belediyenin sayfasından sorgulayın.`);

  const [guid] = guidler;
  const yol = `/ImarBelgesi?id=${guid}`;
  const belge = belgeCoz(await iste(b, yol, {}, getir), b.kok);
  if (belge.parsel.adaParsel !== `${a}/${p}`) throw hata(503, `${b.ad} e-İmar sayfası başka bir parselin belgesini döndürdü; veri kullanılmadı.`);
  return yaz(onbellek, anahtar, { belediye: b.ad, belgeUrl: b.kok + yol, ...belge }, SONUC_OMRU);
}
