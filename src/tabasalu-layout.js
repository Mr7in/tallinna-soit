// Tabasalu kardirada (Tabasalu karting circuit, Harku tee 67): where everything stands. Pure data and geometry, no three.js,
// so a node script can draw the same layout over the aerial photo to check it (scripts/tabasalu-preview.mjs).
//
// Sources: the track centre line is OpenStreetMap way 99350216 (highway=raceway, closed, one way) with the start/finish node
// 11438973622; the paved paddock is OSM way 352202338 (driver_training) widened to what the Maa- ja Ruumiamet orthophoto shows
// (the paving runs right up to the track at the start line and at the south west corner); the red and white kerbs, the white
// and black tyre walls, the islands and the truck park were read off the same orthophoto (April 2025 flight).
// Coordinates here are L-EST97 [ E, N ] in metres; everything that leaves this file is in world x (east), z (south).

const ORIGIN_E = 542000, ORIGIN_N = 6589000;
const W = ( [ e, n ] ) => [ e - ORIGIN_E, ORIGIN_N - n ];

const TRACK_EN = [ [ 531191.11, 6586224.37 ], [ 531201.6, 6586219.99 ], [ 531206.64, 6586213.07 ], [ 531205.24, 6586202.11 ], [ 531194.36, 6586193.08 ], [ 531146.66, 6586180.77 ], [ 531126.31, 6586172.15 ], [ 531112, 6586156.12 ], [ 531103.29, 6586126.23 ], [ 531101.72, 6586073.53 ], [ 531109.3, 6586059.68 ], [ 531124.79, 6586053.34 ], [ 531143.7, 6586054.49 ], [ 531158.53, 6586068.52 ], [ 531162.37, 6586085.45 ], [ 531151.03, 6586133.58 ], [ 531152.21, 6586143.47 ], [ 531156.36, 6586150.52 ], [ 531170.23, 6586159.08 ], [ 531185.17, 6586160.21 ], [ 531191.56, 6586159.72 ], [ 531197.97, 6586156.68 ], [ 531204.16, 6586151.91 ], [ 531208.8, 6586132.07 ], [ 531194.67, 6586047.76 ], [ 531190.63, 6586039.95 ], [ 531183.51, 6586031.88 ], [ 531174.3, 6586027.4 ], [ 531086.79, 6586011.78 ], [ 531077.52, 6586015.94 ], [ 531072.76, 6586022.59 ], [ 531072.21, 6586130.87 ], [ 531072.16, 6586139.27 ], [ 531071.91, 6586188.1 ], [ 531074.09, 6586196.07 ], [ 531079.76, 6586202.09 ] ];
export const START_EN = [ 531072.16, 6586139.27 ];
export const HALF = 4.7; // half the width of the track: 9.4 m, measured on the orthophoto (10 m on the long straight, 9 m in the bends)

// the paved paddock: OSM driver_training polygon, plus the two strips of paving that join it to the track
const LOT_EN = [ [ 530969.36, 6586219.7 ], [ 531051.86, 6586226.45 ], [ 531054.25, 6586195.76 ], [ 531044.5, 6586195.38 ], [ 531036.98, 6586146.65 ], [ 531050.73, 6586140.98 ], [ 531051.56, 6586131.51 ], [ 531055.43, 6586087.5 ], [ 531050.44, 6586064.65 ], [ 531051.32, 6586031.21 ], [ 531052.22, 6586019.28 ], [ 531052.69, 6586012.97 ], [ 531056.35, 6586012.08 ], [ 531053.69, 6586002.64 ], [ 531020.6, 6585987.46 ], [ 531002.93, 6585987.93 ], [ 531001.82, 6586012.25 ], [ 530975.97, 6586193.9 ], [ 530970.3, 6586216.66 ] ];
const APRON1_EN = [ [ 531049, 6586141.5 ], [ 531067, 6586140.5 ], [ 531066.5, 6586108 ], [ 531056, 6586108 ], [ 531051.8, 6586131.5 ] ]; // paving between the paddock and the start straight
const APRON2_EN = [ [ 531051, 6586020 ], [ 531062, 6586019 ], [ 531078, 6586017.5 ], [ 531080, 6586010.5 ], [ 531056, 6586010.5 ], [ 531051, 6586012 ] ]; // and the one to the south west corner
export const PAVED = [ LOT_EN, APRON1_EN, APRON2_EN ].map( P => P.map( W ) );

