// Render the synthesised engine to WAV in Node, with levels per stretch: idle, a full-throttle pull to the limiter, a
// lift (blow-off, overrun pops), back to idle. node scripts/audio/engine-render.mjs [car ...] (out: .cache/engine/<id>.wav)
import { EngineVoice } from '../../public/engine-worklet.js';
import { voiceFor } from '../../src/engine-voices.js';
import { CAR_SPECS } from '../../src/vehicle.js';
import fs from 'fs';

const SR = 48000, B = 128;
const ids = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : CAR_SPECS.map( s => s.id );
fs.mkdirSync( '.cache/engine', { recursive: true } );
for ( const id of ids ) {

	const spec = CAR_SPECS.find( s => s.id === id ), v = new EngineVoice( SR ), cfg = voiceFor( id, spec );
	v.config( cfg );
	const red = spec.redline, lim = spec.limit, idle = 850, out = [], seg = {};
	let rpm = idle, boost = 0, t = 0;
	const plan = [ [ 'idle', 2.5 ], [ 'pull', 5 ], [ 'limiter', 1.2 ], [ 'lift', 2.5 ], [ 'idle2', 1.5 ] ];
	for ( const [ name, dur ] of plan ) {

		const buf = [];
		for ( let k = 0; k < dur * SR / B; k ++ ) {

			const x = k * B / SR / dur;
			let thr = 0, load = 0, cut = 0;
			if ( name === 'pull' ) { thr = 1; load = 1; rpm = 2000 + ( red - 2000 ) * x; }
			else if ( name === 'limiter' ) { thr = 1; load = 0.3; rpm = lim - 150 + 150 * ( ( k >> 4 ) & 1 ); cut = ( k >> 4 ) & 1; }
			else if ( name === 'lift' ) { rpm = Math.max( 1500, red - ( red - 1500 ) * Math.min( 1, x * 1.6 ) ); if ( k === 0 ) v.trigger( 'bov', boost ); if ( k % 60 === 20 && rpm > 3600 ) v.trigger( 'pop', 1 ); }
			else rpm = idle;
			if ( spec.turbo ) boost += ( ( thr > 0.5 && rpm > 3000 ? Math.min( 1, ( rpm - 3000 ) / 1500 ) : 0 ) - boost ) * ( thr > 0.5 ? 0.004 : 0.05 );
			v.set( { rpm, thr, load, boost, cut, redline: red, idle, on: 1 } );
			const o = new Float32Array( B ); v.render( o ); for ( const y of o ) buf.push( y ); t += B / SR;

		}
		let s = 0, p = 0; for ( const y of buf ) { s += y * y; p = Math.max( p, Math.abs( y ) ); }
		seg[ name ] = [ Math.sqrt( s / buf.length ).toFixed( 3 ), p.toFixed( 2 ) ];
		for ( const y of buf ) out.push( y );

	}
	// 16-bit WAV
	const d = Buffer.alloc( 44 + out.length * 2 );
	d.write( 'RIFF', 0 ); d.writeUInt32LE( 36 + out.length * 2, 4 ); d.write( 'WAVEfmt ', 8 ); d.writeUInt32LE( 16, 16 ); d.writeUInt16LE( 1, 20 ); d.writeUInt16LE( 1, 22 );
	d.writeUInt32LE( SR, 24 ); d.writeUInt32LE( SR * 2, 28 ); d.writeUInt16LE( 2, 32 ); d.writeUInt16LE( 16, 34 ); d.write( 'data', 36 ); d.writeUInt32LE( out.length * 2, 40 );
	out.forEach( ( y, i ) => d.writeInt16LE( Math.round( Math.max( - 1, Math.min( 1, y ) ) * 32767 ), 44 + i * 2 ) );
	fs.writeFileSync( `.cache/engine/${ id }.wav`, d );
	console.log( id.padEnd( 10 ), Object.entries( seg ).map( ( [ k, [ r, p ] ] ) => `${ k } ${ r }/${ p }` ).join( '  ' ) );

}
