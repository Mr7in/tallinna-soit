import * as THREE from 'three';
import { stagger } from './reveal.js';
import { Pools, View } from './pool.js';
import { ParkedCars } from './parked.js';
import { StreetNames } from './streetnames.js';
import { chunkJson } from './packs.js';
import CUT from './cuttings-data.json';
import SIGNS from './signs-data.json'; // town limit signs: the hull of them is the town (outside it big road decks carry no footway)
import DECKWALKS from './deckwalks-data.json'; // footway bridges OSM maps beside road decks (scripts/bridges/deck-walks.py) // rock cuttings read off the lidar (scripts/cuttings/laagna.py): Laagna tee's limestone walls
import { paintFor, parkFor } from './paint.js';
import { wallsFor, wallBare, prepWalls, sampleW, edgeFix, crossW, liftData, buildWalls } from './walls.js'; // vertical walls the smoothed terrain cannot show (scripts/walls)
// bridge decks made longer than the map built them (scripts/bridges/extend-decks.py -> public/deckext.json)
let DECKEXT = null;
const inPoly = ( P, x, z ) => { let r = false; for ( let a = 0, b = P.length - 2; a < P.length; b = a, a += 2 ) if ( ( P[ a + 1 ] > z ) !== ( P[ b + 1 ] > z ) && x < ( P[ b ] - P[ a ] ) * ( z - P[ a + 1 ] ) / ( P[ b + 1 ] - P[ a + 1 ] ) + P[ a ] ) r = ! r; return r; };
// base map pavements the robot found lying on lanes beside a deck (scripts/sweep/neardeck-walks.py -> public/walkfix.json)
let WALKFIX = null;
const walkFix = () => WALKFIX || ( WALKFIX = fetch( './walkfix.json' ).then( r => r.ok ? r.json() : null ).catch( () => null ) );
const deckExt = () => DECKEXT || ( DECKEXT = /nodeckext/.test( location.search ) ? Promise.resolve( null ) : fetch( './deckext.json' ).then( r => r.ok ? r.json() : null ).catch( () => null ) ); // ?nodeckext: the map as built (to compare)
import { models, LENS, LENS_Z } from './props.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ORIGIN_E, ORIGIN_N, CELL, cellGrid } from './world.js';
import { onIdle } from './idle.js';
import { REPLACED_WAYS, onReplacedRamp } from './malls.js';
// tests on a deck's points ( x, z, y, ... ): true drops the map's deck (a module that builds that bridge itself adds one)
export const DROP_DECKS = [];
// ways dropped from the map because a module builds what stands there (the upper linkspan at the D-terminal: src/silja.js)
export const DROP_WAYS = new Set(), FLAT_WAYS = new Set(), DROP_PIERS = []; // DROP_PIERS: tests ( x, z ) on pier rows // FLAT_WAYS: ways laid on the ground whatever heights the map gave them

const PIER = new THREE.BoxGeometry( 1, 1, 1 );
const COLUMN = new THREE.CylinderGeometry( 0.5, 0.5, 1, 12 );
const GLOW = new THREE.BoxGeometry( 0.3, 0.05, 0.56 ).translate( 0, 8.045, 1.21 );
const GLOW_MAT = new THREE.MeshBasicMaterial( { color: 0xfff0cc, toneMapped: false } );
GLOW_MAT.color.multiplyScalar( 2.4 );

// Streets drawn from OpenStreetMap: asphalt, pavements, kerbs, lane markings, zebra crossings,
// parking lots, plus street furniture (lamps, traffic lights, bus shelters, speed cameras, signs, benches, bins).
// Everything is draped on the terrain and kept crisp up close (world-space tiling textures).

// ---------- procedural tiling textures ----------
function canvasTex( size, repeatM, draw ) {

	const c = document.createElement( 'canvas' );
	c.width = c.height = size;
	draw( c.getContext( '2d' ), size );
	const t = new THREE.CanvasTexture( c );
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	t.userData.repeatM = repeatM;
	return t;

}

