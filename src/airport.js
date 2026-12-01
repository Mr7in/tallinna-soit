import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder, textures } from './roads.js';
import DATA from './airport-data.json';
import { buildA220, loadA220, LIVERIES } from './a220.js';

// Tallinn Airport (Lennart Meri) as a fun park.
//   - the runway, the taxiways and the aprons from OpenStreetMap become real asphalt and concrete you can drive on;
//     everything else inside the fence stays grass (the drawn ground)
//   - a big kicker near the east end of the runway (away from Ülemiste lake) for jump records, with distance marks
//   - "Lennujaama kümkaana": a cone course with painted lines on the empty concrete of the south apron (K)
//   - three airBaltic A220-300s in the Estonian, Latvian and Lithuanian flag liveries to drift around and under
// Physics hooks: world.ground / surface / treesNear / closest are wrapped, so the car, the jumps and the cones
// work with the rest of the game unchanged.

const X0 = 3300, Z0 = 1900, MW = 4300, MH = 1100; // paving mask: 1 m cells
const CENTRE = new THREE.Vector2( 5400, 2450 );
const BUILD_R = 2600, SHOW_R = 3600;

// the kicker: on the runway centre line, lip 420 m before the end of the runway
export const RAMP = { x: 6880, len: 33, back: 5, h: 4.8, w: 24 };
const RAMP_PLANE = 45; // nose of the airBaltic plane this far past the back of the kicker
// the three planes on the west part of apron K, noses north
export const ZONES = [ [ 'Lennujaama plats', 6820, 2826, 250 ], [ 'Terminali plats', 3840, 2215, 230 ] ];

// ---------- the cone course (world x east, z south) ----------
function arc( out, cx, cz, r, a0, a1, step = 3 ) {

	const n = Math.max( 2, Math.ceil( Math.abs( a1 - a0 ) * r / step ) );
	for ( let i = 1; i <= n; i ++ ) { const a = ( a0 + ( a1 - a0 ) * i / n ) * Math.PI / 180; out.push( [ cx + Math.cos( a ) * r, cz + Math.sin( a ) * r ] ); }

}

// ---------- the planes ----------
// [ x, z, livery, yaw ]: yaw 0 = nose (+x of the model) to the north (-z)
// three Baltic flag liveries on the terminal apron, noses north, part of the terminal course; one plain
// airBaltic plane on the runway just past the kicker, nose towards it
const PLANES = [ [ 3780, 2235, 'ee', 0 ], [ 3850, 2235, 'lv', 0 ], [ 3920, 2235, 'lt', 0 ], [ 0, 0, 'ab', 'ramp' ] ];
// what a car hits round a plane on the ground (local frame, metres): nose gear, main gears, engine nacelles
const PLANE_FEET = [ [ 15.7, 0, 1.2 ], [ 1.4, 3.4, 1.6 ], [ 1.4, - 3.4, 1.6 ], ...[ 0.5, 4.3, 8 ].flatMap( x => [ [ x, 5.5, 1.8 ], [ x, - 5.5, 1.8 ] ] ) ];
const planeFeet = () => PLANES.filter( p => p[ 3 ] === 0 ).flatMap( ( [ px, pz ] ) => PLANE_FEET.map( ( [ lx, lz, r ] ) => [ px + lz, pz - lx, r ] ) );

