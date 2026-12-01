// The play area: a polygon around Tallinn and the towns next to it (scripts/area.json, [ E, N ] in metres).
// The same file tells the map build what to keep, so the wall and the data always agree.
import AREA_EN from '../scripts/area.json';
import { ORIGIN_E, ORIGIN_N } from './world.js';

export { AREA_EN };
export const AREA = AREA_EN.map( ( [ e, n ] ) => [ e - ORIGIN_E, - ( n - ORIGIN_N ) ] ); // world x, z

// where a point stands: inside or not, the distance to the border (m), the nearest border point
// and the unit direction from that point into the area
export function areaAt( x, z, out = {} ) {

	let inside = false, d2 = Infinity, px = 0, pz = 0;
	for ( let i = 0, j = AREA.length - 1; i < AREA.length; j = i ++ ) {

		const ax = AREA[ i ][ 0 ], az = AREA[ i ][ 1 ], bx = AREA[ j ][ 0 ], bz = AREA[ j ][ 1 ];
		if ( ( az > z ) !== ( bz > z ) && x < ( bx - ax ) * ( z - az ) / ( bz - az ) + ax ) inside = ! inside;
		const dx = bx - ax, dz = bz - az, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz ) ) );
		const qx = ax + dx * t, qz = az + dz * t, q2 = ( x - qx ) ** 2 + ( z - qz ) ** 2;
		if ( q2 < d2 ) { d2 = q2; px = qx; pz = qz; }

	}

	const d = Math.sqrt( d2 ), s = ( inside ? 1 : - 1 ) / ( d || 1 );
	out.inside = inside; out.d = d; out.px = px; out.pz = pz;
	out.nx = ( x - px ) * s; out.nz = ( z - pz ) * s; // points into the area
	return out;

}

export function inArea( x, z ) { return areaAt( x, z, TMP ).inside; }
const TMP = {};

// the wall: one tall panel per border edge; `u` runs along the border in metres (for the grid drawn on it)
export function wallGeometry( THREE, height ) {

	const pos = [], us = [], idx = [];
	let u = 0;
	for ( let i = 0; i < AREA.length; i ++ ) {

		const a = AREA[ i ], b = AREA[ ( i + 1 ) % AREA.length ], len = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), k = pos.length / 3;
		pos.push( a[ 0 ], - height / 2, a[ 1 ], b[ 0 ], - height / 2, b[ 1 ], b[ 0 ], height / 2, b[ 1 ], a[ 0 ], height / 2, a[ 1 ] );
		us.push( u, u + len, u + len, u );
		idx.push( k, k + 1, k + 2, k, k + 2, k + 3 );
		u += len;

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'u', new THREE.Float32BufferAttribute( us, 1 ) );
	g.setIndex( idx );
	return g;

}
