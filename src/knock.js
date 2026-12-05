import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Trackside things a car knocks flat instead of stopping dead against them (Martin, 5 Dec 2026: advertising boards, marshal
// huts and flag poles must go down; grandstands and tents may stop the car). The things stay merged into a few meshes: each
// one remembers which vertices are its own (`parts`), and falling turns just those about its foot.
//   const B = new Batch(); const it = item( x, y, z ); B.add( geometry, it ); ... scene.add( B.mesh( material ) );
//   post = { solid: false, r: 0.12 (under 0.27: goes down from 5 km/h), fell: ( dx, dz ) => fall( it, dx, dz ), item: it }
// world.treesNear must leave out posts whose item has fallen. `tickKnock( dt )` once a frame.

export class Batch {

	constructor() { this.g = []; this.n = 0; this.m = null; }

	add( geo, it = null ) {

		const c = geo.attributes.position.count;
		if ( it ) it.parts.push( [ this, this.n, c ] );
		this.g.push( geo ); this.n += c;

	}

	mesh( mat ) {

		if ( ! this.g.length ) return null;
		const geo = mergeGeometries( this.g ); this.g = null;
		this.m = new THREE.Mesh( geo, mat ); this.m.frustumCulled = false; // parts move: the bounds would be stale
		return this.m;

	}

}

// `flat`: the direction ( x, z ) a board faces: it falls onto its face or its back, whichever the push is nearer to
export function item( x, y, z, flat = null ) { return { x, y, z, flat, parts: [], fallen: false, t: 0, src: null, ax: 0, az: 0, posts: [] }; }

const ACTIVE = new Set();

export function fall( it, dx, dz ) {

	if ( it.fallen ) return;
	it.fallen = true; it.t = 0;
	if ( it.flat ) { const s = it.flat[ 0 ] * dx + it.flat[ 1 ] * dz < 0 ? - 1 : 1; dx = it.flat[ 0 ] * s; dz = it.flat[ 1 ] * s; }
	const l = Math.hypot( dx, dz ) || 1; it.dx = dx / l; it.dz = dz / l;
	it.src = it.parts.map( ( [ b, s, c ] ) => {

		const g = b.m.geometry, p = g.attributes.position.array.slice( s * 3, ( s + c ) * 3 ), n = g.attributes.normal ? g.attributes.normal.array.slice( s * 3, ( s + c ) * 3 ) : null;
		const fl = g.attributes.fl; if ( fl ) { for ( let k = s; k < s + c; k ++ ) fl.setX( k, 0 ); fl.needsUpdate = true; } // a flag on the ground does not fly
		return [ p, n ];

	} );
	ACTIVE.add( it );

}

function pose( it, ang ) {

	// turn about the horizontal axis through the foot, square to the fall direction: the top goes the way of ( dx, dz )
	const c = Math.cos( ang ), s = Math.sin( ang ), dx = it.dx, dz = it.dz;
	it.parts.forEach( ( [ b, st, cnt ], q ) => {

		const g = b.m.geometry, P = g.attributes.position, N = g.attributes.normal, [ p0, n0 ] = it.src[ q ];
		for ( let k = 0; k < cnt; k ++ ) {

			const x = p0[ k * 3 ] - it.x, y = p0[ k * 3 + 1 ] - it.y, z = p0[ k * 3 + 2 ] - it.z;
			const a = x * dx + z * dz, lx = x - a * dx, lz = z - a * dz; // along the fall, and what is left across it
			const a2 = a * c + y * s, y2 = - a * s + y * c;
			P.setXYZ( st + k, it.x + lx + a2 * dx, it.y + y2 + 0.04 * Math.min( 1, ang ), it.z + lz + a2 * dz );
			if ( N && n0 ) { const nx = n0[ k * 3 ], ny = n0[ k * 3 + 1 ], nz = n0[ k * 3 + 2 ], na = nx * dx + nz * dz; N.setXYZ( st + k, nx - na * dx + ( na * c + ny * s ) * dx, - na * s + ny * c, nz - na * dz + ( na * c + ny * s ) * dz ); }

		}

		P.needsUpdate = true; if ( N ) N.needsUpdate = true;

	} );

}

export function tickKnock( dt ) {

	for ( const it of ACTIVE ) {

		it.t += dt;
		// falls like a thing does: slowly at first, then fast, one small bounce
		const T = 0.55, u = Math.min( 1, it.t / T ), END = Math.PI / 2 - 0.035;
		let ang = END * u * u;
		if ( it.t > T ) { const v = Math.min( 1, ( it.t - T ) / 0.3 ); ang = END - Math.sin( v * Math.PI ) * 0.07 * ( 1 - v ); if ( v >= 1 ) { ACTIVE.delete( it ); it.src0 = null; } }
		pose( it, ang );
		if ( ! ACTIVE.has( it ) ) it.src = null;

	}

}
