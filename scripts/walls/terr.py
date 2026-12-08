# Shared readers for the wall scripts: the 1 m lidar terrain (fetch-dtm.py) and the game's own smoothed terrain (public/city/s_*.bin).
# Arrays are [ row = north - 1 - N, col = E ] (row 0 at the north edge), 1 m cells, cell centre at +0.5.
import os, json, math, numpy as np, rasterio
from rasterio.windows import Window
ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
CITY = os.path.join( ROOT, 'public', 'city' )
OE, ON = 542000, 6589000
def sheet( e, n ):
	a = ( n - 5900 ) // 100; c = ( n - 5900 ) % 100 // 10; b = ( e - 200 ) // 100; d = ( e - 200 ) % 100 // 10
	return '%d%d%d%d%d' % ( a, b, c, d, 1 + ( e % 10 >= 5 ) + 2 * ( n % 10 >= 5 ) )
def dtm( D, E0, N0, E1, N1 ):
	"""the lidar ground, metres; NaN where there is none"""
	M = np.full( ( N1 - N0, E1 - E0 ), np.nan, np.float32 )
	for nk in range( N0 // 5000 * 5, ( N1 - 1 ) // 1000 + 1, 5 ):
		for ek in range( E0 // 5000 * 5, ( E1 - 1 ) // 1000 + 1, 5 ):
			f = '%s/%s.tif' % ( D, sheet( ek, nk ) )
			if not os.path.exists( f ): continue
			e0 = max( E0, ek * 1000 ); e1 = min( E1, ek * 1000 + 5000 ); n0 = max( N0, nk * 1000 ); n1 = min( N1, nk * 1000 + 5000 )
			if e0 >= e1 or n0 >= n1: continue
			with rasterio.open( f ) as r: a = r.read( 1, window = Window( e0 - ek * 1000, nk * 1000 + 5000 - n1, e1 - e0, n1 - n0 ) ).astype( np.float32 )
			a[ a < - 100 ] = np.nan
			M[ N1 - n1: N1 - n0, e0 - E0: e1 - E0 ] = a
	return M
_T = {}
def _tile( tx, ty, t ):
	k = ( tx, ty )
	if k not in _T:
		f = '%s/s_%d_%d.bin' % ( CITY, tx, ty )
		_T[ k ] = np.fromfile( f, np.int16 ).astype( np.float32 ).reshape( t[ 'tile' ] + 1, t[ 'tile' ] + 1 ) / 20 if os.path.exists( f ) else None # row 0 south; stored in 5 cm steps
	return _T[ k ]
def smooth( E0, N0, E1, N1 ):
	"""the game's smoothed terrain (world.js sample( x, z, true )) at the centres of the same 1 m cells"""
	t = json.load( open( CITY + '/manifest.json' ) )[ 'terrain' ]; span = t[ 'tile' ] * t[ 'cell' ]
	M = np.full( ( N1 - N0, E1 - E0 ), np.nan, np.float32 )
	for ty in range( int( ( N0 - t[ 'n0' ] ) // span ), int( ( N1 - 1 - t[ 'n0' ] ) // span ) + 1 ):
		for tx in range( int( ( E0 - t[ 'e0' ] ) // span ), int( ( E1 - 1 - t[ 'e0' ] ) // span ) + 1 ):
			d = _tile( tx, ty, t )
			if d is None: continue
			te = t[ 'e0' ] + tx * span; tn = t[ 'n0' ] + ty * span
			e0 = max( E0, te ); e1 = min( E1, te + span ); n0 = max( N0, tn ); n1 = min( N1, tn + span )
			gx = ( np.arange( e0, e1 ) + 0.5 - te ) / t[ 'cell' ]; gy = ( np.arange( n0, n1 ) + 0.5 - tn ) / t[ 'cell' ]
			x0 = np.clip( np.floor( gx ).astype( int ), 0, t[ 'tile' ] - 1 ); y0 = np.clip( np.floor( gy ).astype( int ), 0, t[ 'tile' ] - 1 )
			ax = ( gx - x0 )[ None, : ]; ay = ( gy - y0 )[ :, None ]
			v = ( d[ np.ix_( y0, x0 ) ] * ( 1 - ax ) + d[ np.ix_( y0, x0 + 1 ) ] * ax ) * ( 1 - ay ) + ( d[ np.ix_( y0 + 1, x0 ) ] * ( 1 - ax ) + d[ np.ix_( y0 + 1, x0 + 1 ) ] * ax ) * ay
			M[ N1 - n1: N1 - n0, e0 - E0: e1 - E0 ] = v[ ::- 1 ]
	return M

# ---- what is built already or must stay as it is ----
import base64, zlib, sys
sys.path.insert( 0, os.path.join( ROOT, 'scripts', 'paint' ) )
import citydata
from PIL import Image, ImageDraw
_J = lambda *p: json.load( open( os.path.join( ROOT, *p ) ) )
MALLS = _J( 'src', 'malls-data.json' )[ 'sites' ]
STRUCT = _J( 'src', 'structures-data.json' )[ 'b' ]
CUTS = _J( 'src', 'cuttings-data.json' )
HARB = _J( 'public', 'harbour.json' ) if os.path.exists( os.path.join( ROOT, 'public', 'harbour.json' ) ) else { 'chunks': {} }
try: OWN = _J( 'scripts', 'walls', 'own-vabaduse.json' ) # cells of Vabaduse väljak's own ground (x, z pairs; scripts/walls/own.mjs)
except Exception: OWN = []
ROUND = [ ( 3775, - 925, 150 ) ] # the song stage stands on the terrain as it is
MAN = citydata.manifest( CITY )
def masks( E0, N0, E1, N1, keep = False ):
	"""three masks of the box, 1 px = 1 m, row 0 north: carriageways (0 none, else 1 + the road's direction: no wall stands
	across one), built (bridges, tunnels, the
	map's own retaining walls, places built by hand, the ports' flat quays: the terrain stays as it is there), water"""
	W, H = E1 - E0, N1 - N0
	px = lambda x, z: ( x + OE - E0, N1 - ( ON - z ) )
	road = Image.new( 'L', ( W, H ), 0 ); dr = ImageDraw.Draw( road )
	built = Image.new( 'L', ( W, H ), 0 ); db = ImageDraw.Draw( built )
	wet = Image.new( 'L', ( W, H ), 0 ); dw = ImageDraw.Draw( wet )
	def rline( flat, width ): # a carriageway, each piece drawn with its direction (1 + degrees 0..179 x 254 / 180)
		P = [ px( flat[ k ], flat[ k + 1 ] ) for k in range( 0, len( flat ) - 1, 2 ) ]
		for a, b in zip( P, P[ 1: ] ): dr.line( [ a, b ], fill = 1 + int( math.degrees( math.atan2( b[ 1 ] - a[ 1 ], b[ 0 ] - a[ 0 ] ) ) % 180 * 254 / 180 ), width = max( 1, int( round( width ) ) ) )
	def line( d, flat, step, width ):
		P = [ px( flat[ k ], flat[ k + 1 ] ) for k in range( 0, len( flat ) - 1, step ) ]
		if len( P ) > 1: d.line( P, fill = 255, width = max( 1, int( round( width ) ) ), joint = 'curve' )
		for p in ( P[ 0 ], P[ - 1 ] ) if P else (): d.ellipse( ( p[ 0 ] - width / 2, p[ 1 ] - width / 2, p[ 0 ] + width / 2, p[ 1 ] + width / 2 ), fill = 255 )
	gE, gN, ch = MAN[ 'gridE' ], MAN[ 'gridN' ], MAN[ 'chunk' ]
	for cx, cy, d in citydata.chunks( CITY, box = ( E0 - 40, N0 - 40, E1 + 40, N1 + 40 ) ):
		for w in d.get( 'w', [] ):
			if w[ 4 ]: line( db, w[ 7 ], 2, w[ 1 ] + 12 )
			elif w[ 0 ] <= 3: rline( w[ 7 ], max( 2, w[ 1 ] - 2.4 ) if w[ 0 ] == 3 else w[ 1 ] ) # (a service road's width is a guess, and car park aisles run along the foot of a wall: only its middle)
		G = d.get( 'g', [] )
		for k in range( 0, len( G ), 10 ):
			if G[ k + 7 ]: line( db, [ G[ k ], G[ k + 1 ], G[ k + 3 ], G[ k + 4 ] ], 2, G[ k + 6 ] * 2 + 12 )
			elif G[ k + 8 ] <= 3: rline( [ G[ k ], G[ k + 1 ], G[ k + 3 ], G[ k + 4 ] ], max( 2, G[ k + 6 ] * 2 - 2.4 ) if G[ k + 8 ] == 3 else G[ k + 6 ] * 2 )
		for q in d.get( 'd', [] ): line( db, q[ 4 ], 3, q[ 1 ] + 8 )
		R = d.get( 'rw', [] )
		for k in range( 0, len( R ), 8 ): line( db, [ R[ k ], R[ k + 1 ], R[ k + 3 ], R[ k + 4 ] ], 2, 12 )
		X = CUTS.get( '%d_%d' % ( cx, cy ), [] )
		for k in range( 0, len( X ), 12 ): line( db, [ X[ k ], X[ k + 1 ], X[ k + 3 ], X[ k + 4 ] ], 2, 30 )
		M = d.get( 'tm', [] )
		for k in range( 0, len( M ), 6 ): p = px( M[ k ], M[ k + 1 ] ); db.ellipse( ( p[ 0 ] - 12, p[ 1 ] - 12, p[ 0 ] + 12, p[ 1 ] + 12 ), fill = 255 )
		for q in d.get( 'wt', [] ):
			P = [ px( q[ 1 ][ k ], q[ 1 ][ k + 1 ] ) for k in range( 0, len( q[ 1 ] ) - 1, 2 ) ]
			if len( P ) > 2: dw.polygon( P, fill = 255 ); dw.line( P + P[ :1 ], fill = 255, width = 7 )
		hb = HARB[ 'chunks' ].get( '%d_%d' % ( cx, cy ) )
		if hb: # the port's zone (second plane of bits): the quays are laid flat there
			b = np.frombuffer( zlib.decompress( base64.b64decode( hb ) ), np.uint8 )
			e0 = gE + cx * ch - E0; n0 = gN + cy * ch
			for plane, tgt in ( ( 2, 'b' ), ( 0, 'w' ) ): # the flat quays; the water read off the photo
				bits = np.unpackbits( b[ 7813 * plane: 7813 * ( plane + 1 ) ] )[ : 62500 ].reshape( 250, 250 ) # row 0 south
				A = np.array( built if tgt == 'b' else wet )
				for j in range( 250 ):
					r = N1 - 1 - ( n0 + j )
					if 0 <= r < H:
						i0 = max( 0, - e0 ); i1 = min( 250, W - e0 )
						if i0 < i1: A[ r, e0 + i0: e0 + i1 ] |= bits[ j, i0: i1 ] * 255
				if tgt == 'b': built = Image.fromarray( A ); db = ImageDraw.Draw( built )
				else: wet = Image.fromarray( A ); dw = ImageDraw.Draw( wet )
	for s in MALLS: # (their walls and ramps are laid from the terrain as the map has it)
		for b in s.get( 'blocks', [] ):
			P = [ px( p[ 0 ], p[ 1 ] ) for p in b[ 'p' ] ]
			if len( P ) > 2: db.polygon( P, fill = 255 ); db.line( P + P[ :1 ], fill = 255, width = 16 )
		for r in s.get( 'ramps', [] ): line( db, [ v for p in r[ 'pts' ] for v in p[ :2 ] ], 2, 16 )
	for s in STRUCT:
		P = [ px( p[ 0 ], p[ 1 ] ) for p in s.get( 'o', [] ) ]
		if len( P ) > 2: db.polygon( P, fill = 255 ); db.line( P + P[ :1 ], fill = 255, width = 16 )
	for x, z, r in ROUND: p = px( x, z ); db.ellipse( ( p[ 0 ] - r, p[ 1 ] - r, p[ 0 ] + r, p[ 1 ] + r ), fill = 255 )
	if keep: return np.array( built ) > 0 # (for build-walls.py: where the terrain must stay as the map has it; Vabaduse väljak lays its own ground and asks the world's round it)
	for k in range( 0, len( OWN ), 2 ): p = px( OWN[ k ] + 0.5, OWN[ k + 1 ] + 0.5 ); db.rectangle( ( p[ 0 ] - 5, p[ 1 ] - 5, p[ 0 ] + 5, p[ 1 ] + 5 ), fill = 255 )
	return np.array( road ), np.array( built ) > 0, np.array( wet ) > 0

def buildings( E0, N0, E1, N1 ):
	"""footprints of the map's buildings (every triangle of the building meshes seen from above), 1 px = 1 m, row 0 north"""
	import glob, struct
	W, H = E1 - E0, N1 - N0
	im = Image.new( 'L', ( W, H ), 0 ); d = ImageDraw.Draw( im )
	gE, gN, ch = MAN[ 'gridE' ], MAN[ 'gridN' ], MAN[ 'chunk' ]
	for py in range( int( ( N0 - gN ) // ( ch * 4 ) ), int( ( N1 - gN ) // ( ch * 4 ) ) + 1 ):
		for px in range( int( ( E0 - gE ) // ( ch * 4 ) ), int( ( E1 - gE ) // ( ch * 4 ) ) + 1 ):
			f = '%s/pk_c_%d_%d.bin' % ( CITY, px, py )
			if not os.path.exists( f ): continue
			buf = open( f, 'rb' ).read(); n = struct.unpack_from( '<ii', buf, 0 )[ 1 ]
			idx = np.frombuffer( buf, np.int32, n * 4, 8 ).reshape( n, 4 )
			for cx, cy, off, ln in idx:
				e0 = gE + cx * ch; n0 = gN + cy * ch
				if e0 + ch < E0 or e0 > E1 or n0 + ch < N0 or n0 > N1: continue
				b = buf[ off: off + ln ]; _, nv, ni, wide = struct.unpack_from( '<IIII', b, 0 )
				q = np.frombuffer( b, np.int16, nv * 3, 16 ).reshape( nv, 3 ) / 10
				aoff = 16 + ( nv * 3 + ( nv * 3 ) % 2 ) * 2; ioff = aoff + nv * 4
				I = np.frombuffer( b, np.uint32 if wide else np.uint16, ni, ioff ).reshape( - 1, 3 )
				X = e0 + q[ :, 0 ] - E0; Y = N1 - ( n0 + q[ :, 2 ] )
				for a, b_, c in I:
					if abs( ( X[ b_ ] - X[ a ] ) * ( Y[ c ] - Y[ a ] ) - ( Y[ b_ ] - Y[ a ] ) * ( X[ c ] - X[ a ] ) ) < 0.05: continue # a wall seen edge-on
					d.polygon( [ ( X[ a ], Y[ a ] ), ( X[ b_ ], Y[ b_ ] ), ( X[ c ], Y[ c ] ) ], fill = 255 )
	return np.array( im ) > 0

_OSM = None
def osm( E0, N0, E1, N1 ):
	"""from the OSM extract (env OSM = the pickle of scripts/drift/osm-all.py; without it three empty masks): building footprints
	(newer than the lidar: a house built since stands in its building pit there), stone (cliffs, town walls: limestone faces)
	and wild (natural cliffs and quarries: no parapet on top)"""
	global _OSM
	W, H = E1 - E0, N1 - N0
	I = [ Image.new( 'L', ( W, H ), 0 ) for k in range( 3 ) ]; Dr = [ ImageDraw.Draw( i ) for i in I ]
	f = os.environ.get( 'OSM' )
	if not f or not os.path.exists( f ): return tuple( np.array( i ) > 0 for i in I )
	if _OSM is None:
		import pickle
		R = pickle.load( open( f, 'rb' ) ); _OSM = {}
		for w, ( p, t ) in R[ 'ways' ].items():
			k = 1 if 'building' in t or t.get( 'landuse' ) == 'construction' else 3 if t.get( 'natural' ) == 'cliff' else 4 if t.get( 'landuse' ) == 'quarry' else 2 if 'city_wall' in ( t.get( 'barrier' ), t.get( 'historic' ) ) or t.get( 'historic' ) in ( 'citywalls', 'castle', 'fort', 'bastion' ) else 0
			if not k or len( p ) < 2: continue
			xs = [ q[ 0 ] for q in p ]; zs = [ q[ 1 ] for q in p ]
			for i in range( int( min( xs ) // 500 ), int( max( xs ) // 500 ) + 1 ):
				for j in range( int( min( zs ) // 500 ), int( max( zs ) // 500 ) + 1 ): _OSM.setdefault( ( i, j ), [] ).append( ( k, p ) )
	px = lambda q: ( q[ 0 ] + OE - E0, N1 - ( ON - q[ 1 ] ) )
	x0, x1, z0, z1 = E0 - OE, E1 - OE, ON - N1, ON - N0; seen = set()
	for i in range( int( x0 // 500 ), int( x1 // 500 ) + 1 ):
		for j in range( int( z0 // 500 ), int( z1 // 500 ) + 1 ):
			for k, p in _OSM.get( ( i, j ), [] ):
				if id( p ) in seen: continue
				seen.add( id( p ) ); P = [ px( q ) for q in p ]
				if k == 1 and len( P ) > 2: Dr[ 0 ].polygon( P, fill = 255 )
				elif k == 2: Dr[ 1 ].line( P, fill = 255, width = 17 )
				elif k == 3: Dr[ 1 ].line( P, fill = 255, width = 25 ); Dr[ 2 ].line( P, fill = 255, width = 25 )
				elif k == 4 and len( P ) > 2: Dr[ 1 ].polygon( P, fill = 255 ); Dr[ 2 ].polygon( P, fill = 255 ); Dr[ 1 ].line( P + P[ :1 ], fill = 255, width = 30 ); Dr[ 2 ].line( P + P[ :1 ], fill = 255, width = 30 )
	return tuple( np.array( i ) > 0 for i in I )
