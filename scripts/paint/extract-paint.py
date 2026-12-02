# Road paint traced from the Maa- ja Ruumiamet orthophoto (EESTIFOTO, about 8 cm a pixel), not computed from OSM.
# Only inside the Tallinn base map's carriageways and yards (TAR, kerb exact). Per 96 m tile:
#   1. white top-hat: paint is thin and brighter than the asphalt around it (a 1.2 m opening keeps sunlit asphalt, white cars
#      and shadow edges out of it), low saturation;
#   2. connected pieces; wide solid blobs (cars) dropped;
#   3. long thin pieces -> centre polylines (straight ones as one straight segment), short ones -> rectangles (dashes,
#      stop lines, zebra stripes) or simplified outlines (arrows, symbols).
# Also the wheel tracks: inside each lane (between the traced lines and the kerbs) two darker bands where the tyres run.
#   python3 scripts/paint/extract-paint.py TAR_DIR OUT_DIR E0 N0 E1 N1
# Writes OUT_DIR/tiles/<e>_<n>.json (cached); with DEBUG=1 also the photo crop OUT_DIR/ortho/<e>_<n>.jpg (scripts/paint/show-tile.py).
import json, os, sys, math, urllib.request, concurrent.futures as cf
import numpy as np, cv2
from skimage.morphology import skeletonize

TAR, OUT = sys.argv[ 1 ], sys.argv[ 2 ]
E0, N0, E1, N1 = map( int, sys.argv[ 3:7 ] )
PX = 0.1; T = 96; M = 4.8 # metres per pixel, tile size, margin
S = int( round( ( T + 2 * M ) / PX ) ) # 1320
os.makedirs( OUT + '/tiles', exist_ok = True )

def polys( name, keep = None ):
	d = json.load( open( f'{TAR}/{name}.json' ) ); out = []
	for oid, ( kate, rings ) in d.items():
		if keep and not keep( kate ): continue
		xs = [ p[ 0 ] for r in rings for p in r ]; ys = [ p[ 1 ] for r in rings for p in r ]
		out.append( ( min( xs ), min( ys ), max( xs ), max( ys ), [ np.array( r, float ) for r in rings ] ) )
	return out

ROAD = polys( 'road' )
YARD = polys( 'yard' ) # yards and car parks: their bay lines and their parked cars

def raster( P, e, n ):
	m = np.zeros( ( S, S ), np.uint8 )
	ex0, ny1 = e - M, n + T + M
	for x0, y0, x1, y1, rings in P:
		if x1 < ex0 or x0 > ex0 + S * PX or y1 < ny1 - S * PX or y0 > ny1: continue
		pts = [ np.round( np.stack( [ ( r[ :, 0 ] - ex0 ) / PX, ( ny1 - r[ :, 1 ] ) / PX ], 1 ) * 4 ).astype( np.int32 ) for r in rings ]
		cv2.fillPoly( m, pts, 255, cv2.LINE_8, 2 ) # even-odd: holes stay open
	return m

# the 10 cm GeoTIFF sheets (scripts/paint/fetch-ortho.sh): 1 km each, NNNEEE, top left at ( E, N + 1000 )
OF = os.environ.get( 'OF', OUT + '/../of' )
import threading, collections
_sheets = collections.OrderedDict(); _lock = threading.Lock()
def sheet( ek, nk ):
	k = f'{nk - 6000}{ek}'
	with _lock:
		if k in _sheets: _sheets.move_to_end( k ); return _sheets[ k ]
	f = f'{OF}/{k}.tif'
	im = cv2.imread( f ) if os.path.exists( f ) else None
	with _lock:
		_sheets[ k ] = im
		while len( _sheets ) > 4: _sheets.popitem( last = False )
	return im

