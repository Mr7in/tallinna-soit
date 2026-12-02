// Road paint traced from the 10 cm orthophoto (scripts/paint: extract-paint.py, pack-paint.py), not computed from OSM.
// public/paint/index.json lists the covered boxes (L-EST metres); inside them a road chunk draws this paint instead of the
// computed lane lines, zebras, stop lines and arrows, and takes its parked cars from the photo. One pack per square kilometre.
const packs = new Map();
let index = null;

function loadIndex() {

	if ( ! index ) index = fetch( './paint/index.json' ).then( r => r.ok ? r.json() : { boxes: [] } ).catch( () => ( { boxes: [] } ) );
	return index;

}

// the chunk's traced paint (centimetres, see pack-paint.py), or null where the photo has not been traced
export async function paintFor( e0, n0, size = 250 ) {

	const I = await loadIndex();
	if ( ! I.boxes.some( ( [ E0, N0, E1, N1 ] ) => e0 >= E0 && n0 >= N0 && e0 + size <= E1 && n0 + size <= N1 ) ) return null;
	const id = `p_${Math.floor( e0 / 1000 )}_${Math.floor( n0 / 1000 )}`;
	let p = packs.get( id );
	if ( ! p ) {

		p = fetch( `./paint/${id}.json` ).then( r => r.ok ? r.json() : null ).catch( () => null );
		packs.set( id, p );
		if ( packs.size > 24 ) packs.delete( packs.keys().next().value );

	}

	const P = await p;
	return P && P[ `${e0}_${n0}` ] || ( P ? { l: [], r: [], s: [], w: [], c: [] } : null );

}
