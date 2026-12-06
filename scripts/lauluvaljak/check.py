# Drives the Lauluväljaku ring on the game's own ground hooks (vite on :5173): every 0.5 m on three lines (the middle and 3 m either
# side) it asks world.ground() and world.surface(), and world.closest() at bumper height. Prints the biggest step between two samples,
# where something solid stands on the asphalt, and where the surface is not asphalt.   python3 scripts/lauluvaljak/check.py
import asyncio, json
from playwright.async_api import async_playwright
JS = """async () => {
 const g = window.__game, L = window.__tr.lauluvaljak, W = g.world;
 g.freeze = false; g.teleport(3835 + 542000, 6589000 + 900); g.loadBudget = 400;
 for (let k = 0; k < 900 && L.state !== 2; k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, 20000));
 const D = (await import('/src/lauluvaljak-data.json')).default, P = D.lap.p, n = P.length;
 const out = { steps: [], solid: [], surf: [], state: L.state };
 const v = new (g.camera.position.constructor)();
 for (const off of [ -3, 0, 3 ]) {
  let prev = null, worst = 0, at = null;
  for (let i = 0; i <= n; i++) {
   const a = P[i % n], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
   for (let t = 0; t < 1; t += 0.5 / l) {
    const x = a[0] + dx * t + dz / l * off, z = a[1] + dz * t - dx / l * off;
    const y = W.ground(x, z, prev === null ? W.height(x, z) + 1 : prev + 0.4);
    if (prev !== null && Math.abs(y - prev) > worst) { worst = Math.abs(y - prev); at = [Math.round(x), Math.round(z)]; }
    prev = y;
    v.set(x, y + 0.55, z); const c = W.closest(v, 0.7);
    if (c) out.solid.push([off, Math.round(x), Math.round(z)]);
    if (W.surface(x, z) % 7 !== 1) out.surf.push([off, Math.round(x), Math.round(z), W.surface(x, z)]);
   }
  }
  out.steps.push([off, +worst.toFixed(3), at]);
 }
 out.solid = out.solid.filter((s, i) => i % 4 === 0).slice(0, 40); out.surf = out.surf.slice(0, 20);
 return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 640, 'height': 360})
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        await pg.goto('http://127.0.0.1:5173/?notrack')
        for i in range(240):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()"); await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        print(json.dumps(await pg.evaluate(JS)))
        await b.close()
asyncio.run(main())
