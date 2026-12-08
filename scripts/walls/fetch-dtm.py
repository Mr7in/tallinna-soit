# The 1 m lidar terrain model (ground only, no buildings or trees) for the whole play area: Maa-amet's `dem_1m_geotiff`,
# sheets of 5 x 5 km (1:10 000 sheet numbers: N = 5900 + a * 100 + c * 10, E = 200 + b * 100 + d * 10 km for "abcdq",
# q 1 SW, 2 SE, 3 NW, 4 NE), about 70 MB each, 3 s a sheet from a cloud session.
#   python3 scripts/walls/fetch-dtm.py <folder>
import sys, os, json, subprocess
from concurrent.futures import ThreadPoolExecutor
D = sys.argv[ 1 ]; os.makedirs( D, exist_ok = True )
A = json.load( open( os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', 'area.json' ) ) )
P = A[ 'polygon' ] if isinstance( A, dict ) and 'polygon' in A else A
if isinstance( P, dict ): P = next( v for v in P.values() if isinstance( v, list ) )
def inside( e, n ):
	c = False
	for i in range( len( P ) ):
		a = P[ i ]; b = P[ i - 1 ]
		if ( a[ 1 ] > n ) != ( b[ 1 ] > n ) and e < ( b[ 0 ] - a[ 0 ] ) * ( n - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ) + a[ 0 ]: c = not c
	return c
def name( e, n ): # the sheet whose south-west corner is ( e, n ) km, multiples of 5
	a = ( n - 5900 ) // 100; c = ( n - 5900 ) % 100 // 10; b = ( e - 200 ) // 100; d = ( e - 200 ) % 100 // 10
	return '%d%d%d%d%d' % ( a, b, c, d, 1 + ( e % 10 >= 5 ) + 2 * ( n % 10 >= 5 ) )
es = [ p[ 0 ] for p in P ]; ns = [ p[ 1 ] for p in P ]; todo = []
for n in range( int( min( ns ) // 5000 ) * 5, int( max( ns ) // 1000 ) + 1, 5 ):
	for e in range( int( min( es ) // 5000 ) * 5, int( max( es ) // 1000 ) + 1, 5 ):
		if any( inside( e * 1000 + i * 250, n * 1000 + j * 250 ) for i in range( 21 ) for j in range( 21 ) ): todo.append( ( e, n ) )
def get( q ):
	s = name( *q ); f = '%s/%s.tif' % ( D, s )
	if os.path.exists( f ) and os.path.getsize( f ) > 1e6: return
	u = 'https://geoportaal.maaruum.ee/index.php?lang_id=1&plugin_act=otsing&kaardiruut=%s&andmetyyp=dem_1m_geotiff&dl=1&f=%s_dtm_1m.tif&page_id=614' % ( s, s )
	for k in range( 3 ):
		subprocess.run( [ 'curl', '-s', '-m', '900', '-o', f + '.part', u ] ) # (urllib's user agent gets 403 here)
		if os.path.exists( f + '.part' ) and os.path.getsize( f + '.part' ) > 1e6: os.rename( f + '.part', f ); print( s, q, os.path.getsize( f ) >> 20, 'MB', flush = True ); return
		print( s, 'failed', flush = True )
print( len( todo ), 'sheets' )
with ThreadPoolExecutor( 4 ) as ex: list( ex.map( get, todo ) )
json.dump( { name( *q ): q for q in todo }, open( D + '/sheets.json', 'w' ) )
