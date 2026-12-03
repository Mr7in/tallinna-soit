"""Cut one or more engine recordings into pitch-flattened, seamless loops at several engine speeds
(idle, on-throttle and off-throttle sets), automatically. Used for new cars by find_sounds.py."""
import numpy as np
from lib import SR, f0_track, warp, rms, XFADE

IDLE_RPM, TOP_RPM = 850, 7200
CONF = 5  # pitch confidence a frame needs to count (find_sounds may lower it for noisy stage recordings)


def analyse(x, cyl):
    """Per-sample firing frequency, confidence and an on/off label."""
    fI = IDLE_RPM / 60 * cyl / 2
    lo, hi = fI * 0.7, TOP_RPM / 60 * cyl / 2 * 1.1
    t, f, c = f0_track(x, SR, lo, hi)
    if len(t) < 10: return None
    # loudness and pitch slope per frame
    hop = int(0.02 * SR)
    e = np.array([rms(x[int(tt * SR) - hop:int(tt * SR) + hop]) if tt * SR > hop else 0 for tt in t])
    lf = np.log(np.maximum(f, 1))
    k = 7
    d = np.gradient(np.convolve(lf, np.ones(k) / k, 'same'), t)
    loud = e / (np.median(e[c > CONF]) if np.any(c > CONF) else np.median(e) + 1e-9)
    lab = np.where(d < -0.25, 2, np.where(loud > 0.7, 1, 0))  # 2 off (falling), 1 on (loud, steady/rising), 0 other
    n = len(x)
    ts = np.arange(n) / SR
    return dict(fI=fI, f=np.interp(ts, t, f), conf=np.interp(ts, t, c), lab=np.interp(ts, t, lab).round().astype(int),
                frames=(t, f, c, lab))


def windows(A, fT, tol, kind, minlen):
    f, ok = A['f'], (A['conf'] > CONF)
    if kind == 'idle': ok &= (f < A['fI'] * 1.45)
    elif kind == 'low': pass  # any steady stretch at this pitch (recordings without an idle: rally stages, passbys)
    else: ok &= (A['lab'] == (1 if kind == 'on' else 2))
    ok &= (f >= fT / tol) & (f <= fT * tol)
    best, i, n = None, 0, len(ok)
    idx = np.flatnonzero(np.diff(np.concatenate([[0], ok.astype(np.int8), [0]])))
    for a, b in zip(idx[::2], idx[1::2]):
        if b - a >= minlen and (best is None or b - a > best[1] - best[0]): best = (a, b)
    return best


def build(recs, cyl):
    """recs: list of float arrays at SR. Returns (meta, segments) or None if the recordings are not usable."""
    As = [(x, analyse(x, cyl)) for x in recs]
    As = [(x, A) for x, A in As if A]
    if not As: return None
    loops = []
    # idle: longest steady stretch near idle
    best = None
    for x, A in As:
        w = windows(A, np.median(A['f'][A['f'] < A['fI'] * 1.45]) if np.any(A['f'] < A['fI'] * 1.45) else A['fI'], 1.15, 'idle', int(SR * 0.8))
        if w and (best is None or w[1] - w[0] > best[2][1] - best[2][0]): best = (x, A, w)
    if not best:
        # no idle in the recording (a car flat out on a stage): the lowest steady stretch stands in for it
        for x, A in As:
            ok = A['conf'] > CONF
            if not np.any(ok): continue
            fL = float(np.percentile(A['f'][ok], 8))
            w = windows(A, fL, 1.15, 'low', int(SR * 0.5))
            if w and (best is None or w[1] - w[0] > best[2][1] - best[2][0]): best = (x, A, w)
    if not best: return None
    x, A, (a, b) = best
    fI = float(np.median(A['f'][a:b]))
    nc = int(min(2.0, (b - a) / SR * 0.7) * fI)
    y, fo = warp(x[a:b], A['f'][a:b], fI, nc)
    if y is None: return None
    loops.append(dict(kind='idle', f=fo, y=y))
    fmax = max(np.percentile(A['f'][A['conf'] > CONF], 97) for x, A in As if np.any(A['conf'] > CONF))
    grid, g = [], fI * 1.22
    while g < fmax * 1.02: grid.append(g); g *= 1.22
    for kind in ('on', 'off'):
        for fT in grid:
            cand = None
            for x, A in As:
                for tol in (1.1, 1.2):
                    w = windows(A, fT, tol, kind, int(SR * 6 / fT))
                    if w:
                        cyc = np.sum(A['f'][w[0]:w[1]]) / SR / tol
                        if not cand or cyc > cand[0]: cand = (cyc, x, A, w)
                        break
            if not cand: continue
            cyc, x, A, (a, b) = cand
            nc = int(min(cyc * 0.78, fT * 0.9))
            if nc < 5: continue
            y, fo = warp(x[a:b], A['f'][a:b], fT, nc)
            if y is not None: loops.append(dict(kind=kind, f=fo, y=y))
    on = [l for l in loops if l['kind'] == 'on']
    off = [l for l in loops if l['kind'] == 'off']
    if len(on) < 3 or not off: return None
    X = int(XFADE * SR)
    for l in loops: l['y'] = l['y'] / rms(l['y'][:-X]) * 0.16
    meta = dict(sr=SR, fIdle=round(fI, 3), fTop=round(float(fmax), 3))
    return meta, [(f"{l['kind']}{i}", l['y'], dict(kind=l['kind'], f=round(l['f'], 3), x=X)) for i, l in enumerate(loops)]


def quality(recs, cyl):
    """How much clean, trackable engine sound a recording holds (seconds of confident pitch)."""
    tot = 0
    for x in recs:
        A = analyse(x, cyl)
        if A: tot += float(np.mean(A['conf'] > CONF)) * len(x) / SR
    return tot
