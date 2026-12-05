// The parts of the main menu that show where the player stands (Dec 2026 menu overhaul):
//   home()     Avaleht: the tiles under the big button (next XP car, next badge car, your rival, a track not driven yet)
//   career()   Karjäär: level and title, the cars still to come, collections, records
//   results    the screen after a sprint, or when a circuit session ends: time, place, XP, the way to the next car
// main.js hands in what it owns (c); this file only builds markup from the design system's classes (src/ui.css).

import { t } from './i18n.js';
import { XP, xpFor, levelOf, levelFrac, titleOf, TITLES, MAX_LEVEL } from './xp.js';
import { UNLOCKS, XP_UNLOCKS, needFor } from './badges.js';

const el = ( tag, cls, text ) => { const e = document.createElement( tag ); if ( cls ) e.className = cls; if ( text !== undefined && text !== null ) e.textContent = text; return e; };
const num = n => Math.round( n ).toLocaleString( 'et-EE' );
const secs = ( s, sign ) => ( sign ? ( s < 0 ? '−' : '+' ) : '' ) + Math.abs( s ).toFixed( 2 ).replace( '.', ',' ) + ' s';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + ( d.getMonth() + 1 ) + '-' + d.getDate(); };
const bar = ( frac, cls = '' ) => { const b = el( 'span', 'ui-bar ' + cls ), i = el( 'i' ); i.style.width = Math.max( 0, Math.min( 100, frac * 100 ) ).toFixed( 1 ) + '%'; b.append( i ); return b; };
const TIMED = id => ! /^(jump\.|drift$|zone\.|speed$)/.test( id );

// ---------- avatars: fifty abstract squiggles, drawn from a number ----------
// A signed-in player gets the one their name hashes to (the same on every device), a guest a random one kept on the device.
const AV_N = 50, AV_BG = [ '#2a303a', '#1f3147', '#47292a', '#3d3622', '#23382c' ], AV_INK = [ '#f4c27a', '#e0442e', '#5aa9e6', '#7fd18b', '#eef0f2' ];
export function avatarSVG( n ) {

	let a = ( ( n % AV_N ) + 1 ) * 2654435761 >>> 0;
	const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul( a ^ a >>> 15, 1 | a ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; };
	const P = () => ( 4 + r() * 40 ).toFixed( 1 ), bg = AV_BG[ Math.floor( r() * AV_BG.length ) ], k0 = Math.floor( r() * AV_INK.length );
	let out = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${bg}"/>`;
	for ( let i = 0, n2 = 2 + Math.floor( r() * 2 ); i < n2; i ++ ) out += `<path d="M${P()} ${P()}C${P()} ${P()} ${P()} ${P()} ${P()} ${P()}S${P()} ${P()} ${P()} ${P()}" fill="none" stroke="${AV_INK[ ( k0 + i * 2 ) % AV_INK.length ]}" stroke-width="${( 4 + r() * 4 ).toFixed( 1 )}" stroke-linecap="round"/>`;
	if ( r() > 0.4 ) out += `<circle cx="${P()}" cy="${P()}" r="${( 2.5 + r() * 3 ).toFixed( 1 )}" fill="${AV_INK[ ( k0 + 1 ) % AV_INK.length ]}"/>`;
	return out + '</svg>';

}
export function avatarOf( user, store ) {

	if ( user ) { let h = 0; for ( const ch of user.toLowerCase() ) h = ( h * 31 + ch.codePointAt( 0 ) ) >>> 0; return h % AV_N; }
	let n = store.get( 'avatar', - 1 );
	if ( ! ( n >= 0 ) ) { n = Math.floor( Math.random() * AV_N ); store.set( 'avatar', n ); }
	return n;

}

