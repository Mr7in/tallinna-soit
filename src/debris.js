import * as THREE from 'three';

// Street furniture that has been driven into: a rigid body instead of a pole tipping over on the spot.
// Martin, 5.12.2026: knocked things flew through house walls and through each other, and the car drove through them.
// A body is a few capsules. It collides with the ground, the buildings (never through a wall: the path of its centre
// and a spoke from the centre to every sample point are ray-tested against the building meshes), bridge parapets and
// walls, standing trees, parked cars and furniture (a hard enough hit knocks that too), other bodies and the car.
// It comes to rest and stays where it lies as a solid thing the car pushes along.

const V3 = THREE.Vector3;
const H = 1 / 120, G = 9.81;

// capsules in the model's frame (origin at the foot, +y up, +z towards the road): [ ax, ay, az, bx, by, bz, radius ]
const SIGN = { m: 18, caps: [ [ 0, 0.06, 0, 0, 2.4, 0, 0.05 ], [ - 0.2, 2.15, 0.05, 0.2, 2.15, 0.05, 0.2 ] ] };
const DEF = {
	1: { m: 120, caps: [ [ 0, 0.12, 0, 0, 8, 0, 0.1 ], [ 0, 8.05, 0.1, 0, 8.12, 1.4, 0.12 ] ] }, // street lamp
	2: { m: 70, caps: [ [ 0, 0.1, 0, 0, 3.9, 0, 0.09 ], [ 0, 2.6, 0.14, 0, 3.4, 0.14, 0.17 ], [ - 0.2, 3.95, 0.08, 0.2, 3.95, 0.08, 0.2 ] ] }, // traffic light
	3: { m: 420, caps: [ // bus shelter
		[ - 2, 0.1, - 0.7, - 2, 2.45, - 0.7, 0.08 ], [ 2, 0.1, - 0.7, 2, 2.45, - 0.7, 0.08 ], [ - 2, 0.1, 0.55, - 2, 2.45, 0.55, 0.08 ], [ 2, 0.1, 0.55, 2, 2.45, 0.55, 0.08 ],
		[ - 2.1, 2.5, - 0.8, 2.1, 2.5, - 0.8, 0.08 ], [ - 2.1, 2.5, 1, 2.1, 2.5, 1, 0.08 ], [ - 2.1, 2.5, 0.1, 2.1, 2.5, 0.1, 0.08 ],
		[ - 2, 1.25, - 0.7, 2, 1.25, - 0.7, 0.06 ], [ - 2, 0.2, - 0.7, 2, 0.2, - 0.7, 0.06 ], [ - 2, 1.2, - 0.6, - 2, 1.2, 0.5, 0.1 ], [ 2, 1.2, - 0.6, 2, 1.2, 0.5, 0.05 ],
		[ - 0.7, 0.46, - 0.42, 1.1, 0.46, - 0.42, 0.18 ] ] },
	4: { m: 90, caps: [ [ 0, 0.12, 0, 0, 3.3, 0, 0.11 ], [ 0, 3.55, - 0.2, 0, 3.55, 0.2, 0.3 ] ] }, // speed camera
	5: { m: 45, caps: [ [ - 0.7, 0.42, 0, 0.7, 0.42, 0, 0.2 ], [ - 0.8, 0.82, - 0.22, 0.8, 0.82, - 0.22, 0.08 ], [ - 0.75, 0.08, - 0.15, - 0.75, 0.08, 0.15, 0.07 ], [ 0.75, 0.08, - 0.15, 0.75, 0.08, 0.15, 0.07 ] ] }, // bench
	6: { m: 14, caps: [ [ 0, 0.22, 0, 0, 0.63, 0, 0.22 ] ] }, // litter bin
	7: SIGN, 8: SIGN, 13: SIGN, 30: SIGN, 31: SIGN,
};
for ( let t = 23; t <= 29; t ++ ) DEF[ t ] = SIGN;

