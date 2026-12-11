// Tallinn Racing API on Cloudflare Workers + D1: accounts (username, email, password) and leaderboards.
// Everything under /api/ comes here; the game itself is served as static assets.
//
//   POST /api/signup   { username, email, password, lang }  -> { status: 'confirm' }   (confirmation email goes out)
//   POST /api/confirm  { token }                            -> { token, username, email }
//   POST /api/login    { email, password }                  -> { token, username, email }
//   GET  /api/config                                        -> { google: client id or '' }
//   POST /api/google   { id_token, nonce, username? }       -> { token, username, email } or { need: 'username', suggest }   (first time: pick a name)
//   POST /api/logout                                        (Bearer)
//   GET  /api/me                                            (Bearer) -> { username, email, google, password }
//   POST /api/google/link   { id_token, nonce }              (Bearer) -> { ok, google: true }   joins a Google account to this one
//   POST /api/google/unlink                                 (Bearer) -> { ok, google: false }  (not for an account without a password)
//   POST /api/forgot   { email, lang }                      -> { ok: true }   (always, whether the email exists or not)
//   GET  /api/reset?token=...                               -> a small page with a new password form
//   POST /api/reset    { token, password }                  -> { ok: true }
//   POST /api/times    { track, ms, car, assist, data?, paint? } (Bearer) -> { ok, kept? }   assist: easy|medium|pro|custom
//                      a lap or sprint that would be the player's new best on its board needs its recording in `data` (checked,
//                      kept as the ghost); without one it is refused ({ ok: false, why: 'ghost' }). Street and daily boards need none.
//   GET  /api/ghost?track=...[&u=name | &rival=1]           -> { username, ms, car, paint, data } the fastest, one player's, or (Bearer) the next one above you
//   GET  /api/ghosts?track=...                              -> [ name, ... ] players with a ghost on the board
//   GET  /api/board?track=...                               -> [ { username, ms, car } ] top ten (the mode intro)
//   POST /api/score    { board, v, car }                    (Bearer) -> { ok: true }   more is better: jumps, drift, speed
//   POST /api/sync     { times: [...], scores: [...] }      (Bearer) -> { ok: true, need: [ track ] }   records set before signing in;
//                      `need`: new bests that came without a recording (send them again through /api/times with `data`)
//   GET  /api/board?id=...                                  (Bearer optional) -> { rows: [ { rank, username, v, car } ], n, me }
//   GET  /api/leaders                                       (Bearer optional) -> { boards, me, overall, myOverall }
//   GET  /api/player?u=...                                  -> { username, rows: [ { board, v, car, rank, n } ], overall, found: { views, tokens } }
//   GET  /api/found                                         (Bearer) -> { views: [ k ], tokens: [ k ], fuel: [ k ] }
//   POST /api/found    { views: [ k ], tokens: [ k ], fuel: [ k ] } (Bearer) -> { ok: true, views, tokens, fuel }   viewpoints, TLN tokens, fuel stations found
//   POST /api/ev       { pid, sid, device, input, lang, ev: [ [ name, a, b, n, v ] ] }  -> 204   anonymous game events

import { sendMail } from './email.js';

const DAY = 86400000;
const SESSION_TTL = 180 * DAY, CONFIRM_TTL = 2 * DAY, RESET_TTL = 3600000;
const PBKDF2_ITERATIONS = 100000;   // the most Workers allow
const USERNAME = /^[A-Za-z0-9_.õäöüÕÄÖÜ-]{3,20}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

// boards where more is better, with the values a real run can give
const SCORE_BOARDS = [
	[ /^jump\.dist$/, 8, 3000 ], [ /^jump\.nomme$/, 5, 200 ], [ /^jump\.harku\.[a-z0-9]{1,8}$/, 1, 400 ], [ /^jump\.air$/, 0.45, 30 ], [ /^jump\.h$/, 0, 500 ],
	[ /^drift$/, 300, 1e7 ], [ /^zone\.[^\u0000-\u001f]{1,34}$/, 300, 1e7 ], [ /^speed$/, 40, 700 ], [ /^courier$/, 1, 5 ],
];
const scoreBoard = b => typeof b === 'string' && b.length <= 40 && SCORE_BOARDS.find( ( [ re ] ) => re.test( b ) );
const isScoreBoard = b => /^(jump\.|drift$|zone\.|speed$|courier$)/.test( b );
// overall standings: points for every top ten place on every board
const POINTS = 'case r.rk when 1 then 25 when 2 then 18 when 3 then 15 when 4 then 12 when 5 then 10 when 6 then 8 when 7 then 6 when 8 then 4 when 9 then 2 when 10 then 1 else 0 end';
// every player's best on every board, ranked (ties share a place); time boards hold milliseconds
// (car and assist come from the row that holds the best value: SQLite's bare columns with min / max)
const RANKED = `with tb as (select user_id, track as board, min(ms) as v, car, assist from times group by user_id, track),
sb as (select user_id, board, max(v) as v, car, assist from scores group by user_id, board),
r as (
  select board, user_id, v, car, assist, rank() over (partition by board order by v asc) as rk, count(*) over (partition by board) as n from tb
  union all
  select board, user_id, v, car, assist, rank() over (partition by board order by v desc) as rk, count(*) over (partition by board) as n from sb
)`;
const OVERALL = `${RANKED}, o as (select r.user_id, sum(${POINTS}) as pts, sum(r.rk = 1) as wins, sum(r.rk <= 3) as podiums, count(*) as boards from r group by r.user_id),
ro as (select user_id, pts, wins, podiums, boards, rank() over (order by pts desc, wins desc, podiums desc) as rank from o)`;

const MSG = {
	bad_request: [ 'Vigane päring', 'Bad request' ],
	username: [ 'Kasutajanimi: 3 kuni 20 tähte või numbrit', 'Username: 3 to 20 letters or digits' ],
	email: [ 'See e-posti aadress ei sobi', 'That email address does not look right' ],
	password: [ 'Salasõna peab olema vähemalt 8 märki', 'The password must be at least 8 characters' ],
	username_taken: [ 'See kasutajanimi on juba võetud', 'That username is already taken' ],
	email_taken: [ 'Selle e-postiga konto on juba olemas. Logi sisse.', 'An account with this email already exists. Sign in.' ],
	credentials: [ 'Vale e-post või salasõna', 'Wrong email or password' ],
	unconfirmed: [ 'Kinnita enne oma e-post. Saatsime sulle kirja.', 'Confirm your email first. We sent you a message.' ],
	link: [ 'See link ei kehti enam', 'This link is no longer valid' ],
	auth: [ 'Logi uuesti sisse', 'Sign in again' ],
	rate: [ 'Liiga palju katseid. Proovi natukese aja pärast uuesti.', 'Too many attempts. Try again in a little while.' ],
	mail: [ 'Kirja saatmine ei õnnestunud. Proovi hiljem uuesti.', 'The email could not be sent. Try again later.' ],
	time: [ 'Vigane aeg', 'Invalid time' ],
	score: [ 'Vigane tulemus', 'Invalid result' ],
	not_found: [ 'Ei leitud', 'Not found' ],
	google: [ 'Google\'iga sisselogimine ei õnnestunud. Proovi uuesti.', 'Signing in with Google did not work. Try again.' ],
	google_taken: [ 'See Google\'i konto on juba seotud teise Tallinn Racingu kontoga.', 'This Google account is already linked to another Tallinn Racing account.' ],
	need_pass: [ 'Sellel kontol pole salasõna. Tee enne salasõna (Logi välja > Unustasid salasõna?), siis saad Google\'i seose eemaldada.', 'This account has no password. Set one first (Sign out > Forgot your password?), then you can unlink Google.' ],
	server: [ 'Midagi läks valesti', 'Something went wrong' ],
};

class ApiError extends Error {

	constructor( code, status = 400 ) { super( code ); this.code = code; this.status = status; }

}

const json = ( data, status = 200 ) => new Response( JSON.stringify( data ), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } } );

