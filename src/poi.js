import POI from './poi-data.json';
import TRACKS from './tracks-data.json';
import { straightGates } from './gates.js';
import DRIFT from './driftzones-data.json';
import STUNT from './stuntpark-data.json';

// Points of interest set by hand (Dec 2026), laid over the map's city/game.json: the viewpoints (19 of them, exactly at the
// coordinates Martin gave), the sprints, the 100 TLN tokens on the main roads and the list of drift zones. Built by
// scripts/poi/build-poi.mjs from the real road data, so the map itself did not have to be rebuilt.

// Drift areas (Martin, 6 Dec 2026): every round drift zone of the map is gone (Haabersti ring, Viru ring, Kristiine ristmik,
// Terminali plats, the Ülemiste and Rocca al Mare circles); in their place ten real places drawn as polygons
// (scripts/drift/build-zones.py -> src/driftzones-data.json), each a timed drift challenge (modes.js startDrift).
// A zone: { id, name, rings: [ [ x, z, ... ], ... ] (outer rings and holes, even-odd), start: [ x, z, yaw ], box, c: [ x, z ], r }
// The Harku stuntpark (src/stuntpark.js, Dec 2026) is a drift area too: its whole quarry floor, where jumps score along with the
// drifts (the freestyle session, modes.js). It starts only at its pillar in front of the paddock (`pad`), not anywhere on the floor.
const STUNT_ZONE = { id: 'harku', name: 'Harku stuntpark', rings: [ STUNT.ring ], start: STUNT.start, area: STUNT.area, stunt: true, pad: 14 };
export const driftZones = () => [ ...DRIFT, STUNT_ZONE ].map( Z => {

	let x0 = Infinity, z0 = Infinity, x1 = - Infinity, z1 = - Infinity;
	for ( const R of Z.rings ) for ( let i = 0; i < R.length; i += 2 ) { x0 = Math.min( x0, R[ i ] ); x1 = Math.max( x1, R[ i ] ); z0 = Math.min( z0, R[ i + 1 ] ); z1 = Math.max( z1, R[ i + 1 ] ); }
	return { ...Z, box: [ x0, z0, x1, z1 ], c: [ ( x0 + x1 ) / 2, ( z0 + z1 ) / 2 ], r: Math.hypot( x1 - x0, z1 - z0 ) / 2 };

} );

// inside a zone: the box first, then even-odd over all its rings (holes are the islands between roads)
export function inZone( Z, x, z ) {

	const b = Z.box;
	if ( x < b[ 0 ] || x > b[ 2 ] || z < b[ 1 ] || z > b[ 3 ] ) return false;
	let c = false;
	for ( const R of Z.rings ) for ( let i = 0, n = R.length, j = n - 2; i < n; j = i, i += 2 ) {

		const zi = R[ i + 1 ], zj = R[ j + 1 ];
		if ( ( zi > z ) !== ( zj > z ) && x < ( R[ j ] - R[ i ] ) * ( z - zi ) / ( zj - zi ) + R[ i ] ) c = ! c;

	}

	return c;

}
// sprints taken away
const DROP_SPRINTS = new Set( [ 'Telliskivi - Ülemiste' ] );
// circuits taken out of the game (Martin, 11 Dec 2026): the map's own Vanalinna ring, Pirita rannatee, Mustamäe ring and
// Lasnamäe kanal (still listed in public/city/game.json until the next map build) are dropped here; Nõmme metsaring,
// Rannamõisa pankrannik and Õismäe ring are gone from tracks-data.json, Lauluväljaku ring from main.js. Their dressing
// (kerbs, tyres, flags, boards, gantries, paddocks) is gone from raceway-data.json, so the streets there are plain city again.
export const DROP_TRACKS = new Set( [ 'vanalinn2', 'pirita2', 'mustamae2', 'lasnamae2', 'nomme', 'rannamoisa', 'oismae', 'lauluvaljak' ] );
const DROP_TRACK_NAMES = new Set( [ 'Vanalinna ring', 'Pirita rannatee', 'Mustamäe ring', 'Lasnamäe kanal', 'Nõmme metsaring', 'Rannamõisa pankrannik', 'Õismäe ring', 'Lauluväljaku ring' ] );

export function applyPoi( d ) {

	d.views = POI.views.map( v => v.slice() );
	d.tokens = POI.tokens.map( v => v.slice() );
	d.zones = driftZones();
	// the sprints that stay keep the id they had ('sprint.<index in the old list>'), so records and leaderboards stay where they were
	const keep = d.sprints.map( ( s, i ) => ( { ...s, id: s.id || 'sprint.' + i } ) ).filter( s => ! DROP_SPRINTS.has( s.name ) );
	POI.sprints.forEach( ( s, i ) => { const id = 'sprint.' + ( 4 + i ); if ( ! keep.some( k => k.id === id ) ) keep.push( { ...s, id } ); } );
	d.sprints = keep;
	// the circuits of Dec 2026 (scripts/tracks): Nõmme metsaring and Rannamõisa pankrannik, routed with real traffic rules, and
	// Linnaring 2006 / 2007, the two layouts of the Lasnamäe street race laid by hand (linnaring.py). All lie on the game's
	// carriageways; the map's own circuits stay as they are. (Toompea ring was taken out on 5 Dec 2026: broken to drive.)
	// They stand with the other city circuits in the list, ahead of the kart track and the gymkhana courses, not at the end.
	d.tracks = d.tracks.filter( T => ! DROP_TRACKS.has( T.id ) && ! DROP_TRACK_NAMES.has( T.name ) );
	const add = TRACKS.filter( T => ! d.tracks.some( x => x.id === T.id ) ).map( T => ( { ...T, pts: T.pts.slice(), gates: T.gates.slice(), r: { ...T.r, pts: T.r.pts.slice(), gates: T.r.gates.slice() } } ) );
	const special = T => T.gym || T.id === 'tabasalu';
	let at = d.tracks.findIndex( special ); if ( at < 0 ) at = d.tracks.length;
	d.tracks.splice( at, 0, ...add );
	// no gate in a bend: every checkpoint and the start / finish stand on a straight (src/gates.js). Not for circuits whose gates
	// were set by hand: the kart track, the gymkhana courses and the Linnaring layouts (`by`: their U-turn gates stand on the turn
	// on purpose, so it cannot be cut).
	for ( const T of d.tracks ) if ( ! special( T ) && ! T.by ) { T.gates = straightGates( T.pts, T.gates ); if ( T.r ) T.r.gates = straightGates( T.r.pts, T.r.gates ); }
	return d;

}
