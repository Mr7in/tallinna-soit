// Vertical walls the terrain cannot show: retaining walls, bastions, quarry faces, cliffs (Martin, 8 Dec 2026: "there is no
// gentle hill here but a vertical wall", the car park under the Ingeri bastion on Komandandi tee). The game's ground is a
// terrain model smoothed over about 15 m, so a wall of 8 m was a bank 30 m wide with the car park at its foot tilted up it.
// scripts/walls/find-walls.py finds every such step on the 1 m lidar terrain, scripts/walls/build-walls.py works out how far
// the smoothed terrain is off on each side of it; public/walls/index.json + w_<Ekm>_<Nkm>.json hold, per 250 m street chunk,
//   s: wall segments [ ax, az, bx, bz, flags ] (game metres; the high ground lies where ( px - ax ) * dz - ( pz - az ) * dx > 0;
//      flags: 1 limestone (else concrete), 2 a natural face: no parapet, the car can go over the edge)
//   m: [ x, z, to x, to z, ... ] points of the map's car roads that lie on a wall line, and where they belong
//   c: the correction raster, rows [ j, i0, v, dv, ... ] in centimetres (row j from the south, cells from i0, differences)
// roads.js adds the correction to the terrain under everything in the chunk (the streets' own heights too), so the ground is
// right on both sides; this file cuts the 5 m ground mesh away beside a wall, lays a 1 m ground there that breaks along the
// wall line, stands the wall face between the two levels and makes it solid.
import * as THREE from 'three';

const packs = new Map();
let index = null;
const N = 250, NE = 252;

const loadIndex = () => index || ( index = fetch( './walls/index.json' ).then( r => r.ok ? r.json() : {} ).then( I => ( { set: new Set( I.packs || [] ), bare: I.bare || [] } ) ).catch( () => ( { set: new Set(), bare: [] } ) ) );

// chunk keys ("cx_cy") that hold walls but no street: the streets layer loads them all the same
export const wallBare = () => loadIndex().then( I => I.bare );

// the chunk's walls, or null when it has none
export async function wallsFor( e0, n0 ) {

	const I = ( await loadIndex() ).set;
	const id = `w_${Math.floor( e0 / 1000 )}_${Math.floor( n0 / 1000 )}`;
	if ( ! I.has( id ) ) return null;
	let p = packs.get( id );
	if ( ! p ) {

		p = fetch( `./walls/${id}.json` ).then( r => r.ok ? r.json() : null ).catch( () => null );
		packs.set( id, p );
		if ( packs.size > 24 ) packs.delete( packs.keys().next().value );

	}

	const P = await p;
	return P && P[ `${e0}_${n0}` ] || null;

}

// do the segments p -> q and a -> b cross (properly: touching ends do not count)
function crosses( px, pz, qx, qz, ax, az, bx, bz ) {

	const d1 = ( bx - ax ) * ( pz - az ) - ( bz - az ) * ( px - ax ), d2 = ( bx - ax ) * ( qz - az ) - ( bz - az ) * ( qx - ax );
	if ( d1 * d2 >= 0 ) return false;
	const d3 = ( qx - px ) * ( az - pz ) - ( qz - pz ) * ( ax - px ), d4 = ( qx - px ) * ( bz - pz ) - ( qz - pz ) * ( bx - px );
	return d3 * d4 < 0;

}

