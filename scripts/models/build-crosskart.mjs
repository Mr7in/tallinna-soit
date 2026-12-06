// The crosskart (Crosskart Xtreme, the top class of the Estonian crosskart rally sprint), built from primitives:
// no downloadable model of one exists. Proportions from the Cross Car 2026 rules (2.6 m long, 1.6 m wide, 10-inch
// wheels) and race photos of the Speedcar and Ligier cars the series runs: a narrow nose with the front wishbones
// in the open, the driver in a tub with a cage, net windows and a roof panel, the engine behind him under a cover
// with a roof scoop, a big wing on two struts, cycle wings and mud flaps on the wheels. No makers' logos.
// Writes public/models/crosskart.glb in car.js's body frame (ground y = 0, +Z forward, +X left; nodes body and
// wheel_0..3 = FL, FR, RL, RR, each wheel centred on its hub). Usage: node scripts/models/build-crosskart.mjs
// (needs npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer)
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

await MeshoptEncoder.ready;
const OUT = process.argv[ 2 ] || 'public/models/crosskart.glb';
// physics (vehicle.js CAR_SPECS crosskart): axles 1.18 / -0.86 from the centre of mass, wheel centres 0.66 out, r 0.27
const AF = 1.18, AR = - 0.86, TR = 0.66, R = 0.27;

// ---- materials ----
const MATS = {
	paint: { c: 0x1f4fd0, r: 0.32, m: 0.0 },
	carbon: { c: 0x101113, r: 0.45, m: 0.1 },
	frame: { c: 0x2b2d31, r: 0.42, m: 0.6 },
	spring: { c: 0xc81e24, r: 0.35, m: 0.3 },
	steel: { c: 0x8a8d91, r: 0.3, m: 0.85 },
	decal: { c: 0xf2f2ef, r: 0.35, m: 0.0 },
	net: { c: 0x0b0b0c, r: 0.8, m: 0.0, a: 0.55 },
	suit: { c: 0x1a1c22, r: 0.8, m: 0.0 },
	helmet: { c: 0xf2f2ef, r: 0.25, m: 0.0 },
	visor: { c: 0x050506, r: 0.08, m: 0.4 },
	lamp: { c: 0xb0120e, r: 0.2, m: 0.0, e: 0x200000 },
	tyre: { c: 0x151516, r: 0.88, m: 0.0 },
	rim: { c: 0xe4e4e0, r: 0.38, m: 0.25 },
};
const parts = {}; // part name ('body', 'wheel_0'...) -> material -> geometries
const add = ( part, mat, g ) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute( 'uv' ); if ( ! g.attributes.normal ) g.computeVertexNormals(); ( ( parts[ part ] ||= {} )[ mat ] ||= [] ).push( g ); };
const V = ( x, y, z ) => new THREE.Vector3( x, y, z );

