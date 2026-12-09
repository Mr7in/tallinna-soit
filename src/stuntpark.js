import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { stagger } from './reveal.js';
import { DROP_WAYS } from './roads.js';
import { carLod, buildStill } from './car.js';
import DATA from './stuntpark-data.json';

// Harku stuntpark (Martin, 9 Dec 2026): the Harku limestone quarry west of Tallinn as a freestyle stunt park, entered from Harku tee.
// The plan (scripts/stuntpark/plan.py -> src/stuntpark-data.json) was read off the 1 m lidar terrain: the quarry floor lies at
// 17..20 m, the rim at 30..33 m. The game's own ground already follows the quarry (the walls are drawn by src/walls.js), so the
// park does not lay new ground: everything it builds is earth heaped on the floor, a height that wins over the ground where it is
// higher (hooks on world.ground / surface / plane / airUp), so the car, the jumps, the drift combos and the tyre marks work as
// anywhere else.
//   - the way in: off Harku tee at a right angle, the gate parallel to the road, over the rim's earth bank and down into the quarry
//   - thirteen jumps onto the open floor (no landing ramps: they go 100 m and more): kickers from 1.2 to 8 m, one over a container,
//     a bus, wrecks, one over the house that stands on the floor, and four off the quarry's own heaps (the run-in up the heap, a lip
//     on its crest); a row of rollers, two banked turns, concrete pillars, containers, grandstands; distance lines drawn on the gravel
//   - the paddock below the way in (tents, WRC cars, transporters, flags, tape): a raceway site (src/raceway.js plan())
//   - the quarry floor drawn as gravel (world.patchClass) and driven as hard gravel (surface 7), no trees on it
// Modes (src/modes.js): the floor is a drift area with jumps that score (the freestyle session, zone id 'harku', started at its
// pillar in front of the paddock), and every jump keeps its own record (`jump.harku.<id>`, kickerAt / distance).

DATA.drop.forEach( id => DROP_WAYS.add( id ) ); // the old haul tracks across the floor: the park lays its own ground there

const D2R = Math.PI / 180, SIDE = 1.0; // earth banks at 45 degrees
const NEAR = 1500, SHOW = 2300;
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );
const idle = () => new Promise( r => setTimeout( r, 0 ) );

// ---------- the floor: a raster of 2 m cells over the park's box, filled from the polygon by scanlines ----------
const RING = DATA.ring;
let BX0 = Infinity, BZ0 = Infinity, BX1 = - Infinity, BZ1 = - Infinity;
for ( let i = 0; i < RING.length; i += 2 ) { BX0 = Math.min( BX0, RING[ i ] ); BX1 = Math.max( BX1, RING[ i ] ); BZ0 = Math.min( BZ0, RING[ i + 1 ] ); BZ1 = Math.max( BZ1, RING[ i + 1 ] ); }
// the box also takes the way in on the rim (the gate is west of the floor)
BX0 = Math.min( BX0, DATA.gate[ 0 ] - 20, DATA.road[ 0 ] - 10 ) - 30; BX1 += 30; BZ0 -= 30; BZ1 += 30;
const CS = 2, FW = Math.ceil( ( BX1 - BX0 ) / CS ), FH = Math.ceil( ( BZ1 - BZ0 ) / CS ), FLOOR = new Uint8Array( FW * FH );
for ( let j = 0; j < FH; j ++ ) {

	const z = BZ0 + ( j + 0.5 ) * CS, xs = [];
	for ( let i = 0, n = RING.length, k = n - 2; i < n; k = i, i += 2 ) { const zi = RING[ i + 1 ], zk = RING[ k + 1 ]; if ( ( zi > z ) !== ( zk > z ) ) xs.push( RING[ i ] + ( z - zi ) * ( RING[ k ] - RING[ i ] ) / ( zk - zi ) ); }
	xs.sort( ( a, b ) => a - b );
	for ( let q = 0; q + 1 < xs.length; q += 2 ) for ( let i = Math.max( 0, Math.ceil( ( xs[ q ] - BX0 ) / CS - 0.5 ) ); i < FW && BX0 + ( i + 0.5 ) * CS < xs[ q + 1 ]; i ++ ) FLOOR[ j * FW + i ] = 1;

}

const inBox = ( x, z ) => x > BX0 && x < BX1 && z > BZ0 && z < BZ1;
export function onFloor( x, z ) { if ( ! inBox( x, z ) ) return false; const i = Math.floor( ( x - BX0 ) / CS ), j = Math.floor( ( z - BZ0 ) / CS ); return FLOOR[ j * FW + i ] === 1; }
// the way in: a polyline from Harku tee over the rim to the quarry floor
const WP = DATA.path.p;
function wayDist( x, z ) {

	let best = Infinity;
	for ( let i = 0; i + 3 < WP.length; i += 2 ) {

		const ax = WP[ i ], az = WP[ i + 1 ], dx = WP[ i + 2 ] - ax, dz = WP[ i + 3 ] - az, L2 = dx * dx + dz * dz;
		const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / L2 ) );
		best = Math.min( best, Math.hypot( x - ax - dx * t, z - az - dz * t ) );

	}

	return best;

}
// (not on Harku tee itself: the way starts 6 m off the road's middle)
const onWayIn = ( x, z, pad = 0 ) => wayDist( x, z ) < DATA.path.w / 2 + 2 + pad && Math.hypot( x - WP[ 0 ], z - WP[ 1 ] ) > 6;

// no trees or street furniture on the floor, on the way in and round the gate
export function clearAt( x, z ) { return inBox( x, z ) && ( onFloor( x, z ) || onWayIn( x, z, 3 ) || Math.hypot( x - DATA.gate[ 0 ], z - DATA.gate[ 1 ] ) < 20 ); }

// ---------- the things built on the floor ----------
// A line thing (jump, rollers, the ramp) has an axis: u along it from the toe, v to the left. Its height is given above a plane fitted
// to the ground under it (the ramp: absolute heights), with earth banks at 45 degrees beside the lane.
const curve = ( f, u ) => f.H * Math.pow( u / f.L, f.p );
class Line {

	constructor( f ) {

		Object.assign( this, f );
		this.ox = f.o[ 0 ]; this.oz = f.o[ 1 ]; this.dx = f.d[ 0 ]; this.dz = f.d[ 1 ]; this.lx = f.d[ 1 ]; this.lz = - f.d[ 0 ];
		if ( f.L ) this.p = Math.max( 1, f.L * Math.tan( f.th * D2R ) / f.H );
		this.plane = [ 0, 0, 0 ];
		const t = f.t;
		if ( t === 'kick' ) { this.back = f.H / Math.tan( 35 * D2R ); this.len = f.L + this.back; this.hw = f.w / 2; }
		else if ( t === 'table' ) { this.len = f.L + f.top + f.H / Math.tan( f.down * D2R ); this.hw = f.w / 2; }
		else if ( t === 'gap' ) {

			this.back = f.H / Math.tan( 40 * D2R ); this.u1 = f.L + f.gap; this.face = f.Hk / Math.tan( 42 * D2R );
			// the landing: [ u, y ] corners from the deck down to the floor
			const P = [ [ this.u1, f.Hk ], [ this.u1 + f.deck, f.Hk ] ];
			let u = this.u1 + f.deck, y = f.Hk;
			for ( const [ l, deg ] of f.slopes ) { const k = Math.tan( deg * D2R ), d = Math.min( l, y / k ); u += d; y -= d * k; P.push( [ u, Math.max( 0, y ) ] ); if ( y <= 0.01 ) break; }
			if ( y > 0.01 ) { u += y / Math.tan( 12 * D2R ); P.push( [ u, 0 ] ); }
			this.land = P; this.len = u; this.hw = Math.max( f.w, f.lw ) / 2;

		} else if ( t === 'roll' ) { this.len = f.n * f.s; this.hw = f.w / 2; }
		else if ( t === 'mound' ) { this.Ll = f.L; this.L = f.ul; this.len = f.ul; this.hw = f.w / 2; this.prof = null; } // the lip at u = ul; its curve the last Ll metres
		this.isJump = t === 'kick' || t === 'table' || t === 'gap' || t === 'mound';
		// the box: the axis and the banks beside it
		const m = this.hw + ( f.t === 'mound' ? 16 : f.H || f.Hk || 12 ) + 2, ends = [ [ - 2, - m ], [ - 2, m ], [ this.len + 2, - m ], [ this.len + 2, m ] ].map( ( [ u, v ] ) => this.at( u, v ) );
		this.box = [ Math.min( ...ends.map( e => e[ 0 ] ) ), Math.min( ...ends.map( e => e[ 1 ] ) ), Math.max( ...ends.map( e => e[ 0 ] ) ), Math.max( ...ends.map( e => e[ 1 ] ) ) ];

	}

