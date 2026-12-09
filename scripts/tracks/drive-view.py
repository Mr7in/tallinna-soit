# Drives a lap with a camera and saves what a driver sees, as contact sheets: the way to look at a whole circuit for holes,
# heaps, bad kerbs and things in the road without a GPU.   python3 scripts/tracks/drive-view.py <track id | tabasalu | lauluvaljak> OUT_PREFIX [step m] [from m] [to m]
# A frame taken too soon after the jump shows the ground before the streets have shaped it (banks across the road): NEXT ms
# (default 9000) is the wait at every later frame.
# Env: CAM="back,up,side" (metres behind the point, above the road, to the right; default 7,1.3,0), REV=1 the other way round,
# WAIT ms at the first frame (default 30000). Needs vite on :5173 and public/city. About 20 s a frame on the software renderer.
import asyncio, os, sys, base64, json, math, io
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
tid, PREFIX = sys.argv[1], sys.argv[2]; STEP = float(sys.argv[3]) if len(sys.argv) > 3 else 50
W, H = 800, 450
back, up, side = map(float, os.environ.get('CAM', '7,1.3,0').split(','))
JS = """async ([x, z, y, hx, hz, back, up, side, W, H, wait]) => {
 const g = window.__game, R = g.roads;
 g.freeze = false; g.teleport(x + 542000, 6589000 - z); g.loadBudget = 400;
 const E = x + 542000, N = 6589000 - z, S = 500;
 const ready = () => { const c = [...R.chunks.values()].filter(c => Math.abs(c.e0 + 125 - E) < S / 2 + 125 && Math.abs(c.n0 + 125 - N) < S / 2 + 125); return c.length && c.every(c => c.group); };
 for (let k = 0; k < 900 && !ready(); k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, wait));
 g.freeze = true; if (g.car) g.car.visible = false;
 const cam = g.camera, yy = y === null ? g.world.ground(x, z, g.world.height(x, z) + 3) : y;
 cam.fov = 72; cam.aspect = W / H; cam.near = 0.2; cam.far = 4000; cam.up.set(0, 1, 0);
 cam.position.set(x - hx * back - hz * side, yy + up, z - hz * back + hx * side); cam.lookAt(x + hx * 25, yy + 0.6, z + hz * 25); cam.updateProjectionMatrix();
 g.renderer.setSize(W, H, false); g.renderer.render(g.scene, cam);
 return g.renderer.domElement.toDataURL('image/jpeg', 0.88);
}"""
def lap():
    if tid == 'tabasalu':
        return None
    if os.environ.get('LAP'): # a lap built in the game (gymkhana courses): a json list of x, z, y as sadamTracks gives it
        f = json.load(open(os.environ['LAP']))
        return [(f[i], f[i + 1], f[i + 2]) for i in range(0, len(f), 3)]
    if tid == 'lauluvaljak': # the song grounds' circuit on its own paths (src/lauluvaljak.js): the lap from the data file
        P = json.load(open(os.path.join(ROOT, 'src', 'lauluvaljak-data.json')))['lap']['p']
        return [(p[0], p[1], None) for p in P + P[:1]]
    T = [t for t in json.load(open(os.path.join(ROOT, 'src', 'tracks-data.json'))) + json.load(open(os.path.join(ROOT, 'public', 'city', 'game.json')))['tracks'] if t['id'] == tid][0]; f = T['pts'] # the overlay, then the map's own
    return [(f[i], f[i + 1], f[i + 2]) for i in range(0, len(f), 3)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': W, 'height': H})
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        await pg.goto('http://127.0.0.1:5173/?notrack')
        for i in range(240):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()"); await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        P = lap()
        if P is None: # the kart track's own centre line
            P = await pg.evaluate("async () => { const m = await import('/src/tabasalu-layout.js'); const L = m.layout(); return L.T.P.map(p => [p[0], p[1], null]); }")
        if os.environ.get('REV'): P = P[::-1]
        S = [0]
        for a, c in zip(P, P[1:]): S.append(S[-1] + math.hypot(c[0] - a[0], c[1] - a[1]))
        s0 = float(sys.argv[4]) if len(sys.argv) > 4 else 0; s1 = float(sys.argv[5]) if len(sys.argv) > 5 else S[-1]
        frames = []; s = s0; k = 0; first = True
        while s < s1:
            while k < len(S) - 2 and S[k + 1] < s: k += 1
            a, c = P[k], P[k + 1]; l = S[k + 1] - S[k] or 1; t = (s - S[k]) / l
            j0 = max(0, k - 1); j1 = min(len(P) - 1, k + 2); hx = P[j1][0] - P[j0][0]; hz = P[j1][1] - P[j0][1]; n = math.hypot(hx, hz) or 1
            y = None if a[2] is None else a[2] + (c[2] - a[2]) * t
            url = await pg.evaluate(JS, [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, y, hx / n, hz / n, back, up, side, W, H, int(os.environ.get('WAIT', 30000)) if first else int(os.environ.get('NEXT', 9000))])
            im = Image.open(io.BytesIO(base64.b64decode(url.split(',')[1]))); ImageDraw.Draw(im).text((8, 6), '%d m  (%d, %d)' % (s, a[0], a[1]), (255, 255, 0))
            frames.append(im); first = False; s += STEP; print('frame', len(frames), int(s), flush=True)
        for q in range(0, len(frames), 6):
            sheet = Image.new('RGB', (W * 3, H * 2))
            for i, im in enumerate(frames[q:q + 6]): sheet.paste(im, ((i % 3) * W, (i // 3) * H))
            sheet.save('%s-%02d.jpg' % (PREFIX, q // 6), quality=85); print('saved %s-%02d.jpg' % (PREFIX, q // 6), flush=True)
        await b.close()
asyncio.run(main())
