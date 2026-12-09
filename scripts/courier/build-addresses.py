# The courier's customers (Martin, 9 Dec 2026: food goes from a food place to a home or an office, never to another food place).
# Every addressed building of OSM inside the play area that is a house, a block of flats or an office / business building,
# with its delivery point on the nearest car road (where the car stops) -> public/courier-addr.json
#   { s: [ street names ], n: [ business names ], p: [ x, z, kind, street index, house number, name index ( -1 ) ... ] }
#   kind: 0 eramaja (house), 1 kortermaja (flats), 2 ärihoone (business); x / z = game metres (E - 542000, 6589000 - N)
# Usage: python3 scripts/street/osm-load.py Tallinn.osm.gz osm.pkl; python3 scripts/courier/build-addresses.py osm.pkl
# Data © OpenStreetMap contributors (ODbL)
import json, math, pickle, sys, os
import numpy as np
from scipy.spatial import cKDTree

D = pickle.load(open(sys.argv[1], 'rb'))
xy, ways = D['xy'], D['ways']
AREA = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'area.json')))
A = [(e - 542000, 6589000 - n) for e, n in AREA]

def inside(x, z):
    c = False
    for i in range(len(A)):
        ax, az = A[i]; bx, bz = A[i - 1]
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax: c = not c
    return c

HOUSE = {'house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'villa'}
FLATS = {'apartments', 'residential', 'dormitory'}
BIZ = {'commercial', 'office', 'retail', 'industrial', 'warehouse', 'public', 'civic', 'university', 'college', 'school',
       'hospital', 'government', 'hotel', 'kindergarten'}
FOOD = {'restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'food_court'}
ROADS = {'residential', 'living_street', 'service', 'unclassified', 'tertiary', 'secondary', 'primary', 'tertiary_link',
         'secondary_link'}

# car roads, sampled every 3 m (no parking aisles, drive-throughs or private service roads behind gates)
rp = []
for wid, nd, t in ways:
    if t.get('highway') not in ROADS: continue
    if t.get('service') in ('parking_aisle', 'drive-through') or t.get('access') in ('private', 'no') or t.get('area') == 'yes': continue
    if t.get('tunnel') or t.get('bridge') or t.get('layer', '0') not in ('0', ''): continue
    pts = [xy[n] for n in nd if n in xy]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        L = math.hypot(bx - ax, bz - az); k = max(1, int(L / 3))
        for i in range(k): rp.append((ax + (bx - ax) * i / k, az + (bz - az) * i / k))
tree = cKDTree(np.array(rp))

streets, snames, names, nnames, out = {}, [], {}, [], []
count = [0, 0, 0]
for wid, nd, t in ways:
    b = t.get('building')
    if not b or 'addr:street' not in t or 'addr:housenumber' not in t: continue
    if t.get('amenity') in FOOD or t.get('shop') or t.get('disused') or t.get('abandoned'): continue
    pts = [xy[n] for n in nd if n in xy]
    if len(pts) < 4: continue
    P = np.array(pts[:-1]); area = 0.5 * abs(np.dot(P[:, 0], np.roll(P[:, 1], 1)) - np.dot(P[:, 1], np.roll(P[:, 0], 1)))
    lv = t.get('building:levels', '')
    lv = float(lv) if lv.replace('.', '', 1).isdigit() else 0
    if b in HOUSE: kind = 0
    elif b in FLATS: kind = 1 if (lv >= 3 or area > 300) else 0
    elif b in BIZ: kind = 2
    elif b == 'yes':
        if t.get('office') or t.get('company'): kind = 2
        elif lv >= 4 or area > 600: kind = 1
        elif 40 < area < 260 and (lv == 0 or lv <= 2): kind = 0
        else: continue
    else: continue
    if area < 40: continue
    cx, cz = P[:, 0].mean(), P[:, 1].mean()
    if not inside(cx, cz): continue
    d, i = tree.query((cx, cz))
    if d > 45 + math.sqrt(area) / 2: continue
    x, z = rp[i]
    s = t['addr:street']
    if s not in streets: streets[s] = len(snames); snames.append(s)
    ni = -1
    nm = t.get('name')
    if kind == 2 and nm and len(nm) <= 28:
        if nm not in names: names[nm] = len(nnames); nnames.append(nm)
        ni = names[nm]
    out += [round(x, 1), round(z, 1), kind, streets[s], t['addr:housenumber'][:8], ni]
    count[kind] += 1

json.dump({'s': snames, 'n': nnames, 'p': out}, open('public/courier-addr.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('houses %d flats %d business %d streets %d, %.0f kB' % (*count, len(snames), os.path.getsize('public/courier-addr.json') / 1024))
