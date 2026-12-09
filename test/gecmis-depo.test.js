// Belge geçmişinin tarayıcı deposu (public/js/gecmis-depo.js): çok sekme birleştirmesi, mezar
// taşları, kota küçültmesi ve tek uyarı, ertelenmiş/birleştirilmiş yazma.
//
// Betik DOM'suz bir vm bağlamında yüklenir; localStorage yerine kotalı sahte bir depo, iki sekme
// yerine aynı depoyu paylaşan iki modül örneği kullanılır. Zamanlayıcılar elle yürütülür.
// Kayıtlar uydurmadır — gerçek belge içermez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const KAYNAK = fs.readFileSync(path.join(KOK, 'public/js/gecmis-depo.js'), 'utf8');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(KAYNAK, ctx, { filename: 'public/js/gecmis-depo.js' });
const G = ctx.TakbisGecmis;
const A_ = G.ANAHTAR;
const duz = (x) => JSON.parse(JSON.stringify(x));

/** localStorage benzeri; toplam (anahtar + değer) karakter sınırı aşılınca QuotaExceededError */
function sahteDepo(sinir = Infinity) {
  const m = new Map();
  const yazimlar = [];
  const boyut = () => [...m].reduce((t, [k, v]) => t + k.length + v.length, 0);
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      v = String(v);
      const eski = m.has(k) ? k.length + m.get(k).length : 0;
      if (boyut() - eski + k.length + v.length > this.sinir) {
        const e = new Error('Setting the value exceeded the quota.');
        e.name = 'QuotaExceededError';
        throw e;
      }
      m.set(k, v);
      yazimlar.push(k);
    },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    sinir,
    yazimlar,
    dizi() { return JSON.parse(m.get(A_) || '[]'); },
    _m: m,
  };
}

// Sekmelerin paylaştığı saat: her okumada ilerler (gerçekte iki yazım aynı mikrosaniyede olmaz)
let saat = 1_800_000_000_000;
const simdi = () => ++saat;

/** Sayfa olaylarını elle yayan sahte pencere (pagehide, visibilitychange) */
function sahtePencere() {
  const d = {};
  const ekle = (tur, fn) => { (d[tur] = d[tur] || []).push(fn); };
  const w = { addEventListener: ekle, document: { visibilityState: 'visible', addEventListener: ekle } };
  w.yay = (tur, e = {}) => (d[tur] || []).forEach((fn) => fn(e));
  return w;
}

/** Bir sekme: kendi belleği (history), elle yürütülen zamanlayıcıları ve geri çağrı kayıtları */
function sekme(D, ek = {}) {
  const s = { history: [], farklar: [], uyarilar: [], zaman: new Map(), sira: 0, gecikmeler: [] };
  s.depo = G.olustur({
    depolama: D,
    liste: () => s.history,
    uygula: (yeni, fark) => { s.history = yeni; s.farklar.push(duz(fark)); },
    uyari: (u) => s.uyarilar.push(u.tur),
    zamanla: (fn, ms) => { const id = ++s.sira; s.zaman.set(id, fn); s.gecikmeler.push(ms); return id; },
    iptal: (id) => { s.zaman.delete(id); },
    bosta: (fn) => fn(),
    simdi,
    ...ek,
  });
  s.history = s.depo.yukle();
  s.calistir = () => { while (s.zaman.size) { const [id, fn] = s.zaman.entries().next().value; s.zaman.delete(id); fn(); } };
  s.ekle = (...kayitlar) => { s.history = [...kayitlar, ...s.history]; s.depo.eklendi(kayitlar); s.calistir(); };
  s.sil = (id) => { s.history = s.history.filter((h) => h.id !== id); s.depo.silindi([id]); s.calistir(); };
  s.bul = (id) => s.history.find((h) => h.id === id);
  s.idler = () => Array.from(s.history, (h) => h.id);
  return s;
}
const belge = (id, ek = {}) => ({ id, dosyaAdi: id + '.pdf', veri: { tapuKayit: { adaParsel: '1/2' }, tasinmazSerhBeyan: [] }, ...ek });
const depodakiIdler = (D) => D.dizi().map((h) => h.id);

