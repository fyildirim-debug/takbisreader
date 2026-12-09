// Arayüzün istemci tarafı korumaları (public/index.html, public/js/html-temizle.js, public/js/sablon.js):
//   - CSV dışa aktarımında formül enjeksiyonu (OWASP: =, +, -, @, sekme, CR ile başlayan metne ')
//   - /api/parse JSON olmayan yanıtında Türkçe, anlaşılır ileti
//   - editör HTML temizleyicisinin öğe/öznitelik/stil politikası (DOM'suz kısmı; tam temizlik
//     tarayıcıda Playwright ile denenir)
//   - okunamayan belgede şablon modeli "okunamadi" bayrağı ve hükmü
// Veriler uydurmadır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arayuzIslevleri } from './yardimci/arayuz.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const f = arayuzIslevleri([
  'const K_ENGEL', 'const K_ETKI', 'const K_NOTR', 'const OKUNAMAYAN_KODLAR',
  'csvHucre', 'yuklemeHatasi',
  'trPara', 'ipotekStandart', 'coreText', 'tarafMetni', 'kayitTaraflari', 'kayitMetni', 'eklentiMetni',
  'dedupKey', 'tescilIzi', 'ayniTescil', 'dedupCore', 'takyidatKumeleri', 'olumsuzMu', 'terkinMi', 'siniflaKayit', 'paraSayi',
  'okunamadiMi', 'bolumOkunamadi', 'riskKarnesi', 'kanaatMetni', 'raporMetni',
]);

test('CSV: formül gibi başlayan metin hücresine kesme işareti eklenir, sayılar olduğu gibi kalır', () => {
  assert.equal(f.csvHucre('=HYPERLINK("https://ornek.invalid/?k="&H2;"Ayrinti")'), `"'=HYPERLINK(""https://ornek.invalid/?k=""&H2;""Ayrinti"")"`);
  assert.equal(f.csvHucre('=2+3'), `"'=2+3"`);
  assert.equal(f.csvHucre('+905551112233'), `"'+905551112233"`);
  assert.equal(f.csvHucre('-1'), `"'-1"`);
  assert.equal(f.csvHucre('@SUM(1;2)'), `"'@SUM(1;2)"`);
  assert.equal(f.csvHucre('\t=1+1'), `"'\t=1+1"`);
  assert.equal(f.csvHucre('\r=1+1'), `"'\r=1+1"`);
  // Sayı sütunları (kayıt sayıları) önek almaz
  assert.equal(f.csvHucre(5), '"5"');
  assert.equal(f.csvHucre(-3), '"-3"');
  assert.equal(f.csvHucre(0), '"0"');
  // Olağan metin değişmez
  assert.equal(f.csvHucre('İZMİR/KONAK'), '"İZMİR/KONAK"');
  assert.equal(f.csvHucre('101/7'), '"101/7"');
  assert.equal(f.csvHucre(null), '""');
  assert.equal(f.csvHucre('A "B" C'), '"A ""B"" C"');
});

test('/api/parse hatası: sunucunun iletisi, yoksa durum koduna göre Türkçe neden', () => {
  assert.equal(f.yuklemeHatasi(503, { error: 'Sunucu meşgul.' }), 'Sunucu meşgul.');
  assert.match(f.yuklemeHatasi(502, null), /^Sunucuya şu an ulaşılamıyor \(HTTP 502\); biraz sonra yeniden deneyin\.$/);
  assert.match(f.yuklemeHatasi(504, null), /HTTP 504/);
  assert.match(f.yuklemeHatasi(413, null), /çok büyük/);
  assert.match(f.yuklemeHatasi(429, null), /çok fazla yükleme/);
  assert.match(f.yuklemeHatasi(403, null), /güvenlik denetimine/);
  assert.match(f.yuklemeHatasi(200, null), /beklenmeyen bir yanıt/);
  for (const d of [0, 400, 413, 502]) assert.doesNotMatch(f.yuklemeHatasi(d, null), /Unexpected|JSON|token/);
});

// ---------------------------------------------------------------------------
// Editör HTML temizleyicisi: politika (öğe kararı, öznitelik ve stil süzgeci)
// ---------------------------------------------------------------------------
const H = (() => {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(KOK, 'public/js/html-temizle.js'), 'utf8'), ctx);
  return ctx.TakbisHtml;
})();

test('temizleyici: tehlikeli öğeler içerikleriyle atılır, biçim öğeleri kalır, tanınmayan açılır', () => {
  for (const e of ['base', 'meta', 'link', 'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'img', 'input', 'button', 'textarea', 'template', 'noscript']) {
    assert.equal(H.karar(e), 'at', e);
  }
  for (const e of ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'font', 'span', 'div', 'p', 'br', 'ul', 'ol', 'li', 'table', 'td']) {
    assert.equal(H.karar(e), 'tut', e);
  }
  for (const e of ['a', 'form', 'label', 'o:p', 'custom-el']) assert.equal(H.karar(e), 'ac', e);
});

