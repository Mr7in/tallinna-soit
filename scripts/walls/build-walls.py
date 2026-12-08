# The ground beside the walls find-walls.py found. The game's terrain is smoothed over about 15 m, so at a wall of 8 m the
# ground is 4 m too high at the foot and 4 m too low on top, 20 m to both sides. This works out, per 1 m cell near a wall,
# the correction that puts the real ground back on each side:
#   B = the lidar terrain smoothed like the game's own, but never across a wall (diffusion with the links cut where a wall
#       segment passes between two cell centres; the cells of the lidar's own slanted wall face, within 2 m, are not used)
#   C = ( B - the game's smoothed terrain ) x a window (1 within 22 m of a wall, 0 from 32 m; 0 at places built already)
# and writes it with the wall segments into public/walls: index.json ( packs, bare: chunks with walls the map has no street
# chunk for ) + w_<Ekm>_<Nkm>.json, per 250 m street chunk
#   s: [ ax, az, bx, bz, flags, ... ]  wall segments that reach within 9 m of the chunk (high ground to the left, see find-walls.py;
#      flags 1 = limestone, else concrete; 2 = a natural face (cliff, quarry): no parapet)
#   m: [ x, z, to x, to z, ... ] points of the map's car roads that lie on or over a wall line and where they belong
#   c: rows of the correction raster [ j, i0, v, dv, dv, ... ] (row j from the south, first cell i0, centimetres, each cell
#      as the difference from the one before); cells not listed are 0; j and i run from - 1 to 250: one cell of the neighbours
# src/roads.js adds C to the terrain under everything in the chunk (streets, ground, surfaces), cuts the ground mesh away
# beside the wall, lays a fine ground there and stands the wall face between the two levels.
#
#   python3 scripts/walls/build-walls.py <dtm folder> <walls.json> [debug folder] [E0 N0 E1 N1 in km]
# About 12 min for the whole map on two cores. Run again after find-walls.py and after every new map version.
import sys, os, json, math, numpy as np
from scipy import ndimage as ndi
from PIL import Image, ImageDraw
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname( os.path.abspath( __file__ ) ); ROOT = os.path.join( HERE, '..', '..' )
sys.path.insert( 0, HERE )
import terr
D = sys.argv[ 1 ]; WALLS = json.load( open( sys.argv[ 2 ] ) ); DBG = sys.argv[ 3 ] if len( sys.argv ) > 3 and sys.argv[ 3 ] != '-' else None
OUT = os.path.join( ROOT, 'public', 'walls' )
OE, ON = terr.OE, terr.ON; MAN = terr.MAN; gE, gN, CH = MAN[ 'gridE' ], MAN[ 'gridN' ], MAN[ 'chunk' ]
MG = 72; ITER = 125; ALPHA = 0.2 # variance 2 * ALPHA * ITER = 50 m2, as the game's own smoothing
R1, R2 = 22, 32

