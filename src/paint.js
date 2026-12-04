// Road paint planned for the whole map (scripts/paint/plan-paint.py): every line is a clean polyline along the smooth axis of
// its carriageway, placed where the 10 cm orthophoto shows it (computed from the lanes where there is no photo). The game
// only draws it. public/paint/index.json lists the packs (one per square kilometre, q_<Ekm>_<Nkm>.json); a chunk:
//   l: lines [ width, dash on, dash period, dash phase, double, x, z, x, z, ... ]   (centimetres; period 0 = solid)
//   q: quads [ x, z ] x 4 (zebra stripes, stop lines)      c: parked cars [ x, z, yaw x 1000 ] (where traced)
const packs = new Map();
let index = null;

function loadIndex() {

	if ( ! index ) index = fetch( './paint/index.json' ).then( r => r.ok ? r.json() : { packs: [] } ).then( I => ( { set: new Set( I.packs || [] ) } ) ).catch( () => ( { set: new Set() } ) );
	return index;

}

const EMPTY = { l: [], q: [], c: null };
// the chunk's paint, or null when the map has no paint plan at all (then roads.js computes paint as before)
export async function paintFor( e0, n0 ) {

	const I = await loadIndex();
	if ( ! I.set.size ) return null;
	const id = `q_${Math.floor( e0 / 1000 )}_${Math.floor( n0 / 1000 )}`;
	if ( ! I.set.has( id ) ) return EMPTY;
	let p = packs.get( id );
	if ( ! p ) {

		p = fetch( `./paint/${id}.json` ).then( r => r.ok ? r.json() : null ).catch( () => null );
		packs.set( id, p );
		if ( packs.size > 24 ) packs.delete( packs.keys().next().value );

	}

	const P = await p;
	return P && P[ `${e0}_${n0}` ] || EMPTY;

}

// Parking stalls (scripts/parking/plan-parking.py): public/park/index.json + k_<Ekm>_<Nkm>.json, per 250 m chunk a list of rows
//   [ x, z, px, pz, dx, dz, n, flags ] in cm: stall line k runs from ( x, z ) + k ( px, pz ) to that + ( dx, dz ), k = 0 .. n;
//   flags: 1 painted, 2 cars stand along the row (kerbside), 4 a line along the far end; bits 4..7 how full the row is (0..15)
const parks = new Map();
let parkIndex = null;
// the chunk's stall rows ([] when it has none), or null when the map has no parking plan at all (then parked.js lays its own rows)
export async function parkFor( e0, n0 ) {

	if ( ! parkIndex ) parkIndex = fetch( './park/index.json' ).then( r => r.ok ? r.json() : { packs: [] } ).then( I => new Set( I.packs || [] ) ).catch( () => new Set() );
	const I = await parkIndex;
	if ( ! I.size ) return null;
	const id = `k_${Math.floor( e0 / 1000 )}_${Math.floor( n0 / 1000 )}`;
	if ( ! I.has( id ) ) return [];
	let p = parks.get( id );
	if ( ! p ) {

		p = fetch( `./park/${id}.json` ).then( r => r.ok ? r.json() : null ).catch( () => null );
		parks.set( id, p );
		if ( parks.size > 24 ) parks.delete( parks.keys().next().value );

	}

	const P = await p;
	return P && P[ `${e0}_${n0}` ] || [];

}

// every stall row whose chunk touches the box (game metres): for things that fill one car park themselves (the car meet)
export async function parkRows( x0, z0, x1, z1 ) {

	const out = [], jobs = [];
	for ( let e = Math.floor( ( x0 + 542000 ) / 250 ) * 250; e <= x1 + 542000; e += 250 ) for ( let n = Math.floor( ( 6589000 - z1 ) / 250 ) * 250; n <= 6589000 - z0; n += 250 ) jobs.push( parkFor( e, n ) );
	for ( const r of await Promise.all( jobs ) ) if ( r ) out.push( ...r );
	return out;

}
