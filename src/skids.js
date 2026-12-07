import * as THREE from 'three';

// Tyre marks: rubber laid on the street where a tyre locks, spins or slides. They stay for the whole session (Martin, Dec 2026):
// nothing clears them but the ring running full, and the ring holds BLOCKS x QUADS pieces of about 0.35 m (some 20 km of
// single tyre line). The marks are stored in blocks of QUADS, each its own mesh with its own bounds, so the ones behind the
// camera or across the city cost nothing to draw. Blocks are made when first written to.
const QUADS = 2048, BLOCKS = 28, STEP = 0.35, HALF = 0.115;

const INDEX = new Uint32Array( QUADS * 6 );
for ( let i = 0; i < QUADS; i ++ ) INDEX.set( [ i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3 ], i * 6 );

export class Skids {

	// colour: the mark's colour (rubber on a street; torn turf or a rut on grass, gravel and sand), half: half its width
	constructor( scene, colour = [ 0.012, 0.012, 0.014 ], half = HALF ) {

		this.scene = scene; this.half = half;
		this.material = new THREE.ShaderMaterial( {
			transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 6, polygonOffsetUnits: - 24, fog: true,
			uniforms: THREE.UniformsUtils.merge( [ THREE.UniformsLib.fog, { uC: { value: new THREE.Vector3( ...colour ) } } ] ),
			// mark.x = strength, mark.y = -1 / 1 across the tyre, mark.z = how sideways the tyre slid (0 = locked or spinning
			// along its own line, 1 = sideways), mark.w = metres along the trail
			vertexShader: `attribute vec4 mark; varying vec4 vM;
				#include <fog_pars_vertex>
				void main() { vM = mark; vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * mvPosition;
				#include <fog_vertex>
				}`,
			fragmentShader: `varying vec4 vM; uniform vec3 uC;
				#include <fog_pars_fragment>
				float h1( float n ) { return fract( sin( n * 91.17 ) * 43758.5453 ); }
				void main() {
					float e = abs( vM.y ), lat = vM.z;
					// a locked or spinning tyre draws its tread: streaks along the line; a sideways slide smears the rubber
					// evenly with the edge that leads the slide built up darker
					float tread = mix( 0.78 + 0.22 * smoothstep( 0.2, 0.45, abs( fract( vM.y * 2.6 + 0.5 ) - 0.5 ) * 2.0 ), 1.0, lat );
					float edge = mix( 0.86 + 0.14 * smoothstep( 0.1, 0.6, e ), 0.8 + 0.3 * smoothstep( 0.35, 0.9, e ), lat );
					// rubber is never laid evenly: a slow blotchy wander along the trail
					float u = vM.w * 1.7, n = mix( h1( floor( u ) ), h1( floor( u ) + 1.0 ), smoothstep( 0.0, 1.0, fract( u ) ) );
					float s = vM.x * ( 0.86 + 0.28 * n );
					float a = min( 0.95, s ) * ( 1.0 - smoothstep( 0.72, 1.0, e ) ) * tread * edge;
					gl_FragColor = vec4( uC, a );
				#include <fog_fragment>
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
				}`,
		} );
		this.blocks = [];
		this.next = 0; // the quad written next, over all blocks
		this.count = 0; // quads laid since the page loaded (test tools)
		this.last = [ null, null, null, null ];

	}

