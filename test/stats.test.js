/**
 * Okuma kalitesi ve geri bildirim sayaçları (src/stats.js).
 * stats.js içe aktarılırken DATA_DIR'i okuduğu için geçici dizin ÖNCE
 * ayarlanır ve modül dinamik olarak yüklenir.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

let stats;
let dizin;
before(async () => {
  dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-stats-'));
  process.env.DATA_DIR = dizin;
  stats = await import('../src/stats.js');
});

test('recordOkuma: toplam, günlük, biçim ve uyarı sayaçları', () => {
  const once = stats.okumaOzeti(1);
  stats.recordOkuma({ bicim: 'webtapu', durum: 'tam', uyariKodlari: [], sayfa: 2, ocr: false, sureMs: 40 });
  stats.recordOkuma({ bicim: 'webtapu', durum: 'kismi', uyariKodlari: ['ipotek-okunamadi'], sayfa: 3, sureMs: 60 });
  stats.recordOkuma({ bicim: 'banka', durum: 'taranmis', uyariKodlari: ['metin-yok'], sayfa: 8, ocr: true, sureMs: 900 });
  const o = stats.okumaOzeti(1);
  assert.equal(o.toplam - once.toplam, 3);
  assert.equal(o.tam - once.tam, 1);
  assert.equal(o.kismi - once.kismi, 1);
  assert.equal(o.taranmis - once.taranmis, 1);
  assert.equal(o.ocr - once.ocr, 1);
  assert.equal(o.bicim.webtapu.toplam, 2);
  assert.equal(o.bicim.webtapu.kismi, 1);
  assert.equal(o.uyari['ipotek-okunamadi'], 1);
  const bugun = o.gunler[o.gunler.length - 1];
  assert.ok(bugun.tam >= 1 && bugun.kismi >= 1 && bugun.taranmis >= 1);
  assert.ok(o.enCokMs >= 900);
  // Yalnızca sorunlu okumalar listelenir; en yenisi başta
  assert.equal(o.sonSorunlar[0].durum, 'taranmis');
  assert.ok(o.sonSorunlar.every((e) => e.durum !== 'tam'));
});

test('recordOkuma içerik saklamaz, girdiyi sınırlar', () => {
  stats.recordOkuma({
    bicim: 'Web Tapu <script>', durum: 'bilinmeyen-durum',
    uyariKodlari: ['geçersiz kod!', 'ipotek-okunamadi'], sayfa: -5, sureMs: 1e12,
    dosyaAdi: 'gizli-belge.pdf', veri: { malik: 'AHMET ÖRNEK' },
  });
  const e = stats.okumaOzeti(1).sonSorunlar[0];
  assert.equal(e.durum, 'hata'); // bilinmeyen durum hata sayılır
  assert.equal(e.bicim, 'bilinmiyor');
  assert.deepEqual(e.uyariKodlari, ['ipotek-okunamadi']);
  assert.equal(e.sayfa, 0);
  assert.equal(e.sureMs, 600000);
  // Zaman damgası da yoktur: saate yuvarlı damga bile sessiz bir saatte o saatin tek "pdf" erişim
  // satırına (IP, tarayıcı, dosya adı) birebir bağlanıyordu
  assert.deepEqual(Object.keys(e).sort(), ['bicim', 'durum', 'ocr', 'sayfa', 'sureMs', 'uyariKodlari']);
});

test('son sorunlar listesi 100 ile sınırlı', () => {
  for (let i = 0; i < 130; i++) stats.recordOkuma({ bicim: 'webtapu', durum: 'bos', uyariKodlari: ['bolum-yok'] });
  assert.equal(stats.okumaOzeti(1).sonSorunlar.length, 100);
});

test('recordGeriBildirim: bölüm doğrulanır, not kırpılır ve temizlenir', () => {
  assert.throws(() => stats.recordGeriBildirim({ bolum: 'xyz', not: 'a' }), /Geçersiz bölüm/);
  stats.recordGeriBildirim({ bolum: 'ipotek', not: `  ilk satır\n\u0007ikinci   satır ${'x'.repeat(600)}`, bicim: 'webtapu' }, '::ffff:10.0.0.1', 'deneme');
  const gb = stats.okumaOzeti(1).geriBildirim;
  assert.equal(gb.bolum.ipotek, 1);
  const son = gb.son[0];
  assert.equal(son.bolum, 'ipotek');
  assert.equal(son.bicim, 'webtapu');
  assert.ok(son.not.startsWith('ilk satır ikinci satır'));
  assert.equal(son.not.length, 500);
  // Erişim kaydına not YAZILMAZ, yalnızca işlem; IP ve tarayıcı da yazılmaz (not ↔ IP eşleşmesin)
  const kayit = fs.readFileSync(path.join(dizin, 'access.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const gbKaydi = kayit.find((k) => k.tip === 'geri-bildirim');
  assert.ok(gbKaydi);
  assert.deepEqual(Object.keys(gbKaydi).sort(), ['tip', 'ts']);
  // Notun zaman damgası saate yuvarlıdır (erişim satırına milisaniyeyle bağlanmasın); sorunlu okumada damga yok
  assert.match(son.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/);
  assert.equal(stats.okumaOzeti(1).sonSorunlar[0].ts, undefined);
});

test('ziyaret: User-Agent kırpılır (erişim kaydı ve ziyaretçi tablosu); seyreltme', () => {
  const ua = 'Mozilla/5.0 ' + 'X'.repeat(15000);
  for (let i = 0; i < 50; i++) stats.recordVisit('::ffff:10.9.9.9', ua);
  const kayit = fs.readFileSync(path.join(dizin, 'access.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const ziyaretler = kayit.filter((k) => k.tip === 'ziyaret' && k.ip === '10.9.9.9');
  assert.equal(ziyaretler.length, 1, 'aynı IP dakikada bir satır');
  assert.equal(ziyaretler[0].ua.length, 300);
  assert.ok(stats.renderStatsPage({}).includes('10.9.9.9'));
  const s = JSON.parse(JSON.stringify(stats.snapshot()));
  assert.ok(s.totalVisits >= 50, 'sayaç her isteği sayar');
});

test('saklama süresi: eski erişim satırları, ziyaretçiler ve notlar budanır; zamansız sorun özetleri kalır', async () => {
  const dosya = path.join(dizin, 'access.jsonl');
  const eskiTs = new Date(Date.now() - (stats.SAKLAMA_GUN + 5) * 864e5).toISOString();
  // Eski bir satır dosyanın başına (zaman sırası) eklenir
  fs.writeFileSync(dosya, JSON.stringify({ ts: eskiTs, tip: 'pdf', ip: '10.7.7.7', ua: 'x', dosyalar: ['eski.pdf'] }) + '\n' + fs.readFileSync(dosya, 'utf8'));
  stats.recordVisit('10.8.8.8', 'Mozilla/5.0');
  // Ziyaretçinin son ziyareti saklama süresinden eski
  const gelecek = Date.now() + (stats.SAKLAMA_GUN + 1) * 864e5;
  const sonuc = await stats.kayitlariBuda(Date.now());
  assert.equal(sonuc.atilan, 1);
  const metin = fs.readFileSync(dosya, 'utf8');
  assert.ok(!metin.includes('eski.pdf'));
  assert.ok(metin.includes('10.8.8.8'), 'yeni satırlar durur');
  assert.ok(stats.renderStatsPage({}).includes('10.8.8.8'));
  // Saklama süresi geçince ziyaretçi tablosu ve ayrı tutulan kayıtlar da boşalır
  await stats.kayitlariBuda(gelecek);
  const html = stats.renderStatsPage({});
  assert.ok(!html.includes('10.8.8.8'), 'ziyaretçi tablosundan silinmeli');
  // Sorunlu okuma özetleri zamansız ve içeriksizdir: kimseye bağlanmaz, 100 ile sınırlı kalır
  assert.ok(stats.okumaOzeti(1).sonSorunlar.length > 0);
  assert.ok(stats.okumaOzeti(1).sonSorunlar.every((e) => e.ts === undefined));
  assert.equal(stats.okumaOzeti(1).geriBildirim.son.length, 0);
});

test('ziyaretçi tablosu IPv6 istemciyi /64 önekiyle tutar; erişim kaydına tam adres yazılır', () => {
  // Aynı /64 içinde dönen adresler tabloyu doldurup gerçek ziyaretçileri itemez
  for (let i = 1; i <= 40; i++) stats.recordVisit(`2001:db8:77:1::${i.toString(16)}`, 'Mozilla/5.0');
  const s = JSON.parse(JSON.stringify(stats.snapshot()));
  const html = stats.renderStatsPage({});
  assert.ok(html.includes('2001:db8:77:1::/64'), 'tabloda /64 öneki');
  assert.ok(!html.includes('2001:db8:77:1::28<'), 'tek tek adresler tabloya girmez');
  assert.ok(s.uniqueVisitors >= 1);
  const kayit = fs.readFileSync(path.join(dizin, 'access.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const v6 = kayit.filter((k) => k.tip === 'ziyaret' && String(k.ip).startsWith('2001:db8:77:1:'));
  assert.equal(v6.length, 1, 'erişim kaydı /64 başına seyreltilir');
  assert.equal(v6[0].ip, '2001:db8:77:1::1', 'tam adres yazılır');
});

test('eski stats.json’daki sorunlu okuma damgaları yüklemede atılır', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-stats-eski-'));
  fs.writeFileSync(path.join(d, 'stats.json'), JSON.stringify({ okuma: { sonSorunlar: [{ ts: '2026-12-01T14:00:00.000Z', durum: 'taranmis', sayfa: 2 }, null] } }));
  const eskiDizin = process.env.DATA_DIR;
  process.env.DATA_DIR = d;
  try {
    const m = await import(`../src/stats.js?eski=${Date.now()}`);
    assert.deepEqual(m.okumaOzeti(1).sonSorunlar, [{ durum: 'taranmis', sayfa: 2 }]);
  } finally {
    process.env.DATA_DIR = eskiDizin;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('panel: okuma kalitesi kartı, tablolar ve HTML kaçışı', () => {
  stats.recordGeriBildirim({ bolum: 'diger', not: '<img src=x onerror=alert(1)>', bicim: 'webtapu' });
  const html = stats.renderStatsPage({});
  assert.match(html, /Okuma Kalitesi/);
  assert.match(html, /Son Sorunlu Okumalar/);
  assert.match(html, /Hatalı Okuma Bildirimleri/);
  assert.match(html, /İpotek başlığı var, ipotek okunamadı/);
  assert.ok(!html.includes('<img src=x'), 'not kaçışlanmalı');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('geri bildirim: arşiv kimliği ve "o anda arşivde var mıydı" saklanır; kimlik listesiyle bulunur', () => {
  stats.recordGeriBildirim({ bolum: 'tapu', not: 'var olan', arsivId: 'amxg52pqsc37e2f5e', arsivVardi: true });
  stats.recordGeriBildirim({ bolum: 'tapu', not: 'uydurma', arsivId: 'a0000000000000000', arsivVardi: false });
  stats.recordGeriBildirim({ bolum: 'tapu', not: 'kotu', arsivId: '../x', arsivVardi: true });
  const l = stats.geriBildirimListesi({ boyut: 3 }).kayitlar;
  assert.deepEqual(l.map((k) => [k.not, k.arsivId, k.arsivVardi]), [
    ['kotu', undefined, undefined], ['uydurma', 'a0000000000000000', false], ['var olan', 'amxg52pqsc37e2f5e', true],
  ]);
  assert.deepEqual(stats.geriBildirimleriBul(['amxg52pqsc37e2f5e', 'a0000000000000000']).map((k) => k.not).sort(), ['uydurma', 'var olan']);
  assert.deepEqual(stats.geriBildirimleriBul('amxg52pqsc37e2f5e').map((k) => k.not), ['var olan']);
  assert.deepEqual(stats.geriBildirimleriBul(['../x']), []);
});

// Son test: erişim kaydını sonda boşaltır
test('erişim kaydı: dosya adı yazılmaz; bakım eski adları ayıklar, 2 yılı geçen kayıt ve ziyaretçileri siler, dosya 0600', () => {
  const dosya = path.join(dizin, 'access.jsonl');
  const satirlar = () => fs.readFileSync(dosya, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  stats.recordParse(2, '::ffff:10.0.0.2', 'Mozilla/5.0', ['amxg52pqsc37e2f5e', 'gizli-ad.pdf', 'amxg52pqsc37e2f5e', 'amxg52pqsc37e2f5f']);
  const son = satirlar().at(-1);
  assert.deepEqual(son.arsiv, ['amxg52pqsc37e2f5e', 'amxg52pqsc37e2f5f']);
  assert.equal(son.adet, 2);
  assert.ok(!('dosyalar' in son));
  assert.ok(!fs.readFileSync(dosya, 'utf8').includes('gizli-ad'));
  // Eski sürümden kalanlar: düz dosya adı ve 2 yıldan eski bir satır
  const once = (gun) => new Date(Date.now() - gun * 86400000).toISOString();
  fs.appendFileSync(dosya, `${JSON.stringify({ ts: once(1), tip: 'pdf', ip: '10.0.0.4', ua: 'x', adet: 1, dosyalar: ['Malik Adi Ada 12.pdf'] })}\n`);
  fs.appendFileSync(dosya, `${JSON.stringify({ ts: once(stats.ERISIM_KAYDI_GUN + 5), tip: 'ziyaret', ip: '10.0.0.5', ua: 'x' })}\n`);
  fs.chmodSync(dosya, 0o644);
  stats.recordVisit('10.0.0.9', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120');
  const oncekiAdet = satirlar().length;
  const r = stats.erisimKaydiBakimi(Date.now());
  assert.deepEqual(r, { silinen: 1, ayiklanan: 1, ziyaretci: 0 });
  const kalan = satirlar();
  assert.equal(kalan.length, oncekiAdet - 1);
  assert.ok(!fs.readFileSync(dosya, 'utf8').includes('Malik Adi'));
  assert.ok(!kalan.some((k) => k.ip === '10.0.0.5'));
  assert.ok(kalan.some((k) => k.ip === '10.0.0.4' && k.adet === 1 && !('dosyalar' in k)));
  assert.equal(fs.statSync(dosya).mode & 0o777, 0o600);
  // İkinci çalıştırma: yapılacak iş yok (dosya yeniden yazılmaz)
  const mtime = fs.statSync(dosya).mtimeMs;
  assert.deepEqual(stats.erisimKaydiBakimi(Date.now()), { silinen: 0, ayiklanan: 0, ziyaretci: 0 });
  assert.equal(fs.statSync(dosya).mtimeMs, mtime);
  // 2 yıl sonra: hepsi silinir, IP bazında ziyaretçi sayaçları da
  const sonra = stats.erisimKaydiBakimi(Date.now() + (stats.ERISIM_KAYDI_GUN + 1) * 86400000);
  assert.equal(sonra.silinen, kalan.length);
  assert.ok(sonra.ziyaretci >= 1);
  assert.equal(fs.readFileSync(dosya, 'utf8'), '');
  assert.equal(stats.trafikOzeti().ziyaretciler.toplam, 0);
});
