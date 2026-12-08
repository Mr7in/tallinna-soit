import * as THREE from 'three';
import { fadeUniforms, wind } from './foliage.js';

// Tree cards (8 Dec 2026): one tree look at every distance. Every far tree used to be a flat-shaded blob (60..120
// triangles of crown, a cone stack or a pine ball, plus a trunk: three draw calls a chunk), which is what a street looked
// like from the driver's seat, and what turned into real trees with a visible change as the car came near.
// Now the real models (foliage.js) are drawn once into a picture atlas when the game loads, each species from eight sides
// and from above, and a far tree is a card of 4 triangles carrying the picture of its own species, turned and scaled exactly
// as its near model is, so the dissolve between the two (foliage.js treeFade) swaps like for like.
// Under every tree lies a soft leaf-shadow patch on the ground (2 triangles) wherever the tree is not in the shadow map:
// everywhere on the tiers without tree shadows, beyond the shadow box on the others.
//
// Cost against the old far trees: 6 triangles a tree instead of 100..170, two draw calls a chunk instead of three, one
// atlas texture (10 MB on the light tiers). The sun is fixed (summer noon), so nothing here is ever baked again.

export const CARD_SPECIES = [ 'hornbeam', 'plane', 'birch', 'oak', 'poplar', 'pine', 'pine2', 'hazel', 'bush', 'thicket' ];
const NA = 8, COLS = NA + 1, ROWS = CARD_SPECIES.length;

