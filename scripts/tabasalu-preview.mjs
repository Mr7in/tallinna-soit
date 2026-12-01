// Draws the Tabasalu layout over the aerial photo (kept in .cache/tabasalu/ortho.jpg) to check it: node scripts/tabasalu-preview.mjs out.json
// (the picture itself is made by the python helper next to it). Prints a summary.
import { writeFileSync } from 'node:fs';
import { layout, at, STEP, PAVED, HALF } from '../src/tabasalu-layout.js';
const L = layout(), T = L.T, n = T.n;
const en = ( [ x, z ] ) => [ x + 542000, 6589000 - z ];
const run = ( a, m, side, o0, o1 ) => { const A = [], B = []; for ( let q = 0; q < m; q ++ ) { A.push( en( at( T, a + q, side * o0 ) ) ); B.push( en( at( T, a + q, side * o1 ) ) ); } return [ A, B ]; };
const out = {
	path: T.P.map( en ), len: T.len,
	corners: L.corners.map( c => ( { i0: c.i0, n: c.n, dir: c.dir, r: Math.round( c.r ), turn: +c.turn.toFixed( 2 ) } ) ),
	kerbs: L.kerbs.map( k => run( k.a, k.m, k.side, k.o0, k.o1 ) ),
	cones: L.cones.map( en ),
	tyres: L.tyres.map( w => { const P = []; for ( let q = 0; q < w.m; q += 0.4 / STEP * 2 ) P.push( en( at( T, w.a + q, w.side * w.off ) ) ); return P; } ),
	gates: L.gates.map( g => [ en( at( T, g, HALF + 1 ) ), en( at( T, g, - HALF - 1 ) ) ] ),
	tents: L.tents.map( t => ( { c: en( [ t.x, t.z ] ), yaw: t.yaw, w: t.w, d: t.d } ) ),
	cars: L.cars.map( c => ( { c: en( [ c.x, c.z ] ), yaw: c.yaw } ) ),
	lorries: L.lorries.map( c => ( { c: en( [ c.x, c.z ] ), yaw: c.yaw, len: c.len } ) ),
	paved: PAVED.map( P => P.map( en ) ), boards: L.boards.map( b => en( [ b.x, b.z ] ) ), poles: L.poles.map( en ),
	grid: L.grid.map( g => ( { c: en( [ g.x, g.z ] ), yaw: g.yaw } ) ), start: en( [ L.start.x, L.start.z ] ),
};
writeFileSync( process.argv[ 2 ] || 'preview.json', JSON.stringify( out ) );
console.log( 'length', T.len.toFixed( 0 ), 'm; corners', L.corners.length, JSON.stringify( out.corners ), '; kerbs', L.kerbs.length, 'cones', L.cones.length, 'tyre walls', L.tyres.length, 'gates', L.gates.length, 'tents', L.tents.length, 'cars', L.cars.length );
