#!/usr/bin/env python3
# Map sweep, stage 2: what the eye sees on the street, read from the published data (no browser, a few minutes).
#   road paint (public/paint): zigzags and wobbles, kinks, side steps where a line crosses a chunk edge, lines off the
#   carriageway or on a pavement, two lines on top of each other;
#   raised pavements (chunk `sw` / `swa`): pavement laid over a carriageway.
# Writes .cache/sweep/surface.json (clusters, worst first) and .cache/sweep/surface.html (with map links).
#   python3 scripts/sweep/surface-check.py [x0,z0,x1,z1]     (a box in game metres: only that part)
import json, glob, os, sys, math, collections
import numpy as np
from shapely.geometry import Polygon, LineString, Point
from shapely import STRtree, buffer, points as mkpoints
from scipy.spatial import cKDTree

ROOT = os.path.join( os.path.dirname( __file__ ), '..', '..' )
OUT = os.path.join( ROOT, '.cache', 'sweep' )
os.makedirs( OUT, exist_ok = True )
BOX = [ float( v ) for v in sys.argv[ 1 ].split( ',' ) ] if len( sys.argv ) > 1 else None
inbox = lambda x, z: BOX is None or ( BOX[ 0 ] <= x <= BOX[ 2 ] and BOX[ 1 ] <= z <= BOX[ 3 ] )

# ---------- the map's chunks: carriageways and pavements ----------
roads, walks, kind_of = [], [], []
for f in sorted( glob.glob( os.path.join( ROOT, 'public/city/pk_o_*.txt' ) ) ):
	for line in open( f ):
		key, js = line.split( '\t', 1 )
		cx, cy = map( int, key.split( '_' ) )
		x0 = 40500 + cx * 250 - 542000; z1 = 6589000 - ( 5993000 + cy * 250 )
		if BOX and ( x0 > BOX[ 2 ] + 50 or x0 + 250 < BOX[ 0 ] - 50 or z1 < BOX[ 1 ] - 50 or z1 - 250 > BOX[ 3 ] + 50 ): continue
		d = json.loads( js )
		for w in d.get( 'w', [] ):
			if w[ 0 ] > 3: continue
			fl = w[ 7 ]
			if len( fl ) < 4: continue
			ls = LineString( [ ( fl[ k ], fl[ k + 1 ] ) for k in range( 0, len( fl ), 2 ) ] )
			roads.append( buffer( ls, w[ 1 ] / 2, cap_style = 'flat' ) ); kind_of.append( w[ 0 ] )
		for a in d.get( 'a', [] ):
			if a[ 0 ] != 4 or len( a[ 1 ] ) < 6: continue
			p = Polygon( [ ( a[ 1 ][ k ], a[ 1 ][ k + 1 ] ) for k in range( 0, len( a[ 1 ] ), 2 ) ] )
			if p.is_valid and p.area > 0.5: roads.append( p ); kind_of.append( 9 )
		for h in d.get( 'jp', [] ):
			p = Polygon( [ ( h[ k ], h[ k + 1 ] ) for k in range( 1, len( h ) - 1, 2 ) ] )
			if p.is_valid and p.area > 0.5: roads.append( p ); kind_of.append( 9 )
		for nm in ( 'sw', 'swa' ):
			S = d.get( nm )
			if not S: continue
			V, I = S[ 'v' ], S[ 'i' ]
			for t in range( 0, len( I ) - 2, 3 ):
				a, b, c = I[ t ], I[ t + 1 ], I[ t + 2 ]
				p = Polygon( [ ( V[ 2 * a ], V[ 2 * a + 1 ] ), ( V[ 2 * b ], V[ 2 * b + 1 ] ), ( V[ 2 * c ], V[ 2 * c + 1 ] ) ] )
				if p.area > 0.05: walks.append( p )
print( 'carriageway pieces', len( roads ), 'pavement triangles', len( walks ) )
RT = STRtree( roads ); WT = STRtree( walks ) if walks else None
RK = np.array( kind_of )

# ---------- road paint ----------
lines = [] # ( id, chunk key, width code, period, flags, pts N x 2 metres )
for f in sorted( glob.glob( os.path.join( ROOT, 'public/paint/q_*.json' ) ) ):
	P = json.load( open( f ) )
	for key, ch in P.items():
		for L in ch.get( 'l', [] ):
			xy = np.array( L[ 5: ], dtype = float ).reshape( -1, 2 ) / 100
			if len( xy ) < 2 or not inbox( *xy[ 0 ] ): continue
			lines.append( ( len( lines ), key, L[ 0 ], L[ 2 ], L[ 4 ], xy ) )
print( 'paint lines', len( lines ) )

def resample( xy, step = 1.0 ):
	seg = np.hypot( *np.diff( xy, axis = 0 ).T ); s = np.concatenate( [ [ 0 ], np.cumsum( seg ) ] )
	if s[ -1 ] < step: return xy, s
	u = np.arange( 0, s[ -1 ] + 1e-6, step )
	return np.stack( [ np.interp( u, s, xy[ :, 0 ] ), np.interp( u, s, xy[ :, 1 ] ) ], 1 ), u

