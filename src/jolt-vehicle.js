import * as THREE from 'three';
import { IDLE, GRIP, DRAG } from './vehicle.js';
import { setupOf } from './carsetup.js';
import { wreckSetup, wreckReset, wreckStep } from './wreck.js';

// Full car simulation on Jolt Physics (WASM, MIT): a rigid body with a wheeled-vehicle constraint (suspension
// springs and dampers, anti-roll bars, engine torque curve, clutch, gearbox, limited-slip differentials, tyre
// friction curves against slip ratio and slip angle). It drives the same Vehicle object as the classic model
// (pos, quat, vel, wheels, rpm, gear ...), so the rest of the game does not know which one is running.
//
// The streets are not Jolt bodies: under each wheel a small box is laid on world.ground() every step (the same
// ground the classic model reads, bridges and kerbs included), and the wheel rays hit that. Buildings, trees and
// walls still use the classic sphere collision (vehicle.collide()) on the state Jolt hands back.

let J = null, loading = null;
export function loadJolt() {

	if ( J ) return Promise.resolve( J );
	return loading || ( loading = import( 'jolt-physics/wasm' ).then( m => m.default() ).then( j => ( J = j ) ) );

}

const L_GROUND = 0, L_CAR = 1;
const H = 1 / 120; // physics step (a fixed rate: the same car at any frame rate)
const clamp = ( v, a, b ) => Math.max( a, Math.min( b, v ) );
const OPEN = 3.4e38; // Jolt: an open differential
const lsdRatio = pct => pct <= 0 ? OPEN : 1.1 + ( 100 - pct ) / 100 * 2.4; // 100 % = locked (ratio 1.1), 50 % = 2.3
const V3 = THREE.Vector3;
// full-load engine torque (Nm) at an rpm, from the car's curve
function curveTorque( C, rpm ) {

	if ( rpm <= C[ 0 ][ 0 ] ) return C[ 0 ][ 1 ];
	for ( let i = 1; i < C.length; i ++ ) if ( rpm <= C[ i ][ 0 ] ) return C[ i - 1 ][ 1 ] + ( C[ i ][ 1 ] - C[ i - 1 ][ 1 ] ) * ( rpm - C[ i - 1 ][ 0 ] ) / ( C[ i ][ 0 ] - C[ i - 1 ][ 0 ] );
	return C[ C.length - 1 ][ 1 ];

}
const DROOP = 0.08; // extra suspension droop over the classic model (m), see build()
// where tyreGround() samples the street: along the tyre (share of its radius) and across its tread (m)
// where tyreGround() samples: along the tyre's path every 15 cm out to 90 cm each way, and across its tread
const RAMP = [ [ 0, 0.1 ], [ 0, - 0.1 ] ];
for ( let a = - 0.9; a < 0.91; a += 0.15 ) RAMP.push( [ Math.round( a * 100 ) / 100, 0 ] );
const RAMP_K = 0.15; // ramp slope: 15 cm rise per metre

export class JoltSim {

