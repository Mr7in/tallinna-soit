// A contact sheet of avatars for looking them over: node scripts/avatars-sheet.mjs [count] [first] > sheet.svg
// (rsvg-convert sheet.svg -o sheet.png). The parts live in src/avatar.js.
import { avatarSVG } from '../src/avatar.js';

const n = + process.argv[ 2 ] || 60, first = + process.argv[ 3 ] || 0, cols = 10, s = 96, gap = 8;
const rows = Math.ceil( n / cols );
let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * ( s + gap ) + gap}" height="${rows * ( s + gap ) + gap}"><rect width="100%" height="100%" fill="#12151a"/>`;
for ( let i = 0; i < n; i ++ ) out += avatarSVG( ( first + i ) * 7919 + 13 ).replace( '<svg ', `<svg x="${gap + ( i % cols ) * ( s + gap )}" y="${gap + Math.floor( i / cols ) * ( s + gap )}" width="${s}" height="${s}" ` );
process.stdout.write( out + '</svg>' );