// the three green islands in the truck park (ellipses: centre E, N, semi axes E, N, turn)
export const ISLANDS = [ [ 531032.5, 6586090, 12.5, 11.5 ], [ 531037, 6586037.5, 10, 9.5 ], [ 531033.5, 6586014, 10, 10 ] ].map( ( [ e, n, a, b ] ) => { const [ x, z ] = W( [ e, n ] ); return { x, z, a, b }; } );

const hash = ( a, b ) => { const h = Math.sin( a * 12.9898 + b * 78.233 ) * 43758.5453; return h - Math.floor( h ); };
const wrap = a => Math.atan2( Math.sin( a ), Math.cos( a ) );

// ---------- the centre line: Catmull-Rom through the OSM nodes, every 2 m, starting at the start line ----------
export const STEP = 2;
function spline( P ) {

	// centripetal Catmull-Rom (Barry and Goldman): passes through every OSM node and does not overshoot on the long segments
	const n = P.length, out = [], al = 0.5;
	const lerp = ( p, q, ta, tb, t ) => [ 0, 1 ].map( c => ( ( tb - t ) * p[ c ] + ( t - ta ) * q[ c ] ) / ( tb - ta ) );
	for ( let i = 0; i < n; i ++ ) {

		const p0 = P[ ( i + n - 1 ) % n ], p1 = P[ i ], p2 = P[ ( i + 1 ) % n ], p3 = P[ ( i + 2 ) % n ];
		const d = ( p, q ) => Math.max( 1e-3, Math.hypot( p[ 0 ] - q[ 0 ], p[ 1 ] - q[ 1 ] ) ) ** al;
		const t0 = 0, t1 = t0 + d( p0, p1 ), t2 = t1 + d( p1, p2 ), t3 = t2 + d( p2, p3 );
		const len = Math.hypot( p2[ 0 ] - p1[ 0 ], p2[ 1 ] - p1[ 1 ] ), k = Math.max( 1, Math.ceil( len / 0.5 ) );
		for ( let j = 0; j < k; j ++ ) {

			const t = t1 + ( t2 - t1 ) * j / k;
			const A1 = lerp( p0, p1, t0, t1, t ), A2 = lerp( p1, p2, t1, t2, t ), A3 = lerp( p2, p3, t2, t3, t );
			const B1 = lerp( A1, A2, t0, t2, t ), B2 = lerp( A2, A3, t1, t3, t );
			out.push( lerp( B1, B2, t1, t2, t ) );

		}

	}

	return out;

}

function resample( P, step ) {

	const n = P.length, cum = [ 0 ];
	for ( let i = 1; i <= n; i ++ ) cum.push( cum[ i - 1 ] + Math.hypot( P[ i % n ][ 0 ] - P[ i - 1 ][ 0 ], P[ i % n ][ 1 ] - P[ i - 1 ][ 1 ] ) );
	const L = cum[ n ], m = Math.round( L / step ), out = [];
	let k = 0;
	for ( let i = 0; i < m; i ++ ) {

		const d = i * L / m;
		while ( cum[ k + 1 ] < d ) k ++;
		const f = ( d - cum[ k ] ) / ( cum[ k + 1 ] - cum[ k ] || 1 ), a = P[ k ], b = P[ ( k + 1 ) % n ];
		out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * f, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * f ] );

	}

	return out;

}

export function buildPath() {

	let P = resample( spline( TRACK_EN ), STEP ).map( W );
	// the start line: the path point nearest the OSM start node becomes index 0
	const s = W( START_EN );
	let b = 0, bd = Infinity;
	P.forEach( ( p, i ) => { const d = Math.hypot( p[ 0 ] - s[ 0 ], p[ 1 ] - s[ 1 ] ); if ( d < bd ) { bd = d; b = i; } } );
	P = P.slice( b ).concat( P.slice( 0, b ) );
	const n = P.length, hd = [], kap = [];
	for ( let i = 0; i < n; i ++ ) { const a = P[ ( i + n - 1 ) % n ], c = P[ ( i + 1 ) % n ]; hd.push( Math.atan2( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ) ); }
	for ( let i = 0; i < n; i ++ ) kap.push( wrap( hd[ ( i + 5 ) % n ] - hd[ ( i + n - 5 ) % n ] ) / ( 10 * STEP ) ); // + = left, 1/m
	const len = n * STEP;
	return { P, hd, kap, n, len };

}

