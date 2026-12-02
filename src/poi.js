import POI from './poi-data.json';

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
	return d;

}
