// The fuel pump of the stations -> public/models/pump.glb. Source: Sketchfab "Gas Station / PETROL PUMP" by NEYCER (CC BY),
// one dispenser cut out of the scene (raw file in Martin's Downloads/tallinna-soit-props: tr-fuel-station.glb).
// 2.3 m tall, standing on y = 0, centred, its long side along X; textures 256 px webp; about 1 500 triangles.
//   node scripts/models/build-pump.mjs <tr-fuel-station.glb> (needs @gltf-transform/*, meshoptimizer, sharp)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, flatten, joinPrimitives, join, textureCompress, simplify, weld, meshopt, getBounds, transformMesh } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder } );
const doc = await io.read( process.argv[ 2 ] );
const KEEP = /^(Cube_37|Circle\.?004_35|Circle\.?006_36)$/;
const scene = doc.getRoot().listScenes()[ 0 ];
const under = n => { for ( let p = n; p; p = p.getParentNode ? p.getParentNode() : null ) if ( KEEP.test( p.getName() ) ) return true; return false; };
for ( const n of doc.getRoot().listNodes() ) if ( n.getMesh() && ! under( n ) ) n.setMesh( null );
await doc.transform( prune(), flatten(), dedup() );
// size and place: bounds of what is left
const b = getBounds( scene ), h = b.max[ 1 ] - b.min[ 1 ], k = 2.3 / h;
const cx = ( b.min[ 0 ] + b.max[ 0 ] ) / 2, cz = ( b.min[ 2 ] + b.max[ 2 ] ) / 2;
const root = doc.createNode( 'pump' ).setScale( [ k, k, k ] ).setTranslation( [ - cx * k, - b.min[ 1 ] * k, - cz * k ] );
for ( const n of scene.listChildren() ) root.addChild( n );
scene.addChild( root );
await doc.transform( flatten(), join(), weld(), simplify( { simplifier: MeshoptSimplifier, ratio: 0.6, error: 0.002 } ), textureCompress( { encoder: sharp, targetFormat: 'webp', resize: [ 256, 256 ], quality: 80 } ), prune(), meshopt( { encoder: MeshoptEncoder, level: 'medium' } ) );
const b2 = getBounds( scene ); let tris = 0;
for ( const m of doc.getRoot().listMeshes() ) for ( const p of m.listPrimitives() ) tris += ( p.getIndices() ? p.getIndices().getCount() : p.getAttribute( 'POSITION' ).getCount() ) / 3;
console.log( 'bounds', b2.min.map( v => + v.toFixed( 2 ) ), b2.max.map( v => + v.toFixed( 2 ) ), 'tris', tris, 'materials', doc.getRoot().listMaterials().map( m => m.getName() ) );
await io.write( 'public/models/pump.glb', doc );
