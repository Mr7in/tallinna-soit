// The career: one frame around everything there is to do in the city (Martin, 7 Dec 2026, from the gamification audit:
// "too many mini challenges, the player is lost"). Nothing here is a new currency: XP stays the one bar.
//
//   districts    Tallinn's districts and the towns around it (badges.js DISTRICTS). Every collectible and event belongs to
//                the nearest centre, so each district is a checklist made of what the game already has: badges, viewpoints,
//                fuel stations, food places, circuits, sprints, drift areas. 100 % of a district: XP, a title, its colour
//                on the big map.
//   next goal    one goal on screen at a time (#goal: what, how far, an arrow), picked for the player: the onboarding
//                steps first, then the nearest open thing in the district the car is in, then the nearest anywhere
//   onboarding   the first five minutes, five steps, no text walls: fill up, a badge, a viewpoint, a sprint, food
//   food         "Kõht tühi": drive-throughs, burger and kebab places (public/shopsigns.json). Stop in front for a moment:
//                a new place goes into the collection, every chain has its bonus
//   courier      "Kuller": after an order, take the delivery to a home or an office across town (public/courier-addr.json)
//                against the clock; the food cools fast and every jump, hit, hard stop, kerb and drift does something to it
//                (src/courier.js). Each delivery gets 1.0..5.0 stars; the rating is the average of the last 20; XP by stars.
//   daily drive  "Päeva sõit": one sprint and one car a day, the same for everyone, three tries, its own leaderboard
//   street       "Tänavarekordid": every long named street is a time record from end to end (both ways), the holder's
//                name is on the street; the worker mails the holder when the record is taken
//   Thursday     "Neljapäeva kokkutulek": on Thursday evenings XP counts double at the Ülemiste car park (the real meet)
//   photos       photo mode (V) at a viewpoint: a first photo there gives XP
//   account      the moments to ask for an account: a first leaderboard time, a new car, a district taken, a third session.
//                A small card, never a wall, never in a race.

import { DISTRICTS } from './badges.js';
import { STATIONS } from './fuel-stations.js';
import { t, getLang } from './i18n.js';
import { makeBag, bagText, mishap, LOSS, MAX_LOSS, COLD, HOT, LATE_S, RATED, BOARD_MIN, starText, KIND_NAME } from './courier.js';

export const CAREER_XP = { district: 500, food: 75, foodChain: 300, foodAll: 1000, step: 40, courier: [ 60, 2.2, 260 ], photo: 100, daily: 150, street: 120, streetRec: 60 };
// where the Thursday meet is (the Ülemiste keskus car park) and when (local time)
const MEET = { x: null, z: null, r: 330, day: 4, from: 18, to: 23 };

// food places: chains by name, local favourites by name, and the kebab / döner / burger / shawarma places
const CHAINS = [ [ /mcdonald/i, "McDonald's" ], [ /hesburger/i, 'Hesburger' ], [ /\bkfc\b/i, 'KFC' ], [ /burger king/i, 'Burger King' ] ];
const LOCAL = /^(staap|räägupesa)$/i;
const KINDS = /kebab|kebap|döner|doner|shaurma|shawarma|burger|grill/i;
const SKIP = /autostaap|gallery|baar$|pubi?$/i;
function foodChain( name ) {

	for ( const [ re, c ] of CHAINS ) if ( re.test( name ) ) return c;
	if ( LOCAL.test( name.trim() ) ) return t( 'Legendid' );
	if ( /kebab|kebap|döner|doner|shaurma|shawarma/i.test( name ) ) return t( 'Kebab ja döner' );
	return t( 'Burgerid' );

}

// a place key that stays the same when the list is rebuilt: a 10 m grid cell, under 2^24 for the server
const keyOf = ( x, z ) => ( Math.round( x / 10 ) + 2048 ) * 4096 + ( Math.round( z / 10 ) + 2048 );
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String( d.getMonth() + 1 ).padStart( 2, '0' ) + '-' + String( d.getDate() ).padStart( 2, '0' ); };
const seedOf = s => { let h = 2166136261; for ( const ch of s ) { h ^= ch.charCodeAt( 0 ); h = Math.imul( h, 16777619 ); } return h >>> 0; };
const fmtD = d => d < 1000 ? Math.max( 10, Math.round( d / 10 ) * 10 ) + ' m' : ( d / 1000 ).toFixed( 1 ).replace( '.', ',' ) + ' km';
const slug = s => s.normalize( 'NFD' ).replace( /[̀-ͯ]/g, '' ).toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-|-$/g, '' ).slice( 0, 28 );

// what an event is, said on the start prompt (Martin: at the start he had no idea what to do)
const EV_HELP = {
	sprint: 'Sõida siit finišisse nii kiiresti kui saad. Roheline nool minikaardil näitab finiši suunda.',
	circuit: 'Sõida ringe läbi kõigi väravate. Iga ring on uus katse, parim aeg läheb tabelisse.',
	gym: 'Sõida koonuste vahelt rada läbi nii kiiresti kui saad. Koonuseid ära maha sõida.',
	drift: 'Sul on 4 minutit, et alas võimalikult palju driftipunkte koguda. Alast välja minnes katkeb kombo.',
};

// the cars a new player starts with; the other open cars come in the first levels (badges.js EARLY)
export const STARTERS = [ 'touring', 'coupe', 'rally', 'sierra' ];

export class Career {

	// c: { store, game, xp, account, vehicle, worldToEN, toLest, $, track, toast, isTouch, padSeen(), carOpen, specOf,
	//      selectCar, carId(), openAccount(), googleStart(), openResults( o ), fmtTime, kmh(), busy() }
	constructor( c ) {

		this.c = c;
		const S = c.store;
		this.found = { food: new Set( S.get( 'food1', [] ) ), photo: new Set( S.get( 'photo1', [] ) ) };
		this.onb = S.get( 'onb', null ); // onboarding step (0..4), 99 = done, null = not started (a returning player skips it)
		this.distDone = new Set( S.get( 'distDone', [] ) );
		this.food = []; this.streets = []; this.items = null; this.dist = [];
		this.goal = null; this.goalT = 0; this.foodT = 0; this.foodAt = null; this.foodCool = {};
		this.courier = null; this.offer = null; this.street = null; this.streetCool = 0; this.daily = null; this.acp = new Set( S.get( 'acp', [] ) );
		this.sess = S.get( 'sess', 0 ) + 1; S.set( 'sess', this.sess );
		this.air = 0; this.lastT = 0;
		this.dcentres = DISTRICTS.map( q => ( { name: q.name, ...c.toLest( q.lat, q.lon ) } ) );
		fetch( './shopsigns.json' ).then( r => r.json() ).then( d => this.loadFood( d ) ).catch( () => {} );
		fetch( './city/streets.json' ).then( r => r.json() ).then( d => this.loadStreets( d ) ).catch( () => {} );
		this.el = { goal: c.$( 'goal' ), gl: c.$( 'goal-l' ), gt: c.$( 'goal-t' ), gd: c.$( 'goal-d' ), ga: c.$( 'goal-a' ), gs: c.$( 'goal-s' ), prompt: c.$( 'cprompt' ), pt: c.$( 'cp-t' ), ps: c.$( 'cp-s' ), pk: c.$( 'cp-k' ), task: c.$( 'ctask' ), acp: c.$( 'acprompt' ) };
		c.$( 'cp-go' ).onclick = () => this.act();
		c.$( 'acp-go' ).onclick = () => { this.hideAcc(); c.googleStart(); };
		c.$( 'acp-mail' ).onclick = () => { this.hideAcc(); c.openAccount(); };
		c.$( 'acp-x' ).onclick = () => this.hideAcc();

	}

