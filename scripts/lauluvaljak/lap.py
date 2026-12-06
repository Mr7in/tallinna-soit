# Lauluväljaku ring on the grounds' own paths (Martin, 6 Dec 2026: circuits use only roads and paths that really exist on the map;
# the first version laid new asphalt over the field and was removed). The lap is routed on OpenStreetMap's paved footways, paths and
# service ways inside the Song Festival Grounds (gravel, wood, rock and steps left out; every node used once), through the way
# points below: the north promenade (start), the field's north-east corner, the east curve, the south edge, the path past the stage's
# south foot, the square behind the arch, back to the promenade. Corners are rounded (Chaikin, 3 passes: at most about 4 m off a
# path's centre line, only on the squares), resampled every 2 m and written into src/lauluvaljak-data.json as `lap`.
#   python3 scripts/lauluvaljak/lap.py Tallinn.osm.gz
import sys, gzip, re, json, math, heapq
import numpy as np
from pyproj import Transformer

OSM = sys.argv[ 1 ]
OUT = 'src/lauluvaljak-data.json'
VIA = [ ( 3840, -987 ), ( 3925, -982 ), ( 3968, -880 ), ( 3905, -788 ), ( 3790, -855 ), ( 3708, -915 ), ( 3735, -987 ) ]
BOX = ( 3640, -1010, 4010, -740 ) # game x0, z0, x1, z1
OK = { 'footway', 'path', 'pedestrian', 'service', 'cycleway', 'living_street' }
SOFT = { 'fine_gravel', 'gravel', 'wood', 'ground', 'grass', 'rock', 'dirt', 'sand' }
T = Transformer.from_crs( 4326, 3301, always_xy = True )
game = lambda la, lo: ( lambda e, n: ( e - 542000, - ( n - 6589000 ) ) )( *T.transform( lo, la ) )

nodes, ways, cur = {}, [], None
with gzip.open( OSM, 'rt', encoding = 'utf8' ) as f:
	for l in f:
		l = l.strip()
		if l.startswith( '<node ' ):
			m = re.search( r' id="(\d+)".* lat="([\d.]+)" lon="([\d.]+)"', l )
			if m: nodes[ int( m.group( 1 ) ) ] = ( float( m.group( 2 ) ), float( m.group( 3 ) ) )
		elif l.startswith( '<way ' ): cur = { 'nd': [], 't': {} }
		elif cur is not None:
			if l.startswith( '<nd ' ): cur[ 'nd' ].append( int( re.search( r'ref="(\d+)"', l ).group( 1 ) ) )
			elif l.startswith( '<tag ' ): m = re.match( r'<tag k="([^"]*)" v="([^"]*)"', l ); cur[ 't' ][ m.group( 1 ) ] = m.group( 2 )
			elif l == '</way>': ways.append( cur ); cur = None

P, adj = {}, {}
for w in ways:
	t = w[ 't' ]; hw = t.get( 'highway' )
	if hw not in OK or t.get( 'area' ) == 'yes' or t.get( 'surface' ) in SOFT: continue
	if w[ 'nd' ][ 0 ] == w[ 'nd' ][ - 1 ] and hw == 'pedestrian': continue # squares mapped as areas
	nd = [ n for n in w[ 'nd' ] if n in nodes ]
	g = [ game( *nodes[ n ] ) for n in nd ]
	if not any( BOX[ 0 ] < x < BOX[ 2 ] and BOX[ 1 ] < z < BOX[ 3 ] for x, z in g ): continue
	for n, p in zip( nd, g ): P[ n ] = p
	for a, b in zip( nd, nd[ 1: ] ):
		d = math.dist( P[ a ], P[ b ] ); adj.setdefault( a, [] ).append( ( b, d ) ); adj.setdefault( b, [] ).append( ( a, d ) )

