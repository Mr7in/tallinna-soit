// Tallinn Racing engine voice, an AudioWorklet (also imported by scripts/audio/engine-render.mjs, which renders WAVs in
// Node, so this file must stay self-contained).
//
// A physical model, not oscillators: the crank turns through its 720 degree four-stroke cycle and every cylinder fires at
// its own crank angle. Each firing opens an exhaust valve and sends a pressure pulse (a steep rise, then the blowdown)
// down the header of its bank; on a boxer with unequal headers, or a cross-plane V8, the pulses reach the collector
// unevenly, which is where the burble comes from. The banks ring as damped pipes (a delay line fed back on itself), the
// silencer and the body add a few resonances, and the whole is darkened or opened by revs and load. On top: the intake
// roar under throttle, the valvetrain ticking at idle, the rasp (the upper band driven into an uneven clip, as a loud
// pressure wave steepens), the turbo (compressor whine as narrow-band air, never a pure sine, chopped by the exhaust
// pulses that drive the turbine), the blow-off or compressor flutter on a lift, pops on the overrun and the limiter's cut.
// The car settings live in src/engine-voices.js.

const clamp = ( x, a, b ) => x < a ? a : x > b ? b : x;

// two-pole filter (RBJ cookbook): lp, hp, bp (0 dB peak)
class BQ {

	constructor( type, f, q, sr ) { this.z1 = 0; this.z2 = 0; if ( type ) this.set( type, f, q, sr ); else { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; } }
	set( type, f, q, sr ) {

		const w = 2 * Math.PI * clamp( f, 10, sr * 0.45 ) / sr, cw = Math.cos( w ), al = Math.sin( w ) / ( 2 * q ), a0 = 1 + al;
		let b0, b1, b2;
		if ( type === 'lp' ) { b0 = ( 1 - cw ) / 2; b1 = 1 - cw; b2 = b0; } else if ( type === 'hp' ) { b0 = ( 1 + cw ) / 2; b1 = - ( 1 + cw ); b2 = b0; } else { b0 = al; b1 = 0; b2 = - al; }
		this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = - 2 * cw / a0; this.a2 = ( 1 - al ) / a0;
		return this;

	}
	run( x ) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }

}

// a pipe: the pulse runs to the open end, comes back inverted and a little duller, and runs again
class Pipe {

	constructor( sr, len, fb, damp ) {

		this.n = 8192; this.b = new Float32Array( this.n ); this.w = 0; this.lp = 0;
		this.d = clamp( Math.round( 2 * len / 340 * sr ), 2, this.n - 1 ); this.fb = fb; this.k = damp;

	}
	run( x ) {

		const r = this.b[ ( this.w - this.d + this.n ) % this.n ];
		this.lp += ( r - this.lp ) * this.k;
		const y = x + this.fb * this.lp;
		this.b[ this.w ] = y; this.w = ( this.w + 1 ) % this.n;
		return y;

	}

}