// the point at index i (cyclic, fractions interpolate), `off` metres to the left of travel (negative: right)
export const at = ( T, i, off = 0 ) => {

	const n = T.n, fl = Math.floor( i ), f = i - fl, j = ( ( fl % n ) + n ) % n, k = ( j + 1 ) % n;
	const p = T.P[ j ], q = T.P[ k ], h = T.hd[ j ] + wrap( T.hd[ k ] - T.hd[ j ] ) * f;
	return [ p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * f + Math.cos( h ) * off, p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * f - Math.sin( h ) * off ]; // left normal of ( sin h, cos h ) is ( cos h, - sin h )

};

// the heading at index i
export const headingAt = ( T, i ) => { const n = T.n, fl = Math.floor( i ), f = i - fl, j = ( ( fl % n ) + n ) % n, k = ( j + 1 ) % n; return T.hd[ j ] + wrap( T.hd[ k ] - T.hd[ j ] ) * f; };

// ---------- corners ----------
// a corner is a run of centre line where the radius stays under `rad` metres; runs closer than 6 m are one corner
export function corners( T, rad = 70 ) {

	const n = T.n, hot = T.kap.map( k => Math.abs( k ) > 1 / rad );
	const start = hot.indexOf( false );
	const runs = [];
	let cur = null;
	for ( let q = 0; q < n; q ++ ) {

		const i = ( start + q ) % n;
		if ( hot[ i ] ) { if ( ! cur ) cur = { i0: i, i1: i }; cur.i1 = i; cur.len = ( cur.len || 0 ) + 1; } else if ( cur ) { runs.push( cur ); cur = null; }

	}

	if ( cur ) runs.push( cur );
	const out = [];
	for ( const r of runs ) {

		const last = out[ out.length - 1 ];
		const gap = last ? ( ( r.i0 - last.i1 + n ) % n ) * STEP : 99;
		if ( last && gap < 6 && Math.sign( T.kap[ last.i1 ] ) === Math.sign( T.kap[ r.i0 ] ) ) { last.i1 = r.i1; continue; }
		out.push( { i0: r.i0, i1: r.i1 } );

	}

	for ( const c of out ) {

		c.n = ( ( c.i1 - c.i0 + n ) % n ) + 1;
		let mx = 0, sum = 0;
		for ( let q = 0; q < c.n; q ++ ) { const k = T.kap[ ( c.i0 + q ) % n ]; sum += k; if ( Math.abs( k ) > mx ) mx = Math.abs( k ); }
		c.dir = Math.sign( sum ) || 1; // +1 left, -1 right
		c.r = 1 / mx;
		c.turn = Math.abs( wrap( T.hd[ c.i1 % n ] - T.hd[ c.i0 % n ] ) );

	}

	return out.filter( c => c.turn > 0.5 );

}