export function initHub( c ) {

	const { $, game, xp, account } = c;
	const carImg = id => `./cars/${id}.webp`;
	const nextXpCar = lv => XP_UNLOCKS.find( u => u.lv > lv && c.specOf( u.id ) ) || null;
	const nextBadgeCar = () => { const n = c.tokensFound(), all = c.tokensAll(); return UNLOCKS.find( u => n < needFor( u.id, all ) && c.specOf( u.id ) ) || null; };

	// where a leaderboard id lives in the races screen
	const eventOf = id => {

		const d = game.data;
		if ( ! d ) return null;
		const base = id.endsWith( '.r' ) ? id.slice( 0, - 2 ) : id;
		const ti = d.tracks.findIndex( T => T.id === base );
		if ( ti >= 0 ) return [ 'circuit', ti ];
		const si = d.sprints.findIndex( ( q, i ) => ( q.id || 'sprint.' + i ) === id );
		return si >= 0 ? [ 'sprint', si ] : null;

	};

	// ---------- Avaleht ----------
	let homeGen = 0;
	function tile( label, onclick ) {

		const b = el( onclick ? 'button' : 'div', 'ui-tile' + ( onclick ? ' nav' : '' ) );
		b.append( el( 'span', 'ui-label', label ) );
		if ( onclick ) b.onclick = onclick;
		return b;

	}

	function home() {

		const gen = ++ homeGen, box = $( 'hub-tiles' );
		box.innerHTML = '';
		$( 'go-b' ).textContent = t( c.store.get( 'played', false ) ? 'Jätka sõitu' : 'Sõida' );
		const done = xp.day === today();
		$( 'hub-daily' ).classList.toggle( 'done', done );
		$( 'hd-txt' ).textContent = t( done ? 'Tänane esimene kilomeeter on sõidetud' : 'Sõida täna esimene kilomeeter' );
		$( 'hd-xp' ).textContent = done ? t( 'Käes' ) : `+${XP.daily} XP`;

		// 1. the next car that opens with XP
		const nx = nextXpCar( xp.level );
		if ( nx ) {

			const need = xpFor( nx.lv ), left = Math.max( 0, need - xp.total ), b = tile( `${t( 'Järgmine auto' )} · ${t( 'tase' )} ${nx.lv}`, () => c.peekCar( nx.id ) );
			const img = el( 'img' ); img.src = carImg( nx.id ); img.alt = '';
			b.append( img, el( 'h4', '', c.specOf( nx.id ).name ), bar( xp.total / need ), el( 'small', '', t( 'Veel %n XP, umbes %m minutit sõitu' ).replace( '%n', num( left ) ).replace( '%m', Math.max( 5, Math.ceil( left / 50 / 5 ) * 5 ) ) ) );
			box.append( b );

		} else { const b = tile( t( 'XP autod' ), () => c.showView( 'career' ) ); b.append( el( 'h4', 'lg', t( 'Kõik XP autod on avatud' ) ), el( 'div', 'sp' ), el( 'small', '', `${t( 'Tase' )} ${xp.level} · ${t( titleOf( xp.level ) )}` ) ); box.append( b ); }

		// 2. the next car that opens with TLN badges
		const nF = c.tokensFound(), nAll = c.tokensAll(), nb = nextBadgeCar();
		if ( nb ) {

			const need = needFor( nb.id, nAll ), b = tile( `${t( 'Tallinna märgid' )} · ${nF} / ${nAll}`, () => c.peekCar( nb.id ) );
			const img = el( 'img' ); img.src = carImg( nb.id ); img.alt = '';
			b.append( img, el( 'h4', '', `${c.specOf( nb.id ).name} · ${need} ${t( 'märki' )}` ), bar( nF / need, 'collect' ), el( 'small', '', t( 'Veel %n märki. Minikaart näitab neid 300 m pealt.' ).replace( '%n', need - nF ) ) );
			box.append( b );

		} else { const b = tile( t( 'Tallinna märgid' ), () => c.showView( 'career' ) ); b.append( el( 'h4', 'lg', `${nF} / ${nAll}` ), bar( nAll ? nF / nAll : 0, 'collect' ), el( 'div', 'sp' ), el( 'small', '', t( 'Kõik märgiautod on avatud' ) ) ); box.append( b ); }

		// 3. your rival: the player right above you on the board where you stand highest
		const rv = tile( t( 'Sinu rivaal' ), () => c.showView( 'boards' ) );
		rv.append( el( 'h4', 'lg', '…' ) );
		box.append( rv );
		rival( rv, gen );

		// 4. a track you have not driven yet
		const d = game.data;
		if ( d ) {

			let ti = d.tracks.findIndex( T => ! game.best( T.id ) && ! game.best( T.id + '.r' ) ), fresh = ti >= 0;
			if ( ti < 0 ) ti = Math.floor( Math.random() * d.tracks.length );
			const T = d.tracks[ ti ];
			if ( T ) {

				const b = tile( t( fresh ? 'Proovimata' : 'Sõida uuesti' ), () => c.openEvent( 'circuit', ti ) );
				const map = el( 'div', 'map' ); map.innerHTML = c.pathThumb( T.pts );
				const best = game.best( T.id );
				b.append( el( 'h4', 'lg', t( T.name ) ), map, el( 'small', '', `${t( T.gym ? 'Gymkhana' : 'Ringrada' )} · ${T.gym ? Math.round( T.len ) + ' m' : ( T.len / 1000 ).toFixed( 1 ).replace( '.', ',' ) + ' km'}${best ? ' · ' + t( 'parim' ) + ' ' + c.fmtTime( best.t ) : ''}` ), el( 'div', 'sp' ), el( 'span', 'act', t( 'Vaata rada' ) ) );
				box.append( b );

			}

		}

	}

	async function rival( box, gen ) {

		const set = ( title, sub, act, fn ) => {

			if ( gen !== homeGen ) return;
			while ( box.children.length > 1 ) box.lastChild.remove();
			box.append( el( 'h4', 'lg', title ) );
			if ( sub instanceof Node ) box.append( sub ); else if ( sub ) box.append( el( 'small', '', sub ) );
			box.append( el( 'div', 'sp' ) );
			if ( act ) box.append( el( 'span', 'act', act ) );
			if ( fn ) box.onclick = fn;

		};

		if ( ! account.user ) return set( t( 'Edetabelid' ), t( 'Logi sisse, siis lähevad sinu ajad edetabelisse ja näed siin, keda püüda.' ), t( 'Logi sisse' ), () => c.showView( 'settings', { tab: 'acct' } ) );
		const L = await c.leaders();
		if ( gen !== homeGen ) return;
		if ( ! L ) return set( t( 'Edetabelid' ), t( 'Edetabeleid ei saanud laadida. Proovi hiljem uuesti.' ), t( 'Vaata edetabeleid' ) );
		const mine = Object.entries( L.me || {} ).filter( ( [ id, m ] ) => m && TIMED( id ) && eventOf( id ) );
		if ( ! mine.length ) return set( t( 'Sinu esimene aeg' ), t( 'Sõida üks ringrada või sprint läbi ja sinu nimi on edetabelis.' ), t( 'Vali võidusõit' ), () => c.showView( 'modes' ) );
		const chase = mine.filter( ( [ , m ] ) => m.rank > 1 ).sort( ( a, b ) => a[ 1 ].rank - b[ 1 ].rank )[ 0 ];
		if ( ! chase ) return set( t( 'Sa juhid %n edetabelit' ).replace( '%n', mine.length ), t( 'Keegi ei ole sinust kiirem. Hoia kohta.' ), t( 'Vaata edetabeleid' ) );
		const [ id, me ] = chase, info = c.boardInfo( id ), ev = eventOf( id );
		const B = await account.boardFull( id );
		if ( gen !== homeGen ) return;
		const up = B && B.rows.find( r => r.rank === me.rank - 1 );
		const rows = el( 'div', 'ui-rows' );
		const line = ( rank, name, v, mineRow ) => { const r = el( 'div', mineRow ? 'me' : '' ); r.append( el( 'span', '', `${rank}. ${name}` ), el( 'span', '', info.fmt( v ) ) ); rows.append( r ); };
		if ( up ) line( up.rank, up.username, up.v );
		line( me.rank, account.user, me.v, true );
		if ( up ) rows.append( el( 'small', '', t( '%n puudu %r. kohast' ).replace( '%n', secs( ( me.v - up.v ) / 1000 ) ).replace( '%r', up.rank ) ) );
		set( info.name, rows, t( 'Sõida uuesti' ), () => c.openEvent( ev[ 0 ], ev[ 1 ] ) );

	}

	// ---------- Karjäär ----------
	function carCard( id, cond, open ) {

		const b = el( 'button', 'ui-car nav ' + ( open ? 'open' : 'locked' ) ), img = el( 'img' );
		img.src = carImg( id ); img.alt = ''; img.loading = 'lazy';
		b.append( img, el( 'b', '', c.specOf( id ).name ), el( 'small', '', open ? t( 'Avatud' ) : cond ) );
		b.onclick = () => c.peekCar( id );
		return b;

	}

	function career() {

		const box = $( 'career' ), P = game.progress(), L = xp.level;
		box.innerHTML = '';
		// who you are: avatar, name, level and title, one bar to the next level
		const head = el( 'div', 'cr-head' ), col = el( 'div', 'col' ), av = el( 'span', 'ui-av xl' ), sub = el( 'div', 'sub' ), ends = el( 'div', 'ends' );
		av.innerHTML = avatarSVG( avatarOf( account.user, c.store ) );
		sub.append( el( 'b', '', `${t( 'Tase' )} ${L}` ), el( 'span', '', t( titleOf( L ) ) ) );
		ends.append( el( 'span', '', num( xp.total ) + ' XP' ), el( 'span', '', L < MAX_LEVEL ? t( '%n XP tasemeni %l' ).replace( '%n', num( xpFor( L + 1 ) - xp.total ) ).replace( '%l', L + 1 ) : t( 'Kõrgeim tase' ) ) );
		col.append( el( 'h1', '', account.user || t( 'Külaline' ) ), sub, bar( levelFrac( xp.total ), 'lg' ), ends );
		head.append( av, col );
		box.append( head );

		// the cars that open with XP
		const xc = XP_UNLOCKS.filter( u => c.specOf( u.id ) ), nOpen = xc.filter( u => L >= u.lv ).length;
		const xb = el( 'div', 'ui-tile cr-box' ), top = el( 'div', 'top' ), cars = el( 'div', 'cr-cars' );
		top.append( el( 'span', 'ui-label', `${t( 'XP autod' )} · ${nOpen} / ${xc.length} ${t( 'avatud' )}` ), el( 'small', '', t( 'XP tuleb kõigest: kilomeetrid, driftid, hüpped, rajad, rekordid, avastused' ) ) );
		cars.style.gridTemplateColumns = `repeat(${xc.length},minmax(0,1fr))`;
		for ( const u of xc ) cars.append( carCard( u.id, `${t( 'Tase' )} ${u.lv}`, L >= u.lv ) );
		xb.append( top, cars, bar( xp.total / xpFor( MAX_LEVEL ) ) );
		box.append( xb );

		// badge cars and the collections
		const row = el( 'div', 'cr-row' ), bb = el( 'div', 'ui-tile cr-box' ), bcars = el( 'div', 'cr-cars' ), grid = el( 'div', 'cr-grid' );
		const bc = UNLOCKS.filter( u => c.specOf( u.id ) );
		bcars.style.gridTemplateColumns = `repeat(${bc.length},minmax(0,1fr))`;
		for ( const u of bc ) { const need = needFor( u.id, P.tokensAll ); bcars.append( carCard( u.id, `${need} ${t( 'märki' )}`, P.tokens >= need ) ); }
		bb.append( el( 'span', 'ui-label', `${t( 'Märgiautod' )} · ${P.tokens} / ${P.tokensAll} ${t( 'märki' )}` ), bcars, bar( P.tokensAll ? P.tokens / P.tokensAll : 0, 'collect' ) );
		const d = game.data || { tracks: [], sprints: [] };
		const driven = d.tracks.filter( T => game.best( T.id ) || game.best( T.id + '.r' ) ).length + d.sprints.filter( ( q, i ) => game.best( q.id || 'sprint.' + i ) ).length, all = d.tracks.length + d.sprints.length;
		const dist = c.districts().filter( x => x.all ).sort( ( a, b ) => b.all - a.all ).slice( 0, 3 ).map( x => `${x.name} ${x.all - x.left}/${x.all}` ).join( ' · ' );
		const coll = ( name, n, of, sub, fn ) => { const b = el( 'button', 'ui-tile nav' ); b.append( el( 'span', 'ui-label', name ), el( 'b', 'n', `${n} / ${of}` ), bar( of ? n / of : 0, 'collect' ), el( 'small', '', sub ) ); b.onclick = fn; grid.append( b ); };
		coll( t( 'Tallinna märgid' ), P.tokens, P.tokensAll, dist, () => c.openEvent( 'find', 3 ) );
		coll( t( 'Vaatekohad' ), P.views, P.viewsAll, t( 'Sinised valgussambad üle linna' ), () => c.openEvent( 'find', 1 ) );
		coll( t( 'Tanklad' ), P.fuel, P.fuelAll, t( 'Tangi: +25 % XP viieks minutiks' ), () => c.openEvent( 'find', 2 ) );
		coll( t( 'Kiiruskaamerad' ), P.cams, P.camsAll, t( 'Suurim kiirus' ) + ' ' + Math.max( 0, ...Object.values( game.camBest || {} ) ) + ' km/h', () => c.openEvent( 'find', 0 ) );
		coll( t( 'Rajad sõidetud' ), driven, all, t( 'Ringrajad, gymkhana ja sprindid' ), () => c.showView( 'modes' ) );
		row.append( bb, grid );
		box.append( row );

		// records kept on this device
		const J = game.jumpBest || {}, st = el( 'div', 'ui-tile cr-stats' );
		const stat = ( a, b ) => { const x = el( 'div' ); x.append( el( 'span', 'ui-label', a ), el( 'b', '', b ) ); st.append( x ); };
		stat( t( 'Parim driftikombo' ), game.driftBest ? num( game.driftBest.v ) : '-' );
		stat( t( 'Pikim hüpe' ), J.dist ? J.dist.v.toFixed( 1 ).replace( '.', ',' ) + ' m' : '-' );
		stat( t( 'Kauem õhus' ), J.air ? J.air.v.toFixed( 2 ).replace( '.', ',' ) + ' s' : '-' );
		stat( t( 'Driftitsoonid' ), `${P.zones} / ${P.zonesAll}` );
		stat( t( 'Praegune auto' ), c.specOf( c.carId() ).name );
		box.append( st );
		box.scrollTop = 0;

	}

	// ---------- the XP a run earned (from the countdown to the results screen) ----------
	const run = { items: new Map(), total: 0, start: xp.total };
	const runReset = () => { run.items.clear(); run.total = 0; run.start = xp.total; };
	const runGain = ( n, label, kind ) => {

		run.total += n;
		const k = [ 'km', 'drift', 'air', 'cam', 'daily' ].includes( kind ) || ! label ? 'Driftid, hüpped ja kilomeetrid' : label.split( ' · ' )[ 0 ];
		run.items.set( k, ( run.items.get( k ) || 0 ) + n );

	};

	// ---------- results ----------
	const R = { open: false, gen: 0, again: null };
	function show( o ) {

		const gen = ++ R.gen;
		R.open = true; R.again = o.again;
		$( 'rs-kind' ).textContent = [ t( o.kind === 'sprint' ? 'Sprint' : o.gym ? 'Gymkhana' : 'Ringrada' ), o.kind === 'circuit' ? `${o.laps} ${t( o.laps === 1 ? 'ring' : 'ringi' )}` : '', c.specOf( o.car ).name ].filter( Boolean ).join( ' · ' );
		$( 'rs-title' ).textContent = o.name;
		$( 'rs-tl' ).textContent = t( o.kind === 'circuit' ? 'Parim ring' : 'Sinu aeg' );
		$( 'rs-time' ).textContent = c.fmtTime( o.t );
		const pb = $( 'rs-pb' ), dl = $( 'rs-delta' );
		pb.style.display = o.isBest ? '' : 'none';
		pb.textContent = t( o.prev ? 'Uus isiklik rekord' : 'Esimene aeg' );
		dl.className = o.isBest ? '' : 'slow';
		dl.textContent = o.prev ? ( o.isBest ? secs( o.t - o.prev, true ) : `${secs( o.t - o.prev, true )} ${t( 'isiklikust parimast' )}` ) : '';
		const st = $( 'rs-stats' ); st.innerHTML = '';
		const srow = ( a, b ) => { const x = el( 'div' ); x.append( el( 'span', '', a ), el( 'b', '', b ) ); st.append( x ); };
		srow( t( 'Isiklik parim' ), c.fmtTime( o.isBest ? o.t : o.prev ) );
		if ( o.kind === 'circuit' && o.laps > 1 ) srow( t( 'Ringe sõidetud' ), o.laps );
		if ( o.pen ) srow( t( 'Karistus teelt väljas' ), secs( o.pen, true ) );

		// XP: what the run gave, and how far that moved the bar towards the next car
		$( 'rs-xp' ).textContent = `+${num( run.total )} XP`;
		const xl = $( 'rs-xpl' ); xl.innerHTML = '';
		for ( const [ k, n ] of [ ...run.items ].sort( ( a, b ) => b[ 1 ] - a[ 1 ] ).slice( 0, 5 ) ) { const x = el( 'div' ); x.append( el( 'span', '', t( k ) ), el( 'b', '', '+' + num( n ) ) ); xl.append( x ); }
		const L0 = levelOf( run.start ), L1 = xp.level, nx = nextXpCar( L1 );
		const a = nx ? xpFor( ( [ ...XP_UNLOCKS ].reverse().find( u => u.lv <= L1 ) || { lv: 1 } ).lv ) : xpFor( L1 ), b = nx ? xpFor( nx.lv ) : xpFor( Math.min( MAX_LEVEL, L1 + 1 ) );
		const f = v => b > a ? Math.max( 0, Math.min( 1, ( v - a ) / ( b - a ) ) ) : 1;
		$( 'rs-nimg' ).style.display = nx ? '' : 'none';
		if ( nx ) $( 'rs-nimg' ).src = carImg( nx.id );
		$( 'rs-lv' ).textContent = L1 > L0 ? `${t( 'Tase' )} ${L0} → ${L1}` : `${t( 'Tase' )} ${L1}`;
		$( 'rs-ncar' ).textContent = nx ? `${c.specOf( nx.id ).name} · ${t( 'tase' )} ${nx.lv}` : t( titleOf( L1 ) );
		$( 'rs-left' ).textContent = nx ? t( 'Veel %n XP uue autoni' ).replace( '%n', num( b - xp.total ) ) : L1 < MAX_LEVEL ? t( 'veel %n XP tasemeni %l' ).replace( '%n', num( b - xp.total ) ).replace( '%l', L1 + 1 ) : '';
		const i = $( 'rs-bar' ), u = $( 'rs-bar2' );
		i.style.width = ( f( run.start ) * 100 ).toFixed( 1 ) + '%'; u.style.transition = 'none'; u.style.width = '0%';
		requestAnimationFrame( () => requestAnimationFrame( () => { u.style.transition = ''; u.style.width = ( ( f( xp.total ) - f( run.start ) ) * 100 ).toFixed( 1 ) + '%'; } ) );

		// the board: your place and the players around you (the time was sent a moment ago)
		const rk = $( 'rs-rank' ), of = $( 'rs-of' ), note = $( 'rs-note' ), rows = $( 'rs-rows' );
		rows.innerHTML = ''; of.textContent = '';
		if ( ! account.user ) { rk.textContent = '–'; note.textContent = t( 'Logi sisse, siis lähevad sinu ajad edetabelisse ja näed siin, keda püüda.' ); }
		else { rk.textContent = '…'; note.textContent = ''; setTimeout( () => board( o, gen ), 900 ); }
		$( 'results' ).classList.add( 'on' );

	}

	async function board( o, gen ) {

		const B = await account.boardFull( o.id );
		if ( gen !== R.gen || ! R.open ) return;
		const rk = $( 'rs-rank' ), of = $( 'rs-of' ), note = $( 'rs-note' ), rows = $( 'rs-rows' ), info = c.boardInfo( o.id );
		if ( ! B || ! B.me ) { rk.textContent = '–'; note.textContent = t( B ? 'Sinu tulemust siin veel ei ole.' : 'Edetabelit ei saanud laadida. Proovi hiljem uuesti.' ); return; }
		const me = B.me;
		rk.textContent = me.rank + '.';
		of.textContent = t( 'koht %n sõitja seas' ).replace( '%n', B.n );
		const near = B.rows.filter( r => Math.abs( r.rank - me.rank ) <= 2 ).slice( 0, 5 );
		if ( ! near.some( r => r.mine ) ) near.push( { rank: me.rank, username: account.user, v: me.v, mine: true } );
		for ( const r of near ) { const x = el( 'div', r.mine ? 'me' : '' ); x.append( el( 'span', '', `${r.rank}. ${r.username}` ), el( 'span', '', info.fmt( r.v ) ) ); rows.append( x ); }
		const up = B.rows.find( r => r.rank === me.rank - 1 );
		note.textContent = me.rank === 1 ? t( 'Sa juhid seda edetabelit.' ) : up ? t( '%n puudu %r. kohast' ).replace( '%n', secs( ( me.v - up.v ) / 1000 ) ).replace( '%r', up.rank ) : '';

	}

	function close() { R.open = false; R.gen ++; $( 'results' ).classList.remove( 'on' ); }

	return { home, career, show, close, runReset, runGain, get open() { return R.open; }, get again() { return R.again; } };

}
