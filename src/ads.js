import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nextIdle } from './idle.js';
import { stagger } from './reveal.js';

// Outdoor adverts (9 Dec 2026, Martin: put his album "Pillerkaar" by Lil Pilla Palla up on billboards, bus stops and LED screens
// round the city, visible here and there but never dominating, readable, and easy to swap for another picture later).
//
// Where: the real advertising sites of Tallinn as OpenStreetMap maps them (public/ads/places.json, scripts/ads/build-ads.py):
// 6 x 3 m billboards on one pole, the big JCDecaux LED screens, upright LED screens in the centre, JCDecaux city-light showcases,
// poster columns. Plus the game's own bus shelters (the advert box at the end of every shelter, roads.js prop 3) and litter bins
// (prop 6, a 30 x 30 cm sticker): roads.js calls `furniture()` when it builds a chunk's street furniture.
// What: public/ads/campaign.json. Every site draws a number from its OSM id (or position) and shows a campaign when the number
// falls inside that campaign's share for the site's kind, so only a part of the sites carry an advert and the same site always
// shows the same one. Sites without a campaign are not built at all (no rows of blank boards). Pictures are
// public/ads/<campaign>/<format>.webp (scripts/ads/make-creatives.py makes them from a media pack); `version` busts the cache.
// Built per 250 m cell near the car after a drawn frame (idle.js), staggered in (reveal.js): one mesh for the steel and frames
// (vertex colours) plus one per picture a cell. Poles, columns and showcases are solid.

const CELL = 250, BUILD_R = 700, DROP_R = 950;
const FORMATS = [ 'billboard', 'citylight', 'poster', 'wide', 'tall', 'sticker' ];
// how bright a picture is on its own: printed paper a little, back-lit city-lights more, LED screens most (summer noon)
const GLOW = { billboard: 0.16, poster: 0.12, sticker: 0.08, citylight: 0.5, wide: 0.9, tall: 0.9 };
// the kind of a site as campaign.json's `share` names it
const SHARE = { b: 'billboard', w: 'led', t: 'led', c: 'showcase', k: 'column', 3: 'shelter', 6: 'bin' };
const STEEL = 0x8a8f94, DARK = 0x2b2e31, BEZEL = 0x15171a;

// a number in [ 0, 1 ) from a string: the same site always draws the same number
function draw( s ) { let h = 2166136261; for ( let i = 0; i < s.length; i ++ ) { h ^= s.charCodeAt( i ); h = Math.imul( h, 16777619 ); } h ^= h >>> 13; h = Math.imul( h, 1274126177 ); return ( ( h ^ ( h >>> 16 ) ) >>> 0 ) / 4294967296; }

function paint( g, color ) {

	g = g.index ? g.toNonIndexed() : g; g.deleteAttribute( 'uv' );
	const c = new THREE.Color( color ), n = g.attributes.position.count, a = new Float32Array( n * 3 );
	for ( let i = 0; i < n; i ++ ) { a[ i * 3 ] = c.r; a[ i * 3 + 1 ] = c.g; a[ i * 3 + 2 ] = c.b; }
	g.setAttribute( 'color', new THREE.BufferAttribute( a, 3 ) ); return g;

}

// a piece of steel in the site's own frame ( x across the face, y up, z out of the front face ), then turned and placed
const piece = ( g, color, x, y, z ) => { g.translate( x, y, z ); return paint( g, color ); };
const box = ( w, h, d, color, x, y, z ) => piece( new THREE.BoxGeometry( w, h, d ), color, x, y, z );
const cyl = ( r, h, color, x, y, z, seg = 12 ) => piece( new THREE.CylinderGeometry( r, r, h, seg ), color, x, y, z );

// a picture quad in the site frame: centre ( 0, cy, cz ), w x h, facing +z (back = facing -z, mirrored so it reads from behind)
function face( out, cy, cz, w, h, back = false ) {

	const s = back ? - 1 : 1, a = w / 2, b = h / 2, n = out.pos.length / 3;
	out.pos.push( - a * s, cy - b, cz, a * s, cy - b, cz, a * s, cy + b, cz, - a * s, cy + b, cz );
	out.nor.push( 0, 0, s, 0, 0, s, 0, 0, s, 0, 0, s );
	out.uv.push( 0, 0, 1, 0, 1, 1, 0, 1 );
	out.idx.push( n, n + 1, n + 2, n, n + 2, n + 3 );

}

