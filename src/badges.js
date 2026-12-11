// Tallinn badges (the TLN tokens hidden around the map) unlock cars: 25 found opens the Celica, 50 the Skyline,
// 75 the Rally1 Yaris and all 100 the F40. Every other car is open from the start.
// A locked car can be looked at in the garage in full detail but not driven.
export const UNLOCKS = [
	{ id: 'celica', n: 25 },
	{ id: 'r34', n: 50 },
	{ id: 'gryaris', n: 75 },
	{ id: 'f40', n: 100 },
];

// Cars that open with XP levels (src/xp.js). Ids of cars not in the game yet are simply skipped.
export const XP_UNLOCKS = [
	{ id: 'golf2', lv: 5 },
	{ id: 'm3e36', lv: 8 },
	{ id: 'evo190', lv: 11 },
	{ id: 'rs2', lv: 14 },
	{ id: 'm5e39', lv: 17 },
	{ id: 'supra', lv: 20 },
	{ id: 'delta', lv: 23 },
	{ id: 'quattro', lv: 25 },
	{ id: 'pikes', lv: 27 },
	{ id: 'fiesta', lv: 30 },
];
// A new player (Dec 2026, from the gamification audit: 21 open cars at the start made a new car worth nothing) starts with
// four cars (career.js STARTERS); the other cars that used to be open from the start come in the first levels, about one
// every ten minutes. Players who played before 7 Dec 2026 keep everything they had (`legacy`).
export const EARLY = [
	{ id: 'porsche', lv: 2 },
	{ id: 'evo', lv: 3 },
	{ id: 'zx', lv: 4 },
	{ id: 'cuda', lv: 6 },
];
let early = false;
// called once at start: false = this player has the full garage from before (nothing changes for them)
export function setNewPlayer( isNew ) {

	if ( ! isNew || early ) return;
	early = true;
	XP_UNLOCKS.push( ...EARLY );
	XP_UNLOCKS.sort( ( a, b ) => a.lv - b.lv );

}
export const isNewPlayer = () => early;
export const levelFor = id => { const u = XP_UNLOCKS.find( x => x.id === id ); return u ? u.lv : 0; };

// how many badges a car needs (0 = always open); never more than the map has
export const needFor = ( id, total = 100 ) => { const u = UNLOCKS.find( x => x.id === id ); return u ? Math.min( u.n, total || u.n ) : 0; };

// Secret cars (src/secret.js): open only once found on the map, and until then not shown anywhere (garage, counts)
export const SECRET_CARS = new Set( [ 'batmobile' ] );
let secretFound = () => false;
export const setSecretCheck = f => { secretFound = f; };
export const isHidden = id => SECRET_CARS.has( id ) && ! secretFound( id );
export const isOpen = ( id, found, total, level = 99 ) => ! isHidden( id ) && found >= needFor( id, total ) && level >= levelFor( id );

// the next car still to come, or null when everything is open
export const nextUnlock = ( found, total ) => UNLOCKS.find( u => found < needFor( u.id, total ) ) || null;

// Tallinn's districts and the towns around it, to count on the big map how many badges are still out there in each.
// A badge belongs to the nearest centre (lat, lon of the middle of the district).
export const DISTRICTS = [
	{ name: 'Kesklinn', lat: 59.4355, lon: 24.7545 },
	{ name: 'Põhja-Tallinn', lat: 59.4495, lon: 24.6975 },
	{ name: 'Haabersti', lat: 59.4265, lon: 24.6215 },
	{ name: 'Kristiine', lat: 59.4225, lon: 24.7115 },
	{ name: 'Mustamäe', lat: 59.4045, lon: 24.6735 },
	{ name: 'Nõmme', lat: 59.3785, lon: 24.6845 },
	{ name: 'Lasnamäe', lat: 59.4335, lon: 24.8435 },
	{ name: 'Pirita', lat: 59.4655, lon: 24.8495 },
	{ name: 'Viimsi', lat: 59.5025, lon: 24.8335 },
	{ name: 'Maardu', lat: 59.4715, lon: 24.9985 },
	{ name: 'Rae', lat: 59.3615, lon: 24.8815 },
	{ name: 'Saue', lat: 59.3515, lon: 24.6215 },
	{ name: 'Harku', lat: 59.4155, lon: 24.5465 },
];
