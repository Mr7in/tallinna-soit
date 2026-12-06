import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { buildFlags } from './flags.js';
import DATA from './lauluvaljak-data.json';

// Tallinna lauluväljak (the Song Festival Grounds, Narva mnt 95): the song stage of 1960 (Alar Kotli, Henno Sepmann,
// Endel Paalmann), its arch, the fire tower and a circuit round the arch and the singing field.
//   - the shell is the lidar surface itself (scripts/lauluvaljak/build.py, src/lauluvaljak-data.json): white on top, the wooden
//     acoustic ceiling under it, the arch's rim along the open front running down to its two feet, the low lobes at both ends
//     closed down to the ground, the back wall with the glazed backstage band
//   - the choir stand under the shell: level rows from the front edge back to the back wall, with stair aisles
//   - the fire tower (41 m, lidar) with its lookout and the festival fire bowl, the beam from the shell to it, the white stair
//     tower at the arch's south foot
//   - "Lauluväljaku ring" (747 m): fresh asphalt laid on the promenade round the field and on the squares behind the arch,
//     red and white kerbs, tyre walls outside the corners, the start gantry and grid on the north straight, Estonian and
//     Tallinn flags. It stays up in free roam; the field's paths and squares stay open.
// The map's own block of the stage and of the tower are cut away (CUTS, convex prisms in the passage format of src/passages.js,
// added in world.js), so everything here is ours: the picture and the collision (closest / raycast hooks like the shopping
// centres). Trees and street furniture on the lap are cleared (world.treeClear, roads.clearAt).

const G = DATA.grid, LAP = DATA.lap.p, NL = LAP.length;
const HALF = 4.0; // the track is 8 m wide
const SKIRT = 0.9; // the asphalt edge runs down to the ground over this
const RIB = 0.16; // the new asphalt lies this far over the terrain (over the map's paths and squares)
const NEAR = 700, SHOW = 1300;
const CX = 3835, CZ = - 900; // the middle of the site
const idle = () => new Promise( r => setTimeout( r, 0 ) );

// ---------- pure geometry, also used before the site is built (cuts, tree clearing, the circuit) ----------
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
export const CUTS = [ STAGE_HULL, TOWER_HULL ].map( h => [ 'P', 1000, ...h.flat().map( v => + v.toFixed( 2 ) ) ] );

const inPoly = ( Q, x, z ) => { let c = false; for ( let i = 0, j = Q.length - 1; i < Q.length; j = i ++ ) if ( ( Q[ i ][ 1 ] > z ) !== ( Q[ j ][ 1 ] > z ) && x < ( Q[ j ][ 0 ] - Q[ i ][ 0 ] ) * ( z - Q[ i ][ 1 ] ) / ( Q[ j ][ 1 ] - Q[ i ][ 1 ] ) + Q[ i ][ 0 ] ) c = ! c; return c; };

// the lap: points every 2 m, a grid of 8 m cells for the nearest-point question
const lapGrid = new Map();
LAP.forEach( ( p, i ) => { const k = Math.floor( p[ 0 ] / 8 ) + ',' + Math.floor( p[ 1 ] / 8 ); let c = lapGrid.get( k ); if ( ! c ) lapGrid.set( k, c = [] ); c.push( i ); } );
// nearest lap point within r: { i, d (signed: + left of the driving direction), along } or null
function nearLap( x, z, r ) {

	const a = Math.floor( x / 8 ), b = Math.floor( z / 8 ), n = Math.ceil( r / 8 );
	let best = - 1, bd = r * r;
	for ( let i = a - n; i <= a + n; i ++ ) for ( let j = b - n; j <= b + n; j ++ ) { const c = lapGrid.get( i + ',' + j ); if ( c ) for ( const k of c ) { const p = LAP[ k ], d = ( p[ 0 ] - x ) ** 2 + ( p[ 1 ] - z ) ** 2; if ( d < bd ) { bd = d; best = k; } } }
	if ( best < 0 ) return null;
	// the distance to the polyline, not the point: the segment on either side
	let out = null;
	for ( const k of [ ( best - 1 + NL ) % NL, best ] ) {

		const p = LAP[ k ], q = LAP[ ( k + 1 ) % NL ], dx = q[ 0 ] - p[ 0 ], dz = q[ 1 ] - p[ 1 ], L2 = dx * dx + dz * dz;
		const t = Math.max( 0, Math.min( 1, ( ( x - p[ 0 ] ) * dx + ( z - p[ 1 ] ) * dz ) / L2 ) ), px = p[ 0 ] + dx * t, pz = p[ 1 ] + dz * t;
		const d = Math.hypot( x - px, z - pz );
		if ( ! out || d < Math.abs( out.d ) ) { const L = Math.sqrt( L2 ), side = ( dx * ( z - p[ 1 ] ) - dz * ( x - p[ 0 ] ) ) < 0 ? 1 : - 1; out = { i: k, t, d: d * side, ux: dx / L, uz: dz / L }; }

	}

	return out;

}

