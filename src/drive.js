import { IDLE, GRIP, DRAG } from './vehicle.js';

// The driving model (Dec 2026; since 5 Dec 2026 the game's only handling model): the car's body and suspension are Jolt's, but the tyres,
// the driveline, the steering and the driver aids are ours: a brush tyre with a static and a sliding friction value,
// a driveline with limited-slip differentials, speed-sensitive steering and the driver aids.
//
// What gives it its feel:
//  - the tyre barely loses grip when it lets go (asphalt 1.46 static, 1.38 sliding: 5 %), so a slide is soft and long
//  - the peak comes late and later under load (4 deg + 0.5 deg per kN), the force builds up over a short distance
//  - a locked or spinning wheel has no side grip left (one friction budget for both directions): the handbrake turns the car
//  - limited-slip differentials with preload; brakes sized right at the tyres' limit
//  - the steering turns less with speed (1 / 0.65 / 0.45 / 0.1 at 30 / 60 / 90 / 200 km/h) and never much further than
//    the front tyres can use, measured from where the front axle is actually going
export const DM = {
	// sliding / static by the game's surface code (0 lawn, 1 asphalt, 2 paving, 3 gravel, 4 setts, 5 sand, 6 grass track, 7 hard ground)
	loadPow: - 0.05, loadOff: 10300, // load sensitivity: ( ( Fz + offset ) / offset ) ^ power
	slipA: 4, slipK: 0.5, // optimal slip angle, deg, + per kN of load
	relax: 0.2, // m of rolling until the side force has built up
	rr: 0.013, // rolling resistance
	steerKmh: [ 0, 30, 60, 90, 200 ], steerK: [ 1, 1, 0.65, 0.45, 0.1 ], // steering profile
	// without traction control wheelspin is still held: near the tyre's peak while the car is driven straight (spinCalm),
	// up to `spin` while the driver asks for a slide (steering held or the handbrake just used)
	spin: 0.4, spinCalm: 0.1,
	abs: [ 0.15, 0.35 ], tc: [ 0.12, 0.2 ], // slip where ABS / TC step in: arcade, plain
	damp: 0.5, arb: 12000,
	brakeF: 1.5, brakeR: 0.64, // brake torque per wheel, Nm per kg of car (front axle 3 x mass, rear 43 % of that)
	// The three kinds of car, by drive layout (rear torque share 1 = rear drive, 0 = front drive, 0.75 .. 0.8 = four-wheel
	// drive), each with its own tyre profile on hard and loose surfaces:
	//   rwd: limited-slip rear differential.
	//   fwd: the same side grip, a little less along the tyre and
	//        stiffer along it (15 000 against 10 000); a strong limited-slip at the front, the rear open; front springs
	//        harder and rear softer than a rear-drive car's.
	//   awd: three quarters of the torque to the rear; front and rear tyres differ: the
	//        rear pair has less grip than the front pair, so the tail moves first; a stiff rear differential; harder springs.
	// mu / loose: [ static, sliding ] friction on hard and on loose surfaces, front and rear pair; lon: grip along / across;
	// freq: ride frequency front, rear (Hz, from spring rate and axle load, the class average); lsd: preload Nm, lock on
	// power, lock on the overrun; share: the front axle's part of the torque.
	cls: {
		rwd: { mu: [ [ 1.46, 1.38 ], [ 1.46, 1.38 ] ], loose: [ [ 1.46, 1.3 ], [ 1.46, 1.3 ] ], lon: 1, lonStiff: 2,
			freq: [ 1.77, 1.62 ], lsdF: [ 0, 0, 0 ], lsdR: [ 75, 0.35, 0.25 ], share: 0 },
		fwd: { mu: [ [ 1.46, 1.38 ], [ 1.46, 1.38 ] ], loose: [ [ 1.46, 1.3 ], [ 1.46, 1.3 ] ], lon: 1.4 / 1.46, lonStiff: 3,
			freq: [ 1.87, 1.59 ], lsdF: [ 0, 0.65, 0.35 ], lsdR: [ 0, 0, 0 ], share: 1 },
		awd: { mu: [ [ 1.38, 1.31 ], [ 1.31, 1.24 ] ], loose: [ [ 1.39, 1.23 ], [ 1.31, 1.17 ] ], lon: 1, lonStiff: 2,
			freq: [ 1.96, 1.79 ], lsdF: [ 75, 0.35, 0.25 ], lsdR: [ 75, 0.675, 0.625 ], share: 0.22 },
	},
	hard: [ 0, 1, 1, 0, 1, 0, 0, 0 ], // surface codes with the hard-surface friction pair (asphalt, paving, setts)
	mud: 1.0 / 1.15, // sliding / static on grass
	engineI: 0.15, wheelI: 1.0,
	// tyre temperature (our own simple model): the tread warms with the power its sliding turns into heat and with
	// rolling, and cools towards the air faster the faster the car goes. Grip peaks at `tOpt` and falls off either side
	// on a parabola (`tLoss` at `tWide` degrees away), never under `tMin`: a long drift heats the rear tyres and they let
	// go a little more, a car fresh off the start has a touch less grip than one that has been driven.
	tStart: 60, tAir: 30, tRun: 35, tOpt: 85, tWide: 60, tLoss: 0.1, tMin: 0.86, tHeat: 4000, tCool: 0.04, tCoolV: 0.004,
	// dampers in two stages (digressive past the knee, stiffer in rebound than in bump), as factors of the plain damping
	knee: 0.1, bump: [ 0.9, 0.5 ], reb: [ 1.2, 0.75 ],
	stopLen: 0.085, stopK: 150, // bump stops: the last 3.5 cm of travel, N/m per kg of car
	camber0: - 1.5, camberRoll: 0.6, camberOpt: - 2, camberFree: 3, camberK: 0.0012, camberMin: 0.93, // camber with body roll
	airYaw: 0.6, airPitch: 0.5, // in the air: the stick turns the car a little, the throttle lifts the nose, the brake drops it
};

// The arcade driving model ("Arkaad", Dec 2026): the same body, suspension, engine and driveline, but its own tyre and a
// drift layer on top, so a slide is easy to start, easy to hold on the throttle and never turns into a spin:
//  - the tyre's peak comes later (more progressive) and it keeps almost all its grip past the peak (94 %)
//  - a spinning or locked tyre keeps part of its side grip (spinKeep): the throttle sets how far the tail steps out
//  - the handbrake cuts the rear tyres' side grip instead of locking the wheels hard: the car keeps its momentum
//  - in a slide: the slide angle is held under ~50 deg, its turn rate is damped, and on the throttle the car's path
//    swings round to where the nose points and it is pushed along the nose (a power slide carries speed out of a corner)
//  - the steering turns more at speed and the counter-steer window is wider, so big angles can be held
// self-righting: tilt over which it counts (rad), how still (m/s), how long first (s), turn rate (rad/s), lift (x weight)
export const RIGHT = { tilt: 0.6, still: 2.5, wait: 1.0, rate: 2.2, lift: 0.35 };

