// Robot 4 inside the game: street photos (Mapillary) against the game, run by itself in a browser tab.
// Opened as /?robot by a signed-in user named in the worker's ROBOT_USERS (main.js loads this file only then).
// It walks the targets of public/robot/targets.json (scripts/photo/targets.py), asks the worker for the photos that look
// at each one (/api/robot/mly, the Mapillary token stays in the worker), draws the game from each photo's spot, scores
// the pair and sends the result with a side by side picture to D1 (/api/robot/shot, /target). Nothing is kept here.
// The same steps as scripts/photo fetch.py, render.py and compare.py; keep the two in step.

import * as THREE from 'three';
import { fromLest, toLest } from './lest.js';

const PER = 3, WAIT = 8000, CAMH = 2.0, COLS = 64, ROWS = 48, PW = 400;
const sleep = ms => new Promise( r => setTimeout( r, ms ) );

function bearer() {

	try { const s = JSON.parse( localStorage.getItem( 'tsoit2.session' ) || 'null' ); return s && s.token ? 'Bearer ' + s.token : ''; } catch { return ''; }

}

async function api( path, o = {} ) {

	const h = { Authorization: bearer() };
	if ( o.body ) h[ 'Content-Type' ] = 'application/json';
	const r = await fetch( '/api/robot/' + path, { method: o.body ? 'POST' : 'GET', headers: h, body: o.body ? JSON.stringify( o.body ) : undefined } );
	if ( o.raw ) { if ( ! r.ok ) throw new Error( 'HTTP ' + r.status ); return r; }
	let j = null;
	try { j = await r.json(); } catch { j = null; }
	if ( ! r.ok ) throw new Error( ( j && j.error ) || 'HTTP ' + r.status );
	return j;

}

// ---------- photos that look at a target (fetch.py shots_for) ----------
function pitchOf( r ) {

	if ( ! r ) return 0;
	const a = Math.hypot( r[ 0 ], r[ 1 ], r[ 2 ] ) || 1e-9, k = r.map( v => v / a ), c = Math.cos( a ), s = Math.sin( a );
	const z = c + k[ 2 ] * k[ 2 ] * ( 1 - c );
	const p = Math.asin( Math.max( - 1, Math.min( 1, z ) ) ) * 180 / Math.PI;
	return Math.abs( p ) > 25 ? 0 : p;

}

async function shotsFor( t ) {

	const E = t.x + 542000, N = 6589000 - t.z, a = fromLest( E - 90, N - 90 ), b = fromLest( E + 90, N + 90 );
	const { data } = await api( 'mly?bbox=' + [ a.lon, a.lat, b.lon, b.lat ].map( v => v.toFixed( 7 ) ).join( ',' ) );
	const C = [];
	for ( const i of data ) {

		if ( i.is_pano || ! [ 'perspective', undefined ].includes( i.camera_type ) || ! i.thumb_1024_url ) continue;
		const g = i.computed_geometry, h = i.computed_compass_angle, cp = i.camera_parameters || [];
		if ( ! g || h == null || ! cp.length ) continue;
		const p = toLest( g.coordinates[ 1 ], g.coordinates[ 0 ] ), x = p.E - 542000, z = 6589000 - p.N;
		const dx = t.x - x, dz = t.z - z, d = Math.hypot( dx, dz );
		if ( d < 8 || d > 90 ) continue;
		const W = i.width || 4, H = i.height || 3;
		const hfov = 2 * Math.atan( W / Math.max( W, H ) / 2 / cp[ 0 ] ) * 180 / Math.PI;
		const brg = ( Math.atan2( dx, - dz ) * 180 / Math.PI + 360 ) % 360;
		const off = ( ( brg - h + 540 ) % 360 ) - 180;
		if ( Math.abs( off ) > hfov * 0.35 ) continue;
		C.push( { img: i.id, pitch: pitchOf( i.computed_rotation ), seq: i.sequence, x, z, h, f: cp[ 0 ], w: W, hgt: H, at: i.captured_at, d, off, url: i.thumb_1024_url } );

	}

	C.sort( ( p, q ) => q.at - p.at || Math.abs( p.off ) - Math.abs( q.off ) );
	const pick = [], bins = {}, seqs = new Set();
	for ( const c of C ) {

		const b = Math.floor( c.h / 45 );
		if ( ( bins[ b ] || 0 ) >= 2 || ( seqs.has( c.seq ) && pick.length < PER - 1 && C.length > PER ) ) continue;
		pick.push( c ); bins[ b ] = ( bins[ b ] || 0 ) + 1; seqs.add( c.seq );
		if ( pick.length >= PER ) break;

	}

	return pick;

}