const SHAPE = {};
// a shape ready for the solver: capsules and sample points about the centre of mass, the inverse inertia in the body frame
export function shapeOf( type ) {

	if ( SHAPE[ type ] !== undefined ) return SHAPE[ type ];
	const d = DEF[ type ];
	if ( ! d ) return SHAPE[ type ] = null;
	const P = []; // mass samples: x, y, z, weight, radius
	let W = 0;
	const com = new V3();
	for ( const [ ax, ay, az, bx, by, bz, r ] of d.caps ) {

		const L = Math.hypot( bx - ax, by - ay, bz - az ), n = Math.max( 1, Math.round( L / 0.12 ) );
		for ( let i = 0; i <= n; i ++ ) {

			const t = i / n, w = r * ( L / ( n + 1 ) + r * 0.5 );
			P.push( [ ax + ( bx - ax ) * t, ay + ( by - ay ) * t, az + ( bz - az ) * t, w, r ] );
			com.x += P[ P.length - 1 ][ 0 ] * w; com.y += P[ P.length - 1 ][ 1 ] * w; com.z += P[ P.length - 1 ][ 2 ] * w; W += w;

		}

	}

	com.divideScalar( W );
	let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
	for ( const [ px, py, pz, w, r ] of P ) {

		const x = px - com.x, y = py - com.y, z = pz - com.z, m = w / W * d.m, s = 0.4 * r * r;
		xx += m * ( y * y + z * z + s ); yy += m * ( x * x + z * z + s ); zz += m * ( x * x + y * y + s );
		xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;

	}

	const inv = new THREE.Matrix3().set( xx, xy, xz, xy, yy, yz, xz, yz, zz ).invert();
	const caps = d.caps.map( c => ( { a: new V3( c[ 0 ], c[ 1 ], c[ 2 ] ).sub( com ), b: new V3( c[ 3 ], c[ 4 ], c[ 5 ] ).sub( com ), r: c[ 6 ] } ) );
	// sample points for the ground and the walls: both ends of every capsule and one about every 0.9 m between
	const pts = [];
	let R = 0;
	for ( const c of caps ) {

		const L = c.a.distanceTo( c.b ), n = Math.max( 1, Math.ceil( L / 0.9 ) );
		for ( let i = 0; i <= n; i ++ ) pts.push( { p: c.a.clone().lerp( c.b, i / n ), r: c.r } );
		R = Math.max( R, c.a.length() + c.r, c.b.length() + c.r );

	}

	return SHAPE[ type ] = { m: d.m, com, inv, caps, pts, R };

}

// closest points of two segments (p1 q1) and (p2 q2): fills c1, c2, returns the squared distance
const _d1 = new V3(), _d2 = new V3(), _r = new V3();
function segSeg( p1, q1, p2, q2, c1, c2 ) {

	_d1.subVectors( q1, p1 ); _d2.subVectors( q2, p2 ); _r.subVectors( p1, p2 );
	const a = _d1.lengthSq(), e = _d2.lengthSq(), f = _d2.dot( _r );
	let s, t;
	if ( a <= 1e-9 && e <= 1e-9 ) { s = t = 0; }
	else if ( a <= 1e-9 ) { s = 0; t = Math.min( 1, Math.max( 0, f / e ) ); }
	else {

		const c = _d1.dot( _r );
		if ( e <= 1e-9 ) { t = 0; s = Math.min( 1, Math.max( 0, - c / a ) ); }
		else {

			const b = _d1.dot( _d2 ), den = a * e - b * b;
			s = den > 1e-9 ? Math.min( 1, Math.max( 0, ( b * f - c * e ) / den ) ) : 0;
			t = ( b * s + f ) / e;
			if ( t < 0 ) { t = 0; s = Math.min( 1, Math.max( 0, - c / a ) ); }
			else if ( t > 1 ) { t = 1; s = Math.min( 1, Math.max( 0, ( b - c ) / a ) ); }

		}

	}

	c1.copy( p1 ).addScaledVector( _d1, s ); c2.copy( p2 ).addScaledVector( _d2, t );
	return c1.distanceToSquared( c2 );

}

const _a = new V3(), _b = new V3(), _c = new V3(), _e = new V3(), _f = new V3(), _n = new V3(), _p = new V3(), _q = new V3(), _v = new V3(), _w = new V3(), _t = new V3();
const _A = new V3(), _B = new V3(), _C = new V3(), _D = new V3(), _c1 = new V3(), _c2 = new V3();
const _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _ray = new THREE.Ray();

export class Debris {

	// world: ground(), closest(), nearMeshes(), barrier(), treesNear(); write( prop ) puts the prop's instance where its body is
	constructor( world, write = () => {} ) {

		this.world = world; this.write = write;
		this.bodies = [];
		this.maxAwake = 28;
		this.onHit = null; // ( strength 0..1, position ) for the sound of a hard knock
		this.near = [];

	}