// a tube between two points
function tube( mat, a, b, r, seg = 8, part = 'body' ) {

	const d = b.clone().sub( a ), g = new THREE.CylinderGeometry( r, r, d.length(), seg, 1 );
	g.applyQuaternion( new THREE.Quaternion().setFromUnitVectors( V( 0, 1, 0 ), d.clone().normalize() ) );
	g.translate( ( a.x + b.x ) / 2, ( a.y + b.y ) / 2, ( a.z + b.z ) / 2 );
	add( part, mat, g );

}
// both sides at once: points given for the left (+x) side
const both = f => { f( 1 ); f( - 1 ); };
function box( mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, part = 'body' ) {

	const g = new THREE.BoxGeometry( w, h, d );
	g.applyMatrix4( new THREE.Matrix4().makeRotationFromEuler( new THREE.Euler( rx, ry, rz ) ) );
	g.translate( x, y, z ); add( part, mat, g );

}
// a quad (two-sided panel) through four points
function quad( mat, a, b, c, d ) {

	const g = new THREE.BufferGeometry();
	const p = [ a, b, c, a, c, d, a, c, b, a, d, c ].flatMap( v => [ v.x, v.y, v.z ] );
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( p, 3 ) ); g.computeVertexNormals(); add( 'body', mat, g );

}
// a shell lofted through cross sections: each section [ z, half width, y bottom, y top, corner radius ]
function loft( mat, secs, n = 6 ) {

	const ring = ( [ z, hw, y0, y1, rc ] ) => {

		const pts = [], r = Math.min( rc, hw * 0.95, ( y1 - y0 ) / 2 * 0.95 );
		const corners = [ [ hw - r, y1 - r, 0 ], [ - hw + r, y1 - r, Math.PI / 2 ], [ - hw + r, y0 + r, Math.PI ], [ hw - r, y0 + r, Math.PI * 1.5 ] ];
		for ( const [ cx, cy, a0 ] of corners ) for ( let k = 0; k <= n; k ++ ) { const a = a0 + k / n * Math.PI / 2; pts.push( V( cx + Math.cos( a ) * r, cy + Math.sin( a ) * r, z ) ); }
		return pts;

	};
	const rings = secs.map( ring ), m = rings[ 0 ].length, pos = [];
	const tri = ( a, b, c ) => pos.push( a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z );
	for ( let i = 0; i + 1 < rings.length; i ++ ) for ( let k = 0; k < m; k ++ ) {

		const a = rings[ i ][ k ], b = rings[ i ][ ( k + 1 ) % m ], c = rings[ i + 1 ][ ( k + 1 ) % m ], d = rings[ i + 1 ][ k ];
		// sections run nose to tail (z falling): this winding faces outwards
		tri( a, c, b ); tri( a, d, c );

	}
	// caps
	for ( const [ ri, flip ] of [ [ 0, false ], [ rings.length - 1, true ] ] ) {

		const r = rings[ ri ], c = r.reduce( ( s, p ) => s.add( p ), V( 0, 0, 0 ) ).multiplyScalar( 1 / m );
		for ( let k = 0; k < m; k ++ ) flip ? tri( c, r[ k ], r[ ( k + 1 ) % m ] ) : tri( c, r[ ( k + 1 ) % m ], r[ k ] );

	}
	const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.computeVertexNormals(); add( 'body', mat, g );

}
// an arc of sheet over a wheel (cycle wing / fender): centre, radius, width, angles from the front (0) over the top
function fender( x, y, z, r, w, a0, a1, mat = 'carbon' ) {

	const g = new THREE.CylinderGeometry( r, r, w, 18, 1, true, a0, a1 - a0 );
	g.rotateZ( Math.PI / 2 ); // axis along x; theta 0 points +z
	const g2 = g.clone(); g2.scale( 1, 0.985, 0.985 ); // a second skin a touch inside, facing in: sheet with two sides
	const idx = g2.index.array; for ( let i = 0; i < idx.length; i += 3 ) { const t = idx[ i ]; idx[ i ] = idx[ i + 2 ]; idx[ i + 2 ] = t; }
	g2.computeVertexNormals();
	for ( const q of [ g, g2 ] ) { q.translate( x, y, z ); add( 'body', mat, q ); }

}

// ---- the tub: nose, cockpit sides, engine cover, tail (painted) ----
loft( 'paint', [
	[ 1.47, 0.07, 0.24, 0.38, 0.06 ], [ 1.4, 0.13, 0.2, 0.43, 0.08 ], [ 1.2, 0.19, 0.17, 0.5, 0.09 ], [ 0.95, 0.25, 0.15, 0.56, 0.1 ],
	[ 0.72, 0.34, 0.2, 0.63, 0.1 ], [ 0.5, 0.42, 0.23, 0.68, 0.1 ], [ 0.0, 0.44, 0.23, 0.69, 0.1 ], [ - 0.42, 0.45, 0.23, 0.71, 0.1 ],
	[ - 0.5, 0.44, 0.15, 0.96, 0.16 ], [ - 0.72, 0.41, 0.2, 0.94, 0.16 ], [ - 0.95, 0.35, 0.26, 0.84, 0.14 ], [ - 1.08, 0.28, 0.32, 0.72, 0.1 ], [ - 1.13, 0.2, 0.36, 0.62, 0.08 ],
] );
// black lower skirt round the tub, so the sides do not read as one slab
loft( 'carbon', [ [ 0.95, 0.262, 0.14, 0.27, 0.05 ], [ 0.72, 0.352, 0.13, 0.27, 0.05 ], [ 0.5, 0.432, 0.12, 0.27, 0.05 ], [ - 0.42, 0.462, 0.12, 0.27, 0.05 ], [ - 0.6, 0.45, 0.16, 0.3, 0.05 ] ], 3 );
// a white swoosh along each side, rising to the back (the series' cars all wear one in some form)
both( s => { const x = s * 0.452;
	quad( 'decal', V( x - s * 0.01, 0.36, 0.62 ), V( x, 0.5, - 0.38 ), V( x, 0.6, - 0.4 ), V( x - s * 0.02, 0.44, 0.6 ) );
	quad( 'decal', V( x, 0.5, - 0.38 ), V( s * 0.44, 0.62, - 0.58 ), V( s * 0.43, 0.78, - 0.62 ), V( x, 0.6, - 0.4 ) ); } );
