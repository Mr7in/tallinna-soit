# Drift areas (Martin, 6 Dec 2026): ten real places where the timed drift mode runs, drawn as polygons that follow what is
# there (car parks, the roads and roundabouts of a junction, a port's yards), not circles.
#   python3 scripts/drift/build-zones.py <all.pkl> [plot folder]
# all.pkl: every tagged OSM way in world metres (x = E - 542000, z = 6589000 - N), see scripts/drift/osm-all.py.
# Writes src/driftzones-data.json: [ { id, name, rings: [ [ x, z, x, z, ... ], ... ], start: [ x, z, heading ], area } ].
import json, math, pickle, sys, os
from shapely.geometry import Polygon, LineString, Point, MultiPolygon
from shapely.ops import unary_union

d = pickle.load( open( sys.argv[ 1 ], 'rb' ) )
W = d[ 'ways' ]
HERE = os.path.dirname( os.path.abspath( __file__ ) )
ROOT = os.path.join( HERE, '..', '..' )
TRACKS = { t[ 'id' ]: t for t in json.load( open( os.path.join( ROOT, 'src', 'tracks-data.json' ) ) ) }

CAR = { 'motorway': 11, 'trunk': 10, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'unclassified': 6, 'residential': 6, 'living_street': 5,
	'service': 4.5, 'motorway_link': 6, 'trunk_link': 6, 'primary_link': 6, 'secondary_link': 6, 'tertiary_link': 6 }

def way_poly( w ):
	p, t = W[ w ]
	return Polygon( p ).buffer( 0 )

def roads_in( clip, pad = 3 ):
	out = []
	for w, ( p, t ) in W.items():
		h = t.get( 'highway' )
		if h not in CAR or len( p ) < 2: continue
		if t.get( 'access' ) in ( 'private', 'no' ) and h != 'service': continue
		L = LineString( p )
		if not L.intersects( clip ): continue
		lanes = t.get( 'lanes' )
		try: wid = float( lanes ) * 3.5 if lanes else CAR[ h ]
		except ValueError: wid = CAR[ h ]
		if t.get( 'oneway' ) != 'yes' and not lanes: wid = max( wid, CAR[ h ] )
		out.append( L.intersection( clip ).buffer( wid / 2 + pad, cap_style = 2, join_style = 1 ) )
	return out

def parking_in( clip, pad = 4 ):
	out = []
	for w, ( p, t ) in W.items():
		if t.get( 'amenity' ) != 'parking' or len( p ) < 4 or p[ 0 ] != p[ -1 ]: continue
		P = Polygon( p ).buffer( 0 )
		if P.intersects( clip ) and P.intersection( clip ).area > 0.5 * P.area: out.append( P.buffer( pad ) )
	return out

def line( pts, r ): return LineString( pts ).buffer( r, join_style = 1 )
def track_line( tid, r ):
	p = TRACKS[ tid ][ 'pts' ]
	return LineString( [ ( p[ i ], p[ i + 1 ] ) for i in range( 0, len( p ), 3 ) ] ).buffer( r, join_style = 1 )
def circle( x, z, r ): return Point( x, z ).buffer( r, 48 )

Z = []
def zone( id, name, geom, start ):
	g = geom.buffer( 1.5 ).buffer( - 1.5 ).simplify( 1.2 )
	if isinstance( g, Polygon ): g = MultiPolygon( [ g ] )
	parts = [ q for q in g.geoms if q.area > 150 ]
	rings = []
	for q in parts:
		rings.append( [ round( c, 1 ) for xy in list( q.exterior.coords )[ :-1 ] for c in xy ] )
		for h in q.interiors:
			if Polygon( h ).area > 60: rings.append( [ round( c, 1 ) for xy in list( h.coords )[ :-1 ] for c in xy ] )
	Z.append( dict( id = id, name = name, rings = rings, start = start, area = round( sum( q.area for q in parts ) ), geom = unary_union( parts ) ) )

# 1. Lilleküla: the triangular car park behind A. Le Coq Arena (P4, way 736839243) and the service road round it
lot = way_poly( 736839243 )
zone( 'lillekula', 'Lilleküla staadioni plats', unary_union( [ lot.buffer( 6 ), *roads_in( lot.buffer( 14 ), 2 ) ] ), None )

