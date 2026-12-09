# pdf.js — tarayıcı derlemesi

| | |
|---|---|
| Paket | `pdfjs-dist` **6.5.438** (derleme `0a4153349`), Mozilla Foundation |
| Lisans | Apache-2.0 — `LICENSE` (paketin kendi lisans dosyası) |
| Kaynak | `node_modules/pdfjs-dist/legacy/build/pdf.min.mjs` ve `pdf.worker.min.mjs`, **değiştirilmeden** kopyalandı |

Kullanan sayfalar ikisi de `public/js/pdfjs.mjs` yükleyicisinden geçer (sürüm yolu, worker
adresi ve güvenlik ayarları tek yerde):

- ana sayfa — "Kaynağı göster" paneli (`public/js/kaynak-panel.mjs`), panel ilk açıldığında
  `import()` ile yüklenir; ana sayfanın ilk yükü artmaz,
- alan ölçümü (`public/olcum/olcum.js`), ilk PDF açıldığında yüklenir.

Neden `legacy`: eski Safari/Chromium sürümleri için dolgu (polyfill) içerir; sunucudaki okuma
motoru da (`src/belge/pdf.js`) aynı derlemeyi kullanır.

Yalnızca bu iki dosya gerekir: TAKBİS belgelerinin yazı tipleri gömülüdür, görüntüleri
JPEG/Flate'tir; `cmaps`, `standard_fonts`, `wasm` (JPX/JBIG2 çözücüleri) ve `iccs` gerekmez.
`GlobalWorkerOptions.rendererSrc` verilmediği için pdf.js 6 sayfayı ana iş parçacığında
canvas'a çizer (`pdf.renderer.min.mjs` gerekmez). pdf.js 6'da yazı tipi için `eval` yolu
yoktur; yükleyici yine de `isEvalSupported: false` geçer (eski bir derleme konursa da
CVE-2024-4367 yolu kapalı kalsın).

## Güncelleme

`pdfjs-dist` sürümü değiştiğinde (ör. güvenlik güncellemesi):

```bash
npm run vendor:pdfjs
npm test
```

`test/vendor-pdfjs.test.js` buradaki kopyanın kurulu paketle bayt bayt aynı olduğunu denetler;
paket güncellenip kopya unutulursa `npm test` (ve Docker derlemesi) kırılır. Bu dosyadaki
sürüm satırını da güncelleyin.
