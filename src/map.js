// 2D map from the Maa- ja Ruumiamet tile service (orthophoto + street names), drawn on a canvas.
// Used twice: the small heading-up minimap in the HUD, and the full-screen map (M) where a click teleports the car.
import { ORIGIN_E, ORIGIN_N } from './world.js';
import { AREA_EN, areaAt, inArea } from './area.js';

const TMS = 'https://tiles.maaamet.ee/tm/tms/1.0.0/';
const GRID_E = 40500, GRID_N = 5993000, RES0 = 4000; // L-EST tile grid: origin and m/px at zoom 0
const MAXZ = 14;

const cache = new Map();
let gen = 0; // bumps whenever a tile becomes drawable, so cached maps know to redraw
export const tileGen = () => gen;
function tile( layer, z, x, y, pin = false ) {

	const key = layer + z + '/' + x + '/' + y;
	const now = performance.now();
	let t = cache.get( key );
	// a tile that failed to load is asked for again after a moment (it used to stay blank for good)
	if ( t && t.fail && now - t.fail > 2500 ) { t.dead = true; cache.delete( key ); t = null; }
	if ( ! t ) {

		if ( cache.size >= 520 ) {

			// drop the least recently used third (never what was drawn in the last 2 s, never the pinned overview)
			const list = [ ...cache.entries() ].filter( e => ! e[ 1 ].pin && now - e[ 1 ].used > 2000 ).sort( ( a, b ) => a[ 1 ].used - b[ 1 ].used ).slice( 0, 170 );
			for ( const [ k, v ] of list ) { v.dead = true; v.img.removeAttribute( 'src' ); cache.delete( k ); }

		}

		t = { img: new Image(), ok: false, used: now, dead: false, pin, fail: 0 };
		t.img.crossOrigin = 'anonymous';
		t.img.decoding = 'async';
		const ready = () => { if ( ! t.dead && ! t.ok && t.img.naturalWidth ) { t.ok = true; gen ++; } };
		// decode off the main thread before the first drawImage, otherwise each new tile stalls a frame.
		// A decode() that is refused must not leave a loaded tile blank, so the load event counts as well.
		t.img.onload = () => { if ( t.img.decode ) t.img.decode().then( ready, ready ); else ready(); };
		t.img.onerror = () => { if ( ! t.dead ) t.fail = performance.now(); };
		t.img.src = TMS + layer + '/' + z + '/' + x + '/' + y + ( layer === 'foto' ? '.jpg' : '.png' );
		cache.set( key, t );

	}

	if ( pin ) t.pin = true;
	t.used = now;
	return t;

}

// The whole play area as coarse photo tiles, kept for good: a map that opens over streets whose sharp tiles
// are still on their way shows this overview at once instead of a blank green sheet.
const OVERVIEW_Z = 8;
export function warmOverview( E, N, R ) {

	const tileM = RES0 / 2 ** OVERVIEW_Z * 256;
	const x0 = Math.floor( ( E - R - GRID_E ) / tileM ), x1 = Math.floor( ( E + R - GRID_E ) / tileM );
	const y0 = Math.floor( ( N - R - GRID_N ) / tileM ), y1 = Math.floor( ( N + R - GRID_N ) / tileM );
	for ( let y = y0; y <= y1; y ++ ) for ( let x = x0; x <= x1; x ++ ) tile( 'foto', OVERVIEW_Z, x, y, true );

}

export class TileMap {

	constructor( canvas, { labels = true, rotate = false } = {} ) {

		this.canvas = canvas;
		this.ctx = canvas.getContext( '2d' );
		this.labels = labels;
		this.rotate = rotate;
		this.E = ORIGIN_E; this.N = ORIGIN_N; // view centre (L-EST metres)
		this.mpp = 2; // metres per CSS pixel
		this.heading = 0; // radians, for heading-up maps
		this.car = null; // { E, N, yaw }
		this.places = [];
		this.cursor = false;
		this.bound = 0; // set: the map is grey outside the play area (src/area.js)

	}

