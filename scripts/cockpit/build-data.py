# Steering wheels of every car, found by shape in the built models (.cache/cockpit/dump/<id>.json from dump.mjs):
# the rim's centre (circle fitted to the rim's vertices), the axis (pointing at the driver), radius, and the slab
# along the axis the wheel's parts lie in. Hand entries where the model has no wheel (the pass that thins the
# cabin took it) or the shape test misses it. Writes src/cockpit-data.json. python3 scripts/cockpit/build-data.py
import json, sys, numpy as np
sys.path.insert(0, 'scripts/cockpit')
from rimcomp import comps, score

# lock-to-lock turns of the steering wheel, from the cars' own specifications (rally cars: their quick racks)
TURNS = dict(rally=2.6, touring=3.0, coupe=3.3, sierra=2.6, porsche=3.0, evo=2.4, zx=2.9, celica=1.8, r34=2.6, gryaris=1.5,
             f40=2.4, golf2=3.8, m3e36=3.2, evo190=3.2, rs2=3.0, m5e39=3.2, supra=2.8, delta=2.6, quattro=2.0, pikes=1.8,
             cuda=3.5, fiesta=1.6)
# hand entries: c, tilt (deg, top leaning forward), R; own=False draws our own wheel (the model has none)
HAND = {
    'celica': dict(c=[0.355, 0.80, 0.10], tilt=20, R=0.175, own=False),
    'quattro': dict(c=[0.37, 0.80, 0.10], tilt=18, R=0.18, own=False),
    'r34': dict(c=[-0.36, 0.855, 0.135], tilt=25, R=0.18, own=True),
    'gryaris': dict(pick=1),
}

def circle(u, v):
    A = np.c_[2 * u, 2 * v, np.ones(len(u))]; b = u * u + v * v
    x = np.linalg.lstsq(A, b, rcond=None)[0]; return x[0], x[1], np.sqrt(x[2] + x[0] ** 2 + x[1] ** 2)

out = {}
for cid in TURNS:
    h = HAND.get(cid, {})
    e = dict(turns=TURNS[cid])
    if 'c' in h:
        a = np.radians(h['tilt']); n = [0, np.sin(a), -np.cos(a)]
        e.update(c=h['c'], n=[round(x, 4) for x in n], R=h['R'], own=h['own'], slab=[-0.07, 0.05])
    else:
        found = []
        for k, V, nt in comps(f'.cache/cockpit/dump/{cid}.json'):
            s = score(V)
            if not s: continue
            c, nrm, thin, a1, b1 = s
            if not (0.28 < a1 < 0.46 and 0.28 < b1 < 0.46 and abs(a1 - b1) < 0.07 and thin < 0.16): continue
            if not (0.5 < c[1] < 1.2 and 0.1 < abs(c[0]) < 0.6): continue
            if nrm[2] > 0: nrm = -nrm
            if nrm[1] < 0.05: continue  # a wheel faces the driver and up
            d = np.linalg.norm((V - c) - np.outer((V - c) @ nrm, nrm), axis=1)
            sc = ((d > 0.14) & (d < 0.23)).mean() - (d < 0.07).mean()
            found.append((sc, c, nrm, V))
        found.sort(key=lambda f: -f[0])
        sc, c, nrm, V = found[h.get('pick', 0)] if h.get('pick') is None else sorted(found, key=lambda f: -f[0])[0]
        if 'pick' in h:
            # the engine's round parts outscore it: the one in the cabin
            found = [f for f in found if f[1][2] < 0.8]; sc, c, nrm, V = found[0]
        # rim: the outer vertices, a circle fitted in the wheel's plane
        u0 = np.cross([0, 1, 0], nrm); u0 /= np.linalg.norm(u0); v0 = np.cross(nrm, u0)
        X = V - c; pu, pv, pa = X @ u0, X @ v0, X @ nrm
        r = np.hypot(pu, pv); k = r > 0.75 * r.max()
        cu, cv, R = circle(pu[k], pv[k])
        C = c + cu * u0 + cv * v0
        # the plane of the rim: its vertices' mean along the axis
        C = C + nrm * pa[k].mean()
        X = V - C; pa = X @ nrm
        e.update(c=[round(float(x), 4) for x in C], n=[round(float(x), 4) for x in nrm], R=round(float(R + 0.012), 3), own=True,
                 slab=[round(float(max(-0.1, pa.min() - 0.012)), 3), round(float(min(0.07, pa.max() + 0.012)), 3)])
    out[cid] = e
    print(cid, e, flush=True)
json.dump(out, open('src/cockpit-data.json', 'w'), indent=0)
