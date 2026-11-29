import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import DATA from './structures-data.json';

// Bridges the street renderer leaves out (scripts/prepare-structures.mjs): railway viaducts over streets and
// bridge outlines with no road on them (the Rail Baltica bridges at Ülemiste). Each is a concrete deck on its
// OpenStreetMap outline with parapets, abutments down to the ground, piers where there is no street under them,
// and the tracks on top. The deck rises from the embankment at one end to the other and always clears the street
// under it. Built when the car comes near (the terrain must be there), solid for the car.

const NEAR = 1400, FAR = 2000;

export class Structures {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.items = DATA.b.map( b => {

			const cx = b.o.reduce( ( a, p ) => a + p[ 0 ], 0 ) / b.o.length, cz = b.o.reduce( ( a, p ) => a + p[ 1 ], 0 ) / b.o.length;
			const r = Math.max( ...b.o.map( p => Math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) ) );
			return { b, cx, cz, r, state: 0, mesh: null, bvh: null, box: null };

		} );
		const T = new THREE.TextureLoader();
		void T;
		this.mats = {
			concrete: new THREE.MeshStandardMaterial( { color: 0xb5b3ad, roughness: 0.9, map: concreteTex(), side: THREE.DoubleSide } ),
			dark: new THREE.MeshStandardMaterial( { color: 0x8a8882, roughness: 0.95 } ),
			ballast: new THREE.MeshStandardMaterial( { color: 0x5a5650, roughness: 1 } ),
			steel: new THREE.MeshStandardMaterial( { color: 0x8a8d92, roughness: 0.35, metalness: 0.8 } ),
		};
		this.hook();

	}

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
				Promise.resolve( this.world.loadTerrain( tx, ty )?.promise ).then( () => this.build( it ) ).catch( e => { console.warn( 'bridge', e ); it.state = 0; } );

			}

			if ( it.mesh ) it.mesh.visible = d < FAR;

		}

	}

	build( it ) {

		const W = this.world, b = it.b, O = b.o, h = ( x, z ) => W.smoothAt( x, z );
		// main axis: the longest direction of the outline (the rails when there are any)
		let ax = 1, az = 0;
		if ( b.r.length ) { const r = b.r[ 0 ], a = r[ 0 ], c = r[ r.length - 1 ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ) || 1; ax = ( c[ 0 ] - a[ 0 ] ) / l; az = ( c[ 1 ] - a[ 1 ] ) / l; }
		else {

			let best = 0;
			for ( let i = 0; i < O.length; i ++ ) for ( let j = i + 1; j < O.length; j ++ ) { const dx = O[ j ][ 0 ] - O[ i ][ 0 ], dz = O[ j ][ 1 ] - O[ i ][ 1 ], d = dx * dx + dz * dz; if ( d > best ) { best = d; const l = Math.sqrt( d ); ax = dx / l; az = dz / l; } }

		}

		const U = ( x, z ) => ( x - it.cx ) * ax + ( z - it.cz ) * az;
		const us = O.map( p => U( p[ 0 ], p[ 1 ] ) ), u0 = Math.min( ...us ), u1 = Math.max( ...us );
		// embankment heights just beyond both ends
		const endH = u => { const x = it.cx + ax * u, z = it.cz + az * u; let m = - Infinity; for ( let v = - 3; v <= 3; v += 1.5 ) m = Math.max( m, h( x - az * v, z + ax * v ) ); return m; };
		let yA = endH( u0 - 4 ), yB = endH( u1 + 4 );
		// clearance over whatever is under the deck (the terrain model has the street below, not the bridge)
		let low = Infinity;
		for ( let i = 0; i < 40; i ++ ) { const u = u0 + ( u1 - u0 ) * ( 0.15 + 0.7 * i / 39 ); for ( let v = - 4; v <= 4; v += 4 ) low = Math.min( low, h( it.cx + ax * u - az * v, it.cz + az * u + ax * v ) ); }
		const need = low + 5.3 + 1.3;
		const mn = Math.min( yA, yB ); if ( mn < need ) { yA += need - mn; yB += need - mn; }
		const top = ( x, z ) => { const t = ( U( x, z ) - u0 ) / ( u1 - u0 || 1 ); return yA + ( yB - yA ) * Math.min( 1, Math.max( 0, t ) ); };
		const TH = 1.3;
		it.dbg = { yA, yB, low, u0, u1, ax, az };

		const G = [];
		// deck: top and bottom faces from the outline, side walls round it
		const shape = O.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) );
		const tris = THREE.ShapeUtils.triangulateShape( shape, [] );
		const P = [];
		for ( const t of tris ) for ( const k of t ) P.push( O[ k ][ 0 ], top( O[ k ][ 0 ], O[ k ][ 1 ] ), O[ k ][ 1 ] );
		for ( const t of tris ) for ( const k of [ t[ 0 ], t[ 2 ], t[ 1 ] ] ) P.push( O[ k ][ 0 ], top( O[ k ][ 0 ], O[ k ][ 1 ] ) - TH, O[ k ][ 1 ] );
		const wall = ( a, b, ya0, ya1, yb0, yb1 ) => P.push( a[ 0 ], ya0, a[ 1 ], b[ 0 ], yb0, b[ 1 ], b[ 0 ], yb1, b[ 1 ], a[ 0 ], ya0, a[ 1 ], b[ 0 ], yb1, b[ 1 ], a[ 0 ], ya1, a[ 1 ] );
		const piers = [];
		for ( let i = 0; i < O.length; i ++ ) {

			const a = O[ i ], c = O[ ( i + 1 ) % O.length ];
			const ta = top( a[ 0 ], a[ 1 ] ), tc = top( c[ 0 ], c[ 1 ] );
			wall( a, c, ta - TH, ta, tc - TH, tc );
			const dx = c[ 0 ] - a[ 0 ], dz = c[ 1 ] - a[ 1 ], l = Math.hypot( dx, dz ) || 1;
			const along = Math.abs( ( dx * ax + dz * az ) / l );
			if ( along > 0.7 ) {

				// parapet along the long sides
				wall( a, c, ta, ta + 1.1, tc, tc + 1.1 );

			} else {

				// abutment: the end wall goes down into the ground
				wall( a, c, h( a[ 0 ], a[ 1 ] ) - 1, ta - TH, h( c[ 0 ], c[ 1 ] ) - 1, tc - TH );

			}

		}

		const deck = new THREE.BufferGeometry();
		deck.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
		deck.computeVertexNormals();
		// world-space UVs for the concrete
		const uv = []; for ( let i = 0; i < P.length; i += 3 ) uv.push( ( P[ i ] + P[ i + 2 ] ) / 4, P[ i + 1 ] / 4 );
		deck.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
		G.push( [ deck, this.mats.concrete ] );

		// piers every 22 m on long bridges, but never on a street or path under the deck
		const len = u1 - u0;
		if ( len > 34 ) {

			const n = Math.floor( len / 22 );
			for ( let k = 1; k <= n; k ++ ) {

				const u = u0 + len * k / ( n + 1 );
				for ( const v of [ - 1.6, 1.6 ] ) {

					const x = it.cx + ax * u - az * v, z = it.cz + az * u + ax * v;
					if ( W.surface( x, z ) % 7 || W.roads?.driveY( x, z, top( x, z ) - 3 ) != null ) continue;
					const y0 = h( x, z ) - 0.5, y1 = top( x, z ) - TH;
					if ( y1 - y0 < 1 ) continue;
					piers.push( new THREE.CylinderGeometry( 0.6, 0.6, y1 - y0, 10 ).translate( x, ( y0 + y1 ) / 2, z ) );

				}

			}

		}

		if ( piers.length ) G.push( [ mergeGeometries( piers.map( g => { g.deleteAttribute( 'uv' ); return g; } ) ), this.mats.dark ] );

		// tracks: ballast bed, sleepers left out, two rails (1520 mm)
		const strips = ( mat, offs, w, lift, hgt ) => {

			const Q = [];
			for ( const r of b.r ) for ( const o of offs ) for ( let i = 0; i + 1 < r.length; i ++ ) {

				const a = r[ i ], c = r[ i + 1 ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ) || 1, nx = - ( c[ 1 ] - a[ 1 ] ) / l, nz = ( c[ 0 ] - a[ 0 ] ) / l;
				const p = ( q, s ) => [ q[ 0 ] + nx * ( o + s * w / 2 ), q[ 1 ] + nz * ( o + s * w / 2 ) ];
				const A = p( a, - 1 ), B = p( a, 1 ), Cc = p( c, 1 ), D = p( c, - 1 );
				const y = q => top( q[ 0 ], q[ 1 ] ) + lift + hgt;
				Q.push( ...A.slice( 0, 1 ), y( A ), A[ 1 ], ...Cc.slice( 0, 1 ), y( Cc ), Cc[ 1 ], ...B.slice( 0, 1 ), y( B ), B[ 1 ], ...A.slice( 0, 1 ), y( A ), A[ 1 ], ...D.slice( 0, 1 ), y( D ), D[ 1 ], ...Cc.slice( 0, 1 ), y( Cc ), Cc[ 1 ] );

			}

			if ( ! Q.length ) return;
			const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( Q, 3 ) ); g.computeVertexNormals();
			G.push( [ g, mat, true ] );

		};

		strips( this.mats.ballast, [ 0 ], 3.2, 0.02, 0.2 );
		strips( this.mats.steel, [ - 0.76, 0.76 ], 0.08, 0.02, 0.36 );

		const grp = new THREE.Group();
		const solid = [];
		for ( const [ g, m, flat ] of G ) {

			const mesh = new THREE.Mesh( g, m );
			if ( flat ) m.side = THREE.DoubleSide;
			mesh.castShadow = true; mesh.receiveShadow = true;
			grp.add( mesh );
			if ( ! flat ) { const s = g.index ? g.toNonIndexed() : g.clone(); for ( const k of Object.keys( s.attributes ) ) if ( k !== 'position' ) s.deleteAttribute( k ); solid.push( s ); }

		}

		this.group.add( grp );
		it.mesh = grp;
		const all = mergeGeometries( solid );
		it.bvh = new MeshBVH( all );
		all.computeBoundingBox();
		it.box = all.boundingBox;
		it.state = 2;

	}

}

function concreteTex() {

	const c = document.createElement( 'canvas' ); c.width = c.height = 256;
	const x = c.getContext( '2d' );
	x.fillStyle = '#a3a19b'; x.fillRect( 0, 0, 256, 256 );
	for ( let i = 0; i < 9000; i ++ ) { const v = Math.random(); x.fillStyle = `rgba(${ v < 0.5 ? '0,0,0' : '255,255,255' },${ Math.random() * 0.07 })`; x.fillRect( Math.random() * 256, Math.random() * 256, 2, 2 ); }
	x.strokeStyle = 'rgba(40,40,40,0.25)'; x.lineWidth = 2;
	for ( let i = 0; i <= 256; i += 128 ) { x.beginPath(); x.moveTo( i, 0 ); x.lineTo( i, 256 ); x.stroke(); }
	// water streaks
	for ( let i = 0; i < 18; i ++ ) { x.fillStyle = 'rgba(30,30,25,0.06)'; x.fillRect( Math.random() * 256, 0, 3 + Math.random() * 6, 256 ); }
	const t = new THREE.CanvasTexture( c ); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
	return t;

}
