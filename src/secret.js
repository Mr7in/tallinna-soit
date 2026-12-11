import { buildCar, carModel } from './car.js';
import { nextIdle } from './idle.js';
import { stagger } from './reveal.js';
import MALLS from './malls-data.json';

// Secret cars (Martin, 11 Dec 2026): a car that is nowhere in the menus until a player finds it standing somewhere on the
// map. No pillar, no minimap mark, no hint: drive up to it and it is yours. Until then the garage does not list it.
// The Batmobile waits in the back of Mustika keskus' underground car park (the Batcave): in through the portal on the
// east wall, down the ramp, to the far west end between the third and fourth column rows. It stands on the floor of
// malls-data.json's underground level, so a car on the street above (14 m up) never finds it.
// Found ids are kept in the store (`secret1`) and on the account (POST /api/found `more.secret`: the index in SPOTS).
const mustika = MALLS.sites.find( s => s.id === 'mustika' );
const under = mustika && ( typeof mustika.under === 'string' ? JSON.parse( mustika.under ) : mustika.under )[ 0 ];
export const SPOTS = [
	// nose to the east (towards the ramp), 14 m off the west wall, halfway between two column rows (8 m either side)
	{ id: 'batmobile', x: - 3243, z: 2947.2, y: under ? under.y + 0.06 : 6.64, yaw: Math.PI / 2 },
];
export const SECRET_IDS = SPOTS.map( s => s.id );
const SHOW = 160, HIDE = 220, TAKE = 6.5; // metres: put up the parked car, take it down, find it (to its middle)

export class Secrets {

	constructor( { scene, store, setEnv, warm, onFind } ) {

		this.scene = scene; this.store = store; this.setEnv = setEnv; this.warm = warm; this.onFind = onFind;
		this.found = new Set( ( store.get( 'secret1', [] ) || [] ).filter( id => SECRET_IDS.includes( id ) ) );
		this.spots = SPOTS.map( s => ( { ...s, car: null, state: 0 } ) );

	}

	has( id ) { return this.found.has( id ); }
	keys() { return [ ...this.found ].map( id => SECRET_IDS.indexOf( id ) ).filter( k => k >= 0 ); }
	// what the account found on another device
	merge( keys ) {

		let n = 0;
		for ( const k of keys || [] ) if ( SPOTS[ k ] && ! this.found.has( SPOTS[ k ].id ) ) { this.found.add( SPOTS[ k ].id ); n ++; }
		if ( n ) this.save();
		return n;

	}
	save() { this.store.set( 'secret1', [ ...this.found ] ); }

	hide( s ) {

		if ( s.car ) { this.scene.remove( s.car.root, s.car.shadow ); s.car.dispose(); s.car = null; }
		s.state = 0;

	}

	// every frame while driving: x, y, z of the player's car, `driving` = the id the player drives, `free` = not in a race
	update( x, y, z, driving, free ) {

		for ( const s of this.spots ) {

			const d = Math.hypot( s.x - x, s.z - z ), level = Math.abs( y - s.y ) < 3;
			// the parked car: only while nobody drives this one, near and on its level (from the street above it is out of sight)
			const want = driving !== s.id && d < ( s.state ? HIDE : SHOW ) && Math.abs( y - s.y ) < 9;
			if ( ! want && s.state ) this.hide( s );
			else if ( want && ! s.state ) this.put( s );
			if ( free && level && d < TAKE && ! this.found.has( s.id ) ) {

				this.found.add( s.id ); this.save();
				if ( this.onFind ) this.onFind( s.id );

			}

		}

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
			const go = () => {

				if ( s.state !== 1 ) { car.dispose(); return; }
				stagger( car.root ); stagger( car.shadow );
				this.scene.add( car.root, car.shadow );
				s.car = car; s.state = 2;

			};
			if ( this.warm ) this.warm( car ).then( go, go ); else go();

		}, () => { s.state = 0; } );

	}

}
