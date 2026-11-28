// Accounts and leaderboards on Supabase (username + email + password; the confirmation email goes out through Resend).
// Without VITE_SUPABASE_URL and VITE_SUPABASE_KEY in the build the whole thing stays switched off and the game
// keeps its records in the browser only. Schema: supabase/schema.sql.

const URL_ = import.meta.env.VITE_SUPABASE_URL || '', KEY = import.meta.env.VITE_SUPABASE_KEY || '';
const LS = 'tsoit2.session';

let session = null;
try { session = JSON.parse( localStorage.getItem( LS ) || 'null' ); } catch { session = null; }
const save = () => { try { if ( session ) localStorage.setItem( LS, JSON.stringify( session ) ); else localStorage.removeItem( LS ); } catch { /* private mode */ } };

async function call( path, { method = 'GET', body, auth = false, headers = {} } = {} ) {

	const h = { apikey: KEY, 'Content-Type': 'application/json', ...headers };
	if ( auth && session ) h.Authorization = 'Bearer ' + session.access_token;
	const r = await fetch( URL_ + path, { method, headers: h, body: body ? JSON.stringify( body ) : undefined } );
	const txt = await r.text();
	let j = null;
	try { j = txt ? JSON.parse( txt ) : null; } catch { j = null; }
	if ( ! r.ok ) throw new Error( ( j && ( j.msg || j.message || j.error_description || j.error ) ) || 'HTTP ' + r.status );
	return j;

}

function keep( j ) {

	session = { access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + ( j.expires_in || 3600 ) * 1000, username: ( j.user && j.user.user_metadata && j.user.user_metadata.username ) || '', email: j.user && j.user.email };
	save();

}

async function fresh() {

	if ( ! session ) return false;
	if ( session.exp - Date.now() > 60000 ) return true;
	try { keep( await call( '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } } ) ); return true; } catch { session = null; save(); return false; }

}

export const account = {
	enabled: !! ( URL_ && KEY ),
	get user() { return session ? session.username || session.email : null; },
	// returns 'confirm' when a confirmation email went out, 'in' when signed in at once
	async signUp( username, email, password ) {

		username = username.trim();
		if ( ! /^[A-Za-z0-9_\-.õäöüÕÄÖÜ]{3,20}$/.test( username ) ) throw new Error( 'Kasutajanimi: 3 kuni 20 tähte või numbrit' );
		const taken = await call( '/rest/v1/profiles?select=username&username=ilike.' + encodeURIComponent( username ) );
		if ( taken && taken.length ) throw new Error( 'See kasutajanimi on juba võetud' );
		const j = await call( '/auth/v1/signup', { method: 'POST', body: { email, password, data: { username }, options: { emailRedirectTo: location.origin } } } );
		if ( j && j.access_token ) { keep( j ); return 'in'; }
		return 'confirm';

	},
	async signIn( email, password ) { keep( await call( '/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } } ) ); },
	signOut() { session = null; save(); },
	// a finished lap or sprint: the server keeps the best time per player, track and car
	async submit( track, seconds, car ) {

		if ( ! this.enabled || ! await fresh() ) return false;
		try { await call( '/rest/v1/rpc/submit_time', { method: 'POST', auth: true, body: { p_track: track, p_ms: Math.round( seconds * 1000 ), p_car: car } } ); return true; } catch { return false; }

	},
	// top ten of a track, or null when accounts are off
	async board( track ) {

		if ( ! this.enabled ) return null;
		try { return await call( '/rest/v1/leaderboard?select=username,ms,car&track=eq.' + encodeURIComponent( track ) + '&order=ms.asc&limit=10' ); } catch { return null; }

	},
	// the link in the confirmation email comes back with the session in the address
	async fromLink() {

		const h = new URLSearchParams( location.hash.slice( 1 ) );
		if ( ! h.get( 'access_token' ) ) return false;
		session = { access_token: h.get( 'access_token' ), refresh_token: h.get( 'refresh_token' ), exp: Date.now() + ( + h.get( 'expires_in' ) || 3600 ) * 1000, username: '', email: '' };
		history.replaceState( null, '', location.pathname );
		try { const u = await call( '/auth/v1/user', { auth: true } ); session.username = ( u.user_metadata && u.user_metadata.username ) || ''; session.email = u.email; save(); return true; } catch { session = null; save(); return false; }

	},
};
