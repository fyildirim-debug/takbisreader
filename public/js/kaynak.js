// Kaynağı göster — PDF yan paneli ve alan vurgulama (yol haritası 4)
//
// Belge görünümündeki her kayıt satırı bir veri yolu taşır (data-kref: "tapuKayit.adaParsel",
// "tasinmazSerhBeyan.3", "ipotekler.0.hisseler.1" …). Satıra tıklanınca ya da odaktayken Enter'a
// basılınca PDF yan panelde açılır ve kaydın belgedeki yeri (koordinatlı motorun kaynak
// kutuları) vurgulanır.
//
// Bu dosya ana sayfayla birlikte yüklenir ve bilerek HAFİF tutulur: PDF'i yerel depoya yazar,
// satırları tıklanabilir/odaklanabilir yapar, "Belgeyi göster" düğmesini koyar. Panel arayüzü
// (kaynak-panel.mjs) ve pdf.js (~1,9 MB) ancak panel ilk açıldığında import() ile gelir.
//
// Gizlilik: panelin gösterdiği PDF kopyası bu tarayıcının IndexedDB'sinde (TakbisDepo 'pdf'
// deposu, anahtar item.id) tutulur; bu eklenti PDF'i sunucuya göndermez (sunucudaki şifreli
// 30 günlük arşiv ayrı bir şeydir: src/arsiv.js). Belge geçmişten silinince depodaki kopyası da
// silinir (depo.js); 200 belge sınırıyla düşen kayıtların sahipsiz kopyaları burada temizlenir.
(() => {
  const AD = 'kaynak';
  // Yükleme anında window.TakbisEk yalnızca kuyruktur; asıl kayıt defterine (aktif, veriYaz,
  // yardimci …) her seferinde güncel nesneden erişilir.
  const ek = () => window.TakbisEk;
  const depo = () => window.TakbisDepo;

  // Satır içindeki bu öğelere tıklama paneli açmaz (kopyala düğmesi, bağlantı, alan …)
  const ETKILESIMLI = 'a, button, input, select, textarea, label, summary, [contenteditable="true"], [role="button"]';
  // Klavye gezintisi bu kaplar içinde kalır: her bölüm tek sekme durağıdır, satırlar oklarla gezilir
  const GRUP = '.section, .doc-kimlik';

  // Bu oturumda yüklenen dosyalar. Depoya yazılamasa da (kota, gizli pencere) panel bu
  // oturumda gösterebilsin diye tutulur; File diskteki dosyaya başvurudur, belleğe okunmaz.
  const bellek = new Map();   // item.id -> File
  const yazimlar = new Map(); // item.id -> sürmekte olan depo yazımı (Promise)

  // Depo hatası → kullanıcıya söylenecek neden (panelde gösterilir)
  const NEDEN = {
    kota: 'tarayıcının bu siteye ayırdığı depolama alanı dolu',
    desteksiz: 'bu tarayıcı ya da pencere (ör. gizli pencere) yerel depolamaya izin vermiyor',
    sekme: 'yerel depo o sırada başka bir sekmede kullanılıyordu',
    hata: 'yerel depoya yazılamadı',
  };
  function depoHatasi(err) {
    const ad = err && err.name;
    const msg = String((err && err.message) || err || '');
    if (ad === 'QuotaExceededError' || /quota|kota/i.test(msg)) return 'kota';
    if (/başka bir sekmede/.test(msg)) return 'sekme';
    if (!depo() || ad === 'SecurityError' || ad === 'InvalidStateError' || /desteklemiyor|indexeddb/i.test(msg)) return 'desteksiz';
    return 'hata';
  }

  // Depo yazımını başlatır; panel açılırken süren yazım beklenir (yazılmadan okunmasın).
  // onay: kullanıcı "eşleşmiyor olabilir" uyarısına rağmen bu dosyayı kayda bağladı.
  function yazimBaslat(item, dosya, onay = false) {
    bellek.set(item.id, dosya);
    const yazim = pdfYaz(item, dosya, onay);
    yazimlar.set(item.id, yazim);
    // Aynı belge için daha yeni bir yazım başladıysa onun kaydını silme
    yazim.finally(() => { if (yazimlar.get(item.id) === yazim) yazimlar.delete(item.id); });
    return yazim;
  }

  async function pdfYaz(item, dosya, onay) {
    try {
      if (!depo()) throw new Error('Bu tarayıcı yerel depolamayı (IndexedDB) desteklemiyor.');
      await depo().koy('pdf', item.id, dosya);
      // Önceki başarısız denemenin notu ya da önceki dosyanın onayı kalmasın
      if (onay) ek().veriYaz(item, AD, { onay: true });
      else if (item.ekler && item.ekler[AD]) ek().veriYaz(item, AD, undefined);
      sahipsizleriTemizle();
      return { tamam: true };
    } catch (err) {
      // Sessizce geç: belge okundu, yalnızca kaynak paneli için kopya saklanamadı. Neden
      // geçmiş kaydına yazılır ki panel (sayfa yenilense de) nedenini söyleyebilsin.
      const neden = depoHatasi(err);
      console.warn('Kaynak PDF yerel depoya yazılamadı:', err);
      try { ek().veriYaz(item, AD, { hata: neden }); } catch (e) { /* geçmiş de dolu olabilir */ }
      return { tamam: false, neden };
    }
  }

  // Geçmişte karşılığı kalmayan PDF'leri siler (200 belge sınırı olay yaymadan keser).
  // Yalnızca bellekteki değil localStorage'daki geçmişe de bakılır: başka bir sekmenin yeni
  // eklediği belgenin PDF'i silinmesin.
  let temizlikZamani = 0;
  function sahipsizleriTemizle(gecikme = 4000) {
    clearTimeout(temizlikZamani);
    temizlikZamani = setTimeout(async () => {
      try {
        const idler = new Set((ek().gecmis ? ek().gecmis() : []).map((h) => h.id));
        let kayitli = [];
        try { kayitli = JSON.parse(localStorage.getItem('takbis_history_v1')) || []; } catch (e) { return; }
        for (const h of kayitli) if (h && h.id) idler.add(h.id);
        const anahtarlar = await depo().anahtarlar('pdf');
        for (const a of anahtarlar) if (!idler.has(a)) await depo().sil('pdf', a);
      } catch (e) { /* temizlik fırsatçıdır; bir dahaki sefere */ }
    }, gecikme);
  }

  // ---------------------------------------------------------------------------
  // Panel modülü: ilk ihtiyaçta yüklenir
  // ---------------------------------------------------------------------------
  let panelYuklemesi = null;
  function panel() {
    if (!panelYuklemesi) {
      panelYuklemesi = import('/js/kaynak-panel.mjs').then((m) => { m.kur(baglam); return m; });
      panelYuklemesi.catch(() => { panelYuklemesi = null; });
    }
    return panelYuklemesi;
  }
  // Panel yüklüyse çağır, değilse hiçbir şey yapma (yalnızca açık panelle ilgili olaylar için)
  function yukluyse(fn) { if (panelYuklemesi) panelYuklemesi.then(fn, () => {}); }

  async function goster(istek) {
    const item = istek.item || (ek().aktif && ek().aktif());
    if (!item) return;
    yuklenemediKaldir();
    let m;
    try {
      m = await panel();
    } catch (err) {
      console.error('Kaynak paneli yüklenemedi:', err);
      yuklenemediGoster(istek);
      return;
    }
    // Modül inerken başka belgeye geçildiyse eski belgenin satırı açılmasın
    const aktif = ek().aktif && ek().aktif();
    if (!aktif || aktif.id !== item.id) return;
    m.goster({ ...istek, item: aktif }).catch((err) => console.error('Kaynak paneli:', err));
  }

  // Panel modülü inemedi (ağ): sayfanın kendi uyarı dili (DESIGN.md .plaka, "Tekrar dene"
  // düğmeli; TKGM konum hatası gibi) tıklanan bölümün başında. alert() kullanılmaz.
  function yuklenemediKaldir() {
    document.querySelectorAll('#current .kp-yuklenemedi').forEach((x) => x.remove());
  }
  function yuklenemediGoster(istek) {
    const kok = document.getElementById('current');
    if (!kok) return;
    const tetik = istek.tetik && istek.tetik.isConnected ? istek.tetik : null;
    const p = document.createElement('div');
    p.className = 'plaka kp-yuklenemedi';
    p.setAttribute('role', 'alert');
    p.innerHTML = `${baglam.ic('warn')}<div><b>Kaynak paneli yüklenemedi.</b>
      <span class="alt">Bağlantınızı kontrol edip yeniden deneyin.</span></div>
      <button type="button" class="copybtn wide">${baglam.ic('refresh')} Tekrar dene</button>`;
    p.querySelector('button').addEventListener('click', () => {
      const kref = istek.kref || null;
      const yeniTetik = tetik && tetik.isConnected ? tetik : (kref ? baglam.satirBul(kref) : document.querySelector('#current .kp-belge-ac'));
      goster({ kref, tetik: yeniTetik });
    });
    const bolum = tetik && tetik.closest('.section');
    const baslik = bolum && bolum.querySelector(':scope > h3');
    const kunye = tetik && tetik.closest('.doc-title, .doc-kimlik');
    if (baslik) baslik.after(p);
    else if (kunye) kunye.after(p);
    else kok.prepend(p);
  }

  // Panel modülünün bu dosyadan kullandıkları
  const baglam = {
    NEDEN,
    // PDF'i bulur: önce yerel depo (kalıcı kopya), yoksa bu oturumda yüklenen dosya
    async pdfAl(item) {
      if (yazimlar.has(item.id)) await yazimlar.get(item.id);
      let depoNedeni = null;
      try {
        const blob = depo() ? await depo().al('pdf', item.id) : null;
        if (blob) return { blob, nereden: 'depo' };
      } catch (err) { depoNedeni = depoHatasi(err); }
      if (bellek.has(item.id)) return { blob: bellek.get(item.id), nereden: 'bellek' };
      return { blob: null, depoNedeni };
    },
    // Panelde seçilen dosyayı belgeye bağlar (başka cihazda okunmuş ya da silinmiş PDF)
    pdfKaydet: (item, dosya, { onay = false } = {}) => yazimBaslat(item, dosya, onay),
    depoNedeni: (item) => (item && item.ekler && item.ekler[AD] && item.ekler[AD].hata) || null,
    // Kayıtlı PDF "eşleşmiyor olabilir" denetimine takılsa da kullanıcı yerleri görmek istedi
    onayli: (item) => !!(item && item.ekler && item.ekler[AD] && item.ekler[AD].onay),
    onayVer(item) {
      if (!item) return;
      try { ek().veriYaz(item, AD, { ...((item.ekler && item.ekler[AD]) || {}), onay: true }); } catch (e) { /* geçmiş dolu */ }
    },
    satirlar(kref) {
      return kref ? [...document.querySelectorAll(`#current [data-kref="${CSS.escape(kref)}"]`)] : [];
    },
    satirBul: (kref) => baglam.satirlar(kref)[0] || null,
    // Panelde gösterilen kaydı belge görünümünde işaretler (null: işareti kaldır). Aynı alanı
    // iki öğe taşıyabilir (Ada/Parsel künyesi ve tapu kaydı satırı); ikisi de işaretlenir.
    secimIsaretle(kref) {
      document.querySelectorAll('#current .kp-secili').forEach((el) => {
        el.classList.remove('kp-secili');
        el.removeAttribute('aria-current');
      });
      const els = baglam.satirlar(kref);
      for (const el of els) { el.classList.add('kp-secili'); el.setAttribute('aria-current', 'true'); }
      return els;
    },
    dugmeGuncelle(acik) {
      const b = document.querySelector('#current .kp-belge-ac');
      if (b) b.setAttribute('aria-expanded', String(!!acik));
    },
    ic: (ad, ekSinif) => ek().yardimci.ic(ad, ekSinif),
    esc: (s) => ek().yardimci.esc(s),
  };

  // ---------------------------------------------------------------------------
  // Belge görünümü: satırlar, ipucu, "Belgeyi göster"
  // ---------------------------------------------------------------------------
  // Stil, betik yüklenirken eklenir (ilk çizimden önce inmeye başlasın; "Belgeyi göster"
  // düğmesi biçimsiz görünmesin)
  function stilEkle() {
    if (document.getElementById('kaynakCss')) return;
    const l = document.createElement('link');
    l.id = 'kaynakCss'; l.rel = 'stylesheet'; l.href = '/css/kaynak.css';
    document.head.appendChild(l);
  }
  // Ekran okuyucu için satırların ne yaptığını anlatan metin (aria-describedby doğrudan
  // başvurduğu için hidden olsa da okunur)
  function aciklamaEkle() {
    if (document.getElementById('kpSatirIpucu') || !document.body) return;
    const t = document.createElement('span');
    t.id = 'kpSatirIpucu'; t.hidden = true;
    t.textContent = 'Enter: belgedeki yerini yan panelde gösterir. Yukarı ve aşağı ok tuşlarıyla satırlar arasında gezinebilirsiniz.';
    document.body.appendChild(t);
  }

  // Her bölüm tek sekme durağıdır (roving tabindex): uzun bir banka raporunda 60+ satırı tek
  // tek Tab'la geçmek gerekmesin; satırlar arasında ok tuşlarıyla gezilir.
  function satirlariHazirla(kok) {
    const ilk = new Set();
    kok.querySelectorAll('[data-kref]').forEach((el) => {
      const grup = el.closest(GRUP) || kok;
      el.classList.add('kp-satir');
      el.setAttribute('aria-describedby', 'kpSatirIpucu');
      // Odaklanabilen satıra rol: tablo satırı (tr) kendi rolünü korur; künye satırları (.kv .row)
      // iç denetim içermez, Enter ile kaynağı açan bir düğme gibi duyurulur; içinde düğme olan
      // kartlar (ipotek) düğme olamaz (iç içe etkileşim), grup olarak duyurulur.
      if (el.tagName !== 'TR' && !el.hasAttribute('role')) el.setAttribute('role', el.matches('.kv .row') ? 'button' : 'group');
      el.tabIndex = ilk.has(grup) ? -1 : 0;
      ilk.add(grup);
    });
  }

  function gruptakiler(el, kok) {
    const grup = el.closest(GRUP) || kok;
    return [...grup.querySelectorAll('[data-kref]')];
  }

  function seciliMetinVar(el) {
    const s = window.getSelection && window.getSelection();
    return !!(s && !s.isCollapsed && String(s).trim() && s.containsNode(el, true));
  }

  // İnce ipucu: satırın üst cetveline oturan küçük etiket (kenar notu gibi). Tek öğe, belgeye
  // göre konumlanır; tıklamayı engellemez. Dar öğelerde (Ada/Parsel künyesi) yerine altı
  // noktalı çizgi çıkar (CSS), etiket komşu metni örtmesin.
  let ipucu = null, ipucuHedef = null, ipucuKlavye = false;
  function ipucuGoster(el, klavye) {
    ipucuHedef = el; ipucuKlavye = klavye;
    // Satırın GÖRÜNEN kısmı: geniş tablo kendi kabında yatay kayar (dar ekranda, panel
    // açıkken); etiket görünmeyen uca konup sayfayı yana taşırmasın
    let sol = 0, sag = 0;
    if (el) {
      const r = el.getBoundingClientRect();
      const kap = el.parentElement && el.parentElement.closest('.section, .ipotek-card');
      const k = kap ? kap.getBoundingClientRect() : r;
      sol = Math.max(r.left, k.left, 0);
      sag = Math.min(r.right, k.right, document.documentElement.clientWidth);
    }
    if (!el || sag - sol < 200) {
      if (ipucu) ipucu.classList.remove('gor');
      return;
    }
    if (!ipucu) {
      ipucu = document.createElement('div');
      ipucu.className = 'kp-ipucu';
      ipucu.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ipucu);
    }
    ipucu.innerHTML = baglam.ic('eye') + (klavye ? 'Enter · kaynakta göster' : 'Kaynakta göster');
    ipucu.style.left = '0px';
    ipucu.style.top = '0px';
    const g = ipucu.offsetWidth, y = ipucu.offsetHeight;
    // Etiket satırın üst cetveline oturur; tablonun ilk satırında üstte başlık hücresi
    // olduğundan (YEVMİYE vb. örtülmesin) alt cetvele
    const r = el.getBoundingClientRect();
    const ilkSatir = el.tagName === 'TR' && !el.previousElementSibling;
    ipucu.style.left = Math.round(window.scrollX + sag - g - 8) + 'px';
    ipucu.style.top = Math.round(window.scrollY + (ilkSatir ? r.bottom : r.top) - y / 2) + 'px';
    ipucu.classList.add('gor');
  }

  // Panel kapalıyken tıklanan satırın bekleyen açılışı (aşağıda) ve ait olduğu belge;
  // görünüm başka belgeye geçince iptal edilir
  let bekleyenTik = 0, bekleyenBelge = null;
  const bagliKokler = new WeakSet();
  function kokuBagla(kok) {
    if (bagliKokler.has(kok)) return;
    bagliKokler.add(kok);

    kok.addEventListener('click', (e) => {
      const el = e.target.closest('[data-kref]');
      if (!el || !kok.contains(el)) return;
      // Satır İÇİNDEKİ düğme/bağlantı kendi işini yapar; satırın kendisi (role=button) sayılmaz
      const etkilesimli = e.target.closest(ETKILESIMLI);
      if (etkilesimli && etkilesimli !== el && el.contains(etkilesimli)) return;
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      // Çift/üçlü tık sözcük ya da satır seçiyor; paneli açma
      if (e.detail > 1) { clearTimeout(bekleyenTik); return; }
      if (seciliMetinVar(el)) return;
      clearTimeout(bekleyenTik);
      // Tıklama anındaki belge ve satır: bekleme sırasında başka belgeye geçilirse açılış
      // iptal olur; aynı belge yeniden çizildiyse satırın yeni kopyası kullanılır
      const item = ek().aktif && ek().aktif();
      const kref = el.dataset.kref;
      const ac = () => {
        const simdi = ek().aktif && ek().aktif();
        if (!item || !simdi || simdi.id !== item.id) return;
        const tetik = el.isConnected ? el : baglam.satirBul(kref);
        if (!tetik || seciliMetinVar(tetik)) return;
        goster({ item: simdi, kref, tetik });
      };
      // Kapalı panel açılınca içerik daralır ve satırlar yeniden dizilir; çift tıklamanın
      // ikinci tıkı kayan metne düşmesin diye açılış kısa bir süre bekler. Panel zaten
      // açıksa düzen değişmez, beklemeye gerek yok.
      if (document.querySelector('.kp-panel:not([hidden])')) ac();
      else { bekleyenBelge = item && item.id; bekleyenTik = setTimeout(ac, 230); }
    });

    kok.addEventListener('keydown', (e) => {
      const el = e.target;
      if (!(el instanceof Element) || !el.matches('[data-kref]')) return; // satır içindeki düğmeler kendi işini yapar
      if (e.key === 'Enter') {
        e.preventDefault();
        goster({ kref: el.dataset.kref, tetik: el });
        return;
      }
      const liste = gruptakiler(el, kok);
      const i = liste.indexOf(el);
      let j;
      if (e.key === 'ArrowDown') j = Math.min(liste.length - 1, i + 1);
      else if (e.key === 'ArrowUp') j = Math.max(0, i - 1);
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = liste.length - 1;
      else return;
      e.preventDefault();
      if (j !== i && liste[j]) liste[j].focus();
    });

    // Odaklanan satır (tıkla ya da oklarla) bölümün sekme durağı olur
    kok.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!(el instanceof Element) || !el.matches('[data-kref]')) return;
      for (const x of gruptakiler(el, kok)) x.tabIndex = x === el ? 0 : -1;
      ipucuGoster(el.matches(':focus-visible') ? el : null, true);
    });
    kok.addEventListener('focusout', () => ipucuGoster(null));

    // Yalnızca fare: dokunmatik ekranda "üstüne gelme" yoktur, dokunuş sanal bir fare olayı da
    // üretir ve ipucu her dokunuşta belirirdi. Klavyeyle odaklanan satırın ipucunu ise yalnızca
    // odak kaybı ya da farenin başka bir satıra gelmesi değiştirir: odak sayfayı kaydırınca
    // tarayıcı sabit duran imleç için de pointerover üretir, o olay klavye ipucunu silmesin.
    kok.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const el = e.target.closest('[data-kref]');
      const ic = e.target.closest(ETKILESIMLI);
      const hedef = el && kok.contains(el) && !(ic && ic !== el && el.contains(ic)) ? el : null;
      if (!hedef && ipucuKlavye) return;
      ipucuGoster(hedef, false);
    });
    kok.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !ipucuKlavye) ipucuGoster(null);
    });
    // Tablo kendi kabında kayınca (yana kaydırma; odaklanan satır görünür alana alınırken)
    // etiket satırla birlikte yeniden konumlanır
    let kaymaBekliyor = false;
    const yenidenKonumla = () => {
      if (!ipucuHedef || kaymaBekliyor) return;
      kaymaBekliyor = true;
      requestAnimationFrame(() => {
        kaymaBekliyor = false;
        if (ipucuHedef && ipucuHedef.isConnected) ipucuGoster(ipucuHedef, ipucuKlavye);
        else ipucuGoster(null);
      });
    };
    kok.addEventListener('scroll', yenidenKonumla, true);
    // Sonradan gelen içerik (TKGM konum plakası, harita) düzeni kaydırırsa da
    if (window.ResizeObserver) new ResizeObserver(yenidenKonumla).observe(kok);
    window.addEventListener('resize', () => ipucuGoster(null));
  }

  function dugmeEkle(item, kok) {
    const baslik = kok.querySelector('.doc-title');
    if (!baslik || baslik.querySelector('.kp-belge-ac')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'copybtn wide kp-belge-ac';
    b.title = 'PDF belgesini yan panelde aç';
    // aria-controls yalnız panel varken anlamlıdır: ilk açılışa dek panel DOM'da yok
    if (document.getElementById('kaynakPanel')) b.setAttribute('aria-controls', 'kaynakPanel');
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = baglam.ic('eye') + '<span>Belgeyi göster</span>';
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-expanded') === 'true') { yukluyse((m) => m.kapat()); return; }
      b.setAttribute('aria-controls', 'kaynakPanel');
      goster({ kref: null, tetik: b });
    });
    baslik.appendChild(b);
  }

  // ---------------------------------------------------------------------------
  // Kayıt ve olaylar
  // ---------------------------------------------------------------------------
  stilEkle();
  // Kayıt defterinde adıyla yer alsın; belge görünümüne bölüm eklemez (html yok)
  ek().kaydet({ ad: AD, baslik: 'Kaynağı göster', ikon: 'eye', yer: 'kayit', sira: 0 });

  ek().dinle('belgeEklendi', ({ item, dosya }) => {
    if (item && dosya) yazimBaslat(item, dosya);
  });

  ek().dinle('belgeSilindi', ({ id }) => {
    // Depodaki kopyayı depo.js siler; burada bellek ve açık panel
    bellek.delete(id);
    yukluyse((m) => m.belgeSilindi(id));
  });

  ek().dinle('gecmisTemizlendi', () => {
    bellek.clear();
    yukluyse((m) => m.belgeSilindi(null));
  });

  ek().dinle('gorunum', ({ item, kok }) => {
    // Bekleyen açılış başka belgeye aitse düşer (ac() de denetler; burada erken bırakılır)
    if (!item || item.id !== bekleyenBelge) clearTimeout(bekleyenTik);
    if (!kok) return;
    stilEkle();
    aciklamaEkle();
    kokuBagla(kok);
    satirlariHazirla(kok);
    dugmeEkle(item, kok);
    if (ipucu) ipucu.classList.remove('gor');
    yukluyse((m) => m.gorunumDegisti(item));
  });

  // Önceki sürümlerden ya da 200 sınırından kalan sahipsiz kopyalar için açılışta bir kez
  // (sayfa sakinleşince) temizlik
  window.addEventListener('load', () => {
    try { if (localStorage.getItem('takbis_history_v1')) sahipsizleriTemizle(8000); } catch (e) { /* yok */ }
  });
})();
