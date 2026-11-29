import * as THREE from 'three';

// Rigid-body car with raycast suspension, slip-based tyres, engine, gearbox and AWD.
// Local frame: +Z forward, +Y up, +X left. Origin = centre of mass.
const V3 = THREE.Vector3;
const G = 9.81;

function engineTorque( TORQUE, rpm ) {

	if ( rpm <= TORQUE[ 0 ][ 0 ] ) return TORQUE[ 0 ][ 1 ];
	for ( let i = 1; i < TORQUE.length; i ++ ) {

		if ( rpm <= TORQUE[ i ][ 0 ] ) {

			const [ r0, t0 ] = TORQUE[ i - 1 ], [ r1, t1 ] = TORQUE[ i ];
			return t0 + ( t1 - t0 ) * ( rpm - r0 ) / ( r1 - r0 );

		}

	}

	return TORQUE[ TORQUE.length - 1 ][ 1 ];

}

export const GEARS = { '-1': - 3.3, 0: 0, 1: 3.45, 2: 2.06, 3: 1.45, 4: 1.09, 5: 0.85, 6: 0.7 };
const FINAL = 4.11;
const KP = 0.1, AP = 0.14, TC = 1.4, TB = 2.07; // tyre: peak slip ratio, peak slip angle, shape
export const IDLE = 850, REDLINE = 7200, LIMIT = 7500;

