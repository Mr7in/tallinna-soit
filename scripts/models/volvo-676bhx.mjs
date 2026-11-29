// Turns the stock "touring" model (Volvo 850 R estate, as build-cars.mjs writes it) into Martin's own car,
// the white 1996 850 T-5 estate 676 BHX, from his photos:
//   - black band along the top of both bumpers (the T-5 bumpers; the R has them in body colour)
//   - black egg-crate grille in a chrome frame with the diagonal bar
//   - black roof rails, tow hitch, small mud flaps behind the front wheels
//   - dark tint on every window behind the B pillar
//   - selective-yellow fog lamps
//   - 17" fifteen-spoke silver wheels on low tyres, body 1 cm lower
//   - no "850 R / T-5R" badge on the tailgate, no stray parts in the wheel wells
// What needs a texture or sits on the wheel pivots is added by src/car.js (number plate, LED bar under the front
// plate, moose stickers, VOLVO lettering, brake discs and blue calipers).
// Usage (tools as for build-cars.mjs): node volvo-676bhx.mjs out/touring.glb ../../public/models/touring.glb
// Run it on the stock model only, not on a model it has already changed.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder } );
const [ SRC, OUT ] = process.argv.slice( 2 );
const doc = await io.read( SRC );
const root = doc.getRoot();
const node = name => root.listNodes().find( n => n.getName() === name );

// ---------- the body as triangle soups per material, in the body frame (metres, ground y = 0) ----------
// a vertex is [ x, y, z, nx, ny, nz ]
const body = node( 'body' );
const soup = {};
{

	const T = body.getTranslation(), S = body.getScale()[ 0 ];
	for ( const p of body.getMesh().listPrimitives() ) {

		const pos = p.getAttribute( 'POSITION' ), nrm = p.getAttribute( 'NORMAL' ), idx = p.getIndices().getArray(), v = [], n = [ 0, 1, 0 ];
		const tris = [];
		for ( let t = 0; t < idx.length; t += 3 ) {

			const tri = [];
			for ( let k = 0; k < 3; k ++ ) {

				pos.getElement( idx[ t + k ], v ); if ( nrm ) nrm.getElement( idx[ t + k ], n );
				tri.push( [ v[ 0 ] * S + T[ 0 ], v[ 1 ] * S + T[ 1 ], v[ 2 ] * S + T[ 2 ], n[ 0 ], n[ 1 ], n[ 2 ] ] );

			}

			tris.push( tri );

		}

		soup[ p.getMaterial().getName() ] = tris;

	}

}

const cen = t => [ 0, 1, 2 ].map( k => ( t[ 0 ][ k ] + t[ 1 ][ k ] + t[ 2 ][ k ] ) / 3 );
// cut the triangles that `pick` chooses along the plane axis k = c, so a colour edge can follow it
function split( name, k, c, pick ) {

	const out = [];
	for ( const t of soup[ name ] ) {

		const d = t.map( v => v[ k ] - c );
		if ( ! pick( cen( t ) ) || d.every( x => x >= - 1e-5 ) || d.every( x => x <= 1e-5 ) ) { out.push( t ); continue; }
		const mix = ( a, b ) => { const f = ( c - a[ k ] ) / ( b[ k ] - a[ k ] ); return a.map( ( x, i ) => x + ( b[ i ] - x ) * f ); };
		const lo = [], hi = [];
		for ( let i = 0; i < 3; i ++ ) {

			const a = t[ i ], b = t[ ( i + 1 ) % 3 ], da = d[ i ], db = d[ ( i + 1 ) % 3 ];
			( da >= 0 ? hi : lo ).push( a );
			if ( ( da > 0 && db < 0 ) || ( da < 0 && db > 0 ) ) { const m = mix( a, b ); hi.push( m ); lo.push( m.slice() ); }

		}

		for ( const poly of [ lo, hi ] ) for ( let i = 1; i + 1 < poly.length; i ++ ) out.push( [ poly[ 0 ].slice(), poly[ i ].slice(), poly[ i + 1 ].slice() ] ); // own copies: vertices are moved per triangle later

	}

	soup[ name ] = out;

}

