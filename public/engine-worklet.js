// Tallinn Racing engine voice, an AudioWorklet (also imported by scripts/audio/engine-render.mjs, which renders WAVs in
// Node, so this file must stay self-contained).
//
// A physical model, not oscillators and not loops: the crank turns through its 720 degree four-stroke cycle and every
// cylinder fires at its own crank angle. Each firing opens an exhaust valve and sends a pressure pulse (a steep rise, then
// the blowdown) down the header of its bank; on a boxer with unequal headers, or a cross-plane V8, the pulses reach the
// collector unevenly, which is where the burble comes from. The banks ring as damped pipes, the silencer and the body add
// resonances, and revs and load open the tone up.
//
// Second pass (9 Dec 2026). Measured against real recordings the first version was all clean harmonic lines up to 6 kHz
// with nothing between them (a buzz); a real exhaust is a dozen strong low harmonics and, above about 1 kHz, mostly
// NOISE that breathes with the firing: gas rushing through the pipes. So now: the tone is kept low, and the flow noise
// (roar, hiss), the intake and the mechanical noise are their own layers. The turbo is air, not a tone: a breathy band
// that climbs with the turbine (which has its own inertia) over a wide rush of intake air. The blow-off has four kinds
// (a vent's "pssh", a trumpet valve's falling whistle, compressor flutter "stu-tu-tu", a soft recirculating sigh). The
// voice finds a lift of the throttle and an upshift by itself and makes the afterfire: loud bangs in the pipe (thump +
// crack), crackle after them, anti-lag runs on rally cars; every bang is reported to the page (flames, a recorded layer).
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
		// what the page sends: rpm, throttle, load, boost (0..1), ignition cut, shift cut, sport exhaust, turbo level
		this.p = { rpm: 850, thr: 0, load: 0, boost: 0, on: 1, cut: 0, shift: 0, redline: 7000, idle: 850, vol: 1, sport: 0, turboVol: 1, fx: 1 };
		this.rpm = 850; this.thr = 0; this.load = 0; this.boost = 0; this.spin = 0; this.on = 0; this.theta = 0;
		this.pulses = []; this.env = 0; this.cutN = 0; this.tick = 0; this.t = 0;
		this.crk = 0; this.crkS = 0; this.popQ = 0; this.bigQ = 0; this.bigK = 1;
		this.hiT = 9; this.hiRpm = 0; this.lifted = true; this.offT = 9; this.afT = 9; this.afDur = 0; this.afBig = 0; this.afNext = 0; this.afK = 0;
		this.wasShift = 0; this.alsT = 9;
		this.limT = 9; this.limPh = 0; this.limCut = false; this.limWas = false; this.limOn = false;
		this.bovT = 9; this.bovK = 0; this.bovPh = 0; this.bovN = 0; this.wj = 0; this.spinV = 0;
		this.onEvent = null; this.evT = 0;

	}

	config( c ) {

		const sr = this.sr, r = rnd( c.seed || 7 ), n = c.order.length;
		this.c = c; this.ncyl = n;
		// firing events: crank angle (even spacing unless `fire` gives the angles), cylinder, bank, and when the pulse reaches
		// the collector (`delay`, ms: unequal headers; `spread`: every runner is a little different anyway) with a fixed
		// strength per cylinder (`bias`). No two cylinders breathe alike: measured on recordings, the bands between the firing
		// harmonics sit only 15 to 20 dB under them (the half orders); with identical cylinders they were 30 dB down, a buzz
		this.ev = c.order.map( ( cyl, k ) => ( {

			a: ( ( ( c.fire ? c.fire[ k ] : k * 720 / n ) % 720 ) + 720 ) % 720, cyl,
			bank: c.banks ? c.banks[ cyl - 1 ] : 0,
			delay: ( ( c.delay ? c.delay[ cyl - 1 ] : 0 ) + r() * ( c.spread ?? 0.2 ) ) * sr / 1000,
			gain: ( c.cylGain ? c.cylGain[ cyl - 1 ] : 1 ) * ( 1 + ( r() * 2 - 1 ) * ( c.bias ?? 0.18 ) )

		} ) ).sort( ( a, b ) => a.a - b.a );
		this.pipes = c.pipes.map( p => new Pipe( sr, p.len, p.fb, p.damp ?? 0.5 ) );
		this.res = c.res.map( ( [ f, q, g ] ) => ( { f: new BQ( 'bp', f, q, sr ), g } ) );
		const B = ( t, f, q ) => new BQ( t, f, q, sr );
		this.lp1 = B( 'lp', 2000, 0.6 ); this.lp2 = B( 'lp', 3000, 0.55 ); this.hp = B( 'hp', c.hp || 30, 0.7 );
		// flow noise: a roar in the mids and a hiss above it
		this.roBp = B( 'bp', c.roarF || 750, 0.55 ); this.roLp = B( 'lp', 2400, 0.6 );
		this.hiHp = B( 'hp', c.hissF || 1500, 0.6 ); this.hiLp = B( 'lp', 6000, 0.6 );
		// intake: air drawn past the valves (noise) and the intake tract's own note (the firing pulses through a resonance)
		this.inBp = B( 'bp', c.intakeF || 500, c.intakeQ || 1.3 ); this.inLp = B( 'lp', ( c.intakeF || 500 ) * 2.2, 0.6 );
		this.inRes = B( 'bp', ( c.intakeF || 500 ) * 0.8, 2.2 );
		this.tkBp = B( 'bp', c.tickF || 3200, 1.2 ); this.mechBp = B( 'bp', c.mechF || 2600, 0.5 );
		this.rHp1 = B( 'hp', c.raspF || 1000, 0.7 ); this.rHp2 = B( 'hp', c.raspF || 1000, 0.7 );
		this.rLp = B( 'lp', c.raspTop || 6500, 0.6 ); this.rDc = B( 'hp', 300, 0.7 );
		// turbo: the whistle (a narrow band of air), the rush under it
		this.whBp = B( 'bp', 3000, 8 ); this.whBp2 = B( 'bp', 3000, 4 ); this.wooBp = B( 'bp', 1200, 0.8 ); this.wooHp = B( 'hp', 400, 0.7 );
		// blow-off
		this.bvBp = B( 'bp', 3000, 0.9 ); this.bvHp = B( 'hp', 5500, 0.7 ); this.bvPre = B( 'hp', 900, 0.7 ); this.bvCh = B( 'bp', 4000, 9 ); this.bvCh2 = B( 'bp', 4000, 4 ); this.bvLp = B( 'lp', 9000, 0.7 );
		// bangs: the thump in the pipe and the crack at its end
		this.bgLo = B( 'bp', c.bangF || 150, 0.9 ); this.bgMid = B( 'bp', ( c.bangF || 150 ) * 4.2, 1.3 ); this.bgLp = B( 'lp', 2200, 0.6 );
		this.crHp = B( 'hp', 220, 0.7 ); this.crLp = B( 'lp', 7500, 0.6 ); this.crBp = B( 'bp', 1700, 0.8 );
		this.outLp = B( 'lp', 13000, 0.6 );
		this.pulses.length = 0;

	}

	set( o ) { Object.assign( this.p, o ); }

	// from the page: a blow-off or a bang asked for by hand (tests, the menu)
	trigger( kind, k = 1 ) {

		const c = this.c; if ( ! c ) return;
		if ( kind === 'bov' && c.turbo ) this.blow( k );
		else if ( kind === 'pop' ) this.popQ = Math.min( 4, this.popQ + 1 );
		else if ( kind === 'bang' ) { this.bigQ = Math.min( 2, this.bigQ + 1 ); this.bigK = clamp( k, 0.2, 1 ); }

	}

	blow( k ) { this.bovT = 0; this.bovK = clamp( k, 0, 1 ); this.bovPh = 0; this.bovN = 0; this.tell( 'bov', this.bovK ); }

	tell( kind, k ) { if ( this.onEvent ) this.onEvent( kind, k ); }

	// how much this exhaust pops (0..~1.2): the car, the sport exhaust, how high the engine was revving
	popsNow( rpm ) { const c = this.c; return ( c.pops || 0 ) * ( this.p.sport ? 1.9 : 1 ) * clamp( ( rpm - 2600 ) / 2600, 0, 1 ); }

	// the throttle came off: the blow-off, and unburnt fuel lighting in the hot pipe
	lift() {

		const c = this.c, r = this.r;
		if ( c.turbo && this.spin > 0.4 ) this.blow( this.spin );
		const k = this.popsNow( this.hiRpm );
		this.afK = k; this.afT = 0;
		this.afDur = k > 0.01 ? ( 0.35 + 0.9 * r() ) * ( 0.6 + 0.7 * Math.min( 1, k ) ) : 0;
		this.afBig = r() < clamp( k * 2.4, 0, 0.97 ) ? 1 + ( r() < k * 0.9 ? 1 : 0 ) + ( r() < k * 0.35 ? 1 : 0 ) : 0;
		this.afNext = 0.05 + 0.13 * r();

	}

	// a bang in the pipe: k 0..1 (a crackle .. a shot)
	bang( e, k ) {

		const c = this.c, r = this.r, sr = this.sr, lv = c.bang ?? 1;
		// `fx` 0 (the game since 9 Dec 2026): the voice only says when and how hard; the page plays a recording of a real
		// bang. Martin heard the made ones as an oscillator at once.
		if ( ! this.p.fx ) { if ( k > 0.25 || this.evT > 0.05 ) { this.evT = 0; this.tell( 'pop', k ); } return; }
		// the thump: a burst of pressure in the pipe; the crack: the flame front at the tailpipe, a burst of noise that
		// dies in two stages (the shot, then its tail), as on recordings of real afterfire
		const amp = ( 0.9 + 1.9 * k ) * ( 0.8 + 0.4 * r() ) * lv;
		if ( this.pulses.length < 40 ) this.pulses.push( { b: e ? e.bank : 0, amp, nz: 0.7, tau: sr * ( 0.003 + 0.006 * k ), rise: sr * 0.0005, t: 0, k: 1 } );
		this.crk = Math.max( this.crk, ( 0.5 + 1.5 * k ) * lv ); this.crkS = Math.max( this.crkS, ( 0.12 + 0.6 * k * k ) * lv );
		this.crBp.set( 'bp', 1200 + 1400 * r(), 0.8, sr );
		if ( k > 0.25 ) this.tell( 'pop', k );

	}

	// one firing reaches the cylinder's exhaust valve
	fire( e ) {

		const c = this.c, r = this.r, rpm = this.rpm, ld = this.load, idle = this.p.idle, sr = this.sr;
		const overrun = this.thr < 0.06 && rpm > idle + 500;
		const dtF = 120 / ( rpm * this.ncyl ); // seconds between firings
		let amp = ( c.base + ( 1 - c.base ) * ld ) * e.gain * ( 1 + ( r() * 2 - 1 ) * ( c.rough + ( c.roughIdle || 0 ) * clamp( 1 - ( rpm - idle ) / 1200, 0, 1 ) ) );
		let nz = c.noise * ( 0.7 + 0.6 * ld ), deg = c.pulseDeg * ( 0.85 + 0.3 * ld );
		if ( this.limCut || this.p.shift ) {

			// ignition cut (the limiter's off beat, or the box cutting for a shift): the cylinder pumps air, the fuel lights
			// in the pipe
			this.cutN ++; amp *= this.limCut ? c.limCutAmp ?? 0.12 : c.cutAmp ?? 0.3; nz = Math.min( 0.9, nz + 0.2 );
			if ( this.limCut && r() < ( c.pops || 0 ) * ( this.p.sport ? 1.6 : 1 ) * 4 * dtF ) this.bang( e, 0.2 + 0.4 * r() );

		} else if ( this.cutN ) {

			// the power comes back: the first firings after a cut bark, hardest after the limiter's cut (the "tõng")
			amp *= 1 + ( this.limOn ? c.limBark ?? 1.0 : c.bark ?? 0.6 ) * Math.min( 1, this.cutN / 3 ); this.cutN = Math.max( 0, this.cutN - 2 );

		}
		if ( overrun ) {

			amp *= c.overrun ?? 0.45; nz = Math.min( 0.9, nz + 0.15 );
			if ( this.afT < this.afDur ) {

				const left = 1 - this.afT / this.afDur;
				if ( this.afBig > 0 && this.afT >= this.afNext ) { this.afBig --; this.afNext = this.afT + 0.07 + 0.22 * r(); this.bang( e, ( 0.45 + 0.55 * Math.min( 1, this.afK * 1.3 ) ) * ( 0.75 + 0.25 * r() ) ); }
				else if ( r() < this.afK * 26 * left * dtF ) this.bang( e, 0.05 + 0.3 * r() * r() );

			}
			// anti-lag (rally cars): for a few seconds after a lift the charge burns in the manifold, bangs in runs
			if ( c.als && this.offT < 3 && rpm > 2800 ) { if ( r() < c.als * 13 * ( this.offT < 2 ? 1 : 3 - this.offT ) * dtF ) this.bang( e, 0.3 + 0.6 * r() ); }

		}
		if ( this.bigQ > 0 ) { this.bigQ --; this.bang( e, this.bigK * ( 0.8 + 0.2 * r() ) ); } else if ( this.popQ > 0 && r() < 0.5 ) { this.popQ --; this.bang( e, 0.2 + 0.3 * r() ); }
		const tau = clamp( deg / ( rpm * 6 ) * sr, sr * 0.0003, sr * ( c.pulseMax || 0.005 ) );
		const rise = tau * ( c.rise ?? 0.3 ) * ( 1 - 0.3 * ld );
		const late = e.delay + ( r() * 2 - 1 ) * ( c.jitter ?? 0.6 ) / ( rpm * 6 ) * sr;
		if ( this.pulses.length < 40 ) this.pulses.push( { b: e.bank, amp, nz, tau, rise, t: - Math.max( 0, late ), k: 0 } );
		if ( c.tick ) this.tick = c.tick * clamp( 1 - ( rpm - idle ) / 2500, 0.15, 1 );

	}

	render( out ) {

		const c = this.c; if ( ! c ) { out.fill( 0 ); return; }
		const sr = this.sr, P = this.p, r = this.r, N = out.length, dt = N / sr;
		const kf = 1 - Math.exp( - dt / 0.02 ), ks = 1 - Math.exp( - dt / 0.06 );
		// idle lope: an idle never holds exactly still
		const lope = P.rpm < P.idle + 200 ? ( Math.sin( this.t * 2.1 ) + 0.6 * Math.sin( this.t * 0.73 ) ) * ( c.lope ?? 12 ) : 0;
		// the rev limiter (Martin, 9 Dec 2026: flat out on the limiter the engine went quiet; a real one hammers the last
		// revs, tõng-tõng-tõng). The physics holds the revs at the limit; the voice bounces them itself: the spark is cut,
		// the revs fall `limDrop`, it fires again with a bark and they climb back, `limHz` times a second. The page's `cut`
		// flickers as the physics' revs hover at the limit, so it counts as on for 0.12 s after it was last seen.
		if ( P.cut ) this.limT = 0; else this.limT += dt;
		this.limOn = this.limT < 0.12 && P.thr > 0.3 && this.on > 0.5;
		let limOff = 0;
		if ( this.limOn ) {

			const duty = c.limDuty ?? 0.5, drop = c.limDrop ?? Math.max( 250, P.redline * 0.05 );
			this.limPh = ( this.limPh + dt * ( c.limHz ?? 11 ) ) % 1;
			this.limCut = this.limPh < duty;
			limOff = - drop * ( this.limCut ? this.limPh / duty : 1 - ( this.limPh - duty ) / ( 1 - duty ) );

		} else { this.limPh = 0; this.limCut = false; }
		this.rpm += ( P.rpm + lope + limOff - this.rpm ) * ( 1 - Math.exp( - dt / 0.012 ) );
		this.thr += ( P.thr - this.thr ) * kf;
		// on the limiter the clutch carries next to nothing (the physics' load falls), but the engine is working flat out
		this.load += ( Math.max( P.load, P.thr * ( this.limOn ? 1 : 0.6 ) ) - this.load ) * ks;
		this.boost += ( P.boost - this.boost ) * ks;
		this.on += ( ( P.on ? 1 : 0 ) - this.on ) * ( 1 - Math.exp( - dt / 0.05 ) );
		this.t += dt; this.afT += dt; this.evT += dt;
		const rpm = this.rpm, ld = this.load, rr = clamp( rpm / P.redline, 0, 1.1 ), sport = P.sport ? 1 : 0;
		// a lift: the foot was down a moment ago and is off now (a pad's trigger takes several frames to come up)
		if ( P.thr > 0.5 ) { this.hiT = 0; this.hiRpm = rpm; this.lifted = false; } else this.hiT += dt;
		if ( ! this.lifted && P.thr < 0.12 ) { this.lifted = true; if ( this.hiT < 0.5 && this.on > 0.5 ) this.lift(); }
		if ( P.thr > 0.3 ) this.offT = 0; else if ( P.thr < 0.06 ) this.offT += dt;
		// an upshift with the foot down: the cut leaves fuel in the pipe, it goes off as the power comes back
		if ( this.wasShift && ! P.shift && P.thr > 0.6 && this.on > 0.5 ) { const k = this.popsNow( rpm + 1200 ) * ( c.als ? 2.5 : 1 ); if ( r() < clamp( k * 1.5, 0, 0.95 ) ) { this.bigQ = 1; this.bigK = clamp( 0.3 + k * 0.9, 0, 1 ); } }
		this.wasShift = P.shift;

		const bright = ( c.lp0 + c.lpRpm * rpm / 1000 + c.lpLoad * ld - ( c.turbo ? ( c.muffle || 0 ) * ( 1 - 0.5 * this.boost ) : 0 ) ) * ( 1 + 0.22 * sport );
		this.lp1.set( 'lp', bright, 0.6, sr ); this.lp2.set( 'lp', bright * 1.7, 0.55, sr );
		const lvl = c.idleVol + ( 1 - c.idleVol ) * ( 0.4 * rr + 0.6 * ld * ( 0.4 + 0.6 * rr ) );
		const master = c.gain * P.vol * this.on * ( 1 + 0.1 * sport ), gain = master * lvl;
		const rasp = ( c.rasp || 0 ) * ( 1 + 0.5 * sport ) * ( 0.25 + 0.75 * ld ) * ( 0.2 + 0.8 * rr ), rk = c.raspDrive || 5;
		// flow noise grows with the gas going through: load and revs; a turbo in the pipe takes some of the hiss away
		const flow = ( 0.3 + 0.7 * ld ) * ( 0.35 + 0.65 * rr );
		const roar = ( c.roar ?? 0.5 ) * flow, hiss = ( c.hiss ?? 0.3 ) * flow * ( 1 + 0.3 * sport ) * ( 0.5 + 0.5 * rr );
		this.hiLp.set( 'lp', ( c.hissTop || 5200 ) * ( 0.6 + 0.4 * ld + 0.25 * rr ), 0.6, sr );
		this.roLp.set( 'lp', 1500 + 1800 * ld + 900 * rr, 0.6, sr );
		const floor = ( c.floor ?? 0.035 ) * ( 0.4 + 0.6 * ld );
		const intake = ( c.intake || 0 ) * this.thr * ( 0.2 + rr ), inTone = ( c.intakeTone ?? 0 ) * this.thr * ( 0.3 + 0.7 * rr );
		const mech = ( c.mech ?? 0.02 ) * ( 0.2 + Math.pow( rr, 1.6 ) );

		// the turbo: the wheel is heavy, it spins up behind the exhaust that drives it and runs down slowly after a lift
		let wl = 0, woo = 0;
		if ( c.turbo ) {

			const want = this.thr > 0.05 ? this.boost : this.boost * 0.6, up = want > this.spin, s0 = this.spin;
			this.spin += ( want - this.spin ) * ( 1 - Math.exp( - dt / ( up ? ( c.spool ?? 0.3 ) : 0.75 ) ) );
			const s = this.spin; this.spinV += ( Math.max( 0, ( s - s0 ) / dt ) - this.spinV ) * 0.2;
			this.wj = this.wj * 0.94 + ( r() * 2 - 1 ) * 0.0015;
			const wf = ( c.whF || 1 ) * ( 1000 + 3800 * Math.pow( s, 1.2 ) ) * ( 1 + this.wj ), tv = P.turboVol ?? 1;
			this.whBp.set( 'bp', wf, 8, sr ); this.whBp2.set( 'bp', wf, 4, sr );
			this.wooBp.set( 'bp', ( c.whF || 1 ) * ( 500 + 2100 * s ), 0.8, sr );
			// loudest while the wheel is gaining speed (the spool); at steady boost the whistle settles well under the engine
			// (a steady narrow band up there is exactly the "harsh whistle" nobody wants) and the rush of air carries on
			wl = tv * ( c.whistle ?? 1 ) * this.on * s * ( 0.1 * s + 0.26 * s * this.thr + clamp( this.spinV * 0.75, 0, 1.1 ) );
			woo = tv * ( c.whoosh ?? 1 ) * this.on * Math.pow( s, 1.5 ) * ( 0.15 + 0.6 * this.thr + clamp( this.spinV * 0.4, 0, 0.7 ) );

		}

		if ( ! P.fx ) { wl = 0; woo = 0; this.bovT = 9; }
		// the blow-off, by kind: 'vta' vents to the air (pssh), 'chirp' a trumpet valve (pssh + a falling whistle),
		// 'flutter' no valve to speak of: the compressor stalls against the shut throttle (stu-tu-tu), 'soft' recirculates
		let bl = 0, bch = 0, bflut = 0; const bk = this.bovK, kind = c.bovType || 'vta';
		if ( this.bovT < 1.3 ) {

			const x = this.bovT, lv = ( c.bov ?? 1 ) * this.on * ( P.turboVol ?? 1 );
			if ( kind === 'flutter' ) {

				// each stall is a burst; they come slower and weaker as the pressure goes
				const dur = 0.45 + 0.55 * bk, rate = ( c.flutF || 24 ) * ( 1 - 0.6 * Math.min( 1, x / dur ) );
				this.bovPh += rate * dt; if ( this.bovPh >= 1 ) { this.bovPh -= 1; this.bovN ++; }
				bflut = 1; bl = lv * bk * 1.25 * Math.exp( - x / ( 0.28 + 0.25 * bk ) ) * ( x < dur * 1.5 ? 1 : 0 );
				this.bvBp.set( 'bp', ( 2300 - 900 * Math.min( 1, x / dur ) ) * ( c.whF || 1 ), 1.1, sr );

			} else {

				const hold = 0.04 + 0.1 * bk, tau = ( kind === 'soft' ? 0.09 : 0.13 ) + 0.1 * bk;
				bl = lv * bk * ( kind === 'soft' ? 0.5 : 1 ) * ( x < 0.008 ? x / 0.008 : x < hold ? 1 : Math.exp( - ( x - hold ) / tau ) );
				this.bvBp.set( 'bp', ( kind === 'soft' ? 2000 : 3600 ) - 1500 * Math.min( 1, x / 0.35 ), 0.9, sr );
				if ( kind === 'chirp' ) {

					const len = 0.38 + 0.3 * bk, u = Math.min( 1, x / len ), f = ( c.whF || 1 ) * 5600 * Math.pow( 0.32, u );
					this.bvCh.set( 'bp', f, 9, sr ); this.bvCh2.set( 'bp', f, 4, sr );
					bch = lv * bk * ( x < 0.02 ? x / 0.02 : Math.pow( 1 - u, 0.8 ) ) * ( x < len ? 1 : 0 );

				}

			}
			this.bovT += dt;

		}

		const crF = Math.exp( - 1 / ( sr * 0.011 ) ), crS = Math.exp( - 1 / ( sr * 0.085 ) ), tkF = Math.exp( - 1 / ( sr * 0.0004 ) );
		const dTh = rpm * 6 / sr, ev = this.ev, pipes = this.pipes, res = this.res, pl = this.pulses, two = pipes.length > 1, chop = c.chop ?? 0.3;
		const soft = kind === 'soft';
		for ( let s = 0; s < N; s ++ ) {

			const a0 = this.theta; let a1 = a0 + dTh;
			for ( let k = 0; k < ev.length; k ++ ) { const a = ev[ k ].a; if ( ( a0 < a && a1 >= a ) || ( a1 >= 720 && a < a1 - 720 ) ) this.fire( ev[ k ] ); }
			if ( a1 >= 720 ) a1 -= 720;
			this.theta = a1;
			const n1 = r() * 2 - 1, n2 = r() * 2 - 1, n3 = r() * 2 - 1;
			// exhaust pulses: a raised-cosine rise, then the blowdown dying away; partly turbulent noise
			let x0 = 0, x1 = 0, en = 0, bx = 0;
			for ( let i = pl.length - 1; i >= 0; i -- ) {

				const q = pl[ i ];
				if ( q.t < 0 ) { q.t ++; continue; }
				const e = q.t < q.rise ? 0.5 - 0.5 * Math.cos( Math.PI * q.t / q.rise ) : Math.exp( - ( q.t - q.rise ) / q.tau );
				const v = q.amp * e * ( 1 - q.nz + q.nz * ( r() * 2 - 1 ) * 1.8 );
				if ( q.k ) bx += v; else { if ( q.b ) x1 += v; else x0 += v; en += e * q.amp; }
				if ( ++ q.t > q.rise + q.tau * 7 ) pl.splice( i, 1 );

			}
			this.env += ( en - this.env ) * 0.02;
			const ev1 = this.env > 1.6 ? 1.6 : this.env;
			// the tone: pulses (and a floor of rumble) down the pipes, through the silencer, kept low
			const fl = n1 * floor;
			let y = two ? pipes[ 0 ].run( x0 + bx * 0.5 + fl ) + pipes[ 1 ].run( x1 + bx * 0.5 + fl ) : pipes[ 0 ].run( x0 + x1 + bx + fl );
			let m = y * c.dry;
			for ( let k = 0; k < res.length; k ++ ) m += res[ k ].f.run( y ) * res[ k ].g;
			y = this.lp2.run( this.lp1.run( m ) );
			if ( rasp > 0 ) { const u = this.rHp2.run( this.rHp1.run( y ) ) * rk, w = u > 0 ? u / ( 1 + u ) : u / ( 1 - 0.4 * u ); y += this.rDc.run( this.rLp.run( w ) ) * rasp; }
			// the gas itself: noise that breathes with the firing
			const br = n2 * ( 0.25 + ev1 );
			y += this.roLp.run( this.roBp.run( br ) ) * roar + this.hiLp.run( this.hiHp.run( br ) ) * hiss;
			if ( intake > 0 ) y += this.inLp.run( this.inBp.run( n3 ) ) * this.env * intake;
			if ( inTone > 0 ) y += this.inRes.run( x0 + x1 ) * inTone;
			if ( mech > 0.0002 ) y += this.mechBp.run( n3 ) * mech * ( 0.7 + 0.3 * ev1 );
			if ( this.tick > 0.0005 ) { y += this.tkBp.run( n1 * this.tick ); this.tick *= tkF; }
			y = this.hp.run( y ) * gain;
			// bangs are not the engine's level: they are loudest with the throttle shut
			if ( bx !== 0 || this.crk > 0.0005 || this.crkS > 0.0005 ) {

				const th = this.bgLo.run( bx ) * 1.1 + this.bgMid.run( bx ) * 0.7 + this.bgLp.run( bx ) * 0.35;
				const cn = this.crHp.run( n1 ) * ( this.crk + this.crkS );
				y += ( th * 0.45 + ( this.crLp.run( cn ) * 0.55 + this.crBp.run( cn ) * 0.9 ) * ( c.crack ?? 0.8 ) ) * master * 0.6;
				this.crk *= crF; this.crkS *= crS;

			}
			if ( wl > 0.0005 || woo > 0.0005 ) {

				// compressor: a narrow band of air (the blade-pass whistle) over the rush of intake air, chopped a little by the
				// exhaust pulses that drive the turbine
				const ch = 1 - chop + chop * ev1;
				y += ( this.whBp2.run( this.whBp.run( n3 ) ) * wl * 2.6 + this.wooHp.run( this.wooBp.run( n2 ) ) * woo * 0.5 ) * ch * 0.27 * master;

			}
			if ( bl > 0.0005 || bch > 0.0005 ) {

				const src = this.bvPre.run( n1 );
				let b;
				if ( bflut ) { const g = Math.exp( - this.bovPh * 5.5 ) * ( this.bovPh < 0.04 ? this.bovPh / 0.04 : 1 ); b = ( this.bvBp.run( src ) * 1.5 + this.bvHp.run( src ) * 0.35 ) * g * bl; }
				else b = ( this.bvBp.run( src ) * 1.3 + this.bvHp.run( src ) * ( soft ? 0.12 : 0.55 ) ) * bl + this.bvCh2.run( this.bvCh.run( n2 ) ) * bch * 5;
				y += this.bvLp.run( b ) * 0.5 * master;

			}
			// a soft ceiling, so a bang never clips
			y = this.outLp.run( y );
			out[ s ] = y / ( 1 + Math.abs( y ) * 0.6 );

		}

	}

}

if ( typeof registerProcessor === 'function' ) registerProcessor( 'tr-engine', class extends AudioWorkletProcessor {

	constructor() {

		super();
		this.v = new EngineVoice( sampleRate );
		this.v.onEvent = ( kind, k ) => this.port.postMessage( { ev: kind, k } );
		this.port.onmessage = ( { data: d } ) => { if ( d.cfg ) this.v.config( d.cfg ); if ( d.set ) this.v.set( d.set ); if ( d.ev ) this.v.trigger( d.ev, d.k ); };

	}
	process( _, outputs ) { const o = outputs[ 0 ]; this.v.render( o[ 0 ] ); for ( let i = 1; i < o.length; i ++ ) o[ i ].set( o[ 0 ] ); return true; }

} );
