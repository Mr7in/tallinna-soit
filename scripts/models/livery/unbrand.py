# Takes sponsor words and logos off a livery texture and keeps its colours and stripes (Martin, 7 Dec 2026:
# "remove the word Camel and the word Martini, keep the colours").
# A box lists where a logo is; every separate mark (8-connected run of non-background pixels) lying wholly inside the
# box is painted over with the background, so a stripe that runs through the box (one long run) stays.
#   python3 unbrand.py in.png out.png bg=r,g,b x0,y0,x1,y1 ...   (fill=r,g,b:x0,y0,x1,y1 paints a box's light pixels instead)
import sys, numpy as np
from PIL import Image
from scipy import ndimage
src, dst, *args = sys.argv[ 1: ]
im = Image.open( src ); mode = im.mode; a = np.array( im.convert( 'RGBA' ) ).astype( np.int32 )
bg = np.array( [ 255, 255, 255 ] )
for s in args:
	if s.startswith( 'bg=' ): bg = np.array( [ int( v ) for v in s[ 3: ].split( ',' ) ] ); continue
	if s.startswith( 'fill=' ):
		col, box = s[ 5: ].split( ':' ); col = [ int( v ) for v in col.split( ',' ) ]; x0, y0, x1, y1 = [ int( v ) for v in box.split( ',' ) ]
		sub = a[ y0:y1, x0:x1 ]; light = np.abs( sub[ ..., :3 ] - np.array( col ) ).sum( - 1 ) > 30; sub[ light, :3 ] = col; continue
	x0, y0, x1, y1 = [ int( v ) for v in s.split( ',' ) ]
	diff = np.abs( a[ ..., :3 ] - bg ).sum( - 1 ) > 24
	lab, n = ndimage.label( diff, structure = np.ones( ( 3, 3 ) ) )
	keep = np.zeros( diff.shape, bool )
	for i, sl in enumerate( ndimage.find_objects( lab ), 1 ):
		if sl is None: continue
		if not ( sl[ 1 ].start >= x0 and sl[ 1 ].stop <= x1 and sl[ 0 ].start >= y0 and sl[ 0 ].stop <= y1 ): keep[ sl ] |= lab[ sl ] == i
	# everything in the box that is not part of a mark running out of it (a stripe) becomes background, fringes too
	box = np.zeros( diff.shape, bool ); box[ y0:y1, x0:x1 ] = True
	a[ box & ~ keep, :3 ] = bg
	# anti-aliased fringe left round the marks: light blend pixels in the box that touch the background
out = Image.fromarray( a.clip( 0, 255 ).astype( np.uint8 ), 'RGBA' )
out.convert( mode if mode in ( 'RGB', 'RGBA' ) else 'RGBA' ).save( dst )
