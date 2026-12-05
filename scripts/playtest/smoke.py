#!/usr/bin/env python3
# Smoke playtest: opens the built game in a real browser, waits for the load, starts a free roam drive with real key
# presses and checks the things a person would notice at once: a black or frozen picture, script errors, files that
# fail to load, a car that does not move, does not steer or falls through the ground.
#
#   npm run build && npx vite preview --port 4173 &
#   npm run playtest                      (same as: python3 scripts/playtest/smoke.py)
#
# usage: smoke.py [url] [phys=classic|jolt|wreck] [car=<id>] [out=<folder>] [frames=<n>]
# Pictures and report.json go to .cache/playtest (or out=). Exit code 0 = all checks passed, 1 = something failed.
# No GPU needed (software WebGL, about 10 frames a second): the whole run takes a few minutes.
import sys, os, json, time, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops, ImageStat

args = dict( a.split( '=', 1 ) for a in sys.argv[ 1: ] if '=' in a and not a.startswith( 'http' ) )
url = next( ( a for a in sys.argv[ 1: ] if a.startswith( 'http' ) ), 'http://localhost:4173/' )
OUT = args.get( 'out', '.cache/playtest' )
FRAMES = int( args.get( 'frames', 20 ) ) # game frames driven per stage (a frame is at most 0.1 s of game time)
PHYS, CAR = args.get( 'phys' ), args.get( 'car' )
os.makedirs( OUT, exist_ok = True )

checks, errors, failed = [], [], []
def check( name, ok, info = '' ):

	checks.append( { 'check': name, 'ok': bool( ok ), 'info': info } )
	print( ( 'ok   ' if ok else 'FAIL ' ) + name + ( '  ' + str( info ) if info != '' else '' ), flush = True )

def picture( pg, name ):

	png = pg.screenshot( path = os.path.join( OUT, name + '.png' ) )
	return Image.open( io.BytesIO( png ) ).convert( 'RGB' )

def spread( img ): # how much the picture varies: a black or one-colour screen is near 0

	return sum( ImageStat.Stat( img ).stddev ) / 3

def differ( a, b ): # mean difference of two pictures, 0..255

	return sum( ImageStat.Stat( ImageChops.difference( a, b ) ).mean ) / 3

STATE = '''() => { const g = window.__game, v = g.vehicle, p = v.pos;
	const gy = g.world.ground( p.x, p.z, p.y + 1 );
	return { x: p.x, y: p.y, z: p.z, yaw: v.yaw, kmh: Math.abs( v.speed ) * 3.6, ground: gy, frames: window.__ptFrames,
		contact: v.wheels ? v.wheels.filter( w => w.contact ).length : -1, phys: v.physics, car: g.S.car,
		inMenu: g.inMenu, paused: g.paused, spawning: !! g.spawning }; }'''

def frames( pg, n, limit = 240 ): # wait until the game has drawn n more frames

	f0 = pg.evaluate( 'window.__ptFrames' ); t0 = time.time()
	while time.time() - t0 < limit:

		if pg.evaluate( 'window.__ptFrames' ) - f0 >= n: return True
		pg.wait_for_timeout( 500 )

	return False

