# Turn a campaign's media pack into the game's advert pictures (Dec 2026).
#
#   python3 scripts/ads/make-creatives.py <media pack .zip or folder> <campaign id>
#
# Picks every format by its file name (Estonian or English words, case does not matter) and writes
# public/ads/<campaign id>/<format>.webp at the size the game draws it. Formats and the words that find them:
#   billboard  6 x 3 m               "billboard", "6x3"
#   citylight  bus shelter 1185x1750 "citylight", "bussipeat", "1185"
#   poster     50 x 70 cm (columns)  "plakat", "poster", "50x70"
#   wide       LED 16:9              "laiuti", "landscape", "1920x1080", "3840x2160"
#   tall       LED 9:16              "pusti", "portrait", "1080x1920", "2160x3840"
#   sticker    litter bin 30x30      "kleebis", "sticker", "30x30"
# A format the pack does not have is cut from the closest one (billboard <- wide, tall <- citylight, poster <- citylight ...).
# Then add or edit the campaign in public/ads/campaign.json (see the comment there) and push.
import sys, os, re, zipfile, io
from PIL import Image

ROOT = os.path.join( os.path.dirname( os.path.abspath( __file__ ) ), '..', '..' )
SIZE = { 'billboard': ( 1536, 768 ), 'citylight': ( 512, 756 ), 'poster': ( 512, 716 ), 'wide': ( 1024, 576 ), 'tall': ( 576, 1024 ), 'sticker': ( 256, 256 ) }
WORDS = { 'billboard': [ 'billboard', '6x3' ], 'citylight': [ 'citylight', 'city-light', 'bussipeat', '1185' ], 'poster': [ 'plakat', 'poster', '50x70' ],
	'wide': [ 'laiuti', 'landscape', '1920x1080', '3840x2160' ], 'tall': [ 'pusti', 'portrait', '1080x1920', '2160x3840' ], 'sticker': [ 'kleebis', 'sticker', '30x30' ] }
FALLBACK = { 'billboard': [ 'wide' ], 'wide': [ 'billboard' ], 'tall': [ 'citylight', 'poster' ], 'citylight': [ 'poster', 'tall' ], 'poster': [ 'citylight', 'tall' ], 'sticker': [ 'poster', 'citylight' ] }

src, cid = sys.argv[ 1 ], sys.argv[ 2 ]
if not re.fullmatch( r'[a-z0-9-]+', cid ): sys.exit( 'campaign id: lower case letters, digits and - only' )
files = {}
if zipfile.is_zipfile( src ):
	z = zipfile.ZipFile( src )
	for n in z.namelist():
		if n.lower().endswith( ( '.jpg', '.jpeg', '.png', '.webp' ) ): files[ os.path.basename( n ) ] = lambda n = n: Image.open( io.BytesIO( z.read( n ) ) )
else:
	for n in os.listdir( src ):
		if n.lower().endswith( ( '.jpg', '.jpeg', '.png', '.webp' ) ): files[ n ] = lambda n = n: Image.open( os.path.join( src, n ) )

found = {}
for fmt, words in WORDS.items():
	hits = [ n for n in files if any( w in n.lower().replace( ' ', '' ) for w in words ) ]
	# the biggest file of a format wins (a pack often has the same screen at two resolutions)
	if hits: found[ fmt ] = max( hits, key = lambda n: files[ n ]().size[ 0 ] * files[ n ]().size[ 1 ] )

out = os.path.join( ROOT, 'public', 'ads', cid ); os.makedirs( out, exist_ok = True )
for fmt, ( w, h ) in SIZE.items():
	name = found.get( fmt ) or next( ( found[ f ] for f in FALLBACK[ fmt ] if f in found ), None )
	if not name: print( 'no picture for', fmt ); continue
	im = files[ name ]().convert( 'RGB' )
	# cover the format exactly: scale to fill, cut the middle (a fallback from another shape loses its edges)
	s = max( w / im.size[ 0 ], h / im.size[ 1 ] )
	im = im.resize( ( max( w, round( im.size[ 0 ] * s ) ), max( h, round( im.size[ 1 ] * s ) ) ), Image.LANCZOS )
	l, t = ( im.size[ 0 ] - w ) // 2, ( im.size[ 1 ] - h ) // 2
	im = im.crop( ( l, t, l + w, t + h ) )
	p = os.path.join( out, fmt + '.webp' ); im.save( p, 'WEBP', quality = 84, method = 6 )
	print( fmt.ljust( 10 ), name if found.get( fmt ) else name + '  (stand-in)', '->', os.path.relpath( p, ROOT ), os.path.getsize( p ) // 1024, 'kB' )
