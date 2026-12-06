# Tallinna lauluväljak (Song Festival Grounds): the song stage, its arch and legs, the fire tower and the circuit around them.
# Measured, not guessed: the shell's top is the 1 m lidar surface model (Maa- ja Ruumiamet geoportal `ndsm_abs_1m_geotiff`,
# sheets 589545, 590545, 589546, 590546), the outlines are OpenStreetMap's (stage way 779419887, tower 551329613), the lap is laid
# by hand over the 2023 10 cm orthophoto (sheets 589545, 590545, 589546) and the lidar's tall objects (trees, the stage, the
# tower, the stair tower at the south foot of the arch).
#   python3 scripts/lauluvaljak/build.py <folder with the four DSM sheets as NNNEEE.tif>
# Writes src/lauluvaljak-data.json. Heights are stored above the ground under them (the ground filled in under the stage from
# the open ground around it), so the game lays them on its own terrain: world.height( x, z ) + rel.
import sys, json, glob, numpy as np, rasterio
from rasterio.merge import merge
from scipy import ndimage
from matplotlib.path import Path

DSM = sys.argv[ 1 ]
OUT = sys.argv[ 2 ] if len( sys.argv ) > 2 else 'src/lauluvaljak-data.json'
OE, ON = 542000, 6589000 # game origin: x = E - OE, z = -( N - ON )
X0, Z0, X1, Z1 = 3650, -1060, 4060, -720 # game box read from the sheets
E0, N1 = X0 + OE, ON - Z0
E1, N0 = X1 + OE, ON - Z1
m, _ = merge( [ rasterio.open( f ) for f in glob.glob( DSM + '/*.tif' ) ], bounds = ( E0, N0, E1, N1 ) )
D = m[ 0 ].astype( float ) # row = N1 - N, col = E - E0, 1 m cells; cell (i, j) centre = game ( X0 + j + 0.5, Z0 + i + 0.5 )
def ij( x, z ): return int( np.floor( z - Z0 ) ), int( np.floor( x - X0 ) )
def at( x, z ): i, j = ij( x, z ); return D[ i, j ]

# ---------- the stage (OSM way 779419887): back curve and lip, both from the north tip to the south tip ----------
BACK = [ ( 3767.8, -961.3 ), ( 3759.4, -958.0 ), ( 3751.1, -953.6 ), ( 3744.7, -948.1 ), ( 3739.6, -941.9 ), ( 3735.5, -934.2 ), ( 3733.4, -927.9 ), ( 3731.9, -921.0 ),
	( 3731.9, -910.8 ), ( 3733.0, -905.1 ), ( 3734.7, -899.2 ), ( 3737.2, -893.5 ), ( 3738.4, -889.7 ), ( 3741.9, -887.3 ) ]
LIP = [ ( 3771.6, -959.8 ), ( 3772.0, -958.0 ), ( 3772.7, -954.2 ), ( 3773.5, -948.5 ), ( 3773.9, -940.0 ), ( 3773.4, -931.9 ), ( 3772.3, -925.1 ), ( 3770.6, -920.5 ),
	( 3767.4, -915.3 ), ( 3764.0, -910.2 ), ( 3758.8, -903.7 ), ( 3753.8, -898.6 ), ( 3745.9, -890.9 ), ( 3742.7, -889.4 ) ]
FOOT_S = ( 3763.4, -865.9 ) # where the arch comes down at the south (OSM's spike in the outline)
FOOT_N = ( 3802.5, -958.9 ) # and at the north, beside the tower
SHELL = BACK + LIP[ :: - 1 ]
# the two legs: the arch's ends and the shell's lobes run down to the ground (lidar: sloping surfaces from the shell's tips)
LEG_S = [ ( 3738.4, -889.7 ), ( 3741.9, -887.3 ), ( 3742.7, -889.4 ), ( 3753.8, -898.6 ), ( 3758.0, -886.0 ), FOOT_S, ( 3756.0, -866.0 ), ( 3746.0, -880.0 ) ]
LEG_N = [ ( 3759.4, -958.0 ), ( 3767.8, -961.3 ), ( 3771.6, -959.8 ), ( 3786.0, -961.0 ), FOOT_N, ( 3790.0, -950.0 ), ( 3775.0, -936.0 ), ( 3773.9, -940.0 ), ( 3772.0, -958.0 ) ]
TOWER = [ ( 3813.0, -964.8 ), ( 3818.0, -965.0 ), ( 3818.2, -958.7 ), ( 3813.2, -958.6 ) ] # OSM 551329613, 41 m
STAIR = { 'c': [ 3771.5, -857.5 ], 'u': None, 'l': 16.0, 'w': 5.2, 'h': None } # the white stair tower at the arch's south foot