// ---------- the game from the photo's spot (render.py) ----------
function chunksReady( g, E, N ) {

	const c = [ ...g.roads.chunks.values() ].filter( c => Math.abs( c.e0 + 125 - E ) < 260 && Math.abs( c.n0 + 125 - N ) < 260 );
	return c.length && c.every( c => c.group && c.shaped !== false );

}

async function goTo( g, x, z ) {

	const E = x + 542000, N = 6589000 - z;
	g.freeze = false; g.teleport( E, N ); g.loadBudget = 400;
	for ( let k = 0; k < 600 && ! chunksReady( g, E, N ); k ++ ) await sleep( 200 );
	await sleep( WAIT );
	for ( let k = 0; k < 60; k ++ ) { g.structures.update( x, z ); if ( g.structures.items.every( it => it.state !== 1 ) ) break; await sleep( 200 ); }

}

// a photo's GPS spot lies a few metres off the carriageway now and then (verge, embankment, under a deck beside the
// road). Street photos are taken from a car, so the camera goes to the nearest street cell, a metre off across the
// heading counting half as much as one along it (sideways error keeps the view, along it moves the picture), and asphalt
// (code 1) before paving or setts: the nearest street cell beside a highway is often its paved verge. 12 m at most.
function snap( g, s ) {

	const R = g.roads;
	if ( ! R || R.surface( s.x, s.z ) % 7 === 1 ) return { x: s.x, z: s.z, m: 0 };
	const h = s.h * Math.PI / 180, fx = Math.sin( h ), fz = - Math.cos( h );
	let best = null;
	for ( let r = 1; r <= 12; r ++ ) for ( let k = 0, n = Math.max( 8, Math.round( r * 6 ) ); k < n; k ++ ) {

		const a = k / n * Math.PI * 2, dx = Math.cos( a ) * r, dz = Math.sin( a ) * r;
		const along = Math.abs( dx * fx + dz * fz ), side = Math.abs( dx * fz - dz * fx ), c = R.surface( s.x + dx, s.z + dz ) % 7;
		const cost = along + side * 0.5 + ( c === 1 ? 0 : 6 );
		if ( c && ( ! best || cost < best.c ) ) best = { x: s.x + dx, z: s.z + dz, c: cost, m: r };

	}

	return best || { x: s.x, z: s.z, m: 0 };

}

