// Knocked street furniture (src/debris.js): nothing goes through a wall, through another body or through the car,
// and everything comes to rest. Part of npm test.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Debris, shapeOf } from '../src/debris.js';

// a house: a box from z = 10 to 16, 20 m wide, 6 m high, and flat ground
const geo = new THREE.BoxGeometry( 20, 6, 6 ).translate( 0, 3, 13 );
geo.boundsTree = new MeshBVH( geo );
const house = { geometry: geo };
const mkWorld = ( stand = [] ) => ( {
	ground: () => 0,
	nearMeshes: () => [ house ],
	closest( p, maxD, target ) { const r = geo.boundsTree.closestPointToPoint( p, {}, 0, maxD ); if ( ! r || r.distance >= maxD ) return null; if ( target ) target.copy( r.point ); return { point: r.point.clone(), distance: r.distance }; },
	treesNear: ( x, z, r, out ) => { out.push( ...stand.filter( o => ! o.fallen ) ); return out; },
} );
const TYPES = [ 1, 2, 3, 4, 5, 6, 7, 23 ];
let bad = 0;
const fail = ( ...a ) => { bad ++; console.log( 'FAIL', ...a ); };
const v = new THREE.Vector3();
const inHouse = b => { let worst = 0; for ( const pt of b.s.pts ) { v.copy( pt.p ).applyQuaternion( b.q ).add( b.pos ); if ( Math.abs( v.x ) < 10 && v.y < 6 && v.z < 16 ) worst = Math.max( worst, v.z + pt.r - 10 ); } return worst; };

// 1. thrown at the wall, fast and slow frames, straight and at an angle
for ( const type of TYPES ) for ( const dt of [ 1 / 144, 1 / 60, 1 / 30 ] ) for ( const [ vx, vy, vz ] of [ [ 0, 3, 30 ], [ 12, 6, 22 ], [ - 3, 1, 55 ], [ 0, 9, 8 ] ] ) {

	const D = new Debris( mkWorld() );
	const p = { type, x: 0, y: 0, z: 10 - shapeOf( type ).R - 0.6, yaw: 0.7 };
	const b = D.spawn( p );
	b.v.set( vx, vy, vz ); b.w.set( 3, - 2, 5 );
	let deep = 0, low = 0, t = 0;
	for ( ; t < 30 && ! b.asleep; t += dt ) { D.step( dt ); deep = Math.max( deep, inHouse( b ) ); low = Math.min( low, b.pos.y - b.s.R ); }
	if ( deep > 0.12 ) fail( 'through the wall', type, dt.toFixed( 4 ), vz, deep.toFixed( 2 ) );
	if ( b.pos.z > 10 && b.pos.z < 16 && Math.abs( b.pos.x ) < 10 && b.pos.y < 6 ) fail( 'centre inside the house', type, dt.toFixed( 4 ), vz );
	if ( ! b.asleep ) fail( 'never came to rest', type, dt.toFixed( 4 ), vz, b.v.length().toFixed( 2 ), b.w.length().toFixed( 2 ) );
	if ( b.pos.y < - 0.05 || b.pos.y > b.s.R + 0.3 && ! ( b.pos.z > 10 && b.pos.z < 16 ) ) fail( 'rests off the ground', type, b.pos.y.toFixed( 2 ) );

}

// 2. two bodies thrown at each other bounce apart
for ( const [ ta, tb ] of [ [ 6, 6 ], [ 5, 6 ], [ 5, 5 ], [ 1, 5 ], [ 7, 3 ] ] ) {

	const D = new Debris( mkWorld() );
	const a = D.spawn( { type: ta, x: - 4, y: 0, z: - 20, yaw: 0 } ), b = D.spawn( { type: tb, x: 4, y: 0, z: - 20, yaw: 0 } );
	a.v.set( 10, 1.5, 0 ); b.v.set( - 10, 1.5, 0 );
	let crossed = false;
	for ( let t = 0; t < 12; t += 1 / 60 ) { D.step( 1 / 60 ); }
	if ( a.pos.x > b.pos.x + 0.3 && ta === tb ) crossed = true;
	if ( crossed ) fail( 'bodies passed through each other', ta, tb );
	if ( ! a.asleep || ! b.asleep ) fail( 'pair never came to rest', ta, tb );

}

