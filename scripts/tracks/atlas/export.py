# Track atlas, step 3: pick the candidates for the atlas page and write its data.
#   python3 scripts/tracks/atlas/export.py net.pkl cands.pkl outdir [count]
# outdir/base.json: the base map (streets by class, water, coast, green, rail, play area, the circuits that stay);
# outdir/cands.json: the picked laps with everything the page shows. Map coordinates: x = E - 542000, y = N - 6589000
# (north up, metres, the game's x and -z).
import json, math, os, pickle, sys
from shapely.geometry import LineString, Polygon
from pyproj import Transformer
sys.argv = [ sys.argv[ 0 ], sys.argv[ 1 ], 'x' ] + sys.argv[ 2: ]
G = {}
exec( open( os.path.dirname( os.path.abspath( __file__ ) ) + '/generate.py' ).read().split( "if __name__" )[ 0 ], G )
CANDS, OUTD = sys.argv[ 3 ], sys.argv[ 4 ]
COUNT = int( sys.argv[ 5 ] ) if len( sys.argv ) > 5 else 16
XY, ARCS, W, WAYS, NET = G[ 'XY' ], G[ 'ARCS' ], G[ 'W' ], G[ 'WAYS' ], G[ 'NET' ]
TO_LL = Transformer.from_crs( 3301, 4326, always_xy = True )
TO_EN = Transformer.from_crs( 4326, 3301, always_xy = True )
DISTRICTS = [ ( 'Kesklinn', 59.4355, 24.7545 ), ( 'Põhja-Tallinn', 59.4495, 24.6975 ), ( 'Haabersti', 59.4265, 24.6215 ),
	( 'Kristiine', 59.4225, 24.7115 ), ( 'Mustamäe', 59.4045, 24.6735 ), ( 'Nõmme', 59.3785, 24.6845 ), ( 'Lasnamäe', 59.4335, 24.8435 ),
	( 'Pirita', 59.4655, 24.8495 ), ( 'Viimsi', 59.5025, 24.8335 ), ( 'Maardu', 59.4715, 24.9985 ), ( 'Rae', 59.3615, 24.8815 ),
	( 'Saue', 59.3515, 24.6215 ), ( 'Harku', 59.4155, 24.5465 ) ]
DIST = [ ( n, *TO_EN.transform( lo, la ) ) for n, la, lo in DISTRICTS ]
def mx( p ): return [ round( p[ 0 ] - 542000, 1 ), round( p[ 1 ] - 6589000, 1 ) ]
def flat( pts, tol ):
	if len( pts ) < 2: return []
	ls = LineString( pts ).simplify( tol )
	out = []
	for p in ls.coords: out += [ round( p[ 0 ] - 542000 ), round( p[ 1 ] - 6589000 ) ]
	return out

def base():
	roads = { 'a': [], 'b': [], 'c': [] }
	for w in WAYS.values():
		h = w[ 'hw' ].replace( '_link', '' )
		k = 'a' if h in ( 'motorway', 'trunk', 'primary', 'secondary' ) else ( 'b' if h in ( 'tertiary', 'unclassified' ) else ( 'c' if h in ( 'residential', 'living_street' ) else None ) )
		if not k or not all( n in XY for n in w[ 'nd' ] ): continue
		f = flat( [ XY[ n ] for n in w[ 'nd' ] ], 2.5 )
		if f: roads[ k ].append( f )
	b = NET[ 'base' ]; out = { 'roads': roads }
	def polys( key, tol, amin ):
		r = []
		for nd in b[ key ]:
			if len( nd ) < 4 or nd[ 0 ] != nd[ -1 ] or not all( n in XY for n in nd ): continue
			pg = Polygon( [ XY[ n ] for n in nd ] )
			if not pg.is_valid or pg.area < amin: continue
			f = flat( list( pg.exterior.coords ), tol )
			if len( f ) >= 6: r.append( f )
		return r
	out[ 'water' ] = polys( 'water', 4, 800 )
	out[ 'green' ] = polys( 'green', 6, 6000 )
	out[ 'coast' ] = [ f for f in ( flat( [ XY[ n ] for n in nd if n in XY ], 3 ) for nd in b[ 'coast' ] ) if f ]
	out[ 'rail' ] = [ f for f in ( flat( [ XY[ n ] for n in nd if n in XY ], 3 ) for nd in b[ 'rail' ] ) if f ]
	area = json.load( open( G[ 'ROOT' ] + '/scripts/area.json' ) )
	out[ 'area' ] = [ v for p in area for v in ( round( p[ 0 ] - 542000 ), round( p[ 1 ] - 6589000 ) ) ]
	keep = []
	for t in json.load( open( G[ 'ROOT' ] + '/src/tracks-data.json' ) ):
		p = t[ 'pts' ]; keep.append( { 'name': t[ 'name' ], 'pts': [ round( v ) for i in range( 0, len( p ), 3 ) for v in ( p[ i ], -p[ i + 1 ] ) ] } )
	kl = [ w for w in WAYS.values() if w[ 'name' ] == 'Kloostrimetsa tee' and all( n in XY for n in w[ 'nd' ] ) ]
	if kl: keep.append( { 'name': 'Kloostrimetsa ring', 'approx': 1, 'parts': [ flat( [ XY[ n ] for n in w[ 'nd' ] ], 2 ) for w in kl ] } )
	ka = [ ( 'Tabasalu kardirada', 59.4306, 24.5480 ) ]
	for n, la, lo in ka:
		e, nn = TO_EN.transform( lo, la ); keep.append( { 'name': n, 'pt': [ round( e - 542000 ), round( nn - 6589000 ) ] } )
	out[ 'keep' ] = keep
	out[ 'districts' ] = [ { 'name': n, 'x': round( e - 542000 ), 'y': round( nn - 6589000 ) } for n, e, nn in DIST ]
	return out