// a picture bent round a column of radius r: centred on angle a0 (0 = +z), w wide along the surface, from y0 to y0 + h
function wrap( out, r, a0, y0, w, h, seg = 8 ) {

	const n = out.pos.length / 3, span = w / r;
	for ( let i = 0; i <= seg; i ++ ) {

		const a = a0 - span / 2 + span * i / seg, sx = Math.sin( a ), sz = Math.cos( a ), u = i / seg;
		out.pos.push( sx * r, y0, sz * r, sx * r, y0 + h, sz * r ); out.nor.push( sx, 0, sz, sx, 0, sz ); out.uv.push( u, 0, u, 1 );

	}

	for ( let i = 0; i < seg; i ++ ) { const k = n + i * 2; out.idx.push( k, k + 2, k + 3, k, k + 3, k + 1 ); }

}

function quadGeo( out ) {

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( out.pos, 3 ) );
	g.setAttribute( 'normal', new THREE.Float32BufferAttribute( out.nor, 3 ) );
	g.setAttribute( 'uv', new THREE.Float32BufferAttribute( out.uv, 2 ) );
	g.setIndex( out.idx ); return g;

}

const blank = () => ( { pos: [], nor: [], uv: [], idx: [] } );

// the picture on a bus shelter's advert box (props.js model 3: box centred at x -2.0, y 1.2, z -0.08, 0.18 thick, 1.08 deep,
// 1.8 high): one face on the outer end (looks along -x, seen by the traffic coming) and one on the inner side (+x, the waiting
// people), 1.04 x 1.54 m, the city-light's own proportions
function shelterGeo() {

	const o = blank(), w = 1.04, h = 1.54, y = 1.22, z = - 0.08;
	for ( const [ x, s ] of [ [ - 2.0 - 0.093, - 1 ], [ - 2.0 + 0.093, 1 ] ] ) {

		const n = o.pos.length / 3, a = w / 2, b = h / 2;
		// facing s along x: the viewer's right is ( 0, 0, -s )
		o.pos.push( x, y - b, z + a * s, x, y - b, z - a * s, x, y + b, z - a * s, x, y + b, z + a * s );
		o.nor.push( s, 0, 0, s, 0, 0, s, 0, 0, s, 0, 0 );
		// the outer face came out upside down in the game (Martin, 10 Dec 2026): its picture is turned the other way up
		if ( s < 0 ) o.uv.push( 0, 1, 1, 1, 1, 0, 0, 0 ); else o.uv.push( 0, 0, 1, 0, 1, 1, 0, 1 ); o.idx.push( n, n + 1, n + 2, n, n + 2, n + 3 );

	}

	return quadGeo( o );

}

// a 30 x 30 cm sticker on a litter bin (props.js model 6: a cylinder 0.85 m high, radius 0.2 at the foot, 0.24 at the top)
function binGeo() {

	const o = blank(), seg = 8, y0 = 0.4, y1 = 0.7, rAt = y => 0.2 + 0.04 * y / 0.85 + 0.004;
	const span = 0.3 / rAt( 0.55 ), n = 0;
	for ( let i = 0; i <= seg; i ++ ) {

		const a = - span / 2 + span * i / seg, sx = Math.sin( a ), sz = Math.cos( a ), u = i / seg;
		o.pos.push( sx * rAt( y0 ), y0, sz * rAt( y0 ), sx * rAt( y1 ), y1, sz * rAt( y1 ) ); o.nor.push( sx, 0, sz, sx, 0, sz ); o.uv.push( u, 0, u, 1 );

	}

	for ( let i = 0; i < seg; i ++ ) { const k = n + i * 2; o.idx.push( k, k + 2, k + 3, k, k + 3, k + 1 ); }
	return quadGeo( o );

}

export class Ads {

