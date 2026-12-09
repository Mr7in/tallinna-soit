#!/usr/bin/env python3
# Map sweep, stage 2: road bridges and viaducts read from the published chunks (no browser).
#   span      a deck with a gap of more than 50 m between its supports (pier rows `pr` or the deck's ends): a slab hanging free
#   end-air   a deck end that no other car way goes on from, standing more than 0.8 m off the ground street nearest to it
#   kink      a deck whose height bends more than 4 % within 10 m (a hump or a dip in the slab)
#   steep     a deck steeper than 8 % over 20 m
# Writes .cache/sweep/bridges.json.
import json, glob, os, math, collections
import numpy as np
from scipy.spatial import cKDTree
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
OUT = os.path.join( ROOT, '.cache', 'sweep' ); os.makedirs( OUT, exist_ok = True )
decks = {}; piers = []; ends_all = []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		key, js = line.split( '\t', 1 ); d = json.loads( js )
		for w in d.get( 'w', [] ):
			if w[ 0 ] > 3: continue
			fl, ys = w[ 7 ], w[ 9 ] if len( w ) > 9 and isinstance( w[ 9 ], list ) else None
			pts = np.array( fl, float ).reshape( -1, 2 )
			for e in ( 0, -1 ): ends_all.append( ( pts[ e, 0 ], pts[ e, 1 ], ys[ e ] if ys else np.nan, w[ 12 ], w[ 4 ] ) )
			if w[ 4 ] != 1 or not ys: continue
			decks.setdefault( w[ 12 ], [] ).append( ( pts, np.array( ys, float ), w[ 0 ], w[ 1 ] ) )
		pr = d.get( 'pr', [] )
		for k in range( 0, len( pr ) - 6, 7 ): piers.append( pr[ k: k + 7 ] )
print( 'deck ways', len( decks ), 'pier rows', len( piers ) )
PT = cKDTree( np.array( [ ( p[ 0 ], p[ 1 ] ) for p in piers ] ) ) if piers else None
EA = np.array( [ ( e[ 0 ], e[ 1 ] ) for e in ends_all ] ); ET = cKDTree( EA )
finds = []
for wid, pieces in decks.items():
	# one polyline per way: join the pieces in chunk order by their ends
	pieces.sort( key = lambda p: len( p[ 0 ] ), reverse = True )
	pts = np.concatenate( [ p[ 0 ] for p in pieces ] ); ys = np.concatenate( [ p[ 1 ] for p in pieces ] )
	o = np.argsort( np.arctan2( 0, 1 ) + ( pts - pts[ 0 ] ) @ ( ( pts[ -1 ] - pts[ 0 ] ) / ( np.linalg.norm( pts[ -1 ] - pts[ 0 ] ) + 1e-9 ) ) )
	pts, ys = pts[ o ], ys[ o ]
	keep = np.r_[ True, np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) > 0.05 ]; pts, ys = pts[ keep ], ys[ keep ]
	if len( pts ) < 2: continue
	s = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]; L = s[ -1 ]
	if L < 8: continue
	kind = pieces[ 0 ][ 2 ]
	# supports along the deck
	sup = [ 0, L ]
	if PT is not None:
		for j in PT.query_ball_point( pts.mean( 0 ), L / 2 + 20 ):
			px, pz = piers[ j ][ 0 ], piers[ j ][ 1 ]
			dd = np.linalg.norm( pts - ( px, pz ), axis = 1 ); k = int( dd.argmin() )
			if dd[ k ] < 12: sup.append( s[ k ] )
	sup = np.sort( sup ); gap = float( np.diff( sup ).max() )
	if gap > 50: finds.append( { 'type': 'span', 'x': float( pts[ len( pts ) // 2, 0 ] ), 'z': float( pts[ len( pts ) // 2, 1 ] ), 'worst': round( gap ), 'way': int( wid ), 'kind': int( kind ), 'len': round( L ) } )
	# grade and kinks on a 2 m resample
	u = np.arange( 0, L, 2.0 ); y = np.interp( u, s, ys )
	if len( u ) > 10:
		g = np.diff( y ) / 2
		g10 = np.convolve( g, np.ones( 5 ) / 5, 'valid' )
		dg = np.abs( g10[ 5: ] - g10[ :-5 ] ) if len( g10 ) > 5 else np.zeros( 0 )
		if len( dg ) and dg.max() > 0.04:
			k = int( dg.argmax() ) + 5; finds.append( { 'type': 'kink', 'x': float( np.interp( u[ k ], s, pts[ :, 0 ] ) ), 'z': float( np.interp( u[ k ], s, pts[ :, 1 ] ) ), 'worst': round( float( dg.max() ) * 100, 1 ), 'way': int( wid ), 'kind': int( kind ), 'len': round( L ) } )
		g20 = np.convolve( g, np.ones( 10 ) / 10, 'valid' )
		if len( g20 ) and np.abs( g20 ).max() > 0.08:
			k = int( np.abs( g20 ).argmax() ) + 5; finds.append( { 'type': 'steep', 'x': float( np.interp( u[ k ], s, pts[ :, 0 ] ) ), 'z': float( np.interp( u[ k ], s, pts[ :, 1 ] ) ), 'worst': round( float( np.abs( g20 ).max() ) * 100, 1 ), 'way': int( wid ), 'kind': int( kind ), 'len': round( L ) } )
	# ends: another car way going on from it, at about its height
	for e in ( 0, -1 ):
		x, z, y0 = pts[ e, 0 ], pts[ e, 1 ], ys[ e ]
		near = [ j for j in ET.query_ball_point( ( x, z ), 1.5 ) if ends_all[ j ][ 3 ] != wid ]
		if not near: finds.append( { 'type': 'end-free', 'x': float( x ), 'z': float( z ), 'worst': 0, 'way': int( wid ), 'kind': int( kind ), 'len': round( L ) } ); continue
		dy = [ abs( ends_all[ j ][ 2 ] - y0 ) for j in near if ends_all[ j ][ 2 ] == ends_all[ j ][ 2 ] ]
		if dy and min( dy ) > 0.8: finds.append( { 'type': 'end-air', 'x': float( x ), 'z': float( z ), 'worst': round( min( dy ), 2 ), 'way': int( wid ), 'kind': int( kind ), 'len': round( L ) } )
print( collections.Counter( f[ 'type' ] for f in finds ) )
W = { 'span': 2, 'kink': 2, 'steep': 1, 'end-air': 3, 'end-free': 1 }
for f in finds: f[ 'score' ] = round( W[ f[ 'type' ] ] * ( 1.6 if f[ 'kind' ] == 1 else 1 if f[ 'kind' ] == 2 else 0.35 ) * ( 1 + min( 5, f[ 'worst' ] / 10 if f[ 'type' ] == 'span' else f[ 'worst' ] ) ), 2 )
finds.sort( key = lambda f: - f[ 'score' ] )
json.dump( finds, open( os.path.join( OUT, 'bridges.json' ), 'w' ) )
for f in finds[ :15 ]: print( f )