// three real cars (factory data; curve = full-load torque in Nm against rpm, turbo curves at full boost):
//   rally   - Subaru Impreza 22B STi (1998): EJ22G 2.2 flat-4 turbo, 280 PS @ 6000, 363 Nm @ 3200, 1270 kg, AWD (DCCD centre diff, ~36:64 front:rear),
//             5MT, wheelbase 2520 mm, track 1480/1500 mm, 0-100 km/h ~4.7 s
//   touring - Volvo 850 T-5R estate (1995): B5234T5 2.3 five-cylinder turbo, 240 PS @ 5600, 330 Nm @ 2100 (overboost),
//             1451 kg, FWD, 5MT, wheelbase 2664 mm, track 1470/1460 mm, 0-100 km/h 6.9 s
//   coupe   - BMW M3 E30 (1986): S14 2.3 four, 195 PS @ 6750, 230 Nm @ 4750, 1200 kg, RWD with limited-slip, Getrag 265
//             dog-leg 5MT, wheelbase 2565 mm, track 1412/1424 mm, 0-100 km/h 6.7 s, 7250 rpm redline
//   sierra  - Ford Sierra RS500 Cosworth (1987): YB 2.0 four turbo, 224 PS @ 6000, 278 Nm @ 4500, 1220 kg, RWD with
//             viscous limited-slip, Borg-Warner T5 5MT, wheelbase 2609 mm, track 1450/1470 mm, 0-100 km/h 6.2 s
//   porsche - Porsche 911 Turbo (930, 1975): 3.0 flat-six turbo, 260 PS @ 5500, 343 Nm @ 4000, 1140 kg, rear engine,
//             RWD, 4-speed 930/30, wheelbase 2272 mm, track 1432/1501 mm, 0-100 km/h 5.5 s
// axle = distance of the front / rear axle from the centre of mass (front-heavy cars sit closer to the front axle)
export const CAR_SPECS = [
	{ id: 'rally', name: 'Subaru Impreza 22B', drive: 'awd', split: 0.36, mass: 1270, axle: [ 1.06, - 1.46 ], track: 0.753, r: 0.3, turbo: true, redline: 7900, limit: 8100, final: 4.444, gears: [ 3.083, 2.062, 1.545, 1.151, 0.825 ],
		curve: [ [ 800, 140 ], [ 2000, 230 ], [ 2800, 330 ], [ 3200, 363 ], [ 4500, 360 ], [ 6000, 328 ], [ 7000, 285 ], [ 8100, 215 ] ], hp: 280, grip: 1.04, lsd: 0.5, cda: 0.4, arc: { aGrip: 17, aDrift: 11.5, b0: 20, b1: 14, power: 1.2, powerDrift: 0 } },
	{ id: 'touring', name: 'Volvo 850 T-5R', drive: 'fwd', split: 1, mass: 1451, axle: [ 1.02, - 1.64 ], track: 0.735, r: 0.299, turbo: true, redline: 6500, limit: 6700, final: 4.0, gears: [ 3.07, 1.77, 1.19, 0.87, 0.7 ],
		curve: [ [ 800, 160 ], [ 1500, 250 ], [ 2100, 330 ], [ 4000, 330 ], [ 5000, 320 ], [ 5600, 307 ], [ 6200, 275 ], [ 6700, 235 ] ], hp: 240, grip: 0.98, lsd: 0, cda: 0.43, arc: { aGrip: 16.2, aDrift: 10.5, b0: 19, b1: 13, power: 1.32, powerDrift: 0 } },
	{ id: 'coupe', name: 'BMW M3 E30', drive: 'rwd', split: 0, mass: 1200, axle: [ 1.26, - 1.31 ], track: 0.718, r: 0.303, turbo: false, redline: 7250, limit: 7400, final: 3.25, gears: [ 3.72, 2.4, 1.77, 1.26, 1.0 ],
		curve: [ [ 800, 130 ], [ 2500, 185 ], [ 3500, 205 ], [ 4750, 230 ], [ 6000, 218 ], [ 6750, 202 ], [ 7400, 175 ] ], hp: 195, grip: 1.0, lsd: 0.25, cda: 0.38, arc: { aGrip: 16.6, aDrift: 10.5, b0: 25, b1: 20, power: 1.42, powerDrift: 1 } },
	{ id: 'sierra', name: 'Ford Sierra RS500', drive: 'rwd', split: 0, mass: 1220, axle: [ 1.17, - 1.44 ], track: 0.73, r: 0.302, turbo: true, redline: 6500, limit: 6800, final: 3.64, gears: [ 2.95, 1.94, 1.34, 1.0, 0.8 ],
		curve: [ [ 800, 120 ], [ 2000, 170 ], [ 3000, 240 ], [ 4500, 278 ], [ 5500, 270 ], [ 6000, 262 ], [ 6800, 220 ] ], hp: 224, grip: 0.99, lsd: 0.4, cda: 0.4, arc: { aGrip: 16.4, aDrift: 10.5, b0: 24, b1: 19, power: 1.4, powerDrift: 1 } },
	{ id: 'porsche', name: 'Porsche 911 Turbo', drive: 'rwd', split: 0, mass: 1140, axle: [ 1.41, - 0.86 ], track: 0.72, r: 0.317, turbo: true, redline: 6800, limit: 7000, final: 4.222, gears: [ 2.25, 1.304, 0.893, 0.656 ],
		curve: [ [ 800, 130 ], [ 2500, 200 ], [ 3200, 290 ], [ 4000, 343 ], [ 5000, 335 ], [ 5500, 332 ], [ 6200, 300 ], [ 7000, 255 ] ], hp: 260, grip: 1.03, lsd: 0.3, cda: 0.39, arc: { aGrip: 17, aDrift: 10.5, b0: 25, b1: 20, power: 1.48, powerDrift: 1 } },
];
// Arcade handling (Need for Speed Underground 2 in spirit): the suspension, engine and wheels are simulated,
// but the car is steered by a yaw-rate controller and held on its line by a centripetal force, in two states:
//   grip  - the stick sets the yaw rate, the car goes where the nose points (up to aGrip m/s2 of cornering)
//   drift - started with the handbrake, brake + steer, or power in the rear-drive car; the stick then sets the
//           slide angle, the counter-steer is automatic, speed is kept, and letting the stick go straightens the car
const TYRE = { kp: 0.12, c: 1.25, b: 3.08, mu: 1.28, spin: 1.6, lsd: 0.5, lsdF: 0.35 };
const ARC = { wheelbaseK: 4.2, yawK: 12, gripK: 9, betaK: 5, maxYaw: 2.3, roll: 0.16, exit: 0.09, rollK: 30, rollD: 7 };
const GRIP = [ 0.58, 1.0, 0.92, 0.64, 0.85 ]; // off-road, asphalt, paving, gravel, cobbles

export class Vehicle {

	constructor( world ) {

		this.world = world;
		this.mass = 1380;
		const w = 1.74, h = 1.25, l = 4.4, k = 1.1;
		this.inertia = new V3();
		this.pos = new V3();
		this.quat = new THREE.Quaternion();
		this.vel = new V3();
		this.angVel = new V3();
		this.radius = 0.32;
		this.rest = 0.3;
		this.spring = 33000;
		this.wheels = [ [ 0.76, 1.28 ], [ - 0.76, 1.28 ], [ 0.77, - 1.27 ], [ - 0.77, - 1.27 ] ].map( ( [ x, z ], i ) => ( {
			local: new V3( x, - 0.05, z ), front: i < 2, left: x > 0,
			comp: 0, omega: 0, kappa: 0, steer: 0, contact: false, Fz: 0, slide: 0, spin: 0, len: this.rest,
		} ) );
		this.steer = 0;
		this.rpm = IDLE;
		this.gear = 1;
		this.auto = true;
		this.shiftT = 0;
		this.throttle = 0;
		this.spheres = [ [ 0.6, 0, 1.6 ], [ - 0.6, 0, 1.6 ], [ 0.6, 0, - 1.65 ], [ - 0.6, 0, - 1.65 ], [ 0.62, 0.05, 0 ], [ - 0.62, 0.05, 0 ], [ 0, 0.55, - 0.25 ] ].map( a => new V3( ...a ) );
		this.impact = 0;
		this.drift = 0; this.driftDir = 0; this.driftT = 0; this.slide = 0; this.feel = 0.5; this.acc = 0; this.vpos = new V3(); this.sub = 0; this.powerT = 0;
		this.setSpec( CAR_SPECS[ 0 ] );
		this.boost = 0;
		this.events = [];
		this.popT = 0;
		this._t = { up: new V3(), fwd: new V3(), left: new V3(), F: new V3(), T: new V3(), a: new V3(), b: new V3(), c: new V3(), q: new THREE.Quaternion() };

	}

