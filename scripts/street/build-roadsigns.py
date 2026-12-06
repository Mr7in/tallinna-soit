# Traffic signs from OpenStreetMap (Dec 2026): "Anna teed" (give way) and STOP where OSM maps them (highway=give_way / stop
# nodes on the approach), and at every roundabout entry a give-way sign with the blue roundabout sign under it. Each sign stands
# on the right-hand verge of the lane that must give way, facing the cars that come. Writes public/roadsigns.json, a site for
# src/raceway.js (built near the car, knocked flat when hit):
#   { liiklusmargid: { name, style: 'signs', tsign: [ [ x, z, yaw, type ], ... ] } }   type 0 give way, 1 stop, 2 give way + roundabout
#   python3 scripts/street/build-roadsigns.py <folder with Tallinn.osm.gz>     (needs the map in public/city)
import sys, os, re, gzip, json, math
from pyproj import Transformer
from shapely.geometry import Polygon, Point
sys.path.insert( 0, os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'paint' ) )
import citydata as C
CACHE = sys.argv[ 1 ]
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )
CAR = { 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street', 'service' }
nodes = {}; ntags = {}; ways = []
rx = lambda k: re.compile( ' ' + k + '="([^"]*)"' )
RID, RLAT, RLON, RREF, RK, RV = rx( 'id' ), rx( 'lat' ), rx( 'lon' ), rx( 'ref' ), rx( 'k' ), rx( 'v' )
kind = 0; cur = None; tags = None; nid = None
for line in gzip.open( os.path.join( CACHE, 'Tallinn.osm.gz' ), 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		nid = int( RID.search( s ).group( 1 ) ); nodes[ nid ] = ( float( RLON.search( s ).group( 1 ) ), float( RLAT.search( s ).group( 1 ) ) )
		if s.endswith( '/>' ): kind = 0
		else: kind = 1; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}
	elif s.startswith( '<relation' ): kind = 3
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( RREF.search( s ).group( 1 ) ) )
	elif s.startswith( '<tag' ) and kind in ( 1, 2 ): tags[ RK.search( s ).group( 1 ) ] = RV.search( s ).group( 1 )
	elif s == '</node>':
		if tags.get( 'highway' ) in ( 'give_way', 'stop' ): ntags[ nid ] = dict( tags )
		kind = 0
	elif s == '</way>':
		if tags.get( 'highway' ) in CAR: ways.append( ( cur, dict( tags ) ) )
		kind = 0
