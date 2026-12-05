# Street furniture the right way round (Martin, 5.12.2026: benches and stops stood any way at all).
# prepare-extra wrote every bench with yaw 0 (facing south wherever it stood) and turned a stop towards the nearest OSM way,
# service roads and driveways included, 1.4 m behind the mapped point whatever the real carriageway was.
# This step runs on the finished chunks (loose o_X_Y.json or the packs pk_o_*.txt in public/city), after prepare-extra and
# before pack-city, or on a published map:
#   python3 scripts/street/orient-props.py Tallinn.osm.gz [public/city]     (once a map: it marks manifest.json)
# Benches (5): OSM `direction` where mapped; else parallel to the nearest footway, path or kerb and facing it; else with the
#   back to the nearest wall. A bench inside a shelter's footprint is dropped (the shelter has its own).
# Shelters (3): parallel to the carriageway the buses use (the published pieces, never a service road; tram tracks for a
#   tram platform), open side to it, 2 to 4.5 m behind the kerb, never in a house or on another carriageway; a stop with
#   no room for a shelter becomes the sign on a pole.
# Stop signs (30): at the kerb, the plate across the pavement, facing the traffic that arrives.
# Yaw: the model's +Z (the open / front side) points along ( sin yaw, cos yaw ) in ( x east, z south ).
import gzip, re, sys, os, glob, json, math, collections
import numpy as np
from pyproj import Transformer
from shapely.geometry import Polygon, Point, box
from shapely.strtree import STRtree
from shapely import affinity

OSM = sys.argv[ 1 ]; CITY = sys.argv[ 2 ] if len( sys.argv ) > 2 else 'public/city'
DRY = bool( os.environ.get( 'DRY' ) )
man = json.load( open( CITY + '/manifest.json' ) )
if man.get( 'propsOriented' ) and not os.environ.get( 'FORCE' ): raise SystemExit( 'this map has been through orient-props already (a second run would move the shelters again); run it on a fresh prepare-extra result' )
GE, GN, CH = man[ 'gridE' ], man[ 'gridN' ], man[ 'chunk' ]
OE, ON = 542000, 6589000
ckey = lambda x, z: ( math.floor( ( x + OE - GE ) / CH ), math.floor( ( ON - z - GN ) / CH ) )

# ---------- OpenStreetMap: benches, stops, walkways, tram tracks, buildings ----------
tr = Transformer.from_crs( 4326, 3301, always_xy = True )
A = re.compile( r' (\w+)="([^"]*)"' )
nodes = {}; npts = []; ways = []
kind = 0; tags = None; cur = None; nid = 0
WALK = { 'footway', 'path', 'pedestrian', 'cycleway', 'steps', 'living_street', 'track', 'bridleway', 'corridor' }
for line in gzip.open( OSM, 'rt', encoding = 'utf-8' ):
	s = line.strip()
	if s.startswith( '<node' ):
		a = dict( A.findall( s ) ); nid = int( a[ 'id' ] ); nodes[ nid ] = ( float( a[ 'lon' ] ), float( a[ 'lat' ] ) )
		kind = 0 if s.endswith( '/>' ) else 1; tags = {}
	elif s.startswith( '<way' ): kind = 2; cur = []; tags = {}
	elif s.startswith( '<relation' ): kind = 3
	elif s.startswith( '<nd' ) and kind == 2: cur.append( int( s.split( '"' )[ 1 ] ) )
	elif s.startswith( '<tag' ) and kind in ( 1, 2 ):
		m = re.search( 'k="([^"]*)" v="([^"]*)"', s )
		if m: tags[ m.group( 1 ) ] = m.group( 2 )
	elif s == '</node>':
		if tags.get( 'amenity' ) == 'bench' or tags.get( 'highway' ) == 'bus_stop' or tags.get( 'public_transport' ) == 'platform' or tags.get( 'railway' ) == 'tram_stop': npts.append( ( nid, tags ) )
		kind = 0
	elif s == '</way>':
		t = tags
		if t.get( 'highway' ) in WALK or t.get( 'railway' ) == 'tram' or t.get( 'building' ) or t.get( 'amenity' ) == 'shelter' or t.get( 'public_transport' ) == 'platform' or t.get( 'railway' ) == 'platform': ways.append( ( cur, t ) )
		kind = 0
