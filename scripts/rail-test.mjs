// The crash barrier that gives (src/guardrail.js): a body sphere driven into a straight rail at several speeds and angles.
// Square hits must dent the beam and lose speed (not bounce back hard, not stop dead from walking pace); a shallow brush
// must slide along without losing much. node scripts/rail-test.mjs
import * as THREE from 'three';
import { Rails } from '../src/guardrail.js';
const mat = new THREE.MeshBasicMaterial();
let bad = 0;
const run = ( speed, deg ) => {

	const R = new Rails(); R.build( [ [ - 40, 0, 40, 0 ] ], () => 0, mat ); // along x, the car comes from +z
	const a = deg * Math.PI / 180, vel = new THREE.Vector3( Math.cos( a ) * speed, 0, - Math.sin( a ) * speed ), c = new THREE.Vector3( - Math.cos( a ) * 3, 0.5, 0.62 + Math.sin( a ) * 3 ), cp = new THREE.Vector3();
	const dt = 1 / 120; let maxDent = 0;
	for ( let t = 0; t < 1.5; t += dt ) {

		c.addScaledVector( vel, dt );
		const pen = R.hit( c, cp, vel );
		if ( pen > 0 ) {

			const n = new THREE.Vector3( c.x - cp.x, 0, c.z - cp.z ).normalize(); c.addScaledVector( n, pen );
			const vn = vel.dot( n ); if ( vn < 0 ) { vel.addScaledVector( n, - vn * 1.03 ); const vt = vel.clone().addScaledVector( n, - vel.dot( n ) ); vel.addScaledVector( vt, - Math.min( 1, 0.1 * - vn / ( vt.length() || 1 ) ) ); }

		}

		R.flush();
		for ( const r of R.runs ) for ( const d of r.dent ) maxDent = Math.max( maxDent, Math.abs( d ) );

	}

	const along = vel.x, out = vel.z;
	console.log( `${ ( speed * 3.6 ).toFixed( 0 ).padStart( 4 ) } km/h ${ String( deg ).padStart( 3 ) } deg: dent ${ maxDent.toFixed( 2 ) } m, after: along ${ ( along * 3.6 ).toFixed( 0 ) } km/h, away ${ ( out * 3.6 ).toFixed( 1 ) } km/h, z ${ c.z.toFixed( 2 ) }` );
	return { maxDent, along, out, z: c.z };

};
for ( const [ s, d ] of [ [ 5, 90 ], [ 15, 90 ], [ 25, 90 ], [ 30, 20 ], [ 40, 6 ], [ 20, 45 ] ] ) {

	const r = run( s, d );
	if ( d === 90 && s >= 15 && r.maxDent < 0.2 ) { bad ++; console.log( '  no dent' ); }
	if ( d === 90 && r.out > s * 0.4 ) { bad ++; console.log( '  bounced back too hard' ); }
	if ( d <= 6 && r.along < s * 0.85 ) { bad ++; console.log( '  a brush took too much speed' ); }
	if ( r.z < - 1.0 ) { bad ++; console.log( '  went through' ); }

}
process.exit( bad ? 1 : 0 );
