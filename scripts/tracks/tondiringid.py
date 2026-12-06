# Tondiringid (Martin, 6 Dec 2026): a lap from the Tondi Selver car park along Tondi tänav over its four roundabouts.
#
#   python3 scripts/tracks/tondiringid.py          (needs public/city: node scripts/fetch-city.mjs)
#
# Forward, as Martin described it: start on the car park's road along Tammsaare tee, round the east end of the car park into the
# aisle in front of the store, up the west side and along the back of Selver, left onto Sõjakooli, right at the Tondi roundabout,
# along Tondi over the Pöialpoisi and Kajaka roundabouts to the big roundabout at Linnu tee, all the way round it (the U-turn),
# back down Tondi to the Tammsaare tee lights, left into the Neste and through it back into the car park.
# Every roundabout is driven the way traffic goes round it (anticlockwise), passed on its own side: the via points below put the
# line on the right half of each ring. Tondi's dual carriageways are kept to their own side; the Neste is reached by the mapped
# left-turn link at the lights (OSM ways 1330239347, 488194423).
# The reverse lap is routed on its own: out through the Neste exit onto the northbound carriageway, the same U-turn, and back
# round the Tondi roundabout onto Sõjakooli, behind Selver the other way.
# Gates stand on straights, one ON the Linnu tee roundabout's far side (`gws`, so the U-turn cannot be skipped). The islands of
# the four roundabouts are walled off by dress.py (`rings`): nobody drives straight over them.
import json, math, os, sys
sys.path.insert( 0, os.path.dirname( os.path.abspath( __file__ ) ) )
src = open( os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), 'linnaring.py' ), encoding = 'utf8' ).read().split( '# ---------- Linnaring 2006' )[ 0 ]
# the lap passes the same points twice between the Pöialpoisi and Kajaka roundabouts (one carriageway, both ways): gates are
# matched in order along the lap, each after the one before, not to the nearest point of the whole lap
src = src.replace( "idx = [ min( range( n ), key = lambda i: ( P[ i ][ 0 ] - g[ 0 ] ) ** 2 + ( P[ i ][ 1 ] - g[ 1 ] ) ** 2 ) for g in gates ]",
	"idx = seq( P, gates )" )
def seq( P, gates ):
	n, out, lo = len( P ), [], 0
	near = lambda g, i: ( P[ i ][ 0 ] - g[ 0 ] ) ** 2 + ( P[ i ][ 1 ] - g[ 1 ] ) ** 2
	first = min( range( n ), key = lambda i: near( gates[ 0 ], i ) )
	for g in gates:
		cand = [ ( first + k ) % n for k in range( lo, n ) ]
		if g is gates[ 0 ]: best = first
		else: # the first stretch of the lap that comes within 10 m, and its nearest point
			k0 = next( ( k for k, i in enumerate( cand ) if near( g, i ) < 100 ), None )
			assert k0 is not None, 'gate %s is not near the lap' % ( g[ :2 ], )
			best = min( cand[ k0:k0 + 30 ], key = lambda i: near( g, i ) )
		out.append( best ); lo = ( best - first ) % n + 1
	return out
src = src.replace( "assert off < 3,", "assert off < 9," ) # gates are given roughly here and land on the lap point nearest to them
exec( src ) # graph(), via(), lap() and the map (same as the Linnaring layouts)

# the roundabouts: centre (game x, z) and the radius of the ring's middle line, fitted to OSM's ring ways
RINGS = { 'tondi': ( - 1378.5, 3641.0, 12.6 ), 'poialpoisi': ( - 1139.5, 3444.4, 11.5 ), 'kajaka': ( - 946.9, 3283.7, 13.6 ), 'linnu': ( - 756.4, 3158.5, 18.7 ) }
V, adj = graph( - 1600, - 700, 3050, 3900 )
# the rings as the game's carriageways draw them: the one-way pieces round each centre, circle fitted (the base map moved them)
def fitRing( k ):
	cx, cz, r = RINGS[ k ]
	P = [ ( x, z ) for x, z, _ in V if abs( math.hypot( x - cx, z - cz ) - r ) < 5 ]
	for it in range( 3 ):
		n = len( P ); mx = sum( p[ 0 ] for p in P ) / n; mz = sum( p[ 1 ] for p in P ) / n
		r = sum( math.hypot( p[ 0 ] - mx, p[ 1 ] - mz ) for p in P ) / n; cx, cz = mx, mz
		P = [ p for p in P if abs( math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) - r ) < 2.5 ]
	return ( cx, cz, r )
