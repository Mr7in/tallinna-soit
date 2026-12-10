# neardeck-walks.py: robot 3, pavements beside a bridge deck that lie on the lanes below it (10 Dec 2026, Martin at Tehnika
# tänav under the Pärnu mnt viaduct: grey "islands" on the road). The city's base map was traced from aerial photos, where a
# viaduct 8..12 m up leans 1..3 m off its place and hides the street beside it; prepare-extra cuts the base map along the
# deck slabs, but what the lean put beside a slab stays: the deck's own footways and islands lying on the street below.
#
# Rule (checked over the 10 cm orthophoto on all 42 finds of the loose rule, 10 Dec 2026): a base map footway, square or
# island (`a` types 1, 2, 5, 6) within 8 m of a deck slab, at most 200 m2, with 60 % or more of it on a ground car road.
# Plus HAND: pieces looked at on the photo by hand (cars standing on them). Writes public/walkfix.json, read by roads.js
# (`walkFix`): per chunk the `a` polygons and `sw` / `swa` triangles to leave out, with `chk` (counts of the chunk's lists)
# so a new map version skips it.
#
#   python3 scripts/sweep/neardeck-walks.py
import json, glob, os, collections
from shapely.geometry import LineString, Polygon, Point
from shapely.ops import unary_union

ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
# ( chunk, layer, a point inside the piece ): the raised pavement over Tehnika tänav's northbound lane by the viaduct (the
# photo has a queue of cars on it)
HAND = [ ( '2006_2376', 'sw', ( 152, 1890 ) ), ( '2006_2376', 'swa', ( 152.5, 1895.6 ) ), ( '2006_2376', 'a', ( 152.5, 1895.6 ) ) ] # the base map's island under it too

def pieces( S ):
	V, I = S[ 'v' ], S[ 'i' ]; nt = len( I ) // 3
	par = list( range( nt ) ); vt = {}
	def root( i ):
		while par[ i ] != i: par[ i ] = par[ par[ i ] ]; i = par[ i ]
		return i
	for t in range( nt ):
		for q in I[ t * 3 : t * 3 + 3 ]:
			k = ( round( V[ 2 * q ], 2 ), round( V[ 2 * q + 1 ], 2 ) )
			if k in vt: par[ root( t ) ] = root( vt[ k ] )
			else: vt[ k ] = t
	G = collections.defaultdict( list )
	for t in range( nt ): G[ root( t ) ].append( t )
	for ts in G.values(): yield ts, unary_union( [ Polygon( [ ( V[ 2 * I[ 3 * t + e ] ], V[ 2 * I[ 3 * t + e ] + 1 ] ) for e in range( 3 ) ] ) for t in ts ] )

DX = json.load( open( os.path.join( ROOT, 'public', 'deckext.json' ) ) ).get( 'chunks', {} )
out = {}; n = collections.Counter()
hand = collections.defaultdict( list )
for k, nm, p in HAND: hand[ k ].append( ( nm, p ) )
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		key, js = line.split( '\t', 1 )
		if '"a"' not in js and key not in hand and key not in DX: continue
		d = json.loads( js )
		# the deck patch first, as the game lays it (roads.js applies walkfix after deckext)
		X = DX.get( key )
		if X:
			for kk, vv in X.items():
				if kk not in ( 'chk', 'cx' ): d[ kk ] = vv
		e = {}
		slabs, roads = [], []
		for p in d.get( 'w', [] ):
			if len( p[ 7 ] ) < 4: continue
			P = list( zip( p[ 7 ][ 0::2 ], p[ 7 ][ 1::2 ] ) )
			if p[ 4 ] == 1:
				x = p[ 13 ] if len( p ) > 13 and p[ 13 ] else [ p[ 1 ] / 2 + 0.5 ] * 2
				slabs.append( LineString( P ).buffer( max( x[ 0 ], x[ 1 ] ), cap_style = 2 ) )
			elif p[ 4 ] == 0 and p[ 0 ] <= 3 and not ( len( p ) > 10 and p[ 10 ] ): roads.append( LineString( P ).buffer( p[ 1 ] / 2, cap_style = 2 ) )
		if slabs and roads:
			SL, RU = unary_union( slabs ), unary_union( roads )
			for ai, ( t, flat ) in enumerate( d.get( 'a', [] ) ):
				if t not in ( 1, 2, 5, 6 ) or len( flat ) < 6: continue
				pg = Polygon( list( zip( flat[ 0::2 ], flat[ 1::2 ] ) ) )
				if not pg.is_valid: pg = pg.buffer( 0 )
				if pg.area < 1 or pg.area > 200 or pg.distance( SL ) > 8: continue
				if pg.intersection( RU ).area >= 0.6 * pg.area: e.setdefault( 'a', [] ).append( ai ); n[ 'a' ] += 1
		for nm, pt in hand.get( key, [] ):
			if nm == 'a':
				for ai, ( t, flat ) in enumerate( d.get( 'a', [] ) ):
					if t in ( 1, 2, 5, 6 ) and len( flat ) >= 6 and Polygon( list( zip( flat[ 0::2 ], flat[ 1::2 ] ) ) ).buffer( 0 ).contains( Point( pt ) ) and ai not in e.get( 'a', [] ): e.setdefault( 'a', [] ).append( ai ); n[ 'a' ] += 1
				continue
			S = d.get( nm )
			if not S: continue
			for ts, pg in pieces( S ):
				if pg.distance( Point( pt ) ) < 3: e.setdefault( nm, [] ).extend( ts ); n[ nm ] += len( ts )
		if e:
			e[ 'chk' ] = [ len( d.get( 'w', [] ) ), len( d.get( 'a', [] ) ), len( ( d.get( 'sw' ) or {} ).get( 'i', [] ) ), len( ( d.get( 'swa' ) or {} ).get( 'i', [] ) ) ]
			out[ key ] = e
json.dump( out, open( os.path.join( ROOT, 'public', 'walkfix.json' ), 'w' ), separators = ( ',', ':' ) )
print( 'chunks', len( out ), dict( n ) )
