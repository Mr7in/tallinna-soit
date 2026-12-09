// Frame pacing and GPU timing (8 Dec 2026).
//
// Martin's desktop: a 240 Hz screen without variable refresh. Left unlimited, the game ran at 100..160 FPS, so one frame
// stayed on screen for 2, then 3, then 4 refreshes in turn: the counter said 140, the picture judders. An even rate reads
// smoother than a higher, uneven one. The pacer draws on every n-th refresh of the screen (it counts refreshes, it does
// not wait out milliseconds, so a frame never lands half a refresh late) and picks n by itself:
//   - the refresh rate is measured from the gaps between animation frames that did no work (skipped refreshes), else the
//     shortest steady gap, snapped to a common rate;
//   - n starts at the smallest value that keeps the rate near MAX_FPS or under (165 Hz: every refresh; 240 Hz: every 2nd = 120);
//   - while every frame takes longer than one refresh, the gaps are whole refreshes anyway and the measured rate is
//     that cadence: the result is the same even pacing; the true rate shows as soon as frames are cheap again;
//   - when more than 2 % of the drawn frames in 2 s miss their slot, one refresh more per frame (120 -> 80 -> 60);
//   - when the work of a frame (the longer of the JS time and the GPU time) has stayed well inside a shorter slot for
//     6 s, one refresh less. Never under ~60 by itself: below that the graphics tier is the thing to change (quality.js).
// A fixed limit by hand (120, 60) uses the same counting when the screen's rate is a multiple of it, else milliseconds.

const RATES = [ 48, 50, 60, 72, 75, 85, 90, 100, 120, 144, 160, 165, 170, 175, 180, 200, 240, 280, 300, 360 ];
export const MAX_FPS = 144;

export class Pacer {

	constructor() {

		this.hz = 60; this.vs = 1000 / 60; // the screen's refresh and its period in ms
		this.n = 1; // draw on every n-th refresh
		this.gaps = []; // gaps after skipped refreshes (clean refresh periods)
		this.all = []; // every gap, to bootstrap
		this.lastRaf = 0; this.lastDraw = 0; this.skipped = false; this.count = 0;
		this.win = { t: 0, frames: 0, late: 0, cost: [] };
		this.calm = 0; // seconds the work has fitted a shorter slot
		this.fixed = 0; // a limit by hand (FPS), 0 = auto
		this.cap = 0; // a lower limit from the graphics governor (30)
		this.auto = true;
		this.hold = 0;

	}

	// the screen's refresh rate from the clean gaps
	measure() {

		const src = this.gaps.length >= 30 ? this.gaps : this.all.length >= 60 ? this.all : null;
		if ( ! src ) return;
		const a = src.slice( - 240 ).sort( ( x, y ) => x - y );
		const p = a[ Math.floor( a.length * ( src === this.gaps ? 0.5 : 0.1 ) ) ];
		if ( ! ( p > 1 ) ) return;
		const hz = 1000 / p;
		let best = RATES[ 0 ];
		for ( const r of RATES ) if ( Math.abs( r - hz ) < Math.abs( best - hz ) ) best = r;
		if ( Math.abs( best - hz ) / hz > 0.06 ) best = Math.round( hz ); // an odd screen: take it as measured
		// a new rate keeps n inside the rules (an n of 4 from 240 Hz on a rate measured as 120 was 30 FPS: telemetry p30)
		if ( best !== this.hz ) { this.hz = best; this.vs = 1000 / best; this.n = Math.min( this.maxN(), Math.max( this.minN(), this.n ) ); this.settle(); }

	}

	settle( s = 2 ) { this.hold = s; this.win = { t: 0, frames: 0, late: 0, cost: [] }; this.calm = 0; }

	// the smallest and largest n the rules allow on this screen
	minN() {

		const lim = this.cap && ( ! this.fixed || this.fixed > this.cap ) ? this.cap : this.fixed;
		if ( lim ) return Math.max( 1, Math.round( this.hz / lim ) );
		return Math.max( 1, Math.ceil( this.hz / ( MAX_FPS * 1.2 ) - 0.02 ) ); // 165 Hz: every refresh; 240 Hz: every 2nd

	}

	maxN() { return Math.max( this.minN(), Math.floor( this.hz / 57 ) ); }

	// set the limit: 'auto', 0 (none), or FPS
	setLimit( v ) { this.auto = v === 'auto'; this.fixed = typeof v === 'number' ? v : 0; this.n = this.minN(); this.settle(); }

