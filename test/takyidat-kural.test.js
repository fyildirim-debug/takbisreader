// Takyidat kuralları (public/js/takyidat-kural.js): kaydın devre etkisi ve para okuma.
// Etkiler Tapu Sicili Tüzüğü m. 47-49 ayrımına dayanır: kısıtlayan kayıt devri durdurmaz, yasaklayan durdurur.
// Cümleler TKGM/mevzuat metni, anonim örnek ya da temsilîdir; adlar uydurmadır.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { belgeOku } from '../src/belge/index.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(KOK, 'public', 'js', 'takyidat-kural.js'), 'utf8'), ctx);
const T = ctx.TakbisTakyidat;
const s = (aciklama, ek = {}) => T.sinifla({ tur: 'Şerh', aciklama, sablon: '', ...ek });
const bak = (etki, liste) => { for (const [cumle, ad] of liste) { const r = s(cumle); assert.equal(r.etki, etki, `${cumle} → ${r.etki} (${r.ad})`); if (ad) assert.equal(r.ad, ad, cumle); } };

describe('devri yasaklayan kayıtlar', () => {
  test('tüzük m. 49 ve özel kanun yasakları', () => bak('yasak', [
    ['Kamu Haczi : 033255 ÖRNEK Vergi Dairesi nin 29/06/2026 tarih 144727 sayılı Haciz Yazısı', 'Kamu haczi'],
    ['Haciz vardır. SGK Örnek İl Müdürlüğü 2024/5', 'Kamu haczi'],
    ['İhtiyati Tedbir: ÖRNEK 16. ASLİYE HUKUK MAHKEMESİ nin 30/10/2024 tarih 2024/533 ESAS sayılı Mahkeme Müzekkeresi', 'İhtiyati tedbir'],
    ['ÖRNEK 1.ASLİYE TİCARET MAHKEMESİ nin yazıları ile konkordato şerhi.', 'Konkordato şerhi'],
    ['İflas şerhi vardır.', 'İflas şerhi'],
    ['2942 sayılı Kanunun 31/b maddesi gereğince şerh.', 'Kamulaştırma davası şerhi'],
    ['2942 sayılı Kanunun 27 nci maddesi gereğince taşınmazın başkasına devir, ferağ veya temliki yapılamaz.', 'Acele kamulaştırma şerhi'],
    ['6306 sayılı Kanuna göre satış işlemine tabi olduğu ve satışa veya taşınmazın devrini gerektiren benzeri bir işleme tabi tutulamaz.', '6306 pay satışı süreci'],
    ['CMK 128 gereğince elkonulmuştur.', 'Elkoyma kararı'],
    ['Eşin tasarruf yetkisi kaldırılmıştır.', 'Tasarruf yetkisinin kaldırılması'],
    ['Aile yurdu olarak kurulmuştur.'], ['5543 sayılı Kanun m.21 gereği temlik edilemez.'], ['775 sayılı Gecekondu Kanunu m.34 kapsamındadır.'], ['3083 sayılı Kanun kapsamındadır.'],
    ['Taşınmazın devri mümkün değildir.'], ['On yıl süreyle satılamaz.'], ['Devredilemez, temlik edilemez.'],
  ]));
});

