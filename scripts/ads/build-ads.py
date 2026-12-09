# Outdoor advertising sites where Tallinn really has them (Dec 2026, Martin: "billboards, bus stops, LED screens along the
# arterials, put the Pillerkaar album up, visible here and there, not dominating"). The places come from OpenStreetMap's
# advertising=* objects (Megameedia, JCDecaux, Clear Channel boards, the JCDecaux digital screens, city-light showcases and
# poster columns); bus shelters and litter bins are the game's own street furniture (src/ads.js hooks roads.js).
#
#   python3 scripts/ads/build-ads.py <Tallinn.osm.pbf | Tallinn.osm.gz>      ->  public/ads/places.json
#
# needs: pip install osmium pyproj shapely
# A row is [ osm id, kind, x, z, yaw, sides ]:  kind b = billboard 6 x 3 m, w = LED screen 16:9, t = LED screen upright,
# c = city-light showcase 1.2 x 1.75 m, k = poster column. yaw = the direction the front face looks (three.js: 0 = +z).
# Which site shows which campaign is decided in the game (src/ads.js, public/ads/campaign.json), not here: swapping or adding
# a campaign needs no rebuild of this file.
import sys, os, json, math
import osmium
from pyproj import Transformer
from shapely.geometry import Polygon, Point, LineString
from shapely.strtree import STRtree

ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )
def xy( lon, lat ): E, N = tr.transform( lon, lat ); return E - 542000, - ( N - 6589000 )

# half width of a carriageway by class when OSM has no lanes (centre line to kerb, metres)
HALF = { 'motorway': 11, 'trunk': 9, 'primary': 7, 'secondary': 6, 'tertiary': 5, 'unclassified': 3.5, 'residential': 3.5,
	'living_street': 3, 'service': 2.5, 'motorway_link': 4, 'trunk_link': 4, 'primary_link': 4, 'secondary_link': 4, 'tertiary_link': 3.5 }
# bigger roads win when a board stands between two: it is put up for the traffic of the big one
BONUS = { 'motorway': 14, 'trunk': 12, 'primary': 10, 'secondary': 7, 'tertiary': 4, 'motorway_link': 3, 'trunk_link': 3, 'primary_link': 3, 'secondary_link': 2 }

ads, segs = [], []
class H( osmium.SimpleHandler ):
	def node( s, n ):
		t = dict( n.tags )
		if 'advertising' in t: ads.append( ( 'n%d' % n.id, n.location.lon, n.location.lat, t ) )
	def way( s, w ):
		t = dict( w.tags )
		try: pts = [ ( nd.lon, nd.lat ) for nd in w.nodes ]
		except Exception: return
		if 'advertising' in t and pts:
			ads.append( ( 'w%d' % w.id, sum( p[ 0 ] for p in pts ) / len( pts ), sum( p[ 1 ] for p in pts ) / len( pts ), t ) )
		hw = t.get( 'highway' )
		if hw in HALF and len( pts ) > 1 and t.get( 'area' ) != 'yes' and t.get( 'tunnel' ) not in ( 'yes', 'building_passage' ):
			P = [ xy( *p ) for p in pts ]
			try: lanes = float( t.get( 'lanes', '0' ).split( ';' )[ 0 ] )
			except ValueError: lanes = 0
			half = lanes * 3.3 / ( 1 if t.get( 'oneway' ) == 'yes' else 2 ) if lanes else HALF[ hw ]
			if t.get( 'oneway' ) == 'yes' and lanes: half = lanes * 3.3 / 2
			for a, b in zip( P, P[ 1: ] ): segs.append( ( LineString( [ a, b ] ), hw, half, t.get( 'oneway' ) == 'yes', t.get( 'bridge' ) == 'yes' ) )
H().apply_file( sys.argv[ 1 ], locations = True )
tree = STRtree( [ s[ 0 ] for s in segs ] )

def road( x, z, reach = 60 ):
	"""the road a board is put up for: nearest, bigger roads preferred. ( seg, distance, foot x, z, along x, z )"""
	p = Point( x, z ); best = None
	for i in tree.query( p.buffer( reach ) ):
		g, hw, half, ow, br = segs[ i ]
		d = g.distance( p )
		if d > reach: continue
		sc = d - BONUS.get( hw, 0 )
		if best is None or sc < best[ 0 ]: best = ( sc, i, d )
	if not best: return None
	g, hw, half, ow, br = segs[ best[ 1 ] ]
	t = g.project( Point( x, z ) ); f = g.interpolate( t )
	( ax, az ), ( bx, bz ) = g.coords; l = math.hypot( bx - ax, bz - az ) or 1
	return segs[ best[ 1 ] ], best[ 2 ], f.x, f.y, ( bx - ax ) / l, ( bz - az ) / l