// xorshift: every car gets the same cylinder-to-cylinder character each time
function rnd( seed ) { let s = ( seed >>> 0 ) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export class EngineVoice {

	constructor( sr ) {

		this.sr = sr; this.c = null; this.r = rnd( 99 );
		this.p = { rpm: 850, thr: 0, load: 0, boost: 0, on: 1, cut: 0, shift: 0, redline: 7000, idle: 850, vol: 1 };
		this.rpm = 850; this.thr = 0; this.load = 0; this.boost = 0; this.spin = 0; this.on = 0; this.theta = 0;
		this.pulses = []; this.env = 0; this.cutN = 0; this.popQ = 0; this.crack = 0; this.tick = 0;
		this.bovT = 9; this.bovK = 0; this.bovPh = 0; this.wgPh = 0; this.wj = 0; this.t = 0; this.alsT = 0;

	}

	config( c ) {

		const sr = this.sr, r = rnd( c.seed || 7 ), n = c.order.length;
		this.c = c;
		// firing events: crank angle (even spacing unless `fire` gives the angles), cylinder, bank, and when the pulse reaches
		// the collector (`delay`, ms: unequal headers) with a fixed strength per cylinder (no two cylinders breathe alike)
		this.ev = c.order.map( ( cyl, k ) => ( {

			a: ( ( ( c.fire ? c.fire[ k ] : k * 720 / n ) % 720 ) + 720 ) % 720, cyl,
			bank: c.banks ? c.banks[ cyl - 1 ] : 0,
			delay: ( c.delay ? c.delay[ cyl - 1 ] : 0 ) * sr / 1000,
			gain: ( c.cylGain ? c.cylGain[ cyl - 1 ] : 1 ) * ( 1 + ( r() * 2 - 1 ) * ( c.bias ?? 0.05 ) )

		} ) ).sort( ( a, b ) => a.a - b.a );
		this.pipes = c.pipes.map( p => new Pipe( sr, p.len, p.fb, p.damp ?? 0.5 ) );
		this.res = c.res.map( ( [ f, q, g ] ) => ( { f: new BQ( 'bp', f, q, sr ), g } ) );
		this.lp1 = new BQ( 'lp', 2000, 0.6, sr ); this.lp2 = new BQ( 'lp', 3000, 0.55, sr );
		this.hp = new BQ( 'hp', c.hp || 30, 0.7, sr );
		this.inBp = new BQ( 'bp', c.intakeF || 500, c.intakeQ || 1.3, sr ); this.inLp = new BQ( 'lp', ( c.intakeF || 500 ) * 2.2, 0.6, sr );
		this.tkBp = new BQ( 'bp', c.tickF || 3200, 1.2, sr );
		this.rHp1 = new BQ( 'hp', c.raspF || 1000, 0.7, sr ); this.rHp2 = new BQ( 'hp', c.raspF || 1000, 0.7, sr );
		this.rLp = new BQ( 'lp', c.raspTop || 6500, 0.6, sr ); this.rDc = new BQ( 'hp', 300, 0.7, sr );
		this.whBp1 = new BQ( 'bp', 2000, 22, sr ); this.whBp2 = new BQ( 'bp', 4000, 16, sr ); this.airBp = new BQ( 'bp', 1300, 1.4, sr );
		this.bovBp = new BQ( 'bp', 2000, 1.3, sr ); this.bovLp = new BQ( 'lp', 4000, 0.7, sr );
		this.crHp = new BQ( 'hp', 700, 0.7, sr ); this.crLp = new BQ( 'lp', 5000, 0.7, sr );
		this.outLp = new BQ( 'lp', 11000, 0.6, sr ); this.airHp = new BQ( 'hp', 600, 0.7, sr ); this.airLp = new BQ( 'lp', c.airTop || 2000, 0.6, sr );
		this.pulses.length = 0; this.whPh = 0;

	}

	set( o ) { Object.assign( this.p, o ); }

	trigger( kind, k ) {

		const c = this.c; if ( ! c ) return;
		if ( kind === 'bov' && c.turbo ) { this.bovT = 0; this.bovK = clamp( k, 0, 1 ) * ( c.bov ?? 1 ); this.bovPh = 0; }
		else if ( kind === 'pop' ) this.popQ = Math.min( 3, this.popQ + 1 );

	}

	// one firing reaches the cylinder's exhaust valve
	fire( e ) {

		const c = this.c, r = this.r, rpm = this.rpm, ld = this.load, idle = this.p.idle;
		const overrun = this.thr < 0.05 && rpm > idle + 600;
		let amp = ( c.base + ( 1 - c.base ) * ld ) * e.gain * ( 1 + ( r() * 2 - 1 ) * ( c.rough + ( c.roughIdle || 0 ) * clamp( 1 - ( rpm - idle ) / 1200, 0, 1 ) ) );
		let nz = c.noise * ( 0.7 + 0.6 * ld ), deg = c.pulseDeg * ( 0.85 + 0.3 * ld ), bang = 0;
		if ( this.p.cut || this.p.shift ) {

			// ignition cut (limiter, or the box cutting for a shift): the cylinder pumps air, now and then a pop in the pipe
			this.cutN ++; amp *= c.cutAmp ?? 0.3; nz = Math.min( 0.9, nz + 0.2 );
			if ( r() < ( c.pops || 0 ) * 0.6 ) bang = 1;

		} else if ( this.cutN ) { amp *= 1 + ( c.bark ?? 0.6 ) * Math.min( 1, this.cutN / 3 ); this.cutN = Math.max( 0, this.cutN - 2 ); }
		if ( overrun ) {

			amp *= c.overrun ?? 0.45; nz = Math.min( 0.9, nz + 0.15 );
			const hi = clamp( ( rpm - 2800 ) / 2500, 0, 1 );
			// anti-lag (rally cars): for a few seconds after a lift the charge burns in the manifold, bangs in runs
			const als = c.als ? c.als * hi * ( this.alsT < 2.5 ? 1 : Math.max( 0, 1 - ( this.alsT - 2.5 ) / 2 ) ) : 0;
			if ( this.popQ > 0 && r() < 0.5 ) { this.popQ --; bang = 1; }
			else if ( r() < als * 0.35 + ( c.pops || 0 ) * 0.04 * hi ) bang = 1;

		}

		if ( bang ) { amp = ( 1.6 + r() * 1.6 ) * ( c.bang ?? 1 ); nz = 0.75; deg = c.pulseDeg * 0.5; this.crack = Math.max( this.crack, 0.5 + 0.5 * r() ); }
		const sr = this.sr, tau = clamp( deg / ( rpm * 6 ) * sr, sr * 0.0003, sr * ( c.pulseMax || 0.005 ) );
		const rise = tau * ( c.rise ?? 0.3 ) * ( 1 - 0.3 * ld );
		const late = e.delay + ( r() * 2 - 1 ) * ( c.jitter ?? 0.6 ) / ( rpm * 6 ) * sr;
		if ( this.pulses.length < 32 ) this.pulses.push( { b: e.bank, amp, nz, tau, rise, t: - Math.max( 0, late ) } );
		if ( c.tick ) this.tick = c.tick * clamp( 1 - ( rpm - idle ) / 2500, 0.15, 1 );

	}

	render( out ) {

		const c = this.c; if ( ! c ) { out.fill( 0 ); return; }
		const sr = this.sr, P = this.p, r = this.r, N = out.length, dt = N / sr;
		const kf = 1 - Math.exp( - dt / 0.02 ), ks = 1 - Math.exp( - dt / 0.06 );
		// idle lope: an idle never holds exactly still
		const lope = P.rpm < P.idle + 200 ? ( Math.sin( this.t * 2.1 ) + 0.6 * Math.sin( this.t * 0.73 ) ) * ( c.lope ?? 12 ) : 0;
		this.rpm += ( P.rpm + lope - this.rpm ) * ( 1 - Math.exp( - dt / 0.012 ) );
		this.thr += ( P.thr - this.thr ) * kf;
		this.load += ( Math.max( P.load, P.thr * 0.6 ) - this.load ) * ks;
		this.boost += ( P.boost - this.boost ) * ks;
		this.on += ( ( P.on ? 1 : 0 ) - this.on ) * ( 1 - Math.exp( - dt / 0.05 ) );
		this.alsT = this.thr < 0.05 ? this.alsT + dt : 0;
		this.t += dt;
		const rpm = this.rpm, ld = this.load, rr = clamp( rpm / P.redline, 0, 1.1 );
		const bright = c.lp0 + c.lpRpm * rpm / 1000 + c.lpLoad * ld - ( c.turbo ? ( c.muffle || 0 ) * ( 1 - 0.5 * this.boost ) : 0 );
		this.lp1.set( 'lp', bright, 0.6, sr ); this.lp2.set( 'lp', bright * 1.7, 0.55, sr );
		const gain = c.gain * P.vol * this.on * ( c.idleVol + ( 1 - c.idleVol ) * ( 0.4 * rr + 0.6 * ld * ( 0.4 + 0.6 * rr ) ) );
		const air = ( c.air ?? 0.15 ) * ( 0.5 + 0.5 * ld ), rasp = ( c.rasp || 0 ) * ( 0.25 + 0.75 * ld ) * ( 0.2 + 0.8 * rr ), rk = c.raspDrive || 5;
		const intake = ( c.intake || 0 ) * this.thr * ( 0.2 + rr );
		// the turbo: the wheel spins up behind the boost (heavy, it lags) and runs down after a lift
		let wl = 0, wf = 0;
		if ( c.turbo ) {

			const want = this.thr > 0.05 ? this.boost : this.boost * 0.7;
			this.spin += ( want - this.spin ) * ( 1 - Math.exp( - dt / ( want > this.spin ? 0.35 : 0.9 ) ) );
			const s = this.spin;
			this.wgPh += dt * ( 4 + 2 * r() ); if ( this.wgPh > 1 ) this.wgPh -= 1;
			const gate = clamp( ( this.boost - 0.85 ) / 0.15, 0, 1 );
			this.wj = this.wj * 0.92 + ( r() * 2 - 1 ) * 0.002;
			wf = ( c.whF || 1 ) * ( 700 + 3600 * Math.pow( s, 1.3 ) + rpm * 0.05 ) * ( 1 + this.wj + gate * 0.006 * Math.sin( 6.283 * this.wgPh ) );
			wl = ( c.whistle ?? 1 ) * this.on * ( 0.25 * s * s + 0.75 * this.boost * this.boost * ( 0.3 + 0.7 * this.thr ) );
			this.whBp1.set( 'bp', wf, 22, sr ); this.whBp2.set( 'bp', Math.min( wf * 2.02, sr * 0.42 ), 16, sr ); this.airBp.set( 'bp', wf * 0.55, 1.4, sr );

		}
		// the blow-off: a burst of air (stock recirculating valves flutter: the compressor surges against the shut throttle)
		let bl = 0, bf = 0, bfl = 0;
		if ( this.bovT < 0.7 ) {

			const x = this.bovT;
			bl = this.bovK * this.on * ( x < 0.015 ? x / 0.015 : Math.exp( - ( x - 0.015 ) / ( 0.16 + 0.1 * this.bovK ) ) );
			bf = 2600 - 1500 * Math.min( 1, x / 0.4 ); bfl = c.flutter || 0;
			this.bovBp.set( 'bp', bf, 1.3, sr );
			this.bovT += dt;

		}
		const crF = Math.exp( - 1 / ( sr * 0.003 ) ), tkF = Math.exp( - 1 / ( sr * 0.0004 ) );
		const dTh = rpm * 6 / sr, ev = this.ev, pipes = this.pipes, res = this.res, pl = this.pulses, two = pipes.length > 1;
		let wph = this.whPh || 0;
		for ( let s = 0; s < N; s ++ ) {

			const a0 = this.theta; let a1 = a0 + dTh;
			for ( let k = 0; k < ev.length; k ++ ) { const a = ev[ k ].a; if ( ( a0 < a && a1 >= a ) || ( a1 >= 720 && a < a1 - 720 ) ) this.fire( ev[ k ] ); }
			if ( a1 >= 720 ) a1 -= 720;
			this.theta = a1;
			// exhaust pulses: a raised-cosine rise, then the blowdown dying away; partly turbulent noise
			let x0 = 0, x1 = 0, en = 0;
			for ( let i = pl.length - 1; i >= 0; i -- ) {

				const q = pl[ i ];
				if ( q.t < 0 ) { q.t ++; continue; }
				const e = q.t < q.rise ? 0.5 - 0.5 * Math.cos( Math.PI * q.t / q.rise ) : Math.exp( - ( q.t - q.rise ) / q.tau );
				const v = q.amp * e * ( 1 - q.nz + q.nz * ( r() * 2 - 1 ) * 1.8 );
				if ( q.b ) x1 += v; else x0 += v;
				en += e * q.amp;
				if ( ++ q.t > q.rise + q.tau * 7 ) pl.splice( i, 1 );

			}
			this.env += ( en - this.env ) * 0.02;
			let y = two ? pipes[ 0 ].run( x0 ) + pipes[ 1 ].run( x1 ) : pipes[ 0 ].run( x0 + x1 );
			let m = y * c.dry;
			for ( let k = 0; k < res.length; k ++ ) m += res[ k ].f.run( y ) * res[ k ].g;
			y = this.lp2.run( this.lp1.run( m ) ) + this.airLp.run( this.airHp.run( m ) ) * air;
			if ( rasp > 0 ) { const u = this.rHp2.run( this.rHp1.run( y ) ) * rk, w = u > 0 ? u / ( 1 + u ) : u / ( 1 - 0.4 * u ); y += this.rDc.run( this.rLp.run( w ) ) * rasp; }
			const nzs = r() * 2 - 1;
			if ( intake > 0 ) y += this.inLp.run( this.inBp.run( nzs ) ) * this.env * intake;
			if ( this.tick > 0.0005 ) { y += this.tkBp.run( ( r() * 2 - 1 ) * this.tick ); this.tick *= tkF; }
			if ( this.crack > 0.001 ) { y += this.crLp.run( this.crHp.run( ( r() * 2 - 1 ) * this.crack ) ) * ( c.crack ?? 0.8 ); this.crack *= crF; }
			y = this.hp.run( y ) * gain;
			if ( wl > 0.0005 ) {

				// compressor: two narrow bands of air (the blade-pass tone and its octave), shimmering, chopped by the pulses
				wph += wf / sr; if ( wph > 1 ) wph -= 1;
				const chop = 1 - ( c.chop ?? 0.35 ) + ( c.chop ?? 0.35 ) * clamp( this.env, 0, 1.5 );
				const air = this.whBp1.run( nzs ) * 3.2 + 0.35 * this.whBp2.run( nzs ) * 3 + 0.08 * Math.sin( 6.2832 * wph );
				y += ( air * chop + this.airBp.run( nzs ) * 0.25 * this.boost ) * wl * 0.05 * ( c.gain || 1 ) * P.vol;

			}
			if ( bl > 0.0005 ) {

				this.bovPh += ( 16 - 7 * Math.min( 1, this.bovT / 0.5 ) ) / sr; if ( this.bovPh > 1 ) this.bovPh -= 1;
				const fl = 1 - bfl + bfl * ( 0.5 + 0.5 * Math.sin( 6.2832 * this.bovPh ) ) ** 2;
				y += this.bovLp.run( this.bovBp.run( nzs ) ) * bl * fl * 0.35 * ( c.gain || 1 ) * P.vol;

			}
			// a soft ceiling, so a bang never clips
			y = this.outLp.run( y );
			out[ s ] = y / ( 1 + Math.abs( y ) * 0.6 );

		}
		this.whPh = wph;

	}

}

if ( typeof registerProcessor === 'function' ) registerProcessor( 'tr-engine', class extends AudioWorkletProcessor {

	constructor() {

		super();
		this.v = new EngineVoice( sampleRate );
		this.port.onmessage = ( { data: d } ) => { if ( d.cfg ) this.v.config( d.cfg ); if ( d.set ) this.v.set( d.set ); if ( d.ev ) this.v.trigger( d.ev, d.k ); };

	}
	process( _, outputs ) { const o = outputs[ 0 ]; this.v.render( o[ 0 ] ); for ( let i = 1; i < o.length; i ++ ) o[ i ].set( o[ 0 ] ); return true; }

} );
