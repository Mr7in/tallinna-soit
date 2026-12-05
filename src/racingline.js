import * as THREE from 'three';

// The racing line as rubber laid into the asphalt (Martin, 5 Dec 2026: darker where the cars really run, a real look, not raw
// blotches). One soft strip along the line the fast cars take: two tyre bands that fade to nothing at the edges, streaked
// along the direction of travel, heavy in the braking zones and through the corners, faint on the straights.
// Points: [ x, z, y, a ] every 2 m or so (a 0..1: how much rubber). Used by src/raceway.js and src/tabasalu.js.

let MAT = null;
export function rubberMat() {

	if ( MAT ) return MAT;
	const W = 128, H = 1024, c = document.createElement( 'canvas' ); c.width = W; c.height = H;
	const x = c.getContext( '2d' ), im = x.createImageData( W, H ), d = im.data;
	// along the strip: long streaks (each column keeps a slowly wandering strength), a little grain
	const col = new Float32Array( W );
	let s = 7; const rnd = () => ( s = ( s * 16807 ) % 2147483647 ) / 2147483647;
	for ( let i = 0; i < W; i ++ ) col[ i ] = 0.75 + rnd() * 0.25;
	const wave = []; for ( let k = 0; k < 6; k ++ ) wave.push( [ 1 + Math.floor( rnd() * 5 ), rnd() * 6.28, rnd() * 6.28 ] );
	for ( let j = 0; j < H; j ++ ) for ( let i = 0; i < W; i ++ ) {

		const u = ( i + 0.5 ) / W;
		// two tyre tracks and the lighter crown between them; nothing at the edges
		const band = Math.exp( - ( ( u - 0.31 ) ** 2 ) / 0.018 ) + Math.exp( - ( ( u - 0.69 ) ** 2 ) / 0.018 ) + 0.55 * Math.exp( - ( ( u - 0.5 ) ** 2 ) / 0.05 );
		const edge = Math.min( 1, u / 0.16, ( 1 - u ) / 0.16 );
		let st = col[ i ];
		for ( const [ f, p, q ] of wave ) st += 0.035 * Math.sin( j / H * 6.2832 * f + p + i * 0.21 + q ); // tiles along the strip
		const a = Math.max( 0, Math.min( 1, band * 0.62 * edge * edge * ( 3 - 2 * edge ) * st * ( 0.9 + rnd() * 0.2 ) ) );
		const k = ( j * W + i ) * 4; d[ k ] = d[ k + 1 ] = d[ k + 2 ] = 255; d[ k + 3 ] = a * 255;

	}

	x.putImageData( im, 0, 0 );
	const t = new THREE.CanvasTexture( c ); t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true;
	return MAT = new THREE.MeshBasicMaterial( { map: t, color: 0x0c0c0d, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 3, polygonOffsetUnits: - 10 } );

}

// a strip `width` metres wide along the points; `lift` above their y; yAt( x, z ) when the surface is not the points' own
export function rubberStrip( P, width = 3.4, lift = 0.014, yAt = null, strength = 0.46 ) {

	const n = P.length; if ( n < 2 ) return null;
	const pos = [], uv = [], col = [], idx = []; let v = 0;
	for ( let i = 0; i < n; i ++ ) {

		const a = P[ Math.max( 0, i - 1 ) ], b = P[ Math.min( n - 1, i + 1 ) ], p = P[ i ];
		let dx = b[ 0 ] - a[ 0 ], dz = b[ 1 ] - a[ 1 ]; const l = Math.hypot( dx, dz ) || 1; dx /= l; dz /= l;
		if ( i ) v += Math.hypot( p[ 0 ] - P[ i - 1 ][ 0 ], p[ 1 ] - P[ i - 1 ][ 1 ] );
		for ( const sd of [ - 1, 1 ] ) {

			const x = p[ 0 ] - dz * sd * width / 2, z = p[ 1 ] + dx * sd * width / 2;
			pos.push( x, ( yAt ? yAt( x, z ) : p[ 2 ] ) + lift, z ); uv.push( sd < 0 ? 0 : 1, v / 26 ); col.push( 1, 1, 1, Math.min( 0.85, p[ 3 ] ) * strength );

		}

		if ( i ) { const k = i * 2; idx.push( k - 2, k - 1, k, k, k - 1, k + 1 ); }

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
	g.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 4 ) ); g.setIndex( idx );
	const m = new THREE.Mesh( g, rubberMat() ); m.renderOrder = 6; m.frustumCulled = false; return m;

}

