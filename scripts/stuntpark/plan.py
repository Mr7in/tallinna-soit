# Harku stuntpark (Martin, 9 Dec 2026): the plan of the park in the Harku limestone quarry, west of Tallinn.
#   python3 scripts/stuntpark/plan.py <folder with the 1 m lidar terrain sheets 63831.tif and 63833.tif> [check.png]
# (sheets: geoportaal `dem_1m_geotiff`, see scripts/walls/fetch-dtm.py; the script downloads them when they are missing)
# Writes src/stuntpark-data.json: the quarry floor as a polygon (the freestyle area, the gravel ground, no trees), the jumps,
# berms, the entrance ramp, the obstacles and pillars, the paddock as a raceway site (src/raceway.js plan()), the tape, and the map's
# ways inside the floor that the game leaves out (the old haul tracks: the park lays its own ground there).
# Every place below was read off the lidar (the quarry floor lies at 17..20 m, the rim at 30..33 m, Harku tee on the west rim).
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
H = lambda e, n: float( A[ int( N1 - n ), int( e - E0 ) ] )
# the game smooths its terrain over about 15 m: so do the checks
AS = ndimage.gaussian_filter( A, 4 )
HS = lambda e, n: float( AS[ int( N1 - n ), int( e - E0 ) ] )

X = lambda e: round( e - 542000, 2 )
Z = lambda n: round( 6589000 - n, 2 )
def dirOf( h ): # compass degrees -> game ( dx, dz ): x east, z south
	r = math.radians( h ); return [ round( math.sin( r ), 5 ), round( - math.cos( r ), 5 ) ]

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

# ---------- the jumps ----------
# kick: a curved earth ramp (y = H (u / L)^p, the lip at angle th), steel plate on the last metres, a steep back of earth
# table: kick + a flat top + a down slope to land on;  gap: kick, a gap with something in it, a landing ramp (its face to the
# kicker is a steep bank, a deck, then slopes [ length, degrees ] down to the floor)
# o = the toe of the kicker ( E, N ), h = compass heading, w = width of the lane
J = [
	dict( id = 'k1', name = 'Esimene samm', t = 'kick', o = ( 531468, 6584768 ), h = 88, H = 1.0, th = 14, L = 6, w = 7 ),
	dict( id = 'k2', name = 'Väike kikker', t = 'kick', o = ( 531470, 6584598 ), h = 76, H = 1.6, th = 18, L = 8, w = 7 ),
	dict( id = 't1', name = 'Laud', t = 'table', o = ( 531560, 6584690 ), h = 90, H = 2.0, th = 18, L = 9, top = 14, down = 15, w = 8 ),
	dict( id = 'g1', name = 'Konteinerihüpe', t = 'gap', o = ( 531898, 6584638 ), h = 90, H = 3.0, th = 20, L = 12, gap = 14, Hk = 3.0, deck = 3, slopes = [ [ 99, 17 ] ], w = 8, lw = 13, what = 'containers' ),
	dict( id = 't2', name = 'Pikk laud', t = 'table', o = ( 531868, 6584478 ), h = 90, H = 2.6, th = 20, L = 11, top = 18, down = 15, w = 8 ),
	dict( id = 'g2', name = 'Bussihüpe', t = 'gap', o = ( 532036, 6584560 ), h = 94, H = 3.6, th = 21, L = 14, gap = 17, Hk = 3.6, deck = 3, slopes = [ [ 99, 16 ] ], w = 9, lw = 14, what = 'bus' ),
	dict( id = 'mega', name = 'Megahüpe', t = 'gap', o = ( 532418, 6584480 ), h = 90, H = 8.0, th = 20, L = 30, gap = 30, Hk = 8.5, deck = 5, slopes = [ [ 14, 20 ], [ 99, 9 ] ], w = 12, lw = 18, what = 'pit' ),
	dict( id = 't3', name = 'Suur laud', t = 'table', o = ( 532640, 6584505 ), h = 90, H = 3.4, th = 22, L = 13, top = 24, down = 16, w = 9 ),
	dict( id = 'g3', name = 'Romuhüpe', t = 'gap', o = ( 532932, 6584398 ), h = 270, H = 4.6, th = 22, L = 17, gap = 22, Hk = 4.6, deck = 4, slopes = [ [ 8, 18 ], [ 99, 10 ] ], w = 10, lw = 15, what = 'wrecks' ),
]
# rollers: a row of humps ( toe, heading, count, height, spacing, width )
ROLL = [ dict( id = 'r1', o = ( 531975, 6584420 ), h = 92, n = 5, H = 1.2, s = 10, w = 9 ) ]
# berms: banked turns rising towards the outside ( centre line E, N ), side +1 = the bank rises to the left of travel
BERMS = [
	dict( id = 'b1', pts = [ ( 531362, 6584830 ), ( 531368, 6584866 ), ( 531382, 6584898 ), ( 531404, 6584922 ), ( 531432, 6584938 ), ( 531468, 6584944 ) ], side = 1, H = 4.2, w = 9 ),
	dict( id = 'b2', arc = ( 532982, 6584432, 38, - 80, 80 ), side = - 1, H = 4.6, w = 10 ), # the U-turn at the east end, the bank on the outside
]
# the way in: Harku tee -> the gate -> along the rim -> the ramp down into the quarry
GATE = ( 531232, 6584763 )
DRIVE = [ ( 531207, 6584763 ), ( 531300, 6584762 ) ] # the gravel road on the rim (from Harku tee)
RAMP = dict( top = ( 531300, 6584762 ), h = 100, L = 118, w = 9 )
PILLARS = [ ( 531560, 6584560 ), ( 531622, 6584528 ), ( 531612, 6584612 ), ( 532612, 6584372 ), ( 532700, 6584352 ), ( 532782, 6584374 ), ( 532200, 6584440 ), ( 531760, 6584690 ) ]
CONTAINERS = [ ( 532306, 6584372, 90, 0 ), ( 532322, 6584372, 90, 1 ), ( 532338, 6584372, 90, 2 ), ( 531640, 6584760, 30, 3 ), ( 532560, 6584530, 0, 4 ) ]

