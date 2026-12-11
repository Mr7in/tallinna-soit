import * as THREE from 'three';

// The car's state, the cars' factory data, the driver aids and the collision with buildings, trees and walls.
// What moves the car is drive.js (the driving model: tyres, driveline and steering) on the Jolt body of jolt-vehicle.js.
// Local frame: +Z forward, +Y up, +X left. Origin = centre of mass.
const V3 = THREE.Vector3;
export const IDLE = 850; // engine idle, rpm

// three real cars (factory data; curve = full-load torque in Nm against rpm, turbo curves at full boost):
//   rally   - Subaru Impreza 22B STi (1998): EJ22G 2.2 flat-4 turbo, 280 PS @ 6000, 363 Nm @ 3200, 1270 kg, AWD (DCCD centre diff, ~36:64 front:rear),
//             5MT, wheelbase 2520 mm, track 1480/1500 mm, 0-100 km/h ~4.7 s
//   touring - Volvo 850 T-5R estate (1995): B5234T5 2.3 five-cylinder turbo, 240 PS @ 5600, 330 Nm @ 2100 (overboost),
//             1451 kg, FWD, 5MT, wheelbase 2664 mm, track 1470/1460 mm, 0-100 km/h 6.9 s
//   coupe   - BMW M3 E30 (1986): S14 2.3 four, 195 PS @ 6750, 230 Nm @ 4750, 1200 kg, RWD with limited-slip, Getrag 265
//             dog-leg 5MT, wheelbase 2565 mm, track 1412/1424 mm, 0-100 km/h 6.7 s, 7250 rpm redline
//   sierra  - Ford Sierra RS500 Cosworth (1987): YB 2.0 four turbo, 224 PS @ 6000, 278 Nm @ 4500, 1220 kg, RWD with
//             viscous limited-slip, Borg-Warner T5 5MT, wheelbase 2609 mm, track 1450/1470 mm, 0-100 km/h 6.2 s
//   porsche - Porsche 911 Turbo (930, 1975): 3.0 flat-six turbo, 260 PS @ 5500, 343 Nm @ 4000, 1140 kg, rear engine,
//             RWD, 4-speed 930/30, wheelbase 2272 mm, track 1432/1501 mm, 0-100 km/h 5.5 s
//   evo     - Mitsubishi Lancer Evolution VI Tommi Makinen Edition (1999/2000): 4G63T 2.0 four turbo, 280 PS @ 6500,
//             373 Nm @ 3000, 1360 kg (GSR), AWD (viscous centre diff 50:50, AYC rear), 5MT 2.785/1.950/1.407/1.031/0.761,
//             final 4.529, wheelbase 2510 mm, track 1495/1490 mm (TME, lowered), 225/45 R17, 0-100 km/h 4.4..5.0 s
//   zx      - Nissan 300ZX / Fairlady Z Twin Turbo (Z32, 1989): VG30DETT 3.0 V6 twin turbo, 280 PS @ 6400, 388 Nm @ 3600,
//             RWD with viscous LSD, 5MT RS5R30A 3.214/1.925/1.302/1.000/0.752, R230 final 3.692, 2-seater (the model):
//             wheelbase 2450 mm, ~1510 kg, track 1495/1535 mm, 225/50 R16 (245/45 rear), 0-60 mph 5.0..5.5 s
// axle = distance of the front / rear axle from the centre of mass (front-heavy cars sit closer to the front axle)
export const CAR_SPECS = [
	{ id: 'rally', name: 'Subaru Impreza 22B', drive: 'awd', split: 0.36, mass: 1270, axle: [ 1.06, - 1.46 ], track: 0.753, r: 0.3, turbo: true, redline: 7900, limit: 8100, final: 4.444, gears: [ 3.083, 2.062, 1.545, 1.151, 0.825 ],
		curve: [ [ 800, 140 ], [ 2000, 230 ], [ 2800, 330 ], [ 3200, 363 ], [ 4500, 360 ], [ 6000, 328 ], [ 7000, 285 ], [ 8100, 215 ] ], hp: 280, grip: 1.04, lsd: 0.5, cda: 0.4, arb: [ 15000, 17000 ], arc: { aGrip: 17, aDrift: 11.5, b0: 20, b1: 14, power: 1.2, powerDrift: 0 } },
	{ id: 'touring', name: 'Volvo 850 T-5R', drive: 'fwd', split: 1, mass: 1451, axle: [ 1.02, - 1.64 ], track: 0.735, r: 0.299, turbo: true, redline: 6500, limit: 6700, final: 4.0, gears: [ 3.07, 1.77, 1.19, 0.87, 0.7 ],
		curve: [ [ 800, 160 ], [ 1500, 250 ], [ 2100, 330 ], [ 4000, 330 ], [ 5000, 320 ], [ 5600, 307 ], [ 6200, 275 ], [ 6700, 235 ] ], hp: 240, grip: 0.98, lsd: 0, cda: 0.43, arb: [ 16000, 20000 ], arc: { aGrip: 16.2, aDrift: 10.5, b0: 19, b1: 13, power: 1.32, powerDrift: 0 } },
	{ id: 'coupe', name: 'BMW M3 E30', drive: 'rwd', split: 0, mass: 1200, axle: [ 1.26, - 1.31 ], track: 0.718, r: 0.303, turbo: false, redline: 7250, limit: 7400, final: 3.25, gears: [ 3.72, 2.4, 1.77, 1.26, 1.0 ],
		curve: [ [ 800, 130 ], [ 2500, 185 ], [ 3500, 205 ], [ 4750, 230 ], [ 6000, 218 ], [ 6750, 202 ], [ 7400, 175 ] ], hp: 195, grip: 1.0, lsd: 0.25, cda: 0.38, arb: [ 14000, 17000 ], arc: { aGrip: 16.6, aDrift: 10.5, b0: 25, b1: 20, power: 1.42, powerDrift: 1 } },
	{ id: 'sierra', name: 'Ford Sierra RS500', drive: 'rwd', split: 0, mass: 1220, axle: [ 1.17, - 1.44 ], track: 0.73, r: 0.302, turbo: true, redline: 6500, limit: 6800, final: 3.64, gears: [ 2.95, 1.94, 1.34, 1.0, 0.8 ],
		curve: [ [ 800, 120 ], [ 2000, 170 ], [ 3000, 240 ], [ 4500, 278 ], [ 5500, 270 ], [ 6000, 262 ], [ 6800, 220 ] ], hp: 224, grip: 0.99, lsd: 0.4, cda: 0.4, arb: [ 14000, 19000 ], arc: { aGrip: 16.4, aDrift: 10.5, b0: 24, b1: 19, power: 1.4, powerDrift: 1 } },
	{ id: 'porsche', name: 'Porsche 911 Turbo', drive: 'rwd', split: 0, mass: 1140, axle: [ 1.41, - 0.86 ], track: 0.72, r: 0.317, turbo: true, redline: 6800, limit: 7000, final: 4.222, gears: [ 2.25, 1.304, 0.893, 0.656 ],
		curve: [ [ 800, 130 ], [ 2500, 200 ], [ 3200, 290 ], [ 4000, 343 ], [ 5000, 335 ], [ 5500, 332 ], [ 6200, 300 ], [ 7000, 255 ] ], hp: 260, grip: 1.03, lsd: 0.3, cda: 0.39, arb: [ 20000, 12000 ], arc: { aGrip: 17, aDrift: 10.5, b0: 25, b1: 20, power: 1.8, powerDrift: 1 } },
	{ id: 'evo', name: 'Lancer Evo VI TME', drive: 'awd', split: 0.42, mass: 1360, axle: [ 1.03, - 1.48 ], track: 0.75, r: 0.317, turbo: true, redline: 7000, limit: 7500, final: 4.529, gears: [ 2.785, 1.95, 1.407, 1.031, 0.761 ],
		curve: [ [ 800, 140 ], [ 2000, 245 ], [ 2600, 340 ], [ 3000, 373 ], [ 4500, 365 ], [ 5500, 340 ], [ 6500, 303 ], [ 7000, 278 ], [ 7500, 235 ] ], hp: 280, grip: 1.05, lsd: 0.5, cda: 0.41, arb: [ 15000, 18500 ], arc: { aGrip: 17, aDrift: 11.5, b0: 20, b1: 14, power: 1.5, powerDrift: 0 } },
	{ id: 'zx', name: 'Nissan 300ZX Twin Turbo', drive: 'rwd', split: 0, mass: 1510, axle: [ 1.08, - 1.37 ], track: 0.757, r: 0.316, turbo: true, redline: 7000, limit: 7200, final: 3.692, gears: [ 3.214, 1.925, 1.302, 1.0, 0.752 ],
		curve: [ [ 800, 150 ], [ 2000, 270 ], [ 3000, 365 ], [ 3600, 388 ], [ 4500, 380 ], [ 5500, 352 ], [ 6400, 308 ], [ 7200, 250 ] ], hp: 280, grip: 1.0, lsd: 0.35, cda: 0.4, arb: [ 18000, 15000 ], arc: { aGrip: 16.6, aDrift: 10.5, b0: 25, b1: 20, power: 1.45, powerDrift: 1 } },
	// unlocked with Tallinn badges (src/badges.js): 25, 50, 75 and 100 found. Liveries as the models came, no repaint.
	// Toyota Celica GT-Four ST185, Carlos Sainz's 1992 Castrol WRC car: 2.0 turbo 3S-GTE on a 38 mm restrictor
	{ id: 'celica', name: 'Toyota Celica GT-Four WRC', drive: 'awd', split: 0.5, mass: 1240, axle: [ 1.06, - 1.465 ], track: 0.75, r: 0.31, turbo: true, redline: 7000, limit: 7300, final: 4.285, gears: [ 3.166, 1.904, 1.392, 1.064, 0.82 ],
		curve: [ [ 800, 150 ], [ 2000, 260 ], [ 2800, 370 ], [ 4000, 400 ], [ 5000, 380 ], [ 6000, 345 ], [ 6800, 300 ], [ 7300, 255 ] ], hp: 299, grip: 1.07, lsd: 0.55, cda: 0.42, arb: [ 15000, 17500 ], arc: { aGrip: 17.4, aDrift: 12, b0: 20, b1: 14, power: 1.5, powerDrift: 0 } },
	// Brian's Skyline GT-R R34 (2 Fast 2 Furious): RB26DETT twin turbo, ATTESA E-TS (rear-biased AWD), Getrag six-speed
	{ id: 'r34', name: 'Nissan Skyline GT-R R34', drive: 'awd', split: 0.3, mass: 1560, axle: [ 1.2, - 1.465 ], track: 0.78, r: 0.33, turbo: true, redline: 8000, limit: 8200, final: 3.545, gears: [ 3.827, 2.36, 1.685, 1.312, 1.0, 0.793 ],
		curve: [ [ 800, 150 ], [ 2000, 250 ], [ 3000, 360 ], [ 4400, 420 ], [ 5500, 410 ], [ 6500, 380 ], [ 7500, 330 ], [ 8200, 280 ] ], hp: 330, grip: 1.06, lsd: 0.5, cda: 0.41, arb: [ 17000, 17000 ], arc: { aGrip: 17.2, aDrift: 11.5, b0: 20, b1: 14, power: 1.5, powerDrift: 0 } },
	// Toyota GR Yaris Rally1 (2023 WRC): 1.6 turbo plus the 100 kW hybrid boost, five-speed sequential
	{ id: 'gryaris', name: 'Toyota GR Yaris Rally1', drive: 'awd', split: 0.42, mass: 1260, axle: [ 1.08, - 1.46 ], track: 0.8, r: 0.33, turbo: true, redline: 8000, limit: 8500, final: 4.6, gears: [ 2.8, 2.0, 1.55, 1.25, 1.03 ],
		curve: [ [ 800, 200 ], [ 2000, 380 ], [ 3000, 520 ], [ 4500, 560 ], [ 5500, 540 ], [ 6500, 500 ], [ 7500, 440 ], [ 8500, 360 ] ], hp: 500, grip: 1.08, lsd: 0.5, cda: 0.46, arb: [ 15000, 18500 ], arc: { aGrip: 17, aDrift: 11.5, b0: 20, b1: 14, power: 1.25, powerDrift: 0 } },
	// Liberty Walk F40: 2.9 twin-turbo V8 F120A, rear drive, five-speed (shorter final drive than the factory 2.7)
	{ id: 'f40', name: 'Ferrari F40 LB-Works', drive: 'rwd', split: 0, mass: 1250, axle: [ 1.42, - 1.03 ], track: 0.8, r: 0.33, turbo: true, redline: 7750, limit: 8000, final: 3.4, gears: [ 2.769, 1.722, 1.227, 0.963, 0.794 ],
		curve: [ [ 800, 180 ], [ 2000, 300 ], [ 3000, 450 ], [ 4000, 577 ], [ 5500, 560 ], [ 6500, 520 ], [ 7250, 470 ], [ 8000, 400 ] ], hp: 478, grip: 1.12, lsd: 0.4, cda: 0.36, arb: [ 22000, 13000 ], arc: { aGrip: 17.4, aDrift: 10.5, b0: 25, b1: 20, power: 1.3, powerDrift: 1 } },
	// ---- opened with XP levels (src/badges.js XP_UNLOCKS). Factory figures; game power and grip as the other cars ----
	// VW Golf GTI 16V (Mk2, 1992): 1.8 16V KR, 136 hp, close-ratio five-speed
	{ id: 'golf2', name: 'VW Golf GTI 16V Mk2', drive: 'fwd', split: 1, mass: 960, axle: [ 0.94, - 1.535 ], track: 0.714, r: 0.29, turbo: false, redline: 7000, limit: 7200, final: 3.67, gears: [ 3.45, 2.12, 1.44, 1.13, 0.91 ],
		curve: [ [ 800, 110 ], [ 2500, 145 ], [ 3500, 155 ], [ 4600, 168 ], [ 5500, 163 ], [ 6300, 152 ], [ 7200, 125 ] ], hp: 136, grip: 0.97, lsd: 0, cda: 0.39, arb: [ 15000, 18000 ], arc: { aGrip: 16, aDrift: 10.5, b0: 19, b1: 13, power: 1.3, powerDrift: 0 } },
	// BMW M3 E36 (1993): S50B30 3.0 straight six, 286 hp
	{ id: 'm3e36', name: 'BMW M3 E36', drive: 'rwd', split: 0, mass: 1460, axle: [ 1.355, - 1.355 ], track: 0.714, r: 0.312, turbo: false, redline: 7000, limit: 7280, final: 3.15, gears: [ 4.2, 2.49, 1.66, 1.24, 1.0 ],
		curve: [ [ 800, 210 ], [ 2500, 280 ], [ 3600, 320 ], [ 4500, 316 ], [ 5500, 300 ], [ 6200, 292 ], [ 7280, 250 ] ], hp: 286, grip: 1.01, lsd: 0.25, cda: 0.37, arb: [ 16000, 17000 ], arc: { aGrip: 16.8, aDrift: 10.5, b0: 25, b1: 20, power: 1.4, powerDrift: 1 } },
	// Mercedes-Benz 190E 2.5-16 Evolution II (1990): Cosworth-headed 2.5 16V, 235 hp, dog-leg Getrag five-speed
	{ id: 'evo190', name: 'Mercedes 190E 2.5-16 Evo II', drive: 'rwd', split: 0, mass: 1340, axle: [ 1.28, - 1.385 ], track: 0.723, r: 0.318, turbo: false, redline: 7700, limit: 7800, final: 3.27, gears: [ 3.86, 2.18, 1.38, 1.0, 0.8 ],
		curve: [ [ 800, 150 ], [ 2500, 200 ], [ 4000, 232 ], [ 5000, 245 ], [ 6000, 240 ], [ 7200, 229 ], [ 7800, 205 ] ], hp: 235, grip: 1.0, lsd: 0.4, cda: 0.36, arb: [ 15000, 17500 ], arc: { aGrip: 16.6, aDrift: 10.5, b0: 25, b1: 20, power: 1.42, powerDrift: 1 } },
	// Audi RS2 Avant (1995): 2.2 20V five-cylinder turbo built with Porsche, 315 hp, Torsen quattro, six-speed
	{ id: 'rs2', name: 'Audi RS2 Avant', drive: 'awd', split: 0.42, mass: 1510, axle: [ 1.07, - 1.53 ], track: 0.725, r: 0.31, turbo: true, redline: 6800, limit: 7000, final: 4.11, gears: [ 3.5, 2.11, 1.43, 1.03, 0.84, 0.68 ],
		curve: [ [ 800, 160 ], [ 2000, 300 ], [ 3000, 410 ], [ 4500, 405 ], [ 5500, 385 ], [ 6500, 340 ], [ 7000, 300 ] ], hp: 315, grip: 1.03, lsd: 0.45, cda: 0.42, arb: [ 16000, 17000 ], arc: { aGrip: 16.8, aDrift: 11.5, b0: 20, b1: 14, power: 1.35, powerDrift: 0 } },
	// BMW M5 E39 (2003): S62 4.9 V8, 400 hp, six-speed
	{ id: 'm5e39', name: 'BMW M5 E39', drive: 'rwd', split: 0, mass: 1795, axle: [ 1.39, - 1.44 ], track: 0.76, r: 0.325, turbo: false, redline: 7000, limit: 7200, final: 3.15, gears: [ 4.23, 2.53, 1.67, 1.23, 1.0, 0.83 ],
		curve: [ [ 800, 300 ], [ 2500, 430 ], [ 3800, 500 ], [ 5000, 480 ], [ 6000, 460 ], [ 6600, 432 ], [ 7200, 380 ] ], hp: 400, grip: 1.02, lsd: 0.25, cda: 0.42, arb: [ 18000, 18000 ], arc: { aGrip: 16.8, aDrift: 10.5, b0: 25, b1: 20, power: 2.0, powerDrift: 1 } },
	// Toyota Supra RZ (A80, 1998): 2JZ-GTE 3.0 twin turbo, 326 hp (JDM figure 280), Getrag six-speed
	{ id: 'supra', name: 'Toyota Supra MK4 Turbo', drive: 'rwd', split: 0, mass: 1570, axle: [ 1.2, - 1.35 ], track: 0.76, r: 0.32, turbo: true, redline: 6800, limit: 7000, final: 3.27, gears: [ 3.83, 2.36, 1.69, 1.31, 1.0, 0.79 ],
		curve: [ [ 800, 200 ], [ 2000, 330 ], [ 3000, 420 ], [ 4000, 441 ], [ 5000, 430 ], [ 5600, 410 ], [ 6400, 360 ], [ 7000, 310 ] ], hp: 326, grip: 1.02, lsd: 0.35, cda: 0.38, arb: [ 18000, 16000 ], arc: { aGrip: 16.8, aDrift: 10.5, b0: 25, b1: 20, power: 1.75, powerDrift: 1 } },
	// Lancia Delta HF Integrale Group A (Martini, 1992): 2.0 turbo on a restrictor, about 295 hp, five-speed (road-car weight)
	{ id: 'delta', name: 'Lancia Delta HF Integrale', drive: 'awd', split: 0.42, mass: 1360, axle: [ 1.0, - 1.48 ], track: 0.75, r: 0.315, turbo: true, redline: 7000, limit: 7400, final: 4.4, gears: [ 2.9, 2.05, 1.55, 1.2, 0.98 ],
		curve: [ [ 800, 150 ], [ 2000, 300 ], [ 3000, 400 ], [ 4000, 420 ], [ 5000, 400 ], [ 6000, 360 ], [ 7000, 300 ], [ 7400, 260 ] ], hp: 295, grip: 1.06, lsd: 0.55, cda: 0.42, arb: [ 15000, 17000 ], arc: { aGrip: 17.2, aDrift: 12, b0: 20, b1: 14, power: 1.45, powerDrift: 0 } },
	// Audi Sport Quattro S1 E2 (1986 Group B): 2.1 five-cylinder turbo, about 470 hp, wings and all
	{ id: 'quattro', name: 'Audi Sport Quattro S1 E2', drive: 'awd', split: 0.36, mass: 1090, axle: [ 1.11, - 1.114 ], track: 0.75, r: 0.318, turbo: true, redline: 8000, limit: 8500, final: 4.6, gears: [ 3.0, 2.1, 1.6, 1.25, 1.0 ],
		curve: [ [ 800, 180 ], [ 2500, 330 ], [ 4000, 450 ], [ 5000, 480 ], [ 6500, 470 ], [ 7500, 430 ], [ 8500, 360 ] ], hp: 470, grip: 1.0, lsd: 0.45, cda: 0.46, arb: [ 15000, 17000 ], arc: { aGrip: 17.2, aDrift: 12, b0: 20, b1: 14, power: 1.3, powerDrift: 0 } },
	// Peugeot 205 T16 Pikes Peak (1988, Vatanen's car): 1.9 turbo, mid engine, about 600 hp
	{ id: 'pikes', name: 'Peugeot 205 T16 Pikes Peak', drive: 'awd', split: 0.35, mass: 1000, axle: [ 1.4, - 1.14 ], track: 0.75, r: 0.319, turbo: true, redline: 7500, limit: 8000, final: 4.4, gears: [ 2.8, 1.9, 1.45, 1.15, 0.95 ],
		curve: [ [ 800, 200 ], [ 2500, 400 ], [ 4000, 580 ], [ 5000, 600 ], [ 6000, 580 ], [ 7000, 520 ], [ 8000, 430 ] ], hp: 600, grip: 1.1, lsd: 0.6, cda: 0.5, arb: [ 17000, 15000 ], arc: { aGrip: 17.4, aDrift: 12, b0: 20, b1: 14, power: 1.05, powerDrift: 0 } },
	// Plymouth Hemi 'Cuda (1971): 426 Hemi, 7.0 l cross-plane V8 with hemispherical chambers, two Carter AFB four-barrels,
	// 425 hp gross at 5000, 490 lb-ft (664 Nm) at 4000. A833 four-speed (2.44 / 1.77 / 1.34 / 1.00), Dana 60 axle with
	// Sure-Grip on 3.54, F60-15 Polyglas tyres, 1720 kg with the driver, ~57 % on the nose. 0-100 about 5.8 s.
	// `wheelie`: on full throttle off the line the nose lifts (drive.js), as the drag-strip Hemi cars did.
	{ id: 'cuda', name: 'Plymouth Hemi ’Cuda', drive: 'rwd', split: 0, mass: 1720, axle: [ 1.18, - 1.563 ], track: 0.766, r: 0.357, turbo: false, redline: 6000, limit: 6300, final: 3.54, gears: [ 2.44, 1.77, 1.34, 1.0 ],
		curve: [ [ 800, 430 ], [ 2000, 580 ], [ 3000, 640 ], [ 4000, 664 ], [ 5000, 605 ], [ 5600, 545 ], [ 6300, 460 ] ], hp: 425, grip: 0.88, lsd: 0.5, cda: 0.52, arb: [ 15000, 7000 ], wheelie: 1, arc: { aGrip: 16.2, aDrift: 10.5, b0: 25, b1: 20, power: 1.3, powerDrift: 1 } },
	// The secret car (Martin, 11 Dec 2026): the 1989 film Batmobile. Underneath it was a stretched Chevrolet Impala chassis
	// with a Chevy small-block V8 (350, about 380 hp with the hot cam the stunt cars ran) and a three-speed automatic
	// (TH400: 2.48 / 1.48 / 1.00) on a 3.08 axle. 6.6 m long, about 1 800 kg (glass-fibre body), 52 % on the nose, Mickey Thompson
	// tyres. Hidden: not in the garage until a player finds it parked on the map (src/secret.js).
	{ id: 'batmobile', name: 'Batmobile (1989)', drive: 'rwd', split: 0, mass: 1800, axle: [ 1.865, - 2.02 ], track: 0.895, r: 0.43, turbo: false, redline: 5800, limit: 6100, final: 3.08, gears: [ 2.48, 1.48, 1.0 ],
		curve: [ [ 800, 400 ], [ 2000, 500 ], [ 3000, 545 ], [ 3600, 560 ], [ 4500, 530 ], [ 5200, 480 ], [ 6100, 400 ] ], hp: 380, grip: 0.95, lsd: 0.5, cda: 0.58, arb: [ 16000, 9000 ], arc: { aGrip: 16.4, aDrift: 10.5, b0: 25, b1: 20, power: 1.3, powerDrift: 1 } },
	// Ford Fiesta WRC (M-Sport, 2017 to 2019): 1.6 turbo on a 36 mm restrictor, 380 hp, six-speed sequential.
	// Ott Tänak won his first world championship rallies in one (Sardinia and Germany 2017).
	{ id: 'fiesta', name: 'Ford Fiesta WRC (Tänak)', drive: 'awd', split: 0.42, mass: 1190, axle: [ 1.05, - 1.44 ], track: 0.8, r: 0.318, turbo: true, redline: 8000, limit: 8500, final: 4.6, gears: [ 2.8, 2.05, 1.6, 1.32, 1.12, 0.96 ],
		curve: [ [ 800, 200 ], [ 2000, 350 ], [ 3000, 440 ], [ 4500, 450 ], [ 5500, 440 ], [ 6500, 410 ], [ 7500, 360 ], [ 8500, 300 ] ], hp: 380, grip: 1.08, lsd: 0.55, cda: 0.47, arb: [ 15000, 18500 ], arc: { aGrip: 17.2, aDrift: 11.5, b0: 20, b1: 14, power: 1.25, powerDrift: 0 } },
];
// The driver aids, each one separate (the handling itself is drive.js):
//   abs    - the brakes never lock
//   tc     - traction control: the driven wheels never spin up far past peak
//   esc    - stability: 0 off, 1 sport (lets you slide, stops a spin), 2 full (keeps the car straight-ish)
//   steer  - steering aid: 0 off, 1 / 2 the wheels stay closer to what the front tyres can use
//   brake  - braking aid: less rear brake while steering, so braking into a corner does not turn the car
//   box    - gearbox: 'auto', 'semi' (you shift up and down, reverse and stall-saving downshifts are automatic), 'manual'
// grip by what the tyre stands on: grass (off the roads, very slippery), asphalt, paving, gravel road, setts,
// sand or bare earth road, a grass track, hard ground off the roads (yards, bare earth)
export const GRIP = [ 0.44, 1.0, 0.93, 0.68, 0.86, 0.58, 0.44, 0.8 ];
// loose ground also drags on the wheels (share of the wheel load): sand most, then grass and gravel
export const DRAG = [ 0.04, 0, 0, 0.035, 0, 0.09, 0.04, 0.012 ];
export const ASSIST_PRESETS = {
	easy: { abs: true, tc: true, esc: 2, steer: 2, brake: true, box: 'auto' },
	medium: { abs: true, tc: true, esc: 1, steer: 1, brake: false, box: 'auto' },
	pro: { abs: false, tc: false, esc: 0, steer: 0, brake: false, box: 'auto' },
};
// what every player starts with (Martin, 6 Dec 2026, late): ABS on, every other aid off, automatic box (with the arcade model)
export const DEFAULT_AID = { abs: true, tc: false, esc: 0, steer: 0, brake: false, box: 'auto' };
export const presetOf = a => Object.keys( ASSIST_PRESETS ).find( k => [ 'abs', 'tc', 'esc', 'steer', 'brake', 'box' ].every( f => ASSIST_PRESETS[ k ][ f ] === a[ f ] ) ) || 'custom';
const clamp = ( v, a, b ) => Math.max( a, Math.min( b, v ) );
// a wall or parapet pushes the car sideways, never up into the air: a hit low on its edge gets a normal that is at
// most a little upward (floors and roofs, n.y >= 0.9, stay as they are)
function wallNormal( n ) {

	if ( n.y >= 0.9 ) return n;
	const h = Math.hypot( n.x, n.z );
	if ( h < 1e-6 ) return n.set( 1, 0, 0 );
	const y = Math.min( n.y, 0.2 ), k = Math.sqrt( 1 - y * y ) / h;
	return n.set( n.x * k, y, n.z * k );

}
export class Vehicle {

