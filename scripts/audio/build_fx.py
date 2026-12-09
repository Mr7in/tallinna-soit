"""Cut the game's effect groups out of their source recordings and write them into fx.json (Dec 2026 sound pass).
Every group has several takes (name0, name1, ...): the game never plays the same take twice in a row and varies pitch
and level a little, so nothing sounds like one sample on repeat. One-shots are found by their onsets (a jump in the
level over 1 kHz), cut from just before the onset until they have died away; ambient loops take the steadiest stretch
of a long recording. Run: python3 scripts/audio/build_fx.py && python3 scripts/audio/pack.py"""
import json, os
import numpy as np
from scipy.signal import butter, sosfiltfilt
from lib import SR, load, CACHE, jload
from pack import source

HERE = os.path.dirname(os.path.abspath(__file__))

# group: [ (source, how many takes, longest take s, search window t0..t1 or None, min gap s) ], options
SHOTS = {
	'crash': [ ( 'freesound:592388', 1, 2.2, None, 1 ), ( 'freesound:237375', 1, 2.5, None, 1 ), ( 'freesound:807438', 1, 1.6, None, 1 ), ( 'freesound:332058', 1, 1.4, None, 1 ) ],
	'bump': [ ( 'freesound:151624', 1, 0.5, None, 1 ), ( 'freesound:332056', 1, 0.4, None, 1 ), ( 'freesound:726486', 1, 0.8, None, 1 ) ],
	'metal': [ ( 'freesound:531378', 1, 1.4, None, 1 ), ( 'freesound:667282', 1, 1.0, None, 1 ), ( 'freesound:617148', 1, 1.2, None, 1 ), ( 'freesound:336000', 1, 0.9, None, 1 ),
		( 'freesound:9024', 1, 1.4, None, 1 ), ( 'freesound:9025', 1, 0.9, None, 1 ), ( 'freesound:9029', 1, 1.3, None, 1 ) ],
	'glass': [ ( 'freesound:861043', 1, 1.4, None, 1 ), ( 'freesound:465946', 1, 1.8, None, 1 ), ( 'freesound:204185', 1, 2.0, None, 1 ), ( 'freesound:369987', 2, 1.8, None, 3 ) ],
	'wood': [ ( 'freesound:669457', 1, 1.5, None, 1 ), ( 'freesound:109359', 2, 1.2, None, 1.5 ), ( 'freesound:518791', 2, 1.2, None, 3 ) ],
	'plastic': [ ( 'freesound:455196', 1, 0.6, None, 1 ), ( 'freesound:446632', 1, 0.6, None, 1 ), ( 'freesound:151466', 1, 0.6, None, 1 ), ( 'freesound:866030', 1, 0.6, None, 1 ) ],
	'splash': [ ( 'freesound:442773', 1, 2.2, None, 1 ), ( 'freesound:563021', 2, 1.6, None, 2 ) ],
	# small pops on the overrun: single backfires (clean takes), an anti-lag rally car's thuds
	'pop': [ ( 'freesound:351739', 6, 0.16, ( 0.1, 2.7 ), 0.12 ),
		( 'freesound:797835', 4, 0.35, ( 0.2, 10.2 ), 0.6 ) ],
	# big bangs (anti-lag, a shift on a rally car)
	'bang': [ ( 'freesound:675723', 5, 0.9, None, 0.8 ), ( 'freesound:105351', 1, 1.1, None, 1 ), ( 'freesound:446101', 1, 0.6, None, 1 ) ],
	'gull': [ ( 'freesound:263786', 1, 1.2, None, 1 ), ( 'freesound:507380', 4, 1.3, None, 1.5 ), ( 'freesound:510917', 4, 1.3, None, 1.5 ) ],
}
# takes cut by hand (seconds), read off spectrograms. 'shot': real afterfire, a tuned car passing with a crackle map (four
# bangs with their street tail); the engine voice lays one over each of its big bangs. The blow-off and the turbo are
# no longer recordings (9 Dec 2026): the Peugeot valve takes were a dull whoosh and the "whistle" loop a 40 Hz rumble;
# public/engine-worklet.js makes both.
CUTS = { 'shot': [ ( 'freesound:873008', 4.172, 4.3 ), ( 'freesound:873008', 4.292, 4.59 ), ( 'freesound:873008', 4.582, 5.15 ), ( 'freesound:873008', 5.194, 5.95 ) ] }
MINLEN = { 'wood': 0.45, 'metal': 0.45, 'plastic': 0.25, 'glass': 0.6 }
# loops: (source, length s, search window or None)
LOOPS = {
	'skid0': ( 'freesound:76804', 1.5, ( 7.8, 9.3 ) ), 'skid1': ( 'freesound:71739', 2.5, None ), 'skid2': ( 'freesound:850041', 3, None ),
	'spray': ( 'freesound:381698', 3, None ),
}
AMB = {  # ambience: long loops in their own sprite (public/audio/amb.mp3), loaded once the game runs
	'amb_sea': ( 'freesound:824105', 28, None ), 'amb_harbour': ( 'freesound:712282', 28, None ), 'amb_forest': ( 'freesound:776136', 20, None ),
	'amb_birds': ( 'freesound:381543', 28, None ), 'amb_wind': ( 'freesound:463551', 28, None ), 'amb_city': ( 'freesound:631479', 28, None ),
}


