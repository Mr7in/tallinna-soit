// Handling check (the driving model on the Jolt body): every car on a flat asphalt plane. node scripts/drive-test.mjs [carId]  (exits 1 on a miss)
import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../src/vehicle.js';
import { loadJolt, JoltSim } from '../src/jolt-vehicle.js';
await loadJolt();
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60;
const sim = new JoltSim( null );
const mk = ( id, aid ) => { const v = new Vehicle( world ); v.model = process.env.MODEL || 'drive'; sim.v = v; sim.built = null; v.sim = sim; v.setSpec( CAR_SPECS.find( c => c.id === id ) ); v.setAssist( { ...aid, box: 'auto' } ); v.place( 0, 0, 0 ); for ( let i = 0; i < 90; i ++ ) v.update( DT, ctl() ); return v; };
const ctl = () => ( { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true } );
const kmh = v => v.speed * 3.6, sig = v => Math.abs( v.slide ) * 180 / Math.PI, yawd = v => v.angVel.y * 180 / Math.PI;
const finite = v => [ v.pos.x, v.pos.y, v.pos.z, v.vel.x, v.angVel.y ].every( Number.isFinite );
const upTo = ( v, c, k ) => { let t = 0; c.throttle = 1; while ( kmh( v ) < k && t < 40 ) { v.update( DT, c ); t += DT; } c.throttle = 0; return t; };
const REAL = { rally: 4.7, touring: 6.9, coupe: 6.7, sierra: 6.2, porsche: 5.5, evo: 4.7, zx: 5.6, celica: 4.6, r34: 4.9, gryaris: 3.6, f40: 4.4, golf2: 8.3, m3e36: 6.0, evo190: 7.1, rs2: 4.8, m5e39: 5.3, supra: 5.1, delta: 4.8, quattro: 3.6, pikes: 3.0, fiesta: 3.8, cuda: 5.8, batmobile: 6.5 };
const VMAX = {};
let fail = 0;
const check = ( ok, msg ) => { console.log( ( ok ? '  ok   ' : '  FAIL ' ) + msg ); if ( ! ok ) fail ++; };
const only = process.argv[ 2 ];
for ( const spec of CAR_SPECS ) {

	if ( only && spec.id !== only ) continue;
	const id = spec.id, P = ASSIST_PRESETS.pro, M = ASSIST_PRESETS.medium;
	console.log( `${id} (${spec.drive})` );
	let v = mk( id, M ), c = ctl();
	const tm = upTo( v, c, 100 );
	check( tm < REAL[ id ] + 2.2 && tm > REAL[ id ] - 1.8, `medium (traction control): 0-100 km/h ${tm.toFixed( 1 )} s (magazine figure ${REAL[ id ]}; game grip and power)` );
	v = mk( id, P ); c = ctl();
	// a car on bigger wheels rides higher (Batmobile 0.43 m tyres)
	check( Math.abs( v.pos.y - 0.57 - Math.max( 0, spec.r - 0.36 ) ) < 0.12 && v.wheels.every( w => w.contact ), `rests on its wheels: COM ${v.pos.y.toFixed( 2 )} m up` );
	const t100 = upTo( v, c, 100 );
	check( t100 < REAL[ id ] + 2.5, `pro (no aids, flat out from a standstill, wheelspin): 0-100 km/h ${t100.toFixed( 1 )} s` );
	c.throttle = 1; let tt = 0; while ( tt < 25 ) { v.update( DT, c ); tt += DT; } c.throttle = 0;
	check( kmh( v ) > ( VMAX[ id ] || 180 ), `  after 25 s flat out: ${kmh( v ).toFixed( 0 )} km/h in gear ${v.gear}, ${v.rpm.toFixed( 0 )} rpm` );
	v = mk( id, M ); c = ctl(); upTo( v, c, 100 );
	const p0 = v.pos.clone(); let tb = 0; c.brake = 1; while ( v.speed > 0.3 && tb < 10 ) { v.update( DT, c ); tb += DT; } c.brake = 0;
	check( v.pos.distanceTo( p0 ) < 45 && v.pos.distanceTo( p0 ) > 25, `medium (ABS): 100-0 in ${v.pos.distanceTo( p0 ).toFixed( 0 )} m` );
	// steady corner: 50 % stick at 60 km/h holding speed
	for ( const [ aid, name ] of [ [ M, 'medium' ], [ P, 'pro' ] ] ) {

		v = mk( id, aid ); c = ctl(); upTo( v, c, 60 );
		let peak = 0, maxS = 0, lat = 0;
		for ( let t = 0; t < 3; t += DT ) { c.steer = 0.35; c.throttle = kmh( v ) < 60 ? 0.35 : 0.15; v.update( DT, c ); peak = Math.max( peak, yawd( v ) ); maxS = Math.max( maxS, sig( v ) ); lat = Math.max( lat, Math.abs( v.angVel.y * v.speed ) / 9.81 ); }
		check( peak > 12 && maxS < 15 && finite( v ), `${name}: stick 0.35 left at 60 km/h: turns left at ${peak.toFixed( 0 )} deg/s, ${lat.toFixed( 2 )} g, slide ${maxS.toFixed( 0 )} deg` );

	}

	// handbrake turn at 50 km/h
	v = mk( id, P ); c = ctl(); upTo( v, c, 50 ); let mx = 0, turned = 0; const y0 = v.yaw;
	for ( let t = 0; t < 2.5; t += DT ) { c.handbrake = t < 0.6; c.steer = t < 1.2 ? 1 : 0; c.throttle = t > 0.6 ? 0.6 : 0; v.update( DT, c ); mx = Math.max( mx, sig( v ) ); }
	turned = Math.abs( ( ( v.yaw - y0 + 3 * Math.PI ) % ( 2 * Math.PI ) ) - Math.PI ) * 180 / Math.PI;
	// a long car slides less for the same turn (the slip angle is taken at the centre of mass): the bar comes down with the
	// wheelbase beyond 2.9 m (Batmobile, 4.2 m)
	const wb = Math.min( 1, 2.9 / ( spec.axle[ 0 ] - spec.axle[ 1 ] ) );
	check( mx > ( spec.drive === 'fwd' ? 10 : spec.drive === 'awd' ? 14 : 20 ) * wb && finite( v ), `pro: handbrake turn from 50 km/h: peak slide ${mx.toFixed( 0 )} deg, turned ${turned.toFixed( 0 )} deg` );
	// keyboard, throttle held flat the whole time (Martin, 5 Dec: "the throttle is always down and the car cannot be got
	// straight"): after a key press the car must come straight by itself, and a held key is a slide that ends when let go
	for ( const [ sp, hold, label ] of [ [ 85, 0.5, 'a tap' ], [ 60, 2, 'a held key' ] ] ) {

		v = mk( id, ASSIST_PRESETS.pro ); c = ctl(); c.analog = false; upTo( v, c, sp ); c.throttle = 1;
		let pk = 0, settle = - 1;
		for ( let t = 0; t < hold + 4; t += DT ) {

			c.steer = t < hold ? 1 : 0; v.update( DT, c ); pk = Math.max( pk, sig( v ) );
			if ( t >= hold ) { if ( sig( v ) < 2 && Math.abs( yawd( v ) ) < 3 ) { if ( settle < 0 ) settle = t - hold; } else settle = - 1; }

		}

		check( pk < 75 && settle >= 0 && settle < 2.5 && finite( v ), `keys, flat out, ${label} at ${sp} km/h: slide up to ${pk.toFixed( 0 )} deg, straight again ${settle < 0 ? 'never' : settle.toFixed( 1 ) + ' s after letting go'}` );

	}

	// reverse
	v = mk( id, M ); c = ctl(); c.brake = 1; for ( let t = 0; t < 2; t += DT ) v.update( DT, c );
	check( v.gear === - 1 && v.speed < - 1, `reverse: gear ${v.gear}, ${kmh( v ).toFixed( 0 )} km/h` );

}

