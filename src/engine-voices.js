// Engine voices for the synthesised engine (public/engine-worklet.js): how each car's engine is laid out and how its
// exhaust is tuned. Layout gives the firing order, the crank angles and which bank each cylinder blows into; the rest
// is the car's character (all numbers ours, set by ear and checked with scripts/audio/engine-render.mjs).
//
// Keys: order (firing order), fire (crank angles, else even), banks (per cylinder: 0 / 1, two banks = two pipes), delay
// (ms per cylinder: unequal headers), cylGain, pipes [ { len m, fb, damp } ], res [ [ Hz, Q, gain ] ] (silencer and
// body), dry, lp0 / lpRpm / lpLoad (how bright: Hz at 0 rpm, per 1000 rpm, at full load), base (a firing's strength
// at no load), pulseDeg / pulseMax / rise (the pulse: blowdown in crank degrees, longest s, rise share), noise,
// rough, roughIdle, intake / intakeF (induction roar), tick (valvetrain), rasp / raspF / raspDrive, overrun (strength
// of a firing on the overrun), cutAmp / bark (limiter), pops, als (anti-lag), bang, crack, turbo, whistle, whF (turbo
// pitch scale), chop, muffle (Hz a turbo takes off the top when off boost), bov, flutter (compressor surge on a lift),
// idleVol, gain.

const LAYOUT = {
	i3: { order: [ 1, 3, 2 ] },
	i4: { order: [ 1, 3, 4, 2 ] },
	// a Subaru flat-four: cylinders 1 and 3 on one side, 2 and 4 on the other, headers of unequal length meeting in one
	// pipe, so the four pulses do not reach it evenly: the boxer burble
	boxer4: { order: [ 1, 3, 2, 4 ], delay: [ 0, 1.35, 0.25, 1.05 ], cylGain: [ 1.12, 0.9, 1.04, 0.94 ] },
	i5: { order: [ 1, 2, 4, 5, 3 ] },
	i6: { order: [ 1, 5, 3, 6, 2, 4 ] },
	flat6: { order: [ 1, 6, 2, 4, 3, 5 ], banks: [ 0, 0, 0, 1, 1, 1 ] },
	v6: { order: [ 1, 2, 3, 4, 5, 6 ], banks: [ 0, 1, 0, 1, 0, 1 ] },
	// flat-plane V8: the banks take turns, each bank an even four-cylinder (the scream)
	v8flat: { order: [ 1, 5, 3, 7, 4, 8, 2, 6 ], banks: [ 0, 0, 0, 0, 1, 1, 1, 1 ] },
	// cross-plane V8: each bank gets its pulses unevenly (the burble)
	v8cross: { order: [ 1, 5, 4, 8, 6, 3, 7, 2 ], banks: [ 0, 0, 0, 0, 1, 1, 1, 1 ] }
};

const BASE = {
	seed: 7, base: 0.33, rough: 0.04, roughIdle: 0.05, noise: 0.12, bias: 0.05, pulseDeg: 46, pulseMax: 0.005, rise: 0.1, jitter: 0.6,
	pipes: [ { len: 2.2, fb: - 0.45, damp: 0.5 } ], res: [ [ 90, 1.4, 0.7 ], [ 200, 2, 0.45 ], [ 450, 2.6, 0.2 ], [ 1100, 3, 0.08 ] ], dry: 0.4,
	lp0: 560, lpRpm: 115, lpLoad: 600, air: 0.5, hp: 30, intake: 0.25, intakeF: 480, intakeQ: 1.3, tick: 0.02, tickF: 3200,
	rasp: 0.15, raspF: 1000, raspDrive: 5, overrun: 0.45, cutAmp: 0.3, bark: 0.6, pops: 0.1, als: 0, bang: 1, crack: 0.8,
	turbo: false, whistle: 1, whF: 1, chop: 0.35, muffle: 0, bov: 1, flutter: 0, idleVol: 0.45, gain: 1, lope: 12
};

const TWO = ( a, b ) => [ { len: a, fb: - 0.45, damp: 0.5 }, { len: b, fb: - 0.45, damp: 0.5 } ];

