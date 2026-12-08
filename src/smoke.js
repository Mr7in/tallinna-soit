import * as THREE from 'three';

// Tyre smoke (Martin, 7 Dec 2026): white smoke from a tyre that slides hard on asphalt, paving or setts.
// Cheap on purpose: one instanced mesh, one draw call, a ring of puffs. A puff is written once when it is born (start,
// velocity, birth time, life, sizes, seed); the vertex shader moves, grows, turns and fades it from the clock, so the CPU
// does nothing per puff per frame. The mesh is hidden when no puff is alive. Each tier sets how many puffs there may be
// (quality.js `smoke`); fewer puffs are drawn bigger so the cloud reads the same.
//   - billboards built in world space from the camera's axes, so the ground fade works on true heights: a puff fades
//     out where it would cut into the street (no hard line where the cloud meets the asphalt)
//   - lit from above: the upper side of a puff takes the sun, the lower one stays grey
//   - faded near the camera and kept small on screen (fewer pixels painted over and over when the chase camera drives
//     into its own cloud)
const RING = 320, LIFE = 4.2;

function puffTexture() {

	const N = 128, c = document.createElement( 'canvas' ); c.width = c.height = N;
	const g = c.getContext( '2d' ), img = g.createImageData( N, N ), d = img.data;
	// a soft blob made of a few overlapping lumps, with billow noise so it does not read as a disc
	let seed = 7; const rnd = () => ( seed = ( seed * 16807 ) % 2147483647 ) / 2147483647;
	const lumps = [ [ 0, 0, 0.55 ] ];
	for ( let i = 0; i < 6; i ++ ) { const a = rnd() * 6.283, r = 0.2 + rnd() * 0.18; lumps.push( [ Math.cos( a ) * r, Math.sin( a ) * r, 0.26 + rnd() * 0.16 ] ); }
	const grid = [];
	for ( let i = 0; i < 17 * 17; i ++ ) grid.push( rnd() );
	const noise = ( x, y ) => {

		const fx = Math.floor( x ), fy = Math.floor( y ), tx = x - fx, ty = y - fy, sx = tx * tx * ( 3 - 2 * tx ), sy = ty * ty * ( 3 - 2 * ty );
		const G = ( i, j ) => grid[ ( ( j & 15 ) * 17 ) + ( i & 15 ) ];
		return ( G( fx, fy ) * ( 1 - sx ) + G( fx + 1, fy ) * sx ) * ( 1 - sy ) + ( G( fx, fy + 1 ) * ( 1 - sx ) + G( fx + 1, fy + 1 ) * sx ) * sy;

	};

	for ( let y = 0; y < N; y ++ ) for ( let x = 0; x < N; x ++ ) {

		const u = x / N * 2 - 1, v = y / N * 2 - 1;
		let a = 0;
		for ( const [ lx, ly, r ] of lumps ) { const q = Math.hypot( u - lx, v - ly ) / r; if ( q < 1 ) a = Math.max( a, ( 1 - q * q ) ** 1.6 ); }
		const n = noise( x / 16, y / 16 ) * 0.6 + noise( x / 8, y / 8 ) * 0.3 + noise( x / 4, y / 4 ) * 0.1;
		a *= 0.55 + 0.75 * n;
		a *= Math.max( 0, 1 - Math.hypot( u, v ) ** 4 ); // never reaches the quad's edge
		const k = ( y * N + x ) * 4;
		d[ k ] = d[ k + 1 ] = d[ k + 2 ] = 255; d[ k + 3 ] = Math.min( 255, a * 255 );

	}

	g.putImageData( img, 0, 0 );
	const t = new THREE.CanvasTexture( c );
	t.colorSpace = THREE.NoColorSpace;
	return t;

}

export class Smoke {

