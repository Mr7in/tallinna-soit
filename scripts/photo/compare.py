# Robot 4, step 4: how far the game's picture is from the street photo, and contact sheets for the review, worst first.
#   python3 scripts/photo/compare.py      -> .cache/photo/scores.json, .cache/photo/sheets/s<NN>.jpg, .cache/photo/queue.json
# The photo and the game never match pixel for pixel (season, cars, people, lens, a few metres of GPS), so the score looks at
# coarse layout only, column by column:
#   sky line   the lowest sky row: a missing or extra building, bridge, wall or tree line moves it a lot
#   ground     the share of road-grey / green in the lower half (asphalt where the photo has grass, a ramp missing ...)
# Both pictures are cut to the same aspect and 64 columns. A target's score is its worst photo's.
import json, os, math
import numpy as np
from PIL import Image, ImageDraw
ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
C = os.path.join( ROOT, '.cache/photo' ); os.makedirs( C + '/sheets', exist_ok = True )
COLS, ROWS = 64, 48

def load( p ):
	return np.asarray( Image.open( p ).convert( 'RGB' ).resize( ( COLS * 4, ROWS * 4 ) ), dtype = np.float32 ) / 255

def masks( a ):
	r, g, b = a[ ..., 0 ], a[ ..., 1 ], a[ ..., 2 ]; mx = a.max( -1 ); mn = a.min( -1 ); sat = ( mx - mn ) / ( mx + 1e-3 )
	sky = ( ( b > r + 0.04 ) & ( b > 0.45 ) & ( mx > 0.5 ) ) | ( ( mx > 0.78 ) & ( sat < 0.12 ) ) # blue sky or bright cloud
	green = ( g > r + 0.03 ) & ( g > b ) & ( sat > 0.15 )
	grey = ( sat < 0.14 ) & ( mx > 0.18 ) & ( mx < 0.72 )
	return sky, green, grey

def skyline( sky ):
	h, w = sky.shape; s = sky.reshape( ROWS, 4, COLS, 4 ).mean( ( 1, 3 ) ) > 0.5
	out = np.zeros( COLS )
	for c in range( COLS ):
		col = s[ :, c ]; k = 0
		while k < ROWS and col[ k ]: k += 1 # sky from the top down
		out[ c ] = k / ROWS
	return out

