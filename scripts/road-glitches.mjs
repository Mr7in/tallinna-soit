// Road glitch finder: places where the drawn carriageway jumps in width with no taper.
// Reads the packed road chunks (public/city/pk_o_*.txt) exactly as the game draws them (width, lane count and the
// taper data X of each piece, see src/roads.js widthFn) and looks at every node where two car road pieces continue
// each other (directions within 35 degrees). If the drawn widths there differ by more than LIMIT metres, it is a
// square jump on screen ("3 lanes suddenly become 2").
//
//   node scripts/road-glitches.mjs            -> summary, .cache/road-glitches.json and .cache/road-glitches.html
//   node scripts/road-glitches.mjs --limit 0.8
//
// Kinds of finding:
//   jump   two ways meet end to end, the widths differ (the most visible kind)
//   split  one two-way road turns into two one-way carriageways (or back), the widths do not add up
//   lanes  same width but the lane count differs (lane lines jump sideways)
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';

const DIR = process.env.CITY_DIR || 'public/city', ORIGIN_E = 542000, ORIGIN_N = 6589000;
const arg = k => { const i = process.argv.indexOf( k ); return i > 0 ? process.argv[ i + 1 ] : null; };
const LIMIT = + ( arg( '--limit' ) || 1.0 ); // metres of width difference that show as a step
const ANGLE = 35 * Math.PI / 180;
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );
const CLASS = { 1: 'magistraal', 2: 'tänav', 3: 'teenindustee' };

// ---------- L-EST97 -> WGS84 (Lambert conformal conic, GRS80) for map links ----------
function toLatLon( E, N ) {

	const a = 6378137, f = 1 / 298.257222101, e = Math.sqrt( 2 * f - f * f ), d = Math.PI / 180;
	const p1 = 58 * d, p2 = ( 59 + 20 / 60 ) * d, p0 = 57.51755393055556 * d, l0 = 24 * d, FE = 500000, FN = 6375000;
	const m = p => Math.cos( p ) / Math.sqrt( 1 - e * e * Math.sin( p ) ** 2 );
	const t = p => Math.tan( Math.PI / 4 - p / 2 ) / ( ( 1 - e * Math.sin( p ) ) / ( 1 + e * Math.sin( p ) ) ) ** ( e / 2 );
	const n = ( Math.log( m( p1 ) ) - Math.log( m( p2 ) ) ) / ( Math.log( t( p1 ) ) - Math.log( t( p2 ) ) );
	const F = m( p1 ) / ( n * t( p1 ) ** n ), r0 = a * F * t( p0 ) ** n;
	const x = E - FE, y = r0 - ( N - FN ), r = Math.sign( n ) * Math.hypot( x, y ), tt = ( r / ( a * F ) ) ** ( 1 / n );
	let p = Math.PI / 2 - 2 * Math.atan( tt );
	for ( let i = 0; i < 8; i ++ ) p = Math.PI / 2 - 2 * Math.atan( tt * ( ( 1 - e * Math.sin( p ) ) / ( 1 + e * Math.sin( p ) ) ) ** ( e / 2 ) );
	return [ p / d, ( Math.atan2( x, y ) / n + l0 ) / d ];

}

// ---------- street names (streets.json lines, whole metres) ----------
const S = JSON.parse( readFileSync( DIR + '/streets.json', 'utf8' ) );
const nameGrid = new Map();
for ( const L of S.lines ) for ( let k = 1; k + 3 < L.length; k += 2 ) {

	const ax = L[ k ], az = L[ k + 1 ], bx = L[ k + 2 ], bz = L[ k + 3 ];
	for ( let gx = Math.floor( Math.min( ax, bx ) / 50 ); gx <= Math.floor( Math.max( ax, bx ) / 50 ); gx ++ ) for ( let gz = Math.floor( Math.min( az, bz ) / 50 ); gz <= Math.floor( Math.max( az, bz ) / 50 ); gz ++ ) {

		const key = gx + ',' + gz; let c = nameGrid.get( key ); if ( ! c ) nameGrid.set( key, c = [] ); c.push( [ L[ 0 ], ax, az, bx, bz ] );

	}

}

