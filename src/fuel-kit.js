import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Every fuel station but the hand-built one at Kristiine (src/fuel-kristiine.js) is put together here, to the same standard:
// a fascia in the chain's colours with its band and line, the name in plain type, a ribbed roof sheet on top, white trays and
// lamps underneath, pump islands with rounded ends, steel hoops, columns in the chain's colour, pumps, a pay terminal and bins,
// cast concrete bays on the ground and the chain's own price pylon. The roof's outline is the map's (any shape); the islands
// follow the roof's rectangle and the way the cars drive under it (`lane`, scripts/ground/fuel.py).
// The chains' looks were read off photos of their Estonian stations (Dec 2026): Circle K red with a white line and an orange
// band; Neste blue with a green band and green columns; Alexela light blue with white letters and blue columns; Olerex yellow
// with a red line, black letters and yellow columns; Terminal teal on white; Krooning green; Premium 7 green over a red band;
// Jetoil red. Names are plain lettering, never the chains' logos.

const hex = c => '#' + c.toString( 16 ).padStart( 6, '0' );
// fuels on a pylon: [ name, price, tile colour, tile ink ]
const F95 = [ '95', '1.629', '#2c9a48', '#ffffff' ], F98 = [ '98', '1.679', '#2c9a48', '#ffffff' ], FD = [ 'D', '1.489', '#17181b', '#ffffff' ], FLPG = [ 'LPG', '0.799', '#1c6fb8', '#ffffff' ], FCNG = [ 'CNG', '1.449', '#1c8a8a', '#ffffff' ];
export const STYLES = [
	{ re: /circle\s*k/i, name: 'CIRCLE K', fascia: 0xd3211c, line: 0xf3f2ee, band: 0xf28a1e, ink: '#ffffff', col: 0xc6c9cc, round: 1, corner: 0xf28a1e, hoop: 0xb4b8bc, bin: 0xd3211c,
		pylon: { body: 0xd3211c, cap: 0xd3211c, trim: 0xf28a1e, ink: '#ffffff', digit: '#ff4a2e', fuels: [ [ '95', '1.709', '#2c9a48', '#ffffff' ], [ 'D', '1.559', '#17181b', '#ffffff' ] ], panel: [ '#f5a31c', 'miles' ] }, sign: 0xd3211c },
	{ re: /neste/i, name: 'NESTE', fascia: 0x0f3f9e, line: null, band: 0x62b22f, ink: '#ffffff', col: 0x62b22f, round: 0, hoop: 0x0f3f9e, bin: 0x0f3f9e,
		pylon: { body: 0x0f3f9e, cap: 0x62b22f, trim: 0xf3f2ee, ink: '#ffffff', digit: '#ffe14a', fuels: [ F95, F98, FD ] }, sign: 0x0f3f9e },
	{ re: /alexela/i, name: 'ALEXELA', fascia: 0x1b8ad3, line: 0xf3f2ee, band: null, ink: '#ffffff', col: 0x1b8ad3, round: 0, hoop: 0xb4b8bc, bin: 0x1b8ad3,
		pylon: { body: 0x1b8ad3, cap: 0x1b8ad3, trim: 0xf3f2ee, ink: '#ffffff', digit: '#ffffff', fuels: [ F95, F98, FD, FLPG ], slim: 1 }, sign: 0x1b8ad3 },
	{ re: /olerex/i, name: 'OLEREX', fascia: 0xfdd000, line: null, band: 0xd3211c, thin: 1, ink: '#1d1d1b', col: 0xfdd000, round: 0, hoop: 0xfdd000, bin: 0x2b2d31,
		pylon: { body: 0xfdd000, cap: 0xfdd000, trim: 0xd3211c, ink: '#1d1d1b', digit: '#ffe14a', fuels: [ F95, F98, FD ] }, sign: 0xfdd000 },
	{ re: /terminal/i, name: 'Terminal', fascia: 0x12a19d, line: null, band: 0xf3f2ee, ink: '#ffffff', col: 0xf3f2ee, round: 0, hoop: 0x12a19d, bin: 0x12a19d,
		pylon: { body: 0x12a19d, cap: 0xfdd000, trim: 0xf3f2ee, ink: '#12706e', digit: '#58e06a', fuels: [ F95, F98, FD ] }, sign: 0x12a19d },
	{ re: /krooning/i, name: 'KROONING', fascia: 0x0a9a49, line: null, band: null, ink: '#ffffff', col: 0x0a9a49, round: 0, hoop: 0xf3f2ee, bin: 0x0a9a49, corner: 0xfcb927, cornerOne: 1,
		pylon: { body: 0x0a9a49, cap: 0x0a9a49, trim: 0xfcb927, ink: '#ffffff', digit: '#ff4a2e', fuels: [ F95, F98, FD ] }, sign: 0x0a9a49 },
	{ re: /premium\s*7/i, name: 'Premium 7', fascia: 0x108a3e, line: null, band: 0xd3202a, ink: '#ffffff', col: 0xf3f2ee, round: 0, hoop: 0xd3202a, bin: 0x108a3e,
		pylon: { body: 0x108a3e, cap: 0x108a3e, trim: 0xd3202a, ink: '#ffffff', digit: '#ff4a2e', fuels: [ F95, FD ] }, sign: 0x108a3e },
	{ re: /jetoil/i, name: 'JETOIL', fascia: 0xd70f0f, line: null, band: 0xf3f2ee, ink: '#ffffff', col: 0xf3f2ee, round: 0, hoop: 0xd70f0f, bin: 0xd70f0f,
		pylon: { body: 0xd70f0f, cap: 0xd70f0f, trim: 0xf3f2ee, ink: '#ffffff', digit: '#ffe14a', fuels: [ F95, FD ] }, sign: 0xd70f0f },
	{ re: /eesti gaas|elenger/i, name: 'EESTI GAAS', fascia: 0x009de0, line: null, band: 0xf3f2ee, ink: '#ffffff', col: 0xf3f2ee, round: 0, hoop: 0x009de0, bin: 0x009de0,
		pylon: { body: 0x009de0, cap: 0x009de0, trim: 0xf3f2ee, ink: '#ffffff', digit: '#ffffff', fuels: [ FCNG ] }, sign: 0x009de0 },
];
const PLAIN = { name: '', fascia: 0xe9e8e3, line: null, band: 0x2b2d31, thin: 1, ink: '#2b2d31', col: 0xe8e8e4, round: 0, hoop: 0xf2c200, bin: 0x2b2d31,
	pylon: { body: 0x2b2d31, cap: 0xe9e8e3, trim: 0xe9e8e3, ink: '#2b2d31', digit: '#ffe14a', fuels: [ F95, F98, FD ] }, sign: 0x2b2d31 };