finds = [] # ( type, x, z, value )
allP, allL, allH = [], [], []
for lid, key, wc, per, fl, xy in lines:
	R, s = resample( xy )
	n = len( R )
	if n >= 3:
		H = np.arctan2( np.gradient( R[ :, 1 ] ), np.gradient( R[ :, 0 ] ) )
		allP.append( R ); allL.append( np.full( n, lid ) ); allH.append( H )
	# wobble: offset of every point from the chord 8 m either side; a curve keeps one sign, a zigzag flips
	K = 8
	if n > 2 * K + 2:
		a, b, m = R[ :-2 * K ], R[ 2 * K: ], R[ K:-K ]
		ch = b - a; l = np.hypot( *ch.T ) + 1e-9
		off = ( ( m[ :, 0 ] - a[ :, 0 ] ) * ch[ :, 1 ] - ( m[ :, 1 ] - a[ :, 1 ] ) * ch[ :, 0 ] ) / l
		big = np.abs( off ) > 0.10
		sgn = np.sign( off ) * big
		idx = np.nonzero( sgn )[ 0 ]
		flips = [ idx[ q ] for q in range( 1, len( idx ) ) if sgn[ idx[ q ] ] != sgn[ idx[ q - 1 ] ] and idx[ q ] - idx[ q - 1 ] < 2 * K + 4 ]
		for q in flips: finds.append( ( 'zigzag', *m[ q ], float( abs( off[ q ] ) ) ) )
	# kink: the heading turns more than 12 degrees within 2 m
	if n >= 5:
		d = np.diff( R, axis = 0 ); h = np.arctan2( d[ :, 1 ], d[ :, 0 ] )
		t = np.abs( ( np.diff( h[ ::1 ] ) + np.pi ) % ( 2 * np.pi ) - np.pi )
		for q in np.nonzero( t > math.radians( 12 ) )[ 0 ]: finds.append( ( 'kink', *R[ q + 1 ], float( math.degrees( t[ q ] ) ) ) )
	# off the carriageway / on a pavement (0.4 m allowed: the line's own width and the kerb)
	pts = mkpoints( R )
	hit = RT.query( buffer( pts, 0.4 ), predicate = 'intersects' )
	on = np.zeros( n, bool ); on[ hit[ 0 ] ] = True
	for q in np.nonzero( ~on )[ 0 ]:
		w = WT is not None and len( WT.query( pts[ q ], predicate = 'within' ) ) > 0
		finds.append( ( 'paint-on-walk' if w else 'paint-off-road', *R[ q ], 1.0 ) )

# side steps where a line runs on into the next chunk
ends = []
for lid, key, wc, per, fl, xy in lines:
	for e, nb in ( ( 0, 1 ), ( -1, -2 ) ):
		x, z = xy[ e ]
		if abs( x / 250 - round( x / 250 ) ) < 2e-4 or abs( z / 250 - round( z / 250 ) ) < 2e-4:
			v = xy[ e ] - xy[ nb ]; v = v / ( np.hypot( *v ) + 1e-9 )
			ends.append( ( x, z, v[ 0 ], v[ 1 ], lid, e ) )
if ends:
	E = np.array( [ ( a, b ) for a, b, *_ in ends ] ); T = cKDTree( E )
	for i, ( x, z, vx, vz, lid, e ) in enumerate( ends ):
		best = None
		for j in T.query_ball_point( ( x, z ), 1.0 ):
			if ends[ j ][ 4 ] == lid: continue
			ux, uz = ends[ j ][ 2 ], ends[ j ][ 3 ]
			if vx * ux + vz * uz > -0.9: continue # it must leave the edge the other way
			d = math.hypot( ends[ j ][ 0 ] - x, ends[ j ][ 1 ] - z )
			if best is None or d < best[ 0 ]: best = ( d, math.degrees( math.acos( max( -1, min( 1, - ( vx * ux + vz * uz ) ) ) ) ), j )
		if best and best[ 2 ] > i and ( best[ 0 ] > 0.12 or best[ 1 ] > 4 ): finds.append( ( 'paint-step', x, z, best[ 0 ] ) )

# two lines on top of each other: points of another line within 0.6 m running the same way
if allP:
	P = np.concatenate( allP ); Lb = np.concatenate( allL ); Hh = np.concatenate( allH ); T = cKDTree( P )
	dbl = { lid for lid, key, wc, per, fl, xy in lines if fl & 1 }
	seen = set()
	for i, j in T.query_pairs( 0.6 ):
		if Lb[ i ] == Lb[ j ] or Lb[ i ] in dbl or Lb[ j ] in dbl: continue
		dh = abs( ( Hh[ i ] - Hh[ j ] + np.pi / 2 ) % np.pi - np.pi / 2 )
		if dh > math.radians( 8 ): continue
		c = ( round( P[ i, 0 ] / 3 ), round( P[ i, 1 ] / 3 ) )
		if c in seen: continue
		seen.add( c ); finds.append( ( 'paint-double', *P[ i ], 1.0 ) )