	// called at the top of every animation frame; true = draw this one
	tick( now ) {

		const gap = this.lastRaf ? now - this.lastRaf : 0;
		this.lastRaf = now;
		if ( gap > 0 && gap < 60 ) {

			if ( this.skipped ) { this.gaps.push( gap ); if ( this.gaps.length > 400 ) this.gaps.splice( 0, 200 ); }
			this.all.push( gap ); if ( this.all.length > 400 ) this.all.splice( 0, 200 );

		}

		if ( ( ++ this.count & 63 ) === 0 ) this.measure();
		// a limit by hand that is not a whole share of this screen's rate: milliseconds, as before
		const lim = this.cap && ( ! this.fixed || this.fixed > this.cap ) ? this.cap : this.fixed;
		if ( ! this.auto && ! lim ) { this.skipped = false; this.lastDraw = now; return true; }
		if ( lim && Math.abs( this.hz / Math.round( this.hz / lim ) - lim ) / lim > 0.08 ) {

			if ( this.lastDraw && now - this.lastDraw < 1000 / lim - 1.5 ) { this.skipped = true; return false; }
			this.skipped = false; this.lastDraw = now; return true;

		}

		if ( ! this.auto ) this.n = this.minN();
		// draw when n refreshes have passed since the last drawn frame (half a refresh of slack for timer noise)
		if ( this.lastDraw && now - this.lastDraw < ( this.n - 0.5 ) * this.vs ) { this.skipped = true; return false; }
		const late = this.lastDraw ? ( now - this.lastDraw ) / this.vs - this.n : 0;
		this.skipped = false;
		this.lastDraw = now;
		if ( this.auto ) this.judge( late );
		return true;

	}

	// after a drawn frame: how long its work took (ms): the JS of the frame and, when known, the GPU's time
	cost( ms ) { if ( this.win.cost.length < 600 ) this.win.cost.push( ms ); }

	judge( late ) {

		const W = this.win;
		if ( this.hold > 0 ) { this.hold -= this.n * this.vs / 1000; return; }
		W.frames ++; W.t += this.n * this.vs / 1000;
		if ( late > 0.5 ) W.late ++;
		if ( W.t < 2 ) return;
		const lo = this.minN(), hi = this.maxN();
		if ( this.n < lo ) this.n = lo;
		if ( W.late > Math.max( 2, W.frames * 0.02 ) && this.n < hi ) { this.n ++; this.calm = 0; this.settle( 1 ); return; }
		const c = W.cost.sort( ( x, y ) => x - y ), p95 = c.length ? c[ Math.floor( c.length * 0.95 ) ] : 1e9;
		if ( this.n > lo && W.late === 0 && p95 < 0.72 * ( this.n - 1 ) * this.vs ) this.calm += W.t; else this.calm = 0;
		this.win = { t: 0, frames: 0, late: 0, cost: [] };
		if ( this.calm >= 6 ) { this.n --; this.calm = 0; this.settle( 1 ); }

	}

	get fps() { return this.hz / this.n; }

}

// GPU time of a frame with EXT_disjoint_timer_query_webgl2 (results come a few frames late). Without the extension
// (Safari, Firefox, most phones) `ms` stays 0 and the callers fall back to the frame time.
export class GpuTimer {

	// Results arrive a few frames late. Until 9 Dec 2026 they were collected only in end(), and begin() refused a new query
	// while five were waiting: one moment when the card ran five frames behind (a loading hitch) and no query was ever
	// collected again. The last value stayed for the whole session (telemetry: g29.8 and g37.2 for an hour), the pacer
	// took every frame as 37 ms of work and held 60 FPS or less on a 240 Hz screen, and the resolution sat on its floor.
	// Now: collected every frame, a query not answered within 30 frames is dropped, and a value older than 1.5 s is not used.

	constructor( gl ) {

		this.gl = gl;
		this.ext = gl && gl.getExtension ? gl.getExtension( 'EXT_disjoint_timer_query_webgl2' ) : null;
		this.q = []; this.cur = null; this.ms = 0; this.samples = []; this.at = 0;

	}

	collect() {

		const gl = this.gl, e = this.ext;
		if ( ! e ) return;
		if ( gl.getParameter( e.GPU_DISJOINT_EXT ) ) { for ( const o of this.q ) gl.deleteQuery( o.q ); this.q.length = 0; return; }
		while ( this.q.length && gl.getQueryParameter( this.q[ 0 ].q, gl.QUERY_RESULT_AVAILABLE ) ) {

			const o = this.q.shift();
			const ns = gl.getQueryParameter( o.q, gl.QUERY_RESULT );
			gl.deleteQuery( o.q );
			this.ms = ns / 1e6; this.at = performance.now();
			this.samples.push( this.ms ); if ( this.samples.length > 240 ) this.samples.splice( 0, 120 );

		}

		for ( const o of this.q ) o.age ++;
		while ( this.q.length && this.q[ 0 ].age > 30 ) gl.deleteQuery( this.q.shift().q );

	}

	begin() {

		const gl = this.gl, e = this.ext;
		if ( ! e || this.cur ) return;
		this.collect();
		if ( this.q.length > 6 ) return;
		const q = gl.createQuery();
		gl.beginQuery( e.TIME_ELAPSED_EXT, q );
		this.cur = q;

	}

	end() {

		const gl = this.gl, e = this.ext;
		if ( ! this.cur ) return;
		gl.endQuery( e.TIME_ELAPSED_EXT );
		this.q.push( { q: this.cur, age: 0 } ); this.cur = null;

	}

	// a value from the last 1.5 s
	get fresh() { return !! this.ext && this.at > 0 && performance.now() - this.at < 1500; }
	get ok() { return this.fresh && this.samples.length > 0; }
	get last() { return this.fresh ? this.ms : 0; }

	// median GPU ms of the last k samples
	median( k = 60 ) {

		const a = this.samples.slice( - k ).sort( ( x, y ) => x - y );
		return a.length ? a[ a.length >> 1 ] : 0;

	}

}
