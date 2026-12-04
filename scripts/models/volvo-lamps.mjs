// Third pass over public/models/touring.glb (after build-cars.mjs and fix-cars.mjs): the Volvo 850 estate's tail lamps.
// The export lost its textures, so the lamps were pale colour blocks under one whitish cover glass that also covers the
// headlamps: the rear looked washed out, white and pink. The real lamp is coloured plastic: amber indicator on top of the
// pillar, then brake and tail lamp in red, the clear reversing lamp, and the red tail / fog lamp at the bottom.
//   - the cover glass behind z = -2 becomes its own material 'tail_glass', almost clear, so the colours under it show
//   - the indicator segment at the back becomes 'tail_amber' (deep amber); the front indicators keep their colour
//   - the red segments ('Volvo850R_chmsl', which is also the high brake lamp) get a deep lamp red
// Usage: node scripts/models/volvo-lamps.mjs [file]   (needs @gltf-transform/*, meshoptimizer)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder } );
const FILE = process.argv[ 2 ] || 'public/models/touring.glb';
const doc = await io.read( FILE ), root = doc.getRoot();
const body = root.listNodes().find( n => n.getName() === 'body' ), M = body.getWorldMatrix();
const mat = name => root.listMaterials().find( m => m.getName() === name );
if ( mat( 'tail_glass' ) ) { console.log( 'already done' ); process.exit( 0 ); }

// triangles of a primitive whose centre lies behind z = -2 (body frame) move to a copy with another material
function splitRear( name, to ) {

	for ( const p of body.getMesh().listPrimitives() ) {

		if ( p.getMaterial().getName() !== name ) continue;
		const pos = p.getAttribute( 'POSITION' ), idx = p.getIndices().getArray(), front = [], rear = [], v = [];
		for ( let t = 0; t < idx.length; t += 3 ) {

			let z = 0;
			for ( let k = 0; k < 3; k ++ ) { pos.getElement( idx[ t + k ], v ); z += ( M[ 2 ] * v[ 0 ] + M[ 6 ] * v[ 1 ] + M[ 10 ] * v[ 2 ] + M[ 14 ] ) / 3; }
			( z < - 2 ? rear : front ).push( idx[ t ], idx[ t + 1 ], idx[ t + 2 ] );

		}

		if ( ! rear.length ) continue;
		const q = p.clone().setMaterial( to );
		q.setIndices( doc.createAccessor().setType( 'SCALAR' ).setArray( new Uint32Array( rear ) ) );
		p.setIndices( doc.createAccessor().setType( 'SCALAR' ).setArray( new Uint32Array( front ) ) );
		body.getMesh().addPrimitive( q );
		console.log( name, '->', to.getName(), rear.length / 3, 'triangles' );

	}

}

const glass = mat( 'Volvo850R_lights_glass' ).clone().setName( 'tail_glass' ).setBaseColorFactor( [ 0.35, 0.05, 0.05, 0.1 ] ).setRoughnessFactor( 0.04 ).setMetallicFactor( 0.1 );
splitRear( 'Volvo850R_lights_glass', glass );
const amber = mat( 'Volvo850R_signal_R' ).clone().setName( 'tail_amber' ).setBaseColorFactor( [ 0.82, 0.24, 0.006, 1 ] ).setRoughnessFactor( 0.18 ).setEmissiveFactor( [ 0.1, 0.025, 0 ] );
splitRear( 'Volvo850R_signal_R', amber );
mat( 'Volvo850R_chmsl' ).setBaseColorFactor( [ 0.4, 0.006, 0.01, 1 ] ).setRoughnessFactor( 0.18 ).setEmissiveFactor( [ 0.1, 0, 0 ] );
await doc.transform( prune() );
await io.write( FILE, doc );
