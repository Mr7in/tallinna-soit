import { buildCar, buildStill, carModel, carLod, carColors, carFixed } from './car.js';
import HEROES from './citycars-data.json';
import { nextIdle } from './idle.js';
import { stagger } from './reveal.js';

// The game's own cars parked around town, among the everyday ones (src/parked.js asks `special` for every stall it fills).
// - Street cars turn up now and then in any car park: about one parked car in 45, the plainer ones more often.
// - The race and rally cars stand in one place each in the whole city (HEROES: [ id, x, z ], the stall nearest to a
//   spot picked by hand; scripts/parking/heroes.py).
// A car is only put up while the player is near, a handful at a time. The street cars are light parked copies (car.js
// `buildStill`); the race and rally cars, one of each in the whole city, stand as their full models without lamp glows.
const COMMON = [ [ 'touring', 6 ], [ 'golf2', 6 ], [ 'm5e39', 4 ], [ 'm3e36', 3 ], [ 'rs2', 3 ], [ 'coupe', 2 ], [ 'sierra', 2 ], [ 'zx', 2 ], [ 'porsche', 2 ], [ 'rally', 1 ], [ 'evo', 1 ], [ 'supra', 1 ] ];
const TOTAL = COMMON.reduce( ( a, c ) => a + c[ 1 ], 0 );
const ODDS = 1 / 45, NEAR = 130, FAR = 210;

const hash = ( x, z, s ) => { const h = Math.sin( x * 12.9898 + z * 78.233 + s * 37.719 ) * 43758.5453; return h - Math.floor( h ); };

export class CityCars {

	constructor( parked, scene, setEnv, warm ) {

		this.scene = scene; this.setEnv = setEnv; this.warm = warm; // warm( car ): a promise, the car's shaders compiled
		this.spots = new Map(); // key -> { id, x, z, y, yaw, color, car, state }
		this.max = 5;
		const heroKey = new Map( HEROES.map( h => [ Math.round( h[ 1 ] ) + '_' + Math.round( h[ 2 ] ), h[ 0 ] ] ) );
		parked.heroAt = ( x, z ) => heroKey.get( Math.round( x ) + '_' + Math.round( z ) ) || null;
		parked.special = ( c, x, z, y, yaw, hero ) => {

			let id = hero;
			if ( ! id ) {

				if ( hash( x, z, 11 ) > ODDS ) return false;
				let r = hash( x, z, 12 ) * TOTAL;
				for ( const [ k, w ] of COMMON ) if ( ( r -= w ) < 0 ) { id = k; break; }
				id = id || 'touring';

			}

			const cols = carColors( id ), key = Math.round( x * 10 ) + '_' + Math.round( z * 10 );
			// a hero wears its own livery; the others a factory colour
			const color = carFixed( id ) || hero ? 0 : '#' + cols[ Math.floor( hash( x, z, 13 ) * cols.length ) ].toString( 16 ).padStart( 6, '0' );
			const s = { id, x, z, y, yaw, color, car: null, state: 0, key };
			this.spots.set( key, s );
			( c.specials || ( c.specials = [] ) ).push( s );
			return true;

		};
		parked.dropped = c => { for ( const s of c.specials || [] ) { this.hide( s ); this.spots.delete( s.key ); } c.specials = null; };

	}

	hide( s ) {

		if ( s.car ) { this.scene.remove( s.car.root, s.car.shadow ); s.car.dispose(); s.car = null; }
		s.state = 0;

	}

	update( x, z ) {

		let live = 0, best = null, bd = NEAR;
		for ( const s of this.spots.values() ) {

			const d = Math.hypot( s.x - x, s.z - z );
			if ( s.state && d > FAR ) this.hide( s );
			if ( s.state ) live ++;
			else if ( d < bd ) { bd = d; best = s; }

		}

		// one new car a call, the nearest first
		if ( best && live < this.max ) {

			best.state = 1;
			// built after a drawn frame (idle.js): a light copy is a few ms of work, a full model more
			carLod( best.id ).then( light => light || carModel( best.id ).then( () => false ) ).then( light => nextIdle().then( () => light ) ).then( light => {

				if ( best.state !== 1 || ! this.spots.has( best.key ) ) return;
				const car = light ? buildStill( best.id, best.color ) : buildCar( best.id, best.color, { still: true } );
				if ( this.setEnv ) this.setEnv( car );
				car.root.position.set( best.x, best.y + 0.56, best.z );
				car.root.rotation.y = best.yaw;
				car.shadow.position.set( best.x, best.y + 0.03, best.z );
				car.shadow.rotation.z = best.yaw;
				// into the scene once its shaders are ready (compiled off the frame), if it is still wanted by then
				const put = () => {

					if ( best.state !== 1 || ! this.spots.has( best.key ) ) { car.dispose(); return; }
					stagger( car.root ); stagger( car.shadow );
					this.scene.add( car.root, car.shadow );
					best.car = car; best.state = 2;

				};
				if ( this.warm ) this.warm( car ).then( put, put ); else put();

			} );

		}

	}

}