def inside( poly, xs, zs ): return Path( poly ).contains_points( np.c_[ xs.ravel(), zs.ravel() ] ).reshape( xs.shape )

# ---------- the ground under the stage: open ground around it filled in (harmonic) ----------
ii, jj = np.mgrid[ 0 : D.shape[ 0 ], 0 : D.shape[ 1 ] ]
XS, ZS = X0 + jj + 0.5, Z0 + ii + 0.5
struct = inside( SHELL, XS, ZS ) | inside( LEG_S, XS, ZS ) | inside( LEG_N, XS, ZS ) | inside( TOWER, XS, ZS )
struct = ndimage.binary_dilation( struct, iterations = 3 )
# what stands above the open ground (trees, kiosks, the stair tower) is not ground either: a cell is ground when it is no more
# than 0.6 m over the lowest point within 9 m
low = ndimage.minimum_filter( D, size = 19 )
okg = ( D - low < 0.6 ) & ~ struct
G = np.where( okg, D, np.nan )
fill = np.where( okg, D, np.nanmean( G ) )
for it in range( 1500 ): # Laplace fill of everything that is not ground
	av = ( np.roll( fill, 1, 0 ) + np.roll( fill, - 1, 0 ) + np.roll( fill, 1, 1 ) + np.roll( fill, - 1, 1 ) ) / 4
	fill = np.where( okg, D, av )
GROUND = ndimage.gaussian_filter( fill, 1.0 )
REL = D - GROUND

# ---------- the shell and the legs as a height grid ----------
gx0, gz0, gx1, gz1 = 3725, -968, 3808, -860
nx, nz = gx1 - gx0, gz1 - gz0
gxs, gzs = np.meshgrid( np.arange( nx ) + gx0 + 0.5, np.arange( nz ) + gz0 + 0.5 )
main = inside( SHELL, gxs, gzs ); legs = inside( LEG_S, gxs, gzs ) | inside( LEG_N, gxs, gzs )
rel = np.array( [ [ REL[ ij( x, z ) ] for x, z in zip( rx, rz ) ] for rx, rz in zip( gxs, gzs ) ] )
# the lidar's edge cells mix the shell with the ground below it: keep cells at least 1.5 m inside, then grow the surface back out
core = ndimage.binary_erosion( main, iterations = 2 )
val = np.where( core | ( legs & ( rel > 0.5 ) ), rel, np.nan )
val = ndimage.median_filter( np.nan_to_num( val, nan = - 99 ), size = 3 ); val[ val < - 50 ] = np.nan
for it in range( 6 ): # grow outwards into the edge cells
	nb = ndimage.generic_filter( np.nan_to_num( val, nan = - 1e9 ), lambda w: np.max( w ), size = 3 )
	val = np.where( np.isnan( val ) & ( main | legs ) & ( nb > - 1e8 ), nb, val )
sm = ndimage.gaussian_filter( np.nan_to_num( val ), 0.8 ) / np.maximum( ndimage.gaussian_filter( ( ~ np.isnan( val ) ).astype( float ), 0.8 ), 1e-6 )
val = np.where( np.isnan( val ), np.nan, sm )
# the front: the lidar's last metres before the open edge mix the shell with the stage floor under it (the lip in OSM lies 2..3 m
# beyond the lidar's), so within 6 m of the lip the shell rises straight on to the rim's height instead
def lipSeg( x, z ):
	best = ( 1e9, 0 )
	for k in range( len( LIP ) - 1 ):
		p, q = LIP[ k ], LIP[ k + 1 ]; dx, dz = q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ]
		t = max( 0, min( 1, ( ( x - p[ 0 ] ) * dx + ( z - p[ 1 ] ) * dz ) / ( dx * dx + dz * dz ) ) )
		d = np.hypot( x - p[ 0 ] - dx * t, z - p[ 1 ] - dz * t )
		if d < best[ 0 ]: best = ( d, ( p[ 0 ] + dx * t, p[ 1 ] + dz * t ) )
	return best
def lipPeak( x, z ): # the highest lidar cell within 4.5 m of a point on the lip, inside the shell
	b = 0
	for dx in range( -5, 6 ):
		for dz in range( -5, 6 ):
			if dx * dx + dz * dz <= 20 and Path( SHELL ).contains_point( ( x + dx, z + dz ) ): b = max( b, REL[ ij( x + dx, z + dz ) ] )
	return b