test('iki sekme: öteki sekmenin yüklediği belge, bu sekmenin kaydıyla silinmez', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'));
  const B = sekme(D);                         // B açıldığında yalnız x vardı
  A.ekle(belge('y'));                         // A ikinci belgeyi yükler
  assert.deepEqual(depodakiIdler(D), ['y', 'x']);
  // B, x'e not yazar (storage olayı henüz gelmemiş olsa bile)
  B.bul('x').bolumler = { bolge: 'B sekmesinden not' };
  B.depo.degisti(B.bul('x'));
  B.calistir();
  assert.deepEqual(depodakiIdler(D), ['y', 'x']);
  assert.equal(D.dizi()[1].bolumler.bolge, 'B sekmesinden not');
  // B'nin belleğine y de geçti ve bu bildirildi
  assert.deepEqual(B.idler(), ['y', 'x']);
  assert.deepEqual(B.farklar.at(-1).eklenen, ['y']);
});

test('silinen belge eski kopyalı sekmeden geri yazılmaz (mezar taşı)', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  const B = sekme(D);
  A.sil('x');
  assert.deepEqual(depodakiIdler(D), ['y']);
  // B hâlâ x'i görüyor; konum sonucu gibi bir yazım x'i ve y'yi kaydeder
  B.bul('x').konum = { pafta: '1' };
  B.bul('y').konum = { pafta: '2' };
  B.depo.degisti([B.bul('x'), B.bul('y')]);
  B.calistir();
  assert.deepEqual(depodakiIdler(D), ['y'], 'silinen x geri gelmemeli');
  assert.equal(D.dizi()[0].konum.pafta, '2');
  assert.deepEqual(B.idler(), ['y']);
  assert.deepEqual(B.farklar.at(-1).silinen, ['x']);
  // Yenilenen sekme de x'i görmez
  assert.deepEqual(sekme(D).idler(), ['y']);
});

test('"Temizle" kalıcıdır: eski kopyalı sekme belgeleri geri getirmez, yeni yüklediği kalır', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  const B = sekme(D);
  A.history = [];
  A.depo.temizle(['x', 'y']);
  assert.deepEqual(D.dizi(), []);
  B.bul('x').raporDoldur = true;
  B.depo.degisti(B.bul('x'));
  B.calistir();
  assert.deepEqual(D.dizi(), [], 'temizlenen geçmiş geri yazılmamalı');
  assert.deepEqual(B.idler(), []);
  B.ekle(belge('z'));
  assert.deepEqual(depodakiIdler(D), ['z']);
});

test('storage olayı: öteki sekmenin eklediği ve sildiği belge belleğe hemen geçer', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'));
  const B = sekme(D);
  const bx = B.bul('x');
  A.ekle(belge('y'));
  B.depo.disaridanGeldi(A_);
  B.depo.disaridanGeldi(G.SURUM_ANAHTAR);     // art arda gelen olaylar tek eşitlemede toplanır
  B.calistir();
  assert.deepEqual(B.idler(), ['y', 'x']);
  assert.equal(B.farklar.length, 1);
  assert.equal(B.bul('x'), bx, 'kayıt nesnesinin kimliği korunur (eklentiler ona bağlı)');
  A.sil('x');
  B.depo.disaridanGeldi(A_);
  B.calistir();
  assert.deepEqual(B.idler(), ['y']);
  assert.deepEqual(B.farklar.at(-1).silinen, ['x']);
  // İlgisiz anahtar eşitleme başlatmaz
  B.depo.disaridanGeldi('takbis_cevre_sel');
  assert.equal(B.zaman.size, 0);
});

