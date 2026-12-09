import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { stagger } from './reveal.js';
import { buildFlags } from './flags.js';
import { PROFILE, inrunY, hillY, hillD, sOfD, slopeAt } from './skijump-profile.js';

// Nõmme (Mustamäe) ski jump, the K50 / HS60 hill on Vana-Mustamäe tänav 16 (Martin, 9 Dec 2026: "build the Nõmme ski jump in full
// detail and a jump challenge on it"). Everything where it really is: the inrun, its tower and the take-off are read off the 1 m
// lidar surface model (Maa- ja Ruumiamet sheet 583538: the start 94.6 m above sea level, 31 degrees, the edge at 62.3 m), the
// landing hill is the real Mustamäe slope from the 1 m lidar terrain (src/skijump-profile.js), the axis and the green landing
// matting from the 10 cm orthophoto of 2023. Game x = E - 542000, z = 6589000 - N.
//   - the start deck under the white roof of the start hut, the inrun with its parapets and the stair beside it, the steel tower
//     and the trestle under the inrun, the take-off table and its edge
//   - the landing hill in green matting with a white line every 5 m, the K-point (50 m) red and HS (60 m) blue, distance boards
//     on both sides, the side nets, the judges' tower, light masts, the scoreboard and flags at the outrun
//   - an orange pillar of light at the outrun: stop in it and the car is put on the start deck (modes.js startSkiJump)
// The car drives on our ground (hooks on world.ground / surface; world.plane lets the wheels take their ground points against the
// 31 degree inrun, world.airUp eases a car in the air parallel to the hill under it, as a jumper lands). The world's ground is
// masked over the hill and the hill drawn with the ground's own material, so its edges run on into the forest floor.

// the axis: s along it from the back of the tower (E 538045, N 6583536), towards N 37.6 E; v to the right of it
const OX = - 3955, OZ = 5464, UX = 0.60971, UZ = - 0.79262, LX = 0.79262, LZ = 0.60971;
const { EDGE, GATE, BACK } = { EDGE: PROFILE.edge, GATE: PROFILE.gate, BACK: PROFILE.back };
const DW = 2.4, DECK = 2.7; // the lane's half width between the parapets, the deck's half width
const HW = 12, BL = 22, S_END = 250, MAT_END = 182; // the matting's half width, where the hill blends into the forest floor
const PIL_S = 196, PIL_V = 17; // the pillar: at the outrun, right of the axis
const NEAR = 900, SHOW = 1800;
const LINES = []; for ( let d = 5; d <= 110; d += 5 ) LINES.push( d );
const K_POINT = 50, HS = 60;
// the three concrete pylons under the inrun, read off the photos against the lidar's inrun (s centre, length along, width across):
// the tower under the start deck (~33 m), the second a third of the way down (~19 m), a short pier (~6 m) before the base
const PIERS = [ { s: - 3.2, l: 5.6, w: 4.6 }, { s: 26, l: 4.4, w: 4.2 }, { s: 50, l: 3.6, w: 4.0 } ];

export const sv = ( x, z ) => { const dx = x - OX, dz = z - OZ; return [ dx * UX + dz * UZ, dx * LX + dz * LZ ]; };
export const at = ( s, v ) => [ OX + UX * s + LX * v, OZ + UZ * s + LZ * v ];
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );

// the box everything lives in (a quick test before any maths)
const BB = ( () => { let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9; for ( const [ s, v ] of [ [ BACK - 6, - 40 ], [ BACK - 6, 40 ], [ S_END + 4, - 40 ], [ S_END + 4, 40 ] ] ) { const [ x, z ] = at( s, v ); x0 = Math.min( x0, x ); x1 = Math.max( x1, x ); z0 = Math.min( z0, z ); z1 = Math.max( z1, z ); } return [ x0, z0, x1, z1 ]; } )();
const inBB = ( x, z ) => x > BB[ 0 ] && x < BB[ 2 ] && z > BB[ 1 ] && z < BB[ 3 ];
const CX = ( BB[ 0 ] + BB[ 2 ] ) / 2, CZ = ( BB[ 1 ] + BB[ 3 ] ) / 2;

const onDeck = ( s, v ) => s >= BACK && s <= EDGE && Math.abs( v ) <= DECK;
const onHill = ( s, v ) => s > EDGE && s <= S_END && Math.abs( v ) <= BL;
// how far the hill gives way to the world's ground: 0 on the matting, 1 at its outer edge, at the far end and beside the table
function blendOf( s, v ) {

	const a = Math.abs( v );
	let k = a <= HW ? 0 : smooth( ( a - HW ) / ( BL - HW ) );
	if ( a > DECK ) k = Math.max( k, 1 - smooth( ( s - EDGE ) / 8 ) );
	if ( s > S_END - 15 ) k = Math.max( k, smooth( ( s - S_END + 15 ) / 15 ) );
	return k;

}

// the map's own blocks of the old jump (the lidar buildings of the tower and the inrun) go: ours stands there
// (a convex prism in the passage format, src/passages.js; world.js cuts them out of the buildings and their photo walls)
export const CUTS = [ [ 'P', 1000, ...[ [ BACK - 3, - 6 ], [ EDGE + 1.5, - 6 ], [ EDGE + 1.5, 6 ], [ BACK - 3, 6 ] ].flatMap( ( [ s, v ] ) => at( s, v ) ).map( n => + n.toFixed( 2 ) ) ] ];

// trees and street furniture: none on the hill, the outrun and in the tower
export function clearAt( x, z ) {

	if ( ! inBB( x, z ) ) return false;
	const [ s, v ] = sv( x, z );
	if ( s >= EDGE - 10 && s <= S_END && Math.abs( v ) <= BL + 3 ) return true;
	if ( s >= BACK - 5 && s <= EDGE && Math.abs( v ) <= 7 ) return true;
	if ( Math.hypot( s - PIL_S, v - PIL_V ) < 9 ) return true;
	return false;

}

// the map's own surfaces (base map paths) are not drawn on the hill: it lays its own
export function ownAt( x, z ) { if ( ! inBB( x, z ) ) return false; const [ s, v ] = sv( x, z ); return onHill( s, v ) && blendOf( s, v ) < 0.98; }

