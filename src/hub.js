// The parts of the main menu that show where the player stands (Dec 2026 menu overhaul):
//   home()     Avaleht: the tiles under the big button (next XP car, next badge car, your rival, a track not driven yet)
//   career()   Karjäär: level and title, the cars still to come, collections, records
//   results    the screen after a sprint, or when a circuit session ends: time, place, XP, the way to the next car
// main.js hands in what it owns (c); this file only builds markup from the design system's classes (src/ui.css).

import { t } from './i18n.js';
import { XP, xpFor, levelOf, levelFrac, titleOf, TITLES, MAX_LEVEL } from './xp.js';
import { UNLOCKS, XP_UNLOCKS, needFor } from './badges.js';
import { avatarSVG, avatarOf } from './avatar.js';

const el = ( tag, cls, text ) => { const e = document.createElement( tag ); if ( cls ) e.className = cls; if ( text !== undefined && text !== null ) e.textContent = text; return e; };
const num = n => Math.round( n ).toLocaleString( 'et-EE' );
const secs = ( s, sign ) => ( sign ? ( s < 0 ? '−' : '+' ) : '' ) + Math.abs( s ).toFixed( 2 ).replace( '.', ',' ) + ' s';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + ( d.getMonth() + 1 ) + '-' + d.getDate(); };
const bar = ( frac, cls = '' ) => { const b = el( 'span', 'ui-bar ' + cls ), i = el( 'i' ); i.style.width = Math.max( 0, Math.min( 100, frac * 100 ) ).toFixed( 1 ) + '%'; b.append( i ); return b; };
const TIMED = id => ! /^(jump\.|drift$|zone\.|speed$)/.test( id );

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

	// the column on the right of Avaleht (v2 menu, 11 Dec 2026): the car you drive and how it is set up, where your career stands
	function side() {

		const box = $( 'hub-side' );
		if ( ! box ) return;
		box.innerHTML = '';
		const id = c.carId(), sp = c.specOf( id ), L = xp.level;
		const DRV = { awd: '4WD', fwd: 'FWD', rwd: 'RWD' };
		const car = el( 'button', 'ui-tile hs-car nav' ), top = el( 'div', 'hs-top' );
		top.append( el( 'span', 'ui-label focus', t( 'Sinu auto' ) ), el( 'span', 'mono collect', `${sp.hp} ${t( 'hj' )} · ${DRV[ sp.drive ] || ''}` ) );
		const go = el( 'span', 'hs-act' ); go.append( el( 'span', '', t( 'Kohanda garaažis' ) ), el( 'i', '', '›' ) );
		car.append( top, el( 'h4', '', sp.name ), el( 'small', '', c.setupLine ? c.setupLine() : '' ), go );
		car.onclick = () => c.showView( 'garage' );
		const rank = el( 'button', 'ui-tile hs-rank nav' ), rt = el( 'div', 'hs-top' );
		rt.append( el( 'span', 'ui-label collect', t( 'Karjäär' ) ), el( 'span', 'mono', num( xp.total ) + ' XP' ) );
		rank.append( rt, el( 'h4', '', `${t( 'Tase' )} ${L} · ${t( titleOf( L ) )}` ), bar( levelFrac( xp.total ), 'collect' ),
			el( 'small', '', L < MAX_LEVEL ? t( '%n XP tasemeni %l' ).replace( '%n', num( xpFor( L + 1 ) - xp.total ) ).replace( '%l', L + 1 ) : t( 'Kõrgeim tase' ) ) );
		rank.onclick = () => c.showView( 'career' );
		box.append( car, rank );

	}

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

		side();

		// 0. the daily drive (career.js): one sprint and one car for everyone today, three tries; Thursday evening's meet
		const cr = c.career && c.career(), DD = cr && cr.dailyOf();
		if ( DD ) {

			const b = tile( `${t( 'Päeva sõit' )} · ${DD.left} / 3 ${t( 'katset' )}`, DD.left ? () => c.startDaily() : () => c.showView( 'boards' ) );
			const img = el( 'img' ); img.src = carImg( DD.car ); img.alt = '';
			b.append( img, el( 'h4', '', DD.S.name ), el( 'small', '', `${c.specOf( DD.car ).name} · ${DD.best ? t( 'parim' ) + ' ' + c.fmtTime( DD.best ) : DD.left ? t( 'Kõigil sama rada ja auto' ) + ' · +150 XP' : t( 'Homme uus rada' )}` ) );
			box.append( b );

		}

		if ( cr && cr.meetOn() ) { const b = tile( t( 'Neljapäeva kokkutulek' ) ); b.append( el( 'h4', 'lg', t( 'Ülemiste parklas topelt XP' ) ), el( 'small', '', t( 'Igal neljapäeval kell 18 kuni 23' ) ) ); box.append( b ); }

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

		// 4. a track you have not driven yet (the daily drive takes its place when there is one)
		const d = game.data;
		if ( d && ! DD ) {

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
		// v3: the right of the banner shows the next car the XP opens and how far it is
		{

			const nx = nextXpCar( L );
			if ( nx ) {

				const prev = ( [ ...XP_UNLOCKS ].reverse().find( u => u.lv <= L ) || { lv: 1 } ).lv, a = xpFor( prev ), b = xpFor( nx.lv );
				const nc = el( 'button', 'cr-next nav' ), img = el( 'img' ); img.src = carImg( nx.id ); img.alt = '';
				const tx = el( 'div', 'tx' );
				tx.append( el( 'span', 'ui-label', `${t( 'Järgmine auto' )} · ${t( 'tase' )} ${nx.lv}` ), el( 'b', '', c.specOf( nx.id ).name ), bar( b > a ? ( xp.total - a ) / ( b - a ) : 0 ), el( 'small', '', t( 'Veel %n XP uue autoni' ).replace( '%n', num( Math.max( 0, b - xp.total ) ) ) ) );
				nc.append( img, tx ); nc.onclick = () => c.peekCar( nx.id );
				head.append( nc );

			}

		}

		box.append( head );

		// v3: the challenges, one counter a kind of place or race in its kind's colour, the same colours as on the map
		{

			const d = game.data || { tracks: [], sprints: [] }, cr = c.career && c.career(), J = game.jumpBest || {};
			const tracks = d.tracks.filter( T => ! T.gym ), drivenT = tracks.filter( T => game.best( T.id ) || game.best( T.id + '.r' ) ).length;
			const sprints = d.sprints.filter( ( q, i ) => game.best( q.id || 'sprint.' + i ) ).length;
			const R = c.store.get( 'courR', [] ), rate = R.length ? R.reduce( ( a, b ) => a + b, 0 ) / R.length : 0, cour = c.store.get( 'cour', { n: 0 } );
			const D = cr && cr.dailyOf();
			const pil = el( 'div', 'ui-tile cr-box cr-pillars' ), ptop = el( 'div', 'top' ), grid = el( 'div', 'cr-pgrid' );
			ptop.append( el( 'span', 'ui-label', t( 'Väljakutsed' ) ), el( 'small', '', t( 'Samad värvid nagu kaardil ja valgussammastel' ) ) );
			const pillar = ( kind, name, val, frac, fn ) => { const b = el( 'button', 'cr-pill nav' ); b.dataset.k = kind; b.append( el( 'span', 'nm', name ), el( 'b', '', val ), bar( Math.max( 0, Math.min( 1, frac ) ) ) ); b.onclick = fn; grid.append( b ); };
			pillar( 'circuit', t( 'Ringrajad' ), `${drivenT} / ${tracks.length}`, tracks.length ? drivenT / tracks.length : 0, () => c.openEvent( 'circuit', 0 ) );
			pillar( 'sprint', t( 'Sprindid' ), `${sprints} / ${d.sprints.length}`, d.sprints.length ? sprints / d.sprints.length : 0, () => c.openEvent( 'sprint', 0 ) );
			if ( D ) pillar( 'sprint', t( 'Päeva sõit' ), `${D.left} / 3 ${t( 'katset' )}`, D.left / 3, () => c.startDaily && c.startDaily() );
			pillar( 'drift', t( 'Driftiväljakud' ), `${P.zones} / ${P.zonesAll}`, P.zonesAll ? P.zones / P.zonesAll : 0, () => c.openEvent( 'drift', 0 ) );
			pillar( 'jump', t( 'Hüpped' ), J.dist ? J.dist.v.toFixed( 1 ).replace( '.', ',' ) + ' m' : '–', J.dist ? Math.min( 1, J.dist.v / 100 ) : 0, () => c.showView( 'modes' ) );
			pillar( 'token', t( 'Tallinna märgid' ), `${P.tokens} / ${P.tokensAll}`, P.tokensAll ? P.tokens / P.tokensAll : 0, () => c.openEvent( 'find', 3 ) );
			pillar( 'view', t( 'Vaatekohad' ), `${P.views} / ${P.viewsAll}`, P.viewsAll ? P.views / P.viewsAll : 0, () => c.openEvent( 'find', 1 ) );
			pillar( 'fuel', t( 'Tanklad' ), `${P.fuel} / ${P.fuelAll}`, P.fuelAll ? P.fuel / P.fuelAll : 0, () => c.openEvent( 'find', 2 ) );
			pillar( 'view', t( 'Kiiruskaamerad' ), `${P.cams} / ${P.camsAll}`, P.camsAll ? P.cams / P.camsAll : 0, () => c.openEvent( 'find', 0 ) );
			if ( cr ) { const mine = cr.streets.filter( q => game.best( q.id + '.a' ) || game.best( q.id + '.b' ) ).length; pillar( 'sprint', t( 'Tänavarekordid' ), `${mine} / ${cr.streets.length}`, cr.streets.length ? mine / cr.streets.length : 0, () => c.showView( 'boards' ) ); }
			if ( cr ) { const nv = ( d.views && d.views.length ) || 0; pillar( 'view', t( 'Fotod' ), `${cr.found.photo.size} / ${nv}`, nv ? cr.found.photo.size / nv : 0, () => c.openEvent( 'find', 1 ) ); }
			if ( cr ) pillar( 'food', t( 'Söögikohad' ), `${cr.found.food.size} / ${cr.food.length}`, cr.food.length ? cr.found.food.size / cr.food.length : 0, () => c.showView( 'modes' ) );
			pillar( 'courier', t( 'Kuller' ), R.length ? `${rate.toFixed( 1 ).replace( '.', ',' )} ★ · ${cour.n || 0}` : `${cour.n || 0}`, rate / 5, () => c.showView( 'boards' ) );
			pil.append( ptop, grid );
			box.append( pil );

		}

		// Tallinn district by district (career.js): every collectible and event belongs to a district; 100 % takes it
		const cr = c.career && c.career();
		if ( cr ) {

			const ds = el( 'div', 'ui-tile cr-box cr-dist' ), top = el( 'div', 'top' );
			const all = cr.districts(), full = all.filter( D => D.done === D.n ).length;
			top.append( el( 'span', 'ui-label', `${t( 'Linnaosad' )} · ${full} / ${all.length} ${t( 'vallutatud' )}` ), el( 'small', '', t( 'Märgid, vaatekohad, tanklad, söögikohad, rajad ja driftialad: kõik tehtud, linnaosa on sinu' ) ) );
			const body = el( 'div' ); body.innerHTML = cr.html();
			ds.append( top, body );
			box.append( ds );

		}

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
		void grid; void driven; void all;
		if ( dist ) bb.append( el( 'small', 'cr-sub', dist ) );
		row.append( bb );
		box.append( row );

		// records kept on this device
		const J = game.jumpBest || {}, st = el( 'div', 'ui-tile cr-stats' );
		const stat = ( a, b ) => { const x = el( 'div' ); x.append( el( 'span', 'ui-label', a ), el( 'b', '', b ) ); st.append( x ); };
		stat( t( 'Parim driftikombo' ), game.driftBest ? num( game.driftBest.v ) : '-' );
		stat( t( 'Pikim hüpe' ), J.dist ? J.dist.v.toFixed( 1 ).replace( '.', ',' ) + ' m' : '-' );
		stat( t( 'Kauem õhus' ), J.air ? J.air.v.toFixed( 2 ).replace( '.', ',' ) + ' s' : '-' );
		stat( t( 'Driftiväljakud' ), `${P.zones} / ${P.zonesAll}` );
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
		const D = o.kind === 'drift';
		$( 'rs-kind' ).textContent = [ t( D ? 'Driftiväljak' : o.kind === 'sprint' ? 'Sprint' : o.gym ? 'Gymkhana' : 'Ringrada' ), o.kind === 'circuit' ? `${o.laps} ${t( o.laps === 1 ? 'ring' : 'ringi' )}` : '', c.specOf( o.car ).name ].filter( Boolean ).join( ' · ' );
		$( 'rs-title' ).textContent = o.name;
		$( 'rs-tl' ).textContent = t( D ? 'Punktid' : o.kind === 'circuit' ? 'Parim ring' : 'Sinu aeg' );
		$( 'rs-time' ).textContent = D ? num( o.score ) : c.fmtTime( o.t );
		const pb = $( 'rs-pb' ), dl = $( 'rs-delta' );
		pb.style.display = o.isBest ? '' : 'none';
		pb.textContent = t( o.prev ? 'Uus isiklik rekord' : D ? 'Esimene tulemus' : 'Esimene aeg' );
		dl.className = o.isBest ? '' : 'slow';
		const pts = n => ( n < 0 ? '−' : '+' ) + num( Math.abs( n ) );
		dl.textContent = ! o.prev ? '' : D ? ( o.isBest ? pts( o.score - o.prev ) : `${pts( o.score - o.prev )} ${t( 'isiklikust parimast' )}` ) : ( o.isBest ? secs( o.t - o.prev, true ) : `${secs( o.t - o.prev, true )} ${t( 'isiklikust parimast' )}` );
		const st = $( 'rs-stats' ); st.innerHTML = '';
		const srow = ( a, b ) => { const x = el( 'div' ); x.append( el( 'span', '', a ), el( 'b', '', b ) ); st.append( x ); };
		if ( D ) {

			srow( t( 'Isiklik parim' ), num( o.isBest ? o.score : o.prev ) );
			srow( t( 'Kombosid' ), num( o.combos ) );
			srow( t( 'Suurim kombo' ), num( o.top ) );
			if ( o.why === 'away' ) srow( t( 'Lõppes' ), t( 'alast väljas' ) );

		} else srow( t( 'Isiklik parim' ), c.fmtTime( o.isBest ? o.t : o.prev ) );
		if ( o.kind === 'circuit' && o.laps > 1 && ! ( o.lapList && o.lapList.length ) ) srow( t( 'Ringe sõidetud' ), o.laps );
		if ( o.pen ) srow( t( 'Karistus teelt väljas' ), secs( o.pen, true ) );

		// v3: the left card is the laps of a circuit (time, gap to the best lap), the banner's second box their total
		const L = o.lapList && o.lapList.length ? o.lapList : null, lp = $( 'rs-laps' );
		lp.innerHTML = '';
		$( 'rs-ll' ).textContent = t( L ? 'Ringid' : D ? 'Sessioon' : 'Tulemus' );
		$( 'rs-vs' ).textContent = L ? `${t( 'Parim ring' )} ${c.fmtTime( o.t )}` : '';
		$( 'rs-totbox' ).style.display = L && L.length > 1 ? '' : 'none';
		if ( L ) {

			$( 'rs-tot' ).textContent = c.fmtTime( L.reduce( ( a, b ) => a + b, 0 ) );
			const head = el( 'div', 'rs-lap h' ); head.append( el( 'span', '', t( 'Ring' ) ), el( 'span', '', t( 'Aeg' ) ), el( 'span', '', t( 'Parimast' ) ) ); lp.append( head );
			const best = Math.min( ...L );
			L.forEach( ( v, k ) => { const r = el( 'div', 'rs-lap' + ( v === best ? ' best' : '' ) ); r.append( el( 'span', '', `${t( 'Ring' )} ${k + 1}${v === best ? ' · ' + t( 'parim' ) : ''}` ), el( 'span', '', c.fmtTime( v ) ), el( 'span', '', v === best ? '—' : secs( v - best, true ) ) ); lp.append( r ); } );

		}
		$( 'rs-pl' ).textContent = t( 'Koht' );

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
		note.textContent = me.rank === 1 ? t( 'Sa juhid seda edetabelit.' ) : up ? t( '%n puudu %r. kohast' ).replace( '%n', o.kind === 'drift' ? num( up.v - me.v ) + ' ' + t( 'punkti' ) : secs( ( me.v - up.v ) / 1000 ) ).replace( '%r', up.rank ) : '';

	}

	function close() { R.open = false; R.gen ++; $( 'results' ).classList.remove( 'on' ); }

	return { home, career, show, close, runReset, runGain, get open() { return R.open; }, get again() { return R.again; } };

}
