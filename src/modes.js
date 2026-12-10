import * as THREE from 'three';
import { ORIGIN_E, ORIGIN_N } from './world.js';
import { t } from './i18n.js';
import { DriftScore } from './driftscore.js';
import { makeLogoToken, logoTime } from './logo.js';
import { STATIONS, CHAIN_TOTAL, stationAt, nearestStation } from './fuel-stations.js';
import { inZone } from './poi.js';
import { Beacons } from './beacons.js';

// The drift challenge (Martin, 6 Dec 2026): stop inside a drift area (or start it from the menu), 3-2-1, then four minutes to
// score as much as you can inside the area. Only combos banked inside count; leaving the area loses the running combo and
// after DRIFT_AWAY seconds outside the session ends with what it has.
export const DRIFT_SECS = 240;
const DRIFT_AWAY = 20, DRIFT_STILL = 1;

// The tank: a full one lasts about 35 km of free roam (more when you lift, less flat out). Races never burn fuel.
// Low at 15 %: a hint to the nearest station. Empty: the car creeps on its reserve at 30 km/h (main.js readInput), it never stops dead.
const TANK_M = 38000, TANK_LOW = 0.15;
const tr = t;

// Game modes on top of free roam. Every mode is there from the first second; everything you do earns XP (src/xp.js,
// this.xp.award( kind, n )).
//   circuit  - city loops with gates, lap times, a ghost car: your best lap or the leaderboard's best (rival)
//   sprint   - from A to B by any route
//   drift    - four minutes of drifting inside one drift area for the highest score (startDrift)
//   always on while driving: speed cameras (top speed past each), the drift combo,
//   viewpoints (stop there for a look around) and hidden TLN tokens
// Data: public/city/game.json (built by scripts/prepare-extra.mjs from the street network).

export const fmtTime = t => {

	if ( ! isFinite( t ) ) return '-:--.-';
	const m = Math.floor( t / 60 ), s = t - m * 60;
	return m + ':' + ( s < 10 ? '0' : '' ) + s.toFixed( 1 );

};

const b64 = {
	enc( f32 ) { const u = new Uint8Array( f32.buffer, f32.byteOffset, f32.byteLength ); let s = ''; for ( let i = 0; i < u.length; i += 0x8000 ) s += String.fromCharCode.apply( null, u.subarray( i, i + 0x8000 ) ); return btoa( s ); },
	dec( str ) { const s = atob( str ), u = new Uint8Array( s.length ); for ( let i = 0; i < s.length; i ++ ) u[ i ] = s.charCodeAt( i ); return new Float32Array( u.buffer ); },
};

const AMBER = 0xf4c27a, RED = 0xe0442e, CYAN = 0x6fd6ff;

export class Game {

	constructor( o ) {

		Object.assign( this, o ); // scene, world, roads, vehicle, store, toast, audio, el, goTo, mini, big
		this.data = null;
		this.run = null; // active circuit or sprint
		this.hold = false; // car held on the line during the countdown
		this.cine = null; // viewpoint camera: { t, x, z, lx, lz, name }
		this.group = new THREE.Group();
		this.scene.add( this.group );
		this.t = 0;
		this.combo = new DriftScore();
		this._v = [ new THREE.Vector3(), new THREE.Vector3() ]; this.wallT = 0; this.wallNear = null;
		// the TLN tokens and the viewpoints found (new lists in Dec 2026, so new keys); a signed-in player's lists also live on the server
		this.found = { tokens: new Set( this.store.get( 'tokens2', [] ) ), views: new Set( this.store.get( 'views3', [] ) ), fuel: new Set( this.store.get( 'fuel1', [] ) ) };
		this.fuelT = 0; this.fuelAt = null; this.fuelDone = null; this.fuelCool = {};
		{ const k = this.store.get( 'tank', 1 ); this.tank = Number.isFinite( k ) ? Math.max( 0, Math.min( 1, k ) ) : 1; }
		this.empty = this.tank <= 0; this.gas = 0; this.tankSaved = this.tank; this.tankWarn = this.tank <= TANK_LOW;
		this.camBest = this.store.get( 'cams', {} );
		// best score of a four-minute drift session per area (new areas and a new mode on 6 Dec 2026, so a new key)
		this.dzBest = this.store.get( 'dz1', {} );
		this.dzStill = 0; this.dzArmed = true;
		// jumps: personal records for the longest jump, the most airtime and the highest one, each with the car
		this.jumpBest = this.store.get( 'jumps', {} ); // { dist: { v, car }, air: { v, car }, h: { v, car } }
		// the biggest drift combo anywhere: { v, car }
		this.driftBest = this.store.get( 'drift', null );
		// the Nõmme ski jump (src/skijump.js): the longest jump measured along its hill { v, car }; its pillar is armed again
		// once the car has left it
		this.sjBest = this.store.get( 'sj1', null );
		this.sjArmed = true; this.sjStill = 0; this.skijump = null;
		// the Harku stuntpark (src/stuntpark.js): every jump's own record, the longest flight off its lip { id: { v, car } }
		this.hpBest = this.store.get( 'hp1', {} ); this.stunt = null;
		this.jump = { air: false };
		this.camCool = new Map();
		this.near = { tokens: new Map(), views: new Map(), cams: new Map() };
		this.scanT = 0;
		this.zone = null; // the drift area the car is in

		// ---- shared 3D pieces ----
		const glow = c => new THREE.MeshBasicMaterial( { color: c, transparent: true, opacity: 0.85, depthWrite: false, fog: false } );
		this.mats = { gate: glow( AMBER ), gate2: glow( 0xffffff ), finish: glow( RED ), ghost: new THREE.MeshBasicMaterial( { color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false } ) };
		this.mats.gate2.opacity = 0.3;
		const arch = mat => {

			const g = new THREE.Group();
			for ( const s of [ - 1, 1 ] ) { const p = new THREE.Mesh( new THREE.BoxGeometry( 0.35, 6, 0.35 ), mat ); p.position.set( s * 0.5, 3, 0 ); p.userData.side = s; g.add( p ); }
			const bar = new THREE.Mesh( new THREE.BoxGeometry( 1, 0.5, 0.35 ), mat ); bar.position.y = 6; bar.userData.bar = 1; g.add( bar );
			g.userData.sh = 1; g.traverse( m => { m.userData.sh = 1; m.renderOrder = 9; } );
			g.visible = false;
			this.group.add( g );
			return g;

		};

		this.gateA = arch( this.mats.gate ); this.gateB = arch( this.mats.gate2 ); this.gateF = arch( this.mats.finish );
		// the ghost car: a see-through copy of the car that set the time (makeGhost( carId ) from main.js), a box until it is in
		this.ghostBox = new THREE.Mesh( new THREE.BoxGeometry( 1.7, 1.15, 4.3 ), this.mats.ghost );
		this.ghostBox.userData.sh = 1; this.ghostBox.renderOrder = 9;
		this.ghost = new THREE.Group(); this.ghost.visible = false; this.ghost.add( this.ghostBox ); this.ghostCar = null;
		this.group.add( this.ghost );
		this._q = [ new THREE.Quaternion(), new THREE.Quaternion() ];
		// who the ghost is: 'rival' (the player just above you on the board), 'top' (the board's best, when it beats yours),
		// 'own' (your best), 'off'; ghostPick { track, u } races one player picked off the board (that board only)
		if ( ! this.store.get( 'rivalv', 0 ) ) { this.store.set( 'rival', 'rival' ); this.store.set( 'rivalv', 1 ); } // the rival became the default once (10 Dec 2026)
		this.rivalMode = this.store.get( 'rival', 'rival' );
		this.ghostPick = null;
		// the name over the ghost (a canvas sprite, drawn again when the ghost changes)
		{

			const cv = document.createElement( 'canvas' ); cv.width = 512; cv.height = 96;
			this.tagTex = new THREE.CanvasTexture( cv ); this.tagTex.colorSpace = THREE.SRGBColorSpace;
			this.tag = new THREE.Sprite( new THREE.SpriteMaterial( { map: this.tagTex, transparent: true, depthWrite: false, depthTest: false, fog: false } ) );
			this.tag.scale.set( 4.2, 0.79, 1 ); this.tag.position.y = 2.4; this.tag.renderOrder = 10; this.tag.userData.sh = 1;
			this.ghost.add( this.tag ); this.tagText = '';

		}
		this.odo = 0;
		// floating arrows above the junctions of a circuit: which way the route turns (the same amber as the gates)
		const sh = new THREE.Shape();
		for ( const [ i, [ x, y ] ] of [ [ 2.1, 0 ], [ 0.5, 1.5 ], [ 0.5, 0.6 ], [ - 1.9, 0.6 ], [ - 1.9, - 0.6 ], [ 0.5, - 0.6 ], [ 0.5, - 1.5 ] ].entries() ) i ? sh.lineTo( x, y ) : sh.moveTo( x, y );
		const arrowGeo = new THREE.ShapeGeometry( sh );
		this.mats.arrow = new THREE.MeshBasicMaterial( { color: AMBER, transparent: true, opacity: 0.92, depthWrite: false, fog: false, side: THREE.DoubleSide } );
		this.arrows = [ 0, 1, 2 ].map( () => { const m = new THREE.Mesh( arrowGeo, this.mats.arrow ); m.userData.sh = 1; m.renderOrder = 9; m.visible = false; this.group.add( m ); return m; } );
		this.beacons = null; // the light pillars (src/beacons.js), built by setupPoi()


	}