export const styleOf = n => STYLES.find( s => s.re.test( n || '' ) ) || PLAIN;

const TEX = {};
function canvasTex( key, w, h, draw, repeat ) {

	if ( TEX[ key ] ) return TEX[ key ];
	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	return TEX[ key ] = t;

}

const textW = str => Math.max( 128, str.length * 44 );
const text = ( str, colour ) => canvasTex( 't' + str + colour, textW( str ), 64, ( g, w ) => { g.fillStyle = colour; g.font = '700 48px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( str, w / 2, 35, w - 10 ); } );
const ribbed = () => canvasTex( 'rib', 64, 64, ( g ) => { g.fillStyle = '#b3b6b8'; g.fillRect( 0, 0, 64, 64 ); for ( let x = 0; x < 64; x += 8 ) { g.fillStyle = '#979b9e'; g.fillRect( x, 0, 2, 64 ); g.fillStyle = '#c9cbcd'; g.fillRect( x + 2, 0, 1, 64 ); } }, true );
const trays = () => canvasTex( 'tray', 64, 64, ( g ) => { g.fillStyle = '#eceae4'; g.fillRect( 0, 0, 64, 64 ); g.fillStyle = '#c9c7c0'; g.fillRect( 0, 0, 64, 2 ); g.fillRect( 0, 0, 1, 64 ); }, true );
const number = n => canvasTex( 'n' + n, 64, 64, ( g ) => { g.fillStyle = '#f4f4f1'; g.fillRect( 0, 0, 64, 64 ); g.strokeStyle = '#23262b'; g.lineWidth = 5; g.strokeRect( 3, 3, 58, 58 ); g.fillStyle = '#23262b'; g.font = '700 44px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( String( n ), 32, 35 ); } );
// a pylon's price board: a row for each fuel (tile and lit figures), and the chain's panel under them when it has one
const board = ( st, auto ) => canvasTex( 'b' + st.name + ( auto ? 'a' : '' ), 256, 512, ( g ) => {

	const P = st.pylon, rows = P.fuels.length + ( P.panel ? 1.3 : 0 ) + ( auto ? 0.7 : 0 ), rh = Math.min( 124, 500 / rows );
	g.fillStyle = hex( P.body ); g.fillRect( 0, 0, 256, 512 );
	let y = 8;
	for ( const [ n, p, tile, ink ] of P.fuels ) {

		g.fillStyle = '#15161a'; g.fillRect( 10, y, 236, rh - 10 );
		g.fillStyle = tile; g.fillRect( 18, y + 8, 74, rh - 26 ); g.strokeStyle = '#f3f2ee'; g.lineWidth = 2; g.strokeRect( 18, y + 8, 74, rh - 26 );
		g.fillStyle = ink; g.font = `700 ${n.length > 2 ? 30 : 46}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( n, 55, y + rh / 2 - 4 );
		g.fillStyle = '#1d0806'; g.fillRect( 102, y + 12, 136, rh - 34 );
		g.fillStyle = P.digit; g.font = '700 54px "Courier New", monospace'; g.fillText( p, 170, y + rh / 2 - 3, 126 );
		y += rh;

	}

	if ( P.panel ) { g.fillStyle = P.panel[ 0 ]; g.fillRect( 16, y + 4, 224, rh * 1.3 - 16 ); g.fillStyle = '#ffffff'; g.font = 'italic 700 54px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( P.panel[ 1 ], 128, y + rh * 0.65 ); y += rh * 1.3; }
	if ( auto ) { g.fillStyle = '#f3f2ee'; g.fillRect( 16, y + 4, 224, rh * 0.7 - 14 ); g.fillStyle = '#17181b'; g.font = '700 34px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( '24 H  AUTOMAAT', 128, y + rh * 0.35, 210 ); }

} );
// the pay terminal's face: a screen, a card slot, a key pad
const terminal = () => canvasTex( 'term', 64, 128, ( g ) => { g.fillStyle = '#2b2d31'; g.fillRect( 0, 0, 64, 128 ); g.fillStyle = '#9fd0ea'; g.fillRect( 8, 10, 48, 34 ); g.fillStyle = '#f28a1e'; g.fillRect( 8, 52, 48, 7 ); g.fillStyle = '#c9cbcd'; for ( let j = 0; j < 4; j ++ ) for ( let i = 0; i < 3; i ++ ) g.fillRect( 12 + i * 15, 68 + j * 12, 11, 8 ); } );

const M = {};
const std = ( key, o ) => M[ key ] ||= new THREE.MeshStandardMaterial( o );
const basic = ( key, o ) => M[ key ] ||= new THREE.MeshBasicMaterial( o );
// a sheet colour: bright colours carry a little light of their own (under the noon sun and the tone curve plain red came out maroon)
export const paint = c => std( 'c' + c, { color: c, roughness: 0.45, emissive: c, emissiveIntensity: ( c >> 16 ) > 0xa0 || ( ( c >> 8 ) & 255 ) > 0x80 ? 0.24 : 0.3 } );
export const lettering = ( str, colour ) => basic( 'L' + str + colour, { map: text( str, colour ), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide } );
export const letterAspect = str => 64 / textW( str );

const inPoly = ( O, x, z ) => { let c = false; for ( let i = 0, j = O.length - 1; i < O.length; j = i ++ ) if ( ( O[ i ][ 1 ] > z ) !== ( O[ j ][ 1 ] > z ) && x < ( O[ j ][ 0 ] - O[ i ][ 0 ] ) * ( z - O[ i ][ 1 ] ) / ( O[ j ][ 1 ] - O[ i ][ 1 ] ) + O[ i ][ 0 ] ) c = ! c; return c; };

// The islands of a roof len x wid with the cars driving along the long axis (lane 0) or across it (lane 1):
// [ a, c, length, along the long axis ? ] in the roof's frame. Exported for the planner's check sheets.
export function islandsOf( len, wid, lane ) {

	const out = [];
	if ( lane ) {

		// side by side along the roof, each lying the way the cars pass under it
		const n = Math.max( 1, Math.round( ( len - 3 ) / 6.8 ) );
		for ( let k = 0; k < n; k ++ ) {

			const a = ( k + 0.5 ) / n * len - len / 2;
			if ( wid >= 17 ) { out.push( [ a, - wid * 0.24, 4.8, 0 ], [ a, wid * 0.24, 4.8, 0 ] ); continue; }
			out.push( [ a, 0, Math.max( 3.4, Math.min( 11.5, wid >= 13 ? wid - 5 : wid - 2.4 ) ), 0 ] );

		}

	} else {

		// in line along the roof, in as many rows as fit across it
		const rows = Math.max( 1, Math.round( ( wid - 3 ) / 7.8 ) ), m = Math.max( 1, Math.round( ( len - 2 ) / 7.5 ) );
		for ( let r = 0; r < rows; r ++ ) for ( let k = 0; k < m; k ++ ) out.push( [ ( k + 0.5 ) / m * len - len / 2, ( r + 0.5 ) / rows * wid - wid / 2, Math.max( 3.4, Math.min( 6.5, len / m - 3.4 ) ), 1 ] );

	}

	return out;

}

// world: the game's World; d: the roof's entry in fuel-data.json; pump: the shared pump model or null; slabMat: the forecourt's
// concrete. Returns { grp, solid: [ geometry ], rect } (rect: the roof's frame, for the shop front and the fuel game).
export function buildStation( world, d, pump, slabMat ) {

	const W = world, O = d.o, st = styleOf( d.n ), roofed = ! d.open;
	const mx = d.c[ 0 ], mz = d.c[ 1 ], ax = d.u[ 0 ], az = d.u[ 1 ], cx = - az, cz = ax, len = d.l, wid = d.w;
	const at = ( a, c ) => [ mx + ax * a + cx * c, mz + az * a + cz * c ];
	let y0 = Infinity;
	for ( const [ x, z ] of O ) y0 = Math.min( y0, W.height( x, z ) );
	y0 = Math.min( y0, W.height( mx, mz ) ) + 0.07;
	const CLEAR = 4.7, FASC = Math.min( len, wid ) < 7 ? 0.75 : 1.0, yb = y0 + CLEAR, yt = yb + FASC;
	const grp = new THREE.Group(), solid = [], parts = new Map();
	const put = ( g, mat ) => { if ( ! parts.has( mat ) ) parts.set( mat, [] ); parts.get( mat ).push( g ); };
	// a box w wide across ( dx, dz ), dp deep along it, standing on y at ( x, z )
	const box = ( w, h, dp, x, z, y, mat, dx, dz, hard = false ) => { const g = new THREE.BoxGeometry( w, h, dp ); g.rotateY( Math.atan2( dx, dz ) ); g.translate( x, y + h / 2, z ); put( g, mat ); if ( hard ) solid.push( g ); };
	const sheet = ( w, h, x, z, y, nx, nz, mat ) => { const m = new THREE.Mesh( new THREE.PlaneGeometry( w, h ), mat ); m.position.set( x, y, z ); m.rotation.y = Math.atan2( nx, nz ); grp.add( m ); };
	const mSteel = std( 'steel', { color: 0xc6c9cc, roughness: 0.4, emissive: 0xc6c9cc, emissiveIntensity: 0.2 } ), mDark = std( 'dark', { color: 0x2b2d31, roughness: 0.6 } ), mConc = std( 'conc', { color: 0xb9b7b1, roughness: 0.95 } ), mWhite = std( 'white', { color: 0xf3f2ee, roughness: 0.5 } );

	// ---------- the roof, in the map's own outline ----------
	if ( roofed ) {

		const shape = O.map( ( [ x, z ] ) => new THREE.Vector2( x, z ) );
		if ( THREE.ShapeUtils.isClockWise( shape ) ) shape.reverse();
		const tris = THREE.ShapeUtils.triangulateShape( shape, [] );
		const mesh = ( pos, uv, mat, shadow ) => { const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); if ( uv ) g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) ); g.computeVertexNormals(); const m = new THREE.Mesh( g, mat ); m.castShadow = !! shadow; grp.add( m ); return m; };
		const fr = p => [ ( p.x - mx ) * ax + ( p.y - mz ) * az, ( p.x - mx ) * cx + ( p.y - mz ) * cz ]; // into the roof's frame
		const top = [], topU = [], bot = [], botU = [];
		for ( const [ a, b, c ] of tris ) {

			// counter-clockwise in ( x, z ) is clockwise seen from above (z points south): flip for the top face
			for ( const k of [ a, c, b ] ) { top.push( shape[ k ].x, yt - 0.06, shape[ k ].y ); const [ u, v ] = fr( shape[ k ] ); topU.push( v / 2, u / 2 ); }
			for ( const k of [ a, b, c ] ) { bot.push( shape[ k ].x, yb + 0.02, shape[ k ].y ); const [ u, v ] = fr( shape[ k ] ); botU.push( u / 1.2, v / 1.2 ); }

		}

		mesh( top, topU, std( 'rib', { map: ribbed(), roughness: 0.55, side: THREE.DoubleSide } ), true );
		const tt = trays(); mesh( bot, botU, std( 'under', { map: tt, roughness: 0.8, emissive: 0xfffaf0, emissiveIntensity: 0.32, emissiveMap: tt, side: THREE.DoubleSide } ) );
		// the fascia round the outline: the chain's colour, its line, and the band at the foot standing a little proud
		const n = shape.length, strip = ( y1, y2, out ) => {

			const P = [], o = shape.map( ( p, i ) => {

				// each corner moves out along the bisector of its two edges
				const a = shape[ ( i + n - 1 ) % n ], b = shape[ ( i + 1 ) % n ];
				let e1x = p.x - a.x, e1z = p.y - a.y, e2x = b.x - p.x, e2z = b.y - p.y; const l1 = Math.hypot( e1x, e1z ) || 1, l2 = Math.hypot( e2x, e2z ) || 1;
				e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
				let nx = e1z + e2z, nz = - e1x - e2x; const l = Math.hypot( nx, nz ) || 1; nx /= l; nz /= l; // counter-clockwise in ( x, z ): the outside is to the right
				const k = Math.min( 3, 1 / Math.max( 0.3, nx * e1z - nz * e1x ) );
				return [ p.x + nx * out * k, p.y + nz * out * k ];

			} );
			for ( let i = 0; i < n; i ++ ) { const [ px, pz ] = o[ i ], [ qx, qz ] = o[ ( i + 1 ) % n ]; P.push( px, y1, pz, qx, y1, qz, qx, y2, qz, px, y1, pz, qx, y2, qz, px, y2, pz ); }
			return P;

		};
		const two = ( c, key ) => std( key + c, { color: c, roughness: 0.45, emissive: c, emissiveIntensity: 0.26, side: THREE.DoubleSide } );
		const bh = st.band === null ? 0 : st.thin ? 0.1 : 0.25, lh = st.line === null ? 0 : 0.06;
		mesh( strip( yb + bh + lh, yt, 0 ), null, two( st.fascia, 'f' ), true );
		if ( lh ) mesh( strip( yb + bh, yb + bh + lh, 0.012 ), null, two( st.line, 'f' ) );
		if ( bh ) mesh( strip( yb, yb + bh, 0.04 ), null, two( st.band, 'f' ) );
		mesh( strip( yt - 0.06, yt, - 0.12 ).concat( strip( yt, yt, 0 ) ), null, two( 0xb3b6b8, 'f' ) ); // the sheet's upstand inside the fascia
		// the chain's corner blocks (Circle K: orange, on the corners of one end)
		if ( st.corner ) for ( const sa of st.cornerOne ? [ - 1 ] : [ - 1 ] ) for ( const sc of st.cornerOne ? [ 1 ] : [ - 1, 1 ] ) {

			const [ kx, kz ] = at( sa * len / 2, sc * wid / 2 ), [ ix, iz ] = at( sa * ( len / 2 - 0.5 ), sc * ( wid / 2 - 0.5 ) );
			if ( ! inPoly( O, ix, iz ) ) continue;
			const [ x1, z1 ] = at( sa * ( len / 2 - 0.19 ), sc * ( wid / 2 - 0.57 ) ), [ x2, z2 ] = at( sa * ( len / 2 - 0.57 ), sc * ( wid / 2 - 0.19 ) );
			box( 1.2, FASC + 0.1, 0.44, x1, z1, yb - 0.03, paint( st.corner ), ax, az ); box( 0.44, FASC + 0.1, 1.2, x2, z2, yb - 0.03, paint( st.corner ), ax, az ); void kx; void kz;

		}

		// the name on the long sides and, when they are wide enough, on the ends
		if ( st.name ) {

			const asp = letterAspect( st.name ), lh2 = Math.min( 0.98, ( FASC - bh - lh ) * 1.3 ), lw = lh2 / asp, ym = yb + bh + lh + ( FASC - bh - lh ) / 2; // the sheet is taller than its letters
			const faces = [ [ 0, wid / 2, cx, cz, len ], [ 0, - wid / 2, - cx, - cz, len ], [ len / 2, 0, ax, az, wid ], [ - len / 2, 0, - ax, - az, wid ] ];
			for ( const [ a, c, nx, nz, room ] of faces ) {

				if ( room < lw + 1.2 ) continue;
				const [ px, pz ] = at( a, c );
				if ( ! inPoly( O, px - nx * 0.5, pz - nz * 0.5 ) ) continue; // an L-shaped or round roof has no edge there
				sheet( lw, lh2, px + nx * 0.02, pz + nz * 0.02, ym, nx, nz, lettering( st.name, st.ink ) );

			}

		}

	}

	// ---------- the forecourt: cast concrete bays under the roof and a stride beyond, laid on the ground point by point ----------
	{

		const e = 1.6, nx = Math.max( 2, Math.ceil( ( len + 2 * e ) / 2 ) ), nz = Math.max( 2, Math.ceil( ( wid + 2 * e ) / 2 ) ), P = [], U = [], I = [];
		for ( let j = 0; j <= nz; j ++ ) for ( let i = 0; i <= nx; i ++ ) { const a = - len / 2 - e + ( len + 2 * e ) * i / nx, c = - wid / 2 - e + ( wid + 2 * e ) * j / nz, [ x, z ] = at( a, c ); P.push( x, W.heightSmooth( x, z ) + 0.085, z ); U.push( a / 4, c / 4 ); }
		for ( let j = 0; j < nz; j ++ ) for ( let i = 0; i < nx; i ++ ) { const q = j * ( nx + 1 ) + i; I.push( q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2 ); }
		const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) ); g.setIndex( I ); g.computeVertexNormals();
		if ( g.attributes.normal.getY( 0 ) < 0 ) { g.index.array.reverse(); g.computeVertexNormals(); }
		const m = new THREE.Mesh( g, slabMat ); m.receiveShadow = true; m.renderOrder = 5; grp.add( m );

	}

	// ---------- the islands ----------
	const lamps = []; let no = 0;
	const mCol = paint( st.col ), mHoop = st.hoop === 0xb4b8bc ? mSteel : paint( st.hoop ), mBin = paint( st.bin );
	for ( const [ a, c, l, alongU ] of islandsOf( len, wid, d.lane ) ) {

		const [ x, z ] = at( a, c );
		if ( ! inPoly( O, x, z ) ) continue;
		const ix = alongU ? ax : cx, iz = alongU ? az : cz, jx = - iz, jz = ix; // the island's own axis, and across it (towards the lanes)
		const yg = W.height( x, z ) + 0.07, on = s => [ x + ix * s, z + iz * s ];
		box( 1.25, 0.16, l - 1.25, x, z, yg, mConc, ix, iz, true );
		for ( const s of [ - 1, 1 ] ) {

			const [ ex, ez ] = on( s * ( l / 2 - 0.625 ) );
			const cyl = new THREE.CylinderGeometry( 0.625, 0.625, 0.16, 18 ); cyl.translate( ex, yg + 0.08, ez ); put( cyl, mConc );
			for ( const t of [ - 0.42, 0.42 ] ) box( 0.07, 0.8, 0.07, ex + jx * t, ez + jz * t, yg + 0.16, mHoop, ix, iz );
			box( 0.91, 0.07, 0.07, ex, ez, yg + 0.96, mHoop, ix, iz );

		}

		// what stands on it, by its length: columns, pumps, the pay terminal, bins
		const long = l >= 9, mid = l >= 4.8 && ! long;
		const cols = long ? [ - ( l / 2 - 2 ), l / 2 - 2 ] : mid ? [ 0 ] : [ - 0.95 ];
		const pumps = long ? [ - 1.55, 1.55 ] : mid ? [ - Math.max( 1.15, Math.min( 2.1, l / 2 - 1.3 ) ), Math.max( 1.15, Math.min( 2.1, l / 2 - 1.3 ) ) ] : [ 0.55 ];
		for ( const s of cols ) {

			const [ px, pz ] = on( s ); no ++;
			if ( roofed ) {

				const h = yb - yg + 0.03;
				if ( st.round ) { const g = new THREE.CylinderGeometry( 0.23, 0.23, h, 18 ); g.translate( px, yg + h / 2, pz ); put( g, mCol ); const b = new THREE.BoxGeometry( 0.46, h, 0.46 ); b.translate( px, yg + h / 2, pz ); solid.push( b ); const f = new THREE.CylinderGeometry( 0.3, 0.3, 0.55, 18 ); f.translate( px, yg + 0.435, pz ); put( f, mDark ); }
				else { box( 0.4, h, 0.4, px, pz, yg, mCol, ix, iz, true ); box( 0.52, 0.55, 0.52, px, pz, yg + 0.16, mDark, ix, iz ); }

			} else { box( 0.16, 3.0, 0.16, px, pz, yg, mSteel, ix, iz, true ); box( 0.5, 0.5, 0.5, px, pz, yg + 3.0, paint( st.fascia ), ix, iz ); } // under the sky: a post for the number
			const off = roofed ? ( st.round ? 0.245 : 0.21 ) : 0.09;
			for ( const sd of [ - 1, 1 ] ) sheet( 0.4, 0.4, px + jx * sd * off, pz + jz * sd * off, yg + 2.55, jx * sd, jz * sd, basic( 'no' + no, { map: number( no ) } ) );

		}

		for ( const s of pumps ) {

			const [ px, pz ] = on( s );
			if ( pump ) {

				const p = pump.clone(); p.position.set( px, yg + 0.16, pz ); p.rotation.y = Math.atan2( - iz, ix ); grp.add( p ); // long side along the island, faces to the lanes
				const g = new THREE.BoxGeometry( 0.5, 2.3, 1.3 ); g.rotateY( Math.atan2( ix, iz ) ); g.translate( px, yg + 1.3, pz ); solid.push( g );

			} else box( 0.5, 2.1, 1.3, px, pz, yg + 0.16, mWhite, ix, iz, true );
			// a band in the chain's colour round the pump's head
			box( 0.56, 0.16, 1.36, px, pz, yg + 2.2, paint( st.fascia ), ix, iz );
			for ( const sd of [ - 1, 1 ] ) lamps.push( [ px + jx * sd * 2.3, pz + jz * sd * 2.3 ] );

		}

		if ( long ) {

			// the pay terminal between the pumps, a bin by each hoop
			box( 0.3, 1.55, 0.5, x, z, yg + 0.16, mDark, ix, iz, true );
			for ( const sd of [ - 1, 1 ] ) sheet( 0.36, 0.72, x + jx * sd * 0.155, z + jz * sd * 0.155, yg + 1.3, jx * sd, jz * sd, basic( 'term', { map: terminal() } ) );
			for ( const s of [ - 1, 1 ] ) { const [ bx, bz ] = on( s * ( l / 2 - 1.3 ) ); box( 0.42, 0.85, 0.42, bx, bz, yg + 0.16, mBin, ix, iz, true ); box( 0.46, 0.06, 0.46, bx, bz, yg + 1.01, mDark, ix, iz ); }

		} else if ( mid && l >= 6.4 ) { const [ bx, bz ] = on( l / 2 - 0.95 ); box( 0.42, 0.85, 0.42, bx, bz, yg + 0.16, mBin, ix, iz, true ); box( 0.46, 0.06, 0.46, bx, bz, yg + 1.01, mDark, ix, iz ); }
		// an unmanned station: every island has its own pay terminal on a post, the chain's colour on its head
		if ( d.auto && ! long ) {

			const [ tx, tz ] = on( mid ? 0 : - l / 2 + 0.55 ), k = mid ? 0.42 : 0; // beside the column on a middle island
			const qx = tx + jx * k, qz = tz + jz * k;
			box( 0.26, 1.5, 0.42, qx, qz, yg + 0.16, mDark, ix, iz, ! mid );
			box( 0.3, 0.14, 0.46, qx, qz, yg + 1.66, paint( st.fascia ), ix, iz );
			for ( const sd of mid ? [ 1 ] : [ - 1, 1 ] ) sheet( 0.34, 0.68, qx + jx * sd * 0.135, qz + jz * sd * 0.135, yg + 1.28, jx * sd, jz * sd, basic( 'term', { map: terminal() } ) );

		}

		for ( const s of [ - l / 2 - 1.4, l / 2 + 1.4 ] ) lamps.push( on( s ) );

	}

	// lamps let into the underside, over the pumps' lanes and the island ends
	if ( roofed && lamps.length ) {

		const G = [];
		for ( const [ lx, lz ] of lamps ) { if ( ! inPoly( O, lx, lz ) ) continue; const g = new THREE.PlaneGeometry( 0.6, 0.6 ); g.rotateX( Math.PI / 2 ); g.rotateY( Math.atan2( ax, az ) ); g.translate( lx, yb - 0.005, lz ); G.push( g ); }
		if ( G.length ) grp.add( new THREE.Mesh( mergeGeometries( G ), basic( 'lamp', { color: 0xfff6e0 } ) ) );

	}

	// ---------- the price pylon at the roadside ----------
	if ( d.t ) {

		const [ tx, tz, yaw ] = d.t, fx = Math.sin( yaw ), fz = Math.cos( yaw ), yg = W.height( tx, tz ) - 0.05, P = st.pylon, w = P.slim ? 1.35 : 1.7, hb = P.slim ? 4.4 : 3.5, hc = 0.85;
		box( 0.42, 0.7, w - 0.2, tx, tz, yg, std( 'pbase', { color: 0x8f9396, roughness: 0.7 } ), fx, fz, true );
		box( 0.36, hb, w, tx, tz, yg + 0.7, paint( P.body ), fx, fz, true );
		box( 0.4, 0.1, w + 0.08, tx, tz, yg + 0.7 + hb, paint( P.trim ), fx, fz );
		box( 0.36, hc, w, tx, tz, yg + 0.8 + hb, paint( P.cap ), fx, fz );
		for ( const s of [ - 1, 1 ] ) {

			const nx = fz * s, nz = - fx * s; // both faces look along the street
			sheet( w - 0.1, hb - 0.2, tx + nx * 0.185, tz + nz * 0.185, yg + 0.7 + hb / 2, nx, nz, basic( 'board' + st.name + ( d.auto ? 'a' : '' ), { map: board( st, d.auto ) } ) );
			if ( st.name ) { const lw = Math.min( w - 0.15, 0.42 / letterAspect( st.name ) ); sheet( lw, lw * letterAspect( st.name ), tx + nx * 0.19, tz + nz * 0.19, yg + 0.8 + hb + hc / 2, nx, nz, lettering( st.name, P.ink ) ); }

		}

	}

	if ( ! solid.length ) { const g = new THREE.BoxGeometry( 0.1, 0.1, 0.1 ); g.translate( mx, y0 - 5, mz ); solid.push( g ); }
	for ( const [ mat, G ] of parts ) { const m = new THREE.Mesh( G.length > 1 ? mergeGeometries( G.map( g => g.index ? g.toNonIndexed() : g ) ) : G[ 0 ], mat ); m.castShadow = true; m.receiveShadow = true; grp.add( m ); }
	return { grp, solid, rect: { mx, mz, ax, az, len, wid, y0, yb, st } };

}
