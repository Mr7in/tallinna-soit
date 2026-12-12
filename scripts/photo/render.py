# Robot 4, step 3: the game drawn from where each street photo was taken (same place, heading, pitch, field of view).
#   python3 scripts/photo/render.py [target ids ...]     (vite on :5173)  -> .cache/photo/game/<image id>.jpg
# The camera stands 2.0 m over the driving surface under the photo's point (Mapillary's cars carry the camera on the roof;
# its own altitude is not reliable), level unless the photo's rotation gives a pitch.
import asyncio, os, sys, json, base64
from playwright.async_api import async_playwright
ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
C = os.path.join( ROOT, '.cache/photo' ); os.makedirs( C + '/game', exist_ok = True )
CAMH = float( os.environ.get( 'CAMH', 2.0 ) )
JS = """async ( [ s, W, H, CAMH ] ) => {
 const THREE_V = window.__game.camera.position.constructor, g = window.__game, R = g.roads, E = s.x + 542000, N = 6589000 - s.z;
 let x = s.x, z = s.z;
 g.freeze = false; g.teleport( E, N ); g.loadBudget = 400;
 const ready = () => { const c = [ ...R.chunks.values() ].filter( c => Math.abs( c.e0 + 125 - E ) < 260 && Math.abs( c.n0 + 125 - N ) < 260 ); return c.length && c.every( c => c.group && c.shaped !== false ); };
 for ( let k = 0; k < 600 && ! ready(); k ++ ) await new Promise( r => setTimeout( r, 200 ) );
 await new Promise( r => setTimeout( r, __WAIT__ ) );
 for ( let k = 0; k < 60; k ++ ) { g.structures.update( x, z ); if ( g.structures.items.every( it => it.state !== 1 ) ) break; await new Promise( r => setTimeout( r, 200 ) ); }
 g.freeze = true;
 // GPS off the carriageway: the nearest street cell, sideways error counting half, asphalt first (src/robot.js snap, keep in step)
 let snapM = 0;
 if ( R.surface( x, z ) % 7 !== 1 ) {
  const hh = s.h * Math.PI / 180, fx = Math.sin( hh ), fz = - Math.cos( hh ); let best = null;
  for ( let r = 1; r <= 12; r ++ ) for ( let k = 0, n = Math.max( 8, Math.round( r * 6 ) ); k < n; k ++ ) {
   const a = k / n * Math.PI * 2, dx = Math.cos( a ) * r, dz = Math.sin( a ) * r, cc = R.surface( s.x + dx, s.z + dz ) % 7, cost = Math.abs( dx * fx + dz * fz ) + Math.abs( dx * fz - dz * fx ) * 0.5 + ( cc === 1 ? 0 : 6 );
   if ( cc && ( ! best || cost < best.c ) ) best = { x: s.x + dx, z: s.z + dz, c: cost, m: r };
  }
  if ( best ) { x = best.x; z = best.z; snapM = best.m; }
 }
 // the player's car stands where the photo was taken: out of the picture
 const co = g.car && ( g.car.isObject3D ? g.car : g.car.group || g.car.root || g.car.mesh || g.car.body );
 if ( co && co.isObject3D ) co.visible = false;
 // anything else standing right on the camera's spot (the car's shadow, its wheels' group)
 const P = new THREE_V();
 for ( const o of g.scene.children ) { if ( o === g.camera || ! o.isObject3D ) continue; o.getWorldPosition( P ); if ( Math.hypot( P.x - x, P.z - z ) < 3 && o.children.length < 80 && ! o.isLight ) o.visible = false; }
 const cam = g.camera, y = ( s.top ? g.world.ground( x, z, 1e4 ) : g.world.ground( x, z, g.world.height( x, z ) + 2 ) ) + CAMH, h = s.h * Math.PI / 180, p = ( s.pitch || 0 ) * Math.PI / 180;
 cam.fov = 2 * Math.atan( H / Math.max( W, H ) / 2 / s.f ) * 180 / Math.PI * ( Math.max( W, H ) / W >= 1 ? 1 : 1 );
 cam.aspect = W / H; cam.near = 0.3; cam.far = 3000; cam.up.set( 0, 1, 0 ); cam.position.set( x, y, z );
 cam.lookAt( x + Math.sin( h ) * Math.cos( p ) * 10, y + Math.sin( p ) * 10, z - Math.cos( h ) * Math.cos( p ) * 10 );
 cam.updateProjectionMatrix();
 g.renderer.setSize( W, H, false ); g.renderer.render( g.scene, cam );
 // read the canvas in the same task as the render: after an await the drawing buffer is cleared
 const shot = g.renderer.domElement.toDataURL( 'image/jpeg', 0.88 );
 // what stands over the camera: a roof or slab within 25 m means the photo's spot is inside (or under) something in the game
 const T3 = await import( '/node_modules/three/build/three.module.js' ), rc = new T3.Raycaster( cam.position.clone(), new T3.Vector3( 0, 1, 0 ), 0.5, 25 );
 let hits = [];
 for ( const o of g.scene.children ) { if ( ! o.visible || o.isLight || o === g.camera ) continue; try { hits.push( ...rc.intersectObject( o, true ) ); } catch ( e ) {} }
 hits.sort( ( a, b ) => a.distance - b.distance );
 const hit = hits.find( h => h.object.visible && h.object.isMesh && ! h.object.isInstancedMesh && h.object.layers.mask & 1 );
 let br = null; if ( hit ) { let p = []; for ( let o = hit.object; o && o !== g.scene; o = o.parent ) p.push( o.name || o.type ); br = p.reverse().slice( 0, 3 ).join( '/' ); }
 return { url: shot, over: hit ? +hit.distance.toFixed( 2 ) : null, overWhat: br, snap: snapM };
}"""
def under( c ):
	m = f"{C}/game/{c['img']}.json"
	if not os.path.exists( m ) or os.path.exists( f"{C}/game/{c['img']}_top.jpg" ): return False
	o = json.load( open( m ) ); return o[ 'over' ] is not None and o[ 'over' ] < 12
