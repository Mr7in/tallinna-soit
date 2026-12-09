// The Nõmme (Mustamäe) K50 ski jump in profile: s = metres along the jump's axis in plan, from the back of the tower.
// The inrun is from the lidar surface model (sheet 583538): the start bench about 94 m above sea level, 31 degrees,
// a transition into the 10.5 degree table, the take-off edge at 62.3 m. The landing hill is the real Mustamäe slope
// (1 m lidar terrain, averaged over 12 m across the axis), the flat outrun at its foot.
const HILL = { s0: -20, y: [ 58.88, 58.90, 58.95, 59.03, 59.15, 59.30, 59.48, 59.71, 59.97, 60.25, 60.54, 60.81, 61.06, 61.27, 61.44, 61.58, 61.70, 61.81, 61.91, 62.00, 62.08, 62.14, 62.19, 62.22, 62.24, 62.25, 62.26, 62.26, 62.27, 62.28, 62.29, 62.30, 62.32, 62.33, 62.34, 62.35, 62.36, 62.37, 62.37, 62.37, 62.38, 62.38, 62.38, 62.39, 62.39, 62.38, 62.37, 62.37, 62.37, 62.37, 62.38, 62.39, 62.40, 62.41, 62.41, 62.42, 62.41, 62.38, 62.33, 62.26, 62.17, 62.05, 61.93, 61.81, 61.69, 61.57, 61.46, 61.37, 61.29, 61.22, 61.15, 61.10, 61.07, 61.04, 61.03, 61.02, 61.03, 61.03, 61.03, 61.03, 61.04, 61.04, 61.04, 61.04, 61.02, 60.99, 60.94, 60.89, 60.83, 60.75, 60.67, 60.58, 60.46, 60.30, 60.09, 59.83, 59.51, 59.15, 58.76, 58.35, 57.92, 57.48, 57.01, 56.53, 56.04, 55.53, 55.00, 54.45, 53.89, 53.31, 52.71, 52.10, 51.46, 50.82, 50.16, 49.49, 48.82, 48.16, 47.50, 46.85, 46.19, 45.54, 44.90, 44.27, 43.65, 43.04, 42.45, 41.88, 41.33, 40.79, 40.27, 39.77, 39.30, 38.84, 38.41, 37.99, 37.60, 37.22, 36.85, 36.49, 36.14, 35.80, 35.48, 35.18, 34.89, 34.62, 34.35, 34.10, 33.85, 33.61, 33.38, 33.17, 32.96, 32.77, 32.59, 32.42, 32.26, 32.11, 31.98, 31.85, 31.73, 31.62, 31.53, 31.46, 31.40, 31.36, 31.33, 31.30, 31.28, 31.27, 31.26, 31.25, 31.24, 31.23, 31.21, 31.20, 31.18, 31.16, 31.15, 31.13, 31.12, 31.10, 31.08, 31.07, 31.05, 31.04, 31.03, 31.02, 31.02, 31.02, 31.01, 31.01, 31.00, 30.99, 30.98, 30.96, 30.95, 30.93, 30.92, 30.92, 30.92, 30.92, 30.92, 30.92, 30.91, 30.90, 30.89, 30.88, 30.88, 30.88, 30.88, 30.89, 30.90, 30.92, 30.93, 30.94, 30.95, 30.96, 30.96, 30.95, 30.94, 30.93, 30.92, 30.92, 30.92, 30.92, 30.93, 30.94, 30.94, 30.95, 30.97, 31.00, 31.04, 31.08, 31.13, 31.18, 31.22, 31.25, 31.27, 31.26, 31.25, 31.22, 31.18, 31.14, 31.10, 31.05, 30.98, 30.89, 30.77, 30.64, 30.48, 30.33, 30.19, 30.06, 29.96, 29.87, 29.81, 29.75, 29.71, 29.68, 29.66, 29.64, 29.63, 29.63, 29.63, 29.63, 29.63, 29.63, 29.64, 29.64, 29.65, 29.66, 29.68, 29.70, 29.72, 29.74, 29.77, 29.79, 29.82, 29.84, 29.86, 29.89, 29.93, 29.96, 30.00, 30.04, 30.07, 30.10, 30.13, 30.16, 30.19, 30.21, 30.23, 30.23, 30.24, 30.23, 30.23, 30.22, 30.21, 30.20, 30.20 ] };

