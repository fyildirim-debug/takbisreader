/**
 * Kaynak kutusu çizim aracı (scripts/kaynak-ciz.mjs): çizilecek kutuların
 * toplanması ve sayfa dışı/boş kutu denetimi. Çizimin kendisi (pdf.js + canvas)
 * geliştirici aracıdır, burada koşmaz.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kutulariTopla, kutuDenetimi, RENKLER } from '../scripts/kaynak-ciz.mjs';

const k = (s, x, y, w, h) => ({ s, k: [x, y, w, h] });

test('kutular: alan kaynakları ve kayıtlar arayüzün data-kref yoluyla etiketlenir', () => {
  const veri = {
    kaynak: { ustBilgi: { belgeTarihi: [k(1, 600, 20, 100, 12)] }, tapuKayit: { adaParsel: [k(1, 583, 150, 214, 19)] } },
    tasinmazSerhBeyan: [{ kaynak: [k(1, 40, 300, 760, 48), k(2, 40, 40, 760, 30)] }],
    mulkiyet: [{ kaynak: [k(2, 40, 200, 760, 40)] }],
    mulkiyetSerhBeyan: [],
    ipotekler: [{ kaynak: [k(3, 40, 40, 760, 300)], hisseler: [{ kaynak: [k(3, 55, 150, 700, 40)] }], rehinSerh: [{ kaynak: [k(3, 55, 250, 700, 40)] }] }],
    eklentiler: [{ kaynak: [k(1, 40, 420, 760, 20)] }],
  };
  const t = kutulariTopla(veri);
  assert.deepEqual(t.map((b) => `${b.grup} ${b.etiket} s${b.s}`), [
    'ustBilgi ustBilgi.belgeTarihi s1', 'tapuKayit tapuKayit.adaParsel s1',
    'tasinmazSerhBeyan tasinmazSerhBeyan.0 s1', 'tasinmazSerhBeyan tasinmazSerhBeyan.0 s2',
    'mulkiyet mulkiyet.0 s2', 'eklentiler eklentiler.0 s1',
    'ipotekler ipotekler.0 s3', 'hisseler ipotekler.0.hisseler.0 s3', 'rehinSerh ipotekler.0.rehinSerh.0 s3',
  ]);
  for (const b of t) assert.ok(RENKLER[b.grup], `rengi yok: ${b.grup}`);
  // Eski kayıtlarda (kaynak yok) çökmez
  assert.deepEqual(kutulariTopla({ tapuKayit: {}, ipotekler: [{ hisse: null }] }), []);
});

test('kutular: sayfa dışına taşan, boş ya da sayfası olmayan kutu uyarılır', () => {
  const sayfalar = [{ no: 1, genislik: 841.9, yukseklik: 595.3 }];
  const u = kutuDenetimi([
    { s: 1, k: [40, 40, 100, 20], etiket: 'tapuKayit.adaParsel' },
    { s: 1, k: [800, 40, 100, 20], etiket: 'tapuKayit.mevkii' },
    { s: 1, k: [40, 40, 0, 20], etiket: 'mulkiyet.0' },
    { s: 2, k: [40, 40, 10, 10], etiket: 'ipotekler.0' },
  ], sayfalar);
  assert.deepEqual(u, [
    'tapuKayit.mevkii: s1 kutu sayfa dışına taşıyor [800, 40, 100, 20]',
    'mulkiyet.0: s1 boş kutu [40, 40, 0, 20]',
    'ipotekler.0: sayfa 2 yok',
  ]);
});