export const AM = {
	steerKmh: [ 0, 30, 60, 90, 200 ], steerK: [ 1, 1, 0.8, 0.62, 0.3 ],
	win: 2.4, winAdd: 0.14,
	grip: 0.9, // side grip only (braking and traction keep the full value)
	slipA: 5, slipK: 0.3, slideMu: 0.94, spinKeep: 0.45, spinWide: 1.5,
	powerLoss: 0.16, // rear side grip given up on full throttle by driven rear tyres (power oversteer), times cls.power
	handGrip: 0.25, handTorque: 0.35,
	capA: 0.72, capK: 30, rateD: 0.12, carry: 0.35, carryMax: 5, push: 3.2,
	straight: 3, // rad/s2 per rad: with the stick let go the slide winds itself back (the car can always be got straight)
	// 11 Dec 2026, Martin (pad): the drift layer held the car far too hard (handbrake at speed: the tail came round to ~90 deg
	// and was shoved back in line, no power drift, no Scandinavian flick). With a stick or the touch slider the four pulls
	// that put the car straight (capK, rateD, carry / carryMax, straight) are 75 % weaker. Keys keep them in full: all-or-
	// nothing steering cannot hold a counter-steer (the keys-flat-out checks spun to 90 deg without them).
	stickHold: 0.25,
	steerYaw: 1.4, // rad/s2 of yaw the stick gives in a slide (steers the angle)
	// by drive layout (9 Dec 2026, players: four-wheel drive let go far too easily, rear drive too hard). power: share of
	// powerLoss the driven rear tyres give up, + ask while the driver asks for a slide (steering held, a slide that is on:
	// never with the wheel let go, or a key driver flat out could not get the car straight); rear: the rear pair's side grip (four-wheel drive: evens out the class's
	// weaker rear tyres, the car pulls itself straight); spin: wheelspin allowed while the driver asks for a slide;
	// donut: wheelspin allowed at walking pace on a lot of lock and throttle (a rear-drive car turns round its nose)
	// at speed (9 Dec 2026, Martin: at 150+ km/h on Sõpruse pst / Mustamäe tee the car never stays straight, every micro
	// correction overshoots until it ends in a wall):
	//  - hsExpo: small stick inputs are softened more the faster the car goes (full stick still gives full lock, so drifts and
	//    counter-steer keep their range); 1 + hsExpo at hsKmh[ 1 ] and above
	//  - hsDamp: straight-line stability. Not a wheel that turns by itself: while the car is not sliding, a yaw rate beyond what
	//    the front wheels ask for (a bump, a lift, the tail stepping out a degree) is damped away on the body, 1/s
	hsKmh: [ 70, 140 ], hsExpo: 0.9, hsDamp: 7,
	cls: {
		rwd: { power: 1, ask: 0.5, rear: 1, spin: 0.55, donut: 1.6 },
		fwd: { power: 0, ask: 0, rear: 1, spin: 0.4, donut: 0.4 },
		awd: { power: 0.3, ask: 0, rear: 1.05, spin: 0.3, donut: 0.6 },
	},
};

export const tyreTempGrip = T => Math.max( DM.tMin, 1 - DM.tLoss * ( ( T - DM.tOpt ) / DM.tWide ) ** 2 );

const clamp = ( v, a, b ) => Math.max( a, Math.min( b, v ) );
const RPM = 30 / Math.PI;
const SUB = 4;

function lerpTable( xs, ys, x ) {

	if ( x <= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < xs.length; i ++ ) if ( x <= xs[ i ] ) return ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] );
	return ys[ ys.length - 1 ];

}

function curveTorque( C, rpm ) {

	if ( rpm <= C[ 0 ][ 0 ] ) return C[ 0 ][ 1 ];
	for ( let i = 1; i < C.length; i ++ ) if ( rpm <= C[ i ][ 0 ] ) return C[ i - 1 ][ 1 ] + ( C[ i ][ 1 ] - C[ i - 1 ][ 1 ] ) * ( rpm - C[ i - 1 ][ 0 ] ) / ( C[ i ][ 0 ] - C[ i - 1 ][ 0 ] );
	return C[ C.length - 1 ][ 1 ];

}

// the car's setup for the driving model, from its factory data and the Jolt setup (power, final drive, torque split, steering lock)
export function driveSetup( spec, S ) {

	const front = - spec.axle[ 1 ] / ( spec.axle[ 0 ] - spec.axle[ 1 ] );
	const K = DM.cls[ spec.drive ] || DM.cls.rwd;
	return {
		front,
		cls: K, grip: spec.grip || 1,
		freqF: K.freq[ 0 ], freqR: K.freq[ 1 ], damp: DM.damp, arbF: DM.arb, arbR: DM.arb,
		brakeF: DM.brakeF * spec.mass, brakeR: DM.brakeR * spec.mass * Math.min( 1, ( 1 - front ) / 0.46 ) * Math.pow( K.mu[ 1 ][ 0 ] / K.mu[ 0 ][ 0 ], 3 ), /* the reference cars carry 46 % on the rear axle; less where the rear tyres have less grip than the front ones (four-wheel drive), or braking into a corner turns the car round */ hand: Math.max( 2400, 2.2 * spec.mass ),
		lsdF: K.lsdF, lsdR: K.lsdR, share: K.share,
		peak: Math.max( ...spec.curve.map( p => p[ 1 ] ) ),
	};

}

export function driveReset( sim, roll = 0 ) {

	const k = sim.wk || ( sim.wk = {} );
	k.om = [ roll, roll, roll, roll ]; k.al = [ 0, 0, 0, 0 ]; k.absK = [ 1, 1, 1, 1 ];
	k.we = Math.max( IDLE, sim.v.rpm || IDLE ) / RPM; k.clutch = 1; k.tcK = 1; k.ask = 0; k.kap = [ 0, 0, 0, 0 ];
	k.temp = k.temp || [ DM.tStart, DM.tStart, DM.tStart, DM.tStart ]; // (a respawn keeps the tyres' warmth)
	k.len = [ null, null, null, null ]; k.Tc = 0;
	sim.clutch = 1; sim.boost = 0;

}

// nitro (main.js nitroStep): engine torque x ( 1 + NOS_TQ ) while it flows
export const NOS_TQ = 0.45;

