import os
# Debug: draw a traced tile over its orthophoto.  python3 scripts/paint/show-tile.py OUT e n out.jpg
import json, sys, numpy as np, cv2
OUT, e, n, f = sys.argv[ 1 ], int( sys.argv[ 2 ] ), int( sys.argv[ 3 ] ), sys.argv[ 4 ]
PX, M, T = 0.1, 4.8, 96
im = cv2.imread( f'{OUT}/ortho/{e}_{n}.jpg' ); d = json.load( open( f'{OUT}/tiles/{e}_{n}.json' ) )
P = lambda F: np.round( np.array( [ [ ( F[ i ] - ( e - M ) ) / PX, ( n + T + M - F[ i + 1 ] ) / PX ] for i in range( 0, len( F ), 2 ) ] ) ).astype( np.int32 )
ov = im.copy()
import os
if os.environ.get('WEAR'):
	for w in d.get( 'w', [] ): cv2.fillPoly( ov, [ P( w ) ], ( 60, 60, 60 ) )
for l in d[ 'l' ]: cv2.polylines( ov, [ P( l[ 1: ] ) ], False, ( 0, 0, 255 ), 3 )
for r in d[ 'r' ]: cv2.fillPoly( ov, [ P( r ) ], ( 0, 255, 255 ) )
for s in d[ 's' ]: cv2.fillPoly( ov, [ P( s ) ], ( 255, 0, 255 ) )
Z=os.environ.get('Z')
if Z:
	x0,y0,sz=map(int,Z.split(','));im=im[y0:y0+sz,x0:x0+sz];ov=ov[y0:y0+sz,x0:x0+sz]
for c in d.get( 'c', [] ):
	x,y=P(c[:2])[0];import math
	cv2.line(ov,(int(x-math.sin(c[2])*25),int(y+math.cos(c[2])*25)),(int(x+math.sin(c[2])*25),int(y-math.cos(c[2])*25)),(255,128,0),4)
if Z:
	ov=ov[y0:y0+sz,x0:x0+sz] if ov.shape[0]>sz else ov
cv2.imwrite( f, np.hstack( [ im, ov ] ) )