test('temizleyici: yalnız izinli öznitelikler; on*, href, src, action atılır', () => {
  assert.equal(H.ozellik('onclick', 'alert(1)', 'B'), null);
  assert.equal(H.ozellik('onmouseover', 'x', 'SPAN'), null);
  assert.equal(H.ozellik('href', 'javascript:alert(1)', 'A'), null);
  assert.equal(H.ozellik('src', 'https://ornek.invalid/x.png', 'IMG'), null);
  assert.equal(H.ozellik('action', 'https://ornek.invalid/', 'FORM'), null);
  assert.equal(H.ozellik('class', 'MsoNormal', 'P'), null);
  assert.equal(H.ozellik('color', '#c00000', 'FONT'), '#c00000');
  assert.equal(H.ozellik('color', 'red', 'FONT'), 'red');
  assert.equal(H.ozellik('color', 'javascript:alert(1)', 'FONT'), null);
  assert.equal(H.ozellik('color', '#c00000', 'SPAN'), null);
  assert.equal(H.ozellik('size', '5', 'FONT'), '5');
  assert.equal(H.ozellik('size', '9', 'FONT'), null);
  assert.equal(H.ozellik('align', 'CENTER', 'DIV'), 'center');
  assert.equal(H.ozellik('align', 'expression(1)', 'DIV'), null);
  assert.equal(H.ozellik('colspan', '2', 'TD'), '2');
});

test('temizleyici: style yalnız editörün okuduğu özellikleri ve düz değerleri tutar', () => {
  assert.equal(H.stil('color: rgb(192, 0, 0); font-weight: bold; text-align: center'), 'color: rgb(192, 0, 0); font-weight: bold; text-align: center;');
  assert.equal(H.stil('background-color: rgb(255, 255, 0); text-decoration-line: underline line-through; font-size: 18px'),
    'background-color: rgb(255, 255, 0); text-decoration-line: underline line-through; font-size: 18px;');
  assert.equal(H.stil('background-image: url(https://ornek.invalid/iz.png); color: red'), 'color: red;');
  assert.equal(H.stil('color: red; behavior: url(x.htc)'), 'color: red;');
  assert.equal(H.stil('font-size: expression(alert(1))'), '');
  assert.equal(H.stil('color: url(javascript:alert(1))'), '');
  assert.equal(H.stil('color: \\72 ed'), '');
  assert.equal(H.stil('color: red !important; position: fixed; top: 0'), '');
  // DOM yoksa (Node) düz metin döner: hiçbir etiket geçmez
  assert.equal(H.temizle('<base href="https://ornek.invalid/"><b>x</b>'), '&lt;base href=&quot;https://ornek.invalid/&quot;&gt;&lt;b&gt;x&lt;/b&gt;');
});

// ---------------------------------------------------------------------------
// Şablon modeli: okunamayan belge
// ---------------------------------------------------------------------------
test('şablon modeli: okunamayan (eski biçimli taranmış) belgede okunamadi bayrağı ve "Hüküm verilemez"', () => {
  const pencere = { TakbisEk: { kaydet() {}, dinle() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(KOK, 'public/js/sablon.js'), 'utf8'), { window: pencere, console });
  const { modelKur } = pencere.TakbisSablon;
  const yardimci = { riskKarnesi: f.riskKarnesi, raporMetni: f.raporMetni, takyidatKumeleri: f.takyidatKumeleri, kayitMetni: f.kayitMetni, ipotekStandart: f.ipotekStandart, trPara: f.trPara };
  // Önceki sürümle kaydedilmiş taranmış belge: denetim alanı yok, bütün listeler boş
  const eski = { dosyaAdi: 'taranmis.pdf', uyari: 'Belgeden yalnızca 0 karakter metin okunabildi.', veri: { ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [] } };
  const m = modelKur(eski, { yardimci });
  assert.equal(m.okunamadi, true);
  assert.equal(m.kutukOzeti.hukum, 'Hüküm verilemez');
  assert.doesNotMatch(m.takyidat.metin, /bulunmamaktadır/);
  assert.doesNotMatch(m.kutukOzeti.kanaat, /rastlanmamıştır/);
  const okunan = modelKur({ dosyaAdi: 'x.pdf', veri: { tapuKayit: { adaParsel: '1/2' }, denetim: { durum: 'tam', uyarilar: [] } } }, { yardimci });
  assert.equal(okunan.okunamadi, false);
  assert.equal(okunan.kutukOzeti.hukum, 'Engel görünmüyor');
});
