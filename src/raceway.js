import * as THREE from 'three';
import { nextIdle } from './idle.js';
import { stagger } from './reveal.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildStill, carLod } from './car.js';
import { buildFlags, tickFlags, TEAMS, teamMark } from './flags.js';
import { Batch, item, fall } from './knock.js';
import { rubberStrip } from './racingline.js';
import { Rails } from './guardrail.js';
import { stackPost } from './tyrescatter.js';
import { buildLampFlags } from './flags.js';
import DATA from './raceway-data.json';

// A street circuit dressed as a race track (Martin, 5 Dec 2026): the two Linnaring layouts in Lasnamäe, built out in full.
// What stands where is planned by scripts/tracks/dress.py from the lap line and the map (src/raceway-data.json): kerbs, tyre
// walls, catch fences, boards, braking boards, marshal posts, the start gantry with its line and grid, flags, a grandstand and
// the paddock (team tents with a rally car in each, transporters). Everything stands BESIDE the carriageway and stays up in
// free roam: Laagna tee and Smuuli tee are open streets. Built in pieces of 220 m as the car comes near, hidden far away.
// Solid things join world.treesNear (as the kart track's do). Grandstands, tents, transporters, tyre walls and the gantry stop a
// car; advertising boards, braking boards, marshal huts and flag poles go down flat when hit (src/knock.js).

const CELL = 220, BUILD_R = 430, SHOW_R = 760;
// a tyre wall is 0.6 m high, but the car's body spheres sit 0.62 m over the ground (vehicle.js), and collide() skips a post whose
// top is under a sphere's centre: at 0.6 the car passed through the stacks as if they were not there. With a car's height the
// car meets every stack: slowly it is a wall, faster than ~10 km/h the stack is knocked apart and its tyres fly (tyrescatter.js)
export const TYRE_H = 1.3;
const hash = ( a, b ) => { const h = Math.sin( a * 12.9898 + b * 78.233 ) * 43758.5453; return h - Math.floor( h ); };
const ONE = new THREE.Vector3( 1, 1, 1 ), UP = new THREE.Vector3( 0, 1, 0 );

function canvasTex( w, h, draw, repeat = false ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h; draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;

}

function paint( g, color ) {

	const c = new THREE.Color( color ), n = g.attributes.position.count, a = new Float32Array( n * 3 );
	for ( let i = 0; i < n; i ++ ) { a[ i * 3 ] = c.r; a[ i * 3 + 1 ] = c.g; a[ i * 3 + 2 ] = c.b; }
	g.setAttribute( 'color', new THREE.BufferAttribute( a, 3 ) ); g.deleteAttribute( 'uv' ); return g;

}

function box( w, h, d, x, y, z, color, ry = 0 ) { const g = new THREE.BoxGeometry( w, h, d ).toNonIndexed(); if ( ry ) g.rotateY( ry ); g.translate( x, y, z ); return paint( g, color ); }

function tyreStack( n ) {

	const pts = [];
	for ( let k = 0; k < n; k ++ ) { const y = k * 0.2; pts.push( new THREE.Vector2( 0.25, y ), new THREE.Vector2( 0.31, y + 0.035 ), new THREE.Vector2( 0.325, y + 0.1 ), new THREE.Vector2( 0.31, y + 0.165 ), new THREE.Vector2( 0.25, y + 0.2 ) ); }
	pts.push( new THREE.Vector2( 0.13, n * 0.2 ), new THREE.Vector2( 0, n * 0.2 ) );
	return new THREE.LatheGeometry( pts, 9 );

}

const SPONSORS = [ 'TALLINN RACING', 'LINNARING', 'PAEKIVI RACING', 'ACE RIKER', 'LASNAMÄE GP', 'KANALI MOTORSPORT', 'TLN 4:47', 'PÕHJATÄHT RALLY' ];
// the rows a board may show: the Lasnamäe names only at the two Linnaring circuits
const ADS = id => id.startsWith( 'linnaring' ) ? SPONSORS.map( ( s, i ) => i ) : [ 0, 2, 3, 5, 6, 7 ];
const SPONSOR_BG = [ '#c8102e', '#111317', '#f26a1b', '#1b3d8f', '#f2c200', '#c8102e', '#111317', '#0b2a6f' ];

export class Raceway {

	constructor( world, scene, setEnv, warm ) {

		this.world = world; this.scene = scene; this.setEnv = setEnv; this.warm = warm;
		this.cells = new Map(); this.clusters = []; this.mats = null; this.busy = false;
		this.rails = new Rails(); this.lampFlags = []; this.kerbGrid = new Map(); this.flagLamps = new Set();
		world.railHit = ( c, cp, vel ) => this.rails.hit( c, cp, vel );
		for ( const id in DATA ) this.plan( id, DATA[ id ] );
		// crash barriers along the main roads outside town (scripts/street/build-rails.py), fetched on their own
		// and the traffic signs from the map (scripts/street/build-roadsigns.py: give way, stop, roundabout entries)
		// and the street furniture of scripts/street/build-streetkit.py: bollards, parking barriers, island posts, OSM's guard
		// rails, flags on the street lamps
		for ( const f of [ './roadrails.json', './roadsigns.json', './streetkit.json' ] ) fetch( f ).then( r => r.ok ? r.json() : null ).then( d => { if ( d ) for ( const id in d ) this.plan( id, d[ id ] ); } ).catch( () => {} );
		this.hook();

	}

	// every item goes to the 220 m piece it stands in
	plan( id, R ) {

		const by = new Map();
		const C = ( x, z ) => { const k = Math.floor( x / CELL ) + '_' + Math.floor( z / CELL ); let c = by.get( k ); if ( ! c ) { by.set( k, c = { id, R, x: ( Math.floor( x / CELL ) + 0.5 ) * CELL, z: ( Math.floor( z / CELL ) + 0.5 ) * CELL, state: 0, group: null, at: [ x, z ], it: {} } ); this.clusters.push( c ); } return c; };
		const put = ( key, x, z, v ) => { const c = C( x, z ); ( c.it[ key ] || ( c.it[ key ] = [] ) ).push( v ); };
		for ( const k of R.kerbs || [] ) put( 'kerbs', k.p[ 0 ], k.p[ 1 ], k );
		for ( const key of [ 'tyres', 'fences', 'rails', 'tape' ] ) for ( const l of R[ key ] || [] ) {

			// long runs (a forest stage's tape) are cut into the pieces they pass through, sharing the cut point
			let cur = null, run = null;
			for ( let i = 0; i < l.length; i += 2 ) {

				const c = C( l[ i ], l[ i + 1 ] );
				if ( c !== cur ) { if ( run ) run.push( l[ i ], l[ i + 1 ] ); run = [ l[ i ], l[ i + 1 ] ]; ( c.it[ key ] || ( c.it[ key ] = [] ) ).push( run ); cur = c; } else run.push( l[ i ], l[ i + 1 ] );

			}

		}

		for ( const v of R.chev || [] ) put( 'chev', v[ 0 ], v[ 1 ], v );
		for ( const key of [ 'tsign', 'bol', 'lgate', 'isl', 'lflag' ] ) for ( const v of R[ key ] || [] ) put( key, v[ 0 ], v[ 1 ], v );
		for ( const key of [ 'boards', 'brake', 'posts', 'flags', 'grid', 'tents', 'cars', 'lorries', 'stands' ] ) for ( const v of R[ key ] || [] ) put( key, v[ 0 ], v[ 1 ], v );
		for ( const p of R.pads || [] ) put( 'pads', p[ 0 ][ 0 ], p[ 0 ][ 1 ], p );
		if ( R.gantry ) put( 'gantry', R.gantry[ 0 ], R.gantry[ 1 ], R.gantry ); if ( R.line ) put( 'line', R.line[ 0 ], R.line[ 1 ], R.line );
		// the rubber on the racing line, cut where it passes from one piece to the next (the pieces share that point)
		const L = R.rubber || []; let run = null, cur = null;
		for ( let i = 0; i < L.length; i += 4 ) {

			const p = [ L[ i ], L[ i + 1 ], L[ i + 2 ], L[ i + 3 ] ], c = C( p[ 0 ], p[ 1 ] );
			if ( c !== cur ) { if ( run ) run.push( p ); run = [ p ]; ( c.it.rubber || ( c.it.rubber = [] ) ).push( run ); cur = c; } else run.push( p );

		}

	}

