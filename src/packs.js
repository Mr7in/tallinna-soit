// The map's chunk files (250 m) come packed, one file per square kilometre and type (scripts/pack-city.mjs).
// A pack is fetched once and kept while its chunks are in use nearby; a chunk is cut out of it on request.
const CELL = 4, KEEP = 40; // packs kept per type: the area around the car needs about a dozen
const cache = { c: new Map(), t: new Map(), o: new Map(), n: new Map() };

function pack( type, cx, cy, read ) {

	const id = `pk_${type}_${Math.floor( cx / CELL )}_${Math.floor( cy / CELL )}`;
	const M = cache[ type ];
	let p = M.get( id );
	if ( p ) { M.delete( id ); M.set( id, p ); return p; } // most recently used last
	p = read( id ).catch( () => { M.delete( id ); return null; } );
	M.set( id, p );
	if ( M.size > KEEP ) M.delete( M.keys().next().value );
	return p;

}

const readBin = id => fetch( `./city/${id}.bin` ).then( r => r.ok ? r.arrayBuffer() : Promise.reject() ).then( buf => {

	const head = new Int32Array( buf, 0, 2 );
	if ( head[ 0 ] !== 0x31505254 ) throw new Error( 'not a pack' );
	const idx = new Int32Array( buf, 8, head[ 1 ] * 4 ), at = new Map();
	for ( let i = 0; i < head[ 1 ]; i ++ ) at.set( idx[ i * 4 ] + '_' + idx[ i * 4 + 1 ], [ idx[ i * 4 + 2 ], idx[ i * 4 + 3 ] ] );
	return { buf, at };

} );

const readText = id => fetch( `./city/${id}.txt` ).then( r => r.ok ? r.text() : Promise.reject() ).then( text => {

	const at = new Map();
	for ( let a = 0; a < text.length; ) {

		let b = text.indexOf( '\n', a );
		if ( b < 0 ) b = text.length;
		const tab = text.indexOf( '\t', a );
		if ( tab > a && tab < b ) at.set( text.slice( a, tab ), [ tab + 1, b ] );
		a = b + 1;

	}

	return { text, at };

} );

// the chunk's file as it was before packing: an ArrayBuffer of its own (rejects when there is none)
export function chunkBin( type, cx, cy ) {

	return pack( type, cx, cy, readBin ).then( p => {

		const e = p && p.at.get( cx + '_' + cy );
		if ( ! e ) throw new Error( 'no chunk' );
		return p.buf.slice( e[ 0 ], e[ 0 ] + e[ 1 ] );

	} );

}

// the chunk's JSON, parsed on request: one chunk's worth of parsing at a time, never the whole pack
export function chunkJson( type, cx, cy ) {

	return pack( type, cx, cy, readText ).then( p => {

		const e = p && p.at.get( cx + '_' + cy );
		if ( ! e ) throw new Error( 'no chunk' );
		return JSON.parse( p.text.slice( e[ 0 ], e[ 1 ] ) );

	} );

}
