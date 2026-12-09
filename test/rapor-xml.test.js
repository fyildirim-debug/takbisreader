// Word raporu: XML 1.0'da geçersiz denetim karakterleri hiçbir yoldan belgeye girmez
// (PDF'ten okunan metin, uzman alanları ve eklenti verisi dahil). Girerse Word belgeyi açmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import PizZip from 'pizzip';
import { olusturRapor, xmlGuvenli } from '../src/rapor.js';

const KIRLI = 'A\u0000B\u0007C\u001FD￾E\uD800F';
const GECERSIZ = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;

test('xmlGuvenli: metinleri derinlemesine süzer, diğer türlere dokunmaz', () => {
  const tarih = new Date(0);
  const buf = Buffer.from([0, 1, 2]);
  const o = xmlGuvenli({ a: KIRLI, b: [KIRLI, 5, null], c: { d: KIRLI }, tarih, buf, dogru: true });
  assert.equal(o.a, 'ABCDEF');
  assert.deepEqual(o.b, ['ABCDEF', 5, null]);
  assert.equal(o.c.d, 'ABCDEF');
  assert.equal(o.tarih, tarih);
  assert.equal(o.buf, buf);
  assert.equal(o.dogru, true);
  assert.equal(xmlGuvenli('Çift 😀 emoji korunur'), 'Çift 😀 emoji korunur');
});

test('olusturRapor: rapor metni, tapu, malik, uzman bölümleri ve eklentilerdeki denetim karakterleri atılır', async () => {
  const buf = await olusturRapor({
    dosyaAdi: 'deneme' + KIRLI,
    raporMetni: 'Şerhler Hanesinde:\n-Haciz ' + KIRLI,
    tapuKayit: { ilIlce: 'ANKARA/ÇANKAYA', mahalleKoy: KIRLI },
    mulkiyet: [{ adSoyad: KIRLI, hisse: '1/1' }],
    bolumler: { bolge: KIRLI },
    ekler: { imar: { fonksiyon: KIRLI, taks: '0,3', uyari: 'u', kaynak: 'k' } },
  });
  const z = new PizZip(buf);
  for (const f of Object.keys(z.files).filter((x) => x.endsWith('.xml'))) {
    assert.doesNotMatch(z.file(f).asText(), GECERSIZ, f);
  }
  assert.ok(z.file('word/document.xml').asText().replace(/<[^>]+>/g, '').includes('ABCDEF'));
});
