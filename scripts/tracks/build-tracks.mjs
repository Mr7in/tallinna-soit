// The extra race circuits (Dec 2026): routed on OpenStreetMap with real traffic rules by scripts/tracks/route.py, then laid
// here on the game's own carriageways (the city base map moved them off the OSM centre lines) with their road heights.
// The map does not have to be rebuilt: src/poi.js adds these to city/game.json when the game loads.
//
//   python3 scripts/tracks/osm_graph.py Tallinn.osm.gz graph.pkl      (bbbike extract, as for the map)
//   python3 scripts/tracks/route.py graph.pkl routes.json
//   node scripts/tracks/build-tracks.mjs routes.json                    (needs public/city: node scripts/fetch-city.mjs)
// Writes src/tracks-data.json: [ { id, name, len, pts: [ x, z, y, ... ], gates, r: { len, pts, gates } } ]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { toLest } from '../../src/lest.js';

const OE = 542000, ON = 6589000;
const ll = ( lat, lon ) => { const { E, N } = toLest( lat, lon ); return [ E - OE, - ( N - ON ) ]; };
const AREA = JSON.parse( readFileSync( new URL( '../area.json', import.meta.url ), 'utf8' ) ).map( ( [ E, N ] ) => [ E - OE, - ( N - ON ) ] );
const inside = ( x, z ) => { let c = false; for ( let i = 0, j = AREA.length - 1; i < AREA.length; j = i ++ ) { const [ xi, zi ] = AREA[ i ], [ xj, zj ] = AREA[ j ]; if ( ( zi > z ) !== ( zj > z ) && x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi ) c = ! c; } return c; };
const r2 = v => Math.round( v * 100 ) / 100;

// ---- every car road piece of the map (bridges and tunnels too: a circuit drives over and under them) ----
const DIR = new URL( '../../public/city/', import.meta.url ).pathname;
const pieces = [], seen = new Set();
for ( const f of readdirSync( DIR ) ) {

	if ( ! /^pk_o_/.test( f ) ) continue;
	for ( const line of readFileSync( DIR + f, 'utf8' ).split( '\n' ) ) {

		const tab = line.indexOf( '\t' );
		if ( tab < 0 ) continue;
		const d = JSON.parse( line.slice( tab + 1 ) );
		for ( const w of d.w || [] ) {

			const [ kind, width, , oneway ] = w, P = w[ 7 ], Y = w[ 9 ];
			if ( kind > 3 || ! P || P.length < 4 ) continue;
			const id = P[ 0 ] + ',' + P[ 1 ] + ',' + P.length;
			if ( seen.has( id ) ) continue;
			seen.add( id );
			const n = P.length / 2, x = new Float32Array( n ), z = new Float32Array( n ), y = new Float32Array( n );
			for ( let i = 0; i < n; i ++ ) { x[ i ] = P[ i * 2 ]; z[ i ] = P[ i * 2 + 1 ]; y[ i ] = Y && Y[ i ] !== undefined ? Y[ i ] : 0; }
			pieces.push( { k: kind, w: width, one: !! oneway, x, z, y } );

		}

	}

}

const CELL = 50, grid = new Map();
pieces.forEach( ( p, pi ) => {

	for ( let i = 0; i + 1 < p.x.length; i ++ ) {

		const x0 = Math.min( p.x[ i ], p.x[ i + 1 ] ), x1 = Math.max( p.x[ i ], p.x[ i + 1 ] ), z0 = Math.min( p.z[ i ], p.z[ i + 1 ] ), z1 = Math.max( p.z[ i ], p.z[ i + 1 ] );
		for ( let cx = Math.floor( x0 / CELL ); cx <= Math.floor( x1 / CELL ); cx ++ ) for ( let cz = Math.floor( z0 / CELL ); cz <= Math.floor( z1 / CELL ); cz ++ ) {

			const key = cx + ',' + cz; let a = grid.get( key ); if ( ! a ) grid.set( key, a = [] ); a.push( [ pi, i ] );

		}

	}

} );

// the game's carriageway under a route point: within 18 m, running the same way (a one-way piece in the travel direction,
// so a dual carriageway snaps to its own side); higher vertical match wins at bridges (prefer = last height)
function snap( x, z, hx, hz, lastY ) {

	let best = null;
	for ( let gx = - 1; gx <= 1; gx ++ ) for ( let gz = - 1; gz <= 1; gz ++ ) for ( const [ pi, i ] of grid.get( ( Math.floor( x / CELL ) + gx ) + ',' + ( Math.floor( z / CELL ) + gz ) ) || [] ) {

		const p = pieces[ pi ], ax = p.x[ i ], az = p.z[ i ], dx = p.x[ i + 1 ] - ax, dz = p.z[ i + 1 ] - az, L = Math.hypot( dx, dz ) || 1;
		const dot = ( dx * hx + dz * hz ) / L;
		if ( p.one ? dot < 0.6 : Math.abs( dot ) < 0.6 ) continue;
		const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( L * L ) ) );
		const px = ax + dx * t, pz = az + dz * t, y = p.y[ i ] + ( p.y[ i + 1 ] - p.y[ i ] ) * t;
		let d = Math.hypot( x - px, z - pz );
		if ( d > 18 ) continue;
		if ( lastY !== null ) d += Math.abs( y - lastY ) * 2; // stay on the level you are on (bridge over a street)
		if ( ! best || d < best.d ) best = { d, x: px, z: pz, y };

	}

	return best;

}

