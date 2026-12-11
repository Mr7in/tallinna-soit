# Track atlas, step 2: find circuit candidates on real Tallinn streets and score them.
#   python3 scripts/tracks/atlas/generate.py net.pkl cands.json [tries per anchor]
# A lap is routed through three or four anchors (junctions on bigger streets inside the play area) on the car network
# with real traffic rules: one-way streets, OSM turn restrictions, no U-turns, no turn sharper than 150 degrees, never
# the same piece of street twice. Service roads (yards, car parks), living streets, private and unpaved roads are out.
# The reverse lap is routed on its own through the same anchors the other way round.
# Every lap is measured as the FIA notes say (claude/parisrajad-fia-reeglid.md): corners (>= 45 deg at R < 300 m),
# straights (R > 1 km), plus what Martin asked for: long straights, fast corners, technical parts, chicanes.
import json, math, pickle, random, sys, heapq
from multiprocessing import Pool
from shapely.geometry import Polygon, Point, LineString, LinearRing
from shapely.prepared import prep
from shapely.ops import unary_union

import os
ROOT = os.environ.get( 'ROOT' ) or __file__.rsplit( '/scripts/', 1 )[ 0 ]
NET = pickle.load( open( sys.argv[ 1 ], 'rb' ) )
XY, LL, WAYS = NET[ 'xy' ], NET[ 'll' ], NET[ 'ways' ]
AREA = prep( Polygon( json.load( open( ROOT + '/scripts/area.json' ) ) ).buffer( -150 ) )

BAD_SURF = { 'gravel', 'dirt', 'ground', 'unpaved', 'compacted', 'sand', 'grass', 'fine_gravel', 'earth', 'mud', 'pebblestone', 'grass_paver' }
OK_HW = { 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential' }
BIG = { 'trunk', 'primary', 'secondary', 'tertiary' }

def usable( w ):
	if w[ 'hw' ] not in OK_HW or w[ 'access' ] in ( 'no', 'private', 'destination' ) or w[ 'surface' ] in BAD_SURF: return False
	if w[ 'tunnel' ]: return False
	if w[ 'hw' ] == 'residential' and w[ 'one' ] == 0 and w[ 'lanes' ] == '1': return False
	try:
		if w[ 'width' ] and float( w[ 'width' ].split()[ 0 ] ) < 5: return False
	except ValueError: pass
	return all( n in XY for n in w[ 'nd' ] )

def est_width( w ):
	# carriageway width guess: lanes x 3.25 when mapped, else by class (one carriageway of a dual road counts on its own)
	try:
		if w[ 'width' ]: return float( w[ 'width' ].split()[ 0 ] )
	except ValueError: pass
	try:
		if w[ 'lanes' ]:
			n = int( w[ 'lanes' ].split( ';' )[ 0 ] )
			return n * 3.5 + 1 if w[ 'one' ] else n * 3.25 # a one-way carriageway has its shoulders on its own
	except ValueError: pass
	d = { 'trunk': 7.5, 'primary': 7.5, 'secondary': 7, 'tertiary': 6.5, 'unclassified': 6, 'residential': 5.5 }
	return d.get( w[ 'hw' ].replace( '_link', '' ), 6 ) - ( 0.5 if w[ 'hw' ].endswith( '_link' ) else 0 )

W = { k: w for k, w in WAYS.items() if usable( w ) }

# junctions: nodes on two or more usable ways, way ends, restriction via nodes
cnt = {}
for w in W.values():
	for n in w[ 'nd' ]: cnt[ n ] = cnt.get( n, 0 ) + 1
	cnt[ w[ 'nd' ][ 0 ] ] = cnt.get( w[ 'nd' ][ 0 ], 0 ) + 2; cnt[ w[ 'nd' ][ -1 ] ] = cnt.get( w[ 'nd' ][ -1 ], 0 ) + 2
REST = {}
for kind, m in NET[ 'rels' ]:
	if len( m[ 'via' ] ) != 1 or m[ 'via' ][ 0 ][ 0 ] != 'node' or not m[ 'from' ] or not m[ 'to' ]: continue
	v = m[ 'via' ][ 0 ][ 1 ]; cnt[ v ] = cnt.get( v, 0 ) + 2
	for f in m[ 'from' ]: REST.setdefault( ( f[ 1 ], v ), [] ).append( ( kind, { t[ 1 ] for t in m[ 'to' ] } ) )

def d2( a, b ): return math.hypot( XY[ a ][ 0 ] - XY[ b ][ 0 ], XY[ a ][ 1 ] - XY[ b ][ 1 ] )

def head( pts, back ):
	# heading at the start (or end, back) of a polyline over ~12 m
	if back: pts = pts[ ::-1 ]
	a = XY[ pts[ 0 ] ]; s = 0; b = a
	for n in pts[ 1: ]:
		b = XY[ n ]; s = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] )
		if s > 12: break
	h = math.atan2( b[ 1 ] - a[ 1 ], b[ 0 ] - a[ 0 ] )
	return h + math.pi if back else h