# 2. Rocca al Mare: the centre's whole retail ground (way 414515873): the car park in front, the roof car park and its ramp,
#    the service roads; Paldiski maantee is the southern edge
#    (the retail ground goes on east of Mõisa tee to the car dealers: cut there)
zone( 'rocca', 'Rocca al Mare keskus', way_poly( 414515873 ).buffer( 4 ).intersection( Polygon( [ ( - 5300, 900 ), ( - 4818, 900 ), ( - 4818, 1600 ), ( - 5300, 1600 ) ] ) ), None )

# 3. Ülemiste keskus: the car parks, the multi-storey car park and the roads round the centre, Tartu maantee left out
ul = Polygon( [ ( 2796, 1486 ), ( 3205, 1482 ), ( 3205, 1826 ), ( 2995, 1828 ), ( 2948, 1762 ), ( 2880, 1714 ), ( 2810, 1642 ), ( 2795, 1545 ) ] )
zone( 'ulemiste', 'Ülemiste keskus', ul, None )

# 4. Õismäe ring: the roundabout by Haabersti loomakliinik (Õismäe tee 109) with its arms
oc = circle( - 5617, 2759, 105 )
zone( 'oismae', 'Õismäe ring', unary_union( [ r for r in roads_in( oc, 4 ) ] + [ circle( - 5617, 2759, 52 ) ] ).intersection( oc ), None )

# 5. Tondi ringid: Tondi tänav from Tammsaare tee to Linnu tee, its four roundabouts, the Selver car park and the Neste
tc = line( [ ( - 1660, 3850 ), ( - 1380, 3638 ), ( - 1142, 3446 ), ( - 950, 3280 ), ( - 760, 3157 ) ], 60 ).union( circle( - 760, 3157, 70 ) ).union( circle( - 1430, 3770, 110 ) )
zone( 'tondi', 'Tondi ringid', unary_union( [ track_line( 'tondiringid2', 12 ), *roads_in( tc.intersection( track_line( 'tondiringid2', 45 ) ), 3 ), *parking_in( circle( - 1430, 3770, 120 ) ) ] ), None )

# 6. Pärnu maantee / Järvevana tee: the whole interchange, every level, the loops and slip roads
#    (the whole ground between the loops and ramps, read off the plan: "terve see ala")
pj = Polygon( [ ( - 715, 3780 ), ( - 700, 3690 ), ( - 640, 3668 ), ( - 560, 3660 ), ( - 490, 3618 ), ( - 480, 3686 ), ( - 294, 3642 ), ( - 268, 3690 ),
	( - 343, 3731 ), ( - 363, 3780 ), ( - 373, 3839 ), ( - 402, 3878 ), ( - 480, 3898 ), ( - 598, 3952 ), ( - 603, 3967 ), ( - 652, 3962 ), ( - 701, 3932 ), ( - 711, 3819 ) ] )
zone( 'parnu', 'Pärnu mnt ja Järvevana tee viadukt', pj, None )

# 7. Vanasadam: the port from the A-terminal to the D-terminal, the cruise mole, Admirali sild
va = Polygon( [ ( 1130, - 1150 ), ( 1250, - 1300 ), ( 1500, - 1480 ), ( 1760, - 1460 ), ( 2280, - 1010 ), ( 2290, - 820 ), ( 2050, - 820 ), ( 1960, - 720 ),
	( 1720, - 625 ), ( 1615, - 625 ), ( 1600, - 700 ), ( 1450, - 770 ), ( 1300, - 720 ), ( 1205, - 700 ), ( 1160, - 760 ), ( 1150, - 880 ), ( 1110, - 1000 ) ] )
zone( 'vanasadam', 'Vanasadam', va, None )

# 8. Lennusadam: the hangars, the yards and the quay down to Kalaranna
ln = Polygon( [ ( - 560, - 1760 ), ( - 521, - 1810 ), ( - 470, - 1890 ), ( - 300, - 1805 ), ( - 60, - 1810 ), ( 15, - 1600 ), ( 10, - 1540 ), ( - 60, - 1492 ),
	( - 180, - 1547 ), ( - 380, - 1557 ), ( - 520, - 1600 ), ( - 590, - 1680 ) ] )