FRONT = 6.0
for j in range( nz ):
	for i in range( nx ):
		if not main[ j, i ] or np.isnan( val[ j, i ] ): continue
		x, z = gxs[ j, i ], gzs[ j, i ]
		d, q = lipSeg( x, z )
		if d >= FRONT: continue
		# the value FRONT m in from the lip along the same line
		bx, bz = x + ( x - q[ 0 ] ) / max( d, 0.3 ) * ( FRONT - d ), z + ( z - q[ 1 ] ) / max( d, 0.3 ) * ( FRONT - d )
		bi, bj = int( bx - gx0 ), int( bz - gz0 )
		inner = val[ bj, bi ] if 0 <= bi < nx and 0 <= bj < nz and not np.isnan( val[ bj, bi ] ) else val[ j, i ]
		top = lipPeak( *q )
		val[ j, i ] = top + ( inner - top ) * d / FRONT
# the lidar's roof is noisy (seams, gutters, birds): the shell is smoothed harder than the legs
okm = ~ np.isnan( val )
for sig, sel in ( ( 1.7, main ), ( 1.0, legs & ~ main ) ):
	num = ndimage.gaussian_filter( np.where( okm & sel, val, 0 ), sig ); den = ndimage.gaussian_filter( ( okm & sel ).astype( float ), sig )
	val = np.where( okm & sel & ( den > 0.2 ), num / np.maximum( den, 1e-6 ), val )
kind = np.where( main, 1, np.where( legs, 2, 0 ) )
kind[ np.isnan( val ) ] = 0
H = np.where( kind > 0, np.round( np.nan_to_num( val ) * 10 ), - 1 ).astype( int ) # decimetres above the ground
print( 'shell cells', int( ( kind == 1 ).sum() ), 'leg cells', int( ( kind == 2 ).sum() ), 'top', round( float( np.nanmax( val ) ), 1 ), 'm above ground' )

def relAt( x, z ): return float( REL[ ij( x, z ) ] )
# the lip's height along it (the rim beam): the highest lidar cell within 2 m inside the lip
def lipTop( x, z ):
	best = 0
	for dx in range( - 2, 3 ):
		for dz in range( - 2, 3 ):
			if dx * dx + dz * dz <= 4 and Path( SHELL ).contains_point( ( x + dx, z + dz ) ): best = max( best, relAt( x + dx, z + dz ) )
	return best
def dens( P, step ):
	out = []
	for a, b in zip( P[ : - 1 ], P[ 1 : ] ):
		L = np.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); n = max( 1, int( np.ceil( L / step ) ) )
		for k in range( n ): out.append( ( a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k / n ) )
	out.append( P[ - 1 ] ); return out
lip = dens( LIP, 1.5 )
lipH = [ max( lipTop( x, z ), lipPeak( x, z ) ) for x, z in lip ]
lipH = list( ndimage.gaussian_filter1d( np.array( lipH ), 2.0 ) )
back = dens( BACK, 1.5 )
backH = list( ndimage.gaussian_filter1d( np.array( [ max( relAt( x + ( 3752 - x ) * 0.06, z + ( -924 - z ) * 0.06 ), 0 ) for x, z in back ] ), 1.5 ) )
# the rim runs on from the lip's ends down to the two feet
rim = dens( [ FOOT_S, ( 3753.0, -878.0 ), LIP[ - 1 ] ], 1.5 )[ : - 1 ][ :: - 1 ]
rimS = [ ( x, z, lipH[ - 1 ] * ( 1 - np.hypot( x - LIP[ - 1 ][ 0 ], z - LIP[ - 1 ][ 1 ] ) / np.hypot( FOOT_S[ 0 ] - LIP[ - 1 ][ 0 ], FOOT_S[ 1 ] - LIP[ - 1 ][ 1 ] ) ) ** 1.4 ) for x, z in dens( [ LIP[ - 1 ], ( 3753.0, -878.0 ), FOOT_S ], 1.5 )[ 1 : ] ]
rimN = [ ( x, z, lipH[ 0 ] * ( 1 - np.hypot( x - LIP[ 0 ][ 0 ], z - LIP[ 0 ][ 1 ] ) / np.hypot( FOOT_N[ 0 ] - LIP[ 0 ][ 0 ], FOOT_N[ 1 ] - LIP[ 0 ][ 1 ] ) ) ** 1.4 ) for x, z in dens( [ LIP[ 0 ], ( 3786.0, -960.0 ), FOOT_N ], 1.5 )[ 1 : ] ]
RIM = [ ( x, z, h ) for x, z, h in rimN[ :: - 1 ] ] + [ ( x, z, h ) for ( x, z ), h in zip( lip, lipH ) ] + rimS
print( 'rim', len( RIM ), 'points, top', round( max( h for _, _, h in RIM ), 1 ) )

