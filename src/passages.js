// Streets that run under a building (OpenStreetMap covered=yes / tunnel=building_passage): the Gonsiori
// underpass between Kaubamaja and Viru keskus, arches in the old town. The 3D buildings stand on the ground
// there, so the passage is cut out of them: everything inside a box over the street, under its headroom, goes.
//
// A box: [ ox, oz, ux, uz, a0, a1, c0, c1, top ] (world x/z). Origin o, unit direction u along the street,
// v = ( -uz, ux ) across it. Inside: a0 <= a <= a1, c0 <= c <= c1 and y <= top.

// ---------- build time: covered street pieces -> boxes ----------
// segs: { ax, az, ay, bx, bz, by, hw, clear }. Parallel pieces close to each other (the two carriageways and
// the pavement under one bridge) become one box, so no wall is left standing between them.
export function makePassageBoxes( segs ) {

	const S = segs.filter( s => Math.hypot( s.bx - s.ax, s.bz - s.az ) > 0.5 ).map( s => {

		const L = Math.hypot( s.bx - s.ax, s.bz - s.az );
		return { ...s, L, ux: ( s.bx - s.ax ) / L, uz: ( s.bz - s.az ) / L };

	} );
	const par = S.map( ( _, i ) => i );
	const root = i => { while ( par[ i ] !== i ) i = par[ i ] = par[ par[ i ] ]; return i; };
	for ( let i = 0; i < S.length; i ++ ) for ( let j = i + 1; j < S.length; j ++ ) {

		const p = S[ i ], q = S[ j ];
		if ( Math.abs( p.ux * q.ux + p.uz * q.uz ) < 0.94 ) continue; // more than 20 degrees apart
		const mx = ( q.ax + q.bx ) / 2 - p.ax, mz = ( q.az + q.bz ) / 2 - p.az;
		if ( Math.abs( - p.uz * mx + p.ux * mz ) > 18 ) continue;
		const a1 = ( q.ax - p.ax ) * p.ux + ( q.az - p.az ) * p.uz, a2 = ( q.bx - p.ax ) * p.ux + ( q.bz - p.az ) * p.uz;
		if ( Math.max( a1, a2 ) < - 2 || Math.min( a1, a2 ) > p.L + 2 ) continue;
		par[ root( i ) ] = root( j );

	}

	const groups = new Map();
	S.forEach( ( s, i ) => { const r = root( i ); if ( ! groups.has( r ) ) groups.set( r, [] ); groups.get( r ).push( s ); } );
	const boxes = [];
	const one = G => {

		const m = G.reduce( ( a, b ) => b.L > a.L ? b : a );
		const ox = m.ax, oz = m.az, ux = m.ux, uz = m.uz;
		let a0 = 1e9, a1 = - 1e9, c0 = 1e9, c1 = - 1e9, top = - 1e9;
		for ( const s of G ) for ( const [ x, z, y ] of [ [ s.ax, s.az, s.ay ], [ s.bx, s.bz, s.by ] ] ) {

			const a = ( x - ox ) * ux + ( z - oz ) * uz, c = - ( x - ox ) * uz + ( z - oz ) * ux;
			a0 = Math.min( a0, a ); a1 = Math.max( a1, a );
			c0 = Math.min( c0, c - s.hw ); c1 = Math.max( c1, c + s.hw );
			top = Math.max( top, y + s.clear );

		}

		const r = v => Math.round( v * 100 ) / 100;
		return [ r( ox ), r( oz ), + ux.toFixed( 5 ), + uz.toFixed( 5 ), r( a0 - 1 ), r( a1 + 1 ), r( c0 ), r( c1 ), r( top ) ];

	};

	// a chain of merges wider than a street under a bridge (40 m) is split back into its pieces
	for ( const G of groups.values() ) {

		const b = one( G );
		if ( G.length > 1 && b[ 7 ] - b[ 6 ] > 40 ) for ( const s of G ) boxes.push( one( [ s ] ) );
		else boxes.push( b );

	}

	return boxes;

}

