import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import DATA from './fuel-data.json';

// Fuel station canopies (scripts/ground/fuel.py: the roofs OpenStreetMap draws on a fuel station's ground). Each is a
// flat roof 4.8 m over the forecourt on a row of pillars (two rows under a wide one), with a pump island and two
// pumps at every pillar. The car drives under the roof; pillars, islands and pumps are solid. Built when the car
// comes near, like the bridges in structures.js.

const NEAR = 600, FAR = 1100, CLEAR = 4.8, DEPTH = 0.75;

export class Fuel {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.items = DATA.map( d => {

			const O = d.o, cx = O.reduce( ( a, p ) => a + p[ 0 ], 0 ) / O.length, cz = O.reduce( ( a, p ) => a + p[ 1 ], 0 ) / O.length;
			return { d, cx, cz, r: Math.max( ...O.map( p => Math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) ) ), state: 0, mesh: null, bvh: null, box: null };

		} );
		this.mats = {
			roof: new THREE.MeshStandardMaterial( { color: 0xf2f2ef, roughness: 0.6 } ),
			// the underside is lit by the canopy's own lamps
			under: new THREE.MeshStandardMaterial( { color: 0xdedcd6, roughness: 0.8, emissive: 0xfffaf0, emissiveIntensity: 0.35 } ),
			pillar: new THREE.MeshStandardMaterial( { color: 0xe8e8e4, roughness: 0.5 } ),
			island: new THREE.MeshStandardMaterial( { color: 0xb8b6b0, roughness: 0.95 } ),
			pump: new THREE.MeshStandardMaterial( { color: 0xf5f5f3, roughness: 0.4 } ),
			stripe: new THREE.MeshStandardMaterial( { color: 0x2b2f36, roughness: 0.5 } ),
		};
		this.hook();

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
				this.world.loadTerrain( tx, ty ).then( () => this.build( it ) ).catch( () => { it.state = 0; } );

			}

			if ( it.mesh ) it.mesh.visible = d < FAR;

		}

	}

	build( it ) {

		const W = this.world, O = it.d.o;
		// the forecourt's level: the lowest ground under the roof, so the roof is high enough everywhere
		let y0 = Infinity;
		for ( const [ x, z ] of O ) y0 = Math.min( y0, W.height( x, z ) );
		y0 = Math.min( y0, W.height( it.cx, it.cz ) ) + 0.07;
		const yb = y0 + CLEAR, yt = yb + DEPTH;

		// the roof slab: top, underside and edges
		const shape = O.map( ( [ x, z ] ) => new THREE.Vector2( x, z ) );
		if ( THREE.ShapeUtils.isClockWise( shape ) ) shape.reverse();
		const tris = THREE.ShapeUtils.triangulateShape( shape, [] );
		const top = [], bot = [], side = [];
		for ( const [ a, b, c ] of tris ) {

			// counter-clockwise in (x, z) is clockwise seen from above (z points south): flip for the top face
			top.push( shape[ a ].x, yt, shape[ a ].y, shape[ c ].x, yt, shape[ c ].y, shape[ b ].x, yt, shape[ b ].y );
			bot.push( shape[ a ].x, yb, shape[ a ].y, shape[ b ].x, yb, shape[ b ].y, shape[ c ].x, yb, shape[ c ].y );

		}

		for ( let i = 0; i < shape.length; i ++ ) {

			const p = shape[ i ], q = shape[ ( i + 1 ) % shape.length ];
			side.push( p.x, yb, p.y, q.x, yb, q.y, q.x, yt, q.y, p.x, yb, p.y, q.x, yt, q.y, p.x, yt, p.y );

		}

		const geo = a => { const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( a, 3 ) ); g.computeVertexNormals(); return g; };
		const grp = new THREE.Group();
		grp.add( new THREE.Mesh( geo( top ), this.mats.roof ), new THREE.Mesh( geo( bot ), this.mats.under ) );
		const edge = new THREE.Mesh( geo( side ), this.mats.roof );
		edge.material = this.mats.roof.clone(); edge.material.side = THREE.DoubleSide;
		grp.add( edge );

		// main axis: the longest span of the outline
		let ax = 1, az = 0, best = 0;
		for ( let i = 0; i < O.length; i ++ ) for ( let j = i + 1; j < O.length; j ++ ) {

			const dx = O[ j ][ 0 ] - O[ i ][ 0 ], dz = O[ j ][ 1 ] - O[ i ][ 1 ], d = dx * dx + dz * dz;
			if ( d > best ) { best = d; const l = Math.sqrt( d ); ax = dx / l; az = dz / l; }

		}

		const cx = - az, cz = ax;
		let a0 = 1e9, a1 = - 1e9, c0 = 1e9, c1 = - 1e9;
		for ( const [ x, z ] of O ) { const a = ( x - it.cx ) * ax + ( z - it.cz ) * az, c = ( x - it.cx ) * cx + ( z - it.cz ) * cz; a0 = Math.min( a0, a ); a1 = Math.max( a1, a ); c0 = Math.min( c0, c ); c1 = Math.max( c1, c ); }
		const len = a1 - a0, wid = c1 - c0;
		const rows = wid > 15 ? [ c0 + wid * 0.28, c1 - wid * 0.28 ] : [ ( c0 + c1 ) / 2 ];
		const n = Math.max( 1, Math.round( ( len - 4 ) / 8 ) + 1 );
		const yaw = Math.atan2( ax, az );
		const solid = [];
		const box = ( w, h, d, a, c, y, mat ) => {

			const g = new THREE.BoxGeometry( w, h, d );
			g.rotateY( yaw );
			g.translate( it.cx + ax * a + cx * c, y + h / 2, it.cz + az * a + cz * c );
			solid.push( g );
			const m = new THREE.Mesh( g, mat );
			m.castShadow = true;
			grp.add( m );

		};

		for ( const c of rows ) for ( let k = 0; k < n; k ++ ) {

			const a = n === 1 ? ( a0 + a1 ) / 2 : a0 + 2 + ( len - 4 ) * k / ( n - 1 );
			const yg = W.height( it.cx + ax * a + cx * c, it.cz + az * a + cz * c ) + 0.07;
			box( 1.1, 0.16, 5.2, a, c, yg, this.mats.island ); // the island runs along the roof, the lanes beside it
			box( 0.45, yb - yg, 0.45, a, c, yg, this.mats.pillar );
			for ( const s of [ - 1.6, 1.6 ] ) {

				box( 0.55, 1.75, 0.9, a + s, c, yg + 0.16, this.mats.pump );
				box( 0.57, 0.22, 0.92, a + s, c, yg + 1.45, this.mats.stripe );

			}

		}

		this.group.add( grp );
		it.mesh = grp;
		const all = mergeGeometries( solid.map( g => { const q = g.clone(); q.deleteAttribute( 'uv' ); q.deleteAttribute( 'normal' ); return q; } ) );
		it.bvh = new MeshBVH( all );
		all.computeBoundingBox();
		it.box = all.boundingBox;
		it.state = 2;

	}

}