export const VOICES = {
	// Subaru EJ22 flat-four turbo: lumpy idle, the burble, a turbo that whistles and flutters on a lift
	rally: { layout: 'boxer4', seed: 22, turbo: true, noise: 0.2, rough: 0.06, roughIdle: 0.14, pulseDeg: 52, pipes: [ { len: 2.6, fb: - 0.5, damp: 0.45 } ],
		res: [ [ 68, 1.3, 0.85 ], [ 150, 1.8, 0.55 ], [ 360, 2.4, 0.25 ], [ 900, 3, 0.1 ] ], lp0: 520, lpRpm: 110, lpLoad: 600, intake: 0.3,
		rasp: 0.2, whistle: 0.95, whF: 1.1, muffle: 220, bov: 0.9, flutter: 0.55, pops: 0.3, gain: 1.05, lope: 18 },
	// Volvo B5234T five, turbo: the five's warble
	touring: { layout: 'i5', seed: 850, turbo: true, pipes: [ { len: 2.4, fb: - 0.45, damp: 0.5 } ], rasp: 0.12, whistle: 0.75, whF: 1.05, muffle: 200,
		bov: 0.6, flutter: 0.15, pops: 0.06, intake: 0.22 },
	// BMW S14, four throttle bodies: induction howl, a hard rasp at the top
	coupe: { layout: 'i4', seed: 14, intake: 0.6, intakeF: 620, rasp: 0.32, lp0: 380, lpRpm: 150, lpLoad: 900, pulseDeg: 42, pops: 0.15, gain: 0.95 },
	// Cosworth YB: a big turbo (low, loud whistle), pops
	sierra: { layout: 'i4', seed: 500, turbo: true, whistle: 1.35, whF: 0.82, muffle: 260, bov: 1, flutter: 0.4, pops: 0.4, rasp: 0.2 },
	// 930 flat-six: the turbo muffles it, no blow-off valve: it surges
	porsche: { layout: 'flat6', seed: 930, turbo: true, pipes: TWO( 1.8, 1.9 ), base: 0.4, muffle: 400, whistle: 0.9, whF: 0.8, bov: 0.4, flutter: 0.75,
		pops: 0.15, res: [ [ 80, 1.4, 0.7 ], [ 230, 2, 0.45 ], [ 520, 2.6, 0.2 ], [ 1300, 3, 0.08 ] ], intake: 0.2 },
	evo: { layout: 'i4', seed: 63, turbo: true, whistle: 1.0, whF: 1.15, muffle: 200, bov: 1, flutter: 0.3, pops: 0.22, rasp: 0.16 },
	zx: { layout: 'v6', seed: 300, turbo: true, pipes: TWO( 2.2, 2.3 ), whistle: 0.8, whF: 1.25, muffle: 180, bov: 0.7, rasp: 0.12, pops: 0.08 },
	// works rally cars: anti-lag, a hard bright note
	celica: { layout: 'i4', seed: 185, turbo: true, als: 0.7, pops: 0.5, rasp: 0.36, lp0: 380, lpRpm: 150, lpLoad: 1000, pulseMax: 0.0035, whistle: 1.0, whF: 1.15,
		flutter: 0.8, bov: 0.8, gain: 1.1, base: 0.4 },
	r34: { layout: 'i6', seed: 26, turbo: true, whistle: 1.0, whF: 1.3, muffle: 180, bov: 0.9, flutter: 0.2, rasp: 0.2, pops: 0.2, intake: 0.25 },
	gryaris: { layout: 'i4', seed: 2023, turbo: true, als: 0.85, pops: 0.55, rasp: 0.45, lp0: 420, lpRpm: 160, lpLoad: 1100, pulseMax: 0.003, whistle: 1.1, whF: 1.45,
		flutter: 0.85, bov: 0.8, gain: 1.15, base: 0.42, idleVol: 0.38 },
	f40: { layout: 'v8flat', seed: 40, turbo: true, pipes: TWO( 1.9, 1.95 ), rasp: 0.35, lp0: 360, lpRpm: 140, lpLoad: 950, whistle: 1.2, whF: 1.2, muffle: 150,
		bov: 1.1, flutter: 0.3, pops: 0.35, gain: 1.05 },
	golf2: { layout: 'i4', seed: 16, intake: 0.35, rasp: 0.1, lp0: 270, lpRpm: 105, gain: 0.85, pops: 0.03 },
	m3e36: { layout: 'i6', seed: 50, intake: 0.45, intakeF: 560, rasp: 0.2, lp0: 320, lpRpm: 130, pops: 0.1 },
	evo190: { layout: 'i4', seed: 190, intake: 0.45, intakeF: 580, rasp: 0.25, lp0: 330, lpRpm: 135, pops: 0.08 },
	rs2: { layout: 'i5', seed: 2, turbo: true, whistle: 1.0, whF: 1.1, muffle: 200, bov: 0.9, flutter: 0.2, rasp: 0.15, pops: 0.12 },
	m5e39: { layout: 'v8cross', seed: 62, pipes: TWO( 2.8, 3.05 ), res: [ [ 62, 1.3, 0.85 ], [ 140, 1.8, 0.5 ], [ 330, 2.4, 0.22 ], [ 850, 3, 0.08 ] ],
		rasp: 0.15, intake: 0.35, lp0: 260, lpRpm: 110, pops: 0.1, gain: 1.05 },
	supra: { layout: 'i6', seed: 80, turbo: true, whistle: 1.1, whF: 0.95, muffle: 220, bov: 1, flutter: 0.3, rasp: 0.18, pops: 0.15 },
	delta: { layout: 'i4', seed: 1992, turbo: true, whistle: 1.0, whF: 1.0, muffle: 200, bov: 0.9, flutter: 0.5, pops: 0.3, als: 0.2, rasp: 0.22 },
	quattro: { layout: 'i5', seed: 1985, turbo: true, als: 0.9, pops: 0.6, rasp: 0.42, lp0: 400, lpRpm: 150, lpLoad: 1050, pulseMax: 0.0035, whistle: 1.3, whF: 1.0,
		flutter: 0.9, bov: 0.9, gain: 1.15, base: 0.42 },
	pikes: { layout: 'i4', seed: 205, turbo: true, als: 0.9, pops: 0.6, rasp: 0.4, lp0: 400, lpRpm: 150, lpLoad: 1050, pulseMax: 0.0035, whistle: 1.2, whF: 1.05,
		flutter: 0.85, bov: 0.9, gain: 1.15, base: 0.42 },
	// Yamaha CP3 motorcycle triple: short pipes, a bright, ripping note
	crosskart: { layout: 'i3', seed: 9, pipes: [ { len: 0.95, fb: - 0.4, damp: 0.55 } ], res: [ [ 140, 1.5, 0.6 ], [ 320, 2, 0.4 ], [ 800, 2.6, 0.2 ], [ 1900, 3, 0.1 ] ],
		pulseMax: 0.0025, pulseDeg: 40, lp0: 520, lpRpm: 120, lpLoad: 1200, rasp: 0.45, intake: 0.5, intakeF: 800, pops: 0.3, gain: 0.95 },
	fiesta: { layout: 'i4', seed: 2017, turbo: true, als: 0.8, pops: 0.55, rasp: 0.45, lp0: 420, lpRpm: 160, lpLoad: 1100, pulseMax: 0.003, whistle: 1.1, whF: 1.45,
		flutter: 0.85, bov: 0.8, gain: 1.15, base: 0.42, idleVol: 0.38 }
};

// the full settings for a car (a car without its own voice: a plain four, turbo if the car has one)
export function voiceFor( id, spec = {} ) {

	const v = VOICES[ id ] || { layout: 'i4', turbo: !! spec.turbo };
	const out = { ...BASE, ...LAYOUT[ v.layout || 'i4' ], ...v };
	if ( out.turbo && v.muffle === undefined ) out.muffle = 200;
	return out;

}