used = set( n for n, _ in npts )
for refs, _ in ways: used.update( refs )
ids = [ n for n in used if n in nodes ]
E, N = tr.transform( [ nodes[ n ][ 0 ] for n in ids ], [ nodes[ n ][ 1 ] for n in ids ] )
xy = { n: ( e - OE, ON - nn ) for n, e, nn in zip( ids, E, N ) }
del nodes

CELL = 16
class Grid:
	def __init__( s ): s.g = collections.defaultdict( list )
	def add( s, x0, z0, x1, z1, v ):
		for i in range( math.floor( min( x0, x1 ) / CELL ), math.floor( max( x0, x1 ) / CELL ) + 1 ):
			for j in range( math.floor( min( z0, z1 ) / CELL ), math.floor( max( z0, z1 ) / CELL ) + 1 ): s.g[ ( i, j ) ].append( v )
	def near( s, x, z, r ):
		seen = set()
		for i in range( math.floor( ( x - r ) / CELL ), math.floor( ( x + r ) / CELL ) + 1 ):
			for j in range( math.floor( ( z - r ) / CELL ), math.floor( ( z + r ) / CELL ) + 1 ):
				for v in s.g.get( ( i, j ), () ):
					if id( v ) not in seen: seen.add( id( v ) ); yield v

def seg_near( x, z, ax, az, bx, bz ):
	dx, dz = bx - ax, bz - az; l2 = dx * dx + dz * dz or 1
	t = max( 0, min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) )
	px, pz = ax + dx * t, az + dz * t
	l = math.sqrt( l2 )
	return math.hypot( x - px, z - pz ), px, pz, dx / l, dz / l, t

walk = Grid(); tram = Grid(); polys = []; areas = []; roofs = []; roofSure = []
for refs, t in ways:
	P = [ xy[ r ] for r in refs if r in xy ]
	if len( P ) < 2: continue
	closed = len( refs ) > 3 and refs[ 0 ] == refs[ -1 ]
	if ( t.get( 'building' ) or t.get( 'amenity' ) == 'shelter' ) and closed:
		try:
			g = Polygon( P )
			# a mapped stop shelter (or any small roof) is not a house in the way: it says where the shelter stands
			if g.is_valid and ( t.get( 'amenity' ) == 'shelter' or t.get( 'building' ) == 'roof' ) and g.area < 45:
				if 3 < g.area and t.get( 'shelter_type', 'public_transport' ) == 'public_transport': roofs.append( g ); roofSure.append( t.get( 'shelter_type' ) == 'public_transport' )
			elif g.is_valid and g.area > 4 and t.get( 'building' ): polys.append( g )
		except Exception: pass
		continue
	if t.get( 'railway' ) == 'tram':
		if t.get( 'tunnel', 'no' ) != 'no': continue
		for a, b in zip( P, P[ 1: ] ): tram.add( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], 1.3 ) )
		continue
	if t.get( 'highway' ) in WALK:
		if t.get( 'tunnel', 'no' ) != 'no' or t.get( 'indoor' ) == 'yes' or t.get( 'highway' ) == 'corridor': continue
		if closed and ( t.get( 'area' ) == 'yes' or t.get( 'highway' ) == 'pedestrian' and t.get( 'area' ) != 'no' ):
			try:
				g = Polygon( P )
				if g.is_valid and g.area > 20: areas.append( g )
			except Exception: pass
			continue
		for a, b in zip( P, P[ 1: ] ): walk.add( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], ( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], 0 ) )