function nameAt( x, z ) {

	let best = null, bd = 20 * 20;
	const c = nameGrid.get( Math.floor( x / 50 ) + ',' + Math.floor( z / 50 ) ) || [];
	for ( const [ i, ax, az, bx, bz ] of c ) {

		const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * vx + ( z - az ) * vz ) / L2 ) );
		const d = ( ax + vx * t - x ) ** 2 + ( az + vz * t - z ) ** 2;
		if ( d < bd ) { bd = d; best = S.names[ i ]; }

	}

	return best;

}

// ---------- every car road piece end ----------
function widthAt( w, s ) {

	const X = w[ 11 ];
	let width = w[ 1 ];
	if ( ! X ) return width;
	const L = X[ 2 ], base = w[ 1 ];
	if ( X[ 3 ] ) width += ( X[ 4 ] - base ) * ( 1 - ease( s / X[ 3 ] ) );
	if ( X[ 7 ] ) width += ( X[ 8 ] - base ) * ( 1 - ease( ( L - s ) / X[ 7 ] ) );
	return width;

}

const through = new Map(); // node key a street passes through -> the widest such street
const ends = new Map(); // node key -> [ { w, dx, dz, width, lanes, oneway, kind, type } ]
let pieces = 0;
for ( const f of readdirSync( DIR ).filter( f => /^pk_o_.*\.txt$/.test( f ) ) ) {

	for ( const line of readFileSync( DIR + '/' + f, 'utf8' ).split( '\n' ) ) {

		const tab = line.indexOf( '\t' );
		if ( tab < 0 ) continue;
		const d = JSON.parse( line.slice( tab + 1 ) );
		for ( const w of d.w || [] ) {

			const [ kind, width, lanes, oneway, type, , surf, flat ] = w;
			if ( kind > 3 || type === 2 || ! flat || flat.length < 4 ) continue; // car roads on the ground and on bridges
			pieces ++;
			const n = flat.length / 2, X = w[ 11 ];
			let len = 0;
			for ( let k = 1; k < n; k ++ ) len += Math.hypot( flat[ k * 2 ] - flat[ k * 2 - 2 ], flat[ k * 2 + 1 ] - flat[ k * 2 - 1 ] );
			const s0 = X ? X[ 1 ] : 0, s1 = s0 + len;
			// at a way's own ends the build may have matched it to its neighbour: taper length and the neighbour's lane count
			const L = X ? X[ 2 ] : len, tpOf = s => ! X ? null : s < 0.5 ? [ X[ 3 ], X[ 5 ] ] : s > L - 0.5 ? [ X[ 7 ], X[ 9 ] ] : null;
			const add = ( i, j, s ) => {

				// direction towards a point at least 6 m along, as the map build pairs ways (prepare-extra outDir)
				const x = flat[ i * 2 ], z = flat[ i * 2 + 1 ], st = j > i ? 1 : - 1;
				while ( Math.hypot( flat[ j * 2 ] - x, flat[ j * 2 + 1 ] - z ) < 6 && j + st >= 0 && j + st < n ) j += st;
				const dx = flat[ j * 2 ] - x, dz = flat[ j * 2 + 1 ] - z, dl = Math.hypot( dx, dz ) || 1;
				const key = Math.round( x * 5 ) + ',' + Math.round( z * 5 );
				let e = ends.get( key ); if ( ! e ) ends.set( key, e = [] );
				// one way piece split at a chunk border shows up twice at the same point with the same direction: keep one
				if ( e.some( o => o.width === widthAt( w, s ) && Math.abs( o.dx - dx / dl ) < 0.02 && Math.abs( o.dz - dz / dl ) < 0.02 ) ) return;
				const tp = tpOf( s );
				e.push( { x, z, dx: dx / dl, dz: dz / dl, width: widthAt( w, s ), matched: !! tp && tp[ 1 ] >= 0, tapered: !! tp && tp[ 0 ] > 0, base: width, lanes, oneway, kind, type, surf, mark: X ? X[ 0 ] : 0 } );

			};

			add( 0, 1, s0 ); add( n - 1, n - 2, s1 );
			// a street that runs on through a node (no end there) makes it a junction too
			for ( let k = 1; k < n - 1; k ++ ) { const key = Math.round( flat[ k * 2 ] * 5 ) + ',' + Math.round( flat[ k * 2 + 1 ] * 5 ); through.set( key, Math.max( through.get( key ) || 0, width ) ); }

		}

	}

}