	async load() {

		try { this.data = await ( await fetch( './city/game.json' ) ).json(); } catch { this.data = { tracks: [], sprints: [], cams: [], zones: [], views: [], tokens: [] }; }
		this.refreshZones();
		return this.data;

	}

	// The light pillars (src/beacons.js): every viewpoint, every event start and the career's goal, each kind in its own colour
	// (src/kinds.js) with a label. Built once when the game data is in (after applyPoi).
	setupPoi() {

		if ( ! this.beacons ) this.beacons = new Beacons( this );
		this.beacons.build();

	}

	// The career's goal (career.js): G = { kind, x, z, label, sub, step, name } or null
	goalPillar( G ) { if ( this.beacons ) this.beacons.setGoal( G ); }

	paintViews() { if ( this.beacons ) this.beacons.paintViews(); }

	// what a signed-in player has found on the server joins what this device has found (both lists only ever grow)
	mergeFound( views, tokens, fuel ) {

		let n = 0;
		for ( const i of views || [] ) if ( Number.isInteger( i ) && ! this.found.views.has( i ) ) { this.found.views.add( i ); n ++; }
		for ( const i of tokens || [] ) if ( Number.isInteger( i ) && ! this.found.tokens.has( i ) ) { this.found.tokens.add( i ); n ++; }
		for ( const i of fuel || [] ) if ( Number.isInteger( i ) && ! this.found.fuel.has( i ) ) { this.found.fuel.add( i ); n ++; }
		if ( ! n ) return;
		this.store.set( 'views3', [ ...this.found.views ] ); this.store.set( 'tokens2', [ ...this.found.tokens ] ); this.store.set( 'fuel1', [ ...this.found.fuel ] );
		this.paintViews();
		// holograms already standing on the road for a token that was found on another device
		for ( const [ i, m ] of this.near.tokens ) if ( this.found.tokens.has( i ) ) { this.group.remove( m ); this.near.tokens.delete( i ); }

	}

	refreshZones() {

		// the maps draw the areas in E / N: { rings, name, E, N }
		// (the map's own game.json still lists the old round zones until applyPoi replaces them: those are skipped)
		const Z = this.data.zones.filter( z => z.rings ).map( z => ( { name: z.name, E: z.c[ 0 ] + ORIGIN_E, N: - z.c[ 1 ] + ORIGIN_N, r: z.r, rings: z.rings.map( R => { const o = []; for ( let i = 0; i < R.length; i += 2 ) o.push( R[ i ] + ORIGIN_E, - R[ i + 1 ] + ORIGIN_N ); return o; } ) } ) );
		for ( const m of [ this.mini, this.big ] ) if ( m ) m.zones = Z;

	}

	// a circuit the other way round. The build routes it on its own (T.r) so it keeps to the traffic rules: the other
	// carriageway, its own legal turns. Old data without it: the same points in reverse order.
	reverseOf( T ) {

		if ( T.rev ) return T.rev;
		if ( T.r ) { T.rev = { ...T, id: T.id + '.r', pts: T.r.pts, gates: T.r.gates, gws: T.r.gws, len: T.r.len, r: null, rev: null, turns: null, cum: null, isRev: true }; return T.rev; }
		const P = T.pts, n = P.length / 3, Q = new Array( P.length );
		for ( let k = 0; k < n; k ++ ) { const s = ( n - k ) % n; Q[ k * 3 ] = P[ s * 3 ]; Q[ k * 3 + 1 ] = P[ s * 3 + 1 ]; Q[ k * 3 + 2 ] = P[ s * 3 + 2 ]; }
		const gates = T.gates.map( g => ( n - g ) % n ).sort( ( a, b ) => a - b );
		T.rev = { ...T, id: T.id + '.r', pts: Q, gates, rev: null, turns: null, cum: null, isRev: true };
		return T.rev;

	}

	setRivalMode( m ) { this.rivalMode = m; this.ghostPick = null; this.store.set( 'rival', m ); }

	// race one player's ghost on one board (picked off the board in the event's panel, or from a challenge link)
	pickGhostOf( track, u ) { this.ghostPick = u ? { track, u } : null; }

	// the name tag over the ghost: who and their time
	ghostTag( text ) {

		if ( this.tagText === text ) return;
		this.tagText = text;
		const cv = this.tagTex.image, x = cv.getContext( '2d' );
		x.clearRect( 0, 0, cv.width, cv.height );
		if ( text ) {

			x.font = '600 44px "Barlow Condensed", "Arial Narrow", sans-serif';
			const w = Math.min( cv.width - 8, x.measureText( text ).width + 40 );
			x.fillStyle = 'rgba(12,14,18,0.72)'; x.beginPath(); x.roundRect( ( cv.width - w ) / 2, 14, w, 68, 12 ); x.fill();
			x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( text, cv.width / 2, 49, cv.width - 48 );

		}

		this.tagTex.needsUpdate = true;

	}

	// the ghost wears the car that set the time, in its colour
	ghostAs( carId, paint ) {

		const key = carId + '|' + ( paint === undefined || paint === null ? '' : paint );
		if ( this.ghostCarId === key ) return;
		this.ghostCarId = key;
		if ( this.ghostCar ) { this.ghost.remove( this.ghostCar ); this.ghostCar = null; }
		const m = carId && this.makeGhost ? this.makeGhost( carId, paint ) : null;
		this.ghostBox.visible = ! m;
		if ( m ) { this.ghostCar = m; this.ghost.add( m ); }

	}

	// the ghost for a run (one at a time, Martin 10 Dec 2026): your own recording, then the player picked off the board,
	// the player just above you or the board's best (those two only when faster than you)
	async pickGhost( r, id ) {

		let own = null;
		try { const g = this.store.get( 'ghost.' + id, null ); if ( g ) own = b64.dec( g ); } catch { own = null; }
		const pick = this.ghostPick && this.ghostPick.track === id ? this.ghostPick : null;
		r.ghost = this.rivalMode === 'off' && ! pick ? null : own; r.rival = null; r.gi = 0; r.gd = null;
		this.ghostAs( r.ghost ? ( r.best && r.best.car ) || this.vehicle.spec.id : null, r.ghost ? this.paintOf && this.paintOf( ( r.best && r.best.car ) || this.vehicle.spec.id ) : null );
		this.ghostTag( r.ghost && r.best ? tr( 'Sinu parim' ) + ' · ' + fmtTime( r.best.t ) : '' );
		if ( ! this.fetchRival || ( ! pick && ( this.rivalMode === 'off' || this.rivalMode === 'own' ) ) ) return;
		const R = await this.fetchRival( id, pick ? { u: pick.u } : this.rivalMode === 'rival' ? { rival: true } : undefined );
		if ( this.run !== r || ! R || ! R.data ) return;
		const t = R.ms / 1000;
		if ( ! pick && r.best && r.best.t <= t ) return; // you are faster: your own ghost stays
		try { r.ghost = b64.dec( R.data ); } catch { return; }
		r.rival = { name: R.username, t, car: R.car }; r.gi = 0; r.gd = null;
		this.ghostAs( R.car, R.paint );
		this.ghostTag( R.username + ' · ' + fmtTime( t ) );
		this.panel();

	}

	// a new personal best: keep the recording here and send it up (the server keeps it when it is the player's best)
	saveGhost( id, rec, t, car ) {

		// (it goes up with the time itself: onTime, the server keeps it when it is the player's best on the board)
		try { const f = new Float32Array( rec ); this.store.set( 'ghost.' + id, b64.enc( f ) ); return f; } catch { return null; }

	}

	// how far ahead (+) or behind (-) the ghost is: the time it passed the recorded point nearest the car (searched a little
	// back and ahead of the last match, so a lap that crosses itself does not jump), against the run's clock
	ghostGap( r ) {

		const G0 = r.ghost, cnt = G0.length / 7, p = this.vehicle.pos;
		let best = Infinity, bi = r.gi || 0;
		for ( let j = Math.max( 0, ( r.gi || 0 ) - 10 ); j < Math.min( cnt, ( r.gi || 0 ) + 80 ); j ++ ) {

			const d = ( G0[ j * 7 ] - p.x ) ** 2 + ( G0[ j * 7 + 2 ] - p.z ) ** 2;
			if ( d < best ) { best = d; bi = j; }

		}

		r.gi = bi;
		r.gd = best < 25 * 25 ? r.t - bi * 0.1 : null;

	}

	// place the ghost at run time t (recording: x, y, z, quaternion every 0.1 s)
	showGhost( r ) {

		const G0 = r.ghost, k = r.t / 0.1, i = Math.floor( k ), cnt = G0.length / 7;
		if ( r.state === 'run' ) this.ghostGap( r );
		if ( r.state !== 'run' || i + 1 >= cnt ) { this.ghost.visible = false; return; }
		const a = i * 7, b = a + 7, f = k - i, [ qa, qb ] = this._q;
		this.ghost.position.set( G0[ a ] + ( G0[ b ] - G0[ a ] ) * f, G0[ a + 1 ] + ( G0[ b + 1 ] - G0[ a + 1 ] ) * f, G0[ a + 2 ] + ( G0[ b + 2 ] - G0[ a + 2 ] ) * f );
		qa.set( G0[ a + 3 ], G0[ a + 4 ], G0[ a + 5 ], G0[ a + 6 ] ); qb.set( G0[ b + 3 ], G0[ b + 4 ], G0[ b + 5 ], G0[ b + 6 ] );
		this.ghost.quaternion.slerpQuaternions( qa, qb, f );
		const d = this.ghost.position.distanceTo( this.vehicle.pos );
		this.ghost.visible = d > 4;
		this.tag.visible = !! this.tagText && d > 9 && d < 450;

	}

