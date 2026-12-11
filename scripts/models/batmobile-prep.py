# Splits "Michael Keaton/1989/Batmobile" (WBUCAROLOPEZ, a print model: one black material, real metres) into a body and
# four tyre nodes for build-cars.mjs (`batmobile`). The tyres are the four big separate shells at the wheel hubs.
# python3 batmobile-prep.py raw/tr-batmobile89k.glb raw/tr-batmobile89k-prep.glb   (pip install trimesh)
import sys, numpy as np, trimesh
from trimesh.visual.material import PBRMaterial
s = trimesh.load(sys.argv[1])
m = trimesh.util.concatenate([s.geometry[g].copy().apply_transform(s.graph.get(n)[0]) for n in s.graph.nodes_geometry for g in [s.graph.get(n)[1]]])
m.merge_vertices()
comps = m.split(only_watertight=False)
def tyre(c):  # a shell standing on the ground at a hub, 0.8..0.9 m across, 0.4..0.6 m wide
    b = c.bounds; d = b[1] - b[0]
    return b[0][1] < 0.02 and 0.78 < d[1] < 0.9 and 0.78 < d[0] < 0.9 and 0.35 < d[2] < 0.6 and len(c.faces) > 5000
tyres = [c for c in comps if tyre(c)]
assert len(tyres) == 4, len(tyres)
body = trimesh.util.concatenate([c for c in comps if not tyre(c)])
sc = trimesh.Scene()
def put(mesh, name, node, col, met, rough):
    sm = trimesh.graph.smooth_shade(mesh, angle=np.radians(60))
    sm.visual = trimesh.visual.TextureVisuals(material=PBRMaterial(name=name, baseColorFactor=col, metallicFactor=met, roughnessFactor=rough))
    sc.add_geometry(sm, node_name=node, geom_name=node)
put(body, 'paint', 'body', [5, 5, 6, 255], 0.3, 0.25)
for k, t in enumerate(tyres): put(t, 'tyre', f'tyre_{k}', [6, 6, 7, 255], 0.0, 0.9)
sc.export(sys.argv[2])
print('body', len(body.faces), 'tyres', [len(t.faces) for t in tyres])