# ---------- raised pavement over a carriageway ----------
if walks:
	core = [ buffer( r, -0.6 ) for r in roads ]
	CT = STRtree( core )
	wi, ri = CT.query( walks, predicate = 'intersects' )
	acc = collections.defaultdict( float )
	for a, b in zip( wi, ri ):
		if RK[ b ] == 9: continue # base map's own carriageway areas and junction hulls are already cut out of the pavements
		g = walks[ a ].intersection( core[ b ] )
		if g.area > 0.2: acc[ a ] += g.area
	for a, ar in acc.items():
		c = walks[ a ].centroid
		finds.append( ( 'walk-on-road', c.x, c.y, ar ) )

print( 'raw finds', collections.Counter( f[ 0 ] for f in finds ) )

# ---------- clusters ----------
W = { 'zigzag': 3, 'kink': 2, 'paint-step': 2.5, 'paint-off-road': 1.5, 'paint-on-walk': 2, 'paint-double': 2, 'walk-on-road': 3 }
LABEL = { 'zigzag': 'joon sakib (siksak)', 'kink': 'joonel järsk murdekoht', 'paint-step': 'joon hüppab tükkide piiril kõrvale',
	'paint-off-road': 'joon väljaspool sõiduteed', 'paint-on-walk': 'joon kõnniteel', 'paint-double': 'kaks joont üksteise peal',
	'walk-on-road': 'kõnnitee sõidutee peal' }
groups = collections.defaultdict( list )
for t, x, z, v in finds: groups[ ( t, int( x // 25 ), int( z // 25 ) ) ].append( ( x, z, v ) )
# join neighbouring cells of one type
cl, done = [], set()
for k in groups:
	if k in done: continue
	stack, mem = [ k ], []
	done.add( k )
	while stack:
		c = stack.pop(); mem += groups[ c ]
		for dx in ( -1, 0, 1 ):
			for dz in ( -1, 0, 1 ):
				n = ( c[ 0 ], c[ 1 ] + dx, c[ 2 ] + dz )
				if n in groups and n not in done: done.add( n ); stack.append( n )
	A = np.array( mem )
	span = float( np.hypot( *( A[ :, :2 ].max( 0 ) - A[ :, :2 ].min( 0 ) ) ) )
	worst = float( A[ :, 2 ].max() )
	score = W[ k[ 0 ] ] * min( 10, 1 + len( mem ) / 4 )
	cl.append( { 'type': k[ 0 ], 'label': LABEL[ k[ 0 ] ], 'x': round( float( A[ :, 0 ].mean() ), 1 ), 'z': round( float( A[ :, 1 ].mean() ), 1 ),
		'n': len( mem ), 'span': round( span ), 'worst': round( worst, 2 ), 'score': round( score, 2 ) } )
cl.sort( key = lambda c: - c[ 'score' ] )
try:
	from pyproj import Transformer
	tr = Transformer.from_crs( 3301, 4326, always_xy = True )
	for c in cl:
		lon, lat = tr.transform( c[ 'x' ] + 542000, 6589000 - c[ 'z' ] ); c[ 'lat' ] = round( lat, 6 ); c[ 'lon' ] = round( lon, 6 )
except Exception as e: print( 'no lat / lon', e )
summ = { 'lines': len( lines ), 'lineKm': round( sum( float( np.hypot( *np.diff( l[ 5 ], axis = 0 ).T ).sum() ) for l in lines ) / 1000, 1 ),
	'clusters': len( cl ), 'types': { t: { 'label': LABEL[ t ], 'clusters': sum( 1 for c in cl if c[ 'type' ] == t ), 'raw': sum( 1 for f in finds if f[ 0 ] == t ) } for t in W } }
json.dump( { 'summary': summ, 'issues': cl }, open( os.path.join( OUT, 'surface.json' ), 'w' ) )
rows = ''.join( f"<tr><td>{i+1}</td><td>{c['label']}</td><td>{c['score']}</td><td>{c['n']}</td><td>{c['span']} m</td><td>{c['x']}, {c['z']}</td>"
	f"<td><a href='https://www.google.com/maps/@{c.get('lat')},{c.get('lon')},60m/data=!3m1!1e3'>kaart</a></td></tr>" for i, c in enumerate( cl[ :400 ] ) )
open( os.path.join( OUT, 'surface.html' ), 'w' ).write( f"<meta charset=utf-8><h1>Joonte ja kõnniteede robot</h1><pre>{json.dumps( summ, indent = 1, ensure_ascii = False )}</pre>"
	f"<table border=1 cellpadding=3><tr><th>#</th><th>viga</th><th>skoor</th><th>leide</th><th>ulatus</th><th>x, z</th><th></th></tr>{rows}</table>" )
print( json.dumps( summ, ensure_ascii = False, indent = 1 ) )