	// ---------- data ----------
	loadFood( d ) {

		const seen = new Set();
		for ( const q of d ) {

			const [ x, z, , , , name, style ] = q;
			if ( SKIP.test( name ) ) continue;
			const chain = [ 13, 14, 22 ].includes( style ) || CHAINS.some( ( [ re ] ) => re.test( name ) );
			if ( ! chain && ! LOCAL.test( name.trim() ) && ! KINDS.test( name ) ) continue;
			const k = keyOf( x, z );
			if ( seen.has( k ) ) continue;
			seen.add( k );
			this.food.push( { k, x, z, name: name.replace( /…$/, '' ), chain: foodChain( name ) } );

		}

		this.foodTotal = {};
		for ( const f of this.food ) this.foodTotal[ f.chain ] = ( this.foodTotal[ f.chain ] || 0 ) + 1;
		this.items = null;

	}

	// long named streets as records: the pieces of one name joined end to end, the longest chain from 700 m to 6 km
	loadStreets( d ) {

		const by = new Map();
		for ( const L of d.lines || [] ) { const a = by.get( L[ 0 ] ) || []; a.push( L.slice( 1 ) ); by.set( L[ 0 ], a ); }
		const out = [];
		for ( const [ n, parts ] of by ) {

			const name = d.names[ n ];
			if ( ! name || /ringtee|—/.test( name ) ) continue;
			const chains = parts.map( p => p.slice() );
			// join pieces whose ends meet (8 m), as long as any do
			for ( let again = true; again; ) {

				again = false;
				for ( let i = 0; i < chains.length && ! again; i ++ ) for ( let j = 0; j < chains.length && ! again; j ++ ) {

					if ( i === j ) continue;
					const A = chains[ i ], B = chains[ j ], ae = A.length - 2;
					const near = ( x0, z0, x1, z1 ) => Math.hypot( x0 - x1, z0 - z1 ) < 8;
					let C = null;
					if ( near( A[ ae ], A[ ae + 1 ], B[ 0 ], B[ 1 ] ) ) C = A.concat( B.slice( 2 ) );
					else if ( near( A[ ae ], A[ ae + 1 ], B[ B.length - 2 ], B[ B.length - 1 ] ) ) C = A.concat( rev( B ).slice( 2 ) );
					if ( C ) { chains[ i ] = C; chains.splice( j, 1 ); again = true; }

				}

			}

			let best = null, bl = 0;
			for ( const C of chains ) { const l = lenOf( C ); if ( l > bl ) { bl = l; best = C; } }
			if ( bl < 700 || bl > 6000 ) continue;
			// keep a point every ~10 m at most and the running length
			const P = [ best[ 0 ], best[ 1 ] ], S = [ 0 ];
			for ( let i = 2; i < best.length; i += 2 ) { const dx = best[ i ] - P[ P.length - 2 ], dz = best[ i + 1 ] - P[ P.length - 1 ], l = Math.hypot( dx, dz ); if ( l < 0.5 ) continue; P.push( best[ i ], best[ i + 1 ] ); S.push( S[ S.length - 1 ] + l ); }
			out.push( { name, id: 'st.' + slug( name ), P, S, len: S[ S.length - 1 ] } );

		}

		// two streets with the same slug (rare): the longer keeps it
		out.sort( ( a, b ) => b.len - a.len );
		const ids = new Set();
		this.streets = out.filter( s => ! ids.has( s.id ) && ids.add( s.id ) ).slice( 0, 220 );

	}

	// ---------- the checklist of every district ----------
	districtOf( x, z ) {

		const p = this.c.worldToEN( x, z );
		let best = this.dcentres[ 0 ], bd = Infinity;
		for ( const q of this.dcentres ) { const d = Math.hypot( q.E - p.E, q.N - p.N ); if ( d < bd ) { bd = d; best = q; } }
		return best.name;

	}

	build() {

		const g = this.c.game, d = g.data;
		if ( ! d ) return null;
		const it = [];
		d.tokens.forEach( ( q, i ) => it.push( { kind: 'token', i, x: q[ 0 ], z: q[ 1 ] } ) );
		d.views.forEach( ( q, i ) => it.push( { kind: 'view', i, x: q[ 1 ], z: q[ 2 ], name: q[ 0 ] } ) );
		for ( const s of STATIONS ) it.push( { kind: 'fuel', k: s.k, x: s.x, z: s.z, name: s.chain } );
		for ( const f of this.food ) it.push( { kind: 'food', k: f.k, x: f.x, z: f.z, name: f.name } );
		d.tracks.forEach( ( T, i ) => { if ( T.pts && T.pts.length ) { const k = ( T.gates && T.gates[ 0 ] ) || 0; it.push( { kind: T.gym ? 'gym' : 'circuit', i, id: T.id, x: T.pts[ k * 3 ], z: T.pts[ k * 3 + 1 ], name: T.name } ); } } );
		d.sprints.forEach( ( S, i ) => it.push( { kind: 'sprint', i, id: S.id || 'sprint.' + i, x: S.a[ 0 ], z: S.a[ 1 ], name: S.name } ) );
		( d.zones || [] ).forEach( ( Z, i ) => it.push( { kind: 'drift', i, id: Z.id, x: Z.start[ 0 ], z: Z.start[ 1 ], name: Z.name } ) );
		for ( const q of it ) q.d = this.districtOf( q.x, q.z );
		this.items = it;
		return it;

	}

	done( q ) {

		const g = this.c.game;
		switch ( q.kind ) {

			case 'token': return g.found.tokens.has( q.i );
			case 'view': return g.found.views.has( q.i );
			case 'fuel': return g.found.fuel.has( q.k );
			case 'food': return this.found.food.has( q.k );
			case 'circuit': case 'gym': return !! ( g.best( q.id ) || g.best( q.id + '.r' ) );
			case 'sprint': return !! g.best( q.id );
			case 'drift': return !! g.dzBest[ q.id ];

		}

		return false;

	}