// draws the game from the shot's spot into a 2D canvas (same task as the render: the drawing buffer is cleared after it)
function draw( g, s, W, H, top ) {

	g.freeze = true;
	const co = g.car && ( g.car.isObject3D ? g.car : g.car.group || g.car.root || g.car.mesh || g.car.body );
	if ( co && co.isObject3D ) co.visible = false;
	const P = new THREE.Vector3(), hid = [];
	for ( const o of g.scene.children ) {

		if ( o === g.camera || ! o.isObject3D || o.isLight || ! o.visible ) continue;
		o.getWorldPosition( P );
		if ( Math.hypot( P.x - s.x, P.z - s.z ) < 3 && o.children.length < 80 ) { o.visible = false; hid.push( o ); }

	}

	const w = g.world, y = ( top ? w.ground( s.x, s.z, 1e4 ) : w.ground( s.x, s.z, w.height( s.x, s.z ) + 2 ) ) + CAMH;
	const cam = new THREE.PerspectiveCamera( 2 * Math.atan( H / Math.max( W, H ) / 2 / s.f ) * 180 / Math.PI, W / H, 0.3, 3000 );
	cam.layers.mask = g.camera.layers.mask;
	const h = s.h * Math.PI / 180, p = s.pitch * Math.PI / 180;
	cam.position.set( s.x, y, s.z );
	cam.lookAt( s.x + Math.sin( h ) * Math.cos( p ) * 10, y + Math.sin( p ) * 10, s.z - Math.cos( h ) * Math.cos( p ) * 10 );
	cam.updateMatrixWorld();
	const R = g.renderer, old = new THREE.Vector2(), oldRatio = R.getPixelRatio();
	R.getSize( old ); R.setPixelRatio( 1 ); R.setSize( W, H, false );
	R.setRenderTarget( null ); R.render( g.scene, cam );
	const out = document.createElement( 'canvas' ); out.width = W; out.height = H;
	out.getContext( '2d' ).drawImage( R.domElement, 0, 0, W, H );
	R.setPixelRatio( oldRatio ); R.setSize( old.x, old.y, false );
	// what stands over the camera: a roof or slab within 25 m means the spot is inside or under something in the game
	const rc = new THREE.Raycaster( cam.position.clone(), new THREE.Vector3( 0, 1, 0 ), 0.5, 25 ), hits = [];
	rc.camera = cam;
	for ( const o of g.scene.children ) { if ( ! o.visible || o.isLight || o === g.camera ) continue; try { hits.push( ...rc.intersectObject( o, true ) ); } catch { /* skip */ } }
	hits.sort( ( a, b ) => a.distance - b.distance );
	const hit = hits.find( q => q.object.visible && q.object.isMesh && ! q.object.isInstancedMesh && q.object.layers.mask & 1 );
	let what = null;
	if ( hit ) { const n = []; for ( let o = hit.object; o && o !== g.scene; o = o.parent ) n.push( o.name || o.type ); what = n.reverse().slice( 0, 3 ).join( '/' ); }
	for ( const o of hid ) o.visible = true;
	if ( co && co.isObject3D ) co.visible = true;
	return { canvas: out, over: hit ? + hit.distance.toFixed( 2 ) : null, overWhat: what };

}

// ---------- scores (compare.py) ----------
function pixels( src ) {

	const c = document.createElement( 'canvas' ); c.width = COLS * 4; c.height = ROWS * 4;
	const x = c.getContext( '2d', { willReadFrequently: true } ); x.drawImage( src, 0, 0, c.width, c.height );
	return x.getImageData( 0, 0, c.width, c.height ).data;

}

function masks( d ) {

	const n = d.length / 4, sky = new Uint8Array( n ), green = new Uint8Array( n ), grey = new Uint8Array( n );
	let lum = 0, l2 = 0;
	for ( let i = 0; i < n; i ++ ) {

		const r = d[ 4 * i ] / 255, g = d[ 4 * i + 1 ] / 255, b = d[ 4 * i + 2 ] / 255, mx = Math.max( r, g, b ), mn = Math.min( r, g, b ), sat = ( mx - mn ) / ( mx + 1e-3 );
		sky[ i ] = ( b > r + 0.04 && b > 0.45 && mx > 0.5 ) || ( mx > 0.78 && sat < 0.12 ) ? 1 : 0;
		green[ i ] = g > r + 0.03 && g > b && sat > 0.15 ? 1 : 0;
		grey[ i ] = sat < 0.14 && mx > 0.18 && mx < 0.72 ? 1 : 0;
		const L = 0.299 * r + 0.587 * g + 0.114 * b; lum += L; l2 += L * L;

	}

	lum /= n;
	return { sky, green, grey, lum: lum * 255, std: Math.sqrt( Math.max( 0, l2 / n - lum * lum ) ) * 255 };

}

function skyline( sky ) {

	const w = COLS * 4, out = [];
	for ( let c = 0; c < COLS; c ++ ) {

		let k = 0;
		for ( ; k < ROWS; k ++ ) {

			let s = 0;
			for ( let yy = 0; yy < 4; yy ++ ) for ( let xx = 0; xx < 4; xx ++ ) s += sky[ ( k * 4 + yy ) * w + c * 4 + xx ];
			if ( s <= 8 ) break;

		}

		out.push( k / ROWS );

	}

	return out;

}

