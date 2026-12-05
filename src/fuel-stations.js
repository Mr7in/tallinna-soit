import DATA from './fuel-data.json';

// The fuel stations as things to collect (src/modes.js): the roofs of src/fuel-data.json that stand within 90 m of each other
// and carry the same name are one station. A station's key is its place on a 64 m grid and its chain, so it stays the same when the
// roof list is rebuilt (the server keeps the keys of a signed-in player's stations).
const CHAINS = [ [ /circle\s*k/i, 'Circle K' ], [ /neste/i, 'Neste' ], [ /alexela/i, 'Alexela' ], [ /olerex/i, 'Olerex' ], [ /krooning/i, 'Krooning' ], [ /jetoil/i, 'Jetoil' ],
	[ /terminal/i, 'Terminal' ], [ /eesti gaas|elenger/i, 'Eesti Gaas' ], [ /premium\s*7/i, 'Premium 7' ] ];
export const chainOf = n => ( CHAINS.find( c => c[ 0 ].test( n || '' ) ) || [ 0, n || 'Tankla' ] )[ 1 ];
const chainNo = n => { const i = CHAINS.findIndex( c => c[ 0 ].test( n || '' ) ); return i < 0 ? 15 : i; };

export const STATIONS = [];
for ( const d of DATA ) {

	const m = d.kc || d.c, x = m ? m[ 0 ] : d.o.reduce( ( a, p ) => a + p[ 0 ], 0 ) / d.o.length, z = m ? m[ 1 ] : d.o.reduce( ( a, p ) => a + p[ 1 ], 0 ) / d.o.length, chain = chainOf( d.n ); // kc: a roof redrawn by hand keeps its old middle for the key
	let s = STATIONS.find( s => s.chain === chain && Math.hypot( s.x - x, s.z - z ) < 90 );
	if ( ! s ) STATIONS.push( s = { k: ( Math.floor( ( x + 20000 ) / 64 ) * 1024 + Math.floor( ( z + 20000 ) / 64 ) ) * 16 + chainNo( d.n ), chain, x, z, roofs: [] } );
	s.roofs.push( d.o );

}

export const CHAIN_TOTAL = {};
for ( const s of STATIONS ) CHAIN_TOTAL[ s.chain ] = ( CHAIN_TOTAL[ s.chain ] || 0 ) + 1;

const inPoly = ( O, x, z ) => { let c = false; for ( let i = 0, j = O.length - 1; i < O.length; j = i ++ ) if ( ( O[ i ][ 1 ] > z ) !== ( O[ j ][ 1 ] > z ) && x < ( O[ j ][ 0 ] - O[ i ][ 0 ] ) * ( z - O[ i ][ 1 ] ) / ( O[ j ][ 1 ] - O[ i ][ 1 ] ) + O[ i ][ 0 ] ) c = ! c; return c; };
// the station whose roof is over the point, or null
export function stationAt( x, z ) {

	for ( const s of STATIONS ) {

		if ( Math.abs( s.x - x ) > 130 || Math.abs( s.z - z ) > 130 ) continue;
		if ( s.roofs.some( o => inPoly( o, x, z ) ) ) return s;

	}

	return null;

}

// the nearest station to a point: { s, d } (for the fuel gauge's hint when the tank runs low)
export function nearestStation( x, z ) {

	let best = null, bd = 1e9;
	for ( const s of STATIONS ) { const d = Math.hypot( s.x - x, s.z - z ); if ( d < bd ) { bd = d; best = s; } }
	return { s: best, d: bd };

}

// The city's photo model shows every fuel station roof as a solid block, photo walls from the ground to the roof's edge. The
// game builds the roofs itself (src/fuel.js), so the photo walls inside each roof's rectangle, a metre wider, are cut away
// (src/facades.js; boxes in the passage format of src/passages.js: [ ox, oz, ux, uz, a0, a1, c0, c1, top ]).
export const ROOF_CUTS = DATA.filter( d => d.c && d.u ).map( d => [ d.c[ 0 ], d.c[ 1 ], d.u[ 0 ], d.u[ 1 ], - d.l / 2 - 1, d.l / 2 + 1, - d.w / 2 - 1, d.w / 2 + 1, 1000 ] );

// Roofs the map drew into a building (`cut`, scripts/ground/fuel_fix.py ROOFS): the map's building is cut away under them
// (world.js adds these to the map's passages; the tenth number marks an open cut, see passageCaps), the shop beside stays.
export const STATION_CUTS = DATA.filter( d => d.cut && d.c && d.u ).map( d => [ d.c[ 0 ], d.c[ 1 ], d.u[ 0 ], d.u[ 1 ], - d.l / 2 - 0.4, d.l / 2 + 0.4, - d.w / 2 - 0.4, d.w / 2 + 0.4, 1000, 1 ] );
