// steady state of the synth at a given rpm / throttle / load / boost: node engine-steady.mjs car rpm thr load boost out.raw
import { EngineVoice } from '../../public/engine-worklet.js';
import { voiceFor } from '../../src/engine-voices.js';
import { CAR_SPECS } from '../../src/vehicle.js';
import fs from 'fs';
const [ id, rpm, thr, load, boost, out ] = process.argv.slice( 2 ), SR = 32000, spec = CAR_SPECS.find( s => s.id === id );
const v = new EngineVoice( SR ); v.config( voiceFor( id, spec ) );
const all = new Float32Array( SR * 3 ), o = new Float32Array( 128 );
for ( let i = 0; i < all.length / 128; i ++ ) { v.set( { rpm: + rpm, thr: + thr, load: + load, boost: + boost, redline: spec.redline, idle: 850, on: 1 } ); v.render( o ); all.set( o, i * 128 ); }
fs.writeFileSync( out, Buffer.from( all.buffer, SR * 4 ) );
