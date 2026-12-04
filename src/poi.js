import POI from './poi-data.json';
import TRACKS from './tracks-data.json';
import { straightGates } from './gates.js';

// Points of interest set by hand (Dec 2026), laid over the map's city/game.json: the viewpoints (19 of them, exactly at the
// coordinates Martin gave), the sprints, the 100 TLN tokens on the main roads and the list of drift zones. Built by
// scripts/poi/build-poi.mjs from the real road data, so the map itself did not have to be rebuilt.

// drift zones taken away (Martin, 3 Dec 2026). The car parks of Ülemiste keskus and Rocca al Mare, the Haabersti ring,
// Viru ring, Kristiine ristmik and the terminal apron stay.
const DROP_ZONES = new Set( [ 'Balti jaam', 'Vabaduse väljak', 'Järve', 'Mustamäe', 'Lasnamäe', 'Lennujaama plats', 'Ülemiste' ] );
// sprints taken away
const DROP_SPRINTS = new Set( [ 'Telliskivi - Ülemiste' ] );

export function applyPoi( d ) {

	d.views = POI.views.map( v => v.slice() );
	d.tokens = POI.tokens.map( v => v.slice() );
	d.zones = d.zones.filter( z => ! DROP_ZONES.has( z[ 0 ] ) );
	// the sprints that stay keep the id they had ('sprint.<index in the old list>'), so records and leaderboards stay where they were
	const keep = d.sprints.map( ( s, i ) => ( { ...s, id: s.id || 'sprint.' + i } ) ).filter( s => ! DROP_SPRINTS.has( s.name ) );
	POI.sprints.forEach( ( s, i ) => { const id = 'sprint.' + ( 4 + i ); if ( ! keep.some( k => k.id === id ) ) keep.push( { ...s, id } ); } );
	d.sprints = keep;
	// the circuits of Dec 2026 (scripts/tracks): Nõmme metsaring and Rannamõisa pankrannik, routed with real traffic rules, and
	// Linnaring 2006 / 2007, the two layouts of the Lasnamäe street race laid by hand (linnaring.py). All lie on the game's
	// carriageways; the map's own circuits stay as they are. (Toompea ring was taken out on 5 Dec 2026: broken to drive.)
	// They stand with the other city circuits in the list, ahead of the kart track and the gymkhana courses, not at the end.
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
