import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { buildFlags } from './flags.js';

// Vabaduse väljak (Freedom Square), built by hand (Martin, 7 Dec 2026: "tee Vabaduse väljak täiesti ilusti korda").
// Everything is measured, nothing guessed: OpenStreetMap outlines and parts (ways below), the 1 m lidar surface model
// (Maa- ja Ruumiamet, sheet 588542: terrace 21.3 m, square 17.7..18.3, stair well 14.5, ramp floor 13..19, church roofs) and the
// 10 cm orthophoto of 2023 (paving joints, the dark band, the masts, the glass hall). Game x = E - 542000, z = 6589000 - N.
//   - the War of Independence Victory Column (2009): a 23.5 m shaft of frosted glass plates with the Cross of Liberty on top,
//     on its granite terrace on the slope of Harjumägi, five Estonian flags, the stair down to the square, the retaining walls
//   - the square: pale granite slabs, the dark band that marks the outline of the old bastion, the strip of setts, the steps down
//     to the glass hall on the south side, nine 18 m light masts along the east edge
//   - the glass hall and the bus stop "Vabaduse väljak" along its street front (OSM shelter 1091322874)
//   - Jaani kirik (St John's, 1867): every part OSM maps (heights, roofs), yellow plaster, white trim, the tower and its spire
//   - the Estonian and Ukrainian flag on the front of Vabaduse väljak 10 (a banner since 2022, ERR 11 Jun 2026)
//   - the mouth of Harju tänav: setts, granite bollards, the low walls of the ruin garden
//   - the underground car park's ramp in its trench, the stair well of the passage under the terrace
// The terrace, the stairs, the stair well and the ramp lay their own ground (hook on world.ground, the world's ground is masked
// there: Malls.addMask); the map's block of the church is cut away (CUTS, world.js passages).

const CX = 232, CZ = 322, NEAR = 650, SHOW = 1300;

// ---------- data ----------
// Jaani kirik, OSM building:parts: [ height, min height, roof height, roof shape, outline ]
const CHURCH = [
	[ 19.5, 0, 7.5, 'hall', [ 285.7, 316.4, 292.6, 317.9, 294.5, 318.4, 302.1, 320.1, 312.4, 322.4, 318.7, 323.7, 320.6, 324.2, 327.4, 325.7, 329.2, 326.1, 328.8, 327.9, 327.4, 334.4, 327.3, 335.0, 326.7, 334.9, 324.2, 345.6, 325.0, 345.8, 323.9, 350.8, 323.5, 352.6, 321.7, 352.1, 315.0, 350.7, 313.1, 350.3, 306.7, 348.8, 296.2, 346.5, 289.1, 344.9, 287.2, 344.5, 279.9, 342.9, 278.1, 342.6, 278.6, 340.5, 279.7, 335.4, 282.0, 324.9, 283.6, 317.9, 284.0, 316.0 ] ], // way 762461295
	[ 24, 0, 4, 'nave', [ 282.0, 324.9, 326.7, 334.9, 327.3, 335.0, 325.0, 345.8, 279.7, 335.4, 273.6, 334.0, 274.9, 328.5, 276.0, 323.6 ] ], // way 762472781
	[ 12, 0, 3, 'transept', [ 303.9, 312.2, 302.1, 320.1, 296.2, 346.5, 294.5, 354.1, 305.0, 356.5, 306.7, 348.8, 312.4, 322.4, 314.1, 314.4 ] ], // way 762461308
	[ 15, 0, 3, 'apse', [ 325.0, 345.8, 327.9, 346.4, 331.8, 344.4, 333.1, 338.5, 329.7, 334.9, 327.4, 334.4, 325.8, 334.0, 321.1, 335.8, 319.8, 341.7, 322.4, 345.1, 324.2, 345.6 ] ], // way 762461294
	[ 48, 0, 18, 'tower', [ 276.4, 325.8, 281.4, 327.0, 279.8, 333.6, 274.9, 332.5 ] ], // way 762461293
];
// the buttresses (ways 762461296..307, 12 m) and the tower's corner pinnacles (762472782..785, 28..33 m)
const BUTTRESS = [ [ 282.8, 315.8, 284.0, 316.0, 283.6, 317.9, 282.4, 317.6 ], [ 278.1, 342.6, 278.6, 340.5, 277.2, 340.2, 276.7, 342.3 ], [ 278.1, 342.6, 279.9, 342.9, 279.6, 344.3, 277.8, 344.0 ], [ 287.2, 344.5, 289.1, 344.9, 288.7, 346.5, 286.8, 346.0 ], [ 313.1, 350.3, 315.0, 350.7, 314.7, 352.1, 312.8, 351.7 ], [ 321.4, 353.6, 321.7, 352.1, 323.5, 352.6, 323.2, 354.0 ], [ 323.9, 350.8, 325.4, 351.1, 325.0, 352.9, 323.5, 352.6 ], [ 327.4, 325.7, 329.2, 326.1, 329.5, 324.6, 327.7, 324.2 ], [ 329.2, 326.1, 328.8, 327.9, 330.4, 328.2, 330.8, 326.4 ], [ 319.0, 322.1, 320.9, 322.5, 320.6, 324.2, 318.7, 323.7 ], [ 292.6, 317.9, 293.0, 316.4, 294.9, 316.8, 294.5, 318.4 ], [ 284.0, 316.0, 285.7, 316.4, 286.1, 314.9, 284.3, 314.5 ] ];
const PINNACLE = [ [ 276.4, 325.8, 277.8, 326.2, 277.5, 327.7, 276.1, 327.4 ], [ 280.0, 326.7, 281.4, 327.0, 281.0, 328.5, 279.6, 328.2 ], [ 275.2, 331.0, 276.6, 331.3, 276.3, 332.8, 274.9, 332.5 ], [ 278.8, 331.8, 280.2, 332.1, 279.8, 333.6, 278.4, 333.3 ] ];
// the church's axis (west to east, the nave's long walls) and its outline (way 26889455)
const CU = [ 0.9763, 0.2165 ], CV = [ - 0.2165, 0.9763 ];
const OUTLINE = [ 331.8, 344.4, 333.1, 338.5, 329.7, 334.9, 327.4, 334.4, 328.8, 327.9, 330.4, 328.2, 330.8, 326.4, 329.2, 326.1, 329.5, 324.6, 327.7, 324.2, 327.4, 325.7, 320.6, 324.2, 320.9, 322.5, 319.0, 322.1, 318.7, 323.7, 312.4, 322.4, 314.1, 314.4, 303.9, 312.2, 302.1, 320.1, 294.5, 318.4, 294.9, 316.8, 293.0, 316.4, 292.6, 317.9, 285.7, 316.4, 286.1, 314.9, 284.3, 314.5, 284.0, 316.0, 282.8, 315.8, 282.4, 317.6, 283.6, 317.9, 282.0, 324.9, 276.0, 323.6, 274.9, 328.5, 273.6, 334.0, 279.7, 335.4, 278.6, 340.5, 277.2, 340.2, 276.7, 342.3, 278.1, 342.6, 277.8, 344.0, 279.6, 344.3, 279.9, 342.9, 287.2, 344.5, 286.8, 346.0, 288.7, 346.5, 289.1, 344.9, 296.2, 346.5, 294.5, 354.1, 305.0, 356.5, 306.7, 348.8, 313.1, 350.3, 312.8, 351.7, 314.7, 352.1, 315.0, 350.7, 321.7, 352.1, 321.4, 353.6, 323.2, 354.0, 323.5, 352.6, 325.0, 352.9, 325.4, 351.1, 323.9, 350.8, 325.0, 345.8, 327.9, 346.4 ];
// the square (way 8075399, pedestrian area, setts and granite)
const SQUARE = [ 194.4, 285.3, 194.4, 283.0, 194.0, 280.4, 199.6, 280.3, 201.8, 280.3, 209.8, 279.1, 252.5, 276.9, 264.4, 276.0, 264.9, 279.7, 264.9, 281.5, 264.8, 299.9, 264.8, 301.5, 265.5, 321.9, 265.3, 333.1, 265.2, 341.4, 265.2, 347.4, 265.4, 352.0, 265.6, 381.3, 265.7, 391.9, 259.3, 391.7, 252.5, 391.6, 206.1, 385.9, 201.6, 382.9, 195.5, 382.6, 195.4, 374.2, 195.4, 372.9, 195.4, 371.7, 195.3, 369.7, 195.3, 368.3, 183.8, 374.1, 178.1, 362.7, 177.3, 361.1, 168.0, 342.2, 193.7, 327.8, 193.7, 319.3, 193.7, 317.0, 189.4, 315.6, 191.7, 307.8, 194.2, 299.8, 194.2, 289.6, 194.2, 288.9, 194.3, 286.9 ];
// Harju tänav from the square into the Old Town (way 60100466) and the ruin garden's walls (516115270, 516115272)
const HARJU = [ 201.8, 280.3, 202.9, 228.6, 203.6, 222.9, 204.7, 214.3 ];
const RUINS = [ [ 172.3, 217.1, 185.1, 217.7, 185.6, 210.6, 182.6, 210.4, 182.8, 202.4, 185.8, 202.6, 186.3, 198.1, 177.9, 196.0 ], [ 197.6, 191.2, 200.3, 191.6, 197.3, 212.8, 195.0, 212.7, 194.7, 218.4 ] ];
// the column (OSM node 618451610 and the lidar's peak), its terrace and stairs (ways 96205329, 96205326), the stair well of the
// passage (601136875, lidar 14.5 m) and the car park ramp's trench (lidar 13.0 .. 19.0 m), traced on the orthophoto
const COLUMN = [ 168.2, 299.3 ];
const TER_Y = 21.35, SQ_Y = 18.4, WELL_Y = 14.5, P2_Y = 21.9;
const TERRACE = [ [ 161.4, 310.3 ], [ 167.4, 289.2 ], [ 189.6, 288.9 ], [ 189.6, 298.4 ], [ 187.5, 297.8 ], [ 182.8, 313.6 ], [ 178.9, 312.4 ], [ 178.2, 315.0 ], [ 173.0, 313.6 ], [ 171.3, 313.1 ] ];
const STAIRS = [ [ 194.2, 299.8 ], [ 191.7, 307.8 ], [ 189.4, 315.6 ], [ 182.8, 313.6 ], [ 185.1, 305.7 ], [ 187.5, 297.8 ] ];
const WELL = [ [ 189.6, 288.9 ], [ 194.2, 288.9 ], [ 194.2, 299.8 ], [ 189.6, 298.4 ] ];
const TRENCH = [ [ 181.8, 315.2 ], [ 189.4, 315.6 ], [ 193.7, 317.0 ], [ 193.7, 327.8 ], [ 168.0, 342.2 ], [ 165.6, 339.6 ], [ 179.6, 328.8 ], [ 180.6, 321.0 ] ];
const LAWN = [ [ 171.3, 313.1 ], [ 173.0, 313.6 ], [ 178.2, 315.0 ], [ 178.9, 312.4 ], [ 182.8, 313.6 ], [ 181.8, 315.2 ], [ 180.6, 321.0 ], [ 179.6, 328.8 ], [ 165.6, 339.6 ], [ 159.0, 332.0 ], [ 158.0, 318.0 ] ];
// stairs: bottom edge on the square, top edge on the terrace; 21 steps (OSM)
const ST_B = [ 194.2, 299.8 ], ST_N = [ - 0.9568, - 0.2907 ], ST_RUN = 6.99, ST_D = [ - 0.2907, 0.9568 ];
// the ramp down to the car park: from the parking lot (south-west end) to the trench's floor
const RA = [ 167.4, 340.4 ], RB = [ 183.6, 322.6 ], RA_Y = 19.0, RB_Y = 13.4;
// the glass hall over the sunken end of the square and the bus stop along its street front (ways 95258785, 1091322874)
const HALL_N = [ [ 206.6, 376.8 ], [ 252.6, 381.1 ] ], HALL_S = [ [ 206.1, 385.9 ], [ 252.5, 391.6 ] ], STOP_S = [ [ 206.4, 389.0 ], [ 251.4, 395.3 ] ];
// light masts (OSM street_lamp, height 18, lamp_type led, direction 270: the arm over the square)
const MASTS = [ [ 253.9, 294.2 ], [ 254.0, 306.6 ], [ 254.2, 318.3 ], [ 254.5, 330.4 ], [ 254.8, 342.3 ], [ 254.8, 354.4 ], [ 255.4, 366.2 ], [ 254.8, 379.7 ], [ 255.5, 390.5 ] ];
// the flagpoles on the terrace (OSM man_made=flagpole, country EE, lit)
const FLAGPOLES = [ [ 172.9, 291.9 ], [ 175.1, 292.5 ], [ 177.4, 293.2 ], [ 179.4, 293.9 ], [ 181.7, 294.5 ] ];
// Vabaduse väljak 10: its front to the square (way 200852799), the banner on it (photo ERR 11 Jun 2026: one floor clear under it
// and one over it, Ukraine's flag at the left, Estonia's at the right)
const VV10 = [ [ 209.8, 279.1 ], [ 252.5, 276.9 ] ];
const BANNER = { from: 7.0, w: 25.5, y0: 9.6, h: 12.6, ua: 10.2 }; // (its right edge read off the facade photo, 32.5 m from the west corner)
// the dark band across the square: the outline of the bastion that stood here (orthophoto)
const BAND = [ [ 194.2, 320.4 ], [ 218.5, 303.2 ], [ 247.0, 331.5 ], [ 252.6, 321.8 ] ];
const SETTS = [ 198.5, 205.0 ]; // the strip of setts down the square (x)

