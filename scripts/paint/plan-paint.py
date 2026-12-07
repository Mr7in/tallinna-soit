# The road paint of the whole map, planned once and drawn by the game as it is (src/paint.js, roads.js).
#
# Why: paint traced from the aerial photo pixel by pixel came out squiggly, and paint computed way by way from OSM tags
# jumped sideways where one way met the next. Here every painted carriageway run (a chain of ways, axes.py) gets one
# smooth axis, the 10 cm orthophoto is unrolled along it (strip.py) and read row by row (detect.py): a line is "this far
# left of the axis, from here to there, solid or dashed like so". The line is then drawn again from those few numbers
# along the smooth axis. So the photo decides WHERE the paint is and the axis decides its SHAPE: straight where the
# street is straight, one clean curve where it bends, parallel lanes, nothing hand drawn.
# Where there is no photo (outside the urban sheets) or the photo shows too little (trees, worn paint), the lines are
# computed from the lanes of the ways, on the same axis. Lines never lie on top of each other (one grid for the whole
# map), and computed lines stop where another painted carriageway crosses.
#
#   OF=<folder of NNNEEE.tif sheets> python3 scripts/paint/plan-paint.py [E0 N0 E1 N1]     -> public/paint/q_<Ekm>_<Nkm>.json
#   DEBUG=out.jpg python3 scripts/paint/plan-paint.py E N SIZE                              -> the plan drawn over the photo
import json, os, sys, math, collections, multiprocessing as mp, time
import numpy as np, cv2
from scipy.spatial import cKDTree
sys.path.insert( 0, os.path.dirname( os.path.abspath( __file__ ) ) )
import citydata as C, axes as A, strip as ST, detect as D

OF = os.environ.get( 'OF', '.cache/of' )
CH = 250; GE, GN = 40500, 5993000
args = [ float( a ) for a in sys.argv[ 1: ] ]
DEBUG = os.environ.get( 'DEBUG' ); PROBE = os.environ.get( 'PROBE' ); FAINT = float( os.environ.get( 'FAINT', 3.3 ) )
if DEBUG: E_, N_, S_ = args; BOX = ( E_ - S_ / 2 - 150, N_ - S_ / 2 - 150, E_ + S_ / 2 + 150, N_ + S_ / 2 + 150 ); LOAD = ( BOX[ 0 ] - 1200, BOX[ 1 ] - 1200, BOX[ 2 ] + 1200, BOX[ 3 ] + 1200 )
elif len( args ) == 4: BOX = tuple( args ); LOAD = ( BOX[ 0 ] - 1500, BOX[ 1 ] - 1500, BOX[ 2 ] + 1500, BOX[ 3 ] + 1500 )
else: BOX = None; LOAD = None

# ---------------- the map ----------------
t0 = time.time()
RAW = list( C.chunks( box = LOAD ) )
P = A.pieces( box = LOAD ) if False else None
def _pieces():
	out = []; seen = set()
	for cx, cy, d in RAW:
		for w in d.get( 'w', [] ):
			X = w[ 11 ] if len( w ) > 11 and w[ 11 ] else None; f = w[ 7 ]
			if len( f ) < 4: continue
			key = ( f[ 0 ], f[ 1 ], f[ -2 ], f[ -1 ], len( f ) )
			if key in seen: continue
			seen.add( key )
			out.append( dict( kind = w[ 0 ], width = w[ 1 ], lanes = w[ 2 ] or 1, oneway = w[ 3 ], type = w[ 4 ], surf = w[ 6 ], lanesF = ( w[ 8 ] or 0 ) if len( w ) > 8 else 0,
				tram = w[ 10 ] if len( w ) > 10 else 0, mark = X[ 0 ] if X else 0, pts = np.array( f, float ).reshape( -1, 2 ), ys = np.array( w[ 9 ], float ) if len( w ) > 9 and w[ 9 ] else None ) )
	return out
P = _pieces()
CHAINS = A.chains( P, lambda p: p[ 'mark' ] and not p[ 'surf' ] and p[ 'width' ] >= 4.6 )
# Bridge decks: the photo shows the deck, not the street under it. Samples of every deck piece (2 m apart) with its half width
# and height; a chain point that lies under a deck (2.5 m or more below it) is not read from the photo. Tunnels neither.
def _decks():
	X, H, Y, I = [], [], [], []
	for i, p in enumerate( P ):
		if p[ 'type' ] != 1 or p[ 'ys' ] is None or len( p[ 'ys' ] ) != len( p[ 'pts' ] ): continue
		q = p[ 'pts' ]; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( q, axis = 0 ), axis = 1 ) ) ]
		s_ = np.arange( 0, d[ -1 ] + 1e-6, 2.0 )
		X.append( np.stack( [ np.interp( s_, d, q[ :, 0 ] ), np.interp( s_, d, q[ :, 1 ] ) ], 1 ) ); Y.append( np.interp( s_, d, p[ 'ys' ] ) ); H.append( np.full( len( s_ ), p[ 'width' ] / 2 ) ); I.append( np.full( len( s_ ), i ) )
	if not X: return None
	X = np.vstack( X ); return X, np.concatenate( H ), np.concatenate( Y ), np.concatenate( I ), cKDTree( X )
DECKS = _decks()
def hidden( ax, ch ):
	"""per axis point: True where the photo cannot show this carriageway (a tunnel, or a deck above it)"""
	q = ax[ 'q' ]; n = len( q ); out = np.zeros( n, bool ); own = set( i for i, r in ch ); y = np.full( n, np.nan )
	for k, ( pi, rev ) in enumerate( ch ):
		m = np.flatnonzero( ax[ 'piece' ] == k ); p = P[ pi ]
		if not len( m ): continue
		# a tunnel, and a bridge deck itself: the orthophoto is not a true orthophoto, a deck 8 .. 12 m up is drawn leaning
		# 1 .. 3 m off its place with its parapets' shadows on it, and lines read off it came out skewed and broken
		# (Ülemiste, 7 Dec 2026). On a deck the lanes are computed, straight and parallel to the deck's own axis
		if p[ 'type' ] in ( 1, 2 ): out[ m ] = True
		if p[ 'ys' ] is not None and len( p[ 'ys' ] ) == len( p[ 'pts' ] ):
			j = cKDTree( p[ 'pts' ] ).query( q[ m ] )[ 1 ]; y[ m ] = p[ 'ys' ][ j ]
	if DECKS is not None:
		X, H, Y, I, T = DECKS
		for i, nb in enumerate( T.query_ball_point( q, 16.0 ) ):
			if not nb or out[ i ] or y[ i ] != y[ i ]: continue
			nb = np.array( nb ); d = np.linalg.norm( X[ nb ] - q[ i ], axis = 1 )
			out[ i ] = bool( ( ( d < H[ nb ] + 0.5 ) & ( Y[ nb ] > y[ i ] + 2.5 ) & ~np.isin( I[ nb ], list( own ) ) ).any() )
	return out

# carriageway polygons of the base map, by chunk
AREAS = collections.defaultdict( list )
for cx, cy, d in RAW:
	for a in d.get( 'a', [] ):
		if a[ 0 ] == 4: AREAS[ ( cx, cy ) ].append( np.array( a[ 1 ], float ).reshape( -1, 2 ) )