	resize() {

		const r = { width: this.canvas.offsetWidth, height: this.canvas.offsetHeight }, d = Math.min( 2, window.devicePixelRatio || 1 );
		const w = Math.max( 1, Math.round( r.width * d ) ), h = Math.max( 1, Math.round( r.height * d ) );
		if ( this.canvas.width !== w || this.canvas.height !== h ) { this.canvas.width = w; this.canvas.height = h; }
		this.dpr = d; this.w = r.width; this.h = r.height;

	}

	// CSS pixel inside the canvas -> L-EST
	toEN( px, py ) {

		if ( ! this.w ) this.resize(); // asked before the first draw (a pad panning a map that has just opened)
		let dx = ( px - this.w / 2 ) * this.mpp, dy = ( py - this.h / 2 ) * this.mpp;
		if ( this.rotate ) { const c = Math.cos( this.heading ), s = Math.sin( this.heading ); [ dx, dy ] = [ dx * c - dy * s, dx * s + dy * c ]; }
		return { E: this.E + dx, N: this.N - dy };

	}

	draw() {

		this.resize();
		const ctx = this.ctx, d = this.dpr, W = this.w, H = this.h;
		ctx.setTransform( 1, 0, 0, 1, 0, 0 );
		ctx.fillStyle = '#5d6a52';
		ctx.fillRect( 0, 0, this.canvas.width, this.canvas.height );
		// zoom level whose pixels are about the size of a screen pixel
		const z = Math.max( 5, Math.min( MAXZ, Math.ceil( Math.log2( RES0 / ( this.mpp / d ) ) - 0.25 ) ) );
		const tileM = RES0 / 2 ** z * 256;
		const k = 1 / this.mpp; // CSS px per metre
		ctx.setTransform( d, 0, 0, d, 0, 0 );
		ctx.translate( W / 2, H / 2 );
		if ( this.rotate ) ctx.rotate( - this.heading );
		// tiles under the view (a rotated map needs the circle through its corners), nearest to the centre first:
		// what you look at arrives before the edges
		const RX = ( this.rotate ? Math.hypot( W, H ) : W ) / 2 * this.mpp, RY = ( this.rotate ? Math.hypot( W, H ) : H ) / 2 * this.mpp;
		const tx0 = Math.floor( ( this.E - RX - GRID_E ) / tileM ), tx1 = Math.floor( ( this.E + RX - GRID_E ) / tileM );
		const ty0 = Math.floor( ( this.N - RY - GRID_N ) / tileM ), ty1 = Math.floor( ( this.N + RY - GRID_N ) / tileM );
		const order = [];
		const fx = ( this.E - GRID_E ) / tileM - 0.5, fy = ( this.N - GRID_N ) / tileM - 0.5;
		for ( let ty = ty0; ty <= ty1; ty ++ ) for ( let tx = tx0; tx <= tx1; tx ++ ) order.push( [ ( tx - fx ) ** 2 + ( ty - fy ) ** 2, tx, ty ] );
		order.sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
		ctx.imageSmoothingEnabled = true;
		for ( const layer of this.labels ? [ 'foto', 'hybriid' ] : [ 'foto' ] ) {

			for ( const [ , tx, ty ] of order ) {

				const e0 = GRID_E + tx * tileM, n1 = GRID_N + ( ty + 1 ) * tileM;
				const x = ( e0 - this.E ) * k, y = ( this.N - n1 ) * k, s = tileM * k;
				// street names wait until the photo under them is asked for: the photo is what the map is read by
				if ( layer === 'hybriid' ) { const f = cache.get( 'foto' + z + '/' + tx + '/' + ty ); if ( ! f || ! f.ok ) continue; }
				const t = tile( layer, z, tx, ty );
				if ( t.ok ) { ctx.drawImage( t.img, x, y, s + 0.6, s + 0.6 ); continue; }
				if ( layer !== 'foto' ) continue;
				// not loaded yet: a scaled-up parent tile keeps the map from flashing
				for ( let up = 1; z - up >= 5; up ++ ) {

					const pz = z - up, pM = RES0 / 2 ** pz * 256;
					const px = Math.floor( ( e0 + 1 - GRID_E ) / pM ), py = Math.floor( ( n1 - 1 - GRID_N ) / pM );
					const p = cache.get( 'foto' + pz + '/' + px + '/' + py );
					if ( ! p || ! p.ok || p.dead ) { if ( up === 2 ) tile( 'foto', pz, px, py ); continue; } // one coarser level is fetched as a stand-in; the pinned overview is already there
					p.used = performance.now();
					const f = 256 / 2 ** up, sx = ( e0 - ( GRID_E + px * pM ) ) / pM * 256, sy = ( ( GRID_N + ( py + 1 ) * pM ) - n1 ) / pM * 256;
					ctx.drawImage( p.img, sx, sy, f, f, x, y, s + 0.6, s + 0.6 );
					break;

				}

			}

		}

		// outside the play area the map is grey and dimmed, with the border drawn: what is in colour can be driven
		if ( this.bound ) {

			const D = Math.hypot( W, H ), here = areaAt( this.E - ORIGIN_E, - ( this.N - ORIGIN_N ) );
			const border = () => { ctx.beginPath(); AREA_EN.forEach( ( [ e, n ], i ) => ctx[ i ? 'lineTo' : 'moveTo' ]( ( e - this.E ) * k, ( this.N - n ) * k ) ); ctx.closePath(); };
			if ( ! here.inside || here.d * k < D / 2 ) {

				ctx.save();
				border(); ctx.rect( - D, - D, 2 * D, 2 * D ); ctx.clip( 'evenodd' );
				ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = '#808080'; ctx.fillRect( - D, - D, 2 * D, 2 * D );
				ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(22,24,28,.5)'; ctx.fillRect( - D, - D, 2 * D, 2 * D );
				ctx.restore();
				border();
				ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(13,16,22,.75)'; ctx.stroke();
				ctx.lineWidth = 2.5; ctx.strokeStyle = '#e0442e'; ctx.setLineDash( [ 12, 8 ] ); ctx.stroke(); ctx.setLineDash( [] );

			}

		}

		// drift zones: the area where slides score
		// (since 6 Dec 2026 real outlines: car parks, junctions, port yards; { rings in E / N, name, E, N, r })
		for ( const z of this.zones || [] ) {

			const x = ( z.E - this.E ) * k, y = ( this.N - z.N ) * k, r = z.r * k;
			if ( x < - r || y < - r || x > this.w + r || y > this.h + r ) continue;
			ctx.beginPath();
			if ( r < 5 ) ctx.arc( x, y, 5, 0, 7 );
			else for ( const R of z.rings ) { for ( let i = 0; i < R.length; i += 2 ) { const px = ( R[ i ] - this.E ) * k, py = ( this.N - R[ i + 1 ] ) * k; if ( i ) ctx.lineTo( px, py ); else ctx.moveTo( px, py ); } ctx.closePath(); }
			ctx.fillStyle = 'rgba(255,79,154,.2)'; ctx.fill( 'evenodd' );
			ctx.strokeStyle = 'rgba(255,79,154,.95)'; ctx.lineWidth = 2; ctx.setLineDash( [ 7, 5 ] ); ctx.stroke(); ctx.setLineDash( [] );
			if ( r > 14 ) { ctx.font = '600 12px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText( 'DRIFT', x, y + 4 ); ctx.fillStyle = '#ffc2dc'; ctx.fillText( 'DRIFT', x, y + 4 ); }

		}

		// the route of the running mode: blue, so it stands out from the yellow streets of the map,
		// with white dashes that flow the way you drive
		const now = performance.now() / 1000;
		if ( this.route && this.route.length > 3 ) {

			const R = this.route;
			ctx.lineJoin = 'round'; ctx.lineCap = 'round';
			const path = () => { ctx.beginPath(); for ( let q = 0; q < R.length; q += 2 ) { const x = ( R[ q ] - this.E ) * k, y = ( this.N - R[ q + 1 ] ) * k; if ( q ) ctx.lineTo( x, y ); else ctx.moveTo( x, y ); } };
			for ( const [ wd, col ] of [ [ 9, 'rgba(8,12,24,.85)' ], [ 5.5, '#19a3ff' ] ] ) { ctx.lineWidth = wd; ctx.strokeStyle = col; path(); ctx.stroke(); }
			ctx.lineWidth = 2.6; ctx.strokeStyle = '#fff'; ctx.setLineDash( [ 9, 21 ] ); ctx.lineDashOffset = - now * 46; path(); ctx.stroke();
			ctx.setLineDash( [] ); ctx.lineDashOffset = 0;

		}

		// markers (start, finish, next gate); the pulsing ones are the ones to find
		for ( const m of this.marks || [] ) {

			const x = ( m.E - this.E ) * k, y = ( this.N - m.N ) * k, r = m.r || 7;
			if ( m.pulse ) for ( const ph of [ 0, 0.5 ] ) { const f = ( now * 0.8 + ph ) % 1; ctx.strokeStyle = m.color || '#e0442e'; ctx.globalAlpha = 1 - f; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc( x, y, r + f * 26, 0, 7 ); ctx.stroke(); ctx.globalAlpha = 1; }
			ctx.fillStyle = m.color || '#e0442e'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
			ctx.beginPath(); ctx.arc( x, y, r, 0, 7 ); ctx.fill(); ctx.stroke();
			if ( m.label ) { ctx.font = '600 15px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText( m.label, x, y - r - 6 ); ctx.fillStyle = '#fff'; ctx.fillText( m.label, x, y - r - 6 ); }

		}

		// Tallinn badges near the car (minimap, within ~300 m): a small blue-and-white disc like the hologram on the road
		for ( const q of this.tokens || [] ) {

			const x = ( q.E - this.E ) * k, y = ( this.N - q.N ) * k;
			const f = 0.5 + 0.5 * Math.sin( now * 4 + q.E );
			ctx.globalAlpha = 0.35 + 0.35 * f; ctx.fillStyle = '#2c9bff'; ctx.beginPath(); ctx.arc( x, y, 9 + f * 3, 0, 7 ); ctx.fill(); ctx.globalAlpha = 1;
			ctx.fillStyle = '#1d5fd0'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc( x, y, 6, 0, 7 ); ctx.fill(); ctx.stroke();
			ctx.fillStyle = '#fff'; ctx.fillRect( x - 2.5, y - 1, 5, 2 );

		}

		// fuel stations: a small square, yellow until the player has filled up there, grey after
		for ( const q of this.fuel || [] ) {

			const x = ( q.E - this.E ) * k, y = ( this.N - q.N ) * k;
			if ( Math.abs( x ) > this.w / 2 + 10 || Math.abs( y ) > this.h / 2 + 10 ) continue;
			ctx.fillStyle = q.done ? '#8a8f98' : '#ffb400'; ctx.strokeStyle = q.done ? 'rgba(255,255,255,.7)' : '#fff'; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.rect( x - 5, y - 5, 10, 10 ); ctx.fill(); ctx.stroke();
			ctx.fillStyle = q.done ? '#e6e8ec' : '#111'; ctx.fillRect( x - 2, y - 2.5, 4, 5 );

		}

		// food places (career.js "Kõht tühi"): an orange disc with a white bun, grey once ordered from
		for ( const q of this.food || [] ) {

			const x = ( q.E - this.E ) * k, y = ( this.N - q.N ) * k;
			if ( Math.abs( x ) > this.w / 2 + 10 || Math.abs( y ) > this.h / 2 + 10 ) continue;
			ctx.fillStyle = q.done ? '#8a8f98' : '#ff7a1a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.arc( x, y, 5.5, 0, 7 ); ctx.fill(); ctx.stroke();
			ctx.fillStyle = '#fff'; ctx.fillRect( x - 3, y - 1.5, 6, 1.2 ); ctx.fillRect( x - 3, y + 0.6, 6, 1.2 );

		}

		// event starts and viewpoints in their kind's colour (src/kinds.js), each with its own white mark so colour is not the
		// only cue: circuit a ring, gymkhana a cone, sprint a flag-arrow, drift a swirl, viewpoint a dot (grey once visited)
		for ( const q of this.events || [] ) {

			const x = ( q.E - this.E ) * k, y = ( this.N - q.N ) * k;
			if ( Math.abs( x ) > this.w / 2 + 12 || Math.abs( y ) > this.h / 2 + 12 ) continue;
			const r = q.r || 7;
			ctx.fillStyle = q.col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.arc( x, y, r, 0, 7 ); ctx.fill(); ctx.stroke();
			ctx.fillStyle = ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.beginPath();
			const u = r * 0.5;
			switch ( q.kind ) {

				case 'circuit': ctx.arc( x, y, u, 0, 7 ); ctx.stroke(); break;
				case 'gym': ctx.moveTo( x, y - u ); ctx.lineTo( x + u * 0.8, y + u * 0.8 ); ctx.lineTo( x - u * 0.8, y + u * 0.8 ); ctx.closePath(); ctx.fill(); break;
				case 'sprint': ctx.moveTo( x - u * 0.7, y - u ); ctx.lineTo( x + u, y ); ctx.lineTo( x - u * 0.7, y + u ); ctx.closePath(); ctx.fill(); break;
				case 'drift': ctx.arc( x, y, u, 0.4, 4.6 ); ctx.stroke(); break;
				default: ctx.arc( x, y, u * 0.55, 0, 7 ); ctx.fill();

			}

			if ( q.label && this.mpp < 6 ) { ctx.font = '600 13px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText( q.label, x, y - r - 5 ); ctx.fillStyle = '#fff'; ctx.fillText( q.label, x, y - r - 5 ); }

		}

		// the career's next goal (minimap): a diamond in the goal's colour (the HUD arrow shows the way when it is off the map)
		if ( this.goal ) {

			const x = ( this.goal.E - this.E ) * k, y = ( this.N - this.goal.N ) * k;
			ctx.save(); ctx.translate( x, y ); ctx.rotate( Math.PI / 4 );
			ctx.fillStyle = this.goal.col || '#ffd400'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2.5;
			ctx.fillRect( - 6, - 6, 12, 12 ); ctx.strokeRect( - 6, - 6, 12, 12 );
			ctx.restore();

		}

		// badges still to find, district by district (big map)
		for ( const q of this.districts || [] ) {

			const x = ( q.E - this.E ) * k, y = ( this.N - q.N ) * k;
			if ( Math.abs( x ) > this.w / 2 + 80 || Math.abs( y ) > this.h / 2 + 30 ) continue; // the canvas origin is the centre of the map
			const txt = q.label || q.name.toUpperCase() + '  ' + ( q.left ? q.left : '✓' );
			ctx.font = '600 14px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center';
			const w = ctx.measureText( txt ).width + 30;
			ctx.fillStyle = q.left ? 'rgba(13,16,22,.82)' : 'rgba(20,60,32,.82)'; ctx.strokeStyle = q.left ? '#2c9bff' : '#3ecf6a'; ctx.lineWidth = 1.5;
			ctx.beginPath(); ctx.roundRect( x - w / 2, y - 12, w, 24, 12 ); ctx.fill(); ctx.stroke();
			ctx.fillStyle = q.left ? '#1d5fd0' : '#3ecf6a'; ctx.beginPath(); ctx.arc( x - w / 2 + 12, y, 6, 0, 7 ); ctx.fill();
			ctx.fillStyle = '#fff'; ctx.fillText( txt, x + 7, y + 5 );

		}

		// places
		ctx.font = '600 13px "Barlow Condensed", sans-serif';
		ctx.textAlign = 'center';
		for ( const p of this.places ) {

			const x = ( p.E - this.E ) * k, y = ( this.N - p.N ) * k;
			ctx.save(); ctx.translate( x, y ); if ( this.rotate ) ctx.rotate( this.heading );
			ctx.fillStyle = '#e63b2e'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
			ctx.beginPath(); ctx.arc( 0, 0, 5, 0, 7 ); ctx.fill(); ctx.stroke();
			ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText( p.name.toUpperCase(), 0, - 10 );
			ctx.fillStyle = '#fff'; ctx.fillText( p.name.toUpperCase(), 0, - 10 );
			ctx.restore();

		}

		// the car: an arrow with a short tail along its heading (Martin, 7 Dec 2026: the plain triangle did not say which way was forward)
		if ( this.car ) {

			const x = ( this.car.E - this.E ) * k, y = ( this.N - this.car.N ) * k;
			ctx.save(); ctx.translate( x, y ); ctx.rotate( Math.PI - this.car.yaw );
			const sc = this.rotate ? 1 : 1.25;
			ctx.scale( sc, sc );
			ctx.beginPath(); ctx.moveTo( 0, - 13 ); ctx.lineTo( 10, - 1.5 ); ctx.lineTo( 3.6, - 1.5 ); ctx.lineTo( 3.6, 12 ); ctx.lineTo( - 3.6, 12 ); ctx.lineTo( - 3.6, - 1.5 ); ctx.lineTo( - 10, - 1.5 ); ctx.closePath(); // a real arrow with a tail: which end is the nose is clear
			ctx.fillStyle = '#ffb400'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
			ctx.restore();

		}

		ctx.setTransform( d, 0, 0, d, 0, 0 );
		if ( this.cursor ) {

			ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
			ctx.beginPath(); ctx.moveTo( W / 2 - 14, H / 2 ); ctx.lineTo( W / 2 - 4, H / 2 ); ctx.moveTo( W / 2 + 4, H / 2 ); ctx.lineTo( W / 2 + 14, H / 2 );
			ctx.moveTo( W / 2, H / 2 - 14 ); ctx.lineTo( W / 2, H / 2 - 4 ); ctx.moveTo( W / 2, H / 2 + 4 ); ctx.lineTo( W / 2, H / 2 + 14 ); ctx.stroke();
			ctx.shadowBlur = 0;

		}

	}

		// show all of these L-EST points with some air around them
	fit( pts, pad = 1.3 ) {

		this.resize();
		let e0 = Infinity, e1 = - Infinity, n0 = Infinity, n1 = - Infinity;
		for ( let q = 0; q < pts.length; q += 2 ) { e0 = Math.min( e0, pts[ q ] ); e1 = Math.max( e1, pts[ q ] ); n0 = Math.min( n0, pts[ q + 1 ] ); n1 = Math.max( n1, pts[ q + 1 ] ); }
		this.E = ( e0 + e1 ) / 2; this.N = ( n0 + n1 ) / 2;
		this.mpp = Math.max( 1.2, ( e1 - e0 ) / Math.max( 50, this.w ) * pad, ( n1 - n0 ) / Math.max( 50, this.h ) * pad );

	}

	inside( E, N ) { return ! this.bound || inArea( E - ORIGIN_E, - ( N - ORIGIN_N ) ); }

	zoomAt( f, px = this.w / 2, py = this.h / 2 ) {

		if ( ! this.w ) { this.resize(); if ( arguments.length < 2 ) { px = this.w / 2; py = this.h / 2; } }
		const a = this.toEN( px, py );
		this.mpp = Math.max( 0.18, Math.min( 40, this.mpp * f ) );
		const b = this.toEN( px, py );
		this.E += a.E - b.E; this.N += a.N - b.N;

	}

	pan( dx, dy ) {

		if ( ! this.w ) this.resize();
		const p = this.toEN( this.w / 2 - dx, this.h / 2 - dy );
		if ( isFinite( p.E ) && isFinite( p.N ) ) { this.E = p.E; this.N = p.N; }

	}

}

export const worldToEN = ( x, z ) => ( { E: x + ORIGIN_E, N: - z + ORIGIN_N } );
export const enToWorld = ( E, N ) => ( { x: E - ORIGIN_E, z: - ( N - ORIGIN_N ) } );
