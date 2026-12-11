// The cockpit view (Martin, 11 Dec 2026): the camera at the driver's eyes, the car's own steering wheel turning with the
// front wheels (as many turns lock to lock as the real car), the driver's arms on the wheel and on the gear lever, his
// feet on the pedals, live needles in the dash. Scope: project doc claude/salongivaade-skoop.md.
//
// Data: src/cockpit-data.json (scripts/cockpit/build-data.py): per car the steering wheel's centre c, its axis n (towards
// the driver), rim radius R, the slab along the axis its parts lie in, lock-to-lock turns, and whether the model has a
// wheel of its own (own) or ours is drawn. Body frame: +x the car's left, +y up from the ground, +z forward.
//
// The model's wheel is cut out of the shell once per model (splitWheel, when the model loads, before anything builds a
// bounds tree on it): every triangle wholly inside the wheel's cylinder moves to its own geometry (same attributes, own
// index), so buildCar can hang it on a pivot that turns about the axis.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import DATA from './cockpit-data.json';

export const COCKPIT = DATA;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();

// eye point of a car (body frame): behind and above the wheel; hand corrections in EYE (dx, dy, dz)
const EYE = {
	f40: [ 0, - 0.02, 0.02 ],
	gryaris: [ 0, - 0.04, 0 ],
};

// ---------- the steering wheel ----------

// scene: the loaded model (gltf.scene, matrices updated). Takes the wheel's triangles out of the shell's geometry.
export function splitWheel( scene, id ) {

	const d = DATA[ id ];
	const body = scene.children.find( c => c.name === 'body' );
	if ( ! d || ! d.own || ! body ) return;
	const C = new THREE.Vector3( ...d.c ), N = new THREE.Vector3( ...d.n ).normalize();
	const R2 = ( d.R + 0.012 ) ** 2, [ s0, s1 ] = d.slab;
	const inside = p => { _u.copy( p ).sub( C ); const a = _u.dot( N ); if ( a < s0 || a > s1 ) return false; _u.addScaledVector( N, - a ); return _u.lengthSq() <= R2; };
	const parts = [];
	let k = - 1;
	body.traverse( o => {

		if ( ! o.isMesh ) return;
		k ++;
		const g = o.geometry, pos = g.attributes.position, M = o.matrixWorld;
		const n = pos.count, In = new Uint8Array( n );
		// quick reject: the mesh's bounds must reach the wheel
		if ( ! g.boundingBox ) g.computeBoundingBox();
		const bb = g.boundingBox.clone().applyMatrix4( M );
		if ( bb.distanceToPoint( C ) > d.R + 0.1 ) return;
		for ( let i = 0; i < n; i ++ ) In[ i ] = inside( _v.fromBufferAttribute( pos, i ).applyMatrix4( M ) ) ? 1 : 0;
		const idx = g.index ? g.index.array : Array.from( { length: n }, ( _, i ) => i );
		const keep = [], take = [];
		for ( let t = 0; t < idx.length; t += 3 ) {

			const a = idx[ t ], b = idx[ t + 1 ], c = idx[ t + 2 ];
			( In[ a ] && In[ b ] && In[ c ] ? take : keep ).push( a, b, c );

		}

		if ( ! take.length ) return;
		const Arr = n > 65535 ? Uint32Array : Uint16Array;
		g.setIndex( new THREE.BufferAttribute( new Arr( keep ), 1 ) );
		g.boundingSphere = null; g.boundingBox = null;
		const w = new THREE.BufferGeometry();
		for ( const name in g.attributes ) w.setAttribute( name, g.attributes[ name ] );
		w.setIndex( new THREE.BufferAttribute( new Arr( take ), 1 ) );
		w.computeBoundingSphere();
		parts.push( { k, geo: w, matrix: M.clone() } );

	} );
	scene.userData.steer = parts;

}

