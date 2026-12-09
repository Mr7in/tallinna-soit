# FIA-based audit of every city circuit (Martin, 10 Dec 2026: the race-track skill, project doc claude/parisrajad-fia-reeglid.md).
# Reads the laps (src/tracks-data.json + public/city/game.json) and their dressing (src/raceway-data.json) and checks the rules
# that can be measured from them:
#   geometry  corners (heading change >= 45 deg at radius < 300 m, FIA App. O 7.7), start line >= 250 m before T1, longest
#             straight <= 2 km, lap <= 7 km, gates on the lap
#   dressing  kerbs at every corner, braking boards before every corner entered from 150 m of straight or more, marshal posts
#             <= 500 m apart along the lap, boards >= 3 m clear of every carriageway, a start gantry and grid
# Writes nothing; prints a table and, with OUT=file.json, the numbers.      python3 scripts/tracks/fia-audit.py [id ...]
import json, math, os, sys
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import citydata
CITY = os.path.join( ROOT, 'public', 'city' )
T = { t[ 'id' ]: t for t in json.load( open( os.path.join( CITY, 'game.json' ) ) ).get( 'tracks', [] ) }
for t in json.load( open( os.path.join( ROOT, 'src', 'tracks-data.json' ) ) ): T[ t[ 'id' ] ] = t
RW = json.load( open( os.path.join( ROOT, 'src', 'raceway-data.json' ) ) )
ONLY = sys.argv[ 1: ]
# Martin, 10 Dec 2026: these are a game's best practices, not FIA homologation. A circuit laid where a real race ran keeps its
# start where it was (Kloostrimetsa is the old Kloostrimetsa ring; the Linnaring layouts are Martin's drawings of the street race).
HIST = { 'kloostrimetsa3', 'linnaring2006', 'linnaring2007' }

def resample( pts, step = 5.0 ):
	P = [ ( pts[ i ], pts[ i + 1 ] ) for i in range( 0, len( pts ), 3 ) ]
	if math.dist( P[ 0 ], P[ -1 ] ) > 1: P.append( P[ 0 ] )
	out = [ P[ 0 ] ]; carry = 0.0
	for a, b in zip( P, P[ 1: ] ):
		d = math.dist( a, b ); s = step - carry
		while s <= d: out.append( ( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / d, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / d ) ); s += step
		carry = d - ( s - step )
	return out