SEGS = [] # ( way id, nodes )
for wid, w in W.items():
	nd = w[ 'nd' ]; cur = [ nd[ 0 ] ]
	for n in nd[ 1: ]:
		cur.append( n )
		if cnt.get( n, 0 ) >= 2: SEGS.append( ( wid, cur ) ); cur = [ n ]
	if len( cur ) > 1: SEGS.append( ( wid, cur ) )

ARCS = [] # frm, to, way, seg, len, hin, hout, nodes
OUT = {}
for si, ( wid, nd ) in enumerate( SEGS ):
	L = sum( d2( a, b ) for a, b in zip( nd, nd[ 1: ] ) )
	if L < 0.5: continue
	one = W[ wid ][ 'one' ]
	for d, pts in ( ( 1, nd ), ( -1, nd[ ::-1 ] ) ):
		if ( d == 1 and one < 0 ) or ( d == -1 and one > 0 ): continue
		a = len( ARCS ); ARCS.append( ( pts[ 0 ], pts[ -1 ], wid, si, L, head( pts, False ), head( pts, True ), pts ) )
		OUT.setdefault( pts[ 0 ], [] ).append( a )

def angd( a, b ): return ( b - a + math.pi ) % ( 2 * math.pi ) - math.pi

def legal( a, b ):
	A, B = ARCS[ a ], ARCS[ b ]
	if A[ 3 ] == B[ 3 ]: return False
	if abs( angd( A[ 6 ], B[ 5 ] ) ) > math.radians( 150 ): return False
	for kind, to in REST.get( ( A[ 2 ], A[ 1 ] ), [] ):
		if kind.startswith( 'no_' ) and B[ 2 ] in to: return False
		if kind.startswith( 'only_' ) and B[ 2 ] not in to: return False
	return True

STYLE = {
	# cost per metre by class: 'main' keeps to big streets, 'tech' goes into smaller ones
	'main': { 'trunk': 1, 'primary': 1, 'secondary': 1, 'tertiary': 1.2, 'unclassified': 1.8, 'residential': 2.6 },
	'mix': { 'trunk': 1, 'primary': 1, 'secondary': 1, 'tertiary': 1, 'unclassified': 1.3, 'residential': 1.7 },
	'tech': { 'trunk': 1.4, 'primary': 1.3, 'secondary': 1.1, 'tertiary': 1, 'unclassified': 1, 'residential': 1.25 },
}

