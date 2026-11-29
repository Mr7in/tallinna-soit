"""Shared audio helpers: decode, engine pitch tracking, seamless loop warping, MP3 sprites."""
import json, os, subprocess, tempfile, time
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt, resample_poly, medfilt
from scipy.interpolate import CubicSpline

SR = 32000          # every game sound is mono 32 kHz
XFADE = 0.06        # seconds of tail stored after each loop; the game crossfades it into the head
GAP = 0.12          # silence between sprite segments (absorbs MP3 encoder delay)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PUB = os.path.join(ROOT, 'public', 'audio')
CACHE = os.path.join(ROOT, '.cache', 'audio')


def load(path, sr=SR, hp=True):
    """Any file ffmpeg reads -> mono float64 at sr, DC and sub-rumble removed."""
    out = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(out, np.int16).astype(np.float64) / 32768
    return sosfiltfilt(butter(4, 25, 'highpass', fs=sr, output='sos'), x) if hp and len(x) > 100 else x


def rms(y): return float(np.sqrt(np.mean(y ** 2)) + 1e-9)


def fade(y, a=0.004, b=0.08, sr=SR):
    na, nb = max(1, int(sr * a)), max(1, int(sr * b))
    y = y.copy(); y[:na] *= np.linspace(0, 1, na); y[-nb:] *= np.linspace(1, 0, nb) ** 2
    return y


# ---------------- engine pitch (firing frequency) ----------------
def f0_track(x, sr, lo, hi, hop=0.02):
    """Firing frequency per frame between lo..hi Hz with a confidence, smoothed by a Viterbi pass
    (engines change pitch smoothly, octave jumps are expensive)."""
    ds = 4000
    y = resample_poly(x, ds, sr)
    y = sosfiltfilt(butter(4, [18, min(hi * 4.5, 1900)], 'bandpass', fs=ds, output='sos'), y)
    win, nfft, h = int(0.2 * ds), 16384, int(hop * ds)
    cands = np.arange(lo, hi, 0.25)
    w = np.hanning(win)
    frames = range(0, max(1, len(y) - win), h)
    S = []
    for i in frames:
        m = np.abs(np.fft.rfft(y[i:i + win] * w, nfft))
        m = np.log1p(m / (np.median(m) + 1e-9))
        bins = lambda f: np.clip(np.round(f * nfft / ds).astype(int), 0, len(m) - 1)
        # harmonics minus the in-between partials: a pitch an octave too high leaves energy between its harmonics
        s = sum((m[bins(cands * k)] - 0.8 * m[bins(cands * (k - 0.5))]) / k ** 0.3 for k in (1, 2, 3, 4, 5))
        S.append(s / (np.mean(m[:bins(np.array([hi * 5.5]))[0]]) + 1e-9))
    S = np.array(S)
    if not len(S): return np.zeros(0), np.zeros(0), np.zeros(0)
    # Viterbi over candidates: score minus a cost on log-frequency jumps
    lc = np.log(cands)
    step = 6  # coarse transition window (in candidate indices) keeps it fast
    sub = np.arange(0, len(cands), step)
    Ss = S[:, sub]; lcs = lc[sub]
    jump = np.abs(lcs[:, None] - lcs[None, :])
    trans = -40 * jump ** 2 - 25 * (jump > 0.4)
    D = Ss[0].copy(); B = np.zeros(Ss.shape, int)
    for t in range(1, len(Ss)):
        tot = D[:, None] + trans
        B[t] = np.argmax(tot, 0); D = tot[B[t], np.arange(len(sub))] + Ss[t]
    path = np.zeros(len(Ss), int); path[-1] = int(np.argmax(D))
    for t in range(len(Ss) - 1, 0, -1): path[t - 1] = B[t, path[t]]
    # refine each frame inside +-3 candidates of the coarse path
    f = np.zeros(len(S)); conf = np.zeros(len(S))
    for t, p in enumerate(path):
        j0, j1 = max(0, sub[p] - step), min(len(cands), sub[p] + step + 1)
        j = j0 + int(np.argmax(S[t, j0:j1]))
        f[t] = cands[j]; conf[t] = S[t, j]
    times = (np.arange(len(S)) * h + win / 2) / ds
    return times, medfilt(f, 5), conf


def warp(x, f, fT, ncyc, sr=SR):
    """Resample x so its firing frequency f(t) (per sample) becomes the constant fT.
    Returns ncyc whole cycles plus an XFADE tail that is the phase-aligned continuation."""
    phase = np.concatenate([[0], np.cumsum(f[:-1])]) / sr
    L = int(round(ncyc * sr / fT))
    fT = ncyc * sr / L
    X = int(XFADE * sr)
    tau = np.arange(L + X) * fT / sr
    if tau[-1] > phase[-1]: return None, None
    tin = np.interp(tau, phase, np.arange(len(x)))
    return CubicSpline(np.arange(len(x)), x)(tin), fT


def with_tail(loop):
    """A loop that is already seamless: its own head is the tail."""
    X = int(XFADE * SR)
    return np.concatenate([loop, loop[:X]])


# ---------------- sprites ----------------
def write_sprite(name, segs, kbps=96):
    """segs: list of (key, samples, meta). Writes public/audio/<name>.mp3 and returns {key: meta+s,n}."""
    gap = np.zeros(int(GAP * SR))
    buf, index, pos = [gap], {}, len(gap)
    for key, y, meta in segs:
        buf += [y, gap]
        index[key] = dict(meta, s=pos, n=len(y))
        pos += len(y) + len(gap)
    out = np.concatenate(buf)
    out = np.clip(out / max(1, np.abs(out).max() / 0.98), -1, 1)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tf: tmp = tf.name
    wavfile.write(tmp, SR, (out * 32767).astype(np.int16))
    os.makedirs(PUB, exist_ok=True)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', f'{kbps}k',
                    '-ac', '1', '-ar', str(SR), os.path.join(PUB, name + '.mp3')], check=True)
    os.unlink(tmp)
    return index


def fetch(url, dest):
    """Download once into the cache; HTTP errors and error pages raise instead of being cached."""
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 1000 and not open(dest, 'rb').read(15).lower().startswith(b'<!doctype'):
        return dest
    for attempt in range(2):
        r = subprocess.run(['curl', '-sSfL', '-m', '120', '-A', 'TallinnRacingSounds/1.0 (https://tallinn.racing)', '-o', dest, '-w', '%{http_code}', url],
                           capture_output=True, text=True)
        if r.returncode == 0: return dest
        if os.path.exists(dest): os.remove(dest)
        if '429' in r.stdout + r.stderr and attempt == 0: time.sleep(20); continue
        raise RuntimeError(f'download failed ({r.stdout.strip() or r.returncode}): {url}')


def jload(p, d=None):
    try: return json.load(open(p))
    except FileNotFoundError: return d
