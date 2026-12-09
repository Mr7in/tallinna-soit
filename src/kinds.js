// One colour language for everything a player can drive to (Martin, 9 Dec 2026: "every kind of place its own colour, on the
// light pillars, the maps, the menus and the leaderboards, so you can find your way by colour"). The pillar in the city, its
// label, the minimap / big map marker, the discipline tile, the event card and the leaderboard row all read their colour here.
// Colour never works alone: every kind also has its own icon (colour-blind players, and the label names the kind in words).
// Yellow is the fuel stations' (Martin's pick); the menu focus stays the warmer --ui-focus.

export const KINDS = {
	circuit: { col: '#9b6bff', name: 'Ringrada', act: 'Peatu ringis, et alustada' },
	gym: { col: '#2fd6d0', name: 'Gymkhana', act: 'Peatu ringis, et alustada' },
	sprint: { col: '#43d16a', name: 'Sprint', act: 'Peatu ringis, et alustada' },
	drift: { col: '#ff4f9a', name: 'Drift', act: 'Peata auto ala sees: 3-2-1 ja 4 minutit' },
	view: { col: '#3b9dff', name: 'Vaatekoht', act: 'Peatu ringi keskel' },
	jump: { col: '#f4f7fb', name: 'Hüpe', act: 'Peatu ringis: auto viiakse torni tippu' }, // white: the ski jump (src/skijump.js)
	fuel: { col: '#ffc400', name: 'Tankla', act: 'Peatu katuse all' },
	food: { col: '#ff7a1a', name: 'Söögikoht', act: 'Peatu söögikoha ees' },
	courier: { col: '#ff7a1a', name: 'Kuller', act: 'Vii toit kliendile' },
	token: { col: '#3b9dff', name: 'Tallinna märk', act: 'Sõida märgist läbi' },
};

export const DONE_COL = '#9aa3ae'; // a place you have already been to (viewpoints, fuel stations, food places): grey, not green

export const kindCol = ( k, done = false ) => done ? DONE_COL : ( KINDS[ k ] || KINDS.circuit ).col;

// the icons (48 x 48, stroked with currentColor like the menu's)
const P = {
	circuit: '<path d="M10 34C5 24 12 10 24 10s15 4 14 12-8 6-8 12 8 6 8 6"/>',
	sprint: '<circle cx="10" cy="36" r="4"/><circle cx="38" cy="12" r="4"/><path d="M13 33Q30 30 24 24T35 15" stroke-dasharray="4 3.5"/>',
	gym: '<path d="M19 9h10l8 27H11zM15.5 21h17M13 30h22M6 40h36"/>',
	drift: '<circle cx="24" cy="24" r="16" stroke-dasharray="4 3.5"/><path d="M13 32Q22 10 36 28"/><path d="M33 22l3 6-6 1"/>',
	view: '<path d="M24 43C12 29 11 14 24 7c13 7 12 22 0 36z"/><circle cx="24" cy="21" r="5"/>',
	jump: '<path d="M8 9v6l14 14h6M6 40c10-2 20-8 32-22"/><circle cx="38" cy="10" r="3"/>',
	fuel: '<rect x="9" y="8" width="20" height="32" rx="2.5"/><path d="M13 14h12v8H13zM6 40h26M29 26h4a3 3 0 0 1 3 3v6a3 3 0 0 0 6 0V18l-5-5"/>',
	food: '<path d="M8 22a16 11 0 0 1 32 0z"/><path d="M7 27h34M9 33h30a3 3 0 0 1-3 4H12a3 3 0 0 1-3-4z"/>',
	courier: '<rect x="8" y="14" width="22" height="18" rx="2"/><path d="M30 20h6l5 6v6H30M14 36a3 3 0 1 0 0.1 0M34 36a3 3 0 1 0 0.1 0"/>',
	token: '<path d="M10 8h28v14c0 10-6 16-14 20C16 38 10 32 10 22z"/>',
};
P.step = P.view;

export const kindIcon = k => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${P[ k ] || P.circuit}</svg>`;

// CSS: --k-<kind> on :root, and [data-k=<kind>] sets --k for the element and its children (ui.css uses var(--k))
export function kindCSS() {

	if ( typeof document === 'undefined' || document.getElementById( 'kind-css' ) ) return;
	const s = document.createElement( 'style' );
	s.id = 'kind-css';
	s.textContent = ':root{' + Object.entries( KINDS ).map( ( [ k, v ] ) => `--k-${k}:${v.col};` ).join( '' ) + `--k-done:${DONE_COL};}` +
		Object.keys( KINDS ).map( k => `[data-k="${k}"]{--k:var(--k-${k})}` ).join( '' ) + '[data-k="done"]{--k:var(--k-done)}';
	document.head.append( s );

}
