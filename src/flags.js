import * as THREE from 'three';
import { Batch, item } from './knock.js';

// Flag poles for the circuits (src/raceway.js, src/tabasalu.js). A flag is a code:
//   ee, tln (Tallinn: three blue and three white bars, blue on top), harku (Harku vald: white over blue, the parish arms in the
//   middle of the white bar: a blue shield quartered by a silver cross, a silver eight-pointed star in the first quarter),
//   lv, lt, fi, se, dk, no, pl, and t0..t9: the game's own racing teams (TEAMS). The teams are invented for the game, names and
//   marks alike (Martin, 5 Dec 2026: no car makers' logos; made-up teams instead).
// All flags of a site are one mesh: one atlas, the cloth waves in the vertex shader.

export const TEAMS = [
	{ name: 'PAEKIVI RACING', a: '#f26a1b', b: '#1d1f24', mark: 'chevron' },
	{ name: 'PÕHJATÄHT RALLY', a: '#0b2a6f', b: '#ffd21e', mark: 'star' },
	{ name: 'KANALI MOTORSPORT', a: '#c8102e', b: '#ffffff', mark: 'bars' },
	{ name: 'HUNDIULG RT', a: '#2b2d31', b: '#9be22d', mark: 'fang' },
	{ name: 'MERIKOTKAS RACING', a: '#0f6f8a', b: '#f3f3ef', mark: 'wing' },
	{ name: 'TUULISPASK', a: '#6a2bb0', b: '#ffffff', mark: 'swirl' },
	{ name: 'RAUDROHI MOTORSPORT', a: '#1f7a3a', b: '#f2e641', mark: 'chevron' },
	{ name: 'VIRMALISED RALLY', a: '#101a3a', b: '#35e0c2', mark: 'wave' },
	{ name: 'SUUR TÕLL RACING', a: '#e6e6e0', b: '#c8102e', mark: 'bars' },
	{ name: 'KADAKAS SPORT', a: '#f2c200', b: '#16181c', mark: 'star' },
];