// ---------- crypto ----------
const te = new TextEncoder();
const b64 = { enc: buf => btoa( String.fromCharCode( ...new Uint8Array( buf ) ) ), dec: s => Uint8Array.from( atob( s ), c => c.charCodeAt( 0 ) ) };
const hex = buf => [ ...new Uint8Array( buf ) ].map( b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
const sha256 = async s => hex( await crypto.subtle.digest( 'SHA-256', te.encode( s ) ) );
const newToken = () => b64.enc( crypto.getRandomValues( new Uint8Array( 32 ) ) ).replace( /\+/g, '-' ).replace( /\//g, '_' ).replace( /=+$/, '' );

async function pbkdf2( password, salt, iterations ) {

	const key = await crypto.subtle.importKey( 'raw', te.encode( password ), 'PBKDF2', false, [ 'deriveBits' ] );
	return new Uint8Array( await crypto.subtle.deriveBits( { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256 ) );

}

async function hashPassword( password ) {

	const salt = crypto.getRandomValues( new Uint8Array( 16 ) );
	return [ 'pbkdf2', PBKDF2_ITERATIONS, b64.enc( salt ), b64.enc( await pbkdf2( password, salt, PBKDF2_ITERATIONS ) ) ].join( '$' );

}

async function verifyPassword( password, stored ) {

	const [ kind, iterations, salt, hash ] = String( stored ).split( '$' );
	if ( kind !== 'pbkdf2' ) return false;
	const want = b64.dec( hash ), got = await pbkdf2( password, b64.dec( salt ), + iterations );
	let diff = want.length ^ got.length;
	for ( let i = 0; i < got.length; i ++ ) diff |= got[ i ] ^ want[ i % want.length ];
	return diff === 0;

}


// ---------- robot 4: street photos against the game (src/robot.js, opened as /?robot by a user named in ROBOT_USERS) ----------
// The Mapillary token is the worker's secret MAPILLARY_TOKEN: the page never sees it. Results go to D1 (robot_shots,
// robot_targets); the review reads them from there. Tables are made on first use (also migrations/0009_robot.sql).
let robotMade = false;
class RobotStop extends Error { constructor( msg, status ) { super( msg ); this.status = status; } }
async function robotUser( env, request ) {

	const user = await signedIn( env, request );
	const allow = String( env.ROBOT_USERS || '' ).split( ',' ).map( s => s.trim().toLowerCase() ).filter( Boolean );
	if ( ! allow.includes( String( user.username || '' ).toLowerCase() ) ) throw new RobotStop( 'Konto ' + user.username + ' ei ole workeri ROBOT_USERS nimekirjas', 403 );
	if ( ! robotMade ) {

		await env.DB.batch( [
			env.DB.prepare( 'create table if not exists robot_targets (id text primary key, x real, z real, kind text, why text, shots integer, worst real, at integer not null)' ),
			env.DB.prepare( 'create table if not exists robot_shots (img text primary key, target text not null, x real, z real, h real, d real, taken integer, score real, sky real, green real, grey real, lvl text, over real, over_what text, pic text, at integer not null)' ),
			env.DB.prepare( 'create index if not exists robot_shots_target on robot_shots (target)' ),
			env.DB.prepare( 'create table if not exists robot_verdicts (target text primary key, verdict text not null, note text, at integer not null)' ),
		] );
		robotMade = true;

	}

	return user;

}


// ---------- map faults marked by hand (src/devmarks.js in the game, /map/dev): same allow list as the robot ----------
// A mark: where the car stood (x, y, z, yaw), the camera, kind, severity 1..3, a note, a screenshot in R2 (devmarks/<id>.jpg)
// and a state: uus -> parandamisel -> parandatud -> kontrollitud (or vale). Claude reads them from D1 with the Cloudflare connector.
let devMade = false;
const DEV_KINDS = [ 'viadukt', 'tee', 'jooned', 'hoone', 'hangub', 'objekt', 'muu' ], DEV_STATES = [ 'uus', 'parandamisel', 'parandatud', 'kontrollitud', 'vale' ];
async function devUser( env, request ) {

	const user = await robotUser( env, request );
	if ( ! devMade ) {

		await env.DB.batch( [
			env.DB.prepare( 'create table if not exists devmarks (id text primary key, user text not null, x real not null, y real, z real not null, yaw real, cam text, kind text not null, sev integer not null, note text, state text not null, pic integer not null default 0, src text, ver text, at integer not null, upd integer not null)' ),
			env.DB.prepare( 'create index if not exists devmarks_state on devmarks (state)' ),
		] );
		devMade = true;

	}

	return user;

}

const num = ( v, lo, hi ) => { const n = Number( v ); if ( ! Number.isFinite( n ) || n < lo || n > hi ) throw new ApiError( 'bad_request' ); return n; };

// ---------- helpers ----------
async function body( request ) {

	let j;
	try { j = await request.json(); } catch { throw new ApiError( 'bad_request' ); }
	if ( ! j || typeof j !== 'object' ) throw new ApiError( 'bad_request' );
	return j;

}

const str = ( v, max ) => { if ( typeof v !== 'string' || v.length > max ) throw new ApiError( 'bad_request' ); return v; };

// at most `limit` hits per `windowMs` for a key
async function rateLimit( env, key, limit, windowMs ) {

	const now = Date.now();
	const row = await env.DB.prepare( 'insert into rate (key, n, reset_at) values (?1, 1, ?2) on conflict (key) do update set n = case when reset_at < ?3 then 1 else n + 1 end, reset_at = case when reset_at < ?3 then ?2 else reset_at end returning n' ).bind( key, now + windowMs, now ).first();
	if ( row && row.n > limit ) throw new ApiError( 'rate', 429 );

}

async function issue( env, userId, kind, ttl ) {

	const token = newToken();
	await env.DB.prepare( 'insert into tokens (hash, user_id, kind, expires_at) values (?, ?, ?, ?)' ).bind( await sha256( token ), userId, kind, Date.now() + ttl ).run();
	return token;

}

// the user behind a token of the given kind, or null
async function lookup( env, token, kind ) {

	if ( typeof token !== 'string' || token.length < 20 || token.length > 100 ) return null;
	return env.DB.prepare( 'select u.id, u.email, u.username, u.confirmed, u.google, u.pass = \'google\' as nopass, t.hash from tokens t join users u on u.id = t.user_id where t.hash = ? and t.kind = ? and t.expires_at > ?' ).bind( await sha256( token ), kind, Date.now() ).first();

}

async function signedIn( env, request ) {

	const h = request.headers.get( 'Authorization' ) || '';
	const user = h.startsWith( 'Bearer ' ) ? await lookup( env, h.slice( 7 ), 'session' ) : null;
	if ( ! user ) throw new ApiError( 'auth', 401 );
	return user;

}

// the signed-in user when a valid session comes along, otherwise null (public reads)
async function maybeUser( env, request ) {

	const h = request.headers.get( 'Authorization' ) || '';
	return h.startsWith( 'Bearer ' ) ? lookup( env, h.slice( 7 ), 'session' ) : null;

}

// public boards can sit in caches for a moment; personal ones never
const board = ( data, personal ) => new Response( JSON.stringify( data ), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': personal ? 'private, no-store' : 'public, max-age=15' } } );

// the driver-aid preset a record was set with; anything else is stored as unknown
const ASSISTS = [ 'easy', 'medium', 'pro', 'custom' ];
const cleanAssist = a => ASSISTS.includes( a ) ? a : '';

const cleanScore = ( j ) => {

	const b = scoreBoard( j.board ), car = j.car, v = j.v;
	if ( ! b || typeof car !== 'string' || ! car || car.length > 20 || typeof v !== 'number' || ! isFinite( v ) || v < b[ 1 ] || v > b[ 2 ] ) throw new ApiError( 'score' );
	return [ j.board, car, Math.round( v * 100 ) / 100, cleanAssist( j.assist ) ];

};

const cleanTime = ( j ) => {

	const track = j.track, car = j.car, ms = j.ms;
	if ( typeof track !== 'string' || ! track || track.length > 40 || isScoreBoard( track ) || typeof car !== 'string' || ! car || car.length > 20 || ! Number.isInteger( ms ) || ms < 5000 || ms > 3600000 ) throw new ApiError( 'time' );
	return [ track, car, ms, cleanAssist( j.assist ) ];

};

// boards whose new bests must come with their recording (Martin, 10 Dec 2026): laps and sprints; street records and the daily
// drive are timed by career.js without one
const needsGhost = track => ! /^(st\.|daily\.)/.test( track );
const B64 = /^[A-Za-z0-9+/]+=*$/;

// a ghost recording (base64 Float32: x, y, z, quaternion every 0.1 s) checked against the time it claims. It cannot prove the
// gates were passed (the server does not know the tracks), but it must be as long as the time (a sprint's off-road penalty
// makes the clock run faster than the recording), stay on the ground's scale of speeds and not jump about (a respawn moves
// the car a little, a few times at most).
function ghostOk( data, ms ) {

	let s;
	try { s = atob( data ); } catch { return false; }
	if ( s.length % 28 || s.length < 56 ) return false;
	const b = new Uint8Array( s.length );
	for ( let i = 0; i < s.length; i ++ ) b[ i ] = s.charCodeAt( i );
	const f = new Float32Array( b.buffer ), n = f.length / 7, secs = ( n - 1 ) * 0.1, t = ms / 1000;
	if ( secs > t + 0.5 || secs < t * 0.55 - 1 ) return false;
	let jumps = 0, path = 0;
	for ( let i = 0; i < f.length; i ++ ) if ( ! isFinite( f[ i ] ) || Math.abs( f[ i ] ) > 1e6 ) return false;
	for ( let i = 1; i < n; i ++ ) {

		const a = ( i - 1 ) * 7, c = i * 7, d = Math.hypot( f[ c ] - f[ a ], f[ c + 2 ] - f[ a + 2 ] );
		if ( d > 12 ) { if ( d > 90 || ++ jumps > 5 ) return false; } else path += d;

	}

	return path >= 40 && path / Math.max( secs, 1 ) <= 95;

}

const cleanPaint = p => Number.isInteger( p ) && p >= 0 && p < 64 ? String( p ) : typeof p === 'string' && /^#[0-9a-fA-F]{6}$/.test( p ) ? p : null;

// keep a checked recording as the player's ghost on the board when it beats their earlier one
async function keepGhost( env, user, track, ms, car, paint, data ) {

	if ( ! env.R2 || ! await has( env, 'ghosts' ) ) return false;
	const r = await env.DB.prepare( 'insert into ghosts (track, user_id, ms, car, set_at, paint) values (?1, ?2, ?3, ?4, ?5, ?6) on conflict (track, user_id) do update set ms = excluded.ms, car = excluded.car, set_at = excluded.set_at, paint = excluded.paint where excluded.ms < ghosts.ms returning ms' ).bind( track, user.id, ms, car, Date.now(), paint ).first();
	if ( r ) await env.R2.put( 'ghosts/' + track + '/' + user.id, data );
	return !! r;

}

// the player's best on a board so far (any car), or null
async function bestOf( env, user, track ) {

	const r = await env.DB.prepare( 'select min(ms) as ms from times where user_id = ? and track = ?' ).bind( user.id, track ).first();
	return r && r.ms !== null ? r.ms : null;

}

const UPSERT_TIME = 'insert into times (user_id, track, car, ms, assist, set_at) values (?1, ?2, ?3, ?4, ?5, ?6) on conflict (user_id, track, car) do update set ms = excluded.ms, assist = excluded.assist, set_at = excluded.set_at where excluded.ms < times.ms';
const UPSERT_SCORE = 'insert into scores (user_id, board, car, v, assist, set_at) values (?1, ?2, ?3, ?4, ?5, ?6) on conflict (user_id, board, car) do update set v = excluded.v, assist = excluded.assist, set_at = excluded.set_at where excluded.v > scores.v';

// the holder of a street record hears when it is taken, at most once a day
async function beatenMail( env, was, by, track, ms, lang, origin, street ) {

	try {

		await rateLimit( env, 'beaten:' + was.user_id, 1, 86400000 );
		const s = Math.floor( ms / 1000 ), time = Math.floor( s / 60 ) + ':' + String( s % 60 ).padStart( 2, '0' ) + ',' + String( Math.floor( ms % 1000 / 10 ) ).padStart( 2, '0' );
		const name = typeof street === 'string' && street.length < 60 ? street : track.slice( 3 ).replace( /\.(a|b)$/, '' );
		await sendMail( env, 'beaten', lang, was.email, origin + '/', origin, { street: name, by, time } );

	} catch { /* over the daily limit: no mail */ }

}

async function foundOf( env, id ) {

	const { results } = await env.DB.prepare( 'select kind, k from found where user_id = ? order by k' ).bind( id ).all();
	const of = k => results.filter( r => r.kind === k ).map( r => r.k );
	return { views: of( 'view' ), tokens: of( 'token' ), fuel: of( 'fuel' ), more: { food: of( 'food' ), photo: of( 'photo' ), secret: of( 'secret' ) } };

}

// the xp and ghosts tables (migration 0005) may not be there yet: the boards then work without levels and ghosts.
// Checked once per isolate (a miss is checked again after a minute, so applying the migration takes effect quickly).
let tablesAt = 0, tables = null;
async function has( env, name ) {

	if ( ! tables || ( ! tables.has( 'xp' ) && Date.now() - tablesAt > 60000 ) ) {

		const { results } = await env.DB.prepare( "select name from sqlite_master where type = 'table' and name in ('xp', 'ghosts')" ).all();
		tables = new Set( results.map( r => r.name ) ); tablesAt = Date.now();

	}

	return tables.has( name );

}

let prefsMade = false;
async function prefsTable( env ) {

	if ( prefsMade ) return;
	await env.DB.prepare( 'create table if not exists prefs (user_id text primary key, data text not null, updated_at integer not null)' ).run();
	prefsMade = true;

}

// the level column of a board query, or a zero when there is no xp table
const xpCols = ( on, alias ) => on ? [ ', coalesce(x.total, 0) as xp', ` left join xp x on x.user_id = ${alias}.user_id` ] : [ ', 0 as xp', '' ];

const session = async ( env, user ) => ( { token: await issue( env, user.id, 'session', SESSION_TTL ), username: user.username, email: user.email } );

// ---------- Google ----------
// The game sends the player to Google and gets an ID token back in the address (#id_token=...), then posts it here.
// Only the client id is needed (wrangler var GOOGLE_CLIENT_ID), no secret: the token is checked against Google's public keys.
const b64url = s => Uint8Array.from( atob( s.replace( /-/g, '+' ).replace( /_/g, '/' ) ), c => c.charCodeAt( 0 ) );
let gKeys = null, gKeysAt = 0;
async function googleKeys( fresh ) {

	if ( ! gKeys || fresh || Date.now() - gKeysAt > 3600000 ) {

		const r = await fetch( 'https://www.googleapis.com/oauth2/v3/certs' );
		if ( ! r.ok ) throw new ApiError( 'google', 502 );
		gKeys = ( await r.json() ).keys || []; gKeysAt = Date.now();

	}

	return gKeys;

}

// the claims of a Google ID token made for this game and this sign-in ( nonce ), or an error
async function googleClaims( env, idToken, nonce ) {

	const bad = () => new ApiError( 'google', 401 );
	if ( ! env.GOOGLE_CLIENT_ID || typeof idToken !== 'string' || idToken.length > 4000 || typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 100 ) throw bad();
	const part = idToken.split( '.' );
	if ( part.length !== 3 ) throw bad();
	let head, c;
	try { const td = new TextDecoder(); head = JSON.parse( td.decode( b64url( part[ 0 ] ) ) ); c = JSON.parse( td.decode( b64url( part[ 1 ] ) ) ); } catch { throw bad(); }
	if ( head.alg !== 'RS256' ) throw bad();
	let jwk = ( await googleKeys() ).find( k => k.kid === head.kid );
	if ( ! jwk && Date.now() - gKeysAt > 60000 ) jwk = ( await googleKeys( true ) ).find( k => k.kid === head.kid );   // Google changed its keys
	if ( ! jwk ) throw bad();
	const key = await crypto.subtle.importKey( 'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [ 'verify' ] );
	let ok = false;
	try { ok = await crypto.subtle.verify( 'RSASSA-PKCS1-v1_5', key, b64url( part[ 2 ] ), te.encode( part[ 0 ] + '.' + part[ 1 ] ) ); } catch { ok = false; }
	const now = Date.now() / 1000;
	if ( ! ok || ( c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com' ) || c.aud !== env.GOOGLE_CLIENT_ID || ! ( c.exp > now - 30 ) || c.nonce !== nonce ) throw bad();
	if ( typeof c.sub !== 'string' || ! c.sub || typeof c.email !== 'string' || ( c.email_verified !== true && c.email_verified !== 'true' ) ) throw bad();
	const email = c.email.trim().toLowerCase();
	if ( ! EMAIL.test( email ) || email.length > 330 ) throw bad();
	return { sub: c.sub, email };

}

// a free user name made from the email address, or '' when nothing simple is free
async function suggestName( env, email ) {

	let base = email.split( '@' )[ 0 ].replace( /[^A-Za-z0-9_.-]/g, '' ).slice( 0, 16 );
	if ( base.length < 3 ) base = 'driver';
	for ( const tail of [ '', '1', '2', '7', '47', '99' ] ) {

		const name = base + tail;
		if ( ! await env.DB.prepare( 'select 1 from users where username_lower = ?' ).bind( name.toLowerCase() ).first() ) return name;

	}

	return '';

}

// ---------- routes ----------
// Anonymous game events (src/telemetry.js) into Workers Analytics Engine, dataset tallinn_racing_events.
// One data point per event: index = random player id; blobs = event, a, b, country, city, device, input, lang, session;
// doubles = n, v. Free plan: 100 000 data points a day; past that writes are dropped, nothing is billed.
const clip = ( x, n = 60 ) => String( x ?? '' ).slice( 0, n );
async function events( request, env ) {

	let j;
	try { j = await request.json(); } catch { return new Response( null, { status: 400 } ); }
	if ( ! env.EV || ! j || ! Array.isArray( j.ev ) ) return new Response( null, { status: 204 } );
	const cf = request.cf || {};
	const pid = clip( j.pid, 16 ) || 'anon';
	const base = [ clip( cf.country, 4 ), clip( cf.city, 40 ), clip( j.device, 10 ), clip( j.input, 10 ), clip( j.lang, 4 ), clip( j.sid, 12 ) ];
	for ( const e of j.ev.slice( 0, 60 ) ) {

		if ( ! Array.isArray( e ) || typeof e[ 0 ] !== 'string' ) continue;
		const n = + e[ 3 ], v = + e[ 4 ];
		env.EV.writeDataPoint( { indexes: [ pid ], blobs: [ clip( e[ 0 ], 20 ), clip( e[ 1 ] ), clip( e[ 2 ] ), ...base ], doubles: [ Number.isFinite( n ) ? n : 0, Number.isFinite( v ) ? v : 0 ] } );

	}

	return new Response( null, { status: 204 } );

}

const routes = {

	// robot 4: which targets are done and judged
	async 'GET /api/robot/state'( request, env ) {

		await robotUser( env, request );
		const done = await env.DB.prepare( 'select id from robot_targets' ).all();
		const v = await env.DB.prepare( 'select target, verdict from robot_verdicts' ).all();
		return json( { done: done.results.map( r => r.id ), verdicts: Object.fromEntries( v.results.map( r => [ r.target, r.verdict ] ) ) } );

	},

	// robot 4: Mapillary's images in a small box (lon0,lat0,lon1,lat1), passed through with the worker's token
	async 'GET /api/robot/mly'( request, env ) {

		await robotUser( env, request );
		if ( ! env.MAPILLARY_TOKEN ) throw new RobotStop( 'Workeril puudub saladus MAPILLARY_TOKEN', 503 );
		const b = String( new URL( request.url ).searchParams.get( 'bbox' ) || '' ).split( ',' ).map( Number );
		if ( b.length !== 4 || b.some( v => ! Number.isFinite( v ) ) || b[ 2 ] - b[ 0 ] > 0.02 || b[ 3 ] - b[ 1 ] > 0.02 || b[ 2 ] <= b[ 0 ] || b[ 3 ] <= b[ 1 ] ) throw new ApiError( 'bad_request' );
		const fields = 'id,captured_at,computed_geometry,computed_compass_angle,camera_type,is_pano,camera_parameters,width,height,thumb_1024_url,sequence,computed_rotation';
		const q = new URLSearchParams( { access_token: env.MAPILLARY_TOKEN, fields, bbox: b.join( ',' ), limit: '400' } );
		const r = await fetch( 'https://graph.mapillary.com/images?' + q );
		if ( ! r.ok ) return json( { code: 'mly', error: 'Mapillary ' + r.status }, 502 );
		const j = await r.json();
		return json( { data: j.data || [] } );

	},

	// robot 4: one photo (a thumb URL from /api/robot/mly), fetched here so the page can read its pixels
	async 'GET /api/robot/img'( request, env ) {

		await robotUser( env, request );
		let u;
		try { u = new URL( new URL( request.url ).searchParams.get( 'u' ) || '' ); } catch { throw new ApiError( 'bad_request' ); }
		if ( u.protocol !== 'https:' || ! /(^|\.)(fbcdn\.net|mapillary\.com)$/.test( u.hostname ) ) throw new ApiError( 'bad_request' );
		const r = await fetch( u.toString() );
		if ( ! r.ok ) return new Response( 'photo ' + r.status, { status: 502 } );
		return new Response( r.body, { headers: { 'Content-Type': r.headers.get( 'content-type' ) || 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } } );

	},

	// robot 4: one photo's result (scores, what stands over the camera, the side by side picture as a JPEG data URL)
	async 'POST /api/robot/shot'( request, env ) {

		await robotUser( env, request );
		const j = await body( request );
		const pic = j.pic == null ? null : str( j.pic, 400000 );
		if ( pic && ! pic.startsWith( 'data:image/jpeg;base64,' ) ) throw new ApiError( 'bad_request' );
		await env.DB.prepare( 'insert or replace into robot_shots (img, target, x, z, h, d, taken, score, sky, green, grey, lvl, over, over_what, pic, at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)' ).bind(
			str( String( j.img ), 30 ), str( j.target, 40 ), num( j.x, -1e5, 1e5 ), num( j.z, -1e5, 1e5 ), num( j.h, -1, 361 ), num( j.d, 0, 1000 ), num( j.taken, 0, 1e14 ),
			num( j.score, 0, 10 ), num( j.sky, 0, 10 ), num( j.green, 0, 10 ), num( j.grey, 0, 10 ), str( j.lvl, 10 ), j.over == null ? null : num( j.over, 0, 100 ), j.overWhat == null ? null : str( j.overWhat, 120 ), pic, Date.now() ).run();
		return json( { ok: true } );

	},

	// robot 4: a target is done (its photos sent, or none to be had)
	async 'POST /api/robot/target'( request, env ) {

		await robotUser( env, request );
		const j = await body( request );
		await env.DB.prepare( 'insert or replace into robot_targets (id, x, z, kind, why, shots, worst, at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)' ).bind(
			str( j.id, 40 ), num( j.x, -1e5, 1e5 ), num( j.z, -1e5, 1e5 ), str( j.kind, 20 ), str( j.why, 400 ), num( j.shots, 0, 50 ), j.worst == null ? null : num( j.worst, 0, 10 ), Date.now() ).run();
		return json( { ok: true } );

	},


	// map faults: may this account mark them (the game shows the key and the pause button only then)
	async 'GET /api/dev/me'( request, env ) {

		const user = await devUser( env, request );
		return json( { ok: true, username: user.username } );

	},

	// map faults: a new one, with its screenshot (JPEG data URL, up to ~600 kB)
	async 'POST /api/dev/mark'( request, env ) {

		const user = await devUser( env, request );
		const j = await body( request );
		const kind = DEV_KINDS.includes( j.kind ) ? j.kind : 'muu';
		const id = Date.now().toString( 36 ) + '-' + [ ...crypto.getRandomValues( new Uint8Array( 3 ) ) ].map( b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
		let pic = 0;
		if ( j.pic != null && env.R2 ) {

			const p = str( j.pic, 900000 );
			if ( ! p.startsWith( 'data:image/jpeg;base64,' ) ) throw new ApiError( 'bad_request' );
			await env.R2.put( 'devmarks/' + id + '.jpg', b64.dec( p.slice( 23 ) ), { httpMetadata: { contentType: 'image/jpeg' } } );
			pic = 1;

		}

		const now = Date.now();
		await env.DB.prepare( 'insert into devmarks (id, user, x, y, z, yaw, cam, kind, sev, note, state, pic, src, ver, at, upd) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15)' ).bind(
			id, user.username, num( j.x, -1e5, 1e5 ), j.y == null ? null : num( j.y, -1e3, 1e3 ), num( j.z, -1e5, 1e5 ), j.yaw == null ? null : num( j.yaw, -10, 10 ),
			j.cam == null ? null : str( JSON.stringify( j.cam ), 400 ), kind, Math.round( num( j.sev == null ? 2 : j.sev, 1, 3 ) ), str( j.note == null ? '' : String( j.note ), 2000 ),
			'uus', pic, str( j.src == null ? 'mäng' : String( j.src ), 20 ), j.ver == null ? null : str( String( j.ver ), 40 ), now ).run();
		return json( { ok: true, id } );

	},

	// map faults: all of them (newest first), without the pictures
	async 'GET /api/dev/marks'( request, env ) {

		await devUser( env, request );
		const r = await env.DB.prepare( 'select id, user, x, y, z, yaw, cam, kind, sev, note, state, pic, src, ver, at, upd from devmarks order by at desc limit 2000' ).all();
		return json( { marks: r.results } );

	},

	// map faults: change the state (and the note, if one comes along)
	async 'POST /api/dev/state'( request, env ) {

		await devUser( env, request );
		const j = await body( request );
		if ( ! DEV_STATES.includes( j.state ) ) throw new ApiError( 'bad_request' );
		const id = str( j.id, 40 );
		if ( j.note != null ) await env.DB.prepare( 'update devmarks set state = ?1, note = ?2, upd = ?3 where id = ?4' ).bind( j.state, str( String( j.note ), 2000 ), Date.now(), id ).run();
		else await env.DB.prepare( 'update devmarks set state = ?1, upd = ?2 where id = ?3' ).bind( j.state, Date.now(), id ).run();
		return json( { ok: true } );

	},

	// map faults: one screenshot (not public: the allow list again)
	async 'GET /api/dev/pic'( request, env ) {

		await devUser( env, request );
		const id = str( new URL( request.url ).searchParams.get( 'id' ) || '', 40 );
		const o = env.R2 ? await env.R2.get( 'devmarks/' + id + '.jpg' ) : null;
		if ( ! o ) return new Response( 'not found', { status: 404 } );
		return new Response( o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } } );

	},

	'POST /api/ev': events,

	async 'POST /api/signup'( request, env, ctx, ip, origin ) {

		const j = await body( request );
		const username = str( j.username, 40 ).trim(), email = str( j.email, 330 ).trim().toLowerCase(), password = str( j.password, 200 );
		if ( ! USERNAME.test( username ) ) throw new ApiError( 'username' );
		if ( ! EMAIL.test( email ) ) throw new ApiError( 'email' );
		if ( password.length < 8 ) throw new ApiError( 'password' );
		await rateLimit( env, 'signup:' + ip, 6, 3600000 );

		// accounts that were never confirmed give their name and email back after two days
		await env.DB.prepare( 'delete from users where confirmed = 0 and created_at < ?' ).bind( Date.now() - CONFIRM_TTL ).run();

		const lower = username.toLowerCase();
		const mine = await env.DB.prepare( 'select id, confirmed from users where email = ?' ).bind( email ).first();
		if ( mine && mine.confirmed ) throw new ApiError( 'email_taken', 409 );
		const other = await env.DB.prepare( 'select id from users where username_lower = ?' ).bind( lower ).first();
		if ( other && ( ! mine || other.id !== mine.id ) ) throw new ApiError( 'username_taken', 409 );

		const pass = await hashPassword( password );
		let id = mine && mine.id;
		if ( id ) {

			// signing up again before confirming: the newest name and password win, old links stop working
			await env.DB.batch( [
				env.DB.prepare( 'update users set username = ?, username_lower = ?, pass = ? where id = ?' ).bind( username, lower, pass, id ),
				env.DB.prepare( "delete from tokens where user_id = ? and kind = 'confirm'" ).bind( id ),
			] );

		} else {

			id = crypto.randomUUID();
			try { await env.DB.prepare( 'insert into users (id, email, username, username_lower, pass, created_at) values (?, ?, ?, ?, ?, ?)' ).bind( id, email, username, lower, pass, Date.now() ).run(); } catch { throw new ApiError( 'username_taken', 409 ); }

		}

		const token = await issue( env, id, 'confirm', CONFIRM_TTL );
		if ( ! await sendMail( env, 'confirm', j.lang, email, origin + '/#confirm=' + token, origin ) ) throw new ApiError( 'mail', 502 );
		return json( { status: 'confirm' } );

	},

	// the link in the email opens the game with #confirm=token, and the game posts the token here
	async 'POST /api/confirm'( request, env ) {

		const j = await body( request );
		const user = await lookup( env, j.token, 'confirm' );
		if ( ! user ) throw new ApiError( 'link', 410 );
		await env.DB.batch( [
			env.DB.prepare( 'update users set confirmed = 1 where id = ?' ).bind( user.id ),
			env.DB.prepare( 'delete from tokens where hash = ?' ).bind( user.hash ),
		] );
		return json( await session( env, user ) );

	},

	async 'POST /api/login'( request, env, ctx, ip ) {

		const j = await body( request );
		const email = str( j.email, 330 ).trim().toLowerCase(), password = str( j.password, 200 );
		await rateLimit( env, 'login:' + ip, 12, 600000 );
		await rateLimit( env, 'login:' + email, 12, 600000 );
		const user = await env.DB.prepare( 'select id, email, username, pass, confirmed from users where email = ?' ).bind( email ).first();
		if ( ! user || ! await verifyPassword( password, user.pass ) ) throw new ApiError( 'credentials', 401 );
		if ( ! user.confirmed ) throw new ApiError( 'unconfirmed', 403 );
		return json( await session( env, user ) );

	},

	// what the game needs to know before it draws the sign-in form
	async 'GET /api/config'( request, env ) {

		return new Response( JSON.stringify( { google: env.GOOGLE_CLIENT_ID || '' } ), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } } );

	},

	// Signing in with Google. A Google account seen before signs in; one with the email of an existing account is joined to it;
	// a new one first picks a user name (the game asks and posts the same token again with `username`).
	async 'POST /api/google'( request, env, ctx, ip ) {

		const j = await body( request );
		await rateLimit( env, 'google:' + ip, 30, 600000 );
		const g = await googleClaims( env, j.id_token, j.nonce );
		let user = await env.DB.prepare( 'select id, email, username from users where google = ?' ).bind( g.sub ).first();
		if ( user ) return json( await session( env, user ) );

		const mine = await env.DB.prepare( 'select id, email, username, confirmed from users where email = ?' ).bind( g.email ).first();
		if ( mine && mine.confirmed ) {

			await env.DB.prepare( 'update users set google = ? where id = ?' ).bind( g.sub, mine.id ).run();
			return json( await session( env, mine ) );

		}

		// an account with this email that was never confirmed may be somebody else's try: Google's word on the address wins
		if ( j.username === undefined || j.username === null ) return json( { need: 'username', suggest: await suggestName( env, g.email ) } );
		const username = str( j.username, 40 ).trim(), lower = username.toLowerCase();
		if ( ! USERNAME.test( username ) ) throw new ApiError( 'username' );
		const other = await env.DB.prepare( 'select id from users where username_lower = ?' ).bind( lower ).first();
		if ( other && ( ! mine || other.id !== mine.id ) ) throw new ApiError( 'username_taken', 409 );
		if ( mine ) await env.DB.prepare( 'delete from users where id = ? and confirmed = 0' ).bind( mine.id ).run();
		const id = crypto.randomUUID();
		try { await env.DB.prepare( "insert into users (id, email, username, username_lower, pass, confirmed, google, created_at) values (?, ?, ?, ?, 'google', 1, ?, ?)" ).bind( id, g.email, username, lower, g.sub, Date.now() ).run(); } catch { throw new ApiError( 'username_taken', 409 ); }
		return json( await session( env, { id, username, email: g.email } ) );

	},

	// a signed-in account (email + password) joins a Google account, whatever its email: later Google sign-ins land here
	async 'POST /api/google/link'( request, env, ctx, ip ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		await rateLimit( env, 'glink:' + ip, 20, 600000 );
		const g = await googleClaims( env, j.id_token, j.nonce );
		const other = await env.DB.prepare( 'select id from users where google = ?' ).bind( g.sub ).first();
		if ( other && other.id !== user.id ) throw new ApiError( 'google_taken', 409 );
		await env.DB.prepare( 'update users set google = ? where id = ?' ).bind( g.sub, user.id ).run();
		return json( { ok: true, google: true } );

	},

	// drops the Google link; an account made with Google has no password and would be locked out, so it must set one first
	async 'POST /api/google/unlink'( request, env ) {

		const user = await signedIn( env, request );
		if ( user.nopass ) throw new ApiError( 'need_pass', 409 );
		await env.DB.prepare( 'update users set google = null where id = ?' ).bind( user.id ).run();
		return json( { ok: true, google: false } );

	},

	async 'POST /api/logout'( request, env ) {

		const user = await signedIn( env, request );
		await env.DB.prepare( 'delete from tokens where hash = ?' ).bind( user.hash ).run();
		return json( { ok: true } );

	},

	async 'GET /api/me'( request, env ) {

		const user = await signedIn( env, request );
		// a progress reset done by hand (table resets, made on first use): the game wipes the device's progress once
		await env.DB.prepare( 'create table if not exists resets (user_id text primary key, at integer not null)' ).run();
		const r = await env.DB.prepare( 'select at from resets where user_id = ?' ).bind( user.id ).first();
		return json( { username: user.username, email: user.email, google: !! user.google, password: ! user.nopass, reset: r ? r.at : 0 } );

	},

	async 'POST /api/forgot'( request, env, ctx, ip, origin ) {

		const j = await body( request );
		const email = str( j.email, 330 ).trim().toLowerCase();
		if ( ! EMAIL.test( email ) ) throw new ApiError( 'email' );
		await rateLimit( env, 'forgot:' + ip, 5, 3600000 );
		await rateLimit( env, 'forgot:' + email, 3, 3600000 );
		const user = await env.DB.prepare( 'select id from users where email = ?' ).bind( email ).first();
		if ( user ) {

			await env.DB.prepare( "delete from tokens where user_id = ? and kind = 'reset'" ).bind( user.id ).run();
			const token = await issue( env, user.id, 'reset', RESET_TTL );
			ctx.waitUntil( sendMail( env, 'reset', j.lang, email, origin + '/api/reset?lang=' + ( j.lang === 'en' ? 'en' : 'et' ) + '&token=' + token, origin ) );

		}

		return json( { ok: true } );

	},

	async 'GET /api/reset'( request ) {

		const u = new URL( request.url );
		return new Response( resetPage( u.searchParams.get( 'lang' ) === 'en' ? 'en' : 'et' ), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' } } );

	},

	async 'POST /api/reset'( request, env, ctx, ip ) {

		const j = await body( request );
		const password = str( j.password, 200 );
		if ( password.length < 8 ) throw new ApiError( 'password' );
		await rateLimit( env, 'reset:' + ip, 10, 3600000 );
		const user = await lookup( env, j.token, 'reset' );
		if ( ! user ) throw new ApiError( 'link', 410 );
		// the link came by email, so the address is confirmed as well; every old session and link is dropped
		await env.DB.batch( [
			env.DB.prepare( 'update users set pass = ?, confirmed = 1 where id = ?' ).bind( await hashPassword( password ), user.id ),
			env.DB.prepare( 'delete from tokens where user_id = ?' ).bind( user.id ),
		] );
		return json( { ok: true } );

	},

	// a finished lap or sprint: the best time per player, track and car is kept
	async 'POST /api/times'( request, env, ctx, ip, origin ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		const [ track, car, ms, assist ] = cleanTime( j );
		await rateLimit( env, 'times:' + user.id, 120, 3600000 );
		// a street record (career.js): who held it before this time
		const was = track.startsWith( 'st.' ) ? await env.DB.prepare( 'select t.user_id, min(t.ms) as ms, u.email, u.username from times t join users u on u.id = t.user_id where t.track = ? group by t.user_id order by ms asc limit 1' ).bind( track ).first() : null;
		// a new best on a lap or sprint board goes on the board only with a recording that holds up (it becomes the ghost)
		let data = null;
		if ( needsGhost( track ) ) {

			const mine = await bestOf( env, user, track );
			if ( mine === null || ms < mine ) {

				data = typeof j.data === 'string' && j.data.length <= 1200000 && B64.test( j.data ) ? j.data : null;
				if ( ! data || ! ghostOk( data, ms ) ) return json( { ok: false, why: 'ghost' } );

			}

		}

		await env.DB.prepare( UPSERT_TIME ).bind( user.id, track, car, ms, assist, Date.now() ).run();
		const kept = data ? await keepGhost( env, user, track, ms, car, cleanPaint( j.paint ), data ) : false;
		if ( was && was.user_id !== user.id && ms < was.ms ) ctx.waitUntil( beatenMail( env, was, user.username, track, ms, j.lang, origin, j.street ) );
		return json( { ok: true, kept } );

	},

	// a jump, a drift combo or a speed camera record: the best value per player, board and car is kept
	async 'POST /api/score'( request, env ) {

		const user = await signedIn( env, request );
		const [ b, car, v, assist ] = cleanScore( await body( request ) );
		await rateLimit( env, 'score:' + user.id, 300, 3600000 );
		await env.DB.prepare( UPSERT_SCORE ).bind( user.id, b, car, v, assist, Date.now() ).run();
		return json( { ok: true } );

	},

	// viewpoints (19) and TLN tokens (100) a player has found: the lists only grow, the server answers with the full lists
	async 'POST /api/found'( request, env ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		await rateLimit( env, 'found:' + user.id, 60, 3600000 );
		const ok = ( a, max ) => Array.isArray( a ) ? [ ...new Set( a.filter( i => Number.isInteger( i ) && i >= 0 && i < max ) ) ].slice( 0, max ) : [];
		const now = Date.now(), q = [];
		for ( const k of ok( j.views, 64 ) ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'view', k, now ) );
		for ( const k of ok( j.tokens, 512 ) ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'token', k, now ) );
		// fuel stations: the key is a place on the map (src/fuel-stations.js), at most 256 of them
		const fuel = Array.isArray( j.fuel ) ? [ ...new Set( j.fuel.filter( i => Number.isInteger( i ) && i >= 0 && i < 16777216 ) ) ].slice( 0, 256 ) : [];
		for ( const k of fuel ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'fuel', k, now ) );
		// career.js (Dec 2026): food places (a map key like the stations, at most 512) and viewpoint photos (index)
		const more = j.more && typeof j.more === 'object' ? j.more : {};
		const keys = ( a, max, top ) => Array.isArray( a ) ? [ ...new Set( a.filter( i => Number.isInteger( i ) && i >= 0 && i < top ) ) ].slice( 0, max ) : [];
		for ( const k of keys( more.food, 512, 16777216 ) ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'food', k, now ) );
		for ( const k of keys( more.photo, 64, 64 ) ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'photo', k, now ) );
		// secret cars found on the map (src/secret.js SPOTS index)
		for ( const k of keys( more.secret, 64, 64 ) ) q.push( env.DB.prepare( 'insert or ignore into found (user_id, kind, k, found_at) values (?, ?, ?, ?)' ).bind( user.id, 'secret', k, now ) );
		if ( q.length ) await env.DB.batch( q );
		return json( { ok: true, ...await foundOf( env, user.id ) } );

	},

	async 'GET /api/found'( request, env ) {

		const user = await signedIn( env, request );
		return board( await foundOf( env, user.id ), true );

	},

	// records the player set on this device before signing in; bad entries are skipped, not fatal
	async 'POST /api/sync'( request, env ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		const T = Array.isArray( j.times ) ? j.times.slice( 0, 200 ) : [], S = Array.isArray( j.scores ) ? j.scores.slice( 0, 200 ) : [];
		await rateLimit( env, 'sync:' + user.id, 30, 3600000 );
		const now = Date.now(), q = [];
		// a time that would be a new best on a lap or sprint board needs its recording: those come back in `need`
		const need = [], mineQ = T.length ? ( await env.DB.prepare( 'select track, min(ms) as ms from times where user_id = ? group by track' ).bind( user.id ).all() ).results : [];
		const mine = new Map( mineQ.map( r => [ r.track, r.ms ] ) );
		for ( const e of T ) {

			try {

				if ( ! e || typeof e !== 'object' ) continue;
				const c = cleanTime( e ), m = mine.get( c[ 0 ] );
				if ( needsGhost( c[ 0 ] ) && ( m === undefined || c[ 2 ] < m ) ) { if ( need.length < 40 ) need.push( c[ 0 ] ); continue; }
				q.push( env.DB.prepare( UPSERT_TIME ).bind( user.id, ...c, now ) );

			} catch { /* skip */ }

		}

		for ( const e of S ) { try { if ( e && typeof e === 'object' ) q.push( env.DB.prepare( UPSERT_SCORE ).bind( user.id, ...cleanScore( e ), now ) ); } catch { /* skip */ } }
		if ( q.length ) await env.DB.batch( q );
		return json( { ok: true, n: q.length, need } );

	},

	// XP: a device adds what it earned since its last sync. A real player earns about 3 000 XP an hour (src/xp.js), so
	// one call adds at most what could be earned since the last one (4 XP a second, plus 2 000 for races and finds,
	// up to a day's worth); the first sync of an account may bring up to 40 000 from before signing in.
	async 'POST /api/xp'( request, env ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		const add = Number.isInteger( j.add ) && j.add > 0 ? j.add : 0;
		if ( ! await has( env, 'xp' ) ) throw new ApiError( 'not_found', 404 );
		await rateLimit( env, 'xp:' + user.id, 90, 3600000 );
		const now = Date.now(), row = await env.DB.prepare( 'select total, updated_at from xp where user_id = ?' ).bind( user.id ).first();
		const max = row ? Math.min( 80000, 2000 + Math.floor( ( now - row.updated_at ) / 1000 ) * 4 ) : 40000;
		const n = Math.min( add, max );
		const r = await env.DB.prepare( 'insert into xp (user_id, total, updated_at) values (?1, ?2, ?3) on conflict (user_id) do update set total = total + excluded.total, updated_at = excluded.updated_at returning total' ).bind( user.id, n, now ).first();
		// what was not counted is dropped on the device too (added = everything sent), so it is not sent again and again
		return json( { total: r.total, added: add } );

	},

	async 'GET /api/xp'( request, env ) {

		const user = await signedIn( env, request );
		if ( ! await has( env, 'xp' ) ) throw new ApiError( 'not_found', 404 );
		const row = await env.DB.prepare( 'select total from xp where user_id = ?' ).bind( user.id ).first();
		return board( { total: row ? row.total : 0, added: 0 }, true );

	},

	// a player's settings (src/main.js prefsSync: driving model + driver aids), one small JSON per account.
	// The table is made on first use (also in migrations/0007_prefs.sql).
	async 'GET /api/prefs'( request, env ) {

		const user = await signedIn( env, request );
		await prefsTable( env );
		const row = await env.DB.prepare( 'select data from prefs where user_id = ?' ).bind( user.id ).first();
		let prefs = null;
		try { prefs = row ? JSON.parse( row.data ) : null; } catch { prefs = null; }
		return board( { prefs }, true );

	},

	async 'POST /api/prefs'( request, env ) {

		const user = await signedIn( env, request );
		const j = await body( request );
		const data = JSON.stringify( j.prefs ?? null );
		if ( ! j.prefs || typeof j.prefs !== 'object' || Array.isArray( j.prefs ) || data.length > 4000 ) throw new ApiError( 'bad_request' );
		await rateLimit( env, 'prefs:' + user.id, 120, 3600000 );
		await prefsTable( env );
		await env.DB.prepare( 'insert into prefs (user_id, data, updated_at) values (?1, ?2, ?3) on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at' ).bind( user.id, data, Date.now() ).run();
		return json( { ok: true } );

	},

	// ghost cars come with their time now (POST /api/times); an older page's separate upload is let through and dropped
	async 'POST /api/ghost'() { return json( { ok: true, kept: false } ); },

	// a ghost to race: the board's fastest, one player's (?u=name), or (?rival=1, signed in) the one just above you
	// (the slowest one on the board while you have no time there)
	async 'GET /api/ghost'( request, env ) {

		const u = new URL( request.url ), track = u.searchParams.get( 'track' ) || '', name = u.searchParams.get( 'u' ), rival = u.searchParams.get( 'rival' ) === '1';
		if ( ! track || track.length > 40 || ( name && name.length > 20 ) ) throw new ApiError( 'bad_request' );
		if ( ! await has( env, 'ghosts' ) || ! env.R2 ) return board( { data: null }, false );
		const COLS = 'select g.user_id, g.ms, g.car, g.paint, u.username from ghosts g join users u on u.id = g.user_id where g.track = ?1';
		let g, personal = false;
		if ( name ) g = await env.DB.prepare( COLS + ' and u.username = ?2' ).bind( track, name ).first();
		else if ( rival ) {

			const me = await maybeUser( env, request );
			personal = true;
			const mine = me ? await bestOf( env, me, track ) : null;
			g = mine === null
				? await env.DB.prepare( COLS + ( me ? ' and g.user_id != ?2' : ' and ?2 is null' ) + ' order by g.ms desc limit 1' ).bind( track, me ? me.id : null ).first()
				: await env.DB.prepare( COLS + ' and g.user_id != ?2 and g.ms < ?3 order by g.ms desc limit 1' ).bind( track, me.id, mine ).first();

		} else g = await env.DB.prepare( COLS + ' order by g.ms asc limit 1' ).bind( track ).first();
		if ( ! g ) return board( { data: null }, personal );
		const o = await env.R2.get( 'ghosts/' + track + '/' + g.user_id );
		if ( ! o ) return board( { data: null }, personal );
		const paint = g.paint === null || g.paint === undefined ? null : /^\d+$/.test( g.paint ) ? Number( g.paint ) : g.paint;
		return new Response( JSON.stringify( { username: g.username, ms: g.ms, car: g.car, paint, data: await o.text() } ), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': personal ? 'private, no-store' : 'public, max-age=60' } } );

	},

	// who has a ghost on a board (the intro's leaderboard marks them: race that player)
	async 'GET /api/ghosts'( request, env ) {

		const track = new URL( request.url ).searchParams.get( 'track' ) || '';
		if ( ! track || track.length > 40 ) throw new ApiError( 'bad_request' );
		if ( ! await has( env, 'ghosts' ) ) return board( [], false );
		const { results } = await env.DB.prepare( 'select u.username from ghosts g join users u on u.id = g.user_id where g.track = ? order by g.ms asc limit 100' ).bind( track ).all();
		return board( results.map( r => r.username ), false );

	},

	// one board. ?track= is the short form of the mode intro (top ten times); ?id= is the full board with your place
	async 'GET /api/board'( request, env ) {

		const u = new URL( request.url ), track = u.searchParams.get( 'track' );
		if ( track !== null ) {

			if ( ! track || track.length > 40 ) throw new ApiError( 'bad_request' );
			const { results } = await env.DB.prepare( 'select u.username, min(t.ms) as ms, t.car, t.assist from times t join users u on u.id = t.user_id where t.track = ? group by t.user_id order by ms asc limit 10' ).bind( track ).all();
			return board( results, false );

		}

		const id = u.searchParams.get( 'id' ) || '';
		if ( ! id || id.length > 40 ) throw new ApiError( 'bad_request' );
		const me = await maybeUser( env, request ), [ xc, xj ] = xpCols( await has( env, 'xp' ), 'r' );
		const { results } = await env.DB.prepare( `${RANKED} select r.rk as rank, u.username, r.v, r.car, r.assist, r.n, r.user_id = ?2 as mine${xc} from r join users u on u.id = r.user_id${xj} where r.board = ?1 and (r.rk <= 50 or r.user_id = ?2) order by r.rk, u.username_lower` ).bind( id, me ? me.id : '' ).all();
		const mine = results.find( r => r.mine ) || null;
		const rows = results.filter( r => r.rank <= 50 ).map( ( { rank, username, v, car, assist, mine, xp } ) => ( { rank, username, v, car, assist, mine: !! mine, xp } ) );
		return board( { id, n: results.length ? results[ 0 ].n : 0, rows, me: mine && { rank: mine.rank, v: mine.v, car: mine.car, assist: mine.assist } }, !! me );

	},

	// the front page of the leaderboards: the leader of every board, your place on each, and the overall standings
	async 'GET /api/leaders'( request, env ) {

		const me = await maybeUser( env, request ), uid = me ? me.id : '', xon = await has( env, 'xp' ), [ xc, xj ] = xpCols( xon, 'r' ), [ oc, oj ] = xpCols( xon, 'ro' );
		const [ L, O ] = await env.DB.batch( [
			env.DB.prepare( `${RANKED} select r.board, r.rk, u.username, r.v, r.car, r.assist, r.n, r.user_id = ?1 as mine${xc} from r join users u on u.id = r.user_id${xj} where r.rk = 1 or r.user_id = ?1 order by r.board, r.rk, u.username_lower` ).bind( uid ),
			env.DB.prepare( `${OVERALL} select ro.rank, u.username, ro.pts, ro.wins, ro.podiums, ro.boards, ro.user_id = ?1 as mine${oc} from ro join users u on u.id = ro.user_id${oj} where ro.rank <= 20 or ro.user_id = ?1 order by ro.rank, u.username_lower` ).bind( uid ),
		] );
		const boards = {}, mine = {};
		for ( const r of L.results ) {

			if ( r.rk === 1 && ! boards[ r.board ] ) boards[ r.board ] = { username: r.username, v: r.v, car: r.car, assist: r.assist, n: r.n, xp: r.xp };
			if ( r.mine ) mine[ r.board ] = { rank: r.rk, v: r.v, car: r.car, assist: r.assist };

		}

		const ov = O.results.map( ( { rank, username, pts, wins, podiums, boards, mine, xp } ) => ( { rank, username, pts, wins, podiums, boards, mine: !! mine, xp } ) );
		return board( { boards, me: me ? mine : null, overall: ov.filter( r => r.rank <= 20 ), myOverall: ov.find( r => r.mine ) || null }, !! me );

	},

	// one player's page: their best on every board and their place there
	async 'GET /api/player'( request, env ) {

		const name = ( new URL( request.url ).searchParams.get( 'u' ) || '' ).toLowerCase();
		if ( ! name || name.length > 20 ) throw new ApiError( 'bad_request' );
		const user = await env.DB.prepare( 'select id, username from users where username_lower = ? and confirmed = 1' ).bind( name ).first();
		if ( ! user ) throw new ApiError( 'not_found', 404 );
		const xon = await has( env, 'xp' );
		const [ R, O, F, X ] = await env.DB.batch( [
			env.DB.prepare( `${RANKED} select board, v, car, assist, rk as rank, n from r where user_id = ? order by rk, board` ).bind( user.id ),
			env.DB.prepare( `${OVERALL} select rank, pts, wins, podiums, boards from ro where user_id = ?` ).bind( user.id ),
			env.DB.prepare( 'select kind, count(*) as n from found where user_id = ? group by kind' ).bind( user.id ),
			xon ? env.DB.prepare( 'select total from xp where user_id = ?' ).bind( user.id ) : env.DB.prepare( 'select 0 as total' ),
		] );
		const fc = k => ( F.results.find( r => r.kind === k ) || { n: 0 } ).n;
		return board( { username: user.username, xp: ( X.results[ 0 ] || { total: 0 } ).total, rows: R.results, overall: O.results[ 0 ] || null, found: { views: fc( 'view' ), tokens: fc( 'token' ) } }, false );

	},

};

// ---------- the new password page (opened from the reset email) ----------
function resetPage( lang ) {

	const T = lang === 'en'
		? { title: 'Choose a new password', label: 'New password', hint: 'At least 8 characters', save: 'Save', done: 'Your password is changed. Sign in with the new one.', back: 'Back to the game' }
		: { title: 'Vali uus salasõna', label: 'Uus salasõna', hint: 'Vähemalt 8 märki', save: 'Salvesta', done: 'Salasõna on vahetatud. Logi uue salasõnaga sisse.', back: 'Tagasi mängu' };
	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Tallinn Racing</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c10;color:#eef0f2;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;padding:16px}
main{width:100%;max-width:420px;background:#12151b;padding:0 0 28px}
img{display:block;width:100%;height:auto}
h1{font-size:22px;margin:12px 28px 16px}
form,p{margin:0 28px}
label{display:block;font-size:13px;color:#8a8f98;margin-bottom:6px}
input{width:100%;padding:12px;font:inherit;color:#eef0f2;background:#0b0c10;border:1px solid #2a2f3a;border-radius:0}
input:focus{outline:2px solid #e0442e;outline-offset:1px}
button,a.btn{display:inline-block;margin-top:16px;padding:14px 28px;font:bold 16px/20px inherit;letter-spacing:2px;text-transform:uppercase;color:#fff;background:#e0442e;border:0;cursor:pointer;text-decoration:none}
button:disabled{opacity:.5;cursor:default}
#msg{min-height:24px;margin-top:12px;color:#f0a79b}
</style>
</head>
<body>
<main>
<img src="/logo.png" width="600" height="150" alt="Tallinn Racing">
<h1>${T.title}</h1>
<form id="f">
<label for="p">${T.label} · ${T.hint}</label>
<input id="p" type="password" autocomplete="new-password" minlength="8" maxlength="200" required autofocus>
<button id="b">${T.save}</button>
<div id="msg" role="alert"></div>
</form>
<p id="done" hidden>${T.done}<br><a class="btn" href="/">${T.back}</a></p>
</main>
<script>
const f = document.getElementById( 'f' ), b = document.getElementById( 'b' ), msg = document.getElementById( 'msg' );
f.onsubmit = async e => {
	e.preventDefault(); b.disabled = true; msg.textContent = '';
	try {
		const r = await fetch( '/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { token: new URLSearchParams( location.search ).get( 'token' ), password: document.getElementById( 'p' ).value, lang: ${JSON.stringify( lang )} } ) } );
		const j = await r.json();
		if ( ! r.ok ) throw new Error( j.error );
		f.hidden = true; document.getElementById( 'done' ).hidden = false;
	} catch ( err ) { msg.textContent = err.message; b.disabled = false; }
};
</script>
</body>
</html>`;

}

// Files in the R2 bucket. Anyone may read (the answer is kept in the edge cache, so a file costs one R2 read per
// data centre, not one per player); writing needs the upload key, whose SHA-256 is R2_UPLOAD_SHA.
async function r2File( request, env, ctx, url ) {

	const key = decodeURIComponent( url.pathname.slice( 8 ) );
	if ( ! env.R2 || ! key ) return new Response( 'no bucket', { status: 503 } );
	if ( request.method === 'GET' || request.method === 'HEAD' ) {

		const cache = caches.default, ck = new Request( url.origin + url.pathname );
		const hit = await cache.match( ck );
		if ( hit ) return hit;
		const o = await env.R2.get( key );
		if ( ! o ) return new Response( 'not found', { status: 404 } );
		const h = new Headers( { 'Cache-Control': 'public, max-age=31536000, immutable', ETag: o.httpEtag, 'Content-Length': String( o.size ) } );
		o.writeHttpMetadata( h );
		const res = new Response( o.body, { headers: h } );
		ctx.waitUntil( cache.put( ck, res.clone() ) );
		return res;

	}

	if ( request.method === 'PUT' ) {

		const d = await crypto.subtle.digest( 'SHA-256', new TextEncoder().encode( request.headers.get( 'x-upload-key' ) || '' ) );
		const hex = [ ...new Uint8Array( d ) ].map( b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
		if ( ! env.R2_UPLOAD_SHA || hex !== env.R2_UPLOAD_SHA ) return new Response( 'forbidden', { status: 403 } );
		await env.R2.put( key, request.body, { httpMetadata: { contentType: request.headers.get( 'content-type' ) || 'application/octet-stream' } } );
		return new Response( 'ok' );

	}

	return new Response( 'method', { status: 405 } );

}

export default {

	async fetch( request, env, ctx ) {

		const url = new URL( request.url );
		if ( url.pathname.startsWith( '/api/r2/' ) ) return r2File( request, env, ctx, url );
		const handler = routes[ request.method + ' ' + url.pathname ];
		let lang = url.searchParams.get( 'lang' ) === 'en' ? 'en' : 'et';
		try {

			if ( ! handler ) throw new ApiError( 'not_found', 404 );
			if ( request.method === 'POST' ) {

				// the game talks to its own origin only
				const o = request.headers.get( 'Origin' );
				if ( o && o !== url.origin ) throw new ApiError( 'bad_request', 403 );
				try { const j = await request.clone().json(); if ( j && j.lang === 'en' ) lang = 'en'; } catch { /* the handler reports it */ }

			}

			return await handler( request, env, ctx, request.headers.get( 'CF-Connecting-IP' ) || 'local', url.origin );

		} catch ( e ) {

			if ( e instanceof RobotStop ) return json( { code: 'robot', error: e.message }, e.status );
			const code = e instanceof ApiError ? e.code : 'server';
			if ( code === 'server' ) console.error( e && e.stack || e );
			return json( { code, error: MSG[ code ][ lang === 'en' ? 1 : 0 ] }, e instanceof ApiError ? e.status : 500 );

		}

	},

	// once a day: drop expired tokens, old counters and accounts that were never confirmed
	async scheduled( event, env ) {

		const now = Date.now();
		await env.DB.batch( [
			env.DB.prepare( 'delete from tokens where expires_at < ?' ).bind( now ),
			env.DB.prepare( 'delete from rate where reset_at < ?' ).bind( now ),
			env.DB.prepare( 'delete from users where confirmed = 0 and created_at < ?' ).bind( now - CONFIRM_TTL ),
		] );

	},

};