const move = ( from, to, pick ) => {

	const keep = [];
	soup[ to ] = soup[ to ] || [];
	for ( const t of soup[ from ] ) ( pick( cen( t ), t ) ? soup[ to ] : keep ).push( t );
	soup[ from ] = keep;

};
const remove = ( from, pick ) => { soup[ from ] = soup[ from ].filter( t => ! pick( cen( t ), t ) ); };

// flat-shaded helpers for new parts
const flat = ( a, b, c ) => {

	const u = [ b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ], b[ 2 ] - a[ 2 ] ], w = [ c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ], c[ 2 ] - a[ 2 ] ];
	const n = [ u[ 1 ] * w[ 2 ] - u[ 2 ] * w[ 1 ], u[ 2 ] * w[ 0 ] - u[ 0 ] * w[ 2 ], u[ 0 ] * w[ 1 ] - u[ 1 ] * w[ 0 ] ], l = Math.hypot( ...n ) || 1;
	return [ a, b, c ].map( p => [ ...p, n[ 0 ] / l, n[ 1 ] / l, n[ 2 ] / l ] );

};
const quad = ( arr, a, b, c, d ) => { arr.push( flat( a, b, c ), flat( a, c, d ) ); };
// a bar with a rectangular section along a polyline of [ x, y, z ] points (w across, h up)
function bar( arr, pts, w, h ) {

	const ring = p => [ [ p[ 0 ] - w / 2, p[ 1 ] - h / 2, p[ 2 ] ], [ p[ 0 ] + w / 2, p[ 1 ] - h / 2, p[ 2 ] ], [ p[ 0 ] + w / 2, p[ 1 ] + h / 2, p[ 2 ] ], [ p[ 0 ] - w / 2, p[ 1 ] + h / 2, p[ 2 ] ] ];
	for ( let i = 0; i + 1 < pts.length; i ++ ) {

		const A = ring( pts[ i ] ), B = ring( pts[ i + 1 ] );
		for ( let s = 0; s < 4; s ++ ) quad( arr, A[ s ], A[ ( s + 1 ) % 4 ], B[ ( s + 1 ) % 4 ], B[ s ] );

	}

	const A = ring( pts[ 0 ] ), B = ring( pts[ pts.length - 1 ] );
	quad( arr, A[ 3 ], A[ 2 ], A[ 1 ], A[ 0 ] ); quad( arr, B[ 0 ], B[ 1 ], B[ 2 ], B[ 3 ] );

}

function boxAt( arr, x0, x1, y0, y1, z0, z1 ) {

	const P = ( x, y, z ) => [ x, y, z ];
	quad( arr, P( x0, y0, z1 ), P( x1, y0, z1 ), P( x1, y1, z1 ), P( x0, y1, z1 ) );
	quad( arr, P( x1, y0, z0 ), P( x0, y0, z0 ), P( x0, y1, z0 ), P( x1, y1, z0 ) );
	quad( arr, P( x0, y0, z0 ), P( x0, y0, z1 ), P( x0, y1, z1 ), P( x0, y1, z0 ) );
	quad( arr, P( x1, y0, z1 ), P( x1, y0, z0 ), P( x1, y1, z0 ), P( x1, y1, z1 ) );
	quad( arr, P( x0, y1, z1 ), P( x1, y1, z1 ), P( x1, y1, z0 ), P( x0, y1, z0 ) );
	quad( arr, P( x0, y0, z0 ), P( x1, y0, z0 ), P( x1, y0, z1 ), P( x0, y0, z1 ) );

}

