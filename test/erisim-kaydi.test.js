// Erişim kaydı dosyası (src/erisim-kaydi.js): kırpma, seyreltme, saklama süresiyle atomik budama,
// boyut tavanı ve /stats için sondan okuma. Geçici dizinde çalışır.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { erisimKaydiKur, UA_SINIRI, DOSYA_ADI_SINIRI, DOSYA_SAYISI_SINIRI } from '../src/erisim-kaydi.js';

const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-erisim-'));
after(() => fs.rmSync(dizin, { recursive: true, force: true }));
let sayac = 0;
const yeniDosya = () => path.join(dizin, `access-${++sayac}.jsonl`);
const satirlar = (dosya) => fs.readFileSync(dosya, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const GUN = 864e5;

test('User-Agent ve dosya adları kırpılır; dosya listesi sınırlıdır', () => {
  const dosya = yeniDosya();
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9, seyreltmeMs: 0 });
  k.ekle({ ts: new Date().toISOString(), tip: 'pdf', ip: '10.0.0.1', ua: 'U'.repeat(15000), adet: 1,
    dosyalar: Array.from({ length: 50 }, (_, i) => `${i}-${'d'.repeat(16000)}.pdf`) });
  const [s] = satirlar(dosya);
  assert.equal(s.ua.length, UA_SINIRI);
  assert.equal(s.dosyalar.length, DOSYA_SAYISI_SINIRI);
  assert.ok(s.dosyalar.every((d) => d.length === DOSYA_ADI_SINIRI));
  assert.ok(fs.statSync(dosya).size < 8 * 1024, 'satır birkaç KB ile sınırlı');
});

test('ziyaret ve bot satırları IP başına seyreltilir; diğer işlemler her zaman yazılır', () => {
  const dosya = yeniDosya();
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9, seyreltmeMs: 60e3 });
  const ts = new Date().toISOString();
  for (let i = 0; i < 500; i++) k.ekle({ ts, tip: 'ziyaret', ip: '10.0.0.1', ua: 'Mozilla' });
  for (let i = 0; i < 5; i++) k.ekle({ ts, tip: 'bot', ip: '10.0.0.1', ua: 'curl' });
  k.ekle({ ts, tip: 'ziyaret', ip: '10.0.0.2', ua: 'Mozilla' });
  for (let i = 0; i < 3; i++) k.ekle({ ts, tip: 'pdf', ip: '10.0.0.1', ua: 'Mozilla', adet: 1, dosyalar: [] });
  assert.deepEqual(satirlar(dosya).map((s) => `${s.tip}|${s.ip}`), [
    'ziyaret|10.0.0.1', 'bot|10.0.0.1', 'ziyaret|10.0.0.2', 'pdf|10.0.0.1', 'pdf|10.0.0.1', 'pdf|10.0.0.1',
  ]);
});

test('budama: saklama süresi dolan satırlar atılır, dosya atomik olarak yeniden yazılır', async () => {
  const dosya = yeniDosya();
  const simdi = Date.parse('2026-12-01T12:00:00Z');
  const eski = (gun) => new Date(simdi - gun * GUN).toISOString();
  const govde = [
    ...[400, 300, 181].map((g) => JSON.stringify({ ts: eski(g), tip: 'pdf', ip: '10.0.0.9', ua: 'x', dosyalar: ['kisi-adi.pdf'] })),
    '{bozuk satır',
    ...[179, 10, 0].map((g) => JSON.stringify({ ts: eski(g), tip: 'ziyaret', ip: `10.0.1.${g}`, ua: 'y' })),
  ].join('\n') + '\n';
  fs.writeFileSync(dosya, govde);
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9, seyreltmeMs: 0 });
  const sonuc = await k.buda(simdi);
  assert.equal(sonuc.atilan, 4, 'üç eski satır ve baştaki bozuk satır');
  assert.deepEqual(satirlar(dosya).map((s) => s.ip), ['10.0.1.179', '10.0.1.10', '10.0.1.0']);
  assert.ok(!fs.existsSync(`${dosya}.tmp`));
  assert.ok(!fs.readFileSync(dosya, 'utf8').includes('kisi-adi.pdf'));
  // Atılacak satır yoksa dosyaya dokunulmaz
  const once = fs.statSync(dosya).mtimeMs;
  assert.equal((await k.buda(simdi)).atilan, 0);
  assert.equal(fs.statSync(dosya).mtimeMs, once);
});

