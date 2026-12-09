# Tondiringid, second layout (Martin, 9 Dec 2026, from his own drawing over the map): Tondi tänav only, a loop out and back.
#
#   python3 scripts/tracks/tondiringid.py          (needs public/city: node scripts/fetch-city.mjs)
#
# Start / finish on Tondi between the Pöialpoisi and Kajaka roundabouts, on the north-east-bound half, grandstands on the grass
# beside it. Out over the Kajaka roundabout onto the north-east-bound carriageway, all the way round the Linnu tee roundabout
# (U-turn), back down the south-west-bound side over Kajaka and Pöialpoisi, all the way round the Tondi roundabout by Selver
# (U-turn) and up again over Pöialpoisi to the line. Both ways on Tondi keep to their own half (right-hand traffic): on the
# stretches where Tondi is one carriageway the lap runs on its own half (a quarter of the road's width off the middle).
# Every roundabout is driven anticlockwise round its island (`arcs()`).
# Gates as Martin drew them: the line (both passes), by Rivi tänav (both passes), ON each U-turn on the far side of the ring
# (`gws`), by Tuve tänav (both passes). The id is new (`tondiringid2`): the first layout (6 Dec, through the Selver car park
# and the Neste) is gone, and its times were driven on another lap.
import json, math, os, sys
HERE = os.path.dirname( os.path.abspath( __file__ ) )
src = open( os.path.join( HERE, 'linnaring.py' ), encoding = 'utf8' ).read().split( '# ---------- Linnaring 2006' )[ 0 ]
# gates are matched in order along the lap (the lap passes the same stretch of Tondi out and back)
src = src.replace( "idx = [ min( range( n ), key = lambda i: ( P[ i ][ 0 ] - g[ 0 ] ) ** 2 + ( P[ i ][ 1 ] - g[ 1 ] ) ** 2 ) for g in gates ]", "idx = seq( P, gates )" )
src = src.replace( "assert off < 3,", "assert off < 9," ) # gates are given roughly and land on the lap point nearest to them
def seq( P, gates ):
	n, out, lo = len( P ), [], 0
	near = lambda g, i: ( P[ i ][ 0 ] - g[ 0 ] ) ** 2 + ( P[ i ][ 1 ] - g[ 1 ] ) ** 2
	first = min( range( n ), key = lambda i: near( gates[ 0 ], i ) )
	for g in gates:
		cand = [ ( first + k ) % n for k in range( lo, n ) ]
		if g is gates[ 0 ]: best = first
		else: # the first stretch of the lap that comes within 6 m, and its nearest point there
			k0 = next( ( k for k, i in enumerate( cand ) if near( g, i ) < 36 ), None )
			assert k0 is not None, 'gate %s is not near the lap' % ( g[ :2 ], )
			best = min( cand[ k0:k0 + 20 ], key = lambda i: near( g, i ) )
		out.append( best ); lo = ( best - first ) % n + 1
	return out
__file__ = os.path.join( HERE, 'linnaring.py' )
exec( src ) # graph(), via(), lap() and the map

# the car road pieces again, with their one-way flag (linnaring.py keeps none)
TWO = []
for f in glob.glob( os.path.join( CITY, 'pk_o_*' ) ):
	for line in open( f, encoding = 'utf8' ):
		t = line.find( '\t' )
		if t < 0: continue
		for w in json.loads( line[ t + 1: ] ).get( 'w' ) or []:
			p = w[ 7 ]
			if w[ 0 ] > 2 or w[ 3 ] or not p or len( p ) < 4: continue
			if not any( - 1450 < p[ i ] < - 700 and 3100 < p[ i + 1 ] < 3700 for i in range( 0, len( p ), 2 ) ): continue
			TWO.append( ( w[ 1 ], p ) )

RINGS = { 'tondi': ( - 1378.5, 3641.0, 12.6 ), 'poialpoisi': ( - 1139.5, 3444.4, 11.5 ), 'kajaka': ( - 946.9, 3283.7, 13.6 ), 'linnu': ( - 756.4, 3158.5, 18.7 ) }
V, adj = graph( - 1600, - 700, 3050, 3900 )
def fitRing( k ): # the ring as the game's carriageway draws it (the base map moved it off OSM)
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
OUT = lambda k: [ rp( k, 270 ), rp( k, 0 ) ]   # passed heading north-east: its south-east half
IN = lambda k: [ rp( k, 90 ), rp( k, 180 ) ]   # heading south-west: its north-west half

def clean( P ):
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

def onTwo( x, z ): # half width of a two-way carriageway under the point, else None
	best = None
	for w, p in TWO:
		for i in range( 0, len( p ) - 2, 2 ):
			ax, az, bx, bz = p[ i ], p[ i + 1 ], p[ i + 2 ], p[ i + 3 ]; dx, dz = bx - ax, bz - az; L2 = dx * dx + dz * dz or 1
			t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / L2 ) ); d = math.hypot( ax + dx * t - x, az + dz * t - z )
			if d < 1.0 and ( best is None or w > best ): best = w
	return best

def keepRight( P ): # on a two-way carriageway the lap runs on its own half: a quarter of the width right of the middle
	n = len( P ); off = []
	for i in range( n ):
		w = onTwo( P[ i ][ 0 ], P[ i ][ 1 ] ); off.append( w / 4 if w else 0.0 )
	for it in range( 6 ): off = [ ( off[ max( 0, i - 1 ) ] + 2 * off[ i ] + off[ min( n - 1, i + 1 ) ] ) / 4 for i in range( n ) ]
	out = []
	for i in range( n ):
		a, b = P[ max( 0, i - 1 ) ], P[ min( n - 1, i + 1 ) ]; tx, tz = b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ]; l = math.hypot( tx, tz ) or 1
		nx, nz = - tz / l, tx / l # right of travel (x east, z south)
		out.append( ( P[ i ][ 0 ] + nx * off[ i ], P[ i ][ 1 ] + nz * off[ i ], P[ i ][ 2 ] ) )
	return out

