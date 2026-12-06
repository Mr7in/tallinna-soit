# The big shopping centres, built by hand from measured data -> src/malls-data.json (read by src/malls.js).
#   python3 scripts/malls/build-malls.py <osm.pkl from scripts/parking/osm.py> <folder of 1 m DSM sheets>
# Masses: the OSM outline cut into roof terraces by the lidar surface model (massing.py). Car parks: the ramps follow
# the lidar profile of the mapped ramp (Kristiine, Rocca al Mare), the roof decks are the terraces the cars stand on
# in the orthophoto; a multi-storey car park (Ülemiste) is built as a scissor-ramp garage on its measured outline and
# top deck height; the underground car parks (Mustika, Ülemiste) go in through a portal in the wall where the mapped
# driveway meets the building. Every height is absolute (game y = metres above sea level, like the lidar).
import sys, os, json, pickle, math, numpy as np
sys.path.insert( 0, os.path.dirname( __file__ ) )
from massing import outline, terraces, dsm_grid
from shapely.geometry import Polygon, Point, LineString, MultiPolygon, box
from shapely.ops import unary_union, triangulate
from shapely import affinity

OSM, DSM = sys.argv[ 1 ], sys.argv[ 2 ]
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
D = pickle.load( open( OSM, 'rb' ) )