// our own wheel for the models that came without one: a leather rim, three spokes and a boss (in the wheel's frame:
// axis +z towards the driver)
function ownWheel( R ) {

	const g = new THREE.Group();
	const leather = new THREE.MeshStandardMaterial( { color: 0x141416, roughness: 0.7 } );
	const metal = new THREE.MeshStandardMaterial( { color: 0x6b6e73, roughness: 0.35, metalness: 0.8 } );
	g.add( new THREE.Mesh( new THREE.TorusGeometry( R - 0.014, 0.014, 8, 40 ), leather ) );
	for ( const a of [ 0, Math.PI, - Math.PI / 2 ] ) {

		const s = new THREE.Mesh( new THREE.BoxGeometry( R - 0.04, 0.032, 0.008 ), metal );
		s.position.set( Math.cos( a ) * ( R / 2 ), Math.sin( a ) * ( R / 2 ), - 0.012 ); s.rotation.z = a; g.add( s );

	}

	const boss = new THREE.Mesh( new THREE.CylinderGeometry( 0.05, 0.055, 0.05, 20 ).rotateX( Math.PI / 2 ), leather );
	boss.position.z = - 0.01; g.add( boss );
	const cap = new THREE.Mesh( new THREE.CircleGeometry( 0.036, 20 ), new THREE.MeshStandardMaterial( { color: 0x2a2c30, roughness: 0.45, metalness: 0.3 } ) );
	cap.position.z = 0.016; g.add( cap );
	g.traverse( o => { if ( o.isMesh ) o.userData.sh = 1; } );
	return g;

}

// body: the car's body group; meshes: the shell's meshes in traverse order (their per-car materials); shift: the shell's
// offset in the body frame. Returns { pivot, set( angle ) } or null.
export function makeSteer( id, model, body, meshes, shift ) {

	const d = DATA[ id ];
	if ( ! d ) return null;
	const C = new THREE.Vector3( ...d.c ).add( shift ), N = new THREE.Vector3( ...d.n ).normalize();
	const pivot = new THREE.Group();
	pivot.position.copy( C );
	const base = new THREE.Quaternion().setFromUnitVectors( new THREE.Vector3( 0, 0, 1 ), N ); // the wheel's frame: +z = N
	const inner = new THREE.Group(); pivot.add( inner );
	if ( d.own ) {

		const parts = model && model.userData.steer;
		if ( ! parts || ! parts.length ) return null;
		const toPivot = new THREE.Matrix4().makeTranslation( - d.c[ 0 ], - d.c[ 1 ], - d.c[ 2 ] );
		for ( const p of parts ) {

			const src = meshes[ p.k ];
			if ( ! src ) continue;
			const m = new THREE.Mesh( p.geo, src.material );
			m.matrixAutoUpdate = false; m.matrix.multiplyMatrices( toPivot, p.matrix );
			m.castShadow = false; m.receiveShadow = true; m.userData.sh = 1;
			inner.add( m );

		}

	} else {

		const w = ownWheel( d.R );
		w.quaternion.copy( base );
		inner.add( w );

	}

	body.add( pivot );
	const turnMax = d.turns * Math.PI; // either way from the middle
	const e = EYE[ id ] || [ 0, 0, 0 ];
	const eye = C.clone().add( new THREE.Vector3( e[ 0 ], 0.31 + e[ 1 ], - 0.56 + e[ 2 ] ) );
	return {
		pivot, C, N, R: d.R, turnMax, eye, side: Math.sign( C.x ),
		angle: 0,
		// k: the front wheels' angle over the lock (-1..1, + = to the left)
		set( k ) { this.angle = k * turnMax; inner.quaternion.setFromAxisAngle( N, this.angle ); },
	};

}

// ---------- the driver ----------
// Sketchfab "Race Car Driver - Low Poly" (tomkart), built by scripts/cockpit/build-driver.mjs into public/models/driver.glb:
// pieces in metres grouped by segment, joints in the extras. Here it is skinned onto a small skeleton (one bone per
// segment; the sleeve, one piece from shoulder to cuff, bends at the elbow) and posed every frame by aiming the bones.