for k in list( RINGS ): RINGS[ k ] = fitRing( k ); print( 'ring', k, *( round( v, 1 ) for v in RINGS[ k ] ) )
def rp( k, deg ): # the ring's own vertex nearest to a compass angle (0 east, 90 north)
	cx, cz, r = RINGS[ k ]; a = math.radians( deg )
	on = [ ( x, z ) for x, z, _ in V if abs( math.hypot( x - cx, z - cz ) - r ) < 2.5 ]
	da = lambda x, z: abs( ( math.atan2( - ( z - cz ), x - cx ) - a + math.pi ) % ( 2 * math.pi ) - math.pi )
	return min( on, key = lambda q: da( *q ) )

# outbound (north-east) a ring is passed on its south-east half, inbound on its north-west half
OUT = lambda k: [ rp( k, 270 ), rp( k, 0 ) ]
IN = lambda k: [ rp( k, 90 ), rp( k, 180 ) ]
UTURN = [ rp( 'linnu', 270 ), rp( 'linnu', 0 ), rp( 'linnu', 90 ), rp( 'linnu', 180 ) ]
TONDI = [ ( - 1260, 3540 ) ]; MID = [ ( - 1040, 3365 ) ]

def clean( P ): # drop repeated points and the little out-and-back spikes where two pieces meet
	out = []
	for p in P:
		if out and math.hypot( p[ 0 ] - out[ - 1 ][ 0 ], p[ 1 ] - out[ - 1 ][ 1 ] ) < 0.3: continue
		out.append( p )
	changed = True
	while changed:
		changed = False
		for i in range( 1, len( out ) - 1 ):
			a, b, c = out[ i - 1 ], out[ i ], out[ i + 1 ]
			u = ( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); v = ( c[ 0 ] - b[ 0 ], c[ 1 ] - b[ 1 ] ); lu = math.hypot( *u ) or 1; lv = math.hypot( *v ) or 1
			if ( u[ 0 ] * v[ 0 ] + u[ 1 ] * v[ 1 ] ) / ( lu * lv ) < - 0.85 and min( lu, lv ) < 12: del out[ i ]; changed = True; break
	return out

def arcs( P ): # every passage of a roundabout as a clean arc round its island, anticlockwise (the map's ring pieces meet the arms
	# in nodes off the ring, and the shortest path through them made spikes out into the arms)
	d = lambda q, cx, cz: math.hypot( q[ 0 ] - cx, q[ 1 ] - cz )
	for k, ( cx, cz, r ) in RINGS.items():
		R0 = r + 6; i = 0; out = []
		while i < len( P ):
			if d( P[ i ], cx, cz ) >= R0: out.append( P[ i ] ); i += 1; continue
			# one passage: until the lap is well away from the ring (a spike into an arm comes back)
			j = i; last = i
			while j < len( P ) and d( P[ j ], cx, cz ) < r + 26:
				if d( P[ j ], cx, cz ) < R0: last = j
				j += 1
			out = out[ :len( out ) ]; a, b = P[ max( 0, i - 1 ) ], P[ min( len( P ) - 1, last + 1 ) ]
			ang = lambda q: math.atan2( - ( q[ 1 ] - cz ), q[ 0 ] - cx )
			a0, a1 = ang( a ), ang( b ); sweep = ( a1 - a0 ) % ( 2 * math.pi )
			if sweep < math.radians( 40 ): sweep += 2 * math.pi # a U-turn all the way round
			ra, rb = d( a, cx, cz ), d( b, cx, cz )
			m = max( 6, int( sweep * r / 3 ) ); y = sum( q[ 2 ] for q in P[ i:last + 1 ] ) / ( last + 1 - i )
			for q in range( 1, m ):
				t = q / m; th = a0 + sweep * t; e = min( 1, sweep * t / 0.6, sweep * ( 1 - t ) / 0.6 ) # ease in from the arm's radius
				rr = ( ra if t < 0.5 else rb ) * ( 1 - e ) + r * e
				out.append( ( cx + rr * math.cos( th ), cz - rr * math.sin( th ), y ) )
			print( '  %s: %d deg round' % ( k, round( math.degrees( sweep ) ) ) )
			i = last + 1
		P = out
	return P