	// per district: { name, n, done, pct, kinds: { kind: [ done, all ] } }
	districts() {

		const it = this.items || this.build();
		if ( ! it ) return [];
		const m = new Map( this.dcentres.map( q => [ q.name, { name: q.name, E: q.E, N: q.N, n: 0, done: 0, kinds: {} } ] ) );
		for ( const q of it ) {

			const D = m.get( q.d ), k = q.kind === 'gym' ? 'circuit' : q.kind, ok = this.done( q );
			D.n ++; if ( ok ) D.done ++;
			const a = D.kinds[ k ] || ( D.kinds[ k ] = [ 0, 0 ] ); a[ 1 ] ++; if ( ok ) a[ 0 ] ++;

		}

		return [ ...m.values() ].filter( D => D.n ).map( D => ( { ...D, pct: D.n ? D.done / D.n : 0, left: D.n - D.done, label: D.name.toUpperCase() + '  ' + Math.floor( D.done / D.n * 100 ) + ' %' } ) );

	}

	// a district finished: XP, a title of its own, its colour on the map
	checkDistricts() {

		for ( const D of this.districts() ) {

			if ( D.done < D.n || this.distDone.has( D.name ) ) continue;
			this.distDone.add( D.name ); this.c.store.set( 'distDone', [ ...this.distDone ] );
			this.c.xp.add( CAREER_XP.district, t( '%d vallutatud' ).replace( '%d', D.name ), 'district' );
			this.c.game.pop( t( '%d VALLUTATUD' ).replace( '%d', D.name.toUpperCase() ), 'good', 4.5, t( 'Uus tiitel' ) + ': ' + titleOfDistrict( D.name ) );
			this.c.track( 'district', D.name, '', this.distDone.size );
			this.askAccount( 'district' );

		}

	}

	// ---------- the next goal ----------
	// onboarding: the five first steps. A new player starts with a nearly empty tank at Kristiine.
	startOnboarding( isNew ) {

		if ( this.onb !== null ) return;
		this.onb = isNew ? 0 : 99;
		this.c.store.set( 'onb', this.onb );
		if ( isNew ) { const g = this.c.game; g.tank = 0.2; g.tankSaved = 0.2; g.store.set( 'tank', 0.2 ); }

	}

	stepTarget( s ) {

		const g = this.c.game, d = g.data, p = this.c.vehicle.pos, it = this.items || this.build();
		const nearest = list => { let b = null, bd = Infinity; for ( const q of list ) { const dd = Math.hypot( q.x - p.x, q.z - p.z ); if ( dd < bd ) { bd = dd; b = q; } } return b; };
		if ( ! it ) return null;
		switch ( s ) {

			case 0: { const q = nearest( it.filter( q => q.kind === 'fuel' && ! this.done( q ) ) ); return q && { ...q, label: t( 'Paak on peaaegu tühi' ), sub: t( 'Sõida tanklasse ja peatu katuse all' ) }; }
			case 1: { const q = nearest( it.filter( q => q.kind === 'token' && ! this.done( q ) ) ); return q && { ...q, label: t( 'Leia Tallinna märk' ), sub: t( 'Sõida sinisest märgist läbi' ) }; }
			case 2: { const q = nearest( it.filter( q => q.kind === 'view' && ! this.done( q ) ) ); return q && { ...q, label: t( 'Leia vaatekoht' ), sub: t( 'Peatu sinise valgussamba juures' ) }; }
			case 3: { const q = nearest( it.filter( q => q.kind === 'sprint' ) ); return q && { ...q, label: t( 'Sõida sprint' ), sub: t( 'Starti jõudes vajuta %k' ).replace( '%k', this.keyName() ) }; }
			case 4: { const q = nearest( it.filter( q => q.kind === 'food' && ! this.done( q ) ) ); return q && { ...q, label: t( 'Kõht on tühi' ), sub: t( 'Peatu söögikoha ees' ) }; }

		}

		return null;

	}

	stepDone( s ) {

		const g = this.c.game;
		if ( ! this._base ) this._base = { fuel: g.found.fuel.size, tokens: g.found.tokens.size, views: g.found.views.size, food: this.found.food.size };
		const B = this._base;
		switch ( s ) {

			case 0: return g.found.fuel.size > B.fuel || g.tank > 0.95;
			case 1: return g.found.tokens.size > B.tokens;
			case 2: return g.found.views.size > B.views;
			case 3: return !! this.sprintDone;
			case 4: return this.found.food.size > B.food;

		}

		return true;

	}

	pickGoal() {

		const p = this.c.vehicle.pos;
		if ( this.courier ) { const C = this.courier; return { kind: 'courier', x: C.x, z: C.z, label: t( 'Kuller' ) + ': ' + C.to, sub: '' }; }
		if ( this.onb !== null && this.onb < 5 ) {

			while ( this.onb < 5 && this.stepDone( this.onb ) ) {

				this.onb ++; this._base = null; this.c.store.set( 'onb', this.onb === 5 ? 99 : this.onb );
				this.c.xp.add( CAREER_XP.step, t( 'Samm tehtud' ), 'step' );
				if ( this.onb === 5 ) { this.onb = 99; this.c.game.pop( t( 'OLED VALMIS' ), 'good', 5, t( 'Vallutame nüüd Tallinna linnaosa kaupa. Suur kaart (M) näitab, kui palju igas on tehtud.' ) ); this.c.track( 'onboard', 'done' ); return null; }

			}

			const T = this.stepTarget( this.onb );
			if ( T ) return { ...T, step: this.onb + 1 };

		}

		const it = this.items || this.build();
		if ( ! it ) return null;
		const here = this.districtOf( p.x, p.z );
		const cheap = q => q.kind === 'token' || q.kind === 'fuel' || q.kind === 'view' || q.kind === 'food';
		let best = null, bs = Infinity;
		for ( const q of it ) {

			if ( this.done( q ) ) continue;
			const d = Math.hypot( q.x - p.x, q.z - p.z );
			// the district the car is in first, quick finds before events, nothing far across the map while something is near
			const s = d * ( q.d === here ? 1 : 2.5 ) * ( cheap( q ) ? 1 : 1.6 );
			if ( s < bs ) { bs = s; best = q; }

		}

		if ( ! best ) return null;
		const D = this.districts().find( x => x.name === best.d );
		return { ...best, label: this.labelOf( best ), sub: D ? `${D.name} ${Math.floor( D.pct * 100 )} %` : '' };

	}

	labelOf( q ) {

		switch ( q.kind ) {

			case 'token': return t( 'Tallinna märk' );
			case 'view': return t( 'Vaatekoht' ) + ': ' + q.name;
			case 'fuel': return t( 'Tankla' ) + ': ' + q.name;
			case 'food': return t( 'Söögikoht' ) + ': ' + q.name;
			case 'circuit': return t( 'Ringrada' ) + ': ' + t( q.name );
			case 'gym': return t( 'Gymkhana' ) + ': ' + t( q.name );
			case 'sprint': return t( 'Sprint' ) + ': ' + q.name;
			case 'drift': return t( 'Driftiala' ) + ': ' + q.name;

		}

		return '';

	}

	keyName() { return this.c.padSeen() ? t( 'D-pad alla' ) : this.c.isTouch ? t( 'nuppu' ) : 'Enter'; }

