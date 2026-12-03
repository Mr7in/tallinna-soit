# Clean road axes for the paint planner (plan-paint.py).
# The street pieces of the map (one per way and chunk) are joined end to end into chains: one carriageway run, straight through
# junctions where two arms line up. Every chain gets a smooth axis: its points moved to the carriageway middle one by one
# (prepare-extra) wobble by decimetres, and paint drawn along that wobble looks hand drawn. The axis is a penalised fit
# (third differences: straight lines and steady curves cost nothing), then every stretch that is straight within 20 cm is
# made exactly straight.
import math, collections
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve
import citydata as C

def pieces( box = None, city = 'public/city' ):
	"""every car way piece once: dict( kind, width, lanes, oneway, type, surf, lanesF, tram, mark, pts Nx2, ys )"""
	out = []; seen = set()
	for cx, cy, d in C.chunks( city, box ):
		for w in d.get( 'w', [] ):
			X = w[ 11 ] if len( w ) > 11 and w[ 11 ] else None; f = w[ 7 ]
			if len( f ) < 4: continue
			key = ( f[ 0 ], f[ 1 ], f[ -2 ], f[ -1 ], len( f ) )
			if key in seen: continue
			seen.add( key )
			out.append( dict( kind = w[ 0 ], width = w[ 1 ], lanes = w[ 2 ] or 1, oneway = w[ 3 ], type = w[ 4 ], surf = w[ 6 ], lanesF = ( w[ 8 ] or 0 ) if len( w ) > 8 else 0,
				tram = w[ 10 ] if len( w ) > 10 else 0, mark = X[ 0 ] if X else 0, X = X, pts = np.array( f, float ).reshape( -1, 2 ), ys = np.array( w[ 9 ], float ) if len( w ) > 9 and w[ 9 ] else None ) )
	return out

def chains( P, use = lambda p: p[ 'mark' ] and not p[ 'surf' ] ):
	"""joins pieces into chains: list of [ ( piece index, reversed ) ... ]"""
	ends = collections.defaultdict( list ) # node -> [ ( piece, end 0/1 ) ]
	nk = lambda q: ( round( q[ 0 ], 2 ), round( q[ 1 ], 2 ) )
	for i, p in enumerate( P ):
		if not use( p ): continue
		ends[ nk( p[ 'pts' ][ 0 ] ) ].append( ( i, 0 ) ); ends[ nk( p[ 'pts' ][ -1 ] ) ].append( ( i, 1 ) )
	def outdir( i, e ):
		q = P[ i ][ 'pts' ]; a = q[ 0 ] if e == 0 else q[ -1 ]
		# direction leaving the node along the piece, measured over about 8 m
		acc = 0; k = 1
		seq = q if e == 0 else q[ ::-1 ]
		while k < len( seq ) - 1 and np.linalg.norm( seq[ k ] - a ) < 8: k += 1
		v = seq[ k ] - a; return v / ( np.linalg.norm( v ) + 1e-9 )
	link = {} # ( piece, end ) -> ( piece, end )
	for node, L in ends.items():
		if len( L ) < 2: continue
		cand = []
		for a in range( len( L ) ):
			for b in range( a + 1, len( L ) ):
				( i, ei ), ( j, ej ) = L[ a ], L[ b ]
				if i == j: continue
				d = float( np.dot( outdir( i, ei ), outdir( j, ej ) ) ) # -1 = straight on
				pi, pj = P[ i ], P[ j ]
				# two one-way pieces must run the same way through the node
				if pi[ 'oneway' ] and pj[ 'oneway' ] and ei == ej: continue
				pen = 0.0 if ( pi[ 'kind' ], pi[ 'oneway' ] ) == ( pj[ 'kind' ], pj[ 'oneway' ] ) else 0.15
				pen += min( 0.2, abs( pi[ 'width' ] - pj[ 'width' ] ) * 0.02 )
				lim = -math.cos( math.radians( 50 if len( L ) == 2 else 28 ) )
				if d < lim: cand.append( ( d + pen, ( i, ei ), ( j, ej ) ) )
		for _, a, b in sorted( cand ):
			if a in link or b in link: continue
			link[ a ] = b; link[ b ] = a
	out = []; used = set()
	def walk( i, e ):
		# from piece i leaving through end e
		ch = []
		while True:
			if i in used: break
			used.add( i ); ch.append( ( i, e == 0 ) ) # leaving through end 0 means the piece is run backwards
			nx = link.get( ( i, e ) )
			if not nx: break
			i, e = nx[ 0 ], 1 - nx[ 1 ]
		return ch
	idx = [ i for i, p in enumerate( P ) if use( p ) ]
	# start at free ends first, then whatever is left (loops)
	for i in idx:
		for e in ( 0, 1 ):
			if i not in used and ( i, e ) not in link:
				out.append( walk( i, 1 - e ) )
	for i in idx:
		if i not in used: out.append( walk( i, 1 ) )
	return out

