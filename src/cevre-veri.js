// Yakın çevre noktaları: Türkiye'nin okul, hastane, eczane, durak vb. noktaları kendi sunucumuzda durur.
//
// Neden: açık Overpass sunucuları ya site kullanımını yasaklıyor ya da sık sık reddediyor; ayrıca her
// belgede parselin koordinatı üçüncü tarafa gidiyordu. Veri OpenStreetMap'ten derlenir
// (scripts/cevre-veri/), © OpenStreetMap katkıda bulunanlar, ODbL 1.0; paket dosyası da aynı lisanstadır.
//
// Paket (gzip): "CTR1" | uint32 n | uint32 başlık boyu | başlık JSON | int32 enlem×1e5 [n] | int32 boylam×1e5 [n]
//               | uint8 tür [n] | uint32 ad konumu [n+1] | adlar (UTF-8). Noktalar 0,05°'lik hücreye göre sıralıdır.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

// Anahtar → ekrandaki ad; public/index.html CEVRE_KAT ile aynı sıra (testi var)
export const KATEGORILER = {
  okul: 'Okul', universite: 'Üniversite', hastane: 'Hastane', saglik: 'Sağlık Kuruluşu', eczane: 'Eczane', cami: 'Cami', market: 'Market', avm: 'AVM', pazar: 'Pazar Yeri',
  durak: 'Otobüs Durağı', rayli: 'Metro/Tramvay', park: 'Park', banka: 'Banka', atm: 'ATM', polis: 'Polis', yakit: 'Benzin İstasyonu', restoran: 'Restoran', kafe: 'Kafe', spor: 'Spor Tesisi', postane: 'PTT/Postane',
};
const TURLER = Object.keys(KATEGORILER);
const HUCRE = 5000;               // 0,05° (enlem ve boylam 1e5 katıyla tam sayı)
const SUTUN = 10000;
const hucreNo = (la, lo) => Math.floor(la / HUCRE) * SUTUN + Math.floor(lo / HUCRE);

/** [[tür, enlem, boylam, ad], …] → gzip'li paket */
export function paketle(noktalar, { tarih }) {
  const l = noktalar.map(([k, la, lo, ad]) => ({ k: TURLER.indexOf(k), la: Math.round(la * 1e5), lo: Math.round(lo * 1e5), ad: String(ad || '') })).filter((x) => x.k >= 0);
  l.sort((a, b) => hucreNo(a.la, a.lo) - hucreNo(b.la, b.lo) || a.k - b.k || a.la - b.la || a.lo - b.lo);
  const n = l.length, bas = Buffer.from(JSON.stringify({ tarih, turler: TURLER, kaynak: '© OpenStreetMap katkıda bulunanlar, ODbL 1.0' }));
  const ham = bas.length + ((4 - (bas.length % 4)) % 4);   // dizi sınırları 4 bayta hizalı
  const baslik = Buffer.alloc(ham, 0x20); bas.copy(baslik);
  const la = new Int32Array(n), lo = new Int32Array(n), k = new Uint8Array(n + ((4 - (n % 4)) % 4)), yer = new Uint32Array(n + 1), adlar = [];
  let konum = 0;
  l.forEach((x, i) => { la[i] = x.la; lo[i] = x.lo; k[i] = x.k; yer[i] = konum; const b = Buffer.from(x.ad); adlar.push(b); konum += b.length; });
  yer[n] = konum;
  const on = Buffer.alloc(12); on.write('CTR1'); on.writeUInt32LE(n, 4); on.writeUInt32LE(ham, 8);
  const ham2 = (d) => Buffer.from(d.buffer, d.byteOffset, d.byteLength);
  return zlib.gzipSync(Buffer.concat([on, baslik, ham2(la), ham2(lo), ham2(k), ham2(yer), ...adlar]), { level: 9 });
}

/** Paketi açar ve hücre dizinini kurar. */
export function cevreVerisi(gz) {
  let b;
  try { b = zlib.gunzipSync(gz); } catch { throw new Error('Yakın çevre verisi açılamadı'); }
  if (b.subarray(0, 4).toString() !== 'CTR1') throw new Error('Yakın çevre verisi tanınmadı');
  const n = b.readUInt32LE(4), h = b.readUInt32LE(8), bas = JSON.parse(b.subarray(12, 12 + h).toString());
  const dizi = (T, bayt, adet, yer) => new T(b.buffer.slice(b.byteOffset + yer, b.byteOffset + yer + adet * bayt));
  let yer = 12 + h;
  const la = dizi(Int32Array, 4, n, yer); yer += 4 * n;
  const lo = dizi(Int32Array, 4, n, yer); yer += 4 * n;
  const k = dizi(Uint8Array, 1, n, yer); yer += n + ((4 - (n % 4)) % 4);
  const adYer = dizi(Uint32Array, 4, n + 1, yer); yer += 4 * (n + 1);
  const adlar = Buffer.from(b.subarray(yer));
  const dizin = new Map();
  for (let i = 0; i < n; i++) { const c = hucreNo(la[i], lo[i]), d = dizin.get(c); if (d) d[1] = i + 1; else dizin.set(c, [i, i + 1]); }
  return { adet: n, tarih: bas.tarih, kaynak: bas.kaynak, turler: bas.turler, la, lo, k, ad: (i) => adlar.toString('utf8', adYer[i], adYer[i + 1]), dizin };
}

function uzaklik(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, a = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}
/** Tür başına en yakın nokta, uzaklığa göre sıralı: [{ tur, ad, mesafe }] */
export function cevreBul(v, lat, lon, turler, yaricap = 1000) {
  // Veri yalnız Türkiye'yi kapsar. Sınır aynı zamanda güvenlik: kutba yakın ya da dev koordinatta hücre döngüsü bitmez.
  if (!(lat >= 35 && lat <= 43 && lon >= 25 && lon <= 46)) return [];
  const r = Math.min(Math.max(Number(yaricap) || 1000, 50), 3000), ister = new Set((turler && turler.length ? turler : TURLER).map((t) => v.turler.indexOf(t)).filter((x) => x >= 0));
  const dLa = r / 111000, dLo = r / (111000 * Math.cos((lat * Math.PI) / 180)), a = (x) => Math.floor((x * 1e5) / HUCRE), iyi = new Map();
  for (let y = a(lat - dLa); y <= a(lat + dLa); y++) for (let x = a(lon - dLo); x <= a(lon + dLo); x++) {
    const d = v.dizin.get(y * SUTUN + x);
    if (!d) continue;
    for (let i = d[0]; i < d[1]; i++) {
      if (!ister.has(v.k[i])) continue;
      const m = uzaklik(lat, lon, v.la[i] / 1e5, v.lo[i] / 1e5), o = iyi.get(v.k[i]);
      if (m <= r && (!o || m < o.m)) iyi.set(v.k[i], { m, i });
    }
  }
  return [...iyi].map(([k, { m, i }]) => ({ tur: KATEGORILER[v.turler[k]], ad: v.ad(i), mesafe: Math.round(m) })).sort((p, q) => p.mesafe - q.mesafe);
}

// İlk istekte yüklenir, bellekte kalır (~15 MB)
const DOSYA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'veri', 'cevre-tr.bin.gz');
let yuklu = null;
export function cevreAra(lat, lon, turler, yaricap) {
  if (!yuklu) yuklu = cevreVerisi(fs.readFileSync(DOSYA));
  return { pois: cevreBul(yuklu, lat, lon, turler, yaricap), tarih: yuklu.tarih };
}