	// ---------- records ----------
	best( id ) { return this.store.get( 'best.' + id, null ); }

	progress() {

		const d = this.data || { tokens: [], views: [], cams: [], zones: [] };
		return { fuel: STATIONS.filter( s => this.found.fuel.has( s.k ) ).length, fuelAll: STATIONS.length, tokens: this.found.tokens.size, tokensAll: d.tokens.length, views: this.found.views.size, viewsAll: d.views.length, cams: Object.keys( this.camBest ).length, camsAll: d.cams.length, zones: d.zones.filter( z => this.dzBest[ z.id ] ).length, zonesAll: d.zones.length };

	}

	// ---------- start / stop ----------
		startCircuit( i, reverse = false ) {

		let T = this.data.tracks[ i ];
		if ( ! T ) return;
		if ( reverse ) T = this.reverseOf( T );
		const P = T.pts, n = P.length / 3;
		// T.gws (scripts/tracks/linnaring.py): a gate with a width of its own stands ON a U-turn and is only as wide as the turn,
		// so the turn cannot be cut across the median
		const gates = T.gates.map( ( k, i ) => { const a = Math.max( 0, k - 1 ), b = Math.min( n - 1, k + 1 ); return { x: P[ k * 3 ], z: P[ k * 3 + 1 ], y: P[ k * 3 + 2 ], yaw: Math.atan2( P[ b * 3 ] - P[ a * 3 ], P[ b * 3 + 1 ] - P[ a * 3 + 1 ] ), w: ( T.gws && T.gws[ i ] ) || 0 }; } );
		const b = this.best( T.id );
		if ( T.gym && this.onGymStart ) this.onGymStart();
		this.run = { type: 'circuit', idx: i, rev: reverse, T, gates, next: 1, lap: 0, t: 0, total: 0, laps: [], splits: [], best: b, pb0: b ? b.t : null, ghost: null, rival: null, rec: [], recT: 0, state: 'spawn', count: 0, side: null, last: 0, turns: this.turnsOf( T ), prog: 0 };
		this.onRun && this.onRun();
		this.pickGhost( this.run, T.id );
		// start a little before the line
		const g0 = gates[ 0 ];
		this.goTo( g0.x - Math.sin( g0.yaw ) * 14, g0.z - Math.cos( g0.yaw ) * 14, g0.yaw );
		this.setRoute( P );
		this.hold = true;
		this.panel();

	}

	startSprint( i ) {

		const S = this.data.sprints[ i ];
		if ( ! S ) return;
		const id = S.id || 'sprint.' + i;
		this.run = { type: 'sprint', S, t: 0, best: this.best( id ), id, state: 'spawn', count: 0, ghost: null, rival: null, rec: [], recT: 0 };
		this.onRun && this.onRun();
		this.pickGhost( this.run, id );
		// start along the street (a[3]), else towards the finish
		this.goTo( S.a[ 0 ], S.a[ 1 ], S.a[ 3 ] !== undefined ? S.a[ 3 ] : Math.atan2( S.b[ 0 ] - S.a[ 0 ], S.b[ 1 ] - S.a[ 1 ] ) );
		this.setRoute( null, [ S.b ] );
		this.hold = true;
		this.panel();

	}

	// the drift challenge in area i. here = started by stopping in the area: the car stays where it is; otherwise it is put
	// on the area's start (a road or a car park aisle inside it)
	startDrift( i, here = false ) {

		const Z = this.data.zones[ i ];
		if ( ! Z ) return;
		this.stop();
		this.combo.reset();
		this.run = { type: 'drift', idx: i, Z, id: 'zone.dz.' + Z.id, t: 0, dur: DRIFT_SECS, score: 0, combos: 0, top: 0, out: 0, best: this.dzBest[ Z.id ] || 0, state: 'spawn', count: 0 };
		this.onRun && this.onRun();
		if ( ! here ) this.goTo( Z.start[ 0 ], Z.start[ 1 ], Z.start[ 2 ], !! Z.stunt ); // (the stunt park's start is on the quarry floor: no search for asphalt)
		this.setRoute( null );
		this.hold = true;
		this.dzArmed = false;
		this.panel();

	}

	// the session is over (time, too long outside the area, or ended from the pause menu): the running combo is banked when the
	// car is in the area, the record kept, the results screen opened by main.js (onFinish)
	endDrift( why = 'time' ) {

		const r = this.run;
		if ( ! r || r.type !== 'drift' || r.state === 'done' ) return null;
		const C = this.combo;
		if ( C.on && this.zone === r.Z && C.score >= 50 ) { const s = Math.round( C.score ); r.score += s; r.combos ++; r.top = Math.max( r.top, s ); this.xp && this.xp.award( 'drift', s ); }
		C.reset();
		r.state = 'done'; r.score = Math.round( r.score );
		const prev = this.dzBest[ r.Z.id ] || 0, isBest = r.score > prev;
		if ( isBest ) { this.dzBest[ r.Z.id ] = r.score; this.store.set( 'dz1', this.dzBest ); this.onScore && this.onScore( r.id, r.score, this.vehicle.spec.id ); if ( prev ) this.xp && this.xp.award( 'record', 1, 'Drifti rekord' ); }
		const o = { kind: 'drift', id: r.id, idx: r.idx, name: r.Z.name, score: r.score, prev, isBest, combos: r.combos, top: r.top, why, t: Math.min( r.t, r.dur ) };
		this.pop( why === 'away' ? t( 'DRIFTIVÄLJAKULT LAHKUSID' ) : t( 'AEG LÄBI' ), isBest ? 'good' : '', 3, `${Math.round( r.score ).toLocaleString( 'et-EE' )} ${t( 'punkti' )}${isBest && prev ? ' · ' + t( 'UUS REKORD' ) : ''}` );
		this.onFinish && this.onFinish( o );
		setTimeout( () => { if ( this.run === r ) this.stop(); }, 1600 );
		return o;

	}

	driftRun( r, dt ) {

		if ( r.state === 'done' ) return;
		const inside = this.zone === r.Z;
		if ( r.state === 'run' || ! this.hold ) {

			r.out = inside ? 0 : r.out + dt;
			if ( r.out > DRIFT_AWAY ) { this.endDrift( 'away' ); return; }
			if ( r.t >= r.dur ) this.endDrift( 'time' );

		}

	}

	// ---------- the Nõmme ski jump (src/skijump.js) ----------
	// The car is put on the start deck under the hut's roof, held through 3-2-1 (the start light red), then down the inrun:
	// the jump is measured along the hill from the take-off edge to where the car comes down, to half a metre (jumps()).
	startSkiJump() {

		const S = this.skijump;
		if ( ! S ) return;
		this.stop();
		this.run = { type: 'skijump', name: t( 'Nõmme suusahüppemägi' ), t: 0, state: 'spawn', count: 0, best: this.sjBest, still: 0 };
		this.onRun && this.onRun();
		const st = S.start();
		this.goTo( st.x, st.z, st.yaw, true );
		this.setRoute( null );
		this.hold = true;
		this.sjArmed = false;
		this.panel();

	}

	skiRun( r, dt ) {

		if ( r.state !== 'run' || r.done ) return;
		const v = this.vehicle, kmh = v.vel.length() * 3.6;
		// stopped on the inrun or the hill without a jump, or long after it: the run is over
		r.still = kmh < 2 && ! this.jump.air ? r.still + dt : 0;
		if ( r.still > 4 || r.t > 45 ) this.skiEnd( r );

	}

	skiEnd( r ) {

		if ( r.done ) return;
		r.done = true; r.state = 'done';
		setTimeout( () => { if ( this.run === r ) this.stop(); }, 2600 );

	}

	// a jump off the table came down on its wheels (ok) or not
	skiResult( d, ok ) {

		const S = this.skijump, v = this.vehicle, r = this.run && this.run.type === 'skijump' ? this.run : null;
		const fmt = n => n.toFixed( 1 ) + ' m';
		if ( ! ok ) {

			this.pop( t( 'KUKKUSID' ), 'bad', 3, `${fmt( d )} · ${t( 'hüpe ei loe, maandu ratastele' )}` );
			if ( r ) this.skiEnd( r );
			return;

		}

		const B = this.sjBest, isBest = ! B || d > B.v;
		if ( isBest ) {

			this.sjBest = { v: d, car: v.spec.id };
			this.store.set( 'sj1', this.sjBest );
			this.onScore && this.onScore( 'jump.nomme', d, v.spec.id );
			if ( B && this.xp ) this.xp.award( 'record', 1, 'Suusahüppe rekord' );

		}

		if ( r ) { r.last = d; r.best = this.sjBest; this.skiEnd( r ); }
		if ( S ) S.show( d, this.sjBest.v, v.spec.name || v.spec.id );
		const note = d >= 60 ? t( 'üle HS-i!' ) : d >= 50 ? t( 'üle K-punkti' ) : '';
		this.pop( `${t( 'HÜPE' )} · ${fmt( d )}`, isBest ? 'good' : '', 3.5, [ isBest && B ? t( 'UUS REKORD' ) : isBest ? t( 'esimene tulemus' ) : `${t( 'rekord' )} ${fmt( B.v )}`, note ].filter( Boolean ).join( ' · ' ) );
		this.audio.bov && isBest && this.audio.bov( 0.6 );

	}