describe('izin, rıza ya da ödeme isteyen kayıtlar', () => {
  test('şart gerçekleşince devir yapılır', () => bak('sart', [
    ['Aile Konutu Şerhi', 'Aile konutu şerhi'],
    ['Türk Vatandaşlığı Kanununun uygulanmasına ilişkin yönetmeliğin 20 nci maddesi kapsamında 3 yıl süre ile satış vaadi sözleşmesinin devri ve terkininin yapılmayacağı yönünde taahhüdü vardır.', 'Vatandaşlık taahhüdü'],
    ['Türk Vatandaşlığı Kanunu kapsamında 3 yıl içerisinde satılmayacağı yönünde taahhüdü vardır.', 'Vatandaşlık taahhüdü'],
    ['İcareteynli vakıf taşınmazıdır.', 'Vakıf şerhi'],
    ['DOP bedeli: bedel ödenmedikçe tapuda işlem yapılamaz.', 'Düzenleme ortaklık payı bedeli'],
    ['Taşınmaz değer artışına tabidir.', 'Değer artış payı'],
    ['ÖRNEK BELEDİYESİNE 7546 İMAR BORCU VARDIR.', 'Belediye katılma payı (imar borcu)'],
    ['5403 sayılı Kanun kapsamında yeter gelirli tarımsal arazidir.'], ['Arazi toplulaştırma sahasındadır.'],
    ['Taşınmazın icra yoluyla satışı dâhil üçüncü kişilere devrinde OSB’den uygunluk görüşü alınması zorunludur.', 'Organize sanayi bölgesi şerhi'],
    ['Malik vesayet altına alınmıştır.'], ['Bakanlık izni alınmadan devredilemez.', 'İzne bağlı devir'],
  ]));
});

describe('devri durdurmayan, alıcıyı ya da değeri etkileyen kayıtlar', () => {
  test('haciz, satış vaadi ve takip şerhi devre engel değildir (Tüzük m. 48, İİK m. 91)', () => bak('baglar', [
    ['İcrai Haciz : Örnek 5. İcra Dairesi nin 01/02/2025 tarih 2025/10 sayılı Haciz Yazısı', 'İcrai haciz'],
    ['İhtiyati Haciz : Örnek 5. İcra Dairesi nin 01/02/2025 tarih 2025/10 sayılı Haciz Yazısı', 'İhtiyati haciz'],
    ['Haciz vardır. Örnek 2. İcra Müdürlüğü 2024/5', 'İcrai haciz'],
    ['Satış vaadi vardır. Vaad Bedeli : 470000 TL .', 'Satış vaadi şerhi'],
    ['Arsa payı karşılığı inşaat sözleşmesi vardır.', 'Arsa payı karşılığı inşaat şerhi'],
    ['İİK 150/c Md. Gereği İpoteğin paraya çevrilmesi için takibe geçilmiştir.', 'İpotek takibi şerhi (İİK 150/c)'],
    ['İcra ve İflas Kanununun 150/c maddesi gereği takip başlatılmıştır.', 'İpotek takibi şerhi (İİK 150/c)'],
    ['ÖRNEK İCRA DAİRESİ MÜDÜRLÜĞÜ nin yazısı ile satışına gidilmiştir.', 'İcra satışı'],
    ["İcra ve İflas Kanunu'nun 111/a maddesi gereğince rızaen satış için yetki talebi vardır.", 'Borçlunun rızaen satış yetkisi'],
    ['2942 sayılı Kanunun 7 nci maddesine göre kamulaştırma kararı alınmıştır.', 'Kamulaştırma belirtmesi'],
    ['6306 sayılı Kanun gereğince riskli yapıdır.', 'Riskli yapı beyanı'], ['6306 sayılı Kanun kapsamında kalmaktadır.'],
    ['müteahhidin üçüncü kişilere olan borçlarından dolayı haciz ve tedbir uygulanamaz', 'Haciz yasağı (6306)'],
    ['İntifa hakkı vardır.', 'İntifa hakkı'], ['Geri alım hakkı vardır.', 'Geri alım (vefa) hakkı'], ['Alım hakkı vardır.', 'Alım (iştira) hakkı'], ['Önalım hakkı vardır.', 'Önalım (şufa) hakkı'],
    ['1/2 hissesinde kira şerhi vardır.', 'Kira şerhi'], ['Davalıdır.'], ['2. Derece Askeri Yasak Bölge İçerisinde Kalmaktadır.'], ['I. derece doğal sit alanıdır.'],
    ['Örnek Körfezi Özel Çevre Koruma Bölgesi içerisinde kalmaktadır.'], ['5393 sayılı Kanunun 73. maddesi uyarınca kentsel dönüşüm ve gelişim alanıdır.'],
    ['Belediye hizmet alanında kalmaktadır.'], ['Muhdesat ÖRNEK KİŞİ’ye aittir.', 'Muhdesat beyanı'], ['Geçit hakkı vardır.'], ['Bu taşınmazda arabuluculuk sürecine başlanmıştır.'],
  ]));
  test('tanınmayan irtifak kaydı da haktır', () => assert.equal(s('Özel koşullar: direk yeri', { tur: 'İrtifak' }).etki, 'baglar'));
});

