import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import DATA from './fuel-data.json';
import { bake, stagger } from './reveal.js';
import { nextIdle } from './idle.js';
import { KRISTIINE, buildKristiine } from './fuel-kristiine.js';
import { buildStation, paint, lettering, letterAspect } from './fuel-kit.js';

// Fuel stations (scripts/ground/fuel.py: the roofs OpenStreetMap draws on a fuel station's ground, with the roof's own
// rectangle, the way the cars drive under it, whether it is unmanned and a place for the price pylon). The stations
// themselves are put together in src/fuel-kit.js (every chain's own look) and src/fuel-kristiine.js (the one at the game's
// start, by hand); this file loads the pump model (public/models/pump.glb, scripts/models/build-pump.mjs), builds a station
// when the car comes near, like the bridges in structures.js, makes its columns, islands, pumps and pylon solid, and gives
// a manned station's shop its glazed front.

const NEAR = 600, FAR = 1100, DETAIL = 130; // DETAIL: the small parts of a station are drawn within this (m)

// the forecourt under a roof: cast concrete in 4 m bays, lighter than the asphalt around it
let SLAB = null;
function slab() {

	if ( SLAB ) return SLAB;
	const c = document.createElement( 'canvas' ); c.width = c.height = 256;
	const g = c.getContext( '2d' );
	g.fillStyle = '#9a9c9c'; g.fillRect( 0, 0, 256, 256 );
	for ( let i = 0; i < 900; i ++ ) { const v = 140 + Math.random() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v},0.18)`; g.fillRect( Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3 ); }
	g.strokeStyle = 'rgba(60,62,64,0.75)'; g.lineWidth = 2; g.strokeRect( 1, 1, 254, 254 );
	// where the cars stand: a darker patch in the middle of each bay
	const r = g.createRadialGradient( 128, 128, 10, 128, 128, 120 ); r.addColorStop( 0, 'rgba(40,40,42,0.22)' ); r.addColorStop( 1, 'rgba(40,40,42,0)' ); g.fillStyle = r; g.fillRect( 0, 0, 256, 256 );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
	return SLAB = new THREE.MeshStandardMaterial( { map: t, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 10 } );

}

// the shop's glazed front: one 3 m bay of dark glass in slim frames with the lit shop behind it (shelves, a fridge wall)
let FRONT = null;
function shopGlass() {

	if ( FRONT ) return FRONT;
	const c = document.createElement( 'canvas' ); c.width = 256; c.height = 256;
	const g = c.getContext( '2d' );
	const sky = g.createLinearGradient( 0, 0, 0, 256 ); sky.addColorStop( 0, '#3b4f63' ); sky.addColorStop( 1, '#1c252e' ); g.fillStyle = sky; g.fillRect( 0, 0, 256, 256 );
	// the lit inside: ceiling lamps, shelves with goods
	g.fillStyle = 'rgba(255,238,200,0.5)'; g.fillRect( 0, 26, 256, 8 );
	for ( let k = 0; k < 4; k ++ ) { g.fillStyle = 'rgba(245,225,185,0.28)'; g.fillRect( 14, 70 + k * 38, 228, 26 ); for ( let i = 0; i < 16; i ++ ) { g.fillStyle = [ '#c8402e', '#e6b422', '#3d7ec2', '#4c9a56', '#e8e4da' ][ ( i * 7 + k * 3 ) % 5 ]; g.globalAlpha = 0.55; g.fillRect( 18 + i * 14, 74 + k * 38, 10, 18 ); g.globalAlpha = 1; } }
	g.fillStyle = '#23262b'; g.fillRect( 0, 0, 256, 10 ); g.fillRect( 0, 236, 256, 20 ); g.fillRect( 0, 0, 6, 256 ); g.fillRect( 250, 0, 6, 256 ); g.fillRect( 125, 0, 6, 256 );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
	return FRONT = t;

}

export class Fuel {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.items = DATA.map( d => {

			const O = d.o, cx = O.reduce( ( a, p ) => a + p[ 0 ], 0 ) / O.length, cz = O.reduce( ( a, p ) => a + p[ 1 ], 0 ) / O.length;
			return { d, cx, cz, r: Math.max( ...O.map( p => Math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) ) ), state: 0, mesh: null, bvh: null, box: null };

		} );
		this.mats = { dark: new THREE.MeshStandardMaterial( { color: 0x23262b, roughness: 0.6 } ) };
		// the pump model, shared by every pump of every station (the export is all metal: black without a sky to mirror)
		const L = new GLTFLoader(); L.setMeshoptDecoder( MeshoptDecoder );
		this.pump = L.loadAsync( './models/pump.glb' ).then( g => { g.scene.traverse( o => { if ( o.isMesh ) { o.castShadow = true; o.material.metalness = 0; o.material.roughness = 0.55; } } ); return g.scene; } ).catch( () => null );
		this.hook();
		window.__fuel = this; // for the test tools

	}

	// solid for the car: the world's nearest-point test also looks at the pillars and pumps
	hook() {

		const W = this.world, closest = W.closest.bind( W ), me = this, tmp = {};
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			for ( const it of me.items ) {

				if ( ! it.bvh || it.box.distanceToPoint( p ) > ( best ? best.distance : maxD ) ) continue;
				const h = it.bvh.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) { best = { point: h.point.clone(), distance: h.distance }; if ( target ) target.copy( h.point ); }

			}

			return best;

		};

	}

	update( x, z ) {

		for ( const it of this.items ) {

			const d = Math.hypot( x - it.cx, z - it.cz ) - it.r;
			if ( it.state === 0 && d < NEAR ) {

				it.state = 1;
				const [ tx, ty ] = this.world.tileKey( it.cx + 542000, - it.cz + 6589000 );
				Promise.all( [ this.pump, this.world.loadTerrain( tx, ty ) ] ).then( ( [ pump ] ) => this.build( it, pump ) ).catch( e => { console.warn( 'fuel', e ); it.state = 0; } );

			}

			if ( it.mesh ) {

				it.mesh.visible = d < FAR;
				// the small parts (pumps, terminals, bins, lamps, numbers) only near: about 50 draw calls of the four
				// stations round Kristiine were parts a few pixels big from across the street (8 Dec 2026)
				const near = d < DETAIL;
				if ( it.near !== near ) { it.near = near; it.mesh.traverse( o => { if ( o.userData.detail ) o.visible = near; } ); }

			}

			// the shop's front, once the buildings around the station are in (the wall is found by rays from under the roof)
			if ( it.state === 2 && d < 160 && ( it.shop || 0 ) < 12 && performance.now() > ( it.shopT || 0 ) ) { it.shopT = performance.now() + 1500; it.shop = ( it.shop || 0 ) + 1; nextIdle().then( () => { if ( it.mesh && it.shop !== 99 && this.shopFront( it ) ) it.shop = 99; } ); } // rays and a canvas: after a drawn frame (idle.js)

		}

	}

	// A shop that stands along one side of the roof gets its front: the building's own wall is found with rays from under the
	// the roof (the wall is where the map's building really stands, not where another map draws it), then a glazed front with
	// the lit shop behind it and the chain's fascia with its name above. Returns true when done (also when there is no shop).
	shopFront( it ) {

		const W = this.world, R = it.rect, o = new THREE.Vector3(), dir = new THREE.Vector3();
		const cx = - R.az, cz = R.ax;
		let best = null;
		for ( const [ nx, nz, half, tx, tz, L ] of [ [ cx, cz, R.wid / 2, R.ax, R.az, R.len ], [ - cx, - cz, R.wid / 2, R.ax, R.az, R.len ], [ R.ax, R.az, R.len / 2, cx, cz, R.wid ], [ - R.ax, - R.az, R.len / 2, cx, cz, R.wid ] ] ) {

			// rays outwards across the side, every metre and a half, from a metre inside the roof's edge
			const hits = [];
			for ( let s = - L / 2 - 4; s <= L / 2 + 4; s += 1.5 ) {

				o.set( R.mx + nx * ( half - 1 ) + tx * s, R.y0 + 1.5, R.mz + nz * ( half - 1 ) + tz * s ); dir.set( nx, 0, nz );
				const h = W.raycast( o, dir, 9 );
				hits.push( h ? [ s, h.distance - 1 ] : null );

			}

			// the longest run of hits at one distance: a straight wall along this side
			for ( let i = 0; i < hits.length; i ++ ) {

				if ( ! hits[ i ] ) continue;
				let j = i;
				while ( j + 1 < hits.length && hits[ j + 1 ] && Math.abs( hits[ j + 1 ][ 1 ] - hits[ i ][ 1 ] ) < 0.5 ) j ++;
				const run = hits[ j ][ 0 ] - hits[ i ][ 0 ];
				if ( run >= 6 && ( ! best || run > best.run ) ) best = { run, s0: hits[ i ][ 0 ], s1: hits[ j ][ 0 ], d: ( hits[ i ][ 1 ] + hits[ j ][ 1 ] ) / 2, nx, nz, half, tx, tz };
				i = j;

			}

		}

		if ( ! best ) return it.shop >= 11; // no wall yet: the buildings may still be loading
		// how tall the wall is: the highest ray that still meets it
		const sm = ( best.s0 + best.s1 ) / 2; let top = 2.4;
		for ( const h of [ 3, 3.6, 4.2, 4.8, 5.6 ] ) {

			o.set( R.mx + best.nx * ( best.half - 1 ) + best.tx * sm, R.y0 + h, R.mz + best.nz * ( best.half - 1 ) + best.tz * sm ); dir.set( best.nx, 0, best.nz );
			const k = W.raycast( o, dir, best.d + 2.5 );
			if ( k && Math.abs( k.distance - 1 - best.d ) < 1 ) top = h; else break;

		}

		const w = best.run - 0.8, px = R.mx + best.nx * ( best.half + best.d - 0.07 ) + best.tx * sm, pz = R.mz + best.nz * ( best.half + best.d - 0.07 ) + best.tz * sm;
		const ry = Math.atan2( - best.nx, - best.nz ), gh = Math.min( 2.7, top - 0.9 ), st = R.st;
		const tex = shopGlass().clone(); tex.needsUpdate = true; tex.repeat.set( Math.max( 1, Math.round( w / 3 ) ), 1 );
		const glass = new THREE.Mesh( new THREE.PlaneGeometry( w, gh ), new THREE.MeshBasicMaterial( { map: tex } ) );
		glass.position.set( px, R.y0 + 0.25 + gh / 2, pz ); glass.rotation.y = ry;
		// the sign over the glass in the chain's colour, the name in the middle; a dark plinth under it
		const fh = Math.min( 0.8, top - gh - 0.3 );
		const fas = new THREE.Mesh( new THREE.BoxGeometry( w + 0.6, fh, 0.14 ), paint( st.sign ) );
		fas.position.set( px + best.nx * - 0.02, R.y0 + 0.3 + gh + fh / 2, pz + best.nz * - 0.02 ); fas.rotation.y = ry;
		const plinth = new THREE.Mesh( new THREE.BoxGeometry( w + 0.6, 0.25, 0.1 ), this.mats.dark );
		plinth.position.set( px, R.y0 + 0.125, pz ); plinth.rotation.y = ry;
		stagger( glass ); stagger( fas ); stagger( plinth ); // shaders and buffers before they show (reveal.js)
		it.mesh.add( glass, fas, plinth );
		if ( st.name ) {

			const lh = fh * 0.6, lm = new THREE.Mesh( new THREE.PlaneGeometry( lh / letterAspect( st.name ), lh ), lettering( st.name, st.ink ) );
			lm.position.set( px - best.nx * 0.1, R.y0 + 0.3 + gh + fh / 2, pz - best.nz * 0.1 ); lm.rotation.y = ry; stagger( lm ); it.mesh.add( lm );

		}

		return true;

	}

	build( it, pump ) {

		const W = this.world, O = it.d.o;
		// the station at the game's start is built by hand (src/fuel-kristiine.js)
		if ( it.d.c && Math.hypot( it.d.c[ 0 ] - KRISTIINE[ 0 ], it.d.c[ 1 ] - KRISTIINE[ 1 ] ) < 30 ) {

			const k = buildKristiine( W, it.d, pump, slab() );
			it.rect = k.rect; it.shop = 99; // its shop front is part of the model
			return this.finish( it, k.grp, k.solid );

		}

		// every other station: the chain's own look, put together in src/fuel-kit.js
		const k = buildStation( W, it.d, pump, slab() );
		it.rect = k.rect;
		if ( it.d.auto || it.d.open ) it.shop = 99; // unmanned: no shop, whatever building happens to stand beside the roof
		this.finish( it, k.grp, k.solid );

	}

	// into the scene, with the solid parts as one collision tree
	finish( it, grp, solid ) {

		bake( grp, { colors: true, detail: 1.6 } ); // one mesh per kind of material, colours in the vertices: a station is about 60 separate parts otherwise
		stagger( grp );
		this.group.add( grp );
		it.mesh = grp;
		const all = mergeGeometries( solid.map( g => { const q = g.index ? g.toNonIndexed() : g.clone(); q.deleteAttribute( 'uv' ); q.deleteAttribute( 'normal' ); return q; } ) );
		it.bvh = new MeshBVH( all );
		all.computeBoundingBox();
		it.box = all.boundingBox;
		it.state = 2;

	}

}
