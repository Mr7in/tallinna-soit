# Finds the steering wheel rim in a built car (dump from dump.mjs): a full ring of vertices, 14..21 cm radius,
# in a plane leaning back 0..45 deg, on either side of the cabin. Prints the best rings.
import json, sys, numpy as np
def load(f):
    R = json.load(open(f)); V = []; Tn=[]
    for k, m in R.items():
        if not k.startswith('body/'): continue
        p = np.array(m['p']).reshape(-1, 3); V.append(p)
    return np.concatenate(V)
def find(V, verbose=False):
    best = []
    m = (np.abs(V[:,0]) > 0.12) & (np.abs(V[:,0]) < 0.62) & (V[:,1] > 0.55) & (V[:,1] < 1.25)
    P = V[m]
    P = np.unique(np.round(P, 3), axis=0)
    zs = np.linspace(P[:,2].min(), P[:,2].max(), 1)
    for side in (1, -1):
        S = P[(P[:,0]*side) > 0]
        for a in np.radians(np.arange(5, 50, 2.5)):
            n = np.array([0, np.sin(a), -np.cos(a)]); v = np.array([0, np.cos(a), np.sin(a)])
            d = S @ n; u = S[:,0]; w = S @ v
            for d0 in np.arange(d.min(), d.max(), 0.015):
                k = np.abs(d - d0) < 0.025
                if k.sum() < 40: continue
                uu, ww = u[k], w[k]
                cu = np.arange(0.18, 0.56, 0.01) * side; cw = np.arange(ww.min()+0.1, ww.max()-0.1, 0.01)
                if len(cw) == 0: continue
                CU, CW = np.meshgrid(cu, cw); CU = CU.ravel(); CW = CW.ravel()
                du = uu[None,:] - CU[:,None]; dw = ww[None,:] - CW[:,None]
                r = np.hypot(du, dw); ang = ((np.arctan2(dw, du) + np.pi) / (2*np.pi) * 36).astype(int) % 36
                for R in np.arange(0.165, 0.206, 0.01):
                    on = np.abs(r - R) < 0.018
                    inner = (r < R - 0.035) & (r > 0.06)
                    # occupied angular bins
                    occ = np.zeros((len(CU), 36), bool)
                    ii, jj = np.nonzero(on)
                    occ[ii, ang[ii, jj]] = True
                    sc = occ.sum(1) - 0.02 * inner.sum(1)
                    i = sc.argmax()
                    if sc[i] >= 26:
                        c = CU[i] * np.array([1,0,0]) + CW[i] * v + d0 * n
                        best.append((sc[i], R, np.degrees(a), side, c.round(3).tolist()))
    best.sort(key=lambda b: -(b[0]+b[1]*10))
    return best
if __name__ == '__main__':
    for f in sys.argv[1:]:
        V = load(f); b = find(V)
        print(json.dumps([f.split('/')[-1][:-5], [[float(x[0]),float(x[1]),float(x[2]),int(x[3]),x[4]] for x in b[:5]]]), flush=True)
