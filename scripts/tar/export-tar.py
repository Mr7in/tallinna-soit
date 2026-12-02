# Tallinn base map land cover (fetch-tar.py output) -> $CITY_CACHE/tar.json in game coordinates (x = E - 542000,
# z = -(N - 6589000)), simplified to 0.15 m:
#   road:  carriageway polygons with their holes (islands), for measuring where the carriageway really is and how wide
#   fill:  [ type, flat ring ] hole-free pieces to draw (prepare-extra areaList types: 4 carriageway asphalt, 0 asphalt
#          yard, 5 asphalt footway, 6 paved footway, 1 paved yard or square, 2 island)
#   python3 scripts/tar/export-tar.py $CITY_CACHE/tar $CITY_CACHE/tar.json
import json, sys
from shapely.geometry import Polygon, MultiPolygon, LineString, box
from shapely.ops import split, unary_union
src, out = sys.argv[ 1 ], sys.argv[ 2 ]
G = lambda ring: [ ( x - 542000, -( y - 6589000 ) ) for x, y in ring ]
def load( name ):
	try: d = json.load( open( f'{src}/{name}.json' ) )
	except FileNotFoundError: print( 'no', name ); return []
	res = []
	for kate, rings in d.values():
		# ArcGIS rings: outer clockwise, holes counter-clockwise (in E,N); one feature may hold several outer rings
		outers, holes = [], []
		for r in rings:
			if len( r ) < 4: continue
			p = Polygon( r )
			if not p.is_valid: p = p.buffer( 0 )
			if p.is_empty: continue
			a = sum( ( r[ i ][ 0 ] * r[ i + 1 ][ 1 ] - r[ i + 1 ][ 0 ] * r[ i ][ 1 ] ) for i in range( len( r ) - 1 ) )
			( outers if a < 0 else holes ).append( p )
		for o in outers:
			g = o
			for h in holes:
				if o.contains( h.representative_point() ): g = g.difference( h )
			res.append( ( kate or '', g ) )
	return res
def flat( p ): return [ round( v, 2 ) for xy in G( p.exterior.coords[ : - 1 ] ) for v in xy ]
def grid( g, S = 60 ):
	# 60 m pieces: small enough to drop the ones on a bridge deck and to clip to chunks cheaply
	x0, y0, x1, y1 = g.bounds
	if x1 - x0 <= S and y1 - y0 <= S: return [ g ]
	res = []
	for x in range( int( x0 // S ) * S, int( x1 ) + 1, S ):
		for y in range( int( y0 // S ) * S, int( y1 ) + 1, S ):
			q = g.intersection( box( x, y, x + S, y + S ) )
			if not q.is_empty: res.append( q )
	return res
def nohole( g ):
	# cut a polygon with holes into pieces without holes: split through each hole's centre, again until none are left
	todo, done = [ g ], []
	while todo:
		p = todo.pop()
		if p.is_empty or p.area < 0.3: continue
		if p.geom_type == 'MultiPolygon' or p.geom_type == 'GeometryCollection': todo += [ q for q in p.geoms if q.geom_type == 'Polygon' ]; continue
		if not p.interiors: done.append( p ); continue
		c = p.interiors[ 0 ].centroid; x0, y0, x1, y1 = p.bounds
		parts = split( p, LineString( [ ( c.x, y0 - 1 ), ( c.x, y1 + 1 ) ] ) )
		if len( parts.geoms ) < 2: parts = split( p, LineString( [ ( x0 - 1, c.y ), ( x1 + 1, c.y ) ] ) )
		if len( parts.geoms ) < 2: done.append( Polygon( p.exterior ) ); continue
		todo += list( parts.geoms )
	return done
res = { 'road': [], 'fill': [] }
n = {}
for kate, g in load( 'road' ):
	g = g.simplify( 0.15 )
	for p in ( g.geoms if g.geom_type == 'MultiPolygon' else [ g ] ):
		if p.geom_type != 'Polygon' or p.area < 1: continue
		res[ 'road' ].append( [ flat( p ) ] + [ [ round( v, 2 ) for xy in G( h.coords[ : - 1 ] ) for v in xy ] for h in p.interiors ] )
		t = 4 if kate == 'A' else 1 if kate == 'B' else None
		if t is None: continue
		for q in ( q for c in grid( p ) for q in nohole( c ) ): res[ 'fill' ].append( [ t, flat( q ) ] ); n[ t ] = n.get( t, 0 ) + 1
for name, small in ( ( 'walk', 0 ), ( 'yard', 0 ), ( 'square', 1 ) ):
	asph = 5 if name == 'walk' else 0
	for kate, g in load( name ):
		if kate not in ( 'A', 'B' ): continue
		g = g.simplify( 0.15 )
		t = 2 if small and g.area < 150 else asph if kate == 'A' else 6 if name == 'walk' else 1
		for q in ( q for c in grid( g ) for q in nohole( c ) ): res[ 'fill' ].append( [ t, flat( q ) ] ); n[ t ] = n.get( t, 0 ) + 1
json.dump( res, open( out, 'w' ), separators = ( ',', ':' ) )
print( 'carriageway polygons', len( res[ 'road' ] ), 'fill pieces by type', n )