describe('bilgi veren ve tanınmayan kayıtlar', () => {
  test('bilgi kayıtları', () => bak('bilgi', [
    ['Yönetim Planı : 24/03/2020'], ['....KM ne Çevrilmiştir.'], ['Kat irtifakı kurulmuştur.'], ['Cins değişikliği yapılmıştır.'],
    ['Riskli yapı değildir.'], ['6306 sayılı Kanun kapsamında değildir.'], ['Yasal önalım hakkından feragat edilmiştir.'],
  ]));
  test('tanınmayan kayıt ve sebebi yazmayan kısıt temiz sayılmaz', () => bak('incele', [
    ['Bilinmeyen bir ibare.'], ['Tasarruf yetkisi kısıtlaması vardır.'], ['Haciz vardır.', 'Haciz (türü yazmıyor)'], ['Krokisinde gösterilmiştir.'], ['Yapı denetim kaydı.'],
    ['Aile konutu şerhi terkin edilmiştir.', 'Terkin/fek ifadesi içeriyor'], ['İcrai Haciz : Örnek İcra Dairesi haczin kaldırılması', 'Terkin/fek ifadesi içeriyor'],
  ]));
  test('terkin sütunu dolu kayıt etkin sayılmaz, temize de çıkmaz', () => {
    const r = s('Kamu Haczi : Örnek Vergi Dairesi', { terkin: 'Borcun ödenmesi 01-02-2026 55' });
    assert.deepEqual([r.etki, r.ad], ['incele', 'Terkin edilmiş görünüyor']);
  });
  test('TAKBİS şablon adı, açıklama tek başına anlaşılmayınca kullanılır', () => {
    assert.equal(s('Özel bir metin.', { sablon: '2464 Sayılı Belediye Gelirleri Kanununa Göre Belirtme' }).etki, 'sart');
    assert.equal(s('Özel bir metin.', { sablon: 'Diğer' }).etki, 'incele');
  });
  test('sayı, ad ve kurum sözcükleri yanlış eşleşmez', () => {
    assert.equal(s('Yönetim Planı : 24/03/2020 (25.03.2020 tarih, 21010 yevmiye)').etki, 'bilgi');
    assert.equal(s('İcrai Haciz : Örnek 1. İcra Dairesi (Alacaklı : TASFİYE HALİNDE ÖRNEK A.Ş. İFLAS İDARESİ ) Borç : 2942 TL').ad, 'İcrai haciz');
    assert.equal(s('Geçit hakkı vardır. ÖRNEK VAKFI lehine').etki, 'baglar');
  });
  test('gerekçedeki sözler yasağı gizlemez; icra haczinin alacaklısı belediye olabilir', () => {
    assert.equal(s('İhtiyati Tedbir: ÖRNEK MAHKEMESİ yazıları ile (Açıklama: tapu iptali ve ipoteğin fekki, terkini davası; Nüfus ve Vatandaşlık Müdürlüğü)').ad, 'İhtiyati tedbir');
    assert.equal(s('Haciz vardır. Örnek 2. İcra Dairesi, alacaklı ÖRNEK BELEDİYESİ').etki, 'incele');
    assert.equal(s('İhtiyati Haciz : Örnek 2. İcra Dairesi (Alacaklı : ÖRNEK BELEDİYESİ )').etki, 'baglar');
    assert.equal(s('Satış vaadi terkin talebi vardır.').etki, 'incele');
  });
  test('yumuşak türle eşleşen kayıttaki açık devir yasağı gizlenmez', () => {
    for (const c of ['Satış vaadi sözleşmesi gereği taşınmazın devri yapılamaz.', '6292 sayılı Kanunla satılmıştır, beş yıl devredilemez.', 'Yönetim planı gereği ayrı satılamaz.']) assert.equal(s(c).etki, 'incele', c);
    assert.equal(s('İcrai Haciz : Örnek İcra Dairesi, üçüncü kişilere satılamaz').etki, 'baglar');
    assert.equal(s('İzinsiz satılamaz.').etki, 'sart');
    assert.equal(s('Otopark bedeli ödenmedikçe işlem yapılamaz.').ad, 'Bedel ödenmeden işlem yasağı');
  });
  test('büyük harfle yazım sonucu değiştirmez', () => {
    for (const c of ['İhtiyati Tedbir: örnek', 'Aile Konutu Şerhi', 'Satış vaadi vardır.', 'İntifa hakkı vardır.', 'Riskli yapı değildir.', 'Yönetim Planı']) assert.equal(s(c.toLocaleUpperCase('tr-TR')).etki, s(c).etki, c);
  });
  test('her kuralın adı ve ne anlama geldiği yazar', () => { for (const k of T.KURALLAR) assert.ok(k.ad && (k.etki === 'bilgi' || k.not), k.ad); });
});

