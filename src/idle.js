// Loading work between the frames (8 Dec 2026).
//
// Martin's desktop, driving at 144 km/h: 2.5 % of the frames took over 16.7 ms, and at an even 60 FPS each of those is a
// frame shown twice, a hitch you see. They were the frames where loading work (building a street chunk, a world chunk's
// jobs, a facade photo strip) ran inside the frame on top of drawing it. Here that work runs after the frame has gone to
// the screen, in the time left before the next frame the pacer will draw:
//   - main.js calls `slot( start, ms )` at the end of every drawn frame: the next frame starts at start + ms;
//   - a message task runs right after the frame is handed over, and every worker (`onIdle( fn )`, fn( deadline ) does
//     work until the deadline and returns true when it has more to do) and every `nextIdle()` promise gets its turn
//     until 1.2 ms before the next frame;
//   - `starved()`: no idle time of 2 ms or more for 250 ms (a slow machine at its limit): the loop gives the loading a
//     small slice inside the frame again, so the city never stops coming in.

const workers = [], waiting = [];
let deadline = 0, lastIdle = 0, posted = false;
const ch = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;

function run() {

	posted = false;
	let t = performance.now();
	if ( deadline - t < 0.6 ) return;
	if ( deadline - t >= 2 ) lastIdle = t;
	// promises first (one each: a facade strip), then the workers in turn
	while ( waiting.length && performance.now() < deadline - 0.6 ) waiting.shift()();
	for ( const w of workers ) {

		if ( performance.now() >= deadline - 0.6 ) break;
		try { w( deadline ); } catch ( e ) { console.warn( 'idle', e ); }

	}

}

if ( ch ) ch.port1.onmessage = run;

// the frame that started at `start` (performance.now() ms) is drawn; the next one comes `ms` later
export function slot( start, ms ) {

	deadline = start + ms - 1.2;
	if ( ch && ! posted ) { posted = true; ch.port2.postMessage( 0 ); }

}

export function onIdle( fn ) { workers.push( fn ); }

// resolves in the next idle time (or on the next animation frame when there is none for 100 ms)
export function nextIdle() {

	return new Promise( r => {

		let done = false;
		const go = () => { if ( ! done ) { done = true; r(); } };
		waiting.push( go );
		setTimeout( () => { if ( ! done ) requestAnimationFrame( go ); }, 100 );

	} );

}

export const starved = () => performance.now() - lastIdle > 250;
export const idleLeft = () => deadline - performance.now();
