"""Find engine sounds for every car in CAR_SPECS that does not have one yet, and build its loops.

  python3 scripts/audio/find_sounds.py            new cars only
  python3 scripts/audio/find_sounds.py --car id   one car again (replaces its engine)
  python3 scripts/audio/find_sounds.py --list id  only show the search results

Search: Openverse audio API (https://api.openverse.org/v1/audio/, set OPENVERSE_TOKEN for higher limits).
When Openverse refuses (rate limit), the same catalogue is searched on Freesound, Openverse's main audio source.
The best recordings (by name match and how much clean, trackable engine sound they hold) are cut into
pitch-flattened loops by engine.py. If nothing usable is found, the car borrows the engine of the closest
existing car (same cylinder count). Then pack.py rebuilds public/audio. A QA picture lands in .cache/audio."""
import json, os, re, sys, time, html, subprocess, urllib.parse
import numpy as np
from scipy.io import wavfile
from lib import SR, ROOT, CACHE, load, fetch, jload
import engine

HERE = os.path.dirname(os.path.abspath(__file__))
MASTERS = os.path.join(HERE, 'masters')
UA = 'TallinnRacingSounds/1.0 (https://tallinn.racing)'
BAD = re.compile(r'electric|tesla|truck|bus|motorcycle|motorbike|scooter|boat|plane|train|lawn|trimmer|toy|synth|music|song|loop kit|interior radio', re.I)
# cars with a motorbike engine ("bike": true in cars.json, the crosskart) may use motorcycle recordings
BAD_BIKE = re.compile(r'electric|tesla|truck|bus|scooter|boat|plane|train|lawn|trimmer|toy|synth|music|song|loop kit|interior radio', re.I)


def curl(url, headers=()):
    cmd = ['curl', '-s', '-m', '30', '-A', UA, '-w', '\n%{http_code}']
    for h in headers: cmd += ['-H', h]
    out = subprocess.run(cmd + [url], capture_output=True, text=True).stdout
    body, _, code = out.rpartition('\n')
    return int(code or 0), body


def openverse(q):
    u = 'https://api.openverse.org/v1/audio/?' + urllib.parse.urlencode(dict(q=q, page_size=20))
    tok = os.environ.get('OPENVERSE_TOKEN')
    code, body = curl(u, [f'Authorization: Bearer {tok}'] if tok else [])
    if code != 200: return None
    out = []
    for r in json.loads(body).get('results', []):
        m = re.search(r'freesound\.org/.*?/sounds/(\d+)', r.get('foreign_landing_url') or '')
        key = f"freesound:{m[1]}" if m else f"openverse:{r['id']}"
        out.append(dict(key=key, title=r.get('title') or '', creator=r.get('creator') or '',
                        license=f"{(r.get('license') or '').upper()} {r.get('license_version') or ''}".strip(),
                        url=r.get('url'), page=r.get('foreign_landing_url'), dur=(r.get('duration') or 0) / 1000,
                        tags=' '.join(t.get('name', '') for t in r.get('tags') or []), via='Openverse'))
    return out


def freesound(q):
    code, h = curl('https://freesound.org/search/?q=' + urllib.parse.quote_plus(q))
    if code != 200: return []
    out = []
    for blk in h.split('class="bw-search__result"')[1:]:
        g = lambda k: (re.search(k + r'="([^"]*)"', blk) or [None, None])[1]
        lic = re.search(r'title="License: ([^"]+)"', blk)
        sid, user = g('data-sound-id'), g('data-username')
        if not sid or not g('data-mp3'): continue
        out.append(dict(key='freesound:' + sid, title=html.unescape(g('data-title') or ''), creator=user,
                        license=lic[1] if lic else '?', url=g('data-mp3').replace('-lq.mp3', '-hq.mp3'),
                        page=f'https://freesound.org/people/{user}/sounds/{sid}/', dur=float(g('data-duration') or 0),
                        tags='', via='Openverse (Freesound)'))
    return out


def search(queries):
    seen, out, ov = set(), [], True
    for q in queries:
        res = openverse(q) if ov else None
        if res is None:
            if ov: print('  Openverse unavailable (rate limit?), searching its Freesound source directly')
            ov = False; res = freesound(q); time.sleep(1)
        for r in res:
            if r['key'] in seen or not r['url']: continue
            seen.add(r['key']); r['q'] = q; out.append(r)
    return out


def relevance(r, queries, bike=False):
    text = (r['title'] + ' ' + r['tags']).lower()
    if (BAD_BIKE if bike else BAD).search(text) or not (4 <= r['dur'] <= 400): return -1
    best = 0
    for i, q in enumerate(queries):
        words = [w for w in q.lower().split() if len(w) > 1]
        hit = sum(w in text for w in words) / max(1, len(words))
        best = max(best, hit * (1 - i * 0.08))
    return best


def car_specs():
    src = open(os.path.join(ROOT, 'src', 'vehicle.js')).read()
    block = src[src.index('export const CAR_SPECS'):]
    block = block[:block.index('];')]
    return re.findall(r"\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)'", block)


def guess_cyl(name):
    n = name.lower()
    for k, c in (('v12', 12), ('v10', 10), ('v8', 8), ('v6', 6), ('5', 5), ('six', 6)):
        if k in n: return c
    return 4


