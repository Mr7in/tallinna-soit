# The game seen straight from above next to the 10 cm orthophoto of the same square, for checking streets against reality.
# Needs `npx vite --port 5173` running and the photo sheets (scripts/paint/fetch-ortho.sh) in OF.
#   python3 scripts/paint/topview.py OUT_PREFIX "E,N,size" ["E,N,size" ...]   (L-EST metres, square side in metres)
# Writes OUT_PREFIX-<i>.jpg: game left, photo right. Software WebGL: a picture takes a minute or two.
import asyncio, os, sys, cv2, numpy as np
from playwright.async_api import async_playwright
OF = os.environ.get( 'OF', '/home/claude/cache/of' )
PREFIX = sys.argv[ 1 ]; SPOTS = [ tuple( map( float, a.split( ',' ) ) ) for a in sys.argv[ 2: ] ]
PX = 900

def photo( E, N, S ):
	out = np.zeros( ( PX, PX, 3 ), np.uint8 )
	x0, y1 = E - S / 2, N + S / 2; m = S / PX
	for ek in range( int( x0 // 1000 ), int( ( x0 + S ) // 1000 ) + 1 ):
		for nk in range( int( ( y1 - S ) // 1000 ), int( y1 // 1000 ) + 1 ):
			f = f'{OF}/{nk - 6000}{ek}.tif'
			if not os.path.exists( f ): continue
			im = cv2.imread( f )
			# output pixel -> sheet pixel
			mx = np.float32( [ [ m / 0.1, 0, ( x0 - ek * 1000 ) / 0.1 ], [ 0, m / 0.1, ( nk * 1000 + 1000 - y1 ) / 0.1 ] ] )
			w = cv2.warpAffine( im, mx, ( PX, PX ), flags = cv2.WARP_INVERSE_MAP | cv2.INTER_AREA, borderValue = ( 0, 0, 0 ) )
			mask = w.sum( 2 ) > 0; out[ mask ] = w[ mask ]
	return out

JS = """async ([E, N, S]) => {
 const g = window.__game; const x = E - 542000, z = 6589000 - N;
 g.freeze = false; g.teleport(E, N);
 const R = g.roads;
 const ready = () => { const c = [...R.chunks.values()].filter(c => Math.abs(c.e0 + 125 - E) < S / 2 + 125 && Math.abs(c.n0 + 125 - N) < S / 2 + 125); return c.length && c.every(c => c.group); };
 for (let k = 0; k < 600 && !ready(); k++) await new Promise(r => setTimeout(r, 200));
 await new Promise(r => setTimeout(r, 4000));
 g.freeze = true;
 const cam = g.camera; cam.fov = 2 * Math.atan(S / 2 / 900) * 180 / Math.PI; cam.aspect = 1; cam.near = 10; cam.far = 3000;
 const y = g.world.height(x, z) + 900; cam.position.set(x, y, z); cam.up.set(0, 0, -1); cam.lookAt(x, y - 10, z); cam.updateProjectionMatrix();
 g.renderer.setSize(900, 900, false); g.renderer.render(g.scene, cam);
 return g.renderer.domElement.toDataURL('image/png');
}"""

async def main():
	async with async_playwright() as p:
		b = await p.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] )
		pg = await b.new_page( viewport = { 'width': 900, 'height': 900 } )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 180 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning)" ): break
		for i in range( 90 ):
			await pg.evaluate( "() => window.__game.startGame()" )
			await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		import base64
		for i, ( E, N, S ) in enumerate( SPOTS ):
			url = await pg.evaluate( JS, [ E, N, S ] )
			game = cv2.imdecode( np.frombuffer( base64.b64decode( url.split( ',' )[ 1 ] ), np.uint8 ), cv2.IMREAD_COLOR )
			game = cv2.resize( game, ( PX, PX ) )
			cv2.imwrite( f'{PREFIX}-{i}.jpg', np.hstack( [ game, photo( E, N, S ) ] ), [ cv2.IMWRITE_JPEG_QUALITY, 88 ] )
			print( 'saved', f'{PREFIX}-{i}.jpg', flush = True )
		await b.close()
asyncio.run( main() )