// dark floor pan and the splitter under the nose
box( 'carbon', 0.9, 0.03, 2.0, 0, 0.12, - 0.05 );
box( 'carbon', 0.42, 0.025, 0.3, 0, 0.17, 1.42 );
// side pods between the wheels (nerf bars under a painted skin)
both( s => {

	loft( 'paint', [ [ 0.8, 0.05, 0.13, 0.26, 0.04 ], [ 0.68, 0.06, 0.12, 0.31, 0.04 ], [ - 0.42, 0.06, 0.12, 0.32, 0.04 ], [ - 0.54, 0.05, 0.14, 0.28, 0.04 ] ].map( ( [ z, hw, y0, y1, r ] ) => [ z, hw, y0, y1, r ] ), 4 );
	// the loft above is centred on x = 0: move the last geometry out to the side
	const L = parts.body.paint, g = L[ L.length - 1 ]; g.translate( s * 0.5, 0, 0 );

} );
// black accents: a band along the sides of the tub and the engine cover's air inlets
both( s => box( 'carbon', 0.04, 0.22, 0.32, s * 0.47, 0.72, - 0.68, 0, s * 0.12 ) );

// ---- the cage: pillars, roof hoop, roof panel, nets, the scoop on the roof ----
const A0 = V( 0.37, 0.65, 0.62 ), A1 = V( 0.38, 1.36, 0.36 ), B0 = V( 0.44, 0.72, - 0.46 ), B1 = V( 0.42, 1.36, - 0.5 );
both( s => {

	const m = p => V( p.x * s, p.y, p.z );
	tube( 'frame', m( A0 ), m( A1 ), 0.022 ); tube( 'frame', m( B0 ), m( B1 ), 0.025 ); tube( 'frame', m( A1 ), m( B1 ), 0.022 );
	tube( 'frame', m( V( 0.43, 0.7, 0.1 ) ), m( A1 ), 0.016 ); // door bar to the roof corner
	tube( 'frame', m( B1 ), m( V( 0.3, 0.98, - 0.95 ) ), 0.02 ); // back stays down to the frame behind the engine
	// side net between the pillars, above the tub side
	quad( 'net', m( V( 0.39, 0.68, 0.55 ) ), m( V( 0.44, 0.73, - 0.44 ) ), m( V( 0.42, 1.34, - 0.48 ) ), m( V( 0.39, 1.34, 0.37 ) ) );

} );
tube( 'frame', V( 0.4, 1.36, 0.36 ), V( - 0.4, 1.36, 0.36 ), 0.022 ); tube( 'frame', V( 0.43, 1.36, - 0.5 ), V( - 0.43, 1.36, - 0.5 ), 0.025 );
// windscreen: the front net, then the roof panel and its scoop
quad( 'net', V( 0.36, 0.66, 0.6 ), V( - 0.36, 0.66, 0.6 ), V( - 0.37, 1.34, 0.37 ), V( 0.37, 1.34, 0.37 ) );
loft( 'paint', [ [ 0.42, 0.42, 1.37, 1.41, 0.02 ], [ - 0.52, 0.45, 1.37, 1.41, 0.02 ] ], 2 );
loft( 'carbon', [ [ - 0.12, 0.34, 1.41, 1.42, 0.01 ], [ - 0.3, 0.38, 1.41, 1.53, 0.03 ], [ - 0.5, 0.4, 1.41, 1.53, 0.03 ] ], 3 );
// mirrors on stalks off the A-pillars
both( s => { tube( 'frame', V( s * 0.42, 0.95, 0.5 ), V( s * 0.55, 0.98, 0.52 ), 0.01 ); box( 'carbon', 0.12, 0.08, 0.04, s * 0.6, 0.98, 0.52 ); } );