	block( b ) {

		let B = this.blocks[ b ];
		if ( B ) return B;
		const pos = new Float32Array( QUADS * 12 ), mark = new Float32Array( QUADS * 16 );
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ).setUsage( THREE.DynamicDrawUsage ) );
		g.setAttribute( 'mark', new THREE.BufferAttribute( mark, 4 ).setUsage( THREE.DynamicDrawUsage ) );
		g.setIndex( new THREE.BufferAttribute( INDEX, 1 ) );
		g.boundingSphere = new THREE.Sphere();
		const mesh = new THREE.Mesh( g, this.material );
		mesh.renderOrder = 6;
		mesh.matrixAutoUpdate = false;
		this.scene.add( mesh );
		B = this.blocks[ b ] = { pos, mark, g, mesh, box: new THREE.Box3(), used: 0 };
		return B;

	}

	// w: wheel index, p: contact point, k: strength (0 ends the trail; above 1 = heavy rubber), y: height of the mark,
	// half: half the mark's width here (default: the tyre's), lat: 0..1 how sideways the tyre slides
	add( w, p, side, k, y, half = this.half, lat = 0 ) {

		const L = this.last[ w ];
		if ( k <= 0 || ! p ) { if ( L ) this.end( w ); return; }
		if ( ! L ) { this.last[ w ] = { x: p.x, y, z: p.z, k: 0, kk: k, lx: 0, lz: 0, q: - 1, fresh: true, la: lat, ll: lat, u: 0 }; return; }
		const dx = p.x - L.x, dz = p.z - L.z, d = Math.hypot( dx, dz );
		if ( d < STEP ) { if ( k > L.kk ) L.kk = k; L.ll = lat; return; }
		if ( d > 3 || Math.abs( y - L.y ) > 0.6 ) { this.last[ w ] = { x: p.x, y, z: p.z, k: 0, kk: k, lx: 0, lz: 0, q: - 1, fresh: true, la: lat, ll: lat, u: L.u }; return; }
		// across the mark: square to the way the tyre print travels over the street (not to the car: sideways in a spin the
		// car's own axis would give a line of no width)
		const nx = - dz / d * half, nz = dx / d * half;
		if ( L.fresh ) { L.lx = nx; L.lz = nz; L.la = lat; }
		// the strength follows the slide piece by piece (the peak over the piece, not the highest of the whole trail),
		// so a mark darkens and fades along its length as the tyre slides harder or eases off
		const kk = Math.max( k, L.kk || 0 ), la = ( L.ll + lat ) * 0.5, u0 = L.u, u1 = L.u + d;
		const i = this.next;
		this.next = ( this.next + 1 ) % ( QUADS * BLOCKS );
		this.count ++;
		const b = Math.floor( i / QUADS ), q = i % QUADS, B = this.block( b );
		if ( q === 0 ) { B.box.makeEmpty(); B.used = 0; } // the ring came round: this block starts again (the draw range hides its old pieces)
		const P = B.pos, o = q * 12, M = B.mark, m = q * 16;
		P[ o ] = L.x - L.lx; P[ o + 1 ] = L.y; P[ o + 2 ] = L.z - L.lz;
		P[ o + 3 ] = L.x + L.lx; P[ o + 4 ] = L.y; P[ o + 5 ] = L.z + L.lz;
		P[ o + 6 ] = p.x + nx; P[ o + 7 ] = y; P[ o + 8 ] = p.z + nz;
		P[ o + 9 ] = p.x - nx; P[ o + 10 ] = y; P[ o + 11 ] = p.z - nz;
		M[ m ] = M[ m + 4 ] = L.k; M[ m + 8 ] = M[ m + 12 ] = kk; // a trail starts from nothing over its first piece
		M[ m + 1 ] = - 1; M[ m + 5 ] = 1; M[ m + 9 ] = 1; M[ m + 13 ] = - 1;
		M[ m + 2 ] = M[ m + 6 ] = L.la; M[ m + 10 ] = M[ m + 14 ] = la;
		M[ m + 3 ] = M[ m + 7 ] = u0; M[ m + 11 ] = M[ m + 15 ] = u1;
		const pa = B.g.attributes.position, ma = B.g.attributes.mark;
		// (a block that is not drawn keeps its ranges until it is: never let the list grow without end)
		if ( pa.updateRanges.length > 256 ) { pa.clearUpdateRanges(); ma.clearUpdateRanges(); pa.addUpdateRange( 0, pa.array.length ); ma.addUpdateRange( 0, ma.array.length ); }
		pa.addUpdateRange( o, 12 ); ma.addUpdateRange( m, 16 );
		pa.needsUpdate = true; ma.needsUpdate = true;
		B.used = q + 1;
		B.g.setDrawRange( 0, B.used * 6 );
		_v.set( L.x, L.y, L.z ); B.box.expandByPoint( _v ); _v.set( p.x, y, p.z ); B.box.expandByPoint( _v );
		B.box.getBoundingSphere( B.g.boundingSphere ); B.g.boundingSphere.radius += 0.5;
		this.last[ w ] = { x: p.x, y, z: p.z, k: kk, kk: 0, lx: nx, lz: nz, q: i, fresh: false, la, ll: lat, u: u1 % 4096 };

	}

	// the trail of a wheel stops: its last piece runs out to nothing instead of ending in a square cut
	end( w ) {

		const L = this.last[ w ];
		this.last[ w ] = null;
		if ( ! L || L.q < 0 ) return;
		const B = this.blocks[ Math.floor( L.q / QUADS ) ], m = ( L.q % QUADS ) * 16;
		if ( ! B ) return;
		B.mark[ m + 8 ] = B.mark[ m + 12 ] = 0;
		B.g.attributes.mark.addUpdateRange( m, 16 );
		B.g.attributes.mark.needsUpdate = true;

	}

	// the car was put somewhere else (respawn, teleport, restart): the trails end, the marks stay where they are
	lift() { for ( let w = 0; w < 4; w ++ ) this.end( w ); }

	// wipe every mark (not used by the game: the marks of a session stay)
	clear() {

		this.lift();
		for ( const B of this.blocks ) if ( B ) { B.mark.fill( 0 ); B.g.attributes.mark.needsUpdate = true; B.used = 0; B.g.setDrawRange( 0, 0 ); B.box.makeEmpty(); }
		this.next = 0;

	}

}

const _v = new THREE.Vector3();
