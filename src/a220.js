import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// An Airbus A220-300 (airBaltic's whole fleet): the Sketchfab model "AirBus A220-300" by KCL1128JKHC when it has loaded,
// otherwise built from simple shapes at real size: 38.7 m long, 35.1 m span,
// 11.5 m tall. Local frame: +x nose, +y up, +z right wing. The flag liveries airBaltic flies for the three Baltic
// states (YL-CSJ Estonia, YL-CSL Latvia, YL-CSK Lithuania) are painted by a shader from the position on the body.
// Meshes marked userData.solid are what the car hits: the body sits high enough to drive under, the gear and
// the engines do not.

const C = h => new THREE.Color( h );
export const LIVERIES = {
	ee: { id: 0, fin: [ C( 0x2b8fe0 ), C( 0x111214 ), C( 0xf6f6f4 ) ], a: C( 0x2b8fe0 ), b: C( 0x111214 ), c: C( 0xf6f6f4 ) },
	lv: { id: 1, fin: [ C( 0xb4232f ), C( 0xf6f6f4 ), C( 0xb4232f ) ], a: C( 0xb4232f ), b: C( 0xf6f6f4 ), c: C( 0xb4232f ) },
	lt: { id: 2, fin: [ C( 0xfdb913 ), C( 0x0b7a4b ), C( 0xc1272d ) ], a: C( 0xfdb913 ), b: C( 0x0b7a4b ), c: C( 0xc1272d ) },
	// the airline's own livery: white with lime green tail, engines and winglets
	ab: { id: 3, fin: [ C( 0xb9cf14 ), C( 0xb9cf14 ), C( 0xb9cf14 ) ], a: C( 0xf6f6f4 ), b: C( 0xf6f6f4 ), c: C( 0xf6f6f4 ) },
};

const LIME = 0xb9cf14;
const L = 38.7, XN = L / 2, XT = - L / 2, R = 1.86, YC = 4.05;

function shape( x ) {

	const dn = XN - x, dt = x - XT;
	if ( dn < 5.2 ) { const k = Math.max( 0, dn / 5.2 ); return [ R * Math.sqrt( Math.max( 0, 1 - ( 1 - k ) ** 2 ) ), YC - 0.35 * ( 1 - k ) ** 2 ]; }
	if ( dt < 11.5 ) { const k = Math.max( 0, dt / 11.5 ), r = R * ( 0.1 + 0.9 * Math.pow( k, 0.75 ) ); return [ r, YC + ( R - r ) * 0.85 ]; }
	return [ R, YC ];

}

function fuselage() {

	const SEG = 36, P = [], A = [], I = [];
	const xs = [];
	for ( let x = XT; x < XN - 5.2; x += 0.5 ) xs.push( x );
	for ( let i = 0; i <= 24; i ++ ) xs.push( XN - 5.2 + 5.2 * Math.sin( i / 24 * Math.PI / 2 ) );
	xs.forEach( ( x, i ) => {

		const [ r, cy ] = shape( Math.min( x, XN - 0.001 ) );
		for ( let s = 0; s <= SEG; s ++ ) {

			const th = s / SEG * Math.PI * 2;
			P.push( x, cy + Math.sin( th ) * r, Math.cos( th ) * r );
			A.push( ( x - XT ) / L, Math.atan2( Math.sin( th ), Math.abs( Math.cos( th ) ) ) );

		}

		if ( i ) for ( let s = 0; s < SEG; s ++ ) { const a = ( i - 1 ) * ( SEG + 1 ) + s, b = a + SEG + 1; I.push( a, a + 1, b, a + 1, b + 1, b ); }

	} );
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
	g.setAttribute( 'aLv', new THREE.Float32BufferAttribute( A, 2 ) );
	g.setIndex( I );
	g.computeVertexNormals();
	return g;

}

