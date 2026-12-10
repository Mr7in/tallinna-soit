#!/usr/bin/env python3
# Paint inside junctions only where the photo shows it (map sweep, 10 Dec 2026; Martin's pictures of the Kristiine start and
# Sõpruse pst: lines "jumala viltu" at junctions). Lane lines planned along a chain run on into the junction past where the
# real paint ends and cross it at a slant (over tram tracks, crossings, the middle of the box). Inside a junction (the map's
# junction boxes `jb` and corner hulls `jp`) a stretch of line is kept only where the 10 cm photo confirms paint on it within
# 4 m along the line (scripts/sweep/paint-photo.py writes the confirmed points, .cache/sweep/paint-on.npy); the rest is cut
# out, pieces under 2 m go. Dashes keep their rhythm (the phase moves with the cut). Outside junctions nothing changes.
#   python3 scripts/paint/paint-junction.py        count
#   FIX=1 python3 scripts/paint/paint-junction.py  rewrite public/paint
# Order: plan-paint, fix-crossings, paint-photo + photo-fix, paint-photo again, then this.
import json, os, glob, collections
import numpy as np
from shapely.geometry import Polygon, LineString
from shapely import STRtree, points as mkpoints
from scipy.spatial import cKDTree

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
polys = []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		if '"jb"' not in line and '"jp"' not in line: continue
		d = json.loads( line.split( '\t', 1 )[ 1 ] )
		for jb in d.get( 'jb', [] ):
			xy = jb[ 1 + int( jb[ 0 ] ) * 3: ] # [ axes, ( yaw, a, b ) per axis, x, z, ... ] as roads.js reads it
			if len( xy ) >= 6: polys.append( Polygon( np.array( xy ).reshape( -1, 2 ) ) )
		for J in d.get( 'jp', [] ):
			P = J[ 1: ] if len( J ) % 2 else J
			if len( P ) >= 6: polys.append( Polygon( np.array( P ).reshape( -1, 2 ) ) )
polys = [ p if p.is_valid else p.buffer( 0 ) for p in polys ]
JT = STRtree( polys )
ON = cKDTree( np.load( os.path.join( ROOT, '.cache/sweep/paint-on.npy' ) ) )
print( 'junction areas', len( polys ) )

n = collections.Counter(); cut_m = 0.0
for f in sorted( glob.glob( os.path.join( ROOT, 'public/paint/q_*.json' ) ) ):
	P = json.load( open( f ) ); changed = False
	for key, ch in P.items():
		if not isinstance( ch, dict ) or not ch.get( 'l' ): continue
		out = []
		for L in ch[ 'l' ]:
			if L[ 4 ] & ( 8 | 16 | 32 ): out.append( L ); continue # harbour paint, decks and tunnels: left as they are
			xy = np.array( L[ 5: ], float ).reshape( -1, 2 ) / 100
			s = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( xy, axis = 0 ), axis = 1 ) ) ]
			if s[ -1 ] < 1: out.append( L ); continue
			u = np.unique( np.r_[ s, np.arange( 0, s[ -1 ], 0.5 ) ] )
			q = np.stack( [ np.interp( u, s, xy[ :, 0 ] ), np.interp( u, s, xy[ :, 1 ] ) ], 1 )
			inJ = np.zeros( len( q ), bool ); inJ[ np.unique( JT.query( mkpoints( q ), predicate = 'within' )[ 0 ] ) ] = True
			if not inJ.any(): out.append( L ); continue
			conf = np.isfinite( ON.query( q, k = 1, distance_upper_bound = 0.35 )[ 0 ] )
			cs = u[ conf ]
			near = np.zeros( len( q ), bool )
			if len( cs ): j = np.searchsorted( cs, u ); near = ( np.abs( cs[ np.clip( j, 0, len( cs ) - 1 ) ] - u ) <= 4 ) | ( np.abs( cs[ np.clip( j - 1, 0, len( cs ) - 1 ) ] - u ) <= 4 )
			keep = ~inJ | near
			if keep.all(): out.append( L ); continue
			changed = True; n[ 'cut' ] += 1
			# keep runs; each becomes its own line with the dash phase carried over
			k0 = None
			for k in range( len( q ) + 1 ):
				if k < len( q ) and keep[ k ]:
					if k0 is None: k0 = k
					continue
				if k0 is not None:
					a, b = k0, k - 1
					if u[ b ] - u[ a ] >= 2:
						M = L[ :5 ]; M = list( M )
						if M[ 2 ]: M[ 3 ] = int( round( ( M[ 3 ] / 100 + u[ a ] ) * 100 ) ) % M[ 2 ]
						M += [ int( round( v * 100 ) ) for v in np.array( LineString( q[ a: b + 1 ] ).simplify( 0.01 ).coords ).ravel() ]
						out.append( M ); n[ 'piece' ] += 1
					k0 = None
			cut_m += float( ( ~keep ).sum() ) * 0.5
		ch[ 'l' ] = out
	if changed and os.environ.get( 'FIX' ): json.dump( P, open( f, 'w' ), separators = ( ',', ':' ) )
print( dict( n ), 'cut', round( cut_m / 1000, 1 ), 'km' )
