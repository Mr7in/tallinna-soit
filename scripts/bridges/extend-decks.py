# extend-decks.py: bridges the map built too short, made as long as the lidar says, without a map rebuild.
#
# Pärnu mnt viaduct (Martin, 10 Dec 2026: "built wrong all along"): the 1 m lidar terrain (DTM) shows open ground under
# the road for ~460 m (z 1710..2150), the map's deck is 315 m (1788..2094); the rest stood on an embankment baked into the
# 5 m terrain model. This script writes public/deckext.json, a patch the game lays over the map's chunks when it loads them
# (roads.js `deckExt`): the road pieces past the deck ends become deck up to an abutment where the lidar clearance drops
# under ~2.5 m, the tram tracks get their deck between them, rails on it ride on the deck, piers stand under the new
# spans, the base map's surfaces under the new slab are cut away, the walled embankment's walls move to the new abutment,
# and a terrain correction (added like the vertical walls' one, src/walls.js) takes the embankment out from under it.
#
#   python3 scripts/bridges/extend-decks.py <smooth.json> [dtm.tif]
# smooth.json: the game's own smoothed terrain (world.smoothAt) on 1 m cells round each end, from scripts/walls/probe.py
# (see BRIDGES below: { name: { x0, z0, A: rows } }). dtm.tif: the 1 m lidar terrain sheet (geoportaal dem_1m_geotiff).
import json, math, os, sys
import numpy as np
import rasterio
from scipy.ndimage import median_filter
from shapely.geometry import LineString, Point, Polygon, MultiPolygon
from shapely.ops import unary_union

ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
CITY = os.path.join( ROOT, 'public', 'city' )
M = json.load( open( os.path.join( CITY, 'manifest.json' ) ) )
GE, GN, CH = M[ 'gridE' ], M[ 'gridN' ], M[ 'chunk' ]
SMOOTH = json.load( open( sys.argv[ 1 ] ) )
DTMF = sys.argv[ 2 ] if len( sys.argv ) > 2 else os.path.expanduser( '~/citycache/dtm/63843.tif' )

# Each end: the road ways that go on past the deck, the vertex where the abutment stands (clearance road - lidar ground
# ~2.5 m), a point on the bridge side, the outer room of the map's deck on each road (0.9: plain slab edge, 2.05: a
# footway, as on the deck it joins), the old deck's tram pieces (way id -> which end meets the new span).
BRIDGES = [
	{ 'name': 'n', 'cut': { 39316: ( 135.87, 1748.61 ), 319: ( 154.44, 1747.43 ) }, 'inside': ( 140, 1790 ), 'room': { 39316: 0.9, 319: 2.05 },
	  'trams': { 41135: ( 138.29, 1791.0 ), 41137: ( 134.23, 1790.1 ) }, 'old': ( 320, 321 ) },
	{ 'name': 's', 'cut': { 39315: ( 50.42, 2138.95 ), 39368: None }, 'inside': ( 70, 2100 ), 'room': { 39315: 0.9, 39368: 2.05 },
	  'trams': { 41135: ( 70.72, 2100.13 ), 41137: ( 66.63, 2097.53 ) }, 'old': ( 320, 321 ) },
]

def key_of( x, z ):
	return math.floor( ( x + 542000 - GE ) / CH ), math.floor( ( - z + 6589000 - GN ) / CH )

def origin( cx, cy ):
	return GE + cx * CH - 542000, - ( GN + cy * CH - 6589000 )

_packs = {}
def chunk( cx, cy ):
	pid = f'pk_o_{cx // 4}_{cy // 4}'
	if pid not in _packs:
		_packs[ pid ] = {}
		f = os.path.join( CITY, pid + '.txt' )
		if os.path.exists( f ):
			for line in open( f ):
				k, _, v = line.partition( '\t' ); _packs[ pid ][ k ] = v
	v = _packs[ pid ].get( f'{cx}_{cy}' )
	return json.loads( v ) if v else None

