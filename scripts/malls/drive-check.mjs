// Drives the centre line of every ramp of the shopping centres (src/malls.js) on the ground hook, the way a car's wheel
// asks for the ground (yRef = the wheel's mount, 0.4 m over what it stands on): no step over 0.25 m, the ramp's own
// height all the way, the deck or floor reached at the end. The Ülemiste garage is driven from the ground to the top
// deck through all its ramps and U-turns. Run: node scripts/malls/drive-check.mjs (part of npm test)
import { readFileSync } from 'fs';
globalThis.document = { createElement: () => ( { getContext: () => ( {} ) } ) };
const DATA = JSON.parse( readFileSync( new URL( '../../src/malls-data.json', import.meta.url ) ) );
const src = readFileSync( new URL( '../../src/malls.js', import.meta.url ), 'utf8' )
	.replace( /^import .*$/mg, '' ).replace( 'export const CUTS', 'const CUTS' ).replace( 'export class Malls', 'class Malls' );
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

process.exit( fails ? 1 : 0 );
