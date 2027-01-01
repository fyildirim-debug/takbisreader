// cikar.py çıktısını (TSV) src/veri/cevre-tr.bin.gz paketine çevirir: node scripts/cevre-veri/paketle.mjs noktalar.tsv 2027-01-01
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paketle, cevreVerisi } from '../../src/cevre-veri.js';

const [, , tsv, tarih] = process.argv;
if (!tsv || !/^\d{4}-\d{2}-\d{2}$/.test(tarih || '')) { console.error('Kullanım: node paketle.mjs <noktalar.tsv> <yyyy-aa-gg>'); process.exit(1); }
const noktalar = fs.readFileSync(tsv, 'utf8').split('\n').filter(Boolean).map((s) => { const [k, la, lo, ad = ''] = s.split('\t'); return [k, Number(la), Number(lo), ad]; });
const hedef = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'veri', 'cevre-tr.bin.gz');
const p = paketle(noktalar, { tarih });
fs.writeFileSync(hedef, p);
console.log(`${cevreVerisi(p).adet} nokta, ${(p.length / 1e6).toFixed(1)} MB → ${hedef}`);
