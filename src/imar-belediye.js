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
 *  - Giden veri yalnız ada ve parseldir; kişi bilgisi gitmez. Belediye aynı ada/parselin bulunduğu
 *    mahalleleri listeler, doğru mahalle burada seçilir.
 *  - Yanıt diske yazılmaz ve loglanmaz; aynı parsel için belediyeye yeniden gitmemek üzere 10 dakika
 *    bellekte kalır.
 *  - Adresler sabittir: istekten gelen hiçbir değer hangi sunucuya gidileceğini belirlemez.
 */
import dns from 'node:dns';
import { Agent, fetch as agFetch } from 'undici';
import { norm } from './konum.js';

// 'İL/İLÇE' (ASCII'ye katlanmış). Bir belediye ancak gerçek bir kamu binası ya da merkez parseliyle
// denenip doğrulandıktan sonra eklenir (hepsi 2027-01-01'de denendi).
export const BELEDIYELER = {
  'BURSA/INEGOL': { ad: 'İnegöl Belediyesi', kok: 'https://eimar.inegol.bel.tr' },
  'BURSA/IZNIK': { ad: 'İznik Belediyesi', kok: 'https://eimar.iznik.bel.tr:5465' },
  'ISTANBUL/ESENYURT': { ad: 'Esenyurt Belediyesi', kok: 'https://e-imar.esenyurt.bel.tr' },
  'IZMIR/KINIK': { ad: 'Kınık Belediyesi', kok: 'https://eimar.kinik.bel.tr' },
  'KOCAELI/DERINCE': { ad: 'Derince Belediyesi', kok: 'https://eimar.derince.bel.tr' },
};

const ZAMAN_ASIMI = 12000;
const AZAMI_BAYT = 4 * 1024 * 1024;      // gerçek belge ~320 KB; bozuk ya da sonsuz yanıt belleği doldurmasın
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

