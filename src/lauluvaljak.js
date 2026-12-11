import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { buildFlags } from './flags.js';
import DATA from './lauluvaljak-data.json';

// Tallinna lauluväljak (the Song Festival Grounds, Narva mnt 95): the song stage of 1960 (Alar Kotli, Henno Sepmann,
// Endel Paalmann), its arch and the fire tower.
//   - the shell is the lidar surface itself (scripts/lauluvaljak/build.py, src/lauluvaljak-data.json): white on top, the wooden
//     acoustic ceiling under it, the arch's rim along the open front running down to its two feet, the low lobes at both ends
//     closed down to the ground, the back wall with the glazed backstage band
//   - the choir stand under the shell: level rows from the front edge back to the back wall, with stair aisles
//   - the fire tower (41 m, lidar) with its lookout and the festival fire bowl, the beam from the shell to it, the white stair
//     tower at the arch's south foot
//   - "Lauluväljaku ring" (781 m) on the grounds' own paved paths and squares, nothing laid over the grass (Martin, 6 Dec 2026:
//     circuits use only roads and paths that really exist; a first version with new asphalt over the field was removed). The lap
//     is routed on OSM's paths (scripts/lauluvaljak/lap.py): the north promenade (start), the field's east curve, its south edge,
//     past the stage's south foot, the square behind the arch. Only the start gantry, the painted line and grid, tyre stacks on
//     the grass outside the tight corners and flags are added; the paths keep their own surface and height.
// The map's own block of the stage and of the tower are cut away (CUTS, convex prisms in the passage format of src/passages.js,
// added in world.js), so everything here is ours: the picture and the collision (closest / raycast hooks like the shopping
// centres). Trees and street furniture inside the structures are cleared (world.treeClear, roads.clearAt).

const G = DATA.grid, LAP = DATA.lap.p, NL = LAP.length;
const PAVED = c => c === 1 || c === 2 || c === 4; // asphalt, paving, setts (surface() % 7)

// point at lap index i (float), offset `off` to the left of the driving direction; [ x, z, dx, dz ]
function lapAt( i, off = 0 ) {

	const n = NL, a = ( ( Math.floor( i ) % n ) + n ) % n, b = ( a + 1 ) % n, f = i - Math.floor( i );
	const p = LAP[ a ], q = LAP[ b ], pa = LAP[ ( a - 1 + n ) % n ], qb = LAP[ ( b + 1 ) % n ];
	let dx = ( q[ 0 ] - pa[ 0 ] ) * ( 1 - f ) + ( qb[ 0 ] - p[ 0 ] ) * f, dz = ( q[ 1 ] - pa[ 1 ] ) * ( 1 - f ) + ( qb[ 1 ] - p[ 1 ] ) * f;
	const L = Math.hypot( dx, dz ) || 1; dx /= L; dz /= L;
	return [ p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * f + dz * off, p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * f - dx * off, dx, dz ];

}

// the nearest lap point's distance (a coarse grid of 8 m cells)
const lapGrid = new Map();
LAP.forEach( ( p, i ) => { const k = Math.floor( p[ 0 ] / 8 ) + ',' + Math.floor( p[ 1 ] / 8 ); let c = lapGrid.get( k ); if ( ! c ) lapGrid.set( k, c = [] ); c.push( i ); } );
function lapDist( x, z ) {

	const a = Math.floor( x / 8 ), b = Math.floor( z / 8 ); let bd = 1e9;
	for ( let i = a - 1; i <= a + 1; i ++ ) for ( let j = b - 1; j <= b + 1; j ++ ) { const c = lapGrid.get( i + ',' + j ); if ( c ) for ( const k of c ) bd = Math.min( bd, Math.hypot( LAP[ k ][ 0 ] - x, LAP[ k ][ 1 ] - z ) ); }
	return bd;

}
const NEAR = 700, SHOW = 1300;
const CX = 3835, CZ = - 900; // the middle of the site
const idle = () => new Promise( r => setTimeout( r, 0 ) );

// ---------- pure geometry, also used before the site is built (cuts, tree clearing) ----------
const hull = pts => {

	const P = pts.slice().sort( ( a, b ) => a[ 0 ] - b[ 0 ] || a[ 1 ] - b[ 1 ] );
	const cr = ( o, a, b ) => ( a[ 0 ] - o[ 0 ] ) * ( b[ 1 ] - o[ 1 ] ) - ( a[ 1 ] - o[ 1 ] ) * ( b[ 0 ] - o[ 0 ] );
	const lo = [], up = [];
	for ( const p of P ) { while ( lo.length >= 2 && cr( lo[ lo.length - 2 ], lo[ lo.length - 1 ], p ) <= 0 ) lo.pop(); lo.push( p ); }
	for ( let i = P.length - 1; i >= 0; i -- ) { const p = P[ i ]; while ( up.length >= 2 && cr( up[ up.length - 2 ], up[ up.length - 1 ], p ) <= 0 ) up.pop(); up.push( p ); }
	return lo.slice( 0, - 1 ).concat( up.slice( 0, - 1 ) );

};
const grow = ( poly, d ) => { const cx = poly.reduce( ( a, p ) => a + p[ 0 ], 0 ) / poly.length, cz = poly.reduce( ( a, p ) => a + p[ 1 ], 0 ) / poly.length; return poly.map( p => { const L = Math.hypot( p[ 0 ] - cx, p[ 1 ] - cz ) || 1; return [ p[ 0 ] + ( p[ 0 ] - cx ) / L * d, p[ 1 ] + ( p[ 1 ] - cz ) / L * d ]; } ); };
const stagePts = [];
for ( let j = 0; j < G.nz; j ++ ) for ( let i = 0; i < G.nx; i ++ ) if ( G.k[ j * G.nx + i ] ) stagePts.push( [ G.x0 + i + 0.5, G.z0 + j + 0.5 ] );
for ( const p of DATA.lip ) stagePts.push( [ p[ 0 ], p[ 1 ] ] );
const STAGE_HULL = grow( hull( stagePts ), 1.2 );
const TOWER_HULL = grow( DATA.tower.p, 0.6 );
const ST = DATA.stair, SU = ST.u, SV = [ - SU[ 1 ], SU[ 0 ] ], SL = Math.min( ST.l, 16 ), SW = Math.min( ST.w, 6.5 );
const STAIR_HULL = [ [ - 1, - 1 ], [ 1, - 1 ], [ 1, 1 ], [ - 1, 1 ] ].map( ( [ a, b ] ) => [ ST.c[ 0 ] + SU[ 0 ] * a * ( SL / 2 + 0.5 ) + SV[ 0 ] * b * ( SW / 2 + 0.5 ), ST.c[ 1 ] + SU[ 1 ] * a * ( SL / 2 + 0.5 ) + SV[ 1 ] * b * ( SW / 2 + 0.5 ) ] );
export const CUTS = [ STAGE_HULL, TOWER_HULL, STAIR_HULL ].map( h => [ 'P', 1000, ...h.flat().map( v => + v.toFixed( 2 ) ) ] );

const inPoly = ( Q, x, z ) => { let c = false; for ( let i = 0, j = Q.length - 1; i < Q.length; j = i ++ ) if ( ( Q[ i ][ 1 ] > z ) !== ( Q[ j ][ 1 ] > z ) && x < ( Q[ j ][ 0 ] - Q[ i ][ 0 ] ) * ( z - Q[ i ][ 1 ] ) / ( Q[ j ][ 1 ] - Q[ i ][ 1 ] ) + Q[ i ][ 0 ] ) c = ! c; return c; };

// where nothing of the map's may stand: the stage, the tower, the stair tower
export function clearAt( x, z ) {

	if ( Math.abs( x - CX ) > 200 || Math.abs( z - CZ ) > 160 ) return false;
	return inPoly( STAGE_HULL, x, z ) || inPoly( TOWER_HULL, x, z ) || inPoly( STAIR_HULL, x, z );

}

// the grounds' paths and squares (inside the lap's hull and 6 m beyond): all one asphalt, as on the real grounds. The base map
// draws them as light raised footways and paving beside the mapped paths' darker asphalt, which showed as a second layer.
const GROUNDS = grow( hull( LAP ), 6 );
export function asphaltAt( x, z ) {

	if ( Math.abs( x - CX ) > 220 || Math.abs( z - CZ ) > 180 ) return false;
	return inPoly( GROUNDS, x, z );

}

// ---------- textures ----------
function canvasTex( w, h, draw, repeat = true ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
	draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c );
	if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	return t;

}

const noise = ( x, w, h, n, a ) => { for ( let i = 0; i < n; i ++ ) { const v = ( Math.random() - 0.5 ) * a; x.fillStyle = v > 0 ? `rgba(255,255,255,${ v / 255 })` : `rgba(0,0,0,${ - v / 255 })`; x.fillRect( Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5 ); } };

