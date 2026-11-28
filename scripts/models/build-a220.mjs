// Builds public/models/a220.bin from the Sketchfab model "AirBus A220-300" by KCL1128JKHC
// (https://sketchfab.com/3d-models/airbus-a220-300-7ff9af120d524ec18fb1d15957af960f), a blank 382 MB scan-like
// mesh with no textures. Usage: node --max-old-space-size=12000 scripts/models/build-a220.mjs <a220.glb>
// What it does: bakes the node transforms, welds, simplifies each material (9 M triangles -> ~60 k), turns it into
// the game's frame (+x nose, +y up from the ground under the wheels, real size 38.7 m) and tags each body vertex
// with what it is (fuselage, fin, wing, engine nacelle, winglet) and where it is on the fuselage, so the game can
// paint the airBaltic flag liveries on it in a shader.
// Output: [u32 header length][JSON header][pad to 4][binary blobs]; the header lists the parts with their offsets.
import { NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptSimplifier.ready;

const doc = await new NodeIO().read( process.argv[ 2 ] );
const root = doc.getRoot();
const groups = new Map();
for ( const n of root.listNodes() ) {
	const me = n.getMesh(); if ( ! me ) continue;
	const M = n.getWorldMatrix();
	for ( const p of me.listPrimitives() ) {
		const name = p.getMaterial() ? p.getMaterial().getName() : 'none';
		if ( ! groups.has( name ) ) groups.set( name, { pos: [], idx: [] } );
		const G = groups.get( name ), a = p.getAttribute( 'POSITION' ), base = G.pos.length / 3, v = [];
		for ( let i = 0; i < a.getCount(); i ++ ) { a.getElement( i, v ); const [ x, y, z ] = v; G.pos.push( M[ 0 ] * x + M[ 4 ] * y + M[ 8 ] * z + M[ 12 ], M[ 1 ] * x + M[ 5 ] * y + M[ 9 ] * z + M[ 13 ], M[ 2 ] * x + M[ 6 ] * y + M[ 10 ] * z + M[ 14 ] ); }
		const I = p.getIndices();
		if ( I ) for ( let i = 0; i < I.getCount(); i ++ ) G.idx.push( base + I.getScalar( i ) ); else for ( let i = 0; i < a.getCount(); i ++ ) G.idx.push( base + i );
	}
}

// model frame -> game frame: nose at model +z, ground under the wheels at model y = -1.9
let zMin = Infinity, zMax = - Infinity, yMin = Infinity;
for ( const G of groups.values() ) for ( let i = 0; i < G.pos.length; i += 3 ) { zMin = Math.min( zMin, G.pos[ i + 2 ] ); zMax = Math.max( zMax, G.pos[ i + 2 ] ); yMin = Math.min( yMin, G.pos[ i + 1 ] ); }
const S = 38.7 / ( zMax - zMin ), zc = ( zMin + zMax ) / 2;
const toGame = ( x, y, z ) => [ ( z - zc ) * S, ( y - yMin ) * S, - x * S ];

// what each material is
const KIND = { 'Material.005': 'body', 'Material.006': 'gear', 'Material.007': 'tyre', 'Material.010': 'glass', 'Material.011': 'trim' };
const TARGET = { body: 0.016, gear: 0.004, tyre: 0.002, glass: 0.2, trim: 0.3, engine: 0.01 };
const parts = {};
for ( const [ name, G ] of groups ) {
	const kind = KIND[ name ] || 'engine';
	let pos = G.pos, idx = G.idx;
	// weld
	const map = new Map(), np = [], remap = new Uint32Array( pos.length / 3 );
	for ( let i = 0; i < pos.length / 3; i ++ ) { const k = Math.round( pos[ i * 3 ] * 2000 ) + ',' + Math.round( pos[ i * 3 + 1 ] * 2000 ) + ',' + Math.round( pos[ i * 3 + 2 ] * 2000 ); let j = map.get( k ); if ( j === undefined ) { j = np.length / 3; map.set( k, j ); np.push( pos[ i * 3 ], pos[ i * 3 + 1 ], pos[ i * 3 + 2 ] ); } remap[ i ] = j; }
	const P = new Float32Array( np ), I = Uint32Array.from( idx, i => remap[ i ] );
	const target = Math.max( 300, Math.round( I.length / 3 * TARGET[ kind ] ) ) * 3;
	let s = kind === 'body' || kind === 'glass' || kind === 'trim' ? MeshoptSimplifier.simplify( I, P, 3, target, 0.01 )[ 0 ] : MeshoptSimplifier.simplifySloppy( I, P, 3, null, target, 0.02 )[ 0 ];
	const used = new Map(), out = [], oi = [];
	for ( const i of s ) { let j = used.get( i ); if ( j === undefined ) { j = out.length / 3; used.set( i, j ); out.push( ...toGame( P[ i * 3 ], P[ i * 3 + 1 ], P[ i * 3 + 2 ] ) ); } oi.push( j ); }
	if ( ! parts[ kind ] ) parts[ kind ] = { p: [], i: [] };
	const base = parts[ kind ].p.length / 3;
	parts[ kind ].p.push( ...out );
	for ( const i of oi ) parts[ kind ].i.push( base + i );
	console.log( name, kind, I.length / 3, '->', oi.length / 3 );
}

// tag the body: fuselage (0), fin (1), wing and tailplane (2), engine nacelle (3), winglet (4)
const B = parts.body, n = B.p.length / 3;
const R = 1.95; // fuselage half width
// fuselage centre and radius along its length, from the vertices close to the centre plane
const bins = new Map();
for ( let k = 0; k < n; k ++ ) { const x = B.p[ k * 3 ], y = B.p[ k * 3 + 1 ], z = B.p[ k * 3 + 2 ]; if ( Math.abs( z ) > 1.0 || y < 1.5 ) continue; const b = Math.round( x * 2 ); const e = bins.get( b ) || [ Infinity, - Infinity ]; e[ 0 ] = Math.min( e[ 0 ], y ); e[ 1 ] = Math.max( e[ 1 ], y ); bins.set( b, e ); }
const body = x => { const b = Math.round( x * 2 ); for ( let d = 0; d < 6; d ++ ) for ( const s of [ b - d, b + d ] ) { const e = bins.get( s ); if ( e ) return e; } return [ 2.4, 6.2 ]; };
// the cabin is a tube 3.7 m across: higher than that above the centre line is the fin
let yMid = 0, cnt = 0;
for ( const [ b, e ] of bins ) if ( Math.abs( b / 2 ) < 6 ) { yMid += ( e[ 0 ] + Math.min( e[ 1 ], e[ 0 ] + 3.96 ) ) / 2; cnt ++; }
yMid /= cnt;
yMid = 4.0; // measured: bottom about 2.0 m, top about 6.0 m over the cabin (the wing box pulls the average down)
const top = 6.45;
let finTop = 0; for ( let k = 0; k < n; k ++ ) finTop = Math.max( finTop, B.p[ k * 3 + 1 ] );
const xs = [ Infinity, - Infinity ]; for ( let k = 0; k < n; k ++ ) { xs[ 0 ] = Math.min( xs[ 0 ], B.p[ k * 3 ] ); xs[ 1 ] = Math.max( xs[ 1 ], B.p[ k * 3 ] ); }
// engine axis: the engine internals
const E = parts.engine; let ey = 0, ez = 0, ex0 = Infinity, ex1 = - Infinity;
for ( let k = 0; k < E.p.length; k += 3 ) { ey += E.p[ k + 1 ]; ez += Math.abs( E.p[ k + 2 ] ); ex0 = Math.min( ex0, E.p[ k ] ); ex1 = Math.max( ex1, E.p[ k ] ); }
ey /= E.p.length / 3; ez /= E.p.length / 3;
console.log( 'scale', S.toFixed( 3 ), 'fuselage centre', yMid.toFixed( 2 ), 'top', top.toFixed( 2 ), 'fin top', finTop.toFixed( 2 ), 'engine', ey.toFixed( 2 ), ez.toFixed( 2 ), ex0.toFixed( 1 ), ex1.toFixed( 1 ) );
const part = new Float32Array( n ), lv = new Float32Array( n * 2 );
for ( let k = 0; k < n; k ++ ) {
	const x = B.p[ k * 3 ], y = B.p[ k * 3 + 1 ], z = B.p[ k * 3 + 2 ], az = Math.abs( z );
	const [ lo, hi ] = body( x ), cy = x > - 9 ? Math.min( hi, 6.2 ) - 1.98 : ( lo + Math.min( hi, lo + 3.96 ) ) / 2;
	const de = Math.hypot( y - ey, az - ez );
	let t;
	if ( az < R && y >= top && x < - 8 ) t = 1;
	else if ( az < R * 1.04 && y > Math.min( lo, 2.0 ) - 0.3 ) t = 0;
	else if ( de < 1.45 && x > ex0 - 3.5 && x < ex1 + 1.5 ) t = 3;
	else if ( az > 16.3 ) t = 4;
	else t = 2;
	part[ k ] = t;
	lv[ k * 2 ] = ( x - xs[ 0 ] ) / ( xs[ 1 ] - xs[ 0 ] );
	lv[ k * 2 + 1 ] = t === 1 ? ( y - top ) / ( finTop - top ) : Math.atan2( y - cy, az );
}

// write
const blobs = [], header = { parts: {} };
let off = 0;
const add = ( a ) => { const b = Buffer.from( a.buffer, a.byteOffset, a.byteLength ); blobs.push( b ); const o = off; off += b.length; return o; };
for ( const [ k, P ] of Object.entries( parts ) ) {
	const e = { v: P.p.length / 3, i: P.i.length, pos: add( new Float32Array( P.p ) ), idx: add( P.p.length / 3 < 65536 ? new Uint16Array( P.i ) : new Uint32Array( P.i ) ), wide: P.p.length / 3 >= 65536 };
	if ( P.i.length % 2 && ! e.wide ) add( new Uint16Array( 1 ) );
	if ( k === 'body' ) { e.part = add( part ); e.lv = add( lv ); }
	header.parts[ k ] = e;
}
const hj = Buffer.from( JSON.stringify( header ) ), pad = ( 4 - ( 4 + hj.length ) % 4 ) % 4;
const len = Buffer.alloc( 4 ); len.writeUInt32LE( hj.length + pad );
writeFileSync( 'public/models/a220.bin', Buffer.concat( [ len, hj, Buffer.alloc( pad, 32 ), ...blobs ] ) );
console.log( 'parts', Object.entries( header.parts ).map( ( [ k, e ] ) => k + ' ' + e.i / 3 ).join( ', ' ), 'bytes', off );
