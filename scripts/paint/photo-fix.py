#!/usr/bin/env python3
# Road paint held against the photo (scripts/sweep/paint-photo.py first): lines the 10 cm orthophoto contradicts are fixed in
# the published packs (public/paint), map sweep, 10 Dec 2026.
#   gone   a line where the photo shows clear sunlit asphalt and no paint over 70 % of what it can see (12 m at least):
#          lines planned from the lanes where the photo saw nothing, in tram corridors, on residential streets
#   moved  a line lying 0.25 .. 0.8 m beside paint the photo shows, all along (60 % of what it sees, one steady offset):
#          moved onto the paint
# Prints what it did; the packs are rewritten in place (git keeps the old ones). DRY=1 only counts.
import json, os, glob, collections
import numpy as np
from shapely.geometry import Polygon
from shapely import STRtree, points as mkpoints
# the raised pavements: a line is not moved onto one (it would sit under the slab)
tris = []
for f in sorted( glob.glob( os.path.join( os.path.dirname( __file__ ), '..', '..', 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		if '"sw"' not in line and '"swa"' not in line: continue
		d = json.loads( line.split( '\t', 1 )[ 1 ] )
		for nm in ( 'sw', 'swa' ):
			S = d.get( nm )
			if not S: continue
			V, I = S[ 'v' ], S[ 'i' ]
			for t in range( 0, len( I ) - 2, 3 ): tris.append( Polygon( [ ( V[ 2 * I[ t + j ] ], V[ 2 * I[ t + j ] + 1 ] ) for j in range( 3 ) ] ) )
WT = STRtree( tris )
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
R = json.load( open( os.path.join( ROOT, '.cache/sweep/paint-photo.json' ) ) )
packs = {}
def pack( fn ):
	if fn not in packs: packs[ fn ] = json.load( open( os.path.join( ROOT, 'public/paint', fn ) ) )
	return packs[ fn ]
drop = collections.defaultdict( set ); n = collections.Counter(); metres = collections.Counter()
for fn, key, i, on, off, bare, blind, o, iqr in R[ 'lines' ]:
	seen = on + off + bare
	if seen < 24: continue
	L = pack( fn )[ key ][ 'l' ][ i ]
	if bare >= 0.7 * seen and on <= 0.15 * seen:
		drop[ ( fn, key ) ].add( i ); n[ 'gone' ] += 1; metres[ 'gone' ] += seen * 0.5
	elif off >= 0.6 * seen and on <= 0.25 * seen and iqr <= 0.2 and 0.25 <= abs( o ) <= 0.8:
		xy = np.array( L[ 5: ], float ).reshape( -1, 2 ) / 100
		t = np.gradient( xy, axis = 0 ); t /= np.linalg.norm( t, axis = 1 )[ :, None ] + 1e-9
		nrm = np.stack( [ - t[ :, 1 ], t[ :, 0 ] ], 1 )
		# a line ending on a chunk edge goes on in the next chunk unmoved: the move eases in over 12 m from such an end
		s = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( xy, axis = 0 ), axis = 1 ) ) ]
		edge = lambda p: min( abs( p[ 0 ] / 250 - round( p[ 0 ] / 250 ) ), abs( p[ 1 ] / 250 - round( p[ 1 ] / 250 ) ) ) < 2e-4
		k = np.ones( len( xy ) )
		if edge( xy[ 0 ] ): k = np.minimum( k, s / 12 )
		if edge( xy[ -1 ] ): k = np.minimum( k, ( s[ -1 ] - s ) / 12 )
		if s[ -1 ] < 30 and ( edge( xy[ 0 ] ) or edge( xy[ -1 ] ) ): continue
		# densify so the ease is a smooth bend, not one long slanting segment
		u = np.unique( np.r_[ s, np.arange( 0, s[ -1 ], 2.0 ) ] ); xy = np.stack( [ np.interp( u, s, xy[ :, 0 ] ), np.interp( u, s, xy[ :, 1 ] ) ], 1 ); k = np.interp( u, s, k )
		t = np.gradient( xy, axis = 0 ); t /= np.linalg.norm( t, axis = 1 )[ :, None ] + 1e-9
		nrm = np.stack( [ - t[ :, 1 ], t[ :, 0 ] ], 1 )
		xy = xy + nrm * ( o * np.clip( k, 0, 1 ) )[ :, None ]
		if len( WT.query( mkpoints( xy ), predicate = 'within' )[ 0 ] ) > 0.05 * len( xy ): continue
		L[ 5: ] = [ int( round( v * 100 ) ) for v in xy.ravel() ]
		n[ 'moved' ] += 1; metres[ 'moved' ] += seen * 0.5
for ( fn, key ), S in drop.items():
	ch = pack( fn )[ key ]; ch[ 'l' ] = [ L for k, L in enumerate( ch[ 'l' ] ) if k not in S ]
print( dict( n ), { k: round( v / 1000, 1 ) for k, v in metres.items() }, 'km seen' )
if not os.environ.get( 'DRY' ):
	for fn, P in packs.items(): open( os.path.join( ROOT, 'public/paint', fn ), 'w' ).write( json.dumps( P, separators = ( ',', ':' ) ) )
	print( 'packs written', len( packs ) )
