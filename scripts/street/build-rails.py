# Crash barriers along the main roads outside Tallinn (Martin, 6 Dec 2026: "the metal ones they put beside the road", on the
# highways out of town only, so drifting in the city stays free). Writes public/roadrails.json (fetched when the game starts), drawn by src/raceway.js as
# galvanised W-beam on posts (solid), built near the car like the circuits' scenery.
#   python3 scripts/street/build-rails.py        (needs the map in public/city and src/signs-data.json)
# Where: car ways of kind 1 (the main roads), 7 m wide or more, not on a bridge (decks have parapets), outside the town:
# beyond the hull of the town limit signs (scripts/street/build-signs.py puts them where the main roads cross the limit) plus
# 120 m. Both verges 1.3 m beyond the asphalt; on a dual carriageway also the median side. A rail breaks 25 m before any
# other carriageway joins or crosses (junctions, slip roads, lay-bys) and where something else is in the way.
import json, os, sys, math
sys.path.insert( 0, os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'paint' ) )
import citydata as C
from shapely.geometry import MultiPoint, Point
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
SIG = json.load( open( os.path.join( ROOT, 'src', 'signs-data.json' ) ) )
town = MultiPoint( [ ( s[ 'x' ], s[ 'z' ] ) for s in SIG if s[ 't' ] in ( 0, 1 ) ] ).convex_hull.buffer( 120 )
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
from shapely.geometry import Polygon
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] ).buffer( - 30 )
W = C.ways( os.path.join( ROOT, 'public', 'city' ) )
print( 'ways', len( W ) )
# every carriageway as segments in a 24 m grid, to find what joins or lies beside
G = {}
for w in W.values():
	if w[ 'type' ] != 0 and w[ 'type' ] != 1: continue
	P = w[ 'pts' ]
	for a, b in zip( P, P[ 1: ] ):
		for i in range( int( ( min( a[ 0 ], b[ 0 ] ) - 14 ) // 24 ), int( ( max( a[ 0 ], b[ 0 ] ) + 14 ) // 24 ) + 1 ):
			for j in range( int( ( min( a[ 1 ], b[ 1 ] ) - 14 ) // 24 ), int( ( max( a[ 1 ], b[ 1 ] ) + 14 ) // 24 ) + 1 ): G.setdefault( ( i, j ), [] ).append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2, w[ 'uid' ], w[ 'kind' ] ) )
def near( x, z, uid, pad ):
	"""another carriageway within pad of (x, z): (distance beyond its edge, its kind) or None"""
	best = None
	for ax, az, bx, bz, hw, u, k in G.get( ( int( x // 24 ), int( z // 24 ) ), [] ):
		if u == uid: continue
		dx = bx - ax; dz = bz - az; t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
		d = math.hypot( x - ax - dx * t, z - az - dz * t ) - hw
		if d < pad and ( best is None or d < best[ 0 ] ): best = ( d, k )
	return best
rails = []
for w in W.values():
	if w[ 'kind' ] != 1 or w[ 'type' ] != 0 or w[ 'width' ] < 7: continue
	P = w[ 'pts' ]
	if len( P ) < 2: continue
	L = P[ - 1 ][ 2 ] - P[ 0 ][ 2 ]
	if L < 60: continue
	# resample every 6 m
	S = []; k = 0; s = P[ 0 ][ 2 ]
	while s <= P[ - 1 ][ 2 ]:
		while k + 2 < len( P ) and P[ k + 1 ][ 2 ] < s: k += 1
		a, b = P[ k ], P[ k + 1 ]; t = ( s - a[ 2 ] ) / ( ( b[ 2 ] - a[ 2 ] ) or 1 ); t = max( 0, min( 1, t ) )
		S.append( ( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * t, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t ) ); s += 6
	hw = w[ 'width' ] / 2
	for sd in ( 1, - 1 ):
		cur = []
		for i, ( x, z ) in enumerate( S ):
			A = S[ max( 0, i - 1 ) ]; B = S[ min( len( S ) - 1, i + 1 ) ]; tx = B[ 0 ] - A[ 0 ]; tz = B[ 1 ] - A[ 1 ]; l = math.hypot( tx, tz ) or 1
			nx, nz = - tz / l * sd, tx / l * sd
			px, pz = x + nx * ( hw + 1.3 ), z + nz * ( hw + 1.3 )
			ok = not town.contains( Point( px, pz ) ) and play.contains( Point( px, pz ) )
			if ok:
				# something joins within 25 m along the road (look ahead and behind), or a carriageway lies within 2 m of the rail
				hit = near( px, pz, w[ 'uid' ], 1.0 )
				if hit: ok = False
				else:
					for q in ( - 4, - 2, 2, 4 ):
						j = i + q
						if 0 <= j < len( S ):
							X, Z = S[ j ]; h = near( X + nx * ( hw + 1.3 ), Z + nz * ( hw + 1.3 ), w[ 'uid' ], 0.6 )
							if h and h[ 1 ] != 1: ok = False; break
			if not ok:
				if len( cur ) >= 8: rails.append( cur )
				cur = []; continue
			cur += [ round( px, 1 ), round( pz, 1 ) ]
		if len( cur ) >= 8: rails.append( cur )
km = sum( sum( math.hypot( r[ q + 2 ] - r[ q ], r[ q + 3 ] - r[ q + 1 ] ) for q in range( 0, len( r ) - 2, 2 ) ) for r in rails ) / 1000
print( len( rails ), 'runs', round( km, 1 ), 'km' )
json.dump( dict( maanteed = dict( name = 'MAANTEED', style = 'road', rails = rails ) ), open( os.path.join( ROOT, 'public', 'roadrails.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'wrote public/roadrails.json', os.path.getsize( os.path.join( ROOT, 'public', 'roadrails.json' ) ), 'bytes' )
