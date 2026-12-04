# Town signs and distance boards where the main roads cross the Tallinn city limit (OpenStreetMap: the boundary relation
# of Tallinn and the trunk / primary / secondary ways). Writes src/signs-data.json, drawn by src/signs.js:
#   [ { t: 0 town sign | 1 end of town | 2 distance board, x, z, yaw (the way the traffic that reads it drives), rows } ]
# Inbound traffic meets the white TALLINN sign at the limit, outbound traffic the same sign struck through and, on the
# numbered main roads, a blue board with distances 150 m on. Distances: road kilometres from the centre of Tallinn
# (DEST) less the way already driven (straight line from the centre x 1.12).
#   python3 scripts/street/build-signs.py $CITY_CACHE        (needs Tallinn.osm.gz there and the map in public/city)
import sys, os, re, gzip, json, math
from shapely.geometry import Polygon, LineString, Point, MultiPolygon
from shapely.ops import polygonize, unary_union
from pyproj import Transformer
sys.path.insert( 0, os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'paint' ) )
import citydata as C
CACHE = sys.argv[ 1 ]
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )
# road number -> the places on its board, with road kilometres from the centre of Tallinn
DEST = { '1': [ ( 'Narva', 211 ), ( 'Rakvere', 99 ), ( 'Kuusalu', 40 ) ], '2': [ ( 'Tartu', 186 ), ( 'Paide', 92 ), ( 'Kose', 39 ) ],
	'4': [ ( 'Pärnu', 128 ), ( 'Märjamaa', 65 ) ], '8': [ ( 'Paldiski', 49 ), ( 'Keila', 27 ) ], '15': [ ( 'Rapla', 53 ), ( 'Kohila', 33 ) ] }
CENTRE = tr.transform( 24.7536, 59.4370 )

nodes = {}; ways = {}; hw = []; rel = None
rx = lambda k: re.compile( ' ' + k + '="([^"]*)"' )
RID, RLAT, RLON, RREF, RK, RV, RT, RROLE = rx( 'id' ), rx( 'lat' ), rx( 'lon' ), rx( 'ref' ), rx( 'k' ), rx( 'v' ), rx( 'type' ), rx( 'role' )
kind = 0; cur = None; tags = None; wid = None; mem = None
for line in gzip.open( os.path.join( CACHE, 'Tallinn.osm.gz' ), 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ): nodes[ int( RID.search( s ).group( 1 ) ) ] = ( float( RLON.search( s ).group( 1 ) ), float( RLAT.search( s ).group( 1 ) ) )
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}; wid = int( RID.search( s ).group( 1 ) )
	elif s.startswith( '<relation' ): kind = 3; mem = []; tags = {}
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( RREF.search( s ).group( 1 ) ) )
	elif s.startswith( '<member' ) and kind == 3:
		if RT.search( s ).group( 1 ) == 'way': mem.append( ( int( RREF.search( s ).group( 1 ) ), RROLE.search( s ).group( 1 ) ) )
	elif s.startswith( '<tag' ) and kind in ( 2, 3 ): tags[ RK.search( s ).group( 1 ) ] = RV.search( s ).group( 1 )
	elif s == '</way>':
		ways[ wid ] = cur
		if tags.get( 'highway' ) in ( 'trunk', 'primary', 'secondary', 'motorway' ): hw.append( ( wid, dict( tags ) ) )
		kind = 0
	elif s == '</relation>':
		if tags.get( 'boundary' ) == 'administrative' and tags.get( 'name' ) == 'Tallinn' and tags.get( 'admin_level' ) in ( '7', '8', '6' ):
			if rel is None or tags.get( 'admin_level' ) == '7' or len( mem ) > len( rel ): rel = mem
		kind = 0
assert rel, 'no Tallinn boundary relation in the extract'
xy = lambda n: tr.transform( *nodes[ n ] )
segs = [ LineString( [ xy( n ) for n in ways[ w ] if n in nodes ] ) for w, role in rel if w in ways and role != 'inner' and len( [ n for n in ways[ w ] if n in nodes ] ) > 1 ]
polys = list( polygonize( unary_union( segs ) ) )
assert polys, 'the Tallinn boundary does not close in the extract'
city = max( polys, key = lambda p: p.area ); edge = city.exterior
print( 'Tallinn', round( city.area / 1e6 ), 'km2' )

# the game's roads: where the carriageway really is and how wide
gp = []
for cx, cy, d in C.chunks( os.path.join( ROOT, 'public', 'city' ) ):
	for w in d.get( 'w', [] ):
		if w[ 0 ] > 2 or w[ 4 ]: continue
		f = w[ 7 ]
		for k in range( 0, len( f ), 2 ): gp.append( ( f[ k ], f[ k + 1 ], w[ 1 ] ) )
from scipy.spatial import cKDTree
import numpy as np
gp = np.array( gp ); gt = cKDTree( gp[ :, :2 ] )

