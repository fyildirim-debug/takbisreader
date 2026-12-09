/**
 * "Kaynağı göster": veri yolu (data-kref) → kaynak kutusu çözümü ve vurgu birleştirmesi
 * (public/js/kaynak-kutu.mjs). Arayüzün belge görünümünde ürettiği her yol anonim test
 * belgelerinde en az bir geçerli kutuya çözülmeli; yoksa panel o satır için yalnızca "yeri
 * okunamadı" diyebilir. Okuma motorunun kaynak çıktısı için de bir güvenlik ağıdır.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { belgeOku } from '../src/belge/index.js';
import { krefCoz, kutulariBirlestir, sayfaAraligi, gecerliKutu, kutuKirp, panelYerlesimi, YERLESIM } from '../public/js/kaynak-kutu.mjs';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const oku = async (ad) => belgeOku(fs.readFileSync(path.join(FIX, ad)));

// public/index.html'in kvBlock/serhTable/mulkiyetTable/ipotekTable ile ürettiği yollar
function arayuzYollari(v) {
  const y = [];
  for (const [k, d] of Object.entries(v.tapuKayit || {})) if (d !== undefined && d !== '') y.push('tapuKayit.' + k);
  for (const b of ['tasinmazSerhBeyan', 'mulkiyet', 'mulkiyetSerhBeyan']) (v[b] || []).forEach((_, i) => y.push(`${b}.${i}`));
  (v.ipotekler || []).forEach((e, i) => {
    y.push(`ipotekler.${i}`);
    if (e.hisseler && e.hisseler.length) e.hisseler.forEach((_, j) => y.push(`ipotekler.${i}.hisseler.${j}`));
    else if (e.hisse) y.push(`ipotekler.${i}.hisse`);
    (e.rehinSerh || []).forEach((_, j) => y.push(`ipotekler.${i}.rehinSerh.${j}`));
  });
  return y;
}

// Her bölüm türünü ve sayfaya taşan kayıtları kapsayan alt küme (Web Tapu + banka)
const BELGELER = [
  'webtapu-kat-mulkiyeti-mesken.pdf', 'webtapu-ana-tasinmaz-beyanli.pdf', 'webtapu-ipotek-iki-bes-sayfa.pdf',
  'webtapu-mulkiyet-serh-ipotek.pdf', 'banka-garanti.pdf',
];

test('arayüzün her veri yolu sayfa içinde geçerli bir kutuya çözülür', async () => {
  for (const ad of BELGELER) {
    const { sayfaSayisi, veri } = await oku(ad);
    const yollar = arayuzYollari(veri);
    assert.ok(yollar.length > 10, `${ad}: beklenenden az satır (${yollar.length})`);
    for (const kref of yollar) {
      const { kutular, neden } = krefCoz(veri, kref);
      assert.equal(neden, null, `${ad} ${kref}: kutu yok`);
      for (const k of kutular) {
        assert.ok(gecerliKutu(k) && k.s <= sayfaSayisi, `${ad} ${kref}: geçersiz kutu ${JSON.stringify(k)}`);
        const s = veri.sayfalar[k.s - 1];
        assert.ok(k.k[0] + k.k[2] <= s.genislik + 1 && k.k[1] + k.k[3] <= s.yukseklik + 1, `${ad} ${kref}: kutu sayfa dışında`);
      }
    }
  }
});

test('sayfaya taşan kayıt iki sayfada ayrı kutu verir', async () => {
  const { veri } = await oku('webtapu-kat-mulkiyeti-mesken.pdf');
  const { kutular } = krefCoz(veri, 'tasinmazSerhBeyan.1');
  assert.deepEqual(kutular.map((k) => k.s), [1, 2]);
  assert.equal(sayfaAraligi(kutular), 's. 1–2');
  assert.equal(kutulariBirlestir(kutular).length, 2, 'farklı sayfadaki parçalar birleşmez');
});

test('banka raporunda ayrı hücrelerdeki Ada ve Parsel tek çerçevede gösterilir', async () => {
  const { veri } = await oku('banka-garanti.pdf');
  const { kutular } = krefCoz(veri, 'tapuKayit.adaParsel');
  assert.equal(kutular.length, 2);
  const [b] = kutulariBirlestir(kutular);
  assert.equal(kutulariBirlestir(kutular).length, 1);
  for (const k of kutular) {
    assert.ok(k.k[0] >= b.k[0] && k.k[1] >= b.k[1] && k.k[0] + k.k[2] <= b.k[0] + b.k[2] + 1e-9 && k.k[1] + k.k[3] <= b.k[1] + b.k[3] + 1e-9);
  }
});

test('eski motor kaydı (kaynak yok) ve bulunamayan alan ayrı nedenle döner', () => {
  const eski = { tapuKayit: { adaParsel: '1/2' }, tasinmazSerhBeyan: [{ tur: 'Beyan' }] };
  assert.deepEqual(krefCoz(eski, 'tapuKayit.adaParsel'), { kutular: [], neden: 'eski' });
  assert.deepEqual(krefCoz(eski, 'tasinmazSerhBeyan.0'), { kutular: [], neden: 'eski' });
  const yeni = { kaynak: { ustBilgi: {}, tapuKayit: {} }, ipotekler: [{ kaynak: [{ s: 2, k: [1, 2, 3, 4] }] }] };
  assert.equal(krefCoz(yeni, 'tapuKayit.mevkii').neden, 'bulunamadi');
  assert.equal(krefCoz(yeni, 'ipotekler.3').neden, 'bulunamadi');
  assert.deepEqual(krefCoz(yeni, 'ipotekler.0').kutular, [{ s: 2, k: [1, 2, 3, 4] }]);
  assert.equal(krefCoz(null, 'ipotekler.0').neden, 'bulunamadi');
});

test('geçersiz kutular elenir', () => {
  const veri = { kaynak: {}, mulkiyet: [{ kaynak: [
    { s: 0, k: [1, 1, 1, 1] }, { s: 1, k: [1, 2, 3] }, { s: 1, k: [1, NaN, 2, 2] }, { s: 1, k: [1, 1, -2, 2] }, null,
    { s: 1, k: [10, 20, 30, 40] },
  ] }] };
  assert.deepEqual(krefCoz(veri, 'mulkiyet.0').kutular, [{ s: 1, k: [10, 20, 30, 40] }]);
});

test('birleştirme yalnızca aynı sayfada değen kutuları birleştirir', () => {
  // Alt alta değen (tekilleştirilen komşu satırlar)
  assert.deepEqual(kutulariBirlestir([{ s: 1, k: [40, 475, 755, 47] }, { s: 1, k: [40, 428, 755, 47] }]),
    [{ s: 1, k: [40, 428, 755, 94] }]);
  // Yan yana değen
  assert.equal(kutulariBirlestir([{ s: 1, k: [0, 0, 10, 10] }, { s: 1, k: [12, 0, 10, 10] }]).length, 1);
  // Aynı sayfada uzak
  assert.equal(kutulariBirlestir([{ s: 1, k: [0, 0, 10, 10] }, { s: 1, k: [0, 100, 10, 10] }]).length, 2);
  // Girdi değişmez
  const girdi = [{ s: 1, k: [0, 0, 10, 10] }, { s: 1, k: [0, 10, 10, 10] }];
  kutulariBirlestir(girdi);
  assert.deepEqual(girdi[0].k, [0, 0, 10, 10]);
});

test('vurgu sayfa kutusuna kırpılır (yanlış PDF: yatay belgenin kutusu dikey sayfada)', () => {
  // Dikey A4 (595×842) üzerinde yatay belgeden gelen geniş kutu sağdan kesilir
  assert.deepEqual(kutuKirp({ s: 2, k: [40, 100, 755, 47] }, 595.28, 841.89), { s: 2, k: [40, 100, 555.28, 47] });
  // Tümüyle dışarıda: çizilmez
  assert.equal(kutuKirp({ s: 1, k: [600, 10, 50, 10] }, 595.28, 841.89), null);
  // İçeride: değişmez
  assert.deepEqual(kutuKirp({ s: 1, k: [10, 20, 30, 40] }, 595.28, 841.89), { s: 1, k: [10, 20, 30, 40] });
});

test('masaüstü yerleşimi: varsayılan panel belge sütununa tabloların sığacağı yeri bırakır', () => {
  const RAF = 274;
  // Yaygın genişlikler (kaydırma çubuğu düşülmüş ya da düşülmemiş)
  const ornek = {
    1180: { rafYerinde: false, varsayilan: 410 },
    1349: { rafYerinde: false, varsayilan: 579 },
    1366: { rafYerinde: false, varsayilan: 596 },
    1920: { rafYerinde: true, varsayilan: 823 },
  };
  for (const [W, bek] of Object.entries(ornek)) {
    const y = panelYerlesimi(Number(W), RAF);
    assert.equal(y.rafYerinde, bek.rafYerinde, `${W}: raf`);
    assert.equal(y.varsayilan, bek.varsayilan, `${W}: varsayılan`);
  }
  // Yan panel kipinin tüm aralığında (≥1180): varsayılan genişlikte belge sütunu tabloların
  // sığacağı genişlikte kalır; panel en az PANEL_EN_AZ; tutamak sınırı varsayılanı kapsar; raf
  // yerinde kalıyorsa panel rahat genişlikte
  for (let W = 1170; W <= 2560; W += 7) {
    const y = panelYerlesimi(W, RAF);
    const belge = W - (y.rafYerinde ? RAF : 0) - y.varsayilan;
    assert.ok(belge >= YERLESIM.BELGE_EN_AZ, `${W}: belge sütunu ${belge}`);
    assert.ok(y.varsayilan >= YERLESIM.PANEL_EN_AZ && y.varsayilan <= y.max, `${W}: ${JSON.stringify(y)}`);
    assert.ok(W - (y.rafYerinde ? RAF : 0) - y.max >= YERLESIM.BELGE_SERT_EN_AZ, `${W}: sürükleme sınırı`);
    if (y.rafYerinde) assert.ok(y.varsayilan >= YERLESIM.RAF_PANEL_ESIGI, `${W}: raf yerinde ama panel dar`);
  }
  // Rafsız sayfa: yalnızca pencere
  assert.equal(panelYerlesimi(1366, 0).rafYerinde, true);
  assert.equal(panelYerlesimi(1366, 0).varsayilan, 596);
});