// the wooden acoustic ceiling: boards along the shell, dark joints
const woodTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	// warm golden pine boards along the shell, each a touch different, thin dark joints (photos of the ceiling)
	for ( let i = 0; i < 16; i ++ ) { const l = 0.9 + Math.random() * 0.2; x.fillStyle = `rgb(${ Math.min( 255, 196 * l ) | 0 },${ Math.min( 255, 132 * l ) | 0 },${ 72 * l | 0 })`; x.fillRect( 0, i * 16, w, 16 ); }
	for ( let i = 0; i < 900; i ++ ) { x.fillStyle = `rgba(110,62,26,${ Math.random() * 0.12 })`; x.fillRect( Math.random() * w, Math.random() * h, 8 + Math.random() * 40, 1 ); }
	noise( x, w, h, 5000, 22 );
	x.fillStyle = 'rgba(60,34,14,0.6)'; for ( let i = 0; i < 16; i ++ ) x.fillRect( 0, i * 16, w, 1.2 );

} );

// limestone ashlar: pale grey-buff blocks in courses (the ground floor of the back block, the walls of the wings, the tower)
const stoneTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#d8d2c4'; x.fillRect( 0, 0, w, h );
	for ( let r = 0; r < 8; r ++ ) for ( let c = 0; c < 5; c ++ ) { const l = 0.92 + Math.random() * 0.12, o = r % 2 ? 26 : 0; x.fillStyle = `rgb(${ 214 * l | 0 },${ 208 * l | 0 },${ 194 * l | 0 })`; x.fillRect( c * 52 + o, r * 32, 51, 31 ); x.fillRect( c * 52 + o - 260, r * 32, 51, 31 ); }
	noise( x, w, h, 6000, 26 );
	x.fillStyle = 'rgba(120,112,98,0.5)'; for ( let r = 0; r < 8; r ++ ) x.fillRect( 0, r * 32, w, 1 );

} );

// sheet roof: light grey with faint seams
const sheetTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#dfe1e1'; x.fillRect( 0, 0, w, h );
	noise( x, w, h, 4000, 16 );
	x.fillStyle = 'rgba(90,95,100,0.16)'; for ( let i = 0; i < 8; i ++ ) x.fillRect( i * 32, 0, 1.5, h );

} );

// terrace concrete
const stepTex = () => canvasTex( 128, 128, ( x, w, h ) => { x.fillStyle = '#c3c5c3'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 2500, 26 ); } );

// "TALLINNA LAULUVÄLJAK" on the start gantry
const nameTex = () => canvasTex( 1024, 128, ( x, w, h ) => {

	x.fillStyle = '#1b2a3a'; x.fillRect( 0, 0, w, h );
	x.fillStyle = '#f2f2ee'; x.font = 'bold 74px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
	x.fillText( 'TALLINNA LAULUVÄLJAK', w / 2, h / 2 + 4 );
	x.fillStyle = '#0072ce'; x.fillRect( 0, 0, w, 10 ); x.fillStyle = '#111'; x.fillRect( 0, 10, w, 6 ); x.fillStyle = '#fff'; x.fillRect( 0, h - 10, w, 10 );

}, false );

// ---------- geometry helpers ----------
class Geo {

	constructor() { this.p = []; this.c = []; this.u = []; }
	// a triangle with a colour (and texture coordinates when given)
	tri( a, b, c, col, uv ) { this.p.push( ...a, ...b, ...c ); for ( let k = 0; k < 3; k ++ ) this.c.push( col.r, col.g, col.b ); this.u.push( ...( uv || [ 0, 0, 0, 0, 0, 0 ] ) ); }
	quad( a, b, c, d, col, uv ) { this.tri( a, b, c, col, uv && [ ...uv[ 0 ], ...uv[ 1 ], ...uv[ 2 ] ] ); this.tri( a, c, d, col, uv && [ ...uv[ 0 ], ...uv[ 2 ], ...uv[ 3 ] ] ); }
	// an upright box turned by yaw (u = along), bottom at y0
	box( cx, cz, y0, ux, uz, l, w, h, col ) {

		const vx = - uz, vz = ux, P = ( a, b, y ) => [ cx + ux * a + vx * b, y, cz + uz * a + vz * b ];
		const A = l / 2, B = w / 2, y1 = y0 + h;
		const c = [ P( - A, - B, y0 ), P( A, - B, y0 ), P( A, B, y0 ), P( - A, B, y0 ), P( - A, - B, y1 ), P( A, - B, y1 ), P( A, B, y1 ), P( - A, B, y1 ) ];
		const f = ( a, b, cc, d ) => this.quad( c[ a ], c[ b ], c[ cc ], c[ d ], col );
		f( 4, 5, 6, 7 ); f( 0, 3, 2, 1 ); f( 0, 1, 5, 4 ); f( 1, 2, 6, 5 ); f( 2, 3, 7, 6 ); f( 3, 0, 4, 7 );

	}
	build( normals = true ) {

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( this.p, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( this.c, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( this.u, 2 ) );
		if ( normals ) g.computeVertexNormals();
		return g;

	}

}

const C = hex => new THREE.Color( hex );
const WHITE = C( 0xe4e6e6 ), WHITE2 = C( 0xd3d6d7 ), GREY = C( 0xa9adb0 ), DARK = C( 0x2c3036 ), GLASS = C( 0x3c5363 ), RED = C( 0xc8202a ), KWHITE = C( 0xeeeeea ), TYRE = C( 0x1d1e21 ), BLUE = C( 0x0a63b8 );

export class Lauluvaljak {

	constructor( world, scene ) {

		this.world = world; this.scene = scene;
		this.group = new THREE.Group(); this.group.visible = false;
		scene.add( this.group );
		this.state = 0;
		this.vehicle = null;
		this.hook();

	}

	// ---------- the circuit for the modes list: pts every 4 m ( x, z, y ), gates as indices into them ----------
	track() {

		const pts = [], W = this.world;
		for ( let i = 0; i < NL; i += 2 ) pts.push( LAP[ i ][ 0 ], LAP[ i ][ 1 ], + W.height( LAP[ i ][ 0 ], LAP[ i ][ 1 ] ).toFixed( 2 ) );
		this.T = {
			id: 'lauluvaljak', name: 'Lauluväljaku ring', len: DATA.lap.len, pts, gates: DATA.lap.gates.map( g => Math.round( g / 2 ) % ( pts.length / 3 ) ), gw: 10, gh: 5, by: 'lauluvaljak',
			intro: 'Lauluväljaku ring: lauluväljaku enda teedel ja platsidel ümber laulukaare ja lauluvälja. Start on põhjapromenaadil, siis mööda välja idakaart ja lõunaserva tagasi, laululava lõunajala juurest kaare taha ja üle platsi stardisirgele. Teed on kitsad ja kurvid järsud. Sõida väravatest nende järjekorras läbi.',
		};
		return this.T;

	}

	// the paved width at a lap point: how far the path's own surface reaches left (+) and right (-) of the line
	edges( i ) {

		const W = this.world, out = [];
		for ( const side of [ 1, - 1 ] ) {

			let o = 0.5;
			while ( o < 12 ) { const p = lapAt( i, side * o ); if ( ! PAVED( W.surface( p[ 0 ], p[ 1 ] ) % 7 ) ) break; o += 0.25; }
			out.push( o );

		}

		return out;

	}

	hook() {

		const W = this.world, me = this;
		const closest = W.closest.bind( W ), raycast = W.raycast.bind( W );
		const tmp = {}, tp = new THREE.Vector3();
		W.closest = ( p, maxD, target ) => {

			let best = closest( p, maxD, target );
			if ( me.bvh && me.box.distanceToPoint( p ) <= ( best ? best.distance : maxD ) ) {

				const h = me.bvh.closestPointToPoint( p, tmp, 0, best ? best.distance : maxD );
				if ( h && h.distance < ( best ? best.distance : maxD ) ) { best = { point: tp.copy( h.point ).clone(), distance: h.distance }; if ( target ) target.copy( h.point ); }

			}

			return best;

		};

		const ray = new THREE.Raycaster();
		W.raycast = ( origin, dir, far ) => {

			let best = raycast( origin, dir, far );
			if ( me.solidMesh && me.box.distanceToPoint( origin ) <= far ) {

				ray.set( origin, dir ); ray.far = best ? best.distance : far; ray.firstHitOnly = true;
				const h = ray.intersectObject( me.solidMesh, false );
				if ( h.length && ( ! best || h[ 0 ].distance < best.distance ) ) best = h[ 0 ];

			}

			return best;

		};

	}

	// near the site but not built yet: a spawn there waits for it
	pending( x, z ) { return this.state !== 2 && Math.hypot( x - CX, z - CZ ) < NEAR; }