// ---------- small helpers ----------
const inPoly = ( Q, x, z ) => { let c = false; for ( let i = 0, j = Q.length - 1; i < Q.length; j = i ++ ) if ( ( Q[ i ][ 1 ] > z ) !== ( Q[ j ][ 1 ] > z ) && x < ( Q[ j ][ 0 ] - Q[ i ][ 0 ] ) * ( z - Q[ i ][ 1 ] ) / ( Q[ j ][ 1 ] - Q[ i ][ 1 ] ) + Q[ i ][ 0 ] ) c = ! c; return c; };
const pairs = A => { const o = []; for ( let i = 0; i < A.length; i += 2 ) o.push( [ A[ i ], A[ i + 1 ] ] ); return o; };
const SQ = pairs( SQUARE ), OUT = pairs( OUTLINE ), HJ = pairs( HARJU );
const hull = pts => {

	const P = pts.slice().sort( ( a, b ) => a[ 0 ] - b[ 0 ] || a[ 1 ] - b[ 1 ] );
	const cr = ( o, a, b ) => ( a[ 0 ] - o[ 0 ] ) * ( b[ 1 ] - o[ 1 ] ) - ( a[ 1 ] - o[ 1 ] ) * ( b[ 0 ] - o[ 0 ] );
	const lo = [], up = [];
	for ( const p of P ) { while ( lo.length >= 2 && cr( lo[ lo.length - 2 ], lo[ lo.length - 1 ], p ) <= 0 ) lo.pop(); lo.push( p ); }
	for ( let i = P.length - 1; i >= 0; i -- ) { const p = P[ i ]; while ( up.length >= 2 && cr( up[ up.length - 2 ], up[ up.length - 1 ], p ) <= 0 ) up.pop(); up.push( p ); }
	return lo.slice( 0, - 1 ).concat( up.slice( 0, - 1 ) );

};
const grow = ( poly, d ) => { const cx = poly.reduce( ( a, p ) => a + p[ 0 ], 0 ) / poly.length, cz = poly.reduce( ( a, p ) => a + p[ 1 ], 0 ) / poly.length; return poly.map( p => { const L = Math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) || 1; return [ p[ 0 ] + ( p[ 0 ] - cx ) / L * d, p[ 1 ] + ( p[ 1 ] - cz ) / L * d ]; } ); };
const CHURCH_HULL = grow( hull( OUT ), 1.0 );
// a polygon as small triangles (edges under maxE), each [ [ x, z ] x 3 ], counter-clockwise in x / z
function tessellate( Q, maxE ) {

	const out = [], split = ( p, q, r ) => {

		const e = [ [ p, q ], [ q, r ], [ r, p ] ].map( ( [ u, v ] ) => Math.hypot( u[ 0 ] - v[ 0 ], u[ 1 ] - v[ 1 ] ) ), m = Math.max( ...e );
		if ( m < maxE ) { out.push( [ p, q, r ] ); return; }
		const k = e.indexOf( m ), [ A, B, Cc ] = k === 0 ? [ p, q, r ] : k === 1 ? [ q, r, p ] : [ r, p, q ], mid = [ ( A[ 0 ] + B[ 0 ] ) / 2, ( A[ 1 ] + B[ 1 ] ) / 2 ];
		split( A, mid, Cc ); split( mid, B, Cc );

	};
	for ( const [ i, j, k ] of THREE.ShapeUtils.triangulateShape( Q.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) ), [] ) ) {

		const a = Q[ i ], b = Q[ j ], c = Q[ k ], cr = ( b[ 0 ] - a[ 0 ] ) * ( c[ 1 ] - a[ 1 ] ) - ( b[ 1 ] - a[ 1 ] ) * ( c[ 0 ] - a[ 0 ] );
		if ( cr > 0 ) split( a, b, c ); else split( a, c, b );

	}
	return out;

}
// the map's block of the church goes: ours stands there (a convex prism in the passage format, src/passages.js)
export const CUTS = [ CHURCH_HULL, [ [ 184.4, 288.4 ], [ 194.8, 288.4 ], [ 194.8, 300.4 ], [ 184.4, 297.4 ] ] ].map( h => [ 'P', 1000, ...h.flat().map( v => + v.toFixed( 2 ) ) ] ); // (and the map's block over the stair well)

// the places that lay their own ground
function ownY( x, z ) {

	if ( x < 155 || x > 196 || z < 286 || z > 345 ) return null;
	if ( inPoly( STAIRS, x, z ) ) { const t = ( ( x - ST_B[ 0 ] ) * ST_N[ 0 ] + ( z - ST_B[ 1 ] ) * ST_N[ 1 ] ) / ST_RUN; return SQ_Y + ( TER_Y - SQ_Y ) * Math.max( 0, Math.min( 1, t ) ); }
	if ( inPoly( TERRACE, x, z ) ) return TER_Y;
	if ( inPoly( WELL, x, z ) ) return WELL_Y;
	if ( inPoly( TRENCH, x, z ) ) { const dx = RB[ 0 ] - RA[ 0 ], dz = RB[ 1 ] - RA[ 1 ], t = ( ( x - RA[ 0 ] ) * dx + ( z - RA[ 1 ] ) * dz ) / ( dx * dx + dz * dz ); return RA_Y + ( RB_Y - RA_Y ) * Math.max( 0, Math.min( 1, t ) ); }
	return null;

}
const inLawn = ( x, z ) => x > 155 && x < 185 && z > 310 && z < 342 && inPoly( LAWN, x, z );

// trees and street furniture: none on the terrace, in the trench, inside the church, under the masts and in the glass hall
export function clearAt( x, z ) {

	if ( x < 150 || x > 340 || z < 270 || z > 400 ) return false;
	if ( ownY( x, z ) !== null ) return true;
	if ( x > 270 && inPoly( CHURCH_HULL, x, z ) ) return true;
	for ( const m of MASTS ) if ( Math.abs( x - m[ 0 ] ) < 2.5 && Math.abs( z - m[ 1 ] ) < 2.5 ) return true;
	if ( z > 375 && x > 204 && x < 254 && z < 397 ) return true;
	return false;

}

// the map's own surfaces (base map squares, footways) are not drawn where we lay our own ground
export function ownAt( x, z ) { return ownY( x, z ) !== null || inLawn( x, z ); }

// ---------- textures ----------
function canvasTex( w, h, draw, repeat = true ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c );
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	return t;

}
let seed = 7;
const rnd = () => ( seed = ( seed * 16807 ) % 2147483647 ) / 2147483647;
const noise = ( x, w, h, n, a ) => { for ( let i = 0; i < n; i ++ ) { const v = ( rnd() - 0.5 ) * a; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; x.fillRect( rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5 ); } };

// the square's own picture: one texture over the whole place, 16 px a metre (joints, the band, the setts, the steps)
const SQ_BB = [ 156, 274, 268, 398 ], SQ_PX = 16;
function squareTex() {

	const [ x0, z0, x1, z1 ] = SQ_BB, P = SQ_PX, W = ( x1 - x0 ) * P, H = ( z1 - z0 ) * P;
	return canvasTex( W, H, ( c ) => {

		const X = x => ( x - x0 ) * P, Z = z => ( z - z0 ) * P;
		c.fillStyle = '#c4c3bd'; c.fillRect( 0, 0, W, H );
		// granite slabs, 3.3 m along x, 1.5 m along z, every row shifted (the orthophoto's joints), each a touch different
		for ( let z = 276; z < z1; z += 1.5 ) {

			const off = ( Math.round( ( z - 276 ) / 1.5 ) % 3 ) * 1.1;
			for ( let x = 190 - off; x < x1; x += 3.3 ) { const l = 0.95 + rnd() * 0.08, g = 196 * l | 0; c.fillStyle = `rgb(${ g },${ g - 1 },${ g - 6 })`; c.fillRect( X( x ), Z( z ), 3.3 * P - 1, 1.5 * P - 1 ); }

		}
		noise( c, W, H, 90000, 26 );
		// the dark band (grey granite, 2.2 m)
		c.strokeStyle = '#7d7f7c'; c.lineWidth = 2.2 * P; c.lineJoin = 'miter'; c.beginPath();
		BAND.forEach( ( p, i ) => i ? c.lineTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) : c.moveTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) ); c.stroke();
		c.strokeStyle = 'rgba(40,40,40,0.35)'; c.lineWidth = 1; c.stroke();
		// the strip of setts: small square stones in rows
		const sx0 = X( SETTS[ 0 ] ), sx1 = X( SETTS[ 1 ] );
		c.fillStyle = '#8f8b84'; c.fillRect( sx0, 0, sx1 - sx0, H );
		for ( let y = 0; y < H; y += 2.4 ) for ( let x = sx0 + ( ( y / 2.4 ) % 2 ) * 1.2; x < sx1; x += 2.4 ) { const l = 0.75 + rnd() * 0.45; c.fillStyle = `rgb(${ 150 * l | 0 },${ 145 * l | 0 },${ 138 * l | 0 })`; c.fillRect( x, y, 2, 2 ); }
		// the steps down to the glass hall: risers every 0.75 m between the stair (way 136279281) and the east wall
		for ( let z = 352.5; z < 377.5; z += 0.75 ) { c.fillStyle = 'rgba(70,70,68,0.55)'; c.fillRect( X( 207 ), Z( z ), X( 252 ) - X( 207 ), 3 ); c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect( X( 207 ), Z( z ) + 3, X( 252 ) - X( 207 ), 2 ); }
		// the terrace and the stair: dark grey granite
		c.fillStyle = '#717376';
		for ( const Q of [ TERRACE ] ) { c.beginPath(); Q.forEach( ( p, i ) => i ? c.lineTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) : c.moveTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) ); c.fill(); }
		for ( let k = 0; k < 900; k ++ ) { const x = 160 + rnd() * 35, z = 287 + rnd() * 30; if ( inPoly( TERRACE, x, z ) ) { c.fillStyle = `rgba(${ rnd() > 0.5 ? '255,255,255' : '0,0,0' },0.05)`; c.fillRect( X( x ), Z( z ), 1.2 * P, 0.6 * P ); } }
		c.strokeStyle = 'rgba(20,20,22,0.45)'; c.lineWidth = 1;
		for ( let x = 160; x < 196; x += 1.2 ) { c.beginPath(); c.moveTo( X( x ), Z( 286 ) ); c.lineTo( X( x ), Z( 316 ) ); c.stroke(); }
		for ( let z = 286; z < 316; z += 0.6 ) { c.beginPath(); c.moveTo( X( 160 ), Z( z ) ); c.lineTo( X( 196 ), Z( z ) ); c.stroke(); }
		// the lawn south of the terrace and its granite path along the trench
		c.save(); c.beginPath(); LAWN.forEach( ( p, i ) => i ? c.lineTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) : c.moveTo( X( p[ 0 ] ), Z( p[ 1 ] ) ) ); c.closePath(); c.clip();
		c.fillStyle = '#55803a'; c.fillRect( 0, 0, W, H );
		for ( let k = 0; k < 30000; k ++ ) { c.fillStyle = rnd() > 0.5 ? 'rgba(120,170,70,0.35)' : 'rgba(30,60,20,0.3)'; c.fillRect( X( 156 + rnd() * 30 ), Z( 310 + rnd() * 33 ), 1.5, 2.5 ); }
		c.strokeStyle = '#717376'; c.lineWidth = 2.6 * P; c.beginPath(); c.moveTo( X( 181.0 ), Z( 316 ) ); c.lineTo( X( 179.6 ), Z( 328.8 ) ); c.lineTo( X( 165.6 ), Z( 339.6 ) ); c.stroke();
		c.restore();

	}, false );

}

