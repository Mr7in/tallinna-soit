# The stalls of the game's one-of-a-kind cars (src/citycars.js): for each car the stall nearest to a hand-picked place,
# taken from the parking plan (public/park). Writes src/citycars-data.json: [ [ car id, x, z ], ... ] (stall centre, game metres).
#   python3 scripts/parking/heroes.py
import json, glob, math, os
from pyproj import Transformer
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
PLACES = [ # car, place, lat, lon
	( 'f40', 'Noblessner', 59.4528, 24.7285 ), ( 'r34', 'Kristiine keskus', 59.4272, 24.7232 ), ( 'celica', 'Pirita rand', 59.4672, 24.8290 ),
	( 'gryaris', 'Lauluväljak', 59.4452, 24.8085 ), ( 'fiesta', 'Unibet Arena', 59.4262, 24.6478 ), ( 'quattro', 'Telliskivi', 59.4402, 24.7288 ),
	( 'delta', 'Kadriorg, Kumu', 59.4362, 24.7972 ), ( 'pikes', 'Tabasalu kardirada', 59.4215, 24.5440 ), ( 'evo190', 'Tehnopol', 59.3958, 24.6628 ) ]
stalls = []
for f in glob.glob( 'public/park/k_*.json' ):
	for key, rows in json.load( open( f ) ).items():
		for R in rows:
			if R[ 7 ] & 2 or R[ 6 ] < 4: continue # not at a kerb, not in a tiny row
			for k in range( 1, R[ 6 ] - 1 ):
				x = R[ 0 ] / 100 + R[ 2 ] / 100 * ( k + 0.5 ) + R[ 4 ] / 100 / 2; z = R[ 1 ] / 100 + R[ 3 ] / 100 * ( k + 0.5 ) + R[ 5 ] / 100 / 2
				if min( abs( x % 1 - 0.5 ), abs( z % 1 - 0.5 ) ) < 0.05: continue # the game finds the stall by its rounded centre
				stalls.append( ( x, z ) )
out = []
for car, name, lat, lon in PLACES:
	E, N = tr.transform( lon, lat ); px, pz = E - 542000, 6589000 - N
	d, x, z = min( ( math.hypot( x - px, z - pz ), x, z ) for x, z in stalls )
	print( car, name, round( d ), 'm', round( x ), round( z ) )
	out.append( [ car, round( x, 2 ), round( z, 2 ) ] )
json.dump( out, open( 'src/citycars-data.json', 'w' ), separators = ( ',', ':' ) )