	setSpec( spec ) {

		this.spec = spec;
		this.mass = spec.mass;
		this.radius = spec.r || 0.32;
		this.redline = spec.redline;
		this.limit = spec.limit;
		const w = 1.78, h = 1.25, l = spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8, k = 1.1;
		this.inertia.set( this.mass / 12 * ( h * h + l * l ) * k, this.mass / 12 * ( w * w + l * l ) * k, this.mass / 12 * ( w * w + h * h ) * k );
		this.wheels.forEach( ( wh, i ) => wh.local.set( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.05, spec.axle[ i < 2 ? 0 : 1 ] ) );
		this.gearSet = { '-1': - 3.3, 0: 0 };
		spec.gears.forEach( ( g, i ) => { this.gearSet[ i + 1 ] = g; } );
		this.boost = 0;

	}

	place( x, z, yaw ) {

		const y = this.world.ground( x, z, this.world.height( x, z ) + 3 );
		this.pos.set( x, y + 0.62, z );
		this.quat.setFromAxisAngle( new V3( 0, 1, 0 ), yaw );
		this.vel.set( 0, 0, 0 );
		this.angVel.set( 0, 0, 0 );
		for ( const w of this.wheels ) { w.omega = 0; w.comp = 0; w.kappa = 0; }
		this.drift = 0; this.driftT = 0; this.acc = 0; this.vpos.copy( this.pos );
		this.gear = this.auto ? 1 : this.gear;

	}

	get yaw() {

		const f = new V3( 0, 0, 1 ).applyQuaternion( this.quat );
		return Math.atan2( f.x, f.z );

	}

	get speed() { return this.vel.dot( new V3( 0, 0, 1 ).applyQuaternion( this.quat ) ); }

	shift( d ) {

		if ( this.auto ) return;
		const g = Math.max( - 1, Math.min( this.spec.gears.length, this.gear + d ) );
		if ( g !== this.gear ) { this.gear = g; this.shiftT = 0.12; this.events.push( [ 'shift', 1 ] ); }

	}

	setAuto( on ) {

		this.auto = on;
		if ( on && this.gear === 0 ) this.gear = 1;

	}

	update( dt, input ) {

		this.trees = this.world.treesNear( this.pos.x, this.pos.z, 7, this.trees || [] );
		if ( this.world.inBush( this.pos.x, this.pos.z ) ) this.vel.multiplyScalar( 1 - Math.min( 0.5, 1.2 * dt ) );

		// fixed 240 Hz steps: the same car at any frame rate (lap times and ghosts stay honest)
		const H = 1 / 240;
		this.acc = Math.min( this.acc + dt, H * 14 );
		while ( this.acc >= H ) { this.step( H, input ); this.acc -= H; }
		// where the car is drawn: the last step carried forward by the time left over
		this.vpos.copy( this.pos ).addScaledVector( this.vel, this.acc );

	}

