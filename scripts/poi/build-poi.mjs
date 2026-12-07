// Points of interest for Tallinn Racing: the viewpoints, the new sprints and the 100 Tallinn tokens (Dec 2026).
// Run after the city data is in public/city (node scripts/fetch-city.mjs):   node scripts/poi/build-poi.mjs
// Writes src/poi-data.json. Positions are in game metres (x east, z south, y up), the same frame as city/game.json.
//
//   views    the 19 coordinates Martin gave, exactly there (not moved to a road); y from the nearest road, else the terrain
//   sprints  start and finish snapped to the nearest street (kind 1..2, not a bridge or a tunnel), start heading along the street
//   tokens   100 of them on the main roads (kind 1: motorway to secondary), spread over the whole play area (farthest point
//            sampling), never on a bridge or in a tunnel, never next to a junction
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { toLest } from '../../src/lest.js';

const OE = 542000, ON = 6589000;
const ll = ( lat, lon ) => { const { E, N } = toLest( lat, lon ); return [ E - OE, - ( N - ON ) ]; };
const AREA = JSON.parse( readFileSync( new URL( '../area.json', import.meta.url ), 'utf8' ) ).map( ( [ E, N ] ) => [ E - OE, - ( N - ON ) ] );
const inside = ( x, z ) => { let c = false; for ( let i = 0, j = AREA.length - 1; i < AREA.length; j = i ++ ) { const [ xi, zi ] = AREA[ i ], [ xj, zj ] = AREA[ j ]; if ( ( zi > z ) !== ( zj > z ) && x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi ) c = ! c; } return c; };
const r2 = v => Math.round( v * 100 ) / 100;

// ---- every road piece of the map ----
const DIR = new URL( '../../public/city/', import.meta.url ).pathname;
const pieces = []; // { k kind, w width, one oneway, x[], z[], y[] }
const seen = new Set();
for ( const f of readdirSync( DIR ) ) {

	if ( ! /^pk_o_/.test( f ) ) continue;
	for ( const line of readFileSync( DIR + f, 'utf8' ).split( '\n' ) ) {

		const tab = line.indexOf( '\t' );
		if ( tab < 0 ) continue;
		const d = JSON.parse( line.slice( tab + 1 ) );
		for ( const w of d.w || [] ) {

			const [ kind, width, , oneway, type ] = w, P = w[ 7 ], Y = w[ 9 ];
			if ( kind > 3 || type ) continue; // cars only; no bridge, no tunnel
			const id = w[ 12 ] !== undefined && w[ 12 ] !== null ? w[ 12 ] + ':' + P[ 0 ] + ',' + P[ 1 ] + ',' + P.length : null;
			if ( id ) { if ( seen.has( id ) ) continue; seen.add( id ); }
			const n = P.length / 2, x = new Float32Array( n ), z = new Float32Array( n ), y = new Float32Array( n );
			for ( let i = 0; i < n; i ++ ) { x[ i ] = P[ i * 2 ]; z[ i ] = P[ i * 2 + 1 ]; y[ i ] = Y && Y[ i ] !== undefined ? Y[ i ] : 0; }
			pieces.push( { k: kind, w: width, one: !! oneway, x, z, y } );

		}

	}

}

console.log( 'road pieces', pieces.length );

// ---- spatial grid of road segments (100 m cells) ----
const CELL = 100, grid = new Map();
const put = ( cx, cz, s ) => { const key = cx + ',' + cz; let a = grid.get( key ); if ( ! a ) grid.set( key, a = [] ); a.push( s ); };
pieces.forEach( ( p, pi ) => {

	for ( let i = 0; i + 1 < p.x.length; i ++ ) {

		const s = [ pi, i ];
		const x0 = Math.min( p.x[ i ], p.x[ i + 1 ] ), x1 = Math.max( p.x[ i ], p.x[ i + 1 ] ), z0 = Math.min( p.z[ i ], p.z[ i + 1 ] ), z1 = Math.max( p.z[ i ], p.z[ i + 1 ] );
		for ( let cx = Math.floor( x0 / CELL ); cx <= Math.floor( x1 / CELL ); cx ++ ) for ( let cz = Math.floor( z0 / CELL ); cz <= Math.floor( z1 / CELL ); cz ++ ) put( cx, cz, s );

	}

} );