export function driveStep( sim, J, dt, inp ) {

	const v = sim.v, t = sim._t, spec = v.spec, AS = v.assist, world = v.world, S = sim.setup, P = sim.ws, k = sim.wk;
	const ARC = v.model === 'arcade', TY = ARC ? tyreArc : tyre;
	const id = sim.body.GetID(), bi = sim.bi;
	const up = t.up.set( 0, 1, 0 ).applyQuaternion( v.quat );
	const fwd = t.fwd.set( 0, 0, 1 ).applyQuaternion( v.quat );
	const left = t.left.set( 1, 0, 0 ).applyQuaternion( v.quat );
	const vF = v.vel.dot( fwd ), vL = v.vel.dot( left ), sp = Math.hypot( vF, vL );
	const W = v.wheels, R = spec.r || 0.31;

	// ---------- pedals (the same rules as the other models: the brake reverses at a standstill in auto / semi) ----------
	let throttle = inp.throttle, brake = inp.brake;
	if ( AS.box !== 'manual' ) {

		if ( v.gear === - 1 ) { throttle = inp.brake; brake = inp.throttle; }
		if ( v.gear >= 1 && inp.brake > 0.1 && inp.throttle < 0.1 && vF < 0.6 ) v.gear = - 1;
		else if ( v.gear === - 1 && inp.throttle > 0.1 && vF > - 0.6 ) v.gear = 1;

	}

	if ( inp.park ) { throttle = 0; brake = 1; }
	// a lift: the foot was down within the last half second and is off now. (It used to need both in one 120 Hz step,
	// which only a key does: a pad's trigger takes several steps to come up, so a pad driver never got the blow-off or the
	// pops.) These events only sound with the recorded engine; the engine voice hears the lift itself.
	if ( throttle > 0.5 ) { v.hiT = 0; v.lifted = false; v.boostHi = sim.boost; } else v.hiT = ( v.hiT ?? 9 ) + dt;
	if ( v.lifted === false && throttle < 0.15 ) {

		v.lifted = true;
		if ( v.hiT < 0.5 ) {

			if ( v.boostHi > 0.45 ) v.events.push( [ 'bov', v.boostHi ] );
			if ( v.rpm > 3600 ) v.popT = 0.5 + Math.random() * 0.8;

		}

	}

	if ( v.popT > 0 ) {

		v.popT -= dt;
		if ( throttle > 0.3 ) v.popT = 0;
		else if ( Math.random() < dt * 14 * ( v.popK || 1 ) ) v.events.push( [ 'pop', Math.min( 1, v.rpm / 6500 ) ] );

	}

	for ( const a in v.aids ) v.aids[ a ] *= 1 - Math.min( 1, dt * 3 ); // the HUD's aid lamps fade
	const hand = inp.handbrake;
	v.handT = hand ? Math.min( 1, v.handT + dt / 0.12 ) : Math.max( 0, v.handT - dt / 0.08 );
	v.escCut = 1; v.uCut = 1;

	// ---------- gearbox ----------
	v.shiftT = Math.max( 0, v.shiftT - dt );
	const GS = v.gearSet, FIN = S.final;
	const driven = spec.drive === 'fwd' ? [ 0, 1 ] : spec.drive === 'rwd' ? [ 2, 3 ] : [ 0, 1, 2, 3 ];
	if ( v.auto && v.shiftT <= 0 && v.gear >= 1 && k.clutch > 0.95 ) {

		v.sinceShift = ( v.sinceShift || 0 ) + dt;
		const roadRpm = Math.abs( vF ) / R * GS[ v.gear ] * FIN * RPM;
		const lowerRpm = v.gear > 1 ? roadRpm * GS[ v.gear - 1 ] / GS[ v.gear ] : Infinity;
		const upRpm = v.drift > 0.2 ? roadRpm : Math.max( roadRpm, v.rpm );
		const upAt = v.redline - 150 - ( 1 - throttle ) * 2600;
		if ( upRpm > upAt && v.gear < spec.gears.length && v.sinceShift > 0.5 ) { v.gear ++; v.shiftT = 0.12; v.sinceShift = 0; v.events.push( [ 'shift', 1 ] ); }
		else if ( v.gear > 1 && lowerRpm < v.redline - 1300 - ( 1 - throttle ) * 1800 && roadRpm < 2600 + throttle * 1500 && v.sinceShift > 0.4 ) { v.gear --; v.shiftT = 0.1; v.sinceShift = 0; v.events.push( [ 'shift', 1 ] ); }

	}

	if ( AS.box === 'semi' && v.shiftT <= 0 && v.gear > 1 ) {

		const roadRpm = Math.abs( vF ) / R * GS[ v.gear ] * FIN * RPM;
		if ( roadRpm < 1300 && roadRpm * GS[ v.gear - 1 ] / GS[ v.gear ] < v.redline - 1200 ) { v.gear --; v.shiftT = 0.1; v.events.push( [ 'shift', 1 ] ); }

	}

	const G = ( GS[ v.gear ] || 0 ) * FIN;
	// automatic clutch: out while shifting and under the handbrake (front / rear drive: the engine revs free and bites
	// when the handbrake is let go, a clutch kick)
	// and off the throttle below idle speed, so the car neither stalls nor creeps
	const wRoad = spec.drive === 'fwd' ? ( k.om[ 0 ] + k.om[ 1 ] ) / 2 : spec.drive === 'rwd' ? ( k.om[ 2 ] + k.om[ 3 ] ) / 2 : ( k.om[ 0 ] + k.om[ 1 ] + k.om[ 2 ] + k.om[ 3 ] ) / 4;
	const stall = throttle < 0.1 && Math.abs( wRoad * G ) < IDLE / RPM * 1.1;
	// the clutch pedal (11 Dec 2026, a player): held, the engine revs free; let go from high revs it bites hard (a clutch
	// kick). Automatic / sequential box at a standstill: brake and throttle together hold the car on the clutch with the revs
	// up (a launch); letting the brake go drops the clutch.
	const launch = AS.box !== 'manual' && v.gear >= 1 && Math.abs( vF ) < 1.5 && inp.brake > 0.3 && inp.throttle > 0.2;
	const pedal = !! inp.clutch || launch;
	if ( pedal ) v.kickRpm = v.rpm;
	const clutchIn = v.shiftT > 0 || hand && spec.drive !== 'awd' || v.gear === 0 || stall || pedal;
	// a pedal let go above 4 000 rpm engages in 0.06 s instead of 0.15 s: the kick
	const engage = ! pedal && ( v.kickRpm || 0 ) > 4000 && k.clutch < 0.98 ? 0.06 : 0.15;
	if ( k.clutch >= 0.98 ) v.kickRpm = 0;
	k.clutch = clutchIn ? Math.max( 0, k.clutch - dt / 0.06 ) : Math.min( 1, k.clutch + dt / engage );
	v.clutchPedal = pedal;
	if ( launch ) throttle = inp.throttle; // (the automatic would otherwise take the brake as a reason to reverse)
	sim.clutch = k.clutch;

	// turbo
	v.rpm = k.we * RPM;
	const want = spec.turbo && throttle > 0.25 && v.rpm > 2000 ? Math.min( 1, ( v.rpm - 2000 ) / 1800 ) * throttle : 0;
	sim.boost += ( want - sim.boost ) * Math.min( 1, dt * ( want > sim.boost ? 3.2 * v.rpm / 4000 : 5 ) );
	v.boost = sim.boost;

	// ---------- slide angle and drift state (HUD, skid marks, drift scores, the gearbox) ----------
	const sig = sp > 3 && vF > 0 ? Math.atan2( - vL, vF ) : 0;
	v.slideRate += ( ( sig - v.slide ) / dt - v.slideRate ) * Math.min( 1, dt * 30 );
	v.slide = sig;
	const a = Math.abs( sig );
	if ( sp > 7 && ( a > 0.16 || v.handT > 0.5 && a > 0.06 ) ) { if ( v.drift === 0 || Math.sign( sig ) !== v.driftDir && a > 0.25 ) v.driftDir = Math.sign( sig ); v.drift = Math.min( 1, v.drift + dt * 8 ); }
	else if ( a < 0.09 || sp < 5 ) { v.drift = Math.max( 0, v.drift - dt * 4 ); if ( v.drift === 0 ) v.driftDir = 0; }

	// ---------- driver aids ----------
	// traction control: ease the throttle while a driven tyre is past its peak slip
	const tcAt = DM.tc[ AS.tc ? 0 : 1 ];
	const spin = Math.max( 0, ...driven.map( i => W[ i ].contact ? k.kap[ i ] : 0 ) );
	// (without it a soft limit still keeps the wheels from spinning far past the road speed once the car is moving: a
	// tyre spinning three times too fast has no side grip left and the car just turns round; this way the throttle
	// sets how far the tail steps out, like an arcade antispin)
	// A tyre spinning far past its peak has almost no side grip left, so with the throttle held flat (a key is all or
	// nothing) the tail stayed out for good and the car could not be driven straight. So how much spin is allowed follows
	// what the driver asks for: steering held = a power slide, steering let go = the tyres bite again and the car straightens.
	const ask = Math.max( Math.abs( inp.steer ), v.handT, ARC && inp.analog !== false ? v.drift : 0 ); // arcade: a slide that is on stays on
	k.ask += clamp( ask - k.ask, - dt / 0.35, dt / 0.12 );
	const AC = ARC ? AM.cls[ spec.drive ] || AM.cls.rwd : null;
	const spinMax = ! ARC ? DM.spin : AC.spin + ( AC.donut - AC.spin ) * clamp( ( 11 - sp ) / 5, 0, 1 ) * clamp( ( Math.abs( inp.steer ) - 0.6 ) / 0.3, 0, 1 );
	const spinAt = ( DM.spinCalm + ( spinMax - DM.spinCalm ) * k.ask ) * Math.min( ...driven.map( i => W[ i ].mu || 1 ) ); // earlier on a slippery surface
	// the wheelspin button (11 Dec 2026, a player: "a button for wheelspin, otherwise grippy traction control"): while held,
	// neither traction control nor the soft wheelspin limit touches the throttle
	v.spinFree = !! inp.spin;
	const tcT = inp.spin ? 1 : v.gear > 0 && AS.tc && spin > tcAt ? clamp( 1 - ( spin - tcAt ) * 6, 0.15, 1 )
		: v.gear > 0 && ! AS.tc && spin > spinAt && vF > 4 ? clamp( 1 - ( spin / spinAt - 1 ) * 0.9, 0.08, 1 ) : 1;
	k.tcK += clamp( tcT - k.tcK, - dt * 20, dt * 5 );
	let fwdIn = throttle * ( spec.turbo ? 0.7 + 0.3 * sim.boost : 1 ) * k.tcK;
	if ( AS.tc && k.tcK < 0.95 ) v.aids.tc = 1;
	let brakeIn = brake;
	if ( AS.box !== 'manual' && throttle < 0.05 && Math.abs( vF ) < 0.4 && v.gear !== 0 ) brakeIn = Math.max( brakeIn, 0.25 );
	v.throttle = throttle;

	// ---------- steering (speed-sensitive steering profile) ----------
	{

		let s = clamp( inp.steer, - 1, 1 );
		const hsK = clamp( ( Math.abs( vF ) * 3.6 - AM.hsKmh[ 0 ] ) / ( AM.hsKmh[ 1 ] - AM.hsKmh[ 0 ] ), 0, 1 );
		if ( ARC && hsK > 0 && inp.analog !== false && ! inp.wheel ) s = Math.sign( s ) * Math.abs( s ) ** ( 1 + AM.hsExpo * hsK );
		// where the front axle is going, relative to the nose (+ = to the left)
		const ra = t.a.copy( fwd ).multiplyScalar( spec.axle[ 0 ] );
		const vf = t.b.crossVectors( v.angVel, ra ).add( v.vel );
		const thF = Math.atan2( vf.dot( left ), Math.max( vf.dot( fwd ), 3 ) );
		let delta = s * sim.lock * ( ARC ? lerpTable( AM.steerKmh, AM.steerK, Math.abs( vF ) * 3.6 ) : lerpTable( DM.steerKmh, DM.steerK, Math.abs( vF ) * 3.6 ) );
		// caster: with the wheel let go the front wheels turn to where the car is actually going, as a real car's do. In a
		// slide that is the counter-steer; without it a car sliding with the wheels held straight kept pulling into the turn
		// for as long as the throttle was down (keyboard: it could not be driven straight again). Not in plain cornering
		// (the first 2 degrees of body slip are left alone), and less the more steering the driver holds.
		const beta = vF > 3 ? Math.atan2( vL, vF ) : 0;
		// The arcade model has none of it (Martin, 7 Dec 2026: the wheel turned against him by itself in a power slide; he
		// wants full control): there the front wheels point where the stick says.
		if ( ! ARC ) delta += ( 1 - Math.abs( s ) ) * Math.sign( beta ) * Math.max( 0, Math.abs( beta ) - 0.035 ) * clamp( ( vF - 4 ) / 5, 0, 1 );
		// the slip-angle limit: the wheels never turn much past what the front tyres can use, either side of where the
		// axle is going. In a slide that is the counter-steer: stick centred, the wheels follow the road by themselves.
		const fz = ( W[ 0 ].Fz + W[ 1 ].Fz ) / 2 || spec.mass * 9.81 * P.front / 2;
		const peak = ( DM.slipA + DM.slipK * fz / 1000 ) * Math.PI / 180;
		const win = ARC ? peak * AM.win + AM.winAdd : peak * 1.5 + ( AS.steer ? 0.03 : 0.07 );
		const kk = ARC ? 0 : clamp( ( vF - 4 ) / 5, 0, 1 ); // arcade: no slip-angle limit, the driver counter-steers himself
		if ( kk > 0 ) delta += ( clamp( delta, thF - win, thF + win ) - delta ) * kk;
		delta = clamp( delta, - sim.lock, sim.lock );
		const rate = 2.6 + ( Math.abs( delta ) < Math.abs( v.steer ) ? 1.6 : 0 ); // rad/s, back to the middle faster
		v.steer += clamp( delta - v.steer, - rate * dt, rate * dt );

	}

	sim.ctl.SetDriverInput( 0, clamp( - v.steer / sim.lock, - 1, 1 ), 0, 0 );
	sim.box.Set( 0, 0 ); // Jolt's own engine stays out of it

	// ---------- the ground under each wheel ----------
	const Y = t.Y, yawQ = t.q2.setFromAxisAngle( Y, v.yaw );
	let onGround = 0;
	for ( let i = 0; i < 4; i ++ ) {

		const w = W[ i ];
		const m = t.a.copy( w.local ).applyQuaternion( v.quat ).add( v.pos );
		w.surf = world.surface( m.x, m.z );
		const gy = sim.tyreGround( m, fwd, left );
		const n = world.groundNormal( m.x, m.z, m.y, t.n );
		t.q.setFromUnitVectors( Y, n ).multiply( yawQ );
		sim.tr.Set( m.x - n.x * 0.1, gy - n.y * 0.1, m.z - n.z * 0.1 );
		sim.tq.Set( t.q.x, t.q.y, t.q.z, t.q.w );
		bi.SetPositionAndRotation( sim.pads[ i ].GetID(), sim.tr, sim.tq, J.EActivation_DontActivate );
		w.mu = GRIP[ w.surf ] ?? GRIP[ 0 ];
		if ( w.contact ) {

			onGround ++;
			const d = DRAG[ w.surf ];
			if ( d && Math.abs( vF ) > 0.3 ) { const F = Math.min( Math.abs( vF ) * 400, spec.mass * 9.81 / 4 * d ) * Math.sign( vF ); sim.tv.Set( - fwd.x * F, - fwd.y * F, - fwd.z * F ); bi.AddForce( id, sim.tv, J.EActivation_Activate ); }

		}

	}

	// anti-roll bars (ours, only with both wheels of the axle down)
	for ( const [ ax, kb ] of [ [ 0, P.arbF ], [ 2, P.arbR ] ] ) {

		const A = W[ ax ], B = W[ ax + 1 ];
		if ( ! A.contact || ! B.contact ) continue;
		const d = clamp( ( B.len - A.len ) * kb, - 6000, 6000 );
		for ( const [ wh, f ] of [ [ A, d ], [ B, - d ] ] ) {

			const pt = t.a.copy( wh.local ).applyQuaternion( v.quat ).add( v.pos );
			sim.tv.Set( up.x * f, up.y * f, up.z * f ); sim.tr.Set( pt.x, pt.y, pt.z );
			bi.AddForce( id, sim.tv, sim.tr, J.EActivation_Activate );

		}

	}

	// two-stage dampers and bump stops (ours, on top of Jolt's plain linear damper): Jolt damps every wheel with c * v;
	// here the difference to a digressive damper that is firmer in rebound is added, and in the last few centimetres of
	// travel a progressive rubber stop takes over before the hard end of travel
	for ( let i = 0; i < 4; i ++ ) {

		const w = W[ i ];
		const prev = k.len[ i ];
		k.len[ i ] = w.contact ? w.len : null;
		if ( ! w.contact ) continue;
		let f = 0;
		if ( prev !== null ) {

			const vs = clamp( ( w.len - prev ) / dt, - 3, 3 ); // + = extending
			const m = spec.mass * ( i < 2 ? P.front : 1 - P.front ) / 2, cLin = 2 * P.damp * m * 2 * Math.PI * ( i < 2 ? P.freqF : P.freqR );
			const st = vs > 0 ? DM.reb : DM.bump, av = Math.abs( vs );
			const want = cLin * ( av < DM.knee ? st[ 0 ] * av : st[ 0 ] * DM.knee + st[ 1 ] * ( av - DM.knee ) );
			f += clamp( cLin * av - want, - 3000, 3000 ) * Math.sign( vs ); // + = pushes the body up

		}

		if ( w.len < DM.stopLen ) f += DM.stopK * spec.mass * ( DM.stopLen - w.len ) * ( 1 + ( DM.stopLen - w.len ) / 0.02 );
		if ( f === 0 ) continue;
		const pt = t.a.copy( w.local ).applyQuaternion( v.quat ).add( v.pos );
		sim.tv.Set( up.x * f, up.y * f, up.z * f ); sim.tr.Set( pt.x, pt.y, pt.z );
		bi.AddForce( id, sim.tv, sim.tr, J.EActivation_Activate );

	}

	// camber with body roll: the wheels on the side the body leans to tip out at the top, the others in; a tyre far from
	// its best camber has a little less grip (a car leaning hard on its bump stops pushes wide a touch more)
	const rollDeg = Math.asin( clamp( left.y, - 1, 1 ) ) * 180 / Math.PI; // + = the left side up

	// ---------- tyres and driveline ----------
	// per wheel: where it touches, which way it rolls, how fast the road passes under it
	const C = sim._wc || ( sim._wc = [ 0, 1, 2, 3 ].map( () => ( { on: false, vx: 0, vy: 0, Fz: 0, lx: 0, ly: 0, lz: 0, sx: 0, sy: 0, sz: 0, mus: 0, muk: 0, sys: 0, sxs: 0, Fx: 0, Fy: 0 } ) ) );
	for ( let i = 0; i < 4; i ++ ) {

		const w = W[ i ], c = C[ i ], j = sim.jw[ i ];
		c.on = !! w.cp && j.HasContact(); c.Fx = 0; c.Fy = 0; // (w.contact may still be the other model's, from before a switch)
		if ( ! c.on ) { w.Fz = 0; continue; }
		const lo = j.GetContactLongitudinal(); c.lx = lo.GetX(); c.ly = lo.GetY(); c.lz = lo.GetZ();
		const n = j.GetContactNormal(), nx = n.GetX(), ny = n.GetY(), nz = n.GetZ();
		c.sx = ny * c.lz - nz * c.ly; c.sy = nz * c.lx - nx * c.lz; c.sz = nx * c.ly - ny * c.lx; // to the wheel's left
		const p = w.cp, rx = p.x - v.pos.x, ry = p.y - v.pos.y, rz = p.z - v.pos.z, o = v.angVel;
		const cx = v.vel.x + o.y * rz - o.z * ry, cy = v.vel.y + o.z * rx - o.x * rz, cz = v.vel.z + o.x * ry - o.y * rx;
		c.vx = cx * c.lx + cy * c.ly + cz * c.lz; c.vy = cx * c.sx + cy * c.sy + cz * c.sz;
		c.Fz = w.Fz = Math.max( 0, j.GetSuspensionLambda() / dt );
		const load = Math.pow( ( c.Fz + DM.loadOff ) / DM.loadOff, DM.loadPow );
		const pair = ( DM.hard[ w.surf ] ? P.cls.mu : P.cls.loose )[ i < 2 ? 0 : 1 ];
		const gam = DM.camber0 + DM.camberRoll * Math.abs( rollDeg ) * ( ( i % 2 === 1 ) === ( rollDeg > 0 ) ? 1 : - 1 ); // (wheels 0 and 2 are on the left)
		const camK = Math.max( DM.camberMin, 1 - DM.camberK * Math.max( 0, Math.abs( gam - DM.camberOpt ) - DM.camberFree ) ** 2 );
		c.mus = P.cls.mu[ i < 2 ? 0 : 1 ][ 0 ] * P.grip * w.mu * load * tyreTempGrip( k.temp[ i ] ) * camK;
		c.muk = c.mus * ( w.surf % 6 === 0 ? DM.mud : pair[ 1 ] / pair[ 0 ] );
		c.sys = Math.tan( ( DM.slipA + DM.slipK * c.Fz / 1000 ) * 1.5 * Math.PI / 180 );
		if ( ARC ) {

			c.sys = Math.tan( ( AM.slipA + AM.slipK * c.Fz / 1000 ) * Math.PI / 180 );
			if ( w.surf % 6 !== 0 ) c.muk = c.mus * AM.slideMu;
			c.hk = i > 1 ? ( 1 - ( 1 - AM.handGrip ) * v.handT ) * ( 1 - AM.powerLoss * fwdIn * ( AC.power + AC.ask * k.ask ) ) * AC.rear : 1;

		}

		c.sxs = c.sys / P.cls.lonStiff;
		// the side slip builds up over a short rolling distance (relaxation)
		const ta = c.vy / Math.max( Math.abs( c.vx ), 1.5 );
		k.al[ i ] += ( ta - k.al[ i ] ) * Math.min( 1, ( Math.abs( c.vx ) + 2 ) * dt / DM.relax );

	}

	const h = dt / SUB, Ie = DM.engineI, Iw = DM.wheelI;
	const absAt = DM.abs[ AS.abs ? 0 : 1 ];
	const lonK = P.cls.lon;
	const idleW = IDLE / RPM, limW = spec.limit / RPM;
	const Td = [ 0, 0, 0, 0 ];
	let absOn = 0;
	for ( let s = 0; s < SUB; s ++ ) {

		// engine
		const rpm = k.we * RPM;
		let Te = rpm >= spec.limit ? 0 : curveTorque( spec.curve, rpm ) * S.power / 100 * fwdIn * ( 1 + NOS_TQ * ( inp.nitro || 0 ) );
		Te -= P.peak * ( 0.05 + 0.11 * rpm / spec.limit ) * ( 1 - fwdIn ); // engine braking
		if ( k.we < idleW ) Te += ( idleW - k.we ) * 4 + P.peak * 0.1; // the idle control
		// clutch: carries torque up to its capacity and slips to keep the engine above idle (pulling away, a stall)
		const mF = ( k.om[ 0 ] + k.om[ 1 ] ) / 2, mR = ( k.om[ 2 ] + k.om[ 3 ] ) / 2;
		const wOut = spec.drive === 'awd' && v.handT > 0 ? mF : P.share * mF + ( 1 - P.share ) * mR;
		let Tc = 0;
		if ( G !== 0 && k.clutch > 0 ) {

			// (pulling away on the throttle it bites higher up, where the engine has torque)
			const bite = idleW * 0.85 + fwdIn * Math.min( 2400 / RPM, Math.abs( G ) > 0 ? 3200 / RPM : 0 );
			const cap = P.peak * S.power / 100 * 1.7 * k.clutch * clamp( ( k.we - bite ) / ( idleW * 0.5 ), 0, 1 );
			const Kc = 0.5 / ( h * ( 1 / Ie + G * G / ( Iw * driven.length ) ) );
			Tc = clamp( ( k.we - wOut * G ) * Kc, - cap, cap );

		}

		k.Tc = Tc;

		k.we = Math.min( limW * 1.02, Math.max( idleW * 0.6, k.we + ( Te - Tc ) / Ie * h ) );
		// differentials: half each side, and a lock that carries torque towards the slower wheel
		const Tout = Tc * G * 0.88; // driveline losses
		const awdHand = spec.drive === 'awd' && v.handT > 0; // the handbrake opens the centre coupling: front drive only, the rear wheels can lock
		Td[ 0 ] = Td[ 1 ] = Td[ 2 ] = Td[ 3 ] = 0;
		// (four-wheel drive on the overrun: the centre coupling shares engine braking evenly, or lifting off mid-corner
		// would brake the rear axle alone and turn the car round)
		const shF = spec.drive === 'awd' && Tout * G < 0 ? 0.5 : P.share;
		for ( const [ ax, sh ] of awdHand ? [ [ 0, 1 ] ] : [ [ 0, shF ], [ 2, 1 - shF ] ] ) {

			if ( sh <= 0 ) continue;
			const Ta = Tout * sh;
			const L = ax ? P.lsdR : P.lsdF, cap = L[ 0 ] + ( Ta * Math.sign( G || 1 ) >= 0 ? L[ 1 ] : L[ 2 ] ) * Math.abs( Ta );
			const lockT = clamp( ( k.om[ ax ] - k.om[ ax + 1 ] ) * 0.25 * Iw / h, - cap, cap );
			Td[ ax ] = Ta / 2 - lockT; Td[ ax + 1 ] = Ta / 2 + lockT;

		}

		if ( spec.drive === 'awd' && ! awdHand ) {

			// centre coupling: keeps the two axles turning together up to a share of the torque
			const cap = 120 + 0.5 * Math.abs( Tout );
			const cT = clamp( ( mF - mR ) * 0.25 * Iw / h, - cap, cap );
			Td[ 0 ] -= cT / 2; Td[ 1 ] -= cT / 2; Td[ 2 ] += cT / 2; Td[ 3 ] += cT / 2;

		}

		// wheels
		for ( let i = 0; i < 4; i ++ ) {

			const c = C[ i ];
			let om = k.om[ i ], Fx = 0, Fy = 0, g = 0;
			const vref = Math.max( Math.abs( c.vx ), 1.5 );
			if ( c.on && c.Fz > 1 ) {

				const kap = ( om * R - c.vx ) / vref;
				[ Fx, Fy ] = TY( c, kap, k.al[ i ], lonK );
				g = Math.abs( kap ) > 1e-4 ? Math.max( 0, Fx / kap ) * R * R / vref : c.Fz * 3 * c.mus / c.sxs * R * R / vref; // d( Fx R ) / d( omega ), secant
				k.kap[ i ] = kap;

			} else k.kap[ i ] = 0;

			// brakes: ABS lets a locking wheel go; the handbrake holds the rear wheels
			let Tb = ( i < 2 ? P.brakeF : P.brakeR ) * brakeIn;
			if ( c.on && Tb > 0 && Math.abs( c.vx ) > 2.8 ) {

				const lock = - k.kap[ i ] * Math.sign( c.vx );
				if ( AS.abs && ! ( i > 1 && v.handT > 0 ) ) { k.absK[ i ] += clamp( ( lock > absAt ? 0.1 : 1 ) - k.absK[ i ], - h * 40, h * 12 ); Tb *= k.absK[ i ]; if ( k.absK[ i ] < 0.9 ) absOn = 1; }

			} else k.absK[ i ] = 1;

			if ( i > 1 && AS.brake && Math.abs( inp.steer ) > 0.3 ) Tb *= 0.75; // braking aid: less rear brake while steering
			if ( i > 1 ) Tb += P.hand * v.handT * ( ARC ? AM.handTorque : 1 );
			// the tyre's pull on the wheel is solved implicitly (it is far too stiff for a plain step)
			const den = 1 + h / Iw * g;
			let om1 = ( om + h / Iw * ( Td[ i ] - Fx * R + g * om ) ) / den;
			const dB = Tb * h / ( Iw * den );
			om1 = Math.abs( om1 ) <= dB ? 0 : om1 - Math.sign( om1 ) * dB;
			if ( c.on && c.Fz > 1 ) {

				[ Fx, Fy ] = TY( c, ( om1 * R - c.vx ) / vref, k.al[ i ], lonK );
				c.Fx += Fx / SUB; c.Fy += Fy / SUB;

			}

			k.om[ i ] = om1;

		}

	}

	if ( absOn ) v.aids.abs = 1;
	v.rpm = k.we * RPM;
	// how hard the engine works (0 free revving or coasting, 1 full torque through the clutch): the engine sound's load
	const ld = clamp( k.Tc / ( P.peak * S.power / 100 ), 0, 1 );
	v.load = ( v.load || 0 ) + ( ld - ( v.load || 0 ) ) * Math.min( 1, dt * 10 );

	// the tyre forces onto the body, near the roll centre (the car leans but does not trip over its own grip)
	for ( let i = 0; i < 4; i ++ ) {

		const c = C[ i ], w = W[ i ];
		sim.jw[ i ].SetAngularVelocity( k.om[ i ] );
		// tyre temperature: heat from the power the slip turns into heat, cooling towards a running temperature
		const heat = c.on ? Math.abs( c.Fx * ( k.om[ i ] * R - c.vx ) ) + Math.abs( c.Fy * c.vy ) : 0;
		const tRest = DM.tAir + DM.tRun * Math.min( 1, Math.abs( k.om[ i ] * R ) / 20 );
		k.temp[ i ] += ( heat / DM.tHeat - ( k.temp[ i ] - tRest ) * ( DM.tCool + DM.tCoolV * sp ) ) * dt;
		w.temp = k.temp[ i ];
		if ( ! c.on ) continue;
		// never more than would stop the slip within two steps (a parked car stays parked, nothing rings)
		const m = c.Fz / 9.81, capY = 0.5 * m * Math.abs( c.vy ) / dt, capX = 0.5 * m * Math.abs( k.om[ i ] * R - c.vx ) / dt + Math.abs( Td[ i ] ) / R;
		const Fx = clamp( c.Fx, - capX, capX ), Fy = clamp( c.Fy, - capY, capY );
		const roll = - DM.rr * c.Fz * clamp( c.vx / 0.5, - 1, 1 );
		const pt = t.a.set( w.local.x, - 0.25, w.local.z ).applyQuaternion( v.quat ).add( v.pos );
		sim.tv.Set( c.lx * ( Fx + roll ) + c.sx * Fy, c.ly * ( Fx + roll ) + c.sy * Fy, c.lz * ( Fx + roll ) + c.sz * Fy );
		sim.tr.Set( pt.x, pt.y, pt.z );
		bi.AddForce( id, sim.tv, sim.tr, J.EActivation_Activate );
		w.Fx = Fx; w.Fy = Fy;

	}

	// aero drag
	const sp3 = v.vel.length(), kd = - ( spec.cda || 0.4 ) * sp3;
	sim.tv.Set( v.vel.x * kd, v.vel.y * kd, v.vel.z * kd );
	bi.AddForce( id, sim.tv, J.EActivation_Activate );

	// the arcade model's drift layer
	if ( ARC && onGround >= 3 && vF > 5 ) {

		const act = Math.min( 1, a / 0.12 ), m = spec.mass, hk = inp.analog === false ? 1 : AM.stickHold;
		let T = - Iy0( v ) * AM.rateD * hk * v.slideRate * act;
		const st = clamp( inp.steer, - 1, 1 );
		T += Iy0( v ) * AM.steerYaw * st * act * ( 0.4 + 0.6 * fwdIn ) * clamp( 1 - a / 1.2, 0, 1 );
		T -= Iy0( v ) * AM.straight * hk * sig * ( 1 - Math.abs( st ) ) ** 2 * ( inp.analog === false ? 1 : 1 - fwdIn ) * act;
		// stick or touch slider: only off the throttle, on it the slide holds (Martin, 7 Dec 2026: let go of the handbrake and
		// press the throttle, the car must stay in the power slide). Keys are all-or-nothing, the throttle is always flat:
		// there the slide still winds back with the key let go, or the car could not be got straight (5 Dec 2026).
		if ( a > AM.capA ) T -= Iy0( v ) * AM.capK * hk * ( a - AM.capA ) * Math.sign( sig );
		sim.tv.Set( up.x * T, up.y * T, up.z * T ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );
		const kc = AM.carry * hk * ( 0.3 + 0.7 * fwdIn ) * act;
		const Fl = clamp( - m * kc * vL, - m * AM.carryMax * hk, m * AM.carryMax * hk ), Fp = m * AM.push * fwdIn * act * ( v.gear > 0 ? 1 : 0 );
		sim.tv.Set( left.x * Fl + fwd.x * Fp, left.y * Fl + fwd.y * Fp, left.z * Fl + fwd.z * Fp );
		bi.AddForce( id, sim.tv, J.EActivation_Activate );

	}

	// the arcade model at speed: yaw beyond what the front wheels ask for is damped while the car is not sliding (see AM.hsDamp)
	if ( ARC && onGround >= 3 && vF > 15 && v.handT === 0 ) {

		const k2 = clamp( ( vF * 3.6 - AM.hsKmh[ 0 ] ) / ( AM.hsKmh[ 1 ] - AM.hsKmh[ 0 ] ), 0, 1 ) * clamp( 1 - ( a - 0.05 ) / 0.07, 0, 1 );
		if ( k2 > 0 ) {

			const r = v.angVel.dot( up ), L = spec.axle[ 0 ] - spec.axle[ 1 ];
			const rt = vF * Math.tan( v.steer ) / L; // the yaw rate the wheels ask for (sign as the body's: + = to the left)
			const ex = r - clamp( r, Math.min( 0, rt ), Math.max( 0, rt ) );
			if ( ex ) { const T = - Iy0( v ) * AM.hsDamp * ex * k2; sim.tv.Set( up.x * T, up.y * T, up.z * T ); bi.AddTorque( id, sim.tv, J.EActivation_Activate ); }

		}

	}

	// stability control ("antispin"): damps the turn of a slide, more at the higher level
	const Iy = v.inertia.y;
	if ( AS.esc && onGround >= 2 && vF > 6 && v.handT === 0 && a > 0.05 ) {

		const T = - Iy * AS.esc * ( 1.1 * v.slideRate + 1.4 * sig ) * Math.min( 1, a / 0.1 );
		sim.tv.Set( up.x * T, up.y * T, up.z * T ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );
		if ( a > 0.1 ) v.aids.esc = 1;

	}

	// roll: damped, and held past ~11 deg
	if ( onGround ) {

		const roll = Math.asin( clamp( left.y, - 1, 1 ) ), lim = 0.2;
		const Ix = spec.mass / 12 * ( 1.78 * 1.78 + 1.25 * 1.25 ) * 1.1, rr = v.angVel.dot( fwd );
		const T = Ix * ( ( Math.abs( roll ) > lim ? 20 * ( Math.abs( roll ) - lim ) * Math.sign( roll ) : 0 ) - 4 * rr );
		sim.tv.Set( fwd.x * T, fwd.y * T, fwd.z * T ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );

	} else if ( ! v.rightOn ) {

		// in the air: ease the car level so jumps land on the wheels
		// (over the ski jump's landing hill the car is eased parallel to the hill under it instead, as a jumper lands)
		const au = v.world.airUp ? v.world.airUp( v.pos.x, v.pos.z ) : null;
		const lev = t.b.crossVectors( up, au || Y ).multiplyScalar( Iy * ( au ? au.k : 1.6 ) );
		lev.add( t.a.copy( v.angVel ).addScaledVector( up, - v.angVel.dot( up ) ).multiplyScalar( - Iy * 0.5 ) );
		// the driver's say in the air: the stick turns the car a little; the throttle spins the driven wheels up and their
		// reaction lifts the nose, the brake stops them and the nose drops (both against the levelling above)
		const s = clamp( inp.steer, - 1, 1 ), pitch = ( inp.brake - inp.throttle ) * DM.airPitch;
		lev.addScaledVector( up, Iy * DM.airYaw * s ).addScaledVector( left, Iy * pitch );
		sim.tv.Set( lev.x, lev.y, lev.z ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );

	}

	// ---------- back onto the wheels (Martin, 9 Dec 2026: a car on its side stayed on its side) ----------
	// A car lying on its side or roof, nearly still, for RIGHT.wait s rolls back onto its wheels by itself: a torque turns
	// the body's up towards the sky along the shortest way (over the side when it is on the roof) at a calm rate, a light
	// lift takes the edge's grip off the road, and the suspension takes it at the end. The driver loses nothing but time.
	{

		const tilt = Math.acos( clamp( up.y, - 1, 1 ) ), m = spec.mass;
		if ( ! v.rightOn ) {

			const still = v.vel.length() < RIGHT.still && v.angVel.length() < 1.5;
			v.rightT = tilt > RIGHT.tilt && onGround <= 2 && still ? ( v.rightT || 0 ) + dt : Math.max( 0, ( v.rightT || 0 ) - 2 * dt ); // a rocking car keeps counting
			if ( v.rightT > RIGHT.wait ) { v.rightOn = true; v.rightAge = 0; v.rightT = 0; }

		}
		if ( v.rightOn ) {

			v.rightAge += dt;
			if ( tilt < 0.22 || v.rightAge > 4 ) v.rightOn = false;
			else {

				// the axis: up turned towards the sky; on the roof (no clear way) over the side it leans to
				const ax = t.a.crossVectors( up, Y );
				if ( ax.length() < 0.35 ) ax.copy( fwd ).multiplyScalar( left.y >= 0 ? - 1 : 1 );
				ax.normalize();
				const L = spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8;
				const Ix = m / 12 * ( 1.78 * 1.78 + 1.25 * 1.25 ) * 1.1, Ip = m / 12 * ( L * L + 1.25 * 1.25 ) * 1.1, Iz = Iy0( v );
				const cf = ax.dot( fwd ), cl = ax.dot( left ), cu = ax.dot( up );
				const I = Ix * cf * cf + Ip * cl * cl + Iz * cu * cu;
				const ease = Math.min( 1, v.rightAge / 0.35 ); // no jolt at the start
				const wDes = Math.min( RIGHT.rate, 2.6 * tilt ) * ease, wA = v.angVel.dot( ax );
				// gravity's pull against the turn (the centre of mass climbs over the edge) is fed forward
				const Tg = m * 9.81 * 0.55 * Math.sin( Math.min( tilt, Math.PI / 2 ) ) * ease;
				const T = clamp( I * ( wDes - wA ) / 0.12 + Tg, - m * 9.81 * 1.6, m * 9.81 * 1.6 );
				// and every other turn damped, so it rolls in one plane
				const off = t.b.copy( v.angVel ).addScaledVector( ax, - wA ).multiplyScalar( - Iz * 5 );
				off.addScaledVector( ax, T );
				sim.tv.Set( off.x, off.y, off.z ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );
				const Fy = m * 9.81 * RIGHT.lift * clamp( ( tilt - 0.35 ) / 0.5, 0, 1 ) * ease;
				const Fh = - m * 2; // and it does not slide away
				sim.tv.Set( v.vel.x * Fh, Fy, v.vel.z * Fh ); bi.AddForce( id, sim.tv, J.EActivation_Activate );

			}

		}

	}

	// ---------- wheelie (spec.wheelie: the Hemi 'Cuda, Martin 9 Dec 2026) ----------
	// Flat out off the line in first or second the nose comes up and the front wheels leave the road, as a drag-strip Hemi
	// does. Our own lift, not Jolt's: a road car's tyres cannot lift the nose by themselves. It holds the body at a pitch
	// (PD on the angle with the weight on the front axle as feed-forward), the higher the harder the rear tyres pull; it fades
	// with speed (gone by 95 km/h), drops at every shift (the clutch is out) and never pushes the nose down.
	if ( spec.wheelie ) {

		const rearOn = W[ 2 ].contact && W[ 3 ].contact, kmh = vF * 3.6;
		const go = rearOn && v.gear >= 1 && v.gear <= 2 && throttle > 0.9 && k.clutch > 0.9 && ! hand && vF > - 0.5 && kmh < 95;
		const fade = clamp( ( 95 - kmh ) / 45, 0, 1 ) * k.tcK;
		v.wheelieK = go ? Math.min( fade, ( v.wheelieK || 0 ) + dt / 0.35 ) : Math.max( 0, ( v.wheelieK || 0 ) - dt / 0.3 );
		if ( v.wheelieK > 0 ) {

			const L = spec.axle[ 0 ] - spec.axle[ 1 ], m = spec.mass;
			const Ip = m / 12 * ( 4.6 * 4.6 + 1.3 * 1.3 );
			const pitch = Math.asin( clamp( fwd.y, - 1, 1 ) ), rate = - v.angVel.dot( left ); // + = nose up
			const aim = 0.13 * spec.wheelie * v.wheelieK; // ~0.35 m of air under the front tyres at the top
			const ff = m * 9.81 * - spec.axle[ 1 ] * Math.cos( pitch ) * 0.85 * v.wheelieK * ( pitch < aim ? 1 : 0.6 );
			const T = Math.max( 0, ff + Ip * ( 55 * ( aim - pitch ) - 11 * rate ) );
			sim.tv.Set( - left.x * T, - left.y * T, - left.z * T ); bi.AddTorque( id, sim.tv, J.EActivation_Activate );
			v.wheelieUp = ! W[ 0 ].contact && ! W[ 1 ].contact;

		} else v.wheelieUp = false;

	}

	// ---------- step ----------
	sim.jolt.Step( dt, 1 );
	sim.read();
	for ( let i = 0; i < 4; i ++ ) {

		const w = W[ i ], j = sim.jw[ i ], c = C[ i ];
		w.contact = j.HasContact();
		w.len = j.GetSuspensionLength() - sim.droop;
		w.comp = v.rest - w.len;
		w.omega = k.om[ i ];
		if ( ! w.contact ) { w.slide = 0; w.rho = 0; w.kappa = 0; w.alpha = 0; continue; }
		const p = j.GetContactPosition();
		w.cp = ( w.cp || new t.a.constructor() ).set( p.GetX(), p.GetY(), p.GetZ() );
		w.kappa = clamp( k.kap[ i ], - 1.5, 1.5 ); w.alpha = Math.atan( k.al[ i ] );
		const rho = c.sys ? Math.hypot( w.kappa / c.sxs, k.al[ i ] / c.sys ) : 0;
		w.slide = Math.min( 1, Math.max( 0, rho - 1.15 ) * 0.5 );
		w.rho = rho; // 1 = the whole print slides (tyre marks)

	}

	const px = v.pos.x, py = v.pos.y, pz = v.pos.z, vx = v.vel.x, vy = v.vel.y, vz = v.vel.z;
	v.collide();
	if ( px !== v.pos.x || py !== v.pos.y || pz !== v.pos.z || vx !== v.vel.x || vy !== v.vel.y || vz !== v.vel.z ) sim.write();

}

