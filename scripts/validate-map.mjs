// Map gate: the build fails when the road heights come out broken (run after prepare-extra).
import { readFileSync } from 'node:fs';
const s = JSON.parse( readFileSync( 'public/city/extra.json', 'utf8' ) ).roadStats;
if ( ! s ) { console.log( 'validate-map: no road statistics (OpenStreetMap step was skipped)' ); process.exit( 1 ); }
const checks = [
	[ s.steepOver12 <= 60, `road segments steeper than 12 %: ${s.steepOver12} (limit 60)` ],
	[ s.kmGround > 3000, `ground roads: ${s.kmGround} km` ],
	[ s.kmBridge > 5, `bridges: ${s.kmBridge} km` ],
	[ s.kmTunnel > 0.3, `tunnels: ${s.kmTunnel} km` ],
];
let bad = 0;
for ( const [ ok, msg ] of checks ) { console.log( ( ok ? 'ok   ' : 'FAIL ' ) + msg ); if ( ! ok ) bad ++; }
process.exit( bad ? 1 : 0 );