btree = STRtree( polys ); rtree = STRtree( roofs ) if roofs else None
benchN = Grid()
for n, t in npts:
	if t.get( 'amenity' ) == 'bench' and n in xy: benchN.add( *xy[ n ], *xy[ n ], ( xy[ n ], t ) )
tramStop = Grid()
for n, t in npts:
	if n in xy and ( t.get( 'railway' ) == 'tram_stop' or t.get( 'tram' ) == 'yes' ) and t.get( 'bus' ) != 'yes' and t.get( 'trolleybus' ) != 'yes': tramStop.add( *xy[ n ], *xy[ n ], ( xy[ n ], t ) )
print( 'osm: walk cells', len( walk.g ), 'buildings', len( polys ), 'mapped shelters', len( roofs ), 'pedestrian areas', len( areas ), 'bench nodes', sum( 1 for _, t in npts if t.get( 'amenity' ) == 'bench' ) )

# ---------- the map's chunks ----------
packed = sorted( glob.glob( CITY + '/pk_o_*.txt' ) )
loose = sorted( glob.glob( CITY + '/o_*.json' ) )
chunks = {} # key -> [ file, line number or None, text ]
if packed:
	for f in packed:
		for i, line in enumerate( open( f, encoding = 'utf-8' ) ):
			k, js = line.rstrip( '\n' ).split( '\t', 1 ); cx, cy = k.split( '_' )
			chunks[ ( int( cx ), int( cy ) ) ] = [ f, i, js ]
else:
	for f in loose:
		m = re.search( r'o_(-?\d+)_(-?\d+)\.json$', f )
		chunks[ ( int( m.group( 1 ) ), int( m.group( 2 ) ) ) ] = [ f, None, open( f, encoding = 'utf-8' ).read() ]
PRE = re.compile( r'"p":\[([^\]]*)\]' )
props = {}; car = Grid(); svc = Grid()
for k, c in chunks.items():
	d = json.loads( c[ 2 ] )
	props[ k ] = d.get( 'p', [] )
	for w in d.get( 'w', [] ):
		kd, width, oneway, typ, flat, isTram = w[ 0 ], w[ 1 ], w[ 3 ], w[ 4 ], w[ 7 ], w[ 10 ] if len( w ) > 10 else 0
		if isTram: continue
		for i in range( 0, len( flat ) - 2, 2 ):
			v = ( flat[ i ], flat[ i + 1 ], flat[ i + 2 ], flat[ i + 3 ], width / 2, oneway, kd, typ )
			( car if kd <= 2 else svc ).add( flat[ i ], flat[ i + 1 ], flat[ i + 2 ], flat[ i + 3 ], v )
	del d
