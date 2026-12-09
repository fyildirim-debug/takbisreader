// PDF okuma alt süreç havuzu (src/belge/isci.js): sonuç belgeOku ile birebir aynı; süre sınırı,
// bellek bekçisi, iptal, sıra sınırı ve istek başına bütçe. Saldırı belgeleri bellekte üretilir.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { belgeOku } from '../src/belge/index.js';
import {
  belgeOkuIscide, topluOkuyucu, isciAyarla, isciDurumu, isciKapat, KARMASIK_ILETI, SURE_ILETI, YOGUN_SURE_ILETI,
} from '../src/belge/isci.js';
import { formDagPdf, ortakSayfaPdf, bombaPdf, cokOgeIcerigi, metinIcerigi } from './yardimci/kotu-pdf.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIKSTUR = path.join(KOK, 'test', 'fixtures');
const varsayilan = isciAyarla({});
const PROC = fs.existsSync('/proc/self/status');

after(() => isciKapat());

// 2^22 kez çizilen form nesnesi: pdf.js'in işlem listesi dakikalarca sürer (süre sınırına takılır)
const AGIR = formDagPdf(22);

test('alt süreçte okunan sonuç belgeOku ile birebir aynı (bütün fikstürler)', async () => {
  const adlar = fs.readdirSync(FIKSTUR).filter((f) => f.endsWith('.pdf')).sort();
  assert.ok(adlar.length >= 10);
  for (const ad of adlar) {
    const bayt = fs.readFileSync(path.join(FIKSTUR, ad));
    const kopya = Buffer.from(bayt);
    assert.deepStrictEqual(await belgeOkuIscide(bayt), await belgeOku(kopya), ad);
    assert.ok(bayt.equals(kopya), 'çağıranın tamponu değişmez');
  }
  // Süreç yeniden kullanılır: her belge için yeni süreç açılmaz
  assert.ok(isciDurumu().surec <= varsayilan.surec);
});

test('belgeOku hatası Türkçe iletisiyle döner (geçersiz PDF, sayfa sınırı)', async () => {
  await assert.rejects(belgeOkuIscide(Buffer.from('bu bir pdf değil')), /geçerli bir PDF değil/);
  await assert.rejects(belgeOkuIscide(ortakSayfaPdf(1001)), (e) => {
    assert.equal(e.code, 'BELGE_SINIR');
    assert.match(e.message, /en çok 1000 sayfa/);
    assert.ok(!e.agir, 'sayfa sınırı süreç düzeyinde kesilen iş değildir');
    return true;
  });
});

test('süre sınırını aşan iş süreciyle durdurulur; ana süreç beklemez, sonraki iş okunur', async () => {
  // Aynı süreçte okunsaydı ana döngü işin bütün süresince (1,5 sn) kilitlenirdi; eşik bunun çok altında
  // ama yoğun ya da kotalı bir derleme makinesinde yanlış alarm vermeyecek kadar geniş
  isciAyarla({ sureMs: 1500 });
  try {
    let enUzun = 0, son = performance.now();
    const z = setInterval(() => { const s = performance.now(); enUzun = Math.max(enUzun, s - son); son = s; }, 5);
    const t0 = performance.now();
    await assert.rejects(belgeOkuIscide(AGIR), (e) => {
      assert.equal(e.code, 'BELGE_SINIR');
      assert.equal(e.neden, 'sure');
      // Linux'ta bütçe CPU süresidir: bitirdiyse belge ağırdır; /proc yoksa neden bilinemez
      assert.equal(e.message, PROC ? KARMASIK_ILETI : SURE_ILETI);
      assert.equal(e.agir, true);
      return true;
    });
    clearInterval(z);
    assert.ok(performance.now() - t0 < 10000);
    assert.ok(enUzun < 1000, `ana döngü ${Math.round(enUzun)} ms kilitlendi`);
  } finally {
    isciAyarla({ sureMs: varsayilan.sureMs });
  }
  const r = await belgeOkuIscide(fs.readFileSync(path.join(FIKSTUR, 'banka-garanti.pdf')));
  assert.equal(r.veri.bicim.id, 'banka-garanti');
});