// a tube along a polyline in the y-z plane at x (smooth round section)
function tube( arr, pts, r, seg = 10 ) {

	const rings = pts.map( ( p, i ) => {

		const a = pts[ Math.max( 0, i - 1 ) ], b = pts[ Math.min( pts.length - 1, i + 1 ) ];
		let ty = b[ 1 ] - a[ 1 ], tz = b[ 2 ] - a[ 2 ]; const l = Math.hypot( ty, tz ); ty /= l; tz /= l;
		// section spanned by x and the in-plane normal ( 0, tz, -ty )
		return Array.from( { length: seg }, ( _, s ) => {

			const an = s / seg * Math.PI * 2, cx = Math.cos( an ), cn = Math.sin( an );
			const n = [ cx, cn * tz, - cn * ty ];
			return [ p[ 0 ] + n[ 0 ] * r, p[ 1 ] + n[ 1 ] * r, p[ 2 ] + n[ 2 ] * r, ...n ];

		} );

	} );
	for ( let i = 0; i + 1 < rings.length; i ++ ) for ( let s = 0; s < seg; s ++ ) {

		const a = rings[ i ][ s ], b = rings[ i ][ ( s + 1 ) % seg ], c = rings[ i + 1 ][ ( s + 1 ) % seg ], d = rings[ i + 1 ][ s ];
		arr.push( [ a, b, c ], [ a, c, d ] );

	}

}

function ball( arr, c, r, seg = 10 ) {

	const P = ( i, j ) => { const th = i / seg * Math.PI, ph = j / seg * Math.PI * 2, n = [ Math.sin( th ) * Math.cos( ph ), Math.cos( th ), Math.sin( th ) * Math.sin( ph ) ]; return [ c[ 0 ] + n[ 0 ] * r, c[ 1 ] + n[ 1 ] * r, c[ 2 ] + n[ 2 ] * r, ...n ]; };
	for ( let i = 0; i < seg; i ++ ) for ( let j = 0; j < seg; j ++ ) arr.push( [ P( i, j ), P( i, j + 1 ), P( i + 1, j + 1 ) ], [ P( i, j ), P( i + 1, j + 1 ), P( i + 1, j ) ] );

}

// height of the painted surface under ( x, z ): the highest triangle the vertical line meets
function topY( x, z ) {

	let best = - 1;
	for ( const t of soup.paint ) {

		const [ a, b, c ] = t;
		const d = ( b[ 2 ] - c[ 2 ] ) * ( a[ 0 ] - c[ 0 ] ) + ( c[ 0 ] - b[ 0 ] ) * ( a[ 2 ] - c[ 2 ] );
		if ( Math.abs( d ) < 1e-12 ) continue;
		const u = ( ( b[ 2 ] - c[ 2 ] ) * ( x - c[ 0 ] ) + ( c[ 0 ] - b[ 0 ] ) * ( z - c[ 2 ] ) ) / d, w = ( ( c[ 2 ] - a[ 2 ] ) * ( x - c[ 0 ] ) + ( a[ 0 ] - c[ 0 ] ) * ( z - c[ 2 ] ) ) / d;
		if ( u < 0 || w < 0 || u + w > 1 ) continue;
		best = Math.max( best, u * a[ 1 ] + w * b[ 1 ] + ( 1 - u - w ) * c[ 1 ] );

	}

	return best;

}

// ---------- 1. junk: a stray part under the car, suspension parts floating in the wheel wells ----------
delete soup.material_0;
remove( 'Volvo850R_black', c => c[ 1 ] < 0.08 );
const AX = [ 0.937, - 1.727 ]; // arch centres of this model (the game moves the shell 8.3 cm to the wheels)
remove( 'Volvo850R_black', c => Math.abs( c[ 0 ] ) > 0.42 && c[ 1 ] < 0.92 && AX.some( z => Math.abs( c[ 2 ] - z ) < 0.42 ) );

