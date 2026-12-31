/**
 * OCR doğruluk ölçümü: taranmış belgenin OCR ile okunuşu ↔ aynı belgenin
 * metin katmanlı ikizinin okunuşu (ikisi de belgeOku'nun `veri`si).
 *
 * Ölçütler:
 *   tapuKayit     alan alan tam eşleşme (boşluklar sadeleştirilerek) ve
 *                 yalnız boşluk farkı olanlar ("/ ZEMİN//2" ↔ "/ZEMİN//2")
 *   sayilar       bölüm başına kayıt sayısı (şerh/beyan, malik, mülkiyet şerhi, ipotek)
 *   tarihYevmiye  kayıtların tarih, saat, yevmiye ve edinme tarih/yevmiye alanları
 *   kayitAlanlari kayıtların tür, açıklama, hisse, malik, borç … alanları
 * Kayıtlar sırayla eşlenir (OCR kayıt sırasını değiştirmez).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIKSTUR = path.join(KOK, 'test', 'fixtures');
export const OCR_GOLDEN = path.join(KOK, 'test', 'ocr', 'golden');

/** Taranmış fikstür → metin katmanlı ikizi (taranmış kopya bu ikizden üretildi) */
export const IKIZLER = {
  'taranmis-webtapu-kat-irtifaki': 'webtapu-kat-irtifaki-belediye',
  'taranmis-webtapu-ana-tasinmaz': 'webtapu-ana-tasinmaz-beyanli',
  'taranmis-webtapu-ipotek-mulkiyet-serh': 'webtapu-ipotek-okunamayan-2',
  'taranmis-webtapu-sade-satis-g4': 'webtapu-sade-satis',
};

export const taranmisFiksturler = () => fs.readdirSync(FIKSTUR)
  .filter((f) => /^taranmis-.*\.pdf$/.test(f)).map((f) => f.replace(/\.pdf$/, '')).sort();

const BOLUMLER = {
  tasinmazSerhBeyan: ['tur', 'aciklama', 'kurum', 'tarih', 'saat', 'yevmiye'],
  mulkiyetSerhBeyan: ['tur', 'aciklama', 'kurum', 'tarih', 'saat', 'yevmiye'],
  mulkiyet: ['sn', 'malik', 'hisse', 'edinmeSebebi', 'edinmeTarihi', 'edinmeYevmiye'],
  ipotekler: ['alacakli', 'borc', 'faiz', 'dereceSira', 'sure', 'tarih', 'saat', 'yevmiye'],
};
const TARIHSEL = new Set(['tarih', 'saat', 'yevmiye', 'edinmeTarihi', 'edinmeYevmiye']);
const sade = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const bosluksuz = (s) => String(s ?? '').replace(/\s+/g, '');

/** @returns {{ tapuKayit, sayilar, sayilarEsit, tarihYevmiye, kayitAlanlari }} */
export function olc(ocr, metin) {
  const sonuc = {
    tapuKayit: { toplam: 0, tam: 0, bosluksuz: 0, farkli: [] },
    sayilar: {},
    sayilarEsit: true,
    tarihYevmiye: { toplam: 0, tam: 0, farkli: [] },
    kayitAlanlari: { toplam: 0, tam: 0, bosluksuz: 0, farkli: [] },
  };
  const tk = sonuc.tapuKayit;
  for (const [alan, deger] of Object.entries(metin.tapuKayit || {})) {
    tk.toplam++;
    const o = (ocr.tapuKayit || {})[alan];
    if (sade(o) === sade(deger)) tk.tam++;
    else {
      if (bosluksuz(o) === bosluksuz(deger)) tk.bosluksuz++;
      tk.farkli.push({ alan, ocr: o, metin: deger });
    }
  }
  for (const [bolum, alanlar] of Object.entries(BOLUMLER)) {
    const m = metin[bolum] || [], o = ocr[bolum] || [];
    sonuc.sayilar[bolum] = [o.length, m.length];
    if (o.length !== m.length) sonuc.sayilarEsit = false;
    m.forEach((kayit, i) => {
      for (const alan of alanlar) {
        if (kayit[alan] === undefined || kayit[alan] === '') continue;
        const deger = (o[i] || {})[alan];
        const esit = sade(deger) === sade(kayit[alan]);
        const hedef = TARIHSEL.has(alan) ? sonuc.tarihYevmiye : sonuc.kayitAlanlari;
        hedef.toplam++;
        if (esit) hedef.tam++;
        else {
          if (hedef.bosluksuz !== undefined && bosluksuz(deger) === bosluksuz(kayit[alan])) hedef.bosluksuz++;
          hedef.farkli.push({ alan: `${bolum}[${i}].${alan}`, ocr: deger, metin: kayit[alan] });
        }
      }
    });
  }
  return sonuc;
}

const yuzde = (a, b) => (b ? `%${((100 * a) / b).toFixed(1)}` : '-');

/** Ölçümün tek satırlık özeti (test tanılamaları ve golden betiği için) */
export function ozet(ad, o, ocrBilgi) {
  const s = Object.entries(o.sayilar).map(([b, [x, y]]) => `${b} ${x}/${y}`).join(', ');
  return `${ad}: tapuKayit ${o.tapuKayit.tam}/${o.tapuKayit.toplam} (${yuzde(o.tapuKayit.tam, o.tapuKayit.toplam)}), `
    + `tarih/yevmiye ${o.tarihYevmiye.tam}/${o.tarihYevmiye.toplam}, kayıt alanları ${o.kayitAlanlari.tam}/${o.kayitAlanlari.toplam}; `
    + `sayılar ${s}; güven %${ocrBilgi?.ortalamaGuven ?? '-'}`;
}