	at( u, v ) { return [ this.ox + this.dx * u + this.lx * v, this.oz + this.dz * u + this.lz * v ]; }
	uv( x, z ) { const a = x - this.ox, b = z - this.oz; return [ a * this.dx + b * this.dz, a * this.lx + b * this.lz ]; }
	// the landing's height at u (gaps), with its face towards the kicker
	landY( u ) {

		const P = this.land;
		if ( u < this.u1 - this.face || u > this.len ) return - 1;
		if ( u < this.u1 ) return this.Hk - ( this.u1 - u ) * Math.tan( 42 * D2R );
		for ( let i = 1; i < P.length; i ++ ) if ( u <= P[ i ][ 0 ] ) { const a = P[ i - 1 ], b = P[ i ]; return a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * ( u - a[ 0 ] ) / ( b[ 0 ] - a[ 0 ] || 1 ); }
		return - 1;

	}
	// the slope of the landing at u (dy / du, < 0 going down), 0 on the deck and off it
	landK( u ) { const P = this.land; if ( ! P ) return 0; for ( let i = 1; i < P.length; i ++ ) if ( u >= P[ i - 1 ][ 0 ] && u <= P[ i ][ 0 ] ) return ( P[ i ][ 1 ] - P[ i - 1 ][ 1 ] ) / ( P[ i ][ 0 ] - P[ i - 1 ][ 0 ] || 1 ); return 0; }
	// height above the plane at ( u, v ), or < 0 off it
	rel( u, v ) {

		if ( u < - 0.01 || u > this.len + 0.01 ) return - 1;
		const a = Math.abs( v ), t = this.t, side = ( y, hw ) => y - Math.max( 0, a - hw ) * SIDE;
		if ( t === 'kick' ) return side( u <= this.L ? curve( this, u ) : this.H - ( u - this.L ) * Math.tan( 35 * D2R ), this.w / 2 );
		if ( t === 'table' ) return side( u <= this.L ? curve( this, u ) : u <= this.L + this.top ? this.H : this.H - ( u - this.L - this.top ) * Math.tan( this.down * D2R ), this.w / 2 );
		if ( t === 'gap' ) {

			let y = - 1;
			if ( u <= this.L ) y = side( curve( this, u ), this.w / 2 );
			else if ( u <= this.L + this.back ) y = side( this.H - ( u - this.L ) * Math.tan( 40 * D2R ), this.w / 2 );
			const l = this.landY( u );
			if ( l >= 0 ) y = Math.max( y, side( l, this.lw / 2 ) );
			return y;

		}
		if ( t === 'roll' ) { const s = Math.sin( Math.PI * u / this.s ); return side( this.H * s * s, this.w / 2 ); }
		return - 1;

	}
	// the ground's height there from this thing, or -Infinity
	y( x, z ) {

		const [ u, v ] = this.uv( x, z );
		if ( this.t === 'mound' ) {

			if ( u < 0 || u > this.len || ! this.prof ) return - Infinity;
			const P = this.prof, k = Math.min( P.length - 2, Math.floor( u * 2 ) ), f = u * 2 - k;
			return P[ k ] + ( P[ k + 1 ] - P[ k ] ) * f - Math.max( 0, Math.abs( v ) - this.hw ) * SIDE;

		}
		const r = this.rel( u, v );
		return r > 0 ? this.plane[ 0 ] + this.plane[ 1 ] * u + this.plane[ 2 ] * v + r : - Infinity;

	}

}

// the way in: a polyline over the rim and down into the quarry, its height the ground's own upper envelope no steeper than g
// (so it fills over the rim's earth bank and runs evenly down the quarry's side; fill only, it never cuts), earth banks beside it
class Path {

	constructor( P ) {

		this.t = 'path'; this.w = P.w; this.g = P.g; this.hw = P.w / 2; this.prof = null;
		const Q = P.p; this.seg = []; let s = 0;
		for ( let i = 0; i + 3 < Q.length; i += 2 ) { const ax = Q[ i ], az = Q[ i + 1 ], bx = Q[ i + 2 ], bz = Q[ i + 3 ], l = Math.hypot( bx - ax, bz - az ); this.seg.push( { ax, az, dx: ( bx - ax ) / l, dz: ( bz - az ) / l, l, s } ); s += l; }
		this.len = s;
		const m = this.hw + 16, xs = Q.filter( ( _, i ) => i % 2 === 0 ), zs = Q.filter( ( _, i ) => i % 2 );
		this.box = [ Math.min( ...xs ) - m, Math.min( ...zs ) - m, Math.max( ...xs ) + m, Math.max( ...zs ) + m ];

	}

	at( s, v = 0 ) { let k = this.seg.length - 1; for ( let q = 0; q < this.seg.length; q ++ ) if ( s <= this.seg[ q ].s + this.seg[ q ].l ) { k = q; break; } const g = this.seg[ k ], t = s - g.s; return [ g.ax + g.dx * t + g.dz * v, g.az + g.dz * t - g.dx * v ]; }
	sv( x, z ) {

		let best = null;
		for ( let k = 0; k < this.seg.length; k ++ ) {

			const g = this.seg[ k ], a = x - g.ax, b = z - g.az, t0 = a * g.dx + b * g.dz, t = Math.max( 0, Math.min( g.l, t0 ) );
			const ex = a - g.dx * t, ez = b - g.dz * t, d2 = ex * ex + ez * ez;
			if ( ! best || d2 < best.d2 ) best = { d2, s: g.s + t, v: a * g.dz - b * g.dx, off: ( k === 0 && t0 < 0 ) || ( k === this.seg.length - 1 && t0 > g.l ) };

		}

		return best;

	}
	y( x, z ) {

		if ( ! this.prof ) return - Infinity;
		const q = this.sv( x, z );
		if ( q.off ) return - Infinity;
		const P = this.prof, k = Math.min( P.length - 2, Math.floor( q.s ) ), f = q.s - k;
		return P[ k ] + ( P[ k + 1 ] - P[ k ] ) * f - Math.max( 0, Math.abs( q.v ) - this.hw ) * SIDE;

	}

}

// a banked turn: a polyline, the bank rising to one side (side +1 = left of the way the points run): y = H (v / w)^2, a ledge, a back
class Berm {

	constructor( b ) {

		Object.assign( this, b ); this.t = 'berm';
		const P = b.p; this.seg = []; let s = 0;
		for ( let i = 0; i + 3 < P.length; i += 2 ) { const ax = P[ i ], az = P[ i + 1 ], bx = P[ i + 2 ], bz = P[ i + 3 ], l = Math.hypot( bx - ax, bz - az ); this.seg.push( { ax, az, dx: ( bx - ax ) / l, dz: ( bz - az ) / l, l, s } ); s += l; }
		this.len = s; this.base = new Float32Array( P.length / 2 );
		const m = b.w + b.H + 6;
		this.box = [ Math.min( ...P.filter( ( _, i ) => i % 2 === 0 ) ) - m, Math.min( ...P.filter( ( _, i ) => i % 2 ) ) - m, Math.max( ...P.filter( ( _, i ) => i % 2 === 0 ) ) + m, Math.max( ...P.filter( ( _, i ) => i % 2 ) ) + m ];

	}