	// the pause menu's "start again": back on the start line, clock at zero, countdown from the top
	restart() {

		const r = this.run;
		if ( ! r ) return false;
		if ( r.type === 'sprint' ) this.startSprint( this.data.sprints.indexOf( r.S ) );
		else if ( r.type === 'drift' ) this.startDrift( r.idx );
		else if ( r.type === 'skijump' ) this.startSkiJump();
		else this.startCircuit( r.idx, r.rev );
		return true;

	}

	stop() {

		this.run = null; this.hold = false;
		if ( this.skijump ) this.skijump.setLight( 'off' );
		this.gateA.visible = this.gateB.visible = this.gateF.visible = this.ghost.visible = false;
		for ( const m of this.arrows ) m.visible = false;
		this.setRoute( null );
		this.el.count.style.display = 'none';
		this.panel();

	}

		// where a circuit turns: the heading 25 m before against the heading 25 m after, more than 38 degrees apart
	turnsOf( T ) {

		if ( T.turns ) return T.turns;
		const P = T.pts, n = P.length / 3, cum = new Float32Array( n );
		for ( let k = 1; k < n; k ++ ) cum[ k ] = cum[ k - 1 ] + Math.hypot( P[ k * 3 ] - P[ k * 3 - 3 ], P[ k * 3 + 1 ] - P[ k * 3 - 2 ] );
		const L = cum[ n - 1 ], at = d => { d = ( ( d % L ) + L ) % L; let lo = 0, hi = n - 1; while ( hi - lo > 1 ) { const m = ( lo + hi ) >> 1; if ( cum[ m ] <= d ) lo = m; else hi = m; } const f = ( d - cum[ lo ] ) / ( ( cum[ hi ] - cum[ lo ] ) || 1 ); return [ P[ lo * 3 ] + ( P[ hi * 3 ] - P[ lo * 3 ] ) * f, P[ lo * 3 + 1 ] + ( P[ hi * 3 + 1 ] - P[ lo * 3 + 1 ] ) * f, P[ lo * 3 + 2 ] ]; };
		const cand = [];
		for ( let d = 0; d < L; d += 5 ) {

			const a = at( d - 26 ), m = at( d ), b = at( d + 26 );
			const y0 = Math.atan2( m[ 0 ] - a[ 0 ], m[ 1 ] - a[ 1 ] ), y1 = Math.atan2( b[ 0 ] - m[ 0 ], b[ 1 ] - m[ 1 ] );
			const dy = Math.atan2( Math.sin( y1 - y0 ), Math.cos( y1 - y0 ) );
			if ( Math.abs( dy ) > 0.66 ) cand.push( { d, dy, x: m[ 0 ], z: m[ 1 ], y: m[ 2 ], yaw: y0 } );

		}

		// the sharpest point of each run of candidates
		const turns = [];
		for ( const c of cand ) { const l = turns[ turns.length - 1 ]; if ( l && c.d - l.d0 < 45 ) { l.d0 = c.d; if ( Math.abs( c.dy ) > Math.abs( l.dy ) ) Object.assign( l, c, { d0: c.d } ); } else turns.push( { ...c, d0: c.d } ); }
		T.cum = cum; T.turns = turns;
		return turns;

	}

	showArrows( r ) {

		if ( r.T.noArrows ) { for ( const m of this.arrows ) m.visible = false; return; }

		const T = r.T, P = T.pts, n = P.length / 3, p = this.vehicle.pos, cum = T.cum, L = cum[ n - 1 ];
		// progress along the route: the nearest point a little ahead of the last one
		let best = r.prog, bd = Infinity;
		for ( let q = - 4; q < 60; q ++ ) { const k = ( ( r.prog + q ) % n + n ) % n, dd = ( P[ k * 3 ] - p.x ) ** 2 + ( P[ k * 3 + 1 ] - p.z ) ** 2; if ( dd < bd ) { bd = dd; best = k; } }
		if ( bd > 150 * 150 ) { for ( let k = 0; k < n; k += 3 ) { const dd = ( P[ k * 3 ] - p.x ) ** 2 + ( P[ k * 3 + 1 ] - p.z ) ** 2; if ( dd < bd ) { bd = dd; best = k; } } }
		r.prog = best;
		const here = cum[ best ];
		const next = r.turns.map( t => ( { t, a: ( ( t.d - here ) % L + L ) % L } ) ).filter( o => o.a < 420 && o.a > 4 ).sort( ( a, b ) => a.a - b.a ).slice( 0, this.arrows.length );
		this.arrows.forEach( ( m, i ) => {

			const o = next[ i ];
			m.visible = !! o;
			if ( ! o ) return;
			const t = o.t, s = Math.sin( t.yaw ), c = Math.cos( t.yaw );
			// beyond the junction, straight ahead of the car coming in, pointing into the turn
			m.position.set( t.x + s * 9, this.world.ground( t.x, t.z, t.y + 2 ) + 4.2 + Math.sin( this.t * 3 ) * 0.15, t.z + c * 9 );
			m.rotation.y = t.yaw;
			const k = 1 + Math.max( 0, 1 - o.a / 120 ) * 0.35;
			m.scale.set( ( t.dy > 0 ? 1 : - 1 ) * k, k, k );

		} );

	}

	// back to the last gate (R during a run)
	resetToGate() {

		const r = this.run;
		if ( ! r ) return false;
		if ( r.type === 'sprint' ) { this.startSprint( this.data.sprints.indexOf( r.S ) ); return true; }
		if ( r.type === 'drift' ) return false; // a normal respawn on the street, the clock keeps running
		const g = r.gates[ ( r.next + r.gates.length - 1 ) % r.gates.length ];
		this.goTo( g.x, g.z, g.yaw );
		r.side = null;
		return true;

	}

	setRoute( P, marks = [] ) {

		const en = P ? [] : null;
		if ( P ) for ( let k = 0; k < P.length; k += 6 ) en.push( P[ k ] + ORIGIN_E, - P[ k + 1 ] + ORIGIN_N );
		const mk = marks.map( m => ( { E: m[ 0 ] + ORIGIN_E, N: - m[ 1 ] + ORIGIN_N, color: '#e0442e', r: 9, pulse: true } ) );
		for ( const m of [ this.mini, this.big ] ) { m.route = en; m.marks = mk; }
		this.onMap && this.onMap();

	}

	placeGate( obj, g, width, height = 6 ) {

		obj.visible = true;
		obj.scale.y = height / 6;
		obj.position.set( g.x, this.world.ground( g.x, g.z, g.y + 2 ), g.z );
		obj.rotation.y = g.yaw;
		const hw = width / 2;
		for ( const m of obj.children ) { if ( m.userData.side ) m.position.x = m.userData.side * hw; if ( m.userData.bar ) m.scale.x = width; }

	}

	// ---------- per frame ----------
	update( dt, spawning ) {

		this.t += dt;
		const v = this.vehicle, p = v.pos, kmh = Math.abs( v.speed ) * 3.6;
		const r = this.run;
		if ( r && ! spawning ) {

			if ( r.state === 'spawn' ) { r.state = 'count'; r.count = 3.2; }
			if ( r.state === 'count' ) {

				r.count -= dt;
				const c = this.el.count;
				c.style.display = 'block';
				c.textContent = r.count > 0.2 ? Math.ceil( r.count - 0.2 ) : t( 'LÄKS' );
				if ( r.count <= 0.2 ) { this.hold = false; if ( r.state === 'count' && r.count <= 0.2 && ! r.go ) { r.go = true; this.audio.horn && this.audio.bov( 0.8 ); } }
				if ( r.count <= - 0.6 ) { c.style.display = 'none'; r.state = 'run'; }

			}

			if ( ! this.hold ) r.t += dt;
			if ( r.type === 'circuit' ) this.circuit( r, dt ); else if ( r.type === 'drift' ) this.driftRun( r, dt ); else if ( r.type === 'skijump' ) this.skiRun( r, dt ); else this.sprint( r, dt );
			if ( r.type === 'skijump' && this.skijump ) this.skijump.setLight( r.state === 'count' && this.hold ? 'red' : r.state === 'done' ? 'off' : 'green' );

		}

		this.always( dt, kmh, spawning );
		// XP for the kilometres: on the road, wheels down, really moving (not while the car is held on a start line)
		if ( this.xp && ! spawning && ! this.hold && kmh > 5 && kmh < 400 && v.wheels.some( w => w.contact ) ) this.xp.award( 'dist', Math.abs( v.speed ) * dt );
		// the tank empties with the distance driven, faster on a heavy foot; not in a race, not in the air
		if ( ! spawning && ! this.hold && ! this.run && this.tank > 0 && kmh > 5 && kmh < 400 && v.wheels.some( w => w.contact ) ) {

			this.tank = Math.max( 0, this.tank - Math.abs( v.speed ) * dt * ( 0.55 + 0.9 * ( this.gas || 0 ) ) / TANK_M );
			if ( Math.abs( this.tank - this.tankSaved ) > 0.01 || this.tank === 0 ) { this.tankSaved = this.tank; this.store.set( 'tank', + this.tank.toFixed( 3 ) ); }
			if ( this.tank <= TANK_LOW && ! this.tankWarn ) { this.tankWarn = true; const n = nearestStation( p.x, p.z ); this.pop( t( 'KÜTUS OTSAKORRAL' ), '', 3.5, n.s ? `${t( 'Lähim tankla' )}: ${n.s.chain}, ${Math.round( n.d / 10 ) * 10} m` : '' ); }
			if ( this.tank <= 0 && ! this.empty ) { this.empty = true; this.pop( t( 'PAAK TÜHI' ), '', 4.5, t( 'Varuga saad roomata lähima tanklani' ) ); }

		}

		// spin the tokens, pulse the gates
		logoTime( this.t );
		for ( const m of this.near.tokens.values() ) { const h = m.userData.holo; h.rotation.y += dt * 1.5; h.position.y = 2.2 + Math.sin( this.t * 1.6 + m.userData.ph ) * 0.12; }
		// pillars are drawn only near the car (a viewpoint within 2.5 km, an event start within 1.5 km): 3 draw calls each
		if ( this.beacons ) this.beacons.update();
		this.mats.gate.opacity = 0.7 + 0.25 * Math.sin( this.t * 6 );
		this.panelT = ( this.panelT || 0 ) - dt;
		if ( this.panelT <= 0 ) { this.panel(); this.panelT = 0.1; }

	}