test('öteki sekmede değişen kayıt güncellenir; değişmeyen alt nesnenin kimliği korunur', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x', { ekler: { imar: { taks: '0,30' }, emsal: { satirlar: [] } } }));
  const B = sekme(D);
  const imarB = B.bul('x').ekler.imar;
  A.bul('x').ekler.emsal = { satirlar: [{ adres: 'Örnek Sk.' }] };
  A.depo.degisti(A.bul('x'));
  A.calistir();
  B.depo.disaridanGeldi(A_);
  B.calistir();
  assert.deepEqual(duz(B.bul('x').ekler.emsal), { satirlar: [{ adres: 'Örnek Sk.' }] });
  assert.equal(B.bul('x').ekler.imar, imarB, 'değişmeyen imar nesnesi aynı kalmalı');
  assert.deepEqual(B.farklar.at(-1).guncellenen, ['x']);
  // Aynı kaydın farklı alanlarını iki sekme değiştirirse ikisi de kalır; aynı alanı değiştirirlerse
  // son yazan kazanır
  B.bul('x').raporDoldur = true;
  B.bul('x').bolumler = { bolge: 'B' };
  B.depo.degisti(B.bul('x'));
  A.bul('x').bolumler = { bolge: '', teknik: 'A teknik' };   // editörler boş alanları da yazar
  A.bul('x').konumHata = 'deneme';
  A.depo.degisti(A.bul('x'));
  A.calistir();
  B.depo.disaridanGeldi(A_);
  B.calistir();
  const x = D.dizi()[0];
  assert.equal(x.raporDoldur, true);
  assert.equal(x.konumHata, 'deneme');
  assert.deepEqual(x.bolumler, { bolge: 'B', teknik: 'A teknik' }, 'bölüm bölüm: B’nin yazdığı alan B’den, öbürü A’dan');
});

test('localStorage.clear: yazılmamış yeni kayıt dışında her şey düşer', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'));
  A.history = [belge('z'), ...A.history];
  A.depo.eklendi([A.history[0]]);             // z henüz yazılmadı (zamanlayıcı bekliyor)
  D.clear();
  A.depo.disaridanGeldi(null);
  A.calistir();
  assert.deepEqual(A.idler(), ['z']);
  assert.deepEqual(depodakiIdler(D), ['z']);
  assert.ok(A.farklar.some((f) => f.silinen.includes('x')));
});

test('eski sürümle açık sekmenin bayat yazımı mezar taşı olmayan kaydı sildirmez', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  // Eski sürüm (birleştirme yapmayan) bir sekme yalnız x'i bilerek bütün diziyi yazar
  D.setItem(A_, JSON.stringify([belge('x')]));
  A.depo.disaridanGeldi(A_);
  A.calistir();
  assert.deepEqual(A.idler(), ['x', 'y']);
  assert.deepEqual(depodakiIdler(D), ['x', 'y'], 'korunan kayıt depoya geri yazılır');
  // Eski sürüm damgayı bilmez: kaydı değiştirip damgasını olduğu gibi yazar; içerik karşılaştırılır
  const eskiKopya = D.dizi();
  eskiKopya[0].bolumler = { bolge: 'eski sekmeden not' };
  D.setItem(A_, JSON.stringify(eskiKopya));
  A.depo.disaridanGeldi(A_);
  A.calistir();
  assert.equal(A.bul('x').bolumler.bolge, 'eski sekmeden not');
});

