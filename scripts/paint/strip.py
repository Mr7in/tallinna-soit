# The aerial photo "unrolled" along a road axis: u runs along the axis, v across it (left of travel positive), 10 cm a pixel.
# In such a strip every lane line is a horizontal line, however the street bends, so paint can be found row by row.
import os, math, collections
import numpy as np, cv2
import citydata as C
PX = 0.1

class Ortho:
	"""10 cm orthophoto sheets (1 km, NNNEEE.tif, row 0 = north), grey and saturation, a few kept in memory"""
	def __init__( s, folder, keep = 5 ): s.dir = folder; s.keep = keep; s.mem = collections.OrderedDict()
	def sheet( s, ek, nk ):
		k = ( ek, nk )
		if k in s.mem: s.mem.move_to_end( k ); return s.mem[ k ]
		f = f'{s.dir}/{nk - 6000}{ek}.tif'; v = None
		if os.path.exists( f ):
			im = cv2.imread( f )
			if im is not None and im.shape[ 0 ] == 10000:
				hsv = cv2.cvtColor( im, cv2.COLOR_BGR2HSV ); v = ( cv2.cvtColor( im, cv2.COLOR_BGR2GRAY ), hsv[ ..., 1 ].copy() )
		s.mem[ k ] = v
		while len( s.mem ) > s.keep: s.mem.popitem( last = False )
		return v
	def crop( s, e0, n0, e1, n1 ):
		"""grey, saturation and a 'have photo' mask for the box, row 0 = north (n1)"""
		W = int( round( ( e1 - e0 ) / PX ) ); H = int( round( ( n1 - n0 ) / PX ) )
		g = np.zeros( ( H, W ), np.uint8 ); sat = np.zeros( ( H, W ), np.uint8 ); ok = np.zeros( ( H, W ), np.uint8 )
		for ek in range( int( e0 // 1000 ), int( ( e1 - 1e-6 ) // 1000 ) + 1 ):
			for nk in range( int( n0 // 1000 ), int( ( n1 - 1e-6 ) // 1000 ) + 1 ):
				sh = s.sheet( ek, nk )
				if sh is None: continue
				c0 = int( round( ( e0 - ek * 1000 ) / PX ) ); r0 = int( round( ( nk * 1000 + 1000 - n1 ) / PX ) )
				a0, a1 = max( 0, c0 ), min( 10000, c0 + W ); b0, b1 = max( 0, r0 ), min( 10000, r0 + H )
				if a0 >= a1 or b0 >= b1: continue
				g[ b0 - r0:b1 - r0, a0 - c0:a1 - c0 ] = sh[ 0 ][ b0:b1, a0:a1 ]; sat[ b0 - r0:b1 - r0, a0 - c0:a1 - c0 ] = sh[ 1 ][ b0:b1, a0:a1 ]
				ok[ b0 - r0:b1 - r0, a0 - c0:a1 - c0 ] = 255
		return g, sat, ok

def frame( q ):
	"""unit tangents and left normals of the axis points (world x east, z south: left of travel = ( tz, -tx ))"""
	t = np.gradient( q, axis = 0 ); t /= np.linalg.norm( t, axis = 1 )[ :, None ] + 1e-12
	return t, np.stack( [ t[ :, 1 ], -t[ :, 0 ] ], 1 )

def unroll( ortho, q, half, areas = None, sect = 250 ):
	"""the strip of the photo along axis q (1 m points): grey, sat, have (H x W arrays, row 0 = v +half, col = u in 10 cm), and
	mask: inside the carriageway polygons `areas` (list of Nx2 world arrays; None = no base map here)"""
	n = len( q ); L = n - 1 # metres
	W = int( L / PX ) + 1; H = int( 2 * half / PX ) + 1
	G = np.zeros( ( H, W ), np.uint8 ); S = np.zeros( ( H, W ), np.uint8 ); K = np.zeros( ( H, W ), np.uint8 ); M = np.zeros( ( H, W ), np.uint8 )
	t, nr = frame( q )
	vv = half - np.arange( H ) * PX
	for a in range( 0, L, sect ):
		b = min( L, a + sect )
		uu = np.arange( int( a / PX ), min( W, int( b / PX ) + ( 1 if b == L else 0 ) ) ) * PX
		i = np.minimum( uu.astype( int ), n - 2 ); f = uu - i
		c = q[ i ] * ( 1 - f )[ :, None ] + q[ i + 1 ] * f[ :, None ]
		nn = nr[ i ] * ( 1 - f )[ :, None ] + nr[ i + 1 ] * f[ :, None ]; nn /= np.linalg.norm( nn, axis = 1 )[ :, None ]
		X = c[ None, :, 0 ] + nn[ None, :, 0 ] * vv[ :, None ]; Z = c[ None, :, 1 ] + nn[ None, :, 1 ] * vv[ :, None ]
		E = X + C.OE; N = C.ON - Z
		e0, e1 = math.floor( E.min() ) - 1, math.ceil( E.max() ) + 1; n0, n1 = math.floor( N.min() ) - 1, math.ceil( N.max() ) + 1
		g, s, ok = ortho.crop( e0, n0, e1, n1 )
		mx = ( ( E - e0 ) / PX - 0.5 ).astype( np.float32 ); my = ( ( n1 - N ) / PX - 0.5 ).astype( np.float32 )
		sl = slice( int( a / PX ), int( a / PX ) + len( uu ) )
		G[ :, sl ] = cv2.remap( g, mx, my, cv2.INTER_LINEAR ); S[ :, sl ] = cv2.remap( s, mx, my, cv2.INTER_LINEAR ); K[ :, sl ] = cv2.remap( ok, mx, my, cv2.INTER_NEAREST )
		if areas is not None:
			m = np.zeros( g.shape, np.uint8 )
			for P in areas:
				pe = P[ :, 0 ] + C.OE; pn = C.ON - P[ :, 1 ]
				if pe.max() < e0 or pe.min() > e1 or pn.max() < n0 or pn.min() > n1: continue
				cv2.fillPoly( m, [ np.round( np.stack( [ ( pe - e0 ) / PX, ( n1 - pn ) / PX ], 1 ) ).astype( np.int32 ) ], 255 )
			M[ :, sl ] = cv2.remap( m, mx, my, cv2.INTER_NEAREST )
	return G, S, K, ( M if areas is not None else None )
