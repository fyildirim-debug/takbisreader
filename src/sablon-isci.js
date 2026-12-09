/**
 * Şablon doldurma işçisi: her rapor isteği kendi iş parçacığında (worker thread) çalışır.
 *
 * Neden: motor (src/sablon.js) eşzamanlıdır ve girdisi dışarıdan gelir. Sınırları içinde kalan
 * ama ağır bir şablon bile ana iş parçacığında çalışsaydı o süre boyunca sitenin tüm
 * kullanıcıları beklerdi. İş parçacığında ana süreç (PDF okuma, diğer istekler) donmaz; işe
 * süre ve bellek sınırı konur, aşan iş parçacığı öldürülür. Aynı anda en çok birkaç iş
 * çalışır, fazlası kısa bir kuyrukta bekler, kuyruk da doluysa istek "yoğun" yanıtı alır.
 *
 * Gizlilik: şablon ve veri yalnızca bu iş parçacığının belleğinde yaşar; iş bitince iş
 * parçacığı kapanır ve belleği bırakılır. İş parçacığının konsolu ve çıktı akışları ana
 * sürecin günlüğüne bağlanmaz: hiçbir kitaplık şablon içeriğini sunucu loguna yazamaz.
 *
 * Bu dosya iki rolde yüklenir: ana iş parçacığında sablonDoldurIscide() verir; iş
 * parçacığında (workerData.tur === ISCI_TURU) işi yapıp sonucu geri yollar.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { SablonHatasi, sablonDoldur } from './sablon.js';

const ISCI_TURU = 'takbis-sablon-doldur';

// Varsayılanlar; testler isciAyarla() ile daraltır
const AYAR = {
  esZamanli: 2,          // aynı anda çalışan iş parçacığı
  kuyruk: 8,             // sırada bekleyebilecek istek
  sureMs: 20000,         // tek işin süre sınırı
  bellekMb: 384,         // iş parçacığının V8 yığın sınırı (eski kuşak)
};
export function isciAyarla(yeni = {}) {
  for (const k of Object.keys(AYAR)) if (Number.isFinite(yeni[k]) && yeni[k] >= 0) AYAR[k] = yeni[k];
  return { ...AYAR };
}

// ---------------------------------------------------------------------------
// İş parçacığı tarafı
// ---------------------------------------------------------------------------
if (!isMainThread && workerData && workerData.tur === ISCI_TURU) {
  // Konsol tamamen susturulur; sablon.js çağrı boyunca ayrıca susturur, bu ikinci emniyettir.
  for (const ad of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table']) console[ad] = () => {};
  let cevap;
  try {
    let veri;
    try { veri = JSON.parse(workerData.veriMetni); } catch { throw new SablonHatasi('Rapor verisi okunamadı.'); }
    const s = workerData.sablon;
    const r = sablonDoldur(Buffer.from(s.buffer, s.byteOffset, s.byteLength), veri);
    const no = veri && veri.rapor && veri.rapor.no;
    cevap = { tamam: true, buffer: r.buffer, uyarilar: r.uyarilar, bilinmeyen: r.bilinmeyen, raporNo: typeof no === 'string' ? no.slice(0, 80) : '' };
  } catch (e) {
    cevap = e instanceof SablonHatasi || (e && e.name === 'SablonHatasi')
      ? { hata: { mesaj: e.message, durum: e.durum, hatalar: e.hatalar } }
      // Beklenmeyen hata: yalnızca türü döner (ileti şablon/veri içeriği taşıyabilir)
      : { beklenmeyen: String((e && (e.code || e.name)) || 'Error').slice(0, 60) };
  }
  parentPort.postMessage(cevap);
}

// ---------------------------------------------------------------------------
// Ana iş parçacığı tarafı: sıra, süre ve bellek sınırı
// ---------------------------------------------------------------------------
let etkin = 0;
const bekleyenler = [];

const iptalHatasi = () => Object.assign(new Error('İstek iptal edildi'), { code: 'SABLON_IPTAL' });

function siraAl(sinyal) {
  if (etkin < AYAR.esZamanli) {
    etkin++;
    return Promise.resolve();
  }
  if (bekleyenler.length >= AYAR.kuyruk) {
    return Promise.reject(new SablonHatasi('Sunucu şu an çok yoğun; lütfen biraz sonra tekrar deneyin.', { durum: 503 }));
  }
  return new Promise((coz, reddet) => {
    const kayit = { coz, reddet };
    bekleyenler.push(kayit);
    // Sırada beklerken bağlantısı kopan istek sıradan çıkar (boşuna çalıştırılmaz)
    if (sinyal) {
      sinyal.addEventListener('abort', () => {
        const i = bekleyenler.indexOf(kayit);
        if (i >= 0) { bekleyenler.splice(i, 1); reddet(iptalHatasi()); }
      }, { once: true });
    }
  });
}
function siraBirak() {
  const sonraki = bekleyenler.shift();
  if (sonraki) sonraki.coz();       // yer doğrudan sıradakine geçer; etkin sayısı değişmez
  else etkin--;
}

export function isciDurumu() {
  return { etkin, bekleyen: bekleyenler.length };
}

function calistir(sablon, veriMetni, sinyal) {
  return new Promise((coz, reddet) => {
    const isci = new Worker(new URL(import.meta.url), {
      workerData: { tur: ISCI_TURU, sablon, veriMetni },
      resourceLimits: { maxOldGenerationSizeMb: AYAR.bellekMb, maxYoungGenerationSizeMb: 48 },
      // Ana sürecin komut satırı seçenekleri (ör. --input-type, --test) iş parçacığına geçmez;
      // dosyadan yüklenen bu modülü bozabilirlerdi. Not: NODE_OPTIONS'taki --max-old-space-size
      // gibi V8 bayrakları süreç genelidir ve resourceLimits'i geçersiz kılar; üretim imajında yoktur.
      execArgv: [],
      stdout: true,
      stderr: true,
    });
    // Çıktı akışları okunup atılır: ana sürecin günlüğüne hiçbir şey geçmez
    isci.stdout.resume();
    isci.stderr.resume();
    let bitti = false;
    const bitir = (fn, deger) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(zaman);
      if (sinyal) sinyal.removeEventListener('abort', iptal);
      isci.terminate().catch(() => {});
      fn(deger);
    };
    const zaman = setTimeout(() => bitir(reddet, new SablonHatasi(
      `Şablon raporu ${Math.max(1, Math.round(AYAR.sureMs / 1000))} saniyede oluşturulamadı; şablonu sadeleştirip tekrar deneyin.`, { durum: 503 },
    )), AYAR.sureMs);
    const iptal = () => bitir(reddet, iptalHatasi());
    if (sinyal) sinyal.addEventListener('abort', iptal, { once: true });

    isci.once('message', (m) => {
      if (m && m.tamam) {
        const b = m.buffer;
        bitir(coz, { ...m, buffer: Buffer.from(b.buffer, b.byteOffset, b.byteLength) });
      } else if (m && m.hata) {
        bitir(reddet, new SablonHatasi(m.hata.mesaj, { durum: m.hata.durum, hatalar: m.hata.hatalar }));
      } else {
        bitir(reddet, Object.assign(new Error('Şablon işçisi başarısız'), { code: (m && m.beklenmeyen) || 'ISCI_HATASI' }));
      }
    });
    isci.once('error', (e) => {
      if (e && e.code === 'ERR_WORKER_OUT_OF_MEMORY') {
        bitir(reddet, new SablonHatasi('Şablon işlenirken bellek sınırı aşıldı; şablonu sadeleştirip tekrar deneyin.', { durum: 413 }));
      } else {
        bitir(reddet, Object.assign(new Error('Şablon işçisi başarısız'), { code: (e && (e.code || e.name)) || 'ISCI_HATASI' }));
      }
    });
    isci.once('exit', (kod) => bitir(reddet, Object.assign(new Error('Şablon işçisi beklenmedik biçimde kapandı'), { code: `ISCI_CIKIS_${kod}` })));
  });
}

/**
 * Şablonu ayrı bir iş parçacığında doldurur.
 * @param {Buffer} sablon      .docx şablonu (bellekte)
 * @param {string} veriMetni   şablon veri modeli, JSON metni (ayrıştırma da iş parçacığında yapılır)
 * @param {{ sinyal?: AbortSignal }} [secenek]  bağlantı koparsa iş bırakılır
 * @returns {Promise<{ buffer: Buffer, uyarilar: string[], bilinmeyen: object[], raporNo: string }>}
 */
export async function sablonDoldurIscide(sablon, veriMetni, { sinyal } = {}) {
  if (sinyal && sinyal.aborted) throw iptalHatasi();
  await siraAl(sinyal);
  try {
    if (sinyal && sinyal.aborted) throw iptalHatasi();
    return await calistir(sablon, String(veriMetni), sinyal);
  } finally {
    siraBirak();
  }
}
