# Checks every circuit kerb in src/raceway-data.json against the map (Martin, 10 Dec 2026: kerbs stand between the carriageway
# and the pavement, never on or behind the pavement, and the lamp and signal posts stay outside them).
#   python3 scripts/tracks/kerb-check.py [site ...]      (needs public/city)
# Per kerb block (one a metre): `road` = 0.3 m inside the kerb's line is a carriageway (a car way, or the base map's street /
# carriageway surface), `walk` = that point is on a pavement / footway instead, `far` = the line lies over 1.5 m from the
# carriageway, `post` = a lamp, signal or sign post stands in the kerb's band. Prints counts and the places to look at.
import json, math, os, sys
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import citydata
CITY = os.path.join( ROOT, 'public', 'city' ); OE, ON = 542000, 6589000
RW = json.load( open( os.path.join( ROOT, 'src', 'raceway-data.json' ) ) )
SITES = [ s for s in RW if RW[ s ].get( 'kerbs' ) and ( len( sys.argv ) < 2 or s in sys.argv[ 1: ] ) ]
man = citydata.manifest( CITY ); gE, gN, CH = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]

def pip( x, z, fl ):
	c = False; n = len( fl ) // 2
	for i in range( n ):
		j = ( i - 1 ) % n; xi, zi, xj, zj = fl[ i * 2 ], fl[ i * 2 + 1 ], fl[ j * 2 ], fl[ j * 2 + 1 ]
		if ( zi > z ) != ( zj > z ) and x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi: c = not c
	return c

for site in SITES:
	K = RW[ site ][ 'kerbs' ]; P = [ k[ 'p' ] for k in K ]
	xs = [ p[ i ] for p in P for i in range( 0, len( p ), 5 ) ]; zs = [ p[ i + 1 ] for p in P for i in range( 0, len( p ), 5 ) ]
	box = ( min( xs ) - 60 + OE, ON - max( zs ) - 60, max( xs ) + 60 + OE, ON - min( zs ) + 60 )
	raw = list( citydata.chunks( CITY, box ) ); areas = {}; WG = {}; PG = {}
	for cx, cy, d in raw:
		areas[ ( cx, cy ) ] = d.get( 'a' ) or []
		p = d.get( 'p' ) or []
		for q in range( 0, len( p ) - 3, 4 ): PG.setdefault( ( int( p[ q + 1 ] // 8 ), int( p[ q + 2 ] // 8 ) ), [] ).append( ( p[ q + 1 ], p[ q + 2 ] ) )
	for w in citydata.ways( CITY, raw = raw ).values():
		if w[ 'type' ] != 0 or w[ 'kind' ] > 4: continue
		for a, b in zip( w[ 'pts' ], w[ 'pts' ][ 1: ] ):
			for i in range( int( ( min( a[ 0 ], b[ 0 ] ) - 12 ) // 24 ), int( ( max( a[ 0 ], b[ 0 ] ) + 12 ) // 24 ) + 1 ):
				for j in range( int( ( min( a[ 1 ], b[ 1 ] ) - 12 ) // 24 ), int( ( max( a[ 1 ], b[ 1 ] ) + 12 ) // 24 ) + 1 ): WG.setdefault( ( i, j ), [] ).append( ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], w[ 'width' ] / 2 ) )
	def onWay( x, z ):
		for ax, az, bx, bz, hw in WG.get( ( int( x // 24 ), int( z // 24 ) ), [] ):
			dx = bx - ax; dz = bz - az; t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
			if math.hypot( x - ax - dx * t, z - az - dz * t ) < hw: return True
		return False
	def aType( x, z ):
		for a in areas.get( ( int( ( x + OE - gE ) // CH ), int( ( ON - z - gN ) // CH ) ), [] ):
			if pip( x, z, a[ 1 ] ): return a[ 0 ]
		return None
	road = lambda x, z: onWay( x, z ) or aType( x, z ) in ( 3, 4 )
	def post( x, z, r = 0.75 ):
		for i in range( int( ( x - r ) // 8 ), int( ( x + r ) // 8 ) + 1 ):
			for j in range( int( ( z - r ) // 8 ), int( ( z + r ) // 8 ) + 1 ):
				for px, pz in PG.get( ( i, j ), [] ):
					if ( px - x ) ** 2 + ( pz - z ) ** 2 < r * r: return True
		return False
	n = 0; bad = { 'walk': [], 'far': [], 'post': [] }
	for p in P:
		for i in range( 0, len( p ), 5 ):
			x, z, y, nx, nz = p[ i:i + 5 ]; n += 1
			ix, iz = x - nx * 0.3, z - nz * 0.3
			if not road( ix, iz ):
				if aType( ix, iz ) in ( 5, 6 ): bad[ 'walk' ].append( ( x, z ) )
				elif not any( road( x - nx * d, z - nz * d ) for d in ( 0.6, 1.0, 1.5 ) ): bad[ 'far' ].append( ( x, z ) )
			if any( post( x + nx * o, z + nz * o ) for o in ( - 0.2, 0.45 ) ): bad[ 'post' ].append( ( x, z ) )
	def places( L ): # cluster within 15 m
		out = []
		for x, z in L:
			for c in out:
				if math.hypot( c[ 0 ] - x, c[ 1 ] - z ) < 15: c[ 2 ] += 1; break
			else: out.append( [ x, z, 1 ] )
		return [ f'{round( c[ 0 ] )},{round( c[ 1 ] )} ({c[ 2 ]} m)' for c in out ]
	print( f'{site}: {n} m of kerb, on the pavement {len( bad[ "walk" ] )}, off the road {len( bad[ "far" ] )}, on a post {len( bad[ "post" ] )}' )
	for k in ( 'walk', 'far', 'post' ):
		if bad[ k ]: print( f'  {k}: ' + '; '.join( places( bad[ k ] ) ) )
