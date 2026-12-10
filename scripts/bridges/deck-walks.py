#!/usr/bin/env python3
# Footways and cycleways that OSM maps on a road bridge beside the carriageway (10 Dec 2026, Martin: the Pärnu mnt viaduct was
# wrong all along; its slab was drawn as an asphalt shoulder where the real deck carries a footway and a cycle path on both
# sides). roads.js draws a deck's spare slab as a footway on a kerb only when it is under 3.4 m wide (wider bands were misread
# twin bridges); a band OSM maps a footway bridge in is a footway whatever its width.
# Writes src/deckwalks-data.json: polylines in game metres (0.1 m), only footway / cycleway / path bridges of 20 m or more whose
# length lies at least 80 % within 12 m of a road deck of the published map.
#   python3 scripts/bridges/deck-walks.py <osm.pkl from scripts/parking/osm.py>
import json, os, sys, glob
import numpy as np, pickle
from shapely.geometry import LineString
from shapely import STRtree
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
d = pickle.load( open( sys.argv[ 1 ], 'rb' ) ); xy = d[ 'xy' ]
decks = []
for f in glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ):
	for line in open( f ):
		c = json.loads( line.split( '\t', 1 )[ 1 ] )
		for w in c.get( 'w', [] ):
			if w[ 4 ] == 1 and w[ 0 ] <= 3: decks.append( LineString( np.array( w[ 7 ] ).reshape( -1, 2 ) ) )
T = STRtree( decks ); out = []
for wid, nodes, t in d[ 'ways' ]:
	if t.get( 'bridge' ) in ( None, 'no' ) or t.get( 'highway' ) not in ( 'footway', 'cycleway', 'path', 'pedestrian' ): continue
	try: g = LineString( [ xy[ k ] for k in nodes ] )
	except Exception: continue
	if g.length < 20: continue
	near = T.query( g, predicate = 'dwithin', distance = 12 )
	if not len( near ): continue
	ok = sum( 1 for s in np.linspace( 0, g.length, 20 ) if min( decks[ i ].distance( g.interpolate( s ) ) for i in near ) < 12 )
	if ok >= 16: out.append( [ round( v, 1 ) for p in g.coords for v in p ] )
json.dump( out, open( os.path.join( ROOT, 'src/deckwalks-data.json' ), 'w' ), separators = ( ',', ':' ) )
print( len( out ), 'footway bridges beside road decks' )
