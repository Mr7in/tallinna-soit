import { ownAt } from '/home/claude/tallinna-soit/src/vabaduse.js';
const out = [];
for ( let z = 200; z < 400; z ++ ) for ( let x = 80; x < 300; x ++ ) if ( ownAt( x + 0.5, z + 0.5 ) ) out.push( x, z );
console.log( JSON.stringify( out ) );
