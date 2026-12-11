// The driver for the cockpit view (Sketchfab "Race Car Driver - Low Poly" by tomkart, raw file from Martin's Downloads:
// tr-driver.glb). It is a stiff figure in an A-pose made of separate pieces, so it is rigged as rigid segments:
// every piece is baked into metres in the car's frame (+x = his left, +y up, +z forward), grouped into the segments the
// game poses (head, torso, upper arm, forearm, hand, thigh, shin, foot each side) and the joints are measured from the
// pieces' own extents (principal axis ends) and written into the scene's extras.
// node scripts/cockpit/build-driver.mjs <raw glb> public/models/driver.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, prune, dedup, weld } from '@gltf-transform/functions';
import sharp from 'sharp';

const [ , , src, out ] = process.argv;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS );
const doc = await io.read( src );
const root = doc.getRoot(), scene = root.getDefaultScene();
const S = 1.78 / 4.34; // the figure is 4.34 units tall
const SEG = { 0: 'head', 1: 'head', 2: 'head', 3: 'head', 4: 'head', 12: 'head', 11: 'torso', 13: 'torso', 20: 'torso',
	7: 'uarm_l', 6: 'farm_l', 5: 'hand_l', 10: 'uarm_r', 9: 'farm_r', 8: 'hand_r',
	16: 'thigh_l', 15: 'shin_l', 14: 'foot_l', 19: 'thigh_r', 18: 'shin_r', 17: 'foot_r' };
const meshes = root.listMeshes();
const pts = {}; // segment -> [ [x,y,z] ... ] in metres
const nodes = [];
scene.traverse( n => { if ( n.getMesh() ) nodes.push( n ); } );
const mul = ( M, v, w = 1 ) => [ 0, 1, 2 ].map( k => M[ k ] * v[ 0 ] + M[ 4 + k ] * v[ 1 ] + M[ 8 + k ] * v[ 2 ] + M[ 12 + k ] * w );
const newRoot = doc.createNode( 'driver' );
const groups = {};
for ( const n of nodes ) {

	const mi = meshes.indexOf( n.getMesh() ), seg = SEG[ mi ];
	const M = n.getWorldMatrix();
	for ( const p of n.getMesh().listPrimitives() ) {

		const a = p.getAttribute( 'POSITION' ), nr = p.getAttribute( 'NORMAL' );
		const v = [];
		for ( let i = 0; i < a.getCount(); i ++ ) {

			a.getElement( i, v ); const w = mul( M, v ).map( x => x * S ); a.setElement( i, w ); ( pts[ seg ] = pts[ seg ] || [] ).push( w );
			if ( nr ) { nr.getElement( i, v ); const q = mul( M, v, 0 ); const l = Math.hypot( ...q ) || 1; nr.setElement( i, q.map( x => x / l ) ); }

		}

		for ( const k of [ 'TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3' ] ) if ( p.getAttribute( k ) ) p.setAttribute( k, null );

	}

	if ( ! groups[ seg ] ) { groups[ seg ] = doc.createNode( seg ); newRoot.addChild( groups[ seg ] ); }
	const m = doc.createNode( seg + '_' + mi ).setMesh( n.getMesh() );
	groups[ seg ].addChild( m );

}

for ( const c of scene.listChildren() ) scene.removeChild( c );
scene.addChild( newRoot );