def pr( e, n, h, u, v ):
	r = math.radians( h ); return ( e + math.sin( r ) * u - math.cos( r ) * v, n + math.cos( r ) * u + math.sin( r ) * v ) # v to the left

feats = []
for j in J:
	f = { k: v for k, v in j.items() if k not in ( 'o', 'h' ) }
	f[ 'o' ] = [ X( j[ 'o' ][ 0 ] ), Z( j[ 'o' ][ 1 ] ) ]; f[ 'd' ] = dirOf( j[ 'h' ] )
	feats.append( f )
rolls = [ { **{ k: v for k, v in r.items() if k not in ( 'o', 'h' ) }, 'o': [ X( r[ 'o' ][ 0 ] ), Z( r[ 'o' ][ 1 ] ) ], 'd': dirOf( r[ 'h' ] ) } for r in ROLL ]
berms = []
for b in BERMS:
	if 'arc' in b:
		ce, cn, R, a0, a1 = b[ 'arc' ]; P = []
		for k in range( 0, 17 ):
			a = math.radians( a0 + ( a1 - a0 ) * k / 16 ); P.append( ( ce + R * math.cos( a ), cn + R * math.sin( a ) ) )
		pts = P
	else: pts = b[ 'pts' ]
	berms.append( { 'id': b[ 'id' ], 'p': [ c for e, n in pts for c in ( X( e ), Z( n ) ) ], 'side': b[ 'side' ], 'H': b[ 'H' ], 'w': b[ 'w' ] } )

# ---------- checks: is each thing on the floor, how uneven is the floor under it ----------
def poly_in( e, n ):
	x, z = X( e ), Z( n ); c = False
	for i in range( 0, len( ring ), 2 ):
		j = i - 2 if i else len( ring ) - 2
		zi, zj = ring[ i + 1 ], ring[ j + 1 ]
		if ( zi > z ) != ( zj > z ) and x < ( ring[ j ] - ring[ i ] ) * ( z - zi ) / ( zj - zi ) + ring[ i ]: c = not c
	return c
def length( j ):
	if j[ 't' ] == 'kick': return j[ 'L' ] + j[ 'H' ] / math.tan( math.radians( 35 ) )
	if j[ 't' ] == 'table': return j[ 'L' ] + j[ 'top' ] + j[ 'H' ] / math.tan( math.radians( j[ 'down' ] ) )
	l = j[ 'L' ] + j[ 'gap' ] + j[ 'deck' ]; h = j[ 'Hk' ]
	for sl, deg in j[ 'slopes' ]:
		t = math.tan( math.radians( deg ) ); d = min( sl, h / t ); l += d; h -= d * t
		if h <= 0.01: break
	return l
bad = 0
for j in J:
	e, n = j[ 'o' ]; Lt = length( j ); w = max( j[ 'w' ], j.get( 'lw', 0 ) ) / 2 + 4
	hs = []; out = 0
	for u in np.arange( - 40, Lt + 40, 2 ):
		for v in np.arange( - w, w + 0.1, 2 ):
			pe, pn = pr( e, n, j[ 'h' ], u, v ); hs.append( HS( pe, pn ) )
			if not poly_in( pe, pn ): out += 1
	hs = np.array( hs ); print( '%-5s len %5.1f  floor %.1f..%.1f (sd %.2f)  outside %d' % ( j[ 'id' ], Lt, hs.min(), hs.max(), hs.std(), out ) )
	if out or hs.max() - hs.min() > 3.5: bad += 1

