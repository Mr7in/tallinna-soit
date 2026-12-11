import * as THREE from 'three';
const LEAF_DEEP = new THREE.Color( 0.82, 0.88, 0.8 );
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Real tree models (Gravel Rally tree pack by Deni S., CC BY 4.0) for the trees closest to the car.
// Every few frames the nearest lidar trees get a species model each, drawn instanced; the simple procedural
// crowns of exactly those trees are collapsed in their vertex shader, so each tree is drawn once.
// Further away the procedural trees stay: they cost almost nothing.

const SPECIES = {
	// Tallinn's trees: limes (hornbeam model, the same dense oval crown) and maples (plane model) line most streets, then
	// birch in the yards, some oak in the parks and poplars in the old windbreaks
	decid: [ 'hornbeam', 'hornbeam', 'hornbeam', 'plane', 'plane', 'birch', 'birch', 'oak', 'poplar' ],
	conif: [ 'pine', 'pine2' ],
	bush: [ 'hazel', 'bush', 'thicket' ],
};
const BUSH = 3.5;

// Smooth tree detail (Martin, 7 Dec 2026: at 200 km/h through a forest the trees flickered: empty horizon, then blobs, then
// the detailed models popping in). Nothing is swapped in one frame any more; every change is a dissolve by distance:
//  - near: inside r0 a tree is its real model, beyond r1 the simple crown, between them the two share the pixels by an
//    ordered dither (the same screen pattern in both, one keeps what the other drops: never a hole, never both)
//  - far: trees fade in between f0 and f1, and f1 stays inside the trees that are built, so a chunk whose trees arrive
//    late is never seen appearing; it dissolves in as the edge moves out over it.
// The centre is the car, set every frame (World.treeFade); per tree the distance of its instance origin decides.
const fadeNear = { value: new THREE.Vector4( 0, 0, - 2, - 1 ) }; // x, z, r0, r1
const fadeFar = { value: new THREE.Vector2( 1e6, 2e6 ) }; // f0, f1
export const treeFade = { near: fadeNear.value, far: fadeFar.value };
export const fadeUniforms = { near: fadeNear, far: fadeFar }; // the same uniforms for the tree cards (treecards.js)
const ORIGIN_GLSL = `
	vec4 tO = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
	float tD = length( tO.xz - uNear.xy );
	vTreeSeed = fract( sin( dot( floor( tO.xz * 2.0 + 0.5 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	vTreeNear = 1.0 - smoothstep( uNear.z, uNear.w, tD );`;
const DITHER_GLSL = 'float tN = fract( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) + vTreeSeed );';
const DECL_V = '#include <common>\nuniform vec4 uNear; uniform vec2 uFar; varying float vTreeNear; varying float vTreeFar; varying float vTreeSeed;';
const DECL_F = '#include <common>\nvarying float vTreeNear; varying float vTreeFar; varying float vTreeSeed;';
// the simple trees (crowns, trunks): mode 'far'; their shadow: mode 'depth' (hidden inside the middle of the band, no dither)
const HIDE_GLSL = mode => `#include <begin_vertex>
vTreeNear = 0.0; vTreeFar = 1.0; vTreeSeed = 0.0;
#ifdef USE_INSTANCING
{${ ORIGIN_GLSL }
	vTreeFar = 1.0 - smoothstep( uFar.x, uFar.y, tD );
	${ mode === 'depth' ? 'if ( tD < 0.5 * ( uNear.z + uNear.w ) || vTreeFar <= 0.0 ) transformed *= 0.0;' : 'if ( vTreeNear >= 0.999 || vTreeFar <= 0.0 ) transformed *= 0.0;' }
}
#endif`;

