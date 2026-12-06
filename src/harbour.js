import * as THREE from 'three';
import { SEA_LEVEL } from './roads.js';

// Quay edges in the harbours (Vanasadam, Muuga). public/harbour.json (scripts/harbour/build-harbour.py) gives the water's
// edge read off the orthophoto, land on the left walking along. The terrain is 5 m nodes, so on its own the ground would
// sag down to the water over the last few metres: here a concrete quay deck 6 m deep lies on the ground's height along the
// edge, with the quay wall going down into the water, a dark wet band at the waterline and mooring bollards.
// Where the land at the edge is under a metre high it is a beach or a rubble bank, not a quay: a dark stone bank face
// without deck or bollards. The ground itself is not drawn over the water (roads.js, harbour mask).
// Built in pieces of about 150 m when the car comes within NEAR, hidden beyond FAR.

const NEAR = 1100, FAR = 1700, DECK = 6, FOOT = SEA_LEVEL - 3, MIN_TOP = 1.0, MIN_BANK = 0.12;

export class Harbour {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.items = null;
		this.deck = new THREE.MeshLambertMaterial( { color: 0xa9a7a0, emissive: 0x2a2926 } );
		this.wall = new THREE.MeshLambertMaterial( { color: 0x9c9a93, emissive: 0x24231f, vertexColors: true } );
		this.iron = new THREE.MeshLambertMaterial( { color: 0x2b2d30 } );
		this.bollard = new THREE.CylinderGeometry( 0.22, 0.28, 0.55, 10 ).translate( 0, 0.275, 0 );

	}

	init() {

		const h = this.world.harbour;
		this.items = [];
		if ( ! h ) return;
		for ( const e of h.edges ) {

			// pieces of ~150 m (they share their end point)
			let a = 0, len = 0;
			for ( let k = 2; k < e.length; k += 2 ) {

				len += Math.hypot( e[ k ] - e[ k - 2 ], e[ k + 1 ] - e[ k - 1 ] );
				if ( len > 150 || k === e.length - 2 ) {

					const p = e.slice( a, k + 2 );
					let x = 0, z = 0;
					for ( let i = 0; i < p.length; i += 2 ) { x += p[ i ]; z += p[ i + 1 ]; }
					this.items.push( { p, x: x / ( p.length / 2 ), z: z / ( p.length / 2 ), state: 0, mesh: null } );
					a = k; len = 0;

				}

			}

		}

	}

	update( x, z ) {

		if ( ! this.items ) { if ( ! this.world.ready ) return; this.init(); }
		for ( const it of this.items ) {

			const d = Math.hypot( x - it.x, z - it.z );
			if ( it.state === 0 && d < NEAR ) {

				it.state = 1;
				const keys = new Map();
				for ( let i = 0; i < it.p.length; i += 2 ) {

					const [ tx, ty ] = this.world.tileKey( it.p[ i ] + 542000, - it.p[ i + 1 ] + 6589000 );
					keys.set( tx + '_' + ty, [ tx, ty ] );

				}

				Promise.all( [ ...keys.values() ].map( ( [ tx, ty ] ) => this.world.loadTerrain( tx, ty ) ) )
					.then( () => this.build( it ) ).catch( () => { it.state = 0; } );

			}

			if ( it.mesh ) it.mesh.visible = d < FAR;
			if ( it.state === 2 && d > FAR + 400 ) { this.group.remove( it.mesh ); it.mesh.traverse( o => o.geometry && o.geometry !== this.bollard && o.geometry.dispose() ); it.mesh = null; it.state = 0; }

		}

	}

	build( it ) {

		if ( it.state !== 1 ) return;
		const W = this.world, p = it.p, n = p.length / 2;
		// inland normal of every point (averaged over its two pieces) and the quay's top there
		const pts = [];
		for ( let i = 0; i < n; i ++ ) {

			const x = p[ i * 2 ], z = p[ i * 2 + 1 ];
			const a = Math.max( 0, i - 1 ), b = Math.min( n - 1, i + 1 );
			let dx = p[ b * 2 ] - p[ a * 2 ], dz = p[ b * 2 + 1 ] - p[ a * 2 + 1 ];
			const L = Math.hypot( dx, dz ) || 1; dx /= L; dz /= L;
			const nx = dz, nz = - dx; // left of the walking direction = land
			const top = W.height( x + nx * 1.5, z + nz * 1.5 );
			// a sliver of land (the photo between two berths) is not a quay: nothing is drawn where it is water 3 m inland
			const sliver = W.harbourWater( x + nx * 3, z + nz * 3 ) === true || W.harbourWater( x + nx * DECK, z + nz * DECK ) === true;
			pts.push( { x, z, nx, nz, top, ok: ! sliver && top - SEA_LEVEL > MIN_BANK, quay: top - SEA_LEVEL > MIN_TOP } );

		}

		const dp = [], di = [], wp = [], wc = [], wi = [], bol = [];
		const WET = new THREE.Color( 0x3c3d39 ), DRY = new THREE.Color( 0xffffff ), BANK = new THREE.Color( 0x6d6a63 );
		let walked = 0;
		for ( let i = 0; i < n - 1; i ++ ) {

			const A = pts[ i ], B = pts[ i + 1 ];
			const seg = Math.hypot( B.x - A.x, B.z - A.z );
			if ( ! A.ok || ! B.ok ) { walked += seg; continue; }
			const quay = A.quay && B.quay;
			// deck: edge and 6 m inland, each on the ground's own height (+4 cm)
			const v = dp.length / 3;
			for ( const P of [ A, B ] ) {

				dp.push( P.x, P.top + 0.04, P.z );
				const ix = P.x + P.nx * DECK, iz = P.z + P.nz * DECK;
				dp.push( ix, W.height( ix, iz ) + 0.04, iz );

			}

			if ( quay ) di.push( v, v + 2, v + 1, v + 1, v + 2, v + 3 );
			// wall: from the deck's edge down into the water; dark below the waterline + 0.5 m
			const w = wp.length / 3, mid = SEA_LEVEL + 0.5;
			for ( const P of [ A, B ] ) {

				const ox = - P.nx * 0.02, oz = - P.nz * 0.02;
				wp.push( P.x + ox, P.top + 0.04, P.z + oz, P.x + ox, mid, P.z + oz, P.x + ox, mid - 0.01, P.z + oz, P.x + ox, FOOT, P.z + oz );
				for ( const c of quay ? [ DRY, DRY, WET, WET ] : [ BANK, BANK, WET, WET ] ) wc.push( c.r, c.g, c.b );

			}

			for ( let s = 0; s < 3; s += 2 ) wi.push( w + s, w + 4 + s, w + s + 1, w + s + 1, w + 4 + s, w + 5 + s );
			// a bollard every 24 m, 0.7 m in from the edge
			for ( let d = Math.ceil( walked / 24 ) * 24 - walked; quay && d < seg; d += 24 ) {

				const f = d / seg, x = A.x + ( B.x - A.x ) * f + A.nx * 0.7, z = A.z + ( B.z - A.z ) * f + A.nz * 0.7;
				bol.push( x, W.height( x, z ) + 0.04, z );

			}

			walked += seg;

		}

		const g = new THREE.Group();
		if ( di.length ) {

			const gd = new THREE.BufferGeometry();
			gd.setAttribute( 'position', new THREE.Float32BufferAttribute( dp, 3 ) ); gd.setIndex( di ); gd.computeVertexNormals();
			const md = new THREE.Mesh( gd, this.deck ); md.receiveShadow = true; g.add( md );
			const gw = new THREE.BufferGeometry();
			gw.setAttribute( 'position', new THREE.Float32BufferAttribute( wp, 3 ) ); gw.setAttribute( 'color', new THREE.Float32BufferAttribute( wc, 3 ) );
			gw.setIndex( wi ); gw.computeVertexNormals();
			const mw = new THREE.Mesh( gw, this.wall ); mw.material.side = THREE.DoubleSide; g.add( mw );

		}

		if ( bol.length ) {

			const im = new THREE.InstancedMesh( this.bollard, this.iron, bol.length / 3 ), m = new THREE.Matrix4();
			for ( let i = 0; i < bol.length / 3; i ++ ) im.setMatrixAt( i, m.makeTranslation( bol[ i * 3 ], bol[ i * 3 + 1 ], bol[ i * 3 + 2 ] ) );
			im.castShadow = true; g.add( im );

		}

		it.mesh = g; it.state = 2;
		this.group.add( g );

	}

}
