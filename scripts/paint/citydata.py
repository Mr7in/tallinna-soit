# Reads the packed street chunks (public/city/pk_o_*.txt) and puts the car ways back together from their pieces.
# World metres: x = E - 542000, z = 6589000 - N. A way: uid, kind, width, lanes, oneway, type, surf, lanesF, mark, len, taper, pts [ ( x, z, s ) ].
import json, glob, os, math
OE, ON = 542000, 6589000
def manifest( city = 'public/city' ): return json.load( open( city + '/manifest.json' ) )
def chunks( city = 'public/city', box = None ):
	"""yields ( cx, cy, data ) for every street chunk (box: E0, N0, E1, N1 in L-EST metres)"""
	M = manifest( city ); gE, gN, ch = M[ 'gridE' ], M[ 'gridN' ], M[ 'chunk' ]
	for f in sorted( glob.glob( city + '/pk_o_*.txt' ) ):
		px, py = map( int, os.path.basename( f )[ 5:-4 ].split( '_' ) )
		if box and ( gE + ( px + 1 ) * 4 * ch < box[ 0 ] or gE + px * 4 * ch > box[ 2 ] or gN + ( py + 1 ) * 4 * ch < box[ 1 ] or gN + py * 4 * ch > box[ 3 ] ): continue
		for line in open( f, encoding = 'utf8' ):
			if not line.strip(): continue
			key, js = line.split( '\t', 1 ); cx, cy = map( int, key.split( '_' ) )
			if box and ( gE + ( cx + 1 ) * ch < box[ 0 ] or gE + cx * ch > box[ 2 ] or gN + ( cy + 1 ) * ch < box[ 1 ] or gN + cy * ch > box[ 3 ] ): continue
			yield cx, cy, json.loads( js )
def ways( city = 'public/city', box = None, raw = None ):
	"""car ways put back together: { uid: way }"""
	W = {}
	for cx, cy, d in ( raw if raw is not None else chunks( city, box ) ):
		for w in d.get( 'w', [] ):
			if len( w ) < 13 or w[ 12 ] is None: continue
			X = w[ 11 ] or None; flat = w[ 7 ]
			s0 = X[ 1 ] if X else 0.0
			e = W.setdefault( w[ 12 ], dict( uid = w[ 12 ], kind = w[ 0 ], width = w[ 1 ], lanes = w[ 2 ], oneway = w[ 3 ], type = w[ 4 ], side = w[ 5 ], surf = w[ 6 ], lanesF = w[ 8 ] or 0, tram = w[ 10 ],
				mark = X[ 0 ] if X else 0, len = X[ 2 ] if X else 0, tp = X[ 3:11 ] if X else None, solid = X[ 11 ] if X and len( X ) > 11 else 0, pieces = [] ) )
			e[ 'pieces' ].append( ( s0, flat, w[ 9 ] ) )
	for e in W.values():
		e[ 'pieces' ].sort( key = lambda p: p[ 0 ] ); pts = []
		for s0, flat, ys in e[ 'pieces' ]:
			s = s0
			for k in range( 0, len( flat ), 2 ):
				if k: s += math.hypot( flat[ k ] - flat[ k - 2 ], flat[ k + 1 ] - flat[ k - 1 ] )
				p = ( flat[ k ], flat[ k + 1 ], s, ys[ k // 2 ] if ys else 0 )
				if pts and abs( pts[ -1 ][ 2 ] - s ) < 0.02 and math.hypot( pts[ -1 ][ 0 ] - p[ 0 ], pts[ -1 ][ 1 ] - p[ 1 ] ) < 0.05: continue
				pts.append( p )
		e[ 'pts' ] = pts; del e[ 'pieces' ]
	return W
