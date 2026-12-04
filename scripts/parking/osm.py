# one pass over the OSM extract: everything parking and fuel needs, world metres (x = E - 542000, z = 6589000 - N)
import gzip, re, pickle, sys
from pyproj import Transformer
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
A = re.compile( r' (\w+)="([^"]*)"' )
nodes = {}; out = dict( ways = [], rels = [], pts = [] )
cur = None; tags = None; kind = 0; nid = 0; wid = 0; mem = None
def keep( t ):
	return ( t.get( 'amenity' ) in ( 'parking', 'parking_space', 'fuel' ) or t.get( 'highway' ) or t.get( 'building' ) or t.get( 'man_made' ) in ( 'canopy', 'fuel_pump' )
		or t.get( 'shop' ) or t.get( 'landuse' ) == 'retail' )
for line in gzip.open( sys.argv[ 1 ], 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		a = dict( A.findall( s ) ); nid = int( a[ 'id' ] ); nodes[ nid ] = ( float( a[ 'lon' ] ), float( a[ 'lat' ] ) )
		kind = 1 if not s.endswith( '/>' ) else 0; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}; wid = int( A.search( s ).group( 2 ) )
	elif s.startswith( '<relation' ): kind = 3; mem = []; tags = {}; wid = int( A.search( s ).group( 2 ) )
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( s.split( '"' )[ 1 ] ) )
	elif s.startswith( '<member' ) and kind == 3:
		a = dict( A.findall( s ) )
		if a.get( 'type' ) == 'way': mem.append( ( int( a[ 'ref' ] ), a.get( 'role', '' ) ) )
	elif s.startswith( '<tag' ) and kind:
		m = re.search( 'k="([^"]*)" v="([^"]*)"', s )
		if m: tags[ m.group( 1 ) ] = m.group( 2 )
	elif s == '</node>':
		if tags.get( 'amenity' ) in ( 'fuel', 'parking' ) or tags.get( 'man_made' ) == 'fuel_pump' or tags.get( 'amenity' ) == 'fuel_pump' or tags.get( 'barrier' ): out[ 'pts' ].append( ( nid, dict( tags ) ) )
		kind = 0
	elif s == '</way>':
		out[ 'ways' ].append( ( wid, cur, dict( tags ) ) ); kind = 0
	elif s == '</relation>':
		if tags.get( 'amenity' ) in ( 'parking', 'fuel' ) or tags.get( 'building' ): out[ 'rels' ].append( ( wid, mem, dict( tags ) ) )
		kind = 0
used = set()
allw = { w[ 0 ]: w for w in out[ 'ways' ] }
relw = set( r for _, mem, _ in out[ 'rels' ] for r, _ in mem )
W = [ w for w in out[ 'ways' ] if keep( w[ 2 ] ) or w[ 0 ] in relw ]
for _, refs, _ in W: used.update( refs )
for n, _ in out[ 'pts' ]: used.add( n )
xy = {}
import numpy as np
ids = [ n for n in used if n in nodes ]
E, N = tr.transform( [ nodes[ n ][ 0 ] for n in ids ], [ nodes[ n ][ 1 ] for n in ids ] )
for n, e, nn in zip( ids, E, N ): xy[ n ] = ( e - 542000, 6589000 - nn )
res = dict( ways = { w: ( [ xy[ r ] for r in refs if r in xy ], t, refs ) for w, refs, t in W }, rels = out[ 'rels' ], pts = [ ( xy[ n ], t ) for n, t in out[ 'pts' ] if n in xy ] )
pickle.dump( res, open( sys.argv[ 2 ], 'wb' ) )
print( len( res[ 'ways' ] ), len( res[ 'rels' ] ), len( res[ 'pts' ] ) )
