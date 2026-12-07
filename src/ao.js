import * as THREE from 'three';

// ---------- grounding: a soft dark band where a building meets the ground ----------
// The noon sun casts short shadows, so walls looked as if they stood on the street instead of in it. Every building's
// footprint edge gets a band on the ground outside it, dark at the wall and fading out over AO_W metres (an ambient
// occlusion baked when the chunk loads: nothing per frame, one draw call a chunk, two triangles a wall edge). It is drawn
// over the ground, the streets and the pavements alike, after them, and fades out with distance like the fog.
const AO_W = 1.7;
export const AO = { k: { value: 0.36 }, far: { value: 300 } };
const aoMaterial = new THREE.ShaderMaterial( {
	uniforms: { uK: AO.k, uFar: AO.far },
	vertexShader: `attribute float aO; varying float vO; varying float vD;
		void main() { vO = aO; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vD = - mv.z; gl_Position = projectionMatrix * mv; }`,
	fragmentShader: `uniform float uK; uniform float uFar; varying float vO; varying float vD;
		void main() { float a = vO * vO * ( 3.0 - 2.0 * vO ); a *= uK * ( 1.0 - smoothstep( uFar * 0.55, uFar, vD ) ); if ( a < 0.004 ) discard; gl_FragColor = vec4( 0.0, 0.0, 0.0, a ); }`,
	transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 6, polygonOffsetUnits: - 16,
} );