test('kota: önce en eski kayıtların ağır alanları atılır, okunan değerler kalır', () => {
  const agir = (id) => belge(id, {
    veri: {
      tapuKayit: { adaParsel: '7/8' },
      ustBilgi: { kaynak: 'Banka TAKBİS raporu' },
      hamMetin: { tasinmazSerh: 'x'.repeat(4000), mulkiyet: 'm'.repeat(500), rehin: 'Ipotek' },
      kaynak: { ustBilgi: { belgeTarihi: [{ s: 1, k: [1, 2, 3, 4] }] }, tapuKayit: {} },
      tasinmazSerhBeyan: [{ tur: 'Beyan', aciklama: 'Yönetim Planı', kaynak: Array.from({ length: 40 }, () => ({ s: 1, k: [10.5, 20.5, 30.5, 40.5] })) }],
    },
  });
  const D = sahteDepo();
  const A = sekme(D);
  const kayitlar = Array.from({ length: 8 }, (_, i) => agir('k' + i));
  A.history = kayitlar;
  A.depo.eklendi(kayitlar);
  assert.equal(A.depo.yaz().tamam, true);   // depo dolmadan önce hepsi tam yazıldı
  D.sinir = Math.round(D._m.get(A_).length * 0.8);   // bütünü sığmaz, birkaç eski kayıt küçülünce sığar
  // Bir kayıt değişir (uzman notu): yazım kotaya takılır, en eski kayıtlar küçülür
  A.bul('k0').bolumler = { bolge: 'Not' };
  A.depo.degisti(A.bul('k0'));
  const r = A.depo.yaz();
  assert.equal(r.tamam, true);
  assert.ok(r.kucultulen > 0 && r.kucultulen < 8, `küçültülen: ${r.kucultulen}`);
  const depodaki = D.dizi();
  assert.equal(depodaki.length, 8);
  const eski = depodaki.at(-1), yeni = depodaki[0];
  assert.equal(eski.kucultuldu, true);
  assert.equal(eski.veri.hamMetin.tasinmazSerh, '');
  assert.equal(eski.veri.hamMetin.rehin, 'Ipotek', 'rehin ham metni karşılaştırma için kalır');
  assert.equal(eski.veri.kaynak, undefined);
  assert.equal(eski.veri.tasinmazSerhBeyan[0].kaynak, undefined);
  assert.equal(eski.veri.tasinmazSerhBeyan[0].aciklama, 'Yönetim Planı', 'okunan değer kalır');
  assert.equal(eski.veri.ustBilgi.kaynak, 'Banka TAKBİS raporu', 'metin olan kaynak alanı kutu değildir');
  assert.equal(yeni.kucultuldu, undefined, 'en yeni kayıt gerekmedikçe küçülmez');
  assert.equal(yeni.veri.hamMetin.tasinmazSerh.length, 4000);
  assert.deepEqual(A.uyarilar, []);
  // Bellekteki kayıt da küçüldü (görülen = saklanan)
  assert.equal(A.bul('k7').kucultuldu, true);
  assert.equal(A.bul('k7').veri.hamMetin.tasinmazSerh, '');
});

test('kota: bu oturumda eklenen belge ilk yazımda küçültülmez, kullanıcı uyarılır; sayfa kapanırken son çare', () => {
  // Eskiden depo küçültülemeyen eski kayıtlarla doluyken yüklenen belge sessizce küçülüyor (ham metni ve
  // yer bilgisi siliniyor), arayüz onu "eski kayıt / eski okuma motoru" diye anlatıyordu
  const D = sahteDepo();
  const pencere = sahtePencere();
  const A = sekme(D, { pencere });
  const eskiler = Array.from({ length: 4 }, (_, i) => belge('e' + i, { notlar: 'n'.repeat(3000) }));   // küçültülemez
  A.history = eskiler;
  A.depo.eklendi(eskiler);
  assert.equal(A.depo.yaz().tamam, true);
  const yeni = belge('y1', { veri: { tapuKayit: {}, hamMetin: { tasinmazSerh: 'x'.repeat(6000), rehin: '' }, tasinmazSerhBeyan: [] } });
  D.sinir = D._m.get(A_).length + JSON.stringify(yeni).length - 3000;   // tam sığmaz, küçülünce sığar
  A.ekle(yeni);
  assert.deepEqual(A.uyarilar, ['kota'], 'kullanıcı uyarılır');
  assert.equal(A.bul('y1').kucultuldu, undefined, 'yeni belge küçültülmedi');
  assert.equal(A.bul('y1').veri.hamMetin.tasinmazSerh.length, 6000);
  assert.ok(!depodakiIdler(D).includes('y1'));
  // Kullanıcı yer açmadan sayfayı kapatırsa belge hiç kaydedilmeyip kaybolmasın: son çare olarak küçülür
  pencere.yay('pagehide');
  const depodaki = D.dizi().find((h) => h.id === 'y1');
  assert.ok(depodaki, 'kapanışta kaydedildi');
  assert.equal(depodaki.kucultuldu, true);
  assert.equal(depodaki.veri.hamMetin.tasinmazSerh, '');
});

