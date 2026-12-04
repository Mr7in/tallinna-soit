# Drawn ground for every road chunk (250 m): what the ground is, metre by metre, and the raised pavements.
#
# Runs after prepare-extra (it reads and rewrites the loose public/city/o_X_Y.json files, before pack-city):
#   python3 scripts/ground/build-ground.py $CITY_CACHE
# Needs in $CITY_CACHE: etak.json (scripts/etak/export-etak.py) and Tallinn.osm.gz. pip: shapely pyproj pillow mapbox-earcut
#
# Writes into each chunk:
#   gc  the ground class raster: 500 x 500 cells of 0.5 m, north row first, as a base64 PNG (RGB): R the main class of the
#       cell, G the other class in it, B how much of the cell is the main class (0..255). Drawn 4 x finer and counted,
#       so the game can draw the edge between two classes where the share is one half: straight, not a staircase.
#   sw  raised pavements (4.5 cm over the street): { v: [ x, z, ... ], i: [ triangles ], e: [ [ x, z, ... ] edge rings ] }
#
# Classes (src/ground.js has the colours, src/world.js the grip): see CLASS below.
#
# Sources: ETAK land cover and traffic areas (Maa- ja Ruumiamet, CC BY 4.0) as the base, OpenStreetMap areas on top.
# A pavement is the part of ETAK's traffic area that is not carriageway (the game's own streets, from the chunk),
# not a car park, not grass, a bed or a garden in OpenStreetMap. Traffic islands are raised too.
import sys, os, json, gzip, re, base64, io, glob, math, time
import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, LineString, box, MultiPolygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from shapely import make_valid
from pyproj import Transformer
import mapbox_earcut as earcut

CACHE = sys.argv[ 1 ]
OUT = sys.argv[ 2 ] if len( sys.argv ) > 2 else 'public/city'
ORIGIN_E, ORIGIN_N, GRID_E, GRID_N, CHUNK = 542000, 6589000, 40500, 5993000, 250
RAISE_MIN_AREA = 3.0
RES = 2  # class cells per metre
SS = 4   # drawn this many times finer, then counted
PX = CHUNK * RES * SS

CLASS = { 'lawn': 0, 'meadow': 1, 'forest': 2, 'field': 3, 'sand': 4, 'gravel': 5, 'asphalt': 6, 'paving': 7, 'setts': 8, 'marsh': 9, 'dirt': 10, 'shrub': 11, 'concrete': 12 }
# ETAK class -> ground class, in drawing order (later wins)
ETAK = [ ( 'field', 'field' ), ( 'garden', 'lawn' ), ( 'meadow', 'meadow' ), ( 'open', 'meadow' ), ( 'wet', 'marsh' ), ( 'forest', 'forest' ), ( 'shrub', 'shrub' ),
	( 'green', 'lawn' ), ( 'yard', 'lawn' ), ( 'industrial', 'concrete' ), ( 'waste', 'gravel' ), ( 'sand', 'sand' ), ( 'gravel', 'gravel' ),
	( 'sport', 'lawn' ), ( 'traffic', 'paving' ), ( 'pedestrian', 'paving' ), ( 'otherroad', 'asphalt' ), ( 'parking', 'asphalt' ), ( 'busstation', 'asphalt' ), ( 'runway', 'asphalt' ) ]

t0 = time.time()
etak = json.load( open( os.path.join( CACHE, 'etak.json' ) ) )
def poly( rings ):
	try:
		ext = [ ( rings[ 0 ][ k ], rings[ 0 ][ k + 1 ] ) for k in range( 0, len( rings[ 0 ] ), 2 ) ]
		holes = [ [ ( r[ k ], r[ k + 1 ] ) for k in range( 0, len( r ), 2 ) ] for r in rings[ 1 : ] ]
		p = Polygon( ext, [ h for h in holes if len( h ) > 2 ] )
		return p if p.is_valid else make_valid( p )
	except Exception:
		return None

layers = []  # [ ( ground class, STRtree, [ geoms ] ) ] in drawing order
for src, cls in ETAK:
	G = [ g for g in ( poly( r ) for r in etak.get( src, [] ) ) if g is not None and not g.is_empty ]
	layers.append( ( cls, G ) )
trafficG = [ g for g in ( poly( r ) for r in etak.get( 'traffic', [] ) ) if g is not None and not g.is_empty ]
print( 'etak', sum( len( g ) for _, g in layers ), 'polygons', round( time.time() - t0, 1 ), 's' )

