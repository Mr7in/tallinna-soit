# Harbours: where the quays really end. The 5 m terrain model is older than the quays and fills harbour basins
# (Muuga's whole basin was dry land, drawn as lawn) or has the sea over newer quays (Vanasadam). Here the 2023
# orthophoto (10 cm sheets averaged to 1 m) decides inside hand-drawn harbour zones: water is dark, smooth and joined
# to the sea the terrain already knows; a quay is bright. Writes public/harbour.json:
#   nodes: { "tx_ty": [ index, h dm (-9999 = keep), smoothed dm, ... ] } terrain nodes to overwrite (h_ and s_ tiles, src/world.js)
#   chunks: { "kx_ky": base64 deflate of three planes of 250 x 250 bits, row 0 = south: water, inside the zone, paved }
#           (src/roads.js buildWater, the ground class patch in world.js harbourPave)
#   edges: [ [ x, z, x, z, ... ] ] quay edges in game coordinates, land on the left walking along (src/harbour.js)
#   python3 scripts/harbour/build-harbour.py <folder of 10 cm orthophoto sheets> [debug folder]
import sys, os, json, zlib, base64, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from skimage import measure
from shapely.geometry import LineString

ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
CITY = ROOT + '/public/city/'
OC = sys.argv[ 1 ]; os.makedirs( OC, exist_ok = True )
DBG = sys.argv[ 2 ] if len( sys.argv ) > 2 else None
ORIGIN_E, ORIGIN_N = 542000, 6589000
man = json.load( open( CITY + 'manifest.json' ) ); T = man[ 'terrain' ]
GE, GN, CH = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]
# zones: name, E0, N0, E1, N1, land narrower than about 2 x this many metres is water (pontoons, jetties on piles)
ZONES = [
	( 'vanasadam', 542150, 6589350, 544330, 6590720, 3 ),
	( 'muuga', 552950, 6594300, 556900, 6597300, 6 ),
]
# ferries at their berths in the photo (bright, so read as quay): their footprints from the 2023 10 cm orthophoto, game
# coordinates [ x, z, heading dx, dz, length, width ] -> water
FORCE_SHIP = [
	( 1730, - 915, - 90, 160, 186, 30 ),   # D-terminal, west berth (Tallink)
	( 1810, - 880, - 120, 170, 210, 32 ),  # D-terminal, east berth (Tallink)
	( 1412, - 888, 155, - 55, 172, 28 ),   # A-terminal, Viking Line berth
	( 1307, - 1532, - 30, - 195, 200, 34 ),  # the cruise pier, a cruise ship (2023)
	( 1885, - 1392, 90, 10, 96, 19 ),       # the head of the north mole, a small ship
]
# boxes the photo gets wrong: ships at a berth are bright like a quay [ E0, N0, E1, N1 ] -> water
FORCE_WATER = [
	# ( E0, N0, E1, N1 ),
]

# the newest 10 cm orthophoto sheets (1 km, NNNEEE = N km - 6000, E km; scripts/paint/fetch-ortho.sh), averaged to 1 m and
# kept as .npy beside them. (The 1 m mosaics in R2 were tried first: they sit 25 to 35 m off true ground here, the canal
# came out across the quays.)
def sheet( n, e ):
	f = f'{OC}/{n - 6000}{e}'
	if os.path.exists( f + '.npy' ): return np.load( f + '.npy' )
	if not os.path.exists( f + '.tif' ): return None
	import tifffile
	a = tifffile.imread( f + '.tif' )[ :10000, :10000, :3 ].astype( np.float32 )
	a = a.reshape( 1000, 10, 1000, 10, 3 ).mean( axis = ( 1, 3 ) ).astype( np.uint8 )
	np.save( f + '.npy', a ); return a

