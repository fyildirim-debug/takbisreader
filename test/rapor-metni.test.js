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
  'const OKUNAMAYAN_KODLAR',
  'trPara', 'ipotekStandart', 'coreText', 'tarafMetni', 'kayitTaraflari', 'kayitMetni', 'eklentiMetni',
  'dedupKey', 'tescilIzi', 'ayniTescil', 'dedupCore', 'takyidatKumeleri',
  'okunamadiMi', 'bolumOkunamadi', 'riskKarnesi', 'kanaatMetni', 'raporMetni',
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
  assert.deepEqual([s.hukum, s.engel.length, s.etki.length], ['dikkat', 0, 1]);
  assert.equal(s.etki[0].ad, 'Satış vaadi şerhi');
  assert.match(s.etki[0].aciklama, /Lehtar: ÖRNEK KİŞİ \(15\.06\.2022 tarih, 45856 yevmiye\)$/);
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

// ---------------------------------------------------------------------------
// Kütük Özeti hükmü: yalnız yasak "engel"dir
// ---------------------------------------------------------------------------
const KAMU = 'Kamu Haczi : 033255 ÖRNEK Vergi Dairesi nin 29/06/2026 tarih 144727 sayılı Haciz Yazısı', ICRA = 'İcrai Haciz : Örnek 5. İcra Dairesi nin 01/02/2025 tarih 2025/10 sayılı Haciz Yazısı';
const ipotek = (ek = {}) => ({ alacakli: 'ÖRNEK BANKASI A.Ş.', musterek: 'Hayır', borc: '1000000.00 TL', faiz: '', dereceSira: '1/0', tarih: '01-02-2024', yevmiye: '77', rehinTuru: 'İpotek', ...ek });

test('Kütük Özeti: icrai haciz devre engel değildir; kanaat bunu söyler, yasak bulunmadığını belirtir', () => {
  const r = f.riskKarnesi(veri({ mulkiyetSerhBeyan: [serh(ICRA)] }));
  assert.deepEqual([r.hukum, r.soz], ['dikkat', 'Dikkat gerekiyor']);
  assert.match(r.kanaat, /1 adet icrai haciz bulunmaktadır\./);
  assert.match(r.kanaat, /devri kendiliğinden durdurmamakta/);
  assert.match(r.kanaat, /devrini yasaklayan ya da izne bağlayan bir takyidat kaydına rastlanmamıştır/);
  assert.doesNotMatch(r.kanaat, /engelleyici|devredilememektedir/);
});
test('Kütük Özeti: kamu haczi yasaktır ve sayılır; rapor metni de sayar', () => {
  const v = veri({ mulkiyetSerhBeyan: [serh(ICRA), serh(KAMU, { yevmiye: '9' })] }), r = f.riskKarnesi(v);
  assert.deepEqual([r.hukum, r.engel.length, r.icrai, r.kamu], ['engel', 1, 1, 1]);
  assert.match(r.kanaat, /1 adet icrai haciz ve 1 adet kamu haczi/);
  assert.match(r.kanaat, /kamu haczi nedeniyle taşınmaz, yetkili merciin onayı/);
  assert.match(f.raporMetni(v), /-Taşınmaz üzerinde 1 adet kamu haczi bulunmaktadır\./);
});
test('Kütük Özeti: çok malikli taşınmazda yalnız paya konan yasak bütün taşınmaz için söylenmez', () => {
  const mulkiyet = [{ malik: 'A' }, { malik: 'B' }];
  const pay = f.riskKarnesi(veri({ mulkiyet, mulkiyetSerhBeyan: [serh(KAMU)] }));
  assert.equal(pay.soz, 'Payda devre engel var'); assert.match(pay.kanaat, /kaydın konulduğu pay/);
  assert.equal(f.riskKarnesi(veri({ mulkiyet, tasinmazSerhBeyan: [serh(KAMU)] })).soz, 'Devre engel var');
  assert.equal(f.riskKarnesi(veri({ mulkiyet: [{ malik: 'A' }], mulkiyetSerhBeyan: [serh(KAMU)] })).soz, 'Devre engel var');
});
test('Kütük Özeti: şart ayrı hükümdür; sınıflandırılamayan kayıt varken "engel yok" denmez', () => {
  const s = f.riskKarnesi(veri({ tasinmazSerhBeyan: [serh('Aile Konutu Şerhi')] }));
  assert.deepEqual([s.hukum, s.soz, s.sart.length], ['sart', 'Devir şarta bağlı', 1]);
  assert.match(s.kanaat, /aile konutu şerhi nedeniyle devir, ilgili izin, rıza ya da ödeme şartına/); assert.doesNotMatch(s.kanaat, /rastlanmamıştır/);
  const b = f.riskKarnesi(veri({ tasinmazSerhBeyan: [serh('Bilinmeyen ibare.')] }));
  assert.equal(b.hukum, 'dikkat'); assert.match(b.not, /uzman/); assert.doesNotMatch(b.kanaat, /rastlanmamıştır/);
});
test('Kütük Özeti: para birimleri toplanmaz, müşterek ipotek belirtilir, terkinli ipotek yüke girmez', () => {
  const r = f.riskKarnesi(veri({ ipotekler: [ipotek(), ipotek({ borc: '500000.00000 USD', musterek: 'Evet', yevmiye: '78' }), ipotek({ borc: '9000000.00 TL', terkin: 'Fek 01-01-2026', yevmiye: '79' }), ipotek({ rehinTuru: 'Boş Rehin', alacakli: '', borc: '200000.00 TL', yevmiye: '80' })] }));
  assert.deepEqual([r.ipotekAdet, r.ipotekYuku, r.musterek, r.bosRehinTutari, r.incele.length], [2, '1.000.000 TL + 500.000 USD', 1, '200.000 TL', 1]);
  assert.match(r.kanaat, /1\.000\.000 TL \+ 500\.000 USD/); assert.match(r.kanaat, /Bunların 1 adedi müşterek/);
  assert.match(f.ipotekStandart(ipotek({ borc: '500000.00000 USD' })), /500\.000 USD bedelle/);
});