// ---------- the cone courses ----------
// The old one on the empty concrete of the south apron (K), and a longer one in front of the terminal (apron M)
// that runs behind the tails of the three Baltic planes, under the west wing of the Estonian one and then under
// the noses of all three, between their nose gear and engines.
const COURSES = {
	kymkaana: {
		name: 'Lennujaama kümkaana', start: [ 6765, 2799 ], label: [ 'TLL GYMKHANA', 6880, 2812 ], gw: 12,
		slalom: [ 6790, 6815, 6840, 6865, 6890 ].map( x => [ x, 2790 ] ),
		donuts: [ [ 6925, 2841, 11 ] ],
		skip: ( x, z ) => x > 6772 && x < 6908 && z < 2806,
		points() {

			const P = [ [ 6765, 2799 ], [ 6778, 2799 ] ];
			this.slalom.forEach( ( [ x ], i ) => P.push( [ x, i % 2 ? 2783 : 2797 ] ) );
			P.push( [ 6915, 2789 ], [ 6950, 2783 ], [ 7012, 2783 ] );
			arc( P, 7012, 2806, 23, - 90, 90 );
			P.push( [ 6980, 2829 ], [ 6950, 2829 ], [ 6925, 2829 ] );
			arc( P, 6925, 2841, 12, - 90, - 450 ); // a full circle round the pylon
			P.push( [ 6890, 2829 ], [ 6845, 2829 ], [ 6820, 2838 ], [ 6795, 2829 ], [ 6745, 2829 ] );
			arc( P, 6745, 2814, 15, 90, 270 );
			return P;

		},
	},
	terminal: {
		name: 'Terminali kümkaana', start: [ 3685, 2320 ], label: [ 'TLL TERMINAL GYMKHANA', 3860, 2291 ], gw: 11, gh: 1.6,
		slalom: [ ...[ 3715, 3740, 3765, 3790, 3815, 3840 ].map( x => [ x, 2320 ] ), ...[ 3660, 3660, 3660, 3660, 3660 ].map( ( x, i ) => [ x, 2265 - i * 25 ] ) ],
		donuts: [ [ 3850, 2131, 11 ] ],
		skip: ( x, z ) => ( x > 3700 && x < 3855 && z > 2305 ) || ( x < 3675 && z > 2150 && z < 2280 ),
		points() {

			const P = [ [ 3685, 2320 ], [ 3697, 2320 ] ];
			// slalom east along the south side
			this.slalom.slice( 0, 6 ).forEach( ( [ x ], i ) => P.push( [ x, i % 2 ? 2314 : 2326 ] ) );
			P.push( [ 3870, 2320 ], [ 3920, 2320 ], [ 3965, 2320 ] );
			arc( P, 3990, 2290, 30, 90, - 90 ); // hairpin at the east end
			// back west right behind the tails, then north under the west wing of the first plane
			P.push( [ 3950, 2262 ], [ 3900, 2262 ], [ 3850, 2262 ], [ 3800, 2262 ], [ 3780, 2262 ], [ 3770, 2257 ], [ 3767, 2248 ], [ 3767, 2238 ], [ 3768, 2229 ], [ 3774, 2223 ] );
			// east under the noses of all three
			P.push( [ 3790, 2223 ], [ 3820, 2223 ], [ 3850, 2223 ], [ 3880, 2223 ], [ 3920, 2223 ], [ 3950, 2223 ], [ 3972, 2215 ], [ 3985, 2195 ], [ 3985, 2150 ] );
			arc( P, 3955, 2150, 30, 0, - 90 );
			// west along the north side with a full circle round the pylon
			P.push( [ 3920, 2120 ], [ 3885, 2120 ], [ 3850, 2120 ] );
			arc( P, 3850, 2131, 11, - 90, - 450 );
			P.push( [ 3810, 2120 ], [ 3760, 2120 ], [ 3700, 2120 ] );
			arc( P, 3680, 2140, 20, - 90, - 180 );
			// slalom south along the west side, back round to the start
			this.slalom.slice( 6 ).reverse().forEach( ( [ , z ], i ) => P.push( [ i % 2 ? 3654 : 3666, z ] ) );
			P.push( [ 3660, 2285 ], [ 3660, 2300 ] );
			arc( P, 3680, 2300, 20, 180, 90 );
			return P;

		},
	},
};
// smooth (Chaikin) and resample at 3 m, starting at the start line
const pathCache = {};
function coursePath( id ) {

	if ( pathCache[ id ] ) return pathCache[ id ];
	const D = COURSES[ id ];
	let Q = D.points();
	for ( let it = 0; it < 2; it ++ ) {

		const R = [];
		for ( let i = 0; i < Q.length; i ++ ) {

			const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ];
			R.push( [ a[ 0 ] * 0.75 + b[ 0 ] * 0.25, a[ 1 ] * 0.75 + b[ 1 ] * 0.25 ], [ a[ 0 ] * 0.25 + b[ 0 ] * 0.75, a[ 1 ] * 0.25 + b[ 1 ] * 0.75 ] );

		}

		Q = R;

	}

	let k0 = 0, bd = Infinity;
	Q.forEach( ( q, i ) => { const d = ( q[ 0 ] - D.start[ 0 ] ) ** 2 + ( q[ 1 ] - D.start[ 1 ] ) ** 2; if ( d < bd ) { bd = d; k0 = i; } } );
	Q = Q.slice( k0 ).concat( Q.slice( 0, k0 ) );
	const out = [];
	let carry = 0;
	for ( let i = 0; i < Q.length; i ++ ) {

		const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ], L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
		let s = carry;
		while ( s < L ) { out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / L, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / L ] ); s += 3; }
		carry = s - L;

	}

	return ( pathCache[ id ] = out );

}

// the circuit records for the game's circuit machinery (gates, laps, ghost, leaderboards)
export function gymkhanaTracks( hY ) {

	return Object.entries( COURSES ).map( ( [ id, D ] ) => {

		const C = coursePath( id ), pts = [];
		for ( const [ x, z ] of C ) pts.push( + x.toFixed( 2 ), + z.toFixed( 2 ), + ( hY ? hY( x, z ) : 39 ).toFixed( 2 ) );
		let len = 0;
		for ( let i = 0; i < C.length; i ++ ) { const a = C[ i ], b = C[ ( i + 1 ) % C.length ]; len += Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); }
		const gates = [];
		for ( let k = 0; k < C.length; k += 12 ) if ( C.length - k > 6 ) gates.push( k );
		return { id, name: D.name, len: Math.round( len ), pts, gates, gw: D.gw, gh: D.gh, noArrows: true, gym: true };

	} );

}

// ---------- textures ----------
function canvasTex( w, h, draw, repeat = true ) {

	const c = document.createElement( 'canvas' );
	c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c );
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	return t;

}

function concreteTex() {

	return canvasTex( 512, 512, ( x, s ) => {

		x.fillStyle = '#9d9b95'; x.fillRect( 0, 0, s, s );
		for ( let i = 0; i < 26000; i ++ ) { const v = ( Math.random() - 0.5 ) * 40; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; const r = Math.random() * 1.6 + 0.5; x.fillRect( Math.random() * s, Math.random() * s, r, r ); }
		// 5 m slabs (the texture covers 10 m): a slightly different tone each, dark joints
		for ( let i = 0; i < 2; i ++ ) for ( let j = 0; j < 2; j ++ ) { x.fillStyle = `rgba(${ Math.random() < 0.5 ? '0,0,0' : '255,255,255' },${ 0.008 + Math.random() * 0.014 })`; x.fillRect( i * s / 2, j * s / 2, s / 2, s / 2 ); }
		x.strokeStyle = 'rgba(40,40,38,0.28)'; x.lineWidth = 1.5;
		for ( let i = 0; i <= 2; i ++ ) { x.beginPath(); x.moveTo( i * s / 2, 0 ); x.lineTo( i * s / 2, s ); x.stroke(); x.beginPath(); x.moveTo( 0, i * s / 2 ); x.lineTo( s, i * s / 2 ); x.stroke(); }
		// tyre marks
		x.strokeStyle = 'rgba(20,20,20,0.045)'; x.lineWidth = 4;
		for ( let i = 0; i < 4; i ++ ) { x.beginPath(); x.arc( Math.random() * s, Math.random() * s, 60 + Math.random() * 120, Math.random() * 6, Math.random() * 6 + 2 ); x.stroke(); }

	} );

}

