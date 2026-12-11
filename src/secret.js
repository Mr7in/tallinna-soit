import * as THREE from 'three';
import { buildCar, carModel } from './car.js';
import { nextIdle } from './idle.js';
import { stagger } from './reveal.js';
import MALLS from './malls-data.json';

// Secret cars (Martin, 11 Dec 2026): a car that is nowhere in the menus until a player finds it standing somewhere on the
// map. No pillar, no minimap mark, no hint.
// The Batmobile waits in the back of Mustika keskus' underground car park (the Batcave): in through the portal on the
// east wall, down the ramp, to the far west end between the third and fourth column rows. It stands on the floor of
// malls-data.json's underground level, so a car on the street above (14 m up) never finds it.
// Until it is found it stands under its armour, as in the 1989 film: rows of plates over the whole car. Drive up to it
// (outside a race) and the plates open outwards row by row and sink into the floor, then the player jumps in: the car
// they came in is swapped for the Batmobile where it stands (`onFind`).
// Found ids are kept in the store (`secret1`) and on the account (POST /api/found `more.secret`: the index in SPOTS).
// Once found it stands there without the armour whenever the player drives something else.
const mustika = MALLS.sites.find( s => s.id === 'mustika' );
const under = mustika && ( typeof mustika.under === 'string' ? JSON.parse( mustika.under ) : mustika.under )[ 0 ];
export const SPOTS = [
	// nose to the east (towards the ramp), 14 m off the west wall, halfway between two column rows (8 m either side)
	{ id: 'batmobile', x: - 3243, z: 2947.2, y: under ? under.y + 0.06 : 6.64, yaw: Math.PI / 2, armour: true },
];
export const SECRET_IDS = SPOTS.map( s => s.id );
const SHOW = 160, HIDE = 220, TAKE = 8.5; // metres: put up the parked car, take it down, find it (to its middle)
const OPEN_S = 1.9; // seconds the armour takes to open before the player is in