// nearest point on a road of kind <= maxKind within maxD: { d, x, z, y, yaw, p }
function nearest( x, z, maxKind, maxD = 400 ) {

	let best = null;
	const R = Math.ceil( maxD / CELL );
	for ( let gx = - R; gx <= R; gx ++ ) for ( let gz = - R; gz <= R; gz ++ ) for ( const [ pi, i ] of grid.get( ( Math.floor( x / CELL ) + gx ) + ',' + ( Math.floor( z / CELL ) + gz ) ) || [] ) {

		const p = pieces[ pi ];
		if ( p.k > maxKind ) continue;
		const ax = p.x[ i ], az = p.z[ i ], bx = p.x[ i + 1 ], bz = p.z[ i + 1 ], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
		const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / L2 ) );
		const px = ax + dx * t, pz = az + dz * t, d = Math.hypot( x - px, z - pz );
		if ( d < maxD && ( ! best || d < best.d ) ) best = { d, x: px, z: pz, y: p.y[ i ] + ( p.y[ i + 1 ] - p.y[ i ] ) * t, yaw: Math.atan2( dx, dz ), p, i };

	}

	return best;

}

// terrain height (m) from the smoothed tiles s_<tx>_<ty>.bin: 401 x 401 samples a 2 km tile, 5 cm steps, 5 m grid
const tiles = new Map();
function terrain( x, z ) {

	const E = x + OE, N = - z + ON, tx = Math.floor( ( E - 526000 ) / 2000 ), ty = Math.floor( ( N - 6570000 ) / 2000 ), key = tx + '_' + ty;
	if ( ! tiles.has( key ) ) { try { const b = readFileSync( DIR + 's_' + key + '.bin' ); tiles.set( key, new Int16Array( b.buffer, b.byteOffset, b.length / 2 ) ); } catch { tiles.set( key, null ); } }
	const d = tiles.get( key );
	if ( ! d ) return null;
	const gx = ( E - 526000 - tx * 2000 ) / 5, gy = ( N - 6570000 - ty * 2000 ) / 5, x0 = Math.min( 399, Math.floor( gx ) ), y0 = Math.min( 399, Math.floor( gy ) ), ax = gx - x0, ay = gy - y0;
	const a = d[ y0 * 401 + x0 ], b = d[ y0 * 401 + x0 + 1 ], c = d[ ( y0 + 1 ) * 401 + x0 ], f = d[ ( y0 + 1 ) * 401 + x0 + 1 ];
	return ( ( a * ( 1 - ax ) + b * ax ) * ( 1 - ay ) + ( c * ( 1 - ax ) + f * ax ) * ay ) / 20;

}

const out = { views: [], sprints: [], tokens: [] };