def polyline( P, ch ):
	"""the chain's raw points with, per point, the piece it came from: pts Nx2, own N (index into ch)"""
	pts = []; own = []
	for k, ( i, rev ) in enumerate( ch ):
		q = P[ i ][ 'pts' ][ ::-1 ] if rev else P[ i ][ 'pts' ]
		for j, a in enumerate( q ):
			if pts and np.linalg.norm( pts[ -1 ] - a ) < 0.02: own[ -1 ] = k if j else own[ -1 ]; continue
			pts.append( a ); own.append( k )
	return np.array( pts ), np.array( own )

def resample( pts, h = 1.0 ):
	d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
	n = max( 2, int( round( d[ -1 ] / h ) ) + 1 ); s = np.linspace( 0, d[ -1 ], n )
	return np.stack( [ np.interp( s, d, pts[ :, 0 ] ), np.interp( s, d, pts[ :, 1 ] ) ], 1 ), s, d

def smooth( q, L = 50.0, h = 1.0, maxdev = 0.9 ):
	"""penalised fit of the resampled axis q (step h): third differences, cut-off wavelength L, ends held"""
	n = len( q )
	if n < 8: return q.copy()
	lam = ( L / h / ( 2 * math.pi ) ) ** 6
	D = sparse.diags( [ -1, 3, -3, 1 ], [ 0, 1, 2, 3 ], shape = ( n - 3, n ) )
	R = lam * ( D.T @ D )
	w = np.ones( n ); w[ 0 ] = w[ -1 ] = 1e6; w[ 1 ] = w[ -2 ] = 30 # the ends stay where the junction is, and leave it in the piece's direction
	for it in range( 4 ):
		A = ( sparse.diags( w ) + R ).tocsc()
		out = np.stack( [ spsolve( A, w * q[ :, 0 ] ), spsolve( A, w * q[ :, 1 ] ) ], 1 )
		dev = np.linalg.norm( out - q, axis = 1 )
		bad = dev > maxdev
		if not bad.any(): break
		# hold the fit closer where it left the carriageway middle by too much (a real bend sharper than the cut-off)
		k = np.convolve( bad.astype( float ), np.ones( 9 ), 'same' ) > 0
		w[ k ] *= 6
	return out

def straighten( p, tol = 0.2, minlen = 30, blend = 10 ):
	"""stretches of the axis that are straight within tol become exactly straight (blended in over `blend` points at each end)"""
	n = len( p ); out = p.copy(); i = 0; runs = []
	def dev( a, b ):
		v = p[ b ] - p[ a ]; l = np.linalg.norm( v ) + 1e-9; nrm = np.array( [ -v[ 1 ], v[ 0 ] ] ) / l
		return np.abs( ( p[ a:b + 1 ] - p[ a ] ) @ nrm ).max()
	while i < n - minlen:
		j = i + minlen
		if dev( i, min( j, n - 1 ) ) > tol: i += 3; continue
		# grow
		step = 16
		while step >= 1:
			while j + step < n and dev( i, j + step ) <= tol: j += step
			step //= 2
		runs.append( ( i, min( j, n - 1 ) ) ); i = j
	for a, b in runs:
		# least squares line through the run, then the run's points dropped onto it
		seg = p[ a:b + 1 ]; mu = seg.mean( 0 ); u, s, vt = np.linalg.svd( seg - mu, full_matrices = False ); d = vt[ 0 ]
		proj = mu + np.outer( ( seg - mu ) @ d, d )
		m = b - a + 1; t = np.ones( m ); B = min( blend, m // 3 )
		ramp = np.linspace( 0, 1, B + 2 )[ 1:-1 ]; ramp = ramp * ramp * ( 3 - 2 * ramp )
		if a > 0: t[ :B ] = ramp
		if b < n - 1: t[ m - B: ] = ramp[ ::-1 ]
		out[ a:b + 1 ] = seg + ( proj - seg ) * t[ :, None ]
	return out, runs

def axis( P, ch, L = 50.0 ):
	"""the chain's clean axis: dict( raw, own, q (1 m points), s, piece (index into ch per point) )"""
	raw, own = polyline( P, ch )
	q, s, d = resample( raw )
	if len( q ) >= 8:
		sm = smooth( q, L )
		sm, runs = straighten( sm )
	else: sm, runs = q.copy(), []
	# which piece each axis point belongs to
	k = np.clip( np.searchsorted( d, s, 'right' ) - 1, 0, len( own ) - 1 )
	return dict( raw = raw, q = sm, s = s, piece = own[ np.minimum( k + 1, len( own ) - 1 ) ], runs = runs, rs = q )