	constructor( world, scene ) {

		this.world = world; this.scene = scene; this.cells = new Map(); this.busy = false; this.t = 0;
		this.group = new THREE.Group(); this.group.name = 'ads'; scene.add( this.group );
		this.camps = []; this.version = '0'; this.mats = new Map(); this.posts = new Map(); this.ready = false;
		this.loader = new THREE.TextureLoader();
		this.load = Promise.all( [
			fetch( './ads/campaign.json', { cache: 'no-cache' } ).then( r => r.ok ? r.json() : null ),
			fetch( './ads/places.json' ).then( r => r.ok ? r.json() : null ),
		] ).then( ( [ C, P ] ) => {

			if ( ! C || ! P ) return;
			this.version = C.version || '0';
			const today = new Date().toISOString().slice( 0, 10 );
			this.camps = ( C.campaigns || [] ).filter( c => c.on !== false && c.id && ( ! c.from || c.from <= today ) && ( ! c.to || today <= c.to ) );
			// the pictures load now (six small files a campaign), so a site never comes up black
			for ( const c of this.camps ) for ( const f of FORMATS ) this.mat( c.id, f );
			for ( const p of P.p || [] ) {

				const camp = this.pick( p[ 1 ], p[ 0 ] );
				if ( ! camp ) continue;
				const [ , kind, x, z, yaw, sides ] = p, k = Math.floor( x / CELL ) + '_' + Math.floor( z / CELL );
				let c = this.cells.get( k );
				if ( ! c ) this.cells.set( k, c = { x: ( Math.floor( x / CELL ) + 0.5 ) * CELL, z: ( Math.floor( z / CELL ) + 0.5 ) * CELL, list: [], group: null } );
				c.list.push( { kind, x, z, yaw, sides, camp } );

			}

			this.ready = true;

		} ).catch( () => {} );
		this.hook();

	}

	// which campaign a site shows, or null: the site's number against the campaigns' shares for its kind, in list order
	pick( kind, id ) {

		const key = SHARE[ kind ];
		let u = draw( kind + ':' + id ), acc = 0;
		for ( const c of this.camps ) { acc += ( c.share && c.share[ key ] ) || 0; if ( u < acc ) return c.id; }
		return null;

	}

	mat( camp, fmt ) {

		const k = camp + '/' + fmt;
		let m = this.mats.get( k );
		if ( m ) return m;
		const t = this.loader.load( './ads/' + camp + '/' + fmt + '.webp?v=' + encodeURIComponent( this.version ) );
		t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
		const led = fmt === 'wide' || fmt === 'tall';
		m = new THREE.MeshLambertMaterial( { map: t, color: led ? 0x5a5a5a : 0xffffff, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: GLOW[ fmt ],
			polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2 } );
		m.name = 'ad-' + k;
		this.mats.set( k, m );
		return m;

	}

	// poles, columns and showcases stop a car (world.treesNear, as the raceway's posts do)
	hook() {

		const W = this.world, me = this, near = W.treesNear.bind( W );
		W.treesNear = ( x, z, r, out = [] ) => {

			near( x, z, r, out );
			const a = Math.floor( ( x - r ) / 16 ), b = Math.floor( ( x + r ) / 16 ), c = Math.floor( ( z - r ) / 16 ), d = Math.floor( ( z + r ) / 16 );
			for ( let i = a; i <= b; i ++ ) for ( let j = c; j <= d; j ++ ) { const cell = me.posts.get( i + ',' + j ); if ( cell ) for ( const p of cell ) if ( Math.abs( p.x - x ) < r && Math.abs( p.z - z ) < r ) out.push( p ); }
			return out;

		};

	}

	post( c, x, z, y, h, r ) {

		const k = Math.floor( x / 16 ) + ',' + Math.floor( z / 16 ); let l = this.posts.get( k ); if ( ! l ) this.posts.set( k, l = [] );
		const p = { type: - 1, solid: true, x, z, y, h, r, fallen: false, fell() {} };
		l.push( p ); ( c.posts || ( c.posts = [] ) ).push( [ k, p ] );

	}

	update( dt, x, z ) {

		this.t += dt;
		if ( this.t < 0.5 || ! this.ready ) return;
		this.t = 0;
		let best = null, bd = BUILD_R;
		for ( const c of this.cells.values() ) {

			const d = Math.hypot( c.x - x, c.z - z );
			if ( c.group && d > DROP_R ) { this.drop( c ); continue; }
			if ( ! c.group && d < bd ) { bd = d; best = c; }

		}

		if ( best && ! this.busy ) { this.busy = true; nextIdle().then( () => { try { if ( ! best.group ) this.build( best ); } finally { this.busy = false; } } ); }

	}

