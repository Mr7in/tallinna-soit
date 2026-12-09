# Cleans the published public/harbour.json without the photos: water narrower than 3 m is land again (build-harbour.py made a
# 1 m line of "water" round every zone, a trench across every street it met: Ahtri, Viimsi, Muuga; found by the map sweep,
# 9 Dec 2026). build-harbour.py itself no longer makes them; run this only on a harbour.json built before that.
#   python3 scripts/harbour/clean-water.py [public/harbour.json]
import sys, json, zlib, base64, numpy as np
from scipy import ndimage as nd
P = sys.argv[ 1 ] if len( sys.argv ) > 1 else 'public/harbour.json'
h = json.load( open( P ) )
N = 250; off = ( N * N + 7 ) // 8
gone = 0
for k, v in h[ 'chunks' ].items():
	b = np.frombuffer( zlib.decompress( base64.b64decode( v ) ), np.uint8 ).copy()
	planes = [ np.unpackbits( b[ i * off:( i + 1 ) * off ] )[ :N * N ].reshape( N, N ).astype( bool ) for i in range( 3 ) ]
	W, I = planes[ 0 ], planes[ 1 ]
	water = W & I
	keep = nd.binary_dilation( nd.binary_opening( water, np.ones( ( 3, 3 ) ) ), np.ones( ( 3, 3 ) ) )
	thin = water & ~ keep
	if not thin.any(): continue
	gone += int( thin.sum() )
	planes[ 0 ] = W & ~ thin
	pk = b''.join( np.packbits( p.astype( np.uint8 ).ravel() ).tobytes() for p in planes )
	h[ 'chunks' ][ k ] = base64.b64encode( zlib.compress( pk, 9 ) ).decode()
json.dump( h, open( P, 'w' ), separators = ( ',', ':' ) )
print( 'water cells made land:', gone )
