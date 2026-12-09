// /api/rapor girdi doğrulaması (src/rapor-girdi.js): türler 400, boyut sınırları 413; olağan
// bir rapor isteği geçer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { raporGirdisiniDenetle, RAPOR_SINIRLARI, RAPOR_GENEL_HATA } from '../src/rapor-girdi.js';

const blok = (n = 2, metin = 'Deneme') => ({ type: 'p', runs: Array.from({ length: n }, () => ({ text: metin, bold: true })) });

test('olağan istek geçer', () => {
  assert.equal(raporGirdisiniDenetle({
    dosyaAdi: '2026-ABC-17 takbis.pdf',
    raporMetni: 'TAPU TAKYİDAT BİLGİLERİ\nBeyanlar Hanesinde:\n-Yönetim planı',
    tapuKayit: { ilIlce: 'ANKARA/ÇANKAYA' },
    mulkiyet: [{ adSoyad: 'ÖRNEK KİŞİ', hisse: '1/2' }],
    bolumler: { bolge: [blok(), blok(3)], teknik: [], iskan: null },
    konum: { pafta: 'F12' },
    ekler: { emsal: { satirlar: [] } },
  }), null);
  assert.equal(raporGirdisiniDenetle({}), null);
  // Sınırın tam üstü değil, tam kendisi geçer
  assert.equal(raporGirdisiniDenetle({ raporMetni: '\n'.repeat(RAPOR_SINIRLARI.metinSatir - 1) }), null);
});

test('anlamsız büyüklük 413: satır, bayt, paragraf ve koşu sayısı; ileti aşılan sınırı söyler', () => {
  const s = RAPOR_SINIRLARI;
  const r1 = raporGirdisiniDenetle({ raporMetni: '\n'.repeat(300000) });
  assert.equal(r1.durum, 413);
  assert.match(r1.error, /Rapor metni çok uzun \(en çok 200 KB ve 5\.000 satır\)/);
  assert.equal(raporGirdisiniDenetle({ raporMetni: 'ç'.repeat(s.metinBayt / 2 + 1) }).durum, 413, 'bayt UTF-8 olarak sayılır');
  const blokFazla = raporGirdisiniDenetle({ bolumler: { bolge: Array.from({ length: s.blok + 1 }, () => blok(0)) } });
  assert.equal(blokFazla.durum, 413);
  assert.match(blokFazla.error, /çok fazla paragraf var \(en çok 2\.000 paragraf/);
  assert.equal(raporGirdisiniDenetle({ bolumler: { bolge: Array.from({ length: s.blok / 2 }, () => blok(1)), teknik: Array.from({ length: s.blok / 2 + 1 }, () => blok(1)) } }).durum, 413,
    'paragraflar bölümler arasında toplanır');
  const kosuFazla = raporGirdisiniDenetle({ bolumler: { bolge: Array.from({ length: 200 }, () => blok(51)) } });
  assert.equal(kosuFazla.durum, 413);
  assert.match(kosuFazla.error, /çok fazla biçim parçası var \(en çok 10\.000;/);
  assert.doesNotMatch(kosuFazla.error, /paragraf/, 'paragraf sınırı aşılmadı; ileti onu söylemez');
  assert.equal(raporGirdisiniDenetle({ bolumler: { bolge: [blok(s.kosu + 1)] } }).durum, 413, 'tek paragraf da toplam sınıra tabidir');
  assert.equal(raporGirdisiniDenetle({ mulkiyet: Array.from({ length: s.malik + 1 }, () => ({})) }).durum, 413);
});

test('yapıştırılan tablo ve Google Docs metni: paragraf başına koşu sınırı yok (toplam sınır geçerli)', () => {
  // Editörün eski çevirisi 25 × 5 tabloyu tek blokta 125 koşu, 60 paragraflık Google Docs metnini tek
  // blokta 120 koşu olarak gönderiyordu; eskiden paragraf başına 100 koşu sınırına takılıp 413 alıyordu
  const tablo = { type: 'p', runs: Array.from({ length: 125 }, (_, i) => ({ text: `Hücre ${i}` })) };
  assert.equal(raporGirdisiniDenetle({ bolumler: { bolge: [{ type: 'p', runs: [] }, blok(1), tablo] } }), null);
  assert.equal(raporGirdisiniDenetle({ bolumler: { bolge: [blok(2000)] } }), null);
  assert.equal(raporGirdisiniDenetle({ bolumler: { bolge: [blok(RAPOR_SINIRLARI.kosu)] } }), null, 'toplamın tam kendisi geçer');
});

test('beklenmeyen türler 400 ve genel Türkçe ileti (iç hata iletisi değil)', () => {
  for (const govde of [
    null, [], 'metin',
    { mulkiyet: 'abc' }, { mulkiyet: [null] }, { mulkiyet: [1] },
    { tapuKayit: 'x' }, { tapuKayit: [] },
    { bolumler: [] }, { bolumler: { bolge: 'x' } }, { bolumler: { bolge: [null] } }, { bolumler: { bolge: [{ runs: 'x' }] } },
    { bolumler: { bolge: [{ runs: [null] }] } }, { bolumler: { bolge: [{ runs: [{ text: 5 }] }] } },
    { raporMetni: 5 }, { dosyaAdi: {} }, { dosyaAdi: 'a'.repeat(501) }, { konum: 'x' }, { ekler: [] },
  ]) {
    assert.deepEqual(raporGirdisiniDenetle(govde), { durum: 400, error: RAPOR_GENEL_HATA }, JSON.stringify(govde)?.slice(0, 80));
  }
});
