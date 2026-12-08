# Finds every place where the real ground has a vertical step (a retaining wall, a bastion, a quarry face, a cliff) that the
# game's terrain shows as a gentle bank. The game's ground is the 5 m terrain model smoothed over about 15 m, so a wall of
# a few metres becomes a slope 30 m wide (Martin, 8 Dec 2026: the car park under the Ingeri bastion on Komandandi tee).
# The 1 m lidar terrain (fetch-dtm.py) shows such a step as a line of cells steeper than 45 degrees, 1..3 cells wide.
#
#   OSM=<all.pkl of scripts/drift/osm-all.py> python3 scripts/walls/find-walls.py <dtm folder> <out walls.json> [debug folder] [E0 N0 E1 N1 in km]
#
# A wall: the steep line's skeleton, each point moved to the middle of the steep zone across it, kept where the rise is
# 1.5 m or more within 3.5 m. Dropped: on a carriageway, at bridges, tunnels and the map's own retaining walls (they are
# built already), in water and at the sea, in the ports' flat quays, at places built by hand (shopping centres, the song
# stage, Vabaduse väljak's terrace). Output: polylines in game metres, the high ground to the LEFT of a -> b seen with
# x east and z south, i.e. ( p - a ) x ( b - a ) = ( px - ax ) * dz - ( pz - az ) * dx > 0 on the high side.
# Needs public/city, numpy, scipy, scikit-image, rasterio, pillow. About 15 min for the whole map on two cores.
import sys, os, json, math, numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from PIL import Image, ImageDraw
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname( os.path.abspath( __file__ ) ); ROOT = os.path.join( HERE, '..', '..' )
sys.path.insert( 0, HERE ); sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import terr, citydata
D = sys.argv[ 1 ]; OUT = sys.argv[ 2 ]; DBG = sys.argv[ 3 ] if len( sys.argv ) > 3 and sys.argv[ 3 ] != '-' else None
OE, ON = terr.OE, terr.ON; CITY = terr.CITY
MG = 48 # margin round a tile
HMIN, HKEEP, STEEP, LMIN = 1.5, 1.0, 1.15, 6.0
AREA = json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) )
if isinstance( AREA, dict ): AREA = next( v for v in AREA.values() if isinstance( v, list ) and len( v ) > 8 )
def inside( e, n ):
	c = False
	for i in range( len( AREA ) ):
		a = AREA[ i ]; b = AREA[ i - 1 ]
		if ( a[ 1 ] > n ) != ( b[ 1 ] > n ) and e < ( b[ 0 ] - a[ 0 ] ) * ( n - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ) + a[ 0 ]: c = not c
	return c

