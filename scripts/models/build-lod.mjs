// Light copies of the street cars for the ones parked around town (src/citycars.js) -> public/models/lod/<id>.glb.
// A parked car needs no wheels that turn and no lamp glows: the whole car is baked into one node and thinned, and its 15 to 45
// materials become a handful of draw calls:
//   paint / paint_tint  kept as they are (the game repaints them)
//   solid               every other opaque part (tyres, trim, rims, cabin, lamp lenses): one mesh, the colours in the vertices
//   clear               window glass: one mesh, colour and opacity in the vertices
//   textured parts over 300 triangles stay (512 px); smaller ones take their texture's mean colour and join `solid`.
//   node scripts/models/build-lod.mjs [id ...]   (needs @gltf-transform/core extensions functions, meshoptimizer, sharp)
// Run it again for a car whenever its model in public/models changes.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, flatten, join, weld, simplify, textureCompress, meshopt, getBounds, dequantize, transformMesh, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready; await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder } );
// the same cars as COMMON in src/citycars.js
const IDS = process.argv.length > 2 ? process.argv.slice( 2 ) : [ 'touring', 'golf2', 'm5e39', 'm3e36', 'rs2', 'coupe', 'sierra', 'zx', 'porsche', 'rally', 'evo', 'supra' ];
const BODY_SHIFT = { touring: 0.083 }; // as in src/car.js: the Volvo's shell sits 8 cm forward of where its file has it
// the BMW E30: red tail lamp lenses, clear bright headlamp glass, dark tailpipes (car.js, `id === 'coupe'`)
const FIX = { coupe: { 'Material.014': [ 0.5, 0.015, 0.02, 0.88 ], Material: [ 0.8, 0.86, 0.92, 0.38 ], 'Material.022': [ 0.8, 0.86, 0.92, 0.38 ], 'Material.026': [ 0.003, 0.003, 0.0033, 1 ] } };
const TARGET = + process.env.TRIS || 12000;
const count = doc => { let t = 0; for ( const m of doc.getRoot().listMeshes() ) for ( const p of m.listPrimitives() ) t += ( p.getIndices() ? p.getIndices().getCount() : p.getAttribute( 'POSITION' ).getCount() ) / 3; return Math.round( t ); };
fs.mkdirSync( 'public/models/lod', { recursive: true } );
const lin = c => c <= 0.04045 ? c / 12.92 : ( ( c + 0.055 ) / 1.055 ) ** 2.4;
async function merge( doc ) {

	const root = doc.getRoot(), buf = root.listBuffers()[ 0 ];
	const groups = new Map(); // key -> { name, tex, mode, list }
	// lines and points (a few models carry them) are not for a parked copy
	for ( const mesh of root.listMeshes() ) for ( const prim of mesh.listPrimitives() ) if ( prim.getMode() !== 4 || ( prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute( 'POSITION' ).getCount() ) % 3 ) { mesh.removePrimitive( prim ); prim.dispose(); }
	const texes = root.listTextures();
	for ( const mesh of root.listMeshes() ) for ( const prim of mesh.listPrimitives() ) {

		const m = prim.getMaterial(), name = m ? m.getName() : '';
		if ( ! m || name === 'paint' || name === 'paint_tint' ) continue;
		const tris = ( prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute( 'POSITION' ).getCount() ) / 3;
		const col = m.getBaseColorFactor().slice();
		let tex = m.getBaseColorTexture();
		if ( tex && ( tris <= 300 || ! prim.getAttribute( 'TEXCOORD_0' ) ) ) {

			const px = await sharp( Buffer.from( tex.getImage() ) ).removeAlpha().resize( 1, 1 ).raw().toBuffer();
			for ( let k = 0; k < 3; k ++ ) col[ k ] *= lin( px[ k ] / 255 );
			tex = null;

		}

		const trans = !! m.getExtension( 'KHR_materials_transmission' );
		const glass = m.getAlphaMode() === 'BLEND' || trans;
		// a lamp lens (nearly opaque) is a solid part; window glass keeps its opacity (transmission glass: a dark tint)
		const alpha = trans && m.getAlphaMode() !== 'BLEND' ? 0.45 : col[ 3 ];
		const clear = glass && alpha < 0.7 && ! tex;
		// metal has no colour of its own without the reflection: give the vertex its mid grey
		const dim = ! clear && ! tex && m.getMetallicFactor() > 0.6 ? 0.75 : 1;
		const mode = tex ? m.getAlphaMode() : clear ? 'BLEND' : 'OPAQUE';
		const key = tex ? 'tex' + texes.indexOf( tex ) + mode : clear ? 'clear' : 'solid';
		if ( ! groups.has( key ) ) groups.set( key, { name: tex ? 'tex' + texes.indexOf( tex ) : key, tex, mode, cut: m.getAlphaCutoff(), list: [] } );
		groups.get( key ).list.push( { prim, mesh, col: [ col[ 0 ] * dim, col[ 1 ] * dim, col[ 2 ] * dim, clear || mode === 'BLEND' ? alpha : 1 ] } );

	}

	const target = root.listMeshes()[ 0 ];
	for ( const G of groups.values() ) {

		const list = G.list, n = list.reduce( ( a, q ) => a + q.prim.getAttribute( 'POSITION' ).getCount(), 0 );
		const P = new Float32Array( n * 3 ), N = new Float32Array( n * 3 ), C = new Float32Array( n * 4 ), U = G.tex ? new Float32Array( n * 2 ) : null, I = [];
		let o = 0; const v = [ 0, 0, 0 ];
		for ( const q of list ) {

			const pos = q.prim.getAttribute( 'POSITION' ), nor = q.prim.getAttribute( 'NORMAL' ), uv = q.prim.getAttribute( 'TEXCOORD_0' ), idx = q.prim.getIndices(), c = pos.getCount();
			for ( let i = 0; i < c; i ++ ) {

				pos.getElement( i, v ); P.set( v.slice( 0, 3 ), ( o + i ) * 3 );
				if ( nor ) { nor.getElement( i, v ); N.set( v.slice( 0, 3 ), ( o + i ) * 3 ); } else N[ ( o + i ) * 3 + 1 ] = 1;
				if ( U ) { uv.getElement( i, v ); U[ ( o + i ) * 2 ] = v[ 0 ]; U[ ( o + i ) * 2 + 1 ] = v[ 1 ]; }
				C.set( q.col, ( o + i ) * 4 );

			}

			if ( idx ) for ( let i = 0; i < idx.getCount(); i ++ ) I.push( o + idx.getScalar( i ) ); else for ( let i = 0; i < c; i ++ ) I.push( o + i );
			o += c;
			q.mesh.removePrimitive( q.prim ); q.prim.dispose();

		}

		const mat = doc.createMaterial( G.name ).setRoughnessFactor( G.name === 'clear' ? 0.08 : 0.55 ).setMetallicFactor( G.name === 'clear' ? 0.5 : 0.15 ).setDoubleSided( true ).setAlphaMode( G.mode );
		if ( G.tex ) mat.setBaseColorTexture( G.tex ); if ( G.mode === 'MASK' ) mat.setAlphaCutoff( G.cut );
		const acc = ( type, arr ) => doc.createAccessor().setType( type ).setArray( arr ).setBuffer( buf );
		const prim = doc.createPrimitive().setMaterial( mat ).setAttribute( 'POSITION', acc( 'VEC3', P ) ).setAttribute( 'NORMAL', acc( 'VEC3', N ) ).setAttribute( 'COLOR_0', acc( 'VEC4', C ) ).setIndices( acc( 'SCALAR', new Uint32Array( I ) ) );
		if ( U ) prim.setAttribute( 'TEXCOORD_0', acc( 'VEC2', U ) );
		target.addPrimitive( prim );

	}

}
for ( const id of IDS ) {

	const doc = await io.read( `public/models/${id}.glb` );
	const scene = doc.getRoot().listScenes()[ 0 ];
	const body = doc.getRoot().listNodes().find( n => n.getName() === 'body' );
	if ( body && BODY_SHIFT[ id ] ) { const t = body.getTranslation(); body.setTranslation( [ t[ 0 ], t[ 1 ], t[ 2 ] + BODY_SHIFT[ id ] ] ); }
	// what src/car.js does to a model's materials when it builds the full car
	for ( const m of doc.getRoot().listMaterials() ) { const f = ( FIX[ id ] || {} )[ m.getName() ]; if ( f ) { m.setBaseColorFactor( f ).setAlphaMode( f[ 3 ] < 1 ? 'BLEND' : 'OPAQUE' ); const t = m.getExtension( 'KHR_materials_transmission' ); if ( t ) m.setExtension( 'KHR_materials_transmission', null ); } }
	const before = count( doc ), b0 = getBounds( scene );
	await doc.transform( flatten(), join( { keepNamed: false } ) );
	for ( const n of doc.getRoot().listNodes() ) if ( n.getMesh() ) { transformMesh( n.getMesh(), n.getWorldMatrix() ); n.setMatrix( [ 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 ] ); }
	await doc.transform( dequantize() );
	if ( process.env.DEBUG ) for ( const m of doc.getRoot().listMeshes() ) for ( const q of m.listPrimitives() ) console.log( '  src', q.getMaterial().getName(), ( q.getIndices() ? q.getIndices().getCount() : q.getAttribute( 'POSITION' ).getCount() ) / 3, q.getMaterial().getAlphaMode(), q.getMaterial().getBaseColorFactor().map( v => + v.toFixed( 2 ) ).join( ' ' ), q.getMaterial().getBaseColorTexture() ? 'tex' : '' );
	await merge( doc );
	await doc.transform( weld() );
	// The painted shell is what the eye reads: it is thinned gently (a third of its triangles at most, 1.5 mm a metre). The
	// rest (tyres, cabin, underbody, trim) pays for the budget.
	const prims = doc.getRoot().listMeshes().flatMap( m => m.listPrimitives() ), isPaint = q => /^paint/.test( q.getMaterial().getName() );
	const tri = q => q.getIndices().getCount() / 3;
	for ( const q of prims.filter( isPaint ) ) simplifyPrimitive( q, { simplifier: MeshoptSimplifier, ratio: 0.33, error: 0.0015, lockBorder: true } );
	const paintT = prims.filter( isPaint ).reduce( ( a, q ) => a + tri( q ), 0 ), rest = prims.filter( q => ! isPaint( q ) ), restT = rest.reduce( ( a, q ) => a + tri( q ), 0 );
	const ratio = Math.max( 0.08, Math.min( 1, ( TARGET - paintT ) / restT ) );
	for ( const q of rest ) simplifyPrimitive( q, { simplifier: MeshoptSimplifier, ratio, error: 0.008 } );
	await doc.transform( textureCompress( { encoder: sharp, targetFormat: 'webp', resize: [ 512, 512 ], quality: 82 } ), prune(), meshopt( { encoder: MeshoptEncoder, level: 'medium' } ) );
	if ( process.env.DEBUG ) for ( const m of doc.getRoot().listMeshes() ) for ( const q of m.listPrimitives() ) console.log( '  ', q.getMaterial().getName(), q.getIndices().getCount() / 3, q.getMaterial().getDoubleSided(), q.getMaterial().getAlphaMode(), q.getMaterial().getBaseColorFactor().map( v => + v.toFixed( 2 ) ).join( ' ' ) );
	const out = `public/models/lod/${id}.glb`;
	await io.write( out, doc );
	const b1 = getBounds( scene ), r = v => v.map( x => + x.toFixed( 2 ) );
	console.log( id.padEnd( 8 ), 'tris', before, '->', count( doc ), 'draws', doc.getRoot().listMeshes().reduce( ( a, m ) => a + m.listPrimitives().length, 0 ), doc.getRoot().listMaterials().map( m => m.getName() ).join( ',' ), 'kB', Math.round( fs.statSync( `public/models/${id}.glb` ).size / 1024 ), '->', Math.round( fs.statSync( out ).size / 1024 ), 'bounds', r( b0.min ), r( b0.max ), '->', r( b1.min ), r( b1.max ) );

}