# ---------- forward ----------
fw, _ = via( V, adj, [
	( - 1440, 3822 ), ( - 1385, 3822 ),                      # the car park's road along Tammsaare tee, east
	( - 1368, 3776 ), ( - 1400, 3790 ),                      # up the east side, left into the aisle in front of the store
	( - 1442, 3748 ), ( - 1352, 3672 ),                      # up the west side, the road behind Selver to Sõjakooli
	rp( 'tondi', 0 ), *TONDI, *OUT( 'poialpoisi' ), *MID, *OUT( 'kajaka' ), ( - 850, 3228 ),
	*UTURN, ( - 860, 3212 ),                                 # all the way round the Linnu tee roundabout, back on the other carriageway
	*IN( 'kajaka' ), *MID, *IN( 'poialpoisi' ), *TONDI, *IN( 'tondi' ), ( - 1480, 3703 ),
	( - 1549.4, 3759.1 ), ( - 1549.6, 3775.3 ), ( - 1521.5, 3804.6 ), # left at the lights into the Neste
	( - 1511, 3816.6 ), ( - 1474, 3822.7 ), ( - 1440, 3822 ) ] )
fw = clean( arcs( clean( fw[ :-1 ] ) ) )
F = lap( fw, [ ( - 1430, 3822, 0 ), ( - 1397, 3708, 0 ), ( - 1260, 3540, 0 ), ( - 850, 3228, 0 ), ( *rp( 'linnu', 90 ), 12, 'u' ), ( - 1040, 3365, 0 ), ( - 1450, 3683, 0 ) ] )

# ---------- reverse, routed on its own ----------
rv, _ = via( V, adj, [
	( - 1385, 3822 ), ( - 1440, 3822 ), ( - 1474, 3822.7 ), ( - 1511, 3816.6 ), # west along the car park's road
	( - 1518.8, 3807.7 ), ( - 1514.4, 3798.9 ), ( - 1536.8, 3763.8 ),           # through the Neste, out onto Tondi northbound
	( - 1470, 3712 ), *OUT( 'tondi' ), *TONDI, *OUT( 'poialpoisi' ), *MID, *OUT( 'kajaka' ), ( - 850, 3228 ),
	*UTURN, ( - 860, 3212 ),
	*IN( 'kajaka' ), *MID, *IN( 'poialpoisi' ), *TONDI, rp( 'tondi', 90 ), rp( 'tondi', 180 ), rp( 'tondi', 270 ), # round onto Sõjakooli
	( - 1352, 3672 ), ( - 1442, 3748 ), ( - 1400, 3790 ),                         # behind Selver, down the west side
	( - 1368, 3776 ), ( - 1385, 3822 ) ] )                                        # along the store front, down to the car park's road
rv = clean( arcs( clean( rv[ :-1 ] ) ) )
R = lap( rv, [ ( - 1430, 3822, 0 ), ( - 1470, 3712, 0 ), ( - 1260, 3540, 0 ), ( - 850, 3228, 0 ), ( *rp( 'linnu', 90 ), 12, 'u' ), ( - 1040, 3365, 0 ), ( - 1397, 3708, 0 ) ] )

T = { k: F[ k ] for k in ( 'len', 'pts', 'gates', 'gws' ) }
T[ 'r' ] = { k: R[ k ] for k in ( 'len', 'pts', 'gates', 'gws' ) }
INTRO = ( 'Tondi Selveri parklast mööda Tondi tänavat üle nelja ringristmiku. Start on parkla teel Tammsaare tee ääres, ring ümber parkla '
	'ja Selveri tagant Sõjakooli tänavale, Tondi ringilt paremale, üle Pöialpoisi ja Kajaka ringi kuni Linnu tee suure ringini. '
	'Seal tagasipööre ümber terve ringi, tagasi alla Tondit, foori juurest vasakule Neste tanklasse ja sealt parklasse tagasi. '
	'Ringe sõidetakse nagu liikluses, vastupäeva ja omal pool: saared on rehvidega kinni, otse üle lõigata ei saa.' )
new = { 'id': 'tondiringid', 'name': 'Tondiringid', 'by': 'tondiringid.py', 'intro': INTRO, **T }
OUTF = os.path.join( ROOT, 'src', 'tracks-data.json' )
old = [ t for t in json.load( open( OUTF ) ) if t[ 'id' ] != 'tondiringid' ]
at = max( [ i + 1 for i, t in enumerate( old ) if t[ 'id' ].startswith( 'linnaring' ) ] or [ 0 ] )
json.dump( old[ :at ] + [ new ] + old[ at: ], open( OUTF, 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
print( 'tondiringid', new[ 'len' ], 'm,', len( new[ 'pts' ] ) // 3, 'points, gates', new[ 'gates' ], new[ 'gws' ], '| reverse', new[ 'r' ][ 'len' ], 'm, gates', new[ 'r' ][ 'gates' ], new[ 'r' ][ 'gws' ] )