	constructor( world ) {

		this.world = world;
		this.mass = 1380;
		const w = 1.74, h = 1.25, l = 4.4, k = 1.1;
		this.inertia = new V3();
		this.pos = new V3();
		this.quat = new THREE.Quaternion();
		this.vel = new V3();
		this.angVel = new V3();
		this.radius = 0.32;
		this.rest = 0.3;
		this.spring = 33000;
		this.wheels = [ [ 0.76, 1.28 ], [ - 0.76, 1.28 ], [ 0.77, - 1.27 ], [ - 0.77, - 1.27 ] ].map( ( [ x, z ], i ) => ( {
			local: new V3( x, - 0.05, z ), front: i < 2, left: x > 0,
			comp: 0, omega: 0, kappa: 0, steer: 0, contact: false, Fz: 0, slide: 0, spin: 0, len: this.rest,
		} ) );
		this.steer = 0;
		this.rpm = IDLE;
		this.gear = 1;
		this.assist = { ...ASSIST_PRESETS.medium };
		this.model = 'arcade'; // driving model: 'arcade' or 'drive' (drive.js)
		this.shiftT = 0;
		this.throttle = 0;
		this.spheres = [ [ 0.6, 0, 1.6 ], [ - 0.6, 0, 1.6 ], [ 0.6, 0, - 1.65 ], [ - 0.6, 0, - 1.65 ], [ 0.62, 0.05, 0 ], [ - 0.62, 0.05, 0 ], [ 0, 0.55, - 0.25 ] ].map( a => new V3( ...a ) );
		this.impact = 0;
		this.drift = 0; this.driftDir = 0; this.slide = 0; this.slideRate = 0; this.acc = 0; this.vpos = new V3(); this.sub = 0;
		this.handT = 0; this.clutch = 1; this.slipT = 0; this.dumpT = 0; this.escCut = 1; this.uCut = 1; this.aids = { abs: 0, tc: 0, esc: 0 }; // aids: how hard each one works right now (for the HUD)
		this.setSpec( CAR_SPECS[ 0 ] );
		this.boost = 0;
		// sim = the simulation (jolt-vehicle.js JoltSim, set when Jolt has loaded); tune = the player's setup changes per car (carsetup.js)
		this.sim = null; this.tune = {};
		this.events = [];
		this.popT = 0;
		this._t = { up: new V3(), fwd: new V3(), left: new V3(), F: new V3(), T: new V3(), a: new V3(), b: new V3(), c: new V3(), d: new V3(), e: new V3(), q: new THREE.Quaternion() };

	}