def arcs( P ): # every passage of a roundabout as a clean arc round its island, anticlockwise
	d = lambda q, cx, cz: math.hypot( q[ 0 ] - cx, q[ 1 ] - cz )
	for k, ( cx, cz, r ) in RINGS.items():
		R0 = r + 6; i = 0; out = []
		while i < len( P ):
			if d( P[ i ], cx, cz ) >= R0: out.append( P[ i ] ); i += 1; continue
			j = i; last = i
			while j < len( P ) and d( P[ j ], cx, cz ) < r + 26:
				if d( P[ j ], cx, cz ) < R0: last = j
				j += 1
			a, b = P[ max( 0, i - 1 ) ], P[ min( len( P ) - 1, last + 1 ) ]
			ang = lambda q: math.atan2( - ( q[ 1 ] - cz ), q[ 0 ] - cx )
			a0, a1 = ang( a ), ang( b ); sweep = ( a1 - a0 ) % ( 2 * math.pi )
			if sweep < math.radians( 40 ): sweep += 2 * math.pi # a U-turn all the way round
			ra, rb = d( a, cx, cz ), d( b, cx, cz )
			m = max( 6, int( sweep * r / 3 ) ); y = sum( q[ 2 ] for q in P[ i:last + 1 ] ) / ( last + 1 - i )
			for q in range( 1, m ):
				t = q / m; th = a0 + sweep * t; e = min( 1, sweep * t / 0.6, sweep * ( 1 - t ) / 0.6 )
				rr = ( ra if t < 0.5 else rb ) * ( 1 - e ) + r * e
				out.append( ( cx + rr * math.cos( th ), cz - rr * math.sin( th ), y ) )
			print( '  %s: %d deg round' % ( k, round( math.degrees( sweep ) ) ) )
			i = last + 1
		P = out
	return P

START = ( - 1018, 3345 )
fw, _ = via( V, adj, [
	START, *OUT( 'kajaka' ), ( - 850, 3228 ),                  # out on the north-east-bound carriageway
	rp( 'linnu', 270 ), rp( 'linnu', 0 ), rp( 'linnu', 90 ), rp( 'linnu', 180 ), ( - 860, 3212 ), # round the Linnu tee roundabout
	*IN( 'kajaka' ), ( - 1040, 3365 ), *IN( 'poialpoisi' ), ( - 1260, 3540 ),
	rp( 'tondi', 90 ), rp( 'tondi', 180 ), rp( 'tondi', 270 ), rp( 'tondi', 0 ), # round the Tondi roundabout by Selver
	( - 1260, 3540 ), *OUT( 'poialpoisi' ), START ] )
fw = clean( arcs( keepRight( clean( fw[ :-1 ] ) ) ) )
GATES = [ ( - 1018, 3346, 0 ), ( - 850, 3228, 0 ), ( *rp( 'linnu', 39 ), 13, 'u' ), ( - 858, 3212, 0 ), ( - 1022, 3341, 0 ),
	( - 1255, 3530, 0 ), ( *rp( 'tondi', 199 ), 11, 'u' ), ( - 1251, 3535, 0 ) ]
F = lap( fw, GATES )
T = { k: F[ k ] for k in ( 'len', 'pts', 'gates', 'gws' ) }
# "the other way round": driven backwards the loop is against traffic on every metre, so the reverse is the same legal loop
# started from the line's other half (heading south-west, the Tondi roundabout first, then Linnu tee)
gp = [ ( F[ 'pts' ][ g * 3 ], F[ 'pts' ][ g * 3 + 1 ], w, 'u' ) if w else ( F[ 'pts' ][ g * 3 ], F[ 'pts' ][ g * 3 + 1 ], 0 ) for g, w in zip( F[ 'gates' ], F[ 'gws' ] ) ]
R = lap( fw, gp[ 4: ] + gp[ :4 ] )
T[ 'r' ] = { k: R[ k ] for k in ( 'len', 'pts', 'gates', 'gws' ) }
INTRO = ( 'Tondi tänav edasi-tagasi. Start Pöialpoisi ja Kajaka ringi vahel, tribüünid muru peal raja ääres. Üle Kajaka ringi '
	'Linnu tee suure ringini, seal tagasipööre ümber terve ringi, tagasi alla Tondit üle Kajaka ja Pöialpoisi ringi ning Selveri juures '
	'Tondi ringil teine tagasipööre. Ringe sõidetakse nagu liikluses, vastupäeva ja omal poolel; saartel on punavalged äärekivid.' )
new = { 'id': 'tondiringid2', 'name': 'Tondiringid', 'by': 'tondiringid.py', 'intro': INTRO, **T }
OUTF = os.path.join( ROOT, 'src', 'tracks-data.json' )
old = [ t for t in json.load( open( OUTF ) ) if t[ 'id' ] not in ( 'tondiringid', 'tondiringid2' ) ]
at = max( [ i + 1 for i, t in enumerate( old ) if t[ 'id' ].startswith( 'linnaring' ) ] or [ 0 ] )
json.dump( old[ :at ] + [ new ] + old[ at: ], open( OUTF, 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
print( 'tondiringid2', new[ 'len' ], 'm,', len( new[ 'pts' ] ) // 3, 'points, gates', new[ 'gates' ], new[ 'gws' ], '| other half', new[ 'r' ][ 'gates' ] )