test('kota: küçültme de yetmezse hiçbir kayıt boşuna küçültülmez', () => {
  const D = sahteDepo();
  const A = sekme(D);
  const kayitlar = Array.from({ length: 4 }, (_, i) => belge('k' + i, { veri: { tapuKayit: {}, hamMetin: { tasinmazSerh: 'x'.repeat(2000) } } }));
  D.sinir = 500;
  A.history = kayitlar;
  A.depo.eklendi(kayitlar);
  const r = A.depo.yaz();
  assert.equal(r.tamam, false);
  assert.ok(A.history.every((h) => !h.kucultuldu && h.veri.hamMetin.tasinmazSerh.length === 2000));
  assert.deepEqual(A.uyarilar, ['kota']);
});

test('kota: sığmayınca kullanıcı BİR KEZ uyarılır; yer açılınca bekleyen yazılır ve uyarı kalkar', () => {
  const D = sahteDepo();
  const A = sekme(D);
  const dolgu = (id, n) => belge(id, { veri: { tapuKayit: {}, notlar: 'n'.repeat(n) } });
  A.ekle(dolgu('x', 2000), dolgu('y', 2000));
  D.sinir = [...D._m.entries()].reduce((t, [k, v]) => t + k.length + v.length, 0) + 300;   // yeni belge sığmaz
  const yeni = dolgu('z', 1500);
  A.history = [yeni, ...A.history];
  A.depo.eklendi([yeni]);
  A.calistir();
  assert.deepEqual(depodakiIdler(D), ['x', 'y'], 'eski geçmiş sağlam kalır (setItem atomik)');
  assert.deepEqual(A.uyarilar, ['kota']);
  // Yazarken her duraklamada yeniden uyarı çıkmaz
  for (let i = 0; i < 5; i++) { A.bul('x').bolumler = { bolge: 'n' + i }; A.depo.degisti(A.bul('x')); A.depo.yaz(); }
  assert.deepEqual(A.uyarilar, ['kota']);
  // Kullanıcı eski belgeleri siler: bekleyen yeni belge de yazılır
  A.history = A.history.filter((h) => h.id === 'z');
  A.depo.silindi(['x', 'y']);
  A.calistir();
  assert.deepEqual(depodakiIdler(D), ['z']);
  assert.deepEqual(A.uyarilar, ['kota', 'tamam']);
});

test('yazma sıklığı: art arda değişiklikler tek yazımda birleşir, en geç 5 sn bekler', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  const once = D.yazimlar.filter((k) => k === A_).length;
  for (let i = 0; i < 6; i++) { A.bul('x').bolumler = { bolge: 'harf ' + i }; A.depo.degisti(A.bul('x')); }
  assert.equal(A.zaman.size, 1, 'tek bekleyen yazım');
  assert.ok(A.gecikmeler.at(-1) > 0 && A.gecikmeler.at(-1) <= 5000);
  A.calistir();
  assert.equal(D.yazimlar.filter((k) => k === A_).length - once, 1);
  assert.equal(D.dizi()[0].bolumler.bolge, 'harf 5');
  assert.equal(A.depo.bekliyorMu(), false);
});

test('değişmeyen kaydın JSON’u önbellekten gelir; sayfa kapanırken önbelleksiz tam yazılır', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  // y bildirilmeden değişirse ara yazımda önbellekteki hali gider...
  A.bul('y').sessiz = 1;
  A.bul('x').bolumler = { bolge: 'a' };
  A.depo.degisti(A.bul('x'));
  A.calistir();
  assert.equal(D.dizi()[1].sessiz, undefined);
  // ...kapanıştaki (pagehide/arka plan) yazım ise her kaydı yeniden çevirir
  A.bul('x').bolumler = { bolge: 'b' };
  A.depo.degisti(A.bul('x'));
  A.depo.yaz({ son: true });
  assert.equal(D.dizi()[1].sessiz, 1);
  assert.equal(D.dizi()[0].bolumler.bolge, 'b');
});

