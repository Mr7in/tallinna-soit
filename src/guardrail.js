import * as THREE from 'three';

// Crash barriers that give (Martin, 7 Dec 2026: the W-beam along the big roads was rock hard and the car got stuck on it; it
// should dent where the car hits it and take the speed off). A run of rail is a W-beam ribbon on posts every 2 m, laid on
// stations 0.5 m apart. Every station can be pushed back along the ground (`dent`, metres, signed along the run's left normal);
// a hit pushes a bell of stations back by how hard the car came in, the mesh's vertices follow their station, and the car
// loses part of its speed into the steel instead of bouncing off a wall. The car meets the rail as a line (the beam as it is
// now), not as a row of posts: a car sliding along it slides, it does not catch on every post.
//   const R = new Rails(); const mesh = R.build( runs, ground, material ); world.railHit = ( c, cp, vel ) => R.hit( c, cp, vel );

const STEP = 0.5, CELL = 8, MAXD = 0.75, RAD = 0.62;
// the W-beam's cross section: ( out from the post line, height ) front face; the back is the same moved 3 mm
const PROF = [ [ 0.0, 0.44 ], [ 0.07, 0.48 ], [ 0.08, 0.53 ], [ 0.03, 0.6 ], [ 0.08, 0.67 ], [ 0.07, 0.72 ], [ 0.0, 0.76 ] ];

export class Rails {

	constructor() { this.cells = new Map(); this.runs = []; this.dirty = new Set(); }

	// runs: [ [ x, z, x, z, ... ] ], ground( x, z ) -> y. Returns one mesh for all of them (vertex colours), or null.
	build( runs, ground, mat ) {

		const pos = [], col = [], idx = [], sta = [], wgt = [];
		const galv = new THREE.Color( 0xb6bbc1 ), dark = new THREE.Color( 0x8d9197 ), back = new THREE.Color( 0x9fa4aa );
		const mine = [];
		for ( const l of runs ) {

			// stations every 0.5 m along the run
			const S = [];
			for ( let i = 0; i + 3 < l.length; i += 2 ) {

				const ax = l[ i ], az = l[ i + 1 ], bx = l[ i + 2 ], bz = l[ i + 3 ], d = Math.hypot( bx - ax, bz - az );
				if ( d < 0.05 ) continue;
				const m = Math.max( 1, Math.round( d / STEP ) );
				for ( let q = S.length ? 1 : 0; q <= m; q ++ ) S.push( [ ax + ( bx - ax ) * q / m, az + ( bz - az ) * q / m ] );

			}

			if ( S.length < 2 ) continue;
			const n = S.length, P = new Float32Array( n * 3 ), N = new Float32Array( n * 2 );
			for ( let k = 0; k < n; k ++ ) {

				const a = S[ Math.max( 0, k - 1 ) ], b = S[ Math.min( n - 1, k + 1 ) ], dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ], l2 = Math.hypot( dx, dz ) || 1;
				P[ k * 3 ] = S[ k ][ 0 ]; P[ k * 3 + 2 ] = S[ k ][ 1 ]; P[ k * 3 + 1 ] = ground( S[ k ][ 0 ], S[ k ][ 1 ] );
				N[ k * 2 ] = - dz / l2; N[ k * 2 + 1 ] = dx / l2; // left of the run's direction

			}

			// the ground under a verge is lumpy at half a metre: the beam follows a smoothed line (about 8 m), as real rail does
			for ( let pass = 0; pass < 3; pass ++ ) {

				const Y = new Float32Array( n ); for ( let k = 0; k < n; k ++ ) Y[ k ] = P[ k * 3 + 1 ];
				for ( let k = 0; k < n; k ++ ) { let t = 0, m = 0; for ( let q = Math.max( 0, k - 8 ); q <= Math.min( n - 1, k + 8 ); q ++ ) { t += Y[ q ]; m ++; } P[ k * 3 + 1 ] = t / m; }

			}

			const run = { P, N, n, dent: new Float32Array( n ), v0: 0, nv: 0, base: null, mesh: null };
			run.v0 = pos.length / 3;
			// the beam: both faces of the profile, a quad strip per profile edge between neighbouring stations
			const np = PROF.length, face = ( side ) => {

				const o = pos.length / 3;
				for ( let k = 0; k < n; k ++ ) for ( let p = 0; p < np; p ++ ) {

					const [ u, h ] = PROF[ p ], uu = side > 0 ? u : u - 0.003;
					pos.push( P[ k * 3 ] + N[ k * 2 ] * uu * side, P[ k * 3 + 1 ] + h, P[ k * 3 + 2 ] + N[ k * 2 + 1 ] * uu * side );
					const c = side > 0 ? galv : back; col.push( c.r, c.g, c.b ); sta.push( k ); wgt.push( 1 );

				}

				for ( let k = 0; k + 1 < n; k ++ ) for ( let p = 0; p + 1 < np; p ++ ) {

					const a = o + k * np + p, b = a + np;
					if ( side > 0 ) idx.push( a, b, a + 1, b, b + 1, a + 1 ); else idx.push( a, a + 1, b, b, a + 1, b + 1 );

				}

			};
			face( 1 ); face( - 1 );
			// posts every 2 m (every 4th station): a box whose top follows the beam and whose foot stays put
			for ( let k = 0; k < n; k += 4 ) {

				const o = pos.length / 3, tx = - N[ k * 2 + 1 ], tz = N[ k * 2 ], cx = P[ k * 3 ] - N[ k * 2 ] * 0.1, cz = P[ k * 3 + 2 ] - N[ k * 2 + 1 ] * 0.1, y = P[ k * 3 + 1 ];
				const corner = ( a, b ) => [ cx + tx * a + N[ k * 2 ] * b, cz + tz * a + N[ k * 2 + 1 ] * b ];
				const C4 = [ corner( - 0.05, - 0.06 ), corner( 0.05, - 0.06 ), corner( 0.05, 0.06 ), corner( - 0.05, 0.06 ) ];
				for ( const [ h, w ] of [ [ - 0.5, 0 ], [ 0.72, 1 ] ] ) for ( const q of C4 ) { pos.push( q[ 0 ], y + h, q[ 1 ] ); col.push( dark.r, dark.g, dark.b ); sta.push( k ); wgt.push( w ); }
				for ( let s = 0; s < 4; s ++ ) { const a = o + s, b = o + ( s + 1 ) % 4; idx.push( a, b, a + 4, b, b + 4, a + 4 ); }
				idx.push( o + 4, o + 5, o + 6, o + 4, o + 6, o + 7 );

			}

			run.nv = pos.length / 3 - run.v0;
			mine.push( run );

		}

