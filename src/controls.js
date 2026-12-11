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

	return d;

}

// lay a diff over the defaults (unknown ids and bad values are dropped)
export function apply( d ) {

	map = fresh();
	if ( ! d || typeof d !== 'object' ) return;
	for ( const [ id, o ] of Object.entries( d ) ) {

		const m = map[ id ];
		if ( ! m || ! o || typeof o !== 'object' ) continue;
		if ( Array.isArray( o.k ) && o.k.length === 2 && o.k.every( c => typeof c === 'string' && c.length < 24 && ! RESERVED.has( c ) ) ) m.key = o.k.slice();
		if ( Number.isInteger( o.p ) && o.p >= - 1 && o.p < 16 && BY[ id ].pad !== 'stick' && ! PAD_RESERVED.has( o.p ) ) m.pad = o.p;

	}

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

}

// from the account (prefsSync): the account wins over the device
export function fromAccount( d ) { apply( d ); save( false ); }
export function reset() { map = fresh(); save(); }

// ---------- reading ----------
export const keyOf = id => map[ id ].key;
export const padOf = id => map[ id ].pad;
export function keyHeld( keys, id ) { const k = map[ id ].key; return ( k[ 0 ] && keys.has( k[ 0 ] ) ) || ( k[ 1 ] && keys.has( k[ 1 ] ) ); }
// the actions a key press triggers
export function actionsOfKey( code ) { const r = []; for ( const a of ACTIONS ) if ( map[ a.id ].key.includes( code ) ) r.push( a.id ); return r; }
// pad: value of a held action (0..1), and whether a button was pressed this frame (`ev`: index -> fresh press)
export function padValue( gp, id ) { const i = map[ id ].pad; if ( ! Number.isInteger( i ) || i < 0 ) return 0; const b = gp.buttons[ i ]; return b ? Math.max( b.value || 0, b.pressed ? 1 : 0 ) : 0; }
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