// ---- the driver: helmet with visor, shoulders, steering wheel ----
{ const g = new THREE.SphereGeometry( 0.135, 18, 12 ); g.scale( 1, 1.05, 1.12 ); g.translate( 0, 1.1, - 0.14 ); add( 'body', 'helmet', g ); }
{ const g = new THREE.SphereGeometry( 0.137, 18, 8, - 0.9, 1.8, 1.15, 0.5 ); g.rotateY( Math.PI / 2 ); g.scale( 1, 1.05, 1.12 ); g.translate( 0, 1.1, - 0.14 ); add( 'body', 'visor', g ); }
box( 'suit', 0.44, 0.2, 0.26, 0, 0.88, - 0.2 );
box( 'suit', 0.12, 0.1, 0.12, 0, 0.98, - 0.17 );
{ const g = new THREE.TorusGeometry( 0.13, 0.016, 6, 20 ); g.rotateX( - 0.35 ); g.translate( 0, 0.86, 0.26 ); add( 'body', 'carbon', g ); }
// arms to the wheel
both( s => tube( 'suit', V( s * 0.2, 0.9, - 0.15 ), V( s * 0.1, 0.86, 0.22 ), 0.035 ) );

// ---- the engine bay: frame tubes, the exhaust out at the back, the rain light ----
both( s => {

	tube( 'frame', V( s * 0.3, 0.98, - 0.95 ), V( s * 0.3, 0.3, - 1.12 ), 0.02 );
	tube( 'frame', V( s * 0.3, 0.3, - 1.12 ), V( s * 0.45, 0.22, - 0.5 ), 0.02 );

} );
tube( 'frame', V( 0.3, 0.3, - 1.12 ), V( - 0.3, 0.3, - 1.12 ), 0.022 );
tube( 'steel', V( - 0.26, 0.5, - 0.9 ), V( - 0.28, 0.6, - 1.22 ), 0.045, 12 );
{ const g = new THREE.CylinderGeometry( 0.05, 0.05, 0.08, 12, 1, true ); g.rotateX( Math.PI / 2 + 0.3 ); g.translate( - 0.28, 0.6, - 1.25 ); add( 'body', 'carbon', g ); }
box( 'lamp', 0.16, 0.05, 0.03, 0, 1.5, - 1.27 );

// ---- the wing: main plane, flap, end plates, two struts from the engine cover ----
box( 'carbon', 1.34, 0.025, 0.4, 0, 1.52, - 1.02, 0.12 );
box( 'paint', 1.3, 0.02, 0.12, 0, 1.585, - 1.2, 0.55 );
both( s => {

	box( 'carbon', 0.015, 0.2, 0.46, s * 0.67, 1.54, - 1.05 );
	tube( 'frame', V( s * 0.2, 0.9, - 0.82 ), V( s * 0.2, 1.5, - 0.95 ), 0.018 );
	box( 'carbon', 0.015, 0.5, 0.12, s * 0.2, 1.22, - 0.9, - 0.2 );

} );

