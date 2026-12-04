import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import DATA from './fuel-data.json';

// Fuel stations (scripts/ground/fuel.py: the roofs OpenStreetMap draws on a fuel station's ground, with the roof's own
// rectangle, the way the cars drive under it and a place for the price pylon). Each is a flat roof 4.8 m over the forecourt
// with the chain's colours on its edge, lamps under it, pump islands with a pillar, two pumps (public/models/pump.glb,
// scripts/models/build-pump.mjs) and guard hoops, and a price pylon at the roadside. Islands lie the way the cars drive:
// in line along a narrow roof, side by side under a wide one. The car drives under the roof; pillars, islands, pumps and
// the pylon are solid. Built when the car comes near, like the bridges in structures.js.

const NEAR = 600, FAR = 1100, CLEAR = 4.8, DEPTH = 0.75;

// The chains' looks: [ name pattern, fascia colour, band along its lower edge, lettering colour, name on the fascia, pillar colour ].
// Colours checked against the chains' own sites and station photos (Dec 2026); anything else keeps a plain white roof.
const BRANDS = [
	[ /circle\s*k/i, 0xd8261c, 0xf2f2ef, '#ffffff', 'CIRCLE K', 0xe8e8e4 ],
	[ /neste/i, 0xf2f2ef, 0x0a5fa8, '#0a5fa8', 'NESTE', 0xe8e8e4 ],
	[ /alexela/i, 0x0b3d82, 0xf2f2ef, '#ffffff', 'ALEXELA', 0xe8e8e4 ],
	[ /olerex/i, 0xf6c400, 0xd8261c, '#1d1d1b', 'OLEREX', 0xf6c400 ],
	[ /krooning/i, 0x00a550, 0xfcb927, '#ffffff', 'KROONING', 0xe8e8e4 ],
	[ /jetoil/i, 0xd70202, 0xf2f2ef, '#ffffff', 'JETOIL', 0xe8e8e4 ],
	[ /terminal/i, 0x008b9a, 0xf2f2ef, '#ffffff', 'TERMINAL', 0xe8e8e4 ],
	[ /eesti gaas|elenger/i, 0x009de0, 0xf2f2ef, '#ffffff', 'EESTI GAAS', 0xe8e8e4 ],
	[ /premium\s*7/i, 0xce0024, 0xf2f2ef, '#ffffff', 'PREMIUM 7', 0xe8e8e4 ],
];
const brandOf = n => BRANDS.find( b => b[ 0 ].test( n || '' ) ) || null;
const LABELS = new Map();
function label( text, colour, wide = 512 ) {

	const k = text + colour + wide;
	if ( LABELS.has( k ) ) return LABELS.get( k );
	const c = document.createElement( 'canvas' ); c.width = wide; c.height = 64;
	const g = c.getContext( '2d' );
	g.clearRect( 0, 0, wide, 64 ); g.fillStyle = colour; g.font = '700 46px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
	g.fillText( text, wide / 2, 35, wide - 12 );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
	const m = new THREE.MeshBasicMaterial( { map: t, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, toneMapped: true } );
	LABELS.set( k, m );
	return m;

}

// the price board of a pylon: three fuels and their prices in lit figures
let PRICES = null;
function prices() {

	if ( PRICES ) return PRICES;
	const c = document.createElement( 'canvas' ); c.width = 256; c.height = 512;
	const g = c.getContext( '2d' );
	g.fillStyle = '#14161a'; g.fillRect( 0, 0, 256, 512 );
	[ [ '95', '1.629', '#2fae4e' ], [ '98', '1.679', '#2fae4e' ], [ 'D', '1.489', '#e8e8e4' ] ].forEach( ( [ n, p, col ], i ) => {

		const y = 30 + i * 160;
		g.fillStyle = col; g.fillRect( 16, y, 70, 110 );
		g.fillStyle = col === '#e8e8e4' ? '#14161a' : '#ffffff'; g.font = '700 58px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText( n, 51, y + 58 );
		g.fillStyle = '#ffd23a'; g.font = '700 54px Arial, Helvetica, sans-serif'; g.textAlign = 'left'; g.fillText( p, 100, y + 58, 144 );

	} );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
	return PRICES = new THREE.MeshBasicMaterial( { map: t } );

}

