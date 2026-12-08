# Drives the game's own data round the walls (vite on :5173): at each place ( "x,z" in game metres; default: the 14 squares
# with the most wall ) every car road within 400 m is rolled at 0.5 m steps:
#   steps   the driving surface jumps by more than 12 cm in half a metre (not at the edge of what is loaded)
#   solid   a wall's slab where a car drives (centre line and 0.9 m to both sides, at bumper height)
# and every wall is looked at from both sides: `face` = the ground does not step where the wall stands (under 30 cm).
#   python3 scripts/walls/check.py [x,z ...]
import asyncio, os, sys, json, math, glob
from playwright.async_api import async_playwright
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
P = sys.argv[ 1: ]
if not P:
	T = []
	for f in glob.glob( ROOT + '/public/walls/w_*.json' ):
		d = json.load( open( f ) ); L = sum( math.hypot( c[ 's' ][ k ] - c[ 's' ][ k + 2 ], c[ 's' ][ k + 1 ] - c[ 's' ][ k + 3 ] ) for c in d.values() for k in range( 0, len( c[ 's' ] ), 5 ) )
		e, n = map( int, os.path.basename( f )[ 2: - 5 ].split( '_' ) ); T.append( ( L, '%d,%d' % ( e * 1000 + 500 - 542000, 6589000 - n * 1000 - 500 ) ) )
	P = [ p for _, p in sorted( T, reverse = True )[ :14 ] ]