// a lap: OSM polyline (lat, lon) -> points every ~5 m on the game's carriageways
function lay( ll2, back = 0 ) {

	const P = ll2.map( ( [ la, lo ] ) => ll( la, lo ) );
	P.push( P[ 0 ] );
	const out = [];
	let lastY = null, miss = 0, outside = 0;
	for ( let k = 0; k + 1 < P.length; k ++ ) {

		const [ ax, az ] = P[ k ], [ bx, bz ] = P[ k + 1 ], L = Math.hypot( bx - ax, bz - az );
		if ( L < 0.01 ) continue;
		const hx = ( bx - ax ) / L, hz = ( bz - az ) / L, n = Math.max( 1, Math.round( L / 5 ) );
		for ( let s = 0; s < n; s ++ ) {

			const x = ax + ( bx - ax ) * s / n, z = az + ( bz - az ) * s / n;
			if ( ! inside( x, z ) ) outside ++;
			const q = snap( x, z, hx, hz, lastY );
			if ( q ) { out.push( q.x, q.z, q.y ); lastY = q.y; } else { miss ++; out.push( x, z, lastY ?? 0 ); }

		}

	}

	// thin points that fall closer than 2 m (snapping folds corners together)
	const pts = [];
	for ( let i = 0; i < out.length; i += 3 ) {

		const m = pts.length;
		if ( m && Math.hypot( out[ i ] - pts[ m - 3 ], out[ i + 1 ] - pts[ m - 2 ] ) < 2 ) continue;
		pts.push( r2( out[ i ] ), r2( out[ i + 1 ] ), r2( out[ i + 2 ] ) );

	}

	// the start moved back along the lap (BACK: metres; Martin 10 Dec 2026, the first corner at least 250 m after the line)
	if ( back ) {

		const m = pts.length / 3; let k = m, d = 0;
		while ( k > 1 && d < back ) { k --; const j = ( k + 1 ) % m; d += Math.hypot( pts[ j * 3 ] - pts[ k * 3 ], pts[ j * 3 + 1 ] - pts[ k * 3 + 1 ] ); }
		pts.push( ...pts.splice( 0, k * 3 ) );

	}

	const n = pts.length / 3, cum = [ 0 ];
	for ( let k = 1; k < n; k ++ ) cum.push( cum[ k - 1 ] + Math.hypot( pts[ k * 3 ] - pts[ k * 3 - 3 ], pts[ k * 3 + 1 ] - pts[ k * 3 - 2 ] ) );
	const len = cum[ n - 1 ] + Math.hypot( pts[ 0 ] - pts[ n * 3 - 3 ], pts[ 1 ] - pts[ n * 3 - 2 ] );
	// gates about every 350 m, the first one is start / finish (as prepare-extra does)
	const nG = Math.max( 4, Math.round( len / 350 ) ), gates = [];
	for ( let g = 0; g < nG; g ++ ) { const want = len * g / nG; let k = 0; while ( k < cum.length - 2 && cum[ k ] < want ) k ++; gates.push( k ); }
	return { len: Math.round( len ), pts, gates, miss, outside };

}

// forward laps whose line stands too close to the first corner (FIA's 250 m, taken as a guide): the start goes back this far
const BACK = { nomme: 160 };
const R = JSON.parse( readFileSync( process.argv[ 2 ], 'utf8' ) ), res = [];
for ( const T of R ) {

	const f = lay( T.f, BACK[ T.id ] || 0 ), r = lay( T.r );
	console.log( T.id, 'forward', f.len, 'm', f.pts.length / 3, 'points, off the game roads', f.miss, 'outside the area', f.outside, '| reverse', r.len, 'm, off', r.miss, 'outside', r.outside );
	res.push( { id: T.id, name: T.name, len: f.len, pts: f.pts, gates: f.gates, r: { len: r.len, pts: r.pts, gates: r.gates } } );

}

// circuits laid by hand (`by`: linnaring.py) are not ours to rebuild: they stay, run their own script after a new map
const OUT = new URL( '../../src/tracks-data.json', import.meta.url );
let kept = [];
// ONLY=id,id (as route.py): only those were routed now, every other entry stays as it is
const ONLY = process.env.ONLY;
try { kept = JSON.parse( readFileSync( OUT, 'utf8' ) ).filter( t => ( t.by || ONLY ) && ! res.some( x => x.id === t.id ) ); } catch {}
writeFileSync( OUT, JSON.stringify( [ ...kept, ...res ] ) );