# ---------- OpenStreetMap areas ----------
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
def osm_areas():
	nodes = {}
	ways = {}
	areas = []  # ( tags, [ way ids ] for relations or None, node refs )
	cur = None; tags = None; members = None; kind = 0
	rx_id = re.compile( r' id="(-?\d+)"' ); rx_lat = re.compile( r' lat="([\d.\-]+)"' ); rx_lon = re.compile( r' lon="([\d.\-]+)"' )
	rx_ref = re.compile( r' ref="(-?\d+)"' ); rx_k = re.compile( r' k="([^"]*)"' ); rx_v = re.compile( r' v="([^"]*)"' ); rx_role = re.compile( r' role="([^"]*)"' ); rx_type = re.compile( r' type="([^"]*)"' )
	for line in gzip.open( os.path.join( CACHE, 'Tallinn.osm.gz' ), 'rt', encoding = 'utf-8' ):
		s = line.strip()
		if s.startswith( '<node' ):
			nodes[ int( rx_id.search( s ).group( 1 ) ) ] = ( float( rx_lon.search( s ).group( 1 ) ), float( rx_lat.search( s ).group( 1 ) ) )
		elif s.startswith( '<way' ):
			kind = 2; cur = []; tags = {}; wid = int( rx_id.search( s ).group( 1 ) )
		elif s.startswith( '<relation' ):
			kind = 3; tags = {}; members = []
		elif s.startswith( '<nd' ) and kind == 2:
			cur.append( int( rx_ref.search( s ).group( 1 ) ) )
		elif s.startswith( '<member' ) and kind == 3:
			if rx_type.search( s ).group( 1 ) == 'way': members.append( ( int( rx_ref.search( s ).group( 1 ) ), rx_role.search( s ).group( 1 ) ) )
		elif s.startswith( '<tag' ) and kind in ( 2, 3 ):
			tags[ rx_k.search( s ).group( 1 ) ] = rx_v.search( s ).group( 1 )
		elif s == '</way>':
			ways[ wid ] = cur
			if len( cur ) > 3 and cur[ 0 ] == cur[ - 1 ] and ground_of( tags ): areas.append( ( tags, None, cur ) )
			kind = 0
		elif s == '</relation>':
			if tags.get( 'type' ) == 'multipolygon' and ground_of( tags ): areas.append( ( tags, members, None ) )
			kind = 0
	return nodes, ways, areas

def ground_of( t ):
	lu, le, na, am, ah = t.get( 'landuse', '' ), t.get( 'leisure', '' ), t.get( 'natural', '' ), t.get( 'amenity', '' ), t.get( 'area:highway', '' )
	if t.get( 'building' ) or t.get( 'location' ) == 'underground' or t.get( 'parking' ) in ( 'underground', 'multi-storey', 'rooftop' ): return None
	if lu in ( 'grass', 'village_green', 'recreation_ground', 'cemetery', 'flowerbed', 'allotments', 'plant_nursery' ) or le in ( 'park', 'garden', 'dog_park' ) or na == 'grassland': return 'lawn'
	if lu == 'meadow' or na == 'heath': return 'meadow'
	if lu == 'forest' or na == 'wood': return 'forest'
	if na == 'scrub': return 'shrub'
	if lu == 'farmland': return 'field'
	if na in ( 'sand', 'beach' ) or le == 'playground': return 'sand'
	if lu in ( 'construction', 'brownfield' ) or na == 'bare_rock': return 'gravel'
	if le == 'pitch' or le == 'track':
		sf = t.get( 'surface', '' )
		return 'lawn' if sf in ( '', 'grass', 'artificial_turf' ) else 'sand' if sf in ( 'sand', 'clay', 'dirt' ) else 'asphalt'
	if am in ( 'fuel', 'parking' ): return 'asphalt'
	if ah in ( 'footway', 'pedestrian' ) or ( t.get( 'highway' ) == 'pedestrian' and t.get( 'area' ) == 'yes' ) or t.get( 'place' ) == 'square':
		return 'setts' if t.get( 'surface' ) in ( 'sett', 'cobblestone', 'unhewn_cobblestone' ) else 'paving'
	if ah == 'traffic_island': return 'island'
	return None

nodes, ways, raw = osm_areas()
print( 'osm areas', len( raw ), round( time.time() - t0, 1 ), 's' )

def xy( ref ):
	lon, lat = nodes[ ref ]
	E, N = tr.transform( lon, lat )
	return ( E - ORIGIN_E, - ( N - ORIGIN_N ) )

