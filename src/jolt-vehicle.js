import * as THREE from 'three';
import { IDLE } from './vehicle.js';
import { setupOf } from './carsetup.js';
import { driveSetup, driveReset, driveStep } from './drive.js';

// The car's body and suspension on Jolt Physics (WASM, MIT): a rigid body with a wheeled-vehicle constraint used for
// its suspension springs, dampers and wheel rays only. Tyres, engine, clutch, gearbox, differentials, brakes, steering
// and driver aids are the driving model's own (drive.js): Jolt's tyres give no force, its engine idles in neutral.
// It writes the Vehicle object (pos, quat, vel, wheels, rpm, gear ...) that the rest of the game reads.
//
// The streets are not Jolt bodies: under each wheel a small box is laid on world.ground() every step (bridges and kerbs
// included), and the wheel rays hit that. Buildings, trees and walls are the sphere collision of vehicle.collide() on
// the state Jolt hands back.

let J = null, loading = null;
export function loadJolt() {

	if ( J ) return Promise.resolve( J );
	return loading || ( loading = import( 'jolt-physics/wasm' ).then( m => m.default() ).then( j => ( J = j ) ) );

}

const L_GROUND = 0, L_CAR = 1;
const H = 1 / 120; // physics step (a fixed rate: the same car at any frame rate)
const clamp = ( v, a, b ) => Math.max( a, Math.min( b, v ) );
const V3 = THREE.Vector3;
const DROOP = 0.08; // the wheels are mounted this much higher, with that much more travel (m), see build()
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

		this.acc = 0; this.clutch = 1; this.boost = 0; this.built = null;
		this._t = { F: new V3(), T: new V3(), up: new V3(), fwd: new V3(), left: new V3(), a: new V3(), b: new V3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), Y: new V3( 0, 1, 0 ), n: new V3() };

	}

	// (re)build the car body and its vehicle constraint from the car's setup
	build() {

		const v = this.v, spec = v.spec, S = this.setup = setupOf( spec, v.tune || {} );
		this.built = { spec, rest: v.rest, tune: JSON.stringify( v.tune || {} ) };
		this.dispose();
		const P = this.ws = driveSetup( spec, S ); // the car's driving-model setup (springs, differentials, tyres)
		this.droop = DROOP;

		const zc = ( spec.axle[ 0 ] + spec.axle[ 1 ] ) / 2, l = spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8;
		// body: a box the size of the car, centre of mass at the body origin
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
			// mounted DROOP higher than the wheel's resting place, with that much more travel: the car stands at the same
			// height, but a wheel can hang 14 cm below its resting place instead of 6 cm, so it stays on the road when the
			// body lifts over a bump or leans (wheel lengths are reported without DROOP for the wheel visuals)
			w.mPosition = new J.Vec3( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.05 + DROOP, spec.axle[ front ? 0 : 1 ] );
			// tyre forces act near the roll centre (~35 cm up), not at the road: the body leans in a corner but a car on
			// road tyres does not trip over its own side grip
			w.mEnableSuspensionForcePoint = true;
			w.mSuspensionForcePoint = new J.Vec3( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.25, spec.axle[ front ? 0 : 1 ] );
			w.mSuspensionMinLength = 0.05 + DROOP;
			w.mSuspensionMaxLength = v.rest + DROOP;
			w.mSuspensionSpring.mFrequency = front ? P.freqF : P.freqR;
			w.mSuspensionSpring.mDamping = P.damp;
			w.mRadius = spec.r || 0.31;
			w.mWidth = 0.22;
			w.mInertia = 1.0; w.mAngularDamping = 0.2;
			w.mMaxSteerAngle = front ? lock : 0;
			w.mMaxBrakeTorque = 0; w.mMaxHandBrakeTorque = 0; // brakes are drive.js's
			vs.mWheels.push_back( w );

		}

		// anti-roll bars are ours (drive.js), not Jolt's: Jolt's bar keeps pulling when one wheel of the pair hangs in the
		// air (a wheel off the road edge), and that yanked the body over; ours works only with both wheels on the ground
		vs.mAntiRollBars.clear();

		const c = new J.WheeledVehicleControllerSettings();
		// Jolt's engine and gearbox are not used (neutral, no throttle); they only have to exist
		c.mEngine.mMaxTorque = 1; c.mEngine.mMinRPM = IDLE; c.mEngine.mMaxRPM = spec.limit;
		c.mTransmission.mMode = J.ETransmissionMode_Manual;
		c.mDifferentials.clear();
		vs.mController = c;

		this.con = new J.VehicleConstraint( this.body, vs );
		this.tester = new J.VehicleCollisionTesterRay( L_CAR, new J.Vec3( 0, 1, 0 ), 80 * Math.PI / 180 );
		this.con.SetVehicleCollisionTester( this.tester );
		const cb = this.cb = new J.VehicleConstraintCallbacksJS();
		cb.GetCombinedFriction = ( i, dir, f ) => f;
		cb.OnPreStepCallback = () => {};
		cb.OnPostCollideCallback = () => {};
		cb.OnPostStepCallback = () => {};
		cb.SetVehicleConstraint( this.con );
		this.ps.AddConstraint( this.con );
		this.listener = new J.VehicleConstraintStepListener( this.con );
		this.ps.AddStepListener( this.listener );
		this.ctl = J.castObject( this.con.GetController(), J.WheeledVehicleController );
		// Jolt's tyres give no force: the tyre model is drive.js
		const tc = this.tcb = new J.WheeledVehicleControllerCallbacksJS();
		tc.OnTireMaxImpulseCallback = ( i, res ) => {

			res = J.wrapPointer( res, J.TireMaxImpulseCallbackResult );
			res.mLongitudinalImpulse = 0; res.mLateralImpulse = 0;

		};
		tc.SetWheeledVehicleController( this.ctl );
		this.engine = this.ctl.GetEngine();
		this.box = this.ctl.GetTransmission();
		this.jw = [ 0, 1, 2, 3 ].map( i => this.con.GetWheel( i ) );
		this.box.Set( 0, 0 );
		// rebuilt while driving (another car, a ride height change): the wheels already roll at road speed
		const roll = v.vel.dot( new V3( 0, 0, 1 ).applyQuaternion( v.quat ) ) / ( spec.r || 0.31 );
		for ( const w of this.jw ) w.SetAngularVelocity( roll );
		driveReset( this, roll );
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
		return ! b || b.spec !== v.spec || b.rest !== v.rest || b.tune !== JSON.stringify( v.tune || {} );

	}

	// the game moved the car (spawn, reset, teleport): put the Jolt body there, everything at rest
	reset() {

		if ( ! this.con ) return;
		this.write();
		for ( const w of this.jw ) w.SetAngularVelocity( 0 );
		this.acc = 0;
		driveReset( this );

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

	step( dt, inp ) { driveStep( this, J, dt, inp ); }

	// The ground a tyre stands on, smoothed the way a tyre and its suspension bushes smooth it: the highest point near
	// the tyre, each point lowered with its distance along the tyre's path (a ramp of RAMP_K). A kerb, the edge of the
	// road or a lump in a lawn then lifts the wheel over a ramp of up to a metre instead of in one hammer blow, and the
	// terrain model's little steps and dips are not felt at all.
	tyreGround( m, fwd, left ) {

		const world = this.v.world, K = RAMP_K;
		// (ground more than 0.9 m over what is under the wheel is the top of a wall or a rock face a metre ahead, not a ramp:
		// the wheel must not climb to it)
		const g0 = world.ground( m.x, m.z, m.y );
		// on a steep built ramp (the ski jump's inrun and landing hill) the points are taken against the ramp's own plane,
		// else the uphill ones hold the wheel up off a slope of 30 degrees by half a metre
		const pl = world.plane ? world.plane( m.x, m.z ) : null;
		let best = - Infinity;
		for ( const [ a, b ] of RAMP ) {

			const ox = fwd.x * a + left.x * b, oz = fwd.z * a + left.z * b;
			const g = world.ground( m.x + ox, m.z + oz, m.y ) - K * Math.abs( a ) - ( pl ? pl[ 0 ] * ox + pl[ 1 ] * oz : 0 );
			if ( g > best && g < g0 + 0.9 ) best = g;

		}

		if ( best === - Infinity ) best = g0;

		return best;

	}

}
