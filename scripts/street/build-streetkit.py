# Street furniture that the map build does not draw, from OpenStreetMap and the published map (Martin, 7 Dec 2026: "bollards,
# barriers, the posts on traffic islands, flags on the lamp posts, all of it as in real Tallinn, and you can drive through it").
# Writes public/streetkit.json, sites for src/raceway.js (built near the car, everything knocked flat when hit):
#   bol    [ x, z, kind ]            kind 0 steel bollard, 1 concrete block, 2 flower planter
#   lgate  [ x, z, yaw, length ]     parking barrier: post at ( x, z ), red and white arm along yaw
#   isl    [ x, z, yaw ]             keep-right post (sign 413) at the nose of a traffic island, facing the traffic that comes
#   rails  [ [ x, z, ... ] ]         guard rails OSM maps in town (barrier=guard_rail), deformable like the highway ones
#   lflag  [ x, z, yaw, code ]       a flag on a street lamp: ( x, z ) the lamp, yaw the way the holder points, code ee / tln
#   pole   [ x, z, yaw ]             a lamp of our own where the flags need one (none so far)
#   python3 scripts/street/build-streetkit.py <osm.pkl from scripts/street/osm-load.py>          (needs public/city)
import sys, os, json, math, pickle
import numpy as np
from scipy.spatial import cKDTree
from shapely.geometry import Polygon, Point
sys.path.insert( 0, os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'paint' ) )
import citydata as C
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
D = pickle.load( open( sys.argv[ 1 ], 'rb' ) ); XY = D[ 'xy' ]; NT = D[ 'ntags' ]
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )
inside = lambda x, z: play.contains( Point( x, z ) )
r2 = lambda v: round( v, 2 )

# ---- the game's car carriageways (true position and width) and its street lamps ----
segs = []; lamps = []; islands = []
CH = 250
for cx, cy, d in C.chunks():
	P = d.get( 'p', [] )
	for k in range( 0, len( P ), 4 ):
		if P[ k ] == 1: lamps.append( ( P[ k + 1 ], P[ k + 2 ], P[ k + 3 ] ) )
	for a in d.get( 'a', [] ):
		if a[ 0 ] == 2 and len( a[ 1 ] ) >= 6: islands.append( ( cx, cy, a[ 1 ] ) )
W = C.ways()
for w in W.values():
	if w[ 'type' ] != 0 or w[ 'kind' ] > 3: continue
	p = w[ 'pts' ]
	for a, b in zip( p, p[ 1: ] ): segs.append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2 ) )
