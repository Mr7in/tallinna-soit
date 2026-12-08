// Two helpers for weak graphics chips (Dec 2026, measured on an Intel UHD 630):
//
// stagger( obj ): a freshly built chunk used to enter the scene whole, and three.js uploads every buffer and texture of a
// mesh on the frame it is first drawn: 43 geometries and 5 textures in one frame was a 36 ms stall on that chip (and 5 on a
// real graphics card, which is why nobody saw it before). Staggered meshes are kept out of every camera (layer mask 0) and let
// in a few a frame, by the bytes they will upload. tickReveal( bytes ) runs once a frame; a huge budget (loading screen, menu)
// lets everything in at once.
//
// bake( group ): merges the static meshes of a group that share a material into one mesh. A hand-built fuel station is
// about 60 meshes (columns, pumps, bins, trays, lamps); around the start at Kristiine four stations were 172 draw calls of
// the frame's 505, and on that laptop the frame was bound by the CPU side of the draw calls, not by triangles any more.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const queue = [], seen = new WeakSet();

// Shaders are compiled before a mesh is let in (Dec 2026): a material the renderer has not drawn yet would compile its
// program on the frame it first shows, tens to hundreds of ms on Windows. A mesh whose material is new is held back while
// `warm( mesh )` (renderer.compileAsync, set by main.js) compiles it in the background; meshes with known materials go on.
let warm = null;
const known = new Set(), compiling = new Map(), held = [];
export function setWarm( fn ) { warm = fn; }
const keyOf = o => { let k = ''; for ( const m of Array.isArray( o.material ) ? o.material : [ o.material ] ) k += ( m && m.uuid ) + ( m && m.version ) + ','; return k + ( o.isInstancedMesh ? 'i' : '' ) + ( o.castShadow ? 's' : '' ) + ( o.receiveShadow ? 'r' : '' ); };

function bytesOf( o ) {

	let n = 0;
	const g = o.geometry;
	if ( g && ! seen.has( g ) ) {

		seen.add( g );
		for ( const k in g.attributes ) { const a = g.attributes[ k ], arr = a.array || ( a.data && a.data.array ); if ( arr ) n += arr.byteLength; }
		if ( g.index ) n += g.index.array.byteLength;

	}

	if ( o.isInstancedMesh ) n += o.count * 64;
	for ( const m of Array.isArray( o.material ) ? o.material : [ o.material ] ) {

		const t = m && m.map;
		if ( t && ! seen.has( t ) && t.image ) { seen.add( t ); n += ( t.image.width || 256 ) * ( t.image.height || 256 ) * 4; }

	}

	return n;

}

export function stagger( obj ) {

	obj.traverse( o => {

		if ( ! ( o.isMesh || o.isLine || o.isPoints ) || o.userData.rv !== undefined ) return;
		o.userData.rv = o.layers.mask;
		o.layers.mask = 0;
		queue.push( o );

	} );

}

// returns how many meshes came in (main.js draws the kept shadow map again when any did)
// `test( mesh )`, when given, picks which of the meshes let in count (main.js: shadow casters inside the shadow box);
// returns that count, else how many came in
export function tickReveal( budget, most = Infinity, test = null ) {

	let spent = 0, n = 0, hit = 0;
	// meshes whose programs have finished compiling go back to the front of the queue
	for ( let i = held.length - 1; i >= 0; i -- ) if ( known.has( held[ i ].k ) ) { queue.unshift( held[ i ].o ); held.splice( i, 1 ); }
	if ( budget === Infinity ) most = Infinity;
	while ( queue.length && spent < budget && n < most ) {

		const o = queue.shift();
		if ( o.userData.rv === undefined ) continue;
		if ( warm && budget !== Infinity && o.parent ) {

			const k = keyOf( o );
			if ( ! known.has( k ) ) {

				if ( ! compiling.has( k ) ) {

					let p; try { p = Promise.resolve( warm( o ) ); } catch { p = Promise.resolve(); }
					compiling.set( k, p.catch( () => {} ).then( () => { known.add( k ); compiling.delete( k ); } ) );

				}

				held.push( { o, k } );
				continue;

			}

		} else if ( budget === Infinity ) known.add( keyOf( o ) );
		o.layers.mask = o.userData.rv;
		o.userData.rv = undefined;
		if ( ! o.parent ) continue; // unloaded before its turn
		let p = o, on = true; while ( p ) { if ( ! p.visible ) { on = false; break; } p = p.parent; }
		if ( on ) spent += bytesOf( o ) + 4096; // + a little per draw call that is new to the driver
		n ++;
		if ( test && on && test( o ) ) hit ++;

	}

	return test ? hit : n;

}