async def main():
	S = json.load( open( C + '/shots.json' ) )
	want = set( sys.argv[ 1: ] )
	todo = [ c for k, v in S.items() if not want or k in want for c in v if not os.path.exists( f"{C}/game/{c['img']}.jpg" ) or os.environ.get( 'FORCE' ) or ( os.environ.get( 'TOPS' ) and under( c ) ) ]
	print( len( todo ), 'to draw', flush = True )
	if not todo: return
	async with async_playwright() as pw:
		b = await pw.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] )
		pg = await b.new_page( viewport = { 'width': 1024, 'height': 768 } )
		pg.on( 'pageerror', lambda e: print( 'PAGEERROR', e ) )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 240 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }" ): break
		for i in range( 120 ):
			await pg.evaluate( "() => window.__game.startGame()" ); await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		# near the last place: the next photo of the same target needs no new chunks
		todo.sort( key = lambda c: ( round( c[ 'x' ] / 300 ), round( c[ 'z' ] / 300 ) ) )
		for c in todo:
			W = 1024; H = round( 1024 * c[ 'hgt' ] / c[ 'w' ] )
			try: res = await pg.evaluate( JS.replace( '__WAIT__', os.environ.get( 'WAIT', '12000' ) ), [ c, W, H, CAMH ] )
			except Exception as e: print( 'failed', c[ 'img' ], e ); continue
			open( f"{C}/game/{c['img']}.jpg", 'wb' ).write( base64.b64decode( res[ 'url' ].split( ',' )[ 1 ] ) )
			meta = { 'over': res[ 'over' ], 'overWhat': res[ 'overWhat' ], 'snap': res.get( 'snap', 0 ) }
			# a slab over the camera may mean the photo was taken ON that deck: draw it again from the top surface and keep both;
			# compare.py takes the one closer to the photo
			if res[ 'over' ] is not None and res[ 'over' ] < 12 and not c.get( 'top' ):
				try:
					r2 = await pg.evaluate( JS.replace( '__WAIT__', '500' ), [ { **c, 'top': 1 }, W, H, CAMH ] )
					open( f"{C}/game/{c['img']}_top.jpg", 'wb' ).write( base64.b64decode( r2[ 'url' ].split( ',' )[ 1 ] ) ); meta[ 'top' ] = { 'over': r2[ 'over' ], 'overWhat': r2[ 'overWhat' ] }
				except Exception as e: print( 'top failed', c[ 'img' ], e )
			json.dump( meta, open( f"{C}/game/{c['img']}.json", 'w' ) )
			print( 'drawn', c[ 'img' ], flush = True )
		await b.close()
asyncio.run( main() )
