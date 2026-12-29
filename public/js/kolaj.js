// Fotoğraf kolajı (yol haritası 6) — eklenti "kolaj": yer 'rapor', Word'de raporun sonu ('son').
//
// Fotoğraf tarayıcıda hazırlanır, ham hâliyle hiçbir yere gitmez: EXIF yönü düzeltilir, uzun kenar
// 1600 px'e küçültülür, JPEG (kalite 0,82) olarak yeniden kodlanır. 12 MP'lik bir telefon fotoğrafı
// böylece ~0,3–0,6 MB'a iner; 24 fotoğraflık bir Word isteği sunucunun gövde sınırına rahat sığar.
// Yeniden kodlama EXIF üst verisini (çekim konumu dahil) de taşımaz; rapora yalnızca görüntü girer.
//
// Saklama YALNIZCA bu tarayıcının IndexedDB'sindedir (public/js/depo.js, 'foto' deposu):
//   `${item.id}/${fotoId}` -> { blob, baslik, sira, en, boy, kucuk }
//   kucuk: ızgara önizlemesi için ~640 px'lik kopya (isteğe bağlı alan). Telefonda 24 tam boy
//   görseli ızgarada aynı anda çözmek belleği zorlar; önizleme bir kez, eklerken üretilir.
// Belgeye ait küçük ayar geçmiş kaydındadır: item.ekler.kolaj = { duzen: 3 } (yoksa 2 sütun).
// Belge geçmişten silinince fotoğraflarını depo.js siler; burada yalnızca bellekteki iz bırakılır.
// Word raporu istenince fotoğraflar data URL olarak isteğe eklenir (src/rapor-ekleri/kolaj.js);
// sunucu onları yalnızca o istek süresince bellekte işler.
(function (kok) {
  'use strict';

  const AD = 'kolaj';
  const AZAMI_FOTO = 24;
  const AZAMI_DOSYA_MB = 20;
  const AZAMI_DOSYA = AZAMI_DOSYA_MB * 1024 * 1024;
  const UZUN_KENAR = 1600;
  const KALITE = 0.82;
  const ONIZLEME_KENAR = 640;
  const ONIZLEME_KALITE = 0.74;
  // Word isteğinde fotoğrafların toplam data URL uzunluğu; sunucunun gövde sınırı 40 MB. Aşılırsa
  // (çok ayrıntılı 24 fotoğraf) yalnızca bu istek için 1200 px'e inilir, depodaki asıllar değişmez.
  const RAPOR_BUTCE = 30 * 1024 * 1024;
  const AZAMI_BASLIK = 120;
  const SURUKLE_TURU = 'application/x-takbis-foto';
  const YAZI = "Archivo, 'Segoe UI', Arial, sans-serif";
  const ONERILER = [
    'Dış Cephe', 'Bina Girişi', 'Salon', 'Mutfak', 'Banyo', 'Yatak Odası', 'Balkon', 'Manzara',
    'Ortak Alan', 'Otopark', 'Antre', 'Koridor', 'Çocuk Odası', 'Ebeveyn Banyosu', 'WC', 'Teras',
    'Bahçe', 'Çatı', 'Merdiven Holü', 'Asansör', 'Depo', 'Kazan Dairesi', 'Sokak Görünümü',
    'Çevre Yapılaşma', 'Sayaçlar',
  ];
  const KOTA_MESAJI = 'Tarayıcının yerel depolama alanı doldu; fotoğraf kaydedilemedi. Geçmişten eski belgeleri silerek yer açabilirsiniz (fotoğrafları da silinir).';
  const SINIR_MESAJI = `Belge başına en çok ${AZAMI_FOTO} fotoğraf eklenebilir. Yeni fotoğraf eklemek için önce birini silin.`;

  const sayfaVar = typeof document !== 'undefined';
  // Yükleme anında kok.TakbisEk yalnızca bir kuyruktur; ana betik onu gerçek kayıt defteriyle
  // DEĞİŞTİRİR. Bu yüzden geri çağrılarda her seferinde yeniden okunur.
  const E = () => kok.TakbisEk || {};
  const Y = () => E().yardimci || {};
  const esc = (s) => (Y().esc ? Y().esc(s)
    : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const ic = (ad) => (Y().ic ? Y().ic(ad) : '');
  const tirnak = (s) => `“${s}”`;
  const mb = (bayt) => (bayt / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: 1 });

  // ===========================================================================
  // Depo: IndexedDB (TakbisDepo). Açılamazsa (bazı gizli pencereler, eski tarayıcılar) fotoğraflar
  // bu oturumda bellekte tutulur ve kullanıcıya söylenir; Word raporu yine çalışır.
  // ===========================================================================
  const bellek = new Map();
  let depoKipi = null;             // Promise<'idb' | 'bellek'>
  let depoHatasi = null;
  function kip() {
    if (!depoKipi) {
      depoKipi = (async () => {
        const D = kok.TakbisDepo;
        if (!D) return 'bellek';
        try { await D.anahtarlar('foto', '\u0000'); return 'idb'; }
        catch (e) { depoHatasi = e; return 'bellek'; }
      })();
    }
    return depoKipi;
  }
  const depo = {
    async al(k) { return (await kip()) === 'idb' ? kok.TakbisDepo.al('foto', k) : bellek.get(k); },
    async koy(k, v) { if ((await kip()) === 'idb') return kok.TakbisDepo.koy('foto', k, v); bellek.set(k, v); },
    async sil(k) { if ((await kip()) === 'idb') return kok.TakbisDepo.sil('foto', k); bellek.delete(k); },
    async anahtarlar(onEk) {
      if ((await kip()) === 'idb') return kok.TakbisDepo.anahtarlar('foto', onEk);
      return [...bellek.keys()].filter((k) => k.startsWith(onEk));
    },
  };
  const kotaHatasi = (e) => !!e && (e.name === 'QuotaExceededError' || /quota|kota/i.test(String(e.message || '')));

  // Yazmalar tek sırada yürür: bir başlık değişikliği ile sıra değişikliği birbirini ezmesin,
  // silinen bir fotoğrafın geciken yazımı onu geri diriltmesin (yazım anında f.silindi bakılır).
  let yazmaZinciri = Promise.resolve();
  function sirayla(fn) {
    const p = yazmaZinciri.then(fn);
    yazmaZinciri = p.catch(() => {});
    return p;
  }
  const kayitOf = (f) => Object.assign(
    { blob: f.blob, baslik: f.baslik, sira: f.sira, en: f.en, boy: f.boy },
    f.kucuk ? { kucuk: f.kucuk } : {});
  // Fotoğrafın ait olduğu belge ("<belge>/<foto>" anahtarının ilk parçası)
  const sahibi = (f) => String(f.anahtar).slice(0, String(f.anahtar).lastIndexOf('/'));
  function kaydet(f) {
    // Belge bu ya da başka bir sekmede silindiyse (geçmiş eşitlendi) fotoğraf kaydı yeniden yaratılmaz
    return sirayla(() => (f.silindi || !belgeVar(sahibi(f)) ? undefined : depo.koy(f.anahtar, kayitOf(f))))
      .catch((e) => { if (bag) durumYaz(bag, esc(kotaHatasi(e) ? KOTA_MESAJI : 'Değişiklik kaydedilemedi: ' + e.message), 'hata'); });
  }

  async function fotolariOku(itemId) {
    const onEk = itemId + '/';
    const anahtarlar = await depo.anahtarlar(onEk);
    const kayitlar = await Promise.all(anahtarlar.map(async (k) => [String(k), await depo.al(k)]));
    return kayitlar
      .filter(([, v]) => v && v.blob)
      .map(([k, v]) => ({
        id: k.slice(onEk.length), anahtar: k, blob: v.blob, kucuk: v.kucuk || null,
        baslik: String(v.baslik || ''), sira: Number(v.sira) || 0, en: Number(v.en) || 0, boy: Number(v.boy) || 0,
      }))
      .sort((a, b) => (a.sira - b.sira) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const duzenAl = (item) => (item && item.ekler && item.ekler[AD] && Number(item.ekler[AD].duzen) === 3 ? 3 : 2);
  const yeniId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ===========================================================================
  // Görsel işleme (tarayıcı): çöz → yönü düzelt → küçült → JPEG
  // ===========================================================================
  function okunamadi(dosya) {
    const ad = String(dosya.name || '');
    if (/\.(heic|heif)$/i.test(ad) || /hei[cf]/i.test(dosya.type || '')) {
      return new Error('HEIC/HEIF biçimi bu tarayıcıda açılamıyor. Fotoğrafı JPEG olarak kaydedip yeniden ekleyin (iPhone’da: Ayarlar › Kamera › Biçimler › En Uyumlu).');
    }
    return new Error('görsel okunamadı; dosya bozuk ya da bu tarayıcının açamadığı bir biçimde olabilir (JPEG, PNG ya da WebP deneyin).');
  }

  // { kaynak, en, boy, birak } — kaynak çizilebilir (ImageBitmap ya da <img>), en/boy yönü düzeltilmiş
  async function coz(dosya) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(dosya, { imageOrientation: 'from-image' });
        return { kaynak: bmp, en: bmp.width, boy: bmp.height, birak: () => bmp.close() };
      } catch (_) { /* seçeneği tanımayan ya da biçimi çözemeyen tarayıcı: <img> yolu */ }
    }
    const url = URL.createObjectURL(dosya);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();   // <img> EXIF yönünü uygular (CSS image-orientation varsayılanı)
      if (!img.naturalWidth || !img.naturalHeight) throw new Error('boş görsel');
      return { kaynak: img, en: img.naturalWidth, boy: img.naturalHeight, birak: () => URL.revokeObjectURL(url) };
    } catch (_) {
      URL.revokeObjectURL(url);
      throw okunamadi(dosya);
    }
  }

  function tuval(en, boy) {
    const t = document.createElement('canvas');
    t.width = en; t.height = boy;
    return t;
  }
  // iOS Safari tuval belleğini toplam üzerinden sınırlar; işi biten tuval hemen bırakılır
  const tuvalBirak = (t) => { if (t) { t.width = 0; t.height = 0; } };
  function cizer(t) {
    const c = t.getContext('2d');
    if (!c) throw new Error('görsel işlenemedi (tarayıcı belleği yetmemiş olabilir).');
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    return c;
  }
  // 2 kattan büyük küçültmeler yarıya yarıya yapılır: tek adımda yapılınca (özellikle yüksek
  // kaliteli yumuşatmayı uygulamayan tarayıcılarda) ince çizgiler tırtıklanır.
  function kucult(kaynak, kEn, kBoy, en, boy) {
    let src = kaynak, w = kEn, h = kBoy, ara = null;
    while (w >= en * 2 && h >= boy * 2) {
      const t = tuval(Math.round(w / 2), Math.round(h / 2));
      cizer(t).drawImage(src, 0, 0, t.width, t.height);
      tuvalBirak(ara);
      ara = src = t; w = t.width; h = t.height;
    }
    const son = tuval(en, boy);
    const c = cizer(son);
    c.fillStyle = '#fff';               // saydam PNG, JPEG'de siyaha dönmesin
    c.fillRect(0, 0, en, boy);
    c.drawImage(src, 0, 0, en, boy);
    tuvalBirak(ara);
    return son;
  }
  const blobYap = (t, kalite) => new Promise((tamam, red) => t.toBlob(
    (b) => (b ? tamam(b) : red(new Error('görsel JPEG’e çevrilemedi (tarayıcı belleği yetmemiş olabilir).'))),
    'image/jpeg', kalite));

  // Dosya → { blob, kucuk, en, boy }
  async function fotoHazirla(dosya) {
    if (dosya.size > AZAMI_DOSYA) throw new Error(`dosya çok büyük (${mb(dosya.size)} MB); en çok ${AZAMI_DOSYA_MB} MB olabilir.`);
    if (dosya.type && !/^image\//i.test(dosya.type)) throw new Error('fotoğraf dosyası değil.');
    const g = await coz(dosya);
    let buyuk = null, kucukT = null;
    try {
      const k = Math.min(1, UZUN_KENAR / Math.max(g.en, g.boy));
      const en = Math.max(1, Math.round(g.en * k)), boy = Math.max(1, Math.round(g.boy * k));
      buyuk = kucult(g.kaynak, g.en, g.boy, en, boy);
      const blob = await blobYap(buyuk, KALITE);
      let kucuk = null;
      if (Math.max(en, boy) > ONIZLEME_KENAR * 1.25) {
        const k2 = ONIZLEME_KENAR / Math.max(en, boy);
        kucukT = kucult(buyuk, en, boy, Math.max(1, Math.round(en * k2)), Math.max(1, Math.round(boy * k2)));
        kucuk = await blobYap(kucukT, ONIZLEME_KALITE);
      }
      return { blob, kucuk, en, boy };
    } finally {
      g.birak();
      tuvalBirak(buyuk);
      tuvalBirak(kucukT);
    }
  }

  // Blob → data URL (FileReader yoksa — ör. testler — baytlardan base64). Önek türden bağımsız
  // image/jpeg|png kurulur: türü boş bir Blob "application/octet-stream" olarak okunur ve hem
  // sunucu hem şablon eklentisi yalnızca data:image/… kabul eder (tür zaten baytlardan bulunur).
  async function dataUrlYap(blob) {
    const tur = /^image\/png$/i.test(blob.type || '') ? 'image/png' : 'image/jpeg';
    let b64;
    if (typeof FileReader === 'function') {
      const sonuc = await new Promise((tamam, red) => {
        const r = new FileReader();
        r.onload = () => tamam(String(r.result || ''));
        r.onerror = () => red(r.error || new Error('Fotoğraf okunamadı.'));
        r.readAsDataURL(blob);
      });
      b64 = sonuc.slice(sonuc.indexOf(',') + 1);
    } else {
      const baytlar = new Uint8Array(await blob.arrayBuffer());
      let ikili = '';
      for (let i = 0; i < baytlar.length; i += 0x8000) ikili += String.fromCharCode.apply(null, baytlar.subarray(i, i + 0x8000));
      b64 = btoa(ikili);
    }
    return `data:${tur};base64,${b64}`;
  }

  // Yalnızca bütçe aşılınca: rapor isteği için daha küçük kopya (depodaki asıl değişmez)
  async function raporIcinKucult(blob) {
    const g = await coz(blob);
    let t = null;
    try {
      const k = Math.min(1, 1200 / Math.max(g.en, g.boy));
      t = kucult(g.kaynak, g.en, g.boy, Math.max(1, Math.round(g.en * k)), Math.max(1, Math.round(g.boy * k)));
      return await blobYap(t, 0.72);
    } finally { g.birak(); tuvalBirak(t); }
  }

  // ===========================================================================
  // Rapor ve şablon verisi (TakbisEk.raporVerisi / sablonVerisi)
  // ===========================================================================
  let bag = null;   // ekrandaki bölüm: { item, kok, fotolar: [...] | null (yükleniyor) }

  async function fotolarIcin(item) {
    if (!item || !item.id) return [];
    // Ekrandaki belgeyse bellekteki liste en günceldir (yazılmayı bekleyen başlık değişikliği dahil)
    if (bag && bag.item && bag.item.id === item.id && bag.fotolar) return bag.fotolar.slice();
    return fotolariOku(item.id);
  }
  async function disaAktar(item) {
    const liste = await fotolarIcin(item);
    let fotograflar = [];
    for (const f of liste) {
      fotograflar.push({ baslik: String(f.baslik || '').trim(), dataUrl: await dataUrlYap(f.blob), en: f.en, boy: f.boy });
    }
    const toplam = fotograflar.reduce((t, f) => t + f.dataUrl.length, 0);
    if (toplam > RAPOR_BUTCE && sayfaVar) {
      const kucukler = [];
      for (const [i, f] of liste.entries()) {
        kucukler.push(Object.assign({}, fotograflar[i], { dataUrl: await dataUrlYap(await raporIcinKucult(f.blob)) }));
      }
      fotograflar = kucukler;
    }
    return fotograflar;
  }
  async function raporVerisi(item) {
    const fotograflar = await disaAktar(item);
    return fotograflar.length ? { duzen: duzenAl(item), fotograflar } : null;
  }
  async function sablonVerisi(item) {
    return { fotograflar: await disaAktar(item) };
  }

  // ===========================================================================
  // Arayüz
  // ===========================================================================
  const urller = new Map();   // depo anahtarı -> önizleme object URL'i
  function onizlemeUrl(f) {
    let u = urller.get(f.anahtar);
    if (!u) { u = URL.createObjectURL(f.kucuk || f.blob); urller.set(f.anahtar, u); }
    return u;
  }
  function urlBirak(filtre) {
    for (const [k, u] of [...urller]) if (filtre(k)) { URL.revokeObjectURL(u); urller.delete(k); }
  }

  const etiket = (f) => (f.baslik.trim() ? tirnak(f.baslik.trim()) : 'Fotoğraf');
  const resimAdi = (f, no) => (f.baslik.trim() ? `${no}. fotoğraf: ${f.baslik.trim()}` : `${no}. fotoğraf`);
  const gorselEtiketi = () => `${ic('download')} Kolajı görsel indir`;

  function html(item) {
    if (!item || !item.id) return '';
    return `<div class="kj">
      <div class="kj-ekle" data-kj="alan">
        ${ic('foto')}
        <div class="kj-ekle-metin">
          <b data-kj="cagri" id="kj-cagri">Fotoğraf ekleyin</b>
          <span>Sürükleyip bırakın, panodan yapıştırın (Ctrl+V) ya da seçin; telefonda kamera da açılır.
            Belge başına en çok ${AZAMI_FOTO} fotoğraf, dosya başına ${AZAMI_DOSYA_MB} MB.</span>
        </div>
        <button type="button" class="copybtn wide" data-kj="sec" aria-describedby="kj-cagri">${ic('plus')} Fotoğraf seç</button>
        <input class="rr-ignore" type="file" accept="image/*" multiple hidden data-kj="dosya" tabindex="-1" aria-hidden="true">
      </div>
      <p class="kj-not">${ic('lock')}<span>Fotoğraflar yalnızca bu tarayıcıda saklanır; Word raporu oluşturulurken sunucuya gönderilir, saklanmaz.</span></p>
      <div class="plaka" data-kj="uyari" hidden></div>
      <div class="kj-arac" data-kj="arac" hidden>
        <fieldset class="kj-duzen">
          <legend class="etiket">Word düzeni</legend>
          <label class="cv-cat"><input type="radio" name="kj-duzen" value="2" data-kj="duzen"> 2 sütun</label>
          <label class="cv-cat"><input type="radio" name="kj-duzen" value="3" data-kj="duzen"> 3 sütun</label>
        </fieldset>
        <span class="kj-ipucu">Sırayı sürükleyerek ya da ok düğmeleriyle değiştirin.</span>
        <button type="button" class="copybtn wide" data-kj="gorsel">${gorselEtiketi()}</button>
      </div>
      <div class="kj-durum" data-kj="durum" role="status" aria-live="polite"></div>
      <p class="empty kj-bos" data-kj="bos" hidden>Henüz fotoğraf yok. Eklenen fotoğraflar Word raporunun sonuna “Fotoğraflar” başlığıyla, seçtiğiniz düzende girer.</p>
      <ol class="kj-izgara" data-kj="izgara" aria-label="Fotoğraflar" hidden></ol>
      <datalist id="kj-oneriler">${ONERILER.map((o) => `<option value="${esc(o)}"></option>`).join('')}</datalist>
    </div>`;
  }

  function ogeHtml(f, i, n) {
    const no = i + 1;
    return `<li class="kj-oge" data-id="${esc(f.id)}">
      <div class="kj-cerceve" draggable="true" title="Sırasını değiştirmek için sürükleyin">
        <img src="${esc(onizlemeUrl(f))}" alt="${esc(resimAdi(f, no))}" draggable="false" decoding="async">
      </div>
      <div class="kj-alt">
        <label class="kj-gizli" for="kj-b-${esc(f.id)}">${no}. fotoğrafın başlığı</label>
        <input id="kj-b-${esc(f.id)}" class="kj-baslik" type="text" list="kj-oneriler" maxlength="${AZAMI_BASLIK}"
          autocomplete="off" placeholder="Başlık (ör. Salon)" value="${esc(f.baslik)}" data-kj="baslik">
        <div class="kj-dugmeler">
          <span class="kj-no veri" aria-hidden="true">${no}</span>
          <button type="button" class="copybtn" data-kj="sola" title="Sola taşı" aria-label="${no}. fotoğrafı sola taşı"${i === 0 ? ' disabled' : ''}>${ic('sola')}</button>
          <button type="button" class="copybtn" data-kj="saga" title="Sağa taşı" aria-label="${no}. fotoğrafı sağa taşı"${i === n - 1 ? ' disabled' : ''}>${ic('saga')}</button>
          <button type="button" class="copybtn kj-sil" data-kj="sil" title="Sil" aria-label="${no}. fotoğrafı sil">${ic('trash')}</button>
        </div>
      </div>
    </li>`;
  }

  const sec = (b, ne) => b.kok.querySelector(`[data-kj="${ne}"]`);
  const doluMu = (b) => !!b.fotolar && b.fotolar.length >= AZAMI_FOTO;
  function durumYaz(b, metinHtml, tur) {
    const el = b && b.kok && sec(b, 'durum');
    if (!el) return;
    el.innerHTML = metinHtml || '';
    el.classList.toggle('kj-hata', tur === 'hata');
  }

  // Yeniden çizimde odak (ve yazılan alanda imleç) kaybolmasın. Yalnızca yeniden çizilen ızgaradaki
  // odak alınır; ızgara dışındaki öğeler (düzen seçimi, düğmeler) yerinde kaldığı için odakları zaten durur.
  function odakAl(kokEl) {
    const el = document.activeElement;
    const izgara = kokEl.querySelector('[data-kj="izgara"]');
    if (!el || !izgara || !izgara.contains(el) || !el.dataset || !el.dataset.kj) return null;
    const oge = el.closest('.kj-oge');
    let bas = null, son = null;
    try { bas = el.selectionStart; son = el.selectionEnd; } catch (_) { /* seçimi olmayan öğe */ }
    return { id: oge ? oge.dataset.id : null, kj: el.dataset.kj, bas, son };
  }
  function odakVer(kokEl, o) {
    if (!o) return;
    const oge = o.id ? kokEl.querySelector(`.kj-oge[data-id="${CSS.escape(o.id)}"]`) : null;
    const kap = oge || kokEl;
    let el = kap.querySelector(`[data-kj="${o.kj}"]`);
    // Sona/başa gelen fotoğrafta o yön düğmesi kapanır: odak öbür yön düğmesine geçer
    if (el && el.disabled && oge) el = oge.querySelector('[data-kj="sola"]:not([disabled]), [data-kj="saga"]:not([disabled])') || oge.querySelector('[data-kj="baslik"]');
    if (!el || el.disabled) return;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    if (o.bas != null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(o.bas, o.son); } catch (_) { /* yoksay */ } }
  }

  let isleyen = null;   // { itemId, sira, toplam } — sürmekte olan ekleme
  function ciz(b, odak) {
    if (!b || b !== bag || !b.kok.isConnected) return;
    const kokEl = b.kok;
    const liste = b.fotolar || [];
    const onceki = odak === undefined ? odakAl(kokEl) : odak;
    const izgara = sec(b, 'izgara');
    const duzen = duzenAl(b.item);
    izgara.style.setProperty('--kj-sutun', String(duzen));
    izgara.classList.toggle('kj-s3', duzen === 3);
    izgara.innerHTML = liste.map((f, i) => ogeHtml(f, i, liste.length)).join('');
    izgara.hidden = !liste.length;
    // Sıralama sürüklemesi sürerken çizildiyse (eklenen fotoğraf) kaynağın yerine gelen öğe de soluk kalır
    if (suruklenen && suruklenen.b === b) {
      const oge = izgara.querySelector(`.kj-oge[data-id="${CSS.escape(suruklenen.id)}"]`);
      if (oge) oge.classList.add('suruklenen');
    }
    sec(b, 'bos').hidden = !!liste.length || !b.fotolar;
    sec(b, 'arac').hidden = !liste.length;
    kokEl.querySelectorAll('[data-kj="duzen"]').forEach((r) => { r.checked = Number(r.value) === duzen; });
    // İşlem sürerken de seçim açık kalır (yeni dosyalar sıraya girer). Sınır dolunca düğme disabled
    // yapılmaz, aria-disabled olur: odaktaki düğme disabled olunca klavye odağı sayfa gövdesine
    // düşüyordu. Basılırsa durum satırı nedenini söyler (tikla).
    const dolu = doluMu(b);
    const secDugme = sec(b, 'sec');
    if (dolu) secDugme.setAttribute('aria-disabled', 'true'); else secDugme.removeAttribute('aria-disabled');
    sec(b, 'cagri').textContent = dolu ? `${AZAMI_FOTO} fotoğraf sınırına ulaşıldı` : 'Fotoğraf ekleyin';
    sec(b, 'alan').classList.toggle('dolu', dolu);
    // Bölüm başlığındaki sayaç (h3'ü ana sayfa kurar; sayaç bu bölüme aittir)
    const h3 = kokEl.querySelector(':scope > h3');
    if (h3) {
      let s = h3.querySelector('.sayi');
      if (!s) { s = document.createElement('span'); s.className = 'sayi'; h3.appendChild(s); }
      s.textContent = `${liste.length} / ${AZAMI_FOTO}`;
    }
    odakVer(kokEl, onceki);
  }

  async function yukle(b) {
    const kipNe = await kip();
    if (b !== bag) return;
    if (kipNe === 'bellek') {
      const u = sec(b, 'uyari');
      const neden = depoHatasi && depoHatasi.message ? `Tarayıcının bildirdiği: “${esc(depoHatasi.message)}”` : 'Bu tarayıcı yerel depolamayı (IndexedDB) açmadı.';
      u.innerHTML = `${ic('warn')}<div><b>Yerel depo kullanılamıyor; fotoğraflar sayfa kapanınca kaybolur.</b>
        <span class="alt">${neden} Gizli pencere kullanıyorsanız normal pencerede açın.
        Word raporuna eklemek bu oturumda yine çalışır.</span></div>`;
      u.hidden = false;
    }
    try {
      const liste = await fotolariOku(b.item.id);
      if (b !== bag) return;
      b.fotolar = liste;
    } catch (e) {
      if (b !== bag) return;
      b.fotolar = [];
      durumYaz(b, esc('Fotoğraflar yerel depodan okunamadı: ' + e.message), 'hata');
    }
    ciz(b);
    if (isleyen && isleyen.itemId === b.item.id) ilerlemeYaz(b);
  }

  // --- Ekleme ---------------------------------------------------------------
  let isZinciri = Promise.resolve();
  // Ekleme, başka belgeye geçilse de arkada sürer: sayfa o sırada kendini yenilemesin
  let surenEkleme = 0;
  (window.TakbisEngel = window.TakbisEngel || []).push(() => (surenEkleme ? 'Fotoğraflar ekleniyor; bitmesini bekleyin.' : ''));
  const belgeVar = (itemId) => (typeof E().bul === 'function' ? !!E().bul(itemId) : true);
  const ekrandaki = (itemId) => (bag && bag.item.id === itemId ? bag : null);
  const dosyaAdi = (d) => (d.name && d.name !== 'image.png' ? d.name : 'Panodaki görsel');

  function ilerlemeYaz(b) {
    if (!isleyen) return;
    durumYaz(b, `<span class="spin mini" aria-hidden="true"></span> Fotoğraflar hazırlanıyor… <span class="veri">${isleyen.sira}/${isleyen.toplam}</span>`);
  }

  function ekle(b, dosyaListesi) {
    const dosyalar = [...(dosyaListesi || [])];
    if (!dosyalar.length || !b || !b.item) return isZinciri;
    const itemId = b.item.id;
    surenEkleme++;
    isZinciri = isZinciri.then(() => topluEkle(itemId, dosyalar)).catch((e) => {
      console.error('Fotoğraf eklenemedi:', e);
      isleyen = null;
      const bb = ekrandaki(itemId);
      if (bb) { durumYaz(bb, esc('Fotoğraflar eklenemedi: ' + e.message), 'hata'); ciz(bb); }
    }).finally(() => { surenEkleme--; });
    return isZinciri;
  }

  async function topluEkle(itemId, dosyalar) {
    await yazmaZinciri;                     // bekleyen silme/sıra yazımları önce bitsin
    const kayitli = await fotolariOku(itemId);
    let sayi = kayitli.length;
    let sira = kayitli.reduce((m, f) => Math.max(m, f.sira), -1) + 1;
    const hatalar = [];
    let eklenen = 0, sinirKalan = 0, kotaKalan = 0, yenidenOku = false;
    isleyen = { itemId, sira: 0, toplam: dosyalar.length };
    for (let i = 0; i < dosyalar.length; i++) {
      if (!belgeVar(itemId)) break;
      if (sayi >= AZAMI_FOTO) { sinirKalan = dosyalar.length - i; break; }
      isleyen.sira = i + 1;
      const b0 = ekrandaki(itemId);
      if (b0) ilerlemeYaz(b0);
      const dosya = dosyalar[i];
      try {
        const h = await fotoHazirla(dosya);
        const id = yeniId();
        const f = { id, anahtar: itemId + '/' + id, blob: h.blob, kucuk: h.kucuk, baslik: '', sira: sira++, en: h.en, boy: h.boy };
        await sirayla(() => depo.koy(f.anahtar, kayitOf(f)));
        // Bu sırada belge silindiyse kayıt sahipsiz kalmasın
        if (!belgeVar(itemId)) { await sirayla(() => depo.sil(f.anahtar)); break; }
        sayi++; eklenen++;
        const b = ekrandaki(itemId);
        if (b && b.fotolar) {
          if (!b.fotolar.some((x) => x.id === f.id)) b.fotolar.push(f);
          ciz(b);
        } else if (b) yenidenOku = true;
      } catch (e) {
        // Kota dolunca sonraki dosyalar da sığmaz: durulur, kaydedilemeyenler tek mesajda söylenir
        if (kotaHatasi(e)) { kotaKalan = dosyalar.length - i; break; }
        hatalar.push(`${dosyaAdi(dosya)}: ${e.message}`);
      }
    }
    isleyen = null;
    const b = ekrandaki(itemId);
    if (!b) return;
    if (yenidenOku) { await yukle(b); if (b !== bag) return; }
    // Başarı nötr mürekkeple, sorunlar --yikici ile; ikisi aynı satırda karışmasın
    const parcalar = [];
    if (eklenen) parcalar.push(`<div>${esc(`${eklenen} fotoğraf eklendi.`)}</div>`);
    if (sinirKalan) parcalar.push(`<div class="kj-hatali">${esc(`${sinirKalan} dosya eklenmedi: belge başına en çok ${AZAMI_FOTO} fotoğraf eklenebilir.`)}</div>`);
    if (kotaKalan) parcalar.push(`<div class="kj-hatali">${esc(`${KOTA_MESAJI} Kaydedilemeyen: ${kotaKalan} dosya.`)}</div>`);
    if (hatalar.length) {
      parcalar.push(`<div class="kj-hatali">${hatalar.length === 1 ? 'Bir dosya' : esc(hatalar.length + ' dosya')} eklenemedi:<ul>${hatalar.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>`);
    }
    durumYaz(b, parcalar.join(''));
    ciz(b);
  }

  // --- Düzenleme --------------------------------------------------------------
  const bul = (b, id) => (b.fotolar || []).find((f) => f.id === id) || null;

  function baslikDegisti(b, el, hemen) {
    const oge = el.closest('.kj-oge');
    const f = oge && bul(b, oge.dataset.id);
    if (!f) return;
    f.baslik = String(el.value || '').slice(0, AZAMI_BASLIK);
    const img = oge.querySelector('img');
    if (img) img.alt = resimAdi(f, (b.fotolar || []).indexOf(f) + 1);
    clearTimeout(f.zamanlayici);
    f.zamanlayici = 0;
    if (hemen) kaydet(f);
    else f.zamanlayici = setTimeout(() => { f.zamanlayici = 0; kaydet(f); }, 400);
  }

  function siralariYaz(liste) {
    liste.forEach((f, i) => { if (f.sira !== i) { f.sira = i; kaydet(f); } });
  }
  function yerDegistir(b, i, j, odak) {
    const liste = b.fotolar;
    if (!liste || i === j || i < 0 || j < 0 || i >= liste.length || j >= liste.length) return;
    const [f] = liste.splice(i, 1);
    liste.splice(j, 0, f);
    siralariYaz(liste);
    ciz(b, odak);
    durumYaz(b, esc(`${etiket(f)} ${j + 1}. sıraya taşındı.`));
  }
  function tasi(b, id, yon, dugme) {
    const liste = b.fotolar || [];
    const i = liste.findIndex((f) => f.id === id);
    if (i < 0) return;
    yerDegistir(b, i, i + yon, { id, kj: dugme });
  }

  let sonSilinen = null;   // { itemId, f, konum, zamanlayici } — "Geri al" için
  function geriAlBirak() {
    if (!sonSilinen) return;
    clearTimeout(sonSilinen.zamanlayici);
    const anahtar = sonSilinen.f.anahtar;
    sonSilinen = null;
    urlBirak((k) => k === anahtar);
  }
  function sil(b, id) {
    const liste = b.fotolar;
    const i = liste ? liste.findIndex((f) => f.id === id) : -1;
    if (i < 0) return;
    const [f] = liste.splice(i, 1);
    f.silindi = true;
    clearTimeout(f.zamanlayici);
    sirayla(() => depo.sil(f.anahtar)).catch((e) => durumYaz(b, esc('Fotoğraf silinemedi: ' + e.message), 'hata'));
    geriAlBirak();
    const kayit = { itemId: b.item.id, f, konum: i, zamanlayici: 0 };
    kayit.zamanlayici = setTimeout(() => {
      if (sonSilinen !== kayit) return;
      geriAlBirak();
      const bb = ekrandaki(kayit.itemId);
      const d = bb && bb.kok.querySelector('[data-kj="geri"]');
      if (d) durumYaz(bb, '');
    }, 12000);
    sonSilinen = kayit;
    // Odak aynı yerdeki (yoksa bir önceki) fotoğrafın sil düğmesine; hiç kalmadıysa "Fotoğraf seç"e
    const komsu = liste[i] || liste[i - 1];
    ciz(b, komsu ? { id: komsu.id, kj: 'sil' } : { kj: 'sec' });
    durumYaz(b, `${esc(etiket(f))} silindi. <button type="button" class="cv-mini" data-kj="geri">Geri al</button>`);
  }
  function geriAl(b) {
    const s = sonSilinen;
    if (!s || s.itemId !== b.item.id || !b.fotolar) return;
    if (b.fotolar.length >= AZAMI_FOTO) { durumYaz(b, esc(`Geri alınamadı: belge başına en çok ${AZAMI_FOTO} fotoğraf olabilir.`), 'hata'); return; }
    clearTimeout(s.zamanlayici);
    sonSilinen = null;
    const f = s.f;
    f.silindi = false;
    b.fotolar.splice(Math.min(s.konum, b.fotolar.length), 0, f);
    siralariYaz(b.fotolar);
    kaydet(f);
    ciz(b, { id: f.id, kj: 'sil' });
    durumYaz(b, esc(`${etiket(f)} geri alındı.`));
  }

  function duzenYaz(b, duzen) {
    if (typeof E().veriYaz === 'function') E().veriYaz(b.item, AD, duzen === 3 ? { duzen: 3 } : undefined);
    ciz(b);
  }

  // --- Kolaj görseli (tuval → JPEG sayfa) --------------------------------------
  function sigdir(c, metin, enCok) {
    const s = String(metin || '');
    if (c.measureText(s).width <= enCok) return s;
    let t = s;
    while (t && c.measureText(t + '…').width > enCok) t = t.slice(0, -1);
    return t.trimEnd() + '…';
  }
  function kunye(item) {
    const t = (item && item.veri && item.veri.tapuKayit) || {};
    return [t.ilIlce, t.mahalleKoy, t.adaParsel ? `Ada/Parsel ${t.adaParsel}` : '', t.blokKatGiris ? `Blok/Kat/Giriş/BB ${t.blokKatGiris}` : '']
      .map((x) => String(x || '').trim()).filter(Boolean).join(' · ');
  }
  async function yaziTipiHazir() {
    if (!document.fonts || !document.fonts.load) return;
    const ornek = 'FOTOĞRAFLAR İıŞşĞğÜüÖöÇç';
    try { await Promise.all([document.fonts.load(`700 30px ${YAZI}`, ornek), document.fonts.load(`400 24px ${YAZI}`, ornek)]); }
    catch (_) { /* yedek yazı tipiyle sürer */ }
  }
  // Word'deki bölümle aynı dil: gri başlık şeridi, ince kenarlı çerçeveler, altta başlık
  async function kolajCiz(item, liste, sutun) {
    const W = 1800, KENAR = 72, ARA = 26, ALT = 58, UST = 150, SERIT = 64;
    const hucre = Math.floor((W - 2 * KENAR - (sutun - 1) * ARA) / sutun);
    const cerceve = Math.round(hucre * 3 / 4);
    const satir = Math.ceil(liste.length / sutun);
    const H = KENAR + UST + satir * (cerceve + ALT) + (satir - 1) * ARA + KENAR;
    const olcek = Math.min(1, Math.sqrt(16e6 / (W * H)));   // iOS Safari tuval alanı ~16,7 MP ile sınırlı
    await yaziTipiHazir();
    const t = tuval(Math.round(W * olcek), Math.round(H * olcek));
    try {
      const c = cizer(t);
      c.scale(olcek, olcek);
      c.fillStyle = '#fff';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#D9D9D9';
      c.fillRect(KENAR, KENAR, W - 2 * KENAR, SERIT);
      c.textBaseline = 'middle';
      c.fillStyle = '#16180F';
      c.font = `700 30px ${YAZI}`;
      c.fillText('FOTOĞRAFLAR', KENAR + 22, KENAR + SERIT / 2);
      c.font = `400 24px ${YAZI}`;
      c.fillStyle = '#4A4A4A';
      c.fillText(sigdir(c, kunye(item), W - 2 * KENAR), KENAR, KENAR + SERIT + (UST - SERIT) / 2);
      for (let i = 0; i < liste.length; i++) {
        const x = KENAR + (i % sutun) * (hucre + ARA);
        const y = KENAR + UST + Math.floor(i / sutun) * (cerceve + ALT + ARA);
        c.fillStyle = '#F2F2F2';
        c.fillRect(x, y, hucre, cerceve);
        const g = await coz(liste[i].blob);
        try {
          const o = Math.min(hucre / g.en, cerceve / g.boy);
          const w = g.en * o, h = g.boy * o;
          c.drawImage(g.kaynak, x + (hucre - w) / 2, y + (cerceve - h) / 2, w, h);
        } finally { g.birak(); }
        c.strokeStyle = '#A6A6A6';
        c.lineWidth = 2;
        c.strokeRect(x + 1, y + 1, hucre - 2, cerceve + ALT - 2);
        c.fillStyle = '#404040';
        c.font = `400 24px ${YAZI}`;
        c.textAlign = 'center';
        c.fillText(sigdir(c, liste[i].baslik.trim(), hucre - 28), x + hucre / 2, y + cerceve + ALT / 2);
        c.textAlign = 'left';
      }
      return await blobYap(t, 0.88);
    } finally { tuvalBirak(t); }
  }
  // İndirme adı ASCII'ye çevrilir: bazı sistemlerde (ör. UTF-8 olmayan yerel ayarlı Linux) tarayıcı
  // Türkçe harfli adı reddedip dosyayı "download" adıyla kaydediyor. Word adı da sunucuda ASCII.
  function indirmeAdi(item) {
    const TR = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };
    const ad = String((item && item.dosyaAdi) || '').replace(/\.pdf$/i, '')
      .replace(/[çÇğĞıİöÖşŞüÜ]/g, (h) => TR[h])
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7E]+/g, '_').replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
    return ad || 'takbis';
  }
  // Hazırlanırken düğme disabled yapılmaz (basılan düğme kapanınca klavye odağı sayfa gövdesine
  // düşer); aria-busy ile işaretlenir ve ikinci basış yok sayılır. "İndirildi" yazısı kendi
  // zamanlayıcısıyla geri döner: o sırada yeniden basılırsa eski yazı yeni etiketi ezmesin.
  let gorselZamanlayici = 0;
  async function gorselIndir(b, dugme) {
    const liste = (b.fotolar || []).slice();
    if (!liste.length || dugme.getAttribute('aria-busy') === 'true') return;
    clearTimeout(gorselZamanlayici);
    dugme.classList.remove('ok');
    dugme.setAttribute('aria-busy', 'true');
    dugme.setAttribute('aria-disabled', 'true');
    dugme.innerHTML = '<span class="spin mini" aria-hidden="true"></span> Hazırlanıyor…';
    let tamam = false;
    try {
      const blob = await kolajCiz(b.item, liste, duzenAl(b.item));
      if (typeof Y().download === 'function') Y().download(`${indirmeAdi(b.item)} - Fotograflar.jpg`, blob, 'image/jpeg');
      tamam = true;
    } catch (e) {
      durumYaz(b, esc('Kolaj görseli oluşturulamadı: ' + e.message), 'hata');
    } finally {
      dugme.removeAttribute('aria-busy');
      dugme.removeAttribute('aria-disabled');
      if (tamam) {
        dugme.innerHTML = `${ic('check')} İndirildi`;
        dugme.classList.add('ok');
        gorselZamanlayici = setTimeout(() => { dugme.innerHTML = gorselEtiketi(); dugme.classList.remove('ok'); }, 1300);
      } else {
        dugme.innerHTML = gorselEtiketi();
      }
    }
  }

  // --- Sürükle-bırak: dosya ekleme ve sıra değiştirme ---------------------------
  // suruklenen: sürmekte olan sıralama sürüklemesi { b, id } (dragover'da veri okunamaz, türler okunur).
  // Fotoğraflar eklenirken ızgara yeniden çizilir ve sürüklenen öğe DOM'dan sökülür; tarayıcı dragend'i
  // o sökülmüş öğeye gönderir, bölüme kabarcıklanmaz. Bu yüzden dragend kaynağın kendisinde de
  // dinlenir (surukleBasla) ve her olayda sürüklenenin türüne bakılır: dosya sürüklemesi ('Files'
  // var, sıralama türü yok) bayat kalmış bir sıralama durumunu siler, asla sıralama sanılmaz.
  let suruklenen = null;
  const turler = (ev) => [...((ev.dataTransfer && ev.dataTransfer.types) || [])];
  const dosyaSurukleniyor = (ev) => turler(ev).includes('Files');
  function siralamaSurukleniyor(b, ev) {
    if (!suruklenen) return false;
    const t = turler(ev);
    if (t.includes('Files') && !t.includes(SURUKLE_TURU)) { surukleBitti(suruklenen.b); return false; }
    return suruklenen.b === b;
  }
  function isaretTemizle(b) {
    b.kok.querySelectorAll('.kj-oge.once, .kj-oge.sonra').forEach((o) => o.classList.remove('once', 'sonra'));
  }
  // Işaretçinin altındaki (boşluktaysa en yakın) fotoğraf ve önüne mi ardına mı bırakılacağı
  function hedefBul(b, x, y) {
    let en = null;
    for (const oge of b.kok.querySelectorAll('.kj-oge')) {
      const r = oge.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
      const uzak = dx * dx + dy * dy;
      if (!en || uzak < en.uzak) en = { oge, uzak, sonra: x > r.left + r.width / 2 };
    }
    return en;
  }
  function surukleBasla(b, ev) {
    const cerceve = ev.target && ev.target.closest && ev.target.closest('.kj-cerceve');
    const oge = cerceve && cerceve.closest('.kj-oge');
    if (!oge || !b.kok.contains(oge)) return;
    if (suruklenen) surukleBitti(suruklenen.b);   // önceki sürüklemeden kalan iz
    suruklenen = { b, id: oge.dataset.id };
    ev.dataTransfer.effectAllowed = 'move';
    try { ev.dataTransfer.setData(SURUKLE_TURU, oge.dataset.id); } catch (_) { /* yoksay */ }
    oge.classList.add('suruklenen');
    // Kaynak sürükleme sırasında sökülürse dragend yalnızca ona gelir (yukarıdaki not)
    cerceve.addEventListener('dragend', () => { if (suruklenen && suruklenen.b === b) surukleBitti(b); }, { once: true });
  }
  function surukleUstunde(b, ev) {
    if (siralamaSurukleniyor(b, ev)) {
      const izgara = sec(b, 'izgara');
      isaretTemizle(b);
      if (!izgara.contains(ev.target)) { ev.dataTransfer.dropEffect = 'none'; return; }
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      const h = hedefBul(b, ev.clientX, ev.clientY);
      if (h && h.oge.dataset.id !== suruklenen.id) h.oge.classList.add(h.sonra ? 'sonra' : 'once');
      return;
    }
    if (dosyaSurukleniyor(ev)) {
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'copy';
      sec(b, 'alan').classList.add('surukle');
    }
  }
  function surukleAyrildi(b, ev) {
    // Chrome dragleave'de relatedTarget vermiyor; çocuk öğeler arasında geçerken de bu olay gelir.
    // Vurgu yalnızca işaretçi bölümün dışına çıkınca kalkar (yoksa titrer).
    const r = b.kok.getBoundingClientRect();
    if (ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom) return;
    sec(b, 'alan').classList.remove('surukle');
    isaretTemizle(b);
  }
  function surukleBitti(b) {
    suruklenen = null;
    if (!b.kok.isConnected) return;
    isaretTemizle(b);
    b.kok.querySelectorAll('.kj-oge.suruklenen').forEach((o) => o.classList.remove('suruklenen'));
    sec(b, 'alan').classList.remove('surukle');
  }
  function birakildi(b, ev) {
    if (siralamaSurukleniyor(b, ev)) {
      ev.preventDefault();
      const id = suruklenen.id;
      const izgara = sec(b, 'izgara');
      const h = izgara.contains(ev.target) ? hedefBul(b, ev.clientX, ev.clientY) : null;
      surukleBitti(b);
      const liste = b.fotolar || [];
      const i = liste.findIndex((f) => f.id === id);
      if (!h || i < 0 || h.oge.dataset.id === id) return;
      let j = liste.findIndex((f) => f.id === h.oge.dataset.id) + (h.sonra ? 1 : 0);
      if (i < j) j--;
      yerDegistir(b, i, j, null);
      return;
    }
    if (dosyaSurukleniyor(ev)) {
      ev.preventDefault();
      sec(b, 'alan').classList.remove('surukle');
      ekle(b, ev.dataTransfer.files);
    }
  }

  // --- Bağlama -------------------------------------------------------------------
  function tikla(b, ev) {
    const d = ev.target && ev.target.closest && ev.target.closest('[data-kj]');
    if (!d || !b.kok.contains(d)) return;
    const ne = d.dataset.kj;
    const oge = d.closest('.kj-oge');
    if (ne === 'sec' || ne === 'alan' || ne === 'cagri') {
      if (doluMu(b)) { durumYaz(b, esc(SINIR_MESAJI)); return; }
      const giris = sec(b, 'dosya');
      if (giris) giris.click();
    } else if (ne === 'sola' || ne === 'saga') {
      if (oge) tasi(b, oge.dataset.id, ne === 'sola' ? -1 : 1, ne);
    } else if (ne === 'sil') {
      if (oge) sil(b, oge.dataset.id);
    } else if (ne === 'gorsel') {
      gorselIndir(b, d);
    } else if (ne === 'geri') {
      geriAl(b);
    }
  }
  function degisti(b, ev) {
    const el = ev.target;
    const ne = el && el.dataset && el.dataset.kj;
    if (ne === 'dosya') {
      const dosyalar = [...(el.files || [])];
      el.value = '';
      ekle(b, dosyalar);
    } else if (ne === 'duzen') {
      if (el.checked) duzenYaz(b, el.value === '3' ? 3 : 2);
    } else if (ne === 'baslik') {
      baslikDegisti(b, el, true);
    }
  }

  function baglan(item, bolum) {
    if (!bolum || !item || !item.id) return;
    if (bag) {
      // Gecikmeli başlık yazımları hemen sıraya girer: önceki belge hemen ardından silinirse
      // geciken yazım onun kaydını sahipsiz olarak yeniden yaratmasın
      for (const f of bag.fotolar || []) if (f.zamanlayici) { clearTimeout(f.zamanlayici); f.zamanlayici = 0; kaydet(f); }
      if (bag.item.id !== item.id) urlBirak((k) => !k.startsWith(item.id + '/'));
    }
    const b = bag = { item, kok: bolum, fotolar: null };
    bolum.addEventListener('click', (ev) => tikla(b, ev));
    bolum.addEventListener('change', (ev) => degisti(b, ev));
    bolum.addEventListener('input', (ev) => { if (ev.target.dataset && ev.target.dataset.kj === 'baslik') baslikDegisti(b, ev.target, false); });
    bolum.addEventListener('dragstart', (ev) => surukleBasla(b, ev));
    bolum.addEventListener('dragover', (ev) => surukleUstunde(b, ev));
    bolum.addEventListener('dragleave', (ev) => surukleAyrildi(b, ev));
    bolum.addEventListener('drop', (ev) => birakildi(b, ev));
    bolum.addEventListener('dragend', () => surukleBitti(b));
    yukle(b);
  }

  // ===========================================================================
  // Sayfa bağlantısı
  // ===========================================================================
  if (sayfaVar) {
    // Kendi stil dosyası (eklenti sözleşmesi: CSS'ini kendisi ekler)
    if (!document.querySelector('link[href="/css/kolaj.css"]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/css/kolaj.css';
      document.head.appendChild(l);
    }
    // Yeni simgeler sayfanın simge kümesine eklenir; ic('foto') gibi her yerde aynı yoldan basılır
    // (24×24 ızgara, çizgi kalınlığı .ico'dan gelir)
    const SIMGELER = {
      'i-foto': '<path d="M3.5 8.5a1 1 0 0 1 1-1h3.2l1.6-2.5h5.4l1.6 2.5h3.2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/><circle cx="12" cy="13.2" r="3.4"/>',
      'i-sola': '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
      'i-saga': '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    };
    const kume = document.getElementById('i-arma');
    if (kume && kume.parentNode) {
      for (const [id, govde] of Object.entries(SIMGELER)) {
        if (document.getElementById(id)) continue;
        const s = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
        s.setAttribute('id', id);
        s.setAttribute('viewBox', '0 0 24 24');
        s.innerHTML = govde;   // SVG öğesinin innerHTML'i SVG ad alanında ayrıştırılır
        kume.parentNode.appendChild(s);
      }
    }

    // Panodan yapıştırma: bölümün içindeyken ya da bölüm ekrandayken ve odak bir metin alanında
    // değilken. Metin alanına yapılan yapıştırma kullanıcının metnidir; ona dokunulmaz
    // (başlık kutusuna yalnızca görsel içeren bir pano yapıştırılırsa fotoğraf olarak eklenir).
    const metinAlani = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA'
      || (el.tagName === 'INPUT' && !/^(radio|checkbox|button|submit|reset|file|range|color|image)$/i.test(el.type || '')));
    const gorunur = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 && r.top < (window.innerHeight || 0); };
    document.addEventListener('paste', (ev) => {
      const b = bag;
      if (!b || !b.kok.isConnected || !ev.clipboardData) return;
      const dosyalar = [];
      for (const it of ev.clipboardData.items || []) {
        if (it.kind === 'file' && /^image\//i.test(it.type)) { const f = it.getAsFile(); if (f) dosyalar.push(f); }
      }
      if (!dosyalar.length) return;
      const hedef = ev.target && ev.target.nodeType === 1 ? ev.target : document.activeElement;
      const icinde = !!hedef && b.kok.contains(hedef);
      if (metinAlani(hedef)) {
        if (!icinde || [...(ev.clipboardData.types || [])].includes('text/plain')) return;
      } else if (!icinde && !gorunur(b.kok)) return;
      ev.preventDefault();
      ekle(b, dosyalar);
    });
  }

  const ek = kok.TakbisEk;
  if (ek && typeof ek.kaydet === 'function') {
    ek.kaydet({
      ad: AD,
      baslik: 'Fotoğraflar',
      ikon: 'foto',
      yer: 'rapor',
      sira: 90,
      html,
      baglan,
      raporVerisi,
      sablonVerisi,
    });
    ek.dinle('belgeSilindi', (o) => {
      const id = o && o.id;
      if (!id) return;
      const onEk = id + '/';
      urlBirak((k) => k.startsWith(onEk));
      for (const k of [...bellek.keys()]) if (k.startsWith(onEk)) bellek.delete(k);
      if (sonSilinen && sonSilinen.itemId === id) { clearTimeout(sonSilinen.zamanlayici); sonSilinen = null; }
      if (bag && bag.item.id === id) {
        // Bekleyen başlık/sıra yazımları silinen belgenin kayıtlarını geri yaratmasın
        for (const f of bag.fotolar || []) { f.silindi = true; clearTimeout(f.zamanlayici); }
        bag = null;
      }
    });
    ek.dinle('gecmisTemizlendi', () => {
      urlBirak(() => true);
      bellek.clear();
      if (sonSilinen) { clearTimeout(sonSilinen.zamanlayici); sonSilinen = null; }
      if (bag) for (const f of bag.fotolar || []) { f.silindi = true; clearTimeout(f.zamanlayici); }
      bag = null;
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