# the stair tower: the cells over 5 m near the south foot, as an oriented box
sx, sz = np.meshgrid( np.arange( 3762, 3781 ) + 0.5, np.arange( -869, -846 ) + 0.5 ) # (the trees south of it start at z = -846)
sr = np.array( [ [ relAt( x, z ) for x, z in zip( a, b ) ] for a, b in zip( sx, sz ) ] )
sel = sr > 5
px, pz = sx[ sel ], sz[ sel ]
c = np.array( [ px.mean(), pz.mean() ] ); C = np.cov( np.c_[ px, pz ].T ); w, v = np.linalg.eigh( C ); u = v[ :, 1 ]
a = ( np.c_[ px, pz ] - c ) @ u; b = ( np.c_[ px, pz ] - c ) @ np.array( [ - u[ 1 ], u[ 0 ] ] )
STAIR = { 'c': [ round( float( c[ 0 ] + u[ 0 ] * ( a.max() + a.min() ) / 2 ), 2 ), round( float( c[ 1 ] + u[ 1 ] * ( a.max() + a.min() ) / 2 ), 2 ) ], 'u': [ round( float( u[ 0 ] ), 4 ), round( float( u[ 1 ] ), 4 ) ],
	'l': round( float( a.max() - a.min() + 1 ), 1 ), 'w': round( float( b.max() - b.min() + 1 ), 1 ), 'h': round( float( np.percentile( sr[ sel ], 90 ) ), 1 ) }
print( 'stair tower', STAIR )
th = max( relAt( x, z ) for x in np.arange( 3813.5, 3818, 1 ) for z in np.arange( -964.5, -958.5, 1 ) )
print( 'tower top', round( th, 1 ) )
# the gallery from the shell's north tip to the tower: lidar along z = -960
gal = [ relAt( x, -960.5 ) for x in range( 3772, 3812 ) ]
print( 'gallery', [ round( g, 1 ) for g in gal ] )

# ---------- the lap ----------
LAPC = [ ( 3880, -953 ), ( 3920, -951 ), ( 3945, -946 ), ( 3962, -934 ), ( 3971, -912 ), ( 3973, -880 ), ( 3967, -850 ), ( 3955, -820 ), ( 3938, -801 ), ( 3917, -794 ),
	( 3895, -793 ), ( 3872, -801 ), ( 3846, -818 ), ( 3818, -834 ), ( 3795, -840 ), ( 3772, -839 ), ( 3750, -844 ), ( 3729, -858 ), ( 3713, -882 ), ( 3708, -912 ),
	( 3710, -940 ), ( 3722, -964 ), ( 3745, -980 ), ( 3775, -985 ), ( 3805, -986 ), ( 3826, -982 ), ( 3843, -969 ), ( 3858, -957 ) ]
def catmull( P, step ):
	P = np.array( P, float ); n = len( P ); out = []
	for i in range( n ):
		p0, p1, p2, p3 = P[ i - 1 ], P[ i ], P[ ( i + 1 ) % n ], P[ ( i + 2 ) % n ]
		for t in np.linspace( 0, 1, 60, endpoint = False ):
			out.append( 0.5 * ( 2 * p1 + ( - p0 + p2 ) * t + ( 2 * p0 - 5 * p1 + 4 * p2 - p3 ) * t * t + ( - p0 + 3 * p1 - 3 * p2 + p3 ) * t ** 3 ) )
	out = np.array( out ); seg = np.r_[ 0, np.cumsum( np.hypot( *np.diff( np.r_[ out, out[ : 1 ] ], axis = 0 ).T ) ) ]
	L = seg[ - 1 ]; s = np.arange( 0, L - step / 2, step ) if True else None
	s = np.linspace( 0, L, int( round( L / step ) ), endpoint = False )
	return np.c_[ np.interp( s, seg, np.r_[ out[ :, 0 ], out[ 0, 0 ] ] ), np.interp( s, seg, np.r_[ out[ :, 1 ], out[ 0, 1 ] ] ) ], L
