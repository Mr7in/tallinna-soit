# Road paint read out of an unrolled photo strip (strip.py): lane lines as rows, zebra crossings and stop lines as columns.
# Nothing is traced pixel by pixel: a line is a row position v( u ) fitted over tens of metres (constant or a few straight
# pieces), plus where along the road it is solid and where dashed. The planner draws it again from those few numbers.
import math
import numpy as np, cv2
PX = 0.1
def runs( b ):
	"""[ ( start, end ) ) of the True stretches of a boolean row"""
	d = np.diff( np.r_[ 0, b.astype( np.int8 ), 0 ] ); return list( zip( np.flatnonzero( d == 1 ), np.flatnonzero( d == -1 ) ) )

def response( G, K, M, hw ):
	"""paint responses of the strip. hw: half carriageway width per column (m). Returns thin (lines), broad (zebra stripes),
	cross (stop lines), valid, v of the rows, edge (valid for lines), car (mask)"""
	H, W = G.shape; half = ( H - 1 ) / 2 * PX
	v = half - np.arange( H ) * PX
	g = G.astype( np.float32 )
	bgs = cv2.blur( cv2.morphologyEx( G, cv2.MORPH_OPEN, np.ones( ( 9, 9 ), np.uint8 ) ), ( 41, 41 ) ).astype( np.float32 ) + 20
	thin = ( g - cv2.morphologyEx( G, cv2.MORPH_OPEN, np.ones( ( 5, 1 ), np.uint8 ) ) ) / bgs
	broad = ( g - cv2.morphologyEx( G, cv2.MORPH_OPEN, np.ones( ( 9, 1 ), np.uint8 ) ) ) / bgs
	cross = ( g - cv2.morphologyEx( G, cv2.MORPH_OPEN, np.ones( ( 1, 9 ), np.uint8 ) ) ) / bgs
	valid = ( K > 0 ) & ( np.abs( v )[ :, None ] <= ( hw + 0.9 )[ None, : ] )
	if M is not None:
		inner = cv2.erode( M, np.ones( ( 7, 7 ), np.uint8 ) ) > 0 # 0.3 m off the kerb: kerb stones are as bright as paint
		has = M.any( 0 ) # columns the base map covers; elsewhere the width alone decides
		valid &= np.where( has[ None, : ], inner, np.abs( v )[ :, None ] <= ( hw - 0.35 )[ None, : ] )
	else: valid &= np.abs( v )[ :, None ] <= ( hw - 0.35 )[ None, : ]
	# cars (and what stands on the road): car-sized blobs that differ from the asphalt around them. Their roof edges and
	# windscreens are thin bright streaks, exactly what a lane line looks like for a few metres
	opc = cv2.morphologyEx( G, cv2.MORPH_OPEN, cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 13, 13 ) ) ).astype( np.int16 )
	cl = cv2.morphologyEx( G, cv2.MORPH_CLOSE, cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 13, 13 ) ) ).astype( np.int16 )
	asph = cv2.medianBlur( G, 61 ).astype( np.int16 )
	odd = ( ( ( opc - asph ) > 26 ) | ( ( asph - cl ) > 26 ) ) & valid
	odd = cv2.morphologyEx( odd.astype( np.uint8 ), cv2.MORPH_OPEN, np.ones( ( 9, 9 ), np.uint8 ) )
	n, lab, st, cen = cv2.connectedComponentsWithStats( odd, 8 ); car = np.zeros( G.shape, np.uint8 )
	for k in range( 1, n ):
		x, y, w, h, a = st[ k ]
		if a * PX * PX < 2.5 or a * PX * PX > 60 or h * PX > 3.6 or w * PX > 22: continue # litter; a building's shadow; a car or lorry is a box along the road
		car[ lab == k ] = 255
	car = cv2.dilate( car, np.ones( ( 9, 13 ), np.uint8 ) ) > 0
	for a in ( thin, broad, cross ): a[ ~valid ] = 0
	edge = valid & ~car
	if M is not None: edge &= np.where( has[ None, : ], cv2.erode( M, np.ones( ( 15, 15 ), np.uint8 ) ) > 0, True ) # lines: 0.7 m off the kerb
	return thin, broad, cross, valid, v, edge, car

