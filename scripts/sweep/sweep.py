# Map sweep: the robot that drives the whole map and lists what is broken. One headless Chrome page (vite on :5173 or
# URL=...), the map cut into 750 m tiles (3 x 3 street chunks), every tile run through scripts/sweep/probe.js. Each tile's
# result goes to .cache/sweep/tiles/<tx>_<ty>.json, so a stopped run carries on where it was (FORCE=1 runs them again).
#   python3 scripts/sweep/sweep.py                 all tiles with streets, nearest to Kristiine first
#   python3 scripts/sweep/sweep.py x,z [x,z ...]   only the tiles holding these game points
#   LIMIT=40 MINUTES=9 DROPS=6                     tiles at most / stop after so many minutes / physics drops a tile
# Then: node scripts/sweep/report.mjs  (issues grouped into clusters, .cache/sweep/report.html, issues.json)
import asyncio, os, sys, json, time, math, glob
from playwright.async_api import async_playwright
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
OUT = os.path.join( ROOT, '.cache', 'sweep', 'tiles' ); os.makedirs( OUT, exist_ok = True )
EX = json.load( open( ROOT + '/public/city/extra.json' ) ); MAN = json.load( open( ROOT + '/public/city/manifest.json' ) )
GE, GN, CH = MAN[ 'gridE' ], MAN[ 'gridN' ], MAN[ 'chunk' ]
T = 3  # chunks a tile side
tiles = {}
for cx, cy in EX[ 'osmChunks' ]: tiles.setdefault( ( cx // T, cy // T ), [] ).append( ( cx, cy ) )
def box( tx, ty ):
	x0 = GE + tx * T * CH - 542000; z0 = 6589000 - ( GN + ty * T * CH + T * CH ); return x0, z0
def tileOf( x, z ):
	return ( int( ( x + 542000 - GE ) // ( CH * T ) ), int( ( 6589000 - z - GN ) // ( CH * T ) ) )
if len( sys.argv ) > 1: todo = [ tileOf( *map( float, a.split( ',' ) ) ) for a in sys.argv[ 1: ] ]
else:
	todo = list( tiles )
	ox, oz = 0, 0  # Kristiine is near the game origin
	todo.sort( key = lambda t: math.hypot( box( *t )[ 0 ] + 375 - ox, box( *t )[ 1 ] + 375 - oz ) )
# SINCE=<unix time>: tiles written before it count as not done (a new run over an old one)
SINCE = float( os.environ.get( 'SINCE', 0 ) )
done_ = lambda t: os.path.exists( '%s/%d_%d.json' % ( OUT, *t ) ) and os.path.getmtime( '%s/%d_%d.json' % ( OUT, *t ) ) > SINCE
if not os.environ.get( 'FORCE' ): todo = [ t for t in todo if not done_( t ) ]
todo = todo[ : int( os.environ.get( 'LIMIT', 100000 ) ) ]
PROBE = open( os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), 'probe.js' ) ).read()
STOP = time.time() + 60 * float( os.environ.get( 'MINUTES', 100000 ) )
print( 'tiles to do', len( todo ), 'of', len( tiles ), flush = True )
async def main():
	async with async_playwright() as p:
		b = await p.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=4096' ] )
		pg = await b.new_page( viewport = { 'width': 320, 'height': 180 } )
		pg.on( 'pageerror', lambda e: print( 'PAGEERROR', str( e )[ :200 ], flush = True ) )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 300 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }" ): break
		await pg.evaluate( "() => { const g = window.__game; g.S.muted = true; if (g.audio) g.audio.muted = true; try { g.setTier( 0, 'hand' ); } catch (e) {} }" )
		for i in range( 120 ):
			await pg.evaluate( "() => window.__game.startGame()" ); await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		# the renderer draws nothing: the probe needs the data and the physics, not pictures
		await pg.evaluate( "() => { const r = window.__game.renderer; r.render = () => {}; }" )
		done = 0
		for t in todo:
			if time.time() > STOP: break
			x0, z0 = box( *t )
			# go to the street chunk nearest the tile's middle
			cs = tiles.get( tuple( t ), [] )
			best = min( cs, key = lambda c: ( c[ 0 ] - t[ 0 ] * T - 1 ) ** 2 + ( c[ 1 ] - t[ 1 ] * T - 1 ) ** 2 ) if cs else None
			tx, tz = ( GE + best[ 0 ] * CH + CH / 2 - 542000, 6589000 - ( GN + best[ 1 ] * CH + CH / 2 ) ) if best else ( x0 + 375, z0 + 375 )
			try: r = await pg.evaluate( PROBE, [ x0, z0, T * CH, int( os.environ.get( 'DROPS', 6 ) ), t[ 0 ] * 7919 + t[ 1 ], tx, tz ] )
			except Exception as e:
				print( 'tile', t, 'failed', str( e )[ :200 ], flush = True ); continue
			r[ 'key' ] = list( t ); json.dump( r, open( '%s/%d_%d.json' % ( OUT, *t ), 'w' ) )
			done += 1
			c = {}
			for i in r[ 'issues' ]: c[ i[ 0 ] ] = c.get( i[ 0 ], 0 ) + 1
			print( done, t, 'ways', r[ 'ways' ], 'km', round( r[ 'metres' ] / 1000, 1 ), 'load', r[ 'loadMs' ], 'ms', r[ 'ms' ], c, flush = True )
			# a fresh page every RELOAD (50) tiles: three.js and the world keep memory after many teleports
			if done % int( os.environ.get( "RELOAD", 50 ) ) == 0:
				await pg.reload(); await pg.wait_for_timeout( 3000 )
				for i in range( 300 ):
					await pg.wait_for_timeout( 1000 )
					if await pg.evaluate( "() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }" ): break
				await pg.evaluate( "() => { const g = window.__game; g.S.muted = true; try { g.setTier( 0, 'hand' ); } catch (e) {} }" )
				for i in range( 120 ):
					await pg.evaluate( "() => window.__game.startGame()" ); await pg.wait_for_timeout( 1000 )
					if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
				await pg.evaluate( "() => { const r = window.__game.renderer; r.render = () => {}; }" )
		await b.close()
asyncio.run( main() )