// ---- suspension in the open: wishbones, coilovers (red springs), tie rods, front bumper tube ----
const susp = ( z, s, front ) => {

	const hx = s * ( TR - 0.12 ), ix = s * ( front ? 0.16 : 0.4 );
	tube( 'frame', V( ix, 0.2, z + 0.16 ), V( hx, 0.19, z ), 0.016 ); tube( 'frame', V( ix, 0.2, z - 0.16 ), V( hx, 0.19, z ), 0.016 );
	tube( 'frame', V( ix, 0.4, z + 0.13 ), V( hx, 0.37, z ), 0.014 ); tube( 'frame', V( ix, 0.4, z - 0.13 ), V( hx, 0.37, z ), 0.014 );
	tube( 'frame', V( s * ( front ? 0.14 : 0.36 ), 0.3, z + ( front ? 0.12 : - 0.12 ) ), V( hx, 0.29, z + ( front ? 0.12 : - 0.12 ) ), 0.011 );
	// coilover: damper body and a red spring around it
	const a = V( s * ( TR - 0.2 ), 0.22, z - 0.04 ), b = V( s * ( front ? 0.24 : 0.36 ), front ? 0.62 : 0.72, z - 0.06 );
	tube( 'steel', a, b, 0.018 );
	const d = b.clone().sub( a ), q = new THREE.Quaternion().setFromUnitVectors( V( 0, 1, 0 ), d.clone().normalize() );
	const coil = [];
	for ( let k = 0; k <= 70; k ++ ) { const t = k / 70, ang = t * Math.PI * 14; coil.push( V( Math.cos( ang ) * 0.04, ( t - 0.5 ) * d.length() * 0.7, Math.sin( ang ) * 0.04 ) ); }
	const g = new THREE.TubeGeometry( new THREE.CatmullRomCurve3( coil ), 140, 0.008, 5 );
	g.applyQuaternion( q ); g.translate( ( a.x + b.x ) / 2, ( a.y + b.y ) / 2, ( a.z + b.z ) / 2 ); add( 'body', 'spring', g );

};
both( s => { susp( AF, s, true ); susp( AR, s, false ); } );
// front bumper hoop round the nose
{ const pts = [ V( 0.3, 0.22, 1.28 ), V( 0.26, 0.22, 1.52 ), V( 0, 0.22, 1.58 ), V( - 0.26, 0.22, 1.52 ), V( - 0.3, 0.22, 1.28 ) ];
	add( 'body', 'frame', new THREE.TubeGeometry( new THREE.CatmullRomCurve3( pts ), 24, 0.02, 6 ) ); }
// rear bumper / nerf behind the rear wheels
tube( 'frame', V( 0.62, 0.26, - 1.24 ), V( - 0.62, 0.26, - 1.24 ), 0.02 );
both( s => tube( 'frame', V( s * 0.62, 0.26, - 1.24 ), V( s * 0.3, 0.3, - 1.12 ), 0.018 ) );

// ---- cycle wings over the front wheels, fenders and mud flaps at the back ----
both( s => {

	fender( s * TR, R, AF, R + 0.06, 0.2, - 0.35, 1.9 );
	fender( s * TR, R, AR, R + 0.07, 0.3, - 0.1, 2.7 );
	box( 'carbon', 0.3, 0.3, 0.012, s * TR, 0.27, AR - R - 0.11 );

} );

