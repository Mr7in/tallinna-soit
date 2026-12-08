// Drives the centre line of every ramp of the shopping centres (src/malls.js) on the ground hook, the way a car's wheel
// asks for the ground (yRef = the wheel's mount, 0.4 m over what it stands on): no step over 0.25 m, the ramp's own
// height all the way, the deck or floor reached at the end. The Ülemiste garage is driven from the ground to the top
// deck through all its ramps and U-turns. Run: node scripts/malls/drive-check.mjs (part of npm test)
import { readFileSync } from 'fs';
globalThis.document = { createElement: () => ( { getContext: () => ( {} ) } ) };
const DATA = JSON.parse( readFileSync( new URL( '../../src/malls-data.json', import.meta.url ) ) );
const src = readFileSync( new URL( '../../src/malls.js', import.meta.url ), 'utf8' )
	.replace( /^import .*$/mg, '' ).replace( /^export /mg, '' );
const THREE = { Group: class { add() {} }, Vector3: class { constructor() {} }, Raycaster: class {} };
const Malls = new Function( 'THREE', 'DATA', 'mergeGeometries', 'MeshBVH', src + '\nreturn Malls;' )( THREE, DATA, null, null );
let fails = 0;
const base = ( x, z ) => { // flat ground at the foot of each ramp (the terrain is not loaded here)
	return 0;
};
const world = { ground: () => 0, surface: () => 1, closest: () => null, raycast: () => null, setMask() {}, scene: null };
const M = new Malls( world, { add() {} } );
const groundAt = ( x, z, yRef, g ) => { const y = M.groundAt( x, z, yRef, () => g ); return y === null ? g : y; };
function drive( name, pts, g0, endY, startY ) {

	let y = startY !== undefined ? startY : g0, worst = 0, at = null;
	for ( let i = 0; i + 1 < pts.length; i ++ ) {

		const a = pts[ i ], b = pts[ i + 1 ], L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
		for ( let s = 0; s <= L; s += 0.25 ) {

			const x = a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / L, z = a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / L;
			const n = groundAt( x, z, y + 0.4, g0 );
			if ( Math.abs( n - y ) > worst ) { worst = Math.abs( n - y ); at = [ x.toFixed( 1 ), z.toFixed( 1 ), y.toFixed( 2 ), n.toFixed( 2 ) ]; }
			y = n;

		}

	}

	const ok = worst <= 0.25 && ( endY === undefined || Math.abs( y - endY ) < 0.3 );
	if ( ! ok ) fails ++;
	console.log( ( ok ? 'ok  ' : 'FAIL' ) + ` ${name}: worst step ${worst.toFixed( 2 )} m${at ? ' at ' + at.join( ' ' ) : ''}, end ${y.toFixed( 2 )}${endY !== undefined ? ' (want ' + endY.toFixed( 2 ) + ')' : ''}` );

}

