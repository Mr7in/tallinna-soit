import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The Circle K at Kristiine keskus (Endla 45), where every game starts: built by hand from the 2024 orthophoto, the lidar
// height model (roof 6 to 7 m, shop 4 m) and street photos from Endla, not by the rule the other stations follow.
//   - the roof: 19.2 x 16.4 m, red fascia with a white line and an orange band under it, orange blocks on the two corners
//     towards Endla, a low grey metal roof on top, round steel columns;
//   - two pump rows across the roof (the cars drive through from the service road on the west to the forecourt on the
//     east), each one long island with two columns, two pumps and a pay terminal;
//   - the shop joins the roof's south side: dark cladding, a glazed front with the door under the roof, the car wash
//     ("AUTOPESU") in the east wing with its red portal;
//   - the price pylon on the corner of the lawn where the service road turns in from Endla.
// The frame: a runs from the roof's middle towards the shop (south), c to the west; o is the middle of the roof.
// The shop stands where the map's building stood (same walls), but the map's block and its photo walls are cut away
// (CUT, a box in the passage format of src/passages.js, added to the map's passages in world.js) and built here.

export const KRISTIINE = [ - 900.85, 1033.54 ]; // the roof's middle in fuel-data.json

const RED = 0xd3211c, ORANGE = 0xf28a1e, WHITE = 0xf3f2ee, DARK = 0x2b2d31, STEEL = 0xb4b8bc;
const WALL_A = 9.32, WEST_C = 11.2, EAST_C = - 18.55, BACK_A = 21.25; // the shop's walls in the frame (map 2026-12-05a)
// [ ox, oz, ux, uz, a0, a1, c0, c1, top ]: the map's shop building, all of it
export const CUT = [ KRISTIINE[ 0 ], KRISTIINE[ 1 ], 0.3774, 0.9261, WALL_A - 0.6, BACK_A + 0.6, EAST_C - 0.6, WEST_C + 0.6, 1000 ];

const TEX = {};
function canvasTex( key, w, h, draw, repeat ) {

	if ( TEX[ key ] ) return TEX[ key ];
	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	return TEX[ key ] = t;

}