	// along ( s ), across towards the bank ( v ), the base there
	sv( x, z ) {

		let best = null;
		for ( let k = 0; k < this.seg.length; k ++ ) {

			const g = this.seg[ k ], a = x - g.ax, b = z - g.az, t = Math.max( 0, Math.min( g.l, a * g.dx + b * g.dz ) );
			const ex = a - g.dx * t, ez = b - g.dz * t, d2 = ex * ex + ez * ez;
			if ( ! best || d2 < best.d2 ) best = { d2, k, t, v: this.side * ( a * g.dz - b * g.dx ) };

		}

		const g = this.seg[ best.k ], f = best.t / g.l;
		return [ g.s + best.t, best.v, this.base[ best.k ] + ( this.base[ best.k + 1 ] - this.base[ best.k ] ) * f ];

	}

	rel( s, v ) {

		if ( v < 0 ) return - 1;
		const taper = smooth( Math.min( s, this.len - s ) / 12 ), H = this.H * taper, w = this.w;
		if ( H < 0.05 ) return - 1;
		if ( v <= w ) return H * ( v / w ) * ( v / w );
		if ( v <= w + 2 ) return H;
		return H - ( v - w - 2 ) * SIDE;

	}

	y( x, z ) { const [ s, v, b ] = this.sv( x, z ); const r = this.rel( s, v ); return r > 0 ? b + r : - Infinity; }

}