def ortho( e, n ):
	# the tile with its margin cut out of up to four sheets (10 cm pixels, row 0 = north)
	x0, y1 = e - M, n + T + M
	out = np.zeros( ( S, S, 3 ), np.uint8 ); got = False
	for ek in range( int( x0 // 1000 ), int( ( x0 + S * PX ) // 1000 ) + 1 ):
		for nk in range( int( ( y1 - S * PX ) // 1000 ), int( y1 // 1000 ) + 1 ):
			im = sheet( ek, nk )
			if im is None: continue
			# pixel of the tile's top left in this sheet
			c0 = int( round( ( x0 - ek * 1000 ) / PX ) ); r0 = int( round( ( nk * 1000 + 1000 - y1 ) / PX ) )
			a0, a1 = max( 0, c0 ), min( 10000, c0 + S ); b0, b1 = max( 0, r0 ), min( 10000, r0 + S )
			if a0 >= a1 or b0 >= b1: continue
			out[ b0 - r0:b1 - r0, a0 - c0:a1 - c0 ] = im[ b0:b1, a0:a1 ]; got = True
	return out if got else None

def lineKernels( L = 25, side = 3 ):
	out = []
	for k in range( 24 ):
		a = math.pi * k / 24; K = np.zeros( ( L, L ), np.float32 ); c = L // 2; ca, sa = math.cos( a ), math.sin( a )
		for s in np.linspace( -c, c, 4 * L ):
			for o, w in ( ( 0, 1.0 ), ( -side, -0.5 ), ( side, -0.5 ) ):
				xi, yi = int( round( c + ca * s - sa * o ) ), int( round( c + sa * s + ca * o ) )
				if 0 <= xi < L and 0 <= yi < L: K[ yi, xi ] += w
		out.append( K / ( np.abs( K ).sum() / 2 ) )
	return out
KERNELS = lineKernels()

def disk( r ): return cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 2 * r + 1, 2 * r + 1 ) )

def tile( e, n ):
	out = f'{OUT}/tiles/{e}_{n}.json'
	if os.path.exists( out ): return
	road = raster( ROAD, e, n ); yard = raster( YARD, e, n )
	area = cv2.bitwise_or( road, yard )
	if area.sum() == 0: json.dump( { 'e': e, 'n': n, 'none': 1 }, open( out, 'w' ) ); return
	im = ortho( e, n )
	if im is None: return
	if os.environ.get( 'DEBUG' ): os.makedirs( OUT + '/ortho', exist_ok = True ); cv2.imwrite( f'{OUT}/ortho/{e}_{n}.jpg', im, [ cv2.IMWRITE_JPEG_QUALITY, 92 ] )
	ex0, ny1 = e - M, n + T + M
	W = lambda i, j: ( round( float( ex0 + ( i + 0.5 ) * PX ), 2 ), round( float( ny1 - ( j + 0.5 ) * PX ), 2 ) )
	hsv = cv2.cvtColor( im, cv2.COLOR_BGR2HSV ); g = cv2.cvtColor( im, cv2.COLOR_BGR2GRAY )
	inside = cv2.erode( area, disk( 2 ) ) # off the kerb stones
	deepM = cv2.erode( inside, disk( int( 0.6 / PX ) ) )
	op = cv2.morphologyEx( g, cv2.MORPH_OPEN, disk( 8 ) ) # 1.3 m: what stays is asphalt, cars, shadows
	th = g.astype( np.int16 ) - op
	ref = cv2.GaussianBlur( op, ( 0, 0 ), 6 ).astype( np.int16 )
	paint = ( th > np.maximum( 16, ref * 0.22 ) ) & ( hsv[ ..., 1 ] < 70 ) & ( inside > 0 )
	paint = paint.astype( np.uint8 ) * 255
	# ---- cars (and their shadows): car-sized blobs that differ from the asphalt around them ----
	asph = cv2.medianBlur( g, 61 ).astype( np.int16 )
	opc = cv2.morphologyEx( g, cv2.MORPH_OPEN, disk( 6 ) ).astype( np.int16 )
	odd = ( ( np.abs( opc - asph ) > 28 ) | ( ( hsv[ ..., 1 ] > 90 ) & ( opc > 0 ) ) ) & ( area > 0 )
	odd = cv2.morphologyEx( odd.astype( np.uint8 ), cv2.MORPH_OPEN, disk( 4 ) )
	nc, lc, sc, _ = cv2.connectedComponentsWithStats( odd, 8 )
	carmask = np.zeros_like( g ); cars = []
	for k in range( 1, nc ):
		a = sc[ k, 4 ] * PX * PX
		if a < 3 or a > 160: continue # smaller: litter; bigger: a building's shadow
		ys2, xs2 = np.nonzero( lc == k )
		rr = cv2.minAreaRect( np.stack( [ xs2, ys2 ], 1 ).astype( np.float32 ) )
		lo, hi = sorted( rr[ 1 ] ); lo *= PX; hi *= PX
		if lo > 4.6 or a > 0.8 * lo * hi + 1 and a > 30: continue # wide or ragged: a shadow; a car or a queue of cars is a long narrow box
		carmask[ lc == k ] = 255
		# a parked car: in a yard or car park, the body itself (the shadow side trimmed), 1.6..2.3 x 3.6..5.6 m
		cx, cy = W( *rr[ 0 ] )
		if yard[ int( rr[ 0 ][ 1 ] ), int( rr[ 0 ][ 0 ] ) ] and 3.4 <= hi <= 6.5 and 1.5 <= lo <= 3.2 and e <= cx < e + T and n <= cy < n + T:
			( w0, h0 ), ang = rr[ 1 ], math.radians( rr[ 2 ] )
			ux, uy = ( math.cos( ang ), math.sin( ang ) ) if w0 >= h0 else ( -math.sin( ang ), math.cos( ang ) )
			cars.append( [ cx, cy, round( math.atan2( ux, -uy ), 3 ) ] ) # long axis as a bearing in E/N (x east, y north)
	carmask = cv2.dilate( carmask, disk( 8 ) )
	paint[ carmask > 0 ] = 0
	paint = cv2.morphologyEx( paint, cv2.MORPH_CLOSE, disk( 1 ) )
	paint = cv2.morphologyEx( paint, cv2.MORPH_OPEN, np.ones( ( 2, 2 ), np.uint8 ) )
	# ---- thin lines (lane, edge and centre lines, bay lines): an oriented line filter ----
	# mean of the 0.55 m top-hat along a 2.4 m line minus the bands 0.24 m to each side, 24 directions. Long thin paint
	# stands out; car highlights, leaves and the bright strip between two tyre tracks do not (too short, too wide or too faint).
	op2 = cv2.morphologyEx( g, cv2.MORPH_OPEN, disk( 3 ) ).astype( np.float32 )
	th2 = g.astype( np.float32 ) - op2
	best = np.max( [ cv2.filter2D( th2, -1, K ) for K in KERNELS ], 0 )
	ridge = ( ( best > 15 ) & ( inside > 0 ) & ( carmask == 0 ) & ( cv2.dilate( cv2.morphologyEx( paint, cv2.MORPH_OPEN, disk( 2 ) ), disk( 2 ) ) == 0 ) ).astype( np.uint8 )
	sk = skeletonize( ridge > 0 ).astype( np.uint8 )
	# split the skeleton at its branch points into simple paths
	nb = cv2.filter2D( sk, -1, np.ones( ( 3, 3 ), np.float32 ), borderType = cv2.BORDER_CONSTANT ) - sk
	sk[ ( sk > 0 ) & ( nb > 2 ) ] = 0
	nl, lab = cv2.connectedComponents( sk, connectivity = 8 )
	lines = []
	linemask = np.zeros_like( g )
	ys, xs = np.nonzero( lab )
	order = np.argsort( lab[ ys, xs ], kind = 'stable' ); ys, xs = ys[ order ], xs[ order ]
	ks = lab[ ys, xs ]; cuts = np.flatnonzero( np.diff( ks ) ) + 1
	for py, px in zip( np.split( ys, cuts ), np.split( xs, cuts ) ):
		if len( px ) < int( 0.9 / PX ): continue
		pts = np.stack( [ px, py ], 1 ).astype( np.float32 )
		# walk the path from one end
		mu = pts.mean( 0 ); C = np.cov( ( pts - mu ).T ); ev, evec = np.linalg.eigh( C ); ax = evec[ :, 1 ]
		u = ( pts - mu ) @ ax; pts = pts[ np.argsort( u ) ]
		# the paint itself, not the filter's 1.2 m reach: trim the ends where the plain top-hat is faint
		val = th2[ pts[ :, 1 ].astype( int ), pts[ :, 0 ].astype( int ) ]
		on = np.flatnonzero( val > 9 )
		if len( on ) < int( 1.0 / PX ): continue # shorter than a metre: a car's glint, a manhole, litter
		pts = pts[ on[ 0 ]: on[ -1 ] + 1 ]
		if len( pts ) < 3: continue
		P = cv2.approxPolyDP( pts.reshape( -1, 1, 2 ), 0.06 / PX, False ).reshape( -1, 2 ).astype( float )
		v = ( pts - pts[ 0 ] ) @ np.array( [ -( pts[ -1 ] - pts[ 0 ] )[ 1 ], ( pts[ -1 ] - pts[ 0 ] )[ 0 ] ] ) / ( np.linalg.norm( pts[ -1 ] - pts[ 0 ] ) + 1e-9 )
		if np.abs( v ).max() * PX < 0.07: P = np.array( [ pts[ 0 ], pts[ -1 ] ], float ) # straight: one clean segment
		# width: how far the paint spreads across (a broad line, e.g. a bus lane edge, against a plain lane line)
		wd = 0.15 if np.median( val ) > 30 else 0.12
		cv2.polylines( linemask, [ np.round( P ).astype( np.int32 ) ], False, 255, 2 )
		lines.append( [ wd, *[ c for p in P for c in W( *p ) ] ] )
	# ---- broad paint: zebra stripes, stop lines, arrows and symbols ----
	nl, lab, st, cen = cv2.connectedComponentsWithStats( paint, 8 )
	dist = cv2.distanceTransform( paint, cv2.DIST_L2, 5 )
	rects, shapes = [], []
	core = lambda x, y: e <= x < e + T and n <= y < n + T
	for k in range( 1, nl ):
		x, y, w, h, a = st[ k ]
		if a * PX * PX < 0.25: continue
		sub = ( lab[ y:y + h, x:x + w ] == k )
		dmax = dist[ y:y + h, x:x + w ][ sub ].max() * PX
		if dmax > 0.42 or dmax < 0.12: continue # a car or a roof; or a thin line (done above)
		ys2, xs2 = np.nonzero( sub ); pts = np.stack( [ xs2 + x, ys2 + y ], 1 ).astype( np.float32 )
		mu = pts.mean( 0 ); cx, cy = W( *mu )
		if not core( cx, cy ): continue
		rr = cv2.minAreaRect( pts ); ( rw, rh ) = rr[ 1 ]
		lo, hi = sorted( ( rw * PX, rh * PX ) ); fill = a / max( rw * rh, 1 )
		deep = deepM[ int( mu[ 1 ] ), int( mu[ 0 ] ) ] > 0
		if fill > 0.7 and 0.3 <= lo <= 0.75 and 1.8 <= hi <= 6:
			rects.append( [ c for p in cv2.boxPoints( rr ) for c in W( *p ) ] )
		elif deep and 0.3 <= a * PX * PX <= 4 and 1.8 <= hi <= 6.5:
			cs, _ = cv2.findContours( sub.astype( np.uint8 ), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE )
			c = cv2.approxPolyDP( max( cs, key = cv2.contourArea ), 0.05 / PX, True ).reshape( -1, 2 ) + [ x, y ]
			pass # arrows and symbols: too many car glints still look like them; left out until they can be told apart
	# lines: cut to this tile (both ends may hang into the margin)
	def clip( L ):
		w, F = L[ 0 ], L[ 1: ]; P = [ ( F[ i ], F[ i + 1 ] ) for i in range( 0, len( F ), 2 ) ]
		out, cur = [], []
		def ins( p ): return e <= p[ 0 ] <= e + T and n <= p[ 1 ] <= n + T
		def cut( a, b ):
			t0, t1 = 0.0, 1.0; dx, dy = b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ]
			for p, q in ( ( -dx, a[ 0 ] - e ), ( dx, e + T - a[ 0 ] ), ( -dy, a[ 1 ] - n ), ( dy, n + T - a[ 1 ] ) ):
				if p == 0:
					if q < 0: return None
				else:
					r = q / p
					if p < 0: t0 = max( t0, r )
					else: t1 = min( t1, r )
			if t0 > t1: return None
			return ( a[ 0 ] + dx * t0, a[ 1 ] + dy * t0 ), ( a[ 0 ] + dx * t1, a[ 1 ] + dy * t1 )
		for a, b in zip( P, P[ 1: ] ):
			s = cut( a, b )
			if not s:
				if len( cur ) > 1: out.append( cur )
				cur = []; continue
			if not cur or math.dist( cur[ -1 ], s[ 0 ] ) > 1e-3:
				if len( cur ) > 1: out.append( cur )
				cur = [ s[ 0 ] ]
			cur.append( s[ 1 ] )
		if len( cur ) > 1: out.append( cur )
		return [ [ w, *[ round( c, 2 ) for p in o for c in p ] ] for o in out if sum( math.dist( o[ i ], o[ i + 1 ] ) for i in range( len( o ) - 1 ) ) > 0.05 ]
	lines = [ q for l in lines for q in clip( l ) ]
	# ---- wheel tracks: the tyres run about 0.9 m in from each lane line. A band on both sides of every traced line (dashes
	# stretched over the gap to the next dash), on the carriageway only and never over paint ----
	wear = []
	rd = cv2.erode( road, disk( 3 ) )
	if rd.any() and lines:
		tr = np.zeros_like( g )
		toP = lambda x, y: ( ( x - ex0 ) / PX, ( ny1 - y ) / PX )
		for L in lines:
			P = np.array( [ toP( L[ i ], L[ i + 1 ] ) for i in range( 1, len( L ), 2 ) ] )
			d = P[ -1 ] - P[ 0 ]; ln = np.linalg.norm( d ) * PX
			if ln < 0.8: continue
			u = d / ( np.linalg.norm( d ) + 1e-9 )
			if ln < 6: P = np.vstack( [ P[ 0 ] - u * 4.5 / PX, P, P[ -1 ] + u * 4.5 / PX ] ) # a dash: bridge the gap
			for k in range( len( P ) - 1 ):
				a2, b2 = P[ k ], P[ k + 1 ]; v = b2 - a2; v = v / ( np.linalg.norm( v ) + 1e-9 ); nrm = np.array( [ -v[ 1 ], v[ 0 ] ] )
				for sg in ( -1, 1 ):
					o = nrm * sg * 0.95 / PX
					cv2.line( tr, tuple( np.round( a2 + o ).astype( int ) ), tuple( np.round( b2 + o ).astype( int ) ), 255, int( 0.55 / PX ) )
		tr[ rd == 0 ] = 0
		tr[ cv2.dilate( linemask, disk( 4 ) ) > 0 ] = 0
		m = int( M / PX ); tr[ :m ] = 0; tr[ -m: ] = 0; tr[ :, :m ] = 0; tr[ :, -m: ] = 0
		tr = cv2.morphologyEx( tr, cv2.MORPH_OPEN, disk( 2 ) )
		cs, _ = cv2.findContours( tr, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE )
		for c in cs:
			if cv2.contourArea( c ) * PX * PX < 1.0: continue
			c = cv2.approxPolyDP( c, 0.1 / PX, True ).reshape( -1, 2 )
			if len( c ) >= 3: wear.append( [ v for p in c for v in W( *p ) ] )
	json.dump( { 'e': e, 'n': n, 'l': lines, 'r': rects, 's': shapes, 'w': wear, 'c': cars }, open( out, 'w' ), separators = ( ',', ':' ) )

if __name__ == '__main__':
	jobs = [ ( e, n ) for e in range( E0, E1, T ) for n in range( N0, N1, T ) ]
	jobs.sort( key = lambda j: ( j[ 1 ] // 1000, j[ 0 ] // 1000, j[ 1 ], j[ 0 ] ) ) # sheet by sheet: the photo sheets stay loaded
	one = os.environ.get( 'ONE' )
	if one: jobs = [ tuple( map( int, one.split( ',' ) ) ) ]
	done = 0
	with cf.ThreadPoolExecutor( int( os.environ.get( 'J', 6 ) ) ) as ex:
		for _ in ex.map( lambda j: tile( *j ), jobs ):
			done += 1
			if done % 100 == 0: print( done, '/', len( jobs ), flush = True )
