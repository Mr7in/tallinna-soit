# Packs the traced paint (scripts/paint/extract-paint.py tiles) for the game: public/paint/p_<Ekm>_<Nkm>.json, one per square
# kilometre, { "<e0>_<n0>": chunk } for the 250 m road chunks (keyed by their L-EST corner), world coordinates (x = E - 542000,
# z = 6589000 - N) in centimetres:
#   l: lines [ width cm, x, z, x, z, ... ]   r: rectangles (zebra stripes, stop lines) [ x, z ] x4   s: outlines (arrows)
#   w: wheel-track polygons   c: parked cars [ x, z, yaw (rad x 1000) ]
# public/paint/index.json lists the covered boxes: inside them the game draws this paint instead of the computed one.
#   python3 scripts/paint/pack-paint.py TILES_DIR E0 N0 E1 N1 [more boxes as E0 N0 E1 N1 ...]
import json, glob, os, sys, math
TILES = sys.argv[ 1 ]; boxes = [ list( map( int, sys.argv[ i:i + 4 ] ) ) for i in range( 2, len( sys.argv ), 4 ) ]
OE, ON, CH = 542000, 6589000, 250
OUT = 'public/paint'; os.makedirs( OUT, exist_ok = True )
packs = {}
def put( key, k, item ):
	E, N = key
	ch = ( int( E // CH * CH ), int( N // CH * CH ) )
	pk = f'p_{ch[ 0 ] // 1000}_{ch[ 1 ] // 1000}'
	c = packs.setdefault( pk, {} ).setdefault( f'{ch[ 0 ]}_{ch[ 1 ]}', { 'l': [], 'r': [], 's': [], 'w': [], 'c': [] } )
	c[ k ].append( item )
W = lambda F: [ round( ( F[ i ] - OE ) * 100 ) if i % 2 == 0 else round( ( ON - F[ i ] ) * 100 ) for i in range( len( F ) ) ]
mid = lambda F: ( sum( F[ 0::2 ] ) / ( len( F ) // 2 ), sum( F[ 1::2 ] ) / ( len( F ) // 2 ) )
n = 0
for f in glob.glob( TILES + '/*.json' ):
	d = json.load( open( f ) )
	if d.get( 'none' ): continue
	for l in d[ 'l' ]: put( mid( l[ 1: ] ), 'l', [ round( l[ 0 ] * 100 ) ] + W( l[ 1: ] ) )
	for k in ( 'r', 's', 'w' ):
		for p in d.get( k, [] ): put( mid( p ), k, W( p ) )
	for x, y, b in d.get( 'c', [] ):
		yaw = math.pi - b
		if ( hash( ( round( x ), round( y ) ) ) & 1 ): yaw += math.pi # which way round a car stands is not in the photo
		put( ( x, y ), 'c', [ round( ( x - OE ) * 100 ), round( ( ON - y ) * 100 ), round( ( ( yaw + math.pi ) % ( 2 * math.pi ) - math.pi ) * 1000 ) ] )
	n += 1
# every covered chunk gets an entry, also an empty one (then it simply has no paint)
for E0, N0, E1, N1 in boxes:
	for e in range( E0, E1, CH ):
		for nn in range( N0, N1, CH ): put( ( e + 1, nn + 1 ), 'l', None ); packs[ f'p_{e // 1000}_{nn // 1000}' ][ f'{e}_{nn}' ][ 'l' ].pop()
tot = 0
for pk, P in packs.items():
	s = json.dumps( P, separators = ( ',', ':' ) )
	open( f'{OUT}/{pk}.json', 'w' ).write( s ); tot += len( s )
json.dump( { 'v': 1, 'boxes': boxes }, open( f'{OUT}/index.json', 'w' ) )
print( n, 'tiles,', len( packs ), 'packs,', round( tot / 1e6, 1 ), 'MB' )
