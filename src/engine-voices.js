// Engine voices for the synthesised engine (public/engine-worklet.js): how each car's engine is laid out and how its
// exhaust is tuned. Layout gives the firing order, the crank angles and which bank each cylinder blows into; the rest
// is the car's character (all numbers ours, set by ear and checked with scripts/audio/engine-render.mjs).
//
// Keys: order (firing order), fire (crank angles, else even), banks (per cylinder: 0 / 1, two banks = two pipes), delay
// (ms per cylinder: unequal headers), spread (ms: every runner a little different), cylGain, bias (how unlike the
// cylinders are), pipes [ { len m, fb, damp } ], res [ [ Hz, Q, gain ] ] (silencer and body), dry, lp0 / lpRpm / lpLoad
// (how far up the tone reaches: Hz at 0 rpm, per 1000 rpm, at full load), base (a firing's strength at no load),
// pulseDeg / pulseMax / rise (the pulse: blowdown in crank degrees, longest s, rise share), noise, rough, roughIdle,
// floor (rumble between the harmonics), roar / roarF and hiss / hissF / hissTop (the gas flow's noise: mids and top),
// mech (mechanical noise with revs), intake / intakeF (induction noise), intakeTone (the intake's own note: throttle
// bodies), tick (valvetrain), rasp / raspF / raspDrive, overrun (strength of a firing on the overrun), cutAmp / bark
// (limiter), pops (afterfire: how readily it bangs on a lift, on an upshift and on the limiter; the sport exhaust nearly
// doubles it), als (anti-lag runs), bang (their level), bangF (the thump's pitch), crack.
// Turbo: turbo, whistle (the narrow band of air) and whoosh (the rush under it), whF (pitch scale: a big turbo is
// lower), spool (s, the wheel's inertia), chop, muffle (Hz a turbo takes off the top when off boost), bov (level) and
// bovType: 'vta' vents to the air (pssh), 'chirp' a trumpet valve (pssh and a falling whistle), 'flutter' the compressor
// stalls against the shut throttle (stu-tu-tu, flutF = stalls a second at the start), 'soft' recirculates. idleVol, gain.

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
	v8cross: { order: [ 1, 5, 4, 8, 6, 3, 7, 2 ], banks: [ 0, 0, 0, 0, 1, 1, 1, 1 ] },
	// Chrysler cross-plane V8 (426 Hemi): 1-8-4-3-6-5-7-2, odd cylinders on the left bank, even on the right. Each bank's
	// pipe gets L R R L R L L R: two pulses in a row on one side, the American V8 burble
	v8chrysler: { order: [ 1, 8, 4, 3, 6, 5, 7, 2 ], banks: [ 0, 1, 0, 1, 0, 1, 0, 1 ] }
};

const BASE = {
	seed: 7, base: 0.33, rough: 0.06, roughIdle: 0.06, noise: 0.22, bias: 0.24, spread: 0.22, pulseDeg: 46, pulseMax: 0.005, rise: 0.1, jitter: 0.6,
	pipes: [ { len: 2.2, fb: - 0.45, damp: 0.5 } ], res: [ [ 90, 1.4, 0.7 ], [ 200, 2, 0.45 ], [ 450, 2.6, 0.2 ], [ 1100, 3, 0.08 ] ], dry: 0.4,
	lp0: 560, lpRpm: 115, lpLoad: 600, hp: 30, floor: 0.17, roar: 0.55, roarF: 750, hiss: 0.3, hissF: 1500, hissTop: 3800, mech: 0.02,
	intake: 0.25, intakeF: 480, intakeQ: 1.3, intakeTone: 0, tick: 0.02, tickF: 3200,
	rasp: 0.15, raspF: 1000, raspDrive: 5, overrun: 0.45, cutAmp: 0.3, bark: 0.6, pops: 0.1, als: 0, bang: 1, bangF: 150, crack: 0.8,
	turbo: false, whistle: 1, whoosh: 1, whF: 1, spool: 0.3, chop: 0.3, muffle: 0, bov: 1, bovType: 'vta', flutF: 24, idleVol: 0.45, gain: 1, lope: 12
};