test('budama sürerken gelen satırlar kaybolmaz; boyut tavanı en eski satırları atar', async () => {
  const dosya = yeniDosya();
  const ts = new Date().toISOString();
  const satir = (i) => JSON.stringify({ ts, tip: 'pdf', ip: `10.0.${i >> 8}.${i & 255}`, ua: 'z'.repeat(200), adet: 1, dosyalar: [] });
  fs.writeFileSync(dosya, Array.from({ length: 20000 }, (_, i) => satir(i)).join('\n') + '\n');   // ~5 MB
  const boy = fs.statSync(dosya).size;
  const azami = Math.floor(boy / 2);
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: azami, seyreltmeMs: 0 });
  const p = k.buda();
  k.ekle({ ts, tip: 'geri-bildirim' });       // budama sürerken
  assert.equal(k.bekleyenSayisi(), 1);
  await p;
  const s = satirlar(dosya);
  assert.ok(fs.statSync(dosya).size <= azami, `${fs.statSync(dosya).size} > ${azami}`);
  assert.equal(s[s.length - 1].tip, 'geri-bildirim', 'bekleyen satır sona eklendi');
  assert.equal(s[s.length - 2].ip, '10.0.78.31', 'en yeni satırlar korunur (19999)');
  assert.ok(s.length > 5000 && s.length < 20000);
});

test('sondan okuma: sayfa ve toplam doğru; dosya baştan okunmaz, bozuk satır atlanır', () => {
  const dosya = yeniDosya();
  const ts = new Date().toISOString();
  const govde = Array.from({ length: 1234 }, (_, i) => (i === 1200 ? '{bozuk' : JSON.stringify({ ts, tip: 'ziyaret', ip: `s${i}` })));
  fs.writeFileSync(dosya, `\n${govde.join('\n')}\n\n`);
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9 });
  const ilk = k.sayfa(() => 0, 50);
  assert.equal(ilk.toplam, 1234);
  assert.deepEqual(ilk.rows.slice(0, 3).map((r) => r.ip), ['s1233', 's1232', 's1231']);
  const son = k.sayfa((t) => t - 4, 50);
  assert.deepEqual(son.rows.map((r) => r.ip), ['s3', 's2', 's1', 's0']);
  // Bozuk satır (s1200) atlanır, sayfa yine 50 satırla dolar
  const orta = k.sayfa(() => 30, 50);
  assert.equal(orta.rows.length, 50);
  assert.ok(!orta.rows.some((r) => r.ip === 's1200'));
  // Tavan: yalnızca son `tavan` satır sayılır
  assert.equal(k.sayfa(() => 0, 50, 100).toplam, 100);
  // Dosya yoksa boş
  assert.deepEqual(erisimKaydiKur({ dosya: yeniDosya(), saklamaGun: 1, azamiBayt: 1 }).sayfa(() => 0), { toplam: 0, rows: [] });
});

test('IPv6: ziyaret satırları /64 başına seyreltilir; satıra tam adres yazılır', () => {
  const dosya = yeniDosya();
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9, seyreltmeMs: 60e3 });
  const ts = new Date().toISOString();
  for (let i = 1; i <= 300; i++) k.ekle({ ts, tip: 'ziyaret', ip: `2001:db8:77:1::${i.toString(16)}`, ua: 'Mozilla' });
  k.ekle({ ts, tip: 'ziyaret', ip: '2001:db8:77:2::1', ua: 'Mozilla' });
  assert.deepEqual(satirlar(dosya).map((s) => s.ip), ['2001:db8:77:1::1', '2001:db8:77:2::1']);
});

test('farklı istemcilerden sel: ziyaret/bot satırları genel kovayla sınırlı; yazılmayanlar özet satırına geçer', () => {
  const dosya = yeniDosya();
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: 1e9, seyreltmeMs: 60e3, selHizi: 1, selKovasi: 5 });
  const ts = new Date().toISOString();
  for (let i = 0; i < 200; i++) k.ekle({ ts, tip: 'ziyaret', ip: `10.1.${i >> 8}.${i & 255}`, ua: 'Mozilla' });
  // PDF işleme satırı sel sınırına takılmaz; önceki selin özeti onunla birlikte yazılır
  k.ekle({ ts, tip: 'pdf', ip: '198.51.100.5', ua: 'Mozilla', adet: 1, dosyalar: ['a.pdf'] });
  const s = satirlar(dosya);
  assert.ok(s.filter((x) => x.tip === 'ziyaret').length <= 6, `${s.filter((x) => x.tip === 'ziyaret').length} ziyaret satırı`);
  const ozet = s.find((x) => x.tip === 'atlanan');
  assert.ok(ozet && ozet.sel >= 194, JSON.stringify(ozet));
  assert.equal(s[s.length - 1].tip, 'pdf');
});