# ---- the lidar terrain, smoothed over 3 m (cars, posts) ----
# (a window round the bridges, x -200..500, z 1400..2400)
DT = rasterio.open( DTMF ); R0, C0 = DT.index( 542000 - 200, 6589000 - 1400 ); R1, C1 = DT.index( 542000 + 500, 6589000 - 2400 )
DTA = median_filter( DT.read( 1, window = ( ( R0, R1 ), ( C0, C1 ) ) ), 3 )
def dtm( x, z ):
	r, c = DT.index( x + 542000, 6589000 - z ); return float( DTA[ r - R0, c - C0 ] )

def smooth( b, x, z ):
	S = SMOOTH[ b[ 'name' ] ]; i = int( math.floor( x - S[ 'x0' ] ) ); j = int( math.floor( z - S[ 'z0' ] ) )
	A = S[ 'A' ]
	if 0 <= j < len( A ) and 0 <= i < len( A[ 0 ] ): return A[ j ][ i ]
	return None

KEYS = [ ( cx, cy ) for cx in range( 2004, 2009 ) for cy in range( 2373, 2380 ) ]
CH_DATA = { k: chunk( *k ) for k in KEYS }
CH_DATA = { k: v for k, v in CH_DATA.items() if v }
import copy
ORIG = copy.deepcopy( CH_DATA )

def pts( flat ): return [ ( flat[ k ], flat[ k + 1 ] ) for k in range( 0, len( flat ), 2 ) ]
def seglen( P ): return sum( math.dist( P[ k ], P[ k + 1 ] ) for k in range( len( P ) - 1 ) )

def width_at( p, s ):
	# the drawn width at s along the way (roads.js widthFn: the taper towards each end)
	X = p[ 11 ]; w = p[ 1 ]
	if not X: return w
	L = X[ 2 ]
	if X[ 3 ] and s < X[ 3 ]: return X[ 4 ] + ( w - X[ 4 ] ) * s / X[ 3 ]
	if X[ 7 ] and L - s < X[ 7 ]: return X[ 8 ] + ( w - X[ 8 ] ) * ( L - s ) / X[ 7 ]
	return w

changed = set()
NEW_PR, NEW_JC = {}, {}
report = []