# ---------- the map's ways inside the floor (the old haul tracks): the park lays its own ground ----------
drop = set()
inner = lambda x, z: poly_in( x + 542000, 6589000 - z )
for f in glob.glob( os.path.join( ROOT, 'public/city/pk_o_49[0-3]_59[0-2].txt' ) ):
	for l in open( f ).read().split( '\n' ):
		if '\t' not in l: continue
		k, v = l.split( '\t', 1 ); c = json.loads( v )
		for w in c.get( 'w', [] ):
			p = w[ 7 ]; ins = sum( inner( p[ i ], p[ i + 1 ] ) for i in range( 0, len( p ), 2 ) )
			if len( w ) > 12 and w[ 12 ] is not None and ins >= max( 1, len( p ) // 4 ): drop.add( w[ 12 ] )
print( 'ways dropped', sorted( drop ) )

# ---------- the paddock beside the bottom of the ramp, a raceway site (src/raceway.js) ----------
P0 = ( 531424, 6584688 )
site = { 'name': 'HARKU STUNTPARK', 'tents': [], 'cars': [], 'lorries': [], 'flags': [], 'boards': [], 'tyres': [], 'tape': [], 'pads': [] }
CARS = [ 'rally', 'evo', 'celica', 'gryaris', 'fiesta' ]
for i in range( 5 ):
	e, n = P0[ 0 ] - 18 + i * 8, P0[ 1 ] - 8
	site[ 'tents' ].append( [ X( e ), Z( n ), round( math.pi, 3 ), ( i * 3 + 1 ) % 10 ] ) # facing north (to the ramp)
	site[ 'cars' ].append( [ X( e ), Z( n ) - 0.3, round( math.pi, 3 ), CARS[ i ] ] )
for i in range( 2 ):
	e, n = P0[ 0 ] + 34, P0[ 1 ] - 16 + i * 14
	site[ 'lorries' ].append( [ X( e ), Z( n ), round( math.pi / 2, 3 ), ( i * 5 + 2 ) % 10 ] )
# the pad under the paddock (two edges, west to east)
site[ 'pads' ].append( [ [ c for e in range( -24, 50, 6 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] - 22 ) ) ], [ c for e in range( -24, 50, 6 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] + 2 ) ) ] ] )
# flags: Harku (H) and Estonia (N) at the gate and along the paddock, the teams (M) between the tents
for k, ( e, n ) in enumerate( [ ( GATE[ 0 ] - 6, GATE[ 1 ] + 9 ), ( GATE[ 0 ] + 0, GATE[ 1 ] + 9 ), ( GATE[ 0 ] + 6, GATE[ 1 ] + 9 ), ( GATE[ 0 ] - 6, GATE[ 1 ] - 9 ), ( GATE[ 0 ] + 0, GATE[ 1 ] - 9 ), ( GATE[ 0 ] + 6, GATE[ 1 ] - 9 ) ] ):
	site[ 'flags' ].append( [ X( e ), Z( n ), 'H' if k % 3 != 1 else 'N', k ] )
for k in range( 6 ):
	site[ 'flags' ].append( [ X( P0[ 0 ] - 22 + k * 8 ), Z( P0[ 1 ] + 6 ), 'H' if k % 2 else 'N', k ] )
for k in range( 4 ):
	site[ 'flags' ].append( [ X( P0[ 0 ] - 14 + k * 8 ), Z( P0[ 1 ] - 14 ), 'M', ( k * 3 + 1 ) % 10 ] )
# advertising boards along the paddock's edge and by the big jumps (facing the lane)
for k in range( 4 ): site[ 'boards' ].append( [ X( P0[ 0 ] - 16 + k * 10 ), Z( P0[ 1 ] + 3.5 ), 0.0, k ] )
for j in J:
	if j[ 't' ] != 'gap': continue
	e, n = j[ 'o' ]
	for k, u in enumerate( [ j[ 'L' ] + 3, j[ 'L' ] + j[ 'gap' ] / 2 + 2 ] ):
		for s in ( - 1, 1 ):
			pe, pn = pr( e, n, j[ 'h' ], u, s * ( j[ 'lw' ] / 2 + 7 ) )
			yaw = math.atan2( * dirOf( j[ 'h' ] ) ) + ( math.pi / 2 if s > 0 else - math.pi / 2 ) # faces the lane
			site[ 'boards' ].append( [ X( pe ), Z( pn ), round( yaw, 3 ), k + ( 2 if s > 0 else 0 ) ] )