def ring_of( refs ):
	try: return [ xy( r ) for r in refs ]
	except KeyError: return None

def join_rings( wl ):
	# join way pieces end to end into closed rings
	segs = [ list( w ) for w in wl if w ]
	rings = []
	while segs:
		r = segs.pop()
		changed = True
		while r[ 0 ] != r[ - 1 ] and changed:
			changed = False
			for i, s in enumerate( segs ):
				if s[ 0 ] == r[ - 1 ]: r += s[ 1 : ]
				elif s[ - 1 ] == r[ - 1 ]: r += s[ - 2 : : - 1 ]
				elif s[ - 1 ] == r[ 0 ]: r = s[ : - 1 ] + r
				elif s[ 0 ] == r[ 0 ]: r = s[ : 0 : - 1 ] + r
				else: continue
				segs.pop( i ); changed = True; break
		if r[ 0 ] == r[ - 1 ] and len( r ) > 3: rings.append( r )
	return rings

osm = { k: [] for k in list( CLASS ) + [ 'island' ] }
for tags, members, refs in raw:
	cls = ground_of( tags )
	try:
		if refs:
			pts = ring_of( refs )
			if not pts: continue
			g = Polygon( pts )
		else:
			outer = [ ring_of( r ) for r in join_rings( [ ways.get( m ) for m, role in members if role != 'inner' ] ) ]
			inner = [ ring_of( r ) for r in join_rings( [ ways.get( m ) for m, role in members if role == 'inner' ] ) ]
			if not outer or any( o is None for o in outer ): continue
			g = unary_union( [ Polygon( o ) for o in outer ] )
			if inner and all( i is not None for i in inner ): g = g.difference( unary_union( [ Polygon( i ) for i in inner ] ) )
		if not g.is_valid: g = make_valid( g )
		if g.is_empty: continue
		osm[ cls ].append( g )
	except Exception:
		continue
# OSM drawing order: broad landuse first, fine detail last
OSM_ORDER = [ 'field', 'meadow', 'forest', 'shrub', 'lawn', 'gravel', 'sand', 'asphalt', 'paving', 'setts' ]
for k in OSM_ORDER: layers.append( ( k, osm[ k ] ) )
islands = osm[ 'island' ]
greenish = osm[ 'lawn' ] + osm[ 'meadow' ] + osm[ 'forest' ] + osm[ 'shrub' ] + osm[ 'sand' ]
print( 'osm polygons', { k: len( v ) for k, v in osm.items() }, round( time.time() - t0, 1 ), 's' )

trees = [ ( cls, STRtree( G ), G ) for cls, G in layers if G ]
tTraffic = STRtree( trafficG ); tGreen = STRtree( greenish ); tIsl = STRtree( islands )

# ---------- per chunk ----------
def draw_geom( d, g, x0, ztop ):
	# into a layer mask: the outline 255, its holes back to 0
	for p in polys( g ):
		ext = [ ( ( x - x0 ) * RES * SS, ( z - ztop ) * RES * SS ) for x, z in p.exterior.coords ]
		if len( ext ) > 2: d.polygon( ext, fill = 255 )
		for r in p.interiors:
			h = [ ( ( x - x0 ) * RES * SS, ( z - ztop ) * RES * SS ) for x, z in r.coords ]
			if len( h ) > 2: d.polygon( h, fill = 0 )

def polys( g ):
	if g.is_empty: return []
	if g.geom_type == 'Polygon': return [ g ]
	return [ p for p in getattr( g, 'geoms', [] ) if p.geom_type == 'Polygon' ]

def r2( v ): return round( v * 100 ) / 100

