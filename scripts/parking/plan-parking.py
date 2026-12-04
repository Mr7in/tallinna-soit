# Parking stalls for the whole map: where the rows are, which way the cars stand, where lines are painted.
#   1. stalls OpenStreetMap has mapped one by one (amenity=parking_space, about 33 000) are put into straight rows;
#   2. on every other car park the 10 cm orthophoto is unrolled along each aisle (service ways inside the lot): the edges of
#      parked cars and the painted lines give the slant of the stalls, their pitch and where along the aisle stalls are;
#   3. car parks with neither get rows from their own shape (along the long side), checked against the photo the same way.
# A row is drawn again from a few numbers, so every line is straight and evenly spaced whatever the photo looks like.
#   python3 scripts/parking/osm.py Tallinn.osm.gz osm.pkl
#   OF=<10 cm sheets> python3 scripts/parking/plan-parking.py osm.pkl            -> public/park/k_<Ekm>_<Nkm>.json, index.json
#   OF=... DEBUG=out.jpg python3 scripts/parking/plan-parking.py osm.pkl x0 z0 x1 z1   (game metres: the plan over the photo)
# Pack: { "<e0>_<n0>" (250 m chunk): [ row, ... ] }, row = [ x, z, px, pz, dx, dz, n, flags ] in cm: line k runs from
# ( x, z ) + k ( px, pz ) to that + ( dx, dz ), k = 0 .. n; flags: 1 painted, 2 cars stand along the row (kerbside), 4 a line
# along the far end (two rows back to back share it), 8 a line along the near end; bits 4..7 how full (0..15).
import sys, os, json, math, pickle, collections
import numpy as np, cv2
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union, polygonize
from shapely.strtree import STRtree
from shapely import prepared
sys.path.insert( 0, os.path.join( os.path.dirname( __file__ ), '..', 'paint' ) )
import strip
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
PX = 0.1; HALF = 10.5; CH = 250; OE, ON = 542000, 6589000
args = [ a for a in sys.argv[ 1: ] ]
d = pickle.load( open( args[ 0 ], 'rb' ) )
BOX = box( *map( float, args[ 1:5 ] ) ) if len( args ) >= 5 else None
DEBUG = os.environ.get( 'DEBUG' )
ortho = strip.Ortho( os.environ.get( 'OF', '.' ), keep = 4 )
play = Polygon( [ ( e - OE, ON - n ) for e, n in json.load( open( os.path.join( ROOT, 'scripts', 'area.json' ) ) ) ] )

# ---------------------------------------------------------------- the map
def surf( t ):
	if t.get( 'amenity' ) != 'parking' or t.get( 'parking', 'surface' ) not in ( 'surface', 'yes' ): return False
	try:
		if int( t.get( 'layer', '0' ) ) < 0: return False
	except ValueError: pass
	return t.get( 'location' ) != 'underground' and t.get( 'access' ) != 'no'
lots = []
for w, ( p, t, _ ) in d[ 'ways' ].items():
	if surf( t ) and len( p ) > 3 and p[ 0 ] == p[ -1 ]:
		g = Polygon( p )
		if not g.is_valid: g = g.buffer( 0 )
		if g.area > 40 and play.intersects( g ): lots.append( ( w, g, t ) )
for rid, mem, t in d[ 'rels' ]:
	if not surf( t ): continue
	outer = [ LineString( d[ 'ways' ][ r ][ 0 ] ) for r, role in mem if role != 'inner' and r in d[ 'ways' ] and len( d[ 'ways' ][ r ][ 0 ] ) > 1 ]
	inner = [ Polygon( d[ 'ways' ][ r ][ 0 ] ) for r, role in mem if role == 'inner' and r in d[ 'ways' ] and len( d[ 'ways' ][ r ][ 0 ] ) > 3 ]
	if not outer: continue
	g = unary_union( list( polygonize( unary_union( outer ) ) ) )
	if inner: g = g.difference( unary_union( inner ) )
	if g.area > 40 and play.intersects( g ): lots.append( ( -rid, g, t ) )
if BOX is not None: lots = [ l for l in lots if l[ 1 ].intersects( BOX ) ]
NOCAR = ( 'footway', 'cycleway', 'path', 'steps', 'pedestrian', 'bridleway', 'corridor', 'platform', 'proposed', 'construction', 'elevator' )
roads = []; service = []
for w, ( p, t, _ ) in d[ 'ways' ].items():
	hw = t.get( 'highway' )
	if not hw or hw in NOCAR or len( p ) < 2 or t.get( 'area' ) == 'yes': continue
	if t.get( 'tunnel' ) in ( 'yes', 'building_passage' ) or t.get( 'bridge' ) == 'yes': continue
	try:
		if int( t.get( 'layer', '0' ) ) != 0: continue
	except ValueError: pass
	g = LineString( p )
	roads.append( ( g, 1.9 if hw == 'service' else 2.3 if hw in ( 'residential', 'living_street', 'unclassified', 'track' ) else 3.2 ) )
	if hw == 'service': service.append( ( w, g, t ) )