def env(x, lo=1000):
	h = sosfiltfilt( butter( 4, lo, 'highpass', fs=SR, output='sos' ), x )
	n = int( SR * 0.005 )
	return 20 * np.log10( np.sqrt( np.convolve( h * h, np.ones( n ) / n, 'same' ) ) + 1e-7 )


def onsets( x, k, win, gap ):
	e = env( x ); step = int( SR * 0.005 )
	a, b = ( int( win[ 0 ] * SR ), int( win[ 1 ] * SR ) ) if win else ( 0, len( x ) )
	cand = []
	for i in range( max( a, int( SR * 0.06 ) ), min( b, len( x ) - step ), step ):
		before = np.median( e[ max( 0, i - int( SR * 0.06 ) ):i - int( SR * 0.01 ) ] )
		jump = e[ i ] - before
		if jump > 9: cand.append( ( e[ i ] + jump * 0.5, i ) )
	cand.sort( reverse=True ); out = []
	for s, i in cand:
		if all( abs( i - j ) > gap * SR for j in out ): out.append( i )
		if len( out ) >= k: break
	# step back to where the rise starts
	res = []
	for i in sorted( out ):
		j = i
		while j > i - int( SR * 0.03 ) and e[ j ] > e[ i ] - 18: j -= int( SR * 0.001 )
		res.append( max( 0, j - int( SR * 0.004 ) ) )
	return res


def tail( x, i, mx ):
	"""where the take has died away: 30 dB under its peak (or the longest length)"""
	e = env( x[ i:i + int( mx * SR ) ], 150 )
	pk = e.max(); end = len( e )
	for j in range( int( 0.02 * SR ), len( e ) ):
		if e[ j ] < pk - 42: end = j; break
	return i + max( int( 0.05 * SR ), end )


def steady( x, L, win ):
	a, b = ( int( win[ 0 ] * SR ), int( win[ 1 ] * SR ) ) if win else ( 0, len( x ) )
	n = int( L * SR )
	if b - a <= n: return a / SR, min( b, len( x ) ) / SR
	e = env( x, 200 )[ ::int( SR * 0.1 ) ]
	best, bt = 1e9, a
	for s in range( a, b - n, int( SR ) ):
		seg = e[ s // int( SR * 0.1 ):( s + n ) // int( SR * 0.1 ) ]
		sc = np.std( seg ) + 0.3 * max( 0, seg.max() - np.median( seg ) - 12 )
		if sc < best: best, bt = sc, s
	return bt / SR, ( bt + n ) / SR


if __name__ == '__main__':
	sources = jload( os.path.join( HERE, 'sources.json' ), {} )
	fx = jload( os.path.join( HERE, 'fx.json' ) )
	keep = { k: v for k, v in fx.items() if k.startswith( '_' ) or k in ( 'gravel', 'treefall', 'shift' ) }
	out = dict( keep )
	for g, lst in { **SHOTS, **{ g: [] for g in CUTS if g not in SHOTS } }.items():
		n = 0
		for src, k, mx, win, gap in lst:
			x = source( src, sources ); P = int( 0.08 * SR )
			x = np.concatenate( [ np.zeros( P ), x ] )  # room before a take that starts with the file
			w2 = ( win[ 0 ] + 0.08, win[ 1 ] + 0.08 ) if win else None
			for i in onsets( x, k, w2, gap ):
				j = max( tail( x, i, mx ), i + int( MINLEN.get( g, 0 ) * SR ) ); i = max( P, i )
				out[ f'{g}{n}' ] = dict( src=src, t0=round( ( i - P ) / SR, 3 ), t1=round( ( j - P ) / SR, 3 ), fade=round( min( 0.3, ( j - i ) / SR * 0.35 ), 3 ), gain=0.9 ); n += 1
		for src, a, b in CUTS.get( g, [] ): out[ f'{g}{n}' ] = dict( src=src, t0=a, t1=b, fade=0.25, gain=0.9 ); n += 1
		print( g, n )
	for name, ( src, L, win ) in { **LOOPS, **AMB }.items():
		x = source( src, sources )
		t0, t1 = steady( x, L, win )
		out[ name ] = dict( src=src, t0=round( t0, 2 ), t1=round( t1, 2 ), loop=True, gain=0.8 if name.startswith( 'amb' ) else 0.85 )
		if name.startswith( 'amb' ): out[ name ][ 'sprite' ] = 'amb'
		print( name, out[ name ][ 't0' ], out[ name ][ 't1' ] )
	json.dump( out, open( os.path.join( HERE, 'fx.json' ), 'w' ), indent=1 )
