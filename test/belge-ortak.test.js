// Ortak normalleştiriciler (src/belge/ortak.js): değer biçimleri eski
// ayrıştırıcıyla AYNI kalmalı (arayüz, rapor metni ve geçmiş kayıtları dayanır).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anahtar, turNormal, tarihEki, gunAyYil, kurumTarihYevmiye, sablonAyir, snAyir, adBabaAyir,
  tireBos, para, temizFaiz, sure, bankaSayi, bankaPay, bankaBorc, bankaKisi, kutu, kutulariBirlestir,
} from '../src/belge/ortak.js';

test('etiket anahtarı satır kırılması, tire ve noktalamadan bağımsızdır', () => {
  assert.equal(anahtar('Tesis Kurum Tarih- Yevmiye'), anahtar('TesisKurumTarih-Yevmiye'));
  assert.equal(anahtar('Ş/B/İ'), 'ŞBİ');
  assert.equal(anahtar('İl / İlçe'), anahtar('İl/İlçe:'));
});

test('tür: ASCII yazımlar düzelir, tanınmayan boş döner', () => {
  assert.equal(turNormal('Serh'), 'Şerh');
  assert.equal(turNormal('Şerh'), 'Şerh');
  assert.equal(turNormal('Irtifak'), 'İrtifak');
  assert.equal(turNormal('Beyan'), 'Beyan');
  assert.equal(turNormal('Açıklama'), '');
  assert.equal(turNormal(''), '');
});

test('açıklama eki ve tarih biçimleri eskisiyle aynı', () => {
  assert.equal(tarihEki('Yönetim Planı', '12-04-2021', '4567'), 'Yönetim Planı (12.04.2021 tarih, 4567 yevmiye)');
  assert.equal(tarihEki('X', '', ''), 'X');
  assert.equal(tarihEki('X', '01-02-2024', ''), 'X (01.02.2024 tarih)');
  assert.equal(gunAyYil('2024-05-06'), '06-05-2024');
});

test('kurum-tarih-yevmiye hücresi sondan çözülür', () => {
  assert.deepEqual(kurumTarihYevmiye('Merkez - 12-04-2021 16:42 - 4567'),
    { kurum: 'Merkez', tarih: '12-04-2021', saat: '16:42', yevmiye: '4567' });
  // kurum adında tire/parantez/rakam
  assert.deepEqual(kurumTarihYevmiye('Merkez 1.Bölge(Kapatildi) - 03-09-2022 14:14 - 1234'),
    { kurum: 'Merkez 1.Bölge(Kapatildi)', tarih: '03-09-2022', saat: '14:14', yevmiye: '1234' });
  // kurumsuz (sayfa kırılmasıyla kurum ayrı düşmüş) ve sondaki tire
  assert.deepEqual(kurumTarihYevmiye('05-06-2019 10:05 - 321'), { kurum: '', tarih: '05-06-2019', saat: '10:05', yevmiye: '321' });
  assert.deepEqual(kurumTarihYevmiye('Merkez - 02-02-2002 00:00 -'), { kurum: 'Merkez', tarih: '02-02-2002', saat: '00:00', yevmiye: '' });
  assert.deepEqual(kurumTarihYevmiye(''), { kurum: '', tarih: '', saat: '', yevmiye: '' });
});

test('şablon ayrılır, iç içe parantez korunur', () => {
  assert.deepEqual(sablonAyir('Yönetim Planı : 24/03/2020( Şablon: Yönetim Planının Belirtilmesi)'),
    { aciklama: 'Yönetim Planı : 24/03/2020', sablon: 'Yönetim Planının Belirtilmesi' });
  assert.deepEqual(sablonAyir('Kısıtlama (madde 5)( Şablon: Hisse Devri (Kısmi)) ek'),
    { aciklama: 'Kısıtlama (madde 5) ek', sablon: 'Hisse Devri (Kısmi)' });
  assert.deepEqual(sablonAyir('Şablonsuz açıklama'), { aciklama: 'Şablonsuz açıklama', sablon: '' });
});

test('malik adı: SN ayrılır, baba adı yalnızca boşluklu iki noktadan bölünür', () => {
  assert.deepEqual(snAyir('(SN:1234567) ÖRNEK YAPI ANONİM ŞİRKETİ'), { sn: '1234567', ad: 'ÖRNEK YAPI ANONİM ŞİRKETİ' });
  assert.deepEqual(snAyir('ÖRNEK'), { sn: '', ad: 'ÖRNEK' });
  assert.deepEqual(adBabaAyir('AD SOYAD : BABA Oğlu'), { adSoyad: 'AD SOYAD', babaAdi: 'BABA Oğlu' });
  assert.deepEqual(adBabaAyir('AD SOYAD : BABA Kızı KN:12345678901'), { adSoyad: 'AD SOYAD', babaAdi: 'BABA Kızı' });
  // "VKN:..." bölünmez (eski ayrıştırıcı "... VKN" / "478..." diye bölüyordu)
  assert.deepEqual(adBabaAyir('ÖRNEK BELEDİYESİ - (İL) VKN:1234567890'), { adSoyad: 'ÖRNEK BELEDİYESİ - (İL)', babaAdi: '' });
});

test('sayısal ve para alanları', () => {
  assert.equal(tireBos('-'), '');
  assert.equal(tireBos(' 0.00 '), '0.00');
  assert.equal(para('1200000.00 TL'), '1200000.00 TL');
  assert.equal(para('1200000.00 \n TL'), '1200000.00 TL');
  assert.equal(para('850000.00'), '850000.00 TL');
  assert.equal(temizFaiz('yıllık % 28'), 'yıllık %28');
  assert.equal(temizFaiz('%22\ndeğişken'), '%22 değişken');
  assert.equal(sure('F.B.K'), 'F.B.K.');
  assert.equal(sure('FBK'), 'F.B.K.');
  assert.equal(sure(''), '');
});

test('banka sayıları eskisiyle aynı kurala göre kısalır', () => {
  assert.equal(bankaSayi('1500.25000'), '1500.25');
  assert.equal(bankaSayi('1.000'), '1');
  assert.equal(bankaPay('3.000 / 48.000'), '3/48');
  assert.equal(bankaBorc('2500000.00000'), '2500000.00 TL');
  assert.equal(bankaKisi('ÖRNEK BANKASI A. Ş. VKN:'), 'ÖRNEK BANKASI A.Ş.');
});

test('kaynak kutusu 0.1 pt yuvarlanır, aynı sayfadakiler birleşir', () => {
  assert.deepEqual(kutu(2, 10.04, 20.06, 30.01, 5), { s: 2, k: [10, 20.1, 30, 5] });
  assert.deepEqual(kutulariBirlestir([kutu(1, 0, 0, 10, 10), kutu(2, 5, 5, 5, 5), kutu(1, 20, 20, 10, 10)]),
    [{ s: 1, k: [0, 0, 30, 30] }, { s: 2, k: [5, 5, 5, 5] }]);
});
