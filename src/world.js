import * as THREE from 'three';
import { onIdle } from './idle.js';
import { stagger } from './reveal.js';
import { Pools, View } from './pool.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { Foliage, patchHide, hiddenDepth, patchWind, windTick, treeFade } from './foliage.js';
import { TreeCards } from './treecards.js';
import DECK_CUTS from './deckcuts-data.json'; // map buildings that stand up through a bridge deck: cut out above it (open boxes, src/passages.js)
import { cutMesh, boxBounds, passageCaps } from './passages.js';
import { CUT as KRISTIINE_CUT } from './fuel-kristiine.js';
import { CUTS as MALL_CUTS } from './malls.js';
import { STATION_CUTS } from './fuel-stations.js';
import { CUTS as LV_CUTS } from './lauluvaljak.js';
import { CUTS as VV_CUTS } from './vabaduse.js';
import { CUTS as SJ_CUTS } from './skijump.js';
import { chunkBin } from './packs.js';
import { AO, aoSkirt } from './ao.js';
const RAISE = 0.045; // raised pavements (src/roads.js RAISE)

// World frame: X = east, Y = up, Z = south (metres, L-EST97 shifted to ORIGIN).
export const ORIGIN_E = 542000, ORIGIN_N = 6589000;

export const toWorld = ( E, N, H = 0 ) => new THREE.Vector3( E - ORIGIN_E, H, - ( N - ORIGIN_N ) );

// ---------- ground images ----------
// The ground and the roofs are drawn from one small image per 2 km terrain tile (3 m a pixel, made at build time from
// Maa-amet's aerial photo: public/ground/g_X_Y.webp). Nothing is fetched from the map server while driving.
const G_PX = 750, G_M = 2250, G_PAD = 125; // pixels, metres across (the tile plus the pad on every side)
const PLACEHOLDER = new THREE.DataTexture( new Uint8Array( [ 125, 138, 107, 255 ] ), 1, 1 );
PLACEHOLDER.colorSpace = THREE.SRGBColorSpace;
PLACEHOLDER.needsUpdate = true;

// fine grain noise so the ground does not look like a blurry photo up close
const DETAIL = ( () => {

	const c = document.createElement( 'canvas' );
	c.width = c.height = 256;
	const x = c.getContext( '2d' );
	const img = x.createImageData( 256, 256 );
	for ( let i = 0; i < 256 * 256; i ++ ) {

		const v = 128 + ( Math.random() - 0.5 ) * 70 + ( Math.random() - 0.5 ) * 30;
		img.data[ i * 4 ] = img.data[ i * 4 + 1 ] = img.data[ i * 4 + 2 ] = v;
		img.data[ i * 4 + 3 ] = 255;

	}

	x.putImageData( img, 0, 0 );
	// soften a little: blend a blurred copy for low-frequency mottling
	x.globalAlpha = 0.5;
	x.filter = 'blur(3px)';
	x.drawImage( c, 0, 0 );
	const t = new THREE.CanvasTexture( c );
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.anisotropy = 8;
	return t;

} )();

export const GROUND_TINT = new THREE.Color().setRGB( 1.3, 1.33, 1.4, THREE.LinearSRGBColorSpace );
const NOMASK = new THREE.DataTexture( new Uint8Array( [ 0, 0, 0, 0 ] ), 1, 1 );
NOMASK.needsUpdate = true;
// no class map yet (or none for this chunk): lawn everywhere
const NOCLASS = new THREE.DataTexture( new Uint8Array( [ 0, 0, 255, 255 ] ), 1, 1 );
NOCLASS.needsUpdate = true;

// ---------- drawn ground ----------
// The ground is drawn from a class map per 250 m chunk (1 m cells, built from ETAK land cover and OpenStreetMap,
// scripts/ground/build-ground.py): lawn, meadow, forest floor, field, sand, gravel, asphalt, paving, setts, marsh,
// bare earth, scrub, concrete. Each class is a pattern made in the shader, so there is nothing to download and the
// whole ground is still one material per chunk. The class lookup is jittered by a fraction of a metre, so the edges
// of a lawn or a yard are not rows of square metres.
// Grip of each class (codes of vehicle.js GRIP): 0 grass, 1 asphalt, 2 paving, 3 gravel, 4 setts, 5 sand / earth, 7 hard ground
const HARBOUR_ASPHALT = [ 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1 ]; // lawn, meadow, sand, gravel, paving, setts, earth, concrete
export const CLASS_GRIP = Uint8Array.from( [ 0, 0, 0, 5, 5, 3, 1, 2, 4, 0, 5, 0, 7 ] );
const GROUND_GLSL = `
	vec3 groundColour( float cl, vec2 p, float dn, float big ) {

		// lawn: a summer green that sits with the trees and the meadow (it used to glow against everything else)
		// (11 Dec 2026, visual target) warmer, olive summer grass, fine blades, and wide drier patches tens of metres across
		// (the blade and dry-patch fetches only for lawn and meadow: every other class skipped four texture reads a pixel, twice
		// where two classes meet; 11 Dec 2026, frame rate)
		vec2 gx = dFdx( p ), gy = dFdy( p ); // taken before the branch: mip levels stay right where classes meet
		if ( cl < 1.5 ) {
			float blade = textureGrad( uDetail, p * 1.9, gx * 1.9, gy * 1.9 ).r * 0.6 + textureGrad( uDetail, p.yx * 4.3 + 0.21, gx.yx * 4.3, gy.yx * 4.3 ).r * 0.4;
			if ( cl >= 0.5 ) return mix( vec3( 0.19, 0.21, 0.07 ), vec3( 0.27, 0.27, 0.1 ), big ) * ( 0.8 + dn * 0.45 ) * ( 0.85 + blade * 0.3 ); // meadow
			float wide = textureGrad( uDetail, p * 0.0007, gx * 0.0007, gy * 0.0007 ).r * 0.6 + textureGrad( uDetail, p * 0.0023 + 0.5, gx * 0.0023, gy * 0.0023 ).r * 0.4;
			float dry = smoothstep( 0.505, 0.56, wide );
			vec3 grass = mix( vec3( 0.105, 0.148, 0.042 ), vec3( 0.165, 0.205, 0.064 ), big );
			return mix( grass, vec3( 0.215, 0.205, 0.082 ), dry * 0.55 ) * ( 0.8 + dn * 0.36 ) * ( 0.62 + blade * 0.68 ) * 0.92;
		}
		if ( cl < 2.5 ) return mix( vec3( 0.06, 0.08, 0.03 ), vec3( 0.11, 0.1, 0.045 ), big ) * ( 0.75 + dn * 0.5 ); // forest floor
		if ( cl < 3.5 ) { float row = 0.85 + 0.15 * sin( p.x * 2.1 + p.y * 0.4 ); return vec3( 0.2, 0.15, 0.085 ) * row * ( 0.85 + dn * 0.3 ); } // field
		if ( cl < 4.5 ) return vec3( 0.42, 0.36, 0.24 ) * ( 0.9 + dn * 0.2 ); // sand
		if ( cl < 5.5 ) return vec3( 0.26, 0.245, 0.215 ) * ( 0.7 + dn * 0.6 ); // gravel
		if ( cl < 6.5 ) return vec3( 0.1155, 0.1145, 0.104 ) * ( 0.93 + dn * 0.14 ) * ( 0.96 + big * 0.08 ); // asphalt: even, with slow tone shifts (no blotches); measured against the streets' asphalt (roads.js), so a yard drawn here does not show as a patch beside one drawn there
		if ( cl < 7.5 ) { // pavement slabs, 0.5 m
			vec2 f = abs( fract( p * 2.0 ) - 0.5 ); float j = smoothstep( 0.47, 0.5, max( f.x, f.y ) );
			vec2 sl = floor( p * 2.0 ); float hv = fract( sin( dot( sl, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); // slab to slab tone (visual target)
			return vec3( 0.29, 0.285, 0.275 ) * ( 0.9 + hv * 0.16 ) * ( 0.93 + dn * 0.14 ) * ( 1.0 - j * 0.16 ); }
		if ( cl < 8.5 ) { // setts
			vec2 q = p * vec2( 7.0, 9.0 ); q.x += floor( q.y ) * 0.5; vec2 f = abs( fract( q ) - 0.5 );
			return vec3( 0.2, 0.18, 0.16 ) * ( 0.8 + dn * 0.4 ) * ( 1.0 - smoothstep( 0.38, 0.5, max( f.x, f.y ) ) * 0.45 ); }
		if ( cl < 9.5 ) return mix( vec3( 0.06, 0.1, 0.04 ), vec3( 0.12, 0.14, 0.06 ), big ) * ( 0.8 + dn * 0.4 ); // marsh
		if ( cl < 10.5 ) return vec3( 0.19, 0.155, 0.1 ) * ( 0.8 + dn * 0.4 ); // bare earth
		if ( cl < 11.5 ) return mix( vec3( 0.05, 0.11, 0.03 ), vec3( 0.09, 0.15, 0.04 ), big ) * ( 0.75 + dn * 0.5 ); // scrub
		vec2 f = abs( fract( p / 3.0 ) - 0.5 ); // concrete yard, 3 m slabs
		return vec3( 0.2, 0.198, 0.19 ) * ( 0.88 + dn * 0.24 ) * ( 1.0 - smoothstep( 0.493, 0.5, max( f.x, f.y ) ) * 0.3 );

	}`;
function groundMaterial( offset, ox = 0, oz = 0, mask = null, cls = null ) {

	// lit so it takes shadows; the tint cancels the sky+sun light so the ground keeps its own brightness
	const m = new THREE.MeshLambertMaterial( { color: GROUND_TINT, polygonOffset: !! offset, polygonOffsetFactor: offset || 0, polygonOffsetUnits: offset || 0 } );
	m.userData.mask = { value: mask || NOMASK };
	m.userData.cls = { value: cls || NOCLASS };
	m.userData.cres = { value: cls ? cls.image.width : 1 };
	m.userData.mo = { value: new THREE.Vector2( ox, oz ) };
	m.onBeforeCompile = s => {

		s.uniforms.uDetail = { value: DETAIL };
		s.uniforms.uMask = m.userData.mask;
		s.uniforms.uCls = m.userData.cls;
		s.uniforms.uCRes = m.userData.cres;
		s.uniforms.uMO = m.userData.mo;
		s.vertexShader = s.vertexShader
			.replace( '#include <common>', '#include <common>\nvarying vec3 vGW;' )
			.replace( '#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' )
			.replace( '#include <fog_vertex>', '#include <fog_vertex>\nvGW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' );
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying vec3 vGW;\nuniform sampler2D uDetail;\nuniform sampler2D uMask;\nuniform sampler2D uCls;\nuniform float uCRes;\nuniform vec2 uMO;\n' + GROUND_GLSL )
			.replace( '#include <map_fragment>', `#include <map_fragment>
				vec2 cuv = vec2( vGW.x - uMO.x, uMO.y - vGW.z ) / 250.0;
				if ( texture2D( uMask, cuv ).r > 0.5 ) discard;
				float dn = texture2D( uDetail, vGW.xz * 0.45 ).r * 0.65 + texture2D( uDetail, vGW.xz * 0.07 ).r * 0.35;
				float big = texture2D( uDetail, vGW.xz * 0.011 ).r;
				// Each cell holds its main class, the other class in it and the main one's share. Over the four cells around
				// the point every candidate class gets the nearness-weighted share it has; the edge between two classes is
				// where their shares meet, so it runs straight through the cells (as drawn at build time), not as a staircase.
				vec2 jit = ( vec2( texture2D( uDetail, vGW.xz * 2.3 ).r, texture2D( uDetail, vGW.zx * 2.1 + 0.37 ).r ) - 0.5 ) * 0.06;
				vec2 g = clamp( cuv * uCRes + jit * uCRes / 250.0, 0.5, uCRes - 0.5 ) - 0.5, g0 = floor( g ), fw = g - g0;
				vec3 t0 = texture2D( uCls, ( g0 + vec2( 0.5, 0.5 ) ) / uCRes ).rgb, t1 = texture2D( uCls, ( g0 + vec2( 1.5, 0.5 ) ) / uCRes ).rgb;
				vec3 t2 = texture2D( uCls, ( g0 + vec2( 0.5, 1.5 ) ) / uCRes ).rgb, t3 = texture2D( uCls, ( g0 + vec2( 1.5, 1.5 ) ) / uCRes ).rgb;
				vec4 A = floor( vec4( t0.r, t1.r, t2.r, t3.r ) * 255.0 + 0.5 ), Bc = floor( vec4( t0.g, t1.g, t2.g, t3.g ) * 255.0 + 0.5 ), cov = vec4( t0.b, t1.b, t2.b, t3.b );
				vec4 w = vec4( ( 1.0 - fw.x ) * ( 1.0 - fw.y ), fw.x * ( 1.0 - fw.y ), ( 1.0 - fw.x ) * fw.y, fw.x * fw.y );
				vec4 share = w * cov, other = w * ( 1.0 - cov );
				#define SCORE( X ) ( dot( share, vec4( equal( A, vec4( X ) ) ) ) + dot( other, vec4( equal( Bc, vec4( X ) ) ) ) )
				float s0 = SCORE( A.x ), s1 = SCORE( A.y ), s2 = SCORE( A.z ), s3 = SCORE( A.w ), s4 = SCORE( Bc.x ), s5 = SCORE( Bc.y ), s6 = SCORE( Bc.z ), s7 = SCORE( Bc.w );
				float cl = A.x, best = s0;
				if ( s1 > best ) { best = s1; cl = A.y; } if ( s2 > best ) { best = s2; cl = A.z; } if ( s3 > best ) { best = s3; cl = A.w; }
				if ( s4 > best ) { best = s4; cl = Bc.x; } if ( s5 > best ) { best = s5; cl = Bc.y; } if ( s6 > best ) { best = s6; cl = Bc.z; } if ( s7 > best ) { best = s7; cl = Bc.w; }
				float c2 = cl, sec = 0.0;
				if ( A.x != cl && s0 > sec ) { sec = s0; c2 = A.x; } if ( A.y != cl && s1 > sec ) { sec = s1; c2 = A.y; } if ( A.z != cl && s2 > sec ) { sec = s2; c2 = A.z; } if ( A.w != cl && s3 > sec ) { sec = s3; c2 = A.w; }
				if ( Bc.x != cl && s4 > sec ) { sec = s4; c2 = Bc.x; } if ( Bc.y != cl && s5 > sec ) { sec = s5; c2 = Bc.y; } if ( Bc.z != cl && s6 > sec ) { sec = s6; c2 = Bc.z; } if ( Bc.w != cl && s7 > sec ) { sec = s7; c2 = Bc.w; }
				vec3 gcol = groundColour( cl, vGW.xz, dn, big );
				// a narrow soft seam where the two shares are close
				if ( c2 != cl ) gcol = mix( groundColour( c2, vGW.xz, dn, big ), gcol, smoothstep( 0.0, 0.12, best - sec ) * 0.5 + 0.5 );
				diffuseColor.rgb = diffuse * gcol;` );

	};

	return m;

}

