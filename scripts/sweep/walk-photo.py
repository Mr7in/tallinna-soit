#!/usr/bin/env python3
# Raised pavements where cars drive: a pavement triangle (chunk `sw` / `swa`) with road paint the photo confirms inside it
# (.cache/sweep/paint-on.npy from paint-photo.py: points of planned lines that lie on real paint). Writes
# .cache/sweep/walk-photo.json: per chunk the triangles to leave out (public/walkfix.json is made from it by --write).
import json, glob, os, sys, collections
import numpy as np
from shapely.geometry import Polygon
from shapely import STRtree, points as mkpoints
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
OUT = os.path.join( ROOT, '.cache', 'sweep' )
P = np.load( os.path.join( OUT, 'paint-on.npy' ) )
print( 'confirmed paint points', len( P ) )
tris, meta = [], []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		key, js = line.split( '\t', 1 )
		if '"sw"' not in js and '"swa"' not in js: continue
		d = json.loads( js )
		for nm in ( 'sw', 'swa' ):
			S = d.get( nm )
			if not S: continue
			V, I = S[ 'v' ], S[ 'i' ]
			for t in range( 0, len( I ) - 2, 3 ):
				a, b, c = I[ t ], I[ t + 1 ], I[ t + 2 ]
				tris.append( Polygon( [ ( V[ 2 * a ], V[ 2 * a + 1 ] ), ( V[ 2 * b ], V[ 2 * b + 1 ] ), ( V[ 2 * c ], V[ 2 * c + 1 ] ) ] ) )
				meta.append( ( key, nm, t // 3 ) )
T = STRtree( tris )
pi, ti = T.query( mkpoints( P ), predicate = 'within' )
cnt = collections.Counter( ti.tolist() )
bad = { t: c for t, c in cnt.items() if c >= 3 } # three confirmed paint samples (1.5 m of line) inside the slab
out = collections.defaultdict( lambda: collections.defaultdict( list ) )
for t in bad: key, nm, k = meta[ t ]; out[ key ][ nm ].append( k )
area = sum( tris[ t ].area for t in bad )
print( 'pavement triangles with paint in them', len( bad ), 'of', len( tris ), round( area ), 'm2 in', len( out ), 'chunks' )
cl = collections.Counter( ( round( tris[ t ].centroid.x / 50 ), round( tris[ t ].centroid.y / 50 ) ) for t in bad )
json.dump( { 'chunks': out, 'places': [ [ k[ 0 ] * 50, k[ 1 ] * 50, v ] for k, v in cl.most_common() ] }, open( os.path.join( OUT, 'walk-photo.json' ), 'w' ) )
