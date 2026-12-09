# Harku stuntpark (Martin, 9 Dec 2026): the plan of the park in the Harku limestone quarry, west of Tallinn.
#   python3 scripts/stuntpark/plan.py <folder with the 1 m lidar terrain sheets 63831.tif and 63833.tif> [check.png]
# (sheets: geoportaal `dem_1m_geotiff`, see scripts/walls/fetch-dtm.py; the script downloads them when they are missing)
# Writes src/stuntpark-data.json: the quarry floor as a polygon (the freestyle area, the gravel ground, no trees), the jumps,
# rollers, berms, the way in, the obstacles and pillars, the paddock as a raceway site (src/raceway.js plan()), the tape, and the
# map's ways inside the floor that the game leaves out (the old haul tracks).
# Every place below was read off the lidar (the quarry floor lies at 17..20 m, the rim at 30..33 m, Harku tee on the west rim).
#
# Second pass (Martin, 9 Dec 2026 evening): jumps go 100 m and more, so no landing ramps: every jump is a kicker onto the open
# floor with a long clear runout (the check below), more of them, and jumps off the quarry's own heaps (`mound`: the run-in up the
# heap's side, a lip on its crest, the far side falls away). A jump over the house on the floor. The way in leaves Harku tee at a
# right angle with the gate parallel to the road, and nothing stands on the road.
import sys, os, json, math, glob, subprocess
import numpy as np

ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
D = sys.argv[ 1 ]
os.makedirs( D, exist_ok = True )
for s in [ '63831', '63833' ]:
	f = '%s/%s.tif' % ( D, s )
	if not os.path.exists( f ):
		u = 'https://geoportaal.maaruum.ee/index.php?lang_id=1&plugin_act=otsing&kaardiruut=%s&andmetyyp=dem_1m_geotiff&dl=1&f=%s_dtm_1m.tif&page_id=614' % ( s, s )
		subprocess.run( [ 'curl', '-s', '-m', '900', '-o', f, u ] )
import rasterio
from rasterio.merge import merge
from scipy import ndimage
import cv2

E0, E1, N0, N1 = 531100, 533300, 6584050, 6585150
m, tr = merge( [ rasterio.open( '%s/%s.tif' % ( D, s ) ) for s in [ '63831', '63833' ] ], bounds = ( E0, N0, E1, N1 ) )
A = m[ 0 ].astype( np.float32 ); A[ A < - 100 ] = np.nan
A = np.nan_to_num( A, nan = 40 )
AS = ndimage.gaussian_filter( A, 4 ) # the game smooths its terrain over about 15 m: so do the checks
HS = lambda e, n: float( AS[ int( N1 - n ), int( e - E0 ) ] )
FLOOR = ndimage.percentile_filter( AS[ ::4, ::4 ], 20, size = 15 )
REL = lambda e, n: HS( e, n ) - float( FLOOR[ int( ( N1 - n ) / 4 ), int( ( e - E0 ) / 4 ) ] ) # height over the floor round it

X = lambda e: round( e - 542000, 2 )
Z = lambda n: round( 6589000 - n, 2 )
def dirOf( h ): # compass degrees -> game ( dx, dz ): x east, z south
	r = math.radians( h ); return [ round( math.sin( r ), 5 ), round( - math.cos( r ), 5 ) ]
def pr( e, n, h, u, v ): # along the heading u, to its left v
	r = math.radians( h ); return ( e + math.sin( r ) * u - math.cos( r ) * v, n + math.cos( r ) * u + math.sin( r ) * v )
def heading( a, b ): return math.degrees( math.atan2( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) ) % 360