// 3. a flying lamp post knocks a standing bin; a bin does not knock a lamp post
{

	let fell = 0;
	const bin = { type: 6, x: 0, y: 0, z: - 20, h: 0.85, r: 0.28, fallen: false, fell() { fell ++; this.fallen = true; } };
	const D = new Debris( mkWorld( [ bin ] ) );
	const a = D.spawn( { type: 1, x: - 2.5, y: 0, z: - 20, yaw: 0 } ); a.v.set( 14, 0, 0 );
	for ( let t = 0; t < 3; t += 1 / 60 ) D.step( 1 / 60 );
	if ( ! fell ) fail( 'lamp post did not knock the bin' );
	fell = 0;
	const lamp = { type: 1, x: 0, y: 0, z: - 20, h: 8.2, r: 0.14, fallen: false, fell() { fell ++; this.fallen = true; } };
	const D2 = new Debris( mkWorld( [ lamp ] ) );
	const c = D2.spawn( { type: 6, x: - 4, y: 0, z: - 20, yaw: 0 } ); c.v.set( 9, 0.5, 0 );
	for ( let t = 0; t < 3; t += 1 / 60 ) D2.step( 1 / 60 );
	if ( fell ) fail( 'a bin knocked a lamp post over' );
	if ( c.pos.x > 0.2 ) fail( 'bin went through a standing lamp post', c.pos.x.toFixed( 2 ) );

}

// 4. the car pushes a bench lying on the road and never drives through it; a bin is thrown clear
for ( const type of [ 5, 6, 1, 3 ] ) {

	const D = new Debris( mkWorld() );
	const b = D.spawn( { type, x: 0, y: 0, z: - 30, yaw: 1.2 } );
	for ( let t = 0; t < 8 && ! b.asleep; t += 1 / 60 ) D.step( 1 / 60 );
	const veh = { pos: new THREE.Vector3( 0, 0.55, - 30 - b.s.R - 3 ), vel: new THREE.Vector3( 0, 0, 14 ), angVel: new THREE.Vector3(), mass: 1350, impact: 0 };
	const balls = [ [ 0.6, 0, 1.6 ], [ - 0.6, 0, 1.6 ], [ 0.62, 0.05, 0 ], [ - 0.62, 0.05, 0 ], [ 0.6, 0, - 1.65 ], [ - 0.6, 0, - 1.65 ] ].map( a => new THREE.Vector3( ...a ) );
	let behind = 0;
	for ( let t = 0; t < 2; t += 1 / 120 ) {

		veh.pos.addScaledVector( veh.vel, 1 / 120 );
		for ( const s of balls ) D.car( veh, s.clone().add( veh.pos ), 0.62 );
		D.step( 1 / 120 );
		if ( t > 0.5 ) behind = Math.max( behind, veh.pos.z - 1.6 - b.pos.z - b.s.R );

	}

	if ( behind > 0 && Math.abs( b.pos.x - veh.pos.x ) < 0.6 && b.pos.y < 1 ) fail( 'car drove through', type, behind.toFixed( 2 ) );
	if ( veh.vel.z < ( type === 3 ? 6 : 11 ) ) fail( 'car lost too much speed on', type, veh.vel.z.toFixed( 1 ) );
	if ( ! ( b.pos.y > - 0.1 ) ) fail( 'pushed into the ground', type );

}

console.log( bad ? `debris: ${bad} failures` : 'debris: walls, bodies, standing things and the car all hold' );
process.exit( bad ? 1 : 0 );