// the chunk's wall data made ready: C (metres, 250 x 250, row 0 south), S (5 numbers a segment), per cell the segments
// within 2.3 m of its centre (cl: 0 none, else index + 1 into lists) and a coarse grid of the segments for crossing tests
export function prepWalls( c, wl, ox, oz ) {

	// (the raster comes with one cell of the neighbouring chunks all round: CE, 252 x 252; C is its middle)
	const C = new Float32Array( N * N ), CE = new Float32Array( NE * NE );
	for ( const r of wl.c || [] ) { let v = 0; const b = ( r[ 0 ] + 1 ) * NE + r[ 1 ] + 1; for ( let k = 2; k < r.length; k ++ ) { v += r[ k ]; CE[ b + k - 2 ] = v / 100; } }
	// (a further correction laid over it, same rows: a bridge made longer, its embankment taken out, scripts/bridges/extend-decks.py)
	for ( const r of wl.cx || [] ) { let v = 0; const b = ( r[ 0 ] + 1 ) * NE + r[ 1 ] + 1; for ( let k = 2; k < r.length; k ++ ) { v += r[ k ]; CE[ b + k - 2 ] += v / 100; } }
	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) C[ j * N + i ] = CE[ ( j + 1 ) * NE + i + 1 ];
	const S = Float32Array.from( wl.s || [] ), n = S.length / 5;
	const cl = new Uint16Array( N * N ), lists = [], hash = new Map();
	for ( let s = 0; s < n; s ++ ) {

		const ax = S[ s * 5 ], az = S[ s * 5 + 1 ], bx = S[ s * 5 + 2 ], bz = S[ s * 5 + 3 ], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
		const i0 = Math.max( 0, Math.floor( Math.min( ax, bx ) - ox - 2.8 ) ), i1 = Math.min( N - 1, Math.ceil( Math.max( ax, bx ) - ox + 2.8 ) );
		const j0 = Math.max( 0, Math.floor( oz - Math.max( az, bz ) - 2.8 ) ), j1 = Math.min( N - 1, Math.ceil( oz - Math.min( az, bz ) + 2.8 ) );
		for ( let j = j0; j <= j1; j ++ ) for ( let i = i0; i <= i1; i ++ ) {

			const x = ox + i + 0.5, z = oz - j - 0.5, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) );
			if ( ( ax + dx * t - x ) ** 2 + ( az + dz * t - z ) ** 2 > 5.29 ) continue;
			const k = j * N + i;
			if ( ! cl[ k ] ) { lists.push( [] ); cl[ k ] = lists.length; }
			lists[ cl[ k ] - 1 ].push( s );

		}

		for ( let i = Math.floor( Math.min( ax, bx ) / 8 ); i <= Math.floor( Math.max( ax, bx ) / 8 ); i ++ ) for ( let j = Math.floor( Math.min( az, bz ) / 8 ); j <= Math.floor( Math.max( az, bz ) / 8 ); j ++ ) {

			const k = i * 100003 + j; let L = hash.get( k ); if ( ! L ) hash.set( k, L = [] ); L.push( s );

		}

	}

	let moves = null;
	if ( wl.m && wl.m.length ) { moves = new Map(); for ( let k = 0; k < wl.m.length; k += 4 ) moves.set( Math.round( wl.m[ k ] * 100 ) * 4194304 + Math.round( wl.m[ k + 1 ] * 100 ), [ wl.m[ k + 2 ], wl.m[ k + 3 ] ] ); }
	return { C, CE, S, n, cl, lists, hash, ox, oz, moves };

}

// Bilinear sample of a 1 m raster of the chunk (cell centres at + 0.5) that never mixes the two sides of a wall: only the
// cells whose centre can be seen from the point (no wall segment between) count. Without it the ground beside a wall of
// 8 m was a ramp from its foot to its top in the last metre.
// ext: A is a raster with the neighbours' cells round it (CE), read right up to the chunk's edge.
export function sampleW( T, A, fx, fy, ext = false ) {

	const gx = fx - 0.5, gy = fy - 0.5, lo = ext ? - 1 : 0, M = ext ? NE : N;
	const i0 = Math.max( lo, Math.min( N - 2 - lo, Math.floor( gx ) ) ), j0 = Math.max( lo, Math.min( N - 2 - lo, Math.floor( gy ) ) );
	const ax = Math.max( 0, Math.min( 1, gx - i0 ) ), ay = Math.max( 0, Math.min( 1, gy - j0 ) ), k = ( j0 - lo ) * M + i0 - lo;
	const ci = Math.max( 0, Math.min( N - 1, Math.floor( fx ) ) ), cj = Math.max( 0, Math.min( N - 1, Math.floor( fy ) ) ), li = T.cl[ cj * N + ci ];
	if ( ! li ) return ( A[ k ] * ( 1 - ax ) + A[ k + 1 ] * ax ) * ( 1 - ay ) + ( A[ k + M ] * ( 1 - ax ) + A[ k + M + 1 ] * ax ) * ay;
	const L = T.lists[ li - 1 ], S = T.S, px = T.ox + fx, pz = T.oz - fy;
	const seen = ( i, j ) => {

		const cx = T.ox + i + 0.5, cz = T.oz - j - 0.5;
		for ( let q = 0; q < L.length; q ++ ) { const s = L[ q ] * 5; if ( crosses( px, pz, cx, cz, S[ s ], S[ s + 1 ], S[ s + 2 ], S[ s + 3 ] ) ) return false; }
		return true;

	};

	let s = 0, w = 0;
	if ( ( 1 - ax ) * ( 1 - ay ) > 1e-5 && seen( i0, j0 ) ) { const q = ( 1 - ax ) * ( 1 - ay ); s += A[ k ] * q; w += q; }
	if ( ax * ( 1 - ay ) > 1e-5 && seen( i0 + 1, j0 ) ) { const q = ax * ( 1 - ay ); s += A[ k + 1 ] * q; w += q; }
	if ( ( 1 - ax ) * ay > 1e-5 && seen( i0, j0 + 1 ) ) { const q = ( 1 - ax ) * ay; s += A[ k + M ] * q; w += q; }
	if ( ax * ay > 1e-5 && seen( i0 + 1, j0 + 1 ) ) { const q = ax * ay; s += A[ k + M + 1 ] * q; w += q; }
	if ( w > 1e-4 ) return s / w;
	// none of the four on this side: the nearest cell round the point that is
	let best = 1e9, v = A[ ( cj - lo ) * M + ci - lo ];
	for ( let j = Math.max( 0, cj - 2 ); j <= Math.min( N - 1, cj + 2 ); j ++ ) for ( let i = Math.max( 0, ci - 2 ); i <= Math.min( N - 1, ci + 2 ); i ++ ) {

		const d = ( i + 0.5 - fx ) ** 2 + ( j + 0.5 - fy ) ** 2;
		if ( d < best && seen( i, j ) ) { best = d; v = A[ ( j - lo ) * M + i - lo ]; }

	}

	return v;

}