test('bellek (RSS) eşiğini aşan iş durdurulur', { skip: !PROC && 'RSS yalnızca /proc ile okunur (Linux)' }, async () => {
  // 600 MB'a açılan sıkıştırma bombası; eşik deneme için 250 MB
  isciAyarla({ bellekMb: 250 });
  try {
    await assert.rejects(belgeOkuIscide(await bombaPdf(600)), (e) => {
      assert.equal(e.code, 'BELGE_SINIR');
      assert.ok(['bellek', 'cikis'].includes(e.neden), e.neden);
      return true;
    });
  } finally {
    isciAyarla({ bellekMb: varsayilan.bellekMb });
  }
});

test('iptal: sıradaki iş çıkarılır, süren iş süreciyle durdurulur', async () => {
  const ac = new AbortController();
  const t0 = performance.now();
  const p = belgeOkuIscide(AGIR, {}, { sinyal: ac.signal });
  setTimeout(() => ac.abort(), 200);
  await assert.rejects(p, (e) => e.code === 'ISCI_IPTAL');
  assert.ok(performance.now() - t0 < 10000, 'süre sınırı (20 sn) beklenmeden');
  // Önceden iptal edilmiş sinyal: iş hiç sıraya girmez
  const iptalli = AbortSignal.abort();
  await assert.rejects(belgeOkuIscide(AGIR, {}, { sinyal: iptalli }), (e) => e.code === 'ISCI_IPTAL');
});

test('sıra dolunca iş hemen "yoğun" (503) hatası alır', async () => {
  isciKapat();   // önceki testlerden kalan boş süreçler sınamayı etkilemesin
  isciAyarla({ surec: 1, kuyruk: 1, sureMs: 1500 });
  try {
    const sonuclar = await Promise.all([1, 2, 3, 4].map(() => belgeOkuIscide(AGIR).then(() => 'tamam', (e) => e)));
    const yogun = sonuclar.filter((e) => e.code === 'ISCI_YOGUN');
    assert.ok(yogun.length >= 2, sonuclar.map((e) => e.code).join(','));
    assert.equal(yogun[0].durum, 503);
    assert.match(yogun[0].message, /çok sayıda belge/);
  } finally {
    isciAyarla({ surec: varsayilan.surec, kuyruk: varsayilan.kuyruk, sureMs: varsayilan.sureMs });
  }
});