// frosted glass plates of the column: pale, faintly green, a fine dark joint round every plate (2 x 18 plates a face)
const glassTex = () => canvasTex( 128, 512, ( x, w, h ) => {

	x.fillStyle = '#d7dfdb'; x.fillRect( 0, 0, w, h );
	for ( let i = 0; i < 2; i ++ ) for ( let j = 0; j < 8; j ++ ) { const l = 0.94 + rnd() * 0.09; x.fillStyle = `rgb(${ 212 * l | 0 },${ 222 * l | 0 },${ 216 * l | 0 })`; x.fillRect( i * 64 + 2, j * 64 + 2, 60, 60 ); }
	noise( x, w, h, 3000, 14 );
	x.fillStyle = 'rgba(70,84,80,0.7)'; for ( let i = 0; i <= 2; i ++ ) x.fillRect( i * 64 - 1, 0, 2, h ); for ( let j = 0; j <= 8; j ++ ) x.fillRect( 0, j * 64 - 1, w, 2 );

} );

// dark polished granite (walls, the column's plinth)
const graniteTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#9fa1a4'; x.fillRect( 0, 0, w, h );
	noise( x, w, h, 9000, 40 );
	x.fillStyle = 'rgba(15,15,16,0.7)'; for ( let r = 0; r < 4; r ++ ) x.fillRect( 0, r * 64, w, 1.5 ); for ( let r = 0; r < 4; r ++ ) for ( let k = 0; k < 2; k ++ ) x.fillRect( ( k * 128 + ( r % 2 ) * 64 ) % w, r * 64, 1.5, 64 );

} );

// limestone: the ruin walls, the passage's walls
const limeTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#bdb6a4'; x.fillRect( 0, 0, w, h );
	for ( let r = 0; r < 10; r ++ ) for ( let c = 0; c < 6; c ++ ) { const l = 0.85 + rnd() * 0.2, o = r % 2 ? 22 : 0; x.fillStyle = `rgb(${ 196 * l | 0 },${ 188 * l | 0 },${ 168 * l | 0 })`; x.fillRect( c * 44 + o - 22, r * 26, 42 + rnd() * 6, 24 ); }
	noise( x, w, h, 7000, 30 );

} );

// setts for Harju tänav: rows of small grey granite stones
const settTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#5e5b56'; x.fillRect( 0, 0, w, h );
	for ( let r = 0; r < 16; r ++ ) for ( let c = 0; c < 17; c ++ ) { const l = 0.75 + rnd() * 0.45; x.fillStyle = `rgb(${ 150 * l | 0 },${ 146 * l | 0 },${ 140 * l | 0 })`; x.beginPath(); x.roundRect( c * 16 + ( r % 2 ) * 8 - 8 + 1, r * 16 + 1, 14, 14, 3 ); x.fill(); }
	noise( x, w, h, 5000, 30 );

} );

// the church's walls: yellow plaster, a grey plinth, tall round-arched windows with white frames, a white cornice (one bay, 4.6 x 12 m)
const hallTex = () => canvasTex( 256, 668, ( x, w, h ) => {

	const M = 256 / 4.6, Y = m => h - m * M;
	x.fillStyle = '#e9b949'; x.fillRect( 0, 0, w, h );
	noise( x, w, h, 7000, 16 );
	x.fillStyle = '#9b958b'; x.fillRect( 0, Y( 0.9 ), w, 0.9 * M );
	x.fillStyle = '#f3efe4'; x.fillRect( 0, Y( 12 ), w, 0.55 * M ); x.fillRect( 0, Y( 0.95 ), w, 0.12 * M );
	// window: 1.6 m wide, from 3.2 to 9.6 m, half-round head, white frame
	const cx = w / 2, ww = 1.6 * M, top = Y( 9.6 ), bot = Y( 3.2 ), r = ww / 2;
	const arch = ( g, k ) => { x.beginPath(); x.moveTo( cx - r - g, bot + k ); x.lineTo( cx - r - g, top + r ); x.arc( cx, top + r, r + g, Math.PI, 0 ); x.lineTo( cx + r + g, bot + k ); x.closePath(); };
	x.fillStyle = '#f5f1e6'; arch( 0.28 * M, 0.3 * M ); x.fill();
	x.fillStyle = '#2d3a46'; arch( 0, 0 ); x.fill();
	x.fillStyle = 'rgba(140,170,190,0.35)'; for ( let k = 0; k < 7; k ++ ) x.fillRect( cx - r, top + r + k * ( bot - top - r ) / 7, ww, 1.5 );
	x.fillStyle = '#e8e4da'; x.fillRect( cx - 1.5, top, 3, bot - top ); x.fillRect( cx - r, top + r + ( bot - top - r ) * 0.45, ww, 3 );

} );

// the clerestory over the aisle roofs: plaster with small round windows (one bay)
const clereTex = () => canvasTex( 256, 445, ( x, w, h ) => {

	const M = 256 / 4.6;
	x.fillStyle = '#e9b949'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 4000, 16 );
	x.fillStyle = '#f3efe4'; x.fillRect( 0, 0, w, 0.5 * M );
	x.fillStyle = '#f5f1e6'; x.beginPath(); x.arc( w / 2, h * 0.55, 0.75 * M, 0, 7 ); x.fill();
	x.fillStyle = '#2d3a46'; x.beginPath(); x.arc( w / 2, h * 0.55, 0.55 * M, 0, 7 ); x.fill();

} );

// the tower (one face, 30 m): plinth, the west door's level, a window, a round clock window, the belfry's three arched louvres,
// white corner quoins and the cornice
const towerTex = () => canvasTex( 256, 1280, ( x, w, h ) => {

	const M = h / 30, Y = m => h - m * M;
	x.fillStyle = '#e9b949'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 12000, 16 );
	x.fillStyle = '#9b958b'; x.fillRect( 0, Y( 0.9 ), w, 0.9 * M );
	x.fillStyle = '#f3efe4';
	for ( let m = 1; m < 29; m += 1.1 ) { x.fillRect( 0, Y( m + 0.55 ), m % 2.2 < 1.1 ? 0.7 * M : 0.45 * M, 0.5 * M ); x.fillRect( w - ( m % 2.2 < 1.1 ? 0.7 * M : 0.45 * M ), Y( m + 0.55 ), w, 0.5 * M ); }
	x.fillRect( 0, Y( 12.4 ), w, 0.35 * M ); x.fillRect( 0, Y( 19.4 ), w, 0.4 * M ); x.fillRect( 0, Y( 29.2 ), w, 1.2 * M );
	const arch = ( cx, b, t, r, col ) => { x.fillStyle = col; x.beginPath(); x.moveTo( cx - r, Y( b ) ); x.lineTo( cx - r, Y( t ) + r ); x.arc( cx, Y( t ) + r, r, Math.PI, 0 ); x.lineTo( cx + r, Y( b ) ); x.closePath(); x.fill(); };
	// a tall window over the door, the round clock window, the belfry louvres (dark red-brown as on the photos)
	arch( w / 2, 7.6, 11.6, 0.55 * M, '#f5f1e6' ); arch( w / 2, 7.8, 11.4, 0.4 * M, '#2d3a46' );
	x.fillStyle = '#f5f1e6'; x.beginPath(); x.arc( w / 2, Y( 15.6 ), 1.05 * M, 0, 7 ); x.fill();
	x.fillStyle = '#2b2f33'; x.beginPath(); x.arc( w / 2, Y( 15.6 ), 0.8 * M, 0, 7 ); x.fill();
	x.strokeStyle = '#d8b25a'; x.lineWidth = 3; x.beginPath(); x.moveTo( w / 2, Y( 15.6 ) ); x.lineTo( w / 2, Y( 16.2 ) ); x.moveTo( w / 2, Y( 15.6 ) ); x.lineTo( w / 2 + 0.4 * M, Y( 15.5 ) ); x.stroke();
	for ( const k of [ - 1, 0, 1 ] ) { arch( w / 2 + k * 1.45 * M, 21.0, 27.2, 0.6 * M, '#f5f1e6' ); arch( w / 2 + k * 1.45 * M, 21.2, 27.0, 0.45 * M, '#6b2b22' ); x.fillStyle = 'rgba(30,10,8,0.55)'; for ( let s = 21.4; s < 26.6; s += 0.45 ) x.fillRect( w / 2 + k * 1.45 * M - 0.45 * M, Y( s ), 0.9 * M, 2 ); }

} );

// metal roofs: grey-green standing seams
const roofTex = () => canvasTex( 128, 128, ( x, w, h ) => {

	x.fillStyle = '#7f908b'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 2500, 18 );
	x.fillStyle = 'rgba(40,50,48,0.35)'; for ( let i = 0; i < 4; i ++ ) x.fillRect( i * 32, 0, 2, h );

} );

// the banner: Ukraine's flag and Estonia's side by side, one cloth (fabric seams, grommets at the edge)
const bannerTex = () => canvasTex( 2048, 1160, ( x, w, h ) => {

	const ua = Math.round( w * BANNER.ua / BANNER.w );
	x.fillStyle = '#0057b7'; x.fillRect( 0, 0, ua, h / 2 );
	x.fillStyle = '#ffd500'; x.fillRect( 0, h / 2, ua, h / 2 );
	x.fillStyle = '#1f6fd0'; x.fillRect( ua, 0, w - ua, h / 3 );
	x.fillStyle = '#121212'; x.fillRect( ua, h / 3, w - ua, h / 3 );
	x.fillStyle = '#f4f4f2'; x.fillRect( ua, 2 * h / 3, w - ua, h / 3 + 1 );
	// cloth: soft vertical folds, the welded seams every 1.6 m, grommets
	for ( let i = 0; i < w; i += 2 ) { const a = Math.sin( i / w * 61 ) * 0.035 + Math.sin( i / w * 23 + 1 ) * 0.03; x.fillStyle = a > 0 ? `rgba(255,255,255,${ a })` : `rgba(0,0,0,${ - a })`; x.fillRect( i, 0, 2, h ); }
	x.fillStyle = 'rgba(0,0,0,0.12)'; for ( let i = 1; i < 15; i ++ ) x.fillRect( Math.round( i * w / 15 ), 0, 2, h );
	x.fillStyle = 'rgba(60,60,60,0.8)'; for ( let i = 12; i < w; i += 64 ) { x.fillRect( i, 6, 8, 8 ); x.fillRect( i, h - 14, 8, 8 ); }
	noise( x, w, h, 20000, 10 );

}, false );