def leg( prev, start, goal, used, style, limit, prefer = None ):
	k = STYLE[ style ]; gx, gy = XY[ goal ]
	def h( n ): return math.hypot( XY[ n ][ 0 ] - gx, XY[ n ][ 1 ] - gy )
	pq = []; best = {}; back = {}
	for b in OUT.get( start, [] ):
		if prev is not None and not legal( prev, b ): continue
		B = ARCS[ b ]
		c = B[ 4 ] * k[ W[ B[ 2 ] ][ 'hw' ].replace( '_link', '' ) ] * ( 1.3 if W[ B[ 2 ] ][ 'hw' ].endswith( '_link' ) else 1 ) * ( 20 if B[ 3 ] in used else ( 0.35 if prefer and B[ 3 ] in prefer else 1 ) )
		if c < best.get( b, 1e18 ): best[ b ] = c; back[ b ] = None; heapq.heappush( pq, ( c + h( B[ 1 ] ), c, b ) )
	while pq:
		f, c, a = heapq.heappop( pq )
		if c > best.get( a, 1e18 ) or c > limit: continue
		A = ARCS[ a ]
		if A[ 1 ] == goal:
			path = [ a ]
			while back[ path[ -1 ] ] is not None: path.append( back[ path[ -1 ] ] )
			return path[ ::-1 ]
		for b in OUT.get( A[ 1 ], [] ):
			if not legal( a, b ): continue
			B = ARCS[ b ]
			nc = c + B[ 4 ] * k[ W[ B[ 2 ] ][ 'hw' ].replace( '_link', '' ) ] * ( 1.3 if W[ B[ 2 ] ][ 'hw' ].endswith( '_link' ) else 1 ) * ( 20 if B[ 3 ] in used else ( 0.35 if prefer and B[ 3 ] in prefer else 1 ) )
			if nc < best.get( b, 1e18 ):
				best[ b ] = nc; back[ b ] = a; heapq.heappush( pq, ( nc + h( B[ 1 ] ), nc, b ) )
	return None

def lap( anchors, style, prefer = None, why = None ):
	used = set(); arcs = []; prev = None
	for i in range( len( anchors ) ):
		a, b = anchors[ i ], anchors[ ( i + 1 ) % len( anchors ) ]
		p = leg( prev, a, b, used, style, 4.5 * d2( a, b ) + 1500, prefer )
		if not p:
			if why is not None: why.append( 'noroute' )
			return None
		for x in p:
			if ARCS[ x ][ 3 ] in used:
				if why is not None: why.append( 'reuse' )
				return None
			used.add( ARCS[ x ][ 3 ] )
		arcs += p; prev = p[ -1 ]
	if not legal( arcs[ -1 ], arcs[ 0 ] ):
		if why is not None: why.append( 'close' )
		return None
	return arcs

# ---- measuring ----
def polyline( arcs ):
	pts = [ XY[ ARCS[ arcs[ 0 ] ][ 7 ][ 0 ] ] ]; nds = [ ARCS[ arcs[ 0 ] ][ 7 ][ 0 ] ]
	for a in arcs:
		for n in ARCS[ a ][ 7 ][ 1: ]: pts.append( XY[ n ] ); nds.append( n )
	return pts, nds

def resample( pts, step = 5.0 ):
	cum = [ 0.0 ]
	for p, q in zip( pts, pts[ 1: ] ): cum.append( cum[ -1 ] + math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ) )
	out = []; j = 0; t = 0.0
	while t < cum[ -1 ]:
		while cum[ j + 1 ] < t: j += 1
		L = cum[ j + 1 ] - cum[ j ] or 1e-9; f = ( t - cum[ j ] ) / L
		out.append( ( pts[ j ][ 0 ] + ( pts[ j + 1 ][ 0 ] - pts[ j ][ 0 ] ) * f, pts[ j ][ 1 ] + ( pts[ j + 1 ][ 1 ] - pts[ j ][ 1 ] ) * f ) )
		t += step
	return out

def smooth( P, r = 3 ):
	n = len( P ); out = []
	for i in range( n ):
		sx = sy = 0
		for j in range( -r, r + 1 ): q = P[ ( i + j ) % n ]; sx += q[ 0 ]; sy += q[ 1 ]
		out.append( ( sx / ( 2 * r + 1 ), sy / ( 2 * r + 1 ) ) )
	return out