const D = Math.PI / 180;
const EDGE = 73, EDGE_Y = 62.3, TABLE = 10, TAB_A = 10.5 * D, IN_A = 31 * D, R = 75.7;
// from the edge back up the hill: the table, the arc, the straight
const tS = EDGE - TABLE * Math.cos( TAB_A ), tY = EDGE_Y + TABLE * Math.sin( TAB_A );
const aS = tS - R * ( Math.sin( IN_A ) - Math.sin( TAB_A ) ), aY = tY + R * ( Math.cos( TAB_A ) - Math.cos( IN_A ) );
// the start deck: flat at TOP_Y, rounded over the crest (radius RC) into the 31 degree straight
const TOP_Y = 94.6, RC = 15;
const cY1 = TOP_Y - RC + RC * Math.cos( IN_A ), cS1 = aS - ( cY1 - aY ) / Math.tan( IN_A ), cS0 = cS1 - RC * Math.sin( IN_A );
const GATE = cS0 - 3.2, BACK = cS0 - 9; // the car waits on the deck with its nose 1 m before the crest

function inrunY( s ) {

	if ( s >= tS ) return EDGE_Y + ( EDGE - s ) * Math.tan( TAB_A );
	if ( s >= aS ) { // arc: centre above the low end
		const cs = tS + R * Math.sin( TAB_A ), cy = tY + R * Math.cos( TAB_A );
		return cy - Math.sqrt( R * R - ( s - cs ) ** 2 );
	}
	if ( s <= cS0 ) return TOP_Y;
	if ( s <= cS1 ) return TOP_Y - RC + Math.sqrt( RC * RC - ( s - cS0 ) ** 2 );
	return aY + ( aS - s ) * Math.tan( IN_A );

}

// the hill: heights every metre from HILL.s0; distance along the surface from under the edge
const HY = HILL.y, HD = [];
{ let d = 0; const i0 = EDGE - HILL.s0; for ( let i = 0; i < HY.length; i ++ ) { if ( i > i0 ) d += Math.hypot( 1, HY[ i ] - HY[ i - 1 ] ); HD.push( i <= i0 ? 0 : d ); } }
export function hillY( s ) {

	const f = Math.max( 0, Math.min( HY.length - 1.001, s - HILL.s0 ) ), i = Math.floor( f ), a = f - i;
	return HY[ i ] * ( 1 - a ) + HY[ i + 1 ] * a;

}

export function hillD( s ) {

	const f = Math.max( 0, Math.min( HY.length - 1.001, s - HILL.s0 ) ), i = Math.floor( f ), a = f - i;
	return HD[ i ] * ( 1 - a ) + HD[ i + 1 ] * a;

}

// the s where the distance along the hill is d
export function sOfD( d ) { let s = EDGE; while ( s < HILL.s0 + HY.length - 2 && hillD( s ) < d ) s += 0.1; return s; }

export const PROFILE = { EDGE, EDGE_Y, GATE, gate: GATE, edge: EDGE, top: TOP_Y, back: BACK, crest: cS0, cS1, tS, aS, IN_A, TAB_A, end: HILL.s0 + HY.length - 1 };

// the surface a car on the inrun drives on (s <= EDGE), else the hill
export function profile( s ) { return s <= EDGE && s >= BACK ? { y: inrunY( s ), d: 0, inrun: true } : { y: hillY( s ), d: hillD( s ), inrun: false }; }
export { inrunY };

// the slope (dy/ds) a wheel's ground samples are taken against (jolt-vehicle tyreGround): never across the take-off edge
export function slopeAt( s ) {

	if ( s >= PROFILE.back && s <= EDGE - 1 ) return ( inrunY( s + 0.4 ) - inrunY( s - 0.4 ) ) / 0.8;
	if ( s >= EDGE + 1.5 ) return ( hillY( s + 0.5 ) - hillY( s - 0.5 ) );
	return null;

}
