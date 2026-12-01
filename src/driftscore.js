// Drift scoring, after how real drifting is judged (Drift Masters, Formula D: angle, speed and fluidity, line, style)
// and how the arcade games count it (Forza, CarX: angle x speed, a multiplier that style builds up).
//
//   every second of slide earns  BASE x angle factor x speed factor x multiplier
//     angle  - nothing under 10 deg, 1.0 at 45 deg, ~1.6 at 65 deg; past ~80 deg it is a spin, not a drift
//     speed  - (km/h / 60)^1.4: 60 km/h = 1, 100 = 2, 140 = 3.3. A wide, fast drift beats a slow pirouette
//   the multiplier (x1 .. x6) is not time: it grows only while the drift is good (big angle at speed) and with style:
//     KIIRE SISENEMINE  fast entry: 28+ deg within 0.7 s of the start at 70+ km/h
//     ÜLEMINEK          transition: the car swings from one side to the other without losing the slide
//     SUUR NURK         big angle: 55+ deg held for a second
//     KIIRE DRIFT       high speed: 110+ km/h sideways for a second
//     LÄHEDAL           proximity: the tail close to a parked car, a post, a tree or a wall (points every second too)
//   a sloppy slide (slow, shallow) lets the multiplier fall; a touch halves it; a hit or a spin loses the combo.
// Pure logic, no three.js: modes.js feeds it once a frame.

const BASE = 200;
const D = 180 / Math.PI;
const clamp = ( x, a, b ) => x < a ? a : x > b ? b : x;

export const angleF = deg => deg < 10 ? 0 : Math.pow( ( Math.min( deg, 65 ) - 10 ) / 35, 1.15 ) * clamp( ( 95 - deg ) / 15, 0, 1 );
export const speedF = kmh => Math.pow( clamp( kmh, 0, 200 ) / 60, 1.4 );

export class DriftScore {

	constructor() { this.reset(); this.on = false; }

	reset() {

		Object.assign( this, { on: false, score: 0, t: 0, idle: 0, mult: 1, side: 0, sideDeg: 0, sideT: 0, entryKmh: 0, entryDone: false,
			bigT: 0, bigDone: false, fastT: 0, fastDone: false, spinT: 0, maxDeg: 0, maxKmh: 0, tags: [], tag: '', tagT: 0,
			near: new Set(), wallT: 0, prox: 0, flip: 0, touched: false, peak: 1 } );

	}

	style( name, pts, m ) {

		this.score += pts * this.mult;
		this.mult = Math.min( 6, this.mult + m ); this.peak = Math.max( this.peak, this.mult );
		this.tag = name; this.tagT = 1.6;
		if ( ! this.tags.includes( name ) ) this.tags.push( name );

	}

	// s: { slide (rad, + nose left of travel), kmh, back (moving backwards against the nose), near: { d, id } | null, impact }
	// returns null, or { end: 'bank' | 'lost', score, tags, maxDeg, maxKmh, mult } when a combo ends
	update( dt, s ) {

		const deg = Math.abs( s.slide ) * D, kmh = s.kmh, side = Math.sign( s.slide );
		this.tagT = Math.max( 0, this.tagT - dt );
		const sliding = s.drifting && deg > 13 && kmh > 35 && ! s.back;

		// a spin: the car turns past ~85 deg (or goes backwards) while a combo runs
		if ( this.on && ( s.back || deg > 85 ) ) { this.spinT += dt; if ( this.spinT > 0.35 || s.back && kmh > 15 ) return this.end( 'lost', 'SPIN' ); }
		else this.spinT = 0;
		if ( this.on && s.impact > 0.3 ) return this.end( 'lost', 'KATKES' );

		if ( sliding ) {

			if ( ! this.on ) { this.reset(); this.on = true; this.entryKmh = kmh; this.side = side; }
			this.t += dt; this.idle = 0;
			this.maxDeg = Math.max( this.maxDeg, deg ); this.maxKmh = Math.max( this.maxKmh, kmh );

			// a light touch costs half the multiplier
			if ( s.impact > 0.12 && this.mult > 1 && ! this.touched ) { this.mult = Math.max( 1, this.mult / 2 ); this.tag = 'PUUDUTUS'; this.tagT = 1.2; this.touched = true; }
			if ( s.impact < 0.05 ) this.touched = false;

			const a = angleF( deg ), v = speedF( kmh );
			this.score += BASE * a * v * this.mult * dt;

			// the multiplier: up while the drift is good, down while it is sloppy
			if ( a >= 0.5 && kmh >= 60 ) { this.mult = Math.min( 6, this.mult + 0.15 * dt ); this.peak = Math.max( this.peak, this.mult ); }
			else if ( a < 0.25 || kmh < 45 ) this.mult = Math.max( 1, this.mult - 0.5 * dt );

			// entry: the angle is there quickly at speed
			if ( ! this.entryDone ) {

				if ( this.t > 0.7 ) this.entryDone = true;
				else if ( deg >= 28 && this.entryKmh >= 70 ) { this.entryDone = true; this.style( 'KIIRE SISENEMINE', this.entryKmh * 5, 0.5 ); }

			}

			// transition: from a real angle on one side to a real angle on the other, the combo alive throughout
			if ( side !== this.side ) {

				this.side = side; this.sideT = 0;
				this.flip = this.sideDeg >= 20 ? 1.2 : 0; // the other side must be reached within 1.2 s
				this.sideDeg = 0; this.bigT = 0; this.bigDone = false;

			}

			this.sideT += dt; this.sideDeg = Math.max( this.sideDeg, deg );
			if ( this.flip > 0 ) { this.flip -= dt; if ( deg >= 20 ) { this.flip = 0; this.style( 'ÜLEMINEK', 300 + kmh * 3, 0.5 ); } }

			// big angle held
			this.bigT = deg >= 55 && kmh >= 50 ? this.bigT + dt : 0;
			if ( ! this.bigDone && this.bigT > 1 ) { this.bigDone = true; this.style( 'SUUR NURK', 400, 0.3 ); }

			// fast drift held
			this.fastT = kmh >= 110 && deg >= 25 ? this.fastT + dt : 0;
			if ( ! this.fastDone && this.fastT > 1 ) { this.fastDone = true; this.style( 'KIIRE DRIFT', 500, 0.3 ); }

			// proximity: the tail near something solid
			this.prox = 0;
			const n = s.near;
			if ( n && n.d < 1.5 ) {

				this.prox = 1 - n.d / 1.5;
				this.score += 250 * this.prox * v * this.mult * dt;
				const key = n.id;
				if ( key !== undefined && ! this.near.has( key ) && n.d < 1.0 ) { this.near.add( key ); this.style( 'LÄHEDAL', 250 + kmh * 2, 0.25 ); }

			}

		} else if ( this.on ) {

			this.prox = 0;
			this.idle += dt;
			this.mult = Math.max( 1, this.mult - 0.6 * dt );
			if ( this.idle > 1.1 ) return this.end( 'bank' );

		}

		return null;

	}

	end( how, why = '' ) {

		const r = { end: how, why, score: Math.round( this.score / 10 ) * 10, tags: this.tags.slice(), maxDeg: Math.round( this.maxDeg ), maxKmh: Math.round( this.maxKmh ), mult: this.peak };
		this.reset();
		return r;

	}

}
