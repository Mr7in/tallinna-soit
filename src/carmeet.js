import * as THREE from 'three';
import { buildCar, carModelsReady } from './car.js';
import { parkRows } from './paint.js';

// Thursday car meet on the Ülemiste centre car park (OpenStreetMap way 48915225): the game's own cars, the BMW
// M3 E30, Subaru 22B, Volvo 850 T-5R, Sierra RS500 and 911 Turbo, in many colours, spread over the whole lot
// in loose rows and little groups, some nose to nose. The normal parked cars stay out of this lot. The whole
// lot is a drift zone.

export const LOT = [ [ 2911.1, 1727.5 ], [ 2885.6, 1707.5 ], [ 2871.8, 1694.4 ], [ 2862.6, 1683.7 ], [ 2840.8, 1655.6 ], [ 2804.6, 1607.8 ], [ 2801.4, 1602 ], [ 2801.3, 1541.3 ], [ 2806.1, 1540 ], [ 2808.6, 1533.7 ], [ 2825.2, 1517.9 ], [ 2834.3, 1509.6 ], [ 2843.9, 1507.4 ], [ 2928, 1507.3 ], [ 2934.3, 1512.1 ], [ 2940.3, 1516.8 ], [ 2940.2, 1586.2 ], [ 2940.3, 1608.6 ], [ 2940.5, 1687.7 ], [ 2949.4, 1690.1 ], [ 2952.4, 1695.5 ], [ 2952.2, 1758.7 ] ];
const CX = LOT.reduce( ( a, p ) => a + p[ 0 ], 0 ) / LOT.length, CZ = LOT.reduce( ( a, p ) => a + p[ 1 ], 0 ) / LOT.length;
export const MEET_ZONE = [ 'Ülemiste keskuse parkla', + CX.toFixed( 1 ), + CZ.toFixed( 1 ), Math.ceil( Math.max( ...LOT.map( p => Math.hypot( p[ 0 ] - CX, p[ 1 ] - CZ ) ) ) ) ];

const inLot = ( x, z ) => { let c = false; for ( let i = 0, j = LOT.length - 1; i < LOT.length; j = i ++ ) if ( ( LOT[ i ][ 1 ] > z ) !== ( LOT[ j ][ 1 ] > z ) && x < ( LOT[ j ][ 0 ] - LOT[ i ][ 0 ] ) * ( z - LOT[ i ][ 1 ] ) / ( LOT[ j ][ 1 ] - LOT[ i ][ 1 ] ) + LOT[ i ][ 0 ] ) c = ! c; return c; };
// a parking lot polygon (flat x, z list) is this one when its middle is inside
export const isMeetLot = P => { let x = 0, z = 0; for ( let i = 0; i < P.length; i += 2 ) { x += P[ i ]; z += P[ i + 1 ]; } return inLot( x / ( P.length / 2 ), z / ( P.length / 2 ) ); };

// what comes to the meet: car id and the colours seen there (a number is a factory colour index, 0 = the car's own livery)
const LINEUP = [
	[ 'coupe', [ '#b51420', '#f1f1ee', '#111214', '#1b3d8f', '#2f6b3c', '#e3c21a' ] ],
	[ 'rally', [ '#16389a', '#16389a', '#f1f1ee', '#111214', '#c8102e' ] ],
	[ 'touring', [ '#e6b31c', '#f1f1ee', '#111214', '#7c8a96', '#0f2a5c' ] ],
	[ 'sierra', [ '#0b0b0d', '#f1f1ee', '#2c4f7c', '#a8101a', '#5e6266' ] ],
	[ 'porsche', [ '#b3121a', '#f1f1ee', '#0b0b0d', '#d8c27a', '#1c3f8c' ] ],
	[ 'evo', [ 0, 0, '#f1f1ee', '#0b0b0d', '#1b3d8f' ] ], // 0 = its own Tommi Makinen Edition livery
	[ 'zx', [ '#a8101a', '#f1f1ee', '#0b0b0d', '#8a8d91', '#1c3f8c' ] ],
];

const hash = ( a, b ) => { const h = Math.sin( a * 12.9898 + b * 78.233 ) * 43758.5453; return h - Math.floor( h ); };

export class CarMeet {