// Within half a metre of the chunk's edge a raster of its own cells stops short (it holds the edge cell's value there, and
// the neighbour holds its own): what the correction read with the neighbours' cells adds to that, so both chunks give
// the same height on the edge they share. 0 away from the edge.
export function edgeFix( T, fx, fy ) {

	if ( fx > 0.5 && fx < N - 0.5 && fy > 0.5 && fy < N - 0.5 ) return 0;
	return sampleW( T, T.CE, fx, fy, true ) - sampleW( T, T.C, fx, fy );

}

// does a -> b cross a wall of the chunk
export function crossW( T, ax, az, bx, bz ) {

	const S = T.S;
	for ( let i = Math.floor( Math.min( ax, bx ) / 8 ); i <= Math.floor( Math.max( ax, bx ) / 8 ); i ++ ) for ( let j = Math.floor( Math.min( az, bz ) / 8 ); j <= Math.floor( Math.max( az, bz ) / 8 ); j ++ ) {

		const L = T.hash.get( i * 100003 + j );
		if ( L ) for ( let q = 0; q < L.length; q ++ ) { const s = L[ q ] * 5; if ( crosses( ax, az, bx, bz, S[ s ], S[ s + 1 ], S[ s + 2 ], S[ s + 3 ] ) ) return true; }

	}

	return false;

}