def tile( args ):
	ek, nk = args
	E0, N0, E1, N1 = ek * 1000 - MG, nk * 1000 - MG, ek * 1000 + 1000 + MG, nk * 1000 + 1000 + MG
	W, H = E1 - E0, N1 - N0
	T = terr.dtm( D, E0, N0, E1, N1 )
	if not np.isfinite( T ).any(): return []
	sea = ~ np.isfinite( T ); T = np.where( sea, 0, T )
	gy, gx = np.gradient( T ); g = np.hypot( gx, gy )
	m = ( g >= 1.1 ) & ( ndi.maximum_filter( T, 5 ) - ndi.minimum_filter( T, 5 ) >= HMIN )
	if m.sum() < 6: return []
	m = ndi.binary_closing( m, np.ones( ( 3, 3 ) ) )
	lab, n = ndi.label( m, np.ones( ( 3, 3 ) ) ); sz = ndi.sum( m, lab, range( 1, n + 1 ) )
	m = np.isin( lab, 1 + np.where( sz >= 6 )[ 0 ] )
	sk = skeletonize( m )
	road, built, wet = terr.masks( E0, N0, E1, N1 ); bld = terr.buildings( E0, N0, E1, N1 ); ob, stone, wild = terr.osm( E0, N0, E1, N1 ); bld |= ob

	# -- skeleton to ordered paths --
	sk &= ~ built
	nb = ndi.convolve( sk.astype( np.uint8 ), np.ones( ( 3, 3 ), np.uint8 ), mode = 'constant' ) - 1
	junc = sk & ( nb >= 3 ); simple = sk & ~ junc
	lab, n = ndi.label( simple, np.ones( ( 3, 3 ) ) )
	Ts = ndi.gaussian_filter( T, 1.5 ); sy, sx = np.gradient( Ts )
	out = []
	objs = ndi.find_objects( lab )
	for li in range( n ):
		sl = objs[ li ]; r0 = sl[ 0 ].start; c0 = sl[ 1 ].start
		sub = lab[ sl ] == li + 1; pts = set( zip( *np.nonzero( sub ) ) )
		if len( pts ) < 4: continue
		def nbs( p ): return [ ( p[ 0 ] + a, p[ 1 ] + b ) for a in ( - 1, 0, 1 ) for b in ( - 1, 0, 1 ) if ( a or b ) and ( p[ 0 ] + a, p[ 1 ] + b ) in pts ]
		ends = [ p for p in pts if len( nbs( p ) ) == 1 ]
		cur = ends[ 0 ] if ends else next( iter( pts ) ); path = [ cur ]; seen = { cur }
		while True:
			nx = [ q for q in nbs( cur ) if q not in seen ]
			if not nx: break
			nx.sort( key = lambda q: abs( q[ 0 ] - cur[ 0 ] ) + abs( q[ 1 ] - cur[ 1 ] ) ) # straight neighbours first
			cur = nx[ 0 ]; path.append( cur ); seen.add( cur )
		closed = not ends and len( path ) > 8
		# every point: across the wall along the steepest direction of the smoothed terrain
		P = []
		for ( r, c ) in path:
			r += r0; c += c0
			ux = sx[ r, c ]; uy = sy[ r, c ]; l = math.hypot( ux, uy )
			if l < 1e-6: P.append( None ); continue
			ux /= l; uy /= l # uphill, in ( col, row )
			o = np.arange( - 5, 5.01, 0.25 )
			prof = ndi.map_coordinates( T, [ r + 0.0 + uy * o, c + 0.0 + ux * o ], order = 1, mode = 'nearest' ) # (cell centres are at integer indices here)
			sl_ = np.gradient( prof, 0.25 ); k = 12 + int( np.argmax( sl_[ 12: 29 ] ) ) # steepest within 2 m of the skeleton
			a = k
			while a > 0 and sl_[ a - 1 ] > 0.6: a -= 1
			b = k
			while b < len( o ) - 1 and sl_[ b + 1 ] > 0.6: b += 1
			h = prof[ b ] - prof[ a ]; wd = o[ b ] - o[ a ]; mid = ( o[ a ] + o[ b ] ) / 2
			P.append( ( c + 0.5 + ux * mid, r + 0.5 + uy * mid, ux, uy, h, wd, prof[ a ] ) )
		ok = np.array( [ p is not None and p[ 4 ] >= HKEEP and p[ 4 ] >= STEEP * max( 1, p[ 5 ] ) for p in P ] ) # a wall, not a bank: the whole rise at 49 degrees or more
		bf = np.zeros( len( P ), bool ) # a building at the foot
		for k, p in enumerate( P ):
			if not ok[ k ]: continue
			ci = int( p[ 0 ] ); ri = int( p[ 1 ] )
			if ci < 0 or ri < 0 or ci >= W or ri >= H: ok[ k ] = False; continue
			lo = ( int( np.clip( p[ 0 ] - p[ 2 ] * ( p[ 5 ] / 2 + 1.5 ), 0, W - 1 ) ), int( np.clip( p[ 1 ] - p[ 3 ] * ( p[ 5 ] / 2 + 1.5 ), 0, H - 1 ) ) )
			lo2 = ( int( np.clip( p[ 0 ] - p[ 2 ] * ( p[ 5 ] / 2 + 3 ), 0, W - 1 ) ), int( np.clip( p[ 1 ] - p[ 3 ] * ( p[ 5 ] / 2 + 3 ), 0, H - 1 ) ) )
			# on a carriageway: a step across a road is a tunnel mouth or the lidar's mistake. One that runs along it is a wall at the
			# road's edge that the map's centre line lies a metre too close to (car park aisles under the Ingeri bastion): it stays
			rc = road[ ri, ci ]; across = False
			if rc: da = ( math.degrees( math.atan2( p[ 2 ], - p[ 3 ] ) ) - ( rc - 1 ) * 180 / 254 ) % 180; across = 32 < da < 148
			if across or built[ ri, ci ] or wet[ lo[ 1 ], lo[ 0 ] ] or sea[ lo[ 1 ], lo[ 0 ] ] or p[ 6 ] < 1.0: ok[ k ] = False
			elif bld[ lo[ 1 ], lo[ 0 ] ] or bld[ lo2[ 1 ], lo2[ 0 ] ] or bld[ ri, ci ]: bf[ k ] = True
		# runs of good points (holes of up to 3 points are bridged), each with a part of 1.5 m or more
		k = 0; n_ = len( P )
		while k < n_:
			if not ok[ k ]: k += 1; continue
			j = k; last = k
			while j < n_ and ( ok[ j ] or j - last <= 3 ):
				if ok[ j ]: last = j
				j += 1
			run = [ P[ q ] for q in range( k, last + 1 ) if ok[ q ] ]; run_k = k; k = j
			if len( run ) < 5 or max( p[ 4 ] for p in run ) < HMIN: continue
			if np.mean( [ bf[ q ] for q in range( run_k, last + 1 ) if ok[ q ] ] ) > 0.6: continue # the wall follows a house: hidden behind it, or the lidar's ground round a house that stood in its building pit
			xs = np.array( [ p[ 0 ] for p in run ] ); ys = np.array( [ p[ 1 ] for p in run ] )
			if len( run ) >= 7: # ease the line: the cells' own stagger is not the wall's shape
				for it in range( 2 ):
					xs[ 1: - 1 ] = ( xs[ : - 2 ] + 2 * xs[ 1: - 1 ] + xs[ 2: ] ) / 4; ys[ 1: - 1 ] = ( ys[ : - 2 ] + 2 * ys[ 1: - 1 ] + ys[ 2: ] ) / 4
			L = float( np.hypot( np.diff( xs ), np.diff( ys ) ).sum() )
			if L < LMIN: continue
			if L < 18 and np.mean( [ wild[ int( np.clip( ys[ q_ ], 0, H - 1 ) ), int( np.clip( xs[ q_ ], 0, W - 1 ) ) ] for q_ in range( len( run ) ) ] ) > 0.3: continue # a scrap of a natural cliff reads as a lone block in the meadow
			# the high side to the left ( a -> b, x east, z south: left normal ( dz, - dx ) ... tested with the uphill vector )
			dx = xs[ - 1 ] - xs[ 0 ]; dy = ys[ - 1 ] - ys[ 0 ]
			up = np.mean( [ ( xs[ min( q + 1, len( run ) - 1 ) ] - xs[ max( q - 1, 0 ) ] ) * run[ q ][ 3 ] - ( ys[ min( q + 1, len( run ) - 1 ) ] - ys[ max( q - 1, 0 ) ] ) * run[ q ][ 2 ] for q in range( len( run ) ) ] )
			# cross( dir, uphill ) in ( col, row ) with row = z + const: ( p - a ) x ( b - a ) = px * dz - pz * dx > 0 for p = uphill  <=>  up < 0
			if up > 0: xs = xs[ ::- 1 ]; ys = ys[ ::- 1 ]; run = run[ ::- 1 ]
			# keep only the part inside this tile (its neighbours find the rest)
			pts_ = [ ( float( xs[ q ] + E0 - OE ), float( ON - ( N1 - ys[ q ] ) ) ) for q in range( len( run ) ) ]
			core = [ MG <= xs[ q ] < W - MG and MG <= ys[ q ] < H - MG for q in range( len( run ) ) ]
			q = 0
			while q < len( run ):
				if not core[ q ]: q += 1; continue
				e = q
				while e < len( run ) and core[ e ]: e += 1
				a_ = max( 0, q - 1 ); b_ = min( len( run ), e + 1 ) # one point over the edge, so the two halves meet
				if b_ - a_ >= 3: out.append( { 'p': simplify( pts_[ a_: b_ ], 0.3 ), 'h': round( float( np.median( [ p[ 4 ] for p in run[ a_: b_ ] ] ) ), 2 ), 'hm': round( float( max( p[ 4 ] for p in run[ a_: b_ ] ) ), 2 ), 'st': int( np.mean( [ stone[ int( np.clip( ys[ q_ ], 0, H - 1 ) ), int( np.clip( xs[ q_ ], 0, W - 1 ) ) ] for q_ in range( a_, b_ ) ] ) > 0.3 ), 'wild': int( np.mean( [ wild[ int( np.clip( ys[ q_ ], 0, H - 1 ) ), int( np.clip( xs[ q_ ], 0, W - 1 ) ) ] for q_ in range( a_, b_ ) ] ) > 0.3 ) } )
				q = e
	if DBG and out:
		hs = np.clip( 0.5 + ( gx - gy ) * 0.35, 0, 1 ); im = np.dstack( [ hs * 255 ] * 3 ).astype( np.uint8 )
		im[ road > 0 ] = im[ road > 0 ] * 0.6 + np.array( [ 0, 0, 100 ] ); im[ built ] = im[ built ] * 0.6 + np.array( [ 0, 90, 0 ] ); im[ wet ] = [ 60, 120, 255 ]; im[ bld ] = im[ bld ] * 0.55
		I = Image.fromarray( im ).resize( ( W * 2, H * 2 ), Image.NEAREST ); d2 = ImageDraw.Draw( I )
		for w in out:
			Q = [ ( ( x + OE - E0 ) * 2, ( N1 - ( ON - z ) ) * 2 ) for x, z in w[ 'p' ] ]
			d2.line( Q, fill = ( 255, 0, 0 ) if w[ 'hm' ] >= 3 else ( 255, 160, 0 ), width = 2 )
			a, b = Q[ 0 ], Q[ min( 1, len( Q ) - 1 ) ]; l = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) or 1 # a tick to the high side at the start
			d2.line( [ a, ( a[ 0 ] + ( b[ 1 ] - a[ 1 ] ) / l * 8, a[ 1 ] - ( b[ 0 ] - a[ 0 ] ) / l * 8 ) ], fill = ( 255, 255, 0 ), width = 2 )
		I.crop( ( MG * 2, MG * 2, W * 2 - MG * 2, H * 2 - MG * 2 ) ).save( '%s/w_%d_%d.png' % ( DBG, ek, nk ) )
	return out