// ---- the viewpoints ----
// name, lat, lon. The one on Nõmme tee is Martin's "Staap". The others carry the name of the nearest landmark.
const VIEWS = [
	[ 'Staap', 59.41747895847878, 24.720578519228404 ],
	[ 'Raekoja plats', 59.437393539937275, 24.74515876895357 ],
	[ 'Noblessner', 59.45192337315326, 24.72941480326682 ],
	[ 'Paljassaare', 59.472850642227314, 24.72211153457791 ],
	[ 'Kakumäe', 59.4497774469384, 24.604601192371806 ],
	[ 'Nõmme turg', 59.389278879351316, 24.683868732531803 ],
	[ 'Tabasalu kardirada', 59.41180942994598, 24.546185892760146 ],
	[ 'Meriküla', 59.45553838715695, 24.483637220901976 ],
	[ 'Pelguranna', 59.44211700319223, 24.68634758889739 ],
	[ 'Balti jaam', 59.44056414906961, 24.73395949468276 ],
	[ 'Maarjamäe', 59.455716984061496, 24.811138966918765 ],
	[ 'Pirita', 59.4654782049393, 24.82915781288809 ],
	[ 'Rohuneeme', 59.5660420301894, 24.796361955630278 ],
	[ 'Kloostrimetsa', 59.47254230840727, 24.88742480925389 ],
	[ 'Muuga sadam', 59.48957820900889, 24.967289729483525 ],
	[ 'IKEA Kurna', 59.338928111333736, 24.8261874701407 ],
	[ 'Jõgisoo ringtee', 59.313205189135665, 24.57520534635317 ],
	[ 'Kadriorg', 59.43791295270653, 24.794522612416987 ],
	[ 'Väike-Õismäe', 59.414859445308785, 24.64787557870851 ],
	[ 'Vabaduse väljak', 59.43375729862993, 24.74405917094321 ], // Martin, 7 Dec 2026: the middle of the square (src/poi-data.json looks at the Victory Column)
];
const OLD = ll( 59.437393539937275, 24.74515876895357 ); // the Old Town: the default view out of town
for ( const [ name, la, lo ] of VIEWS ) {

	const [ x, z ] = ll( la, lo ), n = nearest( x, z, 3, 120 );
	const ins = inside( x, z );
	// the view the camera starts on: towards the Old Town, or from the coast towards the open sea when it is close to it
	const far = Math.hypot( OLD[ 0 ] - x, OLD[ 1 ] - z ) > 1500;
	const look = name === 'Vabaduse väljak' ? [ 168, 299 ] : far ? OLD : [ x, z - 2000 ]; // the square's view looks at the Victory Column
	out.views.push( [ name, r2( x ), r2( z ), r2( n && n.d < 12 ? n.y : terrain( x, z ) ?? ( n ? n.y : 0 ) ), Math.round( look[ 0 ] ), Math.round( look[ 1 ] ) ] );
	console.log( 'view', name.padEnd( 20 ), 'y', out.views[ out.views.length - 1 ][ 3 ], 'road', n ? n.d.toFixed( 1 ) + ' m kind ' + n.p.k : 'none within 120 m', ins ? '' : ' OUTSIDE THE PLAY AREA' );

}

// ---- sprints ----
const SPR = [
	[ 'Laagri - Muuga', 59.31386675714052, 24.576547292975455, 59.48509843401566, 25.019208008937678 ],
	[ 'Tabasalu - Vaskjala', 59.42942552927134, 24.548138290893625, 59.359492475455305, 24.924799683026087 ],
	[ 'Aaviku - Kopli', 59.34042501089982, 24.90222105928672, 59.46169832613707, 24.667009755145315 ],
	[ 'Kopli - Leppneeme', 59.46341400736421, 24.678397306573817, 59.550547611069554, 24.866393268862105 ],
];
for ( const [ name, la, lo, lb, lob ] of SPR ) {

	const A = ll( la, lo ), B = ll( lb, lob );
	// the nearest street inside the play area (a point outside the wall is brought to the closest street that is inside)
	const snap = ( [ x, z ] ) => {

		for ( const D of [ 150, 600, 1500, 4000 ] ) {

			let best = null;
			const R = Math.ceil( D / CELL );
			for ( let gx = - R; gx <= R; gx ++ ) for ( let gz = - R; gz <= R; gz ++ ) for ( const [ pi, i ] of grid.get( ( Math.floor( x / CELL ) + gx ) + ',' + ( Math.floor( z / CELL ) + gz ) ) || [] ) {

				const p = pieces[ pi ];
				if ( p.k > 2 ) continue;
				const ax = p.x[ i ], az = p.z[ i ];
				if ( ! inside( ax, az ) ) continue;
				const d = Math.hypot( x - ax, z - az );
				if ( d < D && ( ! best || d < best.d ) ) best = { d, x: ax, z: az, y: p.y[ i ], yaw: Math.atan2( p.x[ i + 1 ] - ax, p.z[ i + 1 ] - az ), p, i };

			}

			if ( best ) return best;

		}

		return null;

	};
	const a = snap( A ), b = snap( B );
	if ( ! a || ! b ) { console.log( 'sprint skipped', name ); continue; }
	// start heading: along the street, the direction that points more towards the finish
	const want = Math.atan2( b.x - a.x, b.z - a.z );
	let yaw = a.yaw; if ( Math.cos( yaw - want ) < 0 ) yaw += Math.PI;
	out.sprints.push( { name, a: [ r2( a.x ), r2( a.z ), r2( a.y ), r2( yaw ) ], b: [ r2( b.x ), r2( b.z ), r2( b.y ) ], air: Math.round( Math.hypot( a.x - b.x, a.z - b.z ) ) } );
	console.log( 'sprint', name.padEnd( 22 ), 'start moved', Math.round( Math.hypot( a.x - A[ 0 ], a.z - A[ 1 ] ) ), 'm, finish moved', Math.round( Math.hypot( b.x - B[ 0 ], b.z - B[ 1 ] ) ), 'm,', ( Math.hypot( a.x - b.x, a.z - b.z ) / 1000 ).toFixed( 1 ), 'km as the crow flies' );

}