	// ---------- every frame ----------
	update( dt ) {

		const c = this.c, g = c.game;
		if ( ! g.data ) return;
		this.lastT += dt;
		const p = c.vehicle.pos, kmh = c.kmh(), busy = c.busy(), free = ! g.run && ! g.cine && ! busy;
		// food: stop in front of the place for a moment
		// metres driven since the drive began or since the last order: a place only takes an order from a car that drove up
		// to it (the game starts at Kristiine with food places a few metres away)
		this.odo = ( this.odo || 0 ) + kmh / 3.6 * dt;
		if ( free && this.food.length ) {

			const f = kmh <= 4 && this.odo > 60 ? this.foodNear( p.x, p.z, 16 ) : null;
			if ( f && f === this.foodAt ) { this.foodT += dt; if ( this.foodT >= 1.4 && this.foodDone !== f ) { this.foodDone = f; this.odo = 0; this.order( f ); } }
			else { this.foodAt = f; this.foodT = 0; if ( ! f ) this.foodDone = null; }

		}

		// in the air (the courier's food)
		const air = ! c.vehicle.wheels.some( w => w.contact );
		this.air = air ? this.air + dt : 0;
		if ( this.courier ) this.courierStep( dt, p, kmh );
		if ( this.street ) this.streetStep( dt, p, kmh ); else if ( free && ! this.courier && ( this.streetCool -= dt ) <= 0 ) { this.streetCool = 0.25; this.streetStart( p, kmh ); }
		if ( this.offer ) { this.offer.t -= dt; if ( this.offer.t <= 0 || g.run ) this.hidePrompt(); }

		// the daily drive's car goes back when its run is over
		if ( this.daily ) { if ( g.run ) this.daily.seen = true; else if ( this.daily.seen ) this.runOver(); }
		this.goalT -= dt;
		if ( this.goalT <= 0 ) {

			this.goalT = 0.3;
			this.goal = g.run || g.cine ? null : this.pickGoal();
			this.paintGoal( p, kmh );
			if ( ( this.distT = ( this.distT || 0 ) - 0.3 ) <= 0 ) { this.distT = 3; this.checkDistricts(); }

		}

	}

	// Where the player has to drive right now, for the arrow on the minimap (Martin, 7 Dec 2026: "every mission that sends
	// you somewhere shows an eye-catching arrow on the minimap towards the target"): a sprint's finish, the courier's
	// customer, the daily drive, an onboarding step. Not on circuits, not in drift sessions, not in plain free roam.
	missionTarget() {

		const g = this.c.game, r = g.run;
		if ( r ) return r.type === 'sprint' && r.state !== 'done' ? { x: r.S.b[ 0 ], z: r.S.b[ 1 ], kind: 'sprint' } : null;
		if ( this.courier ) return { x: this.courier.x, z: this.courier.z, kind: 'courier' };
		const G = this.goal;
		if ( G && G.step ) return { x: G.x, z: G.z, kind: G.kind || 'view' };
		return null;

	}

	paintGoal( p, kmh ) {

		const G = this.goal, E = this.el, c = this.c, g = c.game;
		// the goal's pillar in its own colour (src/beacons.js): a fuel station yellow, food and the courier's customer orange; an event
		// start or a viewpoint already has its pillar, which is lit up instead. Badges have their holograms.
		g.goalPillar( G && ! g.run ? G : null );
		// a sprint just started: say what to do, once per run
		if ( g.run && g.run.type === 'sprint' && g.run !== this.hinted ) { this.hinted = g.run; setTimeout( () => { if ( g.run === this.hinted ) g.pop( t( 'SÕIDA FINIŠISSE' ), '', 4, t( 'Roheline nool minikaardil näitab finiši suunda. Väljas teelt jookseb aeg kiiremini.' ) ); }, 3800 ); }
		E.goal.classList.toggle( 'on', !! G );
		E.goal.dataset.k = G ? ( G.kind === 'step' ? 'view' : G.kind ) : '';
		if ( ! G ) { this.eventOffer( p, kmh ); return; }
		const d = Math.hypot( G.x - p.x, G.z - p.z );
		E.gl.textContent = G.step ? t( 'Samm %n / 5' ).replace( '%n', G.step ) : G.kind === 'courier' ? t( 'Tellimus' ) : t( 'Järgmine' );
		E.gt.textContent = G.label; E.gs.textContent = G.sub || '';
		E.gd.textContent = fmtD( d );
		const rel = Math.atan2( G.x - p.x, G.z - p.z ) - c.vehicle.yaw;
		E.ga.style.transform = `rotate(${( - rel * 180 / Math.PI ).toFixed( 0 )}deg)`;
		E.goal.classList.toggle( 'near', d < 60 );
		this.eventOffer( p, kmh );

	}

	// At the start of any event (every start has its pillar, driven or not, the goal or not): the offer to start it.
	// Drift areas start by stopping inside them (modes.js), so they get no prompt.
	eventOffer( p, kmh ) {

		const it = this.items || this.build(), g = this.c.game;
		let q = null, bd = 45;
		if ( it && ! g.run ) for ( const e of it ) {

			if ( e.kind !== 'sprint' && e.kind !== 'circuit' && e.kind !== 'gym' ) continue;
			const d = Math.hypot( e.x - p.x, e.z - p.z );
			if ( d < bd ) { bd = d; q = e; }

		}

		if ( q && kmh < 70 && ! this.offer ) this.showOffer( { kind: 'event', q, t: 12 }, this.labelOf( q ), t( 'Alusta' ), EV_HELP[ q.kind ] ? t( EV_HELP[ q.kind ] ) : '' );
		if ( this.offer && this.offer.kind === 'event' && ( ! q || q.id !== this.offer.q.id ) ) this.hidePrompt();

	}

	// ---------- the prompt (one action at a time: start an event, take a delivery, the daily drive) ----------
	showOffer( o, text, sub, help = '' ) {

		const E = this.el;
		this.offer = o;
		E.pt.textContent = text; E.ps.textContent = sub;
		this.c.$( 'cp-d' ).textContent = help;
		E.pk.textContent = this.c.padSeen() ? '▼' : this.c.isTouch ? '' : 'Enter';
		E.prompt.style.top = this.c.hudSlot() + 'px';
		E.prompt.classList.add( 'on' );

	}

	hidePrompt() { this.offer = null; this.el.prompt.classList.remove( 'on' ); }
	hasOffer() { return !! this.offer; }

	act() {

		const o = this.offer, g = this.c.game;
		if ( ! o || g.run ) return false;
		this.hidePrompt();
		if ( o.kind === 'event' ) {

			const q = o.q;
			if ( q.kind === 'sprint' ) g.startSprint( q.i );
			else if ( q.kind === 'drift' ) g.startDrift( q.i );
			else g.startCircuit( q.i );

		} else if ( o.kind === 'courier' ) this.startCourier( o.f );
		return true;

	}