def near( x, z ): return min( P, key = lambda n: ( P[ n ][ 0 ] - x ) ** 2 + ( P[ n ][ 1 ] - z ) ** 2 )
def dijk( a, b, ban ):
	dist, par, pq = { a: 0 }, {}, [ ( 0, a ) ]
	while pq:
		c, n = heapq.heappop( pq )
		if n == b: break
		if c > dist.get( n, 1e18 ): continue
		for m, d in adj.get( n, [] ):
			if m in ban and m != b: continue
			if c + d < dist.get( m, 1e18 ): dist[ m ] = c + d; par[ m ] = n; heapq.heappush( pq, ( c + d, m ) )
	if b not in par: return None
	out = [ b ]
	while out[ - 1 ] != a: out.append( par[ out[ - 1 ] ] )
	return out[ :: - 1 ]

vs = [ near( x, z ) for x, z in VIA ]
lap, used = [ vs[ 0 ] ], set()
for a, b in zip( vs, vs[ 1: ] + vs[ :1 ] ):
	p = dijk( a, b, used - { a, b } )
	if not p: sys.exit( 'no path from %s to %s' % ( P[ a ], P[ b ] ) )
	lap += p[ 1: ]; used |= set( p[ 1: - 1 ] )
pts = [ P[ n ] for n in lap[ : - 1 ] ]
orig = [ pts[ 0 ] ]
for p in pts[ 1: ]:
	if math.dist( p, orig[ - 1 ] ) > 0.3: orig.append( p )
R = np.array( orig, float )
for _ in range( 3 ):
	Q = []
	for i in range( len( R ) ):
		a, b = R[ i ], R[ ( i + 1 ) % len( R ) ]; Q += [ 0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b ]
	R = np.array( Q )
seg = np.r_[ 0, np.cumsum( np.hypot( *np.diff( np.r_[ R, R[ :1 ] ], axis = 0 ).T ) ) ]; L = seg[ - 1 ]
s = np.linspace( 0, L, int( round( L / 2 ) ), endpoint = False )
LAP = np.c_[ np.interp( s, seg, np.r_[ R[ :, 0 ], R[ 0, 0 ] ] ), np.interp( s, seg, np.r_[ R[ :, 1 ], R[ 0, 1 ] ] ) ]
n = len( LAP )
hd = np.unwrap( np.arctan2( np.roll( LAP[ :, 1 ], - 1 ) - LAP[ :, 1 ], np.roll( LAP[ :, 0 ], - 1 ) - LAP[ :, 0 ] ) )
turn = ( np.roll( hd, - 3 ) - np.roll( hd, 3 ) ) / 12.0
turn = np.where( np.abs( turn ) > 3, 0, turn )
# gates: never in a bend (the lap turns under 6 degrees within 16 m either side); the start on the north promenade
straight = np.array( [ max( abs( hd[ ( k + d ) % n ] - hd[ k ] ) for d in range( - 8, 9 ) ) < math.radians( 6 ) for k in range( n ) ] )
start = min( ( k for k in range( n ) if straight[ k ] and LAP[ k ][ 1 ] < - 975 and 3770 < LAP[ k ][ 0 ] < 3830 ), key = lambda k: abs( LAP[ k ][ 0 ] - 3800 ) )
gates, k = [ start ], start
while True:
	k2 = k + 45
	while k2 < start + n - 25 and not straight[ k2 % n ]: k2 += 1
	if k2 >= start + n - 25: break
	gates.append( k2 % n ); k = k2
print( 'lap', round( L ), 'm,', n, 'points, gates', gates, [ tuple( LAP[ g ].round() ) for g in gates ] )
D = json.load( open( OUT ) )
D[ 'lap' ] = { 'via': VIA, 'p': LAP.round( 2 ).tolist(), 'len': round( L ), 'gates': gates, 'turn': [ round( float( t ), 4 ) for t in turn ], 'path': [ [ round( x, 2 ), round( z, 2 ) ] for x, z in orig ] }
json.dump( D, open( OUT, 'w' ), separators = ( ',', ':' ) )
print( 'wrote', OUT )
