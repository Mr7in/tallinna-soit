// The controller page (Seaded > Kontroller and the pause menu's "Kontroller"), three pages:
//  - Nupud: every driving action with its two keys and its pad button, each a button: press it, then the new key or pad button
//    (Esc cancels, Backspace / Delete clears). Another action that had the key gives it up (they swap) and a toast says so.
//    Fixed rows (sticks, Esc, Enter, F1) are listed, not editable.
//  - Pult: the triggers' and the steering stick's dead zone, full point and curve, rumble strength, three presets, with live
//    meters (what the trigger reads and what the car gets) so the feel can be set while pressing (Martin, 11 Dec 2026: the
//    throttle went full at a millimetre of trigger).
//  - Rool ja pedaalid: a calibration wizard for any wheel and pedals the Gamepad API sees (steering ends, each pedal's rest and
//    full travel, optional clutch and handbrake axes), wheel rotation against the in-game lock, pedal curves, wheel buttons.
import * as C from './controls.js';

const GROUPS = [ [ 'drive', 'Sõit' ], [ 'other', 'Muu' ], [ 'music', 'Muusika' ] ];
const SUBS = [ [ 'keys', 'Nupud' ], [ 'pad', 'Pult' ], [ 'wheel', 'Rool ja pedaalid' ] ];
const pct = v => Math.round( v * 100 ) + ' %';
const num = v => ( Math.round( v * 10 ) / 10 ).toFixed( 1 );
// sliders: key, label, min, max, step, format. src 't' = pad tune, 'w' = wheel
const PAD_SL = [
	[ 'Gaasipäästik', [ [ 'gDz', 'Surnud tsoon', pct ], [ 'gMax', 'Täisgaas juba', pct ], [ 'gCv', 'Kõver (1 = lineaarne, rohkem = tuimem)', num ] ] ],
	[ 'Piduripäästik', [ [ 'bDz', 'Surnud tsoon', pct ], [ 'bMax', 'Täispidur juba', pct ], [ 'bCv', 'Kõver (1 = lineaarne, rohkem = tuimem)', num ] ] ],
	[ 'Rool (vasak kang)', [ [ 'sDz', 'Surnud tsoon', pct ], [ 'sMax', 'Täispööre juba', pct ], [ 'sCv', 'Tuimus keskel (0 = lineaarne)', pct ] ] ],
	[ 'Vibratsioon', [ [ 'rum', 'Tugevus', pct ] ] ],
];
const STEP = { gDz: 0.01, gMax: 0.01, gCv: 0.1, bDz: 0.01, bMax: 0.01, bCv: 0.1, sDz: 0.01, sMax: 0.01, sCv: 0.05, rum: 0.05, deg: 10, lock: 10, pdz: 0.01 };
const deg = v => Math.round( v ) + '°';
const WHEEL_SL = [ [ 'deg', 'Rooli pöördenurk (nagu rooli draiveris)', deg ], [ 'lock', 'Täislukk mängus (rooli pööre)', deg ],
	[ 'pdz', 'Pedaalide surnud tsoon', pct ], [ 'gCv', 'Gaasipedaali kõver', num ], [ 'bCv', 'Piduripedaali kõver', num ] ];
const W_BTN = [ 'up', 'down', 'hand', 'nitro', 'spin', 'clutch', 'cam', 'reset', 'map', 'pause', 'box', 'horn', 'next', 'prev' ];
// calibration steps: id, text, skippable
const CAL = [
	[ 'centre', 'Keera rool keskele, jäta pedaalid lahti ja vajuta Alusta.', false ],
	[ 'left', 'Keera rool täiesti vasakule ja hoia.', false ],
	[ 'right', 'Nüüd täiesti paremale ja hoia.', false ],
	[ 'gas', 'Vajuta gaasipedaal põhja ja lase lahti.', false ],
	[ 'brake', 'Vajuta piduripedaal põhja ja lase lahti.', false ],
	[ 'clutch', 'Vajuta siduripedaal põhja ja lase lahti (pole siduripedaali: jäta vahele).', true ],
	[ 'hand', 'Tõmba käsipidurikang lõpuni ja lase lahti (pole kangi: jäta vahele).', true ],
];