	drop( c ) {

		this.group.remove( c.group );
		c.group.traverse( o => { if ( o.isMesh ) o.geometry.dispose(); } ); // materials and pictures are shared: kept
		c.group = null;
		for ( const [ k, p ] of c.posts || [] ) { const l = this.posts.get( k ); if ( l ) { const i = l.indexOf( p ); if ( i >= 0 ) l.splice( i, 1 ); if ( ! l.length ) this.posts.delete( k ); } }
		c.posts = [];

	}

	ground( x, z ) { const W = this.world, h = W.height( x, z ); return W.ground( x, z, h + 3 ); }

	build( c ) {

		const steel = [], faces = new Map(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), UP = new THREE.Vector3( 0, 1, 0 );
		const F = ( camp, fmt ) => { const k = camp + '/' + fmt; let o = faces.get( k ); if ( ! o ) faces.set( k, o = { camp, fmt, parts: [] } ); return o.parts; };
		for ( const s of c.list ) {

			// the lowest ground under the site's foot: a pole on a slope stands in it, not on its top
			let y = Infinity;
			for ( const [ dx, dz ] of [ [ 0, 0 ], [ 0.6, 0 ], [ - 0.6, 0 ], [ 0, 0.6 ], [ 0, - 0.6 ] ] ) y = Math.min( y, this.ground( s.x + dx, s.z + dz ) );
			if ( ! isFinite( y ) ) continue;
			q.setFromAxisAngle( UP, s.yaw ); m.compose( new THREE.Vector3( s.x, y, s.z ), q, new THREE.Vector3( 1, 1, 1 ) );
			const own = [], pic = blank(), two = s.sides >= 2;
			let fmt;
			if ( s.kind === 'b' ) {

				// a 6 x 3 m board on one pole (Megameedia / Clear Channel): panel from 3.6 to 6.8 m, lamps over the front
				fmt = 'billboard';
				own.push( cyl( 0.26, 3.7, STEEL, 0, 1.85, 0 ), box( 0.7, 0.5, 0.7, STEEL, 0, 3.55, 0 ) );
				own.push( box( 6.3, 3.3, 0.34, DARK, 0, 5.2, 0 ), box( 6.36, 0.08, 0.5, STEEL, 0, 6.88, 0 ) );
				for ( const x of [ - 1.6, 1.6 ] ) for ( const d of two ? [ 1, - 1 ] : [ 1 ] ) own.push( box( 0.05, 0.05, 0.7, STEEL, x, 6.95, d * 0.5 ), box( 0.45, 0.1, 0.18, DARK, x, 6.95, d * 0.88 ) );
				face( pic, 5.2, 0.18, 6.0, 3.0 ); if ( two ) face( pic, 5.2, - 0.18, 6.0, 3.0, true );
				this.post( c, s.x, s.z, y, 6.9, 0.34 );

			} else if ( s.kind === 'w' ) {

				// a big LED screen (JCDecaux digital): 5.8 x 3.26 m picture in a black frame on one thick pole, from 3.2 m
				fmt = 'wide';
				own.push( cyl( 0.34, 3.4, STEEL, 0, 1.7, 0 ), box( 6.1, 3.56, 0.5, BEZEL, 0, 4.98, 0 ), box( 6.16, 0.1, 0.56, DARK, 0, 6.8, 0 ) );
				face( pic, 4.98, 0.26, 5.8, 3.26 ); if ( two ) face( pic, 4.98, - 0.26, 5.8, 3.26, true );
				this.post( c, s.x, s.z, y, 6.8, 0.42 );

			} else if ( s.kind === 't' ) {

				// an upright LED screen in the centre: a 1.7 m slab on a plinth, 1.42 x 2.52 m picture on both sides
				fmt = 'tall';
				own.push( box( 1.8, 0.25, 0.6, DARK, 0, 0.125, 0 ), box( 1.7, 2.95, 0.42, BEZEL, 0, 1.72, 0 ) );
				face( pic, 1.75, 0.215, 1.42, 2.52 ); face( pic, 1.75, - 0.215, 1.42, 2.52, true );
				this.post( c, s.x, s.z, y, 3.2, 0.75 );

			} else if ( s.kind === 'c' ) {

				// a JCDecaux city-light showcase: anthracite frame on a foot, a lit 1.185 x 1.75 m poster both sides
				fmt = 'citylight';
				own.push( box( 0.5, 0.1, 0.4, DARK, 0, 0.05, 0 ), box( 0.24, 0.35, 0.16, DARK, 0, 0.27, 0 ), box( 1.34, 2.0, 0.17, DARK, 0, 1.45, 0 ), box( 1.38, 0.06, 0.2, STEEL, 0, 2.48, 0 ) );
				face( pic, 1.45, 0.088, 1.185, 1.75 ); face( pic, 1.45, - 0.088, 1.185, 1.75, true );
				this.post( c, s.x, s.z, y, 2.5, 0.6 );

			} else if ( s.kind === 'k' ) {

				// a poster column: dark green drum with a cap, three posters round it (one looks at the road)
				fmt = 'poster';
				own.push( cyl( 0.66, 0.3, DARK, 0, 0.15, 0, 20 ), cyl( 0.6, 2.6, 0x2d3b35, 0, 1.6, 0, 20 ) );
				own.push( piece( new THREE.CylinderGeometry( 0.25, 0.72, 0.35, 20 ), 0x2d3b35, 0, 3.08, 0 ), cyl( 0.72, 0.08, STEEL, 0, 2.94, 0, 20 ) );
				for ( const a of [ 0, 2.094, - 2.094 ] ) wrap( pic, 0.605, a, 0.75, 1.0, 1.4 );
				this.post( c, s.x, s.z, y, 3.2, 0.68 );

			} else continue;

			for ( const g of own ) { g.applyMatrix4( m ); steel.push( g ); }
			const pg = quadGeo( pic ); pg.applyMatrix4( m ); F( s.camp, fmt ).push( pg );

		}

		const grp = new THREE.Group();
		if ( steel.length ) {

			const mesh = new THREE.Mesh( mergeGeometries( steel ), this.steelMat || ( this.steelMat = new THREE.MeshLambertMaterial( { vertexColors: true } ) ) );
			mesh.userData.sh = 1; grp.add( mesh );

		}

		for ( const { camp, fmt, parts } of faces.values() ) {

			const mesh = new THREE.Mesh( parts.length > 1 ? mergeGeometries( parts ) : parts[ 0 ], this.mat( camp, fmt ) );
			mesh.userData.sh = 1; grp.add( mesh );

		}

		grp.traverse( o => { if ( o.isMesh ) { o.geometry.computeBoundingSphere(); o.matrixAutoUpdate = false; } } );
		stagger( grp ); // buffers and programs go to the card with the reveal budget, never inside a frame
		this.group.add( grp ); c.group = grp;

	}

