// Checks every circuit of the game (the map's own in public/city/game.json and the overlay in src/tracks-data.json), both ways round:
//   - wrong way: metres driven against a one-way carriageway (the lap must keep to its own side, as in traffic)
//   - off the road: points more than 2 m outside every carriageway (wide junctions and car park links show up here)
//   - gates on a bend: gates where the lap turns 8 degrees or more within 30 m (before and after src/gates.js moved them)
// Usage: node scripts/tracks/check-tracks.mjs   (needs public/city: node scripts/fetch-city.mjs). Exit code 1 when a lap fails.
import { readFileSync, readdirSync } from 'node:fs';
import { straightGates, turnAt, lapLength } from '../../src/gates.js';

const DIR = new URL( '../../public/city/', import.meta.url ).pathname;
const pieces = [], seen = new Set();
for ( const f of readdirSync( DIR ) ) {

	if ( ! /^pk_o_/.test( f ) ) continue;
	for ( const line of readFileSync( DIR + f, 'utf8' ).split( '\n' ) ) {

		const tab = line.indexOf( '\t' ); if ( tab < 0 ) continue;
		for ( const w of JSON.parse( line.slice( tab + 1 ) ).w || [] ) {

			const [ kind, width, , oneway ] = w, P = w[ 7 ], Y = w[ 9 ];
			if ( kind > 3 || ! P || P.length < 4 ) continue;
			const id = P[ 0 ] + ',' + P[ 1 ] + ',' + P.length; if ( seen.has( id ) ) continue; seen.add( id );
			pieces.push( { one: !! oneway, w: width, P, Y } );

		}

	}

}

const CELL = 50, grid = new Map();
pieces.forEach( ( p, pi ) => { for ( let i = 0; i + 3 < p.P.length; i += 2 ) for ( let cx = Math.floor( Math.min( p.P[ i ], p.P[ i + 2 ] ) / CELL ); cx <= Math.floor( Math.max( p.P[ i ], p.P[ i + 2 ] ) / CELL ); cx ++ ) for ( let cz = Math.floor( Math.min( p.P[ i + 1 ], p.P[ i + 3 ] ) / CELL ); cz <= Math.floor( Math.max( p.P[ i + 1 ], p.P[ i + 3 ] ) / CELL ); cz ++ ) { const k = cx + ',' + cz; let a = grid.get( k ); if ( ! a ) grid.set( k, a = [] ); a.push( [ pi, i ] ); } } );

function lap( name, pts, gates, hand ) {

	const n = pts.length / 3, { cum, len } = lapLength( pts );
	let wrong = 0, off = 0; const where = [];
	for ( let k = 0; k < n; k ++ ) {

		const x = pts[ k * 3 ], z = pts[ k * 3 + 1 ], y = pts[ k * 3 + 2 ], j = ( k + 1 ) % n;
		const hx = pts[ j * 3 ] - x, hz = pts[ j * 3 + 1 ] - z, L = Math.hypot( hx, hz ) || 1;
		let near = 1e9, withIt = false, against = false;
		for ( let gx = - 1; gx <= 1; gx ++ ) for ( let gz = - 1; gz <= 1; gz ++ ) for ( const [ pi, i ] of grid.get( ( Math.floor( x / CELL ) + gx ) + ',' + ( Math.floor( z / CELL ) + gz ) ) || [] ) {

			const p = pieces[ pi ], ax = p.P[ i ], az = p.P[ i + 1 ], dx = p.P[ i + 2 ] - ax, dz = p.P[ i + 3 ] - az, l = Math.hypot( dx, dz ) || 1;
			const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( l * l ) ) ), d = Math.hypot( x - ax - dx * t, z - az - dz * t );
			const py = p.Y ? p.Y[ i / 2 ] + ( p.Y[ i / 2 + 1 ] - p.Y[ i / 2 ] ) * t : y;
			near = Math.min( near, d - p.w / 2 ); // distance to the carriageway edge, whatever the level
			if ( Math.abs( py - y ) > 2.5 ) continue; // another level: its direction says nothing about this lap
			if ( d > Math.max( 2, p.w / 2 ) ) continue;
			const dot = ( dx * hx + dz * hz ) / ( l * L );
			if ( ! p.one ) { if ( Math.abs( dot ) > 0.5 ) withIt = true; } else if ( dot > 0.5 ) withIt = true; else if ( dot < - 0.5 ) against = true;

		}

		const step = Math.hypot( hx, hz );
		if ( near > 2 ) off += step;
		if ( against && ! withIt ) { wrong += step; if ( ! where.length || k - where[ where.length - 1 ] > 20 ) where.push( k ); }

	}

	const bends = g => g.filter( k => turnAt( pts, cum, len, k ) >= 8 * Math.PI / 180 ).length;
	const moved = straightGates( pts, gates );
	if ( hand ) { console.log( 'hand ' + name.padEnd( 34 ), ( len / 1000 ).toFixed( 2 ) + ' km', 'wrong way', Math.round( wrong ) + ' m', 'off road', Math.round( off ) + ' m', 'gates', gates.length, '(laid by hand: gates and U-turns as drawn)' ); return false; }
	const bad = wrong > 15 || bends( moved ) > 0; // "off road" is only shown: a lap turning across a wide junction lies outside every carriageway for a few metres
	console.log( ( bad ? 'FAIL ' : 'ok   ' ) + name.padEnd( 34 ), ( len / 1000 ).toFixed( 2 ) + ' km', 'wrong way', Math.round( wrong ) + ' m', 'off road', Math.round( off ) + ' m', 'gates', gates.length, 'on a bend', bends( gates ), '->', bends( moved ), where.length ? 'at ' + where.slice( 0, 4 ).map( k => Math.round( pts[ k * 3 ] ) + ',' + Math.round( pts[ k * 3 + 1 ] ) ).join( ' ' ) : '' );
	return bad;

}

const game = JSON.parse( readFileSync( DIR + 'game.json', 'utf8' ) ), over = JSON.parse( readFileSync( new URL( '../../src/tracks-data.json', import.meta.url ), 'utf8' ) );
let fail = 0;
for ( const T of [ ...game.tracks, ...over.filter( o => ! game.tracks.some( t => t.id === o.id ) ) ] ) {

	fail += lap( T.name, T.pts, T.gates, !! T.by );
	if ( T.r ) fail += lap( T.name + ' (tagurpidi)', T.r.pts, T.r.gates, !! T.by ); else console.log( '     ' + T.name, 'has no routed reverse lap: the game would drive the same points backwards' );

}

process.exit( fail ? 1 : 0 );