export function initCtlUI( { t, toast, padKind } ) {

	const roots = [];
	let wait = null; // { id, slot, el, prev: pad buttons pressed when it began, t0 }
	let sub = 'keys';
	let cal = null; // calibration: { i, base: { key: v }, ax: {}, track, st }

	const pads = () => navigator.getGamepads ? [ ...navigator.getGamepads() ].filter( g => g && g.connected ) : [];
	const pad = () => C.pickPad( pads() );

	// ---------- pages ----------
	function keysPage() {

		const kind = padKind();
		let h = `<div class="ctl-head"><span></span><span>${t( 'Klaviatuur' )}</span><span></span><span>${t( 'Pult' )}</span></div>`;
		for ( const [ g, name ] of GROUPS ) {

			h += `<h4 class="ctl-g">${t( name )}</h4>`;
			for ( const a of C.ACTIONS.filter( x => x.g === g && ( ! x.dev || C.dev.on ) ) ) {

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
		return h;

	}

	const meter = ( k, label, mid ) => `<div class="ctl-m${mid ? ' mid' : ''}" data-m="${k}"><span class="ctl-l">${t( label )}</span><i class="bar"><b class="raw"></b><b class="out"></b></i><em>—</em></div>`;
	const slider = ( src, k, label, fmt, lim, v ) => `<div class="ctl-sl nav" tabindex="0" data-src="${src}" data-k="${k}"><span class="ctl-l">${t( label )}</span>`
		+ `<input type="range" min="${lim[ 0 ]}" max="${lim[ 1 ]}" step="${STEP[ k ]}" value="${v}" tabindex="-1"><em>${fmt( v )}</em></div>`;

	function padPage() {

		const gp = pad();
		let h = `<p class="ctl-tip top">${gp ? t( 'Ühendatud' ) + ': <b>' + esc( gp.id.replace( /\s*\(.*$/, '' ) ) + '</b>' : t( 'Pulti ei leitud. Ühenda pult ja vajuta mõnda nuppu.' )}</p>`;
		h += `<h4 class="ctl-g">${t( 'Tundlikkus' )}</h4><div class="ctl-pre">`;
		for ( const [ p, l ] of [ [ 'sharp', 'Tundlik' ], [ 'mid', 'Vaikimisi' ], [ 'dull', 'Tuim' ] ] ) h += `<button type="button" class="nav" data-pre="${p}" aria-pressed="${presetOn( p )}">${t( l )}</button>`;
		h += '</div>';
		h += `<h4 class="ctl-g">${t( 'Proovi: vajuta päästikuid' )}</h4>`;
		h += meter( 'gas', 'Gaas' ) + meter( 'brake', 'Pidur' ) + meter( 'steer', 'Rool', true );
		for ( const [ g, rows ] of PAD_SL ) {

			h += `<h4 class="ctl-g">${t( g )}</h4>`;
			for ( const [ k, l, f ] of rows ) h += slider( 't', k, l, f, C.TUNE_LIM[ k ], C.tuneOf( k ) );

		}

		h += `<p class="ctl-tip">${t( 'Hall riba näitab, kui palju päästikut vajutad, kollane, kui palju auto sellest saab. Tuimem kõver annab päästiku alguses vähem gaasi ja pidurit.' )}</p>`;
		h += `<div class="acts"><button type="button" class="act nav ctl-treset">${t( 'Taasta vaikimisi' )}</button></div>`;
		return h;

	}

	function presetOn( p ) { const o = C.TUNE_PRESETS[ p ]; return Object.keys( o ).every( k => Math.abs( C.tuneOf( k ) - o[ k ] ) < 1e-3 ); }

	function wheelPage() {

		if ( cal ) return calPage();
		const w = C.wheelCfg();
		const list = pads().filter( g => C.looksLikeWheel( g ) || g.mapping !== 'standard' );
		let h = '';
		if ( ! w ) {

			h += `<p class="ctl-tip top">${t( 'Rool ja pedaalid (Logitech, Thrustmaster, Fanatec, Moza jt) töötavad brauseris nagu pult. Ühenda need, vajuta rooli mõnda nuppu ja seadista üks kord: mäng õpib, kus rool ja iga pedaal on.' )}</p>`;
			h += `<h4 class="ctl-g">${t( 'Leitud seadmed' )}</h4>`;
			h += list.length ? list.map( g => `<div class="ctl-dev">${esc( g.id )}</div>` ).join( '' ) : `<div class="ctl-dev none">${t( 'Rooli ei leitud. Ühenda see ja vajuta rooli mõnda nuppu.' )}</div>`;
			h += `<div class="acts"><button type="button" class="act primary nav ctl-cal">${t( 'Seadista rool' )}</button></div>`;
			return h;

		}

		const devs = [ ...new Set( Object.values( w.ax ).filter( Boolean ).map( x => x.d ) ) ];
		const live = devs.every( d => pads().some( g => C.devKey( g ) === d ) );
		h += `<div class="ctl-sl nav ctl-on" tabindex="0"><span class="ctl-l">${t( 'Rool kasutusel' )}</span><b class="cur">${t( w.on ? 'Sees' : 'Väljas' )}</b></div>`;
		h += `<p class="ctl-tip top">${devs.map( d => esc( d.replace( /\s*\(.*$/, '' ) ) ).join( ' + ' )}${live ? '' : ' · <b class="warn">' + t( 'pole ühendatud' ) + '</b>'}</p>`;
		h += `<h4 class="ctl-g">${t( 'Proovi' )}</h4>`;
		h += meter( 'wsteer', 'Rool', true ) + meter( 'wgas', 'Gaas' ) + meter( 'wbrake', 'Pidur' );
		if ( w.ax.clutch ) h += meter( 'wclutch', 'Sidur' );
		if ( w.ax.hand ) h += meter( 'whand', 'Käsipidur' );
		h += `<h4 class="ctl-g">${t( 'Rool ja pedaalid' )}</h4>`;
		for ( const [ k, l, f ] of WHEEL_SL ) h += slider( 'w', k, l, f, C.WHEEL_LIM[ k ], w[ k ] );
		h += `<p class="ctl-tip">${t( 'Pöördenurk peab olema sama mis rooli draiveris (Logitech G HUB, Thrustmasteri paneel, Fanatec). Täislukk: kui palju rooli keerata, et auto rattad oleks täiesti pööratud. Väiksem number = kiirem rool.' )}</p>`;
		h += `<h4 class="ctl-g">${t( 'Rooli nupud' )}</h4>`;
		for ( const id of W_BTN ) {

			const b = w.btn[ id ];
			h += `<div class="ctl-row w"><span class="ctl-l">${t( C.labelOf( id ) )}</span><button type="button" class="ctl-k nav${b ? '' : ' empty'}" data-id="${id}" data-s="wbtn">${b ? t( 'Nupp' ) + ' ' + ( b.i + 1 ) : '—'}</button></div>`;

		}

		h += `<p class="ctl-tip">${t( 'Vajuta lahtrit, siis rooli nuppu või käiguvahetuslabat. Brauser ei edasta roolile jõutagasisidet (force feedback): rool on ilma vastujõuta.' )}</p>`;
		h += `<div class="acts two"><button type="button" class="act nav ctl-cal">${t( 'Kalibreeri uuesti' )}</button><button type="button" class="act nav ctl-wdel">${t( 'Eemalda rool' )}</button></div>`;
		return h;

	}

	function calPage() {

		const [ id, txt, skip ] = CAL[ cal.i ];
		let h = `<div class="ctl-cal-box"><small>${t( 'Seadistamine' )} ${cal.i + 1} / ${CAL.length}</small><p>${t( txt )}</p>`;
		h += `<i class="bar"><b class="out" data-cal></b></i><em class="ctl-cal-st" data-calst>${t( id === 'centre' ? '' : 'Ootan…' )}</em>`;
		h += '<div class="acts two">';
		if ( id === 'centre' ) h += `<button type="button" class="act primary nav ctl-go">${t( 'Alusta' )}</button>`;
		if ( skip ) h += `<button type="button" class="act nav ctl-skip">${t( 'Jäta vahele' )}</button>`;
		h += `<button type="button" class="act nav ctl-stop">${t( 'Katkesta' )}</button></div></div>`;
		return h;

	}

	function render( root ) {

		let h = `<div class="tabs ctl-tabs" role="tablist">${SUBS.map( ( [ k, l ] ) => `<button type="button" class="tab nav" role="tab" data-sub="${k}" aria-selected="${k === sub}">${t( l )}</button>` ).join( '' )}</div>`;
		h += `<div class="ctl-body" data-sub="${sub}">${sub === 'pad' ? padPage() : sub === 'wheel' ? wheelPage() : keysPage()}</div>`;
		root.innerHTML = h;
		// pad / arrows left and right on a slider row move it (main.js navSide calls `_side`)
		for ( const r of root.querySelectorAll( '.ctl-sl' ) ) {

			if ( r.classList.contains( 'ctl-on' ) ) { r._side = () => toggleWheel(); continue; }
			const inp = r.querySelector( 'input' ), k = r.dataset.k, src = r.dataset.src;
			const set = v => {

				v = Math.max( + inp.min, Math.min( + inp.max, v ) );
				inp.value = v;
				if ( src === 't' ) C.setTune( k, v ); else C.setWheel( k, v );
				const row = [ ...PAD_SL.flatMap( g => g[ 1 ] ), ...WHEEL_SL ].find( x => x[ 0 ] === k );
				r.querySelector( 'em' ).textContent = row[ 2 ]( v );
				if ( src === 't' ) for ( const b of root.querySelectorAll( '[data-pre]' ) ) b.setAttribute( 'aria-pressed', presetOn( b.dataset.pre ) );

			};

			inp.oninput = () => set( + inp.value );
			inp.onkeydown = e => e.stopPropagation();
			r._side = d => set( + inp.value + d * STEP[ k ] );

		}

	}

	function esc( s ) { return String( s ).replace( /[&<>"]/g, c => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] ); }
	const shown = () => roots.filter( r => r.isConnected && r.offsetParent );
	function refresh() { for ( const r of roots ) if ( r.isConnected ) render( r ); }
	function refreshKeep( sel ) {

		const had = shown().some( r => r.contains( document.activeElement ) || r.querySelector( '.focus' ) );
		refresh();
		if ( had && refocus ) for ( const r of shown() ) { const el = r.querySelector( sel ); if ( el ) { refocus( el ); break; } }

	}

	function toggleWheel() { const w = C.wheelCfg(); if ( ! w ) return; C.setWheel( 'on', ! w.on ); refreshKeep( '.ctl-on' ); }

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
		const note = slot === 'wbtn' ? C.bindWheel( id, value ) : C.bind( id, slot === 'pad' ? 'pad' : + slot, value );
		if ( note ) toast( `${t( C.labelOf( note ) )}: ${t( 'vahetatud' )}` );
		stop( refocus );

	}

	function begin( el ) {

		if ( wait ) stop();
		const gp = pad();
		const all = {};
		for ( const g of pads() ) all[ C.devKey( g ) ] = g.buttons.map( b => b.pressed );
		wait = { id: el.dataset.id, slot: el.dataset.s, t0: performance.now(), prev: gp ? gp.buttons.map( b => b.pressed ) : [], all };
		el.classList.add( 'wait' );
		el.textContent = t( wait.slot === 'pad' ? 'Vajuta puldi nuppu…' : wait.slot === 'wbtn' ? 'Vajuta rooli nuppu…' : 'Vajuta klahvi…' );

	}

	// ---------- calibration ----------
	function snapshot() { const o = {}; for ( const g of pads() ) g.axes.forEach( ( v, a ) => { o[ C.devKey( g ) + '\u0001' + a ] = v; } ); return o; }
	const split = k => { const i = k.lastIndexOf( '\u0001' ); return { d: k.slice( 0, i ), a: + k.slice( i + 1 ) }; };
	const used = () => new Set( Object.values( cal.ax ).filter( Boolean ).map( x => x.d + '\u0001' + x.a ) );
	function calStart() { cal = { i: 0, ax: {}, base: null, track: null }; refreshKeep( '.ctl-go' ); }
	function calNext() {

		cal.i ++;
		cal.track = null;
		cal.st = 0;
		if ( cal.i >= CAL.length ) {

			C.setWheelAxes( cal.ax );
			cal = null;
			toast( t( 'Rool seadistatud' ) );
			refreshKeep( '.ctl-on' );
			return;

		}

		refreshKeep( CAL[ cal.i ][ 2 ] ? '.ctl-skip' : '.ctl-stop' );

	}

	function calTick( now ) {

		const [ id ] = CAL[ cal.i ];
		if ( id === 'centre' ) return;
		const cur = snapshot(), u = used();
		let status = '', fill = 0;
		if ( id === 'left' || id === 'right' ) {

			// the axis that moved furthest from the centre snapshot, held still at its end for half a second
			let best = null, bd = 0;
			if ( id === 'right' ) { const s = cal.ax.steer, k = s.d + '\u0001' + s.a; best = k; bd = Math.abs( ( cur[ k ] ?? s.c ) - s.c ); }
			else for ( const k in cur ) { const d = Math.abs( cur[ k ] - ( cal.base[ k ] ?? 0 ) ); if ( d > bd ) { bd = d; best = k; } }
			const v = cur[ best ];
			const ok = id === 'left' ? bd > 0.4 : bd > 0.4 && ( v - cal.ax.steer.c ) * ( cal.ax.steer.lo - cal.ax.steer.c ) < 0;
			fill = Math.min( 1, bd );
			if ( ok ) {

				const tr = cal.track;
				if ( ! tr || tr.k !== best || Math.abs( tr.v - v ) > 0.02 ) cal.track = { k: best, v, t: now };
				else if ( now - tr.t > 500 ) {

					const { d, a } = split( best );
					if ( id === 'left' ) cal.ax.steer = { d, a, c: cal.base[ best ] ?? 0, lo: v, hi: - v };
					else cal.ax.steer.hi = v;
					return calNext();

				}

				status = t( 'Hoia…' );

			} else { cal.track = null; status = t( 'Ootan…' ); }

		} else {

			// pedals: every unused axis's range over this step (an axis that read exactly 0 at the start is not seeded with
			// that 0: some drivers report 0 until the pedal is first touched); done when the axis with the widest range has
			// come to rest far from its other end
			const tr = cal.track || ( cal.track = { mm: {}, still: null } );
			for ( const k in cur ) {

				if ( u.has( k ) ) continue;
				const v = cur[ k ], m = tr.mm[ k ];
				if ( ! m ) { if ( v !== 0 ) tr.mm[ k ] = { lo: v, hi: v }; continue; }
				m.lo = Math.min( m.lo, v ); m.hi = Math.max( m.hi, v );

			}

			let best = null, br = 0;
			for ( const k in tr.mm ) { const r = tr.mm[ k ].hi - tr.mm[ k ].lo; if ( r > br ) { br = r; best = k; } }
			fill = Math.min( 1, br / 1.6 );
			status = t( 'Ootan…' );
			if ( best && br >= 0.6 ) {

				const v = cur[ best ], m = tr.mm[ best ], far = Math.abs( m.hi - v ) > Math.abs( m.lo - v ) ? m.hi : m.lo;
				if ( Math.abs( far - v ) >= 0.6 ) {

					if ( ! tr.still || tr.still.k !== best || Math.abs( tr.still.v - v ) > 0.02 ) tr.still = { k: best, v, t: now };
					else if ( now - tr.still.t > 400 ) { const { d, a } = split( best ); cal.ax[ id ] = { d, a, r: v, f: far }; return calNext(); }
					status = t( 'Lase lahti…' );

				} else status = t( 'Hoia põhjas, siis lase lahti' );

			}

		}

		for ( const r of shown() ) {

			const b = r.querySelector( '[data-cal]' ), s = r.querySelector( '[data-calst]' );
			if ( b ) b.style.width = ( fill * 100 ).toFixed( 0 ) + '%';
			if ( s && s.textContent !== status ) s.textContent = status;

		}

	}

	// ---------- live meters, waits on the wheel, calibration: while a page is on screen ----------
	function setMeter( r, k, raw, out, txt, mid ) {

		const m = r.querySelector( `[data-m="${k}"]` );
		if ( ! m ) return;
		const [ a, b ] = m.querySelectorAll( 'b' );
		if ( mid ) {

			// centre meter: -1 (right) .. 1 (left) drawn left to right as the wheel turns
			const x = - out;
			b.style.left = ( 50 + Math.min( 0, x ) * 50 ).toFixed( 1 ) + '%'; b.style.width = ( Math.abs( x ) * 50 ).toFixed( 1 ) + '%';
			a.style.left = ( 50 + Math.min( 0, raw ) * 50 ).toFixed( 1 ) + '%'; a.style.width = ( Math.abs( raw ) * 50 ).toFixed( 1 ) + '%';

		} else { a.style.width = ( raw * 100 ).toFixed( 1 ) + '%'; b.style.width = ( out * 100 ).toFixed( 1 ) + '%'; }

		const e = m.querySelector( 'em' );
		if ( e.textContent !== txt ) e.textContent = txt;

	}

	function tick( now ) {

		requestAnimationFrame( tick );
		const on = shown();
		if ( ! on.length ) return;
		if ( cal ) return calTick( now );
		if ( wait && wait.slot === 'wbtn' ) {

			if ( now - wait.t0 > 8000 ) return stop( refocus );
			const p = pad(), pk = p && C.devKey( p );
			for ( const g of pads() ) {

				const d = C.devKey( g );
				if ( d === pk && ! C.wheelDevs().has( d ) ) continue; // the pad is not the wheel (unless it is the only device)
				const prev = wait.all[ d ] || [];
				const i = g.buttons.findIndex( ( b, j ) => b.pressed && ! prev[ j ] );
				wait.all[ d ] = g.buttons.map( b => b.pressed );
				if ( i >= 0 ) return done( { d, i } );

			}

		}

		if ( sub === 'pad' ) {

			const gp = pad();
			for ( const r of on ) {

				if ( ! gp ) { setMeter( r, 'gas', 0, 0, '—' ); setMeter( r, 'brake', 0, 0, '—' ); setMeter( r, 'steer', 0, 0, '—', true ); continue; }
				const g = C.padValue( gp, 'gas' ), b = C.padValue( gp, 'brake' ), ax = gp.axes[ 0 ] || 0;
				const go = C.padGas( gp ), bo = C.padBrake( gp ), so = C.padSteer( ax );
				setMeter( r, 'gas', g, go, pct( go ) );
				setMeter( r, 'brake', b, bo, pct( bo ) );
				setMeter( r, 'steer', ax, so, pct( Math.abs( so ) ), true );

			}

		} else if ( sub === 'wheel' && C.wheelCfg() ) {

			const w = C.wheelCfg(), list = pads();
			const was = w.on;
			w.on = true; // the meters work with the wheel switched off too
			const rd = C.wheelRead();
			w.on = was;
			for ( const r of on ) {

				if ( ! rd ) { for ( const k of [ 'wsteer', 'wgas', 'wbrake', 'wclutch', 'whand' ] ) setMeter( r, k, 0, 0, '—', k === 'wsteer' ); continue; }
				const sv = C.axisVal( list, w.ax.steer ), n = sv === undefined ? 0 : C.steerNorm( sv, w.ax.steer );
				setMeter( r, 'wsteer', n, rd.steer, deg( n * w.deg / 2 ), true );
				const raw = x => { const v = x && C.axisVal( list, x ); return v === undefined || v === null ? 0 : C.pedalNorm( v, x ); };
				setMeter( r, 'wgas', raw( w.ax.gas ), rd.gas, pct( rd.gas ) );
				setMeter( r, 'wbrake', raw( w.ax.brake ), rd.brake, pct( rd.brake ) );
				setMeter( r, 'wclutch', raw( w.ax.clutch ), rd.clutch, pct( rd.clutch ) );
				setMeter( r, 'whand', raw( w.ax.hand ), rd.hand, pct( rd.hand ) );

			}

		}

	}

	requestAnimationFrame( tick );

	// keys while waiting: before every other key handler
	addEventListener( 'keydown', e => {

		if ( e.code === 'F1' ) return;
		if ( ! wait ) return;
		e.preventDefault(); e.stopImmediatePropagation();
		if ( e.repeat ) return;
		if ( e.code === 'Escape' ) return stop( refocus );
		if ( e.code === 'Backspace' || e.code === 'Delete' ) return done( wait.slot === 'pad' ? - 1 : wait.slot === 'wbtn' ? null : '' );
		if ( wait.slot === 'pad' || wait.slot === 'wbtn' ) return; // a pad cell waits for the pad, a wheel cell for the wheel
		if ( C.RESERVED.has( e.code ) ) { toast( t( 'See klahv on menüüde jaoks' ) ); return; }
		done( e.code );

	}, true );
	addEventListener( 'pointerdown', e => { if ( wait && ! e.target.closest( '.ctl-k' ) ) stop(); }, true );

	return {
		mount( root ) { roots.push( root ); render( root ); root.addEventListener( 'click', e => {

			const b = e.target.closest( 'button, .ctl-on' );
			if ( ! b ) return;
			if ( b.dataset.sub ) { if ( sub !== b.dataset.sub ) { sub = b.dataset.sub; if ( wait ) wait = null; refreshKeep( `[data-sub="${sub}"]` ); } return; }
			if ( b.classList.contains( 'ctl-reset' ) ) { C.reset(); refresh(); toast( t( 'Nupud taastatud' ) ); return; }
			if ( b.classList.contains( 'ctl-treset' ) ) { C.resetTune(); refreshKeep( '.ctl-treset' ); toast( t( 'Puldi tundlikkus taastatud' ) ); return; }
			if ( b.dataset.pre ) { C.setTunes( C.TUNE_PRESETS[ b.dataset.pre ] ); refreshKeep( `[data-pre="${b.dataset.pre}"]` ); return; }
			if ( b.classList.contains( 'ctl-on' ) ) return toggleWheel();
			if ( b.classList.contains( 'ctl-cal' ) ) return calStart();
			if ( b.classList.contains( 'ctl-go' ) ) { cal.base = snapshot(); return calNext(); }
			if ( b.classList.contains( 'ctl-skip' ) ) { cal.ax[ CAL[ cal.i ][ 0 ] ] = null; return calNext(); }
			if ( b.classList.contains( 'ctl-stop' ) ) { cal = null; return refreshKeep( '.ctl-cal' ); }
			if ( b.classList.contains( 'ctl-wdel' ) ) { C.clearWheel(); toast( t( 'Rool eemaldatud' ) ); return refreshKeep( '.ctl-cal' ); }
			if ( b.classList.contains( 'ctl-k' ) && b.dataset.id ) begin( b );

		} ); },
		refresh,
		setRefocus( f ) { refocus = f; },
		show( s ) { if ( SUBS.some( x => x[ 0 ] === s ) ) { sub = s; refresh(); } },
		get waiting() { return !! wait; },
		// the pad while waiting (main.js pollPad, before anything else reads it): true = the pad is taken this frame
		pad( gp ) {

			if ( cal ) return false; // the wizard's buttons are pressed with the pad as usual
			if ( ! wait ) return false;
			if ( wait.slot === 'wbtn' ) { const now = gp.buttons.map( b => b.pressed ); const i = now.findIndex( ( p, j ) => p && ! wait.prev[ j ] ); wait.prev = now; if ( i === 1 ) stop( refocus ); return true; }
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