	setSpec( spec ) {

		this.spec = spec;
		this.mass = spec.mass;
		this.radius = spec.r || 0.32;
		this.redline = spec.redline;
		this.limit = spec.limit;
		const w = 1.78, h = 1.25, l = spec.axle[ 0 ] - spec.axle[ 1 ] + 1.8, k = 1.1;
		this.inertia.set( this.mass / 12 * ( h * h + l * l ) * k, this.mass / 12 * ( w * w + l * l ) * k, this.mass / 12 * ( w * w + h * h ) * k );
		this.wheels.forEach( ( wh, i ) => wh.local.set( ( i % 2 ? - 1 : 1 ) * spec.track, - 0.05, spec.axle[ i < 2 ? 0 : 1 ] ) );
		this.gearSet = { '-1': - 3.3, 0: 0 };
		spec.gears.forEach( ( g, i ) => { this.gearSet[ i + 1 ] = g; } );
		this.boost = 0;

	}

	// yRef: the level to put it on (a car park floor, a deck); by default the street on the terrain
	place( x, z, yaw, yRef ) {

		const y = this.world.ground( x, z, yRef === undefined ? this.world.height( x, z ) + 3 : yRef );
		this.pos.set( x, y + 0.62, z );
		this.quat.setFromAxisAngle( new V3( 0, 1, 0 ), yaw );
		this.vel.set( 0, 0, 0 );
		this.angVel.set( 0, 0, 0 );
		for ( const w of this.wheels ) { w.omega = 0; w.comp = 0; w.kappa = 0; }
		this.drift = 0; this.slide = 0; this.slideRate = 0; this.handT = 0; this.acc = 0; this.vpos.copy( this.pos );
		this.gear = 1;
		if ( this.sim ) this.sim.reset();

	}