// ---------- 2. bumper bands (the black strip at the height of the door mouldings) ----------
const FRONT = c => c[ 2 ] > 1.3, REAR = c => c[ 2 ] < - 2.04;
const BF = [ 0.462, 0.552 ], BR = [ 0.498, 0.606 ];
// along the car first (so every triangle lies wholly on a bumper or wholly off it), then at the band's two edges
split( 'paint', 2, 1.3, c => c[ 1 ] > BF[ 0 ] - 0.2 && c[ 1 ] < BF[ 1 ] + 0.2 && c[ 2 ] > 1.0 );
split( 'paint', 2, - 2.04, c => c[ 1 ] > BR[ 0 ] - 0.2 && c[ 1 ] < BR[ 1 ] + 0.2 && c[ 2 ] < - 1.8 );
for ( const y of BF ) split( 'paint', 1, y, FRONT );
for ( const y of BR ) split( 'paint', 1, y, REAR );
move( 'paint', 'trim', c => ( FRONT( c ) && c[ 1 ] > BF[ 0 ] && c[ 1 ] < BF[ 1 ] ) || ( REAR( c ) && c[ 1 ] > BR[ 0 ] && c[ 1 ] < BR[ 1 ] ) );

// ---------- 3. grille: black slats, chrome frame, diagonal and badge stay ----------
{

	const A = [ - 0.17, 0.575 ], B = [ 0.15, 0.727 ]; // the diagonal, seen from the front (x = the car's left)
	const dist = ( x, y ) => { const ux = B[ 0 ] - A[ 0 ], uy = B[ 1 ] - A[ 1 ], f = Math.max( 0, Math.min( 1, ( ( x - A[ 0 ] ) * ux + ( y - A[ 1 ] ) * uy ) / ( ux * ux + uy * uy ) ) ); return Math.hypot( x - A[ 0 ] - ux * f, y - A[ 1 ] - uy * f ); };
	move( 'Volvo850R_silver', 'Volvo850R_black', c => c[ 2 ] > 1.7 && Math.abs( c[ 0 ] ) < 0.283 && c[ 1 ] > 0.574 && c[ 1 ] < 0.726
		&& dist( c[ 0 ], c[ 1 ] ) > 0.012 && ! ( Math.abs( c[ 0 ] ) < 0.038 && Math.abs( c[ 1 ] - 0.65 ) < 0.038 ) );

}

// ---------- 4. tinted glass behind the B pillar ----------
move( 'Volvo850R_glass', 'glass_tint', c => c[ 2 ] < - 0.72 );

// ---------- 5. yellow fog lamps ----------
const FOG = c => c[ 2 ] > 1.6 && c[ 1 ] < 0.4 && Math.abs( c[ 0 ] ) > 0.55;
move( 'Volvo850R_lights_glass', 'fog', FOG ); move( 'Volvo850R_signal_R', 'fog', FOG );

// ---------- 6. tailgate badge "850 R / T-5R" off (this car is a T-5) ----------
remove( 'Volvo850R_silver', c => c[ 2 ] < - 2.5 && c[ 0 ] < - 0.38 && c[ 1 ] > 0.57 && c[ 1 ] < 0.76 );

// ---------- 7. roof rails ----------
{

	const X = 0.565, Z0 = - 0.3, Z1 = - 2.38, H = 0.052;
	for ( const sx of [ 1, - 1 ] ) {

		const x = sx * X, pts = [];
		const roof = z => topY( X, z ); // the roof is symmetric
		pts.push( [ x, roof( Z0 ) - 0.005, Z0 ], [ x, roof( Z0 - 0.1 ) + H, Z0 - 0.1 ] );
		for ( let z = Z0 - 0.3; z > Z1 + 0.15; z -= 0.3 ) pts.push( [ x, roof( z ) + H, z ] );
		pts.push( [ x, roof( Z1 + 0.1 ) + H, Z1 + 0.1 ], [ x, roof( Z1 ) - 0.005, Z1 ] );
		bar( soup.trim, pts, 0.032, 0.024 );
		// the middle foot
		const zm = ( Z0 + Z1 ) / 2, ym = roof( zm );
		bar( soup.trim, [ [ x, ym + H / 2 - 0.004, zm + 0.07 ], [ x, ym + H / 2 - 0.004, zm - 0.07 ] ], 0.03, H );
		// feet under the two ends
		for ( const [ zf, d ] of [ [ Z0, - 1 ], [ Z1, 1 ] ] ) bar( soup.trim, [ [ x, roof( zf + d * 0.06 ) + 0.012, zf + d * 0.0 ], [ x, roof( zf + d * 0.06 ) + 0.012, zf + d * 0.14 ] ], 0.04, 0.03 );

	}

}