	can( type ) { return !! shapeOf( type ); }

	// the standing prop p (x, y, z at its foot, yaw) becomes a body at rest; whatever hit it gives it its speed
	spawn( p ) {

		const s = shapeOf( p.type );
		if ( ! s || p.body ) return null;
		const q = new THREE.Quaternion().setFromAxisAngle( _a.set( 0, 1, 0 ), p.yaw || 0 );
		const b = { p, s, q, pos: new V3( p.x, p.y, p.z ).add( _a.copy( s.com ).applyQuaternion( q ) ), v: new V3(), w: new V3(), prev: new V3(), asleep: false, still: 0, age: 0, tHit: 0, ground: false, nearB: true, obs: [], obsT: 0 };
		b.prev.copy( b.pos );
		p.body = b; p.fallen = true;
		this.bodies.push( b );
		// too many awake at once: the one that has been flying longest lies down
		const awake = this.bodies.filter( o => ! o.asleep );
		if ( awake.length > this.maxAwake ) this.sleep( awake.reduce( ( a, o ) => o.age > a.age ? o : a ) );
		return b;

	}

	// the bodies of a chunk that is being unloaded
	drop( test ) { this.bodies = this.bodies.filter( b => { if ( ! test( b.p ) ) return true; b.p.body = null; return false; } ); }

	sleep( b ) { b.asleep = true; b.v.set( 0, 0, 0 ); b.w.set( 0, 0, 0 ); b.still = 0; if ( b.p.mesh && b.p.mesh.computeBoundingSphere ) b.p.mesh.computeBoundingSphere(); }
	wake( b ) { b.asleep = false; b.still = 0; b.age = 0; }

	// I^-1 x in world axes
	invI( b, x, out ) {

		_qi.copy( b.q ).invert();
		return out.copy( x ).applyQuaternion( _qi ).applyMatrix3( b.s.inv ).applyQuaternion( b.q );

	}

	velAt( b, r, out ) { return out.crossVectors( b.w, r ).add( b.v ); }

	// how much speed along n an impulse of 1 at arm r gives the body
	kOf( b, r, n ) { return 1 / b.s.m + _t.crossVectors( this.invI( b, _w.crossVectors( r, n ), _w ), r ).dot( n ); }

	push( b, r, J ) { b.v.addScaledVector( J, 1 / b.s.m ); b.w.add( this.invI( b, _w.crossVectors( r, J ), _w ) ); }

	// a contact with something that does not move: point c, normal n (out of the obstacle), depth pen
	hit( b, c, n, pen, e = 0.25, fr = 0.55 ) {

		if ( pen > 0 ) b.pos.addScaledVector( n, Math.min( pen, 0.6 ) );
		if ( n.y > 0.7 ) b.ground = true; // it lies on this (the ground, a flat roof, a deck)
		const r = _e.subVectors( c, b.pos ), v = this.velAt( b, r, _v ), vn = v.dot( n );
		if ( vn >= 0 ) return 0;
		const j = - ( 1 + ( vn > - 1.2 ? 0 : e ) ) * vn / this.kOf( b, r, n );
		const J = _f.copy( n ).multiplyScalar( j );
		const vt = v.addScaledVector( n, - vn ), vtl = vt.length();
		if ( vtl > 1e-3 ) { vt.divideScalar( vtl ); J.addScaledVector( vt, - Math.min( fr * j, vtl / this.kOf( b, r, vt ) ) ); }
		this.push( b, r, J );
		this.bang( b, - vn, c );
		return j;

	}

	bang( b, speed, at ) {

		if ( speed < 3.5 || b.tHit > 0 || ! this.onHit ) return;
		b.tHit = 0.18;
		this.onHit( Math.min( 1, speed / 22 ) * Math.min( 1, 0.35 + b.s.m / 150 ), at );

	}

