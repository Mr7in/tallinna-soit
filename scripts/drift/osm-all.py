# every tagged way and relation of the extract in world metres (x = E - 542000, z = 6589000 - N), for finding drift areas
import gzip, re, pickle, sys
from pyproj import Transformer
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
A = re.compile( r' (\w+)="([^"]*)"' )
T = re.compile( 'k="([^"]*)" v="([^"]*)"' )
lon = {}; ways = []; rels = []; pts = []
kind = 0; tags = None; cur = None; mem = None; wid = 0; nid = 0
for line in gzip.open( sys.argv[ 1 ], 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		a = dict( A.findall( s ) ); nid = int( a[ 'id' ] ); lon[ nid ] = ( float( a[ 'lon' ] ), float( a[ 'lat' ] ) )
		kind = 1 if not s.endswith( '/>' ) else 0; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}; wid = int( A.search( s ).group( 2 ) )
	elif s.startswith( '<relation' ): kind = 3; mem = []; tags = {}; wid = int( A.search( s ).group( 2 ) )
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( s.split( '"' )[ 1 ] ) )
	elif s.startswith( '<member' ) and kind == 3:
		a = dict( A.findall( s ) )
		if a.get( 'type' ) == 'way': mem.append( ( int( a[ 'ref' ] ), a.get( 'role', '' ) ) )
	elif s.startswith( '<tag' ) and kind:
		m = T.search( s )
		if m: tags[ m.group( 1 ) ] = m.group( 2 )
	elif s == '</node>':
		if tags: pts.append( ( nid, tags ) )
		kind = 0
	elif s == '</way>':
		ways.append( ( wid, cur, tags ) ); kind = 0
	elif s == '</relation>':
		rels.append( ( wid, mem, tags ) ); kind = 0
relw = set( r for _, m, _ in rels for r, _ in m )
W = [ w for w in ways if w[ 2 ] or w[ 0 ] in relw ]
used = set( n for _, r, _ in W for n in r ) | set( n for n, _ in pts )
ids = [ n for n in used if n in lon ]
E, N = tr.transform( [ lon[ n ][ 0 ] for n in ids ], [ lon[ n ][ 1 ] for n in ids ] )
xy = { n: ( e - 542000, 6589000 - nn ) for n, e, nn in zip( ids, E, N ) }
res = dict( ways = { w: ( [ xy[ r ] for r in refs if r in xy ], t ) for w, refs, t in W }, rels = rels, pts = [ ( xy[ n ], t ) for n, t in pts if n in xy ] )
pickle.dump( res, open( sys.argv[ 2 ], 'wb' ) )
print( len( res[ 'ways' ] ), len( rels ), len( res[ 'pts' ] ) )
