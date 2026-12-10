# cars-on-walk.py: robot 3, pavements laid over lanes (Martin, 10 Dec 2026, Tehnika tänav under the Pärnu mnt viaduct: grey
# "islands" on the road). Where the city's base map has a hole in its carriageway (a viaduct leaning over the street in the
# aerial photo it was traced from, a shadow), the ETAK traffic area filled it as raised pavement, and the game drew a kerb
# and paving across the lane. The 10 cm orthophoto says what is really there: cars stand in a lane, not on a pavement.
#
# Per street chunk: the raised pavements (`sw`, `swa`, joined into pieces) and the base map's footways, squares and islands
# (`a` types 1, 2, 5, 6) that touch a car road; car-sized blobs on the photo (the same test the paint planner masks cars
# with, scripts/paint/detect.py); a piece with two cars or more standing on it (1 m inside its edge), or one car on a piece
# under 60 m2, is a lane. Writes .cache/sweep/cars-on-walk.json and, with --write, public/walkfix.json (roads.js leaves those
# out: `walkFix`, with a check that the chunk is the one it was made for).
#
#   OF=<10 cm sheets> python3 scripts/sweep/cars-on-walk.py [x0,z0,x1,z1] [--write] [--debug folder]
import json, glob, os, sys, math, collections
import numpy as np, cv2, rasterio
from rasterio.windows import from_bounds
from rasterio.features import rasterize
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
from shapely import affinity

ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
OF = os.environ.get( 'OF', '/home/claude/ortho' )
args = [ a for a in sys.argv[ 1: ] if not a.startswith( '--' ) ]
BOX = list( map( float, args[ 0 ].split( ',' ) ) ) if args else None
WRITE = '--write' in sys.argv
DBG = sys.argv[ sys.argv.index( '--debug' ) + 1 ] if '--debug' in sys.argv else None
M = json.load( open( os.path.join( ROOT, 'public/city/manifest.json' ) ) )
GE, GN, CH = M[ 'gridE' ], M[ 'gridN' ], M[ 'chunk' ]
PX = 0.1

_sheets = {}
def sheet( e, n ):
	k = ( e, n )
	if k not in _sheets:
		f = f'{OF}/{n % 1000:03d}{e % 1000:03d}.tif'
		_sheets[ k ] = rasterio.open( f ) if os.path.exists( f ) else None
		if len( _sheets ) > 12: _sheets.pop( next( iter( _sheets ) ) )
	return _sheets[ k ]

def mosaic( E0, N0, E1, N1 ):
	W, H = int( round( ( E1 - E0 ) / PX ) ), int( round( ( N1 - N0 ) / PX ) )
	out = np.zeros( ( H, W, 3 ), np.uint8 ); have = False
	for e in range( int( E0 // 1000 ), int( ( E1 - 1e-6 ) // 1000 ) + 1 ):
		for n in range( int( N0 // 1000 ), int( ( N1 - 1e-6 ) // 1000 ) + 1 ):
			r = sheet( e, n )
			if r is None: continue
			a0, b0, a1, b1 = max( E0, e * 1000 ), max( N0, n * 1000 ), min( E1, e * 1000 + 1000 ), min( N1, n * 1000 + 1000 )
			if a1 <= a0 or b1 <= b0: continue
			win = from_bounds( a0, b0, a1, b1, r.transform )
			a = r.read( [ 1, 2, 3 ], window = win, out_shape = ( 3, int( round( ( b1 - b0 ) / PX ) ), int( round( ( a1 - a0 ) / PX ) ) ) ).transpose( 1, 2, 0 )
			c0, r0 = int( round( ( a0 - E0 ) / PX ) ), int( round( ( N1 - b1 ) / PX ) )
			out[ r0 : r0 + a.shape[ 0 ], c0 : c0 + a.shape[ 1 ] ] = a; have = True
	return out if have else None

def cars( img ):
	G = cv2.cvtColor( img, cv2.COLOR_RGB2GRAY )
	opc = cv2.morphologyEx( G, cv2.MORPH_OPEN, cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 13, 13 ) ) ).astype( np.int16 )
	cl = cv2.morphologyEx( G, cv2.MORPH_CLOSE, cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 13, 13 ) ) ).astype( np.int16 )
	asph = cv2.medianBlur( G, 61 ).astype( np.int16 )
	odd = ( ( ( opc - asph ) > 26 ) | ( ( asph - cl ) > 26 ) ).astype( np.uint8 )
	odd = cv2.morphologyEx( odd, cv2.MORPH_OPEN, np.ones( ( 9, 9 ), np.uint8 ) )
	n, lab, st, cen = cv2.connectedComponentsWithStats( odd, 8 )
	out = []
	for k in range( 1, n ):
		a = st[ k, 4 ] * PX * PX
		if a < 3.5 or a > 22: continue
		ys, xs = np.where( lab[ st[ k, 1 ] : st[ k, 1 ] + st[ k, 3 ], st[ k, 0 ] : st[ k, 0 ] + st[ k, 2 ] ] == k )
		( _, _ ), ( w, h ), _ = cv2.minAreaRect( np.stack( [ xs, ys ], 1 ).astype( np.float32 ) )
		lo, hi = sorted( ( w * PX, h * PX ) )
		if not ( 1.3 <= lo <= 2.6 and 3.0 <= hi <= 6.2 ): continue # a car seen from above: 1.6..2.1 x 3.8..5.2 m, with its shadow
		out.append( ( cen[ k ][ 0 ], cen[ k ][ 1 ] ) )
	return out

