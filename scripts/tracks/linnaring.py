# Linnaring 2006 and Linnaring 2007: the two layouts of the Lasnamäe street race, laid by hand on the game's own carriageways
# (Dec 2026, from the track drawings Martin supplied; they replace the routed "Lasnamäe Linnaring").
#
#   python3 scripts/tracks/linnaring.py            (needs public/city: node scripts/fetch-city.mjs)
#
# 2006: Smuuli tee. Its two carriageways lie far apart north of the Kalevipoja junction (the straight and the old curve),
#       Narva maantee closes the loop in the north, the U-turn is the link round the tip of the median by the Laagna tee ramps.
#       Forward is the way the race ran (clockwise, against today's one-way direction); the reverse lap is the legal way round.
# 2007: Laagna tee, both carriageways between the two paved crossovers of the median (west of Võidujooksu bridge and by Pae park).
# Gates stand on straights only, and one stands ON every U-turn (`gws`: its width, so the turn cannot be cut over the median).
# Writes the two into src/tracks-data.json (same shape as build-tracks.mjs, plus `gws` and `by`); the other circuits stay.
import json, glob, math, heapq, os
from collections import defaultdict

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
CITY = os.path.join( ROOT, 'public', 'city' )
OUT = os.path.join( ROOT, 'src', 'tracks-data.json' )
OE, ON = 542000, 6589000
man = json.load( open( os.path.join( CITY, 'manifest.json' ) ) )

# ---- the map: car road pieces and the drawn hard surfaces ----
chunks, pieces, seen = {}, [], set()
for f in glob.glob( os.path.join( CITY, 'pk_o_*' ) ):
	for line in open( f, encoding = 'utf8' ):
		t = line.find( '\t' )
		if t < 0: continue
		d = json.loads( line[ t + 1: ] )
		chunks[ line[ :t ] ] = d.get( 'a' ) or []
		for w in d.get( 'w' ) or []:
			if w[ 0 ] > 3 or not w[ 7 ] or len( w[ 7 ] ) < 4: continue
			k = ( w[ 7 ][ 0 ], w[ 7 ][ 1 ], len( w[ 7 ] ) )
			if k in seen: continue
			seen.add( k ); pieces.append( ( w[ 0 ], w[ 1 ], w[ 7 ], w[ 9 ] ) )

def pip( x, z, fl ):
	c, n = False, len( fl ) // 2
	for i in range( n ):
		j = ( i - 1 ) % n
		xi, zi, xj, zj = fl[ i * 2 ], fl[ i * 2 + 1 ], fl[ j * 2 ], fl[ j * 2 + 1 ]
		if ( zi > z ) != ( zj > z ) and x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi: c = not c
	return c

