# Shop signs over the street (Dec 2026): every named shop, cafe, restaurant, pharmacy, bank and the like that OpenStreetMap
# knows inside the play area gets a name board on its building's front, in its chain's colours when the chain is known
# (plain lettering, never a logo). Writes public/shopsigns.json, drawn by src/shopsigns.js.
#   python3 scripts/street/build-shopsigns.py <folder with Tallinn.osm.gz>     (needs the map in public/city)
# The script only says WHICH shop and from which side the street sees it: for every shop a point on the nearest car street
# (or footway) in front of it and the direction from there to the shop. The game casts a ray from that street point at the
# real building (the lidar building model) 3 m up and hangs the board on the wall it hits, so a board never floats beside a
# building that the map's outline puts somewhere else.
#   [ x, z, dx, dz, reach, name, style ]  (game metres; style: index into STYLES in src/shopsigns.js)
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
AMEN = { 'restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'pharmacy', 'bank', 'ice_cream', 'nightclub', 'clinic', 'dentist', 'post_office', 'cinema', 'theatre' }
# chains by name (lower case start of the name) -> style index (src/shopsigns.js STYLES); the rest by kind
CHAINS = [ ( 'rimi', 1 ), ( 'selver', 2 ), ( 'coop', 3 ), ( 'konsum', 3 ), ( 'maxima', 4 ), ( 'prisma', 5 ), ( 'lidl', 6 ), ( 'apotheka', 7 ), ( 'benu', 8 ),
	( 'südameapteek', 9 ), ( 'euroapteek', 9 ), ( 'swedbank', 10 ), ( 'seb', 11 ), ( 'lhv', 12 ), ( 'hesburger', 13 ), ( 'mcdonald', 14 ), ( 'r-kiosk', 15 ),
	( 'omniva', 16 ), ( 'circle k', 17 ), ( 'rademar', 18 ), ( 'apollo', 19 ), ( 'kaubamaja', 20 ), ( 'pizza', 21 ), ( 'kfc', 13 ), ( 'burger king', 22 ),
	( 'pepco', 23 ), ( 'jysk', 24 ), ( 'euronics', 25 ), ( 'telia', 26 ), ( 'elisa', 27 ), ( 'tele2', 28 ), ( 'statoil', 17 ), ( 'olerex', 29 ), ( 'alexela', 30 ) ]
KIND = { 'pharmacy': 31, 'bank': 32, 'cafe': 33, 'restaurant': 34, 'bar': 35, 'pub': 35, 'fast_food': 36, 'supermarket': 37, 'convenience': 37, 'bakery': 33,
	'clothes': 38, 'shoes': 38, 'hairdresser': 39, 'beauty': 39, 'car_repair': 40, 'car': 40, 'florist': 41, 'kiosk': 15 }

nodes = {}; pois = []; bld = []
rx = lambda k: re.compile( ' ' + k + '="([^"]*)"' )
RID, RLAT, RLON, RREF, RK, RV = rx( 'id' ), rx( 'lat' ), rx( 'lon' ), rx( 'ref' ), rx( 'k' ), rx( 'v' )
kind = 0; cur = None; tags = None; nid = None; nll = None
import html
for line in gzip.open( os.path.join( CACHE, 'Tallinn.osm.gz' ), 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		nid = int( RID.search( s ).group( 1 ) ); nll = ( float( RLON.search( s ).group( 1 ) ), float( RLAT.search( s ).group( 1 ) ) ); nodes[ nid ] = nll
		if s.endswith( '/>' ): kind = 0
		else: kind = 1; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}
	elif s.startswith( '<relation' ): kind = 3
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( RREF.search( s ).group( 1 ) ) )
	elif s.startswith( '<tag' ) and kind in ( 1, 2 ): tags[ RK.search( s ).group( 1 ) ] = html.unescape( RV.search( s ).group( 1 ) )
	elif s == '</node>':
		if tags.get( 'name' ) and ( tags.get( 'shop' ) or tags.get( 'amenity' ) in AMEN ): pois.append( ( nll, dict( tags ) ) )
		kind = 0
	elif s == '</way>':
		if tags.get( 'name' ) and ( tags.get( 'shop' ) or tags.get( 'amenity' ) in AMEN ) and len( cur ) > 2:
			pts = [ nodes[ n ] for n in cur if n in nodes ]
			if pts: pois.append( ( ( sum( p[ 0 ] for p in pts ) / len( pts ), sum( p[ 1 ] for p in pts ) / len( pts ) ), dict( tags, _area = 1 ) ) )
		kind = 0
print( 'pois', len( pois ) )
def xy( ll ): E, N = tr.transform( *ll ); return E - 542000, - ( N - 6589000 )
# streets the shops face: car ways and footways, as points every 3 m in a 20 m grid
G = {}
for w in C.ways( os.path.join( ROOT, 'public', 'city' ) ).values():
	if w[ 'type' ] != 0: continue
	P = w[ 'pts' ]
	for a, b in zip( P, P[ 1: ] ):
		d = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); m = max( 1, int( d / 3 ) )
		for q in range( m + 1 ):
			x = a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * q / m; z = a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * q / m
			G.setdefault( ( int( x // 20 ), int( z // 20 ) ), [] ).append( ( x, z, w[ 'width' ] / 2, w[ 'kind' ] ) )
def street( x, z ):
	best = None
	for i in range( int( x // 20 ) - 2, int( x // 20 ) + 3 ):
		for j in range( int( z // 20 ) - 2, int( z // 20 ) + 3 ):
			for sx, sz, hw, k in G.get( ( i, j ), [] ):
				d = math.hypot( sx - x, sz - z ) - hw * 0.5 + ( 4 if k >= 4 else 0 ) # car streets first
				if best is None or d < best[ 0 ]: best = ( d, sx, sz, hw )
	return best
def style( t ):
	n = t[ 'name' ].lower()
	for k, v in CHAINS:
		if n.startswith( k ) or ( ' ' + k ) in n: return v
	return KIND.get( t.get( 'shop' ) or t.get( 'amenity' ), 0 )
out = []; seen = set()
for ll, t in pois:
	x, z = xy( ll )
	if not play.contains( Point( x, z ) ): continue
	if t.get( 'amenity' ) == 'fuel' or t.get( 'shop' ) in ( 'vacant', 'no' ): continue
	s = street( x, z )
	if not s or s[ 0 ] > 45: continue
	_, sx, sz, hw = s
	dx, dz = x - sx, z - sz; d = math.hypot( dx, dz )
	if d < 2: continue
	# start the ray at the street's kerb, reach to a little past the shop's point
	k = min( hw + 0.5, d * 0.5 ); ox, oz = sx + dx / d * k, sz + dz / d * k
	name = t[ 'name' ].strip()
	if len( name ) > 26: name = name[ : 24 ].rstrip() + '…'
	key = ( name, round( ox / 6 ), round( oz / 6 ) )
	if key in seen: continue
	seen.add( key )
	out.append( [ round( ox, 1 ), round( oz, 1 ), round( dx / d, 3 ), round( dz / d, 3 ), round( d - k + 6, 1 ), name, style( t ) ] )
print( 'signs', len( out ) )
json.dump( out, open( os.path.join( ROOT, 'public', 'shopsigns.json' ), 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
print( 'wrote public/shopsigns.json', os.path.getsize( os.path.join( ROOT, 'public', 'shopsigns.json' ) ), 'bytes' )
