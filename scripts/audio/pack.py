"""Pack every game sound into as few, small files as possible (Cloudflare allows 20 000 files per deploy):
  public/audio/fx.mp3            all effects in one sprite
  public/audio/engine-<id>.mp3   one sprite per car
  public/audio/audio.json        where each sound sits inside the sprites
Loops are stored with a short tail; the game crossfades it into the head, so they stay seamless even though
MP3 adds a few ms of encoder delay. Also rewrites the sound section of CREDITS.md from sources.json.
Run: python3 scripts/audio/pack.py"""
import json, os, re, glob
import numpy as np
from scipy.signal import butter, sosfiltfilt
from lib import SR, XFADE, PUB, CACHE, ROOT, load, fade, rms, with_tail, write_sprite, fetch, jload

HERE = os.path.dirname(os.path.abspath(__file__))
MASTERS = os.path.join(HERE, 'masters')


def source(key, sources):
    kind, ref = key.split(':', 1)
    if kind == 'master': return load(os.path.join(MASTERS, ref), hp=False)
    s = sources[key]
    ext = os.path.splitext(s['url'].split('?')[0])[1] or '.mp3'
    return load(fetch(s['url'], os.path.join(CACHE, key.replace(':', '-') + ext)))


def fx_segments(sources, sprite='fx'):
    spec = {k: v for k, v in jload(os.path.join(HERE, 'fx.json')).items() if not k.startswith('_')}
    segs = []
    X = int(XFADE * SR)
    for name, c in spec.items():
        if c.get('sprite', 'fx') != sprite: continue
        x = source(c['src'], sources)
        # 'hp' (Hz): keep only what lies above it (the turbo's whistle and air out of a dyno recording, a blow-off without
        # the cabin's rumble)
        if c.get('hp'): x = sosfiltfilt(butter(6, c['hp'], 'highpass', fs=SR, output='sos'), x)
        a = int(c.get('t0', 0) * SR); b = int(c['t1'] * SR) if 't1' in c else len(x)
        if c.get('loop'):
            y = x[a:min(len(x), b + X)]
            y = y / (np.abs(y).max() + 1e-9) * c.get('gain', 0.9)
            segs.append((name, y, dict(x=X, loop=True)))
        else:
            y = fade(x[a:b], 0.002, c.get('fade', 0.08)) if 't1' in c or 't0' in c else x
            y = y / (np.abs(y).max() + 1e-9) * c.get('gain', 0.9)
            segs.append((name, y, {}))
    return segs


def engine_segments(cid, e):
    x = load(os.path.join(MASTERS, f'engine-{cid}.wav'), hp=False)  # filtering would smear the loop seams
    segs = []
    for i, L in enumerate(e['loops']):
        y = x[L['s']:L['s'] + L['n']]
        if not L.get('x'): y = with_tail(y)  # legacy masters hold plain seamless loops
        segs.append((f"{L['kind']}{i}", y, dict(kind=L['kind'], f=L['f'], x=L.get('x') or int(XFADE * SR))))
    return segs


def credits(sources, used):
    lines = ['<!-- sounds:start (written by scripts/audio/pack.py) -->',
             '- Sound effects and engines found through Openverse (https://openverse.org), Freesound and Wikimedia Commons:']
    for k in sorted(used):
        s = sources.get(k)
        if s: lines.append(f"  - \"{s['title']}\" by {s['creator']} ({s['license']}), {s['page']}")
    lines.append('<!-- sounds:end -->')
    p = os.path.join(ROOT, 'CREDITS.md')
    txt = open(p).read()
    block = '\n'.join(lines)
    if '<!-- sounds:start' in txt: txt = re.sub(r'<!-- sounds:start.*?<!-- sounds:end -->', block, txt, flags=re.S)
    else: txt = txt.rstrip() + '\n' + block + '\n'
    open(p, 'w').write(txt)


if __name__ == '__main__':
    sources = jload(os.path.join(HERE, 'sources.json'), {})
    engines = jload(os.path.join(MASTERS, 'engines.json'))['engines']
    for old in glob.glob(os.path.join(PUB, '*')):
        if not old.endswith('.json'): os.remove(old)
    used = {c['src'] for k, c in jload(os.path.join(HERE, 'fx.json')).items() if not k.startswith('_') and c['src'] in sources}
    fx = write_sprite('fx', fx_segments(sources), 96)
    amb = write_sprite('amb', fx_segments(sources, 'amb'), 64)  # ambience: long loops, its own file, loaded after the start
    out = dict(fx=dict(file='fx.mp3', sr=SR, seg=fx), amb=dict(file='amb.mp3', sr=SR, seg=amb), pops=[k for k in fx if k.startswith('pop')], engines={})
    for cid, e in engines.items():
        if 'like' in e: continue
        idx = write_sprite('engine-' + cid, engine_segments(cid, e), 112)
        out['engines'][cid] = dict(file=f'engine-{cid}.mp3', sr=SR, fIdle=e['fIdle'], fTop=e['fTop'],
                                   loops=[dict(v, key=k) for k, v in idx.items()])
        used.update(e.get('sources', []))
    for cid, e in engines.items():  # cars with no recording of their own share another car's engine file
        if 'like' in e: out['engines'][cid] = out['engines'][e['like']]
    json.dump(out, open(os.path.join(PUB, 'audio.json'), 'w'), separators=(',', ':'))
    credits(sources, used)
    files = sorted(os.listdir(PUB))
    print(len(files), 'files,', round(sum(os.path.getsize(os.path.join(PUB, f)) for f in files) / 1024), 'KB:', ', '.join(files))
