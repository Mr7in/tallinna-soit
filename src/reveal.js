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

export function tickReveal( budget ) {

	let spent = 0;
	// meshes whose programs have finished compiling go back to the front of the queue
	for ( let i = held.length - 1; i >= 0; i -- ) if ( known.has( held[ i ].k ) ) { queue.unshift( held[ i ].o ); held.splice( i, 1 ); }
	while ( queue.length && spent < budget ) {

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

	}

}

export const revealPending = () => queue.length + held.length;

const M = new THREE.Matrix4(), I = new THREE.Matrix4();

export function bake( grp ) {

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
		if ( mt.map || mt.alphaMap || mt.emissiveMap || mt.normalMap || mt.roughnessMap || mt.metalnessMap || mt.isShaderMaterial ) want.push( 'uv' );
		if ( mt.vertexColors || mt.isShaderMaterial ) want.push( 'color' );
		if ( mt.isShaderMaterial ) for ( const k in g.attributes ) if ( ! want.includes( k ) ) want.push( k );
		let sig = '';
		for ( const k of want.sort() ) {

			const a = g.attributes[ k ];
			if ( ! a && k !== 'normal' ) return;
			sig += k + ( a ? a.itemSize : 3 ) + ',';

		}

		o.userData.bk = want;
		let p = o.parent; while ( p && p !== grp ) { if ( ! p.visible ) return; p = p.parent; }
		const key = o.material.uuid + '|' + sig + '|' + o.renderOrder + '|' + ( o.castShadow ? 1 : 0 ) + ( o.receiveShadow ? 1 : 0 ) + ( o.frustumCulled ? 1 : 0 ) + '|' + ( o.userData.sh || 0 ) + '|' + o.layers.mask;
		let b = buckets.get( key ); if ( ! b ) buckets.set( key, b = [] );
		b.push( o );

	} );
	for ( const list of buckets.values() ) {

		if ( list.length < 2 ) continue;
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
		const f = list[ 0 ], m = new THREE.Mesh( merged, f.material );
		m.renderOrder = f.renderOrder; m.castShadow = f.castShadow; m.receiveShadow = f.receiveShadow; m.frustumCulled = f.frustumCulled;
		m.layers.mask = f.layers.mask;
		if ( f.userData.sh ) m.userData.sh = f.userData.sh;
		for ( const o of list ) o.parent.remove( o );
		grp.add( m );

	}

	return grp;

}