def measure( P, step = 5.0 ):
	n = len( P ); S = smooth( P, 2 )
	hd = [ math.atan2( S[ ( i + 1 ) % n ][ 1 ] - S[ i - 1 ][ 1 ], S[ ( i + 1 ) % n ][ 0 ] - S[ i - 1 ][ 0 ] ) for i in range( n ) ]
	dth = [ angd( hd[ i - 1 ], hd[ i ] ) for i in range( n ) ] # turn per step (5 m)
	# turning groups: steps turning faster than R 600 m, same sign, gaps under 3 steps merged
	thr = step / 600.0
	groups = []; i = 0
	sign = lambda x: 1 if x > 0 else -1
	while i < n:
		if abs( dth[ i ] ) > thr:
			s = sign( dth[ i ] ); j = i; gap = 0; last = i
			while j + 1 < n and gap <= 3:
				j += 1
				if abs( dth[ j ] ) > thr and sign( dth[ j ] ) == s: last = j; gap = 0
				else: gap += 1
			ang = sum( dth[ i:last + 1 ] ); L = ( last - i + 1 ) * step
			peak = max( abs( x ) for x in dth[ i:last + 1 ] )
			groups.append( { 'a': i, 'b': last, 'ang': math.degrees( ang ), 'R': L / max( abs( ang ), 1e-6 ), 'Rmin': step / max( peak, 1e-6 ) } )
			i = last + 1
		else: i += 1
	corners = [ g for g in groups if abs( g[ 'ang' ] ) >= 45 and g[ 'R' ] < 300 ]
	for g in corners:
		g[ 'k' ] = 'hairpin' if abs( g[ 'ang' ] ) >= 120 and g[ 'R' ] < 35 else ( 'slow' if g[ 'R' ] < 40 else ( 'medium' if g[ 'R' ] < 100 else 'fast' ) )
	sweep = [ g for g in groups if 20 <= abs( g[ 'ang' ] ) and 100 <= g[ 'R' ] < 600 and g not in corners ]
	for g in sweep: g[ 'k' ] = 'sweep'
	# straights: runs where the line turns less than R 1 km (15 deg over 250 m of tolerance for map noise)
	st = []; i = 0; thr2 = step / 1000.0
	ok = [ abs( dth[ i ] ) < thr2 or ( abs( dth[ i ] ) < 2.5 * thr2 and abs( dth[ i - 1 ] ) < thr2 and abs( dth[ ( i + 1 ) % n ] ) < thr2 ) for i in range( n ) ]
	while i < n:
		if ok[ i ]:
			j = i
			while j + 1 < n and ok[ j + 1 ]: j += 1
			# the run must also stay straight overall: chord against length
			ch = math.hypot( P[ j ][ 0 ] - P[ i ][ 0 ], P[ j ][ 1 ] - P[ i ][ 1 ] )
			if ( j - i ) * step >= 150 and ch > 0.985 * ( j - i ) * step: st.append( ( i, j ) )
			i = j + 1
		else: i += 1
	# wrap: a straight running over the lap's start
	if len( st ) > 1 and st[ 0 ][ 0 ] == 0 and st[ -1 ][ 1 ] == n - 1:
		a, b = st.pop(); st[ 0 ] = ( a, st[ 0 ][ 1 ] + n )
	# chicanes: two turns of 20 deg or more, opposite ways, R under 150 m, the second starting within 60 m of the first's end
	turns = [ g for g in groups if abs( g[ 'ang' ] ) >= 20 and g[ 'R' ] < 150 ]
	chic = []
	for g, h in zip( turns, turns[ 1: ] + turns[ :1 ] ):
		gap = ( ( h[ 'a' ] - g[ 'b' ] ) % n ) * step
		if g[ 'ang' ] * h[ 'ang' ] < 0 and gap <= 60 and ( ( h[ 'b' ] - g[ 'a' ] ) % n ) * step <= 220:
			if abs( g[ 'ang' ] ) <= 110 and abs( h[ 'ang' ] ) <= 110: chic.append( ( g, h ) )
	# technical: 700 m windows holding 4 corners or more (counted once per stretch)
	tech = []; cs = sorted( c[ 'a' ] for c in corners )
	i = 0
	while i < len( cs ):
		j = i
		while j + 1 < len( cs ) and ( cs[ j + 1 ] - cs[ i ] ) * step <= 700: j += 1
		if j - i + 1 >= 4: tech.append( ( cs[ i ], cs[ j ] ) ); i = j + 1
		else: i += 1
	return corners, sweep, st, chic, tech

