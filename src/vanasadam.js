import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder, DROP_DECKS } from './roads.js';
import { coneGeometry } from './airport.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Silja, SILJA, shipW, shipLineY, STERN, DECK_HALF, DOOR_HALF } from './silja.js';

// Vanasadam (Tallinn's Old City Harbour), Martin 6 Dec 2026:
//   - Admirali sild, the white swing footbridge over the Admiralty basin canal (2021, 44 m swing span, 7 m wide, central
//     pier, a slender mast over the pivot; measured here off the 10 cm orthophoto and the lidar surface model: north end
//     x 1218.6 z -772, south end x 1236.4 z -727, pivot and mast 16 m from the north end, deck about 1 m over the quays,
//     mast top about 15 m above the sea). It carries bikes, and a car fits: the deck is drivable, the side girders are solid.
//   - two ferries at their berths: Silja Europa (Tallink livery) at the D-terminal's east berth where Tallink's Helsinki
//     ships lie, Isabella (Viking Line) at the A-terminal's Viking berth; positions and headings read off the 2023 orthophoto
//     (public/models/ship_*.glb from scripts/models/build-harbour.mjs: bow +x, keel at -draft, so y = sea level)
//   - Scania Touring coaches on the yard's coach lanes north of the check-in booths (public/models/bus_touring.glb: a light
//     stand-in, ~9 000 triangles in one mesh)
//   - "Sadama gymkhana": a cone course with painted lines on the D-terminal's marshalling yard (the queue lanes of the
//     Helsinki ferries), laid along the lanes.
// Physics hooks wrap world.ground / treesNear / closest like airport.js does.

const BR = { a: [ 1218.6, - 772 ], b: [ 1236.4, - 727 ], w: 6.4, pivot: 16.4, mast: 13.5, rise: 0.9 };
// the map's own footbridge deck along the same line (a flat slab at 2.66 m that stood up out of both quays) is dropped
DROP_DECKS.push( P => {

	const ax = BR.a[ 0 ], az = BR.a[ 1 ], L = Math.hypot( BR.b[ 0 ] - ax, BR.b[ 1 ] - az ), ux = ( BR.b[ 0 ] - ax ) / L, uz = ( BR.b[ 1 ] - az ) / L;
	for ( let k = 0; k < P.length; k += 3 ) {

		const dx = P[ k ] - ax, dz = P[ k + 1 ] - az, s = dx * ux + dz * uz;
		if ( Math.abs( - dx * uz + dz * ux ) > 4 || s < - 15 || s > L + 15 ) return false;

	}

	return true;

} );
const CENTRE = new THREE.Vector2( 1600, - 850 ), BUILD_R = 1400, SHOW_R = 2000;

// [ file, x, z, heading of the bow (deg, 0 = east, 90 = north), beam squeeze (hull width of the model against the real ship) ]
const SHIPS = [ [ 'ship_silja.glb', SILJA.x, SILJA.z, SILJA.hd, SILJA.squeeze ], [ 'ship_isabella.glb', 1412, - 888, 19.5, 27.6 / 28 ] ];
// coaches: x, z, heading (deg) of the front, in a row on the coach lanes
const BUSES = [ 0, 1, 2, 3 ].map( i => [ 2110 - i * 1.28, - 1020 + i * 4.31, - 16.5 ] );
const BUS_R = 420;

// ---------- the cone course: a frame along the yard's lanes ----------
const YC = [ 1965, - 890 ], YU = [ 0.658, - 0.752 ], YV = [ 0.752, 0.658 ];
const yard = ( u, v ) => [ YC[ 0 ] + u * YU[ 0 ] + v * YV[ 0 ], YC[ 1 ] + u * YU[ 1 ] + v * YV[ 1 ] ];
function arc( out, cu, cv, r, a0, a1, step = 3 ) {

	const n = Math.max( 2, Math.ceil( Math.abs( a1 - a0 ) * Math.PI / 180 * r / step ) );
	for ( let i = 1; i <= n; i ++ ) { const a = ( a0 + ( a1 - a0 ) * i / n ) * Math.PI / 180; out.push( [ cu + Math.cos( a ) * r, cv + Math.sin( a ) * r ] ); }

}