	step( dt, inp ) {

		const t = this._t;
		const up = t.up.set( 0, 1, 0 ).applyQuaternion( this.quat );
		const fwd = t.fwd.set( 0, 0, 1 ).applyQuaternion( this.quat );
		const left = t.left.set( 1, 0, 0 ).applyQuaternion( this.quat );
		const vF = this.vel.dot( fwd );

		// ---------- controls ----------
		let throttle = inp.throttle, brake = inp.brake;
		if ( this.auto ) {

			if ( this.gear === - 1 ) { throttle = inp.brake; brake = inp.throttle; }
			if ( this.gear >= 1 && inp.brake > 0.1 && inp.throttle < 0.1 && vF < 0.6 ) this.gear = - 1;
			else if ( this.gear === - 1 && inp.throttle > 0.1 && vF > - 0.6 ) this.gear = 1;

		}

		if ( inp.park ) { throttle = 0; brake = 1; } // parked: all four wheels held, whatever the gear

		// blow-off valve and exhaust pops when lifting off the throttle
		if ( this.throttle > 0.5 && throttle < 0.15 ) {

			if ( this.boost > 0.45 ) this.events.push( [ 'bov', this.boost ] );
			if ( this.rpm > 3600 ) this.popT = 0.5 + Math.random() * 0.8;

		}

		if ( this.popT > 0 ) {

			this.popT -= dt;
			if ( throttle > 0.3 ) this.popT = 0;
			else if ( Math.random() < dt * 14 * ( this.popK || 1 ) ) this.events.push( [ 'pop', Math.min( 1, this.rpm / 6500 ) ] );

		}

		this.throttle = throttle;
		const hand = inp.handbrake;

		// ---------- engine + gearbox ----------
		this.shiftT = Math.max( 0, this.shiftT - dt );
		const S0 = this.spec, driven = S0.drive === 'fwd' ? [ 0, 1 ] : S0.drive === 'rwd' ? [ 2, 3 ] : hand ? [ 0, 1 ] : [ 0, 1, 2, 3 ];
		let wAvg = 0;
		for ( const i of driven ) wAvg += this.wheels[ i ].omega;
		wAvg /= driven.length;
		const GS = this.gearSet, S = this.spec, FIN = S.final, arcade = true, A = S.arc;
		const ratio = GS[ this.gear ] * FIN;
		let Te = 0;
		if ( this.gear === 0 ) {

			this.rpm += ( IDLE + throttle * 6400 - this.rpm ) * Math.min( 1, dt * 5 );

		} else {

			const wheelRpm = wAvg * ratio * 60 / ( 2 * Math.PI );
			const slipping = wheelRpm < 1300;
			const target = slipping ? Math.max( wheelRpm, IDLE + throttle * 2600 ) : wheelRpm;
			this.rpm += ( target - this.rpm ) * Math.min( 1, dt * ( slipping ? 8 : 40 ) );
			// turbo: boost builds with revs and throttle, with a bit of lag
			const want = S.turbo && throttle > 0.25 && this.rpm > 2000 ? Math.min( 1, ( this.rpm - 2000 ) / 1800 ) * throttle : 0;
			this.boost += ( want - this.boost ) * Math.min( 1, dt * ( want > this.boost ? 3.2 * this.rpm / 4000 : 5 ) );
			Te = engineTorque( S.curve, this.rpm ) * throttle * ( S.turbo ? 0.7 + 0.3 * this.boost : 1 ) * A.power;
			if ( ! slipping && throttle < 0.05 ) Te -= 35 + this.rpm * 0.008; // engine braking
			if ( this.rpm > this.limit ) Te = Math.min( Te, 0 );
			if ( this.shiftT > 0 ) Te = 0;

		}

		this.rpm = Math.max( IDLE * 0.9, Math.min( this.limit + 150, this.rpm ) );
		const wheelT = Te * ratio * 0.85; // split per axle below (AWD 40/60, front only with handbrake)

		if ( this.auto && this.shiftT <= 0 && this.gear >= 1 ) {

			this.sinceShift = ( this.sinceShift || 0 ) + dt;
			// use road speed (not spinning wheels) to pick gears, with hysteresis
			const roadRpm = Math.abs( vF ) / this.radius * GS[ this.gear ] * FIN * 60 / ( 2 * Math.PI );
			const lowerRpm = this.gear > 1 ? roadRpm * GS[ this.gear - 1 ] / GS[ this.gear ] : Infinity;
			if ( this.rpm > this.redline - 400 && roadRpm > this.redline - 1200 && this.gear < S.gears.length ) { this.gear ++; this.shiftT = 0.14; this.sinceShift = 0; this.events.push( [ 'shift', 1 ] ); if ( this.boost > 0.5 ) this.events.push( [ 'bov', this.boost * 0.7 ], [ 'pop', 0.9 ] ); }
			else if ( this.gear > 1 && this.sinceShift > 0.8 && roadRpm < ( throttle > 0.8 ? this.redline * 0.47 : 2100 ) && lowerRpm < this.redline - 1000 ) { this.gear --; this.shiftT = 0.1; this.sinceShift = 0; this.events.push( [ 'shift', 1 ] ); }

		}

		// ---------- forces ----------
		const F = t.F.set( 0, - G * this.mass, 0 );
		const T = t.T.set( 0, 0, 0 );
		const world = this.world;
		const dir = t.a.copy( up ).negate();
		const contacts = [];

		for ( const w of this.wheels ) {

			const mount = w.local.clone().applyQuaternion( this.quat ).add( this.pos );
			w.contact = false;
			// ray (mount -> down along body) against the terrain plane, refined once
			let gy = world.ground( mount.x, mount.z, mount.y );
			let nrm = world.groundNormal( mount.x, mount.z, mount.y, new V3() );
			let denom = nrm.dot( dir );
			let len = Infinity;
			if ( denom < - 0.3 ) {

				let tt = ( nrm.x * ( mount.x - mount.x ) + nrm.y * ( gy - mount.y ) + nrm.z * 0 ) / denom;
				const px = mount.x + dir.x * tt, pz = mount.z + dir.z * tt;
				gy = world.ground( px, pz, mount.y );
				nrm = world.groundNormal( px, pz, mount.y, new V3() );
				denom = nrm.dot( dir );
				tt = ( nrm.x * ( px - mount.x ) + nrm.y * ( gy - mount.y ) + nrm.z * ( pz - mount.z ) ) / denom;
				len = tt - this.radius;

			}

			if ( len < this.rest ) {

				const comp = Math.min( this.rest + 0.05, this.rest - len );
				const cv = ( comp - w.comp ) / dt;
				let Fs = this.spring * comp + ( cv > 0 ? 3200 : 4300 ) * cv;
				if ( comp > 0.25 ) Fs += 150000 * ( comp - 0.25 );
				w.comp = comp;
				w.Fs = Math.max( 0, Fs );
				w.contact = true;
				w.nrm = nrm;
				w.cp = mount.clone().addScaledVector( dir, len + this.radius );
				w.len = len;
				contacts.push( w );

			} else {

				w.comp = 0;
				w.Fs = 0;
				w.len = this.rest;

			}

		}

		// anti-roll bars
		for ( const [ a, b, k ] of [ [ 0, 1, 13000 ], [ 2, 3, 21000 ] ] ) {

			const A = this.wheels[ a ], B = this.wheels[ b ];
			const d = ( A.comp - B.comp ) * k;
			if ( A.contact ) A.Fs = Math.max( 0, A.Fs + d );
			if ( B.contact ) B.Fs = Math.max( 0, B.Fs - d );

		}

		{

			const I = 1.3, R = this.radius;
			// drivetrain: centre diff 41/59 with a limited-slip coupling, limited-slip front and rear diffs.
			// The handbrake opens the centre coupling, so the front axle takes all the drive.
			const W = this.wheels, Td = this._td || ( this._td = [ 0, 0, 0, 0 ] );
			const clampT = ( v, m ) => Math.max( - m, Math.min( m, v ) );
			const drive = this.spec.drive, fs = this.spec.split;
			let Tf = drive === 'rwd' ? 0 : drive === 'fwd' || hand ? wheelT : wheelT * fs;
			let Tr = drive === 'fwd' || hand ? 0 : drive === 'rwd' ? wheelT : wheelT * ( 1 - fs );
			if ( drive === 'awd' && ! hand ) {

				const dW = ( W[ 0 ].omega + W[ 1 ].omega - W[ 2 ].omega - W[ 3 ].omega ) / 2;
				const Tc = clampT( 70 * dW, Math.abs( wheelT ) * 0.45 + 250 );
				Tf -= Tc; Tr += Tc;

			}

			// axle differentials: lsd 0 = open (the Volvo spins its inside front wheel), 1 = nearly locked
			// rally: diffs tuned to lock up so the power reaches the road and the throttle can steer the rear
			const lsd = Math.max( this.spec.lsd ?? 0.5, drive === 'fwd' ? TYRE.lsdF : TYRE.lsd );
			for ( const [ a, b, Ta ] of [ [ 0, 1, Tf ], [ 2, 3, Tr ] ] ) {

				const Tl = clampT( ( 8 + 75 * lsd ) * ( W[ a ].omega - W[ b ].omega ), Math.abs( Ta ) * ( 0.08 + 0.6 * lsd ) + 15 + 90 * lsd );
				Td[ a ] = Ta / 2 - Tl / 2;
				Td[ b ] = Ta / 2 + Tl / 2;

			}

			for ( let i = 0; i < 4; i ++ ) {

				const w = this.wheels[ i ];
				let Tdrive = Td[ i ];
				// rally: a driver feathers the throttle, so the driven tyres hover around peak slip and keep pushing
				// the car along the nose instead of going up in smoke
				if ( Tdrive * w.kappa > 0 && Math.abs( vF ) > 4 ) Tdrive *= Math.max( 0.15, 1 - Math.max( 0, Math.abs( w.kappa ) / TYRE.kp - TYRE.spin ) * 0.7 );
				let Tb = brake * ( w.front ? 2700 : 1500 );
				if ( hand && ! w.front ) Tb += 1400;
				if ( this.auto && throttle < 0.05 && Math.abs( vF ) < 0.4 && this.gear !== 0 ) Tb += 400; // hold

				if ( ! w.contact ) {

					w.omega += Tdrive / I * dt;
					const d = Tb * dt / I;
					w.omega = Math.abs( w.omega ) <= d ? 0 : w.omega - Math.sign( w.omega ) * d;
					w.omega *= 0.999;
					w.slide = 0;
					continue;

				}

				const nrm = w.nrm;
				w.surf = world.surface( w.cp.x, w.cp.z );
				const Fz = Math.min( w.Fs, 12000 );
				const mu = TYRE.mu * GRIP[ w.surf ];
				w.mu = GRIP[ w.surf ];
				const f = t.b.copy( fwd ).addScaledVector( nrm, - nrm.dot( fwd ) ).normalize();
				const r = w.cp.clone().sub( this.pos );
				const vc = t.c.crossVectors( this.angVel, r ).add( this.vel );
				const vx = vc.dot( f );
				const Vn = Math.max( Math.abs( vx ), 3 );
				const KPx = TYRE.kp, TCx = TYRE.c, TBx = TYRE.b;

				// wheel spin: semi-implicit with secant tyre stiffness (lets wheels spin when saturated)
				const slope = Fz * mu * TCx * TBx / KPx;
				const kp = w.kappa;
				const Ceff = Math.abs( kp ) > 0.02 ? Math.min( slope, Math.abs( Fz * mu * Math.sin( TCx * Math.atan( TBx * kp / KPx ) ) / kp ) ) : slope;
				let om = ( w.omega + dt / I * ( Tdrive + R * Ceff * vx / Vn ) ) / ( 1 + dt * R * R * Ceff / ( I * Vn ) );
				const d = Tb * dt / I;
				om = Math.abs( om ) <= d ? 0 : om - Math.sign( om ) * d;
				w.omega = om;

				const kappa = Math.max( - 1.5, Math.min( 1.5, ( om * R - vx ) / Vn ) );
				w.kappa = kappa;
				let Fx = Fz * mu * Math.sin( TCx * Math.atan( TBx * kappa / KPx ) );
				w.slide = Math.min( 1, Math.max( 0, Math.abs( kappa ) - 0.2 ) );

				if ( w.surf === 0 || w.surf === 3 ) Fx -= Math.sign( vx ) * Math.min( Math.abs( vx ) * 400, Fz * 0.035 ); // grass and gravel drag
				const total = t.a.copy( up ).multiplyScalar( w.Fs ).addScaledVector( f, Fx );
				F.add( total );
				T.add( r.cross( total ) );

			}

		}

		// airborne: ease the car back level so jumps land on the wheels
		if ( contacts.length === 0 ) {

			const lev = t.a.crossVectors( up, t.b.set( 0, 1, 0 ) );
			T.addScaledVector( lev, this.inertia.x * 2.2 );
			const av = t.c.copy( this.angVel ).addScaledVector( up, - this.angVel.dot( up ) );
			T.addScaledVector( av, - this.inertia.x * 0.6 );

		}

		this.arcade( dt, inp, throttle, brake, hand, up, fwd, left, contacts, F, T );

		// aero drag + rolling resistance
		const sp = this.vel.length();
		F.addScaledVector( this.vel, - ( this.spec.cda || 0.4 ) * sp - 0.012 * this.mass * G / Math.max( 1, sp ) * Math.min( 1, sp ) );

		// ---------- integrate ----------
		this.vel.addScaledVector( F, dt / this.mass );
		const tl = T.clone().applyQuaternion( t.q.copy( this.quat ).invert() );
		tl.set( tl.x / this.inertia.x, tl.y / this.inertia.y, tl.z / this.inertia.z ).applyQuaternion( this.quat );
		this.angVel.addScaledVector( tl, dt ).multiplyScalar( 1 - 0.3 * dt );
		this.pos.addScaledVector( this.vel, dt );
		const wq = new THREE.Quaternion( this.angVel.x * dt * 0.5, this.angVel.y * dt * 0.5, this.angVel.z * dt * 0.5, 0 ).multiply( this.quat );
		this.quat.set( this.quat.x + wq.x, this.quat.y + wq.y, this.quat.z + wq.z, this.quat.w + wq.w ).normalize();

		if ( ( this.sub ++ & 1 ) === 0 ) this.collide();

	}

