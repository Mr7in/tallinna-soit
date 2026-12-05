# Fuel station canopies from OpenStreetMap: the roofs (building=roof / canopy) that stand on a fuel station's ground
# (amenity=fuel area, or within 25 m of a fuel node). Writes src/fuel-data.json: [ { o: outline [ [ x, z ], ... ], n: brand,
#   c: middle of the roof's rectangle, u: its long axis (unit), l / w: length and width, lane: 0 when the cars drive under it
#   along the long axis (islands in line), 1 when across it (islands side by side): read from the driveways mapped under and
#   beside the roof, t: [ x, z, yaw ] of the price pylon at the roadside (when there is room for one) } ]
#   python3 scripts/ground/fuel.py $CITY_CACHE
import sys, os, re, gzip, json, math
from shapely.geometry import Polygon, Point, LineString
from shapely.strtree import STRtree
from pyproj import Transformer

CACHE = sys.argv[ 1 ]
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
AREA = json.load( open( os.path.join( os.path.dirname( __file__ ), '..', 'area.json' ) ) )
play = Polygon( [ ( e - 542000, - ( n - 6589000 ) ) for e, n in AREA ] )

nodes = {}; fuelNodes = []; ways = []; hways = []; pways = []; bways = []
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
		if tags.get( 'amenity' ) == 'parking' and len( cur ) > 3: pways.append( list( cur ) )
		if tags.get( 'building' ) and tags.get( 'building' ) not in ( 'roof', 'canopy' ) and len( cur ) > 3 and cur[ 0 ] == cur[ - 1 ]: bways.append( list( cur ) )
		if tags.get( 'highway' ) and tags.get( 'highway' ) not in ( 'footway', 'cycleway', 'path', 'steps', 'pedestrian', 'platform', 'proposed', 'construction' ) and tags.get( 'area' ) != 'yes' and len( cur ) > 1: hways.append( ( cur, tags.get( 'highway' ) ) )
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
blds = []
for refs in bways:
	try:
		g = Polygon( [ xy( *nodes[ r ] ) for r in refs ] )
		if g.is_valid: blds.append( g )
	except ( KeyError, ValueError ): pass
BT = STRtree( blds )
# hand-set price pylons, by the roof's place: [ x, z, radius, pylon x, z, yaw ]
PYLON = [ [ -901, 1034, 30, -905, 1012, 1.97 ] ] # Kristiine Circle K (the game's start): on the lawn towards Endla
# a fuel station drawn as the outline of its roof without saying so (amenity=fuel on a small, nearly rectangular area that is
# no building and has no mapped roof on it): that outline is the roof (the Circle K at Kristiine keskus)
for refs, t in ways:
	if t.get( 'amenity' ) != 'fuel' or t.get( 'building' ) or t.get( 'man_made' ): continue
	try: g = Polygon( [ xy( *nodes[ r ] ) for r in refs ] )
	except KeyError: continue
	if not g.is_valid or not 60 <= g.area <= 700 or g.area < 0.85 * g.minimum_rotated_rectangle.area: continue
	if any( g.intersects( r ) for r in roofs ): continue
	if re.search( 'cng|lng|gaas', ( t.get( 'name' ) or '' ) + ( t.get( 'brand' ) or '' ), re.I ): continue # gas filling points stand in the open
	if any( g.intersection( b ).area > 0.6 * b.area and g.intersection( b ).area > 0.1 * g.area for b in ( blds[ i ] for i in BT.query( g ) ) ): continue # the outline takes in the shop: not a roof (a building drawn around the roof too is fine)
	roofs.append( g ); print( 'roof from a fuel area:', t.get( 'name' ) or t.get( 'brand' ), round( g.area ), [ round( v ) for v in g.centroid.coords[ 0 ] ] )
for nid, brand in fuelNodes:
	fuel.append( ( Point( xy( *nodes[ nid ] ) ).buffer( 25 ), brand ) )

T = STRtree( [ f for f, _ in fuel ] )
roadsL = []
for refs, hw in hways:
	try: roadsL.append( ( LineString( [ xy( *nodes[ r ] ) for r in refs ] ), hw ) )
	except KeyError: pass
RT = STRtree( [ r[ 0 ] for r in roadsL ] )
parks = []
for refs in pways:
	try:
		g = Polygon( [ xy( *nodes[ r ] ) for r in refs ] )
		if g.is_valid: parks.append( g )
	except ( KeyError, ValueError ): pass
