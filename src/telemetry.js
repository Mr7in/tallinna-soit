// Anonymous game events for making the game better: which cars, modes, songs and settings players use, how long they
// drive, how smooth it runs. No names, emails or IP addresses: a random player id kept in this browser only.
// Events are queued and sent in small batches (every few minutes and when the tab is hidden), so a player costs only a
// handful of Worker requests per session. The Worker (POST /api/ev) writes them to Workers Analytics Engine.
//
//   track( name, a, b, n, v )   a, b: short texts (car id, mode id ...), n, v: numbers

const KEY = 'tsoit2.pid';
const FLUSH_MS = 180000, MAX_QUEUE = 60, MAX_ERRORS = 5;

let pid = '';
try { pid = localStorage.getItem( KEY ) || ''; if ( ! pid ) { pid = Math.random().toString( 36 ).slice( 2, 12 ); localStorage.setItem( KEY, pid ); } } catch { pid = 'anon'; }
const sid = Math.random().toString( 36 ).slice( 2, 10 );
const touch = matchMedia( '(pointer: coarse)' ).matches;
const device = touch ? ( Math.min( screen.width, screen.height ) >= 700 ? 'tablet' : 'phone' ) : 'desktop';
const t0 = performance.now();
let queue = [], timer = 0, errors = 0, input = '', lang = 'et';

const off = /[?&](notrack|robot)\b/.test( location.search ) || location.hostname === 'localhost' || location.hostname === '127.0.0.1';

function send( useBeacon ) {

	clearTimeout( timer ); timer = 0;
	if ( ! queue.length || off ) { queue = []; return; }
	const body = JSON.stringify( { pid, sid, device, input, lang, ev: queue.splice( 0, MAX_QUEUE ) } );
	try {

		if ( useBeacon && navigator.sendBeacon ) navigator.sendBeacon( '/api/ev', new Blob( [ body ], { type: 'application/json' } ) );
		else fetch( '/api/ev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true } ).catch( () => {} );

	} catch { /* never break the game for analytics */ }

}

const str = x => x === undefined || x === null ? '' : String( x ).slice( 0, 60 );
const num = x => Number.isFinite( + x ) ? + x : 0;

export function track( name, a, b, n, v ) {

	queue.push( [ str( name ), str( a ), str( b ), num( n ), num( v ) ] );
	if ( queue.length >= MAX_QUEUE ) send( false );
	else if ( ! timer ) timer = setTimeout( () => send( false ), FLUSH_MS );

}

export const telemetry = {

	track,
	setInput( i ) { if ( i && i !== input ) { input = i; track( 'input', i ); } },
	setLang( l ) { lang = l === 'en' ? 'en' : 'et'; },
	flush: () => send( false ),

	// driving time, frame rate: one sample a minute while driving. n = average FPS, v = % of frames over 33 ms,
	// a = the 99th percentile frame in ms, b = the longest frame in ms + 'L' when the light (phone) graphics ran.
	drive: { secs: 0, frames: 0, slow: 0, win: 0, dts: [] },
	lite: false,
	pace: null, // () => the pacer's rate and the GPU's median ms, e.g. 'p120 g4.2' (main.js)
	spent: null, // () => [ a, b ] for the 'fpsx' event (main.js)
	frame( dt ) {

		const d = this.drive;
		d.secs += dt; d.win += dt; d.frames ++; if ( dt > 0.034 ) d.slow ++;
		if ( d.dts.length < 20000 ) d.dts.push( dt );
		if ( d.win >= 60 ) {

			d.dts.sort( ( x, y ) => x - y );
			const p99 = d.dts[ Math.min( d.dts.length - 1, Math.floor( d.dts.length * 0.99 ) ) ] || 0, max = d.dts[ d.dts.length - 1 ] || 0;
			track( 'fps', String( Math.round( p99 * 1000 ) ), Math.round( max * 1000 ) + ( this.lite ? 'L' : '' ) + ( this.pace ? ' ' + this.pace() : '' ), Math.round( d.frames / d.win ), Math.round( 1000 * d.slow / d.frames ) / 10 );
			// where the frame's JS went: a = 'j<median frame JS ms> i<loading between frames ms> o<late>', b = the five biggest
			// stages with their average ms (main.js spentLine)
			const sp = this.spent && this.spent(); if ( sp ) track( 'fpsx', sp[ 0 ], sp[ 1 ], Math.round( d.frames / d.win ), 0 );
			d.win = 0; d.frames = 0; d.slow = 0; d.dts.length = 0;

		}

	},

};

addEventListener( 'pagehide', () => { track( 'end', '', '', Math.round( ( performance.now() - t0 ) / 1000 ), Math.round( telemetry.drive.secs ) ); send( true ); } );
addEventListener( 'visibilitychange', () => { if ( document.visibilityState === 'hidden' ) send( true ); } );
addEventListener( 'error', e => { if ( errors ++ < MAX_ERRORS ) track( 'error', ( e.message || '' ).slice( 0, 60 ), ( ( e.filename || '' ).split( '/' ).pop() + ':' + e.lineno ).slice( 0, 60 ) ); } );
addEventListener( 'unhandledrejection', e => { if ( errors ++ < MAX_ERRORS ) track( 'error', String( e.reason && e.reason.message || e.reason ).slice( 0, 60 ), 'promise' ); } );