	// ---------- arcade steering: yaw-rate control, centripetal grip, drift state ----------
	arcade( dt, inp, throttle, brake, hand, up, fwd, left, contacts, F, T ) {

		const A = this.spec.arc, t = this._t;
		const vF = this.vel.dot( fwd ), vL = this.vel.dot( left ), sp = Math.hypot( vF, vL );
		const s = Math.max( - 1, Math.min( 1, inp.steer ) );
		const gnd = contacts.length >= 2 ? 1 : contacts.length === 1 ? 0.5 : 0;
		let mu = 0;
		for ( const w of contacts ) mu += w.mu ?? 1;
		mu = contacts.length ? mu / contacts.length : 1;
		const loose = mu < 0.8 ? 0.75 : 1; // grass and gravel: less grip, the car slides more
		const feel = 0.8 + 0.4 * this.feel; // garage slider: 0 grips .. 1 slides
		// slide angle: + when the nose points to the left of where the car is going
		const sig = sp > 2 && vF > 0 ? Math.atan2( - vL, vF ) : 0;
		this.slide = sig;
		const r = this.angVel.dot( up );

		// ---- drift: start, steer, end ----
		if ( this.drift === 0 && gnd && vF > 9 ) {

			let dir = 0;
			if ( hand && Math.abs( s ) > 0.2 ) dir = Math.sign( s );
			else if ( brake > 0.6 && Math.abs( s ) > 0.7 && vF > 14 ) dir = Math.sign( s );
			else if ( Math.abs( sig ) > 0.3 && throttle > 0.3 ) dir = Math.sign( sig ); // caught a slide (kerb, wall, grass)
			// the rear-drive car steps out on full throttle and full lock
			if ( A.powerDrift && throttle > 0.9 && Math.abs( s ) > 0.9 && vF < 32 ) { this.powerT += dt; if ( this.powerT > 0.55 / feel ) dir = Math.sign( s ); } else this.powerT = 0;
			if ( dir ) { this.drift = 1; this.driftDir = dir; this.driftT = 0; this.powerT = 0; }

		}

		let sigT = 0;
		if ( this.drift > 0 ) {

			this.driftT += dt;
			const into = s * this.driftDir;
			const hold = throttle > 0.2 || hand ? 1 : 0.55;
			if ( into > 0.05 ) sigT = this.driftDir * ( A.b0 + A.b1 * into ) * feel * Math.min( 1, ( into - 0.05 ) / 0.25 ) * hold * Math.PI / 180;
			// a hard flick the other way links the next drift
			if ( into < - 0.7 && Math.abs( sig ) < 0.2 && this.driftT > 0.4 && ( throttle > 0.3 || hand ) ) { this.driftDir = - this.driftDir; this.driftT = 0; }
			const done = ( Math.abs( sig ) < ARC.exit && into < 0.12 && this.driftT > 0.35 ) || sp < 6 || vF < 3 || ! gnd && this.driftT > 1.2;
			if ( done ) this.drift = Math.max( 0, this.drift - dt * 5 ); else this.drift = 1;
			if ( this.drift === 0 ) this.driftDir = 0;

		}

		const d = this.drift;
		// ---- centripetal force: turns the velocity towards the nose ----
		const aGrip = A.aGrip * mu * loose, aDrift = ( A.aDrift + 2.5 * Math.max( 0, s * this.driftDir ) ) * Math.min( 1, mu + 0.15 );
		let ac; // m/s2, + to the left of the velocity
		if ( sp > 2 && vF > 0 ) {

			const g = Math.max( - aGrip, Math.min( aGrip, ARC.gripK * sp * Math.sin( sig ) ) );
			const k = aDrift * Math.max( - 1, Math.min( 1, sig / 0.2 ) );
			ac = g + ( k - g ) * d;
			// perpendicular to the velocity (in the car's ground plane): a slide costs no speed
			const vh = t.a.copy( fwd ).multiplyScalar( vF ).addScaledVector( left, vL ).normalize();
			const n = t.b.crossVectors( up, vh );
			F.addScaledVector( n, this.mass * ac * gnd );
			T.add( t.c.copy( up ).multiplyScalar( - ARC.roll ).cross( n ).multiplyScalar( this.mass * ac * gnd ) ); // body roll
			// a slide scrubs a little speed, more the faster it is: drifts settle around 90-110 km/h on full throttle
			if ( d > 0 ) F.addScaledVector( vh, - this.mass * 0.2 * sp * Math.abs( Math.sin( sig ) ) * d * gnd );

		} else {

			// crawling or reversing: plain side grip
			ac = Math.max( - 12, Math.min( 12, - 9 * vL ) );
			F.addScaledVector( left, this.mass * ac * gnd );

		}

		// ---- yaw rate ----
		const cap = aGrip * 0.97 / Math.max( sp, 3 );
		// the stick maps onto the whole range the car can turn at this speed: a small input is a small turn at any speed
		let rT = s * Math.sign( vF || 1 ) * Math.min( Math.abs( vF ) / ARC.wheelbaseK, cap );
		if ( d > 0 && sp > 2 ) {

			const rD = ac / sp + ARC.betaK * ( sigT - sig );
			rT += ( Math.max( - ARC.maxYaw, Math.min( ARC.maxYaw, rD ) ) - rT ) * d;

		}

		this.angVel.addScaledVector( up, ( rT - r ) * Math.min( 1, ARC.yawK * dt ) * ( gnd || 0.12 ) );

		// the body leans in a corner but does not go over: a spring and a damper hold the roll while a wheel is on the ground
		if ( gnd ) {

			const lean = left.y, rate = this.angVel.dot( fwd );
			this.angVel.addScaledVector( fwd, ( - lean * ARC.rollK * Math.max( 1, Math.abs( lean ) / 0.12 ) - rate * ARC.rollD ) * dt );

		}

		// front wheels as drawn: the stick in grip, counter-steer in a slide
		const lock = 0.55 / ( 1 + Math.abs( vF ) / 28 );
		const st = Math.max( - 0.62, Math.min( 0.62, s * lock * ( 1 - 0.5 * d ) - sig * 0.9 * Math.min( 1, Math.abs( sig ) / 0.08 ) ) );
		this.steer += ( st - this.steer ) * Math.min( 1, dt * 14 );

	}

