import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import DATA from './malls-data.json';
import { stagger } from './reveal.js';
import { nextIdle } from './idle.js';

// The big shopping centres (Kristiine, Rocca al Mare, Mustika, Ülemiste, Nautica), built by hand from measured data
// (scripts/malls/build-malls.py -> malls-data.json): the masses are the OSM outlines cut into roof terraces by the lidar;
// the map's own blocks and photo walls are cut away (CUTS, convex prisms in src/passages.js) and drawn here with clad
// walls, glazed shop fronts where the outside is a car park or a street, a fascia, the centre's name and its anchor
// shops' names (plain lettering in the chain's colours, never their logos).
// The car parks can be driven:
//   - roof decks (Kristiine 18.6 and 21.8 m, Rocca al Mare 18.8 m) up the ramp the lidar measured along the mapped ramp;
//   - Ülemiste's multi-storey car park: four levels and an open top deck (54.4 m, measured), scissor ramps;
//   - underground car parks (Mustika, Ülemiste): in through a portal in the wall, down a ramp inside the building.
// World hooks (like the airport and fuel stations): ground() returns the deck or ramp under a car at its level, surface()
// says asphalt there, closest() / raycast() know the walls, columns and parapets, roads.ceiling() the slab over a car.

// the map's own decks for the ramps built here (OSM bridge ways): left out of the streets (src/roads.js), or two decks and two
// pairs of parapets would lie over each other a little apart
export const REPLACED_WAYS = new Set( DATA.sites.flatMap( s => s.ramps.filter( r => r.way ).map( r => r.way ) ) );

// is (x, z) on or beside one of those ramps (the map's piers under it go too)
const RAMP_LINES = DATA.sites.flatMap( s => s.ramps.filter( r => r.way ) );
export function onReplacedRamp( x, z ) {

	for ( const r of RAMP_LINES ) for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

		const a = r.pts[ k ], b = r.pts[ k + 1 ], dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ], l2 = dx * dx + dz * dz || 1;
		const t = Math.max( 0, Math.min( 1, ( ( x - a[ 0 ] ) * dx + ( z - a[ 1 ] ) * dz ) / l2 ) );
		if ( Math.hypot( x - a[ 0 ] - dx * t, z - a[ 1 ] - dz * t ) < r.w / 2 + 3 ) return true;

	}

	return false;

}

export const CUTS = DATA.sites.flatMap( s => s.cut.map( c => [ 'P', 1000, ...c ] ) );

const NEAR = 1300; // built within this distance (more than the map's own building radius, so no hole ever shows)
const PARAPET = 1.1, ROOF_RIM = 0.55, SLAB = 0.45;

// chain colours for the name boards: [ background, letters ] (checked against the chains' own stores; plain type)
const BRAND = {
	'Coop': [ '#0a4ea2', '#ffffff' ], 'Rimi': [ '#e30613', '#ffffff' ], 'Selver': [ '#e2001a', '#ffffff' ], 'H&M': [ '#ffffff', '#e50010' ],
	'JYSK': [ '#143c8c', '#ffffff' ], 'Euronics': [ '#1d1d6b', '#ffd400' ], 'Apollo': [ '#e95420', '#ffffff' ], 'Zara': [ '#111111', '#ffffff' ],
	'Sportland': [ '#111111', '#ffffff' ], 'Sports Direct': [ '#002f6c', '#ffffff' ], 'Deichmann': [ '#ffffff', '#0b4a8f' ], 'Lindex': [ '#ffffff', '#111111' ],
	'New Yorker': [ '#111111', '#ffffff' ], 'MyFitness': [ '#ffffff', '#e4002b' ], 'Apranga': [ '#111111', '#ffffff' ], 'Sinsay': [ '#111111', '#ffffff' ],
};

const TEX = {};
function canvasTex( key, w, h, draw, repeat = true ) {

	if ( TEX[ key ] ) return TEX[ key ];
	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	return TEX[ key ] = t;

}

// cladding: big flat sheets, 1.5 m x 1.0 m joints (6 m tile, white: the material carries the colour)
const cladTex = () => canvasTex( 'mclad', 256, 256, ( g ) => {

	g.fillStyle = '#f4f4f4'; g.fillRect( 0, 0, 256, 256 );
	for ( let i = 0; i < 900; i ++ ) { const v = 225 + Math.random() * 30 | 0; g.fillStyle = `rgba(${v},${v},${v},0.25)`; g.fillRect( Math.random() * 256, Math.random() * 256, 4, 4 ); }
	g.fillStyle = 'rgba(0,0,0,0.22)';
	for ( let x = 0; x < 256; x += 64 ) g.fillRect( x, 0, 2, 256 );
	for ( let y = 0; y < 256; y += 43 ) g.fillRect( 0, y, 256, 2 );

} );

// shop front: 12 m x 4.5 m, glass bays in dark frames with the lit shop behind, a door in the middle
const frontTex = () => canvasTex( 'mfront', 1024, 384, ( g, W, H ) => {

	const sky = g.createLinearGradient( 0, 0, 0, H ); sky.addColorStop( 0, '#5d7387' ); sky.addColorStop( 0.5, '#2c3b48' ); sky.addColorStop( 1, '#1b242c' );
	g.fillStyle = sky; g.fillRect( 0, 0, W, H );
	// the shop inside: lit ceiling, shelves and goods
	g.fillStyle = 'rgba(255,244,220,0.5)'; g.fillRect( 0, 52, W, 10 );
	for ( let k = 0; k < 3; k ++ ) for ( let i = 0; i < 64; i ++ ) {

		g.fillStyle = [ '#d8d2c4', '#b84a3a', '#3f6ea0', '#e0b13c', '#5a8c5e', '#ece8e0' ][ ( i * 5 + k * 3 ) % 6 ];
		g.globalAlpha = 0.22; g.fillRect( 8 + i * 16, 150 + k * 56, 12, 34 ); g.globalAlpha = 1;

	}

	// frames: a mullion every 2 m, a transom at 3.2 m, the sliding door in the middle bays
	g.fillStyle = '#2a2d31';
	g.fillRect( 0, 0, W, 16 ); g.fillRect( 0, H - 18, W, 18 ); g.fillRect( 0, 104, W, 8 );
	for ( let x = 0; x <= W; x += W / 6 ) g.fillRect( x - 4, 0, 8, H );
	g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect( W / 2 - 80, 120, 160, H - 140 );
	g.fillStyle = '#2a2d31'; g.fillRect( W / 2 - 3, 112, 6, H - 130 );
	// a pale reflection band
	g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.moveTo( 100, 0 ); g.lineTo( 260, 0 ); g.lineTo( 120, H ); g.lineTo( -40, H ); g.fill();

} );

// glass curtain wall for the upper floors of the glazed parts: 1.5 m x 3.6 m panes (6 m x 7.2 m tile)
const curtainTex = () => canvasTex( 'mcurt', 256, 256, ( g, W, H ) => {

	const gr = g.createLinearGradient( 0, 0, W, H ); gr.addColorStop( 0, '#7d95a8' ); gr.addColorStop( 1, '#3f5466' );
	g.fillStyle = gr; g.fillRect( 0, 0, W, H );
	g.fillStyle = '#d9dde0';
	for ( let x = 0; x < W; x += 64 ) g.fillRect( x, 0, 3, H );
	for ( let y = 0; y < H; y += 128 ) g.fillRect( 0, y, W, 5 );

} );

// roof membrane: light grey with seams every 2 m
const roofTex = () => canvasTex( 'mroof', 128, 128, ( g ) => {

	g.fillStyle = '#a9abac'; g.fillRect( 0, 0, 128, 128 );
	for ( let i = 0; i < 400; i ++ ) { const v = 150 + Math.random() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v},0.3)`; g.fillRect( Math.random() * 128, Math.random() * 128, 3, 3 ); }
	g.fillStyle = 'rgba(80,80,80,0.25)'; for ( let x = 0; x < 128; x += 32 ) g.fillRect( x, 0, 1, 128 );

} );

// deck: dark asphalt with white parking bays, 2.5 m pitch, two rows of 5 m back to back and a 6.5 m aisle (16.5 m period)
const deckTex = () => canvasTex( 'mdeck', 160, 1056, ( g, W, H ) => {

	g.fillStyle = '#55585b'; g.fillRect( 0, 0, W, H );
	for ( let i = 0; i < 2500; i ++ ) { const v = 60 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v + 2},0.5)`; g.fillRect( Math.random() * W, Math.random() * H, 2, 2 ); }
	g.fillStyle = '#e8e8e4';
	// 64 px a metre across (u), 64 px a metre along (v): bays are 2.5 m = 160 px wide
	const m = 64;
	g.fillRect( 0, 0, 6, 10 * m ); // bay line, both rows
	g.fillRect( 0, 5 * m - 3, W, 6 ); // shared back line
	// aisle arrows
	g.fillStyle = 'rgba(232,232,228,0.8)'; g.beginPath(); g.moveTo( 80, 13.6 * m ); g.lineTo( 60, 14.2 * m ); g.lineTo( 100, 14.2 * m ); g.fill();

} );

