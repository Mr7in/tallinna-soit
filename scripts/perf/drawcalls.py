# drawcalls.py [x,z,yawDeg ...]  (vite preview / dev server on URL, default :4173): where the draw calls of a frame go.
# Drives nowhere: puts the car at each place, waits for the streets around to load, then counts renderBufferDirect calls of
# one frame by the scene branch they come from (main pass and shadow pass apart) and prints the biggest groups.
import asyncio, os, sys, json
from playwright.async_api import async_playwright
PLACES = sys.argv[1:] or [ 'start' ]
JS = """async ([spec]) => {
 const g = window.__game, R = g.renderer;
 if (spec !== 'start') { const [x, z, yaw] = spec.split(',').map(Number); g.vehicle.place(x, z, yaw * Math.PI / 180); }
 g.loadBudget = 400;
 for (let k = 0; k < (+window.__waitS || 60); k++) await new Promise(r => setTimeout(r, 1000));
 g.loadBudget = 0;
 const roots = new Map();
 for (const k of Object.keys(g)) { let v; try { v = g[k]; } catch { continue; } if (!v || typeof v !== 'object') continue; for (const f of ['group', 'root', 'mesh', 'scene']) if (v[f] && v[f].isObject3D && v[f] !== g.scene) roots.set(v[f], k + (f === 'group' ? '' : '.' + f)); if (v.isObject3D && v !== g.scene) roots.set(v, k); }
 for (const [k, v] of Object.entries(window.__tr || {})) if (v && v.group && v.group.isObject3D) roots.set(v.group, k);
 const name = o => { let p = o, chain = []; while (p && p !== g.scene) { if (roots.has(p)) return roots.get(p) + ':' + (o.name || o.userData.prop || (o.material && (o.material.name || o.material.type)) || o.type) + (o.isInstancedMesh ? '[i]' : ''); chain.push(p); p = p.parent; } const top = chain[chain.length - 1]; return 'scene>' + (top && (top.name || top.type)) + ':' + (o.name || (o.material && (o.material.name || o.material.type)) || o.type); };
 const cnt = {}; let shadow = 0, main = 0;
 const orig = R.renderBufferDirect.bind(R);
 R.renderBufferDirect = (cam, sc, geo, mat, obj, grp) => { const sh = mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial || (mat.name || '').includes('depth'); const k = (sh ? 'SH ' : '') + name(obj); cnt[k] = (cnt[k] || 0) + 1; sh ? shadow++ : main++; return orig(cam, sc, geo, mat, obj, grp); };
 let frames = 0; const ren = R.render; let stris = 0; R.render = function (sc, cam) { const r = ren.call(this, sc, cam); if (sc === g.scene) { frames++; stris += R.info.render.triangles; } return r; };
 await new Promise(r => setTimeout(r, 1500));
 R.renderBufferDirect = orig; R.render = ren;
 for (const k in cnt) cnt[k] = Math.round(cnt[k] / Math.max(1, frames)); main = Math.round(main / Math.max(1, frames)); shadow = Math.round(shadow / Math.max(1, frames));
 const info = R.info.render;
 return { sceneTris: Math.round(stris / Math.max(1, frames)), frames, inMenu: g.inMenu, spawning: g.spawning, paused: g.paused, calls: info.calls, main, shadow, tris: info.triangles, top: Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 40) };
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 720})
        pg.on('pageerror', lambda e: print('PAGEERROR', e))
        await pg.goto(os.environ.get('URL', 'http://127.0.0.1:4173/') + '?notrack')
        for i in range(300):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }"): break
        for i in range(120):
            await pg.evaluate("() => window.__game.startGame()")
            await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        if os.environ.get('TIER'): await pg.evaluate(f"() => window.__game.S && (window.__game.setTier ? window.__game.setTier({os.environ['TIER']}, 'hand') : 0)")
        for s in PLACES:
            r = await pg.evaluate(JS, [s])
            print(s, json.dumps(r, ensure_ascii=False, indent=0), flush=True)
        await b.close()
asyncio.run(main())
