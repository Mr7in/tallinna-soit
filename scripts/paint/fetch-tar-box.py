# TAR land cover (gis.tallinn.ee tar_maakate) for a box only: road (36), yard (47), walk (35), square/islands (45).
#   python3 scripts/paint/fetch-tar-box.py OUT E0 N0 E1 N1
import json, os, sys, time, urllib.request, urllib.parse
OUT = sys.argv[ 1 ]; E0, N0, E1, N1 = map( int, sys.argv[ 2:6 ] ); os.makedirs( OUT, exist_ok = True )
BASE = 'https://gis.tallinn.ee/arcgis/rest/services/tar_maakate/MapServer/'
LAYERS = { 36: 'road', 47: 'yard', 35: 'walk', 45: 'square' }
def get( L, e, n, off ):
	q = urllib.parse.urlencode( { 'geometry': f'{e},{n},{e + 1000},{n + 1000}', 'geometryType': 'esriGeometryEnvelope', 'inSR': 3301, 'outSR': 3301,
		'spatialRel': 'esriSpatialRelIntersects', 'outFields': 'objectid,kate', 'returnGeometry': 'true', 'resultOffset': off, 'resultRecordCount': 2000, 'f': 'json' } )
	for a in range( 5 ):
		try:
			d = json.load( urllib.request.urlopen( BASE + f'{L}/query?' + q, timeout = 90 ) )
			if 'error' in d: raise Exception( d[ 'error' ] )
			return d
		except Exception as ex:
			print( 'retry', L, e, n, ex, flush = True ); time.sleep( 5 * ( a + 1 ) )
	raise SystemExit( 'failed' )
for L, name in LAYERS.items():
	f = f'{OUT}/{name}.json'
	if os.path.exists( f ): continue
	res = {}
	for e in range( E0, E1, 1000 ):
		for n in range( N0, N1, 1000 ):
			off = 0
			while True:
				d = get( L, e, n, off )
				for ft in d.get( 'features', [] ):
					a = ft[ 'attributes' ]; g = ft.get( 'geometry' ) or {}
					if g.get( 'rings' ): res[ a[ 'objectid' ] ] = [ a.get( 'kate' ), [ [ [ round( x, 2 ), round( y, 2 ) ] for x, y in r ] for r in g[ 'rings' ] ] ]
				if not d.get( 'exceededTransferLimit' ): break
				off += 2000
	json.dump( res, open( f, 'w' ), separators = ( ',', ':' ) )
	print( 'saved', name, len( res ), flush = True )
