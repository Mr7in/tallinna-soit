# Dresses a street circuit as a race track (Martin, 5 Dec 2026: every circuit is finished better than the city round it; the
# two Linnaring layouts in Lasnamäe are built out in full, with a paddock). From the lap line in src/tracks-data.json and the
# published map it works out where the asphalt ends on both sides and lays, always BESIDE the carriageway and never on it
# (everything stays up in free roam and the street stays open):
#   red and white kerbs on the inside of every corner and on its exit, tyre walls and catch fences on the outside, advertising
#   boards along the straights, braking boards, marshal posts at the gates, the start gantry, line and grid, flag poles,
#   grandstands, and the paddock (team tents with a rally car in each, transporters, a gravel pad).
# Writes src/raceway-data.json for src/raceway.js.      python3 scripts/tracks/dress.py      (needs public/city)
# Run it again after linnaring.py and after scripts/cuttings/laagna.py (it keeps things off the rock walls).
import json, math, os, sys
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import citydata
CITY = os.path.join( ROOT, 'public', 'city' ); OE, ON = 542000, 6589000
TRACKS = { t[ 'id' ]: t for t in json.load( open( os.path.join( ROOT, 'src', 'tracks-data.json' ) ) ) }
CUTS = json.load( open( os.path.join( ROOT, 'src', 'cuttings-data.json' ) ) )
# what only a person can decide: where the paddock and the stands go (metres along the lap from the start line, side of travel,
# metres beyond the asphalt edge), read off the orthophoto
SITES = {
	# Laagna tee: everything on the wide median (left of the eastbound carriageway), the road bridge is 105..125 m after the line
	'linnaring2007': dict( name = 'LINNARING 2007', side = - 1, tents = ( 18, 96, 5.2 ), lorries = [ ( 136, 4.6 ), ( 152, 4.6 ), ( 168, 4.6 ) ], stands = [ ( - 78, - 40, 5.5 ) ], pad = None, flagrow = ( - 34, 14, 2.6 ) ),
	# Smuuli tee: the meadow between the two carriageways, right of travel, before the line (a power pylon stands 78 m after it)
	'linnaring2006': dict( name = 'LINNARING 2006', side = 1, tents = ( - 112, - 18, 10 ), lorries = [ ( - 100, 23 ), ( - 82, 23 ), ( - 64, 23 ), ( - 46, 23 ) ], stands = [ ( 10, 50, 7 ) ], pad = ( - 120, - 10, 3.5, 30 ), flagrow = ( - 40, 10, 3.2 ) ),
}
TEAMS = 10; CARS = [ 'rally', 'evo', 'celica', 'gryaris', 'fiesta', 'delta', 'pikes' ]

