/**
 * Yönetici denetim kaydı: arşivdeki belgelere her erişim ve her giriş/çıkış
 * kayda geçer (gizlilik sayfasındaki "her erişim kayıt altına alınır" sözü).
 *
 *   DATA_DIR/admin-denetim.jsonl   satır başına { t, olay, id?, ip }
 *
 * Kayıt içerik taşımaz: belge kimliği (rastgele), olay adı, IP ve zaman. 90
 * günden eski satırlar açılışta ve günde bir budanır (atomik yeniden yazım).
 */
import fs from 'fs';
import path from 'path';
import { KIMLIK_RE } from '../arsiv.js';

export const DENETIM_OLAYLARI = Object.freeze([
  'giris', 'giris-hata', 'cikis', 'ayrinti', 'pdf-goruntule', 'pdf-indir', 'yeniden-oku', 'sil', 'hepsini-sil',
]);
const OLAYLAR = new Set(DENETIM_OLAYLARI);
const GUN_MS = 86400000;

export function denetimOlustur({ veriDizini, simdi = Date.now, tutmaGun = 90 } = {}) {
  const dosya = path.join(veriDizini, 'admin-denetim.jsonl');

  /** Kaydı ekler; yazılamazsa sessizce geçer (panel işlemi denetim yüzünden düşmesin). */
  function kaydet({ olay, id, ip } = {}) {
    if (!OLAYLAR.has(olay)) return;
    const k = {
      t: new Date(simdi()).toISOString(),
      olay,
      ...(typeof id === 'string' && KIMLIK_RE.test(id) ? { id } : {}),
      ip: String(ip || '').replace(/^::ffff:/, '').slice(0, 64),
    };
    try {
      fs.mkdirSync(veriDizini, { recursive: true });
      fs.appendFileSync(dosya, `${JSON.stringify(k)}\n`, { mode: 0o600 });
    } catch { /* yoksay */ }
  }

  function satirlar() {
    try {
      return fs.readFileSync(dosya, 'utf8').split('\n');
    } catch {
      return [];
    }
  }

  /** En yeni başta, sayfalı. @returns {{ toplam, sayfa, boyut, kayitlar }} */
  function liste({ sayfa = 1, boyut = 50, olay } = {}) {
    const suzgec = OLAYLAR.has(olay) ? olay : null;
    const hepsi = [];
    const ham = satirlar();
    for (let i = ham.length - 1; i >= 0; i--) {
      if (!ham[i]) continue;
      try {
        const k = JSON.parse(ham[i]);
        if (!suzgec || k.olay === suzgec) hepsi.push({ t: k.t, olay: k.olay, ...(k.id ? { id: k.id } : {}), ip: k.ip });
      } catch { /* bozuk satır atlanır */ }
    }
    const b = Math.max(1, Math.min(100, Math.floor(Number(boyut)) || 50));
    const sayfaSayisi = Math.max(1, Math.ceil(hepsi.length / b));
    const s = Math.max(1, Math.min(sayfaSayisi, Math.floor(Number(sayfa)) || 1));
    return { toplam: hepsi.length, sayfa: s, boyut: b, kayitlar: hepsi.slice((s - 1) * b, s * b) };
  }

  /** tutmaGun'den eski satırları atar. @returns {number} atılan satır */
  function buda() {
    const ham = satirlar().filter(Boolean);
    if (!ham.length) return 0;
    const sinir = simdi() - tutmaGun * GUN_MS;
    const kalan = ham.filter((l) => {
      try { return Date.parse(JSON.parse(l).t) >= sinir; } catch { return false; }
    });
    const atilan = ham.length - kalan.length;
    if (!atilan) return 0;
    try {
      const gecici = `${dosya}.tmp`;
      fs.writeFileSync(gecici, kalan.map((l) => `${l}\n`).join(''), { mode: 0o600 });
      fs.renameSync(gecici, dosya);
    } catch { return 0; }
    return atilan;
  }

  return { kaydet, liste, buda, dosya };
}
