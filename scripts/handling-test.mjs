// Handling acceptance test (DiRT 2/3 style model with driver aids): runs every car on a flat asphalt plane with the
// game's keyboard input model, under the three aid presets. node scripts/handling-test.mjs  (exits 1 on a miss)
import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../src/vehicle.js';
// PHYS=jolt runs the same targets on the Jolt simulation (with the classic handling layer on top)
const JOLT = process.env.PHYS === 'jolt' ? await import( '../src/jolt-vehicle.js' ) : null;
if ( JOLT ) await JOLT.loadJolt();
let SIM = null;
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60;
const mk = ( id, aid ) => { const v = new Vehicle( world ); if ( JOLT ) { SIM ||= new JOLT.JoltSim( v ); SIM.v = v; SIM.built = null; v.sim = SIM; v.physics = 'jolt'; } v.setSpec( CAR_SPECS.find( c => c.id === id ) ); v.setAssist( { ...aid, box: 'auto' } ); v.place( 0, 0, 0 ); for ( let i = 0; i < 60; i ++ ) v.update( DT, { throttle: 0, brake: 0, steer: 0, handbrake: false } ); return v; };
const kb = ( c, gas, brk, steer ) => { const rate = ( a, t, u, d ) => a + Math.max( - d * DT, Math.min( u * DT, t - a ) ); c.throttle = rate( c.throttle, gas, 4, 8 ); c.brake = rate( c.brake, brk, 5, 10 ); c.steer = rate( c.steer, steer, Math.sign( steer ) && Math.sign( steer ) !== Math.sign( c.steer ) ? 12 : 7, 9 ); };
const sig = v => Math.abs( v.slide ) * 180 / Math.PI, yaw = v => Math.abs( v.angVel.y ) * 180 / Math.PI, kmh = v => v.vel.length() * 3.6;
const upTo = ( v, c, k ) => { let t = 0; while ( v.speed * 3.6 < k && t < 40 ) { kb( c, 1, 0, 0 ); v.update( DT, c ); t += DT; } return t; };
const ctl = () => ( { throttle: 0, brake: 0, steer: 0, handbrake: false } );
const TARGET = { rally: 4.7, touring: 6.2, coupe: 6.0, sierra: 6.2, porsche: 5.6, evo: 4.7, zx: 5.6, celica: 4.6, r34: 4.9, gryaris: 3.6, f40: 4.4, golf2: 7.8, m3e36: 5.8, evo190: 6.8, rs2: 4.9, m5e39: 5.0, supra: 5.0, delta: 4.5, quattro: 3.6, pikes: 3.0, fiesta: 3.8 }; // close to the real cars (factory 0-100: 4.7, 6.9, 6.7, 6.2, 5.5, 4.4..5.0, 0-60 mph 5.0..5.5)
// a handbrake drift held on the power: how long (of 4 s) it should stay in the window, by drive layout
const HOLD = { awd: 1.5, fwd: 1.0, rwd: 1.6 };
// stick let go in a held drift on full power: rear drive takes a moment longer to catch
const CATCH = { awd: 1.2, fwd: 1.2, rwd: 1.5 };
let fail = 0;
const check = ( ok, msg ) => { console.log( ( ok ? '  ok   ' : '  FAIL ' ) + msg ); if ( ! ok ) fail ++; };
const clamp1 = x => Math.max( - 1, Math.min( 1, x ) );
const finite = v => [ v.pos.x, v.pos.y, v.pos.z, v.vel.x, v.angVel.y ].every( Number.isFinite );

// full lock for 1.2 s at a speed, then let go: peak turn rate, slide, and how fast it straightens
function corner( id, aid, k ) {

	const v = mk( id, aid ), c = ctl(); upTo( v, c, k );
	let peak = 0, maxS = 0; for ( let t = 0; t < 1.2; t += DT ) { kb( c, 0.3, 0, 1 ); v.update( DT, c ); peak = Math.max( peak, yaw( v ) ); maxS = Math.max( maxS, sig( v ) ); }
	let ts = 0, over = 0; const y0 = Math.sign( v.angVel.y ); while ( ts < 3 ) { kb( c, 0.3, 0, 0 ); v.update( DT, c ); ts += DT; if ( Math.sign( v.angVel.y ) === - y0 ) over = Math.max( over, yaw( v ) ); if ( sig( v ) < 2 && yaw( v ) < 3 ) break; }
	return { peak, maxS, ts, over, ok: finite( v ) };

}

