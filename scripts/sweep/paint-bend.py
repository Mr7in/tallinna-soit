#!/usr/bin/env python3
# Road paint lines that bend where the street is straight (map sweep, 10 Dec 2026; Martin's picture: a long white line curving
# all the way to the horizon on a straight road). Every planned line as long as a window is cut into 100 m windows (WIN) (every 10 m); in
# each window the line's largest distance from its own chord is held against the same for the car way it lies along (the map's
# centre line, which the base map straightened to the real carriageway). A window where the line bends 0.35 m or more over
# what the way does is a bent stretch. Writes .cache/sweep/paint-bend.json: [ x, z, bend m, way bend m, line length, file, key, i ].
#   python3 scripts/sweep/paint-bend.py [x0,z0,x1,z1]
import json, os, glob, sys, math
import numpy as np
from shapely.geometry import LineString
from shapely import STRtree, points as mkpoints

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
WIN = int( os.environ.get( 'WIN', 100 ) ) // 2 # window in samples of 2 m
box = [ float( v ) for v in sys.argv[ 1 ].split( ',' ) ] if len( sys.argv ) > 1 else None
segs, sid = [], []
ways = {}
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		d = json.loads( line.split( '\t', 1 )[ 1 ] )
		for w in d.get( 'w', [] ):
			if w[ 0 ] > 3 or w[ 4 ]: continue
			F = np.array( w[ 7 ], float ).reshape( -1, 2 )
			if len( F ) < 2: continue
			k = len( ways ); ways[ k ] = F
			for j in range( len( F ) - 1 ): segs.append( LineString( F[ j: j + 2 ] ) ); sid.append( k )
ST = STRtree( segs ); sid = np.array( sid )

def bend( P ):
	a, b = P[ 0 ], P[ -1 ]; d = b - a; L = np.hypot( *d ) or 1
	return np.abs( ( P[ :, 0 ] - a[ 0 ] ) * d[ 1 ] - ( P[ :, 1 ] - a[ 1 ] ) * d[ 0 ] ).max() / L

out = []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/paint/q_*.json' ) ) ):
	for key, ch in json.load( open( f ) ).items():
		if not isinstance( ch, dict ): continue
		for i, L in enumerate( ch.get( 'l', [] ) ):
			if L[ 4 ] & ( 8 | 16 | 32 ): continue
			xy = np.array( L[ 5: ], float ).reshape( -1, 2 ) / 100
			if box and not ( box[ 0 ] <= xy[ :, 0 ].mean() <= box[ 2 ] and box[ 1 ] <= xy[ :, 1 ].mean() <= box[ 3 ] ): continue
			s = np.r_[ 0, np.cumsum( np.hypot( *np.diff( xy, axis = 0 ).T ) ) ]
			if s[ -1 ] < WIN * 2: continue
			u = np.arange( 0, s[ -1 ], 2.0 ); q = np.stack( [ np.interp( u, s, xy[ :, 0 ] ), np.interp( u, s, xy[ :, 1 ] ) ], 1 )
			near = ST.query_nearest( mkpoints( q ), max_distance = 15, return_distance = False )
			wid = np.full( len( q ), -1 ); wid[ near[ 0 ] ] = sid[ near[ 1 ] ]
			worst = None
			for a in range( 0, len( q ) - WIN, 5 ):
				W = q[ a: a + WIN + 1 ]; b = bend( W )
				if b < 0.35: continue
				ws = wid[ a: a + WIN + 1 ]
				if ( ws < 0 ).any(): continue
				# the way's own bend over the same stretch: its points projected nearest to the window's ends
				F = np.concatenate( [ ways[ k ] for k in np.unique( ws ) ] )
				g = LineString( W ); keep = F[ [ g.distance( mkpoints( p ) ) < 15 and 0 <= g.project( mkpoints( p ) ) <= g.length for p in F ] ] if len( F ) else F
				pts = np.vstack( [ W[ :1 ], keep[ np.argsort( [ g.project( mkpoints( p ) ) for p in keep ] ) ] if len( keep ) else np.zeros( ( 0, 2 ) ), W[ -1: ] ] )
				wb = bend( pts ) if len( pts ) > 2 else 0
				if b - wb >= 0.35 and ( worst is None or b - wb > worst[ 2 ] - worst[ 3 ] ): worst = [ round( W[ WIN // 2, 0 ], 1 ), round( W[ WIN // 2, 1 ], 1 ), round( b, 2 ), round( wb, 2 ) ]
			if worst: out.append( worst + [ round( s[ -1 ] ), os.path.basename( f ), key, i ] )
out.sort( key = lambda r: -( r[ 2 ] - r[ 3 ] ) )
json.dump( { 'bend': out }, open( os.path.join( ROOT, '.cache/sweep/paint-bend.json' ), 'w' ) )
print( 'bent lines', len( out ), 'over 1 m', sum( 1 for r in out if r[ 2 ] - r[ 3 ] >= 1 ) )
for r in out[ :15 ]: print( r )
