import asyncio, json, sys
from playwright.async_api import async_playwright
chain = json.load(open('scripts/jolt-route/sopruse.json'))
LEN = float(sys.argv[1]) if len(sys.argv)>1 else 2000
JS = """async ([chain, s0, s1]) => {
 const g = window.__game, v = g.vehicle, w = g.world, R = g.roads;
 const P = chain.map(([x,z])=>({x,z})); const cum=[0]; for (let i=1;i<P.length;i++) cum.push(cum[i-1]+Math.hypot(P[i].x-P[i-1].x,P[i].z-P[i-1].z));
 const at = s => { let i=1; while (i<P.length-1 && cum[i]<s) i++; const f=(s-cum[i-1])/(cum[i]-cum[i-1]||1); return {x:P[i-1].x+(P[i].x-P[i-1].x)*f, z:P[i-1].z+(P[i].z-P[i-1].z)*f, dx:(P[i].x-P[i-1].x)/(cum[i]-cum[i-1]), dz:(P[i].z-P[i-1].z)/(cum[i]-cum[i-1])}; };
 const mid = at((s0+s1)/2); v.place(mid.x, mid.z, 0); v.vel.set(0,0,0);
 const ok = () => { for (const s of [s0, (s0+s1)/2, s1]) { const p = at(s); for (const l of [-14,0,14]) if (!R.at(p.x - p.dz*l, p.z + p.dx*l)) return false; } return true; };
 for (let k=0;k<300 && !ok();k++) await new Promise(r=>setTimeout(r,100));
 await new Promise(r=>setTimeout(r,1500));
 const rows=[]; let yref = w.ground(at(s0).x, at(s0).z, 1e4);
 for (let s=s0; s<s1; s+=0.5) { const p = at(s); const yc = w.ground(p.x,p.z,yref+2); yref = yc; const row=[];
   for (let l=-12; l<=12.001; l+=0.25) { const x = p.x - p.dz*l, z = p.z + p.dx*l; row.push(Math.round(w.ground(x,z,yc+2)*1000), w.surface(x,z)); }
   rows.push(row); }
 return { ok: ok(), rows };
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':320,'height':200})
        await pg.goto('http://localhost:4173/?notrack')
        for i in range(120):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("() => !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning)"): break
        for i in range(90):
            await pg.evaluate("() => window.__game.startGame()")
            await pg.wait_for_timeout(1000)
            if not await pg.evaluate("() => window.__game.inMenu || !!window.__game.spawning"): break
        allrows=[]
        s=0
        while s < LEN:
            r = await pg.evaluate(JS, [chain, s, s+100])
            print(s, r['ok'], len(r['rows']), flush=True)
            allrows += r['rows']; s += 100
        json.dump({'chain':chain,'ds':0.5,'dl':0.25,'l0':-12,'rows':allrows}, open('.cache/band.json','w'))
        await b.close()
asyncio.run(main())