zone( 'lennusadam', 'Lennusadam', ln, None )

# 9. Kopli poolsaare tipp: from Eesti Mereakadeemia out to the tip, the shipyards (BLRT) and warehouses
kp = Polygon( [ ( - 4121, - 2798 ), ( - 4134, - 2750 ), ( - 4304, - 2629 ), ( - 4486, - 2531 ), ( - 4510, - 2471 ), ( - 4583, - 2386 ), ( - 4692, - 2386 ),
	( - 5150, - 2505 ), ( - 5008, - 2750 ), ( - 5287, - 2755 ), ( - 5350, - 2765 ), ( - 5350, - 3590 ), ( - 5300, - 3600 ), ( - 4971, - 3296 ),
	( - 4789, - 3199 ), ( - 4583, - 3248 ), ( - 4486, - 3126 ), ( - 4243, - 3017 ), ( - 4134, - 2920 ) ] )
zone( 'kopli', 'Kopli poolsaare tipp', kp, None )

# 10. IKEA ja Kurna Park: both centres' grounds and car parks (ways 960720605, 1206682607)
zone( 'kurna', 'IKEA ja Kurna Park', unary_union( [ way_poly( 960720605 ).buffer( 5 ), way_poly( 1206682607 ).buffer( 5 ) ] ), None )

# where the menu puts the car: on a car road or a car park aisle inside the area, as near its middle as such a road runs,
# with 12 m of the area all round it, heading along the road
segs = []
for w, ( p, t ) in W.items():
	if t.get( 'highway' ) in CAR and len( p ) > 1 and t.get( 'area' ) != 'yes': segs.extend( zip( p[ :-1 ], p[ 1: ] ) )
for z in Z:
	g = z[ 'geom' ]; inner = g.buffer( - 12 ); c = g.representative_point() if inner.is_empty else inner.representative_point()
	if z[ 'id' ] == 'kopli': c = Point( - 4700, - 2900 )
	best = None
	for a, b in segs:
		if not ( g.bounds[ 0 ] - 5 < a[ 0 ] < g.bounds[ 2 ] + 5 and g.bounds[ 1 ] - 5 < a[ 1 ] < g.bounds[ 3 ] + 5 ): continue
		L = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] )
		if L < 8: continue
		for k in range( 1, int( L / 4 ) ):
			q = Point( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k * 4 / L, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k * 4 / L )
			if inner.is_empty or not inner.contains( q ): continue
			dd = q.distance( c )
			if best is None or dd < best[ 0 ]: best = ( dd, q.x, q.y, math.atan2( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) )
	z[ 'start' ] = [ round( best[ 1 ], 1 ), round( best[ 2 ], 1 ), round( best[ 3 ], 3 ) ]
	# Vanasadam: on the D-terminal's waiting yard (the Sadama gymkhana's yard), not on a road by the basin
	if z[ 'id' ] == 'vanasadam': z[ 'start' ] = [ 1935, - 845, 2.3 ]

out = [ { k: v for k, v in z.items() if k != 'geom' } for z in Z ]
for z in out: print( z[ 'id' ], z[ 'start' ], z[ 'area' ], 'm2', len( z[ 'rings' ] ), 'rings', sum( len( r ) // 2 for r in z[ 'rings' ] ), 'points' )
json.dump( out, open( os.path.join( ROOT, 'src', 'driftzones-data.json' ), 'w' ), separators = ( ',', ':' ), ensure_ascii = False )
if len( sys.argv ) > 2:
	pk = sys.argv[ 2 ]
	for z in Z:
		b = z[ 'geom' ].bounds; m = max( b[ 2 ] - b[ 0 ], b[ 3 ] - b[ 1 ] ) * 0.15 + 40
		json.dump( [ r for r in ( [ ( q.exterior.coords[ :] ) for q in ( z[ 'geom' ].geoms if hasattr( z[ 'geom' ], 'geoms' ) else [ z[ 'geom' ] ] ) ] ) ], open( f'{pk}/{z["id"]}.json', 'w' ) )
		os.system( f'OSM_PKL={sys.argv[1]} python3 {HERE}/plot.py {b[0]-m} {b[1]-m} {b[2]+m} {b[3]+m} {pk}/z-{z["id"]}.png {pk}/{z["id"]}.json' )
