# Surface model (DSM, 1 m, Maa- ja Ruumiamet geoportal, 1 km sheets NNNEEE) around every bridge and street tunnel of the map: the lidar surface
# has the bridge decks and their ramps on it, which the 5 m terrain model and the flat-topped 3D structure blocks do not.
# Writes $CITY_CACHE/dsm/<sheet>.tif and $CITY_CACHE/dsm-bridges.bin for prepare-extra:
#   'DSM1', block size (m), count, then per block: E0, N0 (int32, metres) and size*size int16 heights in cm, rows from the south.
#   python3 scripts/bridges/fetch-dsm.py $CITY_CACHE
import gzip, re, os, sys, struct, urllib.request, time, numpy as np, rasterio
from pyproj import Transformer
CACHE = sys.argv[ 1 ]; D = CACHE + '/dsm'; os.makedirs( D, exist_ok = True )
T = Transformer.from_crs( 4326, 3301, always_xy = True )
BS = 50
CARW = ( 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'residential' )
nodes, ways, cur = {}, [], None
with gzip.open( CACHE + '/Tallinn.osm.gz', 'rt', encoding = 'utf8' ) as f:
	for l in f:
		l = l.strip()
		if l.startswith( '<node ' ):
			m = re.search( r' id="(\d+)".* lat="([\d.]+)" lon="([\d.]+)"', l )
			if m: nodes[ int( m.group( 1 ) ) ] = ( float( m.group( 3 ) ), float( m.group( 2 ) ) )
		elif l.startswith( '<way ' ): cur = { 'nd': [], 't': {} }
		elif cur is not None:
			if l.startswith( '<nd ' ): cur[ 'nd' ].append( int( l[ 9 : - 3 ] ) )
			elif l.startswith( '<tag ' ):
				m = re.match( r'<tag k="([^"]*)" v="([^"]*)"', l ); cur[ 't' ][ m.group( 1 ) ] = m.group( 2 )
			elif l == '</way>':
				t = cur[ 't' ]
				if t.get( 'bridge' ) not in ( None, 'no' ) and ( 'highway' in t or 'railway' in t ): ways.append( cur )
				# street tunnels too: their approaches run in cuttings (prepare-extra reads the cutting's floor)
				elif t.get( 'tunnel' ) not in ( None, 'no', 'building_passage' ) and t.get( 'highway' ) in CARW: ways.append( cur )
				cur = None
area = [ ( 526000, 6570000 ), ( 562000, 6606000 ) ]
blocks = set()
for w in ways:
	t = w[ 't' ]
	foot = t.get( 'highway' ) in ( 'footway', 'cycleway', 'path', 'steps', 'pedestrian', 'track', 'bridleway' )
	R = 60 if foot else 320
	for n in w[ 'nd' ]:
		if n not in nodes: continue
		e, nn = T.transform( *nodes[ n ] )
		if not ( area[ 0 ][ 0 ] < e < area[ 1 ][ 0 ] and area[ 0 ][ 1 ] < nn < area[ 1 ][ 1 ] ): continue
		for be in range( int( ( e - R ) // BS ), int( ( e + R ) // BS ) + 1 ):
			for bn in range( int( ( nn - R ) // BS ), int( ( nn + R ) // BS ) + 1 ):
				if ( ( be + 0.5 ) * BS - e ) ** 2 + ( ( bn + 0.5 ) * BS - nn ) ** 2 < ( R + BS ) ** 2: blocks.add( ( be, bn ) )
sheets = sorted( { ( be * BS // 1000, bn * BS // 1000 ) for be, bn in blocks } )
print( len( ways ), 'bridge and tunnel ways', len( blocks ), 'blocks', len( sheets ), 'sheets', flush = True )
data = {}
for ek, nk in sheets:
	s = f'{nk - 6000}{ek}'; f = f'{D}/{s}.tif'
	if not os.path.exists( f ):
		u = f'https://geoportaal.maaruum.ee/index.php?lang_id=1&plugin_act=otsing&kaardiruut={s}&andmetyyp=ndsm_abs_1m_geotiff&dl=1&f={s}_dsm_1m.tif&page_id=614'
		for a in range( 4 ):
			try:
				b = urllib.request.urlopen( urllib.request.Request( u, headers = { 'User-Agent': 'tallinna-soit-build/1.0' } ), timeout = 300 ).read()
				if b[ : 2 ] in ( b'II', b'MM' ): open( f, 'wb' ).write( b )
				else: open( f + '.none', 'wb' ).write( b'' )
				break
			except Exception as ex: print( 'retry', s, ex, flush = True ); time.sleep( 5 * ( a + 1 ) )
	if os.path.exists( f ):
		try: data[ ( ek, nk ) ] = rasterio.open( f ).read( 1 )
		except Exception as ex: print( 'bad sheet', s, ex )
out = [ b'DSM1', struct.pack( '<ii', BS, 0 ) ]
n = 0
for be, bn in sorted( blocks ):
	a = data.get( ( be * BS // 1000, bn * BS // 1000 ) )
	if a is None: continue
	c0 = be * BS - ( be * BS // 1000 ) * 1000; r1 = 1000 - ( bn * BS - ( bn * BS // 1000 ) * 1000 )   # rows of the sheet run from the north
	blk = a[ r1 - BS : r1, c0 : c0 + BS ][ :: - 1 ]
	v = np.where( np.isfinite( blk ) & ( blk > - 50 ) & ( blk < 300 ), blk, - 300 )
	out.append( struct.pack( '<ii', be * BS, bn * BS ) ); out.append( np.round( v * 100 ).astype( '<i2' ).tobytes() ); n += 1
out[ 1 ] = struct.pack( '<ii', BS, n )
open( CACHE + '/dsm-bridges.bin', 'wb' ).write( b''.join( out ) )
print( 'blocks written', n, round( sum( len( o ) for o in out ) / 1e6, 1 ), 'MB' )