def zebras( broad, thin, valid, v ):
	"""zebra crossings: [ ( u0, u1, [ stripe centres v ], stripe width ) ] in metres"""
	bin_ = broad > 0.13
	cnt = valid.sum( 0 ).astype( np.float32 )
	Z = np.where( cnt > 25, bin_.sum( 0 ) / np.maximum( cnt, 1 ), 0 )
	Z = np.convolve( Z, np.ones( 7 ) / 7, 'same' )
	out = []
	for a, b in runs( Z > 0.2 ):
		if not 20 <= b - a <= 75: continue # 2 .. 7.5 m long
		P = broad[ :, a:b ].mean( 1 ); on = P > max( 0.08, 0.4 * P.max() )
		st = [ ( i, j ) for i, j in runs( on ) if 2 <= j - i <= 9 ] # stripes 0.2 .. 0.9 m wide
		if len( st ) < 3: continue
		c = np.array( [ ( i + j - 1 ) / 2 for i, j in st ] ); gaps = np.diff( c ) * PX
		if np.median( gaps ) < 0.6 or np.median( gaps ) > 1.6 or ( np.abs( gaps - np.median( gaps ) ) < 0.35 ).mean() < 0.6: continue
		out.append( ( a * PX, b * PX, [ float( v[ 0 ] - x * PX ) for x in c ], float( np.median( [ j - i for i, j in st ] ) * PX ) ) )
	return out

def stoplines( cross, valid, v, zb ):
	"""stop lines: [ ( u, v0, v1 ) ]: a bright bar across the lanes, 0.25 .. 0.7 m thick and at least 2.6 m long"""
	bin_ = ( cross > 0.14 ).astype( np.uint8 )
	# join along v across small breaks, then look for tall thin components
	bin_ = cv2.morphologyEx( bin_, cv2.MORPH_CLOSE, np.ones( ( 5, 1 ), np.uint8 ) )
	n, lab, st, cen = cv2.connectedComponentsWithStats( bin_, 8 )
	out = []
	for k in range( 1, n ):
		x, y, w, h, a = st[ k ]
		if h < 26 or w > 9 or a < 0.55 * w * h or a / h < 2.2: continue
		u = cen[ k ][ 0 ] * PX
		if any( z[ 0 ] - 0.5 <= u <= z[ 1 ] + 0.5 for z in zb ): continue
		out.append( ( float( u ), float( v[ 0 ] - ( y + h - 1 ) * PX ), float( v[ 0 ] - y * PX ) ) )
	return out

