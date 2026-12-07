# Takes painted-on words off a shaded texture (Camel on the 205 T16's yellow) by inpainting: in each box the pixels
# that differ from the box's main colour by more than `tol` (the letters) are masked, grown by 2 px, and filled in from
# the paint around them, so the shading and the panel lines carry on under where the word was.
#   python3 inpaint.py in.png out.png [tol=80] x0,y0,x1,y1 ...
import sys, numpy as np, cv2
src, dst, *args = sys.argv[ 1: ]
img = cv2.imread( src, cv2.IMREAD_UNCHANGED ); bgr = img[ ..., :3 ].copy()
tol = 80; mask = np.zeros( bgr.shape[ :2 ], np.uint8 )
for s in args:
	if s.startswith( 'tol=' ): tol = int( s[ 4: ] ); continue
	x0, y0, x1, y1 = [ int( v ) for v in s.split( ',' ) ]
	sub = bgr[ y0:y1, x0:x1 ].reshape( - 1, 3 ).astype( np.int32 )
	main = np.median( sub, 0 )
	d = np.abs( bgr[ y0:y1, x0:x1 ].astype( np.int32 ) - main ).sum( - 1 ) > tol
	mask[ y0:y1, x0:x1 ] |= d.astype( np.uint8 ) * 255
mask = cv2.dilate( mask, np.ones( ( 5, 5 ), np.uint8 ) )
out = cv2.inpaint( bgr, mask, 6, cv2.INPAINT_TELEA )
if img.shape[ 2 ] == 4: out = np.dstack( [ out, img[ ..., 3 ] ] )
cv2.imwrite( dst, out )