for ( const S of M.sites ) {

	for ( const r of S.d.ramps ) {

		const p = r.pts, g0 = p[ 0 ][ 2 ] - 0.06, last = p[ p.length - 1 ];
		// lead in 6 m on the ground (or the lower deck), run 6 m on past the top
		const a = p[ 0 ], b = p[ 1 ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), ux = ( b[ 0 ] - a[ 0 ] ) / l, uz = ( b[ 1 ] - a[ 1 ] ) / l;
		const c = p[ p.length - 2 ], m = Math.hypot( last[ 0 ] - c[ 0 ], last[ 1 ] - c[ 1 ] ), vx = ( last[ 0 ] - c[ 0 ] ) / m, vz = ( last[ 1 ] - c[ 1 ] ) / m;
		const path = [ [ a[ 0 ] - ux * 6, a[ 1 ] - uz * 6 ], ...p.map( q => [ q[ 0 ], q[ 1 ] ] ), [ last[ 0 ] + vx * 6, last[ 1 ] + vz * 6 ] ];
		drive( `${S.d.id} ${r.kind} up`, path, r.kind === 'roof' ? 0 : g0, last[ 2 ], r.kind === 'roof' ? a[ 2 ] : g0 );
		drive( `${S.d.id} ${r.kind} down`, path.slice().reverse(), r.kind === 'roof' ? 0 : g0, r.kind === 'roof' ? a[ 2 ] : g0, last[ 2 ] );

	}

	for ( const g of S.d.garages ) {

		const G = g.plan, P = G.P, lv = g.levels, path = [];
		// in at the ground beside strip A, up every ramp, a U-turn at each end on the level
		path.push( P( G.a0 - 10, G.cA + G.sw / 2 ) );
		for ( let k = 0; k + 1 < lv.length; k ++ ) {

			const even = k % 2 === 0, c = even ? G.cA + G.sw / 2 : G.cB + G.sw / 2, s = even ? [ G.a0, G.a1 ] : [ G.a1, G.a0 ];
			path.push( P( s[ 0 ], c ), P( s[ 1 ], c ) );
			const out = even ? s[ 1 ] + 6 : s[ 1 ] - 6, nc = even ? G.cB + G.sw / 2 : G.cA + G.sw / 2;
			path.push( P( out, c ), P( out, nc ) );

		}

		drive( `${S.d.id} garage to the top deck`, path, lv[ 0 ], lv[ lv.length - 1 ] + 0.06, lv[ 0 ] );

	}

}