def ortho( E0, N0, E1, N1 ):
	W, H = int( E1 - E0 ), int( N1 - N0 ); img = np.zeros( ( H, W, 3 ), np.uint8 )
	for n in range( int( N0 // 1000 ), int( ( N1 - 1 ) // 1000 ) + 1 ):
		for e in range( int( E0 // 1000 ), int( ( E1 - 1 ) // 1000 ) + 1 ):
			a = sheet( n, e )
			if a is None: continue
			e0, e1, n0, n1 = max( E0, e * 1000 ), min( E1, e * 1000 + 1000 ), max( N0, n * 1000 ), min( N1, n * 1000 + 1000 )
			if e0 >= e1 or n0 >= n1: continue
			img[ int( N1 - n1 ):int( N1 - n0 ), int( e0 - E0 ):int( e1 - E0 ) ] = a[ int( n * 1000 + 1000 - n1 ):int( n * 1000 + 1000 - n0 ), int( e0 - e * 1000 ):int( e1 - e * 1000 ) ]
	return img

tiles = {}
def tile( tx, ty ):
	k = ( tx, ty )
	if k not in tiles:
		f = CITY + f'h_{tx}_{ty}.bin'
		tiles[ k ] = np.fromfile( f, dtype = np.int16 ).reshape( T[ 'tile' ] + 1, T[ 'tile' ] + 1 ).copy() if os.path.exists( f ) else None
	return tiles[ k ]

def terr( E0, N0, E1, N1 ):
	# nearest 5 m node, 1 m cells, row 0 = north
	W, H = int( E1 - E0 ), int( N1 - N0 ); out = np.zeros( ( H, W ), np.float32 )
	Ev = E0 + np.arange( W ) + 0.5; Nv = N1 - np.arange( H ) - 0.5
	for tx in range( int( ( E0 - T[ 'e0' ] ) // 2000 ), int( ( E1 - T[ 'e0' ] ) // 2000 ) + 1 ):
		for ty in range( int( ( N0 - T[ 'n0' ] ) // 2000 ), int( ( N1 - T[ 'n0' ] ) // 2000 ) + 1 ):
			t = tile( tx, ty )
			if t is None: continue
			mx = ( Ev >= T[ 'e0' ] + tx * 2000 ) & ( Ev < T[ 'e0' ] + tx * 2000 + 2000 ); my = ( Nv >= T[ 'n0' ] + ty * 2000 ) & ( Nv < T[ 'n0' ] + ty * 2000 + 2000 )
			if not mx.any() or not my.any(): continue
			gx = np.round( ( Ev[ mx ] - T[ 'e0' ] - tx * 2000 ) / 5 ).astype( int ); gy = np.round( ( Nv[ my ] - T[ 'n0' ] - ty * 2000 ) / 5 ).astype( int )
			out[ np.ix_( my, mx ) ] = t[ gy ][ :, gx ] / 10
	return out

nodes, chunks, edges = {}, {}, []
for name, E0, N0, E1, N1, THIN in ZONES:
	o = ortho( E0, N0, E1, N1 ).astype( np.float32 ); g = o.mean( 2 )
	have = nd.binary_erosion( o.sum( 2 ) > 20, iterations = 6 )  # photo covers it
	m = nd.uniform_filter( g, 5 ); sd = np.sqrt( np.maximum( 0, nd.uniform_filter( g * g, 5 ) - m * m ) )
	t = terr( E0, N0, E1, N1 ); sea0 = t < - 0.2
	# water: dark and smooth, or (sunlit, in a canal) a smooth grey with a green-blue cast that asphalt and shadow lack
	R_, G_, B_ = [ nd.uniform_filter( o[ :, :, k ], 5 ) for k in range( 3 ) ]
	dark = ( ( ( m < 75 ) & ( sd < 18 ) ) | ( ( m < 115 ) & ( sd < 10 ) & ( G_ - R_ > 6 ) & ( B_ - R_ > - 6 ) ) ) & have
	cand = nd.binary_opening( dark | ( sea0 & ( m < 90 ) ), iterations = 2 )
	lab, n = nd.label( cand )
	seeds = np.unique( lab[ nd.binary_erosion( sea0, iterations = 15 ) & cand ] ); seeds = seeds[ seeds > 0 ]
	water = np.isin( lab, seeds )
	land = ~ water; ll, nl = nd.label( land ); sz = nd.sum( land, ll, range( 1, nl + 1 ) )
	water |= np.isin( ll, np.where( sz < 300 )[ 0 ] + 1 )  # waves, buoys, boats
	water = nd.binary_closing( water, iterations = 2 )
	# the photo only changes the terrain where it is sure: sea becomes quay only where bright, land becomes water only where dark
	toland = sea0 & ~ water & ( m > 100 ) & ( B_ - R_ < 6 ) & have  # bright shallow water is blue, a quay grey
	tl, ntl = nd.label( toland ); sz = nd.sum( toland, tl, range( 1, ntl + 1 ) )
	toland = np.isin( tl, np.where( sz >= 200 )[ 0 ] + 1 )
	# floating pontoons and jetties narrower than 6 m stay water (they would be lumps in a 5 m terrain)
	toland &= nd.binary_opening( toland | ~ sea0, iterations = 3 )
	towater = ~ sea0 & water
	M = ( sea0 & ~ toland ) | towater
	for e0, n0, e1, n1 in FORCE_WATER:
		M[ max( 0, int( N1 - n1 ) ):int( N1 - n0 ), max( 0, int( e0 - E0 ) ):int( e1 - E0 ) ] = True
	for x, z, dx, dz, L, Wd in FORCE_SHIP:
		l = ( dx * dx + dz * dz ) ** 0.5; ux, uz = dx / l, dz / l
		jj, ii = np.mgrid[ 0:M.shape[ 0 ], 0:M.shape[ 1 ] ]
		gx = E0 + ii + 0.5 - ORIGIN_E; gz = - ( N1 - jj - 0.5 - ORIGIN_N )
		a = ( gx - x ) * ux + ( gz - z ) * uz; b = - ( gx - x ) * uz + ( gz - z ) * ux
		M[ ( np.abs( a ) < L / 2 ) & ( np.abs( b ) < Wd / 2 ) ] = True
	M = nd.binary_opening( nd.binary_closing( M, iterations = 1 ), iterations = 1 )
	M |= have & ~ nd.binary_opening( ~ M, iterations = THIN )
	# paved quay: bright and grey (sand is yellow, grass green); the game lays concrete there where the map has only lawn
	sat = o.max( 2 ) - o.min( 2 )
	pave = ~ M & have & ( nd.uniform_filter( g, 3 ) > 95 ) & ( nd.uniform_filter( sat, 5 ) < 32 )
	pave = nd.binary_opening( nd.binary_closing( pave, iterations = 2 ), iterations = 2 )
	pave |= ~ M & ~ nd.binary_opening( ~ M, iterations = 12 )  # piers and jetties (land under 25 m wide) are concrete
	# the quay's edge (shadows of cranes and ships, rails) next to a paved quay is paved too
	near_water = nd.distance_transform_edt( ~ M ) < 30
	pave |= ~ M & near_water & nd.binary_dilation( pave, iterations = 40 )
	print( name, 'to water', int( ( M & ~ sea0 ).sum() ), 'm2, to quay', int( ( ~ M & sea0 ).sum() ), 'm2', flush = True )
	if DBG:
		vis = o.copy(); vis[ M ] = vis[ M ] * 0.45 + np.array( [ 0, 80, 255 ] ) * 0.55
		vis[ M & ~ sea0 ] = [ 255, 0, 255 ]; vis[ ~ M & sea0 ] = [ 255, 200, 0 ]
		Image.fromarray( vis.astype( np.uint8 ) ).save( f'{DBG}/{name}.png' )
	# terrain nodes: water only where all of the node's 5 m cell is water (the quay keeps its height up to its edge)
	Wfull = nd.binary_erosion( M, iterations = 3 )
	H, W = M.shape
	dist, ind = nd.distance_transform_edt( sea0, return_indices = True )  # nearest land of the old terrain
	for tx in range( int( ( E0 - T[ 'e0' ] ) // 2000 ), int( ( E1 - T[ 'e0' ] ) // 2000 ) + 1 ):
		for ty in range( int( ( N0 - T[ 'n0' ] ) // 2000 ), int( ( N1 - T[ 'n0' ] ) // 2000 ) + 1 ):
			tt = tile( tx, ty )
			if tt is None: continue
			S = T[ 'tile' ] + 1
			new = tt.copy(); hit = np.zeros( ( S, S ), bool )
			for gy in range( S ):
				Nn = T[ 'n0' ] + ty * 2000 + gy * 5; j = int( N1 - Nn )
				if j < 0 or j >= H: continue
				for gx in range( S ):
					Ee = T[ 'e0' ] + tx * 2000 + gx * 5; i = int( Ee - E0 )
					if i < 0 or i >= W: continue
					old = int( tt[ gy, gx ] ); wet = bool( Wfull[ j, i ] )
					if wet and old > - 2: new[ gy, gx ] = - 6; hit[ gy, gx ] = True
					elif not wet and old <= - 2:
						jj, ii = ind[ 0, j, i ], ind[ 1, j, i ]
						new[ gy, gx ] = max( 15, int( round( t[ jj, ii ] * 10 ) ) ) if dist[ j, i ] < 200 else 20; hit[ gy, gx ] = True
			if not hit.any(): continue
			tiles[ ( tx, ty ) ] = new  # a second zone over the same tile sees the first one's work
			# the smoothed field (s_ tiles, half decimetres): around every changed node it is laid again from the new heights,
			# land from its land neighbours only, so a quay stays flat to its edge and the water stays flat to the quay
			sm = np.fromfile( CITY + f's_{tx}_{ty}.bin', dtype = np.int16 ).reshape( S, S ) / 2
			near = nd.binary_dilation( hit, iterations = 3 ); wetn = new <= - 2
			lsum = nd.uniform_filter( np.where( wetn, 0, new ).astype( np.float64 ), 3 ); lcnt = nd.uniform_filter( ( ~ wetn ).astype( np.float64 ), 3 )
			lst = nodes.setdefault( f'{tx}_{ty}', [] )
			for gy, gx in zip( *np.nonzero( near ) ):
				hv = int( new[ gy, gx ] ) if hit[ gy, gx ] else - 9999
				sv = - 6 if wetn[ gy, gx ] else round( float( lsum[ gy, gx ] / max( 1e-6, lcnt[ gy, gx ] ) ), 1 )
				if hv == - 9999 and abs( sv - sm[ gy, gx ] ) < 0.5: continue
				lst += [ int( gy * S + gx ), hv, sv ]
			if not lst: del nodes[ f'{tx}_{ty}' ]
	# 1 m water raster per street chunk
	for kx in range( int( ( E0 - GE ) // CH ), int( ( E1 - GE ) // CH ) + 1 ):
		for ky in range( int( ( N0 - GN ) // CH ), int( ( N1 - GN ) // CH ) + 1 ):
			ce, cn = GE + kx * CH, GN + ky * CH
			bits = np.zeros( ( CH, CH ), np.uint8 ); inz = np.zeros( ( CH, CH ), bool ); pv = np.zeros( ( CH, CH ), bool )
			for r in range( CH ):  # row r = south first
				j = int( N1 - ( cn + r ) - 1 )
				if j < 0 or j >= H: continue
				i0, i1 = int( ce - E0 ), int( ce - E0 ) + CH
				a0, a1 = max( 0, i0 ), min( W, i1 )
				if a0 >= a1: continue
				bits[ r, a0 - i0:a1 - i0 ] = M[ j, a0:a1 ]; inz[ r, a0 - i0:a1 - i0 ] = True; pv[ r, a0 - i0:a1 - i0 ] = pave[ j, a0:a1 ]
			if not inz.any(): continue
			# 2 bits a cell would be neater; a cell outside the zone is marked 2 in a second plane
			pk = np.packbits( bits.ravel() ).tobytes() + np.packbits( inz.ravel() ).tobytes() + np.packbits( pv.ravel() ).tobytes()
			chunks[ f'{kx}_{ky}' ] = base64.b64encode( zlib.compress( pk, 9 ) ).decode()
	# quay edges: the contour of the water, simplified to 1.6 m, only stretches that are straight-ish (quays, piers)
	Mp = np.pad( M, 1, constant_values = False )
	for cnt in measure.find_contours( Mp.astype( np.float32 ), 0.5 ):
		if len( cnt ) < 12: continue
		pts = [ ( E0 + c[ 1 ] - 1 + 0.5, N1 - ( c[ 0 ] - 1 ) - 0.5 ) for c in cnt ]
		ls = LineString( pts ).simplify( 1.6 )
		P = list( ls.coords )
		# drop pieces along the zone's own border
		keep = []
		for a, b in zip( P, P[ 1: ] ):
			on = lambda p: p[ 0 ] < E0 + 2 or p[ 0 ] > E1 - 2 or p[ 1 ] < N0 + 2 or p[ 1 ] > N1 - 2
			if on( a ) and on( b ): keep.append( None ); continue
			keep.append( ( a, b ) )
		run = []
		def flush():
			if len( run ) >= 2:
				# land on the left: test one metre to the left of the first piece
				( ax, ay ), ( bx, by ) = run[ 0 ], run[ 1 ]; L = max( 1e-6, ( ( bx - ax ) ** 2 + ( by - ay ) ** 2 ) ** 0.5 )
				lx, ly = ( ax + bx ) / 2 - ( by - ay ) / L * 2, ( ay + by ) / 2 + ( bx - ax ) / L * 2
				j, i = int( N1 - ly ), int( lx - E0 )
				r = run if not ( 0 <= j < H and 0 <= i < W and M[ j, i ] ) else run[ ::-1 ]
				out = []
				for x, y in r: out += [ round( x - ORIGIN_E, 2 ), round( - ( y - ORIGIN_N ), 2 ) ]
				edges.append( out )
		for k in keep:
			if k is None: flush(); run = []; continue
			if not run: run = [ k[ 0 ] ]
			run.append( k[ 1 ] )
		flush()

json.dump( { 'nodes': nodes, 'chunks': chunks, 'edges': edges }, open( ROOT + '/public/harbour.json', 'w' ), separators = ( ',', ':' ) )
print( 'nodes', sum( len( v ) // 2 for v in nodes.values() ), 'chunks', len( chunks ), 'edges', len( edges ), 'points', sum( len( e ) // 2 for e in edges ), 'size', os.path.getsize( ROOT + '/public/harbour.json' ) )