def xy( n ): E, N = tr.transform( *nodes[ n ] ); return E - 542000, - ( N - 6589000 )
# the game's carriageways (true position and width): snap to them
GW = {}
for w in C.ways( os.path.join( ROOT, 'public', 'city' ) ).values():
	if w[ 'type' ] != 0: continue
	for a, b in zip( w[ 'pts' ], w[ 'pts' ][ 1: ] ):
		for i in range( int( ( min( a[ 0 ], b[ 0 ] ) - 10 ) // 20 ), int( ( max( a[ 0 ], b[ 0 ] ) + 10 ) // 20 ) + 1 ):
			for j in range( int( ( min( a[ 1 ], b[ 1 ] ) - 10 ) // 20 ), int( ( max( a[ 1 ], b[ 1 ] ) + 10 ) // 20 ) + 1 ): GW.setdefault( ( i, j ), [] ).append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2 ) )
def snap( x, z, hx, hz ):
	"""the nearest game carriageway running roughly along (hx, hz): (px, pz, half width) or None"""
	best = None
	for ax, az, bx, bz, hw in GW.get( ( int( x // 20 ), int( z // 20 ) ), [] ):
		dx = bx - ax; dz = bz - az; l = math.hypot( dx, dz ) or 1
		if abs( ( dx * hx + dz * hz ) / l ) < 0.7: continue
		t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( l * l ) ) ); px = ax + dx * t; pz = az + dz * t; d = math.hypot( x - px, z - pz )
		if d < 12 and ( best is None or d < best[ 0 ] ): best = ( d, px, pz, hw )
	return best and best[ 1: ]
def place( x, z, hx, hz, oneway, typ, out ):
	"""a sign beside the lane that comes along (hx, hz) towards (x, z): on its right-hand verge, facing it"""
	s = snap( x, z, hx, hz )
	if not s: return
	px, pz, hw = s
	rx_, rz_ = - hz, hx # right of travel in the game frame (x east, z south): heading (hx, hz) -> right = ( -hz, hx )
	off = hw + 1.0
	sx, sz = px + rx_ * off, pz + rz_ * off
	if not play.contains( Point( sx, sz ) ): return
	yaw = math.atan2( - hx, - hz ) # the face looks back along the road, at the cars that come
	out.append( [ round( sx, 2 ), round( sz, 2 ), round( yaw, 3 ), typ ] )
out = []; wayAt = {}
for nd, t in ways:
	for k, n in enumerate( nd ): wayAt.setdefault( n, [] ).append( ( nd, t, k ) )
# 1) mapped give way / stop nodes: the approach is towards the nearer end of the way (the junction), or as tagged
for n, t in ntags.items():
	if n not in nodes: continue
	typ = 1 if t[ 'highway' ] == 'stop' else 0
	for nd, wt, k in wayAt.get( n, [] ):
		if len( nd ) < 2: continue
		d = t.get( 'direction' )
		fw = d == 'forward' if d in ( 'forward', 'backward' ) else ( len( nd ) - 1 - k ) <= k
		j = k + 1 if fw else k - 1
		if j < 0 or j >= len( nd ): j = k - 1 if fw else k + 1
		if not ( 0 <= j < len( nd ) ) or nd[ j ] not in nodes: continue
		ax, az = xy( n ); bx, bz = xy( nd[ j ] )
		if ( j > k ) != fw: ax, az, bx, bz = bx, bz, ax, az
		hx, hz = bx - ax, bz - az; l = math.hypot( hx, hz ) or 1
		x, z = xy( n )
		place( x, z, hx / l, hz / l, wt.get( 'oneway' ) == 'yes', typ, out )
		break
# 2) roundabout entries: every car way meeting a roundabout ring, not a one-way exit, gets give way + roundabout 6 m before it
ring = set()
for nd, t in ways:
	if t.get( 'junction' ) in ( 'roundabout', 'circular' ): ring.update( nd )
for nd, t in ways:
	if t.get( 'junction' ) in ( 'roundabout', 'circular' ) or t.get( 'highway' ) in ( 'service', ): continue
	ow = t.get( 'oneway' )
	for end, nxt, toward in ( ( 0, 1, 'backward' ), ( len( nd ) - 1, len( nd ) - 2, 'forward' ) ):
		if nd[ end ] not in ring or nxt < 0 or nxt >= len( nd ) or nd[ nxt ] not in nodes: continue
		# cars come from nxt towards end: allowed unless one-way the other way
		if ow == 'yes' and toward == 'backward': continue
		if ow == '-1' and toward == 'forward': continue
		ex, ez = xy( nd[ end ] ); px, pz = xy( nd[ nxt ] )
		hx, hz = ex - px, ez - pz; l = math.hypot( hx, hz ) or 1; hx /= l; hz /= l
		d = min( 7.0, l * 0.8 )
		place( ex - hx * d, ez - hz * d, hx, hz, ow == 'yes', 2, out )
# one sign per spot
keep = []; seen = set()
for s in out:
	k = ( round( s[ 0 ] / 2 ), round( s[ 1 ] / 2 ) )
	if k in seen: continue
	seen.add( k ); keep.append( s )
print( 'signs', len( keep ), { t: sum( 1 for s in keep if s[ 3 ] == t ) for t in ( 0, 1, 2 ) } )
json.dump( dict( liiklusmargid = dict( name = 'LIIKLUSMÄRGID', style = 'signs', tsign = keep ) ), open( os.path.join( ROOT, 'public', 'roadsigns.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'wrote public/roadsigns.json', os.path.getsize( os.path.join( ROOT, 'public', 'roadsigns.json' ) ), 'bytes' )