// ---------- textures ----------
function canvasTex( w, h, draw, repeat = true ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c );
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	return t;

}
const noise = ( x, w, h, n, a, light = true ) => { for ( let i = 0; i < n; i ++ ) { x.fillStyle = `rgba(${ light ? '255,255,255' : '0,0,0' },${ Math.random() * a })`; x.fillRect( Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2 ); } };
// the landing hill's summer matting: rows of green plastic brushes down the fall line (one tile = 2 x 2 m)
const mattingTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#2f6a35'; x.fillRect( 0, 0, w, h );
	for ( let i = 0; i < w; i += 4 ) { x.fillStyle = i % 8 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.06)'; x.fillRect( i, 0, 2, h ); }
	for ( let j = 0; j < h; j += 64 ) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect( 0, j, w, 2 ); } // the mats' joints
	noise( x, w, h, 5000, 0.08 ); noise( x, w, h, 4000, 0.12, false );

} );
// the inrun's track: pale ceramic with the two grooved tracks down it (1 tile = lane width x 4 m)
const trackTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#c9ccc9'; x.fillRect( 0, 0, w, h );
	for ( const c of [ 0.31, 0.69 ] ) { x.fillStyle = '#8f9593'; x.fillRect( w * c - 14, 0, 28, h ); for ( let k = - 10; k <= 10; k += 5 ) { x.fillStyle = 'rgba(40,44,46,0.55)'; x.fillRect( w * c + k - 1, 0, 2, h ); } }
	x.fillStyle = '#e9ece9'; x.fillRect( 0, 0, 10, h ); x.fillRect( w - 10, 0, 10, h );
	for ( let j = 0; j < h; j += 32 ) { x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect( 0, j, w, 1 ); }
	noise( x, w, h, 3000, 0.08, false );

} );
const concreteTex = () => canvasTex( 256, 256, ( x, w, h ) => { x.fillStyle = '#b4b3ad'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 6000, 0.1, false ); noise( x, w, h, 3000, 0.08 ); for ( let j = 0; j < h; j += 64 ) { x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect( 0, j, w, 2 ); } } );
// the pylons: weathered warm grey concrete, board-formed in 1.2 m lifts, rain streaks, a recessed vertical groove (4 x 8 m tile)
const pylonTex = () => canvasTex( 256, 512, ( x, w, h ) => {

	x.fillStyle = '#cfc8bc'; x.fillRect( 0, 0, w, h );
	for ( let j = 0; j < h; j += 77 ) { x.fillStyle = 'rgba(0,0,0,0.16)'; x.fillRect( 0, j, w, 2 ); x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect( 0, j + 2, w, 3 ); }
	for ( let i = 0; i < 60; i ++ ) { const sx = Math.random() * w, sw = 2 + Math.random() * 10, sl = 40 + Math.random() * 300; const g = x.createLinearGradient( 0, 0, 0, sl ); g.addColorStop( 0, 'rgba(40,32,26,0.22)' ); g.addColorStop( 1, 'rgba(40,32,26,0)' ); x.fillStyle = g; x.fillRect( sx, Math.random() * h * 0.3, sw, sl ); }
	x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect( w * 0.47, 0, w * 0.06, h ); x.fillStyle = 'rgba(255,255,255,0.08)'; x.fillRect( w * 0.53, 0, 3, h );
	noise( x, w, h, 9000, 0.1, false ); noise( x, w, h, 5000, 0.08 );

} );
// the base under the take-off: white-washed concrete covered in graffiti (one 6 m tile)
const graffitiTex = () => canvasTex( 512, 256, ( x, w, h ) => {

	x.fillStyle = '#d7d3c8'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 6000, 0.1, false );
	const cols = [ '#e8b91c', '#e0452e', '#2f86d6', '#2fb35a', '#f1f1f1', '#9b4bd1', '#111111' ];
	for ( let k = 0; k < 9; k ++ ) {

		x.save(); x.translate( Math.random() * w, h * 0.35 + Math.random() * h * 0.5 ); x.rotate( ( Math.random() - 0.5 ) * 0.25 );
		x.font = `bold ${ 34 + Math.random() * 46 }px Arial Black, Arial`; x.lineWidth = 5; x.strokeStyle = '#151515';
		const word = [ 'NMM', 'K50', 'TLN', 'ZEK', 'OMG', 'R4D', 'SKI', 'AKS', 'VIBE' ][ k ];
		x.strokeText( word, 0, 0 ); x.fillStyle = cols[ k % cols.length ]; x.fillText( word, 0, 0 ); x.restore();

	}
	x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect( 0, h - 14, w, 14 );

} );
// the side nets: green mesh on a white top rope (alpha)
const netTex = () => canvasTex( 128, 128, ( x, w, h ) => {

	x.clearRect( 0, 0, w, h );
	x.strokeStyle = 'rgba(46,110,58,0.95)'; x.lineWidth = 2;
	for ( let i = - h; i < w + h; i += 12 ) { x.beginPath(); x.moveTo( i, 0 ); x.lineTo( i + h, h ); x.stroke(); x.beginPath(); x.moveTo( i, h ); x.lineTo( i + h, 0 ); x.stroke(); }
	x.fillStyle = '#e8eae6'; x.fillRect( 0, 0, w, 10 ); x.fillStyle = '#2f6a35'; x.fillRect( 0, h - 6, w, 6 );

} );
// the distance numbers (one atlas: 10..110), black on white boards
const NUMS = [ 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110 ];
const numTex = () => canvasTex( 1024, 256, ( x, w, h ) => {

	x.fillStyle = '#fff'; x.fillRect( 0, 0, w, h );
	x.textAlign = 'center'; x.textBaseline = 'middle';
	NUMS.forEach( ( n, i ) => {

		const cx = ( i % 4 + 0.5 ) * w / 4, cy = ( Math.floor( i / 4 ) + 0.5 ) * h / 3;
		x.fillStyle = n === K_POINT ? '#d22a22' : n === HS ? '#1f4fb4' : '#151515';
		x.font = 'bold 64px Arial'; x.fillText( String( n ), cx, cy + 4 );

	} );

}, false );
const numUV = n => { const i = NUMS.indexOf( n ); return [ ( i % 4 ) / 4, 1 - ( Math.floor( i / 4 ) + 1 ) / 3, ( i % 4 + 1 ) / 4, 1 - Math.floor( i / 4 ) / 3 ]; };
// painted numbers on the hill (white on the matting, transparent around), read from a car flying down
const paintNumTex = () => canvasTex( 1024, 256, ( x, w, h ) => {

	x.clearRect( 0, 0, w, h );
	x.textAlign = 'center'; x.textBaseline = 'middle';
	NUMS.forEach( ( n, i ) => {

		const cx = ( i % 4 + 0.5 ) * w / 4, cy = ( Math.floor( i / 4 ) + 0.5 ) * h / 3;
		x.fillStyle = n === K_POINT ? '#ff4a3a' : n === HS ? '#4a86ff' : '#f2f2ee';
		x.font = 'bold 76px Arial'; x.fillText( String( n ), cx, cy + 4 );

	} );

}, false );
// the board at the outrun: the last jump and the record
function boardCanvas() { const c = document.createElement( 'canvas' ); c.width = 512; c.height = 256; return c; }
function drawBoard( c, last, best, name ) {

	const x = c.getContext( '2d' ), w = c.width, h = c.height;
	x.fillStyle = '#0d1014'; x.fillRect( 0, 0, w, h );
	x.fillStyle = '#ff7a1a'; x.fillRect( 0, 0, w, 8 );
	x.fillStyle = '#e8eaee'; x.font = 'bold 30px Arial'; x.textAlign = 'left'; x.textBaseline = 'top';
	x.fillText( 'NÕMME  K50 · HS60', 22, 22 );
	x.fillStyle = '#ffd34d'; x.font = 'bold 92px Arial'; x.fillText( last ? last.toFixed( 1 ) + ' m' : '--.- m', 22, 70 );
	x.fillStyle = '#9aa4b0'; x.font = 'bold 26px Arial';
	x.fillText( name ? name.slice( 0, 30 ) : '', 22, 176 );
	x.fillText( best ? 'REKORD ' + best.toFixed( 1 ) + ' m' : '', 22, 212 );

}

// ---------- geometry ----------
class Geo {