PT = STRtree( parks ); RF = STRtree( roofs ); pylons = []
HALF = lambda hw: 2.2 if hw == 'service' else 3.2 if hw in ( 'residential', 'living_street', 'unclassified' ) else 6.5
out = []
for r in roofs:
	if not play.contains( r.centroid ) or r.area < 30 or r.area > 2500: continue
	hits = [ fuel[ i ] for i in T.query( r ) if fuel[ i ][ 0 ].intersects( r ) ]
	if not hits: continue
	o = [ [ round( x, 2 ), round( z, 2 ) ] for x, z in list( r.exterior.coords )[ : - 1 ] ]
	# the roof's rectangle: long axis u, short axis v
	mr = list( r.minimum_rotated_rectangle.exterior.coords )[ :4 ]
	e1 = ( mr[ 1 ][ 0 ] - mr[ 0 ][ 0 ], mr[ 1 ][ 1 ] - mr[ 0 ][ 1 ] ); e2 = ( mr[ 2 ][ 0 ] - mr[ 1 ][ 0 ], mr[ 2 ][ 1 ] - mr[ 1 ][ 1 ] )
	if math.hypot( *e1 ) < math.hypot( *e2 ): e1, e2 = e2, e1
	L, Wd = math.hypot( *e1 ), math.hypot( *e2 ); u = ( e1[ 0 ] / L, e1[ 1 ] / L )
	cx = sum( p[ 0 ] for p in mr ) / 4; cz = sum( p[ 1 ] for p in mr ) / 4
	# which way the cars drive: the driveways under the roof and just beside it
	zone = r.buffer( 5.5 ); al = ac = 0.0
	for i in RT.query( zone ):
		g = roadsL[ i ][ 0 ].intersection( zone )
		for part in ( g.geoms if hasattr( g, 'geoms' ) else [ g ] ):
			if part.geom_type != 'LineString': continue
			c = list( part.coords )
			for a, b in zip( c[ :-1 ], c[ 1: ] ):
				dx, dz = b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ]; al += abs( dx * u[ 0 ] + dz * u[ 1 ] ); ac += abs( dx * u[ 1 ] - dz * u[ 0 ] )
	if Wd < 11: lane = 0 # too narrow to drive across: one row of islands along the roof, a lane on either side
	elif al + ac > 6 and max( al, ac ) > 1.5 * min( al, ac ): lane = 0 if al > ac else 1
	else: lane = 0 if Wd < 13.5 or L > 2.2 * Wd else 1 # nothing mapped: a narrow roof has its islands in line
	item = { 'o': o, 'n': hits[ 0 ][ 1 ], 'c': [ round( cx, 2 ), round( cz, 2 ) ], 'u': [ round( u[ 0 ], 4 ), round( u[ 1 ], 4 ) ], 'l': round( L, 2 ), 'w': round( Wd, 2 ), 'lane': lane }
	# the price pylon: on the station's ground, towards the nearest street, clear of every carriageway and of the roof
	ground = hits[ 0 ][ 0 ] if hits[ 0 ][ 0 ].area > 2100 or hits[ 0 ][ 0 ].area < 1900 else None # a mapped fuel area, not the 25 m disc of a node
	best = None
	for i in RT.query( Point( cx, cz ).buffer( 90 ) ):
		g, hw = roadsL[ i ]
		if hw == 'service': continue
		dd = g.distance( Point( cx, cz ) )
		if dd < 90 and ( best is None or dd < best[ 0 ] ): best = ( dd, g, hw )
	if best and not any( math.hypot( cx - a, cz - b ) < 90 for a, b in pylons ): # one pylon a station
		q = best[ 1 ].interpolate( best[ 1 ].project( Point( cx, cz ) ) ); dx, dz = cx - q.x, cz - q.y; dl = math.hypot( dx, dz ) or 1
		for off in [ HALF( best[ 2 ] ) + 3.5 + k for k in range( 0, 22, 2 ) ]:
			for side in ( 0, 8, -8, 15, -15, 23, -23, 32, -32 ):
				px = q.x + dx / dl * off - dz / dl * side; pz = q.y + dz / dl * off + dx / dl * side; P = Point( px, pz )
				if any( roofs[ j ].distance( P ) < 6 for j in RF.query( P.buffer( 6 ) ) ): continue # clear of every roof
				if any( parks[ j ].contains( P ) for j in PT.query( P ) ): continue # not in a car park
				if ground is not None and not ground.buffer( 9 ).contains( P ): continue
				if any( roadsL[ j ][ 0 ].distance( P ) < HALF( roadsL[ j ][ 1 ] ) + 1.3 for j in RT.query( P.buffer( 9 ) ) ): continue
				# the pylon's faces look along the street
				a = best[ 1 ].project( q ); q2 = best[ 1 ].interpolate( min( best[ 1 ].length, a + 2 ) ); q1 = best[ 1 ].interpolate( max( 0, a - 2 ) )
				item[ 't' ] = [ round( px, 2 ), round( pz, 2 ), round( math.atan2( q2.x - q1.x, q2.y - q1.y ), 3 ) ]; break
			if 't' in item: pylons.append( ( cx, cz ) ); break
	for hx, hz, hr, px, pz, yw in PYLON:
		if math.hypot( cx - hx, cz - hz ) < hr: item[ 't' ] = [ px, pz, yw ]
	out.append( item )
sys.path.insert( 0, os.path.dirname( __file__ ) )
import fuel_fix; out = fuel_fix.apply( out ) # hand corrections from the photo review
json.dump( out, open( os.path.join( os.path.dirname( __file__ ), '..', '..', 'src', 'fuel-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'fuel canopies', len( out ), 'stations', len( fuel ), 'in line', sum( 1 for i in out if i[ 'lane' ] == 0 ), 'pylons', sum( 1 for i in out if 't' in i ) )
