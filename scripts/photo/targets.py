# Robot 4, step 1: the places worth checking against street photos (Mapillary), found by themselves, never listed by hand.
#   python3 scripts/photo/targets.py            -> .cache/photo/targets.json + public/robot/targets.json (the in-game robot, src/robot.js)
# Sources, most likely broken first:
#   ramps      shopping centre ramps, garage ramps and underground car park portals (src/malls-data.json)
#   deck       ends of every road deck (abutment + the ramp onto it) and tunnel mouths, from the published map (public/city pk_o)
#   sweep      places the other robots flagged (scripts/sweep/latest/issues.json, .cache/sweep/clash-places.json)
# Places within 40 m of each other are one target; a target keeps every reason it was picked for.
import json, glob, math, os, collections
ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
OUT = os.path.join( ROOT, '.cache/photo/targets.json' )
T = []
def add( kind, x, z, w, why, look = None ): T.append( { 'kind': kind, 'x': round( x, 1 ), 'z': round( z, 1 ), 'w': w, 'why': why, 'look': look } )

# shopping centres: every ramp (foot, middle, top), garage, portal
M = json.load( open( os.path.join( ROOT, 'src/malls-data.json' ) ) )[ 'sites' ]
for s in M:
	for r in s.get( 'ramps', [] ):
		p = r[ 'pts' ]
		for q in ( p[ 0 ], p[ len( p ) // 2 ], p[ -1 ] ): add( 'ramp', q[ 0 ], q[ 1 ], 3, s[ 'name' ] + ': ramp' )
	for k in ( 'portals', 'garages', 'under' ):
		for g in s.get( k, [] ):
			q = g.get( 'p' ) or g.get( 'a' ) or g.get( 'c' ) if isinstance( g, dict ) else g
			if isinstance( q, list ) and q and isinstance( q[ 0 ], list ): q = q[ 0 ]
			if isinstance( q, list ) and len( q ) >= 2 and all( isinstance( v, ( int, float ) ) for v in q[ :2 ] ): add( 'ramp', q[ 0 ], q[ 1 ], 3, s[ 'name' ] + ': ' + k[ :-1 ] )

# decks and tunnels: the ends of every run of deck (type 1) / tunnel (type 2) pieces, i.e. where a ground piece meets it
ends = collections.defaultdict( lambda: [ 0, 0, 0 ] )
for f in glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ):
	for line in open( f ):
		if '\t' not in line: continue
		d = json.loads( line.split( '\t', 1 )[ 1 ] )
		for w in d.get( 'w', [] ):
			if w[ 0 ] > 3 or w[ 4 ] not in ( 0, 1, 2 ): continue # car roads only
			f2 = w[ 7 ]
			for q in ( ( f2[ 0 ], f2[ 1 ] ), ( f2[ -2 ], f2[ -1 ] ) ):
				e = ends[ ( round( q[ 0 ] ), round( q[ 1 ] ) ) ]
				e[ w[ 4 ] ] += 1
for ( x, z ), e in ends.items():
	if e[ 1 ] and e[ 0 ]: add( 'deck', x, z, 2, 'deck end / ramp' )
	if e[ 2 ] and e[ 0 ]: add( 'deck', x, z, 2, 'tunnel mouth' )

# what the other robots found
p = os.path.join( ROOT, 'scripts/sweep/latest/issues.json' )
if os.path.exists( p ):
	for i in json.load( open( p ) ):
		if i.get( 'kind', 9 ) <= 2 and i.get( 'score', 0 ) >= 8: add( 'sweep', i[ 'x' ], i[ 'z' ], 1 + min( 2, i[ 'score' ] / 30 ), i[ 'label' ] )
p = os.path.join( ROOT, '.cache/sweep/clash-places.json' )
if os.path.exists( p ):
	for n, x, z, tag in json.load( open( p ) ):
		if n >= 4: add( 'sweep', x, z, 1 + min( 2, n / 10 ), 'clash ' + tag )

# only inside the play area (scripts/area.json, E / N): outside it the game draws nothing to compare
AREA = json.load( open( os.path.join( ROOT, 'scripts/area.json' ) ) )
def inArea( x, z ):
	E, N, c = x + 542000, 6589000 - z, False
	for i in range( len( AREA ) ):
		( ei, ni ), ( ej, nj ) = AREA[ i ], AREA[ i - 1 ]
		if ( ni > N ) != ( nj > N ) and E < ( ej - ei ) * ( N - ni ) / ( nj - ni ) + ei: c = not c
	return c
T = [ t for t in T if inArea( t[ 'x' ], t[ 'z' ] ) ]

# one target per 40 m: the heaviest reason is its kind, weights add up
T.sort( key = lambda t: -t[ 'w' ] )
G = []
for t in T:
	for g in G:
		if math.hypot( g[ 'x' ] - t[ 'x' ], g[ 'z' ] - t[ 'z' ] ) < 40:
			g[ 'w' ] += t[ 'w' ] * 0.5
			if t[ 'why' ] not in g[ 'why' ]: g[ 'why' ].append( t[ 'why' ] )
			break
	else: G.append( { **t, 'why': [ t[ 'why' ] ] } )
G.sort( key = lambda g: -g[ 'w' ] )
for i, g in enumerate( G ): g[ 'id' ] = f"{round( g['x'] )}_{round( g['z'] )}"; g[ 'rank' ] = i # the id stays when the list changes
os.makedirs( os.path.dirname( OUT ), exist_ok = True )
json.dump( G, open( OUT, 'w' ) )
PUB = os.path.join( ROOT, 'public/robot/targets.json' ); os.makedirs( os.path.dirname( PUB ), exist_ok = True )
json.dump( [ { k: g[ k ] for k in ( 'id', 'x', 'z', 'kind', 'why', 'w' ) } | { 'w': round( g[ 'w' ], 2 ) } for g in G ], open( PUB, 'w' ), separators = ( ',', ':' ), ensure_ascii = False )
print( len( G ), 'targets', collections.Counter( g[ 'kind' ] for g in G ) )