for b in BRIDGES:

	# the cut line through the abutment vertices, and which side of it the bridge is
	ways = list( b[ 'cut' ] )
	if b[ 'cut' ][ 39368 if 39368 in b[ 'cut' ] else ways[ 1 ] ] is None:
		# the vertex of the second road nearest the first road's cut, across the road
		w0 = ways[ 0 ]; ax, az = b[ 'cut' ][ w0 ]; best = None
		for k, d in CH_DATA.items():
			for p in d[ 'w' ]:
				if len( p ) > 12 and p[ 12 ] == ways[ 1 ]:
					for q in pts( p[ 7 ] ):
						e = abs( q[ 1 ] - az )
						if best is None or e < best[ 0 ]: best = ( e, q )
		b[ 'cut' ][ ways[ 1 ] ] = best[ 1 ]
	A = b[ 'cut' ][ ways[ 0 ] ]; Bp = b[ 'cut' ][ ways[ 1 ] ]
	ux, uz = Bp[ 0 ] - A[ 0 ], Bp[ 1 ] - A[ 1 ]; ul = math.hypot( ux, uz ); ux /= ul; uz /= ul
	sgn = 1 if ( ux * ( b[ 'inside' ][ 1 ] - A[ 1 ] ) - uz * ( b[ 'inside' ][ 0 ] - A[ 0 ] ) ) > 0 else - 1
	def into( x, z, A = A, ux = ux, uz = uz, sgn = sgn ): return sgn * ( ux * ( z - A[ 1 ] ) - uz * ( x - A[ 0 ] ) ) # metres past the abutment
	b[ 'into' ] = into
	print( b[ 'name' ], 'cut', A, Bp )

	# ---- 1. the road pieces: the part past the abutment becomes deck ----
	deck_lines = []   # ( LineString, hw, left ext, right ext ) of the new road deck
	road_parts = {}   # way -> list of ( pts, ys ) on the bridge side (for the trams' heights)
	for k, d in CH_DATA.items():
		out = []
		for p in d[ 'w' ]:
			if not ( len( p ) > 12 and p[ 12 ] in b[ 'cut' ] ) or p[ 4 ] != 0 or not p[ 9 ]:
				out.append( p ); continue
			P = pts( p[ 7 ] ); ys = p[ 9 ]; cutv = b[ 'cut' ][ p[ 12 ] ]
			ins = [ into( *q ) for q in P ]
			if max( ins ) <= 0.5: out.append( p ); continue
			# split at the cut vertex (the piece may lie wholly on the bridge side)
			ic = next( ( i for i, q in enumerate( P ) if math.dist( q, cutv ) < 0.05 ), None )
			parts = []
			s0 = p[ 11 ][ 1 ] if p[ 11 ] else 0
			if ic is None or ic == 0 or ic == len( P ) - 1:
				parts.append( ( 0, len( P ) - 1, min( ins ) > - 0.5 ) )
			else:
				parts.append( ( 0, ic, ins[ 0 ] > 0 ) ); parts.append( ( ic, len( P ) - 1, ins[ - 1 ] > 0 ) )
			for i0, i1, deck in parts:
				sA = s0 + seglen( P[ : i0 + 1 ] )
				if not deck:
					q = list( p ); q[ 7 ] = [ c for xy in P[ i0 : i1 + 1 ] for c in xy ]; q[ 9 ] = ys[ i0 : i1 + 1 ]
					if q[ 11 ]: q[ 11 ] = list( q[ 11 ] ); q[ 11 ][ 1 ] = round( sA, 2 )
					out.append( q ); continue
				road_parts.setdefault( p[ 12 ], [] ).append( ( P[ i0 : i1 + 1 ], ys[ i0 : i1 + 1 ] ) )
				# deck, in sub-pieces of two segments so the slab follows the carriageway's taper
				for a in range( i0, i1, 2 ):
					e = min( a + 2, i1 )
					sa = s0 + seglen( P[ : a + 1 ] ); se = s0 + seglen( P[ : e + 1 ] )
					hw = max( width_at( p, sa ), width_at( p, se ), width_at( p, ( sa + se ) / 2 ) ) / 2
					q = list( p ); q[ 4 ] = 1; q[ 7 ] = [ c for xy in P[ a : e + 1 ] for c in xy ]; q[ 9 ] = ys[ a : e + 1 ]
					if q[ 11 ]: q[ 11 ] = list( q[ 11 ] ); q[ 11 ][ 1 ] = round( sa, 2 )
					q = q[ : 13 ] + [ None ]; q[ 13 ] = { 'hw': hw, 'room': b[ 'room' ][ p[ 12 ] ] } # ext filled below
					out.append( q ); deck_lines.append( q )
			changed.add( k )
		d[ 'w' ] = out

	# ---- 2. rails: split at the cut, the part on the bridge side rides on the deck ----
	rail_lines = []
	for k, d in CH_DATA.items():
		R = []
		for r in d.get( 'r', [] ):
			if r[ 0 ] != 1.07 or r[ 1 ] != 1:
				R.append( r ); continue
			P = pts( r[ 2: ] ); ins = [ into( *q ) for q in P ]
			L = LineString( P )
			# only the tram lines between the two roads (within 25 m of the cut's middle)
			mid = ( ( A[ 0 ] + Bp[ 0 ] ) / 2, ( A[ 1 ] + Bp[ 1 ] ) / 2 )
			if max( ins ) <= 0 or L.distance( Point( mid ) ) > 25:
				R.append( r ); continue
			cl = LineString( [ ( A[ 0 ] - ux * 30, A[ 1 ] - uz * 30 ), ( Bp[ 0 ] + ux * 30, Bp[ 1 ] + uz * 30 ) ] )
			X = L.intersection( cl )
			if X.is_empty:
				R.append( [ r[ 0 ], 2 ] + r[ 2: ] ); rail_lines.append( P ); changed.add( k ); continue
			sx = L.project( X ); n = len( P )
			acc = 0; Q1 = [ P[ 0 ] ]; Q2 = []
			for i in range( n - 1 ):
				l = math.dist( P[ i ], P[ i + 1 ] )
				if not Q2 and acc + l >= sx:
					t = ( sx - acc ) / l; xy = ( P[ i ][ 0 ] + ( P[ i + 1 ][ 0 ] - P[ i ][ 0 ] ) * t, P[ i ][ 1 ] + ( P[ i + 1 ][ 1 ] - P[ i ][ 1 ] ) * t )
					Q1.append( xy ); Q2 = [ xy, P[ i + 1 ] ]
				elif Q2: Q2.append( P[ i + 1 ] )
				else: Q1.append( P[ i + 1 ] )
				acc += l
			for Q in ( Q1, Q2 ):
				if len( Q ) < 2: continue
				on = into( ( Q[ 0 ][ 0 ] + Q[ - 1 ][ 0 ] ) / 2, ( Q[ 0 ][ 1 ] + Q[ - 1 ][ 1 ] ) / 2 ) > 0
				R.append( [ r[ 0 ], 2 if on else 1 ] + [ round( c, 2 ) for xy in Q for c in xy ] )
				if on: rail_lines.append( Q )
			changed.add( k )
		if 'r' in d: d[ 'r' ] = R

	# ---- 3. the tram deck between the roads, one piece a track, from the old tram deck's end to the cut ----
	def road_y( x, z ):
		best = []
		for way, L in road_parts.items():
			for P, ys in L:
				ls = LineString( P ); s = ls.project( Point( x, z ) ); acc = 0
				for i in range( len( P ) - 1 ):
					l = math.dist( P[ i ], P[ i + 1 ] )
					if acc + l >= s or i == len( P ) - 2:
						t = max( 0, min( 1, ( s - acc ) / l ) ); best.append( ( ls.distance( Point( x, z ) ), ys[ i ] + ( ys[ i + 1 ] - ys[ i ] ) * t ) ); break
					acc += l
		best.sort(); a, b2 = best[ 0 ], best[ 1 ] if len( best ) > 1 else best[ 0 ]
		wa, wb = 1 / ( a[ 0 ] + 0.1 ), 1 / ( b2[ 0 ] + 0.1 )
		return ( a[ 1 ] * wa + b2[ 1 ] * wb ) / ( wa + wb )

	tram_lines = []
	for tid, end in b[ 'trams' ].items():
		# the rail line this track's deck ends on: the bridge-side rail nearest the old deck's end
		cand = sorted( ( Point( end ).distance( LineString( Q ) ), Q ) for Q in rail_lines )
		if not cand: continue
		Q = cand[ 0 ][ 1 ]
		# from the old deck's end point (exactly) to the cut
		Q = sorted( Q, key = lambda q: - into( *q ) )
		Q = [ end ] + [ q for q in Q if into( *q ) < into( *end ) - 0.5 ]
		# old piece's direction: keep it (the tram ways are one-way)
		old = next( p for d in CH_DATA.values() for p in d[ 'w' ] if len( p ) > 12 and p[ 12 ] == tid and ( math.dist( pts( p[ 7 ] )[ 0 ], end ) < 0.05 or math.dist( pts( p[ 7 ] )[ - 1 ], end ) < 0.05 ) )
		if math.dist( pts( old[ 7 ] )[ - 1 ], end ) < 0.05: pass # the new piece starts where the old one ends
		else: Q = Q[ : : - 1 ] # the new piece ends where the old one starts
		# densify to ~8 m
		D = [ Q[ 0 ] ]
		for i in range( len( Q ) - 1 ):
			n = max( 1, round( math.dist( Q[ i ], Q[ i + 1 ] ) / 8 ) )
			for s in range( 1, n + 1 ): D.append( ( Q[ i ][ 0 ] + ( Q[ i + 1 ][ 0 ] - Q[ i ][ 0 ] ) * s / n, Q[ i ][ 1 ] + ( Q[ i + 1 ][ 1 ] - Q[ i ][ 1 ] ) * s / n ) )
		ys = [ round( road_y( *q ), 2 ) for q in D ]
		# the joint with the old deck keeps its height exactly
		oi = 0 if math.dist( pts( old[ 7 ] )[ 0 ], end ) < 0.05 else - 1
		if math.dist( D[ 0 ], end ) < 0.05: ys[ 0 ] = old[ 9 ][ oi ]
		else: ys[ - 1 ] = old[ 9 ][ oi ]
		mx, mz = D[ len( D ) // 2 ]
		k = key_of( mx, mz )
		q = [ 2, 5, 1, 1, 1, 0, 0, [ round( c, 2 ) for xy in D for c in xy ], 0, ys, 1, 0, tid, { 'hw': 1.6, 'room': 0 } ]
		CH_DATA[ k ][ 'w' ].append( q ); changed.add( k ); tram_lines.append( q )

	# ---- 4. slab edges: each piece's slab meets its neighbour's halfway across the gap; outside, the room the old deck has ----
	allp = deck_lines + tram_lines
	INFO = { id( q ): q[ 13 ] for q in allp }
	for q in allp:
		P = pts( q[ 7 ] ); info = INFO[ id( q ) ]; hw = info[ 'hw' ]
		mx = sum( x for x, _ in P ) / len( P ); mz = sum( z for _, z in P ) / len( P )
		dx, dz = P[ - 1 ][ 0 ] - P[ 0 ][ 0 ], P[ - 1 ][ 1 ] - P[ 0 ][ 1 ]; l = math.hypot( dx, dz ); dx /= l; dz /= l
		# left of the travel direction = ( dz, -dx ) in game x / z (x east, z south)
		ext = [ None, None, 0, 0 ]
		for si, sv in ( ( 0, 1 ), ( 1, - 1 ) ):
			lx, lz = dz * sv, - dx * sv; best = None
			for o in allp:
				if o is q: continue
				O = pts( o[ 7 ] ); ls = LineString( O ); d = ls.distance( Point( mx, mz ) )
				if d > 12: continue
				npnt = ls.interpolate( ls.project( Point( mx, mz ) ) )
				if ( npnt.x - mx ) * lx + ( npnt.y - mz ) * lz <= 0.5: continue
				if best is None or d < best[ 0 ]: best = ( d, INFO[ id( o ) ][ 'hw' ] )
			if best:
				gap = best[ 0 ] - hw - best[ 1 ]
				ext[ si ] = round( hw + max( 0.05, gap / 2 + 0.05 ), 2 ); ext[ 2 + si ] = 1
			else: ext[ si ] = round( hw + info[ 'room' ] + ( 0 if info[ 'room' ] < 1 else 0.35 ), 2 )
		q[ 13 ] = ext

	# the slab as a polygon (for the base map, barriers, the correction)
	slab = []
	for q in allp:
		P = pts( q[ 7 ] ); X = q[ 13 ]
		ls = LineString( P )
		slab.append( unary_union( [ ls.buffer( max( X[ 0 ], X[ 1 ] ), cap_style = 2 ) ] ) )
	b[ 'slab' ] = unary_union( slab ).buffer( 0.3, join_style = 2 )
	b[ 'pieces' ] = allp
	report.append( ( b[ 'name' ], len( deck_lines ), len( tram_lines ), round( b[ 'slab' ].area ) ) )

	# ---- 5. joint caps: the old deck end's caps are on the deck now, a new ground cap at the abutment ----
	for k, d in CH_DATA.items():
		J = d.get( 'jc', [] )
		for i in range( 0, len( J ), 5 ):
			if into( J[ i ], J[ i + 1 ] ) > 1 and b[ 'slab' ].contains( Point( J[ i ], J[ i + 1 ] ) ): J[ i + 4 ] = 1; changed.add( k )

	# ---- 6. neighbours' ghosts of these ways ----
	for k, d in CH_DATA.items():
		G = d.get( 'g', [] ); GI = d.get( 'gi', [] )
		for n in range( len( G ) // 10 ):
			if n < len( GI ) and GI[ n ] in b[ 'cut' ] and G[ n * 10 + 7 ] == 0:
				mx, mz = ( G[ n * 10 ] + G[ n * 10 + 3 ] ) / 2, ( G[ n * 10 + 1 ] + G[ n * 10 + 4 ] ) / 2
				if into( mx, mz ) > 0 and b[ 'slab' ].contains( Point( mx, mz ) ): G[ n * 10 + 7 ] = 1; changed.add( k )

	# ---- 7. what lies under the new slab on the ground: the base map's surfaces, raised pavements, fences ----
	S = b[ 'slab' ]
	for k, d in CH_DATA.items():
		if d.get( 'a' ):
			A2 = []
			for t, flat in d[ 'a' ]:
				pg = Polygon( pts( flat ) )
				if not pg.is_valid: pg = pg.buffer( 0 )
				if not pg.intersects( S ): A2.append( [ t, flat ] ); continue
				r = pg.difference( S ); changed.add( k )
				for g in ( r.geoms if hasattr( r, 'geoms' ) else [ r ] ):
					if g.geom_type == 'Polygon' and g.area > 0.5:
						A2.append( [ t, [ round( c, 2 ) for xy in list( g.exterior.coords )[ : - 1 ] for c in xy ] ] )
			d[ 'a' ] = A2
		for K in ( 'sw', 'swa' ):
			SW = d.get( K )
			if not SW: continue
			V = SW[ 'v' ]; I = SW[ 'i' ]; I2 = []
			for t in range( 0, len( I ), 3 ):
				a, bb, c = I[ t : t + 3 ]
				cx_ = ( V[ a * 2 ] + V[ bb * 2 ] + V[ c * 2 ] ) / 3; cz_ = ( V[ a * 2 + 1 ] + V[ bb * 2 + 1 ] + V[ c * 2 + 1 ] ) / 3
				if S.contains( Point( cx_, cz_ ) ): changed.add( k ); continue
				I2 += [ a, bb, c ]
			SW[ 'i' ] = I2
			E2 = []
			for e in SW.get( 'e', [] ):
				ls = LineString( pts( e ) )
				if not ls.intersects( S ): E2.append( e ); continue
				r = ls.difference( S ); changed.add( k )
				for g in ( r.geoms if hasattr( r, 'geoms' ) else [ r ] ):
					if g.geom_type == 'LineString' and g.length > 0.3: E2.append( [ round( c, 2 ) for xy in g.coords for c in xy ] )
			SW[ 'e' ] = E2
		if d.get( 'b' ):
			B2 = []
			for i in range( 0, len( d[ 'b' ] ), 5 ):
				if S.contains( Point( d[ 'b' ][ i + 1 ], d[ 'b' ][ i + 2 ] ) ): changed.add( k ); continue
				B2 += d[ 'b' ][ i : i + 5 ]
			d[ 'b' ] = B2

	# ---- 8. retaining walls of the walled embankment: gone past the abutment, a new end wall across the roads at it ----
	for k, d in CH_DATA.items():
		RW = d.get( 'rw' )
		if not RW: continue
		ox_k, oz_k = origin( *k )
		if b[ 'slab' ].distance( Polygon( [ ( ox_k, oz_k ), ( ox_k + 250, oz_k ), ( ox_k + 250, oz_k - 250 ), ( ox_k, oz_k - 250 ) ] ) ) > 40: continue
		R2 = []; had_end = False
		for i in range( 0, len( RW ), 8 ):
			w = RW[ i : i + 8 ]; ia, ib = into( w[ 0 ], w[ 1 ] ), into( w[ 3 ], w[ 4 ] )
			if ( ia <= 0.2 and ib <= 0.2 ) or b[ 'slab' ].distance( Point( ( w[ 0 ] + w[ 3 ] ) / 2, ( w[ 1 ] + w[ 4 ] ) / 2 ) ) > 30: R2 += w; continue
			changed.add( k )
			if w[ 7 ] < 0: had_end = True; continue # an end wall of the old deck
			if ia > 0.2 and ib > 0.2: continue
			# a wall along the bank that crosses the abutment: cut there
			t = ia / ( ia - ib ); x = w[ 0 ] + ( w[ 3 ] - w[ 0 ] ) * t; z = w[ 1 ] + ( w[ 4 ] - w[ 1 ] ) * t; y = w[ 2 ] + ( w[ 5 ] - w[ 2 ] ) * t
			if ia > 0.2: w = [ round( x, 2 ), round( z, 2 ), round( y, 2 ) ] + w[ 3 : ]
			else: w = w[ : 3 ] + [ round( x, 2 ), round( z, 2 ), round( y, 2 ) ] + w[ 6 : ]
			R2 += w
		if had_end:
			# the abutment's end wall: one wall across both roads and the tracks between them (outside = the open side under
			# the bridge), from the outer slab edge of one road to the other's
			ends = []
			for way, ( vx, vz ) in b[ 'cut' ].items():
				q = next( q for q in deck_lines if q[ 12 ] == way and min( math.dist( xy, ( vx, vz ) ) for xy in pts( q[ 7 ] ) ) < 0.05 )
				X = q[ 13 ]; P = pts( q[ 7 ] )
				dx, dz = P[ - 1 ][ 0 ] - P[ 0 ][ 0 ], P[ - 1 ][ 1 ] - P[ 0 ][ 1 ]; l = math.hypot( dx, dz ); lx, lz = dz / l, - dx / l
				yv = q[ 9 ][ 0 ] if math.dist( P[ 0 ], ( vx, vz ) ) < 0.05 else q[ 9 ][ - 1 ]
				a = ( vx + lx * X[ 0 ], vz + lz * X[ 0 ] ); c = ( vx - lx * X[ 1 ], vz - lz * X[ 1 ] )
				# a -> b with the open side (bridge) on the outside: outside = ( uz, -ux ) of a -> b
				ax, az, bx, bz = a[ 0 ], a[ 1 ], c[ 0 ], c[ 1 ]
				wx, wz = bx - ax, bz - az; ww = math.hypot( wx, wz ); ox_, oz_ = wz / ww, - wx / ww
				if into( vx + ox_, vz + oz_ ) < 0: ax, az, bx, bz = bx, bz, ax, az
				# the outer end of this road's wall (the one farther from the other road)
				o = [ q2 for q2 in b[ 'cut' ].values() if q2 != ( vx, vz ) ][ 0 ]
				e = ( ax, az ) if math.dist( ( ax, az ), o ) > math.dist( ( bx, bz ), o ) else ( bx, bz )
				ends.append( ( e[ 0 ], e[ 1 ], yv, dtm( vx, vz ) ) )
			( ax, az, ay, fa ), ( bx, bz, by, fb ) = ends
			wx, wz = bx - ax, bz - az; ww = math.hypot( wx, wz )
			if into( ( ax + bx ) / 2 + wz / ww, ( az + bz ) / 2 - wx / ww ) < 0: ( ax, az, ay, fa ), ( bx, bz, by, fb ) = ( bx, bz, by, fb ), ( ax, az, ay, fa )
			R2 += [ round( ax, 2 ), round( az, 2 ), round( ay, 2 ), round( bx, 2 ), round( bz, 2 ), round( by, 2 ), round( min( fa, fb ), 2 ), - 6 ]
		d[ 'rw' ] = R2

	# ---- 9. piers under the new spans: a row about every 20 m, clear of the streets below and of the abutment ----
	others = []
	for d in CH_DATA.values():
		for p in d[ 'w' ]:
			if p[ 4 ] == 0 and not ( len( p ) > 12 and p[ 12 ] in b[ 'cut' ] ): others.append( LineString( pts( p[ 7 ] ) ).buffer( p[ 1 ] / 2 + 0.6 ) )
	others = unary_union( others )
	oldrows = []
	for d in CH_DATA.values():
		PR = d.get( 'pr', [] )
		for i in range( 0, len( PR ), 7 ): oldrows.append( ( PR[ i ], PR[ i + 1 ] ) )
	for q in allp:
		P = pts( q[ 7 ] ); X = q[ 13 ]; ls = LineString( P ); L = ls.length
		for s in np.arange( 4, L + 0.01, 1.0 ):
			pnt = ls.interpolate( s ); x, z = pnt.x, pnt.y
			if into( x, z ) < 6: continue
			if any( math.dist( ( x, z ), o ) < 17 for o in oldrows ): continue
			a = ls.interpolate( max( 0, s - 1 ) ); c = ls.interpolate( min( L, s + 1 ) )
			dx, dz = c.x - a.x, c.y - a.y; l = math.hypot( dx, dz ); lx, lz = dz / l, - dx / l
			off = ( X[ 0 ] - X[ 1 ] ) / 2; half = ( X[ 0 ] + X[ 1 ] ) / 2 - ( 0.6 if q[ 10 ] else 0.9 )
			rx, rz = x + lx * off, z + lz * off
			row = LineString( [ ( rx - lx * half, rz - lz * half ), ( rx + lx * half, rz + lz * half ) ] )
			if row.intersects( others ): continue
			# the deck's height here
			acc = 0; yy = q[ 9 ][ - 1 ]
			for i in range( len( P ) - 1 ):
				ll = math.dist( P[ i ], P[ i + 1 ] )
				if acc + ll >= s: yy = q[ 9 ][ i ] + ( q[ 9 ][ i + 1 ] - q[ 9 ][ i ] ) * ( s - acc ) / ll; break
				acc += ll
			foot = dtm( rx, rz )
			if yy - foot < 3.0: continue
			k = key_of( rx, rz )
			NEW_PR.setdefault( k, [] ).extend( [ round( rx, 2 ), round( rz, 2 ), round( math.atan2( dx, dz ) - math.pi / 2, 2 ), round( half, 2 ), round( foot, 2 ), round( yy - 1.0, 2 ), 0 ] )
			oldrows.append( ( x, z ) ); changed.add( k )

for k, R in NEW_PR.items(): CH_DATA[ k ][ 'pr' ] = CH_DATA[ k ].get( 'pr', [] ) + R

# ---- 10. the terrain correction: the embankment out from under the slab (lidar ground - the game's smoothed terrain) ----
NE = 252
CX = {}
for k in CH_DATA:
	ox, oz = origin( *k )
	rows = []
	for j in range( - 1, 251 ):
		vals = []
		for i in range( - 1, 251 ):
			x, z = ox + i + 0.5, oz - j - 0.5; v = 0.0
			for b in BRIDGES:
				t = b[ 'into' ]( x, z )
				if t < 0.5: continue
				dd = b[ 'slab' ].distance( Point( x, z ) )
				if dd > 6: continue
				sm = smooth( b, x, z )
				if sm is None: continue
				diff = dtm( x, z ) - sm
				if diff > - 0.1: continue
				wl = 1 if dd <= 1 else max( 0, 1 - ( dd - 1 ) / 5 ); wl = wl * wl * ( 3 - 2 * wl )
				wa = min( 1, max( 0, ( t - 0.5 ) / 7 ) ); wa = wa * wa * ( 3 - 2 * wa )
				v = min( v, diff * wl * wa )
			vals.append( int( round( v * 100 ) ) )
		# runs of non-zero cells: [ j, i0, v, dv, ... ]
		i = 0
		while i < len( vals ):
			if vals[ i ] == 0: i += 1; continue
			i0 = i; run = []
			while i < len( vals ) and vals[ i ] != 0: run.append( vals[ i ] ); i += 1
			rows.append( [ j, i0 - 1, run[ 0 ] ] + [ run[ q ] - run[ q - 1 ] for q in range( 1, len( run ) ) ] )
	if rows: CX[ k ] = rows; changed.add( k )

# ---- out: per chunk, the keys that changed (whole), and a check that the map is the one this was made for ----
out = { 'v': 1, 'chunks': {}, 'slabs': [] }
for b in BRIDGES:
	g = b[ 'slab' ].simplify( 0.3 )
	for q in ( g.geoms if hasattr( g, 'geoms' ) else [ g ] ): out[ 'slabs' ].append( [ round( c, 2 ) for xy in list( q.exterior.coords )[ : - 1 ] for c in xy ] )
for k in sorted( changed ):
	d, o = CH_DATA[ k ], ORIG[ k ]
	e = {}
	for K in ( 'w', 'r', 'g', 'a', 'sw', 'swa', 'b', 'rw', 'pr', 'jc' ):
		if K in d and json.dumps( d[ K ] ) != json.dumps( o.get( K ) ): e[ K ] = d[ K ]
	if k in CX: e[ 'cx' ] = CX[ k ]
	if not e: continue
	w0 = next( ( p for p in o[ 'w' ] if len( p ) > 12 and p[ 12 ] is not None ), None )
	e[ 'chk' ] = [ len( o[ 'w' ] ), w0[ 12 ], w0[ 7 ][ 0 ], w0[ 7 ][ 1 ] ] if w0 else [ len( o.get( 'w', [] ) ) ]
	out[ 'chunks' ][ f'{k[ 0 ]}_{k[ 1 ]}' ] = e
dst = os.path.join( ROOT, 'public', 'deckext.json' )
json.dump( out, open( dst, 'w' ), separators = ( ',', ':' ) )
print( 'report', report )
print( 'chunks', { k: list( v ) for k, v in out[ 'chunks' ].items() } )
print( 'bytes', os.path.getsize( dst ), 'piers', sum( len( v ) // 7 for v in NEW_PR.values() ) )
