# Hand corrections to the fuel station roofs, from the review of all stations over the orthophoto (5 Dec 2026; each roof's
# outline and planned islands drawn over the 10 cm photo). fuel.py runs apply() on its list before writing it;
# `python3 scripts/ground/fuel_fix.py` applies them to the published src/fuel-data.json without the OSM download.
#   OPEN: [ x, z, radius ] of roofs that are not there: the map draws the fuel area, the photo shows pumps under the sky.
#   OUTLINE: [ x, z, radius, [ [ x, z ], ... ], lane ]: the roof where the map's outline takes in the shop as well, and which
#   way it is driven (the planner judged the wrong outline).
import json, math, os
from shapely.geometry import Polygon

OPEN = [ [ 1101.8, -342.1, 20 ] ] # Olerex by the tram loop: two pump islands in the open
OUTLINE = [
	# Circle K (5538, 758): the map's roof ran on over the shop (the dark roof with the air units); the roof is the pale L
	[ 5538.75, 758.51, 20, [ [ 5525.91, 774.69 ], [ 5535.28, 771.24 ], [ 5534.28, 768.54 ], [ 5540.68, 766.19 ], [ 5537.6, 757.71 ], [ 5531.39, 760.01 ], [ 5528.07, 751.0 ], [ 5518.47, 754.54 ] ], 0 ], # driven along the roof, past the shop on its east side
]

def rect( o ):
	mr = list( Polygon( o ).minimum_rotated_rectangle.exterior.coords )[ :4 ]
	e1 = ( mr[ 1 ][ 0 ] - mr[ 0 ][ 0 ], mr[ 1 ][ 1 ] - mr[ 0 ][ 1 ] ); e2 = ( mr[ 2 ][ 0 ] - mr[ 1 ][ 0 ], mr[ 2 ][ 1 ] - mr[ 1 ][ 1 ] )
	if math.hypot( *e1 ) < math.hypot( *e2 ): e1, e2 = e2, e1
	L, W = math.hypot( *e1 ), math.hypot( *e2 )
	return [ round( sum( p[ 0 ] for p in mr ) / 4, 2 ), round( sum( p[ 1 ] for p in mr ) / 4, 2 ) ], [ round( e1[ 0 ] / L, 4 ), round( e1[ 1 ] / L, 4 ) ], round( L, 2 ), round( W, 2 )

def apply( items ):
	for it in items:
		for x, z, r in OPEN:
			if math.hypot( it[ 'c' ][ 0 ] - x, it[ 'c' ][ 1 ] - z ) < r: it[ 'open' ] = 1
		for x, z, r, o, lane in OUTLINE:
			if math.hypot( ( it.get( 'kc' ) or it[ 'c' ] )[ 0 ] - x, ( it.get( 'kc' ) or it[ 'c' ] )[ 1 ] - z ) < r:
				it[ 'o' ] = o; it[ 'c' ], it[ 'u' ], it[ 'l' ], it[ 'w' ] = rect( o )
				it[ 'lane' ] = lane
				it[ 'kc' ] = [ x, z ] # the station's key (src/fuel-stations.js) stays where the old middle was: players have collected it
	return items

if __name__ == '__main__':
	f = os.path.join( os.path.dirname( __file__ ), '..', '..', 'src', 'fuel-data.json' )
	d = apply( json.load( open( f ) ) ); json.dump( d, open( f, 'w' ), separators = ( ',', ':' ) )
	print( 'open', sum( 1 for i in d if i.get( 'open' ) ), 'roofs', len( d ) )