export const revealPending = () => queue.length + held.length;

const M = new THREE.Matrix4(), I = new THREE.Matrix4();

// Colour-blind baking (8 Dec 2026): `bake( grp, { colors: true } )` also merges parts whose materials differ only in
// colour. The colour goes into the vertices and the parts share one material per kind (MAT_SHARED, across every group
// baked this way): a fuel station's pump model alone brought eleven materials that were the same but for the colour, so
// four stations round Kristiine were still 73 draw calls after the plain bake. Materials with their own shader code,
// vertex colours of their own or physical extras are left to the plain bake.
const MAT_SHARED = new Map();
const MAPS = [ 'map', 'alphaMap', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'bumpMap', 'envMap', 'specularMap' ];
const NUMS = [ 'side', 'transparent', 'opacity', 'alphaTest', 'depthWrite', 'depthTest', 'blending', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'fog', 'toneMapped', 'flatShading', 'wireframe', 'colorWrite', 'roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity', 'reflectivity', 'shininess', 'aoMapIntensity', 'lightMapIntensity', 'bumpScale', 'alphaToCoverage', 'premultipliedAlpha', 'dithering' ];
function colorSig( m ) {

	if ( ! m || m.isShaderMaterial || m.isMeshPhysicalMaterial || m.vertexColors || ! m.color ) return null;
	if ( ! ( m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial ) ) return null;
	if ( Object.prototype.hasOwnProperty.call( m, 'onBeforeCompile' ) || Object.prototype.hasOwnProperty.call( m, 'customProgramCacheKey' ) ) return null;
	if ( m.defines && Object.keys( m.defines ).length ) return null;
	let k = m.type;
	for ( const n of NUMS ) if ( m[ n ] !== undefined ) k += '|' + m[ n ];
	for ( const n of MAPS ) k += '|' + ( m[ n ] ? m[ n ].uuid : '' );
	if ( m.emissive ) k += '|e' + m.emissive.getHexString();
	if ( m.specular ) k += '|s' + m.specular.getHexString();
	if ( m.normalScale ) k += '|n' + m.normalScale.x + ',' + m.normalScale.y;
	return k;

}

function sharedMat( sig, m ) {

	let s = MAT_SHARED.get( sig );
	if ( ! s ) {

		s = m.clone();
		s.color.setRGB( 1, 1, 1 );
		s.vertexColors = true;
		s.name = 'baked';
		MAT_SHARED.set( sig, s );

	}

	return s;

}

