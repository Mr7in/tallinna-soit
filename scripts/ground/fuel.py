# Fuel station canopies from OpenStreetMap: the roofs (building=roof / canopy) that stand on a fuel station's ground
# (amenity=fuel area, or within 25 m of a fuel node). Writes src/fuel-data.json: [ { o: outline [ [ x, z ], ... ], n: brand } ]
#   python3 scripts/ground/fuel.py $CITY_CACHE
import sys, os, re, gzip, json
from shapely.geometry import Polygon, Point
from shapely.strtree import STRtree
from pyproj import Transformer

CACHE = sys.argv[ 1 ]
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
AREA = json.load( open( os.path.join( os.path.dirname( __file__ ), '..', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )

nodes = {}; fuelNodes = []; ways = []
cur = None; tags = None; nid = None; kind = 0
rx = lambda k: re.compile( ' ' + k + '="([^"]*)"' )
RID, RLAT, RLON, RREF, RK, RV = rx( 'id' ), rx( 'lat' ), rx( 'lon' ), rx( 'ref' ), rx( 'k' ), rx( 'v' )
for line in gzip.open( os.path.join( CACHE, 'Tallinn.osm.gz' ), 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		nid = int( RID.search( s ).group( 1 ) ); nodes[ nid ] = ( float( RLON.search( s ).group( 1 ) ), float( RLAT.search( s ).group( 1 ) ) )
		kind = 1 if not s.endswith( '/>' ) else 0; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( RREF.search( s ).group( 1 ) ) )
	elif s.startswith( '<tag' ) and kind in ( 1, 2 ): tags[ RK.search( s ).group( 1 ) ] = RV.search( s ).group( 1 )
	elif s == '</node>':
		if tags.get( 'amenity' ) == 'fuel': fuelNodes.append( ( nid, tags.get( 'brand' ) or tags.get( 'name' ) or '' ) )
		kind = 0
	elif s == '</way>':
		if len( cur ) > 3 and cur[ 0 ] == cur[ - 1 ] and ( tags.get( 'amenity' ) == 'fuel' or tags.get( 'building' ) in ( 'roof', 'canopy' ) or tags.get( 'man_made' ) == 'canopy' ):
			ways.append( ( cur, dict( tags ) ) )
		kind = 0

def xy( lon, lat ):
	E, N = tr.transform( lon, lat ); return ( E - 542000, - ( N - 6589000 ) )

fuel = []  # ( geometry, brand )
roofs = []
for refs, t in ways:
	try: g = Polygon( [ xy( *nodes[ r ] ) for r in refs ] )
	except KeyError: continue
	if not g.is_valid: g = g.buffer( 0 )
	if t.get( 'amenity' ) == 'fuel': fuel.append( ( g, t.get( 'brand' ) or t.get( 'name' ) or '' ) )
	# a canopy is often the fuel station itself in the map (amenity=fuel on the roof's outline)
	if t.get( 'building' ) in ( 'roof', 'canopy' ) or t.get( 'man_made' ) == 'canopy': roofs.append( g )
for nid, brand in fuelNodes:
	fuel.append( ( Point( xy( *nodes[ nid ] ) ).buffer( 25 ), brand ) )

T = STRtree( [ f for f, _ in fuel ] )
out = []
for r in roofs:
	if not play.contains( r.centroid ) or r.area < 30 or r.area > 2500: continue
	hits = [ fuel[ i ] for i in T.query( r ) if fuel[ i ][ 0 ].intersects( r ) ]
	if not hits: continue
	o = [ [ round( x, 2 ), round( z, 2 ) ] for x, z in list( r.exterior.coords )[ : - 1 ] ]
	out.append( { 'o': o, 'n': hits[ 0 ][ 1 ] } )
json.dump( out, open( os.path.join( os.path.dirname( __file__ ), '..', '..', 'src', 'fuel-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'fuel canopies', len( out ), 'stations', len( fuel ) )
