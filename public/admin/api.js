// Yönetim API istemcisi (sözleşme ADMIN.md §4).
//
// - Her istek `X-Admin: 1` taşır: sunucu değiştiren isteklerde (POST/DELETE) bunu ve aynı
//   kökeni CSRF koruması olarak ister; GET'te zararsızdır.
// - 401: oturum düştü (8 saat mutlak / 60 dk hareketsizlik). Bir kez "oturum sona erdi"
//   penceresi açılır; giriş sayfasına dönülürken bulunulan görünüm (hash) korunur.
// - Hata gövdesi { error } (sunucunun genel biçimi) ya da { hata }; ikisi de okunur.
import { h, ikon } from './ortak.js';

export class ApiHatasi extends Error {
  constructor(durum, mesaj, ek = {}) {
    super(mesaj);
    this.name = 'ApiHatasi';
    this.durum = durum;
    Object.assign(this, ek);
  }
}

const VARSAYILAN_MESAJ = {
  400: 'İstek geçersiz.',
  403: 'Bu işlem için yetkiniz yok ya da istek reddedildi.',
  404: 'Kayıt bulunamadı; silinmiş ya da saklama süresi dolmuş olabilir.',
  410: 'Kayıt artık yok; saklama süresi dolmuş olabilir.',
  413: 'İstek çok büyük.',
  429: 'Çok fazla istek gönderildi; biraz sonra yeniden deneyin.',
  500: 'Sunucuda beklenmeyen bir hata oluştu.',
  503: 'Hizmet şu an kullanılamıyor.',
};

let oturumUyarisiAcik = false;

export async function api(yol, { method = 'GET', govde, signal, ham = false } = {}) {
  const basliklar = { Accept: ham ? '*/*' : 'application/json', 'X-Admin': '1' };
  if (govde !== undefined) basliklar['Content-Type'] = 'application/json';
  let yanit;
  try {
    yanit = await fetch(yol, {
      method,
      headers: basliklar,
      body: govde !== undefined ? JSON.stringify(govde) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ApiHatasi(0, 'Sunucuya ulaşılamadı. Bağlantınızı denetleyip yeniden deneyin.');
  }
  if (yanit.status === 401) {
    oturumBitti();
    throw new ApiHatasi(401, 'Oturumunuz sona erdi.');
  }
  if (!yanit.ok) {
    let veri = null;
    try { veri = await yanit.json(); } catch (e) { /* gövde yok */ }
    const mesaj = (veri && (veri.error || veri.hata || veri.mesaj)) || VARSAYILAN_MESAJ[yanit.status] || `İstek başarısız (${yanit.status}).`;
    throw new ApiHatasi(yanit.status, String(mesaj), { retryAfter: Number(yanit.headers.get('Retry-After')) || null });
  }
  if (ham) return yanit;
  if (yanit.status === 204) return null;
  const tur = yanit.headers.get('Content-Type') || '';
  if (!tur.includes('json')) return null;
  return yanit.json();
}

/** Giriş sayfası adresi; dönüşte açılacak görünüm (yalnız panelin kendi hash yolları) */
export function girisAdresi() {
  const hash = location.hash && /^#\/[a-z-]+(\/[a-z0-9]+)?(\?[\w%=&.+-]*)?$/i.test(location.hash) ? location.hash : '';
  return '/admin/giris' + (hash ? '?sonra=' + encodeURIComponent(hash) : '');
}

export function oturumBitti() {
  if (oturumUyarisiAcik) return;
  oturumUyarisiAcik = true;
  const git = () => location.assign(girisAdresi());
  const pencere = h('dialog', { class: 'pencere', 'aria-labelledby': 'oturumBaslik' },
    h('div', { class: 'pencere-govde' },
      h('div', { class: 'pencere-ikon' }, ikon('lock')),
      h('div', null,
        h('h2', { id: 'oturumBaslik', text: 'Oturumunuz sona erdi' }),
        h('p', { text: 'Güvenliğiniz için oturum 8 saat sonra ya da 60 dakika işlem yapılmadığında kapanır. Kaldığınız yere dönmek için yeniden giriş yapın.' }))),
    h('div', { class: 'pencere-alt' },
      h('button', { type: 'button', class: 'dugme birincil', on: { click: git } }, ikon('lock'), 'Yeniden giriş yap')));
  // Esc ile kapatılırsa da girişe gidilir: arkadaki veriler artık yüklenemez
  pencere.addEventListener('cancel', (e) => { e.preventDefault(); git(); });
  document.body.appendChild(pencere);
  pencere.showModal();
}

// --- Uç yardımcıları -------------------------------------------------------
const sorguDizesi = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? '?' + s : '';
};

export const oturum = (signal) => api('/api/admin/oturum', { signal });
export const ozet = (gun, signal) => api('/api/admin/ozet' + sorguDizesi({ gun }), { signal });
export const belgeler = (sorgu, signal) => api('/api/admin/belgeler' + sorguDizesi(sorgu), { signal });
export const belge = (id, signal) => api('/api/admin/belgeler/' + encodeURIComponent(id), { signal });
export const pdfAdresi = (id, indir = false) => '/api/admin/belgeler/' + encodeURIComponent(id) + '/pdf' + (indir ? '?indir=1' : '');
export const yenidenOku = (id) => api('/api/admin/belgeler/' + encodeURIComponent(id) + '/yeniden-oku', { method: 'POST', govde: {} });
export const belgeSil = (id) => api('/api/admin/belgeler/' + encodeURIComponent(id), { method: 'DELETE' });
export const arsiviTemizle = () => api('/api/admin/arsiv/temizle', { method: 'POST', govde: { onay: 'TÜMÜNÜ SİL' } });
export const geriBildirimler = (sayfa, signal) => api('/api/admin/geri-bildirimler' + sorguDizesi({ sayfa }), { signal });
export const trafik = (sorgu, signal) => api('/api/admin/trafik' + sorguDizesi(sorgu), { signal });
export const denetim = (sayfa, signal, olay) => api('/api/admin/denetim' + sorguDizesi({ sayfa, olay }), { signal });
export const cikis = () => api('/api/admin/cikis', { method: 'POST', govde: {} });