test('yükleme: bozuk/tekrar kayıtlar ayıklanır, mezar taşlı kayıt gösterilmez ve depodan çıkar', () => {
  const D = sahteDepo();
  D.setItem(A_, JSON.stringify([belge('x'), { id: 'b' }, 5, null, { id: '' }, belge('x'), belge('olu')]));
  D.setItem(G.MEZAR_ANAHTAR, JSON.stringify({ [G.ozet('olu')]: Date.now() }));
  const A = sekme(D);
  assert.deepEqual(A.idler(), ['x', 'b']);
  assert.deepEqual(duz(A.bul('b').veri), { tapuKayit: {} }, 'eksik veri görünümü çökertmesin');
  A.calistir();
  assert.deepEqual(depodakiIdler(D), ['x', 'b']);
});

test('yer açmak için silinecek en eski belge sayısı tahmini', () => {
  const D = sahteDepo();
  const A = sekme(D);
  const kayitlar = Array.from({ length: 10 }, (_, i) => belge('k' + i, { veri: { tapuKayit: {}, dolgu: 'd'.repeat(1000) } }));
  A.history = kayitlar;
  const tek = JSON.stringify(kayitlar[0]).length;
  assert.equal(A.depo.yerAcmakIcinGereken(10 * tek + 100), 0);
  assert.equal(A.depo.yerAcmakIcinGereken(7 * tek + 30), 3);
  assert.equal(A.depo.yerAcmakIcinGereken(0), 10);
});

test('iki sekme aynı anda yazınca bayat kopya yeni değişikliği geri almaz (yarış)', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  const B = sekme(D);
  // B x'e not yazar ve yazar
  B.bul('x').bolumler = { bolge: 'B notu' };
  B.depo.degisti(B.bul('x'));
  B.calistir();
  // A, B'nin yazımını görmeden (olay henüz gelmedi, sürüm okuması bayat) y için yazar: bütün dizi,
  // x'in notsuz eski kopyasıyla gider. Yarışı taklit: A'nın bildiği sürüm depodaki sayılır.
  const bayat = D.dizi().map((h) => (h.id === 'x' ? duz(A.bul('x')) : h));
  D.setItem(A_, JSON.stringify(bayat));
  // B olayı alınca kendi yeni sürümünü yeniden yazar; not kaybolmaz
  B.depo.disaridanGeldi(A_);
  B.calistir();
  assert.equal(D.dizi().find((h) => h.id === 'x').bolumler.bolge, 'B notu');
  assert.equal(B.bul('x').bolumler.bolge, 'B notu');
  // A da olayı alınca güncel nota geçer
  A.depo.disaridanGeldi(A_);
  A.calistir();
  assert.equal(A.bul('x').bolumler.bolge, 'B notu');
});

test('aynı belgeyi iki sekme farklı alanlarda değiştirince ikisi de kalır (üç yönlü birleştirme)', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x', { ekler: { imar: { taks: '0,30' } } }), belge('y'));
  const B = sekme(D);
  // A'da arka planda konum sorgusu biter (x değişir, yazım bekler)...
  A.bul('x').konumHata = 'deneme';
  A.depo.degisti(A.bul('x'));
  // ...bu sırada B, x'e not yazar ve önce B yazar
  B.bul('x').bolumler = { bolge: 'B notu' };
  B.bul('x').ekler.emsal = { satirlar: [{ adres: 'Örnek' }] };
  B.depo.degisti(B.bul('x'));
  B.calistir();
  A.calistir();                                // A yazarken depodaki x, A'nın tabanından farklı
  const x = D.dizi().find((h) => h.id === 'x');
  assert.equal(x.konumHata, 'deneme');
  assert.equal(x.bolumler.bolge, 'B notu');
  assert.deepEqual(x.ekler, { imar: { taks: '0,30' }, emsal: { satirlar: [{ adres: 'Örnek' }] } });
  assert.equal(A.bul('x').bolumler.bolge, 'B notu', 'A belleğine de geçer');
  // B olayı alınca A'nın konum sonucunu da görür
  B.depo.disaridanGeldi(A_);
  B.calistir();
  assert.equal(B.bul('x').konumHata, 'deneme');
  assert.equal(B.bul('x').bolumler.bolge, 'B notu');
});