// ---------- run time: cut the boxes out of a triangle mesh ----------
// world-space AABB of each box, for a quick reject
export function boxBounds( b ) {

	if ( b[ 0 ] === 'P' ) {

		// a convex prism: [ 'P', top, x, z, x, z, ... ] (the hand-built shopping centres, src/malls.js)
		let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
		for ( let k = 2; k < b.length; k += 2 ) { x0 = Math.min( x0, b[ k ] ); x1 = Math.max( x1, b[ k ] ); z0 = Math.min( z0, b[ k + 1 ] ); z1 = Math.max( z1, b[ k + 1 ] ); }
		return [ x0, x1, z0, z1 ];

	}

	const [ ox, oz, ux, uz, a0, a1, c0, c1 ] = b;
	const xs = [], zs = [];
	for ( const a of [ a0, a1 ] ) for ( const c of [ c0, c1 ] ) { xs.push( ox + ux * a - uz * c ); zs.push( oz + uz * a + ux * c ); }
	return [ Math.min( ...xs ), Math.max( ...xs ), Math.min( ...zs ), Math.max( ...zs ) ];

}

// split a convex polygon (arrays of numbers, x y z first) by f <= 0
function split( poly, f ) {

	const ins = [], outs = [];
	const n = poly.length;
	for ( let i = 0; i < n; i ++ ) {

		const p = poly[ i ], q = poly[ ( i + 1 ) % n ];
		const fp = f( p ), fq = f( q );
		if ( fp <= 0 ) ins.push( p ); else outs.push( p );
		if ( ( fp < 0 && fq > 0 ) || ( fp > 0 && fq < 0 ) ) {

			const t = fp / ( fp - fq ), m = p.map( ( v, k ) => v + ( q[ k ] - v ) * t );
			ins.push( m ); outs.push( m );

		}

	}

	return [ ins.length >= 3 ? ins : null, outs.length >= 3 ? outs : null ];

}

function boxPlanes( b ) {

	const [ ox, oz, ux, uz, a0, a1, c0, c1, top ] = b;
	const A = p => ( p[ 0 ] - ox ) * ux + ( p[ 2 ] - oz ) * uz, C = p => - ( p[ 0 ] - ox ) * uz + ( p[ 2 ] - oz ) * ux;
	return [ p => A( p ) - a1, p => a0 - A( p ), p => C( p ) - c1, p => c0 - C( p ), p => p[ 1 ] - top ];

}

// a convex prism: one plane per edge (f > 0 outside), whichever way round the corners run, and its top
const PRISMS = new WeakMap();
function prismPlanes( b ) {

	let P = PRISMS.get( b );
	if ( P ) return P;
	const n = ( b.length - 2 ) / 2, X = k => b[ 2 + ( k % n ) * 2 ], Z = k => b[ 3 + ( k % n ) * 2 ];
	let area = 0;
	for ( let k = 0; k < n; k ++ ) area += X( k ) * Z( k + 1 ) - X( k + 1 ) * Z( k );
	const s = area > 0 ? 1 : - 1;
	P = [];
	for ( let k = 0; k < n; k ++ ) {

		const ax = X( k ), az = Z( k ), dx = X( k + 1 ) - ax, dz = Z( k + 1 ) - az;
		P.push( p => - s * ( dx * ( p[ 2 ] - az ) - dz * ( p[ 0 ] - ax ) ) );

	}

	const top = b[ 1 ];
	P.push( p => p[ 1 ] - top );
	PRISMS.set( b, P );
	return P;

}

