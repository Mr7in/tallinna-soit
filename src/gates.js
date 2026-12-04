// Gates (checkpoints, start / finish) of a circuit stand on straight road, never in or right at a corner (Martin, 5 Dec 2026):
// a gate across a bend is driven through at an angle and its posts stand in the racing line. The builders put a gate about
// every 350 m wherever that falls; this moves each one that lands in a bend along the lap to the nearest straight stretch.
//   pts: [ x, z, y, ... ] about every 5 m round a closed lap, gates: indices into the points. Returns the new indices.
const REACH = 30; // metres either side of a gate that must run straight
const OK = 5 * Math.PI / 180, BAD = 8 * Math.PI / 180;

// how much the lap turns round point k: the angle between the chords REACH back and REACH ahead
export function turnAt( pts, cum, len, k ) {

	const n = pts.length / 3;
	const at = d => { // index of the point d metres along the lap from k (either way, round the lap)
		let s = ( ( cum[ k ] + d ) % len + len ) % len, lo = 0, hi = n - 1;
		while ( lo < hi ) { const m = ( lo + hi ) >> 1; if ( cum[ m ] < s ) lo = m + 1; else hi = m; }
		return lo;
	};
	let worst = 0;
	// two spans, so a short kink and a long sweep both count
	for ( const r of [ REACH / 2, REACH ] ) {

		const a = at( - r ), b = at( r );
		const ax = pts[ k * 3 ] - pts[ a * 3 ], az = pts[ k * 3 + 1 ] - pts[ a * 3 + 1 ], bx = pts[ b * 3 ] - pts[ k * 3 ], bz = pts[ b * 3 + 1 ] - pts[ k * 3 + 1 ];
		const la = Math.hypot( ax, az ), lb = Math.hypot( bx, bz );
		if ( la < 1 || lb < 1 ) continue;
		worst = Math.max( worst, Math.acos( Math.max( - 1, Math.min( 1, ( ax * bx + az * bz ) / ( la * lb ) ) ) ) );

	}

	return worst;

}

export function lapLength( pts ) {

	const n = pts.length / 3, cum = [ 0 ];
	for ( let k = 1; k < n; k ++ ) cum.push( cum[ k - 1 ] + Math.hypot( pts[ k * 3 ] - pts[ k * 3 - 3 ], pts[ k * 3 + 1 ] - pts[ k * 3 - 2 ] ) );
	return { cum, len: cum[ n - 1 ] + Math.hypot( pts[ 0 ] - pts[ n * 3 - 3 ], pts[ 1 ] - pts[ n * 3 - 2 ] ) };

}

export function straightGates( pts, gates ) {

	const n = pts.length / 3;
	if ( n < 20 || ! gates.length ) return gates;
	const { cum, len } = lapLength( pts ), out = gates.slice(), G = gates.length;
	const dist = ( a, b ) => ( ( cum[ b ] - cum[ a ] ) % len + len ) % len; // metres from a on to b
	for ( let g = 0; g < G; g ++ ) {

		const k0 = gates[ g ];
		if ( turnAt( pts, cum, len, k0 ) < BAD ) continue;
		// room: no nearer than 60 m to the gates before and after (the one before may already have moved)
		const back = G > 1 ? dist( out[ ( g + G - 1 ) % G ], k0 ) - 60 : len / 2, fwd = G > 1 ? dist( k0, gates[ ( g + 1 ) % G ] ) - 60 : len / 2;
		let best = k0, bestT = turnAt( pts, cum, len, k0 ), bestD = 0, found = false;
		for ( let step = 1; step < n && ! found; step ++ ) {

			let any = false;
			for ( const dir of [ 1, - 1 ] ) {

				const k = ( ( k0 + dir * step ) % n + n ) % n, d = dir > 0 ? dist( k0, k ) : dist( k, k0 );
				if ( d > ( dir > 0 ? fwd : back ) ) continue;
				any = true;
				const t = turnAt( pts, cum, len, k );
				if ( t < OK ) { best = k; found = true; break; }
				if ( t < bestT - 1e-3 ) { best = k; bestT = t; bestD = d; }

			}

			if ( ! any ) break;

		}

		out[ g ] = best;

	}

	return out;

}
