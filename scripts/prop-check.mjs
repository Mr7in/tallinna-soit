// Street furniture standing on the carriageway: traffic lights, signs, lamps, bus shelters, cameras, benches and bins
// whose pole is inside the drawn car road (ways as the game draws them, junction discs and hulls, the base map's
// carriageway polygons). Reads the packed road chunks (public/city/pk_o_*.txt).
//
//   node scripts/prop-check.mjs             -> summary per type, the worst places, .cache/prop-check.json
//   CITY_DIR=other/city node scripts/prop-check.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';

const DIR = process.env.CITY_DIR || 'public/city';
const NAME = { 1: 'tänavavalgusti', 2: 'valgusfoor', 3: 'ootekoda', 4: 'kiiruskaamera', 5: 'pink', 6: 'prügikast', 7: 'anna teed', 8: 'STOP' };
const MARGIN = 0.3; // a pole this far inside the road edge counts (the drawn edge is the kerb)
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );
function widthFn( w ) {

	const X = w[ 11 ];
	if ( ! X || ! ( X[ 3 ] || X[ 7 ] ) ) return null;
	const W = w[ 1 ], L = X[ 2 ], T0 = X[ 3 ], d0 = X[ 4 ] - W, T1 = X[ 7 ], d1 = X[ 8 ] - W;
	return s => W + ( T0 ? d0 * ( 1 - ease( s / T0 ) ) : 0 ) + ( T1 ? d1 * ( 1 - ease( ( L - s ) / T1 ) ) : 0 );

}

const inPoly = ( flat, x, z ) => {

	let inside = false;
	for ( let a = 0, b = flat.length - 2; a < flat.length; b = a, a += 2 ) {

		if ( ( flat[ a + 1 ] > z ) !== ( flat[ b + 1 ] > z ) && x < ( flat[ b ] - flat[ a ] ) * ( z - flat[ a + 1 ] ) / ( flat[ b + 1 ] - flat[ a + 1 ] ) + flat[ a ] ) inside = ! inside;

	}

	return inside;

};

// how far inside the car road the point is (metres, > 0 inside), and which piece says so
export function depthIn( d, x, z ) {

	let best = - 1e9, why = '';
	for ( const w of d.w || [] ) {

		const [ kind, width, , , type, , , flat ] = w;
		if ( kind > 3 || type ) continue; // car roads on the ground (bridges and tunnels are other levels)
		const wAt = widthFn( w );
		let s = w[ 11 ] ? w[ 11 ][ 1 ] : 0;
		for ( let k = 0; k + 3 < flat.length; k += 2 ) {

			const ax = flat[ k ], az = flat[ k + 1 ], bx = flat[ k + 2 ], bz = flat[ k + 3 ], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
			const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ), L = Math.sqrt( l2 );
			const half = ( wAt ? wAt( s + t * L ) : width ) / 2;
			s += L;
			const dd = half - Math.hypot( ax + dx * t - x, az + dz * t - z );
			if ( dd > best ) { best = dd; why = 'way'; }

		}

	}

	const J = d.j || [];
	for ( let k = 0; k < J.length; k += 5 ) if ( ! J[ k + 4 ] ) { const dd = J[ k + 2 ] - Math.hypot( J[ k ] - x, J[ k + 1 ] - z ); if ( dd > best ) { best = dd; why = 'junction'; } }
	for ( const h of d.jp || [] ) if ( inPoly( h.slice( 1 ), x, z ) && best < 0.5 ) { best = Math.max( best, 0.5 ); why = 'junction hull'; }
	for ( const [ type, flat ] of d.a || [] ) if ( type === 4 && inPoly( flat, x, z ) && best < 0.5 ) { best = Math.max( best, 0.5 ); why = 'carriageway'; }
	return [ best, why ];

}

if ( import.meta.url === `file://${process.argv[ 1 ]}` ) {

	const found = [], count = {};
	for ( const f of readdirSync( DIR ) ) {

		if ( ! /^pk_o_.*\.txt$/.test( f ) ) continue;
		for ( const line of readFileSync( `${DIR}/${f}`, 'utf8' ).split( '\n' ) ) {

			if ( ! line ) continue;
			const tab = line.indexOf( '\t' ), d = JSON.parse( line.slice( tab + 1 ) ), P = d.p || [];
			for ( let k = 0; k < P.length; k += 4 ) {

				const type = P[ k ];
				let x = P[ k + 1 ], z = P[ k + 2 ];
				if ( type === 3 ) { x -= Math.sin( P[ k + 3 ] ) * 1.4; z -= Math.cos( P[ k + 3 ] ) * 1.4; }
				const c = count[ type ] || ( count[ type ] = [ 0, 0 ] );
				c[ 0 ] ++;
				const [ dep, why ] = depthIn( d, x, z );
				if ( dep > MARGIN ) { c[ 1 ] ++; found.push( { type, name: NAME[ type ], x, z, depth: + dep.toFixed( 2 ), why, chunk: line.slice( 0, tab ) } ); }

			}

		}

	}

	found.sort( ( a, b ) => b.depth - a.depth );
	console.log( 'tüüp                kokku   sõiduteel' );
	for ( const t in count ) console.log( ( NAME[ t ] || t ).padEnd( 18 ), String( count[ t ][ 0 ] ).padStart( 7 ), String( count[ t ][ 1 ] ).padStart( 10 ) );
	const by = {}; for ( const f of found ) by[ f.why ] = ( by[ f.why ] || 0 ) + 1;
	console.log( 'mille järgi:', by );
	for ( const f of found.slice( 0, 15 ) ) console.log( f.name.padEnd( 15 ), 'x', f.x, 'z', f.z, 'sügavus', f.depth, f.why );
	mkdirSync( '.cache', { recursive: true } );
	writeFileSync( '.cache/prop-check.json', JSON.stringify( found ) );

}