let driverAsset = null, driverLoading = null;
export function loadDriver() {

	if ( driverAsset ) return Promise.resolve( driverAsset );
	return driverLoading = driverLoading || new GLTFLoader().loadAsync( './models/driver.glb' ).then( g => {

		const root = g.scene.getObjectByName( 'driver' ) || g.scene;
		const J = {}; for ( const k in root.userData.joints ) J[ k ] = new THREE.Vector3( ...root.userData.joints[ k ] );
		driverAsset = { scene: g.scene, J };
		return driverAsset;

	} ).catch( e => { console.warn( 'driver', e ); return null; } );

}

const BONES = [ 'root', 'spine', 'head', 'uarm_l', 'farm_l', 'hand_l', 'uarm_r', 'farm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r' ];
const BI = Object.fromEntries( BONES.map( ( b, i ) => [ b, i ] ) );

// basis quaternion: x' = d (the bone's direction), y' = side ⟂ d
const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
function basis( d, side, q ) {

	_a.copy( d ).normalize();
	_b.copy( side ).addScaledVector( _a, - side.dot( _a ) ); if ( _b.lengthSq() < 1e-8 ) _b.set( 0, 0, 1 ).addScaledVector( _a, - _a.z ); _b.normalize();
	_c.crossVectors( _a, _b );
	_m.makeBasis( _a, _b, _c );
	return q.setFromRotationMatrix( _m );

}

export class Driver {

	constructor( asset ) {

		const J = this.J = {};
		for ( const k in asset.J ) J[ k ] = asset.J[ k ].clone();
		// the elbow: 53 % of the way from shoulder to wrist (the model's sleeve is one piece)
		for ( const s of [ 'l', 'r' ] ) J[ 'elbow_' + s ] = J[ 'shoulder_' + s ].clone().lerp( J[ 'wrist_' + s ], 0.53 );
		this.group = new THREE.Group();
		// bones in the rest pose (world = model frame), all unrotated
		const jp = { root: J.pelvis, spine: J.pelvis, head: J.neck, uarm_l: J.shoulder_l, farm_l: J.elbow_l, hand_l: J.wrist_l, uarm_r: J.shoulder_r, farm_r: J.elbow_r, hand_r: J.wrist_r,
			thigh_l: J.hip_l, shin_l: J.knee_l, foot_l: J.ankle_l, thigh_r: J.hip_r, shin_r: J.knee_r, foot_r: J.ankle_r };
		const parent = { spine: 'root', head: 'spine', uarm_l: 'spine', farm_l: 'uarm_l', hand_l: 'farm_l', uarm_r: 'spine', farm_r: 'uarm_r', hand_r: 'farm_r',
			thigh_l: 'root', shin_l: 'thigh_l', foot_l: 'shin_l', thigh_r: 'root', shin_r: 'thigh_r', foot_r: 'shin_r' };
		this.bones = BONES.map( b => { const o = new THREE.Bone(); o.name = b; return o; } );
		for ( const b of BONES ) {

			const o = this.bones[ BI[ b ] ];
			if ( parent[ b ] ) { this.bones[ BI[ parent[ b ] ] ].add( o ); o.position.copy( jp[ b ] ).sub( jp[ parent[ b ] ] ); } else o.position.copy( jp[ b ] );

		}

		this.rest = jp;
		this.group.add( this.bones[ 0 ] );
		this.group.updateMatrixWorld( true );
		this.skeleton = new THREE.Skeleton( this.bones );
		this.head = [];
		asset.scene.updateMatrixWorld( true );
		asset.scene.traverse( o => {

			if ( ! o.isMesh ) return;
			const seg = o.parent.name;
			const g = o.geometry.clone(); g.applyMatrix4( o.matrixWorld );
			const P = g.attributes.position, n = P.count;
			const si = new Uint16Array( n * 4 ), sw = new Float32Array( n * 4 );
			for ( let i = 0; i < n; i ++ ) {

				let b0 = seg, b1 = seg, t = 0;
				if ( seg === 'torso' ) b0 = b1 = 'spine';
				_v.fromBufferAttribute( P, i );
				const sd = seg.slice( - 1 );
				if ( seg.startsWith( 'uarm' ) ) {

					// the sleeve bends at the elbow: blended over 6 cm round it
					const S = J[ 'shoulder_' + sd ], E = J[ 'elbow_' + sd ];
					_w.copy( J[ 'wrist_' + sd ] ).sub( S ); const L = _w.length(); _w.divideScalar( L );
					const e = E.clone().sub( S ).dot( _w ), x = _v.clone().sub( S ).dot( _w );
					t = THREE.MathUtils.smoothstep( x, e - 0.03, e + 0.03 ); b1 = 'farm_' + sd;

				}

				if ( seg.startsWith( 'thigh' ) ) {

					const K = J[ 'knee_' + sd ]; t = THREE.MathUtils.smoothstep( K.y + 0.06 - _v.y, 0, 0.06 ) * 0.5; b1 = 'shin_' + sd;

				}

				si[ i * 4 ] = BI[ b0 ]; si[ i * 4 + 1 ] = BI[ b1 ]; sw[ i * 4 ] = 1 - t; sw[ i * 4 + 1 ] = t;

			}

			g.setAttribute( 'skinIndex', new THREE.Uint16BufferAttribute( si, 4 ) );
			g.setAttribute( 'skinWeight', new THREE.Float32BufferAttribute( sw, 4 ) );
			const mat = o.material.clone(); mat.side = THREE.FrontSide;
			if ( /trasparent|glass/i.test( mat.name ) ) { mat.transparent = true; mat.opacity = 0.55; }
			const m = new THREE.SkinnedMesh( g, mat );
			m.bind( this.skeleton, new THREE.Matrix4() );
			m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.userData.sh = 1;
			this.group.add( m );
			if ( seg === 'head' || /HANS/i.test( mat.name ) ) this.head.push( m );

		} );
		this.shift = { t: 1, from: 0, to: 0, side: 'r' };
		this.pedal = { thr: 0, brk: 0, clu: 0 };

	}

