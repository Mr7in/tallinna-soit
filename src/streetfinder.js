// Which street is the car on: the named streets of the city (public/city/streets.json, scripts/prepare-names.mjs)
// in a 100 m grid of segments; the answer is the nearest named street, held a little so it does not flicker
// between two streets at a junction.
const CELL = 100;

export class StreetFinder {

	constructor() {

		this.names = [];
		this.grid = new Map(); // cell -> [ name, ax, az, bx, bz, .. ]
		this.cur = - 1;
		this.ready = false;
		fetch( './city/streets.json' ).then( r => r.json() ).then( d => this.index( d ) ).catch( () => {} );

	}

	index( d ) {

		this.names = d.names || [];
		const G = this.grid;
		for ( const L of d.lines || [] ) {

			for ( let q = 1; q + 3 < L.length; q += 2 ) {

				const ax = L[ q ], az = L[ q + 1 ], bx = L[ q + 2 ], bz = L[ q + 3 ];
				const x0 = Math.floor( Math.min( ax, bx ) / CELL ), x1 = Math.floor( Math.max( ax, bx ) / CELL );
				const z0 = Math.floor( Math.min( az, bz ) / CELL ), z1 = Math.floor( Math.max( az, bz ) / CELL );
				for ( let cx = x0; cx <= x1; cx ++ ) for ( let cz = z0; cz <= z1; cz ++ ) {

					const key = cx * 100003 + cz;
					let a = G.get( key );
					if ( ! a ) G.set( key, a = [] );
					a.push( L[ 0 ], ax, az, bx, bz );

				}

			}

		}

		this.ready = true;

	}

	// name of the street under (x, z), or of the nearest one within about 150 m; '' when there is none
	at( x, z ) {

		if ( ! this.ready ) return '';
		const cx = Math.floor( x / CELL ), cz = Math.floor( z / CELL );
		let best = - 1, bd = 150 * 150, curD = Infinity;
		for ( let i = cx - 2; i <= cx + 2; i ++ ) for ( let j = cz - 2; j <= cz + 2; j ++ ) {

			const a = this.grid.get( i * 100003 + j );
			if ( ! a ) continue;
			for ( let q = 0; q < a.length; q += 5 ) {

				const ax = a[ q + 1 ], az = a[ q + 2 ], dx = a[ q + 3 ] - ax, dz = a[ q + 4 ] - az;
				const u = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz || 1 ) ) );
				const d = ( x - ax - dx * u ) ** 2 + ( z - az - dz * u ) ** 2;
				if ( d < bd ) { bd = d; best = a[ q ]; }
				if ( a[ q ] === this.cur && d < curD ) curD = d;

			}

		}

		// stay with the street you were on while it is about as close as the new one (junctions, parallel lanes)
		if ( this.cur >= 0 && best !== this.cur && Math.sqrt( curD ) < Math.sqrt( bd ) + 7 && curD < 30 * 30 ) best = this.cur;
		this.cur = best;
		return best < 0 ? '' : this.names[ best ];

	}

}
