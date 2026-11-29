// Bridges the street renderer does not draw: railway viaducts over streets (Tartu mnt raudteeviadukt at Ülemiste,
// the Paldiski and Pärnu mnt railway bridges) and bridge outlines without any road on them (the Rail Baltica
// Ülemiste bridges). Street and foot bridges are left out: roads.js builds their decks.
// Usage: node scripts/prepare-structures.mjs <Tallinn.osm.gz>  -> src/structures-data.json
//   { b: [ { o: outline [[x,z]...], r: [ rail polylines ], l: layer } ] }   (game metres, as world.js)
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { toLest } from '../src/lest.js';

const xml = gunzipSync( readFileSync( process.argv[ 2 ] ) ).toString();
const OE = 542000, ON = 6589000;
const nodes = new Map(), ways = [];
let cur = null, tags = null;
const attr = ( l, k ) => { const i = l.indexOf( ' ' + k + '="' ); if ( i < 0 ) return null; const s = i + k.length + 3; return l.slice( s, l.indexOf( '"', s ) ); };
for ( const raw of xml.split( '\n' ) ) {

	const l = raw.trim();
	if ( l.startsWith( '<node ' ) ) { const { E, N } = toLest( + attr( l, 'lat' ), + attr( l, 'lon' ) ); nodes.set( + attr( l, 'id' ), [ + ( E - OE ).toFixed( 1 ), + ( - ( N - ON ) ).toFixed( 1 ) ] ); }
	else if ( l.startsWith( '<way ' ) ) { cur = { id: + attr( l, 'id' ), refs: [] }; tags = {}; }
	else if ( l.startsWith( '<nd ' ) && cur ) cur.refs.push( + attr( l, 'ref' ) );
	else if ( l.startsWith( '<tag ' ) && tags ) tags[ attr( l, 'k' ) ] = attr( l, 'v' );
	else if ( l === '</way>' && cur ) { const t = tags; if ( t.man_made === 'bridge' || ( t.bridge && t.bridge !== 'no' ) ) ways.push( { ...cur, t, p: cur.refs.map( r => nodes.get( r ) ).filter( Boolean ) } ); cur = null; tags = null; }

}

const inPoly = ( P, x, z ) => { let c = false; for ( let i = 0, j = P.length - 1; i < P.length; j = i ++ ) if ( ( P[ i ][ 1 ] > z ) !== ( P[ j ][ 1 ] > z ) && x < ( P[ j ][ 0 ] - P[ i ][ 0 ] ) * ( z - P[ i ][ 1 ] ) / ( P[ j ][ 1 ] - P[ i ][ 1 ] ) + P[ i ][ 0 ] ) c = ! c; return c; };
const mid = p => { const a = Math.floor( ( p.length - 1 ) / 2 ); return [ ( p[ a ][ 0 ] + p[ a + 1 ][ 0 ] ) / 2, ( p[ a ][ 1 ] + p[ a + 1 ][ 1 ] ) / 2 ]; };
const outlines = ways.filter( w => w.t.man_made === 'bridge' && w.p.length > 3 && ! w.t.building );
const rails = ways.filter( w => w.t.bridge && w.t.bridge !== 'no' && /^(rail|light_rail|construction|abandoned|disused|narrow_gauge)$/.test( w.t.railway || '' ) && w.p.length > 1 );
const roads = ways.filter( w => w.t.bridge && w.t.bridge !== 'no' && w.t.highway && w.p.length > 1 );
const inside = ( o, w ) => w.p.length > 1 && inPoly( o.p, ...mid( w.p ) );
const out = [];
const usedRail = new Set();
for ( const o of outlines ) {

	if ( roads.some( r => inside( o, r ) ) ) continue; // a road or path bridge: roads.js draws it
	const R = rails.filter( r => inside( o, r ) );
	for ( const r of R ) usedRail.add( r.id );
	const area = Math.abs( o.p.reduce( ( a, q, i ) => { const n = o.p[ ( i + 1 ) % o.p.length ]; return a + q[ 0 ] * n[ 1 ] - n[ 0 ] * q[ 1 ]; }, 0 ) ) / 2;
	if ( area < 60 ) continue;
	out.push( { o: o.p.slice( 0, - 1 ), r: R.map( r => r.p ), l: + ( o.t.layer || 1 ) } );

}

// railway bridges without an outline: a deck 5.5 m wide per track along the rail
for ( const r of rails ) {

	if ( usedRail.has( r.id ) ) continue;
	const L = r.p.slice( 1 ).reduce( ( a, q, i ) => a + Math.hypot( q[ 0 ] - r.p[ i ][ 0 ], q[ 1 ] - r.p[ i ][ 1 ] ), 0 );
	if ( L < 8 ) continue;
	const hw = 2.75, left = [], right = [];
	r.p.forEach( ( q, i ) => {

		const a = r.p[ Math.max( 0, i - 1 ) ], b = r.p[ Math.min( r.p.length - 1, i + 1 ) ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1;
		const nx = - ( b[ 1 ] - a[ 1 ] ) / l, nz = ( b[ 0 ] - a[ 0 ] ) / l;
		left.push( [ + ( q[ 0 ] + nx * hw ).toFixed( 1 ), + ( q[ 1 ] + nz * hw ).toFixed( 1 ) ] ); right.push( [ + ( q[ 0 ] - nx * hw ).toFixed( 1 ), + ( q[ 1 ] - nz * hw ).toFixed( 1 ) ] );

	} );
	out.push( { o: [ ...left, ...right.reverse() ], r: [ r.p ], l: + ( r.t.layer || 1 ) } );

}

writeFileSync( new URL( '../src/structures-data.json', import.meta.url ), JSON.stringify( { b: out } ) );
console.log( 'structures', out.length, 'with rails', out.filter( s => s.r.length ).length );
