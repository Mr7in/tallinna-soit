import json, sys, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
R = {r['id']: r for r in json.load(open(sys.argv[1]))}; ids = [int(a) for a in sys.argv[3:]]
fig, ax = plt.subplots(len(ids), 1, figsize=(13, 3.2 * len(ids)), squeeze=False)
for a, i in zip(ax[:, 0], ids):
    r = R[i]; P = r['prof']; s = [p[0] for p in P]
    a.plot(s, [p[2] for p in P], color='#999', lw=1, label='terrain target')
    a.plot(s, [p[1] for p in P], color='k', lw=1.2, label='road')
    for col, f, lab in (('red', lambda p: p[6], 'deck'), ('tab:blue', lambda p: p[4], 'ramp (dsm)'), ('orange', lambda p: p[3] == 2, 'fixed 2')):
        a.scatter([p[0] for p in P if f(p)], [p[1] for p in P if f(p)], s=9, color=col, label=lab, zorder=3)
    a.set_title(f"{r['name']} {i} x{r['x']} z{r['z']} kink {r['kink']} at {r['kx']},{r['kz']} dsm {r['dsm']}", fontsize=9); a.legend(fontsize=7); a.grid(alpha=.3)
plt.tight_layout(); plt.savefig(sys.argv[2], dpi=70)
