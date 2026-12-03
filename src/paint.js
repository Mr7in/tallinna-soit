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
