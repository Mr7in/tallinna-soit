// One tile of the map sweep, run inside the game page (scripts/sweep/sweep.py). Teleports to the tile, waits until the
// street chunks round it are built, then rolls every car road in the tile's chunks on the game's own ground hooks:
//   step    the driving surface breaks (second difference over 0.5 m over 8 cm): a kerb-like edge across the lane
//   crest   the road bends over so sharply that a car leaves the ground below ~130 km/h (value = launch speed km/h)
//   dip     the road bends up so sharply that the suspension bottoms out (value = curvature 1/m)
//   hole    on a deck: the surface is missing or more than 0.6 m off the deck's own height
//   water   the ground under a car road is water (you drown driving on the street)
//   grass   the surface under the centre of a car road is lawn (slippery green patch on the street)
//   tilt    the carriageway leans across more than 8 % (outer lanes run up a bank)
//   solid   something solid stands on the centre line at bumper height (building, wall, pier, parapet)
//   narrow  the same within the outer lanes (the carriageway runs into a wall at its edge)
//   seam    a step exactly on a street chunk's edge (250 m grid): two chunks do not agree on the height
//   low     less than 3.2 m of headroom over a ground street
//   load    a chunk of the tile never finished building
// and drops the car at a few road points with the real physics for 2.5 s (fell, flip, stuck, launch).
async ( [ x0, z0, size, drops, seed, tx, tz ] ) => {

	const g = window.__game, W = g.world, R = g.roads, v = g.vehicle, V3 = g.camera.position.constructor;
	const sleep = ms => new Promise( r => setTimeout( r, ms ) );
	const cx = x0 + size / 2, cz = z0 + size / 2;
	const t0 = performance.now();
	g.freeze = false; g.loadBudget = 400;
	R.radius = Math.max( R.radius, 3 ); // the street chunks round the tile must be there too: a road leaving the tile reads them
	g.teleport( ( tx ?? cx ) + 542000, 6589000 - ( tz ?? cz ) ); // a street chunk of the tile: the tile's middle can be sea or outside the play area
	const mine = c => { const x = c.e0 - 542000 + 125, z = 6589000 - c.n0 - 125; return x >= x0 && x < x0 + size && z >= z0 && z < z0 + size; };
	const px0 = tx ?? cx, pz0 = tz ?? cz; // the street chunks within 500 m of where the car went are loaded and shaped
	const want = () => [ ...R.chunks.values() ].filter( c => c.e0 !== undefined && Math.abs( c.e0 + 125 - 542000 - px0 ) < 760 && Math.abs( 6589000 - c.n0 - 125 - pz0 ) < 760 );
	await sleep( 600 );
	// outside the play area the game refuses the trip: nothing to drive there
	if ( ! g.spawning && Math.hypot( v.pos.x - px0, v.pos.z - pz0 ) > 400 ) return { tile: [ x0, z0 ], loadMs: 0, ways: 0, metres: 0, issues: [], outside: true, ms: Math.round( performance.now() - t0 ) };
	let k = 0;
	for ( ; k < 300; k ++ ) { const c = want(); if ( ! g.spawning && c.length && c.every( c => c.group && c.shaped ) ) break; await sleep( 200 ); }
	await sleep( 1500 );
	g.freeze = true;
	const loadMs = performance.now() - t0;
	const out = { tile: [ x0, z0 ], loadMs: Math.round( loadMs ), ways: 0, metres: 0, issues: [] };
	const chunks = want().filter( mine );
	for ( const c of want() ) if ( mine( c ) && ! ( c.group && c.shaped ) ) out.issues.push( [ 'load', Math.round( c.e0 - 542000 + 125 ), Math.round( 6589000 - c.n0 - 125 ), 0, 0, 0 ] );
	const inTile = ( px, pz ) => px >= x0 && px < x0 + size && pz >= z0 && pz < z0 + size;
	const put = ( type, px, pz, val, way, kind ) => out.issues.push( [ type, + px.toFixed( 1 ), + pz.toFixed( 1 ), + ( + val ).toFixed( 3 ), way || 0, kind || 0 ] );
	const p = new V3(), n = new V3();
	const seen = new Set();

	// clash (robot 1, 10 Dec 2026: a map building's corner stood 2 m up through the Pärnu mnt viaduct's outer lane): any drawn
	// mesh but the streets' own between 0.3 and 2.6 m over the lane. Rays straight down through the meshes as drawn, so it
	// finds what the collision does not know (photo blocks, hand-built places, scenery). Tagged by the scene branch it hit.
	const THREE_ = await import( '/node_modules/three/build/three.module.js' );
	const RC = new THREE_.Raycaster(), DOWN = new THREE_.Vector3( 0, - 1, 0 ), O = new THREE_.Vector3();
	const tops = new Map();
	for ( const k of Object.keys( g ) ) { const o = g[ k ]; if ( o && o.group && o.group.isObject3D ) tops.set( o.group, k ); }
	const skip = new Set( [ R.group, g.car, g.car && g.car.parent !== g.scene ? null : null ].filter( Boolean ) );
	const roots = g.scene.children.filter( o => o.visible && ! skip.has( o ) && ! o.isLight && ! o.isCamera );
	const tagOf = o => { let t = o, last = o; while ( t && t.parent && t.parent !== g.scene ) { if ( tops.has( t ) ) return tops.get( t ); last = t; t = t.parent; } return tops.get( t ) || ( t && t.name ) || 'scene'; };
	// the drawn meshes round the tile in an 8 m grid by their bounds (one ray tests only its cell's meshes)
	const GRID = new Map(), BB = new THREE_.Box3();
	const meshes = [];
	for ( const r of roots ) r.traverseVisible( o => { if ( o.isMesh && o.geometry && ! o.isSprite ) meshes.push( o ); } );
	for ( const m of meshes ) {

		// instanced meshes (trees, street furniture: prop-check.mjs counts those on the carriageway) are left out
		if ( m.isInstancedMesh ) continue;
		if ( ! m.geometry.boundingBox ) m.geometry.computeBoundingBox(); BB.copy( m.geometry.boundingBox ).applyMatrix4( m.matrixWorld );
		if ( BB.max.x < x0 - 20 || BB.min.x > x0 + size + 20 || BB.max.z < z0 - 20 || BB.min.z > z0 + size + 20 ) continue;
		const i0 = Math.floor( Math.max( BB.min.x, x0 - 20 ) / 8 ), i1 = Math.floor( Math.min( BB.max.x, x0 + size + 20 ) / 8 );
		const j0 = Math.floor( Math.max( BB.min.z, z0 - 20 ) / 8 ), j1 = Math.floor( Math.min( BB.max.z, z0 + size + 20 ) / 8 );
		// a bounds tree for every mesh a ray may meet (three-mesh-bvh is on the prototype: main.js), or each ray walks every triangle
		if ( ! m.geometry.boundsTree && m.geometry.computeBoundsTree && m.geometry.attributes.position && m.geometry.attributes.position.count > 60 ) { try { m.geometry.computeBoundsTree(); } catch ( e ) {} }
		for ( let i = i0; i <= i1; i ++ ) for ( let j = j0; j <= j1; j ++ ) { const k = i * 100003 + j; let L = GRID.get( k ); if ( ! L ) GRID.set( k, L = [] ); L.push( m ); }

	}

	const clash = ( qx, qz, qy, way, kind ) => {

		const tc = performance.now();
		O.set( qx, qy + 2.6, qz ); RC.set( O, DOWN ); RC.far = 2.3;
		const L = GRID.get( Math.floor( qx / 8 ) * 100003 + Math.floor( qz / 8 ) );
		if ( ! L ) return;
		// the ground's own mesh where its mask cuts it away (streets, cuttings, tunnel mouths) is not drawn: the shader discards it
		const masked = h => {

			const u = h.object.material && h.object.material.userData; if ( ! u || ! u.mask || ! u.mo ) return false;
			const img = u.mask.value && u.mask.value.image; if ( ! img || ! img.data || img.width < 2 ) return false;
			const N = img.width, a = Math.floor( ( h.point.x - u.mo.value.x ) / 250 * N ), b = Math.floor( ( u.mo.value.y - h.point.z ) / 250 * N );
			return a >= 0 && b >= 0 && a < N && b < N && img.data[ ( b * N + a ) * 4 ] > 127;

		};
		const h = RC.intersectObjects( L, false ).find( h => h.object.visible && ! h.object.isSprite && ! ( h.object.isInstancedMesh && h.object.userData && h.object.userData.tree ) && ! masked( h ) );
		out.clashMs = ( out.clashMs || 0 ) + performance.now() - tc; out.clashN = ( out.clashN || 0 ) + 1;
		if ( ! h ) return;
		const key = 'c' + way + '_' + Math.round( qx / 4 ) + '_' + Math.round( qz / 4 );
		if ( seen.has( key ) ) return; seen.add( key );
		const hy = qy + 2.6 - h.distance - qy, tag = tagOf( h.object );
		let mat = '';
		if ( tag === 'roads' ) { for ( const k in R.mats ) if ( R.mats[ k ] === h.object.material ) mat = k; if ( hy < 0.5 ) return; } // the streets' own kerbs and footways are low
		if ( h.object.userData && h.object.userData.prop !== undefined ) mat = 'prop' + h.object.userData.prop;
		put( 'clash', qx, qz, hy, way, kind ); out.issues[ out.issues.length - 1 ].push( tag + ( mat ? ':' + mat : '' ) + ( h.object.name ? '/' + h.object.name : '' ) );

	};

	for ( const c of chunks ) for ( const w of c.data.w || [] ) {

		const kind = w[ 0 ], deck = w[ 4 ] === 1 || w[ 4 ] === 2, way = w[ 12 ] || 0; // decks and tunnels: the way's own heights say which level
		if ( kind > 3 || ( deck && w[ 10 ] ) ) continue;
		const f = w[ 7 ], ys = w[ 9 ], hw = w[ 1 ] / 2;
		if ( ! f || f.length < 4 ) continue;
		out.ways ++;
		// samples every 0.5 m along the centre line
		const S = [];
		for ( let q = 0; q + 3 < f.length; q += 2 ) {

			const ax = f[ q ], az = f[ q + 1 ], bx = f[ q + 2 ], bz = f[ q + 3 ], L = Math.hypot( bx - ax, bz - az ); if ( L < 0.01 ) continue;
			const ya = deck && ys ? ys[ q / 2 ] : null, yb = deck && ys ? ys[ q / 2 + 1 ] : null;
			const m = Math.max( 1, Math.ceil( L / 0.5 ) );
			for ( let s = q ? 1 : 0; s <= m; s ++ ) S.push( [ ax + ( bx - ax ) * s / m, az + ( bz - az ) * s / m, ( bz - az ) / L, - ( bx - ax ) / L, ya === null ? null : ya + ( yb - ya ) * s / m ] );

		}

		let yPrev = null;
		const Y = new Array( S.length );
		for ( let i = 0; i < S.length; i ++ ) {

			const [ px, pz, , , yd ] = S[ i ];
			const H = W.height( px, pz );
			const ref = yd !== null ? yd + 0.5 : yPrev !== null ? Math.min( yPrev + 1, H + 2 ) : H + 1; // a ground street never picks up the deck over it
			let y = W.ground( px, pz, w[ 4 ] === 2 && yd !== null ? yd + 1 : ref );
			if ( yd !== null && ( ! ( y === y ) || Math.abs( y - yd ) > ( w[ 4 ] === 2 ? 2 : 0.6 ) ) ) { const key = 'h' + way + '_' + Math.round( px / 6 ) + '_' + Math.round( pz / 6 ); if ( inTile( px, pz ) && ! seen.has( key ) ) { seen.add( key ); put( 'hole', px, pz, y === y ? y - yd : - 99, way, kind ); } }
			Y[ i ] = y; yPrev = y === y ? y : null;

		}

		for ( let i = 0; i < S.length; i ++ ) {

			const [ px, pz, nx, nz, yd ] = S[ i ];
			if ( ! inTile( px, pz ) ) continue;
			out.metres += 0.5;
			const y = Y[ i ];
			if ( ! ( y === y ) ) continue;
			// discontinuity
			if ( i >= 2 && Y[ i - 1 ] === Y[ i - 1 ] && Y[ i - 2 ] === Y[ i - 2 ] ) {

				const d2 = y - 2 * Y[ i - 1 ] + Y[ i - 2 ];
				if ( Math.abs( d2 ) > 0.08 ) put( Math.min( Math.abs( px / 250 - Math.round( px / 250 ) ), Math.abs( pz / 250 - Math.round( pz / 250 ) ) ) * 250 < 1.2 ? 'seam' : 'step', px, pz, d2, way, kind );

			}

			// vertical curvature over 12 m (6 m each side) on the bigger roads
			if ( kind <= 2 && i >= 12 && i + 12 < S.length && i % 2 === 0 && Y[ i - 12 ] === Y[ i - 12 ] && Y[ i + 12 ] === Y[ i + 12 ] ) {

				const kap = ( Y[ i + 12 ] - 2 * y + Y[ i - 12 ] ) / 36;
				const launch = kap < 0 ? 3.6 * Math.sqrt( 9.81 / - kap ) : 999;
				if ( launch < ( kind === 1 ? 140 : 105 ) ) put( 'crest', px, pz, launch, way, kind ); // a car leaves the road below this speed
				else if ( kap > 0.03 ) put( 'dip', px, pz, kap, way, kind );

			}

			if ( i % 4 ) continue; // the rest every 2 m
			if ( yd === null ) {

				if ( R.waterLevel( px, pz ) !== null && ! R.driveY( px, pz, y + 1 ) ) put( 'water', px, pz, 0, way, kind );
				else if ( W.surface( px, pz ) % 7 === 0 ) put( 'grass', px, pz, 0, way, kind );
				const top = R.ceiling( px, pz, y + 0.5 ) - y;
				if ( top < 3.2 ) put( 'low', px, pz, top, way, kind );
				if ( hw > 3 && i % 8 === 0 ) {

					const e = hw - 1, yl = W.ground( px + nx * e, pz + nz * e, y + 1 ), yr = W.ground( px - nx * e, pz - nz * e, y + 1 );
					const slope = Math.abs( yl - yr ) / ( 2 * e );
					if ( slope > 0.08 ) put( 'tilt', px, pz, slope, way, kind );

				}

			}

			// drawn things in the lanes (every 4 m: centre and 0.6 m inside both edges)
			if ( i % 8 === 0 && kind <= 3 ) for ( const e of hw > 1.5 ? [ 0, hw - 0.6, - ( hw - 0.6 ) ] : [ 0 ] ) {

				const qx = px + nx * e, qz = pz + nz * e, qy = yd !== null ? yd : W.ground( qx, qz, y + 1 );
				if ( qy === qy && Math.abs( qy - y ) < 1.2 ) clash( qx, qz, qy, way, kind );

			}

			// solid things in the lanes
			const lat = hw > 2.2 ? [ 0, hw - 1.2, - ( hw - 1.2 ) ] : [ 0 ];
			for ( const e of lat ) {

				const qx = px + nx * e, qz = pz + nz * e;
				const qy = W.ground( qx, qz, y + 1 );
				if ( ! ( qy === qy ) || Math.abs( qy - y ) > 1.2 ) continue;
				p.set( qx, qy + 0.62, qz );
				const hit = W.closest( p, 0.55 );
				const bar = R.barrier( p, n );
				if ( hit || bar > 0.05 ) { const key = 's' + way + '_' + Math.round( qx / 4 ) + '_' + Math.round( qz / 4 ); if ( ! seen.has( key ) ) { seen.add( key ); put( e === 0 ? 'solid' : 'narrow', qx, qz, hit ? hit.distance : - bar, way, kind ); } }

			}

		}

	}

	// physics drops on random road points of the tile
	let rnd = seed >>> 0 || 1; const rand = () => ( rnd = ( rnd * 1664525 + 1013904223 ) >>> 0 ) / 4294967296;
	const cand = [];
	for ( const c of chunks ) for ( const w of c.data.w || [] ) if ( w[ 0 ] <= 2 && w[ 4 ] === 0 && w[ 7 ] && w[ 7 ].length >= 4 ) cand.push( w );
	const DT = 1 / 120;
	if ( v.sim && cand.length ) for ( let d = 0; d < drops; d ++ ) {

		const w = cand[ Math.floor( rand() * cand.length ) ], f = w[ 7 ], q = 2 * Math.floor( rand() * ( f.length / 2 - 1 ) );
		const ax = f[ q ], az = f[ q + 1 ], bx = f[ q + 2 ], bz = f[ q + 3 ], t = rand(), px = ax + ( bx - ax ) * t, pz = az + ( bz - az ) * t;
		if ( ! inTile( px, pz ) ) continue;
		const dir = rand() < 0.5 ? 1 : - 1, yaw = Math.atan2( ( bx - ax ) * dir, ( bz - az ) * dir );
		v.place( px, pz, yaw ); if ( v.sim.reset ) v.sim.reset();
		const sx = v.pos.x, sz = v.pos.z;
		let air = 0, fell = 0, flip = 0, maxUp = 0;
		const up = new V3();
		for ( let s = 0; s < 300; s ++ ) {

			const inp = { throttle: s > 30 ? 0.55 : 0, brake: 0, steer: 0, handbrake: false, analog: true };
			v.update( DT, inp );
			const gy = W.ground( v.pos.x, v.pos.z, v.pos.y + 1 );
			if ( v.pos.y < gy - 1.5 ) fell = 1;
			if ( v.wheels && ! v.wheels.some( w => w.contact ) && s > 30 ) air += DT;
			up.set( 0, 1, 0 ).applyQuaternion( v.quat ); if ( up.y < 0.4 ) flip = 1;
			if ( v.vel.y > maxUp ) maxUp = v.vel.y;

		}

		const moved = Math.hypot( v.pos.x - sx, v.pos.z - sz );
		if ( fell ) put( 'fell', px, pz, v.pos.y - W.ground( v.pos.x, v.pos.z, v.pos.y + 1 ), w[ 12 ], w[ 0 ] );
		else if ( flip ) put( 'flip', px, pz, 0, w[ 12 ], w[ 0 ] );
		else if ( moved < 1.2 ) put( 'stuck', px, pz, moved, w[ 12 ], w[ 0 ] );
		else if ( air > 0.35 ) put( 'launch', px, pz, air, w[ 12 ], w[ 0 ] );
		out.drops = ( out.drops || 0 ) + 1;

	}

	out.ms = Math.round( performance.now() - t0 );
	return out;

}
