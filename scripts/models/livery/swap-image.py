# Puts a new picture in place of one image of a .glb without touching anything else: the new bytes are appended to the
# binary chunk in a new buffer view and the image points there (the old bytes stay unused; meshopt-compressed views,
# accessors and every offset are left exactly as they were).
#   python3 swap-image.py model.glb <image index> picture.(webp|png) [more index picture pairs]
import json, struct, sys, io
from PIL import Image
path, *pairs = sys.argv[ 1: ]
b = open( path, 'rb' ).read()
jl = struct.unpack( '<I', b[ 12:16 ] )[ 0 ]; J = json.loads( b[ 20:20 + jl ] )
o = 20 + jl; bl = struct.unpack( '<I', b[ o:o + 4 ] )[ 0 ]; BIN = bytearray( b[ o + 8:o + 8 + bl ] )
for k in range( 0, len( pairs ), 2 ):
	idx, pic = int( pairs[ k ] ), pairs[ k + 1 ]
	im = J[ 'images' ][ idx ]
	if im.get( 'mimeType' ) == 'image/webp' and not pic.endswith( '.webp' ):
		bio = io.BytesIO(); src = Image.open( pic ); src.save( bio, 'WEBP', quality = 90, method = 6 ); data = bio.getvalue()
	else: data = open( pic, 'rb' ).read()
	while len( BIN ) % 4: BIN.append( 0 )
	J[ 'bufferViews' ].append( { 'buffer': 0, 'byteOffset': len( BIN ), 'byteLength': len( data ) } )
	BIN += data; im[ 'bufferView' ] = len( J[ 'bufferViews' ] ) - 1
	print( 'image', idx, '<-', pic, len( data ), 'bytes' )
while len( BIN ) % 4: BIN.append( 0 )
J[ 'buffers' ][ 0 ][ 'byteLength' ] = len( BIN )
js = json.dumps( J, separators = ( ',', ':' ) ).encode()
while len( js ) % 4: js += b' '
rest = b[ o + 8 + bl: ] # any further chunks
out = struct.pack( '<III', 0x46546C67, 2, 12 + 8 + len( js ) + 8 + len( BIN ) + len( rest ) ) + struct.pack( '<II', len( js ), 0x4E4F534A ) + js + struct.pack( '<II', len( BIN ), 0x004E4942 ) + bytes( BIN ) + rest
open( path, 'wb' ).write( out )