# ---------- the quarry floor ----------
floor = ( A < 22.5 ) & ( A > 10 )
floor = ndimage.binary_opening( floor, iterations = 3 )
lab, n = ndimage.label( floor )
sizes = ndimage.sum( floor, lab, range( 1, n + 1 ) )
pit = lab == ( int( np.argmax( sizes ) ) + 1 )
pit = ndimage.binary_fill_holes( ndimage.binary_closing( pit, iterations = 8 ) )
cs, _ = cv2.findContours( pit.astype( np.uint8 ), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE )
c = max( cs, key = cv2.contourArea )
ap = cv2.approxPolyDP( c, 3.0, True )[ :, 0, : ]
ring = []
for x, y in ap: ring += [ X( E0 + x + 0.5 ), Z( N1 - y - 0.5 ) ]
area = float( cv2.contourArea( c ) )
print( 'floor', len( ring ) // 2, 'points', round( area ), 'm2' )
def onfloor( e, n ):
	x, z = X( e ), Z( n ); c = False
	for i in range( 0, len( ring ), 2 ):
		j = i - 2 if i else len( ring ) - 2
		zi, zj = ring[ i + 1 ], ring[ j + 1 ]
		if ( zi > z ) != ( zj > z ) and x < ( ring[ j ] - ring[ i ] ) * ( z - zi ) / ( zj - zi ) + ring[ i ]: c = not c
	return c

# ---------- the house on the floor (from the map's building, 36 x 19 m, 8.6 m high) ----------
HOUSE = ( 532472, 6584551, 532508, 6584570 )

# ---------- the jumps ----------
# kick: a curved earth ramp (y = H (u / L)^p, the lip at angle th), steel plate on its last metres, a steep back of earth, then
#       the open floor; `what` stands `ob` metres past the lip across the lane (container, bus, wrecks)
# mound: a jump off one of the quarry's heaps: the run-in climbs the heap from `o` (on the floor) to the lip `lip` on its crest,
#       no steeper than `g`, the lip adds `H` over the crest at angle th over its last `L` metres; beyond it the heap falls away
J = [
	dict( id = 'k1', name = 'Esimene samm', t = 'kick', o = ( 531470, 6584600 ), h = 90, H = 1.2, th = 15, L = 7, w = 7 ),
	dict( id = 'k2', name = 'Väike kikker', t = 'kick', o = ( 531480, 6584520 ), h = 90, H = 2.0, th = 18, L = 9, w = 8 ),
	dict( id = 'k3', name = 'Basseini kikker', t = 'kick', o = ( 531520, 6584705 ), h = 90, H = 3.0, th = 20, L = 12, w = 8 ),
	dict( id = 'g1', name = 'Konteinerihüpe', t = 'kick', o = ( 531760, 6584600 ), h = 90, H = 3.0, th = 20, L = 12, w = 8, what = 'containers', ob = 16 ),
	dict( id = 'g2', name = 'Bussihüpe', t = 'kick', o = ( 531850, 6584480 ), h = 90, H = 3.6, th = 21, L = 14, w = 9, what = 'bus', ob = 20 ),
	dict( id = 'mega', name = 'Megahüpe', t = 'kick', o = ( 532330, 6584395 ), h = 90, H = 8.0, th = 22, L = 32, w = 12, what = 'pit', ob = 26, runin = 150 ), # (run in down off the big heap: a drop-in)
	dict( id = 'maja', name = 'Majahüpe', t = 'kick', o = ( 532552, 6584560 ), h = 270, H = 5.5, th = 25, L = 22, w = 10 ),
	dict( id = 'g3', name = 'Romuhüpe', t = 'kick', o = ( 532900, 6584520 ), h = 270, H = 4.5, th = 22, L = 17, w = 10, what = 'wrecks', ob = 18 ),
	dict( id = 'big', name = 'Suur kikker', t = 'kick', o = ( 532560, 6584645 ), h = 90, H = 4.0, th = 22, L = 16, w = 10 ),
	dict( id = 'm1', name = 'Saare hüpe', t = 'mound', o = ( 531712, 6584866 ), lip = ( 531580, 6584843 ), H = 1.5, th = 16, L = 9, g = 0.16, w = 10 ),
	dict( id = 'm2', name = 'Suure künka hüpe', t = 'mound', o = ( 532120, 6584552 ), lip = ( 532318, 6584590 ), H = 1.5, th = 16, L = 9, g = 0.18, w = 10 ),
	dict( id = 'm3', name = 'Läätse hüpe', t = 'mound', o = ( 532560, 6584447 ), lip = ( 532662, 6584447 ), H = 1.2, th = 18, L = 8, g = 0.18, w = 9 ),
	dict( id = 'm4', name = 'Ringmäe hüpe', t = 'mound', o = ( 531815, 6584680 ), lip = ( 531886, 6584680 ), H = 1.2, th = 18, L = 8, g = 0.2, w = 9 ),
]
for j in J:
	if j[ 't' ] == 'mound': j[ 'h' ] = heading( j[ 'o' ], j[ 'lip' ] ); j[ 'ul' ] = math.dist( j[ 'o' ], j[ 'lip' ] )
# rollers: a row of humps ( toe, heading, count, height, spacing, width )
ROLL = [ dict( id = 'r1', o = ( 531850, 6584392 ), h = 180, n = 5, H = 1.2, s = 10, w = 9 ) ]
# berms: banked turns rising towards the outside of the turn (arc: centre E, N, radius, from, to: degrees from east, counterclockwise)
BERMS = [
	dict( id = 'b1', arc = ( 531850, 6584262, 30, 180, 360 ), side = - 1, H = 4.2, w = 9 ), # the U-turn at the bottom of the south bay
	dict( id = 'b2', arc = ( 532985, 6584455, 30, - 70, 70 ), side = - 1, H = 4.6, w = 10 ), # the U-turn at the east end
]
# the way in: off Harku tee at a right angle (the road runs 145 / 325 degrees there), over the rim's earth bank, down into the quarry.
# The gate stands across it 18 m from the road's middle, parallel to the road.
ROAD = ( 531245.3, 6584723.9 ) # the nearest point of Harku tee
PATH = [ ROAD, ( 531290, 6584755 ), ( 531310, 6584762 ), ( 531416, 6584741 ) ]
WAY = dict( w = 9, g = 0.11 )
GATE_D = 18
PILLARS = [ ( 531640, 6584650 ), ( 531690, 6584662 ), ( 531740, 6584650 ), ( 532700, 6584592 ), ( 532760, 6584604 ), ( 532820, 6584592 ), ( 532050, 6584540 ), ( 532090, 6584552 ) ]
CONTAINERS = [ ( 531640, 6584772, 90, 0 ), ( 531656, 6584772, 90, 2 ), ( 532640, 6584520, 0, 4 ), ( 531560, 6584450, 30, 1 ) ]
STANDS = [ ( 532490, 6584606, 0, 30 ), ( 532420, 6584432, math.pi, 34 ) ] # grandstands beside the house jump and the mega jump

feats = []
for j in J:
	f = { k: v for k, v in j.items() if k not in ( 'o', 'h', 'lip' ) }
	f[ 'o' ] = [ X( j[ 'o' ][ 0 ] ), Z( j[ 'o' ][ 1 ] ) ]; f[ 'd' ] = dirOf( j[ 'h' ] )
	feats.append( f )
rolls = [ { **{ k: v for k, v in r.items() if k not in ( 'o', 'h' ) }, 'o': [ X( r[ 'o' ][ 0 ] ), Z( r[ 'o' ][ 1 ] ) ], 'd': dirOf( r[ 'h' ] ) } for r in ROLL ]
berms = []
for b in BERMS:
	ce, cn, R, a0, a1 = b[ 'arc' ]; pts = []
	for k in range( 0, 17 ):
		a = math.radians( a0 + ( a1 - a0 ) * k / 16 ); pts.append( ( ce + R * math.cos( a ), cn + R * math.sin( a ) ) )
	berms.append( { 'id': b[ 'id' ], 'p': [ c for e, n in pts for c in ( X( e ), Z( n ) ) ], 'side': b[ 'side' ], 'H': b[ 'H' ], 'w': b[ 'w' ] } )

# ---------- checks: each jump on the floor, and a clear runout after its lip ----------
def lipU( j ): return j[ 'ul' ] if j[ 't' ] == 'mound' else j[ 'L' ]
def foot( j ): # the ground a jump takes: ( u0, u1, half width )
	if j[ 't' ] == 'mound': return ( - 3, j[ 'ul' ] + 3, j[ 'w' ] / 2 + 8 )
	return ( - 3, j[ 'L' ] + j[ 'H' ] / math.tan( math.radians( 35 ) ) + 3, j[ 'w' ] / 2 + j[ 'H' ] + 2 )
boxes = [ ( j[ 'id' ], j ) for j in J ]
def inFoot( j, e, n ):
	u0, u1, hw = foot( j ); r = math.radians( j[ 'h' ] ); a, b = e - j[ 'o' ][ 0 ], n - j[ 'o' ][ 1 ]
	u = a * math.sin( r ) + b * math.cos( r ); v = - a * math.cos( r ) + b * math.sin( r )
	return u0 <= u <= u1 and abs( v ) <= hw
bad = 0
for j in J:
	e, n = j[ 'o' ]; ul = lipU( j ); h = j[ 'h' ]
	# the floor under a kicker should be even
	if j[ 't' ] == 'kick':
		hs = [ HS( *pr( e, n, h, u, v ) ) for u in np.arange( - 20, ul + 8, 2 ) for v in ( - j[ 'w' ] / 2, 0, j[ 'w' ] / 2 ) ]
		spread = max( hs ) - min( hs )
	else: spread = 0
	# the runout: from 8 m past the lip, a 20 m wide lane, how far it stays on the floor, clear of heaps, the house and other jumps
	run = None
	for u in range( 8, 260, 2 ):
		hit = None
		for v in ( - 10, - 5, 0, 5, 10 ):
			pe, pn = pr( e, n, h, ul + u, v )
			if not onfloor( pe, pn ): hit = 'wall'
			elif HOUSE[ 0 ] - 3 < pe < HOUSE[ 2 ] + 3 and HOUSE[ 1 ] - 3 < pn < HOUSE[ 3 ] + 3 and j[ 'id' ] != 'maja': hit = 'house'
			elif j[ 'id' ] != 'maja' or u > 80:
				for k, o in boxes:
					if k != j[ 'id' ] and inFoot( o, pe, pn ): hit = k
				if hit is None and REL( pe, pn ) > 2.5 and u > ( 60 if j[ 't' ] == 'mound' else 20 ): hit = 'heap' # (a mound's own far side falls away first)
			if hit: break
		if hit: run = ( u, hit ); break
	run = run or ( 260, '-' )
	print( '%-5s %-18s lip %5.1f m  floor spread %.1f  runout %3d m (%s)' % ( j[ 'id' ], j[ 'name' ], ul, spread, run[ 0 ], run[ 1 ] ) )
	need = 30 if j[ 'H' ] < 1.5 else 60 if j[ 'H' ] < 2.5 else 110
	if spread > 3 or run[ 0 ] < need: bad += 1

# ---------- the map's ways inside the floor (the old haul tracks): the park lays its own ground ----------
drop = set()
inner = lambda x, z: onfloor( x + 542000, 6589000 - z )
for f in glob.glob( os.path.join( ROOT, 'public/city/pk_o_49[0-3]_59[0-2].txt' ) ):
	for l in open( f ).read().split( '\n' ):
		if '\t' not in l: continue
		k, v = l.split( '\t', 1 ); c = json.loads( v )
		for w in c.get( 'w', [] ):
			p = w[ 7 ]; ins = sum( inner( p[ i ], p[ i + 1 ] ) for i in range( 0, len( p ), 2 ) )
			if len( w ) > 12 and w[ 12 ] is not None and ins >= max( 1, len( p ) // 4 ): drop.add( w[ 12 ] )
print( 'ways dropped', sorted( drop ) )

# ---------- the gate and the paddock beside the bottom of the way in, a raceway site (src/raceway.js) ----------
rh = heading( PATH[ 0 ], PATH[ 1 ] ) # the way in leaves the road at this heading (the road runs at right angles to it)
GATE = pr( *ROAD, rh, GATE_D, 0 )
P0 = ( 531430, 6584688 )
site = { 'name': 'HARKU STUNTPARK', 'tents': [], 'cars': [], 'lorries': [], 'flags': [], 'boards': [], 'tyres': [], 'tape': [], 'pads': [], 'stands': [] }
CARS = [ 'rally', 'evo', 'celica', 'gryaris', 'fiesta' ]
for i in range( 5 ):
	e, n = P0[ 0 ] - 18 + i * 8, P0[ 1 ] - 8
	site[ 'tents' ].append( [ X( e ), Z( n ), round( math.pi, 3 ), ( i * 3 + 1 ) % 10 ] ) # facing north (to the way in)
	site[ 'cars' ].append( [ X( e ), Z( n ) - 0.3, round( math.pi, 3 ), CARS[ i ] ] )
for i in range( 2 ):
	e, n = P0[ 0 ] + 32, P0[ 1 ] - 16 + i * 14
	site[ 'lorries' ].append( [ X( e ), Z( n ), round( math.pi / 2, 3 ), ( i * 5 + 2 ) % 10 ] )
site[ 'pads' ].append( [ [ c for e in range( -24, 48, 6 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] - 22 ) ) ], [ c for e in range( -24, 48, 6 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] + 2 ) ) ] ] )
# flags: Harku (H) and Estonia (N) on both sides of the gate, along a line parallel to the road, the teams (M) in the paddock
for s in ( - 1, 1 ):
	for k, a in enumerate( ( 8, 12, 16 ) ):
		e, n = pr( *GATE, rh, 0, s * a ); site[ 'flags' ].append( [ X( e ), Z( n ), 'N' if k == 1 else 'H', k ] )