found = {}; total = collections.Counter()
files = sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) )
for fi, f in enumerate( files ):
	for line in open( f ):
		key, js = line.split( '\t', 1 )
		if '"sw"' not in js and '"swa"' not in js and '"a"' not in js: continue
		cx, cy = map( int, key.split( '_' ) )
		ox, oz = GE + cx * CH - 542000, - ( GN + cy * CH - 6589000 )
		if BOX and ( ox + 250 < BOX[ 0 ] or ox > BOX[ 2 ] or oz < BOX[ 1 ] or oz - 250 > BOX[ 3 ] ): continue
		d = json.loads( js )
		roads = [ LineString( list( zip( p[ 7 ][ 0::2 ], p[ 7 ][ 1::2 ] ) ) ).buffer( p[ 1 ] / 2, cap_style = 2 ) for p in d.get( 'w', [] ) if p[ 4 ] == 0 and p[ 0 ] <= 3 and len( p[ 7 ] ) >= 4 and not ( len( p ) > 10 and p[ 10 ] ) ]
		if not roads: continue
		RU = unary_union( roads ).buffer( 1.5 )
		# pieces: raised pavement triangles joined by shared vertices; base map polygons as they are
		pieces = []
		for nm in ( 'sw', 'swa' ):
			S = d.get( nm )
			if not S: continue
			V, I = S[ 'v' ], S[ 'i' ]; nt = len( I ) // 3
			par = list( range( nt ) ); vt = {}
			def root( i ):
				while par[ i ] != i: par[ i ] = par[ par[ i ] ]; i = par[ i ]
				return i
			for t in range( nt ):
				for q in I[ t * 3 : t * 3 + 3 ]:
					kq = ( round( V[ 2 * q ], 2 ), round( V[ 2 * q + 1 ], 2 ) )
					if kq in vt: par[ root( t ) ] = root( vt[ kq ] )
					else: vt[ kq ] = t
			G = collections.defaultdict( list )
			for t in range( nt ): G[ root( t ) ].append( t )
			for ts in G.values():
				pg = unary_union( [ Polygon( [ ( V[ 2 * I[ 3 * t + e ] ], V[ 2 * I[ 3 * t + e ] + 1 ] ) for e in range( 3 ) ] ) for t in ts ] ).buffer( 0.01 )
				pieces.append( ( nm, ts, pg ) )
		for ai, ( t, flat ) in enumerate( d.get( 'a', [] ) ):
			if t in ( 1, 2, 5, 6 ) and len( flat ) >= 6: pieces.append( ( 'a', [ ai ], Polygon( list( zip( flat[ 0::2 ], flat[ 1::2 ] ) ) ).buffer( 0 ) ) )
		pieces = [ p for p in pieces if p[ 2 ].area >= 6 and p[ 2 ].intersects( RU ) ]
		if not pieces: continue
		E0, N0 = ox + 542000 - 10, 6589000 - oz - 10; E1, N1 = E0 + 270, N0 + 270
		img = mosaic( E0, N0, E1, N1 )
		if img is None: continue
		C = cars( img )
		if not C: continue
		CP = [ Point( E0 + x * PX - 542000, 6589000 - ( N1 - y * PX ) ) for x, y in C ]
		for nm, ids, pg in pieces:
			inner = pg.buffer( - 1.0 )
			if inner.is_empty: continue
			n = sum( 1 for p in CP if inner.contains( p ) )
			if n >= 2 or ( n == 1 and pg.area < 60 ):
				e = found.setdefault( key, { 'chk': [ len( d.get( 'w', [] ) ), len( d.get( 'a', [] ) ), len( ( d.get( 'sw' ) or {} ).get( 'i', [] ) ), len( ( d.get( 'swa' ) or {} ).get( 'i', [] ) ) ] } )
				e.setdefault( nm, [] ).extend( ids ); total[ nm ] += 1
				e.setdefault( 'at', [] ).append( [ nm, round( pg.centroid.x, 1 ), round( pg.centroid.y, 1 ), round( pg.area ), n ] )
				if DBG:
					os.makedirs( DBG, exist_ok = True )
					b = pg.bounds; m = 6
					c0, c1 = int( ( b[ 0 ] - m + 542000 - E0 ) / PX ), int( ( b[ 2 ] + m + 542000 - E0 ) / PX )
					r0, r1 = int( ( N1 - ( 6589000 - ( b[ 1 ] - m ) ) ) / PX ), int( ( N1 - ( 6589000 - ( b[ 3 ] + m ) ) ) / PX )
					crop = img[ max( 0, r0 ) : r1, max( 0, c0 ) : c1 ].copy()
					pts = np.array( [ ( ( x + 542000 - E0 ) / PX - max( 0, c0 ), ( N1 - ( 6589000 - z ) ) / PX - max( 0, r0 ) ) for x, z in pg.exterior.coords ] if pg.geom_type == 'Polygon' else [], np.int32 )
					if len( pts ): cv2.polylines( crop, [ pts ], True, ( 255, 0, 255 ), 2 )
					cv2.imwrite( f'{DBG}/{key}_{nm}_{ids[ 0 ]}.jpg', cv2.cvtColor( crop, cv2.COLOR_RGB2BGR ) )
	if fi % 40 == 0: print( fi, '/', len( files ), dict( total ), flush = True )

os.makedirs( os.path.join( ROOT, '.cache', 'sweep' ), exist_ok = True )
json.dump( found, open( os.path.join( ROOT, '.cache', 'sweep', 'cars-on-walk.json' ), 'w' ) )
print( 'chunks', len( found ), dict( total ) )
if WRITE:
	out = { k: { kk: vv for kk, vv in v.items() if kk != 'at' } for k, v in found.items() }
	json.dump( out, open( os.path.join( ROOT, 'public', 'walkfix.json' ), 'w' ), separators = ( ',', ':' ) )
	print( 'public/walkfix.json written' )