	get yaw() {

		const f = new V3( 0, 0, 1 ).applyQuaternion( this.quat );
		return Math.atan2( f.x, f.z );

	}

	get speed() { return this.vel.dot( new V3( 0, 0, 1 ).applyQuaternion( this.quat ) ); }

	get box() { return this.assist.box; }
	get auto() { return this.assist.box === 'auto'; }

	setAssist( a ) {

		const was = this.assist.box;
		this.assist = { ...this.assist, ...a };
		// a gearbox change at a standstill starts in first (the automatic may have left it in reverse)
		if ( this.gear <= 0 && ( this.assist.box !== was || this.assist.box !== 'manual' ) && Math.abs( this.vel.length() ) < 2 ) this.gear = 1;

	}

	shift( d ) {

		if ( this.auto ) return;
		const g = Math.max( - 1, Math.min( this.spec.gears.length, this.gear + d ) );
		if ( g !== this.gear ) { this.gear = g; this.shiftT = 0.12; this.events.push( [ 'shift', 1 ] ); }

	}

	setAuto( on ) { this.setAssist( { box: on === true ? 'auto' : on === false ? 'manual' : on } ); }

	// The car is driven by the driving model (drive.js, on the Jolt body and suspension of jolt-vehicle.js): `sim` is
	// set once Jolt's WASM has loaded. Until then the car stands where it was placed.
	update( dt, input ) {

		if ( this.sim ) this.sim.update( dt, input );
		else this.vpos.copy( this.pos );

	}

