# Routes the extra race circuits on the OSM car network with real traffic rules: one-way streets, turn restrictions
# (no_* and only_*), no U-turns. Each circuit is a list of way points driven in order (the lap closes back on the first);
# streets named in `prefer` cost less, so the route keeps to them. The reverse lap routes the way points the other way
# round on its own (other carriageway, its own legal turns). Writes lat/lon polylines for build-tracks.mjs.
#   python3 scripts/tracks/route.py graph.pkl out.json
import pickle, sys, json, math, heapq
G = pickle.load( open( sys.argv[ 1 ], 'rb' ) ); N, W = G[ 'nodes' ], G[ 'ways' ]

CIRCUITS = [
	# Lasnamäe Linnaring: the Linnaring street race was held at the west end of the Lasnamäe canal (Laagna tee) until 2011.
	# East along the canal under Kumu and Võidujooksu bridges, off at Smuuli tee, back west on Peterburi tee and up Pae.
	{ 'id': 'linnaring', 'name': 'Lasnamäe Linnaring', 'prefer': [ 'Laagna tee', 'Juhan Smuuli tee', 'Peterburi tee', 'Pae', 'Juhan Smuuli sild', 'Võidujooksu' ],
	  'via': [ ( 59.4385, 24.8130, 'Laagna tee' ), ( 59.4392, 24.8200, 'Laagna tee' ), ( 59.4330, 24.8290 ), ( 59.4275, 24.8150 ), ( 59.4290, 24.8085 ), ( 59.4345, 24.8125 ) ] },
	# Toompea ring: round the hill. Up Komandandi tee and Falgi tee, down Toompuiestee, back along Kaarli pst
	{ 'id': 'toompea', 'name': 'Toompea ring', 'prefer': [ 'Komandandi tee', 'Falgi tee', 'Toompuiestee', 'Kaarli pst', 'Paldiski mnt' ],
	  'via': [ ( 59.4346, 24.7395, 'Komandandi tee' ), ( 59.4351, 24.7330, 'Falgi tee' ), ( 59.4335, 24.7322, 'Toompuiestee' ), ( 59.4318, 24.7390, 'Kaarli pst' ), ( 59.4329, 24.7440 ) ],
	  # Falgi tee is one way (west): the reverse lap comes down Komandandi tee, round by Kaarli pst and Toompuiestee
	  'rvia': [ ( 59.4346, 24.7395, 'Komandandi tee' ), ( 59.4329, 24.7440 ), ( 59.4318, 24.7390, 'Kaarli pst' ), ( 59.4335, 24.7322, 'Toompuiestee' ) ] },
	# Nõmme metsaring: through the pines on Ehitajate tee, Nõmme centre, Rahumäe tee, Retke tee, back on Sõpruse pst
	{ 'id': 'nomme', 'name': 'Nõmme metsaring', 'prefer': [ 'Ehitajate tee', 'Jaama', 'Turu plats', 'Raudtee', 'Rahumäe tee', 'Retke tee', 'Tervise', 'Sõpruse pst', 'Akadeemia tee' ], 'k': 5,
	  'via': [ ( 59.3940, 24.6740, 'Ehitajate tee' ), ( 59.3885, 24.6960, 'Raudtee' ), ( 59.3920, 24.7090, 'Rahumäe tee' ), ( 59.3965, 24.6990, 'Tervise' ), ( 59.3985, 24.6820, 'Sõpruse pst' ) ] },
	# Rannamõisa pankrannik: Tabasalu on the klint, Klooga mnt west to Rannamõisa, back on Harku tee and Ranna tee
	{ 'id': 'rannamoisa', 'name': 'Rannamõisa pankrannik', 'prefer': [ 'Klooga mnt', 'Harku tee', 'Ranna tee' ], 'k': 5,
	  'via': [ ( 59.4302, 24.5480, 'Klooga mnt' ), ( 59.4345, 24.5150, 'Klooga mnt' ), ( 59.4300, 24.5150, 'Harku tee' ), ( 59.4230, 24.5240, 'Harku tee' ), ( 59.4270, 24.5410, 'Ranna tee' ) ] },
]

def dist( a, b ):
	la1, lo1 = N[ a ]; la2, lo2 = N[ b ]
	k = math.cos( math.radians( la1 ) ); return math.hypot( ( lo2 - lo1 ) * k, la2 - la1 ) * 111195

# directed edges: node -> [ ( next, way id ) ]
adj = {}
for wid, w in W.items():
	nd = [ n for n in w[ 'nd' ] if n in N ]
	for a, b in zip( nd, nd[ 1: ] ):
		if w[ 'one' ] >= 0: adj.setdefault( a, [] ).append( ( b, wid ) )
		if w[ 'one' ] <= 0: adj.setdefault( b, [] ).append( ( a, wid ) )