describe('örnek belgeler', () => {
  test('eskiden "engel" denen kayıtların yalnız gerçek yasakları yasak kalır', async () => {
    const say = {};
    for (const f of fs.readdirSync(path.join(KOK, 'test', 'fixtures')).filter((x) => x.endsWith('.pdf') && !x.startsWith('taranmis'))) {
      const r = await belgeOku(fs.readFileSync(path.join(KOK, 'test', 'fixtures', f)));
      for (const k of (Array.isArray(r) ? r : r.kayitlar || r.sonuclar || [r])) { const v = k.veri || k;
        for (const e of [...(v.tasinmazSerhBeyan || []), ...(v.mulkiyetSerhBeyan || []), ...(v.ipotekler || []).flatMap((i) => i.rehinSerh || [])]) { const x = T.sinifla(e); say[x.etki] = (say[x.etki] || 0) + 1; if (x.etki === 'incele') assert.fail(e.aciklama); } }
    }
    assert.deepEqual([say.yasak, say.sart], [10, 3]);
  });
});

describe('para', () => {
  test('tutar ve para birimi ayrı okunur', () => {
    const o = (x) => { const p = T.paraOku(x); return [p.tutar, p.birim]; };
    for (const [x, b] of [['1500000.00 TL', [1500000, 'TL']], ['1.500.000,50 TL', [1500000.5, 'TL']], ['1.500.000 TL', [1500000, 'TL']], ['1,500,000.00 TL', [1500000, 'TL']], ['500000.00000 USD', [500000, 'USD']],
      ['500.000,00 ABD Doları', [500000, 'USD']], ['250000 EURO', [250000, 'EUR']], ['250000 Avro', [250000, 'EUR']], ['100000.00 GBP', [100000, 'GBP']], ['2690689.860000000 TL', [2690689.86, 'TL']], ['1000000', [1000000, 'TL']], ['5000000 JPY', [5000000, 'JPY']], ['', [0, 'TL']]]) assert.deepEqual(o(x), b, x);
  });
  test('yazım para birimini korur', () => {
    assert.equal(T.trPara('1500000.00 TL'), '1.500.000 TL');
    assert.equal(T.trPara('1500000.50 TL'), '1.500.000,50 TL');
    assert.equal(T.trPara('500000.00000 USD'), '500.000 USD');
    assert.equal(T.trPara('belirsiz'), 'belirsiz');
  });
  test('farklı para birimleri toplanmaz', () => {
    assert.equal(T.paraToplam(['1000000.00 TL', '500000.00 USD', '250000 TL']).metin, '1.250.000 TL + 500.000 USD');
    assert.equal(T.paraToplam(['500000.00 USD']).metin, '500.000 USD');
    assert.equal(T.paraToplam([]).metin, '');
  });
});