// ---------------------------------------------------------------------------
// Haciz tekilleştirmesi: aynı dosya no ve tutarla AYRI günlerde (ayrı yevmiyeyle) konulmuş hacizler
// ayrı tescildir; sayfa kırılmasıyla bozulmuş mükerrer satır ise tek kayıttır.
// ---------------------------------------------------------------------------
const haciz = (tarih, yevmiye, ek = {}) => ({
  tur: 'Şerh', kisitliMalik: '', kurum: 'Örnekköy', saat: '10:00',
  aciklama: `İcrai Haciz : Örnek İcra Dairesi'nin 2024/2213 sayılı dosyası, 62266.76 TL (${tarih.replace(/-/g, '.')} tarih, ${yevmiye} yevmiye)`,
  tarih, yevmiye, ...ek,
});

test('tekilleştirme: aynı dosya ve tutarla ayrı yevmiyeli iki haciz iki satırdır ve ikisi de sayılır', () => {
  // UYAP örneğindeki gibi: 12.03.2025 / 39205 ve 13.03.2025 / 15495
  const v = veri({ mulkiyetSerhBeyan: [haciz('12-03-2025', '39205'), haciz('13-03-2025', '15495')] });
  const K = f.takyidatKumeleri(v);
  assert.equal(K.serhler.length, 2);
  assert.equal(K.icrai, 2);
  const metin = f.raporMetni(v);
  assert.match(metin, /39205 yevmiye/);
  assert.match(metin, /15495 yevmiye/);
  assert.match(metin, /2 adet icrai haciz/);
  assert.equal(f.riskKarnesi(v).etki.length, 2);
  // Aynı gün, farklı yevmiye (banka raporundaki gibi) de ayrıdır
  assert.equal(f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [haciz('11-06-2026', '28530'), haciz('11-06-2026', '28531')] })).icrai, 2);
  // Yevmiye numarası yıl başında yeniden başlar: aynı yevmiye, farklı tarih ayrı tesciltir
  assert.equal(f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [haciz('12-03-2024', '39205'), haciz('12-03-2025', '39205')] })).icrai, 2);
});

test('tekilleştirme: sayfa kırılmasıyla bozulmuş mükerrer haciz satırı birleşmeye devam eder', () => {
  const tam = haciz('12-03-2025', '39205');
  // Aynı tescil, açıklaması sayfa kırılmasında bozulmuş ("Dai resi"): tarih/yevmiye aynı
  const bozuk = { ...tam, aciklama: tam.aciklama.replace('Dairesi', 'Dai resi') };
  assert.equal(f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [tam, bozuk] })).icrai, 1);
  // İzsiz parça (tarih/yevmiye sayfanın öbür yüzünde kalmış): önce de sonra da gelse tek kayıt
  const parca = { ...tam, aciklama: "İcrai Haciz : Örnek İcra Dai resi'nin 2024/2213 sayılı dosyası, 62266.76 TL", tarih: '', yevmiye: '' };
  for (const sira of [[parca, tam], [tam, parca]]) {
    const K = f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: sira }));
    assert.equal(K.icrai, 1);
    assert.equal(K.serhler[0], tam, 'listede izli (tam) kayıt kalır');
  }
  // İzsiz parça izli iki ayrı tescili yutmaz
  const K = f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [parca, haciz('12-03-2025', '39205'), haciz('13-03-2025', '15495')] }));
  assert.equal(K.icrai, 2);
  // Eski kayıt: tarih/yevmiye alanı yok, yalnız açıklama eki var — ekten okunur
  const eski = (t, y) => ({ tur: 'Şerh', aciklama: haciz(t, y).aciklama });
  assert.equal(f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [eski('12-03-2025', '39205'), eski('13-03-2025', '15495')] })).icrai, 2);
  assert.equal(f.takyidatKumeleri(veri({ mulkiyetSerhBeyan: [eski('12-03-2025', '39205'), eski('12-03-2025', '39205')] })).icrai, 1);
});