// a lofted wing-like panel between two airfoil sections
const FOIL = [ [ 0, 0 ], [ 0.06, 0.38 ], [ 0.25, 0.5 ], [ 0.6, 0.34 ], [ 1, 0.03 ], [ 1, - 0.03 ], [ 0.6, - 0.18 ], [ 0.25, - 0.32 ], [ 0.06, - 0.26 ] ];
function section( le, chord, thick, cd, td ) { return FOIL.map( ( [ c, t ] ) => le.clone().addScaledVector( cd, c * chord ).addScaledVector( td, t * thick ) ); }
function loft( A, B ) {

	const P = [], I = [], n = A.length;
	for ( const p of A ) P.push( p.x, p.y, p.z );
	for ( const p of B ) P.push( p.x, p.y, p.z );
	for ( let k = 0; k < n; k ++ ) { const a = k, b = ( k + 1 ) % n; I.push( a, b, n + b, a, n + b, n + a ); }
	// end caps
	for ( let k = 1; k + 1 < n; k ++ ) { I.push( 0, k + 1, k ); I.push( n, n + k, n + k + 1 ); }
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
	g.setIndex( I );
	const ng = g.toNonIndexed(); ng.computeVertexNormals();
	return ng;

}

const V = ( x, y, z ) => new THREE.Vector3( x, y, z );
const BACK = V( - 1, 0, 0 ), UP = V( 0, 1, 0 ), SIDE = V( 0, 0, 1 );

function liveryCode( liv ) {

	if ( liv.id === 3 ) return `
				if ( a < - 0.95 ) col = vec3( 0.78, 0.8, 0.82 );`;
	return liv.id === 0 ? `
				if ( a < 0.55 + 0.33 * w + tail * 1.25 + nose * 0.9 ) col = uA;
				if ( a < 0.0 + 0.3 * w + tail * 0.55 + nose * 0.75 ) col = uB;
				if ( a < - 0.78 + 0.22 * w + tail * 0.35 - nose * 0.4 ) col = white;` : liv.id === 1 ? `
				if ( a < 0.4 + 0.33 * w + tail * 1.3 + nose * 0.6 ) col = uA;
				float ts = 0.02 + 0.3 * w + tail * 0.5 + nose * 0.3;
				if ( a < ts && a > ts - 0.2 ) col = white;
				if ( a < - 0.8 + 0.2 * w + tail * 0.4 - nose * 0.3 ) col = white;` : `
				if ( a < 0.48 + 0.33 * w + tail * 1.2 + nose * 0.55 ) col = uA;
				if ( a < 0.12 + 0.3 * w + tail * 0.75 + nose * 0.45 ) col = uB;
				if ( a < - 0.25 + 0.28 * w + tail * 0.45 + nose * 0.25 ) col = uC;
				if ( a < - 0.72 + 0.2 * w + tail * 0.3 - nose * 0.3 ) col = white;`;

}

// the scanned model: one body mesh, each vertex tagged as fuselage (0), fin (1), wing (2), nacelle (3), winglet (4)
function bodyMaterial( liv ) {

	const m = new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.32, metalness: 0.08, side: THREE.DoubleSide } );
	m.onBeforeCompile = s => {

		s.uniforms.uA = { value: liv.a.clone() }; s.uniforms.uB = { value: liv.b.clone() }; s.uniforms.uC = { value: liv.c.clone() };
		s.uniforms.uF = { value: liv.fin.map( c => c.clone() ) };
		s.uniforms.uLime = { value: new THREE.Color( LIME ) };
		s.vertexShader = s.vertexShader.replace( '#include <common>', '#include <common>\nattribute vec2 aLv;\nattribute float aPart;\nvarying vec2 vLv;\nvarying vec3 vLoc;\nflat varying float vPart;' ).replace( '#include <begin_vertex>', '#include <begin_vertex>\nvLv = aLv; vPart = aPart; vLoc = position;' );
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying vec2 vLv;\nvarying vec3 vLoc;\nflat varying float vPart;\nuniform vec3 uA, uB, uC, uLime;\nuniform vec3 uF[ 3 ];' )
			.replace( '#include <color_fragment>', `#include <color_fragment>
			{
				// position round the fuselage from the interpolated local position (smooth bands, no per-vertex noise)
				float xn = clamp( ( vLoc.x + 19.35 ) / 38.7, 0.0, 1.0 );
				float cy = 4.0 + smoothstep( - 9.0, - 19.0, vLoc.x ) * 1.4 - smoothstep( 15.0, 19.3, vLoc.x ) * 0.4;
				float a = vPart > 0.5 && vPart < 1.5 ? vLv.y : atan( vLoc.y - cy, abs( vLoc.z ) );
				float w = sin( xn * 6.0 + 0.8 );
				float tail = smoothstep( 0.30, 0.04, xn ), nose = smoothstep( 0.86, 0.985, xn );
				vec3 white = vec3( 0.92 );
				vec3 col = vec3( 0.8, 0.82, 0.84 );
				if ( vPart < 0.5 ) {
					col = white;
					${ liveryCode( liv ) }
				} else if ( vPart < 1.5 ) col = a > 0.62 ? uF[ 0 ] : a > 0.3 ? uF[ 1 ] : uF[ 2 ];
				else if ( vPart > 2.5 ) col = uLime;
				diffuseColor.rgb *= col;
			}` );

	};

	return m;

}