// ---------- 8. tow hitch ----------
{

	const zb = Math.min( ...soup.paint.flatMap( t => t.map( v => v[ 2 ] ) ) ); // rear face of the bumper
	const K = soup.Volvo850R_black;
	tube( K, [ [ 0, 0.3, zb + 0.14 ], [ 0, 0.285, zb + 0.02 ], [ 0, 0.28, zb - 0.045 ], [ 0, 0.3, zb - 0.08 ], [ 0, 0.345, zb - 0.092 ], [ 0, 0.385, zb - 0.092 ] ], 0.017 );
	ball( K, [ 0, 0.405, zb - 0.092 ], 0.025 );

}

// ---------- 9. mud flaps behind the front wheels, dark liners in the four wheel wells ----------
for ( const sx of [ 1, - 1 ] ) { const a = sx * 0.72, b = sx * 0.85; boxAt( soup.Volvo850R_black, Math.min( a, b ), Math.max( a, b ), 0.19, 0.31, AX[ 0 ] - 0.368, AX[ 0 ] - 0.356 ); }
for ( const sx of [ 1, - 1 ] ) for ( const z of AX ) {

	const K = soup.Volvo850R_black, RL = 0.385, cy = 0.32, xi = sx * 0.47, xo = sx * 0.8, n = 12;
	for ( let i = 0; i < n; i ++ ) {

		const a0 = i / n * Math.PI, a1 = ( i + 1 ) / n * Math.PI;
		const p = ( x, a ) => [ x, cy + Math.sin( a ) * RL, z + Math.cos( a ) * RL ];
		quad( K, p( xi, a0 ), p( xo, a0 ), p( xo, a1 ), p( xi, a1 ) );
		K.push( flat( [ xi, cy, z ], p( xi, a0 ), p( xi, a1 ) ) ); // inner wall

	}

	quad( K, [ xi, 0.25, z - 0.33 ], [ xi, 0.25, z + 0.33 ], [ xi, cy, z + 0.33 ], [ xi, cy, z - 0.33 ] );

}

// ---------- 10. the body sits 1 cm lower ----------
const DROP = 0.01;
for ( const m in soup ) for ( const t of soup[ m ] ) for ( const v of t ) v[ 1 ] -= DROP;

// ---------- materials ----------
const mat = name => root.listMaterials().find( m => m.getName() === name );
const M = {};
for ( const m of root.listMaterials() ) M[ m.getName() ] = m;
M.paint.setBaseColorFactor( [ 0.87, 0.87, 0.84, 1 ] ).setRoughnessFactor( 0.28 ); // Volvo's plain white, a touch warm
M.glass_tint = doc.createMaterial( 'glass_tint' ).setBaseColorFactor( [ 0.012, 0.014, 0.017, 0.93 ] ).setAlphaMode( 'BLEND' ).setDoubleSided( true ).setRoughnessFactor( 0.05 ).setMetallicFactor( 0.4 );
M.fog = doc.createMaterial( 'fog' ).setBaseColorFactor( [ 0.9, 0.5, 0, 1 ] ).setEmissiveFactor( [ 0.5, 0.24, 0 ] ).setDoubleSided( true ).setRoughnessFactor( 0.15 ).setMetallicFactor( 0 );

const toPrim = ( tris, material ) => {

	const pos = new Float32Array( tris.length * 9 ), nrm = new Float32Array( tris.length * 9 );
	tris.forEach( ( t, i ) => t.forEach( ( v, k ) => {

		pos.set( v.slice( 0, 3 ), i * 9 + k * 3 );
		const l = Math.hypot( v[ 3 ], v[ 4 ], v[ 5 ] ) || 1;
		nrm.set( [ v[ 3 ] / l, v[ 4 ] / l, v[ 5 ] / l ], i * 9 + k * 3 );

	} ) );
	return doc.createPrimitive().setMaterial( material )
		.setAttribute( 'POSITION', doc.createAccessor().setType( 'VEC3' ).setArray( pos ) )
		.setAttribute( 'NORMAL', doc.createAccessor().setType( 'VEC3' ).setArray( nrm ) );

};