	constructor( vehicle ) {

		this.v = vehicle;
		const s = new J.JoltSettings();
		const pairs = new J.ObjectLayerPairFilterTable( 2 );
		pairs.EnableCollision( L_GROUND, L_CAR );
		const bp = new J.BroadPhaseLayerInterfaceTable( 2, 2 );
		bp.MapObjectToBroadPhaseLayer( L_GROUND, new J.BroadPhaseLayer( 0 ) );
		bp.MapObjectToBroadPhaseLayer( L_CAR, new J.BroadPhaseLayer( 1 ) );
		s.mObjectLayerPairFilter = pairs;
		s.mBroadPhaseLayerInterface = bp;
		s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable( bp, 2, pairs, 2 );
		this.jolt = new J.JoltInterface( s );
		J.destroy( s );
		this.ps = this.jolt.GetPhysicsSystem();
		this.bi = this.ps.GetBodyInterface();
		this.tv = new J.Vec3( 0, 0, 0 ); this.tv2 = new J.Vec3( 0, 0, 0 ); this.tr = new J.RVec3( 0, 0, 0 ); this.tq = new J.Quat( 0, 0, 0, 1 );
		this.right = new J.Vec3( 1, 0, 0 ); this.upV = new J.Vec3( 0, 1, 0 );

		// the road under each wheel: a 1.4 m square laid on the ground every step
		const pad = new J.BoxShapeSettings( new J.Vec3( 0.7, 0.1, 0.7 ), 0.02 ).Create().Get();
		this.pads = [ 0, 1, 2, 3 ].map( () => {

			const b = new J.BodyCreationSettings( pad, new J.RVec3( 0, - 1000, 0 ), new J.Quat( 0, 0, 0, 1 ), J.EMotionType_Static, L_GROUND );
			b.mFriction = 1;
			const body = this.bi.CreateBody( b );
			this.bi.AddBody( body.GetID(), J.EActivation_DontActivate );
			J.destroy( b );
			return body; // (keep the Body: a BodyID returned by value is a shared temporary in the JS binding)

		} );

		this.grip = [ 1, 1, 1, 1 ];
		this.acc = 0; this.clutch = 1; this.boost = 0; this.built = null;
		this._t = { F: new V3(), T: new V3(), up: new V3(), fwd: new V3(), left: new V3(), a: new V3(), b: new V3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), Y: new V3( 0, 1, 0 ), n: new V3() };

	}

	// (re)build the car body and its vehicle constraint from the car's setup
	build() {

		const v = this.v, spec = v.spec, S = this.setup = setupOf( spec, v.tune || {} );
		this.built = { spec, rest: v.rest, tune: JSON.stringify( v.tune || {} ), mode: v.physics };
		this.dispose();
		// 'wreck': the Wreckfest model (wreck.js) uses Jolt for the body and the suspension only; tyres, driveline,
		// steering and aids are its own, so Jolt's tyres give no force and its engine and brakes stay idle
		const wf = this.wf = v.physics === 'wreck', P = this.ws = wf ? wreckSetup( spec, S ) : null;
		this.droop = DROOP;

		const zc = ( spec.axle[ 0 ] + spec.axle[ 1 ] ) / 2, l = spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8;
		// body: a box the size of the car, centre of mass at the body origin (the classic model's origin)
		const box = new J.BoxShapeSettings( new J.Vec3( 0.89, 0.62, l / 2 ), 0.05 );
		const moved = new J.RotatedTranslatedShapeSettings( new J.Vec3( 0, 0.25, zc ), new J.Quat( 0, 0, 0, 1 ), box );
		const shape = new J.OffsetCenterOfMassShapeSettings( new J.Vec3( 0, - 0.25, - zc ), moved ).Create().Get();
		const b = new J.BodyCreationSettings( shape, new J.RVec3( v.pos.x, v.pos.y, v.pos.z ), new J.Quat( v.quat.x, v.quat.y, v.quat.z, v.quat.w ), J.EMotionType_Dynamic, L_CAR );
		b.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
		b.mMassPropertiesOverride.mMass = spec.mass;
		b.mInertiaMultiplier = 1.1;
		b.mAllowSleeping = false;
		b.mLinearDamping = 0; b.mAngularDamping = 0.15;
		b.mFriction = 0.3;
		this.body = this.bi.CreateBody( b );
		this.bi.AddBody( this.body.GetID(), J.EActivation_Activate );
		J.destroy( b );

		const vs = new J.VehicleConstraintSettings();
		vs.mMaxPitchRollAngle = Math.PI;
		vs.mWheels.clear();
		const lock = S.lock * Math.PI / 180;
		this.lock = lock;
		for ( let i = 0; i < 4; i ++ ) {

			const w = new J.WheelSettingsWV(), front = i < 2;
			// mounted DROOP higher than the classic model's wheels, with that much more travel: the car stands at the same
			// height, but a wheel can hang 14 cm below its resting place instead of 6 cm, so it stays on the road when the
			// body lifts over a bump or leans (readWheels reports lengths on the classic scale for the wheel visuals)
			w.mPosition = new J.Vec3( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.05 + DROOP, spec.axle[ front ? 0 : 1 ] );
			// tyre forces act near the roll centre (~35 cm up), not at the road: the body leans in a corner but a car on
			// road tyres does not trip over its own side grip (the classic model does the same with LAT_H)
			w.mEnableSuspensionForcePoint = true;
			w.mSuspensionForcePoint = new J.Vec3( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.25, spec.axle[ front ? 0 : 1 ] );
			w.mSuspensionMinLength = 0.05 + DROOP;
			w.mSuspensionMaxLength = v.rest + DROOP;
			w.mSuspensionSpring.mFrequency = wf ? ( front ? P.freqF : P.freqR ) : front ? S.freqF : S.freqR;
			w.mSuspensionSpring.mDamping = wf ? P.damp : S.damp;
			w.mRadius = spec.r || 0.31;
			w.mWidth = 0.22;
			w.mInertia = 1.0; w.mAngularDamping = 0.2;
			w.mMaxSteerAngle = front ? lock : 0;
			w.mMaxBrakeTorque = wf ? 0 : front ? S.brake : S.brake * ( 100 - S.brakeBal ) / S.brakeBal;
			w.mMaxHandBrakeTorque = front || wf ? 0 : S.hand;
			// tyres: grip builds to a peak, then falls away in a slide (longitudinal against slip ratio, lateral against degrees)
			const g = S.grip, sg = S.slideGrip / 100, gl = g * ( 1 + ( front ? 1 : - 1 ) * S.gripBal / 200 );
			const lo = w.mLongitudinalFriction; lo.Clear();
			for ( const [ x, y ] of [ [ 0, 0 ], [ 0.1, g ], [ 0.4, g * ( 0.5 + sg / 2 ) ], [ 1, g * ( 0.5 + sg / 2 ) * 0.95 ] ] ) lo.AddPoint( x, y ); // a spinning tyre still pulls (~90 %)
			const la = w.mLateralFriction; la.Clear();
			for ( const [ x, y ] of [ [ 0, 0 ], [ S.peakAngle, gl ], [ S.peakAngle + 14, gl * sg ], [ 90, gl * sg * 0.9 ] ] ) la.AddPoint( x, y );
			vs.mWheels.push_back( w );

		}

		// anti-roll bars are ours (step()), not Jolt's: Jolt's bar keeps pulling when one wheel of the pair hangs in the
		// air (a wheel off the road edge), and that yanked the body over; ours works only with both wheels on the ground
		vs.mAntiRollBars.clear();

		const c = new J.WheeledVehicleControllerSettings();
		const peak = Math.max( ...spec.curve.map( p => p[ 1 ] ) );
		c.mEngine.mMaxTorque = peak * S.power / 100;
		c.mEngine.mMinRPM = IDLE;
		c.mEngine.mMaxRPM = spec.limit;
		c.mEngine.mInertia = 0.2;
		c.mEngine.mAngularDamping = 0.15;
		const nt = c.mEngine.mNormalizedTorque; nt.Clear();
		nt.AddPoint( 0, spec.curve[ 0 ][ 1 ] / peak );
		for ( const [ r, t ] of spec.curve ) nt.AddPoint( r / spec.limit, t / peak );
		const tr = c.mTransmission;
		tr.mMode = J.ETransmissionMode_Manual;
		tr.mGearRatios.clear(); for ( const g of spec.gears ) tr.mGearRatios.push_back( g );
		tr.mReverseGearRatios.clear(); tr.mReverseGearRatios.push_back( - 3.3 );
		tr.mClutchStrength = 10;
		tr.mSwitchTime = 0.1;
		c.mDifferentials.clear();
		const share = spec.drive === 'awd' ? S.split / 100 : spec.drive === 'fwd' ? 1 : 0;
		for ( const [ a, sh, lsd ] of [ [ 0, share, S.lsdF ], [ 2, 1 - share, S.lsdR ] ] ) {

			if ( sh <= 0 ) continue;
			const d = new J.VehicleDifferentialSettings();
			d.mLeftWheel = a; d.mRightWheel = a + 1;
			d.mDifferentialRatio = S.final;
			d.mLeftRightSplit = 0.5;
			d.mLimitedSlipRatio = lsdRatio( lsd );
			d.mEngineTorqueRatio = sh;
			c.mDifferentials.push_back( d );

		}

		c.mDifferentialLimitedSlipRatio = spec.drive === 'awd' ? 1.6 : OPEN;
		vs.mController = c;

		this.con = new J.VehicleConstraint( this.body, vs );
		this.tester = new J.VehicleCollisionTesterRay( L_CAR, new J.Vec3( 0, 1, 0 ), 80 * Math.PI / 180 );
		this.con.SetVehicleCollisionTester( this.tester );
		// grip by what the tyre stands on (asphalt, paving, gravel, sand, grass ...)
		const cb = this.cb = new J.VehicleConstraintCallbacksJS();
		cb.GetCombinedFriction = ( i, dir, f ) => f * this.grip[ i ];
		cb.OnPreStepCallback = () => {};
		cb.OnPostCollideCallback = () => {};
		cb.OnPostStepCallback = () => {};
		cb.SetVehicleConstraint( this.con );
		this.ps.AddConstraint( this.con );
		this.listener = new J.VehicleConstraintStepListener( this.con );
		this.ps.AddStepListener( this.listener );
		this.ctl = J.castObject( this.con.GetController(), J.WheeledVehicleController );
		// Tyre forces, per wheel and step. Jolt brakes a wheel by stopping it and letting the body slide on it up to the
		// tyre's friction at that slip, and it reads the two friction curves on their own. Here:
		//  - braking: below the tyre's peak the wheel still rolls (full side grip, peak braking force); past it the wheel
		//    locks (sliding force, little side grip). ABS keeps it at the peak: full braking and the car still steers.
		//  - a wheel spinning or dragging along its length gives up side grip (friction ellipse)
		//  - the handbrake takes the rear tyres' side grip progressively (tap = a nudge, hold = the tail comes round)
		const tc = this.tcb = new J.WheeledVehicleControllerCallbacksJS();
		this.bd = [ 0, 0, 0, 0 ]; this.locked = [ 0, 0, 0, 0 ];
		tc.OnTireMaxImpulseCallback = ( i, res, susp, lonF, latF, lonS, latS, dt ) => {

			res = J.wrapPointer( res, J.TireMaxImpulseCallbackResult );
			if ( this.wf ) { res.mLongitudinalImpulse = 0; res.mLateralImpulse = 0; return; }
			const peak = this.setup.grip * this.grip[ i ];
			let lon = lonF, lat = latF;
			if ( this.bd[ i ] > 0 ) {

				const u = this.bd[ i ] * dt / ( spec.r || 0.31 ) / Math.max( 1e-6, peak * susp ); // brake asked / tyre can give
				const abs = this.v.assist.abs && ! ( i > 1 && this.v.handT > 0 );
				if ( u > 1 && ! abs ) { this.locked[ i ] = 1; lat *= 0.35; } // locked: slides on, barely steers
				else { this.locked[ i ] = abs && u > 1 ? 2 : 0; lon = peak; lat *= Math.sqrt( 1 - 0.45 * Math.min( 1, u ) ** 2 ); }

			} else {

				this.locked[ i ] = 0;
				const gx = Math.min( 1, lonS / 0.1 );
				lat *= Math.sqrt( 1 - 0.6 * gx * gx );

			}

			if ( i > 1 ) lat *= 1 - 0.55 * this.v.handT;
			res.mLongitudinalImpulse = lon * susp;
			res.mLateralImpulse = lat * susp;

		};
		tc.SetWheeledVehicleController( this.ctl );
		this.engine = this.ctl.GetEngine();
		this.box = this.ctl.GetTransmission();
		this.jw = [ 0, 1, 2, 3 ].map( i => this.con.GetWheel( i ) );
		this.jww = this.jw.map( w => J.castObject( w, J.WheelWV ) );
		this.box.Set( Math.max( - 1, v.gear ), 1 );
		this.engine.SetCurrentRPM( Math.max( IDLE, v.rpm ) );
		// switched over while driving: the wheels already roll at road speed
		const roll = v.vel.dot( new V3( 0, 0, 1 ).applyQuaternion( v.quat ) ) / ( spec.r || 0.31 );
		for ( const w of this.jw ) w.SetAngularVelocity( roll );
		if ( wf ) wreckReset( this, roll );
		this.write();

	}

	dispose() {

		if ( ! this.con ) return;
		this.ps.RemoveStepListener( this.listener );
		this.ps.RemoveConstraint( this.con );
		this.bi.RemoveBody( this.body.GetID() );
		this.bi.DestroyBody( this.body.GetID() );
		this.con = null;

	}

	stale() {

		const v = this.v, b = this.built;
		return ! b || b.spec !== v.spec || b.rest !== v.rest || b.mode !== v.physics || b.tune !== JSON.stringify( v.tune || {} );

	}

	// the game moved the car (spawn, reset, teleport): put the Jolt body there, everything at rest
	reset() {

		if ( ! this.con ) return;
		this.write();
		for ( const w of this.jw ) w.SetAngularVelocity( 0 );
		this.engine.SetCurrentRPM( IDLE );
		this.box.Set( 1, 1 );
		this.clutch = 1; this.acc = 0; this.boost = 0;
		if ( this.wf ) wreckReset( this );

	}

	// the Vehicle's state into the Jolt body (the game may have moved or slowed the car since the last step)
	write() {

		const v = this.v;
		this.tr.Set( v.pos.x, v.pos.y, v.pos.z );
		this.tq.Set( v.quat.x, v.quat.y, v.quat.z, v.quat.w );
		this.bi.SetPositionAndRotation( this.body.GetID(), this.tr, this.tq, J.EActivation_Activate );
		this.tv.Set( v.vel.x, v.vel.y, v.vel.z );
		this.tv2.Set( v.angVel.x, v.angVel.y, v.angVel.z );
		this.bi.SetLinearAndAngularVelocity( this.body.GetID(), this.tv, this.tv2 );
		this.remember();

	}

	// the Vehicle's state differs from what Jolt last had
	moved() {

		const v = this.v, l = this.last;
		if ( ! l ) return true;
		const a = [ v.pos.x, v.pos.y, v.pos.z, v.quat.x, v.quat.y, v.quat.z, v.quat.w, v.vel.x, v.vel.y, v.vel.z, v.angVel.x, v.angVel.y, v.angVel.z ];
		for ( let i = 0; i < 13; i ++ ) if ( a[ i ] !== l[ i ] ) return true;
		return false;

	}

	remember() {

		const v = this.v;
		this.last = [ v.pos.x, v.pos.y, v.pos.z, v.quat.x, v.quat.y, v.quat.z, v.quat.w, v.vel.x, v.vel.y, v.vel.z, v.angVel.x, v.angVel.y, v.angVel.z ];

	}

	read() {

		const v = this.v, b = this.body;
		let p = b.GetPosition(); v.pos.set( p.GetX(), p.GetY(), p.GetZ() );
		const q = b.GetRotation(); v.quat.set( q.GetX(), q.GetY(), q.GetZ(), q.GetW() );
		p = b.GetLinearVelocity(); v.vel.set( p.GetX(), p.GetY(), p.GetZ() );
		p = b.GetAngularVelocity(); v.angVel.set( p.GetX(), p.GetY(), p.GetZ() );
		this.remember();

	}

	update( dt, inp ) {

		const v = this.v;
		if ( this.stale() ) this.build();
		v.trees = v.world.treesNear( v.pos.x, v.pos.z, 7, v.trees || [] );
		if ( v.world.inBush( v.pos.x, v.pos.z ) ) v.vel.multiplyScalar( 1 - Math.min( 0.5, 1.2 * dt ) );
		// the game moved or slowed the car since the last step (spawn, reset, water, the area wall, bushes): only then
		// hand that to Jolt. Writing the same state back every frame is not harmless: it upsets the vehicle constraint
		// and the car starts to bounce at frame rates where some frames take no physics step.
		if ( this.moved() ) this.write();
		this.acc = Math.min( this.acc + dt, H * 8 );
		while ( this.acc >= H ) { this.step( H, inp ); this.acc -= H; }
		v.acc = this.acc;
		v.vpos.copy( v.pos ).addScaledVector( v.vel, this.acc );

	}

	step( dt, inp ) {

		if ( this.wf ) return wreckStep( this, J, dt, inp );
		const v = this.v, t = this._t, spec = v.spec, AS = v.assist, world = v.world;
		const up = t.up.set( 0, 1, 0 ).applyQuaternion( v.quat );
		const fwd = t.fwd.set( 0, 0, 1 ).applyQuaternion( v.quat );
		const left = t.left.set( 1, 0, 0 ).applyQuaternion( v.quat );
		const vF = v.vel.dot( fwd );

		// ---------- pedals (same rules as the classic model: the brake reverses at a standstill in auto / semi) ----------
		let throttle = inp.throttle, brake = inp.brake;
		if ( AS.box !== 'manual' ) {

			if ( v.gear === - 1 ) { throttle = inp.brake; brake = inp.throttle; }
			if ( v.gear >= 1 && inp.brake > 0.1 && inp.throttle < 0.1 && vF < 0.6 ) v.gear = - 1;
			else if ( v.gear === - 1 && inp.throttle > 0.1 && vF > - 0.6 ) v.gear = 1;

		}

		if ( inp.park ) { throttle = 0; brake = 1; }
		if ( v.throttle > 0.5 && throttle < 0.15 ) {

			if ( this.boost > 0.45 ) v.events.push( [ 'bov', this.boost ] );
			if ( v.rpm > 3600 ) v.popT = 0.5 + Math.random() * 0.8;

		}

		if ( v.popT > 0 ) {

			v.popT -= dt;
			if ( throttle > 0.3 ) v.popT = 0;
			else if ( Math.random() < dt * 14 * ( v.popK || 1 ) ) v.events.push( [ 'pop', Math.min( 1, v.rpm / 6500 ) ] );

		}

		throttle *= v.escCut * v.uCut;
		const hand = inp.handbrake;
		v.handT = hand ? Math.min( 1, v.handT + dt / 0.22 ) : Math.max( 0, v.handT - dt / 0.08 );

		// ---------- gearbox: our own automatic / semi logic, Jolt's box in manual ----------
		v.shiftT = Math.max( 0, v.shiftT - dt );
		const GS = v.gearSet, FIN = this.setup.final, R = spec.r || 0.31;
		if ( v.auto && v.shiftT <= 0 && v.gear >= 1 && this.clutch > 0.95 ) {

			v.sinceShift = ( v.sinceShift || 0 ) + dt;
			const roadRpm = Math.abs( vF ) / R * GS[ v.gear ] * FIN * 60 / ( 2 * Math.PI );
			const lowerRpm = v.gear > 1 ? roadRpm * GS[ v.gear - 1 ] / GS[ v.gear ] : Infinity;
			const upRpm = v.drift > 0.2 ? roadRpm : Math.max( roadRpm, v.rpm ); // up on the engine's revs too (wheelspin on the limiter), but a power slide holds its gear
			const upAt = v.redline - 150 - ( 1 - throttle ) * 2600;
			if ( upRpm > upAt && v.gear < spec.gears.length && v.sinceShift > 0.5 ) { v.gear ++; v.shiftT = 0.12; v.sinceShift = 0; v.events.push( [ 'shift', 1 ] ); }
			else if ( v.gear > 1 && lowerRpm < v.redline - 1300 - ( 1 - throttle ) * 1800 && roadRpm < 2600 + throttle * 1500 && v.sinceShift > 0.4 ) { v.gear --; v.shiftT = 0.1; v.sinceShift = 0; v.events.push( [ 'shift', 1 ] ); }

		}

		if ( AS.box === 'semi' && v.shiftT <= 0 && v.gear > 1 ) {

			const roadRpm = Math.abs( vF ) / R * GS[ v.gear ] * FIN * 60 / ( 2 * Math.PI );
			if ( roadRpm < 1300 && roadRpm * GS[ v.gear - 1 ] / GS[ v.gear ] < v.redline - 1200 ) { v.gear --; v.shiftT = 0.1; v.events.push( [ 'shift', 1 ] ); }

		}

		// automatic clutch: out while shifting, and pressed by the handbrake on front / rear drive (the engine revs
		// freely and bites when the handbrake is let go: a clutch kick). AWD keeps driving.
		// and it opens off the throttle when the driven wheels turn slower than idle (no stalling, and the engine does
		// not push against the brakes: Jolt holds a braking wheel still)
		const stall = throttle < 0.1 && Math.abs( this.ctl.GetWheelSpeedAtClutch() ) < IDLE * 1.1;
		const clutchIn = v.shiftT > 0 || hand && spec.drive !== 'awd' || stall;
		this.clutch = clutchIn ? Math.max( 0, this.clutch - dt / 0.06 ) : Math.min( 1, this.clutch + dt / 0.15 );
		this.box.Set( v.gear, this.clutch );

		// turbo: boost builds with revs and throttle, with a little lag
		v.rpm = this.engine.GetCurrentRPM();
		const want = spec.turbo && throttle > 0.25 && v.rpm > 2000 ? Math.min( 1, ( v.rpm - 2000 ) / 1800 ) * throttle : 0;
		this.boost += ( want - this.boost ) * Math.min( 1, dt * ( want > this.boost ? 3.2 * v.rpm / 4000 : 5 ) );
		v.boost = this.boost;

		// ---------- driver aids on the real car ----------
		const W = v.wheels;
		let brakeIn = brake, fwdIn = throttle * ( spec.turbo ? 0.7 + 0.3 * this.boost : 1 );
		// ABS: let the brake off while a wheel is locking (the handbrake's rear wheels do not count)
		if ( this.locked.includes( 2 ) ) v.aids.abs = 1;
		// traction control: ease the power while a driven wheel spins up past the peak
		const driven = spec.drive === 'fwd' ? [ 0, 1 ] : spec.drive === 'rwd' ? [ 2, 3 ] : [ 0, 1, 2, 3 ];
		// (a smooth loop on the throttle, on how much faster the driven wheels turn than the road: a slip ratio alone
		// blows up near a standstill)
		const over = Math.max( 0, ...driven.map( i => W[ i ].contact ? W[ i ].omega * R - Math.abs( vF ) : 0 ) );
		const allow = 2.5 + Math.abs( vF ) * ( Math.abs( v.slide ) > 0.12 ? 0.3 : 0.2 );
		const tcT = AS.tc && v.gear > 0 && over > allow ? clamp( 1 - ( over - allow ) * 0.2, 0.25, 1 ) : 1;
		this.tcK = ( this.tcK ?? 1 ) + clamp( tcT - ( this.tcK ?? 1 ), - dt * 20, dt * 5 );
		if ( AS.tc ) { fwdIn *= this.tcK; if ( this.tcK < 0.95 ) v.aids.tc = 1; }
		// hold the car on a hill at a standstill (auto and semi)
		if ( AS.box !== 'manual' && throttle < 0.05 && Math.abs( vF ) < 0.4 && v.gear !== 0 ) brakeIn = Math.max( brakeIn, 0.15 );
		v.throttle = throttle;

		// ---------- steering: the classic rack (caster in a slide, counter-steer limits, the steering aid) ----------
		v.steering( dt, inp, up, fwd, left );
		const right = clamp( - v.steer / this.lock, - 1, 1 );
		this.ctl.SetDriverInput( fwdIn, right, brakeIn, v.handT );
		// brake torque asked of each wheel (Nm): the tyre callback compares it with the grip
		const S = this.setup, rearB = S.brake * ( 100 - S.brakeBal ) / S.brakeBal;
		for ( let i = 0; i < 4; i ++ ) this.bd[ i ] = i < 2 ? S.brake * brakeIn : rearB * brakeIn + S.hand * v.handT;

		// ---------- the ground under each wheel, and its grip ----------
		const Y = t.Y;
		const yawQ = t.q2.setFromAxisAngle( Y, v.yaw );
		let onGround = 0;
		for ( let i = 0; i < 4; i ++ ) {

			const w = W[ i ];
			const m = t.a.copy( w.local ).applyQuaternion( v.quat ).add( v.pos );
			w.surf = world.surface( m.x, m.z );
			const gy = this.tyreGround( m, fwd, left );
			const n = world.groundNormal( m.x, m.z, m.y, t.n );
			t.q.setFromUnitVectors( Y, n ).multiply( yawQ );
			this.tr.Set( m.x - n.x * 0.1, gy - n.y * 0.1, m.z - n.z * 0.1 );
			this.tq.Set( t.q.x, t.q.y, t.q.z, t.q.w );
			this.bi.SetPositionAndRotation( this.pads[ i ].GetID(), this.tr, this.tq, J.EActivation_DontActivate );
			this.grip[ i ] = ( GRIP[ w.surf ] ?? GRIP[ 0 ] );
			if ( w.contact ) {

				onGround ++;
				// sand, grass and gravel drag on the wheels
				const d = DRAG[ w.surf ];
				if ( d && Math.abs( vF ) > 0.3 ) { const F = Math.min( Math.abs( vF ) * 400, spec.mass * 9.81 / 4 * d ); this.tv.Set( - fwd.x * F * Math.sign( vF ), - fwd.y * F * Math.sign( vF ), - fwd.z * F * Math.sign( vF ) ); this.bi.AddForce( this.body.GetID(), this.tv, J.EActivation_Activate ); }

			}

		}

		// anti-roll bars: with both wheels of an axle on the ground, the more compressed one is pushed up and the other
		// pulled down (N per metre of difference), so the body leans less and the load shift splits by the bars' ratio
		for ( const [ a, k ] of [ [ 0, this.setup.arbF ], [ 2, this.setup.arbR ] ] ) {

			const A = W[ a ], B = W[ a + 1 ];
			if ( ! A.contact || ! B.contact || ! k ) continue;
			const d = clamp( ( B.len - A.len ) * k, - 6000, 6000 ); // + when the left wheel is more compressed
			for ( const [ wh, f ] of [ [ A, d ], [ B, - d ] ] ) {

				const pt = t.a.copy( wh.local ).applyQuaternion( v.quat ).add( v.pos );
				this.tv.Set( up.x * f, up.y * f, up.z * f );
				this.tr.Set( pt.x, pt.y, pt.z );
				this.bi.AddForce( this.body.GetID(), this.tv, this.tr, J.EActivation_Activate );

			}

		}

		// aero drag and rolling resistance
		const sp = v.vel.length();
		const k = - ( spec.cda || 0.4 ) * sp - ( onGround ? 0.012 * spec.mass * 9.81 / Math.max( 1, sp ) * Math.min( 1, sp ) : 0 );
		this.tv.Set( v.vel.x * k, v.vel.y * k, v.vel.z * k );
		this.bi.AddForce( this.body.GetID(), this.tv, J.EActivation_Activate );

		// the classic model's handling layer on top of the simulation (vehicle.js stability()): slide angle and drift state,
		// stability control, the braking aid, and the arcade half of DiRT / NFSU2 drifting: throttle steer on rear drive,
		// the drift hold with the steering aid, the stick-and-throttle drift angle in Pro, the keyboard pull into the
		// corner, and on the power the car is driven where its nose points. Same code, same feel; here its forces and
		// torques go onto the Jolt body.
		{

			// how hard the power pushes against the grip of the driven axle (0 = cruising, 1 = enough to break it loose)
			const front = - spec.axle[ 1 ] / ( spec.axle[ 0 ] - spec.axle[ 1 ] );
			const share = spec.drive === 'fwd' ? front : spec.drive === 'rwd' ? 1 - front : 1;
			const Tw = curveTorque( spec.curve, v.rpm ) * this.setup.power / 100 * fwdIn * Math.abs( ( GS[ v.gear ] || 0 ) * FIN ) * 0.85 * this.clutch;
			v.powerRatio = Tw / R / ( spec.mass * 9.81 * share * 1.43 );
			const F = t.F.set( 0, 0, 0 ), Tq = t.T.set( 0, 0, 0 );
			v.stability( dt, inp, throttle, up, fwd, left, W.filter( w => w.contact ), F, Tq, true );
			if ( F.lengthSq() > 0 ) { this.tv.Set( F.x, F.y, F.z ); this.bi.AddForce( this.body.GetID(), this.tv, J.EActivation_Activate ); }
			if ( Tq.lengthSq() > 0 ) { this.tv.Set( Tq.x, Tq.y, Tq.z ); this.bi.AddTorque( this.body.GetID(), this.tv, J.EActivation_Activate ); }

		}

		// roll: the body leans in a corner, but a damper on the roll motion keeps it from rocking side to side, and past
		// ~11 deg (a wheel caught on an edge, a slide off the road) a spring holds it from going over the roof
		if ( onGround ) {

			const roll = Math.asin( clamp( left.y, - 1, 1 ) ), lim = 0.2;
			const Ix = spec.mass / 12 * ( 1.78 * 1.78 + 1.25 * 1.25 ) * 1.1, rr = v.angVel.dot( fwd );
			const T = Ix * ( ( Math.abs( roll ) > lim ? 20 * ( Math.abs( roll ) - lim ) * Math.sign( roll ) : 0 ) - 4 * rr );
			this.tv.Set( fwd.x * T, fwd.y * T, fwd.z * T );
			this.bi.AddTorque( this.body.GetID(), this.tv, J.EActivation_Activate );

		}

		// in the air: ease the car level so jumps land on the wheels
		const Iy = v.inertia.y;
		if ( ! onGround ) {

			const lev = t.b.crossVectors( up, Y ).multiplyScalar( Iy * 1.6 );
			const av = t.a.copy( v.angVel ).addScaledVector( up, - v.angVel.dot( up ) ).multiplyScalar( - Iy * 0.5 );
			lev.add( av );
			this.tv.Set( lev.x, lev.y, lev.z );
			this.bi.AddTorque( this.body.GetID(), this.tv, J.EActivation_Activate );

		}

		// ---------- step ----------
		this.jolt.Step( dt, 1 );
		this.read();
		this.readWheels( fwd, left );

		// buildings, trees, walls: the classic sphere collision, then back into Jolt if it moved the car
		const px = v.pos.x, py = v.pos.y, pz = v.pos.z, vx = v.vel.x, vy = v.vel.y, vz = v.vel.z;
		v.collide();
		if ( px !== v.pos.x || py !== v.pos.y || pz !== v.pos.z || vx !== v.vel.x || vy !== v.vel.y || vz !== v.vel.z ) this.write();

	}

	readWheels() {

		const v = this.v, t = this._t;
		const fwd = t.fwd.set( 0, 0, 1 ).applyQuaternion( v.quat ), left = t.left.set( 1, 0, 0 ).applyQuaternion( v.quat );
		v.rpm = this.engine.GetCurrentRPM();
		const R = v.spec.r || 0.31;
		for ( let i = 0; i < 4; i ++ ) {

			const w = v.wheels[ i ], j = this.jw[ i ];
			w.contact = j.HasContact();
			w.len = j.GetSuspensionLength() - DROOP;
			w.comp = v.rest - w.len;
			w.omega = j.GetAngularVelocity();
			if ( ! w.contact ) { w.slide = 0; w.kappa = 0; w.alpha = 0; continue; }
			const c = j.GetContactPosition();
			w.cp = ( w.cp || new V3() ).set( c.GetX(), c.GetY(), c.GetZ() );
			// slip of this tyre as Jolt sees it: ratio along the wheel (+ driving, - braking), angle across it
			const ww = this.jww[ i ];
			w.kappa = this.bd[ i ] > 0 ? ( this.locked[ i ] === 1 ? - 1 : - 0.08 ) : clamp( ww.mLongitudinalSlip * Math.sign( j.GetLongitudinalLambda() ), - 1.5, 1.5 );
			w.alpha = ww.mLateralSlip;
			const rho = Math.hypot( w.kappa / 0.1, w.alpha / 0.14 );
			w.slide = Math.min( 1, Math.max( 0, rho - 1.6 ) * 0.4 );
			w.mu = GRIP[ w.surf ] ?? GRIP[ 0 ];

		}

	}

	// The ground a tyre stands on, smoothed the way a tyre and its suspension bushes smooth it: the highest point near
	// the tyre, each point lowered with its distance along the tyre's path (a ramp of RAMP_K). A kerb, the edge of the
	// road or a lump in a lawn then lifts the wheel over a ramp of up to a metre instead of in one hammer blow, and the
	// terrain model's little steps and dips are not felt at all.
	tyreGround( m, fwd, left ) {

		const world = this.v.world, K = RAMP_K;
		let best = - Infinity;
		for ( const [ a, b ] of RAMP ) {

			const g = world.ground( m.x + fwd.x * a + left.x * b, m.z + fwd.z * a + left.z * b, m.y ) - K * Math.abs( a );
			if ( g > best ) best = g;

		}

		return best;

	}

}
