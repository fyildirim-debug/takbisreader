/**
 * Yönetim API'si tümleşik testi: gerçek sunucu süreci (arşiv açık, ADMIN_SIFRE_OZETI
 * tanımlı), boş bir bağlantı noktası ve geçici veri dizini. /api/parse'ın arsivId'si,
 * yetkisiz erişim, /stats yönlendirmesi, liste/süzgeç, ayrıntı, PDF, yeniden okuma ve
 * kimlikle hizalı fark, geçersiz kimlik, geri bildirim bağlantısı, özet, trafik,
 * denetim, silme ve arşivi temizleme. Ayrıca anahtarsız sunucu (arşiv kapalı, site
 * çalışır, STATS_PASS ile giriş), /admin HTML yönlendirmesinin atlatılamaması (yüzde
 * kodlu yollar dahil), erişim kaydında dosya adı bulunmaması (eskileri açılışta ayıklanır).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { once } from 'events';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { arsivOlustur, KIMLIK_RE } from '../src/arsiv.js';
import { sifreOzetiUret, oturumYoneticisi, ADMIN_CSP } from '../src/admin/oturum.js';
import { denetimOlustur } from '../src/admin/denetim.js';
import { belgeOku } from '../src/belge/index.js';
import { sonucSatirlari } from '../src/belge/coklu.js';
import { okumaDurumu } from '../src/belge/okuma-durumu.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fikstur = (ad) => fs.readFileSync(path.join(KOK, 'test', 'fixtures', ad));
const ANAHTAR = crypto.randomBytes(32).toString('base64');
const SIFRE = `Api-Test-${crypto.randomBytes(6).toString('hex')}-9!`;
const OZET = sifreOzetiUret(SIFRE, { N: 2 ** 14 });
const TURKCE_AD = 'Tapu Kaydı — Örnek İşyeri.pdf';
const sessiz = () => {};
const geciciler = [];
const kapatilacak = [];

const bosPort = () => new Promise((coz) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => coz(port)); });
});

async function sunucuAc(veriDizini, ortamEk) {
  const port = await bosPort();
  const ortam = { ...process.env, PORT: String(port), DATA_DIR: veriDizini, TRUST_PROXY: '0', ...ortamEk };
  for (const k of ['STATS_USER', 'STATS_PASS', 'ADMIN_SIFRE_OZETI', 'PDF_ARSIV_ANAHTARI', 'ARSIV_SAKLAMA_GUN', 'ARSIV_AZAMI_MB']) {
    if (!(k in ortamEk)) delete ortam[k];
  }
  const surec = spawn(process.execPath, ['src/server.js'], { cwd: KOK, env: ortam, stdio: ['ignore', 'pipe', 'pipe'] });
  kapatilacak.push(surec);
  let cikti = '';
  surec.stdout.on('data', (d) => { cikti += d; });
  await new Promise((coz, red) => {
    const zaman = setTimeout(() => red(new Error('sunucu 15 sn içinde açılmadı')), 15000);
    surec.stdout.on('data', (d) => { if (String(d).includes('çalışıyor')) { clearTimeout(zaman); coz(); } });
    surec.on('exit', (k) => { clearTimeout(zaman); red(new Error(`sunucu kapandı (${k})`)); });
  });
  return { taban: `http://127.0.0.1:${port}`, cikti: () => cikti };
}

async function oku(ad, dosyaAdi = ad) {
  const buffer = fikstur(ad);
  const okunan = await belgeOku(buffer);
  const satirlar = sonucSatirlari(okunan, { dosyaAdi, dosyaSira: 0 });
  return { buffer, dosyaAdi, satirlar, durumlar: satirlar.map((r) => okumaDurumu(r, null)), sureMs: 20 };
}

let taban, veriDizini, cerez, tohumId, tohumVeri;
const kimlikler = {};
const ESKI_AD = 'Eski Surum Malik Adi 101-7.pdf';

before(async () => {
  veriDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-admin-api-'));
  geciciler.push(veriDizini);
  // Eski motorun okuması gibi duran bir arşiv kaydı: ilk ipotek okunamamış, ada/parsel
  // yanlış okunmuş. Yeniden okuma farkı kayıtları kimlikle hizalamalı: ikinci ipotek
  // "değişti" görünmemeli.
  const g = await oku('webtapu-ipotek-iki.pdf', 'eski-motor-okumasi.pdf');
  tohumVeri = structuredClone(g.satirlar[0].veri);
  const veri = structuredClone(tohumVeri);
  veri.ipotekler.shift();
  veri.tapuKayit.adaParsel = '999/99';
  const a = arsivOlustur({ veriDizini, anahtar: Buffer.from(ANAHTAR, 'base64'), gunluk: sessiz });
  tohumId = (await a.arsivle({ ...g, satirlar: [{ ...g.satirlar[0], veri }] })).id;
  await a.bosalt();
  await a.kaydet();
  // Eski sürümün erişim kaydı: dosya adını düz yazmıştı; bir satır da 2 yıldan eski (silinmeli)
  const once = (gun) => new Date(Date.now() - gun * 86400000).toISOString();
  fs.writeFileSync(path.join(veriDizini, 'access.jsonl'), [
    { ts: once(800), tip: 'ziyaret', ip: '10.0.0.80', ua: 'Mozilla/5.0' },
    { ts: once(3), tip: 'pdf', ip: '10.0.0.3', ua: 'Mozilla/5.0', adet: 1, dosyalar: [ESKI_AD] },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n', { mode: 0o644 });
  ({ taban } = await sunucuAc(veriDizini, { PDF_ARSIV_ANAHTARI: ANAHTAR, ADMIN_SIFRE_OZETI: OZET }));
});

after(async () => {
  // Süreç kapanırken sayaçları ve arşiv dizinini diske yazar: silmeden önce çıkmasını bekle
  await Promise.all(kapatilacak.map((s) => new Promise((coz) => {
    if (s.exitCode !== null || s.signalCode !== null) return coz();
    s.once('exit', coz);
    s.kill('SIGTERM');
  })));
  for (const d of geciciler) fs.rmSync(d, { recursive: true, force: true });
});

const al = (yol, basliklar = {}) => fetch(`${taban}${yol}`, { headers: { Cookie: cerez, ...basliklar }, redirect: 'manual' });
const json = async (yol) => {
  const r = await al(yol);
  assert.equal(r.status, 200, `${yol} → ${r.status}`);
  return r.json();
};
const degistir = (yontem, yol, govde) => fetch(`${taban}${yol}`, {
  method: yontem,
  headers: { Cookie: cerez, 'X-Admin': '1', ...(govde ? { 'Content-Type': 'application/json' } : {}) },
  body: govde ? JSON.stringify(govde) : undefined,
});

async function yukle(dosyalar) {
  const fd = new FormData();
  for (const [ad, bayt] of dosyalar) fd.append('files', new Blob([bayt], { type: 'application/pdf' }), ad);
  const r = await fetch(`${taban}/api/parse`, { method: 'POST', body: fd });
  assert.equal(r.status, 200);
  return (await r.json()).sonuclar;
}

test('yetkisiz: /api/admin/* 401; /admin oturumsuz → /admin/giris; /stats → /admin#/trafik', async () => {
  const stats = await fetch(`${taban}/stats`, { redirect: 'manual' });
  assert.equal(stats.status, 302);
  assert.equal(stats.headers.get('location'), '/admin#/trafik');
  const admin = await fetch(`${taban}/admin`, { redirect: 'manual' });
  assert.equal(admin.status, 302);
  assert.equal(admin.headers.get('location'), '/admin/giris');
  for (const yol of ['/api/admin/oturum', '/api/admin/ozet', '/api/admin/belgeler', `/api/admin/belgeler/${tohumId}`,
    `/api/admin/belgeler/${tohumId}/pdf`, '/api/admin/geri-bildirimler', '/api/admin/trafik', '/api/admin/denetim', '/api/admin/olmayan']) {
    const r = await fetch(`${taban}${yol}`);
    assert.equal(r.status, 401, yol);
    assert.equal(r.headers.get('cache-control'), 'no-store', yol);
    assert.match((await r.json()).error, /Oturum gerekli/);
  }
  // Yüzde kodlu yollar (statik sunucu yolu çözer: /%61dmin/ → /admin/) panel HTML'ini sızdırmaz
  const panel = fs.readFileSync(path.join(KOK, 'public', 'admin', 'index.html'), 'utf8');
  for (const yol of ['/%61dmin/', '/%61dmin/index', '/%61dmin/index.html', '/admin%2Findex', '/admin%2fgiris', '/%41DMIN/', '/%61dmin/admin.js']) {
    const r = await fetch(`${taban}${yol}`, { redirect: 'manual' });
    const govde = await r.text();
    assert.ok(r.status === 404 || (r.status === 302 && r.headers.get('location') === '/admin/giris'), `${yol} → ${r.status}`);
    assert.ok(!govde.includes('<main class="icerik"') && govde !== panel, `${yol} panel HTML'ini döndürmemeli`);
  }
  // Oturumsuz silme: önce CSRF, sonra oturum
  assert.equal((await fetch(`${taban}/api/admin/belgeler/${tohumId}`, { method: 'DELETE' })).status, 403);
  assert.equal((await fetch(`${taban}/api/admin/belgeler/${tohumId}`, { method: 'DELETE', headers: { 'X-Admin': '1' } })).status, 401);

  const g = await fetch(`${taban}/api/admin/giris`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify({ sifre: SIFRE }),
  });
  assert.equal(g.status, 204);
  cerez = g.headers.get('set-cookie').split(';')[0];
  const o = await json('/api/admin/oturum');
  assert.equal(o.giris, true);
  assert.equal(o.sifreKaynagi, 'ozet');
  assert.equal(o.arsiv.acik, true);
  assert.equal(o.arsiv.neden, null);
  assert.equal(o.arsiv.adet, 1, 'açılışta dizin yüklendi');
  assert.equal(o.arsiv.saklamaGun, 30);
  assert.equal(o.arsiv.azamiMB, 4096);
  assert.equal(o.sozluk.uyarilar['metin-yok'], 'Metin katmanı yok (taranmış)');
  assert.equal(o.sozluk.bicimler.webtapu, 'Web Tapu (TKGM)');
});

test('/api/parse: her sonuçta arsivId; çok kayıtlı PDF’in kayıtları aynı kimliği taşır; okunamayan dosya da arşivlenir; aynı PDF yeni dosya yazmaz, yükleyene ilk kaydın kimliği verilmez', async () => {
  const sonuclar = await yukle([
    [TURKCE_AD, fikstur('webtapu-ipotek-bir.pdf')],
    ['kurum-toki-uc-kayit.pdf', fikstur('kurum-toki-uc-kayit.pdf')],
    ['taranmis-webtapu-kat-irtifaki.pdf', fikstur('taranmis-webtapu-kat-irtifaki.pdf')],
    ['bozuk.pdf', Buffer.from('bu bir PDF değil')],
  ]);
  assert.equal(sonuclar.length, 6);
  for (const s of sonuclar) assert.match(s.arsivId, KIMLIK_RE, s.dosyaAdi);
  const toki = sonuclar.filter((s) => s.dosyaAdi.startsWith('kurum-toki-uc-kayit.pdf — kayıt'));
  assert.equal(toki.length, 3);
  assert.equal(new Set(toki.map((s) => s.arsivId)).size, 1, 'çok kayıtlı PDF tek arşiv kaydıdır');
  assert.equal(new Set(sonuclar.map((s) => s.arsivId)).size, 4);
  const bozuk = sonuclar.find((s) => s.dosyaAdi === 'bozuk.pdf');
  assert.equal(bozuk.basarili, false);
  assert.match(bozuk.arsivId, KIMLIK_RE);
  kimlikler.turkce = sonuclar[0].arsivId;
  kimlikler.toki = toki[0].arsivId;
  kimlikler.taranmis = sonuclar.find((s) => s.dosyaAdi === 'taranmis-webtapu-kat-irtifaki.pdf').arsivId;
  kimlikler.bozuk = bozuk.arsivId;
  // Aynı PDF iki ayrı istekte: yeni dosya yazılmaz; ikinci yükleyen kendi yükleme kimliğini alır
  // (ilk kaydın kimliği ilk yükleme zamanını taşır, başkasına verilmez) ve kimlik asıl kayda çözülür
  const [ilk] = await yukle([['webtapu-sade-satis.pdf', fikstur('webtapu-sade-satis.pdf')]]);
  const [ikinci] = await yukle([['yeniden-adlandirilmis.pdf', fikstur('webtapu-sade-satis.pdf')]]);
  assert.match(ikinci.arsivId, KIMLIK_RE);
  assert.notEqual(ikinci.arsivId, ilk.arsivId);
  const zaman = (id) => parseInt(id.slice(1, -8), 36);
  assert.ok(zaman(ikinci.arsivId) >= zaman(ilk.arsivId));
  assert.equal((await json(`/api/admin/belgeler/${ikinci.arsivId}`)).id, ilk.arsivId);
  kimlikler.sade = ilk.arsivId;
  kimlikler.sadeIkinci = ikinci.arsivId;
});

test('liste: kayıtlar, süzgeçler, sıralama ve arama; uyarı ve biçim adları Türkçe', async () => {
  const l = await json('/api/admin/belgeler');
  assert.equal(l.toplam, 6);
  assert.equal(l.sayfa, 1);
  assert.equal(l.boyut, 50);
  const byId = Object.fromEntries(l.kayitlar.map((k) => [k.id, k]));
  assert.equal(byId[kimlikler.turkce].dosyaAdi, TURKCE_AD);
  assert.equal(byId[kimlikler.sade].yuklemeSayisi, 2);
  assert.equal(byId[kimlikler.toki].kayitSayisi, 3);
  assert.equal(byId[kimlikler.toki].bicimAdi, 'TOKİ TAKBİS kurum raporu');
  assert.deepEqual(byId[kimlikler.taranmis].uyarilar, [{ kod: 'metin-yok', ad: 'Metin katmanı yok (taranmış)' }]);
  assert.equal(byId[kimlikler.bozuk].durum, 'hata');
  assert.deepEqual(Object.keys(byId[tohumId]).sort(), [
    'ay', 'bicim', 'bicimAdi', 'boyut', 'diskBayt', 'dosyaAdi', 'durum', 'id', 'kayitSayisi', 'sayfaSayisi', 'sha256',
    'sonYukleme', 'sureMs', 't', 'uyariKodlari', 'uyarilar', 'yuklemeSayisi',
  ]);
  const idler = async (q) => (await json(`/api/admin/belgeler?${q}`)).kayitlar.map((k) => k.id);
  assert.deepEqual(await idler('durum=taranmis'), [kimlikler.taranmis]);
  assert.deepEqual((await idler('durum=taranmis,hata')).sort(), [kimlikler.taranmis, kimlikler.bozuk].sort());
  assert.deepEqual(await idler('bicim=kurum-toki'), [kimlikler.toki]);
  assert.deepEqual(await idler('kod=istisna'), [kimlikler.bozuk]);
  assert.deepEqual(await idler(`ara=${encodeURIComponent('örnek işyeri')}`), [kimlikler.turkce]);
  assert.deepEqual(await idler('ara=TOKI'), [kimlikler.toki]);
  assert.equal((await idler('sira=buyuk'))[0], kimlikler.taranmis);
  assert.equal((await idler('sira=eski'))[0], tohumId);
  const sayfa = await json('/api/admin/belgeler?boyut=4&sayfa=2');
  assert.equal(sayfa.kayitlar.length, 2);
  assert.equal(sayfa.sayfa, 2);
  const bugun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  assert.equal((await json(`/api/admin/belgeler?bas=${bugun}&son=${bugun}`)).toplam, 6);
  assert.equal((await json('/api/admin/belgeler?son=2020-01-01')).toplam, 0);
});

test('ayrıntı: dosyaAdi, sonuclar, motor; erişim denetim kaydına yazılır', async () => {
  const a = await json(`/api/admin/belgeler/${kimlikler.toki}`);
  assert.equal(a.id, kimlikler.toki);
  assert.equal(a.dosyaAdi, 'kurum-toki-uc-kayit.pdf');
  assert.match(a.motor, /^\d+\.\d+\.\d+/);
  assert.equal(a.sonuclar.length, 3);
  assert.deepEqual(a.sonuclar.map((s) => s.kayit.sira), [1, 2, 3]);
  assert.equal(a.sonuclar[1].dosyaAdi, 'kurum-toki-uc-kayit.pdf — kayıt 2/3');
  assert.deepEqual(a.sonuclar[0].okuma, { durum: 'tam', bicim: 'kurum-toki', uyariKodlari: [] });
  assert.ok(a.sonuclar[0].veri.tapuKayit);
  assert.deepEqual(a.geriBildirimler, []);
  const b = await json(`/api/admin/belgeler/${kimlikler.bozuk}`);
  assert.equal(b.sonuclar[0].veri, null);
  assert.equal(typeof b.sonuclar[0].hata, 'string');
  const d = await json('/api/admin/denetim?olay=ayrinti');
  assert.ok(d.kayitlar.some((k) => k.id === kimlikler.toki && k.olay === 'ayrinti' && k.ip === '127.0.0.1'));
});

test('PDF: inline ve ek olarak; RFC 5987 Türkçe dosya adı; baytlar yüklenenle aynı; her erişim denetimde', async () => {
  const r = await al(`/api/admin/belgeler/${kimlikler.turkce}/pdf`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('content-disposition'),
    `inline; filename="Tapu Kaydi _ Ornek Isyeri.pdf"; filename*=UTF-8''${encodeURIComponent(TURKCE_AD)}`);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(fikstur('webtapu-ipotek-bir.pdf')));
  const ek = await al(`/api/admin/belgeler/${kimlikler.turkce}/pdf?indir=1`);
  assert.match(ek.headers.get('content-disposition'), /^attachment; filename="Tapu Kaydi _ Ornek Isyeri\.pdf"; filename\*=UTF-8''/);
  await ek.arrayBuffer();
  const d = await json('/api/admin/denetim');
  const olaylar = d.kayitlar.filter((k) => k.id === kimlikler.turkce).map((k) => k.olay);
  assert.deepEqual(olaylar, ['pdf-indir', 'pdf-goruntule'], 'en yeni başta');
});

test('yeniden oku: güncel motorla okur; fark kayıtları kimlikle hizalar (başa eklenen ipotek ötekileri değişmiş göstermez)', async () => {
  const r = await degistir('POST', `/api/admin/belgeler/${tohumId}/yeniden-oku`);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.sonuclar.length, 1);
  assert.equal(j.sonuclar[0].veri.ipotekler.length, 2);
  const ozet = j.fark.map((f) => `${f.kayit} ${f.tur} ${f.yol}`);
  assert.deepEqual(ozet, ['1 eklenen ipotekler[0]', '1 degisen tapuKayit.adaParsel']);
  const ipotek = j.fark[0];
  assert.equal(ipotek.sinif, 'eklenen-kayit');
  assert.equal(ipotek.eski, null);
  assert.equal(ipotek.yeni.yevmiye, tohumVeri.ipotekler[0].yevmiye);
  assert.equal(ipotek.yeni.kaynak, undefined, 'kaynak kutuları farka girmez');
  assert.match(ipotek.kimlik, /yev /);
  const ada = j.fark[1];
  assert.deepEqual([ada.eski, ada.yeni], ['999/99', tohumVeri.tapuKayit.adaParsel]);
  assert.equal(typeof j.ozet, 'string');
  assert.match(j.ozet, /2 fark: 1 değişen, 1 eklenen, 0 kalkan/);
  assert.deepEqual(j.sayim, { eklenen: 1, kalkan: 0, degisen: 1 });
  assert.deepEqual(j.durum, { eski: 'tam', yeni: 'tam' });
  // Aynı motorla okunmuş belge: fark yok
  const ayni = await (await degistir('POST', `/api/admin/belgeler/${kimlikler.toki}/yeniden-oku`)).json();
  assert.deepEqual(ayni.fark, []);
  assert.match(ayni.ozet, /^Fark yok/);
  // X-Admin olmadan 403
  assert.equal((await fetch(`${taban}/api/admin/belgeler/${tohumId}/yeniden-oku`, { method: 'POST', headers: { Cookie: cerez } })).status, 403);
  assert.ok((await json('/api/admin/denetim?olay=yeniden-oku')).kayitlar.length >= 2);
});

test('geçersiz kimlik 400 (yol enjeksiyonu yok), olmayan kimlik 404', async () => {
  // (%2e%2e burada denenmez: istemcinin URL ayrıştırıcısı onu ".." sayıp yolu kendisi kısaltır)
  for (const kotu of ['..%2F..%2Fetc%2Fpasswd', 'a123', 'A' + 'b'.repeat(16), `${tohumId}x`, 'a%00mxg1zwxf00000000']) {
    const r = await al(`/api/admin/belgeler/${kotu}`);
    assert.equal(r.status, 400, kotu);
    assert.equal((await r.json()).error, 'Geçersiz belge kimliği.');
    assert.equal((await al(`/api/admin/belgeler/${kotu}/pdf`)).status, 400, `${kotu}/pdf`);
  }
  const yok = 'amxg1zwxf00000000';
  assert.equal((await al(`/api/admin/belgeler/${yok}`)).status, 404);
  assert.equal((await al(`/api/admin/belgeler/${yok}/pdf`)).status, 404);
  assert.equal((await degistir('DELETE', `/api/admin/belgeler/${yok}`)).status, 404);
  assert.equal((await degistir('POST', `/api/admin/belgeler/${yok}/yeniden-oku`)).status, 404);
});

test('geri bildirim: arsivId saklanır, panelde listelenir ve belgeye bağlanır; geçersiz arsivId 400', async () => {
  const gonder = (govde) => fetch(`${taban}/api/geri-bildirim`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde),
  });
  assert.equal((await gonder({ bolum: 'ipotek', not: 'ipotek eksik okundu', bicim: 'webtapu', arsivId: kimlikler.taranmis })).status, 200);
  assert.equal((await gonder({ bolum: 'malik', not: 'arsivsiz not' })).status, 200);
  // Uç herkese açık: hiç var olmamış kimlik de kabul edilir, ama "vardı" diye işaretlenmez
  assert.equal((await gonder({ bolum: 'tapu', not: 'uydurma kimlik', arsivId: 'a0000000000000000' })).status, 200);
  // Aynı PDF'in ikinci yüklemesinin kimliğiyle gelen not asıl belgeye bağlanır
  assert.equal((await gonder({ bolum: 'tapu', not: 'ikinci yükleyenin notu', arsivId: kimlikler.sadeIkinci })).status, 200);
  assert.equal((await gonder({ bolum: 'malik', arsivId: '../../etc' })).status, 400);
  assert.equal((await gonder({ bolum: 'malik', arsivId: 12345 })).status, 400);
  const l = await json('/api/admin/geri-bildirimler');
  assert.equal(l.toplam, 4);
  assert.equal(l.tumu, 4);
  const not = (metin) => l.kayitlar.find((k) => k.not === metin);
  assert.deepEqual(Object.keys(not('ipotek eksik okundu')).sort(), ['arsivId', 'arsivVar', 'arsivVardi', 'bicim', 'bolum', 'not', 't']);
  assert.equal(not('ipotek eksik okundu').arsivId, kimlikler.taranmis);
  assert.equal(not('ipotek eksik okundu').arsivVar, true);
  assert.equal(not('ipotek eksik okundu').arsivVardi, true);
  assert.equal(not('arsivsiz not').arsivId, undefined);
  assert.deepEqual([not('uydurma kimlik').arsivVar, not('uydurma kimlik').arsivVardi], [false, false]);
  assert.deepEqual([not('ikinci yükleyenin notu').arsivVar, not('ikinci yükleyenin notu').arsivVardi], [true, true]);
  const a = await json(`/api/admin/belgeler/${kimlikler.taranmis}`);
  assert.deepEqual(a.geriBildirimler.map((g) => g.not), ['ipotek eksik okundu']);
  const sade = await json(`/api/admin/belgeler/${kimlikler.sade}`);
  assert.deepEqual(sade.geriBildirimler.map((g) => g.not), ['ikinci yükleyenin notu']);
  assert.ok(!('takma' in sade), 'yükleme kimlikleri yanıta girmez');
});

test('özet: KPI, günlük seri, dönemin biçim ve uyarı dağılımı (Türkçe adlarla), son sorunlu belgeler', async () => {
  const o = await json('/api/admin/ozet?gun=7');
  // 6 PDF okundu (tohum kaydı okunmadı, doğrudan arşive yazıldı): 4 tam, 1 taranmış, 1 hata
  assert.equal(o.kpi.bugun, 6);
  assert.equal(o.kpi.hafta, 6);
  assert.equal(o.kpi.ay, 6);
  assert.ok(Math.abs(o.kpi.tamOrani - 4 / 6) < 1e-9);
  assert.ok(o.kpi.ortSureMs >= 0);
  assert.equal(o.kpi.geriBildirim, 4);
  assert.equal(o.kpi.arsivAdet, 6);
  assert.ok(o.kpi.arsivBayt > 0);
  assert.equal(o.gunluk.length, 7);
  assert.deepEqual(o.gunluk.at(-1), { tarih: o.gunluk.at(-1).tarih, pdf: 6, tam: 4, kismi: 0, bos: 0, taranmis: 1, hata: 1, ocr: 0 });
  assert.deepEqual(o.bicimler.map((b) => [b.bicim, b.adet]), [['webtapu', 3], ['bilinmiyor', 2], ['kurum-toki', 1]]);
  assert.equal(o.bicimler[0].ad, 'Web Tapu (TKGM)');
  assert.deepEqual(o.uyarilar, [
    { kod: 'istisna', ad: 'Okuma hatası (istisna)', adet: 1 },
    { kod: 'metin-yok', ad: 'Metin katmanı yok (taranmış)', adet: 1 },
  ]);
  assert.deepEqual(o.sonSorunlular.map((k) => k.id).sort(), [kimlikler.taranmis, kimlikler.bozuk].sort());
  assert.ok(o.sonSorunlular.every((k) => 'dosyaAdi' in k && k.durum !== 'tam'));
  // Grafik sayıları okuma sayısıdır (sade PDF iki kez okundu); arşiv sayımı tekil belgelerdir
  assert.equal(o.arsivSayim.toplam, 6);
  assert.deepEqual(o.arsivSayim.durum, { tam: 4, taranmis: 1, hata: 1 });
  assert.equal(o.arsivSayim.bicim.webtapu, 3, 'tohum + Türkçe adlı + sade (iki yüklemesi tek kayıt)');
  assert.equal(o.arsivSayim.kod['metin-yok'], 1);
});

test('trafik ve denetim: eski /stats verisi JSON olarak; denetim sayfalı, en yeni başta', async () => {
  const t = await json('/api/admin/trafik?gun=3');
  assert.equal(t.gunluk.length, 3);
  assert.equal(t.ozet.islenenPdf, 5, '6 dosyadan 5’i okundu');
  assert.equal(t.ozet.bugunPdf, 5);
  assert.equal(t.erisim.sayfa, 1);
  assert.ok(t.erisim.toplam >= 5);
  // Erişim kaydında dosya adı yok; yalnız arşiv kimliği. Ad yalnız panelde, arşivden çözülür
  const pdfKaydi = t.erisim.kayitlar.find((k) => k.tip === 'pdf' && k.belgeler?.some((b) => b.dosyaAdi === TURKCE_AD));
  assert.ok(pdfKaydi);
  assert.equal(pdfKaydi.ip, '127.0.0.1');
  assert.equal(typeof pdfKaydi.tarayici, 'string');
  assert.equal(pdfKaydi.dosyalar, undefined);
  assert.ok(pdfKaydi.arsiv.includes(kimlikler.turkce));
  assert.deepEqual(pdfKaydi.belgeler.find((b) => b.id === kimlikler.turkce), { id: kimlikler.turkce, kimlik: kimlikler.turkce, var: true, dosyaAdi: TURKCE_AD });
  // İkinci yükleyenin kaydı kendi kimliğini taşır, belge asıl kayda bağlanır
  const ikinci = t.erisim.kayitlar.find((k) => k.arsiv?.includes(kimlikler.sadeIkinci));
  assert.deepEqual(ikinci.belgeler[0], { id: kimlikler.sadeIkinci, kimlik: kimlikler.sade, var: true, dosyaAdi: 'webtapu-sade-satis.pdf' });
  // Diskte: hiçbir satırda dosya adı yok; eski sürümün yazdığı ad açılışta ayıklandı, 2 yılı geçen satır silindi
  const ham = fs.readFileSync(path.join(veriDizini, 'access.jsonl'), 'utf8');
  for (const ad of [TURKCE_AD, ESKI_AD, 'webtapu-sade-satis.pdf', 'yeniden-adlandirilmis.pdf', 'bozuk.pdf']) {
    assert.ok(!ham.includes(ad), `erişim kaydında dosya adı: ${ad}`);
  }
  assert.ok(!ham.includes('"dosyalar"'));
  assert.ok(!ham.includes('10.0.0.80'), '2 yıldan eski erişim kaydı silinir');
  assert.ok(ham.includes('10.0.0.3'), 'eski kaydın kendisi (adsız) kalır');
  assert.equal(fs.statSync(path.join(veriDizini, 'access.jsonl')).mode & 0o777, 0o600);
  assert.deepEqual(Object.keys(t.ziyaretciler).sort(), ['boyut', 'kayitlar', 'sayfa', 'toplam']);
  const d = await json('/api/admin/denetim?boyut=2');
  assert.equal(d.boyut, 2);
  assert.equal(d.kayitlar.length, 2);
  assert.ok(d.toplam >= 6);
  assert.ok(d.kayitlar[0].t >= d.kayitlar[1].t);
  const tum = await json('/api/admin/denetim?boyut=100');
  assert.equal(tum.kayitlar.at(-1).olay, 'giris');
});

test('silme: DELETE 204, sonra 404 ve dosyalar yok; temizle onaysız 400, onaylı { silinen }; denetim kaydı', async () => {
  const r = await degistir('DELETE', `/api/admin/belgeler/${kimlikler.bozuk}`);
  assert.equal(r.status, 204);
  assert.equal((await al(`/api/admin/belgeler/${kimlikler.bozuk}`)).status, 404);
  const arsivDosyalari = () => fs.readdirSync(path.join(veriDizini, 'arsiv'), { recursive: true }).map(String);
  assert.ok(!arsivDosyalari().some((f) => f.includes(kimlikler.bozuk)));
  for (const govde of [{}, { onay: 'tümünü sil' }, { onay: 'EVET' }]) {
    assert.equal((await degistir('POST', '/api/admin/arsiv/temizle', govde)).status, 400);
  }
  assert.equal((await json('/api/admin/belgeler')).toplam, 5);
  const t = await degistir('POST', '/api/admin/arsiv/temizle', { onay: 'TÜMÜNÜ SİL' });
  assert.equal(t.status, 200);
  assert.deepEqual(await t.json(), { silinen: 5 });
  assert.equal((await json('/api/admin/belgeler')).toplam, 0);
  assert.deepEqual(arsivDosyalari().filter((f) => f.endsWith('.enc')), []);
  const olaylar = (await json('/api/admin/denetim')).kayitlar.map((k) => k.olay);
  assert.ok(olaylar.includes('sil') && olaylar.includes('hepsini-sil'));
  // Çıkış: oturum düşer
  assert.equal((await degistir('POST', '/api/admin/cikis')).status, 204);
  assert.equal((await al('/api/admin/oturum')).status, 401);
});

test('anahtarsız sunucu: arşiv kapalı, site çalışır, /api/parse arsivId vermez; STATS_PASS ile giriş (geriye uyum)', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-admin-anahtarsiz-'));
  geciciler.push(dizin);
  const ESKI_SIFRE = 'Eski-Panel-Sifresi-2024';
  const s = await sunucuAc(dizin, { STATS_USER: 'eski', STATS_PASS: ESKI_SIFRE });
  assert.match(s.cikti(), /Arşiv kapalı: PDF_ARSIV_ANAHTARI tanımlı değil/);
  const fd = new FormData();
  fd.append('files', new Blob([fikstur('webtapu-sade-satis.pdf')], { type: 'application/pdf' }), 'a.pdf');
  const p = await (await fetch(`${s.taban}/api/parse`, { method: 'POST', body: fd })).json();
  assert.equal(p.sonuclar.length, 1);
  assert.equal(p.sonuclar[0].okuma.durum, 'tam');
  assert.ok(!('arsivId' in p.sonuclar[0]));
  assert.ok(!fs.existsSync(path.join(dizin, 'arsiv')), 'anahtarsız arşiv dizini oluşmaz');
  const g = await fetch(`${s.taban}/api/admin/giris`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify({ sifre: ESKI_SIFRE }),
  });
  assert.equal(g.status, 204);
  const c = g.headers.get('set-cookie').split(';')[0];
  const o = await (await fetch(`${s.taban}/api/admin/oturum`, { headers: { Cookie: c } })).json();
  assert.equal(o.sifreKaynagi, 'stats');
  assert.equal(o.arsiv.acik, false);
  assert.match(o.arsiv.neden, /PDF_ARSIV_ANAHTARI/);
  assert.equal((await (await fetch(`${s.taban}/api/admin/belgeler`, { headers: { Cookie: c } })).json()).toplam, 0);
  const ozet = await (await fetch(`${s.taban}/api/admin/ozet`, { headers: { Cookie: c } })).json();
  assert.equal(ozet.kpi.bugun, 1);
  assert.deepEqual(ozet.sonSorunlular, []);
});

test('HTML: oturumsuz /admin girişe gider; .html, çift eğik çizgi ve kodlanmış yol atlatmaları sayfayı sızdırmaz; sıkı CSP', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'takbis-admin-html-'));
  geciciler.push(kok);
  // Kurulum yolunda nokta ile başlayan bir klasör olabilir (ör. .worktrees): sayfa yine sunulmalı
  const kamu = path.join(kok, '.kurulum', 'public');
  fs.mkdirSync(path.join(kamu, 'admin'), { recursive: true });
  fs.writeFileSync(path.join(kamu, 'admin', 'index.html'), '<!doctype html><title>PANEL-ICERIGI</title>');
  fs.writeFileSync(path.join(kamu, 'admin', 'giris.html'), '<!doctype html><title>GIRIS-SAYFASI</title>');
  fs.writeFileSync(path.join(kamu, 'admin', 'admin.js'), 'export const x = 1;');
  const { adminKur } = await import('../src/admin/api.js');
  const app = express();
  const oturum = oturumYoneticisi({ sifreOzeti: OZET, gecikmeMs: 0, gunluk: sessiz });
  adminKur(app, {
    express,
    rateLimit: () => (req, res, next) => next(),
    arsiv: arsivOlustur({ veriDizini: kok, anahtar: null, gunluk: sessiz }),
    denetim: denetimOlustur({ veriDizini: kok }),
    oturum,
    kamuDizini: path.join(kamu, 'admin'),
  });
  // server.js gibi: yönetimden SONRA bütün public/ dizinini sunan statik sunucu
  app.get(/^\/(.+)\.html$/, (req, res) => res.redirect(301, `/${req.params[0]}`));
  app.use(express.static(kamu, { extensions: ['html'] }));
  const sunucu = app.listen(0, '127.0.0.1');
  await once(sunucu, 'listening');
  const t = `http://127.0.0.1:${sunucu.address().port}`;
  try {
    const iste = (yol, c) => fetch(`${t}${yol}`, { redirect: 'manual', headers: c ? { Cookie: c } : {} });
    for (const yol of ['/admin', '/admin/', '/admin/index', '/admin/index.html', '/ADMIN/INDEX.HTML', '/admin//index.html',
      '/admin/%69ndex.html', '/admin/./index.html', '/admin/admin/../index.html', '/admin/index.htm', '/admin/.%2Findex.html']) {
      const r = await iste(yol);
      const govde = await r.text();
      assert.ok(!govde.includes('PANEL-ICERIGI'), `${yol} panel sayfasını sızdırdı (${r.status})`);
      assert.ok([302, 404].includes(r.status), `${yol} → ${r.status}`);
      if (r.status === 302) assert.equal(r.headers.get('location'), '/admin/giris', yol);
    }
    const giris = await iste('/admin/giris');
    assert.equal(giris.status, 200);
    assert.match(await giris.text(), /GIRIS-SAYFASI/);
    assert.equal(giris.headers.get('content-security-policy'), ADMIN_CSP);
    assert.equal(giris.headers.get('cache-control'), 'no-store');
    assert.equal(giris.headers.get('referrer-policy'), 'no-referrer');
    const js = await iste('/admin/admin.js');
    assert.equal(js.status, 200);
    assert.equal(js.headers.get('cache-control'), 'no-store');
    assert.equal((await iste('/admin/olmayan.js')).status, 404);

    const g = await fetch(`${t}/api/admin/giris`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify({ sifre: SIFRE }),
    });
    assert.equal(g.status, 204);
    const c = g.headers.get('set-cookie').split(';')[0];
    const panel = await iste('/admin', c);
    assert.equal(panel.status, 200);
    assert.match(await panel.text(), /PANEL-ICERIGI/);
    assert.equal(panel.headers.get('content-security-policy'), ADMIN_CSP);
    assert.equal(panel.headers.get('x-frame-options'), 'SAMEORIGIN');
    const girisOturumlu = await iste('/admin/giris', c);
    assert.equal(girisOturumlu.status, 302);
    assert.equal(girisOturumlu.headers.get('location'), '/admin');
  } finally {
    await new Promise((c) => sunucu.close(c));
  }
});