	constructor() { this.p = []; this.c = []; this.u = []; }
	tri( a, b, c, col, uv ) { this.p.push( ...a, ...b, ...c ); for ( let k = 0; k < 3; k ++ ) this.c.push( col.r, col.g, col.b ); this.u.push( ...( uv || [ 0, 0, 0, 0, 0, 0 ] ) ); }
	quad( a, b, c, d, col, uv ) { this.tri( a, b, c, col, uv && [ ...uv[ 0 ], ...uv[ 1 ], ...uv[ 2 ] ] ); this.tri( a, c, d, col, uv && [ ...uv[ 0 ], ...uv[ 2 ], ...uv[ 3 ] ] ); }
	// a box between two points ( x, y, z ) with a square section w x h (h up when the bar lies, else w across)
	bar( a, b, w, col ) {

		const d = new THREE.Vector3( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ], b[ 2 ] - a[ 2 ] ), L = d.length();
		if ( L < 1e-3 ) return;
		d.divideScalar( L );
		const up = Math.abs( d.y ) > 0.9 ? new THREE.Vector3( 1, 0, 0 ) : new THREE.Vector3( 0, 1, 0 );
		const p = new THREE.Vector3().crossVectors( d, up ).normalize().multiplyScalar( w / 2 ), q = new THREE.Vector3().crossVectors( p, d ).normalize().multiplyScalar( w / 2 );
		const A = new THREE.Vector3( ...a ), B = new THREE.Vector3( ...b ), c = [];
		for ( const [ i, j ] of [ [ - 1, - 1 ], [ 1, - 1 ], [ 1, 1 ], [ - 1, 1 ] ] ) c.push( A.clone().addScaledVector( p, i ).addScaledVector( q, j ) );
		for ( const [ i, j ] of [ [ - 1, - 1 ], [ 1, - 1 ], [ 1, 1 ], [ - 1, 1 ] ] ) c.push( B.clone().addScaledVector( p, i ).addScaledVector( q, j ) );
		const V = c.map( v => v.toArray() );
		for ( let k = 0; k < 4; k ++ ) { const k2 = ( k + 1 ) % 4; this.quad( V[ k ], V[ k2 ], V[ k2 + 4 ], V[ k + 4 ], col ); }
		this.quad( V[ 3 ], V[ 2 ], V[ 1 ], V[ 0 ], col ); this.quad( V[ 4 ], V[ 5 ], V[ 6 ], V[ 7 ], col );

	}
	// an upright box on the axis frame: centre ( s, v ), l along the axis, w across, from y0 to y1
	box( s, v, l, w, y0, y1, col ) {

		const c = [];
		for ( const y of [ y0, y1 ] ) for ( const [ a, b ] of [ [ - 1, - 1 ], [ 1, - 1 ], [ 1, 1 ], [ - 1, 1 ] ] ) { const [ x, z ] = at( s + a * l / 2, v + b * w / 2 ); c.push( [ x, y, z ] ); }
		for ( let k = 0; k < 4; k ++ ) { const k2 = ( k + 1 ) % 4; this.quad( c[ k ], c[ k + 4 ], c[ k2 + 4 ], c[ k2 ], col, [ [ 0, 0 ], [ 0, 1 ], [ 1, 1 ], [ 1, 0 ] ] ); }
		this.quad( c[ 4 ], c[ 7 ], c[ 6 ], c[ 5 ], col ); this.quad( c[ 0 ], c[ 1 ], c[ 2 ], c[ 3 ], col );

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
const GREEN = C( 0x23452e ), TRUSS = C( 0x3f7d5c ), PALE = C( 0xc9d0ca ), WHITE = C( 0xf1f2ee ), STEEL = C( 0xaeb4b8 ), DARK = C( 0x2b2f33 ), CONC = C( 0xc4c2bb ), YELLOW = C( 0xf2c230 ), RED = C( 0xd22a22 ), WOOD = C( 0x9a7448 ), GLASSC = C( 0x7fa7c2 );
const idle = () => new Promise( r => setTimeout( r, 0 ) );

export class SkiJump {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group(); this.group.visible = false;
		scene.add( this.group );
		this.state = 0;
		this.light = 'off';
		this.hook();

	}

	// near the place but not built yet: a trip there waits for it
	pending( x, z ) { return this.state !== 2 && Math.hypot( x - CX, z - CZ ) < 400; }

	update( dt, x, z ) {

		const d = Math.hypot( x - CX, z - CZ );
		if ( this.state === 0 && d < NEAR ) { this.state = 1; this.build().catch( e => { console.warn( 'skijump', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW;

	}

	// where the car waits on the start deck, facing down the inrun
	start() { const [ x, z ] = at( GATE, 0 ); return { x, z, yaw: Math.atan2( UX, UZ ) }; }
	get pillar() { const [ x, z ] = at( PIL_S, PIL_V ); return { x, z }; }
	// a take-off point on the table (the jump's last ground contact before the edge)
	fromTable( x, z ) { if ( ! inBB( x, z ) ) return false; const [ s, v ] = sv( x, z ); return s > EDGE - 14 && s < EDGE + 2.5 && Math.abs( v ) < DECK + 0.5; }
	// the jump's length: along the hill from the edge to where the car came down, to half a metre down, as in ski jumping
	distance( x, z ) { const [ s ] = sv( x, z ); return Math.floor( hillD( s ) * 2 ) / 2; }
	onInrun( x, z ) { if ( ! inBB( x, z ) ) return false; const [ s, v ] = sv( x, z ); return onDeck( s, v ); }
	// the start light on the hut: 'red' while the car is held, 'green' on the go, 'off'
	setLight( k ) {

		if ( k === this.light || ! this.lamps ) return;
		this.light = k;
		this.lamps.red.color.setHex( k === 'red' ? 0xff2a1a : 0x3a1210 );
		this.lamps.green.color.setHex( k === 'green' ? 0x2aff6a : 0x0f3018 );

	}
	// the scoreboard at the outrun
	show( last, best, name ) { this.last = last; this.best = best; this.who = name; if ( this.board ) { drawBoard( this.board.image, last, best, name ); this.board.needsUpdate = true; } }

	// ---------- the physics: ground, surface, solids, the ground plane of a steep ramp, the attitude in the air ----------
	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), closest = W.closest.bind( W ), raycast = W.raycast.bind( W );
		this.base = ( x, z ) => ground( x, z, W.height( x, z ) + 3 );
		const hillAt = ( x, z, s, v, yRef ) => {

			const h = hillY( s ), k = blendOf( s, v );
			return k > 0 ? h + ( ground( x, z, yRef ) - h ) * k : h;

		};
		this.groundAt = ( x, z, yRef ) => {

			const [ s, v ] = sv( x, z );
			if ( onDeck( s, v ) ) return inrunY( s );
			if ( onHill( s, v ) ) return hillAt( x, z, s, v, yRef );
			return null;

		};
		W.ground = ( x, z, yRef ) => {

			if ( inBB( x, z ) ) { const y = me.groundAt( x, z, yRef ); if ( y !== null ) return y; }
			return ground( x, z, yRef );

		};
		W.surface = ( x, z ) => {

			if ( inBB( x, z ) ) { const [ s, v ] = sv( x, z ); if ( onDeck( s, v ) || ( s > EDGE && s <= MAT_END && Math.abs( v ) <= HW ) ) return 1; }
			return surface( x, z );

		};
		// the slope the wheels take their ground points against (jolt-vehicle.js tyreGround): the inrun and the matting
		W.plane = ( x, z ) => {

			if ( ! inBB( x, z ) ) return null;
			const [ s, v ] = sv( x, z );
			if ( ! ( onDeck( s, v ) && s <= EDGE - 1 ) && ! ( s >= EDGE + 1.5 && s < S_END - 15 && Math.abs( v ) < HW ) ) return null;
			const k = slopeAt( s );
			if ( k === null ) return null;
			const P = me._pl || ( me._pl = [ 0, 0 ] ); P[ 0 ] = k * UX; P[ 1 ] = k * UZ;
			return P;

		};
		// in the air over the hill the car is eased parallel to the slope a little ahead of it, not level (drive.js)
		const AU = new THREE.Vector3();
		W.airUp = ( x, z ) => {

			if ( ! inBB( x, z ) ) return null;
			const [ s, v ] = sv( x, z );
			if ( s < EDGE - 3 || s > 215 || Math.abs( v ) > 30 ) return null;
			const k = slopeAt( Math.max( s + 6, EDGE + 2 ) ) || 0;
			AU.set( - k * UX, 1, - k * UZ ).normalize(); AU.k = 3;
			return AU;

		};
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

	// the world's ground is not drawn on the hill (1 m cells, Malls keeps the masks): ours is laid there
	maskCells() {

		const out = [];
		for ( let x = Math.floor( BB[ 0 ] ); x < BB[ 2 ]; x ++ ) for ( let z = Math.floor( BB[ 1 ] ); z < BB[ 3 ]; z ++ ) {

			const [ s, v ] = sv( x + 0.5, z + 0.5 );
			if ( s > EDGE + 0.6 && s < S_END - 1.2 && Math.abs( v ) < BL - 1.2 ) out.push( [ x + 0.5, z + 0.5 ] );

		}

		return out;

	}

	add( geo, mat, cast = true ) {

		const m = new THREE.Mesh( geo, mat );
		m.receiveShadow = true; m.castShadow = cast;
		this.group.add( m );
		return m;

	}

	async build() {

		const W = this.world;
		// the terrain and the street chunks (their ground classes) under the whole place first
		const keys = new Set();
		for ( let x = BB[ 0 ]; x <= BB[ 2 ] + 50; x += 75 ) for ( let z = BB[ 1 ]; z <= BB[ 3 ] + 50; z += 75 ) keys.add( W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		const need = [ [ 0, 0 ], [ 60, 0 ], [ 120, - 15 ], [ 120, 15 ], [ 180, 0 ], [ 240, 0 ] ].map( ( [ s, v ] ) => at( s, v ) );
		for ( let t = 0; t < 240 && ! ( W.roads && need.every( ( [ x, z ] ) => W.roads.rasterAt( x, z ) ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		this.mats = {
			vc: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide } ),
			steel: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide } ),
			conc: new THREE.MeshStandardMaterial( { map: concreteTex(), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide } ),
			track: new THREE.MeshStandardMaterial( { map: trackTex(), roughness: 0.6, metalness: 0.05 } ),
			pylon: new THREE.MeshLambertMaterial( { map: pylonTex(), vertexColors: true, emissive: 0x2a2724 } ),
			graffiti: new THREE.MeshStandardMaterial( { map: graffitiTex(), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide } ),
			mat: new THREE.MeshStandardMaterial( { map: mattingTex(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ),
			paint: new THREE.MeshBasicMaterial( { vertexColors: true, polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 4 } ),
			paintNum: new THREE.MeshLambertMaterial( { map: paintNumTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 5, polygonOffsetUnits: - 5 } ),
			num: new THREE.MeshLambertMaterial( { map: numTex(), side: THREE.DoubleSide } ),
			net: new THREE.MeshLambertMaterial( { map: netTex(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide } ),
			glass: new THREE.MeshStandardMaterial( { color: 0x6a9cc4, roughness: 0.08, metalness: 0.45, emissive: 0x16324a, transparent: true, opacity: 0.55, side: THREE.DoubleSide } ),
		};
		this.solid = new Geo();
		this.buildGround(); await idle();
		this.buildMatting(); await idle();
		this.buildInrun(); await idle();
		this.buildTower(); this.buildTruss(); await idle();
		this.buildStair(); await idle();
		this.buildHut(); await idle();
		this.buildSides(); await idle();
		this.buildOutrun(); await idle();
		const g = this.solid.build( false );
		this.bvh = new MeshBVH( g ); g.boundsTree = this.bvh;
		g.computeBoundingBox(); this.box = g.boundingBox;
		this.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );
		stagger( this.group );
		this.state = 2;

	}

	// ---------- the hill's ground: a 1 m grid on our heights, drawn with the world's own ground material per chunk ----------
	buildGround() {

		const W = this.world, m = W.manifest, byKey = new Map();
		const keyOf = ( x, z ) => { const E = x + 542000, N = 6589000 - z; return Math.floor( ( E - m.gridE ) / m.chunk ) + '_' + Math.floor( ( N - m.gridN ) / m.chunk ); };
		const S0 = Math.ceil( EDGE ), NS = S_END - S0, NV = BL * 2;
		const P = new Float32Array( ( NS + 1 ) * ( NV + 1 ) * 3 );
		for ( let i = 0; i <= NS; i ++ ) for ( let j = 0; j <= NV; j ++ ) {

			const s = S0 + i, v = j - BL, [ x, z ] = at( s, v ), k = ( i * ( NV + 1 ) + j ) * 3;
			P[ k ] = x; P[ k + 1 ] = this.groundAt( x, z, this.world.height( x, z ) + 3 ) ?? this.base( x, z ); P[ k + 2 ] = z;

		}

		const vid = ( i, j ) => i * ( NV + 1 ) + j;
		for ( let i = 0; i < NS; i ++ ) for ( let j = 0; j < NV; j ++ ) {

			const x = P[ vid( i, j ) * 3 ] + ( UX + LX ) * 0.5, z = P[ vid( i, j ) * 3 + 2 ] + ( UZ + LZ ) * 0.5, key = keyOf( x, z );
			let I = byKey.get( key ); if ( ! I ) byKey.set( key, I = [] );
			const a = vid( i, j ), b = vid( i + 1, j ), c = vid( i + 1, j + 1 ), d = vid( i, j + 1 );
			I.push( a, d, c, a, c, b );

		}

		for ( const [ key, I ] of byKey ) {

			const g = new THREE.BufferGeometry();
			g.setAttribute( 'position', new THREE.BufferAttribute( P, 3 ) );
			g.setIndex( I ); g.computeVertexNormals();
			this.add( g, W.groundMat( key ), false );

		}

	}

	// ---------- the landing hill: green matting, the distance lines, K and HS, the painted numbers ----------
	buildMatting() {

		const P = [], U = [], I = [];
		const S0 = EDGE, NS = Math.round( ( MAT_END - EDGE ) ), NV = 12;
		for ( let i = 0; i <= NS; i ++ ) for ( let j = 0; j <= NV; j ++ ) {

			const s = S0 + i * ( MAT_END - EDGE ) / NS, v = - HW + j * HW * 2 / NV, [ x, z ] = at( s, v );
			P.push( x, hillY( s ) + 0.03, z ); U.push( v / 2, hillD( s ) / 2 );

		}

		for ( let i = 0; i < NS; i ++ ) for ( let j = 0; j < NV; j ++ ) { const a = i * ( NV + 1 ) + j, b = a + NV + 1; I.push( a, a + 1, b + 1, a, b + 1, b ); }
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) );
		g.setIndex( I ); g.computeVertexNormals();
		this.add( g, this.mats.mat, false );
		// lines across the hill: white every 5 m (wider every 10), the K-point red, HS blue; painted numbers every 10 m
		const L = new Geo(), NP = [], NU = [], NI = [];
		const strip = ( s, half, col, vw = HW ) => {

			for ( const [ v0, v1 ] of [ [ - vw, vw ] ] ) {

				const a = at( s - half, v0 ), b = at( s + half, v0 ), c = at( s + half, v1 ), d = at( s - half, v1 );
				L.quad( [ a[ 0 ], hillY( s - half ) + 0.06, a[ 1 ] ], [ d[ 0 ], hillY( s - half ) + 0.06, d[ 1 ] ], [ c[ 0 ], hillY( s + half ) + 0.06, c[ 1 ] ], [ b[ 0 ], hillY( s + half ) + 0.06, b[ 1 ] ], col );

			}

		};
		this.lines = [];
		for ( const d of LINES ) {

			const s = sOfD( d );
			if ( s > MAT_END - 0.5 ) break;
			this.lines.push( [ d, s ] );
			if ( d === K_POINT ) strip( s, 0.32, RED ); else if ( d === HS ) strip( s, 0.32, C( 0x1f4fb4 ) ); else strip( s, d % 10 ? 0.07 : 0.12, WHITE );
			if ( d % 10 === 0 ) for ( const v0 of [ - 7.5, 7.5 ] ) {

				// a 2.4 x 1.2 m number lying on the hill, its top towards the outrun (read by a car coming down)
				const s0 = s + 0.5, s1 = s + 1.9, [ u0, v0_, u1, v1_ ] = numUV( d ), base = NP.length / 3;
				for ( const [ ss, vv, uu, tv ] of [ [ s0, v0 - 1.4, u0, v0_ ], [ s0, v0 + 1.4, u1, v0_ ], [ s1, v0 + 1.4, u1, v1_ ], [ s1, v0 - 1.4, u0, v1_ ] ] ) { const [ x, z ] = at( ss, vv ); NP.push( x, hillY( ss ) + 0.07, z ); NU.push( uu, tv ); }
				NI.push( base, base + 1, base + 2, base, base + 2, base + 3 );

			}

		}

		this.add( L.build(), this.mats.paint, false );
		const ng = new THREE.BufferGeometry();
		ng.setAttribute( 'position', new THREE.Float32BufferAttribute( NP, 3 ) );
		ng.setAttribute( 'uv', new THREE.Float32BufferAttribute( NU, 2 ) );
		ng.setIndex( NI ); ng.computeVertexNormals();
		const nm = this.add( ng, this.mats.paintNum, false ); nm.renderOrder = 6;

	}

	// ---------- the inrun: the deck (track on top, green fascia, the underside), the parapets, the table's edge ----------
	buildInrun() {

		const T = [], TU = [], TI = [], G = new Geo(), S = this.solid, CG = new Geo(), GF = new Geo();
		const ss = []; for ( let s = BACK; s < EDGE; s += 0.5 ) ss.push( s ); ss.push( EDGE );
		for ( const s of ss ) for ( const v of [ - DW, DW ] ) { const [ x, z ] = at( s, v ); T.push( x, inrunY( s ) + 0.02, z ); TU.push( v < 0 ? 0 : 1, s / 4 ); }
		for ( let i = 0; i < ss.length - 1; i ++ ) { const a = i * 2; TI.push( a, a + 3, a + 2, a, a + 1, a + 3 ); }
		const tg = new THREE.BufferGeometry();
		tg.setAttribute( 'position', new THREE.Float32BufferAttribute( T, 3 ) );
		tg.setAttribute( 'uv', new THREE.Float32BufferAttribute( TU, 2 ) );
		tg.setIndex( TI ); tg.computeVertexNormals();
		this.add( tg, this.mats.track, false );
		const P = ( s, v, dy = 0 ) => { const [ x, z ] = at( s, v ); return [ x, inrunY( s ) + dy, z ]; };
		// the base under the take-off: the concrete block from the last pier to the edge, its walls covered in graffiti
		const BASE0 = PIERS[ 2 ].s + PIERS[ 2 ].l / 2;
		for ( let i = 0; i < ss.length - 1; i ++ ) {

			const s0 = ss[ i ], s1 = ss[ i + 1 ];
			for ( const sg of [ - 1, 1 ] ) {

				const vi = sg * DW, vo = sg * DECK;
				// the lane's edge: a steel kerb plate on the deck and the green box edge of the girder; the railing is drawn in
				// buildTruss. The car meets a solid face 1.05 m high (the railing's height), as before.
				const kp = [ P( s0, vi ), P( s1, vi ), P( s1, vi, 0.22 ), P( s0, vi, 0.22 ) ];
				if ( sg > 0 ) G.quad( kp[ 0 ], kp[ 3 ], kp[ 2 ], kp[ 1 ], GREEN ); else G.quad( kp[ 0 ], kp[ 1 ], kp[ 2 ], kp[ 3 ], GREEN );
				G.quad( P( s0, vi, 0.22 ), P( s1, vi, 0.22 ), P( s1, vo, 0.22 ), P( s0, vo, 0.22 ), GREEN );
				const qo = [ P( s0, vo, - 0.6 ), P( s1, vo, - 0.6 ), P( s1, vo, 0.22 ), P( s0, vo, 0.22 ) ];
				if ( sg > 0 ) G.quad( qo[ 0 ], qo[ 1 ], qo[ 2 ], qo[ 3 ], GREEN ); else G.quad( qo[ 0 ], qo[ 3 ], qo[ 2 ], qo[ 1 ], GREEN );
				S.quad( P( s0, vi ), P( s1, vi ), P( s1, vi, 1.05 ), P( s0, vi, 1.05 ), GREEN );
				if ( s0 >= BASE0 - 0.01 ) {

					const [ xa, za ] = at( s0, vo ), [ xb, zb ] = at( s1, vo );
					const ga = this.base( xa, za ) - 0.4, gb = this.base( xb, zb ) - 0.4;
					const w = [ [ xa, ga, za ], [ xb, gb, zb ], P( s1, vo, - 0.6 ), P( s0, vo, - 0.6 ) ];
					const uv = [ [ s0 / 6, ga / 6 ], [ s1 / 6, gb / 6 ], [ s1 / 6, w[ 2 ][ 1 ] / 6 ], [ s0 / 6, w[ 3 ][ 1 ] / 6 ] ];
					if ( sg > 0 ) GF.quad( w[ 0 ], w[ 1 ], w[ 2 ], w[ 3 ], WHITE, uv ); else GF.quad( w[ 1 ], w[ 0 ], w[ 3 ], w[ 2 ], WHITE, [ uv[ 1 ], uv[ 0 ], uv[ 3 ], uv[ 2 ] ] );
					S.quad( w[ 0 ], w[ 1 ], w[ 2 ], w[ 3 ], CONC );

				}

			}

			// the slab's underside
			G.quad( P( s0, - DECK, - 0.6 ), P( s0, DECK, - 0.6 ), P( s1, DECK, - 0.6 ), P( s1, - DECK, - 0.6 ), DARK );

		}

		// the base's back wall (towards the tower) and the front of the take-off down to the hill
		{

			const [ xa, za ] = at( BASE0, - DECK ), [ xb, zb ] = at( BASE0, DECK ), g = Math.min( this.base( xa, za ), this.base( xb, zb ) ) - 0.4;
			GF.quad( [ xa, g, za ], [ xb, g, zb ], P( BASE0, DECK, - 0.6 ), P( BASE0, - DECK, - 0.6 ), WHITE, [ [ 0, 0 ], [ 0.9, 0 ], [ 0.9, 0.6 ], [ 0, 0.6 ] ] );
			const ya = hillY( EDGE + 0.05 ) - 0.5;
			const [ xc, zc ] = at( EDGE, - DECK ), [ xd, zd ] = at( EDGE, DECK );
			CG.quad( [ xc, ya, zc ], [ xd, ya, zd ], P( EDGE, DECK, 0.02 ), P( EDGE, - DECK, 0.02 ), CONC, [ [ 0, 0 ], [ 2, 0 ], [ 2, 1 ], [ 0, 1 ] ] );

		}
		// the back of the start deck: solid for the car, a railing to look at (buildTruss)
		S.quad( P( BACK, - DECK, - 0.6 ), P( BACK, DECK, - 0.6 ), P( BACK, DECK, 1.05 ), P( BACK, - DECK, 1.05 ), GREEN );
		G.quad( P( BACK, - DECK, - 0.6 ), P( BACK, DECK, - 0.6 ), P( BACK, DECK, 0.22 ), P( BACK, - DECK, 0.22 ), GREEN );
		const L = new Geo();
		const band = ( s0, s1, col, v0 = - DW, v1 = DW ) => L.quad( P( s0, v0, 0.04 ), P( s0, v1, 0.04 ), P( s1, v1, 0.04 ), P( s1, v0, 0.04 ), col );
		band( EDGE - 0.45, EDGE - 0.05, WHITE ); // the edge
		band( GATE + 2.3, GATE + 2.55, WHITE ); // the start line before the car's nose
		for ( let s = PROFILE.cS1 + 2; s < EDGE - 8; s += 10 ) band( s, s + 0.12, C( 0x8a8f91 ), - DW, - DW + 0.4 ); // distance ticks down the lane's edge
		this.add( L.build(), this.mats.paint, false );
		this.add( G.build(), this.mats.vc );
		this.add( CG.build(), this.mats.conc );
		this.add( GF.build(), this.mats.graffiti );

	}

	// ---------- the concrete pylons: the tower under the start, a second one a third of the way down, a short pier ----------
	// (photos of the jump from the drone and the hill: Tallinn city 2022, kaupokalda.com 2022 / 2026). The inrun is not on a
	// scaffold: it is a steel girder on these three, the tower a hollow concrete shaft with its stair inside.
	buildTower() {

		const G = new Geo(), S = this.solid;
		const pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		for ( const Q of PIERS ) {

			const s0 = Q.s - Q.l / 2, s1 = Q.s + Q.l / 2, h = Q.w / 2;
			const C4 = [ [ s0, - h ], [ s1, - h ], [ s1, h ], [ s0, h ] ];
			const g = Math.min( ...C4.map( ( [ s, v ] ) => this.base( ...at( s, v ) ) ) ) - 0.5;
			const top = s => inrunY( Math.max( BACK, Math.min( EDGE, s ) ) ) - 0.6;
			// four faces with texture coordinates in metres (the pylon texture is 4 m wide, 8 m high)
			for ( let k = 0; k < 4; k ++ ) {

				const [ sa, va ] = C4[ k ], [ sb, vb ] = C4[ ( k + 1 ) % 4 ], wd = Math.hypot( sb - sa, vb - va );
				const a = pt( sa, va, g ), b = pt( sb, vb, g ), c = pt( sb, vb, top( sb ) ), d = pt( sa, va, top( sa ) );
				const u0 = k * 2.3;
				G.quad( b, a, d, c, WHITE, [ [ ( u0 + wd ) / 4, g / 8 ], [ u0 / 4, g / 8 ], [ u0 / 4, d[ 1 ] / 8 ], [ ( u0 + wd ) / 4, c[ 1 ] / 8 ] ] ); // (outward)
				S.quad( a, b, c, d, WHITE );

			}

		}

		this.add( G.build(), this.mats.pylon );

	}

	// ---------- the inrun's girder: two green steel trusses under the deck, cross frames, railings on both sides ----------
	buildTruss() {

		const G = new Geo(), pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		const BASE0 = PIERS[ 2 ].s + PIERS[ 2 ].l / 2, D = 1.9; // the truss's depth under the slab
		const yT = s => inrunY( s ) - 0.6, yB = s => inrunY( s ) - 0.6 - D;
		const st = []; for ( let s = BACK + 0.4; s < BASE0; s += 2.6 ) st.push( s ); st.push( BASE0 );
		for ( const v of [ - DECK + 0.12, DECK - 0.12 ] ) {

			for ( let i = 0; i < st.length - 1; i ++ ) {

				const a = st[ i ], b = st[ i + 1 ];
				G.bar( pt( a, v, yB( a ) ), pt( b, v, yB( b ) ), 0.22, TRUSS ); // the bottom chord
				G.bar( pt( a, v, yT( a ) ), pt( b, v, yT( b ) ), 0.2, TRUSS ); // the top chord
				G.bar( pt( a, v, yT( a ) ), pt( a, v, yB( a ) ), 0.14, TRUSS ); // a vertical
				if ( i % 2 ) G.bar( pt( a, v, yT( a ) ), pt( b, v, yB( b ) ), 0.12, TRUSS ); else G.bar( pt( a, v, yB( a ) ), pt( b, v, yT( b ) ), 0.12, TRUSS );

			}

		}

		// cross frames under the deck at every second station
		for ( let i = 0; i < st.length; i += 2 ) { const s = st[ i ]; G.bar( pt( s, - DECK + 0.12, yB( s ) ), pt( s, DECK - 0.12, yB( s ) ), 0.12, TRUSS ); G.bar( pt( s, - DECK + 0.12, yB( s ) ), pt( s, DECK - 0.12, yT( s ) ), 0.08, TRUSS ); }
		// railings on both sides of the lane from the back of the start deck to the edge: posts every 2 m, top and middle rail;
		// across the back of the deck too
		const R = new Geo();
		for ( const v of [ - DECK + 0.05, DECK - 0.05 ] ) {

			let prev = null;
			for ( let s = BACK; s <= EDGE + 0.01; s += 2 ) {

				const y = inrunY( Math.min( s, EDGE ) ) + 0.22;
				R.bar( pt( s, v, y ), pt( s, v, y + 0.85 ), 0.06, TRUSS );
				if ( prev ) { R.bar( pt( prev[ 0 ], v, prev[ 1 ] + 0.85 ), pt( s, v, y + 0.85 ), 0.05, TRUSS ); R.bar( pt( prev[ 0 ], v, prev[ 1 ] + 0.42 ), pt( s, v, y + 0.42 ), 0.04, TRUSS ); }
				prev = [ s, y ];

			}

		}

		const yb = PROFILE.top + 0.22;
		for ( const dy of [ 0.85, 0.42 ] ) R.bar( pt( BACK, - DECK, yb + dy ), pt( BACK, DECK, yb + dy ), 0.05, TRUSS );
		for ( const v of [ - 1.2, 0, 1.2 ] ) R.bar( pt( BACK, v, yb ), pt( BACK, v, yb + 0.85 ), 0.06, TRUSS );
		this.add( G.build(), this.mats.steel );
		this.add( R.build(), this.mats.steel, false );

	}

	// ---------- the stair beside the inrun (left), with its handrail ----------
	buildStair() {

		const G = new Geo(), v0 = - DECK, v1 = - DECK - 1.05;
		const pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		let s = BACK + 0.5, y = inrunY( s ) - 0.25;
		const posts = [];
		while ( s < EDGE - 0.5 ) {

			// the next step: 0.2 m down where the inrun is steep, else a flat landing of 1 m
			let s2 = s + 0.05;
			while ( s2 < EDGE && inrunY( s2 ) - 0.25 > y - 0.2 && s2 - s < 1.0 ) s2 += 0.05;
			const y2 = Math.max( inrunY( s2 ) - 0.25, y - 0.2 );
			G.quad( pt( s, v1, y ), pt( s, v0, y ), pt( s2, v0, y ), pt( s2, v1, y ), WOOD ); // the tread
			G.quad( pt( s2, v1, y ), pt( s2, v0, y ), pt( s2, v0, y2 ), pt( s2, v1, y2 ), DARK ); // the riser
			if ( ! posts.length || s - posts[ posts.length - 1 ][ 0 ] >= 2 ) posts.push( [ s, y ] );
			s = s2; y = y2;

		}

		for ( const [ ps, py ] of posts ) G.bar( pt( ps, v1 + 0.05, py ), pt( ps, v1 + 0.05, py + 1.0 ), 0.06, STEEL );
		for ( let i = 1; i < posts.length; i ++ ) G.bar( pt( posts[ i - 1 ][ 0 ], v1 + 0.05, posts[ i - 1 ][ 1 ] + 1.0 ), pt( posts[ i ][ 0 ], v1 + 0.05, posts[ i ][ 1 ] + 1.0 ), 0.05, STEEL );
		// brackets under the stair to the deck every 3 m
		for ( let q = BACK + 2; q < EDGE - 2; q += 3 ) { const yy = inrunY( q ) - 0.3; G.bar( pt( q, v0, yy - 0.5 ), pt( q, v1, yy - 0.05 ), 0.1, STEEL ); }
		this.add( G.build(), this.mats.steel );

	}

	// ---------- the top of the tower: a railed platform, the start cabin beside the lane, the start light, mast and flag ----------
	buildHut() {

		const G = new Geo(), S = this.solid, y0 = PROFILE.top;
		const pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		// the cabin over the stair's head, left of the lane, on brackets off the tower
		const cs0 = BACK - 0.2, cs1 = BACK + 3.6, cv0 = - DECK - 0.15, cv1 = - DECK - 3.2, cs = ( cs0 + cs1 ) / 2, cv = ( cv0 + cv1 ) / 2;
		G.box( cs, cv, cs1 - cs0, cv0 - cv1, y0 - 0.6, y0 + 0.22, DARK ); // its floor
		G.box( cs, cv, cs1 - cs0, cv0 - cv1, y0 + 0.22, y0 + 1.1, C( 0xe4e4df ) ); // walls to the windows
		G.box( cs, cv, cs1 - cs0 + 0.3, cv0 - cv1 + 0.3, y0 + 2.6, y0 + 2.85, C( 0xd8dadc ) ); // the flat roof
		for ( const [ a, b ] of [ [ cs0, cv0 ], [ cs1, cv0 ], [ cs1, cv1 ], [ cs0, cv1 ] ] ) G.bar( pt( a, b, y0 + 1.1 ), pt( a, b, y0 + 2.6 ), 0.12, C( 0xe4e4df ) );
		for ( const s of [ cs0 + 0.6, cs1 - 0.6 ] ) G.bar( pt( s, - DECK - 0.1, y0 - 3.5 ), pt( s, cv1 + 0.3, y0 - 0.6 ), 0.18, GREEN );
		S.box( cs, cv, cs1 - cs0, cv0 - cv1, y0 - 0.6, y0 + 2.85, WHITE );
		const Gl = new Geo();
		for ( const [ a, b, c, d ] of [ [ cs0, cv0, cs1, cv0 ], [ cs1, cv0, cs1, cv1 ], [ cs1, cv1, cs0, cv1 ], [ cs0, cv1, cs0, cv0 ] ] ) Gl.quad( pt( a, b, y0 + 1.1 ), pt( c, d, y0 + 1.1 ), pt( c, d, y0 + 2.6 ), pt( a, b, y0 + 2.6 ), GLASSC );
		// the radio mast on the cabin and the Estonian flag on its own pole at the tower's front corner
		G.bar( pt( cs0 + 0.4, cv1 + 0.4, y0 + 2.85 ), pt( cs0 + 0.4, cv1 + 0.4, y0 + 8.5 ), 0.08, STEEL );
		for ( let k = 0; k < 3; k ++ ) G.bar( pt( cs0 + 0.1, cv1 + 0.4, y0 + 4 + k * 1.6 ), pt( cs0 + 0.7, cv1 + 0.4, y0 + 4 + k * 1.6 ), 0.04, STEEL );
		{ const [ x, z ] = at( cs1 - 0.25, cv1 + 0.25 ); const f = buildFlags( [ { x, z, y: y0 + 2.85, code: 'ee', h: 6.5 } ] ); if ( f ) this.group.add( f.group ); }
		// the sign along the cabin's front and the start light on the right-hand railing
		const sign = canvasTex( 512, 64, ( x, w, h ) => { x.fillStyle = '#23452e'; x.fillRect( 0, 0, w, h ); x.fillStyle = '#fff'; x.font = 'bold 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( 'NÕMME  K50', w / 2, h / 2 + 2 ); }, false );
		const sm = new THREE.Mesh( new THREE.PlaneGeometry( 2.8, 0.42 ), new THREE.MeshBasicMaterial( { map: sign, side: THREE.DoubleSide } ) );
		const [ fx, fz ] = at( cs1 + 0.17, cv ); sm.position.set( fx, y0 + 2.72, fz ); sm.rotation.y = Math.atan2( UX, UZ ); sm.userData.sh = 1; this.group.add( sm );
		const box = new THREE.Mesh( new THREE.BoxGeometry( 0.35, 0.8, 0.3 ), new THREE.MeshStandardMaterial( { color: 0x15171a, roughness: 0.6 } ) );
		const s1 = PROFILE.crest + 1.2;
		G.bar( pt( s1, DECK + 0.15, y0 ), pt( s1, DECK + 0.15, y0 + 2.0 ), 0.1, GREEN );
		const [ lx, lz ] = at( s1, DECK + 0.15 ); box.position.set( lx, y0 + 2.4, lz ); box.rotation.y = Math.atan2( UX, UZ ); this.group.add( box );
		this.lamps = { red: new THREE.MeshBasicMaterial( { color: 0x3a1210 } ), green: new THREE.MeshBasicMaterial( { color: 0x0f3018 } ) };
		for ( const [ k, dy ] of [ [ 'red', 0.17 ], [ 'green', - 0.17 ] ] ) { const l = new THREE.Mesh( new THREE.CircleGeometry( 0.12, 16 ), this.lamps[ k ] ); l.position.set( 0, dy, - 0.16 ); l.rotation.y = Math.PI; box.add( l ); }
		this.add( G.build(), this.mats.vc );
		this.add( Gl.build(), this.mats.glass, false );

	}

	// ---------- beside the hill: the nets, the distance boards, the judges' tower, light masts ----------
	buildSides() {

		const G = new Geo(), N = new Geo(), B = [], BU = [], BI = [], S = this.solid;
		const gy = ( s, v ) => { const [ x, z ] = at( s, v ); return this.groundAt( x, z, this.world.height( x, z ) + 3 ) ?? this.base( x, z ); };
		const pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		// the nets: 1.1 m, on posts every 4 m, both sides of the matting; solid
		const NV = HW + 0.35;
		for ( const sg of [ - 1, 1 ] ) {

			let s = EDGE + 2.5;
			while ( s < MAT_END - 2 ) {

				const s2 = Math.min( MAT_END - 2, s + 2 ), v = sg * NV;
				const a = pt( s, v, gy( s, v ) ), b = pt( s2, v, gy( s2, v ) );
				const q = [ a, b, [ b[ 0 ], b[ 1 ] + 1.1, b[ 2 ] ], [ a[ 0 ], a[ 1 ] + 1.1, a[ 2 ] ] ];
				N.quad( q[ 0 ], q[ 1 ], q[ 2 ], q[ 3 ], WHITE, [ [ s / 1.2, 0 ], [ s2 / 1.2, 0 ], [ s2 / 1.2, 1 ], [ s / 1.2, 1 ] ] );
				S.quad( q[ 0 ], q[ 1 ], q[ 2 ], q[ 3 ], WHITE );
				if ( Math.round( ( s - EDGE ) * 10 ) % 40 < 20 ) G.bar( pt( s, v, a[ 1 ] - 0.2 ), pt( s, v, a[ 1 ] + 1.2 ), 0.07, STEEL );
				s = s2;

			}

		}

		// the distance boards outside the nets, every 10 m, facing up the hill a little turned in
		for ( const [ d, s ] of this.lines ) {

			if ( d % 10 ) continue;
			const [ u0, v0, u1, v1 ] = numUV( d );
			for ( const sg of [ - 1, 1 ] ) {

				const v = sg * ( NV + 1.2 ), y = gy( s, v ) + 0.6;
				G.bar( pt( s, v - 0.55, y - 0.7 ), pt( s, v - 0.55, y + 0.1 ), 0.06, STEEL ); G.bar( pt( s, v + 0.55, y - 0.7 ), pt( s, v + 0.55, y + 0.1 ), 0.06, STEEL );
				const base = B.length / 3;
				// the board's face looks up the hill (-s)
				for ( const [ vv, yy, uu, tv ] of [ [ v - 0.65, y, u0, v0 ], [ v + 0.65, y, u1, v0 ], [ v + 0.65, y + 0.9, u1, v1 ], [ v - 0.65, y + 0.9, u0, v1 ] ] ) { const [ x, z ] = at( s - 0.04, vv ); B.push( x, yy, z ); BU.push( uu, tv ); }
				BI.push( base, base + 1, base + 2, base, base + 2, base + 3 );

			}

		}

		const bg = new THREE.BufferGeometry();
		bg.setAttribute( 'position', new THREE.Float32BufferAttribute( B, 3 ) );
		bg.setAttribute( 'uv', new THREE.Float32BufferAttribute( BU, 2 ) );
		bg.setIndex( BI ); bg.computeVertexNormals();
		this.add( bg, this.mats.num, false );
		// the judges' tower on the left of the hill at the K-point: a cabin on four legs, windows to the hill
		{

			const s = sOfD( 47 ), v = - ( BL - 3.5 ), g = Math.max( ...[ [ - 2, - 2 ], [ 2, - 2 ], [ 2, 2 ], [ - 2, 2 ] ].map( ( [ a, b ] ) => gy( s + a, v + b ) ) ), y0 = g + 4.2;
			for ( const [ a, b ] of [ [ - 1.9, - 1.6 ], [ 1.9, - 1.6 ], [ 1.9, 1.6 ], [ - 1.9, 1.6 ] ] ) { const gg = gy( s + a, v + b ) - 0.2; G.bar( pt( s + a, v + b, gg ), pt( s + a, v + b, y0 ), 0.25, STEEL ); S.bar( pt( s + a, v + b, gg ), pt( s + a, v + b, y0 ), 0.25, STEEL ); }
			G.box( s, v, 4.4, 3.8, y0, y0 + 0.25, DARK );
			G.box( s, v, 4.4, 3.8, y0 + 0.25, y0 + 1.0, WHITE );
			G.box( s, v - 0.2, 4.4, 3.4, y0 + 1.0, y0 + 2.4, WHITE );
			G.box( s, v, 4.8, 4.2, y0 + 2.4, y0 + 2.7, GREEN );
			const Gl = new Geo(); const wv = v + 1.52; Gl.quad( pt( s - 2.1, wv, y0 + 1.05 ), pt( s + 2.1, wv, y0 + 1.05 ), pt( s + 2.1, wv, y0 + 2.35 ), pt( s - 2.1, wv, y0 + 2.35 ), GLASSC );
			this.add( Gl.build(), this.mats.glass, false );
			// its stair
			for ( let k = 0; k < 14; k ++ ) { const ss = s - 2.4 - k * 0.3, yy = y0 - k * 0.3; G.box( ss, v - 1.2, 0.3, 0.9, yy - 0.05, yy, WOOD ); }
			S.box( s, v, 4.4, 3.8, y0, y0 + 2.7, WHITE );

		}

		// four light masts beside the hill
		for ( const [ d, v ] of [ [ 22, - 17 ], [ 22, 17 ], [ 72, - 17 ], [ 72, 17 ] ] ) {

			const s = sOfD( d ), g = gy( s, v ) - 0.3, h = 18;
			G.bar( pt( s, v, g ), pt( s, v, g + h ), 0.35, STEEL ); S.bar( pt( s, v, g ), pt( s, v, g + h ), 0.35, STEEL );
			G.box( s, v - Math.sign( v ) * 0.6, 0.6, 2.2, g + h - 0.5, g + h + 0.3, DARK );

		}

		this.add( G.build(), this.mats.steel );
		this.add( N.build(), this.mats.net, false );

	}

	// ---------- the outrun: the scoreboard, the flags ----------
	buildOutrun() {

		const G = new Geo(), S = this.solid;
		const pt = ( s, v, y ) => { const [ x, z ] = at( s, v ); return [ x, y, z ]; };
		const s = 205, v = - 17, g = this.base( ...at( s, v ) ) - 0.3;
		for ( const dv of [ - 2.4, 2.4 ] ) { G.bar( pt( s, v + dv, g ), pt( s, v + dv, g + 5.6 ), 0.3, STEEL ); S.bar( pt( s, v + dv, g ), pt( s, v + dv, g + 5.6 ), 0.3, STEEL ); }
		G.box( s + 0.18, v, 0.25, 6.4, g + 2.6, g + 5.9, DARK );
		const c = boardCanvas(); this.board = new THREE.CanvasTexture( c ); this.board.colorSpace = THREE.SRGBColorSpace;
		drawBoard( c, this.last, this.best, this.who );
		const bm = new THREE.Mesh( new THREE.PlaneGeometry( 6.0, 3.0 ), new THREE.MeshBasicMaterial( { map: this.board } ) );
		const [ bx, bz ] = at( s + 0.04, v ); bm.position.set( bx, g + 4.25, bz ); bm.rotation.y = Math.atan2( - UX, - UZ ); bm.userData.sh = 1;
		this.group.add( bm );
		this.add( G.build(), this.mats.steel );
		const list = [];
		for ( const [ ss, vv, code ] of [ [ 200, - 22, 'ee' ], [ 203, - 22, 'tln' ], [ 206, - 22, 'ee' ], [ EDGE - 4, 6, 'ee' ], [ EDGE - 4, - 6.5, 'tln' ] ] ) { const [ x, z ] = at( ss, vv ); list.push( { x, z, y: this.base( x, z ), code, h: 9 } ); }
		const f = buildFlags( list );
		if ( f ) this.group.add( f.group );

	}

}
