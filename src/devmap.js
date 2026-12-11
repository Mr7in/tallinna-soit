// /map/dev/: the map faults Martin marks while driving (B / pause menu "Märgi kaardiviga", main.js devOpen) on the
// Maa-amet photo map, with their screenshots and states. Accounts on the worker's ROBOT_USERS list only (GET /api/dev/*).
// Kept apart from the game: no three.js, no world. The tile maths are the same as src/map.js TileMap.

const ORIGIN_E = 542000, ORIGIN_N = 6589000;
const TMS = 'https://tiles.maaamet.ee/tm/tms/1.0.0/', GRID_E = 40500, GRID_N = 5993000, RES0 = 4000, MAXZ = 14;
const KINDS = { viadukt: 'Viadukt / sild', tee: 'Tee / maapind', jooned: 'Jooned', hoone: 'Hoone', hangub: 'Hangub / kukub läbi', objekt: 'Objekt / puu', muu: 'Muu' };
const STATES = { uus: 'Uus', parandamisel: 'Parandamisel', parandatud: 'Parandatud', kontrollitud: 'Kontrollitud', vale: 'Pole viga' };
const SEV = { 1: 'Kosmeetika', 2: 'Häirib', 3: 'Katki' };
const COL = { uus: '#f5b041', parandamisel: '#00a6e0', parandatud: '#7ccf6a', kontrollitud: '#5d636e', vale: '#5d636e' };

