import * as THREE from 'three';

// Rigid-body car with raycast suspension, slip-based tyres, engine, gearbox and AWD.
// Local frame: +Z forward, +Y up, +X left. Origin = centre of mass.
const V3 = THREE.Vector3;
const G = 9.81;

function engineTorque( TORQUE, rpm ) {

	if ( rpm <= TORQUE[ 0 ][ 0 ] ) return TORQUE[ 0 ][ 1 ];
	for ( let i = 1; i < TORQUE.length; i ++ ) {

		if ( rpm <= TORQUE[ i ][ 0 ] ) {

			const [ r0, t0 ] = TORQUE[ i - 1 ], [ r1, t1 ] = TORQUE[ i ];
			return t0 + ( t1 - t0 ) * ( rpm - r0 ) / ( r1 - r0 );

		}

	}

	return TORQUE[ TORQUE.length - 1 ][ 1 ];

}

export const GEARS = { '-1': - 3.3, 0: 0, 1: 3.45, 2: 2.06, 3: 1.45, 4: 1.09, 5: 0.85, 6: 0.7 };
const FINAL = 4.11;
const KP = 0.1, AP = 0.14, TC = 1.4, TB = 2.07; // tyre: peak slip ratio, peak slip angle, shape
export const IDLE = 850, REDLINE = 7200, LIMIT = 7500;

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
		curve: [ [ 800, 180 ], [ 2000, 300 ], [ 3000, 450 ], [ 4000, 577 ], [ 5500, 560 ], [ 6500, 520 ], [ 7250, 470 ], [ 8000, 400 ] ], hp: 478, grip: 1.12, lsd: 0.4, cda: 0.36, arb: [ 22000, 13000 ], arc: { aGrip: 17.4, aDrift: 10.5, b0: 25, b1: 20, power: 1.0, powerDrift: 1 } },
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
	// Ford Fiesta WRC (M-Sport, 2017 to 2019): 1.6 turbo on a 36 mm restrictor, 380 hp, six-speed sequential.
	// Ott Tänak won his first world championship rallies in one (Sardinia and Germany 2017).
	{ id: 'fiesta', name: 'Ford Fiesta WRC (Tänak)', drive: 'awd', split: 0.42, mass: 1190, axle: [ 1.05, - 1.44 ], track: 0.8, r: 0.318, turbo: true, redline: 8000, limit: 8500, final: 4.6, gears: [ 2.8, 2.05, 1.6, 1.32, 1.12, 0.96 ],
		curve: [ [ 800, 200 ], [ 2000, 350 ], [ 3000, 440 ], [ 4500, 450 ], [ 5500, 440 ], [ 6500, 410 ], [ 7500, 360 ], [ 8500, 300 ] ], hp: 380, grip: 1.08, lsd: 0.55, cda: 0.47, arb: [ 15000, 18500 ], arc: { aGrip: 17.2, aDrift: 11.5, b0: 20, b1: 14, power: 1.25, powerDrift: 0 } },
];
// Handling in the spirit of DiRT 2 / DiRT 3: half arcade, half sim. Every tyre makes its own force from a combined
// slip curve (grip builds to a peak and falls off to ~80 % in a slide, so a slide is alive but catchable), the body
// carries weight forward under braking and back under power, and the drive layout (FWD / RWD / AWD) shows.
// On top of that physics sit the driver aids, each one separate, like in DiRT 3:
//   abs    - the brakes never lock
//   tc     - traction control: the driven wheels never spin up far past peak
//   esc    - stability: 0 off, 1 sport (lets you slide, stops a spin), 2 full (keeps the car straight-ish)
//   steer  - steering aid: 0 off (you counter-steer yourself), 1 partial (automatic counter-steer, you set how hard
//            the front works), 2 full (the stick sets the slide angle in a drift and the car does the rest)
//   brake  - braking aid: stable braking in a corner, eases the throttle when the front washes wide
//   box    - gearbox: 'auto', 'semi' (you shift up and down, reverse and stall-saving downshifts are automatic), 'manual'
const TYRE = { kp: 0.1, ap: 0.14, c: 1.4, b: 2.07, mu: 1.43, ls: 0.15, lsd: 0.5, lsdF: 0.35 };
// grip by what the tyre stands on: grass (off the roads, very slippery), asphalt, paving, gravel road, setts,
// sand or bare earth road, a grass track, hard ground off the roads (yards, bare earth)
export const GRIP = [ 0.44, 1.0, 0.93, 0.68, 0.86, 0.58, 0.44, 0.8 ];
// loose ground also drags on the wheels (share of the wheel load): sand most, then grass and gravel
export const DRAG = [ 0.04, 0, 0, 0.035, 0, 0.09, 0.04, 0.012 ];
// front / rear grip balance by drive layout: rear-drive cars are set up a touch loose, front-drive ones stable
const BAL = { rwd: [ 1.04, 0.95 ], awd: [ 1.02, 0.98 ], fwd: [ 1, 1 ] };
const POWER_STEER = { rwd: 0.55, awd: 0.2, fwd: 0 }; // largest throttle-steer slide angle, rad (~32 / ~11 deg)
const LAT_H = 0.4; // side forces act this high up the real lever (less body roll, no tip-overs)
export const ASSIST_PRESETS = {
	easy: { abs: true, tc: true, esc: 2, steer: 2, brake: true, box: 'auto' },
	medium: { abs: true, tc: true, esc: 1, steer: 1, brake: false, box: 'auto' },
	pro: { abs: false, tc: false, esc: 0, steer: 0, brake: false, box: 'auto' },
};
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
// the tyre curve against normalised slip (1 = peak): a firm build-up, then it falls away to ~70 % in a full slide
const TPK = Math.sin( TYRE.c * Math.atan( TYRE.b ) );
const tyreG = rho => rho <= 1 ? Math.sin( TYRE.c * Math.atan( TYRE.b * rho ) ) / TPK : 1 - 0.17 * ( 1 - Math.exp( - 1.5 * ( rho - 1 ) ) );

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
		this.shiftT = 0;
		this.throttle = 0;
		this.spheres = [ [ 0.6, 0, 1.6 ], [ - 0.6, 0, 1.6 ], [ 0.6, 0, - 1.65 ], [ - 0.6, 0, - 1.65 ], [ 0.62, 0.05, 0 ], [ - 0.62, 0.05, 0 ], [ 0, 0.55, - 0.25 ] ].map( a => new V3( ...a ) );
		this.impact = 0;
		this.drift = 0; this.driftDir = 0; this.slide = 0; this.slideRate = 0; this.acc = 0; this.vpos = new V3(); this.sub = 0;
		this.handT = 0; this.clutch = 1; this.slipT = 0; this.dumpT = 0; this.escCut = 1; this.uCut = 1; this.aids = { abs: 0, tc: 0, esc: 0 }; // aids: how hard each one works right now (for the HUD)
		this.setSpec( CAR_SPECS[ 0 ] );
		this.boost = 0;
		// which physics drives the car: 'classic' (this file) or 'jolt' (jolt-vehicle.js, a full simulation that writes
		// the same fields); tune = the player's setup changes per car (carsetup.js), used by the Jolt model
		this.physics = 'classic'; this.sim = null; this.tune = {};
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

	place( x, z, yaw ) {

		const y = this.world.ground( x, z, this.world.height( x, z ) + 3 );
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

	update( dt, input ) {

		if ( this.physics !== 'classic' && this.sim ) { this.sim.update( dt, input ); return; } // 'jolt' or 'wreck'
		this.trees = this.world.treesNear( this.pos.x, this.pos.z, 7, this.trees || [] );
		if ( this.world.inBush( this.pos.x, this.pos.z ) ) this.vel.multiplyScalar( 1 - Math.min( 0.5, 1.2 * dt ) );

		// fixed 240 Hz steps: the same car at any frame rate (lap times and ghosts stay honest)
		const H = 1 / 240;
		this.acc = Math.min( this.acc + dt, H * 14 );
		while ( this.acc >= H ) { this.step( H, input ); this.acc -= H; }
		// where the car is drawn: the last step carried forward by the time left over
		this.vpos.copy( this.pos ).addScaledVector( this.vel, this.acc );

	}

	step( dt, inp ) {

		const t = this._t;
		const up = t.up.set( 0, 1, 0 ).applyQuaternion( this.quat );
		const fwd = t.fwd.set( 0, 0, 1 ).applyQuaternion( this.quat );
		const left = t.left.set( 1, 0, 0 ).applyQuaternion( this.quat );
		const vF = this.vel.dot( fwd );

		// ---------- controls ----------
		let throttle = inp.throttle, brake = inp.brake;
		const AS = this.assist;
		if ( AS.box !== 'manual' ) {

			if ( this.gear === - 1 ) { throttle = inp.brake; brake = inp.throttle; }
			if ( this.gear >= 1 && inp.brake > 0.1 && inp.throttle < 0.1 && vF < 0.6 ) this.gear = - 1;
			else if ( this.gear === - 1 && inp.throttle > 0.1 && vF > - 0.6 ) this.gear = 1;

		}

		if ( inp.park ) { throttle = 0; brake = 1; } // parked: all four wheels held, whatever the gear

		// blow-off valve and exhaust pops when lifting off the throttle
		if ( this.throttle > 0.5 && throttle < 0.15 ) {

			if ( this.boost > 0.45 ) this.events.push( [ 'bov', this.boost ] );
			if ( this.rpm > 3600 ) this.popT = 0.5 + Math.random() * 0.8;

		}

		if ( this.popT > 0 ) {

			this.popT -= dt;
			if ( throttle > 0.3 ) this.popT = 0;
			else if ( Math.random() < dt * 14 * ( this.popK || 1 ) ) this.events.push( [ 'pop', Math.min( 1, this.rpm / 6500 ) ] );

		}

		// stability control and the braking aid ease the throttle (worked out at the end of the last step)
		throttle *= this.escCut * this.uCut;
		// keys in a power drift: the throttle key is feathered to ~75 % (a pad driver does this with the trigger)
		if ( ! inp.analog && ! AS.steer && this.drift > 0.5 && throttle > 0.75 && ! ( this.dumpT > 0 ) ) throttle = 0.75 + ( throttle - 0.75 ) * ( 1 - this.drift );
		this.throttle = throttle;
		const hand = inp.handbrake;
		// the handbrake bites progressively: a tap turns the car, holding it locks the rear wheels
		this.handT = hand ? Math.min( 1, this.handT + dt / 0.22 ) : Math.max( 0, this.handT - dt / 0.08 );

		// ---------- engine + gearbox ----------
		this.shiftT = Math.max( 0, this.shiftT - dt );
		const S0 = this.spec, driven = S0.drive === 'fwd' ? [ 0, 1 ] : S0.drive === 'rwd' ? [ 2, 3 ] : hand ? [ 0, 1 ] : [ 0, 1, 2, 3 ];
		let wAvg = 0;
		for ( const i of driven ) wAvg += this.wheels[ i ].omega;
		wAvg /= driven.length;
		const GS = this.gearSet, S = this.spec, FIN = S.final, arcade = true, A = S.arc;
		const ratio = GS[ this.gear ] * FIN;
		let Te = 0;
		// automatic clutch: the handbrake presses it (rear and front drive; on four-wheel drive the handbrake opens the
		// centre coupling instead and the front keeps pulling). The engine revs freely while it is in, and when the
		// handbrake is let go the clutch bites from those revs: a clutch dump that kicks the car into a power slide.
		const clutchIn = hand && S.drive !== 'awd' && this.gear !== 0;
		if ( ! clutchIn && this.clutch < 1 ) this.dumpT = 1.0; // the clutch is biting again: hold the gear for a second
		this.dumpT = Math.max( 0, ( this.dumpT || 0 ) - dt );
		this.clutch = clutchIn ? Math.max( 0, ( this.clutch ?? 1 ) - dt / 0.06 ) : Math.min( 1, ( this.clutch ?? 1 ) + dt / 0.12 );
		const torqueAt = rpm => engineTorque( S.curve, rpm ) * ( S.turbo ? 0.7 + 0.3 * this.boost : 1 ) * ( 1 + ( A.power - 1 ) * 0.45 ); // (most of the old arcade power boost is gone)
		const spool = () => {

			// turbo: boost builds with revs and throttle, with a bit of lag
			const want = S.turbo && throttle > 0.25 && this.rpm > 2000 ? Math.min( 1, ( this.rpm - 2000 ) / 1800 ) * throttle : 0;
			this.boost += ( want - this.boost ) * Math.min( 1, dt * ( want > this.boost ? 3.2 * this.rpm / 4000 : 5 ) );

		};

		if ( this.gear === 0 ) {

			this.rpm += ( IDLE + throttle * 6400 - this.rpm ) * Math.min( 1, dt * 5 );

		} else if ( this.clutch < 1 || this.slipT > 0 ) {

			// clutch slipping (in, biting, or catching up after a dump): engine and wheels meet through the clutch
			const wheelRpm = Math.max( 0, wAvg * ratio * 60 / ( 2 * Math.PI ) );
			spool();
			const free = IDLE + throttle * ( this.limit - IDLE ); // where the engine heads with nothing on it
			const Teng = throttle > 0.05 && this.rpm < this.limit ? torqueAt( this.rpm ) * throttle : - 25;
			const cap = 1.7 * Math.max( ...S.curve.map( c => c[ 1 ] ) ) * this.clutch; // a clutch holds well above peak torque
			const Tc = clamp( 2.2 * ( this.rpm - wheelRpm ), - cap, cap ); // Nm, through the clutch
			// engine speed: its own torque minus what the clutch takes; free revving is quick (a light flywheel)
			this.rpm += ( Teng - Tc ) * 2.4 * dt * 60 / ( 2 * Math.PI ) / 0.16;
			if ( this.clutch === 0 ) this.rpm += ( free - this.rpm ) * Math.min( 1, dt * 7 );
			Te = Tc;
			// done slipping once the engine and the wheels turn together again
			this.slipT = this.clutch < 1 ? 0.5 : Math.abs( this.rpm - wheelRpm ) > 250 ? Math.max( 0, this.slipT - dt ) : 0;
			if ( this.rpm > this.limit ) this.rpm = this.limit;

		} else {

			const wheelRpm = wAvg * ratio * 60 / ( 2 * Math.PI );
			const slipping = wheelRpm < 1300;
			const target = slipping ? Math.max( wheelRpm, IDLE + throttle * 2600 ) : wheelRpm;
			this.rpm += ( target - this.rpm ) * Math.min( 1, dt * ( slipping ? 8 : 40 ) );
			spool();
			Te = torqueAt( this.rpm ) * throttle;
			if ( ! slipping && throttle < 0.05 ) Te -= 35 + this.rpm * 0.008; // engine braking
			if ( this.rpm > this.limit ) Te = Math.min( Te, 0 );
			if ( this.shiftT > 0 ) Te = 0;

		}

		this.rpm = Math.max( IDLE * 0.9, Math.min( this.limit + 150, this.rpm ) );
		const wheelT = Te * ratio * 0.85; // split per axle below (AWD 40/60, front only with handbrake)

		if ( this.auto && this.shiftT <= 0 && this.gear >= 1 && this.clutch === 1 && this.slipT === 0 ) {

			this.sinceShift = ( this.sinceShift || 0 ) + dt;
			// use road speed (not spinning wheels) to pick gears, with hysteresis
			const roadRpm = Math.abs( vF ) / this.radius * GS[ this.gear ] * FIN * 60 / ( 2 * Math.PI );
			const lowerRpm = this.gear > 1 ? roadRpm * GS[ this.gear - 1 ] / GS[ this.gear ] : Infinity;
			// in a slide the road speed along the nose says little: the box goes by the engine there, so it neither
			// bounces off the limiter nor shifts up early (the revs stay in the power band)
			// right after a clutch dump, and in a slide below the limiter, the box keeps its gear: an upshift there
			// would drop the revs and the spinning wheels would grip again, pulling the car straight
			const sliding = this.drift > 0.3 || this.dumpT > 0;
			if ( this.rpm > ( sliding ? this.limit - 40 : this.redline - 400 ) && ( roadRpm > this.redline - 1200 || sliding ) && this.gear < S.gears.length ) { this.gear ++; this.shiftT = 0.14; this.sinceShift = 0; this.events.push( [ 'shift', 1 ] ); if ( this.boost > 0.5 ) this.events.push( [ 'bov', this.boost * 0.7 ], [ 'pop', 0.9 ] ); }
			else if ( this.gear > 1 && this.sinceShift > 0.8 && ( this.drift > 0.3 ? this.rpm < this.redline * 0.45 && throttle > 0.5 : roadRpm < ( throttle > 0.8 ? this.redline * 0.38 : 2100 ) ) && lowerRpm < this.redline - 1000 ) { this.gear --; this.shiftT = 0.1; this.sinceShift = 0; this.events.push( [ 'shift', 1 ] ); }

		}

		// semi-automatic: you shift, but the box drops a gear itself before the engine bogs down
		if ( AS.box === 'semi' && this.shiftT <= 0 && this.gear > 1 ) {

			const roadRpm = Math.abs( vF ) / this.radius * GS[ this.gear ] * FIN * 60 / ( 2 * Math.PI );
			if ( roadRpm < 1300 && roadRpm * GS[ this.gear - 1 ] / GS[ this.gear ] < this.redline - 1200 ) { this.gear --; this.shiftT = 0.1; this.events.push( [ 'shift', 1 ] ); }

		}

		this.steering( dt, inp, up, fwd, left );
		const sinD = Math.sin( this.steer ), cosD = Math.cos( this.steer );

		// ---------- forces ----------
		const F = t.F.set( 0, - G * this.mass, 0 );
		const T = t.T.set( 0, 0, 0 );
		const world = this.world;
		const dir = t.a.copy( up ).negate();
		const contacts = [];

		for ( const w of this.wheels ) {

			const mount = w.local.clone().applyQuaternion( this.quat ).add( this.pos );
			w.contact = false;
			// ray (mount -> down along body) against the terrain plane, refined once
			let gy = world.ground( mount.x, mount.z, mount.y );
			let nrm = world.groundNormal( mount.x, mount.z, mount.y, new V3() );
			let denom = nrm.dot( dir );
			let len = Infinity;
			if ( denom < - 0.3 ) {

				let tt = ( nrm.x * ( mount.x - mount.x ) + nrm.y * ( gy - mount.y ) + nrm.z * 0 ) / denom;
				const px = mount.x + dir.x * tt, pz = mount.z + dir.z * tt;
				gy = world.ground( px, pz, mount.y );
				nrm = world.groundNormal( px, pz, mount.y, new V3() );
				denom = nrm.dot( dir );
				tt = ( nrm.x * ( px - mount.x ) + nrm.y * ( gy - mount.y ) + nrm.z * ( pz - mount.z ) ) / denom;
				len = tt - this.radius;

			}

			if ( len < this.rest ) {

				const comp = Math.min( this.rest + 0.05, this.rest - len );
				const cv = ( comp - w.comp ) / dt;
				let Fs = this.spring * comp + ( cv > 0 ? 3200 : 4300 ) * cv;
				if ( comp > 0.25 ) Fs += 150000 * ( comp - 0.25 );
				w.comp = comp;
				w.Fs = Math.max( 0, Fs );
				w.contact = true;
				w.nrm = nrm;
				w.cp = mount.clone().addScaledVector( dir, len + this.radius );
				w.len = len;
				contacts.push( w );

			} else {

				w.comp = 0;
				w.Fs = 0;
				w.len = this.rest;

			}

		}

		// anti-roll bars, per car (N/m): the stiffer end of the car takes more of the load shift in a corner, and with
		// load-sensitive tyres that end gives up grip first (stiff front = understeer, stiff rear = a lively tail)
		const arb = this.spec.arb || [ 13000, 21000 ];
		for ( const [ a, b, k ] of [ [ 0, 1, arb[ 0 ] ], [ 2, 3, arb[ 1 ] ] ] ) {

			const A = this.wheels[ a ], B = this.wheels[ b ];
			const d = ( A.comp - B.comp ) * k;
			if ( A.contact ) A.Fs = Math.max( 0, A.Fs + d );
			if ( B.contact ) B.Fs = Math.max( 0, B.Fs - d );

		}

		{

			const I = 1.3, R = this.radius;
			// drivetrain: centre diff 41/59 with a limited-slip coupling, limited-slip front and rear diffs.
			// The handbrake opens the centre coupling, so the front axle takes all the drive.
			const W = this.wheels, Td = this._td || ( this._td = [ 0, 0, 0, 0 ] );
			const clampT = ( v, m ) => Math.max( - m, Math.min( m, v ) );
			const drive = this.spec.drive, fs = this.spec.split;
			let Tf = drive === 'rwd' ? 0 : drive === 'fwd' || hand ? wheelT : wheelT * fs;
			let Tr = drive === 'fwd' || hand ? 0 : drive === 'rwd' ? wheelT : wheelT * ( 1 - fs );
			if ( drive === 'awd' && ! hand ) {

				const dW = ( W[ 0 ].omega + W[ 1 ].omega - W[ 2 ].omega - W[ 3 ].omega ) / 2;
				const Tc = clampT( 70 * dW, Math.abs( wheelT ) * 0.45 + 250 );
				Tf -= Tc; Tr += Tc;

			}

			// axle differentials: lsd 0 = open (the Volvo spins its inside front wheel), 1 = nearly locked
			// rally: diffs tuned to lock up so the power reaches the road and the throttle can steer the rear
			const lsd = Math.max( this.spec.lsd ?? 0.5, drive === 'fwd' ? TYRE.lsdF : TYRE.lsd );
			for ( const [ a, b, Ta ] of [ [ 0, 1, Tf ], [ 2, 3, Tr ] ] ) {

				const Tl = clampT( ( 8 + 75 * lsd ) * ( W[ a ].omega - W[ b ].omega ), Math.abs( Ta ) * ( 0.08 + 0.6 * lsd ) + 15 + 90 * lsd );
				Td[ a ] = Ta / 2 - Tl / 2;
				Td[ b ] = Ta / 2 + Tl / 2;

			}

			// how hard the power pushes against the grip of the driven axle (0 = cruising, 1 = enough to break it loose)
			{

				const di = drive === 'fwd' ? [ 0, 1 ] : [ 2, 3 ];
				const load = di.reduce( ( a, i ) => a + Math.min( W[ i ].Fs || 0, 12000 ), 0 ) * TYRE.mu;
				this.powerRatio = load > 100 ? Math.abs( drive === 'fwd' ? Tf : Tr ) / R / load : 0;

			}

			for ( let i = 0; i < 4; i ++ ) {

				const w = this.wheels[ i ];
				let Tdrive = Td[ i ];
				// braking aid: in a corner the brakes lean to the front, so braking never swings the tail round
				const bias = AS.brake && Math.abs( this.slide ) < 0.3 && Math.abs( inp.steer ) > 0.3 ? 0.75 : 1;
				let Tb = brake * ( w.front ? 2700 : 1500 * bias );
				if ( ! w.front ) Tb += 700 * this.handT; // the handbrake drags the rear wheels (their side grip is cut further down)
				if ( AS.box !== 'manual' && throttle < 0.05 && Math.abs( vF ) < 0.4 && this.gear !== 0 ) Tb += 400; // hold
				// ABS: release the brake while the wheel is past peak slip (a locked wheel cannot steer)
				if ( AS.abs && brake > 0.05 && w.kappa < - TYRE.kp * 1.15 && Math.abs( vF ) > 2 && ! ( hand && ! w.front ) ) { Tb *= 0.25; this.aids.abs = 1; }
				// traction control: hold the driven wheels near peak slip
				const tcK = TYRE.kp * ( Math.abs( this.slide ) > 0.12 ? ( inp.steer * this.driftDir > 0.1 ? 2.5 : 0.6 ) : 1.25 ); // in a slide it lets the wheels spin enough to hold the drift
				if ( AS.tc && Tdrive * w.kappa > 0 && Math.abs( w.kappa ) > tcK ) { Tdrive *= Math.max( 0.1, 1 - ( Math.abs( w.kappa ) - tcK ) / TYRE.kp * 1.2 ); this.aids.tc = 1; }

				if ( ! w.contact ) {

					w.omega += Tdrive / I * dt;
					const d = Tb * dt / I;
					w.omega = Math.abs( w.omega ) <= d ? 0 : w.omega - Math.sign( w.omega ) * d;
					w.omega *= 0.999;
					w.slide = 0;
					continue;

				}

				const nrm = w.nrm;
				w.surf = world.surface( w.cp.x, w.cp.z );
				const Fz = Math.min( w.Fs, 12000 );
				// load sensitivity: a tyre pressed harder grips more in total but less per kilo, so weight shifting off a
				// pair of tyres (braking, cornering) costs that axle grip, like on a real car
				const Fz0 = this.mass * G / 4;
				const mu = TYRE.mu * ( GRIP[ w.surf ] || GRIP[ 0 ] ) * ( this.spec.grip || 1 ) * clamp( 1 - TYRE.ls * ( Fz / Fz0 - 1 ), 0.78, 1.15 );
				w.mu = GRIP[ w.surf ] || GRIP[ 0 ];
				// wheel heading: the front wheels turn with the steering
				const h = w.front ? t.b.copy( fwd ).multiplyScalar( cosD ).addScaledVector( left, sinD ) : t.b.copy( fwd );
				const f = h.addScaledVector( nrm, - nrm.dot( h ) ).normalize();
				const side = t.d.crossVectors( nrm, f );
				const r = w.cp.clone().sub( this.pos );
				const vc = t.c.crossVectors( this.angVel, r ).add( this.vel );
				const vx = vc.dot( f ), vy = vc.dot( side );
				const Vn = Math.max( Math.abs( vx ), 3 );
				const KPx = TYRE.kp, TCx = TYRE.c, TBx = TYRE.b;

				// wheel spin: semi-implicit with secant tyre stiffness (lets wheels spin when saturated)
				const slope = Fz * mu * TCx * TBx / KPx / TPK;
				const kp = w.kappa;
				const Ceff = Math.abs( kp ) > 0.02 ? Math.min( slope, Math.abs( Fz * mu * tyreG( Math.abs( kp ) / KPx ) / kp ) ) : slope;
				let om = ( w.omega + dt / I * ( Tdrive + R * Ceff * vx / Vn ) ) / ( 1 + dt * R * R * Ceff / ( I * Vn ) );
				const d = Tb * dt / I;
				om = Math.abs( om ) <= d ? 0 : om - Math.sign( om ) * d;
				w.omega = om;

				const kappa = Math.max( - 1.5, Math.min( 1.5, ( om * R - vx ) / Vn ) );
				w.kappa = kappa;
				// combined slip: one curve for both directions, so a spinning or locked wheel loses side grip too
				const alpha = Math.atan( vy / Vn );
				w.alpha = alpha;
				// combined slip, side grip first (arcade friction ellipse): a spinning or dragging wheel keeps most of its
				// side grip, and a sliding wheel still drives, so the power pulls the car where the wheel points
				const sx = kappa / KPx, sy = alpha / TYRE.ap;
				const gx = Math.sign( sx ) * tyreG( Math.abs( sx ) ), gy0 = Math.sign( sy ) * tyreG( Math.abs( sy ) );
				// a driven wheel putting power down gives up more side grip than a braking one: power oversteer in a
				// rear-drive car, a nose that runs wide on the throttle in a front-drive one
				const gy = gy0 * Math.sqrt( 1 - ( Tdrive * kappa > 0 ? 0.75 : 0.6 ) * gx * gx );
				const fx = gx * Math.sqrt( 1 - 0.5 * gy * gy );
				let Fx = Fz * mu * fx, Fy = - Fz * mu * gy * BAL[ this.spec.drive ][ w.front ? 0 : 1 ]; // balance: side grip only, traction untouched
				// handbrake: the rear tyres lose side grip progressively (tap = a nudge, hold = the tail comes round)
				if ( ! w.front && this.handT > 0 ) Fy *= 1 - 0.75 * this.handT;
				const rho = Math.hypot( sx, sy );
				// at a crawl the side force would ring: no more than it takes to stop the sideways creep
				if ( Math.abs( vx ) < 3 ) { const m = this.mass / 4 * Math.abs( vy ) / dt * 0.5; Fy = clamp( Fy, - m, m ); }
				w.slide = Math.min( 1, Math.max( 0, rho - 1.6 ) * 0.4 );

				if ( DRAG[ w.surf ] ) Fx -= Math.sign( vx ) * Math.min( Math.abs( vx ) * 400, Fz * DRAG[ w.surf ] ); // grass, gravel and sand drag
				const Fl = t.a.copy( up ).multiplyScalar( w.Fs ).addScaledVector( f, Fx );
				F.add( Fl ).addScaledVector( side, Fy );
				T.add( r.clone().cross( Fl ) );
				// the side force acts lower on the lever than the contact patch: the body leans but does not tip over
				r.addScaledVector( up, - r.dot( up ) * ( 1 - LAT_H ) );
				T.add( r.cross( t.a.copy( side ).multiplyScalar( Fy ) ) );

			}

		}

		// airborne: ease the car back level so jumps land on the wheels
		if ( contacts.length === 0 ) {

			const lev = t.a.crossVectors( up, t.b.set( 0, 1, 0 ) );
			T.addScaledVector( lev, this.inertia.x * 2.2 );
			const av = t.c.copy( this.angVel ).addScaledVector( up, - this.angVel.dot( up ) );
			T.addScaledVector( av, - this.inertia.x * 0.6 );

		}

		this.stability( dt, inp, throttle, up, fwd, left, contacts, F, T );

		// aero drag + rolling resistance
		const sp = this.vel.length();
		F.addScaledVector( this.vel, - ( this.spec.cda || 0.4 ) * sp - 0.012 * this.mass * G / Math.max( 1, sp ) * Math.min( 1, sp ) );

		// ---------- integrate ----------
		this.vel.addScaledVector( F, dt / this.mass );
		const tl = T.clone().applyQuaternion( t.q.copy( this.quat ).invert() );
		tl.set( tl.x / this.inertia.x, tl.y / this.inertia.y, tl.z / this.inertia.z ).applyQuaternion( this.quat );
		this.angVel.addScaledVector( tl, dt ).multiplyScalar( 1 - 0.3 * dt );
		this.pos.addScaledVector( this.vel, dt );
		const wq = new THREE.Quaternion( this.angVel.x * dt * 0.5, this.angVel.y * dt * 0.5, this.angVel.z * dt * 0.5, 0 ).multiply( this.quat );
		this.quat.set( this.quat.x + wq.x, this.quat.y + wq.y, this.quat.z + wq.z, this.quat.w + wq.w ).normalize();

		if ( ( this.sub ++ & 1 ) === 0 ) this.collide();

	}

	// ---------- steering: the road-wheel angle, with the steering aid ----------
	steering( dt, inp, up, fwd, left ) {

		const AS = this.assist, t = this._t;
		const s = clamp( inp.steer, - 1, 1 );
		const vF = this.vel.dot( fwd );
		// the front axle's direction of travel, relative to the nose (+ = to the left)
		const ra = t.a.copy( fwd ).multiplyScalar( this.spec.axle[ 0 ] );
		const vf = t.c.crossVectors( this.angVel, ra ).add( this.vel );
		const thF = Math.atan2( vf.dot( left ), Math.max( vf.dot( fwd ), 3 ) );
		// plain steering: full lock at a crawl, less and less as speed builds (so the pad and keys stay calm)
		const lock = 0.6 / ( 1 + Math.abs( vF ) / 13 );
		// self-aligning front wheels (caster), like a real car: in a slide they swing towards the direction of travel
		// by themselves, so with the stick centred the car carries the slide on the throttle; the stick turns the
		// wheels from there (into the corner: more angle, against it: less). Counter-steer reaches the direction of
		// travel and a touch past it, never far beyond, so a full stick cannot flick the car the other way.
		// (a real slide is told by the slide angle: in plain cornering the front axle also moves sideways, which
		// must not count as a slide, or the steering would be capped in every corner)
		const sl = this.slide, sliding = clamp( ( Math.abs( sl ) - 0.06 ) / 0.1, 0, 1 );
		const cast = clamp( ( vF - 3 ) / 6, 0, 1 ) * sliding;
		let delta = thF * cast + s * lock;
		if ( sliding > 0 && s * sl < 0 ) {

			// against the slide: reach the direction of travel and a touch past it, never far beyond
			delta = thF * cast + s * Math.max( lock, Math.abs( thF ) * ( 1 - cast ) + 0.06 );
			if ( delta * thF > 0 && Math.abs( delta ) > Math.abs( thF ) + 0.06 ) delta = thF + Math.sign( thF ) * 0.06;

		}
		const lvl = vF > 1 ? AS.steer : 0;
		if ( lvl ) {

			// the aid points the front wheels down the road (automatic counter-steer), then turns them in by no more
			// than the tyre can take: the stick asks for a share of the front grip, never for more than there is
			const pk = TYRE.ap * 1.1;
			// grip: the stick asks for a turn rate, the aid steers the front tyres to get it (never past their peak)
			const r = this.angVel.dot( up ), v = Math.max( vF, 3 );
			const rDes = s * Math.min( v / 3.2, 13.5 / v );
			const wR = ( 1 - this.drift ) * ( 1 - this.handT ); // the turn-rate hold lets go for the handbrake and in a slide
			let cmd = clamp( s * pk * ( 1 - 0.45 * wR ) + 0.3 * wR * ( rDes - r ), - pk, pk );
			if ( lvl === 2 && this.drift > 0 ) {

				// full aid in a slide: the stick sets the slide angle (none .. ~24 deg), the aid holds it
				const into = s * this.driftDir;
				const want = into > - 0.3 ? this.driftDir * ( 0.12 + 0.3 * Math.max( 0, into ) ) : 0;
				const c2 = clamp( 1.6 * ( want - this.slide ) - 0.35 * this.slideRate, - pk * 1.3, pk * 1.3 );
				cmd += ( c2 - cmd ) * this.drift;

			}

			const k = clamp( ( vF - 2 ) / 6, 0, 1 ) * ( lvl === 2 ? 1 : 0.85 ); // partial: a little of the raw feel stays
			delta = delta + ( clamp( thF + cmd, - 0.62, 0.62 ) - delta ) * k;

		}

		delta = clamp( delta, - 0.62, 0.62 );
		this.steer += clamp( delta - this.steer, - 5 * dt, 5 * dt ); // steering rack speed

	}

	// ---------- after the tyres: stability control, the braking aid, drift state, body roll ----------
	stability( dt, inp, throttle, up, fwd, left, contacts, F, T, sim = false ) {

		const AS = this.assist, t = this._t;
		const vF = this.vel.dot( fwd ), vL = this.vel.dot( left ), sp = Math.hypot( vF, vL );
		const gnd = contacts.length >= 2 ? 1 : contacts.length === 1 ? 0.5 : 0;
		// slide angle: + when the nose points to the left of where the car is going
		const sig = sp > 3 && vF > 0 ? Math.atan2( - vL, vF ) : 0;
		const dsig = ( sig - this.slide ) / dt;
		this.slideRate += ( dsig - this.slideRate ) * Math.min( 1, dt * 30 );
		this.slide = sig;
		const r = this.angVel.dot( up ), Iy = this.inertia.y;

		// drift state (skid marks, combos, the full steering aid): a slide over ~9 deg at speed
		const a = Math.abs( sig );
		if ( sp > 7 && ( a > 0.16 || this.handT > 0.5 && a > 0.06 ) ) { if ( this.drift === 0 || Math.sign( sig ) !== this.driftDir && a > 0.25 ) this.driftDir = Math.sign( sig ); this.drift = Math.min( 1, this.drift + dt * 8 ); }
		else if ( a < 0.09 || sp < 5 ) { this.drift = Math.max( 0, this.drift - dt * 4 ); if ( this.drift === 0 ) this.driftDir = 0; }

		// throttle steer (arcade): in a corner, power in a rear-drive car lets the tail step out to an angle the throttle
		// sets (more power, more angle; lifting tucks it back in). It only ever pushes towards that angle, so it never
		// runs away into a spin by itself, and on a straight it does nothing.
		const ps = POWER_STEER[ this.spec.drive ];
		if ( ps && gnd && vF > 4 && this.gear > 0 ) {

			// only as much as power plus cornering can break the driven wheels loose: in a low gear near the limit it can, at 100 km/h in
			// third it cannot, so a small steering correction on the motorway stays a small correction
			// grip budget of the driven axle: what the power asks plus what the cornering already uses
			// (cornering = how fast the path bends, not the yaw: a slide's own rotation must not feed itself)
			const latUse = Math.min( 1, Math.abs( r - this.slideRate ) * sp / ( TYRE.mu * 9.81 ) );
			const spin = clamp( ( ( this.powerRatio || 0 ) + 0.5 * latUse - 0.8 ) / 0.2, 0, 1 );
			const turn = Math.abs( r ) > 0.08 ? Math.sign( r ) : 0, ay = clamp( Math.abs( r ) * sp / 7, 0, 1 ) * spin;
			// with traction control on it is milder; with the steering aid on it needs the stick held into the corner
			// (let go and the aid straightens the car as before)
			const ask = AS.steer ? clamp( ( clamp( inp.steer, - 1, 1 ) * turn - 0.1 ) / 0.4, 0, 1 ) : 1;
			const want = turn * ps * ( AS.tc ? 0.5 : 1 ) * ask * clamp( ( throttle - 0.35 ) / 0.65, 0, 1 ) * ay; // rad
			const e = want - sig;
			if ( turn && e * turn > 0 ) T.addScaledVector( up, Iy * ( 6 * e - 0.8 * this.slideRate ) * Math.min( 1, vF / 10 ) * gnd );

		}

		// drift hold (the arcade half of DiRT): with the steering aid on, holding the stick into a slide on the power
		// keeps it going at an angle the stick sets, instead of the slide dying away or the car spinning
		if ( AS.steer && this.drift > 0 && gnd && vF > 6 ) {

			const into = clamp( inp.steer, - 1, 1 ) * this.driftDir;
			if ( into > 0.05 && throttle > 0.2 && this.handT === 0 ) {

				const want = this.driftDir * ( AS.steer === 2 ? 0.14 + 0.24 * into : 0.25 + 0.2 * into );
				T.addScaledVector( up, Iy * ( 10 * ( want - sig ) - 2 * this.slideRate ) * this.drift * gnd );

			} else if ( into < 0.1 && this.handT === 0 ) {

				// stick let go (or flicked the other way): the aid helps the car straighten up or into the next slide
				T.addScaledVector( up, - Iy * ( ( AS.steer === 2 ? 2.6 : 1.8 ) * sig + 0.8 * this.slideRate ) * this.drift * gnd );

			}

		}

		// Pro (no steering aid): throttle-and-stick drift control, the arcade core every DiRT-style game has. In a slide
		// the front wheels follow the travel (caster, see steering()), and the angle is set by the stick and the throttle:
		// stick into the corner = more angle, centred = a moderate angle, against = the car straightens; more power =
		// more angle, lifting = less. The car is held there instead of fishtailing or spinning by itself.
		// keys (all-or-nothing steering and throttle, unlike a pad): in a power drift the key into the corner also pulls
		// the car into the corner (the grip a pad driver finds by feathering the throttle), and the throttle key is
		// feathered a little for you, so a held key does not fire the car out of the corner on full power
		if ( ! AS.steer && ! inp.analog && this.drift > 0 && gnd && vF > 8 && this.handT === 0 ) {

			const into = clamp( inp.steer, - 1, 1 ) * this.driftDir;
			if ( into > 0.1 ) {

				const vh = t.a.copy( this.vel ).addScaledVector( up, - this.vel.dot( up ) ).normalize();
				const inward = t.c.crossVectors( up, vh ).multiplyScalar( this.driftDir ); // left of travel for a left drift
				F.addScaledVector( inward, this.mass * 4.5 * into * this.drift * gnd );

			}

		}

		// (a little slide-rate damping is always there at speed: a car let go mid-slide settles instead of fishtailing)
		if ( ! AS.steer && gnd && vF > 8 && this.handT === 0 && this.drift === 0 ) T.addScaledVector( up, - Iy * 2.2 * this.slideRate * Math.min( 1, a / 0.05 ) * gnd );
		if ( ! AS.steer && this.drift > 0 && gnd && vF > 8 && this.handT === 0 ) {

			const into = clamp( inp.steer, - 1, 1 ) * this.driftDir;
			if ( into > 0.1 ) {

				const want = this.driftDir * ( 0.15 + 0.43 * into ) * ( 0.45 + 0.55 * throttle );
				T.addScaledVector( up, Iy * ( 7 * ( want - sig ) - 2.2 * this.slideRate ) * this.drift * gnd );

			} else {

				// centred or against: no angle is held, the slide is only kept from swinging (no fishtail); against
				// the slide the car is helped straight
				T.addScaledVector( up, Iy * ( ( into < - 0.25 ? - 4 * sig : 0 ) - 2.2 * this.slideRate ) * this.drift * gnd );

			}

		}


		// stability control: lets the car slide up to a limit, then turns it back and eases the power
		this.escCut = 1; this.aids.esc = 0;
		if ( AS.esc && gnd && sp > 4 ) {

			const lim = AS.esc === 2 ? 0.34 : 0.85, start = lim * ( AS.esc === 2 ? 0.6 : 0.62 );
			const ex = a - start, grow = this.slideRate * Math.sign( sig );
			if ( ex > 0 ) {

				const k = ex / ( lim - start );
				T.addScaledVector( up, - Math.sign( sig ) * Iy * ( 9 * k + 5 * Math.max( 0, grow ) * Math.min( 1, k ) ) * gnd );
				this.escCut = AS.esc === 2 ? clamp( 1 - 0.8 * k, 0.15, 1 ) : clamp( 1 - 0.5 * ( k - 0.6 ), 0.4, 1 );
				this.aids.esc = Math.min( 1, k );

			}

			// a yaw rate the tyres cannot carry at this speed is damped (a spin starts there)
			const rMax = 1.3 * 9.81 / Math.max( sp, 5 ) + ( AS.esc === 2 ? 0.1 : 0.6 );
			if ( Math.abs( r ) > rMax ) T.addScaledVector( up, - Math.sign( r ) * Iy * ( Math.abs( r ) - rMax ) * 6 * gnd );

		}

		// DiRT-style power in a slide: on the throttle the car is driven where its NOSE points, so a slide keeps its
		// speed and the car pulls out of it towards the nose (never carried on sideways in the old direction)
		if ( this.drift > 0 && gnd && sp > 6 && throttle > 0.2 && vF > 0 ) {

			const nose = t.a.copy( fwd ).addScaledVector( up, - fwd.dot( up ) ).normalize();
			F.addScaledVector( nose, this.mass * 2.4 * throttle * Math.min( 1, a / 0.3 ) * this.drift * gnd );

		}

		// braking aid: the front washing wide (front tyres far past peak) eases the throttle
		this.uCut = 1;
		if ( AS.brake && gnd ) {

			const wf = this.wheels[ 0 ].alpha || 0, wf2 = this.wheels[ 1 ].alpha || 0;
			const af = ( Math.abs( wf ) + Math.abs( wf2 ) ) / 2;
			if ( af > TYRE.ap * 1.7 && this.drift < 0.5 ) this.uCut = clamp( 1 - ( af / TYRE.ap - 1.7 ), 0.3, 1 );

		}

		// the body leans in a corner but does not go over: a spring and a damper hold the roll while a wheel is on the ground
		// (the Jolt model has its own roll damper and keeps its body state, so not there)
		if ( gnd && ! sim ) {

			const lean = left.y, rate = this.angVel.dot( fwd );
			this.angVel.addScaledVector( fwd, ( - lean * 30 * Math.max( 1, Math.abs( lean ) / 0.12 ) - rate * 7 ) * dt );

		}

		for ( const k in this.aids ) this.aids[ k ] *= 1 - Math.min( 1, dt * 3 );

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
				this.resolve( c, n, 0.62 - hit.distance, 0.08, 0.06, true );

			}

			// bridge parapets and tunnel walls
			if ( world.barrier ) { const pen = world.barrier( c, cp ); if ( pen > 0 ) { const n = wallNormal( cp.clone() ); this.resolve( c, n, pen, 0.08, 0.06, true ); } }

			// furniture that has been knocked down lies about as rigid bodies: the car pushes them, they push back a little
			if ( world.debris ) world.debris.car( this, c, 0.62 );

			// trees: big enough hit knocks them over, otherwise they act like a post
			for ( const tr of this.trees || [] ) {

				if ( c.y > tr.y + tr.h || c.y < tr.y - 1 ) continue;
				const dx = c.x - tr.x, dz = c.z - tr.z, d = Math.hypot( dx, dz ), min = 0.6 + tr.r;
				if ( d >= min || d < 1e-4 ) continue;
				const n = new V3( dx / d, 0, dz / d );
				const vn = this.vel.dot( n );
				if ( ! tr.solid && ( - vn > 2.5 + tr.h * 0.25 || tr.r < 0.27 && - vn > 1.5 ) ) { // parked cars are solid: they never fall over

					const sp = Math.hypot( this.vel.x, this.vel.z ) || 1;
					world.fellTree( tr, this.vel.x / sp, this.vel.z / sp );
					this.vel.multiplyScalar( 1 - ( tr.r < 0.27 ? 0.03 : 0.2 * Math.min( 1, tr.h / 20 ) ) );
					this.impact = Math.max( this.impact, 0.35 );

				} else this.resolve( c, n, min - d, 0.2, 0.3 );

			}

			// ground (only when the body itself touches it, e.g. upside down)
			const gy = world.ground( c.x, c.z, c.y );
			if ( c.y - 0.32 < gy ) {

				const n = world.groundNormal( c.x, c.z, c.y, new V3() );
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
		if ( - vn > 4 ) this.impact = Math.max( this.impact, Math.min( 1, - vn / 15 ) );

	}

}
