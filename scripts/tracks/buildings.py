# Building footprints from the published map (public/city/pk_c_*.bin, the 'CIT2' building meshes of prepare-city.mjs), so
# dress.py never stands a tyre wall, fence, board or post inside a house (Tondiringid: a tyre wall ran into one).
# A 1 m cell is a building when it lies under a roof: a triangle whose corners all stand 2 m or more above the building's base.
#   import buildings; B = buildings.Mask( 'public/city', box ); B.at( x, z )      (game metres: x = E - 542000, z = 6589000 - N)
import glob, os, struct, math
import numpy as np
OE, ON = 542000, 6589000

class Mask:
	def __init__( self, city, box ): # box: x0, z0, x1, z1 in game metres
		import json
		M = json.load( open( os.path.join( city, 'manifest.json' ) ) ); gE, gN, CH = M[ 'gridE' ], M[ 'gridN' ], M[ 'chunk' ]
		x0, z0, x1, z1 = box
		self.x0 = math.floor( x0 ); self.z0 = math.floor( z0 )
		self.w = int( math.ceil( x1 ) - self.x0 ) + 1; self.h = int( math.ceil( z1 ) - self.z0 ) + 1
		self.m = np.zeros( ( self.h, self.w ), bool )
		e0, e1 = x0 + OE, x1 + OE; n0, n1 = ON - z1, ON - z0
		for f in glob.glob( os.path.join( city, 'pk_c_*.bin' ) ):
			px, py = map( int, os.path.basename( f )[ 5:-4 ].split( '_' ) )
			if gE + ( px + 1 ) * 4 * CH < e0 or gE + px * 4 * CH > e1 or gN + ( py + 1 ) * 4 * CH < n0 or gN + py * 4 * CH > n1: continue
			buf = open( f, 'rb' ).read(); magic, cnt = struct.unpack_from( '<ii', buf, 0 )
			for k in range( cnt ):
				cx, cy, off, ln = struct.unpack_from( '<iiii', buf, 8 + k * 16 )
				ce, cn = gE + cx * CH, gN + cy * CH
				if ce + CH < e0 or ce > e1 or cn + CH < n0 or cn > n1: continue
				self._chunk( buf[ off:off + ln ], ce, cn )
	def _chunk( self, b, ce, cn ):
		mg, n, ni, wide = struct.unpack_from( '<IIII', b, 0 )
		if mg != 0x32544943: return
		o = 16; npq = n * 3 + ( n * 3 ) % 2
		pq = np.frombuffer( b, '<i2', npq, o )[ : n * 3 ].reshape( n, 3 ).astype( float ) / 10; o += npq * 2
		aq = np.frombuffer( b, '<i2', n * 2, o ).reshape( n, 2 ).astype( float ) / 10; o += n * 4
		idx = np.frombuffer( b, '<u4' if wide else '<u2', ni, o ).reshape( -1, 3 )
		X = pq[ :, 0 ] + ce - OE; Z = ON - ( pq[ :, 2 ] + cn ); up = pq[ :, 1 ] - aq[ :, 0 ] >= 2.0
		for t in idx:
			if not ( up[ t[ 0 ] ] and up[ t[ 1 ] ] and up[ t[ 2 ] ] ): continue
			self._tri( X[ t ], Z[ t ] )
	def _tri( self, xs, zs ):
		i0 = max( 0, int( math.floor( xs.min() ) ) - self.x0 ); i1 = min( self.w - 1, int( math.ceil( xs.max() ) ) - self.x0 )
		j0 = max( 0, int( math.floor( zs.min() ) ) - self.z0 ); j1 = min( self.h - 1, int( math.ceil( zs.max() ) ) - self.z0 )
		if i1 < i0 or j1 < j0: return
		gx, gz = np.meshgrid( np.arange( i0, i1 + 1 ) + self.x0 + 0.5, np.arange( j0, j1 + 1 ) + self.z0 + 0.5 )
		( ax, bx, cx ), ( az, bz, cz ) = xs, zs
		d = ( bz - cz ) * ( ax - cx ) + ( cx - bx ) * ( az - cz )
		if abs( d ) < 1e-6: return
		l1 = ( ( bz - cz ) * ( gx - cx ) + ( cx - bx ) * ( gz - cz ) ) / d; l2 = ( ( cz - az ) * ( gx - cx ) + ( ax - cx ) * ( gz - cz ) ) / d
		inside = ( l1 >= -0.05 ) & ( l2 >= -0.05 ) & ( 1 - l1 - l2 >= -0.05 )
		self.m[ j0:j1 + 1, i0:i1 + 1 ] |= inside
	def at( self, x, z, pad = 0.0 ):
		r = int( math.ceil( pad ) )
		i = int( math.floor( x ) ) - self.x0; j = int( math.floor( z ) ) - self.z0
		if i < -r or j < -r or i >= self.w + r or j >= self.h + r: return False
		return bool( self.m[ max( 0, j - r ):max( 0, j + r + 1 ), max( 0, i - r ):max( 0, i + r + 1 ) ].any() )