def score( m, L, res, narrow, rev ):
	corners, sweep, st, chic, tech = m
	longest = max( [ ( b - a ) * 5 for a, b in st ] or [ 0 ] )
	fast = sum( 1 for c in corners if c[ 'k' ] == 'fast' ) + len( sweep )
	nc = len( corners )
	s = 3.0 * min( max( ( longest - 300 ) / 900, 0 ), 1 ) + 0.4 * min( sum( 1 for a, b in st if ( b - a ) * 5 >= 400 ), 4 )
	s += 1.6 * min( fast, 5 ) + 2.4 * min( len( chic ), 3 ) + 1.6 * min( len( tech ), 2 )
	s += 1.5 if 8 <= nc <= 20 else ( 0.5 if nc >= 6 else -1 )
	s += 0.6 if any( c[ 'k' ] == 'hairpin' for c in corners ) else 0
	s -= 5 * res + 4 * narrow
	if L < 3000: s -= ( 3000 - L ) / 400
	if L > 6500: s -= ( L - 6500 ) / 400
	if rev is None: s -= 4
	elif rev[ 'share' ] < 0.6: s -= 3 * ( 0.6 - rev[ 'share' ] ) / 0.6
	if longest < 330: s -= 2 # no place for a start 250 m before T1
	return s

# ---- existing circuits stay apart ----
def existing():
	lines = []
	for t in json.load( open( ROOT + '/src/tracks-data.json' ) ):
		p = t[ 'pts' ]
		lines.append( LineString( [ ( p[ i ] + 542000, 6589000 - p[ i + 1 ] ) for i in range( 0, len( p ), 3 ) ] ) )
	for w in WAYS.values(): # Kloostrimetsa ring (the map's own lap): Kloostrimetsa tee and Kose tee by the forest
		if w[ 'name' ] in ( 'Kloostrimetsa tee', ) and all( n in XY for n in w[ 'nd' ] ): lines.append( LineString( [ XY[ n ] for n in w[ 'nd' ] ] ) )
	return prep( unary_union( lines ).buffer( 35 ) )
OLD = existing()