print( 'chunks', len( chunks ), 'props', sum( len( p ) for p in props.values() ) // 4 )

CARD = { 'N': 0, 'NNE': 22.5, 'NE': 45, 'ENE': 67.5, 'E': 90, 'ESE': 112.5, 'SE': 135, 'SSE': 157.5, 'S': 180, 'SSW': 202.5, 'SW': 225, 'WSW': 247.5, 'W': 270, 'WNW': 292.5, 'NW': 315, 'NNW': 337.5 }
def bearing( v ):
	if v is None: return None
	v = v.strip().split( ';' )[ 0 ].split( '-' )[ 0 ]
	if v.upper() in CARD: return CARD[ v.upper() ]
	try: return float( v ) % 360
	except ValueError: return None
yaw_of = lambda fx, fz: round( math.atan2( fx, fz ), 2 )

def best_line( G, x, z, R, off = False, pick = None ):
	# nearest segment of a grid: ( distance to its edge, px, pz, ux, uz, seg )
	best = None
	for s in G.near( x, z, R ):
		if pick and not pick( s ): continue
		d, px, pz, ux, uz, t = seg_near( x, z, s[ 0 ], s[ 1 ], s[ 2 ], s[ 3 ] )
		e = d - ( s[ 4 ] if off else 0 )
		if e < R and ( best is None or e < best[ 0 ] ): best = ( e, px, pz, ux, uz, s, d )
	return best

def wall( x, z, R ):
	# nearest building wall: ( distance, unit vector from the wall to the point )
	p = Point( x, z ); best = None
	for i in btree.query( p.buffer( R ) ):
		g = polys[ i ]
		if g.contains( p ): return ( 0, None )
		d = g.exterior.distance( p )
		if d < R and ( best is None or d < best[ 0 ] ):
			q = g.exterior.interpolate( g.exterior.project( p ) )
			best = ( d, ( ( x - q.x ) / ( d or 1 ), ( z - q.y ) / ( d or 1 ) ) )
	return best

def bench_heur( x, z ):
	# ( fx, fz, how ) the way a sitter looks, or None
	w = best_line( walk, x, z, 15 )
	c = best_line( car, x, z, 14, True ) or best_line( svc, x, z, 8, True )
	pick = None
	if w and w[ 0 ] <= 6 and not ( c and c[ 0 ] < w[ 0 ] - 2.5 and c[ 0 ] < 3 ): pick = ( w, 'path' )
	elif c and c[ 0 ] <= 12: pick = ( c, 'road' )
	elif w: pick = ( w, 'path' )
	bw = wall( x, z, 10 )
	if pick:
		e, px, pz, ux, uz, s, d = pick[ 0 ]
		nx_, nz_ = - uz, ux
		side = ( px - x ) * nx_ + ( pz - z ) * nz_
		if abs( side ) < 0.35:
			# mapped right on the line: look away from the nearest wall, or keep to one side
			if bw and bw[ 1 ]: sgn = 1 if bw[ 1 ][ 0 ] * nx_ + bw[ 1 ][ 1 ] * nz_ > 0 else - 1
			else: sgn = 1
		else: sgn = 1 if side > 0 else - 1
		# a bench against a house looks away from it (18 of 19 mapped ones do)
		if bw and bw[ 1 ] and bw[ 0 ] < 1.5 and e > 0.8: return ( bw[ 1 ][ 0 ], bw[ 1 ][ 1 ], 'wall' )
		return ( nx_ * sgn, nz_ * sgn, pick[ 1 ] )
	if bw and bw[ 1 ]: return ( bw[ 1 ][ 0 ], bw[ 1 ][ 1 ], 'wall' )
	return None

def stop_axis( x, z ):
	# the carriageway (or tram track) a stop serves: ( kerb distance, px, pz, ux, uz, seg, axis distance, is tram )
	c = best_line( car, x, z, 30, True, lambda s: s[ 7 ] != 2 )
	t = None
	if any( math.hypot( q[ 0 ][ 0 ] - x, q[ 0 ][ 1 ] - z ) < 14 for q in tramStop.near( x, z, 14 ) ): t = best_line( tram, x, z, 12, True )
	if t and ( not c or t[ 0 ] < c[ 0 ] + 1 ): return t + ( True, )
	return c + ( False, ) if c else None

SH_W, SH_D = 4.4, 2.0
def shelter_fits( cx, cz, fx, fz, houses = True ):
	# the shelter's footprint (centre, front direction): off every house and every carriageway
	rx, rz = fz, - fx
	cx2, cz2 = cx + fx * 0.1, cz + fz * 0.1
	corners = [ ( cx2 + rx * a * SH_W / 2 + fx * b * SH_D / 2, cz2 + rz * a * SH_W / 2 + fz * b * SH_D / 2 ) for a, b in ( ( - 1, - 1 ), ( 1, - 1 ), ( 1, 1 ), ( - 1, 1 ) ) ]
	g = Polygon( corners )
	if houses:
		for i in btree.query( g ):
			if polys[ i ].intersects( g ): return False
	for q in corners + [ ( cx2, cz2 ), ( cx2 + rx * 1.1, cz2 + rz * 1.1 ), ( cx2 - rx * 1.1, cz2 - rz * 1.1 ) ]:
		for G in ( car, svc ):
			for s in G.near( q[ 0 ], q[ 1 ], 1 ):
				if s[ 7 ] == 0 and seg_near( q[ 0 ], q[ 1 ], s[ 0 ], s[ 1 ], s[ 2 ], s[ 3 ] )[ 0 ] < s[ 4 ] + 0.25: return False
	return True

stat = collections.Counter(); out = collections.defaultdict( list ); agree = []
shelters = [] # centres of the shelters as placed
usedRoof = set()
moved = []
pending_bench = []
for k, P in props.items():
	for i in range( 0, len( P ), 4 ):
		ty, x, z, yaw = P[ i ], P[ i + 1 ], P[ i + 2 ], P[ i + 3 ]
		if ty in ( 3, 30 ):
			# where the stop was mapped (prepare-extra drew a shelter 1.4 m behind its point)
			ax = stop_axis( x, z )
			if not ax: stat[ 'stop: no carriageway near, kept' ] += 1; out[ k ].extend( ( ty, x, z, yaw ) ); continue
			e, px, pz, ux, uz, s, d, isTram = ax
			nx_, nz_ = - uz, ux
			side = ( x - px ) * nx_ + ( z - pz ) * nz_
			sg = 1 if side >= 0 else - 1
			fx, fz = - nx_ * sg, - nz_ * sg # from the stop towards the road
			kx, kz = px - fx * s[ 4 ], pz - fz * s[ 4 ] # the kerb abeam of the stop
			# traffic on the stop's side: the kerb is on its right (x east, z south: right of ( ux, uz ) is ( -uz, ux ))
			tsg = 1 if ( - uz * ( x - px ) + ux * ( z - pz ) ) >= 0 else - 1
			if not isTram and s[ 5 ]: tsg = 1 # a one-way carriageway runs its own way
			# a stop far from any street (a bus station): leave it as mapped
			if e > 12: stat[ 'stop: over 12 m from a carriageway, kept' ] += 1; out[ k ].extend( ( ty, x, z, yaw ) ); continue
			placed = None
			if ty == 3:
				# 1. the shelter's own outline in OpenStreetMap: its middle, its long side along the street
				if rtree is not None:
					pt = Point( x, z ); bestg = None
					for gi in rtree.query( pt.buffer( 9 ) ):
						dd = roofs[ gi ].distance( pt )
						if dd < 9 and ( bestg is None or dd < bestg[ 0 ] ): bestg = ( dd, roofs[ gi ] )
					if bestg:
						g = bestg[ 1 ]; mr = list( g.minimum_rotated_rectangle.exterior.coords )
						e1 = ( mr[ 1 ][ 0 ] - mr[ 0 ][ 0 ], mr[ 1 ][ 1 ] - mr[ 0 ][ 1 ] ); e2 = ( mr[ 2 ][ 0 ] - mr[ 1 ][ 0 ], mr[ 2 ][ 1 ] - mr[ 1 ][ 1 ] )
						lo = e1 if math.hypot( *e1 ) >= math.hypot( *e2 ) else e2; ll = math.hypot( *lo ) or 1
						gx, gz = - lo[ 1 ] / ll, lo[ 0 ] / ll # across the long side
						if gx * fx + gz * fz < 0: gx, gz = - gx, - gz
						cx, cz = g.centroid.x - gx * 0.1, g.centroid.y - gz * 0.1
						if gx * fx + gz * fz > 0.8 and shelter_fits( cx, cz, gx, gz, False ): placed = ( cx, cz ); fx, fz = gx, gz; stat[ 'shelter: on its mapped outline' ] += 1; usedRoof.add( id( g ) )
				# 2. behind the mapped stop point (the point stands on the pavement by the real kerb, bus bay included)
				want = max( 2.0, min( 9, e + 1.2 ) )
				if not placed:
					for back in [ want ] + [ want + b for b in ( 0.6, - 0.6, 1.2, - 1.2, 1.8, 2.4, 3.2, - 1.8 ) if want + b >= 1.7 ]:
						for along in ( 0, 2, - 2, 4, - 4, 6, - 6 ):
							cx, cz = kx - fx * back + ux * along, kz - fz * back + uz * along
							if shelter_fits( cx, cz, fx, fz ): placed = ( cx, cz ); break
						if placed: break
				if not placed: stat[ 'shelter: no room, now a sign' ] += 1; ty = 30
			if ty == 3:
				cx, cz = placed
				shelters.append( ( cx, cz, fx, fz ) )
				nxp, nzp = cx + fx * 1.4, cz + fz * 1.4 # the game draws it 1.4 m behind its point
				ny = yaw_of( fx, fz )
				dyaw = abs( ( ny - yaw + math.pi ) % ( 2 * math.pi ) - math.pi )
				stat[ 'shelter' ] += 1
				if dyaw > 0.5: stat[ 'shelter: turned over 30 deg' ] += 1
				if dyaw > 2.3: stat[ 'shelter: was back to front' ] += 1
				mv = math.hypot( nxp - x, nzp - z )
				if mv > 1.5: stat[ 'shelter: moved over 1.5 m' ] += 1
				moved.append( mv )
				out[ ckey( nxp, nzp ) ].extend( ( 3, round( nxp, 2 ), round( nzp, 2 ), ny ) )
			else:
				bk = max( 0.8, min( e, 8 ) ); sx, sz = kx - fx * bk, kz - fz * bk
				out[ ckey( sx, sz ) ].extend( ( 30, round( sx, 2 ), round( sz, 2 ), yaw_of( - ux * tsg, - uz * tsg ) ) )
				stat[ 'stop sign' ] += 1
		elif ty == 5: pending_bench.append( ( k, x, z, yaw ) )
		else: out[ k ].extend( ( ty, x, z, yaw ) )

# shelters OpenStreetMap draws as a public transport shelter where the map had no stop at all (stops mapped as a platform line)
for g, sure in zip( roofs, roofSure ):
	if not sure or id( g ) in usedRoof: continue
	x, z = g.centroid.x, g.centroid.y
	if ckey( x, z ) not in chunks or any( math.hypot( q[ 0 ] - x, q[ 1 ] - z ) < 5 for q in shelters ): continue
	ax = stop_axis( x, z )
	if not ax or ax[ 0 ] > 12 or ax[ 0 ] < 0.6: continue
	e, px, pz, ux, uz, sgm, d, isTram = ax
	l = math.hypot( px - x, pz - z ) or 1; fx, fz = ( px - x ) / l, ( pz - z ) / l
	mr = list( g.minimum_rotated_rectangle.exterior.coords )
	e1 = ( mr[ 1 ][ 0 ] - mr[ 0 ][ 0 ], mr[ 1 ][ 1 ] - mr[ 0 ][ 1 ] ); e2 = ( mr[ 2 ][ 0 ] - mr[ 1 ][ 0 ], mr[ 2 ][ 1 ] - mr[ 1 ][ 1 ] )
	lo = e1 if math.hypot( *e1 ) >= math.hypot( *e2 ) else e2; ll = math.hypot( *lo ) or 1
	gx, gz = - lo[ 1 ] / ll, lo[ 0 ] / ll
	if gx * fx + gz * fz < 0: gx, gz = - gx, - gz
	cx, cz = x - gx * 0.1, z - gz * 0.1
	if gx * fx + gz * fz < 0.8 or not shelter_fits( cx, cz, gx, gz, False ): continue
	shelters.append( ( cx, cz, gx, gz ) ); stat[ 'shelter: added from its mapped outline (no stop point)' ] += 1
	nxp, nzp = cx + gx * 1.4, cz + gz * 1.4
	out[ ckey( nxp, nzp ) ].extend( ( 3, round( nxp, 2 ), round( nzp, 2 ), yaw_of( gx, gz ) ) )
shG = Grid()
for s in shelters: shG.add( s[ 0 ], s[ 1 ], s[ 0 ], s[ 1 ], s )
for k, x, z, yaw in pending_bench:
	# a bench under a shelter's roof: the shelter has its own
	inside = False
	for cx, cz, fx, fz in shG.near( x, z, 4 ):
		dx, dz = x - cx, z - cz; al = dx * fz - dz * fx; ac = dx * fx + dz * fz
		if abs( al ) < 2.3 and - 1.0 < ac < 1.3: inside = True
	if inside: stat[ 'bench: inside a shelter, dropped' ] += 1; continue
	tag = None; bd = 1.0
	for q, t in benchN.near( x, z, 1.0 ):
		d = math.hypot( q[ 0 ] - x, q[ 1 ] - z )
		if d < bd: bd = d; tag = t
	h = bench_heur( x, z )
	br = bearing( tag.get( 'direction' ) ) if tag else None
	if br is not None:
		th = math.radians( br ); f = ( math.sin( th ), - math.cos( th ) )
		stat[ 'bench: mapped direction' ] += 1
		if h: agree.append( math.degrees( math.acos( max( - 1, min( 1, f[ 0 ] * h[ 0 ] + f[ 1 ] * h[ 1 ] ) ) ) ) )
	elif h: f = h[ :2 ]; stat[ 'bench: ' + h[ 2 ] ] += 1
	else: f = None; stat[ 'bench: nothing near, kept' ] += 1
	out[ k ].extend( ( 5, x, z, yaw_of( *f ) if f else yaw ) )

for kk, v in sorted( stat.items() ): print( f'{v:6d}  {kk}' )
if agree:
	a = np.array( agree )
	print( f'benches with a mapped direction: the rule agrees within 45 deg for {( a < 45 ).mean() * 100:.0f} %, is back to front for {( a > 135 ).mean() * 100:.0f} %, sideways for {( ( a >= 45 ) & ( a <= 135 ) ).mean() * 100:.0f} % (n = {len( a )})' )
if moved: print( f'shelters moved: median {np.median( moved ):.1f} m, 90 % under {np.percentile( moved, 90 ):.1f} m, most {max( moved ):.1f} m' )
if os.environ.get( 'DUMP' ): json.dump( { f'{k[0]}_{k[1]}': v for k, v in out.items() }, open( os.environ[ 'DUMP' ], 'w' ) )
if DRY: sys.exit( 0 )

# ---------- write back: only the "p" list of a chunk changes ----------
lines = collections.defaultdict( dict ); n = 0; lost = 0
for k, c in chunks.items():
	new = out.get( k, [] )
	js = c[ 2 ]
	txt = '"p":[' + ','.join( repr( v ) if isinstance( v, float ) else str( v ) for v in new ) + ']'
	if not PRE.search( js ): raise SystemExit( f'chunk {k} has no "p" list' )
	js2 = PRE.sub( txt, js, count = 1 )
	if js2 != js: n += 1
	if c[ 1 ] is None:
		if js2 != js: open( c[ 0 ], 'w', encoding = 'utf-8' ).write( js2 )
	else: lines[ c[ 0 ] ][ c[ 1 ] ] = ( k, js2 )
for k in out:
	if k not in chunks: lost += len( out[ k ] ) // 4
for f, L in lines.items():
	open( f, 'w', encoding = 'utf-8' ).write( ''.join( f'{k[0]}_{k[1]}\t{js}\n' for _, ( k, js ) in sorted( L.items() ) ) )
mt = open( CITY + '/manifest.json', encoding = 'utf-8' ).read()
if '"propsOriented"' not in mt: open( CITY + '/manifest.json', 'w', encoding = 'utf-8' ).write( '{"propsOriented":1,' + mt.lstrip()[ 1: ] )
print( 'chunks rewritten', n, '· props that fell outside the map', lost )