	// ---- one body against the world ----
	world1( b, h ) {

		const W = this.world, s = b.s;
		// the centre never passes through a wall (always tested: it costs one ray, and a body shoved by the car may have no
		// building within reach at its last look round)
		{

			const d = _a.subVectors( b.pos, b.prev ), L = d.length();
			if ( L > 1e-4 ) {

				const hit = this.ray( b.prev, d.divideScalar( L ), L + 0.06 );
				if ( hit ) {

					const n = _n.copy( hit.face.normal ); if ( n.dot( d ) > 0 ) n.negate();
					b.pos.copy( hit.point ).addScaledVector( n, 0.07 );
					const vn = b.v.dot( n ); if ( vn < 0 ) { b.v.addScaledVector( n, - 1.3 * vn ); b.w.multiplyScalar( 0.6 ); this.bang( b, - vn, hit.point ); }

				}

			}

		}

		// from here the centre is known to be on the right side of every wall: the next test starts at this point, so a push
		// by another body or by the car in between is tested too
		b.prev.copy( b.pos );
		b.ground = false;
		for ( const pt of s.pts ) {

			const c = _c.copy( pt.p ).applyQuaternion( b.q ).add( b.pos );
			// ground
			const gy = W.ground( c.x, c.z, c.y + 0.5 );
			if ( c.y - pt.r < gy ) { b.ground = true; this.hit( b, _p.set( c.x, gy, c.z ), _n.set( 0, 1, 0 ), gy - ( c.y - pt.r ), 0.22, 0.6 ); c.copy( pt.p ).applyQuaternion( b.q ).add( b.pos ); }
			if ( b.nearB ) {

				// a wall between the centre and this point: the point is through it
				const d = _a.subVectors( c, b.pos ), L = d.length();
				let done = false;
				if ( L > 0.05 ) {

					const hit = this.ray( b.pos, d.divideScalar( L ), L + pt.r );
					if ( hit ) {

						const n = _n.copy( hit.face.normal ); if ( n.dot( d ) > 0 ) n.negate();
						const pen = pt.r - _q.subVectors( c, hit.point ).dot( n );
						if ( pen > 0 ) { this.hit( b, _p.copy( hit.point ), n, pen, 0.3, 0.5 ); done = true; c.copy( pt.p ).applyQuaternion( b.q ).add( b.pos ); }

					}

				}

				// a fat part beside a wall
				if ( ! done && pt.r >= 0.15 ) {

					const cl = W.closest( c, pt.r, _q );
					if ( cl && cl.distance > 1e-3 ) { const n = _n.subVectors( c, _q ).divideScalar( cl.distance ); this.hit( b, _p.copy( _q ), n, pt.r - cl.distance, 0.3, 0.5 ); c.copy( pt.p ).applyQuaternion( b.q ).add( b.pos ); }

				}

			}

			// bridge parapets, tunnel and retaining walls (the world's test is for a ball of 0.62 m)
			if ( W.barrier ) { const pen = W.barrier( c, _n ) - ( 0.62 - pt.r ); if ( pen > 0 ) this.hit( b, _p.copy( c ).addScaledVector( _n, - pt.r ), _n, pen, 0.3, 0.5 ); }

		}

		// standing things: trees, furniture, parked cars (upright cylinders)
		for ( const o of b.obs ) {

			if ( o.fallen && ! o.solid ) continue;
			_A.set( o.x, o.y, o.z ); _B.set( o.x, o.y + o.h, o.z );
			for ( const cp of s.caps ) {

				_C.copy( cp.a ).applyQuaternion( b.q ).add( b.pos ); _D.copy( cp.b ).applyQuaternion( b.q ).add( b.pos );
				const d2 = segSeg( _C, _D, _A, _B, _c1, _c2 ), min = cp.r + o.r;
				if ( d2 >= min * min ) continue;
				const d = Math.sqrt( d2 ), n = _n;
				if ( d > 1e-4 ) n.subVectors( _c1, _c2 ).divideScalar( d ); else n.set( b.pos.x - o.x, 0, b.pos.z - o.z ).normalize();
				const r = _e.subVectors( _c1, b.pos ), vn = this.velAt( b, r, _v ).dot( n );
				// hard enough: that one goes flying too
				if ( o.fell && ! o.solid && o.type > 0 && shapeOf( o.type ) && vn < - 3 && - vn * s.m > 2.2 * shapeOf( o.type ).m + 60 * o.r ) { o.fell( b.v.x, b.v.z ); break; }
				this.hit( b, _p.copy( _c1 ).addScaledVector( n, - cp.r ), n.clone(), min - d, 0.3, 0.4 );

			}

		}

	}