const inPoly = ( O, x, z ) => { let c = false; for ( let i = 0, j = O.length - 1; i < O.length; j = i ++ ) if ( ( O[ i ][ 1 ] > z ) !== ( O[ j ][ 1 ] > z ) && x < ( O[ j ][ 0 ] - O[ i ][ 0 ] ) * ( z - O[ i ][ 1 ] ) / ( O[ j ][ 1 ] - O[ i ][ 1 ] ) + O[ i ][ 0 ] ) c = ! c; return c; };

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
			lamp: new THREE.MeshBasicMaterial( { color: 0xfff6e0 } ),
			hoop: new THREE.MeshStandardMaterial( { color: 0xf2c200, roughness: 0.5 } ),
			dark: new THREE.MeshStandardMaterial( { color: 0x23262b, roughness: 0.6 } ),
		};
		// the pump model, shared by every pump of every station (the export is all metal: black without a sky to mirror)
		const L = new GLTFLoader(); L.setMeshoptDecoder( MeshoptDecoder );
		this.pump = L.loadAsync( './models/pump.glb' ).then( g => { g.scene.traverse( o => { if ( o.isMesh ) { o.castShadow = true; o.material.metalness = 0; o.material.roughness = 0.55; } } ); return g.scene; } ).catch( () => null );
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
				Promise.all( [ this.pump, this.world.loadTerrain( tx, ty ) ] ).then( ( [ pump ] ) => this.build( it, pump ) ).catch( e => { console.warn( 'fuel', e ); it.state = 0; } );

			}

			if ( it.mesh ) it.mesh.visible = d < FAR;

		}

	}

	build( it, pump ) {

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
		const br = brandOf( it.d.n );
		edge.material = this.mats.roof.clone(); edge.material.side = THREE.DoubleSide;
		if ( br ) edge.material.color.setHex( br[ 1 ] );
		grp.add( edge );
		if ( br ) {

			// the band along the lower edge of the fascia, a finger's width proud of it
			const band = [], cxm = it.cx, czm = it.cz;
			for ( let i = 0; i < shape.length; i ++ ) {

				const out = ( p ) => { const dx = p.x - cxm, dz = p.y - czm, l = Math.hypot( dx, dz ) || 1; return [ p.x + dx / l * 0.03, p.y + dz / l * 0.03 ]; };
				const [ px, pz ] = out( shape[ i ] ), [ qx, qz ] = out( shape[ ( i + 1 ) % shape.length ] ), y1 = yb + 0.16;
				band.push( px, yb, pz, qx, yb, qz, qx, y1, qz, px, yb, pz, qx, y1, qz, px, y1, pz );

			}

			grp.add( new THREE.Mesh( geo( band ), new THREE.MeshStandardMaterial( { color: br[ 2 ], roughness: 0.6, side: THREE.DoubleSide } ) ) );

		}

		// the roof's own rectangle (the planner's): u along its long side, v across
		const D = it.d;
		let ax = 1, az = 0, len, wid, mx = it.cx, mz = it.cz;
		if ( D.u ) { ax = D.u[ 0 ]; az = D.u[ 1 ]; len = D.l; wid = D.w; mx = D.c[ 0 ]; mz = D.c[ 1 ]; }
		else {

			let best = 0;
			for ( let i = 0; i < O.length; i ++ ) { const q = O[ ( i + 1 ) % O.length ], dx = q[ 0 ] - O[ i ][ 0 ], dz = q[ 1 ] - O[ i ][ 1 ], d = Math.hypot( dx, dz ); if ( d > best ) { best = d; ax = dx / d; az = dz / d; } }
			let a0 = 1e9, a1 = - 1e9, c0 = 1e9, c1 = - 1e9;
			for ( const [ x, z ] of O ) { const a = ( x - mx ) * ax + ( z - mz ) * az, c = - ( x - mx ) * az + ( z - mz ) * ax; a0 = Math.min( a0, a ); a1 = Math.max( a1, a ); c0 = Math.min( c0, c ); c1 = Math.max( c1, c ); }
			len = a1 - a0; wid = c1 - c0; mx += ax * ( a0 + a1 ) / 2 - az * ( c0 + c1 ) / 2; mz += az * ( a0 + a1 ) / 2 + ax * ( c0 + c1 ) / 2;

		}

		const cx = - az, cz = ax;
		const at = ( a, c ) => [ mx + ax * a + cx * c, mz + az * a + cz * c ];
		if ( br ) {

			// the name on the long sides of the fascia, and on the ends when they are wide enough
			const sides = [ [ 0, wid / 2, cx, cz, Math.min( 7, len * 0.55 ) ], [ 0, - wid / 2, - cx, - cz, Math.min( 7, len * 0.55 ) ] ];
			if ( wid >= 7.5 ) sides.push( [ len / 2, 0, ax, az, Math.min( 5.5, wid * 0.6 ) ], [ - len / 2, 0, - ax, - az, Math.min( 5.5, wid * 0.6 ) ] );
			for ( const [ a, c, nx, nz, w ] of sides ) {

				const [ px, pz ] = at( a, c );
				if ( ! inPoly( O, px - nx * 0.6, pz - nz * 0.6 ) ) continue; // an L-shaped roof has no edge there
				const m = new THREE.Mesh( new THREE.PlaneGeometry( w, w / 8 ), label( br[ 4 ], br[ 3 ] ) );
				m.position.set( px + nx * 0.06, yb + 0.16 + ( DEPTH - 0.16 ) / 2, pz + nz * 0.06 );
				m.rotation.y = Math.atan2( nx, nz );
				grp.add( m );

			}

		}

		const solid = [];
		// a box turned so that its depth runs along ( dx, dz )
		const box = ( w, h, d, x, z, y, mat, dx, dz, hard = true ) => {

			const g = new THREE.BoxGeometry( w, h, d );
			g.rotateY( Math.atan2( dx, dz ) );
			g.translate( x, y + h / 2, z );
			if ( hard ) solid.push( g );
			const m = new THREE.Mesh( g, mat );
			m.castShadow = true;
			grp.add( m );

		};
		const pillarMat = br && br[ 5 ] !== 0xe8e8e4 ? ( this.mats[ 'p' + br[ 5 ] ] ||= new THREE.MeshStandardMaterial( { color: br[ 5 ], roughness: 0.5 } ) ) : this.mats.pillar;
		// islands: in line along a narrow roof (a lane on either side), side by side under a wide one (the cars drive across)
		const isl = []; // [ a, c, length, along u ? ]
		if ( ! D.lane ) {

			const rows = wid > 15.5 ? [ - wid * 0.23, wid * 0.23 ] : [ 0 ], n = Math.max( 1, Math.round( ( len - 6 ) / 8.5 ) + 1 );
			for ( const c of rows ) for ( let k = 0; k < n; k ++ ) isl.push( [ n === 1 ? 0 : - ( len - 7 ) / 2 + ( len - 7 ) * k / ( n - 1 ), c, 5.2, 1 ] );

		} else {

			const n = Math.max( 1, Math.round( ( len - 2 ) / 7.6 ) ), two = wid >= 17.5, l = two ? 4.6 : Math.max( 3.2, Math.min( 5.2, wid - 4 ) );
			for ( let k = 0; k < n; k ++ ) for ( const c of two ? [ - wid * 0.24, wid * 0.24 ] : [ 0 ] ) isl.push( [ ( k + 0.5 ) / n * len - len / 2, c, l, 0 ] );

		}

		const lamps = [];
		for ( const [ a, c, l, alongU ] of isl ) {

			const [ x, z ] = at( a, c );
			if ( ! inPoly( O, x, z ) ) continue;
			const ix = alongU ? ax : cx, iz = alongU ? az : cz; // the island's own axis
			const yg = W.height( x, z ) + 0.07;
			box( 1.2, 0.16, l - 1.2, x, z, yg, this.mats.island, ix, iz );
			for ( const s of [ - 1, 1 ] ) {

				// rounded ends, and a guard hoop on each
				const ex = x + ix * s * ( l / 2 - 0.6 ), ez = z + iz * s * ( l / 2 - 0.6 );
				const cyl = new THREE.CylinderGeometry( 0.6, 0.6, 0.16, 14 ); cyl.translate( ex, yg + 0.08, ez );
				grp.add( new THREE.Mesh( cyl, this.mats.island ) );
				for ( const t of [ - 0.4, 0.4 ] ) box( 0.07, 0.85, 0.07, ex - iz * t, ez + ix * t, yg + 0.16, this.mats.hoop, ix, iz, false );
				box( 0.87, 0.07, 0.07, ex, ez, yg + 0.16 + 0.85, this.mats.hoop, ix, iz, false );

			}

			box( 0.42, yb - yg, 0.42, x, z, yg, pillarMat, ix, iz );
			box( 0.6, 0.5, 0.6, x, z, yg + 0.16, this.mats.dark, ix, iz, false ); // the pillar's foot
			for ( const s of l >= 4.4 ? [ - 1.45, 1.45 ] : [ 1.1 ] ) {

				const px = x + ix * s, pz = z + iz * s;
				if ( pump ) {

					const p = pump.clone();
					p.position.set( px, yg + 0.16, pz );
					p.rotation.y = Math.atan2( - iz, ix ); // the model's long side along the island
					grp.add( p );
					const g = new THREE.BoxGeometry( 0.5, 2.3, 1.3 ); g.rotateY( Math.atan2( ix, iz ) ); g.translate( px, yg + 1.3, pz ); solid.push( g );

				} else box( 0.5, 2.1, 1.3, px, pz, yg + 0.16, this.mats.pump, ix, iz );
				lamps.push( [ px, pz ] );

			}

			lamps.push( [ x + ix * ( l / 2 + 1.4 ), z + iz * ( l / 2 + 1.4 ) ], [ x - ix * ( l / 2 + 1.4 ), z - iz * ( l / 2 + 1.4 ) ] );

		}

		// lamps let into the underside, over the pumps and the lanes beside them
		const lampGeo = [];
		for ( const [ x, z ] of lamps ) for ( const s of [ - 2.2, 0, 2.2 ] ) {

			const lx = x + ( D.lane ? ax : cx ) * s, lz = z + ( D.lane ? az : cz ) * s;
			if ( ! inPoly( O, lx, lz ) ) continue;
			const g = new THREE.PlaneGeometry( 0.55, 0.55 ); g.rotateX( Math.PI / 2 ); g.rotateY( Math.atan2( ax, az ) ); g.translate( lx, yb - 0.012, lz ); lampGeo.push( g );

		}

		if ( lampGeo.length ) grp.add( new THREE.Mesh( mergeGeometries( lampGeo ), this.mats.lamp ) );

		// the price pylon at the roadside: the chain's colour and name on top, the prices below
		if ( D.t ) {

			const [ tx, tz, yaw ] = D.t, fx = Math.sin( yaw ), fz = Math.cos( yaw ), yg = W.height( tx, tz );
			const fasc = br ? ( this.mats[ 'f' + br[ 1 ] ] ||= new THREE.MeshStandardMaterial( { color: br[ 1 ], roughness: 0.5 } ) ) : this.mats.pillar;
			box( 0.34, 0.5, 1.5, tx, tz, yg, this.mats.dark, fx, fz );
			box( 0.3, 3.7, 1.7, tx, tz, yg + 0.5, this.mats.dark, fx, fz, false );
			box( 0.3, 1.5, 1.7, tx, tz, yg + 4.2, fasc, fx, fz, false );
			for ( const s of [ - 1, 1 ] ) {

				// both faces: across the street's direction
				const nx = fz * s, nz = - fx * s, ry = Math.atan2( nx, nz );
				const pm = new THREE.Mesh( new THREE.PlaneGeometry( 1.5, 3.0 ), prices() );
				pm.position.set( tx + nx * 0.16, yg + 2.35, tz + nz * 0.16 ); pm.rotation.y = ry; grp.add( pm );
				if ( br ) { const lm = new THREE.Mesh( new THREE.PlaneGeometry( 1.6, 0.4 ), label( br[ 4 ], br[ 3 ], 256 ) ); lm.position.set( tx + nx * 0.16, yg + 4.95, tz + nz * 0.16 ); lm.rotation.y = ry; grp.add( lm ); }

			}

		}

		if ( ! solid.length ) { const g = new THREE.BoxGeometry( 0.1, 0.1, 0.1 ); g.translate( mx, y0 - 5, mz ); solid.push( g ); }
		this.group.add( grp );
		it.mesh = grp;
		const all = mergeGeometries( solid.map( g => { const q = g.clone(); q.deleteAttribute( 'uv' ); q.deleteAttribute( 'normal' ); return q; } ) );
		it.bvh = new MeshBVH( all );
		all.computeBoundingBox();
		it.box = all.boundingBox;
		it.state = 2;

	}

}
