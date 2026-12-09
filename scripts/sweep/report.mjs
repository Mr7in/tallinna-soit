// Map sweep report: reads .cache/sweep/tiles/*.json (scripts/sweep/sweep.py), joins the raw finds into clusters (same kind of
// fault on the same way within 25 m, or any way within 12 m), scores them and writes
//   .cache/sweep/issues.json   clusters, worst first: { id, type, x, z, E, N, lat, lon, n, worst, ways, kind, street, score }
//   .cache/sweep/summary.json  per type and per street: counts, km of road checked, the "clean" share
//   .cache/sweep/report.html   the list with map links, for a person
//   node scripts/sweep/report.mjs [--top 60]
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'fs';

const DIR = '.cache/sweep', T = DIR + '/tiles';
const arg = k => { const i = process.argv.indexOf( k ); return i > 0 ? process.argv[ i + 1 ] : null; };
const TOP = + ( arg( '--top' ) || 60 );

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
	return [ + ( p / d ).toFixed( 6 ), + ( ( Math.atan2( x, y ) / n + l0 ) / d ).toFixed( 6 ) ];

}

// street names (as road-glitches.mjs)
const S = existsSync( 'public/city/streets.json' ) ? JSON.parse( readFileSync( 'public/city/streets.json', 'utf8' ) ) : { lines: [], names: [] };
const nameGrid = new Map();
for ( const L of S.lines ) for ( let k = 1; k + 3 < L.length; k += 2 ) {

	const ax = L[ k ], az = L[ k + 1 ], bx = L[ k + 2 ], bz = L[ k + 3 ];
	for ( let gx = Math.floor( Math.min( ax, bx ) / 50 ); gx <= Math.floor( Math.max( ax, bx ) / 50 ); gx ++ ) for ( let gz = Math.floor( Math.min( az, bz ) / 50 ); gz <= Math.floor( Math.max( az, bz ) / 50 ); gz ++ ) {

		const key = gx + ',' + gz; let c = nameGrid.get( key ); if ( ! c ) nameGrid.set( key, c = [] ); c.push( [ L[ 0 ], ax, az, bx, bz ] );

	}

}

function nameAt( x, z ) {

	let best = null, bd = 25 * 25;
	for ( const [ i, ax, az, bx, bz ] of nameGrid.get( Math.floor( x / 50 ) + ',' + Math.floor( z / 50 ) ) || [] ) {

		const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * vx + ( z - az ) * vz ) / L2 ) );
		const d = ( ax + vx * t - x ) ** 2 + ( az + vz * t - z ) ** 2;
		if ( d < bd ) { bd = d; best = S.names[ i ]; }

	}

	return best;

}

// what a fault costs a player, before its size and the road it is on
const BASE = { fell: 10, water: 9, hole: 8, flip: 8, solid: 6, launch: 6, stuck: 6, low: 5, load: 5, crest: 4, step: 3, seam: 3, tilt: 3, narrow: 1.5, grass: 2, dip: 2 };
const KIND = { 1: 1.6, 2: 1, 3: 0.35 };
const LABEL = {
	fell: 'auto kukub maast läbi', water: 'tee all on vesi', hole: 'auk sillatekis', flip: 'auto läheb katuli', solid: 'sein / post keset teed',
	launch: 'auto lendab õhku', stuck: 'auto jääb kinni', low: 'liiga madal lagi', load: 'tükk ei laadi', crest: 'järsk küür (hüppab)',
	step: 'aste teekattes', seam: 'aste tükkide piiril', tilt: 'tee kaldu küljele', narrow: 'sein sõiduraja serval', grass: 'muru keset teed', dip: 'järsk lohk'
};

function size( type, v ) {

	v = Math.abs( v );
	switch ( type ) {

		case 'step': case 'seam': return Math.min( 3, v / 0.15 );
		case 'crest': return Math.min( 3, Math.max( 0.5, ( 140 - v ) / 30 ) );
		case 'tilt': return Math.min( 3, v / 0.1 );
		default: return 1;

	}

}