		if ( ! mine.length ) return null;
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 3 ) );
		g.setIndex( idx ); g.computeVertexNormals();
		const mesh = new THREE.Mesh( g, mat ); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.sh = 1;
		const base = g.attributes.position.array.slice(), st = new Int32Array( sta ), w = new Float32Array( wgt );
		for ( const run of mine ) {

			run.mesh = mesh; run.base = base; run.sta = st; run.w = w;
			this.runs.push( run );
			for ( let k = 0; k + 1 < run.n; k ++ ) {

				const key = Math.floor( run.P[ k * 3 ] / CELL ) + ',' + Math.floor( run.P[ k * 3 + 2 ] / CELL );
				let c = this.cells.get( key ); if ( ! c ) this.cells.set( key, c = [] );
				c.push( run, k );

			}

		}

		return mesh;

	}

	// a car body sphere at c ( radius 0.62 ): the penetration into the beam (0: none), the nearest point of the beam in cp.
	// A hard hit dents the rail and takes speed off `vel` (the car's velocity, changed in place).
	hit( c, cp, vel ) {

		const i0 = Math.floor( ( c.x - 1 ) / CELL ), i1 = Math.floor( ( c.x + 1 ) / CELL ), j0 = Math.floor( ( c.z - 1 ) / CELL ), j1 = Math.floor( ( c.z + 1 ) / CELL );
		let best = 0, br = null, bk = 0, bt = 0, bx = 0, bz = 0;
		for ( let i = i0; i <= i1; i ++ ) for ( let j = j0; j <= j1; j ++ ) {

			const L = this.cells.get( i + ',' + j );
			if ( ! L ) continue;
			for ( let q = 0; q < L.length; q += 2 ) {

				const r = L[ q ], k = L[ q + 1 ], P = r.P, N = r.N, D = r.dent;
				const y = P[ k * 3 + 1 ];
				if ( c.y < y - 0.1 || c.y > y + 1.35 ) continue;
				const ax = P[ k * 3 ] + N[ k * 2 ] * D[ k ], az = P[ k * 3 + 2 ] + N[ k * 2 + 1 ] * D[ k ];
				const bx_ = P[ k * 3 + 3 ] + N[ k * 2 + 2 ] * D[ k + 1 ], bz_ = P[ k * 3 + 5 ] + N[ k * 2 + 3 ] * D[ k + 1 ];
				const dx = bx_ - ax, dz = bz_ - az, l2 = dx * dx + dz * dz || 1;
				const t = Math.max( 0, Math.min( 1, ( ( c.x - ax ) * dx + ( c.z - az ) * dz ) / l2 ) );
				const px = ax + dx * t, pz = az + dz * t, d = Math.hypot( c.x - px, c.z - pz ), pen = RAD - d;
				if ( pen > best ) { best = pen; br = r; bk = k; bt = t; bx = px; bz = pz; }

			}

		}

		if ( ! br ) return 0;
		cp.set( bx, c.y, bz );
		const d = Math.hypot( c.x - bx, c.z - bz ) || 1, nx = ( c.x - bx ) / d, nz = ( c.z - bz ) / d;
		const vn = vel.x * nx + vel.z * nz; // < 0: coming in
		if ( vn < - 1.5 ) {

			// how deep the steel goes: about 3 cm per m/s square to the rail, at most MAXD; a bell 3 m either side
			const want = Math.min( MAXD, ( - vn - 1 ) * 0.03 ), k0 = bk + bt, R = br;
			let grew = 0;
			for ( let k = Math.max( 0, Math.floor( k0 - 7 ) ); k <= Math.min( R.n - 1, Math.ceil( k0 + 7 ) ); k ++ ) {

				const g = Math.exp( - ( ( ( k - k0 ) * STEP ) ** 2 ) / ( 2 * 1.1 * 1.1 ) ), side = - ( nx * R.N[ k * 2 ] + nz * R.N[ k * 2 + 1 ] ); // the push goes away from the car
				const now = R.dent[ k ], to = side * want * g;
				if ( Math.abs( to ) > Math.abs( now ) && Math.sign( to ) !== - Math.sign( now ) ) { grew = Math.max( grew, Math.abs( to ) - Math.abs( now ) ); R.dent[ k ] = to; }

			}

			if ( grew > 0.004 ) {

				this.dirty.add( R );
				// the work done bending the steel: part of the speed across the rail and a little along it
				const take = Math.min( 0.55, grew * 2.2 + 0.08 ), vt = { x: vel.x - vn * nx, z: vel.z - vn * nz };
				vel.x += - vn * nx * take - vt.x * take * 0.18; vel.z += - vn * nz * take - vt.z * take * 0.18;

			}

		}

		// the beam where it is now
		const ax = br.P[ bk * 3 ] + br.N[ bk * 2 ] * br.dent[ bk ], az = br.P[ bk * 3 + 2 ] + br.N[ bk * 2 + 1 ] * br.dent[ bk ];
		const ex = br.P[ bk * 3 + 3 ] + br.N[ bk * 2 + 2 ] * br.dent[ bk + 1 ], ez = br.P[ bk * 3 + 5 ] + br.N[ bk * 2 + 3 ] * br.dent[ bk + 1 ];
		cp.set( ax + ( ex - ax ) * bt, c.y, az + ( ez - az ) * bt );
		return Math.max( 0, RAD - Math.hypot( c.x - cp.x, c.z - cp.z ) );

	}

	// move the dented runs' vertices (once a frame)
	flush() {

		for ( const r of this.dirty ) {

			const A = r.mesh.geometry.attributes.position, a = A.array, B = r.base;
			for ( let v = r.v0; v < r.v0 + r.nv; v ++ ) {

				const k = r.sta[ v ], d = r.dent[ k ] * r.w[ v ];
				a[ v * 3 ] = B[ v * 3 ] + r.N[ k * 2 ] * d; a[ v * 3 + 2 ] = B[ v * 3 + 2 ] + r.N[ k * 2 + 1 ] * d;
				// a deep dent also drops the beam a little and twists it down
				a[ v * 3 + 1 ] = B[ v * 3 + 1 ] - Math.abs( d ) * 0.12;

			}

			A.needsUpdate = true;

		}

		this.dirty.clear();

	}

}