	crossed( r, g, p ) {

		// signed distance along the gate's direction; a pass = from behind to in front, close to the gate
		const dx = p.x - g.x, dz = p.z - g.z;
		const along = dx * Math.sin( g.yaw ) + dz * Math.cos( g.yaw ), across = Math.abs( dx * Math.cos( g.yaw ) - dz * Math.sin( g.yaw ) );
		const near = across < ( g.w ? g.w / 2 + 1.5 : r.T && r.T.gw ? r.T.gw * 0.6 + 2 : 22 ) && Math.abs( p.y - g.y ) < 8;
		const hit = near && r.side !== null && r.side < 0 && along >= 0 && along < 25;
		r.side = near ? along : null;
		return hit;

	}

	circuit( r, dt ) {

		const v = this.vehicle, p = v.pos, G = r.gates, n = G.length;
		const g = G[ r.next % n ];
		this.placeGate( r.next % n === 0 ? this.gateF : this.gateA, g, g.w || r.T.gw || 16, r.T.gh );
		( r.next % n === 0 ? this.gateA : this.gateF ).visible = false;
		const g2 = G[ ( r.next + 1 ) % n ];
		this.placeGate( this.gateB, g2, g2.w || r.T.gw || 16, r.T.gh );
		this.showArrows( r );
		r.dist = Math.hypot( p.x - g.x, p.z - g.z );
		for ( const m of [ this.mini, this.big ] ) m.marks = [ { E: g.x + ORIGIN_E, N: - g.z + ORIGIN_N, color: r.next % n === 0 ? '#e0442e' : '#f4c27a' } ];
		// the ghost: your best lap or the rival's
		if ( r.ghost ) this.showGhost( r ); else this.ghost.visible = false;

		if ( r.state !== 'run' && this.hold ) return;
		this.record( r, dt );
		if ( ! this.crossed( r, g, p ) ) return;
		r.side = null;
		const at = r.next % n;
		if ( at !== 0 ) {

			// split against the best lap
			r.splits[ at ] = r.t;
			if ( r.rival && r.gd !== null && r.gd !== undefined ) { const d = r.gd; this.pop( ( d <= 0 ? '−' : '+' ) + Math.abs( d ).toFixed( 1 ), d <= 0 ? 'good' : 'bad', 1.2, r.rival.name ); }
			else if ( r.best && r.best.splits && r.best.splits[ at ] ) { const d = r.t - r.best.splits[ at ]; this.pop( ( d <= 0 ? '−' : '+' ) + Math.abs( d ).toFixed( 1 ), d <= 0 ? 'good' : 'bad', 1.2 ); }
			this.audio.clack && this.audio.clack( 1 );
			r.next ++;
			return;

		}

		// lap done
		const lap = r.t;
		r.laps.push( lap ); r.lap ++; r.total += lap;
		const isBest = ! r.best || lap < r.best.t;
		r.hadBest = !! r.best;
		this.finishXp( r, lap, r.T.len / 1000, isBest );
		if ( isBest ) {

			r.best = { t: lap, splits: r.splits.slice(), car: v.spec.id, total3: r.best ? r.best.total3 : null };
			const f = this.saveGhost( r.T.id, r.rec, lap, v.spec.id );
			// your own new best becomes the ghost unless a faster rival is still out there
			if ( f && ( this.rivalMode !== 'off' || this.ghostPick ) && ! r.rival ) { r.ghost = f; this.ghostAs( v.spec.id, this.paintOf && this.paintOf( v.spec.id ) ); this.ghostTag( tr( 'Sinu parim' ) + ' · ' + fmtTime( lap ) ); }

		}

		if ( r.laps.length >= 3 ) { const t3 = r.laps.slice( - 3 ).reduce( ( a, b ) => a + b ); if ( ! r.best.total3 || t3 < r.best.total3 ) r.best.total3 = t3; }
		this.store.set( 'best.' + r.T.id, r.best );
		this.onTime && this.onTime( r.T.id, lap, this.vehicle.spec.id, this.recData( r.rec ) );
		this.pop( `${t( 'RING' )} ${r.lap} · ${fmtTime( lap )}`, isBest ? 'good' : '', 3, isBest ? t( 'UUS PARIM' ) : t( 'parim' ) + ' ' + fmtTime( r.best.t ) );
		this.audio.bov && this.audio.bov( 1 );
		r.t = 0; r.rec = []; r.recT = 0; r.splits = []; r.next = 1; r.gi = 0; r.gd = null;
		if ( r.T.gym && this.onGymStart ) this.onGymStart();

	}

	// a run's recording as it goes to the server with the time (base64 Float32), or null
	recData( rec ) { try { return rec.length >= 14 ? b64.enc( new Float32Array( rec ) ) : null; } catch { return null; } }

	// the run as it is driven, every 0.1 s (where the car is drawn, so the ghost sits on the road like the car)
	record( r, dt ) {

		const v = this.vehicle, p = v.vpos || v.pos;
		r.recT -= dt;
		if ( r.recT <= 0 && r.rec.length < 7 * 36000 ) { r.recT += 0.1; r.rec.push( p.x, p.y, p.z, v.quat.x, v.quat.y, v.quat.z, v.quat.w ); }

	}

	// XP for a finished lap or sprint: the run itself, a personal best, the rival beaten
	finishXp( r, t, km, isBest ) {

		const X = this.xp;
		if ( ! X ) return;
		X.award( 'lap', km, r.type === 'sprint' ? 'Sprint läbitud' : 'Ring läbitud' );
		if ( isBest && r.hadBest ) X.award( 'best' );
		if ( r.rival && t < r.rival.t ) { X.award( 'rival', 1, tr( 'Vastane alistatud' ) + ' · ' + r.rival.name ); this.pop( tr( 'VASTANE ALISTATUD' ), 'good', 3, r.rival.name + ' · ' + fmtTime( r.rival.t ) ); r.rival = null; }

	}

	sprint( r, dt = 0 ) {

		const p = this.vehicle.pos, b = r.S.b;
		const g = { x: b[ 0 ], z: b[ 1 ], y: b[ 2 ], yaw: 0 };
		this.gateF.visible = true;
		this.gateF.position.set( g.x, this.world.ground( g.x, g.z, g.y + 2 ), g.z );
		this.gateF.rotation.y = Math.atan2( p.x - g.x, p.z - g.z );
		for ( const m of this.gateF.children ) { if ( m.userData.side ) m.position.x = m.userData.side * 9; if ( m.userData.bar ) m.scale.x = 18; }
				r.dist = Math.hypot( p.x - b[ 0 ], p.z - b[ 1 ] );
		// no short cuts through courtyards and lawns: off the road (after a moment's grace) the clock runs three times as fast
		if ( r.state === 'run' && ! this.hold ) {

			const off = this.roads.surface( p.x, p.z ) === 0 && this.roads.at( p.x, p.z ) && this.roads.deckY( p.x, p.z, p.y ) === null && this.vehicle.onGround !== false;
			r.offT = off ? ( r.offT || 0 ) + dt : 0;
			if ( r.offT > 0.8 ) { r.t += dt * 2; r.pen = ( r.pen || 0 ) + dt * 2; if ( ! r.offShown ) { r.offShown = true; this.pop( tr( 'TEELT VÄLJAS' ), 'bad', 1.6, tr( 'aeg jookseb 3x' ) ); } }
			else if ( ! off ) r.offShown = false;

		}

		if ( r.ghost ) this.showGhost( r ); else this.ghost.visible = false;
		if ( r.state === 'run' && ! this.hold ) this.record( r, dt );
		if ( r.state === 'run' && r.dist < 16 && Math.abs( p.y - b[ 2 ] ) < 8 ) {

			const t = r.t, isBest = ! r.best || t < r.best.t, prev = r.best ? r.best.t : null;
			r.hadBest = !! r.best;
			this.finishXp( r, t, ( r.S.air || 1000 ) * 1.3 / 1000, isBest );
			if ( isBest ) { r.best = { t, car: this.vehicle.spec.id }; this.store.set( 'best.' + r.id, r.best ); this.saveGhost( r.id, r.rec, t, this.vehicle.spec.id ); }
			this.onTime && this.onTime( r.id, t, this.vehicle.spec.id, this.recData( r.rec ) );
			this.pop( `${tr( 'FINIŠ' )} · ${fmtTime( t )}`, isBest ? 'good' : '', 4, isBest ? tr( 'UUS PARIM' ) : tr( 'parim' ) + ' ' + fmtTime( r.best.t ) );
			this.audio.bov && this.audio.bov( 1 );
			r.state = 'done';
			this.result = { name: r.S.name, t, best: r.best.t };
			this.onFinish && this.onFinish( { kind: 'sprint', id: r.id, name: r.S.name, t, prev, isBest, pen: r.pen || 0, idx: this.data.sprints.indexOf( r.S ) } );
			setTimeout( () => { if ( this.run === r ) this.stop(); }, 4200 );

		}

	}

