import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCar, carModelsReady } from './car.js';
import { coneGeometry } from './airport.js';
import { layout, at, headingAt, STEP, HALF, PAVED, ISLANDS } from './tabasalu-layout.js';
import { buildFlags, tickFlags } from './flags.js';
import { Batch, item, fall } from './knock.js';
import { planLine, rubberStrip } from './racingline.js';
import { TYRE_H } from './raceway.js';
import { stackPost } from './tyrescatter.js';

// Tabasalu kardirada (Harku tee 67): the karting circuit as a mode and as a place to drive around.
//   - the circuit "Tabasalu kardirada" joins the circuits (about 1 km, 7 corners, forward and reverse)
//   - red and white kerbs on the inside of every corner and on the exit of the tight ones, knockable cones at the kerb ends and
//     as braking markers, tyre walls on the outside of the corners, the start gantry and the chequered line with a painted grid
//   - the paddock west of the track is real asphalt now (the drawn ground had it as bare earth): two rows of team tents with a
//     race car in each, transporters, visitors' cars, the truck park with its three green islands, a timing cabin
// The layout (where each thing stands) is in tabasalu-layout.js, read off OpenStreetMap and the Maa- ja Ruumiamet orthophoto.
// Physics hooks as in the airport: world.ground / surface / treesNear are wrapped (the paddock asphalt, cars, tents, tyres, cones).

const BUILD_R = 650, SHOW_R = 900;
const RIB = 0.08; // the resurfaced track lies this far over the terrain. The map's own raceway road (8 m, angular, light kerbs) is not drawn
// under it (roads.hidden), so nothing else shares this layer, and the cars drive on exactly this height (W.ground hook)
const ACROSS = 8; // ribbon columns across the track, so the terrain cannot poke up between the edges
const idle = () => new Promise( r => setTimeout( r, 0 ) );
const ONE = new THREE.Vector3( 1, 1, 1 );

function canvasTex( w, h, draw, repeat = false ) {

	const c = document.createElement( 'canvas' );
	c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c );
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	return t;

}

const pavingTex = () => canvasTex( 512, 512, ( x, s ) => {

	x.fillStyle = '#a4a5a2'; x.fillRect( 0, 0, s, s );
	for ( let i = 0; i < 24000; i ++ ) { const v = ( Math.random() - 0.5 ) * 46; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; const r = Math.random() * 1.8 + 0.5; x.fillRect( Math.random() * s, Math.random() * s, r, r ); }
	// oil and tyre stains, a few cracks
	for ( let i = 0; i < 14; i ++ ) { x.fillStyle = `rgba(30,30,30,${ 0.03 + Math.random() * 0.05 })`; x.beginPath(); x.ellipse( Math.random() * s, Math.random() * s, 8 + Math.random() * 40, 5 + Math.random() * 18, Math.random() * 3, 0, 7 ); x.fill(); }
	x.strokeStyle = 'rgba(40,40,40,0.18)'; x.lineWidth = 1;
	for ( let i = 0; i < 6; i ++ ) { x.beginPath(); let px = Math.random() * s, py = Math.random() * s; x.moveTo( px, py ); for ( let k = 0; k < 6; k ++ ) { px += ( Math.random() - 0.4 ) * 60; py += ( Math.random() - 0.5 ) * 60; x.lineTo( px, py ); } x.stroke(); }

}, true );

// the track surface: u across (0..1), v along (8 m). Worn grey asphalt, two darker rubbered lines and lighter dust at the edges
const trackTex = () => canvasTex( 128, 256, ( x, w, h ) => {

	x.fillStyle = '#5c5d61'; x.fillRect( 0, 0, w, h ); // (#3d3e42 drew nearly black under the noon sun's tone curve)
	for ( let i = 0; i < 5200; i ++ ) { const v = ( Math.random() - 0.5 ) * 44; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; x.fillRect( Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5 ); }
	for ( const c of [ 0.3, 0.7 ] ) { const g = x.createLinearGradient( ( c - 0.12 ) * w, 0, ( c + 0.12 ) * w, 0 ); g.addColorStop( 0, 'rgba(10,10,12,0)' ); g.addColorStop( 0.5, 'rgba(10,10,12,0.34)' ); g.addColorStop( 1, 'rgba(10,10,12,0)' ); x.fillStyle = g; x.fillRect( 0, 0, w, h ); }
	for ( const e of [ 0, 1 ] ) { const g = x.createLinearGradient( e ? w : 0, 0, e ? w * 0.86 : w * 0.14, 0 ); g.addColorStop( 0, 'rgba(150,146,134,0.42)' ); g.addColorStop( 1, 'rgba(150,146,134,0)' ); x.fillStyle = g; x.fillRect( 0, 0, w, h ); }

} );

const hash = ( a, b ) => { const h = Math.sin( a * 12.9898 + b * 78.233 ) * 43758.5453; return h - Math.floor( h ); };

// a box with its own colour, as geometry in the group's local frame
function box( w, h, d, x, y, z, color, ry = 0 ) {

	const g = new THREE.BoxGeometry( w, h, d ).toNonIndexed();
	if ( ry ) g.rotateY( ry );
	g.translate( x, y, z );
	paint( g, color );
	return g;

}

function paint( g, color ) {

	const c = new THREE.Color( color ), n = g.attributes.position.count, a = new Float32Array( n * 3 );
	for ( let i = 0; i < n; i ++ ) { a[ i * 3 ] = c.r; a[ i * 3 + 1 ] = c.g; a[ i * 3 + 2 ] = c.b; }
	g.setAttribute( 'color', new THREE.BufferAttribute( a, 3 ) );
	g.deleteAttribute( 'uv' );
	return g;

}

// a stack of car tyres lying flat, as a lathe (ridges where the tyres meet), `n` tyres high
function tyreStack( n ) {

	const pts = [];
	for ( let k = 0; k < n; k ++ ) { const y = k * 0.2; pts.push( new THREE.Vector2( 0.25, y ), new THREE.Vector2( 0.31, y + 0.035 ), new THREE.Vector2( 0.325, y + 0.1 ), new THREE.Vector2( 0.31, y + 0.165 ), new THREE.Vector2( 0.25, y + 0.2 ) ); }
	pts.push( new THREE.Vector2( 0.13, n * 0.2 ), new THREE.Vector2( 0.0, n * 0.2 ) );
	const g = new THREE.LatheGeometry( pts, 10 );
	return g;

}

export class Tabasalu {