// mesh: { pos: Float32Array (world xyz), attrs: [ Float32Array of size k per vertex ], index: array | null }
// Returns null when nothing is touched, else { pos, attrs, index (Uint32Array), cut: [ { box, poly } ] }
// where poly are the removed pieces (to close the hole).
export function cutMesh( mesh, boxes ) {

	if ( ! boxes || ! boxes.length ) return null;
	const { pos, attrs, index } = mesh;
	const nv = pos.length / 3, nt = index ? index.length / 3 : nv / 3;
	const B = boxes.map( b => ( { b, bb: boxBounds( b ) } ) );
	const sizes = attrs.map( a => a.length / nv );
	const vert = i => { const v = [ pos[ i * 3 ], pos[ i * 3 + 1 ], pos[ i * 3 + 2 ] ]; attrs.forEach( ( a, k ) => { for ( let j = 0; j < sizes[ k ]; j ++ ) v.push( a[ i * sizes[ k ] + j ] ); } ); return v; };
	const keep = [], extra = [], cut = [];
	let touched = false;
	for ( let t = 0; t < nt; t ++ ) {

		const i0 = index ? index[ t * 3 ] : t * 3, i1 = index ? index[ t * 3 + 1 ] : t * 3 + 1, i2 = index ? index[ t * 3 + 2 ] : t * 3 + 2;
		const x0 = Math.min( pos[ i0 * 3 ], pos[ i1 * 3 ], pos[ i2 * 3 ] ), x1 = Math.max( pos[ i0 * 3 ], pos[ i1 * 3 ], pos[ i2 * 3 ] );
		const z0 = Math.min( pos[ i0 * 3 + 2 ], pos[ i1 * 3 + 2 ], pos[ i2 * 3 + 2 ] ), z1 = Math.max( pos[ i0 * 3 + 2 ], pos[ i1 * 3 + 2 ], pos[ i2 * 3 + 2 ] );
		const y0 = Math.min( pos[ i0 * 3 + 1 ], pos[ i1 * 3 + 1 ], pos[ i2 * 3 + 1 ] );
		const hit = B.filter( ( { b, bb } ) => x1 > bb[ 0 ] && x0 < bb[ 1 ] && z1 > bb[ 2 ] && z0 < bb[ 3 ] && y0 < ( b[ 0 ] === 'P' ? b[ 1 ] : b[ 8 ] ) );
		if ( ! hit.length ) { keep.push( i0, i1, i2 ); continue; }
		let pieces = [ [ vert( i0 ), vert( i1 ), vert( i2 ) ] ];
		let changed = false;
		for ( const { b } of hit ) {

			const planes = b[ 0 ] === 'P' ? prismPlanes( b ) : boxPlanes( b );
			const next = [];
			for ( const P of pieces ) {

				const out = [];
				let inside = P;
				for ( const f of planes ) {

					const [ ins, outs ] = split( inside, f );
					if ( outs ) out.push( outs );
					inside = ins;
					if ( ! inside ) break;

				}

				// a piece wholly outside stays as it was; otherwise the part inside the box goes
				if ( inside ) { changed = true; cut.push( { box: b, poly: inside } ); next.push( ...out ); } else next.push( P );

			}

			pieces = next;

		}

		if ( ! changed ) { keep.push( i0, i1, i2 ); continue; }
		touched = true;
		for ( const P of pieces ) for ( let k = 1; k + 1 < P.length; k ++ ) extra.push( P[ 0 ], P[ k ], P[ k + 1 ] );

	}

	if ( ! touched ) return null;
	const n2 = nv + extra.length;
	const pos2 = new Float32Array( n2 * 3 ); pos2.set( pos );
	const attrs2 = attrs.map( ( a, k ) => { const o = new Float32Array( n2 * sizes[ k ] ); o.set( a ); return o; } );
	const idx = new Uint32Array( keep.length + extra.length );
	idx.set( keep );
	extra.forEach( ( v, e ) => {

		const i = nv + e;
		pos2[ i * 3 ] = v[ 0 ]; pos2[ i * 3 + 1 ] = v[ 1 ]; pos2[ i * 3 + 2 ] = v[ 2 ];
		let o = 3;
		attrs2.forEach( ( a, k ) => { for ( let j = 0; j < sizes[ k ]; j ++ ) a[ i * sizes[ k ] + j ] = v[ o ++ ]; } );
		idx[ keep.length + e ] = i;

	} );
	return { pos: pos2, attrs: attrs2, index: idx, cut };

}

