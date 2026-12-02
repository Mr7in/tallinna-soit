# The game from the driver's seat at given spots, to check road paint the way a player sees it (the top view hides jitter).
# Needs `npx vite --port 5173 --host 127.0.0.1` running.
#   python3 scripts/paint/drivecam.py OUT_PREFIX "E,N,bearing_deg[,height_m]" ...   (L-EST metres, bearing clockwise from north)
# Writes OUT_PREFIX-<i>.jpg (1280x720, fov 70). Software WebGL: a minute or two a picture.
import asyncio, os, sys, base64
from playwright.async_api import async_playwright
PREFIX = sys.argv[ 1 ]; SPOTS = [ tuple( map( float, a.split( ',' ) ) ) for a in sys.argv[ 2: ] ]
JS = """async ([E, N, B, H]) => {
 const g = window.__game; const x = E - 542000, z = 6589000 - N;
 g.freeze = false; g.teleport(E, N);
 const R = g.roads;
 const ready = () => { const c = [...R.chunks.values()].filter(c => Math.abs(c.e0 + 125 - E) < 200 && Math.abs(c.n0 + 125 - N) < 200); return c.length && c.every(c => c.group); };
 for (let k = 0; k < 900 && !ready(); k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, 4000));
 g.freeze = true;
 const b = B * Math.PI / 180, dx = Math.sin(b), dz = -Math.cos(b);
 const cam = g.camera; cam.fov = 70; cam.aspect = 16 / 9; cam.near = 0.1; cam.far = 1500; cam.up.set(0, 1, 0);
 const y = g.world.height(x, z) + H; cam.position.set(x, y, z); cam.lookAt(x + dx * 30, y - H * 0.75, z + dz * 30); cam.updateProjectionMatrix();
 g.renderer.setSize(1280, 720, false); g.renderer.render(g.scene, cam);
 return g.renderer.domElement.toDataURL('image/jpeg', 0.9);
}"""
async def main():
	async with async_playwright() as p:
		b = await p.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] )
		pg = await b.new_page( viewport = { 'width': 1280, 'height': 720 } )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 180 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning)" ): break
		for i in range( 90 ):
			await pg.evaluate( "() => window.__game.startGame()" )
			await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		for i, s in enumerate( SPOTS ):
			E, N, B = s[ :3 ]; H = s[ 3 ] if len( s ) > 3 else 1.3
			url = await pg.evaluate( JS, [ E, N, B, H ] )
			open( f'{PREFIX}-{i}.jpg', 'wb' ).write( base64.b64decode( url.split( ',' )[ 1 ] ) )
			print( 'saved', f'{PREFIX}-{i}.jpg', flush = True )
		await b.close()
asyncio.run( main() )
