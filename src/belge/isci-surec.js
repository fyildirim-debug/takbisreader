/**
 * PDF okuma alt süreci. Yalnızca src/belge/isci.js tarafından child_process.fork ile açılır.
 *
 * Ana süreçten gelen her işi ({ tur: 'oku', id, veri, secenek }) belgeOku ile okur ve sonucu
 * IPC ile geri yollar ({ tur: 'sonuc' | 'hata', id, ... }). Sonuç yapısal klon (serialization:
 * 'advanced') ile taşınır: ana süreç belgeOku'nun döndürdüğü nesnenin aynısını görür. Okunan her
 * sayfadan sonra { tur: 'ilerleme', id, sayfa } yollanır: işin süre bütçesi okunan sayfayla büyür.
 *
 * Konsol susturulur: pdf.js'in ya da ayrıştırıcıların yazacağı hiçbir şey (belge içeriğinden
 * alıntı taşıyabilir) sunucu günlüğüne düşmez. Ana süreç kapanınca IPC kanalı kopar ve bu süreç
 * de kapanır.
 */
import { belgeOku } from './index.js';

if (typeof process.send !== 'function') {
  process.stderr.write('src/belge/isci-surec.js yalnızca src/belge/isci.js tarafından alt süreç olarak açılır.\n');
  process.exit(1);
}

for (const ad of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table']) console[ad] = () => {};

function yolla(ileti) {
  try {
    process.send(ileti);
  } catch {
    // Sonuç yapısal klonla taşınamadıysa (beklenmez) iş yine yanıtsız kalmasın
    try { process.send({ tur: 'hata', id: ileti.id, hata: { mesaj: 'Belge okunamadı.' } }); } catch { /* kanal kapandı */ }
  }
}

process.on('message', async (m) => {
  if (!m || m.tur !== 'oku') return;
  let sonuc;
  const ilerleme = (sayfa) => { try { process.send({ tur: 'ilerleme', id: m.id, sayfa }); } catch { /* kanal kapandı */ } };
  try {
    sonuc = await belgeOku(m.veri, { ...(m.secenek || {}), ilerleme });
  } catch (e) {
    yolla({
      tur: 'hata',
      id: m.id,
      hata: {
        mesaj: String((e && e.message) || 'Belge okunamadı.'),
        ad: e && typeof e.name === 'string' ? e.name : undefined,
        kod: e && typeof e.code === 'string' ? e.code : undefined,
        agir: e && e.agir === true ? true : undefined,
      },
    });
    return;
  }
  yolla({ tur: 'sonuc', id: m.id, sonuc });
});

process.on('disconnect', () => process.exit(0));
process.send({ tur: 'hazir' });