// The line itself for a closed lap whose centre line and half width are known (the kart track): the centre line smoothed until
// it cuts every corner, held `margin` inside the edges, and how hard it is worked: braking before a corner, load through it.
export function planLine( C, half, margin = 1.25 ) { // C: [ [ x, z ], ... ] closed, evenly spaced

	const n = C.length, step = Math.hypot( C[ 1 ][ 0 ] - C[ 0 ][ 0 ], C[ 1 ][ 1 ] - C[ 0 ][ 1 ] ) || 1, W = i => C[ ( i % n + n ) % n ];
	const R = Math.max( 2, Math.round( 16 / step ) ), sig = R / 2;
	let L = C.map( ( _, i ) => { let x = 0, z = 0, w = 0; for ( let q = - R * 2; q <= R * 2; q ++ ) { const g = Math.exp( - q * q / ( 2 * sig * sig ) ), p = W( i + q ); x += p[ 0 ] * g; z += p[ 1 ] * g; w += g; } return [ x / w, z / w ]; } );
	// back inside the track: at most half - margin from the centre line
	L = L.map( ( p, i ) => { const c = C[ i ], d = Math.hypot( p[ 0 ] - c[ 0 ], p[ 1 ] - c[ 1 ] ), m = half - margin; return d > m ? [ c[ 0 ] + ( p[ 0 ] - c[ 0 ] ) * m / d, c[ 1 ] + ( p[ 1 ] - c[ 1 ] ) * m / d ] : p; } );
	for ( let it = 0; it < 3; it ++ ) L = L.map( ( _, i ) => { const a = L[ ( i - 1 + n ) % n ], b = L[ i ], c = L[ ( i + 1 ) % n ]; return [ ( a[ 0 ] + 2 * b[ 0 ] + c[ 0 ] ) / 4, ( a[ 1 ] + 2 * b[ 1 ] + c[ 1 ] ) / 4 ]; } );
	const hd = L.map( ( _, i ) => { const a = L[ ( i - 2 + n ) % n ], b = L[ ( i + 2 ) % n ]; return Math.atan2( b[ 1 ] - a[ 1 ], b[ 0 ] - a[ 0 ] ); } );
	const wrap = a => ( ( a + Math.PI ) % ( 2 * Math.PI ) + 2 * Math.PI ) % ( 2 * Math.PI ) - Math.PI;
	const K = Math.max( 1, Math.round( 6 / step ) ), curv = L.map( ( _, i ) => Math.abs( wrap( hd[ ( i + K ) % n ] - hd[ ( i - K + n ) % n ] ) ) / ( 2 * K * step ) ); // 1 / m
	return L.map( ( p, i ) => {

		let c = 0, br = 0;
		for ( let q = - 3; q <= 3; q ++ ) c = Math.max( c, curv[ ( i + q + n ) % n ] );
		for ( let q = 1; q * step <= 45; q ++ ) br = Math.max( br, curv[ ( i + q ) % n ] * ( 1 - q * step / 45 ) ); // the corner ahead: braking
		return [ p[ 0 ], p[ 1 ], 0, Math.min( 1, 0.3 + Math.min( 1, c / 0.03 ) * 0.7 + Math.min( 1, br / 0.03 ) * 0.5 ) ];

	} );

}