# turn restrictions with a via node: ( from way, via node ) -> ( kind, { to ways } )
REST = {}
for kind, m in G[ 'rels' ]:
	if len( m[ 'via' ] ) != 1 or m[ 'via' ][ 0 ][ 0 ] != 'node' or not m[ 'from' ] or not m[ 'to' ]: continue
	v = m[ 'via' ][ 0 ][ 1 ]
	for f in m[ 'from' ]:
		e = REST.setdefault( ( f[ 1 ], v ), [] ); e.append( ( kind, { t[ 1 ] for t in m[ 'to' ] } ) )

def allowed( wfrom, via, wto ):
	for kind, to in REST.get( ( wfrom, via ), [] ):
		if kind.startswith( 'no_' ) and wto in to: return False
		if kind.startswith( 'only_' ) and wto not in to: return False
	return True

def nearest( la, lo, prefer, toward = None ):
	# the nearest node on a preferred street; on a one-way carriageway only if it runs towards the next way point
	best = None; k = math.cos( math.radians( la ) )
	for wid, w in W.items():
		if prefer and w[ 'name' ] not in prefer: continue
		nd = [ n for n in w[ 'nd' ] if n in N ]
		for i, n in enumerate( nd ):
			a, b = N[ n ]; d = math.hypot( ( b - lo ) * k, a - la )
			if toward and w[ 'one' ] != 0 and len( nd ) > 1:
				j = min( i + 1, len( nd ) - 1 ); i0 = j - 1
				dx = ( N[ nd[ j ] ][ 1 ] - N[ nd[ i0 ] ][ 1 ] ) * k * w[ 'one' ]; dy = ( N[ nd[ j ] ][ 0 ] - N[ nd[ i0 ] ][ 0 ] ) * w[ 'one' ]
				tx = ( toward[ 1 ] - lo ) * k; ty = toward[ 0 ] - la
				if dx * tx + dy * ty <= 0: continue
			if best is None or d < best[ 0 ]: best = ( d, n )
	return best[ 1 ]

def leg( start_state, goal, prefer ):
	# state: ( node, way we came on, previous node ); cost: metres, other streets x2.5
	pq = [ ( 0, start_state ) ]; seen = {}; back = {}
	while pq:
		c, s = heapq.heappop( pq )
		if s in seen: continue
		seen[ s ] = c
		node, wcame, prev = s
		if node == goal and prev is not None: 
			path = [ s ]
			while path[ -1 ] in back: path.append( back[ path[ -1 ] ] )
			return path[ ::-1 ]
		for nxt, wid in adj.get( node, [] ):
			if nxt == prev: continue # no U-turn
			if wcame is not None and wid != wcame and not allowed( wcame, node, wid ): continue
			t = ( nxt, wid, node )
			if t in seen: continue
			k = 1.0 if W[ wid ][ 'name' ] in prefer else OTHER
			nc = c + dist( node, nxt ) * k
			if t not in back or nc < seen.get( t, 1e18 ):
				back.setdefault( t, s )
				heapq.heappush( pq, ( nc, t ) )
	return None

OTHER = 2.5
def lap( via, prefer ):
	# a way point may name its street: ( lat, lon, 'Laagna tee' )
	pts = [ nearest( v[ 0 ], v[ 1 ], [ v[ 2 ] ] if len( v ) > 2 else prefer, via[ ( i + 1 ) % len( via ) ] ) for i, v in enumerate( via ) ]
	state = ( pts[ 0 ], None, None ); out = [ pts[ 0 ] ]
	for g in pts[ 1: ] + [ pts[ 0 ] ]:
		p = leg( state, g, set( prefer ) )
		if not p: raise Exception( 'no legal route to %d from %s' % ( g, state ) )
		out += [ s[ 0 ] for s in p[ 1: ] ]; state = p[ -1 ]
	# the lap must also continue legally from its end into its start: check the closing turn
	return out[ :-1 ], [ W[ s[ 1 ] ][ 'name' ] for s in [] ]

res = []
for C in CIRCUITS:
	OTHER = C.get( 'k', 2.5 )
	f, _ = lap( C[ 'via' ], C[ 'prefer' ] )
	r, _ = lap( C.get( 'rvia' ) or C[ 'via' ][ :1 ] + C[ 'via' ][ 1: ][ ::-1 ], C[ 'prefer' ] )
	L = lambda p: sum( dist( a, b ) for a, b in zip( p, p[ 1: ] + p[ :1 ] ) )
	print( C[ 'id' ], 'forward %.0f m, reverse %.0f m' % ( L( f ), L( r ) ) )
	res.append( { 'id': C[ 'id' ], 'name': C[ 'name' ], 'f': [ N[ n ] for n in f ], 'r': [ N[ n ] for n in r ], 'fn': f, 'rn': r } )
json.dump( res, open( sys.argv[ 2 ], 'w' ) )