files = sorted( glob.glob( os.path.join( OUT, 'o_*.json' ) ) )
if os.environ.get( 'ONLY' ): files = [ f for f in files if os.path.basename( f )[ 2 : - 5 ] in os.environ[ 'ONLY' ].split( ',' ) ]  # a few chunks again
print( 'chunks', len( files ) )
n_sw = 0; tri = 0; bytes_gc = 0
for fi, f in enumerate( files ):
	key = os.path.basename( f )[ 2 : - 5 ]
	cx, cy = map( int, key.split( '_' ) )
	E0, N0 = GRID_E + cx * CHUNK, GRID_N + cy * CHUNK
	x0, x1 = E0 - ORIGIN_E, E0 + CHUNK - ORIGIN_E
	ztop, zbot = - ( N0 + CHUNK - ORIGIN_N ), - ( N0 - ORIGIN_N )  # north edge (smaller z), south edge
	B = box( x0, ztop, x1, zbot )
	c = json.load( open( f ) )

	# class raster, 1 m, row 0 = north edge
	img = Image.new( 'L', ( PX, PX ), CLASS[ 'lawn' ] )
	for cls, T, G in trees:
		hit = [ G[ i ] for i in T.query( B ) ]
		if not hit: continue
		mask = Image.new( 'L', ( PX, PX ), 0 ); md = ImageDraw.Draw( mask )
		for g in hit:
			try: draw_geom( md, g if B.contains( g ) else g.intersection( B ), x0, ztop )
			except Exception:
				try: draw_geom( md, make_valid( g ).buffer( 0 ).intersection( B ), x0, ztop )
				except Exception: pass
		img.paste( CLASS[ cls ], mask = mask )

	# carriageways of this chunk (and the neighbours' reaching in), as the game draws them
	cw = []
	for w in c.get( 'w', [] ):
		kind, width, typ, flat = w[ 0 ], w[ 1 ], w[ 4 ], w[ 7 ]
		if kind > 3 or len( flat ) < 4: continue
		pts = [ ( flat[ k ], flat[ k + 1 ] ) for k in range( 0, len( flat ), 2 ) ]
		cw.append( LineString( pts ).buffer( width / 2 + ( 1.5 if typ else 0.3 ), cap_style = 2, join_style = 1 ) )
	g = c.get( 'g', [] )
	for k in range( 0, len( g ), 10 ):
		if g[ k + 8 ] > 3: continue
		cw.append( LineString( [ ( g[ k ], g[ k + 1 ] ), ( g[ k + 3 ], g[ k + 4 ] ) ] ).buffer( g[ k + 6 ] + ( 1.5 if g[ k + 7 ] else 0.3 ), cap_style = 2 ) )
	for h in c.get( 'jp', [] ):
		pts = [ ( h[ k ], h[ k + 1 ] ) for k in range( 1, len( h ), 2 ) ]
		if len( pts ) >= 3: cw.append( Polygon( pts ).buffer( 0.3 ) )
	other = []  # car parks, squares, medians: not raised
	tarWalk = []; tarAsph = []  # Tallinn base map footways (5 asphalt, 6 paved) and islands (2): raised
	for typ, fl in c.get( 'a', [] ):
		if len( fl ) < 6: continue
		try: g = make_valid( Polygon( [ ( fl[ k ], fl[ k + 1 ] ) for k in range( 0, len( fl ), 2 ) ] ) )
		except Exception: continue
		# only the surfaces: a piece cut along a bridge deck may touch itself along a line, which make_valid hands back as a line
		if g.geom_type not in ( 'Polygon', 'MultiPolygon' ):
			g = unary_union( [ q for q in getattr( g, 'geoms', [] ) if q.geom_type in ( 'Polygon', 'MultiPolygon' ) ] )
		if g.is_empty: continue
		if typ in ( 0, 1, 3, 4 ): other.append( g )
		elif typ in ( 2, 5, 6 ) and g.area < 20000: tarWalk.append( g ); ( tarAsph.append( g ) if typ == 5 else None )

	def pavements():
		# raised pavements: ETAK traffic area minus carriageways, car parks and greens; plus traffic islands
		sw = None
		tq = [ trafficG[ i ] for i in tTraffic.query( B ) ]
		iq = [ islands[ i ] for i in tIsl.query( B ) ]
		if tq or iq:
			area = unary_union( [ t.intersection( B ) for t in tq ] ) if tq else Polygon()
			cut = unary_union( cw + other + [ greenish[ i ] for i in tGreen.query( B ) ] ) if ( cw or other ) else Polygon()
			area = area.difference( cut ) if not cut.is_empty else area
			# ETAK's traffic area is 1:10 000: it spills over lawns and yards. A pavement lies along a street: only what is within
			# 5 m of a carriageway edge stays (inside Tallinn the base map's kerb-exact footways replace all of this below)
			if cw and not area.is_empty: area = area.intersection( unary_union( cw ).buffer( 5.0 ) )
			elif not cw: area = Polygon()
			if iq: area = unary_union( [ area ] + [ i.intersection( B ) for i in iq ] )
		if tq or iq or tarWalk:
			if tarWalk:
				# inside Tallinn the base map's footways and islands are the pavements (ETAK's guess goes, OSM islands stay)
				tw = unary_union( tarWalk ).buffer( 0 )
				area = unary_union( [ i.intersection( B ) for i in iq ] ) if iq else Polygon()
				twc = tw.difference( unary_union( cw ) ) if cw else tw
				area = unary_union( [ area, twc ] )
			# no slivers: anything under 0.8 m wide goes
			area = area.buffer( - 0.4, join_style = 2 ).buffer( 0.4, join_style = 2 ).intersection( B ).simplify( 0.15 )
			asph = area.intersection( unary_union( tarAsph ).buffer( 0.05 ) ) if tarAsph else Polygon()
			out = {}
			for name, part in ( ( 'sw', area.difference( asph ) if not asph.is_empty else area ), ( 'swa', asph ) ):
				r = mesh( part )
				if r: out[ name ] = r
			return out or None
		return None
	def mesh( area ):
			V = []; I = []; Eg = []
			for p in polys( area ):
				if p.area < RAISE_MIN_AREA: continue
				rings = [ list( p.exterior.coords )[ : - 1 ] ] + [ list( r.coords )[ : - 1 ] for r in p.interiors ]
				verts = np.array( [ q for r in rings for q in r ], dtype = np.float64 )
				ends = np.cumsum( [ len( r ) for r in rings ] ).astype( np.uint32 )
				idx = earcut.triangulate_float64( verts, ends )
				base = len( V ) // 2
				for q in verts: V += [ r2( q[ 0 ] ), r2( q[ 1 ] ) ]
				I += [ int( i ) + base for i in idx ]
				for r in rings: Eg.append( [ v for q in r for v in ( r2( q[ 0 ] ), r2( q[ 1 ] ) ) ] )
			return { 'v': V, 'i': I, 'e': Eg } if I else None
	try: sw = pavements()
	except Exception as e:
		# two outlines that cross by a hair: snap everything to a centimetre and try once more
		try:
			import shapely
			for L in ( cw, other, tarWalk, tarAsph ): L[ : ] = [ q for q in ( shapely.set_precision( g, 0.01 ).buffer( 0 ) for g in L ) if not q.is_empty ]
			sw = pavements()
		except Exception as e2:
			print( 'pavement', key, e2 ); sw = None
	# count the fine pixels of each cell: main class, the runner-up, the main one's share
	a = np.asarray( img, dtype = np.uint8 ).reshape( CHUNK * RES, SS, CHUNK * RES, SS ).transpose( 0, 2, 1, 3 ).reshape( CHUNK * RES, CHUNK * RES, SS * SS )
	present = np.unique( a )
	if len( present ) == 1:
		out = np.zeros( ( CHUNK * RES, CHUNK * RES, 3 ), np.uint8 ); out[ ..., 0 ] = present[ 0 ]; out[ ..., 1 ] = present[ 0 ]; out[ ..., 2 ] = 255
	else:
		cnt = np.stack( [ ( a == k ).sum( axis = 2 ) for k in present ], axis = 2 )  # cells x cells x classes
		order = np.argsort( - cnt, axis = 2, kind = 'stable' )
		m1, m2 = order[ ..., 0 ], order[ ..., 1 ]
		n1 = np.take_along_axis( cnt, m1[ ..., None ], 2 )[ ..., 0 ]; n2 = np.take_along_axis( cnt, m2[ ..., None ], 2 )[ ..., 0 ]
		out = np.zeros( ( CHUNK * RES, CHUNK * RES, 3 ), np.uint8 )
		out[ ..., 0 ] = present[ m1 ]
		out[ ..., 1 ] = np.where( n2 > 0, present[ m2 ], present[ m1 ] )
		# share of the main class between the two (a third class in the cell is left out)
		out[ ..., 2 ] = np.round( 255 * n1 / np.maximum( 1, n1 + n2 ) ).astype( np.uint8 )
	img = Image.fromarray( out, 'RGB' )
	buf = io.BytesIO(); img.save( buf, format = 'PNG', optimize = True )
	c[ 'gc' ] = base64.b64encode( buf.getvalue() ).decode()
	bytes_gc += len( buf.getvalue() )
	for name in ( 'sw', 'swa' ):
		if sw and sw.get( name ): c[ name ] = sw[ name ]; n_sw += 1; tri += len( sw[ name ][ 'i' ] ) // 3
		elif name in c: del c[ name ]
	json.dump( c, open( f, 'w' ), separators = ( ',', ':' ) )
	if fi % 500 == 0: print( fi, '/', len( files ), round( time.time() - t0 ), 's' )

print( 'ground done: chunks', len( files ), 'class rasters', round( bytes_gc / 1e6, 1 ), 'MB', 'raised pavement chunks', n_sw, 'triangles', tri, round( time.time() - t0 ), 's' )
