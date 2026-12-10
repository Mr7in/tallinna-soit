# Robot 4, step 2: street photos that look at each target (Mapillary API v4; token in ~/.secrets/mapillary, never in the repo).
#   python3 scripts/photo/fetch.py [first] [count]   -> .cache/photo/shots.json + .cache/photo/img/<image id>.jpg
# A photo is kept when the target is inside its view (not at the edge), 8..90 m away, taken from a car-like height on a
# perspective camera (panoramas left for later), newest first, at most PER a target and two from one heading.
import json, math, os, sys, time, urllib.request, urllib.parse
from pyproj import Transformer
ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
C = os.path.join( ROOT, '.cache/photo' ); os.makedirs( C + '/img', exist_ok = True )
TOKEN = open( os.path.expanduser( '~/.secrets/mapillary' ) ).read().strip()
PER = int( os.environ.get( 'PER', 4 ) )
TO_LL = Transformer.from_crs( 3301, 4326, always_xy = True ); TO_EN = Transformer.from_crs( 4326, 3301, always_xy = True )
FIELDS = 'id,captured_at,computed_geometry,computed_compass_angle,camera_type,is_pano,camera_parameters,width,height,thumb_1024_url,sequence,computed_rotation'

def get( url, tries = 3 ):
	for k in range( tries ):
		try: return urllib.request.urlopen( url, timeout = 40 ).read()
		except Exception as e:
			if k == tries - 1: raise
			time.sleep( 2 + 3 * k )

def shots_for( t ):
	E, N = t[ 'x' ] + 542000, 6589000 - t[ 'z' ]
	lo0, la0 = TO_LL.transform( E - 90, N - 90 ); lo1, la1 = TO_LL.transform( E + 90, N + 90 )
	q = urllib.parse.urlencode( { 'access_token': TOKEN, 'fields': FIELDS, 'bbox': f'{lo0},{la0},{lo1},{la1}', 'limit': 400 } )
	data = json.loads( get( 'https://graph.mapillary.com/images?' + q ) ).get( 'data', [] )
	cands = []
	for i in data:
		if i.get( 'is_pano' ) or i.get( 'camera_type' ) not in ( 'perspective', None ) or not i.get( 'thumb_1024_url' ): continue
		g = i.get( 'computed_geometry' ); h = i.get( 'computed_compass_angle' ); cp = i.get( 'camera_parameters' ) or []
		if not g or h is None or not cp: continue
		e, n = TO_EN.transform( *g[ 'coordinates' ] )
		x, z = e - 542000, 6589000 - n
		dx, dz = t[ 'x' ] - x, t[ 'z' ] - z; d = math.hypot( dx, dz )
		if d < 8 or d > 90: continue
		W, H = i.get( 'width' ) or 4, i.get( 'height' ) or 3
		hfov = 2 * math.degrees( math.atan( W / max( W, H ) / 2 / cp[ 0 ] ) )
		brg = math.degrees( math.atan2( dx, -dz ) ) % 360 # clockwise from north (north = -z)
		off = ( brg - h + 540 ) % 360 - 180
		if abs( off ) > hfov * 0.35: continue
		# pitch of the view from the camera's rotation (axis-angle, world ENU -> camera x right, y down, z forward)
		pitch = 0.0; r = i.get( 'computed_rotation' )
		if r:
			a = math.sqrt( sum( v * v for v in r ) ) or 1e-9; k = [ v / a for v in r ]; c0, s0 = math.cos( a ), math.sin( a )
			# third row of R (camera z axis in world) = R^T e3: forward = c e3 + s ( k x e3 )... taken from R's row 3
			R2 = [ k[ 0 ] * k[ 2 ] * ( 1 - c0 ) - k[ 1 ] * s0, k[ 1 ] * k[ 2 ] * ( 1 - c0 ) + k[ 0 ] * s0, c0 + k[ 2 ] * k[ 2 ] * ( 1 - c0 ) ]
			pitch = math.degrees( math.asin( max( -1, min( 1, R2[ 2 ] ) ) ) )
			if abs( pitch ) > 25: pitch = 0.0
		cands.append( { 'img': i[ 'id' ], 'pitch': round( pitch, 2 ), 'seq': i.get( 'sequence' ), 'x': round( x, 2 ), 'z': round( z, 2 ), 'h': round( h, 2 ), 'f': cp[ 0 ],
			'w': W, 'hgt': H, 'at': i[ 'captured_at' ], 'd': round( d, 1 ), 'off': round( off, 1 ), 'url': i[ 'thumb_1024_url' ] } )
	cands.sort( key = lambda c: ( -c[ 'at' ], abs( c[ 'off' ] ) ) )
	pick, bins, seqs = [], {}, set()
	for c in cands:
		b = int( c[ 'h' ] // 45 )
		if bins.get( b, 0 ) >= 2 or c[ 'seq' ] in seqs and len( pick ) < PER - 1 and len( cands ) > PER: continue
		pick.append( c ); bins[ b ] = bins.get( b, 0 ) + 1; seqs.add( c[ 'seq' ] )
		if len( pick ) >= PER: break
	return pick

if __name__ == '__main__':
	T = json.load( open( C + '/targets.json' ) )
	a = int( sys.argv[ 1 ] ) if len( sys.argv ) > 1 else 0; n = int( sys.argv[ 2 ] ) if len( sys.argv ) > 2 else len( T )
	S = json.load( open( C + '/shots.json' ) ) if os.path.exists( C + '/shots.json' ) else {}
	for t in T[ a:a + n ]:
		k = str( t[ 'id' ] )
		if k in S: continue
		try: P = shots_for( t )
		except Exception as e: print( 'target', k, 'failed', e ); continue
		for c in P:
			p = f"{C}/img/{c['img']}.jpg"
			if not os.path.exists( p ): open( p, 'wb' ).write( get( c.pop( 'url' ) ) )
			else: c.pop( 'url' )
		S[ k ] = P
		json.dump( S, open( C + '/shots.json', 'w' ) )
		print( 'target', k, t[ 'kind' ], len( P ), 'photos', flush = True )
