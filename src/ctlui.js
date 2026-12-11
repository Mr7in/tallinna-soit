// The controls page (Seaded > Juhtimine and the pause menu's "Nupud"): every driving action with its two keys and its pad
// button, each a button: press it, then the new key or pad button (Esc cancels, Backspace / Delete clears). Another action
// that had the key gives it up (they swap) and a toast says so. Fixed rows (sticks, Esc, Enter, F1) are listed, not editable.
import * as C from './controls.js';

const GROUPS = [ [ 'drive', 'Sõit' ], [ 'other', 'Muu' ], [ 'music', 'Muusika' ] ];

export function initCtlUI( { t, toast, padKind } ) {

	const roots = [];
	let wait = null; // { id, slot, el, prev: pad buttons pressed when it began, t0 }

	function render( root ) {

		const kind = padKind();
		let h = `<div class="ctl-head"><span></span><span>${t( 'Klaviatuur' )}</span><span></span><span>${t( 'Pult' )}</span></div>`;
		for ( const [ g, name ] of GROUPS ) {

			h += `<h4 class="ctl-g">${t( name )}</h4>`;
			for ( const a of C.ACTIONS.filter( x => x.g === g ) ) {

				const k = C.keyOf( a.id );
				const cell = ( s, txt ) => `<button type="button" class="ctl-k nav${txt ? '' : ' empty'}" data-id="${a.id}" data-s="${s}">${txt || '—'}</button>`;
				h += `<div class="ctl-row"><span class="ctl-l">${t( a.label )}</span>${cell( 0, t( C.keyName( k[ 0 ] ) ) )}${cell( 1, t( C.keyName( k[ 1 ] ) ) )}`;
				h += C.isStick( a.id ) ? `<span class="ctl-k fixed">${t( 'Vasak kang' )}</span>` : cell( 'pad', C.padNameOf( a.id, kind ) );
				h += '</div>';

			}

		}

		h += `<h4 class="ctl-g">${t( 'Alati' )}</h4>`;
		for ( const [ l, k, p ] of C.FIXED ) h += `<div class="ctl-row"><span class="ctl-l">${t( l )}</span><span class="ctl-k fixed wide">${t( k )}</span><span class="ctl-k fixed">${t( p ) || '—'}</span></div>`;
		h += `<p class="ctl-tip">${t( 'Vajuta lahtrit, siis uut klahvi või puldi nuppu. Esc katkestab, Backspace tühjendab. Seaded jäävad meelde selles seadmes ja sinu kontol.' )}</p>`;
		h += `<div class="acts"><button type="button" class="act nav ctl-reset">${t( 'Taasta vaikimisi' )}</button></div>`;
		root.innerHTML = h;

	}

	function refresh() { for ( const r of roots ) if ( r.isConnected ) render( r ); }

	function stop( keepFocus ) {

		if ( ! wait ) return;
		const { id, slot } = wait;
		wait = null;
		refresh();
		if ( keepFocus ) for ( const r of roots ) { const el = r.querySelector( `[data-id="${id}"][data-s="${slot}"]` ); if ( el && el.offsetParent ) keepFocus( el ); }

	}

	let refocus = null;
	function done( value ) {

		const { id, slot } = wait;
		const note = C.bind( id, slot === 'pad' ? 'pad' : + slot, value );
		if ( note ) toast( `${t( C.labelOf( note ) )}: ${t( 'vahetatud' )}` );
		stop( refocus );

	}

	function begin( el ) {

		if ( wait ) stop();
		const gp = navigator.getGamepads ? [ ...navigator.getGamepads() ].find( g => g && g.connected ) : null;
		wait = { id: el.dataset.id, slot: el.dataset.s, t0: performance.now(), prev: gp ? gp.buttons.map( b => b.pressed ) : [] };
		el.classList.add( 'wait' );
		el.textContent = t( wait.slot === 'pad' ? 'Vajuta puldi nuppu…' : 'Vajuta klahvi…' );

	}

	// keys while waiting: before every other key handler
	addEventListener( 'keydown', e => {

		if ( e.code === 'F1' ) return;
		if ( ! wait ) return;
		e.preventDefault(); e.stopImmediatePropagation();
		if ( e.repeat ) return;
		if ( e.code === 'Escape' ) return stop( refocus );
		if ( e.code === 'Backspace' || e.code === 'Delete' ) return done( wait.slot === 'pad' ? - 1 : '' );
		if ( wait.slot === 'pad' ) return; // a pad cell waits for the pad
		if ( C.RESERVED.has( e.code ) ) { toast( t( 'See klahv on menüüde jaoks' ) ); return; }
		done( e.code );

	}, true );
	addEventListener( 'pointerdown', e => { if ( wait && ! e.target.closest( '.ctl-k' ) ) stop(); }, true );

	return {
		mount( root ) { roots.push( root ); render( root ); root.addEventListener( 'click', e => {

			const b = e.target.closest( 'button' );
			if ( ! b ) return;
			if ( b.classList.contains( 'ctl-reset' ) ) { C.reset(); refresh(); toast( t( 'Nupud taastatud' ) ); return; }
			if ( b.classList.contains( 'ctl-k' ) && b.dataset.id ) begin( b );

		} ); },
		refresh,
		setRefocus( f ) { refocus = f; },
		get waiting() { return !! wait; },
		// the pad while waiting (main.js pollPad, before anything else reads it): true = the pad is taken this frame
		pad( gp ) {

			if ( ! wait ) return false;
			if ( performance.now() - wait.t0 > 8000 ) { stop( refocus ); return true; }
			const now = gp.buttons.map( b => b.pressed );
			const i = now.findIndex( ( p, j ) => p && ! wait.prev[ j ] );
			wait.prev = now;
			if ( i < 0 ) return true;
			if ( wait.slot !== 'pad' ) { if ( i === 1 ) stop( refocus ); return true; } // B cancels a key cell
			if ( C.PAD_RESERVED.has( i ) ) { toast( t( 'See nupp on menüüde jaoks' ) ); return true; }
			done( i );
			return true;

		},
	};

}