const Iy0 = v => v.inertia.y;

// The arcade tyre: rises to its peak a little later than the brush tyre, keeps 94 % past it, side grip first when the
// friction budget runs out, and a spinning or locked tyre keeps part of its side grip (the throttle sets the slide).
function tyreArc( c, kap, tanA, lonK ) {

	const ex = kap / c.sxs, ey = tanA / c.sys, mu = c.mus * c.hk * AM.grip, slideK = c.muk / c.mus;
	const sat = e => { const q = Math.abs( e ); return q < 1 ? q * ( 1.5 - 0.5 * q * q ) : 1 - ( 1 - slideK ) * Math.min( 1, ( q - 1 ) / 1.5 ); };
	let Fy = - Math.sign( ey ) * c.Fz * mu * sat( ey );
	let Fx = Math.sign( ex ) * c.Fz * c.mus * sat( ex ) * lonK;
	Fy *= 1 - ( 1 - AM.spinKeep ) * Math.min( 1, Math.max( 0, Math.abs( ex ) - 1 ) / AM.spinWide );
	const lim = c.Fz * c.mus;
	if ( Math.hypot( Fx, Fy ) > lim ) {

		const fy = Math.min( Math.abs( Fy ), lim * 0.97 ); Fy = Math.sign( Fy ) * fy;
		const fx = Math.sqrt( lim * lim - fy * fy ); Fx = clamp( Fx, - fx, fx );

	}

	return [ Fx, Fy ];

}

// One tyre: a brush model with a static and a sliding friction value. psi = how far the slip is towards letting go
// (1 = the whole contact patch slides). Below that part of the patch still holds (static friction) and part slides.
function tyre( c, kap, tanA, lonK ) {

	const ex = kap / c.sxs, ey = tanA / c.sys, psi = Math.hypot( ex, ey );
	if ( psi < 1e-6 ) return [ 0, 0 ];
	const F = c.Fz * ( psi < 1 ? c.mus * 3 * psi * ( 1 - psi ) * ( 1 - psi ) + c.muk * psi * psi * ( 3 - 2 * psi ) : c.muk );
	let dx = ex / psi, dy = ey / psi;
	if ( psi > 1 ) {

		// all of it sliding: the force points against the sliding itself
		const sl = Math.hypot( kap, tanA ), wgt = Math.min( 1, psi - 1 );
		dx += ( kap / sl - dx ) * wgt; dy += ( tanA / sl - dy ) * wgt;
		const n = Math.hypot( dx, dy ); dx /= n; dy /= n;

	}

	return [ F * dx * lonK, - F * dy ];

}