// point at lap index i (float), offset `off` to the left of the driving direction
function lapAt( i, off = 0 ) {

	const n = NL, a = ( ( Math.floor( i ) % n ) + n ) % n, b = ( a + 1 ) % n, f = i - Math.floor( i );
	const p = LAP[ a ], q = LAP[ b ];
	const pa = LAP[ ( a - 1 + n ) % n ], qb = LAP[ ( b + 1 ) % n ];
	let dx = ( q[ 0 ] - pa[ 0 ] ) * ( 1 - f ) + ( qb[ 0 ] - p[ 0 ] ) * f, dz = ( q[ 1 ] - pa[ 1 ] ) * ( 1 - f ) + ( qb[ 1 ] - p[ 1 ] ) * f;
	const L = Math.hypot( dx, dz ) || 1; dx /= L; dz /= L;
	// left of the driving direction (x east, z south): ( dz, -dx )
	return [ p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * f + dz * off, p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * f - dx * off, dx, dz ];

}

// where nothing of the map's may stand: the asphalt with its edge, the stage, the tower, the stair tower
export function clearAt( x, z ) {

	if ( Math.abs( x - CX ) > 200 || Math.abs( z - CZ ) > 160 ) return false;
	const n = nearLap( x, z, HALF + SKIRT + 2 );
	if ( n ) return true;
	return inPoly( STAGE_HULL, x, z ) || inPoly( TOWER_HULL, x, z ) || inPoly( STAIR_HULL, x, z );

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

// track surface: u across, v along (8 m a repeat). Fresh dark asphalt, two rubbered lines, lighter dust at the edges
const trackTex = () => canvasTex( 128, 256, ( x, w, h ) => {

	x.fillStyle = '#56575b'; x.fillRect( 0, 0, w, h );
	noise( x, w, h, 5200, 40 );
	for ( const c of [ 0.32, 0.68 ] ) { const g = x.createLinearGradient( ( c - 0.12 ) * w, 0, ( c + 0.12 ) * w, 0 ); g.addColorStop( 0, 'rgba(10,10,12,0)' ); g.addColorStop( 0.5, 'rgba(10,10,12,0.26)' ); g.addColorStop( 1, 'rgba(10,10,12,0)' ); x.fillStyle = g; x.fillRect( 0, 0, w, h ); }
	// white edge lines
	x.fillStyle = 'rgba(236,236,232,0.92)'; x.fillRect( 2, 0, 4, h ); x.fillRect( w - 6, 0, 4, h );

} );

// the wooden acoustic ceiling: boards along the shell, dark joints
const woodTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	for ( let i = 0; i < 16; i ++ ) { const l = 0.42 + Math.random() * 0.12; x.fillStyle = `rgb(${ Math.min( 255, 150 * l * 2.3 ) | 0 },${ 98 * l * 2.3 | 0 },${ 58 * l * 2.3 | 0 })`; x.fillRect( 0, i * 16, w, 16 ); }
	noise( x, w, h, 6000, 30 );
	x.fillStyle = 'rgba(40,24,12,0.55)'; for ( let i = 0; i < 16; i ++ ) x.fillRect( 0, i * 16, w, 1.5 );

} );

// sheet roof: light grey with faint seams
const sheetTex = () => canvasTex( 256, 256, ( x, w, h ) => {

	x.fillStyle = '#dfe1e1'; x.fillRect( 0, 0, w, h );
	noise( x, w, h, 4000, 16 );
	x.fillStyle = 'rgba(90,95,100,0.16)'; for ( let i = 0; i < 8; i ++ ) x.fillRect( i * 32, 0, 1.5, h );

} );

// terrace concrete
const stepTex = () => canvasTex( 128, 128, ( x, w, h ) => { x.fillStyle = '#c3c5c3'; x.fillRect( 0, 0, w, h ); noise( x, w, h, 2500, 26 ); } );

