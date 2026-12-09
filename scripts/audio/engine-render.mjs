// Render the engine voice to WAV in Node: a short drive (idle, two blips, a pull through three gears with the shift
// cuts, a lift from high revs with the blow-off and the afterfire, the limiter, back to idle), with levels per stretch.
//   node scripts/audio/engine-render.mjs [car ...]            -> .cache/engine/<id>.wav
//   STEADY="rpm,throttle[,secs]" node ... [car ...]            -> a steady stretch instead (for spectra)
//   SPORT=1 the sport exhaust, TURBO=0..1.5 the turbo level, EV=1 prints the voice's events (bov, pop) with their times
//   CHECK=1 (npm test): every car has its own voice, nothing is NaN or clips, idle and full load sit in their level
//   windows, a turbo car blows off on the lift, a car that should bang does
// The boost follows the same rule as src/drive.js, so the turbo spools here as it does in the game.
import { EngineVoice } from '../../public/engine-worklet.js';
import { voiceFor, VOICES } from '../../src/engine-voices.js';
import { CAR_SPECS } from '../../src/vehicle.js';
import fs from 'fs';

const SR = 48000, B = 128, DT = B / SR;
const ids = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : CAR_SPECS.map( s => s.id );
const steady = process.env.STEADY ? process.env.STEADY.split( ',' ).map( Number ) : null;
fs.mkdirSync( '.cache/engine', { recursive: true } );
const CHECK = !! process.env.CHECK, bad = [];
for ( const id of ids ) {

	const spec = CAR_SPECS.find( s => s.id === id ), v = new EngineVoice( SR ), cfg = voiceFor( id, spec );
	v.config( cfg );
	const ev = []; let T = 0;
	v.onEvent = ( k, s ) => ev.push( `${ k }@${ T.toFixed( 2 ) }:${ s.toFixed( 2 ) }` );
	const red = spec.redline, lim = spec.limit, idle = 850, out = [], seg = {};
	let rpm = idle, boost = 0;
	// the drive: [ name, seconds, ( x 0..1, t ) => ( { rpm, thr, load, cut, shift } ) ]
	const pull = ( from, to ) => x => ( { rpm: from + ( to - from ) * x, thr: 1, load: 1 } );
	const shift = at => () => ( { rpm: at, thr: 1, load: 0.1, shift: 1 } );
	const plan = steady ? [ [ 'steady', steady[ 2 ] || 3, () => ( { rpm: steady[ 0 ], thr: steady[ 1 ], load: steady[ 1 ] } ) ] ] : [
		[ 'idle', 2, () => ( { rpm: idle, thr: 0, load: 0 } ) ],
		[ 'blip', 0.35, x => ( { rpm: idle + 2600 * x, thr: 0.8, load: 0.25 } ) ], [ 'fall', 0.9, x => ( { rpm: idle + 2600 * ( 1 - x ) ** 2, thr: 0, load: 0 } ) ],
		[ 'blip2', 0.45, x => ( { rpm: idle + 4200 * x, thr: 1, load: 0.3 } ) ], [ 'fall2', 1.2, x => ( { rpm: idle + 4200 * ( 1 - x ) ** 2, thr: 0, load: 0 } ) ],
		[ 'first', 2.2, pull( 1800, red ) ], [ 's1', 0.12, shift( red ) ],
		[ 'second', 3, pull( red * 0.62, red ) ], [ 's2', 0.12, shift( red ) ],
		[ 'third', 3.6, pull( red * 0.7, red * 0.97 ) ],
		// a pad's trigger comes up over a few frames
		[ 'ease', 0.1, x => ( { rpm: red * 0.97, thr: 1 - x, load: 1 - x } ) ],
		[ 'lift', 3, x => ( { rpm: Math.max( 1400, red * 0.97 - ( red * 0.97 - 1400 ) * x ), thr: 0, load: 0 } ) ],
		[ 'half', 2, x => ( { rpm: 2600 + 400 * x, thr: 0.35, load: 0.35 } ) ],
		[ 'rev', 1.2, pull( 3000, lim ) ],
		// as the game sends it: the physics holds the revs at the limit, the clutch carries next to nothing; the voice bounces
		[ 'limiter', 1.2, () => ( { rpm: lim, thr: 1, load: 0.05, cut: 1 } ) ],
		[ 'lift2', 2, x => ( { rpm: Math.max( idle, lim - ( lim - idle ) * Math.min( 1, x * 1.3 ) ), thr: 0, load: 0 } ) ],
		[ 'idle2', 1, () => ( { rpm: idle, thr: 0, load: 0 } ) ]
	];
	for ( const [ name, dur, f ] of plan ) {

		const buf = new Float32Array( Math.round( dur * SR / B ) * B );
		for ( let k = 0; k < buf.length / B; k ++ ) {

			const s = f( k * B / SR / dur, k ); rpm = s.rpm;
			const want = spec.turbo && s.thr > 0.25 && rpm > 2000 ? Math.min( 1, ( rpm - 2000 ) / 1800 ) * s.thr : 0;
			boost += ( want - boost ) * Math.min( 1, DT * ( want > boost ? 3.2 * rpm / 4000 : 5 ) );
			v.set( { rpm, thr: s.thr, load: s.load, boost, cut: s.cut || 0, shift: s.shift || 0, redline: red, idle, on: 1, sport: + ( process.env.SPORT || 0 ), turboVol: + ( process.env.TURBO ?? 1 ) } );
			v.render( buf.subarray( k * B, k * B + B ) ); T += DT;

		}
		let e = 0, p = 0; for ( const y of buf ) { e += y * y; p = Math.max( p, Math.abs( y ) ); }
		seg[ name ] = [ Math.sqrt( e / buf.length ).toFixed( 3 ), p.toFixed( 2 ) ];
		out.push( buf );

	}
	const n = out.reduce( ( a, b ) => a + b.length, 0 ), d = Buffer.alloc( 44 + n * 2 );
	d.write( 'RIFF', 0 ); d.writeUInt32LE( 36 + n * 2, 4 ); d.write( 'WAVEfmt ', 8 ); d.writeUInt32LE( 16, 16 ); d.writeUInt16LE( 1, 20 ); d.writeUInt16LE( 1, 22 );
	d.writeUInt32LE( SR, 24 ); d.writeUInt32LE( SR * 2, 28 ); d.writeUInt16LE( 2, 32 ); d.writeUInt16LE( 16, 34 ); d.write( 'data', 36 ); d.writeUInt32LE( n * 2, 40 );
	let o = 44; for ( const b of out ) for ( const y of b ) { d.writeInt16LE( Math.round( Math.max( - 1, Math.min( 1, y ) ) * 32767 ), o ); o += 2; }
	fs.writeFileSync( `.cache/engine/${ id }${ steady ? '-steady' : '' }.wav`, d );
	console.log( id.padEnd( 10 ), Object.entries( seg ).filter( ( [ k ] ) => ! /^s\d|ease|fall|blip/.test( k ) ).map( ( [ k, [ r, p ] ] ) => `${ k } ${ r }/${ p }` ).join( '  ' ) );
	if ( process.env.EV ) console.log( '   ', ev.join( ' ' ) );
	if ( CHECK && ! steady ) {

		const fail = m => bad.push( `${ id }: ${ m }` ), R = k => + seg[ k ][ 0 ], pk = Math.max( ...Object.values( seg ).map( x => + x[ 1 ] ) );
		if ( ! VOICES[ id ] ) fail( 'no voice in src/engine-voices.js (layout, turbo, blow-off kind, pops)' );
		if ( out.some( b => b.some( y => ! Number.isFinite( y ) ) ) ) fail( 'NaN in the output' );
		if ( pk > 0.99 ) fail( `clips (${ pk })` );
		if ( R( 'idle' ) < 0.009 || R( 'idle' ) > 0.06 ) fail( `idle level ${ R( 'idle' ) }` );
		if ( R( 'third' ) < 0.085 || R( 'third' ) > 0.23 ) fail( `full-load level ${ R( 'third' ) }` );
		if ( R( 'third' ) < R( 'idle' ) * 2.5 ) fail( 'full load is not clearly louder than idle' );
		if ( R( 'limiter' ) < R( 'third' ) * 0.55 ) fail( `the limiter goes quiet (${ R( 'limiter' ) } against full load ${ R( 'third' ) })` );
		if ( spec.turbo && ! ev.some( e => e.startsWith( 'bov' ) ) ) fail( 'a turbo car without a blow-off on the lift' );
		if ( ! spec.turbo && ev.some( e => e.startsWith( 'bov' ) ) ) fail( 'a blow-off without a turbo' );
		if ( ( cfg.pops || 0 ) >= 0.3 && ! ev.some( e => e.startsWith( 'pop' ) ) ) fail( 'no bang on any lift or shift' );

	}

}
if ( CHECK ) { if ( bad.length ) { console.error( '\nengine voice: ' + bad.length + ' problems\n  ' + bad.join( '\n  ' ) ); process.exit( 1 ); } console.log( `engine voices ok: ${ ids.length } cars` ); }
