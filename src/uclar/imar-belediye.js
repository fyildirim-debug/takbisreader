// Belediye e-İmar sorgusu — API ucu.
//
//   POST /api/imar-belediye   { il, ilce, mahalle, ada, parsel } → belediyenin imar durum belgesindeki veri
//
// POST, çünkü ada/parsel adres satırına (dolayısıyla erişim kaydına) düşmesin. Yalnız bu beş alan
// okunur; istekte başka ne gelirse gelsin belediyeye gitmez. Yanıt saklanmaz ve loglanmaz.
import { imarSorgula as gercekSorgu } from '../imar-belediye.js';

export default function kur(app, { express, rateLimit, imarSorgula = gercekSorgu }) {
  const sinir = rateLimit({ windowMs: 5 * 60e3, max: 40, key: 'imar-belediye' });
  app.post('/api/imar-belediye', sinir, express.json({ limit: '4kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const g = req.body && typeof req.body === 'object' ? req.body : {};
    const [il, ilce, mahalle, ada, parsel] = [g.il, g.ilce, g.mahalle, g.ada, g.parsel].map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : ''));
    try {
      res.json(await imarSorgula({ il, ilce, mahalle, ada, parsel }));
    } catch (e) {
      if (e && e.durum) return res.status(e.durum).json({ error: e.message });
      console.error('Belediye imar sorgusu hatası:', (e && e.name) || 'bilinmeyen');
      res.status(500).json({ error: 'İmar sorgusu yapılamadı (sunucu hatası).' });
    }
  });
}
