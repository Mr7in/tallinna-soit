// Button map for driving (Martin, 11 Dec 2026: a player could not find the controls page and wanted to set the buttons
// himself). Every driving action has two keyboard keys and one pad button; the player's changes are kept as a diff from
// DEFAULTS on the device (localStorage + a cookie) and on the account (main.js prefsNow / prefsSync, field `ctl`).
// Menus keep their fixed keys (arrows / WASD, Enter, Esc, Q / E); Esc always pauses, Enter takes an offer, F1 opens this page.
// The left stick steers and the right stick looks around: those are fixed (the stick has no button to rebind).

// pad buttons, standard mapping (index = Gamepad.buttons index)
const PAD_X = [ 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Guide' ];
const PAD_PS = [ '✕', '◯', '▢', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'PS' ];

// id, label, group, keys (two slots), pad button (-1 none; 'stick' = left stick, fixed), hold (read every frame) or press
export const ACTIONS = [
	{ id: 'gas', label: 'Gaas', g: 'drive', key: [ 'KeyW', 'ArrowUp' ], pad: 7, hold: true },
	{ id: 'brake', label: 'Pidur / tagurpidi', g: 'drive', key: [ 'KeyS', 'ArrowDown' ], pad: 6, hold: true },
	{ id: 'left', label: 'Vasakule', g: 'drive', key: [ 'KeyA', 'ArrowLeft' ], pad: 'stick', hold: true },
	{ id: 'right', label: 'Paremale', g: 'drive', key: [ 'KeyD', 'ArrowRight' ], pad: 'stick', hold: true },
	{ id: 'hand', label: 'Käsipidur (drift)', g: 'drive', key: [ 'Space', '' ], pad: 0, hold: true },
	{ id: 'nitro', label: 'Nitro', g: 'drive', key: [ 'ShiftLeft', 'ShiftRight' ], pad: 4, hold: true },
	{ id: 'spin', label: 'Rattad lahti (TC välja)', g: 'drive', key: [ 'KeyZ', '' ], pad: 1, hold: true },
	{ id: 'clutch', label: 'Sidur', g: 'drive', key: [ 'KeyX', '' ], pad: 11, hold: true },
	{ id: 'up', label: 'Käik üles', g: 'drive', key: [ 'KeyE', '' ], pad: 3 },
	{ id: 'down', label: 'Käik alla', g: 'drive', key: [ 'KeyQ', '' ], pad: 2 },
	{ id: 'box', label: 'Käigukast (auto / käsi)', g: 'drive', key: [ 'KeyG', '' ], pad: - 1 },
	{ id: 'cam', label: 'Kaamera', g: 'other', key: [ 'KeyC', '' ], pad: 5 },
	{ id: 'reset', label: 'Tagasi teele', g: 'other', key: [ 'KeyR', '' ], pad: 12 },
	{ id: 'map', label: 'Kaart', g: 'other', key: [ 'KeyM', '' ], pad: 8 },
	{ id: 'pause', label: 'Pausimenüü', g: 'other', key: [ 'KeyP', '' ], pad: 9 },
	{ id: 'horn', label: 'Signaal', g: 'other', key: [ 'KeyH', '' ], pad: - 1 },
	{ id: 'photo', label: 'Fotorežiim', g: 'other', key: [ 'KeyV', '' ], pad: - 1 },
	{ id: 'next', label: 'Järgmine lugu', g: 'music', key: [ 'KeyN', '' ], pad: 15 },
	{ id: 'prev', label: 'Eelmine lugu', g: 'music', key: [ '', '' ], pad: 14 },
	{ id: 'play', label: 'Muusika paus / mängi', g: 'music', key: [ '', '' ], pad: - 1 },
	{ id: 'fps', label: 'FPS-näidik', g: 'other', key: [ 'KeyF', '' ], pad: - 1 },
	{ id: 'bug', label: 'Märgi kaardiviga', g: 'other', key: [ 'KeyB', '' ], pad: - 1, dev: true },
];
const BY = Object.fromEntries( ACTIONS.map( a => [ a.id, a ] ) );
// never bound to an action: they are the menus' and the fixed rows' own
const RESERVED = new Set( [ 'Escape', 'Enter', 'NumpadEnter', 'F1', 'Tab', 'MetaLeft', 'MetaRight' ] );
const PAD_RESERVED = new Set( [ 13, 16 ] ); // D-pad down takes the career's offer and the unlocked car, Guide is the system's

// the fixed rows the controls page lists (not editable)
export const FIXED = [
	[ 'Vaata ringi', 'Parem hiireklahv + hiir', 'Parem kang' ],
	[ 'Võta pakkumine (sõit, kuller, uus auto)', 'Enter', 'D-pad ↓' ],
	[ 'Paus', 'Esc', '' ],
	[ 'See leht', 'F1', '' ],
];

const COOKIE = 'trctl';
let map = null; // { id: { key: [ a, b ], pad: n } }
let store = null, onChange = null;

function fresh() { return Object.fromEntries( ACTIONS.map( a => [ a.id, { key: a.key.slice(), pad: a.pad } ] ) ); }

// what differs from the defaults: { id: { k: [ a, b ] } | { p: n } } (small enough for a cookie and the account's prefs)
export function diff() {

	const d = {};
	for ( const a of ACTIONS ) {

		const m = map[ a.id ], o = {};
		if ( m.key[ 0 ] !== a.key[ 0 ] || m.key[ 1 ] !== a.key[ 1 ] ) o.k = m.key;
		if ( m.pad !== a.pad ) o.p = m.pad;
		if ( o.k || o.p !== undefined ) d[ a.id ] = o;

	}

	const t = {};
	for ( const k in TUNE0 ) if ( tune[ k ] !== TUNE0[ k ] ) t[ k ] = tune[ k ];
	if ( Object.keys( t ).length ) d._t = t;
	return d;

}

// lay a diff over the defaults (unknown ids and bad values are dropped)
export function apply( d ) {

	map = fresh();
	if ( ! d || typeof d !== 'object' ) return;
	for ( const [ id, o ] of Object.entries( d ) ) {

		const m = map[ id ];
		if ( id === '_t' || ! m || ! o || typeof o !== 'object' ) continue;
		if ( Array.isArray( o.k ) && o.k.length === 2 && o.k.every( c => typeof c === 'string' && c.length < 24 && ! RESERVED.has( c ) ) ) m.key = o.k.slice();
		if ( Number.isInteger( o.p ) && o.p >= - 1 && o.p < 16 && BY[ id ].pad !== 'stick' && ! PAD_RESERVED.has( o.p ) ) m.pad = o.p;

	}

	applyTune( d._t );

}

function readCookie() {

	try {

		const m = document.cookie.match( new RegExp( '(?:^|; )' + COOKIE + '=([^;]*)' ) );
		return m ? JSON.parse( decodeURIComponent( m[ 1 ] ) ) : null;

	} catch { return null; }

}

function save( sync = true ) {

	const d = diff();
	store.set( 'ctl', d );
	try { document.cookie = `${COOKIE}=${encodeURIComponent( JSON.stringify( d ) )}; max-age=31536000; path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`; } catch { /* no cookies */ }
	if ( sync && onChange ) onChange();

}

export function initControls( o ) {

	store = o.store; onChange = o.onChange;
	const local = store.get( 'ctl', null );
	apply( local || readCookie() );
	if ( ! local ) save( false );
	loadWheel();

}

// from the account (prefsSync): the account wins over the device
export function fromAccount( d ) { apply( d ); save( false ); }
export function reset() { const t = { ...tune }; map = fresh(); tune = t; save(); }

// ---------- reading ----------
export const keyOf = id => map[ id ].key;
export const padOf = id => map[ id ].pad;
export function keyHeld( keys, id ) { const k = map[ id ].key; return ( k[ 0 ] && keys.has( k[ 0 ] ) ) || ( k[ 1 ] && keys.has( k[ 1 ] ) ); }
// the actions a key press triggers
export const dev = { on: false }; // set by main.js when the account may mark map faults (src/devmarks)
export function actionsOfKey( code ) { const r = []; for ( const a of ACTIONS ) if ( map[ a.id ].key.includes( code ) ) r.push( a.id ); return r; }
// pad: value of a held action (0..1), and whether a button was pressed this frame (`ev`: index -> fresh press)
// An analog trigger reports `pressed` from about 12 % of its travel: the old max( value, pressed ? 1 : 0 ) made a millimetre of
// trigger full throttle (Martin, 11 Dec 2026). The value is the truth; `pressed` only counts on a button without one.
export function padValue( gp, id ) { const i = map[ id ].pad; if ( ! Number.isInteger( i ) || i < 0 ) return 0; return btnValue( gp.buttons[ i ] ); }
export function btnValue( b ) { if ( ! b ) return 0; const v = b.value || 0; return v > 0.001 ? Math.min( 1, v ) : b.pressed ? 1 : 0; }
export function padPressed( ev, id ) { const i = map[ id ].pad; return Number.isInteger( i ) && i >= 0 && !! ev[ i ]; }

// ---------- names ----------
const KEYN = { Space: 'Tühik', ShiftLeft: 'Vasak Shift', ShiftRight: 'Parem Shift', ControlLeft: 'Vasak Ctrl', ControlRight: 'Parem Ctrl', AltLeft: 'Alt', AltRight: 'AltGr',
	ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: 'Backspace', CapsLock: 'Caps Lock', Backquote: '§', Minus: '-', Equal: '=', BracketLeft: 'Ü', BracketRight: 'Õ',
	Semicolon: 'Ö', Quote: 'Ä', Backslash: "'", Comma: ',', Period: '.', Slash: '-', IntlBackslash: '<', PageUp: 'PgUp', PageDown: 'PgDn', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End' };
export function keyName( c ) {

	if ( ! c ) return '';
	if ( KEYN[ c ] ) return KEYN[ c ];
	if ( c.startsWith( 'Key' ) ) return c.slice( 3 );
	if ( c.startsWith( 'Digit' ) ) return c.slice( 5 );
	if ( c.startsWith( 'Numpad' ) ) return 'Num ' + c.slice( 6 );
	return c;

}

export function padKind( gp ) { return gp && /054c|playstation|dualsense|dualshock|wireless controller/i.test( gp.id ) ? 'ps' : 'x'; }
export function padName( i, kind = 'x' ) { return i === 'stick' ? 'Vasak kang' : Number.isInteger( i ) && i >= 0 ? ( kind === 'ps' ? PAD_PS : PAD_X )[ i ] || '#' + i : ''; }
export const padNameOf = ( id, kind ) => padName( map[ id ].pad, kind );
export const keyNameOf = id => map[ id ].key.filter( Boolean ).map( keyName ).join( ' / ' );

// ---------- changing a binding ----------
// slot: 0 / 1 = keyboard key, 'pad' = pad button. Returns a note when another action had it (they swap).
export function bind( id, slot, value ) {

	const m = map[ id ];
	let note = null;
	if ( slot === 'pad' ) {

		if ( BY[ id ].pad === 'stick' || PAD_RESERVED.has( value ) ) return null;
		if ( value >= 0 ) for ( const a of ACTIONS ) if ( a.id !== id && map[ a.id ].pad === value ) { map[ a.id ].pad = m.pad; note = a.id; }
		m.pad = value;

	} else {

		if ( value && RESERVED.has( value ) ) return null;
		if ( value ) {

			for ( const a of ACTIONS ) {

				if ( a.id === id ) continue;
				const k = map[ a.id ].key, j = k.indexOf( value );
				if ( j >= 0 ) { k[ j ] = m.key[ slot ] && ! k.includes( m.key[ slot ] ) ? m.key[ slot ] : ''; note = a.id; }

			}

			const other = m.key[ 1 - slot ];
			if ( other === value ) m.key[ 1 - slot ] = '';

		}

		m.key[ slot ] = value;

	}

	save();
	return note;

}

export const labelOf = id => BY[ id ] ? BY[ id ].label : id;
export const isStick = id => BY[ id ] && BY[ id ].pad === 'stick';
export { RESERVED, PAD_RESERVED };


// ---------- pad feel: triggers and the steering stick (Seaded > Kontroller > Pult) ----------
// g* gas trigger, b* brake trigger, s* steering stick: Dz dead zone (nothing below it), Max the travel that already gives full,
// Cv the curve (power: 1 linear, higher = duller at the start). sCv is the stick's cubic share (0 linear .. 1 fully cubic).
// rum = rumble strength. Kept in the same diff as the buttons (`_t`), so it reaches the cookie and the account.
export const TUNE0 = { gDz: 0.04, gMax: 0.95, gCv: 1.6, bDz: 0.04, bMax: 0.95, bCv: 1.8, sDz: 0.12, sMax: 1, sCv: 0.45, rum: 1 };
export const TUNE_LIM = { gDz: [ 0, 0.4 ], gMax: [ 0.5, 1 ], gCv: [ 1, 3.5 ], bDz: [ 0, 0.4 ], bMax: [ 0.5, 1 ], bCv: [ 1, 3.5 ], sDz: [ 0, 0.35 ], sMax: [ 0.6, 1 ], sCv: [ 0, 1 ], rum: [ 0, 1 ] };
export const TUNE_PRESETS = {
	sharp: { gDz: 0.03, gMax: 0.95, gCv: 1, bDz: 0.03, bMax: 0.95, bCv: 1.4 },
	mid: { gDz: TUNE0.gDz, gMax: TUNE0.gMax, gCv: TUNE0.gCv, bDz: TUNE0.bDz, bMax: TUNE0.bMax, bCv: TUNE0.bCv },
	dull: { gDz: 0.08, gMax: 1, gCv: 2.4, bDz: 0.08, bMax: 1, bCv: 2.6 },
};
let tune = { ...TUNE0 };
const clampT = ( k, v ) => Math.max( TUNE_LIM[ k ][ 0 ], Math.min( TUNE_LIM[ k ][ 1 ], v ) );
function applyTune( t ) { tune = { ...TUNE0 }; if ( t && typeof t === 'object' ) for ( const k in TUNE0 ) if ( typeof t[ k ] === 'number' && isFinite( t[ k ] ) ) tune[ k ] = clampT( k, t[ k ] ); }
export const tuneOf = k => tune[ k ];
export function setTune( k, v, sync = true ) { if ( ! ( k in TUNE0 ) ) return; tune[ k ] = clampT( k, Math.round( v * 1000 ) / 1000 ); save( sync ); }
export function setTunes( o ) { for ( const k in o ) if ( k in TUNE0 ) tune[ k ] = clampT( k, o[ k ] ); save(); }
export function resetTune() { tune = { ...TUNE0 }; save(); }
// a 0..1 input through dead zone, full point and curve
export function shape( v, dz, max, cv ) { if ( ! ( v > dz ) ) return 0; return Math.min( 1, ( v - dz ) / Math.max( 0.05, max - dz ) ) ** cv; }
export const padGas = gp => shape( padValue( gp, 'gas' ), tune.gDz, tune.gMax, tune.gCv );
export const padBrake = gp => shape( padValue( gp, 'brake' ), tune.bDz, tune.bMax, tune.bCv );
// the left stick's x (-1..1) -> steering (+ = left)
export function padSteer( ax ) {

	const a = Math.abs( ax );
	if ( ! ( a > tune.sDz ) ) return 0;
	const x = Math.min( 1, ( a - tune.sDz ) / Math.max( 0.05, tune.sMax - tune.sDz ) );
	return - Math.sign( ax ) * ( ( 1 - tune.sCv ) * x + tune.sCv * x * x * x );

}

// ---------- steering wheels and pedals (Seaded > Kontroller > Rool ja pedaalid) ----------
// A wheel (Logitech, Thrustmaster, Fanatec, Moza ...) shows up in the Gamepad API as its own device without the standard
// mapping, the pedals often as another one. Nothing about them is standard, so the player calibrates once: every axis is
// stored as ( device id, axis index ) plus its measured ends. Kept on this device only (store `wheel`): it belongs to the
// hardware, not to the player. Wheel buttons can be bound to any driving action (`btn`).
// ax.steer: { d, a, lo (full left), c (centre), hi (full right) }; pedals: { d, a, r (rest), f (fully pressed) }.
const WHEEL0 = { on: true, ax: {}, deg: 900, lock: 540, pdz: 0.03, gCv: 1, bCv: 1.5, btn: {} };
export const WHEEL_LIM = { deg: [ 180, 1080 ], lock: [ 90, 1080 ], pdz: [ 0, 0.25 ], gCv: [ 1, 3 ], bCv: [ 1, 3 ] };
let wheel = null;
const seen = new Set(); // pedal axes that have moved since the page loaded (some drivers read 0 until the first touch)
export const devKey = gp => ( gp && gp.id || '' ).slice( 0, 96 );
const WHEEL_RE = /wheel|racing|g29|g920|g923|g27|g25|driving force|dfgt|t150|t248|t300|tmx|t500|t-gt|tx racing|thrustmaster|fanatec|csl|clubsport|podium|moza|simucube|simagic|cammus|pedal|heusinkveld|asetek/i;
export const looksLikeWheel = gp => !! gp && ( WHEEL_RE.test( gp.id ) || ( gp.mapping !== 'standard' && gp.axes.length >= 3 && gp.buttons.length >= 12 ) );

function loadWheel() {

	const w = store.get( 'wheel', null );
	wheel = null;
	if ( ! w || typeof w !== 'object' || ! w.ax || ! w.ax.steer ) return;
	wheel = { ...WHEEL0, ...w, ax: { ...w.ax }, btn: { ...( w.btn || {} ) } };

}
function saveWheel() { store.set( 'wheel', wheel ); }
export const wheelCfg = () => wheel;
export const wheelOn = () => !! ( wheel && wheel.on && wheel.ax.steer );
export function setWheel( k, v ) { if ( ! wheel ) return; if ( k === 'on' ) wheel.on = !! v; else if ( WHEEL_LIM[ k ] ) wheel[ k ] = Math.max( WHEEL_LIM[ k ][ 0 ], Math.min( WHEEL_LIM[ k ][ 1 ], v ) ); saveWheel(); }
export function setWheelAxes( ax ) { wheel = { ...WHEEL0, ...( wheel || {} ), ax, on: true }; saveWheel(); }
export function clearWheel() { wheel = null; store.set( 'wheel', null ); }
export function bindWheel( id, b ) {

	if ( ! wheel || ! BY[ id ] ) return null;
	let note = null;
	if ( b ) for ( const k in wheel.btn ) if ( k !== id && wheel.btn[ k ].d === b.d && wheel.btn[ k ].i === b.i ) { delete wheel.btn[ k ]; note = k; }
	if ( b ) wheel.btn[ id ] = b; else delete wheel.btn[ id ];
	saveWheel();
	return note;

}
// device ids the wheel uses: the pad is never picked from them
export function wheelDevs() { const s = new Set(); if ( wheelOn() ) { for ( const k in wheel.ax ) if ( wheel.ax[ k ] ) s.add( wheel.ax[ k ].d ); for ( const k in wheel.btn ) s.add( wheel.btn[ k ].d ); } return s; }
// the gamepad that drives the menus and the pad controls: the first connected one that is not part of the wheel set-up,
// a standard-mapped one first (a wheel without a set-up is still never taken over a real pad)
export function pickPad( list ) {

	const devs = wheelDevs(), ok = [ ...list ].filter( g => g && g.connected && ! devs.has( devKey( g ) ) );
	return ok.find( g => g.mapping === 'standard' && ! looksLikeWheel( g ) ) || ok.find( g => g.mapping === 'standard' ) || ok.find( g => ! looksLikeWheel( g ) ) || null;

}

function gpOf( list, d ) { for ( const g of list ) if ( g && g.connected && devKey( g ) === d ) return g; return null; }
export function axisVal( list, x ) { const g = x && gpOf( list, x.d ); return g ? g.axes[ x.a ] : undefined; }
// steering -1 (full right) .. 1 (full left) as the drive model wants it, the wheel's own rotation against the in-game lock
export function steerNorm( v, x ) {

	const r = v - x.c, R = x.hi - x.c, L = x.lo - x.c;
	const n = r * R >= 0 ? ( Math.abs( R ) < 1e-3 ? 0 : r / R ) : ( Math.abs( L ) < 1e-3 ? 0 : - r / L );
	return Math.max( - 1, Math.min( 1, n ) );

}
export function pedalNorm( v, x ) { const span = x.f - x.r; return Math.abs( span ) < 1e-3 ? 0 : Math.max( 0, Math.min( 1, ( v - x.r ) / span ) ); }
function pedal( list, x, cv ) {

	const v = axisVal( list, x );
	if ( v === undefined ) return 0;
	const key = x.d + '#' + x.a;
	if ( v !== 0 ) seen.add( key ); else if ( ! seen.has( key ) && Math.abs( x.r ) > 0.5 ) return 0; // untouched pedal read as 0
	return shape( pedalNorm( v, x ), wheel.pdz, 1, cv );

}

const wPrev = {};
// once a frame while driving: { steer, gas, brake, clutch, hand, held( id ), pressed( id ) } or null without a usable wheel
export function wheelRead() {

	if ( ! wheelOn() || ! navigator.getGamepads ) return null;
	const list = [ ...navigator.getGamepads() ], ax = wheel.ax;
	const sv = axisVal( list, ax.steer );
	if ( sv === undefined ) return null;
	const n = steerNorm( sv, ax.steer ); // -1 left .. 1 right
	const turn = n * wheel.deg / 2, half = Math.max( 45, Math.min( wheel.deg, wheel.lock ) / 2 );
	const steer = - Math.max( - 1, Math.min( 1, Math.abs( n ) < 0.004 ? 0 : turn / half ) );
	const held = {}, pressed = {};
	for ( const id in wheel.btn ) {

		const b = wheel.btn[ id ], g = gpOf( list, b.d ), k = b.d + '#' + b.i;
		const on = !! ( g && g.buttons[ b.i ] && g.buttons[ b.i ].pressed );
		held[ id ] = on; pressed[ id ] = on && ! wPrev[ k ]; wPrev[ k ] = on;

	}

	return {
		steer,
		gas: ax.gas ? pedal( list, ax.gas, wheel.gCv ) : 0,
		brake: ax.brake ? pedal( list, ax.brake, wheel.bCv ) : 0,
		clutch: ax.clutch ? pedal( list, ax.clutch, 1 ) : 0,
		hand: ax.hand ? pedal( list, ax.hand, 1 ) : 0,
		held: id => !! held[ id ], pressed: id => !! pressed[ id ],
	};

}
