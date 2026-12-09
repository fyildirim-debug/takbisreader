/**
 * Arayüzün rapor metni ve Kütük Özeti (public/index.html): okuma motoru kaydın
 * taraflarını (kısıtlı malik, lehtar) ve eklentileri ayrı alanlara okur. Eski
 * motorda bunlar açıklamanın içine karışırdı; ayrılınca rapor metninden, Kütük
 * Özeti satırından ve tekilleştirme anahtarından düşmemeleri gerekir.
 * Örnek adlar UYDURMADIR.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arayuzIslevleri } from './yardimci/arayuz.js';

const f = arayuzIslevleri([
  'const K_ENGEL', 'const K_ETKI', 'const K_NOTR',
  'trPara', 'ipotekStandart', 'coreText', 'tarafMetni', 'kayitTaraflari', 'kayitMetni', 'eklentiMetni',
  'dedupKey', 'dedupCore', 'takyidatKumeleri', 'olumsuzMu', 'terkinMi', 'siniflaKayit', 'paraSayi',
  'riskKarnesi', 'kanaatMetni', 'raporMetni',
]);

const serh = (aciklama, ek = {}) => ({
  tur: 'Şerh', aciklama, sablon: '', kisitliMalik: '', kurum: 'Örnekköy', tarih: '15-06-2022', saat: '14:48', yevmiye: '45856', ...ek,
});
const veri = (ek = {}) => ({
  tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [], eklentiler: [], ...ek,
});
const SATIS_VAADI = 'Satış vaadi vardır. Vaad Bedeli : 470000 TL . (15.06.2022 tarih, 45856 yevmiye)';

test('rapor metni: kısıtlı malik ve lehtar açıklamayla aynı satırda, tarih ekinin önünde', () => {
  const v = veri({
    mulkiyetSerhBeyan: [serh(SATIS_VAADI, {
      kisitliMalik: 'DENEME YAPI ANONİM ŞİRKETİ VKN', lehtar: 'ÖRNEK KİŞİ : VELİ Oğlu KN:12345678901',
    })],
    tasinmazSerhBeyan: [{
      tur: 'Beyan', aciklama: 'Diğer (Konusu: Örnek) Tarih: 24/04/2019 Sayı: 77 (06.05.2019 tarih, 2438 yevmiye)',
      kisitliMalik: '', lehtar: 'ÖRNEK KADASTRO BİRİMİ VKN:', tarih: '06-05-2019', yevmiye: '2438',
    }],
  });
  const metin = f.raporMetni(v);
  assert.match(metin, /^-Satış vaadi vardır\. Vaad Bedeli : 470000 TL \. Kısıtlı malik: DENEME YAPI ANONİM ŞİRKETİ\. Lehtar: ÖRNEK KİŞİ : VELİ Oğlu KN:12345678901 \(15\.06\.2022 tarih, 45856 yevmiye\)$/m);
  // Numarası boş kalmış kimlik etiketi ("VKN:") metne girmez; noktasız açıklamaya nokta eklenir
  assert.match(metin, /^-Diğer \(Konusu: Örnek\) Tarih: 24\/04\/2019 Sayı: 77\. Lehtar: ÖRNEK KADASTRO BİRİMİ \(06\.05\.2019 tarih, 2438 yevmiye\)$/m);
});

test('rapor metni: tarafı olmayan ve eski geçmiş kaydı (taraf alanı yok) olduğu gibi yazılır', () => {
  const eski = 'Satış vaadi vardır. Vaad Bedeli : 470000 TL . ÖRNEK ŞİRKETİ VKN (SN:1) KİŞİ (15.06.2022 tarih, 45856 yevmiye)';
  assert.equal(f.kayitMetni({ tur: 'Şerh', aciklama: eski, kisitliMalik: '' }), eski);
  assert.equal(f.kayitMetni(serh(SATIS_VAADI)), SATIS_VAADI);
  // Banka: tek "Malik / Lehdar" sütunu iki alana da yazılır, bir kez görünür
  assert.equal(f.kayitMetni(serh('Haciz vardır. (01.01.2024 tarih, 5 yevmiye)', { kisitliMalik: 'ÖRNEK KİŞİ', lehtar: 'ÖRNEK KİŞİ' })),
    'Haciz vardır. Malik/Lehtar: ÖRNEK KİŞİ (01.01.2024 tarih, 5 yevmiye)');
});

test('rapor metni: eklentiler yalnızca varsa kendi başlığıyla yazılır', () => {
  assert.doesNotMatch(f.raporMetni(veri()), /Eklenti/);
  const metin = f.raporMetni(veri({
    eklentiler: [{ sistemNo: '1', tip: 'Diğer', tanim: 'T50 DEN T74 KADAR OTOPARKLAR', kurum: 'Örnekköy', tarih: '25-03-2020', saat: '16:42', yevmiye: '49410' }],
  }));
  assert.match(metin, /\nEklenti Bilgileri:\n-Diğer: T50 DEN T74 KADAR OTOPARKLAR \(25\.03\.2020 tarih, 49410 yevmiye\)\n/);
});

test('tekilleştirme: aynı açıklamalı, lehtarı farklı iki şerh iki satır kalır; birebir aynı kayıt bir kez', () => {
  const a = serh(SATIS_VAADI, { lehtar: 'BİRİNCİ ALICI' });
  const b = serh(SATIS_VAADI, { lehtar: 'İKİNCİ ALICI', yevmiye: '45857' });
  const K = f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [a, b, { ...a }] }));
  assert.equal(K.serhler.length, 2);
  const metin = f.raporMetni(veri({ mulkiyetSerhBeyan: [a, b] }));
  assert.match(metin, /Lehtar: BİRİNCİ ALICI/);
  assert.match(metin, /Lehtar: İKİNCİ ALICI/);
});

test('Kütük Özeti: satır taraflarla yazılır, sınıflandırma yalnızca açıklamaya bakar', () => {
  // Lehtarın kimlik numarasında "1010" geçmesi kaydı "tasarruf kısıtlaması" yapmamalı
  const v = veri({ tasinmazSerhBeyan: [{ tur: 'Beyan', aciklama: 'Yönetim Planı : 24/03/2020 (25.03.2020 tarih, 9 yevmiye)', kisitliMalik: '', lehtar: 'ÖRNEK KİŞİ KN:10101010101' }] });
  const r = f.riskKarnesi(v);
  assert.equal(r.hukum, 'temiz');
  const s = f.riskKarnesi(veri({ mulkiyetSerhBeyan: [serh(SATIS_VAADI, { lehtar: 'ÖRNEK KİŞİ' })] }));
  assert.equal(s.engel.length, 1);
  assert.equal(s.engel[0].ad, 'Satış vaadi şerhi');
  assert.match(s.engel[0].aciklama, /Lehtar: ÖRNEK KİŞİ \(15\.06\.2022 tarih, 45856 yevmiye\)$/);
});

test('Kütük Özeti: okunamayan belgede "engel görünmüyor" denmez; kısmi okumada hüküm kayıtla sınırlı', () => {
  const bos = f.riskKarnesi(veri({ denetim: { durum: 'bos', uyarilar: [] } }));
  assert.equal(bos.hukum, 'okunamadi');
  assert.equal(bos.soz, 'Hüküm verilemez');
  assert.doesNotMatch(bos.kanaat, /rastlanmamıştır/);
  assert.match(bos.kanaat, /okunamadığından/);
  const kismi = f.riskKarnesi(veri({ denetim: { durum: 'kismi', uyarilar: [] } }));
  assert.equal(kismi.hukum, 'temiz');
  assert.match(kismi.not, /kısmen okundu/);
  assert.match(kismi.kanaat, /Okunabilen kayıtlarda/);
  const tam = f.riskKarnesi(veri({ denetim: { durum: 'tam', uyarilar: [] } }));
  assert.equal(tam.not, 'Engelleyici kayda rastlanmadı');
});