// The streets' own heights. Beside a wall the map build laid a street somewhere on the smoothed bank (the aisle at the foot
// of the Ingeri bastion climbed 3 m up it): where the terrain is corrected by 0.6 m or more a ground street takes the
// corrected terrain's height, with less correction it keeps more of its own. Decks and tunnels stay as they are, and the
// correction is zero at bridges (build-walls.py), so the ramps measured there are not touched.
export function liftData( d, T, smoothAt ) {

	if ( d._lift ) return; d._lift = true;
	// first the points of the map's car roads that lie on a wall line or a metre beyond it (a car park aisle along the foot of
	// a bastion): build-walls.py lists where they belong
	if ( T.moves ) {

		const mv = ( A, k ) => { const m = T.moves.get( Math.round( A[ k ] * 100 ) * 4194304 + Math.round( A[ k + 1 ] * 100 ) ); if ( m ) { A[ k ] = m[ 0 ]; A[ k + 1 ] = m[ 1 ]; } };
		for ( const w of d.w || [] ) { const f = w[ 7 ]; for ( let k = 0; k < f.length; k += 2 ) mv( f, k ); }
		const G = d.g || [];
		for ( let k = 0; k < G.length; k += 10 ) { mv( G, k ); mv( G, k + 3 ); }
		for ( const K of [ 'j', 'jc' ] ) { const J = d[ K ] || []; for ( let k = 0; k < J.length; k += 5 ) mv( J, k ); }

	}

	const fix = ( x, z, y ) => {

		const cv = sampleW( T, T.CE, Math.max( - 0.5, Math.min( 250.5, x - T.ox ) ), Math.max( - 0.5, Math.min( 250.5, T.oz - z ) ), true );
		if ( cv === 0 ) return y;
		const t = Math.min( 1, Math.abs( cv ) / 0.6 ), k = t * t * ( 3 - 2 * t );
		return y + k * ( smoothAt( x, z ) + cv - y );

	};

	const L = [];
	for ( const w of d.w || [] ) {

		const f = w[ 7 ], ys = w[ 9 ], n = ys ? ys.length : 0;
		if ( w[ 4 ] || ! ys ) continue;
		for ( let k = 0; k < n; k ++ ) L[ k ] = fix( f[ k * 2 ], f[ k * 2 + 1 ], ys[ k ] ) - ys[ k ];
		// A car road that passes the loose end of a wall: the ground changes level round the end within a few metres, the
		// road must not (a service road by the Väo quarry got a 30 % kink). Along the road the correction changes by 8 cm a
		// metre at most. The piece's two ends stay as they are: other roads meet there, or the neighbouring chunk holds the
		// same point, and all of them must come to the same height; the points between give way.
		if ( w[ 0 ] <= 3 ) for ( let pass = 0; pass < 4; pass ++ ) for ( let q = 1; q < n - 1; q ++ ) {

			const k = pass & 1 ? n - 1 - q : q, p = pass & 1 ? k + 1 : k - 1;
			const g = 0.08 * Math.hypot( f[ p * 2 ] - f[ k * 2 ], f[ p * 2 + 1 ] - f[ k * 2 + 1 ] );
			L[ k ] = Math.max( L[ p ] - g, Math.min( L[ p ] + g, L[ k ] ) );

		}

		for ( let k = 0; k < n; k ++ ) ys[ k ] += L[ k ];

	}

	const G = d.g || [];
	for ( let k = 0; k < G.length; k += 10 ) if ( ! G[ k + 7 ] ) { G[ k + 2 ] = fix( G[ k ], G[ k + 1 ], G[ k + 2 ] ); G[ k + 5 ] = fix( G[ k + 3 ], G[ k + 4 ], G[ k + 5 ] ); }
	for ( const K of [ 'j', 'jc' ] ) { const J = d[ K ] || []; for ( let k = 0; k < J.length; k += 5 ) if ( ! J[ k + 4 ] ) J[ k + 3 ] = fix( J[ k ], J[ k + 1 ], J[ k + 3 ] ); }
	for ( const h of d.jp || [] ) if ( h.length > 4 ) h[ 0 ] = fix( h[ 1 ], h[ 2 ], h[ 0 ] );
	for ( const [ K, st ] of [ [ 'sl', 5 ], [ 'ar', 6 ] ] ) { const A = d[ K ] || []; for ( let k = 0; k < A.length; k += st ) A[ k + 2 ] = fix( A[ k ], A[ k + 1 ], A[ k + 2 ] ); }

}

const BAND = 7.6, OVER = 8.7, EPS = 0.04, PAR = 0.8, SINK = 0.12;