// "EESTI VABADUSSÕDA 1918–1920" along the top of the trench's far wall (bronze letters on black granite)
const inscriptionTex = () => canvasTex( 2048, 128, ( x, w, h ) => {

	x.fillStyle = '#1d1f22'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 6000, 22 );
	x.fillStyle = '#c9a25b'; x.font = '600 74px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
	x.fillText( 'EESTI VABADUSSÕDA 1918 – 1920', w / 2, h / 2 + 4 );

}, false );

// the bus stop's fascia
const stopTex = () => canvasTex( 1024, 64, ( x, w, h ) => {

	x.fillStyle = '#e9ecee'; x.fillRect( 0, 0, w, h );
	x.fillStyle = '#1f2a33'; x.font = '600 40px Arial, sans-serif'; x.textBaseline = 'middle';
	for ( const k of [ 0.08, 0.58 ] ) x.fillText( 'VABADUSE VÄLJAK', w * k, h / 2 + 2 );

}, false );

// ---------- geometry ----------
class Geo {

	constructor() { this.p = []; this.c = []; this.u = []; }
	tri( a, b, c, col, uv ) { this.p.push( ...a, ...b, ...c ); for ( let k = 0; k < 3; k ++ ) this.c.push( col.r, col.g, col.b ); this.u.push( ...( uv || [ 0, 0, 0, 0, 0, 0 ] ) ); }
	quad( a, b, c, d, col, uv ) { this.tri( a, b, c, col, uv && [ ...uv[ 0 ], ...uv[ 1 ], ...uv[ 2 ] ] ); this.tri( a, c, d, col, uv && [ ...uv[ 0 ], ...uv[ 2 ], ...uv[ 3 ] ] ); }
	// an upright box: centre ( cx, cz ), u = along (unit), l x w x h, bottom at y0
	box( cx, cz, y0, ux, uz, l, w, h, col ) {

		const vx = - uz, vz = ux, P = ( a, b, y ) => [ cx + ux * a + vx * b, y, cz + uz * a + vz * b ];
		const A = l / 2, B = w / 2, y1 = y0 + h;
		const c = [ P( - A, - B, y0 ), P( A, - B, y0 ), P( A, B, y0 ), P( - A, B, y0 ), P( - A, - B, y1 ), P( A, - B, y1 ), P( A, B, y1 ), P( - A, B, y1 ) ];
		const f = ( a, b, cc, d ) => this.quad( c[ a ], c[ b ], c[ cc ], c[ d ], col, [ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ] ] );
		f( 4, 7, 6, 5 ); f( 0, 1, 2, 3 ); f( 0, 4, 5, 1 ); f( 1, 5, 6, 2 ); f( 2, 6, 7, 3 ); f( 3, 7, 4, 0 );

	}
	// a wall strip along a line, bottom and top per end
	strip( a, b, y0a, y1a, y0b, y1b, th, col, uvScale ) {

		const L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1, nx = ( b[ 1 ] - a[ 1 ] ) / L * th / 2, nz = - ( b[ 0 ] - a[ 0 ] ) / L * th / 2;
		const s = uvScale || 0;
		for ( const sg of [ 1, - 1 ] ) {

			const A0 = [ a[ 0 ] + nx * sg, y0a, a[ 1 ] + nz * sg ], A1 = [ a[ 0 ] + nx * sg, y1a, a[ 1 ] + nz * sg ], B0 = [ b[ 0 ] + nx * sg, y0b, b[ 1 ] + nz * sg ], B1 = [ b[ 0 ] + nx * sg, y1b, b[ 1 ] + nz * sg ];
			const uv = s ? [ [ 0, y0a / s ], [ L / s, y0b / s ], [ L / s, y1b / s ], [ 0, y1a / s ] ] : null;
			if ( sg > 0 ) this.quad( A0, B0, B1, A1, col, uv ); else this.quad( B0, A0, A1, B1, col, uv && [ uv[ 1 ], uv[ 0 ], uv[ 3 ], uv[ 2 ] ] );

		}
		this.quad( [ a[ 0 ] + nx, y1a, a[ 1 ] + nz ], [ b[ 0 ] + nx, y1b, b[ 1 ] + nz ], [ b[ 0 ] - nx, y1b, b[ 1 ] - nz ], [ a[ 0 ] - nx, y1a, a[ 1 ] - nz ], col );

	}
	cyl( cx, cz, y0, h, r0, r1, n, col ) {

		for ( let i = 0; i < n; i ++ ) {

			const a = i / n * Math.PI * 2, b = ( i + 1 ) / n * Math.PI * 2;
			this.quad( [ cx + Math.cos( a ) * r0, y0, cz + Math.sin( a ) * r0 ], [ cx + Math.cos( a ) * r1, y0 + h, cz + Math.sin( a ) * r1 ], [ cx + Math.cos( b ) * r1, y0 + h, cz + Math.sin( b ) * r1 ], [ cx + Math.cos( b ) * r0, y0, cz + Math.sin( b ) * r0 ], col );
			if ( r1 > 0.001 ) this.tri( [ cx, y0 + h, cz ], [ cx + Math.cos( b ) * r1, y0 + h, cz + Math.sin( b ) * r1 ], [ cx + Math.cos( a ) * r1, y0 + h, cz + Math.sin( a ) * r1 ], col );

		}

	}
	build( normals = true ) {

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( this.p, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( this.c, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( this.u, 2 ) );
		if ( normals ) g.computeVertexNormals();
		return g;

	}

}

const C = hex => new THREE.Color( hex );
const WHITE = C( 0xffffff ), TRIM = C( 0xefe7d2 ), STEEL = C( 0x8f979d ), DARK = C( 0x2a2d31 ), SPIRE = C( 0x3a3f44 ), GOLD = C( 0xd6a93e ), PALE = C( 0xe6e6e1 ), LAWN_C = C( 0x5b8a3e );
const idle = () => new Promise( r => setTimeout( r, 0 ) );