	update( dt, x, z ) {

		const d = Math.hypot( x - CX, z - CZ );
		if ( this.state === 0 && d < NEAR ) { this.state = 1; this.build().catch( e => { console.warn( 'lauluvaljak', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW;

	}

	add( geo, mat, cast = true ) {

		const m = new THREE.Mesh( geo, mat );
		m.receiveShadow = true; m.castShadow = cast;
		this.group.add( m );
		return m;

	}

	async build() {

		const W = this.world;
		const keys = new Set();
		for ( let x = CX - 200; x <= CX + 200; x += 100 ) for ( let z = CZ - 160; z <= CZ + 160; z += 80 ) keys.add( W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		// the street build shapes the terrain round the paths and squares: wait for it so the asphalt sits on the real surface
		// the paths' surfaces: every street chunk the lap and the stage touch must be built first (edges() reads them)
		const need = [ [ 3720, - 920 ], [ 3710, - 985 ], [ 3975, - 985 ], [ 3975, - 790 ], [ 3760, - 840 ], [ 3880, - 780 ] ];
		for ( let t = 0; t < 240 && ! ( W.roads && need.every( ( [ x, z ] ) => W.roads.rasterAt( x, z ) ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		this.mats = {
			white: new THREE.MeshStandardMaterial( { color: 0xffffff, vertexColors: true, roughness: 0.75, metalness: 0.02, emissive: 0x262626, side: THREE.DoubleSide } ),
			rim: new THREE.MeshStandardMaterial( { color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.02, emissive: 0x333333 } ),
			stone: new THREE.MeshStandardMaterial( { map: stoneTex(), vertexColors: true, roughness: 0.9, metalness: 0, emissive: 0x161410, side: THREE.DoubleSide } ),
			sheet: new THREE.MeshStandardMaterial( { map: sheetTex(), vertexColors: true, roughness: 0.6, metalness: 0.1, emissive: 0x202020, side: THREE.DoubleSide } ),
			wood: ( () => { const t = woodTex(); return new THREE.MeshStandardMaterial( { map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.32, roughness: 0.75, metalness: 0 } ); } )(),
			step: new THREE.MeshStandardMaterial( { map: stepTex(), vertexColors: true, roughness: 0.9, emissive: 0x2a2a2a } ),
			glass: new THREE.MeshStandardMaterial( { color: 0x6f8798, roughness: 0.12, metalness: 0.6, emissive: 0x0b1218 } ),
			vc: new THREE.MeshLambertMaterial( { vertexColors: true } ),
			paint: new THREE.MeshLambertMaterial( { vertexColors: true, polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 4 } ),
			name: new THREE.MeshBasicMaterial( { map: nameTex() } ),
		};
		this.solidGeo = new Geo(); // what a car runs into: rows, walls, the low legs, the towers
		this.buildShell(); await idle();
		this.buildStand(); await idle();
		this.buildTower(); this.buildStair(); this.buildGallery(); await idle();
		// no circuit here since 11 Dec 2026 (Martin): no start gantry, painted grid, tyre stacks or flags (buildStart / buildTyres / buildFlags)
		// the collision of the stage and the towers
		const g = this.solidGeo.build( false );
		this.bvh = new MeshBVH( g ); g.boundsTree = this.bvh;
		g.computeBoundingBox(); this.box = g.boundingBox;
		this.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );
		// the circuit's heights from the loaded ground (the paths stand a little over the terrain)
		if ( this.T ) { const P = this.T.pts; for ( let i = 0; i < P.length; i += 3 ) P[ i + 2 ] = + W.ground( P[ i ], P[ i + 1 ], W.height( P[ i ], P[ i + 1 ] ) + 1 ).toFixed( 2 ); }
		this.state = 2;

	}

	// ---------- the shell, its legs and the back wall ----------
	rel( i, j ) { return i < 0 || j < 0 || i >= G.nx || j >= G.nz || ! G.k[ j * G.nx + i ] ? - 1 : this.hs ? this.hs[ j * G.nx + i ] : G.h[ j * G.nx + i ] / 10; }
	kind( i, j ) { return i < 0 || j < 0 || i >= G.nx || j >= G.nz ? 0 : G.k[ j * G.nx + i ]; }
	// the shell's height above the ground at a point (bilinear between cell centres), or -1 outside it
	shellRel( x, z ) {

		const fx = x - G.x0 - 0.5, fz = z - G.z0 - 0.5, i = Math.floor( fx ), j = Math.floor( fz ), a = fx - i, b = fz - j;
		const h = [ this.rel( i, j ), this.rel( i + 1, j ), this.rel( i, j + 1 ), this.rel( i + 1, j + 1 ) ];
		if ( h.some( v => v < 0 ) ) return Math.max( ...h ) < 0 ? - 1 : Math.max( ...h );
		return ( h[ 0 ] * ( 1 - a ) + h[ 1 ] * a ) * ( 1 - b ) + ( h[ 2 ] * ( 1 - a ) + h[ 3 ] * a ) * b;

	}

	lipDist( x, z ) {

		const L = DATA.lip; let best = 1e9;
		for ( let k = 0; k < L.length - 1; k ++ ) {

			const p = L[ k ], q = L[ k + 1 ], dx = q[ 0 ] - p[ 0 ], dz = q[ 1 ] - p[ 1 ], t = Math.max( 0, Math.min( 1, ( ( x - p[ 0 ] ) * dx + ( z - p[ 1 ] ) * dz ) / ( dx * dx + dz * dz ) ) );
			best = Math.min( best, Math.hypot( x - p[ 0 ] - dx * t, z - p[ 1 ] - dz * t ) );

		}

		return best;

	}

	// the shell's height above the ground at any point: bilinear between the cell centres that hold the shell, or the nearest
	// such cell (the polygons' edges reach a little past the outermost centres)
	relAt( x, z ) {

		const fx = x - G.x0 - 0.5, fz = z - G.z0 - 0.5, i = Math.floor( fx ), j = Math.floor( fz ), a = fx - i, b = fz - j;
		let s = 0, w = 0;
		for ( const [ di, dj, ww ] of [ [ 0, 0, ( 1 - a ) * ( 1 - b ) ], [ 1, 0, a * ( 1 - b ) ], [ 0, 1, ( 1 - a ) * b ], [ 1, 1, a * b ] ] ) { const h = this.rel( i + di, j + dj ); if ( h >= 0 ) { s += h * ww; w += ww; } }
		if ( w > 0.05 ) return s / w;
		let best = - 1, bd = 1e9;
		for ( let di = - 2; di <= 3; di ++ ) for ( let dj = - 2; dj <= 3; dj ++ ) { const h = this.rel( i + di, j + dj ); if ( h >= 0 ) { const d = ( di - a ) ** 2 + ( dj - b ) ** 2; if ( d < bd ) { bd = d; best = h; } } }
		return best;

	}

	// the lobes at both ends are the lidar surface itself, which is rough there (people, poles, the edge mixing with the
	// ground): their cells are smoothed among themselves once (ten passes of a 3 x 3 mean over the shell's cells)
	smoothLegs() {

		if ( this.hs ) return;
		const nx = G.nx, nz = G.nz, h = Float32Array.from( G.h, v => v / 10 );
		for ( let it = 0; it < 10; it ++ ) {

			const o = h.slice();
			for ( let j = 0; j < nz; j ++ ) for ( let i = 0; i < nx; i ++ ) {

				if ( G.k[ j * nx + i ] !== 2 ) continue;
				let s = 0, n = 0;
				for ( let dj = - 1; dj <= 1; dj ++ ) for ( let di = - 1; di <= 1; di ++ ) { const a = i + di, b = j + dj; if ( a >= 0 && b >= 0 && a < nx && b < nz && G.k[ b * nx + a ] ) { s += h[ b * nx + a ]; n ++; } }
				o[ j * nx + i ] = s / n;

			}

			h.set( o );

		}

		this.hs = h;

	}

	buildShell() {

		const W = this.world, S = this.solidGeo;
		const top = new Geo(), under = new Geo(), walls = new Geo(), glass = new Geo(), legs = new Geo(), stone = new Geo(), rim = new Geo();
		this.smoothLegs();
		// a polygon as small triangles (edges under maxE), each [ x, z ] x 3
		const tris = ( Q, maxE ) => {

			const out = [], split = ( p, q, r ) => {

				const e = [ [ p, q ], [ q, r ], [ r, p ] ].map( ( [ u, v ] ) => Math.hypot( u[ 0 ] - v[ 0 ], u[ 1 ] - v[ 1 ] ) ), m = Math.max( ...e );
				if ( m < maxE ) { out.push( [ p, q, r ] ); return; }
				const k = e.indexOf( m ), [ A, B, Cc ] = k === 0 ? [ p, q, r ] : k === 1 ? [ q, r, p ] : [ r, p, q ], mid = [ ( A[ 0 ] + B[ 0 ] ) / 2, ( A[ 1 ] + B[ 1 ] ) / 2 ];
				split( A, mid, Cc ); split( mid, B, Cc );

			};
			for ( const [ i, j, k ] of THREE.ShapeUtils.triangulateShape( Q.map( p => new THREE.Vector2( p[ 0 ], p[ 1 ] ) ), [] ) ) split( Q[ i ], Q[ j ], Q[ k ] );
			return out;

		};
		const up = ( a, b, c ) => ( b[ 2 ] - a[ 2 ] ) * ( c[ 0 ] - a[ 0 ] ) - ( b[ 0 ] - a[ 0 ] ) * ( c[ 2 ] - a[ 2 ] ) > 0; // the triangle faces up
		const V = ( p, dy = 0 ) => [ p[ 0 ], W.height( p[ 0 ], p[ 1 ] ) + this.relAt( p[ 0 ], p[ 1 ] ) + dy, p[ 1 ] ];
		const dens = ( P, step, close ) => { const out = []; const Q = close ? P.concat( [ P[ 0 ] ] ) : P; for ( let k = 0; k < Q.length - 1; k ++ ) { const a = Q[ k ], b = Q[ k + 1 ], n = Math.max( 1, Math.ceil( Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) / step ) ); for ( let q = 0; q < n; q ++ ) out.push( a.map( ( v, c ) => v + ( b[ c ] - v ) * q / n ) ); } if ( ! close ) out.push( Q[ Q.length - 1 ] ); return out; };
		const resample = ( P, n ) => {

			const s = [ 0 ]; for ( let k = 1; k < P.length; k ++ ) s.push( s[ k - 1 ] + Math.hypot( P[ k ][ 0 ] - P[ k - 1 ][ 0 ], P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) );
			const T = s[ s.length - 1 ], out = [];
			for ( let q = 0; q <= n; q ++ ) {

				const t = q / n * T; let k = 1; while ( k < P.length - 1 && s[ k ] < t ) k ++;
				const f = Math.max( 0, Math.min( 1, ( t - s[ k - 1 ] ) / ( s[ k ] - s[ k - 1 ] || 1 ) ) );
				out.push( P[ k ].map( ( v, c ) => P[ k - 1 ][ c ] + ( v - P[ k - 1 ][ c ] ) * f ) );

			}

			return out;

		};
		const chaikin = ( P, n ) => { for ( let r = 0; r < n; r ++ ) { const o = [ P[ 0 ] ]; for ( let k = 0; k < P.length - 1; k ++ ) { const a = P[ k ], b = P[ k + 1 ]; o.push( a.map( ( v, c ) => v * 0.75 + b[ c ] * 0.25 ), a.map( ( v, c ) => v * 0.25 + b[ c ] * 0.75 ) ); } o.push( P[ P.length - 1 ] ); P = o; } return P; };
		const smooth1 = ( a, w ) => a.map( ( _, i ) => { let s = 0, n = 0; for ( let k = - w; k <= w; k ++ ) { const j = i + k; if ( j >= 0 && j < a.length ) { s += a[ j ]; n ++; } } return s / n; } );

		// ---- the roof: a smooth surface from the back eave up to the rim, fitted to the lidar ----
		// Both edges are resampled at the same fractions of their length (the lens between the two corners where the back
		// eave meets the rim). Across, the roof rises from the eave to the rim as he + ( hr - he ) * s ^ p: the lidar shows a
		// clean concave sweep (16.6 m at the back, 30.4 m at the rim in the middle), p is fitted per strip and smoothed.
		const L = DATA.lip, BP = DATA.backPoly;
		const near = q => { let bi = 0, bd = 1e9; L.forEach( ( p, i ) => { const d = Math.hypot( p[ 0 ] - q[ 0 ], p[ 1 ] - q[ 1 ] ); if ( d < bd ) { bd = d; bi = i; } } ); return bi; };
		const iA = near( BP[ 0 ] ), iB = near( BP[ BP.length - 1 ] );
		const rimSeg = iA < iB ? L.slice( iA, iB + 1 ) : L.slice( iB, iA + 1 ).reverse();
		const eave = chaikin( BP.map( p => [ p[ 0 ], p[ 1 ] ] ), 3 );
		const NU = 72, NV = 20, R = resample( chaikin( rimSeg.map( p => [ p[ 0 ], p[ 1 ], p[ 2 ] ] ), 2 ), NU ), E = resample( eave, NU );
		const He = smooth1( E.map( p => Math.max( 6, this.relAt( p[ 0 ], p[ 1 ] ) ) ), 4 ), Hr = R.map( p => p[ 2 ] - 0.25 );
		const at = ( u, s ) => [ E[ u ][ 0 ] + ( R[ u ][ 0 ] - E[ u ][ 0 ] ) * s, E[ u ][ 1 ] + ( R[ u ][ 1 ] - E[ u ][ 1 ] ) * s ];
		let Pw = R.map( ( _, u ) => {

			const d = Hr[ u ] - He[ u ];
			if ( d < 2 ) return 1;
			const est = [];
			for ( let s = 0.15; s < 0.9; s += 0.1 ) { const q = at( u, s ), h = this.relAt( q[ 0 ], q[ 1 ] ); if ( h > He[ u ] + 0.2 && h < Hr[ u ] - 0.2 ) est.push( Math.log( ( h - He[ u ] ) / d ) / Math.log( s ) ); }
			est.sort( ( a, b ) => a - b );
			return est.length ? Math.max( 0.9, Math.min( 3, est[ est.length >> 1 ] ) ) : 1.6;

		} );
		Pw = smooth1( Pw, 6 );
		this.roofAt = ( u, s ) => { const q = at( u, s ); return [ q[ 0 ], W.height( q[ 0 ], q[ 1 ] ) + He[ u ] + ( Hr[ u ] - He[ u ] ) * Math.pow( s, Pw[ u ] ), q[ 1 ] ]; };
		const RG = [], ulen = [ 0 ];
		for ( let u = 0; u <= NU; u ++ ) { const row = []; for ( let v = 0; v <= NV; v ++ ) row.push( this.roofAt( u, v / NV ) ); RG.push( row ); }
		for ( let u = 1; u <= NU; u ++ ) ulen.push( ulen[ u - 1 ] + Math.hypot( RG[ u ][ NV >> 1 ][ 0 ] - RG[ u - 1 ][ NV >> 1 ][ 0 ], RG[ u ][ NV >> 1 ][ 2 ] - RG[ u - 1 ][ NV >> 1 ][ 2 ] ) );
		const THICK = 0.6;
		for ( let u = 0; u < NU; u ++ ) for ( let v = 0; v < NV; v ++ ) {

			const a = RG[ u ][ v ], b = RG[ u + 1 ][ v ], c = RG[ u + 1 ][ v + 1 ], d = RG[ u ][ v + 1 ];
			const sv = q => v + q, t = ( uu, vv ) => [ ulen[ uu ] / 7, vv / NV * 6 ];
			let A = a, B = b, Cc = c, D = d;
			if ( ! up( a, b, c ) ) [ A, B, Cc, D ] = [ a, d, c, b ];
			const uvA = up( a, b, c ) ? [ t( u, v ), t( u + 1, v ), t( u + 1, v + 1 ), t( u, v + 1 ) ] : [ t( u, v ), t( u, v + 1 ), t( u + 1, v + 1 ), t( u + 1, v ) ];
			top.quad( A, B, Cc, D, WHITE, uvA );
			// the wooden ceiling: boards along the shell (texture rows run along u)
			const dn = q => [ q[ 0 ], q[ 1 ] - THICK, q[ 2 ] ], w = ( uu, vv ) => [ ulen[ uu ] / 5, vv / NV * 9 ];
			const wA = up( a, b, c ) ? [ w( u, v ), w( u, v + 1 ), w( u + 1, v + 1 ), w( u + 1, v ) ] : [ w( u, v ), w( u + 1, v ), w( u + 1, v + 1 ), w( u, v + 1 ) ];
			if ( up( a, b, c ) ) under.quad( dn( a ), dn( d ), dn( c ), dn( b ), WHITE, wA ); else under.quad( dn( a ), dn( b ), dn( c ), dn( d ), WHITE, wA );
			void sv;

		}

		// ribs under the ceiling: a slim batten every few metres from the back to the rim
		for ( let u = 3; u < NU; u += 6 ) for ( let v = 0; v < NV; v ++ ) {

			const a = RG[ u ][ v ], b = RG[ u ][ v + 1 ], o = 0.12;
			const A = [ a[ 0 ], a[ 1 ] - THICK - 0.02, a[ 2 ] ], B = [ b[ 0 ], b[ 1 ] - THICK - 0.02, b[ 2 ] ];
			const dx = RG[ u + 1 ][ v ][ 0 ] - a[ 0 ], dz = RG[ u + 1 ][ v ][ 2 ] - a[ 2 ], l = Math.hypot( dx, dz ) || 1, sx = dx / l * o, sz = dz / l * o;
			walls.quad( [ A[ 0 ] - sx, A[ 1 ], A[ 2 ] - sz ], [ B[ 0 ] - sx, B[ 1 ], B[ 2 ] - sz ], [ B[ 0 ] - sx, B[ 1 ] - 0.28, B[ 2 ] - sz ], [ A[ 0 ] - sx, A[ 1 ] - 0.28, A[ 2 ] - sz ], C( 0x6a4526 ) );
			walls.quad( [ A[ 0 ] + sx, A[ 1 ] - 0.28, A[ 2 ] + sz ], [ B[ 0 ] + sx, B[ 1 ] - 0.28, B[ 2 ] + sz ], [ B[ 0 ] + sx, B[ 1 ], B[ 2 ] + sz ], [ A[ 0 ] + sx, A[ 1 ], A[ 2 ] + sz ], C( 0x6a4526 ) );

		}

		// the roof's two side edges at the corners (where the lobes begin) are closed by the lobes; along the rim the edge is
		// under the rim beam; along the back the fascia covers it

		// ---- the lobes: the shell's ends running down to the ground, closed all round ----
		for ( const LG of [ DATA.legS, DATA.legN ] ) {

			for ( const [ p, q, r ] of tris( LG, 1.2 ) ) {

				let a = V( p ), b = V( q ), c = V( r );
				if ( ! up( a, b, c ) ) [ b, c ] = [ c, b ];
				legs.tri( a, b, c, WHITE, [ a[ 0 ] / 7, a[ 2 ] / 7, b[ 0 ] / 7, b[ 2 ] / 7, c[ 0 ] / 7, c[ 2 ] / 7 ] ); S.tri( a, b, c, WHITE );

			}

			// a shell, not a solid: its white underside 0.6 m below, an edge band all round, and a wall to the ground only where
			// the lobe comes down low (under 2.6 m), so the stand stays open under it as on the real stage
			for ( const [ p, q, r ] of tris( LG, 1.2 ) ) {

				let a = V( p, - 0.6 ), b = V( q, - 0.6 ), c = V( r, - 0.6 );
				if ( up( a, b, c ) ) [ b, c ] = [ c, b ];
				walls.tri( a, b, c, WHITE );

			}
			const ED = dens( LG, 1, true );
			for ( let k = 0; k < ED.length; k ++ ) {

				const p = ED[ k ], q = ED[ ( k + 1 ) % ED.length ], hp = this.relAt( p[ 0 ], p[ 1 ] ), hq = this.relAt( q[ 0 ], q[ 1 ] );
				walls.quad( V( p, - 0.6 ), V( q, - 0.6 ), V( q ), V( p ), WHITE );
				if ( Math.max( hp, hq ) < 2.6 ) {

					const A = [ p[ 0 ], W.height( p[ 0 ], p[ 1 ] ) - 0.3, p[ 1 ] ], B = [ q[ 0 ], W.height( q[ 0 ], q[ 1 ] ) - 0.3, q[ 1 ] ];
					const quad = [ A, B, V( q, - 0.6 ), V( p, - 0.6 ) ];
					walls.quad( ...quad, WHITE2 ); S.quad( ...quad, WHITE2 );

				}

			}

		}

		// ---- the back: the curved glass front of the backstage block under the eave ----
		// limestone ground floor with windows, a white band, two storeys of glazing in white mullions and transoms, slim white
		// pillars every 5.6 m, and the white fascia of the eave (photos and the 2019 photogrammetry model of the grounds)
		const BK = dens( eave, 1, false ), EH = smooth1( BK.map( p => Math.max( 7, this.relAt( p[ 0 ], p[ 1 ] ) ) ), 3 );
		const STONE = C( 0xd2ccbf ), MULL = C( 0xf1f2f0 );
		let run = 0;
		for ( let k = 0; k < BK.length - 1; k ++ ) {

			const p = BK[ k ], q = BK[ k + 1 ], l = Math.hypot( q[ 0 ] - p[ 0 ], q[ 1 ] - p[ 1 ] ) || 1;
			let nx = ( q[ 1 ] - p[ 1 ] ) / l, nz = - ( q[ 0 ] - p[ 0 ] ) / l;
			if ( nx * ( p[ 0 ] - 3752 ) + nz * ( p[ 1 ] + 924 ) < 0 ) { nx = - nx; nz = - nz; } // outwards
			const g0 = W.height( p[ 0 ], p[ 1 ] ), g1 = W.height( q[ 0 ], q[ 1 ] ), e0 = g0 + EH[ k ], e1 = g1 + EH[ k + 1 ];
			const P = ( pt, y, o = 0 ) => [ pt[ 0 ] + nx * o, y, pt[ 1 ] + nz * o ];
			// the wall itself (solid), stone below, glass above
			stone.quad( P( p, g0 - 0.3 ), P( q, g1 - 0.3 ), P( q, g1 + 4.2 ), P( p, g0 + 4.2 ), STONE, [ [ run / 4, 0 ], [ ( run + l ) / 4, 0 ], [ ( run + l ) / 4, 1.1 ], [ run / 4, 1.1 ] ] );
			S.quad( P( p, g0 - 0.3 ), P( q, g1 - 0.3 ), P( q, e1 ), P( p, e0 ), STONE );
			glass.quad( P( p, g0 + 4.8, - 0.25 ), P( q, g1 + 4.8, - 0.25 ), P( q, e1 - 1.2, - 0.25 ), P( p, e0 - 1.2, - 0.25 ), GLASS );
			// ground floor windows: dark panes between the stone piers
			if ( run % 3.2 < 1.9 ) glass.quad( P( p, g0 + 0.9, 0.03 ), P( q, g1 + 0.9, 0.03 ), P( q, g1 + 3.4, 0.03 ), P( p, g0 + 3.4, 0.03 ), GLASS );
			// the white band over the ground floor, and the sill under the glass
			walls.quad( P( p, g0 + 4.2, 0.08 ), P( q, g1 + 4.2, 0.08 ), P( q, g1 + 4.8, 0.08 ), P( p, g0 + 4.8, 0.08 ), WHITE );
			walls.quad( P( p, g0 + 4.8, 0.08 ), P( q, g1 + 4.8, 0.08 ), P( q, g1 + 4.8, - 0.25 ), P( p, g0 + 4.8, - 0.25 ), WHITE2 );
			// transoms every 2.6 m up the glazing
			for ( let y = 4.8 + 2.6; y < Math.min( EH[ k ], EH[ k + 1 ] ) - 1.6; y += 2.6 ) walls.quad( P( p, g0 + y - 0.07, - 0.2 ), P( q, g1 + y - 0.07, - 0.2 ), P( q, g1 + y + 0.07, - 0.2 ), P( p, g0 + y + 0.07, - 0.2 ), MULL );
			// mullions every 1.4 m and a pillar every 5.6 m
			const m0 = Math.floor( run / 1.4 ), m1 = Math.floor( ( run + l ) / 1.4 );
			for ( let m = m0 + 1; m <= m1; m ++ ) {

				const f = ( m * 1.4 - run ) / l, x = p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * f, z = p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * f, g = W.height( x, z ), eh = EH[ k ] + ( EH[ k + 1 ] - EH[ k ] ) * f;
				const pil = m % 4 === 0, wd = pil ? 0.5 : 0.1, dp = pil ? 0.55 : 0.16;
				walls.box( x + nx * ( dp / 2 - 0.25 ), z + nz * ( dp / 2 - 0.25 ), g + ( pil ? - 0.3 : 4.8 ), ( q[ 0 ] - p[ 0 ] ) / l, ( q[ 1 ] - p[ 1 ] ) / l, wd, dp, eh - ( pil ? - 0.3 : 4.8 ) - 1.1, pil ? WHITE : MULL );

			}

			// the eave's fascia: a white band standing out 0.6 m, with its soffit
			walls.quad( P( p, e0 - 1.35, 0.6 ), P( q, e1 - 1.35, 0.6 ), P( q, e1 + 0.3, 0.6 ), P( p, e0 + 0.3, 0.6 ), WHITE );
			walls.quad( P( p, e0 - 1.35, - 0.3 ), P( q, e1 - 1.35, - 0.3 ), P( q, e1 - 1.35, 0.6 ), P( p, e0 - 1.35, 0.6 ), WHITE2 );
			walls.quad( P( p, e0 + 0.3, 0.6 ), P( q, e1 + 0.3, 0.6 ), P( q, e1 + 0.3, - 0.6 ), P( p, e0 + 0.3, - 0.6 ), WHITE );
			run += l;

		}

		// ---- the rim: a big rounded white beam along the open front, on from the corners down to the two feet ----
		const RL = chaikin( L.map( p => [ p[ 0 ], p[ 1 ], p[ 2 ] ] ), 2 );
		const PR = []; for ( let k = 0; k < 16; k ++ ) { const a = k / 16 * Math.PI * 2, c = Math.cos( a ), s = Math.sin( a ); PR.push( [ Math.sign( c ) * Math.pow( Math.abs( c ), 0.7 ) * 0.85, Math.sign( s ) * Math.pow( Math.abs( s ), 0.7 ) * 0.75 ] ); }
		const ring = RL.map( ( p, k ) => {

			const a = RL[ Math.max( 0, k - 1 ) ], b = RL[ Math.min( RL.length - 1, k + 1 ) ];
			const ga = W.height( a[ 0 ], a[ 1 ] ) + a[ 2 ], gb = W.height( b[ 0 ], b[ 1 ] ) + b[ 2 ];
			const t = new THREE.Vector3( b[ 0 ] - a[ 0 ], gb - ga, b[ 1 ] - a[ 1 ] ).normalize();
			const side = new THREE.Vector3( - t.z, 0, t.x ).normalize(), upv = new THREE.Vector3().crossVectors( side, t ).normalize();
			if ( upv.y < 0 ) upv.negate();
			const y = W.height( p[ 0 ], p[ 1 ] ) + Math.max( p[ 2 ], 0.6 ) - 0.2;
			return PR.map( ( [ s, u ] ) => [ p[ 0 ] + side.x * s + upv.x * u, y + upv.y * u, p[ 1 ] + side.z * s + upv.z * u ] );

		} );
		for ( let k = 0; k < ring.length - 1; k ++ ) for ( let e = 0; e < PR.length; e ++ ) {

			const f = ( e + 1 ) % PR.length, A = ring[ k ][ e ], B = ring[ k ][ f ], Cc = ring[ k + 1 ][ f ], D = ring[ k + 1 ][ e ];
			rim.quad( A, B, Cc, D, WHITE );
			if ( RL[ k ][ 2 ] < 4 ) S.quad( A, B, Cc, D, WHITE );

		}

		// the feet: a sloped concrete block where each end of the rim meets the ground
		for ( const [ p, n ] of [ [ L[ 0 ], L[ 3 ] ], [ L[ L.length - 1 ], L[ L.length - 4 ] ] ] ) {

			const y = W.height( p[ 0 ], p[ 1 ] ) - 0.3, dx = p[ 0 ] - n[ 0 ], dz = p[ 1 ] - n[ 1 ], l = Math.hypot( dx, dz ) || 1;
			rim.box( p[ 0 ], p[ 1 ], y, dx / l, dz / l, 3.2, 2.4, 1.2, WHITE2 ); S.box( p[ 0 ], p[ 1 ], y, dx / l, dz / l, 3.2, 2.4, 1.2, WHITE2 );
			rim.box( p[ 0 ] - dx / l * 0.6, p[ 1 ] - dz / l * 0.6, y + 1.2, dx / l, dz / l, 2.0, 2.0, 0.9, WHITE2 );

		}

		this.add( top.build(), this.mats.sheet );
		this.add( legs.build(), this.mats.sheet );
		this.add( under.build(), this.mats.wood, false );
		this.add( walls.build(), this.mats.white );
		this.add( stone.build(), this.mats.stone );
		this.add( rim.build(), this.mats.rim );
		this.add( glass.build(), this.mats.glass, false );

	}

	// ---------- the choir stand: level rows from the front edge to the back wall ----------
	buildStand() {

		const W = this.world, R = DATA.lip, lip = R.slice( DATA.lipN, R.length - DATA.lipS ), back = DATA.back, S = this.solidGeo;
		// both curves from the north tip to the south tip, sampled at the same fractions of their length
		const sample = ( P, n ) => {

			const s = [ 0 ]; for ( let k = 1; k < P.length; k ++ ) s.push( s[ k - 1 ] + Math.hypot( P[ k ][ 0 ] - P[ k - 1 ][ 0 ], P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) );
			const L = s[ s.length - 1 ], out = [];
			for ( let q = 0; q <= n; q ++ ) {

				const t = q / n * L; let k = 1; while ( k < P.length - 1 && s[ k ] < t ) k ++;
				const f = ( t - s[ k - 1 ] ) / ( s[ k ] - s[ k - 1 ] || 1 );
				out.push( [ P[ k - 1 ][ 0 ] + ( P[ k ][ 0 ] - P[ k - 1 ][ 0 ] ) * f, P[ k - 1 ][ 1 ] + ( P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) * f ] );

			}

			return out;

		};

		const NS = 48, A = sample( lip, NS ), B = sample( back, NS );
		const y0 = W.height( 3771, - 925 ); // the stand's rows are level: heights from the ground at the middle of the front
		const ROWS = 30, F0 = 0.05, F1 = 0.95, RISE = 0.32;
		const at = ( f, q ) => [ A[ q ][ 0 ] + ( B[ q ][ 0 ] - A[ q ][ 0 ] ) * f, A[ q ][ 1 ] + ( B[ q ][ 1 ] - A[ q ][ 1 ] ) * f ];
		// a row's height, held under the shell where the shell comes low (the tips)
		const rowY = ( f, q, k ) => { const p = at( f, q ), s = this.shellRel( p[ 0 ], p[ 1 ] ), g = W.height( p[ 0 ], p[ 1 ] ); const h = y0 + 0.45 + k * RISE; return s > 0 ? Math.min( h, g + s - 2.4 ) : Math.min( h, g + 0.45 ); };
		const g = new Geo(), aisle = q => q % 8 === 4; // stair aisles: every 8th strip
		const tread = C( 0xe2e4e3 ), riser = C( 0xc3c7c9 ), aisleC = C( 0xf0f0ea );
		for ( let k = 0; k < ROWS; k ++ ) {

			const fa = F0 + ( F1 - F0 ) * k / ROWS, fb = F0 + ( F1 - F0 ) * ( k + 1 ) / ROWS;
			for ( let q = 0; q < NS; q ++ ) {

				const pa = at( fa, q ), pb = at( fa, q + 1 ), pc = at( fb, q + 1 ), pd = at( fb, q );
				const ya = rowY( fa, q, k ), yb = rowY( fa, q + 1, k ), yc = rowY( fb, q + 1, k ), yd = rowY( fb, q, k );
				const col = aisle( q ) ? aisleC : tread;
				const uv = [ [ pa[ 0 ] / 3, pa[ 1 ] / 3 ], [ pb[ 0 ] / 3, pb[ 1 ] / 3 ], [ pc[ 0 ] / 3, pc[ 1 ] / 3 ], [ pd[ 0 ] / 3, pd[ 1 ] / 3 ] ];
				g.quad( [ pa[ 0 ], ya, pa[ 1 ] ], [ pd[ 0 ], yd, pd[ 1 ] ], [ pc[ 0 ], yc, pc[ 1 ] ], [ pb[ 0 ], yb, pb[ 1 ] ], col, [ uv[ 0 ], uv[ 3 ], uv[ 2 ], uv[ 1 ] ] );
				// the riser in front of the row, from the row below (the ground for the first)
				const la = k ? rowY( fa, q, k - 1 ) : W.height( pa[ 0 ], pa[ 1 ] ) - 0.2, lb = k ? rowY( fa, q + 1, k - 1 ) : W.height( pb[ 0 ], pb[ 1 ] ) - 0.2;
				const r0 = [ pa[ 0 ], la, pa[ 1 ] ], r1 = [ pb[ 0 ], lb, pb[ 1 ] ], r2 = [ pb[ 0 ], yb, pb[ 1 ] ], r3 = [ pa[ 0 ], ya, pa[ 1 ] ];
				g.quad( r0, r1, r2, r3, riser, [ [ 0, 0 ], [ 1, 0 ], [ 1, 0.2 ], [ 0, 0.2 ] ] );
				if ( k < 3 ) S.quad( r0, r1, r2, r3, riser ); // the first rows are what a car meets

			}

		}

		// the stand's tunnels (photogrammetry model): four mouths low in the stand and the conductor's box high in the middle.
		// A mouth: a dark recess over three rows and two strips with white cheek walls and a blue-grey frame.
		const vom = new Geo(), DARKV = C( 0x1f2328 ), FRAME = C( 0x4b6a86 );
		const mouth = ( q, k0, k1, h ) => {

			const fa = F0 + ( F1 - F0 ) * k0 / ROWS, fb = F0 + ( F1 - F0 ) * k1 / ROWS;
			const p0 = at( fa, q ), p1 = at( fa, q + 2 ), p2 = at( fb, q + 2 ), p3 = at( fb, q );
			const y0 = rowY( fa, q, k0 ) + 0.02, y1 = rowY( fb, q, k1 - 1 ) + 0.02;
			vom.quad( [ p0[ 0 ], y0, p0[ 1 ] ], [ p3[ 0 ], y1, p3[ 1 ] ], [ p2[ 0 ], y1, p2[ 1 ] ], [ p1[ 0 ], y0, p1[ 1 ] ], DARKV );
			for ( const [ a, b ] of [ [ p0, p3 ], [ p1, p2 ] ] ) {

				vom.quad( [ a[ 0 ], y0, a[ 1 ] ], [ b[ 0 ], y1, b[ 1 ] ], [ b[ 0 ], y1 + h, b[ 1 ] ], [ a[ 0 ], y0 + h * 0.4, a[ 1 ] ], WHITE );
				vom.quad( [ a[ 0 ], y0 + h * 0.4, a[ 1 ] ], [ b[ 0 ], y1 + h, b[ 1 ] ], [ b[ 0 ], y1 + h + 0.12, b[ 1 ] ], [ a[ 0 ], y0 + h * 0.4 + 0.12, a[ 1 ] ], FRAME );

			}
			vom.quad( [ p3[ 0 ], y1, p3[ 1 ] ], [ p2[ 0 ], y1, p2[ 1 ] ], [ p2[ 0 ], y1 + h, p2[ 1 ] ], [ p3[ 0 ], y1 + h, p3[ 1 ] ], WHITE );

		};
		for ( const q of [ 7, 17, 29, 39 ] ) mouth( q, 3, 8, 1.1 );
		mouth( 23, 16, 20, 1.6 );
		this.add( vom.build(), this.mats.white );

		// the stand's two open ends: a wall from the ground up to the rows along the tip strips
		for ( const q of [ 0, NS ] ) for ( let k = 0; k < ROWS; k ++ ) {

			const fa = F0 + ( F1 - F0 ) * k / ROWS, fb = F0 + ( F1 - F0 ) * ( k + 1 ) / ROWS, pa = at( fa, q ), pb = at( fb, q );
			g.quad( [ pa[ 0 ], W.height( pa[ 0 ], pa[ 1 ] ) - 0.2, pa[ 1 ] ], [ pb[ 0 ], W.height( pb[ 0 ], pb[ 1 ] ) - 0.2, pb[ 1 ] ], [ pb[ 0 ], rowY( fb, q, k ), pb[ 1 ] ], [ pa[ 0 ], rowY( fa, q, k ), pa[ 1 ] ], riser );

		}

		const m = this.add( g.build(), this.mats.step ); m.material.side = THREE.DoubleSide;

	}

	// ---------- the fire tower: shaft, lookout, the festival fire bowl ----------
	buildTower() {

		const W = this.world, T = DATA.tower, P = T.p, S = this.solidGeo, g = new Geo(), gl = new Geo();
		const cx = P.reduce( ( a, p ) => a + p[ 0 ], 0 ) / 4, cz = P.reduce( ( a, p ) => a + p[ 1 ], 0 ) / 4;
		const ux = P[ 1 ][ 0 ] - P[ 0 ][ 0 ], uz = P[ 1 ][ 1 ] - P[ 0 ][ 1 ], L = Math.hypot( ux, uz ), u = [ ux / L, uz / L ];
		const l = L, w = Math.hypot( P[ 2 ][ 0 ] - P[ 1 ][ 0 ], P[ 2 ][ 1 ] - P[ 1 ][ 1 ] );
		const y0 = W.height( cx, cz ) - 0.3, H = T.h;
		const shaftTop = H - 6.5, look = H - 6.5, roof = H - 2.2;
		// the shaft: limestone piers at the four corners (photos: pale ashlar), the glazed stair between them on every side
		gl.box( cx, cz, y0, u[ 0 ], u[ 1 ], l * 0.8, w * 0.8, shaftTop, GLASS );
		const st = new Geo();
		for ( const a of [ - 1, 1 ] ) for ( const b of [ - 1, 1 ] ) {

			const px = cx + u[ 0 ] * a * l * 0.33 - u[ 1 ] * b * w * 0.33, pz = cz + u[ 1 ] * a * l * 0.33 + u[ 0 ] * b * w * 0.33;
			st.box( px, pz, y0, u[ 0 ], u[ 1 ], l * 0.34, w * 0.34, shaftTop, C( 0xffffff ) );

		}
		// box() gives no texture coordinates: lay the ashlar by height on every face
		const sg = st.build( false ), sp = sg.attributes.position, su = sg.attributes.uv;
		for ( let k = 0; k < sp.count; k ++ ) su.setXY( k, ( sp.getX( k ) + sp.getZ( k ) ) / 3, sp.getY( k ) / 2.6 );
		sg.computeVertexNormals();
		this.add( sg, this.mats.stone );
		// floor bands every 3.3 m (the stair landings)
		for ( let y = 3.3; y < shaftTop; y += 3.3 ) g.box( cx, cz, y0 + y, u[ 0 ], u[ 1 ], l * 0.98, w * 0.98, 0.35, WHITE2 );
		// the lookout: a glazed room a little wider than the shaft, a slab roof, then the fire bowl on a stem
		g.box( cx, cz, y0 + look - 0.4, u[ 0 ], u[ 1 ], l + 1.2, w + 1.2, 0.4, WHITE );
		gl.box( cx, cz, y0 + look, u[ 0 ], u[ 1 ], l + 0.8, w + 0.8, roof - look, GLASS );
		for ( const a of [ - 1, 1 ] ) for ( const b of [ - 1, 1 ] ) g.box( cx + u[ 0 ] * a * ( l / 2 + 0.35 ) - u[ 1 ] * b * ( w / 2 + 0.35 ), cz + u[ 1 ] * a * ( l / 2 + 0.35 ) + u[ 0 ] * b * ( w / 2 + 0.35 ), y0 + look, u[ 0 ], u[ 1 ], 0.3, 0.3, roof - look, WHITE );
		g.box( cx, cz, y0 + roof, u[ 0 ], u[ 1 ], l + 1.6, w + 1.6, 0.55, WHITE );
		g.box( cx, cz, y0 + roof + 0.55, u[ 0 ], u[ 1 ], 0.7, 0.7, 1.2, DARK );
		const geos = [ g.build(), gl.build() ];
		const bowl = new THREE.LatheGeometry( [ new THREE.Vector2( 0.1, 0 ), new THREE.Vector2( 0.9, 0.12 ), new THREE.Vector2( 1.55, 0.55 ), new THREE.Vector2( 1.85, 1.0 ), new THREE.Vector2( 1.7, 1.06 ), new THREE.Vector2( 0.2, 0.62 ) ], 20 );
		bowl.translate( cx, y0 + roof + 1.7, cz );
		this.add( geos[ 0 ], this.mats.white );
		this.add( geos[ 1 ], this.mats.glass, false );
		this.add( bowl, new THREE.MeshStandardMaterial( { color: 0x3a3d40, roughness: 0.45, metalness: 0.8 } ) );
		S.box( cx, cz, y0, u[ 0 ], u[ 1 ], l, w, 8, WHITE );

	}

	// the white stair and lift block at the arch's south foot (photos, photogrammetry): a white concrete frame, storey slabs
	// standing out 0.4 m, glass between them set back, a solid end wall and a roof parapet. The map's block there is cut away.
	buildStair() {

		const W = this.world, S = this.solidGeo, g = new Geo(), gl = new Geo(), c = ST.c, l = SL, w = SW, h = ST.h || 12;
		const y0 = W.height( c[ 0 ], c[ 1 ] ) - 0.3, U = SU, V = SV;
		const P = ( a, b ) => [ c[ 0 ] + U[ 0 ] * a + V[ 0 ] * b, c[ 1 ] + U[ 1 ] * a + V[ 1 ] * b ];
		const levels = Math.max( 3, Math.round( h / 3.3 ) ), fh = h / levels;
		gl.box( c[ 0 ], c[ 1 ], y0, U[ 0 ], U[ 1 ], l - 0.6, w - 0.6, h, GLASS );
		for ( let k = 0; k <= levels; k ++ ) g.box( c[ 0 ], c[ 1 ], y0 + k * fh - ( k ? 0.35 : 0 ), U[ 0 ], U[ 1 ], l + 0.4, w + 0.4, k ? 0.35 : 0.3, WHITE );
		// the frame: columns every ~4 m along, at both long faces, and solid white end walls
		const nc = Math.max( 2, Math.round( l / 4 ) );
		for ( let i = 0; i <= nc; i ++ ) for ( const b of [ - w / 2, w / 2 ] ) { const p = P( - l / 2 + l * i / nc, b ); g.box( p[ 0 ], p[ 1 ], y0, U[ 0 ], U[ 1 ], 0.35, 0.35, h, WHITE ); }
		for ( const a of [ - l / 2, l / 2 ] ) { const p = P( a, 0 ); g.box( p[ 0 ], p[ 1 ], y0, U[ 0 ], U[ 1 ], 0.3, w, h + 0.9, WHITE2 ); }
		// mullions in the glass, and the roof parapet
		for ( let i = 0; i < nc * 3; i ++ ) for ( const b of [ - w / 2 + 0.3, w / 2 - 0.3 ] ) { const p = P( - l / 2 + l * ( i + 0.5 ) / ( nc * 3 ), b ); g.box( p[ 0 ], p[ 1 ], y0, U[ 0 ], U[ 1 ], 0.08, 0.1, h, C( 0xf0f0ee ) ); }
		for ( const b of [ - w / 2, w / 2 ] ) { const p = P( 0, b ); g.box( p[ 0 ], p[ 1 ], y0 + h, U[ 0 ], U[ 1 ], l, 0.25, 0.9, WHITE ); }
		this.add( g.build(), this.mats.white );
		this.add( gl.build(), this.mats.glass, false );
		S.box( c[ 0 ], c[ 1 ], y0, U[ 0 ], U[ 1 ], l, w, h, WHITE );

	}

	// the north wing's back wall: limestone from the shell's north end to the tower (lidar about 6.5 m), white coping on top
	buildGallery() {

		const W = this.world, S = this.solidGeo, st = new Geo(), g = new Geo(), a = DATA.gallery.a, b = DATA.gallery.b;
		const dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ], L = Math.hypot( dx, dz ), u = [ dx / L, dz / L ];
		const top = Math.max( 5.5, Math.min( 8.5, DATA.gallery.top || 6.5 ) ), yt = W.height( 3790, - 960.5 ) + top;
		for ( let s0 = 0; s0 < L; s0 += 2 ) {

			const sl = Math.min( 2, L - s0 ), x = a[ 0 ] + u[ 0 ] * ( s0 + sl / 2 ), z = a[ 1 ] + u[ 1 ] * ( s0 + sl / 2 ), y = W.height( x, z ) - 0.3;
			st.box( x, z, y, u[ 0 ], u[ 1 ], sl + 0.01, 0.8, yt - 0.35 - y, WHITE );
			g.box( x, z, yt - 0.35, u[ 0 ], u[ 1 ], sl + 0.01, 1.05, 0.35, WHITE );
			S.box( x, z, y, u[ 0 ], u[ 1 ], sl, 0.8, 4, WHITE );

		}

		const sg = st.build( false ), sp = sg.attributes.position, su = sg.attributes.uv;
		for ( let k = 0; k < sp.count; k ++ ) su.setXY( k, ( sp.getX( k ) * u[ 0 ] + sp.getZ( k ) * u[ 1 ] ) / 3, sp.getY( k ) / 2.6 );
		sg.computeVertexNormals();
		this.add( sg, this.mats.stone );
		this.add( g.build(), this.mats.white );

	}

	// ---------- the circuit's few additions; the paths themselves stay as the map has them ----------
	// the start: a gantry over the north promenade with the name board and the lights, the chequered line and the grid
	buildStart() {

		const W = this.world, g0 = DATA.lap.gates[ 0 ], g = new Geo(), paint = new Geo(), S = this.solidGeo;
		const [ eL, eR ] = this.edges( g0 ), p = lapAt( g0, 0 ), ux = p[ 2 ], uz = p[ 3 ];
		const Y = q => W.ground( q[ 0 ], q[ 1 ], W.height( q[ 0 ], q[ 1 ] ) + 1 ) + 0.015;
		const L = lapAt( g0, eL + 1.0 ), R = lapAt( g0, - eR - 1.0 );
		for ( const q of [ L, R ] ) { const y = W.height( q[ 0 ], q[ 1 ] ) - 0.2; g.box( q[ 0 ], q[ 1 ], y, ux, uz, 0.5, 0.5, 6.2, C( 0x6d737a ) ); S.box( q[ 0 ], q[ 1 ], y, ux, uz, 0.5, 0.5, 6, C( 0x6d737a ) ); }
		const mid = lapAt( g0, ( eL - eR ) / 2 ), span = eL + eR + 2.6, yb = Y( p ) + 5.0;
		g.box( mid[ 0 ], mid[ 1 ], yb, uz, - ux, span, 0.6, 1.2, C( 0x6d737a ) );
		for ( let k = - 2; k <= 2; k ++ ) g.box( mid[ 0 ] + uz * k * 0.7 - ux * 0.36, mid[ 1 ] - ux * k * 0.7 - uz * 0.36, yb - 0.5, ux, uz, 0.12, 0.42, 0.42, C( 0x6a0d0d ) );
		this.add( g.build(), this.mats.vc );
		const board = new THREE.PlaneGeometry( span - 0.6, ( span - 0.6 ) / 8 );
		for ( const f of [ 1, - 1 ] ) { const b = board.clone(); b.rotateY( Math.atan2( ux * f, uz * f ) ); b.translate( mid[ 0 ] + ux * f * 0.32, yb + 0.6, mid[ 1 ] + uz * f * 0.32 ); this.add( b, this.mats.name, false ); }
		// the line, 1.2 m deep, over the path's own width
		const cells = Math.max( 8, Math.round( ( eL + eR ) / 0.6 ) );
		const quad = ( A, B, Cc, D, col ) => { const a = [ A[ 0 ], Y( A ), A[ 1 ] ], b = [ B[ 0 ], Y( B ), B[ 1 ] ], c = [ Cc[ 0 ], Y( Cc ), Cc[ 1 ] ], d = [ D[ 0 ], Y( D ), D[ 1 ] ]; paint.quad( a, d, c, b, col ); };
		for ( let a = 0; a < cells; a ++ ) for ( let b = 0; b < 3; b ++ ) {

			const o0 = eL - a * ( eL + eR ) / cells, o1 = eL - ( a + 1 ) * ( eL + eR ) / cells, f0 = g0 - 0.3 + b * 0.2, f1 = f0 + 0.2;
			quad( lapAt( f0, o0 ), lapAt( f0, o1 ), lapAt( f1, o1 ), lapAt( f1, o0 ), ( a + b ) % 2 ? C( 0x16171a ) : KWHITE );

		}

		// the grid: six boxes, two by two, behind the line, inside the path's width
		const half = Math.min( eL, eR ) - 0.3;
		if ( half > 1.8 ) for ( let k = 0; k < 6; k ++ ) {

			const f = g0 - 2 - k * 2.5, o = ( k % 2 ? - 1 : 1 ) * half * 0.5, hw = Math.min( 1.2, half * 0.45 ), ln = 0.12;
			quad( lapAt( f, o + hw ), lapAt( f, o - hw ), lapAt( f + ln / 2, o - hw ), lapAt( f + ln / 2, o + hw ), KWHITE );
			quad( lapAt( f - 2.2, o + hw ), lapAt( f - 2.2, o + hw - ln ), lapAt( f, o + hw - ln ), lapAt( f, o + hw ), KWHITE );
			quad( lapAt( f - 2.2, o - hw + ln ), lapAt( f - 2.2, o - hw ), lapAt( f, o - hw ), lapAt( f, o - hw + ln ), KWHITE );

		}

		const pg = paint.build(), n = pg.attributes.normal, P = pg.attributes.position;
		for ( let k = 0; k < P.count; k += 3 ) if ( n.getY( k ) < 0 ) for ( const at of [ P, pg.attributes.color ] ) { const t = [ at.getX( k + 1 ), at.getY( k + 1 ), at.getZ( k + 1 ) ]; at.setXYZ( k + 1, at.getX( k + 2 ), at.getY( k + 2 ), at.getZ( k + 2 ) ); at.setXYZ( k + 2, ...t ); }
		pg.computeVertexNormals();
		const m = this.add( pg, this.mats.paint, false ); m.renderOrder = 2;

	}

	// tyre stacks on the grass outside the tight corners (never on a path, under a tree or near the lap's other parts)
	buildTyres() {

		const W = this.world, T = DATA.lap.turn, stacks = [];
		for ( let i = 0; i < NL; i ++ ) {

			if ( Math.abs( T[ i ] ) < 0.05 ) continue;
			const side = T[ i ] > 0 ? 1 : - 1, e = this.edges( i )[ side > 0 ? 0 : 1 ];
			for ( let h = 0; h < 3; h ++ ) {

				const p = lapAt( i + h / 3, side * ( e + 1.6 ) );
				if ( PAVED( W.surface( p[ 0 ], p[ 1 ] ) % 7 ) || lapDist( p[ 0 ], p[ 1 ] ) < e + 1.2 ) continue;
				if ( inPoly( STAGE_HULL, p[ 0 ], p[ 1 ] ) || inPoly( TOWER_HULL, p[ 0 ], p[ 1 ] ) || inPoly( STAIR_HULL, p[ 0 ], p[ 1 ] ) ) continue;
				if ( W.treesNear( p[ 0 ], p[ 1 ], 1.2 ).some( t => ! t.type ) ) continue;
				stacks.push( p );

			}

		}

		if ( ! stacks.length ) return;
		const pts = []; for ( let k = 0; k < 3; k ++ ) { const y = k * 0.2; pts.push( new THREE.Vector2( 0.25, y ), new THREE.Vector2( 0.31, y + 0.035 ), new THREE.Vector2( 0.325, y + 0.1 ), new THREE.Vector2( 0.31, y + 0.165 ), new THREE.Vector2( 0.25, y + 0.2 ) ); }
		pts.push( new THREE.Vector2( 0.13, 0.6 ), new THREE.Vector2( 0, 0.6 ) );
		const im = new THREE.InstancedMesh( new THREE.LatheGeometry( pts, 9 ), new THREE.MeshLambertMaterial( { color: 0xffffff } ), stacks.length );
		const m4 = new THREE.Matrix4(), col = new THREE.Color();
		stacks.forEach( ( s, k ) => {

			const y = W.height( s[ 0 ], s[ 1 ] );
			m4.makeTranslation( s[ 0 ], y, s[ 1 ] ); im.setMatrixAt( k, m4 );
			im.setColorAt( k, Math.floor( k / 3 ) % 4 === 0 ? col.setHex( 0xd8d8d2 ) : col.copy( TYRE ) );
			this.solidGeo.box( s[ 0 ], s[ 1 ], y, 1, 0, 0.62, 0.62, 0.6, TYRE );

		} );
		im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
		this.group.add( im );

	}

	// Estonian and Tallinn flags in turn on the grass beside the start straight
	buildFlags() {

		const W = this.world, g0 = DATA.lap.gates[ 0 ], list = [];
		for ( let k = - 5; k <= 5; k ++ ) {

			const i = g0 + k * 3, e = this.edges( i )[ 1 ], p = lapAt( i, - e - 2.2 );
			if ( PAVED( W.surface( p[ 0 ], p[ 1 ] ) % 7 ) || W.treesNear( p[ 0 ], p[ 1 ], 1.0 ).some( t => ! t.type ) ) continue;
			list.push( { x: p[ 0 ], z: p[ 1 ], y: W.height( p[ 0 ], p[ 1 ] ), code: k % 2 ? 'tln' : 'ee', h: 8 } );

		}

		const f = list.length && buildFlags( list );
		if ( f ) this.group.add( f.group );

	}

}
