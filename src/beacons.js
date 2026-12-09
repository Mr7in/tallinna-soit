import * as THREE from 'three';
import { t } from './i18n.js';
import { KINDS, kindCol, kindIcon } from './kinds.js';

// Light pillars and their labels (Martin, 9 Dec 2026: "every pillar was yellow or blue and empty, you could not tell what it
// was; give each kind its own colour and write on it what it is and what to do, the way games do it").
//
// How racing / open-world games do it (Forza Horizon's event markers, GTA's blips, beacon waypoints in most open worlds):
//  - one colour per kind of activity, used the same on the pillar, the map, the menu and the boards, plus an icon per kind
//    so colour is never the only cue;
//  - the pillar is seen from far away; the words come only when they are useful: far = icon + name, near = the kind, the
//    distance, the name and the one thing to do there;
//  - a handful of labels at a time, nearest first, the current goal always; they fade out close up (you are there) and
//    far away, never stack on top of each other, and step aside in a race.
//
// Pillars here: every viewpoint (blue, grey once visited), every event start (circuit purple, gymkhana teal, sprint green,
// drift pink: src/kinds.js), and one pillar for the career's goal when it is a fuel station (yellow), a food place or the
// courier's customer (orange). Labels are HTML projected from the pillar (crisp text, the menu's font, no texture per name).

const BEAM_H = 320;
const EV_SHOW = 1500; // event pillars are drawn within this distance (3 draw calls each)
const VIEW_SHOW = 2500;
// Martin, 9 Dec 2026 (after the first try): labels from far away and many at once got in the way of driving. Now a label
// appears only when the car is about 100 m from its pillar, at most two at a time; far away the coloured pillar says enough.
const LABEL = { view: 110, event: 110, goal: 110 }; // labels beyond these distances are not drawn
const NEAR_FULL = 110; // closer than this: the full label (kind, distance, name, what to do)
const MAX_LABELS = 2;