out = []; seen = []
def put( t, E, N, dE, dN, rows = None, ref = '' ):
	"""a sign for traffic driving ( dE, dN ) at E, N: on the right-hand verge"""
	x, z = E - 542000, 6589000 - N; d, i = gt.query( [ x, z ] )
	if d > 25: return False
	hwid = gp[ i, 2 ] / 2; x, z = gp[ i, 0 ], gp[ i, 1 ]
	dx, dz = dE, - dN; l = math.hypot( dx, dz ); dx, dz = dx / l, dz / l
	rx_, rz = - dz, dx # right of travel (x east, z south)
	sx, sz = x + rx_ * ( hwid + 2.2 ), z + rz * ( hwid + 2.2 )
	if not play.contains( Point( sx, sz ) ): return False
	if any( tt == t and math.hypot( sx - a, sz - b ) < 60 for tt, a, b in seen ): return False
	seen.append( ( t, sx, sz ) )
	o = { 't': t, 'x': round( sx, 2 ), 'z': round( sz, 2 ), 'yaw': round( math.atan2( dx, dz ), 3 ) }
	if rows: o[ 'rows' ] = rows; o[ 'ref' ] = ref
	out.append( o ); return True

# main road ways by their end nodes, to walk on along a numbered road past the end of one way
HWT = dict( hw ); first = {}; last = {}
for w_, t_ in hw:
	nd = [ n for n in ways[ w_ ] if n in nodes ]
	if len( nd ) > 1: first.setdefault( nd[ 0 ], [] ).append( w_ ); last.setdefault( nd[ -1 ], [] ).append( w_ )
def along( wid, s, sg, dist, ref ):
	"""the point `dist` metres on from position s of way wid, driving with (sg 1) or against (sg -1) the way: ( point, direction )"""
	for hop in range( 12 ):
		nd = [ n for n in ways[ wid ] if n in nodes ]; ln = LineString( [ xy( n ) for n in nd ] )
		left = ( ln.length - s ) if sg > 0 else s
		if dist <= left:
			s2 = s + dist * sg; Q = ln.interpolate( s2 ); Q0 = ln.interpolate( min( ln.length, max( 0, s2 - 5 * sg ) ) ); Q1 = ln.interpolate( min( ln.length, max( 0, s2 + 5 * sg ) ) )
			return Q, ( Q1.x - Q0.x, Q1.y - Q0.y )
		dist -= left; end = nd[ -1 ] if sg > 0 else nd[ 0 ]
		nx = [ ( w2, 1 ) for w2 in first.get( end, [] ) if w2 != wid ] + [ ( w2, -1 ) for w2 in last.get( end, [] ) if w2 != wid and HWT[ w2 ].get( 'oneway' ) not in ( 'yes', '1' ) ]
		nx = [ ( w2, g ) for w2, g in nx if ( HWT[ w2 ].get( 'ref' ) or '' ).split( ';' )[ 0 ].strip() == ref ]
		if not nx: return None
		wid, sg = nx[ 0 ]; s = 0 if sg > 0 else LineString( [ xy( n ) for n in ways[ wid ] if n in nodes ] ).length
	return None

for wid, t in hw:
	pts = [ xy( n ) for n in ways[ wid ] if n in nodes ]
	if len( pts ) < 2: continue
	ln = LineString( pts )
	if not ln.intersects( edge ): continue
	X = ln.intersection( edge ); X = [ X ] if X.geom_type == 'Point' else [ g for g in getattr( X, 'geoms', [] ) if g.geom_type == 'Point' ]
	oneway = t.get( 'oneway' ) in ( 'yes', '1' ) or t.get( 'highway' ) == 'motorway'
	ref = ( t.get( 'ref' ) or '' ).split( ';' )[ 0 ].strip()
	for P in X:
		s = ln.project( P ); a = ln.interpolate( max( 0, s - 6 ) ); b = ln.interpolate( min( ln.length, s + 6 ) )
		dE, dN = b.x - a.x, b.y - a.y
		if math.hypot( dE, dN ) < 1: continue
		outb = not city.contains( b ) # the way's own direction leaves the city here
		for fwd in ( ( True, ) if oneway else ( True, False ) ):
			leaving = outb == fwd; sg = 1 if fwd else -1
			put( 1 if leaving else 0, P.x, P.y, dE * sg, dN * sg )
			if leaving and ref in DEST:
				# the board 150 m on along the way (as far as this way goes)
				r = along( wid, s, sg, 150, ref )
				if r:
					Q, dq = r; far = math.hypot( Q.x - CENTRE[ 0 ], Q.y - CENTRE[ 1 ] ) / 1000 * 1.12
					rows = [ [ n, int( round( km - far ) ) ] for n, km in DEST[ ref ] if km - far >= 3 ]
					if rows and math.hypot( *dq ) > 1: put( 2, Q.x, Q.y, dq[ 0 ], dq[ 1 ], rows, ref )
json.dump( out, open( os.path.join( ROOT, 'src', 'signs-data.json' ), 'w' ), separators = ( ',', ':' ), ensure_ascii = False )
import collections
print( len( out ), 'signs', collections.Counter( o[ 't' ] for o in out ) )
for o in out:
	if o[ 't' ] == 2: print( o )
