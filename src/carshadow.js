import * as THREE from 'three';

// The player's car's shadow, drawn as the car projected onto the ground along the sun (8 Dec 2026).
//
// Why: the sun's shadow map is now kept between frames and drawn again only every few metres (main.js `shadowCache`): the
// shadow pass drew every building, tree and the car into it each frame, about 180 draw calls and 2 M triangles, 2 ms of
// JS and 3 ms of GPU on Martin's desktop. A car moves every frame, so it cannot be in a kept map; it gets this instead:
// all of its meshes merged into one position-only geometry (one draw call), flattened onto the plane of the ground
// under it in the vertex shader, black with a fixed alpha. The stencil keeps every pixel to one layer, so where the
// car's own parts overlap in the projection the shadow does not get darker. What it cannot do: fall onto a kerb's face
// or a wall (it lies on the plane), and shade the car itself (the wheel wells have their dark liners for that).

const VERT = `uniform vec3 uSun; uniform vec4 uPlane;
void main() {
	vec4 w = modelMatrix * vec4( position, 1.0 );
	vec3 n = uPlane.xyz;
	float t = ( dot( n, w.xyz ) - uPlane.w ) / max( dot( n, uSun ), 0.2 );
	vec3 p = w.xyz - uSun * t + n * 0.035;
	gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;
const FRAG = `uniform float uAlpha;
void main() {
	gl_FragColor = vec4( 0.0, 0.0, 0.0, uAlpha );
}`;

export class CarShadow {

	constructor( sunDir ) {

		this.material = new THREE.ShaderMaterial( {
			vertexShader: VERT, fragmentShader: FRAG,
			uniforms: { uSun: { value: sunDir.clone().normalize() }, uPlane: { value: new THREE.Vector4( 0, 1, 0, 0 ) }, uAlpha: { value: 0.5 } },
			transparent: true, depthWrite: false, fog: false,
			polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 8,
			stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
			stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp,
		} );
		this.mesh = null;
		this._n = new THREE.Vector3(); this._a = new THREE.Vector3(); this._b = new THREE.Vector3();

	}

	// merge every opaque mesh of the car (positions only, in the car root's frame) into one geometry
	build( root, scene ) {

		this.dispose( scene );
		root.updateMatrixWorld( true );
		const inv = new THREE.Matrix4().copy( root.matrixWorld ).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
		const parts = [];
		let total = 0;
		root.traverse( o => {

			if ( ! o.isMesh || o.isInstancedMesh || ! o.geometry || ! o.geometry.attributes.position ) return;
			const mat = Array.isArray( o.material ) ? o.material[ 0 ] : o.material;
			if ( ! mat || mat.transparent && mat.opacity < 0.6 ) return; // glass, glows
			if ( o.userData.noCast ) return;
			m.multiplyMatrices( inv, o.matrixWorld );
			const g = o.geometry, pos = g.attributes.position, idx = g.index;
			const n = idx ? idx.count : pos.count;
			parts.push( { pos, idx, m: m.clone(), n } );
			total += n;

		} );
		if ( ! total ) return null;
		const out = new Float32Array( total * 3 );
		let k = 0;
		for ( const p of parts ) {

			for ( let i = 0; i < p.n; i ++ ) {

				const j = p.idx ? p.idx.getX( i ) : i;
				v.fromBufferAttribute( p.pos, j ).applyMatrix4( p.m );
				out[ k ++ ] = v.x; out[ k ++ ] = v.y; out[ k ++ ] = v.z;

			}

		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute( 'position', new THREE.BufferAttribute( out, 3 ) );
		const mesh = this.mesh = new THREE.Mesh( geo, this.material );
		mesh.frustumCulled = false;
		mesh.renderOrder = 7; // after the soft contact shadow (6)
		mesh.matrixAutoUpdate = false;
		mesh.userData.sh = 1; // never tagged as a shadow caster or receiver
		scene.add( mesh );
		return mesh;

	}

	// every frame: follow the car's root; the plane goes through the ground under the car's middle, square to the car's own
	// up (the car stands on its wheels, so its up is the ground's; ground samples round the car caught the top of a wall
	// or a kerb and tilted the plane)
	update( root, groundY, up, visible, alpha ) {

		const s = this.mesh;
		if ( ! s ) return;
		s.visible = visible && alpha > 0.01;
		if ( ! s.visible ) return;
		s.matrix.copy( root.matrixWorld ); s.matrixWorld.copy( root.matrixWorld );
		const p = root.position, n = this._n.copy( up );
		if ( n.y < 0.75 ) n.set( 0, 1, 0 );
		this.material.uniforms.uPlane.value.set( n.x, n.y, n.z, n.x * p.x + n.y * groundY + n.z * p.z );
		this.material.uniforms.uAlpha.value = alpha;

	}

	dispose( scene ) {

		if ( ! this.mesh ) return;
		scene.remove( this.mesh );
		this.mesh.geometry.dispose();
		this.mesh = null;

	}

}