test('silme yazımı sıradayken gelen düzenleme onu ertelemez (aynı yazıma girer)', () => {
  const D = sahteDepo();
  const A = sekme(D);
  A.ekle(belge('x'), belge('y'));
  A.history = A.history.filter((h) => h.id !== 'x');
  A.depo.silindi(['x']);
  // Silme dinleyicisi (ör. karşılaştırma) başka bir kaydı değiştirir
  A.bul('y').ekler = { karsilastir: undefined };
  A.depo.degisti(A.bul('y'));
  assert.equal(A.zaman.size, 1);
  assert.equal(A.gecikmeler.at(-1), 0, 'acil (0 ms) yazım korunur');
  A.calistir();
  assert.deepEqual(depodakiIdler(D), ['y']);
  assert.equal(A.depo.bekliyorMu(), false);
});

test('mezar taşı kimliği değil özetini tutar (yüklenme anı okunamaz)', () => {
  const D = sahteDepo();
  const A = sekme(D);
  const id = 'd1765280000000-0-abc123';
  A.ekle(belge(id));
  A.sil(id);
  const mezar = D.getItem(G.MEZAR_ANAHTAR);
  assert.doesNotMatch(mezar, /1765280000000|abc123/);
  assert.ok(Object.prototype.hasOwnProperty.call(JSON.parse(mezar), G.ozet(id)));
  assert.notEqual(G.ozet(id), G.ozet('d1765280000000-0-abc124'));
  // Silinen kayıt eski kopyalı sekmeden yine geri gelmez
  D.setItem(A_, JSON.stringify([belge(id)]));
  assert.deepEqual(sekme(D).idler(), []);
});

// ---------------------------------------------------------------------------
// Büyük geçmişte düzenlemeler değişenler günlüğüne yazılır (dizinin tamamı yazılmaz)
// ---------------------------------------------------------------------------
const GUNLUK = G.GUNLUK_ANAHTAR;
const iriBelge = (id) => belge(id, { veri: { tapuKayit: {}, tasinmazSerhBeyan: [], hamMetin: { mulkiyet: 'm'.repeat(45000), rehin: '' } } });
function buyukGecmis(D, A) {
  const kayitlar = Array.from({ length: 25 }, (_, i) => iriBelge('b' + i));   // ~1,1 milyon karakter
  A.history = kayitlar;
  A.depo.eklendi(kayitlar);
  A.calistir();
  assert.ok(D._m.get(A_).length > G.GUNLUK_ESIGI);
}

test('günlük: büyük geçmişte not yazarken dizi yeniden yazılmaz; açılışta ve öteki sekmede günlük okunur', () => {
  const D = sahteDepo();
  const A = sekme(D);
  buyukGecmis(D, A);
  const B = sekme(D);
  D.yazimlar.length = 0;
  A.bul('b3').bolumler = { bolge: '<b>Not</b>' };
  A.depo.degisti(A.bul('b3'));
  A.calistir();
  assert.ok(!D.yazimlar.includes(A_), 'dizi yazılmadı: ' + D.yazimlar.join(','));
  assert.ok(D.yazimlar.includes(GUNLUK));
  assert.ok(JSON.parse(D._m.get(GUNLUK)).b3, 'değişen kayıt günlükte');
  assert.ok(D._m.get(GUNLUK).length < 100000, 'günlük küçük');
  // Aynı kayıt yeniden değişir: günlükteki sürüm yenilenir
  A.bul('b3').bolumler = { bolge: '<b>Not</b> ikinci' };
  A.depo.degisti(A.bul('b3'));
  A.calistir();
  assert.equal(JSON.parse(D._m.get(GUNLUK)).b3.bolumler.bolge, '<b>Not</b> ikinci');
  // Öteki sekme olayla alır; yeni açılan sekme dizi + günlükten okur
  B.depo.disaridanGeldi(GUNLUK);
  B.calistir();
  assert.equal(B.bul('b3').bolumler.bolge, '<b>Not</b> ikinci');
  const C = sekme(D);
  assert.equal(C.bul('b3').bolumler.bolge, '<b>Not</b> ikinci');
  assert.equal(C.history.length, 25);
});