def hard( x, z ): # asphalt or paving drawn there (areas: 0 / 3 yard, 1 square, 4 between two carriageways)
	key = '%d_%d' % ( ( x + OE - man[ 'gridE' ] ) // man[ 'chunk' ], ( - z + ON - man[ 'gridN' ] ) // man[ 'chunk' ] )
	return any( a[ 0 ] in ( 0, 1, 3, 4 ) and pip( x, z, a[ 1 ] ) for a in chunks.get( key, [] ) )

def graph( x0, x1, z0, z1 ):
	V, key, adj = [], {}, defaultdict( list )
	def vid( x, z, y ):
		k = ( round( x ), round( z ) )
		for dx in ( - 1, 0, 1 ):
			for dz in ( - 1, 0, 1 ):
				for i in key.get( ( k[ 0 ] + dx, k[ 1 ] + dz ), [] ):
					if math.hypot( V[ i ][ 0 ] - x, V[ i ][ 1 ] - z ) < 1.2 and abs( V[ i ][ 2 ] - y ) < 2.5: return i
		V.append( ( x, z, y ) ); key.setdefault( k, [] ).append( len( V ) - 1 ); return len( V ) - 1
	for kind, w, p, y in pieces:
		n = len( p ) // 2
		if not any( x0 <= p[ i * 2 ] <= x1 and z0 <= p[ i * 2 + 1 ] <= z1 for i in range( n ) ): continue
		ids = [ vid( p[ i * 2 ], p[ i * 2 + 1 ], y[ i ] if y and i < len( y ) and y[ i ] is not None else 0 ) for i in range( n ) ]
		for a, b in zip( ids, ids[ 1: ] ):
			if a == b: continue
			d = math.hypot( V[ a ][ 0 ] - V[ b ][ 0 ], V[ a ][ 1 ] - V[ b ][ 1 ] )
			adj[ a ].append( ( b, d, w ) ); adj[ b ].append( ( a, d, w ) )
	return V, adj

# the carriageways through the given points, in that order (direction is ours: a race may run against the one-way)
def via( V, adj, pts ):
	out, wid = [], []
	ids = [ min( range( len( V ) ), key = lambda i: ( V[ i ][ 0 ] - x ) ** 2 + ( V[ i ][ 1 ] - z ) ** 2 ) for x, z in pts ]
	for a, b in zip( ids, ids[ 1: ] ):
		D, prev, h = { a: 0 }, {}, [ ( 0, a ) ]
		while h:
			d, u = heapq.heappop( h )
			if u == b: break
			if d > D.get( u, 1e18 ): continue
			for v, l, w in adj[ u ]:
				if d + l < D.get( v, 1e18 ): D[ v ] = d + l; prev[ v ] = ( u, w ); heapq.heappush( h, ( d + l, v ) )
		if b not in D: raise SystemExit( 'no road between %s and %s' % ( V[ a ], V[ b ] ) )
		path = [ ( b, 0 ) ]
		while path[ - 1 ][ 0 ] != a: u, w = prev[ path[ - 1 ][ 0 ] ]; path[ - 1 ] = ( path[ - 1 ][ 0 ], w ); path.append( ( u, w ) )
		path.reverse()
		for i, w in ( path if not out else path[ 1: ] ): out.append( V[ i ] ); wid.append( w )
	return out, wid

def proj( poly, x, z ): # nearest point of a polyline: distance, x, z, y, arc length
	best, acc = None, 0
	for a, b in zip( poly, poly[ 1: ] ):
		dx, dz = b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ]; L2 = dx * dx + dz * dz or 1; L = math.sqrt( L2 )
		t = max( 0, min( 1, ( ( x - a[ 0 ] ) * dx + ( z - a[ 1 ] ) * dz ) / L2 ) ); px, pz = a[ 0 ] + dx * t, a[ 1 ] + dz * t
		d = math.hypot( px - x, pz - z )
		if best is None or d < best[ 0 ]: best = ( d, px, pz, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * t, acc + L * t )
		acc += L
	return best

def cut( poly, s0, s1 ): # the part of a polyline between two arc lengths
	out, acc = [], 0
	for a, b in zip( poly, poly[ 1: ] ):
		L = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] )
		if L == 0: continue
		if acc + L >= s0 and acc <= s1:
			t0, t1 = max( 0, ( s0 - acc ) / L ), min( 1, ( s1 - acc ) / L )
			if not out: out.append( tuple( a[ i ] + ( b[ i ] - a[ i ] ) * t0 for i in range( 3 ) ) )
			out.append( tuple( a[ i ] + ( b[ i ] - a[ i ] ) * t1 for i in range( 3 ) ) )
		acc += L
	return out

def dense( loop ): # a closed lap: a point every 5 m at most, every corner kept
	out = []
	for a, b in zip( loop, loop[ 1: ] + loop[ :1 ] ):
		L = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] )
		if L < 0.5: continue
		n = max( 1, math.ceil( L / 5 ) )
		for s in range( n ): out.append( tuple( a[ i ] + ( b[ i ] - a[ i ] ) * s / n for i in range( 3 ) ) )
	return out