	constructor( world, scene, setEnv ) {

		this.world = world; this.scene = scene; this.setEnv = setEnv;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.state = 0;
		this.posts = [];
		const W = world, treesNear = W.treesNear.bind( W ), me = this;
		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			if ( me.state === 2 && Math.abs( x - CX ) < 200 && Math.abs( z - CZ ) < 200 ) for ( const p of me.posts ) if ( Math.abs( p.x - x ) < r && Math.abs( p.z - z ) < r ) out.push( p );
			return out;

		};

	}

	update( x, z ) {

		const d = Math.hypot( x - CX, z - CZ );
		if ( this.state === 0 && d < 700 ) { this.state = 1; Promise.all( [ carModelsReady, parkRows( 2795, 1500, 2960, 1765 ) ] ).then( ( [ , rows ] ) => this.build( rows ) ).catch( e => { console.warn( 'car meet', e ); this.state = 0; } ); }
		this.group.visible = d < 900;

	}

	build( rows ) {

		const W = this.world;
		// the lot's own stalls (the map's parking plan); without a plan a grid along the lot's long axis
		const spots = [];
		for ( const R of rows || [] ) {

			if ( R[ 7 ] & 2 ) continue;
			const px = R[ 2 ] / 100, pz = R[ 3 ] / 100, dx = R[ 4 ] / 100, dz = R[ 5 ] / 100, yaw = Math.atan2( dx, dz );
			for ( let k = 0; k < R[ 6 ]; k ++ ) { const x = R[ 0 ] / 100 + px * ( k + 0.5 ) + dx / 2, z = R[ 1 ] / 100 + pz * ( k + 0.5 ) + dz / 2; if ( inLot( x, z ) ) spots.push( [ x, z, yaw ] ); }

		}

		if ( ! spots.length ) for ( let z = 1515; z < 1755; z += 2.7 ) for ( const [ x, flip ] of [ [ 2812, 0 ], [ 2817.4, 1 ], [ 2836, 0 ], [ 2841.4, 1 ], [ 2860, 0 ], [ 2865.4, 1 ], [ 2884, 0 ], [ 2889.4, 1 ], [ 2908, 0 ], [ 2913.4, 1 ], [ 2932, 0 ], [ 2945, 1 ] ] ) {

			let ok = inLot( x, z );
			for ( const [ a, b ] of [ [ - 2.6, - 1.2 ], [ 2.6, - 1.2 ], [ - 2.6, 1.2 ], [ 2.6, 1.2 ] ] ) ok = ok && inLot( x + a, z + b );
			if ( ok ) spots.push( [ x, z, flip ? Math.PI / 2 : - Math.PI / 2 ] );

		}

		// spread over the whole lot: pick at random, never two cars closer than a stall and a half apart unless they
		// form a group (side by side in one row)
		spots.sort( ( a, b ) => hash( a[ 0 ], a[ 1 ] ) - hash( b[ 0 ], b[ 1 ] ) );
		const chosen = [], N = 48;
		for ( const s of spots ) {

			if ( chosen.length >= N ) break;
			const near = chosen.filter( c => Math.hypot( c[ 0 ] - s[ 0 ], c[ 1 ] - s[ 1 ] ) < 14 ).length;
			if ( near > 4 ) continue;
			if ( chosen.some( c => Math.hypot( c[ 0 ] - s[ 0 ], c[ 1 ] - s[ 1 ] ) < 2.2 ) ) continue;
			chosen.push( s );

		}

		const ground = ( x, z ) => W.ground( x, z, W.height( x, z ) + 3 );
		chosen.forEach( ( [ x, z, yaw0 ], i ) => {

			const [ id, cols ] = LINEUP[ i % LINEUP.length ];
			const color = cols[ Math.floor( hash( x, i ) * cols.length ) ];
			const car = buildCar( id, color, { still: true } );
			if ( this.setEnv ) this.setEnv( car );
			// nose out of the stall towards the lane, now and then the other way, a little off straight
			const yaw = yaw0 + ( hash( z, x ) < 0.25 ? Math.PI : 0 ) + ( hash( x + 1, z ) - 0.5 ) * 0.12;
			const y = ground( x, z );
			car.root.position.set( x, y + 0.56, z );
			car.root.rotation.y = yaw;
			car.shadow.position.set( x, y + 0.03, z );
			car.shadow.rotation.z = yaw;
			this.group.add( car.root, car.shadow );
			const fx = Math.sin( yaw ), fz = Math.cos( yaw );
			for ( const s of [ - 1.5, - 0.5, 0.5, 1.5 ] ) this.posts.push( { type: - 1, solid: true, x: x + fx * s, z: z + fz * s, y, h: 1.4, r: 0.45, fallen: false, fell() {} } );

		} );
		this.state = 2;

	}

}