let scan = null;
// the Sketchfab model, prepared by scripts/models/build-a220.mjs; until it is there the planes are built from shapes
export async function loadA220( url = './models/a220.bin' ) {

	if ( scan ) return scan;
	const buf = await ( await fetch( url ) ).arrayBuffer();
	const hl = new DataView( buf ).getUint32( 0, true );
	const H = JSON.parse( new TextDecoder().decode( new Uint8Array( buf, 4, hl ) ) ), base = 4 + hl;
	const out = {};
	for ( const [ k, e ] of Object.entries( H.parts ) ) {

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( buf, base + e.pos, e.v * 3 ), 3 ) );
		g.setIndex( new THREE.BufferAttribute( e.wide ? new Uint32Array( buf, base + e.idx, e.i ) : new Uint16Array( buf, base + e.idx, e.i ), 1 ) );
		if ( e.part !== undefined ) { g.setAttribute( 'aPart', new THREE.BufferAttribute( new Float32Array( buf, base + e.part, e.v ), 1 ) ); g.setAttribute( 'aLv', new THREE.BufferAttribute( new Float32Array( buf, base + e.lv, e.v * 2 ), 2 ) ); }
		g.computeVertexNormals();
		out[ k ] = g;

	}

	scan = out;
	return scan;

}

function liveryMaterial( liv ) {

	const m = new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.32, metalness: 0.08 } );
	m.onBeforeCompile = s => {

		s.uniforms.uA = { value: liv.a.clone() }; s.uniforms.uB = { value: liv.b.clone() }; s.uniforms.uC = { value: liv.c.clone() };
		s.vertexShader = s.vertexShader.replace( '#include <common>', '#include <common>\nattribute vec2 aLv;\nvarying vec2 vLv;' ).replace( '#include <begin_vertex>', '#include <begin_vertex>\nvLv = aLv;' );
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying vec2 vLv;\nuniform vec3 uA, uB, uC;' )
			.replace( '#include <color_fragment>', `#include <color_fragment>
			{
				float xn = vLv.x, a = vLv.y;
				float w = sin( xn * 6.0 + 0.8 );
				float tail = smoothstep( 0.30, 0.04, xn ), nose = smoothstep( 0.86, 0.985, xn );
				vec3 white = vec3( 0.92 );
				vec3 col = white;
				${ liv.id === 0 ? `
				if ( a < 0.55 + 0.33 * w + tail * 1.25 + nose * 0.9 ) col = uA;
				if ( a < 0.0 + 0.3 * w + tail * 0.55 + nose * 0.75 ) col = uB;
				if ( a < - 0.78 + 0.22 * w + tail * 0.35 - nose * 0.4 ) col = white;` : liv.id === 1 ? `
				if ( a < 0.4 + 0.33 * w + tail * 1.3 + nose * 0.6 ) col = uA;
				float ts = 0.02 + 0.3 * w + tail * 0.5 + nose * 0.3;
				if ( a < ts && a > ts - 0.2 ) col = white;
				if ( a < - 0.8 + 0.2 * w + tail * 0.4 - nose * 0.3 ) col = white;` : `
				if ( a < 0.48 + 0.33 * w + tail * 1.2 + nose * 0.55 ) col = uA;
				if ( a < 0.12 + 0.3 * w + tail * 0.75 + nose * 0.45 ) col = uB;
				if ( a < - 0.25 + 0.28 * w + tail * 0.45 + nose * 0.25 ) col = uC;
				if ( a < - 0.72 + 0.2 * w + tail * 0.3 - nose * 0.3 ) col = white;` }
				// cabin windows, the cockpit glazing
				float xm = xn * ${ L.toFixed( 1 ) };
				if ( abs( a - 0.42 ) < 0.075 && xn > 0.14 && xn < 0.84 && fract( xm / 0.56 ) < 0.42 ) col = vec3( 0.035 );
				if ( xn > 0.935 && xn < 0.975 && a > 0.32 && a < 0.78 && fract( xm / 0.62 ) < 0.85 ) col = vec3( 0.03 );
				diffuseColor.rgb *= col;
			}` );

	};

	return m;

}