test('boyut tavanı: önce bot, sonra ziyaret satırları atılır; PDF satırları korunur; dosya tavanı aşmaz', async () => {
  const dosya = yeniDosya();
  const ts = new Date().toISOString();
  const pdf = (i) => JSON.stringify({ ts, tip: 'pdf', ip: `198.51.100.${i}`, ua: 'x', adet: 1, dosyalar: [`MESRU-${i}.pdf`] });
  const ziyaret = (i) => JSON.stringify({ ts, tip: 'ziyaret', ip: `10.2.${i >> 8}.${i & 255}`, ua: 'z'.repeat(200) });
  const bot = (i) => JSON.stringify({ ts, tip: 'bot', ip: `10.3.${i >> 8}.${i & 255}`, ua: 'curl/8 ' + 'b'.repeat(200) });
  // En eskide meşru PDF satırları, ardından bot ve ziyaret seli
  const govde = [pdf(1), pdf(2), ...Array.from({ length: 3000 }, (_, i) => bot(i)), ...Array.from({ length: 3000 }, (_, i) => ziyaret(i)), pdf(3)];
  fs.writeFileSync(dosya, govde.join('\n') + '\n');
  const boy = fs.statSync(dosya).size;
  const azami = Math.floor(boy * 0.4);   // bot satırları (~%48) yetmez, ziyaretlerin bir kısmı da gider
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: azami, seyreltmeMs: 0, selHizi: 0 });
  // Tavan aşıkken ziyaret satırı yazılmaz; PDF satırı yazılır
  assert.equal(k.ekle({ ts, tip: 'ziyaret', ip: '10.9.9.9', ua: 'y' }), false);
  assert.equal(k.ekle({ ts, tip: 'pdf', ip: '198.51.100.4', ua: 'x', adet: 1, dosyalar: ['MESRU-4.pdf'] }), true);
  await k.buda();
  const s = satirlar(dosya);
  assert.ok(fs.statSync(dosya).size <= azami, `${fs.statSync(dosya).size} > ${azami}`);
  assert.deepEqual(s.filter((x) => x.tip === 'pdf').map((x) => x.dosyalar[0]), ['MESRU-1.pdf', 'MESRU-2.pdf', 'MESRU-3.pdf', 'MESRU-4.pdf'],
    'saklama süresindeki PDF satırları silinmez');
  assert.equal(s.filter((x) => x.tip === 'bot').length, 0, 'önce bot satırları atılır');
  const ziyaretler = s.filter((x) => x.tip === 'ziyaret');
  assert.ok(ziyaretler.length > 0 && ziyaretler.length < 3000);
  assert.equal(ziyaretler[ziyaretler.length - 1].ip, '10.2.11.183', 'en yeni ziyaretler kalır (2999)');
  // Budamadan sonra tavanın altında: ziyaret yeniden yazılır
  assert.equal(k.ekle({ ts, tip: 'ziyaret', ip: '10.9.9.8', ua: 'y' }), true);
});

test('boyut tavanı: öncelikli satırlar da tavanın %10 üstünde durur (disk dolmaz)', () => {
  const dosya = yeniDosya();
  const ts = new Date().toISOString();
  fs.writeFileSync(dosya, Array.from({ length: 1000 }, (_, i) => JSON.stringify({ ts, tip: 'pdf', ip: `10.4.${i >> 8}.${i & 255}`, ua: 'x'.repeat(100) })).join('\n') + '\n');
  const boy = fs.statSync(dosya).size;
  const k = erisimKaydiKur({ dosya, saklamaGun: 180, azamiBayt: Math.floor(boy / 1.2), seyreltmeMs: 0 });
  assert.equal(k.ekle({ ts, tip: 'pdf', ip: '10.9.9.9', ua: 'x', adet: 1, dosyalar: [] }), false);
  assert.equal(fs.statSync(dosya).size, boy);
});