def lines( thin, valid, v, zb, win = 20.0, step = 5.0 ):
	# `valid` here is the stricter mask from response(): off the kerbs, off the cars
	"""lane lines: [ dict( u0, u1, knots [ ( u, v ) ], parts [ ( u0, u1, on, period, phase ) ], wide ) ]; on = 0 means solid"""
	H, W = thin.shape
	r = np.minimum( thin, 0.6 ).copy(); ok = valid.copy()
	for z in zb: a, b = int( ( z[ 0 ] - 1 ) / PX ), int( ( z[ 1 ] + 1 ) / PX ); r[ :, max( 0, a ):b ] = 0; ok[ :, max( 0, a ):b ] = False
	wn, stp = int( win / PX ), int( step / PX )
	# ---- stage 1: row profiles in windows along the road, their peaks ----
	cs = np.cumsum( np.pad( r, ( ( 0, 0 ), ( 1, 0 ) ) ), 1, dtype = np.float64 ); cn = np.cumsum( np.pad( ok, ( ( 0, 0 ), ( 1, 0 ) ) ), 1 )
	cands = [] # per window: [ ( row, strength ) ]
	centers = []
	for a in range( 0, max( 1, W - wn // 2 ), stp ):
		b = min( W, a + wn ); n = ( cn[ :, b ] - cn[ :, a ] ).astype( np.float32 )
		P = np.where( n > 0.3 * ( b - a ), ( cs[ :, b ] - cs[ :, a ] ) / np.maximum( n, 1 ), 0 ).astype( np.float32 )
		Ps = np.convolve( P, [ 0.25, 0.5, 0.25 ], 'same' )
		base = cv2.blur( Ps.reshape( -1, 1 ), ( 1, 31 ) ).ravel() # mean over 3 m across
		pk = []
		for i in range( 2, H - 2 ):
			if Ps[ i ] >= 0.035 and Ps[ i ] >= Ps[ i - 1 ] and Ps[ i ] > Ps[ i + 1 ] and Ps[ i ] > 2.2 * base[ i ]:
				w5 = Ps[ i - 2:i + 3 ]; pk.append( ( i + float( ( w5 * np.arange( -2, 3 ) ).sum() / w5.sum() ), float( Ps[ i ] ) ) )
		cands.append( pk ); centers.append( ( a + b ) / 2 )
	# ---- stage 2: link the peaks from window to window into tracks ----
	tracks = []; live = []
	for k, pk in enumerate( cands ):
		pk = sorted( pk, key = lambda p: -p[ 1 ] ); taken = set()
		for t in sorted( live, key = lambda t: -len( t[ 'p' ] ) ):
			kk, row = t[ 'p' ][ -1 ][ :2 ]
			slope = 0.0
			if len( t[ 'p' ] ) >= 3: k0, r0 = t[ 'p' ][ -3 ][ :2 ]; slope = ( row - r0 ) / ( kk - k0 )
			pred = row + slope * ( k - kk ); best = None
			for j, ( rw, s ) in enumerate( pk ):
				if j in taken: continue
				d = abs( rw - pred )
				if d < 3.5 and ( best is None or d < best[ 0 ] ): best = ( d, j )
			if best: taken.add( best[ 1 ] ); t[ 'p' ].append( ( k, pk[ best[ 1 ] ][ 0 ], pk[ best[ 1 ] ][ 1 ] ) )
		for j, ( rw, s ) in enumerate( pk ):
			if j not in taken: live.append( dict( p = [ ( k, rw, s ) ] ) )
		keep = []
		for t in live:
			if k - t[ 'p' ][ -1 ][ 0 ] > 3: tracks.append( t )
			else: keep.append( t )
		live = keep
	tracks += live
	out = []
	for t in tracks:
		if len( t[ 'p' ] ) < 4: continue
		ku = np.array( [ centers[ p[ 0 ] ] for p in t[ 'p' ] ] ); kr = np.array( [ p[ 1 ] for p in t[ 'p' ] ] )
		# ---- stage 3: where exactly the paint is along the track ----
		u0 = int( max( 0, ku[ 0 ] - wn ) ); u1 = int( min( W, ku[ -1 ] + wn ) )
		uu = np.arange( u0, u1 ); row = np.interp( uu, ku, kr )
		ri = np.clip( np.round( row ).astype( int ), 3, H - 4 )
		band = np.stack( [ r[ ri + d, uu ] for d in range( -3, 4 ) ] ) # 7 rows around the track
		val = band.max( 0 ); on = val > 0.11
		on = np.convolve( on, np.ones( 5 ), 'same' ) > 0 # close 0.4 m breaks
		on = ~( np.convolve( ~on, np.ones( 5 ), 'same' ) > 0 )
		rr = [ ( a, b ) for a, b in runs( on ) if b - a >= 6 ]
		if not rr: continue
		# refine the row: centroid of the band at the painted columns, in 4 m bins
		wsum = band.sum( 0 ) + 1e-9; cen = ri + ( band * np.arange( -3, 4 )[ :, None ] ).sum( 0 ) / wsum
		msk = np.zeros( len( uu ), bool )
		for a, b in rr: msk[ a:b ] = True
		bu, bv = [], []
		for a in range( 0, len( uu ), 80 ):
			m = msk[ a:a + 80 ]
			if m.sum() >= 8: bu.append( uu[ a:a + 80 ][ m ].mean() ); bv.append( np.median( cen[ a:a + 80 ][ m ] ) )
		if len( bu ) < 2: continue
		bu, bv = np.array( bu ), np.array( bv )
		# how wide the paint is across (a double line or a broad one against a plain 10 .. 15 cm line)
		wd = np.median( ( band[ :, msk ] > 0.5 * band[ :, msk ].max( 0 ) ).sum( 0 ) ) * PX
		# ---- solid stretches and dashed stretches ----
		parts = []; i = 0
		R = [ ( uu[ a ], uu[ b - 1 ] + 1 ) for a, b in rr ]
		# join long runs over a short break (a car, a shadow edge)
		J = []
		for a, b in R:
			if J and b - a >= 40 and J[ -1 ][ 1 ] - J[ -1 ][ 0 ] >= 40 and a - J[ -1 ][ 1 ] <= 60: J[ -1 ] = ( J[ -1 ][ 0 ], b )
			else: J.append( ( a, b ) )
		R = J
		while i < len( R ):
			a, b = R[ i ]
			if b - a >= 80: parts.append( ( a * PX, b * PX, 0, 0, 0 ) ); i += 1; continue
			# a group of dashes: short runs with gaps of at most 14 m
			j = i
			while j + 1 < len( R ) and R[ j + 1 ][ 1 ] - R[ j + 1 ][ 0 ] < 80 and R[ j + 1 ][ 0 ] - R[ j ][ 1 ] <= 140: j += 1
			grp = R[ i:j + 1 ]; i = j + 1
			if len( grp ) < 3: continue
			ln = np.array( [ q - p for p, q in grp ] ) * PX; stt = np.array( [ p for p, q in grp ] ) * PX
			on_len = float( np.median( ln ) )
			d = np.diff( stt ); per = float( np.median( d ) )
			if per < 1.5 or on_len / per > 0.85: 
				parts.append( ( grp[ 0 ][ 0 ] * PX, grp[ -1 ][ 1 ] * PX, 0, 0, 0 ) ); continue
			# the true period: gaps that are a multiple of it (a dash hidden by a car) count too
			mult = np.round( d / per ); good = ( mult >= 1 ) & ( np.abs( d - mult * per ) < 0.25 * per )
			if good.sum() >= 2: per = float( ( d[ good ] / mult[ good ] ).mean() )
			per = min( ( 4.0, 6.0, 8.0, 12.0 ), key = lambda c: abs( c - per ) ); on_len = min( per - 1, max( 1.0, round( on_len * 2 ) / 2 ) )
			if per == 4.0: on_len = 3.0 if on_len >= 2.0 else 1.0
			idx = np.round( ( stt - stt[ 0 ] ) / per ); phase = float( np.median( stt - idx * per ) )
			parts.append( ( grp[ 0 ][ 0 ] * PX, grp[ -1 ][ 1 ] * PX, on_len, per, phase ) )
		if not parts: continue
		tot = sum( p[ 1 ] - p[ 0 ] for p in parts )
		if tot < 12: continue
		out.append( dict( u0 = parts[ 0 ][ 0 ], u1 = parts[ -1 ][ 1 ], ku = bu * PX, kv = v[ 0 ] - bv * PX, parts = parts, wide = float( wd ), s = float( np.median( val[ msk ] ) ) ) )
	return out

def fitline( ku, kv, tol = 0.14, minlen = 30.0 ):
	"""v( u ) of a line as very few straight pieces: knots [ ( u, v ) ]. Lines are parallel to the road unless the photo clearly
	says otherwise: one constant when that fits within tol, else one sloping line, else pieces of at least minlen metres."""
	ku = np.asarray( ku, float ); kv = np.asarray( kv, float )
	if len( kv ) >= 5: kv = np.r_[ kv[ 0 ], [ np.median( kv[ i - 1:i + 2 ] ) for i in range( 1, len( kv ) - 1 ) ], kv[ -1 ] ]
	rms = lambda e: float( np.sqrt( np.mean( e * e ) ) )
	m = float( np.median( kv ) )
	if len( ku ) < 3 or rms( kv - m ) <= tol * 0.6 and np.abs( kv - m ).max() <= 2 * tol: return [ ( float( ku[ 0 ] ), m ), ( float( ku[ -1 ] ), m ) ]
	def fit( a, b ):
		A = np.stack( [ ku[ a:b + 1 ], np.ones( b - a + 1 ) ], 1 ); co = np.linalg.lstsq( A, kv[ a:b + 1 ], rcond = None )[ 0 ]; return co, A @ co - kv[ a:b + 1 ]
	def split( a, b ):
		co, e = fit( a, b )
		if rms( e ) <= tol * 0.6 and np.abs( e ).max() <= 2 * tol: return [ ( a, b, co ) ]
		# the best place to break: both halves long enough
		best = None
		for k in range( a + 2, b - 1 ):
			if ku[ k ] - ku[ a ] < minlen or ku[ b ] - ku[ k ] < minlen: continue
			e1 = fit( a, k )[ 1 ]; e2 = fit( k, b )[ 1 ]; c = float( ( e1 * e1 ).sum() + ( e2 * e2 ).sum() )
			if best is None or c < best[ 0 ]: best = ( c, k )
		if best is None or best[ 0 ] > 0.6 * float( ( e * e ).sum() ): return [ ( a, b, co ) ]
		return split( a, best[ 1 ] ) + split( best[ 1 ], b )
	segs = split( 0, len( ku ) - 1 ); kn = []
	for i, ( a, b, co ) in enumerate( segs ):
		ua = ku[ a ]
		if i == 0: kn.append( ( float( ua ), float( co[ 0 ] * ua + co[ 1 ] ) ) )
		else: pc = segs[ i - 1 ][ 2 ]; kn.append( ( float( ua ), float( ( co[ 0 ] * ua + co[ 1 ] + pc[ 0 ] * ua + pc[ 1 ] ) / 2 ) ) )
	a, b, co = segs[ -1 ]; kn.append( ( float( ku[ b ] ), float( co[ 0 ] * ku[ b ] + co[ 1 ] ) ) )
	return kn