// principal axis of a set of points: its two ends ( lo along the axis, hi ) and the centre
function axisEnds( P ) {

	const c = [ 0, 1, 2 ].map( k => P.reduce( ( s, p ) => s + p[ k ], 0 ) / P.length );
	const C = [ [ 0, 0, 0 ], [ 0, 0, 0 ], [ 0, 0, 0 ] ];
	for ( const p of P ) for ( let i = 0; i < 3; i ++ ) for ( let j = 0; j < 3; j ++ ) C[ i ][ j ] += ( p[ i ] - c[ i ] ) * ( p[ j ] - c[ j ] );
	let v = [ 0.3, 1, 0.2 ];
	for ( let it = 0; it < 60; it ++ ) { const w = [ 0, 1, 2 ].map( i => C[ i ][ 0 ] * v[ 0 ] + C[ i ][ 1 ] * v[ 1 ] + C[ i ][ 2 ] * v[ 2 ] ); const l = Math.hypot( ...w ); v = w.map( x => x / l ); }
	if ( v[ 1 ] < 0 ) v = v.map( x => - x ); // ends ordered top first
	let lo = Infinity, hi = - Infinity;
	for ( const p of P ) { const d = ( p[ 0 ] - c[ 0 ] ) * v[ 0 ] + ( p[ 1 ] - c[ 1 ] ) * v[ 1 ] + ( p[ 2 ] - c[ 2 ] ) * v[ 2 ]; lo = Math.min( lo, d ); hi = Math.max( hi, d ); }
	const at = d => c.map( ( x, k ) => x + v[ k ] * d );
	return { top: at( hi ), bot: at( lo ), c, v, len: hi - lo };

}
const mid = ( a, b ) => a.map( ( x, k ) => ( x + b[ k ] ) / 2 );
const lerp = ( a, b, t ) => a.map( ( x, k ) => x + ( b[ k ] - x ) * t );
const J = {};
for ( const s of [ 'l', 'r' ] ) {

	const ua = axisEnds( pts[ 'uarm_' + s ] ), fa = axisEnds( pts[ 'farm_' + s ] ), h = axisEnds( pts[ 'hand_' + s ] );
	J[ 'shoulder_' + s ] = lerp( ua.top, ua.bot, 0.1 );
	J[ 'elbow_' + s ] = mid( ua.bot, fa.top );
	J[ 'wrist_' + s ] = mid( fa.bot, h.top );
	J[ 'grip_' + s ] = lerp( h.top, h.bot, 0.62 ); // where the palm closes round the rim
	const th = axisEnds( pts[ 'thigh_' + s ] ), sh = axisEnds( pts[ 'shin_' + s ] ), F = pts[ 'foot_' + s ];
	J[ 'hip_' + s ] = lerp( th.top, th.bot, 0.08 );
	J[ 'knee_' + s ] = mid( th.bot, sh.top );
	J[ 'ankle_' + s ] = lerp( sh.top, sh.bot, 0.97 );
	const toe = F.reduce( ( a, p ) => p[ 2 ] > a[ 2 ] ? p : a );
	J[ 'toe_' + s ] = [ J[ 'ankle_' + s ][ 0 ], Math.min( ...F.map( p => p[ 1 ] ) ) + 0.03, toe[ 2 ] - 0.02 ];

}

const hd = pts.head, hx = [ 0, 1, 2 ].map( k => [ Math.min( ...hd.map( p => p[ k ] ) ), Math.max( ...hd.map( p => p[ k ] ) ) ] );
J.eye = [ 0, hx[ 1 ][ 0 ] + ( hx[ 1 ][ 1 ] - hx[ 1 ][ 0 ] ) * 0.55, hx[ 2 ][ 0 ] + ( hx[ 2 ][ 1 ] - hx[ 2 ][ 0 ] ) * 0.62 ];
J.neck = [ 0, hx[ 1 ][ 0 ] + 0.04, ( hx[ 2 ][ 0 ] + hx[ 2 ][ 1 ] ) / 2 - 0.02 ];
J.pelvis = mid( J.hip_l, J.hip_r );
for ( const k in J ) J[ k ] = J[ k ].map( x => +x.toFixed( 4 ) );
console.log( J );
newRoot.setExtras( { joints: J } );

await doc.transform( weld(), dedup(), prune(), textureCompress( { encoder: sharp, targetFormat: 'webp', resize: [ 512, 512 ], quality: 82 } ) );
await io.write( out, doc );