const $ = id => document.getElementById( id );
const esc = s => String( s == null ? '' : s ).replace( /[&<>"]/g, c => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] );
let token = null;
try { const s = JSON.parse( localStorage.getItem( 'tsoit2.session' ) || 'null' ); token = s && s.token; } catch { token = null; }

async function api( path, opt = {} ) {

	const h = { Authorization: 'Bearer ' + token };
	if ( opt.body ) h[ 'Content-Type' ] = 'application/json';
	const r = await fetch( '/api/' + path, { method: opt.body ? 'POST' : 'GET', headers: h, body: opt.body ? JSON.stringify( opt.body ) : undefined } );
	if ( opt.raw ) { if ( ! r.ok ) throw new Error( 'HTTP ' + r.status ); return r; }
	let j = null;
	try { j = await r.json(); } catch { j = null; }
	if ( ! r.ok ) { const e = new Error( ( j && j.error ) || 'HTTP ' + r.status ); e.status = r.status; throw e; }
	return j;

}

function stop( text ) { $( 'msgt' ).innerHTML = text; $( 'msg' ).style.display = 'grid'; }

// ---------- the map ----------
const cv = $( 'map' ), ctx = cv.getContext( '2d' );
const view = { E: ORIGIN_E, N: ORIGIN_N, mpp: 6, w: 1, h: 1, d: 1 };
const tiles = new Map();
let dirty = true;

function tile( layer, z, x, y ) {

	const key = layer + z + '/' + x + '/' + y;
	let t = tiles.get( key );
	if ( ! t ) {

		if ( tiles.size > 600 ) for ( const k of [ ...tiles.keys() ].slice( 0, 200 ) ) tiles.delete( k );
		t = { img: new Image(), ok: false };
		t.img.crossOrigin = 'anonymous';
		t.img.onload = () => { t.ok = true; dirty = true; };
		t.img.src = TMS + layer + '/' + z + '/' + x + '/' + y + ( layer === 'foto' ? '.jpg' : '.png' );
		tiles.set( key, t );

	}

	return t;

}

const toPx = ( x, z ) => [ ( x + ORIGIN_E - view.E ) / view.mpp + view.w / 2, ( view.N - ( ORIGIN_N - z ) ) / view.mpp + view.h / 2 ];
const toWorld = ( px, py ) => ( { x: view.E + ( px - view.w / 2 ) * view.mpp - ORIGIN_E, z: ORIGIN_N - ( view.N - ( py - view.h / 2 ) * view.mpp ) } );

function draw() {

	const d = Math.min( 2, devicePixelRatio || 1 ), W = cv.offsetWidth, H = cv.offsetHeight;
	if ( cv.width !== Math.round( W * d ) || cv.height !== Math.round( H * d ) ) { cv.width = Math.round( W * d ); cv.height = Math.round( H * d ); }
	view.w = W; view.h = H; view.d = d;
	ctx.setTransform( 1, 0, 0, 1, 0, 0 );
	ctx.fillStyle = '#3d4636'; ctx.fillRect( 0, 0, cv.width, cv.height );
	ctx.setTransform( d, 0, 0, d, 0, 0 );
	const z = Math.max( 5, Math.min( MAXZ, Math.ceil( Math.log2( RES0 / ( view.mpp / d ) ) - 0.25 ) ) ), tileM = RES0 / 2 ** z * 256, k = 1 / view.mpp;
	const RX = W / 2 * view.mpp, RY = H / 2 * view.mpp;
	const tx0 = Math.floor( ( view.E - RX - GRID_E ) / tileM ), tx1 = Math.floor( ( view.E + RX - GRID_E ) / tileM );
	const ty0 = Math.floor( ( view.N - RY - GRID_N ) / tileM ), ty1 = Math.floor( ( view.N + RY - GRID_N ) / tileM );
	for ( const layer of [ 'foto', 'hybriid' ] ) for ( let ty = ty0; ty <= ty1; ty ++ ) for ( let tx = tx0; tx <= tx1; tx ++ ) {

		const t = tile( layer, z, tx, ty );
		if ( ! t.ok ) continue;
		const e0 = GRID_E + tx * tileM, n1 = GRID_N + ( ty + 1 ) * tileM;
		ctx.drawImage( t.img, ( e0 - view.E ) * k + W / 2, ( view.N - n1 ) * k + H / 2, tileM * k + 0.5, tileM * k + 0.5 );

	}

	// the marks: a pin per fault, the chosen one bigger with the car's heading
	for ( const m of shown() ) {

		const [ px, py ] = toPx( m.x, m.z );
		if ( px < - 20 || py < - 20 || px > W + 20 || py > H + 20 ) continue;
		const r = m.id === sel ? 9 : 6;
		if ( m.id === sel && m.yaw != null ) {

			ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo( px, py );
			ctx.lineTo( px + Math.sin( m.yaw ) * 26, py + Math.cos( m.yaw ) * 26 ); ctx.stroke();

		}

		ctx.fillStyle = COL[ m.state ] || '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
		ctx.beginPath();
		if ( m.sev >= 3 ) ctx.rect( px - r, py - r, r * 2, r * 2 ); else ctx.arc( px, py, r, 0, Math.PI * 2 );
		ctx.fill(); ctx.stroke();

	}

	if ( adding && adding.x != null ) {

		const [ px, py ] = toPx( adding.x, adding.z );
		ctx.strokeStyle = '#f5b041'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc( px, py, 11, 0, Math.PI * 2 ); ctx.stroke();

	}

}

addEventListener( 'resize', () => { dirty = true; } );

// drag, wheel, pinch; a click picks the nearest mark (or places a new one in add mode)
{

	const pts = new Map();
	let moved = 0;
	cv.addEventListener( 'pointerdown', e => { cv.setPointerCapture( e.pointerId ); pts.set( e.pointerId, [ e.clientX, e.clientY ] ); moved = pts.size > 1 ? 99 : 0; } );
	cv.addEventListener( 'pointermove', e => {

		const p = pts.get( e.pointerId );
		if ( ! p ) return;
		if ( pts.size === 2 ) {

			const [ a, b ] = [ ...pts.values() ], d0 = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
			p[ 0 ] = e.clientX; p[ 1 ] = e.clientY;
			const d1 = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
			if ( d0 > 10 && d1 > 10 ) zoomAt( d0 / d1, ( a[ 0 ] + b[ 0 ] ) / 2, ( a[ 1 ] + b[ 1 ] ) / 2 );
			return;

		}

		const dx = e.clientX - p[ 0 ], dy = e.clientY - p[ 1 ];
		p[ 0 ] = e.clientX; p[ 1 ] = e.clientY;
		view.E -= dx * view.mpp; view.N += dy * view.mpp; moved += Math.abs( dx ) + Math.abs( dy ); dirty = true;

	} );
	const up = e => {

		if ( ! pts.delete( e.pointerId ) || e.type !== 'pointerup' || moved > 6 ) return;
		const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
		if ( adding ) { const w = toWorld( px, py ); adding.x = Math.round( w.x ); adding.z = Math.round( w.z ); $( 'f-where' ).textContent = `x ${adding.x}  z ${adding.z}`; dirty = true; return; }
		let best = null, bd = 18;
		for ( const m of shown() ) { const [ x, y ] = toPx( m.x, m.z ), d = Math.hypot( x - px, y - py ); if ( d < bd ) { bd = d; best = m; } }
		if ( best ) choose( best.id, false );

	};
	cv.addEventListener( 'pointerup', up );
	cv.addEventListener( 'pointercancel', up );
	cv.addEventListener( 'wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt( Math.exp( e.deltaY * 0.0015 ), e.clientX - r.left, e.clientY - r.top ); }, { passive: false } );

}

function zoomAt( f, px, py ) {

	const a = toWorld( px, py );
	view.mpp = Math.max( 0.12, Math.min( 40, view.mpp * f ) );
	const b = toWorld( px, py );
	view.E += a.x - b.x; view.N -= a.z - b.z; dirty = true;

}

function fit() {

	const list = shown();
	if ( ! list.length ) { view.E = ORIGIN_E; view.N = ORIGIN_N; view.mpp = 8; dirty = true; return; }
	let x0 = Infinity, x1 = - Infinity, z0 = Infinity, z1 = - Infinity;
	for ( const m of list ) { x0 = Math.min( x0, m.x ); x1 = Math.max( x1, m.x ); z0 = Math.min( z0, m.z ); z1 = Math.max( z1, m.z ); }
	view.E = ( x0 + x1 ) / 2 + ORIGIN_E; view.N = ORIGIN_N - ( z0 + z1 ) / 2;
	view.mpp = Math.max( 0.6, ( x1 - x0 ) / Math.max( 100, cv.offsetWidth ) * 1.4, ( z1 - z0 ) / Math.max( 100, cv.offsetHeight ) * 1.4 );
	dirty = true;

}

// ---------- the list ----------
let marks = [], sel = null, adding = null;
const fState = new Set( [ 'uus', 'parandamisel', 'parandatud' ] ), fKind = new Set( Object.keys( KINDS ) );
const shown = () => marks.filter( m => fState.has( m.state ) && fKind.has( m.kind ) );
const when = ms => new Date( ms ).toLocaleString( 'et-EE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' } );

function chips() {

	const n = s => marks.filter( m => m.state === s ).length;
	$( 'f-state' ).innerHTML = Object.entries( STATES ).map( ( [ k, v ] ) => `<button class="chip${fState.has( k ) ? ' on' : ''}" data-s="${k}">${v}<i>${n( k )}</i></button>` ).join( '' );
	$( 'f-kinds' ).innerHTML = Object.entries( KINDS ).map( ( [ k, v ] ) => `<button class="chip${fKind.has( k ) ? ' on' : ''}" data-k="${k}">${v}</button>` ).join( '' );
	for ( const b of $( 'f-state' ).children ) b.onclick = () => { fState.has( b.dataset.s ) ? fState.delete( b.dataset.s ) : fState.add( b.dataset.s ); render(); };
	for ( const b of $( 'f-kinds' ).children ) b.onclick = () => { fKind.has( b.dataset.k ) ? fKind.delete( b.dataset.k ) : fKind.add( b.dataset.k ); render(); };

}

function render() {

	chips();
	const list = shown();
	$( 'count' ).textContent = `${marks.filter( m => m.state === 'uus' ).length} uut · ${marks.length} kokku · näha ${list.length}`;
	$( 'list' ).innerHTML = list.map( m => `<div class="row${m.id === sel ? ' sel' : ''}" data-id="${m.id}"><span class="dot" style="background:${COL[ m.state ]}"></span>
		<div><b>${esc( KINDS[ m.kind ] || m.kind )}</b> <small>· ${SEV[ m.sev ] || ''}</small><p>${esc( m.note ) || '<i>kommentaarita</i>'}</p></div>
		<small>${when( m.at )}<br>${STATES[ m.state ]}</small></div>` ).join( '' ) || '<div class="row"><span></span><div class="sub">Siin pole midagi. Mängus vajuta B või pausimenüüs "Märgi kaardiviga".</div></div>';
	for ( const r of $( 'list' ).querySelectorAll( '.row[data-id]' ) ) r.onclick = () => choose( r.dataset.id, true );
	dirty = true;

}

async function choose( id, center ) {

	sel = id;
	const m = marks.find( q => q.id === id );
	if ( ! m ) return;
	if ( center ) { view.E = m.x + ORIGIN_E; view.N = ORIGIN_N - m.z; view.mpp = Math.min( view.mpp, 1.2 ); }
	render();
	const row = $( 'list' ).querySelector( `.row[data-id="${id}"]` );
	if ( row ) row.scrollIntoView( { block: 'nearest' } );
	const D = $( 'detail' );
	D.style.display = 'block';
	const go = `/?goto=${m.x},${m.z}${m.yaw != null ? ',' + m.yaw : ''}`;
	D.innerHTML = `${m.pic ? '<img id="d-pic" alt="">' : ''}
		<h2>${esc( KINDS[ m.kind ] || m.kind )} · ${SEV[ m.sev ] || ''}</h2>
		<div class="meta">${when( m.at )} · ${esc( m.user )} · x ${Math.round( m.x )} z ${Math.round( m.z )}${m.y != null ? ' y ' + m.y.toFixed( 1 ) : ''} · ${esc( m.id )}</div>
		<div class="note">${esc( m.note ) || '<i>kommentaarita</i>'}</div>
		<div class="btns">${Object.entries( STATES ).map( ( [ k, v ] ) => `<button class="btn${m.state === k ? ' cur' : ''}" data-st="${k}">${v}</button>` ).join( '' )}</div>
		<div class="btns"><a class="btn primary" href="${go}">Sõida sinna</a><button class="btn" id="d-edit">Muuda kommentaari</button></div>`;
	for ( const b of D.querySelectorAll( '[data-st]' ) ) b.onclick = () => setState( m, b.dataset.st );
	$( 'd-edit' ).onclick = () => { const n = prompt( 'Kommentaar', m.note || '' ); if ( n != null ) setState( m, m.state, n ); };
	if ( m.pic ) {

		try { const r = await api( 'dev/pic?id=' + encodeURIComponent( m.id ), { raw: true } ); const u = URL.createObjectURL( await r.blob() ); const img = $( 'd-pic' ); if ( img && sel === id ) img.src = u; } catch { /* no picture */ }

	}

}

async function setState( m, state, note ) {

	try {

		await api( 'dev/state', { body: note == null ? { id: m.id, state } : { id: m.id, state, note } } );
		m.state = state; if ( note != null ) m.note = note; m.upd = Date.now();
		choose( m.id, false );

	} catch ( e ) { alert( e.message ); }

}

// ---------- a mark placed on the map (no screenshot) ----------
let fk = 'muu', fs = 2;
function formChips() {

	$( 'f-kind' ).innerHTML = Object.entries( KINDS ).map( ( [ k, v ] ) => `<button class="chip${k === fk ? ' on' : ''}" data-k="${k}">${v}</button>` ).join( '' );
	$( 'f-sev' ).innerHTML = Object.entries( SEV ).map( ( [ k, v ] ) => `<button class="chip${+ k === fs ? ' on' : ''}" data-s="${k}">${v}</button>` ).join( '' );
	for ( const b of $( 'f-kind' ).children ) b.onclick = () => { fk = b.dataset.k; formChips(); };
	for ( const b of $( 'f-sev' ).children ) b.onclick = () => { fs = + b.dataset.s; formChips(); };

}

$( 'add' ).onclick = () => {

	adding = { x: null, z: null }; fk = 'muu'; fs = 2; formChips();
	$( 'f-note' ).value = ''; $( 'f-where' ).textContent = 'Klõpsa kaardil kohta';
	$( 'form' ).style.display = 'block'; cv.classList.add( 'add' );

};
const closeForm = () => { adding = null; $( 'form' ).style.display = 'none'; cv.classList.remove( 'add' ); dirty = true; };
$( 'f-x' ).onclick = closeForm;
$( 'f-save' ).onclick = async () => {

	if ( ! adding || adding.x == null ) { $( 'f-where' ).textContent = 'Klõpsa enne kaardil kohta'; return; }
	try {

		const j = await api( 'dev/mark', { body: { x: adding.x, z: adding.z, kind: fk, sev: fs, note: $( 'f-note' ).value.trim(), src: 'kaart' } } );
		closeForm();
		await load();
		choose( j.id, false );

	} catch ( e ) { alert( e.message ); }

};
$( 'fit' ).onclick = fit;

async function load() {

	const j = await api( 'dev/marks' );
	marks = j.marks || [];
	render();

}

( function frame() { if ( dirty ) { dirty = false; draw(); } requestAnimationFrame( frame ); } )();

( async () => {

	if ( ! token ) return stop( 'Logi enne <a href="/" style="color:#f5b041">mängus</a> sisse.' );
	try {

		await load();
		const id = new URLSearchParams( location.search ).get( 'id' );
		if ( id && marks.some( m => m.id === id ) ) choose( id, true ); else fit();

	} catch ( e ) {

		stop( e.status === 403 || e.status === 401 ? 'Sellel kontol pole siia ligipääsu.' : 'Ei saanud laadida: ' + esc( e.message ) );

	}

} )();