def lapdata( e ):
	pts, nds = G[ 'polyline' ]( e[ 'arcs' ] )
	P = G[ 'resample' ]( pts ); n = len( P ); step = 5
	corners, sweep, st, chic, tech = G[ 'measure' ]( P )
	# the start: on the longest straight, 250 m before its end (FIA: T1 at least 250 m after the line), grid behind it
	S = max( st, key = lambda s: s[ 1 ] - s[ 0 ] ) if st else ( 0, 0 )
	slen = ( S[ 1 ] - S[ 0 ] ) * step
	line = ( S[ 1 ] - 250 // step ) % n if slen >= 330 else ( S[ 0 ] + ( S[ 1 ] - S[ 0 ] ) // 2 ) % n
	rot = lambda i: ( i - line ) % n
	cs = sorted( corners + sweep, key = lambda c: rot( c[ 'a' ] ) )
	T = []; k = 0
	for c in cs:
		mid = ( c[ 'a' ] + ( ( c[ 'b' ] - c[ 'a' ] ) % n ) // 2 ) % n
		if c[ 'k' ] != 'sweep': k += 1
		T.append( { 'n': k if c[ 'k' ] != 'sweep' else 0, 'p': mx( P[ mid ] ), 'ang': round( c[ 'ang' ] ), 'R': round( c[ 'R' ] ), 'k': c[ 'k' ], 's': rot( c[ 'a' ] ) * step } )
	t1 = next( ( t[ 's' ] for t in T if t[ 'n' ] == 1 ), None )
	hd = math.atan2( P[ ( line + 1 ) % n ][ 1 ] - P[ line - 1 ][ 1 ], P[ ( line + 1 ) % n ][ 0 ] - P[ line - 1 ][ 0 ] )
	straights = sorted( [ { 'len': ( b - a ) * step, 'pts': [ v for i in range( a, b + 1, 4 ) for v in mx( P[ i % n ] ) ] } for a, b in st if ( b - a ) * step >= 200 ], key = lambda s: -s[ 'len' ] )
	ch = [ { 'p': mx( P[ ( g[ 'b' ] + ( ( h[ 'a' ] - g[ 'b' ] ) % n ) // 2 ) % n ] ), 'a': round( g[ 'ang' ] ), 'b': round( h[ 'ang' ] ) } for g, h in chic ]
	te = [ [ v for i in range( a, ( b if b >= a else b + n ) + 1, 3 ) for v in mx( P[ i % n ] ) ] for a, b in tech ]
	cx = sum( p[ 0 ] for p in P ) / n; cy = sum( p[ 1 ] for p in P ) / n
	dist = min( DIST, key = lambda d: math.hypot( d[ 1 ] - cx, d[ 2 ] - cy ) )[ 0 ]
	streets = G[ 'names' ]( e[ 'arcs' ] )
	# reverse lap where it leaves the forward streets
	rev = None
	if e[ 'rev' ]:
		rp, _ = G[ 'polyline' ]( e[ 'rev' ][ 'arcs' ] )
		rev = { 'len': e[ 'rev' ][ 'len' ], 'share': round( e[ 'rev' ][ 'share' ], 2 ), 'pts': flat( rp, 1.5 ) }
	hw = {}
	for a in e[ 'arcs' ]:
		h = W[ ARCS[ a ][ 2 ] ][ 'hw' ].replace( '_link', '' ); hw[ h ] = hw.get( h, 0 ) + ARCS[ a ][ 4 ]
	minw = min( [ G[ 'est_width' ]( W[ ARCS[ a ][ 2 ] ] ) for a in e[ 'arcs' ] if ARCS[ a ][ 4 ] >= 80 and not W[ ARCS[ a ][ 2 ] ][ 'hw' ].endswith( '_link' ) ] or [ 0 ] )
	old = sum( 1 for p in P if G[ 'OLD' ].contains( G[ 'Point' ]( p ) ) ) / n
	fast = sum( 1 for c in corners if c[ 'k' ] == 'fast' ) + len( sweep )
	return { 'len': round( e[ 'len' ] ), 'pts': flat( P, 1.0 ), 'start': { 'p': mx( P[ line ] ), 'h': round( hd, 3 ) }, 't1': t1,
		'T': T, 'straights': straights, 'chic': ch, 'tech': te, 'district': dist, 'streets': streets, 'rev': rev,
		'hw': { k: round( v / e[ 'len' ], 2 ) for k, v in hw.items() }, 'minw': round( minw, 1 ), 'res': round( e[ 'res' ], 2 ), 'old': round( old, 2 ),
		'narrow': round( e[ 'narrow' ], 2 ), 'score': round( e[ 'score' ], 1 ), 'style': e[ 'style' ],
		'm': { 'corners': len( corners ), 'fast': fast, 'slow': sum( 1 for c in corners if c[ 'k' ] in ( 'slow', 'hairpin' ) ),
			'hairpin': sum( 1 for c in corners if c[ 'k' ] == 'hairpin' ), 'chic': len( chic ), 'tech': len( tech ),
			'longest': straights[ 0 ][ 'len' ] if straights else 0, 'long400': sum( 1 for s in straights if s[ 'len' ] >= 400 ) },
		'c': [ round( cx - 542000 ), round( cy - 6589000 ) ] }

def name( d ):
	tot = {}
	for nm, L in d[ 'streets' ]:
		if nm != '(nimeta)': tot[ nm ] = tot.get( nm, 0 ) + L
	top = sorted( tot, key = lambda k: -tot[ k ] )[ :2 ]
	short = lambda s: s.replace( ' maantee', ' mnt' ).replace( 'Juhan ', '' ).replace( 'Friedrich Robert ', '' ).replace( 'Jüri ', '' ).replace( 'Konstantin ', '' ).split( ' — ' )[ 0 ]
	return '–'.join( short( t ) for t in top ) or d[ 'district' ]

def character( m, d ):
	tags = []
	if m[ 'longest' ] >= 700 or m[ 'fast' ] >= 7: tags.append( 'kiire' )
	if m[ 'tech' ] >= 2 or m[ 'corners' ] >= 15: tags.append( 'tehniline' )
	if m[ 'chic' ] >= 4: tags.append( 'šikaanid' )
	if d[ 'res' ] >= 0.4: tags.append( 'väiketänavad' )
	return tags

if __name__ == '__main__':
	os.makedirs( OUTD, exist_ok = True )
	C = pickle.load( open( CANDS, 'rb' ) )
	# laps never cross or share a street with each other or with the circuits that stay (Martin, 11 Dec 2026)
	from shapely.geometry import LinearRing, Point as Pt
	pick = []; rings = []
	for e in C:
		if len( pick ) >= COUNT: break
		pts, nds = G[ 'polyline' ]( e[ 'arcs' ] )
		ring = LinearRing( pts )
		if not ring.is_simple or len( set( nds[ :-1 ] ) ) != len( nds ) - 1: continue
		if any( G[ 'OLD' ].contains( Pt( p ) ) for p in pts ): continue
		if any( ring.distance( r ) < 25 for r in rings ): continue
		d = lapdata( e )
		if d[ 'm' ][ 'longest' ] < 330: continue # no room for a start 250 m before T1
		pick.append( d ); rings.append( ring )
	for i, d in enumerate( pick ):
		d[ 'id' ] = 'R%02d' % ( i + 1 ); d[ 'name' ] = name( d ); d[ 'tags' ] = character( d[ 'm' ], d )
	json.dump( pick, open( OUTD + '/cands.json', 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
	json.dump( base(), open( OUTD + '/base.json', 'w' ), ensure_ascii = False, separators = ( ',', ':' ) )
	for d in pick:
		print( d[ 'id' ], d[ 'name' ], d[ 'district' ], d[ 'len' ], d[ 'score' ], d[ 'm' ], d[ 'tags' ] )
	print( os.path.getsize( OUTD + '/base.json' ) // 1024, 'kB base,', os.path.getsize( OUTD + '/cands.json' ) // 1024, 'kB laps' )