	// ---------- food ----------
	foodNear( x, z, r ) {

		let b = null, bd = r;
		for ( const f of this.food ) { const d = Math.hypot( f.x - x, f.z - z ); if ( d < bd ) { bd = d; b = f; } }
		return b;

	}

	order( f ) {

		const c = this.c, first = ! this.found.food.has( f.k ), g = c.game;
		if ( first ) {

			this.found.food.add( f.k ); c.store.set( 'food1', [ ...this.found.food ] );
			c.onFound( 'food', f.k );
			c.xp.add( CAREER_XP.food, t( 'Uus söögikoht' ), 'food' );
			const have = ch => this.food.filter( q => q.chain === ch && this.found.food.has( q.k ) ).length;
			if ( have( f.chain ) === this.foodTotal[ f.chain ] && this.foodTotal[ f.chain ] > 1 ) c.xp.add( CAREER_XP.foodChain, f.chain + ' ' + t( 'täis' ), 'food' );
			if ( this.found.food.size === this.food.length ) c.xp.add( CAREER_XP.foodAll, t( 'Kõik söögikohad' ), 'food' );
			g.pop( t( 'KÕHT TÄIS' ) + ` · ${this.found.food.size}/${this.food.length}`, 'good', 3, f.name );
			c.track( 'food', f.chain, f.name, this.found.food.size );

		} else if ( ( this.foodCool[ f.k ] || 0 ) < performance.now() ) { this.foodCool[ f.k ] = performance.now() + 600000; g.pop( t( 'TELLIMUS VÕETUD' ), '', 2, f.name ); }

		// and a delivery to take, if none runs
		if ( ! this.courier ) {

			this.loadAddr();
			this.showOffer( { kind: 'courier', f, t: 10 }, t( 'Kuller: vii tellimus kliendile' ), t( 'Võta tellimus' ), t( 'Vii toit kliendi koju või kontorisse enne, kui see jahtub. Iga hüpe, kokkupõrge, järsk pidurdus, äärekivi ja drift rikub toitu. Hoia oma reiting 5 tärni lähedal.' ) );

		}

	}

	// ---------- courier ----------
	// the customers: homes, blocks of flats and offices with an address (public/courier-addr.json, scripts/courier/build-addresses.py),
	// the point on the street in front of them is where the car stops
	loadAddr() {

		if ( ! this.addrP ) this.addrP = fetch( './courier-addr.json' ).then( r => r.json() ).then( d => {

			const A = [], P = d.p;
			for ( let i = 0; i < P.length; i += 6 ) A.push( { x: P[ i ], z: P[ i + 1 ], k: P[ i + 2 ], s: d.s[ P[ i + 3 ] ], n: P[ i + 4 ], name: P[ i + 5 ] >= 0 ? d.n[ P[ i + 5 ] ] : '' } );
			return ( this.addr = A );

		} ).catch( () => ( this.addrP = null, [] ) );
		return this.addrP;

	}

	rating() {

		const R = this.c.store.get( 'courR', [] );
		return R.length ? { avg: R.reduce( ( a, b ) => a + b, 0 ) / R.length, n: R.length } : null;

	}

	async startCourier( f ) {

		const c = this.c, p = c.vehicle.pos;
		const A = this.addr || await this.loadAddr();
		if ( this.courier || c.game.run ) return;
		// 800 m .. 2.6 km away; a home most often, then a block of flats, sometimes an office
		const near = ( A || [] ).filter( q => { const d = Math.hypot( q.x - p.x, q.z - p.z ); return d > 800 && d < 2600; } );
		if ( ! near.length ) { c.game.pop( t( 'Siin pole praegu tellimusi' ), '', 2 ); return; }
		let r = Math.random(), want = r < 0.45 ? 0 : r < 0.8 ? 1 : 2, pool = near.filter( q => q.k === want );
		if ( ! pool.length ) pool = near;
		const q = pool[ Math.floor( Math.random() * pool.length ) ], d = Math.hypot( q.x - p.x, q.z - p.z );
		const en = getLang() === 'en';
		let to = q.s + ' ' + q.n;
		if ( q.k === 1 ) to += '-' + ( 1 + Math.floor( Math.random() * 60 ) );
		if ( q.k === 2 && q.name ) to = q.name + ', ' + to;
		const bag = makeBag( f.chain, f.name );
		// the food is cold at the limit: well under the time it used to have (Martin, 9 Dec 2026: "a little urgency", about twice as fast)
		const limit = Math.round( d * 1.45 / 20 + 15 );
		this.courier = { x: q.x, z: q.z, to, kind: KIND_NAME[ q.k ][ en ? 1 : 0 ], from: f.name, bag, t: 0, limit, d,
			knock: 0, n: 0, used: new Set(), stage: 0, msg: '', msgT: 0, airT: 0, airVy: 0, prevVy: 0, lastImp: 0, hist: [],
			slideT: 0, cool: { jump: 0, crash: 0, brake: 0, kerb: 0, drift: 0 }, landT: 9, crashT: 9 };
		c.game.pop( t( 'KULLER' ), '', 4, `${f.name} → ${to} (${KIND_NAME[ q.k ][ en ? 1 : 0 ]}) · ${bagText( bag )} · ${limit} s` );
		c.track( 'courier', 'start', f.chain, Math.round( d ), q.k );

	}

	// one knock to the bag: stars off by its size, a line about what happened
	knock( cat, size ) {

		const C = this.courier, [ lo, hi ] = LOSS[ cat ];
		const loss = Math.min( MAX_LOSS.knock - C.knock, lo + ( hi - lo ) * Math.max( 0, Math.min( 1, size ) ) );
		C.cool[ cat ] = cat === 'drift' ? 2.5 : cat === 'kerb' || cat === 'brake' ? 1.8 : 0.9;
		if ( loss <= 0.005 ) return;
		C.knock += loss; C.n ++;
		const line = mishap( cat, C.bag, C.used ) || '';
		const minus = '−' + loss.toFixed( 1 ).replace( '.', getLang() === 'en' ? '.' : ',' ) + ' ★';
		if ( cat === 'jump' || cat === 'crash' || loss >= 0.3 ) this.c.game.pop( cat === 'jump' ? t( 'TOIT LENDAS' ) : cat === 'crash' ? t( 'KOTT SAI PIHTA' ) : t( 'TOIT LOKSUB' ), '', 3, line + '  ' + minus );
		C.msg = line + '  ' + minus; C.msgT = 4;

	}

	stars( C, left ) {

		const warm = Math.max( 0, Math.min( 1, left / C.limit ) );
		// the first third of the time the food is still hot; then it cools; late, a star every LATE_S seconds
		const cold = left >= 0 ? COLD * Math.pow( Math.max( 0, ( HOT - warm ) / HOT ), 1.3 ) : Math.min( MAX_LOSS.cold, COLD - left / LATE_S );
		return Math.round( Math.max( 1, Math.min( 5, 5 - C.knock - cold ) ) * 10 ) / 10;

	}

