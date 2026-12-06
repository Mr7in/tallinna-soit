import * as THREE from 'three';
import { DROP_WAYS, FLAT_WAYS, DROP_DECKS, DROP_PIERS } from './roads.js';

// the D-terminal's upper vehicle ramp (OSM ways 16487 and 16501, a bridge up to 11 m) ends in the air at the stern: the ship
// here is loaded over its lower linkspan, so the upper ramp is left out
DROP_WAYS.add( 16487 ); DROP_WAYS.add( 16501 );
// the quay roads under it took the deck's heights from the lidar: they lie on the quay
FLAT_WAYS.add( 16498 ); FLAT_WAYS.add( 37506 );
// and its deck slabs (they hung in the air over the course): every point within 12 m of the ramp's line and up off the quay
const nearRamp = ( x, z ) => {

	const ax = 1660, az = - 725, bx = 1696, bz = - 838, dx = bx - ax, dz = bz - az, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz ) ) );
	return Math.hypot( ax + dx * t - x, az + dz * t - z ) < 12;

};
DROP_PIERS.push( nearRamp );
DROP_DECKS.push( P => {

	const ax = 1660, az = - 725, bx = 1696, bz = - 838, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
	for ( let k = 0; k < P.length; k += 3 ) {

		const t = Math.max( 0, Math.min( 1, ( ( P[ k ] - ax ) * dx + ( P[ k + 1 ] - az ) * dz ) / l2 ) );
		if ( Math.hypot( ax + dx * t - P[ k ], az + dz * t - P[ k + 1 ] ) > 12 ) return false;

	}

	return true;

} );

// Silja Europa at the D-terminal's west berth (Martin, 6 Dec 2026): stern to the berth's linkspan, the stern door down, and
// the car deck open to drive into. Measured off the 10 cm orthophoto: the stern's middle at x 1697 z -837, the ship's axis
// 71 degrees (bow to the north-north-east), the linkspan straight aft of it onto the quay.
// The real ship (Meyer Werft 1993, 201.8 x 32.6 m, 932 lane metres, about 340 cars): the car deck runs through decks 3 and 4
// in the middle of the hull, crew cabins along both sides, a stern door with a ramp. Here: one deck 21 m wide and 5 m high
// from the stern to 140 m forward, yellow lane lines, frames, deck beams and strip lights, the hoistable deck panels along
// both sides, a bulkhead with the stair doors forward.
// The model's own hull is cut away inside that box and at the stern door by a test in its shader (ship frame, see clip()).

// the model's hull is 31.8 m wide (its 42 m include the bridge wings), so it is not squeezed; its transom is at x -95.4
export const SILJA = { x: 1728.1, z: - 927.2, hd: 71.0, squeeze: 1 };
export const STERN = - 95.4;
const FLOOR = 2.6, H = 5.0, HALF = 10.5, FWD = 40, DOOR = 4.6, DOOR_H = 4.8;
export const FLOOR_Y = FLOOR, DECK_HALF = HALF, DOOR_HALF = DOOR;
const RAMP = 11.5, LINK = 24, LW = 8.6; // ship's ramp, linkspan (length and width)

// ship frame (x along the bow, z across, real metres) -> world, without an instance (the course is planned before the ship is built)
export function shipW( lx, lz ) {

	const h = SILJA.hd * Math.PI / 180, c = Math.cos( h ), s = Math.sin( h );
	return [ SILJA.x + lx * c + lz * s, SILJA.z - lx * s + lz * c ];

}

// the height of the drive into the ship at a point of the ship frame's axis line (car deck, sill, ship ramp, linkspan; the quay
// taken as 2.2 m): for the course's line before the ship is built
export function shipLineY( lx ) {

	if ( lx >= STERN - 0.3 ) return FLOOR;
	const d = STERN - lx;
	return d < RAMP ? FLOOR - ( FLOOR - 2.4 ) * d / RAMP : Math.max( 2.2, 2.4 - ( d - RAMP ) * 0.01 );

}

export class Silja {

	constructor( world ) {

		this.world = world;
		this.group = new THREE.Group();
		this.surfaces = []; // [ ox, oz, ux, uz, length, half width, y0, y1 ]
		this.solidGeos = [];
		const h = SILJA.hd * Math.PI / 180;
		this.c = Math.cos( h ); this.s = Math.sin( h ); // bow = ( c, -s ) in x, z
		this.inv = new THREE.Matrix4();

	}

	// ship frame (x along the bow, z across, in real metres) -> world
	w( lx, lz ) {

		const c = this.c, s = this.s;
		return [ SILJA.x + lx * c + lz * s, SILJA.z - lx * s + lz * c ];

	}