export function bake( grp, opt = {} ) {

	grp.updateMatrixWorld( true );
	I.copy( grp.matrixWorld ).invert();
	const buckets = new Map();
	grp.traverse( o => {

		if ( ! o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray( o.material ) || o.userData.live || ! o.visible ) return;
		const g = o.geometry;
		if ( ! g || ! g.attributes.position || Object.keys( g.morphAttributes ).length ) return;
		// only what the material reads decides whether two parts can share a mesh: a box brings texture coordinates the
		// plain paint never looks at, a hand-built panel does not
		const mt = o.material, want = [ 'position', 'normal' ];
		const csig = opt.colors ? colorSig( mt ) : null;
		if ( mt.map || mt.alphaMap || mt.emissiveMap || mt.normalMap || mt.roughnessMap || mt.metalnessMap || mt.isShaderMaterial ) want.push( 'uv' );
		if ( mt.vertexColors || mt.isShaderMaterial ) want.push( 'color' );
		o.userData.bc = csig ? mt.color : null; // the colour this part brings into the shared material's vertices
		if ( mt.isShaderMaterial ) for ( const k in g.attributes ) if ( ! want.includes( k ) ) want.push( k );
		let sig = '';
		for ( const k of want.sort() ) {

			const a = g.attributes[ k ];
			if ( ! a && k !== 'normal' ) return;
			sig += k + ( a ? a.itemSize : 3 ) + ',';

		}

		if ( csig && g.attributes.color ) { o.userData.bc = null; return; } // its own vertex colours: leave it be

		o.userData.bk = want;
		let p = o.parent; while ( p && p !== grp ) { if ( ! p.visible ) return; p = p.parent; }
		// `detail` (m): parts smaller than this (bounding sphere radius) are baked apart and marked userData.detail, so the
		// owner can leave them out when the whole thing is far away (fuel.js: pumps, bins, terminals, lamps beyond 130 m)
		let small = 0;
		if ( opt.detail ) {

			if ( ! g.boundingSphere ) g.computeBoundingSphere();
			const e = o.matrixWorld.elements, sc = Math.sqrt( Math.max( e[ 0 ] ** 2 + e[ 1 ] ** 2 + e[ 2 ] ** 2, e[ 4 ] ** 2 + e[ 5 ] ** 2 + e[ 6 ] ** 2, e[ 8 ] ** 2 + e[ 9 ] ** 2 + e[ 10 ] ** 2 ) );
			small = g.boundingSphere.radius * sc < opt.detail ? 1 : 0;

		}

		o.userData.dt = small;
		const key = ( csig ? 'C' + csig : o.material.uuid ) + '|' + small + '|' + sig + '|' + o.renderOrder + '|' + ( o.castShadow ? 1 : 0 ) + ( o.receiveShadow ? 1 : 0 ) + ( o.frustumCulled ? 1 : 0 ) + '|' + ( o.userData.sh || 0 ) + '|' + o.layers.mask;
		let b = buckets.get( key ); if ( ! b ) buckets.set( key, b = [] );
		b.push( o );

	} );
	for ( const list of buckets.values() ) {

		const colored = !! list[ 0 ].userData.bc;
		// one part alone keeps its own material, unless it can join a shared one (fewer materials, fewer state changes)
		if ( list.length < 2 && ! colored ) { if ( list[ 0 ].userData.dt ) list[ 0 ].userData.detail = true; continue; }
		const geos = [];
		for ( const o of list ) {

			// plain float copies of the attributes the material reads (models from gltfpack come interleaved and quantised:
			// a matrix cannot be applied to 16-bit positions)
			const src = o.geometry, q = new THREE.BufferGeometry(), ix = src.index, nv = ix ? ix.count : src.attributes.position.count;
			for ( const k of o.userData.bk ) {

				const a = src.attributes[ k ]; if ( ! a ) continue;
				const sz = a.itemSize, out = new Float32Array( nv * sz );
				for ( let i = 0; i < nv; i ++ ) { const v = ix ? ix.getX( i ) : i; for ( let j = 0; j < sz; j ++ ) out[ i * sz + j ] = a.getComponent( v, j ); }
				q.setAttribute( k, new THREE.BufferAttribute( out, sz ) );

			}

			if ( ! q.attributes.normal ) q.computeVertexNormals();
			if ( colored ) {

				const c = o.userData.bc, col = new Float32Array( nv * 3 );
				for ( let i = 0; i < nv; i ++ ) { col[ i * 3 ] = c.r; col[ i * 3 + 1 ] = c.g; col[ i * 3 + 2 ] = c.b; }
				q.setAttribute( 'color', new THREE.BufferAttribute( col, 3 ) );

			}

			M.multiplyMatrices( I, o.matrixWorld );
			q.applyMatrix4( M );
			if ( M.determinant() < 0 ) {

				// a mirrored part: turn its triangles round, or its outside is culled
				for ( const k in q.attributes ) { const a = q.attributes[ k ], s = a.itemSize, arr = a.array; for ( let i = 0; i + 3 * s <= arr.length; i += 3 * s ) for ( let j = 0; j < s; j ++ ) { const t = arr[ i + s + j ]; arr[ i + s + j ] = arr[ i + 2 * s + j ]; arr[ i + 2 * s + j ] = t; } }

			}

			q.clearGroups();
			geos.push( q );

		}

		const merged = mergeGeometries( geos, false );
		for ( const q of geos ) q.dispose();
		if ( ! merged ) continue;
		const f = list[ 0 ], m = new THREE.Mesh( merged, colored ? sharedMat( colorSig( f.material ), f.material ) : f.material );
		m.renderOrder = f.renderOrder; m.castShadow = f.castShadow; m.receiveShadow = f.receiveShadow; m.frustumCulled = f.frustumCulled;
		m.layers.mask = f.layers.mask;
		if ( f.userData.sh ) m.userData.sh = f.userData.sh;
		if ( f.userData.dt ) m.userData.detail = true;
		for ( const o of list ) o.parent.remove( o );
		grp.add( m );

	}

	return grp;

}