SG = {}
for s in segs:
	for i in range( int( ( min( s[ 0 ], s[ 2 ] ) - 12 ) // 20 ), int( ( max( s[ 0 ], s[ 2 ] ) + 12 ) // 20 ) + 1 ):
		for j in range( int( ( min( s[ 1 ], s[ 3 ] ) - 12 ) // 20 ), int( ( max( s[ 1 ], s[ 3 ] ) + 12 ) // 20 ) + 1 ): SG.setdefault( ( i, j ), [] ).append( s )
def onRoad( x, z, m = 0.0 ):
	"""how far inside a carriageway ( x, z ) lies (positive: on it, by that much; the kerb is 0)"""
	best = - 99
	for ax, az, bx, bz, hw in SG.get( ( int( x // 20 ), int( z // 20 ) ), [] ):
		dx = bx - ax; dz = bz - az; l2 = dx * dx + dz * dz or 1
		t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) )
		best = max( best, hw + m - math.hypot( x - ax - dx * t, z - az - dz * t ) )
	return best
LT = cKDTree( np.array( [ ( l[ 0 ], l[ 1 ] ) for l in lamps ] ) )
print( 'lamps', len( lamps ), 'islands', len( islands ), 'segments', len( segs ) )

kit = dict( name = 'TÄNAVAD', style = 'street', bol = [], lgate = [], isl = [], rails = [], lflag = [] )

# ---- bollards, blocks, planters (nodes, and ways of them: one every 1.5 m) ----
KIND = { 'bollard': 0, 'block': 1, 'flowerpot': 2, 'planter': 2 }
seen = []
def bol( x, z, k ):
	if not inside( x, z ): return
	kit[ 'bol' ].append( [ r2( x ), r2( z ), k ] )
for n, t in NT.items():
	b = t.get( 'barrier' )
	if b in KIND and n in XY: bol( *XY[ n ], KIND[ b ] )
wayAt = {}
for wid, nd, t in D[ 'ways' ]:
	h = t.get( 'highway' )
	if h:
		for k, n in enumerate( nd ): wayAt.setdefault( n, [] ).append( ( nd, k, h ) )
for wid, nd, t in D[ 'ways' ]:
	b = t.get( 'barrier' )
	if b in KIND:
		P = [ XY[ n ] for n in nd if n in XY ]
		for a, c in zip( P, P[ 1: ] ):
			L = math.dist( a, c ); m = max( 1, round( L / 1.5 ) )
			for q in range( m ): bol( a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * q / m, a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * q / m, KIND[ b ] )
		if P: bol( *P[ -1 ], KIND[ b ] )

# ---- lift gates: the arm across the way they stand on, the post on the right of the way's direction ----
for n, t in NT.items():
	if t.get( 'barrier' ) != 'lift_gate' or n not in XY: continue
	x, z = XY[ n ]
	if not inside( x, z ): continue
	L = wayAt.get( n )
	if not L: continue
	nd, k, h = L[ 0 ]
	a = XY.get( nd[ max( 0, k - 1 ) ] ); c = XY.get( nd[ min( len( nd ) - 1, k + 1 ) ] )
	if not a or not c or a == c: continue
	dx = c[ 0 ] - a[ 0 ]; dz = c[ 1 ] - a[ 1 ]; l = math.hypot( dx, dz ); dx /= l; dz /= l
	half = 2.6 if h in ( 'service', 'residential', 'unclassified', 'living_street', 'track' ) else 1.4 # a footway's barrier is short
	try: half = max( half, float( t.get( 'width', 0 ) ) / 2 + 0.3 )
	except ValueError: pass
	rx, rz = - dz, dx # right of the way's direction in the game frame
	px, pz = x + rx * ( half + 0.25 ), z + rz * ( half + 0.25 )
	kit[ 'lgate' ].append( [ r2( px ), r2( pz ), round( math.atan2( - rx, - rz ), 3 ), round( 2 * half + 0.1, 2 ) ] )

# ---- keep-right posts on the noses of traffic islands (the base map's islands, Tallinn) ----
# The base map's islands come in pieces (cut at chunk edges and along bridge decks): a "nose" with another piece of island
# right in front of it is a cut, not a nose.
from shapely.strtree import STRtree
IP = []
for cx, cy, F in islands:
	try: IP.append( Polygon( [ ( F[ k ], F[ k + 1 ] ) for k in range( 0, len( F ) - 1, 2 ) ] ).buffer( 0 ) )
	except Exception: IP.append( Polygon() )
ITREE = STRtree( IP )
def islandAt( x, z, r, skip ):
	q = Point( x, z )
	for j in ITREE.query( q.buffer( r ) ):
		if j != skip and IP[ j ].distance( q ) < r: return True
	return False
nisl = 0
for ii, ( cx, cy, F ) in enumerate( islands ):
	pts = [ ( F[ k ], F[ k + 1 ] ) for k in range( 0, len( F ) - 1, 2 ) ]
	# a piece cut at a chunk edge (x and z on a multiple of 250 m) has no real nose there: skip it
	if any( abs( v - round( v / 250 ) * 250 ) < 0.03 for p in pts for v in p ): continue
	try: pg = Polygon( pts ).buffer( 0 )
	except Exception: continue
	A = pg.area
	if A < 3 or A > 400: continue
	M = np.array( pts ); c = M.mean( 0 ); U, S, V = np.linalg.svd( M - c, full_matrices = False ); ax = V[ 0 ]
	proj = ( M - c ) @ ax; across = ( M - c ) @ np.array( [ - ax[ 1 ], ax[ 0 ] ] )
	L = proj.max() - proj.min(); Wd = A / max( L, 0.1 )
	if L < 4 or Wd > 7 or Wd < 0.6 or L / Wd < 1.8 or L > 80: continue
	for s in ( 1, -1 ):
		i = int( np.argmax( proj * s ) ); tip = M[ i ]; out = ax * s
		# the post stands 0.6 m in from the tip, on the island's middle line there
		p = c + ax * ( proj[ i ] - 0.6 * s )
		near = [ across[ j ] for j in range( len( M ) ) if abs( proj[ j ] - proj[ i ] + 0.9 * s ) < 0.7 ]
		if near: p = p + np.array( [ - ax[ 1 ], ax[ 0 ] ] ) * ( ( max( near ) + min( near ) ) / 2 )
		if not pg.buffer( - 0.12 ).contains( Point( *p ) ): continue
		# the traffic must reach the nose: the road goes on in front of it
		ahead = tip + out * 3.0
		if onRoad( ahead[ 0 ], ahead[ 1 ] ) < 0.5: continue
		if islandAt( *( tip + out * 1.0 ), 0.7, ii ): continue
		if not inside( *p ): continue
		kit[ 'isl' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( out[ 0 ], out[ 1 ] ), 3 ) ] ); nisl += 1

# ---- guard rails OSM maps (in town too); not where the highway rails already run ----
RR = json.load( open( os.path.join( ROOT, 'public', 'roadrails.json' ) ) )[ 'maanteed' ][ 'rails' ]
rp = [ ( l[ k ], l[ k + 1 ] ) for l in RR for k in range( 0, len( l ), 2 ) ]
RT = cKDTree( np.array( rp ) ) if rp else None
for wid, nd, t in D[ 'ways' ]:
	if t.get( 'barrier' ) != 'guard_rail': continue
	P = [ XY[ n ] for n in nd if n in XY ]
	run = []
	def flush():
		if len( run ) >= 4 and math.dist( run[ :2 ], run[ -2: ] ) > 3: kit[ 'rails' ].append( [ r2( v ) for v in run ] )
	for a, c in zip( P, P[ 1: ] ):
		L = math.dist( a, c ); m = max( 1, math.ceil( L / 4 ) )
		for q in range( m + 1 ):
			x = a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * q / m; z = a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * q / m
			bad = not inside( x, z ) or ( RT is not None and RT.query( [ x, z ] )[ 0 ] < 2.5 ) or onRoad( x, z ) > 0.3
			if bad: flush(); run = []; continue
			if run and abs( run[ -2 ] - x ) < 0.01 and abs( run[ -1 ] - z ) < 0.01: continue
			run += [ x, z ]
	flush()

# ---- flags on the street lamps ----
# Estonian flags on every lamp along Nõmme tee (Martin) and Mustamäe's main streets (the district keeps flags on its street
# posts: ERR, 2026); Tallinn's flags on both sides of the lamps in the middle of Pirita bridge (Martin).
FLAG_STREETS = { 'Nõmme tee': 'ee', 'Ehitajate tee': 'ee', 'Mustamäe tee': 'ee', 'Akadeemia tee': 'ee', 'Sõpruse puiestee': 'ee', 'Sõpruse pst': 'ee', 'E. Vilde tee': 'ee', 'Eduard Vilde tee': 'ee' }
lampOf = {}
for wid, nd, t in D[ 'ways' ]:
	nm = t.get( 'name' ); h = t.get( 'highway' )
	if nm not in FLAG_STREETS or h in ( None, 'footway', 'cycleway', 'path', 'service', 'steps' ): continue
	P = [ XY[ n ] for n in nd if n in XY ]
	for a, c in zip( P, P[ 1: ] ):
		L = math.dist( a, c ); m = max( 1, math.ceil( L / 6 ) )
		for q in range( m + 1 ):
			x = a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * q / m; z = a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * q / m
			for i in LT.query_ball_point( [ x, z ], 16 ): lampOf[ i ] = FLAG_STREETS[ nm ]
for i, code in lampOf.items():
	x, z, yaw = lamps[ i ]
	if inside( x, z ): kit[ 'lflag' ].append( [ r2( x ), r2( z ), round( yaw, 3 ), code ] )
# Pirita bridge: the lamps standing between its two carriageways (OSM ways 4579165 and 48877488)
bridge = [ [ XY[ n ] for n in nd if n in XY ] for wid, nd, t in D[ 'ways' ] if wid in ( 4579165, 48877488 ) ]
if len( bridge ) == 2:
	from shapely.geometry import LineString
	A, B = LineString( bridge[ 0 ] ), LineString( bridge[ 1 ] )
	(dx, dz) = ( bridge[ 0 ][ -1 ][ 0 ] - bridge[ 0 ][ 0 ][ 0 ], bridge[ 0 ][ -1 ][ 1 ] - bridge[ 0 ][ 0 ][ 1 ] ); l = math.hypot( dx, dz ); dx /= l; dz /= l
	n = 0
	for i, ( x, z, yaw ) in enumerate( lamps ):
		p = Point( x, z )
		if A.distance( p ) < 11 and B.distance( p ) < 11 and A.project( p ) > 2 and A.project( p ) < A.length - 2:
			for s in ( 1, -1 ): kit[ 'lflag' ].append( [ r2( x ), r2( z ), round( math.atan2( - dz * s, dx * s ), 3 ), 'tln' ] ); n += 1
	print( 'Pirita bridge flags', n )
for k in ( 'bol', 'lgate', 'isl', 'rails', 'lflag' ): print( k, len( kit[ k ] ) )
json.dump( dict( tanavad = kit ), open( os.path.join( ROOT, 'public', 'streetkit.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'public/streetkit.json', os.path.getsize( os.path.join( ROOT, 'public', 'streetkit.json' ) ) // 1024, 'kB' )