function noise( ctx, s, base, amp, n, sizeMax = 2 ) {

	ctx.fillStyle = base;
	ctx.fillRect( 0, 0, s, s );
	for ( let i = 0; i < n; i ++ ) {

		const v = ( Math.random() - 0.5 ) * amp;
		ctx.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`;
		const r = Math.random() * sizeMax + 0.5;
		ctx.fillRect( Math.random() * s, Math.random() * s, r, r );

	}

}

const TEX = {};
export function textures() {

	if ( TEX.asphalt ) return TEX;
	// Asphalt as the visual target shows it (11 Dec 2026, Martin's Nano Banana pictures): a warm mid grey with visible aggregate
	// (dark and light stones), hairline cracks and a few sealed crack lines. 1024 px over 8 m (the same 128 px a metre as
	// before, half the repeats). Still one even tone: no patches and no wear bands (they read as dark rectangles, 5 Dec).
	// world.js ground class 6 is matched to this tone: change one, change the other.
	TEX.asphalt = canvasTex( 1024, 8, ( x, s ) => {

		noise( x, s, '#686868', 84, 220000, 1.5 );
		// light stones of the aggregate, a few millimetres to a centimetre
		for ( let i = 0; i < 14000; i ++ ) { const g = 150 + Math.random() * 60; x.fillStyle = `rgba(${ g },${ g * 0.98 },${ g * 0.93 },${ 0.25 + Math.random() * 0.3 })`; const r = 0.8 + Math.random() * 1.6; x.fillRect( Math.random() * s, Math.random() * s, r, r * ( 0.6 + Math.random() * 0.8 ) ); }
		// dark binder pits
		for ( let i = 0; i < 7000; i ++ ) { x.fillStyle = `rgba(20,20,20,${ 0.2 + Math.random() * 0.25 })`; const r = 0.7 + Math.random() * 1.3; x.fillRect( Math.random() * s, Math.random() * s, r, r ); }
		// hairline cracks
		x.lineCap = 'round';
		for ( let i = 0; i < 9; i ++ ) {

			x.strokeStyle = `rgba(22,22,22,${ 0.18 + Math.random() * 0.14 })`;
			x.lineWidth = 0.9 + Math.random() * 0.8;
			x.beginPath();
			let px = Math.random() * s, py = Math.random() * s, a = Math.random() * 6.3;
			x.moveTo( px, py );
			for ( let k = 0, n = 6 + Math.random() * 14; k < n; k ++ ) { a += ( Math.random() - 0.5 ) * 1.1; const l = 8 + Math.random() * 22; px += Math.cos( a ) * l; py += Math.sin( a ) * l; x.lineTo( px, py ); }
			x.stroke();

		}

		// two sealed cracks: thin, darker tar lines, nearly straight
		for ( let i = 0; i < 2; i ++ ) {

			x.strokeStyle = 'rgba(28,27,26,0.32)';
			x.lineWidth = 3 + Math.random() * 2;
			x.beginPath();
			let px = Math.random() * s, py = Math.random() * s; const a = Math.random() * 6.3;
			x.moveTo( px, py );
			for ( let k = 0; k < 10; k ++ ) { px += Math.cos( a ) * 30 + ( Math.random() - 0.5 ) * 8; py += Math.sin( a ) * 30 + ( Math.random() - 0.5 ) * 8; x.lineTo( px, py ); }
			x.stroke();

		}

	} );
	TEX.paving = canvasTex( 512, 2.4, ( x, s ) => {

		noise( x, s, '#a9a69f', 40, 9000, 1.5 );
		const k = s / 8; // 0.3 m slabs
		for ( let i = 0; i < 8; i ++ ) for ( let j = 0; j < 8; j ++ ) {

			x.fillStyle = Math.random() < 0.5 ? `rgba(${ Math.random() < 0.5 ? '0,0,0' : '255,255,255' },${ Math.random() * 0.13 })` : `rgba(${ Math.random() < 0.5 ? '150,120,90' : '90,100,110' },${ Math.random() * 0.12 })`; // slab to slab: lighter, darker, warmer, cooler (visual target)
			x.fillRect( i * k, j * k, k, k );

		}

		x.strokeStyle = 'rgba(60,58,54,0.55)';
		x.lineWidth = 2;
		for ( let i = 0; i <= 8; i ++ ) {

			x.beginPath(); x.moveTo( i * k, 0 ); x.lineTo( i * k, s ); x.stroke();
			x.beginPath(); x.moveTo( 0, i * k ); x.lineTo( s, i * k ); x.stroke();

		}

	} );
	TEX.cobble = canvasTex( 512, 2, ( x, s ) => {

		noise( x, s, '#6d6861', 30, 3000, 1 );
		const k = s / 12;
		for ( let j = 0; j < 12; j ++ ) for ( let i = 0; i < 12; i ++ ) {

			const g = 110 + Math.random() * 60;
			x.fillStyle = `rgb(${ g },${ g * 0.95 },${ g * 0.88 })`;
			x.beginPath();
			x.ellipse( ( i + ( j % 2 ) * 0.5 ) * k, j * k + k / 2, k * 0.44, k * 0.4, 0, 0, 7 );
			x.fill();

		}

	} );
	TEX.gravel = canvasTex( 256, 3, ( x, s ) => noise( x, s, '#8b8170', 90, 9000, 2.5 ) );
	// sand and bare earth roads: warm, pale, soft grain with darker damp patches
	TEX.sand = canvasTex( 256, 3.4, ( x, s ) => {

		noise( x, s, '#a8956f', 46, 12000, 1.6 );
		for ( let i = 0; i < 9; i ++ ) { x.fillStyle = `rgba(70,52,30,${ 0.03 + Math.random() * 0.05 })`; x.beginPath(); x.ellipse( Math.random() * s, Math.random() * s, 20 + Math.random() * 50, 12 + Math.random() * 30, Math.random() * 3, 0, 7 ); x.fill(); }

	} );
	// a track over grass: worn turf, the earth showing through
	TEX.turf = canvasTex( 256, 3, ( x, s ) => {

		noise( x, s, '#55602c', 60, 14000, 1.8 );
		for ( let i = 0; i < 14; i ++ ) { x.fillStyle = `rgba(120,98,60,${ 0.08 + Math.random() * 0.14 })`; x.beginPath(); x.ellipse( Math.random() * s, Math.random() * s, 10 + Math.random() * 34, 8 + Math.random() * 20, Math.random() * 3, 0, 7 ); x.fill(); }

	} );
	// Lasnamäe limestone as it stands in the walls of the Laagna tee channel: flat beds a hand to half a metre thick, grey to
	// warm buff, darker bedding joints, a few vertical joints that stop at a bed, rust and damp streaks. Tile: 8 m along, 8 m up.
	TEX.pae = canvasTex( 512, 8, ( x, s ) => {

		noise( x, s, '#a39d8d', 30, 5000, 2 );
		let y = 0;
		while ( y < s ) {

			const h = 6 + Math.random() * 26, g = 138 + Math.random() * 46, w = 0.94 + Math.random() * 0.05;
			x.fillStyle = `rgba(${ g },${ g * w },${ g * ( w - 0.09 ) },0.78)`; x.fillRect( 0, y, s, h );
			// the bed's own grain and broken face
			for ( let i = 0; i < h * 5; i ++ ) { x.fillStyle = `rgba(${ Math.random() < 0.5 ? '0,0,0' : '255,250,235' },${ Math.random() * 0.1 })`; x.fillRect( Math.random() * s, y + Math.random() * h, 4 + Math.random() * 30, 1 + Math.random() * 3 ); }
			// vertical joints, each within its bed
			for ( let i = 0, n = 2 + Math.random() * 5; i < n; i ++ ) { const jx = Math.random() * s; x.fillStyle = 'rgba(40,36,28,0.5)'; x.fillRect( jx, y, 1.5, h ); x.fillStyle = 'rgba(255,250,235,0.16)'; x.fillRect( jx + 1.5, y, 1.5, h ); }
			// the bedding joint under it: a dark line with a lit edge below
			x.fillStyle = 'rgba(38,34,27,0.62)'; x.fillRect( 0, y + h - 1.6, s, 1.6 );
			x.fillStyle = 'rgba(255,250,235,0.14)'; x.fillRect( 0, y + h, s, 1.2 );
			y += h;

		}

		for ( let i = 0; i < 7; i ++ ) { const sx = Math.random() * s, sy = Math.random() * s, g = x.createLinearGradient( 0, sy, 0, sy + 140 ); g.addColorStop( 0, `rgba(${ Math.random() < 0.5 ? '120,84,48' : '48,52,44' },0.2)` ); g.addColorStop( 1, 'rgba(0,0,0,0)' ); x.fillStyle = g; x.fillRect( sx, sy, 8 + Math.random() * 26, 140 ); }

	} );
	// kerb stones, 1 m long (visual target, 11 Dec 2026): concrete grain, a joint at each end, a lighter worn top edge
	TEX.kerb = canvasTex( 256, 1, ( x, s ) => {

		noise( x, s, '#bdbab2', 34, 9000, 1.4 );
		x.fillStyle = 'rgba(70,68,62,0.45)'; x.fillRect( 0, 0, 2.5, s );
		x.fillStyle = 'rgba(255,255,250,0.18)'; x.fillRect( 3, 0, 1.5, s );

	} );
	TEX.white = new THREE.Color( 0xf0f0ea );
	return TEX;

}

// every point of a way (flat x, z[, y] list) lies where the predicate says another builder draws the surface
function hiddenWay( hidden, flat, stride ) {

	if ( ! flat || flat.length < stride ) return false;
	for ( let k = 0; k < flat.length; k += stride ) if ( ! hidden( flat[ k ], flat[ k + 1 ] ) ) return false;
	return true;

}

function surfaceMat( tex, factor, units ) {

	return new THREE.MeshLambertMaterial( { map: tex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: units } );

}

// ---------- draped mesh builder ----------
// Footway / cycleway bridges beside a road deck, in a 10 m grid of segments: a deck's spare slab with one of these in it is a
// footway on a kerb, however wide (10 Dec 2026, the Pärnu mnt viaduct drew its footways and cycle path as asphalt shoulder)
const WALK_GRID = new Map();
for ( const L of DECKWALKS ) for ( let k = 0; k + 3 < L.length; k += 2 ) {

	const ax = L[ k ], az = L[ k + 1 ], bx = L[ k + 2 ], bz = L[ k + 3 ];
	for ( let gx = Math.floor( Math.min( ax, bx ) / 10 ) - 1; gx <= Math.floor( Math.max( ax, bx ) / 10 ) + 1; gx ++ ) for ( let gz = Math.floor( Math.min( az, bz ) / 10 ) - 1; gz <= Math.floor( Math.max( az, bz ) / 10 ) + 1; gz ++ ) {

		const key = gx * 65536 + gz;
		if ( ! WALK_GRID.has( key ) ) WALK_GRID.set( key, [] );
		WALK_GRID.get( key ).push( ax, az, bx, bz );

	}

}
// The town: the convex hull of the town limit signs plus 120 m (scripts/street/build-rails.py uses the same). Outside it a
// big road's bridge (motorway .. secondary) has a hard shoulder and the rail on the slab beside the lanes, not a footway on a
// kerb (robot 4, 12 Dec 2026: eight highway bridges and ramps round Väo, Jüri, Saue, Tartu mnt had a paved footway the photos
// do not show). A footway OSM maps beside such a deck still makes one (`walkNear`).
const TOWN = ( () => {

	const P = SIGNS.filter( s => s.t === 0 || s.t === 1 ).map( s => [ s.x, s.z ] ).sort( ( a, b ) => a[ 0 ] - b[ 0 ] || a[ 1 ] - b[ 1 ] );
	if ( P.length < 3 ) return null;
	const cr = ( o, a, b ) => ( a[ 0 ] - o[ 0 ] ) * ( b[ 1 ] - o[ 1 ] ) - ( a[ 1 ] - o[ 1 ] ) * ( b[ 0 ] - o[ 0 ] ), lo = [], hi = [];
	for ( const p of P ) { while ( lo.length >= 2 && cr( lo[ lo.length - 2 ], lo[ lo.length - 1 ], p ) <= 0 ) lo.pop(); lo.push( p ); }
	for ( let i = P.length - 1; i >= 0; i -- ) { const p = P[ i ]; while ( hi.length >= 2 && cr( hi[ hi.length - 2 ], hi[ hi.length - 1 ], p ) <= 0 ) hi.pop(); hi.push( p ); }
	lo.pop(); hi.pop();
	return lo.concat( hi ); // counter-clockwise in x, z

} )();
const inTown = ( x, z ) => {

	if ( ! TOWN ) return true;
	let inside = true, near = Infinity;
	for ( let i = 0; i < TOWN.length; i ++ ) {

		const a = TOWN[ i ], b = TOWN[ ( i + 1 ) % TOWN.length ], dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ], l2 = dx * dx + dz * dz;
		if ( dx * ( z - a[ 1 ] ) - dz * ( x - a[ 0 ] ) < 0 ) inside = false;
		const t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - a[ 0 ] ) * dx + ( z - a[ 1 ] ) * dz ) / l2 ) ) : 0;
		near = Math.min( near, Math.hypot( x - a[ 0 ] - dx * t, z - a[ 1 ] - dz * t ) );

	}

	return inside || near < 120;

};
const walkNear = ( x, z, r ) => {

	const S = WALK_GRID.get( Math.floor( x / 10 ) * 65536 + Math.floor( z / 10 ) );
	if ( ! S ) return false;
	for ( let k = 0; k < S.length; k += 4 ) {

		const ax = S[ k ], az = S[ k + 1 ], dx = S[ k + 2 ] - ax, dz = S[ k + 3 ] - az, l2 = dx * dx + dz * dz;
		const t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ) : 0;
		if ( Math.hypot( x - ax - dx * t, z - az - dz * t ) < r ) return true;

	}
	return false;

};

export class Builder {

	constructor( world, repeatM ) {

		this.w = world; this.rep = repeatM;
		this.p = []; this.uv = []; this.i = [];

	}

	v( x, z, lift, yAt ) {

		const y = typeof yAt === 'number' ? yAt : yAt ? yAt( x, z ) : this.w.heightSmooth( x, z );
		this.p.push( x, y + lift, z );
		this.uv.push( x / this.rep, z / this.rep );
		return this.p.length / 3 - 1;

	}

	// a vertex with its own texture coordinates (metres along and up a wall)
	vu( x, y, z, u, v ) { this.p.push( x, y, z ); this.uv.push( u / this.rep, v / this.rep ); return this.p.length / 3 - 1; }

	quad( a, b, c, d ) { this.i.push( a, b, c, a, c, d ); }

	// strip between lateral offsets o0..o1 (left positive) along a polyline [[x,z],...]
	strip( pts, o0, o1, lift, step = 4, yAt = null ) {

		const n = pts.length;
		if ( n < 2 ) return;
		const L = [], R = [];
		for ( let k = 0; k < n; k ++ ) {

			const a = pts[ Math.max( 0, k - 1 ) ], b = pts[ k ], c = pts[ Math.min( n - 1, k + 1 ) ];
			let d1x = b[ 0 ] - a[ 0 ], d1z = b[ 1 ] - a[ 1 ], d2x = c[ 0 ] - b[ 0 ], d2z = c[ 1 ] - b[ 1 ];
			const l1 = Math.hypot( d1x, d1z ) || 1, l2 = Math.hypot( d2x, d2z ) || 1;
			d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
			if ( k === 0 ) { d1x = d2x; d1z = d2z; }
			if ( k === n - 1 ) { d2x = d1x; d2z = d1z; }
			// left normal of direction (dx,dz) in x-east/z-south frame is (dz, -dx)
			let nx = d1z + d2z, nz = - d1x - d2x;
			const nl = Math.hypot( nx, nz ) || 1;
			nx /= nl; nz /= nl;
			const miter = Math.min( 2, 1 / Math.max( 0.3, nx * d1z - nz * d1x ) );
			// an offset may be a function of the point (a road that widens, a lane line that moves over)
			const q1 = typeof o1 === 'function' ? o1( b ) : o1, q0 = typeof o0 === 'function' ? o0( b ) : o0;
			L.push( [ b[ 0 ] + nx * q1 * miter, b[ 1 ] + nz * q1 * miter ] );
			R.push( [ b[ 0 ] + nx * q0 * miter, b[ 1 ] + nz * q0 * miter ] );

		}

		const ys = Array.isArray( yAt ) ? yAt : pts[ 0 ].length > 2 ? pts.map( p => p[ 2 ] ) : null;
		const Y = ( k, t ) => ys ? ys[ k ] + ( ys[ Math.min( n - 1, k + 1 ) ] - ys[ k ] ) * t : yAt;
		let pl = this.v( L[ 0 ][ 0 ], L[ 0 ][ 1 ], lift, Y( 0, 0 ) ), pr = this.v( R[ 0 ][ 0 ], R[ 0 ][ 1 ], lift, Y( 0, 0 ) );
		for ( let k = 0; k + 1 < n; k ++ ) {

			const len = Math.hypot( pts[ k + 1 ][ 0 ] - pts[ k ][ 0 ], pts[ k + 1 ][ 1 ] - pts[ k ][ 1 ] );
			const m = Math.max( 1, Math.ceil( len / step ) );
			for ( let s = 1; s <= m; s ++ ) {

				const t = s / m;
				const ql = this.v( L[ k ][ 0 ] + ( L[ k + 1 ][ 0 ] - L[ k ][ 0 ] ) * t, L[ k ][ 1 ] + ( L[ k + 1 ][ 1 ] - L[ k ][ 1 ] ) * t, lift, Y( k, t ) );
				const qr = this.v( R[ k ][ 0 ] + ( R[ k + 1 ][ 0 ] - R[ k ][ 0 ] ) * t, R[ k ][ 1 ] + ( R[ k + 1 ][ 1 ] - R[ k ][ 1 ] ) * t, lift, Y( k, t ) );
				this.quad( pr, pl, ql, qr );
				pl = ql; pr = qr;

			}

		}

	}

	// the same wall with texture coordinates along it (metres from its start) and up it: kerb stones show their joints
	wallAlong( pts, off, ys, h0, h1 ) {

		let s = 0;
		for ( let k = 0; k + 1 < pts.length; k ++ ) {

			const [ ax, az ] = pts[ k ], [ bx, bz ] = pts[ k + 1 ];
			const l = Math.hypot( bx - ax, bz - az ) || 1, nx = ( bz - az ) / l, nz = - ( bx - ax ) / l;
			const ya = typeof ys[ k ] === 'number' ? ys[ k ] : this.w.heightSmooth( ax, az ), yb = typeof ys[ k + 1 ] === 'number' ? ys[ k + 1 ] : this.w.heightSmooth( bx, bz );
			const X0 = ax + nx * off, Z0 = az + nz * off, X1 = bx + nx * off, Z1 = bz + nz * off;
			const a0 = this.vu( X0, ya + h0, Z0, s, h0 ), a1 = this.vu( X0, ya + h1, Z0, s, h1 ), b0 = this.vu( X1, yb + h0, Z1, s + l, h0 ), b1 = this.vu( X1, yb + h1, Z1, s + l, h1 );
			this.quad( a0, b0, b1, a1 );
			s += l;

		}

	}

	// vertical wall along a polyline at lateral offset off (left positive), from y+h0 to y+h1
	wall( pts, off, ys, h0, h1 ) {

		if ( ! ys ) ys = pts.map( p => p[ 2 ] );
		if ( this.alongUV && h1 - h0 < 0.3 ) return this.wallAlong( pts, off, ys, h0, h1 ); // kerb faces only, not parapets
		for ( let k = 0; k + 1 < pts.length; k ++ ) {

			const [ ax, az ] = pts[ k ], [ bx, bz ] = pts[ k + 1 ];
			const l = Math.hypot( bx - ax, bz - az ) || 1, nx = ( bz - az ) / l, nz = - ( bx - ax ) / l;
			const a0 = this.v( ax + nx * off, az + nz * off, h0, ys[ k ] ), a1 = this.v( ax + nx * off, az + nz * off, h1, ys[ k ] );
			const b0 = this.v( bx + nx * off, bz + nz * off, h0, ys[ k + 1 ] ), b1 = this.v( bx + nx * off, bz + nz * off, h1, ys[ k + 1 ] );
			this.quad( a0, b0, b1, a1 );

		}

	}

	disc( x, z, r, lift, seg = 14, yAt = null ) {

		const c = this.v( x, z, lift, yAt );
		const first = this.p.length / 3;
		for ( let k = 0; k < seg; k ++ ) this.v( x + Math.cos( k / seg * 6.283 ) * r, z + Math.sin( k / seg * 6.283 ) * r, lift, yAt );
		for ( let k = 0; k < seg; k ++ ) this.i.push( c, first + ( k + 1 ) % seg, first + k );

	}

	// rectangle centred at (x,z), half sizes along (ax,az) and across
	rect( x, z, ax, az, ha, hc, lift ) {

		const cx = az, cz = - ax;
		const a = this.v( x + ax * ha + cx * hc, z + az * ha + cz * hc, lift );
		const b = this.v( x + ax * ha - cx * hc, z + az * ha - cz * hc, lift );
		const c = this.v( x - ax * ha - cx * hc, z - az * ha - cz * hc, lift );
		const d = this.v( x - ax * ha + cx * hc, z - az * ha + cz * hc, lift );
		this.quad( a, b, c, d );

	}

	// side( x, z ): -1 / 1 for the two sides of a wall the surface must not climb (0: no wall near): a triangle with corners on
	// both sides is left out
	// cut( ax, az, bx, bz ): true when that edge crosses a vertical wall (src/walls.js): such a triangle is split down to
	// about a metre and what still crosses is left out, so the surface ends at the wall on both levels
	polygon( flat, lift, side = null, yAt = null, cut = null, e2 = 36 ) {

		const pts = [];
		for ( let k = 0; k < flat.length; k += 2 ) pts.push( new THREE.Vector2( flat[ k ], flat[ k + 1 ] ) );
		if ( pts.length < 3 ) return;
		const tris = THREE.ShapeUtils.triangulateShape( pts, [] );
		// in a harbour zone nothing is laid over the water (the base map's quays reach over the berths)
		const W = this.w, wet = W && W.harbour && W.harbourWater( pts[ 0 ].x, pts[ 0 ].y ) !== null ? ( x, z ) => W.harbourWater( x, z ) === true : null;
		// split big triangles so the area follows the terrain instead of floating over it
		const P = pts.map( p => [ p.x, p.y ] ), key = new Map(), idx = [];
		const vid = ( a ) => {

			const k = ( Math.round( a[ 0 ] * 100 ) + 2097152 ) * 4194304 + Math.round( a[ 1 ] * 100 ) + 2097152; // centimetre grid, as a number
			let i = key.get( k );
			if ( i === undefined ) { i = this.v( a[ 0 ], a[ 1 ], lift, yAt ); key.set( k, i ); }
			return i;

		};

		const mid = ( a, b ) => [ ( a[ 0 ] + b[ 0 ] ) / 2, ( a[ 1 ] + b[ 1 ] ) / 2 ];
		const d2 = ( a, b ) => ( a[ 0 ] - b[ 0 ] ) ** 2 + ( a[ 1 ] - b[ 1 ] ) ** 2;
		const split = ( a, b, c, depth ) => {

			const ab = d2( a, b ), bc = d2( b, c ), ca = d2( c, a ), m = Math.max( ab, bc, ca );
			const X = cut && ( cut( a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ] ) || cut( b[ 0 ], b[ 1 ], c[ 0 ], c[ 1 ] ) || cut( c[ 0 ], c[ 1 ], a[ 0 ], a[ 1 ] ) );
			if ( X && ( m < 1.7 || depth > 15 || idx.length > 60000 ) ) return;
			if ( ! X && ( m < e2 || depth > 11 || idx.length > 60000 ) ) {

				if ( side ) { const sa = side( a[ 0 ], a[ 1 ] ), sb = side( b[ 0 ], b[ 1 ] ), sc = side( c[ 0 ], c[ 1 ] ); if ( Math.min( sa, sb, sc ) < 0 && Math.max( sa, sb, sc ) > 0 ) return; }
				if ( wet && wet( ( a[ 0 ] + b[ 0 ] + c[ 0 ] ) / 3, ( a[ 1 ] + b[ 1 ] + c[ 1 ] ) / 3 ) ) return;
				idx.push( vid( a ), vid( c ), vid( b ) ); return;

			}
			if ( m === ab ) { const q = mid( a, b ); split( a, q, c, depth + 1 ); split( q, b, c, depth + 1 ); }
			else if ( m === bc ) { const q = mid( b, c ); split( a, b, q, depth + 1 ); split( a, q, c, depth + 1 ); }
			else { const q = mid( c, a ); split( a, b, q, depth + 1 ); split( q, b, c, depth + 1 ); }

		};

		for ( const t of tris ) split( P[ t[ 0 ] ], P[ t[ 1 ] ], P[ t[ 2 ] ], 0 );
		for ( const i of idx ) this.i.push( i );

	}

	mesh( mat, order ) {

		if ( ! this.i.length ) return null;
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( this.p, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( this.uv, 2 ) );
		g.setIndex( this.i );
		g.computeVertexNormals();
		g.computeBoundingSphere();
		const m = new THREE.Mesh( g, mat );
		m.renderOrder = order;
		return m;

	}

}

// resample a polyline at ~1 m and return the runs where keep(x, z, s) is true
function runs( pts, keep, step = 1 ) {

	const out = [];
	let cur = null, s = 0;
	for ( let k = 0; k + 1 < pts.length; k ++ ) {

		const [ ax, az ] = pts[ k ], [ bx, bz ] = pts[ k + 1 ];
		const len = Math.hypot( bx - ax, bz - az );
		const m = Math.max( 1, Math.ceil( len / step ) );
		for ( let i = ( k === 0 ? 0 : 1 ); i <= m; i ++ ) {

			const t = i / m, x = ax + ( bx - ax ) * t, z = az + ( bz - az ) * t;
			const ss = s + len * t;
			const sw = pts[ k ].s === undefined ? ss : pts[ k ].s + ( pts[ k + 1 ].s - pts[ k ].s ) * t; // distance along the whole way
			if ( keep( x, z, sw, ( bx - ax ) / ( len || 1 ), ( bz - az ) / ( len || 1 ) ) ) {

				if ( ! cur ) { cur = []; out.push( cur ); }
				const q = pts[ k ].length > 2 ? [ x, z, pts[ k ][ 2 ] + ( pts[ k + 1 ][ 2 ] - pts[ k ][ 2 ] ) * t ] : [ x, z ];
				q.s = sw;
				cur.push( q );

			} else cur = null;

		}

		s += len;

	}

	return out.filter( r => r.length > 1 );

}

// ---------- lanes, tapers and paint ----------
// A street piece carries (index 11): whether it is painted, where the piece starts along its way, the way's length,
// and for each end of the way a taper: its length, the width of the neighbouring way, that way's lanes.
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );
// width of the way at distance s from its start, or null when it is the same all along
function widthFn( w ) {

	const X = w[ 11 ];
	if ( ! X || ! ( X[ 3 ] || X[ 7 ] ) ) return null;
	const W = w[ 1 ], L = X[ 2 ], T0 = X[ 3 ], d0 = X[ 4 ] - W, T1 = X[ 7 ], d1 = X[ 8 ] - W;
	return s => W + ( T0 ? d0 * ( 1 - ease( s / T0 ) ) : 0 ) + ( T1 ? d1 * ( 1 - ease( ( L - s ) / T1 ) ) : 0 );

}

// the points of a piece with their height and distance along the way (p.s); finer inside a taper so it curves
// pavements stand this much over the street (Martin, 2.12.2026: a low kerb, felt but no fall)
export const RAISE = 0.045;

// the ground class map of a chunk: a base64 PNG (RGB, north row first, 0.5 m cells) -> main class per cell (south row first), plus the RGBA pixels
async function decodeClass( b64 ) {

	try {

		const bin = Uint8Array.from( atob( b64 ), ch => ch.charCodeAt( 0 ) );
		const bmp = await createImageBitmap( new Blob( [ bin ], { type: 'image/png' } ), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' } );
		const S = bmp.width;
		const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas( S, S ) : Object.assign( document.createElement( 'canvas' ), { width: S, height: S } );
		const x = cv.getContext( '2d', { willReadFrequently: true } );
		x.drawImage( bmp, 0, 0 );
		const px = x.getImageData( 0, 0, S, S ).data, out = new Uint8Array( S * S );
		out.size = S;
		for ( let k = 0; k < out.length; k ++ ) out[ k ] = px[ k * 4 ];
		out.rgba = new Uint8Array( px.buffer ); // R main class, G other class, B the main one's share: the shader's edges
		bmp.close && bmp.close();
		return out;

	} catch ( e ) { return null; }

}

function roadPoints( w ) {

	const flat = w[ 7 ], ys = w[ 9 ], X = w[ 11 ], pts = [];
	let s = X ? X[ 1 ] : 0;
	const L = X ? X[ 2 ] : 0, T0 = X ? X[ 3 ] : 0, T1 = X ? X[ 7 ] : 0;
	for ( let k = 0, q = 0; k < flat.length; k += 2, q ++ ) {

		const p = ys ? [ flat[ k ], flat[ k + 1 ], ys[ q ] ] : [ flat[ k ], flat[ k + 1 ] ];
		if ( k > 0 ) {

			const a = pts[ pts.length - 1 ], len = Math.hypot( p[ 0 ] - a[ 0 ], p[ 1 ] - a[ 1 ] );
			if ( ( T0 && a.s < T0 || T1 && s + len > L - T1 ) && len > 3 ) {

				const m = Math.ceil( len / 2.7 );
				for ( let i = 1; i < m; i ++ ) { const t = i / m, c = a.map( ( v, j ) => v + ( p[ j ] - v ) * t ); c.s = a.s + len * t; pts.push( c ); }

			}

			s += len;

		}

		p.s = s;
		pts.push( p );

	}

	return pts;

}

// painted lines of a carriageway: offsets from the centre line (left of the way direction positive).
// t: 0 lane line, 1 dashed centre line, 2 solid centre line, 3 double solid; d: which direction of travel a lane line belongs to
// OSM's lane tags of the pieces of one street disagree (3, 2, 3, 4 lanes within 150 m, forward lanes 3 then 2 then 2 then 1).
// The base map's measured carriageway width is the truth the player sees, so a two-way road's lane count follows the width
// (about 3.5 m a lane); an odd count puts the extra lane on the side OSM gives more lanes to (a turn pocket).
export function lanesByWidth( W, n, f, oneway ) {

	if ( oneway || W < 9 || n < 2 ) return [ n, f ];
	const m = Math.max( 2, Math.round( W / 3.5 ) );
	const fw = f > 0 ? f : Math.floor( n / 2 ), bw = n - fw;
	const g = m % 2 ? ( fw >= bw ? ( m + 1 ) / 2 : ( m - 1 ) / 2 ) : m / 2;
	return [ m, g ];

}

function laneLines( n, oneway, f, W ) {

	// A lane is at most about 3.6 m: where the base map's carriageway is much wider than the mapped lanes need (bus bays,
	// parking along the kerb, turn pockets), the lanes keep their width from the centre line out and the spare room is
	// left unpainted at the kerb (Peterburi tee: 2 lanes on 19 m were painted as two 9.5 m lanes).
	const out = [], lw = laneW( W, n ), hw = W / 2;
	if ( oneway ) { for ( let k = 1; k < n; k ++ ) out.push( { o: hw - lw * k, t: 0, d: 1 } ); return out; }
	let mid = 0;
	if ( f > 0 && f < n ) {

		// forward lanes are on the right (right-hand traffic)
		mid = - hw + W / n * f;
		for ( let k = 1; k < f; k ++ ) out.push( { o: mid - lw * k, t: 0, d: 1 } );
		for ( let k = 1; k < n - f; k ++ ) out.push( { o: mid + lw * k, t: 0, d: - 1 } );

	} else {

		const per = Math.max( 1, Math.floor( n / 2 ) ), lh = laneW( hw, per );
		for ( let k = 1; k < per; k ++ ) out.push( { o: - lh * k, t: 0, d: 1 }, { o: lh * k, t: 0, d: - 1 } );

	}

	out.push( { o: mid, t: n >= 4 ? 3 : n === 3 ? 2 : 1, d: 0 } );
	return out;

}

// lane width: the carriageway shared out, but no lane wider than 3.6 m once the share is clearly too wide
export function laneW( W, n ) { const l = W / Math.max( 1, n ); return l > 3.9 ? 3.6 : l; }

function joinLines( own, nb, e ) {

	const key = e ? 'm1' : 'm0';
	const cd = own.find( l => l.t ), nd = nb.find( l => l.t );
	if ( cd && nd ) cd[ key ] = nd.o;
	for ( const l of nb ) {

		if ( l.t ) continue;
		let best = null;
		for ( const o of own ) if ( ! o.t && o.d === l.d && o[ key ] === undefined && ( ! best || Math.abs( o.o - l.o ) < Math.abs( best.o - l.o ) ) ) best = o;
		if ( best && Math.abs( best.o - l.o ) < 3.5 ) best[ key ] = l.o;

	}

}

// lane arrows: flat shapes in metres, u along the lane and v to the left. m: 1 left, 2 straight on, 4 right
function arrowShape( m ) {

	const P = [], through = m & 2, top = through ? 0.8 : 1.05;
	P.push( [ [ - 2.2, - 0.075 ], [ top, - 0.075 ], [ top, 0.075 ], [ - 2.2, 0.075 ] ] );
	if ( through ) P.push( [ [ 0.8, - 0.36 ], [ 2.4, 0 ], [ 0.8, 0.36 ] ] );
	const branch = sg => { const u = through ? - 0.6 : 0.9; P.push( [ [ u - 0.15, 0 ], [ u + 0.15, 0 ], [ u + 0.15, 0.45 * sg ], [ u - 0.15, 0.45 * sg ] ], [ [ u - 0.55, 0.45 * sg ], [ u + 0.55, 0.45 * sg ], [ u, 1.15 * sg ] ] ); };
	if ( m & 1 ) branch( 1 );
	if ( m & 4 ) branch( - 1 );
	return P;

}

export const SEA_LEVEL = 0.0;
const WATER_GEO = new THREE.PlaneGeometry( 250, 250, 1, 1 ).rotateX( - Math.PI / 2 );
// water: dark green-blue, glossy, with small moving ripples; the mask texture cuts out the shore
function waterMaterial( mask, time, env ) {

	const m = new THREE.MeshStandardMaterial( { color: 0x23424c, roughness: 0.06, metalness: 0.1, transparent: true, opacity: mask ? 0.88 : 0.94, alphaMap: mask || null, alphaTest: mask ? 0.5 : 0, envMap: env || null, envMapIntensity: 0.9, depthWrite: true } );
	m.onBeforeCompile = s => {

		s.uniforms.uTime = time;
		s.vertexShader = s.vertexShader.replace( '#include <common>', '#include <common>\nvarying vec3 vWp;' ).replace( '#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' );
		s.fragmentShader = s.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying vec3 vWp;\nuniform float uTime;' )
			.replace( '#include <normal_fragment_begin>', `#include <normal_fragment_begin>
				vec2 q = vWp.xz;
				float a = sin( q.x * 0.71 + q.y * 0.23 + uTime * 1.3 ) + sin( q.y * 1.13 - q.x * 0.31 - uTime * 1.1 ) + 0.5 * sin( q.x * 2.37 + q.y * 1.61 + uTime * 2.1 ) + 0.3 * sin( q.x * 4.1 - q.y * 3.3 - uTime * 2.9 );
				float b = cos( q.x * 1.07 - q.y * 0.37 - uTime * 1.2 ) + cos( q.y * 0.83 + q.x * 0.41 + uTime * 1.4 ) + 0.5 * cos( q.x * 1.9 - q.y * 2.6 + uTime * 1.9 ) + 0.3 * cos( q.y * 4.3 + q.x * 2.9 + uTime * 3.1 );
				float fade = 1.0 / ( 1.0 + length( vViewPosition ) * 0.02 ); // calmer far away, no moire
				normal = normalize( normal + ( viewMatrix * vec4( a * 0.018 * fade, 0.0, b * 0.018 * fade, 0.0 ) ).xyz );` );

	};

	return m;

}
const DIM = 0.13;
// Wheel tracks (visual target, 11 Dec 2026): a soft dark film where the tyres run, 0.95 m either side of every painted lane line.
// Not the old wear bands (5 Dec: they ended square with each dash and read as dark rectangles): this one runs on under the gaps
// of a dashed line, is a bell across (uv.y -1..1), fades in and out over 15 m at a line's real ends (uv.x 0..1; a chunk edge is
// no end) and wanders a little in strength along the road.
function wearMat() {

	const m = new THREE.MeshBasicMaterial( { color: 0x0b0b0a, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 0.8, polygonOffsetUnits: - 6 } );
	m.onBeforeCompile = sh => {

		sh.vertexShader = sh.vertexShader
			.replace( '#include <common>', '#include <common>\nvarying vec2 vWr; varying vec2 vWp;' )
			.replace( '#include <begin_vertex>', '#include <begin_vertex>\nvWr = uv; vWp = ( modelMatrix * vec4( position, 1.0 ) ).xz;' );
		sh.fragmentShader = sh.fragmentShader
			.replace( '#include <common>', '#include <common>\nvarying vec2 vWr; varying vec2 vWp;' )
			.replace( '#include <color_fragment>', '#include <color_fragment>\nfloat wv = 0.75 + 0.25 * sin( vWp.x * 0.071 + vWp.y * 0.053 ) * sin( vWp.x * 0.019 - vWp.y * 0.027 );\ndiffuseColor.a = 0.22 * exp( - vWr.y * vWr.y * 2.4 ) * clamp( vWr.x, 0.0, 1.0 ) * wv;' );

	};
	return m;

}

export class Roads {

	constructor( world ) {

		this.world = world;
		this.group = new THREE.Group();
		world.group.add( this.group );
		world.props = this;
		world.roads = this;
		this.chunks = new Map();
		this.falling = [];
		this.t = 0;
		this.radius = 2;
		this.fence = 1; this.propRing = 9; // street furniture detail (propLod)
		this.asked = new Set(); // chunks waiting in the job queue to be started
		this.keep = new Set();
		this.onPropFall = null;
		this.parked = new ParkedCars( this );
		this.names = new StreetNames( this );
		const T = textures();
		this.mats = {
			// small offsets only: a large polygon offset pulls the street in front of the wheels at low camera angles
			asphalt: surfaceMat( T.asphalt, - 0.5, - 4 ),
			parking: surfaceMat( T.asphalt, - 0.25, - 3 ),
			paving: surfaceMat( T.paving, - 0.5, - 5.5 ), // over the asphalt where they meet (base map islands and footways)
			cobble: surfaceMat( T.cobble, - 0.5, - 4 ),
			gravel: surfaceMat( T.gravel, - 0.25, - 2 ),
			sand: surfaceMat( T.sand, - 0.25, - 2 ),
			turf: surfaceMat( T.turf, - 0.25, - 2 ),
			kerb: new THREE.MeshLambertMaterial( { map: T.kerb, color: 0xfafaf8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 0.5, polygonOffsetUnits: - 4 } ),
			mark: new THREE.MeshLambertMaterial( { color: 0xf3f3ee, side: THREE.DoubleSide, emissive: 0x303030, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 8 } ),
			// the darker bands where the tyres run (traced paint only): a thin dark film, soft enough to read as worn asphalt
			wear: wearMat(),
		};
		// (car parks and yards are the same asphalt as the street: a 10 % darker tint came out a third darker after the tone
		// curve, so every yard, driveway and car park lay on the street as a dark grey patch)
		// asphalt footways (Tallinn base map): the same asphalt, lighter than the carriageway, as pavements are without the traffic
		this.mats.walk = surfaceMat( T.asphalt, - 0.5, - 5.5 );
		this.mats.walk.emissive.setHex( 0x262626 );
		// manhole and drain covers: dark cast iron, a little shine
		this.mats.iron = new THREE.MeshStandardMaterial( { color: 0x34322f, roughness: 0.55, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: - 3, polygonOffsetUnits: - 6 } );
		this.mats.rail = new THREE.MeshLambertMaterial( { color: 0xc4c8cc, emissive: 0x2a2c2e, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 8 } );
		this.mats.sleeper = new THREE.MeshLambertMaterial( { color: 0x5b4b3d, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 0.5, polygonOffsetUnits: - 4 } );
		world.barrier = ( p, n ) => this.barrier( p, n );
		this.mats.tunnel =  new THREE.MeshLambertMaterial( { color: 0x8d8f8c, emissive: 0x23221f, side: THREE.DoubleSide } );
		this.mats.rwall = new THREE.MeshLambertMaterial( { color: 0xb4b2ab, emissive: 0x34332f, side: THREE.DoubleSide } ); // retaining walls: light concrete
		this.mats.pae = new THREE.MeshLambertMaterial( { map: T.pae, emissive: 0x1c1b18, side: THREE.DoubleSide } ); // limestone faces of a rock cutting
		// the concrete shoulder between the outer lane and the rock
		this.mats.verge = surfaceMat( T.asphalt, - 0.1, - 1 ); this.mats.verge.emissive.setHex( 0x3a3936 );
		this.time = { value: 0 };
		onIdle( deadline => this.work( deadline - 1.5 ) ); // street chunks between the frames (idle.js)

	}

	update( x, z ) {

		// the open sea: one big sheet of water just under sea level that follows the car. Land lies above it,
		// the sea bed (terrain marked as sea is at -0.6 m) below it, so the shore draws itself.
		if ( ! this.sea ) {

			this.sea = new THREE.Mesh( new THREE.PlaneGeometry( 24000, 24000, 1, 1 ).rotateX( - Math.PI / 2 ), waterMaterial( null, this.time, this.env ) );
			this.sea.renderOrder = 6; this.sea.userData.sh = 1; this.sea.userData.water = true; this.sea.frustumCulled = false;
			this.group.add( this.sea );

		}

		this.sea.position.set( Math.round( x / 50 ) * 50, SEA_LEVEL - 0.14, Math.round( z / 50 ) * 50 );
		if ( this.env && this.sea.material.envMap !== this.env ) { this.sea.material.envMap = this.env; this.sea.material.needsUpdate = true; }

		const man = this.world.manifest;
		if ( ! man || ! man.osmChunks ) return;
		const has = this.has || ( this.has = new Set( man.osmChunks.map( c => c[ 0 ] + '_' + c[ 1 ] ) ) );
		if ( ! this.bareAsked ) { this.bareAsked = true; wallBare().then( L => { for ( const k of L ) has.add( k ); } ); } // chunks with walls and no street
		const [ cx, cy ] = this.world.chunkOf( x, z );
		const keep = new Set(), fresh = [];
		const R = this.radius;
		for ( let dy = - R; dy <= R; dy ++ ) for ( let dx = - R; dx <= R; dx ++ ) {

			const key = ( cx + dx ) + '_' + ( cy + dy );
			if ( ! has.has( key ) ) continue;
			keep.add( key );
			if ( ! this.chunks.has( key ) && ! this.asked.has( key ) ) fresh.push( [ dx * dx + dy * dy, key ] );

		}

		// New chunks are started and old ones let go through the world's job queue, nearest first:
		// a whole row of them at a district border is spread over several frames.
		const moved = cx !== this.cx || cy !== this.cy;
		this.keep = keep; this.cx = cx; this.cy = cy;
		if ( moved ) this.propLod();
		fresh.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
		for ( const [ , key ] of fresh ) {

			this.asked.add( key );
			this.world.defer( () => { this.asked.delete( key ); if ( this.keep.has( key ) && ! this.chunks.has( key ) ) this.load( key ); } );

		}

		for ( const [ key, c ] of this.chunks ) if ( ! keep.has( key ) && ! c.leaving ) {

			if ( Math.max( Math.abs( c.kx - cx ), Math.abs( c.ky - cy ) ) <= R + 1 ) continue;
			c.leaving = true;
			this.world.defer( () => {

				c.leaving = false;
				if ( this.chunks.get( key ) === c && Math.max( Math.abs( c.kx - this.cx ), Math.abs( c.ky - this.cy ) ) > this.radius + 1 ) this.unload( key, c );

			} );

		}

	}

	load( key ) {

		const c = { key, alive: true, group: null, props: [], signals: [] };
		const man = this.world.manifest, [ kx, ky ] = key.split( '_' ).map( Number );
		c.kx = kx; c.ky = ky;
		c.e0 = man.gridE + kx * man.chunk; c.n0 = man.gridN + ky * man.chunk;
		this.chunks.set( key, c );
		const tryBuild = () => {

			// terrain under the chunk must be loaded so the streets sit on the ground
			if ( ! c.alive ) return;
			const [ cx, cy ] = key.split( '_' ).map( Number );
			const man = this.world.manifest;
			const e = man.gridE + cx * man.chunk + 125, n = man.gridN + cy * man.chunk + 125;
			// built one chunk per frame (see animate), nearest first: no pile-up of work in a single frame
			this.world.loadTerrain( ...this.world.tileKey( e, n ) ).then( () => { if ( c.alive ) ( this.queue || ( this.queue = [] ) ).push( c ); } );

		};

		this.names.load( c );
		Promise.all( [ chunkJson( 'o', kx, ky ).catch( () => null ), paintFor( c.e0, c.n0 ), parkFor( c.e0, c.n0 ), wallsFor( c.e0, c.n0 ), deckExt(), walkFix() ] ).then( ( [ d, paint, park, wl, dx, wf ] ) => {

			// bridges the map built too short, made as long as the lidar says (scripts/bridges/extend-decks.py): the chunk's
			// changed parts laid over it, when the chunk is the one the patch was made for
			if ( dx && dx.slabs && ! this.extSlabs ) this.extSlabs = dx.slabs;
			const X = dx && dx.chunks && dx.chunks[ key ];
			if ( X && d && d.w ) {

				const p0 = d.w.find( p => p[ 12 ] != null ), K = X.chk || [];
				if ( d.w.length === K[ 0 ] && ( K.length < 2 || ( p0 && p0[ 12 ] === K[ 1 ] && Math.abs( p0[ 7 ][ 0 ] - K[ 2 ] ) < 0.01 && Math.abs( p0[ 7 ][ 1 ] - K[ 3 ] ) < 0.01 ) ) ) {

					for ( const k in X ) if ( k !== 'chk' && k !== 'cx' ) d[ k ] = structuredClone( X[ k ] );
					if ( X.cx ) wl = Object.assign( {}, wl || {}, { cx: X.cx } );

				}

			}

			// pavements on lanes (walkfix): left out where the chunk is the one the list was made for
			const F = wf && wf[ key ];
			if ( F && d && F.chk && F.chk[ 0 ] === ( d.w || [] ).length && F.chk[ 1 ] === ( d.a || [] ).length && F.chk[ 2 ] === ( ( d.sw || {} ).i || [] ).length && F.chk[ 3 ] === ( ( d.swa || {} ).i || [] ).length ) {

				// what is left out is a lane: the drawn ground under it (the class map, from the same land cover) turns asphalt too
				const gone = c.walkGone = [];
				if ( F.a ) { const drop = new Set( F.a ); d.a.forEach( ( p, i ) => { if ( drop.has( i ) ) gone.push( p[ 1 ] ); } ); d.a = d.a.filter( ( _, i ) => ! drop.has( i ) ); }
				for ( const nm of [ 'sw', 'swa' ] ) if ( F[ nm ] && d[ nm ] ) {

					const drop = new Set( F[ nm ] ), I = d[ nm ].i, J = [], V = d[ nm ].v;
					for ( let t = 0; t * 3 < I.length; t ++ ) if ( ! drop.has( t ) ) J.push( I[ 3 * t ], I[ 3 * t + 1 ], I[ 3 * t + 2 ] ); else gone.push( [ V[ 2 * I[ 3 * t ] ], V[ 2 * I[ 3 * t ] + 1 ], V[ 2 * I[ 3 * t + 1 ] ], V[ 2 * I[ 3 * t + 1 ] + 1 ], V[ 2 * I[ 3 * t + 2 ] ], V[ 2 * I[ 3 * t + 2 ] + 1 ] ] );
					d[ nm ] = Object.assign( {}, d[ nm ], { i: J } );

				}

			}

			c.wl = wl;
			if ( ! d ) { if ( ! wl ) return; d = {}; } // a quarry or a cliff far from every street: the chunk holds its walls only

			if ( d && d.r ) d.r = d.r.filter( p => ! REPLACED_WAYS.has( p[ 12 ] ) );
			if ( d && d.w ) {

				const gone = d.w.filter( p => DROP_WAYS.has( p[ 12 ] ) );
				if ( gone.length ) {

					d.w = d.w.filter( p => ! DROP_WAYS.has( p[ 12 ] ) );
					// and the piers under them
					const near = ( x, z ) => gone.some( p => { const f = p[ 7 ]; for ( let k = 0; k < f.length - 2; k += 2 ) { const ax = f[ k ], az = f[ k + 1 ], dx = f[ k + 2 ] - ax, dz = f[ k + 3 ] - az, l = dx * dx + dz * dz || 1, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l ) ); if ( Math.hypot( ax + dx * t - x, az + dz * t - z ) < 8 ) return true; } return false; } );
					if ( d.pr ) { const q = []; for ( let k = 0; k < d.pr.length; k += 7 ) if ( ! near( d.pr[ k ], d.pr[ k + 1 ] ) ) for ( let e = 0; e < 7; e ++ ) q.push( d.pr[ k + e ] ); d.pr = q; }

				}
				// on a port's flat quays a street lies on the quay: heights read off the lidar there (a deck above it) are dropped
				for ( const p of d.w ) if ( FLAT_WAYS.has( p[ 12 ] ) ) p[ 9 ] = 0; else if ( ! p[ 4 ] && p[ 9 ] ) {

					const f = p[ 7 ];
					let n = 0;
					for ( let k = 0; k < f.length; k += 2 ) if ( this.world.harbourFlat( f[ k ], f[ k + 1 ] ) ) n ++;
					if ( n * 2 >= f.length / 2 ) p[ 9 ] = 0;

				}

			}

			// fences in a port are security fences, not garden pickets
			if ( d && d.b ) for ( let k = 0; k < d.b.length; k += 5 ) if ( d.b[ k ] === 9 && this.world.harbourWater( d.b[ k + 1 ], d.b[ k + 2 ] ) !== null ) d.b[ k ] = 32;
			// junction discs and caps of a dropped ramp hang where its top was (a black disc in the sky over the D-terminal yard)
			for ( const K of [ 'j', 'jc' ] ) if ( d && d[ K ] && DROP_PIERS.length ) { const q = [], A = d[ K ]; for ( let k = 0; k < A.length; k += 5 ) if ( ! ( A[ k + 3 ] > 5 && DROP_PIERS.some( f => f( A[ k ], A[ k + 1 ] ) ) ) ) for ( let e = 0; e < 5; e ++ ) q.push( A[ k + e ] ); d[ K ] = q; }
			if ( d && d.jp && DROP_PIERS.length ) d.jp = d.jp.filter( h => ! ( h[ 0 ] > 5 && DROP_PIERS.some( f => f( h[ 1 ], h[ 2 ] ) ) ) );
			if ( d && d.pr && DROP_PIERS.length ) { const q = []; for ( let k = 0; k < d.pr.length; k += 7 ) if ( ! DROP_PIERS.some( f => f( d.pr[ k ], d.pr[ k + 1 ] ) ) ) for ( let e = 0; e < 7; e ++ ) q.push( d.pr[ k + e ] ); d.pr = q; }
			if ( d && d.d && DROP_DECKS.length ) d.d = d.d.filter( p => ! DROP_DECKS.some( f => f( p[ 4 ] ) ) ); // decks built by hand elsewhere (Admirali sild)
			// a footway / cycleway bridge OSM maps beside a road deck is the deck's own footway (drawn on its slab, `walkNear`):
			// as a footbridge of its own it took its heights off the lidar beside the deck (trees, the ground) and waved 8 m up and
			// down along the Pärnu mnt viaduct (Martin, 10 Dec 2026)
			if ( d && d.d ) d.d = d.d.filter( p => { const f = p[ 4 ]; let n = 0, m = 0; for ( let k = 0; k + 2 < f.length; k += 3 ) { m ++; if ( walkNear( f[ k ], f[ k + 1 ], 2.5 ) ) n ++; } return n < m * 0.6; } );
			if ( d && d.pr ) { const q = []; for ( let k = 0; k < d.pr.length; k += 7 ) if ( ! onReplacedRamp( d.pr[ k ], d.pr[ k + 1 ] ) ) for ( let e = 0; e < 7; e ++ ) q.push( d.pr[ k + e ] ); d.pr = q; } // the shopping centres' ramps are built by src/malls.js
			c.data = d; c.paint = paint; c.park = park; tryBuild();
			const useClass = arr => {

				if ( ! c.alive || ! arr ) return;
				this.world.harbourPave( key, arr );
				if ( c.walkGone && c.walkGone.length ) {

					const S = arr.size, f = 250 / S, x0 = c.e0 - ORIGIN_E, z1 = - ( c.n0 - ORIGIN_N );
					for ( const P of c.walkGone ) {

						let a0 = 1e9, a1 = - 1e9, b0 = 1e9, b1 = - 1e9;
						for ( let k = 0; k < P.length; k += 2 ) { a0 = Math.min( a0, P[ k ] ); a1 = Math.max( a1, P[ k ] ); b0 = Math.min( b0, P[ k + 1 ] ); b1 = Math.max( b1, P[ k + 1 ] ); }
						for ( let b = Math.max( 0, Math.floor( ( z1 - b1 ) / f ) ); b <= Math.min( S - 1, Math.ceil( ( z1 - b0 ) / f ) ); b ++ ) for ( let a = Math.max( 0, Math.floor( ( a0 - x0 ) / f ) ); a <= Math.min( S - 1, Math.ceil( ( a1 - x0 ) / f ) ); a ++ ) {

							if ( ! inPoly( P, x0 + ( a + 0.5 ) * f, z1 - ( b + 0.5 ) * f ) ) continue;
							const q = b * S + a; arr[ q ] = 6; arr.rgba[ q * 4 ] = 6; arr.rgba[ q * 4 + 1 ] = 6; arr.rgba[ q * 4 + 2 ] = 255;

						}

					}

				}
				// a big road out of town: ETAK's traffic area beside the lanes is the paved shoulder, drawn as paving (class 7) it read as a
				// footway between the lanes and the rail (robot 4, 12 Dec 2026). Within the way's half width + 4 m it is asphalt (6).
				{

					const S = arr.size, f = 250 / S, x0 = c.e0 - ORIGIN_E, z1 = - ( c.n0 - ORIGIN_N );
					for ( const w of ( d && d.w ) || [] ) {

						if ( w[ 0 ] !== 1 ) continue;
						const F = w[ 7 ], R = w[ 1 ] / 2 + 4;
						for ( let k = 0; k + 3 < F.length; k += 2 ) {

							const ax = F[ k ], az = F[ k + 1 ], bx = F[ k + 2 ], bz = F[ k + 3 ];
							if ( inTown( ( ax + bx ) / 2, ( az + bz ) / 2 ) ) continue;
							const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
							const a0 = Math.max( 0, Math.floor( ( Math.min( ax, bx ) - R - x0 ) / f ) ), a1 = Math.min( S - 1, Math.ceil( ( Math.max( ax, bx ) + R - x0 ) / f ) );
							const b0 = Math.max( 0, Math.floor( ( z1 - Math.max( az, bz ) - R ) / f ) ), b1 = Math.min( S - 1, Math.ceil( ( z1 - Math.min( az, bz ) + R ) / f ) );
							for ( let b = b0; b <= b1; b ++ ) for ( let a = a0; a <= a1; a ++ ) {

								const q = b * S + a;
								if ( arr[ q ] !== 7 ) continue;
								const x = x0 + ( a + 0.5 ) * f, z = z1 - ( b + 0.5 ) * f, t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ) : 0;
								if ( Math.hypot( x - ax - dx * t, z - az - dz * t ) >= R ) continue;
								arr[ q ] = 6; arr.rgba[ q * 4 ] = 6; if ( arr.rgba[ q * 4 + 1 ] === 7 ) arr.rgba[ q * 4 + 1 ] = 6;

							}

						}

					}

				}
				if ( this.world.patchClass ) this.world.patchClass( key, arr, c.e0, c.n0 ); // places that draw their ground as another class (the Harku quarry's gravel, src/stuntpark.js)
				const tex = new THREE.DataTexture( arr.rgba, arr.size, arr.size, THREE.RGBAFormat );
				tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
				c.gcTex = tex; c.gcls = arr;
				if ( c.wallMat ) { c.wallMat.userData.cls.value = tex; c.wallMat.userData.cres.value = arr.size; }
				this.world.setGroundClass( key, { tex, arr, size: arr.size } );

			};
			if ( d.gc ) decodeClass( d.gc ).then( useClass );
			else if ( this.world.wantsClass && this.world.wantsClass( c.e0, c.n0 ) ) {

				// a chunk the map gave no class map (all lawn) where a place draws its own: start from lawn everywhere
				const S = 250, arr = new Uint8Array( S * S ); arr.size = S; arr.rgba = new Uint8Array( S * S * 4 );
				for ( let k = 0; k < S * S; k ++ ) arr.rgba[ k * 4 + 2 ] = 255;
				useClass( arr );

			}

		} ).catch( () => {} );
		return c;

	}

	// A chunk is built in slices (a generator): each yield hands the frame back, so a new chunk never stalls the drive.
	build( c, d ) { for ( const _ of this.buildSteps( c, d ) ) { /* all at once */ } }

	*buildSteps( c, d ) {

		// inside the long loops the builder hands the frame back when the frame's share of time (animate: deadline) is used up
		let sliceT = 0;
		const tick = () => performance.now() > this.deadline;

		const W = this.world, key = c.key;
		const PT = c.paint || null; // paint traced from the orthophoto (src/paint.js): replaces the computed lane lines, zebras, stop lines and arrows
		const g = new THREE.Group();
		const B = {
			asphalt: new Builder( W, 4 ), parking: new Builder( W, 4 ), walk: new Builder( W, 4 ), paving: new Builder( W, 2.4 ), cobble: new Builder( W, 2 ),
			gravel: new Builder( W, 3 ), sand: new Builder( W, 3.4 ), turf: new Builder( W, 3 ), kerb: Object.assign( new Builder( W, 1 ), { alongUV: true } ), mark: new Builder( W, 1 ), iron: new Builder( W, 1 ),
			rail: new Builder( W, 1 ), sleeper: new Builder( W, 1 ), tunnel: new Builder( W, 3 ), rwall: new Builder( W, 3 ), wear: new Builder( W, 2 ), pae: new Builder( W, 8 ), verge: new Builder( W, 4 ),
		};
		// junction lookup (this chunk); markings and kerbs stop short of junctions
		const J = d.j || [], JS = 5;
		const nearJ = ( x, z, pad ) => {

			for ( let k = 0; k < J.length; k += JS ) {

				const dx = J[ k ] - x, dz = J[ k + 1 ] - z, r = J[ k + 2 ] + pad;
				if ( dx * dx + dz * dz < r * r ) return true;

			}

			return false;

		};

		// junction boxes (map 2026-12-03 on): where the carriageways of a junction's arms overlap. Lane lines, edge lines and
		// kerbs stop at the box, tested where the line itself lies (not on the centre line); a road that runs straight
		// through a T or Y keeps its lane lines. [ axes, ( yaw, way id, way id )..., x, z, ... ]
		const JB = ( d.jb || [] ).map( b => {

			const na = b[ 0 ], flat = b.slice( 1 + na * 3 ), ax = [];
			for ( let k = 0; k < na; k ++ ) ax.push( [ b[ 1 + k * 3 ], b[ 2 + k * 3 ], b[ 3 + k * 3 ] ] );
			let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
			for ( let k = 0; k < flat.length; k += 2 ) { x0 = Math.min( x0, flat[ k ] ); x1 = Math.max( x1, flat[ k ] ); z0 = Math.min( z0, flat[ k + 1 ] ); z1 = Math.max( z1, flat[ k + 1 ] ); }
			return { ax: ax.map( ( [ y, a, c ] ) => [ Math.sin( y ), Math.cos( y ), a, c ] ), flat, x0, z0, x1, z1 };

		} );
		const inBox = ( x, z, pad, ux = 0, uz = 0, through = - 2 ) => {

			for ( const b of JB ) {

				if ( x < b.x0 - pad || x > b.x1 + pad || z < b.z0 - pad || z > b.z1 + pad ) continue;
				const F = b.flat;
				let ins = false, near = false;
				for ( let a = 0, q = F.length - 2; a < F.length; q = a, a += 2 ) {

					if ( ( F[ a + 1 ] > z ) !== ( F[ q + 1 ] > z ) && x < ( F[ q ] - F[ a ] ) * ( z - F[ a + 1 ] ) / ( F[ q + 1 ] - F[ a + 1 ] ) + F[ a ] ) ins = ! ins;
					if ( pad && ! near ) {

						const dx = F[ q ] - F[ a ], dz = F[ q + 1 ] - F[ a + 1 ], l2 = dx * dx + dz * dz || 1, t = Math.max( 0, Math.min( 1, ( ( x - F[ a ] ) * dx + ( z - F[ a + 1 ] ) * dz ) / l2 ) );
						near = ( F[ a ] + dx * t - x ) ** 2 + ( F[ a + 1 ] + dz * t - z ) ** 2 < pad * pad;

					}

				}

				if ( ! ins && ! near ) continue;
				// through: the id of the way the line belongs to; it runs on if that way is one of the box's single axis
				const A = b.ax[ 0 ];
				if ( through > - 2 && b.ax.length === 1 && ( A[ 2 ] === through || A[ 3 ] === through ) && Math.abs( ux * A[ 0 ] + uz * A[ 1 ] ) > 0.9 ) continue;
				return true;

			}

			return false;

		};
		const boxed = JB.length > 0;
		// Paint is not drawn where another car road's carriageway covers the line and that road comes first: a bigger
		// road over a smaller one, the wider of two of the same kind, and of two alike lying on top of each other the one
		// listed first. OSM ways that lie on one carriageway (after the base map moved them) used to paint two sets of
		// lanes over each other (Peterburi tee: eight rows of dashes on six lanes). Ways carry their id (piece index 12,
		// ghosts in gi); maps without it skip this.
		const OV = new Map(), OVC = 16;
		const ovAdd = ( ax, az, bx, bz, hw, kind, id, n = 1 ) => {

			const dx = bx - ax, dz = bz - az, L = Math.hypot( dx, dz );
			if ( L < 0.05 ) return;
			const seg = [ ax, az, dx / L, dz / L, L, hw, kind, id, n ];
			for ( let i = Math.floor( ( Math.min( ax, bx ) - hw ) / OVC ); i <= Math.floor( ( Math.max( ax, bx ) + hw ) / OVC ); i ++ ) for ( let j = Math.floor( ( Math.min( az, bz ) - hw ) / OVC ); j <= Math.floor( ( Math.max( az, bz ) + hw ) / OVC ); j ++ ) {

				const k = i * 100003 + j; let c = OV.get( k ); if ( ! c ) OV.set( k, c = [] ); c.push( seg );

			}

		};
		for ( const w of d.w || [] ) {

			if ( w[ 12 ] === undefined || w[ 0 ] > 3 || w[ 4 ] || w[ 10 ] ) continue;
			const f = w[ 7 ], wAt = widthFn( w );
			let s = w[ 11 ] ? w[ 11 ][ 1 ] : 0;
			for ( let k = 0; k + 3 < f.length; k += 2 ) {

				const L = Math.hypot( f[ k + 2 ] - f[ k ], f[ k + 3 ] - f[ k + 1 ] );
				ovAdd( f[ k ], f[ k + 1 ], f[ k + 2 ], f[ k + 3 ], ( wAt ? Math.min( wAt( s ), wAt( s + L ) ) : w[ 1 ] ) / 2, w[ 0 ], w[ 12 ], w[ 2 ] );
				s += L;

			}

		}

		if ( d.gi ) for ( let k = 0, q = 0; k < ( d.g || [] ).length; k += 10, q ++ ) { const G = d.g; if ( ! G[ k + 7 ] && G[ k + 8 ] <= 3 ) ovAdd( G[ k ], G[ k + 1 ], G[ k + 3 ], G[ k + 4 ], G[ k + 6 ], G[ k + 8 ], d.gi[ q ], d.gn ? d.gn[ q ] : 1 ); }
		// of two parallel ways of one kind the one with more lanes comes first (a slip road measured on the base map takes in the
		// main carriageway beside it and comes out wider than it is), then the wider, then the lower id; across, the wider
		const covered = ( x, z, ux, uz, kind, hw, id, n = 1 ) => {

			if ( id === undefined ) return false;
			for ( const S of OV.get( Math.floor( x / OVC ) * 100003 + Math.floor( z / OVC ) ) || [] ) {

				if ( S[ 7 ] === id ) continue;
				const t = ( x - S[ 0 ] ) * S[ 2 ] + ( z - S[ 1 ] ) * S[ 3 ];
				if ( t < 0 || t > S[ 4 ] ) continue; // flat ends: a road that only touches at its end does not count
				const e = Math.abs( ( x - S[ 0 ] ) * S[ 3 ] - ( z - S[ 1 ] ) * S[ 2 ] );
				if ( e > S[ 5 ] - 0.3 ) continue;
				const par = Math.abs( ux * S[ 2 ] + uz * S[ 3 ] ) > 0.94;
				if ( S[ 6 ] < kind ) return true;
				if ( S[ 6 ] > kind ) continue;
				if ( par ? S[ 8 ] > n || S[ 8 ] === n && ( S[ 5 ] > hw + 0.2 || S[ 5 ] >= hw - 0.2 && S[ 7 ] < id ) : S[ 5 ] > hw + 0.2 ) return true;

			}

			return false;

		};

		// The slab width read off the lidar (w[13]) runs into whatever stands beside a bridge: the twin bridge, trees, a ramp.
		// 9 m of "footway" on the Haabersti viaduct came from that. Beyond 4 m on a side (no footway on a Tallinn road bridge
		// is wider) it is a misreading: a 0.9 m concrete edge to the parapet instead (7 Dec 2026).
		const deckX = w => {

			const X = w[ 13 ];
			if ( ! X ) return X;
			const hw = w[ 1 ] / 2, Y = X.slice();
			for ( const s of [ 0, 1 ] ) if ( ! Y[ 2 + s ] && Y[ s ] - hw > 4.0 ) Y[ s ] = hw + 0.9;
			return Y;

		};
		// 1 m rasters of this chunk: surface type (grip), and the height of the driving surface on three levels:
		// streets on the ground, bridge decks, tunnels. Where roads overlap, the one whose centre line is nearest wins.
		const N = 250, ras = new Uint8Array( N * N ), ox = c.e0 - ORIGIN_E, oz = - ( c.n0 - ORIGIN_N );
		const raisedMask = d.sw || d.swa ? new Uint8Array( N * N ) : null; // cells of raised pavement (filled further down, with the drawing)
		const cell = ( x, z ) => [ x - ox, oz - z ]; // metres east / north inside the chunk
		// Vertical walls (src/walls.js): TC is how far the smoothed terrain is off beside them, cell by cell. Everything below
		// that asks for the terrain under the chunk gets terrain + TC, and the streets' own heights move with it first.
		const TW = c.wl && ( ( c.wl.s && c.wl.s.length ) || ( c.wl.c && c.wl.c.length ) || ( c.wl.m && c.wl.m.length ) || ( c.wl.cx && c.wl.cx.length ) ) ? prepWalls( c, c.wl, ox, oz ) : null, TC = TW ? TW.C : null;
		if ( TW ) liftData( d, TW, ( x, z ) => W.smoothAt( x, z ) );
		const wallCut = TW && TW.n ? ( ax, az, bx, bz ) => crossW( TW, ax, az, bx, bz ) : null;
		const LV = [ null, null, null ], LD = [ null, null, null ], LA = [ null, null, null ];
		// cells of a raised level laid by the round end of a deck or a raised junction disc (bit 1 deck, 2 tunnel)
		const CAP = new Uint8Array( N * N );
		const level = t => LV[ t ] || ( LD[ t ] = new Float32Array( N * N ).fill( 1e9 ), LA[ t ] = new Float32Array( N * N ).fill( NaN ), LV[ t ] = new Float32Array( N * N ).fill( NaN ) );
		const fillSeg = ( ax, az, bx, bz, hw, code, lv, ya, yb ) => {

			const [ ai, aj ] = cell( ax, az ), [ bi, bj ] = cell( bx, bz );
			const i0 = Math.max( 0, Math.floor( Math.min( ai, bi ) - hw ) ), i1 = Math.min( N - 1, Math.ceil( Math.max( ai, bi ) + hw ) );
			const j0 = Math.max( 0, Math.floor( Math.min( aj, bj ) - hw ) ), j1 = Math.min( N - 1, Math.ceil( Math.max( aj, bj ) + hw ) );
			if ( i0 > i1 || j0 > j1 ) return;
			const dx = bi - ai, dy = bj - aj, l2 = dx * dx + dy * dy || 1;
			const V = lv === undefined ? null : level( lv ), D = V && LD[ lv ], A = V && LA[ lv ];
			// the direction of the segment (mod 180 deg; NaN for a junction disc): two ground streets that cross at heights more than
			// 2 m apart are not a junction but an underpass the map left on the ground (OSM's short tunnels under Tallinna ringtee at
			// Kanama, Lagedi tee, Peterburi tee at Loo): the upper street keeps its cells, or a trench is cut across it (map sweep, 9 Dec 2026)
			const dir = l2 > 0.01 && ( dx || dy ) ? Math.atan2( dy, dx ) : NaN;
			for ( let j = j0; j <= j1; j ++ ) for ( let i = i0; i <= i1; i ++ ) {

				const px = i + 0.5, py = j + 0.5;
				const t0 = ( ( px - ai ) * dx + ( py - aj ) * dy ) / l2, t = Math.max( 0, Math.min( 1, t0 ) );
				const ex = ai + dx * t - px, ey = aj + dy * t - py, e2 = ex * ex + ey * ey;
				if ( e2 > hw * hw ) continue;
				// (a street running along the foot of a wall is drawn a little wider than it is: its cells beyond the wall are not street)
				if ( wallCut && e2 > 0.2 && wallCut( ox + px, oz - py, ox + px + ex, oz - py - ey ) ) continue;
				const k = j * N + i;
				if ( V ) {

					const y = ya + ( yb - ya ) * t, o = V[ k ];
					let cross = false;
					if ( lv === 0 && o === o && Math.abs( y - o ) > 2 && dir === dir && A[ k ] === A[ k ] ) {

						let da = Math.abs( dir - A[ k ] ) % Math.PI; if ( da > Math.PI / 2 ) da = Math.PI - da;
						cross = da > 0.5;

					}

					if ( cross ? y > o : e2 < D[ k ] ) { D[ k ] = e2; V[ k ] = y; A[ k ] = dir; if ( lv ) CAP[ k ] = ( dir !== dir || t0 < 0 || t0 > 1 ) ? CAP[ k ] | lv : CAP[ k ] & ~ lv; }

				}
				if ( code && ( ras[ k ] === 0 || code === 1 ) ) ras[ k ] = code;

			}

		};

		const fillPoly = ( flat, code, mark = null ) => {

			let i0 = N, i1 = 0, j0 = N, j1 = 0;
			const P = [];
			for ( let k = 0; k < flat.length; k += 2 ) { const q = cell( flat[ k ], flat[ k + 1 ] ); P.push( q ); i0 = Math.min( i0, q[ 0 ] ); i1 = Math.max( i1, q[ 0 ] ); j0 = Math.min( j0, q[ 1 ] ); j1 = Math.max( j1, q[ 1 ] ); }
			// scanline fill: the edges that cross a row are found once per row, not once per cell
			const ia = Math.max( 0, Math.floor( i0 ) ), ib = Math.min( N - 1, Math.ceil( i1 ) ), xs = [];
			for ( let j = Math.max( 0, Math.floor( j0 ) ); j <= Math.min( N - 1, Math.ceil( j1 ) ); j ++ ) {

				const py = j + 0.5;
				xs.length = 0;
				for ( let a = 0, b = P.length - 1; a < P.length; b = a ++ ) {

					if ( ( P[ a ][ 1 ] > py ) !== ( P[ b ][ 1 ] > py ) ) xs.push( ( P[ b ][ 0 ] - P[ a ][ 0 ] ) * ( py - P[ a ][ 1 ] ) / ( P[ b ][ 1 ] - P[ a ][ 1 ] ) + P[ a ][ 0 ] );

				}

				xs.sort( ( p, q ) => p - q );
				for ( let m = 0; m + 1 < xs.length; m += 2 ) {

					// a cell is inside when its centre lies in [ xs[m], xs[m+1] )
					const e = Math.min( ib, Math.ceil( xs[ m + 1 ] - 0.5 ) - 1 );
					for ( let i = Math.max( ia, Math.ceil( xs[ m ] - 0.5 ) ); i <= e; i ++ ) {

						const q = j * N + i;
						if ( mark ) { if ( ras[ q ] === 0 || ras[ q ] === code ) { ras[ q ] = code; mark[ q ] = 1; } continue; }
						if ( ras[ q ] === 0 || code === 1 ) ras[ q ] = code;

					}

				}

			}

		};

		// what the tyres stand on: 1 asphalt, 2 paving, 3 gravel, 4 setts, 5 sand and bare earth, 6 a grass track (0 is off the roads)
		const codeOf = ( kind, surf ) => surf === 4 ? 6 : surf === 3 ? 5 : surf === 2 ? 3 : surf === 1 ? 4 : kind === 5 ? 3 : kind === 4 ? 2 : 1;
		const LEVEL = [ 0, 1, 2 ]; // road type -> level: ground, deck, tunnel
		const walls = []; // bridge and tunnel edges the car cannot cross: ax, az, ay, bx, bz, by, half width, type

		// ---- pass 1: heights and surface types (own roads, and the neighbours' roads that reach into this chunk) ----
		for ( const w of d.w || [] ) {

			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const [ kind, width, , , type, , surf, flat ] = w, ys = w[ 9 ], wAt = widthFn( w );
			const code = codeOf( kind, surf );
			let sAt = w[ 11 ] ? w[ 11 ][ 1 ] : 0;
			for ( let k = 0, q = 0; k + 3 < flat.length; k += 2, q ++ ) {

				// the way is as wide here as it is drawn (it may be narrowing to the next way)
				const sB = sAt + Math.hypot( flat[ k + 2 ] - flat[ k ], flat[ k + 3 ] - flat[ k + 1 ] );
				const half = ( wAt ? Math.max( wAt( sAt ), wAt( sB ) ) : width ) / 2, hw = half + ( kind >= 4 ? 0 : 0.25 );
				sAt = sB;
				if ( ys && type === 1 && w[ 13 ] ) {

					// a deck is driveable from parapet to parapet: its slab reaches w[13] = [ left, right ] of the centre line
					// (the footways beside the carriageway, the shared middle of a viaduct mapped as two ways)
					const X = deckX( w ), l = Math.hypot( flat[ k + 2 ] - flat[ k ], flat[ k + 3 ] - flat[ k + 1 ] ) || 1, o = ( X[ 0 ] - X[ 1 ] ) / 2;
					const sx = ( flat[ k + 3 ] - flat[ k + 1 ] ) / l * o, sz = - ( flat[ k + 2 ] - flat[ k ] ) / l * o, hs = ( X[ 0 ] + X[ 1 ] ) / 2 - ( X[ 2 ] && X[ 3 ] ? 0 : 0.3 );
					fillSeg( flat[ k ] + sx, flat[ k + 1 ] + sz, flat[ k + 2 ] + sx, flat[ k + 3 ] + sz, hs + 0.05, code, 1, ys[ q ], ys[ q + 1 ] );
					walls.push( flat[ k ] + sx, flat[ k + 1 ] + sz, ys[ q ], flat[ k + 2 ] + sx, flat[ k + 3 ] + sz, ys[ q + 1 ], hs, 1 );

				} else if ( ys ) {

					fillSeg( flat[ k ], flat[ k + 1 ], flat[ k + 2 ], flat[ k + 3 ], hw + ( type ? 0.05 : 0 ), code, LEVEL[ type ], ys[ q ], ys[ q + 1 ] );
					if ( type ) walls.push( flat[ k ], flat[ k + 1 ], ys[ q ], flat[ k + 2 ], flat[ k + 3 ], ys[ q + 1 ], half, type );

				} else fillSeg( flat[ k ], flat[ k + 1 ], flat[ k + 2 ], flat[ k + 3 ], hw, code );

			}

		}

		const G = d.g || [];
		for ( let k = 0; k < G.length; k += 10 ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const type = G[ k + 7 ], hw = G[ k + 6 ];
			fillSeg( G[ k ], G[ k + 1 ], G[ k + 3 ], G[ k + 4 ], hw + 0.25 + ( type ? 0.05 : 0 ), codeOf( G[ k + 8 ], G[ k + 9 ] ), LEVEL[ type ], G[ k + 2 ], G[ k + 5 ] );
			if ( type ) walls.push( G[ k ], G[ k + 1 ], G[ k + 2 ], G[ k + 3 ], G[ k + 4 ], G[ k + 5 ], hw, type );

		}

		for ( let k = 0; k < J.length; k += JS ) fillSeg( J[ k ], J[ k + 1 ], J[ k ], J[ k + 1 ], J[ k + 2 ] + 0.4, 1, LEVEL[ J[ k + 4 ] ], J[ k + 3 ], J[ k + 3 ] );
		// footbridges
		for ( const [ , width, , , flat ] of d.d || [] ) for ( let k = 0; k + 5 < flat.length; k += 3 ) fillSeg( flat[ k ], flat[ k + 1 ], flat[ k + 3 ], flat[ k + 4 ], width / 2 + 0.3, 0, 1, flat[ k + 2 ], flat[ k + 5 ] );

		// The round end of a deck (or a raised junction disc) where a ramp on the ground goes on from it: the ground street
		// carries the car there. The flat cap, half the slab wide, lay over the ramp's slope and made a 0.3 m step on it
		// (Pärnu mnt at Tallinn-Väike, map sweep 9 Dec 2026). Done after every way is in: the ways come in no set order.
		if ( LV[ 0 ] ) for ( const lv of [ 1, 2 ] ) if ( LV[ lv ] ) {

			const V = LV[ lv ], G0 = LV[ 0 ];
			for ( let k = 0; k < V.length; k ++ ) if ( CAP[ k ] & lv && G0[ k ] === G0[ k ] && Math.abs( G0[ k ] - V[ k ] ) < 0.6 ) V[ k ] = NaN;

		}

		yield; if ( ! c.alive ) return;
		const fillers = [];
		if ( LV[ 1 ] ) {

			// one viaduct is often mapped as several parallel ways: close the gaps of up to 6 m between their decks
			const V = LV[ 1 ], GAP = [ 1, N, N + 1, 1 - N ]; // the four directions as cell offsets
			for ( let pass = 0; pass < 2; pass ++ ) {

				const add = [];
				for ( let j = 3; j < N - 3; j ++ ) for ( let i = 3; i < N - 3; i ++ ) {

					if ( i === 3 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return; }
					const k = j * N + i;
					if ( V[ k ] === V[ k ] ) continue;
					let best = NaN;
					for ( const o of GAP ) {

						let a = NaN, b = NaN;
						for ( let s = 1; s <= 3 && a !== a; s ++ ) a = V[ k + o * s ];
						for ( let s = 1; s <= 3 && b !== b; s ++ ) b = V[ k - o * s ];
						if ( a === a && b === b && Math.abs( a - b ) < 1.2 ) { best = ( a + b ) / 2; break; }

					}

					// (not over a ground street at about that height: a ramp going on from the decks' ends)
					if ( best === best && ! ( LV[ 0 ] && Math.abs( LV[ 0 ][ k ] - best ) < 0.6 ) ) add.push( k, best );

				}

				for ( let q = 0; q < add.length; q += 2 ) { V[ add[ q ] ] = add[ q + 1 ]; fillers.push( add[ q ] ); if ( ! ras[ add[ q ] ] ) ras[ add[ q ] ] = 1; }

			}

		}

		// a port's flat quays: every street there lies on the (flattened) quay, whatever height its junctions or the lidar gave it
		if ( LV[ 0 ] && W.harbourBits( key ) ) {

			const V = LV[ 0 ];
			for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

				const k = j * N + i;
				if ( V[ k ] !== V[ k ] ) continue;
				const x = ox + i + 0.5, z = oz - j - 0.5;
				if ( W.harbourFlat( x, z ) ) V[ k ] = W.smoothAt( x, z );

			}

		}

		c.surf = ras; c.up = raisedMask; c.roadY = LV[ 0 ]; c.deck = LV[ 1 ]; c.tun = LV[ 2 ]; c.walls = walls.length ? walls : null;
		yield; if ( ! c.alive ) return;
		// ---- the ground takes the shape of the streets: raised or cut to the road, blending out over 12 m ----
		// Retaining walls (d.rw, prepare-extra): a street on an embankment or in a cutting with no room for a bank. Outside a
		// wall the ground stays the terrain (a strip of cells seeded with no offset), so the bank does not spread onto the street
		// beside it. The ground mesh (5 m) cannot show a wall, so for the picture the walled street's own cells do not shape the
		// ground at all (c.vadj): it lies flat at the foot of the wall, and in a cutting it is cut away (mask) to show the floor.
		// Rock cuttings (CUT, per chunk: 12 numbers a segment, the map's 8 + the shoulder's width and the rock's top at both ends) are laid after
		// the map's own walls: rw from index CUT0 on are those; SH holds their shoulders.
		let RW = d.rw && d.rw.length ? d.rw : null, CUT0 = RW ? RW.length : 0, SH = null;
		{

			const X = CUT[ key ];
			if ( X && X.length ) {

				RW = RW ? RW.slice() : []; SH = [];
				for ( let k = 0; k < X.length; k += 12 ) { for ( let q = 0; q < 8; q ++ ) RW.push( X[ k + q ] ); SH.push( X[ k + 8 ], X[ k + 9 ], X[ k + 10 ], X[ k + 11 ] ); }

			}

		}

		// how many cutting segments meet at each end point (1: the rock ends there)
		const cutEnds = new Map();
		for ( let k = CUT0; RW && k < RW.length; k += 8 ) for ( const q of [ 0, 3 ] ) { const e = Math.round( RW[ k + q ] * 10 ) + ',' + Math.round( RW[ k + q + 1 ] * 10 ); cutEnds.set( e, ( cutEnds.get( e ) || 0 ) + 1 ); }
		let seedRW = null, seedY = null, corr = null, corrY = null, seedP = null, seedPY = null, seedPO = null;
		if ( RW && LV[ 0 ] ) {

			const V = LV[ 0 ];
			seedRW = new Uint8Array( N * N ); seedY = new Float32Array( N * N ); corr = new Uint8Array( N * N ); corrY = new Float32Array( N * N ).fill( 1e9 ); seedP = new Uint8Array( N * N ); seedPY = new Float32Array( N * N ); seedPO = new Float32Array( N * N ); // corr: 1 walled street, 2 walled street in a cutting
			const band = ( ax, az, bx, bz, o0, o1, fn ) => {

				// cells between lateral offsets o0..o1 (outside positive) of the wall segment a -> b
				const l = Math.hypot( bx - ax, bz - az ) || 1, ux = ( bx - ax ) / l, uz = ( bz - az ) / l, lx = uz, lz = - ux;
				const xs = [ ax + lx * o0, ax + lx * o1, bx + lx * o0, bx + lx * o1 ], zs = [ az + lz * o0, az + lz * o1, bz + lz * o0, bz + lz * o1 ];
				const [ i0, j1 ] = cell( Math.min( ...xs ), Math.min( ...zs ) ), [ i1, j0 ] = cell( Math.max( ...xs ), Math.max( ...zs ) );
				for ( let j = Math.max( 0, Math.floor( j0 ) ); j <= Math.min( N - 1, Math.ceil( j1 ) ); j ++ ) for ( let i = Math.max( 0, Math.floor( i0 ) ); i <= Math.min( N - 1, Math.ceil( i1 ) ); i ++ ) {

					const x = ox + i + 0.5, z = oz - j - 0.5, t = ( x - ax ) * ux + ( z - az ) * uz, o = ( x - ax ) * lx + ( z - az ) * lz;
					if ( t < - 0.5 || t > l + 0.5 || o < o0 || o > o1 ) continue;
					fn( j * N + i, x, z, o, t / l );

				}

			};

			// outside first (all walls), then inside, where no wall's outside is
			for ( let pass = 0; pass < 2; pass ++ ) for ( let k = 0; k < RW.length; k += 8 ) {

				const ax = RW[ k ], az = RW[ k + 1 ], ay = RW[ k + 2 ], bx = RW[ k + 3 ], bz = RW[ k + 4 ], by = RW[ k + 5 ], fy = RW[ k + 6 ], room = RW[ k + 7 ];
				// outside: the ground at the level found there (a street beside a ramp, the ground over a cutting), 15 m out at
				// least: the smoothed terrain model spreads a bank about that far
				if ( pass === 0 ) band( ax, az, bx, bz, 0.3, Math.max( 15, Math.abs( room ) + 6 ), ( q, x, z ) => { if ( V[ q ] !== V[ q ] ) { seedRW[ q ] = 1; seedY[ q ] = fy - W.smoothAt( x, z ) - ( TC ? TC[ q ] : 0 ); } } );
				// inside: the walled street. Between its kerb and the wall (and between two carriageways in one cutting or on one
				// bank) the ground is at the street's own level, for driving and for what lies on the ground
				else band( ax, az, bx, bz, k >= CUT0 ? - 40 : - 22, 0.3, ( q, x, z, o, t ) => {

					// (a street up beside the cutting may have a map wall of its own, whose outside reaches down here: the cutting's floor wins)
					if ( seedRW[ q ] ) { if ( k < CUT0 ) return; seedRW[ q ] = 0; }
					// (a rock cutting: its shoulder and the edge of the lanes are floor; the median beyond the carriageway stays ground)
					// A footpath or stairs coming down the rock to the shoulder (a bus stop) is in the street raster at its own
					// height, half way up: within the shoulder it counts as floor too, or the ground stood there as a heap.
					const sh = k >= CUT0 ? SH[ ( k - CUT0 ) / 2 ] + ( SH[ ( k - CUT0 ) / 2 + 1 ] - SH[ ( k - CUT0 ) / 2 ] ) * t : 0, yw = ay + ( by - ay ) * t;
					const own = V[ q ] !== V[ q ] || ( k >= CUT0 && o > - ( sh + 0.8 ) && V[ q ] > yw + 0.6 ), y = own ? ( o > ( k >= CUT0 ? - ( sh + 6 ) : - 16 ) ? yw : NaN ) : V[ q ]; // 6 m on under the lanes: where the street is drawn narrower than mapped, no ground may show
					if ( y !== y ) {

						// The median between two carriageways in one cutting is level with them (Laagna tee: a flat strip of grass at
						// road level). Left to the terrain, the smoothed rock tops on both sides heaped it 1..2.5 m up and the lanes'
						// edges climbed it as grey shards (clash robot, 10 Dec 2026). A median cell is one with the other carriageway
						// beyond it within 25 m, at the floor's level; it seeds the picture's ground too (seedP 2), not only the physics.
						if ( k < CUT0 || V[ q ] === V[ q ] || ( seedP[ q ] && o <= seedPO[ q ] ) ) return;
						let other = false;
						const L = Math.hypot( bx - ax, bz - az ) || 1, lx = ( bz - az ) / L, lz = - ( bx - ax ) / L;
						for ( let e = 1; e <= 25 && ! other; e ++ ) {

							const i = Math.floor( x - lx * e - ox ), j = Math.floor( oz - ( z - lz * e ) );
							if ( i < 0 || j < 0 || i >= N || j >= N ) break;
							const v = V[ j * N + i ];
							if ( v === v ) { if ( Math.abs( v - yw ) < 1.5 ) other = true; else break; }

						}
						if ( ! other ) return;
						seedP[ q ] = 2; seedPO[ q ] = o; seedPY[ q ] = yw - 0.05 - W.smoothAt( x, z ) - ( TC ? TC[ q ] : 0 );
						return;

					}
					// corr: 1 walled street (on a bank or beside a lower one), 2 in a cutting
					if ( o > - 1.2 || Math.abs( y - fy ) > 0.8 ) { corr[ q ] = Math.max( corr[ q ], y < fy - 0.5 ? 2 : 1 ); corrY[ q ] = Math.min( corrY[ q ], fy ); }
					if ( own && Math.abs( yw - fy ) > 0.8 && ( ! seedP[ q ] || o > seedPO[ q ] ) ) { seedP[ q ] = 1; seedPO[ q ] = o; seedPY[ q ] = yw - W.smoothAt( x, z ) - ( TC ? TC[ q ] : 0 ); }

				} );
				if ( ( k / 8 & 3 ) === 3 && tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			}

		}

		// The base map's carriageways, medians and islands (and its footways close to a car road) are wider than the street
		// raster: past the raster the ground rose with its 12 m blend, so on a street in a cutting or under a viaduct the
		// abutments' banks came out over the drawn lanes as grey heaps, and the asphalt drawn on them climbed with them
		// (Pärnu mnt over Järvevana tee, 7 Dec 2026). Those polygons count as street for the ground: flat at the nearest
		// street's level, and the blend starts 1.2 m beyond their edge.
		let AM = null;
		if ( d.a && d.a.length && LV[ 0 ] ) {

			AM = new Uint8Array( N * N );
			for ( const [ type, flat ] of d.a ) {

				if ( type !== 4 && type !== 2 && type !== 5 && type !== 6 ) continue;
				const P = [];
				let j0 = N, j1 = 0;
				for ( let k = 0; k < flat.length; k += 2 ) { const q = cell( flat[ k ], flat[ k + 1 ] ); P.push( q ); j0 = Math.min( j0, q[ 1 ] ); j1 = Math.max( j1, q[ 1 ] ); }
				const xs = [];
				for ( let j = Math.max( 0, Math.floor( j0 ) ); j <= Math.min( N - 1, Math.ceil( j1 ) ); j ++ ) {

					const py = j + 0.5;
					xs.length = 0;
					for ( let a = 0, b = P.length - 1; a < P.length; b = a ++ ) if ( ( P[ a ][ 1 ] > py ) !== ( P[ b ][ 1 ] > py ) ) xs.push( ( P[ b ][ 0 ] - P[ a ][ 0 ] ) * ( py - P[ a ][ 1 ] ) / ( P[ b ][ 1 ] - P[ a ][ 1 ] ) + P[ a ][ 0 ] );
					xs.sort( ( p, q ) => p - q );
					for ( let m = 0; m + 1 < xs.length; m += 2 ) for ( let i = Math.max( 0, Math.ceil( xs[ m ] - 0.5 ) ); i <= Math.min( N - 1, Math.ceil( xs[ m + 1 ] - 0.5 ) - 1 ); i ++ ) AM[ j * N + i ] = type === 5 || type === 6 ? 2 : 1;

				}

				if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			}

		}

		// two-pass chamfer distance transform that carries the height offset of the nearest source cell; returns the
		// offset blended out over 12 m (null when nothing moves)
		const spread = function* ( use, phys = false ) {

			const V = LV[ 0 ], dist = new Float32Array( N * N ).fill( 1e9 ), del = new Float32Array( N * N );
			let any = false;
			for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

				if ( i === 0 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return null; sliceT = performance.now(); }
				const k = j * N + i, v = V[ k ];
				if ( seedP && seedP[ k ] && ( phys || seedP[ k ] === 2 ) ) { dist[ k ] = 0; del[ k ] = seedPY[ k ]; any = true; continue; }
				if ( seedRW && seedRW[ k ] ) { dist[ k ] = 0; del[ k ] = seedY[ k ]; if ( Math.abs( seedY[ k ] ) > 0.03 ) any = true; continue; }
				if ( v !== v || ! use( k ) ) continue;
				const dl = v - W.smoothAt( ox + i + 0.5, oz - j - 0.5 ) - ( TC ? TC[ k ] : 0 );
				dist[ k ] = 0; del[ k ] = dl;
				if ( Math.abs( dl ) > 0.03 ) any = true;

			}

			if ( ! any ) return TC ? TC.slice() : null;
			yield; if ( ! c.alive ) return null;
			const relax = ( k, k2, w ) => { const dd = dist[ k2 ] + w; if ( dd < dist[ k ] ) { dist[ k ] = dd; del[ k ] = del[ k2 ]; } };
			for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

				if ( i === 0 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return null; }
				const k = j * N + i;
				if ( i > 0 ) relax( k, k - 1, 1 );
				if ( j > 0 ) { relax( k, k - N, 1 ); if ( i > 0 ) relax( k, k - N - 1, 1.414 ); if ( i < N - 1 ) relax( k, k - N + 1, 1.414 ); }

			}

			yield; if ( ! c.alive ) return null;
			for ( let j = N - 1; j >= 0; j -- ) for ( let i = N - 1; i >= 0; i -- ) {

				if ( i === 0 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return null; }
				const k = j * N + i;
				if ( i < N - 1 ) relax( k, k + 1, 1 );
				if ( j < N - 1 ) { relax( k, k + N, 1 ); if ( i < N - 1 ) relax( k, k + N + 1, 1.414 ); if ( i > 0 ) relax( k, k + N - 1, 1.414 ); }

			}

			yield; if ( ! c.alive ) return null;
			let pad = 0;
			if ( AM ) {

				// the base map's street polygons take the nearest street's offset and become sources themselves (footways only
				// within 6 m of a street), then the distances are measured again from their edges
				pad = 1.2;
				for ( let k = 0; k < N * N; k ++ ) {

					if ( dist[ k ] === 0 ) continue;
					if ( AM[ k ] && dist[ k ] < ( AM[ k ] === 2 ? 6 : 18 ) && ( ! corr || ! corr[ k ] ) ) dist[ k ] = 0; else dist[ k ] = 1e9;

				}

				yield; if ( ! c.alive ) return null;
				for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

					if ( i === 0 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return null; }
					const k = j * N + i;
					if ( i > 0 ) relax( k, k - 1, 1 );
					if ( j > 0 ) { relax( k, k - N, 1 ); if ( i > 0 ) relax( k, k - N - 1, 1.414 ); if ( i < N - 1 ) relax( k, k - N + 1, 1.414 ); }

				}

				yield; if ( ! c.alive ) return null;
				for ( let j = N - 1; j >= 0; j -- ) for ( let i = N - 1; i >= 0; i -- ) {

					if ( i === 0 && ( j & 1 ) === 0 && tick() ) { yield; if ( ! c.alive ) return null; }
					const k = j * N + i;
					if ( i < N - 1 ) relax( k, k + 1, 1 );
					if ( j < N - 1 ) { relax( k, k + N, 1 ); if ( i < N - 1 ) relax( k, k + N + 1, 1.414 ); if ( i > 0 ) relax( k, k + N - 1, 1.414 ); }

				}

				yield; if ( ! c.alive ) return null;

			}

			const adj = new Float32Array( N * N );
			for ( let k = 0; k < N * N; k ++ ) { if ( ( k & 8191 ) === 8191 && tick() ) { yield; if ( ! c.alive ) return null; } const t = Math.min( 1, Math.max( 0, dist[ k ] - pad ) / 12 ); adj[ k ] = del[ k ] * ( 1 - t * t * ( 3 - 2 * t ) ) + ( TC ? TC[ k ] : 0 ); }
			return adj;

		};

		if ( LV[ 0 ] ) {

			c.adj = yield* spread( () => true, true );
			if ( ! c.alive ) return;
			if ( corr ) {

				yield; if ( ! c.alive ) return;
				const A = ( yield* spread( k => ! corr[ k ] ) ) || new Float32Array( N * N );
				if ( ! c.alive ) return;
				// under a walled street the ground lies at the lowest foot of its walls: a mesh vertex in there must not stand
				// higher than the ground outside, or its triangles show past the wall
				for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) { const k = j * N + i; if ( corr[ k ] === 1 && corrY[ k ] < 1e8 ) A[ k ] = corrY[ k ] - W.smoothAt( ox + i + 0.5, oz - j - 0.5 ); }
				c.vadj = A; c.corr = corr;

			}

		} else if ( TC ) c.adj = TC.slice();

		c.tw = TW;
		c.shaped = true;
		yield; if ( ! c.alive ) return;
		// tunnel mouths: where the ground would hang into the tunnel, it is cut away
		if ( LV[ 2 ] || corr ) {

			const V = LV[ 2 ] || new Float32Array( 0 ), data = new Uint8Array( N * N * 4 );
			let any = false;
			if ( corr ) for ( let k = 0; k < N * N; k ++ ) if ( corr[ k ] >= 2 ) { data[ k * 4 ] = 255; any = true; }
			for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

				if ( i === 0 && ( j & 7 ) === 0 && tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }
				const k = j * N + i, v = V[ k ];
				if ( v === undefined || v !== v ) continue;
				// the ground mesh is a 5 m grid: between a point down in the cutting and one up on the surface it slopes through
				// the tunnel box. So the lowest ground within a grid step decides, not the ground right here.
				const gx = ox + i + 0.5, gz = oz - j - 0.5;
				const low = Math.min( W.height( gx, gz ), W.heightSmooth( gx, gz ), W.height( gx - 5, gz ), W.height( gx + 5, gz ), W.height( gx, gz - 5 ), W.height( gx, gz + 5 ),
					W.height( gx - 5, gz - 5 ), W.height( gx + 5, gz - 5 ), W.height( gx - 5, gz + 5 ), W.height( gx + 5, gz + 5 ) );
				if ( low < v + 5.4 ) { data[ k * 4 ] = 255; any = true; }

			}

			if ( any ) { c.mask = new THREE.DataTexture( data, N, N ); c.mask.needsUpdate = true; W.setMask( key, c.mask ); }

		}

		// Vertical walls: the 5 m ground mesh cannot break along a wall, so it is cut away within 7.6 m of one and a fine
		// ground that does is laid there (src/walls.js), with the wall face between the two levels; the faces are solid.
		if ( TW && TW.n ) {

			const data = c.mask ? c.mask.image.data : new Uint8Array( N * N * 4 ), XM = W.ownMask ? W.ownMask( key ) : null;
			c.wallMat = W.groundMat( key, c.gcTex || null );
			const it = buildWalls( TW, { A: c.vadj || c.adj, data, skip: ( k, x, z ) => ( XM && XM[ k ] ) || ( this.own && this.own( x, z ) ) || ( this.bare && this.bare( x, z ) ), smoothAt: ( x, z ) => W.smoothAt( x, z ), pae: B.pae, rwall: B.rwall, mat: c.wallMat, tick } );
			let r = it.next();
			while ( ! r.done ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); r = it.next(); }
			const res = r.value;
			if ( res.any ) { if ( ! c.mask ) c.mask = new THREE.DataTexture( data, N, N ); c.mask.needsUpdate = true; W.setMask( key, c.mask ); }
			if ( res.mesh ) g.add( res.mesh );
			c.wallRwb = res.rwb;

		}

		// harbours: the ground is not drawn over the water (world.js loadHarbour). The ground mesh is a 5 m grid and would slope
		// from the quay down into the water past the quay's edge; src/harbour.js draws the quay's deck and wall instead.
		const hbm = W.harbourBits( key );
		if ( hbm ) {

			const data = c.mask ? c.mask.image.data : new Uint8Array( N * N * 4 ), off = Math.ceil( N * N / 8 );
			let any = false;
			for ( let k = 0; k < N * N; k ++ ) if ( ( hbm[ off + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) && ( hbm[ k >> 3 ] & ( 128 >> ( k & 7 ) ) ) ) { data[ k * 4 ] = 255; any = true; }
			if ( any ) {

				if ( ! c.mask ) c.mask = new THREE.DataTexture( data, N, N );
				c.mask.needsUpdate = true; W.setMask( key, c.mask );

			}

		}

		// retaining walls: concrete from below the foot to a parapet over the street (or a lip over the cutting), solid
		// (c.rwb: ax, az, bx, bz, bottom, top per segment, for barrier()); a segment is drawn in the chunk of its middle
		if ( RW ) {

			const rwb = [], cx0 = ox, cz1 = oz;
			const ends = ( y, g ) => [ Math.min( y, g ) - 5, Math.max( y + 0.95, g + 0.35 ) ]; // the foot goes deep: the ground beside it may dip
			for ( let k = 0; k < RW.length; k += 8 ) {

				const ax = RW[ k ], az = RW[ k + 1 ], ay = RW[ k + 2 ], bx = RW[ k + 3 ], bz = RW[ k + 4 ], by = RW[ k + 5 ], fy = RW[ k + 6 ], abut = RW[ k + 7 ] < 0;
				const l = Math.hypot( bx - ax, bz - az ) || 1, lx = ( bz - az ) / l, lz = - ( bx - ax ) / l;
				let [ a0, a1 ] = ends( ay, fy ), [ b0, b1 ] = ends( by, fy );
				if ( abut ) { a1 = ay - 0.12; b1 = by - 0.12; } // an abutment: up to just under the street that runs on onto the deck
				rwb.push( ax, az, bx, bz, Math.min( a0, b0 ), Math.max( a1, b1 ) );
				const mx = ( ax + bx ) / 2, mz = ( az + bz ) / 2;
				if ( mx < cx0 || mx >= cx0 + 250 || mz > cz1 || mz <= cz1 - 250 ) continue;
				if ( k >= CUT0 ) {

					// rock: the face from under the floor to the turf above, a ragged lip, and the shoulder from the rock to the lanes
					const P = B.pae, dx = ( bx - ax ) / l, dz = ( bz - az ) / l, ua = ax * dx + az * dz, ub = ua + l;
					const s0 = SH[ ( k - CUT0 ) / 2 ], s1 = SH[ ( k - CUT0 ) / 2 + 1 ], ta = Math.max( fy, SH[ ( k - CUT0 ) / 2 + 2 ] ) + 0.4, tb = Math.max( fy, SH[ ( k - CUT0 ) / 2 + 3 ] ) + 0.4; // the top follows the rock; the ground above is level along the segment
					P.quad( P.vu( ax, ay - 0.6, az, ua, ay - 0.6 ), P.vu( bx, by - 0.6, bz, ub, by - 0.6 ), P.vu( bx, tb, bz, ub, tb ), P.vu( ax, ta, az, ua, ta ) );
					P.quad( P.vu( ax, ta, az, ua, ta ), P.vu( bx, tb, bz, ub, tb ), P.vu( bx + lx * 1.3, fy - 0.2, bz + lz * 1.3, ub, tb + 1.3 ), P.vu( ax + lx * 1.3, fy - 0.2, az + lz * 1.3, ua, ta + 1.3 ) );
					// The floor from the rock right across under the lanes to 1.6 m beyond their far edge. The ground is cut away
					// under a carriageway in a cutting, by whole 1 m cells: between the asphalt's edge and the first cell of
					// lawn on the median there was nothing, and from low down one looked through the world there.
					const F = B.verge, far = ( x, z, s ) => {

						let seen = false, miss = 0, edge = s + 5.5;
						for ( let o = s + 0.5; o < 30; o += 0.5 ) {

							const i = Math.floor( x - lx * o - ox ), j = Math.floor( oz - ( z - lz * o ) );
							if ( i < 0 || j < 0 || i >= N || j >= N ) return seen ? edge : s + 16; // off this chunk: its neighbour draws the rest
							if ( LV[ 0 ] && LV[ 0 ][ j * N + i ] === LV[ 0 ][ j * N + i ] ) { seen = true; miss = 0; edge = o + 0.5; } else if ( seen && ++ miss > 3 ) break;

						}

						return edge;

					};

					const e0 = far( ax, az, s0 ) + 0.9, e1 = far( bx, bz, s1 ) + 0.9, A = B.asphalt;
					F.quad( F.v( ax - lx * ( s0 + 0.6 ), az - lz * ( s0 + 0.6 ), 0.005, ay ), F.v( bx - lx * ( s1 + 0.6 ), bz - lz * ( s1 + 0.6 ), 0.005, by ), F.v( bx + lx * 0.05, bz + lz * 0.05, 0.005, by ), F.v( ax + lx * 0.05, az + lz * 0.05, 0.005, ay ) );
					A.quad( A.v( ax - lx * e0, az - lz * e0, 0.004, ay ), A.v( bx - lx * e1, bz - lz * e1, 0.004, by ), A.v( bx - lx * ( s1 + 0.4 ), bz - lz * ( s1 + 0.4 ), 0.004, by ), A.v( ax - lx * ( s0 + 0.4 ), az - lz * ( s0 + 0.4 ), 0.004, ay ) );
					// and its edge on the median turned down into the ground
					A.quad( A.v( ax - lx * e0, az - lz * e0, 0.004, ay ), A.v( bx - lx * e1, bz - lz * e1, 0.004, by ), A.v( bx - lx * ( e1 + 0.3 ), bz - lz * ( e1 + 0.3 ), 0.004, by - 1.2 ), A.v( ax - lx * ( e0 + 0.3 ), az - lz * ( e0 + 0.3 ), 0.004, ay - 1.2 ) );
					// where the rock ends (no segment carries on from this end), a buttress across the shoulder closes it: the
					// face seen end-on, falling from the top at the wall to the floor at the edge of the lanes
					for ( const [ ex, ey, ez, et, es, eu ] of [ [ ax, ay, az, ta, s0, ua ], [ bx, by, bz, tb, s1, ub ] ] ) {

						if ( cutEnds.get( Math.round( ex * 10 ) + ',' + Math.round( ez * 10 ) ) > 1 ) continue;
						P.quad( P.vu( ex + lx * 1.3, ey - 0.6, ez + lz * 1.3, eu + 1.3, ey - 0.6 ), P.vu( ex - lx * ( es + 0.4 ), ey - 0.6, ez - lz * ( es + 0.4 ), eu - es, ey - 0.6 ), P.vu( ex - lx * ( es + 0.4 ), ey + 0.25, ez - lz * ( es + 0.4 ), eu - es, ey + 0.25 ), P.vu( ex + lx * 1.3, et, ez + lz * 1.3, eu + 1.3, et ) );

					}

					// rubble at the foot: a low slanted skirt
					P.quad( P.vu( ax - lx * 0.45, ay + 0.02, az - lz * 0.45, ua, ay - 1 ), P.vu( bx - lx * 0.45, by + 0.02, bz - lz * 0.45, ub, by - 1 ), P.vu( bx, by + 0.4, bz, ub, by + 0.4 ), P.vu( ax, ay + 0.4, az, ua, ay + 0.4 ) );
					continue;

				}

				const T = B.rwall, e = 0.05; // a hair longer, so segments meet on a bend
				const ux = ( bx - ax ) / l * e, uz = ( bz - az ) / l * e;
				for ( const [ o, top ] of [ [ 0.2, true ], [ - 0.2, false ] ] ) {

					const p0 = T.v( ax + lx * o - ux, az + lz * o - uz, 0, a0 ), p1 = T.v( bx + lx * o + ux, bz + lz * o + uz, 0, b0 );
					const q0 = T.v( ax + lx * o - ux, az + lz * o - uz, 0, a1 ), q1 = T.v( bx + lx * o + ux, bz + lz * o + uz, 0, b1 );
					T.quad( p0, p1, q1, q0 );

				}

				// in a cutting: a strip of floor along the foot (the map's surfaces stop short of the wall)
				if ( fy > Math.max( ay, by ) + 0.5 ) {

					const f0 = T.v( ax - ux, az - uz, 0.02, ay ), f1 = T.v( bx + ux, bz + uz, 0.02, by );
					const g0 = T.v( ax - lx * 1.4 - ux, az - lz * 1.4 - uz, 0.02, ay ), g1 = T.v( bx - lx * 1.4 + ux, bz - lz * 1.4 + uz, 0.02, by );
					T.quad( g0, g1, f1, f0 );

				}

				// the coping on top, wider to the outside (it covers the ground's edge over a cutting)
				const c0 = T.v( ax - lx * 0.25 - ux, az - lz * 0.25 - uz, 0, a1 ), c1 = T.v( bx - lx * 0.25 + ux, bz - lz * 0.25 + uz, 0, b1 );
				const d0 = T.v( ax + lx * 0.7 - ux, az + lz * 0.7 - uz, 0, a1 ), d1 = T.v( bx + lx * 0.7 + ux, bz + lz * 0.7 + uz, 0, b1 );
				T.quad( c0, c1, d1, d0 );

			}

			c.rwb = rwb;

		}

		if ( c.wallRwb && c.wallRwb.length ) c.rwb = ( c.rwb || [] ).concat( c.wallRwb );

		// tunnel mouths: the head wall over the opening, from the tunnel roof up to the ground above it
		for ( let k = 0, M = d.tm || []; k < M.length; k += 6 ) {

			const x = M[ k ], z = M[ k + 1 ], y = M[ k + 2 ], ux = M[ k + 3 ], uz = M[ k + 4 ], hw = M[ k + 5 ];
			const g = Math.max( W.smoothAt( x + ux * 4, z + uz * 4 ), W.smoothAt( x - ux * 2, z - uz * 2 ) );
			if ( g < y + 5.1 ) continue;
			const lx = uz, lz = - ux, T = B.rwall, top = g + 0.4;
			for ( const o of [ 0, 0.5 ] ) {

				const p0 = T.v( x + lx * ( hw + 0.4 ) + ux * o, z + lz * ( hw + 0.4 ) + uz * o, 0, y + 4.9 ), p1 = T.v( x - lx * ( hw + 0.4 ) + ux * o, z - lz * ( hw + 0.4 ) + uz * o, 0, y + 4.9 );
				const q0 = T.v( x + lx * ( hw + 0.4 ) + ux * o, z + lz * ( hw + 0.4 ) + uz * o, 0, top ), q1 = T.v( x - lx * ( hw + 0.4 ) + ux * o, z - lz * ( hw + 0.4 ) + uz * o, 0, top );
				T.quad( p0, p1, q1, q0 );

			}

			const c0 = T.v( x + lx * ( hw + 0.4 ), z + lz * ( hw + 0.4 ), 0, top ), c1 = T.v( x - lx * ( hw + 0.4 ), z - lz * ( hw + 0.4 ), 0, top );
			const d0 = T.v( x + lx * ( hw + 0.4 ) + ux * 0.5, z + lz * ( hw + 0.4 ) + uz * 0.5, 0, top ), d1 = T.v( x - lx * ( hw + 0.4 ) + ux * 0.5, z - lz * ( hw + 0.4 ) + uz * 0.5, 0, top );
			T.quad( c0, c1, d1, d0 );

		}

		yield; if ( ! c.alive ) return;
		// ---- pass 2: what you see ----
		// areas (parking, squares, traffic islands)
		// A surface on the floor of a rock cutting: the base map knows no wall, its footways and carriageway surfaces run from
		// the floor over the rock's edge to the ground above, and drawn in one piece they climbed the face as spikes. So a
		// triangle with corners on both sides of a cutting wall is left out (the shoulder strip covers the floor at the foot).
		const cutSide = ( x, z ) => {

			let best = 0, bo = 12;
			for ( let k = CUT0; k < RW.length; k += 8 ) {

				const ax = RW[ k ], az = RW[ k + 1 ], bx = RW[ k + 3 ], bz = RW[ k + 4 ], l = Math.hypot( bx - ax, bz - az ) || 1, ux = ( bx - ax ) / l, uz = ( bz - az ) / l;
				const t = ( ( x - ax ) * ux + ( z - az ) * uz ) / l;
				if ( t < - 0.05 || t > 1.05 ) continue;
				const o = ( x - ax ) * uz - ( z - az ) * ux;
				if ( Math.abs( o ) < bo ) { bo = Math.abs( o ); best = o > 0.1 ? 1 : - 1; }

			}

			return best;

		};

		// metres outside the nearest cutting wall (negative: on the floor side), null when none is within 16 m
		const cutO = ( x, z ) => {

			let best = null;
			for ( let k = CUT0; k < RW.length; k += 8 ) {

				const ax = RW[ k ], az = RW[ k + 1 ], bx = RW[ k + 3 ], bz = RW[ k + 4 ], l = Math.hypot( bx - ax, bz - az ) || 1, ux = ( bx - ax ) / l, uz = ( bz - az ) / l;
				const t = ( ( x - ax ) * ux + ( z - az ) * uz ) / l;
				if ( t < - 0.05 || t > 1.05 ) continue;
				const o = ( x - ax ) * uz - ( z - az ) * ux;
				if ( Math.abs( o ) < 16 && ( best === null || Math.abs( o ) < Math.abs( best ) ) ) best = o;

			}

			return best;

		};

		// Within 2.2 m of the foot of the rock the floor's height is taken from the wall itself: the height rasters are read
		// with a blend between cells, which lifted a corner near the wall part of the way up the face.
		const cutY = ( x, z ) => {

			let y = NaN, bo = 2.2;
			for ( let k = CUT0; k < RW.length; k += 8 ) {

				const ax = RW[ k ], az = RW[ k + 1 ], bx = RW[ k + 3 ], bz = RW[ k + 4 ], l = Math.hypot( bx - ax, bz - az ) || 1, ux = ( bx - ax ) / l, uz = ( bz - az ) / l;
				const t = ( ( x - ax ) * ux + ( z - az ) * uz ) / l;
				if ( t < - 0.05 || t > 1.05 ) continue;
				const o = ( x - ax ) * uz - ( z - az ) * ux;
				if ( o <= 0.1 && - o < bo ) { bo = - o; y = RW[ k + 2 ] + ( RW[ k + 5 ] - RW[ k + 2 ] ) * Math.max( 0, Math.min( 1, t ) ); }

			}

			return y === y ? y : W.heightSmooth( x, z );

		};

		// Footways, islands and raised pavements lie on the shaped ground, the carriageway on its own heights: where the street
		// stands a few centimetres over the ground beside it, the asphalt came up through the paving as grey shards (Martin,
		// 10 Dec 2026, Sõpruse pst and the Kristiine start). Within 2 m of a street they are laid no lower than its highest
		// cell there (a crowned road). Where two carriageways meet at different heights a few shards are left.
		const RY0 = LV[ 0 ];
		const topY = RY0 ? ( x, z ) => {

			const h = W.heightSmooth( x, z ), ri = Math.round( x - ox - 0.5 ), rj = Math.round( oz - z - 0.5 );
			let r = - 1e9;
			for ( let dj = - 2; dj <= 2; dj ++ ) for ( let di = - 2; di <= 2; di ++ ) {

				const ii = ri + di, jj = rj + dj;
				if ( ii < 0 || jj < 0 || ii >= N || jj >= N ) continue;
				const w = RY0[ jj * N + ii ];
				if ( w === w && w > r ) r = w;

			}

			return r > h && r - h < 0.6 ? r : h;

		} : null;
		for ( const [ type, flat ] of d.a || [] ) {

			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const fy = SH ? cutSide : null, cy = SH ? cutY : ( type === 4 || type === 0 || type === 3 ) ? null : topY;
			// a place that lays its own ground (Vabaduse väljak's terrace and the car park's ramp): the base map's pieces there go
			if ( this.own && ( () => { let x = 0, z = 0; for ( let k = 0; k < flat.length; k += 2 ) { x += flat[ k ]; z += flat[ k + 1 ]; } return this.own( x * 2 / flat.length, z * 2 / flat.length ); } )() ) continue;
			// a place whose paths and squares are all one asphalt (the Song Festival Grounds): the base map's footways and
			// squares are laid with the street asphalt, so they do not show a second, lighter layer beside the mapped paths
			if ( type !== 4 && type !== 0 && type !== 3 && this.asphaltAt && ( () => { let x = 0, z = 0; for ( let k = 0; k < flat.length; k += 2 ) { x += flat[ k ]; z += flat[ k + 1 ]; } return this.asphaltAt( x * 2 / flat.length, z * 2 / flat.length ); } )() ) { B.asphalt.polygon( flat, 0.069, fy, cy, wallCut ); fillPoly( flat, 1 ); continue; }
			if ( type === 4 ) { B.asphalt.polygon( flat, 0.069, fy, cy, wallCut ); fillPoly( flat, 1 ); continue; } // between the two carriageways of one road
			// The base map's footways, squares and islands lie OVER the asphalt the game lays along the OSM ways (8 Dec 2026, Martin:
			// dark asphalt showed through the light islands): the junction caps (hulls of the arms, 7.1 cm) and the carriageway
			// strips (6.8..6.9 cm) reach over them where the junction is not a neat hull, and they were drawn at 5.5..6 cm. The base
			// map is kerb-exact, the hulls are not: the base map wins (7.3 cm, and a stronger polygon offset in paving / walk).
			if ( type === 5 ) { B.walk.polygon( flat, 0.073, fy, cy, wallCut ); fillPoly( flat, 1 ); continue; } // asphalt footway (Tallinn base map)
			if ( type === 6 ) { B.paving.polygon( flat, 0.073, fy, cy, wallCut ); fillPoly( flat, 2 ); continue; } // paved footway (Tallinn base map)
			if ( type === 0 || type === 3 ) { B.parking.polygon( flat, type === 3 ? 0.074 : 0.05, fy, cy, wallCut ); fillPoly( flat, 1 ); }
			else if ( type === 1 ) { B.paving.polygon( flat, 0.073, fy, cy, wallCut ); fillPoly( flat, 2 ); }
			else { B.paving.polygon( flat, 0.0735, fy, cy, wallCut ); fillPoly( flat, 2 ); } // traffic islands: drawn flat and driveable (they were 16 cm proud with no ground under them, so the car sank into them)

		}

		yield; if ( ! c.alive ) return;
		let sliceN = 0;
		const deckBody = ( pts, ys, hw, width, X, kind ) => {

			// The slab under the road and its parapets (the piers are planned with the map: d.pr). X = [ left, right, joined
			// left, joined right ]: how far the slab reaches beyond the centre line, measured on the lidar surface. Between the
			// carriageway and the parapet lies the footway, a kerb higher; where another deck joins there is no parapet.
			const E = X ? [ X[ 0 ], X[ 1 ] ] : [ hw + 0.35, hw + 0.35 ];
			const mid = pts[ pts.length >> 1 ], open = kind === 1 && ! inTown( mid[ 0 ], mid[ 1 ] ); // a big road out of town: shoulder, not footway
			B.kerb.strip( pts, - E[ 1 ], E[ 0 ], - 0.9, 4, ys );
			for ( const side of [ 1, - 1 ] ) {

				const e = side > 0 ? E[ 0 ] : E[ 1 ];
				// another deck right beside this one (the other carriageway, the tram tracks): no parapet between them
				let joined = X && X[ side > 0 ? 2 : 3 ] ? pts.length : 0;
				if ( ! joined ) for ( let k = 0; k + 1 < pts.length; k ++ ) {

					const dx = pts[ k + 1 ][ 0 ] - pts[ k ][ 0 ], dz = pts[ k + 1 ][ 1 ] - pts[ k ][ 1 ], l = Math.hypot( dx, dz ) || 1;
					const qx = ( pts[ k ][ 0 ] + pts[ k + 1 ][ 0 ] ) / 2 + dz / l * side * ( e + 1.1 ), qz = ( pts[ k ][ 1 ] + pts[ k + 1 ][ 1 ] ) / 2 - dx / l * side * ( e + 1.1 );
					const i = Math.floor( qx - ox ), j = Math.floor( oz - qz );
					if ( i >= 0 && j >= 0 && i < N && j < N && LV[ 1 ] ) { const v = LV[ 1 ][ j * N + i ]; if ( v === v && Math.abs( v - ( ys[ k ] + ys[ k + 1 ] ) / 2 ) < 1.2 ) joined ++; }

				}

				const isJoined = joined > ( pts.length - 1 ) * 0.5, room = e - hw - ( isJoined ? 0 : 0.35 );
				// what the slab carries beside the carriageway: a footway on a kerb when there is room for one, else plain concrete
				// (a one-lane way of 3.4 m on a slab measured 6 m wide is a two-lane bridge mapped narrow, Haabersti: the rest of
				// the slab is road shoulder, not a footway)
				// a band OSM maps a footway bridge in: the middle of the band on most of the piece's segments
				let walkIn = 0;
				if ( room > 1.1 && ! isJoined && WALK_GRID.size ) for ( let k = 0; k + 1 < pts.length; k ++ ) {

					const dx = pts[ k + 1 ][ 0 ] - pts[ k ][ 0 ], dz = pts[ k + 1 ][ 1 ] - pts[ k ][ 1 ], l = Math.hypot( dx, dz ) || 1, o = side * ( hw + e ) / 2;
					if ( walkNear( ( pts[ k ][ 0 ] + pts[ k + 1 ][ 0 ] ) / 2 + dz / l * o, ( pts[ k ][ 1 ] + pts[ k + 1 ][ 1 ] ) / 2 - dx / l * o, ( e - hw ) / 2 + 1 ) ) walkIn ++;

				}
				if ( room > 1.1 && ! isJoined && ( ( width >= 6 && room < 3.4 ) || walkIn > ( pts.length - 1 ) * 0.5 ) ) {

					const a = side * ( hw + 0.02 ), b = side * ( e - 0.3 );
					B.paving.strip( pts, Math.min( a, b ), Math.max( a, b ), 0.2, 4, ys );
					B.kerb.wall( pts, side * ( hw + 0.02 ), ys, 0.05, 0.2 );

				} else if ( room > 0.05 ) { const a = side * hw, b = side * ( e - ( isJoined ? 0 : 0.3 ) ); B.asphalt.strip( pts, Math.min( a, b ), Math.max( a, b ), 0.068, 4, ys ); }
				if ( isJoined ) continue;
				B.kerb.wall( pts, side * ( e - 0.3 ), ys, 0, 0.95 );
				B.kerb.wall( pts, side * e, ys, - 0.9, 0.95 );
				B.kerb.strip( pts, side * e - ( side > 0 ? 0.3 : 0 ), side * e + ( side > 0 ? 0 : 0.3 ), 0.95, 4, ys );

			}

		};

		// raised pavements and traffic islands (scripts/ground/build-ground.py): 4.5 cm over the street, with a kerb face
		// all round; under the tyres they are paving, and the car rides up on them
		// (swa: the asphalt ones, from the Tallinn base map's asphalt footways, drawn as light asphalt)
		// ... but not in the middle of a painted lane: a grey patch where cars drive is a hole in the base map's carriageway
		const lanesSeg = [];
		for ( const w of d.w || [] ) {

			const X = w[ 11 ];
			if ( ! X || ! X[ 0 ] || w[ 0 ] > 2 || w[ 4 ] || w[ 6 ] || w[ 1 ] < 5 ) continue;
			const f = w[ 7 ], half = w[ 1 ] / 2 - 0.9;
			for ( let k = 0; k + 3 < f.length; k += 2 ) lanesSeg.push( f[ k ], f[ k + 1 ], f[ k + 2 ], f[ k + 3 ], half );
		
		}

		const inLane = ( x, z ) => {

			for ( let k = 0; k < lanesSeg.length; k += 5 ) {

				const ax = lanesSeg[ k ], az = lanesSeg[ k + 1 ], dx = lanesSeg[ k + 2 ] - ax, dz = lanesSeg[ k + 3 ] - az, l2 = dx * dx + dz * dz;
				const t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ) : 0;
				if ( Math.hypot( x - ax - dx * t, z - az - dz * t ) < lanesSeg[ k + 4 ] ) return true;

			}

			return false;

		};
		// ... nor along a big road out of town: ETAK's traffic area there takes in the paved shoulders, and the part of it within
		// 5 m of the carriageway came out as a raised footway on a kerb between the lanes and the rail (robot 4, 12 Dec 2026)
		const shSeg = [];
		for ( const w of d.w || [] ) {

			if ( w[ 0 ] !== 1 ) continue;
			const f = w[ 7 ], half = w[ 1 ] / 2 + 4;
			for ( let k = 0; k + 3 < f.length; k += 2 ) if ( ! inTown( ( f[ k ] + f[ k + 2 ] ) / 2, ( f[ k + 1 ] + f[ k + 3 ] ) / 2 ) ) shSeg.push( f[ k ], f[ k + 1 ], f[ k + 2 ], f[ k + 3 ], half );

		}

		const onShoulder = ( x, z ) => {

			for ( let k = 0; k < shSeg.length; k += 5 ) {

				const ax = shSeg[ k ], az = shSeg[ k + 1 ], dx = shSeg[ k + 2 ] - ax, dz = shSeg[ k + 3 ] - az, l2 = dx * dx + dz * dz;
				const t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ) : 0;
				if ( Math.hypot( x - ax - dx * t, z - az - dz * t ) < shSeg[ k + 4 ] ) return true;

			}

			return false;

		};
		const flatQ = W.harbourBits( key ) ? ( x, z ) => W.harbourFlat( x, z ) : null;
		for ( const [ SW, P ] of [ [ d.sw, B.paving ], [ d.swa, B.walk ] ] ) {

			if ( ! SW ) continue;
			const { v: V, i: I, e: EG } = SW;
			const swY = SH ? cutY : topY, hY = swY || ( ( x, z ) => W.heightSmooth( x, z ) );
			// triangles are split (down to about 3 m, where they bend) and laid on swY vertex by vertex: the base map's pavement triangles are long
			// slivers, and a flat sliver over a crowned street dipped under the asphalt between its corners
			const emit = ( T, seen, ax, az, bx, bz, qx, qz, flip, depth ) => {

				const ab = ( bx - ax ) ** 2 + ( bz - az ) ** 2, bq = ( qx - bx ) ** 2 + ( qz - bz ) ** 2, qa = ( ax - qx ) ** 2 + ( az - qz ) ** 2, m = Math.max( ab, bq, qa );
				// only where the flat triangle would leave the surface by more than 2.5 cm, half the raise (most pavements stay as they were)
				const bend = () => { const ya = hY( ax, az ), yb = hY( bx, bz ), yq = hY( qx, qz ); return Math.abs( hY( ( ax + bx ) / 2, ( az + bz ) / 2 ) - ( ya + yb ) / 2 ) > 0.025 || Math.abs( hY( ( bx + qx ) / 2, ( bz + qz ) / 2 ) - ( yb + yq ) / 2 ) > 0.025 || Math.abs( hY( ( qx + ax ) / 2, ( qz + az ) / 2 ) - ( yq + ya ) / 2 ) > 0.025 || Math.abs( hY( ( ax + bx + qx ) / 3, ( az + bz + qz ) / 3 ) - ( ya + yb + yq ) / 3 ) > 0.025; };
				if ( m > 9 && depth < 8 && bend() ) {

					if ( m === ab ) { const mx = ( ax + bx ) / 2, mz = ( az + bz ) / 2; emit( T, seen, ax, az, mx, mz, qx, qz, flip, depth + 1 ); emit( T, seen, mx, mz, bx, bz, qx, qz, flip, depth + 1 ); }
					else if ( m === bq ) { const mx = ( bx + qx ) / 2, mz = ( bz + qz ) / 2; emit( T, seen, ax, az, bx, bz, mx, mz, flip, depth + 1 ); emit( T, seen, ax, az, mx, mz, qx, qz, flip, depth + 1 ); }
					else { const mx = ( qx + ax ) / 2, mz = ( qz + az ) / 2; emit( T, seen, ax, az, bx, bz, mx, mz, flip, depth + 1 ); emit( T, seen, mx, mz, bx, bz, qx, qz, flip, depth + 1 ); }
					return;

				}
				const id = ( x, z ) => { const k = ( Math.round( x * 100 ) + 2097152 ) * 4194304 + Math.round( z * 100 ) + 2097152; let i = seen.get( k ); if ( i === undefined ) { i = T.v( x, z, RAISE + 0.07, swY ); seen.set( k, i ); } return i; };
				const a = id( ax, az ), b = id( bx, bz ), q = id( qx, qz );
				if ( flip ) T.i.push( a, b, q ); else T.i.push( a, q, b );

			};
			const seenP = new Map(), seenA = new Map();
			// in a painted lane or not is decided for a whole piece of pavement (triangles joined by their corners), by area:
			// triangle by triangle it left saw-toothed shards of islands and medians standing in the road (Martin, 10 Dec 2026)
			let dropT = null, ringDrop = null;
			const sho = SW === d.sw && shSeg.length;
			if ( lanesSeg.length || sho ) {

				const up = new Int32Array( V.length / 2 ).map( ( _, k ) => k ), find = k => { while ( up[ k ] !== k ) k = up[ k ] = up[ up[ k ] ]; return k; };
				for ( let k = 0; k < I.length; k += 3 ) { const a = find( I[ k ] ); up[ find( I[ k + 1 ] ) ] = a; up[ find( I[ k + 2 ] ) ] = a; }
				const tot = new Map(), inl = new Map();
				for ( let k = 0; k < I.length; k += 3 ) {

					const a = I[ k ], b = I[ k + 1 ], q = I[ k + 2 ], r = find( a );
					const ar = Math.abs( ( V[ b * 2 ] - V[ a * 2 ] ) * ( V[ q * 2 + 1 ] - V[ a * 2 + 1 ] ) - ( V[ b * 2 + 1 ] - V[ a * 2 + 1 ] ) * ( V[ q * 2 ] - V[ a * 2 ] ) );
					tot.set( r, ( tot.get( r ) || 0 ) + ar );
					const cx = ( V[ a * 2 ] + V[ b * 2 ] + V[ q * 2 ] ) / 3, cz = ( V[ a * 2 + 1 ] + V[ b * 2 + 1 ] + V[ q * 2 + 1 ] ) / 3;
					if ( inLane( cx, cz ) || ( sho && onShoulder( cx, cz ) ) ) inl.set( r, ( inl.get( r ) || 0 ) + ar );

				}
				const gone = new Set();
				for ( const [ r, t ] of tot ) if ( ( inl.get( r ) || 0 ) > t * 0.5 ) gone.add( r );
				dropT = k => gone.has( find( I[ k ] ) );
				const at = new Map();
				for ( let k = 0; k < V.length; k += 2 ) at.set( Math.round( V[ k ] * 100 ) + ',' + Math.round( V[ k + 1 ] * 100 ), k / 2 );
				ringDrop = ( e ) => { for ( let k = 0; k < e.length; k += 2 ) { const v = at.get( Math.round( e[ k ] * 100 ) + ',' + Math.round( e[ k + 1 ] * 100 ) ); if ( v !== undefined ) return gone.has( find( v ) ); } return null; };

			}
			for ( let k = 0; k < I.length; k += 3 ) {

				const a = I[ k ], b = I[ k + 1 ], q = I[ k + 2 ];
				if ( dropT && dropT( k ) ) continue;
				if ( this.bare && this.bare( ( V[ a * 2 ] + V[ b * 2 ] + V[ q * 2 ] ) / 3, ( V[ a * 2 + 1 ] + V[ b * 2 + 1 ] + V[ q * 2 + 1 ] ) / 3 ) ) continue; // a place that lays its own ground (the kart track)
				if ( this.own && this.own( ( V[ a * 2 ] + V[ b * 2 ] + V[ q * 2 ] ) / 3, ( V[ a * 2 + 1 ] + V[ b * 2 + 1 ] + V[ q * 2 + 1 ] ) / 3 ) ) continue;
				if ( flatQ && flatQ( ( V[ a * 2 ] + V[ b * 2 ] + V[ q * 2 ] ) / 3, ( V[ a * 2 + 1 ] + V[ b * 2 + 1 ] + V[ q * 2 + 1 ] ) / 3 ) ) continue; // a port's flat quays have no raised pavements
				if ( SH ) { const s0 = cutSide( V[ a * 2 ], V[ a * 2 + 1 ] ), s1 = cutSide( V[ b * 2 ], V[ b * 2 + 1 ] ), s2 = cutSide( V[ q * 2 ], V[ q * 2 + 1 ] ); if ( Math.min( s0, s1, s2 ) < 0 && Math.max( s0, s1, s2 ) > 0 ) continue; } // not up the face of a rock cutting
				if ( wallCut && ( wallCut( V[ a * 2 ], V[ a * 2 + 1 ], V[ b * 2 ], V[ b * 2 + 1 ] ) || wallCut( V[ b * 2 ], V[ b * 2 + 1 ], V[ q * 2 ], V[ q * 2 + 1 ] ) || wallCut( V[ q * 2 ], V[ q * 2 + 1 ], V[ a * 2 ], V[ a * 2 + 1 ] ) ) ) continue; // nor up a wall
				const cr = ( V[ b * 2 ] - V[ a * 2 ] ) * ( V[ q * 2 + 1 ] - V[ a * 2 + 1 ] ) - ( V[ b * 2 + 1 ] - V[ a * 2 + 1 ] ) * ( V[ q * 2 ] - V[ a * 2 ] );
				if ( this.asphaltAt && this.asphaltAt( ( V[ a * 2 ] + V[ b * 2 ] + V[ q * 2 ] ) / 3, ( V[ a * 2 + 1 ] + V[ b * 2 + 1 ] + V[ q * 2 + 1 ] ) / 3 ) ) {

					emit( B.asphalt, seenA, V[ a * 2 ], V[ a * 2 + 1 ], V[ b * 2 ], V[ b * 2 + 1 ], V[ q * 2 ], V[ q * 2 + 1 ], cr < 0, 0 );

				} else emit( P, seenP, V[ a * 2 ], V[ a * 2 + 1 ], V[ b * 2 ], V[ b * 2 + 1 ], V[ q * 2 ], V[ q * 2 + 1 ], cr < 0, 0 );
				// raster: paving, raised (cells a street already holds stay street)
				const tri = [ V[ a * 2 ], V[ a * 2 + 1 ], V[ b * 2 ], V[ b * 2 + 1 ], V[ q * 2 ], V[ q * 2 + 1 ] ];
				fillPoly( tri, 2, raisedMask );

			}

			for ( const e of EG ) {

				const pts = [];
				let mx = 0, mz = 0;
				for ( let k = 0; k < e.length; k += 2 ) { pts.push( [ e[ k ], e[ k + 1 ] ] ); mx += e[ k ]; mz += e[ k + 1 ]; }
				const rd = ringDrop ? ringDrop( e ) : false;
				if ( rd || ( rd === null && lanesSeg.length && pts.length && inLane( mx / pts.length, mz / pts.length ) ) ) continue;
				if ( flatQ && pts.length && flatQ( mx / pts.length, mz / pts.length ) ) continue;
				pts.push( pts[ 0 ] );
				// the kerb follows the pavement's top: a point every 3 m where an edge is not straight, each with its own height
				if ( swY ) {

					const dn = [];
					for ( let k = 0; k + 1 < pts.length; k ++ ) {

						const [ ax, az ] = pts[ k ], [ bx, bz ] = pts[ k + 1 ], ya = swY( ax, az ), yb = swY( bx, bz );
						let n = Math.max( 1, Math.ceil( Math.hypot( bx - ax, bz - az ) / 3 ) );
						if ( n > 1 && Math.abs( swY( ( ax + bx ) / 2, ( az + bz ) / 2 ) - ( ya + yb ) / 2 ) < 0.025 ) n = 1; // straight enough as it is
						for ( let s = 0; s < n; s ++ ) { const x = ax + ( bx - ax ) * s / n, z = az + ( bz - az ) * s / n; dn.push( [ x, z, s ? swY( x, z ) : ya ] ); }

					}
					dn.push( [ pts[ pts.length - 1 ][ 0 ], pts[ pts.length - 1 ][ 1 ], swY( pts[ pts.length - 1 ][ 0 ], pts[ pts.length - 1 ][ 1 ] ) ] );
					pts.length = 0; pts.push( ...dn );

				}
				if ( SH ) {

					// a pavement's kerb is not drawn across the face of a rock cutting (it showed as a pale line slanting down
					// the rock) nor within 2.2 m of its foot, where heights read from the rasters are part of the way up
					let run = [];
					const flush = () => { if ( run.length > 1 ) B.kerb.wall( run, 0, null, 0.055, RAISE + 0.07 ); run = []; };
					for ( const q of pts ) { const o = cutO( q[ 0 ], q[ 1 ] ); if ( o !== null && o > - 2.2 && o < 1.5 ) flush(); else { if ( run.length && cutSide( run[ run.length - 1 ][ 0 ], run[ run.length - 1 ][ 1 ] ) * cutSide( q[ 0 ], q[ 1 ] ) < 0 ) flush(); run.push( q ); } }
					flush();
					continue;

				}

				if ( wallCut ) { // the kerb does not run up a wall either

					let run = [ pts[ 0 ] ];
					for ( let k = 1; k < pts.length; k ++ ) { if ( wallCut( pts[ k - 1 ][ 0 ], pts[ k - 1 ][ 1 ], pts[ k ][ 0 ], pts[ k ][ 1 ] ) ) { if ( run.length > 1 ) B.kerb.wall( run, 0, null, 0.055, RAISE + 0.07 ); run = []; } run.push( pts[ k ] ); }
					if ( run.length > 1 ) B.kerb.wall( run, 0, null, 0.055, RAISE + 0.07 );
					continue;

				}

				B.kerb.wall( pts, 0, null, 0.055, RAISE + 0.07 );

			}

			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

		}

		for ( const [ kind, width, , , flat ] of d.d || [] ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const pts = [], ys = [];
			for ( let k = 0; k < flat.length; k += 3 ) { pts.push( [ flat[ k ], flat[ k + 1 ] ] ); ys.push( flat[ k + 2 ] ); }
			( kind >= 4 ? B.paving : B.asphalt ).strip( pts, - width / 2, width / 2, 0, 3, ys );
			deckBody( pts, ys, width / 2, width, null, kind );

		}

		for ( const w of d.w || [] ) {

			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			if ( ++ sliceN % 10 === 0 ) { yield; if ( ! c.alive ) return; }

			const [ kind, width, lanes, oneway, type, side, surf, flat ] = w, lanesF = w[ 8 ] || 0, X = w[ 11 ];
			const hw = width / 2;
			// a way that a place draws itself (the Tabasalu kart track's raceway under its own resurfaced ribbon) is left out of the
			// picture; its raster stays, so the physics and the map are unchanged
			if ( this.hidden && hiddenWay( this.hidden, flat, 2 ) ) continue;
			if ( kind >= 4 ) {

				// footways, cycleways, paths, tracks
				const pts = [];
				for ( let k = 0; k < flat.length; k += 2 ) pts.push( [ flat[ k ], flat[ k + 1 ] ] );
				const b = surf === 4 ? B.turf : surf === 3 ? B.sand : kind === 5 || surf === 2 ? B.gravel : surf === 1 ? B.cobble : kind === 6 ? B.asphalt : B.paving;
				if ( SH ) {

					// A path that comes down into a rock cutting (the stairs to a bus stop) was a ramp of asphalt sticking out
					// of the rock face: the stairs themselves are not built. Such a path is drawn on top only, up to 1.5 m
					// from the edge, and where it runs along the foot of the wall on the floor.
					const fine = [ pts[ 0 ] ];
					for ( let k = 1; k < pts.length; k ++ ) { const a = pts[ k - 1 ], e = pts[ k ], m = Math.max( 1, Math.ceil( Math.hypot( e[ 0 ] - a[ 0 ], e[ 1 ] - a[ 1 ] ) / 1.5 ) ); for ( let q = 1; q <= m; q ++ ) fine.push( [ a[ 0 ] + ( e[ 0 ] - a[ 0 ] ) * q / m, a[ 1 ] + ( e[ 1 ] - a[ 1 ] ) * q / m ] ); }
					const O = fine.map( q => cutO( q[ 0 ], q[ 1 ] ) );
					if ( O.some( o => o !== null && o > 0.1 ) && O.some( o => o !== null && o < - 0.1 ) ) {

						let run = [];
						const flush = () => { if ( run.length > 1 ) b.strip( run, - hw, hw, 0.06, 4 ); run = []; };
						fine.forEach( ( q, k ) => { if ( O[ k ] === null || O[ k ] > 1.5 ) run.push( q ); else flush(); } );
						flush();
						continue;

					}

				}

				b.strip( pts, - hw, hw, 0.06, 4 );
				continue;

			}

			// the carriageway, as wide at every point as the way is there
			const pts = roadPoints( w ), ys = w[ 9 ] ? pts.map( p => p[ 2 ] ) : null, wAt = widthFn( w );
			const HW = wAt ? p => wAt( p.s ) / 2 : hw;
			const add = ( f, a, sg = 1 ) => typeof f === 'function' ? p => sg * ( f( p ) + a ) : sg * ( f + a );
			// tram tracks on a bridge (prepare-extra makes them deck pieces, w[ 10 ] = no cars): their bed is concrete, not the
			// road's asphalt (Pärnu mnt viaduct, 10 Dec 2026: the tram corridor read as more carriageway)
			( w[ 10 ] && type === 1 ? B.verge : [ B.asphalt, B.cobble, B.gravel, B.sand, B.turf ][ surf ] || B.asphalt ).strip( pts, add( HW, 0, - 1 ), HW, 0.07, 4 );
			if ( type === 1 ) deckBody( pts, ys, hw, width, deckX( w ), kind );
			if ( type === 2 ) {

				// tunnel: walls and a ceiling; near the mouths the box stands out of the ground as the portal
				for ( const sd of [ - 1, 1 ] ) B.tunnel.wall( pts, sd * ( hw + 0.3 ), ys, - 0.2, 5.0 );
				B.tunnel.strip( pts, - hw - 0.3, hw + 0.3, 5.0, 4, ys );
				B.mark.strip( pts, - 0.2, 0.2, 4.97, 4, ys ); // a strip of lights along the ceiling

			}

			if ( kind === 3 || w[ 10 ] ) continue;
			// kerbs and tagged pavements, cut back at junctions; a gravel or sand road has neither
			const hwAt = s => typeof HW === 'function' ? HW( { s } ) : HW;
			if ( ! ( type || surf >= 2 ) ) for ( const sg of [ 1, - 1 ] ) {

				// each side on its own: at a T the kerb across from the side street runs on
				// and no kerb where another carriageway goes on beyond this one (two ways on one carriageway, a side street)
				const keepK = boxed ? ( x, z, s, ux, uz ) => { const o = sg * ( hwAt( s ) + 0.12 ), o2 = sg * ( hwAt( s ) + 0.45 ); return ! inBox( x + uz * o, z - ux * o, 0.6 ) && ! covered( x + uz * o2, z - ux * o2, ux, uz, 99, 0, w[ 12 ] ); } : ( x, z ) => ! nearJ( x, z, 1.5 );
				for ( const r of runs( pts, keepK ) ) {

					if ( sg > 0 ) { B.kerb.strip( r, HW, add( HW, 0.25 ), 0.064, 2 ); if ( side & 1 ) B.paving.strip( r, add( HW, 0.25 ), add( HW, 2.6 ), 0.062, 3 ); }
					else { B.kerb.strip( r, add( HW, 0.25, - 1 ), add( HW, 0, - 1 ), 0.064, 2 ); if ( side & 2 ) B.paving.strip( r, add( HW, 2.6, - 1 ), add( HW, 0.25, - 1 ), 0.062, 3 ); }

				}

			}

			// ---- paint, as on the street: only where the street is painted (the small streets are bare asphalt) ----
			const mark = X ? X[ 0 ] : 0;
			if ( ! mark || surf || width < 4.6 || PT ) continue;
			const [ n, nF ] = lanesByWidth( width, Math.max( 1, lanes ), lanesF, oneway ), Lw = X[ 2 ], T0 = X[ 3 ], T1 = X[ 7 ], flags = X[ 11 ] || 0;
			const lines = laneLines( n, oneway, nF, width );
			// where the way narrows to its neighbour, its lines run on from the neighbour's lines; a line the neighbour
			// does not have begins where the road has reached its full width
			if ( T0 && X[ 5 ] > 0 ) { const [ a, b ] = lanesByWidth( X[ 4 ], X[ 5 ], X[ 6 ], oneway ); joinLines( lines, laneLines( a, oneway, b, X[ 4 ] ), 0 ); }
			if ( T1 && X[ 9 ] > 0 ) { const [ a, b ] = lanesByWidth( X[ 8 ], X[ 9 ], X[ 10 ], oneway ); joinLines( lines, laneLines( a, oneway, b, X[ 8 ] ), 1 ); }
			const lw = mark === 2 ? 0.15 : 0.12, per = mark === 2 ? 12 : 6, on = mark === 2 ? 3 : 1.5;
			const nearEnd = s => ( flags & 1 ) && Lw - s < 24, nearStart = s => ( flags & 2 ) && s < 24;
			const draw = ( off, keep, wd = lw ) => { for ( const r of runs( pts, keep ) ) B.mark.strip( r, add( off, - wd / 2 ), add( off, wd / 2 ), 0.078, 2 ); };
			for ( const l of lines ) {

				const o = l.o, a0 = l.m0 === undefined ? 0 : l.m0 - o, a1 = l.m1 === undefined ? 0 : l.m1 - o;
				// a line that goes on into the neighbouring way shifts to the neighbour's place in a short straight run at the end of
				// the way (not an S-curve over the whole taper: lines are straight, lanes keep their width, the lane that is added begins
				// where the road has its full width)
				const sh0 = a0 ? Math.min( T0 || 12, Math.max( 8, Math.abs( a0 ) * 12 ) ) : 0, sh1 = a1 ? Math.min( T1 || 12, Math.max( 8, Math.abs( a1 ) * 12 ) ) : 0;
				const off = a0 || a1 ? p => o + ( a0 ? a0 * Math.max( 0, 1 - p.s / sh0 ) : 0 ) + ( a1 ? a1 * Math.max( 0, 1 - ( Lw - p.s ) / sh1 ) : 0 ) : o;
				const there = s => ( ! T0 || l.m0 !== undefined || s >= T0 ) && ( ! T1 || l.m1 !== undefined || s <= Lw - T1 );
				// before a junction the lines are solid: lane lines of the lanes that drive towards it, and the centre line
				const solid = l.t >= 2 ? () => true : l.t === 1 || oneway ? s => nearEnd( s ) || nearStart( s ) : l.d === 1 ? nearEnd : nearStart;
				const offAt = typeof off === 'function' ? s => off( { s } ) : () => off;
				const keep = boxed ? ( x, z, s, ux, uz ) => { if ( ! there( s ) || ! ( solid( s ) || ( s % per ) < on ) ) return false; const o = offAt( s ), lx = x + uz * o, lz = z - ux * o; return ! inBox( lx, lz, 0.4, ux, uz, w[ 12 ] ?? - 1 ) && ! covered( lx, lz, ux, uz, kind, hwAt( s ), w[ 12 ], lanes ); }
					: ( x, z, s ) => there( s ) && ( solid( s ) || ( s % per ) < on ) && ! nearJ( x, z, 3 );
				if ( l.t === 3 ) { draw( add( off, - 0.11 ), keep, 0.1 ); draw( add( off, 0.11 ), keep, 0.1 ); }
				else draw( off, keep, l.t === 1 && width < 5.5 ? 0.1 : lw );

			}

			// edge lines on the highways
			if ( mark === 2 ) for ( const sg of [ 1, - 1 ] ) {

				const edge = boxed ? ( x, z, s, ux, uz ) => { const o = sg * ( hwAt( s ) - 0.3 ), lx = x + uz * o, lz = z - ux * o; return ! inBox( lx, lz, 0.4 ) && ! covered( lx, lz, ux, uz, kind, hwAt( s ), w[ 12 ], lanes ); } : ( x, z ) => ! nearJ( x, z, 3 );
				draw( add( HW, - 0.3, sg ), edge );

			}

		}

		yield; if ( ! c.alive ) return;
				// the closed gaps between decks, one square metre each
		for ( const k of fillers ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const i = k % N, j = ( k - i ) / N, y = LV[ 1 ][ k ], x0 = ox + i - 0.05, z1 = oz - j + 0.05, x1 = x0 + 1.1, z0 = z1 - 1.1;
			B.asphalt.quad( B.asphalt.v( x0, z0, 0.066, y ), B.asphalt.v( x1, z0, 0.066, y ), B.asphalt.v( x1, z1, 0.066, y ), B.asphalt.v( x0, z1, 0.066, y ) );
			B.kerb.quad( B.kerb.v( x0, z1, - 0.9, y ), B.kerb.v( x1, z1, - 0.9, y ), B.kerb.v( x1, z0, - 0.9, y ), B.kerb.v( x0, z0, - 0.9, y ) );

		}

		// junction caps (fill the corners of crossings): the hull of the arms where the map has it, a disc on bridges
		if ( d.jp ) {

			for ( const h of d.jp ) {

				const y = h[ 0 ], n = ( h.length - 1 ) / 2;
				let cx = 0, cz = 0;
				for ( let k = 1; k < h.length; k += 2 ) { cx += h[ k ]; cz += h[ k + 1 ]; }
				const c = B.asphalt.v( cx / n, cz / n, 0.071, y ), first = B.asphalt.p.length / 3;
				for ( let k = 1; k < h.length; k += 2 ) B.asphalt.v( h[ k ], h[ k + 1 ], 0.071, y );
				for ( let k = 0; k < n; k ++ ) B.asphalt.i.push( c, first + ( k + 1 ) % n, first + k );

			}

			for ( let k = 0; k < J.length; k += JS ) if ( J[ k + 4 ] ) B.asphalt.disc( J[ k ], J[ k + 1 ], J[ k + 2 ] + 0.4, 0.071, 14, J[ k + 3 ] );

		} else for ( let k = 0; k < J.length; k += JS ) B.asphalt.disc( J[ k ], J[ k + 1 ], J[ k + 2 ] + 0.4, 0.071, 14, J[ k + 3 ] );
		// one road drawn as two carriageways: a double line between them, or a solid line along each where they are further apart
		for ( const [ wide, A, Bq ] of PT ? [] : d.ml || [] ) {

			const n = A.length / 2;
			if ( n < 2 ) continue;
			const pa = [], pb = [], pm = [];
			for ( let k = 0; k < A.length; k += 2 ) { pa.push( [ A[ k ], A[ k + 1 ] ] ); pb.push( [ Bq[ k ], Bq[ k + 1 ] ] ); pm.push( [ ( A[ k ] + Bq[ k ] ) / 2, ( A[ k + 1 ] + Bq[ k + 1 ] ) / 2 ] ); }
			// these lines stop at the junction box too
			const cut = P => boxed ? runs( P, ( x, z ) => ! inBox( x, z, 0.4 ), 0.5 ) : [ P ];
			if ( ! wide ) { for ( const r of cut( pm ) ) { B.mark.strip( r, - 0.16, - 0.06, 0.078, 2 ); B.mark.strip( r, 0.06, 0.16, 0.078, 2 ); } continue; }
			for ( const r of cut( pa ) ) B.mark.strip( r, - 0.075, 0.075, 0.078, 2 );
			for ( const r of cut( pb ) ) B.mark.strip( r, - 0.075, 0.075, 0.078, 2 );

		}

		// where one way of a street runs into the next: a cap of the same surface, so a bend at the joint leaves no wedge open
		const JC = d.jc || [];
		for ( let k = 0; k < JC.length; k += 5 ) ( [ B.asphalt, B.cobble, B.gravel, B.sand, B.turf ][ JC[ k + 4 ] ] || B.asphalt ).disc( JC[ k ], JC[ k + 1 ], JC[ k + 2 ], 0.07, 12, JC[ k + 3 ] );
		// zebra crossings: stripes parallel to the road, across its full width
		const X = PT ? [] : d.x || [];
		for ( let k = 0; k < X.length; k += 4 ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const x = X[ k ], z = X[ k + 1 ], yaw = X[ k + 2 ], w = X[ k + 3 ];
			// two crossings on top of each other (both carriageways of a road, a crossing on a junction node): one is enough
			let dup = false;
			for ( let q = 0; q < k && ! dup; q += 4 ) dup = Math.hypot( X[ q ] - x, X[ q + 1 ] - z ) < 6;
			if ( dup ) continue;
			const ax = Math.sin( yaw ), az = Math.cos( yaw );
			const n = Math.max( 2, Math.floor( ( w - 0.6 ) / 1.0 ) );
			for ( let s = 0; s < n; s ++ ) {

				const o = ( s - ( n - 1 ) / 2 ) * 1.0;
				B.mark.rect( x + az * o, z - ax * o, ax, az, 2.0, 0.25, 0.076 );

			}

		}

		// manhole covers in the carriageway (round, on the lane centre about every 40 m) and drain gratings at the kerb
		for ( const w of d.w || [] ) {

			const [ kind, wd, , oneway, type, , surf, flat ] = w;
			if ( kind > 2 || type !== 0 || surf > 1 || ! flat || flat.length < 4 ) continue;
			let acc = 0;
			for ( let k = 0; k + 3 < flat.length; k += 2 ) {

				const x0 = flat[ k ], z0 = flat[ k + 1 ], dx = flat[ k + 2 ] - x0, dz = flat[ k + 3 ] - z0, L = Math.hypot( dx, dz );
				if ( L < 0.01 ) continue;
				const ux = dx / L, uz = dz / L;
				for ( let t = ( 40 - acc % 40 ) % 40; t < L; t += 40 ) {

					const x = x0 + ux * t, z = z0 + uz * t, hsh = Math.abs( Math.sin( x * 12.9898 + z * 78.233 ) * 43758.5453 ) % 1;
					const lane = oneway ? ( hsh - 0.5 ) * wd * 0.4 : ( hsh < 0.5 ? - 1 : 1 ) * wd / 4;
					if ( hsh < 0.8 ) B.iron.disc( x - uz * lane, z + ux * lane, 0.32, 0.082, 12 );
					// a gully grating by the kerb, half the time
					if ( hsh > 0.45 ) { const e = wd / 2 - 0.35, sd = hsh > 0.72 ? 1 : - 1; B.iron.rect( x + ux * 6 - uz * e * sd, z + uz * 6 + ux * e * sd, ux, uz, 0.25, 0.18, 0.082 ); }

				}

				acc += L;

			}

		}

		// stop lines at the traffic lights and stop signs: across the lanes that drive up to them
		const SL = PT ? [] : d.sl || [];
		for ( let k = 0; k < SL.length; k += 5 ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const x = SL[ k ], z = SL[ k + 1 ], y = SL[ k + 2 ], ax = Math.sin( SL[ k + 3 ] ), az = Math.cos( SL[ k + 3 ] ), hl = SL[ k + 4 ];
			const q = ( u, v ) => B.mark.v( x + ax * u + az * v, z + az * u - ax * v, 0.1, y );
			B.mark.quad( q( - 0.2, - hl ), q( 0.2, - hl ), q( 0.2, hl ), q( - 0.2, hl ) );

		}

		// arrows in the turn lanes
		const AR = PT ? [] : d.ar || [];
		for ( let k = 0; k < AR.length; k += 6 ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const x = AR[ k ], z = AR[ k + 1 ], y = AR[ k + 2 ], ax = Math.sin( AR[ k + 3 ] ), az = Math.cos( AR[ k + 3 ] ), slope = AR[ k + 5 ];
			for ( const poly of arrowShape( AR[ k + 4 ] ) ) {

				const id = poly.map( ( [ u, v ] ) => B.mark.v( x + ax * u + az * v, z + az * u - ax * v, 0.1, y + slope * u ) );
				for ( let i = 1; i + 1 < id.length; i ++ ) B.mark.i.push( id[ 0 ], id[ i ], id[ i + 1 ] );

			}

		}

		// ---- paint traced from the orthophoto: lines, zebra stripes and stop lines, arrows, and the darker wheel tracks ----
		if ( PT ) {

			const RY = LV[ 0 ], DY = LV[ 1 ], TY = LV[ 2 ];
			// the street's own height under the paint (1 m raster of the drawn carriageway), the ground where there is none
			// (a line along a tunnel is on the tunnel's floor, not on the ground above it)
			// a line planned on a deck (flag 16) or in a tunnel (32) takes that level first: a deck's lines used to be laid on
			// the street under it wherever one passes below
			const ORD = { 0: [ RY, DY, TY ], 16: [ DY, RY, TY ], 32: [ TY, RY, DY ] };
			const lvAt = ( V, x, z ) => {

				const fi = x - ox - 0.5, fj = oz - z - 0.5, i = Math.max( 0, Math.min( N - 2, Math.floor( fi ) ) ), j = Math.max( 0, Math.min( N - 2, Math.floor( fj ) ) );
				const a = V[ j * N + i ], b = V[ j * N + i + 1 ], c2 = V[ ( j + 1 ) * N + i ], e = V[ ( j + 1 ) * N + i + 1 ];
				if ( a === a && b === b && c2 === c2 && e === e ) { const u = Math.min( 1, Math.max( 0, fi - i ) ), v = Math.min( 1, Math.max( 0, fj - j ) ); return ( a * ( 1 - u ) + b * u ) * ( 1 - v ) + ( c2 * ( 1 - u ) + e * u ) * v; }
				const ri = Math.round( fi ), rj = Math.round( fj );
				for ( let r = 0; r <= 2; r ++ ) for ( let dj = - r; dj <= r; dj ++ ) for ( let di = - r; di <= r; di ++ ) {

					if ( Math.max( Math.abs( di ), Math.abs( dj ) ) !== r ) continue;
					const ii = ri + di, jj = rj + dj;
					if ( ii < 0 || jj < 0 || ii >= N || jj >= N ) continue;
					const w = V[ jj * N + ii ];
					if ( w === w ) return w;

				}

				return NaN;

			};
			// One piece of paint (a dash, a line, a zebra stripe) stays on one level: it used to take each corner from whichever
			// raster had a value there, so a stripe at a deck's edge had one corner up on the deck and three on the street
			// below and hung down as a green blade (Ülemiste, 7 Dec 2026). The first corner picks the level by the line's
			// order, every further corner keeps to the height it is near (`last`), `yAt.reset()` starts a new piece.
			const yAtL = ord => {

				let last = NaN;
				const f = ( x, z ) => {

					let best = NaN, first = NaN;
					for ( const V of ORD[ ord ] ) {

						if ( ! V ) continue;
						const y = lvAt( V, x, z );
						if ( y !== y ) continue;
						if ( first !== first ) first = y;
						if ( last !== last || Math.abs( y - last ) < 1.0 ) { best = y; break; }

					}

					if ( best !== best ) best = first === first ? first : W.heightSmooth( x, z );
					last = best;
					return best;

				};
				f.reset = () => { last = NaN; };
				return f;

			};
			const yAt = yAtL( 0 ), yAtD = yAtL( 16 ), yAtT = yAtL( 32 );
			const poly = ( Bd, F, lift ) => {

				const pts = [];
				for ( let k = 0; k + 1 < F.length; k += 2 ) pts.push( new THREE.Vector2( F[ k ] / 100, F[ k + 1 ] / 100 ) );
				if ( pts.length < 3 ) return;
				yAt.reset();
				const id = pts.map( p => Bd.v( p.x, p.y, lift, yAt ) );
				for ( const t of THREE.ShapeUtils.triangulateShape( pts, [] ) ) Bd.i.push( id[ t[ 0 ] ], id[ t[ 2 ] ], id[ t[ 1 ] ] );

			};
			// wheel tracks either side of a lane line (wearMat): the whole polyline, dashes or not, faded at real ends only
			const WX0 = c.e0 - ORIGIN_E, WZ1 = - ( c.n0 - ORIGIN_N );
			const onEdge = ( x, z ) => { const rx = x - WX0, rz = z - WZ1; return Math.abs( rx - Math.round( rx / 250 ) * 250 ) < 0.6 || Math.abs( rz - Math.round( rz / 250 ) * 250 ) < 0.6; };
			const wearAlong = ( P, fl, yL ) => {

				if ( P.length < 2 ) return;
				const cum = [ 0 ];
				for ( let k = 1; k < P.length; k ++ ) cum.push( cum[ k - 1 ] + Math.hypot( P[ k ][ 0 ] - P[ k - 1 ][ 0 ], P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) );
				const len = cum[ cum.length - 1 ];
				if ( len < 20 ) return;
				const e0 = onEdge( P[ 0 ][ 0 ], P[ 0 ][ 1 ] ), e1 = onEdge( P[ P.length - 1 ][ 0 ], P[ P.length - 1 ][ 1 ] );
				const fade = d => Math.min( 1, ( e0 ? 1e9 : d ) / 15, ( e1 ? 1e9 : len - d ) / 15 );
				// samples every 8 m along the line (and at every corner of it): the film is soft, a finer step only cost build time
				const S = [];
				for ( let k = 0; k + 1 < P.length; k ++ ) {

					const a = P[ k ], b = P[ k + 1 ], l = cum[ k + 1 ] - cum[ k ];
					if ( l < 1e-4 ) continue;
					const m = Math.max( 1, Math.ceil( l / 8 ) ), tx = ( b[ 0 ] - a[ 0 ] ) / l, tz = ( b[ 1 ] - a[ 1 ] ) / l;
					for ( let q = S.length ? 1 : 0; q <= m; q ++ ) S.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * q / m, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * q / m, cum[ k ] + l * q / m, tz, - tx ] );

				}

				const Bw = B.wear, R = Bw.rep;
				for ( const side of [ 1, - 1 ] ) {

					if ( side > 0 && fl & 2 || side < 0 && fl & 4 ) continue; // kerb on that side: no lane there
					for ( const off of [ 0.95 ] ) {

						yL.reset();
						let pa = - 1, pb = - 1;
						for ( const [ x, z, d, nx, nz ] of S ) {

							const o0 = side * ( off - 0.42 ), o1 = side * ( off + 0.42 ), u = fade( d ) * R;
							const xa = x + nx * o0, za = z + nz * o0, xb = x + nx * o1, zb = z + nz * o1;
							// one height for both edges, read at the middle of the strip (0.84 m across: the camber is millimetres)
							const ym = yL( x + nx * side * off, z + nz * side * off ) + 0.0755;
							const a = Bw.vu( xa, ym, za, u, - R ), b = Bw.vu( xb, ym, zb, u, R );
							if ( pa >= 0 ) Bw.quad( pa, pb, b, a );
							pa = a; pb = b;

						}

					}

				}

			};
			// lines: a polyline with a dash pattern (period 0 = solid), walked along its length so the dashes of one line
			// carry on evenly from chunk to chunk; a double line is two thin ones
			for ( const L of PT.l ) {

				if ( tick() ) { yield; if ( ! c.alive ) return; }
				const hw = L[ 0 ] / 200, on = L[ 1 ] / 100, per = L[ 2 ] / 100, ph = L[ 3 ] / 100, pts = [];
				for ( let k = 5; k + 1 < L.length; k += 2 ) pts.push( [ L[ k ] / 100, L[ k + 1 ] / 100 ] );
				const yL = L[ 4 ] & 16 ? yAtD : L[ 4 ] & 32 ? yAtT : yAt;
				const put = P => { yL.reset(); if ( L[ 4 ] & 1 ) { B.mark.strip( P, - 0.11 - hw, - 0.11 + hw, 0.078, 1.5, yL ); yL.reset(); B.mark.strip( P, 0.11 - hw, 0.11 + hw, 0.078, 1.5, yL ); } else B.mark.strip( P, - hw, hw, 0.078, 1.5, yL ); };
				wearAlong( pts, L[ 4 ], yL );
				if ( ! per ) { put( pts ); continue; }
				let s = 0, cur = null;
				for ( let k = 0; k + 1 < pts.length; k ++ ) {

					const a = pts[ k ], b = pts[ k + 1 ], len = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
					if ( len < 1e-4 ) continue;
					const at = t => [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * t / len, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t / len ];
					let t = 0;
					while ( t < len - 1e-6 ) {

						const m = ( ( s + t + ph ) % per + per ) % per, isOn = m < on - 1e-6;
						const next = Math.min( len, t + ( isOn ? on - m : per - m ) );
						if ( isOn ) { if ( ! cur ) cur = [ at( t ) ]; cur.push( at( next ) ); if ( next < len - 1e-6 ) { put( cur ); cur = null; } }
						else if ( cur ) { put( cur ); cur = null; }
						t = next;

					}

					s += len;

				}

				if ( cur && cur.length > 1 ) put( cur );

			}

			for ( const R of PT.q ) poly( B.mark, R, 0.079 );
			// parking stalls: the lines between the stalls of every painted row, and the long line two rows share at their far ends
			for ( const R of c.park || [] ) {

				if ( ! ( R[ 7 ] & 1 ) ) continue;
				if ( tick() ) { yield; if ( ! c.alive ) return; }
				const x = R[ 0 ] / 100, z = R[ 1 ] / 100, px = R[ 2 ] / 100, pz = R[ 3 ] / 100, dx = R[ 4 ] / 100, dz = R[ 5 ] / 100, n = R[ 6 ];
				const dl = Math.hypot( dx, dz ) || 1, pl = Math.hypot( px, pz ) || 1;
				const bar = ( ax, az, bx, bz, hw ) => {

					const l = Math.hypot( bx - ax, bz - az ) || 1, nx = ( bz - az ) / l * hw, nz = - ( bx - ax ) / l * hw;
					yAt.reset();
					B.mark.quad( B.mark.v( ax + nx, az + nz, 0.079, yAt ), B.mark.v( bx + nx, bz + nz, 0.079, yAt ), B.mark.v( bx - nx, bz - nz, 0.079, yAt ), B.mark.v( ax - nx, az - nz, 0.079, yAt ) );

				};
				// a kerbside row: short ticks from the kerb; a stall row: full length lines
				for ( let k = 0; k <= n; k ++ ) bar( x + px * k, z + pz * k, x + px * k + dx, z + pz * k + dz, 0.05 );
				if ( R[ 7 ] & 4 ) bar( x + dx - px / pl * 0.05, z + dz - pz / pl * 0.05, x + dx + px * n + px / pl * 0.05, z + dz + pz * n + pz / pl * 0.05, 0.05 );
				if ( R[ 7 ] & 2 ) bar( x + dx, z + dz, x + dx + px * n, z + dz + pz * n, 0.05 ); // the lane-side line of a kerbside row

			}
			// lane arrows, in the middle of their lane: [ x, z, yaw x 1000, m ] (cm)
			const A = PT.a || [];
			for ( let k = 0; k + 3 < A.length; k += 4 ) {

				const x = A[ k ] / 100, z = A[ k + 1 ] / 100, yw = A[ k + 2 ] / 1000, ax = Math.sin( yw ), az = Math.cos( yw );
				for ( const pl of arrowShape( A[ k + 3 ] ) ) {

					yAt.reset();
					const id = pl.map( ( [ u, v ] ) => B.mark.v( x + ax * u + az * v, z + az * u - ax * v, 0.079, yAt ) );
					for ( let i = 1; i + 1 < id.length; i ++ ) B.mark.i.push( id[ 0 ], id[ i ], id[ i + 1 ] );

				}

			}

		}

		yield; if ( ! c.alive ) return;
		// ---- railways and tram lines: rails you can see and feel ----
		const rails = [];
		for ( const piece of d.r || [] ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const g = piece[ 0 ], street = piece[ 1 ], pts = [];
			for ( let k = 2; k + 1 < piece.length; k += 2 ) pts.push( [ piece[ k ], piece[ k + 1 ] ] );
			if ( pts.length < 2 ) continue;
			const hg = g / 2 + 0.036;
			if ( ! street ) {

				// ballast bed and sleepers
				B.gravel.strip( pts, - hg - 1.0, hg + 1.0, 0.085, 3 );
				for ( let k = 0; k + 1 < pts.length; k ++ ) fillSeg( pts[ k ][ 0 ], pts[ k ][ 1 ], pts[ k + 1 ][ 0 ], pts[ k + 1 ][ 1 ], hg + 1.0, 3 );
				for ( const r of runs( pts, ( x, z, sd ) => true, 0.65 ) ) for ( let k = 0; k + 1 < r.length; k ++ ) {

					const ax = r[ k + 1 ][ 0 ] - r[ k ][ 0 ], az = r[ k + 1 ][ 1 ] - r[ k ][ 1 ], l = Math.hypot( ax, az ) || 1;
					B.sleeper.rect( r[ k ][ 0 ], r[ k ][ 1 ], ax / l, az / l, 0.12, hg + 0.32, 0.12 );

				}

			}

			const top = street ? 0.085 : 0.2;
			const onDeck = street === 2 && LV[ 1 ] ? ( x, z ) => { const i = Math.floor( x - ox ), j = Math.floor( oz - z ); const v = i >= 0 && j >= 0 && i < N && j < N ? LV[ 1 ][ j * N + i ] : NaN; return v === v ? v : W.height( x, z ); } : null;
			for ( const sd of [ - 1, 1 ] ) B.rail.strip( pts, sd * hg - 0.036, sd * hg + 0.036, top, 2, onDeck );
			for ( let k = 0; k + 1 < pts.length; k ++ ) rails.push( pts[ k ][ 0 ], pts[ k ][ 1 ], pts[ k + 1 ][ 0 ], pts[ k + 1 ][ 1 ], hg, street );

		}

		if ( rails.length ) {

			// 8 m grid of rail segments for the bump under the wheels
			c.rails = rails;
			c.railGrid = new Map();
			for ( let q = 0; q < rails.length; q += 6 ) {

				const [ ax, az, bx, bz ] = rails.slice( q, q + 4 );
				for ( let gx = Math.floor( ( Math.min( ax, bx ) - 1 ) / 8 ); gx <= Math.floor( ( Math.max( ax, bx ) + 1 ) / 8 ); gx ++ ) for ( let gz = Math.floor( ( Math.min( az, bz ) - 1 ) / 8 ); gz <= Math.floor( ( Math.max( az, bz ) + 1 ) / 8 ); gz ++ ) {

					const k = gx + ',' + gz;
					if ( ! c.railGrid.has( k ) ) c.railGrid.set( k, [] );
					c.railGrid.get( k ).push( q );

				}

			}

		}

		yield; if ( ! c.alive ) return;
		const order = { parking: 1, walk: 1, iron: 5, gravel: 1, sand: 1, turf: 1, paving: 2, cobble: 2, asphalt: 3, wear: 4, kerb: 4, mark: 5, rail: 5, sleeper: 2, tunnel: 4, rwall: 4, pae: 4, verge: 2 };
		for ( const k in B ) {
			if ( tick() ) { yield; if ( ! c.alive ) return; sliceT = performance.now(); }

			const m = B[ k ].mesh( this.mats[ k ], order[ k ] );
			if ( m ) g.add( m );

		}

		yield; if ( ! c.alive ) return;
		this.buildProps( c, d.p || [], g, d.b || [] );
		yield; if ( ! c.alive ) return;
		for ( const _ of this.parked.fillSteps( c ) ) if ( tick() ) { yield; if ( ! c.alive ) return; }
		// rows of piers under the decks, where the map build found room for them between the roads below (d.pr: x, z,
		// direction of the row, half length, foot, underside of the deck, 1 = a wall pier): round columns under a cross beam
		const PR = d.pr || [];
		if ( PR.length ) {

			const cols = [], beams = [];
			for ( let k = 0; k < PR.length; k += 7 ) {

				const [ x, z, yaw, half, bot, top ] = PR.slice( k, k + 6 ), ux = Math.sin( yaw ), uz = Math.cos( yaw );
				const BEAM = 0.8, nc = Math.max( 2, Math.round( ( half * 2 - 1.4 ) / 4.2 ) + 1 );
				for ( let q = 0; q < nc; q ++ ) { const e = nc === 1 ? 0 : ( - half + 0.9 ) + ( half * 2 - 1.8 ) * q / ( nc - 1 ), px = x + ux * e, pz = z + uz * e; cols.push( px, pz, Math.min( bot, W.heightSmooth( px, pz ) - 0.3 ), top - BEAM ); } // down to the ground as drawn (beside a retaining wall it lies lower than the map build thought)
				beams.push( x, z, yaw, half + 0.35, top - BEAM, top );

			}

			const m = new THREE.Matrix4(), q = new THREE.Quaternion(), im = new THREE.InstancedMesh( COLUMN, this.mats.kerb, cols.length / 4 );
			for ( let k = 0; k < cols.length; k += 4 ) im.setMatrixAt( k / 4, m.compose( new THREE.Vector3( cols[ k ], ( cols[ k + 2 ] + cols[ k + 3 ] ) / 2, cols[ k + 1 ] ), q.identity(), new THREE.Vector3( 1, cols[ k + 3 ] - cols[ k + 2 ], 1 ) ) );
			const ib = new THREE.InstancedMesh( PIER, this.mats.kerb, beams.length / 6 );
			for ( let k = 0; k < beams.length; k += 6 ) { q.setFromAxisAngle( Y, beams[ k + 2 ] ); ib.setMatrixAt( k / 6, m.compose( new THREE.Vector3( beams[ k ], ( beams[ k + 4 ] + beams[ k + 5 ] ) / 2, beams[ k + 1 ] ), q, new THREE.Vector3( 1.25, beams[ k + 5 ] - beams[ k + 4 ], beams[ k + 3 ] * 2 ) ) ); }
			for ( const o of [ im, ib ] ) { o.computeBoundingSphere(); o.castShadow = true; o.receiveShadow = true; g.add( o ); }
			c.piers = PR;

		}

		yield; if ( ! c.alive ) return;
		this.buildWater( c, d.wt || [], ras, g );
		yield; if ( ! c.alive ) return;
		c.group = g;
		this.names.build( c );
		yield; if ( ! c.alive ) return;
		stagger( g ); // its buffers go to the graphics card a few meshes a frame (reveal.js)
		this.group.add( g );
		this.propLod( c );
		const wc = W.chunks.get( key );
		if ( wc ) W.cullTrees( wc );
		yield; if ( ! c.alive ) return;
		W.resinkGround( ox - 5, oz - N - 5, ox + N + 5, oz + 5 );

	}

	// Street furniture by distance (quality.js): a picket fence panel is 120 triangles a metre and there are thousands of
	// metres of them in a chunk (0.8 M triangles around the car, the biggest single item of a frame on a weak GPU).
	// Pickets are drawn within one chunk of the car (`fence` 1) or nowhere (0); further out, and on the low tiers, the panel
	// is a post and one board (24 triangles, same colours, same matrices). Chunks beyond `propRing` draw no furniture.
	propLod( one ) {

		if ( this.cx === undefined ) return;
		const M = models();
		for ( const c of one ? [ one ] : this.chunks.values() ) {

			if ( ! c.group ) continue;
			const ring = Math.max( Math.abs( c.kx - this.cx ), Math.abs( c.ky - this.cy ) );
			for ( const v of c.pviews || [] ) {

				const want = ring > this.propRing ? null : v.type === 9 ? ( this.fence && ring <= 1 ? 9 : 'fenceLow' ) : v.type;
				if ( v.want === want ) continue;
				v.want = want;
				if ( v.view ) { v.view.release(); v.view = null; }
				if ( want === null ) continue;
				if ( ! this.propPools ) { this.propPools = new Pools( this.group, 2000 ); this.propSetup = m => { m.userData.sh = 1; m.userData.pooled = 1; }; }
				const pool = this.propPools.get( 'p' + want, M[ want ][ 0 ], M.mat, v.ax, v.az, v.ay, { cap: 4096, setup: this.propSetup } );
				v.view = new View( pool, v.list.length );
				v.list.forEach( ( p, i ) => v.view.setMatrixAt( i, this.matrix( p, _pm ) ) );

			}

			// small things of the street (manhole covers, tram rails and sleepers) are a draw call each per chunk and a
			// fraction of a pixel beyond the first ring: chunks further out leave them out (8 Dec 2026). Not the kerb
			// material: the decks' edges and parapets are drawn with it and are seen from far away.
			const far = this.farHide || ( this.farHide = new Set( [ this.mats.iron, this.mats.rail, this.mats.sleeper, this.mats.wear ].filter( Boolean ) ) ); // + the soft wheel tracks (11 Dec 2026: transparent, sorted, a draw call a chunk, invisible far out)
			for ( const o of c.group.children ) {

				if ( o.isMesh && far.has( o.material ) ) { o.visible = ring <= 1; continue; }
				if ( o.userData.ad ) { o.visible = ring <= 1; continue; } // shelter adverts and bin stickers: the near chunks only
				const type = o.userData.prop;
				if ( type === undefined ) continue;
				o.visible = ring <= this.propRing;
				if ( type === 9 ) { const geo = M[ this.fence && ring <= 1 ? 9 : 'fenceLow' ][ 0 ]; if ( o.geometry !== geo ) o.geometry = geo; }

			}

		}

	}

	buildProps( c, P, g, B = [] ) {

		const M = models(), W = this.world;
		const byType = {};
		for ( let k = 0; k < P.length; k += 4 ) {

			const type = P[ k ];
			if ( ! M[ type ] ) continue;
			let x = P[ k + 1 ], z = P[ k + 2 ];
			const yaw = P[ k + 3 ];
			if ( type === 3 ) { x -= Math.sin( yaw ) * 1.4; z -= Math.cos( yaw ) * 1.4; } // shelter sits back from the kerb
			if ( this.clearAt && this.clearAt( x, z ) ) continue; // a place that lays its own ground (the Lauluväljak circuit)
			let y = W.height( x, z );
			// a lamp over water stands on the bridge deck (Pirita bridge's median lamps stood in the river)
			if ( type === 1 && W.heightRaw( x, z ) < - 0.35 ) { const d = W.ground( x, z, y + 20 ); if ( d > y + 1.5 ) y = d; }
			( byType[ type ] || ( byType[ type ] = [] ) ).push( { type, x, z, y, yaw, h: M[ type ][ 1 ], r: M[ type ][ 2 ], fallen: false } );

		}

		for ( let k = 0; k < B.length; k += 5 ) {

			const type = B[ k ], x = B[ k + 1 ], z = B[ k + 2 ];
			if ( this.clearAt && this.clearAt( x, z ) ) continue;
			( byType[ type ] || ( byType[ type ] = [] ) ).push( { type, x, z, y: W.height( x, z ), yaw: B[ k + 3 ], len: B[ k + 4 ], h: M[ type ][ 1 ], r: M[ type ][ 2 ], fallen: false } );

		}

		const m4 = new THREE.Matrix4();
		c.pviews = c.pviews || [];
		for ( const type in byType ) {

			const list = byType[ type ];
			// adverts on bus shelters and stickers on litter bins (src/ads.js), shown with their furniture
			if ( this.ads && ( + type === 3 || + type === 6 ) ) this.ads.furniture( this, c, + type, list, g );
			if ( + type !== 2 && this.poolProps ) {

				// pooled by 2 km block (pool.js): a kind of furniture is one draw call a block, not one a chunk. (1 km blocks, tried on
				// 8 Dec 2026 so the blocks behind the camera would be culled, were 57 draw calls instead of 21: the frame is bound by
				// the calls, not by these triangles.) Which pool
				// (or none, beyond propRing) is decided in propLod.
				let ax = 0, az = 0, ay = 0;
				for ( const p of list ) { ax += p.x; az += p.z; ay += p.y; }
				const v = { type: + type, list, ax: ax / list.length, az: az / list.length, ay: ay / list.length, want: undefined, view: null,
					setMatrixAt( k, m ) { if ( this.view ) this.view.setMatrixAt( k, m ); }, instanceMatrix: { needsUpdate: false } };
				list.forEach( ( p, i ) => { p.mesh = v; p.slot = i; p.chunk = c; p.fell = ( dx, dz ) => this.fell( p, dx, dz ); c.props.push( p ); } );
				c.pviews.push( v );
				continue;

			}

			const im = new THREE.InstancedMesh( M[ type ][ 0 ], M.mat, list.length );
			im.userData.sh = 1; // street furniture: no shadow casting (cheap shadow pass)
			im.userData.prop = + type;
			list.forEach( ( p, i ) => {

				p.mesh = im; p.slot = i; p.chunk = c;
				p.fell = ( dx, dz ) => this.fell( p, dx, dz );
				im.setMatrixAt( i, this.matrix( p, m4 ) );
				c.props.push( p );

			} );
							im.computeBoundingSphere();
				g.add( im );
				if ( + type === 1 && false ) {

					// (the game is set at noon now: street lamps are off, no glow)
					const gl = new THREE.InstancedMesh( GLOW, GLOW_MAT, list.length );
					gl.userData.sh = 1;
					list.forEach( ( p, i ) => { p.glow = gl; gl.setMatrixAt( i, this.matrix( p, m4 ) ); } );
					gl.computeBoundingSphere();
					g.add( gl );

				}

				if ( + type === 2 ) {

				const sig = list.concat( this.buildArms( c, list, g ) );
				c.signals = sig;
				c.lenses = LENS.map( ( [ y ] ) => {

					const lm = new THREE.InstancedMesh( M.lens, M.lensMat, sig.length );
					lm.userData.y = y; lm.userData.prop = 2;
					sig.forEach( ( p, i ) => lm.setMatrixAt( i, this.lensMatrix( p, y, m4 ) ) );
					lm.computeBoundingSphere();
					g.add( lm );
					return lm;

				} );
				this.colorSignals( c );

			}

		}

	}

	// Mast arms over the big roads (as on Tallinn's main streets): a light at the kerb of a road 9 m or wider
	// gets a taller pole with an arm reaching over its lanes and a second head hanging above them.
	// Returns the hanging heads, which join the chunk's signals (same phase as their pole).
	buildArms( c, list, g ) {

		const W = ( c.data && c.data.w ) || [], M = models(), heads = [], arms = [];
		for ( const p of list ) {

			let best = null;
			for ( const [ kind, width, , oneway, bridge, , , flat ] of W ) {

				if ( kind > 2 || bridge || width < 9 ) continue;
				for ( let k = 0; k + 2 < flat.length; k += 2 ) {

					const ax = flat[ k ], az = flat[ k + 1 ], dx = flat[ k + 2 ] - ax, dz = flat[ k + 3 ] - az, l2 = dx * dx + dz * dz || 1;
					const t = Math.max( 0, Math.min( 1, ( ( p.x - ax ) * dx + ( p.z - az ) * dz ) / l2 ) );
					const px = ax + dx * t, pz = az + dz * t, d = Math.hypot( p.x - px, p.z - pz );
					if ( d < width / 2 + 5 && ( ! best || d < best.d ) ) best = { d, px, pz, width, oneway };

				}

			}

			// at the kerb, not on an island in the middle of the road
			if ( ! best || best.d < best.width / 2 - 1 || best.d < 2 ) continue;
			const ux = ( best.px - p.x ) / best.d, uz = ( best.pz - p.z ) / best.d;
			const L = Math.max( 4, Math.min( 11, best.oneway ? best.d + best.width / 2 - 2 : best.d - 0.8 ) );
			// one arm per approach
			if ( arms.some( a => Math.hypot( a.x - p.x, a.z - p.z ) < 14 && a.ux * ux + a.uz * uz > 0.7 ) ) continue;
			arms.push( { x: p.x, z: p.z, y: p.y, ux, uz, L } );
			p.h = 6; p.armI = arms.length - 1;
			for ( const f of L > 8 ? [ 0.45, 0.85 ] : [ 0.75 ] ) heads.push( { type: 2, head: true, of: p, x: p.x + ux * L * f, z: p.z + uz * L * f, y: p.y + 2.0, yaw: p.yaw, fallen: false } );

		}

		if ( ! arms.length ) return heads;
		const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
		const mast = new THREE.InstancedMesh( M.mast, M.mat, arms.length ), arm = new THREE.InstancedMesh( M.arm, M.mat, arms.length );
		arms.forEach( ( a, i ) => {

			mast.setMatrixAt( i, m4.compose( v.set( a.x, a.y, a.z ), q.identity(), ONE ) );
			arm.setMatrixAt( i, m4.compose( v.set( a.x, a.y + 5.9, a.z ), q.setFromAxisAngle( Y, Math.atan2( - a.uz, a.ux ) ), sc.set( a.L, 1, 1 ) ) );

		} );
		const hm = new THREE.InstancedMesh( M.head, M.mat, heads.length );
		heads.forEach( ( h, i ) => hm.setMatrixAt( i, this.matrix( h, m4 ) ) );
		for ( const im of [ mast, arm, hm ] ) { im.userData.sh = 1; im.userData.prop = 2; im.computeBoundingSphere(); g.add( im ); }
		c.armMeshes = { mast, arm, hm, heads };
		return heads;

	}

	matrix( p, m ) {

		const q = new THREE.Quaternion().setFromAxisAngle( Y, p.yaw );
		if ( p.fall ) q.premultiply( new THREE.Quaternion().setFromAxisAngle( p.fall.axis, p.fall.angle ) );
		return m.compose( new THREE.Vector3( p.x, p.y, p.z ), q, p.len ? SC.set( p.len * 1.02, 1, 1 ) : ONE );

	}

	lensMatrix( p, y, m ) {

		return this.matrix( p, m ).multiply( new THREE.Matrix4().makeTranslation( 0, y, LENS_Z ) );

	}

	// north-south and east-west approaches take turns: 10 s green, 3 s amber, then red
	colorSignals( c ) {

		if ( ! c.lenses ) return;
		const col = new THREE.Color();
		c.signals.forEach( ( p, i ) => {

			const grp = ( ( ( p.yaw % Math.PI ) + Math.PI ) % Math.PI ) < Math.PI / 4 || ( ( ( p.yaw % Math.PI ) + Math.PI ) % Math.PI ) > Math.PI * 0.75 ? 0 : 1;
			const t = ( this.t + grp * 13 ) % 26;
			const state = p.fallen ? - 1 : t < 10 ? 2 : t < 13 ? 1 : 0;
			LENS.forEach( ( [ , hex ], k ) => {

				col.setHex( hex );
				if ( k !== state ) col.multiplyScalar( DIM );
				c.lenses[ k ].setColorAt( i, col );

			} );

		} );
		for ( const l of c.lenses ) l.instanceColor.needsUpdate = true;

	}

	fell( p, dx, dz ) {

		if ( p.fallen ) return;
		p.fallen = true;
		p.fall = { axis: new THREE.Vector3( dz, 0, - dx ).normalize(), angle: 0, v: 0 };
		if ( p.armI !== undefined && p.chunk && p.chunk.armMeshes ) {

			// the mast, its arm and the heads hanging from it come down with the pole (they disappear; the pole falls)
			const A = p.chunk.armMeshes, zero = new THREE.Matrix4().makeScale( 0, 0, 0 );
			A.mast.setMatrixAt( p.armI, zero ); A.arm.setMatrixAt( p.armI, zero );
			A.heads.forEach( ( h, i ) => { if ( h.of === p ) { A.hm.setMatrixAt( i, zero ); h.fallen = true; } } );
			for ( const m of [ A.mast, A.arm, A.hm ] ) m.instanceMatrix.needsUpdate = true;

		}

		if ( p.glow ) { p.glow.setMatrixAt( p.slot, new THREE.Matrix4().makeScale( 0, 0, 0 ) ); p.glow.instanceMatrix.needsUpdate = true; }
		this.falling.push( p );
		if ( this.onPropFall ) this.onPropFall( p );

	}

	// ---- water: the sea (low terrain) and the lakes, ponds and rivers of OpenStreetMap ----
	buildWater( c, polys, ras, g ) {

		const N = 250, W = this.world, ox = c.e0 - ORIGIN_E, oz = - ( c.n0 - ORIGIN_N );
		const water = new Uint8Array( N * N ), levels = [];
		// sea: where the terrain model has no land (it is filled with -0.4 m there)
		let sea = false;
		// coarse first (a 5 m lattice): only the blocks with a low corner get the metre by metre look
		const CN = N / 5 + 1, low = new Uint8Array( CN * CN );
		for ( let j = 0; j < CN; j ++ ) for ( let i = 0; i < CN; i ++ ) if ( W.heightRaw( ox + i * 5, oz - j * 5 ) < 0.6 ) low[ j * CN + i ] = 1;
		for ( let bj = 0; bj < CN - 1; bj ++ ) for ( let bi = 0; bi < CN - 1; bi ++ ) {

			if ( ! ( low[ bj * CN + bi ] || low[ bj * CN + bi + 1 ] || low[ ( bj + 1 ) * CN + bi ] || low[ ( bj + 1 ) * CN + bi + 1 ] ) ) continue;
			for ( let j = bj * 5; j < bj * 5 + 5; j ++ ) for ( let i = bi * 5; i < bi * 5 + 5; i ++ ) if ( W.heightRaw( ox + i + 0.5, oz - j - 0.5 ) < - 0.2 ) { water[ j * N + i ] = 1; sea = true; }

		}

		// harbour zones: the orthophoto's quay edges win over the terrain model (world.js loadHarbour)
		const hb = W.harbourBits( c.key || ( Math.round( ( c.e0 - this.world.manifest.gridE ) / this.world.manifest.chunk ) + '_' + Math.round( ( c.n0 - this.world.manifest.gridN ) / this.world.manifest.chunk ) ) );
		if ( hb ) {

			const off = Math.ceil( N * N / 8 ); // each bit plane is padded to whole bytes
			for ( let k = 0; k < N * N; k ++ ) {

				if ( ! ( hb[ off + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) ) continue;
				const wet = hb[ k >> 3 ] & ( 128 >> ( k & 7 ) );
				water[ k ] = wet ? 1 : 0;
				if ( wet ) sea = true;

			}

		}

		if ( sea ) levels.push( SEA_LEVEL );
		for ( const [ level, ...rings ] of polys ) {

			let li = levels.indexOf( level );
			if ( li < 0 ) { if ( levels.length >= 254 ) continue; levels.push( level ); li = levels.length - 1; }
			const R = rings.map( f => { const P = []; for ( let k = 0; k + 1 < f.length; k += 2 ) P.push( [ f[ k ] - ox, oz - f[ k + 1 ] ] ); return P; } );
			let i0 = N, i1 = 0, j0 = N, j1 = 0;
			for ( const P of R ) for ( const [ a, b ] of P ) { i0 = Math.min( i0, a ); i1 = Math.max( i1, a ); j0 = Math.min( j0, b ); j1 = Math.max( j1, b ); }
			for ( let j = Math.max( 0, Math.floor( j0 ) ); j <= Math.min( N - 1, Math.ceil( j1 ) ); j ++ ) {

				const py = j + 0.5;
				for ( let i = Math.max( 0, Math.floor( i0 ) ); i <= Math.min( N - 1, Math.ceil( i1 ) ); i ++ ) {

					const px = i + 0.5;
					let inside = false;
					for ( const P of R ) for ( let a = 0, b = P.length - 1; a < P.length; b = a ++ ) {

						if ( ( P[ a ][ 1 ] > py ) !== ( P[ b ][ 1 ] > py ) && px < ( P[ b ][ 0 ] - P[ a ][ 0 ] ) * ( py - P[ a ][ 1 ] ) / ( P[ b ][ 1 ] - P[ a ][ 1 ] ) + P[ a ][ 0 ] ) inside = ! inside;

					}

					if ( inside ) water[ j * N + i ] = li + 1;

				}

			}

		}

		if ( ! levels.length ) return;
		// streets and paths stay dry (bridge decks are drawn over the water). In a harbour zone the photo wins: the base map's
		// yards and quays reach over berths where ferries lie, and those cells are water, not street (a deck still carries the car)
		if ( hb ) { const off = Math.ceil( N * N / 8 ); for ( let k = 0; k < N * N; k ++ ) if ( ras[ k ] && ( hb[ off + ( k >> 3 ) ] & ( 128 >> ( k & 7 ) ) ) && ( hb[ k >> 3 ] & ( 128 >> ( k & 7 ) ) ) ) ras[ k ] = 0; }
		for ( let k = 0; k < N * N; k ++ ) if ( ras[ k ] ) water[ k ] = 0;
		c.water = water; c.levels = levels;
		levels.forEach( ( level, li ) => {

			const data = new Uint8Array( N * N * 4 );
			let any = false;
			for ( let k = 0; k < N * N; k ++ ) if ( water[ k ] === li + 1 ) { data[ k * 4 + 1 ] = 255; any = true; }
			if ( ! any ) return;
			const mask = new THREE.DataTexture( data, N, N );
			mask.magFilter = THREE.LinearFilter; mask.minFilter = THREE.LinearFilter; mask.needsUpdate = true;
			const m = new THREE.Mesh( WATER_GEO, waterMaterial( mask, this.time, this.env ) );
			m.position.set( ox + N / 2, level, oz - N / 2 );
			m.renderOrder = 7;
			m.userData.sh = 1;
			m.userData.water = true;
			g.add( m );

		} );

	}

	waterLevel( x, z ) {

		const r = this.rasterAt( x, z );
		const v = r && r[ 0 ].water ? r[ 0 ].water[ r[ 1 ] ] : 0;
		if ( v ) return r[ 0 ].levels[ v - 1 ];
		const hw = this.world.harbourWater( x, z );
		if ( hw !== null ) return hw ? SEA_LEVEL - 0.14 : null;
		// the open sea has no raster of its own: the terrain marks it (-0.6 m)
		return this.world.heightRaw( x, z ) < - 0.35 ? SEA_LEVEL - 0.14 : null;

	}

	// height of a rail head under (x, z): a short rounded ridge, so the car bumps over tram and train tracks
	railBump( x, z ) {

		const man = this.world.manifest;
		if ( ! man ) return 0;
		const E = x + ORIGIN_E, Nn = - z + ORIGIN_N;
		const c = this.chunks.get( Math.floor( ( E - man.gridE ) / man.chunk ) + '_' + Math.floor( ( Nn - man.gridN ) / man.chunk ) );
		if ( ! c || ! c.railGrid ) return 0;
		const L = c.railGrid.get( Math.floor( x / 8 ) + ',' + Math.floor( z / 8 ) );
		if ( ! L ) return 0;
		const R = c.rails;
		let h = 0;
		for ( const q of L ) {

			const ax = R[ q ], az = R[ q + 1 ], dx = R[ q + 2 ] - ax, dz = R[ q + 3 ] - az, l2 = dx * dx + dz * dz;
			if ( l2 < 1e-6 ) continue;
			const t = ( ( x - ax ) * dx + ( z - az ) * dz ) / l2;
			if ( t < - 0.02 || t > 1.02 ) continue;
			const d = Math.abs( ( ( x - ax ) * dz - ( z - az ) * dx ) / Math.sqrt( l2 ) );
			const dd = Math.abs( d - R[ q + 4 ] );
			if ( dd < 0.14 ) h = Math.max( h, ( R[ q + 5 ] ? 0.022 : 0.05 ) * 0.5 * ( 1 + Math.cos( Math.PI * dd / 0.14 ) ) );

		}

		return h;

	}

	// chunk under (x, z) and the position inside it (metres east / north); the last chunk is remembered
	at( x, z ) {

		const man = this.world.manifest;
		if ( ! man ) return null;
		const fe = x + ORIGIN_E - man.gridE, fn = - z + ORIGIN_N - man.gridN;
		const cx = Math.floor( fe / 250 ), cy = Math.floor( fn / 250 );
		let c = this._lc;
		if ( ! c || c.kx !== cx || c.ky !== cy || ! c.alive ) { c = this.chunks.get( cx + '_' + cy ); if ( c && c.surf ) this._lc = c; }
		if ( ! c || ! c.surf || ! c.shaped ) {

			const own = c && c.surf ? c : null;
			// A point exactly on the west or south edge of a chunk that is not there yet belongs just as well to the chunk
			// it borders: while that one is built, its surfaces' edge corners must get its own shaped ground, not the raw
			// terrain (in the Laagna cutting they stood up to 3 m over the floor as asphalt heaps at x = 3250).
			// (shaped: its ground adjustment is worked out, not only its rasters)
			const ex = fe - cx * 250 < 0.02, ey = fn - cy * 250 < 0.02;
			if ( ex || ey ) for ( const [ dx, dy ] of [ [ ex ? 1 : 0, 0 ], [ 0, ey ? 1 : 0 ], [ ex ? 1 : 0, ey ? 1 : 0 ] ] ) {

				if ( ! dx && ! dy ) continue;
				const n = this.chunks.get( ( cx - dx ) + '_' + ( cy - dy ) );
				if ( n && n.surf && n.shaped ) { this._fx = dx ? 249.999 : fe - cx * 250; this._fy = dy ? 249.999 : fn - cy * 250; return n; }

			}

			if ( ! own ) return null;
			c = own;

		}

		this._fx = fe - cx * 250; this._fy = fn - cy * 250;
		return c;

	}

	rasterAt( x, z ) {

		const c = this.at( x, z );
		if ( ! c ) return null;
		const i = Math.min( 249, Math.floor( this._fx ) ), j = Math.min( 249, Math.floor( this._fy ) );
		return [ c, j * 250 + i ];

	}

	// bilinear sample of a height raster (cell centres at +0.5 m); cells without a value are left out
	sample( V, fx, fy ) {

		const gx = fx - 0.5, gy = fy - 0.5;
		const i0 = Math.max( 0, Math.min( 248, Math.floor( gx ) ) ), j0 = Math.max( 0, Math.min( 248, Math.floor( gy ) ) );
		const ax = Math.max( 0, Math.min( 1, gx - i0 ) ), ay = Math.max( 0, Math.min( 1, gy - j0 ) );
		const k = j0 * 250 + i0;
		const a = V[ k ], b = V[ k + 1 ], c = V[ k + 250 ], d = V[ k + 251 ];
		if ( a === a && b === b && c === c && d === d ) return ( a * ( 1 - ax ) + b * ax ) * ( 1 - ay ) + ( c * ( 1 - ax ) + d * ax ) * ay;
		// at the edge of a road: the nearest cell that has a value
		const n = V[ Math.min( 249, Math.floor( fy ) ) * 250 + Math.min( 249, Math.floor( fx ) ) ];
		if ( n === n ) return n;
		let s = 0, w = 0;
		if ( a === a ) { const q = ( 1 - ax ) * ( 1 - ay ); s += a * q; w += q; }
		if ( b === b ) { const q = ax * ( 1 - ay ); s += b * q; w += q; }
		if ( c === c ) { const q = ( 1 - ax ) * ay; s += c * q; w += q; }
		if ( d === d ) { const q = ax * ay; s += d * q; w += q; }
		return w > 0.25 ? s / w : NaN;

	}

	surface( x, z ) {

		const c = this.at( x, z );
		return c ? c.surf[ Math.min( 249, Math.floor( this._fy ) ) * 250 + Math.min( 249, Math.floor( this._fx ) ) ] : 0;

	}

	// a raised pavement or traffic island under (x, z)
	raised( x, z ) {

		const c = this.at( x, z );
		return c && c.up ? c.up[ Math.min( 249, Math.floor( this._fy ) ) * 250 + Math.min( 249, Math.floor( this._fx ) ) ] === 1 : false;

	}

	surfaceIn( c, x, z ) {

		const i = Math.floor( x + ORIGIN_E - c.e0 ), j = Math.floor( - z + ORIGIN_N - c.n0 );
		return i < 0 || j < 0 || i > 249 || j > 249 ? 0 : c.surf[ j * 250 + i ];

	}

	// how much the ground is raised or cut to meet the streets
	adjAt( x, z ) {

		const c = this.at( x, z );
		if ( ! c || ! c.adj ) return 0;
		return c.tw ? sampleW( c.tw, c.adj, this._fx, this._fy ) + edgeFix( c.tw, this._fx, this._fy ) : this.sample( c.adj, this._fx, this._fy );

	}

	// the same for the picture: beside a retaining wall the ground mesh lies at the wall's foot (c.vadj). Things drawn on
	// the ground (areas, paths: cut = true) lie in a cutting on its floor, where the ground mesh is cut away.
	visAdjAt( x, z, cut = false ) {

		const c = this.at( x, z );
		if ( ! c ) return 0;
		let A = c.vadj || c.adj;
		if ( cut && c.corr ) { const i = Math.max( 0, Math.min( 249, Math.floor( this._fx ) ) ), j = Math.max( 0, Math.min( 249, Math.floor( this._fy ) ) ); if ( c.corr[ j * 250 + i ] === 2 ) A = c.adj; }
		return A ? c.tw ? sampleW( c.tw, A, this._fx, this._fy ) + edgeFix( c.tw, this._fx, this._fy ) : this.sample( A, this._fx, this._fy ) : 0;

	}

	// the deck's height where a deck is the only street (on the slab, no street on the ground there), else NaN: things set
	// out along a road (guard rails, posts) stand on the deck, not on the ground under it (a bridge made longer than the
	// map's, scripts/bridges/extend-decks.py)
	deckOnly( x, z ) {

		if ( ! this.extSlabs || ! this.extSlabs.some( P => inPoly( P, x, z ) ) ) return NaN;
		const c = this.at( x, z );
		if ( ! c || ! c.deck ) return NaN;
		const i = Math.max( 0, Math.min( 249, Math.floor( this._fx ) ) ), j = Math.max( 0, Math.min( 249, Math.floor( this._fy ) ) ), k = j * 250 + i;
		const v = c.deck[ k ], r = c.roadY ? c.roadY[ k ] : NaN;
		return v === v && r !== r ? v : NaN;

	}

	// height of the driving surface under yRef: bridge deck, tunnel floor or street; null off the roads
	driveY( x, z, yRef ) {

		const c = this.at( x, z );
		if ( ! c ) return null;
		const fx = this._fx, fy = this._fy;
		if ( c.deck ) {

			const v = this.sample( c.deck, fx, fy );
			// a deck counts only for a car near its level: under a viaduct the street below is the ground
			if ( v === v && ( yRef === undefined || yRef > v - 1.5 ) ) return v + 0.065;

		}

		if ( c.tun ) {

			const v = this.sample( c.tun, fx, fy );
			if ( v === v && yRef !== undefined && yRef < v + 4.2 ) return v + 0.065;

		}

		if ( c.roadY ) {

			const v = this.sample( c.roadY, fx, fy );
			if ( v === v ) return v + 0.065 + this.railBump( x, z );

		}

		return null;

	}

	deckY( x, z, yRef ) {

		const c = this.at( x, z );
		if ( ! c || ! c.deck ) return null;
		const v = this.sample( c.deck, this._fx, this._fy );
		return v === v && ( yRef === undefined || yRef > v - 1.5 ) ? v : null;

	}

	// lowest thing overhead at (x, z) for something at height y: tunnel ceiling or the underside of a deck
	ceiling( x, z, y ) {

		const c = this.at( x, z );
		if ( ! c ) return Infinity;
		let top = Infinity;
		if ( c.tun ) { const v = this.sample( c.tun, this._fx, this._fy ); if ( v === v && y < v + 5 && y > v - 2 ) top = v + 5; }
		if ( c.deck ) { const v = this.sample( c.deck, this._fx, this._fy ); if ( v === v && y < v - 1.6 ) top = Math.min( top, v - 0.9 ); }
		return top;

	}

	// parapets of bridges and walls of tunnels: how far a ball of radius 0.62 at p is through one (0 = clear);
	// n gets the direction that pushes it back
	barrier( p, n ) {

		const c = this.at( p.x, p.z );
		if ( ! c ) return 0;
		let best = 0;
		// rows of piers under a deck: a slab 1 m thick along the row
		if ( c.piers ) for ( let k = 0, P = c.piers; k < P.length; k += 7 ) {

			if ( p.y < P[ k + 4 ] || p.y > P[ k + 5 ] + 0.8 ) continue;
			const ux = Math.sin( P[ k + 2 ] ), uz = Math.cos( P[ k + 2 ] ), dx = p.x - P[ k ], dz = p.z - P[ k + 1 ];
			const al = dx * ux + dz * uz, ac = dx * uz - dz * ux, ea = Math.abs( al ) - P[ k + 3 ] - 0.1, ec = Math.abs( ac ) - 0.5;
			if ( ea > 0.62 || ec > 0.62 ) continue;
			// out through the nearer face (the long sides, or round the end of the row)
			if ( ea > ec ) { const pen = 0.62 - ea; if ( pen > best ) { best = pen; const sg = Math.sign( al ) || 1; n.set( ux * sg, 0, uz * sg ); } }
			else { const pen = 0.62 - ec; if ( pen > best ) { best = pen; const sg = Math.sign( ac ) || 1; n.set( uz * sg, 0, - ux * sg ); } }

		}

		// retaining walls: a slab 0.4 m thick from foot to top
		if ( c.rwb ) for ( let k = 0, R = c.rwb; k < R.length; k += 6 ) {

			if ( p.y < R[ k + 4 ] - 0.6 || p.y > R[ k + 5 ] + 0.3 ) continue;
			const ax = R[ k ], az = R[ k + 1 ], dx = R[ k + 2 ] - ax, dz = R[ k + 3 ] - az, l2 = dx * dx + dz * dz;
			if ( l2 < 0.01 ) continue;
			const t = ( ( p.x - ax ) * dx + ( p.z - az ) * dz ) / l2;
			if ( t < - 0.02 || t > 1.02 ) continue;
			const l = Math.sqrt( l2 ), sx = dz / l, sz = - dx / l, dl = ( p.x - ax ) * sx + ( p.z - az ) * sz;
			const pen = 0.62 + 0.2 - Math.abs( dl );
			if ( pen <= best ) continue;
			best = pen; const sg = Math.sign( dl ) || 1; n.set( sx * sg, 0, sz * sg );

		}

		if ( ! c.walls ) return best;
		const Wl = c.walls;
		for ( let k = 0; k < Wl.length; k += 8 ) {

			const ax = Wl[ k ], az = Wl[ k + 1 ], dx = Wl[ k + 3 ] - ax, dz = Wl[ k + 4 ] - az, l2 = dx * dx + dz * dz;
			if ( l2 < 0.01 ) continue;
			const t = ( ( p.x - ax ) * dx + ( p.z - az ) * dz ) / l2;
			if ( t < 0 || t > 1 ) continue;
			const y = Wl[ k + 2 ] + ( Wl[ k + 5 ] - Wl[ k + 2 ] ) * t;
			if ( p.y < y - 0.6 || p.y > y + ( Wl[ k + 7 ] === 2 ? 5 : 2.2 ) ) continue;
			const l = Math.sqrt( l2 ), sx = dz / l, sz = - dx / l; // unit normal to the segment
			const dl = ( p.x - ax ) * sx + ( p.z - az ) * sz, hw = Wl[ k + 6 ];
			const pen = Math.abs( dl ) + 0.62 - ( hw + 0.25 );
			if ( pen <= best || Math.abs( dl ) > hw + 1.2 ) continue;
			// no wall where another deck or tunnel joins on that side
			const sg = Math.sign( dl ) || 1, qx = ax + dx * t + sx * sg * ( hw + 1.3 ), qz = az + dz * t + sz * sg * ( hw + 1.3 );
			const o = this.at( qx, qz ), V = o && ( Wl[ k + 7 ] === 2 ? o.tun : o.deck );
			if ( V ) { const v = this.sample( V, this._fx, this._fy ); if ( v === v && Math.abs( v - y ) < 1.5 ) continue; }
			best = pen; n.set( - sx * sg, 0, - sz * sg );

		}

		return best;

	}

	near( x, z, r, out ) {

		const [ cx, cy ] = this.world.chunkOf( x, z );
		for ( let dy = - 1; dy <= 1; dy ++ ) for ( let dx = - 1; dx <= 1; dx ++ ) {

			const c = this.chunks.get( ( cx + dx ) + '_' + ( cy + dy ) );
			if ( ! c || ! c.props ) continue;
			// by an 8 m grid (world.js cellGrid), made again when the chunk's list of props has grown
			if ( c.pgridN !== c.props.length ) { const P = c.props; c.pgrid = cellGrid( P.length, i => P[ i ].x, i => P[ i ].z ); c.pgridN = P.length; }
			const G = c.pgrid;
			for ( let gz = Math.floor( ( z - r ) / CELL ); gz <= Math.floor( ( z + r ) / CELL ); gz ++ ) for ( let gx = Math.floor( ( x - r ) / CELL ); gx <= Math.floor( ( x + r ) / CELL ); gx ++ ) {

				const L = G.get( gx * 131072 + gz );
				if ( L ) for ( const i of L ) {

					const p = c.props[ i ];
					if ( p.fallen ) continue;
					const ddx = p.x - x, ddz = p.z - z;
					if ( ddx * ddx + ddz * ddz < r * r ) out.push( p );

				}

			}

		}

	}

	// How badly the streets are missing where the car is going (11 Dec 2026, Martin on his phone at 215 km/h on Mustamäe tee:
	// grey placeholder ground, no streets, no paint). 2 = the chunk under the car (or 70 m round it) is not built yet,
	// 1 = one the car reaches within 3 s, 0 = all there. main.js gives the loading a slice in the frame by it, whatever the
	// frame costs: a dropped frame is better than driving on grey. A chunk that stays missing for 20 s stops counting (one
	// that cannot be built must not keep the slice open for ever).
	missing( x, z, vx, vz ) {

		if ( ! this.has || ! this.world.manifest ) return 0;
		const now = performance.now(), seen = this._miss || ( this._miss = new Map() );
		let worst = 0;
		const test = ( px, pz, lvl ) => {

			const [ cx, cy ] = this.world.chunkOf( px, pz ), key = cx + '_' + cy;
			if ( ! this.has.has( key ) ) return;
			const c = this.chunks.get( key );
			if ( c && c.group ) return;
			let t0 = seen.get( key );
			if ( t0 === undefined ) { t0 = now; seen.set( key, now ); if ( seen.size > 200 ) seen.clear(); }
			if ( now - t0 < 20000 ) worst = Math.max( worst, lvl );

		};
		test( x, z, 2 );
		for ( const [ ox, oz ] of [ [ 70, 0 ], [ - 70, 0 ], [ 0, 70 ], [ 0, - 70 ] ] ) test( x + ox, z + oz, 2 );
		for ( const s of [ 1, 2, 3 ] ) test( x + vx * s, z + vz * s, s === 1 ? 2 : 1 );
		return worst;

	}

	// build street chunks until `until` (performance.now() ms): one chunk at a time, in steps. Called from animate with the
	// frame's slice (`budget`, none while driving) and between the frames (idle.js) with the time left before the next one.
	work( until ) {

		while ( performance.now() < until ) {

			if ( ! this.job ) {

				if ( ! this.queue || ! this.queue.length ) return;
				// the nearest waiting chunk first (the queue filled in the order the terrain tiles came in, so at speed a
				// chunk behind the car could be built before the one it was driving onto)
				let bi = 0;
				if ( this.queue.length > 1 && this.cx !== undefined ) {

					let bd = Infinity;
					this.queue.forEach( ( q, i ) => { const d = ( q.kx - this.cx ) ** 2 + ( q.ky - this.cy ) ** 2; if ( d < bd ) { bd = d; bi = i; } } );

				}
				const c = this.queue.splice( bi, 1 )[ 0 ];
				if ( c.alive && ! c.group ) this.job = this.buildSteps( c, c.data );
				continue;

			}

			this.deadline = until; // the builder's loops hand the time back at this moment
			if ( this.job.next().done ) this.job = null;

		}

	}

	animate( dt ) {

		if ( this.propPools ) { this.propPools.flush(); if ( ( this._sw = ( this._sw || 0 ) + dt ) > 5 ) { this._sw = 0; this.propPools.sweep(); } }


		const budget = dt === 0 ? 1e9 : this.budget === undefined ? 3.5 : this.budget;
		if ( budget > 0 ) this.work( performance.now() + budget );

		this.world.sinkStep( dt === 0 );

		this.t += dt;
		this.time.value += dt;
		const m = new THREE.Matrix4();
		for ( let k = this.falling.length - 1; k >= 0; k -- ) {

			const p = this.falling[ k ], f = p.fall;
			f.v += ( 2 + Math.sin( f.angle ) * 12 ) * dt;
			f.angle = Math.min( Math.PI / 2 - 0.04, f.angle + f.v * dt );
			p.mesh.setMatrixAt( p.slot, this.matrix( p, m ) );
			p.mesh.instanceMatrix.needsUpdate = true;
			if ( p.ad ) { p.ad.mesh.setMatrixAt( p.ad.slot, this.matrix( p, m ) ); p.ad.mesh.instanceMatrix.needsUpdate = true; }
			if ( p.type === 2 ) {

				const c = p.chunk;
				if ( c && c.lenses ) for ( const l of c.lenses ) { l.setMatrixAt( p.slot, this.lensMatrix( p, l.userData.y, m ) ); l.instanceMatrix.needsUpdate = true; }

			}

			if ( f.angle >= Math.PI / 2 - 0.04 ) this.falling.splice( k, 1 );

		}

		this.sigT = ( this.sigT || 0 ) - dt;
		if ( this.sigT <= 0 ) {

			this.sigT = 0.25;
			for ( const c of this.chunks.values() ) this.colorSignals( c );

		}

	}

	unload( key, c ) {

		c.alive = false;
		this.parked.drop( c );
		this.names.drop( c );
		this.chunks.delete( key );
		if ( c.group ) {

			this.group.remove( c.group );
			this.world.defer( () => c.group.traverse( o => {

				if ( o.userData.water ) { o.material.alphaMap.dispose(); o.material.dispose(); return; }
				if ( o.isMesh && ! o.isInstancedMesh ) o.geometry.dispose();
				if ( o.isInstancedMesh ) o.dispose();

			} ) );

		}

		this.falling = this.falling.filter( p => ! c.props.includes( p ) );
		for ( const v of c.pviews || [] ) if ( v.view ) { v.view.release(); v.view = null; }
		c.pviews = [];
		if ( this._lc === c ) this._lc = null;
		if ( c.mask ) { this.world.setMask( key, null ); c.mask.dispose(); }
		if ( c.wallMat ) this.world.disposeLater( c.wallMat );
		if ( c.gcTex ) { this.world.setGroundClass( key, null ); c.gcTex.dispose(); }
		if ( c.adj || c.roadY ) this.world.resinkGround( c.e0 - ORIGIN_E - 5, - ( c.n0 - ORIGIN_N ) - 255, c.e0 - ORIGIN_E + 255, - ( c.n0 - ORIGIN_N ) + 5 );

	}

}

const Y = new THREE.Vector3( 0, 1, 0 ), ONE = new THREE.Vector3( 1, 1, 1 ), SC = new THREE.Vector3(), _pm = new THREE.Matrix4();
