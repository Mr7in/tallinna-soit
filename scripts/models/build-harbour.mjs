// The harbour's big models (src/vanasadam.js) -> public/models/ship_<id>.glb, bus_touring.glb
// Raw files are Martin's Downloads (Sketchfab, 6 Dec 2026): tr-silja_europa.glb (Karumaki, Cities: Skylines, Tallink livery),
// tr-isabella.glb (FHA_ships, Viking Line 1992), tr-scania_touring.glb (geyges). Copy them to scripts/models/raw.
// Each one is turned so the bow (the bus' front) points to +x, scaled to its real length, centred, set on its waterline
// (a ship's keel at -draft, the bus' wheels on y = 0), thinned, its textures cut to webp, and meshopt-compressed.
//   node scripts/models/build-harbour.mjs [id ...]   (needs @gltf-transform/core extensions functions, meshoptimizer, sharp)
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Document } from '@gltf-transform/core';
import { prune, dedup, flatten, join, weld, simplify, textureCompress, meshopt, metalRough, getBounds, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready; await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder } );

const MODELS = {
	silja: { src: 'tr-silja_europa.glb', out: 'ship_silja.glb', bow: '+z', len: 201.8, draft: 6.8, ratio: 1, tex: 1024 },
	isabella: { src: 'tr-isabella.glb', out: 'ship_isabella.glb', bow: '+x', len: 171.2, draft: 6.4, ratio: 0.5, tex: 1024 },
	// a stand-in coach (Martin, 6 Dec 2026: "they are placeholders, make them light"): one mesh of ~9 000 triangles with
	// the colours in the vertices, no textures (bake)
	touring: { src: 'tr-scania_touring.glb', out: 'bus_touring.glb', bow: process.env.BUS_BOW || '+z', len: 13.7, draft: 0, bake: 9000,
		drop: /seat|curtain|guide|driver|passenger|cab_gloss|dash|steer|tv_|carpet|floor|interior|handle|belt/i },
};