# terrain of the game (5 m grid, smoothed) so walls and ramps start on the ground the game draws
def gh( x, z ):
	E, N = x + 542000, 6589000 - z; span = 2000
	tx, ty = int( ( E - 526000 ) // span ), int( ( N - 6570000 ) // span )
	k = f'{tx}_{ty}'
	if k not in gh.T: gh.T[ k ] = np.fromfile( f'{ROOT}/public/city/s_{k}.bin', np.int16 ).reshape( 401, 401 ) / 20
	d = gh.T[ k ]; gx = ( E - 526000 - tx * span ) / 5; gy = ( N - 6570000 - ty * span ) / 5
	x0, y0 = int( gx ), int( gy ); ax, ay = gx - x0, gy - y0
	return float( ( d[ y0, x0 ] * ( 1 - ax ) + d[ y0, x0 + 1 ] * ax ) * ( 1 - ay ) + ( d[ y0 + 1, x0 ] * ( 1 - ax ) + d[ y0 + 1, x0 + 1 ] * ax ) * ay )
gh.T = {}

def dsm( x, z ):
	g = dsm_grid( DSM, math.floor( x ), math.floor( z ), math.floor( x ) + 1, math.floor( z ) + 1 )
	return float( g[ 0, 0 ] )

def rings( P ):
	out = []
	for g in ( P.geoms if hasattr( P, 'geoms' ) else [ P ] ):
		if g.geom_type != 'Polygon' or g.area < 4: continue
		g = g.simplify( 0.3 )
		ex = list( g.exterior.coords )[ : - 1 ]
		if Polygon( ex ).exterior.is_ccw: ex = ex[ : : - 1 ]
		hs = []
		for r in g.interiors:
			c = list( r.coords )[ : - 1 ]
			if not Polygon( c ).exterior.is_ccw: c = c[ : : - 1 ]
			if Polygon( c ).area > 4: hs.append( [ [ round( a, 2 ), round( b, 2 ) ] for a, b in c ] )
		out.append( ( [ [ round( a, 2 ), round( b, 2 ) ] for a, b in ex ], hs ) )
	return out

# where the outside of a wall looks onto a car park or a street, its ground floor is a glazed shop front
PARK = unary_union( [ Polygon( p ).buffer( 0 ) for p, t, r in D[ 'ways' ].values() if t.get( 'amenity' ) == 'parking' and len( p ) > 3 and t.get( 'parking' ) in ( None, 'surface' ) ] )
ROADS = [ LineString( p ) for p, t, r in D[ 'ways' ].values() if t.get( 'highway' ) in ( 'service', 'tertiary', 'secondary', 'primary', 'residential', 'unclassified', 'pedestrian', 'footway' ) and len( p ) > 1 and not t.get( 'layer' ) ]
from shapely.strtree import STRtree
RT = STRtree( ROADS )
def front( ax, az, bx, bz ):
	L = math.hypot( bx - ax, bz - az )
	if L < 3: return 0
	nx, nz = ( bz - az ) / L, - ( bx - ax ) / L # outward for a clockwise ring in x right, z down? decided below by test
	return ( nx, nz )

def convex_pieces( P ):
	# Hertel-Mehlhorn: triangles of the outline merged while they stay convex (cut prisms for the map's buildings)
	tris = [ t for t in triangulate( P ) if P.buffer( 0.01 ).contains( t.representative_point() ) and P.intersection( t ).area > 0.5 * t.area ]
	parts = [ t for t in tris ]
	merged = True
	while merged:
		merged = False
		for i in range( len( parts ) ):
			for j in range( i + 1, len( parts ) ):
				a, b = parts[ i ], parts[ j ]
				if a.intersection( b ).length < 0.5: continue
				u = a.union( b )
				if u.geom_type == 'Polygon' and abs( u.convex_hull.area - u.area ) < 0.5:
					parts[ i ] = u.convex_hull; parts.pop( j ); merged = True; break
			if merged: break
	return parts

def ccw( pts ):
	return Polygon( pts ).exterior.is_ccw

def way_pts( w ): return D[ 'ways' ][ w ][ 0 ]

def ramp_profile( pts, s0 = None, s1 = None, w = 7, ground_start = True, step = 3 ):
	# the lidar along a mapped ramp: the median of the cells across the lanes, made monotonic, the start brought to the ground
	P = np.array( pts, float )
	segs = []; acc = 0
	for a, b in zip( P[ : - 1 ], P[ 1 : ] ):
		L = np.linalg.norm( b - a ); segs.append( ( a, b, L, acc ) ); acc += L
	S = np.arange( 0, acc + 0.01, step )
	if S[ - 1 ] < acc: S = np.append( S, acc )
	out = []
	for s in S:
		for a, b, L, a0 in segs:
			if s <= a0 + L + 1e-6:
				u = ( b - a ) / L; q = a + u * ( s - a0 ); n = np.array( ( - u[ 1 ], u[ 0 ] ) )
				hs = [ dsm( *( q + n * o ) ) for o in ( - 1.5, 0, 1.5 ) ]
				out.append( [ q[ 0 ], q[ 1 ], float( np.median( hs ) ), s ] ); break
	return out

def smooth_monotonic( prof, y0, y1 ):
	ys = np.array( [ p[ 2 ] for p in prof ] )
	ys = np.clip( ys, min( y0, y1 ), max( y0, y1 ) )
	if y1 >= y0: ys = np.maximum.accumulate( ys )
	else: ys = np.minimum.accumulate( ys )
	k = np.ones( 3 ) / 3
	for _ in range( 3 ): ys[ 1 : - 1 ] = np.convolve( ys, k, 'same' )[ 1 : - 1 ]
	ys[ 0 ] = y0; ys[ - 1 ] = y1
	# no stretch steeper than 14 %: from the top down, a point is raised (or lowered) to stay within reach of the next
	S = np.array( [ p[ 3 ] for p in prof ] ); G = 0.14
	for i in range( len( ys ) - 2, 0, - 1 ):
		d = abs( S[ i + 1 ] - S[ i ] ) * G
		if y1 >= y0: ys[ i ] = max( ys[ i ], ys[ i + 1 ] - d )
		else: ys[ i ] = min( ys[ i ], ys[ i + 1 ] + d )
	return [ [ round( p[ 0 ], 2 ), round( p[ 1 ], 2 ), round( float( y ), 2 ) ] for p, y in zip( prof, ys ) ]

def terrace_at( T, x, z ):
	best = None
	for k, ( y, P ) in enumerate( T ):
		d = P.distance( Point( x, z ) )
		if best is None or d < best[ 0 ]: best = ( d, k )
	return best[ 1 ]

def link_ramp( T, lo, hi, at, w = 7.5, grade = 0.12 ):
	# a straight ramp on the lower roof, square to the higher roof's edge, its top on that edge: the place along the
	# border nearest 'at' where the whole ramp lies on the lower roof and the top lands on the higher one
	yl, Pl = T[ lo ]; yh, Ph = T[ hi ]
	L = ( yh - yl ) / grade
	brd = Ph.boundary.intersection( Pl.buffer( 1.2 ) )
	cands = []
	for g in ( brd.geoms if hasattr( brd, 'geoms' ) else [ brd ] ):
		if g.is_empty or g.length < 1: continue
		for t in np.arange( 0, g.length, 1.0 ):
			cands.append( np.array( g.interpolate( t ).coords[ 0 ] ) )
	cands.sort( key = lambda p: np.linalg.norm( p - np.array( at ) ) )
	for m in cands:
		near = [ c for c in cands if np.linalg.norm( c - m ) < 8 ]
		if len( near ) < 4: continue
		c0 = np.mean( near, axis = 0 ); _, _, vt = np.linalg.svd( np.array( near ) - c0 ); u = vt[ 0 ]; n = np.array( ( - u[ 1 ], u[ 0 ] ) )
		for sgn in ( 1, - 1 ):
			nn = n * sgn
			p0 = m + nn * L
			R = Polygon( [ tuple( m + u * w / 2 ), tuple( m - u * w / 2 ), tuple( p0 - u * w / 2 ), tuple( p0 + u * w / 2 ) ] )
			top = Polygon( [ tuple( m + u * w / 3 ), tuple( m - u * w / 3 ), tuple( m - u * w / 3 - nn * 5 ), tuple( m + u * w / 3 - nn * 5 ) ] )
			if Pl.buffer( 1.0 ).intersection( R ).area > 0.97 * R.area and Ph.buffer( 0.5 ).contains( top ):
				return { 'pts': [ [ round( float( p0[ 0 ] ), 2 ), round( float( p0[ 1 ] ), 2 ), round( yl, 2 ) ], [ round( float( m[ 0 ] ), 2 ), round( float( m[ 1 ] ), 2 ), round( yh, 2 ) ] ], 'w': w, 'kind': 'roof' }
	print( 'link ramp: no place found', yl, yh ); return None

SITES = [
	dict( id = 'kristiine', name = 'Kristiine keskus', ids = [ 26866303 ], sign = 'KRISTIINE KESKUS',
		style = dict( wall = '#d3d5d6', band = '#596068', accent = '#e33b6d', glass = '#5d7a92' ),
		decks = [ ( - 860, 1080 ), ( - 820, 1185, 'full' ) ],
		bridge = dict( way = 142529339, rev = False, w = 7.5, s0 = 3, s1 = 117, straight = True ),
		# the ramp runs on into the south-east block: a covered parking floor level with the main roof under the 21.8 m deck
		covered = [ ( ( - 820, 1185 ), 18.6 ) ],
		anchors = [ ( 'Coop', ( - 994, 1130 ) ), ( 'H&M', ( - 1022, 1069 ) ), ( 'Apollo', ( - 869, 1189 ) ), ( 'JYSK', ( - 858, 1075 ) ), ( 'Deichmann', ( - 993, 1142 ) ), ( 'Apranga', ( - 930, 1104 ) ), ( 'MyFitness', ( - 825, 1215 ) ) ],
		names = [ ( - 940, 1205 ), ( - 800, 1225 ), ( - 1010, 1110 ) ] ),
	dict( id = 'rocca', name = 'Rocca al Mare keskus', ids = [ 26846079 ], sign = 'ROCCA AL MARE',
		style = dict( wall = '#dedcd5', band = '#5a5f66', accent = '#c8102e', glass = '#56748c' ),
		decks = [ ( - 5005, 1100, 'full' ) ],
		bridge = dict( way = 262211941, rev = False, w = 8, s0 = 0, s1 = 159 ),
		anchors = [ ( 'Coop', ( - 5060, 1190 ) ), ( 'Selver', ( - 4900, 1180 ) ), ( 'Euronics', ( - 4920, 1150 ) ), ( 'New Yorker', ( - 4990, 1230 ) ), ( 'Lindex', ( - 5030, 1210 ) ), ( 'Apollo', ( - 4960, 1120 ) ) ],
		names = [ ( - 4990, 1235 ), ( - 4870, 1100 ), ( - 5100, 1130 ) ] ),
	dict( id = 'mustika', name = 'Mustika keskus', ids = [ 26850674 ], sign = 'MUSTIKA',
		style = dict( wall = '#c9cdd2', band = '#45487a', accent = '#4b3fa0', glass = '#566f88' ),
		under = dict( portal = ( - 3141, 2947 ), box = ( - 3265, 2895, - 3143, 2975 ), depth = 3.6, len = 30, w = 7 ),
		anchors = [ ( 'Coop', ( - 3300, 2960 ) ), ( 'JYSK', ( - 3200, 2975 ) ), ( 'Euronics', ( - 3250, 2975 ) ) ],
		names = [ ( - 3230, 2980 ), ( - 3141, 2930 ), ( - 3360, 2930 ) ] ),
	dict( id = 'ulemiste', name = 'Ülemiste keskus', rels = [ 3246799 ], sign = 'ÜLEMISTE',
		style = dict( wall = '#e2e2de', band = '#4d555e', accent = '#0b8fc6', glass = '#4f6b83' ),
		garage = dict( way = 878593347, top = 54.4, levels = 4 ),
		under = dict( portal = ( 3209, 1612 ), dir = ( - 1, 0 ), box = ( 3112, 1598, 3207, 1722 ), depth = 3.8, len = 32, w = 7.5 ),
		anchors = [ ( 'Rimi', ( 3150, 1660 ) ), ( 'Zara', ( 3060, 1640 ) ), ( 'Sportland', ( 3050, 1560 ) ), ( 'H&M', ( 3040, 1700 ) ), ( 'Euronics', ( 3070, 1720 ) ), ( 'JYSK', ( 3080, 1520 ) ) ],
		names = [ ( 3100, 1730 ), ( 3215, 1650 ), ( 3030, 1505 ) ] ),
	dict( id = 'nautica', name = 'Nautica', ids = [ 8064113 ], sign = 'NAUTICA',
		style = dict( wall = '#dcdcd6', band = '#3c5670', accent = '#1e6aa8', glass = '#4d6b85' ),
		anchors = [ ( 'Rimi', ( 1250, -480 ) ), ( 'Sports Direct', ( 1320, -560 ) ), ( 'Sinsay', ( 1230, -560 ) ) ],
		names = [ ( 1200, -470 ), ( 1330, -600 ), ( 1290, -460 ) ] ),
	# Tondi (Martin, 5 Dec: "the Tondi area must look good"): the map gives neither building a name, so the rule below misses them.
	# K-Rauta's timber yard is the hole of its outline (`holes`).
	dict( id = 'tondi-selver', name = 'Tondi Selver', ids = [ 26888591 ], sign = 'SELVER', auto = True, names = [ ( - 1430, 3765 ), ( - 1405, 3713 ) ],
		style = dict( wall = '#d9dad8', band = '#5d6268', accent = '#e2001a', glass = '#56748c', sign = '#e2001a' ) ),
	dict( id = 'tondi-krauta', name = 'K-Rauta Tondi', rels = [ 1214786 ], sign = 'K-RAUTA', auto = True, holes = True,
		style = dict( wall = '#e4e5e3', band = '#12357a', accent = '#f39200', glass = '#56748c', sign = '#12357a' ) ),
	# Vanasadam (Martin, 6 Dec 2026: the port's terminals drawn, not photo walls). The A-terminal's main block is not in OSM
	# (only its small west wing is): its outline is traced off the lidar surface model (`poly`, game x / z).
	dict( id = 'd-terminal', name = 'D-terminal', ids = [ 26886044, 978710326 ], sign = 'D-TERMINAL', auto = True, names = [ ( 1470, -712 ), ( 1560, -800 ) ],
		style = dict( wall = '#d6dadd', band = '#2c3e55', accent = '#0b5ea8', glass = '#4a6a86', sign = '#0b5ea8' ) ),
	dict( id = 'a-terminal', name = 'A-terminal', ids = [ 26904872 ], sign = 'A-TERMINAL', auto = True, names = [ ( 1196, -925 ) ],
		poly = [ ( 1225, - 860.5 ), ( 1199.5, - 907 ), ( 1184.5, - 938 ), ( 1208, - 949.5 ), ( 1221, - 952 ), ( 1225.5, - 939 ), ( 1242.5, - 906 ), ( 1254, - 881.5 ) ],
		style = dict( wall = '#e3e1da', band = '#3a4654', accent = '#0b5ea8', glass = '#4f6f8a', sign = '#0b5ea8' ) ),
	dict( id = 'kruiisiterminal', name = 'Kruiisiterminal', ids = [ 1044490747 ], sign = 'KRUIISITERMINAL', auto = True, names = [ ( 1395, -1215 ) ],
		style = dict( wall = '#cfd3d4', band = '#33414f', accent = '#0b5ea8', glass = '#4a6c88', sign = '#0b5ea8' ) ),
]

# the other big shops of the play area: hypermarkets, DIY and furniture stores, the smaller centres. Built the same way
# (lidar masses, drawn walls, the name on the fronts), without car parks. Not in the city centre (its department stores
# keep their photo walls: the photos carry the real shop windows) and not where the shop shares its block with flats.
AREA = Polygon( json.load( open( f'{ROOT}/scripts/area.json' ) ) ) if os.path.exists( f'{ROOT}/scripts/area.json' ) else None
KINDS = ( 'mall', 'department_store', 'doityourself', 'furniture', 'electronics', 'supermarket', 'wholesale', 'hardware', 'car' )
taken = unary_union( [ outline( D, S.get( 'ids', [] ), S.get( 'rels', [] ) ) for S in SITES ] ).buffer( 20 )
CENTRE = box( - 600, - 900, 1700, 750 )
seen = set()
for wid, ( pts, t, refs ) in sorted( D[ 'ways' ].items() ):
	if len( pts ) < 4 or not t.get( 'building' ) or not t.get( 'name' ): continue
	if t.get( 'shop' ) not in KINDS and not ( t.get( 'building' ) == 'retail' ): continue
	P = Polygon( pts ).buffer( 0 )
	if P.area < ( 2500 if t.get( 'shop' ) in KINDS else 4000 ) or P.intersects( taken ) or P.intersects( CENTRE ): continue
	if t.get( 'building' ) in ( 'apartments', 'residential', 'office' ) or float( ( t.get( 'height' ) or '0' ).split( ';' )[ 0 ] or 0 ) > 30: continue
	E, N = P.centroid.x + 542000, 6589000 - P.centroid.y
	if AREA is not None and not AREA.contains( Point( E, N ) ): continue
	name = t[ 'name' ].replace( '&amp;', '&' )
	if ( name, round( P.centroid.x / 300 ), round( P.centroid.y / 300 ) ) in seen: continue
	seen.add( ( name, round( P.centroid.x / 300 ), round( P.centroid.y / 300 ) ) )
	SITES.append( dict( id = f'w{wid}', name = name, ids = [ wid ], sign = name, auto = True,
		style = dict( wall = '#d6d7d5', band = '#5a6067', accent = '#3d6f9e', glass = '#56748c' ) ) )
print( len( SITES ), 'sites' )

def wall_edges( rings_ ):
	for ex, hs in rings_:
		for R in [ ex ] + hs:
			for i in range( len( R ) ):
				yield R[ i ], R[ ( i + 1 ) % len( R ) ]

def nearest_wall( F, at, minlen = 8 ):
	best = None
	for g in ( F.geoms if hasattr( F, 'geoms' ) else [ F ] ):
		c = list( g.exterior.coords )
		for a, b in zip( c[ : - 1 ], c[ 1 : ] ):
			s = LineString( [ a, b ] )
			if s.length < minlen: continue
			d = s.distance( Point( at ) )
			if best is None or d < best[ 0 ]: best = ( d, a, b )
	return best

# ONLY=id,id builds just those sites and puts them into the published list (the lidar sheets of the others are not needed)
ONLY = [ v for v in os.environ.get( 'ONLY', '' ).split( ',' ) if v ]
out = []
for S in SITES:
	F = outline( D, S.get( 'ids', [] ), S.get( 'rels', [] ) )
	if S.get( 'poly' ): F = F.union( Polygon( S[ 'poly' ] ).buffer( 0 ) ).buffer( 0.7, join_style = 2 )  # a narrow gap between the two outlines is closed
	if F.geom_type == 'MultiPolygon': F = max( F.geoms, key = lambda g: g.area )
	if ONLY and S[ 'id' ] not in ONLY: continue
	F = Polygon( F.exterior ).buffer( 0 ) if S[ 'id' ] != 'ulemiste' and not S.get( 'holes' ) else F
	site = dict( id = S[ 'id' ], name = S[ 'name' ], style = S[ 'style' ], blocks = [], ramps = [], garages = [], under = [], signs = [], portals = [], cut = [] )
	G = None
	if 'garage' in S:
		gp = Polygon( way_pts( S[ 'garage' ][ 'way' ] ) ).buffer( 0 )
		mr = gp.minimum_rotated_rectangle
		c = list( mr.exterior.coords )[ : 4 ]
		e = [ ( np.array( c[ ( i + 1 ) % 4 ] ) - np.array( c[ i ] ) ) for i in range( 4 ) ]
		k = int( np.argmax( [ np.linalg.norm( v ) for v in e[ : 2 ] ] ) ) # long side
		o = np.array( c[ k ] ); u = e[ k ] / np.linalg.norm( e[ k ] ); L = float( np.linalg.norm( e[ k ] ) ); Wd = float( np.linalg.norm( e[ ( k + 1 ) % 4 ] ) )
		v = e[ ( k + 1 ) % 4 ] / Wd
		gy = min( gh( *p ) for p in c )
		top = S[ 'garage' ][ 'top' ]; n = S[ 'garage' ][ 'levels' ]
		lv = [ round( gy + ( top - gy ) * i / n, 2 ) for i in range( n + 1 ) ]
		site[ 'garages' ].append( dict( o = [ round( o[ 0 ], 2 ), round( o[ 1 ], 2 ) ], u = [ round( u[ 0 ], 5 ), round( u[ 1 ], 5 ) ], v = [ round( v[ 0 ], 5 ), round( v[ 1 ], 5 ) ], len = round( L, 2 ), wid = round( Wd, 2 ), levels = lv ) )
		G = mr.buffer( 0.3, join_style = 2 )
		F = F.difference( G ).buffer( - 0.2, join_style = 2 ).buffer( 0.2, join_style = 2 )
		if F.geom_type == 'MultiPolygon': F = max( F.geoms, key = lambda g: g.area )
	T, _ = terraces( F, DSM )
	# no lidar there, or a building lower than a storey: leave the map's own block
	g0 = min( gh( *p ) for p in list( F.exterior.coords )[ : : max( 1, len( F.exterior.coords ) // 40 ) ] )
	T = [ ( y, P ) for y, P in T if y > g0 + 2.5 ]
	if not T or sum( P.area for _, P in T ) < 0.8 * F.area:
		print( 'skip', S[ 'id' ], S[ 'name' ], 'no lidar' ); continue
	# merge neighbouring terraces within 0.6 m of each other
	merged = True
	while merged:
		merged = False
		for i in range( len( T ) ):
			for j in range( i + 1, len( T ) ):
				if abs( T[ i ][ 0 ] - T[ j ][ 0 ] ) < 0.6 and T[ i ][ 1 ].buffer( 0.3 ).intersects( T[ j ][ 1 ] ):
					a, b = T[ i ], T[ j ]; y = ( a[ 0 ] * a[ 1 ].area + b[ 0 ] * b[ 1 ].area ) / ( a[ 1 ].area + b[ 1 ].area )
					T[ i ] = ( y, a[ 1 ].union( b[ 1 ] ).buffer( 0.05, join_style = 2 ).buffer( - 0.05, join_style = 2 ) ); T.pop( j ); merged = True; break
			if merged: break
	decks = set( terrace_at( T, *p[ : 2 ] ) for p in S.get( 'decks', [] ) )
	full = set( terrace_at( T, *p[ : 2 ] ) for p in S.get( 'decks', [] ) if len( p ) > 2 )
	# a car park roof has nothing standing on it but stair and lift heads: small terraces on or against a whole deck
	# (lidar spots, cars, skylights read as blocks) are folded into the deck
	if full:
		keep = []
		for k in range( len( T ) ):
			if k in full: continue
			y, P = T[ k ]
			for f in full:
				yf, Pf = T[ f ]
				if P.area < 1000 and Pf.convex_hull.buffer( 2 ).contains( P.representative_point() ) and P.distance( Pf ) < 1.0:
					T[ f ] = ( yf, Pf.union( P ).buffer( 0.05, join_style = 2 ).buffer( - 0.05, join_style = 2 ) ); P = None; break
			if P is not None: keep.append( k )
		order = sorted( keep + list( full ) )
		idx = { k: i for i, k in enumerate( order ) }
		T = [ T[ k ] for k in order ]; decks = set( idx[ k ] for k in decks if k in idx ); full = set( idx[ k ] for k in full )
	# where the bays are painted: the mapped roof car parks and 9 m either side of the mapped aisles on the roof
	bays = [ Polygon( p ).buffer( 0 ) for p, t, r in D[ 'ways' ].values() if t.get( 'amenity' ) == 'parking' and t.get( 'parking' ) in ( 'rooftop', 'multi-storey' ) and len( p ) > 3 ]
	bays += [ LineString( p ).buffer( 9, cap_style = 2 ) for p, t, r in D[ 'ways' ].values() if t.get( 'service' ) == 'parking_aisle' and ( t.get( 'layer' ) or t.get( 'level' ) not in ( None, '0', '-1' ) ) and len( p ) > 1 ]
	BAYS = unary_union( [ b for b in bays if b.distance( F ) < 1 ] ).intersection( F ) if bays else Polygon()
	for k, ( y, P ) in enumerate( T ):
		for ex, hs in rings( P ):
			bl = dict( y = round( y, 2 ), p = ex, h = hs, deck = 1 if k in decks else 0 )
			cov = [ c for c in S.get( 'covered', [] ) if terrace_at( T, *c[ 0 ] ) == k ]
			if cov: bl[ 'cover' ] = cov[ 0 ][ 1 ]
			if k in decks and k not in full:
				Q = Polygon( ex, hs ).intersection( BAYS ).buffer( - 0.5, join_style = 2 ).buffer( 0.5, join_style = 2 )
				bl[ 'bays' ] = [ dict( p = e, h = h ) for e, h in rings( Q ) if Polygon( e ).area > 150 ]
			site[ 'blocks' ].append( bl )
	# ramps
	if 'bridge' in S:
		B = S[ 'bridge' ]; pts = way_pts( B[ 'way' ] )
		prof = ramp_profile( pts )
		prof = [ p for p in prof if B[ 's0' ] <= p[ 3 ] <= B[ 's1' ] ]
		dk = [ T[ k ][ 0 ] for k in decks ]
		end = prof[ - 1 ]; yd = min( dk, key = lambda y: abs( y - end[ 2 ] ) )
		y0 = gh( prof[ 0 ][ 0 ], prof[ 0 ][ 1 ] ) + 0.06
		# the first point on the ground: walk back until the lidar is within 0.3 m of the terrain
		# the lidar near the foot reads the parapets: the foot is where the measured grade, carried back, meets the ground
		sl = np.polyfit( [ p[ 3 ] for p in prof[ : 8 ] ], [ p[ 2 ] for p in prof[ : 8 ] ], 1 )
		g = max( 0.06, min( 0.13, sl[ 0 ] ) )
		ys = [ p[ 2 ] for p in prof ]
		s_ground = prof[ 0 ][ 3 ] - max( 0.0, ( np.median( ys[ : 4 ] ) - y0 ) / g - 4.5 )
		P0 = np.array( pts[ 0 ], float ); P1 = np.array( pts[ 1 ], float ); u0 = ( P1 - P0 ) / np.linalg.norm( P1 - P0 )
		q = P0 + u0 * s_ground
		y0 = gh( *q ) + 0.06
		prof = [ [ q[ 0 ], q[ 1 ], y0, s_ground ] ] + [ [ p[ 0 ], p[ 1 ], max( y0, min( p[ 2 ], y0 + g * ( p[ 3 ] - s_ground ) ) if p[ 3 ] - s_ground < 20 else p[ 2 ] ), p[ 3 ] ] for p in prof ]
		pr = smooth_monotonic( prof, y0, yd )
		# at the top the ramp turns onto the deck it reaches: straight on if that is the deck, else to the side the deck is
		E = np.array( pr[ - 1 ][ : 2 ] ); u = E - np.array( pr[ - 2 ][ : 2 ] ); u /= np.linalg.norm( u ); n = np.array( ( - u[ 1 ], u[ 0 ] ) )
		dkP = unary_union( [ T[ k ][ 1 ] for k in decks if abs( T[ k ][ 0 ] - yd ) < 0.3 ] )
		for d_ in ( ( u, ) if B.get( 'straight' ) else ( u, n, - n ) ):
			if B.get( 'straight' ) or dkP.contains( Point( *( E + d_ * 10 ) ) ):
				if d_ is not u: pr.append( [ round( float( ( E + u * 2 )[ 0 ] ), 2 ), round( float( ( E + u * 2 )[ 1 ] ), 2 ), round( yd, 2 ) ] )
				for t in ( 6, 12 ):
					q = E + u * ( 2 if d_ is not u else 0 ) + d_ * t; pr.append( [ round( float( q[ 0 ] ), 2 ), round( float( q[ 1 ] ), 2 ), round( yd, 2 ) ] )
				break
		site[ 'ramps' ].append( dict( pts = pr, w = B[ 'w' ], kind = 'bridge', way = B[ 'way' ] ) )
		# where the ramp still climbs inside the outline, the roof terrace gets a slot for it (else the deck would lie over it)
		segs = [ LineString( [ p[ : 2 ], q[ : 2 ] ] ).buffer( B[ 'w' ] / 2 + 0.3, cap_style = 2 ) for p, q in zip( pr[ : - 1 ], pr[ 1 : ] ) if min( p[ 2 ], q[ 2 ] ) < yd - 0.15 ]
		if segs:
			cor = unary_union( segs ).buffer( 0.6, join_style = 1 ).buffer( - 0.3, join_style = 1 )
			nb = []
			for bl in site[ 'blocks' ]:
				P = Polygon( bl[ 'p' ], bl[ 'h' ] )
				if not P.intersects( cor ) or bl[ 'y' ] < yd - 1.5: nb.append( bl ); continue
				for ex, hs in rings( P.difference( cor ).buffer( - 0.6, join_style = 2 ).buffer( 0.6, join_style = 2 ).intersection( P ) ):
					q = dict( bl ); q[ 'p' ] = ex; q[ 'h' ] = hs
					if 'bays' in bl: q[ 'bays' ] = [ dict( p = e, h = h ) for bb in bl[ 'bays' ] for e, h in rings( Polygon( bb[ 'p' ], bb[ 'h' ] ).difference( cor ).intersection( Polygon( ex, hs ) ) ) if Polygon( e ).area > 100 ]
					nb.append( q )
			site[ 'blocks' ] = nb
	for lo, hi, at in S.get( 'links', [] ):
		lr = link_ramp( T, terrace_at( T, *lo ), terrace_at( T, *hi ), at )
		if lr: site[ 'ramps' ].append( lr )
	for bl in site[ 'blocks' ]:
		if 'cover' not in bl: continue
		# the ramp from the covered floor to the deck on top: straight, inside the block, along its longest edge, as far as
		# can be from where the outer ramp comes in
		P = Polygon( bl[ 'p' ], bl[ 'h' ] ); inner = P.buffer( - 2.5, join_style = 2 )
		R = bl[ 'p' ]; e = max( range( len( R ) ), key = lambda i: np.hypot( R[ ( i + 1 ) % len( R ) ][ 0 ] - R[ i ][ 0 ], R[ ( i + 1 ) % len( R ) ][ 1 ] - R[ i ][ 1 ] ) )
		u = np.array( R[ ( e + 1 ) % len( R ) ] ) - np.array( R[ e ] ); u /= np.linalg.norm( u ); n = np.array( ( - u[ 1 ], u[ 0 ] ) )
		L = ( bl[ 'y' ] - bl[ 'cover' ] ) / 0.12; w = 6.5
		ins = [ r[ 'pts' ][ - 1 ][ : 2 ] for r in site[ 'ramps' ] ]
		best = None
		bx0, bz0, bx1, bz1 = P.bounds
		for cx in np.arange( bx0, bx1, 2 ):
			for cz in np.arange( bz0, bz1, 2 ):
				c = np.array( ( cx, cz ) )
				for sg in ( 1, - 1 ):
					a = c - u * sg * L / 2; b = c + u * sg * L / 2
					box_ = Polygon( [ tuple( a - n * w / 2 - u * sg * 10 ), tuple( b - n * w / 2 + u * sg * 6 ), tuple( b + n * w / 2 + u * sg * 6 ), tuple( a + n * w / 2 - u * sg * 10 ) ] )
					if not inner.contains( box_ ): continue
					dmin = min( [ np.linalg.norm( c - np.array( q ) ) for q in ins ] + [ 1e9 ] )
					# near an outside wall (cars park in the middle), far from the way in
					score = dmin - 2 * P.exterior.distance( Point( *c ) )
					if best is None or score > best[ 0 ]: best = ( score, a, b )
		if best is None: print( 'no room for the inner ramp', S[ 'id' ] ); continue
		_, a, b = best
		site[ 'ramps' ].append( dict( pts = [ [ round( float( a[ 0 ] ), 2 ), round( float( a[ 1 ] ), 2 ), round( bl[ 'cover' ], 2 ) ], [ round( float( b[ 0 ] ), 2 ), round( float( b[ 1 ] ), 2 ), round( bl[ 'y' ], 2 ) ] ], w = w, kind = 'inner' ) )

	if 'under' in S:
		U = S[ 'under' ]; px, pz = U[ 'portal' ]
		_, a, b = nearest_wall( F, ( px, pz ) )
		a, b = np.array( a ), np.array( b ); u = ( b - a ) / np.linalg.norm( b - a )
		m = a + u * np.dot( np.array( ( px, pz ) ) - a, u ); n = np.array( ( - u[ 1 ], u[ 0 ] ) )
		if not F.contains( Point( *( m + n * 3 ) ) ): n = - n # n into the building
		if 'dir' in U:
			n = np.array( U[ 'dir' ], float ); n /= np.linalg.norm( n ); u = np.array( ( - n[ 1 ], n[ 0 ] ) )
			m = np.array( nearest_wall( F, ( px, pz ) )[ 1 ] ) * 0 + np.array( ( px, pz ) )
		g0 = gh( *m ) + 0.06; fl = round( g0 - U[ 'depth' ], 2 )
		p1 = m + n * U[ 'len' ]
		site[ 'ramps' ].append( dict( pts = [ [ round( float( m[ 0 ] ), 2 ), round( float( m[ 1 ] ), 2 ), round( g0, 2 ) ], [ round( float( p1[ 0 ] ), 2 ), round( float( p1[ 1 ] ), 2 ), fl ] ], w = U[ 'w' ], kind = 'down', top = round( g0 + 4.2, 2 ) ) )
		hw = U[ 'w' ] / 2 + 0.6
		site[ 'portals' ].append( dict( a = [ round( float( ( m - u * hw )[ 0 ] ), 2 ), round( float( ( m - u * hw )[ 1 ] ), 2 ) ], b = [ round( float( ( m + u * hw )[ 0 ] ), 2 ), round( float( ( m + u * hw )[ 1 ] ), 2 ) ], y0 = round( g0 - 0.5, 2 ), y1 = round( g0 + 4.2, 2 ) ) )
		R = Polygon( [ tuple( m - u * hw ), tuple( m + u * hw ), tuple( p1 + u * hw ), tuple( p1 - u * hw ) ] )
		bx = box( *U[ 'box' ] ).intersection( F.buffer( - 1.0, join_style = 2 ) ).difference( R.buffer( 0.05, join_style = 2 ) )
		# the floor must reach the foot of the ramp
		bx = bx.union( Polygon( [ tuple( p1 - u * hw ), tuple( p1 + u * hw ), tuple( p1 + u * hw - n * 0.2 ), tuple( p1 - u * hw - n * 0.2 ) ] ).buffer( 0 ) )
		if bx.geom_type == 'MultiPolygon': bx = max( bx.geoms, key = lambda g: g.area )
		ex, hs = rings( bx )[ 0 ]
		site[ 'under' ].append( dict( p = ex, y = fl, ceil = round( g0 - 0.35, 2 ) ) )
	# cut prisms: the map's buildings inside the outline (and the garage), a little wider for the photo walls
	cutP = F.buffer( 0.7, join_style = 2 )
	if G is not None: cutP = cutP.union( G.buffer( 0.7, join_style = 2 ) )
	for g in ( cutP.geoms if hasattr( cutP, 'geoms' ) else [ cutP ] ):
		for piece in convex_pieces( g.simplify( 0.5 ) ):
			c = list( piece.exterior.coords )[ : - 1 ]
			site[ 'cut' ].append( [ round( v, 2 ) for p in c for v in p ] )
	# signs: on the outside wall nearest to each anchor shop and the centre's own name on the main fronts
	used = []
	def sign( text, at, kind ):
		best = nearest_wall( F, at, 10 )
		if not best: return
		_, a, b = best; a, b = np.array( a ), np.array( b ); L = np.linalg.norm( b - a ); u = ( b - a ) / L
		t = float( np.clip( np.dot( np.array( at ) - a, u ), 0, L ) )
		nrm = np.array( ( - u[ 1 ], u[ 0 ] ) ) # the terrace just inside this wall (on the wall itself a higher neighbour could answer)
		if not F.contains( Point( *( a + u * t + nrm * 1.2 ) ) ): nrm = - nrm
		k = terrace_at( T, *( a + u * t + nrm * 1.2 ) )
		top = T[ k ][ 0 ]
		ground = gh( *( a + u * t ) )
		hgt = float( np.clip( ( top - ground ) * 0.24, 2.4, 4.2 ) ) if kind == 'name' else float( np.clip( ( top - ground ) * 0.14, 1.5, 2.2 ) )
		width = min( L - 2, max( 3, len( text ) * hgt * ( 0.72 if kind == 'name' else 0.68 ) ) )
		if width < len( text ) * hgt * 0.45: hgt = width / ( len( text ) * 0.5 )
		t = float( np.clip( t, width / 2 + 0.5, L - width / 2 - 0.5 ) )
		for q in used:
			if np.linalg.norm( q - ( a + u * t ) ) < width / 2 + 3: t = float( np.clip( t + width + 3, width / 2 + 0.5, L - width / 2 - 0.5 ) )
		c = a + u * t; used.append( c )
		y = min( top - hgt / 2 - 0.6, ground + 5.2 + hgt / 2 ) if kind != 'name' else top - hgt / 2 - 0.5
		if y - hgt / 2 < ground + 4.3: y = ground + 4.3 + hgt / 2
		p0, p1 = c - u * width / 2, c + u * width / 2
		site[ 'signs' ].append( dict( t = text, a = [ round( float( p0[ 0 ] ), 2 ), round( float( p0[ 1 ] ), 2 ) ], b = [ round( float( p1[ 0 ] ), 2 ), round( float( p1[ 1 ] ), 2 ) ], y = round( float( y ), 2 ), h = hgt, k = kind ) )
	for at in S.get( 'names', [] ): sign( S[ 'sign' ], at, 'name' )
	for name, at in S.get( 'anchors', [] ):
		# the shop's own outline inside the centre, when mapped
		for p, t, r in D[ 'ways' ].values():
			if t.get( 'name', '' ).replace( '&amp;', '&' ) == name and t.get( 'shop' ) and len( p ) > 3 and F.buffer( 2 ).contains( Point( p[ 0 ] ) ):
				c = Polygon( p ).buffer( 0 ).representative_point(); at = ( c.x, c.y ); break
		sign( name, at, 'shop' )
	# fronts: per block edge, is the outside a car park or a street (a glazed ground floor)
	for bl in site[ 'blocks' ]:
		fr = []
		for R in [ bl[ 'p' ] ]:
			for i in range( len( R ) ):
				a, b = np.array( R[ i ] ), np.array( R[ ( i + 1 ) % len( R ) ] ); L = np.linalg.norm( b - a )
				if L < 4: fr.append( 0 ); continue
				u = ( b - a ) / L; n = np.array( ( - u[ 1 ], u[ 0 ] ) ); m = ( a + b ) / 2
				if F.buffer( 0.5 ).contains( Point( *( m + n * 1.5 ) ) ): n = - n
				q = Point( *( m + n * 8 ) )
				on = F.buffer( 0.3 ).contains( Point( *( m + n * 1.0 ) ) ) # an inner edge (against a higher block)
				f = 0 if on else ( 1 if PARK.distance( q ) < 6 or any( ROADS[ i ].distance( q ) < 9 for i in RT.query( q.buffer( 9 ) ) ) else 0 )
				fr.append( f )
		bl[ 'f' ] = fr
	if S.get( 'auto' ):
		# the name on the longest walls that face a car park or a street (at most two, 20 m apart or more)
		fr = []
		for bl in site[ 'blocks' ]:
			R = bl[ 'p' ]
			for i, f in enumerate( bl[ 'f' ] ):
				a, b = np.array( R[ i ] ), np.array( R[ ( i + 1 ) % len( R ) ] ); L = np.linalg.norm( b - a )
				if f and L > 14: fr.append( ( L, ( a + b ) / 2 ) )
		fr.sort( key = lambda q: - q[ 0 ] )
		for L, mid in fr[ : 4 ]:
			if sum( 1 for q in site[ 'signs' ] ) >= 2: break
			if any( np.linalg.norm( np.array( q[ 'a' ] ) - mid ) < 25 for q in site[ 'signs' ] ): continue
			sign( S[ 'sign' ], tuple( mid ), 'name' )
		if not site[ 'signs' ]:
			c = F.exterior.coords
			sign( S[ 'sign' ], tuple( F.centroid.coords[ 0 ] ), 'name' )
	xs = [ p[ 0 ] for b in site[ 'blocks' ] for p in b[ 'p' ] ]; zs = [ p[ 1 ] for b in site[ 'blocks' ] for p in b[ 'p' ] ]
	for g in site[ 'garages' ]:
		for s in ( 0, 1 ):
			for t in ( 0, 1 ): xs.append( g[ 'o' ][ 0 ] + g[ 'u' ][ 0 ] * g[ 'len' ] * s + g[ 'v' ][ 0 ] * g[ 'wid' ] * t ); zs.append( g[ 'o' ][ 1 ] + g[ 'u' ][ 1 ] * g[ 'len' ] * s + g[ 'v' ][ 1 ] * g[ 'wid' ] * t )
	for r in site[ 'ramps' ]:
		for p in r[ 'pts' ]: xs.append( p[ 0 ] ); zs.append( p[ 1 ] )
	site[ 'c' ] = [ round( ( min( xs ) + max( xs ) ) / 2, 1 ), round( ( min( zs ) + max( zs ) ) / 2, 1 ) ]
	site[ 'r' ] = round( math.hypot( max( xs ) - min( xs ), max( zs ) - min( zs ) ) / 2 + 5, 1 )
	print( S[ 'id' ], len( site[ 'blocks' ] ), 'blocks', len( site[ 'ramps' ] ), 'ramps', len( site[ 'cut' ] ), 'cut pieces', len( site[ 'signs' ] ), 'signs', 'decks', [ round( T[ k ][ 0 ], 1 ) for k in decks ] )
	out.append( site )
if ONLY:
	old = json.load( open( f'{ROOT}/src/malls-data.json' ) )[ 'sites' ]
	ids = { s[ 'id' ] for s in out }
	out = [ s for s in old if s[ 'id' ] not in ids ] + out
json.dump( dict( sites = out ), open( f'{ROOT}/src/malls-data.json', 'w' ), separators = ( ',', ':' ) )
print( os.path.getsize( f'{ROOT}/src/malls-data.json' ), 'bytes' )