const tiles = existsSync( T ) ? readdirSync( T ).filter( f => f.endsWith( '.json' ) ).map( f => JSON.parse( readFileSync( T + '/' + f, 'utf8' ) ) ) : [];
const raw = [];
let metres = 0, drops = 0;
for ( const t of tiles ) { metres += t.metres; drops += t.drops || 0; for ( const i of t.issues ) raw.push( i ); }

// clusters: grid buckets of 12 m, flood within the same type
const key = ( x, z ) => Math.floor( x / 12 ) + ',' + Math.floor( z / 12 );
const byType = new Map();
for ( const i of raw ) { let m = byType.get( i[ 0 ] ); if ( ! m ) byType.set( i[ 0 ], m = new Map() ); const k = key( i[ 1 ], i[ 2 ] ); let L = m.get( k ); if ( ! L ) m.set( k, L = [] ); L.push( i ); }
const clusters = [];
for ( const [ type, grid ] of byType ) {

	const done = new Set();
	for ( const [ k0, L0 ] of grid ) for ( const i0 of L0 ) {

		if ( done.has( i0 ) ) continue;
		const C = [], q = [ i0 ]; done.add( i0 );
		while ( q.length ) {

			const i = q.pop(); C.push( i );
			const gx = Math.floor( i[ 1 ] / 12 ), gz = Math.floor( i[ 2 ] / 12 );
			for ( let dx = - 2; dx <= 2; dx ++ ) for ( let dz = - 2; dz <= 2; dz ++ ) for ( const j of grid.get( ( gx + dx ) + ',' + ( gz + dz ) ) || [] ) {

				if ( done.has( j ) ) continue;
				const d = Math.hypot( j[ 1 ] - i[ 1 ], j[ 2 ] - i[ 2 ] );
				if ( d < 12 || ( d < 25 && j[ 4 ] === i[ 4 ] ) ) { done.add( j ); q.push( j ); }

			}

		}

		let x = 0, z = 0, worst = C[ 0 ][ 3 ], kind = 9, x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
		const ways = new Set();
		for ( const i of C ) {

			x += i[ 1 ]; z += i[ 2 ]; ways.add( i[ 4 ] ); if ( i[ 5 ] ) kind = Math.min( kind, i[ 5 ] );
			x0 = Math.min( x0, i[ 1 ] ); x1 = Math.max( x1, i[ 1 ] ); z0 = Math.min( z0, i[ 2 ] ); z1 = Math.max( z1, i[ 2 ] );
			if ( type === 'crest' ? i[ 3 ] < worst : Math.abs( i[ 3 ] ) > Math.abs( worst ) ) worst = i[ 3 ];

		}

		x /= C.length; z /= C.length;
		const span = Math.max( 4, Math.hypot( x1 - x0, z1 - z0 ) );
		const score = BASE[ type ] * ( KIND[ kind ] || 0.35 ) * size( type, worst ) * ( 1 + Math.log10( C.length ) * 0.3 );
		clusters.push( { type, label: LABEL[ type ], x: + x.toFixed( 1 ), z: + z.toFixed( 1 ), n: C.length, worst, span: Math.round( span ), ways: [ ...ways ].slice( 0, 6 ), kind: kind === 9 ? 0 : kind, score: + score.toFixed( 2 ) } );

	}

}

clusters.sort( ( a, b ) => b.score - a.score );
clusters.forEach( ( c, i ) => {

	c.id = i + 1;
	const E = c.x + 542000, N = 6589000 - c.z;
	c.E = Math.round( E ); c.N = Math.round( N );
	[ c.lat, c.lon ] = toLatLon( E, N );
	c.street = nameAt( c.x, c.z );

} );