// ---------- compare the pieces that continue each other ----------
const found = [];
for ( const [ key, e ] of ends ) {

	if ( e.length < 2 ) continue;
	const passes = through.get( key ) || 0;
	// outgoing directions point away from the node: a straight continuation has them opposite. Each piece is paired only
	// with its straightest continuation, and only when that is mutual (at a slip road the mainline pairs with the mainline)
	const bend = ( a, b ) => Math.acos( Math.max( - 1, Math.min( 1, - ( a.dx * b.dx + a.dz * b.dz ) ) ) );
	const bestOf = a => { let q = null, bq = ANGLE; for ( const o of e ) if ( o !== a && bend( a, o ) < bq ) { bq = bend( a, o ); q = o; } return q; };
	for ( let i = 0; i < e.length; i ++ ) for ( let j = i + 1; j < e.length; j ++ ) {

		const a = e[ i ], b = e[ j ];
		if ( bestOf( a ) !== b || bestOf( b ) !== a ) continue;
		const others = e.filter( o => o !== a && o !== b );
		// a two-way road meeting two one-way carriageways at the same node: compare with their sum
		const split = others.length && ( a.oneway !== b.oneway ) && others.some( o => o.oneway && Math.acos( Math.max( - 1, Math.min( 1, ( o.dx * ( a.oneway ? a.dx : b.dx ) + o.dz * ( a.oneway ? a.dz : b.dz ) ) ) ) ) < ANGLE );
		const dw = Math.abs( a.width - b.width );
		let kindOf = null;
		if ( split ) {

			// the two one-way carriageways together should be about as wide as the two-way road
			const two = a.oneway ? b : a, one = a.oneway ? a : b;
			const twin = others.filter( o => o.oneway && o.dx * one.dx + o.dz * one.dz > 0 );
			const sum = one.width + ( twin.length ? Math.max( ...twin.map( o => o.width ) ) : 0 );
			if ( dw > LIMIT && Math.abs( two.width - sum ) > LIMIT * 2 ) kindOf = 'split';

		}
		else if ( dw > LIMIT ) kindOf = 'jump';
		// lane lines that run on from the neighbour (the build matched them) are fine
		else if ( a.lanes !== b.lanes && a.mark && b.mark && a.oneway === b.oneway && ! a.matched && ! b.matched ) kindOf = 'lanes';
		if ( ! kindOf ) continue;
		// where it is: in the middle of a road (only these two pieces meet), where a ramp leaves or joins (a third piece
		// leaves at a shallow angle, so the mainline loses or gains the ramp's lane), or at a junction of cross streets
		const shallow = o => [ a, b ].some( p => Math.acos( Math.max( - 1, Math.min( 1, o.dx * p.dx + o.dz * p.dz ) ) ) < 40 * Math.PI / 180 );
		const cross = Math.max( passes, ...others.filter( o => ! shallow( o ) ).map( o => o.width ) );
		// a junction hides the step only if the cross street is wide enough to cover it (a 3 m drive across a road that
		// narrows from 14 to 7 m leaves the step in plain view)
		const hidden = cross >= Math.min( 6, Math.abs( a.width - b.width ) * 1.5 );
		let where = cross > 0 ? ( hidden ? 'junction' : 'drive' ) : ! others.length ? 'mid' : others.every( shallow ) ? 'ramp' : 'junction';
		// a fork: the wide road splits into the narrow one and another branch, and the two branches together are at least as
		// wide (or two roads join into one). The wide end then sits between both branches, nothing sticks out.
		const wide = a.width > b.width ? a : b, narrow = wide === a ? b : a;
		if ( where !== 'junction' && others.some( o => o.dx * narrow.dx + o.dz * narrow.dz > Math.cos( 70 * Math.PI / 180 ) && o.width + narrow.width >= wide.width - LIMIT ) ) where = 'junction';
		// at a ramp a mainline that loses (or gains) exactly the ramp's lanes is a lane drop as built; still a square step on
		// screen, but a smaller one than a lane count that is simply wrong
		const rampLanes = where === 'ramp' ? others.reduce( ( t, o ) => t + o.lanes, 0 ) : 0;
		const drop = where === 'ramp' && Math.abs( a.lanes - b.lanes ) === rampLanes;
		const E = a.x + ORIGIN_E, N = - a.z + ORIGIN_N, [ lat, lon ] = toLatLon( E, N );
		const kind = Math.min( a.kind, b.kind );
		found.push( {
			type: kindOf, where, drop, street: nameAt( a.x, a.z ) || '(nimeta)', cls: CLASS[ kind ], major: kind === 1,
			x: + a.x.toFixed( 1 ), z: + a.z.toFixed( 1 ), lat: + lat.toFixed( 6 ), lon: + lon.toFixed( 6 ),
			widths: [ + a.width.toFixed( 1 ), + b.width.toFixed( 1 ) ], lanes: [ a.lanes, b.lanes ], oneway: [ a.oneway, b.oneway ],
			bridge: a.type === 1 || b.type === 1, dw: + dw.toFixed( 1 ), joint: e.length,
		} );

	}

}

