/**
 * Belge okuma giriş noktası.
 *
 * Sunucu, testler ve araçlar PDF'i yalnızca bu modül üzerinden okur:
 *   belgeOku(buffer) -> { sayfaSayisi, uyari?, veri }
 *
 * Akış: yükle (pdf.js 6, konumlu öğeler + tablo çizgileri) → biçim algıla →
 * biçime özel ayrıştır (tabloyu x/y konumlarıyla kurar) → öz denetim.
 * Yükleme dışındaki adımlar `belgeCoz`dadır: konumlu sayfa yapısını başka bir
 * kaynak üretse de (ileride OCR: konumlu kelimeler + rasterdan çizgiler) aynı
 * ayrıştırıcılar ve denetim kullanılır.
 *
 * `veri` şeması v2'dir ve geriye uyumludur: eski alanlar (ustBilgi, tapuKayit,
 * tasinmazSerhBeyan, mulkiyet, mulkiyetSerhBeyan, ipotekler, hamMetin) aynı ad
 * ve biçimde kalır; bicim, sayfalar, kaynak (alan değerinin belgedeki yeri),
 * denetim, eklentiler yeni alanlardır.
 */
import { pdfOku } from './pdf.js';
import { bicimSec, BILINMIYOR } from './bicim.js';
import { denetle } from './denetim.js';

// Sayfa başına bu kadar anlamlı karakterin altı "metin katmanı yok" sayılır
const SAYFA_BASINA_EN_AZ = 40;

/**
 * @param {Buffer|Uint8Array} buffer  PDF içeriği (yalnızca bellekte işlenir)
 * @param {object} [secenek]          ileride OCR gibi seçenekler için ayrılmıştır
 * @returns {Promise<{ sayfaSayisi: number, uyari?: string, veri: object }>}
 */
export async function belgeOku(buffer, secenek = {}) {
  let belge;
  try {
    belge = await pdfOku(buffer);
  } catch (err) {
    throw okumaHatasi(err);
  }
  return belgeCoz(belge, secenek);
}

/**
 * Konumlu sayfa yapısından (pdfOku çıktısı biçiminde) veriyi kurar.
 * @param {{ sayfaSayisi: number, sayfalar: object[] }} belge
 */
export function belgeCoz(belge, secenek = {}) { // eslint-disable-line no-unused-vars
  const sayfaSayisi = belge.sayfaSayisi ?? belge.sayfalar.length;
  const sayfalar = belge.sayfalar.map((s) => ({ no: s.no, genislik: s.genislik, yukseklik: s.yukseklik }));

  // Taranmış (metin katmanı olmayan) PDF tespiti: ayrıştırıcı her bölümü boş
  // verirdi ve arayüz sebebini söylemeden "Kayıt yok" gösterirdi.
  const karakter = belge.sayfalar.reduce((t, s) =>
    t + [...s.ogeler, ...(s.ustBilgi || []), ...(s.gurultu || [])]
      .reduce((a, o) => a + o.str.replace(/\s/g, '').length, 0), 0);
  const metinYok = karakter < SAYFA_BASINA_EN_AZ * Math.max(1, sayfaSayisi);
  const uyari = metinYok ? `Belgeden yalnızca ${karakter} karakter metin okunabildi (${sayfaSayisi} sayfa).` : '';

  const tam = { ...belge, sayfalar: belge.sayfalar.map((s) => ({ ustBilgi: [], gurultu: [], dolgular: [], ...s })) };
  const { bicim, guven } = metinYok ? { bicim: BILINMIYOR, guven: 0 } : bicimSec(tam);
  const ham = bicim.ayristir ? bicim.ayristir(tam) : bosVeri();

  const { _sayim: sayim = {}, ...cekirdek } = ham;
  const denetim = denetle(cekirdek, sayim, { metinYok, bicimBilinmiyor: !metinYok && !bicim.ayristir });

  const veri = {
    bicim: { id: bicim.id, ad: bicim.ad, guven },
    sayfalar,
    ustBilgi: cekirdek.ustBilgi || {},
    tapuKayit: cekirdek.tapuKayit || {},
    tasinmazSerhBeyan: cekirdek.tasinmazSerhBeyan || [],
    mulkiyet: cekirdek.mulkiyet || [],
    mulkiyetSerhBeyan: cekirdek.mulkiyetSerhBeyan || [],
    ipotekler: cekirdek.ipotekler || [],
    eklentiler: cekirdek.eklentiler || [],
    kaynak: cekirdek.kaynak || { ustBilgi: {}, tapuKayit: {} },
    denetim,
    hamMetin: cekirdek.hamMetin || { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
  return { sayfaSayisi, ...(uyari ? { uyari } : {}), veri };
}

function bosVeri() {
  return {
    ustBilgi: {}, tapuKayit: {}, tasinmazSerhBeyan: [], mulkiyet: [], mulkiyetSerhBeyan: [], ipotekler: [],
    eklentiler: [],
    kaynak: { ustBilgi: {}, tapuKayit: {} },
    hamMetin: { tasinmazSerh: '', mulkiyet: '', mulkiyetSerh: '', rehin: '' },
  };
}

// pdf.js hatalarını kullanıcıya anlaşılır Türkçe iletiye çevirir
function okumaHatasi(err) {
  const ad = err?.name || '';
  if (ad === 'PasswordException') return new Error('Belge parola korumalı; parolasız bir kopyasını yükleyin.');
  if (ad === 'InvalidPDFException') return new Error('Dosya geçerli bir PDF değil ya da bozuk.');
  return err instanceof Error ? err : new Error(String(err));
}