	constructor( world, scene, setEnv ) {

		this.world = world; this.scene = scene; this.setEnv = setEnv;
		this.L = layout();
		const T = this.L.T;
		this.cx = T.P.reduce( ( a, p ) => a + p[ 0 ], 0 ) / T.n; this.cz = T.P.reduce( ( a, p ) => a + p[ 1 ], 0 ) / T.n;
		this.group = new THREE.Group();
		this.group.visible = false;
		scene.add( this.group );
		this.state = 0;
		this.cells = new Map(); // solid things (tents, cars, tyres, lorries) by 16 m cell
		this.cones = []; this.flying = [];
		this.coneMesh = null;
		this.vehicle = null;
		this.buildGrid();
		this.hook();

	}

	// the circuit for the modes list. pts every 4 m ( x, z, y ), gates every ~44 m, the first one on the start line
	track() {

		const L = this.L, T = L.T, pts = [], H = this.world;
		for ( let i = 0; i < T.n; i += 2 ) pts.push( + T.P[ i ][ 0 ].toFixed( 2 ), + T.P[ i ][ 1 ].toFixed( 2 ), + H.height( T.P[ i ][ 0 ], T.P[ i ][ 1 ] ).toFixed( 2 ) );
		this.T = { id: 'tabasalu', name: 'Tabasalu kardirada', len: Math.round( T.len ), pts, gates: L.gates.map( g => Math.round( g / 2 ) ), gw: 12, gh: 5.5, intro: 'Tabasalu kardirada Harku teel: umbes kilomeetri pikkune ring seitsme kurviga, punavalgete teekividega kurvide sees ja kolme tihedama pöörde järel pikk tagasiminek. Teekivid, rehvimüürid ja koonused on päris rajalt. Paddockis seisavad võistlusmeeskondade telgid ja autod. Sõida väravatest nende järjekorras läbi; start ja finiš on pikal sirgel.' };
		return this.T;

	}

	// ---------- physics hooks ----------
	inPaved( x, z ) {

		for ( const P of this.pavedPolys ) {

			if ( x < P.x0 || x > P.x1 || z < P.z0 || z > P.z1 ) continue;
			const Q = P.q;
			let c = false;
			for ( let i = 0, j = Q.length - 1; i < Q.length; j = i ++ ) if ( ( Q[ i ][ 1 ] > z ) !== ( Q[ j ][ 1 ] > z ) && x < ( Q[ j ][ 0 ] - Q[ i ][ 0 ] ) * ( z - Q[ i ][ 1 ] ) / ( Q[ j ][ 1 ] - Q[ i ][ 1 ] ) + Q[ i ][ 0 ] ) c = ! c;
			if ( c ) return true;

		}

		return false;

	}

	// the grid of centre line points, 8 m cells, for the nearest-distance question of the surface hook
	buildGrid() {

		this.grid = new Map();
		const T = this.L.T;
		for ( let i = 0; i < T.n; i ++ ) { const p = T.P[ i ], k = Math.floor( p[ 0 ] / 8 ) + ',' + Math.floor( p[ 1 ] / 8 ); let c = this.grid.get( k ); if ( ! c ) this.grid.set( k, c = [] ); c.push( p ); }

	}

	// the map's own raceway road lies inside this band: roads.js leaves it out (the hidden predicate)
	covers( x, z ) { return this.onTrack( x, z, HALF + 1.5 ); }
	// the whole site: the map's guessed pavements along the raceway road (they lay as grey slabs along and across the track) are not drawn
	site( x, z ) { return Math.abs( x - this.cx ) < 300 && Math.abs( z - this.cz ) < 300 && this.onTrack( x, z, HALF + 16 ); }

	// the top of the resurfaced track, the same for the picture and the physics
	trackY( x, z ) { return this.world.height( x, z ) + RIB; }

	onTrack( x, z, r = HALF - 0.05 ) {

		const a = Math.floor( x / 8 ), b = Math.floor( z / 8 ), R2 = r ** 2;
		for ( let i = a - 1; i <= a + 1; i ++ ) for ( let j = b - 1; j <= b + 1; j ++ ) { const c = this.grid.get( i + ',' + j ); if ( c ) for ( const p of c ) if ( ( p[ 0 ] - x ) ** 2 + ( p[ 1 ] - z ) ** 2 < R2 ) return true; }
		return false;

	}

