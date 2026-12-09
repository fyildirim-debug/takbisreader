// Ayarlar: arşiv durumu (anahtar, saklama, disk kullanımı, adet), görünüm tercihleri,
// oturum bilgisi ve "Tüm arşivi sil" (yazılı onay: TÜMÜNÜ SİL).
// Kaynak: GET /api/admin/oturum → { arsiv: durum(), oturum: { bitis, hareketsizlikDk }, sifreKaynagi }
import { h, ikon, yerlestir, sayi, boyut, tarihSaat, goreli, onayIste, bildirim, mesgul, hataDurumu, iskeletBlok } from './ortak.js';
import * as API from './api.js';

export async function goster({ kok, signal, baglam }) {
  const govde = h('div', { class: 'ayar-izgara' },
    h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(260))),
    h('div', { class: 'kart' }, h('div', { class: 'kart-govde' }, iskeletBlok(200))));
  yerlestir(kok,
    h('div', { class: 'sayfa-bas' }, h('div', null,
      h('h1', { text: 'Ayarlar', tabindex: '-1' }),
      h('p', { class: 'sayfa-alt', text: 'Arşiv durumu, saklama ve disk kullanımı. Anahtar ve süreler sunucunun ortam değişkenlerinden okunur; burada yalnızca görüntülenir.' }))),
    govde);
  let o;
  try { o = await API.oturum(signal); } catch (e) {
    if (e.name === 'AbortError') return null;
    yerlestir(govde, h('div', { class: 'kart' }, hataDurumu(e, () => baglam.git(location.hash))));
    return null;
  }
  baglam.arsivGuncelle(o && o.arsiv);
  ciz(govde, o || {}, baglam);
  return null;
}