# ---- anchors ----
def anchors():
	cand = {}
	for n, c in cnt.items():
		if c < 3 or n not in OUT or len( OUT[ n ] ) < 2: continue
		if not AREA.contains( Point( XY[ n ] ) ): continue
		cell = ( int( XY[ n ][ 0 ] // 450 ), int( XY[ n ][ 1 ] // 450 ) )
		cand.setdefault( cell, [] ).append( n )
	big = set()
	for w in W.values():
		if w[ 'hw' ] in BIG: big.update( w[ 'nd' ] )
	out = []
	for cell, ns in cand.items():
		b = [ n for n in ns if n in big ]
		out.append( ( b or ns )[ len( b or ns ) // 2 ] )
	return out
ANCH = anchors()
GRID = {}
for n in ANCH: GRID.setdefault( ( int( XY[ n ][ 0 ] // 1000 ), int( XY[ n ][ 1 ] // 1000 ) ), [] ).append( n )
def near( n, r0, r1 ):
	cx, cy = int( XY[ n ][ 0 ] // 1000 ), int( XY[ n ][ 1 ] // 1000 ); k = int( r1 // 1000 ) + 1; out = []
	for i in range( cx - k, cx + k + 1 ):
		for j in range( cy - k, cy + k + 1 ):
			for m in GRID.get( ( i, j ), [] ):
				if r0 <= d2( n, m ) <= r1: out.append( m )
	return out

def names( arcs ):
	seq = []
	for a in arcs:
		nm = W[ ARCS[ a ][ 2 ] ][ 'name' ] or '(nimeta)'
		L = ARCS[ a ][ 4 ]
		if seq and seq[ -1 ][ 0 ] == nm: seq[ -1 ][ 1 ] += L
		else: seq.append( [ nm, L ] )
	if len( seq ) > 1 and seq[ 0 ][ 0 ] == seq[ -1 ][ 0 ]: seq[ 0 ][ 1 ] += seq.pop()[ 1 ]
	return [ ( a, round( b ) ) for a, b in seq if b >= 60 ]

def evaluate( an, style ):
	arcs = lap( an, style )
	if not arcs: return None
	L = sum( ARCS[ a ][ 4 ] for a in arcs )
	if not 2600 <= L <= 7200: return None
	pts, nds = polyline( arcs )
	# a lap never crosses itself: no node twice, no line over or under another part of it (bridges count)
	if len( set( nds[ :-1 ] ) ) != len( nds ) - 1 or not LinearRing( pts ).is_simple: return None
	if not all( AREA.contains( Point( p ) ) for p in pts[ ::10 ] ): return None
	if sum( 1 for p in pts if OLD.contains( Point( p ) ) ) > 0.2 * len( pts ): return None
	res = sum( ARCS[ a ][ 4 ] for a in arcs if W[ ARCS[ a ][ 2 ] ][ 'hw' ] in ( 'residential', 'unclassified' ) ) / L
	narrow = sum( ARCS[ a ][ 4 ] for a in arcs if est_width( W[ ARCS[ a ][ 2 ] ] ) < 6 ) / L
	rv = lap( an[ ::-1 ], style, { ARCS[ a ][ 3 ] for a in arcs } ); rev = None
	if rv:
		fs = { ARCS[ a ][ 3 ] for a in arcs }; rL = sum( ARCS[ a ][ 4 ] for a in rv )
		rev = { 'len': round( rL ), 'share': sum( ARCS[ a ][ 4 ] for a in rv if ARCS[ a ][ 3 ] in fs ) / rL, 'arcs': rv }
	P = resample( pts )
	m = measure( P )
	return { 'an': an, 'style': style, 'arcs': arcs, 'len': L, 'res': res, 'narrow': narrow, 'rev': rev,
		'score': score( m, L, res, narrow, rev ), 'segs': sorted( { ARCS[ a ][ 3 ] for a in arcs } ) }

def work( args ):
	seed, chunk, tries = args
	rnd = random.Random( seed ); out = []
	for A in chunk:
		nb = near( A, 700, 2300 )
		if len( nb ) < 2: continue
		for t in range( tries ):
			style = rnd.choice( ( 'main', 'mix', 'mix', 'tech' ) )
			if rnd.random() < 0.3 and len( nb ) >= 3: # quadrilateral
				B, C, D = rnd.sample( nb, 3 )
				an = sorted( [ B, C, D ], key = lambda m: math.atan2( XY[ m ][ 1 ] - XY[ A ][ 1 ], XY[ m ][ 0 ] - XY[ A ][ 0 ] ) )
				an = [ A ] + an
			else:
				B, C = rnd.sample( nb, 2 ); an = [ A, B, C ]
			per = sum( d2( an[ i ], an[ ( i + 1 ) % len( an ) ] ) for i in range( len( an ) ) )
			if not 2000 <= per <= 5600: continue
			# not a sliver: every anchor at least 450 m from the line through its neighbours
			ok = True
			for i in range( len( an ) ):
				p, q, r = XY[ an[ i - 1 ] ], XY[ an[ i ] ], XY[ an[ ( i + 1 ) % len( an ) ] ]
				L = math.hypot( r[ 0 ] - p[ 0 ], r[ 1 ] - p[ 1 ] ) or 1
				if abs( ( r[ 0 ] - p[ 0 ] ) * ( q[ 1 ] - p[ 1 ] ) - ( r[ 1 ] - p[ 1 ] ) * ( q[ 0 ] - p[ 0 ] ) ) / L < 450: ok = False
			if not ok: continue
			try: e = evaluate( an, style )
			except RecursionError: e = None
			if e: out.append( e )
	return out

if __name__ == '__main__':
	tries = int( sys.argv[ 3 ] ) if len( sys.argv ) > 3 else 6
	random.Random( 7 ).shuffle( ANCH )
	print( len( W ), 'usable ways', len( ARCS ), 'arcs', len( ANCH ), 'anchors', flush = True )
	chunks = [ ( i, ANCH[ i::16 ], tries ) for i in range( 16 ) ]
	res = []
	with Pool( 2 ) as pool:
		for r in pool.imap_unordered( work, chunks ):
			res += r; print( 'chunk done', len( res ), flush = True )
	res.sort( key = lambda e: -e[ 'score' ] )
	# drop near copies: more than 35 % of the length on the same street pieces as a better lap
	keep = []
	for e in res:
		s = set( e[ 'segs' ] )
		if any( len( s & k[ 1 ] ) / min( len( s ), len( k[ 1 ] ) ) > 0.35 for k in keep ): continue
		keep.append( ( e, s ) )
	print( len( res ), 'laps,', len( keep ), 'distinct' )
	pickle.dump( [ k[ 0 ] for k in keep ], open( sys.argv[ 2 ], 'wb' ) )
