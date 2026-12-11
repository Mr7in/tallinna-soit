// Accounts and leaderboards (email + password with a user name, or Google with a user name picked at the first sign-in). The API is the game's own Cloudflare Worker under /api/
// (worker/index.js, data in D1); the confirmation email goes out through Resend. Without a session the game keeps
// its records in the browser only.

import { getLang } from './i18n.js';
import { levelOf } from './xp.js';

// players' XP levels as the boards report them (username -> level), for the chip next to a name
const levels = new Map();
const harvest = j => {

	const walk = ( o, d ) => { if ( ! o || typeof o !== 'object' || d > 4 ) return; if ( Array.isArray( o ) ) { for ( const x of o ) walk( x, d + 1 ); return; } if ( typeof o.username === 'string' && Number.isFinite( o.xp ) && o.xp > 0 ) levels.set( o.username, levelOf( o.xp ) ); for ( const k in o ) if ( o[ k ] && typeof o[ k ] === 'object' ) walk( o[ k ], d + 1 ); };
	walk( j, 0 );
	return j;

};

const LS = 'tsoit2.session';

let session = null;
try { session = JSON.parse( localStorage.getItem( LS ) || 'null' ); } catch { session = null; }
if ( session && ! session.token ) session = null;   // a session of the old kind
const save = () => { try { if ( session ) localStorage.setItem( LS, JSON.stringify( session ) ); else localStorage.removeItem( LS ); } catch { /* private mode */ } };

async function call( path, { method = 'GET', body, auth = false } = {} ) {

	const h = {};
	if ( body ) h[ 'Content-Type' ] = 'application/json';
	if ( auth && session ) h.Authorization = 'Bearer ' + session.token;
	const r = await fetch( '/api/' + path, { method, headers: h, body: body ? JSON.stringify( { ...body, lang: getLang() } ) : undefined } );
	let j = null;
	try { j = await r.json(); } catch { j = null; }
	if ( ! r.ok ) {

		if ( r.status === 401 && auth ) { session = null; save(); }
		throw new Error( ( j && j.error ) || 'HTTP ' + r.status );

	}

	return j;

}

const NAME = /^[A-Za-z0-9_\-.õäöüÕÄÖÜ]{3,20}$/;
const nameOk = u => { if ( ! NAME.test( u ) ) throw new Error( getLang() === 'en' ? 'Username: 3 to 20 letters or digits' : 'Kasutajanimi: 3 kuni 20 tähte või numbrit' ); return u; };
// Google: the client id from the server ('' = off), and a first sign-in waiting for its user name { id_token, nonce, suggest }
let config = null, pending = null;
const GN = 'tsoit2.gnonce', GL = 'tsoit2.glink';

const keep = j => { session = { token: j.token, username: j.username, email: j.email }; save(); };

