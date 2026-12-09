// Uzman editörü HTML'i için temizleyici (public/index.html → sanitizeHtml).
//
// "Raporu Doldur" editörleri (contenteditable) içeriğini item.bolumler'de HTML olarak saklar; belge
// açılınca innerHTML ile geri basılır. Saklanan değer güvenilmez sayılır: elle ya da başka bir açıkla
// değiştirilmiş olabilir. Örneğin <base href> sayfanın bütün göreli isteklerini (PDF yükleme dahil)
// başka bir alan adına yönlendirirdi. Bu yüzden yalnız biçimlendirme kalır:
//   - Tehlikeli öğeler içerikleriyle birlikte atılır: betik, stil, çerçeve, gömülü nesne, form
//     denetimleri, svg/math, görsel ve medya, <base>, <meta>, <link>, <template>…
//   - Editörün ürettiği ve okuduğu biçim/yapı öğeleri (b, i, u, s, font, span, div, p, br, listeler,
//     başlıklar, tablolar…) kalır; editorToBlocks ve şablonun düz metin çevirisi bunları okur.
//   - Tanınmayan öğeler (a, form, label, Word'den gelen o:p…) açılır: içindeki metin kalır, kendisi gider.
//   - Öznitelikler beyaz listeden: style (yalnız editörün okuduğu özellikler; url(), ifade, kaçış yok),
//     font color/size, align, td/th colspan/rowspan. on*, href, src, action, formaction … hiçbiri kalmaz.
// Ayrıştırma DOMParser ile AYRI ve etkisiz bir belgede yapılır: görsel yüklenmez, betik çalışmaz
// (sayfanın kendi belgesinde innerHTML'e verilen <img> isteği, temizlenmeden önce başlardı).
(function (kok) {
  'use strict';

  const XHTML = 'http://www.w3.org/1999/xhtml';
  // İçeriğiyle birlikte atılanlar
  const AT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'PARAM',
    'LINK', 'META', 'BASE', 'TITLE', 'HEAD', 'TEMPLATE', 'NOSCRIPT', 'NOEMBED', 'NOFRAMES', 'SVG', 'MATH',
    'IMG', 'IMAGE', 'PICTURE', 'SOURCE', 'TRACK', 'VIDEO', 'AUDIO', 'CANVAS', 'MAP', 'AREA', 'INPUT', 'BUTTON',
    'SELECT', 'OPTION', 'OPTGROUP', 'TEXTAREA', 'DATALIST', 'OUTPUT', 'PROGRESS', 'METER', 'DIALOG', 'PORTAL',
    'SLOT', 'XMP', 'PLAINTEXT', 'LISTING']);
  // Olduğu gibi kalanlar (öznitelikleri süzülerek)
  const TUT = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS', 'FONT', 'SPAN', 'DIV', 'P',
    'BR', 'WBR', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE',
    'CODE', 'SUB', 'SUP', 'SMALL', 'BIG', 'MARK', 'HR', 'CENTER', 'Q', 'CITE', 'ABBR', 'DFN', 'KBD', 'SAMP',
    'VAR', 'TT', 'ADDRESS', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'COLGROUP', 'COL']);
  // editorToBlocks'un okuduğu satır içi stiller
  const STIL = new Set(['font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'color',
    'background-color', 'font-size', 'text-align']);

  /** Öğe kararı: 'at' (içeriğiyle) | 'tut' | 'ac' (içeriği kalır, öğe gider) */
  function karar(etiket) {
    const ad = String(etiket || '').toUpperCase();
    if (AT.has(ad)) return 'at';
    return TUT.has(ad) ? 'tut' : 'ac';
  }

  /** style değerinden yalnız izinli özellikler; değer renk, sayı, birim ya da anahtar sözcük olmalı */
  function stil(metin) {
    const out = [];
    for (const parca of String(metin || '').split(';')) {
      const i = parca.indexOf(':');
      if (i < 0) continue;
      const ad = parca.slice(0, i).trim().toLowerCase();
      const deger = parca.slice(i + 1).trim();
      if (!STIL.has(ad) || !deger || deger.length > 80) continue;
      if (/url\s*\(|expression|javascript|@import|\\/i.test(deger)) continue;
      if (!/^[#(),.%\s\w-]+$/.test(deger)) continue;
      out.push(`${ad}: ${deger};`);
    }
    return out.join(' ');   // tarayıcının yazdığı biçim ("a: b; c: d;"): temizlenen HTML kendisiyle aynı kalır
  }

  /** İzinli öznitelik değeri ya da null (öznitelik atılır) */
  function ozellik(ad, deger, etiket) {
    const a = String(ad || '').toLowerCase();
    const e = String(etiket || '').toUpperCase();
    const v = String(deger == null ? '' : deger).trim();
    if (a === 'style') return stil(v) || null;
    if (a === 'align') return /^(left|right|center|justify)$/i.test(v) ? v.toLowerCase() : null;
    if (e === 'FONT' && a === 'color') return /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i.test(v) ? v : null;
    if (e === 'FONT' && a === 'size') return /^[1-7]$/.test(v) ? v : null;
    if ((e === 'TD' || e === 'TH') && (a === 'colspan' || a === 'rowspan')) return /^\d{1,3}$/.test(v) ? v : null;
    return null;
  }

  function gez(el) {
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) continue;                       // metin
      if (n.nodeType !== 1) { n.remove(); continue; }       // yorum, işlem talimatı, CDATA
      const ad = String(n.localName || n.nodeName).toUpperCase();
      const k = n.namespaceURI === XHTML ? karar(ad) : 'at';   // svg/math ad alanı: hepsi atılır
      if (k === 'at') { n.remove(); continue; }
      gez(n);                                               // önce çocuklar
      if (k === 'ac') { n.replaceWith(...Array.from(n.childNodes)); continue; }
      for (const at of Array.from(n.attributes)) {
        const v = ozellik(at.name, at.value, ad);
        if (v == null) n.removeAttribute(at.name);
        else if (v !== at.value) n.setAttribute(at.name, v);
      }
    }
  }

  const kacir = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Güvenilmeyen HTML → yalnız biçimlendirme içeren HTML */
  function temizle(html) {
    const metin = String(html == null ? '' : html);
    if (!metin) return '';
    if (typeof kok.DOMParser !== 'function') return kacir(metin);   // DOM yoksa (Node) düz metin
    const belge = new kok.DOMParser().parseFromString('<!DOCTYPE html><html><body>' + metin, 'text/html');
    gez(belge.body);
    return belge.body.innerHTML;
  }

  kok.TakbisHtml = { temizle, karar, stil, ozellik };
})(typeof window !== 'undefined' ? window : globalThis);
