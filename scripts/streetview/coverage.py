#!/usr/bin/env python3
# Mapillary coverage over the play area (map sweep stage 3, 10 Dec 2026): per 0.01 x 0.005 deg cell (about 560 x 555 m) the
# number of images (up to 2000), how many are from 2022 or later, and the map features (signs, poles, benches ...).
# Token in ~/.secrets/mapillary (never in the repo). Writes .cache/streetview/coverage.json.
import json, os, sys, time, urllib.request, concurrent.futures as cf
ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
TOK = open( os.path.expanduser( '~/.secrets/mapillary' ) ).read().strip()
OUT = os.path.join( ROOT, '.cache/streetview' ); os.makedirs( OUT, exist_ok = True )
def get( url ):
	for k in range( 4 ):
		try:
			r = urllib.request.Request( url, headers = { 'Authorization': 'OAuth ' + TOK } )
			return json.load( urllib.request.urlopen( r, timeout = 60 ) )
		except Exception as e:
			time.sleep( 2 + 3 * k )
	return { 'data': [], 'err': 1 }
def cell( a ):
	lon, lat = a; bb = f'{lon:.3f},{lat:.3f},{lon + 0.01:.3f},{lat + 0.005:.3f}'
	im = get( f'https://graph.mapillary.com/images?bbox={bb}&limit=2000&fields=captured_at' )
	ft = get( f'https://graph.mapillary.com/map_features?bbox={bb}&limit=2000&fields=object_value' )
	ys = [ time.gmtime( d[ 'captured_at' ] / 1000 ).tm_year for d in im.get( 'data', [] ) if d.get( 'captured_at' ) ]
	return [ round( lon, 3 ), round( lat, 3 ), len( ys ), sum( y >= 2022 for y in ys ), len( ft.get( 'data', [] ) ), int( 'err' in im ) ]
cells = [ ( 24.55 + i * 0.01, 59.33 + j * 0.005 ) for i in range( 60 ) for j in range( 40 ) ]
res = []
with cf.ThreadPoolExecutor( 6 ) as ex:
	for k, r in enumerate( ex.map( cell, cells ) ):
		res.append( r )
		if k % 200 == 0: print( k, r, flush = True )
json.dump( res, open( os.path.join( OUT, 'coverage.json' ), 'w' ) )
n = [ r for r in res if r[ 2 ] ]
print( 'cells', len( res ), 'with images', len( n ), 'images', sum( r[ 2 ] for r in res ), 'since 2022', sum( r[ 3 ] for r in res ), 'features', sum( r[ 4 ] for r in res ), 'errors', sum( r[ 5 ] for r in res ) )