function finMaterial( liv ) {

	const m = new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.32, metalness: 0.08 } );
	m.onBeforeCompile = s => {

		s.uniforms.uF = { value: liv.fin.map( c => c.clone() ) };
		s.vertexShader = s.vertexShader.replace( '#include <common>', '#include <common>\nvarying float vH;' ).replace( '#include <begin_vertex>', '#include <begin_vertex>\nvH = ( position.y - 5.6 ) / 5.9;' );
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying float vH;\nuniform vec3 uF[ 3 ];' )
			.replace( '#include <color_fragment>', `#include <color_fragment>
				diffuseColor.rgb *= vH > 0.62 ? uF[ 0 ] : vH > 0.3 ? uF[ 1 ] : uF[ 2 ];` );

	};

	return m;

}

const shared = {};
function sharedParts() {

	if ( shared.fus ) return shared;
	shared.fus = fuselage();
	const wing = s => { const r = V( 3.4, 2.75, 1.5 * s ), t = V( 3.4 - 15.8 * Math.tan( 0.454 ), 2.75 + 15.8 * 0.0875, 17.3 * s ); return loft( section( r, 6.6, 0.75, BACK, UP ), section( t, 1.6, 0.22, BACK, UP ) ); };
	shared.wing = mergeGeometries( [ wing( 1 ), wing( - 1 ) ] );
	const winglet = s => loft( section( V( - 4.35, 4.1, 17.35 * s ), 1.55, 0.1, BACK, SIDE ), section( V( - 6.0, 6.3, 17.95 * s ), 0.7, 0.06, BACK, SIDE ) );
	shared.winglet = mergeGeometries( [ winglet( 1 ), winglet( - 1 ) ] );
	const stab = s => loft( section( V( - 13.9, 4.8, 0.5 * s ), 4.2, 0.4, BACK, UP ), section( V( - 17.4, 5.2, 6.2 * s ), 1.6, 0.12, BACK, UP ) );
	shared.stab = mergeGeometries( [ stab( 1 ), stab( - 1 ) ] );
	shared.fin = loft( section( V( - 11.6, 5.4, 0 ), 7.2, 0.55, BACK, SIDE ), section( V( - 16.1, 11.5, 0 ), 2.8, 0.18, BACK, SIDE ) );
	// engines: nacelle, dark fan face, spinner, pylon
	const prof = [ [ 0.02, 1.7 ], [ 0.25, 1.9 ], [ 0.55, 2.4 ], [ 0.85, 3.0 ], [ 1.1, 4.4 ], [ 1.13, 5.6 ], [ 1.07, 6.25 ], [ 0.97, 6.4 ] ].map( ( [ r, x ] ) => new THREE.Vector2( r, x ) );
	const nac = new THREE.LatheGeometry( prof, 32 ).rotateZ( - Math.PI / 2 );
	const fan = new THREE.CircleGeometry( 0.98, 32 ).rotateY( Math.PI / 2 ).translate( 6.2, 0, 0 );
	const spin = new THREE.ConeGeometry( 0.28, 0.55, 16 ).rotateZ( - Math.PI / 2 ).translate( 6.35, 0, 0 );
	const pyl = new THREE.BoxGeometry( 4.4, 0.9, 0.32 ).translate( 2.9, 1.25, 0 );
	const eng = ( g, s ) => g.clone().translate( 0, 1.85, 5.7 * s );
	shared.nac = mergeGeometries( [ eng( nac, 1 ), eng( nac, - 1 ) ] );
	shared.pyl = mergeGeometries( [ eng( pyl, 1 ), eng( pyl, - 1 ) ] );
	shared.fan = mergeGeometries( [ eng( fan, 1 ), eng( fan, - 1 ) ] );
	shared.spin = mergeGeometries( [ eng( spin, 1 ), eng( spin, - 1 ) ] );
	// landing gear
	const strut = ( x, z, y0, y1, r ) => new THREE.CylinderGeometry( r, r, y1 - y0, 10 ).translate( x, ( y0 + y1 ) / 2, z );
	const wheel = ( x, y, z, r, w ) => new THREE.CylinderGeometry( r, r, w, 20 ).rotateX( Math.PI / 2 ).translate( x, y, z );
	shared.strut = mergeGeometries( [ strut( 14.8, 0, 0.4, 2.3, 0.09 ), strut( - 1.2, 3.35, 0.6, 2.9, 0.14 ), strut( - 1.2, - 3.35, 0.6, 2.9, 0.14 ) ].map( g => g.toNonIndexed() ) );
	shared.wheels = mergeGeometries( [ wheel( 14.8, 0.37, 0.24, 0.37, 0.24 ), wheel( 14.8, 0.37, - 0.24, 0.37, 0.24 ), ...[ 1, - 1 ].flatMap( s => [ wheel( - 1.2, 0.6, s * 3.0, 0.6, 0.36 ), wheel( - 1.2, 0.6, s * 3.7, 0.6, 0.36 ) ] ) ].map( g => g.toNonIndexed() ) );
	shared.mats = {
		grey: new THREE.MeshStandardMaterial( { color: 0xd4d8dc, roughness: 0.4, metalness: 0.15 } ),
		lime: new THREE.MeshStandardMaterial( { color: LIME, roughness: 0.35, metalness: 0.05 } ),
		dark: new THREE.MeshStandardMaterial( { color: 0x1c1d20, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide } ),
		metal: new THREE.MeshStandardMaterial( { color: 0xb8bcc0, roughness: 0.25, metalness: 0.8 } ),
		tyre: new THREE.MeshStandardMaterial( { color: 0x151515, roughness: 0.9 } ),
		glass: new THREE.MeshStandardMaterial( { color: 0x0a0c10, roughness: 0.15, metalness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2 } ),
		trim: new THREE.MeshStandardMaterial( { color: 0x6c7076, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2 } ),
	};
	shared.mats.lime.side = THREE.DoubleSide;
	return shared;

}