	// speed cameras, drift combos and zones, tokens, viewpoints
	always( dt, kmh, spawning ) {

		const d = this.data;
		if ( ! d || spawning ) { this.jumpCancel(); return; }
		const v = this.vehicle, p = v.pos;
		this.jumps( dt, kmh );
		// ---- what is near (rescanned twice a second) ----
		this.scanT -= dt;
		if ( this.scanT <= 0 ) {

			this.scanT = 0.5;
			this.sync( this.near.tokens, d.tokens, 420, i => ! this.found.tokens.has( i ), ( t, i ) => { const m = makeLogoToken(); m.position.set( t[ 0 ], t[ 2 ], t[ 1 ] ); m.userData.y = t[ 2 ]; m.userData.ph = i * 1.7; return m; } );

		}

		// ---- the drift area the car is in (box test first, so this is cheap every frame) ----
		this.zone = null;
		for ( const z of d.zones ) if ( z.box && inZone( z, p.x, p.z ) ) { this.zone = z; break; }

		// ---- speed cameras ----
		for ( let i = 0; i < d.cams.length; i ++ ) {

			const c = d.cams[ i ];
			if ( Math.abs( p.x - c[ 0 ] ) > 16 || Math.abs( p.z - c[ 1 ] ) > 16 || kmh < 40 ) continue;
			if ( ( this.camCool.get( i ) || 0 ) > this.t ) continue;
			this.camCool.set( i, this.t + 6 );
			const sp = Math.round( kmh ), rec = sp > ( this.camBest[ i ] || 0 ), top = Math.max( 0, ...Object.values( this.camBest ) );
			if ( rec ) { this.camBest[ i ] = sp; this.store.set( 'cams', this.camBest ); }
			if ( this.xp ) { this.xp.award( 'cam' ); if ( rec ) this.xp.award( 'record', 1, 'Kaamera rekord' ); }
			if ( sp > top ) this.onScore && this.onScore( 'speed', sp, v.spec.id );
			this.flash();
			this.pop( `${t( 'KAAMERA' )} · ${sp} km/h`, rec ? 'good' : '', 2.4, rec ? t( 'UUS REKORD' ) : t( 'rekord' ) + ' ' + this.camBest[ i ] + ' km/h' );

		}

		// ---- drift combo (src/driftscore.js: angle x speed x a multiplier that style builds) ----
		const C = this.combo;
		const fwd = this._v[ 0 ].set( 0, 0, 1 ).applyQuaternion( v.quat ), vF = v.vel.x * fwd.x + v.vel.z * fwd.z;
		const R = this.run && this.run.type === 'drift' ? this.run : null;
		// in a drift session nothing scores before the start or after the end, and a combo dies the moment the car leaves the area
		if ( R && ( R.state !== 'run' && this.hold || R.state === 'done' ) ) C.reset();
		else if ( R && C.on && this.zone !== R.Z ) { const lost = Math.round( C.score ); C.reset(); if ( lost >= 100 ) this.pop( t( 'ALAST VÄLJAS' ), 'bad', 1.4, lost + ' ' + t( 'punkti kadus' ) ); }
		// in the stunt park a combo lives on through a jump (the air is not a slide that ends it): the jump adds to it on landing
		const flying = this.zone && this.zone.stunt && this.jump.air;
		if ( flying ) C.idle = 0;
		const res = flying ? null : C.update( dt, { slide: v.slide, kmh, back: vF < - 2, drifting: v.drift > 0, impact: v.impact, near: C.on || v.drift > 0 ? this.tailNear( v, dt ) : null } );
		if ( R && res && res.end === 'bank' && res.score >= 50 && this.zone === R.Z ) { R.score += res.score; R.combos ++; R.top = Math.max( R.top, res.score ); }
		if ( res ) {

			const s = res.score;
			if ( res.end === 'bank' && s >= 300 ) {

				const subs = [ res.maxDeg + '°', res.maxKmh + ' km/h', '×' + res.mult.toFixed( 1 ), ...res.tags.map( x => t( x ) ) ];
				this.xp && this.xp.award( 'drift', s );
				if ( ! this.driftBest || s > this.driftBest.v ) { this.driftBest = { v: s, car: v.spec.id }; this.store.set( 'drift', this.driftBest ); this.onScore && this.onScore( 'drift', s, v.spec.id ); this.xp && this.xp.award( 'record', 1, 'Drifti rekord' ); }
				if ( R && this.zone === R.Z ) subs.unshift( t( 'kokku' ) + ' ' + Math.round( R.score ).toLocaleString( 'et-EE' ) );
				this.pop( `${this.zone && this.zone.stunt ? t( 'KOMBO' ) : 'DRIFT'} · ${s}`, 'good', 2.6, subs.join( ' · ' ) );

			} else if ( res.end === 'lost' && s >= 300 ) this.pop( res.why === 'SPIN' ? t( 'SPIN' ) : t( 'DRIFT KATKES' ), 'bad', 1.4, s + ' ' + t( 'punkti kadus' ) );

		}

		// ---- tokens ----
		for ( const [ i, m ] of this.near.tokens ) {

			const tk = d.tokens[ i ];
			if ( Math.abs( p.x - tk[ 0 ] ) > 6 || Math.abs( p.z - tk[ 1 ] ) > 6 || Math.abs( p.y - tk[ 2 ] ) > 4 ) continue;
			this.found.tokens.add( i ); this.store.set( 'tokens2', [ ...this.found.tokens ] ); this.onFound && this.onFound( 'token', i );
			this.xp && this.xp.award( 'token' );
			this.group.remove( m ); this.near.tokens.delete( i );
			this.audio.bov && this.audio.bov( 0.6 );
			this.pop( `${t( 'TLN-MÄRK' )} · ${this.found.tokens.size}/${d.tokens.length}`, 'good', 2.6 );

		}

		// ---- viewpoints: stop in the middle of the blue pillar. A pillar you have been to turns green ----
		if ( ! this.cine && ! this.run && ( this.viewCool || 0 ) <= this.t && kmh <= 4 ) for ( let i = 0; i < d.views.length; i ++ ) {

			const w = d.views[ i ];
			if ( Math.abs( p.x - w[ 1 ] ) > 7 || Math.abs( p.z - w[ 2 ] ) > 7 || Math.hypot( p.x - w[ 1 ], p.z - w[ 2 ] ) > 7 || Math.abs( p.y - w[ 3 ] ) > 12 ) continue;
			const first = ! this.found.views.has( i );
			if ( first ) {

				this.found.views.add( i ); this.store.set( 'views3', [ ...this.found.views ] ); this.onFound && this.onFound( 'view', i );
				this.xp && this.xp.award( 'view' );
				this.paintViews();
				this.audio.bov && this.audio.bov( 0.6 );

			}

			this.viewCool = this.t + 30;
			// the camera starts looking the way of the view (w[4], w[5]: the Old Town, or the open sea), from behind the car
			this.cine = { t: 0, dur: 10, x: p.x, y: p.y, z: p.z, lx: w[ 4 ], lz: w[ 5 ], name: w[ 0 ], k: 1 };
			document.body.classList.add( 'cine' );
			const c = this.el.card;
			c.innerHTML = `<small>${t( first ? 'AVASTATUD' : 'VAATEKOHT' )} · ${this.found.views.size}/${d.views.length}</small><b></b>`;
			c.lastChild.textContent = w[ 0 ];
			c.style.opacity = 1;
			break;

		}

		// ---- fuel stations: stop under the roof for a moment and the tank is full ----
		const st = ! this.run && ! this.cine ? stationAt( p.x, p.z ) : null;
		if ( st && kmh <= 3 ) {

			this.fuelT = this.fuelAt === st ? this.fuelT + dt : 0; this.fuelAt = st;
			if ( this.fuelT >= 1.2 && this.fuelDone !== st ) { this.fuelDone = st; this.refuel( st ); }

		} else { this.fuelT = 0; if ( ! st ) this.fuelDone = null; }

		// ---- drift areas: stop in one for a moment and the four-minute drift session starts (3-2-1 first) ----
		// Not under a fuel station's roof (that is a fill) or at a viewpoint. After a session the area is armed again once the car
		// has left it or driven off at speed, so standing still after the results does not start the next one.
		if ( ! this.dzArmed && ( ! this.zone || kmh > 25 ) ) this.dzArmed = true;
		const atPad = this.zone && ( ! this.zone.pad || Math.hypot( p.x - this.zone.start[ 0 ], p.z - this.zone.start[ 1 ] ) < this.zone.pad ); // the stunt park: only at its pillar
		if ( ! this.run && ! this.cine && this.zone && atPad && this.dzArmed && kmh <= 3 && ! st ) {

			this.dzStill += dt;
			if ( this.dzStill >= DRIFT_STILL ) { this.dzStill = 0; this.startDrift( d.zones.indexOf( this.zone ), true ); }

		} else this.dzStill = 0;

		// ---- the ski jump's pillar: stop in it and the car is put on the start deck ----
		if ( this.skijump ) {

			const P = this.skijump.pillar, dP = Math.hypot( p.x - P.x, p.z - P.z );
			if ( dP > 12 ) this.sjArmed = true;
			if ( ! this.run && ! this.cine && this.sjArmed && dP < 6.6 && kmh <= 4 ) { this.sjStill += dt; if ( this.sjStill >= 0.8 ) { this.sjStill = 0; this.startSkiJump(); } }
			else this.sjStill = 0;

		}

		if ( this.cine ) { this.cine.t += dt; if ( this.cine.t > this.cine.dur || kmh > 12 ) { this.cine = null; this.el.card.style.opacity = 0; document.body.classList.remove( 'cine' ); } }

	}