	// ---- the street furniture's adverts (roads.js buildProps): bus shelters (3) and litter bins (6) ----
	// One instanced mesh a chunk and campaign; the matrices are the furniture's own (roads.matrix), so a picture falls with
	// its shelter (roads.js update: `p.ad`). Shown within one chunk ring of the car only (roads.js propLod, `userData.ad`).
	furniture( roads, c, type, list, g ) {

		if ( ! this.camps.length || ( type !== 3 && type !== 6 ) ) return;
		const by = new Map();
		for ( const p of list ) {

			const camp = this.pick( type, Math.round( p.x * 10 ) + '_' + Math.round( p.z * 10 ) );
			if ( camp ) { let l = by.get( camp ); if ( ! l ) by.set( camp, l = [] ); l.push( p ); }

		}

		const geo = type === 3 ? ( this.shelterG || ( this.shelterG = shelterGeo() ) ) : ( this.binG || ( this.binG = binGeo() ) );
		const m4 = new THREE.Matrix4();
		for ( const [ camp, l ] of by ) {

			const im = new THREE.InstancedMesh( geo, this.mat( camp, type === 3 ? 'citylight' : 'sticker' ), l.length );
			im.userData.sh = 1; im.userData.ad = 1;
			l.forEach( ( p, i ) => { im.setMatrixAt( i, roads.matrix( p, m4 ) ); p.ad = { mesh: im, slot: i }; } );
			im.computeBoundingSphere();
			g.add( im );

		}

	}

}