// ---------------------------------------------------------------------------
// Okunamayan belge: rapor metni ve Kütük Özeti "kayıt yok" demez
// ---------------------------------------------------------------------------
test('okunamayan belge (öz denetim "bos"): rapor metni "bulunmamaktadır" demez', () => {
  const v = veri({ tapuKayit: {}, denetim: { durum: 'bos', uyarilar: [{ kod: 'metin-yok', bolum: 'belge' }] } });
  const metin = f.raporMetni(v);
  assert.doesNotMatch(metin, /bulunmamaktadır/);
  assert.match(metin, /^TAPU TAKYİDAT BİLGİLERİ\nTakyidatlar\n\nBelgedeki takyidat kayıtları otomatik olarak okunamamıştır/);
  assert.match(metin, /belge üzerinden ayrıca kontrol edilmesi gerekmektedir\.$/);
  assert.equal(f.riskKarnesi(v).hukum, 'okunamadi');
});

test('öz denetimi olmayan eski kayıt: hiçbir bölüm okunmamışsa hüküm verilmez', () => {
  // Önceki sürümün taranmış belge kaydı: denetim ve bicim alanı yok, bütün listeler boş
  const eski = { ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [], hamMetin: {} };
  assert.equal(f.okunamadiMi(eski), true);
  const r = f.riskKarnesi(eski);
  assert.equal(r.hukum, 'okunamadi');
  assert.equal(r.soz, 'Hüküm verilemez');
  assert.doesNotMatch(r.kanaat, /rastlanmamıştır/);
  assert.doesNotMatch(f.raporMetni(eski), /bulunmamaktadır/);
  // Okunmuş eski kayıt (tapu kaydı var, takyidat yok) eskisi gibi değerlendirilir
  const okunmus = { ...eski, tapuKayit: { adaParsel: '101/7' } };
  assert.equal(f.okunamadiMi(okunmus), false);
  assert.equal(f.riskKarnesi(okunmus).hukum, 'temiz');
  assert.match(f.raporMetni(okunmus), /Herhangi bir beyan kaydı bulunmamaktadır\./);
});

test('kısmen okunan bölüm için "kaydı bulunmamaktadır" yerine okunamadı yazılır, sonda not düşülür', () => {
  const v = veri({
    tapuKayit: { adaParsel: '101/7' },
    denetim: { durum: 'kismi', uyarilar: [{ kod: 'kayit-yok', bolum: 'rehin', mesaj: 'Rehin başlığı var ama kayıt okunamadı.' }] },
  });
  const metin = f.raporMetni(v);
  assert.match(metin, /Herhangi bir beyan kaydı bulunmamaktadır\./, 'okunan bölüm etkilenmez');
  assert.match(metin, /Rehinler Hanesinde:\nRehin \(ipotek\) kayıtları belgeden tam okunamamıştır; belge üzerinden kontrol edilmelidir\./);
  assert.doesNotMatch(metin, /rehin \(ipotek\) kaydı bulunmamaktadır/);
  assert.match(metin, /\nNot: Belgedeki bazı takyidat kayıtları tam okunamamıştır/);
  // Belgenin kendisinde kırpılmış hücre (UYAP): kayıtlar listelenir, sonda not
  const kesik = f.raporMetni(veri({
    tapuKayit: { adaParsel: '101/7' }, mulkiyetSerhBeyan: [serh(SATIS_VAADI)],
    denetim: { durum: 'kismi', uyarilar: [{ kod: 'kesik-hucre', bolum: 'tasinmazSerh' }] },
  }));
  assert.match(kesik, /^-Satış vaadi vardır/m);
  assert.match(kesik, /Not: Belgedeki bazı takyidat kayıtları tam okunamamıştır/);
  // Takyidatla ilgisiz uyarı (ör. belge tarihi okunamadı) not düşürmez
  assert.doesNotMatch(f.raporMetni(veri({ tapuKayit: { adaParsel: '1/2' }, denetim: { durum: 'kismi', uyarilar: [{ kod: 'alan-yok', bolum: 'ustBilgi' }] } })), /Not:/);
});
