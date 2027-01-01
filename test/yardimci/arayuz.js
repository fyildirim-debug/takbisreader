/**
 * Arayüzün (public/index.html, satır içi betik) saf işlevlerini Node'da çalıştırır.
 * Rapor metni, Kütük Özeti ve tekilleştirme tarayıcıda koşar; bunları sınamak için
 * adı verilen işlev ve sabitler betikten olduğu gibi kesilip bir vm bağlamında
 * kurulur (DOM gerekmez). Kesme süslü/köşeli parantez dengesine dayanır; bir işlev
 * bulunamazsa ya da kesilen kod derlenmezse açık bir hata verir.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const HTML = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'index.html');

function kes(kaynak, ad) {
  const sabit = ad.startsWith('const ');
  const bas = kaynak.indexOf(sabit ? `${ad} = ` : `function ${ad}(`);
  if (bas < 0) throw new Error(`index.html içinde bulunamadı: ${ad}`);
  let i;
  if (sabit) i = kaynak.indexOf('[', bas);
  else {
    // Gövde, parametre listesini kapatan ')' sonrasındaki ilk '{' ile başlar
    let d = 0, q = kaynak.indexOf('(', bas);
    for (; q < kaynak.length; q++) {
      if (kaynak[q] === '(') d++;
      else if (kaynak[q] === ')' && --d === 0) break;
    }
    i = kaynak.indexOf('{', q);
  }
  const [ac, kapa] = sabit ? ['[', ']'] : ['{', '}'];
  for (let k = i, d = 0; k < kaynak.length; k++) {
    if (kaynak[k] === ac) d++;
    else if (kaynak[k] === kapa && --d === 0) return kaynak.slice(bas, k + 1) + (sabit ? ';' : '');
  }
  throw new Error(`index.html içinde kapanmayan blok: ${ad}`);
}

/** @param {string[]} adlar  işlev adları ya da 'const AD' (dizi sabitleri) */
export function arayuzIslevleri(adlar) {
  const kaynak = fs.readFileSync(HTML, 'utf8');
  const islevler = adlar.filter((a) => !a.startsWith('const '));
  const kod = `${adlar.map((a) => kes(kaynak, a)).join('\n')}\n;globalThis.__disari = { ${islevler.join(', ')} };`;
  const baglam = vm.createContext({});
  // Sayfa bu dosyayı satır içi betikten önce yükler (kaydın devre etkisi, para okuma)
  vm.runInContext(fs.readFileSync(path.join(path.dirname(HTML), 'js', 'takyidat-kural.js'), 'utf8'), baglam, { filename: 'takyidat-kural.js' });
  vm.runInContext(kod, baglam, { filename: 'index.html (kesit)' });
  return baglam.__disari;
}