	courierStep( dt, p, kmh ) {

		const C = this.courier, c = this.c, E = this.el.task, v = c.vehicle;
		C.t += dt;
		for ( const k in C.cool ) C.cool[ k ] -= dt;
		C.landT += dt; C.crashT += dt;
		const vy = v.vel.y, hs = Math.hypot( v.vel.x, v.vel.z );

		// jumps: judged on landing, by the time in the air and how hard it came down
		if ( this.air > 0 ) { C.airT = this.air; C.airVy = Math.min( C.airVy, vy ); }
		else if ( C.airT > 0 ) {

			if ( C.airT > 0.35 && C.cool.jump <= 0 ) this.knock( 'jump', ( C.airT - 0.35 ) / 1.2 + Math.max( 0, - C.airVy - 5 ) / 20 );
			C.airT = 0; C.airVy = 0; C.landT = 0;

		}

		// hits (walls, trees, rails, cars, poles); the ground is the landing's
		const imp = v.impact || 0;
		if ( imp > 0.2 && imp > C.lastImp + 0.12 && v.hitKind !== 'ground' && C.landT > 0.4 && C.cool.crash <= 0 ) { this.knock( 'crash', ( imp - 0.2 ) / 0.8 ); C.crashT = 0; }
		C.lastImp = imp;

		// hard braking: speed lost over 0.4 s, not from a hit
		C.hist.push( [ C.t, hs ] );
		while ( C.hist.length > 2 && C.t - C.hist[ 0 ][ 0 ] > 0.4 ) C.hist.shift();
		const h0 = C.hist[ 0 ], span = C.t - h0[ 0 ];
		if ( span > 0.3 && h0[ 1 ] > 8 && this.air === 0 && C.crashT > 0.6 && C.cool.brake <= 0 ) {

			const dec = ( h0[ 1 ] - hs ) / span;
			if ( dec > 8.5 ) this.knock( 'brake', ( dec - 8.5 ) / 6 );

		}

		// kerbs and bumps: a sudden kick of the body upwards while on the wheels
		const kick = vy - C.prevVy;
		if ( this.air === 0 && kmh > 15 && C.landT > 0.6 && C.crashT > 0.6 && Math.abs( kick ) > 1.1 && C.cool.kerb <= 0 ) this.knock( 'kerb', ( Math.abs( kick ) - 1.1 ) / 2 );
		C.prevVy = vy;

		// drifting: a slide held for a moment swings the bag
		if ( this.air === 0 && kmh > 25 && Math.abs( v.slide || 0 ) > 0.38 ) C.slideT += dt; else C.slideT = Math.max( 0, C.slideT - dt );
		if ( C.slideT > 0.7 && C.cool.drift <= 0 ) { this.knock( 'drift', ( Math.abs( v.slide ) - 0.38 ) / 0.4 ); C.slideT = 0; }

		const left = C.limit - C.t, warm = Math.max( 0, left / C.limit );
		// the food cooling: a line at half, a quarter and cold
		const stage = warm <= 0 ? 3 : warm < 0.25 ? 2 : warm < 0.5 ? 1 : 0;
		if ( stage > C.stage ) { C.stage = stage; const line = mishap( 'cold', C.bag, C.used, stage ); if ( line ) { C.msg = line; C.msgT = 4; } }
		C.msgT -= dt;
		const now = this.stars( C, left );
		E.classList.add( 'on' );
		E.innerHTML = `<small>${t( 'Kuller' )} → ${esc( C.to )}</small><b>${Math.max( 0, Math.ceil( left ) )} s · ${starText( now )}</b><span class="bars"><i style="width:${( warm * 100 ).toFixed( 0 )}%"></i></span><em>${esc( C.msgT > 0 ? C.msg : left < 0 ? t( 'Toit on külm, klient ootab' ) : t( 'Toit soe' ) + ' · ' + bagText( C.bag ) )}</em>`;

		if ( Math.hypot( C.x - p.x, C.z - p.z ) < 22 && kmh < 12 ) {

			this.courier = null; E.classList.remove( 'on' );
			const R = this.rate( now );
			const [ base, perS, max ] = CAREER_XP.courier, xp = Math.round( Math.min( max, base + Math.max( 0, left ) * perS ) * now / 5 );
			c.xp.add( xp, t( 'Tellimus kohal' ), 'courier' );
			const st = c.store.get( 'cour', { n: 0, day: '', dn: 0 } );
			st.n ++; if ( st.day !== today() ) { st.day = today(); st.dn = 0; } st.dn ++;
			c.store.set( 'cour', st );
			c.game.pop( ( left > 0 ? t( 'KOHAL!' ) : t( 'HILJA, AGA KOHAL' ) ) + '  ' + starText( now ), now >= 4 ? 'good' : '', 4, `${t( 'Kulleri reiting' )} ${R.avg.toFixed( 2 ).replace( '.', getLang() === 'en' ? '.' : ',' )} ★ (${R.n}) · ${t( 'Täna' )} ${st.dn} ${t( 'tellimust' )}` );
			c.track( 'courier', 'done', String( now ), Math.round( C.t ), Math.round( R.avg * 100 ) );

		} else if ( left < - 60 ) {

			this.courier = null; E.classList.remove( 'on' );
			const R = this.rate( 1 );
			c.game.pop( t( 'TELLIMUS TÜHISTATI' ), '', 3, `${starText( 1 )} · ${t( 'Kulleri reiting' )} ${R.avg.toFixed( 2 ).replace( '.', getLang() === 'en' ? '.' : ',' )} ★` );
			c.track( 'courier', 'cancel', '', Math.round( C.t ), Math.round( R.avg * 100 ) );

		}

	}

	// a delivery's stars into the rating (the last 20); on the board from the 10th delivery on, the best rating counts
	rate( v ) {

		const S = this.c.store, R = S.get( 'courR', [] );
		R.push( v ); while ( R.length > RATED ) R.shift();
		S.set( 'courR', R );
		const r = this.rating();
		if ( r.n >= BOARD_MIN ) {

			const best = S.get( 'courBest', 0 );
			if ( r.avg > best ) { S.set( 'courBest', Math.round( r.avg * 100 ) / 100 ); this.c.score && this.c.score( 'courier', Math.round( r.avg * 100 ) / 100 ); }

		}

		return r;

	}

	cancelCourier() { if ( this.courier ) { this.courier = null; this.el.task.classList.remove( 'on' ); } }

