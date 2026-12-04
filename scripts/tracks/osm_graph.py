# Car road graph from the bbbike Tallinn OSM extract, for routing the extra race circuits (scripts/tracks/build-tracks.py).
# Keeps: drivable highways, their names, oneway, maxspeed; turn restrictions (only_* and no_*). Pickled for speed.
import gzip, pickle, sys, xml.etree.ElementTree as ET
CAR = { 'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
        'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street' }
def main( src, out ):
	nodes, ways, rels = {}, {}, []
	for ev, el in ET.iterparse( gzip.open( src ), events = ( 'end', ) ):
		t = el.tag
		if t == 'node':
			nodes[ int( el.get( 'id' ) ) ] = ( float( el.get( 'lat' ) ), float( el.get( 'lon' ) ) )
			el.clear()
		elif t == 'way':
			tags = { c.get( 'k' ): c.get( 'v' ) for c in el if c.tag == 'tag' }
			if tags.get( 'highway' ) in CAR and tags.get( 'access' ) not in ( 'no', 'private' ) and tags.get( 'area' ) != 'yes':
				nd = [ int( c.get( 'ref' ) ) for c in el if c.tag == 'nd' ]
				ow = tags.get( 'oneway' )
				one = 1 if ow in ( 'yes', '1', 'true' ) or tags.get( 'junction' ) in ( 'roundabout', 'circular' ) or tags[ 'highway' ] == 'motorway' else ( - 1 if ow == '-1' else 0 )
				if ow == 'no': one = 0
				ways[ int( el.get( 'id' ) ) ] = { 'nd': nd, 'name': tags.get( 'name', '' ), 'hw': tags[ 'highway' ], 'one': one,
					'bridge': tags.get( 'bridge' ) not in ( None, 'no' ), 'tunnel': tags.get( 'tunnel' ) not in ( None, 'no' ) }
			el.clear()
		elif t == 'relation':
			tags = { c.get( 'k' ): c.get( 'v' ) for c in el if c.tag == 'tag' }
			if tags.get( 'type' ) == 'restriction' and tags.get( 'restriction' ):
				m = { 'from': [], 'via': [], 'to': [] }
				for c in el:
					if c.tag == 'member' and c.get( 'role' ) in m: m[ c.get( 'role' ) ].append( ( c.get( 'type' ), int( c.get( 'ref' ) ) ) )
				rels.append( ( tags[ 'restriction' ], m ) )
			el.clear()
	used = { n for w in ways.values() for n in w[ 'nd' ] }
	nodes = { k: v for k, v in nodes.items() if k in used }
	pickle.dump( { 'nodes': nodes, 'ways': ways, 'rels': rels }, open( out, 'wb' ) )
	print( len( nodes ), 'nodes', len( ways ), 'ways', len( rels ), 'restrictions' )
main( sys.argv[ 1 ], sys.argv[ 2 ] )