// ---------- walls: the real meshes, built in Node, and a car (0.62 m balls at the body, either side) along every way up ----------
{

	const T3 = await import( 'three' );
	const { MeshBVH } = await import( 'three-mesh-bvh' );
	const { mergeGeometries: mg } = await import( 'three/examples/jsm/utils/BufferGeometryUtils.js' );
	const fake = () => new Proxy( {}, { get: ( t, k ) => k === 'measureText' ? () => ( { width: 10 } ) : k === 'createLinearGradient' ? () => ( { addColorStop() {} } ) : () => {} } );
	globalThis.document = { createElement: () => ( { width: 1, height: 1, getContext: fake } ) };
	const Real = new Function( 'THREE', 'DATA', 'mergeGeometries', 'MeshBVH', 'stagger', 'nextIdle', src + '\nreturn Malls;' )( T3, DATA, mg, MeshBVH, () => {}, () => Promise.resolve() );
	// the game's terrain (smoothed), as world.smoothAt
	const TT = {};
	const smoothAt = ( x, z ) => {
		const E = x + 542000, N = 6589000 - z, tx = Math.floor( ( E - 526000 ) / 2000 ), ty = Math.floor( ( N - 6570000 ) / 2000 ), k = tx + '_' + ty;
		if ( ! TT[ k ] ) { try { const b = readFileSync( new URL( `../../public/city/s_${k}.bin`, import.meta.url ) ); TT[ k ] = new Int16Array( b.buffer, b.byteOffset, b.length / 2 ); } catch { TT[ k ] = null; } }
		const d = TT[ k ]; if ( ! d ) return 0;
		const gx = ( E - 526000 - tx * 2000 ) / 5, gy = ( N - 6570000 - ty * 2000 ) / 5, x0 = Math.floor( gx ), y0 = Math.floor( gy ), ax = gx - x0, ay = gy - y0, w = 401;
		return ( ( d[ y0 * w + x0 ] * ( 1 - ax ) + d[ y0 * w + x0 + 1 ] * ax ) * ( 1 - ay ) + ( d[ ( y0 + 1 ) * w + x0 ] * ( 1 - ax ) + d[ ( y0 + 1 ) * w + x0 + 1 ] * ax ) * ay ) / 20;
	};
	const W2 = { ground: ( x, z ) => smoothAt( x, z ) + 0.065, surface: () => 1, closest: () => null, raycast: () => null, setMask() {}, smoothAt };
	const M2 = new Real( W2, { add() {} } );
	const tmp = {}, P = new T3.Vector3();
	const walls = ( S, path, name, y0 ) => {

		let hits = 0, first = null, y = y0 ?? null;
		for ( let i = 0; i + 1 < path.length; i ++ ) {

			const a = path[ i ], b = path[ i + 1 ], L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), ux = ( b[ 0 ] - a[ 0 ] ) / L, uz = ( b[ 1 ] - a[ 1 ] ) / L;
			for ( let s = 0; s <= L; s += 0.5 ) {

				const x = a[ 0 ] + ux * s, z = a[ 1 ] + uz * s;
				y = M2.groundAt( x, z, y === null ? undefined : y + 0.4, () => W2.ground( x, z ) ) ?? W2.ground( x, z );
				for ( const o of [ - 0.85, 0, 0.85 ] ) {

					P.set( x - uz * o, y + 0.6, z + ux * o );
					const h = S.bvh.closestPointToPoint( P, tmp, 0, 0.62 );
					if ( h && h.distance < 0.62 ) { hits ++; if ( ! first ) { first = [ P.x.toFixed( 1 ), P.z.toFixed( 1 ), P.y.toFixed( 1 ), 'wall at', tmp.point.x.toFixed( 1 ), tmp.point.z.toFixed( 1 ), tmp.point.y.toFixed( 1 ) ]; } }

				}

			}

		}

		if ( hits ) fails ++;
		console.log( ( hits ? 'FAIL' : 'ok  ' ) + ` ${name}: ${hits ? hits + ' touches of a wall, first at ' + first.join( ' ' ) : 'clear of walls'}` );

	};
	for ( const S of M2.sites ) {

		if ( ! S.d.ramps.length && ! S.d.garages.length ) continue;
		M2.build( S );
		for ( const r of S.d.ramps ) {

			const p = r.pts, a = p[ 0 ], b = p[ 1 ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), ux = ( b[ 0 ] - a[ 0 ] ) / l, uz = ( b[ 1 ] - a[ 1 ] ) / l, e = p[ p.length - 1 ];
			const c = p[ p.length - 2 ], m = Math.hypot( e[ 0 ] - c[ 0 ], e[ 1 ] - c[ 1 ] ), vx = ( e[ 0 ] - c[ 0 ] ) / m, vz = ( e[ 1 ] - c[ 1 ] ) / m;
			const run = r.kind === 'down' ? 4 : 8;
			walls( S, [ [ a[ 0 ] - ux * 8, a[ 1 ] - uz * 8 ], ...p.map( q => [ q[ 0 ], q[ 1 ] ] ), [ e[ 0 ] + vx * run, e[ 1 ] + vz * run ] ], `${S.d.id} ${r.kind} way through`, a[ 2 ] - 0.06 );

		}

		// the whole way from the street to the top deck: up the outer ramp, across the covered floor, up the inner ramp
		const br = S.d.ramps.find( r => r.kind === 'bridge' ), inn = S.d.ramps.find( r => r.kind === 'inner' );
		if ( br && inn ) {

			const a = inn.pts[ 0 ], c = inn.pts[ 1 ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ), ux = ( c[ 0 ] - a[ 0 ] ) / l, uz = ( c[ 1 ] - a[ 1 ] ) / l;
			const path = [ ...br.pts.map( q => [ q[ 0 ], q[ 1 ] ] ), [ a[ 0 ] - ux * 9, a[ 1 ] - uz * 9 ], [ a[ 0 ], a[ 1 ] ], [ c[ 0 ], c[ 1 ] ], [ c[ 0 ] + ux * 8, c[ 1 ] + uz * 8 ] ];
			walls( S, path, `${S.d.id} street to the top deck`, br.pts[ 0 ][ 2 ] - 0.06 );
			drive( `${S.d.id} street to the top deck, heights`, path, br.pts[ 0 ][ 2 ] - 0.06, c[ 2 ] + 0.06, br.pts[ 0 ][ 2 ] - 0.06 );

		}

	}

}

process.exit( fails ? 1 : 0 );