// The picture and the collision of the chunk's walls. A: the chunk's ground offsets as drawn (terrain + A = the ground),
// data: the chunk's ground mask (RGBA, 250 x 250; cells beside a wall are added), skip( k, x, z ): cells some other place
// has cut or laid itself. Returns { any, mesh (the fine ground, null when none), rwb (solid slabs: ax, az, bx, bz, bottom, top) }.
export function* buildWalls( T, ctx ) {

	const { A, data, skip, smoothAt, pae, rwall, mat, tick } = ctx, { S, n, ox, oz } = T;
	const out = { any: false, mesh: null, rwb: [] };
	if ( ! n ) return out;
	const dist = new Float32Array( N * N ).fill( 99 );
	for ( let s = 0; s < n; s ++ ) {

		const ax = S[ s * 5 ], az = S[ s * 5 + 1 ], bx = S[ s * 5 + 2 ], bz = S[ s * 5 + 3 ], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
		const i0 = Math.max( 0, Math.floor( Math.min( ax, bx ) - ox - OVER - 1 ) ), i1 = Math.min( N - 1, Math.ceil( Math.max( ax, bx ) - ox + OVER + 1 ) );
		const j0 = Math.max( 0, Math.floor( oz - Math.max( az, bz ) - OVER - 1 ) ), j1 = Math.min( N - 1, Math.ceil( oz - Math.min( az, bz ) + OVER + 1 ) );
		for ( let j = j0; j <= j1; j ++ ) for ( let i = i0; i <= i1; i ++ ) {

			const x = ox + i + 0.5, z = oz - j - 0.5, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) );
			const e = Math.hypot( ax + dx * t - x, az + dz * t - z ), k = j * N + i;
			if ( e < dist[ k ] ) dist[ k ] = e;

		}

	}

	if ( tick() ) yield;
	const gy = ( x, z ) => { const fx = Math.max( 0, Math.min( 250, x - ox ) ), fy = Math.max( 0, Math.min( 250, oz - z ) ); return smoothAt( x, z ) + sampleW( T, A, fx, fy ) + edgeFix( T, fx, fy ) - SINK; };
	// heights on the wall line itself, a hair to one side (cached, so the ground's edge and the face share them exactly)
	const LY = new Map();
	const lineY = ( x, z, nx, nz, side ) => {

		const k = Math.round( x * 100 ) * 4194304 * 4 + Math.round( z * 100 ) * 4 + side + 1; // (centimetre grid; side - 1 / 1)
		let y = LY.get( k );
		if ( y === undefined ) { y = gy( x + nx * EPS * side, z + nz * EPS * side ); LY.set( k, y ); }
		return y;

	};

	// the polyline's turn at each segment end: the direction that points into the high side there (the bisector of the two
	// segments' high normals; at a loose end the segment's own)
	const ends = new Map(), ek = ( x, z ) => Math.round( x * 100 ) * 4194304 + Math.round( z * 100 );
	for ( let s = 0; s < n; s ++ ) for ( const q of [ 0, 2 ] ) { const k = ek( S[ s * 5 + q ], S[ s * 5 + q + 1 ] ); let L = ends.get( k ); if ( ! L ) ends.set( k, L = [] ); L.push( s ); }
	const normal = s => { const dx = S[ s * 5 + 2 ] - S[ s * 5 ], dz = S[ s * 5 + 3 ] - S[ s * 5 + 1 ], l = Math.hypot( dx, dz ) || 1; return [ dz / l, - dx / l ]; };
	const bis = ( x, z, s ) => {

		const L = ends.get( ek( x, z ) ), a = normal( s );
		if ( ! L || L.length !== 2 ) return a;
		const b = normal( L[ 0 ] === s ? L[ 1 ] : L[ 0 ] ), nx = a[ 0 ] + b[ 0 ], nz = a[ 1 ] + b[ 1 ], l = Math.hypot( nx, nz );
		return l < 0.2 ? a : [ nx / l, nz / l ];

	};

	// ---- the fine ground beside the walls ----
	const pos = [], idx = [], lat = new Map();
	const corner = ( i, j ) => { // a lattice point shared by the cells round it

		const k = j * ( N + 1 ) + i;
		let v = lat.get( k );
		if ( v === undefined ) { const x = ox + i, z = oz - j; v = pos.length / 3; pos.push( x, gy( x, z ), z ); lat.set( k, v ); }
		return v;

	};

	const tri = ( a, b, c ) => { // facing up

		const ux = pos[ b * 3 ] - pos[ a * 3 ], uz = pos[ b * 3 + 2 ] - pos[ a * 3 + 2 ], vx = pos[ c * 3 ] - pos[ a * 3 ], vz = pos[ c * 3 + 2 ] - pos[ a * 3 + 2 ];
		const ny = uz * vx - ux * vz;
		if ( Math.abs( ny ) < 1e-7 ) return;
		if ( ny > 0 ) idx.push( a, b, c ); else idx.push( a, c, b );

	};

	let work = 0;
	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

		const k = j * N + i;
		if ( dist[ k ] > OVER ) continue;
		const cut = dist[ k ] <= BAND, x0 = ox + i, z1 = oz - j, x1 = x0 + 1, z0 = z1 - 1; // the cell: x0..x1, z0..z1 (z1 is its south edge)
		if ( data[ k * 4 ] || skip( k, x0 + 0.5, z1 - 0.5 ) ) continue; // cut away already, or laid by another place
		if ( cut ) { data[ k * 4 ] = 255; out.any = true; }
		if ( ( ++ work & 255 ) === 0 && tick() ) yield;
		// the wall through this cell: where its segments cross the cell's edges
		const li = T.cl[ k ], X = [], inner = [];
		if ( li && dist[ k ] < 0.75 ) for ( const s of T.lists[ li - 1 ] ) {

			const ax = S[ s * 5 ], az = S[ s * 5 + 1 ], bx = S[ s * 5 + 2 ], bz = S[ s * 5 + 3 ], dx = bx - ax, dz = bz - az;
			// perimeter: 0..1 along the south edge (west to east), 1..2 up the east edge, 2..3 back along the north, 3..4 down the west
			if ( dz ) for ( const [ zz, base, dir ] of [ [ z1, 0, 1 ], [ z0, 3, - 1 ] ] ) { const t = ( zz - az ) / dz, x = ax + dx * t; if ( t >= 0 && t <= 1 && x >= x0 && x < x1 ) X.push( [ dir > 0 ? base + x - x0 : base - ( x - x0 ), x, zz, s ] ); }
			if ( dx ) for ( const [ xx, base, dir ] of [ [ x1, 1, 1 ], [ x0, 4, - 1 ] ] ) { const t = ( xx - ax ) / dx, z = az + dz * t; if ( t >= 0 && t <= 1 && z > z0 && z <= z1 ) X.push( [ dir > 0 ? base + ( z1 - z ) : base - ( z1 - z ), xx, z, s ] ); }
			for ( const q of [ 0, 2 ] ) { const x = S[ s * 5 + q ], z = S[ s * 5 + q + 1 ]; if ( x > x0 && x < x1 && z > z0 && z < z1 && ! inner.some( p => Math.abs( p[ 0 ] - x ) < 0.005 && Math.abs( p[ 1 ] - z ) < 0.005 ) ) inner.push( [ x, z, s ] ); }

		}

		// (a crossing exactly on a shared end of two segments is found twice)
		X.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
		for ( let q = X.length - 1; q > 0; q -- ) if ( Math.abs( X[ q ][ 0 ] - X[ q - 1 ][ 0 ] ) < 1e-4 ) X.splice( q, 1 );
		if ( X.length !== 2 || inner.length > 2 ) { const a = corner( i, j ), b = corner( i + 1, j ), c2 = corner( i + 1, j + 1 ), d2 = corner( i, j + 1 ); tri( a, b, c2 ); tri( a, c2, d2 ); continue; }
		// two pieces: the perimeter from the first crossing to the second, and the rest; each closed along the wall
		const [ P1, P2 ] = X, cs = [ [ 0, i, j ], [ 1, i + 1, j ], [ 2, i + 1, j + 1 ], [ 3, i, j + 1 ] ];
		if ( inner.length === 2 ) { const d0 = ( inner[ 0 ][ 0 ] - P1[ 1 ] ) ** 2 + ( inner[ 0 ][ 1 ] - P1[ 2 ] ) ** 2, d1 = ( inner[ 1 ][ 0 ] - P1[ 1 ] ) ** 2 + ( inner[ 1 ][ 1 ] - P1[ 2 ] ) ** 2; if ( d1 < d0 ) inner.reverse(); }
		for ( const part of [ 0, 1 ] ) {

			const ring = part === 0 ? cs.filter( q => q[ 0 ] > P1[ 0 ] && q[ 0 ] < P2[ 0 ] ) : cs.filter( q => q[ 0 ] > P2[ 0 ] ).concat( cs.filter( q => q[ 0 ] < P1[ 0 ] ) );
			const first = part === 0 ? P1 : P2, last = part === 0 ? P2 : P1, mid = part === 0 ? inner.slice().reverse() : inner;
			// which side of the wall this piece is on: its middle against the first crossing's segment
			let mx = first[ 1 ] + last[ 1 ], mz = first[ 2 ] + last[ 2 ], mn = 2;
			for ( const q of ring ) { mx += ox + q[ 1 ]; mz += oz - q[ 2 ]; mn ++; }
			for ( const q of mid ) { mx += q[ 0 ]; mz += q[ 1 ]; mn ++; }
			const s = first[ 3 ], side = ( mx / mn - S[ s * 5 ] ) * ( S[ s * 5 + 3 ] - S[ s * 5 + 1 ] ) - ( mz / mn - S[ s * 5 + 1 ] ) * ( S[ s * 5 + 2 ] - S[ s * 5 ] ) > 0 ? 1 : - 1;
			const onLine = ( x, z, sg, vertex ) => { const nn = vertex ? bis( x, z, sg ) : normal( sg ); const v = pos.length / 3; pos.push( x, lineY( x, z, nn[ 0 ], nn[ 1 ], side ), z ); return v; };
			const V = [ onLine( first[ 1 ], first[ 2 ], first[ 3 ], ends.has( ek( first[ 1 ], first[ 2 ] ) ) ) ];
			for ( const q of ring ) V.push( corner( q[ 1 ], q[ 2 ] ) );
			V.push( onLine( last[ 1 ], last[ 2 ], last[ 3 ], ends.has( ek( last[ 1 ], last[ 2 ] ) ) ) );
			const M = mid.map( q => onLine( q[ 0 ], q[ 1 ], q[ 2 ], true ) );
			if ( M.length ) { const all = V.concat( M ), f = M[ 0 ], at = all.indexOf( f ), m = all.length; for ( let q = 1; q + 1 < m; q ++ ) tri( f, all[ ( at + q ) % m ], all[ ( at + q + 1 ) % m ] ); } // a fan from the bend (the piece may be hollow there)
			else for ( let q = 1; q + 1 < V.length; q ++ ) tri( V[ 0 ], V[ q ], V[ q + 1 ] );

		}

	}

	if ( tick() ) yield;
	// ---- the faces: each segment's part inside this chunk, cut where it crosses the 1 m lattice (the ground's own vertices) ----
	for ( let s = 0; s < n; s ++ ) {

		const ax = S[ s * 5 ], az = S[ s * 5 + 1 ], bx = S[ s * 5 + 2 ], bz = S[ s * 5 + 3 ], fl = S[ s * 5 + 4 ], dx = bx - ax, dz = bz - az, l = Math.hypot( dx, dz );
		if ( l < 0.04 ) continue;
		const ts = [ 0, 1 ];
		if ( dx ) for ( let x = Math.ceil( Math.min( ax, bx ) ); x <= Math.max( ax, bx ); x ++ ) { const t = ( x - ax ) / dx; if ( t > 1e-4 && t < 1 - 1e-4 ) ts.push( t ); }
		if ( dz ) for ( let z = Math.ceil( Math.min( az, bz ) ); z <= Math.max( az, bz ); z ++ ) { const t = ( z - az ) / dz; if ( t > 1e-4 && t < 1 - 1e-4 ) ts.push( t ); }
		ts.sort( ( a, b ) => a - b );
		const nn = normal( s ), u0 = ax * dx / l + az * dz / l, stone = fl & 1, wild = fl & 2, par = wild ? 0 : PAR;
		const at = t => {

			const x = ax + dx * t, z = az + dz * t, v = t === 0 || t === 1, m = v ? bis( x, z, s ) : nn;
			return [ x, z, lineY( x, z, m[ 0 ], m[ 1 ], - 1 ), lineY( x, z, m[ 0 ], m[ 1 ], 1 ), u0 + l * t ];

		};

		let p = at( 0 ), run = null;
		const flush = () => { if ( run ) out.rwb.push( run[ 0 ], run[ 1 ], run[ 2 ], run[ 3 ], run[ 4 ] - 0.6, run[ 5 ] + ( wild ? - 0.1 : par + SINK ) ); run = null; };
		for ( let q = 1; q < ts.length; q ++ ) {

			if ( ts[ q ] - ts[ q - 1 ] < 1e-5 ) continue;
			const b = at( ts[ q ] ), a = p; p = b;
			const mx = ( a[ 0 ] + b[ 0 ] ) / 2, mz = ( a[ 1 ] + b[ 1 ] ) / 2;
			if ( mx < ox || mx >= ox + N || mz > oz || mz <= oz - N ) { flush(); continue; } // the neighbour chunk's part
			const ha = a[ 3 ] - a[ 2 ], hb = b[ 3 ] - b[ 2 ];
			if ( Math.max( ha, hb ) < 0.3 ) { flush(); continue; } // no step here (a wall's loose end, or the ground was evened out by another place)
			const ci = Math.max( 0, Math.min( N - 1, Math.floor( mx - ox ) ) ), cj = Math.max( 0, Math.min( N - 1, Math.floor( oz - mz ) ) );
			if ( skip( cj * N + ci, mx, mz ) ) { flush(); continue; }
			const ta = Math.max( a[ 3 ], a[ 2 ] ) + SINK + par, tb = Math.max( b[ 3 ], b[ 2 ] ) + SINK + par, fa = Math.min( a[ 2 ], a[ 3 ] ) - 0.5, fb = Math.min( b[ 2 ], b[ 3 ] ) - 0.5;
			const hx = nn[ 0 ] * 0.42, hz = nn[ 1 ] * 0.42; // the parapet's thickness, into the high side
			if ( stone ) {

				const P = pae;
				P.quad( P.vu( a[ 0 ], fa, a[ 1 ], a[ 4 ], fa ), P.vu( b[ 0 ], fb, b[ 1 ], b[ 4 ], fb ), P.vu( b[ 0 ], tb, b[ 1 ], b[ 4 ], tb ), P.vu( a[ 0 ], ta, a[ 1 ], a[ 4 ], ta ) );
				if ( par ) {

					P.quad( P.vu( a[ 0 ] + hx, ta - par - 0.4, a[ 1 ] + hz, a[ 4 ], ta - par - 0.4 ), P.vu( b[ 0 ] + hx, tb - par - 0.4, b[ 1 ] + hz, b[ 4 ], tb - par - 0.4 ), P.vu( b[ 0 ] + hx, tb, b[ 1 ] + hz, b[ 4 ], tb ), P.vu( a[ 0 ] + hx, ta, a[ 1 ] + hz, a[ 4 ], ta ) );
					P.quad( P.vu( a[ 0 ], ta, a[ 1 ], a[ 4 ], ta ), P.vu( b[ 0 ], tb, b[ 1 ], b[ 4 ], tb ), P.vu( b[ 0 ] + hx, tb, b[ 1 ] + hz, b[ 4 ], tb + 0.42 ), P.vu( a[ 0 ] + hx, ta, a[ 1 ] + hz, a[ 4 ], ta + 0.42 ) );

				} else P.quad( P.vu( a[ 0 ], ta, a[ 1 ], a[ 4 ], ta ), P.vu( b[ 0 ], tb, b[ 1 ], b[ 4 ], tb ), P.vu( b[ 0 ] + nn[ 0 ] * 0.9, tb - 0.25, b[ 1 ] + nn[ 1 ] * 0.9, b[ 4 ], tb + 0.9 ), P.vu( a[ 0 ] + nn[ 0 ] * 0.9, ta - 0.25, a[ 1 ] + nn[ 1 ] * 0.9, a[ 4 ], ta + 0.9 ) ); // the rock's lip, turned into the turf

			} else {

				const R = rwall;
				R.quad( R.v( a[ 0 ], a[ 1 ], 0, fa ), R.v( b[ 0 ], b[ 1 ], 0, fb ), R.v( b[ 0 ], b[ 1 ], 0, tb ), R.v( a[ 0 ], a[ 1 ], 0, ta ) );
				R.quad( R.v( a[ 0 ] + hx, a[ 1 ] + hz, 0, ta - par - 0.4 ), R.v( b[ 0 ] + hx, b[ 1 ] + hz, 0, tb - par - 0.4 ), R.v( b[ 0 ] + hx, b[ 1 ] + hz, 0, tb ), R.v( a[ 0 ] + hx, a[ 1 ] + hz, 0, ta ) );
				R.quad( R.v( a[ 0 ], a[ 1 ], 0, ta ), R.v( b[ 0 ], b[ 1 ], 0, tb ), R.v( b[ 0 ] + hx, b[ 1 ] + hz, 0, tb ), R.v( a[ 0 ] + hx, a[ 1 ] + hz, 0, ta ) );

			}

			// solid: slabs of up to 4 m, each as high as its own stretch of wall
			const lo = Math.min( fa, fb ) + 0.5, hi = Math.max( a[ 3 ], b[ 3 ] );
			if ( run && Math.hypot( b[ 0 ] - run[ 0 ], b[ 1 ] - run[ 1 ] ) < 4 ) { run[ 2 ] = b[ 0 ]; run[ 3 ] = b[ 1 ]; run[ 4 ] = Math.min( run[ 4 ], lo ); run[ 5 ] = Math.max( run[ 5 ], hi ); }
			else { flush(); run = [ a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], lo, hi ]; }

		}

		flush();
		if ( ( s & 15 ) === 15 && tick() ) yield;

	}

	if ( idx.length ) {

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setIndex( idx );
		g.computeVertexNormals();
		g.computeBoundingSphere();
		out.mesh = new THREE.Mesh( g, mat );
		out.mesh.userData.wallGround = true;

	}

	return out;

}
