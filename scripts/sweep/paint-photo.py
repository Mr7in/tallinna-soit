#!/usr/bin/env python3
# Map sweep, stage 2: the road paint held against the 10 cm orthophoto (Maa- ja Ruumiamet, 2023).
# Every planned line (public/paint) is sampled every 0.5 m; across it a 1.6 m profile of the photo is read. A sample:
#   on    the photo has paint within 0.15 m of the line
#   off   the photo has paint across the line but 0.25..0.8 m beside it (the line lies beside the real one: crooked)
#   bare  the photo shows clear grey asphalt there and no paint (a line drawn where Tallinn has none)
#   blind cars, shadow, trees: the photo cannot tell
# Per line the runs of "off" and "bare" make the finds. Writes .cache/sweep/paint-photo.json.
#   OF=<folder of sheets NNNEEE.tif> python3 scripts/sweep/paint-photo.py [x0,z0,x1,z1]
import json, glob, os, sys, math, collections
import numpy as np
import rasterio

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
OF = os.environ.get( 'OF', '/home/claude/ortho' )
OUT = os.path.join( ROOT, '.cache', 'sweep' ); os.makedirs( OUT, exist_ok = True )
BOX = [ float( v ) for v in sys.argv[ 1 ].split( ',' ) ] if len( sys.argv ) > 1 else None

STEP, HALF, PX = 0.5, 8, 0.1 # sample every 0.5 m, profile +- 0.8 m in 0.1 m pixels
lines = []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/paint/q_*.json' ) ) ):
	for key, ch in json.load( open( f ) ).items():
		for li0, L in enumerate( ch.get( 'l', [] ) ):
			xy = np.array( L[ 5: ], dtype = float ).reshape( -1, 2 ) / 100
			if len( xy ) < 2: continue
			if BOX and not ( BOX[ 0 ] <= xy[ 0, 0 ] <= BOX[ 2 ] and BOX[ 1 ] <= xy[ 0, 1 ] <= BOX[ 3 ] ): continue
			if L[ 4 ] & ( 8 | 16 | 32 ): continue # harbour marks, lines on a deck or in a tunnel (the photo cannot see them true)
			lines.append( ( L, xy, os.path.basename( f ), key, li0 ) )
print( 'lines', len( lines ) )

# samples: line index, position along, point, unit normal
S_l, S_s, S_p, S_n = [], [], [], []
for li, ( L, xy, *_ ) in enumerate( lines ):
	seg = np.hypot( *np.diff( xy, axis = 0 ).T ); s = np.concatenate( [ [ 0 ], np.cumsum( seg ) ] )
	if s[ -1 ] < 1: continue
	u = np.arange( 0.25, s[ -1 ], STEP )
	on, per, ph = L[ 1 ] / 100, L[ 2 ] / 100, L[ 3 ] / 100
	if per > 0: u = u[ ( ( u + ph ) % per ) < on - 0.2 ] # only inside the dashes (0.1 m kept clear at both ends)
	if not len( u ): continue
	x = np.interp( u, s, xy[ :, 0 ] ); z = np.interp( u, s, xy[ :, 1 ] )
	k = np.clip( np.searchsorted( s, u ) - 1, 0, len( xy ) - 2 )
	d = xy[ k + 1 ] - xy[ k ]; d /= ( np.hypot( *d.T )[ :, None ] + 1e-9 )
	S_l.append( np.full( len( u ), li ) ); S_s.append( u ); S_p.append( np.stack( [ x, z ], 1 ) ); S_n.append( np.stack( [ - d[ :, 1 ], d[ :, 0 ] ], 1 ) )