// Ada/parsel arama sonucu: her kayıtta idari ve tapu mahallesi, ada/parsel ve belge numarası (GUID).
// Tapu mahallesi bazı kayıtlarda boş (İznik); o zaman idari mahalle adı kullanılır.
export function parselListesiCoz(html) {
  const metin = htmlCoz(html);
  // Her kayıt kendi parçasında aranır: belge düğmesi olmayan kayıt sonrakinin belgesini almasın, uzun liste oyalamasın
  return metin.split(/(?=>\s*Mahalle:\s*<\/span>)/).slice(1, 400).flatMap((parca) => [...parca.slice(0, 20000).matchAll(/>\s*Mahalle:\s*<\/span>([^<]*)<[\s\S]*?Tapu Mahalle:\s*<\/span>([^<]*)<[\s\S]*?Ada\/Parsel:\s*<\/span>([^<]*)<[\s\S]*?ParselBelgeGetir\('([^']+)'\)/g)])
    .map(([, idari, tapu, adaParsel, guid]) => ({ mahalle: duzMetin(tapu) || duzMetin(idari), adaParsel: adaParsel.replace(/\s+/g, ''), guid }))
    .filter((x) => GUID.test(x.guid));
}

// Boşluksuz karşılaştırma: TAKBİS "AŞAĞIBALLIK", belediye "AŞAĞI BALLIK" yazabiliyor
const mahalleAnahtari = (s) => norm(s).replace(/\s+/g, '');
export function mahalleAyni(a, b) {
  const k = mahalleAnahtari(a);
  return !!k && k === mahalleAnahtari(b);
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

// "0", "-", "***" ve "Belirtilmemiş" değer değildir; form alanı boş kalır
function deger(x) {
  const s = duzMetin(x == null ? '' : x);
  return !s || /^(?:-+|\*+|0+(?:[.,]0+)?|belirtilmemi[şs])$/i.test(s) ? '' : s.replace(/^(\d+)\.(\d+)$/, '$1,$2').slice(0, 120);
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
// "651,24" · "4.181,00" · "11,500.82": son ayraç ondalıktır; tek ayraçtan sonra üç hane varsa binliktir
function alanSayisi(s) {
  const m = /\d[\d.,]*/.exec(s);
  if (!m) return null;
  const x = m[0].replace(/[.,]+$/, ''), i = Math.max(x.lastIndexOf('.'), x.lastIndexOf(','));
  const ondalik = i >= 0 && !(x.length - i - 1 === 3 && !/[.,]/.test(x.slice(0, i)));
  const n = Number(ondalik ? `${x.slice(0, i).replace(/[.,]/g, '')}.${x.slice(i + 1)}` : x.replace(/[.,]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
function etiketDegeri(html, etiket) {
  const m = new RegExp(`class="grid-label[^"]*"[^>]*>\\s*${etiket}\\s*</div>\\s*<div\\b[^>]*>([\\s\\S]*?)</div>`, 'i').exec(html);
  return m ? duzMetin(m[1]) : '';
}

// Belediyeye göre dosya adı ("X.pdf"), uzantısız ad ("X") ya da tam yol ("/Uploads/Planlar/X.pdf") gelir
function planNotuAdresi(dosya, kok) {
  if (!dosya) return '';
  const yol = dosya.startsWith('/') ? dosya.split('/').slice(1) : ['Uploads', 'PlanNotlar', /\.[a-z0-9]{2,5}$/i.test(dosya) ? dosya : `${dosya}.pdf`];
  const gecerli = yol[0] === 'Uploads' && yol.every((x) => /^[^\\/:*?"<>|]+$/.test(x) && !/^\.+$/.test(x) && !x.startsWith('..')) && /\.pdf$/i.test(yol.at(-1));
  return gecerli ? `${kok}/${yol.map(encodeURIComponent).join('/')}` : '';
}

// Bazı belediyeler (İznik) kullanım adı yerine Bakanlığın e-Plan sınıf kodunu yazıyor: "AcikYesilAlan, Konut"
const SINIF_ADI = {
  Konut: 'Konut Alanı', KentselCalisma: 'Kentsel Çalışma Alanı', FonksiyonluCalisma: 'Fonksiyonlu Çalışma Alanı', DonusumKonutAlanlari: 'Dönüşüm / Toplu Konut Alanı',
  AcikYesilAlan: 'Açık ve Yeşil Alan', EgitimTesisAlani: 'Eğitim Tesis Alanı', SaglikTesisAlani: 'Sağlık Tesis Alanı', SosyalKulturelAlan: 'Sosyal ve Kültürel Tesis Alanı',
  IbadetAlani: 'İbadet Alanı', TurizmAlani: 'Turizm Alanı', TeknikAltyapi: 'Teknik Altyapı Alanı', EnerjiUretim: 'Enerji Üretim Alanı', EnerjiDagitimDepolama: 'Enerji Dağıtım ve Depolama Alanı',
  KarayoluTesisleri: 'Karayolu Tesis Alanı', Tarim: 'Tarım Alanı', Orman: 'Orman Alanı', Mera: 'Mera Alanı', DogalKarakter: 'Doğal Karakteri Korunacak Alan', SuYuzeyi: 'Su Yüzeyi',
  SulakAlan: 'Sulak Alan', SitAlanlari: 'Sit Alanı', TescilliAlan: 'Tescilli Alan', KorumaKusaklari: 'Koruma Kuşağı', OnlemliAlan: 'Önlemli Alan', AfetTehlikeliAlanlar: 'Afet Tehlikeli Alan',
  AskeriYasakBolge: 'Askerî Yasak Bölge', KiyiYapilari: 'Kıyı Yapıları', AtiksuTesis: 'Atıksu Tesis Alanı', KatiAtikTesis: 'Katı Atık Tesis Alanı', IcmesuTesis: 'İçme Suyu Tesis Alanı',
};
function kullanimAdi(d) {
  const ad = duzMetin(d.TamAd || d.FonksiyonAdi).slice(0, 200), kodlar = ad.split(/\s*,\s*/);
  return kodlar.every((k) => Object.hasOwn(SINIF_ADI, k)) ? [...new Set(kodlar)].map((k) => SINIF_ADI[k]).join(' / ') : ad;
}
const KOSULLAR = ['taks', 'kaks', 'katAdedi', 'hmax', 'onBahce', 'yanBahce', 'arkaBahce'];
function parcaCoz(d) {
  const p = {
    ad: kullanimAdi(d),
    oran: Number.isFinite(d.KesisimOraniYuzde) ? Math.round(d.KesisimOraniYuzde * 100) / 10000 : null,
    alan: Number.isFinite(d.KesisimAlani) ? Math.round(d.KesisimAlani * 100) / 100 : null,
    taks: deger(d.Taks), kaks: deger(d.Kaks), katAdedi: deger(d.KatAdedi), hmax: deger(d.Yukseklik), yapiNizami: deger(d.InsaatNizam),
    onBahce: deger(d.OnBahce), yanBahce: deger(d.YanBahce), arkaBahce: deger(d.ArkaBahce),
  };
  // "Ayrik" kod listesinde 0 numaradır, yani doldurulmamış kaydın varsayılanı: başka koşul yoksa bilgi değildir
  if (p.yapiNizami === 'Ayrik' && !KOSULLAR.some((k) => p[k])) p.yapiNizami = '';
  return p;
}
// Adı ve koşulları aynı olan kayıtlar tek satır olur. Yan yana alanların payı toplanır; aynı yere üst üste
// çizilmiş kopyalar (pay toplamı parseli aşar) bir kez sayılır.
function birlestir(parcalar) {
  const g = new Map();
  for (const p of parcalar) {
    const k = JSON.stringify([p.ad, p.yapiNizami, ...KOSULLAR.map((x) => p[x])]), v = g.get(k);
    if (!v) { g.set(k, { ...p }); continue; }
    if (v.oran == null || p.oran == null) continue;
    const toplam = v.oran + p.oran;
    if (toplam <= 1.02) { v.oran = Math.round(toplam * 1e4) / 1e4; v.alan = Math.round((v.alan + p.alan) * 100) / 100; } else if (p.oran > v.oran) { v.oran = p.oran; v.alan = p.alan; }
  }
  return [...g.values()].slice(0, 12);
}

/** "İmar Durum Belgesi" sayfasını çözer. kok: belediye adresi (plan notu bağlantısı için). */
export function belgeCoz(html, kok) {
  const metin = String(html || '');
  const ham = jsonBlogu(metin, 'details');
  if (!Array.isArray(ham)) throw hata(503, 'İmar belgesi okunamadı (sayfa biçimi değişmiş ya da bakımda olabilir)');
  const kayitlar = ham.filter((d) => d && typeof d === 'object');
  // Künye, koşulların alındığı en büyük paylı kayıttan gelir; parsele ucundan değen eski plan öne geçmez
  const sirali = [...kayitlar].sort((a, b) => (Number(b.KesisimOraniYuzde) || 0) - (Number(a.KesisimOraniYuzde) || 0));
  const ilk = sirali[0] || {};
  const dosya = String(ilk.PlanSinirDosyaYolu || '').trim();
  const adiOku = (d) => duzMetin(d.PlanSinirAd) || (/[İi]mar plan/i.test(duzMetin(d.FonksiyonAdi)) ? duzMetin(d.FonksiyonAdi) : '');
  const planAdi = adiOku(ilk);
  const diger = [];
  for (const d of sirali.slice(1)) { const ad = adiOku(d).slice(0, 300); if (ad && ad !== planAdi && !diger.some((x) => x.ad === ad)) diger.push({ ad, onayTarihi: tarihCoz(d.TasdikTarihi).onayTarihi || '' }); }
  const geometri = jsonBlogu(metin, 'parselGeojson');
  const uyarilar = [...metin.matchAll(/<strong class="text-danger">([\s\S]*?)<\/strong>/gi)]
    .map(([, x]) => duzMetin(x).replace(/^\*+\s*/, '')).filter(Boolean);
  return {
    plan: { ad: planAdi.slice(0, 300), olcek: deger(ilk.Olcek).replace(/^(\d{3,6})$/, '1/$1'), ...tarihCoz(ilk.TasdikTarihi), diger: diger.slice(0, 8) },
    parcalar: birlestir(kayitlar.slice(0, 40).map(parcaCoz)),
    uyarilar: [...new Set(uyarilar)].slice(0, 10),
    afetDurumu: deger(etiketDegeri(metin, 'Afet Durumu')),
    parsel: {
      adaParsel: etiketDegeri(metin, 'Ada/Parsel').replace(/\s+/g, ''), mahalle: etiketDegeri(metin, 'Tapu Mh\\.') || etiketDegeri(metin, 'İdari Mh\\.'),
      alan: alanSayisi(etiketDegeri(metin, 'Alan')), pafta: etiketDegeri(metin, 'Pafta'),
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

// Adres çözme: önce genel çözücü (Cloudflare, Google), olmazsa sistemin çözücüsü. Bazı belediyelerin
// alan adı sunucuları yurt dışındaki barındırma firmalarının çözücülerine yanıt vermiyor; İnegöl'de
// sistemin çözücüsü her seferinde 5 saniye bekleyip hata veriyordu (2027-01-01).
export function adresCozucu({ genel, sistem }) {
  return (ad, secenek, cb) => {
    genel(ad).then(
      (l) => (secenek.all ? cb(null, l.map((address) => ({ address, family: 4 }))) : cb(null, l[0], 4)),
      () => sistem(ad, secenek, cb),
    );
  };
}
const genelCozucu = new dns.promises.Resolver({ timeout: 2000, tries: 2 });
genelCozucu.setServers(['1.1.1.1', '8.8.8.8']);
const AG = new Agent({ connect: { lookup: adresCozucu({ genel: (ad) => genelCozucu.resolve4(ad), sistem: dns.lookup }) } });
const belediyedenGetir = (url, secenek) => agFetch(url, { ...secenek, dispatcher: AG });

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
export async function imarSorgula({ il, ilce, mahalle, ada, parsel }, { getir = belediyedenGetir, onbellek = ONBELLEK } = {}) {
  const a = String(ada ?? '').trim(), p = String(parsel ?? '').trim(), m = String(mahalle ?? '').trim();
  if (!/^\d{1,7}$/.test(a) || !/^\d{1,7}$/.test(p)) throw hata(400, 'Ada ve parsel yalnız rakamlardan oluşmalı.');
  if (!mahalleAnahtari(m) || m.length > 120) throw hata(400, 'Mahalle adı gerekli.');
  const b = belediyeBul(il, ilce);
  if (!b) throw hata(422, 'Bu belediye için otomatik imar sorgusu yok.');

  const anahtar = `${b.kok}|${mahalleAnahtari(m)}|${a}/${p}`;
  const hazir = oku(onbellek, anahtar);
  if (hazir) return hazir;

  // mahalleid=0: mahalle seçilmeden arama (sayfanın kendi davranışı); sonuçta bütün mahalleler listelenir
  const liste = parselListesiCoz(await iste(b, '/Home/ParselleriGetir', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ mahalleid: '0', ada: a, parsel: p }).toString(),
  }, getir)).filter((x) => x.adaParsel === `${a}/${p}`);
  if (!liste.length) throw hata(404, `${b.ad} e-İmar kayıtlarında ${a}/${p} bulunamadı.`);
  const guidler = new Set(liste.filter((x) => mahalleAyni(x.mahalle, m)).map((x) => x.guid));
  if (!guidler.size) {
    throw hata(404, `${b.ad} kayıtlarında ${a}/${p} var, ama “${m}” mahallesinde değil (bulunduğu yer: ${[...new Set(liste.map((x) => x.mahalle).filter(Boolean))].slice(0, 6).join(', ') || 'mahalle adı yazılmamış'}). İmar durumunu belediyenin sayfasından kontrol edin.`);
  }
  if (guidler.size > 1) throw hata(409, `${a}/${p} birden çok “${m}” mahallesinde var; imar durumunu belediyenin sayfasından sorgulayın.`);

  const [guid] = guidler;
  const yol = `/ImarBelgesi?id=${guid}`;
  const sayfa = await iste(b, yol, {}, getir);
  if (/^\s*Bulunamad/.test(sayfa)) throw hata(404, `${b.ad} kayıtlarında ${a}/${p} için imar durumu belgesi yok; parsel plansız alanda olabilir, belediyeden kontrol edin.`);
  const belge = belgeCoz(sayfa, b.kok);
  if (belge.parsel.adaParsel !== `${a}/${p}` || (belge.parsel.mahalle && !mahalleAyni(belge.parsel.mahalle, m))) throw hata(503, `${b.ad} e-İmar sayfası başka bir parselin belgesini döndürdü; veri kullanılmadı.`);
  return yaz(onbellek, anahtar, { belediye: b.ad, belgeUrl: b.kok + yol, ...belge }, SONUC_OMRU);
}