	ray( o, dir, far ) {

		let best = null;
		_ray.origin.copy( o ); _ray.direction.copy( dir );
		for ( const m of this.world.nearMeshes( o.x, o.z ) ) {

			const bt = m.geometry.boundsTree;
			if ( ! bt ) continue;
			const hit = bt.raycastFirst( _ray, THREE.DoubleSide, 0, best ? best.distance : far );
			if ( hit && hit.distance <= far && ( ! best || hit.distance < best.distance ) ) best = hit;

		}

		return best;

	}

	// ---- two bodies ----
	pair( a, b ) {

		if ( a.asleep && b.asleep ) return;
		const R = a.s.R + b.s.R;
		if ( a.pos.distanceToSquared( b.pos ) > R * R ) return;
		for ( const ca of a.s.caps ) {

			_A.copy( ca.a ).applyQuaternion( a.q ).add( a.pos ); _B.copy( ca.b ).applyQuaternion( a.q ).add( a.pos );
			for ( const cb of b.s.caps ) {

				_C.copy( cb.a ).applyQuaternion( b.q ).add( b.pos ); _D.copy( cb.b ).applyQuaternion( b.q ).add( b.pos );
				const d2 = segSeg( _A, _B, _C, _D, _c1, _c2 ), min = ca.r + cb.r;
				if ( d2 >= min * min ) continue;
				const d = Math.sqrt( d2 ), n = _n; // from b to a
				if ( d > 1e-4 ) n.subVectors( _c1, _c2 ).divideScalar( d ); else n.subVectors( a.pos, b.pos ).normalize();
				const c = _p.copy( _c2 ).addScaledVector( n, cb.r - ( min - d ) / 2 );
				const ra = _a.subVectors( c, a.pos ), rb = _b.subVectors( c, b.pos );
				const vn = _v.copy( this.velAt( a, ra, _v ) ).sub( this.velAt( b, rb, _q ) ).dot( n );
				// one that lies still is as good as fixed until it is hit hard
				const fa = a.asleep && vn > - 1.2, fb = b.asleep && vn > - 1.2;
				const ia = fa ? 0 : 1 / a.s.m, ib = fb ? 0 : 1 / b.s.m, pen = min - d;
				if ( ia + ib === 0 ) continue;
				if ( n.y > 0.5 ) a.ground = true; else if ( n.y < - 0.5 ) b.ground = true; // one lying on the other may come to rest there
				a.pos.addScaledVector( n, pen * ia / ( ia + ib ) ); b.pos.addScaledVector( n, - pen * ib / ( ia + ib ) );
				if ( vn >= 0 ) continue;
				const k = ( fa ? 0 : this.kOf( a, ra, n ) ) + ( fb ? 0 : this.kOf( b, rb, n ) );
				const j = - ( 1 + ( vn > - 1.2 ? 0 : 0.3 ) ) * vn / k, J = _f.copy( n ).multiplyScalar( j );
				if ( ! fa ) { if ( a.asleep ) this.wake( a ); this.push( a, ra, J ); }
				if ( ! fb ) { if ( b.asleep ) this.wake( b ); this.push( b, rb, J.negate() ); }
				this.bang( a.asleep ? b : a, - vn, c );

			}

		}

	}