def clear( x, z, r ):
	"""the nearest carriageway edge from ( x, z ): negative = on the road"""
	p = Point( x, z ); m = 99
	for i in tree.query( p.buffer( r + 12 ) ):
		g, hw, half, ow, br = segs[ i ]
		if hw in ( 'service', 'living_street' ): half = min( half, 2.5 )
		m = min( m, g.distance( p ) - half )
	return m

yawOf = lambda nx, nz: math.atan2( nx, nz ) # the face looks along ( nx, nz )
out = []; skipped = { 'kind': 0, 'area': 0, 'road': 0, 'onroad': 0 }
for oid, lon, lat, t in ads:
	a = t[ 'advertising' ]; anim = t.get( 'animated' ) in ( 'screen', 'yes', 'digital_display' )
	if a == 'billboard': kind = 'w' if anim else 'b'
	elif a == 'screen': kind = 't'
	elif a == 'poster_box': kind = 'w' if anim else 'c'
	elif a == 'column': kind = 'k'
	else: skipped[ 'kind' ] += 1; continue # totems (fuel prices), tarps on buildings, plain boards
	if t.get( 'support' ) in ( 'wall', 'wall_mounted', 'building', 'roof' ): skipped[ 'kind' ] += 1; continue # on a building: the photo facade has it
	x, z = xy( lon, lat )
	if not play.contains( Point( x, z ) ): skipped[ 'area' ] += 1; continue
	R = road( x, z )
	if not R: skipped[ 'road' ] += 1; continue
	( g, hw, half, ow, br ), d, fx, fz, ux, uz = R
	# from the road out to the board
	nx, nz = x - fx, z - fz; l = math.hypot( nx, nz )
	if l < 0.01: nx, nz = - uz, ux
	else: nx, nz = nx / l, nz / l
	sides = int( t.get( 'sides', '2' ) ) if t.get( 'sides', '2' ).isdigit() else 2
	# half the panel across the road's direction: a board turned square to the road (both faces to the traffic) needs room
	pan = { 'b': 3.05, 'w': 3.25, 't': 0.75, 'c': 0.7, 'k': 0.65 }[ kind ]
	if sides >= 2 and kind in 'bwtc':
		# square to the road: one face to each direction of traffic
		yaw = yawOf( ux, uz ); need = pan + 0.6
	else:
		# one face: towards the road, turned 30 degrees towards the cars coming on this side (traffic keeps right)
		cx, cz = ( - uz, ux ) # right of the direction ( ux, uz )
		tx, tz = ( ux, uz ) if cx * nx + cz * nz > 0 else ( - ux, - uz ) # the direction whose right-hand side the board is on
		fxn, fzn = - nx * math.cos( 0.52 ) - tx * math.sin( 0.52 ), - nz * math.cos( 0.52 ) - tz * math.sin( 0.52 )
		yaw = yawOf( fxn, fzn ); need = 0.7
	if kind == 'k': yaw = yawOf( - nx, - nz ); need = 1.0
	# never over a carriageway: move it out along the normal (up to 5 m) until the panel is clear of every road
	moved = 0
	while clear( x, z, need ) < need and moved < 5: x += nx * 0.5; z += nz * 0.5; moved += 0.5
	if clear( x, z, need ) < need: skipped[ 'onroad' ] += 1; continue
	out.append( [ oid, kind, round( x, 2 ), round( z, 2 ), round( yaw, 3 ), min( sides, 2 ) ] )

os.makedirs( os.path.join( ROOT, 'public', 'ads' ), exist_ok = True )
json.dump( { 'v': 1, 'src': 'OpenStreetMap advertising=* (' + os.path.basename( sys.argv[ 1 ] ) + ')', 'p': out },
	open( os.path.join( ROOT, 'public', 'ads', 'places.json' ), 'w' ), separators = ( ',', ':' ) )
from collections import Counter
print( len( out ), 'sites', dict( Counter( o[ 1 ] for o in out ) ), 'skipped', skipped )