for k in range( 6 ): site[ 'flags' ].append( [ X( P0[ 0 ] - 22 + k * 8 ), Z( P0[ 1 ] + 6 ), 'H' if k % 2 else 'N', k ] )
for k in range( 4 ): site[ 'flags' ].append( [ X( P0[ 0 ] - 14 + k * 8 ), Z( P0[ 1 ] - 14 ), 'M', ( k * 3 + 1 ) % 10 ] )
for k in range( 4 ): site[ 'boards' ].append( [ X( P0[ 0 ] - 16 + k * 10 ), Z( P0[ 1 ] + 3.5 ), 0.0, k ] )
site[ 'tyres' ].append( [ c for e in range( -26, 50, 2 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] - 25 ) ) ] )
# by every jump: boards facing the lane at the kicker, tape along both sides of its run-in (spectators stay behind it)
for j in J:
	e, n = j[ 'o' ]; ul = lipU( j ); hw = j[ 'w' ] / 2 + ( j.get( 'H', 1 ) + 6 if j[ 't' ] == 'kick' else 12 )
	for s in ( - 1, 1 ):
		pts = []
		for u in np.arange( - 30, ul + 0.1, 6 ): pe, pn = pr( e, n, j[ 'h' ], u, s * hw ); pts += [ X( pe ), Z( pn ) ]
		site[ 'tape' ].append( pts )
		if j[ 'H' ] >= 3:
			pe, pn = pr( e, n, j[ 'h' ], ul - 4, s * ( hw + 2 ) )
			site[ 'boards' ].append( [ X( pe ), Z( pn ), round( math.atan2( *dirOf( j[ 'h' ] ) ) + ( math.pi / 2 if s > 0 else - math.pi / 2 ), 3 ), len( site[ 'boards' ] ) % 8 ] )
