/**
 * Gerçek istemci IP'si (ziyaretçi → Cloudflare → Traefik → uygulama zinciri).
 *
 * Express'in req.ip'i ('trust proxy' = TRUST_PROXY atlama) en yakın güvenilir vekilin (Traefik)
 * gördüğü eştir. Site Cloudflare arkasındayken bu, ziyaretçinin değil Cloudflare kenar sunucusunun
 * IP'sidir: aynı kenar sunucusundan gelen herkes tek bir IP gibi görünür. Hız sınırları ve ağır
 * kapıların IP başına sınırı kullanıcılar arasında paylaşılır (birinin kotası ötekini kapatır),
 * KVKK/5651 erişim kaydına da yanlış IP yazılır.
 *
 * Bu ara katman, req.ip'in gösterdiği eş Cloudflare'in yayımladığı IP aralıklarındaysa
 * CF-Connecting-IP başlığını istemcinin IP'si sayar. Eş Cloudflare değilse (alan adına doğrudan
 * erişim, başka bir vekil) başlık YOK SAYILIR: istemci kendi başlığını yazarak IP uyduramaz.
 * Sonuç req.ip'e yazılır; hız sınırları, kapılar ve erişim kaydı aynı değeri tek yerden görür.
 *
 * Aralıklar: https://www.cloudflare.com/ips-v4 ve ips-v6 (Aralık 2026). Cloudflare listeyi
 * değiştirirse kod güncellenene kadar CLOUDFLARE_EK_ARALIKLAR ortam değişkeniyle (virgül ya da
 * boşlukla ayrılmış CIDR, ör. "198.51.100.0/24, 2001:db8::/32") genişletilebilir.
 *
 * İstemci ANAHTARI (req.istemciAnahtari): hız sınırları, kapıların IP başına sınırı, erişim kaydı
 * seyreltmesi ve ziyaretçi tablosu istemciyi bununla tanır. IPv4'te adresin kendisidir; IPv6'da
 * adresin /64 önekidir (IPV6_ONEK ortam değişkeniyle 16–128). Bir IPv6 bağlantısı (ev, mobil,
 * sunucu) en az bir /64 alır ve içindeki adresi dilediğince değiştirebilir: tam adresle tutulan
 * sınırlar her yeni adreste sıfırlanıyor, aynı /64'ten dönen 30 adres 30 kez geçiyordu.
 * Erişim kaydına (5651) yine TAM adres (req.ip) yazılır.
 */
import net from 'node:net';

export const CLOUDFLARE_ARALIKLARI = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32',
];

// IPv4'e eşlenmiş IPv6 biçimi ("::ffff:203.0.113.5") düz IPv4'e indirilir
function yalin(ip) {
  const s = String(ip == null ? '' : ip).trim();
  return /^::ffff:/i.test(s) && net.isIPv4(s.slice(7)) ? s.slice(7) : s;
}

/** CIDR listesinden blok listesi; geçersiz girdiler atlanır (adları döner). */
export function aralikListesi(araliklar) {
  const liste = new net.BlockList();
  const gecersiz = [];
  for (const a of araliklar) {
    const [adres, onek, fazla] = String(a).trim().split('/');
    const tur = net.isIP(adres);
    const uzunluk = Number(onek);
    if (!tur || fazla !== undefined || !/^\d+$/.test(onek || '') || uzunluk > (tur === 6 ? 128 : 32)) {
      gecersiz.push(a);
      continue;
    }
    liste.addSubnet(adres, uzunluk, tur === 6 ? 'ipv6' : 'ipv4');
  }
  return { liste, gecersiz };
}

/**
 * @param {{ ip?: string, headers: object }} req  Express isteği (req.ip trust proxy sonrası eştir)
 * @param {net.BlockList} cloudflare
 * @returns {string} istemci IP'si: eş Cloudflare'deyse ve başlık geçerli bir IP'yse başlıktaki,
 *   değilse req.ip olduğu gibi
 */
export function istemciIpBul(req, cloudflare) {
  const es = yalin(req.ip);
  const tur = net.isIP(es);
  if (!tur || !cloudflare.check(es, tur === 6 ? 'ipv6' : 'ipv4')) return req.ip;
  const baslik = yalin(req.headers['cf-connecting-ip']);
  return net.isIP(baslik) ? baslik : req.ip;
}