def qa_plot(cid, recs, cyl):
    try:
        import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
        from scipy.signal import spectrogram, resample_poly
        fig, ax = plt.subplots(len(recs), 1, figsize=(12, 2.6 * len(recs)), squeeze=False)
        for a, (key, x) in zip(ax[:, 0], recs):
            A = engine.analyse(x, cyl)
            f, t, S = spectrogram(resample_poly(x, 4000, SR), 4000, nperseg=1024, noverlap=900)
            a.pcolormesh(t, f, 10 * np.log10(S + 1e-12), shading='auto', vmin=-120, vmax=-40); a.set_ylim(0, 500)
            if A:
                tt, ff, cc, lab = A['frames']; g = cc > 5
                a.scatter(tt[g], ff[g], s=1, c=np.array(['w', 'r', 'c'])[lab[g]])
            a.set_title(key, fontsize=8)
        plt.tight_layout(); p = os.path.join(CACHE, f'{cid}-qa.png'); plt.savefig(p, dpi=60); return p
    except Exception as e: return f'(no QA picture: {e})'


def do_car(cid, name, cfg, engines, sources, list_only=False):
    cyl = cfg.get('cyl', 4)
    engine.TOP_RPM = cfg.get('top', 7200)  # a motorbike engine revs past 10 000 ("top" in cars.json)
    engine.CONF = cfg.get('conf', 5)
    print(f'{cid} ({name}, {cyl} cyl): searching', ', '.join(cfg['q']))
    found = sorted(((relevance(r, cfg['q'], cfg.get('bike')), r) for r in search(cfg['q'])), key=lambda t: -t[0])
    found = [(s, r) for s, r in found if s > 0.3 and r['key'] not in cfg.get('skip', ())][:8]  # skip: recordings judged wrong by ear
    for s, r in found: print(f"  {s:.2f} {r['dur']:6.1f}s {r['license'][:22]:22} {r['key']:18} {r['title'][:60]}")
    if list_only: return
    scored = []
    for s, r in found:
        try:
            ext = os.path.splitext(r['url'].split('?')[0])[1] or '.mp3'
            x = load(fetch(r['url'], os.path.join(CACHE, r['key'].replace(':', '-') + ext)))
            q = engine.quality([x], cyl)
            scored.append((s * min(1, q / 8) + min(q, 30) / 300, r, x)); print(f"  {r['key']}: {q:.1f} s of clean engine sound")
        except Exception as e: print('  skip', r['key'], e)
    scored.sort(key=lambda t: -t[0])
    picked = scored[:3]
    res = engine.build([x for _, _, x in picked], cyl) if picked else None
    if res:
        meta, segs = res
        buf, loops, pos = [], [], 0
        for k, y, m in segs:
            buf.append(y); loops.append(dict(kind=m['kind'], f=m['f'], s=pos, n=len(y), x=m['x'])); pos += len(y)
        out = np.concatenate(buf); out = out / max(1, np.abs(out).max() / 0.98)
        wavfile.write(os.path.join(MASTERS, f'engine-{cid}.wav'), SR, (out * 32767).astype(np.int16))
        engines[cid] = dict(meta, loops=loops, sources=[r['key'] for _, r, _ in picked])
        for _, r, _ in picked: sources[r['key']] = {k: r[k] for k in ('title', 'creator', 'license', 'url', 'page', 'via')}
        print(f"  built {len(loops)} loops from", ', '.join(r['key'] for _, r, _ in picked))
        print('  QA:', qa_plot(cid, [(r['key'], x) for _, r, x in picked], cyl))
        cfg['source'] = 'Openverse: ' + ', '.join(r['key'] for _, r, _ in picked)
    else:
        like = cfg.get('like') or next((k for k, c in CARS_CFG.items() if not k.startswith('_') and k != cid and c.get('cyl') == cyl and k in engines and 'like' not in engines[k]), None) \
            or next(k for k in engines if 'like' not in engines[k])
        engines[cid] = dict(like=like)
        cfg['source'] = f'nothing usable found, uses the {like} engine'
        print(f'  nothing usable, {cid} borrows the {like} engine (set "like" or better "q" in cars.json and run again)')


if __name__ == '__main__':
    args = sys.argv[1:]
    only = args[args.index('--car') + 1] if '--car' in args else args[args.index('--list') + 1] if '--list' in args else None
    CARS_CFG = jload(os.path.join(HERE, 'cars.json'))
    eng_doc = jload(os.path.join(MASTERS, 'engines.json'))
    engines, sources = eng_doc['engines'], jload(os.path.join(HERE, 'sources.json'), {})
    todo = []
    for cid, name in car_specs():
        if cid not in CARS_CFG:
            words = re.sub(r'[^\w\s-]', ' ', name).split()
            CARS_CFG[cid] = dict(q=[name.lower(), ' '.join(words[:2]).lower(), words[0].lower() + ' engine'], cyl=guess_cyl(name))
            print(f'new car {cid}: added to cars.json with guessed search terms and {CARS_CFG[cid]["cyl"]} cylinders')
        if (only and cid == only) or (not only and cid not in engines): todo.append((cid, name))
    if not todo: print('every car already has an engine sound'); sys.exit(0)
    for cid, name in todo: do_car(cid, name, CARS_CFG[cid], engines, sources, '--list' in args)
    if '--list' in args: sys.exit(0)
    json.dump(CARS_CFG, open(os.path.join(HERE, 'cars.json'), 'w'), indent=1, ensure_ascii=False)
    json.dump(eng_doc, open(os.path.join(MASTERS, 'engines.json'), 'w'), indent=1)
    json.dump(sources, open(os.path.join(HERE, 'sources.json'), 'w'), indent=1, ensure_ascii=False)
    subprocess.run([sys.executable, os.path.join(HERE, 'pack.py')], check=True)
