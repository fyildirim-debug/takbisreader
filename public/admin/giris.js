// Yönetim paneli girişi: POST /api/admin/giris { sifre } → 204 + oturum çerezi.
// Yanıtlar: 400 (şifre boş), 401 (yanlış; sunucu ~400 ms bekletir), 429 (çok deneme;
// Retry-After saniye), 503 (panel yapılandırılmamış). Başarıda panele, varsa
// ?sonra=#/… ile gelinen görünüme dönülür (yalnızca panelin kendi hash yolları kabul edilir).
// ?sonra= yoksa adresin kendi hash'i kullanılır: oturumsuz /admin#/trafik (ya da eski /stats,
// ya da /admin#/belge/<id>) sunucuda /admin/giris'e yönlenir ve tarayıcı hash'i taşır.
const el = (id) => document.getElementById(id);
const form = el('girisForm');
const girdi = el('sifre');
const dugme = el('girisDugme');
const hataKutu = el('girisHata');
const hataMetin = el('girisHataMetin');
let kilitZamani = 0;

function hataGoster(metin, tur = 'hata') {
  hataMetin.textContent = metin;
  hataKutu.classList.toggle('bilgi', tur === 'bilgi');
  hataKutu.hidden = false;
}
function hataGizle() { hataKutu.hidden = true; }

function mesgul(acik) {
  dugme.disabled = acik;
  dugme.setAttribute('aria-busy', String(acik));
  const yazi = dugme.querySelector('span');
  yazi.textContent = acik ? 'Denetleniyor…' : 'Giriş yap';
}

const PANEL_YOLU = /^#\/[a-z-]+(\/[a-z0-9]+)?(\?[\w%=&.+-]*)?$/i;

function donusAdresi() {
  const sonra = new URLSearchParams(location.search).get('sonra') || '';
  if (PANEL_YOLU.test(sonra)) return '/admin' + sonra;
  return PANEL_YOLU.test(location.hash) ? '/admin' + location.hash : '/admin';
}

function kilitle(saniye) {
  clearInterval(kilitZamani);
  const bitis = Date.now() + saniye * 1000;
  const yaz = () => {
    const kalan = Math.max(0, Math.ceil((bitis - Date.now()) / 1000));
    if (!kalan) {
      clearInterval(kilitZamani);
      dugme.disabled = false;
      hataGoster('Yeniden deneyebilirsiniz.', 'bilgi');
      return;
    }
    const dk = Math.floor(kalan / 60), sn = kalan % 60;
    dugme.disabled = true;
    hataGoster(`Çok fazla hatalı deneme. ${dk ? `${dk} dk ` : ''}${sn} sn sonra yeniden deneyin.`);
  };
  yaz();
  kilitZamani = setInterval(yaz, 1000);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hataGizle();
  const sifre = girdi.value;
  if (!sifre) {
    hataGoster('Şifreyi girin.');
    girdi.focus();
    return;
  }
  mesgul(true);
  let yanit;
  try {
    yanit = await fetch('/api/admin/giris', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Admin': '1' },
      body: JSON.stringify({ sifre }),
    });
  } catch (err) {
    mesgul(false);
    hataGoster('Sunucuya ulaşılamadı. Bağlantınızı denetleyip yeniden deneyin.');
    return;
  }
  if (yanit.status === 204 || yanit.ok) {
    dugme.querySelector('span').textContent = 'Panel açılıyor…';
    location.replace(donusAdresi());
    return;
  }
  mesgul(false);
  let govde = null;
  try { govde = await yanit.json(); } catch (err) { /* gövde yok */ }
  const mesaj = govde && (govde.error || govde.hata);
  if (yanit.status === 429) {
    kilitle(Number(yanit.headers.get('Retry-After')) || 60);
    return;
  }
  if (yanit.status === 401) {
    hataGoster(mesaj || 'Şifre yanlış.');
    girdi.select();
    girdi.focus();
    return;
  }
  if (yanit.status === 503) {
    hataGoster(`${mesaj || 'Yönetim paneli yapılandırılmamış'}.${govde && govde.neden ? ' ' + govde.neden : ''}`);
    return;
  }
  hataGoster(mesaj || `Giriş yapılamadı (${yanit.status}).`);
});

el('sifreGoster').addEventListener('click', () => {
  const d = el('sifreGoster');
  const goster = girdi.type === 'password';
  girdi.type = goster ? 'text' : 'password';
  d.setAttribute('aria-pressed', String(goster));
  d.setAttribute('aria-label', goster ? 'Şifreyi gizle' : 'Şifreyi göster');
  d.querySelector('use').setAttribute('href', goster ? '#i-goz-kapali' : '#i-eye');
  girdi.focus();
});

const capsDenetle = (e) => {
  if (typeof e.getModifierState !== 'function') return;
  el('capsUyari').hidden = !e.getModifierState('CapsLock');
};
girdi.addEventListener('keydown', capsDenetle);
girdi.addEventListener('keyup', capsDenetle);
girdi.addEventListener('input', hataGizle);

// Oturum süresi dolduğu için yönlendirildiyse bunu söyle
if (new URLSearchParams(location.search).has('sonra')) hataGoster('Oturumunuz sona erdi; kaldığınız yere dönmek için yeniden giriş yapın.', 'bilgi');
