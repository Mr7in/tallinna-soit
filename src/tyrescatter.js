import * as THREE from 'three';

// Tyre walls a car drives through (Martin, 9 Dec 2026: "the whole point of a tyre wall is that you drive through it and the
// tyres fly apart"). A stack is an instance of its wall's InstancedMesh and a soft post in treesNear: a hit faster than about
// 10 km/h (vehicle.collide's knock rule) hides that one instance and throws its tyres, one by one, into a single shared
// InstancedMesh (one draw call for every loose tyre in the game). A loose tyre flies, tumbles, bounces on world.ground and
// settles lying flat; it stays there for the session. Only tyres still moving are stepped, and the instance buffer is sent
// to the card only on frames where one moved, so a wall nobody touches costs nothing.
//   initScatter( scene, world ) once; tickScatter( dt ) once a frame;
//   post = stackPost( mesh, index, x, y, z, n, colour )  -> push it into the site's cells (treesNear)

const MAX = 384; // loose tyres kept; the oldest is reused when they run out
const R = 0.1; // half a tyre's height: it lies on the ground with its middle this far up
let mesh = null, world = null, used = 0, next = 0;
const live = []; // moving tyres
const T = []; // per slot: { p, v, q, w, t, moving }
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3( 1, 1, 1 ), _c = new THREE.Color(), _a = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale( 0, 0, 0 );
const FLAT = new THREE.Vector3( 0, 1, 0 );

// one car tyre lying flat (its axle up), with the hole through the middle
function tyreGeo() {

	const P = [ [ 0.25, - 0.1 ], [ 0.31, - 0.065 ], [ 0.325, 0 ], [ 0.31, 0.065 ], [ 0.25, 0.1 ], [ 0.215, 0.09 ], [ 0.2, 0 ], [ 0.215, - 0.09 ], [ 0.25, - 0.1 ] ];
	return new THREE.LatheGeometry( P.map( ( [ x, y ] ) => new THREE.Vector2( x, y ) ), 10 );

}

export function initScatter( scene, w ) {

	world = w;
	mesh = new THREE.InstancedMesh( tyreGeo(), new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.95, metalness: 0 } ), MAX );
	mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.userData.sh = 1; // moves: never in the kept shadow map
	// one hidden instance from the start, so the program is compiled with the scene behind the loading screen, not mid-drive
	mesh.setMatrixAt( 0, ZERO ); mesh.setColorAt( 0, _c.setHex( 0x1b1b1c ) );
	mesh.count = 1;
	scene.add( mesh );

}

// a stack as a post the car can knock over: hides its instance in `src` and throws its `n` tyres when hit
export function stackPost( src, index, x, y, z, n, color, h, r ) {

	const it = { fallen: false };
	const post = { type: - 1, solid: false, x, z, y, h, r, fallen: false, item: it, loss: 0.035, tyres: true,
		fell( dx, dz, sp = 8 ) {

			if ( it.fallen ) return;
			it.fallen = post.fallen = true;
			src.setMatrixAt( index, ZERO ); src.instanceMatrix.needsUpdate = true;
			throwStack( x, y, z, n, color, dx, dz, sp );

		} };
	return post;

}

function throwStack( x, y, z, n, color, dx, dz, sp ) {

	if ( ! mesh ) return;
	const l = Math.hypot( dx, dz ) || 1; dx /= l; dz /= l;
	const s = Math.min( sp, 45 );
	for ( let k = 0; k < n; k ++ ) {

		const i = next; next = ( next + 1 ) % MAX; used = Math.max( used, i + 1 );
		const old = T[ i ]; if ( old && old.moving ) { old.moving = false; const j = live.indexOf( i ); if ( j >= 0 ) live.splice( j, 1 ); }
		// the lower tyres are hit hardest, the top ones fly up and over
		const f = 0.45 + 0.35 * Math.random() - 0.08 * k, side = ( Math.random() - 0.5 ) * ( 0.25 + 0.1 * k ) * s;
		const t = {
			p: new THREE.Vector3( x, y + R + 0.2 * k, z ),
			v: new THREE.Vector3( dx * s * f - dz * side, 1.2 + Math.random() * 1.5 + 0.05 * s * ( 0.4 + 0.4 * k ), dz * s * f + dx * side ),
			q: new THREE.Quaternion().setFromAxisAngle( _a.set( Math.random() - 0.5, 0, Math.random() - 0.5 ).normalize(), Math.random() * 0.6 ),
			w: new THREE.Vector3( ( Math.random() - 0.5 ) * 14, ( Math.random() - 0.5 ) * 6, ( Math.random() - 0.5 ) * 14 ),
			t: 0, moving: true,
		};
		T[ i ] = t; live.push( i );
		mesh.setColorAt( i, _c.setHex( color ) );

	}

	mesh.count = Math.max( mesh.count, used );
	if ( mesh.instanceColor ) mesh.instanceColor.needsUpdate = true;

}

export function tickScatter( dt ) {

	if ( ! live.length || ! mesh ) return;
	dt = Math.min( dt, 0.05 );
	for ( let j = live.length - 1; j >= 0; j -- ) {

		const i = live[ j ], t = T[ i ];
		t.t += dt;
		t.v.y -= 9.81 * dt;
		t.p.addScaledVector( t.v, dt );
		// tumble: turn by the spin, which air and the ground slowly take off
		const wl = t.w.length();
		if ( wl > 1e-3 ) { _q.setFromAxisAngle( _a.copy( t.w ).divideScalar( wl ), wl * dt ); t.q.premultiply( _q ); }
		const g = world.ground( t.p.x, t.p.z, t.p.y + 0.5 );
		if ( t.p.y - R < g ) {

			t.p.y = g + R;
			if ( t.v.y < 0 ) t.v.y = - t.v.y * 0.32;
			t.v.x *= 0.62; t.v.z *= 0.62; t.w.multiplyScalar( 0.55 );
			// on the ground a tyre falls over onto a side
			_a.set( 0, 1, 0 ).applyQuaternion( t.q );
			_q.setFromUnitVectors( _a, _a.y < 0 ? FLAT.clone().negate() : FLAT );
			t.q.premultiply( _q.slerp( new THREE.Quaternion(), 0.65 ) );
			if ( t.v.lengthSq() < 0.5 || t.t > 6 ) {

				// lying flat where it stopped
				_a.set( 0, 1, 0 ).applyQuaternion( t.q );
				t.q.premultiply( _q.setFromUnitVectors( _a, _a.y < 0 ? FLAT.clone().negate() : FLAT ) );
				t.moving = false; live.splice( j, 1 );

			}

		}

		mesh.setMatrixAt( i, _m.compose( t.p, t.q, _s ) );

	}

	mesh.instanceMatrix.needsUpdate = true;

}
