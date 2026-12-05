# Fuel station canopies from OpenStreetMap: the roofs (building=roof / canopy) that stand on a fuel station's ground
# (amenity=fuel area, or within 25 m of a fuel node). Writes src/fuel-data.json: [ { o: outline [ [ x, z ], ... ], n: brand,
#   c: middle of the roof's rectangle, u: its long axis (unit), l / w: length and width, lane: 0 when the cars drive under it
#   along the long axis (islands in line), 1 when across it (islands side by side): read from the driveways mapped under and
#   beside the roof, t: [ x, z, yaw ] of the price pylon at the roadside (when there is room for one),
#   auto: 1 for an unmanned station (no shop building beside the roof, or the map says so) } ]
#   python3 scripts/ground/fuel.py $CITY_CACHE
# Which way the cars drive (`lane`), best evidence first (Dec 2026; the old rule called every roof under 11 m wide "too narrow
# to drive across" and laid its islands in line, which is the wrong way round for the commonest roof there is: long, narrow,
# the cars passing under its short span):
#   1 through: a mapped driveway that crosses the roof itself;
#   2 open: where a car can get in and out at all. Each of the roof's four sides is walked outwards for 12 m on three lines;
#     a building or lawn (green on the 10 cm orthophoto, fetched per roof into CITY_CACHE/fuel-ortho) stops the line. The axis
#     with both ends open wins when the other has an end shut (the shop, a lawn);
#   3 beside: the mapped driveways within 5.5 m of the roof;
#   4 shape: a roof at least 1.6 times as long as it is wide is driven across, any other along.
import sys, os, re, gzip, json, math, subprocess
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
		if tags.get( 'amenity' ) == 'fuel': fuelNodes.append( ( nid, tags.get( 'brand' ) or tags.get( 'name' ) or '', dict( tags ) ) )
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
	if t.get( 'amenity' ) == 'fuel': fuel.append( ( g, t.get( 'brand' ) or t.get( 'name' ) or '', t ) )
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
sys.path.insert( 0, os.path.dirname( __file__ ) )
import fuel_fix
for brand, o in fuel_fix.ROOFS: # roofs read off the photo where the map has none
	g = Polygon( o ); roofs.append( g ); fuel.insert( 0, ( g.buffer( 2 ), brand, {} ) )
for nid, brand, t in fuelNodes:
	fuel.append( ( Point( xy( *nodes[ nid ] ) ).buffer( 25 ), brand, t ) )

T = STRtree( [ f[ 0 ] for f in fuel ] )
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
# the 10 cm orthophoto around a roof (80 m square), as a mask of green cells; None when it cannot be had
OPX = 800; OS = OPX / 80; WHY = {}; RANK = []
def ortho( cx, cz ):
	try:
		import numpy as np
		from PIL import Image
		d = os.path.join( CACHE, 'fuel-ortho' ); os.makedirs( d, exist_ok = True )
		E = round( cx + 542000, 2 ); N = round( 6589000 - cz, 2 ); f = os.path.join( d, '%d_%d.jpg' % ( E, N ) )
		if not os.path.exists( f ) or os.path.getsize( f ) < 5000:
			subprocess.run( [ 'curl', '-s', '-m', '60', '-o', f, 'https://kaart.maaamet.ee/wms/fotokaart?service=WMS&version=1.1.1&request=GetMap&layers=EESTIFOTO&styles=&srs=EPSG:3301&bbox=%s,%s,%s,%s&width=%d&height=%d&format=image/jpeg' % ( E - 40, N - 40, E + 40, N + 40, OPX, OPX ) ] )
		im = np.asarray( Image.open( f ).convert( 'RGB' ) ).astype( int )
		return ( im[ ..., 1 ] > im[ ..., 0 ] + 10 ) & ( im[ ..., 1 ] > im[ ..., 2 ] + 10 )
	except Exception as e:
		print( 'no orthophoto for', round( cx ), round( cz ), e ); return None
