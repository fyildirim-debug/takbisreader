// Açık kalan sekmeleri yeni sürüme geçirir.
//
// Sayfa ara sıra /surum'a bakar; yayındaki arayüz değişmişse:
//  - sekme boştaysa (1 dk dokunulmamış, açık belgede çalışılmamış) kendiliğinden yenilenir,
//  - kullanıcı açık belgede çalıştıysa 30 dk dokunulmamasını bekler; bu arada "Yenile" şeridi durur,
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
  let baglam = null, ilk = null, yeni = null, sonBakis = 0, sonDokunma = 0, calisildi = false, reddedilen = null, serit = null, bekleyen = 0;

  const kayitOku = () => { try { return JSON.parse(sessionStorage.getItem(ANAHTAR)) || {}; } catch (e) { return {}; } };
  const kayitYaz = (k) => { try { sessionStorage.setItem(ANAHTAR, JSON.stringify(k)); return true; } catch (e) { return false; } };

  async function bak() {
    if (navigator.onLine === false) return;
    const once = sonBakis; sonBakis = Date.now();
    let surum;
    try {
      const r = await fetch('/surum', { cache: 'no-store' });
      if (!r.ok) return;
      surum = (await r.json()).surum;
    } catch (e) { return; }
    if (typeof surum !== 'string' || !surum) return;
    if (!ilk) { ilk = surum; return; }
    if (surum === ilk) { yeni = null; seritKapat(); return; }
    // Yayın tam şu sıralarda çıktıysa bütün sekmeler aynı anda yüklenmesin, geçiş de bitsin
    const taze = yeni !== surum && sonBakis - once < 2 * ARALIK;
    yeni = surum;
    if (taze) { clearTimeout(bekleyen); bekleyen = setTimeout(dene, 15e3 + Math.random() * 30e3); } else dene();
  }

  function kendiligindenOlur() {
    const simdi = Date.now();
    return !baglam.mesgul() && simdi - sonDokunma >= (calisildi ? BOSTA_CALISILMIS : BOSTA) && simdi - (kayitOku().z || 0) >= ARA;
  }
  function dene() {
    if (!yeni) return;
    if (kendiligindenOlur()) yenile(true); else if (!document.hidden) seritAc();
  }
  function yenile(oto) {
    try { baglam.hazirla(); } catch (e) { /* aşağıda mesgul() yakalar */ }
    if (oto && baglam.mesgul()) { seritAc(); return false; }     // bekleyen yazım depoya sığmadı
    // Oturum deposu kapalıysa döngü koruması da çalışmaz: kendiliğinden yenileme yapılmaz, şerit kalır
    if (!kayitYaz({ z: Date.now(), konum: baglam.konum(), don: true })) { seritAc(); return false; }
    location.reload();
    return true;
  }

  function seritAc() {
    if (reddedilen === yeni) return;
    const neden = baglam.mesgul();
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
        if (d.dataset.surum === 'yenile' && !yenile()) location.reload();
      });
      document.body.appendChild(serit);
    }
    serit.querySelector('[data-surum="neden"]').textContent = neden || 'Belgeleriniz ve notlarınız bu cihazda saklı; yenileyince kaldığınız yerden sürer.';
    serit.hidden = false;
  }
  function seritKapat() { if (serit) serit.hidden = true; }

  function dokunma(e) {
    sonDokunma = Date.now();
    if (e.type !== 'scroll' && e.target && e.target.closest && e.target.closest('#current')) calisildi = true;
  }

  return {
    kur(b) {
      baglam = b; sonDokunma = Date.now();
      for (const o of ['pointerdown', 'keydown', 'input', 'scroll']) addEventListener(o, dokunma, { capture: true, passive: true });
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - sonBakis > DK) bak(); else if (!document.hidden) dene(); });
      addEventListener('online', bak);
      setInterval(() => { if (Date.now() - sonBakis >= ARALIK - 1000) bak(); else dene(); }, DK);
      bak();
    },
    /** Kendiliğinden (ya da şeritten) yenilenen sayfa bir kez, kaldığı yeri alır; yoksa null. */
    donus() {
      const k = kayitOku();
      if (!k.don) return null;
      kayitYaz({ z: k.z });
      return k.konum || null;
    },
  };
})();
