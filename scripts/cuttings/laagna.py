# Laagna tee runs in a channel cut into the limestone (Lasnamäe kanal): vertical rock walls a few metres beyond the outer
# lane of each carriageway. The map build knows no such walls (the 5 m terrain model shows a bank), so the game drew the
# shoulder as asphalt climbing a slope. This reads the walls off the 1 m lidar surface model, cross-section by cross-section
# along both carriageways as the published map has them, and writes them as retaining wall segments the game lays over
# the map's own (`rw` of the street chunks; roads.js `CUT`): src/cuttings-data.json, { "<cx>_<cy>": [ 12 numbers a segment ] }
#   ax, az, ay, bx, bz, by, top, room, shoulder a, shoulder b, top a, top b
# (a -> b with the rock to the left; y: the street at the wall; top: the ground over the wall; shoulder: metres from the wall
# back to the carriageway's edge at each end: the game lays the concrete strip there).
#
#   python3 scripts/cuttings/laagna.py <folder for the lidar sheets> [debug.png x0 z0 x1 z1]
#
# Needs public/city (node scripts/fetch-city.mjs), rasterio, numpy, scipy. Sheets (4 MB each, 12 of them) are downloaded once.
# Run it again after every new map version: the carriageways may have moved.
import sys, os, math, json, urllib.request, numpy as np, rasterio
from scipy.ndimage import median_filter
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import citydata
CITY = os.path.join( ROOT, 'public', 'city' ); OUT = os.path.join( ROOT, 'src', 'cuttings-data.json' )
D = sys.argv[ 1 ]; os.makedirs( D, exist_ok = True )
OE, ON = 542000, 6589000
E0, N0, E1, N1 = 544000, 6588000, 550000, 6590000
SEEDS = { 'east': 3972, 'west': 11460 } # one way id of each carriageway (map 2026-12-05a); checked below by place
SEED_AT = { 'east': ( 3160, 167 ), 'west': ( 3360, 141 ) }
X0, X1 = 2640, 7000 # the channel: from the Pae rise to Mustakivi tee

