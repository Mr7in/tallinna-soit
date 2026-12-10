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
import citydata, buildings
CITY = os.path.join( ROOT, 'public', 'city' ); OE, ON = 542000, 6589000
TRACKS = { t[ 'id' ]: t for t in json.load( open( os.path.join( ROOT, 'src', 'tracks-data.json' ) ) ) }
# the map's own circuits too (Kloostrimetsa ring lives in public/city/game.json)
try:
	for t in json.load( open( os.path.join( ROOT, 'public', 'city', 'game.json' ) ) ).get( 'tracks', [] ):
		if t.get( 'id' ) and t[ 'id' ] not in TRACKS: TRACKS[ t[ 'id' ] ] = t
except Exception as e: print( 'game.json tracks:', e )
CUTS = json.load( open( os.path.join( ROOT, 'src', 'cuttings-data.json' ) ) )
# what only a person can decide: where the paddock and the stands go (metres along the lap from the start line, side of travel,
# metres beyond the asphalt edge), read off the orthophoto
SITES = {
	# Laagna tee: everything on the wide median (left of the eastbound carriageway), the road bridge is 105..125 m after the line
	'linnaring2007': dict( name = 'LINNARING 2007', side = - 1, tents = ( 18, 96, 5.2 ), lorries = [ ( 136, 4.6 ), ( 152, 4.6 ), ( 168, 4.6 ) ], stands = [ ( - 78, - 40, 5.5 ) ], pad = None, flagrow = ( - 34, 14, 2.6 ) ),
	# Smuuli tee: the meadow between the two carriageways, right of travel, before the line (a power pylon stands 78 m after it)
	'linnaring2006': dict( name = 'LINNARING 2006', side = 1, tents = ( - 112, - 18, 10 ), lorries = [ ( - 100, 23 ), ( - 82, 23 ), ( - 64, 23 ), ( - 46, 23 ) ], stands = [ ( 10, 50, 7 ) ], pad = ( - 120, - 10, 3.5, 30 ), flagrow = ( - 40, 10, 3.2 ) ,
		# Narva mnt / Smuuli tee (Martin, 6 Dec 2026, drew the racing line on a screenshot): the corner is dressed by hand. The
		# automatic pass found the outside edge across the far carriageway of Narva mnt and stood the exit tyres in the mouth of
		# Smuuli tee, where every car ran into them. Now three kerbs on the racing line, no tyres or fences in the corner:
		# the end of the median island on Narva mnt, the tip of the grass triangle (one run round the tip, from the lights),
		# and Smuuli tee's east edge as one straight line from the mouth. Lap points are metres along the lap (1 m resample).
		hand = [ dict( clear = ( 4478, - 1100, 44 ),
			island = ( 1138, 1168 ), # kerb along the island's edge, left of travel, up to its tip
			apex = ( ( 1156, 1168 ), ( 1186, 1200 ), 2.5, 1196 ), # Narva side, Smuuli side, tip radius, lap metre where it starts on Smuuli
			line = ( - 1, 1206, 1240, ( 4492.0, - 1105.0 ), 1230 ) ) ] ), # side, fit range, first point near, last lap metre
	# Kloostrimetsa ring (Martin, 6 Dec 2026: "a forest road should look like a rally stage"): a forest stage, not a street
	# circuit. No kerbs, tyre walls or catch fences; instead plastic tape on thin posts along the verges (knocked flat by a car,
	# the tape goes down with its post), galvanised crash barrier on the outside of the corners, red and white curve chevrons
	# where the road turns, and foam pads round the trees standing close to the road (raceway.js, from the map's trees).
	'kloostrimetsa3': dict( name = 'KLOOSTRIMETSA RING', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), style = 'forest', gantry = 'if-free' ),
	# Õismäe ring: no paddock (the oval runs between blocks of flats), only what every circuit gets; flags beside the start
	# Martin, 10 Dec 2026: every circuit dressed. No paddock on these (so no ad boards), the start gantry only where its legs are free.
	'vanalinn2': dict( name = 'VANALINNA RING', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), gantry = 'if-free' ),
	'pirita2': dict( name = 'PIRITA RANNATEE', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), gantry = 'if-free' ),
	'mustamae2': dict( name = 'MUSTAMÄE RING', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), gantry = 'if-free' ),
	'lasnamae2': dict( name = 'LASNAMÄE KANAL', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), gantry = 'if-free' ),
	# the pine roads of Nõmme and the klint road to Rannamõisa: forest stages like Kloostrimetsa
	'nomme': dict( name = 'NÕMME METSARING', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), style = 'forest', gantry = 'if-free' ),
	'rannamoisa': dict( name = 'RANNAMÕISA PANKRANNIK', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ), style = 'forest', gantry = 'if-free' ),
	'oismae': dict( name = 'ÕISMÄE RING', side = 1, tents = ( 0, 0, 0 ), lorries = [], stands = [], pad = None, flagrow = ( - 30, 10, 2.6 ) ),
	# Tondiringid (Martin, 9 Dec 2026, his drawing): Tondi tänav out and back. Start between the Pöialpoisi and Kajaka roundabouts on
	# the north-east-bound half, two grandstands on the grass right of the line facing the track, tape in front of them; the paddock
	# stays where the first layout had it (the sand field beside Tondi between the Tondi and Pöialpoisi roundabouts, right of the
	# north-east-bound lap 335..420 m before the line). Every island is walled off (`rings`: kerb round its edge, tyres on it).
	'tondiringid2': dict( name = 'TONDIRINGID', side = 1, tents = ( - 420, - 335, 6 ), lorries = [ ( - 428, 13 ), ( - 408, 13 ) ], stands = [ ( - 52, - 16, 7 ), ( 14, 50, 7 ) ], pad = ( - 435, - 330, 3, 26 ), flagrow = ( - 30, 12, 2.4 ), gantry = 'if-free', loop = True, hand = [ dict( clear = ( - 738, 3190, 9 ) ) ], # a tyre wall ran into the house south-east of the Linnu tee roundabout
		tapes = [ ( - 60, 58, 3.4 ), ( - 440, - 325, 2.2 ) ],
		rings = [ ( - 1378.2, 3640.4 ), ( - 1139.4, 3444.0 ), ( - 949.8, 3282.8 ), ( - 757.5, 3159.5 ) ] ),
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
# the map's street furniture (lamp posts, signal poles, signs): a kerb never runs through one (Martin, 10 Dec 2026)
PG = {}
for cx, cy, d in raw:
	p = d.get( 'p' ) or []
	for q in range( 0, len( p ) - 3, 4 ): PG.setdefault( ( int( p[ q + 1 ] // 8 ), int( p[ q + 2 ] // 8 ) ), [] ).append( ( p[ q + 1 ], p[ q + 2 ] ) )
def poleNear( x, z, r ):
	for i in range( int( ( x - r ) // 8 ), int( ( x + r ) // 8 ) + 1 ):
		for j in range( int( ( z - r ) // 8 ), int( ( z + r ) // 8 ) + 1 ):
			for px, pz in PG.get( ( i, j ), [] ):
				if ( px - x ) ** 2 + ( pz - z ) ** 2 < r * r: return True
	return False
def carriage( x, z, y ): # on a carriageway: a car way, or the base map's street / carriageway surfaces (not footways, yards, squares)
	if onWay( x, z, y ): return True
	return any( a[ 0 ] in ( 3, 4 ) and pip( x, z, a[ 1 ] ) for a in areas.get( ( int( ( x + OE - gE ) // CH ), int( ( ON - z - gN ) // CH ) ), [] ) )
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
BLD = None # the building footprints round the circuit being dressed (buildings.py), set per site
def free( x, z, y, pad = 0.5 ): # a thing may stand here: off every carriageway and yard, off the rock, out of every house
	if onWay( x, z, y, pad ): return False
	if BLD is not None and BLD.at( x, z, 1.0 ): return False
	ws = wallSide( x, z )
	if ws is not None: return - 9 < ws < - 0.7 # on the shoulder at the foot of the rock, clear of the face
	return not onArea( x, z )

def areaType( x, z ):
	for a in areas.get( ( int( ( x + OE - gE ) // CH ), int( ( ON - z - gN ) // CH ) ), [] ):
		if pip( x, z, a[ 1 ] ): return a[ 0 ]
	return None
def fitLine( P ): # least squares line through points: centre and unit direction
	cx = sum( p[ 0 ] for p in P ) / len( P ); cz = sum( p[ 1 ] for p in P ) / len( P )
	sxx = sum( ( p[ 0 ] - cx ) ** 2 for p in P ); szz = sum( ( p[ 1 ] - cz ) ** 2 for p in P ); sxz = sum( ( p[ 0 ] - cx ) * ( p[ 1 ] - cz ) for p in P )
	a = 0.5 * math.atan2( 2 * sxz, sxx - szz ); return cx, cz, math.cos( a ), math.sin( a )
def project( L, x, z ): cx, cz, ux, uz = L; t = ( x - cx ) * ux + ( z - cz ) * uz; return ( cx + ux * t, cz + uz * t ), t
def kerbRun( pts, Q, away ):
	# a polyline -> one kerb run: whole metre blocks (an even number), y from the lap, the normal away from the lap
	D = [ 0 ]
	for q in range( 1, len( pts ) ): D.append( D[ - 1 ] + math.hypot( pts[ q ][ 0 ] - pts[ q - 1 ][ 0 ], pts[ q ][ 1 ] - pts[ q - 1 ][ 1 ] ) )
	m = int( D[ - 1 ] ); m -= m % 2; res = []; k = 0
	for q in range( m + 1 ):
		d = ( D[ - 1 ] - m ) / 2 + q
		while k + 2 < len( D ) and D[ k + 1 ] < d: k += 1
		t = ( d - D[ k ] ) / ( D[ k + 1 ] - D[ k ] or 1 ); res.append( ( pts[ k ][ 0 ] + ( pts[ k + 1 ][ 0 ] - pts[ k ][ 0 ] ) * t, pts[ k ][ 1 ] + ( pts[ k + 1 ][ 1 ] - pts[ k ][ 1 ] ) * t ) )
	flat = []
	for q, ( x, z ) in enumerate( res ):
		A = res[ max( 0, q - 1 ) ]; B = res[ min( m, q + 1 ) ]; tx = B[ 0 ] - A[ 0 ]; tz = B[ 1 ] - A[ 1 ]; l = math.hypot( tx, tz ) or 1
		nx, nz = - tz / l, tx / l; j = min( range( len( Q ) ), key = lambda i: ( Q[ i ][ 0 ] - x ) ** 2 + ( Q[ i ][ 1 ] - z ) ** 2 )
		if away and nx * ( x - Q[ j ][ 0 ] ) + nz * ( z - Q[ j ][ 1 ] ) < 0: nx, nz = - nx, - nz
		flat += [ round( x, 2 ), round( z, 2 ), round( Q[ j ][ 2 ], 2 ), round( nx, 3 ), round( nz, 3 ) ]
	return dict( p = flat )
def handCorner( H, R, Q, ED, nrm ):
	cx, cz, rad = H[ 'clear' ]; near = lambda l, s: any( math.hypot( l[ q ] - cx, l[ q + 1 ] - cz ) < rad for q in range( 0, len( l ), s ) )
	R[ 'kerbs' ] = [ k for k in R[ 'kerbs' ] if not near( k[ 'p' ], 5 ) ]
	for key in ( 'tyres', 'fences' ): R[ key ] = [ l for l in R[ key ] if not near( l, 2 ) ]
	edgeAt = lambda i, sd: ( Q[ i ][ 0 ] + nrm( i, sd )[ 0 ] * ED[ sd ][ i ], Q[ i ][ 1 ] + nrm( i, sd )[ 1 ] * ED[ sd ][ i ] )
	if 'island' in H: # the median island's edge, left of travel: where the paved island begins, cast out from the lap
		hits = []
		for i in range( *H[ 'island' ] ):
			nx, nz = nrm( i, - 1 ); d = 0.0
			while d < 12 and areaType( Q[ i ][ 0 ] + nx * d, Q[ i ][ 1 ] + nz * d ) not in ( 1, 2 ): d += 0.1
			if d < 12: hits.append( ( Q[ i ][ 0 ] + nx * d, Q[ i ][ 1 ] + nz * d ) )
		assert len( hits ) > 10, 'island edge not found'
		L = fitLine( hits ); ts = sorted( project( L, *h )[ 1 ] for h in hits )
		R[ 'kerbs' ].append( kerbRun( [ ( L[ 0 ] + L[ 2 ] * t, L[ 1 ] + L[ 3 ] * t ) for t in ( ts[ 0 ], ts[ - 1 ] - 0.6 ) ], Q, True ) )
		print( '  island kerb', round( ts[ - 1 ] - 0.6 - ts[ 0 ], 1 ), 'm' )
	if 'apex' in H: # two straight edges of the grass triangle, joined round its tip
		( a0, a1 ), ( b0, b1 ), r, start = H[ 'apex' ]
		LA = fitLine( [ edgeAt( i, 1 ) for i in range( a0, a1 ) if ED[ 1 ][ i ] is not None ] )
		LB = fitLine( [ edgeAt( i, 1 ) for i in range( b0, b1 ) if ED[ 1 ][ i ] is not None ] )
		# the tip: where the two lines cross
		ax, az, aux, auz = LA; bx, bz, bux, buz = LB; den = aux * buz - auz * bux
		s = ( ( bx - ax ) * buz - ( bz - az ) * bux ) / den; tx, tz = ax + aux * s, az + auz * s
		pa = project( LA, *edgeAt( a0, 1 ) )[ 0 ]; pb = project( LB, *edgeAt( start, 1 ) )[ 0 ]
		ua = ( ( pa[ 0 ] - tx ), ( pa[ 1 ] - tz ) ); la = math.hypot( *ua ); ua = ( ua[ 0 ] / la, ua[ 1 ] / la )
		ub = ( ( pb[ 0 ] - tx ), ( pb[ 1 ] - tz ) ); lb = math.hypot( *ub ); ub = ( ub[ 0 ] / lb, ub[ 1 ] / lb )
		half = math.acos( max( - 1, min( 1, ua[ 0 ] * ub[ 0 ] + ua[ 1 ] * ub[ 1 ] ) ) ) / 2; e = r / math.tan( half ) # tangent points r / tan from the tip
		qa = ( tx + ua[ 0 ] * e, tz + ua[ 1 ] * e ); qb = ( tx + ub[ 0 ] * e, tz + ub[ 1 ] * e )
		bis = ( ua[ 0 ] + ub[ 0 ], ua[ 1 ] + ub[ 1 ] ); lbis = math.hypot( *bis ); cc = ( tx + bis[ 0 ] / lbis * r / math.sin( half ), tz + bis[ 1 ] / lbis * r / math.sin( half ) )
		a1_ = math.atan2( qb[ 1 ] - cc[ 1 ], qb[ 0 ] - cc[ 0 ] ); a2_ = math.atan2( qa[ 1 ] - cc[ 1 ], qa[ 0 ] - cc[ 0 ] )
		dA = ( a2_ - a1_ + math.pi ) % ( 2 * math.pi ) - math.pi
		arc = [ ( cc[ 0 ] + r * math.cos( a1_ + dA * q / 8 ), cc[ 1 ] + r * math.sin( a1_ + dA * q / 8 ) ) for q in range( 9 ) ]
		R[ 'kerbs' ].append( kerbRun( [ pb ] + arc + [ pa ], Q, True ) )
		print( '  apex kerb', round( lb - e + la - e + r * abs( dA ), 1 ), 'm, tip', round( tx, 1 ), round( tz, 1 ) )
	if 'line' in H: # one straight kerb along an edge
		sd, i0, i1, first, last = H[ 'line' ]
		L = fitLine( [ edgeAt( i, sd ) for i in range( i0, i1 ) if ED[ sd ][ i ] is not None ] )
		p0 = project( L, *first )[ 0 ]; p1 = project( L, *edgeAt( last, sd ) )[ 0 ]
		R[ 'kerbs' ].append( kerbRun( [ p0, p1 ], Q, True ) )
		print( '  straight kerb', round( math.hypot( p1[ 0 ] - p0[ 0 ], p1[ 1 ] - p0[ 1 ] ), 1 ), 'm' )

def ringIsland( cx, cz, R, Q ):
	# a roundabout's island: where the carriageway begins, cast out from the centre in 72 directions (median of the casts, the
	# island is round), then a kerb all round its edge and a ring of tyres on it, so the lap cannot be cut straight across
	y = min( Q, key = lambda q: ( q[ 0 ] - cx ) ** 2 + ( q[ 1 ] - cz ) ** 2 )[ 2 ]
	hits = []
	for k in range( 72 ):
		a = k * math.pi / 36; d = 0.5
		while d < 30 and not onWay( cx + math.cos( a ) * d, cz + math.sin( a ) * d ): d += 0.1
		if d < 30: hits.append( d )
	hits.sort(); ri = hits[ len( hits ) // 2 ]
	# auto kerbs, tyres and fences on or round the island go: the ring's own take their place
	near = lambda l, st: any( math.hypot( l[ q ] - cx, l[ q + 1 ] - cz ) < ri + 1.5 for q in range( 0, len( l ), st ) )
	R[ 'kerbs' ] = [ k for k in R[ 'kerbs' ] if not near( k[ 'p' ], 5 ) ]
	for key in ( 'tyres', 'fences' ): R[ key ] = [ l for l in R[ key ] if not near( l, 2 ) ]
	m = int( 2 * math.pi * ri ); m -= m % 2
	ring = [ ( cx + math.cos( 2 * math.pi * q / m ) * ri, cz + math.sin( 2 * math.pi * q / m ) * ri ) for q in range( m + 1 ) ]
	flat = []
	for x, z in ring: nx, nz = ( cx - x ) / ri, ( cz - z ) / ri; flat += [ round( x, 2 ), round( z, 2 ), round( y, 2 ), round( nx, 3 ), round( nz, 3 ) ] # face out to the lap, back into the island
	R[ 'kerbs' ].append( dict( p = flat ) )
	rt = ri - 1.6; mt = max( 12, int( 2 * math.pi * rt / 1.0 ) )
	R[ 'tyres' ].append( [ round( v, 2 ) for q in range( mt + 1 ) for v in ( cx + math.cos( 2 * math.pi * q / mt ) * rt, cz + math.sin( 2 * math.pi * q / mt ) * rt ) ] )
	print( '  ring island %.1f %.1f: radius %.1f m (casts %.1f .. %.1f)' % ( cx, cz, ri, hits[ 0 ], hits[ - 1 ] ) )

out = {}
ONLY = [ v for v in os.environ.get( 'ONLY', '' ).split( ',' ) if v ] # ONLY=id,id: dress just those, keep the rest as published
if ONLY: out = json.load( open( os.path.join( ROOT, 'src', 'raceway-data.json' ) ) )
for tid, S in SITES.items():
	if ONLY and tid not in ONLY: continue
	T = TRACKS[ tid ]; f = T[ 'pts' ]; P = [ ( f[ i ], f[ i + 1 ], f[ i + 2 ] ) for i in range( 0, len( f ), 3 ) ]
	BLD = buildings.Mask( CITY, ( min( f[ 0::3 ] ) - 80, min( f[ 1::3 ] ) - 80, max( f[ 0::3 ] ) + 80, max( f[ 1::3 ] ) + 80 ) )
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
	# Kerbs stand on the carriageway's own edge, between the road and the pavement (Martin, 10 Dec 2026: at Sõpruse pst / Koskla
	# they ran between the pavement and the lawn, behind the lamp posts). ED above runs over pavements and yards: the edge
	# beyond which tyres, fences and boards may stand. KE stops at the carriageway.
	def kedge( i, sd ):
		x, z, y = W( i ); nx, nz = nrm( i, sd ); d = 0; miss = 0; last = None
		while d < 26:
			d += 0.25
			if carriage( x + nx * d, z + nz * d, y ): last = d; miss = 0
			elif last is not None:
				miss += 1
				if miss >= 4: return last
		return None
	KE = { sd: [ kedge( i, sd ) if ED[ sd ][ i ] is not None else None for i in range( n ) ] for sd in ( 1, - 1 ) }
	for sd in ( 1, - 1 ):
		src = KE[ sd ][ : ]
		for i in range( n ):
			if src[ i ] is None: continue
			w = sorted( v for v in ( src[ ( i + q ) % n ] for q in range( - 4, 5 ) ) if v is not None )
			if len( w ) >= 5: KE[ sd ][ i ] = min( w[ len( w ) // 2 ], ED[ sd ][ i ] if ED[ sd ][ i ] is not None else 99 )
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
	R = dict( name = S[ 'name' ], len = round( LEN ), kerbs = [], tyres = [], fences = [], boards = [], brake = [], posts = [], flags = [], grid = [], tents = [], cars = [], lorries = [], stands = [], pads = [], cones = [], rails = [], tape = [], chev = [] )
	forest = S.get( 'style' ) == 'forest'
	if forest: R[ 'style' ] = 'forest'
	r2 = lambda v: round( v, 2 )
	# Kerbs. Every corner asks for stretches of kerb (inside, turn-in, exit); the asks are joined per side first, so no two
	# strips ever lie on top of each other, and each run becomes ONE smooth line: the edge points eased, laid out again at
	# exactly one metre, with the normal square to the line itself (blocks are true rectangles, as on a real circuit).
	NEED = { 1: [ False ] * n, - 1: [ False ] * n }
	def strip( i0, i1, sd, o0 = 0, o1 = 0 ):
		for i in range( i0, i1 ): NEED[ sd ][ i % n ] = True
	def kerbs():
		for sd in ( 1, - 1 ):
			ok = [ NEED[ sd ][ i ] and KE[ sd ][ i ] is not None for i in range( n ) ]
			for i in range( n ): # the kerb's band (0.4 m in .. 1.3 m out of the edge) must be clear of every post
				if not ok[ i ]: continue
				x, z, y = Q[ i ]; nx, nz = nrm( i, sd )
				if any( poleNear( x + nx * ( KE[ sd ][ i ] + o ), z + nz * ( KE[ sd ][ i ] + o ), 0.75 ) for o in ( - 0.2, 0.45, 1.1 ) ): ok[ i ] = False
			for i in range( n ): # the edge jumps where a side street opens: the kerb stops there
				a, b = KE[ sd ][ i ], KE[ sd ][ ( i - 1 ) % n ]
				if ok[ i ] and b is not None and abs( a - b ) > 0.9: ok[ i ] = False
			if all( ok ): starts = [ 0 ]
			else: starts = [ i for i in range( n ) if ok[ i ] and not ok[ i - 1 ] ]
			for a in starts:
				run = []; i = a
				while ok[ i % n ] and len( run ) < n: run.append( i % n ); i += 1
				if len( run ) < 9: continue
				pts = []
				for i in run: nx, nz = nrm( i, sd ); x, z, y = Q[ i ]; pts.append( [ x + nx * KE[ sd ][ i ], z + nz * KE[ sd ][ i ], y, nx, nz ] )
				for it in range( 4 ): pts = [ pts[ 0 ] ] + [ [ ( pts[ q - 1 ][ c ] + 2 * pts[ q ][ c ] + pts[ q + 1 ][ c ] ) / 4 for c in range( 5 ) ] for q in range( 1, len( pts ) - 1 ) ] + [ pts[ - 1 ] ]
				# one metre apart along the eased line
				D = [ 0 ]
				for q in range( 1, len( pts ) ): D.append( D[ - 1 ] + math.hypot( pts[ q ][ 0 ] - pts[ q - 1 ][ 0 ], pts[ q ][ 1 ] - pts[ q - 1 ][ 1 ] ) )
				m = int( D[ - 1 ] ); m -= m % 2 # whole blocks, an even number: the run starts and ends on red
				if m < 8: continue
				res = []; k = 0
				for q in range( m + 1 ):
					d = ( D[ - 1 ] - m ) / 2 + q
					while D[ k + 1 ] < d: k += 1
					t = ( d - D[ k ] ) / ( D[ k + 1 ] - D[ k ] or 1 ); res.append( [ pts[ k ][ c ] + ( pts[ k + 1 ][ c ] - pts[ k ][ c ] ) * t for c in range( 5 ) ] )
				flat = []
				for q, r in enumerate( res ):
					A = res[ max( 0, q - 1 ) ]; B = res[ min( m, q + 1 ) ]; tx = B[ 0 ] - A[ 0 ]; tz = B[ 1 ] - A[ 1 ]; l = math.hypot( tx, tz ) or 1
					nx, nz = - tz / l, tx / l
					if nx * r[ 3 ] + nz * r[ 4 ] < 0: nx, nz = - nx, - nz
					flat += [ r2( r[ 0 ] ), r2( r[ 1 ] ), r2( r[ 2 ] ), round( nx, 3 ), round( nz, 3 ) ]
				R[ 'kerbs' ].append( dict( p = flat ) )
	def line( i0, i1, sd, off, key, gap = 1 ):
		cur = []
		for i in range( i0, i1, gap ):
			p = at( i, sd, off )
			if p is None or not free( p[ 0 ], p[ 1 ], p[ 2 ] ):
				if len( cur ) >= 6: R[ key ].append( cur )
				cur = []; continue
			cur += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]
		if len( cur ) >= 6: R[ key ].append( cur )
	for a, b, sd, ang in ( corners if forest else [] ):
		# forest stage: crash barrier on the outside, chevrons facing the cars that come, braking boards as on any circuit
		if ang > 30: line( a - 18, b + 22, - sd, 0.9, 'rails', 2 )
		if ang > 35:
			for i in range( a, b + 1, max( 6, ( b - a ) // 3 ) ):
				p = at( i, - sd, 1.9 )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 0.3 ): R[ 'chev' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( hd[ i % n ], 3 ), sd ] )
		if ang > 45:
			for q, m in enumerate( ( 150, 100, 50 ) ):
				p = at( a + 6 - m, sd, 1.1 )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ] ) and not inCorner( a + 6 - m ): R[ 'brake' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( hd[ ( a + 6 - m ) % n ], 3 ), m ] )
	if forest:
		# tape along both verges wherever no barrier stands: runs of posts every 4 m, 2.4 m beyond the asphalt
		railNear = lambda x, z: any( abs( l[ q ] - x ) < 3 and abs( l[ q + 1 ] - z ) < 3 for l in R[ 'rails' ] for q in range( 0, len( l ), 2 ) )
		for sd in ( 1, - 1 ):
			cur = []
			for i in range( 0, n, 4 ):
				p = at( i, sd, 2.4 )
				if p is None or not free( p[ 0 ], p[ 1 ], p[ 2 ], 0.4 ) or railNear( p[ 0 ], p[ 1 ] ):
					if len( cur ) >= 8: R[ 'tape' ].append( cur )
					cur = []; continue
				cur += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]
			if len( cur ) >= 8: R[ 'tape' ].append( cur )
	for a, b, sd, ang in ( [] if forest else corners ):
		strip( a, b, sd, - 0.35, 0.85 ) # inside, apex kerb
		strip( b - 4, b + ( 26 if ang > 45 else 14 ), - sd, - 0.35, 0.85 ) # exit kerb on the outside
		if ang > 45: strip( a - 16, a + 4, - sd, - 0.35, 0.85 ) # and the turn-in
		if ang > 38:
			line( a - 6, b + 12, - sd, 1.3, 'tyres' ) # no catch fences (Martin, 10 Dec 2026: the mesh does not read, only rows of bare posts did, some on the road)
			for q, m in enumerate( ( 150, 100, 50 ) ):
				for side in ( - sd, sd ):
					p = at( a + 6 - m, side, 1.1 )
					if p and free( p[ 0 ], p[ 1 ], p[ 2 ] ) and not inCorner( a + 6 - m ): R[ 'brake' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( hd[ ( a + 6 - m ) % n ], 3 ), m ] ); break
			# flags behind the fence on the outside of the corner
			mid = ( a + b ) // 2
			for q in range( - 2, 3 ):
				p = at( mid + q * 6, - sd, 4.2 )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 1.0 ): R[ 'flags' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), 'C', len( R[ 'flags' ] ) ] )
	# Corners as FIA counts them (Appendix O: 45 degrees or more at a radius under 300 m; claude/parisrajad-fia-reeglid.md):
	# a long sweeper the pass above does not see still gets braking boards when a straight of 150 m runs into it, and on a
	# street circuit a kerb at its apex.
	tsm = [ sum( turn[ ( i + q ) % n ] for q in range( - 15, 16 ) ) / 31 for i in range( n ) ] # the lap line is a polyline: its turn comes in spikes
	bend = [ abs( t ) > 20.0 / 300 for t in tsm ]; fr = []; i = 0
	while i < n:
		if not bend[ i ]: i += 1; continue
		j = i
		while j < n and bend[ j ]: j += 1
		fr.append( [ i, j ] ); i = j
	fm = []
	for r in fr:
		if fm and r[ 0 ] - fm[ - 1 ][ 1 ] < 40 and ( tsm[ r[ 0 ] ] > 0 ) == ( tsm[ fm[ - 1 ][ 0 ] ] > 0 ): fm[ - 1 ][ 1 ] = r[ 1 ]
		else: fm.append( r )
	fia = []
	for a, b in fm:
		ang = sum( wrap( hd[ ( i + 1 ) % n ] - hd[ i % n ] ) for i in range( a, b ) )
		if abs( ang ) >= math.radians( 45 ): fia.append( ( a, b, 1 if ang > 0 else - 1 ) )
	if os.environ.get( 'DEBUG' ): print( '  fia corners', [ ( a, b, round( math.degrees( sum( wrap( hd[ ( i + 1 ) % n ] - hd[ i % n ] ) for i in range( a, b ) ) ) ) ) for a, b, _ in fia ], 'pass corners', [ ( a, b, round( g ) ) for a, b, _, g in corners ], 'start', GI0 if 'GI0' in dir() else '' )
	for q, ( a, b, sd ) in enumerate( fia ):
		if any( a <= cb and ca <= b for ca, cb, _, ang in corners if ang > ( 45 if forest else 38 ) ): continue # boards are there already
		pa, pb, _ = fia[ q - 1 ]
		if len( fia ) > 1 and ( a - pb ) % n < 150: continue
		for m in ( 150, 100, 50 ):
			for side in ( - sd, sd ):
				p = at( a - m, side, 1.1 )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ] ): R[ 'brake' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( hd[ ( a - m ) % n ], 3 ), m ] ); break
		if not forest and not any( a <= cb and ca <= b for ca, cb, _, _ in corners ): mid = ( a + b ) // 2; strip( mid - 20, mid + 20, sd )
	kerbs()
	# The racing line, for the rubber laid into the asphalt (src/racingline.js): the lap line eased until it cuts every
	# corner (a Gaussian of 16 m), held 1.7 m inside the asphalt edges, eased again; and how hard each metre is worked:
	# the load through a corner and the braking before it. [ x, z, y, a ] every 2 m, closed.
	sig = 16.0; GK = [ ( q, math.exp( - q * q / ( 2 * sig * sig ) ) ) for q in range( - 40, 41 ) ]; gw = sum( g for _, g in GK )
	off = []
	for i in range( n ):
		sx = sum( W( i + q )[ 0 ] * g for q, g in GK ) / gw; sz = sum( W( i + q )[ 1 ] * g for q, g in GK ) / gw
		x, z, y = Q[ i ]; nx, nz = nrm( i, 1 ); o = ( sx - x ) * nx + ( sz - z ) * nz
		dr, dl = ED[ 1 ][ i ], ED[ - 1 ][ i ]
		hi = dr - 1.7 if dr is not None else 2.5; lo = - ( dl - 1.7 ) if dl is not None else - 2.5
		if hi < lo: hi = lo = ( hi + lo ) / 2
		off.append( max( lo, min( hi, o ) ) )
	for it in range( 12 ): off = [ ( off[ i - 1 ] + 2 * off[ i ] + off[ ( i + 1 ) % n ] ) / 4 for i in range( n ) ]
	RL = [ ( Q[ i ][ 0 ] + nrm( i, 1 )[ 0 ] * off[ i ], Q[ i ][ 1 ] + nrm( i, 1 )[ 1 ] * off[ i ], Q[ i ][ 2 ] ) for i in range( n ) ]
	rh = [ math.atan2( RL[ ( i + 3 ) % n ][ 1 ] - RL[ i - 3 ][ 1 ], RL[ ( i + 3 ) % n ][ 0 ] - RL[ i - 3 ][ 0 ] ) for i in range( n ) ]
	cv = [ abs( wrap( rh[ ( i + 6 ) % n ] - rh[ i - 6 ] ) ) / ( 12 * step ) for i in range( n ) ]
	R[ 'rubber' ] = []
	# City circuits are public streets: no racing line rubber (Martin, 10 Dec 2026: two dark bands wandering across the lanes
	# looked like broken paint). Set RUBBER=1 to plan it again.
	if not os.environ.get( 'RUBBER' ): RL = []
	# every 2 m on a short lap, every 4 m on a long one (the line is eased over 16 m, and raceway-data.json is in the bundle)
	rs = 2 if LEN < 3000 else 4; r1 = ( lambda v: round( v, 2 ) ) if rs == 2 else ( lambda v: round( v, 1 ) )
	for i in ( list( range( 0, n - rs // 2, rs ) ) + [ 0 ] ) if RL else []:
		c = max( cv[ ( i + q ) % n ] for q in range( - 4, 5 ) ); br = max( cv[ ( i + q ) % n ] * ( 1 - q / 70.0 ) for q in range( 1, 70 ) )
		R[ 'rubber' ] += [ r1( RL[ i ][ 0 ] ), r1( RL[ i ][ 1 ] ), r2( RL[ i ][ 2 ] ), round( min( 1, 0.3 + min( 1, c / 0.03 ) * 0.7 + min( 1, br / 0.03 ) * 0.5 ), 2 ) ]
	# boards only along the paddock (Martin, 10 Dec 2026: a city circuit needs no rows of ads; the kart track at Tabasalu keeps its
	# own). A site without tents gets none. They stand 3.2 m beyond the asphalt (FIA: 3 m), 26 m apart, on the paddock's side.
	nb = 0; ta, tb, _ = S[ 'tents' ]; g0b = int( round( L[ T[ 'gates' ][ 0 ] ] / step ) ) % n
	span = [] if forest or tb <= ta else range( g0b + ta - 40, g0b + tb + 40, 26 )
	for i in span:
		if inCorner( i ): continue
		for sd in ( S[ 'side' ], ):
			p = at( i, sd, 3.2 ); q = at( i, sd, 4.3 )
			if p and q and free( p[ 0 ], p[ 1 ], p[ 2 ] ) and free( q[ 0 ], q[ 1 ], q[ 2 ] ):
				j = i % n; ok = all( ( lambda e: e and free( e[ 0 ], e[ 1 ], e[ 2 ] ) )( at( j + dj, sd, 3.2 ) ) for dj in ( - 2, 2 ) )
				if ok: nx, nz = nrm( j, sd ); R[ 'boards' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( - nx, - nz ), 3 ), nb ] ); nb += 1
	# marshal posts at the gates
	GI = [ int( round( L[ g ] / step ) ) % n for g in T[ 'gates' ] ]
	PI = []
	def post( i ):
		for dj in ( 0, - 6, 6, - 12, 12, - 20, 20, - 30, 30, - 45, 45, - 60, 60, - 80, 80 ):
			for sd, off in ( ( 1, 3.4 ), ( - 1, 3.4 ), ( 1, 2.2 ), ( - 1, 2.2 ) ):
				p = at( i + dj, sd, off )
				if p and free( p[ 0 ], p[ 1 ], p[ 2 ], 1.2 ):
					nx, nz = nrm( i + dj, sd ); R[ 'posts' ].append( [ r2( p[ 0 ] ), r2( p[ 1 ] ), round( math.atan2( - nx, - nz ), 3 ) ] ); PI.append( ( i + dj ) % n ); return True
		return False
	for g in GI[ 1: ]: post( g - 12 )
	# more posts wherever two stand over 480 m apart (FIA: at most 500 m, each in sight of the next; Martin 10 Dec 2026: a guide)
	for it in range( 3 ):
		ps = sorted( PI )
		if not ps: break
		gaps = [ ( ps[ ( k + 1 ) % len( ps ) ] - ps[ k ] ) % n or n for k in range( len( ps ) ) ]
		added = False
		for k, gp in enumerate( gaps ):
			if gp * step <= 480: continue
			m = math.ceil( gp * step / 450 )
			for q in range( 1, m ): added |= post( ps[ k ] + round( gp * q / m ) )
		if not added: break
	# start: gantry over the carriageway (legs beyond both edges), the line, the grid
	g0 = GI[ 0 ]; dl, dr = ED[ - 1 ][ g0 ], ED[ 1 ][ g0 ]
	if S.get( 'gantry', True ) is not True: # a start in a car park: the open side has no edge, the road's own width stands in
		dl = dl if dl is not None else wayEdge( g0, - 1 ); dr = dr if dr is not None else wayEdge( g0, 1 )
	assert dl is not None and dr is not None, 'no carriageway edges at the start of ' + tid
	x, z, y = Q[ g0 ]; nx, nz = nrm( g0, 1 ); c = ( dr - dl ) / 2
	legs = [ ( x + nx * ( dr + 1.0 ), z + nz * ( dr + 1.0 ) ), ( x - nx * ( dl + 1.0 ), z - nz * ( dl + 1.0 ) ) ]
	if S.get( 'gantry', True ) == 'if-free' and not all( free( lx, lz, y, 0.3 ) for lx, lz in legs ): print( '  no gantry: a leg would stand on a street or yard' )
	elif S.get( 'gantry', True ):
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
		a, b, o0, o1 = S[ 'pad' ]; left = []; right = []; deep = []
		for i in range( g0 + a, g0 + b + 1, 4 ):
			p = at( i, sd, o0 )
			if not p: continue
			# the pad stops a metre short of any other carriageway (the lap's own return leg ran across it as gravel)
			nx, nz = nrm( i, sd ); d = 0.0
			while d < o1 - o0 and not onWay( p[ 0 ] + nx * ( d + 0.5 ), p[ 1 ] + nz * ( d + 0.5 ), p[ 2 ], 1.2 ): d += 0.5
			deep.append( d ); left += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]; right += [ ( p[ 0 ], p[ 1 ], nx, nz ) ]
		deep = [ min( deep[ max( 0, k - 1 ) : k + 2 ] ) for k in range( len( deep ) ) ]
		right = [ v for k, ( x, z, nx, nz ) in enumerate( right ) for v in ( r2( x + nx * deep[ k ] ), r2( z + nz * deep[ k ] ) ) ]
		print( '  pad depth', min( deep ), max( deep ) )
		R[ 'pads' ].append( [ left, right ] )
	for a, b, off in S.get( 'tapes', [] ): # plastic tape on thin posts between the spectators / paddock and the track
		cur = []
		for i in range( g0 + a, g0 + b + 1, 4 ):
			p = at( i, sd, off )
			if p is None or not free( p[ 0 ], p[ 1 ], p[ 2 ], 0.4 ):
				if len( cur ) >= 8: R[ 'tape' ].append( cur )
				cur = []; continue
			cur += [ r2( p[ 0 ] ), r2( p[ 1 ] ) ]
		if len( cur ) >= 8: R[ 'tape' ].append( cur )
	if S.get( 'loop' ): # an out-and-back lap: nothing stands between its two passes (medians, splitter islands): that is track
		def between( x, z ):
			near = [ i for i in range( 0, n, 2 ) if abs( Q[ i ][ 0 ] - x ) < 16 and abs( Q[ i ][ 1 ] - z ) < 16 and math.hypot( Q[ i ][ 0 ] - x, Q[ i ][ 1 ] - z ) < 16 ]
			if not near: return False
			groups = [ [ near[ 0 ] ] ] # one group per pass of the lap, its nearest point decides the side
			for i in near[ 1: ]:
				if i - groups[ - 1 ][ - 1 ] > 20: groups.append( [ i ] )
				else: groups[ - 1 ].append( i )
			if len( groups ) > 1 and groups[ 0 ][ 0 ] + n - groups[ - 1 ][ - 1 ] <= 20: groups[ 0 ] += groups.pop() # the lap is closed
			if len( groups ) < 2: return False
			side = lambda i: ( x - Q[ i ][ 0 ] ) * nrm( i, 1 )[ 0 ] + ( z - Q[ i ][ 1 ] ) * nrm( i, 1 )[ 1 ]
			return all( side( min( g, key = lambda i: math.hypot( Q[ i ][ 0 ] - x, Q[ i ][ 1 ] - z ) ) ) < 0 for g in groups )
		for key in ( 'tyres', 'fences', 'tape' ):
			kept = []
			for l in R[ key ]:
				cur = []
				for q in range( 0, len( l ), 2 ):
					if between( l[ q ], l[ q + 1 ] ):
						if len( cur ) >= 6: kept.append( cur )
						cur = []
					else: cur += l[ q:q + 2 ]
				if len( cur ) >= 6: kept.append( cur )
			R[ key ] = kept
		for key in ( 'boards', 'brake', 'flags', 'posts' ): R[ key ] = [ v for v in R[ key ] if not between( v[ 0 ], v[ 1 ] ) ]
	for H in S.get( 'hand', [] ): handCorner( H, R, Q, ED, nrm )
	for cx, cz in S.get( 'rings', [] ): ringIsland( cx, cz, R, Q )
	xs = [ q[ 0 ] for q in Q ]; zs = [ q[ 1 ] for q in Q ]; R[ 'box' ] =[ r2( min( xs ) ), r2( min( zs ) ), r2( max( xs ) ), r2( max( zs ) ) ]
	# Last pass over every kerb, also the hand-made ones and the rings round islands (Martin, 10 Dec 2026): a block stays only
	# when the carriageway runs 0.3..1.5 m inside its line, it is not on a pavement and no post stands in its band. Runs are
	# split where blocks go; pieces under 8 m are dropped (scripts/tracks/kerb-check.py is the same test, for the published data).
	def kerbOk( x, z, y, nx, nz ):
		if not any( carriage( x - nx * d, z - nz * d, y ) for d in ( 0.3, 0.6, 1.0, 1.5 ) ): return False
		if not carriage( x - nx * 0.3, z - nz * 0.3, y ) and areaType( x - nx * 0.3, z - nz * 0.3 ) in ( 5, 6 ): return False
		return not any( poleNear( x + nx * o, z + nz * o, 0.75 ) for o in ( - 0.2, 0.45, 1.1 ) )
	kept = []; dropped = 0
	for k in R[ 'kerbs' ]:
		p = k[ 'p' ]; run = []
		for i in range( 0, len( p ), 5 ):
			if kerbOk( *p[ i:i + 5 ] ): run += p[ i:i + 5 ]; continue
			dropped += 1
			if len( run ) >= 40: kept.append( dict( k, p = run ) )
			elif run: dropped += len( run ) // 5
			run = []
		if len( run ) >= 40: kept.append( dict( k, p = run ) )
		elif run: dropped += len( run ) // 5
	R[ 'kerbs' ] = kept
	if dropped: print( f'  kerb blocks dropped by the last pass: {dropped}' )
	out[ tid ] = R
	print( tid, '%d m, %d corners (%s deg)' % ( LEN, len( corners ), ', '.join( '%d' % c[ 3 ] for c in corners ) ), ' '.join( '%s %d' % ( k, len( v ) ) for k, v in R.items() if isinstance( v, list ) and k not in ( 'gantry', 'line', 'box', 'rubber' ) ) )
json.dump( out, open( os.path.join( ROOT, 'src', 'raceway-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'wrote src/raceway-data.json', os.path.getsize( os.path.join( ROOT, 'src', 'raceway-data.json' ) ), 'bytes' )