with sync_playwright() as p:

	b = p.chromium.launch( args = [ '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required' ] )
	pg = b.new_page( viewport = { 'width': 1280, 'height': 720 } )
	pg.on( 'pageerror', lambda e: errors.append( 'pageerror: ' + str( e )[ :300 ] ) )
	# only the game's own files count: the analytics beacon and other outside hosts are cut off, and a request the page
	# itself gave up (a song skipped while it loads) is not a failure
	own = lambda u: u.startswith( url.split( '?' )[ 0 ] )
	pg.route( lambda u: u.startswith( 'http' ) and not own( u ), lambda r: r.abort() )
	pg.on( 'console', lambda m: errors.append( 'console: ' + m.text[ :300 ] ) if m.type == 'error' and 'Failed to load resource' not in m.text else None )
	pg.on( 'response', lambda r: failed.append( f'{r.status} {r.url}' ) if r.status >= 400 and own( r.url ) else None )
	pg.on( 'requestfailed', lambda r: failed.append( f'{r.failure} {r.url}' ) if own( r.url ) and 'ERR_ABORTED' not in ( r.failure or '' ) else None )
	init = 'window.__ptFrames = 0; ( function f() { window.__ptFrames ++; requestAnimationFrame( f ); } )();'
	init += "try { localStorage.setItem( 'tsoit2.music', '0' );"
	if PHYS: init += f" localStorage.setItem( 'tsoit2.phys', JSON.stringify( '{PHYS}' ) );"
	init += ' } catch ( e ) {}'
	pg.add_init_script( init )

	t0 = time.time()
	pg.goto( url + ( '&' if '?' in url else '?' ) + 'notrack' )
	pg.wait_for_function( 'window.__game', timeout = 120000 )
	pg.evaluate( 'window.__game.loadBudget = 400' )

	# 1. the load finishes (the loading screen hides, or waits for a key)
	loaded = False
	try:

		pg.wait_for_function( "( () => { const l = document.getElementById( 'loading' ); return l.style.display === 'none' || l.style.opacity === '0' || l.classList.contains( 'gate' ); } )()", timeout = 480000 )
		if pg.evaluate( "document.getElementById( 'loading' ).classList.contains( 'gate' )" ): pg.keyboard.press( 'Enter' )
		pg.wait_for_function( "document.getElementById( 'loading' ).style.display === 'none'", timeout = 20000 )
		loaded = True

	except Exception as e: errors.append( 'load: ' + str( e )[ :200 ] )
	check( 'game loads', loaded, f'{time.time() - t0:.0f} s' )

	if loaded:

		# 2. the menu draws something
		frames( pg, 2 )
		menu = picture( pg, '1-menu' )
		check( 'menu is not a blank screen', spread( menu ) > 8, f'spread {spread( menu ):.1f}' )

		# 3. the drive starts
		if CAR: pg.evaluate( f"window.__game.selectCar( '{CAR}' )" )
		pg.evaluate( 'window.__game.startGame()' )
		try: pg.wait_for_function( '! window.__game.inMenu && ! window.__game.spawning', timeout = 240000 )
		except Exception: pass
		frames( pg, 6 )
		s0 = pg.evaluate( STATE )
		check( 'drive starts', not s0[ 'inMenu' ] and not s0[ 'spawning' ] and not s0[ 'paused' ], f"{s0[ 'car' ]}, {s0[ 'phys' ]}" )
		if PHYS: check( 'physics model is ' + PHYS, s0[ 'phys' ] == PHYS, s0[ 'phys' ] )
		start = picture( pg, '2-start' )
		check( 'street view is not a blank screen', spread( start ) > 8, f'spread {spread( start ):.1f}' )
		check( 'car stands on the ground', abs( s0[ 'y' ] - s0[ 'ground' ] ) < 1.5, f"{s0[ 'y' ] - s0[ 'ground' ]:+.2f} m" )

		# 4. the picture is alive: frames keep coming
		ok = frames( pg, 5, 90 )
		check( 'frames keep coming', ok )

		# 5. throttle: the car moves
		pg.keyboard.down( 'ArrowUp' )
		frames( pg, FRAMES )
		pg.keyboard.up( 'ArrowUp' )
		s1 = pg.evaluate( STATE )
		moved = ( ( s1[ 'x' ] - s0[ 'x' ] ) ** 2 + ( s1[ 'z' ] - s0[ 'z' ] ) ** 2 ) ** 0.5
		drive = picture( pg, '3-driving' )
		check( 'car moves on throttle', moved > 3 and s1[ 'kmh' ] > 5, f"{moved:.1f} m, {s1[ 'kmh' ]:.0f} km/h" )
		check( 'picture changes while driving', differ( start, drive ) > 1.0, f'difference {differ( start, drive ):.1f}' )

		# 6. brakes: the car slows down (a few frames only: held at a standstill the brake key selects reverse)
		pg.keyboard.down( 'ArrowDown' )
		frames( pg, 5 )
		pg.keyboard.up( 'ArrowDown' )
		s2 = pg.evaluate( STATE )
		check( 'car slows on the brakes', s2[ 'kmh' ] < s1[ 'kmh' ] - 3, f"{s1[ 'kmh' ]:.0f} -> {s2[ 'kmh' ]:.0f} km/h" )

		# 7. steering: the car turns
		pg.keyboard.down( 'ArrowLeft' ); pg.keyboard.down( 'ArrowUp' )
		frames( pg, FRAMES )
		pg.keyboard.up( 'ArrowLeft' ); pg.keyboard.up( 'ArrowUp' )
		s3 = pg.evaluate( STATE )
		dyaw = abs( ( s3[ 'yaw' ] - s2[ 'yaw' ] + 3.14159 ) % 6.28318 - 3.14159 )
		picture( pg, '4-steering' )
		check( 'car turns on steering', dyaw > 0.05, f'{dyaw * 57.3:.0f} deg' )

		# 8. still on the map
		finite = all( isinstance( s3[ k ], ( int, float ) ) and s3[ k ] == s3[ k ] for k in ( 'x', 'y', 'z', 'yaw' ) )
		check( 'car has not fallen through the ground', finite and s3[ 'y' ] - s3[ 'ground' ] > -1.5 and s3[ 'y' ] - s3[ 'ground' ] < 8, f"{s3[ 'y' ] - s3[ 'ground' ]:+.2f} m" if finite else 'position is not a number' )
		picture( pg, '5-end' )

	check( 'no script errors', not errors, errors[ :6 ] if errors else '' )
	check( 'no files failed to load', not failed, failed[ :6 ] if failed else '' )
	b.close()

bad = [ c for c in checks if not c[ 'ok' ] ]
json.dump( { 'url': url, 'phys': PHYS, 'car': CAR, 'passed': not bad, 'checks': checks, 'errors': errors, 'failed': failed }, open( os.path.join( OUT, 'report.json' ), 'w' ), indent = 1 )
print( f'\n{len( checks ) - len( bad )} of {len( checks )} checks passed, pictures in {OUT}' )
sys.exit( 1 if bad else 0 )
