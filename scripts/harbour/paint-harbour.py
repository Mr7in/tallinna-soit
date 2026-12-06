# Road paint of Vanasadam's quays and yards, read off the 10 cm orthophoto as straight lines (Martin, 6 Dec 2026: "nice
# straight lines, not drawn pixel by pixel").
#
# The port's yards are not streets in the map (the paint plan, plan-paint.py, follows the ways), so their queue lanes, stop
# lines and lane lines had no paint. Here: white paint is what stands out of the asphalt by a top-hat over 0.9 m; every
# paint mark is fitted as a bar (a rectangle round its pixels), kept when it is thin and full (a line, a dash, a stop line)
# and has asphalt of the same tone on both sides (a kerb or a building's edge has not). Bars that lie on one straight line
# (within 2 degrees and 12 cm) are fitted as one line and every dash is laid back onto it, so a row of dashes is exactly
# straight. Only inside the harbour's flat quays (public/harbour.json) and not where the paint plan already has a line.
#
#   python3 scripts/harbour/paint-harbour.py <folder of 10 cm sheets NNNEEE.tif> [debug.jpg]   -> public/paint/q_*.json
import json, os, sys, math, base64, zlib, glob
import numpy as np, cv2, rasterio
from rasterio.windows import from_bounds

ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
OF = sys.argv[ 1 ]; DBG = sys.argv[ 2 ] if len( sys.argv ) > 2 else None
ORIGIN_E, ORIGIN_N = 542000, 6589000
man = json.load( open( ROOT + '/public/city/manifest.json' ) ); GE, GN, CH = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]
HB = json.load( open( ROOT + '/public/harbour.json' ) )[ 'chunks' ]
BOX = ( 542950, 6589700, 544330, 6590560 )  # Vanasadam's quays (the flat zone lies inside)
T = 250; PAD = 12; PX = 0.1
SRC = 3  # flags bit: drawn as read (paint.js keeps flags 1 double, 2 / 4 kerbs)