# ---- join the loose ends: a wall cut at a tile edge or at a junction of the skeleton must not leave a gap the ground leaks through ----
def join( W ):
	G = {}
	for wi, w in enumerate( W ):
		for k in range( len( w[ 'p' ] ) - 1 ):
			a, b = w[ 'p' ][ k ], w[ 'p' ][ k + 1 ]
			for i in range( int( min( a[ 0 ], b[ 0 ] ) // 8 ) - 1, int( max( a[ 0 ], b[ 0 ] ) // 8 ) + 2 ):
				for j in range( int( min( a[ 1 ], b[ 1 ] ) // 8 ) - 1, int( max( a[ 1 ], b[ 1 ] ) // 8 ) + 2 ): G.setdefault( ( i, j ), [] ).append( ( wi, a, b ) )
	n = 0
	for wi, w in enumerate( W ):
		for end in ( 0, - 1 ):
			p = w[ 'p' ][ end ]; best = None
			for wj, a, b in G.get( ( int( p[ 0 ] // 8 ), int( p[ 1 ] // 8 ) ), [] ):
				if wj == wi: continue
				dx = b[ 0 ] - a[ 0 ]; dz = b[ 1 ] - a[ 1 ]; t = max( 0, min( 1, ( ( p[ 0 ] - a[ 0 ] ) * dx + ( p[ 1 ] - a[ 1 ] ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
				q = ( a[ 0 ] + dx * t, a[ 1 ] + dz * t ); d = math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] )
				if d < 2.6 and ( best is None or d < best[ 0 ] ): best = ( d, q )
			if best and best[ 0 ] > 0.03:
				q = ( round( best[ 1 ][ 0 ], 2 ), round( best[ 1 ][ 1 ], 2 ) )
				if end == 0: w[ 'p' ].insert( 0, q )
				else: w[ 'p' ].append( q )
				n += 1
	return n

# ---- walls and car roads ----
# A wall never stands across a carriageway. Where a car road of the map crosses a wall line twice within 20 m (or once near
# its end) the road runs along the wall and the map's centre line strays over it by a metre: those road points are moved
# back to their own side, 1.8 m off the wall (the game moves them the same way, `m` in the packs). Where a road really
# passes through, the wall is taken away 10 m beyond the carriageway to both sides, so the bank there stays as gentle as it was.
CLEAR = 1.8
def roads( W ):
	sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
	import citydata
	for w in W: w[ 'p' ] = [ ( q[ 0 ], q[ 1 ] ) for q in w[ 'p' ] ]
	ways = { u: w for u, w in citydata.ways( terr.CITY ).items() if w[ 'kind' ] <= 3 and w[ 'type' ] == 0 and len( w[ 'pts' ] ) > 1 }
	G = {}
	for wi, w in enumerate( W ):
		for k in range( len( w[ 'p' ] ) - 1 ):
			a, b = w[ 'p' ][ k ], w[ 'p' ][ k + 1 ]
			for i in range( int( min( a[ 0 ], b[ 0 ] ) // 16 ), int( max( a[ 0 ], b[ 0 ] ) // 16 ) + 1 ):
				for j in range( int( min( a[ 1 ], b[ 1 ] ) // 16 ), int( max( a[ 1 ], b[ 1 ] ) // 16 ) + 1 ): G.setdefault( ( i, j ), [] ).append( ( wi, a, b ) )
	def near( x, z, r ):
		out = []
		for i in range( int( ( x - r ) // 16 ), int( ( x + r ) // 16 ) + 1 ):
			for j in range( int( ( z - r ) // 16 ), int( ( z + r ) // 16 ) + 1 ): out += G.get( ( i, j ), [] )
		return out
	cuts = []; moves = {}; nx = 0
	for u, w in ways.items():
		P = w[ 'pts' ]; hw = w[ 'width' ] / 2; X = [] # crossings: ( metres along, wall, way segment index )
		for k in range( len( P ) - 1 ):
			p, q = P[ k ], P[ k + 1 ]; seen = set()
			for wi, a, b in near( ( p[ 0 ] + q[ 0 ] ) / 2, ( p[ 1 ] + q[ 1 ] ) / 2, math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ) / 2 + 1 ):
				if ( wi, a, b ) in seen: continue
				seen.add( ( wi, a, b ) )
				d1 = ( b[ 0 ] - a[ 0 ] ) * ( p[ 1 ] - a[ 1 ] ) - ( b[ 1 ] - a[ 1 ] ) * ( p[ 0 ] - a[ 0 ] ); d2 = ( b[ 0 ] - a[ 0 ] ) * ( q[ 1 ] - a[ 1 ] ) - ( b[ 1 ] - a[ 1 ] ) * ( q[ 0 ] - a[ 0 ] )
				if d1 * d2 >= 0: continue
				d3 = ( q[ 0 ] - p[ 0 ] ) * ( a[ 1 ] - p[ 1 ] ) - ( q[ 1 ] - p[ 1 ] ) * ( a[ 0 ] - p[ 0 ] ); d4 = ( q[ 0 ] - p[ 0 ] ) * ( b[ 1 ] - p[ 1 ] ) - ( q[ 1 ] - p[ 1 ] ) * ( b[ 0 ] - p[ 0 ] )
				if d3 * d4 > 0: continue
				t = d1 / ( d1 - d2 ); X.append( ( p[ 2 ] + ( q[ 2 ] - p[ 2 ] ) * t, wi, k, ( p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * t, p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * t ) ) )
		wrong = set()
		if X:
			X.sort(); nx += len( X ); L = P[ - 1 ][ 2 ]; by = {}
			for x in X: by.setdefault( x[ 1 ], [] ).append( x )
			for wi, xs in by.items():
				k = 0
				while k < len( xs ):
					if k + 1 < len( xs ) and xs[ k + 1 ][ 0 ] - xs[ k ][ 0 ] < 20: # out over the wall and back
						for i in range( xs[ k ][ 2 ] + 1, xs[ k + 1 ][ 2 ] + 1 ): wrong.add( i )
						k += 2
					elif xs[ k ][ 0 ] - P[ 0 ][ 2 ] < 20 and len( xs ) - k == len( xs ): # the way's first metres lie beyond the wall
						for i in range( 0, xs[ k ][ 2 ] + 1 ): wrong.add( i )
						k += 1
					elif L - xs[ k ][ 0 ] < 20 and k == len( xs ) - 1: # or its last
						for i in range( xs[ k ][ 2 ] + 1, len( P ) ): wrong.add( i )
						k += 1
					else: cuts.append( ( xs[ k ][ 3 ][ 0 ], xs[ k ][ 3 ][ 1 ], hw + 10 ) ); k += 1
		# every point too near a wall (or beyond it) moves to CLEAR on the road's own side
		for i, p in enumerate( P ):
			best = None
			for wi, a, b in near( p[ 0 ], p[ 1 ], 6 if i in wrong else CLEAR ):
				dx = b[ 0 ] - a[ 0 ]; dz = b[ 1 ] - a[ 1 ]; t = max( 0, min( 1, ( ( p[ 0 ] - a[ 0 ] ) * dx + ( p[ 1 ] - a[ 1 ] ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
				qx = a[ 0 ] + dx * t; qz = a[ 1 ] + dz * t; d = math.hypot( qx - p[ 0 ], qz - p[ 1 ] )
				if best is None or d < best[ 0 ]: best = ( d, qx, qz, dx, dz )
			if best is None or ( i not in wrong and best[ 0 ] >= CLEAR ): continue
			d, qx, qz, dx, dz = best; l = math.hypot( dx, dz ) or 1; hx, hz = dz / l, - dx / l # the high side's normal
			side = 1 if ( p[ 0 ] - qx ) * hx + ( p[ 1 ] - qz ) * hz > 0 else - 1
			if i in wrong: side = - side
			moves[ ( round( p[ 0 ], 2 ), round( p[ 1 ], 2 ) ) ] = ( round( qx + hx * side * CLEAR, 2 ), round( qz + hz * side * CLEAR, 2 ) )
	# take the walls away where a road passes through
	out = []
	CG = {}
	for c in cuts: CG.setdefault( ( int( c[ 0 ] // 64 ), int( c[ 1 ] // 64 ) ), [] ).append( c )
	def cut_at( x, z ):
		for i in range( int( x // 64 ) - 1, int( x // 64 ) + 2 ):
			for j in range( int( z // 64 ) - 1, int( z // 64 ) + 2 ):
				for c in CG.get( ( i, j ), [] ):
					if math.hypot( x - c[ 0 ], z - c[ 1 ] ) < c[ 2 ]: return True
		return False
	for w in W:
		# (resampled at 1 m so a long straight segment is cut where the road is, not as a whole)
		Q = []
		for a, b in zip( w[ 'p' ], w[ 'p' ][ 1: ] ):
			l = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); n = max( 1, int( math.ceil( l ) ) )
			for k in range( n ): Q.append( ( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k / n, k == 0 ) )
		Q.append( ( w[ 'p' ][ - 1 ][ 0 ], w[ 'p' ][ - 1 ][ 1 ], True ) )
		bad = [ cut_at( q[ 0 ], q[ 1 ] ) for q in Q ]
		if not any( bad ): out.append( w ); continue
		k = 0
		while k < len( Q ):
			if bad[ k ]: k += 1; continue
			e = k
			while e < len( Q ) and not bad[ e ]: e += 1
			run = Q[ k: e ]; pts = [ ( round( q[ 0 ], 2 ), round( q[ 1 ], 2 ) ) for i, q in enumerate( run ) if q[ 2 ] or i == 0 or i == len( run ) - 1 ]
			if len( pts ) > 1 and sum( math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) for a, b in zip( pts, pts[ 1: ] ) ) >= 5: out.append( dict( w, p = pts ) )
			k = e
	print( nx, 'road crossings:', len( cuts ), 'walls opened for a road,', len( moves ), 'road points moved off a wall' )
	return out, moves

def segs( W ):
	# (no corner on a whole metre: the game cuts its 1 m ground cells along the wall, and a wall lying on a cell edge has no side)
	nd = lambda v: round( v + 0.03, 2 ) if abs( v - round( v ) ) < 0.025 else round( v, 2 )
	S = []
	for w in W:
		P = [ ( nd( x ), nd( z ) ) for x, z in w[ 'p' ] ]
		fl = ( 1 if ( w.get( 'st' ) or w.get( 'wild' ) or w[ 'h' ] >= 3.5 ) else 0 ) | ( 2 if w.get( 'wild' ) else 0 ) # tall faces in Tallinn are limestone (bastions, the klint, quarries)
		for a, b in zip( P, P[ 1: ] ):
			if math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) > 0.04: S.append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], fl ) )
	return S

def tile( args ):
	ek, nk, S = args
	E0, N0, E1, N1 = ek * 1000 - MG, nk * 1000 - MG, ek * 1000 + 1000 + MG, nk * 1000 + 1000 + MG
	W, H = E1 - E0, N1 - N0
	T = terr.dtm( D, E0, N0, E1, N1 ); G = terr.smooth( E0, N0, E1, N1 )
	if not np.isfinite( T ).any(): return {}
	T = np.where( np.isfinite( T ), T, np.where( np.isfinite( G ), G, 0 ) ); G = np.where( np.isfinite( G ), G, T )
	bx = np.zeros( ( H, W ), bool ); by = np.zeros( ( H, W ), bool ) # the link from a cell to its east / south neighbour is cut
	line = Image.new( 'L', ( W, H ), 0 ); dl = ImageDraw.Draw( line )
	uo = OE - E0; vo = - ( ON - N1 ) # world -> ( u, v ) = ( col, row ) in cells
	for ax, az, bx_, bz, fl in S:
		u1, v1, u2, v2 = ax + uo, az + vo, bx_ + uo, bz + vo
		dl.line( [ ( u1 - 0.5, v1 - 0.5 ), ( u2 - 0.5, v2 - 0.5 ) ], fill = 255 )
		if v1 != v2:
			lo, hi = min( v1, v2 ), max( v1, v2 )
			for r in range( max( 0, math.ceil( lo - 0.5 ) ), min( H, math.ceil( hi - 0.5 ) ) ):
				c = math.floor( u1 + ( r + 0.5 - v1 ) / ( v2 - v1 ) * ( u2 - u1 ) - 0.5 )
				if 0 <= c < W - 1: bx[ r, c ] = True
		if u1 != u2:
			lo, hi = min( u1, u2 ), max( u1, u2 )
			for c in range( max( 0, math.ceil( lo - 0.5 ) ), min( W, math.ceil( hi - 0.5 ) ) ):
				r = math.floor( v1 + ( c + 0.5 - u1 ) / ( u2 - u1 ) * ( v2 - v1 ) - 0.5 )
				if 0 <= r < H - 1: by[ r, c ] = True
	line = np.array( line ) > 0
	dw = ndi.distance_transform_edt( ~ line ).astype( np.float32 )
	if dw.min() > R2: return {}
	K = ( dw > 2.0 ).astype( np.float32 ); X = T * K
	ex = ~ bx[ :, : - 1 ]; ey = ~ by[ : - 1, : ]
	for it in range( ITER ):
		for A in ( X, K ):
			d = ( A[ :, 1: ] - A[ :, : - 1 ] ) * ex * ALPHA; A[ :, : - 1 ] += d; A[ :, 1: ] -= d
			d = ( A[ 1:, : ] - A[ : - 1, : ] ) * ey * ALPHA; A[ : - 1, : ] += d; A[ 1:, : ] -= d
	B = np.where( K > 1e-3, X / np.maximum( K, 1e-6 ), T )
	built = terr.masks( E0, N0, E1, N1, keep = True ) # bridges, tunnels, the map's own walls, the ports' quays, the song stage: built on the terrain as it is
	db = ndi.distance_transform_edt( ~ built ).astype( np.float32 )
	t = np.clip( ( R2 - dw ) / ( R2 - R1 ), 0, 1 ); t = t * t * ( 3 - 2 * t )
	tb = np.clip( ( db - 2 ) / 12, 0, 1 ); tb = tb * tb * ( 3 - 2 * tb )
	# What the game's own smoothing makes of the same lidar ground: 5 m nodes (block means), [ 1 4 6 4 1 ] twice each way as
	# prepare-city.mjs does it, read between the nodes as the game reads its terrain. B minus that is the walls' share alone:
	# where the lidar and the map's 5 m model disagree (a quarry dug deeper since, a filled site) nothing is "corrected".
	U = ndi.uniform_filter( T, 5, mode = 'nearest' )
	e5 = np.arange( - ( - E0 // 5 ) * 5, E1, 5 ); n5 = np.arange( - ( - N0 // 5 ) * 5, N1, 5 ) # node coordinates inside the box
	ci = np.clip( e5 - E0, 1, W - 1 ); ri = np.clip( N1 - n5, 1, H - 1 ) # a node lies on the corner of four cells
	T5 = ( U[ np.ix_( ri - 1, ci - 1 ) ] + U[ np.ix_( ri - 1, ci ) ] + U[ np.ix_( ri, ci - 1 ) ] + U[ np.ix_( ri, ci ) ] ) / 4
	k5 = np.array( [ 1, 4, 6, 4, 1 ], np.float32 ) / 16
	for it in range( 2 ): T5 = ndi.convolve1d( ndi.convolve1d( T5, k5, axis = 1, mode = 'nearest' ), k5, axis = 0, mode = 'nearest' )
	gx = np.clip( ( np.arange( E0, E1 ) + 0.5 - e5[ 0 ] ) / 5, 0, len( e5 ) - 1 ); gy = np.clip( ( N1 - np.arange( H ) - 0.5 - n5[ 0 ] ) / 5, 0, len( n5 ) - 1 ) # T5's rows run south to north
	A = ndi.map_coordinates( T5, np.meshgrid( gy, gx, indexing = 'ij' ), order = 1, mode = 'nearest' )
	if os.environ.get( 'STAT' ): d = ( A - G )[ MG: - MG, MG: - MG ]; print( ek, nk, 'replica minus the game terrain: median %.2f, 5..95 %% %.2f %.2f, worst %.2f' % ( np.median( d ), *np.percentile( d, [ 5, 95 ] ), np.abs( d ).max() ), flush = True )
	C = ( B - A ) * t * tb
	Ci = np.round( C * 100 ).astype( np.int32 ); Ci[ np.abs( Ci ) < 2 ] = 0
	if DBG:
		Tn = G + Ci / 100; gy, gx = np.gradient( Tn ); hs = np.clip( 0.5 + ( gx - gy ) * 0.35, 0, 1 ); im = np.dstack( [ hs * 255 ] * 3 ).astype( np.uint8 ); im[ line ] = [ 255, 0, 0 ]
		Image.fromarray( im[ MG: - MG, MG: - MG ] ).save( '%s/b_%d_%d.png' % ( DBG, ek, nk ) )
	out = {}
	for cy in range( ( nk * 1000 - gN ) // CH, ( nk * 1000 + 1000 - gN ) // CH ):
		for cx in range( ( ek * 1000 - gE ) // CH, ( ek * 1000 + 1000 - gE ) // CH ):
			e0 = gE + cx * CH; n0 = gN + cy * CH
			sub = Ci[ N1 - n0 - CH - 1: N1 - n0 + 1, e0 - E0 - 1: e0 - E0 + CH + 1 ][ ::- 1 ] # row 0 south; one cell of the neighbours all round (index - 1), so two chunks read the same height on their shared edge
			x0, z1 = e0 - OE, ON - n0; x1, z0 = x0 + CH, z1 - CH
			ss = []
			for ax, az, bx_, bz, fl in S:
				if max( ax, bx_ ) < x0 - 9 or min( ax, bx_ ) > x1 + 9 or max( az, bz ) < z0 - 9 or min( az, bz ) > z1 + 9: continue
				ss += [ ax, az, bx_, bz, fl ]
			rows = []
			for j in np.nonzero( sub.any( axis = 1 ) )[ 0 ]:
				nz = np.nonzero( sub[ j ] )[ 0 ]; i0, i1 = int( nz[ 0 ] ), int( nz[ - 1 ] ) + 1; v = sub[ j, i0: i1 ]
				rows.append( [ int( j ) - 1, i0 - 1, int( v[ 0 ] ) ] + np.diff( v ).tolist() )
			if ss or rows: out[ '%d_%d' % ( e0, n0 ) ] = { 's': ss, 'c': rows }
	return out

def bare( packs ):
	"""chunks with walls that the map has no street chunk for ("cx_cy"): the game loads street chunks from the map's list only"""
	import glob
	have = set()
	for f in glob.glob( terr.CITY + '/pk_o_*.txt' ):
		for line in open( f, encoding = 'utf8' ):
			if '\t' in line: have.add( line.split( '\t', 1 )[ 0 ] )
	out = []
	for p in packs:
		for k in json.load( open( '%s/%s.json' % ( OUT, p ) ) ):
			e, n = map( int, k.split( '_' ) ); key = '%d_%d' % ( ( e - gE ) // CH, ( n - gN ) // CH )
			if key not in have: out.append( key )
	return sorted( out )

if __name__ == '__main__':
	if DBG: os.makedirs( DBG, exist_ok = True )
	print( 'joined', join( WALLS ), 'ends' )
	WALLS, MOVES = roads( WALLS ); S = segs( WALLS )
	MV = {} # per chunk: the road points to move, for every chunk within 30 m
	for ( x, z ), ( mx, mz ) in MOVES.items():
		for cx in range( int( ( x - 30 + OE - gE ) // CH ), int( ( x + 30 + OE - gE ) // CH ) + 1 ):
			for cy in range( int( ( ON - z - 30 - gN ) // CH ), int( ( ON - z + 30 - gN ) // CH ) + 1 ): MV.setdefault( '%d_%d' % ( gE + cx * CH, gN + cy * CH ), [] ).extend( [ x, z, mx, mz ] )
	print( len( S ), 'segments, %.1f km' % ( sum( math.hypot( s[ 0 ] - s[ 2 ], s[ 1 ] - s[ 3 ] ) for s in S ) / 1000 ) )
	box = list( map( int, sys.argv[ 4:8 ] ) ) if len( sys.argv ) > 7 else None
	T = {}
	for s in S:
		for ek in range( int( ( min( s[ 0 ], s[ 2 ] ) + OE - R2 - 9 ) // 1000 ), int( ( max( s[ 0 ], s[ 2 ] ) + OE + R2 + 9 ) // 1000 ) + 1 ):
			for nk in range( int( ( ON - max( s[ 1 ], s[ 3 ] ) - R2 - 9 ) // 1000 ), int( ( ON - min( s[ 1 ], s[ 3 ] ) + R2 + 9 ) // 1000 ) + 1 ): T.setdefault( ( ek, nk ), None )
	todo = []
	for ek, nk in sorted( T ):
		if box and not ( box[ 0 ] <= ek < box[ 2 ] and box[ 1 ] <= nk < box[ 3 ] ): continue
		x0, x1, z0, z1 = ek * 1000 - OE - MG, ek * 1000 + 1000 - OE + MG, ON - nk * 1000 - 1000 - MG, ON - nk * 1000 + MG
		todo.append( ( ek, nk, [ s for s in S if max( s[ 0 ], s[ 2 ] ) > x0 and min( s[ 0 ], s[ 2 ] ) < x1 and max( s[ 1 ], s[ 3 ] ) > z0 and min( s[ 1 ], s[ 3 ] ) < z1 ] ) )
	print( len( todo ), 'tiles', flush = True )
	os.makedirs( OUT, exist_ok = True ); packs = []; nb = 0; nc = 0
	if not box:
		for f in os.listdir( OUT ):
			if f.startswith( 'w_' ): os.truncate( os.path.join( OUT, f ), 0 ) # (stale packs are emptied here and dropped from the index; delete them by hand)
	with ProcessPoolExecutor( int( os.environ.get( 'J', 2 ) ) ) as ex:
		for k, ( ( ek, nk, _ ), r ) in enumerate( zip( todo, ex.map( tile, todo ) ) ):
			for key, m in MV.items(): # (a chunk with moved road points always has a wall within 30 m, so it lies in a tile that is built)
				e, n = map( int, key.split( '_' ) )
				if e // 1000 == ek and n // 1000 == nk: r.setdefault( key, { 's': [], 'c': [] } )[ 'm' ] = m
			if r:
				f = '%s/w_%d_%d.json' % ( OUT, ek, nk ); json.dump( r, open( f, 'w' ), separators = ( ',', ':' ) ); packs.append( 'w_%d_%d' % ( ek, nk ) ); nb += os.path.getsize( f ); nc += len( r )
			if k % 20 == 19: print( k + 1, 'tiles', nb >> 10, 'kB', flush = True )
	if not box:
		for f in os.listdir( OUT ):
			if f.startswith( 'w_' ) and os.path.getsize( os.path.join( OUT, f ) ) == 0: os.remove( os.path.join( OUT, f ) )
		json.dump( { 'packs': sorted( packs ), 'bare': bare( packs ) }, open( OUT + '/index.json', 'w' ), separators = ( ',', ':' ) )
	else:
		I = set( json.load( open( OUT + '/index.json' ) )[ 'packs' ] ) if os.path.exists( OUT + '/index.json' ) else set()
		json.dump( { 'packs': sorted( I | set( packs ) ), 'bare': bare( sorted( I | set( packs ) ) ) }, open( OUT + '/index.json', 'w' ), separators = ( ',', ':' ) )
	print( len( packs ), 'packs,', nc, 'chunks,', nb >> 10, 'kB' )
