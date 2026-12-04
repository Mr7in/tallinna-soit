// Accounts and leaderboards (username + email + password). The API is the game's own Cloudflare Worker under /api/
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

const keep = j => { session = { token: j.token, username: j.username, email: j.email }; save(); };

export const account = {
	enabled: true,
	get user() { return session ? session.username || session.email : null; },
	// returns 'confirm' when a confirmation email went out
	async signUp( username, email, password ) {

		username = username.trim();
		if ( ! /^[A-Za-z0-9_\-.õäöüÕÄÖÜ]{3,20}$/.test( username ) ) throw new Error( getLang() === 'en' ? 'Username: 3 to 20 letters or digits' : 'Kasutajanimi: 3 kuni 20 tähte või numbrit' );
		await call( 'signup', { method: 'POST', body: { username, email, password } } );
		return 'confirm';

	},
	async signIn( email, password ) { keep( await call( 'login', { method: 'POST', body: { email, password } } ) ); },
	signOut() { if ( session ) call( 'logout', { method: 'POST', auth: true } ).catch( () => {} ); session = null; save(); },
	// sends a link for choosing a new password
	async forgot( email ) { await call( 'forgot', { method: 'POST', body: { email } } ); },
	// a finished lap or sprint: the server keeps the best time per player, track and car
	async submit( track, seconds, car, assist ) {

		if ( ! session ) return false;
		try { await call( 'times', { method: 'POST', auth: true, body: { track, ms: Math.round( seconds * 1000 ), car, assist } } ); return true; } catch { return false; }

	},
	// a jump, drift combo or speed camera record (more is better); the server keeps the best per board and car
	async score( board, v, car, assist ) {

		if ( ! session ) return false;
		try { await call( 'score', { method: 'POST', auth: true, body: { board, v, car, assist } } ); return true; } catch { return false; }

	},
	// records set on this device before signing in: { times: [ { track, ms, car } ], scores: [ { board, v, car } ] }
	async sync( data ) {

		if ( ! session || ( ! data.times.length && ! data.scores.length ) ) return false;
		try { await call( 'sync', { method: 'POST', auth: true, body: data } ); return true; } catch { return false; }

	},
	// viewpoints, TLN tokens and fuel stations found so far; both calls answer with the server's full lists, or null
	async found( views, tokens, fuel ) {

		if ( ! session ) return null;
		try { return views || tokens || fuel ? await call( 'found', { method: 'POST', auth: true, body: { views: views || [], tokens: tokens || [], fuel: fuel || [] } } ) : await call( 'found', { auth: true } ); } catch { return null; }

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
	// the fastest ghost on a board: { username, ms, car, data (base64 Float32: x, y, z, quaternion every 0.1 s) }, or null
	async ghost( track ) { try { const r = await call( 'ghost?track=' + encodeURIComponent( track ) ); return r && r.data ? r : null; } catch { return null; } },
	// a new personal best's recording; the server keeps it when it is the player's best on that board
	async putGhost( track, ms, car, data ) {

		if ( ! session || ! data || data.length > 1200000 ) return false;
		try { await call( 'ghost', { method: 'POST', auth: true, body: { track, ms, car, data } } ); return true; } catch { return false; }

	},
	// top ten of a track, or null when it cannot be read
	async board( track ) {

		try { return await call( 'board?track=' + encodeURIComponent( track ) ); } catch { return null; }

	},
	// the link in the confirmation email opens the game with #confirm=token; trading it in signs the player in
	async fromLink() {

		const token = new URLSearchParams( location.hash.slice( 1 ) ).get( 'confirm' );
		if ( ! token ) return false;
		history.replaceState( null, '', location.pathname );
		try { keep( await call( 'confirm', { method: 'POST', body: { token } } ) ); return true; } catch { return false; }

	},
};