	showHead( on ) { for ( const m of this.head ) m.visible = on; }

	// aim bone b (world rotation wanted: rest direction dRest -> d, rest side sRest -> side)
	aim( b, dRest, d, sRest, side, parentQ ) {

		const q0 = basis( dRest, sRest, new THREE.Quaternion() ), q1 = basis( d, side, new THREE.Quaternion() );
		const qw = q1.multiply( q0.invert() );
		const bone = this.bones[ BI[ b ] ];
		bone.quaternion.copy( parentQ ).invert().multiply( qw );
		return qw;

	}

	// lay the driver into a car. p: { eye, C, N, R, side (+1 = he sits on the left), angle (the wheel's turn), shift (0..1 hand
	// at the lever), thr, brk, clu (0..1) }
	pose( p ) {

		const J = this.J, R = this.rest, b = this.bones;
		const recline = 0.3; // back leaning 17 degrees
		const qSpine = new THREE.Quaternion().setFromAxisAngle( _u.set( 1, 0, 0 ), - recline );
		// the pelvis where the eye comes to the car's eye point
		const pel = p.eye.clone().sub( J.eye.clone().sub( J.pelvis ).applyQuaternion( qSpine ) );
		b[ 0 ].position.copy( pel ); b[ 0 ].quaternion.identity();
		b[ BI.spine ].quaternion.copy( qSpine );
		b[ BI.head ].quaternion.identity();
		const W = J0 => J0.clone().sub( J.pelvis ).applyQuaternion( qSpine ).add( pel ); // a point fixed to the torso -> body frame

		// ---- arms: the hands on the rim at a quarter to three, turning with the wheel up to 110 degrees ----
		const N = p.N, C = p.C;
		const U = _u.set( 1, 0, 0 ).addScaledVector( N, - N.x ).normalize().clone(); // the wheel's "left" in its plane
		const V = new THREE.Vector3().crossVectors( U, N ).negate(); // its "up": U x N points down
		const th = THREE.MathUtils.clamp( p.angle, - 1.0, 1.0 ); // further round the hands let the rim slide through them
		for ( const s of [ 'l', 'r' ] ) {

			const sg = s === 'l' ? 1 : - 1; // the driver's left hand is on the wheel's +x side
			const phi = ( s === 'l' ? 0.17 : Math.PI - 0.17 ) + th;
			let G = C.clone().addScaledVector( U, Math.cos( phi ) * p.R ).addScaledVector( V, Math.sin( phi ) * p.R );
			const lever = ( p.side > 0 ? 'r' : 'l' ) === s ? p.shift : 0; // the hand nearer the middle works the lever
			if ( lever > 0 ) G.lerp( p.knob, lever );
			const S = W( J[ 'shoulder_' + s ] );
			// the hand comes from the driver's side, fingers round the rim forward
			const dh = G.clone().sub( S ).normalize().addScaledVector( N, - 0.6 ).normalize();
			if ( lever > 0 ) dh.lerp( new THREE.Vector3( 0, - 1, 0.25 ).normalize(), lever ).normalize();
			const Lg = J[ 'grip_' + s ].distanceTo( J[ 'wrist_' + s ] ), L1 = J[ 'elbow_' + s ].distanceTo( J[ 'shoulder_' + s ] ), L2 = J[ 'wrist_' + s ].distanceTo( J[ 'elbow_' + s ] );
			const Wr = G.clone().addScaledVector( dh, - Lg );
			// two-bone reach: the elbow drops down and out
			const toW = Wr.clone().sub( S ); let dist = toW.length();
			dist = Math.min( dist, ( L1 + L2 ) * 0.999 ); toW.setLength( dist );
			const a = ( L1 * L1 - L2 * L2 + dist * dist ) / ( 2 * dist ), h = Math.sqrt( Math.max( 0, L1 * L1 - a * a ) );
			const dir = toW.clone().normalize();
			const pole = new THREE.Vector3( sg * 0.8, - 1, - 0.2 ).addScaledVector( dir, - new THREE.Vector3( sg * 0.8, - 1, - 0.2 ).dot( dir ) ).normalize();
			const E = S.clone().addScaledVector( dir, a ).addScaledVector( pole, h );
			const Wp = S.clone().add( toW );
			// bone aims; rest directions from the rest joints, the side reference is the bend (pole) for the arm
			const restUp = J[ 'elbow_' + s ].clone().sub( J[ 'shoulder_' + s ] ), restFo = J[ 'wrist_' + s ].clone().sub( J[ 'elbow_' + s ] ), restH = J[ 'grip_' + s ].clone().sub( J[ 'wrist_' + s ] );
			const fwd = new THREE.Vector3( 0, 0, 1 );
			const qU = this.aim( 'uarm_' + s, restUp, E.clone().sub( S ), fwd, pole.clone().negate(), qSpine );
			const qF = this.aim( 'farm_' + s, restFo, Wp.clone().sub( E ), fwd, pole.clone().negate(), qU );
			// the palm faces the middle of the wheel (rest: the palm faces his thigh, -x for the left hand)
			const palm = C.clone().sub( G ); if ( lever > 0 ) palm.lerp( new THREE.Vector3( - sg, 0, 0 ), lever );
			this.aim( 'hand_' + s, restH, dh, new THREE.Vector3( - sg, 0, 0 ), palm, qF );

		}

		// ---- legs: heels on the floor, feet on the pedals ----
		const qR = new THREE.Quaternion();
		for ( const s of [ 'l', 'r' ] ) {

			const sg = s === 'l' ? 1 : - 1;
			const H = W( J[ 'hip_' + s ] );
			// the right foot covers throttle and brake, the left one the clutch (driver on the left; mirrored on the right)
			const right = ( s === 'r' ) === ( p.side > 0 );
			const press = right ? Math.max( p.thr, p.brk ) : p.clu;
			const across = right ? ( p.brk > p.thr ? - 0.02 : - 0.12 ) * p.side : 0.1 * p.side;
			const A = new THREE.Vector3( C.x + across - ( right ? 0 : 0 ), H.y - 0.13 + press * 0.02, H.z + 0.7 + press * 0.05 );
			const restT = J[ 'knee_' + s ].clone().sub( J[ 'hip_' + s ] ), restS = J[ 'ankle_' + s ].clone().sub( J[ 'knee_' + s ] ), restF = J[ 'toe_' + s ].clone().sub( J[ 'ankle_' + s ] );
			const L1 = restT.length(), L2 = restS.length();
			const toA = A.clone().sub( H ); let dist = Math.min( toA.length(), ( L1 + L2 ) * 0.995 ); toA.setLength( dist );
			const a = ( L1 * L1 - L2 * L2 + dist * dist ) / ( 2 * dist ), h = Math.sqrt( Math.max( 0, L1 * L1 - a * a ) );
			const dir = toA.clone().normalize();
			const up = new THREE.Vector3( sg * 0.15, 1, 0 ); const pole = up.addScaledVector( dir, - up.dot( dir ) ).normalize();
			const K = H.clone().addScaledVector( dir, a ).addScaledVector( pole, h );
			const Ap = H.clone().add( toA );
			const fwd = new THREE.Vector3( 0, 0, 1 );
			const qT = this.aim( 'thigh_' + s, restT, K.clone().sub( H ), fwd, pole, qR );
			const qS = this.aim( 'shin_' + s, restS, Ap.clone().sub( K ), fwd, pole, qT );
			// the foot leans up on the pedal, flatter when pressed
			const fd = new THREE.Vector3( 0, 0.75 - press * 0.35, 1 );
			this.aim( 'foot_' + s, restF, fd, new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( 0, 1, - 0.3 ), qS );

		}

	}

}

