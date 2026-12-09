import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../../src/vehicle.js';
import { loadJolt, JoltSim } from '../../src/jolt-vehicle.js';
await loadJolt();
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const sim = new JoltSim( null ); const out = {};
for ( const spec of CAR_SPECS ) { const v = new Vehicle( world ); v.model = 'arcade'; sim.v = v; sim.built = null; v.sim = sim; v.setSpec( spec ); v.setAssist( { ...ASSIST_PRESETS.medium, box: 'auto' } ); v.place( 0, 0, 0 );
 for ( let i = 0; i < 240; i ++ ) v.update( 1/60, { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true } );
 out[ spec.id ] = { y: +v.pos.y.toFixed(3), r: spec.r, len: v.wheels.map( w => +w.len.toFixed(3) ), wc: v.wheels.map( w => +(0.51 - w.len).toFixed(3) ) }; }
console.log( JSON.stringify( out, null, 0 ).replace(/\},/g,'},\n') );