// how much of the road is clean: metres of road within a cluster's span (kinds 1 and 2 weigh, service roads count half)
const affected = clusters.filter( c => c.score >= 1 ).reduce( ( s, c ) => s + c.span + 10, 0 );
const types = {};
for ( const c of clusters ) { const t = types[ c.type ] || ( types[ c.type ] = { label: c.label, clusters: 0, bad: 0, raw: 0 } ); t.clusters ++; t.raw += c.n; if ( c.score >= 1 ) t.bad ++; }
const streets = {};
for ( const c of clusters ) if ( c.street && c.score >= 1 ) { const s = streets[ c.street ] || ( streets[ c.street ] = { n: 0, score: 0 } ); s.n ++; s.score += c.score; }
const topStreets = Object.entries( streets ).sort( ( a, b ) => b[ 1 ].score - a[ 1 ].score ).slice( 0, 30 ).map( ( [ k, v ] ) => ( { street: k, clusters: v.n, score: + v.score.toFixed( 1 ) } ) );
const summary = {
	at: new Date().toISOString(), tiles: tiles.length, roadKm: + ( metres / 1000 ).toFixed( 1 ), drops, rawFinds: raw.length,
	clusters: clusters.length, serious: clusters.filter( c => c.score >= 4 ).length, worthFixing: clusters.filter( c => c.score >= 1 ).length,
	clean: + Math.max( 0, 100 * ( 1 - affected / Math.max( 1, metres ) ) ).toFixed( 1 ), types, topStreets
};
writeFileSync( DIR + '/issues.json', JSON.stringify( clusters ) );
writeFileSync( DIR + '/summary.json', JSON.stringify( summary, null, 1 ) );

const esc = s => String( s ?? '' ).replace( /[&<>]/g, c => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;' } )[ c ] );
const rows = clusters.slice( 0, 400 ).map( c => `<tr><td>${c.id}</td><td>${c.score}</td><td>${esc( c.label )}</td><td>${esc( c.street || '' )}</td><td>${c.n}</td><td>${typeof c.worst === 'number' ? c.worst.toFixed( 2 ) : ''}</td><td>${c.kind}</td><td>${c.x}, ${c.z}</td><td><a href="https://www.google.com/maps/@${c.lat},${c.lon},19z">kaart</a></td></tr>` ).join( '\n' );
const trow = Object.entries( types ).sort( ( a, b ) => b[ 1 ].bad - a[ 1 ].bad ).map( ( [ k, t ] ) => `<tr><td>${esc( t.label )}</td><td>${t.bad}</td><td>${t.clusters}</td><td>${t.raw}</td></tr>` ).join( '' );
writeFileSync( DIR + '/report.html', `<!doctype html><meta charset="utf-8"><title>Tallinn Racing: kaardi vead</title>
<style>body{font:14px system-ui;margin:24px;max-width:1100px}table{border-collapse:collapse;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:left}</style>
<h1>Kaardi vead (${summary.at.slice( 0, 10 )})</h1>
<p>${summary.tiles} ruutu, ${summary.roadKm} km teed, ${summary.drops} füüsikakatset. Puhas: <b>${summary.clean} %</b>. Parandamist väärt kohti: <b>${summary.worthFixing}</b>, neist tõsiseid ${summary.serious}.</p>
<h2>Liigid</h2><table><tr><th>Viga</th><th>parandada</th><th>kohti</th><th>leide</th></tr>${trow}</table>
<h2>Halvimad kohad</h2><table><tr><th>#</th><th>skoor</th><th>viga</th><th>tänav</th><th>leide</th><th>suurus</th><th>teeliik</th><th>x, z</th><th></th></tr>${rows}</table>` );
console.log( JSON.stringify( { ...summary, types: undefined, topStreets: undefined }, null, 0 ) );
for ( const [ k, t ] of Object.entries( types ).sort( ( a, b ) => b[ 1 ].bad - a[ 1 ].bad ) ) console.log( k.padEnd( 7 ), String( t.bad ).padStart( 6 ), 'to fix of', t.clusters, 'places', t.raw, 'finds' );
console.log( 'worst:' ); for ( const c of clusters.slice( 0, TOP ) ) console.log( c.id, c.score, c.type, c.street, c.n, typeof c.worst === 'number' ? c.worst.toFixed( 2 ) : '', 'k' + c.kind, c.x + ',' + c.z );