test('topluOkuyucu: iki ağır belgeden sonra kalan dosyalar okunmaz; süre bütçesi', async () => {
  isciAyarla({ sureMs: 400 });
  try {
    const okuyucu = topluOkuyucu();
    for (let i = 0; i < 2; i++) await assert.rejects(okuyucu.oku(AGIR), (e) => e.code === 'BELGE_SINIR' && e.agir);
    await assert.rejects(okuyucu.oku(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf'))), (e) => {
      assert.equal(e.code, 'TOPLU_SINIR');
      assert.match(e.message, /ayrı yükleyin/);
      return true;
    });
    assert.deepEqual([isciDurumu().calisan, isciDurumu().bekleyen], [0, 0], 'kalan dosya alt sürece hiç gönderilmez');
    // İsteğin süresi dolunca kalan belgeler "süre doldu" iletisiyle okunmaz (belge bütçesi ondan uzun)
    isciAyarla({ sureMs: 5000 });
    const kisa = topluOkuyucu({ toplamSureMs: 300 });
    await assert.rejects(kisa.oku(AGIR), (e) => e.code === 'TOPLU_SURE');
    await assert.rejects(kisa.oku(AGIR), (e) => e.code === 'TOPLU_SURE');
    // Kapıda beklenen süre bütçeden düşülür: 90 sn'lik bütçenin 95 sn'si kapıda geçtiyse hiç okunmaz
    const gec = topluOkuyucu({ toplamSureMs: 90e3, gecenMs: 95e3 });
    await assert.rejects(gec.oku(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf'))), (e) => e.code === 'TOPLU_SURE');
  } finally {
    isciAyarla({ sureMs: varsayilan.sureMs });
  }
});

test('isteğin süresi işçi sırasında beklerken de akar: süresi sırada dolan belge alt sürece gönderilmez', async () => {
  // Tek süreç ağır bir işle meşgulken 400 ms bütçeli istek meşru belge okutur. Eskiden süre iş başlayınca
  // başlıyordu: istek sırada ~1,5 sn bekleyip yine okunuyor, kendi süresini (ve Cloudflare'in 100 sn'sini) aşıyordu.
  isciKapat();
  isciAyarla({ surec: 1, sureMs: 1500 });
  try {
    const agir = belgeOkuIscide(AGIR).then(() => 'okundu', (e) => e.code);
    await new Promise((r) => setTimeout(r, 100));
    const t0 = performance.now();
    await assert.rejects(topluOkuyucu({ toplamSureMs: 400 }).oku(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf'))), (e) => {
      assert.equal(e.code, 'TOPLU_SURE');
      assert.match(e.message, /süre sınırı doldu/);
      return true;
    });
    const sure = performance.now() - t0;
    assert.ok(sure >= 350 && sure < 1200, `${Math.round(sure)} ms`);
    assert.equal(isciDurumu().bekleyen, 0, 'süresi dolan iş sıradan çıkar');
    assert.equal(await agir, 'BELGE_SINIR');
    // Süreç sıradaki işi almaya devam eder
    const r = await belgeOkuIscide(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf')), {}, { duvarMs: 30e3 });
    assert.equal(r.veri.bicim.id, 'webtapu');
  } finally {
    isciAyarla({ surec: varsayilan.surec, sureMs: varsayilan.sureMs });
  }
});

test('süre bütçesi okunan sayfayla büyür: çok sayfalı meşru belge taban bütçeyi aşsa da okunur', async () => {
  // 600 sayfa (~1 sn CPU) taban bütçeyi (400 ms) aşar; her okunan sayfa 40 ms ekler. Eskiden tek bir
  // duvar saati sınırı vardı: yarım çekirdekte 500 sayfalık belge "olağan dışı" diye reddediliyordu.
  const COK_SAYFA = ortakSayfaPdf(600, metinIcerigi(Array.from({ length: 40 }, (_, i) => `Deneme satiri ${i} uzunca bir metin parcasi`)));
  await belgeOkuIscide(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf')));   // süreç ısınsın
  isciAyarla({ sureMs: 400, sayfaMs: 40, mbMs: 0.001 });
  try {
    const r = await belgeOkuIscide(COK_SAYFA);
    assert.equal(r.sayfaSayisi, 600);
    // Sayfa başına ek bütçe olmasaydı aynı belge taban bütçeye takılırdı
    isciAyarla({ sayfaMs: 0.001 });
    await assert.rejects(belgeOkuIscide(COK_SAYFA), (e) => e.code === 'BELGE_SINIR' && e.neden === 'sure');
  } finally {
    isciAyarla({ sureMs: varsayilan.sureMs, sayfaMs: varsayilan.sayfaMs, mbMs: varsayilan.mbMs });
  }
});

test('bütçe bitmeden duvar saatine takılan iş "sunucu yoğun" (503) iletisiyle döner, ağır sayılmaz', async () => {
  // Duvar saati sınırı bütçenin duvarKat katıdır; CPU'yu bekleyen (yoğun sunucu) iş bu sınıra bütçesi
  // bitmeden takılır. Burada oran küçültülerek aynı yol sınanır.
  isciAyarla({ sureMs: 3000, duvarKat: 0.2 });
  try {
    await assert.rejects(belgeOkuIscide(AGIR), (e) => {
      assert.equal(e.code, 'ISCI_YOGUN');
      assert.equal(e.durum, 503);
      assert.equal(e.neden, 'duvar');
      assert.equal(e.message, YOGUN_SURE_ILETI);
      assert.ok(!e.agir && !e.disSinir);
      return true;
    });
  } finally {
    isciAyarla({ sureMs: varsayilan.sureMs, duvarKat: varsayilan.duvarKat });
  }
});

test('pdf.js katmanının iş bütçesine takılan belge ağır sayılır; ikisinden sonra kalan dosyalar okunmaz', async () => {
  // 300 sayfa aynı 19.000 öğeli akışı paylaşır (100 KB): belge bütçesi birkaç sayfada dolar
  const COGALTILMIS = ortakSayfaPdf(300, cokOgeIcerigi(19000));
  const okuyucu = topluOkuyucu();
  const t0 = performance.now();
  for (let i = 0; i < 2; i++) {
    await assert.rejects(okuyucu.oku(COGALTILMIS), (e) => {
      assert.equal(e.code, 'BELGE_SINIR');
      assert.equal(e.message, KARMASIK_ILETI);
      assert.equal(e.agir, true);
      return true;
    });
  }
  assert.ok(performance.now() - t0 < 8000, `${Math.round(performance.now() - t0)} ms`);
  await assert.rejects(okuyucu.oku(fs.readFileSync(path.join(FIKSTUR, 'webtapu-sade-satis.pdf'))), (e) => e.code === 'TOPLU_SINIR');
});