// Martin, 6 Dec 2026: the course goes on board. From the yard it runs west to Silja Europa's linkspan, up the ramp through the
// stern door, a slalom down the car deck, a U-turn at its forward end, back out and over the yard to the start. Lanes on board at
// ship frame z +6 (in, the east side) and -6 (out), through the door at +2.5 / -2.5 (the door is 9.2 m wide).
const SHIP_SL = [ 30, 45, 60, 75 ]; // slalom pylons on the car deck, metres forward of the transom, on the in-lane
export const SADAM_COURSE = {
	id: 'sadam-laev', name: 'Sadama gymkhana', label: 'SADAMA GYMKHANA', gw: 11,
	intro: 'Koonustega rada Vanasadamas: slaalom ja täisring D-terminali ootealal, siis üle linkspani Silja Europa autotekile, slaalom laevas, tagasipööre teki eesotsas ja tagasi kaile. Kollased jooned näitavad rada. Iga maha sõidetud koonus lisab ajale ühe sekundi.',
	slalom: [ - 18, - 6, 6, 18 ].map( u => [ u, 26 ] ),
	donuts: [ [ - 8, - 8, 10 ] ],
	ship: SHIP_SL.map( ( x, i ) => shipW( STERN + x, 6 - ( i % 2 ? 1.6 : - 1.6 ) ) ),
	// world points of the lap
	points() {

		const Y = [ [ - 30, 26 ], [ - 26, 26 ] ];
		this.slalom.forEach( ( [ u ], i ) => Y.push( [ u, i % 2 ? 20 : 32 ] ) );
		Y.push( [ 28, 26 ] );
		arc( Y, 30, 4, 22, 90, - 90 );                 // hairpin round the north-east end
		Y.push( [ 15, - 18 ], [ 2, - 18 ] );
		arc( Y, - 8, - 8, 10, - 90, - 450 );           // a full circle round the pylon
		Y.push( [ - 20, - 18 ], [ - 35, - 18 ] );
		const P = Y.map( ( [ u, v ] ) => yard( u, v ) );
		// round the south tip of the berths' basin (it reaches to z -785) to the linkspan, in through the door on the east lane,
		// down the deck past the slalom pylons
		const S = ( x, z ) => P.push( shipW( STERN + x, z ) );
		P.push( [ 1885, - 808 ], [ 1810, - 774 ], [ 1730, - 768 ], [ 1700, - 768 ] );
		S( - 66, 2.5 ); S( - 52, 2.5 ); S( - 40, 2.5 ); S( - 26, 2.5 ); S( - 12, 2.5 ); S( 2, 2.5 ); S( 8, 2.5 ); S( 20, 6 );
		SHIP_SL.forEach( ( x, i ) => S( x, 6 + ( i % 2 ? 1.6 : - 1.6 ) ) ); // passing on the other side of each pylon
		S( 90, 6 ); S( 104, 6 );
		// the U-turn at the forward end (radius 6 round frame x STERN + 110)
		const T = [];
		arc( T, 110, 0, 6, 90, - 90, 2 );
		T.forEach( ( [ x, z ] ) => S( x, z ) );
		S( 100, - 6 ); S( 60, - 6 ); S( 20, - 6 ); S( 8, - 2.5 ); S( 2, - 2.5 ); S( - 12, - 2.5 ); S( - 26, - 2.5 ); S( - 40, - 2.5 ); S( - 56, - 2.5 ); S( - 72, - 2.5 );
		// out on the west lane, round south of the way in and back up the yard to the start
		P.push( [ 1690, - 750 ], [ 1760, - 752 ], [ 1880, - 756 ], [ 1950, - 780 ], [ 1960, - 820 ] );
		P.push( yard( - 45, 26 ) );
		return P;

	},
};

let pathCache = null;
function coursePath() {

	if ( pathCache ) return pathCache;
	let Q = SADAM_COURSE.points();
	const st = yard( - 30, 26 );
	for ( let it = 0; it < 2; it ++ ) {

		const R = [];
		for ( let i = 0; i < Q.length; i ++ ) {

			const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ];
			R.push( [ a[ 0 ] * 0.75 + b[ 0 ] * 0.25, a[ 1 ] * 0.75 + b[ 1 ] * 0.25 ], [ a[ 0 ] * 0.25 + b[ 0 ] * 0.75, a[ 1 ] * 0.25 + b[ 1 ] * 0.75 ] );

		}

		Q = R;

	}

	// start at the first point, world coordinates, resampled at 3 m
	let k0 = 0, bd = Infinity;
	Q.forEach( ( q, i ) => { const d = ( q[ 0 ] - st[ 0 ] ) ** 2 + ( q[ 1 ] - st[ 1 ] ) ** 2; if ( d < bd ) { bd = d; k0 = i; } } );
	Q = Q.slice( k0 ).concat( Q.slice( 0, k0 ) );
	const out = [];
	let carry = 0;
	for ( let i = 0; i < Q.length; i ++ ) {

		const a = Q[ i ], b = Q[ ( i + 1 ) % Q.length ], L = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
		let s = carry;
		while ( s < L ) { out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / L, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / L ] ); s += 3; }
		carry = s - L;

	}

	return ( pathCache = out );

}

