// Packs the per-chunk map files (250 m) into one file per square kilometre and type, so the deploy stays far below
// Cloudflare's limit of 20 000 files:
//   c_X_Y.bin (buildings), t_X_Y.bin (trees)        -> pk_c_PX_PY.bin, pk_t_PX_PY.bin   (binary: index + the files as they were)
//   o_X_Y.json (streets), n_X_Y.json (name plates)  -> pk_o_PX_PY.txt, pk_n_PX_PY.txt   (one line per chunk: key, tab, JSON)
// PX = floor( X / 4 ), PY = floor( Y / 4 ). Text packs keep a text type so Cloudflare compresses them.
// The game reads them through src/packs.js. Runs last in the build; the loose files are removed.
import { readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

const OUT = 'public/city', CELL = 4;
const KIND = { c: 'bin', t: 'bin', o: 'txt', n: 'txt' };
const packs = new Map();
let loose = 0;
for ( const name of readdirSync( OUT ) ) {

	const m = /^([cton])_(-?\d+)_(-?\d+)\.(bin|json)$/.exec( name );
	if ( ! m || ( KIND[ m[ 1 ] ] === 'bin' ) !== ( m[ 4 ] === 'bin' ) ) continue;
	const cx = + m[ 2 ], cy = + m[ 3 ];
	const id = `pk_${m[ 1 ]}_${Math.floor( cx / CELL )}_${Math.floor( cy / CELL )}.${KIND[ m[ 1 ] ]}`;
	let list = packs.get( id );
	if ( ! list ) packs.set( id, list = [] );
	list.push( { cx, cy, name } );
	loose ++;

}

let bytes = 0;
for ( const [ id, list ] of packs ) {

	list.sort( ( a, b ) => a.cy - b.cy || a.cx - b.cx );
	let out;
	if ( id.endsWith( '.txt' ) ) {

		out = Buffer.from( list.map( f => {

			const s = readFileSync( `${OUT}/${f.name}`, 'utf8' );
			if ( s.includes( '\n' ) ) throw new Error( 'line break inside ' + f.name );
			return `${f.cx}_${f.cy}\t${s}\n`;

		} ).join( '' ) );

	} else {

		// 'TRP1', count, then per file: cx, cy, offset, length; every file starts on a 4 byte boundary
		const data = list.map( f => readFileSync( `${OUT}/${f.name}` ) );
		const head = new Int32Array( 2 + list.length * 4 );
		head[ 0 ] = 0x31505254; head[ 1 ] = list.length;
		let off = head.byteLength;
		const parts = [ null ];
		list.forEach( ( f, i ) => {

			head.set( [ f.cx, f.cy, off, data[ i ].length ], 2 + i * 4 );
			const pad = ( 4 - data[ i ].length % 4 ) % 4;
			parts.push( data[ i ], Buffer.alloc( pad ) );
			off += data[ i ].length + pad;

		} );
		parts[ 0 ] = Buffer.from( head.buffer );
		out = Buffer.concat( parts );

	}

	if ( out.length > 24 * 1024 * 1024 ) throw new Error( id + ' is over 24 MiB' );
	writeFileSync( `${OUT}/${id}`, out );
	bytes += out.length;

}

// KEEP_LOOSE=1 leaves the loose files where they are (then keep them out of the archive: tar --exclude)
if ( ! process.env.KEEP_LOOSE ) for ( const list of packs.values() ) for ( const f of list ) rmSync( `${OUT}/${f.name}` );
console.log( loose ? `packed ${loose} chunk files into ${packs.size} packs, ${( bytes / 1e6 ).toFixed( 1 )} MB` : 'chunk files already packed' );
console.log( 'files in public/city:', readdirSync( OUT ).length );