// P: building positions, BT: [ base, top ] per vertex, I: triangles; ground( x, z ) the drawn ground's height
export function aoSkirt( P, BT, I, ground ) {

	const key = i => Math.round( P[ i * 3 ] * 20 ) * 1048576 + Math.round( P[ i * 3 + 2 ] * 20 ); // 5 cm grid, one number (game x, z stay under 26 km)
	const bld = new Map(); // building ( base, top ) -> edges [ ax, az, bx, bz, ay ]
	const seen = new Map(); // undirected edge key -> count (two buildings sharing a wall: no band there)
	// The walls' feet follow the terrain (a building on a slope has no one base height): a wall's bottom edge is the edge of a
	// wall triangle (upright: flat in plan) whose two ends are the lowest points the building has at those two places.
	const low = new Map();
	for ( let i = 0; i < P.length / 3; i ++ ) { const k = key( i ), y = low.get( k ); if ( y === undefined || P[ i * 3 + 1 ] < y ) low.set( k, P[ i * 3 + 1 ] ); }
	for ( let t = 0; t < I.length; t += 3 ) {

		const v = [ I[ t ], I[ t + 1 ], I[ t + 2 ] ];
		const b = BT[ v[ 0 ] * 2 ];
		if ( b < - 500 ) continue; // passage ceilings and walls
		const top = BT[ v[ 0 ] * 2 + 1 ];
		const x0 = P[ v[ 0 ] * 3 ], z0 = P[ v[ 0 ] * 3 + 2 ];
		const ux = P[ v[ 1 ] * 3 ] - x0, uz = P[ v[ 1 ] * 3 + 2 ] - z0, wx = P[ v[ 2 ] * 3 ] - x0, wz = P[ v[ 2 ] * 3 + 2 ] - z0;
		if ( Math.abs( ux * wz - uz * wx ) > 0.02 * ( Math.hypot( ux, uz ) + Math.hypot( wx, wz ) + 0.1 ) ) continue; // not upright
		const foot = v.filter( i => P[ i * 3 + 1 ] - low.get( key( i ) ) < 0.06 );
		if ( foot.length !== 2 ) continue;
		const [ a, c ] = foot;
		const ka = key( a ), kc = key( c );
		if ( ka === kc ) continue;
		const ax = P[ a * 3 ], az = P[ a * 3 + 2 ], cx = P[ c * 3 ], cz = P[ c * 3 + 2 ];
		if ( Math.hypot( cx - ax, cz - az ) < 0.25 ) continue;
		const ek = ka < kc ? ka + '|' + kc : kc + '|' + ka;
		const bk = b + ',' + top;
		const e = seen.get( ek );
		if ( e ) { if ( e.bk !== bk ) e.n ++; continue; } // the same wall foot twice in one building is one edge
		const rec = { n: 1, bk, d: [ ax, az, cx, cz, P[ a * 3 + 1 ], ka, kc, P[ c * 3 + 1 ] ] };
		seen.set( ek, rec );
		let L = bld.get( bk ); if ( ! L ) bld.set( bk, L = [] );
		L.push( rec );

	}

	const pos = [], occ = [], idx = [];
	for ( const L of bld.values() ) {

		// a wall standing on a roof terrace or a canopy (its foot well above the ground) gets no band: it would hang down the facade
		const E = L.filter( r => r.n === 1 && r.d[ 4 ] < ground( r.d[ 0 ], r.d[ 1 ] ) + 0.9 && r.d[ 7 ] < ground( r.d[ 2 ], r.d[ 3 ] ) + 0.9 ).map( r => r.d );
		if ( ! E.length ) continue;
		// outward side of each edge: a point 0.3 m off its middle inside the footprint (ray crossings over the building's edges)?
		const inside = ( x, z ) => { let k = false; for ( const [ ax, az, bx, bz ] of E ) if ( ( az > z ) !== ( bz > z ) && x < ( bx - ax ) * ( z - az ) / ( bz - az ) + ax ) k = ! k; return k; };
		const nrm = new Map(); // vertex key -> summed outward normals
		const out = E.map( ( [ ax, az, bx, bz ] ) => {

			const L2 = Math.hypot( bx - ax, bz - az ); let nx = ( bz - az ) / L2, nz = - ( bx - ax ) / L2;
			if ( inside( ( ax + bx ) / 2 + nx * 0.3, ( az + bz ) / 2 + nz * 0.3 ) ) { nx = - nx; nz = - nz; }
			return [ nx, nz ];

		} );
		E.forEach( ( e, i ) => {

			for ( const k of [ e[ 5 ], e[ 6 ] ] ) { const s = nrm.get( k ) || [ 0, 0 ]; s[ 0 ] += out[ i ][ 0 ]; s[ 1 ] += out[ i ][ 1 ]; nrm.set( k, s ); }

		} );
		const vi = new Map(); // vertex key -> [ inner index, outer index ]
		const vert = ( k, x, z, b, n0 ) => {

			let r = vi.get( k ); if ( r ) return r;
			let [ mx, mz ] = nrm.get( k ); const ml = Math.hypot( mx, mz );
			if ( ml < 1e-3 ) { mx = n0[ 0 ]; mz = n0[ 1 ]; } else { mx /= ml; mz /= ml; }
			const s = AO_W / Math.max( 0.4, mx * n0[ 0 ] + mz * n0[ 1 ] ); // mitred: the band keeps its width round a corner
			const ox = x + mx * s, oz = z + mz * s;
			const n = pos.length / 3;
			pos.push( x, Math.max( b, ground( x, z ) ), z, ox, Math.max( b - 0.3, ground( ox, oz ) ), oz );
			occ.push( 1, 0 );
			vi.set( k, r = [ n, n + 1 ] );
			return r;

		};
		E.forEach( ( [ ax, az, bx, bz, ya, ka, kb, yb ], i ) => {

			const A = vert( ka, ax, az, ya, out[ i ] ), B = vert( kb, bx, bz, yb, out[ i ] );
			idx.push( A[ 0 ], B[ 0 ], B[ 1 ], A[ 0 ], B[ 1 ], A[ 1 ] );

		} );

	}

	if ( ! idx.length ) return null;
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.BufferAttribute( Float32Array.from( pos ), 3 ) );
	g.setAttribute( 'aO', new THREE.BufferAttribute( Float32Array.from( occ ), 1 ) );
	g.setIndex( pos.length / 3 > 65535 ? new THREE.BufferAttribute( Uint32Array.from( idx ), 1 ) : new THREE.BufferAttribute( Uint16Array.from( idx ), 1 ) );
	g.computeBoundingSphere();
	const m = new THREE.Mesh( g, aoMaterial );
	m.renderOrder = 5; // after the ground and the streets, before the parked cars' patches
	return m;

}