// the course for the game's circuit machinery (gates, laps, ghost, leaderboards), like airport.js gymkhanaTracks
export function sadamTracks( hY ) {

	const C = coursePath(), pts = [];
	for ( const [ x, z ] of C ) { const sx = shipX( x, z ); pts.push( + x.toFixed( 2 ), + z.toFixed( 2 ), + ( sx !== null ? shipLineY( sx ) : hY ? hY( x, z ) : 2.5 ).toFixed( 2 ) ); }
	let len = 0;
	for ( let i = 0; i < C.length; i ++ ) { const a = C[ i ], b = C[ ( i + 1 ) % C.length ]; len += Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); }
	const gates = [];
	for ( let k = 0; k < C.length; k += 12 ) if ( C.length - k > 6 ) gates.push( k );
	return [ { id: SADAM_COURSE.id, name: SADAM_COURSE.name, intro: SADAM_COURSE.intro, len: Math.round( len ), pts, gates, gw: SADAM_COURSE.gw, noArrows: true, gym: true } ];

}

// a point's ship frame x when it lies on the drive into the ship (within the door's width of the axis, aft of the forward
// bulkhead, at most 50 m aft of the transom), else null
function shipX( x, z ) {

	const [ ox, oz ] = shipW( 0, 0 ), [ bx, bz ] = shipW( 1, 0 ), ux = bx - ox, uz = bz - oz, dx = x - ox, dz = z - oz;
	const lx = dx * ux + dz * uz, lz = - dx * uz + dz * ux;
	return lx > STERN - 50 && lx < 40 && Math.abs( lz ) < ( lx > STERN ? DECK_HALF : DOOR_HALF + 1 ) ? lx : null;

}

function canvasTex( w, h, draw ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	return t;

}

function up( m ) {

	if ( ! m ) return m;
	const g = m.geometry, P = g.attributes.position, I = g.index.array;
	const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
	for ( let k = 0; k < I.length; k += 3 ) {

		a.fromBufferAttribute( P, I[ k ] ); b.fromBufferAttribute( P, I[ k + 1 ] ); c.fromBufferAttribute( P, I[ k + 2 ] );
		if ( ( b.z - a.z ) * ( c.x - a.x ) - ( b.x - a.x ) * ( c.z - a.z ) < 0 ) { const t = I[ k + 1 ]; I[ k + 1 ] = I[ k + 2 ]; I[ k + 2 ] = t; }

	}

	g.index.needsUpdate = true; g.computeVertexNormals();
	return m;

}

const ONE = new THREE.Vector3( 1, 1, 1 );

