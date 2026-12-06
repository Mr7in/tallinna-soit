# top-down plan of OSM around a box, world metres, grid every 50 m; optional polygon overlay
# OSM_PKL=all.pkl python3 plot.py x0 z0 x1 z1 out.png [poly json]
import pickle, sys, json
from PIL import Image, ImageDraw, ImageFont
import os; d = pickle.load( open( os.environ.get( 'OSM_PKL', 'all.pkl' ), 'rb' ) )
x0, z0, x1, z1 = map( float, sys.argv[ 1:5 ] )
S = 1400 / max( x1 - x0, z1 - z0 )
W, H = int( ( x1 - x0 ) * S ), int( ( z1 - z0 ) * S )
im = Image.new( 'RGB', ( W, H ), ( 245, 245, 240 ) ); g = ImageDraw.Draw( im )
P = lambda p: ( ( p[ 0 ] - x0 ) * S, ( p[ 1 ] - z0 ) * S )
def inb( p ): return any( x0 - 50 < a < x1 + 50 and z0 - 50 < b < z1 + 50 for a, b in p )
HW = { 'motorway': 9, 'trunk': 8, 'primary': 7, 'secondary': 6, 'tertiary': 5, 'unclassified': 4, 'residential': 4, 'service': 2.5,
	'motorway_link': 5, 'trunk_link': 5, 'primary_link': 5, 'secondary_link': 4, 'tertiary_link': 4 }
lay = []
for w, ( p, t ) in d[ 'ways' ].items():
	if len( p ) < 2 or not inb( p ): continue
	if t.get( 'amenity' ) == 'parking' or t.get( 'parking' ): lay.append( ( 1, 'poly', p, ( 200, 200, 215 ), ( 120, 120, 160 ) ) )
	elif t.get( 'landuse' ) in ( 'industrial', 'retail', 'commercial', 'port', 'railway' ) or t.get( 'man_made' ) == 'pier' : lay.append( ( 0, 'poly', p, ( 235, 225, 235 ), ( 200, 160, 200 ) ) )
	elif t.get( 'natural' ) == 'water' or t.get( 'waterway' ) == 'dock': lay.append( ( 0, 'poly', p, ( 170, 200, 235 ), None ) )
	elif t.get( 'building' ): lay.append( ( 2, 'poly', p, ( 150, 140, 130 ), ( 90, 80, 70 ) ) )
	elif t.get( 'area:highway' ) or t.get( 'highway' ) in ( 'pedestrian', ) and t.get( 'area' ) == 'yes': lay.append( ( 1, 'poly', p, ( 215, 215, 215 ), None ) )
	elif t.get( 'highway' ) in HW: lay.append( ( 3, 'line', p, ( 60, 60, 60 ) if t.get( 'bridge' ) != 'yes' else ( 200, 60, 60 ), HW[ t[ 'highway' ] ] * S * 1.0 + 1, t ) )
	elif t.get( 'highway' ) in ( 'footway', 'cycleway', 'path' ): lay.append( ( 3, 'line', p, ( 120, 170, 120 ), 1, t ) )
	elif t.get( 'railway' ) in ( 'rail', 'tram' ): lay.append( ( 3, 'line', p, ( 90, 60, 160 ), 1.5, t ) )
	elif t.get( 'barrier' ) in ( 'fence', 'wall' ): lay.append( ( 3, 'line', p, ( 230, 120, 0 ), 1.2, t ) )
lay.sort( key = lambda a: a[ 0 ] )
for L in lay:
	if L[ 1 ] == 'poly': g.polygon( [ P( q ) for q in L[ 2 ] ], fill = L[ 3 ], outline = L[ 4 ] )
	else: g.line( [ P( q ) for q in L[ 2 ] ], fill = L[ 3 ], width = max( 1, int( L[ 4 ] ) ) )
step = 50 if x1 - x0 < 900 else 100 if x1 - x0 < 2000 else 250
f = ImageFont.load_default()
for x in range( int( x0 // step * step ), int( x1 ) + 1, step ):
	g.line( [ P( ( x, z0 ) ), P( ( x, z1 ) ) ], fill = ( 255, 0, 0 ) if x % ( step * 2 ) == 0 else ( 255, 170, 170 ), width = 1 ); g.text( ( P( ( x, z0 ) )[ 0 ] + 2, 2 ), str( x ), fill = ( 200, 0, 0 ), font = f )
for z in range( int( z0 // step * step ), int( z1 ) + 1, step ):
	g.line( [ P( ( x0, z ) ), P( ( x1, z ) ) ], fill = ( 0, 0, 255 ) if z % ( step * 2 ) == 0 else ( 170, 170, 255 ), width = 1 ); g.text( ( 2, P( ( x0, z ) )[ 1 ] + 2 ), str( z ), fill = ( 0, 0, 200 ), font = f )
for w, ( p, t ) in d[ 'ways' ].items():
	if t.get( 'name' ) and t.get( 'highway' ) in HW and inb( p ) and len( p ) > 1:
		m = p[ len( p ) // 2 ]
		if x0 < m[ 0 ] < x1 and z0 < m[ 1 ] < z1: g.text( P( m ), t[ 'name' ][ :22 ], fill = ( 0, 110, 0 ), font = f )
if len( sys.argv ) > 6:
	for poly in json.load( open( sys.argv[ 6 ] ) ):
		pp = [ P( q ) for q in poly ]; g.line( pp + [ pp[ 0 ] ], fill = ( 255, 120, 0 ), width = 4 )
im.save( sys.argv[ 5 ] )
