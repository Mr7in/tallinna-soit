# Checks the Lauluväljaku ring in the running game (vite on :5173): every 0.5 m along the lap the game's own surface must be a
# path or a square (asphalt, paving, setts), never grass; it prints the paved width left / right, the biggest height step on
# world.ground(), anything solid at bumper height within 1 m of the line and trees standing on it.   python3 scripts/lauluvaljak/check.py
import asyncio, json
from playwright.async_api import async_playwright
JS = """async () => {
 const g = window.__game, L = window.__tr.lauluvaljak, W = g.world;
 g.freeze = false; g.teleport(3840 + 542000, 6589000 + 890); g.loadBudget = 400;
 for (let k = 0; k < 1200 && L.state !== 2; k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, 15000));
 const D = (await import('/src/lauluvaljak-data.json')).default, P = D.lap.p, n = P.length;
 const out = { state: L.state, grass: [], solid: [], trees: [], step: [0, null], wmin: [99, null], widths: [] };
 const v = new (g.camera.position.constructor)();
 let prev = null;
 for (let i = 0; i < n; i++) {
  const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let t = 0; t < 1; t += 0.5 / l) {
   const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
   const s = W.surface(x, z) % 7; if (!(s === 1 || s === 2 || s === 4)) out.grass.push([Math.round(x), Math.round(z), s]);
   const y = W.ground(x, z, prev === null ? W.height(x, z) + 1 : prev + 0.4);
   if (prev !== null && Math.abs(y - prev) > out.step[0]) out.step = [+Math.abs(y - prev).toFixed(3), [Math.round(x), Math.round(z)]];
   prev = y; v.set(x, y + 0.55, z); if (W.closest(v, 1.0)) out.solid.push([Math.round(x), Math.round(z)]);
  }
  if (i % 5 === 0) { const e = L.edges(i), w = e[0] + e[1]; out.widths.push(+w.toFixed(1)); if (w < out.wmin[0]) out.wmin = [+w.toFixed(1), [Math.round(a[0]), Math.round(a[1])]]; }
 }
 for (let i = 0; i < n; i += 2) for (const t of W.treesNear(P[i][0], P[i][1], 1.2)) if (!t.type) out.trees.push([Math.round(t.x), Math.round(t.z)]);
 const u = a => [...new Set(a.map(JSON.stringify))].map(JSON.parse);
 out.grass = u(out.grass).slice(0, 40); out.solid = u(out.solid).slice(0, 40); out.trees = u(out.trees).slice(0, 40);
 out.track = window.__tr.game.data.tracks.find(t => t.id === 'lauluvaljak') ? 'listed' : 'missing';
 return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 640, 'height': 360})
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        await pg.goto('http://127.0.0.1:5173/?notrack')
        for i in range(300):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()"); await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        print(json.dumps(await pg.evaluate(JS)))
        await b.close()
asyncio.run(main())