export class Vanasadam {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		this.group.visible = false;
		scene.add( this.group );
		this.state = 0;
		this.cones = []; this.flying = []; this.coneBox = [ 0, 0, - 1, - 1 ];
		this.vehicle = null; this.onCone = null;
		this.solids = []; // [ bounds tree, box ]: the bridge's parapets, the coaches, the ferry's car deck
		this.silja = new Silja( world ); this.group.add( this.silja.group );
		// the bridge's frame
		const [ ax, az ] = BR.a, [ bx, bz ] = BR.b, L = Math.hypot( bx - ax, bz - az );
		this.br = { ax, az, ux: ( bx - ax ) / L, uz: ( bz - az ) / L, L, y0: 0, y1: 0, ready: false };
		this.hook();

	}

	// height of the yard (the streets there are its lanes): what the cones and the paint lie on
	hY( x, z ) { return this.world.ground( x, z, 1e4 ); }

	// the bridge deck under (x, z): its top, or null off it
	deckY( x, z ) {

		const b = this.br;
		if ( ! b.ready ) return null;
		const dx = x - b.ax, dz = z - b.az, s = dx * b.ux + dz * b.uz, t = - dx * b.uz + dz * b.ux;
		if ( s < - 0.5 || s > b.L + 0.5 || Math.abs( t ) > BR.w / 2 ) return null;
		const f = Math.min( 1, Math.max( 0, s / b.L ) );
		return b.y0 + ( b.y1 - b.y0 ) * f + BR.rise * Math.sin( Math.PI * f );

	}

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), treesNear = W.treesNear.bind( W ), closest = W.closest.bind( W ), surface = W.surface.bind( W );
		W.ground = ( x, z, yRef ) => {

			const d = me.deckY( x, z );
			if ( d !== null && ( yRef === undefined || yRef > d - 2.5 ) ) return d;
			const f = me.silja.built ? me.silja.floorY( x, z ) : null;
			if ( f !== null && ( yRef === undefined || yRef > f - 2.5 ) ) return f;
			return ground( x, z, yRef );

		};

		W.surface = ( x, z ) => me.deckY( x, z ) !== null || ( me.silja.built && me.silja.floorY( x, z ) !== null ) ? 1 : surface( x, z );

		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			if ( me.courseDone && x > me.coneBox[ 0 ] - r && x < me.coneBox[ 2 ] + r && z > me.coneBox[ 1 ] - r && z < me.coneBox[ 3 ] + r ) for ( const c of me.cones ) if ( ! c.down && Math.abs( c.x - x ) < r && Math.abs( c.z - z ) < r ) out.push( c );
			return out;

		};

		const tmp = {}, tp = new THREE.Vector3();
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			for ( const [ bvh, box ] of me.solids ) {

				if ( box.distanceToPoint( p ) > ( best ? best.distance : maxD ) ) continue;
				const h = bvh.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) { best = { point: tp.copy( h.point ).clone(), distance: h.distance }; if ( target ) target.copy( h.point ); }

			}

			return best;

		};

	}

	// something the car hits: a geometry (positions only) -> a bounds tree
	addSolid( geos ) {

		const sg = mergeGeometries( geos.map( g => { const n = g.index ? g.toNonIndexed() : g; for ( const k of Object.keys( n.attributes ) ) if ( k !== 'position' ) n.deleteAttribute( k ); return n; } ) );
		const bvh = new MeshBVH( sg ); sg.boundsTree = bvh;
		sg.computeBoundingBox();
		this.solids.push( [ bvh, sg.boundingBox.clone().expandByScalar( 1 ) ] );

	}

	pending( x, z ) { return this.state !== 2 && Math.hypot( x - CENTRE.x, z - CENTRE.y ) < BUILD_R * 0.5; }

	update( dt, x, z ) {

		const d = Math.hypot( x - CENTRE.x, z - CENTRE.y );
		if ( d < BUILD_R ) {

			// each part waits for its own streets (their heights): the quays of the canal, the yard's lanes
			const R = this.world.roads;
			const ready = P => R && P.every( ( [ px, pz ] ) => { const r = R.rasterAt( px, pz ); return r && r[ 0 ].shaped; } );
			try {

				if ( ! this.bridgeDone && ready( [ BR.a, BR.b ] ) ) { this.bridgeDone = true; this.buildBridge(); }
				if ( ! this.silja.built && ready( [ this.silja.w( - 140, 0 ), this.silja.w( - 100, 0 ) ] ) ) { this.silja.built = true; this.addSolid( this.silja.build() ); }
				if ( ! this.courseDone && this.silja.built && ready( [ yard( - 40, 0 ), yard( 40, 0 ), yard( 0, 30 ), yard( 0, - 30 ), shipW( STERN - 40, 0 ) ] ) ) { this.courseDone = true; this.buildCourse(); }

			} catch ( e ) { console.warn( 'vanasadam', e ); }
			if ( this.bridgeDone && this.courseDone && this.silja.built ) this.state = 2;

		}

		if ( d < BUILD_R && ! this.shipsAsked ) { this.shipsAsked = true; this.loadModels(); }
		if ( this.buses ) this.buses.visible = Math.hypot( x - BUSES[ 0 ][ 0 ], z - BUSES[ 0 ][ 1 ] ) < BUS_R;
		this.group.visible = d < SHOW_R;
		this.animateCones( dt, x, z );

	}

	// ---------- the ferries and the coaches ----------
	loadModels() {

		const L = new GLTFLoader(); L.setMeshoptDecoder( MeshoptDecoder );
		const get = f => new Promise( ( ok, no ) => L.load( './models/' + f, g => ok( g.scene ), undefined, no ) );
		for ( const [ f, x, z, hd, squeeze ] of SHIPS ) get( f ).then( o => {

			o.rotation.y = hd * Math.PI / 180;
			o.scale.set( 1, 1, squeeze );
			o.position.set( x, 0, z ); // the keel is at -draft in the file: y 0 is the waterline (sea level)
			o.traverse( m => { if ( m.isMesh ) { m.castShadow = true; m.receiveShadow = true; if ( m.material ) m.material.side = THREE.FrontSide; } } );
			this.group.add( o );
			if ( f === 'ship_silja.glb' ) this.silja.clip( o );

		} ).catch( e => console.warn( 'ship', f, e ) );
		get( 'bus_touring.glb' ).then( o => {

			// one InstancedMesh per part of the coach, all four coaches in it
			o.updateMatrixWorld( true );
			const g = new THREE.Group(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3( 0, 1, 0 );
			const place = BUSES.map( ( [ x, z, hd ] ) => new THREE.Matrix4().compose( new THREE.Vector3( x, this.hY( x, z ) - 0.05, z ), q.clone().setFromAxisAngle( Y, hd * Math.PI / 180 ), new THREE.Vector3( 1, 1, 1 ) ) );
			o.traverse( m => {

				if ( ! m.isMesh ) return;
				// a light stand-in: one mesh, colours in the vertices, flat-shaded (scripts/models/build-harbour.mjs bake)
				const mat = new THREE.MeshLambertMaterial( { vertexColors: true, flatShading: true, side: THREE.DoubleSide } );
				const im = new THREE.InstancedMesh( m.geometry, mat, place.length );
				place.forEach( ( P, i ) => im.setMatrixAt( i, m4.multiplyMatrices( P, m.matrixWorld ) ) );
				im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
				g.add( im );

			} );
			this.buses = g; g.visible = false;
			// the coaches are solid: a box each
			this.addSolid( BUSES.map( ( [ x, z, hd ] ) => new THREE.BoxGeometry( 13.6, 3.4, 2.5 ).translate( 0, 1.7, 0 ).rotateY( hd * Math.PI / 180 ).translate( x, this.hY( x, z ), z ) ) );
			this.group.add( g );

		} ).catch( e => console.warn( 'bus', e ) );

	}

	// ---------- Admirali sild ----------
	buildBridge() {

		const W = this.world, b = this.br;
		// the span reaches from quay to quay as the harbour's water raster has them (the measured ends are within a few metres
		// of the photo the raster was read from, and a gap would drop the car into the canal): 3 m onto each quay
		let s0 = null, s1 = null, shift = 0;
		for ( let s = - 20; s <= b.L + 25; s += 0.5 ) if ( W.harbourWater( b.ax + b.ux * s, b.az + b.uz * s ) === true ) { if ( s0 === null ) s0 = s; s1 = s; }
		if ( s0 !== null ) {

			// onto each quay until the ground is up at the quay's level (the 5 m terrain slopes down to the water's edge)
			const hs = s => W.height( b.ax + b.ux * s, b.az + b.uz * s );
			let a0 = s0 - 1, a1 = s1 + 1;
			const q0 = hs( s0 - 14 ), q1 = hs( s1 + 14 );
			while ( a0 > s0 - 12 && hs( a0 ) < q0 - 0.06 ) a0 -= 0.5;
			while ( a1 < s1 + 12 && hs( a1 ) < q1 - 0.06 ) a1 += 0.5;
			a0 -= 1.5; a1 += 1.5;
			b.ax += b.ux * a0; b.az += b.uz * a0; b.L = a1 - a0; shift = a0;

		}

		// the deck meets the quay at both ends (the map's own deck there is dropped, see DROP_DECKS)
		const end = ( x, z ) => W.height( x, z ) + 0.05;
		b.y0 = end( b.ax - b.ux * 1.5, b.az - b.uz * 1.5 );
		b.y1 = end( b.ax + b.ux * ( b.L + 1.5 ), b.az + b.uz * ( b.L + 1.5 ) );
		BR.pivot -= shift;
		b.ready = true;
		const white = new THREE.MeshLambertMaterial( { color: 0xf3f4f2, emissive: 0x2c2c2a } );
		const deckM = new THREE.MeshLambertMaterial( { color: 0x8d8f90, emissive: 0x1e1e1e } );
		const concrete = new THREE.MeshLambertMaterial( { color: 0xb3b0a8, emissive: 0x26251f } );
		const cable = new THREE.MeshLambertMaterial( { color: 0xd8dadb, emissive: 0x3a3a3a } );
		const at = ( s, t, dy = 0 ) => {

			const f = Math.min( 1, Math.max( 0, s / b.L ) );
			const y = b.y0 + ( b.y1 - b.y0 ) * f + BR.rise * Math.sin( Math.PI * f );
			return new THREE.Vector3( b.ax + b.ux * s - b.uz * t, y + dy, b.az + b.uz * s + b.ux * t );

		};

		// deck: a slab 0.9 m deep under a grey walking surface, in 1 m steps along its arc
		const N = Math.ceil( b.L ), hw = BR.w / 2, top = [], ti = [], solid = [];
		for ( let i = 0; i <= N; i ++ ) {

			const s = i / N * b.L;
			top.push( ...at( s, - hw, 0.01 ).toArray(), ...at( s, hw, 0.01 ).toArray() );
			if ( i ) ti.push( i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1 );

		}

		const gTop = new THREE.BufferGeometry();
		gTop.setAttribute( 'position', new THREE.Float32BufferAttribute( top, 3 ) ); gTop.setIndex( ti );
		const mTop = up( new THREE.Mesh( gTop, deckM ) ); mTop.receiveShadow = true;
		this.group.add( mTop );
		// side girders: white boxes along both edges (0.5 m wide, from 0.8 m under the deck to 1.15 m over it), one piece a metre
		const girders = [], slabs = [];
		const segMatrix = ( p0, p1 ) => {

			const m = new THREE.Matrix4().lookAt( p0, p1, new THREE.Vector3( 0, 1, 0 ) ).multiply( new THREE.Matrix4().makeRotationY( Math.PI / 2 ) );
			return m.setPosition( p0.clone().add( p1 ).multiplyScalar( 0.5 ) );

		};

		for ( let i = 0; i < N; i ++ ) {

			const s0 = i / N * b.L, s1 = ( i + 1 ) / N * b.L;
			for ( const side of [ - 1, 1 ] ) {

				const t = side * ( hw + 0.25 ), p0 = at( s0, t ), p1 = at( s1, t );
				girders.push( new THREE.BoxGeometry( p0.distanceTo( p1 ) + 0.02, 1.95, 0.5 ).translate( 0, 0.175, 0 ).applyMatrix4( segMatrix( p0, p1 ) ) );

			}

			// the slab under the walking surface, between the girders
			const c0 = at( s0, 0 ), c1 = at( s1, 0 );
			slabs.push( new THREE.BoxGeometry( c0.distanceTo( c1 ) + 0.02, 0.8, BR.w ).translate( 0, - 0.41, 0 ).applyMatrix4( segMatrix( c0, c1 ) ) );

		}

		const gG = mergeGeometries( [ ...girders, ...slabs ].map( g => { g.deleteAttribute( 'uv' ); return g; } ) );
		const mG = new THREE.Mesh( gG, white ); mG.castShadow = true; mG.receiveShadow = true;
		this.group.add( mG );
		// the parapets are what the car hits (the slab is under the wheels)
		solid.push( ...girders.map( g => g.clone() ) );
		// the pivot: a round concrete pier from the canal bed to under the deck, a white drum on it
		const pv = at( BR.pivot, 0 );
		const pier = new THREE.Mesh( new THREE.CylinderGeometry( 3.2, 3.4, pv.y + 4, 28 ).translate( pv.x, ( pv.y - 4 ) / 2 - 0.9, pv.z ), concrete );
		this.group.add( pier );
		const drum = new THREE.Mesh( new THREE.CylinderGeometry( 2.4, 2.4, 0.6, 28 ).translate( pv.x, pv.y - 1.1, pv.z ), white );
		this.group.add( drum );
		// the mast over the pivot, beside the walkway on the canal's west side of the deck, leaning back from the span;
		// stays from its top to both ends of both girders
		const mx = at( BR.pivot, - ( hw + 0.25 ) );
		const tip = at( BR.pivot - 3, - ( hw + 0.9 ), BR.mast );
		const mastLen = mx.distanceTo( tip );
		const mastG = new THREE.CylinderGeometry( 0.18, 0.42, mastLen, 14 ).translate( 0, mastLen / 2, 0 );
		const q = new THREE.Quaternion().setFromUnitVectors( new THREE.Vector3( 0, 1, 0 ), tip.clone().sub( mx ).normalize() );
		mastG.applyQuaternion( q ); mastG.translate( mx.x, mx.y + 1.1, mx.z );
		const mast = new THREE.Mesh( mastG, white ); mast.castShadow = true;
		this.group.add( mast );
		solid.push( new THREE.CylinderGeometry( 0.45, 0.45, 3, 8 ).translate( mx.x, mx.y + 1.5, mx.z ) );
		const stays = [];
		for ( const s of [ 1.5, b.L - 1.5 ] ) for ( const side of [ - 1, 1 ] ) {

			const e = at( s, side * ( hw + 0.25 ), 1.15 ), d = tip.clone().sub( e ), l = d.length();
			const c = new THREE.CylinderGeometry( 0.05, 0.05, l, 6 ).translate( 0, l / 2, 0 );
			c.applyQuaternion( new THREE.Quaternion().setFromUnitVectors( new THREE.Vector3( 0, 1, 0 ), d.normalize() ) ); c.translate( e.x, e.y, e.z );
			c.deleteAttribute( 'uv' ); stays.push( c );

		}

		this.group.add( new THREE.Mesh( mergeGeometries( stays ), cable ) );
		// lamps on the parapets: small white posts every 8 m
		const lp = [];
		for ( let s = 4; s < b.L - 2; s += 8 ) for ( const side of [ - 1, 1 ] ) { const p = at( s, side * ( hw + 0.25 ), 1.15 ); lp.push( new THREE.CylinderGeometry( 0.06, 0.06, 1.1, 6 ).translate( p.x, p.y + 0.55, p.z ) ); }
		this.group.add( new THREE.Mesh( mergeGeometries( lp.map( g => { g.deleteAttribute( 'uv' ); return g; } ) ), white ) );
		// collision: the parapets and the foot of the mast
		this.addSolid( solid );

	}

	// ---------- the cone course ----------
	buildCourse() {

		// the course is painted yellow: the yard has its own white queue lanes under it (paint-harbour.py)
		const W = this.world, C = coursePath(), n = C.length, D = SADAM_COURSE, hY = ( x, z ) => this.hY( x, z );
		const white = new THREE.MeshLambertMaterial( { color: 0xf2c014, emissive: 0x3a2c00, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 12 } );
		const nearPath = ( x, z, d ) => { for ( const p of C ) if ( ( p[ 0 ] - x ) ** 2 + ( p[ 1 ] - z ) ** 2 < d * d ) return true; return false; };
		const dn = D.donuts.map( ( [ u, v, r ] ) => [ ...yard( u, v ), r ] );
		const inDonut = ( x, z ) => dn.some( d => Math.hypot( x - d[ 0 ], z - d[ 1 ] ) < d[ 2 ] + 7 );
		// the slalom stretch has no edge lines (the pylons are the course there)
		const sl = D.slalom.map( ( [ u, v ] ) => yard( u, v ) );
		const inSlalom = ( x, z ) => sl.some( s => Math.hypot( x - s[ 0 ], z - s[ 1 ] ) < 9 );
		const ship = D.ship, onShip = ( x, z ) => shipX( x, z ) !== null; // on board the walls are the course
		const skip = ( x, z ) => inDonut( x, z ) || inSlalom( x, z ) || onShip( x, z );
		const Wb = new Builder( W, 4 );
		for ( const sg of [ - 1, 1 ] ) {

			const edge = C.map( ( p, i ) => { const a = C[ ( i - 1 + n ) % n ], b = C[ ( i + 1 ) % n ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1; return [ p[ 0 ] + ( b[ 1 ] - a[ 1 ] ) / l * 6.2 * sg, p[ 1 ] - ( b[ 0 ] - a[ 0 ] ) / l * 6.2 * sg ]; } );
			edge.push( edge[ 0 ] );
			let run = [];
			const flush = () => { if ( run.length > 1 ) Wb.strip( run, - 0.12, 0.12, 0.03, 3, hY ); run = []; };
			for ( const e of edge ) { if ( skip( e[ 0 ], e[ 1 ] ) || nearPath( e[ 0 ], e[ 1 ], 5.5 ) ) flush(); else run.push( e ); }
			flush();

		}

		const m = up( Wb.mesh( white, 5 ) );
		if ( m ) { m.renderOrder = 3; this.group.add( m ); }
		// start line (chequered) and the course name painted on the yard
		const a = C[ 0 ], b = C[ 1 ], yaw = Math.atan2( - ( b[ 1 ] - a[ 1 ] ), b[ 0 ] - a[ 0 ] );
		const chk = canvasTex( 256, 32, x => { for ( let i = 0; i < 16; i ++ ) for ( let j = 0; j < 2; j ++ ) { x.fillStyle = ( i + j ) % 2 ? '#111' : '#f4f4f0'; x.fillRect( i * 16, j * 16, 16, 16 ); } } );
		chk.rotation = Math.PI / 2; chk.center.set( 0.5, 0.5 );
		const line = new THREE.Mesh( new THREE.PlaneGeometry( 1.5, 12.4 ).rotateX( - Math.PI / 2 ).rotateY( yaw ), new THREE.MeshLambertMaterial( { map: chk, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 12 } ) );
		line.position.set( a[ 0 ], hY( a[ 0 ], a[ 1 ] ) + 0.04, a[ 1 ] );
		this.group.add( line );
		const [ lx, lz ] = yard( 0, 4 ), lw = D.label.length * 4.4;
		const tex = canvasTex( Math.round( lw * 17 ), 160, ( x, w, h ) => { x.clearRect( 0, 0, w, h ); x.fillStyle = '#f2f2ec'; let fs = 130; x.font = `bold ${fs}px Arial`; while ( x.measureText( D.label ).width > w * 0.94 && fs > 40 ) { fs -= 6; x.font = `bold ${fs}px Arial`; } x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( D.label, w / 2, h / 2 + 6 ); } );
		const name = new THREE.Mesh( new THREE.PlaneGeometry( lw, 8 ).rotateX( - Math.PI / 2 ).rotateY( Math.atan2( - YU[ 1 ], YU[ 0 ] ) ), new THREE.MeshLambertMaterial( { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 12 } ) );
		name.position.set( lx, hY( lx, lz ) + 0.04, lz ); name.renderOrder = 6;
		this.group.add( name );
		// cones along both edges every 9 m, the slalom pylons, a ring round the donut pylon
		const spots = [];
		for ( const sg of [ - 1, 1 ] ) for ( let i = 0; i < n; i += 3 ) {

			const p = C[ i ], q = C[ ( i - 1 + n ) % n ], r = C[ ( i + 1 ) % n ], L = Math.hypot( r[ 0 ] - q[ 0 ], r[ 1 ] - q[ 1 ] ) || 1;
			const x = p[ 0 ] + ( r[ 1 ] - q[ 1 ] ) / L * 6.8 * sg, z = p[ 1 ] - ( r[ 0 ] - q[ 0 ] ) / L * 6.8 * sg;
			if ( skip( x, z ) || nearPath( x, z, 6.2 ) ) continue;
			if ( spots.some( s => ( s[ 0 ] - x ) ** 2 + ( s[ 1 ] - z ) ** 2 < 16 ) ) continue;
			spots.push( [ x, z ] );

		}

		spots.push( ...sl, ...ship, shipW( STERN + 110, 0 ) ); // the slalom pylons, on board too, and the pylon in the U-turn
		for ( const d of dn ) {

			for ( let k = 0; k < 6; k ++ ) spots.push( [ d[ 0 ] + Math.cos( k / 6 * 6.283 ) * 1.4, d[ 1 ] + Math.sin( k / 6 * 6.283 ) * 1.4 ] );
			spots.push( [ d[ 0 ], d[ 1 ] ] );

		}

		const mesh = new THREE.InstancedMesh( coneGeometry(), new THREE.MeshLambertMaterial( { vertexColors: true } ), spots.length );
		mesh.frustumCulled = false;
		this.coneMesh = mesh;
		this.cones = spots.map( ( [ x, z ], i ) => {

			const c = { x, z, y: hY( x, z ), h: 0.75, r: 0.22, i, x0: x, z0: z, down: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), t: 0 };
			c.fell = ( dx, dz ) => this.knock( c, dx, dz );
			this.placeCone( c );
			return c;

		} );
		this.group.add( mesh );
		const xs = spots.map( p => p[ 0 ] ), zs = spots.map( p => p[ 1 ] );
		this.coneBox = [ Math.min( ...xs ), Math.min( ...zs ), Math.max( ...xs ), Math.max( ...zs ) ];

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

		if ( ! this.coneMesh || ! this.flying.length ) return;
		const m = new THREE.Matrix4(), dq = new THREE.Quaternion();
		for ( let k = this.flying.length - 1; k >= 0; k -- ) {

			const c = this.flying[ k ];
			c.t += dt; c.vel.y -= 9.81 * dt; c.pos.addScaledVector( c.vel, dt );
			const g = this.hY( c.pos.x, c.pos.z ) + 0.12;
			if ( c.pos.y < g ) { c.pos.y = g; c.vel.y = Math.abs( c.vel.y ) * 0.3; c.vel.x *= 0.7; c.vel.z *= 0.7; c.w.multiplyScalar( 0.6 ); }
			const wl = c.w.length();
			if ( wl > 1e-3 ) { dq.setFromAxisAngle( c.w.clone().divideScalar( wl ), wl * dt ); c.q.premultiply( dq ); }
			this.coneMesh.setMatrixAt( c.i, m.compose( c.pos, c.q, ONE ) );
			if ( c.t > 10 && Math.hypot( px - c.x0, pz - c.z0 ) > 30 ) { this.flying.splice( k, 1 ); this.placeCone( c ); }

		}

		this.coneMesh.instanceMatrix.needsUpdate = true;

	}

	resetCones() {

		for ( const c of this.flying ) this.placeCone( c );
		this.flying.length = 0;

	}

}