# tyre walls round the paddock and at the end of the runouts
site[ 'tyres' ].append( [ c for e in range( -26, 54, 2 ) for c in ( X( P0[ 0 ] + e ), Z( P0[ 1 ] - 25 ) ) ] )
for j in J:
	if j[ 't' ] == 'kick': continue
	e, n = j[ 'o' ]; Lt = length( j )
	for s in ( - 1, 1 ):
		pts = []
		for u in np.arange( - 6, Lt + 0.1, 3 ): pe, pn = pr( e, n, j[ 'h' ], u, s * ( max( j[ 'w' ], j.get( 'lw', 0 ) ) / 2 + 12 ) ); pts += [ X( pe ), Z( pn ) ]
		site[ 'tape' ].append( pts ) # spectator tape along both sides of each jump line
# the tape: along the rim on both sides of the way in (red and white, as at a real event)
for side in ( - 1, 1 ):
	pts = []
	for k in range( 0, 15 ):
		e = DRIVE[ 0 ][ 0 ] + 8 + k * 6; pts += [ X( e ), Z( DRIVE[ 0 ][ 1 ] + side * 6.5 ) ]
	site[ 'tape' ].append( pts )

out = { 'ring': ring, 'area': round( area ), 'feats': feats, 'rolls': rolls, 'berms': berms,
	'gate': [ X( GATE[ 0 ] ), Z( GATE[ 1 ] ) ], 'drive': [ c for e, n in DRIVE for c in ( X( e ), Z( n ) ) ],
	'ramp': { 'top': [ X( RAMP[ 'top' ][ 0 ] ), Z( RAMP[ 'top' ][ 1 ] ) ], 'd': dirOf( RAMP[ 'h' ] ), 'L': RAMP[ 'L' ], 'w': RAMP[ 'w' ] },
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
	im = Image.fromarray( ( np.clip( rgb * 0.45 + hs[ ..., None ] * 0.55, 0, 1 ) * 255 ).astype( np.uint8 ) ); d = ImageDraw.Draw( im )
	PE = lambda e, n: ( ( e - E0 ) / 2, ( N1 - n ) / 2 ); PX = lambda x, z: PE( x + 542000, 6589000 - z )
	d.line( [ PX( ring[ i ], ring[ i + 1 ] ) for i in range( 0, len( ring ), 2 ) ] + [ PX( ring[ 0 ], ring[ 1 ] ) ], fill = ( 255, 255, 0 ) )
	for j in J:
		e, n = j[ 'o' ]; Lt = length( j ); w = j[ 'w' ] / 2
		q = [ pr( e, n, j[ 'h' ], 0, - w ), pr( e, n, j[ 'h' ], Lt, - w ), pr( e, n, j[ 'h' ], Lt, w ), pr( e, n, j[ 'h' ], 0, w ) ]
		d.polygon( [ PE( *p ) for p in q ], outline = ( 255, 0, 0 ) ); d.text( PE( e, n + 6 ), j[ 'id' ], fill = ( 255, 255, 255 ) )
	for b in berms: d.line( [ PX( b[ 'p' ][ i ], b[ 'p' ][ i + 1 ] ) for i in range( 0, len( b[ 'p' ] ), 2 ) ], fill = ( 255, 128, 0 ), width = 3 )
	for e, n in PILLARS: d.ellipse( [ PE( e - 3, n + 3 ), PE( e + 3, n - 3 ) ], fill = ( 255, 255, 255 ) )
	for e, n, h, c in CONTAINERS: d.rectangle( [ PE( e - 3, n + 3 ), PE( e + 3, n - 3 ) ], fill = ( 0, 120, 255 ) )
	tp = RAMP[ 'top' ]; d.line( [ PE( *tp ), PE( *pr( tp[ 0 ], tp[ 1 ], RAMP[ 'h' ], RAMP[ 'L' ], 0 ) ) ], fill = ( 0, 255, 255 ), width = 4 )
	d.line( [ PE( *DRIVE[ 0 ] ), PE( *DRIVE[ 1 ] ) ], fill = ( 200, 200, 200 ), width = 4 )
	for t in site[ 'tents' ]: d.rectangle( [ PX( t[ 0 ] - 2, t[ 1 ] - 3 ), PX( t[ 0 ] + 2, t[ 1 ] + 3 ) ], fill = ( 255, 0, 255 ) )
	for r in rolls:
		e, n = ROLL[ 0 ][ 'o' ]; d.line( [ PE( e, n ), PE( *pr( e, n, ROLL[ 0 ][ 'h' ], r[ 'n' ] * r[ 's' ], 0 ) ) ], fill = ( 0, 255, 0 ), width = 4 )
	im.save( sys.argv[ 2 ] )
