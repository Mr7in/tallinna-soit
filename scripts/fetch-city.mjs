// The deploy does not build the map any more: the map of the larger Tallinn takes gigabytes of source data and is
// built once, by hand (npm run city, see CLAUDE.md). The result lives in the R2 bucket as a gzipped tar in parts
// of at most 90 MB (city/<version>/part-NN); scripts/city.json names the version to use. This script downloads
// it into public/city. With public/city already there (a local build) it does nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = 'public/city';
if ( existsSync( OUT + '/manifest.json' ) && ! process.env.FORCE_CITY ) { console.log( 'city data already there' ); process.exit( 0 ); }
const C = JSON.parse( readFileSync( new URL( './city.json', import.meta.url ), 'utf8' ) );
const BASE = process.env.CITY_BASE || 'https://tallinn.racing/api/r2/';
const parts = [];
for ( let i = 0; i < C.parts; i ++ ) {

	const url = `${BASE}city/${C.version}/part-${String( i ).padStart( 2, '0' )}`;
	let buf = null;
	for ( let a = 0; a < 4 && ! buf; a ++ ) {

		try { const r = await fetch( url ); if ( r.ok ) buf = Buffer.from( await r.arrayBuffer() ); else console.log( 'HTTP', r.status, url ); } catch ( e ) { console.log( 'fetch failed', String( e ) ); }

	}

	if ( ! buf ) throw new Error( 'map download failed: ' + url );
	parts.push( buf );

}

const all = Buffer.concat( parts );
const sha = createHash( 'sha256' ).update( all ).digest( 'hex' );
if ( all.length !== C.bytes || sha !== C.sha256 ) throw new Error( `map archive does not match city.json (${all.length} bytes, ${sha})` );
const tgz = join( tmpdir(), 'city.tgz' );
writeFileSync( tgz, all );
mkdirSync( OUT, { recursive: true } );
execFileSync( 'tar', [ '-xzf', tgz, '-C', OUT ] );
rmSync( tgz );
console.log( 'map', C.version, ( all.length / 1e6 ).toFixed( 0 ), 'MB,', readdirSync( OUT ).length, 'files' );