const lowMean = m => { let s = 0; const a = m.length / 2; for ( let i = a; i < m.length; i ++ ) s += m[ i ]; return s / ( m.length - a ); };

function score( A, B ) {

	const la = skyline( A.sky ), lb = skyline( B.sky );
	const sky = la.map( ( v, i ) => Math.abs( v - lb[ i ] ) ).sort( ( a, b ) => a - b ).slice( - Math.floor( COLS / 3 ) );
	const skyS = sky.reduce( ( a, b ) => a + b, 0 ) / sky.length;
	const grn = Math.abs( lowMean( A.green ) - lowMean( B.green ) ), gry = Math.abs( lowMean( A.grey ) - lowMean( B.grey ) );
	const r = v => Math.round( v * 1000 ) / 1000;
	return { sky: r( skyS ), green: r( grn ), grey: r( gry ), s: r( skyS + grn * 0.6 + gry * 0.4 ), la, lb };

}

// the side by side picture the review reads: photo left, game right, skylines (yellow photo, pink game), a title line
function pair( photo, game, t, s, sc ) {

	const H = Math.round( PW * s.hgt / s.w ), c = document.createElement( 'canvas' ); c.width = PW * 2 + 4; c.height = H + 18;
	const x = c.getContext( '2d' );
	x.fillStyle = '#141414'; x.fillRect( 0, 0, c.width, c.height );
	x.drawImage( photo, 0, 18, PW, H ); x.drawImage( game, PW + 4, 18, PW, H );
	for ( const [ line, col ] of [ [ sc.la, '#ffdc00' ], [ sc.lb, '#ff50c8' ] ] ) for ( const x0 of [ 0, PW + 4 ] ) {

		x.strokeStyle = col; x.lineWidth = 1.5; x.beginPath();
		line.forEach( ( v, i ) => { const px = x0 + ( i + 0.5 ) * PW / COLS, py = 18 + v * H; if ( i ) x.lineTo( px, py ); else x.moveTo( px, py ); } );
		x.stroke();

	}

	x.fillStyle = '#fff'; x.font = '12px sans-serif';
	x.fillText( `T${t.id} ${t.kind} ${t.why.slice( 0, 2 ).join( ', ' ).slice( 0, 50 )} | ${s.img} | ${s.d.toFixed( 0 )} m | ${new Date( s.at ).toISOString().slice( 0, 10 )} | ${sc.s}${sc.over != null ? ' | UNDER ' + sc.overWhat + ' ' + sc.over + ' m' : ''}`, 4, 13 );
	return c.toDataURL( 'image/jpeg', 0.72 );

}

async function photoOf( url ) {

	const r = await api( 'img?u=' + encodeURIComponent( url ), { raw: true } );
	return createImageBitmap( await r.blob() );

}

// ---------- the panel and the loop ----------
function panel() {

	const d = document.createElement( 'div' );
	d.style.cssText = 'position:fixed;left:1rem;top:1rem;z-index:99999;background:var(--ui-surface,#1b1d22);color:#fff;font:13px/1.45 system-ui,sans-serif;padding:.8rem 1rem;border-radius:8px;max-width:28rem;white-space:pre-line';
	document.body.append( d );
	return d;

}

