// Drives every car down the Nõmme ski jump profile in Node (Jolt + the driving model) and prints the take-off speed,
// the jump distance measured along the landing hill, the landing and whether the car stayed on its wheels.
//   node scripts/skijump/sim.mjs [car ...] [throttle=1] [start=0]
import { Vehicle, CAR_SPECS, ASSIST_PRESETS, DEFAULT_AID } from '../../src/vehicle.js';
import { loadJolt, JoltSim } from '../../src/jolt-vehicle.js';
import { profile, PROFILE, slopeAt } from '../../src/skijump-profile.js';
await loadJolt();
const args = process.argv.slice( 2 ), kv = Object.fromEntries( args.filter( a => a.includes( '=' ) ).map( a => a.split( '=' ) ) );
const cars = args.filter( a => ! a.includes( '=' ) );
const THR = + ( kv.throttle ?? 1 ), PITCH = + ( kv.pitch ?? 0 );
// the axis runs along +z, the profile's s; across the hill the ground is flat
const world = {
	ground( x, z ) { return profile( z ).y; }, height( x, z ) { return profile( z ).y; },
	groundNormal( x, z, y, o ) { const e = 0.5; return o.set( 0, 2 * e, - ( profile( z + e ).y - profile( z - e ).y ) ).normalize(); },
	surface() { return 1; }, airUp( x, z ) { if ( z < PROFILE.edge ) return null; const k = slopeAt( Math.max( z + 6, PROFILE.edge + 2 ) ) ?? 0; const n = { x: 0, y: 1, z: - k, k: + ( process.env.SJ_K || 3 ) }; const l = Math.hypot( n.y, n.z ); n.y /= l; n.z /= l; return n; },
	plane( x, z ) { const k = slopeAt( z ); return k === null ? null : [ 0, k ]; }, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null,
};
const rows = [], sim = new JoltSim( null );
for ( const spec of CAR_SPECS.filter( c => ! cars.length || cars.includes( c.id ) ) ) {

	const v = new Vehicle( world ); v.model = kv.model || 'arcade';
	sim.v = v; sim.built = null; v.sim = sim; v.setSpec( spec ); v.setAssist( ASSIST_PRESETS[ kv.aid ] || DEFAULT_AID );
	const s0 = + ( kv.start ?? PROFILE.gate );
	v.place( 0, s0, 0 );
	const dt = 1 / 120, inp = { throttle: 0, brake: 0, steer: 0, handbrake: true, analog: true };
	const J = { air: false }; let verdict = '';
	let t = 0, air = null, land = null, toV = 0, maxImp = 0, roll = false, minUp = 1, vland = 0, maxV = 0;
	const V = v.pos.constructor;
	while ( t < 25 ) {

		const hold = t < 1;
		inp.handbrake = hold; inp.throttle = hold ? 0 : THR; inp.brake = 0;
		const onW = v.wheels.filter( w => w.contact ).length;
		if ( air && ! land ) { inp.throttle = PITCH > 0 ? 1 : 0; inp.brake = PITCH < 0 ? 1 : 0; }
		// keep straight
		const fwd = new V( 0, 0, 1 ).applyQuaternion( v.quat );
		inp.steer = Math.max( - 1, Math.min( 1, - v.pos.x * 0.15 + fwd.x * 1.5 ) );
		v.update( dt, inp ); t += dt;
		{ // modes.js jumps(), the same rules
			const onW2 = v.wheels.reduce( ( n, w ) => n + ( w.contact ? 1 : 0 ), 0 ), clr = v.pos.y - world.ground( v.pos.x, v.pos.z, v.pos.y + 0.5 ), kmh = v.vel.length() * 3.6;
			if ( ! J.air ) { if ( onW2 ) { J.base = J.base === undefined ? clr : J.base + ( clr - J.base ) * Math.min( 1, dt * 8 ); J.gx = v.pos.x; J.gz = v.pos.z; } else if ( kmh > 20 && J.gx !== undefined ) Object.assign( J, { air: true, t: 0, x: J.gx, z: J.gz, h: 0, d: 0, hit: 0 } ); }
			else { J.t += dt; J.d = Math.hypot( v.pos.x - J.x, v.pos.z - J.z ); J.hit = Math.max( J.hit, v.impact ); const body = J.t > 0.15 && clr < ( J.base || 0.5 ) * 0.5;
				if ( onW2 || body || J.t >= 20 ) { J.air = false; if ( J.t >= 0.45 && J.d >= 8 && ! verdict ) { const up2 = new V( 0, 1, 0 ).applyQuaternion( v.quat ); verdict = body ? 'BODY' : up2.y < 0.55 ? 'UP' : J.hit > 0.45 ? 'HIT' : 'ok'; } } }
		}
		maxImp = Math.max( maxImp, v.impact || 0 );
		maxV = Math.max( maxV, v.vel.length() );
		const up = new V( 0, 1, 0 ).applyQuaternion( v.quat );
		if ( land ) minUp = Math.min( minUp, up.y );
		if ( up.y < 0.2 ) { roll = true; break; }
		if ( ! air && onW === 0 && v.pos.z > PROFILE.edge - 4 ) { air = { t, z: v.pos.z }; toV = v.vel.length() * 3.6; }
		if ( air && ! land && onW >= 2 && t - air.t > 0.2 ) { land = { t, z: v.pos.z, up: up.y, pitch: Math.asin( Math.max( -1, Math.min( 1, fwd.y ) ) ) * 57.3, slope: Math.atan( profile( v.pos.z + 1 ).y - profile( v.pos.z ).y ) * 57.3 }; vland = v.vel.y; }
		if ( land && t - land.t > 3 ) break;

	}

	const dist = land ? profile( land.z ).d : null;
	rows.push( [ spec.id, land ? `${land.pitch.toFixed(0)}/${land.slope.toFixed(0)}` : '-', toV.toFixed( 0 ), land ? ( land.t - air.t ).toFixed( 2 ) : '-', dist === null ? '-' : dist.toFixed( 1 ), vland.toFixed( 1 ), maxImp.toFixed( 2 ), minUp.toFixed( 2 ), roll ? 'ROLL' : verdict, ( maxV * 3.6 ).toFixed( 0 ) ] );

}

console.log( 'car       pitch/slope takeoff km/h  air s  dist m  vy land  impact  min up  roll  max km/h' );
for ( const r of rows ) console.log( r.map( ( c, i ) => String( c ).padEnd( i ? 8 : 10 ) ).join( '' ) );