	constructor( scene ) {

		const base = new THREE.PlaneGeometry( 2, 2 );
		const g = new THREE.InstancedBufferGeometry();
		g.index = base.index; g.setAttribute( 'position', base.attributes.position );
		this.a0 = new THREE.InstancedBufferAttribute( new Float32Array( RING * 4 ), 4 ).setUsage( THREE.DynamicDrawUsage ); // x y z birth
		this.a1 = new THREE.InstancedBufferAttribute( new Float32Array( RING * 4 ), 4 ).setUsage( THREE.DynamicDrawUsage ); // velocity, life
		this.a2 = new THREE.InstancedBufferAttribute( new Float32Array( RING * 4 ), 4 ).setUsage( THREE.DynamicDrawUsage ); // size0 size1 alpha seed
		this.a0.array.fill( - 1e6 );
		g.setAttribute( 'a0', this.a0 ); g.setAttribute( 'a1', this.a1 ); g.setAttribute( 'a2', this.a2 );
		g.instanceCount = RING;
		this.material = new THREE.ShaderMaterial( {
			transparent: true, depthWrite: false, fog: true,
			uniforms: THREE.UniformsUtils.merge( [ THREE.UniformsLib.fog, {
				uT: { value: 0 }, uMap: { value: null }, uWind: { value: new THREE.Vector3( 0.45, 0, 0.2 ) },
				uLit: { value: new THREE.Vector3( 2.6, 2.6, 2.55 ) }, uShade: { value: new THREE.Vector3( 1.35, 1.4, 1.48 ) },
			} ] ),
			vertexShader: `attribute vec4 a0; attribute vec4 a1; attribute vec4 a2;
				uniform float uT; uniform vec3 uWind;
				varying vec2 vUv; varying float vA; varying float vH;
				#include <fog_pars_vertex>
				void main() {
					float age = uT - a0.w, t = age / a1.w;
					if ( t <= 0.0 || t >= 1.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); vA = 0.0; return; }
					// thrown out with what the tyre gave it, slowed by the air; then it rises and drifts with the wind
					vec3 p = a0.xyz + a1.xyz * ( 1.0 - exp( - 1.8 * age ) ) / 1.8 + uWind * age + vec3( 0.0, 0.22 * age + 0.035 * age * age, 0.0 );
					float sz = mix( a2.x, a2.y, 1.0 - ( 1.0 - t ) * ( 1.0 - t ) );
					// never more than about a fifth of the view across (8 Dec 2026: a cloud between the chase camera and the car was
					// big quads over the whole screen, layer on layer, 4.5 ms of GPU at 5120 x 1440)
					sz = min( sz, 0.2 * distance( p, cameraPosition ) + 0.3 );
					p.y += sz * 0.28; // its middle rides above the street, the lower edge fades into it (below)
					float ang = a2.w * 6.283 + age * ( a2.w - 0.5 ) * 0.9, c = cos( ang ), s = sin( ang );
					vec2 q = vec2( c * position.x - s * position.y, s * position.x + c * position.y );
					vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
					vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
					vec3 wp = p + ( right * position.x + up * position.y ) * sz;
					vUv = q * 0.5 + 0.5;
					vH = position.y;
					float ground = smoothstep( 0.0, 0.45 + sz * 0.12, wp.y - a0.y + 0.05 );
					float near = smoothstep( 2.0, 6.5, distance( wp, cameraPosition ) );
					vA = a2.z * smoothstep( 0.0, 0.05, t ) * pow( 1.0 - t, 1.3 ) * ground * near;
					vec4 mvPosition = viewMatrix * vec4( wp, 1.0 );
					gl_Position = projectionMatrix * mvPosition;
					#include <fog_vertex>
				}`,
			fragmentShader: `uniform sampler2D uMap; uniform vec3 uLit; uniform vec3 uShade;
				varying vec2 vUv; varying float vA; varying float vH;
				#include <fog_pars_fragment>
				void main() {
					if ( vA <= 0.002 ) discard;
					float d = texture2D( uMap, vUv ).a;
					float a = d * vA;
					if ( a < 0.004 ) discard;
					// lit from above, the thin edges let more light through than the dense middle
					vec3 col = mix( uShade, uLit, clamp( 0.5 + 0.5 * vH + 0.25 * ( 1.0 - d ), 0.0, 1.0 ) );
					gl_FragColor = vec4( col, a );
				#include <fog_fragment>
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
				}`,
		} );
		this.material.uniforms.uMap.value = puffTexture();
		this.mesh = new THREE.Mesh( g, this.material );
		this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; this.mesh.visible = false;
		this.mesh.matrixAutoUpdate = false;
		scene.add( this.mesh );
		this.g = g;
		this.t = 0; this.next = 0; this.lastBorn = - 1e6; this.cap = 220;
		this.acc = [ 0, 0, 0, 0 ];
		this.lo = - 1; this.hi = - 1; this.wrap = false;
		this.count = 0; // puffs since the page loaded (test tools)

	}