// ---------- the dials: a live rev counter and speedometer laid over the car's own instruments ----------
export class Gauges {

	constructor() {

		const c = this.canvas = document.createElement( 'canvas' ); c.width = 512; c.height = 224;
		this.ctx = c.getContext( '2d' );
		this.tex = new THREE.CanvasTexture( c ); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
		const mat = new THREE.MeshBasicMaterial( { map: this.tex, transparent: true, toneMapped: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 4 } );
		this.mesh = new THREE.Mesh( new THREE.PlaneGeometry( 0.25, 0.25 * 224 / 512 ), mat );
		this.mesh.renderOrder = 3; this.mesh.userData.sh = 1;
		this.t = 1; this.last = '';

	}

	// lay it on the dash behind the wheel, facing the eye. body: the car's body group (meshes to aim at)
	place( body, steer, eye, skip ) {

		const target = steer.C.clone().addScaledVector( steer.N, - 0.12 ).add( new THREE.Vector3( 0, 0.075, 0 ) );
		const dir = target.clone().sub( eye ).normalize();
		const rc = new THREE.Raycaster( eye.clone(), dir.clone(), 0.2, 1.4 ); // (the ray keeps the vectors it is given)
		body.updateMatrixWorld( true );
		const inv = body.matrixWorld.clone().invert();
		rc.ray.applyMatrix4( body.matrixWorld );
		const hits = rc.intersectObject( body, true ).filter( h => h.object.isMesh && ! skip( h.object ) && ! h.object.material.transparent );
		let at = target;
		if ( hits.length ) at = hits[ 0 ].point.applyMatrix4( inv ).addScaledVector( dir, - 0.012 );
		const d = at.distanceTo( eye );
		this.mesh.position.copy( at );
		this.mesh.quaternion.setFromRotationMatrix( new THREE.Matrix4().lookAt( eye, at, new THREE.Vector3( 0, 1, 0 ) ) );
		this.mesh.scale.setScalar( THREE.MathUtils.clamp( d / 0.72, 0.6, 1.2 ) );
		body.add( this.mesh );

	}