	// ---------- jumps ----------
	// All four wheels off the ground starts a jump. It is measured from the take-off point: distance over the ground,
	// time in the air and the highest clearance above the ground below the car (minus its ride height). A jump counts
	// when the car lands on its wheels; small hops over kerbs and bumps are ignored.
	jumpCancel() { this.jump = { air: false }; }

	jumps( dt, kmh ) {

		const J = this.jump, v = this.vehicle, p = v.pos;
		const onW = v.wheels.reduce( ( n, w ) => n + ( w.contact ? 1 : 0 ), 0 );
		const clr = p.y - this.world.ground( p.x, p.z, p.y + 0.5 );
		// a teleport, a rewind or a reset moves the car further than it can drive in one frame
		if ( J.px !== undefined && Math.hypot( p.x - J.px, p.z - J.pz ) > Math.max( 6, v.vel.length() * dt * 3 + 2 ) ) this.jumpCancel();
		const K = this.jump;
		K.px = p.x; K.pz = p.z;
		if ( ! K.air ) {

			if ( onW ) { K.base = K.base === undefined ? clr : K.base + ( clr - K.base ) * Math.min( 1, dt * 8 ); K.gx = p.x; K.gz = p.z; }
			else if ( kmh > 20 && K.gx !== undefined ) Object.assign( K, { air: true, t: 0, x: K.gx, z: K.gz, h: 0, d: 0, hit: 0, kick: this.stunt ? this.stunt.kickerAt( K.gx, K.gz ) : null } );
			return;

		}

		K.t += dt;
		K.h = Math.max( K.h, clr - ( K.base || 0.5 ) );
		K.d = Math.hypot( p.x - K.x, p.z - K.z );
		K.hit = Math.max( K.hit, v.impact );
		const body = K.t > 0.15 && clr < ( K.base || 0.5 ) * 0.5; // came down on the roof or the side
		if ( ! onW && ! body && K.t < 20 ) return;
		K.air = false;
		if ( K.t < 0.45 || K.d < 8 ) return; // a hop, not a jump
		const up = new THREE.Vector3( 0, 1, 0 ).applyQuaternion( v.quat );
		if ( this.run && this.run.type === 'skijump' && this.run.done ) return; // the bounces in the outrun after the ski jump's result
		const ski = this.skijump && this.skijump.fromTable( K.x, K.z ) ? this.skijump.distance( p.x, p.z ) : null;
		const inStunt = this.zone && this.zone.stunt;
		if ( body || up.y < 0.55 || K.hit > 0.45 ) {

			if ( inStunt && this.combo.on ) this.combo.reset(); // a crash loses the combo the jump was part of
			if ( ski !== null ) this.skiResult( ski, false ); else this.pop( t( 'HÜPE KATKES' ), 'bad', 1.8, `${K.kick ? t( K.kick.name ) + ' · ' : ''}${K.d.toFixed( 1 )} m · ${t( 'maandu ratastele' )}` );
			return;

		}
		const car = v.spec.name || v.spec.id, B = this.jumpBest, recs = [];
		for ( const [ k, val, label ] of [ [ 'dist', K.d, 'pikkus' ], [ 'air', K.t, 'õhus' ], [ 'h', Math.max( 0, K.h ), 'kõrgus' ] ] ) {

			if ( ! B[ k ] || val > B[ k ].v ) { B[ k ] = { v: Math.round( val * 100 ) / 100, car }; recs.push( t( label ) ); this.onScore && this.onScore( 'jump.' + k, B[ k ].v, v.spec.id ); }

		}

		if ( recs.length ) this.store.set( 'jumps', B );
		if ( this.xp ) { this.xp.award( 'jump', K.t ); if ( recs.length ) this.xp.award( 'record', 1, 'Hüppe rekord' ); }
		if ( ski !== null ) { this.skiResult( ski, true ); return; }
		const sub = `${t( 'õhus' )} ${K.t.toFixed( 2 )} s · ${t( 'kõrgus' )} ${Math.max( 0, K.h ).toFixed( 1 )} m`;
		// the stunt park: a jump scores in the drift combo (one running carries on, else the jump starts one: a drift right after the
		// landing keeps it going), and a jump off one of the park's kickers is measured from its lip for that jump's own record
		if ( inStunt ) {

			const C = this.combo, pts = Math.round( ( K.t * 300 + K.d * 15 + Math.max( 0, K.h ) * 60 ) / 10 ) * 10;
			if ( ! C.on ) { C.reset(); C.on = true; C.entryDone = true; }
			C.idle = 0; C.style( 'HÜPE', pts, 0.5 );

		}

		if ( K.kick ) { this.stuntResult( K.kick, this.stunt.distance( K.kick, p.x, p.z ), K, sub ); return; }
		this.pop( `${t( 'HÜPE' )} · ${K.d.toFixed( 1 )} m`, recs.length ? 'good' : '', 3, recs.length ? `${t( 'UUS REKORD' )}: ${recs.join( ', ' )} · ${sub}` : sub );
		this.audio.bov && recs.length && this.audio.bov( 0.6 );

	}

	// a jump off one of the stunt park's kickers came down on its wheels: d = metres from the lip along the jump
	stuntResult( f, d, K, sub ) {

		const v = this.vehicle, B = this.hpBest[ f.id ], isBest = d > 1 && ( ! B || d > B.v );
		if ( isBest ) {

			this.hpBest[ f.id ] = { v: d, car: v.spec.id };
			this.store.set( 'hp1', this.hpBest );
			this.onScore && this.onScore( 'jump.harku.' + f.id, d, v.spec.id );
			if ( B && this.xp ) this.xp.award( 'record', 1, 'Trampliini rekord' );

		}

		const fmt = n => n.toFixed( 1 ) + ' m';
		this.pop( `${t( f.name ).toUpperCase()} · ${fmt( d )}`, isBest ? 'good' : '', 3.2, [ isBest && B ? t( 'UUS REKORD' ) : isBest ? t( 'esimene tulemus' ) : `${t( 'rekord' )} ${fmt( B.v )}`, sub ].join( ' · ' ) );
		this.audio.bov && isBest && this.audio.bov( 0.6 );

	}

	// keep the meshes for the things within range
	sync( map, list, range, want, make, off = 0 ) {

		const p = this.vehicle.pos;
		for ( let i = 0; i < list.length; i ++ ) {

			const t = list[ i ], near = Math.hypot( p.x - t[ off ], p.z - t[ off + 1 ] ) < range && want( i );
			if ( near && ! map.has( i ) ) { const m = make( t, i ); this.group.add( m ); map.set( i, m ); }
			else if ( ! near && map.has( i ) ) { this.group.remove( map.get( i ) ); map.delete( i ); }

		}

	}

	// ---------- HUD ----------
	flash() { const f = this.el.flash; f.style.transition = 'none'; f.style.opacity = 0.85; requestAnimationFrame( () => { f.style.transition = 'opacity .5s'; f.style.opacity = 0; } ); }

	// how close the tail is to something solid: parked cars, posts, trees, cones (vehicle.trees, refreshed by the car)
	// and building walls (the building BVH, checked five times a second). Returns { d, id } or null.
	tailNear( v, dt ) {

		let best = null;
		const q = v.quat, P = this._v[ 1 ];
		for ( const sx of [ 0.95, - 0.95 ] ) {

			P.set( sx, 0.4, - 2.1 ).applyQuaternion( q ).add( v.pos );
			for ( const o of v.trees || [] ) {

				if ( o.fallen ) continue;
				const d = Math.hypot( P.x - o.x, P.z - o.z ) - o.r;
				if ( ! best || d < best.d ) best = { d: Math.max( 0, d ), id: o };

			}

		}

		this.wallT -= dt;
		if ( this.wallT <= 0 ) {

			this.wallT = 0.2;
			P.set( 0, 0.6, - 2.2 ).applyQuaternion( q ).add( v.pos );
			const h = this.world.closest( P, 1.6 );
			// a wall counts once per spot: the id is a 6 m grid cell
			this.wallNear = h ? { d: Math.max( 0, h.distance - 0.9 ), id: 'w' + Math.round( h.point.x / 6 ) + ',' + Math.round( h.point.z / 6 ) } : null;

		}

		if ( this.wallNear && ( ! best || this.wallNear.d < best.d ) ) best = this.wallNear;
		return best;

	}

