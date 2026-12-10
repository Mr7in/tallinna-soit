# wave-check.py: robot 2, bridges that go up and down (Martin, 10 Dec 2026: the footways beside the Pärnu mnt viaduct waved
# 8 m up and down). Reads every chunk of public/city (no browser): every road deck (piece type 1) and every footbridge (`d`)
# resampled every 2 m along its line; a real bridge bends slowly, so a stretch whose height leaves a smooth fit over 30 m by
# more than 0.6 m, or a grade over 12 % on a road deck (20 % on a footbridge), is a lidar misreading (trees, the ground beside).
#
#   python3 scripts/sweep/wave-check.py [x0,z0,x1,z1]   -> .cache/sweep/waves.json + a summary
import json, os, sys, glob, math
import numpy as np

ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
CITY = os.path.join( ROOT, 'public', 'city' )
BOX = list( map( float, sys.argv[ 1 ].split( ',' ) ) ) if len( sys.argv ) > 1 else None

def profile( P, Y ):
	# resample at 2 m: s, x, z, y
	S = [ 0 ]
	for i in range( 1, len( P ) ): S.append( S[ - 1 ] + math.dist( P[ i - 1 ], P[ i ] ) )
	L = S[ - 1 ]
	if L < 20: return None
	s = np.arange( 0, L + 1e-6, 2.0 )
	x = np.interp( s, S, [ p[ 0 ] for p in P ] ); z = np.interp( s, S, [ p[ 1 ] for p in P ] ); y = np.interp( s, S, Y )
	return s, x, z, y

def check( s, x, z, y, maxg ):
	finds = []
	# smooth fit: moving quadratic over 30 m
	n = len( s ); w = 7
	for i in range( n ):
		a, b = max( 0, i - w ), min( n, i + w + 1 )
		if b - a < 6: continue
		c = np.polyfit( s[ a : b ] - s[ i ], y[ a : b ], 2 )
		off = y[ i ] - c[ 2 ]
		if abs( off ) > 0.6: finds.append( ( 'wave', float( x[ i ] ), float( z[ i ] ), round( float( off ), 2 ) ) )
	g = np.abs( np.diff( y ) ) / 2.0
	for i in np.where( g > maxg )[ 0 ]: finds.append( ( 'steep', float( x[ i ] ), float( z[ i ] ), round( float( g[ i ] ), 3 ) ) )
	return finds

out = []; seen = set(); nd = nf = 0
for f in sorted( glob.glob( os.path.join( CITY, 'pk_o_*.txt' ) ) ):
	for line in open( f ):
		key, _, v = line.partition( '\t' )
		d = json.loads( v )
		for p in d.get( 'w', [] ):
			if p[ 4 ] != 1 or not p[ 9 ]: continue
			pid = ( 'w', p[ 12 ] if len( p ) > 12 else None, round( p[ 7 ][ 0 ], 1 ), round( p[ 7 ][ 1 ], 1 ) )
			if pid in seen: continue
			seen.add( pid )
			P = [ ( p[ 7 ][ k ], p[ 7 ][ k + 1 ] ) for k in range( 0, len( p[ 7 ] ), 2 ) ]
			if BOX and not any( BOX[ 0 ] <= a <= BOX[ 2 ] and BOX[ 1 ] <= b <= BOX[ 3 ] for a, b in P ): continue
			pr = profile( P, p[ 9 ] )
			if pr is None: continue
			nd += 1
			for t in check( *pr, 0.12 ): out.append( { 'kind': 'deck', 'way': p[ 12 ] if len( p ) > 12 else None, 'chunk': key, 'type': t[ 0 ], 'x': round( t[ 1 ], 1 ), 'z': round( t[ 2 ], 1 ), 'v': t[ 3 ] } )
		for fb in d.get( 'd', [] ):
			fl = fb[ 4 ]
			P = [ ( fl[ k ], fl[ k + 1 ] ) for k in range( 0, len( fl ) - 2, 3 ) ]; Y = [ fl[ k + 2 ] for k in range( 0, len( fl ) - 2, 3 ) ]
			pid = ( 'd', round( P[ 0 ][ 0 ], 1 ), round( P[ 0 ][ 1 ], 1 ) )
			if pid in seen: continue
			seen.add( pid )
			if BOX and not any( BOX[ 0 ] <= a <= BOX[ 2 ] and BOX[ 1 ] <= b <= BOX[ 3 ] for a, b in P ): continue
			pr = profile( P, Y )
			if pr is None: continue
			nf += 1
			for t in check( *pr, 0.20 ): out.append( { 'kind': 'footbridge', 'chunk': key, 'type': t[ 0 ], 'x': round( t[ 1 ], 1 ), 'z': round( t[ 2 ], 1 ), 'v': t[ 3 ] } )

# places: finds within 40 m of each other are one place
places = []
for o in sorted( out, key = lambda o: - abs( o[ 'v' ] ) ):
	for pl in places:
		if math.hypot( pl[ 'x' ] - o[ 'x' ], pl[ 'z' ] - o[ 'z' ] ) < 40 and pl[ 'kind' ] == o[ 'kind' ]: pl[ 'n' ] += 1; break
	else: places.append( dict( o, n = 1 ) )
os.makedirs( os.path.join( ROOT, '.cache', 'sweep' ), exist_ok = True )
json.dump( { 'finds': out, 'places': places }, open( os.path.join( ROOT, '.cache', 'sweep', 'waves.json' ), 'w' ) )
print( 'decks', nd, 'footbridges', nf, 'finds', len( out ), 'places', len( places ) )
for k in ( 'deck', 'footbridge' ):
	P = [ p for p in places if p[ 'kind' ] == k ]
	print( k, len( P ), 'places;', 'worst:', [ ( p[ 'type' ], p[ 'x' ], p[ 'z' ], p[ 'v' ], p[ 'n' ] ) for p in P[ : 12 ] ] )
