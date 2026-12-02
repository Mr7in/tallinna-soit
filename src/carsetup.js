// Car setup for the Jolt simulation: every number the physics uses, worked out from the car's factory data
// (CAR_SPECS in vehicle.js). Later the player can change these in the garage: a user setup is just an object of
// changed keys laid over the defaults (setupOf( spec, user )), so a car's own data never changes.
//
// PARAMS also carries what a garage screen needs to show each value: label (et / en), unit, range and step.

export const PARAMS = {
	// tyres
	grip: { group: 'tyres', et: 'Rehvide haare', en: 'Tyre grip', unit: 'µ', min: 0.8, max: 1.6, step: 0.01 },
	gripBal: { group: 'tyres', et: 'Haarde jaotus (ees/taga)', en: 'Grip balance (front/rear)', unit: '%', min: - 10, max: 10, step: 1 },
	peakAngle: { group: 'tyres', et: 'Haarde tipp külglibisemisel', en: 'Peak slip angle', unit: '°', min: 4, max: 14, step: 0.5 },
	slideGrip: { group: 'tyres', et: 'Haare libisedes', en: 'Grip in a slide', unit: '%', min: 60, max: 100, step: 1 },
	// suspension
	freqF: { group: 'susp', et: 'Vedru jäikus ees', en: 'Spring rate front', unit: 'Hz', min: 1.0, max: 3.0, step: 0.05 },
	freqR: { group: 'susp', et: 'Vedru jäikus taga', en: 'Spring rate rear', unit: 'Hz', min: 1.0, max: 3.0, step: 0.05 },
	damp: { group: 'susp', et: 'Amortisaatorid', en: 'Dampers', unit: '', min: 0.1, max: 1.0, step: 0.05 },
	arbF: { group: 'susp', et: 'Stabilisaator ees', en: 'Anti-roll bar front', unit: 'N/m', min: 0, max: 40000, step: 500 },
	arbR: { group: 'susp', et: 'Stabilisaator taga', en: 'Anti-roll bar rear', unit: 'N/m', min: 0, max: 40000, step: 500 },
	// drivetrain
	power: { group: 'drive', et: 'Mootori võimsus', en: 'Engine power', unit: '%', min: 70, max: 140, step: 1 },
	final: { group: 'drive', et: 'Peaülekanne', en: 'Final drive', unit: '', min: 2.5, max: 5.5, step: 0.01 },
	lsdF: { group: 'drive', et: 'Esidiferentsiaali lukk', en: 'Front diff lock', unit: '%', min: 0, max: 100, step: 5 },
	lsdR: { group: 'drive', et: 'Tagadiferentsiaali lukk', en: 'Rear diff lock', unit: '%', min: 0, max: 100, step: 5 },
	split: { group: 'drive', et: 'Veojõud ette (nelikvedu)', en: 'Torque to front (AWD)', unit: '%', min: 20, max: 60, step: 1 },
	// brakes and steering
	brake: { group: 'brakes', et: 'Pidurijõud', en: 'Brake force', unit: 'Nm', min: 1200, max: 4000, step: 50 },
	brakeBal: { group: 'brakes', et: 'Pidurite jaotus ette', en: 'Brake bias front', unit: '%', min: 50, max: 80, step: 1 },
	hand: { group: 'brakes', et: 'Käsipidur', en: 'Handbrake', unit: 'Nm', min: 500, max: 4000, step: 50 },
	lock: { group: 'steer', et: 'Rooli pöördenurk', en: 'Steering lock', unit: '°', min: 20, max: 45, step: 1 },
};

const lsdPct = l => Math.round( Math.min( 100, ( l || 0 ) * 160 ) ); // vehicle.js lsd 0..0.6 -> 0..100 %

// the factory setup of one car, from its data
export function baseSetup( spec ) {

	const front = - spec.axle[ 1 ] / ( spec.axle[ 0 ] - spec.axle[ 1 ] ); // weight share on the front axle
	return {
		grip: Math.round( 1.35 * ( spec.grip || 1 ) * 100 ) / 100, // sporty road tyres with a game's generous grip
		gripBal: spec.drive === 'rwd' ? -10 : 0,
		peakAngle: 8,
		slideGrip: 80,
		// a stiffer end where the weight sits (rear-engined Porsche: rear), sporty 1990s cars ~1.6-1.9 Hz
		freqF: Math.round( ( 1.55 + 0.4 * ( front - 0.5 ) ) * 100 ) / 100,
		freqR: Math.round( ( 1.75 - 0.4 * ( front - 0.5 ) ) * 100 ) / 100,
		damp: 0.6, // well damped: one firm movement over a kerb, no floating
		arbF: spec.arb ? spec.arb[ 0 ] : 15000,
		arbR: spec.arb ? spec.arb[ 1 ] : 17000,
		power: Math.round( 100 * ( 1 + ( ( spec.arc && spec.arc.power || 1 ) - 1 ) * 0.45 ) ), // the classic model's game power on top of the factory figure
		final: spec.final,
		lsdF: spec.drive === 'fwd' ? 0 : spec.drive === 'awd' ? lsdPct( spec.lsd ) * 0.6 : 0,
		lsdR: spec.drive === 'fwd' ? 0 : lsdPct( spec.lsd ),
		split: Math.round( ( spec.drive === 'awd' ? spec.split : spec.drive === 'fwd' ? 1 : 0 ) * 100 ),
		brake: 2700,
		brakeBal: Math.round( Math.max( 52, Math.min( 75, front * 100 + 12 ) ) ), // more to the end that carries the weight under braking
		hand: 2400,
		lock: 34,
	};

}

// defaults with the player's changes laid over (unknown keys and out-of-range values are dropped / clamped)
export function setupOf( spec, user = {} ) {

	const s = baseSetup( spec );
	for ( const k in user ) {

		const p = PARAMS[ k ];
		if ( ! p || typeof user[ k ] !== 'number' || ! Number.isFinite( user[ k ] ) ) continue;
		s[ k ] = Math.max( p.min, Math.min( p.max, user[ k ] ) );

	}

	return s;

}