// lettering on a clear ground (plain type, not the chain's logo)
function text( str, colour, weight = 700 ) {

	const w = Math.max( 128, str.length * 44 );
	return canvasTex( 't' + str + colour, w, 64, ( g ) => { g.fillStyle = colour; g.font = `${weight} 48px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( str, w / 2, 35, w - 10 ); } );

}

// dark facade cladding: flat sheets 1.2 m wide, a fine joint between them
const cladding = () => canvasTex( 'clad', 128, 128, ( g ) => {

	g.fillStyle = '#74787e'; g.fillRect( 0, 0, 128, 128 );
	for ( let i = 0; i < 500; i ++ ) { const v = 100 + Math.random() * 26 | 0; g.fillStyle = `rgba(${v},${v + 1},${v + 4},0.3)`; g.fillRect( Math.random() * 128, Math.random() * 128, 3, 3 ); }
	g.fillStyle = '#4b4e53'; g.fillRect( 0, 0, 2, 128 ); g.fillRect( 0, 0, 128, 2 );

}, true );

// the ribbed sheet of the roof on top of the fascia
const ribbed = () => canvasTex( 'rib', 64, 64, ( g ) => {

	g.fillStyle = '#a9adb0'; g.fillRect( 0, 0, 64, 64 );
	for ( let x = 0; x < 64; x += 8 ) { g.fillStyle = '#8e9296'; g.fillRect( x, 0, 2, 64 ); g.fillStyle = '#c2c5c7'; g.fillRect( x + 2, 0, 1, 64 ); }

}, true );

// the roof's underside: white trays with a joint every 1.2 m
const trays = () => canvasTex( 'tray', 64, 64, ( g ) => { g.fillStyle = '#eceae4'; g.fillRect( 0, 0, 64, 64 ); g.fillStyle = '#c9c7c0'; g.fillRect( 0, 0, 64, 2 ); }, true );

// the shop front: three bays of glass in dark frames, the lit shop behind; the middle bay is the sliding door
const front = () => canvasTex( 'front', 1024, 256, ( g ) => {

	const sky = g.createLinearGradient( 0, 0, 0, 256 ); sky.addColorStop( 0, '#40566b' ); sky.addColorStop( 1, '#1d2731' ); g.fillStyle = sky; g.fillRect( 0, 0, 1024, 256 );
	g.fillStyle = 'rgba(255,240,205,0.55)'; g.fillRect( 0, 22, 1024, 9 );
	for ( let k = 0; k < 4; k ++ ) {

		g.fillStyle = 'rgba(245,225,185,0.25)'; g.fillRect( 10, 66 + k * 40, 1004, 28 );
		for ( let i = 0; i < 70; i ++ ) { g.fillStyle = [ '#c8402e', '#e6b422', '#3d7ec2', '#4c9a56', '#e8e4da', '#f28a1e' ][ ( i * 7 + k * 5 ) % 6 ]; g.globalAlpha = 0.6; g.fillRect( 14 + i * 14.3, 70 + k * 40, 10, 20 ); g.globalAlpha = 1; }

	}

	// the coffee corner behind the right-hand bays
	g.fillStyle = 'rgba(30,22,18,0.75)'; g.fillRect( 700, 60, 300, 150 ); g.fillStyle = '#f28a1e'; g.fillRect( 700, 60, 300, 14 );
	for ( let i = 0; i < 5; i ++ ) { g.fillStyle = '#d9d4c8'; g.fillRect( 722 + i * 56, 120, 30, 46 ); g.fillStyle = '#2b2d31'; g.fillRect( 728 + i * 56, 128, 18, 12 ); }
	// frames
	g.fillStyle = '#1b1c1f'; g.fillRect( 0, 0, 1024, 12 ); g.fillRect( 0, 238, 1024, 18 );
	for ( const x of [ 0, 170, 340, 512, 682, 852, 1014 ] ) g.fillRect( x, 0, 10, 256 );
	// the door: two leaves, a red strip at hand height, the opening hours
	g.fillStyle = 'rgba(12,14,17,0.35)'; g.fillRect( 350, 12, 162, 226 );
	g.fillStyle = '#1b1c1f'; g.fillRect( 428, 12, 6, 226 ); g.fillRect( 350, 60, 162, 5 );
	g.fillStyle = '#d3211c'; g.fillRect( 356, 140, 70, 8 ); g.fillRect( 436, 140, 70, 8 );
	g.fillStyle = '#f3f2ee'; g.font = '700 22px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.fillText( '24 H', 431, 46 );

} );

// the car wash door: a sectional door with a row of windows
const washDoor = () => canvasTex( 'wash', 128, 128, ( g ) => {

	g.fillStyle = '#15171a'; g.fillRect( 0, 0, 128, 128 );
	for ( let y = 0; y < 128; y += 21 ) { g.fillStyle = '#23262b'; g.fillRect( 0, y, 128, 19 ); }
	for ( let x = 8; x < 128; x += 30 ) { g.fillStyle = '#4a5b6a'; g.fillRect( x, 46, 22, 12 ); }

} );

// the price board: fuel tile, lit figures (the pylon carries its own, not the other stations' board)
const board = () => canvasTex( 'board', 256, 420, ( g ) => {

	g.fillStyle = '#d3211c'; g.fillRect( 0, 0, 256, 420 );
	[ [ '95', '1.709', '#2c9a48', '#ffffff' ], [ 'D', '1.559', '#17181b', '#ffffff' ] ].forEach( ( [ n, p, tile, ink ], i ) => {

		const y = 14 + i * 118;
		g.fillStyle = '#17181b'; g.fillRect( 10, y, 236, 104 );
		g.fillStyle = tile; g.fillRect( 18, y + 8, 70, 88 ); g.strokeStyle = '#f3f2ee'; g.lineWidth = 2; g.strokeRect( 18, y + 8, 70, 88 );
		g.fillStyle = ink; g.font = '700 46px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( n, 53, y + 46 );
		g.font = '700 15px Arial, Helvetica, sans-serif'; g.fillText( 'miles', 53, y + 80 );
		g.fillStyle = '#2a0907'; g.fillRect( 98, y + 14, 140, 76 );
		g.fillStyle = '#ff4a2e'; g.font = '700 58px "Courier New", monospace'; g.fillText( p, 168, y + 55, 130 );

	} );
	g.fillStyle = '#f5a31c'; g.fillRect( 16, 256, 224, 150 );
	g.fillStyle = '#ffffff'; g.font = 'italic 700 56px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( 'miles', 128, 334 );

} );

const M = {};
const std = ( key, o ) => M[ key ] ||= new THREE.MeshStandardMaterial( o );
const basic = ( key, o ) => M[ key ] ||= new THREE.MeshBasicMaterial( o );

// world: the game's World (height, heightSmooth); d: the roof's entry in fuel-data.json; pump: the shared pump model or null.
// Returns { grp, solid: [ geometry ], rect } like the stations built by the rule.
export function buildKristiine( world, d, pump, slabMat ) {

	const W = world, mx = d.c[ 0 ], mz = d.c[ 1 ], ax = d.u[ 0 ], az = d.u[ 1 ], cx = - az, cz = ax, len = d.l, wid = d.w;
	const at = ( a, c ) => [ mx + ax * a + cx * c, mz + az * a + cz * c ];
	const HL = len / 2, HW = wid / 2;
	let y0 = Infinity;
	for ( const [ a, c ] of [ [ - HL, - HW ], [ - HL, HW ], [ HL, - HW ], [ HL, HW ], [ 0, 0 ] ] ) y0 = Math.min( y0, W.height( ...at( a, c ) ) );
	y0 += 0.07;
	const CLEAR = 4.6, yb = y0 + CLEAR, FASC = 1.0, yt = yb + FASC;
	const grp = new THREE.Group(), solid = [], parts = new Map(); // material -> geometries, merged at the end
	const put = ( g, mat ) => { if ( ! parts.has( mat ) ) parts.set( mat, [] ); parts.get( mat ).push( g ); };
	const yawA = Math.atan2( ax, az ); // a box's depth along a, its width along c
	// a box: sc wide along c, h high, sa deep along a, standing on y at ( a, c )
	const box = ( sc, h, sa, a, c, y, mat, hard = false ) => {

		const g = new THREE.BoxGeometry( sc, h, sa ); g.rotateY( yawA ); const [ x, z ] = at( a, c ); g.translate( x, y + h / 2, z );
		put( g, mat ); if ( hard ) solid.push( g ); return g;

	};
	// an upright sheet at ( a, c ) facing ( na, nc ) in the frame, w wide, h high, its middle at y
	const sheet = ( w, h, a, c, y, na, nc, mat ) => {

		const nx = ax * na + cx * nc, nz = az * na + cz * nc, [ x, z ] = at( a, c );
		const m = new THREE.Mesh( new THREE.PlaneGeometry( w, h ), mat ); m.position.set( x, y, z ); m.rotation.y = Math.atan2( nx, nz ); grp.add( m ); return m;

	};
	const letters = ( str, colour, w, a, c, y, na, nc ) => sheet( w, w * 64 / Math.max( 128, str.length * 44 ), a, c, y, na, nc, basic( 'L' + str + colour, { map: text( str, colour ), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide } ) );
	const ground = ( a, c ) => W.height( ...at( a, c ) ) + 0.07;

	// the sheet colours carry a little light of their own: under the noon sun and the tone curve plain red came out maroon
	const mRed = std( 'red', { color: RED, roughness: 0.42, emissive: RED, emissiveIntensity: 0.3 } ), mOrange = std( 'orange', { color: ORANGE, roughness: 0.45, emissive: ORANGE, emissiveIntensity: 0.22 } ), mWhite = std( 'white', { color: WHITE, roughness: 0.5 } );
	const mDark = std( 'dark', { color: DARK, roughness: 0.6 } ), mSteel = std( 'steel', { color: 0xc6c9cc, roughness: 0.4, emissive: 0xc6c9cc, emissiveIntensity: 0.22 } ), mConc = std( 'conc', { color: 0xb9b7b1, roughness: 0.95 } );
	const cladT = cladding(); const mClad = std( 'clad', { map: cladT, roughness: 0.75 } );

	// ---------- the roof ----------
	const S = 1.25; // the roof runs on over the shop's edge: the two are joined
	{

		// underside: white trays, lit by the roof's own lamps
		const tt = trays().clone(); tt.needsUpdate = true; tt.repeat.set( wid / 1.2, ( len + S ) / 1.2 );
		const u = new THREE.PlaneGeometry( wid, len + S ); u.rotateX( Math.PI / 2 ); u.rotateY( yawA ); const [ x, z ] = at( S / 2, 0 ); u.translate( x, yb, z );
		grp.add( new THREE.Mesh( u, std( 'under', { map: tt, roughness: 0.8, emissive: 0xfffaf0, emissiveIntensity: 0.32, emissiveMap: tt } ) ) );
		// the fascia: red, a white line, the orange band at its foot standing a little proud
		const T = 0.3;
		for ( const [ sc, sa, a, c ] of [ [ wid, T, - HL + T / 2, 0 ], [ T, len + S, S / 2, HW - T / 2 ], [ T, len + S, S / 2, - HW + T / 2 ], [ wid, T, HL + S - T / 2, 0 ] ] ) {

			box( sc, FASC - 0.3, sa, a, c, yb + 0.3, mRed );
			box( sc + ( sc > 1 ? 0.02 : 0.02 ), 0.06, sa + 0.02, a, c, yb + 0.25, mWhite );
			box( sc + ( sc > 1 ? 0.08 : 0.08 ), 0.25, sa + 0.08, a, c, yb, mOrange );

		}

		// orange blocks on the two corners towards Endla, a hand taller than the fascia
		for ( const s of [ - 1, 1 ] ) { box( 1.2, FASC + 0.1, 0.44, - HL + 0.19, s * ( HW - 0.57 ), yb - 0.03, mOrange ); box( 0.44, FASC + 0.1, 1.2, - HL + 0.57, s * ( HW - 0.19 ), yb - 0.03, mOrange ); }
		// the name: on the west and east faces at the Endla end (as on the real roof), and in the middle of the north face
		letters( 'CIRCLE K', '#ffffff', 5.2, - HL + 5.0, HW + 0.012, yb + 0.65, 0, 1 );
		letters( 'CIRCLE K', '#ffffff', 5.2, - HL + 5.0, - HW - 0.012, yb + 0.65, 0, - 1 );
		letters( 'CIRCLE K', '#ffffff', 5.2, - HL - 0.012, 0, yb + 0.65, - 1, 0 );
		// the low metal roof on top: hipped, the ridge along the roof, 0.85 m over the fascia
		const e = 0.12, r = 0.85, P = ( a, c, y ) => { const [ x, z ] = at( a, c ); return [ x, y, z ]; };
		const A0 = - HL + e, A1 = HL + S - e, C0 = - HW + e, C1 = HW - e, R0 = A0 + ( C1 - C0 ) / 2 * 0.8, R1 = A1 - 0.4;
		const v = [ P( A0, C0, yt ), P( A0, C1, yt ), P( A1, C1, yt ), P( A1, C0, yt ), P( R0, 0, yt + r ), P( R1, 0, yt + r ) ];
		const uvs = [ [ 0, 0 ], [ wid, 0 ], [ wid, len ], [ 0, len ], [ wid / 2, ( R0 - A0 ) ], [ wid / 2, len - 0.4 ] ];
		const tri = [ [ 0, 1, 4 ], [ 1, 2, 5 ], [ 1, 5, 4 ], [ 2, 3, 5 ], [ 3, 0, 4 ], [ 3, 4, 5 ] ], pos = [], uv = [];
		for ( const t of tri ) for ( const k of t ) { pos.push( ...v[ k ] ); uv.push( uvs[ k ][ 0 ] / 2, uvs[ k ][ 1 ] / 2 ); }
		const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) ); g.computeVertexNormals();
		if ( g.attributes.normal.getY( 0 ) < 0 ) { const p = g.attributes.position.array, q = g.attributes.uv.array; for ( let i = 0; i < p.length; i += 9 ) { for ( let k = 0; k < 3; k ++ ) { const s = p[ i + 3 + k ]; p[ i + 3 + k ] = p[ i + 6 + k ]; p[ i + 6 + k ] = s; } const j = i / 9 * 6; for ( let k = 0; k < 2; k ++ ) { const s = q[ j + 2 + k ]; q[ j + 2 + k ] = q[ j + 4 + k ]; q[ j + 4 + k ] = s; } } g.computeVertexNormals(); }
		const m = new THREE.Mesh( g, std( 'rib', { map: ribbed(), roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide } ) ); m.castShadow = true; grp.add( m );
		// a thin shadow caster for the whole slab
		const sh = new THREE.Mesh( new THREE.BoxGeometry( wid, 0.2, len + S ), mWhite ); sh.geometry.rotateY( yawA ); { const [ x, z ] = at( S / 2, 0 ); sh.geometry.translate( x, yb + 0.5, z ); } sh.castShadow = true; grp.add( sh );

	}

	// ---------- the forecourt: cast concrete bays under the roof and a stride beyond ----------
	{

		const e = 1.6, a0 = - HL - e, a1 = WALL_A - 0.1, nx = Math.ceil( ( wid + 2 * e ) / 2 ), na = Math.ceil( ( a1 - a0 ) / 2 ), P = [], U = [], I = [];
		for ( let j = 0; j <= na; j ++ ) for ( let i = 0; i <= nx; i ++ ) { const a = a0 + ( a1 - a0 ) * j / na, c = - HW - e + ( wid + 2 * e ) * i / nx, [ x, z ] = at( a, c ); P.push( x, W.heightSmooth( x, z ) + 0.085, z ); U.push( c / 4, a / 4 ); }
		for ( let j = 0; j < na; j ++ ) for ( let i = 0; i < nx; i ++ ) { const q = j * ( nx + 1 ) + i; I.push( q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2 ); }
		const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) ); g.setIndex( I ); g.computeVertexNormals();
		if ( g.attributes.normal.getY( 0 ) < 0 ) { g.index.array.reverse(); g.computeVertexNormals(); }
		const m = new THREE.Mesh( g, slabMat ); m.receiveShadow = true; m.renderOrder = 5; grp.add( m );

	}

	// ---------- the pump rows ----------
	const lamps = [];
	let no = 0;
	for ( const a of [ - 4.7, 2.3 ] ) {

		const yg = ground( a, 0 ), L = 11.2;
		box( L - 1.25, 0.16, 1.25, a, 0, yg, mConc, true );
		for ( const s of [ - 1, 1 ] ) {

			const c = s * ( L / 2 - 0.625 ), [ ex, ez ] = at( a, c );
			const cyl = new THREE.CylinderGeometry( 0.625, 0.625, 0.16, 18 ); cyl.translate( ex, yg + 0.08, ez ); put( cyl, mConc );
			// a steel guard hoop on each end
			for ( const t of [ - 0.42, 0.42 ] ) box( 0.07, 0.8, 0.07, a + t, c, yg + 0.16, mSteel );
			box( 0.07, 0.07, 0.91, a, c, yg + 0.96, mSteel );
			// by the hoop: the red bin with the squeegee bucket
			box( 0.42, 0.85, 0.42, a, s * ( L / 2 - 1.35 ), yg + 0.16, mRed, true );
			box( 0.46, 0.06, 0.46, a, s * ( L / 2 - 1.35 ), yg + 1.01, mDark );

		}

		for ( const c of [ - 3.6, 3.6 ] ) {

			// a round steel column with a dark foot, the pump number and an orange blade sign
			const [ x, z ] = at( a, c );
			const col = new THREE.CylinderGeometry( 0.23, 0.23, yb - yg, 18 ); col.translate( x, ( yb + yg ) / 2, z ); put( col, mSteel );
			const hard = new THREE.BoxGeometry( 0.46, yb - yg, 0.46 ); hard.translate( x, ( yb + yg ) / 2, z ); solid.push( hard );
			const foot = new THREE.CylinderGeometry( 0.3, 0.3, 0.55, 18 ); foot.translate( x, yg + 0.16 + 0.275, z ); put( foot, mDark );
			no ++;
			for ( const s of [ - 1, 1 ] ) {

				const pm = basic( 'no' + no, { map: canvasTex( 'no' + no, 64, 64, ( g ) => { g.fillStyle = '#f4f4f1'; g.fillRect( 0, 0, 64, 64 ); g.strokeStyle = '#d3211c'; g.lineWidth = 6; g.strokeRect( 3, 3, 58, 58 ); g.fillStyle = '#23262b'; g.font = '700 44px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( String( no ), 32, 35 ); } ) } );
				sheet( 0.4, 0.4, a + s * 0.245, c, yg + 2.55, s, 0, pm );

			}

			box( 0.9, 0.5, 0.06, a, c + Math.sign( c ) * 0.72, yg + 3.0, mOrange );
			for ( const s of [ - 1, 1 ] ) letters( 'miles', '#ffffff', 0.62, a + s * 0.035, c + Math.sign( c ) * 0.72, yg + 3.25, s, 0 );

		}

		for ( const c of [ - 1.55, 1.55 ] ) {

			const [ px, pz ] = at( a, c );
			if ( pump ) {

				const p = pump.clone(); p.position.set( px, yg + 0.16, pz ); p.rotation.y = Math.atan2( - cz, cx ); grp.add( p ); // the model's long side along the island
				const g = new THREE.BoxGeometry( 0.5, 2.3, 1.3 ); g.rotateY( Math.atan2( cx, cz ) ); g.translate( px, yg + 1.3, pz ); solid.push( g );

			} else box( 1.3, 2.1, 0.5, a, c, yg + 0.16, mWhite, true );
			lamps.push( [ a - 2.3, c ], [ a + 2.3, c ] );

		}

		// the pay terminal between the pumps
		box( 0.5, 1.55, 0.3, a, 0, yg + 0.16, mDark, true );
		for ( const s of [ - 1, 1 ] ) { sheet( 0.34, 0.26, a + s * 0.155, 0, yg + 1.38, s, 0, basic( 'scr', { color: 0x9fd0ea } ) ); sheet( 0.34, 0.1, a + s * 0.155, 0, yg + 1.12, s, 0, basic( 'key', { color: 0xf28a1e } ) ); }
		lamps.push( [ a - 2.3, - 4.6 ], [ a + 2.3, - 4.6 ], [ a - 2.3, 4.6 ], [ a + 2.3, 4.6 ], [ a - 2.3, 0 ], [ a + 2.3, 0 ] );

	}

	// lamps let into the underside, over the lanes
	{

		const G = [];
		for ( const [ a, c ] of lamps ) { const g = new THREE.PlaneGeometry( 0.6, 0.6 ); g.rotateX( Math.PI / 2 ); g.rotateY( yawA ); const [ x, z ] = at( a, c ); g.translate( x, yb - 0.012, z ); G.push( g ); }
		grp.add( new THREE.Mesh( mergeGeometries( G ), basic( 'lamp', { color: 0xfff6e0 } ) ) );

	}

	// ---------- the shop: the map's building in dark cladding ----------
	{

		const E = 0.14, sc = WEST_C - EAST_C + 2 * E, sa = BACK_A - WALL_A + 2 * E, cm = ( WEST_C + EAST_C ) / 2, am = ( WALL_A + BACK_A ) / 2;
		const base = Math.min( ground( WALL_A, WEST_C ), ground( WALL_A, EAST_C ), ground( BACK_A, WEST_C ), ground( BACK_A, EAST_C ) ) - 0.4, top = y0 + 4.15;
		// four walls and a flat roof with a low parapet (not one box: its lid would hide the cladding's own pattern)
		const walls = [ [ sc, 0.02, WALL_A - E, cm, 0 ], [ sc, 0.02, BACK_A + E, cm, 0 ], [ 0.02, sa, am, WEST_C + E, 1 ], [ 0.02, sa, am, EAST_C - E, 1 ] ];
		const WG = [];
		for ( const [ w, dpt, a, c, side ] of walls ) {

			const L = side ? dpt : w, g = new THREE.BoxGeometry( side ? 0.02 : L, top - base, side ? L : 0.02 );
			const uvA = g.attributes.uv; for ( let i = 0; i < uvA.count; i ++ ) uvA.setXY( i, uvA.getX( i ) * L / 1.2, uvA.getY( i ) * ( top - base ) / 1.2 );
			g.rotateY( yawA ); const [ x, z ] = at( a, c ); g.translate( x, ( top + base ) / 2, z ); WG.push( g ); solid.push( g );

		}

		const wm = new THREE.Mesh( mergeGeometries( WG ), mClad ); wm.castShadow = true; grp.add( wm );
		box( sc + 0.1, 0.22, sa + 0.1, am, cm, top, std( 'cap', { color: 0x1d1e21, roughness: 0.8 } ) );
		const F = WALL_A - E - 0.02; // the front's face
		// the glazed front under the roof: 12 m of glass in dark frames with the door, on a low plinth
		const ft = front(), gw = 12, gc = - 0.5, gy = ground( WALL_A - 0.3, gc );
		sheet( gw, 2.55, F - 0.02, gc, gy + 0.3 + 1.275, - 1, 0, basic( 'front', { map: ft } ) );
		box( gw + 0.3, 0.3, 0.1, F - 0.03, gc, gy, mDark );
		// the sign over it: red with the name, an orange end
		box( gw + 0.3, 0.8, 0.16, F - 0.06, gc, gy + 2.95, mRed );
		box( 2.6, 0.8, 0.18, F - 0.07, gc - gw / 2 + 1.45, gy + 2.95, mOrange );
		letters( 'CIRCLE K', '#ffffff', 3.6, F - 0.16, gc + 1.2, gy + 3.35, - 1, 0 );
		letters( 'miles', '#ffffff', 1.5, F - 0.17, gc - gw / 2 + 1.45, gy + 3.35, - 1, 0 );
		// the walkway in front of the shop: a kerb's height of light paving
		box( wid - 0.6, 0.12, 1.5, WALL_A - E - 0.75, 0, gy - 0.02, std( 'pave', { color: 0xa8a69f, roughness: 0.95 } ) );
		// along the wall: washer fluid on a pallet, the gas bottle cage, two poster frames
		box( 1.2, 0.14, 0.8, F - 0.55, 6.6, gy + 0.1, std( 'wood', { color: 0x9b7a4d, roughness: 0.9 } ) );
		box( 1.15, 0.95, 0.75, F - 0.55, 6.6, gy + 0.24, std( 'fluid', { color: 0x2f7fd0, roughness: 0.4 } ), true );
		box( 1.15, 0.05, 0.75, F - 0.55, 6.6, gy + 1.19, mWhite );
		box( 1.7, 1.85, 0.75, F - 0.5, - 7.3, gy + 0.1, std( 'cage', { color: 0x8d9296, roughness: 0.5, metalness: 0.3 } ), true );
		box( 1.5, 0.5, 0.05, F - 0.9, - 7.3, gy + 1.35, mRed );
		for ( const c of [ 9.7, - 9.6 ] ) { const y = ground( WALL_A - 0.3, c ); box( 1.25, 1.75, 0.08, F - 0.04, c, y + 0.75, mRed ); sheet( 1.05, 1.55, F - 0.09, c, y + 1.625, - 1, 0, std( 'poster' + ( c > 0 ), { color: c > 0 ? 0xf5a31c : 0xe9e4d6, roughness: 0.6 } ) ); }

		// the car wash in the east wing: a red portal with the name, the sectional door, a raised front
		const wc = - 14.4, wy = ground( WALL_A - 0.3, wc ), ww = 4.7, wh = 3.75;
		box( ww, wh, 0.3, F - 0.1, wc, wy, mRed );
		sheet( ww - 1.0, wh - 0.95, F - 0.26, wc, wy + ( wh - 0.95 ) / 2, - 1, 0, basic( 'wash', { map: washDoor() } ) );
		letters( 'AUTOPESU', '#ffffff', 3.3, F - 0.262, wc, wy + wh - 0.47, - 1, 0 );
		// a wheel stop either side of the door
		for ( const s of [ - 1, 1 ] ) box( 0.14, 0.9, 0.14, F - 0.5, wc + s * ( ww / 2 - 0.3 ), wy, std( 'bollard', { color: 0xf2c200, roughness: 0.5 } ), true );
		// the staff door at the wing's end and a lamp over it
		box( 1.0, 2.1, 0.06, F - 0.02, EAST_C + 1.6, wy + 0.05, std( 'door', { color: 0x4a4d52, roughness: 0.6 } ) );

	}

	// ---------- the price pylon on the lawn's corner, facing the way in from Endla ----------
	{

		const tx = - 919.5, tz = 1018.0, yaw = 2.58, fx = Math.sin( yaw ), fz = Math.cos( yaw ), yg = W.height( tx, tz ) - 0.05;
		const pb = ( w, h, t, y, mat, hard ) => { const g = new THREE.BoxGeometry( t, h, w ); g.rotateY( Math.atan2( fx, fz ) ); g.translate( tx, y + h / 2, tz ); put( g, mat ); if ( hard ) solid.push( g ); };
		pb( 1.5, 0.75, 0.42, yg, std( 'pbase', { color: 0x8f9396, roughness: 0.7 } ), true );
		pb( 1.7, 3.5, 0.36, yg + 0.75, mRed, true );
		pb( 1.7, 0.85, 0.36, yg + 4.25, mRed );
		pb( 1.78, 0.1, 0.4, yg + 4.2, mOrange );
		for ( const s of [ - 1, 1 ] ) {

			const nx = fz * s, nz = - fx * s, ry = Math.atan2( nx, nz );
			const bm = new THREE.Mesh( new THREE.PlaneGeometry( 1.6, 2.62 ), basic( 'board', { map: board() } ) ); bm.position.set( tx + nx * 0.185, yg + 0.95 + 1.31, tz + nz * 0.185 ); bm.rotation.y = ry; grp.add( bm );
			const lm = new THREE.Mesh( new THREE.PlaneGeometry( 1.5, 1.5 * 64 / 352 ), basic( 'LCIRCLE K#ffffff', { map: text( 'CIRCLE K', '#ffffff' ), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide } ) ); lm.position.set( tx + nx * 0.19, yg + 4.68, tz + nz * 0.19 ); lm.rotation.y = ry; grp.add( lm );

		}

	}

	for ( const [ mat, G ] of parts ) { const m = new THREE.Mesh( G.length > 1 ? mergeGeometries( G.map( g => g.index ? g.toNonIndexed() : g ) ) : G[ 0 ], mat ); m.castShadow = true; m.receiveShadow = true; grp.add( m ); }
	return { grp, solid, rect: { mx, mz, ax, az, len, wid, y0, yb, br: null } };

}
