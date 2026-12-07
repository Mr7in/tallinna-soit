// Paint only the bodywork (Martin, 7 Dec 2026: "when the colour changes, only the body colour changes: accessories,
// tailpipes, tyres and the plastic parts keep their own colour"). Many exports use the body paint material on the
// tailpipes, the cabin, the roll cage and the engine bay as well, so the garage colour went onto all of them (the
// Fiesta came out white inside and out). This splits every car's `paint` (or `paint_tint`) primitive in three:
//   paint        the outer skin: triangles that see out of the car along their normal (a ray one way or the other
//                leaves the model within 4 m) - the only part the game repaints
//   paint_inner  the inside: cabin, door shuts, engine bay, cage (rays both ways hit the car): keeps the model's own
//                colour, or `inner` below
//   exhaust      the tailpipes: walls within 8 cm of a pipe axis at the car's exhaust points (src/car.js DEFS exhaust),
//                brushed steel
// Run on the published models (public/models/<id>.glb, in place) and then `npm run cars:lod` for the light copies:
//   node scripts/models/split-paint.mjs [id ...]
// Needs: npm i --no-save @gltf-transform/core @gltf-transform/extensions meshoptimizer
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const SRC = readFileSync( new URL( '../../src/car.js', import.meta.url ), 'utf8' );
// the exhaust points and the rear end of every car, read from car.js (DEFS)
function defOf( id ) {

	const re = new RegExp( `^\\t${id}: (?:stand\\(|\\{)`, 'm' ), m = re.exec( SRC );
	if ( ! m ) return null;
	const rest = SRC.slice( m.index, m.index + 3000 ), end = rest.search( /\n\t\w+: (?:stand\(|\{)/ );
	const txt = end > 0 ? rest.slice( 0, end + 1 ) : rest;
	const ex = /exhaust: (\[ *\[.*?\] *\])/.exec( txt ), zR = /zR: (-? ?[\d.]+)/.exec( txt );
	return { exhaust: ex ? JSON.parse( ex[ 1 ].replace( /- /g, '-' ) ) : [], zR: zR ? + zR[ 1 ].replace( ' ', '' ) : null, fixed: /fixed: true/.test( txt ) };

}

// cars whose inside should not be the body colour (the model's paint is white: a white cabin looks unfinished)
const INNER = { fiesta: [ 0.13, 0.135, 0.145 ], touring: null };
const ALL = [ 'rally', 'touring', 'coupe', 'sierra', 'porsche', 'evo', 'zx', 'golf2', 'm3e36', 'rs2', 'm5e39', 'supra', 'fiesta', 'crosskart' ];
const ids = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : ALL;

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder } );

for ( const id of ids ) {

	const file = `public/models/${id}.glb`, D = defOf( id );
	const doc = await io.read( file ), root = doc.getRoot();
	const paintMat = root.listMaterials().find( m => m.getName() === 'paint' || m.getName() === 'paint_tint' );
	if ( ! paintMat ) { console.log( id, 'no paint material' ); continue; }
	if ( root.listMaterials().some( m => m.getName() === 'paint_inner' ) ) { console.log( id, 'already split' ); continue; }
	const bodyNode = root.listNodes().find( n => n.getName() === 'body' );
	const M = new THREE.Matrix4().fromArray( bodyNode.getWorldMatrix() );

	// every triangle of the body (all materials: glass and trim block rays too), in the body frame
	const all = [], paintTris = [];
	for ( const prim of bodyNode.getMesh().listPrimitives() ) {

		const pos = prim.getAttribute( 'POSITION' ), idx = prim.getIndices();
		if ( ! pos || ! idx ) continue;
		const v = [], e = [ 0, 0, 0 ], P = new THREE.Vector3();
		for ( let i = 0; i < pos.getCount(); i ++ ) { pos.getElement( i, e ); P.fromArray( e ).applyMatrix4( M ); v.push( P.x, P.y, P.z ); }
		const I = idx.getArray(), isPaint = prim.getMaterial() === paintMat;
		for ( let t = 0; t < I.length; t += 3 ) {

			const a = I[ t ] * 3, b = I[ t + 1 ] * 3, c = I[ t + 2 ] * 3;
			all.push( v[ a ], v[ a + 1 ], v[ a + 2 ], v[ b ], v[ b + 1 ], v[ b + 2 ], v[ c ], v[ c + 1 ], v[ c + 2 ] );
			if ( isPaint ) paintTris.push( { prim, t, at: all.length / 9 - 1 } );

		}

	}

	const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( all, 3 ) );
	const bvh = new MeshBVH( g ), ray = new THREE.Ray(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), O = new THREE.Vector3();
	let zMin = Infinity; for ( let i = 2; i < all.length; i += 3 ) zMin = Math.min( zMin, all[ i ] );
	const zR = D && D.zR !== null ? D.zR : zMin, pipes = ( D && D.exhaust ) || [];
	const blocked = ( o, d ) => { ray.origin.copy( o ); ray.direction.copy( d ); const h = bvh.raycastFirst( ray, THREE.DoubleSide ); return !! h && h.distance < 4; };
	const kind = new Map(); // prim -> per triangle 0 skin, 1 inner, 2 exhaust
	let nIn = 0, nEx = 0;
	// 26 directions (cube corners, edges and faces): a panel that can be seen from outside from any of them is skin
	const DIRS = [];
	for ( let x = - 1; x <= 1; x ++ ) for ( let y = - 1; y <= 1; y ++ ) for ( let z = - 1; z <= 1; z ++ ) if ( x || y || z ) DIRS.push( new THREE.Vector3( x, y, z ).normalize() );
	for ( const q of paintTris ) {

		const o = q.at * 9;
		A.fromArray( all, o ); B.fromArray( all, o + 3 ); C.fromArray( all, o + 6 );
		O.copy( A ).add( B ).add( C ).multiplyScalar( 1 / 3 );
		N.subVectors( B, A ).cross( C.clone().sub( A ) );
		if ( N.lengthSq() < 1e-14 ) continue;
		N.normalize();
		let k = 0;
		// a tailpipe: near a pipe axis (x, y) towards the back, its wall facing sideways
		for ( const [ x, y ] of pipes ) if ( Math.hypot( O.x - x, O.y - y ) < 0.08 && O.z < zR + 1.2 && Math.abs( N.z ) < 0.6 ) k = 2;
		if ( ! k ) {

			const up = O.clone().addScaledVector( N, 0.012 ), dn = O.clone().addScaledVector( N, - 0.012 );
			if ( blocked( up, N ) && blocked( dn, N.clone().negate() ) ) {

				// still: a panel seen through a gap (door shut, grille) escapes along some axis
				let out = false;
				for ( const d of DIRS ) if ( d.dot( N ) > 0.05 && ! blocked( up, d ) ) { out = true; break; } else if ( d.dot( N ) < - 0.05 && ! blocked( dn, d ) ) { out = true; break; }
				if ( ! out ) k = 1;

			}

		}

		if ( ! kind.has( q.prim ) ) kind.set( q.prim, [] );
		kind.get( q.prim )[ q.t / 3 ] = k;
		if ( k === 1 ) nIn ++; else if ( k === 2 ) nEx ++;

	}

	// the two new materials
	const inner = paintMat.clone().setName( 'paint_inner' );
	if ( INNER[ id ] ) { inner.setBaseColorFactor( [ ...INNER[ id ], 1 ] ); inner.setBaseColorTexture( null ); inner.setRoughnessFactor( 0.6 ); inner.setMetallicFactor( 0.1 ); }
	const steel = doc.createMaterial( 'exhaust' ).setBaseColorFactor( [ 0.5, 0.49, 0.47, 1 ] ).setMetallicFactor( 0.9 ).setRoughnessFactor( 0.35 );
	for ( const [ prim, ks ] of kind ) {

		const I = prim.getIndices().getArray(), parts = [ [], [], [] ];
		for ( let t = 0; t < I.length; t += 3 ) parts[ ks[ t / 3 ] || 0 ].push( I[ t ], I[ t + 1 ], I[ t + 2 ] );
		const Arr = I.constructor, mesh = bodyNode.getMesh();
		prim.getIndices().setArray( new Arr( parts[ 0 ] ) );
		[ [ 1, inner ], [ 2, steel ] ].forEach( ( [ k, mat ] ) => {

			if ( ! parts[ k ].length ) return;
			const p2 = prim.clone(); p2.setMaterial( mat );
			p2.setIndices( doc.createAccessor().setType( 'SCALAR' ).setArray( new Arr( parts[ k ] ) ).setBuffer( prim.getIndices().getBuffer() ) );
			mesh.addPrimitive( p2 );

		} );

	}

	await io.write( file, doc );
	console.log( id, 'paint tris', paintTris.length, 'inner', nIn, 'exhaust', nEx, '(' + ( D ? D.exhaust.length : 0 ) + ' pipes)' );

}
