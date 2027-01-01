"""Türkiye OSM özetinden (pbf) yakın çevre noktalarını TSV olarak çıkarır: tür <TAB> enlem <TAB> boylam <TAB> ad

Kullanım (veriyi yenilerken, yılda birkaç kez yeter):
  pip install osmium
  curl -LO https://download.openstreetmap.fr/extracts/europe/turkey-latest.osm.pbf
  python scripts/cevre-veri/cikar.py turkey-latest.osm.pbf noktalar.tsv
  node scripts/cevre-veri/paketle.mjs noktalar.tsv 2027-01-01
Kaynak: © OpenStreetMap katkıda bulunanlar, ODbL 1.0
"""
import sys
import osmium

AMENITY = {'school': 'okul', 'university': 'universite', 'hospital': 'hastane', 'clinic': 'saglik', 'doctors': 'saglik', 'pharmacy': 'eczane',
           'marketplace': 'pazar', 'bank': 'banka', 'atm': 'atm', 'police': 'polis', 'fuel': 'yakit', 'restaurant': 'restoran', 'cafe': 'kafe', 'post_office': 'postane'}
LEISURE = {'park': 'park', 'sports_centre': 'spor', 'fitness_centre': 'spor'}


def tur(t):
    a = t.get('amenity')
    if a in AMENITY:
        return AMENITY[a]
    if a == 'place_of_worship' and t.get('religion', 'muslim') == 'muslim':
        return 'cami'
    if t.get('shop') == 'supermarket':
        return 'market'
    if t.get('shop') == 'mall':
        return 'avm'
    if t.get('highway') == 'bus_stop':
        return 'durak'
    if t.get('railway') in ('station', 'tram_stop'):
        return 'rayli'
    return LEISURE.get(t.get('leisure'))


def main(girdi, cikti):
    say = {}
    fp = osmium.FileProcessor(girdi).with_areas(osmium.filter.KeyFilter('amenity', 'shop', 'leisure', 'railway')).with_filter(osmium.filter.KeyFilter('amenity', 'shop', 'highway', 'railway', 'leisure'))
    with open(cikti, 'w', encoding='utf-8') as f:
        for o in fp:
            if o.is_node():
                if not o.location.valid():
                    continue
                la, lo = o.location.lat, o.location.lon
            elif o.is_area():
                x = [(n.lat, n.lon) for h in o.outer_rings() for n in h if n.location.valid()]
                if not x:
                    continue
                la, lo = (min(p[0] for p in x) + max(p[0] for p in x)) / 2, (min(p[1] for p in x) + max(p[1] for p in x)) / 2
            else:
                continue
            k = tur(o.tags)
            # Özetin kenar payı komşu ülkelere taşar; kaba Türkiye kutusu dışı atılır
            if not k or not (35.7 <= la <= 42.3 and 25.5 <= lo <= 44.9):
                continue
            ad = ' '.join((o.tags.get('name:tr') or o.tags.get('name') or '').split())[:60]
            f.write(f'{k}\t{la:.5f}\t{lo:.5f}\t{ad}\n')
            say[k] = say.get(k, 0) + 1
    print(sum(say.values()), 'nokta', dict(sorted(say.items(), key=lambda s: -s[1])))


if __name__ == '__main__':
    main(*sys.argv[1:3])