// ---- the armour: rows of plates over the car (body frame: +Z forward, +X left, ground y = 0), each row a faceted arch in
// two halves that swing out about their foot. Sized round the Batmobile (6.45 m long, 2.7 m over the fins, 1.44 m high).
const ROWS = 9, Z0 = - 3.6, Z1 = 3.35, FACETS = 4, FOOT = 0.03;
const halfW = t => 1.16 + 0.42 * Math.sin( Math.min( 1, t * 1.6 ) * Math.PI / 2 ) - 0.04 * t; // t 0 nose .. 1 tail
const height = t => 0.85 + 0.85 * Math.sin( Math.min( 1, t * 1.35 + 0.05 ) * Math.PI / 2 );
function archPts( hw, h, side ) {

	// one half of the arch: from the foot ( side * hw, FOOT ) over to the ridge ( 0, h ), FACETS flat plates; boxy (cos ^ 0.45),
	// so the fins and the arches stay under it
	const p = [];
	for ( let i = 0; i <= FACETS; i ++ ) { const a = i / FACETS * Math.PI / 2; p.push( [ side * hw * Math.pow( Math.cos( a ), 0.45 ), FOOT + ( h - FOOT ) * Math.sin( a ) ] ); }
	return p;

}
const geoOf = pos => { const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.computeVertexNormals(); return g; };
function buildArmour() {

	const grp = new THREE.Group(), halves = [];
	const mat = new THREE.MeshStandardMaterial( { color: 0x4a4f57, metalness: 0.55, roughness: 0.36, flatShading: true, side: THREE.DoubleSide } );
	const rib = new THREE.MeshStandardMaterial( { color: 0x14161a, metalness: 0.5, roughness: 0.5, flatShading: true, side: THREE.DoubleSide } );
	const len = ( Z1 - Z0 ) / ROWS;
	for ( let r = 0; r < ROWS; r ++ ) {

		// each row reaches 12 % over the one behind it and flares at its back edge: the overlapping scales of the film's shields
		const za = Z1 - r * len, zb = za - len * 1.12, ta = 1 - ( za - Z0 ) / ( Z1 - Z0 ), tb = Math.min( 1, ta + len * 1.12 / ( Z1 - Z0 ) );
		for ( const side of [ 1, - 1 ] ) {

			const A = archPts( halfW( ta ), height( ta ), side ), B = archPts( halfW( tb ) * 1.04, height( tb ) * 1.03, side );
			const foot = new THREE.Vector3( side * ( halfW( ta ) + halfW( tb ) ) / 2, FOOT, ( za + zb ) / 2 );
			const rel = q => q.map( ( [ x, y, z ] ) => [ x - foot.x, y - foot.y, z - foot.z ] );
			const pos = [], rp = [];
			for ( let i = 0; i < FACETS; i ++ ) {

				const q = rel( [ [ ...A[ i ], za ], [ ...B[ i ], zb ], [ ...B[ i + 1 ], zb ], [ ...A[ i + 1 ], za ] ] );
				pos.push( ...q[ 0 ], ...q[ 1 ], ...q[ 2 ], ...q[ 0 ], ...q[ 2 ], ...q[ 3 ] );
				// a dark rib along the front edge of the row
				const a = A[ i ], b = A[ i + 1 ], o = 0.035;
				const w = rel( [ [ a[ 0 ], a[ 1 ], za + 0.01 ], [ b[ 0 ], b[ 1 ], za + 0.01 ], [ b[ 0 ] * ( 1 + o ), b[ 1 ] + o, za - 0.08 ], [ a[ 0 ] * ( 1 + o ), a[ 1 ] + o, za - 0.08 ] ] );
				rp.push( ...w[ 0 ], ...w[ 1 ], ...w[ 2 ], ...w[ 0 ], ...w[ 2 ], ...w[ 3 ] );

			}
			const h = new THREE.Group(); h.position.copy( foot );
			h.add( new THREE.Mesh( geoOf( pos ), mat ), new THREE.Mesh( geoOf( rp ), rib ) );
			h.userData = { side, row: r, foot: foot.clone() };
			grp.add( h ); halves.push( h );

		}

	}
	// the nose: a faceted wedge closing the first row down to the floor; the tail: a flat faceted plate
	const ringAt = ( hw, h ) => [ ...archPts( hw, h, - 1 ).reverse(), ...archPts( hw, h, 1 ).slice( 1 ) ];
	{

		const ring = ringAt( halfW( 0 ), height( 0 ) ), tip = [ 0, 0.25, Z1 + 0.45 ], pos = [];
		for ( let i = 0; i < ring.length - 1; i ++ ) pos.push( ...tip, ring[ i ][ 0 ], ring[ i ][ 1 ], Z1, ring[ i + 1 ][ 0 ], ring[ i + 1 ][ 1 ], Z1 );
		const nose = new THREE.Mesh( geoOf( pos ), mat ); nose.userData = { nose: true }; grp.add( nose ); halves.push( nose );

	}
	{

		const ring = ringAt( halfW( 1 ) * 1.04, height( 1 ) * 1.03 ), z = Z0 - 0.02, pos = [];
		for ( let i = 0; i < ring.length - 1; i ++ ) pos.push( 0, FOOT, z, ring[ i + 1 ][ 0 ], ring[ i + 1 ][ 1 ], z, ring[ i ][ 0 ], ring[ i ][ 1 ], z );
		const tail = new THREE.Mesh( geoOf( pos ), mat ); tail.userData = { tail: true }; grp.add( tail ); halves.push( tail );

	}
	grp.traverse( o => { if ( o.isMesh ) { o.castShadow = false; o.receiveShadow = true; } } );
	grp.userData.halves = halves;
	grp.userData.dispose = () => { grp.traverse( o => o.geometry && o.geometry.dispose() ); mat.dispose(); rib.dispose(); };
	return grp;

}

// how far the opening has got (0..1): rows go from the nose back, each half swings out about its foot, then sinks
function openArmour( grp, k ) {

	for ( const h of grp.userData.halves ) {

		const u = h.userData;
		if ( u.nose || u.tail ) { const e = Math.max( 0, Math.min( 1, ( k - ( u.nose ? 0 : 0.55 ) ) / 0.4 ) ); h.position.y = - 1.8 * e * e; continue; }
		const e = Math.max( 0, Math.min( 1, ( k - u.row * 0.055 ) / 0.5 ) ), swing = Math.min( 1, e / 0.6 ), sink = Math.max( 0, ( e - 0.45 ) / 0.55 );
		h.rotation.z = - u.side * swing * 1.75; // about the foot, the top outwards (the petals open)
		h.position.y = u.foot.y - 1.9 * sink * sink;
		h.position.x = u.foot.x + u.side * 0.35 * swing;

	}

}