// ---- wheels: 10-inch white rims, fat rear tyres ----
function wheel( i, w ) {

	const part = 'wheel_' + i, s = i % 2 ? - 1 : 1;
	// tyre: a lathe profile with round shoulders (axis along x)
	const prof = [], ri = 0.13, sh = 0.05;
	prof.push( V( ri, - w / 2 + 0.01, 0 ) );
	for ( let k = 0; k <= 6; k ++ ) { const a = Math.PI + k / 6 * Math.PI / 2; prof.push( V( R - sh + Math.cos( a + Math.PI / 2 ) * - sh * 0 + Math.sin( k / 6 * Math.PI / 2 ) * sh, - w / 2 + sh - Math.cos( k / 6 * Math.PI / 2 ) * sh, 0 ) ); }
	for ( let k = 0; k <= 6; k ++ ) { prof.push( V( R - sh + Math.cos( k / 6 * Math.PI / 2 ) * sh, w / 2 - sh + Math.sin( k / 6 * Math.PI / 2 ) * sh, 0 ) ); }
	prof.push( V( ri, w / 2 - 0.01, 0 ) );
	const t = new THREE.LatheGeometry( prof.map( p => new THREE.Vector2( p.x, p.y ) ), 28 );
	t.rotateZ( Math.PI / 2 ); add( part, 'tyre', t );
	// rim: dish facing outwards, a lip, the hub and six studs
	const face = s * ( w / 2 - 0.035 );
	{ const g = new THREE.CylinderGeometry( ri + 0.002, ri + 0.002, w - 0.03, 24, 1, true ); g.rotateZ( Math.PI / 2 ); add( part, 'rim', g ); }
	{ const g = new THREE.CircleGeometry( ri, 24 ); g.rotateY( s * Math.PI / 2 ); g.translate( face, 0, 0 ); add( part, 'rim', g ); }
	{ const g = new THREE.TorusGeometry( ri, 0.008, 4, 24 ); g.rotateY( Math.PI / 2 ); g.translate( s * ( w / 2 - 0.01 ), 0, 0 ); add( part, 'rim', g ); }
	{ const g = new THREE.CylinderGeometry( 0.045, 0.05, 0.04, 12 ); g.rotateZ( Math.PI / 2 ); g.translate( face + s * 0.02, 0, 0 ); add( part, 'steel', g ); }
	for ( let k = 0; k < 6; k ++ ) {

		const a = k / 6 * Math.PI * 2, g = new THREE.CylinderGeometry( 0.008, 0.008, 0.03, 6 );
		g.rotateZ( Math.PI / 2 ); g.translate( face + s * 0.012, Math.cos( a ) * 0.075, Math.sin( a ) * 0.075 ); add( part, 'steel', g );

	}

}
wheel( 0, 0.19 ); wheel( 1, 0.19 ); wheel( 2, 0.27 ); wheel( 3, 0.27 );
const HUB = [ [ TR, AF ], [ - TR, AF ], [ TR, AR ], [ - TR, AR ] ];

// ---- write the GLB ----
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene( 'crosskart' );
const gmat = {};
for ( const [ k, m ] of Object.entries( MATS ) ) {

	const c = new THREE.Color( m.c ); // glTF colours are linear
	const mm = doc.createMaterial( k ).setBaseColorFactor( [ c.r, c.g, c.b, m.a ?? 1 ] ).setRoughnessFactor( m.r ).setMetallicFactor( m.m );
	if ( m.a ) mm.setAlphaMode( 'BLEND' ).setDoubleSided( true );
	if ( k === 'net' || k === 'paint' || k === 'decal' ) mm.setDoubleSided( true );
	if ( m.e ) { const e = new THREE.Color( m.e ); mm.setEmissiveFactor( [ e.r, e.g, e.b ] ); }
	gmat[ k ] = mm;

}
let tris = 0;
for ( const [ name, byMat ] of Object.entries( parts ) ) {

	const mesh = doc.createMesh( name );
	for ( const [ mat, geos ] of Object.entries( byMat ) ) {

		const g = mergeGeometries( geos.map( q => { q = q.index ? q.toNonIndexed() : q; for ( const a of Object.keys( q.attributes ) ) if ( a !== 'position' && a !== 'normal' ) q.deleteAttribute( a ); return q; } ) );
		const pos = doc.createAccessor().setType( 'VEC3' ).setArray( new Float32Array( g.attributes.position.array ) ).setBuffer( buf );
		const nor = doc.createAccessor().setType( 'VEC3' ).setArray( new Float32Array( g.attributes.normal.array ) ).setBuffer( buf );
		mesh.addPrimitive( doc.createPrimitive().setAttribute( 'POSITION', pos ).setAttribute( 'NORMAL', nor ).setMaterial( gmat[ mat ] ) );
		tris += g.attributes.position.count / 3;

	}
	const node = doc.createNode( name ).setMesh( mesh );
	if ( name.startsWith( 'wheel_' ) ) { const [ x, z ] = HUB[ + name.slice( 6 ) ]; node.setTranslation( [ x, R, z ] ); }
	scene.addChild( node );

}
await doc.transform( weld(), meshopt( { encoder: MeshoptEncoder, level: 'medium' } ) );
await new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder } ).write( OUT, doc );
console.log( OUT, Math.round( tris ), 'triangles' );
