// Auto-righting check: every car laid on its side and on its roof, standing still; it must come back onto its wheels by itself.
// node scripts/flip-test.mjs [carId]  (exits 1 on a miss)
import * as THREE from 'three';
import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../src/vehicle.js';
import { loadJolt, JoltSim } from '../src/jolt-vehicle.js';
await loadJolt();
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60, sim = new JoltSim( null );
const ctl = () => ( { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true } );
let fail = 0;
const only = process.argv[ 2 ];
for ( const spec of CAR_SPECS ) {

	if ( only && spec.id !== only ) continue;
	const res = [];
	for ( const [ name, axis, ang, y ] of [ [ 'side L', 'z', Math.PI / 2, 0.95 ], [ 'side R', 'z', - Math.PI / 2, 0.95 ], [ 'roof', 'z', Math.PI, 0.9 ], [ 'nose down', 'x', 1.3, 1.6 ] ] ) {

		const v = new Vehicle( world ); v.model = 'arcade'; sim.v = v; sim.built = null; v.sim = sim;
		v.setSpec( spec ); v.setAssist( { ...ASSIST_PRESETS.medium, box: 'auto' } ); v.place( 0, 0, 0 );
		for ( let i = 0; i < 30; i ++ ) v.update( DT, ctl() );
		const q = new THREE.Quaternion().setFromAxisAngle( axis === 'z' ? new THREE.Vector3( 0, 0, 1 ) : new THREE.Vector3( 1, 0, 0 ), ang );
		// a long car stood on its nose starts higher, clear of the ground (the body box is wheelbase + 1.8 m long; the
		// Batmobile's 6 m box at 1.6 m had its nose 1.3 m under the ground and was thrown 56 m)
		const half = ( spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8 ) / 2;
		v.quat.premultiply( q ); v.pos.y = name === 'nose down' ? Math.max( y, half * Math.sin( ang ) + 0.15 ) : y; v.vel.set( 0, 0, 0 ); v.angVel.set( 0, 0, 0 );
		let t = 0, back = - 1;
		const up = new THREE.Vector3();
		for ( ; t < 8; t += DT ) {

			v.update( DT, ctl() );
			up.set( 0, 1, 0 ).applyQuaternion( v.quat );
			if ( up.y > 0.95 && v.wheels.filter( w => w.contact ).length >= 3 && v.angVel.length() < 0.5 ) { back = t; break; }

		}
		const ok = back > 0 && back < 5 && Math.hypot( v.pos.x, v.pos.z ) < 3;
		if ( ! ok ) fail ++;
		res.push( `${name} ${back < 0 ? 'NEVER (up ' + up.y.toFixed( 2 ) + ')' : back.toFixed( 1 ) + ' s'}${ok ? '' : ' FAIL'} moved ${Math.hypot( v.pos.x, v.pos.z ).toFixed( 1 )} m` );

	}
	console.log( `${spec.id.padEnd( 8 )} ${res.join( ' | ' )}` );

}
process.exit( fail ? 1 : 0 );