// ---------- textures ----------
function canvasTex( w, h, draw, repeat = true ) {

	const c = document.createElement( 'canvas' ); c.width = w; c.height = h; draw( c.getContext( '2d' ), w, h );
	const t = new THREE.CanvasTexture( c ); if ( repeat ) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;

}
const speckle = ( x, w, h, n, a, light ) => { for ( let i = 0; i < n; i ++ ) { x.fillStyle = `rgba(${ light ? '255,255,255' : '0,0,0' },${ Math.random() * a })`; const s = 1 + Math.random() * 2.5; x.fillRect( Math.random() * w, Math.random() * h, s, s ); } };
// packed limestone gravel and earth (one tile = 4 m), the colour comes from the vertices
const dirtTex = () => canvasTex( 256, 256, ( x, w, h ) => { x.fillStyle = '#b9b3a7'; x.fillRect( 0, 0, w, h ); speckle( x, w, h, 9000, 0.22, false ); speckle( x, w, h, 5000, 0.2, true ); for ( let i = 0; i < 60; i ++ ) { x.fillStyle = `rgba(90,80,64,${ 0.08 + Math.random() * 0.1 })`; x.beginPath(); x.ellipse( Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 2 + Math.random() * 6, Math.random() * 3, 0, 7 ); x.fill(); } } );
// diamond plate for the kickers' lips (one tile = 1 m)
const plateTex = () => canvasTex( 128, 128, ( x, w, h ) => { x.fillStyle = '#9ea3a7'; x.fillRect( 0, 0, w, h ); for ( let j = 0; j < 8; j ++ ) for ( let i = 0; i < 8; i ++ ) { x.save(); x.translate( i * 16 + 8, j * 16 + 8 ); x.rotate( ( i + j ) % 2 ? 0.7 : - 0.7 ); x.fillStyle = '#c9cdd0'; x.fillRect( - 5, - 1.3, 10, 2.6 ); x.fillStyle = '#6e7377'; x.fillRect( - 5, 1.3, 10, 0.9 ); x.restore(); } speckle( x, w, h, 900, 0.15, false ); } );
// the lip's edge: yellow and black chevrons
const lipTex = () => canvasTex( 256, 32, ( x, w, h ) => { x.fillStyle = '#f2c200'; x.fillRect( 0, 0, w, h ); x.fillStyle = '#16171a'; for ( let i = - 32; i < w + 32; i += 32 ) { x.beginPath(); x.moveTo( i, h ); x.lineTo( i + 16, h ); x.lineTo( i + 32, 0 ); x.lineTo( i + 16, 0 ); x.fill(); } } );
// a container's corrugated side (white, tinted by the vertex colour), doors at the ends are the same sheet
const corrTex = () => canvasTex( 256, 64, ( x, w, h ) => { x.fillStyle = '#e8e8e4'; x.fillRect( 0, 0, w, h ); for ( let i = 0; i < w; i += 8 ) { x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect( i, 0, 3, h ); x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect( i + 4, 0, 2, h ); } x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect( 0, 0, w, 3 ); x.fillRect( 0, h - 3, w, 3 ); speckle( x, w, h, 500, 0.25, false ); for ( let i = 0; i < 18; i ++ ) { x.fillStyle = `rgba(120,60,20,${ Math.random() * 0.3 })`; x.fillRect( Math.random() * w, Math.random() * h, 2 + Math.random() * 10, 1 + Math.random() * 4 ); } } );
// numbers painted on the floor: 10 .. 120 m
const RO = new THREE.Vector3(), DOWN = new THREE.Vector3( 0, - 1, 0 );
const NUMS = [ 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160 ];
const numTex = () => canvasTex( 1024, 256, ( x, w, h ) => { x.clearRect( 0, 0, w, h ); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 76px Arial'; x.fillStyle = '#f4f4ef'; NUMS.forEach( ( n, i ) => x.fillText( String( n ), ( i % 4 + 0.5 ) * w / 4, ( Math.floor( i / 4 ) + 0.5 ) * h / 3 + 4 ) ); }, false );
const numUV = n => { const i = NUMS.indexOf( n ); return [ ( i % 4 ) / 4, 1 - ( Math.floor( i / 4 ) + 1 ) / 3, ( i % 4 + 1 ) / 4, 1 - Math.floor( i / 4 ) / 3 ]; };

// ---------- geometry ----------
class Geo {

	constructor() { this.p = []; this.c = []; this.u = []; }
	tri( a, b, c, col, uv ) { this.p.push( ...a, ...b, ...c ); for ( let k = 0; k < 3; k ++ ) this.c.push( col.r, col.g, col.b ); this.u.push( ...( uv || [ 0, 0, 0, 0, 0, 0 ] ) ); }
	quad( a, b, c, d, col, uv ) { this.tri( a, b, c, col, uv && [ ...uv[ 0 ], ...uv[ 1 ], ...uv[ 2 ] ] ); this.tri( a, c, d, col, uv && [ ...uv[ 0 ], ...uv[ 2 ], ...uv[ 3 ] ] ); }
	// an upright box: centre ( x, z ), turned by yaw (its length l along the yaw), from y0 to y1; uvs in metres along / up
	box( x, z, yaw, l, w, y0, y1, col, uvScale = 0 ) {

		const s = Math.sin( yaw ), c = Math.cos( yaw ), P = ( a, b, y ) => [ x + s * a + c * b, y, z + c * a - s * b ], q = [];
		for ( const y of [ y0, y1 ] ) for ( const [ a, b ] of [ [ - l / 2, - w / 2 ], [ l / 2, - w / 2 ], [ l / 2, w / 2 ], [ - l / 2, w / 2 ] ] ) q.push( P( a, b, y ) );
		const side = [ l, w, l, w ];
		for ( let k = 0; k < 4; k ++ ) { const k2 = ( k + 1 ) % 4, L = uvScale ? side[ k ] / uvScale : 1, H = uvScale ? 1 : 1; this.quad( q[ k ], q[ k2 ], q[ k2 + 4 ], q[ k + 4 ], col, [ [ 0, 0 ], [ L, 0 ], [ L, H ], [ 0, H ] ] ); }
		this.quad( q[ 4 ], q[ 5 ], q[ 6 ], q[ 7 ], col, [ [ 0, 0 ], [ 0.05, 0 ], [ 0.05, 0.05 ], [ 0, 0.05 ] ] ); this.quad( q[ 3 ], q[ 2 ], q[ 1 ], q[ 0 ], col );

	}
	// an upright prism (n sides) of radius r
	prism( x, z, r, y0, y1, n, col ) { for ( let k = 0; k < n; k ++ ) { const a = k / n * Math.PI * 2, b = ( k + 1 ) / n * Math.PI * 2, A = [ x + Math.cos( a ) * r, z + Math.sin( a ) * r ], B = [ x + Math.cos( b ) * r, z + Math.sin( b ) * r ]; this.quad( [ A[ 0 ], y0, A[ 1 ] ], [ B[ 0 ], y0, B[ 1 ] ], [ B[ 0 ], y1, B[ 1 ] ], [ A[ 0 ], y1, A[ 1 ] ], col ); this.tri( [ x, y1, z ], [ A[ 0 ], y1, A[ 1 ] ], [ B[ 0 ], y1, B[ 1 ] ], col ); } }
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
const TOP = C( 0xd6cfc2 ), BANK = C( 0x9c8a70 ), WHITE = C( 0xf2f2ee ), STEEL = C( 0x8e9499 ), DARK = C( 0x24272b ), RUST = C( 0x7a4a2a );
const BOX_COLS = [ 0x1f5fa8, 0xb32a22, 0x2f7d3a, 0xe0802a, 0x8d9296 ].map( C );

export class StuntPark {

	constructor( world, scene, opt = {} ) {

		this.world = world; this.scene = scene; this.setEnv = opt.setEnv; this.raceway = opt.raceway;
		this.group = new THREE.Group(); this.group.visible = false; scene.add( this.group );
		this.state = 0; this.data = DATA; this.at = [ 0, 0 ];
		this.cx = ( BX0 + BX1 ) / 2; this.cz = ( BZ0 + BZ1 ) / 2;
		this.lines = DATA.feats.map( f => new Line( f ) ).concat( DATA.rolls.map( r => new Line( { ...r, t: 'roll' } ) ) );
		this.way = new Path( DATA.path );
		// a jump with a run-in (the mega jump): an earth drop-in from the big heap down to its toe, no steeper than 22 %
		this.runins = this.lines.filter( f => f.runin ).map( f => new Path( { p: [ ...f.at( - f.runin, 0 ), ...f.at( 0, 0 ) ], w: f.w, g: 0.22 } ) );
		this.berms = DATA.berms.map( b => new Berm( b ) );
		this.all = [ ...this.lines, this.way, ...this.runins, ...this.berms ];
		this.jumps = this.lines.filter( f => f.isJump );
		this.hook();
		// the paddock, tents, flags, boards, tyres and tape are a raceway site (built near the car like the circuits' ones)
		if ( this.raceway ) this.raceway.plan( 'harku', DATA.site );

	}

	// near the park but not built yet: a trip there waits for it
	pending( x, z ) { return this.state !== 2 && x > BX0 - 150 && x < BX1 + 150 && z > BZ0 - 150 && z < BZ1 + 150; }
	dist( x, z ) { const dx = Math.max( BX0 - x, 0, x - BX1 ), dz = Math.max( BZ0 - z, 0, z - BZ1 ); return Math.hypot( dx, dz ); }

	update( dt, x, z ) {

		const d = this.dist( x, z );
		this.at = [ x, z ];
		if ( this.state === 0 && d < NEAR ) { this.state = 1; this.build().catch( e => { console.warn( 'stuntpark', e ); this.state = 0; } ); }
		this.group.visible = this.state === 2 && d < SHOW;

	}

	// ---------- jumps for the records (modes.js) ----------
	// the jump a take-off point belongs to: the last metres of its kicker up to just past the lip
	kickerAt( x, z ) {

		if ( this.state !== 2 || ! inBox( x, z ) ) return null;
		for ( const f of this.jumps ) { const [ u, v ] = f.uv( x, z ); if ( u > f.L - 7 && u < f.L + 2.5 && Math.abs( v ) < f.w / 2 + 1 ) return f; }
		return null;

	}
	// how far the car flew: from the lip along the jump's axis to where it came down, to 10 cm
	distance( f, x, z ) { const [ u ] = f.uv( x, z ); return Math.max( 0, Math.floor( ( u - f.L ) * 10 ) / 10 ); }
	// where to start a run at a jump: on the floor before its toe, facing it
	runUp( f, back = 70 ) { const [ x, z ] = f.at( - back, 0 ); return { x, z, yaw: Math.atan2( f.dx, f.dz ) }; }
	// where a trip to the park puts the car: on the way in, 30 m off Harku tee, facing the gate
	get entrance() { const d = DATA.gd; return { x: WP[ 0 ] + d[ 0 ] * 30, z: WP[ 1 ] + d[ 1 ] * 30, yaw: Math.atan2( d[ 0 ], d[ 1 ] ) }; }

	// ---------- physics ----------
	featY( x, z ) {

		let best = - Infinity;
		for ( const f of this.all ) { const b = f.box; if ( x < b[ 0 ] || x > b[ 2 ] || z < b[ 1 ] || z > b[ 3 ] ) continue; const y = f.y( x, z ); if ( y > best ) best = y; }
		return best;

	}

	hook() {

		const W = this.world, me = this;
		const ground = W.ground.bind( W ), surface = W.surface.bind( W ), closest = W.closest.bind( W ), raycast = W.raycast.bind( W );
		const plane = W.plane, airUp = W.airUp;
		this.base = ( x, z ) => ground( x, z, W.height( x, z ) + 20 ); // (the walls lift the quarry's heaps metres over the 5 m terrain)
		W.ground = ( x, z, yRef ) => {

			const g = ground( x, z, yRef );
			if ( me.state !== 2 || ! inBox( x, z ) ) return g;
			const f = me.featY( x, z );
			return f > g ? f : g;

		};
		// the quarry floor, the way in and everything built: hard-packed limestone gravel
		W.surface = ( x, z ) => {

			if ( me.state === 2 && inBox( x, z ) && ( onFloor( x, z ) || onWayIn( x, z ) || me.featY( x, z ) > - Infinity ) ) return 7;
			return surface( x, z );

		};
		// the slope the wheels take their ground points against on the steep parts (kickers' lips, landings, the banks)
		const P = [ 0, 0 ];
		W.plane = ( x, z ) => {

			if ( me.state !== 2 || ! inBox( x, z ) ) return plane ? plane( x, z ) : null;
			const y0 = me.featY( x, z );
			if ( y0 === - Infinity || y0 < me.base( x, z ) + 0.03 ) return null;
			const e = 0.3, a = me.featY( x + e, z ), b = me.featY( x - e, z ), c = me.featY( x, z + e ), d = me.featY( x, z - e );
			if ( ! ( a > - Infinity && b > - Infinity && c > - Infinity && d > - Infinity ) ) return null;
			if ( Math.abs( a - 2 * y0 + b ) > 0.12 || Math.abs( c - 2 * y0 + d ) > 0.12 ) return null; // a lip or a crest under the wheel
			P[ 0 ] = ( a - b ) / ( 2 * e ); P[ 1 ] = ( c - d ) / ( 2 * e );
			const k = Math.hypot( P[ 0 ], P[ 1 ] );
			return k > 0.1 && k < 1.6 ? P : null;

		};
		// in the air over a landing the car is eased parallel to the slope a little ahead (as over the ski jump's hill)
		const AU = new THREE.Vector3();
		W.airUp = ( x, z ) => {

			if ( me.state !== 2 || ! inBox( x, z ) ) return airUp ? airUp( x, z ) : null;
			for ( const f of me.jumps ) {

				if ( f.t === 'kick' ) continue;
				const [ u, v ] = f.uv( x, z );
				if ( Math.abs( v ) > f.hw + 6 ) continue;
				let k = 0;
				if ( f.t === 'gap' && u > f.L && u < f.len ) k = f.landK( Math.max( u + 5, f.u1 + f.deck + 0.5 ) );
				else if ( f.t === 'table' && u > f.L + f.top * 0.5 && u < f.len ) k = - Math.tan( f.down * D2R );
				else continue;
				if ( k > - 0.04 ) return null;
				AU.set( - k * f.dx, 1, - k * f.dz ).normalize(); AU.k = 2.5;
				return AU;

			}

			return null;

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
		// the quarry floor and the way in are drawn as gravel (the ground's class map, 0.5 m cells, row 0 at the south edge)
		const wants = W.wantsClass;
		W.wantsClass = ( e0, n0 ) => ( wants && wants( e0, n0 ) ) || ! ( e0 - 542000 > BX1 || e0 - 542000 + 250 < BX0 || 6589000 - n0 < BZ0 || 6589000 - n0 - 250 > BZ1 );
		const patch = W.patchClass;
		W.patchClass = ( key, arr, e0, n0 ) => {

			if ( patch ) patch( key, arr, e0, n0 );
			const x0 = e0 - 542000, z1 = 6589000 - n0, S = arr.size, f = 250 / S;
			if ( x0 > BX1 || x0 + 250 < BX0 || z1 < BZ0 || z1 - 250 > BZ1 ) return;
			for ( let b = 0; b < S; b ++ ) for ( let a = 0; a < S; a ++ ) {

				const x = x0 + ( a + 0.5 ) * f, z = z1 - ( b + 0.5 ) * f;
				if ( ! inBox( x, z ) || ! ( onFloor( x, z ) || onWayIn( x, z, 1 ) ) ) continue;
				const q = b * S + a; arr[ q ] = 5; arr.rgba[ q * 4 ] = 5; arr.rgba[ q * 4 + 1 ] = 5; arr.rgba[ q * 4 + 2 ] = 255;

			}

		};

	}

	add( geo, mat, cast = true ) { const m = new THREE.Mesh( geo, mat ); m.receiveShadow = true; m.castShadow = cast; this.group.add( m ); return m; }

	// ---------- building ----------
	async build() {

		const W = this.world;
		// the terrain and the street chunks (the walls shape the ground) under every thing first
		const pts = [];
		for ( const f of this.all ) { const b = f.box; pts.push( [ b[ 0 ], b[ 1 ] ], [ b[ 2 ], b[ 3 ] ], [ ( b[ 0 ] + b[ 2 ] ) / 2, ( b[ 1 ] + b[ 3 ] ) / 2 ] ); }
		const keys = new Set( pts.map( ( [ x, z ] ) => W.tileKey( x + 542000, - z + 6589000 ).join( ',' ) ) );
		await Promise.all( [ ...keys ].map( k => { const [ a, b ] = k.split( ',' ).map( Number ); return W.loadTerrain( a, b ).promise; } ) );
		// the street chunks near the car (the walls shape the ground there); the rest of the park, far off, stands on the terrain
		const near = pts.filter( ( [ x, z ] ) => Math.hypot( x - this.at[ 0 ], z - this.at[ 1 ] ) < 450 );
		for ( let t = 0; t < 60 && ! ( W.roads && near.every( ( [ x, z ] ) => W.roads.rasterAt( x, z ) ) ); t ++ ) await new Promise( r => setTimeout( r, 250 ) );
		// the plane under each thing, the heaps' run-ins, the base along the banks, the way in
		for ( const f of this.lines ) if ( f.t === 'mound' ) this.moundProfile( f ); else this.fit( f );
		for ( const b of this.berms ) for ( let i = 0; i < b.base.length; i ++ ) b.base[ i ] = this.base( b.p[ i * 2 ], b.p[ i * 2 + 1 ] );
		{

			// the way in: the highest ground across it every metre, then no steeper than g either way
			for ( const w of [ this.way, ...this.runins ] ) {

			const N = Math.ceil( w.len ) + 1, P = new Float32Array( N );
			for ( let i = 0; i < N; i ++ ) { let m = - Infinity; for ( const v of [ - w.hw, 0, w.hw ] ) m = Math.max( m, this.base( ...w.at( Math.min( i, w.len ), v ) ) ); P[ i ] = m + 0.05; }
			for ( let i = 1; i < N; i ++ ) P[ i ] = Math.max( P[ i ], P[ i - 1 ] - w.g );
			for ( let i = N - 2; i >= 0; i -- ) P[ i ] = Math.max( P[ i ], P[ i + 1 ] - w.g );
			// a drop-in rounds every crest over a radius of 130 m (fill only): over a sharp one a car at 100 km/h takes off
			// (and never climbs: the heap's lumps on the way would be kickers)
			if ( w !== this.way ) for ( let i = N - 2; i >= 0; i -- ) P[ i ] = Math.max( P[ i ], P[ i + 1 ] );
			if ( w !== this.way ) for ( let i = 2; i < N; i ++ ) P[ i ] = Math.max( P[ i ], P[ i - 1 ] + Math.max( - w.g, P[ i - 1 ] - P[ i - 2 ] - 1 / 130 ) );
			w.prof = P;

			}

		}

		this.mats = {
			dirt: new THREE.MeshStandardMaterial( { map: dirtTex(), vertexColors: true, roughness: 0.96 } ),
			plate: new THREE.MeshStandardMaterial( { map: plateTex(), roughness: 0.45, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } ),
			lip: new THREE.MeshStandardMaterial( { map: lipTex(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 4 } ),
			paint: new THREE.MeshBasicMaterial( { vertexColors: true, polygonOffset: true, polygonOffsetFactor: - 4, polygonOffsetUnits: - 4 } ),
			num: new THREE.MeshLambertMaterial( { map: numTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 5, polygonOffsetUnits: - 5 } ),
			vc: new THREE.MeshStandardMaterial( { vertexColors: true, roughness: 0.75, metalness: 0.1 } ),
			box: new THREE.MeshStandardMaterial( { map: corrTex(), vertexColors: true, roughness: 0.7, metalness: 0.2 } ),
			glass: new THREE.MeshStandardMaterial( { color: 0x1d2a33, roughness: 0.1, metalness: 0.6 } ),
		};
		this.solid = new Geo();
		for ( const f of this.all ) { this.buildEarth( f ); await idle(); }
		this.buildLips(); await idle();
		this.buildLines(); await idle();
		this.buildSigns(); await idle();
		this.buildObstacles(); await idle();
		this.buildGate(); await idle();
		const g = this.solid.build( false );
		this.bvh = new MeshBVH( g ); g.boundsTree = this.bvh;
		g.computeBoundingBox(); this.box = g.boundingBox;
		this.solidMesh = new THREE.Mesh( g, new THREE.MeshBasicMaterial() );
		stagger( this.group );
		this.state = 2;
		this.fillClass();
		this.wrecks(); // the wrecked cars come in on their own (light parked copies, one at a time)

	}

	// the map has no street chunk at all for some 250 m squares of the quarry (nothing mapped there): no class map comes for them,
	// and the ground there would stay lawn. Those get one of their own, gravel where the floor is.
	fillClass() {

		const W = this.world, R = W.roads, has = R && R.has, m = W.manifest;
		if ( ! has || ! m ) return;
		for ( let x = BX0; x < BX1 + 250; x += 125 ) for ( let z = BZ0; z < BZ1 + 250; z += 125 ) {

			const [ cx, cy ] = W.chunkOf( x, z ), key = cx + '_' + cy;
			if ( has.has( key ) || W.gclass.has( key ) ) continue;
			const S = 250, arr = new Uint8Array( S * S ); arr.size = S; arr.rgba = new Uint8Array( S * S * 4 );
			for ( let k = 0; k < S * S; k ++ ) arr.rgba[ k * 4 + 2 ] = 255;
			W.patchClass( key, arr, m.gridE + cx * m.chunk, m.gridN + cy * m.chunk );
			const tex = new THREE.DataTexture( arr.rgba, S, S, THREE.RGBAFormat );
			tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
			W.setGroundClass( key, { tex, arr, size: S } );

		}

	}

	// a jump off one of the quarry's heaps: the run-in follows the heap where it is gentle and is heaped up to at most g where it is
	// steep; the last Ll metres are a kicker's curve from there to H over the crest, at the lip angle th. Absolute heights, every 0.5 m.
	moundProfile( f ) {

		const N = Math.ceil( f.len * 2 ) + 1, b = new Float32Array( N ), e = new Float32Array( N );
		for ( let k = 0; k < N; k ++ ) { const u = Math.min( k / 2, f.len ); let m = - Infinity; for ( const v of [ - f.hw / 2, 0, f.hw / 2 ] ) m = Math.max( m, this.base( ...f.at( u, v ) ) ); b[ k ] = m + 0.03; }
		// a little lumpy: the highest within a metre either way
		for ( let k = 0; k < N; k ++ ) { let m = b[ k ]; for ( let q = Math.max( 0, k - 2 ); q <= Math.min( N - 1, k + 2 ); q ++ ) m = Math.max( m, b[ q ] ); e[ k ] = m; }
		let crest = - Infinity; for ( let k = Math.max( 0, N - 7 ); k < N; k ++ ) crest = Math.max( crest, e[ k ] );
		const k0 = Math.max( 2, Math.round( ( f.len - f.Ll ) * 2 ) ), yL = crest + f.H;
		const lip = () => { const y0 = e[ k0 ], y1 = Math.max( yL, y0 + f.H * 0.6 ), p = Math.max( 1, f.Ll * Math.tan( f.th * D2R ) / Math.max( 0.1, y1 - y0 ) ); for ( let k = k0; k < N; k ++ ) e[ k ] = Math.max( e[ k ], y0 + ( y1 - y0 ) * Math.pow( ( k - k0 ) / ( N - 1 - k0 ), p ) ); };
		lip();
		for ( let k = N - 2; k >= 0; k -- ) e[ k ] = Math.max( e[ k ], e[ k + 1 ] - f.g * 0.5 );
		// the run-in only climbs (the heap's dips filled) and bends over its crests no tighter than 130 m: a lump would launch the car
		for ( let k = 1; k <= k0; k ++ ) e[ k ] = Math.max( e[ k ], e[ k - 1 ] );
		for ( let k = 2; k <= k0; k ++ ) e[ k ] = Math.max( e[ k ], e[ k - 1 ] + Math.max( 0, e[ k - 1 ] - e[ k - 2 ] - 0.25 / 130 ) );
		lip();
		f.prof = e; f.H0 = yL - b[ 0 ]; // (how high the lip stands over the floor at the toe: for the board and the menu)

	}

	// the plane under a line thing: a least-squares fit of the ground along it and across it
	fit( f ) {

		let n = 0, su = 0, sv = 0, sy = 0, suu = 0, svv = 0, suy = 0, svy = 0, suv = 0;
		for ( let u = - 4; u <= f.len + 4; u += 4 ) for ( const v of [ - f.hw, 0, f.hw ] ) {

			const y = this.base( ...f.at( u, v ) );
			n ++; su += u; sv += v; sy += y; suu += u * u; svv += v * v; suy += u * y; svy += v * y; suv += u * v;

		}

		// solve [ n su sv; su suu suv; sv suv svv ] x = [ sy suy svy ]
		const M = [ [ n, su, sv, sy ], [ su, suu, suv, suy ], [ sv, suv, svv, svy ] ];
		for ( let i = 0; i < 3; i ++ ) { let p = i; for ( let r = i + 1; r < 3; r ++ ) if ( Math.abs( M[ r ][ i ] ) > Math.abs( M[ p ][ i ] ) ) p = r; [ M[ i ], M[ p ] ] = [ M[ p ], M[ i ] ]; for ( let r = 0; r < 3; r ++ ) if ( r !== i ) { const k = M[ r ][ i ] / M[ i ][ i ]; for ( let c = i; c < 4; c ++ ) M[ r ][ c ] -= k * M[ i ][ c ]; } }
		f.plane = [ M[ 0 ][ 3 ] / M[ 0 ][ 0 ], M[ 1 ][ 3 ] / M[ 1 ][ 1 ], M[ 2 ][ 3 ] / M[ 2 ][ 2 ] ];
		// a thing never stands lower than the ground at its middle: the fill would sink into a lump of the floor
		if ( ! Number.isFinite( f.plane[ 0 ] ) ) f.plane = [ this.base( ...f.at( f.len / 2, 0 ) ), 0, 0 ];

	}

	// ---------- the earth: a grid over each thing, laid on its heights, sunk under the ground where it gives way to it ----------
	buildEarth( f ) {

		const G = [], CL = [], UV = [], I = [];
		let us = [], vs = [];
		if ( f.t === 'berm' ) {

			for ( let s = 0; s <= f.len; s += 2 ) us.push( s ); us.push( f.len );
			for ( let v = - 1; v <= f.w + 2 + f.H + 1; v += 1 ) vs.push( v );

		} else if ( f.t === 'path' ) {

			for ( let s = 6; s <= f.len; s += 2 ) us.push( s ); us.push( f.len );
			for ( let v = - f.hw - 12; v <= f.hw + 12.01; v += 1.5 ) vs.push( v );
			vs.push( - f.hw, f.hw ); vs.sort( ( a, b ) => a - b );

		} else {

			const mound = f.t === 'mound', span = f.hw + ( mound ? 12 : ( f.H || f.Hk || 2 ) + 1.5 );
			for ( let u = - 0.5; u <= f.len + 0.5; u += ( f.L && u > f.L - ( mound ? f.Ll + 1 : f.L * 0.55 ) && u < f.L + 1 ) || f.t === 'roll' ? 0.5 : 1 ) us.push( u );
			if ( f.L ) us.push( f.L - 0.001, Math.min( f.len + 0.5, f.L + 0.001 ) );
			if ( f.land ) for ( const [ u ] of f.land ) us.push( u - 0.001, u + 0.001 );
			if ( f.u1 ) us.push( f.u1 - f.face, f.u1 );
			us.sort( ( a, b ) => a - b );
			for ( let v = - span; v <= span + 0.01; v += mound ? 1.5 : 1 ) vs.push( v );
			for ( const s of [ - 1, 1 ] ) for ( const h of [ f.w / 2, ( f.lw || f.w ) / 2 ] ) vs.push( s * h );
			vs.sort( ( a, b ) => a - b );

		}

		const NV = vs.length;
		for ( const u of us ) for ( const v of vs ) {

			let x, z, y, top;
			if ( f.t === 'berm' ) {

				// along the polyline: a point s along it, v across (towards the bank)
				let k = f.seg.length - 1; for ( let q = 0; q < f.seg.length; q ++ ) if ( u <= f.seg[ q ].s + f.seg[ q ].l ) { k = q; break; }
				const g = f.seg[ k ], t = u - g.s;
				x = g.ax + g.dx * t + g.dz * f.side * v; z = g.az + g.dz * t - g.dx * f.side * v; // ( left = ( dz, -dx ), the bank's side is side x left )
				const r = f.rel( u, v ), b = f.base[ k ] + ( f.base[ k + 1 ] - f.base[ k ] ) * ( t / g.l );
				y = r > 0 ? b + r : this.base( x, z ) - 0.35; top = v > 0.3 && v <= f.w + 2;

			} else if ( f.t === 'path' ) {

				[ x, z ] = f.at( u, v );
				const fy = f.y( x, z ), b = this.base( x, z );
				y = fy > b - 0.02 ? Math.max( fy, b + 0.02 ) : b - 0.35; top = Math.abs( v ) <= f.hw + 0.01;

			} else {

				[ x, z ] = f.at( u, v );
				const fy = f.y( x, z ), b = this.base( x, z );
				y = fy > b - 0.02 ? Math.max( fy, b + 0.02 ) : b - 0.35;
				top = Math.abs( v ) <= ( f.t === 'gap' && u > f.L + f.back ? f.lw : f.w ) / 2 + 0.01;

			}

			G.push( x, y, z ); UV.push( x / 4, z / 4 );
			const c = top ? TOP : BANK; CL.push( c.r, c.g, c.b );

		}

		for ( let i = 0; i + 1 < us.length; i ++ ) for ( let j = 0; j + 1 < NV; j ++ ) { const a = i * NV + j, b = a + NV; I.push( a, b, a + 1, a + 1, b, b + 1 ); }
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( G, 3 ) );
		g.setAttribute( 'color', new THREE.Float32BufferAttribute( CL, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( UV, 2 ) );
		g.setIndex( I ); g.computeVertexNormals();
		// the triangles' winding depends on the axis' handedness: draw both sides of the earth
		const m = this.add( g, this.mats.dirt, f.t !== 'path' );
		m.material.side = THREE.DoubleSide;

	}

	// ---------- the kickers' steel lips: plate on the last metres of the curve, chevrons on the edge ----------
	buildLips() {

		const P = [], U = [], I = [], E = [], EU = [], EI = [];
		for ( const f of this.jumps ) {

			const u0 = Math.max( 0, f.L - Math.max( 2.5, f.L * 0.35 ) ), hw = f.w / 2 - 0.25, NU = Math.ceil( ( f.L - u0 ) / 0.4 );
			const pt = ( u, v, dy ) => { const [ x, z ] = f.at( u, v ); return [ x, ( f.t === 'mound' ? f.y( ...f.at( Math.min( u, f.L - 0.01 ), v ) ) : f.plane[ 0 ] + f.plane[ 1 ] * u + f.plane[ 2 ] * v + f.rel( Math.min( u, f.L ), v ) ) + dy, z ]; };
			let base = P.length / 3;
			for ( let i = 0; i <= NU; i ++ ) { const u = u0 + ( f.L - u0 ) * i / NU; for ( const v of [ - hw, hw ] ) { P.push( ...pt( u, v, 0.03 ) ); U.push( v, u ); } }
			for ( let i = 0; i < NU; i ++ ) { const a = base + i * 2; I.push( a, a + 2, a + 1, a + 1, a + 2, a + 3 ); }
			base = E.length / 3;
			for ( const [ u, t ] of [ [ f.L - 0.4, 0 ], [ f.L, 1 ] ] ) for ( const v of [ - hw, hw ] ) { E.push( ...pt( u, v, 0.05 ) ); EU.push( v / 2, t ); }
			EI.push( base, base + 2, base + 1, base + 1, base + 2, base + 3 );

		}

		const mk = ( p, u, i ) => { const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( p, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( u, 2 ) ); g.setIndex( i ); g.computeVertexNormals(); return g; };
		this.add( mk( P, U, I ), this.mats.plate, false ).material.side = THREE.DoubleSide;
		this.add( mk( E, EU, EI ), this.mats.lip, false ).material.side = THREE.DoubleSide;

	}

	// ---------- distance lines from each lip: every 5 m, the tens longer with their number ----------
	buildLines() {

		const L = new Geo(), NP = [], NU = [], NI = [], W = this.world;
		const gy = ( x, z ) => W.ground( x, z, W.height( x, z ) + 12 );
		for ( const f of this.jumps ) {

			// the lines run as far as a car can fly off it (they are paint on the gravel: not over a heap, the house or another jump)
			const max = f.t === 'mound' ? 70 : f.H < 1.5 ? 40 : f.H < 2.5 ? 60 : f.H < 3.5 ? 90 : f.H < 5 ? 120 : 160, hw = f.w / 2 + 2.5;
			const [ fx, fz ] = f.at( f.L + 6, 0 ), floor0 = gy( fx, fz );
			for ( let d = 5; d <= max; d += 5 ) {

				const u = f.L + d, [ cx, cz ] = f.at( u, 0 );
				if ( Math.abs( gy( cx, cz ) - floor0 ) > 1.6 || this.featY( cx, cz ) > - Infinity || ! onFloor( cx, cz ) ) continue;
				const roof = W.raycast( RO.set( cx, floor0 + 40, cz ), DOWN, 39 ); // (not under the house)
				if ( roof && roof.point.y > floor0 + 1.5 ) continue;
				const half = d % 10 ? 0.06 : 0.12, NS = 6;
				const strip = [];
				for ( let k = 0; k <= NS; k ++ ) { const v = - hw + 2 * hw * k / NS; for ( const du of [ - half, half ] ) { const [ x, z ] = f.at( u + du, v ); strip.push( [ x, gy( x, z ) + 0.05, z ] ); } }
				const col = d % 50 === 0 ? C( 0xf2c200 ) : WHITE;
				for ( let k = 0; k < NS; k ++ ) { const a = strip[ k * 2 ], b = strip[ k * 2 + 1 ], c = strip[ k * 2 + 3 ], e = strip[ k * 2 + 2 ]; L.quad( a, e, c, b, col ); }
				if ( d % 10 === 0 && NUMS.includes( d ) ) for ( const v0 of [ - hw + 1.6, hw - 1.6 ] ) {

					// a 2.4 x 1.2 m number lying on the floor, its top away from the lip (read by a car coming over the jump)
					const [ u0, v0_, u1, v1_ ] = numUV( d ), base = NP.length / 3;
					for ( const [ uu, vv, tu, tv ] of [ [ u + 0.4, v0 + 1.3, u0, v0_ ], [ u + 0.4, v0 - 1.3, u1, v0_ ], [ u + 1.7, v0 - 1.3, u1, v1_ ], [ u + 1.7, v0 + 1.3, u0, v1_ ] ] ) { const [ x, z ] = f.at( uu, vv ); NP.push( x, gy( x, z ) + 0.06, z ); NU.push( tu, tv ); }
					NI.push( base, base + 1, base + 2, base, base + 2, base + 3 );

				}

			}

		}

		this.add( L.build(), this.mats.paint, false ).material.side = THREE.DoubleSide;
		const ng = new THREE.BufferGeometry();
		ng.setAttribute( 'position', new THREE.Float32BufferAttribute( NP, 3 ) );
		ng.setAttribute( 'uv', new THREE.Float32BufferAttribute( NU, 2 ) );
		ng.setIndex( NI ); ng.computeVertexNormals();
		const nm = this.add( ng, this.mats.num, false ); nm.renderOrder = 6; nm.material.side = THREE.DoubleSide;

	}

	// ---------- a board at every jump: its name, how high and how steep, beside the run-in ----------
	buildSigns() {

		const J = this.jumps, R = J.length, H = 96;
		const tex = canvasTex( 512, H * R, ( x, w ) => {

			J.forEach( ( f, i ) => {

				const y = i * H;
				x.fillStyle = '#121418'; x.fillRect( 0, y, w, H );
				x.fillStyle = '#f2c200'; x.fillRect( 0, y, 14, H );
				x.fillStyle = '#f4f4ef'; x.font = 'bold 40px Arial'; x.textBaseline = 'top'; x.textAlign = 'left';
				x.fillText( f.name.toUpperCase(), 30, y + 10, w - 40 );
				x.fillStyle = '#9aa4b0'; x.font = 'bold 26px Arial';
				x.fillText( `${ ( f.H ).toFixed( 1 ).replace( '.', ',' ) } m · ${ f.th }°${ f.gap ? ' · ' + f.gap + ' m' : '' }`, 30, y + 58 );

			} );

		}, false );
		const P = [], U = [], I = [], G = new Geo();
		J.forEach( ( f, i ) => {

			const u = - 6, v = f.w / 2 + 3, [ x, z ] = f.at( u, v ), y = this.base( x, z );
			const a = f.at( u, v - 1.6 ), b = f.at( u, v + 1.6 ), base = P.length / 3, t0 = 1 - ( i + 1 ) / R, t1 = 1 - i / R;
			// the board faces the cars coming (towards -u)
			P.push( a[ 0 ], y + 1.3, a[ 1 ], b[ 0 ], y + 1.3, b[ 1 ], b[ 0 ], y + 2.3, b[ 1 ], a[ 0 ], y + 2.3, a[ 1 ] );
			U.push( 1, t0, 0, t0, 0, t1, 1, t1 );
			I.push( base, base + 1, base + 2, base, base + 2, base + 3 );
			for ( const s of [ - 1.4, 1.4 ] ) { const [ px, pz ] = f.at( u + 0.05, v + s ); G.box( px, pz, 0, 0.1, 0.1, y - 0.3, y + 2.3, STEEL ); }

		} );
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( P, 3 ) );
		g.setAttribute( 'uv', new THREE.Float32BufferAttribute( U, 2 ) );
		g.setIndex( I ); g.computeVertexNormals();
		const m = this.add( g, new THREE.MeshBasicMaterial( { map: tex, side: THREE.DoubleSide } ), false ); m.userData.sh = 1;
		this.add( G.build(), this.mats.vc, false );

	}

	// ---------- things to jump over and drift round: containers, a bus, concrete pillars ----------
	buildObstacles() {

		const B = new Geo(), V = new Geo(), S = this.solid, Gl = new Geo();
		const container = ( x, z, yaw, ci, y0 ) => {

			const y = y0 ?? this.base( x, z ) - 0.05, col = BOX_COLS[ ci % BOX_COLS.length ];
			B.box( x, z, yaw, 12.19, 2.44, y, y + 2.59, col, 1.2 );
			S.box( x, z, yaw, 12.19, 2.44, y, y + 2.59, col );
			return y + 2.59;

		};
		for ( const [ x, z, yaw, ci ] of DATA.containers ) container( x, z, yaw, ci );
		for ( const f of this.jumps ) {

			// what a kicker flies over: ob metres past the lip, across the lane, on the open floor (no landing ramp: they land on the floor)
			if ( ! f.what || ! f.ob ) continue;
			const um = f.L + f.ob, [ x, z ] = f.at( um, 0 ), yaw = Math.atan2( f.lx, f.lz ), y = this.base( x, z );
			if ( f.what === 'containers' ) { container( x, z, yaw, 1 ); const [ bx, bz ] = f.at( um + 2.6, 0 ); container( bx, bz, yaw, 2 ); }
			else if ( f.what === 'pit' ) {

				// the mega jump: a wall of containers two high and three deep across the lane
				for ( let k = 0; k < 3; k ++ ) { const [ ax, az ] = f.at( um + k * 2.6, 0 ); const top = container( ax, az, yaw, k ); container( ax, az, yaw, k + 3, top ); }

			}
			else if ( f.what === 'bus' ) {

				// an old coach across the gap, its length across the lane: body, window band, wheels
				const L = 12, Wd = 2.55;
				V.box( x, z, yaw, L, Wd, y + 0.45, y + 3.25, C( 0xe9e4d6 ) );
				V.box( x, z, yaw, L + 0.02, Wd + 0.02, y + 0.45, y + 1.05, C( 0x1b4f8f ) );
				Gl.box( x, z, yaw, L - 0.6, Wd + 0.04, y + 1.6, y + 2.75, C( 0x1d2a33 ) );
				for ( const a of [ - 3.8, 3.6 ] ) for ( const s of [ - 1, 1 ] ) { const px = x + Math.sin( yaw ) * a + Math.cos( yaw ) * s * 1.1, pz = z + Math.cos( yaw ) * a - Math.sin( yaw ) * s * 1.1; V.box( px, pz, yaw, 1.0, 0.35, y, y + 1.0, DARK ); }
				S.box( x, z, yaw, L, Wd, y, y + 3.25, WHITE );

			} else if ( f.what === 'wrecks' ) this.wreckSpots = [ - 4, 0.5, 4.5 ].map( ( v, k ) => { const [ wx, wz ] = f.at( um + ( k - 1 ) * 2.5, v ); return { x: wx, z: wz, yaw: yaw + k * 0.6, roof: k !== 1 }; } );

		}

		// concrete pillars with red and white bands and a ring of tyres at the foot, to drift round
		const P = new Geo();
		for ( const [ x, z ] of DATA.pillars ) {

			const y = this.base( x, z ) - 0.2;
			for ( let k = 0; k < 6; k ++ ) P.prism( x, z, 0.65, y + k * 0.8, y + ( k + 1 ) * 0.8, 12, k % 2 ? WHITE : C( 0xc8251c ) );
			P.prism( x, z, 1.05, y, y + 0.65, 12, DARK );
			S.prism( x, z, 1.05, y, y + 4.8, 8, WHITE );

		}

		this.add( B.build(), this.mats.box );
		this.add( V.build(), this.mats.vc );
		this.add( Gl.build(), this.mats.glass, false );
		this.add( P.build(), this.mats.vc );

	}

	// ---------- the gate on Harku tee: two lattice towers and a banner over the way in ----------
	buildGate() {

		const [ gx, gz ] = DATA.gate, d = DATA.gd, lx = d[ 1 ], lz = - d[ 0 ], G = new Geo(), S = this.solid, y = this.base( gx, gz ), hw = 6.2, top = 7.2;
		const yaw = Math.atan2( d[ 0 ], d[ 1 ] );
		for ( const s of [ - 1, 1 ] ) {

			const x = gx + lx * s * hw, z = gz + lz * s * hw;
			for ( const [ a, b ] of [ [ - 0.45, - 0.45 ], [ 0.45, - 0.45 ], [ 0.45, 0.45 ], [ - 0.45, 0.45 ] ] ) G.box( x + d[ 0 ] * a + lx * b, z + d[ 1 ] * a + lz * b, yaw, 0.12, 0.12, y - 0.3, y + top, C( 0xc9cdd0 ) );
			for ( let h = 0.8; h < top; h += 1.2 ) G.box( x, z, yaw, 1.0, 1.0, y + h, y + h + 0.08, C( 0xc9cdd0 ) );
			G.box( x, z, yaw, 1.4, 1.4, y - 0.2, y + 0.35, C( 0x9a9a95 ) );
			S.box( x, z, yaw, 1.0, 1.0, y, y + top, WHITE );

		}

		G.box( gx, gz, yaw, 0.3, hw * 2 + 1, y + top - 0.25, y + top + 0.05, DARK );
		this.add( G.build(), this.mats.vc );
		const tex = canvasTex( 1024, 192, ( x, w, h ) => {

			x.fillStyle = '#121418'; x.fillRect( 0, 0, w, h ); x.fillStyle = '#f2c200'; x.fillRect( 0, h - 14, w, 14 );
			x.fillStyle = '#f4f4ef'; x.font = 'bold 92px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText( 'HARKU STUNTPARK', w / 2, 72 );
			x.fillStyle = '#9aa4b0'; x.font = 'bold 34px Arial'; x.fillText( 'FREESTYLE · HÜPPED · DRIFT', w / 2, 146 );

		}, false );
		// the banner reads the right way from both sides (one face towards Harku tee, one towards the quarry)
		for ( const back of [ 0, 1 ] ) {

			const bm = new THREE.Mesh( new THREE.PlaneGeometry( hw * 2 - 0.6, ( hw * 2 - 0.6 ) * 192 / 1024 ), new THREE.MeshBasicMaterial( { map: tex } ) );
			bm.position.set( gx + d[ 0 ] * ( back ? 0.06 : - 0.06 ), y + top - 1.3, gz + d[ 1 ] * ( back ? 0.06 : - 0.06 ) ); bm.rotation.y = yaw + ( back ? 0 : Math.PI ); bm.userData.sh = 1;
			this.group.add( bm );

		}

	}

	// ---------- the wrecks in the third gap: light parked copies, rusted, on their roofs and sides ----------
	async wrecks() {

		const spots = this.wreckSpots || [], ids = [ 'touring', 'sierra', 'coupe' ];
		for ( let k = 0; k < spots.length; k ++ ) {

			const s = spots[ k ], id = ids[ k % ids.length ];
			let ok = false; try { ok = await carLod( id ); } catch { ok = false; }
			const y = this.base( s.x, s.z );
			if ( ok ) {

				const car = buildStill( id, [ '#6b4a32', '#5d5a52', '#7a3a24' ][ k % 3 ] );
				if ( this.setEnv ) this.setEnv( car );
				car.root.position.set( s.x, y + ( s.roof ? 1.25 : 0.56 ), s.z ); car.root.rotation.set( 0, s.yaw, s.roof ? Math.PI : 0 );
				car.root.traverse( o => { if ( o.isMesh && o.material && o.material.color ) o.material.color.multiplyScalar( 0.8 ); } );
				stagger( car.root ); this.group.add( car.root );

			}

			// what the car meets: a low box where the wreck lies
			const G = new Geo(); G.box( s.x, s.z, s.yaw, 4.4, 1.8, y, y + 1.35, RUST );
			this.addSolid( G );
			await idle();

		}

	}

	addSolid( G ) {

		const g = G.build( false ), all = this.solidMesh.geometry;
		const merged = new THREE.BufferGeometry();
		const a = all.attributes.position.array, b = g.attributes.position.array, p = new Float32Array( a.length + b.length ); p.set( a ); p.set( b, a.length );
		merged.setAttribute( 'position', new THREE.BufferAttribute( p, 3 ) );
		this.bvh = new MeshBVH( merged ); merged.boundsTree = this.bvh;
		merged.computeBoundingBox(); this.box = merged.boundingBox;
		this.solidMesh = new THREE.Mesh( merged, this.solidMesh.material );

	}

}