const BAKE_V = `
varying vec2 vUv; varying float vUp; varying vec3 vCol;
void main() {
	vUv = uv; vUp = normal.y;
	vCol = vec3( 1.0 );
	#ifdef USE_COLOR
		vCol = color.rgb;
	#endif
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
// albedo with the crown's own top-down shading (leaves facing the sky lighter than the underside); the sun is added per
// card in the game, from where the camera stands
const BAKE_F = `
uniform sampler2D map; uniform vec3 tint; uniform float cut; uniform float hasMap;
varying vec2 vUv; varying float vUp; varying vec3 vCol;
void main() {
	vec4 t = hasMap > 0.5 ? texture2D( map, vUv ) : vec4( 1.0 );
	if ( t.a < cut ) discard;
	float w = 0.5 + 0.5 * ( gl_FrontFacing ? vUp : - vUp );
	gl_FragColor = vec4( t.rgb * tint * vCol * ( 0.62 + 0.38 * w ), 1.0 );
}`;

const FADE_V = `
	float tD = length( org.xz - uNear.xy );
	vTreeSeed = fract( sin( dot( floor( org.xz * 2.0 + 0.5 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	vTreeNear = 1.0 - smoothstep( uNear.z, uNear.w, tD );
	vTreeFar = 1.0 - smoothstep( uFar.x, uFar.y, tD );`;
const DITHER = 'float tN = fract( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) + vTreeSeed );';

// the card and the top view of one tree; `depth` = the shadow pass (the card faces the sun: the shadow is the tree's outline)
const CARD_V = depth => `
uniform vec4 uNear; uniform vec2 uFar; uniform float uWind;
uniform vec2 uDim[ ${ ROWS } ];
varying vec2 vUv; varying float vTreeNear; varying float vTreeFar; varying float vTreeSeed; varying float vKeep; varying vec3 vN; varying float vTint;
#include <common>
#include <fog_pars_vertex>
void main() {
	vec3 org = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xyz;
	vec3 ax = instanceMatrix[ 0 ].xyz, ay = instanceMatrix[ 1 ].xyz, az = instanceMatrix[ 2 ].xyz;
	float sx = length( ax ), sy = length( ay );
	float sp = floor( instanceColor.r * 16.0 + 0.5 );
	vec2 dim = uDim[ int( sp ) ];
	${ FADE_V }
	vec3 up = sy > 0.0 ? ay / sy : vec3( 0.0, 1.0, 0.0 );
	vec3 toCam = isOrthographic ? vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] ) : cameraPosition - org;
	vec3 flt = toCam - up * dot( toCam, up );
	vec3 fwd = flt / max( length( flt ), 1e-4 );
	vec3 right = cross( up, fwd );
	float elev = dot( normalize( toCam ), up );
	float yaw = atan( - ax.z, ax.x );
	float j = floor( mod( ( atan( fwd.x, fwd.z ) - yaw ) / 6.2831853 * ${ NA }.0 + 0.5, ${ NA }.0 ) );
	float h = dim.y * sy, w = dim.x * sx;
	vec3 p;
	vKeep = 1.0;
	if ( position.z < 0.5 ) {

		float u = position.x, v = position.y;
		p = org + right * ( ( u - 0.5 ) * 2.0 * w ) + up * ( v * h );
		// the same sway as the near models (foliage.js patchWind): the top moves, the foot stands
		float ph = uWind * 1.3 + org.x * 0.071 + org.z * 0.053;
		float gust = 0.65 + 0.35 * sin( uWind * 0.31 + org.x * 0.004 + org.z * 0.003 );
		p += right * ( ( sin( ph ) + 0.35 * sin( ph * 2.3 ) ) * 0.0007 * v * v * dim.y * dim.y * sy * gust );
		vUv = vec2( ( j + u ) / ${ COLS }.0, ( sp + v ) / ${ ROWS }.0 );
		vN = normalize( right * ( ( u - 0.5 ) * 1.7 ) + up * ( ( v - 0.5 ) * 1.1 ) + fwd * 0.8 );
		${ depth ? '' : 'vKeep = 1.0 - smoothstep( 0.8, 0.95, elev );' }

	} else {

		// seen from above the card is a line: a flat picture of the crown's top takes over
		p = org + ax * ( ( position.x - 0.5 ) * 2.0 * dim.x ) - az * ( ( position.y - 0.5 ) * 2.0 * dim.x ) + ay * ( dim.y * 0.6 );
		vUv = vec2( ( ${ NA }.0 + position.x ) / ${ COLS }.0, ( sp + position.y ) / ${ ROWS }.0 );
		vN = up;
		vKeep = ${ depth ? '0.0' : 'smoothstep( 0.42, 0.62, elev )' };

	}

	vTint = 0.9 + 0.2 * instanceColor.g;
	${ depth
		? 'if ( sx <= 0.0 || tD < 0.5 * ( uNear.z + uNear.w ) || vTreeFar <= 0.0 || vKeep <= 0.0 ) p = org;'
		: 'if ( sx <= 0.0 || vTreeNear >= 0.999 || vTreeFar <= 0.0 || vKeep <= 0.0 ) p = org;' }
	vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}`;
// alpha kept as the picture gets small: a mip level averages leaves with the gaps between them, and a fixed cut would
// thin the crowns out with distance
const ALPHA = `
	vec4 t = texture2D( map, vUv );
	vec2 px = vUv * uTex;
	float lod = max( 0.0, 0.5 * log2( max( dot( dFdx( px ), dFdx( px ) ), dot( dFdy( px ), dFdy( px ) ) ) ) );
	if ( t.a * ( 1.0 + 0.22 * lod ) < 0.42 ) discard;`;
const CARD_F = `
uniform sampler2D map; uniform vec2 uTex;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGnd;
varying vec2 vUv; varying float vTreeNear; varying float vTreeFar; varying float vTreeSeed; varying float vKeep; varying vec3 vN; varying float vTint;
#include <common>
#include <fog_pars_fragment>
void main() {
	${ ALPHA }
	{ ${ DITHER } if ( tN < vTreeNear || tN >= vTreeFar || tN >= vKeep ) discard; }
	vec3 n = normalize( vN );
	// half-wrapped sun: a crown is not a ball, light gets through it
	float ndl = clamp( dot( n, uSun ) * 0.6 + 0.4, 0.0, 1.0 );
	vec3 irr = ( uSunCol * ndl + mix( uGnd, uSky, 0.5 + 0.5 * n.y ) ) * 0.31831;
	gl_FragColor = vec4( t.rgb * irr * vTint, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;
const DEPTH_F = `
uniform sampler2D map; uniform vec2 uTex;
varying vec2 vUv; varying float vKeep;
#include <common>
#include <packing>
void main() {
	${ ALPHA }
	gl_FragColor = packDepthToRGBA( gl_FragCoord.z );
}`;

// the leaf shadow on the ground. position.xy in -1..1: x along the sun's direction on the ground, y across
const PATCH_V = `
uniform vec4 uNear; uniform vec2 uFar;
uniform vec2 uDim[ ${ ROWS } ];
uniform vec2 uCast; uniform mat4 uShadowM; uniform vec2 uMode;
varying vec2 vUv; varying float vA; varying float vTreeNear; varying float vTreeFar; varying float vTreeSeed;
#include <common>
#include <fog_pars_vertex>
void main() {
	vec3 org = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xyz;
	float sx = length( instanceMatrix[ 0 ].xyz ), sy = length( instanceMatrix[ 1 ].xyz );
	float sp = floor( instanceColor.r * 16.0 + 0.5 );
	vec2 dim = uDim[ int( sp ) ];
	${ FADE_V }
	float h = dim.y * sy, w = dim.x * sx;
	// a fallen tree lies in its own shadow
	float stand = sy > 0.0 ? clamp( instanceMatrix[ 1 ].y / sy, 0.0, 1.0 ) : 0.0;
	vec2 dir = normalize( uCast );
	// the crown's middle is about 0.6 of the height up; its shadow lands that much further from the foot
	vec2 c = org.xz + uCast * ( h * 0.6 * stand );
	float across = w * 0.92, along = w * 0.92 + h * 0.12 * length( uCast );
	vec2 q = c + dir * ( position.x * along ) + vec2( - dir.y, dir.x ) * ( position.y * across );
	float y = org.y + ( instanceColor.b - 0.5 ) * 16.0 + 0.2;
	// which trees have a real shadow: uMode.x = 1 when cards cast into the shadow map, uMode.y = 1 when there is a map at all.
	// Inside the map's box a tree drawn as a model always casts; a card only when cards do.
	vec4 sc = uShadowM * vec4( c.x, org.y, c.y, 1.0 );
	vec2 e = abs( sc.xy / sc.w - 0.5 );
	float inBox = uMode.y * ( 1.0 - smoothstep( 0.44, 0.5, max( e.x, e.y ) ) );
	float real = inBox * max( uMode.x, vTreeNear );
	vA = ( 1.0 - real ) * vTreeFar * step( 0.001, sx ) * ( 0.75 + 0.25 * stand );
	vUv = position.xy * 0.5 + 0.5;
	// every tree its own piece of the leaf pattern
	if ( vTreeSeed > 0.5 ) vUv = vUv.yx;
	vec3 p = vA <= 0.0 ? org : vec3( q.x, y, q.y );
	vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}`;
const PATCH_F = `
uniform sampler2D map; uniform float uDark;
varying vec2 vUv; varying float vA;
#include <common>
#include <fog_pars_fragment>
void main() {
	float a = texture2D( map, vUv ).r * vA * uDark;
	#ifdef USE_FOG
		a *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	if ( a < 0.004 ) discard;
	gl_FragColor = vec4( 0.0, 0.0, 0.0, a );
}`;

// a soft round patch of leaf clusters with gaps of light between them (one channel)
function leafShadowTexture() {

	const S = 128, cv = document.createElement( 'canvas' ); cv.width = cv.height = S;
	const g = cv.getContext( '2d' );
	g.fillStyle = '#000'; g.fillRect( 0, 0, S, S );
	let seed = 7; const rnd = () => { seed = ( seed * 16807 ) % 2147483647; return seed / 2147483647; };
	g.globalCompositeOperation = 'lighter';
	for ( let k = 0; k < 150; k ++ ) {

		// more and bigger clusters towards the middle
		const a = rnd() * Math.PI * 2, r = Math.pow( rnd(), 0.75 ) * 0.40 * S;
		const x = S / 2 + Math.cos( a ) * r, y = S / 2 + Math.sin( a ) * r, s = ( 0.055 + rnd() * 0.085 ) * S * ( 1.1 - r / S );
		const gr = g.createRadialGradient( x, y, 0, x, y, s );
		gr.addColorStop( 0, 'rgba(255,255,255,0.34)' ); gr.addColorStop( 0.55, 'rgba(255,255,255,0.17)' ); gr.addColorStop( 1, 'rgba(255,255,255,0)' );
		g.fillStyle = gr; g.beginPath(); g.arc( x, y, s, 0, Math.PI * 2 ); g.fill();

	}

	const t = new THREE.CanvasTexture( cv );
	t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
	t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
	return t;

}

export class TreeCards {

	// o: { sunDir (unit vector to the sun), sunCol (Color x intensity), sky, ground (Color x intensity, the hemisphere light) }
	constructor( o ) {

		this.ready = false;
		this.dims = CARD_SPECIES.map( () => new THREE.Vector2( 1, 1 ) );
		this.heights = {};
		// the card: corners as ( u, v, part )
		const g = this.geo = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( [ 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1 ] ), 3 ) );
		g.setIndex( [ 0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7 ] );
		const pg = this.patchGeo = new THREE.BufferGeometry();
		pg.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( [ - 1, - 1, 0, 1, - 1, 0, 1, 1, 0, - 1, 1, 0 ] ), 3 ) );
		pg.setIndex( [ 0, 2, 1, 0, 3, 2 ] );
		g.boundingSphere = pg.boundingSphere = new THREE.Sphere( new THREE.Vector3(), 1e5 ); // the meshes carry their own bounds

		const sun = o.sunDir.clone().normalize();
		const U = this.uniforms = {
			map: { value: null }, uTex: { value: new THREE.Vector2( 1, 1 ) },
			uNear: fadeUniforms.near, uFar: fadeUniforms.far, uWind: wind,
			uDim: { value: this.dims },
			uSun: { value: sun }, uSunCol: { value: o.sunCol }, uSky: { value: o.sky }, uGnd: { value: o.ground },
		};
		this.mat = new THREE.ShaderMaterial( {
			name: 'treecard', vertexShader: CARD_V( false ), fragmentShader: CARD_F, fog: true, side: THREE.DoubleSide,
			uniforms: THREE.UniformsUtils.merge( [ THREE.UniformsLib.fog ] ),
		} );
		Object.assign( this.mat.uniforms, U );
		this.depth = new THREE.ShaderMaterial( { name: 'treecard-depth', vertexShader: CARD_V( true ), fragmentShader: DEPTH_F, side: THREE.DoubleSide, uniforms: {} } );
		Object.assign( this.depth.uniforms, { map: U.map, uTex: U.uTex, uNear: U.uNear, uFar: U.uFar, uWind: U.uWind, uDim: U.uDim } );
		// where the sun throws a point one metre up: that far along the ground, away from the sun
		const P = this.patchUniforms = {
			map: { value: null }, uDark: { value: 0.5 },
			uNear: fadeUniforms.near, uFar: fadeUniforms.far, uDim: U.uDim,
			uCast: { value: new THREE.Vector2( - sun.x / sun.y, - sun.z / sun.y ) },
			uShadowM: { value: new THREE.Matrix4() }, uMode: { value: new THREE.Vector2( 0, 0 ) },
		};
		this.patchMat = new THREE.ShaderMaterial( {
			name: 'treeshade', vertexShader: PATCH_V, fragmentShader: PATCH_F, fog: true, transparent: true, depthWrite: false,
			polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 8,
			uniforms: THREE.UniformsUtils.merge( [ THREE.UniformsLib.fog ] ),
		} );
		Object.assign( this.patchMat.uniforms, P );
		this.cast = new THREE.Vector2( - sun.x / sun.y, - sun.z / sun.y );

	}

	// draw every species of the loaded tree models (foliage.js `lib`) into the atlas; cell = pixels of one picture
	bake( renderer, lib, cell = [ 128, 192 ] ) {

		const [ cw, ch ] = cell, W = cw * COLS, H = ch * ROWS;
		if ( this.rt ) this.rt.dispose();
		const rt = this.rt = new THREE.WebGLRenderTarget( W, H, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace } );
		rt.texture.anisotropy = 4; rt.texture.name = 'treecards';
		rt.scissorTest = true;
		const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera();
		const prev = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, col: renderer.getClearColor( new THREE.Color() ), a: renderer.getClearAlpha(), sh: renderer.shadowMap.autoUpdate, xr: renderer.xr.enabled };
		renderer.shadowMap.autoUpdate = false;
		renderer.autoClear = false;
		// the empty part of every picture is leaf green with no alpha: small mip levels blend the leaves with it, not with black
		renderer.setClearColor( 0x2c4a1c, 0 );
		renderer.setRenderTarget( rt );
		rt.viewport.set( 0, 0, W, H ); rt.scissor.set( 0, 0, W, H );
		renderer.setRenderTarget( rt );
		renderer.clear( true, true, true );
		const mats = new Map(), made = [];
		CARD_SPECIES.forEach( ( name, row ) => {

			const sp = lib[ name ];
			if ( ! sp ) return;
			scene.clear();
			let hw = 0.1, top = 0.1;
			for ( const im of sp.ims ) {

				const p = im.geometry.attributes.position;
				for ( let i = 0; i < p.count; i ++ ) { hw = Math.max( hw, Math.hypot( p.getX( i ), p.getZ( i ) ) ); top = Math.max( top, p.getY( i ) ); }
				const vc = !! im.geometry.attributes.color, key = im.material.uuid + vc;
				let m = mats.get( key );
				if ( ! m ) {

					const s = im.material;
					m = new THREE.ShaderMaterial( { vertexShader: BAKE_V, fragmentShader: BAKE_F, side: THREE.DoubleSide, vertexColors: vc, uniforms: {
						map: { value: s.map || null }, hasMap: { value: s.map ? 1 : 0 }, tint: { value: s.color ? s.color.clone() : new THREE.Color( 1, 1, 1 ) },
						cut: { value: s.map ? ( s.alphaTest || ( s.transparent ? 0.5 : 0 ) ) : 0 },
					} } );
					mats.set( key, m ); made.push( m );

				}

				const mesh = new THREE.Mesh( im.geometry, m ); mesh.frustumCulled = false;
				scene.add( mesh );

			}

			hw *= 1.04; top *= 1.03;
			this.dims[ row ].set( hw, top );
			this.heights[ name ] = sp.h;
			for ( let j = 0; j <= NA; j ++ ) {

				if ( j < NA ) {

					const a = j / NA * Math.PI * 2, D = hw + 20;
					cam.left = - hw; cam.right = hw; cam.top = top / 2; cam.bottom = - top / 2; cam.near = 0.1; cam.far = D * 2 + 20;
					cam.up.set( 0, 1, 0 );
					cam.position.set( Math.sin( a ) * D, top / 2, Math.cos( a ) * D ); cam.lookAt( 0, top / 2, 0 );

				} else {

					cam.left = - hw; cam.right = hw; cam.top = hw; cam.bottom = - hw; cam.near = 0.1; cam.far = top + 40;
					cam.up.set( 0, 0, - 1 );
					cam.position.set( 0, top + 20, 0 ); cam.lookAt( 0, 0, 0 );

				}

				cam.updateProjectionMatrix(); cam.updateMatrixWorld( true );
				rt.viewport.set( j * cw, row * ch, cw, ch ); rt.scissor.set( j * cw, row * ch, cw, ch );
				renderer.setRenderTarget( rt );
				renderer.clearDepth();
				renderer.render( scene, cam );

			}

		} );
		scene.clear();
		for ( const m of made ) m.dispose();
		renderer.setRenderTarget( prev.rt );
		renderer.autoClear = prev.auto; renderer.setClearColor( prev.col, prev.a ); renderer.shadowMap.autoUpdate = prev.sh;
		this.uniforms.map.value = rt.texture; this.uniforms.uTex.value.set( W, H );
		if ( ! this.patchUniforms.map.value ) this.patchUniforms.map.value = leafShadowTexture();
		this.ready = true;

	}

	// the species' row in the atlas
	row( name ) { const k = CARD_SPECIES.indexOf( name ); return k < 0 ? 0 : k; }

	// a mesh of leaf shadows that draws the same instances as a card mesh (same buffers, same count, same bounds)
	patchFor( mesh ) {

		const p = new THREE.InstancedMesh( this.patchGeo, this.patchMat, 1 );
		p.instanceMatrix = mesh.instanceMatrix; p.instanceColor = mesh.instanceColor;
		Object.defineProperty( p, 'count', { get: () => mesh.count, set: () => {} } );
		p.boundingSphere = mesh.boundingSphere;
		p.matrixAutoUpdate = false; p.frustumCulled = mesh.frustumCulled;
		p.renderOrder = 6; // after the ground, the streets and the band round the houses
		p.castShadow = p.receiveShadow = false;
		p.userData.sh = 1; p.userData.shade = 1;
		return p;

	}

	// every frame: where the shadow map is, and who is in it. cardsCast: cards are drawn into the shadow map
	update( sun, cardsCast, dark ) {

		const P = this.patchUniforms, on = !! ( sun && sun.castShadow && sun.shadow && sun.shadow.map );
		P.uMode.value.set( on && cardsCast ? 1 : 0, on ? 1 : 0 );
		if ( on ) P.uShadowM.value.copy( sun.shadow.matrix );
		if ( dark !== undefined ) P.uDark.value = dark;

	}

}