def lap( loop, gates ):
	# gates: [ ( x, z, width or 0, 'u' on a U-turn ) ], the first is start / finish; the lap is turned to begin there
	P = dense( loop ); n = len( P )
	idx = [ min( range( n ), key = lambda i: ( P[ i ][ 0 ] - g[ 0 ] ) ** 2 + ( P[ i ][ 1 ] - g[ 1 ] ) ** 2 ) for g in gates ]
	P = P[ idx[ 0 ]: ] + P[ :idx[ 0 ] ]; idx = [ ( i - idx[ 0 ] ) % n for i in idx ]
	assert idx == sorted( idx ), 'gates out of order: %s' % idx
	cum = [ 0 ]
	for a, b in zip( P, P[ 1: ] ): cum.append( cum[ - 1 ] + math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) )
	L = cum[ - 1 ] + math.hypot( P[ 0 ][ 0 ] - P[ - 1 ][ 0 ], P[ 0 ][ 1 ] - P[ - 1 ][ 1 ] )
	head = lambda a, b: math.atan2( P[ b % n ][ 0 ] - P[ a % n ][ 0 ], P[ b % n ][ 1 ] - P[ a % n ][ 1 ] )
	for g, k in zip( gates, idx ):
		off = math.hypot( P[ k ][ 0 ] - g[ 0 ], P[ k ][ 1 ] - g[ 1 ] )
		assert off < 3, 'gate %s is %.1f m off the lap' % ( g[ :2 ], off )
		if len( g ) > 3: continue
		# a gate that is not a U-turn stands on a straight: the heading 3 points (10 .. 15 m) before and after agrees within 4 degrees
		bend = abs( math.degrees( math.atan2( math.sin( head( k, k + 3 ) - head( k - 3, k ) ), math.cos( head( k, k + 3 ) - head( k - 3, k ) ) ) ) )
		assert bend < 4, 'gate %s stands in a bend of %.1f degrees' % ( g[ :2 ], bend )
	r2 = lambda v: round( v * 100 ) / 100
	flat = lambda Q: [ r2( c ) for p in Q for c in p ]
	gws = [ g[ 2 ] for g in gates ]
	# the other way round: the same line, the same gates
	Q = [ P[ ( n - k ) % n ] for k in range( n ) ]
	ridx = sorted( ( ( n - k ) % n, w ) for k, w in zip( idx, gws ) )
	return { 'len': round( L ), 'pts': flat( P ), 'gates': idx, 'gws': gws, 'r': { 'len': round( L ), 'pts': flat( Q ), 'gates': [ k for k, w in ridx ], 'gws': [ w for k, w in ridx ] } }

# ---------- Linnaring 2006: Smuuli tee ----------
V, adj = graph( 4250, 4900, - 1250, - 380 )
loop, _ = via( V, adj, [
	( 4653.5, - 768.9 ),                                # the straight, by the flag of the drawing
	( 4749.98, - 575.46 ), ( 4787.35, - 499.43 ),        # down the east carriageway
	( 4790.67, - 493.11 ), ( 4770.12, - 481.98 ),        # the U-turn link round the tip of the median
	( 4757.15, - 501.3 ), ( 4690.98, - 622.01 ),         # up the west carriageway, over the Kalevipoja junction
	( 4501.87, - 869.32 ), ( 4398.1, - 999.34 ), ( 4394.79, - 1032.97 ), # the old curve of Smuuli tee, north to Narva maantee
	( 4390.62, - 1058.02 ), ( 4474.87, - 1112.65 ),      # Narva maantee, the carriageway towards Pirita
	( 4535.86, - 998.44 ), ( 4653.5, - 768.9 ) ] )       # back down the straight
loop.pop()
t06 = lap( loop, [
	( 4653.5, - 768.9, 0 ),        # start / finish
	( 4780.4, - 480.2, 10, 'u' ),  # ON the U-turn: the apex of the link
	( 4719.1, - 565.9, 0 ),        # west carriageway
	( 4397.0, - 1013.0, 0 ),       # the straight end of the curve before Narva maantee
	( 4435.8, - 1088.0, 0 ),       # Narva maantee
	( 4556.0, - 958.4, 0 ) ] )     # the straight

# ---------- Linnaring 2007: Laagna tee ----------
V, adj = graph( 2600, 3900, - 50, 500 )
north, _ = via( V, adj, [ ( 3748.91, 89.95 ), ( 2888.28, 251.81 ), ( 2760, 345 ) ] )                 # towards the centre
south, _ = via( V, adj, [ ( 2760, 381 ), ( 2945.63, 248.95 ), ( 3634.65, 172.64 ), ( 3749.56, 130.11 ) ] ) # towards Lasnamäe

# the paved crossovers: where the middle of the median is drawn as asphalt
run = []
for a, b in zip( north, north[ 1: ] ):
	L = math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] )
	for s in range( max( 1, int( L ) ) ):
		x, z = a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / max( 1, int( L ) ), a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / max( 1, int( L ) )
		d, px, pz, _, _ = proj( south, x, z )
		if 12 < d < 60 and hard( ( x + px ) / 2, ( z + pz ) / 2 ): run.append( ( ( x + px ) / 2, ( z + pz ) / 2 ) )