	inIsland( x, z ) { for ( const o of ISLANDS ) if ( ( ( x - o.x ) / o.a ) ** 2 + ( ( z - o.z ) / o.b ) ** 2 < 1 ) return true; return false; }

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), treesNear = W.treesNear.bind( W );
		this.pavedPolys = PAVED.map( Q => ( { q: Q, x0: Math.min( ...Q.map( p => p[ 0 ] ) ), x1: Math.max( ...Q.map( p => p[ 0 ] ) ), z0: Math.min( ...Q.map( p => p[ 1 ] ) ), z1: Math.max( ...Q.map( p => p[ 1 ] ) ) } ) );
		const near = ( x, z ) => Math.abs( x - me.cx ) < 260 && Math.abs( z - me.cz ) < 240;
		W.ground = ( x, z, yRef ) => {

			// on the circuit the car drives on the resurfaced top, whatever the hidden raceway road under it says
			if ( me.state === 2 && near( x, z ) && me.onTrack( x, z ) ) return me.trackY( x, z );
			if ( me.state === 2 && near( x, z ) && ( ! W.roads || W.roads.driveY( x, z, yRef ) === null ) ) {

				if ( me.inPaved( x, z ) ) return W.height( x, z ) + ( me.inIsland( x, z ) ? 0.11 : 0.05 );

			}

			return ground( x, z, yRef );

		};

		W.surface = ( x, z ) => {

			const s = surface( x, z );
			if ( s % 7 || me.state !== 2 || ! near( x, z ) ) return s; // 0 and 7 are off the roads: grass, hard ground
			if ( me.inPaved( x, z ) ) return me.inIsland( x, z ) ? 0 : 1;
			return me.onTrack( x, z ) ? 1 : s;

		};

		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			if ( me.state !== 2 || ! near( x, z ) ) return out;
			const a = Math.floor( ( x - r ) / 16 ), b = Math.floor( ( x + r ) / 16 ), c = Math.floor( ( z - r ) / 16 ), d = Math.floor( ( z + r ) / 16 );
			for ( let i = a; i <= b; i ++ ) for ( let j = c; j <= d; j ++ ) {

				const cell = me.cells.get( i + ',' + j );
				if ( cell ) for ( const p of cell ) if ( ! p.down && ! ( p.item && p.item.fallen ) && Math.abs( p.x - x ) < r && Math.abs( p.z - z ) < r ) out.push( p );

			}

			return out;

		};

	}

	solid( o ) { const k = Math.floor( o.x / 16 ) + ',' + Math.floor( o.z / 16 ); let c = this.cells.get( k ); if ( ! c ) this.cells.set( k, c = [] ); c.push( o ); }

	post( x, z, y, h, r ) { this.solid( { type: - 1, solid: true, x, z, y, h, r, fallen: false, fell() {} } ); }
	// a post of something a car knocks flat (boards, flag poles): src/knock.js
	soft( x, z, y, h, r, it ) { this.solid( { type: - 1, solid: false, x, z, y, h, r, fallen: false, item: it, fell( dx, dz ) { fall( it, dx, dz ); } } ); }

	// near the circuit but not built yet: a spawn there waits for it
	pending( x, z ) { return this.state !== 2 && Math.hypot( x - this.cx, z - this.cz ) < BUILD_R; }

	update( dt, x, z ) {

		const d = Math.hypot( x - this.cx, z - this.cz );
		if ( this.state === 0 && d < BUILD_R ) { this.state = 1; this.build().catch( e => { console.warn( 'tabasalu', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW_R;
		if ( this.state === 2 ) this.animateCones( dt, x, z );

	}

	ground( x, z, lift = 0 ) { const W = this.world; return W.ground( x, z, W.height( x, z ) + 3 ) + lift; }

	add( geo, mat, cast = false, order = 0 ) {

		const m = new THREE.Mesh( geo, mat );
		m.receiveShadow = true; m.castShadow = cast; m.userData.sh = 1;
		if ( order ) m.renderOrder = order;
		this.group.add( m );
		return m;

	}

	async build() {

		const W = this.world, T = this.L.T;
		// the terrain under the whole site first
		const keys = new Set();
		for ( let x = this.cx - 170; x <= this.cx + 130; x += 150 ) for ( let z = this.cz - 150; z <= this.cz + 140; z += 150 ) keys.add( W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		// the road build shapes the terrain round the track: wait until it is there so the kerbs sit on the real surface
		const p0 = this.L.T.P[ 0 ];
		for ( let t = 0; t < 120 && ! ( W.roads && W.roads.rasterAt( p0[ 0 ], p0[ 1 ] ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		this.mats = {
			vc: new THREE.MeshLambertMaterial( { vertexColors: true } ),
			vcs: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.85, metalness: 0.05 } ),
			decal: new THREE.MeshLambertMaterial( { vertexColors: true, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ),
		};
		this.buildPaving(); this.buildRibbon(); await idle();
		this.buildKerbs(); this.buildMarkings(); await idle();
		this.buildTyres(); this.buildCones(); await idle();
		this.buildGantry(); this.buildBoards(); this.buildPoles(); await idle();
		this.buildTents(); await idle();
		this.buildLorries(); this.buildCabin(); this.buildIslands(); await idle();
		this.buildFlagRow();
		try { await carModelsReady; await this.buildCars(); } catch ( e ) { console.warn( 'tabasalu cars', e ); }
		// the circuit's heights now come from the loaded terrain
		if ( this.T ) { const P = this.T.pts; for ( let i = 0; i < P.length; i += 3 ) P[ i + 2 ] = + W.height( P[ i ], P[ i + 1 ] ).toFixed( 2 ); }
		this.state = 2;

	}

	// ---------- the paddock asphalt ----------
	buildPaving() {

		const W = this.world, pos = [], uv = [];
		const MAXE = 3.2;
		const split = ( a, b, c, out ) => {

			const e = [ [ a, b ], [ b, c ], [ c, a ] ].map( ( [ p, q ] ) => Math.hypot( p[ 0 ] - q[ 0 ], p[ 1 ] - q[ 1 ] ) );
			const m = Math.max( ...e );
			if ( m < MAXE ) { out.push( a, b, c ); return; }
			const k = e.indexOf( m ), [ p, q, r ] = k === 0 ? [ a, b, c ] : k === 1 ? [ b, c, a ] : [ c, a, b ], mid = [ ( p[ 0 ] + q[ 0 ] ) / 2, ( p[ 1 ] + q[ 1 ] ) / 2 ];
			split( p, mid, r, out ); split( mid, q, r, out );

		};

		for ( const Q of PAVED ) {

			const C = Q.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) );
			const tri = THREE.ShapeUtils.triangulateShape( C, [] ), out = [];
			for ( const [ i, j, k ] of tri ) split( Q[ i ], Q[ j ], Q[ k ], out );
			for ( const p of out ) { pos.push( p[ 0 ], W.height( p[ 0 ], p[ 1 ] ) + 0.05, p[ 1 ] ); uv.push( p[ 0 ] / 7, p[ 1 ] / 7 ); }

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
		g.computeVertexNormals();
		// the triangles come out of the triangulation with either winding: make them all face up
		const p = g.attributes.position, n = g.attributes.normal;
		for ( let i = 0; i < p.count; i += 3 ) if ( n.getY( i ) < 0 ) { const a = [ p.getX( i + 1 ), p.getY( i + 1 ), p.getZ( i + 1 ) ], b = [ p.getX( i + 2 ), p.getY( i + 2 ), p.getZ( i + 2 ) ]; p.setXYZ( i + 1, ...b ); p.setXYZ( i + 2, ...a ); }
		g.computeVertexNormals();
		const mat = new THREE.MeshLambertMaterial( { map: pavingTex(), polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 1 } );
		const m = this.add( g, mat, false, 1 );
		m.frustumCulled = false;

	}

	// ---------- the resurfaced track ----------
	buildRibbon() {

		const T = this.L.T, n = T.n, pos = [], uv = [], idx = [], C = ACROSS + 1;
		let d = 0;
		for ( let i = 0; i <= n; i ++ ) {

			for ( let k = 0; k < C; k ++ ) {

				const f = k / ACROSS, p = at( T, i, HALF - f * 2 * HALF );
				pos.push( p[ 0 ], this.trackY( p[ 0 ], p[ 1 ] ), p[ 1 ] );
				uv.push( f, d / 8 );

			}

			d += STEP;
			if ( i < n ) for ( let k = 0; k < ACROSS; k ++ ) { const a = i * C + k, b = a + 1, c = a + C, e = c + 1; idx.push( a, b, e, a, e, c ); }

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
		g.setIndex( idx );
		g.computeVertexNormals();
		const nrm = g.attributes.normal; // a ribbon built the other way round faces down: flip
		if ( nrm.getY( 0 ) < 0 ) { const ix = g.index.array; for ( let i = 0; i < ix.length; i += 3 ) { const t = ix[ i + 1 ]; ix[ i + 1 ] = ix[ i + 2 ]; ix[ i + 2 ] = t; } g.computeVertexNormals(); }
		// the surface is lit as flat ground: with the computed normals parts of the ribbon faced away from the noon sun and the
		// whole track drew black
		for ( let i = 0; i < nrm.count; i ++ ) nrm.setXYZ( i, 0, 1, 0 );
		const tex = trackTex();
		const m = this.add( g, new THREE.MeshLambertMaterial( { map: tex, emissive: 0x141414, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 6 } ), false, 1 );
		m.frustumCulled = false;
		// rubber on the racing line (src/racingline.js)
		const line = planLine( T.P.map( p => [ p[ 0 ], p[ 1 ] ] ), HALF ); line.push( line[ 0 ] );
		const rub = rubberStrip( line, 3.0, 0.012, ( x, z ) => this.trackY( x, z ), 0.5 );
		if ( rub ) this.group.add( rub );

	}

	// ---------- red and white kerbs ----------
	buildKerbs() {

		const L = this.L, T = L.T, W = this.world, pos = [], col = [], idx = [];
		const RED = new THREE.Color( 0xd8281e ), WHITE = new THREE.Color( 0xf3f3ef ), H = 0.045;
		const push = ( p, c ) => { pos.push( p[ 0 ], p[ 1 ], p[ 2 ] ); col.push( c.r, c.g, c.b ); return pos.length / 3 - 1; };
		for ( const k of L.kerbs ) {

			const blocks = Math.floor( k.m / 0.5 ); // 1 m blocks (0.5 of a 2 m step)
			for ( let b = 0; b < blocks; b ++ ) {

				const c = b % 2 ? WHITE : RED, ia = k.a + b * 0.5, ib = ia + 0.5;
				const A = [ at( T, ia, k.side * k.o0 ), at( T, ia, k.side * k.o1 ), at( T, ib, k.side * k.o1 ), at( T, ib, k.side * k.o0 ) ];
				const top = A.map( p => [ p[ 0 ], this.trackY( p[ 0 ], p[ 1 ] ) + H, p[ 1 ] ] ), low = A.map( p => [ p[ 0 ], this.world.height( p[ 0 ], p[ 1 ] ) + 0.005, p[ 1 ] ] );
				const t = top.map( p => push( p, c ) ), l = low.map( p => push( p, c.clone().multiplyScalar( 0.8 ) ) );
				idx.push( t[ 0 ], t[ 1 ], t[ 2 ], t[ 0 ], t[ 2 ], t[ 3 ] );
				idx.push( t[ 0 ], t[ 3 ], l[ 3 ], t[ 0 ], l[ 3 ], l[ 0 ] ); // the edge towards the track
				idx.push( t[ 1 ], l[ 1 ], l[ 2 ], t[ 1 ], l[ 2 ], t[ 2 ] ); // the edge away from it

			}

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 3 ) );
		g.setIndex( idx );
		g.computeVertexNormals();
		// a face of the kerb may wind the wrong way depending on the side: draw both
		const m = this.add( g, new THREE.MeshLambertMaterial( { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ), false, 2 );
		m.frustumCulled = false;

	}

	// ---------- the start line, the grid ----------
	buildMarkings() {

		const L = this.L, T = L.T, pos = [], col = [], idx = [];
		const quad = ( P, c, lift ) => { const k = pos.length / 3; for ( const p of P ) { pos.push( p[ 0 ], this.trackY( p[ 0 ], p[ 1 ] ) + lift, p[ 1 ] ); col.push( c.r, c.g, c.b ); } idx.push( k, k + 1, k + 2, k, k + 2, k + 3 ); };
		const BLACK = new THREE.Color( 0x151515 ), WHITE = new THREE.Color( 0xf6f6f2 );
		// the chequered line: 2 rows of 0.6 m squares across the whole road (half a metre each side of the start point)
		const cells = Math.round( HALF * 2 / 0.6 ), w = HALF * 2 / cells;
		for ( let r = 0; r < 2; r ++ ) for ( let c = 0; c < cells; c ++ ) {

			const i0 = ( r - 1 ) * 0.3 / STEP * 2, i1 = i0 + 0.3 / STEP * 2, o0 = - HALF + c * w, o1 = o0 + w;
			quad( [ at( T, i0, o0 ), at( T, i0, o1 ), at( T, i1, o1 ), at( T, i1, o0 ) ], ( r + c ) % 2 ? WHITE : BLACK, 0.01 );

		}

		// the grid: a white box per slot, open at the back, 2 columns
		const line = ( x, z, yaw, w, l, ox, oz ) => { // a bar of width w and length l centred at ( ox, oz ) in the slot's frame
			const s = Math.sin( yaw ), c = Math.cos( yaw ), P = [ [ ox - w / 2, oz - l / 2 ], [ ox + w / 2, oz - l / 2 ], [ ox + w / 2, oz + l / 2 ], [ ox - w / 2, oz + l / 2 ] ];
			quad( P.map( ( [ a, b ] ) => [ x + c * a + s * b, z - s * a + c * b ] ), WHITE, 0.01 );
		};
		for ( const g of L.grid ) { line( g.x, g.z, g.yaw, 0.1, 3.2, 0.8, 0 ); line( g.x, g.z, g.yaw, 0.1, 3.2, - 0.8, 0 ); line( g.x, g.z, g.yaw, 1.7, 0.1, 0, 1.6 ); }
		const geo = new THREE.BufferGeometry();
		geo.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		geo.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 3 ) );
		geo.setIndex( idx );
		geo.computeVertexNormals();
		const m = this.add( geo, new THREE.MeshLambertMaterial( { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 8, polygonOffsetUnits: - 16 } ), false, 3 );
		m.frustumCulled = false;

	}

	// ---------- tyre walls ----------
	buildTyres() {

		const L = this.L, T = L.T, spots = []; // { x, z, tall, color }
		const BLACK = 0x1b1b1c, WHITE = 0xe9e9e4, RED = 0xc3231c;
		// the two strips of paving that join the paddock to the track are the way in (Martin, 9 Dec 2026: the white wall along
		// the start straight and the south west corner's wall stood across them and the car could not get onto the track)
		const aprons = this.pavedPolys.slice( 1 ), gap = ( x, z ) => {

			for ( const P of aprons ) for ( const [ dx, dz ] of [ [ 0, 0 ], [ 1.6, 0 ], [ - 1.6, 0 ], [ 0, 1.6 ], [ 0, - 1.6 ] ] ) {

				const px = x + dx, pz = z + dz;
				if ( px < P.x0 || px > P.x1 || pz < P.z0 || pz > P.z1 ) continue;
				const Q = P.q;
				let c = false;
				for ( let i = 0, j = Q.length - 1; i < Q.length; j = i ++ ) if ( ( Q[ i ][ 1 ] > pz ) !== ( Q[ j ][ 1 ] > pz ) && px < ( Q[ j ][ 0 ] - Q[ i ][ 0 ] ) * ( pz - Q[ i ][ 1 ] ) / ( Q[ j ][ 1 ] - Q[ i ][ 1 ] ) + Q[ i ][ 0 ] ) c = ! c;
				if ( c ) return true;

			}

			return false;

		};
		for ( const w of L.tyres ) {

			const cnt = Math.floor( w.m * STEP / 0.7 );
			for ( let q = 0; q < cnt; q ++ ) {

				const i = w.a + q * 0.7 / STEP, [ x, z ] = at( T, i, w.side * w.off );
				if ( gap( x, z ) ) continue;
				const col = w.white ? ( hash( q, 1 ) < 0.55 ? WHITE : BLACK ) : [ BLACK, WHITE, BLACK, RED ][ Math.floor( q / 3 ) % 4 ];
				spots.push( { x, z, tall: w.high === 2, color: col } );
				if ( w.high === 2 ) { const [ x2, z2 ] = at( T, i + 0.35 / STEP, w.side * ( w.off + 0.62 ) ); spots.push( { x: x2, z: z2, tall: false, color: col } ); }

			}

		}

		for ( const w of L.walls ) {

			let d = 0;
			for ( let k = 0; k + 1 < w.P.length; k ++ ) {

				const a = w.P[ k ], b = w.P[ k + 1 ], len = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );
				for ( let s = 0; s < len; s += 0.7, d += 0.7 ) spots.push( { x: a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * s / len, z: a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * s / len, tall: false, color: w.white ? ( hash( d, 2 ) < 0.6 ? WHITE : BLACK ) : BLACK } );

			}

		}

		for ( const [ tall, geo ] of [ [ false, tyreStack( 3 ) ], [ true, tyreStack( 5 ) ] ] ) {

			const list = spots.filter( s => s.tall === tall );
			if ( ! list.length ) continue;
			const mesh = new THREE.InstancedMesh( geo, new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.95, metalness: 0 } ), list.length );
			mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.sh = 1;
			const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
			list.forEach( ( s, i ) => {

				const y = this.ground( s.x, s.z );
				m.compose( new THREE.Vector3( s.x, y, s.z ), q.setFromAxisAngle( new THREE.Vector3( 0, 1, 0 ), hash( s.x, s.z ) * 6.28 ), ONE );
				mesh.setMatrixAt( i, m ); mesh.setColorAt( i, c.setHex( s.color ) );
				this.solid( stackPost( mesh, i, s.x, y, s.z, tall ? 5 : 3, s.color, TYRE_H, 0.34 ) ); // knocked apart when hit (tyrescatter.js)

			} );
			this.group.add( mesh );

		}

	}

	// ---------- cones (knockable) ----------
	buildCones() {

		const L = this.L, geo = coneGeometry(), list = L.cones;
		const mesh = new THREE.InstancedMesh( geo, new THREE.MeshLambertMaterial( { vertexColors: true } ), list.length );
		mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.sh = 1;
		this.coneMesh = mesh;
		this.cones = list.map( ( [ x, z ], i ) => {

			const c = { x, z, y: this.ground( x, z ), h: 0.75, r: 0.22, i, x0: x, z0: z, down: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), t: 0 };
			c.fell = ( dx, dz ) => this.knock( c, dx, dz );
			this.placeCone( c );
			this.solid( c );
			return c;

		} );
		this.group.add( mesh );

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

	}

	animateCones( dt, px, pz ) {

		if ( ! this.coneMesh || ! this.flying.length ) return;
		const m = new THREE.Matrix4(), dq = new THREE.Quaternion();
		for ( let k = this.flying.length - 1; k >= 0; k -- ) {

			const c = this.flying[ k ];
			c.t += dt;
			c.vel.y -= 9.81 * dt;
			c.pos.addScaledVector( c.vel, dt );
			const g = this.world.height( c.pos.x, c.pos.z ) + 0.12;
			if ( c.pos.y < g ) { c.pos.y = g; c.vel.y = Math.abs( c.vel.y ) * 0.3; c.vel.x *= 0.7; c.vel.z *= 0.7; c.w.multiplyScalar( 0.6 ); }
			const wl = c.w.length();
			if ( wl > 1e-3 ) { dq.setFromAxisAngle( c.w.clone().divideScalar( wl ), wl * dt ); c.q.premultiply( dq ); }
			this.coneMesh.setMatrixAt( c.i, m.compose( c.pos, c.q, ONE ) );
			// back on its spot after a while, when the car is not right there
			if ( c.t > 10 && Math.hypot( px - c.x0, pz - c.z0 ) > 30 ) { this.flying.splice( k, 1 ); this.placeCone( c ); }

		}

		this.coneMesh.instanceMatrix.needsUpdate = true;

	}

	// ---------- the start gantry ----------
	buildGantry() {

		const L = this.L, s = L.start, parts = [];
		const hw = HALF + 1.7;
		for ( const sx of [ - 1, 1 ] ) parts.push( box( 0.5, 6.2, 0.5, sx * hw, 3.1, 0, 0x2b2d31 ), box( 0.9, 0.3, 0.9, sx * hw, 0.15, 0, 0x55575b ) );
		parts.push( box( hw * 2 + 1, 0.55, 0.5, 0, 6, 0, 0x2b2d31 ) );
		// the lights: five red lamps in a box on the beam
		parts.push( box( 2.8, 0.6, 0.3, 0, 5.55, 0.33, 0x101012 ) );
		for ( let i = 0; i < 5; i ++ ) parts.push( box( 0.32, 0.32, 0.12, - 1.1 + i * 0.55, 5.55, 0.5, 0x7a1612 ) );
		// chequered band along the top of the beam
		for ( let i = 0; i < Math.floor( hw * 2 / 0.5 ); i ++ ) parts.push( box( 0.5, 0.18, 0.55, - hw + 0.25 + i * 0.5, 6.37, 0, i % 2 ? 0xf3f3ef : 0x151515 ) );
		const g = mergeGeometries( parts );
		const grp = new THREE.Group();
		grp.add( this.mesh( g, this.mats.vcs ) );
		// the banner: facing the cars that come to the line, and the same on the back
		const tex = canvasTex( 1024, 128, ( x, w, h ) => {

			x.fillStyle = '#111317'; x.fillRect( 0, 0, w, h );
			x.fillStyle = '#e0442e'; x.fillRect( 0, 0, 22, h ); x.fillRect( w - 22, 0, 22, h );
			x.fillStyle = '#f3f3ef'; x.font = 'bold 74px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( 'TABASALU  KARDIRADA', w / 2, h / 2 + 4 );

		} );
		for ( const back of [ 0, 1 ] ) {

			const p = new THREE.Mesh( new THREE.PlaneGeometry( hw * 2 - 0.5, 1.2 ), new THREE.MeshLambertMaterial( { map: tex } ) );
			p.position.set( 0, 6, ( back ? 0.28 : - 0.28 ) ); p.rotation.y = back ? 0 : Math.PI;
			p.receiveShadow = true; p.userData.sh = 1;
			grp.add( p );

		}

		const y = this.ground( s.x, s.z );
		grp.position.set( s.x, y, s.z );
		grp.rotation.y = s.yaw;
		this.group.add( grp );
		for ( const sx of [ - 1, 1 ] ) { const c = Math.cos( s.yaw ), n = Math.sin( s.yaw ); this.post( s.x + c * sx * hw, s.z - n * sx * hw, y, 6, 0.35 ); }

	}

	mesh( geo, mat ) { const m = new THREE.Mesh( geo, mat ); m.castShadow = true; m.receiveShadow = true; m.userData.sh = 1; return m; }

	// ---------- flags along the start straight (Martin, 5 Dec 2026): Harku vald's own first (the track is in Harku, not in Tallinn),
	// then Estonia and the neighbours round the Baltic, then the game's racing teams ----------
	buildFlagRow() {

		const L = this.L, T = L.T, s = L.start, CODES = [ 'harku', 'ee', 'lv', 'lt', 'fi', 'se', 'dk', 'no', 'pl', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9' ];
		// the start's place on the lap, and the side the paddock is on
		let i0 = 0, bd = 1e9;
		for ( let i = 0; i < T.n; i ++ ) { const d = ( T.P[ i ][ 0 ] - s.x ) ** 2 + ( T.P[ i ][ 1 ] - s.z ) ** 2; if ( d < bd ) { bd = d; i0 = i; } }
		const side = this.inPaved( ...at( T, i0, 22 ) ) ? 1 : - 1, list = [];
		CODES.forEach( ( code, k ) => {

			const i = i0 + ( k - ( CODES.length - 1 ) / 2 ) * 2.2;
			const [ x, z ] = at( T, i, side * ( HALF + 3.4 ) ), y = this.ground( x, z );
			list.push( { x, z, y, code, h: 7 } );

		} );
		const g = buildFlags( list );
		if ( g ) { this.group.add( g.group ); g.items.forEach( ( it, k ) => this.soft( list[ k ].x, list[ k ].z, list[ k ].y, 7, 0.1, it ) ); }

	}

	// ---------- advertising boards and floodlights ----------
	buildBoards() {

		const L = this.L, SL = [ 'TABASALU KARDIRADA', 'TALLINN RACING', 'HOT LAPS', 'TLN 4:47', 'KART AND DRIFT', 'HARKU TEE 67' ], R = SL.length;
		const tex = canvasTex( 1024, 128 * R, ( x, w, h ) => {

			SL.forEach( ( s, i ) => {

				x.fillStyle = [ '#c8102e', '#111317', '#1b3d8f', '#e8601c', '#111317', '#2f6b3c' ][ i ]; x.fillRect( 0, i * 128, w, 128 );
				x.fillStyle = '#f6f6f2'; x.fillRect( 0, i * 128 + 8, w, 6 ); x.fillRect( 0, i * 128 + 114, w, 6 );
				x.font = 'bold 76px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( s, w / 2, i * 128 + 66 );

			} );

		} );
		const faces = new Batch(), legs = new Batch();
		for ( const b of L.boards ) {

			const y = this.ground( b.x, b.z ), s = Math.sin( b.yaw ), c = Math.cos( b.yaw ), it = item( b.x, y, b.z, [ s, c ] );
			const f = new THREE.PlaneGeometry( 4.2, 1.0 );
			const r = b.i % R, uv = f.attributes.uv;
			// plane uv: v = 1 at the top, 0 at the bottom: map to the atlas row r
			for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - r / R : 1 - ( r + 1 ) / R );
			f.rotateY( b.yaw ); f.translate( b.x, y + 0.95, b.z );
			faces.add( f, it );
			for ( const sx of [ - 1.7, 1.7 ] ) { const g = new THREE.BoxGeometry( 0.08, 1.0, 0.08 ).toNonIndexed(); g.translate( sx, 0.5, - 0.06 ); g.rotateY( b.yaw ); g.translate( b.x, y, b.z ); legs.add( paint( g, 0x303236 ), it ); }
			const bk = new THREE.PlaneGeometry( 4.2, 1.0 ).toNonIndexed(); bk.rotateY( b.yaw + Math.PI ); bk.translate( b.x - s * 0.08, y + 0.95, b.z - c * 0.08 ); legs.add( paint( bk, 0x25272b ), it );
			for ( let k = - 2; k <= 2; k ++ ) this.soft( b.x + c * k * 0.9, b.z - s * k * 0.9, y, 1.4, 0.1, it ); // a car goes through: the board falls flat

		}

		const fm = faces.mesh( new THREE.MeshLambertMaterial( { map: tex } ) ); fm.castShadow = true; fm.userData.sh = 1; this.group.add( fm );
		const lm = legs.mesh( new THREE.MeshLambertMaterial( { vertexColors: true, side: THREE.DoubleSide } ) ); lm.castShadow = lm.receiveShadow = true; lm.userData.sh = 1; this.group.add( lm );

	}

	buildPoles() {

		const parts = [];
		for ( const [ x, z, yaw ] of this.L.poles ) {

			const y = this.ground( x, z );
			const g = [ box( 0.22, 9, 0.22, 0, 4.5, 0, 0x74777c ), box( 0.12, 0.12, 1.8, 0, 8.9, 0.9, 0x74777c ), box( 0.5, 0.18, 0.9, 0, 8.8, 1.8, 0xe8e3c4 ) ];
			parts.push( mergeGeometries( g ).rotateY( yaw ).translate( x, y, z ) );
			this.post( x, z, y, 9, 0.2 );

		}

		if ( parts.length ) this.add( mergeGeometries( parts ), this.mats.vcs, true );

	}

	// ---------- team tents ----------
	buildTents() {

		const L = this.L, TEAMS = [ ...new Set( L.tents.map( t => t.team ) ) ], R = TEAMS.length;
		const atlas = canvasTex( 1024, 64 * R, ( x, w, h ) => {

			TEAMS.forEach( ( s, i ) => {

				const t = L.tents.find( q => q.team === s );
				x.fillStyle = t.color; x.fillRect( 0, i * 64, w, 64 );
				const lum = new THREE.Color( t.color ).getHSL( {} ).l;
				x.fillStyle = lum > 0.55 ? '#16181c' : '#f6f6f2'; x.font = 'bold 44px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( s, w / 2, i * 64 + 34 );

			} );

		} );
		const body = [], names = [];
		for ( const t of L.tents ) {

			const y = this.ground( t.x, t.z ), w = t.w, d = t.d, parts = [];
			const roof = new THREE.ConeGeometry( 1, 0.62, 4, 1 ).toNonIndexed(); roof.rotateY( Math.PI / 4 ); roof.scale( w / 1.4142, 1, d / 1.4142 ); roof.translate( 0, 2.4 + 0.31, 0 );
			parts.push( paint( roof, t.color ) );
			for ( const sx of [ - 1, 1 ] ) for ( const sz of [ - 1, 1 ] ) parts.push( box( 0.07, 2.4, 0.07, sx * w / 2, 1.2, sz * d / 2, 0xb9bcc0 ) );
			// the valance round the eaves
			parts.push( box( w, 0.3, 0.04, 0, 2.25, - d / 2, t.color ), box( 0.04, 0.3, d, - w / 2, 2.25, 0, t.color ), box( 0.04, 0.3, d, w / 2, 2.25, 0, t.color ) );
			// walls: the back and both sides, the front is open
			parts.push( box( w, 2.1, 0.03, 0, 1.05, - d / 2 + 0.02, 0xeeeeea ), box( 0.03, 2.1, d, - w / 2 + 0.02, 1.05, 0, 0xe4e4df ), box( 0.03, 2.1, d, w / 2 - 0.02, 1.05, 0, 0xe4e4df ) );
			parts.push( box( w - 0.1, 0.03, d - 0.1, 0, 0.03, 0, 0x34363a ) ); // the floor mat
			// the garage: tool chests at the back, a table, a stack of tyres, chairs, a fuel can
			parts.push( box( 0.95, 1.1, 0.55, - w / 2 + 0.7, 0.6, - d / 2 + 0.5, 0xc3231c ), box( 0.7, 0.95, 0.55, - w / 2 + 1.6, 0.52, - d / 2 + 0.5, 0x25272b ) );
			parts.push( box( 1.3, 0.05, 0.7, w / 2 - 0.85, 0.82, - d / 2 + 0.55, 0x8a6a46 ), box( 0.06, 0.8, 0.06, w / 2 - 1.4, 0.4, - d / 2 + 0.25, 0x74777c ), box( 0.06, 0.8, 0.06, w / 2 - 0.3, 0.4, - d / 2 + 0.25, 0x74777c ), box( 0.06, 0.8, 0.06, w / 2 - 1.4, 0.4, - d / 2 + 0.85, 0x74777c ), box( 0.06, 0.8, 0.06, w / 2 - 0.3, 0.4, - d / 2 + 0.85, 0x74777c ) );
			parts.push( box( 0.45, 0.45, 0.45, w / 2 - 0.6, 0.25, d / 2 - 1.0, 0x2a4c8c ), box( 0.5, 0.05, 0.5, w / 2 - 0.6, 0.48, d / 2 - 1.0, 0x2a4c8c ) );
			if ( hash( t.i, 5 ) < 0.6 ) parts.push( box( 0.3, 0.4, 0.2, - w / 2 + 0.4, 0.2, d / 2 - 1.4, 0xd03a1c ) );
			body.push( mergeGeometries( parts ).rotateY( t.yaw ).translate( t.x, y, t.z ) );
			// the team name on the front valance
			const f = new THREE.PlaneGeometry( w - 0.2, 0.28 ), uv = f.attributes.uv, r = TEAMS.indexOf( t.team );
			for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - r / R : 1 - ( r + 1 ) / R );
			f.translate( 0, 2.25, d / 2 + 0.03 ); f.rotateY( t.yaw ); f.translate( t.x, y, t.z );
			names.push( f );
			// solid: the poles, the walls, the chests
			const s = Math.sin( t.yaw ), c = Math.cos( t.yaw ), L2 = ( lx, lz ) => [ t.x + c * lx + s * lz, t.z - s * lx + c * lz ];
			for ( const sx of [ - 1, 1 ] ) for ( const sz of [ - 1, 1 ] ) { const [ px, pz ] = L2( sx * w / 2, sz * d / 2 ); this.post( px, pz, y, 2.4, 0.1 ); }
			for ( let k = - 1; k <= 1; k ++ ) { const [ px, pz ] = L2( k * 1.1, - d / 2 ); this.post( px, pz, y, 2.2, 0.2 ); }
			for ( let k = - 2; k <= 1; k ++ ) for ( const sx of [ - 1, 1 ] ) { const [ px, pz ] = L2( sx * w / 2, k * 1.3 - 0.2 ); this.post( px, pz, y, 2.2, 0.2 ); }

		}

		const bm = this.add( mergeGeometries( body ), this.mats.vcs, true );
		const nm = this.add( mergeGeometries( names ), new THREE.MeshLambertMaterial( { map: atlas } ), false );

	}

	// ---------- transporters and trailers ----------
	buildLorries() {

		const parts = [];
		for ( const o of this.L.lorries ) {

			const y = this.ground( o.x, o.z ), len = o.len, g = [], bl = len - 2.7, bc = - len / 2 + bl / 2, cc = len / 2 - 1.3;
			g.push( box( 2.5, 2.7, bl, 0, 2.05, bc, o.color ), box( 2.52, 0.14, bl, 0, 0.62, bc, 0x2b2d31 ), box( 2.54, 0.12, bl, 0, 3.44, bc, 0xd9d9d3 ) ); // the box, its chassis and roof edge
			g.push( box( 2.52, 0.24, bl * 0.9, 0, 1.4, bc, 0x1b3d8f ) ); // a stripe along it
			g.push( box( 2.4, 2.2, 2.5, 0, 1.75, cc, 0xf1f1ee ), box( 2.2, 0.8, 0.06, 0, 2.45, len / 2 - 0.02, 0x14202c ), box( 2.4, 0.5, 0.4, 0, 0.9, len / 2 - 0.1, 0x2b2d31 ) ); // the cab, its windscreen and bumper
			for ( const sz of [ - len / 2 + 1.3, - len / 2 + 2.6, len / 2 - 1.2 ] ) for ( const sx of [ - 1, 1 ] ) g.push( box( 0.3, 1.0, 1.0, sx * 1.15, 0.5, sz, 0x151517 ) );
			parts.push( mergeGeometries( g ).rotateY( o.yaw ).translate( o.x, y, o.z ) );
			const s = Math.sin( o.yaw ), c = Math.cos( o.yaw );
			for ( let t = - len / 2 + 0.5; t < len / 2; t += 1.5 ) this.post( o.x + s * ( t - 0.3 ), o.z + c * ( t - 0.3 ), y, 3.2, 1.0 );

		}

		if ( parts.length ) this.add( mergeGeometries( parts ), this.mats.vcs, true );

	}

	buildCabin() {

		for ( const o of this.L.misc ) {

			const y = this.ground( o.x, o.z ), g = [];
			g.push( box( 6, 2.6, 2.5, 0, 1.3, 0, 0x1b3d8f ), box( 6.1, 0.12, 2.6, 0, 2.62, 0, 0xd5d8dc ), box( 1.0, 2.0, 0.06, - 1.6, 1.0, 1.27, 0xe9ebed ), box( 2.2, 0.9, 0.06, 0.8, 1.5, 1.27, 0x14202c ), box( 2.0, 0.07, 0.8, 0.8, 1.0, 1.55, 0x8a6a46 ) );
			g.push( box( 6.2, 0.35, 1.4, 0, 3.0, 1.4, 0xe0442e ) ); // an awning over the hatch
			this.add( mergeGeometries( g ).rotateY( o.yaw ).translate( o.x, y, o.z ), this.mats.vcs, true );
			const s = Math.sin( o.yaw ), c = Math.cos( o.yaw );
			// the cabin's long side runs along its local x axis
			for ( let t = - 2.5; t <= 2.5; t += 1.25 ) this.post( o.x + c * t, o.z - s * t, y, 2.8, 0.9 );

		}

	}

	// ---------- the green islands of the truck park ----------
	buildIslands() {

		const pos = [], col = [], idx = [], bush = [];
		const GREEN = new THREE.Color( 0x4b7a32 ), CURB = new THREE.Color( 0xb7b7b2 );
		for ( const o of ISLANDS ) {

			const N = 40, c0 = pos.length / 3;
			const P = ( k, f, lift ) => { const a = k / N * Math.PI * 2, x = o.x + Math.cos( a ) * o.a * f, z = o.z + Math.sin( a ) * o.b * f; return [ x, this.world.height( x, z ) + lift, z ]; };
			for ( const [ f, lift, c ] of [ [ 0, 0.115, GREEN ] ] ) { pos.push( o.x, this.world.height( o.x, o.z ) + lift, o.z ); col.push( c.r, c.g, c.b ); }
			for ( let k = 0; k < N; k ++ ) { const p = P( k, 1, 0.115 ); pos.push( ...p ); col.push( GREEN.r, GREEN.g, GREEN.b ); }
			for ( let k = 0; k < N; k ++ ) idx.push( c0, c0 + 1 + k, c0 + 1 + ( k + 1 ) % N );
			// a kerb ring round the island
			const r0 = pos.length / 3;
			for ( let k = 0; k < N; k ++ ) { for ( const f of [ 1, 1.05 ] ) { const p = P( k, f, 0.125 ); pos.push( ...p ); col.push( CURB.r, CURB.g, CURB.b ); } }
			for ( let k = 0; k < N; k ++ ) { const a = r0 + k * 2, b = r0 + ( ( k + 1 ) % N ) * 2; idx.push( a, a + 1, b + 1, a, b + 1, b ); }
			// bushes and a birch or two
			for ( let k = 0; k < 4; k ++ ) {

				const a = hash( o.x, k ) * 6.28, d = 0.2 + hash( o.z, k + 3 ) * 0.55, x = o.x + Math.cos( a ) * o.a * d, z = o.z + Math.sin( a ) * o.b * d, y = this.world.height( x, z ) + 0.1, s = 0.9 + hash( k, o.x ) * 0.9;
				const g = new THREE.IcosahedronGeometry( s, 1 ).toNonIndexed(); g.scale( 1, 0.8, 1 ); g.translate( x, y + s * 0.6, z ); bush.push( paint( g, [ 0x2f5a2a, 0x3a6a30, 0x274e26 ][ k % 3 ] ) );
				if ( k % 2 === 0 ) { const tr = new THREE.CylinderGeometry( 0.12, 0.17, 3.6, 6 ).toNonIndexed(); tr.translate( x, y + 1.8, z ); bush.push( paint( tr, 0xe8e6dc ) ); const cr = new THREE.IcosahedronGeometry( 1.5, 1 ).toNonIndexed(); cr.scale( 1, 1.2, 1 ); cr.translate( x, y + 4.2, z ); bush.push( paint( cr, 0x5f8f3a ) ); this.post( x, z, y, 4, 0.25 ); } else this.post( x, z, y, 1.4, s * 0.8 );

			}

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 3 ) );
		g.setIndex( idx );
		g.computeVertexNormals();
		const m = this.add( g, new THREE.MeshLambertMaterial( { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ), false, 2 );
		m.frustumCulled = false;
		if ( bush.length ) this.add( mergeGeometries( bush ), this.mats.vcs, true );

	}

	// ---------- the cars: one in nearly every tent, the rest are visitors' ----------
	async buildCars() {

		const W = this.world;
		let n = 0;
		for ( const o of this.L.cars ) {

			const car = buildCar( o.id, o.color, { still: true } );
			if ( this.setEnv ) this.setEnv( car );
			const y = this.ground( o.x, o.z );
			car.root.position.set( o.x, y + 0.56, o.z );
			car.root.rotation.y = o.yaw;
			car.shadow.position.set( o.x, y + 0.03, o.z );
			car.shadow.rotation.z = o.yaw;
			this.group.add( car.root, car.shadow );
			const fx = Math.sin( o.yaw ), fz = Math.cos( o.yaw );
			for ( const s of [ - 1.5, - 0.5, 0.5, 1.5 ] ) this.post( o.x + fx * s, o.z + fz * s, y, 1.4, 0.45 );
			if ( ++ n % 2 === 0 ) await idle();

		}

	}

}
