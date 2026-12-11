# Steering wheel by shape: connected pieces of the body (welded at 1 mm) that are a flat disc / ring 30..44 cm across
import json, sys, numpy as np
def comps(f):
    R = json.load(open(f)); out = []
    for k, m in R.items():
        if not k.startswith('body/'): continue
        P = np.array(m['p']).reshape(-1, 3); I = np.array(m['i'] if m['i'] else range(len(P))).reshape(-1, 3)
        key = np.round(P / 0.001).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
        n = inv.max() + 1; par = np.arange(n)
        def find(a):
            while par[a] != a: par[a] = par[par[a]]; a = par[a]
            return a
        T = inv[I]
        for a, b, c in T:
            ra, rb, rc = find(a), find(b), find(c)
            par[rb] = ra; par[find(rc)] = ra
        roots = np.array([find(i) for i in range(n)])
        tr = roots[T[:, 0]]
        for r in np.unique(tr):
            tri = T[tr == r]; vid = np.unique(tri)
            # positions of welded vertices: first occurrence
            first = np.zeros(n, int); first[inv[::-1]] = np.arange(len(inv))[::-1]
            V = P[first[vid]]
            out.append((k, V, len(tri)))
    return out
def score(V):
    c = V.mean(0); X = V - c
    if len(V) < 12: return None
    w, e = np.linalg.eigh(np.cov(X.T)); ext = [np.ptp(X @ e[:, i]) for i in range(3)]
    thin, a, b = ext
    return c, e[:, 0], thin, a, b
if __name__ == '__main__':
    for f in sys.argv[1:]:
        res = []
        for k, V, nt in comps(f):
            s = score(V)
            if not s: continue
            c, nrm, thin, a, b = s
            if not (0.28 < a < 0.46 and 0.28 < b < 0.46 and abs(a - b) < 0.07 and thin < 0.16): continue
            if not (0.5 < c[1] < 1.2 and 0.1 < abs(c[0]) < 0.6): continue
            # ring: few vertices near the centre in the disc plane
            d = np.linalg.norm((V - c) - np.outer((V - c) @ nrm, nrm), axis=1)
            hole = (d < 0.07).mean(); rim = ((d > 0.14) & (d < 0.23)).mean()
            if nrm[2] > 0: nrm = -nrm
            tilt = np.degrees(np.arctan2(nrm[1], -nrm[2]))
            res.append((round(rim - hole, 2), k.split('/')[1], nt, [round(x, 3) for x in c], round((a + b) / 4, 3), round(thin, 3), round(float(tilt), 1), [round(x,2) for x in nrm]))
        res.sort(key=lambda r: -r[0])
        print(f.split('/')[-1][:-5], json.dumps(res[:4]))
