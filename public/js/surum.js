// Açık kalan sekmeleri yeni sürüme geçirir.
//
// Sayfa ara sıra /surum'a bakar; yayındaki arayüz sayfanın kendi sürümünden (html data-surum) farklıysa:
//  - sekme boştaysa (1 dk dokunulmamış, açık belgede çalışılmamış) kendiliğinden yenilenir,
//  - kullanıcı açık belgede çalıştıysa ya da "Sonra" dediyse 30 dk dokunulmamasını bekler; şerit durur,
//  - yenilemeyle kaybolacak bir iş varsa (mesgul) KENDİLİĞİNDEN HİÇ yenilenmez, yalnız şerit çıkar.
// Belgeler, notlar, emsal, imar ve fotoğraflar zaten tarayıcıda saklıdır; yenilemeden önce bekleyen
// yazımlar tamamlanır, sonra aynı belge ve aynı kaydırma yeri geri gelir.
//
// Ana sayfa TakbisSurum.kur({ mesgul, hazirla, konum }) ile bağlar. Bu dosya sayfanın geri kalanına dokunmaz.
window.TakbisSurum = (() => {
  'use strict';
  const DK = 60e3;
  const ARALIK = 5 * DK;          // sorma aralığı
  const BOSTA = 1 * DK;           // dokunulmamış sekme bu kadar durgunsa yenilenir
  const BOSTA_CALISILMIS = 30 * DK;
  const ARA = 10 * DK;            // iki kendiliğinden yenileme arası en az süre (yayın sırasında eski/yeni sunucu
                                  // kısa süre birlikte yanıtlar; döngü olmasın)
  const ANAHTAR = 'takbis_yenileme';
  const ADRES = '/?yenileme';     // sunucu bunu ziyaret saymaz; donus() adresi temizler
  let baglam = null, ilk = document.documentElement.dataset.surum || null, yeni = null, reddedilen = null;
  const yenilendi = /[?&]yenileme\b/.test(location.search);
  let uyusmayan = null;           // yenilenmiş sayfa yine eski çıktıysa o sürüm için bir daha kendiliğinden denenmez
  let sonBakis = 0, sonDokunma = 0, dokunuldu = false, calisildi = false, bekleyen = 0, tazele = 0, serit = null, seritNeden = '', gidiyor = false;

  const kayitOku = () => { try { return JSON.parse(sessionStorage.getItem(ANAHTAR)) || {}; } catch (e) { return {}; } };
  const kayitYaz = (k) => { try { sessionStorage.setItem(ANAHTAR, JSON.stringify(k)); return true; } catch (e) { return false; } };

  /** Yayındaki sürüm; ağ yoksa ya da yanıt beklenen biçimde değilse null. */
  async function sor() {
    if (navigator.onLine === false) return null;
    try {
      const r = await fetch('/surum', { cache: 'no-store' });
      const { surum } = r.ok ? await r.json() : {};
      return typeof surum === 'string' && /^[0-9a-z]{1,40}$/i.test(surum) ? surum : null;
    } catch (e) { return null; }
  }
  async function bak() {
    const surum = await sor();
    if (!surum) return;           // yanıtsız deneme sayılmaz: bir dakika sonra yeniden sorulur
    const once = sonBakis; sonBakis = Date.now();
    if (!ilk) { ilk = surum; return; }
    if (surum === ilk) { yeni = null; seritKapat(); return; }
    // Yayın tam şu sıralarda çıktıysa bütün sekmeler aynı anda yüklenmesin, geçiş de bitsin
    if (yenilendi && !once) uyusmayan = surum;
    const taze = once > 0 && yeni !== surum && sonBakis - once < 2 * ARALIK;
    yeni = surum;
    if (taze) { clearTimeout(bekleyen); bekleyen = setTimeout(dene, 15e3 + Math.random() * 30e3); } else dene();
  }

  function kendiligindenOlur() {
    const simdi = Date.now(), uzun = calisildi || reddedilen === yeni;
    // Önbellekten geri açılmış eski sayfa: henüz kimse dokunmadıysa beklemenin anlamı yok
    const durgun = !dokunuldu || simdi - sonDokunma >= (uzun ? BOSTA_CALISILMIS : BOSTA);
    return yeni !== uyusmayan && durgun && !baglam.mesgul() && simdi - (kayitOku().z || 0) >= ARA;
  }
  async function dene() {
    if (!yeni || gidiyor) return;
    if (!kendiligindenOlur()) { if (!document.hidden) seritAc(); return; }
    // Çalışan sayfayı hata sayfasıyla değiştirmemek için yenilemeden hemen önce sunucu yeniden sorulur
    const surum = await sor();
    if (surum && surum === yeni && kendiligindenOlur()) yenile(true);
  }
  function yenile(oto) {
    try { baglam.hazirla(); } catch (e) { /* aşağıda mesgul() yakalar */ }
    const neden = baglam.mesgul();
    // Şerit eskimiş olabilir: kullanıcı düğmeye, gördüğünden başka bir kayıp nedeniyle basmasın
    if (neden && (oto || neden !== seritNeden)) { seritAc(); return; }
    // Oturum deposu kapalıysa döngü koruması çalışmaz: kendiliğinden yenileme yapılmaz
    if (!kayitYaz({ z: Date.now(), konum: baglam.konum(), don: true }) && oto) { seritAc(); return; }
    gidiyor = true;
    location.replace(ADRES);
  }

  function seritAc() {
    if (reddedilen === yeni) return;
    // Depolama uyarısı aynı yerde durur ve kendi düğmeleri vardır; o kapanınca açılır
    if ([...document.querySelectorAll('.depo-uyari')].some((e) => e !== serit && !e.hidden)) return;
    if (!serit) {
      serit = document.createElement('div');
      serit.className = 'plaka depo-uyari surum-serit'; serit.setAttribute('role', 'status');
      serit.innerHTML = '<div><b>Sitenin yeni sürümü hazır.</b> <span class="alt" data-surum="neden"></span>'
        + '<div class="depo-uyari-eylem"><button class="copybtn wide" type="button" data-surum="yenile">Yenile</button>'
        + '<button class="copybtn wide" type="button" data-surum="sonra">Sonra</button></div></div>';
      serit.addEventListener('click', (e) => {
        const d = e.target.closest && e.target.closest('[data-surum]');
        if (!d) return;
        if (d.dataset.surum === 'sonra') { reddedilen = yeni; seritKapat(); }
        if (d.dataset.surum === 'yenile') yenile(false);
      });
      document.body.appendChild(serit);
    }
    seritYaz();
    serit.hidden = false;
  }
  function seritYaz() {
    try { baglam.hazirla(); } catch (e) { /* mesgul() söyler */ }     // yazılmayı bekleyen not "saklanamadı" sanılmasın
    seritNeden = baglam.mesgul();
    serit.querySelector('[data-surum="neden"]').textContent = seritNeden || 'Belgeleriniz ve notlarınız bu cihazda saklı; yenileyince kaldığınız yerden sürer.';
  }
  function seritKapat() { if (serit) serit.hidden = true; }

  function dokunma(e) {
    sonDokunma = Date.now(); dokunuldu = true;
    // Dosya seçme penceresi açıkken sayfa olay almaz: açılması çalışma sayılır, seçilen dosya boşa gitmesin
    if (e.type !== 'scroll' && e.target && e.target.closest && e.target.closest('#current, input[type="file"]')) calisildi = true;
    if (e.type === 'input' && serit && !serit.hidden) { clearTimeout(tazele); tazele = setTimeout(seritYaz, 1500); }
  }

  return {
    kur(b) {
      // Arama motoru robotları hiç dokunmaz ve oturum deposu tutmaz: yenileme onlarda döngüye girebilir
      if (navigator.webdriver || /bot|crawl|spider|slurp|google|lighthouse|preview|headless/i.test(navigator.userAgent)) return;
      baglam = b; sonDokunma = Date.now();
      for (const o of ['pointerdown', 'click', 'keydown', 'input', 'scroll', 'wheel', 'touchstart', 'dragover', 'drop']) addEventListener(o, dokunma, { capture: true, passive: true });
      document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (Date.now() - sonBakis > DK) bak(); else dene(); });
      addEventListener('online', bak);
      setInterval(() => { if (Date.now() - sonBakis >= ARALIK - 1000) bak(); else dene(); }, DK);
      bak();
    },
    /** Yenilenen sayfa bir kez, kaldığı yeri alır; yoksa null. */
    donus() {
      if (yenilendi) {
        try { window.history.replaceState(null, '', location.pathname); } catch (e) { /* adres öyle kalır */ }
        // Tarayıcının '/' için sakladığı eski sayfa tazelenir: "Geri" ile eski sürüme dönülmesin (ziyaret sayılmaz)
        fetch('/', { cache: 'reload', headers: { 'X-Yenileme': '1' } }).catch(() => {});
      }
      const k = kayitOku();
      if (!k.don) return null;
      kayitYaz({ z: k.z });
      return k.konum || null;
    },
  };
})();