roadT = STRtree( [ r[ 0 ] for r in roads ] ); servT = STRtree( [ s[ 1 ] for s in service ] )
builds = []
for w, ( p, t, _ ) in d[ 'ways' ].items():
	if t.get( 'building' ) and t.get( 'building' ) not in ( 'roof', 'canopy' ) and len( p ) > 3 and p[ 0 ] == p[ -1 ]:
		g = Polygon( p )
		if g.is_valid and g.area > 12: builds.append( g )
buildT = STRtree( builds )
print( 'lots', len( lots ), 'service ways', len( service ), 'buildings', len( builds ), flush = True )

# a stall: centre ( x, z ), pitch vector P, depth vector D (from the aisle end), source rank, evidence
class Row:
	__slots__ = ( 'o', 'p', 'd', 'n', 'ok', 'painted', 'par', 'rank', 'fill', 'lot', 'far', 'near' )
	def __init__( s, o, p, dv, n, ok = None, painted = True, par = False, rank = 0, fill = 6, lot = 0 ):
		s.o = np.array( o, float ); s.p = np.array( p, float ); s.d = np.array( dv, float ); s.n = n
		s.ok = np.ones( n, bool ) if ok is None else np.array( ok, bool ); s.painted = painted; s.par = par; s.rank = rank; s.fill = fill; s.lot = lot; s.far = False; s.near = False
	def centre( s, k ): return s.o + ( k + 0.5 ) * s.p + s.d / 2