export async function startRobot( g ) {

	const box = panel(), say = s => { box.textContent = 'Robot 4 · tänavafotod\n' + s; };
	if ( ! bearer() ) { say( 'Logi mängu sisse (konto), siis ava /?robot uuesti.' ); return; }
	say( 'Ootan kaarti…' );
	for ( let i = 0; i < 300 && ! ( g.world && g.world.ready && ! g.spawning ); i ++ ) { g.loadBudget = 400; await sleep( 1000 ); }
	for ( let i = 0; i < 120 && ( g.inMenu || g.spawning ); i ++ ) { g.startGame(); await sleep( 1000 ); }
	let T, st;
	try { T = await ( await fetch( 'robot/targets.json' ) ).json(); st = await api( 'state' ); } catch ( e ) { say( 'Ei saanud alustada: ' + e.message ); return; }
	const done = new Set( st.done );
	let todo = T.filter( t => ! done.has( t.id ) ), n = 0, shots = 0, worst = 0, fails = 0;
	// heaviest first, as targets.py ranks them
	todo.sort( ( a, b ) => b.w - a.w );
	while ( todo.length ) {

		const t = todo.shift();
		say( `Siht ${t.id} (${t.kind}) · ${done.size + n} / ${T.length} tehtud\nSel korral: ${n} sihti, ${shots} fotot, halvim skoor ${worst}` );
		let S = [];
		try { S = await shotsFor( t ); fails = 0; } catch ( e ) {

			// a lasting error (no token, not allowed) stops nothing: the panel says it and the robot tries again in a minute;
			// one target that keeps failing is left for the next run after three tries
			say( 'Mapillary viga: ' + e.message + '\nProovin minuti pärast uuesti.' );
			if ( ++ fails < 3 || /MAPILLARY_TOKEN|ROBOT_USERS/.test( e.message ) ) todo.unshift( t ); else fails = 0;
			await sleep( 60000 ); continue;

		}
		let tw = null, sent = 0;
		if ( S.length ) await goTo( g, S[ 0 ].x, S[ 0 ].z );
		for ( const s of S ) {

			try {

				const ph = await photoOf( s.url ), A = masks( pixels( ph ) );
				if ( A.lum < 70 ) continue; // night and dusk say nothing about the layout
				if ( Math.hypot( s.x - S[ 0 ].x, s.z - S[ 0 ].z ) > 120 ) await goTo( g, s.x, s.z );
				const W = 1024, H = Math.round( 1024 * s.hgt / s.w ), sn = snap( g, s ), sv = { ...s, x: sn.x, z: sn.z };
				const tag = sn.m ? ' +' + sn.m + 'm' : '';
				let r = draw( g, sv, W, H, false ), B = masks( pixels( r.canvas ) );
				if ( B.std < 4 ) { await sleep( 4000 ); r = draw( g, sv, W, H, false ); B = masks( pixels( r.canvas ) ); }
				if ( B.std < 4 ) continue; // the map did not draw
				let sc = { ...score( A, B ), lvl: 'ground' + tag, over: r.over, overWhat: r.overWhat }, pic = r.canvas;
				// a slab over the camera may mean the photo was taken on that deck: try its top and keep the closer picture
				if ( r.over != null && r.over < 12 ) {

					const r2 = draw( g, sv, W, H, true ), B2 = masks( pixels( r2.canvas ) ), s2 = score( A, B2 );
					if ( B2.std >= 4 && s2.s < sc.s ) { sc = { ...s2, lvl: 'top' + tag, over: r2.over, overWhat: r2.overWhat }; pic = r2.canvas; }

				}

				// the photo's spot is under a roof in the game (a building over a pavement or street): worth a look whatever the picture says
				if ( sc.over != null && sc.over < 15 && ! String( sc.overWhat || '' ).includes( 'roads' ) ) sc.s = Math.round( ( sc.s + 0.5 ) * 1000 ) / 1000;
				await api( 'shot', { body: { img: String( s.img ), target: t.id, x: s.x, z: s.z, h: s.h, d: s.d, taken: s.at, score: sc.s, sky: sc.sky, green: sc.green, grey: sc.grey, lvl: sc.lvl, over: sc.over, overWhat: sc.overWhat, pic: pair( ph, pic, t, s, sc ) } } );
				tw = Math.max( tw ?? 0, sc.s ); sent ++; shots ++; worst = Math.max( worst, sc.s );

			} catch ( e ) { console.warn( 'robot shot', s.img, e ); }

		}

		try { await api( 'target', { body: { id: t.id, x: t.x, z: t.z, kind: t.kind, why: t.why.join( '; ' ).slice( 0, 390 ), shots: sent, worst: tw } } ); } catch ( e ) { say( 'Saatmine ebaõnnestus: ' + e.message ); await sleep( 30000 ); }
		n ++;

	}

	say( `Kõik ${T.length} sihti tehtud. Sel korral ${n} sihti, ${shots} fotot.` );

}