// The hole left in a building: a ceiling at the headroom and the side walls where the building goes on past
// the passage. key( vertex ) groups the removed pieces per building. Returns quads as [ x, y, z ] corner lists
// with the vertex the group came from (for its attributes) and whether it is the ceiling.
export function passageCaps( cut, key ) {

	const groups = new Map();
	for ( const { box, poly } of cut ) {

		if ( box[ 0 ] === 'P' ) continue; // a shopping centre brings its own walls

		const k = box.join( ',' ) + '|' + key( poly[ 0 ] );
		let g = groups.get( k );
		if ( ! g ) groups.set( k, g = { box, sample: poly[ 0 ], a0: 1e9, a1: - 1e9, c0: 1e9, c1: - 1e9, y0: 1e9, y1: - 1e9 } );
		const [ ox, oz, ux, uz ] = box;
		for ( const p of poly ) {

			const a = ( p[ 0 ] - ox ) * ux + ( p[ 2 ] - oz ) * uz, c = - ( p[ 0 ] - ox ) * uz + ( p[ 2 ] - oz ) * ux;
			g.a0 = Math.min( g.a0, a ); g.a1 = Math.max( g.a1, a ); g.c0 = Math.min( g.c0, c ); g.c1 = Math.max( g.c1, c ); g.y0 = Math.min( g.y0, p[ 1 ] ); g.y1 = Math.max( g.y1, p[ 1 ] );

		}

	}

	const quads = [];
	for ( const g of groups.values() ) {

		const [ ox, oz, ux, uz, , , c0, c1, top ] = g.box;
		if ( g.a1 - g.a0 < 0.3 || g.c1 - g.c0 < 0.3 ) continue;
		const P = ( a, c, y ) => [ ox + ux * a - uz * c, y, oz + uz * a + ux * c ];
		if ( g.box[ 9 ] ) {

			// an open cut (box[ 9 ]: a fuel station roof taken out of the building it was drawn into): no ceiling, and a
			// wall on every side of the box where the building goes on beyond it, as high as what was taken away
			const [ , , , , a0, a1 ] = g.box, yb = g.y0, yt = g.y1;
			if ( yt - yb < 1 ) continue;
			const W = ( p, q ) => quads.push( { ceiling: false, sample: g.sample, pts: [ P( p[ 0 ], p[ 1 ], yb ), P( q[ 0 ], q[ 1 ], yb ), P( q[ 0 ], q[ 1 ], yt ), P( p[ 0 ], p[ 1 ], yt ) ] } );
			if ( g.c0 <= c0 + 0.05 ) W( [ g.a0, c0 ], [ g.a1, c0 ] );
			if ( g.c1 >= c1 - 0.05 ) W( [ g.a0, c1 ], [ g.a1, c1 ] );
			if ( g.a0 <= a0 + 0.05 ) W( [ a0, g.c0 ], [ a0, g.c1 ] );
			if ( g.a1 >= a1 - 0.05 ) W( [ a1, g.c0 ], [ a1, g.c1 ] );
			continue;

		}
		// only a building that reaches over the street gets a ceiling (a wall merely grazing the box does not)
		if ( g.y0 < top - 0.5 && top - g.y0 > 1 ) {

			quads.push( { ceiling: true, sample: g.sample, pts: [ P( g.a0, g.c0, top ), P( g.a1, g.c0, top ), P( g.a1, g.c1, top ), P( g.a0, g.c1, top ) ] } );
			const yb = g.y0;
			if ( g.c0 <= c0 + 0.3 ) quads.push( { ceiling: false, sample: g.sample, pts: [ P( g.a0, c0, yb ), P( g.a1, c0, yb ), P( g.a1, c0, top ), P( g.a0, c0, top ) ] } );
			if ( g.c1 >= c1 - 0.3 ) quads.push( { ceiling: false, sample: g.sample, pts: [ P( g.a0, c1, yb ), P( g.a1, c1, yb ), P( g.a1, c1, top ), P( g.a0, c1, top ) ] } );

		}

	}

	return quads;

}