out = []
for r in roofs:
	if not play.contains( r.centroid ) or r.area < 30 or r.area > 2500: continue
	hits = [ fuel[ i ] for i in sorted( T.query( r ) ) if fuel[ i ][ 0 ].intersects( r ) ]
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
	tl = tc = 0.0 # driveways crossing the roof itself
	for i in RT.query( r ):
		g = roadsL[ i ][ 0 ].intersection( r )
		for part in ( g.geoms if hasattr( g, 'geoms' ) else [ g ] ):
			if part.geom_type != 'LineString': continue
			c = list( part.coords )
			for a, b in zip( c[ :-1 ], c[ 1: ] ):
				dx, dz = b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ]; tl += abs( dx * u[ 0 ] + dz * u[ 1 ] ); tc += abs( dx * u[ 1 ] - dz * u[ 0 ] )
	near = [ blds[ j ] for j in BT.query( r.buffer( 20 ) ) ]
	green = ortho( cx, cz )
	def shut( x, z ):
		px = int( ( x - cx ) * OS + OPX / 2 ); py = int( ( z - cz ) * OS + OPX / 2 )
		if green is None: return any( b.contains( Point( x, z ) ) for b in near )
		if not ( 0 <= px < OPX and 0 <= py < OPX ) or green[ max( 0, py - 2 ):py + 3, max( 0, px - 2 ):px + 3 ].mean() > 0.5: return True
		return any( b.contains( Point( x, z ) ) for b in near )
	def openf( dx, dz, half, lx, lz, wd ):
		n = 0
		for lat in ( - 0.32, 0, 0.32 ):
			for k in range( 2, 13 ):
				if shut( cx + dx * ( half + k ) + lx * lat * wd, cz + dz * ( half + k ) + lz * lat * wd ): break
				n += 1
		return n / 33
	v = ( - u[ 1 ], u[ 0 ] )
	ou = min( openf( u[ 0 ], u[ 1 ], L / 2, v[ 0 ], v[ 1 ], Wd ), openf( - u[ 0 ], - u[ 1 ], L / 2, v[ 0 ], v[ 1 ], Wd ) )
	ov = min( openf( v[ 0 ], v[ 1 ], Wd / 2, u[ 0 ], u[ 1 ], L ), openf( - v[ 0 ], - v[ 1 ], Wd / 2, u[ 0 ], u[ 1 ], L ) )
	if tl + tc > 5 and max( tl, tc ) > 1.6 * min( tl, tc ): lane = 0 if tl > tc else 1; why = 'through'
	elif abs( ou - ov ) >= 0.3: lane = 0 if ou > ov else 1; why = 'open'
	elif al + ac > 6 and max( al, ac ) > 1.5 * min( al, ac ): lane = 0 if al > ac else 1; why = 'beside'
	else: lane = 1 if L >= 1.6 * Wd else 0; why = 'shape'
	WHY[ why ] = WHY.get( why, 0 ) + 1
	RANK.append( [ 'shape', 'beside', 'open', 'through' ].index( why ) )
	item = { 'o': o, 'n': hits[ 0 ][ 1 ], 'c': [ round( cx, 2 ), round( cz, 2 ) ], 'u': [ round( u[ 0 ], 4 ), round( u[ 1 ], 4 ) ], 'l': round( L, 2 ), 'w': round( Wd, 2 ), 'lane': lane }
	# unmanned: the map says so (name, shop=no), or no building a shop would fit in stands within 9 m of the roof
	tg = {}
	for h in hits:
		for k, val in h[ 2 ].items(): tg.setdefault( k, val )
	told = tg.get( 'food' ) in ( 'yes', 'cafe' ) or tg.get( 'toilets' ) in ( 'yes', 'customers' ) or tg.get( 'shop' ) not in ( None, 'no' ) # the map tells of a shop
	shop = told or any( b.distance( r ) < 16 and 35 <= b.area <= 6000 for b in near )
	# Neste's Estonian stations are unmanned unless the map tells of a shop: the building beside one is someone else's
	if re.search( 'neste', hits[ 0 ][ 1 ], re.I ) and not told: shop = False
	if re.search( 'automaat', ( tg.get( 'name' ) or '' ) + ( tg.get( 'alt_name' ) or '' ), re.I ) or tg.get( 'shop' ) == 'no' or not shop: item[ 'auto' ] = 1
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
# the roofs of one station (same chain, within 90 m) are driven the same way: the roof with the best evidence leads
for i, it in enumerate( out ):
	lead = max( ( j for j, o in enumerate( out ) if o[ 'n' ] == it[ 'n' ] and math.hypot( o[ 'c' ][ 0 ] - it[ 'c' ][ 0 ], o[ 'c' ][ 1 ] - it[ 'c' ][ 1 ] ) < 90 ), key = lambda j: ( RANK[ j ], - j ) )
	if lead == i or RANK[ lead ] <= RANK[ i ]: continue
	o = out[ lead ]; dv = ( o[ 'u' ] if not o[ 'lane' ] else ( - o[ 'u' ][ 1 ], o[ 'u' ][ 0 ] ) ) # the leader's driving direction
	it[ 'lane' ] = 0 if abs( dv[ 0 ] * it[ 'u' ][ 0 ] + dv[ 1 ] * it[ 'u' ][ 1 ] ) > 0.707 else 1
out = fuel_fix.apply( out ) # hand corrections from the photo review
json.dump( out, open( os.path.join( os.path.dirname( __file__ ), '..', '..', 'src', 'fuel-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'fuel canopies', len( out ), 'stations', len( fuel ), 'in line', sum( 1 for i in out if i[ 'lane' ] == 0 ), 'pylons', sum( 1 for i in out if 't' in i ), 'unmanned', sum( 1 for i in out if i.get( 'auto' ) ), 'lane by', WHY )