	update( dt, rpm, redline, kmh, gear ) {

		this.t += dt;
		if ( this.t < 1 / 30 ) return;
		this.t = 0;
		const key = Math.round( rpm / 20 ) + ',' + Math.round( kmh ) + ',' + gear;
		if ( key === this.last ) return;
		this.last = key;
		const x = this.ctx, H = 224;
		x.clearRect( 0, 0, 512, H );
		const dial = ( cx, max, val, step, red, label, fmt ) => {

			const r = 100;
			x.save(); x.translate( cx, 112 );
			x.beginPath(); x.arc( 0, 0, r + 6, 0, Math.PI * 2 ); x.fillStyle = 'rgba(8,9,11,0.92)'; x.fill();
			x.lineWidth = 3; x.strokeStyle = '#3a3d44'; x.stroke();
			const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, ang = v => a0 + ( a1 - a0 ) * Math.min( 1, Math.max( 0, v / max ) );
			if ( red ) { x.beginPath(); x.arc( 0, 0, r - 8, ang( red ), a1 ); x.lineWidth = 10; x.strokeStyle = '#d0302a'; x.stroke(); }
			x.fillStyle = '#e9ecef'; x.strokeStyle = '#e9ecef'; x.font = '600 22px "Barlow Condensed", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
			for ( let v = 0; v <= max + 1e-6; v += step ) {

				const a = ang( v ); x.lineWidth = 3; x.beginPath(); x.moveTo( Math.cos( a ) * ( r - 2 ), Math.sin( a ) * ( r - 2 ) ); x.lineTo( Math.cos( a ) * ( r - 16 ), Math.sin( a ) * ( r - 16 ) ); x.stroke();
				x.fillText( fmt( v ), Math.cos( a ) * ( r - 32 ), Math.sin( a ) * ( r - 32 ) );
				const hv = v + step / 2; if ( hv < max ) { const b = ang( hv ); x.lineWidth = 1.5; x.beginPath(); x.moveTo( Math.cos( b ) * ( r - 2 ), Math.sin( b ) * ( r - 2 ) ); x.lineTo( Math.cos( b ) * ( r - 10 ), Math.sin( b ) * ( r - 10 ) ); x.stroke(); }

			}

			x.font = '500 15px "Barlow Condensed", sans-serif'; x.fillStyle = '#9aa1ab'; x.fillText( label, 0, 40 );
			const a = ang( val ); x.lineWidth = 5; x.strokeStyle = '#ff6a1a'; x.lineCap = 'round';
			x.beginPath(); x.moveTo( - Math.cos( a ) * 14, - Math.sin( a ) * 14 ); x.lineTo( Math.cos( a ) * ( r - 12 ), Math.sin( a ) * ( r - 12 ) ); x.stroke();
			x.beginPath(); x.arc( 0, 0, 9, 0, Math.PI * 2 ); x.fillStyle = '#1b1d21'; x.fill();
			x.restore();

		};
		const rmax = Math.ceil( ( redline + 1000 ) / 1000 ) * 1000;
		dial( 128, rmax, rpm, 1000, redline, 'RPM x1000', v => String( v / 1000 ) );
		const smax = kmh > 260 ? 340 : 280;
		dial( 384, smax, kmh, 20, 0, 'km/h', v => v % 40 === 0 ? String( v ) : '' );
		x.font = '700 30px "Barlow Condensed", sans-serif'; x.fillStyle = '#ffb02e'; x.textAlign = 'center';
		x.fillText( gear, 128, 170 ); x.fillText( String( Math.round( kmh ) ), 384, 170 );
		this.tex.needsUpdate = true;

	}

}