def flat_mask( e0, n0, e1, n1 ):
	"""1 m raster of the flat quays over the box, row 0 north"""
	W_, H_ = int( e1 - e0 ), int( n1 - n0 ); out = np.zeros( ( H_, W_ ), bool )
	n = CH * CH; o2 = 2 * ( ( n + 7 ) // 8 ) * 8
	for kx in range( int( ( e0 - GE ) // CH ), int( ( e1 - GE ) // CH ) + 1 ):
		for ky in range( int( ( n0 - GN ) // CH ), int( ( n1 - GN ) // CH ) + 1 ):
			c = HB.get( f'{kx}_{ky}' )
			if not c: continue
			b = np.unpackbits( np.frombuffer( zlib.decompress( base64.b64decode( c ) ), np.uint8 ) )
			fl = b[ o2:o2 + n ].reshape( CH, CH )[ ::-1 ]  # row 0 north
			ce, cn = GE + kx * CH, GN + ky * CH
			a0, a1 = max( ce, e0 ), min( ce + CH, e1 ); b0, b1 = max( cn, n0 ), min( cn + CH, n1 )
			if a0 >= a1 or b0 >= b1: continue
			out[ int( n1 - b1 ):int( n1 - b0 ), int( a0 - e0 ):int( a1 - e0 ) ] = fl[ int( cn + CH - b1 ):int( cn + CH - b0 ), int( a0 - ce ):int( a1 - ce ) ].astype( bool )
	return out

def read( e0, n0, e1, n1 ):
	img = np.zeros( ( int( round( ( n1 - n0 ) / PX ) ), int( round( ( e1 - e0 ) / PX ) ), 3 ), np.uint8 ); have = np.zeros( img.shape[ :2 ], bool )
	for f in glob.glob( OF + '/*.tif' ):
		s = os.path.basename( f )[ :-4 ]
		if len( s ) != 6: continue
		N_, E_ = int( s[ :3 ] ) * 1000 + 6000000, int( s[ 3: ] ) * 1000
		if E_ >= e1 or E_ + 1000 <= e0 or N_ >= n1 or N_ + 1000 <= n0: continue
		r = rasterio.open( f )
		a0, a1 = max( E_, e0 ), min( E_ + 1000, e1 ); b0, b1 = max( N_, n0 ), min( N_ + 1000, n1 )
		w = from_bounds( a0, b0, a1, b1, r.transform ); px = r.read( [ 1, 2, 3 ], window = w ).transpose( 1, 2, 0 )
		y0, x0 = int( round( ( n1 - b1 ) / PX ) ), int( round( ( a0 - e0 ) / PX ) )
		hh, ww = min( px.shape[ 0 ], img.shape[ 0 ] - y0 ), min( px.shape[ 1 ], img.shape[ 1 ] - x0 )
		img[ y0:y0 + hh, x0:x0 + ww ] = px[ :hh, :ww ]; have[ y0:y0 + hh, x0:x0 + ww ] = True
	return img, have

def bars( img, have ):
	g = cv2.cvtColor( img, cv2.COLOR_RGB2GRAY ).astype( np.float32 )
	sat = ( img.max( 2 ).astype( np.int16 ) - img.min( 2 ) ).astype( np.float32 )
	th = g - cv2.morphologyEx( g, cv2.MORPH_OPEN, cv2.getStructuringElement( cv2.MORPH_RECT, ( 9, 9 ) ) )
	m = ( ( th > 28 ) & ( sat < 45 ) & have ).astype( np.uint8 )
	m = cv2.morphologyEx( m, cv2.MORPH_OPEN, np.ones( ( 2, 2 ), np.uint8 ) )
	n, lab, st, cen = cv2.connectedComponentsWithStats( m, 8 )
	bg = cv2.blur( g, ( 5, 5 ) ); sb = cv2.blur( sat, ( 5, 5 ) ); out = []; arcs = []
	for i in range( 1, n ):
		if st[ i, 4 ] < 12: continue
		x0, y0, w, h = st[ i, :4 ]
		ys, xs = np.nonzero( lab[ y0:y0 + h, x0:x0 + w ] == i )
		pts = np.stack( [ xs + x0, ys + y0 ], 1 ).astype( np.float32 )
		( cx, cy ), ( rw, rh ), ang = cv2.minAreaRect( pts )
		L, Wd = max( rw, rh ), min( rw, rh )
		if L < 15: continue
		if Wd > max( 4.5, 0.12 * L ) or Wd > 7 or st[ i, 4 ] / ( L * max( Wd, 1 ) ) < 0.45:
			a = arc( lab[ y0:y0 + h, x0:x0 + w ] == i, x0, y0, st[ i, 4 ] )
			if a is not None:
				ps = [ q for q in a[ 0 ] if on_asphalt( q, bg, sb ) ]
				if ps: arcs.append( ( ps, a[ 1 ] ) )
			continue
		t = math.radians( ang if rw >= rh else ang + 90 ); ux, uy = math.cos( t ), math.sin( t )
		# asphalt of one tone on both sides, darker than the paint
		side = []
		for sd in ( -1, 1 ):
			v = []
			for f in ( 0.2, 0.5, 0.8 ):
				px_, py_ = cx + ux * L * ( f - 0.5 ) - uy * sd * ( Wd / 2 + 6 ), cy + uy * L * ( f - 0.5 ) + ux * sd * ( Wd / 2 + 6 )
				if 0 <= px_ < g.shape[ 1 ] and 0 <= py_ < g.shape[ 0 ]: v.append( bg[ int( py_ ), int( px_ ) ] )
			side.append( np.median( v ) if v else 999 )
		mid = float( np.median( g[ ys + y0, xs + x0 ] ) )
		if abs( side[ 0 ] - side[ 1 ] ) > 25 or mid < max( side ) - 5: continue
		if not on_asphalt( [ ( cx - ux * L / 2, cy - uy * L / 2 ), ( cx + ux * L / 2, cy + uy * L / 2 ) ], bg, sb ): continue  # (the top-hat already asks for paint brighter than its 0.9 m round)
		out.append( ( cx - ux * L / 2, cy - uy * L / 2, cx + ux * L / 2, cy + uy * L / 2, Wd ) )
	return out, arcs

def on_asphalt( pts, bg, sb ):
	"""asphalt of one grey tone on both sides of a mark, every metre along it (a kerb has paving or lawn on one side, a mark in
	the grass has green round it)"""
	P = np.array( pts, float )
	for a, b in zip( P, P[ 1: ] ):
		d = b - a; L = np.hypot( *d )
		if L < 1e-6: continue
		n = np.array( [ - d[ 1 ], d[ 0 ] ] ) / L
		for f in np.linspace( 0, 1, max( 2, int( L / 10 ) + 1 ) ):
			c = a + d * f; v = []
			for sd in ( -1, 1 ):
				x, y = c + n * sd * 7
				if not ( 0 <= x < bg.shape[ 1 ] and 0 <= y < bg.shape[ 0 ] ): return False
				v.append( ( bg[ int( y ), int( x ) ], sb[ int( y ), int( x ) ] ) )
			if abs( v[ 0 ][ 0 ] - v[ 1 ][ 0 ] ) > 25 or max( v[ 0 ][ 1 ], v[ 1 ][ 1 ] ) > 28 or min( v[ 0 ][ 0 ], v[ 1 ][ 0 ] ) < 70: return False
	return True

def arc( mask, x0, y0, area ):
	"""a thin curved mark as an exact circular arc: its skeleton's longest path fitted with a circle (least squares), kept when
	every point lies within 7 cm of it and the radius is 3 .. 250 m. Returns ( points px [ ( x, y ) ... ], width px ) or None"""
	from skimage.morphology import skeletonize
	sk = skeletonize( mask )
	ys, xs = np.nonzero( sk )
	n = len( xs )
	if n < 30: return None
	wd = area / n  # mean width
	if wd > 5: return None  # not a thin line (a car, a marking symbol)
	# the longest path: two passes of breadth first search over the skeleton's pixels
	idx = { ( x, y ): k for k, ( x, y ) in enumerate( zip( xs, ys ) ) }
	def far( s0 ):
		prev = { s0: None }; q = [ s0 ]; last = s0
		while q:
			nq = []
			for k in q:
				x, y = xs[ k ], ys[ k ]
				for dx in ( -1, 0, 1 ):
					for dy in ( -1, 0, 1 ):
						j = idx.get( ( x + dx, y + dy ) )
						if j is not None and j not in prev: prev[ j ] = k; nq.append( j ); last = j
			q = nq
		return last, prev
	a, _ = far( 0 ); b, prev = far( a )
	path = []; k = b
	while k is not None: path.append( k ); k = prev[ k ]
	if len( path ) < 0.6 * n or len( path ) < 30: return None  # branched: a symbol
	P = np.array( [ [ xs[ k ] + x0, ys[ k ] + y0 ] for k in path ], float )
	return fit_pieces( P ), wd

def fit_pieces( P ):
	"""a skeleton path as exact pieces: a circular arc (radius 3 .. 250 m) or a straight line, every point within 10 cm of its
	piece; a path that fits neither is split where it is furthest off and each half tried again (halves under 3 m are dropped)"""
	if len( P ) < 30: return []
	d = P[ -1 ] - P[ 0 ]; L = np.hypot( *d )
	if L > 1e-6:
		off = np.abs( ( P[ :, 0 ] - P[ 0, 0 ] ) * d[ 1 ] - ( P[ :, 1 ] - P[ 0, 1 ] ) * d[ 0 ] ) / L
		if off.max() <= 1.0: return [ [ tuple( P[ 0 ] ), tuple( P[ -1 ] ) ] ]
	A = np.c_[ 2 * P, np.ones( len( P ) ) ]; bb = ( P ** 2 ).sum( 1 )
	cx, cy, cc = np.linalg.lstsq( A, bb, rcond = None )[ 0 ]; r = math.sqrt( max( 1e-9, cc + cx * cx + cy * cy ) )
	res = np.abs( np.hypot( P[ :, 0 ] - cx, P[ :, 1 ] - cy ) - r )
	if 30 <= r <= 2500 and res.max() <= 1.0:
		t = np.unwrap( np.arctan2( P[ :, 1 ] - cy, P[ :, 0 ] - cx ) )
		m = max( 2, int( abs( t[ -1 ] - t[ 0 ] ) * r / 5 ) + 1 )  # a point every 0.5 m
		return [ [ ( cx + r * math.cos( u ), cy + r * math.sin( u ) ) for u in np.linspace( t[ 0 ], t[ -1 ], m + 1 ) ] ]
	k = int( np.argmax( res ) ) if 30 <= r <= 2500 else len( P ) // 2
	k = min( max( k, 15 ), len( P ) - 15 )
	return fit_pieces( P[ :k + 1 ] ) + fit_pieces( P[ k: ] )

def merge( segs ):
	"""bars on one straight line -> one fitted line; returns lines [ ( ux, uy, ox, oy, [ ( t0, t1, w ) ... ] ) ]"""
	S = [ list( s ) for s in segs ]; used = [ False ] * len( S ); lines = []
	ang = [ math.atan2( s[ 3 ] - s[ 1 ], s[ 2 ] - s[ 0 ] ) % math.pi for s in S ]
	order = sorted( range( len( S ) ), key = lambda i: - math.hypot( S[ i ][ 2 ] - S[ i ][ 0 ], S[ i ][ 3 ] - S[ i ][ 1 ] ) )
	for i in order:
		if used[ i ]: continue
		grp = [ i ]; used[ i ] = True
		for it in range( 3 ):
			P = np.array( [ [ S[ k ][ 0 ], S[ k ][ 1 ] ] for k in grp ] + [ [ S[ k ][ 2 ], S[ k ][ 3 ] ] for k in grp ] )
			c = P.mean( 0 ); u = np.linalg.svd( P - c )[ 2 ][ 0 ] if len( grp ) > 1 else np.array( [ math.cos( ang[ i ] ), math.sin( ang[ i ] ) ] )
			a0 = math.atan2( u[ 1 ], u[ 0 ] ) % math.pi
			for k in range( len( S ) ):
				if used[ k ]: continue
				da = abs( ang[ k ] - a0 ); da = min( da, math.pi - da )
				if da > math.radians( 2 ): continue
				d0 = abs( ( S[ k ][ 0 ] - c[ 0 ] ) * u[ 1 ] - ( S[ k ][ 1 ] - c[ 1 ] ) * u[ 0 ] ); d1 = abs( ( S[ k ][ 2 ] - c[ 0 ] ) * u[ 1 ] - ( S[ k ][ 3 ] - c[ 1 ] ) * u[ 0 ] )
				if max( d0, d1 ) > 1.2: continue  # 12 cm
				# and near the group along the line (a gap of at most 14 m: a dashed line's gaps, a car)
				tk = sorted( [ ( S[ k ][ 0 ] - c[ 0 ] ) * u[ 0 ] + ( S[ k ][ 1 ] - c[ 1 ] ) * u[ 1 ], ( S[ k ][ 2 ] - c[ 0 ] ) * u[ 0 ] + ( S[ k ][ 3 ] - c[ 1 ] ) * u[ 1 ] ] )
				tg = [ ( P_[ 0 ] - c[ 0 ] ) * u[ 0 ] + ( P_[ 1 ] - c[ 1 ] ) * u[ 1 ] for P_ in P ]
				if tk[ 0 ] > max( tg ) + 140 or tk[ 1 ] < min( tg ) - 140: continue
				grp.append( k ); used[ k ] = True
		P = np.array( [ [ S[ k ][ 0 ], S[ k ][ 1 ] ] for k in grp ] + [ [ S[ k ][ 2 ], S[ k ][ 3 ] ] for k in grp ] )
		c = P.mean( 0 ); u = np.linalg.svd( P - c )[ 2 ][ 0 ] if len( grp ) > 1 else np.array( [ S[ i ][ 2 ] - S[ i ][ 0 ], S[ i ][ 3 ] - S[ i ][ 1 ] ] ) / math.hypot( S[ i ][ 2 ] - S[ i ][ 0 ], S[ i ][ 3 ] - S[ i ][ 1 ] )
		parts = []
		for k in grp:
			t0 = ( S[ k ][ 0 ] - c[ 0 ] ) * u[ 0 ] + ( S[ k ][ 1 ] - c[ 1 ] ) * u[ 1 ]; t1 = ( S[ k ][ 2 ] - c[ 0 ] ) * u[ 0 ] + ( S[ k ][ 3 ] - c[ 1 ] ) * u[ 1 ]
			parts.append( [ min( t0, t1 ), max( t0, t1 ), S[ k ][ 4 ] ] )
		parts.sort()
		# pieces of one solid line broken by a shadow or a car (gap under 2.5 m between long pieces) are joined
		J = [ parts[ 0 ] ]
		for p in parts[ 1: ]:
			q = J[ -1 ]
			if p[ 0 ] - q[ 1 ] < 25 and ( q[ 1 ] - q[ 0 ] > 60 or p[ 1 ] - p[ 0 ] > 60 ) or p[ 0 ] < q[ 1 ]: q[ 1 ] = max( q[ 1 ], p[ 1 ] ); q[ 2 ] = max( q[ 2 ], p[ 2 ] )
			else: J.append( p )
		lines.append( ( u, c, J ) )
	return lines

e0b, n0b, e1b, n1b = BOX
FM = flat_mask( e0b, n0b, e1b, n1b ); print( "flat m2", int( FM.sum() ) )
# lines of the paint plan already there (sampled every metre): no second line within 1.2 m
plan = []
for f in glob.glob( ROOT + '/public/paint/q_*.json' ):
	d = json.load( open( f ) )
	for k, v in d.items():
		for L in v.get( 'l', [] ):
			if L[ 4 ] & ( 1 << SRC ): continue
			p = np.array( L[ 5: ], float ).reshape( -1, 2 ) / 100
			for a, b in zip( p, p[ 1: ] ):
				n_ = max( 1, int( np.linalg.norm( b - a ) ) )
				for s in np.linspace( 0, 1, n_ + 1 ): plan.append( a + ( b - a ) * s )
from scipy.spatial import cKDTree
PT = cKDTree( np.array( plan ) ) if plan and not os.environ.get( "NOPLAN" ) else None

out = []  # [ ax, az, bx, bz, w ] game coordinates
arcs_out = []  # ( [ ( x, z ) ... ], w )
dbg = []
for te in range( int( e0b ), int( e1b ), T ):
	for tn in range( int( n0b ), int( n1b ), T ):
		ff = FM[ int( n1b - min( tn + T, n1b ) ):int( n1b - tn ), int( te - e0b ):int( min( te + T, e1b ) - e0b ) ]
		if not ff.any(): continue
		E0, N0, E1, N1 = te - PAD, tn - PAD, te + T + PAD, tn + T + PAD
		img, have = read( E0, N0, E1, N1 )
		if not have.any(): continue
		segs, arcs = bars( img, have )
		lines = merge( segs )
		for pts, w in [ ( q, w ) for ps, w in arcs for q in ps ]:
			G = [ ( E0 + x * PX, N1 - y * PX ) for x, y in pts ]
			mx, my = G[ len( G ) // 2 ]
			if not ( te <= mx < te + T and tn <= my < tn + T ): continue
			ok = True
			for x, y in G:
				j, i = int( n1b - y ), int( x - e0b )
				if not ( 0 <= j < FM.shape[ 0 ] and 0 <= i < FM.shape[ 1 ] and FM[ j, i ] ): ok = False; break
				if PT is not None and PT.query_ball_point( [ x - ORIGIN_E, - ( y - ORIGIN_N ) ], 1.2 ): ok = False; break
			if ok: arcs_out.append( ( [ ( x - ORIGIN_E, - ( y - ORIGIN_N ) ) for x, y in G ], min( 0.3, max( 0.1, w * PX * 0.9 ) ) ) )
		for u, c, J in lines:
			for t0, t1, w in J:
				if t1 - t0 < 15: continue
				ax_, ay_ = c[ 0 ] + u[ 0 ] * t0, c[ 1 ] + u[ 1 ] * t0; bx_, by_ = c[ 0 ] + u[ 0 ] * t1, c[ 1 ] + u[ 1 ] * t1
				A = ( E0 + ax_ * PX, N1 - ay_ * PX ); B = ( E0 + bx_ * PX, N1 - by_ * PX )
				mx, my = ( A[ 0 ] + B[ 0 ] ) / 2, ( A[ 1 ] + B[ 1 ] ) / 2
				if not ( te <= mx < te + T and tn <= my < tn + T ): continue  # the tile owns its middle
				# every metre of it on the flat quays, none beside a planned line
				n_ = max( 2, int( math.hypot( B[ 0 ] - A[ 0 ], B[ 1 ] - A[ 1 ] ) ) + 1 ); ok = True
				for s in np.linspace( 0, 1, n_ ):
					x, y = A[ 0 ] + ( B[ 0 ] - A[ 0 ] ) * s, A[ 1 ] + ( B[ 1 ] - A[ 1 ] ) * s
					j, i = int( n1b - y ), int( x - e0b )
					if not ( 0 <= j < FM.shape[ 0 ] and 0 <= i < FM.shape[ 1 ] and FM[ j, i ] ): ok = False; break
					if PT is not None and PT.query_ball_point( [ x - ORIGIN_E, - ( y - ORIGIN_N ) ], 1.2 ): ok = False; break
				if not ok: continue
				wd = min( 0.6, max( 0.1, w * PX * 0.9 ) )
				out.append( [ A[ 0 ] - ORIGIN_E, - ( A[ 1 ] - ORIGIN_N ), B[ 0 ] - ORIGIN_E, - ( B[ 1 ] - ORIGIN_N ), wd ] )
		print( te, tn, len( out ), flush = True )

# into the paint packs, cut at the street chunks (a line is drawn by every chunk that lists it)
packs = {}
def chunk_of( x, z ):
	E, N = x + ORIGIN_E, - z + ORIGIN_N
	return GE + math.floor( ( E - GE ) / CH ) * CH, GN + math.floor( ( N - GN ) / CH ) * CH
for ax, az, bx, bz, w in out:
	L = math.hypot( bx - ax, bz - az ); n_ = max( 1, int( L / 5 ) + 1 )
	cut = [ 0.0 ]
	# split where the line crosses a chunk edge
	for s in np.linspace( 0, 1, n_ * 20 + 1 )[ 1: ]:
		pa = chunk_of( ax + ( bx - ax ) * cut[ -1 ], az + ( bz - az ) * cut[ -1 ] ); pb = chunk_of( ax + ( bx - ax ) * s, az + ( bz - az ) * s )
		if pa != pb: cut.append( s )
	cut.append( 1.0 )
	for s0, s1 in zip( cut, cut[ 1: ] ):
		if ( s1 - s0 ) * L < 0.3: continue
		xa, za, xb, zb = ax + ( bx - ax ) * s0, az + ( bz - az ) * s0, ax + ( bx - ax ) * s1, az + ( bz - az ) * s1
		ce, cn = chunk_of( ( xa + xb ) / 2, ( za + zb ) / 2 )
		pk = f'q_{ce // 1000}_{cn // 1000}'; ck = f'{ce}_{cn}'
		packs.setdefault( pk, {} ).setdefault( ck, [] ).append( [ int( round( w * 100 ) ), 0, 0, 0, 1 << SRC, int( round( xa * 100 ) ), int( round( za * 100 ) ), int( round( xb * 100 ) ), int( round( zb * 100 ) ) ] )

for G, w in arcs_out:
	# a polyline is cut where it crosses into another chunk (the crossing point goes to both runs)
	run = [ G[ 0 ] ]; ck0 = chunk_of( *G[ 0 ] )
	def put( run, ck ):
		if len( run ) < 2: return
		pk = f'q_{ck[ 0 ] // 1000}_{ck[ 1 ] // 1000}'
		L = [ int( round( w * 100 ) ), 0, 0, 0, 1 << SRC ]
		for x, z in run: L += [ int( round( x * 100 ) ), int( round( z * 100 ) ) ]
		packs.setdefault( pk, {} ).setdefault( f'{ck[ 0 ]}_{ck[ 1 ]}', [] ).append( L )
	for q in G[ 1: ]:
		ck = chunk_of( *q ); run.append( q )
		if ck != ck0: put( run, ck0 ); run = [ run[ -2 ], q ]; ck0 = ck
	put( run, ck0 )
print( 'arcs', len( arcs_out ) )

idx_path = ROOT + '/public/paint/index.json'; idx = json.load( open( idx_path ) )
names = set( idx[ 'packs' ] if isinstance( idx, dict ) and 'packs' in idx else idx )
for pk, chunks in packs.items():
	p = ROOT + f'/public/paint/{pk}.json'
	d = json.load( open( p ) ) if os.path.exists( p ) else {}
	for ck in d:  # an earlier run's lines go first
		d[ ck ][ 'l' ] = [ L for L in d[ ck ].get( 'l', [] ) if not ( L[ 4 ] & ( 1 << SRC ) ) ]
	for ck, L in chunks.items():
		e = d.setdefault( ck, {} ); e.setdefault( 'l', [] ).extend( L )
		for k in ( 'q', 'a' ): e.setdefault( k, [] )
	json.dump( d, open( p, 'w' ), separators = ( ',', ':' ) )
	names.add( pk )
if isinstance( idx, dict ) and 'packs' in idx: idx[ 'packs' ] = sorted( names )
json.dump( idx, open( idx_path, 'w' ), separators = ( ',', ':' ) )
print( 'lines', len( out ), 'packs', len( packs ) )

if DBG:
	img, have = read( 543500, 6589700, 544330, 6590100 )
	sm = cv2.resize( img, ( img.shape[ 1 ] // 4, img.shape[ 0 ] // 4 ) ) // 2
	for G, w in arcs_out:
		Q = np.array( [ ( ( x + ORIGIN_E - 543500 ) / 0.4, ( 6590100 - ( ORIGIN_N - z ) ) / 0.4 ) for x, z in G ], np.int32 )
		cv2.polylines( sm, [ Q ], False, ( 60, 255, 60 ), 1 )
	for ax, az, bx, bz, w in out:
		A = ( ( ax + ORIGIN_E - 543500 ) / 0.4, ( 6590100 - ( ORIGIN_N - az ) ) / 0.4 ); B = ( ( bx + ORIGIN_E - 543500 ) / 0.4, ( 6590100 - ( ORIGIN_N - bz ) ) / 0.4 )
		cv2.line( sm, ( int( A[ 0 ] ), int( A[ 1 ] ) ), ( int( B[ 0 ] ), int( B[ 1 ] ) ), ( 255, 60, 60 ), 1 )
	cv2.imwrite( DBG, cv2.cvtColor( sm, cv2.COLOR_RGB2BGR ) )