export class Secrets {

	constructor( { scene, store, setEnv, warm, onFind, onOpen } ) {

		this.scene = scene; this.store = store; this.setEnv = setEnv; this.warm = warm; this.onFind = onFind; this.onOpen = onOpen;
		this.found = new Set( ( store.get( 'secret1', [] ) || [] ).filter( id => SECRET_IDS.includes( id ) ) );
		this.spots = SPOTS.map( s => ( { ...s, car: null, armour: null, state: 0, open: - 1 } ) );

	}

	has( id ) { return this.found.has( id ); }
	keys() { return [ ...this.found ].map( id => SECRET_IDS.indexOf( id ) ).filter( k => k >= 0 ); }
	// what the account found on another device
	merge( keys ) {

		let n = 0;
		for ( const k of keys || [] ) if ( SPOTS[ k ] && ! this.found.has( SPOTS[ k ].id ) ) { this.found.add( SPOTS[ k ].id ); n ++; }
		if ( n ) { this.save(); for ( const s of this.spots ) if ( this.found.has( s.id ) && s.open < 0 ) this.dropArmour( s ); }
		return n;

	}
	save() { this.store.set( 'secret1', [ ...this.found ] ); }

	dropArmour( s ) { if ( s.armour ) { this.scene.remove( s.armour ); s.armour.userData.dispose(); s.armour = null; } }
	hide( s ) {

		if ( s.car ) { this.scene.remove( s.car.root, s.car.shadow ); s.car.dispose(); s.car = null; }
		this.dropArmour( s );
		s.state = 0;

	}

	// every frame while driving: dt, x, y, z of the player's car, `driving` = the id the player drives, `free` = not in a race
	update( dt, x, y, z, driving, free ) {

		for ( const s of this.spots ) {

			// the armour opening; when it is down the find (the player jumps in)
			if ( s.open >= 0 ) {

				s.open += dt / OPEN_S;
				if ( s.armour ) openArmour( s.armour, Math.min( 1, s.open ) );
				if ( s.open >= 1 ) { s.open = - 1; this.dropArmour( s ); this.find( s ); }
				continue;

			}
			const d = Math.hypot( s.x - x, s.z - z ), level = Math.abs( y - s.y ) < 3;
			// the parked car: only while nobody drives this one, near and on its level (from the street above it is out of sight)
			const want = driving !== s.id && d < ( s.state ? HIDE : SHOW ) && Math.abs( y - s.y ) < 9;
			if ( ! want && s.state ) this.hide( s );
			else if ( want && ! s.state ) this.put( s );
			if ( free && level && d < TAKE && ! this.found.has( s.id ) ) {

				// under its armour: open it first (once the parked car is up; otherwise straight in)
				if ( s.armour && s.state === 2 ) { s.open = 0; if ( this.onOpen ) this.onOpen( s.id ); } else this.find( s );

			}

		}

	}

	find( s ) {

		this.found.add( s.id ); this.save();
		if ( this.onFind ) this.onFind( s.id, s );

	}

	put( s ) {

		s.state = 1;
		carModel( s.id ).then( () => nextIdle() ).then( () => {

			if ( s.state !== 1 ) return;
			const car = buildCar( s.id, 0, { still: true } );
			if ( this.setEnv ) this.setEnv( car );
			car.root.position.set( s.x, s.y + 0.56, s.z );
			car.root.rotation.y = s.yaw;
			car.shadow.position.set( s.x, s.y + 0.03, s.z );
			car.shadow.rotation.z = s.yaw;
			const armour = ! s.armour && SPOTS.find( p => p.id === s.id ).armour && ! this.found.has( s.id ) ? buildArmour() : null;
			if ( armour ) { armour.position.set( s.x, s.y, s.z ); armour.rotation.y = s.yaw; }
			const go = () => {

				if ( s.state !== 1 ) { car.dispose(); if ( armour ) armour.userData.dispose(); return; }
				stagger( car.root ); stagger( car.shadow );
				this.scene.add( car.root, car.shadow );
				if ( armour ) { stagger( armour ); this.scene.add( armour ); s.armour = armour; }
				s.car = car; s.state = 2;

			};
			if ( this.warm ) Promise.all( [ this.warm( car ), armour ? this.warm( { root: armour } ) : null ] ).then( go, go ); else go();

		}, () => { s.state = 0; } );

	}

}