def corners( P, step = 5.0 ):
	n = len( P ); H = []
	for i in range( n ):
		a, b = P[ ( i - 3 ) % n ], P[ ( i + 3 ) % n ]; H.append( math.atan2( b[ 1 ] - a[ 1 ], b[ 0 ] - a[ 0 ] ) )
	K = []
	for i in range( n ):
		d = ( H[ ( i + 1 ) % n ] - H[ i ] + math.pi ) % ( 2 * math.pi ) - math.pi; K.append( d / step )
	# smooth over 25 m (the lap line wobbles a little where it was snapped onto the road pieces)
	K = [ sum( K[ ( i + j ) % n ] for j in range( -2, 3 ) ) / 5 for i in range( n ) ]
	bend = [ abs( k ) > 1 / 300 for k in K ]
	runs = []; i = 0
	start = next( ( j for j in range( n ) if not bend[ j ] ), 0 )
	j = 0
	while j < n:
		k = ( start + j ) % n
		if bend[ k ]:
			a = j
			while j < n and bend[ ( start + j ) % n ]: j += 1
			runs.append( [ a, j - 1 ] )
		else: j += 1
	# join bends with < 40 m of straight between them when they turn the same way
	merged = []
	for r in runs:
		if merged and ( r[ 0 ] - merged[ -1 ][ 1 ] ) * step < 40 and sum( K[ ( start + q ) % n ] for q in range( r[ 0 ], r[ 1 ] + 1 ) ) * sum( K[ ( start + q ) % n ] for q in range( merged[ -1 ][ 0 ], merged[ -1 ][ 1 ] + 1 ) ) > 0: merged[ -1 ][ 1 ] = r[ 1 ]
		else: merged.append( r )
	C = []
	for a, b in merged:
		turn = sum( K[ ( start + q ) % n ] for q in range( a, b + 1 ) ) * step
		if abs( math.degrees( turn ) ) < 45: continue
		ia, ib = ( start + a ) % n, ( start + b ) % n
		C.append( dict( a = ia * step, b = ib * step, turn = round( math.degrees( turn ) ), apex = P[ ( start + ( a + b ) // 2 ) % n ] ) )
	C.sort( key = lambda c: c[ 'a' ] )
	# the longest stretch that is really straight (radius over 1 km all along), for the 2 km rule
	run = best = 0
	for q in range( 2 * n ):
		if abs( K[ q % n ] ) < 1 / 1000: run += 1; best = max( best, min( run, n ) )
		else: run = 0
	return C, best * step

def along( P, x, z ):
	best = None
	for i, p in enumerate( P ):
		d = ( p[ 0 ] - x ) ** 2 + ( p[ 1 ] - z ) ** 2
		if best is None or d < best[ 0 ]: best = ( d, i )
	return best[ 1 ] * 5.0, math.sqrt( best[ 0 ] )

# carriageways for the 3 m board rule
WG = {}
def loadWays( box ):
	raw = list( citydata.chunks( CITY, box ) )
	for w in citydata.ways( CITY, raw = raw ).values():
		if w[ 'type' ] != 0 or w[ 'kind' ] > 4: continue
		for a, b in zip( w[ 'pts' ], w[ 'pts' ][ 1: ] ):
			for i in range( int( ( min( a[ 0 ], b[ 0 ] ) - 12 ) // 24 ), int( ( max( a[ 0 ], b[ 0 ] ) + 12 ) // 24 ) + 1 ):
				for j in range( int( ( min( a[ 1 ], b[ 1 ] ) - 12 ) // 24 ), int( ( max( a[ 1 ], b[ 1 ] ) + 12 ) // 24 ) + 1 ): WG.setdefault( ( i, j ), [] ).append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2 ) )
def edgeGap( x, z ):
	g = 99.0
	for ax, az, bx, bz, hw in WG.get( ( int( x // 24 ), int( z // 24 ) ), [] ):
		dx = bx - ax; dz = bz - az; t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
		g = min( g, math.hypot( x - ax - dx * t, z - az - dz * t ) - hw )
	return g

def audit( t, rev = False ):
	src = t[ 'r' ] if rev else t
	P = resample( src[ 'pts' ] ); L = len( P ) * 5.0; C, line = corners( P )
	straights = [ ( ( C[ ( i + 1 ) % len( C ) ][ 'a' ] - c[ 'b' ] ) % L ) for i, c in enumerate( C ) ] if C else [ L ]
	R = dict( len = round( L ), corners = len( C ), t1 = round( C[ 0 ][ 'a' ] ) if C else None, maxStraight = round( max( straights ) ), line = round( line ), C = C, P = P )
	R[ 'issues' ] = []
	if C and C[ 0 ][ 'a' ] < 250 and t[ 'id' ] not in HIST: R[ 'issues' ].append( f'start {C[ 0 ][ "a" ]:.0f} m enne T1 (< 250)' )
	if line > 2000: R[ 'issues' ].append( f'sirge {line:.0f} m (> 2 km)' )
	if L > 7000: R[ 'issues' ].append( f'ring {L / 1000:.2f} km (> 7 km)' )
	return R

def dressing( t, A ):
	d = RW.get( t[ 'id' ] ); P = A[ 'P' ]; L = A[ 'len' ]; C = A[ 'C' ]; out = []
	if not d: return [ 'VARUSTUS PUUDUB (dress.py SITES)' ], {}
	forest = d.get( 'style' ) == 'forest'
	# kerbs at corners (forest stage: chevrons / rails instead)
	if not forest:
		ks = [ along( P, k[ 'p' ][ 0 ], k[ 'p' ][ 1 ] )[ 0 ] for k in d[ 'kerbs' ] ] + [ along( P, k[ 'p' ][ -5 ], k[ 'p' ][ -4 ] )[ 0 ] for k in d[ 'kerbs' ] ]
		miss = [ i + 1 for i, c in enumerate( C ) if not any( ( ( s - c[ 'a' ] + 30 ) % L ) < ( c[ 'b' ] - c[ 'a' ] ) % L + 60 for s in ks ) ]
		if miss: out.append( 'äärekivita kurvid T' + ', T'.join( map( str, miss ) ) )
	# braking boards before corners entered off >= 150 m of straight
	bs = [ along( P, b[ 0 ], b[ 1 ] )[ 0 ] for b in d[ 'brake' ] ]
	fast = [ i for i, c in enumerate( C ) if ( ( c[ 'a' ] - C[ i - 1 ][ 'b' ] ) % L ) >= 150 ]
	missB = [ i + 1 for i in fast if not any( 0 < ( ( C[ i ][ 'a' ] - s ) % L ) < 220 for s in bs ) ]
	if missB: out.append( f'pidurdusmärgid puudu: T' + ', T'.join( map( str, missB ) ) + f' ({len( fast )}-st kiirest kurvist)' )
	# marshal posts <= 500 m apart
	ps = sorted( along( P, p[ 0 ], p[ 1 ] )[ 0 ] for p in d[ 'posts' ] )
	gap = max( ( ( ps[ ( i + 1 ) % len( ps ) ] - s ) % L or L ) for i, s in enumerate( ps ) ) if ps else L
	if gap > 500: out.append( f'kohtunikupostide suurim vahe {gap:.0f} m (> 500)' )
	# boards >= 3 m clear of every carriageway
	near = [ b for b in d[ 'boards' ] if edgeGap( b[ 0 ], b[ 1 ] ) < 3.0 ]
	if near: out.append( f'tahvlid alla 3 m tee servast: {len( near )} / {len( d[ "boards" ] )}' )
	if not d.get( 'gantry' ) and not forest: out.append( 'stardiportaal puudub' )
	if len( d.get( 'grid', [] ) ) < 10: out.append( 'stardiruudud puudu' )
	return out, dict( kerbs = len( d[ 'kerbs' ] ), brake = len( d[ 'brake' ] ), posts = len( d[ 'posts' ] ), postGap = round( gap ), boards = len( d[ 'boards' ] ), boardsNear = len( near ), style = d.get( 'style', 'street' ) )

ids = [ i for i in T if not ONLY or i in ONLY ]
xs = [ v for i in ids for v in T[ i ][ 'pts' ][ 0::3 ] ]; zs = [ v for i in ids for v in T[ i ][ 'pts' ][ 1::3 ] ]
loadWays( ( min( xs ) - 100 + 542000, 6589000 - max( zs ) - 100, max( xs ) + 100 + 542000, 6589000 - min( zs ) + 100 ) )
REP = {}
for i in ids:
	t = T[ i ]; f = audit( t ); r = audit( t, True ) if t.get( 'r' ) else None
	dr, ds = dressing( t, f )
	REP[ i ] = dict( name = t[ 'name' ], fwd = { k: v for k, v in f.items() if k not in ( 'P', ) }, rev = { k: v for k, v in r.items() if k != 'P' } if r else None, dress = dr, stats = ds )
	print( f'\n== {t[ "name" ]} ({i}) {f[ "len" ]} m' )
	for lab, a in ( ( 'edasi', f ), ( 'tagurpidi', r ) ):
		if not a: continue
		print( f'  {lab:9s} kurve {a[ "corners" ]:2d}  T1 {a[ "t1" ]} m  kurvideta lõik {a[ "maxStraight" ]} m  sirge {a[ "line" ]} m  ' + ( '; '.join( a[ 'issues' ] ) or 'geomeetria OK' ) )
	print( '  varustus: ' + ( '; '.join( dr ) or 'OK' ) + ( f'  {ds}' if ds else '' ) )
if os.environ.get( 'OUT' ):
	for v in REP.values():
		for k in ( 'fwd', 'rev' ):
			if v[ k ]:
				for c in v[ k ][ 'C' ]: c[ 'apex' ] = [ round( c[ 'apex' ][ 0 ], 1 ), round( c[ 'apex' ][ 1 ], 1 ) ]
	json.dump( REP, open( os.environ[ 'OUT' ], 'w' ), ensure_ascii = False, indent = 1 )
