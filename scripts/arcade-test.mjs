// Drift feel check for both driving models (Dec 2026): node scripts/arcade-test.mjs [carId,...] [model]
// Prints numbers only (no pass / fail): a handbrake-entry drift held on the throttle, a power slide, a steady corner.
import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../src/vehicle.js';
import { loadJolt, JoltSim } from '../src/jolt-vehicle.js';
await loadJolt();
const world = { ground: () => 0, height: () => 0, groundNormal: ( x, z, y, o ) => o.set( 0, 1, 0 ), surface: () => 1, treesNear: ( x, z, r, o ) => { o.length = 0; return o; }, inBush: () => 0, closest: () => null };
const DT = 1 / 60, sim = new JoltSim( null );
const ctl = () => ( { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true } );
const mk = ( id, model, aid ) => { const v = new Vehicle( world ); v.model = model; sim.v = v; sim.built = null; v.sim = sim; v.setSpec( CAR_SPECS.find( c => c.id === id ) ); v.setAssist( { ...aid, box: 'auto' } ); v.place( 0, 0, 0 ); for ( let i = 0; i < 90; i ++ ) v.update( DT, ctl() ); return v; };
const kmh = v => v.speed * 3.6, ang = v => v.slide * 180 / Math.PI;
const upTo = ( v, c, k ) => { let t = 0; c.throttle = 1; while ( kmh( v ) < k && t < 40 ) { v.update( DT, c ); t += DT; } c.throttle = 0; return t; };
const ids = ( process.argv[ 2 ] || 'rally,coupe,touring,evo,m3e36' ).split( ',' ), models = process.argv[ 3 ] ? [ process.argv[ 3 ] ] : [ 'drive', 'arcade' ];
const aid = ASSIST_PRESETS.pro;
for ( const id of ids ) for ( const model of models ) {

	const out = [];
	let v = mk( id, model, aid ), c = ctl();
	out.push( `0-100 ${upTo( v, c, 100 ).toFixed( 1 )}s` );
	// steady corner
	v = mk( id, model, aid ); c = ctl(); upTo( v, c, 60 ); let lat = 0, sl = 0;
	for ( let t = 0; t < 3; t += DT ) { c.steer = 0.35; c.throttle = kmh( v ) < 60 ? 0.35 : 0.15; v.update( DT, c ); lat = Math.max( lat, Math.abs( v.angVel.y * v.vel.length() ) / 9.81 ); sl = Math.max( sl, Math.abs( ang( v ) ) ); }
	out.push( `corner ${lat.toFixed( 2 )}g slide ${sl.toFixed( 0 )}` );
	// handbrake entry at 70 km/h, then hold ~30 deg on the throttle with a simple driver (steer by the angle error)
	v = mk( id, model, aid ); c = ctl(); upTo( v, c, 70 );
	let inBand = 0, mx = 0, spun = false, angs = [];
	for ( let t = 0; t < 5; t += DT ) {

		const A = ang( v ); // + = tail out to the right (car turning left)
		if ( t < 0.45 ) { c.handbrake = true; c.steer = 1; c.throttle = 0; }
		else { c.handbrake = false; c.throttle = 0.75; c.steer = Math.max( - 1, Math.min( 1, 0.25 + ( 30 - A ) * 0.04 ) ); }
		v.update( DT, c );
		mx = Math.max( mx, Math.abs( A ) ); if ( Math.abs( A ) > 100 ) spun = true;
		if ( t > 1 && A > 15 && A < 45 ) inBand += DT;
		if ( t > 1 ) angs.push( A );

	}

	const mean = angs.reduce( ( s, a ) => s + a, 0 ) / angs.length, sd = Math.sqrt( angs.reduce( ( s, a ) => s + ( a - mean ) ** 2, 0 ) / angs.length );
	out.push( `hand-drift held ${inBand.toFixed( 1 )}/4s mean ${mean.toFixed( 0 )} sd ${sd.toFixed( 0 )} max ${mx.toFixed( 0 )}${spun ? ' SPUN' : ''} ${kmh( v ).toFixed( 0 )}km/h` );
	// power slide: 60 km/h, full lock and full throttle for 1.2 s, then let the wheel go on 0.6 throttle
	v = mk( id, model, aid ); c = ctl(); upTo( v, c, 60 ); mx = 0; let rec = - 1;
	for ( let t = 0; t < 4; t += DT ) { c.steer = t < 1.2 ? 1 : 0; c.throttle = t < 1.2 ? 1 : 0.6; v.update( DT, c ); mx = Math.max( mx, Math.abs( ang( v ) ) ); if ( t > 1.2 && rec < 0 && Math.abs( ang( v ) ) < 3 ) rec = t - 1.2; }
	out.push( `power ${mx.toFixed( 0 )}deg back ${rec < 0 ? 'never' : rec.toFixed( 1 ) + 's'}` );
	console.log( `${id.padEnd( 8 )} ${model.padEnd( 6 )} ` + out.join( ' | ' ) );

}

process.exit( 0 );
