// Tarayıcı içi kalıcı depo (IndexedDB) — PDF, fotoğraf ve rapor şablonu gibi büyük veriler için.
//
// localStorage ~5 MB ile sınırlı ve yalnızca metin tutar; bu veriler oraya sığmaz. Burada tutulan
// her şey YALNIZCA bu cihazın tarayıcısında kalır, sunucuya gönderilmez.
//
// Tüm eklentiler aynı veritabanını kullanır. Her eklenti kendi veritabanını ayrı sürümle açsaydı
// şema yükseltmeleri birbirini kilitlerdi; o yüzden depolar burada tek yerde tanımlıdır.
// Yeni bir depo gerekiyorsa DEPOLAR'a ekleyip SURUM'u bir artırın.
//   pdf:    item.id                  -> Blob (yüklenen PDF; kaynak paneli için)
//   foto:   `${item.id}/${fotoId}`   -> { blob, baslik, sira, en, boy }
//   sablon: ad                       -> { ad, blob, tarih } (kullanıcının .docx şablonları)
window.TakbisDepo = (() => {
  const AD = 'takbis', SURUM = 1, DEPOLAR = ['pdf', 'foto', 'sablon'];
  let baglanti = null;

  function ac() {
    if (!baglanti) {
      baglanti = new Promise((tamam, red) => {
        if (!window.indexedDB) return red(new Error('Bu tarayıcı yerel depolamayı (IndexedDB) desteklemiyor.'));
        const istek = indexedDB.open(AD, SURUM);
        istek.onupgradeneeded = () => {
          for (const d of DEPOLAR) if (!istek.result.objectStoreNames.contains(d)) istek.result.createObjectStore(d);
        };
        istek.onsuccess = () => tamam(istek.result);
        istek.onerror = () => red(istek.error);
        // Başka sekmede eski sürüm açıksa yükseltme bekler; kullanıcıyı sonsuza dek bekletme
        istek.onblocked = () => red(new Error('Yerel depo başka bir sekmede kullanılıyor; diğer sekmeleri kapatıp yeniden deneyin.'));
      });
      // Başarısız açılış önbellekte kalmasın, sonraki çağrı yeniden denesin
      baglanti.catch(() => { baglanti = null; });
    }
    return baglanti;
  }

  async function islem(depo, mod, fn) {
    const db = await ac();
    return new Promise((tamam, red) => {
      const tx = db.transaction(depo, mod);
      let sonuc;
      Promise.resolve(fn(tx.objectStore(depo))).then((r) => { sonuc = r; }, red);
      tx.oncomplete = () => tamam(sonuc);
      tx.onerror = () => red(tx.error);
      tx.onabort = () => red(tx.error || new Error('Yerel depo işlemi iptal edildi (kota dolmuş olabilir).'));
    });
  }
  const istekBekle = (r) => new Promise((tamam, red) => { r.onsuccess = () => tamam(r.result); r.onerror = () => red(r.error); });

  const depo = {
    al: (d, anahtar) => islem(d, 'readonly', (s) => istekBekle(s.get(anahtar))),
    koy: (d, anahtar, deger) => islem(d, 'readwrite', (s) => istekBekle(s.put(deger, anahtar))),
    sil: (d, anahtar) => islem(d, 'readwrite', (s) => istekBekle(s.delete(anahtar))),
    temizle: (d) => islem(d, 'readwrite', (s) => istekBekle(s.clear())),
    // Önekle başlayan anahtarlar (ör. bir belgenin tüm fotoğrafları: `${id}/`)
    anahtarlar: (d, onEk = '') => islem(d, 'readonly', (s) =>
      istekBekle(s.getAllKeys()).then((k) => k.filter((x) => String(x).startsWith(onEk)))),
    onEkSil: (d, onEk) => islem(d, 'readwrite', async (s) => {
      const k = (await istekBekle(s.getAllKeys())).filter((x) => String(x).startsWith(onEk));
      await Promise.all(k.map((x) => istekBekle(s.delete(x))));
      return k.length;
    }),
    // Tarayıcının bu siteye ayırdığı alan (destekleniyorsa): { kullanilan, kota } bayt
    alan: async () => {
      try { const t = await navigator.storage.estimate(); return { kullanilan: t.usage || 0, kota: t.quota || 0 }; }
      catch { return null; }
    },
  };

  // Belge geçmişten silinince ona ait yerel veriler de silinir (sahipsiz veri birikmesin).
  // Şablonlar belgeye değil kullanıcıya aittir; geçmiş temizlense de kalır.
  window.TakbisEk.dinle('belgeSilindi', ({ id }) => {
    depo.sil('pdf', id).catch(() => {});
    depo.onEkSil('foto', id + '/').catch(() => {});
  });
  window.TakbisEk.dinle('gecmisTemizlendi', () => {
    depo.temizle('pdf').catch(() => {});
    depo.temizle('foto').catch(() => {});
  });

  // Sahipsiz fotoğraflar: geçmişe hiç yazılamamış (kota dolu) ya da silme olayı bu sekmeye ulaşmadan
  // kapanmış bir belgenin fotoğrafı depoda kalabilir; arayüzde görünmediği için silinemez. Sayfa
  // açıldıktan bir süre sonra geçmişte (bellekte ve localStorage'da) karşılığı olmayanlar silinir.
  // Son bir saatte oluşturulmuş belgelerinkine dokunulmaz: başka bir sekmede yazılmayı bekleyen yeni
  // belgeye ait olabilir. (Sahipsiz PDF'leri kaynak.js temizler.)
  function sahipsizFotolariTemizle() {
    const ek = window.TakbisEk;
    if (!ek || typeof ek.gecmis !== 'function') return;          // ana betik kurulmadı: dokunma
    const idler = new Set(ek.gecmis().map((h) => h && h.id));
    let kayitli;
    try { kayitli = JSON.parse(localStorage.getItem('takbis_history_v1') || '[]'); } catch (e) { return; }
    if (!Array.isArray(kayitli)) return;
    for (const h of kayitli) if (h && h.id) idler.add(h.id);
    depo.anahtarlar('foto').then((anahtarlar) => {
      const simdi = Date.now();
      for (const a of anahtarlar) {
        const id = String(a).slice(0, String(a).lastIndexOf('/'));
        if (!id || idler.has(id)) continue;
        const t = /^d(\d{13})-/.exec(id);
        if (t && simdi - Number(t[1]) < 3600 * 1000) continue;
        depo.sil('foto', a).catch(() => {});
      }
    }).catch(() => { /* depo yok: temizlenecek bir şey de yok */ });
  }
  window.addEventListener('load', () => setTimeout(sahipsizFotolariTemizle, 9000));

  return depo;
})();