	// ---------- street records ----------
	// begins when the car passes one end of a record street heading along it at 15 km/h or more
	streetStart( p, kmh ) {

		if ( kmh < 15 || ! this.streets.length ) return;
		const v = this.c.vehicle, fx = Math.sin( v.yaw ), fz = Math.cos( v.yaw );
		for ( const s of this.streets ) {

			const P = s.P, n = P.length;
			for ( const dir of [ 0, 1 ] ) {

				const i = dir ? n - 2 : 0, j = dir ? n - 4 : 2;
				if ( Math.abs( P[ i ] - p.x ) > 16 || Math.abs( P[ i + 1 ] - p.z ) > 16 || Math.hypot( P[ i ] - p.x, P[ i + 1 ] - p.z ) > 14 ) continue;
				// the street's first stretch (~30 m) and the car's heading agree
				let k = j; while ( k > 0 && k < n - 2 && Math.hypot( P[ k ] - P[ i ], P[ k + 1 ] - P[ i + 1 ] ) < 30 ) k += dir ? - 2 : 2;
				const ax = P[ k ] - P[ i ], az = P[ k + 1 ] - P[ i + 1 ], al = Math.hypot( ax, az ) || 1;
				if ( ( ax * fx + az * fz ) / al < 0.7 ) continue;
				if ( this.lastStreet === s.id + dir && performance.now() < this.lastStreetT ) continue;
				const id = s.id + ( dir ? '.b' : '.a' );
				this.street = { s, dir, id, t: 0, prog: 0, off: 0, still: 0, best: this.c.game.best( id ), rec: null };
				this.c.account.board( id ).then( r => { if ( this.street && this.street.id === id && r && r.length ) this.street.rec = r[ 0 ]; } ).catch( () => {} );
				return;

			}

		}

	}

	streetStep( dt, p, kmh ) {

		const R = this.street, s = R.s, P = s.P, n = P.length / 2, c = this.c, g = c.game;
		if ( g.run || g.cine ) { this.street = null; this.el.task.classList.remove( 'on' ); return; }
		R.t += dt;
		// progress along the street: the nearest point within a window ahead of the last one
		let bi = R.pi || 0, bd = Infinity;
		const a = Math.max( 0, bi - 4 ), b = Math.min( n - 1, bi + 30 );
		for ( let q = a; q <= b; q ++ ) { const k = R.dir ? n - 1 - q : q, d = Math.hypot( P[ k * 2 ] - p.x, P[ k * 2 + 1 ] - p.z ); if ( d < bd ) { bd = d; bi = q; } }
		const was = R.pi || 0;
		R.pi = bi; R.still = bi > was ? 0 : R.still + dt;
		R.off = bd > 32 ? R.off + dt : 0;
		const done = R.dir ? s.len - s.S[ n - 1 - bi ] : s.S[ bi ], frac = done / s.len;
		const E = this.el.task;
		// only shown once it is clearly a run (150 m in): driving a few metres along a street end is no challenge
		if ( done > 150 ) {

			E.classList.add( 'on' );
			const recTxt = R.rec ? `${t( 'Rekord' )} ${c.fmtTime( R.rec.ms / 1000 )} · ${esc( R.rec.username )}` : R.best ? `${t( 'Sinu parim' )} ${c.fmtTime( R.best.t )}` : t( 'Rekord on veel võtmata' );
			E.innerHTML = `<small>${t( 'Tänavarekord' )} · ${esc( s.name )}</small><b>${c.fmtTime( R.t )}</b><span class="bars"><i style="width:${( frac * 100 ).toFixed( 1 )}%"></i></span><em>${recTxt}</em>`;

		}

		if ( R.off > 3 || R.still > 25 || kmh < 2 && R.t > 4 && done < 150 ) { this.street = null; E.classList.remove( 'on' ); this.lastStreet = s.id + R.dir; this.lastStreetT = performance.now() + 4000; return; }
		if ( bi >= n - 2 && done > s.len - 25 ) this.streetFinish( R );

	}

	streetFinish( R ) {

		const c = this.c, g = c.game, secs = R.t, prev = R.best, isBest = ! prev || secs < prev.t;
		this.street = null; this.el.task.classList.remove( 'on' );
		this.lastStreet = R.s.id + R.dir; this.lastStreetT = performance.now() + 8000;
		if ( secs < 5 ) return;
		if ( isBest ) g.store.set( 'best.' + R.id, { t: secs, car: c.carId() } );
		const beat = R.rec && secs * 1000 < R.rec.ms;
		c.xp.add( CAREER_XP.street, t( 'Tänav läbitud' ), 'street' );
		if ( isBest && prev ) c.xp.add( CAREER_XP.streetRec, t( 'Uus parim aeg' ), 'street' );
		g.pop( beat ? t( 'TÄNAVAREKORD!' ) : t( 'TÄNAV LÄBITUD' ), beat || isBest ? 'good' : '', 4, `${R.s.name} · ${c.fmtTime( secs )}${prev ? ' · ' + t( 'parim' ) + ' ' + c.fmtTime( Math.min( secs, prev.t ) ) : ''}` );
		c.submit( R.id, secs );
		c.track( 'street', R.id, c.carId(), secs, beat ? 1 : 0 );
		if ( ! c.account.user ) this.askAccount( 'time' );

	}

	streetName( id ) {

		const base = id.replace( /\.(a|b)$/, '' ), s = this.streets.find( q => q.id === base );
		return s ? s.name + ( id.endsWith( '.b' ) ? ' ←' : ' →' ) : base.slice( 3 );

	}

	// ---------- the daily drive ----------
	dailyOf() {

		const d = this.c.game.data;
		if ( ! d || ! d.sprints.length ) return null;
		const day = today(), h = seedOf( 'tr-daily-' + day ), i = h % d.sprints.length, car = STARTERS[ ( h >>> 8 ) % STARTERS.length ];
		const st = this.c.store.get( 'daily', {} ), mine = st.day === day ? st : { day, tries: 0, best: null };
		return { day, id: 'daily.' + day.replace( /-/g, '' ), i, S: d.sprints[ i ], car, tries: mine.tries, best: mine.best, left: Math.max( 0, 3 - mine.tries ) };

	}

	startDaily() {

		const D = this.dailyOf(), c = this.c;
		if ( ! D || D.left <= 0 ) return false;
		this.daily = { ...D, prevCar: c.carId() };
		c.selectCar( D.car, true );
		c.game.startSprint( D.i );
		return true;

	}

	// called with every finished sprint (main.js onTime)
	onTime( id, secs ) {

		if ( /^sprint\./.test( id ) ) this.sprintDone = true;
		const D = this.daily, c = this.c;
		if ( ! D || ( D.S.id || 'sprint.' + D.i ) !== id ) return;
		const st = c.store.get( 'daily', {} ), mine = st.day === D.day ? st : { day: D.day, tries: 0, best: null };
		mine.tries ++;
		const first = ! mine.best;
		if ( ! mine.best || secs < mine.best ) mine.best = secs;
		c.store.set( 'daily', mine );
		if ( first ) c.xp.add( CAREER_XP.daily, t( 'Päeva sõit' ), 'daily_drive' );
		c.submit( D.id, secs );
		c.track( 'daily', D.id, D.car, secs, mine.tries );

	}

	// the run ended (finish or stop): back to the car the player drove before the daily drive
	runOver() { if ( this.daily ) { const prev = this.daily.prevCar; this.daily = null; if ( prev && this.c.carOpen( prev ) ) this.c.selectCar( prev, true ); } }