// kerbs and road edges: full lock across a 4.5 cm kerb and a 15 cm drop off the road, every car, never over the roof
for ( const [ name, h ] of [ [ 'kerb 4.5 cm', 0.045 ], [ 'road edge 15 cm', - 0.15 ] ] ) {

	world.ground = ( x ) => x > 3 ? h : 0;
	for ( const spec of CAR_SPECS ) {

		if ( only && spec.id !== only ) continue;
		let worst = 1;
		for ( const sp of [ 50, 90, 130 ] ) for ( const aid of [ ASSIST_PRESETS.pro, ASSIST_PRESETS.medium ] ) {

			const v = mk( spec.id, aid ), c = ctl(); c.analog = false;
			upTo( v, c, sp );
			for ( let t = 0; t < 3; t += 1 / 144 ) { c.throttle = 0.3; c.steer = 1; v.update( 1 / 144, c ); worst = Math.min( worst, new v.pos.constructor( 0, 1, 0 ).applyQuaternion( v.quat ).y ); }

		}

		check( worst > 0.85, `${spec.id}: full lock across a ${name} at 50 / 90 / 130 km/h: body tilt at most ${( Math.acos( worst ) * 57.3 ).toFixed( 0 )} deg` );

	}

}

// two wheels off the road edge along a straight at 90 km/h (a 14 cm drop onto a sloping verge): the car tilts and
// carries on, it must not rock itself off the ground or over (Jolt's own anti-roll bars did that with a wheel hanging)
world.ground = ( x ) => x > - 1.4 ? 0 : - 0.14 + ( x + 1.4 ) * 0.04;
for ( const spec of CAR_SPECS ) {

	if ( only && spec.id !== only ) continue;
	const v = mk( spec.id, ASSIST_PRESETS.medium ), c = ctl();
	let maxVy = 0, minUp = 1;
	for ( let t = 0; t < 16; t += 1 / 144 ) {

		c.throttle = kmh( v ) < 90 ? 0.8 : 0.2;
		const f = new v.pos.constructor( 0, 0, 1 ).applyQuaternion( v.quat );
		c.steer = Math.max( - 1, Math.min( 1, ( ( ( v.pos.z < 150 ? 0 : - 1.2 ) - v.pos.x ) * 0.05 - Math.atan2( f.x, f.z ) ) * 3 ) );
		v.update( 1 / 144, c );
		if ( v.pos.z > 150 ) { maxVy = Math.max( maxVy, Math.abs( v.vel.y ) ); minUp = Math.min( minUp, new v.pos.constructor( 0, 1, 0 ).applyQuaternion( v.quat ).y ); }

	}

	check( maxVy < 0.8 && minUp > 0.95, `${spec.id}: drifting two wheels off a 14 cm road edge at 90 km/h: vertical speed at most ${maxVy.toFixed( 2 )} m/s, tilt ${( Math.acos( minUp ) * 57.3 ).toFixed( 0 )} deg` );

}

world.ground = () => 0;
console.log( fail ? `\n${fail} FAILED` : '\nall ok' );
process.exit( fail ? 1 : 0 );