cross = []
for p in run:
	if cross and math.hypot( p[ 0 ] - cross[ - 1 ][ - 1 ][ 0 ], p[ 1 ] - cross[ - 1 ][ - 1 ][ 1 ] ) < 6: cross[ - 1 ].append( p )
	else: cross.append( [ p ] )
cross = [ c for c in cross if len( c ) >= 6 ]
assert len( cross ) == 2, 'expected two crossovers on Laagna tee, found %d' % len( cross )
mid = lambda c: ( ( c[ 0 ][ 0 ] + c[ - 1 ][ 0 ] ) / 2, ( c[ 0 ][ 1 ] + c[ - 1 ][ 1 ] ) / 2, math.hypot( c[ 0 ][ 0 ] - c[ - 1 ][ 0 ], c[ 0 ][ 1 ] - c[ - 1 ][ 1 ] ) )
E, W = sorted( ( mid( c ) for c in cross ), key = lambda m: - m[ 0 ] )
print( 'crossovers: east %.1f %.1f (%.0f m of asphalt), west %.1f %.1f (%.0f m)' % ( E + W ) )

TURN = 8 # the line leaves the middle of the carriageway this far before the crossover
sE, nE, sW, nW = proj( south, E[ 0 ], E[ 1 ] ), proj( north, E[ 0 ], E[ 1 ] ), proj( south, W[ 0 ], W[ 1 ] ), proj( north, W[ 0 ], W[ 1 ] )
loop = ( cut( south, sW[ 4 ] + TURN, sE[ 4 ] - TURN ) + [ ( E[ 0 ], E[ 1 ], ( sE[ 3 ] + nE[ 3 ] ) / 2 ) ]
	+ cut( north, nE[ 4 ] + TURN, nW[ 4 ] - TURN ) + [ ( W[ 0 ], W[ 1 ], ( sW[ 3 ] + nW[ 3 ] ) / 2 ) ] )
gS, gN = proj( south, 3200, 240 ), proj( north, 3450, 170 )
t07 = lap( loop, [
	( gS[ 1 ], gS[ 2 ], 0 ),                         # start / finish: the south carriageway before Võidujooksu bridge
	( E[ 0 ], E[ 1 ], round( E[ 2 ] ) - 1, 'u' ),   # ON the east U-turn
	( gN[ 1 ], gN[ 2 ], 0 ),                         # the north carriageway
	( W[ 0 ], W[ 1 ], round( W[ 2 ] ) - 2, 'u' ) ] ) # ON the west U-turn

# the text of the race screen (src/main.js shows T.intro; the English is in src/i18n.js under the same words)
I06 = 'Linnaringi 2006. aasta rada Smuuli teel. Start on sirgel, sealt alla Laagna tee ristmikuni, tagasipööre ümber eraldusriba tipu ja mööda vana Smuuli tee kurvi üles Narva maanteele. Sõidetakse nagu võistlusel, päripäeva. Tagasipöörde värav seisab täpselt pöörde peal: sealt tuleb läbi sõita, lõigata ei saa.'
I07 = 'Linnaringi 2007. aasta rada Laagna teel, kanali põhjas. Kaks pikka sirget ja kaks tagasipööret läbi eraldusriba: üks Pae pargi kohal, teine kanali alguses Kumu pool. Start on Pallasti silla juures: 2007. aastal suleti võistluseks Laagna tee Gonsiori ja Smuuli vahel ning Pallasti sild. Tagasipöörete väravad seisavad täpselt pöörde peal: sealt tuleb läbi sõita, lõigata ei saa.'
new = [ { 'id': 'linnaring2006', 'name': 'Linnaring 2006', 'by': 'linnaring.py', 'intro': I06, **t06 }, { 'id': 'linnaring2007', 'name': 'Linnaring 2007', 'by': 'linnaring.py', 'intro': I07, **t07 } ]
old = [ t for t in json.load( open( OUT ) ) if not t[ 'id' ].startswith( 'linnaring' ) ]
json.dump( new + old, open( OUT, 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
for t in new: print( t[ 'id' ], t[ 'len' ], 'm,', len( t[ 'pts' ] ) // 3, 'points, gates', t[ 'gates' ], 'widths', t[ 'gws' ], '| reverse gates', t[ 'r' ][ 'gates' ], t[ 'r' ][ 'gws' ] )
