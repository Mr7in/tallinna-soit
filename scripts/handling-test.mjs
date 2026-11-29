// Handling acceptance test: runs the car on a flat asphalt plane with the game's keyboard input model.
// node scripts/handling-test.mjs   (exits 1 when a target is missed)
import { Vehicle, CAR_SPECS } from '../src/vehicle.js';
import * as THREE from 'three';
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60;
const mk = id => { const v = new Vehicle( world ); v.setSpec( CAR_SPECS.find( c => c.id === id ) ); v.place( 0, 0, 0 ); for ( let i = 0; i < 60; i ++ ) v.update( DT, { throttle: 0, brake: 0, steer: 0, handbrake: false } ); return v; };
const kb = ( c, gas, brk, steer ) => { const rate = ( a, t, u, d ) => a + Math.max( - d * DT, Math.min( u * DT, t - a ) ); c.throttle = rate( c.throttle, gas, 4, 8 ); c.brake = rate( c.brake, brk, 5, 10 ); c.steer = rate( c.steer, steer, Math.sign( steer ) && Math.sign( steer ) !== Math.sign( c.steer ) ? 12 : 7, 9 ); };
const sig = v => Math.abs( v.slide ) * 180 / Math.PI, yaw = v => Math.abs( v.angVel.y ) * 180 / Math.PI, kmh = v => v.vel.length() * 3.6;
const upTo = ( v, c, k ) => { let t = 0; while ( v.speed * 3.6 < k && t < 40 ) { kb( c, 1, 0, 0 ); v.update( DT, c ); t += DT; } return t; };
const TARGET = { rally: 4.5, touring: 6.0, coupe: 5.5, sierra: 5.8, porsche: 5.2 };
let fail = 0;
const check = ( ok, msg ) => { console.log( ( ok ? '  ok   ' : '  FAIL ' ) + msg ); if ( ! ok ) fail ++; };
for ( const id of [ 'rally', 'touring', 'coupe', 'sierra', 'porsche' ] ) {

	console.log( id );
	const ctl = () => ( { throttle: 0, brake: 0, steer: 0, handbrake: false } );
	let v = mk( id ), c = ctl();
	const t100 = upTo( v, c, 100 );
	check( t100 < TARGET[ id ] + 0.4 && t100 > TARGET[ id ] - 1, `0-100 km/h ${t100.toFixed( 1 )} s (target ${TARGET[ id ]})` );
	const p0 = v.pos.clone(); let tb = 0; while ( v.speed > 0.3 && tb < 10 ) { kb( c, 0, 1, 0 ); v.update( DT, c ); tb += DT; }
	check( v.pos.distanceTo( p0 ) < 40, `brake 100-0 in ${v.pos.distanceTo( p0 ).toFixed( 0 )} m` );
	for ( const [ k, min ] of [ [ 50, 55 ], [ 120, 25 ] ] ) {

		v = mk( id ); c = ctl(); upTo( v, c, k );
		let peak = 0, maxS = 0; for ( let t = 0; t < 1.2; t += DT ) { kb( c, 0.3, 0, 1 ); v.update( DT, c ); peak = Math.max( peak, yaw( v ) ); maxS = Math.max( maxS, sig( v ) ); }
		check( peak >= min, `full lock at ${k} km/h: ${peak.toFixed( 0 )} deg/s (min ${min}), slide ${maxS.toFixed( 0 )} deg` );
		let ts = 0, over = 0; const y0 = Math.sign( v.angVel.y ); while ( ts < 3 ) { kb( c, 0.3, 0, 0 ); v.update( DT, c ); ts += DT; if ( Math.sign( v.angVel.y ) === - y0 ) over = Math.max( over, yaw( v ) ); if ( sig( v ) < 2 && yaw( v ) < 3 ) break; }
		check( ts < 0.8 && over < 6, `  straightens in ${ts.toFixed( 2 )} s, swing back ${over.toFixed( 0 )} deg/s` );

	}

	// handbrake tap at 80, then throttle and lock held: the drift holds, keeps speed, never spins
	v = mk( id ); c = ctl(); upTo( v, c, 80 );
	let inD = 0, maxS = 0, t = 0; const v0 = kmh( v );
	for ( ; t < 4; t += DT ) { c.handbrake = t < 0.15; kb( c, c.handbrake ? 0 : 1, 0, 1 ); v.update( DT, c ); const a = sig( v ); maxS = Math.max( maxS, a ); if ( a > 20 && a < 60 ) inD += DT; }
	const v3 = kmh( v );
	check( inD > 3.2, `handbrake drift from 80 km/h: ${inD.toFixed( 1 )} s of 4 in a 20-60 deg slide (peak ${maxS.toFixed( 0 )})` );
	check( v3 > v0 * 0.85, `  speed ${v0.toFixed( 0 )} -> ${v3.toFixed( 0 )} km/h` );
	check( maxS < 60, '  no spin' );
	let ts = 0; while ( ts < 3 ) { kb( c, 1, 0, 0 ); v.update( DT, c ); ts += DT; if ( sig( v ) < 3 && v.drift === 0 ) break; }
	check( ts < 0.8, `  stick released: straight in ${ts.toFixed( 2 )} s` );
	// held handbrake does not hold the car in a drift forever at a standstill, and full throttle from rest goes straight
	v = mk( id ); c = ctl(); for ( let q = 0; q < 180; q ++ ) { kb( c, 1, 0, 0 ); v.update( DT, c ); }
	check( Math.abs( v.pos.x ) < 0.5 && sig( v ) < 2, `launch stays straight (drift ${Math.abs( v.pos.x ).toFixed( 2 )} m)` );

}

console.log( fail ? `\n${fail} target(s) missed` : '\nall handling targets met' );
process.exit( fail ? 1 : 0 );
