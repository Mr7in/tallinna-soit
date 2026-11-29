// Every car needs an engine sound. A car added to CAR_SPECS without one gets the synth fallback in the game:
// run `npm run sounds` (scripts/audio/find_sounds.py) to find and build its sound from Openverse.
import { readFileSync } from 'node:fs';
const src = readFileSync( 'src/vehicle.js', 'utf8' );
const block = src.slice( src.indexOf( 'export const CAR_SPECS' ) );
const ids = [ ...block.slice( 0, block.indexOf( '];' ) ).matchAll( /\{\s*id:\s*'([^']+)'/g ) ].map( m => m[ 1 ] );
const am = JSON.parse( readFileSync( 'public/audio/audio.json', 'utf8' ) );
const missing = ids.filter( id => ! am.engines[ id ] );
if ( missing.length ) {

	console.error( `\n!!! No engine sound for: ${ missing.join( ', ' ) }. Run: npm run sounds\n` );
	if ( process.argv.includes( '--strict' ) ) process.exit( 1 );

} else console.log( `sounds ok: ${ ids.length } cars, ${ Object.keys( am.fx.seg ).length } effects` );