# ---------------------------------------------------------------- 1. the stalls the map has
def osm_rows():
	S = []
	for w, ( p, t, _ ) in d[ 'ways' ].items():
		if t.get( 'amenity' ) != 'parking_space' or len( p ) < 4 or p[ 0 ] != p[ -1 ]: continue
		if t.get( 'parking' ) in ( 'underground', 'multi-storey', 'rooftop' ): continue
		try:
			if int( t.get( 'layer', '0' ) ) != 0 or int( float( t.get( 'level', '0' ).split( ';' )[ 0 ] ) ) != 0: continue
		except ValueError: pass
		g = Polygon( p )
		if not g.is_valid or g.area < 7 or not play.contains( g.centroid ): continue
		if BOX is not None and not g.intersects( BOX ): continue
		q = np.array( p[ :-1 ] )
		# the two longest edges are the stall's side lines
		E = [ ( np.hypot( *( q[ ( i + 1 ) % len( q ) ] - q[ i ] ) ), i ) for i in range( len( q ) ) ]
		mr = np.array( g.minimum_rotated_rectangle.exterior.coords[ :4 ] )
		a, b = mr[ 1 ] - mr[ 0 ], mr[ 2 ] - mr[ 1 ]
		if np.hypot( *a ) < np.hypot( *b ): a, b = b, a
		L, Wd = np.hypot( *a ), np.hypot( *b )
		if g.area > 24 or len( q ) > 6:
			# several stalls drawn as one outline: side by side along the long side, or end to end along a kerb
			c = mr.mean( 0 ) - a / 2 - b / 2
			if 3.9 <= Wd <= 6.6 and L > 6.5: n = max( 2, round( L / 2.55 ) ); S.append( ( 'row', Row( c, a / n, b, n, rank = 3 ) ) )
			elif 1.8 <= Wd < 3.3 and L > 8: n = max( 2, round( L / 5.8 ) ); S.append( ( 'row', Row( c, a / n, b, n, par = True, rank = 3 ) ) )
			continue
		if len( q ) == 4:
			E.sort( reverse = True ); i, j = E[ 0 ][ 1 ], E[ 1 ][ 1 ]
			if abs( i - j ) != 2: i = E[ 0 ][ 1 ]; j = ( i + 2 ) % 4
			e1 = ( q[ i ], q[ ( i + 1 ) % 4 ] ); e2 = ( q[ ( j + 1 ) % 4 ], q[ j ] ) # same direction
			D = ( ( e1[ 1 ] - e1[ 0 ] ) + ( e2[ 1 ] - e2[ 0 ] ) ) / 2; P = ( e2[ 0 ] + e2[ 1 ] ) / 2 - ( e1[ 0 ] + e1[ 1 ] ) / 2; c = q.mean( 0 )
		else: D = a; P = b; c = mr.mean( 0 )
		dl, pl = np.hypot( *D ), np.hypot( *P )
		if dl < 3.2 or pl < 1.7 or pl > 4.2 or dl > 9: continue
		if D[ 0 ] < 0 or ( D[ 0 ] == 0 and D[ 1 ] < 0 ): D = -D # one sign for all, so neighbours agree
		if P[ 0 ] * D[ 1 ] - P[ 1 ] * D[ 0 ] < 0: P = -P
		S.append( ( 'one', c, D, P ) )
	rows = [ r for k, r in [ s for s in S if s[ 0 ] == 'row' ] ]
	one = [ s for s in S if s[ 0 ] == 'one' ]
	C = np.array( [ s[ 1 ] for s in one ] ) if one else np.zeros( ( 0, 2 ) )
	grid = collections.defaultdict( list )
	for i, c in enumerate( C ): grid[ ( int( c[ 0 ] // 4 ), int( c[ 1 ] // 4 ) ) ].append( i )
	def near( pt, r ):
		gx, gy = int( pt[ 0 ] // 4 ), int( pt[ 1 ] // 4 )
		return [ j for a in ( -1, 0, 1 ) for b in ( -1, 0, 1 ) for j in grid.get( ( gx + a, gy + b ), () ) if np.hypot( *( C[ j ] - pt ) ) < r ]
	par = list( range( len( one ) ) ); side = {}; endw = {}
	def find( i ):
		while par[ i ] != i: par[ i ] = par[ par[ i ] ]; i = par[ i ]
		return i
	def cosd( a, b ): return abs( a @ b ) / ( np.hypot( *a ) * np.hypot( *b ) )
	for i, ( _, c, D, P ) in enumerate( one ):
		for j in near( c + P, 0.7 ):
			if j != i and cosd( D, one[ j ][ 2 ] ) > 0.985: side[ i ] = j
		for j in near( c + D, 0.8 ) + near( c + D * 1.05, 0.8 ):
			if j != i and cosd( D, one[ j ][ 2 ] ) > 0.985 and np.hypot( *D ) > 4.6 and np.hypot( *P ) < 2.9: endw[ i ] = j
	# stalls end to end (kerbside) when they have no side neighbour at all
	hasSide = set( side ) | set( side.values() )
	kerb = set()
	for i, j in endw.items():
		if i not in hasSide and j not in hasSide: kerb.add( i ); kerb.add( j )
	for i in range( len( one ) ):
		if i in hasSide or i in kerb: continue
		_, c, D, P = one[ i ]
		if np.hypot( *D ) >= 5.6 and np.hypot( *P ) <= 2.7: kerb.add( i ) # a lone long narrow stall: along a kerb
	for i, j in side.items():
		if i not in kerb and j not in kerb: par[ find( i ) ] = find( j )
	for i, j in endw.items():
		if i in kerb and j in kerb: par[ find( i ) ] = find( j )
	groups = collections.defaultdict( list )
	for i in range( len( one ) ): groups[ find( i ) ].append( i )
	for G in groups.values():
		isK = G[ 0 ] in kerb
		D = np.mean( [ one[ i ][ 2 ] for i in G ], 0 ); P = np.mean( [ one[ i ][ 3 ] for i in G ], 0 )
		step = D if isK else P; sl = np.hypot( *step ); u = step / sl
		cs = np.array( [ one[ i ][ 1 ] for i in G ] ); t = ( cs - cs[ 0 ] ) @ u
		k = np.round( ( t - t.min() ) / sl ).astype( int )
		if len( G ) > 2 and k.max() > 0:
			# pitch and start by least squares over the stall numbers; the row's line through the centres
			A = np.stack( [ k, np.ones( len( k ) ) ], 1 ); ( sl2, t0 ), *_ = np.linalg.lstsq( A, t, rcond = None )
			if 0.85 * sl < sl2 < 1.15 * sl: k = np.round( ( t - t0 ) / sl2 ).astype( int ); k -= k.min(); ( sl, t0 ), *_ = np.linalg.lstsq( np.stack( [ k, np.ones( len( k ) ) ], 1 ), t, rcond = None )
			else: t0 = t.min()
			# straighten: the row direction from the centres themselves
			if k.max() >= 3:
				m = cs.mean( 0 ); _, _, vt = np.linalg.svd( cs - m ); uu = vt[ 0 ] * ( 1 if vt[ 0 ] @ u > 0 else -1 )
				if uu @ u > 0.99:
					c0 = m + uu * ( ( t0 - ( ( m - cs[ 0 ] ) @ u ) ) / ( uu @ u ) ); u = uu
				else: c0 = cs[ 0 ] + u * t0 + ( ( cs - cs[ 0 ] ) - np.outer( t, u ) ).mean( 0 )
			else: c0 = cs[ 0 ] + u * t0 + ( ( cs - cs[ 0 ] ) - np.outer( t, u ) ).mean( 0 )
		else: t0 = t.min(); c0 = cs[ 0 ] + u * t0 + ( ( cs - cs[ 0 ] ) - np.outer( t, u ) ).mean( 0 )
		n = int( k.max() ) + 1; ok = np.zeros( n, bool ); ok[ k ] = True
		if isK:
			wv = P; rows.append( Row( c0 - u * sl / 2 - wv / 2, u * sl, wv, n, ok, par = True, rank = 3 ) )
		else:
			rows.append( Row( c0 - u * sl / 2 - D / 2, u * sl, D, n, ok, rank = 3 ) )
	return rows

# ---------------------------------------------------------------- 2. the photo along an aisle
def straight_parts( pts, tol = 0.6, minlen = 7.0 ):
	"""a polyline cut into straight stretches (Douglas-Peucker, then pieces between the kept corners)"""
	g = LineString( pts ).simplify( tol ); c = list( g.coords ); out = []
	for a, b in zip( c[ :-1 ], c[ 1: ] ):
		if math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) >= minlen: out.append( ( np.array( a ), np.array( b ) ) )
	return out

TAN = [ math.tan( math.radians( a ) ) for a in range( -45, 46, 3 ) ]
def read_side( G, K, sgn, L, force = None ):
	"""stalls on one side of a straight aisle from its unrolled strip. Returns None or dict( a, depth, tan, pitch, phase, ok [ per stall ], painted, fill )"""
	H, Wd = G.shape; mid = ( H - 1 ) // 2
	# rows of the strip by distance from the aisle's middle on this side: index 0 = 0 m ... (left of travel is up)
	rows = mid - sgn * np.arange( 0, mid + 1 )
	g = G[ rows ].astype( np.float32 ); have = K[ rows ] > 0
	if have.mean() < 0.9: return None
	bg = cv2.blur( cv2.morphologyEx( g.astype( np.uint8 ), cv2.MORPH_OPEN, np.ones( ( 9, 9 ), np.uint8 ) ), ( 41, 41 ) ).astype( np.float32 ) + 20
	line = ( g - cv2.morphologyEx( g, cv2.MORPH_OPEN, np.ones( ( 1, 7 ), np.uint8 ) ) ) / bg # thin bright things that run across the aisle direction
	line = np.clip( line, 0, 0.5 )
	gu = np.abs( cv2.Sobel( g, cv2.CV_32F, 1, 0, ksize = 3 ) ) / bg / 4
	# cars: car-sized patches that are not asphalt
	g8 = g.astype( np.uint8 ); k13 = cv2.getStructuringElement( cv2.MORPH_ELLIPSE, ( 13, 13 ) )
	asph = cv2.medianBlur( g8, 61 ).astype( np.int16 )
	odd = ( ( cv2.morphologyEx( g8, cv2.MORPH_OPEN, k13 ).astype( np.int16 ) - asph ) > 24 ) | ( ( asph - cv2.morphologyEx( g8, cv2.MORPH_CLOSE, k13 ).astype( np.int16 ) ) > 24 )
	odd = cv2.morphologyEx( odd.astype( np.uint8 ), cv2.MORPH_OPEN, np.ones( ( 11, 11 ), np.uint8 ) )
	nlab, lab, st, _ = cv2.connectedComponentsWithStats( odd, 8 ); car = np.zeros( odd.shape, bool )
	for k in range( 1, nlab ):
		x, y, w, h, a = st[ k ]
		if a * PX * PX < 3 or ( w * PX > 14 and h * PX > 9.5 and a > 0.8 * w * h ): continue # litter; a building's shadow
		car[ lab == k ] = True
	lineb = ( line > 0.09 ) & ~cv2.dilate( car.astype( np.uint8 ), np.ones( ( 5, 5 ), np.uint8 ) ).astype( bool ) # a car's bright edges are not paint
	# where across the aisle the stalls are: the first band from 1.6 m out that holds cars or lines
	rowC = car.mean( 1 ); rowL = lineb.mean( 1 )
	prof = np.maximum( rowC / max( 0.08, rowC[ 16:95 ].max() ), rowL / max( 0.012, rowL[ 16:95 ].max() ) )
	strongC = rowC[ 16:95 ].max() >= 0.08; strongL = rowL[ 16:95 ].max() >= 0.012
	if not strongC and not strongL: return None
	a0 = None
	for i in range( 16, 60 ):
		if prof[ i ] >= 0.45 and prof[ i:i + 20 ].mean() >= 0.4: a0 = i; break
	if a0 is None: return None
	a0 = max( 20, a0 - ( 2 if strongL and rowL[ a0:a0 + 6 ].max() > 0.5 * rowL[ 16:95 ].max() else 3 ) )
	# how deep: lines show the stall's own length; cars alone say about 5 m
	dep = 50
	if strongL:
		on = rowL[ a0: ] >= 0.3 * rowL[ a0:a0 + 45 ].max(); e = 0
		while e < len( on ) and ( on[ e ] or on[ e:e + 5 ].any() ): e += 1
		if 40 <= e <= 62: dep = e
	a1 = min( a0 + dep, g.shape[ 0 ] - 1 )
	if a1 - a0 < 38: return None
	band = slice( a0, a1 ); nb = a1 - a0
	ev = ( np.clip( line[ band ], 0, 0.3 ) * 3 + np.clip( gu[ band ], 0, 0.5 ) ).astype( np.float32 )
	# slant of the stalls: the shear that makes the columns of the band sharpest
	best = None; off = np.arange( nb, dtype = np.float32 )[ :, None ]; cols = np.arange( Wd, dtype = np.float32 )[ None, : ]
	scores = []
	for tn in TAN:
		mx = ( cols + off * tn ).astype( np.float32 ); my = np.repeat( off, Wd, 1 )
		sh = cv2.remap( ev, mx, my, cv2.INTER_LINEAR, borderValue = 0 ); s = sh.sum( 0 ); sc = float( ( s * s ).sum() )
		scores.append( sc )
		if best is None or sc > best[ 0 ]: best = ( sc, tn, s, mx, my )
	sc0 = scores[ len( TAN ) // 2 ]; ratio = best[ 0 ] / ( sc0 + 1e-9 ); found = best[ 1 ]
	if force is not None:
		tn = force; mx = ( cols + off * tn ).astype( np.float32 ); my = np.repeat( off, Wd, 1 ); s = cv2.remap( ev, mx, my, cv2.INTER_LINEAR, borderValue = 0 ).sum( 0 )
	elif best[ 0 ] < 1.2 * sc0 or abs( best[ 1 ] ) < 0.1: # no clear slant: square to the aisle
		tn = 0.0; mx = np.repeat( cols, nb, 0 ).astype( np.float32 ); my = np.repeat( off, Wd, 1 ); s = ev.sum( 0 )
	else: _, tn, s, mx, my = best
	carS = cv2.remap( car[ band ].astype( np.float32 ), mx, my, cv2.INTER_NEAREST, borderValue = 0 )
	lineS = cv2.remap( lineb[ band ].astype( np.float32 ), mx, my, cv2.INTER_NEAREST, borderValue = 0 )
	carU = carS.mean( 0 ); lineU = lineS.mean( 0 )
	# pitch and phase: a comb over the smoothed edge columns (a line, or the two sides of neighbouring cars, mark a boundary)
	sm = np.convolve( s, np.ones( 9 ) / 9, 'same' ) - np.convolve( s, np.ones( 41 ) / 41, 'same' )
	bestc = ( -1e9, 2.5, 0.0 )
	for p in np.arange( 2.3, 2.81, 0.02 ):
		pp = p / PX
		for ph in np.arange( 0, pp, 1.0 ):
			idx = np.arange( ph, Wd - 1, pp ).astype( int )
			if len( idx ) < 3: continue
			v = sm[ idx ].mean() * math.sqrt( len( idx ) )
			if v > bestc[ 0 ]: bestc = ( v, p, ph )
	noise = sm.std() + 1e-6
	if bestc[ 0 ] / noise < 2.2: # nothing regular to hold on to: 2.5 m stalls from the start of the evidence
		p = 2.5; ph = 0.0; pp = p / PX
		v = [ sm[ np.arange( x, Wd - 1, pp ).astype( int ) ].mean() for x in np.arange( 0, pp, 1.0 ) ]; ph = float( np.argmax( v ) )
	else: _, p, ph = bestc
	pp = p / PX
	ks = int( ( Wd - 1 - ph ) // pp )
	if ks < 1: return None
	ok = np.zeros( ks, bool ); cars = np.zeros( ks ); linesAt = np.zeros( ks + 1 )
	for k in range( ks + 1 ):
		c = int( ph + k * pp ); linesAt[ k ] = lineU[ max( 0, c - 2 ):c + 3 ].max()
	for k in range( ks ):
		c0, c1 = int( ph + k * pp ), int( ph + ( k + 1 ) * pp ); cars[ k ] = carU[ c0 + 3:c1 - 2 ].mean() if c1 - c0 > 8 else 0
	hasLine = linesAt > 0.3
	ok = ( cars > 0.3 ) | hasLine[ :-1 ] | hasLine[ 1: ]
	# gaps of up to two stalls inside a row are worn paint or an empty stall, not the end of the row
	i = 0
	while i < ks:
		if not ok[ i ]:
			j = i
			while j < ks and not ok[ j ]: j += 1
			if 0 < i and j < ks and j - i <= 2: ok[ i:j ] = True
			i = j
		else: i += 1
	# a lone stall is noise
	for i in range( ks ):
		if ok[ i ] and not ( i > 0 and ok[ i - 1 ] ) and not ( i + 1 < ks and ok[ i + 1 ] ) and cars[ i ] < 0.5 and not ( hasLine[ i ] and hasLine[ i + 1 ] ): ok[ i ] = False
	if not ok.any(): return None
	painted = hasLine.mean() > 0.2 or ( hasLine.sum() >= 3 and strongL )
	fill = float( ( cars[ ok ] > 0.3 ).mean() )
	return dict( a = a0 * PX, depth = ( a1 - a0 ) * PX, tan = tn, pitch = p, phase = ph * PX, ok = ok, painted = bool( painted ), fill = fill, lines = hasLine, found = found, ratio = ratio )

def aisle_rows( a, b, lot, rank ):
	"""rows on both sides of the straight aisle a -> b (world metres)"""
	L = float( np.hypot( *( b - a ) ) ); n = int( L )
	if n < 6: return []
	t = ( b - a ) / L; q = a[ None, : ] + t[ None, : ] * np.arange( n + 1 )[ :, None ]
	G, S, K, _ = strip.unroll( ortho, q, HALF )
	nl = np.array( [ t[ 1 ], -t[ 0 ] ] ) # left of travel
	out = []
	R = { sgn: read_side( G, K, sgn, L ) for sgn in ( 1, -1 ) }
	# slanted stalls lean the same way along the aisle on both sides (herringbone); the shadows of trees and posts lean one way
	# on the ground, so opposite ways as seen from the aisle. A slant counts when both sides agree, or one side is very sure
	a, c = R[ 1 ], R[ -1 ]
	if a and c and ( a[ 'tan' ] or c[ 'tan' ] ):
		if a[ 'tan' ] * c[ 'tan' ] > 0 and abs( math.atan( a[ 'tan' ] ) - math.atan( c[ 'tan' ] ) ) < 0.21: pass
		else:
			for sgn in ( 1, -1 ):
				if R[ sgn ][ 'tan' ] and R[ sgn ][ 'ratio' ] < 1.6: R[ sgn ] = read_side( G, K, sgn, L, 0.0 )
	else:
		for sgn in ( 1, -1 ):
			if R[ sgn ] and R[ sgn ][ 'tan' ] and R[ sgn ][ 'ratio' ] < 1.45: R[ sgn ] = read_side( G, K, sgn, L, 0.0 )
	a = q[ 0 ]
	for sgn in ( 1, -1 ):
		r = R[ sgn ]
		if not r: continue
		nv = nl * sgn
		# in the sheared band a boundary at column c (at the aisle end) leans by tan per metre outwards
		o = a + t * r[ 'phase' ] + nv * r[ 'a' ]
		dv = nv * r[ 'depth' ] + t * ( r[ 'tan' ] * r[ 'depth' ] )
		out.append( Row( o, t * r[ 'pitch' ], dv, len( r[ 'ok' ] ), r[ 'ok' ], painted = r[ 'painted' ], rank = rank + ( 1 if r[ 'painted' ] else 0 ), fill = max( 2, min( 15, round( r[ 'fill' ] * 15 ) ) ), lot = lot ) )
	return out

def lot_rows( have ):
	global mapped, mappedT
	mapped = [ r.centre( k ) for r in have for k in range( r.n ) if r.ok[ k ] ]; mappedT = STRtree( [ Point( c ) for c in mapped ] ) if mapped else STRtree( [ Point( 1e9, 1e9 ) ] )
	rows = []
	for li, ( w, g, t ) in enumerate( sorted( lots, key = lambda l: ( l[ 1 ].centroid.x // 1000, l[ 1 ].centroid.y // 1000 ) ) ):
		if li % 200 == 0: print( ' lot', li, len( rows ), flush = True )
		gb = g.buffer( 1.0 ); cand = []
		# a lot whose stalls are mapped needs no reading
		if sum( 1 for c in mappedT.query( g ) if g.contains( Point( mapped[ c ] ) ) ) * 12.5 * 2.2 > 0.5 * g.area: continue
		for i in servT.query( gb ):
			sw, sg, st = service[ i ]
			inter = sg.intersection( gb )
			for part in ( inter.geoms if hasattr( inter, 'geoms' ) else [ inter ] ):
				if part.geom_type == 'LineString' and part.length >= 7: cand.append( ( list( part.coords ), 1 if st.get( 'service' ) == 'parking_aisle' else 0 ) )
		got = 0
		for pts, isA in cand:
			for a, b in straight_parts( pts ):
				rr = aisle_rows( a, b, w, 1 ); rows += rr; got += len( rr )
		if got or g.area < 120: continue
		# no aisle mapped: one along the lot's long axis (two when the lot is wide), tried the same way
		mr = np.array( g.minimum_rotated_rectangle.exterior.coords[ :4 ] )
		e1, e2 = mr[ 1 ] - mr[ 0 ], mr[ 2 ] - mr[ 1 ]
		if np.hypot( *e1 ) < np.hypot( *e2 ): mr = np.roll( mr, -1, 0 ); e1, e2 = mr[ 1 ] - mr[ 0 ], mr[ 2 ] - mr[ 1 ]
		Ln, Wn = np.hypot( *e1 ), np.hypot( *e2 )
		if Ln < 8: continue
		m = 1 if Wn < 22 else max( 1, round( Wn / 16 ) )
		for i in range( m ):
			f = ( i + 0.5 ) / m
			if m == 1 and Wn < 10.5: f = 0.5 # a single row: the photo decides on which side of the middle
			a = mr[ 0 ] + e2 * f; b = a + e1
			rows += aisle_rows( a, b, w, 0 )
			if m == 1 and Wn < 10.5:
				# a narrow lot is one row and its lane: also try the lane along either long edge
				for f2 in ( 0.12, 0.88 ): rows += aisle_rows( mr[ 0 ] + e2 * f2, mr[ 0 ] + e2 * f2 + e1, w, 0 )
	return rows

# ---------------------------------------------------------------- putting it together
def tidy( rows ):
	lotG = { w: prepared.prep( g.buffer( 0.8 ) ) for w, g, t in lots }
	lotAll = STRtree( [ g for _, g, _ in lots ] )
	# mapped stalls inside a building are a car park's floors (the map does not always say which level): not on the ground
	for r in rows:
		if r.rank < 3: continue
		for k in range( r.n ):
			if r.ok[ k ]:
				pc = Point( r.centre( k ) )
				if any( builds[ i ].contains( pc ) for i in buildT.query( pc ) ): r.ok[ k ] = False
	# stalls from the photo: inside their lot, off the buildings, off every road
	for r in rows:
		if r.rank >= 3: continue
		pg = lotG.get( r.lot ); u = r.p / np.hypot( *r.p )
		for k in range( r.n ):
			if not r.ok[ k ]: continue
			c = r.centre( k ); e0 = c - r.d * 0.42; e1 = c + r.d * 0.42
			pts = [ c, e0 + r.p * 0.35, e0 - r.p * 0.35, e1 + r.p * 0.35, e1 - r.p * 0.35 ]
			if pg is not None and not all( pg.contains( Point( p ) ) for p in pts ): r.ok[ k ] = False; continue
			pc = Point( c )
			if any( builds[ i ].distance( pc ) < 1.0 for i in buildT.query( pc.buffer( 1.0 ) ) ): r.ok[ k ] = False; continue
			spine = LineString( [ e0, e1 ] )
			for i in roadT.query( spine.buffer( 3.3 ) ):
				if roads[ i ][ 0 ].distance( spine ) < roads[ i ][ 1 ]: r.ok[ k ] = False; break
	# one stall, one row: the better source first (mapped, then painted, then by cars), no two centres within 2.1 m
	order = sorted( range( len( rows ) ), key = lambda i: ( -rows[ i ].rank, -rows[ i ].ok.sum() ) )
	grid = collections.defaultdict( list )
	for i in order:
		r = rows[ i ]; mind = 2.1 if not r.par else 1.7
		for k in range( r.n ):
			if not r.ok[ k ]: continue
			c = r.centre( k ); gx, gy = int( c[ 0 ] // 3 ), int( c[ 1 ] // 3 ); hit = False
			for a in ( -1, 0, 1 ):
				for b in ( -1, 0, 1 ):
					for q in grid.get( ( gx + a, gy + b ), () ):
						if abs( q[ 0 ] - c[ 0 ] ) < mind and abs( q[ 1 ] - c[ 1 ] ) < mind and math.hypot( q[ 0 ] - c[ 0 ], q[ 1 ] - c[ 1 ] ) < mind: hit = True; break
					if hit: break
				if hit: break
			if hit: r.ok[ k ] = False
			else: grid[ ( gx, gy ) ].append( c )
	# runs of stalls become rows of their own
	out = []
	for r in rows:
		k = 0
		while k < r.n:
			if not r.ok[ k ]: k += 1; continue
			j = k
			while j < r.n and r.ok[ j ]: j += 1
			if j - k >= 2 or r.rank >= 3: out.append( Row( r.o + r.p * k, r.p, r.d, j - k, painted = r.painted, par = r.par, rank = r.rank, fill = r.fill, lot = r.lot ) )
			k = j
	# which end is the aisle: the end nearer to a road is the near end; two rows back to back share the line along their far ends
	for r in out:
		if r.par: continue
		m = r.o + r.p * r.n / 2; e0 = Point( m ); e1 = Point( m + r.d ); best = [ 9e9, 9e9 ]
		for i in roadT.query( LineString( [ m, m + r.d ] ).buffer( 9 ) ):
			best[ 0 ] = min( best[ 0 ], roads[ i ][ 0 ].distance( e0 ) ); best[ 1 ] = min( best[ 1 ], roads[ i ][ 0 ].distance( e1 ) )
		if best[ 1 ] < best[ 0 ] - 0.5: r.o = r.o + r.d; r.d = -r.d
	ends = collections.defaultdict( list )
	for i, r in enumerate( out ):
		if r.par or not r.painted: continue
		m = r.o + r.d + r.p * r.n / 2; ends[ ( int( m[ 0 ] // 8 ), int( m[ 1 ] // 8 ) ) ].append( i )
	for i, r in enumerate( out ):
		if r.par or not r.painted or r.n < 2: continue
		u = r.p / np.hypot( *r.p ); a0 = r.o + r.d; L = np.hypot( *r.p ) * r.n; m = a0 + u * L / 2; mate = None
		for a in range( -2, 3 ):
			for b in range( -2, 3 ):
				for j in ends.get( ( int( m[ 0 ] // 8 ) + a, int( m[ 1 ] // 8 ) + b ), () ):
					if j == i: continue
					q = out[ j ]; uq = q.p / np.hypot( *q.p )
					if abs( u @ uq ) < 0.99 or ( r.d @ q.d ) > 0: continue
					b0 = q.o + q.d; rel = b0 - a0; lat = abs( rel[ 0 ] * u[ 1 ] - rel[ 1 ] * u[ 0 ] )
					if lat > 0.7: continue
					s0 = rel @ u; s1 = ( b0 + q.p * q.n - a0 ) @ u; lo, hi = max( 0, min( s0, s1 ) ), min( L, max( s0, s1 ) )
					if hi - lo > 0.3 * L: mate = j
		if mate is None: r.far = False
		else: r.far = i < mate or not out[ mate ].far
	return out

def pack( rows ):
	packs = collections.defaultdict( lambda: collections.defaultdict( list ) ); n = 0
	for r in rows:
		# cut at the 250 m chunk borders by stall centre
		k = 0
		while k < r.n:
			c = r.centre( k ); key = ( int( ( c[ 0 ] + OE ) // CH ), int( ( ON - c[ 1 ] ) // CH ) ); j = k + 1
			while j < r.n:
				c2 = r.centre( j )
				if ( int( ( c2[ 0 ] + OE ) // CH ), int( ( ON - c2[ 1 ] ) // CH ) ) != key: break
				j += 1
			o = r.o + r.p * k
			if not play.contains( Point( c ) ): k = j; continue
			fl = ( 1 if r.painted else 0 ) | ( 2 if r.par else 0 ) | ( 4 if r.far else 0 ) | ( min( 15, max( 0, int( r.fill ) ) ) << 4 )
			e0, n0 = key[ 0 ] * CH, key[ 1 ] * CH
			packs[ f'k_{e0 // 1000}_{n0 // 1000}' ][ f'{e0}_{n0}' ].append( [ round( o[ 0 ] * 100 ), round( o[ 1 ] * 100 ), round( r.p[ 0 ] * 100 ), round( r.p[ 1 ] * 100 ), round( r.d[ 0 ] * 100 ), round( r.d[ 1 ] * 100 ), j - k, fl ] )
			n += j - k; k = j
	return packs, n

def debug( rows, out ):
	x0, z0, x1, z1 = BOX.bounds
	im = np.zeros( ( int( ( z1 - z0 ) * 10 ), int( ( x1 - x0 ) * 10 ), 3 ), np.uint8 )
	g, s, ok = ortho.crop( x0 + OE, ON - z1, x1 + OE, ON - z0 ); im[ : ] = g[ :, :, None ]
	Pm = lambda pts: np.round( [ [ ( p[ 0 ] - x0 ) * 10, ( p[ 1 ] - z0 ) * 10 ] for p in pts ] ).astype( np.int32 )
	for w, g, t in lots:
		for poly in ( g.geoms if hasattr( g, 'geoms' ) else [ g ] ): cv2.polylines( im, [ Pm( poly.exterior.coords ) ], True, ( 255, 0, 255 ), 1 )
	for i in servT.query( BOX ): cv2.polylines( im, [ Pm( service[ i ][ 1 ].coords ) ], False, ( 255, 120, 0 ), 1 )
	for r in rows:
		col = ( 0, 255, 255 ) if r.rank >= 3 else ( 0, 255, 0 ) if r.painted else ( 255, 160, 0 )
		for k in range( r.n + 1 ): cv2.polylines( im, [ Pm( [ r.o + r.p * k, r.o + r.p * k + r.d ] ) ], False, col, 1 )
		cv2.polylines( im, [ Pm( [ r.o, r.o + r.p * r.n ] ) ], False, ( 0, 0, 255 ), 1 )
		if r.far: cv2.polylines( im, [ Pm( [ r.o + r.d, r.o + r.d + r.p * r.n ] ) ], False, col, 1 )
	cv2.imwrite( out, im, [ cv2.IMWRITE_JPEG_QUALITY, 88 ] )

if __name__ == '__main__':
	if os.environ.get( 'REFILTER' ):
		# the published plan again through the tidying (after a rule changed), without reading the photos
		rows = []
		for f in os.listdir( os.path.join( ROOT, 'public', 'park' ) ):
			if not f.startswith( 'k_' ): continue
			for rr in json.load( open( os.path.join( ROOT, 'public', 'park', f ) ) ).values():
				for R in rr:
					r = Row( np.array( R[ :2 ] ) / 100, np.array( R[ 2:4 ] ) / 100, np.array( R[ 4:6 ] ) / 100, R[ 6 ], painted = bool( R[ 7 ] & 1 ), par = bool( R[ 7 ] & 2 ), rank = 3, fill = R[ 7 ] >> 4 ); r.far = bool( R[ 7 ] & 4 ); rows.append( r )
		n0 = sum( r.n for r in rows ); out = []
		for r in rows:
			ok = [ not any( builds[ i ].contains( Point( r.centre( k ) ) ) for i in buildT.query( Point( r.centre( k ) ) ) ) for k in range( r.n ) ]
			k = 0
			while k < r.n:
				if not ok[ k ]: k += 1; continue
				j = k
				while j < r.n and ok[ j ]: j += 1
				q = Row( r.o + r.p * k, r.p, r.d, j - k, painted = r.painted, par = r.par, rank = 3, fill = r.fill ); q.far = r.far; out.append( q ); k = j
		rows = out; print( 'refiltered', n0, '->', sum( r.n for r in rows ) )
	else:
		rows = osm_rows(); print( 'mapped rows', len( rows ), 'stalls', sum( int( r.ok.sum() ) for r in rows ), flush = True )
		rows += lot_rows( rows ); print( 'with photo rows', len( rows ), flush = True )
		rows = tidy( rows )
	print( 'rows', len( rows ), 'stalls', sum( r.n for r in rows ), 'painted', sum( r.n for r in rows if r.painted ), 'mapped', sum( r.n for r in rows if r.rank >= 3 ) )
	if DEBUG: debug( rows, DEBUG ); sys.exit()
	packs, n = pack( rows )
	od = os.path.join( ROOT, 'public', 'park' ); os.makedirs( od, exist_ok = True )
	for f in os.listdir( od ): os.remove( os.path.join( od, f ) )
	for k, v in packs.items(): json.dump( v, open( os.path.join( od, k + '.json' ), 'w' ), separators = ( ',', ':' ) )
	json.dump( { 'v': 1, 'packs': sorted( packs ) }, open( os.path.join( od, 'index.json' ), 'w' ), separators = ( ',', ':' ) )
	print( 'packs', len( packs ), 'stalls', n, 'bytes', sum( os.path.getsize( os.path.join( od, f ) ) for f in os.listdir( od ) ) )
