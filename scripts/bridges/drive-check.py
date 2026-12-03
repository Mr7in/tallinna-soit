# check.py "x,z[,radius]" ...  : at each place, (1) every car road on the ground under or near a deck is driven along in every
# lane: nothing may stand in the way (piers, abutments, parapets, a low deck); (2) every deck and 60 m of road straight on at both
# ends is driven over at 0.5 m steps: no step in the surface, no hole.
import asyncio, os, sys, json
from playwright.async_api import async_playwright
JS = r"""async ([x, z, R]) => {
 const g = window.__game, W = g.world, RD = g.roads, THREE_V = g.vehicle.pos.constructor;
 g.loadBudget = 400; g.freeze = false; g.teleport(x + 542000, 6589000 - z);
 const E = x + 542000, N = 6589000 - z;
 const need = () => [...RD.chunks.values()].filter(c => Math.abs(c.e0 + 125 - E) < R + 125 && Math.abs(c.n0 + 125 - N) < R + 125);
 for (let k = 0; k < 900; k++) { const c = need(); if (c.length && c.every(c => c.group)) break; await new Promise(r => setTimeout(r, 200)); }
 await new Promise(r => setTimeout(r, 3000));
 for (let k = 0; k < 150; k++) { g.structures.update(x, z); if (g.structures.items.every(it => it.state !== 1)) break; await new Promise(r => setTimeout(r, 200)); }
 g.freeze = true;
 const out = { blocked: [], steps: [], holes: [], decks: 0, under: 0, low: [] };
 const p = new THREE_V(), n = new THREE_V();
 const chunks = need();
 // decks in the area (road decks from the chunk data, railway viaducts from their outlines)
 const deckPts = [];
 for (const c of chunks) for (const w of c.data.w || []) if (w[4] === 1 && w[0] <= 3) { const f = w[7]; for (let k = 0; k < f.length; k += 2) deckPts.push([f[k], f[k + 1]]); }
 for (const it of g.structures.items) if (Math.hypot(it.cx - x, it.cz - z) < R + 100) for (const q of it.b.o) deckPts.push(q);
 const nearDeck = (px, pz, d) => deckPts.some(q => Math.abs(q[0] - px) < d && Math.abs(q[1] - pz) < d);
 // (1) under the decks
 for (const c of chunks) for (const w of c.data.w || []) {
  if (w[4] !== 0 || w[0] > 2 || !w[9]) continue;
  const f = w[7], hw = w[1] / 2;
  for (let k = 0; k + 3 < f.length; k += 2) {
   const ax = f[k], az = f[k + 1], bx = f[k + 2], bz = f[k + 3], l = Math.hypot(bx - ax, bz - az) || 1;
   if (!nearDeck((ax + bx) / 2, (az + bz) / 2, 45)) continue;
   out.under++;
   const nx = (bz - az) / l, nz = -(bx - ax) / l;
   for (let s = 0; s < l; s += 1) for (let o = -Math.max(0, hw - 1.3); o <= Math.max(0, hw - 1.3) + 0.01; o += 1.2) {
    const px = ax + (bx - ax) * s / l + nx * o, pz = az + (bz - az) * s / l + nz * o;
    const y = W.ground(px, pz, W.height(px, pz) + 1);
    p.set(px, y + 0.75, pz);
    const hit = W.closest(p, 0.7); const bar = RD.barrier(p, n); const ceil = RD.ceiling(px, pz, y + 0.5) - y;
    let st = -1; const tmp = {};
    g.structures.items.forEach((it, i) => { if (it.bvh && it.box.distanceToPoint(p) < 0.7) { const h = it.bvh.closestPointToPoint(p, tmp, 0, 0.7); if (h && h.distance < 0.7) st = i; } });
    if (st >= 0) out.blocked.push([Math.round(px), Math.round(pz), 'viaduct' + st]);
    else if (hit) out.blocked.push([Math.round(px), Math.round(pz), 'building']);
    else if (bar > 0.05) out.blocked.push([Math.round(px), Math.round(pz), 'barrier']);
    else if (ceil < 3.2) out.low.push([Math.round(px), Math.round(pz), +ceil.toFixed(1)]);
   }
  }
 }
 // (2) over the decks
 for (const c of chunks) for (const w of c.data.w || []) {
  if (w[4] !== 1 || w[0] > 3 || w[10]) continue;
  out.decks++;
  const f = w[7], ys = w[9], pts = [];
  for (let k = 0; k < f.length; k += 2) pts.push([f[k], f[k + 1], ys[k / 2]]);
  let prev = null;
  for (let k = 0; k + 1 < pts.length; k++) {
   const a = pts[k], b = pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
   for (let s = 0; s < l; s += 0.5) {
    const px = a[0] + (b[0] - a[0]) * s / l, pz = a[1] + (b[1] - a[1]) * s / l, yr = a[2] + (b[2] - a[2]) * s / l;
    const y = RD.driveY(px, pz, yr + 0.5);
    if (y === null || Math.abs(y - yr) > 0.6) { out.holes.push([Math.round(px), Math.round(pz), y === null ? null : +(y - yr).toFixed(2)]); prev = null; continue; }
    if (prev !== null && Math.abs(y - prev - (b[2] - a[2]) * 0.5 / l) > 0.07) out.steps.push([Math.round(px), Math.round(pz), +(y - prev).toFixed(2)]);
    prev = y;
   }
  }
 }
 const uniq = A => { const S = new Map(); for (const q of A) S.set(Math.round(q[0] / 3) + ',' + Math.round(q[1] / 3) + ',' + (typeof q[2] === 'string' ? q[2] : ''), q); return [...S.values()]; };
 out.blocked = uniq(out.blocked); out.steps = uniq(out.steps); out.holes = uniq(out.holes); out.low = uniq(out.low);
 return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 320, 'height': 200})
        pg.on('pageerror', lambda e: print('PAGEERROR', str(e)[:300]))
        await pg.goto(os.environ.get('URL', 'http://127.0.0.1:5173/') + '?notrack')
        for i in range(240):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()")
            await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        res = {}
        for s in sys.argv[1:]:
            a = [float(v) for v in s.split(',')]
            r = await pg.evaluate(JS, [a[0], a[1], a[2] if len(a) > 2 else 200])
            res[s] = r
            print(s, 'decks', r['decks'], 'road pieces under', r['under'], '| blocked', len(r['blocked']), r['blocked'][:14], '| low', len(r['low']), r['low'][:6], '| steps', len(r['steps']), r['steps'][:10], '| holes', len(r['holes']), r['holes'][:10], flush=True)
        json.dump(res, open(os.environ.get('OUT', '.cache/bridge-check.json'), 'w'))
        await b.close()
asyncio.run(main())