	// body spheres vs buildings and terrain
	collide() {

		const world = this.world;
		const cp = new V3();
		for ( const s of this.spheres ) {

			const c = s.clone().applyQuaternion( this.quat ).add( this.pos );
			// buildings
			const hit = world.closest( c, 0.62, cp );
			if ( hit && hit.distance > 1e-4 ) {

				const n = c.clone().sub( cp ).divideScalar( hit.distance );
				// a building is a wall: a hit low on its edge must not throw the car up into the air
				wallNormal( n );
				this._kind = 'wall';
				this.resolve( c, n, 0.62 - hit.distance, 0.08, 0.06, true );

			}

			// bridge parapets and tunnel walls
			if ( world.barrier ) { const pen = world.barrier( c, cp ); if ( pen > 0 ) { const n = wallNormal( cp.clone() ); this._kind = 'rail'; this.resolve( c, n, pen, 0.08, 0.06, true ); } }
			// crash barriers that give (src/guardrail.js): the hit dents the beam and takes speed off; then it is a smooth wall
			if ( world.railHit ) { const pen = world.railHit( c, cp, this.vel ); if ( pen > 0 ) { const n = new V3( c.x - cp.x, 0, c.z - cp.z ); const l = n.length(); if ( l > 1e-4 ) { n.divideScalar( l ); this._kind = 'rail'; this.resolve( c, n, pen, 0.03, 0.1, true ); } } }

			// trees: big enough hit knocks them over, otherwise they act like a post
			for ( const tr of this.trees || [] ) {

				if ( c.y > tr.y + tr.h || c.y < tr.y - 1 ) continue;
				const dx = c.x - tr.x, dz = c.z - tr.z, d = Math.hypot( dx, dz ), min = 0.6 + tr.r;
				if ( d >= min || d < 1e-4 ) continue;
				const n = new V3( dx / d, 0, dz / d );
				const vn = this.vel.dot( n );
				// what was hit, for the sound: a tree, a parked car, a bus shelter (glass), a bench or fence (wood), a trackside board (plastic), else a metal pole
				this._kind = tr.c !== undefined ? 'tree' : tr.solid ? 'car' : tr.type === 3 ? 'glass' : tr.type === 5 || ( tr.type >= 7 && tr.type <= 11 ) ? 'wood' : tr.type === - 1 || tr.type === 6 ? 'plastic' : 'metal';
				if ( ! tr.solid && ( - vn > 2.5 + tr.h * 0.25 || tr.r < 0.27 && - vn > 1.5 ) ) { // parked cars are solid: they never fall over

					const sp = Math.hypot( this.vel.x, this.vel.z ) || 1;
					world.fellTree( tr, this.vel.x / sp, this.vel.z / sp, sp );
					this.vel.multiplyScalar( 1 - ( tr.loss !== undefined ? tr.loss : tr.r < 0.27 ? 0.03 : 0.2 * Math.min( 1, tr.h / 20 ) ) );
					this.impact = Math.max( this.impact, 0.35 ); this.hitKind = this._kind;

				} else this.resolve( c, n, min - d, 0.2, 0.3 );

			}

			// ground (only when the body itself touches it, e.g. upside down)
			const gy = world.ground( c.x, c.z, c.y );
			if ( c.y - 0.32 < gy ) {

				const n = world.groundNormal( c.x, c.z, c.y, new V3() );
				this._kind = 'ground';
				this.resolve( c, n, ( gy - ( c.y - 0.32 ) ) * n.y, 0.05, 0.6 );

			}

		}

	}