	// A full tank: a station new to the player goes into the collection (XP, more for a whole chain and for all of them),
	// any fill makes XP worth a quarter more for five minutes.
	refuel( st ) {

		const have = k => STATIONS.filter( s => ( ! k || s.chain === k ) && this.found.fuel.has( s.k ) ).length;
		const first = ! this.found.fuel.has( st.k );
		if ( first ) {

			this.found.fuel.add( st.k ); this.store.set( 'fuel1', [ ...this.found.fuel ] ); this.onFound && this.onFound( 'fuel', st.k );
			if ( this.xp ) {

				this.xp.award( 'fuel' );
				if ( have( st.chain ) === CHAIN_TOTAL[ st.chain ] && CHAIN_TOTAL[ st.chain ] > 1 ) this.xp.award( 'chain', 1, t( 'Kett täis' ) + ': ' + st.chain );
				if ( have() === STATIONS.length ) this.xp.award( 'fuelall' );

			}

		} else if ( ( this.fuelCool[ st.k ] || 0 ) <= this.t ) this.xp && this.xp.award( 'refuel' );
		this.fuelCool[ st.k ] = this.t + 600;
		this.tank = 1; this.empty = false; this.tankWarn = false; this.tankSaved = 1; this.store.set( 'tank', 1 );
		this.onMap && this.onMap(); // the station's mark on the minimap turns grey
		this.xp && this.xp.boost();
		this.audio.bov && this.audio.bov( 0.6 );
		this.pop( `${t( first ? 'UUS TANKLA' : 'TÄISPAAK' )} · ${have()}/${STATIONS.length}`, 'good', 3.2, `${st.chain} ${have( st.chain )}/${CHAIN_TOTAL[ st.chain ]} · +25 % XP 5 min` );

	}

	pop( text, cls = '', secs = 2, sub = '' ) {

		const e = this.el.pop;
		e.className = cls;
		e.innerHTML = `<b></b><small></small>`;
		e.firstChild.textContent = text; e.lastChild.textContent = sub;
		e.style.opacity = 1;
		clearTimeout( this.popT );
		this.popT = setTimeout( () => { e.style.opacity = 0; }, secs * 1000 );

	}

	panel() {

		const e = this.el.mode, r = this.run;
		const C = this.combo;
		document.body.classList.toggle( 'run', !! r );
		if ( ! r ) {

			// free roam: a jump in the air, the drift combo and the zone name show up
			const J = this.jump;
			if ( J.air && J.t > 0.3 && J.d > 4 ) {

				// off one of the stunt park's kickers: measured from its lip, with that jump's record
				const k = J.kick, p = this.vehicle.pos, B = k && this.hpBest[ k.id ], d = k ? this.stunt.distance( k, p.x, p.z ) : J.d;
				e.style.display = 'block'; e.innerHTML = `<small>${k ? t( 'HÜPE' ) + ' · ' + t( k.name ) : t( 'HÜPE' )}</small><b>${d.toFixed( 1 )} m</b><i>${t( 'õhus' )} ${J.t.toFixed( 1 )} s · ${t( 'kõrgus' )} ${Math.max( 0, J.h ).toFixed( 1 )} m${B ? ' · ' + t( 'rekord' ) + ' ' + B.v.toFixed( 1 ) + ' m' : ''}</i>`;

			}
			else if ( C.on && C.score > 120 ) {

				const v = this.vehicle, deg = Math.round( Math.abs( v.slide ) * 57.3 ), kmh = Math.round( v.vel.length() * 3.6 );
				const tag = C.tagT > 0 ? `<em class="dtag">${t( C.tag )}</em>` : C.prox > 0.3 ? `<em class="dtag">${t( 'LÄHEDAL' )}</em>` : '';
				e.style.display = 'block';
				e.innerHTML = `<small>${this.zone ? t( 'DRIFTIVÄLJAK' ) + ' · ' + this.zone.name : 'DRIFT'}</small><b>${Math.round( C.score / 10 ) * 10}<span class="dmul">×${C.mult.toFixed( 1 )}</span></b><i>${deg}° · ${kmh} km/h</i>${tag}`;

			}
			else if ( this.zone && this.zone.stunt ) { const b = this.dzBest[ this.zone.id ]; e.style.display = 'block'; e.innerHTML = `<small>${t( 'STUNTPARK' )} · ${this.zone.name}</small><i>${t( 'Hüpped ja drift annavad punkte koos' )} · ${t( 'Freestyle: peatu roosas ringis paddocki ees' )}${b ? ' · ' + t( 'rekord' ) + ' ' + b.toLocaleString( 'et-EE' ) : ''}</i>`; }
			else if ( this.zone ) { const b = this.dzBest[ this.zone.id ]; e.style.display = 'block'; e.innerHTML = `<small>${t( 'DRIFTIVÄLJAK' )} · ${this.zone.name}</small><i>${t( this.dzArmed ? 'Peata auto, et alustada' : 'Sõida välja ja tagasi, et uuesti alustada' )} · ${Math.round( DRIFT_SECS / 60 )} min${b ? ' · ' + t( 'rekord' ) + ' ' + b.toLocaleString( 'et-EE' ) : ''}</i>`; }
			else e.style.display = 'none';
			return;

		}

		e.style.display = 'block';
		if ( r.type === 'skijump' ) {

			const J = this.jump, p = this.vehicle.pos, S = this.skijump;
			const live = J.air && S && S.fromTable( J.x, J.z ) ? S.distance( p.x, p.z ) : null, best = r.best ? r.best.v.toFixed( 1 ) + ' m' : '-';
			const big = live !== null ? live.toFixed( 1 ) + ' m' : r.last !== undefined ? r.last.toFixed( 1 ) + ' m' : 'K50';
			e.innerHTML = `<small>${t( 'SUUSAHÜPE' )} · Nõmme</small><b>${big}</b><i>${t( 'rekord' )} ${best} · K 50 m · HS 60 m${r.state === 'run' && live === null && r.last === undefined ? ' · ' + t( 'hoia auto sirge' ) : ''}</i>`;
			return;

		}

		if ( r.type === 'drift' ) {

			const left = Math.max( 0, r.dur - r.t ), out = this.zone !== r.Z && r.state === 'run';
			const live = C.on && C.score > 50 ? ` · ${t( 'kombo' )} ${Math.round( C.score / 10 ) * 10} ×${C.mult.toFixed( 1 )}` : '';
			e.innerHTML = `<small>${r.Z.stunt ? 'FREESTYLE' : 'DRIFT'} · ${r.Z.name}</small><b>${Math.round( r.score ).toLocaleString( 'et-EE' )}</b><i>${fmtTime( left ).replace( /\.\d$/, '' )} · ${t( 'rekord' )} ${r.best ? r.best.toLocaleString( 'et-EE' ) : '-'}${live}</i>${out ? `<em class="dtag">${t( 'TAGASI ALASSE' )} · ${Math.ceil( DRIFT_AWAY - r.out )} s</em>` : C.on && C.tagT > 0 ? `<em class="dtag">${t( C.tag )}</em>` : ''}`;
			return;

		}

		const dist = r.dist === undefined ? '' : r.dist > 950 ? ( r.dist / 1000 ).toFixed( 1 ) + ' km' : Math.round( r.dist / 10 ) * 10 + ' m';
		if ( r.type === 'circuit' ) {

			const n = r.gates.length;
			e.innerHTML = `<small>${r.T.name} · ${t( 'ring' )} ${r.lap + 1} · ${t( 'värav' )} ${( ( r.next - 1 ) % n ) + 1}/${n}</small><b>${fmtTime( r.t )}</b><i>${t( 'parim' )} ${r.best ? fmtTime( r.best.t ) : '-'}${r.laps.length ? ' · ' + t( 'eelmine' ) + ' ' + fmtTime( r.laps[ r.laps.length - 1 ] ) : ''} · ${dist}</i>`;

		} else e.innerHTML = `<small>SPRINT · ${r.S.name}</small><b>${fmtTime( r.t )}</b><i>${t( 'parim' )} ${r.best ? fmtTime( r.best.t ) : '-'} · ${t( 'finišini' )} ${dist}${r.pen ? ' · +' + r.pen.toFixed( 1 ) + ' s' : ''}</i>`;
		if ( r.rival || ( r.ghost && r.gd !== null && r.gd !== undefined ) ) {

			const x = document.createElement( 'em' ); x.className = 'rival';
			const gap = r.gd !== null && r.gd !== undefined && r.state === 'run' ? ' · ' + ( r.gd <= 0 ? '−' : '+' ) + Math.abs( r.gd ).toFixed( 1 ) : '';
			x.textContent = ( r.rival ? t( 'VASTANE' ) + ' · ' + r.rival.name + ' · ' + fmtTime( r.rival.t ) : t( 'SINU PARIM' ) ) + gap;
			if ( gap ) x.classList.add( r.gd <= 0 ? 'ahead' : 'behind' );
			e.append( x );

		}

	}

}