# ---- the map ----
ways, areas = [], {}
man = citydata.manifest( CITY ); gE, gN, CH = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]
xs = [ v for t in TRACKS.values() if t[ 'id' ] in SITES for v in t[ 'pts' ][ 0::3 ] ]; zs = [ v for t in TRACKS.values() if t[ 'id' ] in SITES for v in t[ 'pts' ][ 1::3 ] ]
box = ( min( xs ) - 300 + OE, ON - max( zs ) - 300, max( xs ) + 300 + OE, ON - min( zs ) + 300 )
raw = list( citydata.chunks( CITY, box ) )
for cx, cy, d in raw: areas[ ( cx, cy ) ] = [ a for a in d.get( 'a' ) or [] if a[ 0 ] in ( 0, 1, 3, 4, 5, 6 ) ]
WG = {}
for w in citydata.ways( CITY, raw = raw ).values():
	if w[ 'type' ] != 0 or w[ 'kind' ] > 4: continue
	for a, b in zip( w[ 'pts' ], w[ 'pts' ][ 1: ] ):
		for i in range( int( ( min( a[ 0 ], b[ 0 ] ) - 12 ) // 24 ), int( ( max( a[ 0 ], b[ 0 ] ) + 12 ) // 24 ) + 1 ):
			for j in range( int( ( min( a[ 1 ], b[ 1 ] ) - 12 ) // 24 ), int( ( max( a[ 1 ], b[ 1 ] ) + 12 ) // 24 ) + 1 ): WG.setdefault( ( i, j ), [] ).append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2, a[ 3 ], b[ 3 ] ) )
def onWay( x, z, y = None, pad = 0.0 ):
	for ax, az, bx, bz, hw, ya, yb in WG.get( ( int( x // 24 ), int( z // 24 ) ), [] ):
		dx = bx - ax; dz = bz - az; t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
		if math.hypot( x - ax - dx * t, z - az - dz * t ) < hw + pad and ( y is None or abs( ya + ( yb - ya ) * t - y ) < 3 ): return True
	return False
def pip( x, z, fl ):
	c = False; n = len( fl ) // 2
	for i in range( n ):
		j = ( i - 1 ) % n; xi, zi, xj, zj = fl[ i * 2 ], fl[ i * 2 + 1 ], fl[ j * 2 ], fl[ j * 2 + 1 ]
		if ( zi > z ) != ( zj > z ) and x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi: c = not c
	return c
def onArea( x, z ): return any( pip( x, z, a[ 1 ] ) for a in areas.get( ( int( ( x + OE - gE ) // CH ), int( ( ON - z - gN ) // CH ) ), [] ) )
WALLS = {}
for k, v in CUTS.items():
	for q in range( 0, len( v ), 12 ): WALLS[ ( v[ q ], v[ q + 1 ], v[ q + 3 ], v[ q + 4 ] ) ] = 1
WALLS = list( WALLS )
def wallSide( x, z ): # metres outside the nearest rock wall (negative: on the floor), or None when none is within 14 m
	best = None
	for ax, az, bx, bz in WALLS:
		if abs( ax - x ) > 40 or abs( az - z ) > 40: continue
		l = math.hypot( bx - ax, bz - az ) or 1; ux = ( bx - ax ) / l; uz = ( bz - az ) / l; t = ( ( x - ax ) * ux + ( z - az ) * uz ) / l
		if t < - 0.1 or t > 1.1: continue
		o = ( x - ax ) * uz - ( z - az ) * ux
		if abs( o ) < 14 and ( best is None or abs( o ) < abs( best ) ): best = o
	return best
def free( x, z, y, pad = 0.5 ): # a thing may stand here: off every carriageway and yard, off the rock
	if onWay( x, z, y, pad ): return False
	ws = wallSide( x, z )
	if ws is not None: return - 9 < ws < - 0.7 # on the shoulder at the foot of the rock, clear of the face
	return not onArea( x, z )

out = {}
for tid, S in SITES.items():
	T = TRACKS[ tid ]; f = T[ 'pts' ]; P = [ ( f[ i ], f[ i + 1 ], f[ i + 2 ] ) for i in range( 0, len( f ), 3 ) ]
	if math.hypot( P[ 0 ][ 0 ] - P[ - 1 ][ 0 ], P[ 0 ][ 1 ] - P[ - 1 ][ 1 ] ) < 0.5: P.pop()
	# resample the closed lap at 1 m
	L = [ 0 ]
	for i in range( len( P ) ): a = P[ i ]; b = P[ ( i + 1 ) % len( P ) ]; L.append( L[ - 1 ] + math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) )
	LEN = L[ - 1 ]; n = int( LEN ); Q = []; k = 0
	for q in range( n ):
		s = q * LEN / n
		while L[ k + 1 ] < s: k += 1
		a = P[ k ]; b = P[ ( k + 1 ) % len( P ) ]; t = ( s - L[ k ] ) / ( L[ k + 1 ] - L[ k ] or 1 ); Q.append( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * t, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * t ] )
	step = LEN / n; W = lambda i: Q[ i % n ]
	hd = [ math.atan2( W( i + 2 )[ 1 ] - W( i - 2 )[ 1 ], W( i + 2 )[ 0 ] - W( i - 2 )[ 0 ] ) for i in range( n ) ]
	wrap = lambda a: ( a + math.pi ) % ( 2 * math.pi ) - math.pi
	nrm = lambda i, sd: ( - math.sin( hd[ i % n ] ) * sd, math.cos( hd[ i % n ] ) * sd ) # sd 1: right of travel, -1: left
	# where the asphalt ends on each side
	def edge( i, sd ):
		x, z, y = W( i ); nx, nz = nrm( i, sd ); d = 0; miss = 0; last = 0
		hard = lambda px, pz: onWay( px, pz, y ) or ( onArea( px, pz ) and ( wallSide( px, pz ) or - 1 ) < - 0.3 )
		while d < 26:
			d += 0.25
			ws = wallSide( x + nx * d, z + nz * d )
			if ws is not None and ws > - 0.3: return None # the rock: no edge to stand things beyond
			if hard( x + nx * d, z + nz * d ): last = d; miss = 0
			else:
				miss += 1
				if miss >= 4: return last
		return None
	ED = { 1: [ edge( i, 1 ) for i in range( n ) ], - 1: [ edge( i, - 1 ) for i in range( n ) ] }
	# in a rock cutting the outer edge is the carriageway's own (ways only): the shoulder between it and the rock is free
	def wayEdge( i, sd ):
		x, z, y = W( i ); nx, nz = nrm( i, sd ); d = 0
		while d < 20 and onWay( x + nx * d, z + nz * d, y ): d += 0.25
		return d if d < 20 else None
	for sd in ( 1, - 1 ):
		for i in range( n ):
			if ED[ sd ][ i ] is None:
				x, z, y = W( i ); nx, nz = nrm( i, sd ); d = wayEdge( i, sd )
				if d is not None and ( wallSide( x + nx * ( d + 1.5 ), z + nz * ( d + 1.5 ) ) or 0 ) < - 0.7: ED[ sd ][ i ] = d
	# the edge as a calm line: the median of 9 m (a gully, a path joining or a parked van must not make it jump)
	for sd in ( 1, - 1 ):
		src = ED[ sd ][ : ]
		for i in range( n ):
			if src[ i ] is None: continue
			w = sorted( v for v in ( src[ ( i + q ) % n ] for q in range( - 4, 5 ) ) if v is not None )
			if len( w ) >= 5: ED[ sd ][ i ] = w[ len( w ) // 2 ]
	def at( i, sd, off ): # a point `off` metres beyond the asphalt edge
		i %= n; d = ED[ sd ][ i ]
		if d is None: return None
		nx, nz = nrm( i, sd ); x, z, y = Q[ i ]; return ( x + nx * ( d + off ), z + nz * ( d + off ), y )
	turn = [ wrap( hd[ ( i + 10 ) % n ] - hd[ ( i - 10 ) % n ] ) for i in range( n ) ] # over 20 m; positive: a right-hander
	# corners: stretches turning 14 degrees or more within 20 m
	runs = []; i = 0; flag = [ abs( t ) > math.radians( 14 ) for t in turn ]
	while i < n:
		if not flag[ i ]: i += 1; continue
		j = i
		while j < n and flag[ j ]: j += 1
		runs.append( [ i, j ] ); i = j
	merged = []
	for r in runs:
		if merged and r[ 0 ] - merged[ - 1 ][ 1 ] < 18 and ( turn[ r[ 0 ] ] > 0 ) == ( turn[ merged[ - 1 ][ 0 ] ] > 0 ): merged[ - 1 ][ 1 ] = r[ 1 ]
		else: merged.append( r )
	corners = []
	for a, b in merged:
		ang = sum( wrap( hd[ ( i + 1 ) % n ] - hd[ i % n ] ) for i in range( a - 8, b + 8 ) )
		if abs( ang ) > math.radians( 22 ): corners.append( ( a - 6, b + 6, 1 if ang > 0 else - 1, abs( math.degrees( ang ) ) ) )
	inCorner = lambda i: any( ( a - 14 ) <= ( i % n ) <= ( b + 14 ) or ( a - 14 ) <= ( i % n ) - n <= ( b + 14 ) or ( a - 14 ) <= ( i % n ) + n <= ( b + 14 ) for a, b, _, _ in corners )
	R = dict( name = S[ 'name' ], len = round( LEN ), kerbs = [], tyres = [], fences = [], boards = [], brake = [], posts = [], flags = [], grid = [], tents = [], cars = [], lorries = [], stands = [], pads = [], cones = [] )
	r2 = lambda v: round( v, 2 )
	def strip( i0, i1, sd, o0, o1 ): # runs of kerb points [ x, z, y, nx, nz ] along the edge (o0..o1 across, outwards positive)
		cur = []
		for i in range( i0, i1 ):
			d = ED[ sd ][ i % n ]
			if d is None: 
				if len( cur ) > 35: R[ 'kerbs' ].append( dict( o = [ o0, o1 ], p = cur ) )
				cur = []; continue
			# the edge distance jumps where a side street opens: no kerb across it
			dp = ED[ sd ][ ( i - 1 ) % n ]
			if dp is not None and abs( d - dp ) > 1.2:
				if len( cur ) > 35: R[ 'kerbs' ].append( dict( o = [ o0, o1 ], p = cur ) )
				cur = []
			nx, nz = nrm( i, sd ); x, z, y = W( i ); cur += [ r2( x + nx * d ), r2( z + nz * d ), r2( y ), round( nx, 3 ), round( nz, 3 ) ]
		if len( cur ) > 35: R[ 'kerbs' ].append( dict( o = [ o0, o1 ], p = cur ) )
	def line( i0, i1, sd, off, key, gap = 1 ):
		cur = []
		for i in range( i0, i1, gap ):
			p = at( i, sd, off )
			if p is None or not free( p[ 0 ], p[ 1 ], p[ 2 ] ):
				if len( cur ) >= 6: R[ key ].append( cur )
				cur = []; continue
			cur += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]
		if len( cur ) >= 6: R[ key ].append( cur )
	for a, b, sd, ang in corners:
		strip( a, b, sd, - 0.35, 0.85 ) # inside, apex kerb
		strip( b - 4, b + ( 26 if ang > 45 else 14 ), - sd, - 0.35, 0.85 ) # exit kerb on the outside
		if ang > 45: strip( a - 16, a + 4, - sd, - 0.35, 0.85 ) # and the turn-in
		if ang > 38:
			line( a - 6, b + 12, - sd, 1.3, 'tyres' ); line( a - 10, b + 16, - sd, 2.6, 'fences', 2 )
			for q, m in enumerate( ( 150, 100, 50 ) ):
				for side in ( - sd, sd ):
					p = at( a + 6 - m, side, 1.1 )
					if p and free( p[ 0 ], p[ 1 ], p[ 2 ] ) and not inCorner( a + 6 - m ): R[ 'brake' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( hd[ ( a + 6 - m ) % n ], 3 ), m ] ); break
			# flags behind the fence on the outside of the corner
			mid = ( a + b ) // 2
			for q in range( - 2, 3 ):
				p = at( mid + q * 6, - sd, 4.2 )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 1.0 ): R[ 'flags' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), 'C', len( R[ 'flags' ] ) ] )
	# boards along the straights, both sides, 26 m apart
	nb = 0
	for i in range( 0, n, 26 ):
		if inCorner( i ): continue
		for sd in ( 1, - 1 ):
			p = at( i + ( 13 if sd < 0 else 0 ), sd, 1.5 ); q = at( i + ( 13 if sd < 0 else 0 ), sd, 2.6 )
			if p and q and free( p[ 0 ], p[ 1 ], p[ 2 ] ) and free( q[ 0 ], q[ 1 ], q[ 2 ] ):
				j = ( i + ( 13 if sd < 0 else 0 ) ) % n; ok = all( ( lambda e: e and free( e[ 0 ], e[ 1 ], e[ 2 ] ) )( at( j + dj, sd, 1.5 ) ) for dj in ( - 2, 2 ) )
				if ok: nx, nz = nrm( j, sd ); R[ 'boards' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( - nx, - nz ), 3 ), nb ] ); nb += 1
	# marshal posts at the gates
	GI = [ int( round( L[ g ] / step ) ) % n for g in T[ 'gates' ] ]
	for g in GI[ 1: ]:
		for sd in ( 1, - 1 ):
			p = at( g - 12, sd, 3.4 )
			if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 1.2 ): nx, nz = nrm( g - 12, sd ); R[ 'posts' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( - nx, - nz ), 3 ) ] ); break
	# start: gantry over the carriageway (legs beyond both edges), the line, the grid
	g0 = GI[ 0 ]; dl, dr = ED[ - 1 ][ g0 ], ED[ 1 ][ g0 ]
	assert dl is not None and dr is not None, 'no carriageway edges at the start of ' + tid
	x, z, y = Q[ g0 ]; nx, nz = nrm( g0, 1 ); c = ( dr - dl ) / 2
	legs = [ ( x + nx * ( dr + 1.0 ), z + nz * ( dr + 1.0 ) ), ( x - nx * ( dl + 1.0 ), z - nz * ( dl + 1.0 ) ) ]
	assert all( free( lx, lz, y, 0.3 ) for lx, lz in legs ), 'a gantry leg of %s would stand on a street' % tid
	R[ 'gantry' ] = [ r2( x + nx * c ), r2( z + nz * c ), r2( y ), round( hd[ g0 ], 4 ), r2( ( dl + dr ) / 2 + 1.0 ) ]
	R[ 'line' ] = [ r2( x + nx * c ), r2( z + nz * c ), r2( y ), round( hd[ g0 ], 4 ), r2( ( dl + dr ) / 2 ) ]
	for k in range( 10 ):
		i = g0 - 8 - k * 7; px, pz, py = W( i ); mx, mz = nrm( i, 1 ); o = 2.0 if k % 2 else - 2.0
		R[ 'grid' ].append( [ r2( px + mx * o ), r2( pz + mz * o ), r2( py ), round( hd[ i % n ], 4 ) ] )
	# flags along the start straight: the national and the city flag in turn
	a, b, off = S[ 'flagrow' ]
	for sd in ( 1, - 1 ):
		for q, i in enumerate( range( g0 + a, g0 + b + 1, 5 ) ):
			p = at( i, sd, off )
			if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 0.8 ): R[ 'flags' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), 'N' if q % 2 == 0 else 'T', q ] )
	# the paddock
	sd = S[ 'side' ]; a, b, off = S[ 'tents' ]; k = 0
	for i in range( g0 + a, g0 + b - 3, 7 ):
		p = at( i, sd, off )
		if not p: continue
		nx, nz = nrm( i, sd ); ok = all( free( p[ 0 ] + nx * e + math.cos( hd[ i % n ] ) * f, p[ 1 ] + nz * e + math.sin( hd[ i % n ] ) * f, p[ 2 ], 0.6 ) for e in ( - 3, 0, 3 ) for f in ( - 2.6, 2.6 ) )
		if not ok: continue
		yaw = round( math.atan2( - nx, - nz ), 3 ) # the open front towards the track
		R[ 'tents' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), yaw, k % TEAMS ] ); R[ 'cars' ].append( [ r2( p[ 0 ] + nx * 0.3 ), r2( p[ 1 ] + nz * 0.3 ), yaw, CARS[ k % len( CARS ) ] ] )
		f = at( i + 3, sd, off - 3.6 )
		if f and free( f[ 0 ], f[ 1 ], f[ 2 ], 0.8 ): R[ 'flags' ].append( [ r2( f[ 0 ] ), r2( f[ 1 ] ), 'M', k % TEAMS ] )
		k += 1
	for q, ( ds, off ) in enumerate( S[ 'lorries' ] ):
		i = g0 + ds; p = at( i, sd, off )
		if p and all( free( p[ 0 ] + math.cos( hd[ i % n ] ) * e, p[ 1 ] + math.sin( hd[ i % n ] ) * e, p[ 2 ], 1.6 ) for e in ( - 5, 0, 5 ) ): R[ 'lorries' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.pi / 2 - hd[ i % n ], 3 ), q % TEAMS ] )
	for a, b, off in S[ 'stands' ]:
		i = g0 + ( a + b ) // 2; p = at( i, sd, off ); nx, nz = nrm( i, sd )
		if p and all( free( p[ 0 ] + math.cos( hd[ i % n ] ) * e + nx * f, p[ 1 ] + math.sin( hd[ i % n ] ) * e + nz * f, p[ 2 ], 0.8 ) for e in ( a - ( a + b ) / 2, 0, b - ( a + b ) / 2 ) for f in ( - 2.5, 2.5 ) ): R[ 'stands' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( - nx, - nz ), 3 ), b - a ] )
	if S[ 'pad' ]:
		a, b, o0, o1 = S[ 'pad' ]; left = []; right = []
		for i in range( g0 + a, g0 + b + 1, 4 ):
			p = at( i, sd, o0 ); q = at( i, sd, o1 )
			if p and q: left += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]; right += [ r2( q[ 0 ] ), r2( q[ 1 ] ) ]
		R[ 'pads' ].append( [ left, right ] )
	xs = [ q[ 0 ] for q in Q ]; zs = [ q[ 1 ] for q in Q ]; R[ 'box' ] = [ r2( min( xs ) ), r2( min( zs ) ), r2( max( xs ) ), r2( max( zs ) ) ]
	out[ tid ] = R
	print( tid, '%d m, %d corners (%s deg)' % ( LEN, len( corners ), ', '.join( '%d' % c[ 3 ] for c in corners ) ), ' '.join( '%s %d' % ( k, len( v ) ) for k, v in R.items() if isinstance( v, list ) and k not in ( 'gantry', 'line', 'box' ) ) )
json.dump( out, open( os.path.join( ROOT, 'src', 'raceway-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'wrote src/raceway-data.json', os.path.getsize( os.path.join( ROOT, 'src', 'raceway-data.json' ) ), 'bytes' )