// concrete for slabs, ramps, columns
const concreteTex = () => canvasTex( 'mconc', 128, 128, ( g ) => {

	g.fillStyle = '#b9b8b2'; g.fillRect( 0, 0, 128, 128 );
	for ( let i = 0; i < 700; i ++ ) { const v = 160 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`; g.fillRect( Math.random() * 128, Math.random() * 128, 3, 3 ); }
	g.fillStyle = 'rgba(70,70,70,0.25)'; g.fillRect( 0, 0, 128, 2 );

} );

// asphalt of a ramp: dark, with a dashed centre line and edge lines (u across 8 m = 256 px, v along 4 m)
const rampTex = () => canvasTex( 'mramp', 256, 128, ( g, W, H ) => {

	g.fillStyle = '#4e5154'; g.fillRect( 0, 0, W, H );
	for ( let i = 0; i < 900; i ++ ) { const v = 55 + Math.random() * 45 | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect( Math.random() * W, Math.random() * H, 2, 2 ); }
	g.fillStyle = '#e8e8e2'; g.fillRect( 10, 0, 4, H ); g.fillRect( W - 14, 0, 4, H ); g.fillStyle = '#f2c200'; g.fillRect( W / 2 - 2, 0, 4, H / 2 );

} );

// a name board: letters on the chain's colour, lit
function boardTex( text, bg, fg, w, h ) {

	const px = 96, W = Math.min( 2048, Math.max( 128, Math.round( w * px / h ) ) ), H = px;
	return canvasTex( 'b' + text + bg + fg + W, W, H, ( g ) => {

		g.fillStyle = bg; g.fillRect( 0, 0, W, H );
		g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
		let fs = 64; g.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
		while ( g.measureText( text ).width > W - 24 && fs > 20 ) { fs -= 2; g.font = `800 ${fs}px Arial, Helvetica, sans-serif`; }
		g.fillText( text, W / 2, H / 2 + 3 );

	}, false );

}

// ---------- geometry ----------
class Builder {

	constructor() { this.parts = new Map(); this.solid = []; }

	// a quad a b c d (counter-clockwise seen from the front), uv per corner
	quad( mat, a, b, c, d, uv, hard ) {

		const p = [ ...a, ...b, ...c, ...a, ...c, ...d ];
		const t = [ ...uv[ 0 ], ...uv[ 1 ], ...uv[ 2 ], ...uv[ 0 ], ...uv[ 2 ], ...uv[ 3 ] ];
		let L = this.parts.get( mat ); if ( ! L ) this.parts.set( mat, L = { p: [], t: [] } );
		L.p.push( ...p ); L.t.push( ...t );
		if ( hard ) this.solid.push( ...p );

	}

	tris( mat, pos, uv, hard ) {

		let L = this.parts.get( mat ); if ( ! L ) this.parts.set( mat, L = { p: [], t: [] } );
		for ( const v of pos ) L.p.push( v ); for ( const v of uv ) L.t.push( v );
		if ( hard ) for ( const v of pos ) this.solid.push( v );

	}

	// a vertical wall from a to b (world x, z), bottom ya0/yb0 to top ya1/yb1, facing to the right of a -> b... the caller
	// orders a and b so that the front faces out. u in metres along, v in metres up from vb (texture scale s).
	wall( mat, ax, az, bx, bz, y0a, y0b, y1a, y1b, s = 1, u0 = 0, vb = null, hard = true ) {

		const L = Math.hypot( bx - ax, bz - az ), base = vb === null ? Math.min( y0a, y0b ) : vb;
		this.quad( mat, [ ax, y0a, az ], [ bx, y0b, bz ], [ bx, y1b, bz ], [ ax, y1a, az ],
			[ [ u0 / s, ( y0a - base ) / s ], [ ( u0 + L ) / s, ( y0b - base ) / s ], [ ( u0 + L ) / s, ( y1b - base ) / s ], [ u0 / s, ( y1a - base ) / s ] ], hard );

	}

	box( mat, cx, cy, cz, sx, sy, sz, yaw = 0, hard = true ) {

		const g = new THREE.BoxGeometry( sx, sy, sz ); g.rotateY( yaw ); g.translate( cx, cy, cz );
		const p = g.toNonIndexed().attributes.position.array, uvs = g.toNonIndexed().attributes.uv.array;
		this.tris( mat, Array.from( p ), Array.from( uvs ), hard );

	}

	meshes( mats ) {

		const out = [];
		for ( const [ mat, L ] of this.parts ) {

			const g = new THREE.BufferGeometry();
			g.setAttribute( 'position', new THREE.Float32BufferAttribute( L.p, 3 ) );
			g.setAttribute( 'uv', new THREE.Float32BufferAttribute( L.t, 2 ) );
			g.computeVertexNormals();
			const m = new THREE.Mesh( g, mats[ mat ] );
			m.castShadow = mat !== 'board' && mat !== 'lamp' && mat !== 'udeck'; m.receiveShadow = mat !== 'udeck' && mat !== 'concIn';
			out.push( m );

		}

		return out;

	}

}

// a flat polygon with holes facing up at height y
function flat( B, mat, P, holes, y, uvf ) {

	const ex = P.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) ), hs = ( holes || [] ).map( h => h.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) ) );
	const tri = THREE.ShapeUtils.triangulateShape( ex, hs ), all = ex.concat( ...hs ), pos = [], uv = [];
	for ( const t of tri ) {

		const v0 = all[ t[ 0 ] ], v1 = all[ t[ 1 ] ], v2 = all[ t[ 2 ] ];
		// facing up needs ( v1 - v0 ) x ( v2 - v0 ) < 0 in x / z
		const cr = ( v1.x - v0.x ) * ( v2.y - v0.y ) - ( v1.y - v0.y ) * ( v2.x - v0.x );
		for ( const v of cr < 0 ? [ v0, v1, v2 ] : [ v0, v2, v1 ] ) { pos.push( v.x, y, v.y ); uv.push( ...uvf( v.x, v.y ) ); }

	}

	B.tris( mat, pos, uv, false );

}

// the footprint of a straight ramp (two points) widened by e: the hole it needs in the slab above its lower end
function rampRect( r, e = 0.6, top = 0 ) {

	// e: wider and longer at the low end; top: how far past the high end (0: the slab above goes on right from the ramp's top)
	const [ a, c ] = [ r.pts[ 0 ], r.pts[ r.pts.length - 1 ] ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ), ux = ( c[ 0 ] - a[ 0 ] ) / l, uz = ( c[ 1 ] - a[ 1 ] ) / l, h = r.w / 2 + e;
	return [ [ a[ 0 ] - ux * e - uz * h, a[ 1 ] - uz * e + ux * h ], [ c[ 0 ] + ux * top - uz * h, c[ 1 ] + uz * top + ux * h ], [ c[ 0 ] + ux * top + uz * h, c[ 1 ] + uz * top - ux * h ], [ a[ 0 ] - ux * e + uz * h, a[ 1 ] - uz * e - ux * h ] ];

}

const innerOf = ( d, b ) => d.ramps.filter( r => r.kind === 'inner' && inPoly( b.p, r.pts[ 0 ][ 0 ], r.pts[ 0 ][ 1 ] ) );

// ---------- 2D helpers ----------
// the yaw that turns a box's local x axis onto the direction (ux, uz)
const yawFor = ( ux, uz ) => Math.atan2( - uz, ux );

function inPoly( P, x, z ) {

	let c = false;
	for ( let i = 0, j = P.length - 1; i < P.length; j = i ++ ) {

		const a = P[ i ], b = P[ j ];
		if ( ( a[ 1 ] > z ) !== ( b[ 1 ] > z ) && x < ( b[ 0 ] - a[ 0 ] ) * ( z - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ) + a[ 0 ] ) c = ! c;

	}

	return c;

}

function bbox( P ) {

	let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
	for ( const [ x, z ] of P ) { x0 = Math.min( x0, x ); x1 = Math.max( x1, x ); z0 = Math.min( z0, z ); z1 = Math.max( z1, z ); }
	return [ x0, x1, z0, z1 ];

}

// a flat surface you can drive on (deck, garage level, underground floor)
class Flat {

	constructor( P, holes, y, opt = {} ) { this.P = P; this.H = holes || []; this.y = y; this.bb = bbox( P ); Object.assign( this, opt ); }
	at( x, z ) {

		const b = this.bb;
		if ( x < b[ 0 ] || x > b[ 1 ] || z < b[ 2 ] || z > b[ 3 ] || ! inPoly( this.P, x, z ) ) return null;
		for ( const h of this.H ) if ( inPoly( h, x, z ) ) return null;
		return this.y;

	}

}

// a ramp: a polyline with heights and a width
class Ramp {

	constructor( pts, w, kind ) {

		this.pts = pts; this.w = w; this.kind = kind;
		const xs = pts.map( p => p[ 0 ] ), zs = pts.map( p => p[ 1 ] );
		this.bb = [ Math.min( ...xs ) - w, Math.max( ...xs ) + w, Math.min( ...zs ) - w, Math.max( ...zs ) + w ];

	}

	// every height of the ramp at (x, z): where it bends, two pieces can lie over the same spot
	at( x, z, out ) {

		const b = this.bb;
		if ( x < b[ 0 ] || x > b[ 1 ] || z < b[ 2 ] || z > b[ 3 ] ) return null;
		const P = this.pts, n = P.length;
		let first = null;
		for ( let i = 0; i + 1 < n; i ++ ) {

			const a = P[ i ], c = P[ i + 1 ], dx = c[ 0 ] - a[ 0 ], dz = c[ 1 ] - a[ 1 ], L2 = dx * dx + dz * dz;
			let t = ( ( x - a[ 0 ] ) * dx + ( z - a[ 1 ] ) * dz ) / L2;
			// the ends reach 0.3 m past the first and last point, so a ramp meets the street and the deck without a gap
			const L = Math.sqrt( L2 ), lo = i === 0 ? - 0.3 / L : 0, hi = i + 2 === n ? 1 + 0.3 / L : 1;
			if ( t < lo || t > hi ) continue;
			const ex = x - a[ 0 ] - dx * t, ez = z - a[ 1 ] - dz * t;
			if ( ex * ex + ez * ez > this.w * this.w / 4 ) continue;
			t = Math.max( 0, Math.min( 1, t ) );
			const y = a[ 2 ] + ( c[ 2 ] - a[ 2 ] ) * t;
			if ( ! out ) return y;
			out.push( y ); if ( first === null ) first = y;

		}

		return first;

	}

}

export class Malls {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.sites = DATA.sites.map( s => ( { d: s, state: 0, mesh: null, bvh: null, box: null, flats: [], ramps: [], under: [], ceil: [] } ) );
		// the drivable parts are known from the start (heights are absolute): the car can stand on a deck before the
		// meshes are built (a teleport onto the roof, a reload on a ramp)
		for ( const S of this.sites ) this.surfaces( S );
		this.masks = new Map(); // chunk key -> Uint8Array (where the ground is not drawn: over the ramps down)
		this.roadMasks = new Map();
		this.hook();

	}

	// ---------- the surfaces a car can stand on ----------
	surfaces( S ) {

		const d = S.d;
		for ( const b of d.blocks ) {

			const holes = b.h.concat( innerOf( d, b ).map( r => rampRect( r ) ) );
			if ( b.deck ) S.flats.push( new Flat( b.p, holes, b.y + 0.06, { deck: true } ) );
			if ( b.cover ) S.flats.push( new Flat( b.p, b.h, b.cover + 0.06, { deck: true, covered: true } ) );

		}
		for ( const r of d.ramps ) S.ramps.push( new Ramp( r.pts, r.w, r.kind ) );
		for ( const u of d.under ) { const f = new Flat( u.p, [], u.y + 0.06, { under: true, ceil: u.ceil } ); S.flats.push( f ); S.under.push( f ); }
		for ( const g of d.garages ) {

			const G = this.garagePlan( g );
			g.plan = G;
			for ( const f of G.flats ) S.flats.push( f );
			for ( const r of G.ramps ) S.ramps.push( r );

		}

		const xs = [], zs = [];
		for ( const f of S.flats ) { xs.push( f.bb[ 0 ], f.bb[ 1 ] ); zs.push( f.bb[ 2 ], f.bb[ 3 ] ); }
		for ( const r of S.ramps ) { xs.push( r.bb[ 0 ], r.bb[ 1 ] ); zs.push( r.bb[ 2 ], r.bb[ 3 ] ); }
		S.bb = xs.length ? [ Math.min( ...xs ), Math.max( ...xs ), Math.min( ...zs ), Math.max( ...zs ) ] : [ 0, - 1, 0, - 1 ];

	}

	// Ülemiste's multi-storey car park: scissor ramps in two strips along one long side (strip A up on even levels, B on odd),
	// every level a slab with the ramp strips left open; a U-turn at each end of the strips
	garagePlan( g ) {

		const [ ox, oz ] = g.o, [ ux, uz ] = g.u, [ vx, vz ] = g.v, L = g.len, Wd = g.wid, lv = g.levels;
		const P = ( a, c ) => [ ox + ux * a + vx * c, oz + uz * a + vz * c ];
		const rise = lv[ 1 ] - lv[ 0 ], rl = Math.min( L - 24, Math.max( 26, rise / 0.13 ) );
		const a0 = ( L - rl ) / 2, a1 = a0 + rl, sw = 6.2, cA = 1.2, cB = cA + sw + 0.3, cE = cB + sw;
		const flats = [], ramps = [];
		const hole = [ P( a0, 0.6 ), P( a1, 0.6 ), P( a1, cE + 0.2 ), P( a0, cE + 0.2 ) ];
		const outline = [ P( 0, 0 ), P( L, 0 ), P( L, Wd ), P( 0, Wd ) ];
		for ( let k = 1; k < lv.length; k ++ ) flats.push( new Flat( outline, [ hole ], lv[ k ] + 0.06, { level: k, top: k === lv.length - 1 } ) );
		for ( let k = 0; k + 1 < lv.length; k ++ ) {

			const even = k % 2 === 0, c = even ? cA + sw / 2 : cB + sw / 2;
			const s = even ? [ a0, a1 ] : [ a1, a0 ];
			const p0 = P( s[ 0 ], c ), p1 = P( s[ 1 ], c );
			ramps.push( new Ramp( [ [ p0[ 0 ], p0[ 1 ], lv[ k ] + 0.06 ], [ p1[ 0 ], p1[ 1 ], lv[ k + 1 ] + 0.06 ] ], sw, 'garage' ) );

		}

		return { flats, ramps, a0, a1, cA, cB, cE, sw, P, outline, hole };

	}

	// height of what the car drives on at (x, z) for something at yRef, or null when nothing of ours is there.
	// Every deck and ramp under (x, z) and the ground itself are candidates: the highest one at most 0.45 m above yRef wins
	// (a car on level 2 is not lifted onto level 3), else the lowest. The ground does not count over a ramp going down
	// or, for a car below it, over an underground floor.
	groundAt( x, z, yRef, base ) {

		let hi = - Infinity, lo = Infinity, any = false, noBase = false;
		const lim = yRef === undefined ? Infinity : yRef + 0.45;
		for ( const S of this.sites ) {

			const b = S.bb;
			if ( x < b[ 0 ] || x > b[ 1 ] || z < b[ 2 ] || z > b[ 3 ] ) continue;
			for ( const f of S.flats ) {

				const y = f.at( x, z );
				if ( y === null ) continue;
				any = true;
				if ( f.under && yRef !== undefined && yRef < f.ceil - 0.2 ) noBase = true;
				if ( y <= lim ) hi = Math.max( hi, y ); lo = Math.min( lo, y );

			}

			for ( const r of S.ramps ) {

				const ys = this._ys || ( this._ys = [] ); ys.length = 0;
				if ( r.at( x, z, ys ) === null ) continue;
				any = true;
				if ( r.kind === 'down' ) noBase = true;
				for ( const y of ys ) { if ( y <= lim ) hi = Math.max( hi, y ); lo = Math.min( lo, y ); }

			}

		}

		if ( ! any ) return null;
		if ( ! noBase ) { const g = base(); if ( g <= lim ) hi = Math.max( hi, g ); lo = Math.min( lo, g ); }
		return hi > - Infinity ? hi : lo;

	}

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), closest = W.closest.bind( W ), raycast = W.raycast.bind( W ), setMask = W.setMask.bind( W );
		W.ground = ( x, z, yRef ) => {

			const y = me.groundAt( x, z, yRef, () => ground( x, z, yRef ) );
			return y === null ? ground( x, z, yRef ) : y;

		};

		W.surface = ( x, z ) => {

			const s = surface( x, z );
			for ( const S of me.sites ) {

				const b = S.bb;
				if ( x < b[ 0 ] || x > b[ 1 ] || z < b[ 2 ] || z > b[ 3 ] ) continue;
				if ( S.ramps.some( r => r.at( x, z ) !== null ) || S.flats.some( f => f.at( x, z ) !== null ) ) return s % 7 ? s : 1;

			}

			return s;

		};

		const tmp = {}, tp = new THREE.Vector3();
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			for ( const S of me.sites ) {

				if ( ! S.bvh || S.box.distanceToPoint( p ) > ( best ? best.distance : maxD ) ) continue;
				const h = S.bvh.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) { best = { point: tp.copy( h.point ).clone(), distance: h.distance }; if ( target ) target.copy( h.point ); }

			}

			return best;

		};

		const ray = new THREE.Raycaster();
		W.raycast = ( origin, dir, far ) => {

			let best = raycast( origin, dir, far );
			for ( const S of me.sites ) {

				if ( ! S.solidMesh || S.box.distanceToPoint( origin ) > far ) continue;
				ray.set( origin, dir ); ray.far = best ? best.distance : far; ray.firstHitOnly = true;
				const h = ray.intersectObject( S.solidMesh, false );
				if ( h.length && ( ! best || h[ 0 ].distance < best.distance ) ) best = h[ 0 ];

			}

			return best;

		};

		// the ground over a ramp going down is not drawn (it would cover the ramp): our mask, joined with the streets' own
		W.setMask = ( key, tex ) => { if ( tex ) me.roadMasks.set( key, tex ); else me.roadMasks.delete( key ); me.applyMask( key ); };
		this.setMaskRaw = setMask;
		W.ownMask = key => me.masks.get( key ) || null; // cells whose ground another place has cut away (for the walls' fine ground)

	}

	// the roads layer is made after the world: its ceiling (for the camera) learns our slabs when it exists
	hookRoads( roads ) {

		if ( ! roads || roads.__malls ) return;
		roads.__malls = true;
		const ceiling = roads.ceiling.bind( roads ), me = this;
		roads.ceiling = ( x, z, y ) => {

			let top = ceiling( x, z, y );
			for ( const S of me.sites ) {

				const b = S.bb;
				if ( x < b[ 0 ] || x > b[ 1 ] || z < b[ 2 ] || z > b[ 3 ] ) continue;
				for ( const f of S.flats ) { const v = f.at( x, z ); if ( v !== null && y < v - 1.6 ) top = Math.min( top, v - SLAB - 0.2 ); if ( v !== null && f.under && y < f.ceil && y > v - 1 ) top = Math.min( top, f.ceil - 0.15 ); }
				for ( const r of S.ramps ) { const v = r.at( x, z ); if ( v !== null && y < v - 1.6 ) top = Math.min( top, v - SLAB - 0.2 ); }
				for ( const r of S.d.ramps ) if ( r.kind === 'down' ) { const R = S.ramps.find( q => q.pts === r.pts ); if ( R && R.at( x, z ) !== null && y < r.top ) top = Math.min( top, r.top - 0.2 ); }

			}

			return top;

		};

	}

	planMasks() {

		const W = this.world, m = W.manifest;
		if ( ! m ) return;
		for ( const S of this.sites ) for ( const r of S.d.ramps ) {

			if ( r.kind !== 'down' ) continue;
			const R = new Ramp( r.pts, r.w + 1.2, 'down' );
			const [ x0, x1, z0, z1 ] = R.bb;
			for ( let x = Math.floor( x0 ); x <= x1; x ++ ) for ( let z = Math.floor( z0 ); z <= z1; z ++ ) {

				if ( R.at( x + 0.5, z + 0.5 ) === null ) continue;
				const E = x + 0.5 + 542000, N = 6589000 - ( z + 0.5 );
				const cx = Math.floor( ( E - m.gridE ) / m.chunk ), cy = Math.floor( ( N - m.gridN ) / m.chunk ), key = cx + '_' + cy;
				const e0 = m.gridE + cx * m.chunk, n0 = m.gridN + cy * m.chunk;
				const i = Math.floor( E - e0 ), j = Math.floor( N - n0 );
				let A = this.masks.get( key ); if ( ! A ) this.masks.set( key, A = new Uint8Array( 250 * 250 ) );
				if ( i >= 0 && j >= 0 && i < 250 && j < 250 ) A[ j * 250 + i ] = 1;

			}

		}

		if ( this.extra ) this.markCells( this.extra );
		for ( const key of this.masks.keys() ) this.applyMask( key );

	}

	// other places that lay their own ground (Vabaduse väljak's terrace and trench): 1 m cells, [ x, z ] of their centres
	addMask( cells ) {

		this.extra = ( this.extra || [] ).concat( cells );
		if ( ! this.masked ) return;
		for ( const key of this.markCells( cells ) ) this.applyMask( key );

	}

	markCells( cells ) {

		const m = this.world.manifest, keys = new Set();
		for ( const [ x, z ] of cells ) {

			const E = x + 542000, N = 6589000 - z;
			const cx = Math.floor( ( E - m.gridE ) / m.chunk ), cy = Math.floor( ( N - m.gridN ) / m.chunk ), key = cx + '_' + cy;
			const i = Math.floor( E - ( m.gridE + cx * m.chunk ) ), j = Math.floor( N - ( m.gridN + cy * m.chunk ) );
			let A = this.masks.get( key ); if ( ! A ) this.masks.set( key, A = new Uint8Array( 250 * 250 ) );
			if ( i >= 0 && j >= 0 && i < 250 && j < 250 ) A[ j * 250 + i ] = 1;
			keys.add( key );

		}

		return keys;

	}

	applyMask( key ) {

		const A = this.masks.get( key ), R = this.roadMasks.get( key );
		if ( ! A ) { this.setMaskRaw( key, R || null ); return; }
		const data = new Uint8Array( 250 * 250 * 4 ), src = R && R.image && R.image.data;
		for ( let k = 0; k < 250 * 250; k ++ ) if ( A[ k ] || ( src && src[ k * 4 ] > 127 ) ) data[ k * 4 ] = 255;
		const t = new THREE.DataTexture( data, 250, 250 ); t.needsUpdate = true;
		this.setMaskRaw( key, t );

	}

	update( x, z ) {

		if ( ! this.masked && this.world.manifest ) { this.masked = true; this.planMasks(); }
		if ( this.world.roads ) this.hookRoads( this.world.roads );
		for ( const S of this.sites ) {

			const d = Math.hypot( x - S.d.c[ 0 ], z - S.d.c[ 1 ] ) - S.d.r;
			if ( S.state === 0 && d < NEAR ) {

				S.state = 1;
				const W = this.world, [ cx, cz ] = S.d.c, r = S.d.r, keys = new Set();
				for ( const [ px, pz ] of [ [ cx - r, cz - r ], [ cx + r, cz - r ], [ cx - r, cz + r ], [ cx + r, cz + r ], [ cx, cz ] ] ) keys.add( W.tileKey( px + 542000, - pz + 6589000 ).join( ',' ) );
				Promise.all( [ ...keys ].map( k => W.loadTerrain( ...k.split( ',' ).map( Number ) ) ) ).then( nextIdle ).then( () => this.build( S ) ).catch( e => { console.warn( 'malls', e ); S.state = 0; } );

			}

			if ( S.mesh ) S.mesh.visible = d < NEAR + 600;

		}

	}

	materials( st ) {

		const std = ( o ) => new THREE.MeshStandardMaterial( Object.assign( { roughness: 0.85, metalness: 0 }, o ) );
		const clad = cladTex(), front = frontTex(), curt = curtainTex(), roof = roofTex(), deck = deckTex(), conc = concreteTex(), ramp = rampTex();
		return {
			clad: std( { map: clad, color: st.wall } ),
			band: std( { color: st.band, roughness: 0.6 } ),
			accent: std( { color: st.accent, roughness: 0.6, emissive: st.accent, emissiveIntensity: 0.12 } ),
			front: std( { map: front, roughness: 0.25, emissive: 0xffffff, emissiveMap: front, emissiveIntensity: 0.22 } ),
			curt: std( { map: curt, roughness: 0.2, metalness: 0.1 } ),
			plinth: std( { color: 0x5c6066 } ),
			roof: std( { map: roof } ),
			deck: std( { map: deck, roughness: 0.95 } ),
			asph: std( { color: 0x6a6c6e, roughness: 0.95 } ),
			conc: std( { map: conc, side: THREE.DoubleSide } ),
			concIn: std( { map: conc, color: 0xd8d6cf, side: THREE.DoubleSide, emissive: 0x6d6b64, emissiveMap: conc, emissiveIntensity: 0.55 } ),
			udeck: std( { map: deck, roughness: 0.95, emissive: 0x5a5a5a, emissiveMap: deck, emissiveIntensity: 0.6 } ),
			ramp: std( { map: ramp, roughness: 0.95 } ),
			stripe: std( { color: 0xf2c200, roughness: 0.6 } ),
			lamp: new THREE.MeshBasicMaterial( { color: 0xfff7e6 } ),
			board: new THREE.MeshBasicMaterial( { color: 0xffffff } ),
			boardBack: std( { color: 0x2b2e33 } ),
			glassRail: std( { color: 0x9fb7c6, roughness: 0.1, transparent: true, opacity: 0.45 } ),
		};

	}

	build( S ) {

		const d = S.d, W = this.world, B = new Builder(), M = this.materials( d.style );
		const gy = ( x, z ) => W.smoothAt( x, z );
		const portals = d.portals || [];
		// --- terraces
		const allBlocks = d.blocks;
		const blockAt = ( x, z ) => { let best = null; for ( const b of allBlocks ) if ( inPoly( b.p, x, z ) && ! b.h.some( h => inPoly( h, x, z ) ) ) { if ( ! best || b.y > best.y ) best = b; } return best; };
		const rampEnds = d.ramps.filter( r => r.kind !== 'down' ).flatMap( r => [ r.pts[ 0 ], r.pts[ r.pts.length - 1 ] ].map( p => ( { p, w: r.w } ) ) );
		for ( const b of d.blocks ) {

			const rings = [ b.p, ...b.h ], upper = [];
			rings.forEach( ( R, ri ) => {

				for ( let i = 0; i < R.length; i ++ ) {

					let [ ax, az ] = R[ i ], [ bx, bz ] = R[ ( i + 1 ) % R.length ];
					const L = Math.hypot( bx - ax, bz - az );
					if ( L < 0.05 ) continue;
					// outwards: the right-hand side of a -> b must be outside this block, else turn the wall round
					const ux = ( bx - ax ) / L, uz = ( bz - az ) / L, mx = ( ax + bx ) / 2, mz = ( az + bz ) / 2;
					const inside = inPoly( b.p, mx - uz * 0.3, mz + ux * 0.3 ) && ! b.h.some( h => inPoly( h, mx - uz * 0.3, mz + ux * 0.3 ) );
					if ( inside ) { [ ax, az, bx, bz ] = [ bx, bz, ax, az ]; }
					const nx = ( az - bz ) / L, nz = ( bx - ax ) / L; // outward normal (right of a -> b in x/z with y up)
					// is the outside another, higher block? then this wall is hidden: only the part above it is drawn
					const nb = blockAt( mx + nx * 0.6, mz + nz * 0.6 );
					const outerTop = nb ? nb.y : null;
					if ( outerTop !== null && outerTop >= b.y + 0.3 ) continue;
					const g0a = gy( ax, az ) - 0.8, g0b = gy( bx, bz ) - 0.8;
					const ba = outerTop !== null ? outerTop : g0a, bb = outerTop !== null ? outerTop : g0b;
					// a covered car park floor (Kristiine): the solid mass goes up to the floor, above it the parking level is open
					const top = b.cover ?? b.y, rim = b.cover ? 1.05 : ( b.deck ? PARAPET : ROOF_RIM ), deckish = b.deck || !! b.cover;
					const openSide = b.cover && outerTop !== null && Math.abs( outerTop - b.cover ) < 0.6; // the neighbour deck goes on level with the floor
					if ( b.cover ) upper.push( { ax, az, bx, bz, nx, nz, L, open: openSide } );
					const fr = ri === 0 && b.f && b.f[ i ] && outerTop === null;
					// the portals of the car parks underneath: a hole in the wall
					const cuts = [];
					for ( const p of portals ) {

						const t0 = ( ( p.a[ 0 ] - ax ) * ( bx - ax ) + ( p.a[ 1 ] - az ) * ( bz - az ) ) / L, t1 = ( ( p.b[ 0 ] - ax ) * ( bx - ax ) + ( p.b[ 1 ] - az ) * ( bz - az ) ) / L;
						const off = Math.abs( ( p.a[ 0 ] - ax ) * nx + ( p.a[ 1 ] - az ) * nz );
						if ( off < 1.5 && Math.max( t0, t1 ) > 0 && Math.min( t0, t1 ) < L ) cuts.push( [ Math.max( 0, Math.min( t0, t1 ) ), Math.min( L, Math.max( t0, t1 ) ), p.y1 ] );

					}

					const piece = ( s0, s1, yFrom ) => {

						if ( openSide ) return;

						if ( s1 - s0 < 0.02 ) return;
						const x0 = ax + ( bx - ax ) * s0 / L, z0 = az + ( bz - az ) * s0 / L, x1 = ax + ( bx - ax ) * s1 / L, z1 = az + ( bz - az ) * s1 / L;
						const y0a = yFrom !== undefined ? yFrom : ba + ( bb - ba ) * s0 / L, y0b = yFrom !== undefined ? yFrom : ba + ( bb - ba ) * s1 / L;
						const gA = gy( x0, z0 ), gB = gy( x1, z1 ), grd = Math.min( gA, gB );
						let lo = Math.max( y0a, y0b );
						// ground floor: a glazed front onto a car park or a street, else a dark plinth
						if ( outerTop === null && yFrom === undefined ) {

							const fTop = Math.min( top - 1.4, grd + 4.6 );
							if ( fr && fTop > grd + 2.6 ) { B.wall( 'front', x0, z0, x1, z1, y0a, y0b, fTop, fTop, 12, s0, grd, true ); lo = fTop; }
							else { const pT = Math.min( top, grd + 0.7 ); B.wall( 'plinth', x0, z0, x1, z1, y0a, y0b, pT, pT, 1, s0 ); lo = pT; }

						}

						// fascia band under the top, the cladding between
						const bandH = top - grd > 7 ? 1.0 : 0.5, bTop = top + rim;
						if ( lo < top - bandH ) B.wall( 'clad', x0, z0, x1, z1, lo, lo, top - bandH, top - bandH, 6, s0, grd );
						B.wall( 'band', x0, z0, x1, z1, Math.max( lo, top - bandH ), Math.max( lo, top - bandH ), bTop, bTop, 1, s0 );
						// parapet: inside face and a coping on top
						const ix = - nx * 0.3, iz = - nz * 0.3;
						B.wall( deckish ? 'conc' : 'band', x1 + ix, z1 + iz, x0 + ix, z0 + iz, top, top, bTop, bTop, 2, 0, top, deckish );
						B.quad( 'conc', [ x0, bTop, z0 ], [ x1, bTop, z1 ], [ x1 + ix, bTop, z1 + iz ], [ x0 + ix, bTop, z0 + iz ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 0.1 ], [ 0, 0.1 ] ], false );

					};

					// gaps in a deck's parapet where a ramp meets it
					const gaps = cuts.map( c => [ c[ 0 ], c[ 1 ], 'portal', c[ 2 ] ] );
					if ( deckish ) for ( const r of d.ramps ) {

						if ( r.kind === 'down' || r.kind === 'inner' ) continue;
						for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

							const p = r.pts[ k ], q = r.pts[ k + 1 ];
							if ( Math.abs( p[ 2 ] - top - 0.06 ) > 1.2 && Math.abs( q[ 2 ] - top - 0.06 ) > 1.2 ) continue;
							// where the ramp's centre line crosses this edge (or ends within 3 m of it)
							const ex = q[ 0 ] - p[ 0 ], ez = q[ 1 ] - p[ 1 ], den = ex * ( bz - az ) - ez * ( bx - ax );
							let t = null;
							if ( Math.abs( den ) > 1e-6 ) {

								const s1 = ( ( ax - p[ 0 ] ) * ( bz - az ) - ( az - p[ 1 ] ) * ( bx - ax ) ) / den, s2 = ( ( ax - p[ 0 ] ) * ez - ( az - p[ 1 ] ) * ex ) / den;
								if ( s1 > - 0.05 && s1 < 1.05 && s2 > - 0.1 && s2 < 1.1 ) t = s2 * L;

							}

							if ( t !== null ) gaps.push( [ Math.max( 0, t - r.w / 2 - 0.6 ), Math.min( L, t + r.w / 2 + 0.6 ), 'ramp' ] );

						}

					}

					gaps.sort( ( p, q ) => p[ 0 ] - q[ 0 ] );
					let s = 0;
					for ( const gp of gaps ) {

						piece( s, gp[ 0 ] );
						if ( gp[ 2 ] === 'portal' ) {

							// over the portal: the wall from its lintel up, and a lintel beam
							const x0 = ax + ( bx - ax ) * gp[ 0 ] / L, z0 = az + ( bz - az ) * gp[ 0 ] / L, x1 = ax + ( bx - ax ) * gp[ 1 ] / L, z1 = az + ( bz - az ) * gp[ 1 ] / L;
							B.wall( 'clad', x0, z0, x1, z1, gp[ 3 ], gp[ 3 ], top - 1.3, top - 1.3, 6, gp[ 0 ], gy( x0, z0 ) );
							B.wall( 'band', x0, z0, x1, z1, top - 1.3, top - 1.3, top + rim, top + rim, 1, gp[ 0 ] );
							B.wall( 'stripe', x0 + nx * 0.05, z0 + nz * 0.05, x1 + nx * 0.05, z1 + nz * 0.05, gp[ 3 ] - 0.25, gp[ 3 ] - 0.25, gp[ 3 ], gp[ 3 ], 1, 0, null, false );

						} else {

							// a ramp arrives: the outer wall goes to the roof's surface, no parapet
							const x0 = ax + ( bx - ax ) * gp[ 0 ] / L, z0 = az + ( bz - az ) * gp[ 0 ] / L, x1 = ax + ( bx - ax ) * gp[ 1 ] / L, z1 = az + ( bz - az ) * gp[ 1 ] / L;
							B.wall( 'band', x0, z0, x1, z1, Math.min( gy( x0, z0 ), gy( x1, z1 ) ) - 0.8, Math.min( gy( x0, z0 ), gy( x1, z1 ) ) - 0.8, top, top, 1, gp[ 0 ] );

						}

						s = Math.max( s, gp[ 1 ] );

					}

					piece( s, L );
					// entrances on a long shop front: a glazed bay to the roof edge and a canopy in the centre's colour
					if ( fr && L > 24 && top - gy( ( ax + bx ) / 2, ( az + bz ) / 2 ) > 6 ) {

						const at = L > 90 ? [ L / 4, L * 3 / 4 ] : [ L / 2 ];
						for ( const t of at ) {

							if ( cuts.some( c => t > c[ 0 ] - 6 && t < c[ 1 ] + 6 ) ) continue;
							const ew = 8, x0 = ax + ( bx - ax ) * ( t - ew / 2 ) / L + nx * 0.08, z0 = az + ( bz - az ) * ( t - ew / 2 ) / L + nz * 0.08;
							const x1 = ax + ( bx - ax ) * ( t + ew / 2 ) / L + nx * 0.08, z1 = az + ( bz - az ) * ( t + ew / 2 ) / L + nz * 0.08;
							const g = Math.min( gy( x0, z0 ), gy( x1, z1 ) ), gt = top - 0.9;
							if ( gt > g + 5 ) B.wall( 'curt', x0, z0, x1, z1, g + 4.6, g + 4.6, gt, gt, 6, 0, g, false );
							// side frames of the bay and the canopy
							B.wall( 'accent', x0 + nx * 0.02, z0 + nz * 0.02, x1 + nx * 0.02, z1 + nz * 0.02, g + 4.4, g + 4.4, g + 4.9, g + 4.9, 1, 0, null, false );
							const cx = ( x0 + x1 ) / 2 + nx * 1.6, cz = ( z0 + z1 ) / 2 + nz * 1.6;
							B.box( 'accent', cx, g + 4.65, cz, ew + 1, 0.35, 3.2, yawFor( ( bx - ax ) / L, ( bz - az ) / L ), false );
							B.box( 'lamp', cx, g + 4.46, cz, ew - 1, 0.04, 2.4, yawFor( ( bx - ax ) / L, ( bz - az ) / L ), false );

						}

					}

				}

			} );

			// a covered parking floor: open sides (a spandrel where the outside is lower, nothing where a deck goes on level),
			// columns, the floor and the slab of the deck above, a ramp up to it
			if ( b.cover ) this.coveredFloor( B, b, d, upper, gy );

			// the roof; on a deck the bays are painted where the cars really park (asphalt laid along the longest edge)
			let ux = 1, uz = 0, best = 0;
			if ( b.deck ) for ( let i = 0; i < b.p.length; i ++ ) { const a = b.p[ i ], c = b.p[ ( i + 1 ) % b.p.length ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ); if ( l > best ) { best = l; ux = ( c[ 0 ] - a[ 0 ] ) / l; uz = ( c[ 1 ] - a[ 1 ] ) / l; } }
			const bayUV = ( x, z ) => [ ( x * ux + z * uz ) / 2.5, ( - x * uz + z * ux ) / 16.5 ];
			const holesT = b.h.concat( innerOf( d, b ).map( r => rampRect( r, 0.3 ) ) );
			flat( B, b.deck && ! b.bays ? 'deck' : ( b.deck ? 'asph' : 'roof' ), b.p, holesT, b.y, b.deck && ! b.bays ? bayUV : ( x, z ) => [ x / 8, z / 8 ] );
			for ( const q of b.bays || [] ) flat( B, 'deck', q.p, q.h, b.y + 0.02, bayUV );
			// a deck gets lamp posts along its edge
			if ( b.deck ) for ( let i = 0; i < b.p.length; i ++ ) {

				const a = b.p[ i ], c = b.p[ ( i + 1 ) % b.p.length ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] );
				for ( let t = 12; t < l - 6; t += 24 ) {

					const x = a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * t / l, z = a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * t / l;
					const nx = ( a[ 1 ] - c[ 1 ] ) / l, nz = ( c[ 0 ] - a[ 0 ] ) / l, s = inPoly( b.p, x + nx * 1, z + nz * 1 ) ? 1 : - 1;
					const px = x + nx * s * 0.8, pz = z + nz * s * 0.8;
					B.box( 'band', px, b.y + 3, pz, 0.16, 6, 0.16 );
					B.box( 'lamp', px + nx * s * 0.4, b.y + 6, pz + nz * s * 0.4, 0.9, 0.12, 0.35, Math.atan2( nx, nz ), false );

				}

			}

		}

		// --- ramps
		for ( const r of d.ramps ) this.buildRamp( B, r, gy, d );
		for ( const u of d.under ) this.buildUnder( B, u, d );
		for ( const g of d.garages ) this.buildGarage( B, g, gy, d.style );
		// --- a blue P over every car park portal
		for ( const p of portals ) {

			const mx = ( p.a[ 0 ] + p.b[ 0 ] ) / 2, mz = ( p.a[ 1 ] + p.b[ 1 ] ) / 2, l = Math.hypot( p.b[ 0 ] - p.a[ 0 ], p.b[ 1 ] - p.a[ 1 ] );
			const ux = ( p.b[ 0 ] - p.a[ 0 ] ) / l, uz = ( p.b[ 1 ] - p.a[ 1 ] ) / l;
			// out of the building: the side where the ramp is not
			const r = d.ramps.find( q => q.kind === 'down' ), e = r ? r.pts[ r.pts.length - 1 ] : [ mx, mz ];
			let nx = - uz, nz = ux; if ( ( e[ 0 ] - mx ) * nx + ( e[ 1 ] - mz ) * nz > 0 ) { nx = - nx; nz = - nz; }
			this.board( B, 'P', '#1b5fae', '#ffffff', mx + nx * 0.4 + ux * ( l / 2 + 1.2 ), p.y1 - 1.0, mz + nz * 0.4 + uz * ( l / 2 + 1.2 ), [ ux, uz ], 1.6, 1.6 );

		}

		// --- signs
		for ( const s of d.signs ) this.buildSign( B, s, d, M );
		// --- into the scene
		const grp = new THREE.Group();
		for ( const m of B.meshes( M ) ) grp.add( m );
		for ( const m of this.boards || [] ) grp.add( m );
		this.boards = [];
		stagger( grp ); // shaders and buffers before it shows (reveal.js)
		this.group.add( grp );
		S.mesh = grp;
		if ( B.solid.length ) {

			const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( B.solid, 3 ) );
			S.bvh = new MeshBVH( g ); g.boundsTree = S.bvh;
			g.computeBoundingBox(); S.box = g.boundingBox;
			S.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );

		}

		S.state = 2;

	}

	coveredFloor( B, b, d, upper, gy ) {

		const f = b.cover, top = b.y, inner = innerOf( d, b ), holes = b.h.concat( inner.map( r => rampRect( r, 0.3 ) ) );
		const uvf = ( x, z ) => [ x / 2.5, z / 16.5 ];
		flat( B, 'udeck', b.p, b.h, f + 0.02, uvf );
		// the slab overhead, seen from below (double-sided concrete) and its edge
		flat( B, 'concIn', b.p, holes, top - SLAB, ( x, z ) => [ x / 4, z / 4 ] );
		// ways in from outside: where an outer ramp crosses an edge, no spandrel
		const ins = d.ramps.filter( r => r.kind === 'bridge' );
		for ( const e of upper ) {

			const { ax, az, bx, bz, nx, nz, L } = e;
			let gaps = [];
			for ( const r of ins ) for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

				const p = r.pts[ k ], q = r.pts[ k + 1 ], ex = q[ 0 ] - p[ 0 ], ez = q[ 1 ] - p[ 1 ], den = ex * ( bz - az ) - ez * ( bx - ax );
				if ( Math.abs( den ) < 1e-6 ) continue;
				const s1 = ( ( ax - p[ 0 ] ) * ( bz - az ) - ( az - p[ 1 ] ) * ( bx - ax ) ) / den, s2 = ( ( ax - p[ 0 ] ) * ez - ( az - p[ 1 ] ) * ex ) / den;
				if ( s1 > - 0.05 && s1 < 1.05 && s2 > - 0.1 && s2 < 1.1 ) gaps.push( [ s2 * L - r.w / 2 - 0.8, s2 * L + r.w / 2 + 0.8 ] );

			}

			const inGap = t => gaps.some( g => t > g[ 0 ] && t < g[ 1 ] );
			const P = t => [ ax + ( bx - ax ) * t / L, az + ( bz - az ) * t / L ];
			// the slab edge and the top deck's parapet, all along
			B.wall( 'band', ax, az, bx, bz, top - 0.8, top - 0.8, top + PARAPET, top + PARAPET, 1, 0, null, true );
			B.wall( 'conc', bx - nx * 0.3, bz - nz * 0.3, ax - nx * 0.3, az - nz * 0.3, top, top, top + PARAPET, top + PARAPET, 2, 0, top, true );
			B.quad( 'conc', [ ax, top + PARAPET, az ], [ bx, top + PARAPET, bz ], [ bx - nx * 0.3, top + PARAPET, bz - nz * 0.3 ], [ ax - nx * 0.3, top + PARAPET, az - nz * 0.3 ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 0.1 ], [ 0, 0.1 ] ], false );
			B.wall( 'band', bx - nx * 0.05, bz - nz * 0.05, ax - nx * 0.05, az - nz * 0.05, top - 0.8, top - 0.8, top - SLAB, top - SLAB, 1, 0, null, false );
			// columns along the edge, every 8 m, clear of a way in
			const n = Math.max( 1, Math.round( L / 8 ) );
			for ( let k = 0; k <= n && ! e.open; k ++ ) {

				const t = L * k / n;
				if ( inGap( t ) ) continue;
				const [ x, z ] = P( Math.min( L - 0.3, Math.max( 0.3, t ) ) );
				B.box( 'concIn', x - nx * 0.3, ( f + top - 0.8 ) / 2, z - nz * 0.3, 0.45, top - 0.8 - f, 0.45, 0, true );

			}

		}

		// a clear aisle from where the outer ramp comes in to the foot of the ramp up
		const aisles = [];
		for ( const r of ins ) for ( const q of inner ) {

			const e = r.pts[ r.pts.length - 1 ], a = q.pts[ 0 ], c = q.pts[ 1 ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] );
			aisles.push( new Ramp( [ [ e[ 0 ], e[ 1 ], 0 ], [ a[ 0 ] - ( c[ 0 ] - a[ 0 ] ) / l * 9, a[ 1 ] - ( c[ 1 ] - a[ 1 ] ) / l * 9, 0 ], [ a[ 0 ], a[ 1 ], 0 ] ], 9, 'aisle' ) );

		}

		// columns inside on a 8.1 x 16.5 m grid, clear of the walls, the ramps and the ways in
		const [ x0, x1, z0, z1 ] = bbox( b.p );
		for ( let x = x0 + 8; x < x1 - 4; x += 8.1 ) for ( let z = z0 + 8; z < z1 - 4; z += 16.5 ) {

			if ( ! inPoly( b.p, x, z ) ) continue;
			let edge = 1e9;
			for ( let i = 0; i < b.p.length; i ++ ) { const p = b.p[ i ], q = b.p[ ( i + 1 ) % b.p.length ], l = Math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ) || 1, t = Math.max( 0, Math.min( 1, ( ( x - p[ 0 ] ) * ( q[ 0 ] - p[ 0 ] ) + ( z - p[ 1 ] ) * ( q[ 1 ] - p[ 1 ] ) ) / ( l * l ) ) ); edge = Math.min( edge, Math.hypot( x - p[ 0 ] - ( q[ 0 ] - p[ 0 ] ) * t, z - p[ 1 ] - ( q[ 1 ] - p[ 1 ] ) * t ) ); }
			if ( edge < 4 ) continue;
			if ( d.ramps.some( r => new Ramp( r.pts, r.w + 5, r.kind ).at( x, z ) !== null ) ) continue;
			if ( aisles.some( r => r.at( x, z ) !== null ) ) continue;
			B.box( 'concIn', x, ( f + top - SLAB ) / 2, z, 0.5, top - SLAB - f, 0.5, 0, true );
			B.box( 'stripe', x, f + 0.4, z, 0.52, 0.3, 0.52, 0, false );
			B.box( 'lamp', x, top - SLAB - 0.05, z + 4, 1.4, 0.08, 0.2, 0, false );

		}

	}

	buildRamp( B, r, gy, d ) {

		const P = r.pts, w = r.w, hw = w / 2, wall = r.kind === 'down' ? null : 1.0;
		let u = 0;
		for ( let i = 0; i + 1 < P.length; i ++ ) {

			const a = P[ i ], c = P[ i + 1 ], L = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] );
			if ( L < 0.05 ) continue;
			// the level run-on of a ramp that has already reached a floor inside the building: that floor is there, nothing to draw
			const yEnd = P[ P.length - 1 ][ 2 ], mid = [ ( a[ 0 ] + c[ 0 ] ) / 2, ( a[ 1 ] + c[ 1 ] ) / 2 ];
			if ( d && a[ 2 ] === yEnd && c[ 2 ] === yEnd && d.blocks.some( b => inPoly( b.p, mid[ 0 ], mid[ 1 ] ) && Math.abs( ( b.cover ?? b.y ) - yEnd ) < 0.3 ) ) { u += L; continue; }
			// the corners at each end use the mean direction of the two pieces that meet there (no gaps on a bend)
			const dir = ( k ) => { const p = P[ Math.max( 0, k - 1 ) ], q = P[ Math.min( P.length - 1, k + 1 ) ], l = Math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ); return [ ( q[ 0 ] - p[ 0 ] ) / l, ( q[ 1 ] - p[ 1 ] ) / l ]; };
			const [ dax, daz ] = dir( i ), [ dcx, dcz ] = dir( i + 1 );
			const la = [ - daz, dax ], lc = [ - dcz, dcx ]; // left
			const ext0 = i === 0 ? 0.3 : 0, ext1 = i + 2 === P.length ? 0.3 : 0;
			const ax = a[ 0 ] - dax * ext0, az = a[ 1 ] - daz * ext0, cx = c[ 0 ] + dcx * ext1, cz = c[ 1 ] + dcz * ext1;
			const A = [ ax + la[ 0 ] * hw, a[ 2 ], az + la[ 1 ] * hw ], A2 = [ ax - la[ 0 ] * hw, a[ 2 ], az - la[ 1 ] * hw ];
			const C = [ cx + lc[ 0 ] * hw, c[ 2 ], cz + lc[ 1 ] * hw ], C2 = [ cx - lc[ 0 ] * hw, c[ 2 ], cz - lc[ 1 ] * hw ];
			// deck (counter-clockwise from above: right a, right c, left c, left a)
			B.quad( 'ramp', A, C, C2, A2, [ [ 0, u / 4 ], [ 0, ( u + L ) / 4 ], [ 1, ( u + L ) / 4 ], [ 1, u / 4 ] ], false );
			if ( r.kind === 'down' ) {

				// walls up to the ceiling of the ramp hall, and the ceiling (from below)
				B.wall( 'concIn', A[ 0 ], A[ 2 ], C[ 0 ], C[ 2 ], a[ 2 ] - 0.3, c[ 2 ] - 0.3, r.top, r.top, 3, u, null, true );
				B.wall( 'concIn', C2[ 0 ], C2[ 2 ], A2[ 0 ], A2[ 2 ], c[ 2 ] - 0.3, a[ 2 ] - 0.3, r.top, r.top, 3, u, null, true );
				B.quad( 'concIn', [ A[ 0 ], r.top, A[ 2 ] ], [ C[ 0 ], r.top, C[ 2 ] ], [ C2[ 0 ], r.top, C2[ 2 ] ], [ A2[ 0 ], r.top, A2[ 2 ] ], [ [ 0, 0 ], [ L / 3, 0 ], [ L / 3, w / 3 ], [ 0, w / 3 ] ], false );
				// yellow guide stripes on the walls, lamps in the ceiling
				B.wall( 'stripe', A[ 0 ] - la[ 0 ] * 0.02, A[ 2 ] - la[ 1 ] * 0.02, C[ 0 ] - lc[ 0 ] * 0.02, C[ 2 ] - lc[ 1 ] * 0.02, a[ 2 ] + 0.5, c[ 2 ] + 0.5, a[ 2 ] + 0.75, c[ 2 ] + 0.75, 1, 0, null, false );
				for ( let t = 3; t < L; t += 6 ) B.box( 'lamp', a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * t / L, r.top - 0.06, a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * t / L, 1.4, 0.08, 0.25, Math.atan2( dax, daz ), false );

			} else {

				// underside and edges, parapets on both sides
				const t = 0.5;
				B.quad( 'conc', [ A2[ 0 ], A2[ 1 ] - t, A2[ 2 ] ], [ C2[ 0 ], C2[ 1 ] - t, C2[ 2 ] ], [ C[ 0 ], C[ 1 ] - t, C[ 2 ] ], [ A[ 0 ], A[ 1 ] - t, A[ 2 ] ], [ [ 0, 0 ], [ L / 2, 0 ], [ L / 2, w / 2 ], [ 0, w / 2 ] ], false );
				// on a tight bend the parapet on the inside of the turn would cross the lanes: left out there
				const turnAt = k => { if ( k <= 0 || k >= P.length - 1 ) return 0; const p = P[ k - 1 ], o = P[ k ], q = P[ k + 1 ], l1 = Math.hypot( o[ 0 ] - p[ 0 ], o[ 1 ] - p[ 1 ] ) || 1, l2 = Math.hypot( q[ 0 ] - o[ 0 ], q[ 1 ] - o[ 1 ] ) || 1; return ( ( o[ 0 ] - p[ 0 ] ) * ( q[ 1 ] - o[ 1 ] ) - ( o[ 1 ] - p[ 1 ] ) * ( q[ 0 ] - o[ 0 ] ) ) / ( l1 * l2 ) / Math.min( l1, l2 ) * w; };
				const tn = Math.max( Math.abs( turnAt( i ) ), Math.abs( turnAt( i + 1 ) ) ) > 0.5 ? Math.sign( turnAt( i ) + turnAt( i + 1 ) ) : 0;
				for ( const [ p, q, side ] of [ [ A, C, 1 ], [ C2, A2, - 1 ] ] ) {

					if ( tn === side ) continue;
					const top0 = p[ 1 ] + wall, top1 = q[ 1 ] + wall;
					// outside face from under the slab to the top of the parapet
					B.wall( 'conc', q[ 0 ], q[ 2 ], p[ 0 ], p[ 2 ], q[ 1 ] - t - 0.3, p[ 1 ] - t - 0.3, top1, top0, 2, u, null, true );
					B.quad( 'conc', [ p[ 0 ], top0, p[ 2 ] ], [ q[ 0 ], top1, q[ 2 ] ], [ q[ 0 ], top1 + 0.01, q[ 2 ] ], [ p[ 0 ], top0 + 0.01, p[ 2 ] ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 0.1 ], [ 0, 0.1 ] ], false );

				}

				// piers under a bridge ramp, every 12 m where it stands 2.5 m or more above the ground
				if ( r.kind === 'bridge' ) for ( let s = ( 12 - u % 12 ) % 12; s < L; s += 12 ) {

					const x = a[ 0 ] + ( c[ 0 ] - a[ 0 ] ) * s / L, z = a[ 1 ] + ( c[ 1 ] - a[ 1 ] ) * s / L, y = a[ 2 ] + ( c[ 2 ] - a[ 2 ] ) * s / L - t, g = gy( x, z );
					if ( y - g < 2.5 ) continue;
					B.box( 'conc', x, ( y + g - 0.5 ) / 2, z, 0.9, y - g + 0.5, w - 1.5, yawFor( dax, daz ), true );

				}

				// a ramp on a roof stands on a solid base down to the roof
				if ( r.kind === 'roof' ) {

					B.wall( 'conc', C[ 0 ], C[ 2 ], A[ 0 ], A[ 2 ], c[ 2 ] - 6, a[ 2 ] - 6, c[ 2 ], a[ 2 ], 2, u, null, true );
					B.wall( 'conc', A2[ 0 ], A2[ 2 ], C2[ 0 ], C2[ 2 ], a[ 2 ] - 6, c[ 2 ] - 6, a[ 2 ], c[ 2 ], 2, u, null, true );

				}

			}

			u += L;

		}

	}

	buildUnder( B, u, d ) {

		const P = u.p, y = u.y, top = u.ceil;
		// floor with bays, ceiling slab seen from below, walls facing in, columns on an 8.1 m grid, lamp rows
		const ex = P.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) ), tri = THREE.ShapeUtils.triangulateShape( ex, [] );
		const fl = [], fu = [], ce = [], cu = [];
		let ux = 1, uz = 0, best = 0;
		for ( let i = 0; i < P.length; i ++ ) { const a = P[ i ], c = P[ ( i + 1 ) % P.length ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ); if ( l > best ) { best = l; ux = ( c[ 0 ] - a[ 0 ] ) / l; uz = ( c[ 1 ] - a[ 1 ] ) / l; } }
		for ( const t of tri ) {

			const up = [ t[ 0 ], t[ 2 ], t[ 1 ] ], dn = [ t[ 0 ], t[ 1 ], t[ 2 ] ];
			const v0 = ex[ t[ 0 ] ], v1 = ex[ t[ 1 ] ], v2 = ex[ t[ 2 ] ];
			const cr = ( v1.x - v0.x ) * ( v2.y - v0.y ) - ( v1.y - v0.y ) * ( v2.x - v0.x );
			const [ U, Dn ] = cr > 0 ? [ up, dn ] : [ dn, up ];
			for ( const k of U ) { const v = ex[ k ]; fl.push( v.x, y, v.y ); fu.push( ( v.x * ux + v.y * uz ) / 2.5, ( - v.x * uz + v.y * ux ) / 16.5 ); }
			for ( const k of Dn ) { const v = ex[ k ]; ce.push( v.x, top, v.y ); cu.push( v.x / 4, v.y / 4 ); }

		}

		B.tris( 'udeck', fl, fu, false );
		B.tris( 'concIn', ce, cu, false );
		const feet = d.ramps.filter( r => r.kind === 'down' ).map( r => new Ramp( r.pts, r.w + 1.5, 'down' ) );
		for ( let i = 0; i < P.length; i ++ ) {

			const a = P[ i ], c = P[ ( i + 1 ) % P.length ];
			// the edge the ramp comes down onto stays open
			if ( feet.some( f => f.at( ( a[ 0 ] + c[ 0 ] ) / 2, ( a[ 1 ] + c[ 1 ] ) / 2 ) !== null ) ) continue;
			B.wall( 'concIn', a[ 0 ], a[ 1 ], c[ 0 ], c[ 1 ], y - 0.3, y - 0.3, top, top, 3, 0, null, true );
			B.wall( 'stripe', a[ 0 ], a[ 1 ], c[ 0 ], c[ 1 ], y + 0.6, y + 0.6, y + 0.85, y + 0.85, 1, 0, null, false );

		}

		const [ x0, x1, z0, z1 ] = bbox( P ), yaw = yawFor( ux, uz );
		for ( let a = - 400; a < 400; a += 8.1 ) for ( let c = - 400; c < 400; c += 16.5 ) {

			const cx = ( x0 + x1 ) / 2 + ux * a - uz * c, cz = ( z0 + z1 ) / 2 + uz * a + ux * c;
			if ( cx < x0 || cx > x1 || cz < z0 || cz > z1 || ! inPoly( P, cx, cz ) ) continue;
			// keep 3 m off the walls and off the foot of the ramp
			let near = false;
			for ( let i = 0; i < P.length && ! near; i ++ ) { const p = P[ i ], q = P[ ( i + 1 ) % P.length ], l = Math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ) || 1, t = Math.max( 0, Math.min( 1, ( ( cx - p[ 0 ] ) * ( q[ 0 ] - p[ 0 ] ) + ( cz - p[ 1 ] ) * ( q[ 1 ] - p[ 1 ] ) ) / ( l * l ) ) ); if ( Math.hypot( cx - p[ 0 ] - ( q[ 0 ] - p[ 0 ] ) * t, cz - p[ 1 ] - ( q[ 1 ] - p[ 1 ] ) * t ) < 3 ) near = true; }
			for ( const r of d.ramps ) if ( r.kind === 'down' ) { const e = r.pts[ r.pts.length - 1 ]; if ( Math.hypot( cx - e[ 0 ], cz - e[ 1 ] ) < 9 ) near = true; }
			if ( near ) continue;
			B.box( 'concIn', cx, ( y + top ) / 2, cz, 0.6, top - y, 0.6, yaw, true );
			B.box( 'stripe', cx, y + 0.5, cz, 0.62, 0.3, 0.62, yaw, false );
			B.box( 'lamp', cx + uz * 4, top - 0.05, cz - ux * 4, 1.4, 0.08, 0.2, yaw, false );

		}

	}

	buildGarage( B, g, gy, st ) {

		const G = g.plan, lv = g.levels, L = g.len, Wd = g.wid, P = G.P, yaw = yawFor( g.u[ 0 ], g.u[ 1 ] );
		const corners = [ [ 0, 0 ], [ L, 0 ], [ L, Wd ], [ 0, Wd ] ];
		for ( let k = 1; k < lv.length; k ++ ) {

			const y = lv[ k ], top = k === lv.length - 1;
			// slab: around the ramp opening (four strips), deck on top, concrete under
			const strips = [ [ 0, 0, L, 0.6 ], [ 0, G.cE + 0.2, L, Wd ], [ 0, 0.6, G.a0, G.cE + 0.2 ], [ G.a1, 0.6, L, G.cE + 0.2 ] ];
			for ( const [ a0, c0, a1, c1 ] of strips ) {

				const p = [ P( a0, c0 ), P( a1, c0 ), P( a1, c1 ), P( a0, c1 ) ];
				const uvs = p.map( q => [ ( q[ 0 ] * g.u[ 0 ] + q[ 1 ] * g.u[ 1 ] ) / 16.5, ( q[ 0 ] * g.v[ 0 ] + q[ 1 ] * g.v[ 1 ] ) / 2.5 ] );
				const up = p.map( q => [ q[ 0 ], y, q[ 1 ] ] ), dn = p.map( q => [ q[ 0 ], y - SLAB, q[ 1 ] ] );
				// winding: test with the first three corners
				const cr = ( p[ 1 ][ 0 ] - p[ 0 ][ 0 ] ) * ( p[ 2 ][ 1 ] - p[ 0 ][ 1 ] ) - ( p[ 1 ][ 1 ] - p[ 0 ][ 1 ] ) * ( p[ 2 ][ 0 ] - p[ 0 ][ 0 ] );
				if ( cr < 0 ) { B.quad( 'deck', up[ 0 ], up[ 1 ], up[ 2 ], up[ 3 ], [ [ uvs[ 0 ][ 1 ], uvs[ 0 ][ 0 ] ], [ uvs[ 1 ][ 1 ], uvs[ 1 ][ 0 ] ], [ uvs[ 2 ][ 1 ], uvs[ 2 ][ 0 ] ], [ uvs[ 3 ][ 1 ], uvs[ 3 ][ 0 ] ] ], false ); B.quad( 'concIn', dn[ 3 ], dn[ 2 ], dn[ 1 ], dn[ 0 ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ] ], false ); }
				else { B.quad( 'deck', up[ 3 ], up[ 2 ], up[ 1 ], up[ 0 ], [ [ uvs[ 3 ][ 1 ], uvs[ 3 ][ 0 ] ], [ uvs[ 2 ][ 1 ], uvs[ 2 ][ 0 ] ], [ uvs[ 1 ][ 1 ], uvs[ 1 ][ 0 ] ], [ uvs[ 0 ][ 1 ], uvs[ 0 ][ 0 ] ] ], false ); B.quad( 'concIn', dn[ 0 ], dn[ 1 ], dn[ 2 ], dn[ 3 ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ] ], false ); }

			}

			// the slab's edge and the parapet (spandrel panel) all round, solid; on the top deck a higher parapet
			for ( let i = 0; i < 4; i ++ ) {

				const [ a, b ] = [ P( ...corners[ i ] ), P( ...corners[ ( i + 1 ) % 4 ] ) ];
				const h = top ? PARAPET : 1.05;
				// outside faces: corners run counter-clockwise in (a, c) = right-handed?: draw both ways to be safe
				B.wall( 'clad', a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], y - SLAB - 0.1, y - SLAB - 0.1, y + h, y + h, 6, 0, y - SLAB, true );
				B.wall( 'clad', b[ 0 ], b[ 1 ], a[ 0 ], a[ 1 ], y - SLAB - 0.1, y - SLAB - 0.1, y + h, y + h, 6, 0, y - SLAB, false );
				B.wall( 'accent', a[ 0 ], a[ 1 ], b[ 0 ], b[ 1 ], y + h - 0.12, y + h - 0.12, y + h, y + h, 1, 0, null, false );
				B.wall( 'accent', b[ 0 ], b[ 1 ], a[ 0 ], a[ 1 ], y + h - 0.12, y + h - 0.12, y + h, y + h, 1, 0, null, false );

			}

			// lamps on the top deck, lamp strips under the slabs
			if ( top ) for ( let a = 10; a < L - 5; a += 20 ) for ( const c of [ Wd - 1.0, G.cE + 8 ] ) { if ( c > Wd - 0.5 ) continue; const p = P( a, c ); B.box( 'band', p[ 0 ], y + 3, p[ 1 ], 0.16, 6, 0.16 ); B.box( 'lamp', p[ 0 ], y + 6, p[ 1 ], 0.9, 0.12, 0.35, yaw, false ); }

		}

		// columns: a row each side and down the middle, every 8 m, ground to the top slab (solid); stair core at one end
		const cols = [];
		for ( let a = 0.4; a <= L - 0.3; a += ( L - 0.8 ) / Math.round( ( L - 0.8 ) / 8 ) ) for ( const c of [ 0.4, G.cE + 0.6, ( G.cE + Wd ) / 2 + 3, Wd - 0.4 ] ) {

			if ( c > G.cE && c < G.cE + 1 && a > G.a0 - 1 && a < G.a1 + 1 ) { /* between the ramp strips and the bays: keep */ }
			cols.push( P( a, c ) );

		}

		for ( const p of cols ) {

			const g0 = gy( p[ 0 ], p[ 1 ] ) - 0.5, h = lv[ lv.length - 1 ] - SLAB - g0;
			B.box( 'concIn', p[ 0 ], g0 + h / 2, p[ 1 ], 0.5, h, 0.5, yaw, true );

		}

		// ramp strips: deck, a low wall between the two strips and on the outer side
		for ( const r of G.ramps ) {

			const [ a, c ] = r.pts, w = r.w, l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ), dx = ( c[ 0 ] - a[ 0 ] ) / l, dz = ( c[ 1 ] - a[ 1 ] ) / l, lx = - dz, lz = dx, hw = w / 2;
			const A = [ a[ 0 ] + lx * hw, a[ 2 ] - 0.06, a[ 1 ] + lz * hw ], A2 = [ a[ 0 ] - lx * hw, a[ 2 ] - 0.06, a[ 1 ] - lz * hw ], C = [ c[ 0 ] + lx * hw, c[ 2 ] - 0.06, c[ 1 ] + lz * hw ], C2 = [ c[ 0 ] - lx * hw, c[ 2 ] - 0.06, c[ 1 ] - lz * hw ];
			B.quad( 'ramp', A, C, C2, A2, [ [ 0, 0 ], [ 0, l / 4 ], [ 1, l / 4 ], [ 1, 0 ] ], false );
			B.quad( 'concIn', [ A[ 0 ], A[ 1 ] - SLAB, A[ 2 ] ], [ C[ 0 ], C[ 1 ] - SLAB, C[ 2 ] ], [ C2[ 0 ], C2[ 1 ] - SLAB, C2[ 2 ] ], [ A2[ 0 ], A2[ 1 ] - SLAB, A2[ 2 ] ], [ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ] ], false );
			for ( const [ p, q ] of [ [ A, C ], [ C2, A2 ] ] ) {

				B.wall( 'concIn', q[ 0 ], q[ 2 ], p[ 0 ], p[ 2 ], q[ 1 ] - SLAB, p[ 1 ] - SLAB, q[ 1 ] + 0.95, p[ 1 ] + 0.95, 2, 0, null, true );
				B.wall( 'concIn', p[ 0 ], p[ 2 ], q[ 0 ], q[ 2 ], p[ 1 ] - SLAB, q[ 1 ] - SLAB, p[ 1 ] + 0.95, q[ 1 ] + 0.95, 2, 0, null, false );
				B.wall( 'stripe', p[ 0 ], p[ 2 ], q[ 0 ], q[ 2 ], p[ 1 ] + 0.95, q[ 1 ] + 0.95, p[ 1 ] + 1.05, q[ 1 ] + 1.05, 1, 0, null, false );

			}

		}

		// a big P board on the top deck's lift house
		const core = P( L - 6, Wd - 6 ), ty = lv[ lv.length - 1 ];
		B.box( 'clad', core[ 0 ], ty + 1.8, core[ 1 ], 6, 3.6, 6, yaw, true );
		B.box( 'band', core[ 0 ], ty + 3.75, core[ 1 ], 6.4, 0.3, 6.4, yaw, false );
		this.board( B, 'P', '#1b5fae', '#ffffff', core[ 0 ] + g.v[ 0 ] * 3.05, ty + 2.2, core[ 1 ] + g.v[ 1 ] * 3.05, g.u, 2.2, 2.2 );
		this.board( B, 'P', '#1b5fae', '#ffffff', core[ 0 ] - g.u[ 0 ] * 3.05, ty + 2.2, core[ 1 ] - g.u[ 1 ] * 3.05, [ g.v[ 0 ], g.v[ 1 ] ], 2.2, 2.2 );

	}

	// a lit board centred at (x, y, z) in the vertical plane along direction u (facing the left of u... both ways shown)
	board( B, text, bg, fg, x, y, z, u, w, h ) {

		const tex = boardTex( text, bg, fg, w, h );
		const g = new THREE.PlaneGeometry( w, h );
		const m = new THREE.Mesh( g, new THREE.MeshBasicMaterial( { map: tex, side: THREE.DoubleSide } ) );
		m.position.set( x, y, z ); m.rotation.y = Math.atan2( u[ 0 ], u[ 1 ] ) - Math.PI / 2;
		( this.boards || ( this.boards = [] ) ).push( m );

	}

	buildSign( B, s, d, M ) {

		const [ ax, az ] = s.a, [ bx, bz ] = s.b, L = Math.hypot( bx - ax, bz - az );
		if ( L < 1 ) return;
		const ux = ( bx - ax ) / L, uz = ( bz - az ) / L;
		// which side is out: the side with no block of the centre at the board's height
		let nx = uz, nz = - ux;
		const mx = ( ax + bx ) / 2, mz = ( az + bz ) / 2;
		const inside = d.blocks.some( b => b.y > s.y - s.h / 2 && inPoly( b.p, mx + nx * 1.5, mz + nz * 1.5 ) );
		if ( inside ) { nx = - nx; nz = - nz; }
		const name = s.k === 'name';
		const [ bg, fg ] = name ? [ d.style.sign || d.style.band, '#ffffff' ] : ( BRAND[ s.t ] || [ '#22262b', '#ffffff' ] );
		const off = 0.62, cx = mx + nx * off, cz = mz + nz * off;
		// back box (solid in the light, dark edges) and the lit face
		B.box( 'boardBack', mx + nx * ( off - 0.18 ), s.y, mz + nz * ( off - 0.18 ), L + 0.3, s.h + 0.3, 0.3, yawFor( ux, uz ), false );
		const tex = boardTex( name ? s.t : s.t, name ? bg : bg, name ? ( d.style.accent && d.id !== 'nautica' ? '#ffffff' : fg ) : fg, L, s.h );
		const g = new THREE.PlaneGeometry( L, s.h );
		const m = new THREE.Mesh( g, new THREE.MeshBasicMaterial( { map: tex } ) );
		m.position.set( cx + nx * 0.01, s.y, cz + nz * 0.01 );
		m.rotation.y = Math.atan2( nx, nz );
		( this.boards || ( this.boards = [] ) ).push( m );
		if ( name ) B.box( 'accent', mx + nx * ( off - 0.1 ), s.y - s.h / 2 - 0.25, mz + nz * ( off - 0.1 ), L + 0.3, 0.2, 0.3, yawFor( ux, uz ), false );

	}

}
