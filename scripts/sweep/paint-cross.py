#!/usr/bin/env python3
# Road paint lines that cross each other (map sweep, 10 Dec 2026; Martin: lines "jumala viltu" at junctions and on medians).
# Real lane lines never cross at a slant: two lines that meet at 10 degrees or more away from their ends are a planning fault
# (a computed lane run on through a junction, a chain read twice across a median). The photo decides which one goes: the line
# the photo confirms less (scripts/sweep/paint-photo.py scores: on / seen) is dropped when it is confirmed under 35 %;
# with both under that, both go. Lines with flag 8 (harbour paint) are left alone.
#   python3 scripts/sweep/paint-cross.py            count and list (.cache/sweep/paint-cross.json)
#   FIX=1 python3 scripts/sweep/paint-cross.py      also rewrite public/paint (git keeps the old packs)
# Run paint-photo.py first (its line indices must match the packs).
import json, os, glob, collections, math
import numpy as np
from shapely.geometry import LineString
from shapely import STRtree

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
R = json.load( open( os.path.join( ROOT, '.cache/sweep/paint-photo.json' ) ) )
score = {}
for fn, key, i, on, off, bare, blind, o, iqr in R[ 'lines' ]: score[ ( fn, key, i ) ] = ( on, on + off + bare )

def conf( k ):
	on, seen = score.get( k, ( 0, 0 ) )
	return on / seen if seen >= 16 else None # None: the photo cannot tell

packs = {}
for f in sorted( glob.glob( os.path.join( ROOT, 'public/paint/q_*.json' ) ) ): packs[ os.path.basename( f ) ] = json.load( open( f ) )

geo, ids = [], []
for fn, P in packs.items():
	for key, ch in P.items():
		if not isinstance( ch, dict ): continue
		for i, L in enumerate( ch.get( 'l', [] ) ):
			if L[ 4 ] & 8: continue
			xy = np.array( L[ 5: ], float ).reshape( -1, 2 ) / 100
			if len( xy ) < 2: continue
			geo.append( LineString( xy ) ); ids.append( ( fn, key, i ) )
T = STRtree( geo )

def dirAt( g, p ):
	d = g.project( p ); a = g.interpolate( max( 0, d - 1 ) ); b = g.interpolate( min( g.length, d + 1 ) )
	return math.atan2( b.y - a.y, b.x - a.x )

found, drop = [], set()
A, B = T.query( geo, predicate = 'crosses' )
for a, b in zip( A, B ):
	if a >= b: continue
	ga, gb = geo[ a ], geo[ b ]
	x = ga.intersection( gb )
	pts = [ x ] if x.geom_type == 'Point' else [ g for g in getattr( x, 'geoms', [] ) if g.geom_type == 'Point' ]
	for p in pts:
		# a line ending on the other within 1.5 m is a joint (T), not a crossing
		if min( ga.project( p ), ga.length - ga.project( p ), gb.project( p ), gb.length - gb.project( p ) ) < 1.5: continue
		ang = abs( ( dirAt( ga, p ) - dirAt( gb, p ) + math.pi / 2 ) % math.pi - math.pi / 2 )
		if ang < math.radians( 10 ): continue
		ca, cb = conf( ids[ a ] ), conf( ids[ b ] )
		va = -1 if ca is None else ca; vb = -1 if cb is None else cb
		# the weaker one goes when the photo does not back it; unseen counts as weakest
		lose = [ a ] if va < vb else [ b ] if vb < va else ( [ a ] if ga.length < gb.length else [ b ] )
		if max( va, vb ) < 0.35 and va >= 0 and vb >= 0: lose = [ a, b ]
		lose = [ k for k in lose if ( conf( ids[ k ] ) is None or conf( ids[ k ] ) < 0.35 ) ]
		found.append( [ round( p.x, 1 ), round( p.y, 1 ), round( math.degrees( ang ) ), ca and round( ca, 2 ), cb and round( cb, 2 ), len( lose ) ] )
		drop.update( lose )
		break

print( 'crossings', len( found ), 'lines to drop', len( drop ), 'km', round( sum( geo[ k ].length for k in drop ) / 1000, 1 ) )
json.dump( { 'cross': found }, open( os.path.join( ROOT, '.cache/sweep/paint-cross.json' ), 'w' ) )
if os.environ.get( 'FIX' ):
	by = collections.defaultdict( set )
	for k in drop: fn, key, i = ids[ k ]; by[ ( fn, key ) ].add( i )
	for ( fn, key ), S in by.items():
		ch = packs[ fn ][ key ]; ch[ 'l' ] = [ L for i, L in enumerate( ch[ 'l' ] ) if i not in S ]
	for fn in { fn for fn, _ in by }:
		json.dump( packs[ fn ], open( os.path.join( ROOT, 'public/paint', fn ), 'w' ), separators = ( ',', ':' ) )
	print( 'rewrote', len( { fn for fn, _ in by } ), 'packs' )