	// ---- the car: one of its body balls (centre c, radius R) against everything knocked down. Called from Vehicle.collide()
	car( veh, c, R ) {

		for ( const b of this.bodies ) {

			const reach = b.s.R + R;
			if ( b.pos.distanceToSquared( c ) > reach * reach ) continue;
			for ( const cp of b.s.caps ) {

				_C.copy( cp.a ).applyQuaternion( b.q ).add( b.pos ); _D.copy( cp.b ).applyQuaternion( b.q ).add( b.pos );
				const d2 = segSeg( _C, _D, c, c, _c1, _c2 ), min = cp.r + R;
				if ( d2 >= min * min ) continue;
				const d = Math.sqrt( d2 ), n = _n; // from the car to the body
				if ( d > 1e-4 ) n.subVectors( _c1, c ).divideScalar( d ); else n.subVectors( b.pos, c ).normalize();
				// never wedge a thing under the car: push it along and up, not into the ground
				if ( n.y < 0 ) { n.y = 0; if ( n.lengthSq() < 1e-4 ) n.set( 0, 1, 0 ); else n.normalize(); }
				const at = _p.copy( _c1 ).addScaledVector( n, - cp.r ), r = _e.subVectors( at, b.pos );
				const vc = _q.crossVectors( veh.angVel, _a.subVectors( at, veh.pos ) ).add( veh.vel );
				const vn = this.velAt( b, r, _v ).sub( vc ).dot( n ), mc = veh.mass || 1300, pen = min - d;
				b.pos.addScaledVector( n, pen * mc / ( mc + b.s.m ) );
				veh.pos.addScaledVector( n, - Math.min( 0.2, pen * b.s.m / ( mc + b.s.m ) ) );
				if ( vn >= 0 ) continue;
				if ( b.asleep ) this.wake( b );
				const j = - 1.35 * vn / ( this.kOf( b, r, n ) + 1 / mc ), J = _f.copy( n ).multiplyScalar( j );
				// the car's side slides along it
				const vt = _v.addScaledVector( n, - vn ), vtl = vt.length();
				if ( vtl > 1e-3 ) J.addScaledVector( vt, - Math.min( 0.3 * j, vtl * b.s.m * 0.5 ) / vtl );
				this.push( b, r, J );
				veh.vel.addScaledVector( J, - 1 / mc );
				if ( - vn > 6 && b.s.m > 60 ) veh.impact = Math.max( veh.impact || 0, Math.min( 0.6, - vn / 30 * b.s.m / 120 ) );
				this.bang( b, - vn * 0.7, at );

			}

		}

	}

	step( dt ) {

		if ( ! this.bodies.length ) return;
		dt = Math.min( dt, 0.05 );
		const W = this.world, n = Math.max( 1, Math.ceil( dt / H - 1e-6 ) ), h = dt / n;
		const live = this.bodies.filter( b => ! b.asleep );
		for ( const b of live ) {

			b.age += dt; b.tHit -= dt;
			// what stands around it, and is a building within reach at all (asked a few times a second)
			if ( ( b.obsT -= dt ) <= 0 ) {

				b.obsT = 0.12;
				const reach = b.s.R + 1 + b.v.length() * 0.15;
				b.obs = W.treesNear ? W.treesNear( b.pos.x, b.pos.z, reach + 1.5, [] ) : [];
				b.nearB = !! ( W.closest && W.closest( b.pos, reach + 1, _q ) );

			}

		}

		for ( let k = 0; k < n; k ++ ) {

			for ( const b of live ) {

				if ( b.asleep ) continue;
				b.v.y -= G * h;
				const sp = b.v.length(); if ( sp > 60 ) b.v.multiplyScalar( 60 / sp );
				const wl = b.w.length(); if ( wl > 40 ) b.w.multiplyScalar( 40 / wl );
				b.pos.addScaledVector( b.v, h );
				if ( wl > 1e-5 ) { _dq.setFromAxisAngle( _a.copy( b.w ).divideScalar( wl ), Math.min( wl, 40 ) * h ); b.q.premultiply( _dq ).normalize(); }
				b.v.multiplyScalar( 1 - 0.1 * h ); b.w.multiplyScalar( 1 - ( b.ground ? 2.2 : 0.3 ) * h );
				this.world1( b, h );
				if ( ! ( b.pos.x === b.pos.x && b.v.x === b.v.x && b.q.x === b.q.x ) ) { b.pos.copy( b.prev ); b.q.identity(); this.sleep( b ); }

			}

			const B = this.bodies;
			for ( let i = 0; i < B.length; i ++ ) for ( let j = i + 1; j < B.length; j ++ ) this.pair( B[ i ], B[ j ] );

		}

		for ( const b of this.bodies ) {

			if ( b.asleep ) continue;
			// at rest on the ground for half a second: it lies there
			if ( b.ground && b.v.lengthSq() < 0.09 && b.w.lengthSq() < 0.5 ) { if ( ( b.still += dt ) > 0.5 ) this.sleep( b ); } else b.still = 0;
			if ( b.age > 25 && b.ground ) this.sleep( b ); // something that will not settle (wedged on a kerb)
			this.write( b.p );

		}

	}

	// where the prop's model goes: fills position and quaternion of the model's origin
	pose( b, pos, quat ) { quat.copy( b.q ); pos.copy( b.s.com ).applyQuaternion( b.q ).negate().add( b.pos ); }

}