// handbrake held half a second at 80 km/h (a tap is only a nudge now), then full throttle and full lock for 4 s, then the stick let go
function drift( id, aid, lo = 15, hi = 55 ) {

	const v = mk( id, aid ), c = ctl(); upTo( v, c, 80 );
	let inD = 0, maxS = 0; const v0 = kmh( v );
	for ( let t = 0; t < 4; t += DT ) { c.handbrake = t < 0.5; kb( c, c.handbrake ? 0 : 1, 0, 1 ); v.update( DT, c ); const a = sig( v ); maxS = Math.max( maxS, a ); if ( a > lo && a < hi ) inD += DT; }
	const v1 = kmh( v );
	let ts = 0; while ( ts < 3 ) { kb( c, 1, 0, 0 ); v.update( DT, c ); ts += DT; if ( sig( v ) < 3 && yaw( v ) < 8 ) break; }
	return { inD, maxS, v0, v1, ts, ok: finite( v ) };

}

// CARS=id,id runs only those cars; OVR='{"id":{"grip":1.02,"arc":{"power":1.4}}}' tries spec changes while tuning
if ( process.env.OVR ) for ( const [ id, o ] of Object.entries( JSON.parse( process.env.OVR ) ) ) { const c = CAR_SPECS.find( x => x.id === id ); const { arc, ...rest } = o; Object.assign( c, rest ); if ( arc ) Object.assign( c.arc, arc ); }
const ONLY = process.env.CARS ? process.env.CARS.split( ',' ) : null;
for ( const spec of CAR_SPECS ) {

	if ( ONLY && ! ONLY.includes( spec.id ) ) continue;

	const id = spec.id;
	console.log( `${id} (${spec.drive})` );

	// ---- medium (the desktop default) ----
	const M = ASSIST_PRESETS.medium;
	let v = mk( id, M ), c = ctl();
	const t100 = upTo( v, c, 100 );
	check( t100 < TARGET[ id ] + 0.4 && t100 > TARGET[ id ] - 1, `medium: 0-100 km/h ${t100.toFixed( 1 )} s (target ${TARGET[ id ]})` );
	const p0 = v.pos.clone(); let tb = 0; while ( v.speed > 0.3 && tb < 10 ) { kb( c, 0, 1, 0 ); v.update( DT, c ); tb += DT; }
	check( v.pos.distanceTo( p0 ) < 40, `medium: brake 100-0 in ${v.pos.distanceTo( p0 ).toFixed( 0 )} m (ABS)` );
	for ( const [ k, min ] of [ [ 50, 42 ], [ 120, 25 ] ] ) {

		const r = corner( id, M, k );
		check( r.peak >= min && r.maxS < 15, `medium: full lock at ${k} km/h: ${r.peak.toFixed( 0 )} deg/s (min ${min}), slide ${r.maxS.toFixed( 0 )} deg` );
		check( r.ts < 0.8 && r.over <= 12, `  straightens in ${r.ts.toFixed( 2 )} s, swing back ${r.over.toFixed( 0 )} deg/s` );

	}

	let d = drift( id, M );
	check( d.inD > HOLD[ spec.drive ], `medium: handbrake drift from 80 km/h: ${d.inD.toFixed( 1 )} s of 4 in a 15-55 deg slide (min ${HOLD[ spec.drive ]}, peak ${d.maxS.toFixed( 0 )})` );
	check( d.v1 > d.v0 * 0.8, `  speed ${d.v0.toFixed( 0 )} -> ${d.v1.toFixed( 0 )} km/h` );
	check( d.maxS < 70 && d.ok, '  no spin' );
	check( d.ts < CATCH[ spec.drive ], `  stick released: straight in ${d.ts.toFixed( 2 )} s (max ${CATCH[ spec.drive ]})` );
	// handbrake held for a full second at 50 km/h on full lock: a handbrake turn, never a spin
	for ( const hold of [ 0.3, 1.0 ] ) {

		v = mk( id, M ); c = ctl(); upTo( v, c, 50 ); let mx = 0;
		for ( let t = 0; t < 3; t += DT ) { c.handbrake = t < hold; kb( c, c.handbrake ? 0 : 1, 0, 1 ); v.update( DT, c ); mx = Math.max( mx, sig( v ) ); }
		check( mx < 60, `medium: handbrake held ${hold} s at 50 km/h, full lock: peak slide ${mx.toFixed( 0 )} deg (max 60)` );

	}

	// power in a slide: the car goes where the nose points (the travel direction turns at least as much as the nose)
	{

		v = mk( id, M ); c = ctl(); upTo( v, c, 60 );
		for ( let t = 0; t < 0.7; t += DT ) { c.handbrake = t < 0.5; kb( c, c.handbrake ? 0 : 1, 0, 1 ); v.update( DT, c ); }
		c.handbrake = false;
		const dirOf = () => Math.atan2( v.vel.x, v.vel.z ), wrap = x => Math.atan2( Math.sin( x ), Math.cos( x ) );
		const h0 = v.yaw, a0 = dirOf();
		for ( let t = 0; t < 1.2; t += DT ) { kb( c, 1, 0, 0 ); v.update( DT, c ); }
		const nose = wrap( v.yaw - h0 ) * 57.3, travel = wrap( dirOf() - a0 ) * 57.3;
		check( travel > 10 && travel >= nose - 2, `medium: full throttle out of a slide: travel turns ${travel.toFixed( 0 )} deg, nose ${nose.toFixed( 0 )} deg (travel follows the nose)` );

	}

	v = mk( id, M ); c = ctl(); for ( let q = 0; q < 180; q ++ ) { kb( c, 1, 0, 0 ); v.update( DT, c ); }
	check( Math.abs( v.pos.x ) < 0.5 && sig( v ) < 2, `medium: launch stays straight (drift ${Math.abs( v.pos.x ).toFixed( 2 )} m)` );

	// ---- easy (all aids, the phone default): never spins, slides stay small ----
	const E = ASSIST_PRESETS.easy;
	d = drift( id, E, 8, 40 );
	check( d.maxS < 40 && d.ok, `easy: handbrake + full lock + full throttle: peak slide ${d.maxS.toFixed( 0 )} deg (max 40)` );
	check( d.ts < 1.0, `  stick released: straight in ${d.ts.toFixed( 2 )} s` );
	const re = corner( id, E, 120 );
	check( re.peak >= 22 && re.maxS < 10 && re.ts < 0.8, `easy: full lock at 120 km/h: ${re.peak.toFixed( 0 )} deg/s, slide ${re.maxS.toFixed( 0 )} deg, straight in ${re.ts.toFixed( 2 )} s` );

	// handbrake must work with every aid on, but stay tame
	{

		let mx = 0; v = mk( id, E ); c = ctl(); upTo( v, c, 60 );
		for ( let t = 0; t < 2; t += DT ) { c.handbrake = t < 0.6; kb( c, c.handbrake ? 0 : 1, 0, 1 ); v.update( DT, c ); mx = Math.max( mx, sig( v ) ); }
		check( mx >= 10 && mx < 40, `easy: handbrake held 0.6 s at 60 km/h turns the tail: peak slide ${mx.toFixed( 0 )} deg (10..40)` );

	}

	// ---- pro (no aids, automatic gearbox: the default for everyone) ----
	{

		// the handbrake is progressive: a tap nudges the tail, holding it brings the tail round
		const hb = hold => { const w = mk( id, ASSIST_PRESETS.pro ), q = ctl(); upTo( w, q, 60 ); let mx = 0; for ( let t = 0; t < 1.5; t += DT ) { q.handbrake = t < hold; kb( q, q.handbrake ? 0 : 0.3, 0, 1 ); w.update( DT, q ); mx = Math.max( mx, sig( w ) ); } return mx; };
		const tap = hb( 0.2 ), held = hb( 0.6 );
		check( tap < 12 && held > tap + 10, `pro: handbrake tap ${tap.toFixed( 0 )} deg, held 0.6 s ${held.toFixed( 0 )} deg (progressive)` );
		// full throttle from a standstill, keys only, a little steering: drives off, no spin
		const w = mk( id, ASSIST_PRESETS.pro ), q = ctl(); let mx = 0;
		for ( let t = 0; t < 3; t += DT ) { kb( q, 1, 0, 0.15 ); w.update( DT, q ); mx = Math.max( mx, sig( w ) ); }
		check( mx < 15 && w.speed * 3.6 > 40, `pro: full throttle launch, slight steer: ${( w.speed * 3.6 ).toFixed( 0 )} km/h after 3 s, peak slide ${mx.toFixed( 0 )} deg` );

	}

	const P = ASSIST_PRESETS.pro;
	v = mk( id, P ); c = ctl(); upTo( v, c, 100 );
	const q0 = v.pos.clone(); tb = 0; while ( v.speed > 0.3 && tb < 10 ) { kb( c, 0, 1, 0 ); v.update( DT, c ); tb += DT; }
	check( v.pos.distanceTo( q0 ) < 50, `pro: brake 100-0 in ${v.pos.distanceTo( q0 ).toFixed( 0 )} m (no ABS, locked wheels)` );
	const rp = corner( id, P, 50 );
	check( rp.peak >= 35 && rp.ok, `pro: full lock at 50 km/h: ${rp.peak.toFixed( 0 )} deg/s, slide ${rp.maxS.toFixed( 0 )} deg` );
	check( rp.ts < 1.5, `  straightens in ${rp.ts.toFixed( 2 )} s` );
	// throttle steer: in a steady corner, power makes a rear-drive car oversteer, more power more angle, and a driver
	// who counter-steers can hold it; a front-drive car does not
	{

		const run = ( gas, bot ) => {

			const w = mk( id, P ), q = ctl(); upTo( w, q, 45 );
			for ( let t = 0; t < 1.5; t += DT ) { q.throttle = 0.25; q.steer = Math.min( 0.5, q.steer + 7 * DT ); w.update( DT, q ); }
			let mx = 0, end = 0;
			for ( let t = 0; t < 3; t += DT ) {

				q.throttle = Math.min( gas, q.throttle + 4 * DT );
				if ( bot ) { q.steer = clamp1( 3 * ( 0.44 - w.slide ) - 0.6 * w.slideRate ); if ( w.slide > 0.6 ) q.throttle = 0.3; }
				w.update( DT, q ); mx = Math.max( mx, w.slide * 57.3 ); if ( t > 1.5 ) end += w.slide * 57.3 * DT / 1.5; // mean over the last 1.5 s

			}

			return { mx, end };

		};
		const part = run( 1, false ), held = run( 1, true );
		if ( spec.drive === 'rwd' ) {

			check( part.mx > 4 && part.mx < 90, `pro: power oversteer, full throttle in a 45 km/h corner: peak slide ${part.mx.toFixed( 0 )} deg (4..45)` );
			check( held.mx < 60 && held.end > 10 && held.end < 45, `  full throttle, counter-steering: held at ${held.end.toFixed( 0 )} deg on average (peak ${held.mx.toFixed( 0 )})` );

		} else check( part.mx < 6, `pro: ${spec.drive} stays neat on the power in a corner: peak slide ${part.mx.toFixed( 0 )} deg` );

	}

	// automatic clutch: on the handbrake with the throttle held, the revs stay up (and the turbo spooled); letting go
	// dumps the clutch and the driven wheels spin up (a power slide); four-wheel drive keeps pulling on the front
	{

		const w = mk( id, P ), q = ctl(); upTo( w, q, 60 );
		let lo = 1e9;
		for ( let t = 0; t < 0.6; t += DT ) { q.handbrake = true; kb( q, 1, 0, 1 ); w.update( DT, q ); if ( t > 0.25 ) lo = Math.min( lo, w.rpm ); }
		const boost = w.boost;
		q.handbrake = false; let kick = - 1e9;
		const di = spec.drive === 'fwd' ? [ 0, 1 ] : [ 2, 3 ];
		for ( let t = 0; t < 0.3; t += DT ) { kb( q, 1, 0, 1 ); w.update( DT, q ); const road = w.vel.length(), wh = Math.max( ...di.map( i => w.wheels[ i ].omega * w.radius ) ); kick = Math.max( kick, ( wh - road ) * 3.6 ); }
		const minRpm = spec.drive === 'awd' ? 2500 : w.redline * 0.8;
		check( lo > minRpm && ( ! spec.turbo || boost > 0.6 ), `pro: handbrake + full throttle: revs stay at ${lo.toFixed( 0 )} (min ${minRpm.toFixed( 0 )})${spec.turbo ? `, boost ${boost.toFixed( 2 )}` : ''}` );
		if ( spec.drive !== 'awd' ) check( kick > 8, `  handbrake let go: clutch dump, driven wheels ${kick.toFixed( 0 )} km/h faster than the car` );

	}

	// handbrake entry at 55 km/h (a first-gear corner for every car: the 300ZX's box goes into 2nd at 59), then a power drift
	// on full throttle with the stick half into the corner: the box keeps the gear and the revs
	// stay up (no upshift right after the clutch dump, which used to drop the revs and pull the car straight)
	if ( spec.drive === 'rwd' ) {

		const w = mk( id, P ), q = ctl(); upTo( w, q, 55 ); const g0 = w.gear; let lo = 1e9, sl = 0, up = false, prev = 0;
		for ( let t = 0; t < 2.5; t += DT ) {

			q.handbrake = t < 0.35; q.throttle = Math.min( 1, q.throttle + 4 * DT );
			q.steer = t < 0.35 ? Math.min( 1, q.steer + 7 * DT ) : 0.5; // pad: stick half into the corner holds the drift
			const gb = w.gear; w.update( DT, q ); if ( gb === g0 && w.gear !== g0 ) up = prev > w.limit - 200; if ( t > 0.8 ) { if ( w.gear === g0 ) lo = Math.min( lo, w.rpm ); sl += w.slide * 57.3 * DT / 1.7; } prev = w.rpm;

		}

		check( ( w.gear <= g0 || up ) && ( lo > w.redline * 0.55 || up && lo === 1e9 ) && sl > 15, `pro: power drift after a handbrake entry: gear ${g0} -> ${w.gear}${up ? ' (only at the limiter)' : ''}, revs in gear ${g0} never below ${lo.toFixed( 0 )}, slide ${sl.toFixed( 0 )} deg on average` );

	}

	// a long corner on the pad: handbrake entry at 70 km/h, then full throttle for 4 s with the stick held still.
	// Into the corner the drift is held and the car keeps turning; centred it settles; against it straightens.
	// Never a spin, never a flick the other way out of a held drift.
	{

		const pad = stick => {

			const w = mk( id, P ), q = { ...ctl(), analog: true }; upTo( w, q, 70 ); let mx = 0, mn = 0, turned = 0, last = Math.atan2( w.vel.x, w.vel.z );
			for ( let t = 0; t < 4.4; t += DT ) {

				q.handbrake = t < 0.4; kb( q, 1, 0, t < 0.4 ? 1 : 0 ); q.steer = t < 0.4 ? q.steer : stick;
				w.update( DT, q ); const d = Math.atan2( w.vel.x, w.vel.z ); turned += Math.atan2( Math.sin( d - last ), Math.cos( d - last ) ); last = d;
				if ( t > 0.5 ) { mx = Math.max( mx, sig( w ) * Math.sign( w.slide ) ); mn = Math.min( mn, w.slide * 57.3 ); }

			}

			return { mx, mn, turned: turned * 57.3, ok: finite( w ) && w.vel.dot( w.vel ) > 4 };

		};
		const into = pad( 0.3 ), mid = pad( 0 ), ag = pad( - 1 );
		if ( spec.drive === 'rwd' ) check( into.mx < 60 && into.mn > - 10 && into.turned > 90 && into.ok, `pro pad: long corner, stick into: peak ${into.mx.toFixed( 0 )} deg, never flicks (${into.mn.toFixed( 0 )}), turns ${into.turned.toFixed( 0 )} deg` );
		check( mid.mx < 60 && mid.ok, `pro pad: stick centred in the slide: peak ${mid.mx.toFixed( 0 )} deg, no spin` );
		check( ag.mx < 60 && ag.ok, `pro pad: stick against: peak ${ag.mx.toFixed( 0 )} deg, straightens, no spin` );

	}

	// motorway: at 100 km/h on full throttle a small stick correction stays a small correction (no step-out)
	{

		const w = mk( id, P ), q = ctl(); upTo( w, q, 100 ); let mx = 0;
		for ( let t = 0; t < 3; t += DT ) { q.throttle = 1; q.steer = t < 0.3 ? 0.2 : 0; w.update( DT, q ); mx = Math.max( mx, sig( w ) ); }
		check( mx < 5 && sig( w ) < 1, `pro: 100 km/h, full throttle, small correction: peak slide ${mx.toFixed( 1 )} deg, settles to ${sig( w ).toFixed( 1 )}` );

	}

	// the same long corner on the keys: handbrake entry at 70, throttle key and the key into the corner held.
	// The drift is carried round the corner (the path keeps turning), it does not fly out wide or spin.
	{

		const w = mk( id, P ), q = ctl(); upTo( w, q, 70 ); let mx = 0, turned = 0, last = Math.atan2( w.vel.x, w.vel.z );
		for ( let t = 0; t < 3.5; t += DT ) {

			q.handbrake = t < 0.4; kb( q, 1, 0, 1 ); w.update( DT, q );
			const d = Math.atan2( w.vel.x, w.vel.z ); turned += Math.atan2( Math.sin( d - last ), Math.cos( d - last ) ); last = d;
			if ( t > 0.5 ) mx = Math.max( mx, sig( w ) );

		}

		check( mx < 50 && turned * 57.3 > 120 && finite( w ), `pro keys: long corner, keys held: peak slide ${mx.toFixed( 0 )} deg, path turns ${( turned * 57.3 ).toFixed( 0 )} deg in 3.5 s (min 120)` );

	}

	const rp2 = corner( id, P, 120 );
	check( rp2.maxS < 25 && rp2.ok, `pro: full lock at 120 km/h does not spin by itself: slide ${rp2.maxS.toFixed( 0 )} deg` );

}

console.log( fail ? `\n${fail} target(s) missed` : '\nall handling targets met' );
process.exit( fail ? 1 : 0 );