// ---------- the dressing ----------
// everything is computed once, deterministically
export function layout() {

	const T = buildPath(), n = T.n, C = corners( T );
	const L = { T, corners: C, kerbs: [], cones: [], tyres: [], walls: [], gates: [], boards: [], poles: [], tents: [], cars: [], lorries: [], misc: [] };
	const idx = ( c, f ) => ( c.i0 + Math.round( f * ( c.n - 1 ) ) ) % n;
	// a kerb: centre line index range, the side ( +1 left, -1 right ), the two offsets from the centre line (m)
	const kerb = ( a, b, side, o0, o1 ) => { const m = ( ( b - a + n ) % n ) + 1; if ( m > 3 ) L.kerbs.push( { a, m, side, o0, o1 } ); };
	const cone = ( x, z ) => L.cones.push( [ x, z ] );

	for ( const c of C ) {

		const sharp = c.r < 34;
		// the inside kerb through the middle of the corner, from the turn-in point to the exit
		kerb( idx( c, 0.12 ), idx( c, 0.88 ), c.dir, HALF - 0.75, HALF + 0.2 );
		// the outside kerb where the car runs out on the exit of a tight corner
		if ( sharp ) kerb( idx( c, 0.62 ), ( idx( c, 1 ) + 8 ) % n, - c.dir, HALF - 0.75, HALF + 0.2 );
		// cones: the ends of the inside kerb, and a row of three braking markers before each tight corner on the outside edge
		for ( const f of [ 0.12, 0.88 ] ) { const [ x, z ] = at( T, idx( c, f ), c.dir * ( HALF + 1.2 ) ); cone( x, z ); }
		if ( sharp ) for ( const back of [ 66, 48, 30 ] ) { const [ x, z ] = at( T, c.i0 - back / STEP, - c.dir * ( HALF + 0.9 ) ); cone( x, z ); const [ x2, z2 ] = at( T, c.i0 - back / STEP, - c.dir * ( HALF + 1.7 ) ); if ( back === 48 ) cone( x2, z2 ); }
		// the tyre wall on the outside of the corner (where cars go off), a second row behind it at the sharp ones
		const a = idx( c, 0.2 ), b = idx( c, 1 ), m = ( ( b - a + n ) % n ) + 1;
		L.tyres.push( { a, m, side: - c.dir, off: HALF + 3.4, high: sharp ? 2 : 1 } );

	}

	// the real red and white line on the grass beside the long straight (orthophoto: east side, from the start to the first corner)
	kerb( n - Math.round( 44 / STEP ), Math.round( 36 / STEP ), - 1, HALF + 2.5, HALF + 3.2 );

	// ---- the start and finish line ----
	L.start = { x: T.P[ 0 ][ 0 ], z: T.P[ 0 ][ 1 ], yaw: T.hd[ 0 ] };
	// grid slots behind the line, two columns
	L.grid = [];
	for ( let k = 0; k < 10; k ++ ) { const i = - Math.round( ( 7 + k * 7 ) / STEP ); for ( const side of [ 1.7, - 1.7 ] ) { const [ x, z ] = at( T, i - ( side > 0 ? 0 : 2 ), side ); L.grid.push( { x, z, yaw: T.hd[ ( ( i % n ) + n ) % n ] } ); } }
	// the tyre walls of the photo: white painted tyres along the north end of the paddock fence, black ones along the north border
	for ( const [ P, high, white ] of [ [ [ [ 531054, 6586225 ], [ 531054.6, 6586194 ] ], 1, true ], [ [ [ 531056, 6586227.5 ], [ 531125, 6586227.5 ] ], 1, false ] ] ) L.walls.push( { P: P.map( W ), high, white } );
	// tyre wall along the paddock side of the start straight (white painted tyres, as on the photo), 70 m, and the one before the first corner
	L.tyres.push( { a: n - Math.round( 100 / STEP ), m: Math.round( 130 / STEP ), side: 1, off: HALF + 9.5, high: 1, white: true } );
	// timing hut and advertising boards along the infield side of the start straight
	for ( const d of [ - 80, - 46, - 12, 22, 56, 90 ] ) { const [ x, z ] = at( T, d / STEP, - ( HALF + 3.6 ) ); L.boards.push( { x, z, yaw: T.hd[ ( ( Math.round( d / STEP ) % n ) + n ) % n ] + Math.PI / 2, i: L.boards.length } ); }
	for ( const d of [ - 120, - 60, 0, 60, 120 ] ) { const [ x, z ] = at( T, d / STEP, HALF + 11 ), h = headingAt( T, d / STEP ); L.poles.push( [ x, z, Math.atan2( - Math.cos( h ), Math.sin( h ) ) ] ); }

	// ---- the gates of the circuit: every ~44 m from the start line ----
	const gm = Math.round( T.len / 44 );
	for ( let g = 0; g < gm; g ++ ) L.gates.push( Math.round( g * n / gm ) );

	// ---- the paddock: two rows of team tents facing each other across a 14 m aisle, a car under each ----
	const TEAMS = [ 'RED APEX', 'NORTH STAR', 'KALEV GARAGE', 'DRIFT CLUB', 'TLN 447', 'BALTIC TUNING', 'OLD TOWN', 'LAABI MOTORSPORT', 'HARJU SPEED' ];
	const COL = [ '#c8102e', '#1b3d8f', '#f1f1ee', '#111214', '#e3c21a', '#2f6b3c', '#e8601c', '#6a3fa0', '#17a2b8' ];
	const CAR_IDS = [ 'coupe', 'rally', 'touring', 'sierra', 'porsche', 'evo', 'zx' ];
	const CAR_COL = { coupe: [ '#b51420', '#f1f1ee', '#111214', '#1b3d8f' ], rally: [ '#16389a', '#f1f1ee', '#c8102e' ], touring: [ '#e6b31c', '#f1f1ee', '#0f2a5c' ], sierra: [ '#0b0b0d', '#f1f1ee', '#a8101a' ], porsche: [ '#b3121a', '#f1f1ee', '#1c3f8c' ], evo: [ 0, '#f1f1ee', '#0b0b0d' ], zx: [ '#a8101a', '#f1f1ee', '#0b0b0d' ] };
	let t = 0;
	for ( const [ row, e0, face ] of [ [ 'A', 531011, 1 ], [ 'B', 531033.5, - 1 ] ] ) {

		for ( let i = 0; i < 9; i ++ ) {

			const N = 6586207 - 4.4 * i - ( row === 'B' ? 2.2 : 0 );
			const [ x, z ] = W( [ e0, N ] );
			// face +1: opens towards the east (+x), face -1: towards the west
			const team = ( t + ( row === 'B' ? 4 : 0 ) ) % TEAMS.length;
			L.tents.push( { x, z, yaw: face > 0 ? Math.PI / 2 : - Math.PI / 2, w: 3.3, d: 6, color: COL[ team ], team: TEAMS[ team ], tc: team, i: t });
			if ( hash( t, 7 ) < 0.86 ) {

				const id = CAR_IDS[ ( t * 3 + ( row === 'B' ? 1 : 0 ) ) % CAR_IDS.length ], cols = CAR_COL[ id ];
				// nose to the aisle, sitting a little out of the tent
				L.cars.push( { id, color: cols[ Math.floor( hash( t, 3 ) * cols.length ) ], x: x + face * 1.6, z, yaw: face > 0 ? Math.PI / 2 : - Math.PI / 2, tent: true } );

			}

			t ++;

		}

	}

	// the transporters and trailers parked behind the tents, and along the truck park
	const TR = [ [ 531000.5, 6586204, 0 ], [ 531000.5, 6586196.5, 0 ], [ 531000.5, 6586184.8, 0 ], [ 531000.5, 6586176, 0 ], [ 531000.5, 6586168.5, 0 ], [ 531026, 6586060, 1.57 ], [ 531032.5, 6586056.5, 1.57 ], [ 531026, 6586053, 1.57 ], [ 531032.5, 6586050.5, 1.57 ], [ 531026, 6586046.5, 1.57 ] ];
	TR.forEach( ( [ e, nn, yaw ], i ) => { const [ x, z ] = W( [ e, nn ] ); if ( ISLANDS.some( o => ( ( x - o.x ) / ( o.a + 4 ) ) ** 2 + ( ( z - o.z ) / ( o.b + 4 ) ) ** 2 < 1 ) ) return; L.lorries.push( { x, z, yaw: yaw === 0 ? Math.PI / 2 : Math.PI / 2 + 0.03 * ( i % 3 - 1 ), len: i % 2 ? 7.2 : 9.6, h: 2.8, cab: true, color: [ '#f1f1ee', '#dcdcd6', '#f1f1ee', '#1b3d8f', '#f1f1ee' ][ i % 5 ] } ); } );

	// ordinary cars of the visitors: loose rows in the south of the paddock, none inside the islands
	const isl = ( x, z ) => ISLANDS.some( o => ( ( x - o.x ) / ( o.a + 3 ) ) ** 2 + ( ( z - o.z ) / ( o.b + 3 ) ) ** 2 < 1 );
	let q = 0;
	for ( const [ e, nn, yaw ] of [ [ 531006, 6586125, 0 ], [ 531006, 6586120, 0 ], [ 531012, 6586123, 0.1 ], [ 531017, 6586128, - 0.2 ], [ 531045, 6586127, 3.1 ], [ 531044, 6586120, 3.2 ], [ 531006, 6586112, 0.05 ], [ 531013, 6586109, 0.15 ], [ 531051, 6586118, 1.6 ], [ 531010, 6586075, 0 ], [ 531010, 6586070, 0.1 ], [ 531017, 6586072, 0 ], [ 531008, 6586052, 0 ], [ 531013, 6586048, 3.3 ], [ 531046, 6586070, 3.0 ] ] ) {

		const [ x, z ] = W( [ e, nn ] );
		if ( isl( x, z ) ) continue;
		const id = CAR_IDS[ ( q * 2 + 1 ) % CAR_IDS.length ], cols = CAR_COL[ id ];
		L.cars.push( { id, color: cols[ Math.floor( hash( q, 9 ) * cols.length ) ], x, z, yaw: Math.PI / 2 + yaw * ( q % 2 ? 1 : - 1 ) + ( q % 3 === 0 ? Math.PI : 0 ), tent: false } );
		q ++;

	}

	// the little blue cabin at the start (timing and sign-on) on the grass between the paddock and the start straight
	{ const [ x, z ] = W( [ 531061, 6586153 ] ); L.misc.push( { type: 'cabin', x, z, yaw: - Math.PI / 2 } ); }
	// fuel drums, tyre stacks and a pit lane sign near the paddock gap
	for ( const [ e, nn ] of [ [ 531063.5, 6586143 ], [ 531063.5, 6586137 ], [ 531062, 6586131 ], [ 531062, 6586125 ] ] ) { const [ x, z ] = W( [ e, nn ] ); cone( x, z ); }
	return L;

}