function beamMat( col ) {

	return new THREE.ShaderMaterial( {
		uniforms: { uColor: { value: new THREE.Color( col ) }, uTime: { value: 0 }, uA: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
		vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV; void main() { vH = position.y / ${BEAM_H.toFixed( 1 )}; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = normalize( - mv.xyz ); gl_Position = projectionMatrix * mv; }`,
		fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uA; varying float vH; varying vec3 vN; varying vec3 vV;
			void main() { float f = pow( 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ), 1.3 ); float a = pow( 1.0 - vH, 1.5 ) * 0.5 + 0.08; a *= 0.88 + 0.12 * sin( vH * 90.0 - uTime * 2.2 ); gl_FragColor = vec4( uColor + vec3( 0.25 ) * f, clamp( a * ( 0.55 + 0.9 * f ), 0.0, 0.9 ) * uA );
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
	} );

}

const flat = ( col, o ) => new THREE.MeshBasicMaterial( { color: col, transparent: true, opacity: o, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } );

export const EVENT_KINDS = [ 'circuit', 'gym', 'sprint', 'drift', 'jump' ];

export class Beacons {

	constructor( game ) {

		this.g = game;
		this.mats = {};
		this.geo = { beam: new THREE.CylinderGeometry( 4.6, 4.6, BEAM_H, 28, 1, true ).translate( 0, BEAM_H / 2, 0 ), disc: new THREE.CircleGeometry( 6.6, 40 ).rotateX( - Math.PI / 2 ), ring: new THREE.RingGeometry( 6.3, 6.9, 48 ).rotateX( - Math.PI / 2 ) };
		this.views = []; this.events = [];
		this.goal = null; this.goalG = null; this.hot = null;

	}

	mat( kind, done = false ) {

		const key = done ? kind + '.done' : kind;
		if ( ! this.mats[ key ] ) {

			const c = kindCol( kind, done );
			const m = { beam: beamMat( c ), disc: flat( c, done ? 0.22 : 0.35 ), ring: flat( new THREE.Color( c ).lerp( new THREE.Color( 0xffffff ), 0.6 ), done ? 0.6 : 0.95 ) };
			if ( done ) m.beam.uniforms.uA.value = 0.45;
			this.mats[ key ] = m;

		}

		return this.mats[ key ];

	}

	pillar( kind, done, x, y, z, s = 1 ) {

		const m = this.mat( kind, done ), g = new THREE.Group();
		const beam = new THREE.Mesh( this.geo.beam, m.beam ), disc = new THREE.Mesh( this.geo.disc, m.disc ), ring = new THREE.Mesh( this.geo.ring, m.ring );
		disc.position.y = 0.2; ring.position.y = 0.22;
		g.add( beam, disc, ring );
		g.traverse( o => { o.userData.sh = 1; o.renderOrder = 9; o.frustumCulled = false; } );
		g.position.set( x, y, z ); g.scale.set( s, 1, s );
		this.g.group.add( g );
		return { g, beam, disc, ring, kind, done };

	}

	paint( p, kind, done ) {

		if ( p.kind === kind && p.done === done ) return;
		const m = this.mat( kind, done );
		p.beam.material = m.beam; p.disc.material = m.disc; p.ring.material = m.ring; p.kind = kind; p.done = done;

	}

	// once the game data is in (after applyPoi), and again when it changes
	build() {

		const G = this.g, d = G.data || { views: [], tracks: [], sprints: [], zones: [] };
		for ( const v of [ ...this.views, ...this.events ] ) G.group.remove( v.g );
		this.views = d.views.map( ( w, i ) => ( { ...this.pillar( 'view', G.found.views.has( i ), w[ 1 ], w[ 3 ], w[ 2 ] ), i, name: w[ 0 ], x: w[ 1 ], z: w[ 2 ] } ) );
		const ev = [];
		d.tracks.forEach( ( T, i ) => {

			if ( ! T.pts || ! T.pts.length ) return;
			const k = ( T.gates && T.gates[ 0 ] ) || 0, P = T.pts;
			ev.push( { kind: T.gym ? 'gym' : 'circuit', i, id: T.id, name: T.name, x: P[ k * 3 ], z: P[ k * 3 + 1 ], y: P[ k * 3 + 2 ], ids: [ T.id, T.id + '.r' ] } );

		} );
		d.sprints.forEach( ( S, i ) => { const id = S.id || 'sprint.' + i; ev.push( { kind: 'sprint', i, id, name: S.name, x: S.a[ 0 ], z: S.a[ 1 ], y: S.a[ 2 ], ids: [ id ] } ); } );
		( d.zones || [] ).forEach( ( Z, i ) => { if ( Z.start ) ev.push( { kind: 'drift', i, id: Z.id, name: Z.name, x: Z.start[ 0 ], z: Z.start[ 1 ], y: null, ids: [], act: Z.stunt ? 'Peatu ringis: freestyle, 4 minutit' : null } ); } );
		// the ski jump (src/skijump.js): its pillar at the outrun; stopping in it puts the car on the start deck (modes.js)
		if ( G.skijump ) { const P = G.skijump.pillar; ev.push( { kind: 'jump', i: 0, id: 'jump.nomme', name: t( 'Nõmme suusahüppemägi' ), x: P.x, z: P.z, y: null, ids: [] } ); }
		this.events = ev.map( e => ( { ...e, ...this.pillar( e.kind, false, e.x, e.y === null || e.y === undefined ? 0 : e.y, e.z, 0.78 ), yOk: e.y !== null && e.y !== undefined } ) );

	}

	paintViews() { const f = this.g.found.views; for ( const v of this.views ) this.paint( v, 'view', f.has( v.i ) ); }

	// the career's goal (career.js): a pillar in the goal's own colour. An event start or a viewpoint has its pillar already:
	// that one is lit up instead (`hot`). null hides it.
	setGoal( G ) {

		this.goal = G || null;
		this.hot = G && ( EVENT_KINDS.includes( G.kind ) || G.kind === 'view' ) ? G : null;
		const own = G && ! this.hot && G.kind !== 'token';
		if ( ! own ) { if ( this.goalG ) this.goalG.g.visible = false; return; }
		const kind = KINDS[ G.kind ] ? G.kind : 'food';
		if ( ! this.goalG ) this.goalG = this.pillar( kind, false, 0, 0, 0, 0.85 );
		const P = this.goalG;
		this.paint( P, kind, false );
		if ( ! P.g.visible || Math.abs( P.g.position.x - G.x ) > 0.5 || Math.abs( P.g.position.z - G.z ) > 0.5 || ( this.g.t - ( P.t || 0 ) ) > 2 ) {

			P.t = this.g.t;
			P.g.position.set( G.x, this.g.world.ground( G.x, G.z, this.g.world.height( G.x, G.z ) + 30 ), G.z );

		}

		P.g.visible = true;

	}

	isHot( e ) { const H = this.hot; return !! H && H.kind === e.kind && ( H.id !== undefined ? H.id === e.id : H.i === e.i ); }

	update() {

		const G = this.g, p = G.vehicle.pos, t = G.t, run = !! G.run;
		for ( const m of Object.values( this.mats ) ) m.beam.uniforms.uTime.value = t;
		for ( const v of this.views ) v.g.visible = Math.hypot( v.x - p.x, v.z - p.z ) < VIEW_SHOW;
		for ( const e of this.events ) {

			const d = Math.hypot( e.x - p.x, e.z - p.z );
			e.g.visible = ! run && d < EV_SHOW;
			if ( ! e.g.visible ) continue;
			// a start with no height in the data sits on the ground once the streets there are in
			if ( ! e.yOk && ( t - ( e.yt || - 9 ) ) > 2 ) { e.yt = t; e.g.position.y = G.world.ground( e.x, e.z, G.world.height( e.x, e.z ) + 30 ); }
			const s = this.isHot( e ) ? 1 : 0.78;
			if ( e.g.scale.x !== s ) e.g.scale.set( s, 1, s );

		}

		if ( this.goalG && run ) this.goalG.g.visible = false;

	}

	// what the labels show this frame: { x, y, z, kind, done, title, best, act, d, hot, max }
	labelItems() {

		const G = this.g, p = G.vehicle.pos, out = [];
		if ( G.cine ) return out;
		const run = !! G.run;
		if ( ! run ) {

			for ( const v of this.views ) {

				if ( ! v.g.visible ) continue;
				const d = Math.hypot( v.x - p.x, v.z - p.z );
				if ( d < LABEL.view ) out.push( { x: v.x, y: v.g.position.y, z: v.z, kind: 'view', done: v.done, title: v.name, act: KINDS.view.act, d, hot: this.isHot( { kind: 'view', i: v.i } ), max: LABEL.view } );

			}

			for ( const e of this.events ) {

				if ( ! e.g.visible ) continue;
				const d = Math.hypot( e.x - p.x, e.z - p.z ), hot = this.isHot( e );
				if ( d > ( hot ? LABEL.goal : LABEL.event ) ) continue;
				let best = null;
				for ( const id of e.ids ) { const b = G.best( id ); if ( b && ( ! best || b.t < best.t ) ) best = b; }
				out.push( { x: e.x, y: e.g.position.y, z: e.z, kind: e.kind, done: false, title: e.name, best: best ? best.t : null, act: e.act ? e.act : e.kind === 'drift' ? KINDS.drift.act : e.kind === 'jump' ? KINDS.jump.act : null, d, hot, max: hot ? LABEL.goal : LABEL.event } );

			}

		}

		const Q = this.goal;
		if ( Q && this.goalG && this.goalG.g.visible ) {

			const d = Math.hypot( Q.x - p.x, Q.z - p.z );
			if ( d < LABEL.goal ) out.push( { x: Q.x, y: this.goalG.g.position.y, z: Q.z, kind: this.goalG.kind, done: false, title: Q.name || Q.label, sub: Q.step ? Q.label : null, act: Q.sub && Q.step ? Q.sub : ( KINDS[ Q.kind ] || {} ).act, d, hot: true, max: LABEL.goal } );

		}

		return out;

	}

}

// ---------- labels ----------
const fmtD = d => d < 1000 ? Math.round( d / 10 ) * 10 + ' m' : ( d / 1000 ).toFixed( 1 ).replace( '.', ',' ) + ' km';
const fmtT = s => { const m = Math.floor( s / 60 ), r = s - m * 60; return m + ':' + ( r < 10 ? '0' : '' ) + r.toFixed( 2 ); };

export class BeaconLabels {

	constructor( parent = document.body ) {

		this.root = document.createElement( 'div' );
		this.root.id = 'beacons';
		parent.prepend( this.root );
		this.pool = [];
		this.v = new THREE.Vector3();
		this.T = 0;

	}

	el( i ) {

		if ( ! this.pool[ i ] ) {

			const e = document.createElement( 'div' );
			e.className = 'bk';
			e.innerHTML = '<span class="ic"></span><span class="tx"><small></small><b></b><em></em></span>';
			this.root.append( e );
			this.pool[ i ] = { e, ic: e.children[ 0 ], sm: e.querySelector( 'small' ), b: e.querySelector( 'b' ), em: e.querySelector( 'em' ), key: '', w: 0, h: 0, on: false };

		}

		return this.pool[ i ];

	}

	hide() { if ( this.root.style.display !== 'none' ) this.root.style.display = 'none'; }

	// items from Beacons.labelItems(); keyName: what starts an event ('Enter', the pad's D-pad, a tap)
	frame( camera, items, keyName, dt ) {

		this.root.style.display = '';
		this.T -= dt;
		const text = this.T <= 0; // words (distance) change at most 5 x a second
		if ( text ) this.T = 0.2;
		const W = innerWidth, H = innerHeight;
		items.sort( ( a, b ) => ( b.hot - a.hot ) || a.d - b.d );
		const placed = [];
		let n = 0;
		for ( const q of items ) {

			if ( n >= MAX_LABELS ) break;
			// fade: out close up (you are there and the start prompt speaks) and towards the far limit
			const a = Math.min( 1, ( q.d - 14 ) / 16, ( q.max - q.d ) / 25 );
			if ( a <= 0.02 ) continue;
			const full = q.d < NEAR_FULL;
			this.v.set( q.x, q.y + 4.5, q.z ).project( camera ); // low on the pillar, near the ground: not in the middle of the view
			if ( this.v.z > 1 || this.v.z < - 1 || Math.abs( this.v.x ) > 1.15 || Math.abs( this.v.y ) > 1.15 ) continue;
			const L = this.el( n ++ );
			const key = q.kind + ( q.done ? 'd' : '' ) + ( full ? 'f' : 'c' ) + ( q.hot ? 'h' : '' ) + q.title;
			if ( key !== L.key ) {

				L.key = key;
				L.e.dataset.k = q.done ? 'done' : q.kind;
				L.e.classList.toggle( 'full', full ); L.e.classList.toggle( 'hot', !! q.hot );
				L.ic.innerHTML = kindIcon( q.kind );
				L.b.textContent = q.title || t( KINDS[ q.kind ].name );
				L.w = 0;

			}

			if ( text || ! L.w ) {

				const kn = t( ( KINDS[ q.kind ] || KINDS.circuit ).name ).toUpperCase();
				L.sm.textContent = kn + ' · ' + fmtD( q.d ) + ( q.done ? ' · ✓' : '' );
				let act = '';
				if ( full ) {

					if ( q.sub ) act = q.sub + ( q.act ? ' · ' + q.act : '' );
					else if ( q.act ) act = t( q.act );
					else act = t( 'Sõida ringi, alusta: %k' ).replace( '%k', keyName ) + ( q.best ? ' · ' + t( 'Sinu parim' ) + ' ' + fmtT( q.best ) : '' );

				}

				if ( L.em.textContent !== act ) { L.em.textContent = act; L.w = 0; }
				if ( ! L.w ) { L.w = L.e.offsetWidth; L.h = L.e.offsetHeight; }

			}

			// screen position: bottom middle of the label on the pillar, moved up while it overlaps one placed before
			let x = ( this.v.x * 0.5 + 0.5 ) * W - L.w / 2, y = ( - this.v.y * 0.5 + 0.5 ) * H - L.h;
			x = Math.max( 6, Math.min( W - L.w - 6, x ) );
			for ( let k = 0; k < 4; k ++ ) {

				const o = placed.find( r => x < r.x + r.w && x + L.w > r.x && y < r.y + r.h && y + L.h > r.y );
				if ( ! o ) break;
				y = o.y - L.h - 4;

			}

			placed.push( { x, y, w: L.w, h: L.h } );
			L.e.style.transform = `translate(${x.toFixed( 0 )}px,${y.toFixed( 0 )}px)`;
			L.e.style.opacity = a.toFixed( 2 );
			if ( ! L.on ) { L.on = true; L.e.style.display = ''; }

		}

		for ( let i = n; i < this.pool.length; i ++ ) { const L = this.pool[ i ]; if ( L.on ) { L.on = false; L.e.style.display = 'none'; } }

	}

}