const CODES = [ 'ee', 'tln', 'harku', 'lv', 'lt', 'fi', 'se', 'dk', 'no', 'pl', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9' ];
const COLS = 4, ROWS = 5, CW = 264, CHH = 168; // 11 : 7 cells

function star( x, cx, cy, r, n, col ) {

	x.fillStyle = col; x.beginPath();
	for ( let i = 0; i < n * 2; i ++ ) { const a = - Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r * 0.45 : r; x.lineTo( cx + Math.cos( a ) * q, cy + Math.sin( a ) * q ); }
	x.closePath(); x.fill();

}

// a team's own mark, drawn in a box of side s around ( cx, cy )
export function teamMark( x, t, cx, cy, s ) {

	x.save(); x.translate( cx, cy ); x.fillStyle = t.b; x.strokeStyle = t.b; x.lineWidth = s * 0.13; x.lineJoin = 'miter';
	if ( t.mark === 'chevron' ) for ( const o of [ - 0.2, 0.12 ] ) { x.beginPath(); x.moveTo( - s * 0.38, s * ( o + 0.2 ) ); x.lineTo( 0, s * ( o - 0.14 ) ); x.lineTo( s * 0.38, s * ( o + 0.2 ) ); x.stroke(); }
	else if ( t.mark === 'star' ) star( x, 0, 0, s * 0.42, 8, t.b );
	else if ( t.mark === 'bars' ) for ( let i = - 1; i <= 1; i ++ ) { x.save(); x.transform( 1, 0, - 0.45, 1, 0, 0 ); x.fillRect( i * s * 0.26 - s * 0.08, - s * 0.36, s * 0.16, s * 0.72 ); x.restore(); }
	else if ( t.mark === 'fang' ) { x.beginPath(); x.moveTo( - s * 0.4, - s * 0.3 ); x.lineTo( - s * 0.12, s * 0.36 ); x.lineTo( 0, - s * 0.08 ); x.lineTo( s * 0.12, s * 0.36 ); x.lineTo( s * 0.4, - s * 0.3 ); x.lineTo( 0, - s * 0.36 ); x.closePath(); x.fill(); }
	else if ( t.mark === 'wing' ) for ( let i = 0; i < 3; i ++ ) { x.beginPath(); x.moveTo( - s * 0.42, s * ( - 0.3 + i * 0.26 ) ); x.quadraticCurveTo( 0, s * ( - 0.42 + i * 0.26 ), s * ( 0.42 - i * 0.14 ), s * ( - 0.1 + i * 0.2 ) ); x.stroke(); }
	else if ( t.mark === 'swirl' ) { x.beginPath(); for ( let a = 0; a < 11; a += 0.2 ) { const r = s * 0.04 * a; x.lineTo( Math.cos( a ) * r, Math.sin( a ) * r ); } x.stroke(); }
	else { x.beginPath(); for ( let i = 0; i <= 20; i ++ ) x.lineTo( - s * 0.42 + i * s * 0.042, Math.sin( i * 0.75 ) * s * 0.2 ); x.stroke(); x.beginPath(); for ( let i = 0; i <= 20; i ++ ) x.lineTo( - s * 0.42 + i * s * 0.042, s * 0.24 + Math.sin( i * 0.75 + 1 ) * s * 0.12 ); x.stroke(); }
	x.restore();

}

function draw( x, code, w, h ) {

	const bars = ( ...c ) => c.forEach( ( col, i ) => { x.fillStyle = col; x.fillRect( 0, Math.round( i * h / c.length ), w, Math.ceil( h / c.length ) ); } );
	// a Nordic cross: field, cross, an inner cross (Norway); units of 1/16 of the height
	const cross = ( field, col, inner ) => {

		const u = h / 16; x.fillStyle = field; x.fillRect( 0, 0, w, h );
		const band = ( t, c ) => { x.fillStyle = c; x.fillRect( 0, h / 2 - t * u / 2, w, t * u ); x.fillRect( 6 * u + ( 4 - t ) * u / 2 - u * 0.5, 0, t * u, h ); };
		band( inner ? 4 : 3.2, col ); if ( inner ) band( 2, inner );

	};

	if ( code === 'ee' ) bars( '#0072ce', '#000000', '#ffffff' );
	else if ( code === 'tln' ) bars( '#0061a8', '#ffffff', '#0061a8', '#ffffff', '#0061a8', '#ffffff' );
	else if ( code === 'lv' ) { x.fillStyle = '#9d2235'; x.fillRect( 0, 0, w, h ); x.fillStyle = '#ffffff'; x.fillRect( 0, h * 0.4, w, h * 0.2 ); }
	else if ( code === 'lt' ) bars( '#fdb913', '#006a44', '#c1272d' );
	else if ( code === 'pl' ) bars( '#ffffff', '#dc143c' );
	else if ( code === 'fi' ) cross( '#ffffff', '#002f6c' );
	else if ( code === 'se' ) cross( '#006aa7', '#fecc02' );
	else if ( code === 'dk' ) cross( '#c8102e', '#ffffff' );
	else if ( code === 'no' ) cross( '#ba0c2f', '#ffffff', '#00205b' );
	else if ( code === 'harku' ) {

		bars( '#ffffff', '#005eb8' );
		// the arms in the middle of the white bar
		const sw = h * 0.3, sh = h * 0.38, cx = w / 2, top = h * 0.06;
		x.save(); x.beginPath(); x.moveTo( cx - sw / 2, top ); x.lineTo( cx + sw / 2, top ); x.lineTo( cx + sw / 2, top + sh * 0.55 ); x.quadraticCurveTo( cx + sw / 2, top + sh * 0.9, cx, top + sh ); x.quadraticCurveTo( cx - sw / 2, top + sh * 0.9, cx - sw / 2, top + sh * 0.55 ); x.closePath();
		x.fillStyle = '#005eb8'; x.fill(); x.clip();
		x.fillStyle = '#e9edf2'; x.fillRect( cx - sw * 0.09, top, sw * 0.18, sh ); x.fillRect( cx - sw / 2, top + sh * 0.4 - sw * 0.09, sw, sw * 0.18 );
		star( x, cx - sw * 0.28, top + sh * 0.17, sw * 0.14, 8, '#e9edf2' );
		x.restore();

	} else {

		const t = TEAMS[ + code.slice( 1 ) ];
		x.fillStyle = t.a; x.fillRect( 0, 0, w, h );
		x.fillStyle = t.b; x.fillRect( 0, h * 0.8, w, h * 0.05 ); x.fillRect( 0, h * 0.15, w, h * 0.05 );
		teamMark( x, t, w * 0.5, h * 0.44, h * 0.44 );
		x.font = `bold ${ Math.round( h * 0.115 ) }px Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( t.name, w / 2, h * 0.905, w * 0.94 );

	}

}

let ATLAS = null;
export function flagAtlas() {

	if ( ATLAS ) return ATLAS;
	const c = document.createElement( 'canvas' ); c.width = COLS * CW; c.height = ROWS * CHH;
	const x = c.getContext( '2d' );
	CODES.forEach( ( code, i ) => { x.save(); x.translate( ( i % COLS ) * CW, Math.floor( i / COLS ) * CHH ); x.beginPath(); x.rect( 0, 0, CW, CHH ); x.clip(); draw( x, code, CW, CHH ); x.restore(); } );
	ATLAS = new THREE.CanvasTexture( c ); ATLAS.colorSpace = THREE.SRGBColorSpace; ATLAS.anisotropy = 4;
	return ATLAS;

}

const TIME = { value: 0 };
let CLOTH = null, POLE = null;
const WIND = 0.9; // the cloth streams this way (radians from +z towards +x): a south-westerly, as most days in Tallinn

// list: [ { x, y, z, code, h } ] (y: the ground; h: pole height, 7 m by default). Returns { group, items }: one knock-down item
// (src/knock.js) a flag, in the order of the list; the caller gives each its post.
export function buildFlags( list ) {

	if ( ! list.length ) return null;
	clothMat();
	POLE = POLE || new THREE.MeshStandardMaterial( { color: 0xd9dbde, roughness: 0.45, metalness: 0.5 } );
	return flagsOf( list );

}

function clothMat() {

	CLOTH = CLOTH || ( () => {

		const m = new THREE.MeshLambertMaterial( { map: flagAtlas(), side: THREE.DoubleSide } );
		m.onBeforeCompile = s => {

			s.uniforms.uFlagT = TIME;
			s.vertexShader = 'attribute vec2 fl;\nuniform float uFlagT;\n' + s.vertexShader.replace( '#include <begin_vertex>', `#include <begin_vertex>
				float fw = sin( fl.x * 6.5 - uFlagT * 5.2 + fl.y ) * 0.13 + sin( fl.x * 13.0 - uFlagT * 8.1 + fl.y * 1.7 ) * 0.05;
				transformed.x += ${ Math.cos( WIND ).toFixed( 4 ) } * fw * fl.x; transformed.z -= ${ Math.sin( WIND ).toFixed( 4 ) } * fw * fl.x;
				transformed.y += ( sin( fl.x * 4.0 - uFlagT * 3.1 + fl.y ) * 0.05 - fl.x * 0.14 ) * fl.x;` );

		};
		return m;

	} )();
	return CLOTH;

}

function flagsOf( list ) {

	const cloth = new Batch(), poles = new Batch(), items = [], sx = Math.sin( WIND ), cz = Math.cos( WIND );
	for ( const f of list ) {

		const H = f.h || 7, i = Math.max( 0, CODES.indexOf( f.code ) ), W = 1.65, T = 1.05, N = 10, it = item( f.x, f.y, f.z ); items.push( it );
		const g = new THREE.PlaneGeometry( W, T, N, 1 ), uv = g.attributes.uv, p = g.attributes.position, fl = new Float32Array( p.count * 2 ), ph = ( f.x * 0.37 + f.z * 0.91 ) % 6.28;
		for ( let k = 0; k < p.count; k ++ ) {

			const u = uv.getX( k ), v = uv.getY( k );
			uv.setXY( k, ( i % COLS + 0.004 + u * 0.992 ) / COLS, 1 - ( Math.floor( i / COLS ) + 1 - 0.006 - v * 0.988 ) / ROWS );
			fl[ k * 2 ] = u; fl[ k * 2 + 1 ] = ph;
			const along = u * W, up = ( v - 0.5 ) * T;
			p.setXYZ( k, f.x + sx * ( along + 0.06 ), f.y + H - 0.12 - T / 2 + up, f.z + cz * ( along + 0.06 ) );

		}

		g.setAttribute( 'fl', new THREE.BufferAttribute( fl, 2 ) ); g.computeVertexNormals();
		cloth.add( g, it );
		const pole = new THREE.CylinderGeometry( 0.035, 0.055, H, 6 ); pole.translate( f.x, f.y + H / 2, f.z ); poles.add( pole, it );
		const knob = new THREE.SphereGeometry( 0.07, 6, 4 ); knob.translate( f.x, f.y + H + 0.04, f.z ); poles.add( knob, it );

	}

	const grp = new THREE.Group();
	const c = cloth.mesh( CLOTH ); c.userData.sh = 1;
	const q = poles.mesh( POLE ); q.castShadow = true; q.userData.sh = 1;
	grp.add( c, q );
	return { group: grp, items };

}

export function tickFlags( dt ) { TIME.value += dt; }

// Flags on street lamps (src/raceway.js, scripts/street/build-streetkit.py): list [ { x, y, z, yaw, code } ], ( x, z ) the lamp's
// pole, y its foot, yaw the way the lamp's arm points (over the road). As Tallinn hangs them (Martin's picture, 10 Dec 2026): a
// grey clamp round the pole at 4.2 m with two short sockets, one each way along the street, and in each a wooden staff rising at
// 45 degrees; a small flag (0.95 x 0.6 m) hangs from each staff, its hoist along the top of the staff (the top stripe at the
// tip), the fly falling straight down and stirring in the wind. One knock-down item a lamp: both flags go down with it.
let WOOD = null;
export function buildLampFlags( list ) {

	if ( ! list.length ) return null;
	clothMat();
	const HOLD = POLE || ( POLE = new THREE.MeshStandardMaterial( { color: 0xd9dbde, roughness: 0.45, metalness: 0.5 } ) );
	WOOD = WOOD || new THREE.MeshStandardMaterial( { color: 0xc9a77a, roughness: 0.8, metalness: 0 } );
	const cloth = new Batch(), holders = new Batch(), staffs = new Batch(), items = [];
	const Wf = 0.95, Tf = 0.6, NU = 6, NV = 2, H0 = 4.2, R0 = 0.11, SOCK = 0.22, STAFF = 1.05, C = Math.SQRT1_2;
	const rod = ( r, a, b, batch, it ) => { const g = new THREE.CylinderGeometry( r, r, a.distanceTo( b ), 6 ); g.applyQuaternion( new THREE.Quaternion().setFromUnitVectors( new THREE.Vector3( 0, 1, 0 ), b.clone().sub( a ).normalize() ) ); g.translate( ( a.x + b.x ) / 2, ( a.y + b.y ) / 2, ( a.z + b.z ) / 2 ); batch.add( g, it ); };
	for ( const f of list ) {

		const i = Math.max( 0, CODES.indexOf( f.code ) ), it = item( f.x, f.y, f.z ); items.push( it );
		const rx = Math.cos( f.yaw ), rz = - Math.sin( f.yaw ); // along the street
		const clamp = new THREE.CylinderGeometry( R0, R0, 0.12, 10 ); clamp.translate( f.x, f.y + H0, f.z ); holders.add( clamp, it );
		for ( const sd of [ 1, - 1 ] ) {

			const ux = rx * sd, uz = rz * sd, P = ( s, dy = 0 ) => new THREE.Vector3( f.x + ux * ( R0 + s * C ), f.y + H0 + s * C + dy, f.z + uz * ( R0 + s * C ) );
			rod( 0.028, P( - 0.06 ), P( SOCK ), holders, it ); // the socket
			rod( 0.014, P( SOCK - 0.05 ), P( SOCK + STAFF ), staffs, it ); // the staff
			const ph = ( f.x * 0.37 + f.z * 0.91 + sd ) % 6.28, pos = [], uvs = [], fl = [], idx = [];
			for ( let b = 0; b <= NV; b ++ ) for ( let a = 0; a <= NU; a ++ ) {

				const u = a / NU, v = b / NV, s = SOCK + STAFF - 0.04 - ( 1 - v ) * Tf, q = P( s );
				// the fly falls straight down from the hoist, a little away from the pole
				pos.push( q.x + ux * u * 0.12, q.y - u * Wf, q.z + uz * u * 0.12 );
				uvs.push( ( i % COLS + 0.004 + u * 0.992 ) / COLS, 1 - ( Math.floor( i / COLS ) + 1 - 0.006 - v * 0.988 ) / ROWS );
				fl.push( u * 0.8, ph );

			}

			for ( let b = 0; b < NV; b ++ ) for ( let a = 0; a < NU; a ++ ) { const k = b * ( NU + 1 ) + a; idx.push( k, k + 1, k + NU + 2, k, k + NU + 2, k + NU + 1 ); }
			const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uvs, 2 ) );
			g.setAttribute( 'fl', new THREE.Float32BufferAttribute( fl, 2 ) ); g.setIndex( idx ); g.computeVertexNormals();
			cloth.add( g, it );

		}

	}

	const grp = new THREE.Group();
	const c = cloth.mesh( CLOTH ); c.userData.sh = 1;
	const q = holders.mesh( HOLD ); q.castShadow = true; q.userData.sh = 1;
	const w = staffs.mesh( WOOD ); w.castShadow = true; w.userData.sh = 1;
	grp.add( c, q, w );
	return { group: grp, items };

}