JS = """async ( [ x, z ] ) => {
 const g = window.__game, R = g.roads, W = g.world; g.freeze = false; g.teleport( x + 542000, 6589000 - z ); g.loadBudget = 400;
 const ready = () => { const c = [ ...R.chunks.values() ].filter( c => Math.abs( c.e0 + 125 - x - 542000 ) < 525 && Math.abs( c.n0 + 125 - 6589000 + z ) < 525 ); return c.length && c.every( c => c.group ); };
 for ( let k = 0; k < 1500 && ! ready(); k ++ ) await new Promise( r => setTimeout( r, 200 ) );
 await new Promise( r => setTimeout( r, 4000 ) );
 const V3 = g.camera.position.constructor, n = new V3(), o = { ways: 0, steps: [], solid: [], walls: 0, flat: 0, slabs: 0 };
 const inside = ( px, pz ) => Math.abs( px - x ) < 400 && Math.abs( pz - z ) < 400;
 for ( const c of R.chunks.values() ) {
  if ( ! c.data || ! c.group ) continue;
  if ( c.wallRwb ) o.slabs += c.wallRwb.length / 6;
  for ( const w of c.data.w || [] ) {
   if ( w[ 0 ] > 3 || w[ 4 ] ) continue; const f = w[ 7 ], hw = w[ 1 ] / 2; let py = null; o.ways ++;
   for ( let k = 0; k + 3 < f.length; k += 2 ) {
    const L = Math.hypot( f[ k + 2 ] - f[ k ], f[ k + 3 ] - f[ k + 1 ] ), m = Math.max( 1, Math.ceil( L / 0.5 ) ), ux = ( f[ k + 2 ] - f[ k ] ) / ( L || 1 ), uz = ( f[ k + 3 ] - f[ k + 1 ] ) / ( L || 1 );
    for ( let s = 0; s <= m; s ++ ) {
     const px = f[ k ] + ( f[ k + 2 ] - f[ k ] ) * s / m, pz = f[ k + 1 ] + ( f[ k + 3 ] - f[ k + 1 ] ) * s / m;
     if ( ! inside( px, pz ) ) { py = null; continue; }
     const y = W.ground( px, pz, W.height( px, pz ) + 3 );
     if ( py !== null && Math.abs( y - py ) > 0.12 && Math.abs( px / 250 - Math.round( px / 250 ) ) > 0.004 && Math.abs( pz / 250 - Math.round( pz / 250 ) ) > 0.004 ) o.steps.push( [ + px.toFixed( 1 ), + pz.toFixed( 1 ), + ( y - py ).toFixed( 2 ), w[ 12 ] ] );
     py = y;
     for ( const e of [ 0, Math.min( 0.9, hw - 0.6 ), - Math.min( 0.9, hw - 0.6 ) ] ) {
      const qx = px + uz * e, qz = pz - ux * e, cc = R.at( qx, qz );
      if ( ! cc || ! cc.wallRwb ) continue;
      const p = new V3( qx, W.ground( qx, qz, y + 3 ) + 0.6, qz ); let hit = 0;
      for ( let q = 0, B = cc.wallRwb; q < B.length; q += 6 ) { // (only the new walls' slabs)
       if ( p.y < B[ q + 4 ] - 0.6 || p.y > B[ q + 5 ] + 0.3 ) continue;
       const ax = B[ q ], az = B[ q + 1 ], dx = B[ q + 2 ] - ax, dz = B[ q + 3 ] - az, l2 = dx * dx + dz * dz; if ( l2 < 0.01 ) continue;
       const t = ( ( p.x - ax ) * dx + ( p.z - az ) * dz ) / l2; if ( t < 0 || t > 1 ) continue;
       if ( Math.abs( ( ( p.x - ax ) * dz - ( p.z - az ) * dx ) / Math.sqrt( l2 ) ) < 0.7 ) hit = 1;
      }
      if ( hit ) o.solid.push( [ + qx.toFixed( 1 ), + qz.toFixed( 1 ), w[ 12 ], w[ 0 ], e ] );
     }
    }
   }
  }
  if ( c.tw ) for ( let s = 0; s < c.tw.n; s ++ ) {
   const S = c.tw.S, ax = S[ s * 5 ], az = S[ s * 5 + 1 ], bx = S[ s * 5 + 2 ], bz = S[ s * 5 + 3 ], l = Math.hypot( bx - ax, bz - az ) || 1, hx = ( bz - az ) / l, hz = - ( bx - ax ) / l, mx = ( ax + bx ) / 2, mz = ( az + bz ) / 2;
   if ( ! inside( mx, mz ) || R.at( mx, mz ) !== c ) continue;
   o.walls ++; if ( W.height( mx + hx * 0.5, mz + hz * 0.5 ) - W.height( mx - hx * 0.5, mz - hz * 0.5 ) < 0.3 ) o.flat ++;
  }
 }
 o.nsteps = o.steps.length; o.nsolid = o.solid.length; o.steps.sort( ( a, b ) => Math.abs( b[ 2 ] ) - Math.abs( a[ 2 ] ) ); o.steps = o.steps.slice( 0, 8 ); o.solid = o.solid.filter( ( s, i, A ) => ! i || s[ 2 ] !== A[ i - 1 ][ 2 ] ).slice( 0, 12 );
 return o;
}"""
async def main():
	bad = 0
	async with async_playwright() as p:
		b = await p.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] )
		pg = await b.new_page( viewport = { 'width': 480, 'height': 270 } )
		pg.on( 'pageerror', lambda e: print( 'PAGEERROR', e ) )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 240 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }" ): break
		for i in range( 120 ):
			await pg.evaluate( "() => window.__game.startGame()" ); await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		for s in P:
			x, z = map( float, s.split( ',' ) ); r = await pg.evaluate( JS, [ x, z ] )
			print( s, 'ways', r[ 'ways' ], 'walls', r[ 'walls' ], 'slabs', r[ 'slabs' ], '| steps', r[ 'nsteps' ], r[ 'steps' ], '| solid', r[ 'nsolid' ], r[ 'solid' ], '| no step at', r[ 'flat' ], 'segments', flush = True )
			bad += r[ 'nsteps' ] + r[ 'nsolid' ]
		await b.close()
	sys.exit( 1 if bad else 0 )
asyncio.run( main() )
