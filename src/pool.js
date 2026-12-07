import * as THREE from 'three';

// Instance pools (Dec 2026): things the map streams in by the 250 m chunk (trees, street furniture) used to be one
// InstancedMesh per chunk and kind, so the 49 chunks round the car were 49 draw calls for every kind, twice with shadows.
// A pool holds the instances of one kind (geometry + material) for a whole block of chunks (1 km): the chunk takes slots,
// gives them back when it unloads, and the block is one draw call (a page per `cap` instances). The block keeps its own
// bounds, so what is behind the camera is still culled a block at a time.
//
// A chunk talks to its slots through a View, which has the bits of the InstancedMesh interface the game uses
// (setMatrixAt, getMatrixAt, setColorAt, instanceMatrix.needsUpdate), so code that moves a fallen tree or a knocked-over
// bin keeps working unchanged.

const ZERO = new THREE.Matrix4().makeScale( 0, 0, 0 );

// The range of an attribute to send to the graphics card. A page that is not drawn (behind the camera, behind the trip
// screen) keeps the range it was given until it is drawn; the next one is joined to it. (It used to replace it: slots
// freed or filled while the page was out of sight never reached the card, and trees stood where a chunk had gone.)
function span( a, start, count ) {

	const r = a.updateRanges;
	if ( r.length ) {

		let lo = start, hi = start + count;
		for ( const q of r ) { if ( q.start < lo ) lo = q.start; if ( q.start + q.count > hi ) hi = q.start + q.count; }
		a.clearUpdateRanges(); start = lo; count = hi - lo;

	}

	a.addUpdateRange( start, count );
	a.needsUpdate = true;

}
const _m = new THREE.Matrix4(), _c = new THREE.Color();

class Page {

	constructor( pool ) {

		const m = this.mesh = new THREE.InstancedMesh( pool.geo, pool.mat, pool.cap );
		m.count = 0;
		m.instanceMatrix.setUsage( THREE.DynamicDrawUsage );
		m.matrixAutoUpdate = false;
		m.boundingSphere = pool.sphere;
		if ( pool.setup ) pool.setup( m );
		pool.parent.add( m );
		this.lo = Infinity; this.hi = - 1; this.clo = Infinity; this.chi = - 1;

	}

}

export class Pool {

	constructor( parent, geo, mat, sphere, opt = {} ) {

		this.parent = parent; this.geo = geo; this.mat = mat; this.sphere = sphere;
		this.cap = opt.cap || 4096; this.setup = opt.setup;
		this.pages = []; this.free = []; this.used = 0;

	}

	alloc() {

		this.used ++;
		if ( this.free.length ) return this.free.pop();
		let p = this.pages[ this.pages.length - 1 ];
		if ( ! p || p.mesh.count >= this.cap ) { p = new Page( this ); this.pages.push( p ); }
		return ( this.pages.length - 1 ) * this.cap + p.mesh.count ++;

	}

	release( s ) {

		this.set( s, ZERO );
		this.free.push( s );
		this.used --;

	}

	page( s ) { return this.pages[ Math.floor( s / this.cap ) ]; }

	set( s, m ) {

		const p = this.page( s ), i = s % this.cap;
		p.mesh.setMatrixAt( i, m );
		if ( i < p.lo ) p.lo = i; if ( i > p.hi ) p.hi = i;

	}

	get( s, m ) { const p = this.page( s ); p.mesh.getMatrixAt( s % this.cap, m ); return m; }

	color( s, c ) {

		const p = this.page( s ), i = s % this.cap;
		p.mesh.setColorAt( i, c );
		if ( i < p.clo ) p.clo = i; if ( i > p.chi ) p.chi = i;

	}

	getColor( s, c ) { const p = this.page( s ); if ( p.mesh.instanceColor ) p.mesh.getColorAt( s % this.cap, c ); return c; }

	// send what changed this frame to the graphics card, only the range of slots that was written
	flush() {

		for ( const p of this.pages ) {

			if ( p.hi >= 0 ) { span( p.mesh.instanceMatrix, p.lo * 16, ( p.hi - p.lo + 1 ) * 16 ); p.lo = Infinity; p.hi = - 1; }
			if ( p.chi >= 0 && p.mesh.instanceColor ) { span( p.mesh.instanceColor, p.clo * 3, ( p.chi - p.clo + 1 ) * 3 ); p.clo = Infinity; p.chi = - 1; }

		}

	}

	dispose() { for ( const p of this.pages ) { this.parent.remove( p.mesh ); p.mesh.dispose(); } this.pages = []; this.free = []; }

}

// a chunk's share of a pool: index k (0..n-1, the chunk's own numbering) -> pool slot
export class View {

	constructor( pool, n ) {

		this.pool = pool; this.count = n;
		this.slots = new Int32Array( n );
		for ( let k = 0; k < n; k ++ ) this.slots[ k ] = pool.alloc();
		this.instanceMatrix = { needsUpdate: false };
		this.instanceColor = { needsUpdate: false };

	}

	setMatrixAt( k, m ) { this.pool.set( this.slots[ k ], m ); }
	getMatrixAt( k, m ) { return this.pool.get( this.slots[ k ], m ); }
	setColorAt( k, c ) { this.pool.color( this.slots[ k ], c ); }
	getColorAt( k, c ) { return this.pool.getColor( this.slots[ k ], c ); }

	// move every instance into another pool (the same kind drawn with another geometry: far tree crowns)
	moveTo( pool ) {

		if ( pool === this.pool ) return;
		for ( let k = 0; k < this.count; k ++ ) {

			const s = pool.alloc();
			pool.set( s, this.pool.get( this.slots[ k ], _m ) );
			pool.color( s, this.pool.getColor( this.slots[ k ], _c.setRGB( 1, 1, 1 ) ) );
			this.pool.release( this.slots[ k ] );
			this.slots[ k ] = s;

		}

		this.pool = pool;

	}

	release() { for ( let k = 0; k < this.count; k ++ ) this.pool.release( this.slots[ k ] ); this.count = 0; this.slots = new Int32Array( 0 ); }

	dispose() { this.release(); }

}

// pools keyed by kind and by 1 km block
export class Pools {

	constructor( parent, block = 1000 ) {

		this.parent = parent; this.block = block;
		this.map = new Map(); this.all = [];

	}

	// x, z: any point in the block; y: a height for the block's bounds
	get( kind, geo, mat, x, z, y = 0, opt ) {

		const B = this.block, bx = Math.floor( x / B ), bz = Math.floor( z / B ), key = kind + '|' + bx + '_' + bz;
		let p = this.map.get( key );
		if ( ! p ) {

			const sphere = new THREE.Sphere( new THREE.Vector3( ( bx + 0.5 ) * B, y, ( bz + 0.5 ) * B ), B * 0.71 + 80 );
			p = new Pool( this.parent, geo, mat, sphere, opt );
			this.map.set( key, p ); this.all.push( p );

		}

		return p;

	}

	flush() { for ( const p of this.all ) p.flush(); }

	// blocks nobody uses any more give their meshes back (called now and then)
	sweep() {

		for ( const [ key, p ] of this.map ) if ( p.used === 0 && p.pages.length ) { p.dispose(); this.map.delete( key ); this.all.splice( this.all.indexOf( p ), 1 ); }

	}

}
