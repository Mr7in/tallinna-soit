# plan.py x z R out [structureIndex...] : plan drawing from the chunk files: ground roads (grey), decks (blue outline), piers (red), viaduct outlines (black), check hits (magenta)
import json, sys, glob, os, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
x0, z0, R, out = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
fig, ax = plt.subplots(figsize=(12, 12))
D = 'public/city'
cx0, cy0 = int((x0 - R + 542000 - 40500) // 250), int((6589000 - (z0 + R) - 5993000) // 250)
cx1, cy1 = int((x0 + R + 542000 - 40500) // 250), int((6589000 - (z0 - R) - 5993000) // 250)
import numpy as np
def strip(f, hw, **kw):
    P = np.array(f).reshape(-1, 2)
    for a, b in zip(P[:-1], P[1:]):
        d = b - a; l = np.hypot(*d) or 1; n = np.array([d[1], -d[0]]) / l
        q = np.array([a + n * hw, b + n * hw, b - n * hw, a - n * hw])
        ax.fill(q[:, 0], q[:, 1], **kw)
for cx in range(cx0, cx1 + 1):
    for cy in range(cy0, cy1 + 1):
        f = f'{D}/o_{cx}_{cy}.json'
        if not os.path.exists(f): continue
        d = json.load(open(f))
        for w in d.get('w', []):
            if w[0] > 3: continue
            if w[4] == 0: strip(w[7], w[1] / 2, color='#bbb', lw=0)
        for w in d.get('w', []):
            if w[0] <= 3 and w[4] == 1:
                X = w[13] if len(w) > 13 and w[13] else [w[1] / 2, w[1] / 2]
                P = np.array(w[7]).reshape(-1, 2)
                for a, b in zip(P[:-1], P[1:]):
                    dd = b - a; l = np.hypot(*dd) or 1; n = np.array([dd[1], -dd[0]]) / l
                    q = np.array([a + n * X[0], b + n * X[0], b - n * X[1], a - n * X[1], a + n * X[0]])
                    ax.plot(q[:, 0], q[:, 1], color='tab:blue', lw=0.6)
        pr = d.get('pr', [])
        for k in range(0, len(pr), 7):
            x, z, yaw, h = pr[k:k + 4]; ux, uz = np.sin(yaw), np.cos(yaw)
            ax.plot([x - ux * h, x + ux * h], [z - uz * h, z + uz * h], color='red', lw=3)
        for r in d.get('r', []):
            P = np.array(r[2:]).reshape(-1, 2); ax.plot(P[:, 0], P[:, 1], color='#a80', lw=0.5)
S = json.load(open('src/structures-data.json'))['b']
for i, b in enumerate(S):
    O = np.array(b['o'] + [b['o'][0]])
    if abs(O[:, 0].mean() - x0) > R + 80 or abs(O[:, 1].mean() - z0) > R + 80: continue
    ax.plot(O[:, 0], O[:, 1], color='k', lw=1.2); ax.text(O[:, 0].mean(), O[:, 1].mean(), str(i), fontsize=9)
    for x, z, yaw, h in b.get('p', []):
        ux, uz = np.sin(yaw), np.cos(yaw); ax.plot([x - ux * h, x + ux * h], [z - uz * h, z + uz * h], color='darkred', lw=4)
try:
    C = json.load(open(os.environ.get('CHECK', '.cache/bridge-check.json')))
    for v in C.values():
        for q in v['blocked']: ax.plot(q[0], q[1], 'm.', ms=5)
        for q in v['steps'] + v['holes']: ax.plot(q[0], q[1], 'c*', ms=6)
except Exception as e: pass
ax.set_xlim(x0 - R, x0 + R); ax.set_ylim(z0 + R, z0 - R); ax.set_aspect('equal'); ax.grid(alpha=.3)
plt.tight_layout(); plt.savefig(out, dpi=75)
