# Zebra crossings only where Tallinn really paints them (Martin, 7 Dec 2026: "not every yard exit needs a zebra").
# plan-paint.py adds a map crossing (OSM highway=crossing) wherever the photo shows no zebra within 9 m. OSM maps a crossing
# node where every footway meets a driveway or a side street, most of them unpainted: in Lilleküla every yard exit got two
# white bars across the pavement. This pass takes those map crossings out of the published paint packs (public/paint) unless
#   - OSM says the crossing is painted (crossing = zebra / marked / uncontrolled / traffic_signals, crossing_ref = zebra,
#     crossing:markings other than no), and
#   - the car road there is a street, not a service road, driveway, car park aisle, track or living street.
# Zebras the photo shows (plan-paint's own columns) are never touched.
#   python3 scripts/street/fix-crossings.py <osm.pkl from scripts/street/osm-load.py>      (needs public/city and public/paint)
import sys, os, json, math, pickle
sys.path.insert( 0, os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'paint' ) )
import citydata as C
from scipy.spatial import cKDTree
import numpy as np

D = pickle.load( open( sys.argv[ 1 ], 'rb' ) ); XY = D[ 'xy' ]; NT = D[ 'ntags' ]
NOSTREET = { 'service', 'track', 'living_street', 'pedestrian', 'footway', 'path', 'cycleway', 'steps', 'bridleway', 'construction', 'proposed' }
CAR = { 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street', 'service', 'track', 'road', 'busway' }
onCar = {}
for wid, nd, t in D[ 'ways' ]:
	h = t.get( 'highway' )
	if h in CAR:
		for n in nd: onCar.setdefault( n, set() ).add( h )
def painted( t ):
	if t.get( 'crossing' ) in ( 'zebra', 'marked', 'uncontrolled', 'traffic_signals' ): return True
	if t.get( 'crossing_ref' ) == 'zebra' or t.get( 'crossing:signals' ) == 'yes': return True
	m = t.get( 'crossing:markings' )
	return bool( m ) and m != 'no'
cn = [ n for n, t in NT.items() if t.get( 'highway' ) == 'crossing' and n in XY ]
P = np.array( [ XY[ n ] for n in cn ] ); tree = cKDTree( P )
def keep( x, z ):
	"""the OSM crossing node nearest to the map crossing (the build moved it onto the carriageway's middle): keep or drop"""
	ds, ix = tree.query( [ x, z ], k = 4, distance_upper_bound = 9 )
	best = None
	for d, i in zip( ds, ix ):
		if not math.isfinite( d ): continue
		n = cn[ i ]
		if n in onCar: best = n; break
		if best is None: best = n
	if best is None: return False
	t = NT[ best ]; roads = onCar.get( best, set() )
	street = bool( roads ) and not roads <= NOSTREET
	return painted( t ) and street
# the map's crossings per chunk, the stripes plan-paint drew for each
drop = []; kept = 0
for cx, cy, d in C.chunks():
	X = d.get( 'x', [] )
	for k in range( 0, len( X ), 4 ):
		x, z, yaw, w = X[ k:k + 4 ]
		if keep( x, z ): kept += 1; continue
		ax, az = math.sin( yaw ), math.cos( yaw ); n = max( 2, int( ( w - 0.6 ) // 1.0 ) )
		for s in range( n ):
			o = ( s - ( n - 1 ) / 2 ) * 1.0; drop.append( ( x + az * o, z - ax * o ) )
print( 'map crossings kept', kept, 'stripes to drop', len( drop ) )
DT = cKDTree( np.array( drop ) )
idx = json.load( open( 'public/paint/index.json' ) ); gone = 0
for pk in idx[ 'packs' ]:
	f = f'public/paint/{pk}.json'; Pk = json.load( open( f ) ); ch = False
	for key, c in Pk.items():
		Q = c.get( 'q' )
		if not Q: continue
		out = []
		for q in Q:
			xs = q[ 0::2 ]; zs = q[ 1::2 ]
			if len( q ) == 8:
				m = ( sum( xs ) / 400, sum( zs ) / 400 )
				L = sorted( math.hypot( q[ ( i + 2 ) % 8 ] - q[ i ], q[ ( i + 3 ) % 8 ] - q[ i + 1 ] ) / 100 for i in range( 0, 8, 2 ) )
				if abs( L[ 0 ] - 0.5 ) < 0.05 and abs( L[ 3 ] - 4.0 ) < 0.1 and DT.query( m, distance_upper_bound = 0.12 )[ 0 ] < 0.12: gone += 1; continue
			out.append( q )
		if len( out ) != len( Q ): c[ 'q' ] = out; ch = True
	if ch: open( f, 'w' ).write( json.dumps( Pk, separators = ( ',', ':' ) ) )
print( 'stripes removed', gone )