// ---- the 100 Tallinn tokens ----
// candidates: a point every ~45 m along main roads (kind 1), wide enough to be a real road, away from the ends of a piece
const cand = [];
for ( const p of pieces ) {

	if ( p.k !== 1 || p.w < 7 ) continue;
	let acc = 0;
	for ( let i = 0; i + 1 < p.x.length; i ++ ) {

		const dx = p.x[ i + 1 ] - p.x[ i ], dz = p.z[ i + 1 ] - p.z[ i ], L = Math.hypot( dx, dz );
		for ( ; acc < L; acc += 45 ) {

			const t = acc / L, x = p.x[ i ] + dx * t, z = p.z[ i ] + dz * t;
			if ( ! inside( x, z ) ) continue;
			// not next to a junction: no other road of kind <= 3 crossing nearby, except this very street
			const bad = nearJunction( x, z, p );
			if ( bad ) continue;
			// in the lane: a quarter of the width to the right of the direction of travel, for a two-way road
			const ux = dx / L, uz = dz / L, off = p.one ? 0 : p.w / 4;
			// x east, z south: the right of a heading (ux, uz) is (-uz, ux)
			cand.push( { x: x - uz * off, z: z + ux * off, y: p.y[ i ] + ( p.y[ i + 1 ] - p.y[ i ] ) * t } );

		}

		acc -= L;

	}

}

// a junction is where pieces of other roads start or end close to the point
function nearJunction( x, z, own ) {

	const R = 1;
	for ( let gx = - R; gx <= R; gx ++ ) for ( let gz = - R; gz <= R; gz ++ ) for ( const [ pi, i ] of grid.get( ( Math.floor( x / CELL ) + gx ) + ',' + ( Math.floor( z / CELL ) + gz ) ) || [] ) {

		const p = pieces[ pi ];
		if ( p === own || p.k > 2 ) continue;
		for ( const e of [ 0, p.x.length - 1 ] ) if ( Math.hypot( p.x[ e ] - x, p.z[ e ] - z ) < 30 ) return true;

	}

	return false;

}

console.log( 'token candidates', cand.length );
// farthest point sampling: the first one is the one nearest the centre, each next is the candidate farthest from all taken
const taken = [], dmin = new Float64Array( cand.length ).fill( Infinity );
let first = 0, fd = Infinity;
cand.forEach( ( c, i ) => { const d = Math.hypot( c.x - OLD[ 0 ], c.z - OLD[ 1 ] ); if ( d < fd ) { fd = d; first = i; } } );
let pick = first;
while ( taken.length < 100 ) {

	const c = cand[ pick ];
	taken.push( c );
	let nxt = - 1, nd = - 1;
	for ( let i = 0; i < cand.length; i ++ ) {

		const d = Math.hypot( cand[ i ].x - c.x, cand[ i ].z - c.z );
		if ( d < dmin[ i ] ) dmin[ i ] = d;
		if ( dmin[ i ] > nd ) { nd = dmin[ i ]; nxt = i; }

	}

	pick = nxt;

}

for ( const c of taken ) out.tokens.push( [ r2( c.x ), r2( c.z ), r2( c.y ) ] );
let md = Infinity;
for ( let i = 0; i < taken.length; i ++ ) for ( let j = i + 1; j < taken.length; j ++ ) md = Math.min( md, Math.hypot( taken[ i ].x - taken[ j ].x, taken[ i ].z - taken[ j ].z ) );
console.log( 'tokens', out.tokens.length, 'closest pair', Math.round( md ), 'm' );
writeFileSync( new URL( '../../src/poi-data.json', import.meta.url ), JSON.stringify( out ) );
console.log( 'written src/poi-data.json' );