Sl = np.concatenate( S_l ); Ss = np.concatenate( S_s ); Sp = np.concatenate( S_p ); Sn = np.concatenate( S_n )
print( 'samples', len( Sl ) )
SH = [ float( v ) for v in os.environ.get( 'SHIFT', '0,0' ).split( ',' ) ]
E = Sp[ :, 0 ] + 542000 + SH[ 0 ]; N = 6589000 - Sp[ :, 1 ] + SH[ 1 ]
sheet = ( ( N // 1000 ).astype( int ) - 6000 ) * 1000 + ( E // 1000 ).astype( int )
state = np.full( len( Sl ), 3, np.int8 ) # 0 on, 1 off, 2 bare, 3 blind / no sheet
offv = np.zeros( len( Sl ), np.float32 )
offs = np.arange( - HALF, HALF + 1 ) * PX
for sh in np.unique( sheet ):
	f = os.path.join( OF, f'{sh}.tif' )
	if not os.path.exists( f ): continue
	idx = np.nonzero( sheet == sh )[ 0 ]
	with rasterio.open( f ) as r: A = r.read( [ 1, 2, 3 ] )
	e0 = ( sh % 1000 ) * 1000; n1 = ( sh // 1000 + 6000 ) * 1000 + 1000
	# profile pixels: point + offset * normal (game z points south, so north = - z)
	px = ( E[ idx, None ] - e0 + offs[ None, : ] * Sn[ idx, 0, None ] ) / PX
	py = ( n1 - N[ idx, None ] + offs[ None, : ] * Sn[ idx, 1, None ] ) / PX
	c = np.clip( px.round().astype( int ), 0, A.shape[ 2 ] - 1 ); rw = np.clip( py.round().astype( int ), 0, A.shape[ 1 ] - 1 )
	R, G, B = ( A[ ch ][ rw, c ].astype( np.int16 ) for ch in range( 3 ) )
	Lm = ( R + G + B ) / 3; sat = np.maximum( np.maximum( R, G ), B ) - np.minimum( np.minimum( R, G ), B )
	med = np.median( Lm, axis = 1, keepdims = True )
	paint = ( Lm > med + 35 ) & ( Lm > 120 ) & ( sat < 60 )
	cont = np.where( paint, Lm - med, 0 )
	best = cont.argmax( 1 ); has = cont.max( 1 ) > 0
	o = offs[ best ]
	near = paint[ :, HALF - 1: HALF + 2 ].any( 1 ) | paint[ :, HALF - 2: HALF + 3 ].sum( 1 ) >= 2
	clear = ( sat.mean( 1 ) < 25 ) & ( med[ :, 0 ] > 75 ) & ( med[ :, 0 ] < 160 ) & ( Lm.std( 1 ) < 14 )
	st = np.full( len( idx ), 3, np.int8 )
	st[ clear & ~ has ] = 2
	st[ has & ~ near & ( np.abs( o ) >= 0.25 ) ] = 1
	st[ near ] = 0
	state[ idx ] = st; offv[ idx ] = o
	del A
	print( 'sheet', sh, len( idx ), np.bincount( st, minlength = 4 ) )

# per line: runs of off / bare samples
finds = []
per_line = collections.defaultdict( list )
for i in range( len( Sl ) ): per_line[ Sl[ i ] ].append( i )
stats = collections.Counter()
LS = []
for li, ids in per_line.items():
	ids = np.array( ids ); st = state[ ids ]
	n_on, n_off, n_bare = ( st == 0 ).sum(), ( st == 1 ).sum(), ( st == 2 ).sum()
	_, _, fn, key, li0 = lines[ li ]
	LS.append( [ fn, key, li0, int( n_on ), int( n_off ), int( n_bare ), int( ( st == 3 ).sum() ), float( np.median( offv[ ids[ st == 1 ] ] ) ) if n_off else 0, float( np.subtract( *np.percentile( offv[ ids[ st == 1 ] ], [ 75, 25 ] ) ) ) if n_off > 3 else 9 ] )
	stats[ 'on' ] += int( n_on ); stats[ 'off' ] += int( n_off ); stats[ 'bare' ] += int( n_bare ); stats[ 'blind' ] += int( ( st == 3 ).sum() )
	for want, name, minrun in ( ( 1, 'paint-beside', 8 ), ( 2, 'paint-bare', 16 ) ):
		run = []
		for q in list( range( len( ids ) ) ) + [ None ]:
			if q is not None and ( st[ q ] == want or ( st[ q ] == 3 and run ) ):
				run.append( q ); continue
			r = [ k for k in run if st[ k ] == want ]
			if len( r ) >= minrun:
				p = Sp[ ids[ r ] ]
				val = float( np.median( np.abs( offv[ ids[ r ] ] ) ) ) if want == 1 else len( r ) * STEP
				finds.append( { 'type': name, 'x': round( float( p[ :, 0 ].mean() ), 1 ), 'z': round( float( p[ :, 1 ].mean() ), 1 ),
					'len': round( len( r ) * STEP, 1 ), 'worst': round( val, 2 ), 'line': int( li ), 'w': lines[ li ][ 0 ][ 0 ] } )
			run = []
tot = sum( stats.values() )
print( 'samples', dict( stats ), 'share on of seen', round( stats[ 'on' ] / max( 1, stats[ 'on' ] + stats[ 'off' ] + stats[ 'bare' ] ), 3 ) )
print( collections.Counter( f[ 'type' ] for f in finds ) )
finds.sort( key = lambda f: - f[ 'len' ] )
try:
	from pyproj import Transformer
	tr = Transformer.from_crs( 3301, 4326, always_xy = True )
	for c in finds: lon, lat = tr.transform( c[ 'x' ] + 542000, 6589000 - c[ 'z' ] ); c[ 'lat' ] = round( lat, 6 ); c[ 'lon' ] = round( lon, 6 )
except Exception: pass
np.save( os.path.join( OUT, 'paint-on.npy' ), Sp[ state == 0 ].astype( np.float32 ) )
json.dump( { 'stats': dict( stats ), 'finds': finds, 'lines': LS }, open( os.path.join( OUT, 'paint-photo.json' ), 'w' ) )