	hook() {

		const W = this.world, me = this, treesNear = W.treesNear.bind( W ), ground = W.ground.bind( W );
		// kerbs stand proud of the asphalt: the wheels ride up on them (only where the kerb lies near the surface found,
		// so a deck over or a street under a kerb is never lifted to it)
		W.ground = ( x, z, yRef ) => {

			const g = ground( x, z, yRef );
			if ( me.noKerb || ! me.kerbGrid.size ) return g;
			const k = me.kerbY( x, z );
			return k > g && k - g < 0.3 ? k : g;

		};
		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			const a = Math.floor( ( x - r ) / 16 ), b = Math.floor( ( x + r ) / 16 ), c = Math.floor( ( z - r ) / 16 ), d = Math.floor( ( z + r ) / 16 );
			for ( let i = a; i <= b; i ++ ) for ( let j = c; j <= d; j ++ ) { const cell = me.cells.get( i + ',' + j ); if ( cell ) for ( const p of cell ) if ( ! ( p.item && p.item.fallen ) && Math.abs( p.x - x ) < r && Math.abs( p.z - z ) < r ) out.push( p ); }
			return out;

		};

	}

	// a kerb block in the ground grid (2 m cells): its two ends ( x, z, normal ) and the four profile heights at each
	kerbBlock( p, i, ha, hb ) {

		const b = { ax: p[ i ], az: p[ i + 1 ], bx: p[ i + 5 ], bz: p[ i + 6 ], nx: ( p[ i + 3 ] + p[ i + 8 ] ) / 2, nz: ( p[ i + 4 ] + p[ i + 9 ] ) / 2, ha, hb };
		const x0 = Math.min( b.ax, b.bx ) - 1, x1 = Math.max( b.ax, b.bx ) + 1, z0 = Math.min( b.az, b.bz ) - 1, z1 = Math.max( b.az, b.bz ) + 1;
		for ( let i = Math.floor( x0 / 2 ); i <= Math.floor( x1 / 2 ); i ++ ) for ( let j = Math.floor( z0 / 2 ); j <= Math.floor( z1 / 2 ); j ++ ) {

			const k = i * 65536 + j; let c = this.kerbGrid.get( k ); if ( ! c ) this.kerbGrid.set( k, c = [] ); c.push( b );

		}

	}

	// the kerb's height at ( x, z ), or -Infinity off every kerb
	kerbY( x, z ) {

		const c = this.kerbGrid.get( Math.floor( x / 2 ) * 65536 + Math.floor( z / 2 ) );
		if ( ! c ) return - Infinity;
		let best = - Infinity;
		for ( const b of c ) {

			const dx = b.bx - b.ax, dz = b.bz - b.az, l2 = dx * dx + dz * dz || 1, t = ( ( x - b.ax ) * dx + ( z - b.az ) * dz ) / l2;
			if ( t < - 0.2 || t > 1.2 ) continue; // on a bend the blocks fan out: their outer corners lie past the ends
			const o = ( x - b.ax - dx * t ) * b.nx + ( z - b.az - dz * t ) * b.nz;
			if ( o < - 0.42 || o > 0.72 ) continue;
			const h = H => o < - 0.2 ? H[ 0 ] + ( H[ 1 ] - H[ 0 ] ) * ( o + 0.42 ) / 0.22 : H[ 1 ] + ( H[ 2 ] - H[ 1 ] ) * ( o + 0.2 ) / 0.92;
			const tc = t < 0 ? 0 : t > 1 ? 1 : t, y = h( b.ha ) + ( h( b.hb ) - h( b.ha ) ) * tc;
			if ( y > best ) best = y;

		}

		return best;

	}

	cell( p ) { const k = Math.floor( p.x / 16 ) + ',' + Math.floor( p.z / 16 ); let c = this.cells.get( k ); if ( ! c ) this.cells.set( k, c = [] ); c.push( p ); }

	post( x, z, y, h, r ) { const k = Math.floor( x / 16 ) + ',' + Math.floor( z / 16 ); let c = this.cells.get( k ); if ( ! c ) this.cells.set( k, c = [] ); c.push( { type: - 1, solid: true, x, z, y, h, r, fallen: false, fell() {} } ); }

	// a post of something a car knocks flat
	soft( x, z, y, h, r, it ) { const k = Math.floor( x / 16 ) + ',' + Math.floor( z / 16 ); let c = this.cells.get( k ); if ( ! c ) this.cells.set( k, c = [] ); c.push( { type: - 1, solid: false, x, z, y, h, r, fallen: false, item: it, fell( dx, dz ) { fall( it, dx, dz ); } } ); }

	// over water a thing stands on the bridge (Kloostrimetsa's tape posts stood in the Pirita river under the bridge)
	ground( x, z ) { const W = this.world, h = W.height( x, z ), dk = W.roads && W.roads.deckOnly ? W.roads.deckOnly( x, z ) : NaN; this.noKerb = true; const y = W.ground( x, z, W.heightRaw( x, z ) < - 0.35 ? h + 20 : dk > h + 1 ? dk + 0.5 : h + 3 ); this.noKerb = false; return y; } // without the kerbs: what everything here is laid on (on a deck where the deck is the only street there)

	update( dt, x, z ) {

		tickFlags( dt ); this.rails.flush();
		// flags whose lamps were not built yet: try again about once a second
		this.flagT = ( this.flagT || 0 ) + dt;
		if ( this.flagT > 1 ) { this.flagT = 0; for ( const c of this.clusters ) if ( c.flagWait && c.group && c.group.visible ) this.lampFlagsTry( c ); }
		// a flag goes down with the lamp it hangs on
		for ( let i = this.lampFlags.length - 1; i >= 0; i -- ) { const f = this.lampFlags[ i ]; if ( f.lamp.fallen ) { fall( f.it, f.dx, f.dz ); this.lampFlags.splice( i, 1 ); } }
		let next = null, nd = BUILD_R;
		for ( const c of this.clusters ) {

			const d = Math.hypot( c.x - x, c.z - z );
			if ( c.group ) c.group.visible = d < SHOW_R;
			if ( c.state === 0 && d < nd && this.world.roads && this.world.roads.rasterAt( c.at[ 0 ], c.at[ 1 ] ) ) { nd = d; next = c; }

		}

		if ( next && ! this.busy ) { this.busy = true; next.state = 1; this.build( next ).catch( e => console.warn( 'raceway', e ) ).then( () => { this.busy = false; } ); }

	}

	materials() {

		if ( this.mats ) return this.mats;
		const R = SPONSORS.length;
		return this.mats = {
			vc: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.85, metalness: 0.05 } ),
			flat: new THREE.MeshLambertMaterial( { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 6 } ),
			tyre: new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.95, metalness: 0 } ),
			boards: new THREE.MeshLambertMaterial( { map: canvasTex( 1024, 128 * R, ( x, w ) => SPONSORS.forEach( ( s, i ) => {

				x.fillStyle = SPONSOR_BG[ i ]; x.fillRect( 0, i * 128, w, 128 );
				const dark = SPONSOR_BG[ i ] === '#f2c200'; x.fillStyle = dark ? '#16181c' : '#f6f6f2'; x.fillRect( 0, i * 128 + 8, w, 6 ); x.fillRect( 0, i * 128 + 114, w, 6 );
				x.font = 'bold 74px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( s, w / 2, i * 128 + 66, w - 60 );

			} ) ) } ),
			brake: new THREE.MeshLambertMaterial( { map: canvasTex( 256, 384, ( x, w ) => [ 150, 100, 50 ].forEach( ( s, i ) => {

				x.fillStyle = '#f6f6f2'; x.fillRect( 0, i * 128, w, 128 ); x.strokeStyle = '#16181c'; x.lineWidth = 8; x.strokeRect( 6, i * 128 + 6, w - 12, 116 );
				x.fillStyle = '#16181c'; x.font = 'bold 92px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( s, w / 2, i * 128 + 68 );

			} ) ), side: THREE.DoubleSide } ),
			// catch fence: wire mesh, see-through
			fence: new THREE.MeshLambertMaterial( { map: canvasTex( 64, 64, ( x, s ) => { x.clearRect( 0, 0, s, s ); x.strokeStyle = 'rgba(190,195,200,0.95)'; x.lineWidth = 2.2; for ( let i = - s; i < s * 2; i += 16 ) { x.beginPath(); x.moveTo( i, 0 ); x.lineTo( i + s, s ); x.stroke(); x.beginPath(); x.moveTo( i + s, 0 ); x.lineTo( i, s ); x.stroke(); } }, true ), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide } ),
			teams: new THREE.MeshLambertMaterial( { map: canvasTex( 1024, 64 * TEAMS.length, ( x, w ) => TEAMS.forEach( ( t, i ) => {

				x.fillStyle = t.a; x.fillRect( 0, i * 64, w, 64 ); teamMark( x, t, 44, i * 64 + 32, 50 ); teamMark( x, t, w - 44, i * 64 + 32, 50 );
				x.fillStyle = t.b; x.font = 'bold 42px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( t.name, w / 2, i * 64 + 34, w - 190 );

			} ) ), side: THREE.DoubleSide } ),
			// curve chevron: white arrows on red, one board per row (0: pointing left, 1: right)
			chev: new THREE.MeshLambertMaterial( { map: canvasTex( 256, 256, ( x, w ) => [ - 1, 1 ].forEach( ( d, r ) => {

				x.fillStyle = '#c8102e'; x.fillRect( 0, r * 128, w, 128 ); x.fillStyle = '#f6f6f2'; x.fillRect( 0, r * 128, w, 6 ); x.fillRect( 0, r * 128 + 122, w, 6 );
				for ( const cx of [ 64, 128, 192 ] ) { x.beginPath(); x.moveTo( cx + d * 26, r * 128 + 64 ); x.lineTo( cx - d * 18, r * 128 + 20 ); x.lineTo( cx - d * 34, r * 128 + 20 ); x.lineTo( cx + d * 10, r * 128 + 64 ); x.lineTo( cx - d * 34, r * 128 + 108 ); x.lineTo( cx - d * 18, r * 128 + 108 ); x.closePath(); x.fill(); }

			} ) ), side: THREE.DoubleSide } ),
			// traffic sign plates, a row each: give way (red rimmed triangle, point down), STOP (red octagon), roundabout (blue disc)
			tsign: new THREE.MeshLambertMaterial( { map: canvasTex( 128, 384, ( x ) => {

				x.clearRect( 0, 0, 128, 384 );
				x.beginPath(); x.moveTo( 6, 10 ); x.lineTo( 122, 10 ); x.lineTo( 64, 118 ); x.closePath(); x.fillStyle = '#d8281e'; x.fill();
				x.beginPath(); x.moveTo( 26, 22 ); x.lineTo( 102, 22 ); x.lineTo( 64, 94 ); x.closePath(); x.fillStyle = '#f6f6f2'; x.fill();
				x.beginPath(); for ( let k = 0; k < 8; k ++ ) { const a = Math.PI / 8 + k * Math.PI / 4; x.lineTo( 64 + Math.cos( a ) * 60, 192 + Math.sin( a ) * 60 ); } x.closePath(); x.fillStyle = '#f6f6f2'; x.fill();
				x.beginPath(); for ( let k = 0; k < 8; k ++ ) { const a = Math.PI / 8 + k * Math.PI / 4; x.lineTo( 64 + Math.cos( a ) * 55, 192 + Math.sin( a ) * 55 ); } x.closePath(); x.fillStyle = '#d8281e'; x.fill();
				x.fillStyle = '#f6f6f2'; x.font = 'bold 34px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( 'STOP', 64, 194 );
				x.beginPath(); x.arc( 64, 320, 60, 0, Math.PI * 2 ); x.fillStyle = '#f6f6f2'; x.fill(); x.beginPath(); x.arc( 64, 320, 56, 0, Math.PI * 2 ); x.fillStyle = '#1f5fbf'; x.fill();
				x.strokeStyle = '#f6f6f2'; x.lineWidth = 9; x.fillStyle = '#f6f6f2';
				for ( let k = 0; k < 3; k ++ ) { const a0 = k * 2.094 - 1.9, a1 = a0 + 1.35; x.beginPath(); x.arc( 64, 320, 30, a0, a1 ); x.stroke(); const ex = 64 + Math.cos( a1 ) * 30, ey = 320 + Math.sin( a1 ) * 30, tx = - Math.sin( a1 ), ty = Math.cos( a1 ); x.beginPath(); x.moveTo( ex + tx * 12, ey + ty * 12 ); x.lineTo( ex - ty * 10 - tx * 4, ey + tx * 10 - ty * 4 ); x.lineTo( ex + ty * 10 - tx * 4, ey - tx * 10 - ty * 4 ); x.closePath(); x.fill(); }

			} ), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide } ),
			rail: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide } ),
			// island post sign 413 (keep right: white arrow down to the right on blue) and the parking barrier's arm stripes
			isl: new THREE.MeshLambertMaterial( { map: canvasTex( 128, 128, ( x ) => {

				x.clearRect( 0, 0, 128, 128 );
				x.beginPath(); x.arc( 64, 64, 61, 0, Math.PI * 2 ); x.fillStyle = '#f6f6f2'; x.fill(); x.beginPath(); x.arc( 64, 64, 57, 0, Math.PI * 2 ); x.fillStyle = '#1f5fbf'; x.fill();
				x.save(); x.translate( 64, 64 ); x.rotate( - Math.PI / 4 ); x.fillStyle = '#f6f6f2';
				x.fillRect( - 9, - 34, 18, 46 ); x.beginPath(); x.moveTo( - 26, 10 ); x.lineTo( 26, 10 ); x.lineTo( 0, 40 ); x.closePath(); x.fill(); x.restore();

			} ), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide } ),
			pad: new THREE.MeshLambertMaterial( { map: canvasTex( 256, 256, ( x, s ) => { x.fillStyle = '#8f8a7d'; x.fillRect( 0, 0, s, s ); for ( let i = 0; i < 9000; i ++ ) { const v = ( Math.random() - 0.5 ) * 70; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; const r = Math.random() * 2.4 + 0.6; x.fillRect( Math.random() * s, Math.random() * s, r, r ); } }, true ), polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 4 } ),
		};

	}

	mesh( c, geo, mat, cast = true, order = 0 ) { const m = new THREE.Mesh( geo, mat ); m.castShadow = cast; m.receiveShadow = true; m.userData.sh = 1; if ( order ) m.renderOrder = order; c.group.add( m ); return m; }

	async build( c ) {

		const M = this.materials(), I = c.it, solid = [], flat = [], soft = new Batch();
		c.group = new THREE.Group(); c.group.visible = false;
		const idle = nextIdle; // each step after a drawn frame (idle.js), never inside one
		const local = ( parts, x, y, z, yaw ) => mergeGeometries( parts ).rotateY( yaw ).translate( x, y, z );
		const quad = ( P, col ) => { const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( P.flat(), 3 ) ); g.setIndex( [ 0, 1, 2, 0, 2, 3 ] ); const n = g.toNonIndexed(); n.computeVertexNormals(); return paint( n, col ); };

		// ---- kerbs: red and white metre blocks along one eased line a run (dress.py). Heights come from the street as the game
		// lays it (this.ground, the asphalt's top), not from the lap line: the lap's y is the raster under the asphalt, so the
		// kerbs used to lie 6 cm under it and the street showed through them (Martin, 10 Dec 2026). Profile, metres out of the
		// edge / height over the asphalt: a lip just over it, a ramp up to a flat top 8.5 cm proud, a drop into the verge.
		// The same blocks go to the ground hook (kerbY), so a car rides up on them and feels them.
		const KO = [ - 0.42, - 0.2, 0.72, 0.94 ];
		for ( const k of I.kerbs || [] ) {

			const p = k.p, H = [];
			for ( let i = 0; i < p.length; i += 5 ) {

				const x = p[ i ], z = p[ i + 1 ], nx = p[ i + 3 ], nz = p[ i + 4 ], g = o => this.ground( x + nx * o, z + nz * o );
				const b0 = Math.max( g( - 0.42 ), g( - 0.1 ) ), b1 = Math.max( g( 0.2 ), g( 0.5 ), g( 0.72 ) );
				const top = Math.max( b0 + 0.085, b1 + 0.03 );
				H.push( [ b0 + 0.012, b0 + 0.05 + ( top - b0 - 0.085 ) * 0.5, top, Math.min( b0, b1 ) - 0.12 ] );

			}

			for ( let i = 0; i + 5 < p.length; i += 5 ) {

				const j = i / 5, col = j % 2 ? 0xf3f3ef : 0xd8281e;
				const at = ( q, h, o ) => [ p[ q ] + p[ q + 3 ] * o, h, p[ q + 1 ] + p[ q + 4 ] * o ];
				for ( let q = 0; q + 1 < KO.length; q ++ ) flat.push( quad( [ at( i, H[ j ][ q ], KO[ q ] ), at( i, H[ j ][ q + 1 ], KO[ q + 1 ] ), at( i + 5, H[ j + 1 ][ q + 1 ], KO[ q + 1 ] ), at( i + 5, H[ j + 1 ][ q ], KO[ q ] ) ], q === 2 ? ( col === 0xf3f3ef ? 0xbdbdb8 : 0xa01d15 ) : col ) );
				this.kerbBlock( p, i, H[ j ], H[ j + 1 ] );

			}

		}

		// ---- the start: chequered line, grid boxes ----
		for ( const l of I.line || [] ) {

			const [ x, z, y, hd, hw ] = l, fx = Math.cos( hd ), fz = Math.sin( hd ), sx = - fz, sz = fx, S = 0.4;
			for ( let r = 0; r < 2; r ++ ) for ( let q = 0; q < Math.floor( hw * 2 / S ); q ++ ) {

				const a = - hw + q * S, b = a + S, u0 = ( r - 1 ) * S, u1 = r * S, P = ( o, u ) => [ x + sx * o + fx * u, y + 0.018, z + sz * o + fz * u ];
				flat.push( quad( [ P( a, u0 ), P( b, u0 ), P( b, u1 ), P( a, u1 ) ], ( q + r ) % 2 ? 0xf3f3ef : 0x16181c ) );

			}

		}

		for ( const s of I.grid || [] ) {

			const [ x, z, y, hd ] = s, fx = Math.cos( hd ), fz = Math.sin( hd ), sx = - fz, sz = fx, P = ( o, u ) => [ x + sx * o + fx * u, y + 0.016, z + sz * o + fz * u ];
			flat.push( quad( [ P( - 1.2, - 0.14 ), P( 1.2, - 0.14 ), P( 1.2, 0 ), P( - 1.2, 0 ) ], 0xf3f3ef ) );
			for ( const e of [ - 1.2, 1.06 ] ) flat.push( quad( [ P( e, - 1.4 ), P( e + 0.14, - 1.4 ), P( e + 0.14, - 0.14 ), P( e, - 0.14 ) ], 0xf3f3ef ) );

		}

		if ( flat.length ) this.mesh( c, mergeGeometries( flat ), M.flat, false, 3 ).frustumCulled = false;
		for ( const run of I.rubber || [] ) { const m = rubberStrip( run, 3.4, 0.014 ); if ( m ) c.group.add( m ); }
		await idle();

		// ---- tyre walls: three tyres high, black with white and red runs ----
		const spots = [];
		for ( const l of I.tyres || [] ) { let n = 0; for ( let i = 0; i + 3 < l.length; i += 2 ) { const ax = l[ i ], az = l[ i + 1 ], bx = l[ i + 2 ], bz = l[ i + 3 ], d = Math.hypot( bx - ax, bz - az ), m = Math.max( 1, Math.round( d / 0.68 ) ); for ( let q = 0; q < m; q ++, n ++ ) spots.push( [ ax + ( bx - ax ) * q / m, az + ( bz - az ) * q / m, [ 0x1b1b1c, 0xe9e9e4, 0x1b1b1c, 0xc3231c ][ Math.floor( n / 4 ) % 4 ] ] ); } }
		if ( spots.length ) {

			const mesh = new THREE.InstancedMesh( tyreStack( 3 ), M.tyre, spots.length ), m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
			mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.sh = 1;
			spots.forEach( ( s, i ) => { const y = this.ground( s[ 0 ], s[ 1 ] ); m.compose( new THREE.Vector3( s[ 0 ], y, s[ 1 ] ), q.setFromAxisAngle( UP, hash( s[ 0 ], s[ 1 ] ) * 6.28 ), ONE ); mesh.setMatrixAt( i, m ); mesh.setColorAt( i, col.setHex( s[ 2 ] ) ); this.cell( stackPost( mesh, i, s[ 0 ], y, s[ 1 ], 3, s[ 2 ], TYRE_H, 0.34 ) ); } );
			c.group.add( mesh );

		}

		// ---- catch fences: posts 2.5 m apart, wire mesh between ----
		const wire = [];
		for ( const l of I.fences || [] ) for ( let i = 0; i + 3 < l.length; i += 2 ) {

			const ax = l[ i ], az = l[ i + 1 ], bx = l[ i + 2 ], bz = l[ i + 3 ], ya = this.ground( ax, az ), yb = this.ground( bx, bz ), d = Math.hypot( bx - ax, bz - az );
			solid.push( box( 0.07, 2.6, 0.07, ax, ya + 1.3, az, 0x8d9197 ) ); if ( i + 4 >= l.length ) solid.push( box( 0.07, 2.6, 0.07, bx, yb + 1.3, bz, 0x8d9197 ) );
			const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( [ ax, ya + 0.1, az, bx, yb + 0.1, bz, bx, yb + 2.55, bz, ax, ya + 2.55, az ], 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( [ 0, 0, d / 0.5, 0, d / 0.5, 5, 0, 5 ], 2 ) ); g.setIndex( [ 0, 1, 2, 0, 2, 3 ] ); g.computeVertexNormals(); wire.push( g );
			this.post( ax, az, ya, 2.6, 0.12 ); this.post( ( ax + bx ) / 2, ( az + bz ) / 2, ya, 2.6, 0.12 );

		}

		if ( wire.length ) this.mesh( c, mergeGeometries( wire ), M.fence, false );
		await idle();

		// ---- forest stage: crash barrier, tape on posts, curve chevrons, pads round the trees by the road ----
		// galvanised W-beam on posts every 2 m that dents where a car hits it and takes the speed off (src/guardrail.js)
		if ( I.rails && I.rails.length ) { const m = this.rails.build( I.rails, ( x, z ) => this.ground( x, z ), M.rail ); if ( m ) c.group.add( m ); }

		// red and white plastic tape between thin posts: each post is knocked flat on its own and takes the tape after it down
		for ( const l of I.tape || [] ) {

			let k = 0;
			for ( let i = 0; i + 3 < l.length; i += 2, k ++ ) {

				const ax = l[ i ], az = l[ i + 1 ], bx = l[ i + 2 ], bz = l[ i + 3 ], ya = this.ground( ax, az ), yb = this.ground( bx, bz ), it = item( ax, ya, az );
				soft.add( box( 0.035, 1.05, 0.035, ax, ya + 0.52, az, k % 2 ? 0xf3f3ef : 0xd8281e ), it );
				// the tape: thin bands, red and white every half metre, a little sag in the middle
				const d = Math.hypot( bx - ax, bz - az ), m = Math.max( 2, Math.round( d / 0.5 ) ), nx = ( bz - az ) / ( d || 1 ) * 0.004, nz = - ( bx - ax ) / ( d || 1 ) * 0.004;
				for ( let q = 0; q < m; q ++ ) {

					const t0 = q / m, t1 = ( q + 1 ) / m, sag = t => 0.06 * 4 * t * ( 1 - t );
					const P = t => [ ax + ( bx - ax ) * t, ya + ( yb - ya ) * t + 0.88 - sag( t ), az + ( bz - az ) * t ];
					const A = P( t0 ), B = P( t1 ), g = new THREE.BufferGeometry();
					g.setAttribute( 'position', new THREE.Float32BufferAttribute( [ A[ 0 ] + nx, A[ 1 ] - 0.035, A[ 2 ] + nz, B[ 0 ] + nx, B[ 1 ] - 0.035, B[ 2 ] + nz, B[ 0 ] + nx, B[ 1 ] + 0.035, B[ 2 ] + nz, A[ 0 ] + nx, A[ 1 ] + 0.035, A[ 2 ] + nz ], 3 ) );
					g.setIndex( [ 0, 1, 2, 0, 2, 3 ] ); const ng = g.toNonIndexed(); ng.computeVertexNormals(); soft.add( paint( ng, q % 2 ? 0xf3f3ef : 0xd8281e ), it );

				}

				this.soft( ax, az, ya, 1.05, 0.08, it );

			}

		}

		const chev = new Batch();
		for ( const v of I.chev || [] ) {

			const [ x, z, hd, dir ] = v, y = this.ground( x, z ), yaw = Math.PI / 2 - hd + Math.PI, r = dir > 0 ? 1 : 0, it = item( x, y, z ); // facing the cars that come; the arrows point the way the road turns
			const f = new THREE.PlaneGeometry( 1.2, 0.6 ), uv = f.attributes.uv;
			for ( let q = 0; q < 4; q ++ ) uv.setY( q, q < 2 ? 1 - r / 2 : 1 - ( r + 1 ) / 2 );
			f.rotateY( yaw ); f.translate( x, y + 1.0, z ); chev.add( f, it );
			soft.add( box( 0.06, 1.3, 0.06, x, y + 0.65, z, 0x8d9197 ), it ); this.soft( x, z, y, 1.3, 0.1, it );

		}

		{ const m = chev.mesh( M.chev ); if ( m ) { m.userData.sh = 1; c.group.add( m ); } }

		// ---- traffic signs: a grey pole, the plate (and the roundabout disc under a give-way sign), knocked flat when hit ----
		const ts = new Batch();
		for ( const v of I.tsign || [] ) {

			const [ x, z, yaw, type ] = v, y = this.ground( x, z ), it = item( x, y, z );
			soft.add( box( 0.06, 2.6, 0.06, x, y + 1.3, z, 0x9a9da2 ), it );
			const plate = ( row, h, sz ) => { const f = new THREE.PlaneGeometry( sz, sz ), uv = f.attributes.uv; for ( let q = 0; q < 4; q ++ ) uv.setY( q, q < 2 ? 1 - row / 3 : 1 - ( row + 1 ) / 3 ); f.rotateY( yaw ); f.translate( x + Math.sin( yaw ) * 0.04, y + h, z + Math.cos( yaw ) * 0.04 ); ts.add( f, it ); };
			plate( type === 1 ? 1 : 0, 2.25, 0.9 );
			if ( type === 2 ) plate( 2, 1.55, 0.7 );
			this.soft( x, z, y, 2.6, 0.08, it );

		}

		{ const m = ts.mesh( M.tsign ); if ( m ) { m.userData.sh = 1; c.group.add( m ); } }
		this.furniture( c, I, soft, M );
		if ( c.R.style === 'forest' ) this.treePads( c, solid );
		await idle();


		// ---- advertising boards ----
		const faces = new Batch(), ads = ADS( c.id );
		for ( const b of I.boards || [] ) {

			const [ x, z, yaw, i ] = b, y = this.ground( x, z ), s = Math.sin( yaw ), co = Math.cos( yaw ), R = SPONSORS.length, r = ads[ Math.floor( hash( i, 3 ) * ads.length ) ], it = item( x, y, z, [ s, co ] );
			const f = new THREE.PlaneGeometry( 4.2, 1.0 ), uv = f.attributes.uv;
			for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - r / R : 1 - ( r + 1 ) / R );
			f.rotateY( yaw ); f.translate( x, y + 0.75, z ); faces.add( f, it );
			soft.add( local( [ box( 0.08, 1.25, 0.08, - 1.7, 0.62, - 0.07, 0x303236 ), box( 0.08, 1.25, 0.08, 1.7, 0.62, - 0.07, 0x303236 ), box( 4.2, 1.0, 0.03, 0, 0.75, - 0.03, 0x25272b ) ], x, y, z, yaw ), it );
			for ( let k = - 2; k <= 2; k ++ ) this.soft( x + co * k * 0.9, z - s * k * 0.9, y, 1.3, 0.12, it );

		}

		{ const m = faces.mesh( M.boards ); if ( m ) { m.userData.sh = 1; c.group.add( m ); } }

		// ---- braking boards: 150, 100, 50 ----
		const br = new Batch();
		for ( const b of I.brake || [] ) {

			const [ x, z, hd, m ] = b, y = this.ground( x, z ), yaw = Math.PI / 2 - hd + Math.PI, r = [ 150, 100, 50 ].indexOf( m ), it = item( x, y, z ); // facing the cars that come
			const f = new THREE.PlaneGeometry( 0.9, 0.5 ), uv = f.attributes.uv;
			for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - r / 3 : 1 - ( r + 1 ) / 3 );
			f.rotateY( yaw ); f.translate( x, y + 1.25, z ); br.add( f, it );
			soft.add( box( 0.06, 1.5, 0.06, x, y + 0.75, z, 0x8d9197 ), it ); this.soft( x, z, y, 1.5, 0.1, it );

		}

		{ const m = br.mesh( M.brake ); if ( m ) { m.userData.sh = 1; c.group.add( m ); } }

		// ---- marshal posts: an orange and white hut on a plinth, a yellow flag on a stick ----
		for ( const p of I.posts || [] ) {

			const [ x, z, yaw ] = p, y = this.ground( x, z ), it = item( x, y, z );
			soft.add( local( [ box( 2.0, 0.25, 2.0, 0, 0.12, 0, 0x8f8f8a ), box( 1.7, 1.0, 1.7, 0, 0.75, 0, 0xf26a1b ), box( 0.08, 1.1, 0.08, - 0.8, 1.8, - 0.8, 0xe9e9e4 ), box( 0.08, 1.1, 0.08, 0.8, 1.8, - 0.8, 0xe9e9e4 ), box( 0.08, 1.1, 0.08, - 0.8, 1.8, 0.8, 0xe9e9e4 ), box( 0.08, 1.1, 0.08, 0.8, 1.8, 0.8, 0xe9e9e4 ), box( 2.0, 0.1, 2.0, 0, 2.4, 0, 0xe9e9e4 ),
				box( 0.04, 1.6, 0.04, 0.7, 2.2, 0.95, 0x8d9197 ), box( 0.6, 0.4, 0.02, 0.4, 2.8, 0.95, 0xf2c200 ) ], x, y, z, yaw ), it );
			for ( const a of [ - 0.6, 0.6 ] ) for ( const b of [ - 0.6, 0.6 ] ) this.soft( x + a, z + b, y, 2.4, 0.5, it ); // light: goes over from about 11 km/h

		}

		// ---- the start gantry ----
		for ( const g of I.gantry || [] ) {

			const [ x, z, y, hd, hw ] = g, yaw = Math.PI / 2 - hd, parts = []; // local +z along the lap
			for ( const sx of [ - 1, 1 ] ) parts.push( box( 0.5, 6.6, 0.5, sx * hw, 3.3, 0, 0x2b2d31 ), box( 1.0, 0.4, 1.0, sx * hw, 0.2, 0, 0x8f8f8a ) );
			parts.push( box( hw * 2 + 0.5, 0.2, 0.5, 0, 6.5, 0, 0x2b2d31 ), box( hw * 2 + 0.5, 0.2, 0.5, 0, 5.3, 0, 0x2b2d31 ) );
			for ( let q = - Math.floor( hw ); q <= hw; q += 1.2 ) parts.push( box( 0.1, 1.2, 0.1, q, 5.9, 0, 0x2b2d31 ) );
			parts.push( box( 2.8, 0.6, 0.3, 0, 4.9, - 0.2, 0x101012 ) );
			for ( let i = 0; i < 5; i ++ ) parts.push( box( 0.32, 0.32, 0.12, - 1.1 + i * 0.55, 4.9, - 0.38, 0x7a1612 ) );
			solid.push( local( parts, x, y, z, yaw ) );
			const tex = canvasTex( 2048, 160, ( q, w, h ) => { q.fillStyle = '#111317'; q.fillRect( 0, 0, w, h ); for ( let i = 0; i < 8; i ++ ) for ( let j = 0; j < 4; j ++ ) { q.fillStyle = ( i + j ) % 2 ? '#f3f3ef' : '#111317'; q.fillRect( i * 40, j * 40, 40, 40 ); q.fillRect( w - 320 + i * 40, j * 40, 40, 40 ); } q.fillStyle = '#f2c200'; q.font = 'bold 104px Arial'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText( c.R.name + '  ·  TALLINN RACING', w / 2, h / 2 + 6, w - 720 ); } );
			for ( const back of [ 0, 1 ] ) { const p = new THREE.PlaneGeometry( hw * 2 - 0.6, 1.0 ); p.rotateY( back ? 0 : Math.PI ); p.translate( 0, 5.9, back ? 0.27 : - 0.27 ); p.rotateY( yaw ); p.translate( x, y, z ); this.mesh( c, p, new THREE.MeshLambertMaterial( { map: tex } ), false ); }
			const cs = Math.cos( yaw ), sn = Math.sin( yaw );
			for ( const sx of [ - 1, 1 ] ) this.post( x + cs * sx * hw, z - sn * sx * hw, y, 6.6, 0.4 );

		}

		await idle();
		// ---- the paddock: gravel pad, tents, transporters, a grandstand ----
		for ( const p of I.pads || [] ) {

			const [ A, B ] = p, pos = [], uv = [], idx = [], N = 6;
			for ( let i = 0; i < A.length; i += 2 ) for ( let q = 0; q <= N; q ++ ) { const x = A[ i ] + ( B[ i ] - A[ i ] ) * q / N, z = A[ i + 1 ] + ( B[ i + 1 ] - A[ i + 1 ] ) * q / N; pos.push( x, this.ground( x, z ) + 0.03, z ); uv.push( x / 5, z / 5 ); }
			for ( let i = 0; i + 1 < A.length / 2; i ++ ) for ( let q = 0; q < N; q ++ ) { const a = i * ( N + 1 ) + q, b = a + N + 1; idx.push( a, b, a + 1, a + 1, b, b + 1 ); }
			const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) ); g.setIndex( idx ); g.computeVertexNormals();
			const m = this.mesh( c, g, M.pad, false, 2 ); m.material.side = THREE.DoubleSide;

		}

		const names = [];
		for ( const t of I.tents || [] ) {

			const [ x, z, yaw, ti ] = t, T = TEAMS[ ti ], y = this.ground( x, z ), w = 4.4, d = 6.2, parts = [];
			const roof = new THREE.ConeGeometry( 1, 0.7, 4, 1 ).toNonIndexed(); roof.rotateY( Math.PI / 4 ); roof.scale( w / 1.4142, 1, d / 1.4142 ); roof.translate( 0, 2.6 + 0.35, 0 ); parts.push( paint( roof, T.a ) );
			for ( const sx of [ - 1, 1 ] ) for ( const sz of [ - 1, 1 ] ) parts.push( box( 0.07, 2.6, 0.07, sx * w / 2, 1.3, sz * d / 2, 0xb9bcc0 ) );
			parts.push( box( w, 0.34, 0.04, 0, 2.43, - d / 2, T.a ), box( 0.04, 0.34, d, - w / 2, 2.43, 0, T.a ), box( 0.04, 0.34, d, w / 2, 2.43, 0, T.a ) );
			parts.push( box( w, 2.26, 0.03, 0, 1.13, - d / 2 + 0.02, 0xeeeeea ), box( 0.03, 2.26, d * 0.6, - w / 2 + 0.02, 1.13, - d * 0.2, 0xe4e4df ), box( 0.03, 2.26, d * 0.6, w / 2 - 0.02, 1.13, - d * 0.2, 0xe4e4df ) );
			parts.push( box( w - 0.1, 0.03, d - 0.1, 0, 0.03, 0, 0x34363a ) );
			parts.push( box( 0.95, 1.1, 0.5, - w / 2 + 0.7, 0.58, - d / 2 + 0.45, 0xc3231c ), box( 0.7, 0.95, 0.5, w / 2 - 0.6, 0.5, - d / 2 + 0.45, 0x25272b ) );
			for ( let k = 0; k < 3; k ++ ) parts.push( box( 0.62, 0.22, 0.62, w / 2 - 0.55, 0.14 + k * 0.23, d / 2 - 0.9, 0x18181a ) ); // spare tyres
			solid.push( local( parts, x, y, z, yaw ) );
			const f = new THREE.PlaneGeometry( w - 0.1, 0.32 ), uv = f.attributes.uv, R = TEAMS.length;
			for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - ti / R : 1 - ( ti + 1 ) / R );
			f.translate( 0, 2.43, d / 2 + 0.03 ); f.rotateY( yaw ); f.translate( x, y, z ); names.push( f );
			const s = Math.sin( yaw ), co = Math.cos( yaw ), L2 = ( lx, lz ) => [ x + co * lx + s * lz, z - s * lx + co * lz ];
			for ( const sx of [ - 1, 1 ] ) for ( const sz of [ - 1, 1 ] ) { const [ px, pz ] = L2( sx * w / 2, sz * d / 2 ); this.post( px, pz, y, 2.6, 0.12 ); }
			for ( let k = - 1.5; k <= 1.5; k += 1 ) { const [ px, pz ] = L2( k, - d / 2 ); this.post( px, pz, y, 2.2, 0.5 ); }

		}

		for ( const l of I.lorries || [] ) {

			const [ x, z, yaw, ti ] = l, T = TEAMS[ ti ], y = this.ground( x, z ), len = 11, g = [], bl = len - 2.7, bc = - len / 2 + bl / 2, cc = len / 2 - 1.3;
			g.push( box( 2.5, 2.7, bl, 0, 2.05, bc, T.a ), box( 2.52, 0.14, bl, 0, 0.62, bc, 0x2b2d31 ), box( 2.54, 0.12, bl, 0, 3.44, bc, 0xd9d9d3 ), box( 2.52, 0.3, bl * 0.92, 0, 1.3, bc, T.b ) );
			g.push( box( 2.4, 2.2, 2.5, 0, 1.75, cc, 0xf1f1ee ), box( 2.2, 0.8, 0.06, 0, 2.45, len / 2 - 0.02, 0x14202c ), box( 2.4, 0.5, 0.4, 0, 0.9, len / 2 - 0.1, 0x2b2d31 ) );
			for ( const sz of [ - len / 2 + 1.3, - len / 2 + 2.6, len / 2 - 1.2 ] ) for ( const sx of [ - 1, 1 ] ) g.push( box( 0.3, 1.0, 1.0, sx * 1.15, 0.5, sz, 0x151517 ) );
			solid.push( local( g, x, y, z, yaw ) );
			const R = TEAMS.length;
			for ( const sx of [ - 1, 1 ] ) { const f = new THREE.PlaneGeometry( bl * 0.8, 0.6 ), uv = f.attributes.uv; for ( let k = 0; k < 4; k ++ ) uv.setY( k, k < 2 ? 1 - ti / R : 1 - ( ti + 1 ) / R ); f.rotateY( sx * Math.PI / 2 ); f.translate( sx * 1.27, 2.5, bc ); f.rotateY( yaw ); f.translate( x, y, z ); names.push( f ); }
			const s = Math.sin( yaw ), co = Math.cos( yaw );
			for ( let t = - len / 2 + 0.6; t < len / 2; t += 1.4 ) this.post( x + s * t, z + co * t, y, 3.4, 1.15 );

		}

		if ( names.length ) this.mesh( c, mergeGeometries( names ), M.teams, false );
		for ( const sd of I.stands || [] ) {

			// a scaffold grandstand: six rows stepping up away from the track, seats in the city's blue and white, a back wall
			const [ x, z, yaw, len ] = sd, y = this.ground( x, z ), parts = [], ROWS = 6;
			for ( let r = 0; r < ROWS; r ++ ) {

				const zz = 1.6 - r * 0.85, yy = 0.5 + r * 0.42;
				parts.push( box( len, 0.08, 0.8, 0, yy, zz, 0x9a9da1 ), box( len - 0.2, 0.34, 0.36, 0, yy + 0.22, zz - 0.15, r % 2 ? 0xf3f3ef : 0x0061a8 ) );
				for ( let q = - len / 2; q <= len / 2 + 0.01; q += len / Math.round( len / 3.2 ) ) parts.push( box( 0.07, yy, 0.07, q, yy / 2, zz, 0x74777c ) );

			}

			parts.push( box( len, 1.3, 0.05, 0, 0.5 + ROWS * 0.42 + 0.3, 1.6 - ROWS * 0.85 + 0.3, 0x25272b ), box( len, 0.9, 0.05, 0, 0.55, 2.1, 0x0061a8 ) );
			solid.push( local( parts, x, y, z, yaw ) );
			const s = Math.sin( yaw ), co = Math.cos( yaw );
			for ( let q = - len / 2; q <= len / 2; q += 1.3 ) for ( const lz of [ 2.0, 0.4, - 1.4, - 3.2 ] ) this.post( x + co * q + s * lz, z - s * q + co * lz, y, 3, 0.9 );

		}

		if ( solid.length ) this.mesh( c, mergeGeometries( solid ), M.vc );
		{ const m = soft.mesh( M.vc ); if ( m ) { m.castShadow = m.receiveShadow = true; m.userData.sh = 1; c.group.add( m ); } }
		await idle();

		// ---- flags: the national and the city flag along the start, the teams' in the paddock ----
		const FL = ( I.flags || [] ).map( f => ( { x: f[ 0 ], z: f[ 1 ], y: this.ground( f[ 0 ], f[ 1 ] ), code: f[ 2 ] === 'N' ? 'ee' : f[ 2 ] === 'T' ? 'tln' : f[ 2 ] === 'H' ? 'harku' : f[ 2 ] === 'M' ? 't' + f[ 3 ] : f[ 3 ] % 2 ? 'tln' : 'ee', h: f[ 2 ] === 'M' ? 5.5 : 7 } ) );
		const fg = buildFlags( FL );
		if ( fg ) { c.group.add( fg.group ); fg.items.forEach( ( it, k ) => this.soft( FL[ k ].x, FL[ k ].z, FL[ k ].y, FL[ k ].h, 0.1, it ) ); }

		stagger( c.group ); // buffers and textures go to the card with the reveal budget (reveal.js)
		this.scene.add( c.group ); c.state = 2;
		this.cars( c ); // on their own: the next piece of the circuit does not wait for car models

	}

	// ---- street furniture (scripts/street/build-streetkit.py): all of it goes down when a car drives into it ----
	furniture( c, I, soft, M ) {

		// on or under a bridge deck it is not clear which level a post stands on: leave those out
		const W = this.world, decked = ( x, z ) => { const h = W.height( x, z ); return W.ground( x, z, h + 15 ) > h + 2; };
		if ( I.bol ) I.bol = I.bol.filter( v => ! decked( v[ 0 ], v[ 1 ] ) );
		if ( I.isl ) I.isl = I.isl.filter( v => ! decked( v[ 0 ], v[ 1 ] ) );
		if ( I.lgate ) I.lgate = I.lgate.filter( v => ! decked( v[ 0 ], v[ 1 ] ) );

		// bollards: a dark steel post with two reflective bands; concrete blocks; flower planters
		for ( const v of I.bol || [] ) {

			const [ x, z, k ] = v, y = this.ground( x, z ), it = item( x, y, z );
			if ( k === 0 ) {

				const g = new THREE.CylinderGeometry( 0.065, 0.075, 0.95, 8 ).toNonIndexed(); g.translate( x, y + 0.475, z ); soft.add( paint( g, 0x2a2d30 ), it );
				for ( const h of [ 0.7, 0.84 ] ) { const b = new THREE.CylinderGeometry( 0.078, 0.078, 0.06, 8 ).toNonIndexed(); b.translate( x, y + h, z ); soft.add( paint( b, 0xe9e9e4 ), it ); }
				this.soft( x, z, y, 0.95, 0.08, it );

			} else if ( k === 1 ) {

				const ry = hash( x, z ) * Math.PI;
				soft.add( box( 1.2, 0.6, 0.6, x, y + 0.3, z, 0xa7a49d, ry ), it );
				this.soft( x, z, y, 0.6, 0.2, it ); this.loss( x, z, 0.1 );

			} else {

				const g = new THREE.CylinderGeometry( 0.42, 0.36, 0.55, 10 ).toNonIndexed(); g.translate( x, y + 0.27, z ); soft.add( paint( g, 0x8a8278 ), it );
				const s2 = new THREE.SphereGeometry( 0.4, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2 ).toNonIndexed(); s2.scale( 1, 0.6, 1 ); s2.translate( x, y + 0.55, z ); soft.add( paint( s2, 0x3f7a35 ), it );
				this.soft( x, z, y, 0.9, 0.24, it ); this.loss( x, z, 0.08 );

			}

		}

		// parking barriers: a grey post with the motor box, a red and white arm across the way; the arm snaps down when hit
		for ( const v of I.lgate || [] ) {

			const [ x, z, yaw, len ] = v, y = this.ground( x, z ), it = item( x, y, z ), fx = Math.sin( yaw ), fz = Math.cos( yaw );
			soft.add( box( 0.3, 1.0, 0.3, x, y + 0.5, z, 0xc9ccd0, yaw ), it );
			const n = Math.max( 2, Math.round( len / 0.5 ) );
			for ( let q = 0; q < n; q ++ ) { const a = 0.2 + ( q + 0.5 ) * ( len - 0.2 ) / n; soft.add( box( 0.06, 0.07, ( len - 0.2 ) / n + 0.002, x + fx * a, y + 0.95, z + fz * a, q % 2 ? 0xf3f3ef : 0xd8281e, yaw ), it ); }
			for ( let a = 0.8; a < len; a += 0.7 ) this.soft( x + fx * a, z + fz * a, y + 0.3, 0.8, 0.05, it );
			this.soft( x, z, y, 1.0, 0.18, it );

		}

		// keep-right posts on island noses: a grey post, the blue disc (413) facing the traffic, a yellow-black reflector
		const sg = new Batch();
		for ( const v of I.isl || [] ) {

			const [ x, z, yaw ] = v, y = this.ground( x, z ), it = item( x, y, z ), fx = Math.sin( yaw ), fz = Math.cos( yaw );
			soft.add( box( 0.06, 1.9, 0.06, x, y + 0.95, z, 0x9a9da2 ), it );
			soft.add( box( 0.2, 0.42, 0.05, x + fx * 0.04, y + 0.55, z + fz * 0.04, 0xf2c200, yaw ), it );
			for ( let q = 0; q < 3; q ++ ) soft.add( box( 0.205, 0.05, 0.052, x + fx * 0.04, y + 0.41 + q * 0.13, z + fz * 0.04, 0x16181c, yaw ), it );
			const f = new THREE.PlaneGeometry( 0.6, 0.6 ); f.rotateY( yaw ); f.translate( x + fx * 0.05, y + 1.55, z + fz * 0.05 ); sg.add( f, it );
			this.soft( x, z, y, 1.9, 0.08, it );

		}

		{ const m = sg.mesh( M.isl ); if ( m ) { m.userData.sh = 1; c.group.add( m ); } }

		// flags on the street lamps: a holder from the pole at 4.5 m pointing over the road, the cloth hanging from it.
		// The lamps are the streets' own (roads.js props): a flag waits until its lamp has been built (`lampFlagsTry`)
		if ( I.lflag && I.lflag.length ) { c.flagWait = I.lflag.slice(); c.flagTries = 0; this.lampFlagsTry( c ); }

	}

	lampFlagsTry( c ) {

		const W = this.world, list = [], rest = [];
		for ( const v of c.flagWait ) {

			const [ x, z, yaw, code ] = v;
			let lamp = null, d = 1.2;
			for ( const p of W.treesNear( x, z, 1.2 ) ) if ( p.type === 1 && ! p.fallen ) { const e = Math.hypot( p.x - x, p.z - z ); if ( e < d ) { d = e; lamp = p; } }
			// one holder a lamp (Pirita bridge lists its median lamps once for each carriageway): it carries both flags
			if ( lamp ) { if ( ! this.flagLamps.has( lamp ) ) { this.flagLamps.add( lamp ); list.push( { x: lamp.x, z: lamp.z, y: lamp.y, yaw, code, lamp } ); } } else rest.push( v );

		}

		c.flagWait = rest.length && ++ c.flagTries < 40 ? rest : null;
		const fg = buildLampFlags( list );
		if ( fg ) { c.group.add( fg.group ); fg.items.forEach( ( it, k ) => this.lampFlags.push( { it, lamp: list[ k ].lamp, dx: Math.sin( list[ k ].yaw ), dz: Math.cos( list[ k ].yaw ) } ) ); }

	}

	// how much of its speed a car loses knocking the post at ( x, z ) down (src/vehicle.js `tr.loss`)
	loss( x, z, v ) { const L = this.cells.get( Math.floor( x / 16 ) + ',' + Math.floor( z / 16 ) ); if ( L && L.length ) L[ L.length - 1 ].loss = v; }

	// foam pads round the trees standing within 7.5 m of a forest stage's racing line (red and white, 2 m high), solid like the tree
	treePads( c, solid ) {

		const L = ( c.it.rubber || [] ).flat(), seen = new Set(), W = this.world, out = [];
		for ( const p of L ) {

			W.treesNear( p[ 0 ], p[ 1 ], 9, out );
			for ( const t of out ) {

				if ( t.type === - 1 || t.c === undefined || seen.has( t.x + ',' + t.z ) ) continue;
				if ( Math.hypot( t.x - p[ 0 ], t.z - p[ 1 ] ) > 7.5 ) continue;
				const rr = Math.max( 0.3, t.r ) + 0.16;
				seen.add( t.x + ',' + t.z );
				for ( let b = 0; b < 3; b ++ ) { const g = new THREE.CylinderGeometry( rr, rr, 0.62, 12, 1, false ).toNonIndexed(); g.deleteAttribute( 'uv' ); g.translate( t.x, t.y + 0.33 + b * 0.66, t.z ); solid.push( paint( g, b % 2 ? 0xf3f3ef : 0xd8281e ) ); }

			}

		}

	}

	// ---- the rally cars under the tents: light parked copies, one at a time ----
	async cars( c ) {

		const idle = nextIdle; // each step after a drawn frame (idle.js), never inside one
		for ( const o of c.it.cars || [] ) {

			const [ x, z, yaw, id ] = o;
			const ok = await carLod( id );
			if ( ! ok ) continue;
			const car = buildStill( id, 0 ); if ( this.setEnv ) this.setEnv( car );
			const y = this.ground( x, z );
			car.root.position.set( x, y + 0.56 + 0.04, z ); car.root.rotation.y = yaw;
			car.shadow.visible = false;
			if ( this.warm ) try { await this.warm( car ); } catch {}
			stagger( car.root ); c.group.add( car.root );
			const fx = Math.sin( yaw ), fz = Math.cos( yaw );
			for ( const s of [ - 1.5, - 0.5, 0.5, 1.5 ] ) this.post( x + fx * s, z + fz * s, y, 1.4, 0.55 );
			await idle();

		}

	}

}
