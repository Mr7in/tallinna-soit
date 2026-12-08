# view.py OUT_PREFIX spec...   spec: "x,z,dist,azDeg,elDeg[,dy]" (orbit camera looking at game x,z) or "top:x,z,size"
import asyncio, os, sys, base64
from playwright.async_api import async_playwright
PREFIX = sys.argv[1]; SPECS = sys.argv[2:]
W, H = int(os.environ.get('VW', 1280)), int(os.environ.get('VH', 720))
JS = """async ([spec, W, H]) => {
 const WAITMS = __WAIT__;
 const g = window.__game, R = g.roads, top = spec.startsWith('top:');
 const a = spec.replace('top:', '').split(',').map(Number), x = a[0], z = a[1];
 const S = top ? a[2] : Math.max(300, a[2] * 2);
 g.freeze = false; g.teleport(x + 542000, 6589000 - z);
 g.loadBudget = 400;
 const E = x + 542000, N = 6589000 - z;
 const ready = () => { const c = [...R.chunks.values()].filter(c => Math.abs(c.e0 + 125 - E) < S / 2 + 125 && Math.abs(c.n0 + 125 - N) < S / 2 + 125); return c.length && c.every(c => c.group); };
 for (let k = 0; k < 900 && !ready(); k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, WAITMS));
 for (let k = 0; k < 100; k++) { g.structures.update(x, z); if (g.structures.items.every(it => it.state !== 1)) break; await new Promise(r => setTimeout(r, 200)); }
 g.freeze = true;
 if (g.car) g.car.visible = !!window.__showCar;
 const cam = g.camera, y0 = g.world.height(x, z);
 if (top) { cam.fov = 2 * Math.atan(S / 2 / 900) * 180 / Math.PI; cam.aspect = W / H; cam.near = 10; cam.far = 3000; cam.position.set(x, y0 + 900, z); cam.up.set(0, 0, -1); cam.lookAt(x, y0, z); }
 else { const d = a[2], az = a[3] * Math.PI / 180, el = a[4] * Math.PI / 180, dy = a[5] || 1.2;
  cam.fov = 60; cam.aspect = W / H; cam.near = 0.3; cam.far = 4000; cam.up.set(0, 1, 0);
  cam.position.set(x + Math.sin(az) * Math.cos(el) * d, y0 + dy + Math.sin(el) * d, z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(x, y0 + dy, z); }
 cam.updateProjectionMatrix();
 if (window.__pre) (new Function('g', window.__pre))(g);
 g.renderer.setSize(W, H, false); g.renderer.render(g.scene, cam);
 return g.renderer.domElement.toDataURL('image/jpeg', 0.9);
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': W, 'height': H})
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        pg.on('console', lambda m: print(m.text[5:], flush=True) if m.text.startswith('VIEW ') else None)
        await pg.goto(os.environ.get('URL', 'http://127.0.0.1:5173/') + '?notrack')
        for i in range(240):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()")
            await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        if os.environ.get('TIER'): await pg.evaluate(f"() => window.__game.setTier({os.environ['TIER']}, 'hand')")
        if os.environ.get('PRE'): await pg.evaluate('p => { window.__pre = p }', os.environ['PRE'])
        for i, s in enumerate(SPECS):
            url = await pg.evaluate(JS.replace('__WAIT__', os.environ.get('WAIT', '6000')), [s, W, H])
            open(f'{PREFIX}-{i}.jpg', 'wb').write(base64.b64decode(url.split(',')[1]))
            print('saved', f'{PREFIX}-{i}.jpg', s, flush=True)
        await b.close()
asyncio.run(main())
