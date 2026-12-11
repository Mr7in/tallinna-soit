# Track atlas, step 1: car network + base map from the bbbike Tallinn OSM extract.
#   python3 scripts/tracks/atlas/load.py Tallinn.osm.gz net.pkl
# Keeps every drivable way with the tags the generator scores by (class, name, oneway, lanes, width, surface,
# maxspeed, bridge, tunnel, junction), turn restrictions, and for the atlas page's base map: coastline, water,
# forest / park areas and buildings (outlines only). Coordinates are L-EST97 metres (E, N).
import gzip, pickle, sys, xml.etree.ElementTree as ET
from pyproj import Transformer

CAR = { 'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
	'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service' }
TR = Transformer.from_crs( 4326, 3301, always_xy = True )

def main( src, out ):
	lat, lon = {}, {}
	ways, rels, base = {}, [], { 'coast': [], 'water': [], 'green': [], 'bld': [], 'rail': [] }
	raw = {}
	for ev, el in ET.iterparse( gzip.open( src ), events = ( 'end', ) ):
		t = el.tag
		if t == 'node':
			i = int( el.get( 'id' ) ); lat[ i ] = float( el.get( 'lat' ) ); lon[ i ] = float( el.get( 'lon' ) ); el.clear()
		elif t == 'way':
			tags = { c.get( 'k' ): c.get( 'v' ) for c in el if c.tag == 'tag' }
			nd = [ int( c.get( 'ref' ) ) for c in el if c.tag == 'nd' ]
			wid = int( el.get( 'id' ) ); hw = tags.get( 'highway' )
			if hw in CAR and tags.get( 'area' ) != 'yes':
				ow = tags.get( 'oneway' )
				one = 1 if ow in ( 'yes', '1', 'true' ) or tags.get( 'junction' ) in ( 'roundabout', 'circular' ) or hw == 'motorway' else ( -1 if ow == '-1' else 0 )
				if ow == 'no': one = 0
				ways[ wid ] = { 'nd': nd, 'hw': hw, 'name': tags.get( 'name', '' ), 'one': one,
					'lanes': tags.get( 'lanes' ), 'width': tags.get( 'width' ), 'surface': tags.get( 'surface', '' ),
					'access': tags.get( 'access', '' ), 'service': tags.get( 'service', '' ), 'maxspeed': tags.get( 'maxspeed', '' ),
					'bridge': tags.get( 'bridge' ) not in ( None, 'no' ), 'tunnel': tags.get( 'tunnel' ) not in ( None, 'no' ),
					'junction': tags.get( 'junction', '' ) }
			elif tags.get( 'natural' ) == 'coastline': base[ 'coast' ].append( nd )
			elif tags.get( 'natural' ) == 'water' or tags.get( 'waterway' ) == 'riverbank' or tags.get( 'landuse' ) in ( 'reservoir', 'basin' ):
				base[ 'water' ].append( nd )
			elif tags.get( 'landuse' ) in ( 'forest', 'grass', 'meadow', 'cemetery', 'recreation_ground' ) or tags.get( 'natural' ) in ( 'wood', 'scrub' ) or tags.get( 'leisure' ) in ( 'park', 'golf_course' ):
				base[ 'green' ].append( nd )
			elif 'building' in tags: base[ 'bld' ].append( nd )
			elif tags.get( 'railway' ) in ( 'rail', 'tram' ): base[ 'rail' ].append( nd )
			else: raw[ wid ] = nd # kept for water multipolygons
			el.clear()
		elif t == 'relation':
			tags = { c.get( 'k' ): c.get( 'v' ) for c in el if c.tag == 'tag' }
			if tags.get( 'type' ) == 'restriction' and tags.get( 'restriction' ):
				m = { 'from': [], 'via': [], 'to': [] }
				for c in el:
					if c.tag == 'member' and c.get( 'role' ) in m: m[ c.get( 'role' ) ].append( ( c.get( 'type' ), int( c.get( 'ref' ) ) ) )
				rels.append( ( tags[ 'restriction' ], m ) )
			elif tags.get( 'type' ) == 'multipolygon' and ( tags.get( 'natural' ) == 'water' or tags.get( 'landuse' ) in ( 'forest', ) or tags.get( 'natural' ) == 'wood' ):
				kind = 'water' if tags.get( 'natural' ) == 'water' else 'green'
				for c in el:
					if c.tag == 'member' and c.get( 'type' ) == 'way' and c.get( 'role' ) == 'outer':
						base.setdefault( 'mp_' + kind, [] ).append( int( c.get( 'ref' ) ) )
			el.clear()
	for k in ( 'water', 'green' ):
		for w in base.pop( 'mp_' + k, [] ):
			if w in raw: base[ k ].append( raw[ w ] )
	used = { n for w in ways.values() for n in w[ 'nd' ] } | { n for k in base for nd in base[ k ] for n in nd }
	ids = [ n for n in used if n in lat ]
	E, N = TR.transform( [ lon[ n ] for n in ids ], [ lat[ n ] for n in ids ] )
	xy = { n: ( e, nn ) for n, e, nn in zip( ids, E, N ) }
	ll = { n: ( lat[ n ], lon[ n ] ) for n in ids }
	pickle.dump( { 'xy': xy, 'll': ll, 'ways': ways, 'rels': rels, 'base': base }, open( out, 'wb' ) )
	print( len( ids ), 'nodes', len( ways ), 'car ways', len( rels ), 'restrictions', { k: len( v ) for k, v in base.items() } )

main( sys.argv[ 1 ], sys.argv[ 2 ] )
