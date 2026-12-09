/**
 * Şifreli PDF arşivi (src/arsiv.js): şifreleme ve çözme, AAD (dosya başka
 * kayda taşınamaz), tekilleştirme ve yükleme kimlikleri, saklama süresi (en çok
 * 30 gün), boyut tavanı, anahtarsız kapalı çalışma, diskte düz içerik
 * bulunmaması, bozuk dosyaya ve değişmiş anahtara dayanıklılık, liste/arama,
 * sayım ve silme.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  arsivOlustur, ortamdanArsiv, anahtarCoz, sifrele, coz, KIMLIK_RE, ArsivHatasi, ISTEK_BASINA_COZME, MOTOR_SURUMU,
  gunAnahtari, kimlikZamani, AZAMI_SAKLAMA_GUN,
} from '../src/arsiv.js';
import { belgeOku } from '../src/belge/index.js';
import { sonucSatirlari } from '../src/belge/coklu.js';
import { okumaDurumu } from '../src/belge/okuma-durumu.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fikstur = (ad) => fs.readFileSync(path.join(KOK, 'test', 'fixtures', ad));
const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-arsiv-'));
const ANAHTAR = crypto.randomBytes(32);
const GUN = 86400000;
const sessiz = () => {};

// Elle ilerletilen saat
function saat(bas = Date.UTC(2026, 11, 9, 10)) {
  let t = bas;
  const f = () => t;
  f.ilerle = (ms) => { t += ms; };
  return f;
}

// /api/parse ile aynı yol: belgeOku → sonuç satırları → okuma durumları
async function oku(ad, dosyaAdi = ad) {
  const buffer = fikstur(ad);
  const okunan = await belgeOku(buffer);
  const satirlar = sonucSatirlari(okunan, { dosyaAdi, dosyaSira: 0 });
  const durumlar = satirlar.map((r) => okumaDurumu(r, null));
  return { buffer, dosyaAdi, satirlar, durumlar, sureMs: 12 };
}

// Okuma gerektirmeyen sahte yükleme (çok kayıtlı arşivi hızlı kurmak için)
const sahte = (i, ek = {}) => ({
  buffer: Buffer.from(`%PDF-1.4 sahte belge ${i} ${crypto.randomBytes(4).toString('hex')}`),
  dosyaAdi: `kayit-${String(i).padStart(2, '0')}.pdf`,
  satirlar: [{ dosyaAdi: `kayit-${String(i).padStart(2, '0')}.pdf`, sayfaSayisi: 1, veri: { tapuKayit: {} } }],
  durumlar: [{ durum: 'tam', bicim: 'webtapu', uyariKodlari: [], sayfa: 1, ocr: false }],
  sureMs: 5,
  ...ek,
});

function tumDosyalar(dizin) {
  const out = [];
  for (const g of fs.readdirSync(dizin, { withFileTypes: true })) {
    const tam = path.join(dizin, g.name);
    if (g.isDirectory()) out.push(...tumDosyalar(tam));
    else out.push(tam);
  }
  return out;
}

const arsivDosyasi = (d, id, tur, ay) => path.join(d, 'arsiv', ay, `${id}.${tur}.enc`);

test('anahtarCoz: eksik ya da geçersiz anahtar kapalı nedenini verir; 32 bayt base64 geçerli', () => {
  assert.equal(anahtarCoz(undefined).anahtar, null);
  assert.match(anahtarCoz('').neden, /PDF_ARSIV_ANAHTARI tanımlı değil/);
  assert.match(anahtarCoz('kisa').neden, /geçersiz/);
  assert.match(anahtarCoz(crypto.randomBytes(16).toString('base64')).neden, /geçersiz/);
  assert.match(anahtarCoz(crypto.randomBytes(48).toString('base64')).neden, /geçersiz/);
  // Yer tutucu gibi duran anahtar ("AAAA…=") kabul edilmez
  assert.match(anahtarCoz(Buffer.alloc(32).toString('base64')).neden, /geçersiz/);
  const a = crypto.randomBytes(32);
  assert.deepEqual(anahtarCoz(a.toString('base64')).anahtar, a);
  assert.deepEqual(anahtarCoz(`  ${a.toString('base64')}\n`).anahtar, a);
  assert.equal(anahtarCoz(a.toString('base64')).neden, null);
});

test('sifrele/coz: gidiş-dönüş; AAD kimliğe bağlı; kurcalanan ya da başka anahtarla yazılan dosya çözülmez', () => {
  const id = 'amxg1zwxf5e58bd0b';
  const acik = Buffer.from('%PDF-1.7 deneme içeriği — Ğİ');
  const s = sifrele(acik, ANAHTAR, id);
  assert.equal(s.subarray(0, 4).toString('latin1'), 'TKA1');
  assert.equal(s.length, 4 + 12 + 16 + acik.length);
  assert.ok(!s.includes(Buffer.from('%PDF')));
  assert.deepEqual(coz(s, ANAHTAR, id), acik);
  // Aynı içerik her şifrelemede farklıdır (rastgele IV)
  assert.ok(!sifrele(acik, ANAHTAR, id).equals(s));
  const bozukMu = (e) => e instanceof ArsivHatasi && e.kod === 'bozuk';
  // AAD: dosya başka bir kaydın adına taşınırsa çözülmez
  assert.throws(() => coz(s, ANAHTAR, 'amxg1zwxf00000000'), bozukMu);
  const kurcali = Buffer.from(s);
  kurcali[kurcali.length - 1] ^= 1;
  assert.throws(() => coz(kurcali, ANAHTAR, id), bozukMu);
  const etiketKurcali = Buffer.from(s);
  etiketKurcali[20] ^= 1;
  assert.throws(() => coz(etiketKurcali, ANAHTAR, id), bozukMu);
  assert.throws(() => coz(s, crypto.randomBytes(32), id), bozukMu);
  assert.throws(() => coz(Buffer.from('TKA1'), ANAHTAR, id), bozukMu);
  assert.throws(() => coz(Buffer.concat([Buffer.from('XXXX'), s.subarray(4)]), ANAHTAR, id), bozukMu);
});

test('anahtarsız arşiv kapalı: hiçbir şey yazılmaz, arsivle null döner, durum nedeni söyler', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, ...anahtarCoz(undefined), gunluk: sessiz });
  assert.equal(a.acik, false);
  assert.equal(await a.arsivle(await oku('webtapu-sade-satis.pdf')), null);
  await a.bosalt();
  await a.bakim();
  assert.equal(fs.existsSync(path.join(d, 'arsiv')), false, 'arşiv dizini oluşturulmamalı');
  const du = a.durum();
  assert.equal(du.acik, false);
  assert.match(du.neden, /PDF_ARSIV_ANAHTARI/);
  assert.equal(du.adet, 0);
  await assert.rejects(a.ayrinti('amxg1zwxf5e58bd0b'), (e) => e.kod === 'yok');
  await assert.rejects(a.ayrinti('../../etc/passwd'), (e) => e.kod === 'gecersiz');
});

test('arsivle: kimlik hemen döner; ayrıntı ve PDF aynen geri gelir; açık dizinde yalnız kişisel olmayan alanlar', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const g = await oku('webtapu-ipotek-iki.pdf', 'Müşteri İpotekli Tapu.pdf');
  const r = await a.arsivle(g);
  assert.match(r.id, KIMLIK_RE);
  assert.equal(a.varMi(r.id), true, 'yazım sürerken de kayıt bilinir');
  await a.bosalt();
  await a.kaydet();
  const ay = gunAnahtari(s()).slice(0, 7);
  assert.ok(fs.existsSync(arsivDosyasi(d, r.id, 'pdf', ay)));
  assert.ok(fs.existsSync(arsivDosyasi(d, r.id, 'json', ay)));

  const ayr = await a.ayrinti(r.id);
  assert.equal(ayr.dosyaAdi, 'Müşteri İpotekli Tapu.pdf');
  assert.equal(ayr.motor, MOTOR_SURUMU);
  assert.equal(ayr.durum, 'tam');
  assert.equal(ayr.bicim, 'webtapu');
  assert.equal(ayr.kayitSayisi, 1);
  assert.equal(ayr.yuklemeSayisi, 1);
  assert.equal(ayr.boyut, g.buffer.length);
  assert.equal(ayr.sha256, crypto.createHash('sha256').update(g.buffer).digest('hex'));
  assert.equal(ayr.sonuclar.length, 1);
  assert.deepEqual(ayr.sonuclar[0].okuma, { durum: 'tam', bicim: 'webtapu', uyariKodlari: [] });
  assert.deepEqual(ayr.sonuclar[0].veri, JSON.parse(JSON.stringify(g.satirlar[0].veri)));

  const p = await a.pdf(r.id);
  assert.ok(p.bayt.equals(g.buffer), 'çözülen PDF yüklenenle bayt bayt aynı');
  assert.equal(p.dosyaAdi, 'Müşteri İpotekli Tapu.pdf');

  const dizin = JSON.parse(fs.readFileSync(path.join(d, 'arsiv', 'dizin.json'), 'utf8'));
  assert.deepEqual(Object.keys(dizin.kayitlar[0]).sort(), [
    'ay', 'bicim', 'boyut', 'diskBayt', 'durum', 'id', 'kayitSayisi', 'sayfaSayisi', 'sha256', 'sonYukleme', 'sureMs', 't',
    'uyariKodlari', 'yuklemeSayisi',
  ]);
});

test('okunamayan dosya da saklanır: durum hata, hata iletisi şifreli içerikte', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  const buffer = Buffer.from('bu bir PDF değil');
  let hata = null;
  try { await belgeOku(buffer); } catch (e) { hata = e; }
  assert.ok(hata);
  const r = await a.arsivle({ buffer, dosyaAdi: 'bozuk.pdf', satirlar: [], durumlar: [okumaDurumu(null, hata)], sureMs: 3, hata });
  await a.bosalt();
  const ayr = await a.ayrinti(r.id);
  assert.equal(ayr.durum, 'hata');
  assert.deepEqual(ayr.uyariKodlari, ['istisna']);
  assert.equal(ayr.kayitSayisi, 0);
  assert.equal(ayr.sonuclar.length, 1);
  assert.equal(ayr.sonuclar[0].veri, null);
  assert.equal(typeof ayr.sonuclar[0].hata, 'string');
});

test('tekilleştirme: aynı PDF yeniden yazılmaz; yükleme sayısı ve son yükleme güncellenir', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const g = await oku('webtapu-sade-satis.pdf');
  const r1 = await a.arsivle(g);
  // Yazım bitmeden gelen aynı PDF bekleyen işe katılır (kendi yükleme kimliğiyle)
  const r2 = await a.arsivle({ ...g, dosyaAdi: 'baska-ad.pdf' });
  assert.notEqual(r2.id, r1.id);
  assert.match(r2.id, KIMLIK_RE);
  await a.bosalt();
  s.ilerle(5 * GUN);
  const r3 = await a.arsivle(g);
  assert.notEqual(r3.id, r1.id);
  await a.bosalt();
  await a.kaydet();
  const l = await a.liste();
  assert.equal(l.toplam, 1);
  assert.equal(l.kayitlar[0].id, r1.id);
  assert.equal(l.kayitlar[0].yuklemeSayisi, 3);
  assert.equal(l.kayitlar[0].sonYukleme, new Date(s()).toISOString());
  assert.equal(l.kayitlar[0].dosyaAdi, 'webtapu-sade-satis.pdf', 'ilk yüklemenin adı kalır');
  assert.equal(tumDosyalar(path.join(d, 'arsiv')).filter((f) => f.endsWith('.enc')).length, 2);
  // Kalıcı: yeniden açılan arşiv aynı sayacı ve yükleme kimliklerini görür
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  assert.equal((await b.liste()).kayitlar[0].yuklemeSayisi, 3);
  assert.equal((await b.ayrinti(r3.id)).id, r1.id);
});

test('yükleme kimliği: yinelenen yükleme ilk yüklemenin kimliğini (ve zamanını) öğrenmez; kimlik asıl kayda çözülür', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const g = await oku('webtapu-ipotek-bir.pdf', 'ilk-yukleyen.pdf');
  const ilk = await a.arsivle(g);
  await a.bosalt();
  s.ilerle(3 * GUN + 1234);
  const ikinci = await a.arsivle({ ...g, dosyaAdi: 'baska-kullanici.pdf' });
  // Kimlikteki zaman bu yüklemenin zamanıdır: belgenin daha önce işlendiği kimlikten okunamaz
  assert.equal(kimlikZamani(ikinci.id), s());
  assert.notEqual(kimlikZamani(ikinci.id), kimlikZamani(ilk.id));
  // Asıl kayda çözülür: ayrıntı, PDF, varMi, ad bilgisi
  assert.equal(a.varMi(ikinci.id), true);
  assert.equal(a.asilKimlik(ikinci.id), ilk.id);
  const ayr = await a.ayrinti(ikinci.id);
  assert.equal(ayr.id, ilk.id);
  assert.equal(ayr.dosyaAdi, 'ilk-yukleyen.pdf');
  assert.deepEqual(ayr.takma, [ikinci.id]);
  const p = await a.pdf(ikinci.id);
  assert.equal(p.id, ilk.id);
  assert.ok(p.bayt.equals(g.buffer));
  assert.deepEqual(await a.belgeAdlari([ikinci.id, ilk.id, 'amxg1zwxf00000000', 'gecersiz']), [
    { id: ikinci.id, kimlik: ilk.id, var: true, dosyaAdi: 'ilk-yukleyen.pdf' },
    { id: ilk.id, kimlik: ilk.id, var: true, dosyaAdi: 'ilk-yukleyen.pdf' },
    { id: 'amxg1zwxf00000000', kimlik: null, var: false, dosyaAdi: null },
  ]);
  // Dizin dosyasında yalnız kimlik (kişisel olmayan) tutulur ve kalıcıdır
  await a.kaydet();
  const dizin = JSON.parse(fs.readFileSync(path.join(d, 'arsiv', 'dizin.json'), 'utf8'));
  assert.deepEqual(dizin.kayitlar[0].takma, [ikinci.id]);
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  assert.equal(b.varMi(ikinci.id), true);
  // Yükleme kimliğiyle silme asıl kaydı siler; kimlik de düşer
  assert.equal(await b.sil(ikinci.id), true);
  assert.equal(b.varMi(ilk.id), false);
  assert.equal(b.varMi(ikinci.id), false);
  await assert.rejects(b.ayrinti(ikinci.id), (e) => e.kod === 'yok');
  // Kayıt başına en çok 100 yükleme kimliği tutulur (en yenileri)
  const c = arsivOlustur({ veriDizini: geciciDizin(), anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const tek = sahte(1);
  const asil = (await c.arsivle(tek)).id;
  await c.bosalt();
  const kimlikler = [];
  for (let i = 0; i < 105; i++) { s.ilerle(1000); kimlikler.push((await c.arsivle(tek)).id); }
  assert.equal(new Set(kimlikler).size, 105);
  assert.equal(c.varMi(kimlikler[0]), false, 'en eski yükleme kimliği düşer');
  assert.equal(c.varMi(kimlikler[104]), true);
  assert.equal((await c.ayrinti(kimlikler[104])).takma.length, 100);
  assert.equal((await c.liste()).kayitlar[0].yuklemeSayisi, 106);
  assert.equal(c.asilKimlik(kimlikler[50]), asil);
});

test('diskte düz içerik yok: arşiv dizininde %PDF, dosya adı ve okunan değerler geçmez', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  const yuklemeler = [
    ['webtapu-ipotek-iki.pdf', 'GİZLİ Müşteri Tapusu Örnek.pdf'],
    ['banka-garanti.pdf', 'Şirket Kredi Dosyası 2026.pdf'],
    ['webtapu-coklu-uc-kayit.pdf', 'birlesik-uc-kayit-ozel-ad.pdf'],
    ['taranmis-webtapu-kat-irtifaki.pdf', 'taranmış-ozel-ad.pdf'],
  ];
  const degerler = new Set();
  const topla = (v) => { if (typeof v === 'string' && v.replace(/\s/g, '').length >= 6) degerler.add(v); };
  for (const [ad, dosyaAdi] of yuklemeler) {
    const g = await oku(ad, dosyaAdi);
    for (const { veri } of g.satirlar) {
      const tk = veri.tapuKayit || {};
      [tk.adaParsel, tk.mahalleKoy, tk.ilIlce, tk.tasinmazKimlikNo].forEach(topla);
      for (const m of veri.mulkiyet || []) [m.adSoyad, m.malik].forEach(topla);
      for (const i of veri.ipotekler || []) [i.alacakli, i.borc].forEach(topla);
      for (const sb of veri.tasinmazSerhBeyan || []) topla(String(sb.aciklama || '').slice(0, 24));
    }
    await a.arsivle(g);
  }
  await a.bosalt();
  await a.kaydet();
  assert.ok(degerler.size >= 8, `yeterli değer toplanmalı (${degerler.size})`);
  const dosyalar = tumDosyalar(path.join(d, 'arsiv'));
  assert.equal(dosyalar.filter((f) => f.endsWith('.enc')).length, yuklemeler.length * 2);
  for (const f of dosyalar) {
    // Dosya adları yalnızca kimlikten oluşur
    assert.match(path.basename(f), /^(dizin\.json|a[0-9a-z]{8,12}[0-9a-f]{8}\.(pdf|json)\.enc)$/);
    const b = fs.readFileSync(f);
    assert.ok(!b.includes(Buffer.from('%PDF')), `${path.basename(f)}: düz PDF imzası`);
    for (const [, dosyaAdi] of yuklemeler) {
      for (const kod of ['utf8', 'utf16le', 'latin1']) {
        assert.ok(!b.includes(Buffer.from(dosyaAdi, kod)), `${path.basename(f)}: dosya adı (${kod})`);
      }
      assert.ok(!b.includes(Buffer.from(dosyaAdi.replace(/\.pdf$/, ''), 'utf8')), `${path.basename(f)}: dosya adı gövdesi`);
    }
    for (const v of degerler) assert.ok(!b.includes(Buffer.from(v, 'utf8')), `${path.basename(f)}: okunan değer düz yazılmış`);
  }
});

test('saklama süresi: son yüklemeden 30 gün geçen kayıt dosyalarıyla silinir; yeniden yükleme süreyi uzatır', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, saklamaGun: 30, gunluk: sessiz });
  const gEski = await oku('webtapu-ipotek-bir.pdf');
  const eski = await a.arsivle(gEski);
  const uzayan = await a.arsivle(await oku('webtapu-mulkiyet-serh.pdf'));
  await a.bosalt();
  const eskiAy = gunAnahtari(s()).slice(0, 7);
  s.ilerle(20 * GUN);
  const yeni = await a.arsivle(await oku('webtapu-ipotek-iki.pdf'));
  await a.arsivle(await oku('webtapu-mulkiyet-serh.pdf')); // aynı PDF yeniden: süre bugünden işler
  await a.bosalt();
  s.ilerle(11 * GUN); // eski: 31 gün, yeni ve yeniden yüklenen: 11 gün
  const sonuc = await a.bakim();
  assert.equal(sonuc.suresiDolan, 1);
  assert.equal(a.varMi(eski.id), false);
  assert.equal(a.varMi(uzayan.id), true);
  assert.equal(a.varMi(yeni.id), true);
  assert.ok(!fs.existsSync(arsivDosyasi(d, eski.id, 'pdf', eskiAy)));
  assert.ok(!fs.existsSync(arsivDosyasi(d, eski.id, 'json', eskiAy)));
  await assert.rejects(a.ayrinti(eski.id), (e) => e.kod === 'yok');
  // Dizin kalıcı: yeniden açılışta silinen kayıt yok
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  assert.equal(b.durum().adet, 2);
  // Anahtar kaldırılsa (arşiv kapalı) da saklama süresi işler: 30 gün sözü anahtardan bağımsız
  s.ilerle(31 * GUN);
  const kapali = arsivOlustur({ veriDizini: d, ...anahtarCoz(''), simdi: s, gunluk: sessiz });
  assert.equal((await kapali.bakim()).suresiDolan, 2);
  assert.equal(tumDosyalar(path.join(d, 'arsiv')).filter((f) => f.endsWith('.enc')).length, 0);
});

test('saklama süresi en çok 30 gün: büyük değer 30’a iner ve günlüğe yazılır; kısaltılabilir', () => {
  assert.equal(AZAMI_SAKLAMA_GUN, 30);
  const d = geciciDizin();
  const gunluk = [];
  assert.equal(arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, saklamaGun: 365, gunluk: (m) => gunluk.push(m) }).durum().saklamaGun, 30);
  assert.match(gunluk.join('\n'), /365 gün istendi.*30 gün kullanılıyor/);
  assert.equal(arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, saklamaGun: 7, gunluk: sessiz }).durum().saklamaGun, 7);
  assert.equal(arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, saklamaGun: 0, gunluk: sessiz }).durum().saklamaGun, 30);
  const ortam = { PDF_ARSIV_ANAHTARI: ANAHTAR.toString('base64'), DATA_DIR: d };
  const uyari = console.warn;
  console.warn = () => {};
  try {
    assert.equal(ortamdanArsiv({ ...ortam, ARSIV_SAKLAMA_GUN: '365' }).durum().saklamaGun, 30);
    assert.equal(ortamdanArsiv({ ...ortam, ARSIV_SAKLAMA_GUN: '14' }).durum().saklamaGun, 14);
    assert.equal(ortamdanArsiv({ ...ortam, ARSIV_SAKLAMA_GUN: '' }).durum().saklamaGun, 30);
  } finally { console.warn = uyari; }
});

test('boyut tavanı: toplam disk kullanımı tavanı aşınca en eski kayıtlar silinir', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, azamiBayt: 100 * 1024, gunluk: sessiz });
  const idler = [];
  for (const ad of ['webtapu-ipotek-bir.pdf', 'webtapu-ipotek-iki.pdf', 'webtapu-sade-satis.pdf']) {
    idler.push((await a.arsivle(await oku(ad))).id);
    await a.bosalt();
    s.ilerle(60000);
  }
  assert.equal(a.varMi(idler[0]), false, 'en eski kayıt silinmeli');
  assert.ok(a.varMi(idler[1]) && a.varMi(idler[2]));
  assert.ok(a.durum().toplamBayt <= 100 * 1024);
  assert.equal(a.durum().adet, 2);
});

test('boyut tavanı bakımda: tavanın sildiği kayıtların dosyaları "yarım/yetim" diye bir daha sayılmaz', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  for (const ad of ['webtapu-ipotek-bir.pdf', 'webtapu-ipotek-iki.pdf', 'webtapu-sade-satis.pdf', 'banka-garanti.pdf']) {
    await a.arsivle(await oku(ad));
    s.ilerle(60000);
  }
  await a.bosalt();
  await a.kaydet();
  const toplam = a.durum().toplamBayt;
  // Daha küçük tavanla yeniden açılan arşiv (ARSIV_AZAMI_MB küçültüldü)
  const gunluk = [];
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, azamiBayt: Math.floor(toplam * 0.6), gunluk: (m) => gunluk.push(m) });
  const sonuc = await b.bakim();
  assert.ok(sonuc.tavan >= 1, JSON.stringify(sonuc));
  assert.equal(sonuc.yetim, 0, `yetim sayılmamalı: ${gunluk.join(' | ')}`);
  assert.ok(!gunluk.some((m) => /yetim/.test(m)));
  const encler = tumDosyalar(path.join(d, 'arsiv')).filter((f) => f.endsWith('.enc'));
  assert.equal(encler.length, b.durum().adet * 2, 'silinen kayıtların dosyaları da gitti');
  assert.ok(b.durum().toplamBayt <= Math.floor(toplam * 0.6));
});

test('değişmiş anahtar: arşiv açık görünür ama kaç kaydın çözülemediği durum()’da söylenir', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  for (let i = 0; i < 3; i++) await a.arsivle(sahte(i));
  await a.bosalt();
  await a.kaydet();
  assert.equal(a.durum().cozulemeyen, 0);
  const baska = arsivOlustur({ veriDizini: d, anahtar: crypto.randomBytes(32), gunluk: sessiz });
  await baska.adlariIsit();
  const du = baska.durum();
  assert.equal(du.acik, true);
  assert.equal(du.adet, 3);
  assert.equal(du.cozulemeyen, 3);
  await assert.rejects(baska.pdf((await baska.liste()).kayitlar[0].id), (e) => e.kod === 'bozuk');
  // Doğru anahtarla hepsi açılır; anahtarsız (kapalı) arşivde sayım yapılmaz
  const dogru = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  await dogru.adlariIsit();
  assert.equal(dogru.durum().cozulemeyen, 0);
  assert.equal(arsivOlustur({ veriDizini: d, ...anahtarCoz(''), gunluk: sessiz }).durum().cozulemeyen, 0);
});

test('sayım: arşivdeki tekil belgeler durum, biçim ve uyarı koduna göre', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  const g = await oku('webtapu-sade-satis.pdf');
  await a.arsivle(g);
  await a.arsivle(g); // aynı PDF: sayıma bir kez girer
  await a.arsivle(await oku('taranmis-webtapu-kat-irtifaki.pdf'));
  await a.arsivle(sahte(1, { durumlar: [{ durum: 'kismi', bicim: 'webtapu', uyariKodlari: ['ipotek-okunamadi', 'ipotek-okunamadi'], sayfa: 1 }] }));
  await a.bosalt();
  const say = a.sayim();
  assert.equal(say.toplam, 3);
  assert.deepEqual(say.durum, { tam: 1, taranmis: 1, kismi: 1 });
  assert.equal(say.bicim.webtapu, 2);
  assert.equal(say.kod['metin-yok'], 1);
  assert.equal(say.kod['ipotek-okunamadi'], 1);
});

test('bozuk dosyaya dayanıklılık: liste çalışır, ayrıntı denetimli hata verir; yarım/yetim dosya silinir; bozuk dizin dosyalardan kurulur', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const r1 = await a.arsivle(await oku('webtapu-ipotek-bir.pdf', 'birinci.pdf'));
  const r2 = await a.arsivle(await oku('webtapu-kat-mulkiyeti-mesken.pdf', 'ikinci.pdf'));
  await a.bosalt();
  await a.kaydet();
  const ay = gunAnahtari(s()).slice(0, 7);
  const ayDizini = path.join(d, 'arsiv', ay);
  fs.writeFileSync(arsivDosyasi(d, r1.id, 'json', ay), 'bozuk içerik, şifreli değil');

  // Önbelleği boş yeni örnek: bozuk kayıt listelenir (adsız), ötekine dokunulmaz
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const l = await b.liste();
  assert.equal(l.toplam, 2);
  assert.equal(l.kayitlar.find((k) => k.id === r1.id).dosyaAdi, null);
  assert.equal(l.kayitlar.find((k) => k.id === r2.id).dosyaAdi, 'ikinci.pdf');
  await assert.rejects(b.ayrinti(r1.id), (e) => e instanceof ArsivHatasi && e.kod === 'bozuk');
  assert.equal((await b.ayrinti(r2.id)).dosyaAdi, 'ikinci.pdf');
  // Başka kaydın dosyası bu kaydın adına kopyalanırsa (AAD) çözülmez
  fs.copyFileSync(arsivDosyasi(d, r2.id, 'pdf', ay), arsivDosyasi(d, r1.id, 'pdf', ay));
  await assert.rejects(b.pdf(r1.id), (e) => e.kod === 'bozuk');

  // Yarım (.tmp) ve yetim (dizinde olmayan) dosyalar bakımda silinir; tanınmayan dosyaya dokunulmaz
  const yetim = 'amxg1zwxf00000000';
  fs.writeFileSync(path.join(ayDizini, `${yetim}.pdf.enc`), 'yetim');
  fs.writeFileSync(path.join(ayDizini, `${yetim}.json.enc`), 'yetim');
  fs.writeFileSync(path.join(ayDizini, `${r2.id}.json.enc.tmp`), 'yarım');
  fs.writeFileSync(path.join(ayDizini, 'BENIOKU.txt'), 'dokunma');
  const sonuc = await b.bakim();
  assert.equal(sonuc.yetim, 3);
  assert.deepEqual(fs.readdirSync(ayDizini).sort(), [
    'BENIOKU.txt', `${r1.id}.json.enc`, `${r1.id}.pdf.enc`, `${r2.id}.json.enc`, `${r2.id}.pdf.enc`,
  ].sort());

  // Bozuk dizin: dosyalar sahipsiz bırakılmaz, anahtarla içerikten yeniden kurulur
  fs.writeFileSync(path.join(d, 'arsiv', 'dizin.json'), '{bozuk');
  const c = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  assert.equal((await c.bakim()).kurulan, 2);
  const k2 = (await c.liste()).kayitlar.find((k) => k.id === r2.id);
  assert.equal(k2.dosyaAdi, 'ikinci.pdf');
  assert.equal(k2.durum, 'tam');
  assert.equal(k2.bicim, 'webtapu');
  assert.equal(k2.sha256, crypto.createHash('sha256').update(fikstur('webtapu-kat-mulkiyeti-mesken.pdf')).digest('hex'));
  // Çözülemeyen kayıt en az bilgiyle listelenir: elle silinebilir, süresi dolunca silinir
  const k1 = (await c.liste()).kayitlar.find((k) => k.id === r1.id);
  assert.equal(k1.durum, 'hata');
  assert.equal(k1.dosyaAdi, null);
  assert.ok(JSON.parse(fs.readFileSync(path.join(d, 'arsiv', 'dizin.json'), 'utf8')).kayitlar.length === 2);
  // Dosyası eksik dizin kaydı bakımda kaldırılır
  fs.rmSync(arsivDosyasi(d, r2.id, 'pdf', ay));
  await c.bakim();
  assert.equal(c.varMi(r2.id), false);
  assert.ok(!fs.existsSync(arsivDosyasi(d, r2.id, 'json', ay)));
});

test('liste: durum/biçim/kod süzgeci, tarih aralığı, sıralama, sayfalama ve dosya adında arama', async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const yukle = async (ad, dosyaAdi) => { const r = await a.arsivle(await oku(ad, dosyaAdi)); s.ilerle(GUN); return r.id; };
  const garanti = await yukle('banka-garanti.pdf', 'GARANTİ Kredi Ekspertizi.pdf');
  const taranmis = await yukle('taranmis-webtapu-ana-tasinmaz.pdf', 'Şişli taranmış.pdf');
  const toki = await yukle('kurum-toki-uc-kayit.pdf', 'toki-kurum.pdf');
  await a.bosalt();

  assert.deepEqual((await a.liste()).kayitlar.map((k) => k.id), [toki, taranmis, garanti]);
  assert.deepEqual((await a.liste({ sira: 'eski' })).kayitlar.map((k) => k.id), [garanti, taranmis, toki]);
  assert.equal((await a.liste({ sira: 'buyuk' })).kayitlar[0].id, taranmis);
  assert.deepEqual((await a.liste({ durum: 'taranmis' })).kayitlar.map((k) => k.id), [taranmis]);
  assert.deepEqual((await a.liste({ durum: 'taranmis,hata' })).kayitlar.map((k) => k.id), [taranmis]);
  assert.deepEqual((await a.liste({ bicim: 'banka-garanti' })).kayitlar.map((k) => k.id), [garanti]);
  assert.deepEqual((await a.liste({ kod: 'metin-yok' })).kayitlar.map((k) => k.id), [taranmis]);
  const ilkGun = gunAnahtari(Date.UTC(2026, 11, 9, 10));
  const ikinciGun = gunAnahtari(Date.UTC(2026, 11, 10, 10));
  assert.deepEqual((await a.liste({ bas: ilkGun, son: ilkGun })).kayitlar.map((k) => k.id), [garanti]);
  assert.deepEqual((await a.liste({ bas: ikinciGun })).kayitlar.map((k) => k.id), [toki, taranmis]);
  // Arama: Türkçe büyük/küçük harf ve aksan farkı gözetilmez
  assert.deepEqual((await a.liste({ ara: 'garanti' })).kayitlar.map((k) => k.id), [garanti]);
  assert.deepEqual((await a.liste({ ara: 'SISLI' })).kayitlar.map((k) => k.id), [taranmis]);
  assert.equal((await a.liste({ ara: 'olmayan-ad' })).toplam, 0);
  // Sayfalama
  const p = await a.liste({ boyut: 2, sayfa: 2 });
  assert.equal(p.toplam, 3);
  assert.equal(p.sayfa, 2);
  assert.equal(p.boyut, 2);
  assert.deepEqual(p.kayitlar.map((k) => k.id), [garanti]);
  assert.equal((await a.liste({ boyut: 500 })).boyut, 50, 'sayfa boyutu en çok 50');
});

test(`arama büyük arşivde istek başına en çok ${ISTEK_BASINA_COZME} kayıt çözer; sonuç eksikse söyler, adlar arka planda çözülür`, async () => {
  const d = geciciDizin();
  const s = saat();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const adet = ISTEK_BASINA_COZME + 15;
  for (let i = 0; i < adet; i++) {
    await a.arsivle(sahte(i));
    s.ilerle(1000);
  }
  await a.bosalt();
  await a.kaydet();
  // Önbelleği boş yeni örnek: en eski kayıt (en son taranan) bütçenin dışında kalır
  const b = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, simdi: s, gunluk: sessiz });
  const ilk = await b.liste({ ara: 'kayit-00.pdf' });
  assert.equal(ilk.eksik, true);
  assert.equal(ilk.toplam, 0);
  await b.adlariIsit();
  const sonra = await b.liste({ ara: 'kayit-00.pdf' });
  assert.equal(sonra.eksik, undefined);
  assert.equal(sonra.toplam, 1);
  assert.equal(sonra.kayitlar[0].dosyaAdi, 'kayit-00.pdf');
});

test('sil ve hepsiniSil: dosyalar kalkar, dizin boşalır; yazımı süren kayıt da iptal edilir', async () => {
  const d = geciciDizin();
  const a = arsivOlustur({ veriDizini: d, anahtar: ANAHTAR, gunluk: sessiz });
  const r1 = await a.arsivle(sahte(1));
  const r2 = await a.arsivle(sahte(2));
  await a.bosalt();
  assert.equal(await a.sil(r1.id), true);
  assert.equal(await a.sil(r1.id), false);
  await assert.rejects(a.sil('gecersiz'), (e) => e.kod === 'gecersiz');
  assert.equal(a.varMi(r1.id), false);
  assert.equal(tumDosyalar(path.join(d, 'arsiv')).filter((f) => f.includes(r1.id)).length, 0);
  // Yazımı bitmemiş kayıt silinirse yazım iptal edilir, dosya kalmaz
  const r3 = await a.arsivle(sahte(3));
  assert.equal(await a.sil(r3.id), true);
  await a.bosalt();
  assert.equal(a.varMi(r3.id), false);
  assert.equal(tumDosyalar(path.join(d, 'arsiv')).filter((f) => f.includes(r3.id)).length, 0);
  // Hepsini sil
  await a.arsivle(sahte(4));
  await a.bosalt();
  assert.equal(await a.hepsiniSil(), 2);
  assert.equal(a.durum().adet, 0);
  assert.equal(a.durum().toplamBayt, 0);
  assert.equal(a.varMi(r2.id), false);
  assert.deepEqual(tumDosyalar(path.join(d, 'arsiv')).map((f) => path.basename(f)), ['dizin.json']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'arsiv', 'dizin.json'), 'utf8')).kayitlar, []);
});