// separable [1 4 6 4 1] blur, applied twice (about 30 m on the 10 m grid); returns decimetres as floats
function blur( src, w ) {

	let a = Float32Array.from( src ), b = new Float32Array( a.length );
	const K = [ 1, 4, 6, 4, 1 ];
	for ( let pass = 0; pass < 1; pass ++ ) {

		for ( let y = 0; y < w; y ++ ) for ( let x = 0; x < w; x ++ ) {

			let s = 0, n = 0;
			for ( let k = - 2; k <= 2; k ++ ) { const xx = x + k; if ( xx < 0 || xx >= w ) continue; s += a[ y * w + xx ] * K[ k + 2 ]; n += K[ k + 2 ]; }
			b[ y * w + x ] = s / n;

		}

		for ( let y = 0; y < w; y ++ ) for ( let x = 0; x < w; x ++ ) {

			let s = 0, n = 0;
			for ( let k = - 2; k <= 2; k ++ ) { const yy = y + k; if ( yy < 0 || yy >= w ) continue; s += b[ yy * w + x ] * K[ k + 2 ]; n += K[ k + 2 ]; }
			a[ y * w + x ] = s / n;

		}

	}

	return a;

}

// ---------- building material ----------
// walls get a style from the building height (houses, apartments, panel blocks, glass towers), roofs get the photo
function buildingMaterial() {

	const m = new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.85, metalness: 0, flatShading: true, side: THREE.DoubleSide, map: PLACEHOLDER } );
	m.onBeforeCompile = s => {

		s.vertexShader = s.vertexShader
			// flat: a vertex shared by two buildings must not blend their heights (that hashed into per-pixel speckles)
			.replace( '#include <common>', '#include <common>\nattribute vec2 aBT;\nvarying vec3 vWPos;\nflat varying vec2 vBT;' )
			.replace( '#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvBT = aBT;' )
;
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', `#include <common>
				varying vec3 vWPos;
				flat varying vec2 vBT;
				float gRoof; vec3 gPhoto; float gGlass;
				float h1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
				float gAA = 0.03;
				float box( vec2 p, vec2 lo, vec2 hi ) { vec2 a = smoothstep( lo - gAA * 0.5, lo + gAA * 0.5, p ) * smoothstep( hi + gAA * 0.5, hi - gAA * 0.5, p ); return a.x * a.y; }` )
			.replace( '#include <map_fragment>', `
				// face normal from the view-space position (small numbers: stable), turned into world space
				vec3 vN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
				vec3 wN = normalize( ( vec4( vN, 0.0 ) * viewMatrix ).xyz );
				gRoof = smoothstep( 0.35, 0.6, abs( wN.y ) );
				gPhoto = texture2D( map, vMapUv ).rgb;
				float H = vBT.y - vBT.x;
				float y = vWPos.y - vBT.x;
				float seed = h1( vBT.x * 3.1 + vBT.y * 7.7 );
				vec2 t2 = normalize( vec2( - wN.z, wN.x ) + 1e-5 );
				float u = dot( vWPos.xz, t2 );
				vec3 wall; float floorH; float pitch; vec2 wlo; vec2 whi; vec3 glassC = vec3( 0.16, 0.21, 0.27 );
				gGlass = 0.0;
				if ( H < 7.5 ) {          // small houses: wooden / plaster, lively colours
					vec3 pal[6]; pal[0]=vec3(.82,.72,.52); pal[1]=vec3(.62,.72,.66); pal[2]=vec3(.78,.55,.45); pal[3]=vec3(.85,.82,.72); pal[4]=vec3(.55,.63,.74); pal[5]=vec3(.88,.78,.58);
					wall = pal[ int( seed * 5.99 ) ]; floorH = 3.0; pitch = 2.6; wlo = vec2( .32, .35 ); whi = vec2( .68, .78 );
				} else if ( H < 21.0 || length( vWPos.xz - vec2( 295.0, - 50.0 ) ) < 950.0 ) {  // apartments / old town plaster and brick
					vec3 pal[5]; pal[0]=vec3(.88,.83,.72); pal[1]=vec3(.80,.70,.52); pal[2]=vec3(.66,.38,.30); pal[3]=vec3(.86,.86,.84); pal[4]=vec3(.78,.74,.62);
					wall = pal[ int( seed * 4.99 ) ]; floorH = 3.3; pitch = 3.0; wlo = vec2( .3, .32 ); whi = vec2( .7, .8 );
				} else if ( H < 55.0 ) {  // soviet panel blocks
					wall = mix( vec3( .74, .74, .72 ), vec3( .82, .80, .74 ), seed ); floorH = 2.8; pitch = 3.6; wlo = vec2( .22, .3 ); whi = vec2( .78, .78 );
					float seam = max( 1.0 - smoothstep( 0.0, 0.025, abs( fract( y / floorH ) - 0.02 ) ), 1.0 - smoothstep( 0.0, 0.012, abs( fract( u / ( pitch * 2.0 ) ) - 0.5 ) ) );
					wall *= 1.0 - seam * 0.25;
				} else {                  // towers: glass curtain wall
					wall = mix( vec3( .32, .42, .52 ), vec3( .45, .52, .58 ), seed ); floorH = 3.6; pitch = 1.6; wlo = vec2( .04, .06 ); whi = vec2( .96, .94 );
					glassC = wall * 0.7; gGlass = 1.0;
				}
				vec2 cell = vec2( fract( u / pitch ), fract( y / floorH ) );
				float fl = floor( y / floorH );
				// far away the window grid turns into noise: edges get wider with distance, then it fades to its average
				float fw = max( fwidth( u / pitch ), fwidth( y / floorH ) );
				gAA = max( 0.012, fw * 1.2 );
				float win = box( cell, wlo, whi );
				float far = smoothstep( 0.05, 0.2, fw );
				// window frames, sills and glazing bars (only where there is room on screen to see them)
				float frame = ( box( cell, wlo - vec2( 0.035, 0.03 ), whi + vec2( 0.035, 0.03 ) ) - win ) * ( 1.0 - far );
				float sill = box( cell, vec2( wlo.x - 0.05, wlo.y - 0.065 ), vec2( whi.x + 0.05, wlo.y - 0.03 ) ) * ( 1.0 - far );
				float bars = gGlass > 0.5 ? 0.0 : ( 1.0 - far ) * win * max( 1.0 - smoothstep( 0.0, gAA + 0.012, abs( cell.x - ( wlo.x + whi.x ) * 0.5 ) ), 1.0 - smoothstep( 0.0, gAA + 0.012, abs( cell.y - mix( wlo.y, whi.y, 0.62 ) ) ) );
				win = mix( win, ( whi.x - wlo.x ) * ( whi.y - wlo.y ), far );
				float wmask = step( 0.6, y ) * step( y, H - 0.6 ) * ( 1.0 - gRoof ) * step( 0.5, fl );
				win *= step( 0.6, y ) * step( y, H - 0.6 ) * ( 1.0 - gRoof );
				frame *= wmask; sill *= wmask; bars *= wmask;
				// ground floor: shop windows on bigger buildings, a darker plinth otherwise
				if ( fl < 0.5 && H > 9.0 && H < 55.0 ) {
					float shop = step( 0.5, h1( floor( u / 7.0 ) + seed * 31.0 ) );
					win = mix( win, box( vec2( fract( u / 7.0 ), cell.y ), vec2( .06, .12 ), vec2( .94, .82 ) ), shop * ( 1.0 - smoothstep( 0.06, 0.22, fw ) ) );
				}
				float lit = step( 0.82, h1( floor( u / pitch ) * 3.7 + fl * 11.3 + seed ) );
				vec3 glass = mix( glassC, vec3( 0.95, 0.85, 0.6 ) * 0.7, lit * 0.25 );
				// subtle sky reflection on glass
				glass += vec3( 0.07, 0.09, 0.12 ) * ( 1.0 - cell.y );
				wall *= 0.93 + 0.07 * smoothstep( 0.0, 1.0, fract( u / 23.0 + seed ) ); // gentle variation along the facade
				wall *= mix( 0.72, 1.0, smoothstep( 0.0, 0.9, y ) );         // dark plinth / dirt
				wall *= mix( 1.0, 1.12, smoothstep( H - 0.5, H - 0.1, y ) ); // parapet edge
				// glass: darker at the top (eaves), a soft sky reflection, now and then a curtain
				glass *= 0.85 + 0.3 * smoothstep( wlo.y, whi.y, cell.y );
				glass = mix( glass, vec3( 0.86, 0.84, 0.78 ) * 0.55, step( 0.88, h1( floor( u / pitch ) * 5.3 + fl * 2.9 + seed * 7.0 ) ) * 0.6 * step( mix( wlo.y, whi.y, 0.55 ), cell.y ) );
				vec3 col = mix( wall, glass, win );
				col = mix( col, mix( wall, vec3( 0.93, 0.92, 0.88 ), 0.75 ), frame * ( gGlass > 0.5 ? 0.0 : 1.0 ) );
				col = mix( col, wall * 1.12, sill * ( gGlass > 0.5 ? 0.0 : 1.0 ) );
				col = mix( col, vec3( 0.88, 0.87, 0.83 ), bars * 0.8 );
				diffuseColor.rgb = mix( col, vec3( 0.0 ), gRoof );
				gGlass = max( gGlass, win );
				// the ceiling of a passage under a building: plain concrete, not the roof photo
				if ( vBT.x < - 500.0 ) { gRoof = 0.0; gGlass = 0.0; diffuseColor.rgb = vec3( 0.46, 0.45, 0.43 ); }
			` )
			.replace( '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.18, gGlass * ( 1.0 - gRoof ) );' )
			.replace( '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, 0.35, gGlass * ( 1.0 - gRoof ) );' )
			.replace( '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gPhoto * gRoof * 0.95;\n// a passage ceiling gets no sun: a little bounce light from the street\nif ( vBT.x < - 500.0 ) totalEmissiveRadiance += vec3( 0.09, 0.087, 0.082 );' );

	};

	return m;

}

// ---------- trees ----------
// Far trees (the near ones are real models, src/foliage.js). A broadleaf crown is three lumpy blobs (a main one and two
// lower side lobes) so it reads as a lime or maple, not a ball; a conifer is three stacked cones (spruce tiers).
const lumpy = ( r, x, y, z, seed, detail = 1 ) => {

	const g = new THREE.IcosahedronGeometry( r, detail ).toNonIndexed();
	const p = g.attributes.position;
	for ( let i = 0; i < p.count; i ++ ) {

		const k = 0.8 + 0.32 * Math.abs( Math.sin( p.getX( i ) * 5.1 + seed + p.getY( i ) * 3.7 + p.getZ( i ) * 4.3 ) );
		p.setXYZ( i, p.getX( i ) * k + x, p.getY( i ) * k + y, p.getZ( i ) * k + z );

	}

	return g;

};
// a lookup grid of CELL m cells: key gx * 131072 + gz -> indices (treesNear here, props in roads.js)
export const CELL = 8;
export function cellGrid( n, X, Z ) {

	const G = new Map();
	for ( let i = 0; i < n; i ++ ) {

		const k = Math.floor( X( i ) / CELL ) * 131072 + Math.floor( Z( i ) / CELL );
		let L = G.get( k ); if ( ! L ) G.set( k, L = [] );
		L.push( i );

	}

	return G;

}

const crownDecid = ( () => {

	const g = mergeGeometries( [ lumpy( 0.82, 0, 0.12, 0, 0 ), lumpy( 0.55, 0.42, - 0.3, 0.2, 1.7, 0 ), lumpy( 0.5, - 0.36, - 0.34, - 0.28, 3.1, 0 ) ] );
	// a little darker underneath: the crown shades its own lower half (baked, costs nothing)
	const p = g.attributes.position, c = new Float32Array( p.count * 3 );
	for ( let i = 0; i < p.count; i ++ ) { const v = 0.62 + 0.38 * Math.min( 1, Math.max( 0, ( p.getY( i ) + 0.8 ) / 1.6 ) ); c[ i * 3 ] = c[ i * 3 + 1 ] = c[ i * 3 + 2 ] = v; }
	g.setAttribute( 'color', new THREE.BufferAttribute( c, 3 ) );
	g.computeVertexNormals();
	return g;

} )();
// the same crown from far away and on the low graphics tiers (quality.js): the same three lobes, each a plain 20-triangle
// blob (60 triangles instead of 120). Same layout and silhouette as the near crown, so the swap at a chunk edge does not
// show as a jump in shape (it used to be one round ball: Martin saw the forest turn from balls into crowns while driving).
// The instance matrices and colours are shared, only the geometry is swapped (treeLod)
const crownLow = ( () => {

	const g = mergeGeometries( [ lumpy( 0.82, 0, 0.12, 0, 0, 0 ), lumpy( 0.55, 0.42, - 0.3, 0.2, 1.7, 0 ), lumpy( 0.5, - 0.36, - 0.34, - 0.28, 3.1, 0 ) ] );
	const p = g.attributes.position, c = new Float32Array( p.count * 3 );
	for ( let i = 0; i < p.count; i ++ ) { const v = 0.62 + 0.38 * Math.min( 1, Math.max( 0, ( p.getY( i ) + 0.8 ) / 1.6 ) ); c[ i * 3 ] = c[ i * 3 + 1 ] = c[ i * 3 + 2 ] = v; }
	g.setAttribute( 'color', new THREE.BufferAttribute( c, 3 ) );
	g.computeVertexNormals();
	return g;

} )();
const crownConif = ( () => {

	const g = mergeGeometries( [ 0, 1, 2 ].map( k => new THREE.ConeGeometry( 1 - k * 0.24, 0.5, 7, 1, true ).toNonIndexed().translate( 0, 0.25 + k * 0.27, 0 ) ) );
	const p = g.attributes.position, c = new Float32Array( p.count * 3 );
	for ( let i = 0; i < p.count; i ++ ) { const v = 0.6 + 0.4 * Math.min( 1, p.getY( i ) ); c[ i * 3 ] = c[ i * 3 + 1 ] = c[ i * 3 + 2 ] = v; }
	g.setAttribute( 'color', new THREE.BufferAttribute( c, 3 ) );
	g.computeVertexNormals();
	return g;

} )();
const trunkGeo = new THREE.CylinderGeometry( 0.35, 0.5, 1, 6 ).translate( 0, 0.5, 0 );
const treeMats = {
	trunk: new THREE.MeshStandardMaterial( { color: 0x5a4636, roughness: 1, flatShading: true } ),
	crown: new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.95, flatShading: true, vertexColors: true } ),
};
patchHide( treeMats.trunk ); patchHide( treeMats.crown ); patchWind( treeMats.crown, 0.06 );
// summer crown colours of the far trees, per species picked for the near model (linear RGB, before the per-tree jitter)
const SUMMER = { pine: [ 0.12, 0.25, 0.1 ], pine2: [ 0.13, 0.27, 0.11 ], birch: [ 0.36, 0.55, 0.17 ], hornbeam: [ 0.25, 0.45, 0.15 ], plane: [ 0.28, 0.47, 0.16 ], oak: [ 0.21, 0.38, 0.13 ], poplar: [ 0.22, 0.41, 0.16 ], hazel: [ 0.27, 0.45, 0.15 ], bush: [ 0.24, 0.42, 0.14 ], thicket: [ 0.22, 0.38, 0.13 ] };
const BUSH = 3.5;
// the far trees as cards (treecards.js) need no cone crowns and no trunks: the code that moves a falling tree finds these instead
const NO_MESH = { setMatrixAt() {}, setColorAt() {}, release() {}, dispose() {}, instanceMatrix: {}, instanceColor: {}, count: 0 };
const cardHash = i => { const s = Math.sin( i * 127.1 + 311.7 ) * 43758.5453; return s - Math.floor( s ); };
const _cq = new THREE.Quaternion(), _cqy = new THREE.Quaternion(), _cp = new THREE.Vector3(), _cs = new THREE.Vector3(), _cup = new THREE.Vector3( 0, 1, 0 );
// Far conifers (Dec 2026): most of the tall ones are drawn as Scots pines (a long bare trunk, a rounded crown in the top
// quarter, as in Kloostrimets and Nõmme), the rest as spruce cones. The near models are pines too (foliage.js).
const pineAt = ( T, i ) => { if ( ! T.conif[ i ] || T.h[ i ] < 10 ) return false; const s = Math.sin( i * 12.9898 + T.x[ i ] * 0.731 ) * 43758.5453; return s - Math.floor( s ) < 0.75; };
const coneAt = ( T, i ) => T.conif[ i ] && T.h[ i ] >= BUSH && ! pineAt( T, i );
// lidar heights are real (median ~17 m); scaled a little so the street reads better next to the car
const TREE_SCALE = 0.8;
// the ground photo sits a little below the true surface so the vector streets always draw on top of it
const GROUND_SINK = 0.12;
const LIN = Float32Array.from( { length: 256 }, ( _, v ) => Math.pow( v / 255, 2.2 ) );
const CLS = 128; // cells of the grass / hard ground raster across a ground chunk's photo (500 m: about 4 m each)

// ---------- the world ----------
export class World {

	constructor( scene ) {

		this.scene = scene;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.chunks = new Map();
		this.ao = true; // the ground band round building walls (aoSkirt); setAO turns it on / off and sets its strength
		this.patches = new Map();
		this.grounds = new Map();
		// Building a chunk (ground mesh, building mesh, trees) is queued and done a few milliseconds a frame, so
		// several chunks arriving together never stall one frame. jobBudget is raised while the game is loading.
		this.jobs = [];
		// tree instances of all the chunks in a 1 km block share one instanced mesh per kind (pool.js): 3 draw calls a
		// block instead of 3 a chunk
		this.treePools = null; this.poolTrees = false;
		this.cards = null; this.cardShadows = false; // far trees as pictures of the near models (treecards.js)
		this.sinkAt = { mesh: null, i: 0 }; // the ground mesh being re-shaped and how far it is
		this.making = new Set(); // chunks waiting in the queue to be set up
		this.want = new Set(); // chunks the last update asked for
		this.jobBudget = 3;
		// A job that ran long (over 12 ms) while driving is followed by a short rest (45 / 90 ms) before the queue runs on,
		// so two heavy jobs never land on frames next to each other; every job over 20 ms is kept in `slow` (test tools).
		this.slow = [];
		let rest = 0;
		// one job off the queue; false when it ran long while driving (the queue rests then)
		const one = driving => {

			const j = this.jobs.shift(), a = performance.now();
			try { j.done( j.fn() ); } catch ( e ) { j.fail( e ); }
			const b = performance.now(), d = b - a;
			if ( d > 20 ) { this.slow.push( [ j.fn.name || 'job', Math.round( d ) ] ); if ( this.slow.length > 150 ) this.slow.shift(); }
			if ( driving && d > 12 ) { rest = b + ( d > 40 ? 90 : 45 ); return false; }
			return true;

		};
		// in the frame: jobBudget ms (main.js sets it: much while loading or in the menu, none while driving unless the
		// idle time between frames has dried up, idle.js `starved`)
		const pump = () => {

			const t0 = performance.now(), driving = this.jobBudget < 10;
			// While driving the in-frame slice is an allowance main.js gives once per DRAWN frame (`frameAllow`): this pump
			// runs on every screen refresh, and on a 240 Hz screen drawing every 4th it took its slice four times a frame
			// (11 Dec 2026, Vanalinna ring: frames of 19 ms, the loading's share 11 ms).
			const allow = driving ? Math.min( this.jobBudget, this.frameAllow ) : this.jobBudget;
			if ( allow > 0 && ( ! driving || t0 >= rest ) ) while ( this.jobs.length ) {

				if ( ! one( driving ) ) break;
				if ( performance.now() - t0 > allow ) break;

			}
			if ( driving ) this.frameAllow = Math.max( 0, this.frameAllow - ( performance.now() - t0 ) );

			requestAnimationFrame( pump );

		};

		requestAnimationFrame( pump );
		// between the frames (idle.js, 8 Dec 2026): jobs until the next frame is due
		this.frameAllow = 0;
		onIdle( deadline => {

			// the ground meshes re-shaped to the streets, between the frames too (they ran only in the frame)
			if ( this.sinkQ && this.sinkQ.size ) this.sinkStep( false, deadline - 1.5 );
			if ( performance.now() < rest ) return;
			while ( this.jobs.length && performance.now() < deadline - 1.5 ) if ( ! one( true ) ) break;

		} );
		this.tiles = new Map(); // terrain tiles
		this.ready = false;
		this.radius = 3;
		this.crown = 2; // far tree crowns: 2 = three lumps everywhere, 1 = within one chunk of the car, 0 = in the car's chunk only
		this.falling = [];
		this.onTreeFall = null;
		this.foliage = new Foliage( this );
		this.masks = new Map();
		this.gclass = new Map(); // chunk key -> { tex, arr } the drawn ground's class map (from the road chunk)
		this.harbourMasks = new Map(); // chunk key -> the ground mask over a harbour's water (loadHarbour)

	}

	async init() {

		this.manifest = await ( await fetch( './city/manifest.json' ) ).json();
		const t = this.manifest.terrain;
		this.t = t;
		this.coarse = new Int16Array( await ( await fetch( './city/coarse.bin' ) ).arrayBuffer() );
		await this.loadHarbour();
		this.hasBuildings = new Set( this.manifest.chunks.map( c => c[ 0 ] + '_' + c[ 1 ] ) );
		this.hasTrees = new Set( this.manifest.treeChunks.map( c => c[ 0 ] + '_' + c[ 1 ] ) );
		try { Object.assign( this.manifest, await ( await fetch( './city/extra.json' ) ).json() ); } catch { /* optional */ }
		this.manifest.passages = ( this.manifest.passages || [] ).concat( [ KRISTIINE_CUT ], STATION_CUTS, MALL_CUTS, LV_CUTS, VV_CUTS, SJ_CUTS, DECK_CUTS ); // (and the old ski jump's blocks in Nõmme, src/skijump.js) // ... and Jaani kirik on Vabaduse väljak (src/vabaduse.js) // the song stage and its tower (src/lauluvaljak.js), the shop of the hand-built fuel station, roofs the map drew into a building, the hand-built shopping centres
		this.ready = true;
		this.treesReady = this.foliage.load().catch( e => console.warn( 'tree models', e ) );

	}

	// harbours (public/harbour.json, scripts/harbour/build-harbour.py): the terrain model is older than the quays, so in the
	// harbour zones the orthophoto says where the water is. Terrain nodes are overwritten as the tiles load, the street
	// chunks take their 1 m water raster from here (roads.js buildWater) and src/harbour.js draws the quay edges.
	async loadHarbour() {

		this.harbour = null;
		try {

			const d = await ( await fetch( './harbour.json' ) ).json();
			const un = async b64 => {

				const bin = Uint8Array.from( atob( b64 ), ch => ch.charCodeAt( 0 ) );
				const st = new Blob( [ bin ] ).stream().pipeThrough( new DecompressionStream( 'deflate' ) );
				return new Uint8Array( await new Response( st ).arrayBuffer() );

			};
			const chunks = new Map();
			await Promise.all( Object.entries( d.chunks ).map( async ( [ k, v ] ) => chunks.set( k, await un( v ) ) ) );
			this.harbour = { nodes: d.nodes, chunks, edges: d.edges };
			// the ground is not drawn over the water: also where no street chunk will ever load (open basins, piers)
			const N = 250, off = Math.ceil( N * N / 8 ); // bit planes padded to whole bytes
			for ( const [ key, hb ] of chunks ) {

				const data = new Uint8Array( N * N * 4 );
				let any = false;
				for ( let k = 0; k < N * N; k ++ ) if ( ( hb[ off + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) && ( hb[ k >> 3 ] & ( 128 >> ( k & 7 ) ) ) ) { data[ k * 4 ] = 255; any = true; }
				if ( ! any ) continue;
				const tex = new THREE.DataTexture( data, N, N ); tex.needsUpdate = true;
				this.harbourMasks.set( key, tex ); this.masks.set( key, tex );

			}
			// the far terrain (50 m) takes every tenth node
			const t = this.t, S = t.tile + 1, step = t.coarse / t.cell, per = t.tile / step;
			for ( const [ k, l ] of Object.entries( d.nodes ) ) {

				const [ tx, ty ] = k.split( '_' ).map( Number );
				for ( let i = 0; i < l.length; i += 3 ) {

					if ( l[ i + 1 ] === - 9999 ) continue;
					const gy = Math.floor( l[ i ] / S ), gx = l[ i ] % S;
					if ( gx % step || gy % step ) continue;
					this.coarse[ ( ty * per + gy / step ) * t.coarseW + tx * per + gx / step ] = l[ i + 1 ];

				}

			}

		} catch ( e ) { console.warn( 'harbour', e ); }

	}

	// water bits of a street chunk inside a harbour zone: null outside; else [ water bits, zone bits ] (250 x 250, row 0 south)
	harbourBits( key ) { return this.harbour ? this.harbour.chunks.get( key ) || null : null; }

	// water at a point by the harbour rasters: true / false inside a harbour zone, null elsewhere
	harbourWater( x, z ) {

		if ( ! this.harbour || ! this.manifest ) return null;
		const { gridE, gridN, chunk } = this.manifest;
		const fe = x + ORIGIN_E - gridE, fn = - z + ORIGIN_N - gridN, cx = Math.floor( fe / chunk ), cy = Math.floor( fn / chunk );
		const hb = this.harbour.chunks.get( cx + '_' + cy );
		if ( ! hb ) return null;
		const k = Math.floor( fn - cy * chunk ) * 250 + Math.floor( fe - cx * chunk );
		if ( ! ( hb[ 7813 + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) ) return null;
		return !! ( hb[ k >> 3 ] & ( 128 >> ( k & 7 ) ) );

	}

	// inside a port's flat quays (the third plane of the harbour raster): the ground there is laid even
	harbourFlat( x, z ) {

		if ( ! this.harbour || ! this.manifest ) return false;
		const { gridE, gridN, chunk } = this.manifest;
		const fe = x + ORIGIN_E - gridE, fn = - z + ORIGIN_N - gridN, cx = Math.floor( fe / chunk ), cy = Math.floor( fn / chunk );
		const hb = this.harbour.chunks.get( cx + '_' + cy );
		if ( ! hb ) return false;
		const k = Math.floor( fn - cy * chunk ) * 250 + Math.floor( fe - cx * chunk );
		return !! ( hb[ 2 * 7813 + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) );

	}

	// a chunk's ground classes (row 0 south, size x size) before they are drawn: lawn the map guessed on a paved quay or pier
	// becomes concrete (class 12), so a quay does not read as a park
	harbourPave( key, arr ) {

		const hb = this.harbourBits( key );
		if ( ! hb || ! arr ) return;
		const S = arr.size, N = 250, off = 2 * Math.ceil( N * N / 8 ), f = N / S;
		for ( let b = 0; b < S; b ++ ) for ( let a = 0; a < S; a ++ ) {

			const k = Math.floor( b * f ) * N + Math.floor( a * f );
			if ( ! ( hb[ off + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) ) continue;
			const q = b * S + a;
			// the port's quays are one even asphalt (lawn, meadow, sand, gravel, earth and concrete read off the photo become asphalt)
			if ( ! HARBOUR_ASPHALT[ arr[ q ] ] ) continue;
			arr[ q ] = 6; arr.rgba[ q * 4 ] = 6; arr.rgba[ q * 4 + 1 ] = 6; arr.rgba[ q * 4 + 2 ] = 255;

		}

	}

	// ---------- terrain ----------
	tileKey( E, N ) {

		const t = this.t, span = t.tile * t.cell;
		return [ Math.floor( ( E - t.e0 ) / span ), Math.floor( ( N - t.n0 ) / span ) ];

	}

	loadTerrain( tx, ty ) {

		const key = tx + '_' + ty;
		let e = this.tiles.get( key );
		if ( ! e ) {

			e = { data: null };
			const t = this.t;
			e.promise = tx < 0 || ty < 0 || tx >= t.tiles || ty >= t.tiles
				? Promise.resolve()
				: Promise.all( [ fetch( `./city/h_${key}.bin` ).then( r => r.arrayBuffer() ), t.smooth ? fetch( `./city/s_${key}.bin` ).then( r => r.arrayBuffer() ) : null ] ).then( ( [ b, sb ] ) => {

					const data = new Int16Array( b );
					// smoothed heights come from the build (blurred across tile borders, 5 cm steps); stored here in decimetres
					if ( sb ) { const q = new Int16Array( sb ), f = new Float32Array( q.length ); for ( let i = 0; i < q.length; i ++ ) f[ i ] = q[ i ] / 2; e.smooth = f; } else e.smooth = blur( data, t.tile + 1 );
					e.data = data;
					const hl = this.harbour && this.harbour.nodes[ key ];
					if ( hl ) for ( let i = 0; i < hl.length; i += 3 ) { if ( hl[ i + 1 ] !== - 9999 ) data[ hl[ i ] ] = hl[ i + 1 ]; e.smooth[ hl[ i ] ] = hl[ i + 2 ]; }

				} ).catch( () => {} );
			this.tiles.set( key, e );

		}

		return e.promise;

	}

	// one smoothed height field for everything (ground, roads, trees, physics): no steps, no pits
	// the ground: smoothed terrain, raised or cut to meet the streets (which carry their own heights)
	height( x, z ) { const h = this.sample( x, z, true ); return this.roads ? h + this.roads.adjAt( x, z ) : h; }

	heightRaw( x, z ) { return this.sample( x, z, false ); }

	// for drawing things that lie on the ground (areas, paths): the ground as it is drawn (beside a retaining wall the
	// picture's ground lies at the wall's foot, see roads.js c.vadj)
	heightSmooth( x, z ) { return this.roads ? this.sample( x, z, true ) + this.roads.visAdjAt( x, z, true ) : this.height( x, z ); }

	// smoothed terrain before the streets shape it
	smoothAt( x, z ) { return this.sample( x, z, true ); }

	// tunnel mouths: a mask per chunk, where the ground is not drawn
	// the class map of a chunk's ground (src/roads.js decodes it from the road chunk): size x size cells, row 0 at the south edge
	setGroundClass( key, g ) {

		if ( g ) this.gclass.set( key, g ); else this.gclass.delete( key );
		const c = this.chunks.get( key );
		if ( c ) { c.material.userData.cls.value = g ? g.tex : NOCLASS; c.material.userData.cres.value = g ? g.size : 1; }

	}

	// the ground's own material for a piece of ground laid by someone else (the fine ground beside a wall, src/walls.js): never masked
	groundMat( key, cls ) {

		const { gridE, gridN, chunk } = this.manifest, [ cx, cy ] = key.split( '_' ).map( Number );
		return groundMaterial( 1, gridE + cx * chunk - ORIGIN_E, - ( gridN + cy * chunk - ORIGIN_N ), null, cls || this.gclass.get( key )?.tex );

	}

	setMask( key, tex ) {

		tex = tex || this.harbourMasks.get( key ) || null; // the streets give their mask back: the harbour's stays
		if ( tex ) this.masks.set( key, tex ); else this.masks.delete( key );
		const c = this.chunks.get( key );
		if ( c ) c.material.userData.mask.value = tex || NOMASK;
		for ( const p of this.patches.values() ) if ( p.key === key && p.mesh ) p.mesh.material.userData.mask.value = tex || NOMASK;

	}

	sample( x, z, smooth ) {

		const t = this.t;
		const E = x + ORIGIN_E, N = - z + ORIGIN_N;
		const span = t.tile * t.cell;
		const tx = Math.floor( ( E - t.e0 ) / span ), ty = Math.floor( ( N - t.n0 ) / span );
		const e = this.tiles.get( tx + '_' + ty );
		let d, w, gx, gy, nx;
		if ( e && e.data ) {

			d = smooth ? e.smooth : e.data; w = t.tile + 1; nx = w;
			gx = ( E - t.e0 - tx * span ) / t.cell; gy = ( N - t.n0 - ty * span ) / t.cell;

		} else {

			d = this.coarse; w = t.coarseW; nx = w;
			gx = ( E - t.e0 ) / t.coarse; gy = ( N - t.n0 ) / t.coarse;

		}

		const x0 = Math.max( 0, Math.min( nx - 2, Math.floor( gx ) ) ), y0 = Math.max( 0, Math.min( nx - 2, Math.floor( gy ) ) );
		const ax = Math.min( 1, Math.max( 0, gx - x0 ) ), ay = Math.min( 1, Math.max( 0, gy - y0 ) );
		const a = d[ y0 * w + x0 ], b = d[ y0 * w + x0 + 1 ], c = d[ ( y0 + 1 ) * w + x0 ], f = d[ ( y0 + 1 ) * w + x0 + 1 ];
		return ( ( a * ( 1 - ax ) + b * ax ) * ( 1 - ay ) + ( c * ( 1 - ax ) + f * ax ) * ay ) / 10;

	}

	// surface type under (x,z): 1 asphalt, 2 paving, 3 gravel road, 4 setts, 5 sand or earth road, 6 grass track;
	// off the roads 0 grass or 7 hard ground, read from the same aerial photo the ground is drawn from
	surface( x, z ) { return ( this.roads ? this.roads.surface( x, z ) : 0 ) || this.groundClass( x, z ); }

	groundClass( x, z ) {

		const [ cx, cy ] = this.chunkOf( x, z ), key = cx + '_' + cy, g = this.gclass.get( key );
		if ( g ) {

			const { gridE, gridN, chunk } = this.manifest;
			const i = x + ORIGIN_E - gridE - cx * chunk, j = - z + ORIGIN_N - gridN - cy * chunk;
			const k = g.size / chunk, a = Math.floor( i * k ), b = Math.floor( j * k );
			return a < 0 || b < 0 || a >= g.size || b >= g.size ? 0 : CLASS_GRIP[ g.arr[ b * g.size + a ] ] || 0;

		}

		const c = this.chunks.get( key );
		if ( ! c || ! c.cls ) return 0;
		const r = c.rect, i = Math.floor( ( x + ORIGIN_E - r.e0 ) / r.size * CLS ), j = Math.floor( ( r.n0 + r.size + z - ORIGIN_N ) / r.size * CLS );
		return i < 0 || j < 0 || i >= CLS || j >= CLS ? 0 : c.cls[ j * CLS + i ];

	}

	// grass or hard ground, cell by cell, with the rule the ground shader draws by (so what looks like lawn is slippery)
	classify( c, g ) {

		const cls = new Uint8Array( CLS * CLS ), px = g.px, r = c.rect, k3 = G_PX / G_M, lin = LIN;
		for ( let j = 0; j < CLS; j ++ ) {

			// j runs from the north edge down; the image's row 0 is its south edge
			const row = Math.max( 0, Math.min( G_PX - 1, Math.floor( ( r.n0 + r.size - ( j + 0.5 ) / CLS * r.size - g.n0 ) * k3 ) ) ) * G_PX;
			for ( let i = 0; i < CLS; i ++ ) {

				const q = ( row + Math.max( 0, Math.min( G_PX - 1, Math.floor( ( r.e0 + ( i + 0.5 ) / CLS * r.size - g.e0 ) * k3 ) ) ) ) * 4;
				const R = lin[ px[ q ] ], G = lin[ px[ q + 1 ] ], B = lin[ px[ q + 2 ] ], lum = R * 0.3 + G * 0.55 + B * 0.15;
				const gi = ( G - Math.max( R, B ) ) / ( lum + 0.02 ), olive = G >= R * 0.9 ? ( Math.min( R, G ) - B ) / ( lum + 0.02 ) : 0;
				cls[ j * CLS + i ] = Math.max( gi, olive * 0.45 - 0.03 ) > 0.05 ? 0 : 7;

			}

		}

		c.cls = cls;

	}

	// height of the ground photo: a little below the terrain, and well below any street drawn on top
	visGround( x, z ) {

		const h = ( this.roads ? this.sample( x, z, true ) + this.roads.visAdjAt( x, z ) : this.height( x, z ) ) - GROUND_SINK;
		// under water the ground drops away, so the water surface always shows; only well inside the water
		// does it drop deep (the ground mesh is coarse: a deep drop at the shore would show as a trench)
		const R = this.roads;
		const wl = R ? R.waterLevel( x, z ) : null;
		if ( wl === null ) return h;
		// in a port the water is cut out of the ground by its mask: only the open water drops, so a quay stays flat to its wall
		const hz = this.harbour ? this.harbourWater( x, z ) : null;
		const deep = R.waterLevel( x + 4, z ) !== null && R.waterLevel( x - 4, z ) !== null && R.waterLevel( x, z + 4 ) !== null && R.waterLevel( x, z - 4 ) !== null;
		if ( hz !== null && ! deep ) return h;
		return Math.min( h, wl - ( deep ? 1.5 : 0.12 ) );

	}

	// drivable surface under yRef: bridge deck, street (smoothed) or ground
	ground( x, z, yRef ) {

		if ( this.roads ) {

			const d = this.roads.driveY( x, z, yRef );
			if ( d !== null ) return d;
			if ( this.roads.surface( x, z ) ) return this.height( x, z ) + 0.065 + ( this.roads.raised( x, z ) ? RAISE : 0 ) + this.roads.railBump( x, z );
			const wl = this.roads.waterLevel( x, z );
			if ( wl !== null ) return Math.min( this.height( x, z ), wl - 4 ); // deep enough to drown in

		}

		return this.height( x, z ) - 0.07;

	}

	groundNormal( x, z, yRef, out = new THREE.Vector3() ) {

		const e = 1.0;
		const dx = this.ground( x + e, z, yRef ) - this.ground( x - e, z, yRef ), dz = this.ground( x, z + e, yRef ) - this.ground( x, z - e, yRef );
		return out.set( - dx, 2 * e, - dz ).normalize();

	}

	// after streets are built, push the photo ground under them
	resinkGround( x0, z0, x1, z1 ) {

		const fix = mesh => {

			if ( ! mesh ) return;
			const g = mesh.geometry, p = g.attributes.position;
			if ( ! g.boundingBox ) g.computeBoundingBox();
			const b = g.boundingBox;
			if ( b.max.x < x0 || b.min.x > x1 || b.max.z < z0 || b.min.z > z1 ) return;

		};

		// not all in one frame: the meshes wait in a set and sinkStep() does one per frame
		const Q = this.sinkQ || ( this.sinkQ = new Set() );
		const hit = mesh => { if ( ! mesh ) return; const g = mesh.geometry; if ( ! g.boundingBox ) g.computeBoundingBox(); const b = g.boundingBox; if ( ! ( b.max.x < x0 || b.min.x > x1 || b.max.z < z0 || b.min.z > z1 ) ) Q.add( mesh ); };
		for ( const c of this.chunks.values() ) hit( c.ground );
		for ( const p of this.patches.values() ) hit( p.mesh );
		this.sinkAt.i = 0; // the mesh in work starts over: the heights under it may have changed
		this.sinkFix = fix;

	}

	sinkStep( all = false, until = 0 ) {

		const Q = this.sinkQ;
		if ( ! Q || ! Q.size ) return;
		// a ground mesh is re-shaped a part per frame; it is handed to the card only when all of it is done
		const t0 = performance.now(), budget = all ? 1e9 : until ? until - t0 : this.jobBudget * 0.5;
		if ( budget <= 0 ) return;
		for ( const mesh of Q ) {

			if ( ! mesh.geometry || ! mesh.geometry.attributes.position ) { Q.delete( mesh ); continue; }
			const g = mesh.geometry, p = g.attributes.position, lift = mesh.userData.lift || 0;
			if ( this.sinkAt.mesh !== mesh ) { this.sinkAt.mesh = mesh; this.sinkAt.i = 0; }
			let i = this.sinkAt.i;
			for ( ; i < p.count; i ++ ) {

				if ( ( i & 63 ) === 63 && performance.now() - t0 > budget ) break;
				p.setY( i, this.visGround( p.getX( i ), p.getZ( i ) ) + lift );

			}

			this.sinkAt.i = i;
			if ( i < p.count ) return;
			Q.delete( mesh );
			this.sinkAt.mesh = null;
			p.needsUpdate = true;
			g.computeVertexNormals();
			if ( ! all ) break;

		}

	}

	normal( x, z, out = new THREE.Vector3() ) {

		const e = 2;
		const hx = this.height( x + e, z ) - this.height( x - e, z );
		const hz = this.height( x, z + e ) - this.height( x, z - e );
		return out.set( - hx, 2 * e, - hz ).normalize();

	}

	chunkOf( x, z ) {

		const { gridE, gridN, chunk } = this.manifest;
		return [ Math.floor( ( x + ORIGIN_E - gridE ) / chunk ), Math.floor( ( - z + ORIGIN_N - gridN ) / chunk ) ];

	}

	// ---------- streaming ----------
	update( x, z ) {

		if ( ! this.ready ) return 0;
		const [ cx, cy ] = this.chunkOf( x, z );
		if ( cx !== this.ccx || cy !== this.ccy ) { this.ccx = cx; this.ccy = cy; this.treeLod(); }
		const R = this.radius;
		const want = new Set(), fresh = [];
		for ( let dy = - R; dy <= R; dy ++ ) for ( let dx = - R; dx <= R; dx ++ ) {

			if ( dx * dx + dy * dy > ( R + 0.5 ) ** 2 ) continue;
			const key = ( cx + dx ) + '_' + ( cy + dy );
			want.add( key );
			const ring = Math.max( Math.abs( dx ), Math.abs( dy ) );
			const c = this.chunks.get( key );
			if ( ! c ) {

				if ( ! this.making.has( key ) ) fresh.push( [ dx * dx + dy * dy, key, cx + dx, cy + dy ] );
				continue;

			}

			if ( ! c.texZ ) this.texture( c );
			if ( c.treesLod < 0 && c.treeData && ! c.treesBusy ) { c.treesBusy = true; this.defer( () => { c.treesBusy = false; if ( c.alive && c.treesLod < 0 ) this.buildTrees( c, 1 ); } ); }

		}

		this.want = want;
		// new chunks are set up through the job queue, nearest first: a row of them never lands in one frame
		fresh.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
		for ( const [ , key, mx, my ] of fresh ) {

			this.making.add( key );
			this.defer( () => {

				this.making.delete( key );
				if ( ! this.want.has( key ) || this.chunks.has( key ) ) return;
				const n = this.loadChunk( mx, my );
				this.chunks.set( key, n );
				this.texture( n );

			} );

		}

		for ( const [ key, c ] of this.chunks ) if ( ! want.has( key ) ) this.unload( key, c );
		this.updatePatches( x, z );
		this.foliage.update( x, z );
		this.treeFarTarget( x, z );

		let ok = 0;
		for ( let dy = - 1; dy <= 1; dy ++ ) for ( let dx = - 1; dx <= 1; dx ++ ) {

			const c = this.chunks.get( ( cx + dx ) + '_' + ( cy + dy ) );
			if ( c && c.loaded ) ok ++;

		}

		return ok / 9;

	}

	defer( fn ) { return new Promise( ( done, fail ) => this.jobs.push( { fn, done, fail } ) ); }

	// The collision tree of a building chunk is built in a worker, one at a time, the chunk nearest to the car first.
	// (Until 7 Dec 2026 this was a promise chain in the order the chunks were asked for: after a trip across the map the
	// new place waited behind every chunk of the old one, also the ones already unloaded; and after one failure of the
	// worker every tree still in the chain was built on the main thread in one go, with no frame in between.)
	// A chunk unloaded while it waited is dropped. A worker that fails or does not answer in 6 s is replaced, and that
	// tree is built here through the job queue (a building chunk is 20 000 triangles at most: a few milliseconds);
	// after three such failures the worker is given up for the session. Resolves true when the tree is on the geometry.
	bvh( g, c ) {

		return new Promise( done => { ( this.bvhQ || ( this.bvhQ = [] ) ).push( { g, c, done } ); this.bvhPump(); } );

	}

	bvhPump() {

		const Q = this.bvhQ;
		if ( this.bvhBusy || ! Q || ! Q.length ) return;
		let best = - 1, bd = Infinity;
		for ( let i = Q.length - 1; i >= 0; i -- ) {

			const q = Q[ i ];
			if ( q.c && ! q.c.alive ) { Q.splice( i, 1 ); if ( i < best ) best --; q.done( false ); continue; }
			const d = q.c && this.ccx !== undefined ? ( q.c.cx - this.ccx ) ** 2 + ( q.c.cy - this.ccy ) ** 2 : 0;
			if ( d <= bd ) { bd = d; best = i; }

		}

		if ( best < 0 ) return;
		const q = Q.splice( best, 1 )[ 0 ];
		this.bvhBusy = true;
		let over = false;
		const finish = ok => { this.bvhBusy = false; q.done( ok ); this.bvhPump(); };
		const here = () => this.defer( () => { if ( q.c && ! q.c.alive ) return false; q.g.computeBoundsTree(); return true; } ).then( finish, () => finish( false ) );
		if ( this.bvhOff ) { here(); return; }
		const failed = () => {

			if ( over ) return;
			over = true; clearTimeout( timer );
			try { if ( this.bvhWorker ) this.bvhWorker.dispose(); } catch { /* already gone */ }
			this.bvhWorker = null;
			if ( ( this.bvhFails = ( this.bvhFails || 0 ) + 1 ) >= 3 ) this.bvhOff = true;
			here();

		};

		const timer = setTimeout( failed, 6000 );
		let p;
		try { this.bvhWorker = this.bvhWorker || new GenerateMeshBVHWorker(); p = this.bvhWorker.generate( q.g ); } catch ( e ) { p = Promise.reject( e ); }
		p.then( b => { if ( over ) return; over = true; clearTimeout( timer ); q.g.boundsTree = b; finish( true ); }, failed );

	}

	// A material of something that was unloaded is disposed a little later, not at once (7 Dec 2026). three.js deletes a
	// shader program when the last material using it goes; after a trip across the map every chunk of the old place is
	// gone before the first chunk of the new place is drawn, so the ground, building and facade programs were deleted
	// and compiled again on every trip (on Windows 60 .. 200 ms each, in the first frames of the new place).
	// Kept for 20 s they are still there when the new place's materials ask for the same programs.
	disposeLater( m ) { ( this.matBin || ( this.matBin = [] ) ).push( { m, t: performance.now() + 20000 } ); }

	sweepMaterials() {

		const B = this.matBin, now = performance.now();
		if ( ! B || ! B.length || B[ 0 ].t > now ) return;
		// a few a frame: the last one out of a program deletes it
		for ( let n = 0; n < 4 && B.length && B[ 0 ].t <= now; n ++ ) B.shift().m.dispose();

	}

	loadChunk( cx, cy ) {

		const { gridE, gridN, chunk } = this.manifest;
		const e0 = gridE + cx * chunk, n0 = gridN + cy * chunk;
		const c = { cx, cy, e0, n0, alive: true, loaded: false, texZ: 0, texBusy: false, ground: null, bld: null, trees: null, treesLod: - 1 };
		c.rect = { e0: e0 - 125, n0: n0 - 125, size: chunk + 250 };
		const key = cx + '_' + cy;
		c.material = groundMaterial( 1, e0 - ORIGIN_E, - ( n0 - ORIGIN_N ), this.masks.get( key ), this.gclass.get( key )?.tex ); // pushed back a little: the streets win over it
		c.bmat = buildingMaterial();
		const [ tx, ty ] = this.tileKey( e0 + 1, n0 + 1 );

		const jobs = [ this.loadTerrain( tx, ty ).then( () => this.defer( () => {

			if ( ! c.alive ) return;
			const n = 51, step = chunk / ( n - 1 );
			const g = new THREE.PlaneGeometry( 1, 1, n - 1, n - 1 );
			const p = g.attributes.position, uv = g.attributes.uv;
			for ( let j = 0; j < n; j ++ ) for ( let i = 0; i < n; i ++ ) {

				const k = j * n + i;
				const E = e0 + i * step, N = n0 + chunk - j * step;
				const x = E - ORIGIN_E, z = - ( N - ORIGIN_N );
				p.setXYZ( k, x, this.visGround( x, z ), z );
				uv.setXY( k, ( E - c.rect.e0 ) / c.rect.size, ( N - c.rect.n0 ) / c.rect.size );

			}

			g.computeVertexNormals();
			c.ground = new THREE.Mesh( g, c.material );
			stagger( c.ground ); this.group.add( c.ground );

		} ) ) ];

		if ( this.hasBuildings.has( key ) ) {

			jobs.push( chunkBin( 'c', cx, cy ).then( buf => this.defer( () => c.alive ? this.makeBuildings( buf, c ) : null ) ).then( mesh => mesh && this.bvh( mesh.geometry, c ).then( () => {

				if ( ! c.alive ) { mesh.geometry.disposeBoundsTree(); mesh.geometry.dispose(); return; }
				c.bld = mesh;
				stagger( mesh ); this.group.add( mesh );
				// the ground band round the walls, once the terrain is in (its height decides where the band lies)
				jobs[ 0 ].then( () => this.defer( () => {

					if ( ! c.alive || c.ao || ! c.bld ) return;
					const g = c.bld.geometry;
					c.ao = aoSkirt( g.attributes.position.array, g.attributes.aBT.array, g.index.array, ( x, z ) => this.height( x, z ) + 0.16 ); // over the streets (+0.065) and raised pavements (+0.11); a lawn lies lower still
					if ( c.ao ) { c.ao.visible = this.ao; stagger( c.ao ); this.group.add( c.ao ); }

				} ) );

			} ) ).catch( () => {} ) );

		}

		if ( this.hasTrees.has( key ) ) {

			jobs.push( Promise.all( [ chunkBin( 't', cx, cy ), jobs[ 0 ] ] ).then( ( [ buf ] ) => {

				if ( ! c.alive ) return;
				return this.defer( () => { if ( c.alive ) this.parseTrees( buf, c ); } );

			} ).catch( () => {} ) );

		}

		Promise.all( jobs ).then( () => { c.loaded = true; } );
		return c;

	}

	// streets under buildings: the boxes near this mesh are cut out of it (src/passages.js)
	passageCut( mesh, more ) {

		const all = ( ( this.manifest && this.manifest.passages ) || [] ).concat( more || [] );
		if ( ! all || ! all.length ) return null;
		const p = mesh.pos;
		let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
		for ( let i = 0; i < p.length; i += 3 ) { if ( p[ i ] < x0 ) x0 = p[ i ]; if ( p[ i ] > x1 ) x1 = p[ i ]; if ( p[ i + 2 ] < z0 ) z0 = p[ i + 2 ]; if ( p[ i + 2 ] > z1 ) z1 = p[ i + 2 ]; }
		const near = all.filter( b => { const bb = boxBounds( b ); return bb[ 1 ] > x0 && bb[ 0 ] < x1 && bb[ 3 ] > z0 && bb[ 2 ] < z1; } );
		if ( ! near.length ) return null;
		try { return cutMesh( mesh, near ); } catch ( e ) { console.warn( 'passage cut', e ); return null; }

	}

	makeBuildings( buf, c ) {

		const hdr = new Uint32Array( buf, 0, 4 );
		const nv = hdr[ 1 ], ni = hdr[ 2 ], wide = hdr[ 3 ];
		const q = new Int16Array( buf, 16, nv * 3 );
		const aOff = 16 + ( nv * 3 + ( ( nv * 3 ) % 2 ) ) * 2;
		const aq = new Int16Array( buf, aOff, nv * 2 );
		const iOff = aOff + nv * 4;
		const idx = wide ? new Uint32Array( buf.slice( iOff ) ) : new Uint16Array( buf.slice( iOff ) );
		const pos = new Float32Array( nv * 3 ), uv = new Float32Array( nv * 2 ), bt = new Float32Array( nv * 2 );
		const ox = c.e0 - ORIGIN_E, oz = - ( c.n0 - ORIGIN_N );
		for ( let i = 0; i < nv; i ++ ) {

			const de = q[ i * 3 ] / 10, h = q[ i * 3 + 1 ] / 10, dn = q[ i * 3 + 2 ] / 10;
			pos[ i * 3 ] = ox + de;
			pos[ i * 3 + 1 ] = h;
			pos[ i * 3 + 2 ] = oz - dn;
			uv[ i * 2 ] = ( c.e0 + de - c.rect.e0 ) / c.rect.size;
			uv[ i * 2 + 1 ] = ( c.n0 + dn - c.rect.n0 ) / c.rect.size;
			bt[ i * 2 ] = aq[ i * 2 ] / 10;
			bt[ i * 2 + 1 ] = aq[ i * 2 + 1 ] / 10;

		}

		let P = pos, UV = uv, BT = bt, I = idx.subarray( 0, ni );
		const cut = this.passageCut( { pos, attrs: [ uv, bt ], index: I } );
		if ( cut ) {

			// close the hole: a ceiling (plain concrete, marked by aBT.x = -1000) and the side walls
			const quads = passageCaps( cut.cut, v => v[ 5 ] + ',' + v[ 6 ] );
			const n0 = cut.pos.length / 3, n1 = n0 + quads.length * 4;
			P = new Float32Array( n1 * 3 ); P.set( cut.pos );
			UV = new Float32Array( n1 * 2 ); UV.set( cut.attrs[ 0 ] );
			BT = new Float32Array( n1 * 2 ); BT.set( cut.attrs[ 1 ] );
			I = new Uint32Array( cut.index.length + quads.length * 6 ); I.set( cut.index );
			let w = cut.index.length;
			quads.forEach( ( q, k ) => {

				const b = n0 + k * 4;
				q.pts.forEach( ( p, j ) => {

					P.set( p, ( b + j ) * 3 );
					UV[ ( b + j ) * 2 ] = ( p[ 0 ] + ORIGIN_E - c.rect.e0 ) / c.rect.size;
					UV[ ( b + j ) * 2 + 1 ] = ( - p[ 2 ] + ORIGIN_N - c.rect.n0 ) / c.rect.size;
					BT[ ( b + j ) * 2 ] = q.ceiling ? - 1000 : q.sample[ 5 ];
					BT[ ( b + j ) * 2 + 1 ] = q.ceiling ? - 990 : q.sample[ 6 ];

				} );
				I.set( [ b, b + 1, b + 2, b, b + 2, b + 3 ], w ); w += 6;

			} );

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.BufferAttribute( P, 3 ) );
		g.setAttribute( 'uv', new THREE.BufferAttribute( UV, 2 ) );
		g.setAttribute( 'aBT', new THREE.BufferAttribute( BT, 2 ) );
		g.setIndex( new THREE.BufferAttribute( I, 1 ) );
		g.computeBoundingSphere();
		return new THREE.Mesh( g, c.bmat ); // the collision tree comes from the worker (bvh)

	}

	// ---------- trees ----------
	parseTrees( buf, c ) {

		const dv = new DataView( buf );
		const n = dv.getUint32( 0, true );
		const T = { n, x: new Float32Array( n ), z: new Float32Array( n ), y: new Float32Array( n ), h: new Float32Array( n ), cr: new Float32Array( n ), conif: new Uint8Array( n ), fallen: new Uint8Array( n ), gone: new Uint8Array( n ) };
		const ox = c.e0 - ORIGIN_E, oz = - ( c.n0 - ORIGIN_N );
		for ( let i = 0; i < n; i ++ ) {

			const o = 4 + i * 8;
			T.x[ i ] = ox + dv.getUint16( o, true ) / 100;
			T.z[ i ] = oz - dv.getUint16( o + 2, true ) / 100;
			T.h[ i ] = Math.max( 1, dv.getUint8( o + 4 ) / 4 * TREE_SCALE );
			T.cr[ i ] = Math.max( 1, dv.getUint8( o + 5 ) / 8 * TREE_SCALE );
			T.conif[ i ] = dv.getUint8( o + 6 );
			T.y[ i ] = this.height( T.x[ i ], T.z[ i ] );

		}

		c.treeData = T;
		this.cullTrees( c );

	}

	// lidar trees standing on a street or a car park (mapping noise, overhanging crowns) are removed
	cullTrees( c ) {

		const T = c.treeData;
		if ( ! T || ! this.roads ) return;
		const r = this.roads.chunks.get( c.cx + '_' + c.cy );
		if ( ! r || ! r.surf || ! r.shaped || c.culled ) return; // (shaped: the ground under the trees is final, beside a wall it moves by metres)
		c.culled = true;
		let n = 0;
		for ( let i = 0; i < T.n; i ++ ) {

			const y = this.height( T.x[ i ], T.z[ i ] );
			if ( Math.abs( y - T.y[ i ] ) > 0.05 ) { T.y[ i ] = y; n ++; }

			const s = this.roads.surface( T.x[ i ], T.z[ i ] );
			if ( s === 1 || s === 4 || ( this.treeClear && this.treeClear( T.x[ i ], T.z[ i ] ) ) ) { T.gone[ i ] = 1; n ++; } // (treeClear: a place that lays its own ground, the Lauluväljak circuit)

		}

		if ( n && c.trees ) this.buildTrees( c, c.treesLod );
		if ( n ) this.foliage.last = null;

	}

	treeMatrices( T, i, m, part, fall ) {

		if ( T.gone[ i ] ) return m.makeScale( 0, 0, 0 );
		const h = T.h[ i ], cr = T.cr[ i ], bush = h < BUSH;
		const pos = new THREE.Vector3( T.x[ i ], T.y[ i ], T.z[ i ] );
		const q = new THREE.Quaternion();
		if ( fall ) q.setFromAxisAngle( fall.axis, fall.angle );
		const local = new THREE.Matrix4();
		if ( part === 'trunk' ) {

			const r = bush ? 0 : Math.min( 0.45, 0.12 + h * 0.012 );
			const pine = pineAt( T, i );
			local.compose( new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3( r * ( pine ? 1.6 : 2 ), bush ? 0.001 : h * ( pine ? 0.82 : T.conif[ i ] ? 0.35 : 0.55 ), r * ( pine ? 1.6 : 2 ) ) );

		} else if ( pineAt( T, i ) ) {

			const r = Math.max( 1.2, Math.min( cr * 0.45, h * 0.2 ) ), ry = Math.max( 1.4, h * 0.17 );
			local.compose( new THREE.Vector3( 0, h - ry * 1.15, 0 ), new THREE.Quaternion(), new THREE.Vector3( r, ry, r ) );

		} else if ( T.conif[ i ] && ! bush ) {

			const r = Math.min( cr * 0.42, h * 0.26 );
			local.compose( new THREE.Vector3( 0, h * 0.15, 0 ), new THREE.Quaternion(), new THREE.Vector3( r, h * 0.85, r ) );

		} else {

			const r = bush ? Math.max( h * 0.55, cr * 0.5 ) : Math.max( 1, Math.min( cr * 0.42, h * 0.3 ) );
			const ry = bush ? h * 0.5 : Math.max( r * 0.95, h * 0.3 );
			local.compose( new THREE.Vector3( 0, bush ? h * 0.45 : h - ry, 0 ), new THREE.Quaternion(), new THREE.Vector3( r, ry, r ) );

		}

		m.compose( pos, q, new THREE.Vector3( 1, 1, 1 ) ).multiply( local );
		return m;

	}

	// ---- tree cards (treecards.js): every far tree a picture of its own model ----
	// main.js calls this once the tree models are in: draws the atlas and rebuilds the trees that stand already
	initCards( renderer, o, cell ) {

		if ( ! this.foliage.lib ) return false;
		if ( ! this.cards ) this.cards = new TreeCards( o );
		this.cards.bake( renderer, this.foliage.lib, cell );
		this.cardCell = cell;
		for ( const c of this.chunks.values() ) if ( c.treeData && ( c.trees || c.treeData.meshes ) ) this.buildTrees( c, c.treesLod );
		return true;

	}

	// the card of tree i stands exactly as its near model does (foliage.js write): same turn, same height, same width
	cardMatrix( T, i, m, fall ) {

		if ( T.gone[ i ] ) return m.makeScale( 0, 0, 0 );
		const F = this.foliage, sp = F.lib[ F.species( T, i ) ];
		const r = cardHash( i * 13.7 + T.z[ i ] );
		_cqy.setFromAxisAngle( _cup, r * Math.PI * 2 );
		if ( fall ) _cq.setFromAxisAngle( fall.axis, fall.angle ).multiply( _cqy ); else _cq.copy( _cqy );
		const sc = Math.max( 0.35, T.h[ i ] / ( sp ? sp.h : 10 ) ), wide = 0.85 + 0.3 * cardHash( i * 3.1 );
		return m.compose( _cp.set( T.x[ i ], T.y[ i ] - 0.05, T.z[ i ] ), _cq, _cs.set( sc * wide, sc, sc * wide ) );

	}

	// species row, a brightness of its own, and how much higher or lower the ground is where its shadow falls
	cardColor( T, i, col, c ) {

		const name = this.foliage.species( T, i );
		let dy = 0;
		if ( c && c.culled && ! T.gone[ i ] ) {

			const hc = T.h[ i ] * 0.6;
			const sx = T.x[ i ] + this.cards.cast.x * hc, sz = T.z[ i ] + this.cards.cast.y * hc;
			dy = this.ground( sx, sz, T.y[ i ] + 2 ) - T.y[ i ];
			if ( ! ( dy > - 7.5 && dy < 7.5 ) ) dy = 0;

		}

		return col.setRGB( this.cards.row( name ) / 16, Math.sin( i * 91.7 ) * 0.5 + 0.5, 0.5 + dy / 16 );

	}

	buildCards( c, lod ) {

		const T = c.treeData, K = this.cards, n = T.n;
		c.treesLod = lod;
		const m = new THREE.Matrix4(), col = new THREE.Color();
		let cards, holder = null;
		if ( this.poolTrees ) {

			if ( ! this.treePools ) this.treePools = new Pools( this.group, 1000 );
			if ( ! this.cardSetup ) this.cardSetup = im => {

				im.customDepthMaterial = K.depth; im.userData.trees = 1; im.userData.sh = 1; im.userData.tgc = 1; im.castShadow = !! this.cardShadows; im.receiveShadow = false;
				im.instanceColor = new THREE.InstancedBufferAttribute( new Float32Array( im.instanceMatrix.count * 3 ), 3 );
				im.add( K.patchFor( im ) );

			};
			let ax = 0, az = 0, ay = 0;
			for ( let i = 0; i < n; i ++ ) { ax += T.x[ i ]; az += T.z[ i ]; ay += T.y[ i ]; }
			ax /= Math.max( 1, n ); az /= Math.max( 1, n ); ay /= Math.max( 1, n );
			cards = new View( this.treePools.get( 'tc', K.geo, K.mat, ax, az, ay, { cap: 8192, setup: this.cardSetup } ), n );

		} else {

			cards = new THREE.InstancedMesh( K.geo, K.mat, Math.max( 1, n ) );
			cards.count = n;
			cards.instanceColor = new THREE.InstancedBufferAttribute( new Float32Array( Math.max( 1, n ) * 3 ), 3 );
			cards.customDepthMaterial = K.depth; cards.userData.trees = 1; cards.userData.sh = 1; cards.userData.tgc = 1; cards.castShadow = !! this.cardShadows; cards.receiveShadow = false;
			// bounds from the trees themselves (the card geometry is a unit square: three.js cannot know how tall a tree is)
			let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9, y0 = 1e9, y1 = - 1e9;
			for ( let i = 0; i < n; i ++ ) { x0 = Math.min( x0, T.x[ i ] ); x1 = Math.max( x1, T.x[ i ] ); z0 = Math.min( z0, T.z[ i ] ); z1 = Math.max( z1, T.z[ i ] ); y0 = Math.min( y0, T.y[ i ] ); y1 = Math.max( y1, T.y[ i ] + T.h[ i ] ); }
			if ( ! n ) x0 = x1 = z0 = z1 = y0 = y1 = 0;
			cards.boundingSphere = new THREE.Sphere( new THREE.Vector3( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2, ( z0 + z1 ) / 2 ), Math.hypot( x1 - x0, y1 - y0, z1 - z0 ) / 2 + 30 );
			cards.add( K.patchFor( cards ) );
			holder = new THREE.Group(); holder.add( cards );

		}

		T.slot = new Int32Array( n );
		for ( let i = 0; i < n; i ++ ) {

			cards.setMatrixAt( i, this.cardMatrix( T, i, m, T.fallen[ i ] ? T.fall?.[ i ] : null ) );
			cards.setColorAt( i, this.cardColor( T, i, col, c ) );
			T.slot[ i ] = i;

		}

		if ( holder ) { cards.instanceMatrix.needsUpdate = true; cards.instanceColor.needsUpdate = true; }
		T.meshes = { crownD: cards, crownC: NO_MESH, trunks: NO_MESH, cards: true };
		c.trees = holder || T.meshes;
		c.treesAt = c.treesAt || performance.now();
		if ( holder ) { stagger( holder ); this.group.add( holder ); }

	}

	// the tiers' say (main.js applyDetail): cards drawn into the shadow map or not
	setCardShadows( on ) {

		this.cardShadows = on;
		this.group.traverse( o => { if ( o.userData.trees && o.userData.tgc && o.material === this.cards?.mat ) o.castShadow = on; } );

	}

	buildTrees( c, lod ) {

		const T = c.treeData;
		this.dropTrees( c );
		if ( this.cards && this.cards.ready && this.foliage.lib ) return this.buildCards( c, lod );
		if ( ! this.poolTrees ) return this.buildTreesChunk( c, lod );
		c.treesLod = lod;
		if ( ! this.treePools ) {

			this.treePools = new Pools( this.group, 1000 );
			this.treeSetup = m => { m.customDepthMaterial = hiddenDepth; m.userData.trees = 1; };

		}

		const decid = [], conif = [];
		for ( let i = 0; i < T.n; i ++ ) ( coneAt( T, i ) ? conif : decid ).push( i );
		// the block's pools, keyed by a point of the chunk (its first tree, or the middle of its trees)
		let ax = 0, az = 0, ay = 0;
		for ( let i = 0; i < T.n; i ++ ) { ax += T.x[ i ]; az += T.z[ i ]; ay += T.y[ i ]; }
		ax /= Math.max( 1, T.n ); az /= Math.max( 1, T.n ); ay /= Math.max( 1, T.n );
		const P = this.treePools, opt = { cap: 8192, setup: this.treeSetup };
		const ring = this.ccx === undefined ? 0 : Math.max( Math.abs( c.cx - this.ccx ), Math.abs( c.cy - this.ccy ) );
		const full = this.crown >= 2 ? 99 : this.crown;
		const crownD = new View( ring <= full ? P.get( 'cd', crownDecid, treeMats.crown, ax, az, ay, opt ) : P.get( 'cl', crownLow, treeMats.crown, ax, az, ay, opt ), decid.length );
		const crownC = new View( P.get( 'cc', crownConif, treeMats.crown, ax, az, ay, opt ), conif.length );
		const trunks = new View( P.get( 'tr', trunkGeo, treeMats.trunk, ax, az, ay, opt ), T.n );
		crownD.at = [ ax, az, ay ];
		const m = new THREE.Matrix4(), col = new THREE.Color();
		T.slot = new Int32Array( T.n );
		decid.forEach( ( i, k ) => {

			crownD.setMatrixAt( k, this.treeMatrices( T, i, m, 'crown', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
			// summer greens by species (the same pick as the near model, foliage.js): birch light and yellowish, lime and
			// maple mid green, oak and poplar darker
			const sp = this.foliage.species( T, i ), s = ( Math.sin( i * 91.7 ) * 0.5 + 0.5 );
			const base = SUMMER[ sp ] || SUMMER.hornbeam;
			col.setRGB( base[ 0 ] * ( 0.88 + s * 0.24 ), base[ 1 ] * ( 0.9 + s * 0.2 ), base[ 2 ] * ( 0.88 + s * 0.24 ) );
			if ( T.h[ i ] < BUSH ) col.multiplyScalar( 0.85 );
			crownD.setColorAt( k, col );
			T.slot[ i ] = k;

		} );
		conif.forEach( ( i, k ) => {

			crownC.setMatrixAt( k, this.treeMatrices( T, i, m, 'crown', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
			const s = ( Math.sin( i * 37.3 ) * 0.5 + 0.5 );
			col.setRGB( 0.11 + s * 0.05, 0.25 + s * 0.08, 0.13 + s * 0.05 ); // spruce and pine: deep blue-green
			crownC.setColorAt( k, col );
			T.slot[ i ] = k;

		} );
		for ( let i = 0; i < T.n; i ++ ) trunks.setMatrixAt( i, this.treeMatrices( T, i, m, 'trunk', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
		T.meshes = { crownD, crownC, trunks };
		c.trees = T.meshes;
		c.treesAt = c.treesAt || performance.now();

	}

	// a chunk's trees give their pool slots back
	dropTrees( c ) {

		const M = c.treeData && c.treeData.meshes;
		if ( M && M.crownD.release ) { M.crownD.release(); M.crownC.release(); M.trunks.release(); }
		else if ( c.trees && c.trees.isObject3D ) { const g = c.trees; this.group.remove( g ); this.defer( () => g.children.forEach( m => m.dispose() ) ); }
		if ( c.treeData ) c.treeData.meshes = null;
		c.trees = null;

	}

	// pooled trees on the upper tiers (draw calls cost more than triangles there), one mesh a chunk below (quality.js)
	setPoolTrees( on ) {

		if ( this.poolTrees === on ) return;
		this.poolTrees = on;
		for ( const c of this.chunks.values() ) if ( c.treeData && ( c.trees || c.treeData.meshes ) ) this.buildTrees( c, c.treesLod );

	}

	buildTreesChunk( c, lod ) {

		const T = c.treeData;
		c.treesLod = lod;
		const g = new THREE.Group();
		const decid = [], conif = [];
		for ( let i = 0; i < T.n; i ++ ) ( coneAt( T, i ) ? conif : decid ).push( i );
		const crownD = new THREE.InstancedMesh( lod ? crownDecid : crownDecid, treeMats.crown, Math.max( 1, decid.length ) );
		const crownC = new THREE.InstancedMesh( crownConif, treeMats.crown, Math.max( 1, conif.length ) );
		const trunks = new THREE.InstancedMesh( trunkGeo, treeMats.trunk, Math.max( 1, T.n ) );
		const m = new THREE.Matrix4(), col = new THREE.Color();
		T.slot = new Int32Array( T.n );
		decid.forEach( ( i, k ) => {

			crownD.setMatrixAt( k, this.treeMatrices( T, i, m, 'crown', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
			// summer greens by species (the same pick as the near model, foliage.js): birch light and yellowish, lime and
			// maple mid green, oak and poplar darker
			const sp = this.foliage.species( T, i ), s = ( Math.sin( i * 91.7 ) * 0.5 + 0.5 );
			const base = SUMMER[ sp ] || SUMMER.hornbeam;
			col.setRGB( base[ 0 ] * ( 0.88 + s * 0.24 ), base[ 1 ] * ( 0.9 + s * 0.2 ), base[ 2 ] * ( 0.88 + s * 0.24 ) );
			if ( T.h[ i ] < BUSH ) col.multiplyScalar( 0.85 );
			crownD.setColorAt( k, col );
			T.slot[ i ] = k;

		} );
		conif.forEach( ( i, k ) => {

			crownC.setMatrixAt( k, this.treeMatrices( T, i, m, 'crown', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
			const s = ( Math.sin( i * 37.3 ) * 0.5 + 0.5 );
			col.setRGB( 0.11 + s * 0.05, 0.25 + s * 0.08, 0.13 + s * 0.05 ); // spruce and pine: deep blue-green
			crownC.setColorAt( k, col );
			T.slot[ i ] = k;

		} );
		for ( let i = 0; i < T.n; i ++ ) trunks.setMatrixAt( i, this.treeMatrices( T, i, m, 'trunk', T.fallen[ i ] ? T.fall?.[ i ] : null ) );
		crownD.count = decid.length; crownC.count = conif.length;
		crownD.instanceColor && ( crownD.instanceColor.needsUpdate = true );
		crownC.instanceColor && ( crownC.instanceColor.needsUpdate = true );
		for ( const im of [ crownD, crownC, trunks ] ) { im.computeBoundingSphere(); im.customDepthMaterial = hiddenDepth; g.add( im ); }
		T.meshes = { crownD, crownC, trunks };
		c.trees = g;
		c.treesAt = c.treesAt || performance.now();
		stagger( g ); this.group.add( g );
		this.treeLod( c );

	}


	// far tree crowns by distance (see `crown`): swap the crown geometry of whole chunks, nothing is rebuilt
	treeLod( one ) {

		if ( this.ccx === undefined ) return;
		const full = this.crown >= 2 ? 99 : this.crown;
		for ( const c of one ? [ one ] : this.chunks.values() ) {

			const m = c.treeData && c.treeData.meshes;
			if ( ! m || m.cards ) continue;
			const ring = Math.max( Math.abs( c.cx - this.ccx ), Math.abs( c.cy - this.ccy ) );
			if ( ! m.crownD.moveTo ) { const geo = ring <= full ? crownDecid : crownLow; if ( m.crownD.geometry !== geo ) m.crownD.geometry = geo; continue; }
			const [ ax, az, ay ] = m.crownD.at, opt = { cap: 8192, setup: this.treeSetup };
			m.crownD.moveTo( ring <= full ? this.treePools.get( 'cd', crownDecid, treeMats.crown, ax, az, ay, opt ) : this.treePools.get( 'cl', crownLow, treeMats.crown, ax, az, ay, opt ) );

		}

	}

	// standing trees (not bushes) within r of (x,z)
	treesNear( x, z, r, out = [] ) {

		out.length = 0;
		const [ cx, cy ] = this.chunkOf( x, z );
		for ( let dy = - 1; dy <= 1; dy ++ ) for ( let dx = - 1; dx <= 1; dx ++ ) {

			const c = this.chunks.get( ( cx + dx ) + '_' + ( cy + dy ) );
			const T = c && c.treeData;
			if ( ! T ) continue;
			// a grid of 8 m cells per chunk, made on first use (8 Dec 2026): the car asks this 120 times a second and a forest
			// chunk has thousands of trees; going through all of them in nine chunks was a tenth of the frame's JS
			const G = T.grid || ( T.grid = cellGrid( T.n, i => T.x[ i ], i => T.z[ i ] ) );
			for ( let gz = Math.floor( ( z - r ) / CELL ); gz <= Math.floor( ( z + r ) / CELL ); gz ++ ) for ( let gx = Math.floor( ( x - r ) / CELL ); gx <= Math.floor( ( x + r ) / CELL ); gx ++ ) {

				const L = G.get( gx * 131072 + gz );
				if ( L ) for ( const i of L ) {

					if ( T.fallen[ i ] || T.gone[ i ] || T.h[ i ] < BUSH ) continue;
					const ddx = T.x[ i ] - x, ddz = T.z[ i ] - z;
					if ( ddx * ddx + ddz * ddz < r * r ) out.push( { c, i, x: T.x[ i ], z: T.z[ i ], y: T.y[ i ], h: T.h[ i ], r: Math.min( 0.45, 0.12 + T.h[ i ] * 0.012 ) } );

				}

			}

		}

		if ( this.props ) this.props.near( x, z, r, out );
		return out;

	}

	// is (x,z) inside a bush? returns 0..1
	inBush( x, z ) {

		const [ cx, cy ] = this.chunkOf( x, z );
		const c = this.chunks.get( cx + '_' + cy );
		const T = c && c.treeData;
		if ( ! T ) return 0;
		for ( let i = 0; i < T.n; i ++ ) {

			if ( T.h[ i ] >= BUSH || T.gone[ i ] ) continue;
			const r = Math.max( T.h[ i ] * 0.55, T.cr[ i ] * 0.5 );
			const ddx = T.x[ i ] - x, ddz = T.z[ i ] - z;
			if ( ddx * ddx + ddz * ddz < r * r ) return 1;

		}

		return 0;

	}

	fellTree( tree, dirX, dirZ, speed ) {

		if ( tree.fell ) return tree.fell( dirX, dirZ, speed );
		const T = tree.c.treeData, i = tree.i;
		if ( T.fallen[ i ] ) return;
		T.fallen[ i ] = 1;
		T.fall = T.fall || [];
		const axis = new THREE.Vector3( dirZ, 0, - dirX ).normalize(); // up x dir
		T.fall[ i ] = { axis, angle: 0 };
		this.falling.push( { T, i, c: tree.c, v: 0 } );
		if ( this.onTreeFall ) this.onTreeFall( T.h[ i ] );

	}

	// How far trees may be drawn: up to the nearest chunk around whose trees are not built yet (or were built under a second
	// ago: they still reach the graphics card a piece a frame, reveal.js), less a margin for the next quarter second of driving.
	treeFarTarget( x, z ) {

		const { gridE, gridN, chunk } = this.manifest, [ cx, cy ] = this.chunkOf( x, z ), R = this.radius + 1, now = performance.now();
		let best = 1e5;
		for ( let dy = - R; dy <= R; dy ++ ) for ( let dx = - R; dx <= R; dx ++ ) {

			const key = ( cx + dx ) + '_' + ( cy + dy ), c = this.chunks.get( key );
			if ( c && c.loaded && ( ! this.hasTrees.has( key ) || ( c.treeData && c.treeData.meshes && now - ( c.treesAt || 0 ) > 1000 ) ) ) continue;
			const x0 = ( cx + dx ) * chunk - ORIGIN_E + gridE, z1 = - ( ( cy + dy ) * chunk + gridN - ORIGIN_N );
			const ex = Math.max( x0 - x, 0, x - x0 - chunk ), ez = Math.max( z1 - chunk - z, 0, z - z1 );
			best = Math.min( best, Math.hypot( ex, ez ) );

		}

		this.farT = best;

	}

	// every frame: the two dissolve bands round the car (foliage.js treeFade)
	treeFade( x, z, dt, fogFar = 1e5, snap = false ) {

		const F = this.foliage, near = treeFade.near, far = treeFade.far;
		const jump = snap || this._tfx === undefined || Math.hypot( x - this._tfx, z - this._tfz ) > 60;
		const v = jump ? 0 : Math.hypot( x - this._tfx, z - this._tfz ) / Math.max( 1e-3, dt );
		this._tfx = x; this._tfz = z;
		this._tfv = jump ? 0 : ( this._tfv || 0 ) + ( v - ( this._tfv || 0 ) ) * Math.min( 1, dt * 3 );
		// near: the models stand for every tree within `reach` of where they were picked (4 times a second); keep the band
		// inside that from wherever the car is now, and keep it steady (it moves out slowly, in only when it has to)
		if ( F.lib && F.reach > 8 ) {

			const hard = F.reach - Math.hypot( x - F.cx, z - F.cz ) - 1;
			const aim = F.reach - this._tfv * 0.3 - 3;
			this._tn = jump || this._tn === undefined ? aim : Math.min( aim, this._tn + 25 * dt, Math.max( this._tn - 40 * dt, aim ) );
			const r1 = Math.max( 2, Math.min( hard, this._tn ) );
			near.set( x, z, r1 - Math.max( 8, r1 * 0.3 ), r1 );

		} else near.set( x, z, - 2, - 1 );
		// far: grows out as chunks fill (a dissolve of ~1.5 s), pulls in at once when it must
		const aimF = Math.min( fogFar, ( this.farT ?? 0 ) - this._tfv * 0.3 - 20 );
		this._tf = jump || this._tf === undefined ? aimF : Math.min( aimF, this._tf + 110 * dt );
		const f1 = Math.max( 30, this._tf );
		far.set( f1 - Math.max( 50, f1 * 0.18 ), f1 );

	}

	animate( dt ) {

		windTick( dt );
		this.sweepMaterials();
		if ( this.treePools ) { this.treePools.flush(); if ( ( this._sw = ( this._sw || 0 ) + dt ) > 5 ) { this._sw = 0; this.treePools.sweep(); } }
		if ( this.falling.length ) this.foliage.write();
		const m = new THREE.Matrix4();
		for ( let k = this.falling.length - 1; k >= 0; k -- ) {

			const f = this.falling[ k ];
			const st = f.T.fall[ f.i ];
			f.v += ( 1.2 + Math.sin( st.angle ) * 9 ) * dt;
			st.angle = Math.min( Math.PI / 2 - 0.08, st.angle + f.v * dt );
			const T = f.T, M = T.meshes;
			if ( M && M.cards ) {

				M.crownD.setMatrixAt( f.i, this.cardMatrix( T, f.i, m, st ) );
				M.crownD.instanceMatrix.needsUpdate = true;

			} else if ( M ) {

				const crown = coneAt( T, f.i ) ? M.crownC : M.crownD;
				crown.setMatrixAt( T.slot[ f.i ], this.treeMatrices( T, f.i, m, 'crown', st ) );
				M.trunks.setMatrixAt( f.i, this.treeMatrices( T, f.i, m, 'trunk', st ) );
				crown.instanceMatrix.needsUpdate = true;
				M.trunks.instanceMatrix.needsUpdate = true;

			}

			if ( st.angle >= Math.PI / 2 - 0.08 || ! f.c.alive ) this.falling.splice( k, 1 );

		}

	}

	// ---------- ground images ----------
	loadGround( tx, ty ) {

		const key = tx + '_' + ty;
		let p = this.grounds.get( key );
		if ( ! p ) {

			const t = this.t;
			p = tx < 0 || ty < 0 || tx >= t.tiles || ty >= t.tiles ? Promise.resolve( null ) : fetch( `./ground/g_${key}.webp` )
				.then( r => r.ok ? r.blob() : Promise.reject() )
				.then( b => createImageBitmap( b, { imageOrientation: 'flipY' } ) ) // decoded off the main thread; row 0 is the south edge
				.then( bmp => {

					const tex = new THREE.Texture( bmp );
					tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
					// the same pixels for the grass / hard ground raster under the tyres
					const cv = document.createElement( 'canvas' ); cv.width = cv.height = G_PX;
					const ctx = cv.getContext( '2d', { willReadFrequently: true } ); ctx.drawImage( bmp, 0, 0 );
					return { tex, px: ctx.getImageData( 0, 0, G_PX, G_PX ).data, e0: t.e0 + tx * t.tile * t.cell - G_PAD, n0: t.n0 + ty * t.tile * t.cell - G_PAD };

				} ).catch( () => null );
			this.grounds.set( key, p );

		}

		return p;

	}

	// a chunk draws its 500 m window of the tile's image: one shared upload per tile, no work per chunk
	texture( c ) {

		c.texZ = 1;
		const [ tx, ty ] = this.tileKey( c.e0 + 1, c.n0 + 1 );
		this.loadGround( tx, ty ).then( g => {

			if ( ! c.alive || ! g ) return;
			this.classify( c, g );
			const tex = g.tex.clone();
			tex.repeat.setScalar( c.rect.size / G_M );
			tex.offset.set( ( c.rect.e0 - g.e0 ) / G_M, ( c.rect.n0 - g.n0 ) / G_M );
			// The clone shares the tile's pixels. needsUpdate would mark the pixels themselves as changed and send the
			// whole tile to the card again for every chunk; raising the version alone only binds the texture already there.
			tex.version = 1;
			c.bmat.map = tex; c.bmat.needsUpdate = true; // roofs keep their photo colour; the ground is drawn from the class map

		} );

	}

	// grounding band: strength 0 = off (quality.js TIERS `ao`), far = where it has faded out (the fog's far end)
	setAO( k, far ) {

		AO.k.value = k; AO.far.value = far;
		this.ao = k > 0;
		for ( const c of this.chunks.values() ) if ( c.ao ) c.ao.visible = this.ao;

	}

	// (the sharp photo patches around the car are gone with the photos)
	updatePatches() {}

	unload( key, c ) {

		c.alive = false;
		this.chunks.delete( key );
		// out of the scene at once; the memory is handed back through the job queue, a piece a frame
		if ( c.ground ) this.group.remove( c.ground );
		if ( c.bld ) this.group.remove( c.bld );
		if ( c.ao ) { this.group.remove( c.ao ); const g = c.ao.geometry; this.defer( () => g.dispose() ); }
		this.dropTrees( c );
		this.defer( () => { if ( c.ground ) c.ground.geometry.dispose(); if ( c.bmat.map && c.bmat.map !== PLACEHOLDER ) c.bmat.map.dispose(); this.disposeLater( c.material ); } );
		this.defer( () => { if ( c.bld ) { c.bld.geometry.disposeBoundsTree(); c.bld.geometry.dispose(); } this.disposeLater( c.bmat ); } );

	}

	// ---------- queries ----------
	nearMeshes( x, z ) {

		const [ cx, cy ] = this.chunkOf( x, z );
		const out = [];
		for ( let dy = - 1; dy <= 1; dy ++ ) for ( let dx = - 1; dx <= 1; dx ++ ) {

			const c = this.chunks.get( ( cx + dx ) + '_' + ( cy + dy ) );
			if ( c && c.bld ) out.push( c.bld );

		}

		return out;

	}

	raycast( origin, dir, far ) {

		const ray = new THREE.Raycaster( origin, dir, 0, far );
		ray.firstHitOnly = true;
		let best = null;
		for ( const m of this.nearMeshes( origin.x, origin.z ) ) {

			const h = ray.intersectObject( m, false );
			if ( h.length && ( ! best || h[ 0 ].distance < best.distance ) ) best = h[ 0 ];

		}

		return best;

	}

	closest( p, maxD, target ) {

		let best = null;
		for ( const m of this.nearMeshes( p.x, p.z ) ) {

			const r = m.geometry.boundsTree.closestPointToPoint( p, {}, 0, best ? best.distance : maxD );
			if ( r && r.distance < maxD && ( ! best || r.distance < best.distance ) ) best = { point: r.point.clone(), distance: r.distance };

		}

		if ( best && target ) target.copy( best.point );
		return best;

	}

}

const DOWN = new THREE.Vector3( 0, - 1, 0 );