	// body spheres vs buildings and terrain
	collide() {

		const world = this.world;
		const cp = new V3();
		for ( const s of this.spheres ) {

			const c = s.clone().applyQuaternion( this.quat ).add( this.pos );
			// buildings
			const hit = world.closest( c, 0.62, cp );
			if ( hit && hit.distance > 1e-4 ) {

				const n = c.clone().sub( cp ).divideScalar( hit.distance );
				this.resolve( c, n, 0.62 - hit.distance, 0.08, 0.06, true );

			}

			// bridge parapets and tunnel walls
			if ( world.barrier ) { const pen = world.barrier( c, cp ); if ( pen > 0 ) this.resolve( c, cp.clone(), pen, 0.08, 0.06, true ); }

			// trees: big enough hit knocks them over, otherwise they act like a post
			for ( const tr of this.trees || [] ) {

				if ( c.y > tr.y + tr.h || c.y < tr.y - 1 ) continue;
				const dx = c.x - tr.x, dz = c.z - tr.z, d = Math.hypot( dx, dz ), min = 0.6 + tr.r;
				if ( d >= min || d < 1e-4 ) continue;
				const n = new V3( dx / d, 0, dz / d );
				const vn = this.vel.dot( n );
				if ( ! tr.solid && ( - vn > 2.5 + tr.h * 0.25 || tr.r < 0.27 && - vn > 1.5 ) ) { // parked cars are solid: they never fall over

					const sp = Math.hypot( this.vel.x, this.vel.z ) || 1;
					world.fellTree( tr, this.vel.x / sp, this.vel.z / sp );
					this.vel.multiplyScalar( 1 - ( tr.r < 0.27 ? 0.03 : 0.2 * Math.min( 1, tr.h / 20 ) ) );
					this.impact = Math.max( this.impact, 0.35 );

				} else this.resolve( c, n, min - d, 0.2, 0.3 );

			}

			// ground (only when the body itself touches it, e.g. upside down)
			const gy = world.ground( c.x, c.z, c.y );
			if ( c.y - 0.32 < gy ) {

				const n = world.groundNormal( c.x, c.z, c.y, new V3() );
				this.resolve( c, n, ( gy - ( c.y - 0.32 ) ) * n.y, 0.05, 0.6 );

			}

		}

	}