def areas_near( q, pad = 40 ):
	out = []; x0, z0 = q.min( 0 ) - pad; x1, z1 = q.max( 0 ) + pad
	for cx in range( int( ( x0 + C.OE - GE ) // CH ), int( ( x1 + C.OE - GE ) // CH ) + 1 ):
		for cy in range( int( ( C.ON - z1 - GN ) // CH ), int( ( C.ON - z0 - GN ) // CH ) + 1 ): out += AREAS.get( ( cx, cy ), [] )
	return out
print( len( P ), 'pieces,', len( CHAINS ), 'painted chains', round( time.time() - t0 ), 's', flush = True )

AX = [ None ] * len( CHAINS )
def chain_axis( ci ):
	ch = CHAINS[ ci ]; ax = A.axis( P, ch ); q = ax[ 'q' ]; n = len( q )
	pc = [ P[ ch[ k ][ 0 ] ] for k in ax[ 'piece' ] ]
	ax[ 'hw' ] = np.array( [ p[ 'width' ] / 2 for p in pc ] ); ax[ 'pk' ] = ax[ 'piece' ]
	ax[ 't' ], ax[ 'n' ] = ST.frame( q )
	return ax

def at( ax, u, v ):
	"""world points of strip positions (u metres along the 1 m axis points, v left of it)"""
	q = ax[ 'q' ]; n = len( q ); u = np.clip( np.asarray( u, float ), 0, n - 1 ); i = np.minimum( u.astype( int ), n - 2 ); f = u - i
	c = q[ i ] * ( 1 - f )[ :, None ] + q[ i + 1 ] * f[ :, None ]; nn = ax[ 'n' ][ i ] * ( 1 - f )[ :, None ] + ax[ 'n' ][ i + 1 ] * f[ :, None ]
	nn /= np.linalg.norm( nn, axis = 1 )[ :, None ] + 1e-12
	return c + nn * np.asarray( v, float )[ :, None ]

# ---------------- computed lanes (no photo) ----------------
def laneW( W, n ): l = W / max( 1, n ); return 3.6 if l > 3.9 else l
def lanes_by_width( W, n, f, oneway ):
	if oneway or W < 9 or n < 2: return n, f
	m = max( 2, round( W / 3.5 ) ); fw = f if f > 0 else n // 2; bw = n - fw
	g = ( ( m + 1 ) // 2 if fw >= bw else ( m - 1 ) // 2 ) if m % 2 else m // 2
	return m, g
def lane_lines( p ):
	"""[ ( offset, type ) ]: 0 lane line, 1 dashed centre, 2 solid centre, 3 double solid, 4 edge line"""
	W = p[ 'width' ]; n, f = lanes_by_width( W, max( 1, p[ 'lanes' ] ), p[ 'lanesF' ], p[ 'oneway' ] ); hw = W / 2; out = []
	lw = laneW( W, n )
	if p[ 'oneway' ]: out += [ ( hw - lw * k, 0 ) for k in range( 1, n ) ]
	elif n >= 2:
		mid = 0.0
		if 0 < f < n:
			mid = -hw + W / n * f
			out += [ ( mid - lw * k, 0 ) for k in range( 1, f ) ] + [ ( mid + lw * k, 0 ) for k in range( 1, n - f ) ]
		else:
			per = max( 1, n // 2 ); lh = laneW( hw, per )
			for k in range( 1, per ): out += [ ( -lh * k, 0 ), ( lh * k, 0 ) ]
		out.append( ( mid, 3 if n >= 4 else 2 if n == 3 else 1 ) )
	if p[ 'mark' ] == 2: out += [ ( hw - 0.3, 4 ), ( -hw + 0.3, 4 ) ]
	return out

# ---------------- one chain ----------------
ORTHO = None
def have_photo( q ):
	for p in q[ ::60 ]:
		if os.path.exists( f'{OF}/{int( ( C.ON - p[ 1 ] ) // 1000 ) - 6000}{int( ( p[ 0 ] + C.OE ) // 1000 )}.tif' ): return True
	return False

def smooth_v( u, kn ):
	"""v at the positions u from the knots, the corners rounded over about 12 m"""
	ku = [ k[ 0 ] for k in kn ]; kv = [ k[ 1 ] for k in kn ]
	if len( kn ) <= 2 and kv[ 0 ] == kv[ -1 ]: return np.full( len( u ), kv[ 0 ] )
	uu = np.arange( math.floor( u[ 0 ] ) - 8, math.ceil( u[ -1 ] ) + 9, 0.5 ); vv = np.interp( uu, ku, kv )
	if len( kn ) > 2: vv = np.convolve( np.pad( vv, 12, 'edge' ), np.ones( 25 ) / 25, 'valid' )
	return np.interp( u, uu, vv )

def do_chain( ci ):
	global ORTHO
	ax = chain_axis( ci ); q = ax[ 'q' ]; n = len( q ); L = n - 1; ch = CHAINS[ ci ]
	res = dict( ci = ci, lines = [], quads = [], seen = 0.0 )
	if L < 6: return res
	if BOX is not None:
		e = q[ :, 0 ] + C.OE; nn = C.ON - q[ :, 1 ]
		if e.max() < BOX[ 0 ] - 60 or e.min() > BOX[ 2 ] + 60 or nn.max() < BOX[ 1 ] - 60 or nn.min() > BOX[ 3 ] + 60: return res
	kind = min( P[ i ][ 'kind' ] for i, r in ch ); hwm = float( ax[ 'hw' ].max() )
	# long chains (a motorway runs for 30 km) are read in sections of 1.2 km that overlap by 40 m: the strips stay small, and
	# what both sections find in the overlap is one line after the tidying
	full = ax; cov = np.zeros( n ); clr = np.zeros( n ); seen_n = 0; hid = hidden( full, ch )
	for a0 in ( range( 0, max( 1, L - 80 ), 1200 ) if have_photo( q ) else [] ):
		b0 = min( n, a0 + 1241 )
		if n - b0 < 120: b0 = n
		ax = dict( q = full[ 'q' ][ a0:b0 ], n = full[ 'n' ][ a0:b0 ], t = full[ 't' ][ a0:b0 ], hw = full[ 'hw' ][ a0:b0 ] ); q = ax[ 'q' ]; ns = len( q )
		if ORTHO is None: ORTHO = ST.Ortho( OF )
		half = min( 16.0, float( ax[ 'hw' ].max() ) + 2.0 )
		ar = areas_near( q )
		G, S, K, M = ST.unroll( ORTHO, q, half, ar if ar else None )
		if K.any():
			hwc = np.interp( np.arange( G.shape[ 1 ] ) * ST.PX, np.arange( ns ), ax[ 'hw' ] )
			thin, broad, cross, valid, v, edge, car = D.response( G, K, M, hwc )
			# where the photo shows the carriageway clearly (grey asphalt, not tree crowns, deep shadow or cars), what it shows
			# is the truth: no lines seen there means none are painted, and none are computed (Martin, 7 Dec 2026)
			nv = valid.sum( 0 ).astype( np.float32 )
			grey = valid & ( S < 60 ) & ( G > 45 ) & ~car
			cl = np.where( nv >= 20, grey.sum( 0 ) / np.maximum( nv, 1 ), 0 )
			kw = max( 1, min( 100, len( cl ) ) ); cl = np.convolve( cl, np.ones( kw ) / kw, 'same' ) >= 0.75
			# ... and only where the photo shows no faint paint either: worn lines too weak for the detector still make a row
			# that stands out of the asphalt over 20 m (a light, sun-bleached carriageway kept its lanes that way)
			rr = np.where( edge, np.minimum( thin, 0.6 ), 0 ).astype( np.float32 ); okm = edge.astype( np.float32 )
			cs_ = np.cumsum( np.pad( rr, ( ( 0, 0 ), ( 1, 0 ) ) ), 1, dtype = np.float64 ); cn_ = np.cumsum( np.pad( okm, ( ( 0, 0 ), ( 1, 0 ) ) ), 1 )
			Wc = rr.shape[ 1 ]; faint = np.zeros( Wc, bool )
			for a1 in range( 0, max( 1, Wc - 100 ), 100 ):
				b1 = min( Wc, a1 + 200 ); nn_ = cn_[ :, b1 ] - cn_[ :, a1 ]
				Pr = np.where( nn_ > 0.3 * ( b1 - a1 ), ( cs_[ :, b1 ] - cs_[ :, a1 ] ) / np.maximum( nn_, 1 ), np.nan )
				if np.isfinite( Pr ).sum() < 20: continue
				Ps_ = np.convolve( np.nan_to_num( Pr ), [ 0.25, 0.5, 0.25 ], 'same' ); base_ = np.nanmedian( Pr ) + 0.004
				m_ = np.isfinite( Pr ); sc = float( ( Ps_[ m_ ] / base_ ).max() )
				if PROBE: qq = q[ min( len( q ) - 1, ( a1 + 100 ) // 10 ) ]; print( 'PROBE', ci, round( float( qq[ 0 ] ) ), round( float( qq[ 1 ] ) ), round( sc, 2 ), round( float( np.nanmax( Ps_ ) ), 4 ), round( float( base_ ), 4 ), flush = True )
				if sc >= FAINT and float( np.nanmax( Ps_ ) ) >= 0.02: faint[ a1:b1 ] = True
			cl &= ~faint
			for uu in range( ns ):
				c0, c1 = int( uu / ST.PX ), min( G.shape[ 1 ], int( ( uu + 1 ) / ST.PX ) )
				if c1 > c0 and cl[ c0:c1 ].all() and not hid[ a0 + uu ]: clr[ a0 + uu ] = 1
			zb = D.zebras( broad, thin, valid, v ); sl = D.stoplines( cross, valid, v, zb )
			unseen = lambda u: bool( hid[ a0 + min( ns - 1, max( 0, int( round( u ) ) ) ) ] )
			zb = [ z for z in zb if not unseen( ( z[ 0 ] + z[ 1 ] ) / 2 ) ]; sl = [ z for z in sl if not unseen( z[ 0 ] ) ]
			det = D.lines( thin, edge, v, zb )
			# zebra crossings: even stripes over the span the photo shows, as long as the photo shows them
			for u0, u1, cs, sw in zb:
				cs = sorted( cs ); pitch = float( np.median( np.diff( cs ) ) ); m = int( round( ( cs[ -1 ] - cs[ 0 ] ) / pitch ) ) + 1
				pitch = ( cs[ -1 ] - cs[ 0 ] ) / max( 1, m - 1 ); swd = min( 0.55, max( 0.4, sw ) )
				ua, ub = u0 + 0.1, u1 - 0.1
				if ub - ua < 2.5: mid = ( ua + ub ) / 2; ua, ub = mid - 1.25, mid + 1.25
				for k in range( m ):
					c = cs[ 0 ] + k * pitch
					res[ 'quads' ].append( at( ax, [ ua, ub, ub, ua ], [ c - swd / 2, c - swd / 2, c + swd / 2, c + swd / 2 ] ) )
			for u, v0, v1 in sl: res[ 'quads' ].append( at( ax, [ u - 0.2, u + 0.2, u + 0.2, u - 0.2 ], [ v0, v0, v1, v1 ] ) )
			# a queue of cars hides the paint and their roofs fake it: where cars fill more than a fifth of the carriageway over
			# 20 m the photo is not trusted and the lanes are computed
			cf = ( car & valid ).sum( 0 ) / np.maximum( valid.sum( 0 ), 1 ); cf = np.convolve( cf, np.ones( 200 ) / 200, 'same' )
			blocked = [ ( a * ST.PX - 2, b * ST.PX + 2 ) for a, b in D.runs( cf > 0.2 ) ] + [ ( a - 3.0, b + 3.0 ) for a, b in D.runs( hid[ a0:b0 ] ) ]
			for l in det:
				parts = []
				for a, b, on, per, ph in l[ 'parts' ]:
					segs = [ ( a, b ) ]
					for z0, z1 in blocked:
						nx = []
						for s0, s1 in segs:
							if z1 <= s0 or z0 >= s1: nx.append( ( s0, s1 ) ); continue
							if z0 - s0 > 8: nx.append( ( s0, z0 ) )
							if s1 - z1 > 8: nx.append( ( z1, s1 ) )
						segs = nx
					parts += [ ( s0, s1, on, per, ph ) for s0, s1 in segs ]
				l[ 'parts' ] = parts
			# where along the chain the photo gave lines: there the computed ones are not needed
			for l in det:
				for p in l[ 'parts' ]: cov[ a0 + int( p[ 0 ] ):a0 + int( p[ 1 ] ) + 1 ] = 1
			for z0, z1 in blocked: cov[ a0 + max( 0, int( z0 ) ):a0 + int( z1 ) + 1 ] = 0
			zcut = [ ( z[ 0 ] - 0.4, z[ 1 ] + 0.4, min( z[ 2 ] ) - 1.2, max( z[ 2 ] ) + 1.2 ) for z in zb ]
			for l in det:
				kn = D.fitline( l[ 'ku' ], l[ 'kv' ] ); dbl = l[ 'wide' ] >= 0.34
				for a, b, on, per, ph in l[ 'parts' ]:
					# cut out the zebra crossings the line runs through
					segs = [ ( a, b ) ]
					vm = float( np.interp( ( a + b ) / 2, [ k[ 0 ] for k in kn ], [ k[ 1 ] for k in kn ] ) )
					for z0, z1, w0, w1 in zcut:
						if not w0 <= vm <= w1: continue
						nx = []
						for s0, s1 in segs:
							if z1 <= s0 or z0 >= s1: nx.append( ( s0, s1 ) ); continue
							if z0 - s0 > 1: nx.append( ( s0, z0 ) )
							if s1 - z1 > 1: nx.append( ( z1, s1 ) )
						segs = nx
					for s0, s1 in segs:
						u = np.unique( np.r_[ np.arange( s0, s1, 0.5 ), s1 ] ); pts = at( ax, u, smooth_v( u, kn ) )
						vv = smooth_v( np.array( [ s0, s1 ], float ), kn )
						res[ 'lines' ].append( dict( pts = pts, w = 0.1 if dbl and not on else 0.15 if kind == 1 and not on else 0.12, on = on, per = per, ph = s0 - ph if on else 0, dbl = bool( dbl and not on ), src = 0, kind = kind, len = s1 - s0, ci = ci, str = min( 1.0, l[ 's' ] / 0.35 ), gu = ( a0 + s0, a0 + s1 ), gv = ( float( vv[ 0 ] ), float( vv[ 1 ] ) ) ) )
		if b0 >= n: break
	ax = full; q = ax[ 'q' ]
	use_photo = np.convolve( np.pad( cov, 30, 'edge' ), np.ones( 61 ) / 61, 'valid' ) >= 0.3
	use_photo &= ~hid # under a deck and on it the photo's lines stop 3 m short: the lanes are computed across (7 Dec 2026)
	# A street under a viaduct: the photo's lines on both sides are carried straight across the deck's shadow, so the lanes
	# under the bridge are the same lines as before and after it. Computed lanes there met the photo's with a side step and
	# bent the edge and median lines under the bridge (Pärnu mnt over Järvevana tee, 7 Dec 2026). Only spans under 90 m
	# that are not the chain's own deck; computed lanes fill such a span only when nothing could be carried across.
	own_deck = np.zeros( n, bool )
	for k, ( pi, rev ) in enumerate( ch ):
		if P[ pi ][ 'type' ] in ( 1, 2 ): own_deck[ full[ 'piece' ] == k ] = True
	PL = [ l for l in res[ 'lines' ] if l.get( 'ci' ) == ci and l.get( 'src' ) == 0 and 'gu' in l ]
	PL.sort( key = lambda l: l[ 'gu' ][ 0 ] )
	for l1 in PL:
		u0 = l1[ 'gu' ][ 1 ]; best = None
		for l2 in PL:
			u1 = l2[ 'gu' ][ 0 ]
			if not 1 < u1 - u0 < 90 or l2[ 'on' ] != l1[ 'on' ] or l2[ 'dbl' ] != l1[ 'dbl' ]: continue
			dv = abs( l2[ 'gv' ][ 0 ] - l1[ 'gv' ][ 1 ] )
			if dv > 0.7: continue
			a_, b_ = int( u0 ), min( n, int( u1 ) + 1 )
			if own_deck[ a_:b_ ].any(): continue
			# the gap must be one the photo could not see (deck above, its shadow, trees, cars), not a clear bare stretch
			if not hid[ a_:b_ ].any() and clr[ a_:b_ ].mean() > 0.3: continue
			# another photo line of the same chain inside the gap at that offset: the lines are not one line
			if any( l3 is not l1 and l3 is not l2 and l3[ 'gu' ][ 0 ] < u1 and l3[ 'gu' ][ 1 ] > u0 and abs( l3[ 'gv' ][ 0 ] - l1[ 'gv' ][ 1 ] ) < 1.2 for l3 in PL ): continue
			# and in the world the two must lie on one straight line (a chain can change carriageway under a bridge)
			p1 = np.asarray( l1[ 'pts' ][ -1 ] ); p2 = np.asarray( l2[ 'pts' ][ 0 ] )
			d1 = p1 - np.asarray( l1[ 'pts' ][ max( 0, len( l1[ 'pts' ] ) - 9 ) ] ); d2 = np.asarray( l2[ 'pts' ][ min( len( l2[ 'pts' ] ) - 1, 8 ) ] ) - p2
			if np.linalg.norm( d1 ) < 1 or np.linalg.norm( d2 ) < 1: continue
			d1 = d1 / np.linalg.norm( d1 ); d2 = d2 / np.linalg.norm( d2 ); g_ = p2 - p1
			uu = np.unique( np.r_[ np.arange( u0, u1, 0.5 ), u1 ] ); vv = np.interp( uu, [ u0, u1 ], [ l1[ 'gv' ][ 1 ], l2[ 'gv' ][ 0 ] ] ); bp = at( full, uu, vv )
			if len( bp ) < 3: continue
			b0 = bp[ min( 6, len( bp ) - 1 ) ] - bp[ 0 ]; b1 = bp[ -1 ] - bp[ max( 0, len( bp ) - 7 ) ]
			b0 = b0 / ( np.linalg.norm( b0 ) + 1e-9 ); b1 = b1 / ( np.linalg.norm( b1 ) + 1e-9 )
			# it leaves the first line and meets the second one in their own directions (within 4 deg), 0.6 m off at most
			if float( b0 @ d1 ) < 0.9975 or float( b1 @ d2 ) < 0.9975 or np.linalg.norm( bp[ 0 ] - p1 ) > 0.6 or np.linalg.norm( bp[ -1 ] - p2 ) > 0.6: continue
			key = ( u1 - u0 ) + 20 * dv
			if best is None or key < best[ 0 ]: best = ( key, l2 )
		if best is None: continue
		l2 = best[ 1 ]; u1 = l2[ 'gu' ][ 0 ]
		u = np.unique( np.r_[ np.arange( u0, u1, 0.5 ), u1 ] ); v = np.interp( u, [ u0, u1 ], [ l1[ 'gv' ][ 1 ], l2[ 'gv' ][ 0 ] ] )
		res[ 'lines' ].append( dict( l1, pts = at( full, u, v ), ph = ( l1[ 'ph' ] + ( u0 - l1[ 'gu' ][ 0 ] ) ) if l1[ 'on' ] else 0, len = u1 - u0, gu = ( u0, u1 ), gv = ( l1[ 'gv' ][ 1 ], l2[ 'gv' ][ 0 ] ), bridged = 1 ) )
		use_photo[ int( u0 ):min( n, int( u1 ) + 1 ) ] = True
	# computed lines only where the photo cannot tell: trees, cars, a deck or tunnel above, no sheet. A clear, bare road stays bare.
	if not os.environ.get( 'COMPUTE_ALL' ):
		clear = np.convolve( np.pad( clr, 10, 'edge' ), np.ones( 21 ) / 21, 'valid' ) >= 0.6
		use_photo = use_photo | clear
		# a car or two on a bare road: a short gap in the clear photo is not a reason to paint 10 m of lanes round them.
		# Short computed stretches only where the photo has lines next to them (or a deck / tunnel needs them)
		lined = np.convolve( np.pad( cov, 12, 'edge' ), np.ones( 25 ), 'valid' ) > 0
		for a_, b_ in D.runs( ~use_photo ):
			if b_ - a_ >= 40 or hid[ a_:b_ ].any(): continue
			if not ( ( a_ > 0 and lined[ a_ - 1 ] ) or ( b_ < n and lined[ b_ ] ) ): use_photo[ a_:b_ ] = True
	res[ 'clear' ] = float( clr.sum() )
	# ---- computed lines where the photo gave none ----
	if not use_photo.all():
		u = np.arange( n, dtype = float )
		for k, ( pi, rev ) in enumerate( ch ):
			idx = np.flatnonzero( ( ax[ 'pk' ] == k ) & ~use_photo )
			if len( idx ) < 4: continue
			p = P[ pi ]
			for a, b in D.runs( np.r_[ np.diff( idx ) == 1, False ] | np.r_[ False, np.diff( idx ) == 1 ] ):
				ii = idx[ a:b ]
				for off, t in lane_lines( p ):
					o = -off if rev else off
					res[ 'lines' ].append( dict( pts = at( ax, ii.astype( float ), np.full( len( ii ), o ) ), w = 0.15 if p[ 'mark' ] == 2 else 0.12, on = 0 if t >= 2 else ( 3.0 if p[ 'mark' ] == 2 else 1.0 ), per = 12.0 if p[ 'mark' ] == 2 else 4.0, ph = float( ii[ 0 ] ), dbl = t == 3, src = 1, kind = kind, len = float( len( ii ) ), t = t, ci = ci, lvl = p[ 'type' ] if p[ 'type' ] in ( 1, 2 ) else 0 ) )
	return res

# ---------------- everything, then tidy ----------------
def main():
	todo = list( range( len( CHAINS ) ) )
	J = int( os.environ.get( 'J', 2 ) ); out = []; t1 = time.time()
	if J > 1 and not DEBUG:
		with mp.Pool( J ) as pool:
			for k, r in enumerate( pool.imap_unordered( do_chain, todo, chunksize = 4 ) ):
				out.append( r )
				if k % 200 == 0: print( k, '/', len( todo ), round( time.time() - t1 ), 's', flush = True )
	else: out = [ do_chain( ci ) for ci in todo ]
	out.sort( key = lambda r: r[ 'ci' ] )
	lines = [ l for r in out for l in r[ 'lines' ] ]; quads = [ qd for r in out for qd in r[ 'quads' ] ]
	print( len( lines ), 'lines', len( quads ), 'quads', round( time.time() - t1 ), 's', flush = True )
	# ---- computed lines stop where another painted carriageway crosses; the 20 m before that are solid ----
	comp = [ l for l in lines if l[ 'src' ] ]
	global AXT
	sx, st, sh, sc = [], [], [], []
	for ci in range( len( CHAINS ) ):
		ax = chain_axis( ci ); sx.append( ax[ 'q' ] ); st.append( ax[ 't' ] ); sh.append( ax[ 'hw' ] ); sc.append( np.full( len( ax[ 'q' ] ), ci ) )
	SX = np.vstack( sx ); STT = np.vstack( st ); SH = np.concatenate( sh ); SC = np.concatenate( sc ); tree = cKDTree( SX )
	AXT = ( SX, STT, SH, SC, tree )
	if comp:
		keep_lines = []
		for l in comp:
			pts = l[ 'pts' ]; tg = np.gradient( pts, axis = 0 ); tg /= np.linalg.norm( tg, axis = 1 )[ :, None ] + 1e-12
			cut = np.zeros( len( pts ), bool )
			for i, nb in enumerate( tree.query_ball_point( pts, 14.0 ) ):
				if not nb: continue
				nb = np.array( nb ); m = SC[ nb ] != l[ 'ci' ]
				if not m.any(): continue
				nb = nb[ m ]; d = np.linalg.norm( SX[ nb ] - pts[ i ], axis = 1 )
				cut[ i ] = bool( ( ( d <= SH[ nb ] + 0.2 ) & ( np.abs( STT[ nb ] @ tg[ i ] ) < 0.9 ) ).any() )
			if not cut.any(): keep_lines.append( l ); continue
			for a, b in D.runs( ~cut ):
				if b - a < 4: continue
				part = dict( l, pts = pts[ a:b ], ph = l[ 'ph' ] + a, len = float( b - a ) )
				if l[ 'on' ] and ( a > 0 or b < len( pts ) ) and l.get( 't', 0 ) in ( 0, 1 ):
					# solid for the last 20 m before the junction, dashed in between
					s0 = a + ( 20 if a > 0 else 0 ); s1 = b - ( 20 if b < len( pts ) else 0 )
					if s1 - s0 < 8: keep_lines.append( dict( part, on = 0 ) ); continue
					if a > 0: keep_lines.append( dict( part, pts = pts[ a:s0 + 1 ], on = 0, len = float( s0 - a ) ) )
					keep_lines.append( dict( part, pts = pts[ s0:s1 + 1 ], ph = l[ 'ph' ] + s0, len = float( s1 - s0 ) ) )
					if b < len( pts ): keep_lines.append( dict( part, pts = pts[ s1:b ], on = 0, len = float( b - s1 ) ) )
				else: keep_lines.append( part )
		lines = [ l for l in lines if not l[ 'src' ] ] + keep_lines
	# ---- every line belongs to one carriageway: where a line lies on another chain's carriageway that runs the same way and
	# is nearer to it (in half widths), that chain reads the line itself. Two carriageways side by side used to paint each
	# other's lines a second time, a little off ----
	# junction boxes of the map (`jb`: where the carriageways of the arms overlap): lines stop at the box, as on the street.
	# A box with one axis (a T or Y on a through road) lets the lines along that axis run on.
	JB = {}
	for cx, cy, d_ in RAW:
		for bx in d_.get( 'jb', [] ):
			na = int( bx[ 0 ] ); fl = np.array( bx[ 1 + na * 3: ], float ).reshape( -1, 2 )
			if len( fl ) >= 3: JB[ ( round( fl[ 0, 0 ], 1 ), round( fl[ 0, 1 ], 1 ), len( fl ) ) ] = ( [ bx[ 1 + k * 3 ] for k in range( na ) ], fl )
	JB = list( JB.values() ); jc = np.array( [ f.mean( 0 ) for a, f in JB ] ) if JB else np.zeros( ( 0, 2 ) ); jr = np.array( [ np.linalg.norm( f - f.mean( 0 ), axis = 1 ).max() for a, f in JB ] ) if JB else np.zeros( 0 )
	jt = cKDTree( jc ) if len( jc ) else None; JR = float( jr.max() ) if len( jr ) else 0
	def in_poly( pt, F ):
		x, z = pt[ :, 0 ][ :, None ], pt[ :, 1 ][ :, None ]; ax_, az = F[ :, 0 ][ None ], F[ :, 1 ][ None ]; bx_, bz = np.roll( F[ :, 0 ], 1 )[ None ], np.roll( F[ :, 1 ], 1 )[ None ]
		with np.errstate( divide = 'ignore', invalid = 'ignore' ): c = ( ( az > z ) != ( bz > z ) ) & ( x < ( bx_ - ax_ ) * ( z - az ) / ( bz - az ) + ax_ )
		return c.sum( 1 ) % 2 == 1
	def in_junction( sp, tg ):
		out = np.zeros( len( sp ), bool )
		if jt is None: return out
		for k in set( k for nb in jt.query_ball_point( sp[ ::4 ], JR + 3.0 ) for k in nb ):
			axs, F = JB[ k ]; c = F.mean( 0 ); G = c + ( F - c ) * ( 1 + 1.0 / max( 1.0, jr[ k ] ) ) # a metre of room around the box
			m = np.linalg.norm( sp - c, axis = 1 ) < jr[ k ] + 2
			if not m.any(): continue
			ins = np.zeros( len( sp ), bool ); ins[ m ] = in_poly( sp[ m ], G )
			if len( axs ) == 1: ins &= np.abs( tg @ np.array( [ math.sin( axs[ 0 ] ), math.cos( axs[ 0 ] ) ] ) ) <= 0.9
			out |= ins
		return out
	owned = []
	for l in lines:
		pts = l[ 'pts' ]; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
		if d[ -1 ] < 1.5: continue
		s = np.arange( 0, d[ -1 ] + 1e-9, 1.0 ); sp = np.stack( [ np.interp( s, d, pts[ :, 0 ] ), np.interp( s, d, pts[ :, 1 ] ) ], 1 )
		tg = np.gradient( sp, axis = 0 ); tg /= np.linalg.norm( tg, axis = 1 )[ :, None ] + 1e-12; cut = np.zeros( len( s ), bool )
		for i, nb in enumerate( tree.query_ball_point( sp, 17.0 ) ):
			if not nb: continue
			nb = np.array( nb ); dd = np.linalg.norm( SX[ nb ] - sp[ i ], axis = 1 ); own = SC[ nb ] == l[ 'ci' ]
			oth = ~own & ( np.abs( STT[ nb ] @ tg[ i ] ) > 0.9 ) & ( dd <= SH[ nb ] - 0.2 )
			if not oth.any(): continue
			ro = float( ( dd[ own ] / SH[ nb ][ own ] ).min() ) if own.any() else 9.0
			cut[ i ] = float( ( dd[ oth ] / SH[ nb ][ oth ] ).min() ) < ro - 0.05
		if l.get( 'lvl' ) != 1: cut |= in_junction( sp, tg ) # the junction boxes are on the ground: a deck over one keeps its lanes
		if not cut.any(): owned.append( l ); continue
		for a, b in D.runs( ~cut ):
			if s[ b - 1 ] - s[ a ] < 3: continue
			m = ( d > s[ a ] ) & ( d < s[ b - 1 ] )
			owned.append( dict( l, pts = np.vstack( [ sp[ a ], pts[ m ], sp[ b - 1 ] ] ), ph = l[ 'ph' ] + s[ a ], len = float( s[ b - 1 ] - s[ a ] ) ) )
	print( len( owned ), 'lines on their own carriageway', round( time.time() - t1 ), 's', flush = True )
	# ---- no two lines closer than a narrow lane: of two lines that run the same way within MINLAT of each other across the
	# road, the better one stays (photo before computed, then length x how clearly the photo shows it). Old paint ghosts,
	# rails, kerb shadows and the same line read twice all sat 0.5 .. 1.7 m beside a real line (198 of 1 340 km in v2) ----
	MINLAT = 2.5
	lines = owned; lines.sort( key = lambda l: ( l[ 'src' ], - l[ 'len' ] * l.get( 'str', 1.0 ) ) )
	PS, TS, LI, off = [], [], [], [ 0 ]
	for k, l in enumerate( lines ):
		pts = l[ 'pts' ]; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
		s = np.arange( 0, d[ -1 ] + 1e-9, 0.5 ); sp = np.stack( [ np.interp( s, d, pts[ :, 0 ] ), np.interp( s, d, pts[ :, 1 ] ) ], 1 )
		tg = np.gradient( sp, axis = 0 ) if len( sp ) > 1 else np.zeros_like( sp ); tg /= np.linalg.norm( tg, axis = 1 )[ :, None ] + 1e-12
		l[ '_d' ] = d; l[ '_s' ] = s; PS.append( sp ); TS.append( tg ); LI.append( np.full( len( s ), k ) ); off.append( off[ -1 ] + len( s ) )
	final = []
	if lines:
		PS = np.vstack( PS ); TS = np.vstack( TS ); LI = np.concatenate( LI )
		pr = cKDTree( PS ).query_pairs( MINLAT + 0.8, output_type = 'ndarray' ); i, j = pr[ :, 0 ], pr[ :, 1 ]
		m = LI[ i ] != LI[ j ]; i, j = i[ m ], j[ m ]
		rel = PS[ j ] - PS[ i ]; lon = np.abs( ( rel * TS[ i ] ).sum( 1 ) ); lat = np.abs( rel[ :, 0 ] * TS[ i ][ :, 1 ] - rel[ :, 1 ] * TS[ i ][ :, 0 ] )
		SRC = np.array( [ l[ 'src' ] for l in lines ] )
		m = ( np.abs( ( TS[ i ] * TS[ j ] ).sum( 1 ) ) > 0.93 ) & ( lon < 0.8 ) & ( lat < MINLAT + 0.6 ); i, j = i[ m ], j[ m ]; lat = lat[ m ]
		lo = np.where( LI[ i ] > LI[ j ], i, j ); hi = np.where( LI[ i ] > LI[ j ], j, i ) # lo: the sample of the lesser line
		# a computed line needs a whole lane's room beside a line the photo shows (its lanes are a guess, the photo's are not)
		m = lat < np.where( ( SRC[ LI[ lo ] ] == 1 ) & ( SRC[ LI[ hi ] ] == 0 ), MINLAT + 0.6, MINLAT ); lo, hi = lo[ m ], hi[ m ]
		o = np.argsort( LI[ lo ], kind = 'stable' ); lo, hi = lo[ o ], hi[ o ]; bnd = np.searchsorted( LI[ lo ], np.arange( len( lines ) + 1 ) )
		alive = np.ones( len( PS ), bool )
		for k, l in enumerate( lines ):
			n = off[ k + 1 ] - off[ k ]; dup = np.zeros( n, bool ); a, b = bnd[ k ], bnd[ k + 1 ]
			if b > a: np.logical_or.at( dup, lo[ a:b ] - off[ k ], alive[ hi[ a:b ] ] )
			s = l[ '_s' ]; d = l[ '_d' ]; pts = l[ 'pts' ]
			for a, b in D.runs( dup ):
				if ( b - a ) * 0.5 < 2.0 and a > 0 and b < n: dup[ a:b ] = False # the ends of two lines passing each other
			need = max( 6.0, 1.5 * l[ 'per' ] ) if l[ 'on' ] else 4.0
			for a, b in D.runs( ~dup ):
				if ( b - a ) * 0.5 < need: dup[ a:b ] = True
			alive[ off[ k ]:off[ k + 1 ] ] = ~dup
			for a, b in D.runs( ~dup ):
				mm = ( d > s[ a ] ) & ( d < s[ b - 1 ] ); sp = PS[ off[ k ]:off[ k + 1 ] ]
				final.append( dict( l, pts = np.vstack( [ sp[ a ], pts[ mm ], sp[ b - 1 ] ] ), ph = l[ 'ph' ] + s[ a ] ) )
	for l in final: l.pop( '_d', None ); l.pop( '_s', None )
	print( len( final ), 'lines after tidying', round( time.time() - t1 ), 's', flush = True )
	edges( final )
	arrows = place_arrows( final, quads )
	return final, quads, arrows

def edges( final ):
	"""a line along the carriageway edge gets wheel-track wear only on its inner side: flag 2 = none on the left, 4 = none on the right"""
	SX, STT, SH, SC, tree = AXT
	for l in final:
		l[ 'side' ] = 0; pts = l[ 'pts' ]
		if len( pts ) < 2: continue
		k = len( pts ) // 2; p = ( pts[ k - 1 ] + pts[ k ] ) / 2 if k else pts[ 0 ]; tg = pts[ min( k, len( pts ) - 1 ) ] - pts[ max( 0, k - 1 ) ]
		tg = tg / ( np.linalg.norm( tg ) + 1e-12 ); left = np.array( [ tg[ 1 ], - tg[ 0 ] ] )
		d, i = tree.query( p, k = 6 ); i = [ j for j, dd in zip( np.atleast_1d( i ), np.atleast_1d( d ) ) if dd < 20 and ( 'ci' not in l or SC[ j ] == l[ 'ci' ] ) ]
		if not i: continue
		j = i[ 0 ]; nrm = np.array( [ STT[ j ][ 1 ], - STT[ j ][ 0 ] ] ); v = float( ( p - SX[ j ] ) @ nrm ); hw = float( SH[ j ] )
		if abs( v ) < hw - 1.3: continue
		outward = nrm * np.sign( v ) # towards the kerb
		l[ 'side' ] = 2 if outward @ left > 0 else 4

def place_arrows( final, quads ):
	"""the map's lane arrows (OSM turn:lanes, `ar`), each moved to the middle of the lane it stands in, between the planned lines
	(or a line and the kerb), and turned along the road. An arrow with no lane, on a line, on a zebra or on another arrow goes."""
	SX, STT, SH, SC, tree = AXT
	LP, LT = [], []
	for l in final:
		pts = l[ 'pts' ]; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
		if d[ -1 ] < 0.5: continue
		ss = np.arange( 0, d[ -1 ] + 1e-9, 0.5 ); sp = np.stack( [ np.interp( ss, d, pts[ :, 0 ] ), np.interp( ss, d, pts[ :, 1 ] ) ], 1 )
		tg = np.gradient( sp, axis = 0 ) if len( sp ) > 1 else np.array( [ pts[ -1 ] - pts[ 0 ] ] ); tg /= np.linalg.norm( tg, axis = 1 )[ :, None ] + 1e-12
		LP.append( sp ); LT.append( tg )
	LP = np.vstack( LP ); LT = np.vstack( LT ); lt = cKDTree( LP )
	qt = cKDTree( np.array( [ q.mean( 0 ) for q in quads ] ) ) if quads else None
	out = []; placed = []; drop = collections.Counter()
	for cx, cy, d in RAW:
		AR = d.get( 'ar', [] )
		for k in range( 0, len( AR ), 6 ):
			x, z, y, yaw, m = AR[ k:k + 5 ]; p = np.array( [ x, z ] )
			dd, i = tree.query( p )
			if dd > 14: drop[ 'no road' ] += 1; continue
			t = STT[ i ].copy(); f = np.array( [ math.sin( yaw ), math.cos( yaw ) ] )
			if f @ t < 0: t = -t
			nrm = np.array( [ t[ 1 ], - t[ 0 ] ] ); vp = float( ( p - SX[ i ] ) @ nrm ); hw = float( SH[ i ] )
			V = [ - hw - vp, hw - vp ]
			for j in lt.query_ball_point( p, 9.0 ):
				dq = LP[ j ] - p
				if abs( dq @ t ) > 3 or abs( LT[ j ] @ t ) < 0.95: continue
				V.append( float( dq @ nrm ) )
			V = sorted( V ); W = [ V[ 0 ] ]
			for v in V[ 1: ]:
				if v - W[ -1 ] > 0.35: W.append( v )
			cs = [ ( a + b ) / 2 for a, b in zip( W, W[ 1: ] ) if 2.4 <= b - a <= 5.2 ]
			if not cs: drop[ 'no lane' ] += 1; continue
			c = min( cs, key = abs )
			if abs( c ) > 2.4: drop[ 'far' ] += 1; continue
			q = p + nrm * c
			body = q[ None, : ] + np.outer( np.arange( -2.2, 2.5, 0.4 ), t )
			if any( lt.query_ball_point( b, 0.75 ) for b in body ): drop[ 'on a line' ] += 1; continue
			if qt is not None and any( qt.query_ball_point( b, 2.2 ) for b in body[ ::3 ] ): drop[ 'on a zebra' ] += 1; continue
			if any( np.linalg.norm( q - r ) < 4.0 for r in placed[ -60: ] ): drop[ 'twice' ] += 1; continue
			placed.append( q )
			key = ( int( ( q[ 0 ] + C.OE - GE ) // CH ), int( ( C.ON - q[ 1 ] - GN ) // CH ) )
			out.append( ( key, q, math.atan2( t[ 0 ], t[ 1 ] ), int( m ) ) )
	print( len( out ), 'arrows placed, dropped', dict( drop ) )
	return out

def simplify( pts, tol = 0.02 ):
	if len( pts ) < 3: return pts
	return cv2.approxPolyDP( pts.astype( np.float32 ).reshape( -1, 1, 2 ), tol, False ).reshape( -1, 2 ).astype( float )

def clip_chunks( pts ):
	"""the polyline cut at the 250 m chunk borders: [ ( cx, cy, pts, distance of its first point along the line ) ]"""
	out = []; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
	# cut every segment at the grid lines it crosses
	P2 = [ pts[ 0 ] ]; D2 = [ 0.0 ]
	for i in range( len( pts ) - 1 ):
		a, b = pts[ i ], pts[ i + 1 ]; ts = []
		for ax_, org, sgn in ( ( 0, GE - C.OE, 1 ), ( 1, C.ON - GN, -1 ) ):
			lo, hi = sorted( ( a[ ax_ ], b[ ax_ ] ) )
			if hi - lo < 1e-9: continue
			k0 = math.ceil( ( sgn * ( lo if sgn > 0 else hi ) - sgn * org ) / CH - 1e-9 ) if False else None
			g0 = math.floor( ( lo - org ) / CH ) * CH + org
			g = g0
			while g <= hi:
				if lo < g < hi: ts.append( ( g - a[ ax_ ] ) / ( b[ ax_ ] - a[ ax_ ] ) )
				g += CH
		for t in sorted( ts ): P2.append( a + ( b - a ) * t ); D2.append( d[ i ] + ( d[ i + 1 ] - d[ i ] ) * t )
		P2.append( b ); D2.append( d[ i + 1 ] )
	P2 = np.array( P2 ); cur = None; run = []
	for i in range( len( P2 ) - 1 ):
		m = ( P2[ i ] + P2[ i + 1 ] ) / 2
		key = ( int( ( m[ 0 ] + C.OE - GE ) // CH ), int( ( C.ON - m[ 1 ] - GN ) // CH ) )
		if key != cur:
			if cur is not None and len( run ) > 1: out.append( ( cur, np.array( run ), s0 ) )
			cur = key; run = [ P2[ i ] ]; s0 = D2[ i ]
		run.append( P2[ i + 1 ] )
	if cur is not None and len( run ) > 1: out.append( ( cur, np.array( run ), s0 ) )
	return out

def write( final, quads, arrows ):
	cm = lambda a: [ int( round( float( x ) * 100 ) ) for x in np.asarray( a ).ravel() ]
	packs = collections.defaultdict( lambda: collections.defaultdict( lambda: { 'l': [], 'q': [] } ) )
	def chunk( key ):
		e0 = GE + key[ 0 ] * CH; n0 = GN + key[ 1 ] * CH
		return packs[ f'q_{e0 // 1000}_{n0 // 1000}' ][ f'{e0}_{n0}' ]
	inbox = lambda key: BOX is None or ( BOX[ 0 ] <= GE + key[ 0 ] * CH + 125 <= BOX[ 2 ] and BOX[ 1 ] <= GN + key[ 1 ] * CH + 125 <= BOX[ 3 ] )
	nl = 0
	for l in final:
		for key, pts, s0 in clip_chunks( simplify( l[ 'pts' ] ) ):
			if not inbox( key ) or len( pts ) < 2: continue
			per = l[ 'per' ] if l[ 'on' ] else 0
			ph = ( ( l[ 'ph' ] + s0 ) % per ) if per else 0
			chunk( key )[ 'l' ].append( [ int( round( l[ 'w' ] * 100 ) ), int( round( l[ 'on' ] * 100 ) ), int( round( per * 100 ) ), int( round( ph * 100 ) ), ( 1 if l[ 'dbl' ] else 0 ) | l.get( 'side', 0 ) | ( 16 if l.get( 'lvl' ) == 1 else 32 if l.get( 'lvl' ) == 2 else 0 ) ] + cm( pts ) ); nl += 1
	for qd in quads:
		m = qd.mean( 0 ); key = ( int( ( m[ 0 ] + C.OE - GE ) // CH ), int( ( C.ON - m[ 1 ] - GN ) // CH ) )
		if inbox( key ): chunk( key )[ 'q' ].append( cm( qd ) )
	for key, q, yaw, m in arrows:
		if inbox( key ): chunk( key ).setdefault( 'a', [] ).extend( cm( q ) + [ int( round( yaw * 1000 ) ), m ] )
	# zebra crossings and stop lines of the map (OSM) where the photo gave none: a crossing with no photo crossing within 9 m,
	# stop lines only where there is no photo at all
	qc = np.array( [ qd.mean( 0 ) for qd in quads ] ) if quads else np.zeros( ( 0, 2 ) ); qt = cKDTree( qc ) if len( qc ) else None
	zs = []; nz = 0
	for cx, cy, d in RAW:
		if not inbox( ( cx, cy ) ): continue
		X = d.get( 'x', [] )
		for k in range( 0, len( X ), 4 ):
			x, z, yaw, w = X[ k:k + 4 ]
			if any( math.hypot( x - a, z - b ) < 6 for a, b in zs[ -40: ] ): continue
			if qt is not None and qt.query_ball_point( [ x, z ], 9.0 ): continue
			zs.append( ( x, z ) ); ax_, az = math.sin( yaw ), math.cos( yaw ); n = max( 2, int( ( w - 0.6 ) // 1.0 ) ); nz += 1
			for s_ in range( n ):
				o = ( s_ - ( n - 1 ) / 2 ) * 1.0; mx, mz = x + az * o, z - ax_ * o
				chunk( ( cx, cy ) )[ 'q' ].append( cm( [ [ mx + ax_ * 2 + az * 0.25, mz + az * 2 - ax_ * 0.25 ], [ mx + ax_ * 2 - az * 0.25, mz + az * 2 + ax_ * 0.25 ], [ mx - ax_ * 2 - az * 0.25, mz - az * 2 + ax_ * 0.25 ], [ mx - ax_ * 2 + az * 0.25, mz - az * 2 - ax_ * 0.25 ] ] ) )
		SL = d.get( 'sl', [] )
		for k in range( 0, len( SL ), 5 ):
			x, z, y, yaw, hl = SL[ k:k + 5 ]
			if os.path.exists( f'{OF}/{int( ( C.ON - z ) // 1000 ) - 6000}{int( ( x + C.OE ) // 1000 )}.tif' ): continue
			ax_, az = math.sin( yaw ), math.cos( yaw ); qv = lambda u, v: [ x + ax_ * u + az * v, z + az * u - ax_ * v ]
			chunk( ( cx, cy ) )[ 'q' ].append( cm( [ qv( -0.2, -hl ), qv( 0.2, -hl ), qv( 0.2, hl ), qv( -0.2, hl ) ] ) )
	print( nz, 'map crossings added' )
	# the parked cars traced earlier (pilot packs p_*.json) stay with their chunks
	import glob
	for f in glob.glob( 'scripts/paint/cars/p_*.json' ):
		for key, c in json.load( open( f ) ).items():
			e0, n0 = map( int, key.split( '_' ) )
			if c.get( 'c' ) and inbox( ( ( e0 - GE ) // CH, ( n0 - GN ) // CH ) ): packs[ f'q_{e0 // 1000}_{n0 // 1000}' ][ key ][ 'c' ] = c[ 'c' ]
	os.makedirs( 'public/paint', exist_ok = True ); tot = 0
	for pk, Pk in packs.items():
		s = json.dumps( Pk, separators = ( ',', ':' ) ); open( f'public/paint/{pk}.json', 'w' ).write( s ); tot += len( s )
	if BOX is None: json.dump( { 'v': 2, 'packs': sorted( packs ) }, open( 'public/paint/index.json', 'w' ), separators = ( ',', ':' ) )
	print( nl, 'line pieces,', len( packs ), 'packs,', round( tot / 1e6, 1 ), 'MB' )

def debug( final, quads, arrows = () ):
	PXN = 2000; S = S_; x0, y1 = E_ - S / 2, N_ + S / 2; m = S / PXN
	im = np.zeros( ( PXN, PXN, 3 ), np.uint8 )
	for ek in range( int( x0 // 1000 ), int( ( x0 + S ) // 1000 ) + 1 ):
		for nk in range( int( ( y1 - S ) // 1000 ), int( y1 // 1000 ) + 1 ):
			f = f'{OF}/{nk - 6000}{ek}.tif'
			if not os.path.exists( f ): continue
			src = cv2.imread( f ); mx = np.float32( [ [ m / 0.1, 0, ( x0 - ek * 1000 ) / 0.1 ], [ 0, m / 0.1, ( nk * 1000 + 1000 - y1 ) / 0.1 ] ] )
			w = cv2.warpAffine( src, mx, ( PXN, PXN ), flags = cv2.WARP_INVERSE_MAP | cv2.INTER_AREA ); mk = w.sum( 2 ) > 0; im[ mk ] = w[ mk ]
	plain = im.copy()
	toP = lambda q: np.round( np.stack( [ ( q[ :, 0 ] + C.OE - x0 ) / m, ( y1 - ( C.ON - q[ :, 1 ] ) ) / m ], 1 ) * 8 ).astype( np.int32 )
	game = np.full( ( PXN, PXN, 3 ), ( 62, 60, 58 ), np.uint8 )
	for l in final:
		pts = l[ 'pts' ]; d = np.r_[ 0, np.cumsum( np.linalg.norm( np.diff( pts, axis = 0 ), axis = 1 ) ) ]
		segs = [ ( 0, d[ -1 ] ) ]
		if l[ 'on' ]:
			segs = []; s = -( l[ 'ph' ] % l[ 'per' ] )
			while s < d[ -1 ]:
				if s + l[ 'on' ] > 0: segs.append( ( max( 0, s ), min( d[ -1 ], s + l[ 'on' ] ) ) )
				s += l[ 'per' ]
		col = ( 0, 0, 255 ) if not l[ 'src' ] else ( 255, 160, 0 )
		for a, b in segs:
			ss = np.unique( np.r_[ a, d[ ( d > a ) & ( d < b ) ], b ] ); sp = np.stack( [ np.interp( ss, d, pts[ :, 0 ] ), np.interp( ss, d, pts[ :, 1 ] ) ], 1 )
			for off in ( ( -0.11, 0.11 ) if l[ 'dbl' ] else ( 0, ) ):
				tg = np.gradient( sp, axis = 0 ) if len( sp ) > 1 else np.zeros_like( sp ); tg /= np.linalg.norm( tg, axis = 1 )[ :, None ] + 1e-12
				pp = sp + np.stack( [ tg[ :, 1 ], -tg[ :, 0 ] ], 1 ) * off
				cv2.polylines( im, [ toP( pp ) ], False, col, 2, cv2.LINE_AA, 3 )
				cv2.polylines( game, [ toP( pp ) ], False, ( 240, 240, 240 ), max( 1, int( round( l[ 'w' ] / m ) ) ), cv2.LINE_AA, 3 )
	for qd in quads:
		cv2.polylines( im, [ toP( qd ) ], True, ( 0, 255, 0 ), 1, cv2.LINE_AA, 3 ); cv2.fillPoly( game, [ toP( qd ) ], ( 240, 240, 240 ), cv2.LINE_AA, 3 )
	for key, q, yaw, mm in arrows:
		f = np.array( [ math.sin( yaw ), math.cos( yaw ) ] ); a = q - f * 2.2; b = q + f * 2.4
		cv2.arrowedLine( im, tuple( toP( a[ None ] )[ 0 ] ), tuple( toP( b[ None ] )[ 0 ] ), ( 255, 0, 255 ), 2, cv2.LINE_AA, 3, 0.3 )
		cv2.arrowedLine( game, tuple( toP( a[ None ] )[ 0 ] ), tuple( toP( b[ None ] )[ 0 ] ), ( 240, 240, 240 ), 2, cv2.LINE_AA, 3, 0.3 )
	cv2.imwrite( DEBUG, np.hstack( [ im, plain ] ), [ cv2.IMWRITE_JPEG_QUALITY, 88 ] )
	cv2.imwrite( DEBUG.replace( '.jpg', '-g.jpg' ), np.hstack( [ game, plain ] ), [ cv2.IMWRITE_JPEG_QUALITY, 88 ] )

if __name__ == '__main__':
	final, quads, arrows = main()
	if DEBUG: debug( final, quads, arrows )
	else: write( final, quads, arrows )