// IPv6 metnini 8 adet 16 bitlik parçaya çevirir (gömülü IPv4 ve "::" kısaltması dahil); geçersizse null
function ipv6Parcalari(s) {
  const adres = String(s).split('%')[0];   // bölge kimliği (fe80::1%eth0) anahtara girmez
  if (net.isIPv6(adres) !== true) return null;
  let metin = adres;
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(metin);
  if (v4) {
    const b = v4.slice(1).map(Number);
    metin = metin.slice(0, v4.index) + ((b[0] << 8) | b[1]).toString(16) + ':' + ((b[2] << 8) | b[3]).toString(16);
  }
  const [bas, son] = metin.split('::');
  const parca = (t) => (t ? t.split(':').map((h) => parseInt(h, 16)) : []);
  const a = parca(bas), z = son === undefined ? [] : parca(son);
  const parcalar = son === undefined ? a : [...a, ...new Array(8 - a.length - z.length).fill(0), ...z];
  return parcalar.length === 8 && parcalar.every((h) => Number.isInteger(h) && h >= 0 && h <= 0xffff) ? parcalar : null;
}

// RFC 5952 kısa yazımı: en uzun (en az iki) sıfır dizisi "::" olur
function ipv6Yaz(p) {
  let enBas = -1, enUzun = 1;
  for (let i = 0; i < 8;) {
    if (p[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && p[j] === 0) j++;
    if (j - i > enUzun) { enBas = i; enUzun = j - i; }
    i = j;
  }
  const hex = (d) => d.map((h) => h.toString(16)).join(':');
  return enBas < 0 ? hex(p) : `${hex(p.slice(0, enBas))}::${hex(p.slice(enBas + enUzun))}`;
}

const onekOku = (deger) => {
  const n = Number(deger);
  return Number.isInteger(n) && n >= 16 && n <= 128 ? n : 64;
};
export const IPV6_ONEK = onekOku(process.env.IPV6_ONEK ?? 64);

/**
 * Hız sınırı ve kapılar için istemci anahtarı.
 * @param {string} ip    istemci IP'si (req.ip)
 * @param {number} [onek] IPv6 önek uzunluğu (varsayılan IPV6_ONEK = 64)
 * @returns {string} IPv4 adresi olduğu gibi; IPv6'da "2001:db8:77:1::/64" biçiminde önek; IP değilse
 *   girdi (boşsa "bilinmiyor")
 */
export function istemciAnahtari(ip, onek = IPV6_ONEK) {
  const s = yalin(ip);
  if (!s) return 'bilinmiyor';
  if (net.isIPv4(s)) return s;
  const p = ipv6Parcalari(s);
  if (!p) return s;
  const n = onekOku(onek);
  const maskeli = p.map((h, i) => {
    const bit = Math.max(0, Math.min(16, n - i * 16));
    return bit === 16 ? h : bit === 0 ? 0 : h & ((0xffff << (16 - bit)) & 0xffff);
  });
  return n === 128 ? ipv6Yaz(maskeli) : `${ipv6Yaz(maskeli)}/${n}`;
}

/**
 * En başa konan ara katman: req.ip'i gerçek istemci IP'siyle değiştirir; req.istemciAnahtari'nı
 * (IPv6'da /64 öneki) kurar.
 */
export function istemciIpAraKatmani({ ekAraliklar = process.env.CLOUDFLARE_EK_ARALIKLAR || '' } = {}) {
  const ek = String(ekAraliklar).split(/[\s,]+/).filter(Boolean);
  const { liste, gecersiz } = aralikListesi([...CLOUDFLARE_ARALIKLARI, ...ek]);
  if (gecersiz.length) console.warn(`CLOUDFLARE_EK_ARALIKLAR: geçersiz aralık atlandı: ${gecersiz.join(', ')}`);
  return (req, res, next) => {
    // Express'te req.ip prototipteki bir getter'dır; örneğe yazılan değer onu gölgeler
    const ip = istemciIpBul(req, liste);
    Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true, writable: true });
    req.istemciAnahtari = istemciAnahtari(ip);
    next();
  };
}