	// ---------- Thursday meet ----------
	meetOn() { const d = new Date(), h = d.getHours(); return d.getDay() === MEET.day && h >= MEET.from && h < MEET.to; }
	// XP multiplier (xp.js Ledger.mult): double at the Ülemiste meet on Thursday evenings
	mult() {

		if ( ! this.meetOn() ) return 1;
		const g = this.c.game, Z = g.data && ( g.data.zones || [] ).find( z => /lemiste/i.test( z.name ) ), p = this.c.vehicle.pos;
		if ( ! Z ) return 1;
		return Math.hypot( p.x - Z.c[ 0 ], p.z - Z.c[ 1 ] ) < Math.max( MEET.r, Z.r ) ? 2 : 1;

	}

	// ---------- photos ----------
	onPhoto() {

		const c = this.c, g = c.game, d = g.data, p = c.vehicle.pos;
		if ( ! d ) return;
		d.views.forEach( ( v, i ) => {

			if ( this.found.photo.has( i ) || Math.hypot( v[ 1 ] - p.x, v[ 2 ] - p.z ) > 120 ) return;
			this.found.photo.add( i ); c.store.set( 'photo1', [ ...this.found.photo ] );
			c.onFound( 'photo', i );
			c.xp.add( CAREER_XP.photo, t( 'Foto' ) + ': ' + v[ 0 ], 'photo' );
			c.toast( t( 'Foto' ) + ` · ${this.found.photo.size}/${d.views.length}` );

		} );

	}

	mergeFound( more ) {

		if ( ! more ) return;
		for ( const k of more.food || [] ) this.found.food.add( k );
		for ( const k of more.photo || [] ) this.found.photo.add( k );
		this.c.store.set( 'food1', [ ...this.found.food ] ); this.c.store.set( 'photo1', [ ...this.found.photo ] );

	}

	// ---------- asking for an account ----------
	// reasons: 'time' (a first time that could be on a board), 'car' (a new car), 'district', 'session' (third visit)
	askAccount( why ) {

		const c = this.c;
		if ( c.account.user || ! c.account.enabled || this.acp.has( why ) || this.acpShown || c.game.run || c.busy() ) return;
		const T = {
			time: [ t( 'See aeg võiks olla edetabelis' ), t( 'Logi sisse ja su ajad lähevad sinu nimega tabelisse. Kõik siin seadmes sõidetu tuleb kaasa.' ) ],
			car: [ t( 'Uus auto on sinu' ), t( 'Salvesta oma progress, et see ootaks sind ka telefonis ja teises arvutis.' ) ],
			district: [ t( 'Linnaosa vallutatud' ), t( 'Salvesta oma progress, et keegi seda sult ära ei võtaks.' ) ],
			session: [ t( 'Tere tulemast tagasi' ), t( 'Loo konto: sinu tase, autod ja leiud on igas seadmes sinuga.' ) ],
		}[ why ];
		if ( ! T ) return;
		this.acp.add( why ); c.store.set( 'acp', [ ...this.acp ] ); this.acpShown = true;
		c.$( 'acp-t' ).textContent = T[ 0 ]; c.$( 'acp-s' ).textContent = T[ 1 ];
		c.$( 'acp-go' ).hidden = ! c.googleOn();
		this.el.acp.classList.add( 'on' );
		c.track( 'acprompt', why );
		clearTimeout( this.acpT ); this.acpT = setTimeout( () => this.hideAcc(), 14000 );

	}

	hideAcc() { this.el.acp.classList.remove( 'on' ); }

	// the career page: the districts as a list, the collections, the modes of this file
	html() {

		const c = this.c, Ds = this.districts().sort( ( a, b ) => b.pct - a.pct || a.name.localeCompare( b.name ) );
		const KN = { token: t( 'märgid' ), view: t( 'vaatekohad' ), fuel: t( 'tanklad' ), food: t( 'söögikohad' ), circuit: t( 'rajad' ), sprint: t( 'sprindid' ), drift: t( 'driftialad' ) };
		const rows = Ds.map( D => `<div class="ds-row${D.done === D.n ? ' full' : ''}"><div class="ds-h"><b>${esc( D.name )}</b><em>${Math.floor( D.pct * 100 )} %</em></div><span class="ui-bar collect"><i style="width:${( D.pct * 100 ).toFixed( 1 )}%"></i></span><small>${Object.entries( D.kinds ).map( ( [ k, a ] ) => `${KN[ k ] || k} ${a[ 0 ]}/${a[ 1 ]}` ).join( ' · ' )}</small>${D.done === D.n ? `<small class="ttl">${esc( titleOfDistrict( D.name ) )}</small>` : ''}</div>` ).join( '' );
		const st = c.store.get( 'cour', { n: 0 } ), D = this.dailyOf();
		const mine = this.streets.filter( s => c.game.best( s.id + '.a' ) || c.game.best( s.id + '.b' ) ).length;
		return `<div class="ds-grid">${rows}</div>
			<div class="ds-more"><div><span class="ui-label">${t( 'Kõht tühi' )}</span><b>${this.found.food.size} / ${this.food.length}</b></div>
			<div><span class="ui-label">${t( 'Kuller' )}</span><b>${st.n} ${t( 'tellimust' )}</b></div>
			<div><span class="ui-label">${t( 'Tänavarekordid' )}</span><b>${mine} / ${this.streets.length}</b></div>
			<div><span class="ui-label">${t( 'Fotod' )}</span><b>${this.found.photo.size} / ${( c.game.data && c.game.data.views.length ) || 0}</b></div>
			${D ? `<div><span class="ui-label">${t( 'Päeva sõit' )}</span><b>${D.best ? c.fmtTime( D.best ) : t( 'sõitmata' )}</b></div>` : ''}</div>`;

	}

}

export const titleOfDistrict = name => ( { 'Kesklinn': 'Kesklinna kuningas', 'Põhja-Tallinn': 'Kopli kapten', 'Haabersti': 'Haabersti hai', 'Kristiine': 'Kristiine peremees', 'Mustamäe': 'Mustamäe meister', 'Nõmme': 'Nõmme metsavend', 'Lasnamäe': 'Laagna lõvi', 'Pirita': 'Pirita piraat', 'Viimsi': 'Viimsi viking', 'Maardu': 'Muuga müristaja', 'Rae': 'Jüri jõmm', 'Saue': 'Laagri legend', 'Harku': 'Tabasalu tormaja' } )[ name ] || name;

function rev( A ) { const o = []; for ( let i = A.length - 2; i >= 0; i -= 2 ) o.push( A[ i ], A[ i + 1 ] ); return o; }
function lenOf( A ) { let l = 0; for ( let i = 2; i < A.length; i += 2 ) l += Math.hypot( A[ i ] - A[ i - 2 ], A[ i + 1 ] - A[ i - 1 ] ); return l; }
const esc = s => String( s ).replace( /[&<>"]/g, ch => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ ch ] );