	// how many puffs the tier allows (fewer are drawn bigger)
	setMax( n ) {

		n = Math.max( 0, Math.min( RING, n | 0 ) );
		if ( n === this.cap ) return;
		this.cap = n; this.next = 0;
		this.a0.array.fill( - 1e6 ); this.a0.needsUpdate = true;
		this.g.instanceCount = Math.max( 1, n );

	}

	// wheel w smokes this frame with k 0..1 at p (contact point), v: the car's velocity (m/s), dt: the frame's time
	emit( w, k, p, v, dt ) {

		if ( k <= 0 || this.cap === 0 ) { this.acc[ w ] = 0; return; }
		// a full smoking tyre lays about this many puffs a second, scaled to the ring so it never runs out in a long drift
		const rate = k * ( this.cap / LIFE ) * 0.42;
		this.acc[ w ] += rate * dt;
		const big = Math.sqrt( 220 / Math.max( 40, this.cap ) );
		while ( this.acc[ w ] >= 1 ) {

			this.acc[ w ] -= 1;
			const i = this.next, r = Math.random, o = i * 4;
			this.next = ( this.next + 1 ) % this.cap;
			const A0 = this.a0.array, A1 = this.a1.array, A2 = this.a2.array;
			const back = r() * dt; // spread over the frame: no clumps at high speed
			A0[ o ] = p.x - v.x * back + ( r() - 0.5 ) * 0.25; A0[ o + 1 ] = p.y; A0[ o + 2 ] = p.z - v.z * back + ( r() - 0.5 ) * 0.25;
			A0[ o + 3 ] = this.t - back;
			A1[ o ] = v.x * 0.25 + ( r() - 0.5 ) * 2.6; A1[ o + 1 ] = 0.4 + r() * 0.7; A1[ o + 2 ] = v.z * 0.25 + ( r() - 0.5 ) * 2.6;
			A1[ o + 3 ] = LIFE * ( 0.6 + 0.4 * r() ) * ( 0.7 + 0.3 * k );
			A2[ o ] = ( 0.55 + 0.35 * r() ) * big; A2[ o + 1 ] = ( 3.2 + 2.6 * r() ) * ( 0.65 + 0.45 * k ) * big;
			A2[ o + 2 ] = ( 0.34 + 0.2 * r() ) * ( 0.35 + 0.65 * Math.sqrt( k ) ) * Math.min( 1.6, big ); A2[ o + 3 ] = r();
			if ( this.lo < 0 ) { this.lo = this.hi = i; } else if ( i === 0 && this.hi === this.cap - 1 ) this.wrap = true; else this.hi = i;
			if ( this.wrap ) { this.lo = 0; this.hi = this.cap - 1; }
			this.lastBorn = this.t;
			this.count ++;

		}

	}

	update( dt ) {

		this.t += dt;
		this.material.uniforms.uT.value = this.t;
		if ( this.lo >= 0 ) {

			for ( const a of [ this.a0, this.a1, this.a2 ] ) {

				if ( this.lo <= this.hi ) a.addUpdateRange( this.lo * 4, ( this.hi - this.lo + 1 ) * 4 ); else a.addUpdateRange( 0, this.cap * 4 );
				a.needsUpdate = true;

			}

			this.lo = this.hi = - 1; this.wrap = false;

		}

		this.mesh.visible = this.t - this.lastBorn < LIFE * 1.05;

	}

}