// "TALLINNA LAULUVÄLJAK" on the gantry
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
		this.cells = new Map(); // tyre stacks and posts by 16 m cell (treesNear)
		this.vehicle = null;
		this.hook();

	}

	// ---------- the circuit for the modes list: pts every 4 m ( x, z, y ), gates as indices into them ----------
	track() {

		const pts = [], H = this.world;
		for ( let i = 0; i < NL; i += 2 ) pts.push( LAP[ i ][ 0 ], LAP[ i ][ 1 ], + ( H.height( LAP[ i ][ 0 ], LAP[ i ][ 1 ] ) + RIB ).toFixed( 2 ) );
		this.T = {
			id: 'lauluvaljak', name: 'Lauluväljaku ring', len: DATA.lap.len, pts, gates: DATA.lap.gates.map( g => Math.round( g / 2 ) % ( pts.length / 3 ) ), gw: 11, gh: 5, by: 'lauluvaljak',
			intro: 'Lauluväljaku ring: värske asfalt ümber laulukaare ja lauluväljaku. Start on põhjasirgel tuletorni juures, siis mööda lauluvälja idakaart, mööda edelaserva tagasi laululava lõunajala juurde ja kaare tagant läbi platsi. Punavalged teekivid on kurvide sees, rehvimüürid väljaspool. Sõida väravatest nende järjekorras läbi.',
		};
		return this.T;

	}

	// ---------- physics hooks ----------
	trackY( x, z ) { return this.world.height( x, z ) + RIB; }

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), treesNear = W.treesNear.bind( W ), closest = W.closest.bind( W ), raycast = W.raycast.bind( W );
		const near = ( x, z ) => Math.abs( x - CX ) < 200 && Math.abs( z - CZ ) < 160;
		W.ground = ( x, z, yRef ) => {

			if ( ! near( x, z ) ) return ground( x, z, yRef );
			const n = nearLap( x, z, HALF + SKIRT );
			if ( ! n ) return ground( x, z, yRef );
			const top = me.trackY( x, z ), d = Math.abs( n.d );
			if ( d <= HALF ) return top;
			// the edge: from the asphalt down to whatever is beside it
			const g = ground( x, z, yRef ), f = ( d - HALF ) / SKIRT;
			return Math.max( g, top + ( g - top ) * f );

		};

		W.surface = ( x, z ) => {

			const s = surface( x, z );
			if ( ! near( x, z ) ) return s;
			const n = nearLap( x, z, HALF + 0.3 );
			return n ? 1 : s;

		};

		W.treesNear = ( x, z, r, out = [] ) => {

			treesNear( x, z, r, out );
			if ( me.state !== 2 || ! near( x, z ) ) return out;
			const a = Math.floor( ( x - r ) / 16 ), b = Math.floor( ( x + r ) / 16 ), c = Math.floor( ( z - r ) / 16 ), d = Math.floor( ( z + r ) / 16 );
			for ( let i = a; i <= b; i ++ ) for ( let j = c; j <= d; j ++ ) {

				const cell = me.cells.get( i + ',' + j );
				if ( cell ) for ( const p of cell ) if ( Math.abs( p.x - x ) < r && Math.abs( p.z - z ) < r ) out.push( p );

			}

			return out;

		};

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

	solid( o ) { const k = Math.floor( o.x / 16 ) + ',' + Math.floor( o.z / 16 ); let c = this.cells.get( k ); if ( ! c ) this.cells.set( k, c = [] ); c.push( o ); }
	post( x, z, y, h, r ) { this.solid( { type: - 1, solid: true, x, z, y, h, r, fallen: false, fell() {} } ); }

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
		for ( let t = 0; t < 120 && ! ( W.roads && W.roads.rasterAt( LAP[ 0 ][ 0 ], LAP[ 0 ][ 1 ] ) && W.roads.rasterAt( 3720, - 920 ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		this.mats = {
			white: new THREE.MeshStandardMaterial( { color: 0xffffff, vertexColors: true, roughness: 0.75, metalness: 0.02, emissive: 0x1a1a1a, side: THREE.DoubleSide } ),
			sheet: new THREE.MeshStandardMaterial( { map: sheetTex(), vertexColors: true, roughness: 0.6, metalness: 0.1, emissive: 0x151515 } ),
			wood: new THREE.MeshStandardMaterial( { map: woodTex(), roughness: 0.8, metalness: 0, emissive: 0x2a1708 } ),
			step: new THREE.MeshStandardMaterial( { map: stepTex(), vertexColors: true, roughness: 0.9 } ),
			glass: new THREE.MeshStandardMaterial( { color: 0x6f8798, roughness: 0.12, metalness: 0.6, emissive: 0x0b1218 } ),
			vc: new THREE.MeshLambertMaterial( { vertexColors: true } ),
			track: new THREE.MeshLambertMaterial( { map: trackTex(), polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ),
			kerb: new THREE.MeshLambertMaterial( { vertexColors: true, polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 4 } ),
			name: new THREE.MeshBasicMaterial( { map: nameTex() } ),
		};
		this.solidGeo = new Geo(); // what a car runs into: rows, walls, the low legs, the towers
		this.buildShell(); await idle();
		this.buildStand(); await idle();
		this.buildTower(); this.buildStair(); this.buildGallery(); await idle();
		this.buildTrack(); await idle();
		this.buildKerbs(); this.buildTyres(); await idle();
		this.buildStart(); this.buildFlags();
		// the collision of the stage and the towers
		const g = this.solidGeo.build( false );
		this.bvh = new MeshBVH( g ); g.boundsTree = this.bvh;
		g.computeBoundingBox(); this.box = g.boundingBox;
		this.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );
		// the circuit's heights now come from the loaded terrain
		if ( this.T ) { const P = this.T.pts; for ( let i = 0; i < P.length; i += 3 ) P[ i + 2 ] = + this.trackY( P[ i ], P[ i + 1 ] ).toFixed( 2 ); }
		this.state = 2;

	}

	// ---------- the shell, its legs and the back wall ----------
	rel( i, j ) { return i < 0 || j < 0 || i >= G.nx || j >= G.nz ? - 1 : G.h[ j * G.nx + i ] / 10; }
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

	buildShell() {

		const W = this.world, top = new Geo(), under = new Geo(), walls = new Geo(), glass = new Geo(), legs = new Geo(), S = this.solidGeo;
		const THICK = 0.45;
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
		const dens = ( P, step, close ) => { const out = []; const Q = close ? P.concat( [ P[ 0 ] ] ) : P; for ( let k = 0; k < Q.length - 1; k ++ ) { const a = Q[ k ], b = Q[ k + 1 ], n = Math.max( 1, Math.ceil( Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) / step ) ); for ( let q = 0; q < n; q ++ ) out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * q / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * q / n ] ); } if ( ! close ) out.push( Q[ Q.length - 1 ] ); return out; };

		// the shell: sheet roof on top, the wooden ceiling under it
		for ( const [ p, q, r ] of tris( DATA.shell, 1.6 ) ) {

			let a = V( p ), b = V( q ), c = V( r );
			if ( ! up( a, b, c ) ) [ b, c ] = [ c, b ];
			const uv = v => [ v[ 0 ] / 8, v[ 2 ] / 8 ];
			top.tri( a, b, c, WHITE, [ ...uv( a ), ...uv( b ), ...uv( c ) ] );
			const dn = v => [ v[ 0 ], v[ 1 ] - THICK, v[ 2 ] ], wuv = v => [ v[ 2 ] / 4, v[ 0 ] / 4 ];
			under.tri( dn( a ), dn( c ), dn( b ), WHITE, [ ...wuv( a ), ...wuv( c ), ...wuv( b ) ] );
			if ( Math.min( a[ 1 ], b[ 1 ], c[ 1 ] ) - W.height( p[ 0 ], p[ 1 ] ) < 3.5 ) S.tri( a, b, c, WHITE );

		}

		// the legs: the shell's lobes run down to the ground at both ends, closed all round
		for ( const L of [ DATA.legS, DATA.legN ] ) {

			for ( const [ p, q, r ] of tris( L, 1.6 ) ) {

				let a = V( p ), b = V( q ), c = V( r );
				if ( ! up( a, b, c ) ) [ b, c ] = [ c, b ];
				legs.tri( a, b, c, WHITE, [ a[ 0 ] / 8, a[ 2 ] / 8, b[ 0 ] / 8, b[ 2 ] / 8, c[ 0 ] / 8, c[ 2 ] / 8 ] ); S.tri( a, b, c, WHITE );

			}

			const E = dens( L, 1, true );
			for ( let k = 0; k < E.length; k ++ ) {

				const p = E[ k ], q = E[ ( k + 1 ) % E.length ];
				const A = [ p[ 0 ], W.height( p[ 0 ], p[ 1 ] ) - 0.3, p[ 1 ] ], B = [ q[ 0 ], W.height( q[ 0 ], q[ 1 ] ) - 0.3, q[ 1 ] ];
				const quad = [ A, B, V( q ), V( p ) ];
				walls.quad( ...quad, WHITE2 ); S.quad( ...quad, WHITE2 );

			}

		}

		// the back wall: from the ground up to the shell along its back, with the glazed band of the backstage rooms
		const BK = dens( DATA.backPoly, 1, false );
		for ( let k = 0; k < BK.length - 1; k ++ ) {

			const p = BK[ k ], q = BK[ k + 1 ], g0 = W.height( p[ 0 ], p[ 1 ] ) - 0.3, g1 = W.height( q[ 0 ], q[ 1 ] ) - 0.3;
			const quad = [ [ p[ 0 ], g0, p[ 1 ] ], [ q[ 0 ], g1, q[ 1 ] ], V( q ), V( p ) ];
			walls.quad( ...quad, WHITE2 ); S.quad( ...quad, WHITE2 );
			const h0 = this.relAt( p[ 0 ], p[ 1 ] ), h1 = this.relAt( q[ 0 ], q[ 1 ] );
			if ( Math.min( h0, h1 ) > 9 ) {

				const cx = ( p[ 0 ] + q[ 0 ] ) / 2, cz = ( p[ 1 ] + q[ 1 ] ) / 2, mx = 3752 - cx, mz = - 924 - cz, L = Math.hypot( mx, mz );
				const ox = - mx / L * 0.06, oz = - mz / L * 0.06; // outwards
				glass.quad( [ p[ 0 ] + ox, g0 + 1.2, p[ 1 ] + oz ], [ q[ 0 ] + ox, g1 + 1.2, q[ 1 ] + oz ], [ q[ 0 ] + ox, g1 + 4.6, q[ 1 ] + oz ], [ p[ 0 ] + ox, g0 + 4.6, p[ 1 ] + oz ], GLASS );
				if ( k % 3 === 0 ) walls.box( p[ 0 ] + ox * 2, p[ 1 ] + oz * 2, g0 + 1.2, ( q[ 0 ] - p[ 0 ] ), ( q[ 1 ] - p[ 1 ] ), 0.12, 0.12, 3.4, WHITE );

			}

		}

		// the shell's edge along the open front, between the roof and the ceiling (the rim lies over it)
		const LP = dens( DATA.shell.slice( DATA.backPoly.length - 1 ), 1, false );
		for ( let k = 0; k < LP.length - 1; k ++ ) { const p = LP[ k ], q = LP[ k + 1 ]; walls.quad( V( p, - THICK ), V( q, - THICK ), V( q ), V( p ), WHITE2 ); }

		// the rim: a rounded beam along the open front, on from the lip's ends down to the two feet
		const R = DATA.lip, rim = new Geo(), PR = [ [ 0.62, 0.2 ], [ 0.55, 0.55 ], [ 0.25, 0.72 ], [ - 0.25, 0.72 ], [ - 0.55, 0.55 ], [ - 0.62, 0.2 ], [ - 0.6, - 0.75 ], [ 0.6, - 0.75 ] ];
		const ring = R.map( ( p, k ) => {

			const a = R[ Math.max( 0, k - 1 ) ], b = R[ Math.min( R.length - 1, k + 1 ) ];
			const ga = W.height( a[ 0 ], a[ 1 ] ) + a[ 2 ], gb = W.height( b[ 0 ], b[ 1 ] ) + b[ 2 ];
			const t = new THREE.Vector3( b[ 0 ] - a[ 0 ], gb - ga, b[ 1 ] - a[ 1 ] ).normalize();
			const side = new THREE.Vector3( - t.z, 0, t.x ).normalize(), upv = new THREE.Vector3().crossVectors( side, t ).normalize();
			if ( upv.y < 0 ) upv.negate();
			const y = W.height( p[ 0 ], p[ 1 ] ) + Math.max( p[ 2 ], 0.3 ) - 0.15;
			return PR.map( ( [ s, u ] ) => [ p[ 0 ] + side.x * s + upv.x * u, y + upv.y * u, p[ 1 ] + side.z * s + upv.z * u ] );

		} );
		for ( let k = 0; k < ring.length - 1; k ++ ) for ( let e = 0; e < PR.length; e ++ ) {

			const f = ( e + 1 ) % PR.length, A = ring[ k ][ e ], B = ring[ k ][ f ], Cc = ring[ k + 1 ][ f ], D = ring[ k + 1 ][ e ];
			rim.quad( A, B, Cc, D, WHITE );
			if ( R[ k ][ 2 ] < 4 ) S.quad( A, B, Cc, D, WHITE );

		}

		// the feet: a concrete block where each end of the rim meets the ground
		for ( const p of [ R[ 0 ], R[ R.length - 1 ] ] ) { const y = W.height( p[ 0 ], p[ 1 ] ) - 0.3; rim.box( p[ 0 ], p[ 1 ], y, 1, 0, 2.2, 2.2, 1.4, WHITE2 ); S.box( p[ 0 ], p[ 1 ], y, 1, 0, 2.2, 2.2, 1.4, WHITE2 ); }

		this.add( top.build(), this.mats.sheet );
		this.add( legs.build(), this.mats.sheet );
		this.add( under.build(), this.mats.wood, false );
		this.add( walls.build(), this.mats.white );
		this.add( rim.build(), this.mats.white );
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
		const ROWS = 22, F0 = 0.07, F1 = 0.93, RISE = 0.42;
		const at = ( f, q ) => [ A[ q ][ 0 ] + ( B[ q ][ 0 ] - A[ q ][ 0 ] ) * f, A[ q ][ 1 ] + ( B[ q ][ 1 ] - A[ q ][ 1 ] ) * f ];
		// a row's height, held under the shell where the shell comes low (the tips)
		const rowY = ( f, q, k ) => { const p = at( f, q ), s = this.shellRel( p[ 0 ], p[ 1 ] ), g = W.height( p[ 0 ], p[ 1 ] ); const h = y0 + 0.45 + k * RISE; return s > 0 ? Math.min( h, g + s - 2.4 ) : Math.min( h, g + 0.45 ); };
		const g = new Geo(), aisle = q => q % 8 === 4; // stair aisles: every 8th strip
		const tread = C( 0xc9cbca ), riser = C( 0x9fa3a5 ), aisleC = C( 0xe3e3dd );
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
		// the shaft: two slim white piers each side with the dark lift and stair core between them
		g.box( cx, cz, y0, u[ 0 ], u[ 1 ], l * 0.62, w * 0.62, shaftTop, C( 0x4a5157 ) );
		for ( const a of [ - 1, 1 ] ) for ( const b of [ - 1, 1 ] ) g.box( cx + u[ 0 ] * a * l * 0.36 - u[ 1 ] * b * w * 0.36, cz + u[ 1 ] * a * l * 0.36 + u[ 0 ] * b * w * 0.36, y0, u[ 0 ], u[ 1 ], l * 0.28, w * 0.28, shaftTop, WHITE );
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

	// the white stair tower at the arch's south foot: a frame with landings and flights
	buildStair() {

		const W = this.world, S = this.solidGeo, g = new Geo(), c = ST.c, l = SL, w = SW, h = ST.h || 12;
		const y0 = W.height( c[ 0 ], c[ 1 ] ) - 0.3, U = SU, V = SV;
		const P = ( a, b ) => [ c[ 0 ] + U[ 0 ] * a + V[ 0 ] * b, c[ 1 ] + U[ 1 ] * a + V[ 1 ] * b ];
		for ( const a of [ - l / 2, - l / 6, l / 6, l / 2 ] ) for ( const b of [ - w / 2, w / 2 ] ) { const p = P( a * 0.97, b * 0.92 ); g.box( p[ 0 ], p[ 1 ], y0, U[ 0 ], U[ 1 ], 0.4, 0.4, h, WHITE ); }
		const levels = Math.max( 2, Math.round( h / 3.2 ) );
		for ( let k = 1; k <= levels; k ++ ) {

			const y = y0 + k * h / levels - 0.3;
			g.box( c[ 0 ], c[ 1 ], y, U[ 0 ], U[ 1 ], l, w, 0.3, WHITE2 );
			// railing band
			for ( const b of [ - w / 2, w / 2 ] ) { const p = P( 0, b * 0.98 ); g.box( p[ 0 ], p[ 1 ], y + 0.3, U[ 0 ], U[ 1 ], l, 0.08, 1.05, WHITE ); }
			// a flight down to the level below, along the tower, alternating sides
			const side = k % 2 ? 1 : - 1, n = 12;
			for ( let s = 0; s < n; s ++ ) { const a = ( - 0.3 + 0.6 * s / n ) * l * side, p = P( a, 0 ); g.box( p[ 0 ], p[ 1 ], y - ( s + 1 ) * ( h / levels ) / n, U[ 0 ], U[ 1 ], l * 0.6 / n + 0.05, w * 0.42, 0.16, GREY ); }

		}

		this.add( g.build(), this.mats.white );
		S.box( c[ 0 ], c[ 1 ], y0, U[ 0 ], U[ 1 ], l, w, h, WHITE );

	}

	// the beam from the shell's north tip to the tower (lidar: about 7 m up), on two slim columns
	buildGallery() {

		const W = this.world, S = this.solidGeo, g = new Geo(), a = DATA.gallery.a, b = DATA.gallery.b;
		const dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ], L = Math.hypot( dx, dz ), u = [ dx / L, dz / L ];
		const top = Math.max( 6.5, Math.min( 8.5, DATA.gallery.top || 7 ) );
		for ( let s = 0; s < L; s += 2 ) {

			const x = a[ 0 ] + u[ 0 ] * ( s + 1 ), z = a[ 1 ] + u[ 1 ] * ( s + 1 ), y = W.height( 3790, - 960.5 ) + top - 1.1;
			g.box( x, z, y, u[ 0 ], u[ 1 ], 2.02, 1.2, 1.1, WHITE );

		}

		for ( const f of [ 0.36, 0.68 ] ) { const x = a[ 0 ] + dx * f, z = a[ 1 ] + dz * f, y = W.height( x, z ) - 0.3; g.box( x, z, y, u[ 0 ], u[ 1 ], 0.55, 0.55, W.height( 3790, - 960.5 ) + top - 1.1 - y, WHITE2 ); S.box( x, z, y, u[ 0 ], u[ 1 ], 0.55, 0.55, 4, WHITE ); }
		this.add( g.build(), this.mats.white );

	}

	// ---------- the circuit ----------
	buildTrack() {

		const W = this.world, pos = [], uv = [], idx = [], AC = 8, NV = AC + 3; // across: the skirt's foot, 9 points over the asphalt, the other foot
		let d = 0;
		for ( let i = 0; i <= NL; i ++ ) {

			const offs = [ HALF + SKIRT ]; for ( let k = 0; k <= AC; k ++ ) offs.push( HALF - k * 2 * HALF / AC ); offs.push( - HALF - SKIRT );
			offs.forEach( ( o, k ) => {

				const p = lapAt( i % NL, o ), edge = k === 0 || k === NV - 1;
				const y = edge ? W.height( p[ 0 ], p[ 1 ] ) - 0.04 : this.trackY( p[ 0 ], p[ 1 ] );
				pos.push( p[ 0 ], y, p[ 1 ] );
				uv.push( edge ? ( k ? 1.02 : - 0.02 ) : ( k - 1 ) / AC, d / 8 );

			} );
			if ( i < NL ) { const a = LAP[ i ], b = LAP[ ( i + 1 ) % NL ]; d += Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ); }
			if ( i < NL ) for ( let k = 0; k < NV - 1; k ++ ) { const a = i * NV + k, b = a + 1, c = a + NV, e = c + 1; idx.push( a, e, b, a, c, e ); }

		}

		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
		g.setIndex( idx ); g.computeVertexNormals();
		const n = g.attributes.normal; let up = 0; for ( let k = 0; k < n.count; k ++ ) up += n.getY( k );
		if ( up < 0 ) { const I = g.index.array; for ( let k = 0; k < I.length; k += 3 ) { const t = I[ k + 1 ]; I[ k + 1 ] = I[ k + 2 ]; I[ k + 2 ] = t; } g.computeVertexNormals(); }
		const m = this.add( g, this.mats.track, false ); m.renderOrder = 1;

	}

	// red and white kerbs on the inside of every bend (and the outside of the tight ones), 1 m blocks
	buildKerbs() {

		const W = this.world, T = DATA.lap.turn, g = new Geo(), n = NL;
		const need = [ new Uint8Array( n ), new Uint8Array( n ) ]; // [ left, right ]
		for ( let i = 0; i < n; i ++ ) {

			const t = T[ i ];
			if ( Math.abs( t ) > 0.018 ) need[ t > 0 ? 1 : 0 ][ i ] = 1; // the inside: a left turn (x east, z south: positive heading change turns right)
			if ( Math.abs( t ) > 0.045 ) need[ t > 0 ? 0 : 1 ][ i ] = 1;

		}

		// run on 6 m before and after so a kerb starts on the straight
		for ( const N of need ) { const c = N.slice(); for ( let i = 0; i < n; i ++ ) if ( c[ i ] ) for ( let k = - 3; k <= 3; k ++ ) N[ ( i + k + n ) % n ] = 1; }
		[ 1, - 1 ].forEach( ( side, s ) => {

			const N = need[ s ];
			for ( let i = 0; i < n; i ++ ) {

				if ( ! N[ i ] ) continue;
				for ( let h = 0; h < 2; h ++ ) {

					const f0 = i + h / 2, f1 = i + ( h + 1 ) / 2;
					const o0 = side * ( HALF - 0.05 ), o1 = side * ( HALF + 0.85 );
					const a = lapAt( f0, o0 ), b = lapAt( f0, o1 ), c = lapAt( f1, o1 ), e = lapAt( f1, o0 );
					const Y = p => this.trackY( p[ 0 ], p[ 1 ] ) + 0.035, Yo = p => Math.max( W.ground( p[ 0 ], p[ 1 ], this.trackY( p[ 0 ], p[ 1 ] ) + 0.5 ), this.trackY( p[ 0 ], p[ 1 ] ) - 0.05 ) + 0.02;
					const col = ( i * 2 + h ) % 2 ? RED : KWHITE;
					const A = [ a[ 0 ], Y( a ), a[ 1 ] ], B = [ b[ 0 ], Yo( b ), b[ 1 ] ], Cc = [ c[ 0 ], Yo( c ), c[ 1 ] ], E = [ e[ 0 ], Y( e ), e[ 1 ] ];
					if ( side > 0 ) g.quad( A, E, Cc, B, col ); else g.quad( A, B, Cc, E, col );

				}

			}

		} );

		const geo = g.build(); geo.computeVertexNormals();
		const nn = geo.attributes.normal, p = geo.attributes.position;
		for ( let k = 0; k < p.count; k += 3 ) if ( nn.getY( k ) < 0 ) { for ( const at of [ p, geo.attributes.color ] ) { const t = [ at.getX( k + 1 ), at.getY( k + 1 ), at.getZ( k + 1 ) ]; at.setXYZ( k + 1, at.getX( k + 2 ), at.getY( k + 2 ), at.getZ( k + 2 ) ); at.setXYZ( k + 2, ...t ); } }
		geo.computeVertexNormals();
		const m = this.add( geo, this.mats.kerb, false ); m.renderOrder = 2;

	}

	// tyre walls outside the bends, 3 tyres high, a stack every 0.66 m, painted bands of white
	buildTyres() {

		const W = this.world, T = DATA.lap.turn, n = NL, stacks = [];
		const free = ( x, z ) => {

			const q = nearLap( x, z, HALF + 2.6 );
			if ( q ) return false; // never on or right by another part of the lap
			if ( inPoly( STAGE_HULL, x, z ) || inPoly( TOWER_HULL, x, z ) || inPoly( STAIR_HULL, x, z ) ) return false;
			const tr = this.world.treesNear( x, z, 1.2 ); if ( tr.some( t => ! t.type ) ) return false;
			return true;

		};

		for ( let i = 0; i < n; i ++ ) {

			if ( Math.abs( T[ i ] ) < 0.028 ) continue;
			const side = T[ i ] > 0 ? 1 : - 1; // the outside of the bend
			for ( let h = 0; h < 3; h ++ ) {

				const p = lapAt( i + h / 3, side * ( HALF + 3.2 ) );
				if ( free( p[ 0 ], p[ 1 ] ) ) stacks.push( [ p[ 0 ], p[ 1 ], i ] );

			}

		}

		if ( ! stacks.length ) return;
		const one = new THREE.LatheGeometry( ( () => { const pts = []; for ( let k = 0; k < 3; k ++ ) { const y = k * 0.2; pts.push( new THREE.Vector2( 0.25, y ), new THREE.Vector2( 0.31, y + 0.035 ), new THREE.Vector2( 0.325, y + 0.1 ), new THREE.Vector2( 0.31, y + 0.165 ), new THREE.Vector2( 0.25, y + 0.2 ) ); } pts.push( new THREE.Vector2( 0.13, 0.6 ), new THREE.Vector2( 0, 0.6 ) ); return pts; } )(), 9 );
		const im = new THREE.InstancedMesh( one, new THREE.MeshLambertMaterial( { color: 0xffffff } ), stacks.length );
		const m4 = new THREE.Matrix4(), col = new THREE.Color();
		stacks.forEach( ( s, k ) => {

			const y = W.height( s[ 0 ], s[ 1 ] );
			m4.makeTranslation( s[ 0 ], y, s[ 1 ] ); im.setMatrixAt( k, m4 );
			im.setColorAt( k, Math.floor( k / 3 ) % 4 === 0 ? col.setHex( 0xd8d8d2 ) : col.copy( TYRE ) );
			this.post( s[ 0 ], s[ 1 ], y, 0.6, 0.33 );

		} );
		im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
		this.group.add( im );

	}

	// the start: a gantry over the north straight with the name board and the lights, the chequered line and the grid
	buildStart() {

		const W = this.world, g0 = DATA.lap.gates[ 0 ], g = new Geo(), paint = new Geo();
		const p = lapAt( g0, 0 ), ux = p[ 2 ], uz = p[ 3 ];
		const L = lapAt( g0, HALF + 1.4 ), R = lapAt( g0, - HALF - 1.4 );
		for ( const q of [ L, R ] ) { const y = W.height( q[ 0 ], q[ 1 ] ) - 0.2; g.box( q[ 0 ], q[ 1 ], y, ux, uz, 0.6, 0.6, 6.4, C( 0x6d737a ) ); this.post( q[ 0 ], q[ 1 ], y, 6, 0.4 ); }
		const yb = this.trackY( p[ 0 ], p[ 1 ] ) + 5.2, span = 2 * HALF + 3.4;
		g.box( p[ 0 ], p[ 1 ], yb, - uz, ux, span, 0.7, 1.3, C( 0x6d737a ) );
		// five red start lamps on the beam's front
		for ( let k = - 2; k <= 2; k ++ ) g.box( p[ 0 ] + uz * k * 0.7 - ux * 0.4, p[ 1 ] - ux * k * 0.7 - uz * 0.4, yb - 0.5, ux, uz, 0.12, 0.42, 0.42, C( 0x6a0d0d ) );
		this.add( g.build(), this.mats.vc );
		// the name board on both faces of the beam
		const board = new THREE.PlaneGeometry( span - 0.6, ( span - 0.6 ) / 8 );
		for ( const f of [ 1, - 1 ] ) {

			const b = board.clone(); b.rotateY( Math.atan2( ux * f, uz * f ) ); b.translate( p[ 0 ] + ux * f * 0.37, yb + 0.66, p[ 1 ] + uz * f * 0.37 );
			this.add( b, this.mats.name, false );

		}

		// the chequered line, 1.2 m deep, across the track
		const Y = q => this.trackY( q[ 0 ], q[ 1 ] ) + 0.02;
		const cells = 16;
		for ( let a = 0; a < cells; a ++ ) for ( let b = 0; b < 3; b ++ ) {

			const o0 = HALF - a * 2 * HALF / cells, o1 = HALF - ( a + 1 ) * 2 * HALF / cells, f0 = g0 - 0.6 + b * 0.2, f1 = f0 + 0.2;
			const A = lapAt( f0, o0 ), B = lapAt( f0, o1 ), Cc = lapAt( f1, o1 ), D = lapAt( f1, o0 );
			paint.quad( [ A[ 0 ], Y( A ), A[ 1 ] ], [ D[ 0 ], Y( D ), D[ 1 ] ], [ Cc[ 0 ], Y( Cc ), Cc[ 1 ] ], [ B[ 0 ], Y( B ), B[ 1 ] ], ( a + b ) % 2 ? C( 0x16171a ) : KWHITE );

		}

		// the grid: eight boxes, two by two, every 8 m behind the line
		for ( let k = 0; k < 8; k ++ ) {

			const f = g0 - 2 - k * 2, side = k % 2 ? - 1 : 1, o = side * HALF * 0.48, hw = 1.25, line = 0.12;
			const box = ( fa, fb, oa, ob ) => { const A = lapAt( fa, oa ), B = lapAt( fa, ob ), Cc = lapAt( fb, ob ), D = lapAt( fb, oa ); paint.quad( [ A[ 0 ], Y( A ), A[ 1 ] ], [ D[ 0 ], Y( D ), D[ 1 ] ], [ Cc[ 0 ], Y( Cc ), Cc[ 1 ] ], [ B[ 0 ], Y( B ), B[ 1 ] ], KWHITE ); };
			box( f, f + line / 2, o - hw, o + hw ); // the front line of the box
			box( f - 2.2, f, o - hw, o - hw + line ); box( f - 2.2, f, o + hw - line, o + hw );

		}

		const pg = paint.build(); pg.computeVertexNormals();
		const n = pg.attributes.normal, P = pg.attributes.position;
		for ( let k = 0; k < P.count; k += 3 ) if ( n.getY( k ) < 0 ) { for ( const at of [ P, pg.attributes.color ] ) { const t = [ at.getX( k + 1 ), at.getY( k + 1 ), at.getZ( k + 1 ) ]; at.setXYZ( k + 1, at.getX( k + 2 ), at.getY( k + 2 ), at.getZ( k + 2 ) ); at.setXYZ( k + 2, ...t ); } }
		pg.computeVertexNormals();
		const m = this.add( pg, this.mats.kerb, false ); m.renderOrder = 3;

	}

	// Estonian and Tallinn flags in turn along the start straight, outside the track (the field side) and by the tower
	buildFlags() {

		const g0 = DATA.lap.gates[ 0 ], list = [];
		for ( let k = - 5; k <= 6; k ++ ) {

			const p = lapAt( g0 + k * 3, - HALF - 3.2 );
			if ( nearLap( p[ 0 ], p[ 1 ], HALF + 2.5 ) ) continue;
			list.push( { x: p[ 0 ], z: p[ 1 ], y: this.world.height( p[ 0 ], p[ 1 ] ), code: k % 2 ? 'tln' : 'ee', h: 8 } );

		}

		const f = buildFlags( list );
		if ( f ) this.group.add( f.group );

	}

}