	resolve( point, n, pen, e, fr, wall ) {

		this.pos.addScaledVector( n, Math.min( pen, 0.4 ) );
		const r = point.clone().sub( this.pos );
		// a wall brushed at a shallow angle: push at the centre of mass, so the car slides along it and keeps its nose
		if ( wall ) { const sp = this.vel.length(); if ( sp > 3 && - this.vel.dot( n ) < sp * 0.55 ) r.multiplyScalar( 0.15 ); }
		const v = new V3().crossVectors( this.angVel, r ).add( this.vel );
		const vn = v.dot( n );
		if ( vn >= 0 ) return;
		const qi = this._t.q.copy( this.quat ).invert();
		const invI = x => {

			const l = x.clone().applyQuaternion( qi );
			return l.set( l.x / this.inertia.x, l.y / this.inertia.y, l.z / this.inertia.z ).applyQuaternion( this.quat );

		};

		const rn = new V3().crossVectors( r, n );
		const k = 1 / this.mass + n.dot( new V3().crossVectors( invI( rn ), r ) );
		const j = - ( 1 + e ) * vn / k;
		// friction impulse
		const vt = v.clone().addScaledVector( n, - vn );
		const vtl = vt.length();
		const J = n.clone().multiplyScalar( j );
		if ( vtl > 1e-3 ) J.addScaledVector( vt, - Math.min( fr * j, vtl * this.mass * 0.5 ) / vtl );
		this.vel.addScaledVector( J, 1 / this.mass );
		this.angVel.add( invI( new V3().crossVectors( r, J ) ) );
		if ( - vn > 4 ) this.impact = Math.max( this.impact, Math.min( 1, - vn / 15 ) );

	}

}