export class Vabaduse {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group(); this.group.visible = false;
		scene.add( this.group );
		this.state = 0;
		this.hook();

	}

	// near the place but not built yet: a spawn there waits for it
	pending( x, z ) { return this.state !== 2 && Math.hypot( x - CX, z - CZ ) < 300; }

	update( dt, x, z ) {

		const d = Math.hypot( x - CX, z - CZ );
		if ( this.state === 0 && d < NEAR ) { this.state = 1; this.build().catch( e => { console.warn( 'vabaduse', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW;

	}

	// the ground of the terrace, the stairs, the stair well and the ramp; the solids (walls, column, church, the hall)
	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), closest = W.closest.bind( W ), raycast = W.raycast.bind( W );
		this.base = ( x, z ) => ground( x, z, W.height( x, z ) + 3 );
		W.ground = ( x, z, yRef ) => { const y = ownY( x, z ); if ( y !== null ) return y; if ( inLawn( x, z ) ) return Math.max( ground( x, z, yRef ), P2_Y ); return ground( x, z, yRef ); };
		W.surface = ( x, z ) => { if ( ownY( x, z ) !== null ) return 2; if ( inLawn( x, z ) ) return 0; return surface( x, z ); };
		const tmp = {}, tp = new THREE.Vector3();
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			if ( me.bvh && me.box.distanceToPoint( p ) <= ( best ? best.distance : maxD ) ) {

				const h = me.bvh.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) { best = { point: tp.copy( h.point ).clone(), distance: h.distance }; if ( target ) target.copy( h.point ); }

			}

			return best;

		};
		const ray = new THREE.Raycaster();
		W.raycast = ( origin, dir, far ) => {

			let best = raycast( origin, dir, far );
			if ( me.solidMesh && me.box.distanceToPoint( origin ) <= far ) {

				ray.set( origin, dir ); ray.far = best ? best.distance : far; ray.firstHitOnly = true;
				const h = ray.intersectObject( me.solidMesh, false );
				if ( h.length && ( ! best || h[ 0 ].distance < best.distance ) ) best = h[ 0 ];

			}

			return best;

		};

	}

	// the world's ground is not drawn where we lay our own (1 m cells; Malls keeps the masks of the ground). A cell that touches
	// the terrace, the stairs, the well or the trench goes (the square's cover or our floors are there); on the lawn only where the
	// terrain is under the lawn's level
	maskCells( lawn = true, own = true ) {

		const out = [], touch = ( x, z ) => [ [ 0.5, 0.5 ], [ 0.05, 0.05 ], [ 0.95, 0.05 ], [ 0.05, 0.95 ], [ 0.95, 0.95 ] ].some( ( [ a, b ] ) => ownY( x + a, z + b ) !== null );
		for ( let x = 155; x < 197; x ++ ) for ( let z = 285; z < 346; z ++ ) {

			if ( touch( x, z ) ) { if ( own ) out.push( [ x + 0.5, z + 0.5 ] ); continue; }
			if ( lawn && inLawn( x + 0.5, z + 0.5 ) && this.world.height( x + 0.5, z + 0.5 ) < P2_Y + 0.2 ) out.push( [ x + 0.5, z + 0.5 ] );

		}

		return out;

	}

	// the height of the square's cover: on the square the street surface, the terrace and the stairs their own, the lawn its level;
	// a corner inside the well or the trench takes the rim's height (the cover ends as a ledge under the wall's coping)
	coverY( x, z ) {

		if ( inPoly( WELL, x, z ) || inPoly( TRENCH, x, z ) ) {

			let y = - Infinity;
			for ( const [ dx, dz ] of [ [ 1.3, 0 ], [ - 1.3, 0 ], [ 0, 1.3 ], [ 0, - 1.3 ] ] ) if ( ! inPoly( WELL, x + dx, z + dz ) && ! inPoly( TRENCH, x + dx, z + dz ) ) y = Math.max( y, this.coverY( x + dx, z + dz ) );
			return y > - Infinity ? y : this.base( x, z );

		}
		const o = ownY( x, z );
		if ( o !== null ) return o;
		const b = Math.max( this.base( x, z ), this.world.height( x, z ) + 0.03 );
		return inLawn( x, z ) ? Math.max( b, P2_Y ) : b;

	}

	add( geo, mat, cast = true ) {

		const m = new THREE.Mesh( geo, mat );
		m.receiveShadow = true; m.castShadow = cast;
		this.group.add( m );
		return m;

	}

	async build() {

		const W = this.world;
		const keys = new Set();
		for ( let x = CX - 150; x <= CX + 150; x += 75 ) for ( let z = CZ - 150; z <= CZ + 150; z += 75 ) keys.add( W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		// the street chunks round the square first: the square's cover is laid on their surface
		const need = [ [ 200, 300 ], [ 250, 300 ], [ 200, 380 ], [ 250, 380 ], [ 300, 330 ], [ 170, 320 ] ];
		for ( let t = 0; t < 240 && ! ( W.roads && need.every( ( [ x, z ] ) => W.roads.rasterAt( x, z ) ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		const tex = ( t, rx, ry ) => { t.repeat.set( rx, ry ); return t; };
		this.mats = {
			vc: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide } ),
			metal: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.35, metalness: 0.75, side: THREE.DoubleSide } ),
			square: new THREE.MeshStandardMaterial( { map: squareTex(), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: - 3, polygonOffsetUnits: - 3 } ),
			granite: new THREE.MeshStandardMaterial( { map: graniteTex(), vertexColors: true, roughness: 0.6, metalness: 0.0, emissive: 0x2a2b2d, side: THREE.DoubleSide } ),
			lime: new THREE.MeshStandardMaterial( { map: limeTex(), vertexColors: true, roughness: 0.95, side: THREE.DoubleSide } ),
			sett: new THREE.MeshStandardMaterial( { map: settTex(), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: - 3, polygonOffsetUnits: - 3 } ),
			glassCol: new THREE.MeshStandardMaterial( { map: glassTex(), vertexColors: true, roughness: 0.3, metalness: 0.0, emissive: 0x4a524f, side: THREE.DoubleSide } ),
			hall: new THREE.MeshStandardMaterial( { map: hallTex(), vertexColors: true, roughness: 0.85, emissive: 0x1c1608, side: THREE.DoubleSide } ),
			clere: new THREE.MeshStandardMaterial( { map: clereTex(), vertexColors: true, roughness: 0.85, emissive: 0x1c1608, side: THREE.DoubleSide } ),
			tower: new THREE.MeshStandardMaterial( { map: towerTex(), vertexColors: true, roughness: 0.85, emissive: 0x1c1608, side: THREE.DoubleSide } ),
			roof: new THREE.MeshStandardMaterial( { map: roofTex(), vertexColors: true, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide } ),
			glass: new THREE.MeshStandardMaterial( { color: 0x6a9cc4, roughness: 0.08, metalness: 0.45, emissive: 0x16324a, transparent: true, opacity: 0.8 } ),
			banner: new THREE.MeshStandardMaterial( { map: bannerTex(), roughness: 0.92, side: THREE.DoubleSide } ),
			inscr: new THREE.MeshStandardMaterial( { map: inscriptionTex(), roughness: 0.4, metalness: 0.1 } ),
			stop: new THREE.MeshBasicMaterial( { map: stopTex() } ),
			dark: new THREE.MeshLambertMaterial( { color: 0x15171a } ),
		};
		this.solid = new Geo();
		if ( this.onMask ) this.onMask( this.maskCells( true, false ) ); // the lawn's cells, now that the terrain is known
		this.buildSquare(); await idle();
		this.buildTerrace(); await idle();
		this.buildColumn(); await idle();
		this.buildChurch(); await idle();
		this.buildHall(); this.buildMasts(); await idle();
		this.buildBanner(); this.buildHarju(); await idle();
		const g = this.solid.build( false );
		this.bvh = new MeshBVH( g ); g.boundsTree = this.bvh;
		g.computeBoundingBox(); this.box = g.boundingBox;
		this.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );
		this.state = 2;

	}

	// ---------- the square's cover: a 1 m grid laid on the street surface, one texture over it all ----------
	buildSquare() {

		const [ x0, z0, x1, z1 ] = SQ_BB, P = [], I = [], U = [];
		const nx = x1 - x0, nz = z1 - z0, idx = new Int32Array( ( nx + 1 ) * ( nz + 1 ) ).fill( - 1 );
		const vert = ( i, j ) => {

			const k = j * ( nx + 1 ) + i;
			if ( idx[ k ] < 0 ) { const x = x0 + i, z = z0 + j; idx[ k ] = P.length / 3; P.push( x, this.coverY( x, z ) + 0.035, z ); U.push( i / nx, 1 - j / nz ); }
			return idx[ k ];

		};
		const masked = new Set( this.maskCells().map( ( [ x, z ] ) => Math.floor( x ) + ',' + Math.floor( z ) ) );
		for ( let j = 0; j < nz; j ++ ) for ( let i = 0; i < nx; i ++ ) {

			const x = x0 + i + 0.5, z = z0 + j + 0.5;
			if ( ! inPoly( SQ, x, z ) && ! masked.has( ( x0 + i ) + ',' + ( z0 + j ) ) && ! inLawn( x, z ) ) continue;
			if ( inPoly( WELL, x, z ) || inPoly( TRENCH, x, z ) || inPoly( STAIRS, x, z ) ) continue; // they have their own floors and steps
			if ( z > HALL_N[ 0 ][ 1 ] + ( x - HALL_N[ 0 ][ 0 ] ) * 0.093 && x > 205 && x < 254 ) continue; // under the glass hall
			const a = vert( i, j ), b = vert( i + 1, j ), c = vert( i + 1, j + 1 ), d = vert( i, j + 1 );
			I.push( a, d, c, a, c, b );

		}
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) );
		g.setIndex( I ); g.computeVertexNormals();
		this.add( g, this.mats.square, false );

	}

	// ---------- the terrace: walls, the stairs, the stair well, the trench and its ramp, railings ----------
	level( x, z ) { const o = ownY( x, z ); if ( o !== null ) return o; if ( inLawn( x, z ) ) return Math.max( this.base( x, z ), P2_Y ); return this.base( x, z ); }

	buildTerrace() {

		const G = new Geo(), R = new Geo(), Lw = new Geo(), S = this.solid, gr = C( 0xffffff ), D = C( 0x666666 );
		// a wall along a -> b: from below the lower side to the higher side (+ a railing where the drop is over a metre)
		const wall = ( a, b, th = 0.5, opts = {} ) => {

			const L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), n = Math.max( 1, Math.ceil( L / 1.0 ) ), nx = ( b[ 1 ] - a[ 1 ] ) / L, nz = - ( b[ 0 ] - a[ 0 ] ) / L;
			const pt = t => [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * t, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t ];
			const side = ( p, s ) => this.level( p[ 0 ] + nx * s * 0.8, p[ 1 ] + nz * s * 0.8 );
			for ( let k = 0; k < n; k ++ ) {

				const p = pt( k / n ), q = pt( ( k + 1 ) / n );
				const hp = Math.max( side( p, 1 ), side( p, - 1 ) ), hq = Math.max( side( q, 1 ), side( q, - 1 ) );
				const lp = Math.min( side( p, 1 ), side( p, - 1 ) ), lq = Math.min( side( q, 1 ), side( q, - 1 ) );
				const tp = hp + ( opts.cap ?? 0.15 ), tq = hq + ( opts.cap ?? 0.15 );
				G.strip( p, q, lp - 0.6, tp, lq - 0.6, tq, th, gr, 2.0 );
				S.strip( p, q, lp - 0.6, tp, lq - 0.6, tq, th, gr );
				if ( ( hp - lp > 1.0 || hq - lq > 1.0 ) && opts.rail !== false ) {

					// glass balustrade with a steel handrail: solid for the car
					R.strip( p, q, tp, tp + 1.0, tq, tq + 1.0, 0.04, C( 0xb9c6cc ) );
					S.strip( p, q, tp, tp + 1.05, tq, tq + 1.05, 0.2, gr );
					R.strip( p, q, tp + 1.0, tp + 1.08, tq + 1.0, tq + 1.08, 0.08, STEEL );

				}

			}

		};
		const ring = ( Q, skip = [] ) => { for ( let i = 0; i < Q.length; i ++ ) if ( ! skip.includes( i ) ) wall( Q[ i ], Q[ ( i + 1 ) % Q.length ] ); };
		// the terrace's edges (the stair's top edge is open)
		ring( TERRACE, [ 4 ] );
		// the stair well of the passage under the terrace, and the stair's sides
		wall( WELL[ 1 ], WELL[ 2 ] ); wall( WELL[ 0 ], WELL[ 1 ] );
		wall( STAIRS[ 0 ], STAIRS[ 5 ] ); wall( STAIRS[ 2 ], STAIRS[ 3 ] );
		// the trench: its far wall (with the inscription along its top), the square's side, the north end
		ring( TRENCH, [ 0, 4 ] ); // (its north edge is the stair's side)
		this.add( G.build(), this.mats.granite );
		const rm = this.add( R.build(), new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.15, metalness: 0.2, emissive: 0x303a40, transparent: true, opacity: 0.35, depthWrite: false } ), false );
		rm.renderOrder = 2;

		// the stairs: 21 granite steps from the square up to the terrace
		const st = new Geo();
		for ( let k = 0; k < 21; k ++ ) {

			const t0 = k ? k / 21 : - 0.06, t1 = ( k + 1 ) / 21, y = SQ_Y + ( TER_Y - SQ_Y ) * ( k + 1 ) / 21;
			const A = ( t, s ) => [ ST_B[ 0 ] + ST_N[ 0 ] * ST_RUN * t + ST_D[ 0 ] * s, ST_B[ 1 ] + ST_N[ 1 ] * ST_RUN * t + ST_D[ 1 ] * s ];
			const s0 = - 0.4, s1 = 16.6;
			const a = A( t0, s0 ), b = A( t0, s1 ), c = A( t1, s1 ), d = A( t1, s0 ), yb = y - ( TER_Y - SQ_Y ) / 21;
			st.quad( [ a[ 0 ], y, a[ 1 ] ], [ d[ 0 ], y, d[ 1 ] ], [ c[ 0 ], y, c[ 1 ] ], [ b[ 0 ], y, b[ 1 ] ], C( 0xa4a6a8 ), [ [ 0, 0 ], [ 0, 0.5 ], [ 4, 0.5 ], [ 4, 0 ] ] );
			st.quad( [ a[ 0 ], yb - 0.02, a[ 1 ] ], [ a[ 0 ], y, a[ 1 ] ], [ b[ 0 ], y, b[ 1 ] ], [ b[ 0 ], yb - 0.02, b[ 1 ] ], C( 0x86888b ), [ [ 0, 0 ], [ 0, 0.1 ], [ 4, 0.1 ], [ 4, 0 ] ] );

		}
		this.add( st.build(), this.mats.vc, false );

		// floors: the stair well and the trench's ramp (dark asphalt following its slope, a yellow centre line)
		const fl = new Geo();
		for ( const Q of [ WELL, TRENCH ] ) for ( const [ A, B, Cc ] of tessellate( Q, 1.2 ) ) {

			const v = p => [ p[ 0 ], ownY( p[ 0 ], p[ 1 ] ) + 0.03, p[ 1 ] ];
			fl.tri( v( A ), v( Cc ), v( B ), C( 0x34363a ) );

		}
		const ax = RB[ 0 ] - RA[ 0 ], az = RB[ 1 ] - RA[ 1 ], AL = Math.hypot( ax, az ), ux = ax / AL, uz = az / AL;
		for ( let s = 1; s < AL; s += 3 ) {

			const P = ( t, c ) => [ RA[ 0 ] + ux * t - uz * c, RA[ 1 ] + uz * t + ux * c ];
			const e = P( s, - 0.07 ), f = P( s, 0.07 ), g = P( s + 1.5, 0.07 ), h = P( s + 1.5, - 0.07 ), y = q => ownY( q[ 0 ], q[ 1 ] ) + 0.05;
			fl.quad( [ e[ 0 ], y( e ), e[ 1 ] ], [ h[ 0 ], y( h ), h[ 1 ] ], [ g[ 0 ], y( g ), g[ 1 ] ], [ f[ 0 ], y( f ), f[ 1 ] ], C( 0xf2d34a ) );

		}
		this.add( fl.build(), this.mats.vc, false );

		// the car park's portal at the bottom of the ramp (in the square's wall, under it)
		const pz = [ 193.4, 322.4 ], py = this.level( 192.5, 322.4 );
		const por = new Geo();
		por.box( pz[ 0 ] - 0.1, pz[ 1 ], py, 0, 1, 6.2, 0.4, 3.0, C( 0x101214 ) );
		por.box( pz[ 0 ] - 0.25, pz[ 1 ], py + 3.0, 0, 1, 6.8, 0.3, 0.35, C( 0xe8e8e2 ) );
		this.add( por.build(), this.mats.vc, false );
		S.box( pz[ 0 ], pz[ 1 ], py - 1, 0, 1, 7, 0.8, 5, C( 0 ) );
		// the passage's door in the stair well (Raidkivimuuseum, the bastion passages)
		const dw = new Geo();
		dw.box( 189.75, 293.6, WELL_Y, 0, 1, 2.4, 0.3, 2.6, C( 0x15171a ) );
		this.add( dw.build(), this.mats.vc, false );
		// steps down the stair well from the square (way 601136875)
		const ws = new Geo();
		for ( let k = 0; k < 20; k ++ ) { const x = 193.9 - k * 0.2, y = SQ_Y - ( k + 1 ) * ( SQ_Y - WELL_Y ) / 20; ws.box( x, 296.6, WELL_Y - 0.1, 1, 0, 0.2, 2.6, y - WELL_Y + 0.1, C( 0x55585b ) ); }
		this.add( ws.build(), this.mats.granite, false );

		// the inscription along the top of the trench's far wall, facing the square
		const ia = TRENCH[ 7 ], ib = TRENCH[ 6 ], yT = this.level( ia[ 0 ] - 1.5, ia[ 1 ] + 3 ) + 0.15;
		const L = Math.hypot( ib[ 0 ] - ia[ 0 ], ib[ 1 ] - ia[ 1 ] ), nx = ( ib[ 1 ] - ia[ 1 ] ) / L, nz = - ( ib[ 0 ] - ia[ 0 ] ) / L; // towards the trench (east)
		const ins = new THREE.Mesh( new THREE.PlaneGeometry( L - 0.6, ( L - 0.6 ) / 16 ), this.mats.inscr );
		ins.position.set( ( ia[ 0 ] + ib[ 0 ] ) / 2 + nx * 0.27, yT - 0.5, ( ia[ 1 ] + ib[ 1 ] ) / 2 + nz * 0.27 ); ins.rotation.y = Math.atan2( nx, nz );
		this.group.add( ins );

		// the low walls of the lawn and a few benches on the terrace
		const bn = new Geo();
		for ( const [ x, z ] of [ [ 166, 303 ], [ 166.8, 307.5 ] ] ) { bn.box( x, z, TER_Y, 0.2907, - 0.9568, 2.0, 0.55, 0.45, C( 0x6b4a2e ) ); S.box( x, z, TER_Y, 0.2907, - 0.9568, 2.0, 0.55, 0.45, D ); }
		this.add( bn.build(), this.mats.vc );

		// the five flags (OSM: Estonia's flag, lit)
		const f = buildFlags( FLAGPOLES.map( ( [ x, z ] ) => ( { x, z, y: TER_Y, code: 'ee', h: 11 } ) ) );
		if ( f ) this.group.add( f.group );
		for ( const [ x, z ] of FLAGPOLES ) S.box( x, z, TER_Y, 1, 0, 0.14, 0.14, 11, D );

	}

	// ---------- the Victory Column: glass shaft, the Cross of Liberty, the plinth ----------
	buildColumn() {

		const [ cx, cz ] = COLUMN, y0 = TER_Y, g = new Geo(), pl = new Geo(), md = new Geo(), S = this.solid;
		// the cross faces the square: its arms run along the terrace's edge (a, north - south), its faces look east and west (n)
		const ax = ST_D[ 0 ], az = ST_D[ 1 ], nx = - az, nz = ax;
		pl.box( cx, cz, y0 - 0.2, ax, az, 3.6, 3.6, 0.5, C( 0x9a9ca0 ) );
		this.add( pl.build(), this.mats.granite );
		const SH = 17.6, SW = 2.4, h0 = y0 + 0.3, h1 = h0 + SH, cy = h1 + 2.6, A = SW / 2;
		// the shaft: four faces of plates (texture coordinates in plates: 2 across, 18 up)
		const Pt = ( a, b, y ) => [ cx + ax * a + nx * b, y, cz + az * a + nz * b ];
		for ( const [ p, q ] of [ [ [ - A, - A ], [ A, - A ] ], [ [ A, - A ], [ A, A ] ], [ [ A, A ], [ - A, A ] ], [ [ - A, A ], [ - A, - A ] ] ] ) g.quad( Pt( p[ 0 ], p[ 1 ], h0 ), Pt( q[ 0 ], q[ 1 ], h0 ), Pt( q[ 0 ], q[ 1 ], h1 ), Pt( p[ 0 ], p[ 1 ], h1 ), WHITE, [ [ 0, 0 ], [ 1, 0 ], [ 1, 18 / 8 ], [ 0, 18 / 8 ] ] );
		// the cross: the upright from the shaft's top, the arms, square ends a little wider, the round medallion in the middle
		const T = 1.2, E = 1.55, span = 4.7, topY = y0 + 23.5;
		g.box( cx, cz, h1, ax, az, T, T, topY - h1 - 0.5, WHITE ); // the upright
		g.box( cx, cz, cy - T / 2, ax, az, span - 1.0, T, T, WHITE ); // the arms
		g.box( cx, cz, topY - 0.55, ax, az, E, E, 0.55, WHITE ); // the top end
		for ( const s of [ - 1, 1 ] ) g.box( cx + ax * s * ( span / 2 - 0.27 ), cz + az * s * ( span / 2 - 0.27 ), cy - E / 2, ax, az, 0.55, E, E, WHITE );
		g.box( cx, cz, h1 - 0.02, ax, az, SW + 0.25, SW + 0.25, 0.3, WHITE ); // the shaft's top band
		this.add( g.build(), this.mats.glassCol );
		// the medallion: a disc proud of both faces, a darker relief in it (the hand with the sword)
		const disc = ( r, d, col ) => {

			for ( const s of [ - 1, 1 ] ) for ( let i = 0; i < 24; i ++ ) {

				const a = i / 24 * Math.PI * 2, b = ( i + 1 ) / 24 * Math.PI * 2;
				const P = ( ang, rr, o ) => [ cx + nx * o + ax * Math.cos( ang ) * rr, cy + Math.sin( ang ) * rr, cz + nz * o + az * Math.cos( ang ) * rr ];
				if ( s > 0 ) md.tri( P( 0, 0, d ), P( b, r, d ), P( a, r, d ), col ); else md.tri( P( 0, 0, - d ), P( a, r, - d ), P( b, r, - d ), col );
				md.quad( P( a, r, s * d ), P( a, r, 0 ), P( b, r, 0 ), P( b, r, s * d ), col );

			}

		};
		disc( 1.05, 0.78, WHITE ); disc( 0.62, 0.81, C( 0xb7c2bf ) );
		this.add( md.build(), this.mats.glassCol );
		S.box( cx, cz, y0 - 0.2, ax, az, 3.6, 3.6, 24, C( 0 ) );

	}

	// ---------- Jaani kirik ----------
	buildChurch() {

		const W = this.world;
		let y0 = Infinity; for ( const [ x, z ] of OUT ) y0 = Math.min( y0, this.base( x, z ) ); y0 -= 0.15;
		const S = this.solid, hall = new Geo(), clere = new Geo(), tower = new Geo(), roof = new Geo(), trim = new Geo();
		const loc = ( x, z ) => [ ( x - 278.2 ) * CU[ 0 ] + ( z - 329.7 ) * CU[ 1 ], ( x - 278.2 ) * CV[ 0 ] + ( z - 329.7 ) * CV[ 1 ] ];
		const wld = ( u, v ) => [ 278.2 + CU[ 0 ] * u + CV[ 0 ] * v, 329.7 + CU[ 1 ] * u + CV[ 1 ] * v ];
		const ccw = Q => { let a = 0; for ( let i = 0; i < Q.length; i ++ ) { const p = Q[ i ], q = Q[ ( i + 1 ) % Q.length ]; a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ]; } return a; };
		// walls of an outline from ya to yb; texture: s along the wall / period, t from the bottom / height
		const walls = ( flat, ya, yb, geo, per, ht, solid = true, col = WHITE ) => {

			let Q = pairs( flat ); if ( ccw( Q ) > 0 ) Q = Q.slice().reverse();
			let s = 0;
			for ( let i = 0; i < Q.length; i ++ ) {

				const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ], L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
				geo.quad( [ a[ 0 ], ya, a[ 1 ] ], [ b[ 0 ], ya, b[ 1 ] ], [ b[ 0 ], yb, b[ 1 ] ], [ a[ 0 ], yb, a[ 1 ] ], col, [ [ s / per, ( ya - y0 ) / ht ], [ ( s + L ) / per, ( ya - y0 ) / ht ], [ ( s + L ) / per, ( yb - y0 ) / ht ], [ s / per, ( yb - y0 ) / ht ] ] );
				if ( solid ) S.quad( [ a[ 0 ], ya, a[ 1 ] ], [ b[ 0 ], ya, b[ 1 ] ], [ b[ 0 ], yb, b[ 1 ] ], [ a[ 0 ], yb, a[ 1 ] ], WHITE );
				s += L;

			}

		};
		const bbox = flat => { let u0 = 1e9, u1 = - 1e9, v0 = 1e9, v1 = - 1e9; for ( const [ x, z ] of pairs( flat ) ) { const [ u, v ] = loc( x, z ); u0 = Math.min( u0, u ); u1 = Math.max( u1, u ); v0 = Math.min( v0, v ); v1 = Math.max( v1, v ); } return { u0, u1, v0, v1 }; };
		// a gable roof over a rectangle in church coordinates, ridge along u (or v), eaves at ye, ridge at yr, overhang o
		const gable = ( b, ye, yr, alongV, o = 0.45, col = WHITE, gableCol = null ) => {

			const P = ( u, v, y ) => { const w = wld( u, v ); return [ w[ 0 ], y, w[ 1 ] ]; };
			if ( ! alongV ) {

				const vm = ( b.v0 + b.v1 ) / 2, u0 = b.u0 - o, u1 = b.u1 + o, v0 = b.v0 - o, v1 = b.v1 + o, dy = ( yr - ye ) * o / ( vm - b.v0 );
				roof.quad( P( u0, v0, ye - dy ), P( u1, v0, ye - dy ), P( u1, vm, yr ), P( u0, vm, yr ), col, [ [ 0, 0 ], [ ( u1 - u0 ) / 3, 0 ], [ ( u1 - u0 ) / 3, ( vm - v0 ) / 3 ], [ 0, ( vm - v0 ) / 3 ] ] );
				roof.quad( P( u1, v1, ye - dy ), P( u0, v1, ye - dy ), P( u0, vm, yr ), P( u1, vm, yr ), col, [ [ 0, 0 ], [ ( u1 - u0 ) / 3, 0 ], [ ( u1 - u0 ) / 3, ( v1 - vm ) / 3 ], [ 0, ( v1 - vm ) / 3 ] ] );
				if ( gableCol ) for ( const u of [ b.u0, b.u1 ] ) gableCol.tri( P( u, b.v0, ye ), P( u, vm, yr ), P( u, b.v1, ye ), WHITE, [ 0.02, 0.85, 0.1, 0.88, 0.2, 0.85 ] );
				S.quad( P( b.u0, b.v0, ye ), P( b.u1, b.v0, ye ), P( b.u1, vm, yr ), P( b.u0, vm, yr ), WHITE ); S.quad( P( b.u1, b.v1, ye ), P( b.u0, b.v1, ye ), P( b.u0, vm, yr ), P( b.u1, vm, yr ), WHITE );

			} else {

				const um = ( b.u0 + b.u1 ) / 2, u0 = b.u0 - o, u1 = b.u1 + o, v0 = b.v0 - o, v1 = b.v1 + o, dy = ( yr - ye ) * o / ( um - b.u0 );
				roof.quad( P( u0, v1, ye - dy ), P( u0, v0, ye - dy ), P( um, v0, yr ), P( um, v1, yr ), col, [ [ 0, 0 ], [ ( v1 - v0 ) / 3, 0 ], [ ( v1 - v0 ) / 3, ( um - u0 ) / 3 ], [ 0, ( um - u0 ) / 3 ] ] );
				roof.quad( P( u1, v0, ye - dy ), P( u1, v1, ye - dy ), P( um, v1, yr ), P( um, v0, yr ), col, [ [ 0, 0 ], [ ( v1 - v0 ) / 3, 0 ], [ ( v1 - v0 ) / 3, ( u1 - um ) / 3 ], [ 0, ( u1 - um ) / 3 ] ] );
				if ( gableCol ) for ( const v of [ b.v0, b.v1 ] ) gableCol.tri( P( b.u0, v, ye ), P( b.u1, v, ye ), P( um, v, yr ), WHITE, [ 0.02, 0.85, 0.2, 0.85, 0.1, 0.88 ] );

			}

		};
		const [ H, N, TR, AP, TW ] = CHURCH;
		// the hall: 12 m walls, a low roof with its ridge at 19.5
		walls( H[ 4 ], y0, y0 + 12, hall, 4.6, 12 );
		const bh = bbox( H[ 4 ] );
		gable( bh, y0 + 12, y0 + 19.5, false, 0.5, WHITE, hall );
		// the nave's clerestory over the aisle roofs: walls from under the hall's roof to 20 m, its own roof to 24 m
		const bn = bbox( N[ 4 ] ); bn.u0 = 2.6;
		const P = ( u, v, y ) => { const w = wld( u, v ); return [ w[ 0 ], y, w[ 1 ] ]; };
		for ( const v of [ bn.v0, bn.v1 ] ) {

			const yb = y0 + 12 + 7.5 * ( 1 - Math.abs( v - ( bh.v0 + bh.v1 ) / 2 ) / ( ( bh.v1 - bh.v0 ) / 2 ) ) - 0.3;
			const a = P( bn.u0, v, yb ), b = P( bn.u1, v, yb ), c = P( bn.u1, v, y0 + 20 ), d = P( bn.u0, v, y0 + 20 ), L = bn.u1 - bn.u0;
			clere.quad( a, b, c, d, WHITE, [ [ 0, 0 ], [ L / 4.6, 0 ], [ L / 4.6, 1 ], [ 0, 1 ] ] );

		}
		// its east end over the hall's roof
		{ const vm = ( bh.v0 + bh.v1 ) / 2, yb = v => y0 + 12 + 7.5 * ( 1 - Math.abs( v - vm ) / ( ( bh.v1 - bh.v0 ) / 2 ) ), u = bn.u1, pu = [ 0.02, 0.85 ];
			hall.tri( P( u, bn.v0, yb( bn.v0 ) ), P( u, vm, y0 + 19.5 ), P( u, bn.v0, y0 + 20 ), WHITE, [ ...pu, 0.1, 0.88, 0.2, 0.85 ] );
			hall.tri( P( u, vm, y0 + 19.5 ), P( u, bn.v1, y0 + 20 ), P( u, bn.v0, y0 + 20 ), WHITE, [ ...pu, 0.1, 0.88, 0.2, 0.85 ] );
			hall.tri( P( u, vm, y0 + 19.5 ), P( u, bn.v1, yb( bn.v1 ) ), P( u, bn.v1, y0 + 20 ), WHITE, [ ...pu, 0.1, 0.88, 0.2, 0.85 ] ); }
		gable( bn, y0 + 20, y0 + 24, false, 0.45, WHITE, hall );
		// the transept: walls to 9 m, its ridge across the church at 12 m
		walls( TR[ 4 ], y0, y0 + 9, hall, 4.6, 12 );
		gable( bbox( TR[ 4 ] ), y0 + 9, y0 + 12, true, 0.4, WHITE, hall );
		// the apse: walls to 12 m, a low pyramid
		walls( AP[ 4 ], y0, y0 + 12, hall, 4.6, 12 );
		{ const Q = pairs( AP[ 4 ] ), cx = Q.reduce( ( a, p ) => a + p[ 0 ], 0 ) / Q.length, cz = Q.reduce( ( a, p ) => a + p[ 1 ], 0 ) / Q.length; for ( let i = 0; i < Q.length; i ++ ) { const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ]; roof.tri( [ a[ 0 ], y0 + 12, a[ 1 ] ], [ b[ 0 ], y0 + 12, b[ 1 ] ], [ cx, y0 + 15, cz ], WHITE, [ 0, 0, 1, 0, 0.5, 1 ] ); } }
		// the tower: walls to 29.2 m (texture: one face 30 m), the spire, the corner pinnacles
		const tq = pairs( TW[ 4 ] );
		{ let Q = tq; if ( ccw( Q ) > 0 ) Q = Q.slice().reverse(); for ( let i = 0; i < Q.length; i ++ ) { const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ]; tower.quad( [ a[ 0 ], y0, a[ 1 ] ], [ b[ 0 ], y0, b[ 1 ] ], [ b[ 0 ], y0 + 29.2, b[ 1 ] ], [ a[ 0 ], y0 + 29.2, a[ 1 ] ], WHITE, [ [ 0, 0 ], [ 1, 0 ], [ 1, 29.2 / 30 ], [ 0, 29.2 / 30 ] ] ); S.quad( [ a[ 0 ], y0, a[ 1 ] ], [ b[ 0 ], y0, b[ 1 ] ], [ b[ 0 ], y0 + 29, b[ 1 ] ], [ a[ 0 ], y0 + 29, a[ 1 ] ], WHITE ); } }
		const tc = [ tq.reduce( ( a, p ) => a + p[ 0 ], 0 ) / 4, tq.reduce( ( a, p ) => a + p[ 1 ], 0 ) / 4 ];
		const sp = new Geo();
		// a white cornice slab, an octagonal drum, the tall dark spire with a small open lantern, the golden ball and cross
		trim.box( tc[ 0 ], tc[ 1 ], y0 + 29.2, CU[ 0 ], CU[ 1 ], 6.3, 7.4, 0.35, TRIM );
		const oct = ( y, h, r0, r1 ) => { for ( let i = 0; i < 8; i ++ ) { const a = ( i + 0.5 ) / 8 * Math.PI * 2 + Math.atan2( CU[ 1 ], CU[ 0 ] ), b = ( i + 1.5 ) / 8 * Math.PI * 2 + Math.atan2( CU[ 1 ], CU[ 0 ] ); sp.quad( [ tc[ 0 ] + Math.cos( a ) * r0, y, tc[ 1 ] + Math.sin( a ) * r0 ], [ tc[ 0 ] + Math.cos( a ) * r1, y + h, tc[ 1 ] + Math.sin( a ) * r1 ], [ tc[ 0 ] + Math.cos( b ) * r1, y + h, tc[ 1 ] + Math.sin( b ) * r1 ], [ tc[ 0 ] + Math.cos( b ) * r0, y, tc[ 1 ] + Math.sin( b ) * r0 ], SPIRE ); } };
		const yb = y0 + 29.55;
		oct( yb, 1.6, 2.6, 2.4 ); oct( yb + 1.6, 6.2, 2.4, 1.05 ); oct( yb + 7.8, 0.25, 1.25, 1.25 );
		for ( let i = 0; i < 8; i ++ ) { const a = i / 8 * Math.PI * 2; sp.box( tc[ 0 ] + Math.cos( a ) * 0.95, tc[ 1 ] + Math.sin( a ) * 0.95, yb + 8.05, 1, 0, 0.14, 0.14, 2.0, SPIRE ); }
		trim.cyl( tc[ 0 ], tc[ 1 ], yb + 8.05, 2.0, 0.55, 0.55, 8, C( 0x23262a ) );
		oct( yb + 10.05, 0.25, 1.25, 1.1 ); oct( yb + 10.3, 7.6, 1.1, 0.04 );
		trim.cyl( tc[ 0 ], tc[ 1 ], yb + 17.85, 0.35, 0.18, 0.18, 8, GOLD );
		trim.box( tc[ 0 ], tc[ 1 ], yb + 18.2, CU[ 0 ], CU[ 1 ], 0.08, 0.08, 1.4, GOLD ); trim.box( tc[ 0 ], tc[ 1 ], yb + 18.95, CU[ 0 ], CU[ 1 ], 0.08, 0.7, 0.08, GOLD );
		for ( const pq of PINNACLE ) { const Q = pairs( pq ), px = Q.reduce( ( a, p ) => a + p[ 0 ], 0 ) / 4, pz = Q.reduce( ( a, p ) => a + p[ 1 ], 0 ) / 4; trim.box( px, pz, y0 + 28.6, CU[ 0 ], CU[ 1 ], 1.0, 1.0, 1.3, TRIM ); sp.cyl( px, pz, y0 + 29.9, 3.4, 0.5, 0.02, 4, SPIRE ); }
		// the buttresses: white pilasters with a little cap
		for ( const bq of BUTTRESS ) { walls( bq, y0, y0 + 11.3, trim, 1, 12, false, TRIM ); const Q = pairs( bq ), px = Q.reduce( ( a, p ) => a + p[ 0 ], 0 ) / 4, pz = Q.reduce( ( a, p ) => a + p[ 1 ], 0 ) / 4; trim.cyl( px, pz, y0 + 11.3, 0.7, 1.15, 0.05, 4, TRIM ); }
		// the west door: a white portal with a pointed gable, the dark double door
		{ const w = wld( - 2.75, 0 ), d = new Geo(); trim.box( w[ 0 ], w[ 1 ], y0, CV[ 0 ], CV[ 1 ], 3.4, 0.35, 4.6, TRIM ); d.box( w[ 0 ] - CU[ 0 ] * 0.06, w[ 1 ] - CU[ 1 ] * 0.06, y0, CV[ 0 ], CV[ 1 ], 1.9, 0.3, 3.4, C( 0x5a3a26 ) );
			const g0 = wld( - 2.8, - 1.9 ), g1 = wld( - 2.8, 1.9 ); trim.tri( [ g0[ 0 ], y0 + 4.6, g0[ 1 ] ], [ g1[ 0 ], y0 + 4.6, g1[ 1 ] ], [ w[ 0 ] - CU[ 0 ] * 0.1, y0 + 6.0, w[ 1 ] - CU[ 1 ] * 0.1 ], TRIM ); this.add( d.build(), this.mats.vc ); }
		this.add( hall.build(), this.mats.hall ); this.add( clere.build(), this.mats.clere ); this.add( tower.build(), this.mats.tower );
		this.add( roof.build(), this.mats.roof ); this.add( trim.build(), this.mats.vc ); this.add( sp.build(), this.mats.metal );

	}

	// ---------- the glass hall on the south side and the bus stop on its street front ----------
	buildHall() {

		const g = new Geo(), f = new Geo(), S = this.solid;
		const [ n0, n1 ] = HALL_N, [ s0, s1 ] = HALL_S, [ t0, t1 ] = STOP_S;
		const yn = 16.9, ys = 20.9;
		const ySt = p => this.base( p[ 0 ], p[ 1 ] + 1.2 ); // the pavement in front
		// glass: the roof sloping up to the street, the street front, the two ends, the low north face over the steps
		g.quad( [ n0[ 0 ], yn, n0[ 1 ] ], [ s0[ 0 ], ys, s0[ 1 ] ], [ s1[ 0 ], ys, s1[ 1 ] ], [ n1[ 0 ], yn, n1[ 1 ] ], WHITE );
		g.quad( [ s0[ 0 ], ySt( s0 ) - 0.2, s0[ 1 ] ], [ s1[ 0 ], ySt( s1 ) - 0.2, s1[ 1 ] ], [ s1[ 0 ], ys, s1[ 1 ] ], [ s0[ 0 ], ys, s0[ 1 ] ], WHITE );
		g.quad( [ n0[ 0 ], 14.2, n0[ 1 ] ], [ n1[ 0 ], 14.2, n1[ 1 ] ], [ n1[ 0 ], yn, n1[ 1 ] ], [ n0[ 0 ], yn, n0[ 1 ] ], WHITE );
		for ( const [ a, b ] of [ [ n0, s0 ], [ s1, n1 ] ] ) g.quad( [ a[ 0 ], 14.2, a[ 1 ] ], [ b[ 0 ], 14.2, b[ 1 ] ], [ b[ 0 ], ys, b[ 1 ] ], [ a[ 0 ], yn, a[ 1 ] ], WHITE );
		this.add( g.build(), this.mats.glass, false ).renderOrder = 1;
		// steel: mullions every 1.5 m on the front and the roof, transoms, the frame round it
		const L = Math.hypot( s1[ 0 ] - s0[ 0 ], s1[ 1 ] - s0[ 1 ] ), n = Math.round( L / 1.5 );
		for ( let k = 0; k <= n; k ++ ) {

			const t = k / n, s = [ s0[ 0 ] + ( s1[ 0 ] - s0[ 0 ] ) * t, s0[ 1 ] + ( s1[ 1 ] - s0[ 1 ] ) * t ], q = [ n0[ 0 ] + ( n1[ 0 ] - n0[ 0 ] ) * t, n0[ 1 ] + ( n1[ 1 ] - n0[ 1 ] ) * t ];
			const yb = ySt( s ) - 0.2;
			f.strip( [ s[ 0 ], s[ 1 ] - 0.01 ], [ s[ 0 ], s[ 1 ] + 0.01 ], yb, ys, yb, ys, 0.12, STEEL );
			f.strip( s, q, ys + 0.02, ys + 0.1, yn + 0.02, yn + 0.1, 0.08, STEEL );

		}
		for ( const y of [ 19.2 ] ) f.strip( s0, s1, y, y + 0.08, y, y + 0.08, 0.1, STEEL );
		f.strip( s0, s1, ys - 0.05, ys + 0.12, ys - 0.05, ys + 0.12, 0.25, STEEL ); f.strip( n0, n1, yn - 0.05, yn + 0.12, yn - 0.05, yn + 0.12, 0.25, STEEL );
		// the bus stop: a flat canopy over the pavement on slim posts, benches along the glass, the stop's sign
		const cy = ys + 0.35;
		f.quad( [ s0[ 0 ], cy, s0[ 1 ] ], [ t0[ 0 ], cy, t0[ 1 ] ], [ t1[ 0 ], cy, t1[ 1 ] ], [ s1[ 0 ], cy, s1[ 1 ] ], PALE );
		f.quad( [ s1[ 0 ], cy + 0.25, s1[ 1 ] ], [ t1[ 0 ], cy + 0.25, t1[ 1 ] ], [ t0[ 0 ], cy + 0.25, t0[ 1 ] ], [ s0[ 0 ], cy + 0.25, s0[ 1 ] ], PALE );
		for ( let k = 0; k <= 6; k ++ ) { const t = k / 6, p = [ t0[ 0 ] + ( t1[ 0 ] - t0[ 0 ] ) * t + ( t1[ 1 ] - t0[ 1 ] ) / L * 0.25, t0[ 1 ] + ( t1[ 1 ] - t0[ 1 ] ) * t - ( t1[ 0 ] - t0[ 0 ] ) / L * 0.25 ]; const yb = this.base( p[ 0 ], p[ 1 ] ); f.box( p[ 0 ], p[ 1 ], yb, 1, 0, 0.12, 0.12, cy - yb, STEEL ); S.box( p[ 0 ], p[ 1 ], yb, 1, 0, 0.2, 0.2, cy - yb, STEEL ); }
		const ux = ( s1[ 0 ] - s0[ 0 ] ) / L, uz = ( s1[ 1 ] - s0[ 1 ] ) / L;
		for ( const t of [ 0.18, 0.5, 0.82 ] ) { const p = [ s0[ 0 ] + ( s1[ 0 ] - s0[ 0 ] ) * t - uz * 0.55, s0[ 1 ] + ( s1[ 1 ] - s0[ 1 ] ) * t + ux * 0.55 ], yb = this.base( p[ 0 ], p[ 1 ] ); f.box( p[ 0 ], p[ 1 ], yb + 0.42, ux, uz, 3.0, 0.45, 0.06, C( 0x7b5a3a ) ); f.box( p[ 0 ], p[ 1 ], yb, ux, uz, 0.1, 0.4, 0.42, STEEL ); }
		this.add( f.build(), this.mats.metal );
		// the fascia with the stop's name, on the canopy's street edge
		const fa = new THREE.Mesh( new THREE.PlaneGeometry( L, 0.25 ), this.mats.stop );
		const mid = [ ( t0[ 0 ] + t1[ 0 ] ) / 2, ( t0[ 1 ] + t1[ 1 ] ) / 2 ];
		fa.position.set( mid[ 0 ] - uz * 0.01, cy + 0.125, mid[ 1 ] + ux * 0.01 ); fa.rotation.y = - Math.atan2( uz, ux );
		this.group.add( fa );
		// the solid: the whole hall
		S.strip( s0, s1, 13, ys + 0.6, 13, ys + 0.6, 0.6, WHITE );
		S.strip( n0, n1, 13, yn + 0.4, 13, yn + 0.4, 0.4, WHITE );
		S.quad( [ n0[ 0 ], yn, n0[ 1 ] ], [ s0[ 0 ], ys, s0[ 1 ] ], [ s1[ 0 ], ys, s1[ 1 ] ], [ n1[ 0 ], yn, n1[ 1 ] ], WHITE );
		for ( const [ a, b ] of [ [ n0, s0 ], [ s1, n1 ] ] ) S.strip( a, b, 13, yn + 0.4, 13, ys + 0.4, 0.4, WHITE );

	}

	// ---------- the light masts along the east edge: 18 m, an arm out over the square ----------
	buildMasts() {

		const g = new Geo(), S = this.solid, col = C( 0xdfe1e0 );
		for ( const [ x, z ] of MASTS ) {

			const y = this.base( x, z );
			g.box( x, z, y, 1, 0, 0.42, 0.42, 18, col ); S.box( x, z, y, 1, 0, 0.5, 0.5, 18, col );
			g.box( x - 4.4, z, y + 17.6, 1, 0, 9.2, 0.26, 0.32, col ); // the arm, west over the square
			g.box( x - 8.8, z, y + 16.6, 1, 0, 0.26, 0.26, 1.0, col );
			g.box( x - 8.8, z, y + 16.35, 1, 0, 0.9, 0.5, 0.25, C( 0x4b5056 ) ); // the luminaire
			g.box( x, z, y, 1, 0, 0.7, 0.7, 0.6, C( 0x8e9093 ) ); // its foot

		}
		this.add( g.build(), this.mats.vc );

	}

	// ---------- the flags on the front of Vabaduse väljak 10 ----------
	buildBanner() {

		const [ a, b ] = VV10, L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), ux = ( b[ 0 ] - a[ 0 ] ) / L, uz = ( b[ 1 ] - a[ 1 ] ) / L;
		const nx = - uz, nz = ux; // out of the building (towards the square, +z)
		const off = 0.7, s = BANNER.from + BANNER.w / 2, y = this.base( a[ 0 ] + ux * s + nx * 3, a[ 1 ] + uz * s + nz * 3 ) + BANNER.y0 + BANNER.h / 2;
		const geo = new THREE.PlaneGeometry( BANNER.w, BANNER.h, 24, 2 ), p = geo.attributes.position;
		for ( let k = 0; k < p.count; k ++ ) p.setZ( k, Math.sin( p.getX( k ) * 0.9 ) * 0.06 + Math.sin( p.getX( k ) * 2.3 + 1 ) * 0.03 ); // the cloth is not quite flat
		geo.computeVertexNormals();
		const m = new THREE.Mesh( geo, this.mats.banner );
		m.position.set( a[ 0 ] + ux * s + nx * off, y, a[ 1 ] + uz * s + nz * off );
		m.rotation.y = Math.atan2( nx, nz );
		m.castShadow = true; m.receiveShadow = true;
		this.group.add( m );
		// the cables it hangs from: a steel tube along the top
		const t = new Geo();
		t.box( m.position.x, m.position.z, y + BANNER.h / 2, ux, uz, BANNER.w + 0.6, 0.08, 0.08, STEEL );
		this.add( t.build(), this.mats.metal, false );

	}

	// ---------- Harju tänav from the square: setts, granite bollards, the ruin garden's low walls ----------
	buildHarju() {

		const g = new Geo(), b = new Geo(), S = this.solid;
		const P = [], U = [], I = [];
		for ( let k = 0; k < HJ.length - 1; k ++ ) {

			const a = HJ[ k ], c = HJ[ k + 1 ], L = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ), n = Math.ceil( L ), ux = ( c[ 0 ] - a[ 0 ] ) / L, uz = ( c[ 1 ] - a[ 1 ] ) / L;
			for ( let q = 0; q < n; q ++ ) {

				const base = P.length / 3;
				for ( const t of [ q / n, ( q + 1 ) / n ] ) for ( const w of [ - 3.6, 3.6 ] ) { const x = a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * t - uz * w, z = a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * t + ux * w; P.push( x, Math.max( this.base( x, z ), this.world.height( x, z ) + 0.03 ) + 0.04, z ); U.push( x / 2.5, z / 2.5 ); }
				I.push( base, base + 2, base + 3, base, base + 3, base + 1 );

			}

		}
		const sg = new THREE.BufferGeometry(); sg.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) ); sg.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) ); sg.setIndex( I ); sg.computeVertexNormals();
		this.add( sg, this.mats.sett, false );
		// granite bollards across the street's mouth (no cars into the Old Town)
		for ( let x = 197.8; x <= 207.2; x += 1.55 ) { const z = 279.6 + ( x - 197 ) * - 0.02, y = this.base( x, z ); b.cyl( x, z, y, 0.75, 0.22, 0.2, 10, C( 0x8a8781 ) ); b.cyl( x, z, y + 0.75, 0.12, 0.2, 0.02, 10, C( 0x8a8781 ) ); S.box( x, z, y, 1, 0, 0.42, 0.42, 0.85, WHITE ); }
		this.add( b.build(), this.mats.granite );
		// the ruin garden's walls (the houses bombed in March 1944): limestone, knee to waist high
		for ( const R of RUINS ) { const Q = pairs( R ); for ( let i = 0; i < Q.length - 1; i ++ ) { const a = Q[ i ], c = Q[ i + 1 ], ya = this.base( a[ 0 ], a[ 1 ] ), yc = this.base( c[ 0 ], c[ 1 ] ); g.strip( a, c, ya - 0.3, ya + 0.9, yc - 0.3, yc + 0.9, 0.55, WHITE, 2.5 ); S.strip( a, c, ya - 0.3, ya + 0.9, yc - 0.3, yc + 0.9, 0.55, WHITE ); } }
		this.add( g.build(), this.mats.lime );

	}

}
