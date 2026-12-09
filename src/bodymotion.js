// Body motion on the suspension (Martin, 9 Dec 2026): the nose lifts under throttle, dives under braking, the body leans
// out of a corner. Three settings (Seaded: Vedrustus): stiff, medium, soft.
//
// This is a picture layer, not physics: the Jolt body (jolt-vehicle.js) keeps its own springs, so the handling, the
// tyres and the leaderboard times are the same on every setting. The car's shell (car.body) is turned about a point near
// the roll centre by a pitch and a roll angle, each a damped spring driven by the car's acceleration along and across
// (in g). The wheels are moved back so they stay where the physics has them (upright on the road, the arches move over
// them), and the bonnet / bumper cameras ride on the shell, so the driver sees the nose rise and fall.

import * as THREE from 'three';

// deg per g of acceleration along (pitch) and across (roll), the spring's frequency (Hz) and damping ratio.
// Stiff: a track car, small quick movement. Soft: a soft road car, big slow lean that overshoots a little.
export const SUSP = [
	{ name: 'Jäik', pitch: 1.4, roll: 1.7, hz: 2.6, z: 0.8 },
	{ name: 'Keskmine', pitch: 3.3, roll: 3.6, hz: 1.8, z: 0.55 },
	{ name: 'Pehme', pitch: 5.4, roll: 6.2, hz: 1.25, z: 0.36 },
];

const D = Math.PI / 180, G = 9.81;
const MAX_P = 6.5 * D, MAX_R = 8 * D;
const _f = new THREE.Vector3(), _l = new THREE.Vector3(), _a = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qs = new THREE.Quaternion(), _e = new THREE.Euler(), UP = new THREE.Vector3( 0, 1, 0 );

export class BodyMotion {

	constructor() {

		this.q = new THREE.Quaternion(); // the shell's turn in the car's frame
		this.O = new THREE.Vector3(); // the point it turns about (car frame)
		this.lastVel = new THREE.Vector3();
		this.reset();

	}

	reset() {

		this.pitch = 0; this.roll = 0; this.vp = 0; this.vr = 0; this.ax = 0; this.ay = 0; this.has = false;
		this.q.identity();

	}

	// vehicle: the game's Vehicle (vel, quat, wheels, spec), level 0..2
	update( dt, vehicle, level ) {

		const s = SUSP[ level ] || SUSP[ 1 ];
		const ax0 = vehicle.spec && vehicle.spec.axle;
		this.O.set( 0, - 0.22, ax0 ? ( ax0[ 0 ] + ax0[ 1 ] ) / 2 : 0 );
		if ( ! ( dt > 0 ) ) return;
		dt = Math.min( dt, 0.1 );

		// acceleration in the car's frame, smoothed (frames without a physics step read 0, the next one double)
		_a.copy( vehicle.vel ).sub( this.lastVel );
		this.lastVel.copy( vehicle.vel );
		if ( ! this.has || _a.length() > 12 ) { this.has = true; _a.set( 0, 0, 0 ); } // a spawn, a teleport, a crash: not a g
		_a.divideScalar( dt );
		_f.set( 0, 0, 1 ).applyQuaternion( vehicle.quat );
		_l.set( 1, 0, 0 ).applyQuaternion( vehicle.quat ); // +x is the car's left
		const k = 1 - Math.exp( - dt / 0.09 );
		const ground = vehicle.wheels.some( w => w.contact );
		const gx = ground ? Math.max( - 1.6, Math.min( 1.6, _a.dot( _f ) / G ) ) : 0;
		const gy = ground ? Math.max( - 1.6, Math.min( 1.6, _a.dot( _l ) / G ) ) : 0;
		this.ax += ( gx - this.ax ) * k;
		this.ay += ( gy - this.ay ) * k;

		// where the springs want the body: throttle weighted up a little, cars pull under 0.6 g but brake near 1 g
		const tp = Math.max( - MAX_P, Math.min( MAX_P, - this.ax * ( this.ax > 0 ? 1.15 : 1.0 ) * s.pitch * D ) ); // + about x = nose down
		const tr = Math.max( - MAX_R, Math.min( MAX_R, this.ay * s.roll * D ) ); // turning left (accel to the left): left side up

		const w = 2 * Math.PI * s.hz, c = 2 * s.z * w;
		const n = Math.ceil( dt / ( 1 / 240 ) ), h = dt / n;
		for ( let i = 0; i < n; i ++ ) {

			this.vp += ( w * w * ( tp - this.pitch ) - c * this.vp ) * h; this.pitch += this.vp * h;
			this.vr += ( w * w * ( tr - this.roll ) - c * this.vr ) * h; this.roll += this.vr * h;

		}

		this.pitch = Math.max( - MAX_P * 1.3, Math.min( MAX_P * 1.3, this.pitch ) );
		this.roll = Math.max( - MAX_R * 1.3, Math.min( MAX_R * 1.3, this.roll ) );
		this.q.setFromEuler( _e.set( this.pitch, 0, this.roll, 'ZXY' ) );

	}

	// a point fixed to the shell (car frame, as if untilted) -> where it is now (car frame)
	point( v ) { return v.sub( this.O ).applyQuaternion( this.q ).add( this.O ); }

	// turn the shell; the wheels stay where the physics put them. Call after the wheels' pivot y and steer are set.
	// top: wheelTop per wheel (body frame) or null
	apply( car, vehicle, top ) {

		const steer = vehicle.steer;

		const body = car.body;
		if ( body.userData.p0 === undefined ) body.userData.p0 = body.position.clone();
		const bp0 = body.userData.p0;
		// body.position = O + q ( bp0 - O )
		body.position.copy( bp0 ).sub( this.O ).applyQuaternion( this.q ).add( this.O );
		body.quaternion.copy( this.q );
		_qi.copy( this.q ).invert();
		car.wheels.forEach( ( v, i ) => {

			const pv = v.pivot;
			if ( pv.userData.x0 === undefined ) { pv.userData.x0 = pv.position.x; pv.userData.z0 = pv.position.z; }
			// where the wheel is in the car's frame: L = q^-1 ( bp0 + L0 - O ) + O - bp0
			_p.set( pv.userData.x0, pv.position.y, pv.userData.z0 ).add( bp0 ).sub( this.O ).applyQuaternion( _qi ).add( this.O ).sub( bp0 );
			if ( top && _p.y > top[ i ] ) _p.y = top[ i ]; // never through the wing
			pv.position.copy( _p );
			// the wheel stays upright on the road while the shell leans over it
			_qs.setFromAxisAngle( UP, vehicle.wheels[ i ] && vehicle.wheels[ i ].front ? steer : 0 );
			pv.quaternion.copy( _qi ).multiply( _qs );

		} );

	}

}