export function patchHide( mat, mode = 'far' ) {

	const prev = mat.onBeforeCompile;
	mat.onBeforeCompile = ( sh, r ) => {

		if ( prev ) prev.call( mat, sh, r );
		sh.uniforms.uNear = fadeNear; sh.uniforms.uFar = fadeFar;
		sh.vertexShader = sh.vertexShader.replace( '#include <common>', DECL_V ).replace( '#include <begin_vertex>', HIDE_GLSL( mode ) );
		if ( mode !== 'depth' ) sh.fragmentShader = sh.fragmentShader.replace( '#include <common>', DECL_F ).replace( '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{ ${ DITHER_GLSL } if ( tN < vTreeNear || tN >= vTreeFar ) discard; }` );

	};
	mat.customProgramCacheKey = () => 'treefade-' + mode;
	mat.needsUpdate = true;
	return mat;

}

// the near models: drawn where the simple crown of the same tree is dropped
export function patchNear( mat ) {

	const prev = mat.onBeforeCompile, key0 = mat.customProgramCacheKey;
	mat.onBeforeCompile = ( sh, r ) => {

		if ( prev ) prev.call( mat, sh, r );
		sh.uniforms.uNear = fadeNear; sh.uniforms.uFar = fadeFar;
		sh.vertexShader = sh.vertexShader.replace( '#include <common>', DECL_V ).replace( '#include <begin_vertex>', `#include <begin_vertex>
vTreeNear = 1.0; vTreeFar = 1.0; vTreeSeed = 0.0;
#ifdef USE_INSTANCING
{${ ORIGIN_GLSL }
	if ( vTreeNear <= 0.0 ) transformed *= 0.0;
}
#endif` );
		sh.fragmentShader = sh.fragmentShader.replace( '#include <common>', DECL_F ).replace( '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{ ${ DITHER_GLSL } if ( tN >= vTreeNear ) discard; }` );

	};
	const k0 = key0 ? key0.call( mat ) : '';
	mat.customProgramCacheKey = () => k0 + '|treenear';
	mat.needsUpdate = true;
	return mat;

}

// Wind (Dec 2026): every tree sways a little, the top more than the foot (bend ~ height^2), each tree on its own phase
// from where it stands, in slow gusts; leaves and needles also flutter. `k` scales the bend for the geometry's units
// (near models are in metres, the far crowns are unit shapes scaled by their instance).
export const wind = { value: 0 };
export function windTick( dt ) { wind.value += dt; }
export function patchWind( mat, k = 0.0007, flutter = 0 ) {

	const prev = mat.onBeforeCompile, key0 = mat.customProgramCacheKey;
	mat.onBeforeCompile = ( sh, r ) => {

		if ( prev ) prev.call( mat, sh, r );
		sh.uniforms.uWind = wind;
		sh.vertexShader = sh.vertexShader.replace( '#include <common>', '#include <common>\nuniform float uWind;' ).replace( '#include <begin_vertex>', `#include <begin_vertex>
{
#ifdef USE_INSTANCING
	vec3 wp = vec3( instanceMatrix[ 3 ][ 0 ], instanceMatrix[ 3 ][ 1 ], instanceMatrix[ 3 ][ 2 ] );
#else
	vec3 wp = vec3( modelMatrix[ 3 ][ 0 ], modelMatrix[ 3 ][ 1 ], modelMatrix[ 3 ][ 2 ] );
#endif
	float ph = uWind * 1.3 + wp.x * 0.071 + wp.z * 0.053;
	float gust = 0.65 + 0.35 * sin( uWind * 0.31 + wp.x * 0.004 + wp.z * 0.003 );
	float y = max( 0.0, transformed.y ), b = ${ k.toFixed( 6 ) } * y * y * gust;
	transformed.x += ( sin( ph ) + 0.35 * sin( ph * 2.3 ) ) * b;
	transformed.z += ( cos( ph * 0.83 ) * 0.7 ) * b;
	${ flutter ? `transformed += normal * ( ${ flutter.toFixed( 4 ) } * sin( uWind * 7.0 + dot( transformed, vec3( 3.1, 2.3, 2.7 ) ) ) * gust );` : '' }
}` );

	};
	const k0 = key0 ? key0.call( mat ) : '';
	mat.customProgramCacheKey = () => k0 + '|wind' + k + '|' + flutter;
	mat.needsUpdate = true;
	return mat;

}

// shadow-map version of the same, so hidden crowns cast no shadow either
export const hiddenDepth = patchHide( new THREE.MeshDepthMaterial( { depthPacking: THREE.RGBADepthPacking } ), 'depth' );

const hash = i => { const s = Math.sin( i * 127.1 + 311.7 ) * 43758.5453; return s - Math.floor( s ); };

export class Foliage {

	constructor( world ) {

		this.world = world;
		this.lib = null;
		this.R = 130;
		this.max = 650;
		this.sel = [];
		this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._qy = new THREE.Quaternion();
		this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._up = new THREE.Vector3( 0, 1, 0 );

	}

	// how far and how many (the graphics tier sets it, also while driving; `max` is only the size of the instance buffers)
	setDetail( R, cap ) { this.R = R; this.cap = Math.min( this.max, cap ); this.last = null; }

	async load( url = './models/trees.glb' ) {

		const loader = new GLTFLoader();
		loader.setMeshoptDecoder( MeshoptDecoder );
		const gltf = await loader.loadAsync( url );
		gltf.scene.updateMatrixWorld( true );
		const lib = {};
		for ( const node of gltf.scene.children ) {

			const meshes = [];
			node.traverse( o => { if ( o.isMesh ) meshes.push( o ); } );
			const h = node.userData.h || new THREE.Box3().setFromObject( node ).max.y;
			const ims = meshes.map( m => {

				const mat = m.material;
				if ( mat.map ) mat.map.anisotropy = 4;
				// the compressed mesh keeps its dequantization in the node transform: bake it into float geometry,
				// because instance matrices replace the node transform
				const g = m.geometry.clone();
				for ( const k of [ 'position', 'normal', 'tangent' ] ) {

					const a = g.getAttribute( k ); if ( ! a ) continue;
					const n = a.itemSize, f = new Float32Array( a.count * n );
					for ( let i = 0; i < a.count; i ++ ) { f[ i * n ] = a.getX( i ); f[ i * n + 1 ] = a.getY( i ); f[ i * n + 2 ] = a.getZ( i ); if ( n === 4 ) f[ i * n + 3 ] = a.getW( i ); }
					g.setAttribute( k, new THREE.BufferAttribute( f, n ) );

				}

				g.applyMatrix4( m.matrixWorld ); // every species stands at the origin of the file
				g.computeBoundingSphere();
				// leaves and needles flutter on top of the sway
				// light comes through a crown: without this the shaded side of a leaf card was near black under the noon sun, and
				// the model stood out dark against the same tree's far card (treecards.js)
				if ( ! mat.userData.wind && mat.map && /leaf|leaves|needle|foli|branch/i.test( mat.name || '' ) && mat.emissive ) { mat.emissiveMap = mat.map; mat.emissive.setRGB( 0.075, 0.115, 0.04 ); }
				// deeper summer green (visual target, 11 Dec 2026): set on the model's own material before the far cards are
				// drawn from it (treecards.js takes `color` as the tint), so near model and far card change together
				if ( ! mat.userData.wind && /leaf|leaves|needle|foli|branch/i.test( mat.name || '' ) ) { if ( mat.color ) mat.color.multiply( LEAF_DEEP ); if ( mat.emissive ) mat.emissive.multiply( LEAF_DEEP ); }
				if ( ! mat.userData.wind ) { mat.userData.wind = 1; patchNear( mat ); patchWind( mat, 0.0007, /leaf|leaves|needle|foli|branch/i.test( mat.name || '' ) ? 0.025 : 0 ); }
				const im = new THREE.InstancedMesh( g, mat, this.max );
				im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
				im.userData.sh = 1;
				this.world.group.add( im );
				return im;

			} );
			lib[ node.name ] = { h, ims, n: 0 };

		}

		this.lib = lib;
		this.last = null;

	}

	species( T, i ) {

		const h = T.h[ i ], r = hash( i * 7 + Math.round( T.x[ i ] * 3 ) );
		if ( h < BUSH ) return SPECIES.bush[ Math.floor( r * SPECIES.bush.length ) ];
		if ( T.conif[ i ] ) return SPECIES.conif[ Math.floor( r * SPECIES.conif.length ) ];
		const s = SPECIES.decid[ Math.floor( r * SPECIES.decid.length ) ];
		return s === 'poplar' && h < 12 ? 'birch' : s;

	}

	// pick the nearest trees around (x, z): called a few times a second
	update( x, z ) {

		const W = this.world;
		if ( ! this.lib || ! W.ready ) return;
		const R2 = this.R * this.R, cand = [];
		const [ cx, cy ] = W.chunkOf( x, z );
		const span = Math.ceil( this.R / W.manifest.chunk ) + 1;
		for ( let dy = - span; dy <= span; dy ++ ) for ( let dx = - span; dx <= span; dx ++ ) {

			const c = W.chunks.get( ( cx + dx ) + '_' + ( cy + dy ) ), T = c && c.alive && c.treeData;
			if ( ! T || c.treesLod < 0 ) continue;
			for ( let i = 0; i < T.n; i ++ ) {

				if ( T.gone[ i ] ) continue;
				const ex = T.x[ i ] - x, ez = T.z[ i ] - z, d2 = ex * ex + ez * ez;
				if ( d2 < R2 ) cand.push( { d2, T, i } );

			}

		}

		let thr = R2;
		const cap = this.cap ?? this.max;
		if ( cand.length > cap ) { cand.sort( ( a, b ) => a.d2 - b.d2 ); thr = cap ? cand[ cap ].d2 : 0; cand.length = cap; }
		this.sel = cand;
		this.cx = x; this.cz = z; this.reach = Math.sqrt( thr ); // models stand for every tree within `reach` of ( cx, cz )
		this.write();

	}

	// instance matrices of the chosen trees (also every frame while a knocked tree is falling)
	write() {

		if ( ! this.lib ) return;
		for ( const k in this.lib ) this.lib[ k ].n = 0;
		const { _m: m, _q: q, _qy: qy, _p: p, _s: s } = this;
		for ( const { T, i } of this.sel ) {

			const sp = this.lib[ this.species( T, i ) ];
			if ( ! sp ) continue;
			const k = sp.n ++;
			const r = hash( i * 13.7 + T.z[ i ] );
			qy.setFromAxisAngle( this._up, r * Math.PI * 2 );
			const f = T.fallen[ i ] && T.fall && T.fall[ i ];
			if ( f ) q.setFromAxisAngle( f.axis, f.angle ).multiply( qy ); else q.copy( qy );
			const sc = Math.max( 0.35, T.h[ i ] / sp.h ), wide = 0.85 + 0.3 * hash( i * 3.1 );
			s.set( sc * wide, sc, sc * wide );
			p.set( T.x[ i ], T.y[ i ] - 0.05, T.z[ i ] );
			m.compose( p, q, s );
			for ( const im of sp.ims ) im.setMatrixAt( k, m );

		}

		for ( const k in this.lib ) {

			const sp = this.lib[ k ];
			for ( const im of sp.ims ) { im.count = sp.n; im.instanceMatrix.needsUpdate = true; }

		}

	}

}
