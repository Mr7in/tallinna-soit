// Lancia Delta (published model, sponsor words already off the livery): the cabin and the steel parts in place.
// The cabin (seats, dash, door cards, cage: 'interior') came 40 % grey and read white in the noon sun; the tailpipe and wheel
// nuts ('chrome') were plain light grey (Martin, 10 Dec 2026). A fresh build-cars run gets the same from its matFix, then needs
// the livery steps (livery/README.md) again. node scripts/models/delta-cabin.mjs [public/models/delta.glb]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder } );
const file = process.argv[ 2 ] || 'public/models/delta.glb';
const doc = await io.read( file );
for ( const m of doc.getRoot().listMaterials() ) {

	if ( m.getName() === 'interior' ) m.setBaseColorFactor( [ 0.03, 0.03, 0.033, 1 ] ).setRoughnessFactor( 0.85 ).setMetallicFactor( 0 );
	if ( m.getName() === 'chrome' ) m.setBaseColorFactor( [ 0.24, 0.24, 0.25, 1 ] ).setRoughnessFactor( 0.45 ).setMetallicFactor( 1 );

}
await io.write( file, doc );
console.log( 'ok', file );
