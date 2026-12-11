// The new driver inputs (11 Dec 2026): wheelspin button, clutch pedal and kick, the launch in an automatic, nitro.
// node scripts/controls-test.mjs (exits 1 on a miss)
import { Vehicle, CAR_SPECS, ASSIST_PRESETS, DEFAULT_AID } from '../src/vehicle.js';
import { loadJolt, JoltSim } from '../src/jolt-vehicle.js';
await loadJolt();
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60, sim = new JoltSim( null );
const mk = ( id, aid, box = 'auto' ) => { const v = new Vehicle( world ); v.model = 'arcade'; sim.v = v; sim.built = null; v.sim = sim; v.setSpec( CAR_SPECS.find( c => c.id === id ) ); v.setAssist( { ...aid, box } ); v.place( 0, 0, 0 ); for ( let i = 0; i < 90; i ++ ) v.update( DT, ctl() ); return v; };
const ctl = o => ( { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true, ...o } );
const kmh = v => v.speed * 3.6;
let fail = 0;
const check = ( ok, msg ) => { console.log( ( ok ? '  ok   ' : '  FAIL ' ) + msg ); if ( ! ok ) fail ++; };
const run = ( v, c, s, f ) => { for ( let t = 0; t < s; t += DT ) { if ( f ) f( t, c ); v.update( DT, c ); } };
const TC = { ...DEFAULT_AID, tc: true };
for ( const id of [ 'coupe', 'touring', 'rally' ] ) {

	const spec = CAR_SPECS.find( c => c.id === id );
	console.log( `${id} (${spec.drive})` );
	// wheelspin button: with traction control on, a power slide out of a slow corner; held, TC lets go (no TC lamp) and the
	// tail steps out further
	const pslide = sp => { const w = mk( id, TC, 'manual' ); const cc = ctl( { throttle: 0.6 } ); while ( kmh( w ) < 30 ) w.update( DT, cc ); let mx = 0, tc = 0; run( w, cc, 1.6, ( t, q ) => { q.throttle = 1; q.steer = 0.6; q.spin = sp; mx = Math.max( mx, Math.abs( w.slide ) * 57.3, ...w.sim.wk.kap.map( Math.abs ) ); if ( w.aids.tc > 0.9 ) tc ++; } ); return [ mx, tc, w ]; };
	const [ a0, tc0 ] = pslide( false ), [ a1, tc1, w1 ] = pslide( true );
	check( tc1 === 0 && w1.spinFree && ( spec.drive === 'fwd' || a1 > a0 ), `wheelspin button, TC on, full throttle out of a 30 km/h corner: TC active ${tc0} -> ${tc1} frames, slide/slip ${a0.toFixed( 1 )} -> ${a1.toFixed( 1 )}` );
	let v, c;
	// clutch held in first at a standstill: the engine revs, the car does not move; let go: it pulls away hard
	v = mk( id, ASSIST_PRESETS.pro, 'manual' ); c = ctl( { throttle: 1, clutch: true } );
	run( v, c, 1.5 );
	check( v.rpm > 5000 && Math.abs( kmh( v ) ) < 3, `clutch in, full throttle: ${v.rpm.toFixed( 0 )} rpm, ${kmh( v ).toFixed( 1 )} km/h` );
	c.clutch = false; run( v, c, 1.5 );
	check( kmh( v ) > 20, `clutch dropped: ${kmh( v ).toFixed( 0 )} km/h after 1.5 s` );
	// neutral (manual): revs up, no drive
	v = mk( id, ASSIST_PRESETS.pro, 'manual' ); v.shift( - 1 ); c = ctl( { throttle: 1 } ); run( v, c, 1.5 );
	check( v.gear === 0 && v.rpm > 5000 && Math.abs( kmh( v ) ) < 2, `neutral: gear ${v.gear}, ${v.rpm.toFixed( 0 )} rpm, ${kmh( v ).toFixed( 1 )} km/h` );
	// automatic: brake + throttle at rest = the launch (revs up, car held); brake let go = away
	v = mk( id, DEFAULT_AID ); c = ctl( { throttle: 1, brake: 1 } ); run( v, c, 1.5 );
	check( v.gear === 1 && v.rpm > 4000 && Math.abs( kmh( v ) ) < 3, `auto launch: gear ${v.gear}, ${v.rpm.toFixed( 0 )} rpm, ${kmh( v ).toFixed( 1 )} km/h` );
	c.brake = 0; run( v, c, 1.5 );
	check( kmh( v ) > 20, `launch released: ${kmh( v ).toFixed( 0 )} km/h` );
	// clutch kick in a corner at 60 km/h: the tail steps out more than without
	const kick = useK => { const w = mk( id, ASSIST_PRESETS.pro, 'manual' ); const cc = ctl( { throttle: 1 } ); for ( let t = 0; t < 12 && kmh( w ) < 55; t += DT ) { if ( w.rpm > w.redline - 300 && w.gear < 2 ) w.shift( 1 ); w.update( DT, cc ); } let mx = 0; run( w, cc, 1.4, ( t, q ) => { q.steer = 0.5; q.clutch = useK && t > 0.3 && t < 0.6; mx = Math.max( mx, Math.abs( w.slide ) * 57.3 ); } ); return mx; };
	if ( spec.drive !== 'fwd' ) { const a = kick( false ), b = kick( true ); check( b > a, `clutch kick in a corner: slide ${a.toFixed( 0 )} -> ${b.toFixed( 0 )} deg` ); }
	// nitro: 0-100 faster
	const t100 = n => { const w = mk( id, DEFAULT_AID ); const cc = ctl( { throttle: 1, nitro: n } ); let t = 0; while ( kmh( w ) < 100 && t < 30 ) { w.update( DT, cc ); t += DT; } return t; };
	const a = t100( 0 ), b = t100( 1 );
	check( b < a * 0.93, `nitro: 0-100 km/h ${a.toFixed( 2 )} s -> ${b.toFixed( 2 )} s` );

}

process.exit( fail ? 1 : 0 );