	// the hull is cut where the car deck and the door are: called for every material of the ship model
	clip( o ) {

		o.updateMatrixWorld( true );
		this.inv.copy( o.matrixWorld ).invert();
		const U = { uShipInv: { value: this.inv } };
		const sq = SILJA.squeeze, hz = ( HALF - 0.05 ) / sq, dz = DOOR / sq;
		o.traverse( m => {

			if ( ! m.isMesh || ! m.material ) return;
			const mats = Array.isArray( m.material ) ? m.material : [ m.material ];
			for ( const mat of mats ) {

				mat.onBeforeCompile = sh => {

					sh.uniforms.uShipInv = U.uShipInv;
					sh.vertexShader = 'varying vec3 vShipW;\n' + sh.vertexShader.replace( '#include <project_vertex>', '#include <project_vertex>\nvShipW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' );
					sh.fragmentShader = 'varying vec3 vShipW;\nuniform mat4 uShipInv;\n' + sh.fragmentShader.replace( '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
	{ vec3 q = ( uShipInv * vec4( vShipW, 1.0 ) ).xyz;
	  if ( q.y > ${ ( FLOOR - 0.02 ).toFixed( 2 ) } && q.y < ${ ( FLOOR + H - 0.05 ).toFixed( 2 ) } && abs( q.z ) < ${ hz.toFixed( 2 ) } && q.x > ${ ( STERN + 1.4 ).toFixed( 2 ) } && q.x < ${ FWD.toFixed( 1 ) } ) discard;
	  if ( q.y > ${ ( FLOOR - 0.02 ).toFixed( 2 ) } && q.y < ${ ( FLOOR + DOOR_H ).toFixed( 2 ) } && abs( q.z ) < ${ dz.toFixed( 2 ) } && q.x < ${ ( STERN + 1.5 ).toFixed( 2 ) } ) discard; }` );

				};
				mat.customProgramCacheKey = () => 'silja-clip';
				mat.needsUpdate = true;

			}

		} );

	}

	build() {

		const W = this.world;
		const mats = {
			floor: new THREE.MeshLambertMaterial( { color: 0x4c5a55, emissive: 0x1c2421 } ),
			wall: new THREE.MeshLambertMaterial( { color: 0xd9dcd8, emissive: 0x4a4c4a, side: THREE.DoubleSide } ),
			beam: new THREE.MeshLambertMaterial( { color: 0xc4c8c4, emissive: 0x3a3c3a } ),
			dark: new THREE.MeshLambertMaterial( { color: 0x3b3f40, emissive: 0x101214 } ),
			yellow: new THREE.MeshBasicMaterial( { color: 0xd8b62a } ),
			white: new THREE.MeshBasicMaterial( { color: 0xd6d8d2 } ),
			light: new THREE.MeshBasicMaterial( { color: 0xf4f8ff } ),
			green: new THREE.MeshBasicMaterial( { color: 0x2f9a4c } ),
			steel: new THREE.MeshLambertMaterial( { color: 0x9aa0a2, emissive: 0x1e2022 } ),
			ramp: new THREE.MeshLambertMaterial( { color: 0x55595a, emissive: 0x141515 } ),
			rail: new THREE.MeshLambertMaterial( { color: 0xe3c330, emissive: 0x2a2208 } ),
			hull: new THREE.MeshLambertMaterial( { color: 0xe8ebec, emissive: 0x30302e } ),
		};
		const g = this.group, c = this.c, s = this.s;
		const frame = new THREE.Group(); frame.position.set( SILJA.x, 0, SILJA.z ); frame.rotation.y = SILJA.hd * Math.PI / 180; g.add( frame );
		// a box in the ship frame (centre, size); solid adds it to the car's collision
		const box = ( mat, cx, cy, cz, sx, sy, sz, solid ) => {

			const geo = new THREE.BoxGeometry( sx, sy, sz ).translate( cx, cy, cz );
			const m = new THREE.Mesh( geo, mat ); frame.add( m );
			if ( solid ) this.solidGeos.push( geo.clone().applyMatrix4( new THREE.Matrix4().makeRotationY( SILJA.hd * Math.PI / 180 ) ).applyMatrix4( new THREE.Matrix4().makeTranslation( SILJA.x, 0, SILJA.z ) ) );
			return m;

		};
		const L0 = STERN + 1.4, L1 = FWD, LEN = L1 - L0, MID = ( L0 + L1 ) / 2, top = FLOOR + H;

		// floor, ceiling, side walls, forward bulkhead, aft bulkhead round the door
		box( mats.floor, MID, FLOOR - 0.15, 0, LEN, 0.3, HALF * 2 );
		box( mats.wall, MID, top + 0.1, 0, LEN, 0.2, HALF * 2 );
		for ( const sd of [ - 1, 1 ] ) box( mats.wall, MID, FLOOR + H / 2, sd * ( HALF + 0.1 ), LEN, H, 0.2, true );
		box( mats.wall, L1 + 0.1, FLOOR + H / 2, 0, 0.2, H, HALF * 2, true );
		for ( const sd of [ - 1, 1 ] ) box( mats.wall, L0 - 0.1, FLOOR + H / 2, sd * ( DOOR + HALF ) / 2, 0.2, H, HALF - DOOR, true );
		box( mats.wall, L0 - 0.1, FLOOR + DOOR_H + ( H - DOOR_H ) / 2, 0, 0.2, H - DOOR_H, DOOR * 2 );
		// the door's opening through the transom: jambs and lintel
		for ( const sd of [ - 1, 1 ] ) box( mats.steel, STERN + 0.7, FLOOR + DOOR_H / 2, sd * ( DOOR + 0.15 ), 1.6, DOOR_H, 0.3, true );
		box( mats.steel, STERN + 0.7, FLOOR + DOOR_H + 0.15, 0, 1.6, 0.3, DOOR * 2 + 0.6 );
		box( mats.dark, STERN + 0.7, FLOOR - 0.15, 0, 1.6, 0.3, DOOR * 2 );
		// the lower part of the transom stays the hull's: a white skirt on our side so nothing shows through under the door
		box( mats.hull, STERN + 0.05, FLOOR - 0.9, 0, 0.1, 1.5, DOOR * 2 + 0.4 );

		// frames (every 2.6 m), deck beams under the ceiling, strip lights between the beams
		for ( let x = L0 + 1.3; x < L1 - 0.5; x += 2.6 ) {

			for ( const sd of [ - 1, 1 ] ) box( mats.beam, x, FLOOR + H / 2, sd * ( HALF - 0.12 ), 0.25, H, 0.24 );
			box( mats.beam, x, top - 0.25, 0, 0.3, 0.5, HALF * 2 );

		}

		for ( let x = L0 + 2.6; x < L1 - 1.5; x += 5.2 ) for ( const zz of [ - 6, - 2, 2, 6 ] ) box( mats.light, x, top - 0.06, zz, 1.6, 0.05, 0.22 );
		// hoistable deck panels along both sides (deck 4, folded up under the ceiling), with their lifting posts
		for ( const sd of [ - 1, 1 ] ) {

			box( mats.beam, MID, top - 0.75, sd * ( HALF - 2.1 ), LEN - 4, 0.2, 3.9 );
			for ( let x = L0 + 8; x < L1 - 4; x += 15.6 ) box( mats.steel, x, FLOOR + H / 2, sd * ( HALF - 1.2 ), 0.35, H, 0.35, true ); // lifting posts beside the walls (the gymkhana's lanes are at z +-6)

		}

		// a lower band on the walls (scuffs at bumper height): grey, and the green emergency exit signs at the stairs forward
		for ( const sd of [ - 1, 1 ] ) box( mats.dark, MID, FLOOR + 0.5, sd * ( HALF - 0.02 ), LEN, 1.0, 0.02 );
		for ( const zz of [ - 7, 7 ] ) { box( mats.dark, L1 - 0.02, FLOOR + 1.1, zz, 0.04, 2.2, 1.2 ); box( mats.green, L1 - 0.05, FLOOR + 2.6, zz, 0.02, 0.35, 0.9 ); }
		// lane lines: yellow, 2.6 m lanes, the middle one double
		for ( let k = - 3; k <= 3; k ++ ) {

			const zz = k * 2.6;
			if ( k === 0 ) for ( const o of [ - 0.12, 0.12 ] ) box( mats.yellow, MID - 1, FLOOR + 0.006, zz + o, LEN - 6, 0.01, 0.1 );
			else for ( let x = L0 + 4; x < L1 - 4; x += 4 ) box( mats.yellow, x + 1.25, FLOOR + 0.006, zz, 2.5, 0.01, 0.12 );

		}

		box( mats.white, L0 + 2.2, FLOOR + 0.006, 0, 0.35, 0.01, DOOR * 2 - 0.6 ); // a stop line inside the door
		this.surfaces.push( this.surf( L0 - 0.2, L1, 0, HALF, FLOOR, FLOOR ) );
		// the door opening's sill
		this.surfaces.push( this.surf( STERN - 0.3, L0, 0, DOOR, FLOOR, FLOOR ) );

		// the ship's ramp (the stern door, lowered) and the linkspan, straight aft onto the quay; the quay end is where the
		// harbour's water raster says land, 3 m in
		const [ sx, sz ] = this.w( STERN, 0 ), ux = - c, uz = s; // aft
		let land = RAMP + LINK;
		for ( let d = 0; d < RAMP + 40; d += 0.5 ) if ( W.harbourWater( sx + ux * d, sz + uz * d ) === true ) land = Math.max( RAMP + 12, d + 8 );
		const qy = W.height( sx + ux * ( land + 0.5 ), sz + uz * ( land + 0.5 ) ); // the quay where the linkspan ends
		const tipY = FLOOR + ( qy - FLOOR ) * RAMP / land;
		// ship's ramp: steel plate with ribs, its hinge at the sill
		const rampLen = RAMP, linkLen = land - RAMP;
		const along = ( a, b, y0, y1, half, mat, thick ) => {

			const len = b - a, ang = Math.atan2( y1 - y0, len );
			const geo = new THREE.BoxGeometry( Math.hypot( len, y1 - y0 ), thick, half * 2 );
			const m = new THREE.Mesh( geo, mat ); m.rotation.z = - ang;
			m.position.set( STERN - ( a + b ) / 2, ( y0 + y1 ) / 2 - thick / 2, 0 ); frame.add( m );
			return m;

		};
		along( 0, rampLen, FLOOR, tipY, DOOR - 0.05, mats.ramp, 0.35 );
		along( rampLen, land, tipY, qy, LW / 2, mats.ramp, 0.5 );
		// ribs across the ramp, and the yellow side kerbs and railings (solid)
		for ( let d = 1; d < rampLen - 0.5; d += 0.8 ) {

			const y = d < rampLen ? FLOOR + ( tipY - FLOOR ) * d / rampLen : tipY + ( qy - tipY ) * ( d - rampLen ) / linkLen;
			box( mats.dark, STERN - d, y + 0.02, 0, 0.12, 0.04, ( d < rampLen ? DOOR : LW / 2 ) * 2 - 0.4 );

		}

		for ( const sd of [ - 1, 1 ] ) {

			const hw = LW / 2;
			for ( let d = rampLen; d < land - 1; d += 2 ) {

				const y = tipY + ( qy - tipY ) * ( d - rampLen ) / linkLen;
				box( mats.rail, STERN - d - 1, y + 0.55, sd * ( hw - 0.1 ), 2, 0.08, 0.08 );
				box( mats.rail, STERN - d, y + 0.3, sd * ( hw - 0.1 ), 0.08, 0.6, 0.08 );

			}

			box( mats.rail, STERN - ( rampLen + land ) / 2, ( tipY + qy ) / 2 + 0.3, sd * ( hw - 0.1 ), linkLen, 0.6, 0.12, true );
			box( mats.rail, STERN - rampLen / 2, ( FLOOR + tipY ) / 2 + 0.2, sd * ( DOOR - 0.15 ), rampLen, 0.4, 0.2, true );

		}

		// the linkspan's lifting portal (two towers and a beam) over its ship end, hoist wires down to the deck
		const px = STERN - rampLen - 3;
		for ( const sd of [ - 1, 1 ] ) {

			box( mats.steel, px, ( tipY + 11 ) / 2 - 0.5, sd * ( LW / 2 + 1.4 ), 1.2, 11 - tipY + 1, 1.2, true );
			box( mats.steel, px, tipY + 0.3, sd * ( LW / 2 + 0.6 ), 1.6, 0.6, 1.8 );
			box( mats.dark, px, ( tipY + 10.4 ) / 2, sd * ( LW / 2 - 0.3 ), 0.06, 10.4 - tipY, 0.06 );

		}

		box( mats.steel, px, 10.6, 0, 1.4, 1.2, LW + 4 );
		box( mats.yellow, px, 9.85, 0, 1.42, 0.3, LW + 4.02 );
		this.surfaces.push( this.surf( STERN - rampLen, STERN + 0.4, 0, DOOR, tipY, FLOOR ) );
		this.surfaces.push( this.surf( STERN - land - 0.5, STERN - rampLen, 0, LW / 2, qy, tipY ) );
		this.landY = qy;
		frame.updateMatrixWorld( true );
		// solids in world space: the frame's boxes were collected already in world space
		return this.solidGeos;

	}

	// a drivable strip of the ship frame: from x a to x b (y0 at a, y1 at b), across |z| < half
	surf( a, b, zc, half, y0, y1 ) {

		const [ ox, oz ] = this.w( a, zc );
		return [ ox, oz, this.c, - this.s, b - a, half, y0, y1 ];

	}

	// the top of the ship's floors under (x, z), or null
	floorY( x, z ) {

		for ( const [ ox, oz, ux, uz, L, half, y0, y1 ] of this.surfaces ) {

			const dx = x - ox, dz = z - oz, a = dx * ux + dz * uz, t = Math.abs( - dx * uz + dz * ux );
			if ( a < 0 || a > L || t > half ) continue;
			return y0 + ( y1 - y0 ) * a / L;

		}

		return null;

	}

}