# tape along both sides of the way in, from 12 m off the road's middle to the rim (red and white, as at a real event)
for s in ( - 1, 1 ):
	pts = []
	for d in range( 12, 60, 6 ): pe, pn = pr( *ROAD, rh, d, s * 7.5 ); pts += [ X( pe ), Z( pn ) ]
	site[ 'tape' ].append( pts )
for e, n, yaw, ln in STANDS: site[ 'stands' ].append( [ X( e ), Z( n ), round( yaw, 3 ), ln ] )

out = { 'ring': ring, 'area': round( area ), 'feats': feats, 'rolls': rolls, 'berms': berms,
	'gate': [ X( GATE[ 0 ] ), Z( GATE[ 1 ] ) ], 'gd': dirOf( rh ), 'road': [ X( ROAD[ 0 ] ), Z( ROAD[ 1 ] ) ],
	'path': { 'p': [ c for e, n in PATH for c in ( X( e ), Z( n ) ) ], **WAY },
	'pillars': [ [ X( e ), Z( n ) ] for e, n in PILLARS ],
	'containers': [ [ X( e ), Z( n ), round( math.atan2( * dirOf( h ) ), 4 ), c ] for e, n, h, c in CONTAINERS ],
	'start': [ X( 531442 ), Z( 6584716 ), round( math.atan2( * dirOf( 92 ) ), 4 ) ],
	'drop': sorted( drop ), 'site': site }