export function buildA220( liv ) {

	if ( scan ) {

		const M = sharedParts().mats, g = new THREE.Group();
		const add = ( geo, mat, solid = true ) => { const m = new THREE.Mesh( geo, mat ); m.userData.solid = solid; g.add( m ); return m; };
		add( scan.body, bodyMaterial( liv ) );
		if ( scan.engine ) add( scan.engine, M.dark );
		if ( scan.gear ) add( scan.gear, M.metal );
		if ( scan.tyre ) add( scan.tyre, M.tyre );
		if ( scan.glass ) add( scan.glass, M.glass, false );
		return g;

	}

	const S = sharedParts(), M = S.mats;
	const g = new THREE.Group();
	const add = ( geo, mat, solid = true ) => { const m = new THREE.Mesh( geo, mat ); m.userData.solid = solid; g.add( m ); return m; };
	add( S.fus, liveryMaterial( liv ) );
	add( S.fin, finMaterial( liv ) );
	add( S.wing, M.grey );
	add( S.winglet, M.lime );
	add( S.stab, M.grey );
	add( S.nac, M.lime );
	add( S.pyl, M.grey );
	add( S.fan, M.dark, false );
	add( S.spin, M.metal, false );
	add( S.strut, M.metal );
	add( S.wheels, M.tyre );
	return g;

}