def simplify( P, tol ):
	if len( P ) < 3: return [ ( round( x, 2 ), round( z, 2 ) ) for x, z in P ]
	keep = [ False ] * len( P ); keep[ 0 ] = keep[ - 1 ] = True; st = [ ( 0, len( P ) - 1 ) ]
	while st:
		a, b = st.pop(); ax, az = P[ a ]; bx, bz = P[ b ]; l = math.hypot( bx - ax, bz - az ) or 1e-9; best = 0; bi = - 1
		for i in range( a + 1, b ):
			d = abs( ( P[ i ][ 0 ] - ax ) * ( bz - az ) - ( P[ i ][ 1 ] - az ) * ( bx - ax ) ) / l
			if d > best: best = d; bi = i
		if best > tol: keep[ bi ] = True; st.append( ( a, bi ) ); st.append( ( bi, b ) )
	return [ ( round( P[ i ][ 0 ], 2 ), round( P[ i ][ 1 ], 2 ) ) for i in range( len( P ) ) if keep[ i ] ]

if __name__ == '__main__':
	if DBG: os.makedirs( DBG, exist_ok = True )
	if len( sys.argv ) > 7: box = list( map( int, sys.argv[ 4:8 ] ) )
	else: es = [ p[ 0 ] for p in AREA ]; ns = [ p[ 1 ] for p in AREA ]; box = [ int( min( es ) // 1000 ), int( min( ns ) // 1000 ), int( max( es ) // 1000 ) + 1, int( max( ns ) // 1000 ) + 1 ]
	todo = [ ( e, n ) for n in range( box[ 1 ], box[ 3 ] ) for e in range( box[ 0 ], box[ 2 ] ) if any( inside( e * 1000 + a, n * 1000 + b ) for a in ( 0, 500, 1000 ) for b in ( 0, 500, 1000 ) ) ]
	print( len( todo ), 'tiles', flush = True )
	walls = []
	with ProcessPoolExecutor( int( os.environ.get( 'J', 2 ) ) ) as ex:
		for k, r in enumerate( ex.map( tile, todo ) ):
			walls += r
			if k % 20 == 19: print( k + 1, 'tiles,', len( walls ), 'walls', flush = True )
	# inside the play area only
	walls = [ w for w in walls if inside( w[ 'p' ][ 0 ][ 0 ] + OE, ON - w[ 'p' ][ 0 ][ 1 ] ) ]
	L = sum( math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) for w in walls for a, b in zip( w[ 'p' ], w[ 'p' ][ 1: ] ) )
	json.dump( walls, open( OUT, 'w' ), separators = ( ',', ':' ) )
	print( len( walls ), 'walls, %.1f km' % ( L / 1000 ), 'over 3 m: %.1f km' % ( sum( math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) for w in walls if w[ 'h' ] >= 3 for a, b in zip( w[ 'p' ], w[ 'p' ][ 1: ] ) ) / 1000 ) )