{

	const mesh = doc.createMesh( 'body' );
	for ( const m in soup ) if ( soup[ m ].length ) mesh.addPrimitive( toPrim( soup[ m ], M[ m ] ) );
	body.setMesh( mesh ).setTranslation( [ 0, 0, 0 ] ).setScale( [ 1, 1, 1 ] );

}

// ---------- wheels: 17" with fifteen thin spokes ----------
{

	const R = 0.31, RR = 0.226, HW = 0.108, N = 40, SPOKES = 15, X = 0.74;
	const AXLE = [ 1.02, - 1.644 ];
	// lathe about the x axis: profile of [ x, r ] from the inside to the outside; smooth round, hard along
	const lathe = ( arr, prof, n = N ) => {

		for ( let i = 0; i + 1 < prof.length; i ++ ) {

			const [ x0, r0 ] = prof[ i ], [ x1, r1 ] = prof[ i + 1 ];
			let nx = r0 - r1, nr = x1 - x0; const l = Math.hypot( nx, nr ) || 1; nx /= l; nr /= l;
			for ( let s = 0; s < n; s ++ ) {

				const a0 = s / n * Math.PI * 2, a1 = ( s + 1 ) / n * Math.PI * 2;
				const V = ( x, r, a ) => [ x, Math.cos( a ) * r, Math.sin( a ) * r, nx, Math.cos( a ) * nr, Math.sin( a ) * nr ];
				const a = V( x0, r0, a0 ), b = V( x1, r1, a0 ), c = V( x1, r1, a1 ), d = V( x0, r0, a1 );
				if ( r0 > 1e-6 ) arr.push( [ a, d, c ] ); if ( r1 > 1e-6 ) arr.push( [ a, c, b ] );

			}

		}

	};
	const make = side => {

		const tyre = [], rim = [], dark = [];
		lathe( tyre, [ [ - HW + 0.012, RR ], [ - HW, RR + 0.022 ], [ - HW + 0.004, R - 0.022 ], [ - HW + 0.022, R - 0.004 ], [ - HW + 0.04, R ], [ HW - 0.04, R ], [ HW - 0.022, R - 0.004 ], [ HW - 0.004, R - 0.022 ], [ HW, RR + 0.022 ], [ HW - 0.012, RR ] ] );
		// rim: inner lip, barrel, the outer lip with its flat polished edge
		lathe( rim, [ [ - HW + 0.008, RR + 0.006 ], [ - HW + 0.014, RR - 0.012 ], [ - 0.02, RR - 0.03 ], [ HW - 0.03, RR - 0.024 ], [ HW - 0.022, RR - 0.012 ], [ HW - 0.006, RR - 0.008 ], [ HW - 0.004, RR + 0.006 ], [ HW - 0.014, RR + 0.008 ] ] );
		// centre: hub face with the cap, slightly dished in
		const xh = HW - 0.034;
		lathe( rim, [ [ xh - 0.03, 0.07 ], [ xh, 0.066 ], [ xh + 0.003, 0.034 ], [ xh + 0.008, 0.03 ], [ xh + 0.009, 0 ] ], 30 );
		// five bolt holes
		for ( let k = 0; k < 5; k ++ ) { const a = k / 5 * Math.PI * 2 + 0.3, cy = Math.cos( a ) * 0.05, cz = Math.sin( a ) * 0.05, q = 0.007; quad( dark, [ xh + 0.004, cy - q, cz - q ], [ xh + 0.004, cy + q, cz - q ], [ xh + 0.004, cy + q, cz + q ], [ xh + 0.004, cy - q, cz + q ] ); }
		// spokes: thin, straight, from the hub out to the lip, a little deeper than wide
		for ( let k = 0; k < SPOKES; k ++ ) {

			const a = k / SPOKES * Math.PI * 2, c = Math.cos( a ), s = Math.sin( a );
			const P = ( x, r, w ) => [ x, c * r - s * w, s * r + c * w ];
			const r0 = 0.06, r1 = RR - 0.011, w0 = 0.0085, w1 = 0.0075, x0 = xh + 0.001, x1 = HW - 0.02, d0 = 0.03, d1 = 0.02;
			const A = [ P( x0, r0, - w0 ), P( x0, r0, w0 ), P( x1, r1, w1 ), P( x1, r1, - w1 ) ]; // face
			const B = [ P( x0 - d0, r0, - w0 * 0.5 ), P( x0 - d0, r0, w0 * 0.5 ), P( x1 - d1, r1, w1 * 0.5 ), P( x1 - d1, r1, - w1 * 0.5 ) ]; // back, narrower
			quad( rim, A[ 0 ], A[ 1 ], A[ 2 ], A[ 3 ] );
			quad( rim, A[ 1 ], B[ 1 ], B[ 2 ], A[ 2 ] ); quad( rim, B[ 0 ], A[ 0 ], A[ 3 ], B[ 3 ] );
			quad( rim, B[ 1 ], B[ 0 ], B[ 3 ], B[ 2 ] );

		}

		// the wheel is built facing +x; the right-hand wheels are mirrored
		const place = ( tris, z ) => tris.map( t => { const q = t.map( v => [ v[ 0 ] * side + side * X, v[ 1 ] + R, v[ 2 ] + z, v[ 3 ] * side, v[ 4 ], v[ 5 ] ] ); return side < 0 ? [ q[ 0 ], q[ 2 ], q[ 1 ] ] : q; } );
		return z => ( { tyre: place( tyre, z ), rim: place( rim, z ), dark: place( dark, z ) } );

	};
	[ [ 1, AXLE[ 0 ] ], [ - 1, AXLE[ 0 ] ], [ 1, AXLE[ 1 ] ], [ - 1, AXLE[ 1 ] ] ].forEach( ( [ side, z ], i ) => {

		const w = make( side )( z ), mesh = doc.createMesh( 'wheel' );
		mesh.addPrimitive( toPrim( w.rim, M.Volvo850R_silver ) ).addPrimitive( toPrim( w.tyre, M.Volvo850R_tire ) ).addPrimitive( toPrim( w.dark, M.Volvo850R_black ) );
		node( 'wheel_' + i ).setMesh( mesh ).setTranslation( [ 0, 0, 0 ] ).setScale( [ 1, 1, 1 ] );

	} );

}