json.dump( out, open( os.path.join( ROOT, 'src/stuntpark-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'written, bad', bad )

# ---------- a picture of the plan over the lidar ----------
if len( sys.argv ) > 2:
	from PIL import Image, ImageDraw
	b = A[ ::2, ::2 ]; gy, gx = np.gradient( b, 2 )
	hs = np.clip( 0.55 + ( - gx * 0.6 + gy * 0.6 ) / np.sqrt( 1 + gx ** 2 + gy ** 2 ), 0, 1 )
	t = np.clip( ( b - 15 ) / 18, 0, 1 ); rgb = np.stack( [ t, 1 - abs( t - 0.5 ) * 2, 1 - t ], - 1 )
	im = Image.fromarray( ( np.clip( rgb * 0.45 + hs[ ..., None ] * 0.55, 0, 1 ) * 255 ).astype( np.uint8 ) ).resize( ( 2200, 1100 ) ); d = ImageDraw.Draw( im )
	PE = lambda e, n: ( ( e - E0 ), ( N1 - n ) ); PX = lambda x, z: PE( x + 542000, 6589000 - z )
	d.line( [ PX( ring[ i ], ring[ i + 1 ] ) for i in range( 0, len( ring ), 2 ) ] + [ PX( ring[ 0 ], ring[ 1 ] ) ], fill = ( 255, 255, 0 ) )
	for j in J:
		e, n = j[ 'o' ]; u0, u1, hw = foot( j ); ul = lipU( j )
		q = [ pr( e, n, j[ 'h' ], u0, - hw ), pr( e, n, j[ 'h' ], u1, - hw ), pr( e, n, j[ 'h' ], u1, hw ), pr( e, n, j[ 'h' ], u0, hw ) ]
		d.polygon( [ PE( *p ) for p in q ], outline = ( 255, 0, 0 ) )
		d.line( [ PE( *pr( e, n, j[ 'h' ], ul, 0 ) ), PE( *pr( e, n, j[ 'h' ], ul + 150, 0 ) ) ], fill = ( 255, 255, 255 ) )
		d.text( PE( *pr( e, n, j[ 'h' ], - 8, 8 ) ), j[ 'id' ], fill = ( 255, 255, 255 ) )
	for b in berms: d.line( [ PX( b[ 'p' ][ i ], b[ 'p' ][ i + 1 ] ) for i in range( 0, len( b[ 'p' ] ), 2 ) ], fill = ( 255, 128, 0 ), width = 4 )
	for e, n in PILLARS: d.ellipse( [ PE( e - 3, n + 3 ), PE( e + 3, n - 3 ) ], fill = ( 255, 255, 255 ) )
	for e, n, h, c in CONTAINERS: d.rectangle( [ PE( e - 4, n + 4 ), PE( e + 4, n - 4 ) ], fill = ( 0, 120, 255 ) )
	d.rectangle( [ PE( HOUSE[ 0 ], HOUSE[ 3 ] ), PE( HOUSE[ 2 ], HOUSE[ 1 ] ) ], fill = ( 200, 0, 0 ) )
	d.line( [ PE( *p ) for p in PATH ], fill = ( 0, 255, 255 ), width = 5 )
	d.ellipse( [ PE( GATE[ 0 ] - 3, GATE[ 1 ] + 3 ), PE( GATE[ 0 ] + 3, GATE[ 1 ] - 3 ) ], fill = ( 255, 0, 255 ) )
	for t in site[ 'tents' ]: d.rectangle( [ PX( t[ 0 ] - 2, t[ 1 ] - 3 ), PX( t[ 0 ] + 2, t[ 1 ] + 3 ) ], fill = ( 255, 0, 255 ) )
	for r in ROLL: d.line( [ PE( *r[ 'o' ] ), PE( *pr( *r[ 'o' ], r[ 'h' ], r[ 'n' ] * r[ 's' ], 0 ) ) ], fill = ( 0, 255, 0 ), width = 5 )
	for l in site[ 'tape' ]: d.line( [ PX( l[ i ], l[ i + 1 ] ) for i in range( 0, len( l ), 2 ) ], fill = ( 255, 60, 60 ), width = 1 )
	im.save( sys.argv[ 2 ] )