export const account = {
	enabled: true,
	get user() { return session ? session.username || session.email : null; },
	// is the signed-in account joined to a Google account (known after `me()`)
	get linked() { return !! ( session && session.google ); },
	// the signed-in account's state from the server: { google, password }
	// map faults (src/devmarks.js): only accounts on the worker's ROBOT_USERS list get true
	async devOk() { if ( ! session ) return false; try { return !! ( await call( 'dev/me', { auth: true } ) ).ok; } catch { return false; } },
	async devMark( m ) { return call( 'dev/mark', { method: 'POST', auth: true, body: m } ); },

	async me() {

		if ( ! session ) return null;
		try { const j = await call( 'me', { auth: true } ); if ( session ) { session.google = !! j.google; session.pass = j.password !== false; save(); } return j; } catch { return null; }

	},
	// drops the Google link of the signed-in account
	async unlink() { await call( 'google/unlink', { method: 'POST', auth: true, body: {} } ); if ( session ) { session.google = false; save(); } },
	// returns 'confirm' when a confirmation email went out
	async signUp( username, email, password ) {

		username = nameOk( username.trim() );
		await call( 'signup', { method: 'POST', body: { username, email, password } } );
		return 'confirm';

	},
	async signIn( email, password ) { keep( await call( 'login', { method: 'POST', body: { email, password } } ) ); },
	// is signing in with Google switched on (the server has a client id)
	async google() {

		if ( ! config ) try { config = await ( await fetch( '/api/config' ) ).json(); } catch { config = null; }
		return !! ( config && config.google );

	},
	// off to Google; it sends the player back to the game with #id_token=... (see fromLink)
	// link = true: the signed-in account is joined to the Google account picked there
	async googleStart( link = false ) {

		if ( ! await this.google() ) return false;
		if ( link && ! session ) return false;
		const nonce = [ ...crypto.getRandomValues( new Uint8Array( 24 ) ) ].map( b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
		try { sessionStorage.setItem( GN, nonce ); if ( link ) sessionStorage.setItem( GL, '1' ); else sessionStorage.removeItem( GL ); } catch { return false; }
		location.assign( 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams( { client_id: config.google, redirect_uri: location.origin + '/', response_type: 'id_token', scope: 'openid email', nonce, state: 'tr', prompt: 'select_account' } ) );
		return true;

	},
	// a first sign-in with Google waits for a user name: { suggest }, or null
	get pending() { return pending ? { suggest: pending.suggest } : null; },
	// the name picked for a new Google account; signs the player in
	async googleName( username ) {

		if ( ! pending ) throw new Error( getLang() === 'en' ? 'Sign in with Google again' : 'Logi Google\'iga uuesti sisse' );
		username = nameOk( username.trim() );
		keep( await call( 'google', { method: 'POST', body: { id_token: pending.id_token, nonce: pending.nonce, username } } ) );
		pending = null;

	},
	googleCancel() { pending = null; },
	signOut() { if ( session ) call( 'logout', { method: 'POST', auth: true } ).catch( () => {} ); session = null; save(); },
	// sends a link for choosing a new password
	async forgot( email ) { await call( 'forgot', { method: 'POST', body: { email } } ); },
	// a finished lap or sprint: the server keeps the best time per player, track and car
	// a new best on a lap or sprint board needs its recording (`data`, base64 Float32), or the server refuses it ({ ok: false })
	async submit( track, seconds, car, assist, street, data, paint ) {

		if ( ! session ) return false;
		try { const r = await call( 'times', { method: 'POST', auth: true, body: { track, ms: Math.round( seconds * 1000 ), car, assist, street, data: data || undefined, paint } } ); return !! ( r && r.ok !== false ); } catch { return false; }

	},
	// a jump, drift combo or speed camera record (more is better); the server keeps the best per board and car
	async score( board, v, car, assist ) {

		if ( ! session ) return false;
		try { await call( 'score', { method: 'POST', auth: true, body: { board, v, car, assist } } ); return true; } catch { return false; }

	},
	// records set on this device before signing in: { times: [ { track, ms, car } ], scores: [ { board, v, car } ] }
	async sync( data ) {

		if ( ! session || ( ! data.times.length && ! data.scores.length ) ) return false;
		try { const r = await call( 'sync', { method: 'POST', auth: true, body: data } ); return r || true; } catch { return false; }

	},
	// viewpoints, TLN tokens and fuel stations found so far; both calls answer with the server's full lists, or null
	// more: { food: [ keys ], photo: [ viewpoint indices ] } (career.js); the answer carries the same under `more`
	async found( views, tokens, fuel, more ) {

		if ( ! session ) return null;
		try { return views || tokens || fuel || more ? await call( 'found', { method: 'POST', auth: true, body: { views: views || [], tokens: tokens || [], fuel: fuel || [], more: more || {} } } ) : await call( 'found', { auth: true } ); } catch { return null; }

	},
	// the leaderboards page: { boards, me, overall, myOverall }, or null
	async leaders() { try { return harvest( await call( 'leaders', { auth: !! session } ) ); } catch { return null; } },
	// one full board: { id, n, rows: [ { rank, username, v, car, mine, xp } ], me }, or null
	async boardFull( id ) { try { return harvest( await call( 'board?id=' + encodeURIComponent( id ), { auth: !! session } ) ); } catch { return null; } },
	// one player's records: { username, rows: [ { board, v, car, rank, n } ], overall, xp }, or null
	async player( name ) { try { return harvest( await call( 'player?u=' + encodeURIComponent( name ) ) ); } catch { return null; } },
	// the XP level next to a name on the boards (0 = not known)
	levelOf( name ) { return levels.get( name ) || 0; },
	// add the XP this device earned since the last sync; answers { total, added } (every device's XP), or null
	async xp( add ) {

		if ( ! session ) return null;
		try { const r = add > 0 ? await call( 'xp', { method: 'POST', auth: true, body: { add: Math.round( add ) } } ) : await call( 'xp', { auth: true } ); if ( r && session.username ) levels.set( session.username, levelOf( r.total ) ); return { total: r.total, added: r.added || 0 }; } catch { return null; }

	},
	// the account's driving settings { model, aid }: null when it has none yet, undefined when they cannot be read
	async prefs() {

		if ( ! session ) return undefined;
		try { const r = await call( 'prefs', { auth: true } ); return r ? r.prefs || null : undefined; } catch { return undefined; }

	},
	async putPrefs( prefs ) {

		if ( ! session ) return false;
		try { await call( 'prefs', { method: 'POST', auth: true, body: { prefs } } ); return true; } catch { return false; }

	},
	// the fastest ghost on a board: { username, ms, car, data (base64 Float32: x, y, z, quaternion every 0.1 s) }, or null
	// who: undefined = the fastest, { u: name } = that player's, { rival: true } = the one just above you on the board
	async ghost( track, who ) {

		let q = 'ghost?track=' + encodeURIComponent( track );
		if ( who && who.u ) q += '&u=' + encodeURIComponent( who.u ); else if ( who && who.rival ) q += '&rival=1';
		try { const r = await call( q, { auth: !! ( who && who.rival && session ) } ); return r && r.data ? r : null; } catch { return null; }

	},
	// the names with a ghost on a board, fastest first, or [] when they cannot be read
	async ghosts( track ) { try { const r = await call( 'ghosts?track=' + encodeURIComponent( track ) ); return Array.isArray( r ) ? r : []; } catch { return []; } },
	// a new personal best's recording; the server keeps it when it is the player's best on that board
	async putGhost( track, ms, car, data ) {

		if ( ! session || ! data || data.length > 1200000 ) return false;
		try { await call( 'ghost', { method: 'POST', auth: true, body: { track, ms, car, data } } ); return true; } catch { return false; }

	},
	// top ten of a track, or null when it cannot be read
	async board( track ) {

		try { return await call( 'board?track=' + encodeURIComponent( track ) ); } catch { return null; }

	},
	// The game was opened by a link: #confirm=token from the confirmation email, or #id_token=... back from Google.
	// Answers true when the player is signed in now, 'linked' when a signed-in account was joined to Google, 'name' when a new Google account must pick its user name first
	// (see `pending`), an error message when Google's answer was no good, otherwise false.
	async fromLink() {

		const q = new URLSearchParams( location.hash.slice( 1 ) );
		const token = q.get( 'confirm' ), idt = q.get( 'id_token' );
		if ( ! token && ! idt && ! ( q.get( 'state' ) === 'tr' && q.get( 'error' ) ) ) return false;
		history.replaceState( null, '', location.pathname );
		if ( token ) { try { keep( await call( 'confirm', { method: 'POST', body: { token } } ) ); return true; } catch { return false; } }
		if ( ! idt ) return false;   // the player turned Google down
		let nonce = '', link = false;
		try { nonce = sessionStorage.getItem( GN ) || ''; link = sessionStorage.getItem( GL ) === '1'; sessionStorage.removeItem( GN ); sessionStorage.removeItem( GL ); } catch { nonce = ''; }
		if ( link ) {

			if ( ! session ) return getLang() === 'en' ? 'Sign in first, then link Google' : 'Logi enne sisse, siis seo Google';
			try { await call( 'google/link', { method: 'POST', auth: true, body: { id_token: idt, nonce } } ); session.google = true; save(); return 'linked'; } catch ( e ) { return e.message; }

		}
		try {

			const j = await call( 'google', { method: 'POST', body: { id_token: idt, nonce } } );
			if ( j.need === 'username' ) { pending = { id_token: idt, nonce, suggest: j.suggest || '' }; return 'name'; }
			keep( j ); return true;

		} catch ( e ) { return e.message; }

	},
};
