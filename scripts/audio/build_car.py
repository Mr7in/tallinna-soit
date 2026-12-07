"""Build one car's engine from recordings chosen by hand (keys already in sources.json, files in .cache/audio).
python3 scripts/audio/build_car.py <car id> <key> [<key> ...]   then pack.py runs. Used for the Commons recordings
(Dec 2026), which the search in find_sounds.py cannot fetch from this container."""
import sys, os, json
import numpy as np
from scipy.io import wavfile
from lib import SR, load, CACHE, jload
import engine
import find_sounds as F

HERE = os.path.dirname(os.path.abspath(__file__))
MASTERS = os.path.join(HERE, 'masters')
cid, keys = sys.argv[1], sys.argv[2:]
cars = jload(os.path.join(HERE, 'cars.json')); cfg = cars[cid]; cyl = cfg.get('cyl', 4)
engine.TOP_RPM = cfg.get('top', 7200); engine.CONF = float(os.environ.get('CONF', cfg.get('conf', 5)))
sources = jload(os.path.join(HERE, 'sources.json'), {})
doc = jload(os.path.join(MASTERS, 'engines.json'))
xs = []
for k in keys:
    p = next(os.path.join(CACHE, f) for f in os.listdir(CACHE) if f.startswith(k.replace(':', '-') + '.'))
    x = load(p); print(k, f'{len(x) / SR:.0f}s, {engine.quality([x], cyl):.1f} s clean'); xs.append(x)
res = engine.build(xs, cyl)
if not res: sys.exit('no loops built')
meta, segs = res
buf, loops, pos = [], [], 0
for k, y, m in segs:
    buf.append(y); loops.append(dict(kind=m['kind'], f=m['f'], s=pos, n=len(y), x=m['x'])); pos += len(y)
out = np.concatenate(buf); out = out / max(1, np.abs(out).max() / 0.98)
wavfile.write(os.path.join(MASTERS, f'engine-{cid}.wav'), SR, (out * 32767).astype(np.int16))
doc['engines'][cid] = dict(meta, loops=loops, sources=keys)
cfg['source'] = 'Wikimedia Commons / Freesound, chosen by hand: ' + ', '.join(sources[k]['title'] for k in keys)
cfg.pop('like', None)
print(f'built {len(loops)} loops', [(l['kind'], round(l['f'])) for l in loops])
print('QA:', F.qa_plot(cid, list(zip(keys, xs)), cyl))
json.dump(doc, open(os.path.join(MASTERS, 'engines.json'), 'w'), indent=1)
json.dump(cars, open(os.path.join(HERE, 'cars.json'), 'w'), indent=1, ensure_ascii=False)
