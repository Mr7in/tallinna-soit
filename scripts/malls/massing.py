# Building masses of a shopping centre from the lidar surface model (1 m DSM, absolute heights = game y):
# the footprint (OSM outline) is cut into terraces of one roof height each. Small things on a roof (plant rooms,
# vents, cars on a deck, lamp posts) are folded into the roof around them; a terrace keeps the outline's own walls.
import glob, numpy as np, rasterio
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
from shapely.geometry import shape, Polygon, MultiPolygon, LineString
from shapely.ops import unary_union, polygonize

_R = None
def dsm_sheets( d ):
	global _R
	if _R is None: _R = [ ( r, r.read( 1 ) ) for r in ( rasterio.open( f ) for f in glob.glob( d + '/*.tif' ) ) ]
	return _R

def dsm_grid( d, x0, z0, x1, z1 ):
	# 1 m cells, row 0 at z0 (north edge in game terms: z grows to the south)
	W, H = int( np.ceil( x1 - x0 ) ), int( np.ceil( z1 - z0 ) )
	g = np.full( ( H, W ), np.nan, np.float32 )
	for r, a in dsm_sheets( d ):
		b = r.bounds
		for j in range( H ):
			N = 6589000 - ( z0 + j + 0.5 )
			if not ( b.bottom < N < b.top ): continue
			row = int( b.top - N )
			E0 = x0 + 542000 + 0.5
			i0 = max( 0, int( np.ceil( b.left - E0 ) ) ); i1 = min( W, int( np.floor( b.right - E0 ) ) + 1 )
			if i1 <= i0: continue
			cols = ( E0 + np.arange( i0, i1 ) - b.left ).astype( int )
			g[ j, i0 : i1 ] = a[ row, cols ]
	return g

def outline( D, ids = (), rels = () ):
	P = []
	for w in ids:
		pts = D[ 'ways' ][ w ][ 0 ]
		P.append( Polygon( pts ).buffer( 0 ) )
	for rid in rels:
		for r, mem, t in D[ 'rels' ]:
			if r != rid: continue
			lines = [ LineString( D[ 'ways' ][ w ][ 0 ] ) for w, role in mem if role == 'outer' and w in D[ 'ways' ] ]
			P.extend( polygonize( unary_union( lines ) ) )
	return unary_union( P ).buffer( 0 )

def terraces( F, dsm_dir, min_area = 60, tol = 0.7, extra = () ):
	# extra: polygons whose roof is taken as one terrace whatever the lidar says (a deck with cars on it)
	x0, z0, x1, z1 = [ np.floor( v ) for v in F.bounds[ : 2 ] ] + [ np.ceil( v ) for v in F.bounds[ 2 : ] ]
	g = dsm_grid( dsm_dir, x0 - 2, z0 - 2, x1 + 2, z1 + 2 )
	ox, oz = x0 - 2, z0 - 2
	from affine import Affine
	T = Affine( 1, 0, ox, 0, 1, oz )
	inside = features.rasterize( [ ( F, 1 ) ], out_shape = g.shape, transform = T, all_touched = False ).astype( bool )
	h = ndimage.median_filter( np.nan_to_num( g, nan = 0 ), size = 3 )
	lab = np.zeros( g.shape, np.int32 )
	for k, P in enumerate( extra ):
		m = features.rasterize( [ ( P, 1 ) ], out_shape = g.shape, transform = T ).astype( bool ) & inside
		lab[ m ] = - ( k + 1 )
	# roof levels: peaks of the height histogram inside the outline (each with enough roof under it), every cell to the nearest
	vals = h[ inside & ( lab == 0 ) ]
	bins = np.arange( np.floor( vals.min() ) - 1, np.ceil( vals.max() ) + 1.01, 0.2 )
	hist, _ = np.histogram( vals, bins )
	sm = np.convolve( hist, np.ones( 3 ), 'same' )
	peaks = [ k for k in range( 1, len( sm ) - 1 ) if sm[ k ] >= sm[ k - 1 ] and sm[ k ] > sm[ k + 1 ] and sm[ k - 1 : k + 2 ].sum() >= min_area ]
	lv = []
	for k in sorted( peaks, key = lambda k: - sm[ k ] ):
		y = ( bins[ k ] + bins[ k + 1 ] ) / 2
		if all( abs( y - q ) > 1.2 for q in lv ): lv.append( y )
	lv = np.array( sorted( lv ) )
	near = np.abs( h[ ..., None ] - lv[ None, None, : ] ).argmin( axis = 2 )
	free = inside & ( lab == 0 )
	cl = np.where( free, near + 1, 0 )
	nl = 0
	for q in range( len( lv ) ):
		cc, n = ndimage.label( cl == q + 1 )
		for c in range( 1, n + 1 ): nl += 1; lab[ cc == c ] = nl
	# fold small regions into the neighbour they share the longest border with, until none is left
	for it in range( 30 ):
		ids, cnt = np.unique( lab[ inside ], return_counts = True )
		small = [ ( c, l ) for l, c in zip( ids, cnt ) if c < min_area and l > 0 ]
		if not small: break
		for c, l in sorted( small ):
			m = lab == l
			if not m.any(): continue
			ring = ndimage.binary_dilation( m ) & ~m & inside
			nb = lab[ ring ]
			if not len( nb ): lab[ m ] = 0; inside[ m ] = False; continue
			v, n = np.unique( nb, return_counts = True )
			lab[ m ] = v[ np.argmax( n ) ]
	out = []
	for l in np.unique( lab[ inside ] ):
		m = ( lab == l ) & inside
		y = float( np.median( h[ m ] ) )
		polys = [ shape( s ) for s, v in features.shapes( m.astype( np.uint8 ), mask = m, transform = T ) if v == 1 ]
		P = unary_union( polys ).buffer( 0.6, join_style = 2 ).buffer( - 0.6, join_style = 2 ).simplify( 0.9 )
		out.append( ( y, P ) )
	# the outer walls follow the outline: every terrace is clipped to it, and the cells along the edge
	# (left out by the rasterising) go to the terrace next to them
	out.sort( key = lambda t: - t[ 1 ].area )
	cover = unary_union( [ P for _, P in out ] )
	rest = F.difference( cover )
	res = []; taken = Polygon()
	for y, P in out:
		near = [ r for r in ( rest.geoms if hasattr( rest, 'geoms' ) else [ rest ] ) if r.area > 0.01 and r.distance( P ) < 0.6 ]
		Q = unary_union( [ P ] + [ r for r in near ] ).intersection( F ).difference( taken ).buffer( 0 )
		rest = rest.difference( Q ); taken = taken.union( Q )
		if Q.area > 5: res.append( ( y, Q ) )
	return res, ( g, ox, oz )