# ---- the surface model ----
M = np.full( ( N1 - N0, E1 - E0 ), np.nan, np.float32 ) # row 0 in the south
for nk in range( N0 // 1000, N1 // 1000 ):
	for ek in range( E0 // 1000, E1 // 1000 ):
		s = '%d%d' % ( nk - 6000, ek ); f = '%s/%s.tif' % ( D, s )
		if not os.path.exists( f ) or os.path.getsize( f ) < 100000:
			u = 'https://geoportaal.maaruum.ee/index.php?lang_id=1&plugin_act=otsing&kaardiruut=%s&andmetyyp=ndsm_abs_1m_geotiff&dl=1&f=%s_dsm_1m.tif&page_id=614' % ( s, s )
			print( 'sheet', s, flush = True ); urllib.request.urlretrieve( u, f )
		a = rasterio.open( f ).read( 1 ).astype( np.float32 ); a[ a < - 100 ] = np.nan
		M[ nk * 1000 - N0: nk * 1000 - N0 + 1000, ek * 1000 - E0: ek * 1000 - E0 + 1000 ] = a[ ::- 1 ]

def H( x, z ):
	e = x + OE - E0 - 0.5; n = ON - z - N0 - 0.5
	i = int( math.floor( e ) ); j = int( math.floor( n ) )
	if i < 0 or j < 0 or i >= M.shape[ 1 ] - 1 or j >= M.shape[ 0 ] - 1: return float( 'nan' )
	fx = e - i; fy = n - j
	return float( M[ j, i ] * ( 1 - fx ) * ( 1 - fy ) + M[ j, i + 1 ] * fx * ( 1 - fy ) + M[ j + 1, i ] * ( 1 - fx ) * fy + M[ j + 1, i + 1 ] * fx * fy )

# ---- the two carriageways, put together from the map's pieces ----
W = citydata.ways( CITY, box = ( 543500, 6588000, 551500, 6590500 ) )
big = { u: w for u, w in W.items() if w[ 'kind' ] <= 1 and w[ 'type' ] == 0 and len( w[ 'pts' ] ) > 1 }
hd = lambda p, q: math.atan2( q[ 1 ] - p[ 1 ], q[ 0 ] - p[ 0 ] )
def ext( u, fwd ):
	out = [ u ]; seen = { u }
	while True:
		w = big[ out[ - 1 ] ]; e = w[ 'pts' ][ - 1 ] if fwd else w[ 'pts' ][ 0 ]
		h = hd( w[ 'pts' ][ - 2 ], w[ 'pts' ][ - 1 ] ) if fwd else hd( w[ 'pts' ][ 0 ], w[ 'pts' ][ 1 ] )
		best = None
		for v, o in big.items():
			if v in seen: continue
			s = o[ 'pts' ][ 0 ] if fwd else o[ 'pts' ][ - 1 ]
			if math.hypot( s[ 0 ] - e[ 0 ], s[ 1 ] - e[ 1 ] ) > 2.5: continue
			h2 = hd( o[ 'pts' ][ 0 ], o[ 'pts' ][ 1 ] ) if fwd else hd( o[ 'pts' ][ - 2 ], o[ 'pts' ][ - 1 ] )
			dh = abs( ( h2 - h + math.pi ) % ( 2 * math.pi ) - math.pi )
			if dh > 0.5: continue
			sc = dh - 0.15 * o[ 'width' ] # straight on, the wide one (not a slip road)
			if best is None or sc < best[ 0 ]: best = ( sc, v )
		if not best: return out
		out.append( best[ 1 ] ); seen.add( best[ 1 ] )

def seed( name ):
	u = SEEDS[ name ]; x, z = SEED_AT[ name ]
	near = lambda w: min( math.hypot( p[ 0 ] - x, p[ 1 ] - z ) for p in w[ 'pts' ] )
	if u in big and near( big[ u ] ) < 8: return u
	u = min( ( v for v, w in big.items() if w[ 'oneway' ] and w[ 'width' ] > 9 ), key = lambda v: near( big[ v ] ) ) # ids change with a new map
	assert near( big[ u ] ) < 8, 'no carriageway of Laagna tee at %s' % ( SEED_AT[ name ], )
	return u

# every other car road (slip roads, the streets on top): a wall never stands on one
OTH = {}
def others( chain ):
	G = {}
	for v, w in W.items():
		if v in chain or w[ 'type' ] != 0 or w[ 'kind' ] > 4: continue
		for a, b in zip( w[ 'pts' ], w[ 'pts' ][ 1: ] ):
			for i in range( int( min( a[ 0 ], b[ 0 ] ) // 20 ) - 1, int( max( a[ 0 ], b[ 0 ] ) // 20 ) + 2 ):
				for j in range( int( min( a[ 1 ], b[ 1 ] ) // 20 ) - 1, int( max( a[ 1 ], b[ 1 ] ) // 20 ) + 2 ): G.setdefault( ( i, j ), [] ).append( ( a, b, w[ 'width' ] / 2 ) )
	return G
def onRoad( G, x, z, y ):
	for a, b, hw in G.get( ( int( x // 20 ), int( z // 20 ) ), [] ):
		dx = b[ 0 ] - a[ 0 ]; dz = b[ 1 ] - a[ 1 ]; t = max( 0, min( 1, ( ( x - a[ 0 ] ) * dx + ( z - a[ 1 ] ) * dz ) / ( dx * dx + dz * dz or 1 ) ) )
		if math.hypot( x - a[ 0 ] - dx * t, z - a[ 1 ] - dz * t ) < hw + 1.0 and abs( a[ 3 ] + ( b[ 3 ] - a[ 3 ] ) * t - y ) < 3: return True
	return False
offs = np.arange( - 2, 20.01, 0.5 ) # metres out from the carriageway's edge, to the right of travel (the outer side)
walls = {}; dbg = []
for name in SEEDS:
	u = seed( name ); ch = ext( u, False )[ ::- 1 ][ :- 1 ] + ext( u, True ); P = []
	for v in ch:
		for p in big[ v ][ 'pts' ]:
			if P and math.hypot( P[ - 1 ][ 0 ] - p[ 0 ], P[ - 1 ][ 1 ] - p[ 1 ] ) < 0.05: continue
			P.append( ( p[ 0 ], p[ 1 ], p[ 3 ], big[ v ][ 'width' ] ) )
	# width as the game draws it changes at way joints: ease it over 30 m so the wall does not step
	S = [ 0 ]
	for i in range( 1, len( P ) ): S.append( S[ - 1 ] + math.hypot( P[ i ][ 0 ] - P[ i - 1 ][ 0 ], P[ i ][ 1 ] - P[ i - 1 ][ 1 ] ) )
	st = []; k = 0; s = 0
	while s < S[ - 1 ]:
		while S[ k + 1 ] < s: k += 1
		t = ( s - S[ k ] ) / max( 1e-6, S[ k + 1 ] - S[ k ] ); a = P[ k ]; b = P[ k + 1 ]
		dx = b[ 0 ] - a[ 0 ]; dz = b[ 1 ] - a[ 1 ]; l = math.hypot( dx, dz ) or 1
		st.append( [ a[ 0 ] + dx * t, a[ 1 ] + dz * t, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * t, a[ 3 ] / 2, dx / l, dz / l ] ); s += 2
	st = [ q for q in st if X0 <= q[ 0 ] <= X1 ]; G = others( set( ch ) )
	n = len( st ); foot = np.full( n, np.nan ); top = np.full( n, np.nan )
	for i, ( x, z, y, hw, ux, uz ) in enumerate( st ):
		rx, rz = - uz, ux
		mid = [ H( x + rx * o, z + rz * o ) - y for o in np.arange( - hw + 1, hw - 0.9, 1 ) ]
		if not np.isfinite( mid ).all() or np.median( mid ) > 2: continue # under a bridge
		d = np.nan_to_num( np.array( [ H( x + rx * ( hw + o ), z + rz * ( hw + o ) ) - y for o in offs ] ) ); d = median_filter( d, 3 )
		k1 = next( ( k for k in range( len( offs ) - 14 ) if d[ k ] > 1.5 and d[ k + 2 ] > 1.5 ), None )
		if k1 is None or offs[ k1 ] > 11: continue
		kf = k1
		while kf > 0 and d[ kf ] > 0.5: kf -= 1
		tp = float( np.percentile( d[ k1 + 3: k1 + 13 ], 25 ) ) # the ground over the wall, not the trees on it
		if tp < 2.2: continue
		kt = k1
		while kt < len( offs ) - 1 and d[ kt ] < 0.75 * tp: kt += 1
		if offs[ kt ] - offs[ kf ] > 4: continue # a bank, not a wall
		if offs[ kf ] + 0.5 < 0.6: continue # something standing on the kerb
		if onRoad( G, x + rx * ( hw + offs[ kf ] + 0.5 ), z + rz * ( hw + offs[ kf ] + 0.5 ), y ): continue
		foot[ i ] = offs[ kf ] + 0.5; top[ i ] = tp
	raw = foot.copy()
	# along the road: median over 40 m, gaps of up to 90 m bridged (bridges, bushes), short runs dropped, then eased
	def smooth( v, half, need ):
		o = np.full( n, np.nan )
		for i in range( n ):
			w = v[ max( 0, i - half ): i + half + 1 ]; w = w[ np.isfinite( w ) ]
			if len( w ) >= need: o[ i ] = np.median( w )
		return o
	f = smooth( foot, 10, 6 ); tpp = smooth( top, 15, 6 )
	ok = np.isfinite( f ) & np.isfinite( tpp ); idx = np.where( ok )[ 0 ]
	for a, b in zip( idx, idx[ 1: ] ):
		if 1 < b - a <= 45 and abs( f[ b ] - f[ a ] ) < 5:
			for q in range( a + 1, b ): t = ( q - a ) / ( b - a ); f[ q ] = f[ a ] + ( f[ b ] - f[ a ] ) * t; tpp[ q ] = tpp[ a ] + ( tpp[ b ] - tpp[ a ] ) * t
	for i in range( n ):
		if f[ i ] == f[ i ]:
			x, z, y, hw, ux, uz = st[ i ]
			if onRoad( G, x - uz * ( hw + f[ i ] ), z + ux * ( hw + f[ i ] ), y ) or any( onRoad( G, x - uz * ( hw + o ), z + ux * ( hw + o ), y ) for o in np.arange( 0.5, f[ i ], 1 ) ): f[ i ] = np.nan # a slip road joins here
	ok = np.isfinite( f ) & np.isfinite( tpp ); runs = []; i = 0
	while i < n:
		if not ok[ i ]: i += 1; continue
		j = i
		while j < n and ok[ j ]: j += 1
		if j - i >= 30: runs.append( ( i, j ) )
		i = j
	segs = []
	for a, b in runs:
		ff = f[ a: b ].copy(); tt = tpp[ a: b ].copy()
		for it in range( 3 ): # ease: 14 m moving mean, ends held
			pad = np.concatenate( [ np.full( 3, ff[ 0 ] ), ff, np.full( 3, ff[ - 1 ] ) ] ); ff = np.convolve( pad, np.ones( 7 ) / 7, 'valid' )
			pad = np.concatenate( [ np.full( 3, tt[ 0 ] ), tt, np.full( 3, tt[ - 1 ] ) ] ); tt = np.convolve( pad, np.ones( 7 ) / 7, 'valid' )
		# a run ends as rock does where it meets a bank: the face comes down to the street over 24 m (an abrupt end left a
		# hole between the cut floor and the ground beside it)
		for q in range( len( tt ) ):
			e = min( q, len( tt ) - 1 - q ) / 12.0
			if e < 1: tt[ q ] = max( 0.06, tt[ q ] * e * e * ( 3 - 2 * e ) )
		pts = []
		for q in range( a, b ):
			x, z, y, hw, ux, uz = st[ q ]; o = hw + ff[ q - a ]
			pts.append( ( x - uz * o, z + ux * o, y, y + tt[ q - a ], ff[ q - a ] ) )
		# thin: keep a point when the line would leave the wall by 12 cm or the shoulder / top by more
		keep = [ 0 ]
		for q in range( 1, len( pts ) - 1 ):
			A = pts[ keep[ - 1 ] ]; B = pts[ q + 1 ]; bad = False
			for r in range( keep[ - 1 ] + 1, q + 1 ):
				C = pts[ r ]; l = math.hypot( B[ 0 ] - A[ 0 ], B[ 1 ] - A[ 1 ] ) or 1; t = ( ( C[ 0 ] - A[ 0 ] ) * ( B[ 0 ] - A[ 0 ] ) + ( C[ 1 ] - A[ 1 ] ) * ( B[ 1 ] - A[ 1 ] ) ) / l / l
				dev = abs( ( C[ 0 ] - A[ 0 ] ) * ( B[ 1 ] - A[ 1 ] ) - ( C[ 1 ] - A[ 1 ] ) * ( B[ 0 ] - A[ 0 ] ) ) / l
				if dev > 0.12 or abs( A[ 2 ] + ( B[ 2 ] - A[ 2 ] ) * t - C[ 2 ] ) > 0.06 or abs( A[ 3 ] + ( B[ 3 ] - A[ 3 ] ) * t - C[ 3 ] ) > 0.25 or abs( A[ 4 ] + ( B[ 4 ] - A[ 4 ] ) * t - C[ 4 ] ) > 0.2: bad = True; break
			if bad or q - keep[ - 1 ] >= 12 or abs( pts[ q ][ 3 ] - pts[ q ][ 2 ] - pts[ keep[ - 1 ] ][ 3 ] + pts[ keep[ - 1 ] ][ 2 ] ) > 0.6: keep.append( q ) # the ground above is level along a segment: short ones where the rock's height changes
		keep.append( len( pts ) - 1 ); pts = [ pts[ q ] for q in keep ]
		for A, B in zip( pts, pts[ 1: ] ): segs.append( ( B, A ) ) # the rock is to the right of travel: turned round, it is to the left
	walls[ name ] = segs
	L = sum( math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) for a, b in segs )
	print( name, 'carriageway: %d m in the channel, wall %d m in %d stretches, %d segments, shoulder %.1f m, wall %.1f m high (median)' % ( n * 2, L, len( runs ), len( segs ), np.nanmedian( f ), np.nanmedian( tpp ) ) )
	dbg.append( ( st, raw ) )

man = citydata.manifest( CITY ); gE, gN, ch = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]
out = {}
r2 = lambda v: round( float( v ), 2 )
for segs in walls.values():
	for a, b in segs:
		top = ( a[ 3 ] + b[ 3 ] ) / 2
		row = [ r2( a[ 0 ] ), r2( a[ 1 ] ), r2( a[ 2 ] ), r2( b[ 0 ] ), r2( b[ 1 ] ), r2( b[ 2 ] ), r2( top ), 20, r2( a[ 4 ] ), r2( b[ 4 ] ), r2( a[ 3 ] ), r2( b[ 3 ] ) ]
		pad = 24 # every chunk whose ground the wall shapes
		for cx in range( int( ( min( a[ 0 ], b[ 0 ] ) - pad + OE - gE ) // ch ), int( ( max( a[ 0 ], b[ 0 ] ) + pad + OE - gE ) // ch ) + 1 ):
			for cy in range( int( ( ON - max( a[ 1 ], b[ 1 ] ) - pad - gN ) // ch ), int( ( ON - min( a[ 1 ], b[ 1 ] ) + pad - gN ) // ch ) + 1 ):
				out.setdefault( '%d_%d' % ( cx, cy ), [] ).extend( row )
json.dump( out, open( OUT, 'w' ), separators = ( ',', ':' ) )
print( 'wrote', OUT, len( out ), 'chunks', os.path.getsize( OUT ), 'bytes' )

if len( sys.argv ) > 6: # the plan over the orthophoto
	from PIL import Image, ImageDraw; import io
	x0, z0, x1, z1 = map( float, sys.argv[ 3:7 ] ); sc = 4
	u = 'https://kaart.maaamet.ee/wms/fotokaart?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=EESTIFOTO&STYLES=&SRS=EPSG:3301&BBOX=%f,%f,%f,%f&WIDTH=%d&HEIGHT=%d&FORMAT=image/jpeg' % ( x0 + OE, ON - z1, x1 + OE, ON - z0, ( x1 - x0 ) * sc, ( z1 - z0 ) * sc )
	im = Image.open( io.BytesIO( urllib.request.urlopen( u ).read() ) ).convert( 'RGB' ); dr = ImageDraw.Draw( im )
	px = lambda x, z: ( ( x - x0 ) * sc, ( z - z0 ) * sc )
	for st, raw in dbg:
		for q, r in zip( st, raw ):
			x, z, y, hw, ux, uz = q
			dr.point( px( x - uz * hw, z + ux * hw ), ( 0, 255, 255 ) ); dr.point( px( x + uz * hw, z - ux * hw ), ( 0, 255, 255 ) )
			if r == r: p = px( x - uz * ( hw + r ), z + ux * ( hw + r ) ); dr.ellipse( ( p[ 0 ] - 2, p[ 1 ] - 2, p[ 0 ] + 2, p[ 1 ] + 2 ), outline = ( 255, 255, 0 ) )
	for segs in walls.values():
		for a, b in segs: dr.line( [ px( a[ 0 ], a[ 1 ] ), px( b[ 0 ], b[ 1 ] ) ], ( 255, 0, 0 ), 2 )
	im.save( sys.argv[ 2 ] )