	resolve( point, n, pen, e, fr, wall ) {


		this.pos.addScaledVector( n, Math.min( pen, 0.4 ) );
		const r = point.clone().sub( this.pos );
		// a wall brushed at a shallow angle: push at the centre of mass, so the car slides along it and keeps its nose
		if ( wall ) { const sp = this.vel.length(); if ( sp > 3 && - this.vel.dot( n ) < sp * 0.55 ) r.multiplyScalar( 0.15 ); }
		const v = new V3().crossVectors( this.angVel, r ).add( this.vel );
		const vn = v.dot( n );
		if ( vn >= 0 ) return;
		const qi = this._t.q.copy( this.quat ).invert();
		const invI = x => {

			const l = x.clone().applyQuaternion( qi );
			return l.set( l.x / this.inertia.x, l.y / this.inertia.y, l.z / this.inertia.z ).applyQuaternion( this.quat );

		};

		const rn = new V3().crossVectors( r, n );
		const k = 1 / this.mass + n.dot( new V3().crossVectors( invI( rn ), r ) );
		const j = - ( 1 + e ) * vn / k;
		// friction impulse
		const vt = v.clone().addScaledVector( n, - vn );
		const vtl = vt.length();
		const J = n.clone().multiplyScalar( j );
		if ( vtl > 1e-3 ) J.addScaledVector( vt, - Math.min( fr * j, vtl * this.mass * 0.5 ) / vtl );
		this.vel.addScaledVector( J, 1 / this.mass );
		this.angVel.add( invI( new V3().crossVectors( r, J ) ) );
		if ( - vn > 4 && Math.min( 1, - vn / 15 ) > this.impact ) { this.impact = Math.min( 1, - vn / 15 ); this.hitKind = this._kind || 'wall'; }

	}

}