// worst first: major roads, then size of the step
const score = f => ( f.where === 'junction' ? 0 : 200 ) + ( f.major ? 100 : 0 ) + ( f.type === 'jump' ? 20 : f.type === 'split' ? 10 : 0 ) + f.dw;
found.sort( ( p, q ) => score( q ) - score( p ) );

const by = ( k, list = found ) => { const m = new Map(); for ( const f of list ) m.set( k( f ), ( m.get( k( f ) ) || 0 ) + 1 ); return [ ...m ].sort( ( p, q ) => q[ 1 ] - p[ 1 ] ); };
mkdirSync( '.cache', { recursive: true } );
writeFileSync( '.cache/road-glitches.json', JSON.stringify( found, null, 1 ) );

console.log( `car road pieces: ${ pieces }, nodes with a continuation checked: ${ ends.size }` );
console.log( `findings (step > ${ LIMIT } m): ${ found.length }` );
for ( const [ t, n ] of by( f => f.type ) ) console.log( `  ${ t }: ${ n }` );
for ( const [ t, n ] of by( f => f.where + ' ' + f.type + ( f.major ? ' magistraal' : '' ) ) ) console.log( `  ${ t }: ${ n }` );
for ( const [ t, n ] of by( f => f.cls ) ) console.log( `  ${ t }: ${ n }` );
console.log( `  on bridges: ${ found.filter( f => f.bridge ).length }` );
console.log( `  2 m or more: ${ found.filter( f => f.dw >= 2 ).length }, 3 m or more: ${ found.filter( f => f.dw >= 3 ).length }` );
console.log( 'streets with most findings (major roads, not at junctions):' );
for ( const [ s, n ] of by( f => f.street, found.filter( f => f.major && f.where !== 'junction' ) ).slice( 0, 30 ) ) console.log( `  ${ String( n ).padStart( 4 ) }  ${ s }` );

// ---------- data for the findings page (scripts/road-glitches-page.html reads it) ----------
const T = [ 'jump', 'split', 'lanes' ], Wh = [ 'mid', 'ramp', 'junction', 'drive' ], names = [], nIdx = new Map();
const nameId = n => { if ( ! nIdx.has( n ) ) { nIdx.set( n, names.length ); names.push( n ); } return nIdx.get( n ); };
const rows = found.map( f => [ T.indexOf( f.type ), Wh.indexOf( f.where ), f.major ? 1 : 0, Math.round( f.x ), Math.round( f.z ), f.widths[ 0 ], f.widths[ 1 ], f.lanes[ 0 ], f.lanes[ 1 ], nameId( f.street ), f.lat, f.lon, f.bridge ? 1 : 0, f.drop ? 1 : 0 ] );
mkdirSync( '.cache/road-glitches', { recursive: true } );
writeFileSync( '.cache/road-glitches/data.json', JSON.stringify( { limit: LIMIT, made: new Date().toLocaleDateString( 'sv-SE', { timeZone: 'Europe/Tallinn' } ), names, rows, streets: S.lines } ) );
writeFileSync( '.cache/road-glitches/index.html', readFileSync( 'scripts/road-glitches-page.html', 'utf8' ) );
console.log( 'wrote .cache/road-glitches.json and .cache/road-glitches/ (index.html + data.json)' );