// measurements car.js needs (body frame of the model, before the game's 8.3 cm shell shift)
const sideX = ( y, z ) => Math.max( ...soup.paint.filter( t => { const c = cen( t ); return Math.abs( c[ 1 ] - y ) < 0.05 && Math.abs( c[ 2 ] - z ) < 0.08 && c[ 0 ] > 0.5; } ).flatMap( t => t.map( v => v[ 0 ] ) ) );
const faceZ = ( y, front ) => { const zs = soup.paint.filter( t => { const c = cen( t ); return Math.abs( c[ 1 ] - y ) < 0.04 && Math.abs( c[ 0 ] ) < 0.2 && ( front ? c[ 2 ] > 1.5 : c[ 2 ] < - 2.3 ); } ).flatMap( t => t.map( v => v[ 2 ] ) ); return front ? Math.max( ...zs ) : Math.min( ...zs ); };
console.log( 'fender x at the sticker', sideX( 0.37, 0.42 ).toFixed( 3 ), '| front face z at plate', faceZ( 0.4, true ).toFixed( 3 ), '| tailgate z at y 0.8', faceZ( 0.8, false ).toFixed( 3 ), 'at 0.73', faceZ( 0.73, false ).toFixed( 3 ) );

await doc.transform( prune(), weld(), meshopt( { encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12 } ) );
await io.write( OUT, doc );
console.log( 'wrote', OUT, Object.entries( soup ).map( ( [ k, v ] ) => k + ':' + v.length ).join( ' ' ) );
