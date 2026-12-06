// The harbour's big models (src/vanasadam.js) -> public/models/ship_<id>.glb, bus_touring.glb
// Raw files are Martin's Downloads (Sketchfab, 6 Dec 2026): tr-silja_europa.glb (Karumaki, Cities: Skylines, Tallink livery),
// tr-isabella.glb (FHA_ships, Viking Line 1992), tr-scania_touring.glb (geyges). Copy them to scripts/models/raw.
// Each one is turned so the bow (the bus' front) points to +x, scaled to its real length, centred, set on its waterline
// (a ship's keel at -draft, the bus' wheels on y = 0), thinned, its textures cut to webp, and meshopt-compressed.
//   node scripts/models/build-harbour.mjs [id ...]   (needs @gltf-transform/core extensions functions, meshoptimizer, sharp)
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, flatten, join, weld, simplify, textureCompress, meshopt, metalRough, getBounds, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready; await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder } );

const MODELS = {
	silja: { src: 'tr-silja_europa.glb', out: 'ship_silja.glb', bow: '+z', len: 201.8, draft: 6.8, ratio: 1, tex: 1024 },
	isabella: { src: 'tr-isabella.glb', out: 'ship_isabella.glb', bow: '+x', len: 171.2, draft: 6.4, ratio: 0.5, tex: 1024 },
	touring: { src: 'tr-scania_touring.glb', out: 'bus_touring.glb', bow: process.env.BUS_BOW || '+z', len: 13.7, draft: 0, ratio: 0.25, error: 0.01, tex: 512, strip: true,
		drop: /seat|curtain|guide|driver|passenger|cab_gloss|dash|steer|tv_|carpet|floor|interior|handle|belt/i },
};

// quaternion (about y) that turns the given axis onto +x
const TURN = { '+x': 0, '-x': Math.PI, '+z': Math.PI / 2, '-z': - Math.PI / 2 };

for ( const id of process.argv.length > 2 ? process.argv.slice( 2 ) : Object.keys( MODELS ) ) {

	const M = MODELS[ id ];
	const doc = await io.read( `scripts/models/raw/${M.src}` );
	const root = doc.getRoot();
	// three.js has no specular-glossiness any more: the Silja model would draw untextured
	await doc.transform( metalRough() );
	// lines and points are not for the game, nor the inside of the bus (seats, curtains, the cab)
	for ( const mesh of root.listMeshes() ) for ( const prim of mesh.listPrimitives() ) if ( prim.getMode() !== 4 || ( M.drop && M.drop.test( prim.getMaterial()?.getName() || '' ) ) ) { mesh.removePrimitive( prim ); prim.dispose(); }
	// untextured parts lose their texture coordinates so their seams weld and the simplifier can thin them
	// (the bus came in at 460 000 triangles)
	if ( M.strip ) for ( const mesh of root.listMeshes() ) for ( const prim of mesh.listPrimitives() ) {

		const m = prim.getMaterial();
		if ( m && m.getBaseColorTexture() ) continue;
		for ( const k of [ 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1', 'TEXCOORD_2' ] ) if ( prim.getAttribute( k ) ) prim.setAttribute( k, null );

	}

	await doc.transform( dedup(), flatten(), join(), weld(), simplify( { simplifier: MeshoptSimplifier, ratio: M.ratio, error: M.error || 0.002 } ),
		textureCompress( { encoder: sharp, targetFormat: 'webp', resize: [ M.tex, M.tex ] } ), prune(), unpartition() );
	// one root node: turn, scale, move
	const scene = root.listScenes()[ 0 ];
	const b0 = getBounds( scene );
	const along = M.bow.endsWith( 'x' ) ? 0 : 2;
	const L = b0.max[ along ] - b0.min[ along ], s = M.len / L;
	const a = TURN[ M.bow ], q = [ 0, Math.sin( a / 2 ), 0, Math.cos( a / 2 ) ];
	const top = doc.createNode( id ).setRotation( q ).setScale( [ s, s, s ] );
	for ( const n of scene.listChildren() ) { scene.removeChild( n ); top.addChild( n ); }
	scene.addChild( top );
	const b1 = getBounds( scene );
	top.setTranslation( [ - ( b1.min[ 0 ] + b1.max[ 0 ] ) / 2, - b1.min[ 1 ] - M.draft, - ( b1.min[ 2 ] + b1.max[ 2 ] ) / 2 ] );
	await doc.transform( meshopt( { encoder: MeshoptEncoder, level: 'medium' } ) );
	await io.write( `public/models/${M.out}`, doc );
	let tris = 0; for ( const m of root.listMeshes() ) for ( const p of m.listPrimitives() ) tris += ( p.getIndices() ? p.getIndices().getCount() : p.getAttribute( 'POSITION' ).getCount() ) / 3;
	const b2 = getBounds( scene );
	console.log( id, Math.round( tris ), 'tris', ( fs.statSync( `public/models/${M.out}` ).size / 1e6 ).toFixed( 2 ), 'MB', 'bounds', b2.min.map( v => v.toFixed( 1 ) ), b2.max.map( v => v.toFixed( 1 ) ) );

}