// every triangle of the file into ONE mesh: world positions, the material's colour (its base colour times the mean of its
// texture) in the vertices, welded by position and colour, then thinned with the sloppy simplifier (it does not care about
// seams or open shells, which the normal one refused to touch on this coach). No normals: three.js shades it flat.
async function bake( doc, target ) {

	const root = doc.getRoot(), col = new Map();
	const lin = c => c <= 0.04045 ? c / 12.92 : ( ( c + 0.055 ) / 1.055 ) ** 2.4;
	for ( const m of root.listMaterials() ) {

		const f = m.getBaseColorFactor(), t = m.getBaseColorTexture();
		let k = [ 1, 1, 1 ];
		if ( t && t.getImage() ) { try { const st = await sharp( Buffer.from( t.getImage() ) ).stats(); k = st.channels.slice( 0, 3 ).map( c => lin( c.mean / 255 ) ); } catch ( e ) {} }
		col.set( m, [ f[ 0 ] * k[ 0 ], f[ 1 ] * k[ 1 ], f[ 2 ] * k[ 2 ] ] );

	}

	const key = new Map(), P = [], C = [], I = [];
	const v = [ 0, 0, 0 ];
	for ( const node of root.listNodes() ) {

		const mesh = node.getMesh();
		if ( ! mesh ) continue;
		const w = node.getWorldMatrix();
		for ( const prim of mesh.listPrimitives() ) {

			if ( prim.getMode() !== 4 ) continue;
			const pos = prim.getAttribute( 'POSITION' ), idx = prim.getIndices(), c = col.get( prim.getMaterial() ) || [ 0.6, 0.6, 0.6 ];
			const n = idx ? idx.getCount() : pos.getCount();
			const flip = w[ 0 ] * ( w[ 5 ] * w[ 10 ] - w[ 6 ] * w[ 9 ] ) - w[ 4 ] * ( w[ 1 ] * w[ 10 ] - w[ 2 ] * w[ 9 ] ) + w[ 8 ] * ( w[ 1 ] * w[ 6 ] - w[ 2 ] * w[ 5 ] ) < 0;
			const tri = [];
			for ( let i = 0; i < n; i ++ ) {

				pos.getElement( idx ? idx.getScalar( i ) : i, v );
				const x = w[ 0 ] * v[ 0 ] + w[ 4 ] * v[ 1 ] + w[ 8 ] * v[ 2 ] + w[ 12 ], y = w[ 1 ] * v[ 0 ] + w[ 5 ] * v[ 1 ] + w[ 9 ] * v[ 2 ] + w[ 13 ], z = w[ 2 ] * v[ 0 ] + w[ 6 ] * v[ 1 ] + w[ 10 ] * v[ 2 ] + w[ 14 ];
				const k = `${x.toFixed( 3 )},${y.toFixed( 3 )},${z.toFixed( 3 )},${c.map( q => q.toFixed( 2 ) ).join( ',' )}`;
				let j = key.get( k );
				if ( j === undefined ) { j = P.length / 3; key.set( k, j ); P.push( x, y, z ); C.push( ...c ); }
				tri.push( j );
				if ( tri.length === 3 ) { if ( flip ) I.push( tri[ 0 ], tri[ 2 ], tri[ 1 ] ); else I.push( ...tri ); tri.length = 0; }

			}

		}

	}

	const pos32 = new Float32Array( P );
	const [ thin ] = MeshoptSimplifier.simplifySloppy( new Uint32Array( I ), pos32, 3, null, target * 3, 0.05 );
	// keep only the vertices still used
	const map = new Map(), P2 = [], C2 = [], I2 = new Uint32Array( thin.length );
	for ( let i = 0; i < thin.length; i ++ ) {

		let j = map.get( thin[ i ] );
		if ( j === undefined ) { j = P2.length / 3; map.set( thin[ i ], j ); P2.push( P[ thin[ i ] * 3 ], P[ thin[ i ] * 3 + 1 ], P[ thin[ i ] * 3 + 2 ] ); C2.push( C[ thin[ i ] * 3 ], C[ thin[ i ] * 3 + 1 ], C[ thin[ i ] * 3 + 2 ] ); }
		I2[ i ] = j;

	}

	const out = new Document(), buf = out.createBuffer();
	const prim = out.createPrimitive()
		.setAttribute( 'POSITION', out.createAccessor().setType( 'VEC3' ).setArray( new Float32Array( P2 ) ).setBuffer( buf ) )
		.setAttribute( 'COLOR_0', out.createAccessor().setType( 'VEC3' ).setArray( new Float32Array( C2 ) ).setBuffer( buf ) )
		.setIndices( out.createAccessor().setType( 'SCALAR' ).setArray( I2 ).setBuffer( buf ) )
		.setMaterial( out.createMaterial( 'coach' ).setBaseColorFactor( [ 1, 1, 1, 1 ] ).setRoughnessFactor( 0.75 ).setMetallicFactor( 0 ).setDoubleSided( true ) );
	out.createScene().addChild( out.createNode( 'coach' ).setMesh( out.createMesh( 'coach' ).addPrimitive( prim ) ) );
	console.log( 'bake', I.length / 3, '->', I2.length / 3, 'triangles,', P2.length / 3, 'vertices' );
	return out;

}

// quaternion (about y) that turns the given axis onto +x
const TURN = { '+x': 0, '-x': Math.PI, '+z': Math.PI / 2, '-z': - Math.PI / 2 };

for ( const id of process.argv.length > 2 ? process.argv.slice( 2 ) : Object.keys( MODELS ) ) {

	const M = MODELS[ id ];
	let doc = await io.read( `scripts/models/raw/${M.src}` );
	let root = doc.getRoot();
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

	if ( M.bake ) { doc = await bake( doc, M.bake ); root = doc.getRoot(); }
	else await doc.transform( dedup(), flatten(), join(), weld(), simplify( { simplifier: MeshoptSimplifier, ratio: M.ratio, error: M.error || 0.002 } ),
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