function ciz(govde, o, baglam) {
  const a = o.arsiv || {};
  const azamiBayt = (Number(a.azamiMB) || 0) * 1048576;
  const oran = azamiBayt ? Math.min(1, (Number(a.toplamBayt) || 0) / azamiBayt) : 0;
  const olcer = h('div', { class: ['olcer', oran > 0.85 && 'dikkat'], role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(oran * 100)), 'aria-label': 'Disk kullanımı' }, h('span'));
  olcer.firstChild.style.width = Math.max(oran > 0 ? 1 : 0, oran * 100) + '%';

  // Anahtar biçimce geçerli olsa da kayıtları açamıyorsa (değiştirilmiş anahtar) bu açıkça söylenir
  const cozulemeyen = a.acik ? Number(a.cozulemeyen) || 0 : 0;
  const hicbiri = cozulemeyen > 0 && cozulemeyen >= (Number(a.adet) || 0);
  let durumBaslik;
  let durumAciklama;
  if (!a.acik) {
    durumBaslik = 'Arşiv kapalı: yüklenen PDF’ler saklanmıyor';
    durumAciklama = a.neden || 'PDF_ARSIV_ANAHTARI tanımlı değil ya da geçersiz.';
  } else if (hicbiri) {
    durumBaslik = 'Arşiv açık, ancak kayıtlar bu anahtarla çözülemiyor';
    durumAciklama = `Arşivdeki ${sayi(cozulemeyen)} kaydın hiçbiri şu anki PDF_ARSIV_ANAHTARI ile açılamıyor; anahtar değişmiş olabilir. Eski anahtarı geri yükleyin. Yeni yüklemeler bu anahtarla şifreleniyor; açılamayan kayıtlar süresi dolunca silinir.`;
  } else if (cozulemeyen) {
    durumBaslik = 'Arşiv açık: yüklenen PDF’ler şifreli saklanıyor';
    durumAciklama = `${sayi(cozulemeyen)} kayıt bu anahtarla çözülemiyor: anahtar değişmiş ya da dosyaları bozulmuş olabilir. Öteki kayıtlar açılıyor.`;
  } else {
    durumBaslik = 'Arşiv açık: yüklenen PDF’ler şifreli saklanıyor';
    durumAciklama = 'Şifreleme anahtarı (PDF_ARSIV_ANAHTARI) tanımlı; arşivdeki kayıtlar bu anahtarla açılıyor.';
  }
  const durumSinif = !a.acik ? 'kapali' : cozulemeyen ? 'uyari' : 'acik';

  const arsivKart = h('section', { class: 'kart', 'aria-labelledby': 'aBaslik' },
    h('div', { class: 'kart-bas' }, h('h2', { class: 'kart-baslik', id: 'aBaslik' }, ikon('arsiv'), 'PDF arşivi')),
    h('div', { class: 'kart-govde aralikli' },
      h('div', { class: ['durum-satir', durumSinif], role: cozulemeyen ? 'status' : null },
        h('span', { class: 'di' }, ikon(durumSinif === 'acik' ? 'lock' : 'warn')),
        h('div', null,
          h('b', { text: durumBaslik }),
          h('span', { text: durumAciklama }))),
      h('div', { class: 'olcu-listesi' },
        h('div', { class: 'olcu' }, h('span', { class: 'etiket', text: 'Belge' }), h('b', { text: sayi(a.adet || 0) }), h('small', { text: 'arşivdeki kayıt' })),
        h('div', { class: 'olcu' }, h('span', { class: 'etiket', text: 'Saklama' }), h('b', { text: `${sayi(a.saklamaGun || 30)} gün` }), h('small', { text: 'son yüklemeden sonra silinir' })),
        h('div', { class: 'olcu' }, h('span', { class: 'etiket', text: 'En eski kayıt' }), h('b', { text: a.enEski ? goreli(a.enEski) : '—' }), h('small', { text: a.enEski ? tarihSaat(a.enEski) : 'kayıt yok' })),
        h('div', { class: 'olcu' }, h('span', { class: 'etiket', text: 'En yeni kayıt' }), h('b', { text: a.enYeni ? goreli(a.enYeni) : '—' }), h('small', { text: a.enYeni ? tarihSaat(a.enYeni) : 'kayıt yok' }))),
      h('div', { class: 'olcu', role: 'group', 'aria-label': 'Disk kullanımı' },
        h('span', { class: 'etiket', text: 'Disk kullanımı' }),
        h('b', { text: `${boyut(a.toplamBayt || 0)}` }),
        olcer,
        h('small', { text: azamiBayt ? `Tavan ${boyut(azamiBayt)} (%${Math.round(oran * 100)}); aşılırsa en eski kayıtlar silinir` : 'Tavan tanımlı değil' })),
      h('ul', { class: 'bilgi-liste' },
        h('li', null, ikon('lock'), h('span', { text: 'PDF, dosya adı ve okuma çıktısı AES-256-GCM ile şifrelenir; diske düz yazılmaz. Açık dizinde yalnızca kişisel olmayan alanlar (durum, biçim, boyut, sayfa) bulunur. Erişim kaydına da dosya adı yazılmaz, yalnız arşiv kimliği.' })),
        h('li', null, ikon('saat'), h('span', { text: `Saklama süresi dolan kayıtlar saatte bir kalıcı olarak silinir. Aynı PDF yeniden yüklenirse yeni kopya yazılmaz; süre son yüklemeden başlar.` })),
        h('li', null, ikon('kalkan'), h('span', null, 'Her görüntüleme, indirme ve silme ', h('a', { href: '#/denetim', text: 'denetim kaydına' }), ' yazılır.')))));

  const oturum = o.oturum || {};
  const tema = baglam.tema();
  const temaGrup = h('div', { class: 'radyo-grup', role: 'radiogroup', 'aria-label': 'Tema' },
    ...[['sistem', 'Sistem', 'ekran'], ['acik', 'Açık', 'gunes'], ['koyu', 'Koyu', 'ay']].map(([d, ad, ik]) => h('label', { class: 'radyo-kart' },
      h('input', { type: 'radio', name: 'tema', value: d, checked: tema === d, on: { change: () => baglam.temaKoy(d) } }), ikon(ik), ad)));
  const gorunumKart = h('section', { class: 'kart', 'aria-labelledby': 'gBaslik' },
    h('div', { class: 'kart-bas' }, h('h2', { class: 'kart-baslik', id: 'gBaslik' }, ikon('gunes'), 'Görünüm')),
    h('div', { class: 'kart-govde' }, temaGrup));

  const oturumKart = h('section', { class: 'kart', 'aria-labelledby': 'oBaslik' },
    h('div', { class: 'kart-bas' }, h('h2', { class: 'kart-baslik', id: 'oBaslik' }, ikon('lock'), 'Oturum')),
    h('div', { class: 'kart-govde aralikli' },
      o.sifreKaynagi === 'stats' ? h('div', { class: 'uyari-bant', role: 'status' }, ikon('warn'),
        h('div', null, h('b', { text: 'Giriş şifresi geçici olarak STATS_PASS' }),
          h('span', { class: 'alt', text: 'Güçlü bir şifre seçip node scripts/admin-sifre.mjs ile üretilen ADMIN_SIFRE_OZETI değerini ortam değişkenlerine ekleyin.' }))) : null,
      h('ul', { class: 'bilgi-liste' },
        oturum.bitis ? h('li', null, ikon('saat'), h('span', { text: `Bu oturum en geç ${tarihSaat(oturum.bitis)} kapanır.` })) : null,
        h('li', null, ikon('lock'), h('span', { text: `${sayi(oturum.hareketsizlikDk || 60)} dakika işlem yapılmazsa oturum kendiliğinden kapanır.` }))),
      h('div', { class: 'sayfa-eylem' }, h('button', { type: 'button', class: 'dugme', on: { click: async () => {
        try { await API.cikis(); } catch (e) { /* oturum zaten bitmiş olabilir */ }
        location.replace('/admin/giris');
      } } }, ikon('cikis'), 'Çıkış yap'))));

  // Tehlikeli bölge
  const girdi = h('input', { class: 'girdi', type: 'text', id: 'temizleOnay', autocomplete: 'off', spellcheck: 'false', placeholder: 'TÜMÜNÜ SİL' });
  const sil = h('button', { type: 'button', class: 'dugme yikici dolu', disabled: true }, ikon('trash'), 'Tüm arşivi sil');
  girdi.addEventListener('input', () => { sil.disabled = girdi.value.trim() !== 'TÜMÜNÜ SİL' || !(a.adet > 0); });
  sil.addEventListener('click', async () => {
    const tamam = await onayIste({
      baslik: 'Bütün arşiv silinsin mi?',
      metin: `${sayi(a.adet || 0)} belge (PDF ve okuma çıktısı) kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
      onayMetni: 'Evet, hepsini sil', yikici: true,
    });
    if (!tamam) return;
    const geri = mesgul(sil, 'Siliniyor…');
    try {
      const r = await API.arsiviTemizle();
      bildirim(`${sayi((r && r.silinen) || 0)} belge silindi.`, 'tamam');
      girdi.value = '';
      await baglam.oturumYenile();
      baglam.git('#/ayarlar');
    } catch (e) {
      bildirim(`Silinemedi: ${e.message}`, 'hata');
      geri();
    }
  });
  const tehlikeKart = h('section', { class: 'kart tehlike', 'aria-labelledby': 'tBaslik' },
    h('div', { class: 'kart-bas' }, h('h2', { class: 'kart-baslik', id: 'tBaslik' }, ikon('trash'), 'Tüm arşivi sil')),
    h('div', { class: 'kart-govde' },
      h('p', { class: 'kart-alt', text: 'Arşivdeki bütün PDF’leri ve okuma çıktılarını hemen ve kalıcı olarak siler. Sayaçlar ve denetim kaydı korunur. Devam etmek için kutuya TÜMÜNÜ SİL yazın.' }),
      h('div', { class: 'tehlike-form' },
        h('label', { class: 'alan-etiket', for: 'temizleOnay' }, h('span', { class: 'etiket', text: 'Onay' }), girdi),
        h('div', null, sil)),
      !(a.adet > 0) ? h('p', { class: 'kart-alt', text: 'Arşiv zaten boş.' }) : null));

  yerlestir(govde,
    h('div', { class: 'ayar-sutun' }, arsivKart, tehlikeKart),
    h('div', { class: 'ayar-sutun' }, gorunumKart, oturumKart));
}