LAP, LEN = catmull( LAPC, 2.0 )
n = len( LAP )
# turn per metre at each point (signed): kerbs and tyre walls go where the lap bends
hd = np.unwrap( np.arctan2( np.roll( LAP[ :, 1 ], - 1 ) - LAP[ :, 1 ], np.roll( LAP[ :, 0 ], - 1 ) - LAP[ :, 0 ] ) )
turn = ( np.roll( hd, - 3 ) - np.roll( hd, 3 ) ) / 12.0
turn = np.where( np.abs( turn ) > 3, 0, turn )
# gates: the start where the north straight begins, then one on every straight stretch about every 110 m
straight = np.array( [ max( abs( hd[ ( k + d ) % n ] - hd[ k ] ) for d in range( - 8, 9 ) ) < np.radians( 8 ) for k in range( n ) ] )
start = min( ( k for k in range( 0, 40 ) if straight[ k ] ), key = lambda k: abs( k - 10 ) )
gates = [ start ]
k = start
while True:
	k2 = k + 50
	while k2 < start + n - 25 and not straight[ k2 % n ]: k2 += 1
	if k2 >= start + n - 25: break
	gates.append( k2 % n ); k = k2
print( 'lap', round( LEN ), 'm', n, 'points, gates', gates, 'straight at gates', [ bool( straight[ g ] ) for g in gates ] )
# the stage's clearance from the lap (centre 4 m from the edge of the track at least 1.5 m)
for name, poly in ( ( 'shell', SHELL ), ( 'leg S', LEG_S ), ( 'leg N', LEG_N ), ( 'tower', TOWER ) ):
	pp = np.array( dens( poly + [ poly[ 0 ] ], 0.5 ) )
	dmin = min( np.hypot( pp[ :, 0 ] - x, pp[ :, 1 ] - z ).min() for x, z in LAP )
	print( 'lap to', name, round( dmin, 1 ), 'm' )
sc = np.array( STAIR[ 'c' ] ); su = np.array( STAIR[ 'u' ] ); sv = np.array( [ - su[ 1 ], su[ 0 ] ] )
dS = min( max( abs( ( np.array( p ) - sc ) @ su ) - STAIR[ 'l' ] / 2, abs( ( np.array( p ) - sc ) @ sv ) - STAIR[ 'w' ] / 2, 0 ) if True else 0 for p in LAP )
print( 'lap to stair tower (box, outside part)', round( float( min( np.hypot( max( abs( ( np.array( p ) - sc ) @ su ) - STAIR[ 'l' ] / 2, 0 ), max( abs( ( np.array( p ) - sc ) @ sv ) - STAIR[ 'w' ] / 2, 0 ) ) for p in LAP ) ), 1 ), 'm' )

r = lambda v, d = 2: round( float( v ), d )
data = {
	'src': 'lidar DSM 1 m (Maa- ja Ruumiamet), OSM ways 779419887 / 551329613, orthophoto 2023; scripts/lauluvaljak/build.py',
	'grid': { 'x0': gx0, 'z0': gz0, 'nx': nx, 'nz': nz, 'h': H.ravel().tolist(), 'k': kind.ravel().tolist() },
	'back': [ [ r( x ), r( z ), r( h ) ] for ( x, z ), h in zip( back, backH ) ],
	'lip': [ [ r( x ), r( z ), r( h ) ] for x, z, h in RIM ],
	'lipN': len( rimN ), 'lipS': len( rimS ), # rim points before / after the shell's own lip
	'shell': [ [ r( x ), r( z ) ] for x, z in SHELL ],
	'legS': [ [ r( x ), r( z ) ] for x, z in LEG_S ], 'legN': [ [ r( x ), r( z ) ] for x, z in LEG_N ],
	'backPoly': [ [ r( x ), r( z ) ] for x, z in BACK ],
	'tower': { 'p': [ [ r( x ), r( z ) ] for x, z in TOWER ], 'h': r( th, 1 ) },
	'stair': STAIR,
	'gallery': { 'a': [ 3770.0, -960.2 ], 'b': [ 3813.0, -961.0 ], 'top': r( float( np.median( [ g for g in gal if g > 5 ] ) ), 1 ) },
	'lap': { 'c': LAPC, 'p': [ [ r( x ), r( z ) ] for x, z in LAP ], 'len': r( LEN, 0 ), 'gates': gates, 'turn': [ r( t, 4 ) for t in turn ] },
}
json.dump( data, open( OUT, 'w' ), separators = ( ',', ':' ) )
print( 'wrote', OUT )