const TWO = ( a, b ) => [ { len: a, fb: - 0.45, damp: 0.5 }, { len: b, fb: - 0.45, damp: 0.5 } ];

export const VOICES = {
	// Subaru EJ22 flat-four turbo: lumpy idle, the burble, a turbo that whistles and flutters on a lift
	rally: { layout: 'boxer4', seed: 22, turbo: true, noise: 0.26, rough: 0.07, roughIdle: 0.14, pulseDeg: 52, pipes: [ { len: 2.6, fb: - 0.5, damp: 0.45 } ],
		res: [ [ 68, 1.3, 0.85 ], [ 150, 1.8, 0.55 ], [ 360, 2.4, 0.25 ], [ 900, 3, 0.1 ] ], lp0: 520, lpRpm: 110, lpLoad: 600, intake: 0.3,
		rasp: 0.2, whistle: 1.0, whF: 1.0, spool: 0.3, muffle: 220, bov: 1, bovType: 'flutter', flutF: 26, pops: 0.4, gain: 1.05, lope: 18 },
	// Volvo B5234T five, turbo: the five's warble, a small quick turbo, a vent's sigh
	touring: { layout: 'i5', seed: 850, turbo: true, pipes: [ { len: 2.4, fb: - 0.45, damp: 0.5 } ], rasp: 0.12, whistle: 0.8, whoosh: 1.1, whF: 1.1, spool: 0.25, muffle: 200,
		bov: 0.75, bovType: 'vta', pops: 0.14, intake: 0.22 },
	// BMW S14, four throttle bodies: induction howl, a hard rasp at the top
	coupe: { layout: 'i4', seed: 14, intake: 0.6, intakeF: 620, intakeTone: 0.5, rasp: 0.32, lp0: 380, lpRpm: 150, lpLoad: 900, pulseDeg: 42, pops: 0.3, gain: 0.95 },
	// Cosworth YB: a big turbo (low, loud, slow to come), the wastegate's chatter, pops
	sierra: { layout: 'i4', seed: 500, turbo: true, whistle: 1.3, whoosh: 1.2, whF: 0.8, spool: 0.5, muffle: 260, bov: 1.1, bovType: 'flutter', flutF: 20, pops: 0.55, rasp: 0.2 },
	// 930 flat-six: the turbo muffles it, a long wait for the boost, no blow-off valve: it surges
	porsche: { bias: 0.14, layout: 'flat6', seed: 930, turbo: true, pipes: TWO( 1.8, 1.9 ), base: 0.4, muffle: 400, whistle: 1.0, whF: 0.78, spool: 0.6, bov: 1, bovType: 'flutter', flutF: 18,
		pops: 0.3, res: [ [ 80, 1.4, 0.7 ], [ 230, 2, 0.45 ], [ 520, 2.6, 0.2 ], [ 1300, 3, 0.08 ] ], intake: 0.2 },
	// 4G63: the trumpet blow-off every Evo ends up with
	evo: { layout: 'i4', seed: 63, turbo: true, whistle: 1.0, whF: 1.05, spool: 0.28, muffle: 200, bov: 1, bovType: 'chirp', pops: 0.4, rasp: 0.16 },
	// VG30DETT: an even, deep V6, two small turbos
	zx: { bias: 0.14, layout: 'v6', seed: 300, turbo: true, pipes: TWO( 2.2, 2.3 ), res: [ [ 82, 1.4, 0.8 ], [ 190, 2, 0.5 ], [ 430, 2.6, 0.22 ], [ 1000, 3, 0.08 ] ], whistle: 0.9, whF: 1.2, spool: 0.22,
		muffle: 180, bov: 0.9, bovType: 'vta', rasp: 0.14, pops: 0.3 },
	// works rally cars: anti-lag, a hard bright note
	celica: { layout: 'i4', seed: 185, turbo: true, als: 0.7, pops: 0.6, rasp: 0.36, lp0: 380, lpRpm: 150, lpLoad: 1000, pulseMax: 0.0035, whistle: 1.0, whF: 1.05, spool: 0.2,
		bovType: 'flutter', flutF: 28, bov: 0.9, gain: 1.1, base: 0.4 },
	// RB26DETT: the straight six's smooth howl, twin ceramic turbos, the trumpet valves
	r34: { bias: 0.14, layout: 'i6', seed: 26, turbo: true, whistle: 1.0, whF: 1.15, spool: 0.25, muffle: 180, bov: 1, bovType: 'chirp', rasp: 0.2, pops: 0.35, intake: 0.25 },
	gryaris: { layout: 'i4', seed: 2023, turbo: true, als: 0.85, pops: 0.65, rasp: 0.45, lp0: 420, lpRpm: 160, lpLoad: 1100, pulseMax: 0.003, whistle: 1.0, whF: 1.2, spool: 0.15,
		bovType: 'flutter', flutF: 30, bov: 0.9, gain: 1.15, base: 0.42, idleVol: 0.38 },
	// F120A: a flat-plane V8's scream, two IHI turbos, wastegates that chatter
	f40: { layout: 'v8flat', seed: 40, turbo: true, pipes: TWO( 1.9, 1.95 ), rasp: 0.35, lp0: 360, lpRpm: 140, lpLoad: 950, whistle: 1.2, whF: 1.0, spool: 0.3, muffle: 150,
		bov: 1, bovType: 'flutter', flutF: 22, pops: 0.6, gain: 1.05 },
	golf2: { layout: 'i4', seed: 16, intake: 0.35, intakeTone: 0.2, rasp: 0.1, lp0: 270, lpRpm: 105, gain: 0.85, pops: 0.08 },
	m3e36: { bias: 0.14, layout: 'i6', seed: 50, intake: 0.45, intakeF: 560, intakeTone: 0.35, rasp: 0.2, lp0: 320, lpRpm: 130, pops: 0.22 },
	evo190: { layout: 'i4', seed: 190, intake: 0.45, intakeF: 580, intakeTone: 0.35, rasp: 0.25, lp0: 330, lpRpm: 135, pops: 0.22 },
	rs2: { layout: 'i5', seed: 2, turbo: true, whistle: 1.1, whF: 0.95, spool: 0.4, muffle: 200, bov: 1, bovType: 'vta', rasp: 0.15, pops: 0.22 },
	m5e39: { bias: 0.14, layout: 'v8cross', seed: 62, pipes: TWO( 2.8, 3.05 ), res: [ [ 62, 1.3, 0.85 ], [ 140, 1.8, 0.5 ], [ 330, 2.4, 0.22 ], [ 850, 3, 0.08 ] ],
		rasp: 0.15, intake: 0.35, lp0: 260, lpRpm: 110, pops: 0.14, gain: 1.05, bangF: 110 },
	// 2JZ-GTE on one big turbo: a long spool, a loud trumpet
	supra: { bias: 0.14, layout: 'i6', seed: 80, turbo: true, whistle: 1.3, whoosh: 1.2, whF: 0.85, spool: 0.5, muffle: 220, bov: 1.2, bovType: 'chirp', rasp: 0.18, pops: 0.35 },
	delta: { layout: 'i4', seed: 1992, turbo: true, whistle: 1.0, whF: 1.0, spool: 0.3, muffle: 200, bov: 0.9, bovType: 'flutter', flutF: 26, pops: 0.5, als: 0.25, rasp: 0.22 },
	quattro: { layout: 'i5', seed: 1985, turbo: true, als: 0.9, pops: 0.7, rasp: 0.42, lp0: 400, lpRpm: 150, lpLoad: 1050, pulseMax: 0.0035, whistle: 1.4, whoosh: 1.2, whF: 0.85, spool: 0.35,
		bovType: 'flutter', flutF: 22, bov: 1.1, gain: 1.15, base: 0.42 },
	pikes: { layout: 'i4', seed: 205, turbo: true, als: 0.9, pops: 0.7, rasp: 0.4, lp0: 400, lpRpm: 150, lpLoad: 1050, pulseMax: 0.0035, whistle: 1.3, whoosh: 1.2, whF: 0.9, spool: 0.35,
		bovType: 'flutter', flutF: 24, bov: 1, gain: 1.15, base: 0.42 },
	// 426 Hemi (1971 'Cuda): 7.0 l cross-plane V8, solid-lifter cam with a long overlap (the lumpy idle that hunts), two Carter
	// AFB four-barrels (a deep suck and roar when the secondaries open), cast iron manifolds into two long pipes with
	// turbo mufflers. Low, heavy and loud, a short rev range (6000): bass and burble, no rasp up top; carburettor crackle
	// on a lift, never the bangs of a turbo car
	cuda: { bias: 0.2, layout: 'v8chrysler', seed: 426, pipes: TWO( 3.4, 3.62 ), res: [ [ 48, 1.2, 0.95 ], [ 110, 1.7, 0.6 ], [ 260, 2.3, 0.26 ], [ 700, 3, 0.08 ] ],
		base: 0.4, roughIdle: 0.2, rough: 0.08, lope: 55, pulseDeg: 54, pulseMax: 0.006, floor: 0.24, roar: 0.65, roarF: 620, hiss: 0.22, hissF: 1300,
		lp0: 240, lpRpm: 120, lpLoad: 700, intake: 0.6, intakeF: 380, intakeQ: 1.1, rasp: 0.1, raspF: 800, overrun: 0.55, pops: 0.22, bangF: 95, crack: 0.6,
		idleVol: 0.48, gain: 1.12, mech: 0.03, tick: 0.035, tickF: 2600 },
	// Batmobile (1989): a Chevy small-block 350 under the film body. GM fires it 1-8-4-3-6-5-7-2 with the odd cylinders on
	// the left bank, the same pattern as the Hemi (v8chrysler). Hot street cam (a lope at idle, less than the Hemi's), one
	// four-barrel, short side pipes ending in the tail's nozzle: a harder, higher bark than the 'Cuda, and it bangs on a lift
	batmobile: { bias: 0.18, layout: 'v8chrysler', seed: 1989, pipes: TWO( 2.6, 2.78 ), res: [ [ 58, 1.3, 0.9 ], [ 135, 1.8, 0.55 ], [ 320, 2.3, 0.26 ], [ 820, 3, 0.1 ] ],
		base: 0.42, roughIdle: 0.16, rough: 0.07, lope: 40, pulseDeg: 50, pulseMax: 0.0055, floor: 0.22, roar: 0.7, roarF: 700, hiss: 0.26, hissF: 1500,
		lp0: 260, lpRpm: 135, lpLoad: 760, intake: 0.55, intakeF: 420, intakeQ: 1.1, rasp: 0.16, raspF: 900, overrun: 0.6, pops: 0.45, bangF: 90, crack: 0.75,
		idleVol: 0.5, gain: 1.14, mech: 0.03, tick: 0.03, tickF: 2700 },
	fiesta: { layout: 'i4', seed: 2017, turbo: true, als: 0.8, pops: 0.65, rasp: 0.45, lp0: 420, lpRpm: 160, lpLoad: 1100, pulseMax: 0.003, whistle: 1.0, whF: 1.2, spool: 0.15,
		bovType: 'flutter', flutF: 30, bov: 0.9, gain: 1.15, base: 0.42, idleVol: 0.38 }
};

// the full settings for a car (a car without its own voice: a plain four, turbo if the car has one)
export function voiceFor( id, spec = {} ) {

	const v = VOICES[ id ] || { layout: 'i4', turbo: !! spec.turbo };
	const out = { ...BASE, ...LAYOUT[ v.layout || 'i4' ], ...v };
	if ( out.turbo && v.muffle === undefined ) out.muffle = 200;
	return out;

}