def score( photo, game ):
	A, B = load( photo ), load( game )
	sa, ga, ra = masks( A ); sb, gb, rb = masks( B )
	la, lb = skyline( sa ), skyline( sb )
	sky = np.abs( la - lb ); skyS = float( np.mean( np.sort( sky )[ -COLS // 3: ] ) ) # the worst third of the columns
	lo = slice( ROWS * 2, ROWS * 4 )
	grn = abs( float( ga[ lo ].mean() - gb[ lo ].mean() ) ); gry = abs( float( ra[ lo ].mean() - rb[ lo ].mean() ) )
	return { 'sky': round( skyS, 3 ), 'green': round( grn, 3 ), 'grey': round( gry, 3 ), 's': round( skyS * 1.0 + grn * 0.6 + gry * 0.4, 3 ), 'la': la.round( 3 ).tolist(), 'lb': lb.round( 3 ).tolist() }

def pair( c, t, sc, W = 560 ):
	a = Image.open( f"{C}/img/{c['img']}.jpg" ).convert( 'RGB' ); H = round( W * a.height / a.width )
	a = a.resize( ( W, H ) ); b = Image.open( f"{C}/game/{c['img']}{'_top' if sc.get( 'lvl' ) == 'top' else ''}.jpg" ).convert( 'RGB' ).resize( ( W, H ) )
	im = Image.new( 'RGB', ( 2 * W + 6, H + 22 ), ( 20, 20, 20 ) ); im.paste( a, ( 0, 22 ) ); im.paste( b, ( W + 6, 22 ) )
	d = ImageDraw.Draw( im )
	for k, ( p, q ) in enumerate( ( ( sc[ 'la' ], ( 255, 220, 0 ) ), ( sc[ 'lb' ], ( 255, 80, 200 ) ) ) ):
		for x0 in ( 0, W + 6 ):
			pts = [ ( x0 + ( i + 0.5 ) * W / COLS, 22 + v * H ) for i, v in enumerate( p ) ]; d.line( pts, fill = q, width = 2 )
	d.text( ( 6, 4 ), f"T{t['id']} {t['kind']} {', '.join( t['why'][:2] )[:70]} | {c['img']} | {c['d']} m | score {sc['s']}{' | UNDER ' + str( sc.get( 'overWhat' ) ) + ' ' + str( sc.get( 'over' ) ) + ' m' if sc.get( 'over' ) is not None else ''}", fill = ( 255, 255, 255 ) )
	return im

if __name__ == '__main__':
	T = { str( t[ 'id' ] ): t for t in json.load( open( C + '/targets.json' ) ) }
	S = json.load( open( C + '/shots.json' ) )
	SC = json.load( open( C + '/scores.json' ) ) if os.path.exists( C + '/scores.json' ) else {}
	rows = []
	for k, shots in S.items():
		for c in shots:
			# night and dusk photos say nothing about the layout
			if np.asarray( Image.open( f"{C}/img/{c['img']}.jpg" ).convert( 'L' ).resize( ( 64, 48 ) ), dtype = np.float32 ).mean() < 70: continue
			gp = f"{C}/game/{c['img']}.jpg"
			if not os.path.exists( gp ): continue
			# a blank picture (the map was not loaded, the dev server stopped): drawn again next run
			if np.asarray( Image.open( gp ).convert( 'L' ).resize( ( 64, 48 ) ), dtype = np.float32 ).std() < 4:
				os.remove( gp ); SC.pop( c[ 'img' ], None ); continue
			tp = f"{C}/game/{c['img']}_top.jpg"
			if c[ 'img' ] not in SC or os.environ.get( 'FORCE' ) or ( os.path.exists( tp ) and 'lvl' not in SC[ c[ 'img' ] ] ):
				SC[ c[ 'img' ] ] = score( f"{C}/img/{c['img']}.jpg", gp ); SC[ c[ 'img' ] ][ 'lvl' ] = 'ground'
				if os.path.exists( tp ):
					t2 = score( f"{C}/img/{c['img']}.jpg", tp )
					if t2[ 's' ] < SC[ c[ 'img' ] ][ 's' ]: SC[ c[ 'img' ] ] = { **t2, 'lvl': 'top' }
			m = f"{C}/game/{c['img']}.json"
			if os.path.exists( m ):
				o = json.load( open( m ) )
				if SC[ c[ 'img' ] ].get( 'lvl' ) == 'top': o = o.get( 'top' ) or { 'over': None, 'overWhat': None }
				SC[ c[ 'img' ] ][ 'over' ] = o[ 'over' ]; SC[ c[ 'img' ] ][ 'overWhat' ] = o[ 'overWhat' ]
				# the photo's spot is under a roof in the game (a building drawn over a pavement or street): worth a look whatever the picture says
				if o[ 'over' ] is not None and o[ 'over' ] < 15 and 'roads' not in ( o[ 'overWhat' ] or '' ): SC[ c[ 'img' ] ][ 's' ] = round( SC[ c[ 'img' ] ][ 's' ] + 0.5, 3 )
			rows.append( ( SC[ c[ 'img' ] ][ 's' ], k, c ) )
	json.dump( SC, open( C + '/scores.json', 'w' ) )
	# the queue: targets by their worst photo, with every photo of each
	Q = {}
	for s, k, c in rows: Q.setdefault( k, [] ).append( ( s, c ) )
	queue = sorted( ( { 'target': T[ k ], 'worst': max( s for s, _ in v ), 'shots': [ { 'img': c[ 'img' ], 's': s, 'x': c[ 'x' ], 'z': c[ 'z' ], 'h': c[ 'h' ] } for s, c in sorted( v, key = lambda q: -q[ 0 ] ) ] } for k, v in Q.items() ), key = lambda q: -q[ 'worst' ] * ( 1 + 0.1 * q[ 'target' ][ 'w' ] ) )
	json.dump( queue, open( C + '/queue.json', 'w' ), indent = 1 )
	# sheets of 4 targets (their two worst photos each), worst first
	for f in os.listdir( C + '/sheets' ): os.remove( C + '/sheets/' + f )
	for n in range( 0, len( queue ), 4 ):
		ims = [ pair( next( c for c in S[ str( q[ 'target' ][ 'id' ] ) ] if c[ 'img' ] == sh[ 'img' ] ), q[ 'target' ], SC[ sh[ 'img' ] ] ) for q in queue[ n:n + 4 ] for sh in q[ 'shots' ][ :2 ] ]
		H = sum( i.height for i in ims ); sheet = Image.new( 'RGB', ( ims[ 0 ].width, H ) ); y = 0
		for i in ims: sheet.paste( i, ( 0, y ) ); y += i.height
		sheet.save( f"{C}/sheets/s{n // 4:03d}.jpg", quality = 78 )
	print( len( rows ), 'photos,', len( queue ), 'targets, sheets', math.ceil( len( queue ) / 4 ) )