test('günlük: kapanışta, ekleme/silmede dizi yeniden yazılır ve günlük boşalır; öteki sekmenin yazımı günlüğü kaybettirmez', () => {
  const D = sahteDepo();
  const pencere = sahtePencere();
  const A = sekme(D, { pencere });
  buyukGecmis(D, A);
  A.bul('b1').bolumler = { bolge: 'A notu' };
  A.depo.degisti(A.bul('b1'));
  A.calistir();
  assert.ok(D._m.has(GUNLUK));
  pencere.yay('pagehide');
  assert.ok(!D._m.has(GUNLUK), 'kapanışta günlük diziye geçti');
  assert.equal(D.dizi().find((h) => h.id === 'b1').bolumler.bolge, 'A notu');
  // Yeniden günlüğe yazan A; ardından B (olayı henüz işlememiş) belge ekler: dizi yeniden yazılır,
  // A'nın günlükteki notu sürüm denetimiyle birleştirilir, günlük boşalır
  pencere.yay('pageshow', { persisted: false });
  const B = sekme(D);
  A.bul('b2').bolumler = { bolge: 'A ikinci' };
  A.depo.degisti(A.bul('b2'));
  A.calistir();
  assert.ok(D._m.has(GUNLUK));
  B.ekle(belge('yeni-b'));
  assert.ok(!D._m.has(GUNLUK), 'tam yazım günlüğü boşaltır');
  const depodaki = D.dizi();
  assert.equal(depodaki.find((h) => h.id === 'b2').bolumler.bolge, 'A ikinci', 'A’nın notu kaybolmadı');
  assert.ok(depodaki.some((h) => h.id === 'yeni-b'));
});

test('günlük: kota dolarken dizi günlük kaldırılarak yazılır; yazılamazsa günlük geri konur, kayıt bekler', () => {
  const D = sahteDepo();
  const A = sekme(D);
  buyukGecmis(D, A);
  A.bul('b4').bolumler = { bolge: 'Not' };
  A.depo.degisti(A.bul('b4'));
  A.calistir();
  const gunluk = D._m.get(GUNLUK);
  // Dizi ancak günlük yer açarsa sığar
  D.sinir = [...D._m].reduce((t, [k, v]) => t + k.length + v.length, 0) + 100;
  A.ekle(belge('kucuk'));
  assert.deepEqual(A.uyarilar, []);
  assert.ok(!D._m.has(GUNLUK));
  assert.equal(D.dizi().find((h) => h.id === 'b4').bolumler.bolge, 'Not');
  assert.ok(gunluk.length > 0);
  // Hiçbir şey sığmıyor: günlük geri konur, değişiklikler bellekte bekler ve kullanıcı uyarılır
  D.sinir = Infinity;
  A.bul('b4').bolumler = { bolge: 'Not 2' };
  A.depo.degisti(A.bul('b4'));
  A.calistir();
  const gunluk2 = D._m.get(GUNLUK);
  assert.ok(gunluk2);
  D.sinir = [...D._m].reduce((t, [k, v]) => t + k.length + v.length, 0) + 100;
  A.bul('b5').bolumler = { bolge: 'x'.repeat(2000000) };   // günlüğe de, küçültmeyle diziye de sığmaz
  A.depo.degisti(A.bul('b5'));
  A.calistir();
  assert.deepEqual(A.uyarilar, ['kota']);
  assert.equal(D._m.get(GUNLUK), gunluk2, 'günlük geri kondu');
  assert.ok(A.depo.kirliMi('b5') && A.depo.kirliMi('b4'), 'yazılamayan kayıtlar bekliyor');
});