function textTex( text, color = '#f2f2ec', w = 256, h = 256, font = 'bold 200px Arial' ) {

	return canvasTex( w, h, ( x ) => {

		x.clearRect( 0, 0, w, h );
		x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
		x.fillText( text, w / 2, h / 2 + 8 );

	}, false );

}

// ---------- the park ----------
export class Airport {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		this.group.visible = false;
		scene.add( this.group );
		this.state = 0; // 0 nothing, 1 building, 2 ready
		this.mask = null;
		this.cones = [];
		this.flying = [];
		this.planeBVH = null;
		this.vehicle = null;
		this.onCone = null;
		this.hY = ( x, z ) => world.smoothAt( x, z );
		const rd = this.rampDir();
		this.rd = rd;
		this.hook();

	}

	// runway direction at the ramp and its centre
	rampDir() {

		const L = DATA.runway;
		for ( let i = 0; i + 1 < L.length; i ++ ) {

			const a = L[ i ], b = L[ i + 1 ];
			if ( a[ 0 ] <= RAMP.x && b[ 0 ] >= RAMP.x ) {

				const t = ( RAMP.x - a[ 0 ] ) / ( b[ 0 ] - a[ 0 ] ), l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
				return { dx: ( b[ 0 ] - a[ 0 ] ) / l, dz: ( b[ 1 ] - a[ 1 ] ) / l, lx: RAMP.x, lz: a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * t };

			}

		}

		return { dx: 1, dz: 0, lx: RAMP.x, lz: 2541 };

	}

	// where to start a run-up for the kicker: on the runway, facing it
	runUp( dist = 1300 ) {

		const r = this.rd;
		return { x: r.lx - r.dx * ( RAMP.len + dist ), z: r.lz - r.dz * ( RAMP.len + dist ), yaw: Math.atan2( r.dx, r.dz ) };

	}

	// height of the kicker above the runway at (x, z), or null off it
	rampH( x, z ) {

		const r = this.rd;
		const u = ( x - r.lx ) * r.dx + ( z - r.lz ) * r.dz + RAMP.len, v = - ( x - r.lx ) * r.dz + ( z - r.lz ) * r.dx;
		if ( u < 0 || u > RAMP.len + RAMP.back || Math.abs( v ) > RAMP.w / 2 ) return null;
		if ( u <= RAMP.len ) { const s = u / RAMP.len; return RAMP.h * s * s; }
		return RAMP.h * ( 1 - ( u - RAMP.len ) / RAMP.back );

	}

	paved( x, z ) {

		const M = this.mask;
		if ( ! M ) return false;
		const i = Math.floor( x - X0 ), j = Math.floor( z - Z0 );
		return i >= 0 && j >= 0 && i < MW && j < MH && M[ j * MW + i ] > 0;

	}

	inBox( x, z ) { return x > X0 && x < X0 + MW && z > Z0 && z < Z0 + MH; }

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), treesNear = W.treesNear.bind( W ), closest = W.closest.bind( W );
		W.ground = ( x, z, yRef ) => {

			if ( me.state === 2 && me.inBox( x, z ) ) {

				const r = me.rampH( x, z );
				if ( r !== null ) return me.hY( x, z ) + 0.065 + r;
				if ( me.paved( x, z ) && ( ! W.roads || W.roads.driveY( x, z, yRef ) === null ) ) return me.hY( x, z ) + 0.065;

			}

			return ground( x, z, yRef );

		};

		W.surface = ( x, z ) => {

			const s = surface( x, z );
			if ( s % 7 || me.state !== 2 || ! me.inBox( x, z ) ) return s; // 0 and 7 are off the roads: grass, hard ground
			return me.paved( x, z ) || me.rampH( x, z ) !== null ? 1 : 0;

		};

		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			if ( me.state === 2 && me.inBox( x, z ) ) for ( const c of me.cones ) if ( ! c.down && Math.abs( c.x - x ) < r && Math.abs( c.z - z ) < r ) out.push( c );
			return out;

		};

		const tmp = {}, tp = new THREE.Vector3();
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			if ( me.planeBVH && me.inBox( p.x, p.z ) && me.planeBoxes.some( b => b.distanceToPoint( p ) < maxD ) ) {

				const h = me.planeBVH.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) {

					best = { point: tp.copy( h.point ).clone(), distance: h.distance };
					if ( target ) target.copy( h.point );

				}

			}

			return best;

		};

	}

	// near the airport but not built yet: a spawn there waits for it
	pending( x, z ) { return this.state !== 2 && Math.hypot( x - CENTRE.x, z - CENTRE.y ) < BUILD_R; }

	update( dt, x, z ) {

		const d = Math.hypot( x - CENTRE.x, z - CENTRE.y );
		if ( this.state === 0 && d < BUILD_R ) { this.state = 1; this.build().catch( e => { console.warn( 'airport', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW_R;
		if ( this.state !== 2 ) return;
		this.animateCones( dt, x, z );

	}

	async build() {

		const W = this.world;
		// terrain under the whole airport first (heights for the paving)
		const keys = new Set();
		for ( let x = X0; x <= X0 + MW; x += 500 ) for ( let z = Z0; z <= Z0 + MH; z += 500 ) keys.add( W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		this.buildMask();
		await idle();
		this.buildPaving();
		await idle();
		this.buildMarkings();
		await idle();
		this.buildRamp();
		this.buildCourses();
		await idle();
		try { await loadA220(); } catch ( e ) { console.warn( 'a220 model', e ); }
		this.buildPlanes();
		this.state = 2;

	}

	buildMask() {

		const c = document.createElement( 'canvas' );
		c.width = MW; c.height = MH;
		const x = c.getContext( '2d' );
		x.translate( - X0, - Z0 );
		x.lineCap = x.lineJoin = 'round';
		x.fillStyle = x.strokeStyle = '#fff';
		const line = ( P, w ) => { x.lineWidth = w; x.beginPath(); P.forEach( ( p, i ) => i ? x.lineTo( p[ 0 ], p[ 1 ] ) : x.moveTo( p[ 0 ], p[ 1 ] ) ); x.stroke(); };
		line( DATA.runway, 46 );
		for ( const t of DATA.twy ) line( t, 24 );
		for ( const a of DATA.apron ) { x.beginPath(); a.forEach( ( p, i ) => i ? x.lineTo( p[ 0 ], p[ 1 ] ) : x.moveTo( p[ 0 ], p[ 1 ] ) ); x.closePath(); x.fill(); }
		const im = x.getImageData( 0, 0, MW, MH ).data;
		const M = new Uint8Array( MW * MH );
		for ( let i = 0; i < M.length; i ++ ) M[ i ] = im[ i * 4 + 3 ] > 127 ? 1 : 0;
		this.mask = M;

	}

	buildPaving() {

		const T = textures(), W = this.world, hY = this.hY;
		const asphalt = new THREE.MeshLambertMaterial( { map: T.asphalt, color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 0.3, polygonOffsetUnits: - 2 } );
		const concrete = new THREE.MeshLambertMaterial( { map: concreteTex(), color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 0.2, polygonOffsetUnits: - 1 } );
		this.mats = { asphalt, concrete };
		// aprons: concrete, triangulated and split so they follow the ground
		const B = new Builder( W, 10 );
		for ( const a of DATA.apron ) polygon( B, a.slice( 0, - 1 ), 0.06, hY );
		const ma = up( B.mesh( concrete, 2 ) );
		if ( ma ) this.group.add( ma );
		// runway and taxiways: asphalt
		const R = new Builder( W, 4 );
		// in lanes, so the crown of the runway is followed and the ground never shows through in the middle
		for ( let o = - 22.5; o < 22.4; o += 4.5 ) R.strip( DATA.runway, o, o + 4.5, 0.08, 5, hY );
		for ( const t of DATA.twy ) {

			for ( let o = - 11.5; o < 11.4; o += 23 / 4 ) R.strip( t, o, o + 23 / 4, 0.07, 5, hY );
			for ( const e of [ t[ 0 ], t[ t.length - 1 ] ] ) R.disc( e[ 0 ], e[ 1 ], 11.5, 0.07, 18, hY );

		}

		const mr = up( R.mesh( asphalt, 3 ) );
		if ( mr ) this.group.add( mr );

	}

	buildMarkings() {

		const W = this.world, hY = this.hY;
		const white = new THREE.MeshLambertMaterial( { color: 0xf0f0ea, emissive: 0x303030, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 8 } );
		const yellow = new THREE.MeshLambertMaterial( { color: 0xf2c230, emissive: 0x2a2005, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 8 } );
		this.mats.white = white; this.mats.yellow = yellow;
		const Wb = new Builder( W, 4 ), Yb = new Builder( W, 4 );
		const L = DATA.runway, lift = 0.1;
		// runway: centre line dashes (30 m, 20 m gaps), edge lines, threshold keys at both ends
		const along = resample( L, 2 );
		const total = along.length * 2;
		for ( let s = 60; s + 30 < total - 60; s += 50 ) Wb.strip( along.slice( s / 2, ( s + 30 ) / 2 + 1 ), - 0.45, 0.45, lift, 4, hY );
		Wb.strip( along, 21.1, 22, lift, 6, hY );
		Wb.strip( along, - 22, - 21.1, lift, 6, hY );
		for ( const end of [ 0, 1 ] ) {

			const seg = end ? along.slice( - 22, - 7 ).reverse() : along.slice( 3, 18 );
			for ( let k = 0; k < 8; k ++ ) for ( const sg of [ - 1, 1 ] ) { const o = sg * ( 3 + k * 2.3 ); Wb.strip( seg, o - 0.9, o + 0.9, lift, 4, hY ); }

		}

		// taxiway centre lines
		for ( const t of DATA.twy ) Yb.strip( resample( t, 3 ), - 0.18, 0.18, 0.09, 4, hY );
		// landing marks after the kicker: a yellow line across the runway every 25 m
		const r = this.rd;
		this.marks = [];
		for ( let m = 25; m <= 300; m += 25 ) {

			const cx = r.lx + r.dx * ( RAMP.back + m ), cz = r.lz + r.dz * ( RAMP.back + m );
			if ( ! this.paved( cx, cz ) ) break;
			Yb.strip( [ [ cx - r.dz * 21, cz + r.dx * 21 ], [ cx + r.dz * 21, cz - r.dx * 21 ] ], - 0.3, 0.3, 0.1, 4, hY );
			this.marks.push( [ m, cx, cz ] );

		}

		for ( const [ B, mat ] of [ [ Wb, white ], [ Yb, yellow ] ] ) { const m = up( B.mesh( mat, 5 ) ); if ( m ) this.group.add( m ); }
		// painted numbers: runway designators and the landing distances
		const decal = ( tex, x, z, yaw, w, h ) => {

			const g = new THREE.PlaneGeometry( w, h ).rotateX( - Math.PI / 2 ).rotateY( yaw );
			const m = new THREE.Mesh( g, new THREE.MeshLambertMaterial( { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 1.5, polygonOffsetUnits: - 10 } ) );
			m.position.set( x, hY( x, z ) + 0.11, z );
			m.renderOrder = 6; m.userData.sh = 1;
			this.group.add( m );

		};

		const yawE = Math.atan2( - ( along[ 30 ][ 1 ] - along[ 0 ][ 1 ] ), along[ 30 ][ 0 ] - along[ 0 ][ 0 ] );
		const a = along[ 40 ], b = along[ along.length - 41 ];
		decal( textTex( '08' ), a[ 0 ], a[ 1 ], yawE - Math.PI / 2, 18, 18 );
		decal( textTex( '26' ), b[ 0 ], b[ 1 ], yawE + Math.PI / 2, 18, 18 );
		const ry = Math.atan2( - r.dz, r.dx ) - Math.PI / 2;
		for ( const [ m, cx, cz ] of this.marks ) decal( textTex( m + ' m', '#f2c230', 512, 160, 'bold 120px Arial' ), cx - r.dx * 4, cz - r.dz * 4 + 12, ry, 12, 3.75 );

	}

	buildRamp() {

		const r = this.rd, hY = this.hY, N = 24;
		const P = [], UV = [], I = [];
		const at = ( u, v, up ) => {

			const x = r.lx + r.dx * ( u - RAMP.len ) - r.dz * v, z = r.lz + r.dz * ( u - RAMP.len ) + r.dx * v;
			P.push( x, hY( x, z ) + 0.065 + up, z );
			return P.length / 3 - 1;

		};

		const hw = RAMP.w / 2;
		// top: the curved face
		const top = [];
		for ( let i = 0; i <= N; i ++ ) { const u = RAMP.len * i / N, h = RAMP.h * ( i / N ) ** 2; top.push( [ at( u, - hw, h ), at( u, hw, h ) ] ); UV.push( 0, u / 4, 1, u / 4 ); }
		for ( let i = 0; i < N; i ++ ) I.push( top[ i ][ 0 ], top[ i + 1 ][ 0 ], top[ i + 1 ][ 1 ], top[ i ][ 0 ], top[ i + 1 ][ 1 ], top[ i ][ 1 ] );
		const face = new THREE.BufferGeometry();
		face.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
		face.setAttribute( 'uv', new THREE.Float32BufferAttribute( UV, 2 ) );
		face.setIndex( I ); face.computeVertexNormals();
		// sides and back
		const S = [], SU = [], SI = [];
		const sv = ( u, v, y0, up ) => { const x = r.lx + r.dx * ( u - RAMP.len ) - r.dz * v, z = r.lz + r.dz * ( u - RAMP.len ) + r.dx * v; S.push( x, hY( x, z ) + y0 + up, z ); SU.push( u / 3, up / 3 ); return S.length / 3 - 1; };
		for ( const v of [ - hw, hw ] ) for ( let i = 0; i < N; i ++ ) {

			const u0 = RAMP.len * i / N, u1 = RAMP.len * ( i + 1 ) / N;
			const a = sv( u0, v, 0, 0 ), b = sv( u1, v, 0, 0 ), c = sv( u1, v, 0.065, RAMP.h * ( ( i + 1 ) / N ) ** 2 ), d = sv( u0, v, 0.065, RAMP.h * ( i / N ) ** 2 );
			SI.push( a, b, c, a, c, d );

		}

		for ( const v of [ - hw, hw ] ) { const a = sv( RAMP.len, v, 0.065, RAMP.h ), b = sv( RAMP.len + RAMP.back, v, 0, 0 ), c = sv( RAMP.len, v, 0, 0 ); SI.push( a, b, c ); }
		{ const a = sv( RAMP.len, - hw, 0.065, RAMP.h ), b = sv( RAMP.len, hw, 0.065, RAMP.h ), c = sv( RAMP.len + RAMP.back, hw, 0, 0 ), d = sv( RAMP.len + RAMP.back, - hw, 0, 0 ); SI.push( a, b, c, a, c, d ); }
		const side = new THREE.BufferGeometry();
		side.setAttribute( 'position', new THREE.Float32BufferAttribute( S, 3 ) );
		side.setAttribute( 'uv', new THREE.Float32BufferAttribute( SU, 2 ) );
		side.setIndex( SI ); side.computeVertexNormals();
		const chevron = canvasTex( 256, 256, ( x, s ) => {

			x.fillStyle = '#3c3d40'; x.fillRect( 0, 0, s, s );
			for ( let i = 0; i < 9000; i ++ ) { x.fillStyle = `rgba(255,255,255,${ Math.random() * 0.08 })`; x.fillRect( Math.random() * s, Math.random() * s, 2, 2 ); }
			// yellow chevrons pointing up the ramp, black and yellow edges
			x.fillStyle = '#f2c230';
			x.beginPath(); x.moveTo( s * 0.18, s * 0.95 ); x.lineTo( s * 0.5, s * 0.6 ); x.lineTo( s * 0.82, s * 0.95 ); x.lineTo( s * 0.82, s * 0.8 ); x.lineTo( s * 0.5, s * 0.45 ); x.lineTo( s * 0.18, s * 0.8 ); x.fill();
			for ( let k = 0; k < 4; k ++ ) { x.fillStyle = k % 2 ? '#111' : '#f2c230'; x.fillRect( 0, k * s / 4, s * 0.06, s / 4 ); x.fillRect( s * 0.94, ( ( k + 1 ) % 4 ) * s / 4, s * 0.06, s / 4 ); }

		} );
		const hazard = canvasTex( 128, 128, ( x, s ) => { x.fillStyle = '#f2c230'; x.fillRect( 0, 0, s, s ); x.fillStyle = '#151515'; for ( let k = - 2; k < 4; k ++ ) { x.beginPath(); x.moveTo( k * s / 2, s ); x.lineTo( k * s / 2 + s / 4, s ); x.lineTo( k * s / 2 + s / 4 + s, 0 ); x.lineTo( k * s / 2 + s, 0 ); x.fill(); } } );
		const mf = new THREE.Mesh( face, new THREE.MeshStandardMaterial( { map: chevron, roughness: 0.85, side: THREE.DoubleSide } ) );
		const ms = new THREE.Mesh( side, new THREE.MeshStandardMaterial( { map: hazard, roughness: 0.7, side: THREE.DoubleSide } ) );
		this.group.add( mf, ms );
		// two tall flags at the lip so the kicker shows from far away down the runway
		const pole = new THREE.CylinderGeometry( 0.08, 0.08, 6, 6 ).translate( 0, 3, 0 );
		const flag = new THREE.PlaneGeometry( 1.6, 1 ).translate( 0.8, 5.4, 0 );
		const pm = new THREE.MeshStandardMaterial( { color: 0xdddddd } ), fm = new THREE.MeshStandardMaterial( { color: 0xff6a00, side: THREE.DoubleSide, emissive: 0x401800 } );
		for ( const v of [ - hw - 1, hw + 1 ] ) {

			const x = r.lx - r.dz * v, z = r.lz + r.dx * v;
			const g = new THREE.Group(); g.add( new THREE.Mesh( pole, pm ), new THREE.Mesh( flag, fm ) );
			g.position.set( x, hY( x, z ), z );
			this.group.add( g );

		}

	}

	buildCourses() {

		const spots = [];
		for ( const id of Object.keys( COURSES ) ) this.buildCourse( id, spots );
		const geo = coneGeometry();
		const mesh = new THREE.InstancedMesh( geo, new THREE.MeshLambertMaterial( { vertexColors: true } ), spots.length );
		mesh.frustumCulled = false;
		this.coneMesh = mesh;
		this.cones = spots.map( ( [ x, z ], i ) => {

			const c = { x, z, y: this.hY( x, z ), h: 0.75, r: 0.22, i, x0: x, z0: z, down: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), t: 0 };
			c.fell = ( dx, dz ) => this.knock( c, dx, dz );
			this.placeCone( c );
			return c;

		} );
		this.group.add( mesh );

	}

	buildCourse( id, spots ) {

		const D = COURSES[ id ], W = this.world, hY = this.hY, C = coursePath( id );
		const n = C.length, feet = planeFeet();
		const nearPath = ( x, z, d ) => { for ( const p of C ) if ( ( p[ 0 ] - x ) ** 2 + ( p[ 1 ] - z ) ** 2 < d * d ) return true; return false; };
		const inDonut = ( x, z ) => D.donuts.some( d => Math.hypot( x - d[ 0 ], z - d[ 1 ] ) < d[ 2 ] + 7 );
		const underPlane = ( x, z ) => feet.some( f => Math.hypot( x - f[ 0 ], z - f[ 1 ] ) < f[ 2 ] + 0.8 );
		const skip = ( x, z ) => D.skip( x, z ) || inDonut( x, z );
		// painted edge lines (white) and the start line (chequered)
		const Wb = new Builder( W, 4 );
		for ( const sg of [ - 1, 1 ] ) {

			const edge = C.map( ( p, i ) => { const a = C[ ( i - 1 + n ) % n ], b = C[ ( i + 1 ) % n ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1; return [ p[ 0 ] + ( b[ 1 ] - a[ 1 ] ) / l * 6.2 * sg, p[ 1 ] - ( b[ 0 ] - a[ 0 ] ) / l * 6.2 * sg ]; } );
			edge.push( edge[ 0 ] );
			let run = [];
			const flush = () => { if ( run.length > 1 ) Wb.strip( run, - 0.12, 0.12, 0.12, 3, hY ); run = []; };
			for ( const e of edge ) { if ( skip( e[ 0 ], e[ 1 ] ) || nearPath( e[ 0 ], e[ 1 ], 5.5 ) ) flush(); else run.push( e ); }
			flush();

		}

		const m = up( Wb.mesh( this.mats.white, 5 ) );
		if ( m ) this.group.add( m );
		const a = C[ 0 ], b = C[ 1 ];
		const yaw = Math.atan2( - ( b[ 1 ] - a[ 1 ] ), b[ 0 ] - a[ 0 ] );
		const chk = canvasTex( 256, 32, ( x ) => { for ( let i = 0; i < 16; i ++ ) for ( let j = 0; j < 2; j ++ ) { x.fillStyle = ( i + j ) % 2 ? '#111' : '#f4f4f0'; x.fillRect( i * 16, j * 16, 16, 16 ); } }, false );
		const sl = new THREE.Mesh( new THREE.PlaneGeometry( 1.5, 12.4 ).rotateX( - Math.PI / 2 ).rotateY( yaw ), new THREE.MeshLambertMaterial( { map: chk, polygonOffset: true, polygonOffsetFactor: - 1.5, polygonOffsetUnits: - 10 } ) );
		chk.rotation = Math.PI / 2; chk.center.set( 0.5, 0.5 );
		sl.position.set( a[ 0 ], hY( a[ 0 ], a[ 1 ] ) + 0.13, a[ 1 ] );
		this.group.add( sl );
		// big painted course name on the concrete
		const [ text, lx, lz ] = D.label, lw = text.length * 4.6;
		const name = new THREE.Mesh( new THREE.PlaneGeometry( lw, 11 ).rotateX( - Math.PI / 2 ), new THREE.MeshLambertMaterial( { map: textTex( text, '#f2f2ec', Math.round( lw * 17 ), 192, 'bold 150px Arial' ), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 1.5, polygonOffsetUnits: - 10 } ) );
		name.position.set( lx, hY( lx, lz ) + 0.12, lz );
		name.renderOrder = 6; name.userData.sh = 1;
		this.group.add( name );

		// cones: along both edges every 9 m (none inside the planes' gear and engines), the slalom pylons, a ring
		// of them round each donut pylon
		const mine = [];
		for ( const sg of [ - 1, 1 ] ) for ( let i = 0; i < n; i += 3 ) {

			const p = C[ i ], q = C[ ( i - 1 + n ) % n ], r = C[ ( i + 1 ) % n ], L = Math.hypot( r[ 0 ] - q[ 0 ], r[ 1 ] - q[ 1 ] ) || 1;
			const x = p[ 0 ] + ( r[ 1 ] - q[ 1 ] ) / L * 6.8 * sg, z = p[ 1 ] - ( r[ 0 ] - q[ 0 ] ) / L * 6.8 * sg;
			if ( skip( x, z ) || underPlane( x, z ) || nearPath( x, z, 6.2 ) ) continue;
			if ( mine.some( s => ( s[ 0 ] - x ) ** 2 + ( s[ 1 ] - z ) ** 2 < 16 ) ) continue;
			mine.push( [ x, z ] );

		}

		for ( const s of D.slalom ) mine.push( s );
		for ( const d of D.donuts ) {

			for ( let k = 0; k < 6; k ++ ) mine.push( [ d[ 0 ] + Math.cos( k / 6 * 6.283 ) * 1.4, d[ 1 ] + Math.sin( k / 6 * 6.283 ) * 1.4 ] );
			mine.push( [ d[ 0 ], d[ 1 ] ] );

		}

		spots.push( ...mine );

	}

	placeCone( c ) {

		c.pos.set( c.x0, c.y, c.z0 ); c.q.identity(); c.x = c.x0; c.z = c.z0; c.down = false;
		this.coneMesh.setMatrixAt( c.i, new THREE.Matrix4().compose( c.pos, c.q, ONE ) );
		this.coneMesh.instanceMatrix.needsUpdate = true;

	}

	knock( c, dx, dz ) {

		if ( c.down ) return;
		c.down = true; c.t = 0;
		const v = this.vehicle, sp = v ? Math.hypot( v.vel.x, v.vel.z ) : 8;
		c.vel.set( dx * sp * 0.9 + ( Math.random() - 0.5 ) * 2, 2 + sp * 0.12, dz * sp * 0.9 + ( Math.random() - 0.5 ) * 2 );
		c.w.set( Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5 ).normalize().multiplyScalar( 6 + sp * 0.4 );
		this.flying.push( c );
		if ( this.onCone ) this.onCone( c );

	}

	animateCones( dt, px, pz ) {

		if ( ! this.coneMesh ) return;
		const m = new THREE.Matrix4(), dq = new THREE.Quaternion();
		let dirty = false;
		for ( let k = this.flying.length - 1; k >= 0; k -- ) {

			const c = this.flying[ k ];
			c.t += dt;
			c.vel.y -= 9.81 * dt;
			c.pos.addScaledVector( c.vel, dt );
			const g = this.hY( c.pos.x, c.pos.z ) + 0.12;
			if ( c.pos.y < g ) { c.pos.y = g; c.vel.y = Math.abs( c.vel.y ) * 0.3; c.vel.x *= 0.7; c.vel.z *= 0.7; c.w.multiplyScalar( 0.6 ); }
			const wl = c.w.length();
			if ( wl > 1e-3 ) { dq.setFromAxisAngle( c.w.clone().divideScalar( wl ), wl * dt ); c.q.premultiply( dq ); }
			this.coneMesh.setMatrixAt( c.i, m.compose( c.pos, c.q, ONE ) );
			dirty = true;
			// back on its spot after a while, when the car is not right there
			if ( c.t > 10 && Math.hypot( px - c.x0, pz - c.z0 ) > 30 ) { this.flying.splice( k, 1 ); this.placeCone( c ); }

		}

		if ( dirty ) this.coneMesh.instanceMatrix.needsUpdate = true;

	}

	// every cone back up (a new run of the course)
	resetCones() {

		for ( const c of this.flying ) this.placeCone( c );
		this.flying.length = 0;

	}

	buildPlanes() {

		const parts = [];
		this.planeBoxes = [];
		for ( const [ x0, z0, liv, yaw ] of PLANES ) {

			const p = buildA220( LIVERIES[ liv ] );
			let x = x0, z = z0, ry = Math.PI / 2; // nose (+x) to the north (-z)
			if ( yaw === 'ramp' ) {

				// nose towards the kicker, on the runway centre line
				const r = this.rd, d = RAMP.back + RAMP_PLANE + 19.35;
				x = r.lx + r.dx * d; z = r.lz + r.dz * d;
				ry = Math.atan2( r.dz, - r.dx );

			}

			p.position.set( x, this.hY( x, z ) + 0.065, z );
			p.rotation.y = ry;
			this.group.add( p );
			p.updateMatrixWorld( true );
			p.traverse( o => { if ( o.isMesh && o.userData.solid ) { const g = o.geometry.clone().toNonIndexed(); for ( const k of Object.keys( g.attributes ) ) if ( k !== 'position' ) g.deleteAttribute( k ); g.applyMatrix4( o.matrixWorld ); parts.push( g ); } } );
			this.planeBoxes.push( new THREE.Box3().setFromObject( p ) );

		}

		if ( parts.length ) this.planeBVH = new MeshBVH( mergeGeometries( parts ) );

	}

}

const ONE = new THREE.Vector3( 1, 1, 1 );

// every triangle facing up (the strips come out either way round); lit from above, not from below
function up( m ) {

	if ( ! m ) return m;
	const g = m.geometry, P = g.attributes.position, I = g.index.array;
	const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
	for ( let k = 0; k < I.length; k += 3 ) {

		a.fromBufferAttribute( P, I[ k ] ); b.fromBufferAttribute( P, I[ k + 1 ] ); c.fromBufferAttribute( P, I[ k + 2 ] );
		const ny = ( b.z - a.z ) * ( c.x - a.x ) - ( b.x - a.x ) * ( c.z - a.z );
		if ( ny < 0 ) { const t = I[ k + 1 ]; I[ k + 1 ] = I[ k + 2 ]; I[ k + 2 ] = t; }

	}

	g.index.needsUpdate = true;
	g.computeVertexNormals();
	return m;

}
const idle = () => new Promise( r => setTimeout( r, 0 ) );

function resample( L, step ) {

	const out = [ [ L[ 0 ][ 0 ], L[ 0 ][ 1 ] ] ];
	let carry = step;
	for ( let i = 0; i + 1 < L.length; i ++ ) {

		const a = L[ i ], b = L[ i + 1 ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
		let s = carry;
		while ( s <= l ) { out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / l, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / l ] ); s += step; }
		carry = s - l;

	}

	return out;

}

// a polygon triangulated and split to ~12 m triangles, draped with yAt
function polygon( B, pts, lift, yAt ) {

	const V = pts.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) );
	const tris = THREE.ShapeUtils.triangulateShape( V, [] );
	const key = new Map();
	const vid = a => { const k = a[ 0 ].toFixed( 2 ) + ',' + a[ 1 ].toFixed( 2 ); let i = key.get( k ); if ( i === undefined ) { i = B.v( a[ 0 ], a[ 1 ], lift, yAt ); key.set( k, i ); } return i; };
	const mid = ( a, b ) => [ ( a[ 0 ] + b[ 0 ] ) / 2, ( a[ 1 ] + b[ 1 ] ) / 2 ];
	const d2 = ( a, b ) => ( a[ 0 ] - b[ 0 ] ) ** 2 + ( a[ 1 ] - b[ 1 ] ) ** 2;
	const split = ( a, b, c, depth ) => {

		const ab = d2( a, b ), bc = d2( b, c ), ca = d2( c, a ), m = Math.max( ab, bc, ca );
		if ( m < 144 || depth > 14 ) { B.i.push( vid( a ), vid( c ), vid( b ) ); return; }
		if ( m === ab ) { const q = mid( a, b ); split( a, q, c, depth + 1 ); split( q, b, c, depth + 1 ); }
		else if ( m === bc ) { const q = mid( b, c ); split( a, b, q, depth + 1 ); split( a, q, c, depth + 1 ); }
		else { const q = mid( c, a ); split( a, b, q, depth + 1 ); split( q, b, c, depth + 1 ); }

	};

	for ( const t of tris ) split( pts[ t[ 0 ] ], pts[ t[ 1 ] ], pts[ t[ 2 ] ], 0 );

}

// a traffic cone: orange, two white reflective bands, a square black foot
export function coneGeometry() {

	const body = new THREE.CylinderGeometry( 0.035, 0.17, 0.7, 14, 14, true ).translate( 0, 0.39, 0 );
	const foot = new THREE.BoxGeometry( 0.42, 0.04, 0.42 ).translate( 0, 0.02, 0 );
	const col = ( g, f ) => { const p = g.attributes.position, c = []; for ( let i = 0; i < p.count; i ++ ) c.push( ...f( p.getY( i ) ) ); g.setAttribute( 'color', new THREE.Float32BufferAttribute( c, 3 ) ); };
	const O = new THREE.Color( 0xff5a0a ).toArray(), Wt = new THREE.Color( 0xf4f4f4 ).toArray(), K = new THREE.Color( 0x1a1a1a ).toArray();
	col( body, y => ( y > 0.42 && y < 0.53 ) || ( y > 0.6 && y < 0.67 ) ? Wt : O );
	col( foot, () => K );
	const b = body.toNonIndexed(), f = foot.toNonIndexed();
	f.deleteAttribute( 'uv' ); b.deleteAttribute( 'uv' );
	const g = mergeGeometries( [ b, f ] );
	g.computeVertexNormals();
	return g;

}
