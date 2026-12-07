// Extra world data (run after prepare-city):
//   - photo facades: the list of chunks packed into R2 (facade-packs.json)
//   - OpenStreetMap roads, crossings, lamps, traffic lights, bus stops, cameras -> public/city/o_X_Y.json
// Credits: textured buildings Maa- ja Ruumiamet; roads and street furniture © OpenStreetMap contributors (ODbL)
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { toLest } from '../src/lest.js';
import { makePassageBoxes } from '../src/passages.js';

const OUT = 'public/city';
const GRID_E = 40500, GRID_N = 5993000, CHUNK = 250;
const OE = 542000, ON = 6589000;
const E0 = 526000, E1 = 562000, N0 = 6570000, N1 = 6606000; // the terrain frame of prepare-city
// the play area (scripts/area.json): streets are written for the chunks inside it and up to KEEP metres outside
const AREA = JSON.parse( readFileSync( new URL( './area.json', import.meta.url ), 'utf8' ) ), KEEP = 600;
function inArea( E, N ) {

	let inside = false, d2 = 1e18;
	for ( let i = 0, j = AREA.length - 1; i < AREA.length; j = i ++ ) {

		const ax = AREA[ i ][ 0 ], ay = AREA[ i ][ 1 ], bx = AREA[ j ][ 0 ], by = AREA[ j ][ 1 ];
		if ( ( ay > N ) !== ( by > N ) && E < ( bx - ax ) * ( N - ay ) / ( by - ay ) + ax ) inside = ! inside;
		const dx = bx - ax, dy = by - ay, t = Math.max( 0, Math.min( 1, ( ( E - ax ) * dx + ( N - ay ) * dy ) / ( dx * dx + dy * dy ) ) );
		d2 = Math.min( d2, ( E - ax - dx * t ) ** 2 + ( N - ay - dy * t ) ** 2 );

	}

	return inside || d2 < KEEP * KEEP;

}
const chunkInArea = key => { const [ cx, cy ] = key.split( '_' ).map( Number ); return inArea( 40500 + ( cx + 0.5 ) * 250, 5993000 + ( cy + 0.5 ) * 250 ); };
if ( existsSync( OUT + '/extra.json' ) && ! process.env.FORCE_CITY ) { console.log( 'extra data already prepared' ); process.exit( 0 ); }
const CACHE = process.env.CITY_CACHE;
const extra = { facadeChunks: [], osmChunks: [], roadVersion: 3 };

const chunkOfEN = ( E, N ) => [ Math.floor( ( E - GRID_E ) / CHUNK ), Math.floor( ( N - GRID_N ) / CHUNK ) ];

// =============== textured buildings: crawl the I3S node pages once, keep the textured leaves ===============
console.log( 'facades…' );
const oldExtra = ( () => { try { return JSON.parse( readFileSync( OUT + '/extra.json', 'utf8' ) ); } catch { return null; } } )();
// The photo facades are packed once into the R2 bucket (scripts/facade-pack.py, facades/v1/<chunk>.bin); the list of
// packed chunks is in facade-packs.json. Without that file the old per-building index is crawled as before.
const packed = ( () => { try { return JSON.parse( readFileSync( new URL( './facade-packs.json', import.meta.url ), 'utf8' ) ); } catch { return null; } } )();
if ( packed ) { extra.facadeChunks = packed; console.log( 'facade packs (R2)', packed.length ); }
else if ( process.env.SKIP_FACADES && oldExtra ) { extra.facadeChunks = oldExtra.facadeChunks; console.log( 'facades reused', extra.facadeChunks.length ); }
else try {

	const U = 'https://tiles.arcgis.com/tiles/ZYGCYltwz5ExeoGm/arcgis/rest/services/hooned_lod2_tallinn_slpk/SceneServer/layers/0';
	const leaves = [];
	let next = 0, end = false, pages = 0;
	const page = async p => {

		for ( let a = 0; a < 4; a ++ ) {

			try {

				const r = await fetch( `${U}/nodepages/${p}?f=json` );
				if ( r.status === 404 || r.status === 400 ) return null;
				if ( r.ok ) { const j = await r.json(); return j.nodes && j.nodes.length ? j.nodes : null; }

			} catch ( e ) { /* retry */ }
			await new Promise( r => setTimeout( r, 500 * ( a + 1 ) ) );

		}

		return undefined;

	};

	await Promise.all( Array.from( { length: 16 }, async () => {

		while ( ! end ) {

			const p = next ++;
			const ns = await page( p );
			if ( ns === null ) { end = true; break; }
			if ( ! ns ) continue;
			pages ++;
			for ( const n of ns ) {

				if ( n.children && n.children.length ) continue;
				const m = n.mesh;
				if ( ! m || m.material.definition !== 2 || m.geometry.definition !== 1 ) continue;
				leaves.push( [ m.geometry.resource, n.obb.center[ 0 ], n.obb.center[ 1 ], n.obb.center[ 2 ], Math.hypot( ...n.obb.halfSize ), m.material.texelCountHint || 0, m.geometry.vertexCount ] );

			}

		}

	} ) );
	const by = new Map();
	for ( const l of leaves ) {

		const key = chunkOfEN( l[ 1 ], l[ 2 ] ).join( '_' );
		if ( ! by.has( key ) ) by.set( key, [] );
		by.get( key ).push( l[ 0 ], l[ 1 ] - OE, - ( l[ 2 ] - ON ), l[ 3 ], l[ 4 ], l[ 5 ], l[ 6 ] );

	}

	for ( const [ key, a ] of by ) {

		writeFileSync( `${OUT}/f_${key}.bin`, Buffer.from( new Float32Array( a ).buffer ) );
		extra.facadeChunks.push( key.split( '_' ).map( Number ) );

	}

	console.log( 'facade pages', pages, 'leaves', leaves.length, 'chunks', by.size );

} catch ( e ) { console.log( 'facades skipped:', String( e ) ); }

// =============== OpenStreetMap ===============
console.log( 'osm…' );
try {

	let gz;
	const local = CACHE && CACHE + '/Tallinn.osm.gz';
	if ( local && existsSync( local ) ) gz = readFileSync( local );
	else {

		for ( let a = 0; a < 3 && ! gz; a ++ ) {

			try {

				const r = await fetch( 'https://download.bbbike.org/osm/bbbike/Tallinn/Tallinn.osm.gz', { headers: { 'User-Agent': 'tallinna-soit-build/1.0' } } );
				if ( r.ok ) gz = Buffer.from( await r.arrayBuffer() );

			} catch ( e ) { console.log( 'osm fetch failed', String( e ) ); }

		}

	}

	if ( ! gz ) throw new Error( 'no osm download' );
	const xml = gunzipSync( gz ).toString( 'utf8' );
	console.log( 'osm xml', ( xml.length / 1e6 ).toFixed( 0 ), 'MB' );

	// ---- parse (osmium writes one element per line) ----
	let cap = 1 << 21, nn = 0;
	let nid = new Float64Array( cap ), nx = new Float32Array( cap ), nz = new Float32Array( cap );
	const nodeTags = []; // [index, tags]
	const ways = [];
	const allWays = new Map(); // way id -> node refs (for multipolygon relations)
	const rels = [];
	const parkRels = []; // car parks mapped as multipolygons (the big ones at shopping centres)
	const turnRels = []; // turn restrictions: [ members [ type, ref, role ], tags ]
	const routeRels = new Map(); // road route relations by name -> way ids (a historic circuit is mapped as one)
	let cur = null, curTags = null, curType = 0, curId = 0, members = null;
	const attr = ( line, k ) => {

		const i = line.indexOf( ' ' + k + '="' );
		if ( i < 0 ) return null;
		const s = i + k.length + 3;
		return line.slice( s, line.indexOf( '"', s ) );

	};

	const RAIL = /^(rail|tram|light_rail|narrow_gauge)$/;
	// grass, beds, scrub and woods: a strip of these between the two carriageways of a road is a real median
	const isGreen = t => /^(grass|flowerbed|meadow|village_green|forest|plant_nursery)$/.test( t.landuse || '' ) || /^(grassland|scrub|wood|heath)$/.test( t.natural || '' ) || /^(garden|park)$/.test( t.leisure || '' );
	const greenWays = [];
	const isWater = t => ( t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.water ) && t.intermittent !== 'yes' && ! t.covered && ! t.tunnel && t.water !== 'wastewater';
	const unesc = s => s.replace( /&quot;/g, '"' ).replace( /&apos;/g, "'" ).replace( /&lt;/g, '<' ).replace( /&gt;/g, '>' ).replace( /&amp;/g, '&' );
	let pos = 0;
	while ( pos < xml.length ) {

		let e = xml.indexOf( '\n', pos );
		if ( e < 0 ) e = xml.length;
		const line = xml.slice( pos, e ).trim();
		pos = e + 1;
		if ( line.startsWith( '<node ' ) ) {

			const lat = + attr( line, 'lat' ), lon = + attr( line, 'lon' );
			const { E, N } = toLest( lat, lon );
			if ( nn >= cap ) {

				cap *= 2;
				const a = new Float64Array( cap ); a.set( nid ); nid = a;
				const b = new Float32Array( cap ); b.set( nx ); nx = b;
				const c = new Float32Array( cap ); c.set( nz ); nz = c;

			}

			nid[ nn ] = + attr( line, 'id' );
			nx[ nn ] = E - OE;
			nz[ nn ] = - ( N - ON );
			if ( ! line.endsWith( '/>' ) ) { curType = 1; cur = nn; curTags = {}; }
			nn ++;

		} else if ( line.startsWith( '<way ' ) ) {

			curType = 2; cur = []; curTags = {}; curId = + attr( line, 'id' );

		} else if ( line.startsWith( '<relation ' ) ) {

			curType = 3; curTags = {}; members = [];

		} else if ( line.startsWith( '<member ' ) && members ) {

			const mt = attr( line, 'type' );
			if ( mt === 'way' ) members.push( [ + attr( line, 'ref' ), attr( line, 'role' ) ] );
			( members.all || ( members.all = [] ) ).push( [ mt, + attr( line, 'ref' ), attr( line, 'role' ) ] );

		} else if ( line === '</relation>' ) {

			if ( curTags.type === 'multipolygon' && isWater( curTags ) ) rels.push( [ members, curTags ] );
			if ( curTags.type === 'multipolygon' && curTags.amenity === 'parking' && ( ! curTags.parking || curTags.parking === 'surface' ) && ! ( + curTags.layer < 0 ) && curTags.location !== 'underground' ) parkRels.push( [ members, curTags ] );
			if ( curTags.type === 'restriction' && members.all ) turnRels.push( [ members.all, curTags ] );
			if ( curTags.type === 'route' && curTags.route === 'road' && curTags.name ) routeRels.set( curTags.name, members.map( m => m[ 0 ] ) );
			curTags = null; members = null; curType = 0;

		} else if ( line.startsWith( '<nd ' ) ) {

			cur.push( + attr( line, 'ref' ) );

		} else if ( line.startsWith( '<tag ' ) && curTags ) {

			curTags[ attr( line, 'k' ) ] = unesc( attr( line, 'v' ) );

		} else if ( line === '</node>' ) {

			nodeTags.push( [ cur, curTags ] );
			curTags = null; curType = 0;

		} else if ( line === '</way>' ) {

			if ( curTags.highway || curTags[ 'area:highway' ] || curTags.amenity === 'parking' || /^(fence|hedge|wall)$/.test( curTags.barrier || '' ) || RAIL.test( curTags.railway || '' ) || isWater( curTags ) ) ways.push( [ cur, curTags, curId ] );
			else if ( isGreen( curTags ) && cur.length > 3 && cur[ 0 ] === cur[ cur.length - 1 ] ) greenWays.push( cur );
			allWays.set( curId, cur );
			curTags = null; curType = 0;

		}

	}

	// node lookup by id (ids are sorted in osmium output; sort defensively)
	let order = null;
	for ( let i = 1; i < nn; i ++ ) if ( nid[ i ] < nid[ i - 1 ] ) { order = true; break; }
	if ( order ) {

		const idx = Array.from( { length: nn }, ( _, i ) => i ).sort( ( a, b ) => nid[ a ] - nid[ b ] );
		const a = new Float64Array( nn ), b = new Float32Array( nn ), c = new Float32Array( nn ), remap = new Int32Array( nn );
		idx.forEach( ( o, i ) => { a[ i ] = nid[ o ]; b[ i ] = nx[ o ]; c[ i ] = nz[ o ]; remap[ o ] = i; } );
		nid = a; nx = b; nz = c;
		for ( const t of nodeTags ) t[ 0 ] = remap[ t[ 0 ] ];

	}

	const find = id => {

		let lo = 0, hi = nn - 1;
		while ( lo <= hi ) {

			const m = ( lo + hi ) >> 1;
			if ( nid[ m ] === id ) return m;
			if ( nid[ m ] < id ) lo = m + 1; else hi = m - 1;

		}

		return - 1;

	};

	console.log( 'nodes', nn, 'tagged', nodeTags.length, 'ways', ways.length, 'water relations', rels.length );

	// convex hull of [ x, z ] points (monotone chain)
	const convexHull = P => {

		const pts = P.slice().sort( ( a, b ) => a[ 0 ] - b[ 0 ] || a[ 1 ] - b[ 1 ] ), cr = ( o, a, b ) => ( a[ 0 ] - o[ 0 ] ) * ( b[ 1 ] - o[ 1 ] ) - ( a[ 1 ] - o[ 1 ] ) * ( b[ 0 ] - o[ 0 ] );
		const lo = [], hi = [];
		for ( const q of pts ) { while ( lo.length >= 2 && cr( lo[ lo.length - 2 ], lo[ lo.length - 1 ], q ) <= 0 ) lo.pop(); lo.push( q ); }
		for ( let i = pts.length - 1; i >= 0; i -- ) { const q = pts[ i ]; while ( hi.length >= 2 && cr( hi[ hi.length - 2 ], hi[ hi.length - 1 ], q ) <= 0 ) hi.pop(); hi.push( q ); }
		return lo.slice( 0, - 1 ).concat( hi.slice( 0, - 1 ) );

	};

	// ---- classify roads ----
	const CAR = { motorway: [ 4, 3.6 ], trunk: [ 4, 3.5 ], primary: [ 4, 3.4 ], secondary: [ 2, 3.4 ], tertiary: [ 2, 3.3 ], unclassified: [ 2, 3.0 ], residential: [ 2, 3.0 ], living_street: [ 2, 2.8 ], service: [ 1, 4.0 ], road: [ 2, 3.0 ], busway: [ 2, 3.4 ], raceway: [ 2, 4.0 ] }; // raceway: kart and race tracks, 8 m of bare asphalt
	const FOOT = { footway: 2.4, pedestrian: 4, path: 1.8, cycleway: 2.4, steps: 2.4, bridleway: 2, corridor: 0, track: 3.2 };
	const MAJOR = new Set( [ 'motorway', 'trunk', 'primary', 'secondary' ] );
	const roads = [];
	const useCount = new Uint8Array( nn );
	const nodeWays = new Map(); // node index -> [road index, position in road]
	for ( const [ refs, t, wid ] of ways ) {

		let hw = t.highway || '';
		const link = hw.endsWith( '_link' );
		if ( link ) hw = hw.slice( 0, - 5 );
		const tunnel = t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage' ? 1 : 0;
		if ( tunnel && ! CAR[ hw ] ) continue; // foot tunnels are left out
		if ( t.area === 'yes' || t[ 'area:highway' ] || t.amenity === 'parking' ) continue; // areas handled below
		const pts = refs.map( find );
		if ( pts.some( i => i < 0 ) || pts.length < 2 ) continue;
		let kind, width, lanes = 0, oneway = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || hw === 'motorway';
		if ( CAR[ hw ] ) {

			kind = MAJOR.has( hw ) ? 1 : hw === 'service' ? 3 : 2;
			lanes = parseInt( t.lanes ) || ( link ? 1 : oneway ? Math.max( 1, CAR[ hw ][ 0 ] / 2 ) : CAR[ hw ][ 0 ] );
			if ( t.service === 'parking_aisle' ) lanes = 2;
			if ( t.service === 'driveway' ) lanes = 1;
			width = lanes * CAR[ hw ][ 1 ];
			if ( hw === 'service' ) width = t.service === 'driveway' ? 3 : t.service === 'parking_aisle' ? 5.5 : 4.5;

		} else if ( FOOT[ hw ] ) {

			kind = hw === 'track' ? 5 : hw === 'cycleway' ? 6 : 4;
			width = FOOT[ hw ];

		} else continue;

		const w = parseFloat( t.width );
		if ( w > 1 && w < 40 ) width = w;
		const sw = t.sidewalk || t[ 'sidewalk:both' ] && 'both' || '';
		const side = sw === 'both' || sw === 'yes' ? 3 : sw === 'left' ? 1 : sw === 'right' ? 2 : 0;
		// surface as mapped: 0 asphalt (and concrete), 1 setts and paving stones, 2 gravel, 3 sand and bare earth, 4 grass
		const sf = t.surface || '';
		const surf = /^(grass|grass_paver)$/.test( sf ) ? 4 : /sand|dirt|ground|earth|mud|soil/.test( sf ) ? 3 : /gravel|compacted|unpaved|pebble|puru|rock|shells|woodchips/.test( sf ) ? 2 : /paving|sett|cobble|stone|brick/.test( sf ) ? 1 : 0;
		const ri = roads.length;
		// forward lanes (to the right of the way direction) when tagged: the centre line is not always in the middle
		const lf = parseInt( t[ 'lanes:forward' ] ) || 0, lb = parseInt( t[ 'lanes:backward' ] ) || 0;
		const lanesF = ! oneway && lf > 0 && lb > 0 ? lf : 0;
		if ( lanesF ) lanes = Math.max( lanes, lf + lb + ( parseInt( t[ 'lanes:both_ways' ] ) || 0 ) );
		// for the circuits: a car may legally drive here (no bus-only street, no closed or private road), and in which direction
		const noCar = hw === 'busway' || /^(no|private)$/.test( t.motor_vehicle || t.motorcar || t.access || '' ) && ! /^(yes|designated|destination)$/.test( t.motorcar || t.motor_vehicle || '' ) ? 1 : 0;
		// a street under a building (Gonsiori under the Kaubamaja - Viru keskus bridge, arches): cut out of the 3D buildings
		const passage = ( t.covered === 'yes' || t.tunnel === 'building_passage' ) && ! tunnel && ! ( + t.layer < 0 ) && ! ( + t.level < 0 ) && t.location !== 'underground' && t.service !== 'parking_aisle' ? 1 : 0;
		// Painted lines as they are on the street. The big streets have them; the small streets of Lilleküla, Pääsküla or
		// Nõmme have none at all (in OpenStreetMap lane_markings=no, or simply a residential street with no lanes mapped).
		// 0 no paint, 1 lane and centre lines, 2 with edge lines too (the highways out of town)
		let mark = 0;
		if ( CAR[ hw ] && surf === 0 ) {

			const lm = t.lane_markings || '', nTag = parseInt( t.lanes ) || 0, turnTag = t[ 'turn:lanes' ] || t[ 'turn:lanes:forward' ] || t[ 'turn:lanes:backward' ];
			if ( lm === 'no' ) mark = 0;
			else if ( hw === 'motorway' || hw === 'trunk' ) mark = link ? 1 : 2;
			else if ( hw === 'primary' || hw === 'secondary' || hw === 'tertiary' || hw === 'busway' ) mark = link && lanes < 2 ? 0 : 1;
			else if ( hw === 'service' || hw === 'living_street' || hw === 'raceway' ) mark = lm === 'yes' ? 1 : 0;
			else mark = lm === 'yes' || turnTag || nTag >= ( oneway ? 2 : 3 ) || hw === 'unclassified' && nTag >= 2 && ! oneway ? 1 : 0;

		}

		const turns = v => ( v || '' ).split( '|' ).map( l => { let m = 0; for ( const q of l.split( ';' ) ) m |= /left|reverse/.test( q ) && ! /merge/.test( q ) ? 1 : q === 'through' ? 2 : /right/.test( q ) && ! /merge/.test( q ) ? 4 : 0; return m; } );
		const turnF = oneway ? ( t[ 'turn:lanes' ] ? turns( t[ 'turn:lanes' ] ) : null ) : t[ 'turn:lanes:forward' ] ? turns( t[ 'turn:lanes:forward' ] ) : null;
		const turnB = ! oneway && t[ 'turn:lanes:backward' ] ? turns( t[ 'turn:lanes:backward' ] ) : null;
		roads.push( { pts, kind, width, lanes, oneway: oneway ? 1 : 0, back: t.oneway === '-1' ? 1 : 0, bridge: ! tunnel && t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel, side, surf, hw, lanesF, name: t.name || '', id: wid, noCar, passage, mark, turnF, turnB, lt: parseInt( t.lanes ) > 0 || lanesF ? 1 : 0, wt: w > 1 && w < 40 ? 1 : 0, link: link ? 1 : 0, svc: t.service || '', ms: parseInt( t.maxspeed ) || 0 } );
		if ( kind <= 3 ) pts.forEach( ( p, k ) => {

			useCount[ p ] = Math.min( 255, useCount[ p ] + ( k === 0 || k === pts.length - 1 ? 1 : 2 ) );
			if ( ! nodeWays.has( p ) ) nodeWays.set( p, [] );
			nodeWays.get( p ).push( [ ri, k ] );

		} );

	}

	// Lane counts for the stretches where OpenStreetMap has none. They used to get the default of their class (a primary
	// road: four lanes), so a street mapped with two lanes suddenly grew to four for one stretch and back. Now a stretch
	// without a count takes it from the same street on either side (same name or, unnamed, the only continuation; same
	// class and direction), stretch by stretch outwards from the mapped ones. Only what is left over keeps the default.
	{

		const lanesStat = () => { let n = 0, both = 0; for ( const [ , L ] of nodeWays ) { const E = L.filter( ( [ ri, k ] ) => k === 0 || k === roads[ ri ].pts.length - 1 ); if ( L.length !== 2 || E.length !== 2 ) continue; const a = roads[ E[ 0 ][ 0 ] ], b = roads[ E[ 1 ][ 0 ] ]; if ( a === b || a.hw === 'service' || b.hw === 'service' || a.oneway !== b.oneway ) continue; if ( a.lanes !== b.lanes ) { n ++; if ( a.lt && b.lt ) both ++; } } return [ n, both ]; };
		const before = lanesStat();
		const cand = roads.filter( r => r.kind <= 3 && CAR[ r.hw ] && ! r.lt && r.hw !== 'service' && ! r.link );
		let got = 0;
		for ( let pass = 0; pass < 60; pass ++ ) {

			let changed = 0;
			for ( const r of cand ) {

				if ( r.lt ) continue;
				const found = [];
				for ( const p of [ r.pts[ 0 ], r.pts[ r.pts.length - 1 ] ] ) {

					const L = ( nodeWays.get( p ) || [] ).filter( ( [ ri, k ] ) => roads[ ri ] !== r && ( k === 0 || k === roads[ ri ].pts.length - 1 ) );
					for ( const [ ri ] of L ) {

						const o = roads[ ri ];
						if ( ! o.lt || o.hw !== r.hw || o.oneway !== r.oneway || o.link ) continue;
						if ( r.name ? o.name === r.name : ! o.name && L.length === 1 ) found.push( o );

					}

				}

				if ( ! found.length ) continue;
				const o = found.reduce( ( a, b ) => b.lanes < a.lanes ? b : a ); // two different neighbours: the narrower one, no bulge between them
				r.lanes = o.lanes; r.lanesF = found.length === 1 || found.every( f => f.lanesF === o.lanesF ) ? o.lanesF : 0;
				if ( ! r.wt ) r.width = r.lanes * CAR[ r.hw ][ 1 ];
				if ( o.mark > r.mark && r.surf === 0 ) r.mark = o.mark;
				r.lt = 2; changed ++; got ++;

			}

			if ( ! changed ) break;

		}

		const after = lanesStat();
		console.log( 'lane counts taken from the same street', got, 'of', cand.length, 'without one; lane count changes between two stretches', before[ 0 ], '->', after[ 0 ], '(mapped on both sides:', after[ 1 ] + ')' );

	}

		// tram tracks on a bridge are part of its deck: without them a viaduct with trams in the middle (Pärnu mnt)
	// came out as two thin bridges with a gap between
	let tramDecks = 0;
	for ( const [ refs, t ] of ways ) {

		if ( t.railway !== 'tram' || ! t.bridge || t.bridge === 'no' ) continue;
		const pts = refs.map( find );
		if ( pts.some( i => i < 0 ) || pts.length < 2 ) continue;
		roads.push( { pts, kind: 2, width: 5, lanes: 1, oneway: 1, bridge: 1, tunnel: 0, side: 0, surf: 0, hw: 'tram', lanesF: 0, name: '', tram: 1, noCar: 1 } );
		tramDecks ++;

	}

	console.log( 'tram bridge decks', tramDecks );

	// A short way between two bridge ways that is not marked as a bridge itself (the map has such gaps: 5 m of Pärnu mnt in
	// the middle of its bridge over Tammsaare tee) is part of the deck. As a ground road its points would sit at deck height
	// and the ground under it would be heaped up to them: a column of earth in the carriageway below.
	{

		const deckEnd = new Map();
		for ( const r of roads ) if ( r.bridge && r.kind <= 3 && ! r.tram ) for ( const e of [ r.pts[ 0 ], r.pts[ r.pts.length - 1 ] ] ) deckEnd.set( e, r );
		let gaps = 0;
		for ( const r of roads ) {

			if ( r.bridge || r.tunnel || r.kind > 3 ) continue;
			const a = deckEnd.get( r.pts[ 0 ] ), b = deckEnd.get( r.pts[ r.pts.length - 1 ] );
			if ( ! a || ! b || a === b ) continue;
			let len = 0; for ( let k = 0; k + 1 < r.pts.length; k ++ ) len += Math.hypot( nx[ r.pts[ k + 1 ] ] - nx[ r.pts[ k ] ], nz[ r.pts[ k + 1 ] ] - nz[ r.pts[ k ] ] );
			if ( len <= 30 ) { r.bridge = 1; gaps ++; }

		}

		console.log( 'gaps between two bridge ways made part of the deck', gaps );

	}

	// ---- spatial hash of car road segments (to orient lamps, stops and cameras) ----
	const CELL = 20, seg = new Map();
	roads.forEach( ( r, ri ) => {

				if ( r.kind > 3 || r.tunnel || r.tram ) return;
		for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

			const a = r.pts[ k ], b = r.pts[ k + 1 ];
			const key = Math.floor( ( nx[ a ] + nx[ b ] ) / 2 / CELL ) + ',' + Math.floor( ( nz[ a ] + nz[ b ] ) / 2 / CELL );
			if ( ! seg.has( key ) ) seg.set( key, [] );
			seg.get( key ).push( ri, k );

		}

	} );
	const nearestRoad = ( x, z, maxD = 25 ) => {

		let best = null, bd = maxD;
		const cx = Math.floor( x / CELL ), cz = Math.floor( z / CELL );
		for ( let i = - 2; i <= 2; i ++ ) for ( let j = - 2; j <= 2; j ++ ) {

			const L = seg.get( ( cx + i ) + ',' + ( cz + j ) );
			if ( ! L ) continue;
			for ( let q = 0; q < L.length; q += 2 ) {

				const r = roads[ L[ q ] ], a = r.pts[ L[ q + 1 ] ], b = r.pts[ L[ q + 1 ] + 1 ];
				const ax = nx[ a ], az = nz[ a ], dx = nx[ b ] - ax, dz = nz[ b ] - az;
				const l2 = dx * dx + dz * dz || 1;
				const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) );
				const px = ax + dx * t, pz = az + dz * t, d = Math.hypot( x - px, z - pz );
				if ( d < bd ) { bd = d; best = { px, pz, d, dx, dz, r }; }

			}

		}

		return best;

	};

	// ---- per chunk output ----
	const chunks = new Map();
	const C = ( x, z ) => {

		const [ a, b ] = chunkOfEN( x + OE, - z + ON );
		const key = a + '_' + b;
		let c = chunks.get( key );
		if ( ! c ) chunks.set( key, c = { w: [], j: [], x: [], a: [], p: [], b: [] } );
		return c;

	};

	const inside = ( x, z ) => x + OE > E0 && x + OE < E1 && - z + ON > N0 && - z + ON < N1;
	const r2 = v => Math.round( v * 100 ) / 100;
	// terrain heights (DTM tiles written by prepare-city) for bridge decks
	const man = JSON.parse( readFileSync( OUT + '/manifest.json', 'utf8' ) ), T = man.terrain, tileCache = new Map();
	const terrain = ( x, z ) => {

		const E = x + OE, N = - z + ON, span = T.tile * T.cell;
		const tx = Math.floor( ( E - T.e0 ) / span ), ty = Math.floor( ( N - T.n0 ) / span ), key = tx + '_' + ty;
		if ( ! tileCache.has( key ) ) {

			const f = `${OUT}/s_${key}.bin`;
			tileCache.set( key, existsSync( f ) ? new Int16Array( readFileSync( f ).buffer.slice( 0 ) ) : null );

		}

		const d = tileCache.get( key );
		if ( ! d ) return 0;
		const w = T.tile + 1, gx = ( E - T.e0 - tx * span ) / T.cell, gy = ( N - T.n0 - ty * span ) / T.cell;
		const x0 = Math.max( 0, Math.min( w - 2, Math.floor( gx ) ) ), y0 = Math.max( 0, Math.min( w - 2, Math.floor( gy ) ) );
		const ax = gx - x0, ay = gy - y0;
		return ( ( d[ y0 * w + x0 ] * ( 1 - ax ) + d[ y0 * w + x0 + 1 ] * ax ) * ( 1 - ay ) + ( d[ ( y0 + 1 ) * w + x0 ] * ( 1 - ax ) + d[ ( y0 + 1 ) * w + x0 + 1 ] * ax ) * ay ) / 20;

	};

	// the terrain as measured (5 m cells, not smoothed): on the middle of a road on an embankment this is the road itself
	const rawCache = new Map();
	const terrainRaw = ( x, z ) => {

		const E = x + OE, N = - z + ON, span = T.tile * T.cell;
		const tx = Math.floor( ( E - T.e0 ) / span ), ty = Math.floor( ( N - T.n0 ) / span ), key = tx + '_' + ty;
		if ( ! rawCache.has( key ) ) { const f = `${OUT}/h_${key}.bin`; rawCache.set( key, existsSync( f ) ? new Int16Array( readFileSync( f ).buffer.slice( 0 ) ) : null ); }
		const d = rawCache.get( key );
		if ( ! d ) return - 1e9;
		const w = T.tile + 1, gx = ( E - T.e0 - tx * span ) / T.cell, gy = ( N - T.n0 - ty * span ) / T.cell;
		const x0 = Math.max( 0, Math.min( w - 2, Math.floor( gx ) ) ), y0 = Math.max( 0, Math.min( w - 2, Math.floor( gy ) ) );
		const ax = gx - x0, ay = gy - y0;
		return ( ( d[ y0 * w + x0 ] * ( 1 - ax ) + d[ y0 * w + x0 + 1 ] * ax ) * ( 1 - ay ) + ( d[ ( y0 + 1 ) * w + x0 ] * ( 1 - ax ) + d[ ( y0 + 1 ) * w + x0 + 1 ] * ax ) * ay ) / 10;

	};

	// The lidar surface model (1 m, scripts/bridges/fetch-dsm.py) around every bridge. It has the decks and their ramps as they
	// are: the 3D structure blocks are flat on top (a 370 m viaduct is really an arch) and the 5 m terrain model is in places
	// older than the bridge (Haabersti, Ülemiste: flat ground where the ramps now stand).
	const DSM = new Map(); let DSB = 50;
	if ( CACHE && existsSync( CACHE + '/dsm-bridges.bin' ) ) {

		const b = readFileSync( CACHE + '/dsm-bridges.bin' ); DSB = b.readInt32LE( 4 );
		const n = b.readInt32LE( 8 ); let o = 12;
		for ( let k = 0; k < n; k ++ ) { const e = b.readInt32LE( o ), nn = b.readInt32LE( o + 4 ); o += 8; DSM.set( e / DSB + ',' + nn / DSB, new Int16Array( b.buffer.slice( b.byteOffset + o, b.byteOffset + o + DSB * DSB * 2 ) ) ); o += DSB * DSB * 2; }
		console.log( 'surface model blocks around bridges', n );

	} else console.log( 'no surface model (scripts/bridges/fetch-dsm.py): bridge decks from the 3D structure blocks' );
	const dsmAt = ( x, z ) => {

		const E = x + OE, N = - z + ON, be = Math.floor( E / DSB ), bn = Math.floor( N / DSB ), d = DSM.get( be + ',' + bn );
		if ( ! d ) return NaN;
		const v = d[ Math.floor( N - bn * DSB ) * DSB + Math.floor( E - be * DSB ) ];
		return v <= - 29000 ? NaN : v / 100;

	};
	// The road surface at a point of a way (unit direction tx, tz; half width hw): the height most of the surface model's
	// cells across the lanes and 2 m along agree on (within 25 cm). Cars, lamp posts and tree crowns stand above the road,
	// the bank beside it falls away below, and neither gathers at one height as the road does.
	const dsmRoad = ( x, z, tx, tz, hw, near ) => {

		if ( near !== undefined ) {

			// following a ramp: the mapped line may run a few metres beside the real road (on the slope of the bank): look to
			// both sides too and take the reading that continues the road so far
			let best = NaN;
			for ( const o of [ 0, 2, - 2, 4, - 4 ] ) { const q = dsmRoad( x - tz * o, z + tx * o, tx, tz, hw ); if ( q === q && ! ( Math.abs( q - near ) >= Math.abs( best - near ) ) ) best = q; if ( o === 0 && q === q && Math.abs( q - near ) < 0.5 ) break; }
			return best;

		}


		const v = [], h = Math.max( 1, Math.min( hw - 0.8, 4 ) ), st = Math.max( 0.5, h / 3 );
		for ( let a = - 2; a <= 2; a ++ ) for ( let c = - h; c <= h + 0.01; c += st ) { const q = dsmAt( x + tx * a - tz * c, z + tz * a + tx * c ); if ( q === q ) v.push( q ); }
		if ( v.length < 8 ) return NaN;
		v.sort( ( a, b ) => a - b );
		let best = 0, bi = 0;
		for ( let i = 0, j = 0; i < v.length; i ++ ) { while ( j < v.length && v[ j ] - v[ i ] <= 0.25 ) j ++; if ( j - i > best ) { best = j - i; bi = i; } }
		if ( best < Math.max( 5, v.length * 0.4 ) ) return NaN;
		let sum = 0; for ( let i = bi; i < bi + best; i ++ ) sum += v[ i ];
		return sum / best;

	};

	// bridges: deck heights from Maa- ja Ruumiamet's 3D traffic structures (bridges.bin) where they exist,
	// otherwise a straight deck from abutment to abutment that always clears the streets crossing under it
	const BR = existsSync( OUT + '/bridges.bin' ) ? new Float32Array( readFileSync( OUT + '/bridges.bin' ).buffer.slice( 0 ) ) : new Float32Array( 0 );
	const brGrid = new Map(), BC = 10;
	for ( let t = 0; t + 9 <= BR.length; t += 9 ) {

		const ax = BR[ t ], ay = BR[ t + 1 ], az = BR[ t + 2 ], bx = BR[ t + 3 ], by = BR[ t + 4 ], bz = BR[ t + 5 ], cx = BR[ t + 6 ], cy = BR[ t + 7 ], cz = BR[ t + 8 ];
		const ny = ( bz - az ) * ( cx - ax ) - ( bx - ax ) * ( cz - az ), len = Math.hypot( ( by - ay ) * ( cz - az ) - ( bz - az ) * ( cy - ay ), ny, ( bx - ax ) * ( cy - ay ) - ( by - ay ) * ( cx - ax ) );
		if ( ! len || Math.abs( ny / len ) < 0.6 ) continue; // only the flat tops
		for ( let gx = Math.floor( Math.min( ax, bx, cx ) / BC ); gx <= Math.floor( Math.max( ax, bx, cx ) / BC ); gx ++ ) for ( let gz = Math.floor( Math.min( az, bz, cz ) / BC ); gz <= Math.floor( Math.max( az, bz, cz ) / BC ); gz ++ ) {

			const k = gx + ',' + gz;
			if ( ! brGrid.has( k ) ) brGrid.set( k, [] );
			brGrid.get( k ).push( t );

		}

	}

	// heights of the structure tops above (x, z)
	const structTops = ( x, z ) => {

		const out = [];
		for ( const t of brGrid.get( Math.floor( x / BC ) + ',' + Math.floor( z / BC ) ) || [] ) {

			const ax = BR[ t ], az = BR[ t + 2 ], bx = BR[ t + 3 ], bz = BR[ t + 5 ], cx = BR[ t + 6 ], cz = BR[ t + 8 ];
			const d = ( bz - cz ) * ( ax - cx ) + ( cx - bx ) * ( az - cz );
			if ( Math.abs( d ) < 1e-9 ) continue;
			const u = ( ( bz - cz ) * ( x - cx ) + ( cx - bx ) * ( z - cz ) ) / d, v = ( ( cz - az ) * ( x - cx ) + ( ax - cx ) * ( z - cz ) ) / d, w = 1 - u - v;
			if ( u < - 1e-4 || v < - 1e-4 || w < - 1e-4 ) continue;
			out.push( u * BR[ t + 1 ] + v * BR[ t + 4 ] + w * BR[ t + 7 ] );

		}

		// A structure is a block 2 m thick and the road runs on its TOP face (checked against the ground at the bridge ends:
		// Võidujooksu sild 43.8 m on top, 41.8 m underneath, the plateau beside it 43.5 m). The underside is not a deck.
		return out.filter( h => ! out.some( o => o - h > 1.2 && o - h < 3 ) );

	};

	// car roads (not bridges) as segments, to find what passes under a bridge
	const under = new Map();
	roads.forEach( r => {

		if ( r.bridge || r.tunnel || r.kind > 3 ) return;
		for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

			const a = r.pts[ k ], b = r.pts[ k + 1 ];
			for ( let gx = Math.floor( Math.min( nx[ a ], nx[ b ] ) / 50 ); gx <= Math.floor( Math.max( nx[ a ], nx[ b ] ) / 50 ); gx ++ ) for ( let gz = Math.floor( Math.min( nz[ a ], nz[ b ] ) / 50 ); gz <= Math.floor( Math.max( nz[ a ], nz[ b ] ) / 50 ); gz ++ ) {

				const key = gx + ',' + gz;
				if ( ! under.has( key ) ) under.set( key, [] );
				under.get( key ).push( a, b );

			}

		}

	} );
	const segX = ( ax, az, bx, bz, cx, cz, dx, dz ) => {

		const d = ( bx - ax ) * ( dz - cz ) - ( bz - az ) * ( dx - cx );
		if ( Math.abs( d ) < 1e-9 ) return null;
		const t = ( ( cx - ax ) * ( dz - cz ) - ( cz - az ) * ( dx - cx ) ) / d, u = ( ( cx - ax ) * ( bz - az ) - ( cz - az ) * ( bx - ax ) ) / d;
		return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;

	};

	let decks = 0, fromData = 0, raised = 0;
	for ( const r of roads ) {

		if ( ! r.bridge || r.kind <= 3 ) continue; // car bridges get their heights from the road graph below
		const own = new Set( r.pts );
		// resample the way every ~4 m so the deck can follow the real structure
		const P = [];
		for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

			const ax = nx[ r.pts[ k ] ], az = nz[ r.pts[ k ] ], bx = nx[ r.pts[ k + 1 ] ], bz = nz[ r.pts[ k + 1 ] ];
			const m = Math.max( 1, Math.ceil( Math.hypot( bx - ax, bz - az ) / 4 ) );
			for ( let q = 0; q < m; q ++ ) P.push( [ ax + ( bx - ax ) * q / m, az + ( bz - az ) * q / m ] );

		}

		P.push( [ nx[ r.pts[ r.pts.length - 1 ] ], nz[ r.pts[ r.pts.length - 1 ] ] ] );
		const cum = [ 0 ];
		for ( let k = 1; k < P.length; k ++ ) cum.push( cum[ k - 1 ] + Math.hypot( P[ k ][ 0 ] - P[ k - 1 ][ 0 ], P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) );
		const L = cum[ cum.length - 1 ] || 1;
		const hA = terrain( P[ 0 ][ 0 ], P[ 0 ][ 1 ] ), hB = terrain( P[ P.length - 1 ][ 0 ], P[ P.length - 1 ][ 1 ] );
		let ys = P.map( ( p, k ) => { const t = cum[ k ] / L; return hA + ( hB - hA ) * t + Math.sin( Math.PI * t ) * Math.min( 0.8, L * 0.01 ); } );
		// real deck tops: the structure top closest to the straight estimate, above the ground
		let hits = 0;
		const real = P.map( ( [ x, z ], k ) => {

			const g = terrain( x, z ), c = structTops( x, z ).filter( h => h > g + 0.5 );
			if ( ! c.length ) return NaN;
			hits ++;
			return c.reduce( ( a, b ) => Math.abs( b - ys[ k ] ) < Math.abs( a - ys[ k ] ) ? b : a );

		} );
		if ( hits >= Math.max( 2, P.length * 0.3 ) ) {

			fromData ++;
			// fill the gaps (and the ends) by interpolating between known points, then smooth
			const known = real.map( ( v, k ) => v === v ? k : - 1 ).filter( k => k >= 0 );
			ys = ys.map( ( y, k ) => {

				if ( real[ k ] === real[ k ] ) return real[ k ];
				let a = - 1, b = - 1;
				for ( const q of known ) { if ( q < k ) a = q; else if ( b < 0 ) b = q; }
				if ( a < 0 ) return y + ( real[ b ] - ys[ b ] ) * Math.min( 1, cum[ k ] / Math.max( 1, cum[ b ] ) ); // ramp from the abutment
				if ( b < 0 ) return y + ( real[ a ] - ys[ a ] ) * Math.min( 1, ( L - cum[ k ] ) / Math.max( 1, L - cum[ a ] ) );
				return real[ a ] + ( real[ b ] - real[ a ] ) * ( cum[ k ] - cum[ a ] ) / ( cum[ b ] - cum[ a ] );

			} );
			for ( let pass = 0; pass < 2; pass ++ ) ys = ys.map( ( y, k ) => k === 0 || k === ys.length - 1 ? y : ( ys[ k - 1 ] + 2 * y + ys[ k + 1 ] ) / 4 );

		}

		// streets crossing under the deck need ~5 m of headroom
		for ( let k = 0; k + 1 < P.length; k ++ ) {

			const [ ax, az ] = P[ k ], [ bx, bz ] = P[ k + 1 ];
			const seen = new Set();
			for ( const key of [ Math.floor( ax / 50 ) + ',' + Math.floor( az / 50 ), Math.floor( bx / 50 ) + ',' + Math.floor( bz / 50 ) ] ) {

				const S = under.get( key );
				if ( ! S || seen.has( key ) ) continue;
				seen.add( key );
				for ( let q = 0; q < S.length; q += 2 ) {

					if ( own.has( S[ q ] ) || own.has( S[ q + 1 ] ) ) continue; // a street joining the bridge, not under it
					const t = segX( ax, az, bx, bz, nx[ S[ q ] ], nz[ S[ q ] ], nx[ S[ q + 1 ] ], nz[ S[ q + 1 ] ] );
					if ( t === null ) continue;
					const x = ax + ( bx - ax ) * t, z = az + ( bz - az ) * t, need = terrain( x, z ) + 5.2;
					const s0 = cum[ k ] + ( cum[ k + 1 ] - cum[ k ] ) * t, have = ys[ k ] + ( ys[ k + 1 ] - ys[ k ] ) * t;
					if ( have >= need || s0 < 6 || s0 > L - 6 ) continue;
					raised ++;
					const span = Math.min( 40, Math.max( 12, Math.min( s0, L - s0 ) ) );
					ys = ys.map( ( y, i ) => { const d = Math.abs( cum[ i ] - s0 ); return d >= span ? y : Math.max( y, y + ( need - have ) * 0.5 * ( 1 + Math.cos( Math.PI * d / span ) ) ); } );

				}

			}

		}

		let piece = null, pkey = null;
		for ( let k = 0; k + 1 < P.length; k ++ ) {

			const mx = ( P[ k ][ 0 ] + P[ k + 1 ][ 0 ] ) / 2, mz = ( P[ k ][ 1 ] + P[ k + 1 ][ 1 ] ) / 2;
			if ( ! inside( mx, mz ) ) { piece = null; continue; }
			const c = C( mx, mz );
			if ( c !== pkey || ! piece ) {

				piece = [ r.kind, r2( r.width ), r.lanes, r.oneway, [ r2( P[ k ][ 0 ] ), r2( P[ k ][ 1 ] ), r2( ys[ k ] ) ] ];
				( c.d || ( c.d = [] ) ).push( piece );
				pkey = c;
				decks ++;

			}

			piece[ 4 ].push( r2( P[ k + 1 ][ 0 ] ), r2( P[ k + 1 ][ 1 ] ), r2( ys[ k + 1 ] ) );

		}

	}

	console.log( 'footbridges from the 3D structures', fromData, 'raised over streets', raised, 'pieces', decks );

	// ================= road heights: ONE height per road point, solved on the road graph =================
	// Ground roads follow the (smoothed) terrain, bridges take the tops of the 3D traffic structures or span
	// straight between their abutments, tunnels run straight between their portals. Roads share their junction
	// points, so a bridge can never end above the street it joins: the street ramps up to it (at most 8 %).
		// tunnels: only real street tunnels long enough to dive under what is above them. Garage ramps and short
	// underpasses are left out (as before): cutting them in dug trenches across squares that are flat in reality
	const wayLen = r => { let L = 0; for ( let k = 0; k + 1 < r.pts.length; k ++ ) L += Math.hypot( nx[ r.pts[ k + 1 ] ] - nx[ r.pts[ k ] ], nz[ r.pts[ k + 1 ] ] - nz[ r.pts[ k ] ] ); return L; };
	{

		// length of each connected run of tunnel ways
		const T = roads.filter( r => r.tunnel && r.kind <= 2 ), byNode = new Map();
		for ( const r of T ) for ( const n of [ r.pts[ 0 ], r.pts[ r.pts.length - 1 ] ] ) { if ( ! byNode.has( n ) ) byNode.set( n, [] ); byNode.get( n ).push( r ); }
		for ( const r of T ) {

			if ( r.runLen !== undefined ) continue;
			const run = [ r ], seen = new Set( run );
			for ( let q = 0; q < run.length; q ++ ) for ( const n of [ run[ q ].pts[ 0 ], run[ q ].pts[ run[ q ].pts.length - 1 ] ] ) for ( const o of byNode.get( n ) || [] ) if ( ! seen.has( o ) ) { seen.add( o ); run.push( o ); }
			const L = run.reduce( ( a, o ) => a + wayLen( o ), 0 );
			for ( const o of run ) o.runLen = L;

		}

	}

	// a short street underpass stays a street on the ground (better than a dead end); garage ramps go
	let flat = 0;
	// (it runs under a building, as Tatari does at no. 64: the building gets a passage cut through it, not a wall across the street)
	for ( const r of roads ) if ( r.tunnel && r.kind <= 2 && ( r.runLen || 0 ) < 130 ) { r.tunnel = 0; r.passage = 1; flat ++; }
	console.log( 'short underpasses kept at ground level', flat );
	const car = roads.filter( r => r.kind <= 3 && ! r.tunnel || r.tunnel && r.kind <= 2 );
	car.forEach( ( r, i ) => { r.uid = i; } ); // the way id of every piece (it used to be set after the pieces were written: null in the map)
	console.log( 'tunnel ways kept', car.filter( r => r.tunnel ).length, 'of', roads.filter( r => r.tunnel ).length );
	const PX = [], PZ = [], PT = [], PTY = [], PF = [], PH = [], PB = [], adj = [];
	const nodePid = new Map();
	const addPt = ( x, z, type ) => { PX.push( x ); PZ.push( z ); PTY.push( type ); PT.push( terrain( x, z ) ); PF.push( 0 ); PH.push( NaN ); PB.push( type === 1 ? 1 : 0 ); adj.push( [] ); return PX.length - 1; };
	const link = ( a, b ) => { const d = Math.hypot( PX[ a ] - PX[ b ], PZ[ a ] - PZ[ b ] ) || 0.01; adj[ a ].push( b, d ); adj[ b ].push( a, d ); };
	const STEP = 8;
	for ( const r of car ) {

		const type = r.bridge ? 1 : r.tunnel ? 2 : 0;
		r.type = type;
		const chain = [];
		for ( let k = 0; k < r.pts.length; k ++ ) {

			const n = r.pts[ k ];
			let pid = nodePid.get( n );
			if ( pid === undefined ) { pid = addPt( nx[ n ], nz[ n ], type ); nodePid.set( n, pid ); }
			else { if ( type === 0 ) PTY[ pid ] = 0; if ( type === 1 ) PB[ pid ] = 1; } // a point shared with a ground road is on the ground (abutment, portal)
			if ( k > 0 ) {

				const a = r.pts[ k - 1 ], L = Math.hypot( nx[ n ] - nx[ a ], nz[ n ] - nz[ a ] ), m = Math.max( 1, Math.ceil( L / STEP ) );
				let last = chain[ chain.length - 1 ];
				for ( let q = 1; q < m; q ++ ) { const id = addPt( nx[ a ] + ( nx[ n ] - nx[ a ] ) * q / m, nz[ a ] + ( nz[ n ] - nz[ a ] ) * q / m, type ); link( last, id ); chain.push( id ); last = id; }
				if ( last !== pid ) link( last, pid );

			}

			if ( chain[ chain.length - 1 ] !== pid ) chain.push( pid );

		}

		r.chain = chain;

	}


	// ---- carriageways where they really are (Tallinn base map) ----
	// OpenStreetMap gives a centre line and the game guessed the width from the lane count (lanes x 3.4 m). On Järveotsa
	// tee that made 6.8 m of a 12.7 m road and two 3.4 m strips with ground between them where OSM splits the directions.
	// Inside Tallinn the city's base map (tar_maakate, scripts/tar) has every carriageway to the kerb. Each ground point
	// of a car road is moved to the middle of the carriageway across it and the way takes the measured width; where two
	// one-way ways share one carriageway, it is split between them at the middle. Shared junction points move by what
	// all their roads ask (least squares). Outside the city (no base map) nothing changes.
	let tar = null;
	try { tar = JSON.parse( readFileSync( CACHE + '/tar.json', 'utf8' ) ); } catch ( e ) { console.log( 'no Tallinn base map (scripts/tar), carriageways as in OSM' ); }
	if ( tar ) {

		// carriageway edges in a grid
		const EG = new Map(), EC = 25;
		for ( const rings of tar.road ) for ( const r of rings ) for ( let a = 0, b = r.length - 2; a < r.length; b = a, a += 2 ) {

			const x0 = r[ b ], z0 = r[ b + 1 ], x1 = r[ a ], z1 = r[ a + 1 ];
			for ( let i = Math.floor( Math.min( x0, x1 ) / EC ); i <= Math.floor( Math.max( x0, x1 ) / EC ); i ++ ) for ( let j = Math.floor( Math.min( z0, z1 ) / EC ); j <= Math.floor( Math.max( z0, z1 ) / EC ); j ++ ) {

				const key = i * 100003 + j; let c = EG.get( key ); if ( ! c ) EG.set( key, c = [] ); c.push( x0, z0, x1, z1 );

			}

		}

		// the carriageway across (px,pz) along the unit normal (ux,uz): [ left, right ] offsets, or null
		const R = 26;
		const across = ( px, pz, ux, uz ) => {

			const ts = [], seen = new Set();
			const ex = px + ux * R, ez = pz + uz * R, sx = px - ux * R, sz = pz - uz * R;
			for ( let i = Math.floor( Math.min( sx, ex ) / EC ); i <= Math.floor( Math.max( sx, ex ) / EC ); i ++ ) for ( let j = Math.floor( Math.min( sz, ez ) / EC ); j <= Math.floor( Math.max( sz, ez ) / EC ); j ++ ) {

				const c = EG.get( i * 100003 + j );
				if ( ! c ) continue;
				for ( let k = 0; k < c.length; k += 4 ) {

					const ax = c[ k ], az = c[ k + 1 ], bx = c[ k + 2 ], bz = c[ k + 3 ];
					const key = ax + ',' + az + ',' + bx + ',' + bz;
					if ( seen.has( key ) ) continue; seen.add( key );
					const dx = bx - ax, dz = bz - az, den = ux * dz - uz * dx;
					if ( Math.abs( den ) < 1e-9 ) continue;
					const qx = ax - px, qz = az - pz;
					const t = ( qx * dz - qz * dx ) / den, s = ( qx * uz - qz * ux ) / den;
					if ( s < 0 || s >= 1 || t < - R || t > R ) continue;
					ts.push( t );

				}

			}

			if ( ts.length < 2 || ts.length % 2 ) return null;
			ts.sort( ( a, b ) => a - b );
			let best = null, bd = 2.5;
			for ( let k = 0; k < ts.length; k += 2 ) {

				const a = ts[ k ], b = ts[ k + 1 ], d = a > 0 ? a : b < 0 ? - b : 0;
				if ( d < bd ) { bd = d; best = [ a, b ]; }

			}

			return best;

		};

		// one-way ground ways, chain segments in a grid (to find the other direction of the same road)
		const OG = new Map(), OC = 20;
		const ow = car.filter( r => r.oneway && r.type === 0 && r.kind <= 2 );
		ow.forEach( ( r, ri ) => { for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ];
			for ( let i = Math.floor( Math.min( PX[ a ], PX[ b ] ) / OC ); i <= Math.floor( Math.max( PX[ a ], PX[ b ] ) / OC ); i ++ ) for ( let j = Math.floor( Math.min( PZ[ a ], PZ[ b ] ) / OC ); j <= Math.floor( Math.max( PZ[ a ], PZ[ b ] ) / OC ); j ++ ) {

				const key = i * 100003 + j; let c = OG.get( key ); if ( ! c ) OG.set( key, c = [] ); c.push( ri, k );

			}

		} } );
		const owIndex = new Map( ow.map( ( r, i ) => [ r, i ] ) );
		// lateral offset (along u) of another one-way way running the other way inside [ a, b ], or null
		const partner = ( r, px, pz, tx, tz, ux, uz, a, b ) => {

			const me = owIndex.get( r );
			let best = null;
			for ( let i = Math.floor( ( px - R ) / OC ); i <= Math.floor( ( px + R ) / OC ); i ++ ) for ( let j = Math.floor( ( pz - R ) / OC ); j <= Math.floor( ( pz + R ) / OC ); j ++ ) {

				const c = OG.get( i * 100003 + j );
				if ( ! c ) continue;
				for ( let m = 0; m < c.length; m += 2 ) {

					if ( c[ m ] === me ) continue;
					const B = ow[ c[ m ] ], q0 = B.chain[ c[ m + 1 ] ], q1 = B.chain[ c[ m + 1 ] + 1 ];
					const ex = PX[ q1 ] - PX[ q0 ], ez = PZ[ q1 ] - PZ[ q0 ], el = Math.hypot( ex, ez );
					if ( el < 0.01 || ( ex * tx + ez * tz ) / el > - 0.8 ) continue;
					// where the normal line crosses this segment
					const den = ux * ez - uz * ex;
					if ( Math.abs( den ) < 1e-9 ) continue;
					const qx = PX[ q0 ] - px, qz = PZ[ q0 ] - pz;
					const t = ( qx * ez - qz * ex ) / den, s = ( qx * uz - qz * ux ) / den;
					if ( s < 0 || s > 1 || t < a - 0.5 || t > b + 0.5 || Math.abs( t ) < 0.8 ) continue;
					if ( best === null || Math.abs( t ) < Math.abs( best ) ) best = t;

				}

			}

			return best;

		};

		// every ground point of every car road: wanted offset along its normal, and width
		const want = new Map(); // point -> [ [ ux, uz, offset ], ... ]
		let moved = 0, widened = 0, measured = 0;
		const widths = [];
		for ( const r of car ) {

			if ( r.type !== 0 || r.kind > 2 || r.hw === 'service' || r.tram ) continue;
			const ch = r.chain, n = ch.length;
			if ( n < 2 ) continue;
			const S = [];
			for ( let k = 0; k < n; k ++ ) {

				const i = ch[ k ];
				if ( PTY[ i ] !== 0 ) { S.push( null ); continue; }
				const a = ch[ Math.max( 0, k - 1 ) ], b = ch[ Math.min( n - 1, k + 1 ) ];
				let tx = PX[ b ] - PX[ a ], tz = PZ[ b ] - PZ[ a ];
				const tl = Math.hypot( tx, tz ); if ( tl < 0.01 ) { S.push( null ); continue; }
				tx /= tl; tz /= tl;
				const ux = - tz, uz = tx;
				let sec = across( PX[ i ], PZ[ i ], ux, uz );
				if ( sec && r.oneway ) {

					const p = partner( r, PX[ i ], PZ[ i ], tx, tz, ux, uz, sec[ 0 ], sec[ 1 ] );
					if ( p !== null ) sec = p > 0 ? [ sec[ 0 ], p / 2 ] : [ p / 2, sec[ 1 ] ];

				}

				S.push( sec ? { ux, uz, off: ( sec[ 0 ] + sec[ 1 ] ) / 2, w: sec[ 1 ] - sec[ 0 ] } : null );

			}

			const ok = S.filter( Boolean );
			if ( ok.length < Math.max( 2, n * 0.4 ) ) continue;
			measured ++;
			const ws = ok.map( s => s.w ).sort( ( a, b ) => a - b ), med = ws[ Math.floor( ws.length / 2 ) ];
			// junction mouths, bus bays and other roads across: far from the way's usual width
			for ( let k = 0; k < n; k ++ ) if ( S[ k ] && ( S[ k ].w > med * 1.3 + 0.5 || S[ k ].w < med * 0.7 - 0.5 || Math.abs( S[ k ].off ) > 4.5 ) ) S[ k ] = null;
			const good = S.filter( Boolean );
			if ( good.length < Math.max( 2, n * 0.3 ) ) continue;
			const w = good.map( s => s.w ).sort( ( a, b ) => a - b )[ Math.floor( good.length / 2 ) ];
			if ( w >= 2.4 && w <= 32 && ! r.wt ) { if ( Math.abs( w - r.width ) > 0.3 ) widened ++; widths.push( [ r.width, w ] ); r.width = Math.round( w * 10 ) / 10; r.wt = 1; r.tarW = 1; }
			// offsets: median of five, gaps bridged from the nearest measured points
			const off = S.map( ( s, k ) => {

				const L = [];
				for ( let q = Math.max( 0, k - 2 ); q <= Math.min( n - 1, k + 2 ); q ++ ) if ( S[ q ] ) L.push( S[ q ].off );
				if ( ! L.length ) return null;
				L.sort( ( a, b ) => a - b ); return L[ Math.floor( L.length / 2 ) ];

			} );
			for ( let k = 0; k < n; k ++ ) {

				if ( off[ k ] === null ) {

					let a = k - 1, b = k + 1;
					while ( a >= 0 && off[ a ] === null ) a --;
					while ( b < n && off[ b ] === null ) b ++;
					const oa = a >= 0 ? off[ a ] : null, ob = b < n ? off[ b ] : null;
					if ( oa === null && ob === null ) continue;
					off[ k ] = oa === null ? ob : ob === null ? oa : oa + ( ob - oa ) * ( k - a ) / ( b - a );

				}

				const i = ch[ k ];
				if ( PTY[ i ] !== 0 ) continue;
				const a = ch[ Math.max( 0, k - 1 ) ], b = ch[ Math.min( n - 1, k + 1 ) ];
				let tx = PX[ b ] - PX[ a ], tz = PZ[ b ] - PZ[ a ];
				const tl = Math.hypot( tx, tz ) || 1;
				let L = want.get( i ); if ( ! L ) want.set( i, L = [] );
				L.push( [ - tz / tl, tx / tl, off[ k ] ] );

			}

		}

		// each point moves by d with d.u = offset for every road through it (least squares, a little damped), at most 4.5 m
		const D = [];
		for ( const [ i, L ] of want ) {

			let a = 0.05, b = 0, c = 0.05, e = 0, f = 0;
			for ( const [ ux, uz, o ] of L ) { a += ux * ux; b += ux * uz; c += uz * uz; e += ux * o; f += uz * o; }
			const det = a * c - b * b;
			let dx = ( c * e - b * f ) / det, dz = ( a * f - b * e ) / det;
			const dl = Math.hypot( dx, dz ); if ( dl > 4.5 ) { dx *= 4.5 / dl; dz *= 4.5 / dl; }
			D.push( [ i, dx, dz ] );

		}

		for ( const [ i, dx, dz ] of D ) { if ( Math.hypot( dx, dz ) > 0.2 ) moved ++; PX[ i ] += dx; PZ[ i ] += dz; PT[ i ] = terrain( PX[ i ], PZ[ i ] ); }
		const big = widths.filter( ( [ o, w ] ) => w > o * 1.25 ).length;
		console.log( 'base map: ways measured', measured, 'width changed', widened, '(wider by over 25 %:', big + ')', 'points moved', moved, 'of', want.size );


	}

		const NP = PX.length;
	for ( let i = 0; i < NP; i ++ ) PH[ i ] = PT[ i ];
	// tunnel mouths stay where the terrain is: the street outside is never dug down to meet a tunnel
	for ( const r of car ) if ( r.type === 2 ) for ( const i of r.chain ) if ( PTY[ i ] === 0 ) PF[ i ] = 3;
	const relaxFree = () => {

		// bridge and tunnel points without a measured height: straight between their neighbours
		const free = [];
		for ( let i = 0; i < NP; i ++ ) if ( PTY[ i ] !== 0 && ! PF[ i ] ) free.push( i );
		for ( let it = 0; it < 4000; it ++ ) {

			let md = 0;
			for ( const i of free ) {

				const A = adj[ i ];
				let sum = 0, w = 0;
				for ( let k = 0; k < A.length; k += 2 ) { sum += PH[ A[ k ] ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; }
				if ( ! w ) continue;
				const d = sum / w - PH[ i ];
				PH[ i ] += 1.9 * d;
				if ( Math.abs( d ) > md ) md = Math.abs( d );

			}

			if ( md < 0.002 ) break;

		}

	};

	const smoothGround = () => {

		for ( let it = 0; it < 25; it ++ ) for ( let i = 0; i < NP; i ++ ) {

			if ( PTY[ i ] !== 0 || PF[ i ] ) continue;
			const A = adj[ i ];
			let sum = 0, w = 0;
			for ( let k = 0; k < A.length; k += 2 ) { sum += PH[ A[ k ] ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; }
			if ( w ) PH[ i ] = ramp && ramp[ i ] ? 0.3 * sum / w + 0.7 * PT[ i ] : 0.62 * sum / w + 0.38 * PT[ i ];

		}

	};

	const GMAX = 0.08, GMAJOR = 0.06; // steepest ground road; on the big roads (motorway to secondary) 6 %, so a ramp up to a bridge is long and even
	let PMAJ = null;
	const limitGrade = () => {

		// a ground point may not be steeper than 8 % against its neighbours; measured points and decks do not move.
		// Work list: only the points around a violation are looked at again.
		if ( ! PMAJ ) { PMAJ = new Uint8Array( NP ); for ( const r of car ) if ( r.kind === 1 && r.chain ) for ( const p of r.chain ) PMAJ[ p ] = 1; }
		let q = Array.from( { length: NP }, ( _, i ) => i );
		const inQ = new Uint8Array( NP );
		for ( let it = 0; it < 600 && q.length; it ++ ) {

			const nq = [];
			for ( const i of q ) {

				inQ[ i ] = 0;
				const A = adj[ i ], mi = PTY[ i ] === 0 && ! PF[ i ];
				for ( let k = 0; k < A.length; k += 2 ) {

					const j = A[ k ], mj = PTY[ j ] === 0 && ! PF[ j ];
					if ( ! mi && ! mj ) continue;
					const lim = ( PMAJ[ i ] && PMAJ[ j ] ? GMAJOR : GMAX ) * A[ k + 1 ], d = PH[ i ] - PH[ j ];
					if ( Math.abs( d ) <= lim + 0.005 ) continue;
					const ex = ( Math.abs( d ) - lim ) * Math.sign( d );
					if ( mi && mj ) { PH[ i ] -= ex / 2; PH[ j ] += ex / 2; } else if ( mi ) PH[ i ] -= ex; else PH[ j ] += ex;
					if ( ! inQ[ i ] ) { inQ[ i ] = 1; nq.push( i ); }
					if ( ! inQ[ j ] ) { inQ[ j ] = 1; nq.push( j ); }

				}

			}

			q = nq;

		}

	};

	const solve = () => { relaxFree(); smoothGround(); relaxFree(); for ( let k = 0; k < 6; k ++ ) { limitGrade(); relaxFree(); } limitGrade(); };

	// measured deck heights. First from the surface model: every point of a bridge way, cleaned of what is not the deck
	// (another deck overhead, a lorry: a point far from the median of its neighbours along the way), lightly smoothed.
	let measured = 0, fromDsm = 0, ramp = null;
	const byDsm = new Uint8Array( NP );
	if ( DSM.size ) for ( const r of car ) {

		if ( r.type !== 1 ) continue;
		const ch = r.chain, n = ch.length;
		const v = ch.map( ( i, k ) => { const a = ch[ Math.max( 0, k - 1 ) ], b = ch[ Math.min( n - 1, k + 1 ) ], tx = PX[ b ] - PX[ a ], tz = PZ[ b ] - PZ[ a ], l = Math.hypot( tx, tz ) || 1; return dsmRoad( PX[ i ], PZ[ i ], tx / l, tz / l, r.width / 2 ); } );
		const ok = v.map( ( y, k ) => {

			if ( y !== y || y < PT[ ch[ k ] ] - 1.5 ) return false;
			const L = [];
			for ( let q = Math.max( 0, k - 3 ); q <= Math.min( n - 1, k + 3 ); q ++ ) if ( v[ q ] === v[ q ] ) L.push( v[ q ] );
			L.sort( ( a, b ) => a - b );
			return Math.abs( y - L[ L.length >> 1 ] ) < 0.9;

		} );
		const good = ok.filter( Boolean ).length;
		if ( good < Math.max( 2, n * 0.6 ) ) continue;
		// the deck is one even surface: no step from one good point to the next
		let even = true, last = - 1;
		for ( let k = 0; k < n; k ++ ) { if ( ! ok[ k ] ) continue; if ( last >= 0 ) { let d = 0; for ( let q = last; q < k; q ++ ) d += Math.hypot( PX[ ch[ q + 1 ] ] - PX[ ch[ q ] ], PZ[ ch[ q + 1 ] ] - PZ[ ch[ q ] ] ); if ( Math.abs( v[ k ] - v[ last ] ) > 0.09 * d + 0.3 ) even = false; } last = k; }
		if ( ! even ) continue;
		let y = v.slice();
		for ( let pass = 0; pass < 4; pass ++ ) y = y.map( ( h, k ) => k > 0 && k < n - 1 && ok[ k ] && ok[ k - 1 ] && ok[ k + 1 ] ? ( y[ k - 1 ] + 2 * h + y[ k + 1 ] ) / 4 : h );
		r.dsm = 1; fromDsm ++;
		for ( let k = 0; k < n; k ++ ) { const i = ch[ k ]; byDsm[ i ] = 1; if ( ok[ k ] ) { PH[ i ] = PF[ i ] === 1 ? ( PH[ i ] + y[ k ] ) / 2 : y[ k ]; if ( PF[ i ] !== 1 ) measured ++; PF[ i ] = 1; } }

	}

	console.log( 'bridge ways with their deck read from the surface model', fromDsm, 'of', car.filter( r => r.type === 1 ).length );
	// Otherwise: the tops of the 3D structures under the points of bridge ways
	const cand = new Map();
	for ( let i = 0; i < NP; i ++ ) {

		if ( ! PB[ i ] || byDsm[ i ] ) continue;
		const c = structTops( PX[ i ], PZ[ i ] ).filter( h => h > PT[ i ] + 0.5 );
		if ( ! c.length ) continue;
		if ( Math.max( ...c ) - Math.min( ...c ) < 1 ) { PH[ i ] = c.reduce( ( a, b ) => a + b ) / c.length; PF[ i ] = 1; measured ++; } else cand.set( i, c );

	}

	// The way up to a bridge. The smoothed terrain wears an embankment down by a metre or two, so the road came to the
	// deck too low and climbed the last metres at the steepest grade allowed: a kink at the end of every viaduct.
	// Within 250 m of a measured deck the road follows the terrain as measured on its own centre line (never lower than before).
	{

		let lifted = 0;
		const seen = new Uint8Array( NP );
		ramp = new Uint8Array( NP );
		const ptW = new Float32Array( NP );
		for ( const r of car ) for ( const i of r.chain ) ptW[ i ] = ptW[ i ] ? Math.min( ptW[ i ], r.width ) : r.width;
		// The streets around a bridge, those that pass under it too: where the surface model and the terrain model agree that
		// this is the ground (within 1.2 m: not a deck overhead, not a tree crown), the road takes the surface model's height.
		// The 5 m terrain, smoothed, spreads the banks of a railway into the cutting between them: under the Ülemiste railway
		// viaduct it had the street at 39 to 40 m, where the street really dips to 37.3 m. Under the deck itself there is no
		// reading; those points are laid straight between their neighbours further down.
		if ( DSM.size ) for ( let i = 0; i < NP; i ++ ) {

			if ( PTY[ i ] !== 0 || PF[ i ] || dsmAt( PX[ i ], PZ[ i ] ) !== dsmAt( PX[ i ], PZ[ i ] ) ) continue;
			const A = adj[ i ]; if ( ! A.length ) continue;
			let tx = PX[ A[ 0 ] ] - PX[ i ], tz = PZ[ A[ 0 ] ] - PZ[ i ]; const tl = Math.hypot( tx, tz ) || 1;
			const ds = dsmRoad( PX[ i ], PZ[ i ], tx / tl, tz / tl, ( ptW[ i ] || 6 ) / 2 );
			seen[ i ] = 1;
			if ( ds === ds && Math.abs( ds - terrainRaw( PX[ i ], PZ[ i ] ) ) < 1.2 ) { if ( Math.abs( ds - PT[ i ] ) > 0.1 ) lifted ++; PT[ i ] = ds; PH[ i ] = ds; ramp[ i ] = 1; }

		}

		for ( let i = 0; i < NP; i ++ ) {

			if ( PF[ i ] !== 1 ) continue;
			const q = [ i ], dist = new Map( [ [ i, 0 ] ] ), acc = new Map( [ [ i, [ PH[ i ], 0 ] ] ] );
			while ( q.length ) {

				const a = q.shift(), A = adj[ a ];
				for ( let k = 0; k < A.length; k += 2 ) {

					const b = A[ k ], db = dist.get( a ) + A[ k + 1 ];
					if ( db > 320 || PTY[ b ] !== 0 || PF[ b ] || ( dist.has( b ) && dist.get( b ) <= db ) ) continue;
					dist.set( b, db ); q.push( b );
					// The ramp as the surface model has it, followed outwards from the deck: a height is taken only while it
					// continues the road so far (10 % at most since the last good point, which may be up to 45 m back: a bus,
					// a tree crown or another deck overhead hides the road for a while and is never mistaken for it).
					const tx = PX[ b ] - PX[ a ], tz = PZ[ b ] - PZ[ a ], tl = Math.hypot( tx, tz ) || 1, from = acc.get( a );
					const ds = from === undefined ? NaN : dsmRoad( PX[ b ], PZ[ b ], tx / tl, tz / tl, ( ptW[ b ] || 6 ) / 2, from[ 0 ] );
					const gap = from ? from[ 1 ] + A[ k + 1 ] : 0;
					const isRoad = ds === ds && Math.abs( ds - from[ 0 ] ) <= 0.1 * gap + 0.35;
					if ( isRoad ) acc.set( b, [ ds, 0 ] ); else if ( from && gap < 45 ) acc.set( b, [ from[ 0 ], gap ] );
					if ( ramp[ b ] ) { acc.set( b, [ PT[ b ], 0 ] ); continue; }
					if ( seen[ b ] && ! isRoad ) continue;
					seen[ b ] = 1;
					if ( isRoad ) { if ( Math.abs( ds - PT[ b ] ) > 0.1 ) lifted ++; PT[ b ] = ds; PH[ b ] = ds; ramp[ b ] = 1; continue; }
					const raw = terrainRaw( PX[ b ], PZ[ b ] );
					if ( raw > PT[ b ] + 0.1 ) { PT[ b ] = Math.min( raw, PT[ b ] + 5 ); PH[ b ] = Math.max( PH[ b ], PT[ b ] ); lifted ++; }

				}

			}

		}

		// A stretch the surface model lost (hidden for a while) between measured ramp and the rest of the road: straight
		// between its neighbours, not down on a terrain model that may be older than the ramp.
		{

			const lost = [];
			for ( let i = 0; i < NP; i ++ ) if ( seen[ i ] && ! ramp[ i ] && ! PF[ i ] ) { const A = adj[ i ]; let near = false; for ( let k = 0; k < A.length; k += 2 ) if ( ramp[ A[ k ] ] || PF[ A[ k ] ] === 1 ) near = true; if ( near ) lost.push( i ); }
			// ... and the points after them, up to 45 m of road in all
			const L = new Map( lost.map( i => [ i, 0 ] ) ), q = lost.slice();
			while ( q.length ) { const a = q.shift(), A = adj[ a ]; for ( let k = 0; k < A.length; k += 2 ) { const b = A[ k ], d = L.get( a ) + A[ k + 1 ]; if ( d > 45 || ! seen[ b ] || ramp[ b ] || PF[ b ] || PTY[ b ] !== 0 || ( L.has( b ) && L.get( b ) <= d ) ) continue; L.set( b, d ); q.push( b ); } }
			const F = [ ...L.keys() ], was = new Map( F.map( i => [ i, PT[ i ] ] ) );
			for ( let it = 0; it < 400; it ++ ) { let md = 0; for ( const i of F ) { const A = adj[ i ]; let sum = 0, w = 0; for ( let k = 0; k < A.length; k += 2 ) { sum += PT[ A[ k ] ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; } const d = sum / w - PT[ i ]; PT[ i ] += 1.8 * d * 0.5; md = Math.max( md, Math.abs( d ) ); } if ( md < 0.003 ) break; }
			// ... but only where the terrain model cannot be right: under a deck (it has no ground points there and bridges the
			// cutting from bank to bank), or more than 1.2 m off what the measured neighbours say (older than the ramp).
			// Under a row of trees the terrain model is the better guide and stays.
			const SB = []; try { for ( const b of JSON.parse( readFileSync( new URL( '../src/structures-data.json', import.meta.url ), 'utf8' ) ).b ) { const O = b.o0 || b.o; SB.push( [ Math.min( ...O.map( p => p[ 0 ] ) ) - 3, Math.min( ...O.map( p => p[ 1 ] ) ) - 3, Math.max( ...O.map( p => p[ 0 ] ) ) + 3, Math.max( ...O.map( p => p[ 1 ] ) ) + 3 ] ); } } catch ( e ) { /* no railway viaducts */ }
			const deckSeg = new Map();
			for ( const r of car ) if ( r.type === 1 ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) { const a = r.chain[ k ], b = r.chain[ k + 1 ], key = Math.floor( ( PX[ a ] + PX[ b ] ) / 2 / 30 ) + ',' + Math.floor( ( PZ[ a ] + PZ[ b ] ) / 2 / 30 ); let c = deckSeg.get( key ); if ( ! c ) deckSeg.set( key, c = [] ); c.push( a, b, r.width / 2 + 2.5 ); }
			const underDeck = i => {

				const x = PX[ i ], z = PZ[ i ];
				for ( const q of SB ) if ( x > q[ 0 ] && x < q[ 2 ] && z > q[ 1 ] && z < q[ 3 ] ) return true;
				for ( let gx = - 1; gx <= 1; gx ++ ) for ( let gz = - 1; gz <= 1; gz ++ ) { const c = deckSeg.get( ( Math.floor( x / 30 ) + gx ) + ',' + ( Math.floor( z / 30 ) + gz ) ); if ( c ) for ( let m = 0; m < c.length; m += 3 ) { const a = c[ m ], b = c[ m + 1 ]; if ( a === i || b === i || PH[ a ] < PT[ i ] + 2.5 ) continue; const dx = PX[ b ] - PX[ a ], dz = PZ[ b ] - PZ[ a ], l2 = dx * dx + dz * dz || 1, t = Math.max( 0, Math.min( 1, ( ( x - PX[ a ] ) * dx + ( z - PZ[ a ] ) * dz ) / l2 ) ); if ( Math.hypot( x - PX[ a ] - dx * t, z - PZ[ a ] - dz * t ) < c[ m + 2 ] ) return true; } }
				return false;

			};
			let laid = 0;
			const lay = new Set();
			for ( const i of F ) { if ( underDeck( i ) || Math.abs( PT[ i ] - terrainRaw( PX[ i ], PZ[ i ] ) ) > 1.2 ) { PH[ i ] = PT[ i ]; lay.add( i ); laid ++; } else PT[ i ] = was.get( i ); }
			// The others keep the terrain model's shape, shifted by what the measured points beside them say the terrain model
			// is off by there (a few decimetres: it is smoothed), fading out along the road: no step where the two meet.
			{

				const G = F.filter( i => ! lay.has( i ) ), dl = new Map( G.map( i => [ i, 0 ] ) );
				const off = j => dl.has( j ) ? dl.get( j ) : ramp[ j ] || lay.has( j ) ? PT[ j ] - terrain( PX[ j ], PZ[ j ] ) : PF[ j ] === 1 ? null : 0;
				for ( let it = 0; it < 300; it ++ ) { let md = 0; for ( const i of G ) { const A = adj[ i ]; let sum = 0, w = 0; for ( let k = 0; k < A.length; k += 2 ) { const o = off( A[ k ] ); if ( o === null ) continue; sum += Math.max( - 1.5, Math.min( 1.5, o ) ) / A[ k + 1 ]; w += 1 / A[ k + 1 ]; } if ( ! w ) continue; const d = sum / w - dl.get( i ); dl.set( i, dl.get( i ) + 0.9 * d ); md = Math.max( md, Math.abs( d ) ); } if ( md < 0.003 ) break; }
				for ( const i of G ) { PT[ i ] = was.get( i ) + dl.get( i ); PH[ i ] = PT[ i ]; }

			}

			for ( const i of lay ) ramp[ i ] = 1;

			// Headroom under the railway viaducts. Their decks are measured (the median of the surface model over the outline);
			// the street under one is hidden from the lidar, and laid straight between its neighbours it can come out too
			// high: at Järve the street dips 3 m into an underpass within 40 m of the bridge. So under a railway deck the
			// street lies at least 4.5 m below the underside (the top less 1.6 m of track bed and slab), and comes up from
			// there at 6 % at most.
			try {

				let dug = 0;
				for ( const b of JSON.parse( readFileSync( new URL( '../src/structures-data.json', import.meta.url ), 'utf8' ) ).b ) {

					const O = b.o0 || b.o, x0 = Math.min( ...O.map( p => p[ 0 ] ) ), x1 = Math.max( ...O.map( p => p[ 0 ] ) ), z0 = Math.min( ...O.map( p => p[ 1 ] ) ), z1 = Math.max( ...O.map( p => p[ 1 ] ) );
					const inO = ( x, z ) => { let c = false; for ( let i = 0, j = O.length - 1; i < O.length; j = i ++ ) if ( ( O[ i ][ 1 ] > z ) !== ( O[ j ][ 1 ] > z ) && x < ( O[ j ][ 0 ] - O[ i ][ 0 ] ) * ( z - O[ i ][ 1 ] ) / ( O[ j ][ 1 ] - O[ i ][ 1 ] ) + O[ i ][ 0 ] ) c = ! c; return c; };
					const tops = []; let low = Infinity;
					for ( let x = x0; x <= x1; x += 1 ) for ( let z = z0; z <= z1; z += 1 ) if ( inO( x, z ) ) { const q = dsmAt( x, z ); if ( q === q ) tops.push( q ); low = Math.min( low, terrain( x, z ) ); }
					if ( tops.length < 20 ) continue;
					tops.sort( ( a, c ) => a - c );
					const top = tops[ tops.length >> 1 ];
					if ( top - low < 3.5 || top - low > 16 ) continue;
					const limit = top - 1.6 - 4.5, q = [], D = new Map();
					for ( let i = 0; i < NP; i ++ ) if ( PTY[ i ] === 0 && PX[ i ] > x0 - 2 && PX[ i ] < x1 + 2 && PZ[ i ] > z0 - 2 && PZ[ i ] < z1 + 2 && PF[ i ] !== 1 && ( inO( PX[ i ], PZ[ i ] ) ) ) { D.set( i, 0 ); q.push( i ); }
					while ( q.length ) {

						const a = q.shift(), lim = limit + 0.06 * D.get( a );
						if ( PT[ a ] > lim + 0.02 ) { PT[ a ] = lim; PH[ a ] = lim; ramp[ a ] = 1; dug ++; } else if ( D.get( a ) > 0 ) continue; // from here on the street is low enough by itself
						const A = adj[ a ];
						for ( let k = 0; k < A.length; k += 2 ) { const c = A[ k ], d = D.get( a ) + A[ k + 1 ]; if ( d > 120 || PTY[ c ] !== 0 || PF[ c ] === 1 || ( D.has( c ) && D.get( c ) <= d ) ) continue; D.set( c, d ); q.push( c ); }

					}

				}

				console.log( 'street points lowered for headroom under railway viaducts', dug );

			} catch ( e ) { console.log( 'no railway viaducts', String( e ) ); }
			console.log( 'road points the surface model lost (under a deck, or the terrain model is older than the ramp), laid straight between their neighbours', laid, 'of', F.length );

		}

		// the measured ramp, evened out along the road (the surface model has a few centimetres of noise from point to point)
		for ( let pass = 0; pass < 4; pass ++ ) {

			const nv = new Map();
			for ( let i = 0; i < NP; i ++ ) {

				if ( ! ramp[ i ] ) continue;
				const A = adj[ i ]; let sum = 0, w = 0;
				for ( let k = 0; k < A.length; k += 2 ) { const j = A[ k ]; if ( ! ramp[ j ] && PF[ j ] !== 1 ) continue; sum += PT[ j ] !== undefined && ramp[ j ] ? PT[ j ] : PH[ j ]; w ++; }
				if ( w >= 2 ) nv.set( i, 0.5 * PT[ i ] + 0.5 * sum / w );

			}

			for ( const [ i, y ] of nv ) { PT[ i ] = y; PH[ i ] = y; }

		}

		// the joint between a deck and its ramp: the last deck point is read at the expansion joint, between two surfaces
		for ( let pass = 0; pass < 2; pass ++ ) for ( const r of car ) {

			if ( ! r.dsm ) continue;
			for ( const e of [ r.chain[ 0 ], r.chain[ r.chain.length - 1 ] ] ) {

				if ( PTY[ e ] !== 0 || PF[ e ] !== 1 ) continue;
				const A = adj[ e ]; let sum = 0, w = 0, n = 0;
				for ( let k = 0; k < A.length; k += 2 ) { const j = A[ k ]; if ( ! ramp[ j ] && PF[ j ] !== 1 ) continue; sum += PH[ j ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; n ++; }
				if ( n >= 2 && Math.abs( sum / w - PH[ e ] ) < 0.5 ) PH[ e ] = 0.4 * PH[ e ] + 0.6 * sum / w;

			}

		}

		console.log( 'road points near bridges put on the measured embankment', lifted );

	}

	// Tunnel approaches. A street tunnel is reached through a cutting between retaining walls (Ülemiste: Peterburi tee dives
	// under the railway, Tartu mnt and Järvevana tee). The mouth used to be pinned to the terrain, so the tunnel ran a few
	// metres under the surface, the ground was cut open over it and the cars on the roads above ran into its walls. Now each
	// approach takes the surface model's height outwards from the mouth while the reading continues the road and lies below
	// the terrain (the cutting); the mouth sits on the cutting's floor.
	const trench = new Uint8Array( NP ), mouthY = new Map();
	if ( DSM.size ) {

		const ptW = new Float32Array( NP );
		for ( const r of car ) for ( const i of r.chain ) ptW[ i ] = ptW[ i ] ? Math.min( ptW[ i ], r.width ) : r.width;
		const mouths = new Set();
		for ( const r of car ) if ( r.type === 2 ) for ( const e of [ r.chain[ 0 ], r.chain[ r.chain.length - 1 ] ] ) if ( PTY[ e ] === 0 ) mouths.add( e );
		let cut = 0, pts = 0;
		for ( const m of mouths ) {

			const A0 = adj[ m ];
			for ( let k0 = 0; k0 < A0.length; k0 += 2 ) {

				let prev = m, cur = A0[ k0 ], dist = A0[ k0 + 1 ];
				if ( PTY[ cur ] !== 0 ) continue;
				const list = [];
				for ( let step = 0; step < 60 && cur !== undefined; step ++ ) {

					const tx = PX[ cur ] - PX[ prev ], tz = PZ[ cur ] - PZ[ prev ], tl = Math.hypot( tx, tz ) || 1;
					const last = list.length ? list[ list.length - 1 ][ 1 ] : undefined;
					const ds = dsmRoad( PX[ cur ], PZ[ cur ], tx / tl, tz / tl, ( ptW[ cur ] || 7 ) / 2, last );
					if ( ds !== ds || last !== undefined && Math.abs( ds - last ) > 0.1 * tl + 0.35 ) break;
					list.push( [ cur, ds, dist ] );
					if ( ds > terrain( PX[ cur ], PZ[ cur ] ) - 0.4 ) break; // out of the cutting
					// on along the road: the straightest next ground point
					let next, bc = - 2;
					const A = adj[ cur ];
					for ( let k = 0; k < A.length; k += 2 ) {

						const b = A[ k ]; if ( b === prev || PTY[ b ] !== 0 ) continue;
						const c = ( ( PX[ b ] - PX[ cur ] ) * tx + ( PZ[ b ] - PZ[ cur ] ) * tz ) / tl / ( A[ k + 1 ] || 1 );
						if ( c > bc && c > 0.7 ) { bc = c; next = b; }

					}

					if ( next === undefined ) break;
					dist += Math.hypot( PX[ next ] - PX[ cur ], PZ[ next ] - PZ[ cur ] );
					prev = cur; cur = next;

				}

				// a real cutting: the first readings at least 1.5 m under the terrain
				if ( list.length < 2 || terrain( PX[ list[ 0 ][ 0 ] ], PZ[ list[ 0 ][ 0 ] ] ) - list[ 0 ][ 1 ] < 1.5 ) continue;
				for ( const [ i, y ] of list ) { PT[ i ] = y; PH[ i ] = y; PF[ i ] = 1; trench[ i ] = 1; pts ++; }
				// the mouth: the cutting's floor carried on to it
				const [ , y1, d1 ] = list[ 0 ], [ , y2, d2 ] = list[ 1 ];
				const g = Math.max( - 0.08, Math.min( 0.08, ( y1 - y2 ) / Math.max( 1, d2 - d1 ) ) );
				const ym = y1 + g * d1;
				mouthY.set( m, mouthY.has( m ) ? Math.min( mouthY.get( m ), ym ) : ym );
				cut ++;

			}

		}

		for ( const [ m, y ] of mouthY ) { PT[ m ] = y; PH[ m ] = y; PF[ m ] = 1; trench[ m ] = 1; }
		console.log( 'tunnel approaches in a cutting (surface model)', cut, 'points', pts, 'mouths moved down', mouthY.size );

	}

	solve();
	// stacked structures: the top closest to the first solution
	for ( const [ i, c ] of cand ) { PH[ i ] = c.reduce( ( a, b ) => Math.abs( b - PH[ i ] ) < Math.abs( a - PH[ i ] ) ? b : a ); PF[ i ] = 1; measured ++; }
	// a measured point that would need a wall to reach its neighbours is a wrong match (another structure): let it go
	for ( let pass = 0; pass < 3; pass ++ ) for ( let i = 0; i < NP; i ++ ) {

		if ( ! PF[ i ] ) continue;
		const A = adj[ i ];
		for ( let k = 0; k < A.length; k += 2 ) if ( PF[ A[ k ] ] && Math.abs( PH[ i ] - PH[ A[ k ] ] ) > 0.14 * A[ k + 1 ] + 0.3 ) { PF[ i ] = 0; PF[ A[ k ] ] = 0; measured -= 2; }

	}

	solve();

	// headroom: a bridge clears the road under it by 5.2 m, a tunnel stays 5.5 m under the road above it
	const segGrid = new Map(), SG = 50;
	car.forEach( ( r, ri ) => { for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

		const a = r.chain[ k ], b = r.chain[ k + 1 ];
		for ( let gx = Math.floor( Math.min( PX[ a ], PX[ b ] ) / SG ); gx <= Math.floor( Math.max( PX[ a ], PX[ b ] ) / SG ); gx ++ ) for ( let gz = Math.floor( Math.min( PZ[ a ], PZ[ b ] ) / SG ); gz <= Math.floor( Math.max( PZ[ a ], PZ[ b ] ) / SG ); gz ++ ) {

			const key = gx + ',' + gz;
			if ( ! segGrid.has( key ) ) segGrid.set( key, [] );
			segGrid.get( key ).push( a, b, ri );

		}

	} } );
	let raisedN = 0, loweredN = 0, tight = 0;
	// Top of the deck to the road under it: the slab is 0.9 m thick, so 4.6 m leaves 3.7 m of air. (It was 5.0 m, and with the
	// decks read 2 m too low the roads under real bridges were dug into pits.)
	const HEAD = 4.6;
	const dug = new Float32Array( NP ), dug0 = new Float32Array( NP ).fill( NaN ); // how far a road point was cut down, and its height before
	const dugFrom = ( i, was ) => { if ( dug0[ i ] !== dug0[ i ] ) dug0[ i ] = was; return dug0[ i ]; };
	const headroom = () => {

		let changed = 0;
		for ( const r of car ) {

			if ( r.type === 0 ) continue;
			const own = new Set( r.chain );
			for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

				const a = r.chain[ k ], b = r.chain[ k + 1 ];
				const S = segGrid.get( Math.floor( ( PX[ a ] + PX[ b ] ) / 2 / SG ) + ',' + Math.floor( ( PZ[ a ] + PZ[ b ] ) / 2 / SG ) );
				if ( ! S ) continue;
				for ( let q = 0; q < S.length; q += 3 ) {

					const c = S[ q ], d = S[ q + 1 ], o = car[ S[ q + 2 ] ];
					if ( o === r || o.type === r.type || own.has( c ) || own.has( d ) ) continue;
					const t = segX( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], PX[ c ], PZ[ c ], PX[ d ], PZ[ d ] );
					if ( t === null ) continue;
					const mine = PH[ a ] + ( PH[ b ] - PH[ a ] ) * t;
					const u = ( () => { const dx = PX[ d ] - PX[ c ], dz = PZ[ d ] - PZ[ c ], l2 = dx * dx + dz * dz || 1; return Math.max( 0, Math.min( 1, ( ( PX[ a ] + ( PX[ b ] - PX[ a ] ) * t - PX[ c ] ) * dx + ( PZ[ a ] + ( PZ[ b ] - PZ[ a ] ) * t - PZ[ c ] ) * dz ) / l2 ) ); } )();
					const other = PH[ c ] + ( PH[ d ] - PH[ c ] ) * u;
					if ( r.type === 1 && o.type !== 1 && mine - other < HEAD ) {

						// a measured deck stays where it is: the road under it is cut down instead (the smoothed terrain fills real cuttings)
						if ( PF[ a ] === 1 || PF[ b ] === 1 ) { for ( const i of [ c, d ] ) if ( PTY[ i ] !== 1 && PF[ i ] !== 1 && PF[ i ] !== 3 ) { const was = PH[ i ]; PH[ i ] = Math.max( PT[ i ] - ( byDsm[ a ] || byDsm[ b ] ? 6 : 3 ), Math.min( PH[ i ], mine - HEAD - 0.2 ) ); /* under a deck read from the lidar the street may dip up to 6 m (an underpass hidden from the lidar), under a guessed one 3 m */ dug[ i ] = Math.max( dug[ i ], dugFrom( i, was ) - PH[ i ] ); PF[ i ] = 2; changed ++; loweredN ++; } }
						else for ( const i of [ a, b ] ) if ( PTY[ i ] === 1 ) { PH[ i ] = Math.max( PH[ i ], other + HEAD + 0.2 ); PF[ i ] = 2; changed ++; raisedN ++; }

					} else if ( r.type === 2 && other - mine < 5.3 ) {

						for ( const i of [ a, b ] ) if ( PTY[ i ] === 2 ) { PH[ i ] = Math.min( PH[ i ], other - 5.5 ); PF[ i ] = 2; changed ++; loweredN ++; }

					}

				}

			}

		}

		return changed;

	};

	for ( let round = 0; round < 4; round ++ ) { if ( ! headroom() ) break; solve(); }
	// A tunnel stays under the ground: at least COVER below the terrain over it (the box is 5 m high), except where it
	// cannot get down from its mouth at 7 %. The free points of a tunnel hang straight between their mouths and are held
	// down by that limit (a chain over a ceiling: straight where it can, along the limit where it must).
	{

		const COVER = 6.4, cap = new Float32Array( NP ).fill( NaN ), md = new Float32Array( NP ).fill( 1e9 ), my = new Float32Array( NP );
		const tun = [];
		for ( let i = 0; i < NP; i ++ ) if ( PTY[ i ] === 2 ) tun.push( i );
		// distance from the nearest mouth through the tunnel, and that mouth's height
		const q = [];
		for ( let i = 0; i < NP; i ++ ) {

			if ( PTY[ i ] !== 0 ) continue;
			const A = adj[ i ];
			for ( let k = 0; k < A.length; k += 2 ) if ( PTY[ A[ k ] ] === 2 ) { md[ i ] = 0; my[ i ] = PH[ i ]; q.push( i ); break; }

		}

		while ( q.length ) {

			const a = q.shift(), A = adj[ a ];
			for ( let k = 0; k < A.length; k += 2 ) { const b = A[ k ], d = md[ a ] + A[ k + 1 ]; if ( PTY[ b ] !== 2 || d >= md[ b ] ) continue; md[ b ] = d; my[ b ] = my[ a ]; q.push( b ); }

		}

		let held = 0;
		for ( const i of tun ) if ( md[ i ] < 1e9 ) cap[ i ] = Math.max( PT[ i ] - COVER, my[ i ] - 0.07 * md[ i ] );
		for ( let it = 0; it < 3000; it ++ ) {

			let mv = 0;
			for ( const i of tun ) {

				if ( PF[ i ] === 1 ) continue;
				const A = adj[ i ];
				let sum = 0, w = 0;
				for ( let k = 0; k < A.length; k += 2 ) { sum += PH[ A[ k ] ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; }
				if ( ! w ) continue;
				let y = sum / w;
				if ( cap[ i ] === cap[ i ] && y > cap[ i ] ) y = cap[ i ];
				if ( PF[ i ] === 2 ) y = Math.min( y, PH[ i ] ); // held under a road above (headroom)
				mv = Math.max( mv, Math.abs( y - PH[ i ] ) );
				PH[ i ] = y;

			}

			if ( mv < 0.002 ) break;

		}

		for ( const i of tun ) if ( cap[ i ] === cap[ i ] && PH[ i ] > cap[ i ] - 0.05 ) held ++;
		console.log( 'tunnel points', tun.length, 'held down by the ground over them', held );

	}

	// A road that had to be cut down under a bridge goes down and comes back up over a long, smooth curve (2 % at the
	// steepest), not over the two points at the crossing: at speed a short pit throws the car into the air.
	{

		const want = new Float32Array( NP ); // how far each free ground point should come down
		let eased = 0;
		for ( let i = 0; i < NP; i ++ ) {

			if ( dug[ i ] < 0.15 ) continue;
			const L = Math.max( 40, Math.min( 300, dug[ i ] * 80 ) ), dist = new Map( [ [ i, 0 ] ] ), q = [ i ];
			while ( q.length ) {

				const a = q.shift(), da = dist.get( a ), A = adj[ a ];
				for ( let k = 0; k < A.length; k += 2 ) {

					const b = A[ k ], db = da + A[ k + 1 ];
					if ( db >= L || PTY[ b ] !== 0 || ( dist.has( b ) && dist.get( b ) <= db ) ) continue;
					dist.set( b, db ); q.push( b );

				}

			}

			for ( const [ j, d ] of dist ) if ( j !== i && ! PF[ j ] ) want[ j ] = Math.max( want[ j ], dug[ i ] * ( 0.5 + 0.5 * Math.cos( Math.PI * d / L ) ) );

		}

		const base = Float32Array.from( PH );
		for ( let i = 0; i < NP; i ++ ) if ( want[ i ] > 0.03 ) { PH[ i ] = base[ i ] - want[ i ]; eased ++; }
		limitGrade(); // the eased points stay free: next to a fixed point (a deck end, a measured height) they give way, no step is left
		console.log( 'roads cut down under bridges', dug.reduce( ( a, v ) => a + ( v >= 0.15 ? 1 : 0 ), 0 ), 'points eased around them', eased );

	}
	// A bridge the surface model does not have (built after the last flight: the Rail Baltica overpasses) is a straight deck
	// between its abutments, raised where a road passes under it. Left like that it meets its ramps at a corner. Even out
	// the deck and the 200 m of road on both sides together into one long curve; the deck never comes down below the
	// headroom it was given, the far ends of the ramps stay where they are.
	{

		let eased = 0;
		for ( const r of car ) {

			if ( r.type !== 1 || r.dsm || r.tram ) continue;
			const ch = r.chain;
			if ( ! ch.some( i => PH[ i ] - PT[ i ] > 2 ) || ch.some( i => PF[ i ] === 1 ) ) continue;
			const dist = new Map(), q = [];
			for ( const i of ch ) { dist.set( i, 0 ); q.push( i ); }
			while ( q.length ) { const a = q.shift(), A = adj[ a ]; for ( let k = 0; k < A.length; k += 2 ) { const b = A[ k ], db = dist.get( a ) + A[ k + 1 ]; if ( db > 220 || PF[ b ] === 1 || PF[ b ] === 3 || PTY[ b ] === 2 || ( dist.has( b ) && dist.get( b ) <= db ) ) continue; dist.set( b, db ); q.push( b ); } }
			const pts = [ ...dist.keys() ].filter( i => dist.get( i ) < 200 ), floor = new Map( pts.map( i => [ i, PTY[ i ] === 1 && PF[ i ] === 2 ? PH[ i ] : PTY[ i ] === 1 ? - 1e9 : PT[ i ] - 0.4 ] ) );
			for ( let pass = 0; pass < 80; pass ++ ) for ( const i of pts ) {

				const A = adj[ i ]; let sum = 0, w = 0;
				for ( let k = 0; k < A.length; k += 2 ) { sum += PH[ A[ k ] ] / A[ k + 1 ]; w += 1 / A[ k + 1 ]; }
				// far from the bridge the road holds on to where it was
				const hold = Math.max( 0, ( dist.get( i ) - 120 ) / 80 ), y = 0.5 * PH[ i ] + 0.5 * sum / w;
				PH[ i ] = Math.max( floor.get( i ), y * ( 1 - hold ) + PH[ i ] * hold );

			}

			eased ++;

		}

		console.log( 'bridges without a measured deck eased into their ramps', eased );

	}

	// The big roads (motorway to secondary) are driven fast: nowhere on them may the grade change by more than 1.5 % from
	// one stretch to the next (at 110 km/h a 5 % corner in the surface throws the car into the air). Where it does, the
	// point moves towards the straight line between the two points it runs between (straight on through a junction), a
	// little per round, and its neighbours follow in the next rounds: a corner becomes a curve some tens of metres long.
	// Tunnel points stay; nothing moves more than 0.6 m.
	{

		const base = Float32Array.from( PH ), major = PMAJ || new Uint8Array( NP );
		let fixed = 0;
		const pair = i => {

			// the two neighbours on big roads that lie most nearly opposite each other
			const A = adj[ i ]; let best = null, bc = - 0.6;
			for ( let a = 0; a < A.length; a += 2 ) for ( let b = a + 2; b < A.length; b += 2 ) {

				const p = A[ a ], q = A[ b ];
				if ( ! major[ p ] || ! major[ q ] || A[ a + 1 ] < 2 || A[ b + 1 ] < 2 ) continue;
				const c = - ( ( PX[ p ] - PX[ i ] ) * ( PX[ q ] - PX[ i ] ) + ( PZ[ p ] - PZ[ i ] ) * ( PZ[ q ] - PZ[ i ] ) ) / ( A[ a + 1 ] * A[ b + 1 ] );
				if ( c > bc ) { bc = c; best = [ p, A[ a + 1 ], q, A[ b + 1 ] ]; }

			}

			return bc > 0.8 ? best : null;

		};
		const P = []; for ( let i = 0; i < NP; i ++ ) if ( major[ i ] && PTY[ i ] !== 2 && PF[ i ] !== 3 ) { const q = pair( i ); if ( q ) P.push( [ i, ...q ] ); }
		for ( let round = 0; round < 120; round ++ ) {

			let worst = 0;
			for ( const [ i, p, dp, q, dq ] of P ) {

				const line = PH[ p ] + ( PH[ q ] - PH[ p ] ) * dp / ( dp + dq ), k = Math.abs( ( PH[ q ] - PH[ i ] ) / dq - ( PH[ i ] - PH[ p ] ) / dp );
				if ( k <= 0.015 ) continue;
				worst = Math.max( worst, k );
				const y = PH[ i ] + ( line - PH[ i ] ) * 0.5;
				PH[ i ] = Math.max( base[ i ] - 0.6, Math.min( base[ i ] + 0.6, y ) );

			}

			if ( worst <= 0.016 ) break;

		}

		for ( let i = 0; i < NP; i ++ ) if ( Math.abs( PH[ i ] - base[ i ] ) > 0.03 ) fixed ++;
		console.log( 'points on big roads moved to round off a corner in the surface', fixed );

	}

	// ================= how wide each deck really is =================
	// A way is a centre line and a carriageway width; the bridge under it also carries its footways and parapets, and two
	// ways (the two directions, the tram tracks) often share one slab. The surface model shows the slab: from each deck point
	// outwards to both sides as far as the surface stays at deck height. Towards another deck way at the same height the
	// slab is shared: each takes it to the middle. r.ext = [ to the left, to the right ] of the way's direction, in metres.
	{

		let n = 0;
		car.forEach( ( r, ri ) => {

			if ( r.type !== 1 ) return;
			const ch = r.chain, hw = r.width / 2, L = [ [], [] ];
			for ( let k = 0; k < ch.length; k ++ ) {

				const i = ch[ k ], a = ch[ Math.max( 0, k - 1 ) ], b = ch[ Math.min( ch.length - 1, k + 1 ) ];
				let tx = PX[ b ] - PX[ a ], tz = PZ[ b ] - PZ[ a ]; const tl = Math.hypot( tx, tz ) || 1; tx /= tl; tz /= tl;
				if ( PTY[ i ] !== 1 && ch.length > 3 ) continue; // the abutment points are on the bank
				[ 1, - 1 ].forEach( ( sg, si ) => {

					const sx = tz * sg, sz = - tx * sg; // left of the direction is ( tz, -tx )
					// the next deck way on this side, at this height
					let sib = Infinity;
					for ( let gx = - 1; gx <= 1; gx ++ ) for ( let gz = - 1; gz <= 1; gz ++ ) {

						const S = segGrid.get( ( Math.floor( PX[ i ] / SG ) + gx ) + ',' + ( Math.floor( PZ[ i ] / SG ) + gz ) );
						if ( S ) for ( let q = 0; q < S.length; q += 3 ) {

							const o = car[ S[ q + 2 ] ];
							if ( o === r || o.type !== 1 || Math.abs( ( PH[ S[ q ] ] + PH[ S[ q + 1 ] ] ) / 2 - PH[ i ] ) > 1.5 ) continue;
							const t = segX( PX[ i ], PZ[ i ], PX[ i ] + sx * 40, PZ[ i ] + sz * 40, PX[ S[ q ] ], PZ[ S[ q ] ], PX[ S[ q + 1 ] ], PZ[ S[ q + 1 ] ] );
							if ( t !== null && t * 40 > 0.5 ) sib = Math.min( sib, t * 40 );

						}

					}

					let edge = NaN, miss = 0;
					if ( r.dsm ) for ( let o = Math.max( 0, hw - 1.5 ); o <= 24; o += 0.5 ) {

						const q = dsmAt( PX[ i ] + sx * o, PZ[ i ] + sz * o );
						if ( q === q && Math.abs( q - PH[ i ] ) < 0.45 + 0.03 * o ) { edge = o; miss = 0; } else if ( ++ miss >= 3 ) break;

					}

					if ( sib < 40 && ( edge !== edge || edge > sib / 2 - 0.5 ) ) L[ si ].push( [ sib / 2, 1 ] );
					else if ( edge === edge ) L[ si ].push( [ edge + 0.55, 0 ] ); // the parapet stands on the slab's edge

				} );

			}

			const med = A => { if ( A.length < 2 ) return null; const S = A.slice().sort( ( p, q ) => p[ 0 ] - q[ 0 ] ); return S[ S.length >> 1 ]; };
			const eL = med( L[ 0 ] ), eR = med( L[ 1 ] );
			const lim = e => e ? [ Math.max( hw + 0.35, Math.min( e[ 0 ], hw + 9 ) ), e[ 1 ] ] : [ hw + 0.35, 0 ];
			const l = lim( eL ), q = lim( eR );
			r.ext = [ r2( l[ 0 ] ), r2( q[ 0 ] ), l[ 1 ], q[ 1 ] ];
			if ( eL || eR ) n ++;

		} );
		console.log( 'decks with their slab width measured', n );

	}

	// ================= piers =================
	// A real viaduct stands on its abutments and on rows of columns in the gaps between what passes under it: the median
	// between two carriageways, the verge between the street and the footway. The row runs along the road below, so on
	// a skew crossing it is skew to the deck. (Before: a wall across the deck every 24 m wherever the middle of the deck was
	// not over asphalt, so on a skew crossing the wall stood across the lanes below: Kristiine, Ülemiste.)
	// Everything a pier may not stand on, as segments with a half width: car roads, footways, railways, junction mouths.
	const OB = new Map(), OBC = 30;
	const obAdd = ( ax, az, bx, bz, half, y, own ) => {

		for ( let gx = Math.floor( ( Math.min( ax, bx ) - half - 3 ) / OBC ); gx <= Math.floor( ( Math.max( ax, bx ) + half + 3 ) / OBC ); gx ++ ) for ( let gz = Math.floor( ( Math.min( az, bz ) - half - 3 ) / OBC ); gz <= Math.floor( ( Math.max( az, bz ) + half + 3 ) / OBC ); gz ++ ) {

			const key = gx * 100003 + gz; let c = OB.get( key ); if ( ! c ) OB.set( key, c = [] );
			c.push( ax, az, bx, bz, half, y, own );

		}

	};
	{

		const deg = new Uint8Array( NP ), wide = new Float32Array( NP );
		car.forEach( ( r, ri ) => {

			const ch = r.chain;
			for ( let k = 0; k + 1 < ch.length; k ++ ) { const a = ch[ k ], b = ch[ k + 1 ]; obAdd( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], r.width / 2 + 0.45, ( PH[ a ] + PH[ b ] ) / 2, ri ); }
			if ( r.type === 0 ) for ( const e of [ ch[ 0 ], ch[ ch.length - 1 ] ] ) { deg[ e ] ++; wide[ e ] = Math.max( wide[ e ], r.width ); }

		} );
		// the mouth of a junction is asphalt from kerb to kerb
		for ( let i = 0; i < NP; i ++ ) if ( deg[ i ] >= 3 ) obAdd( PX[ i ], PZ[ i ], PX[ i ], PZ[ i ], wide[ i ] / 2 + 2.5, PH[ i ], - 1 );
		for ( const r of roads ) {

			if ( r.kind <= 3 || r.bridge || r.tunnel ) continue;
			for ( let k = 0; k + 1 < r.pts.length; k ++ ) { const a = r.pts[ k ], b = r.pts[ k + 1 ]; obAdd( nx[ a ], nz[ a ], nx[ b ], nz[ b ], r.width / 2 + 0.3, NaN, - 1 ); }

		}

		for ( const [ refs, t ] of ways ) {

			if ( ! RAIL.test( t.railway || '' ) || ( t.tunnel && t.tunnel !== 'no' ) || ( t.bridge && t.bridge !== 'no' ) ) continue;
			const pts = refs.map( find );
			if ( pts.some( i => i < 0 ) ) continue;
			for ( let k = 0; k + 1 < pts.length; k ++ ) obAdd( nx[ pts[ k ] ], nz[ pts[ k ] ], nx[ pts[ k + 1 ] ], nz[ pts[ k + 1 ] ], t.railway === 'tram' ? 1.9 : 2.7, NaN, - 1 );

		}

	}

	// the nearest thing under a deck at height yDeck: { d: clear distance to its edge (negative inside), ux, uz: its direction }
	const obNear = ( x, z, yDeck, own, out ) => {

		out.d = 1e9;
		const c = OB.get( Math.floor( x / OBC ) * 100003 + Math.floor( z / OBC ) );
		if ( ! c ) return out;
		for ( let k = 0; k < c.length; k += 7 ) {

			if ( c[ k + 6 ] === own ) continue;
			const y = c[ k + 5 ];
			if ( y === y && y > yDeck - 2.2 ) continue; // not under this deck: the deck beside it, the road it joins
			const ax = c[ k ], az = c[ k + 1 ], dx = c[ k + 2 ] - ax, dz = c[ k + 3 ] - az, l2 = dx * dx + dz * dz;
			const t = l2 > 0 ? Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ) : 0;
			const d = Math.hypot( x - ax - dx * t, z - az - dz * t ) - c[ k + 4 ];
			if ( d < out.d ) { out.d = d; out.y = y; const l = Math.sqrt( l2 ); if ( l > 0.5 ) { out.ux = dx / l; out.uz = dz / l; out.dir = 1; } else out.dir = 0; }

		}

		return out;

	};

	// rows of piers under one deck given as a centre line: [ x, z, y ] every metre or so, width, own = index of the road (or -2)
	const TH = 0.9; // pier thickness
	const planPiers = ( line, width, own, wall ) => {

		const res = [], o = {}, n = line.length;
		if ( n < 6 ) return res;
		const cum = [ 0 ]; for ( let k = 1; k < n; k ++ ) cum.push( cum[ k - 1 ] + Math.hypot( line[ k ][ 0 ] - line[ k - 1 ][ 0 ], line[ k ][ 1 ] - line[ k - 1 ][ 1 ] ) );
		const tan = k => { const a = line[ Math.max( 0, k - 1 ) ], b = line[ Math.min( n - 1, k + 1 ) ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1; return [ ( b[ 0 ] - a[ 0 ] ) / l, ( b[ 1 ] - a[ 1 ] ) / l ]; };
		// where the deck is in the air, and where something passes under it
		const high = line.map( p => p[ 2 ] - terrain( p[ 0 ], p[ 1 ] ) > 2.4 );
		const free = line.map( ( p, k ) => high[ k ] && obNear( p[ 0 ], p[ 1 ], p[ 2 ], own, o ).d > TH / 2 + 0.25 );
		// a row at index k along direction (ux, uz): as long as the deck is wide there, every part of it clear of what is below
		const row = ( k, ux, uz ) => {

			const [ tx, tz ] = tan( k ), p = line[ k ], sin = Math.abs( tx * uz - tz * ux );
			if ( sin < 0.3 ) return null;
			const half = Math.min( width * 1.4, ( width / 2 + 0.15 ) / sin );
			let a = 0, b = 0;
			for ( let e = 0; e <= half; e += 0.5 ) { if ( obNear( p[ 0 ] + ux * e, p[ 1 ] + uz * e, p[ 2 ], own, o ).d < TH / 2 + 0.2 ) break; a = e; }
			for ( let e = 0; e <= half; e += 0.5 ) { if ( obNear( p[ 0 ] - ux * e, p[ 1 ] - uz * e, p[ 2 ], own, o ).d < TH / 2 + 0.2 ) break; b = e; }
			if ( a + b < Math.min( 3, width * 0.5 ) ) return null;
			const m = ( a - b ) / 2, h = ( a + b ) / 2;
			return [ r2( p[ 0 ] + ux * m ), r2( p[ 1 ] + uz * m ), + Math.atan2( ux, uz ).toFixed( 3 ), r2( h ), r2( terrain( p[ 0 ], p[ 1 ] ) - 0.6 ), r2( p[ 2 ] - 0.9 ), wall ? 1 : 0, h >= half - 0.5 ? 1 : 0 ];

		};

		const put = ( k, lo, hi ) => {

			// try the spot and its neighbours, along the road below first, then square to the deck
			const [ tx, tz ] = tan( k );
			let best = null;
			for ( const dk of [ 0, 1, - 1, 2, - 2, 3, - 3, 4, - 4 ] ) {

				const q = k + dk;
				if ( q < lo || q > hi || ! free[ q ] ) continue;
				obNear( line[ q ][ 0 ], line[ q ][ 1 ], line[ q ][ 2 ], own, o );
				const dirs = o.d < 30 && o.dir ? [ [ o.ux, o.uz ], [ - tz, tx ] ] : [ [ - tz, tx ] ];
				for ( const [ ux, uz ] of dirs ) { const R = row( q, ux, uz ); if ( R && ( ! best || R[ 7 ] > best[ 7 ] || R[ 7 ] === best[ 7 ] && R[ 3 ] > best[ 3 ] + 0.6 ) ) best = R; if ( R && R[ 7 ] ) break; }
				if ( best && best[ 7 ] ) break;

			}

			if ( best && ! res.some( q => Math.hypot( q[ 0 ] - best[ 0 ], q[ 1 ] - best[ 1 ] ) < 7 ) ) res.push( best.slice( 0, 7 ) );

		};

		for ( let k = 0; k < n; ) {

			if ( ! free[ k ] ) { k ++; continue; }
			let e = k; while ( e + 1 < n && free[ e + 1 ] ) e ++;
			const len = cum[ e ] - cum[ k ];
			const openA = k === 0 || ! high[ k - 1 ], openB = e === n - 1 || ! high[ e + 1 ]; // the run ends at an abutment, not at a road
			const at = s => { let q = k; while ( q < e && cum[ q ] < s ) q ++; return q; };
			if ( openA && openB ) { if ( len > 34 ) { const m = Math.ceil( len / 26 ); for ( let j = 1; j < m; j ++ ) put( at( cum[ k ] + len * j / m ), k, e ); } }
			else if ( openA || openB ) { if ( len > 30 ) { const m = Math.ceil( len / 26 ); for ( let j = 1; j < m; j ++ ) put( at( cum[ k ] + len * j / m ), k, e ); if ( openA ) put( at( cum[ e ] - 1.2 ), k, e ); else put( at( cum[ k ] + 1.2 ), k, e ); } }
			else if ( len >= 1.2 ) {

				if ( len <= 30 ) put( at( cum[ k ] + len / 2 ), k, e );
				else { const m = Math.ceil( ( len - 2.4 ) / 26 ); for ( let j = 0; j <= m; j ++ ) put( at( cum[ k ] + 1.2 + ( len - 2.4 ) * j / m ), k, e ); }

			}

			k = e + 1;

		}

		return res;

	};

	let pierN = 0;
	const pierOut = P => { for ( const q of P ) { if ( ! inside( q[ 0 ], q[ 1 ] ) ) continue; const c = C( q[ 0 ], q[ 1 ] ); ( c.pr || ( c.pr = [] ) ).push( ...q ); pierN ++; } };
	car.forEach( ( r, ri ) => {

		if ( r.type !== 1 ) return;
		const ch = r.chain, line = [];
		for ( let k = 0; k + 1 < ch.length; k ++ ) {

			const a = ch[ k ], b = ch[ k + 1 ], m = Math.max( 1, Math.round( Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] ) ) );
			for ( let q = 0; q < m; q ++ ) line.push( [ PX[ a ] + ( PX[ b ] - PX[ a ] ) * q / m, PZ[ a ] + ( PZ[ b ] - PZ[ a ] ) * q / m, PH[ a ] + ( PH[ b ] - PH[ a ] ) * q / m ] );

		}

		const e = ch[ ch.length - 1 ]; line.push( [ PX[ e ], PZ[ e ], PH[ e ] ] );
		// the row stands under the middle of this way's share of the slab
		const X = r.ext || [ r.width / 2, r.width / 2 ], off = ( X[ 0 ] - X[ 1 ] ) / 2;
		const mid = Math.abs( off ) < 0.2 ? line : line.map( ( p, k ) => { const a = line[ Math.max( 0, k - 1 ) ], b = line[ Math.min( line.length - 1, k + 1 ) ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) || 1; return [ p[ 0 ] + ( b[ 1 ] - a[ 1 ] ) / l * off, p[ 1 ] - ( b[ 0 ] - a[ 0 ] ) / l * off, p[ 2 ] ]; } );
		pierOut( r.piers = planPiers( mid, X[ 0 ] + X[ 1 ] - 0.7, ri, 0 ) );

	} );
	console.log( 'piers under road decks', pierN );
	// railway viaducts and other decks without a road (src/structures-data.json, built by src/structures.js): the same rule.
	// Their deck height comes from the surface model too. Written back into the file: p = rows of piers, y = [ height at both ends ].
	try {

		const SF = new URL( '../src/structures-data.json', import.meta.url ), SD = JSON.parse( readFileSync( SF, 'utf8' ) );
		let n = 0, withY = 0, widened = 0;
		// the streets on the ground around each viaduct ( s: x, z, x, z, half width ... ): its banks stop at their kerbs.
		// (The game cannot ask its own street raster for this: a viaduct may be built before the streets around it are loaded.)
		for ( const b of SD.b ) {

			const O = b.o0 || b.o; b.s = [];
			b.bb = [ Math.min( ...O.map( p => p[ 0 ] ) ) - 125, Math.min( ...O.map( p => p[ 1 ] ) ) - 125, Math.max( ...O.map( p => p[ 0 ] ) ) + 125, Math.max( ...O.map( p => p[ 1 ] ) ) + 125 ];

		}

		// one entry a street: [ half width, x, z, x, z, ... ], the stretch of it that lies within 125 m of the outline
		for ( const r of car ) {

			if ( r.type !== 0 ) continue;
			for ( const b of SD.b ) {

				let run = null;
				for ( const i of r.chain ) {

					if ( PX[ i ] > b.bb[ 0 ] && PX[ i ] < b.bb[ 2 ] && PZ[ i ] > b.bb[ 1 ] && PZ[ i ] < b.bb[ 3 ] ) { if ( ! run ) b.s.push( run = [ Math.round( r.width * 5 ) / 10 ] ); run.push( Math.round( PX[ i ] * 2 ) / 2, Math.round( PZ[ i ] * 2 ) / 2 ); }
					else run = null;

				}

			}

		}

		for ( const b of SD.b ) delete b.bb;
		for ( const b of SD.b ) {

			// always from the outline as mapped (o0), so a second run does not move an end twice
			if ( ! b.o0 ) b.o0 = b.o.map( p => p.slice() );
			b.o = b.o0.map( p => p.slice() ); delete b.w;
			const O = b.o, cx = O.reduce( ( a, p ) => a + p[ 0 ], 0 ) / O.length, cz = O.reduce( ( a, p ) => a + p[ 1 ], 0 ) / O.length;
			let ax = 1, az = 0;
			if ( b.r.length ) { const r = b.r[ 0 ], a = r[ 0 ], c = r[ r.length - 1 ], l = Math.hypot( c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ] ) || 1; ax = ( c[ 0 ] - a[ 0 ] ) / l; az = ( c[ 1 ] - a[ 1 ] ) / l; }
			else { let best = 0; for ( let i = 0; i < O.length; i ++ ) for ( let j = i + 1; j < O.length; j ++ ) { const dx = O[ j ][ 0 ] - O[ i ][ 0 ], dz = O[ j ][ 1 ] - O[ i ][ 1 ], d = dx * dx + dz * dz; if ( d > best ) { best = d; const l = Math.sqrt( d ); ax = dx / l; az = dz / l; } } }
			const U = p => ( p[ 0 ] - cx ) * ax + ( p[ 1 ] - cz ) * az, V = p => - ( p[ 0 ] - cx ) * az + ( p[ 1 ] - cz ) * ax;
			const u0 = Math.min( ...O.map( U ) ), u1 = Math.max( ...O.map( U ) ), v0 = Math.min( ...O.map( V ) ), v1 = Math.max( ...O.map( V ) ), vm = ( v0 + v1 ) / 2;
			const at = ( u, v ) => [ cx + ax * u - az * v, cz + az * u + ax * v ];
			// the deck top at both ends: the median of the surface model across the deck, 3 to 9 m in from the end
			const endY = sg => { const L = []; for ( let d = 3; d <= 9; d += 1.5 ) for ( let v = v0 + 1.5; v <= v1 - 1.5; v += 1 ) { const q = dsmAt( ...at( sg < 0 ? u0 + d : u1 - d, v ) ); if ( q === q ) L.push( q ); } L.sort( ( p, q ) => p - q ); return L.length > 5 ? L[ L.length >> 1 ] : NaN; };
			const yA = endY( - 1 ), yB = endY( 1 );
			let low = Infinity; for ( let u = u0 + 4; u <= u1 - 4; u += 2 ) low = Math.min( low, terrain( ...at( u, vm ) ) );
			delete b.y; delete b.p; delete b.g;
			let yDeck = low + 6;
			const got = yA === yA && yB === yB && Math.abs( yA - yB ) < 3, high = got && Math.min( yA, yB ) - low >= 3.5;
			if ( got ) yDeck = Math.min( yA, yB );
			// a measured deck that lies on the ground (a culvert, a slab over a subway) and carries no track: nothing to build
			if ( got && ! high && ! b.r.length ) b.g = 1;
			// The abutments stand clear of the street. The outline is the real deck, but the game's carriageways under it
			// can be a few metres wider than the real ones (their width is measured along the whole way), and then an
			// abutment wall stood in the outer lane. Each end is moved out (10 m at most) until it clears every
			// carriageway that passes under the deck, by 1.2 m. Row by row across the deck, so a skew end stays skew.
			if ( high ) {

				const o = {}, UV = O.map( p => [ U( p ), V( p ) ] );
				const span = v => { let a = Infinity, c = - Infinity; for ( let i = 0; i < UV.length; i ++ ) { const p = UV[ i ], q = UV[ ( i + 1 ) % UV.length ]; if ( ( p[ 1 ] > v ) !== ( q[ 1 ] > v ) ) { const u = p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * ( v - p[ 1 ] ) / ( q[ 1 ] - p[ 1 ] ); a = Math.min( a, u ); c = Math.max( c, u ); } } return [ a, c ]; };
				const road = ( u, v ) => { const [ x, z ] = at( u, v ); obNear( x, z, yDeck, - 2, o ); return o.d < 0.3 && o.y === o.y; };
				let dA = 0, dB = 0;
				for ( let v = v0 + 0.5; v <= v1 - 0.5; v += 1 ) {

					const [ a, c ] = span( v );
					if ( ! ( c - a > 6 ) ) continue;
					// from the first carriageway inside the deck outwards while the asphalt goes on
					for ( const [ sg, e, set ] of [ [ - 1, a, d => { dA = Math.max( dA, d ); } ], [ 1, c, d => { dB = Math.max( dB, d ); } ] ] ) {

						let u = e - sg * Math.min( 8, ( c - a ) / 2 - 1 ), seen = false, last = null;
						for ( ; sg * ( u - e ) <= 10; u += sg * 0.5 ) { const r = road( u, v ); if ( r ) { seen = true; last = u; } else if ( seen && Math.abs( u - last ) > 1.5 ) break; }
						if ( last !== null && sg * ( last - e ) > - 1.2 ) set( sg * ( last - e ) + 1.2 );

					}

				}

				if ( dA > 0.1 || dB > 0.1 ) {

					const len = u1 - u0;
					for ( const p of O ) { const u = U( p ); if ( u < u0 + len * 0.3 && dA > 0.1 ) { p[ 0 ] = r2( p[ 0 ] - ax * dA ); p[ 1 ] = r2( p[ 1 ] - az * dA ); } else if ( u > u1 - len * 0.3 && dB > 0.1 ) { p[ 0 ] = r2( p[ 0 ] + ax * dB ); p[ 1 ] = r2( p[ 1 ] + az * dB ); } }
					widened ++;
					b.w = [ r2( dA ), r2( dB ) ];

				}

			}

			const u0e = Math.min( ...O.map( U ) ), u1e = Math.max( ...O.map( U ) );
			if ( got && Math.min( yA, yB ) - low < 16 ) { b.y = [ r2( yA ), r2( yB ) ]; yDeck = ( yA + yB ) / 2; withY ++; }
			if ( u1e - u0e < 14 || ( got && ! high ) ) continue;
			const line = []; for ( let u = u0e; u <= u1e; u += 1 ) { const [ x, z ] = at( u, vm ); line.push( [ x, z, yDeck ] ); }
			const P = planPiers( line, v1 - v0 - 1.2, - 2, 1 );
			if ( P.length ) { b.p = P.map( q => q.slice( 0, 4 ) ); n += P.length; }

		}

		writeFileSync( SF, JSON.stringify( SD ) );
		console.log( 'railway viaducts:', SD.b.length, 'with a measured deck', withY, 'pier rows', n, 'ends moved clear of the carriageway below', widened );

	} catch ( e ) { console.log( 'structures: piers not planned', String( e ) ); }

	// A list of every road bridge with what can be wrong with it, for checking them one by one (BRIDGE_REPORT=file).
	if ( process.env.BRIDGE_REPORT ) {

		const rows = [];
		for ( const r of car ) {

			if ( r.type !== 1 || r.tram ) continue;
			const ch = r.chain, own = new Set( ch );
			let len = 0, meas = 0, grade = 0, step = 0, clear = 99, under = '';
			for ( const i of ch ) if ( PF[ i ] === 1 ) meas ++;
			for ( let k = 0; k + 1 < ch.length; k ++ ) {

				const a = ch[ k ], b = ch[ k + 1 ], d = Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] );
				len += d;
				if ( d > 2 ) grade = Math.max( grade, Math.abs( PH[ b ] - PH[ a ] ) / d );
				const S = segGrid.get( Math.floor( ( PX[ a ] + PX[ b ] ) / 2 / SG ) + ',' + Math.floor( ( PZ[ a ] + PZ[ b ] ) / 2 / SG ) ) || [];
				for ( let q = 0; q < S.length; q += 3 ) {

					const c = S[ q ], e = S[ q + 1 ], o = car[ S[ q + 2 ] ];
					if ( o === r || o.type === 1 || own.has( c ) || own.has( e ) ) continue;
					const t = segX( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], PX[ c ], PZ[ c ], PX[ e ], PZ[ e ] );
					if ( t === null ) continue;
					const mine = PH[ a ] + ( PH[ b ] - PH[ a ] ) * t, gap = mine - ( PH[ c ] + PH[ e ] ) / 2;
					if ( gap < clear ) { clear = gap; under = o.name || o.hw; }

				}

			}

			for ( const e of [ ch[ 0 ], ch[ ch.length - 1 ] ] ) { const A = adj[ e ]; for ( let k = 0; k < A.length; k += 2 ) if ( ! own.has( A[ k ] ) && A[ k + 1 ] > 2 ) step = Math.max( step, Math.abs( PH[ e ] - PH[ A[ k ] ] ) / A[ k + 1 ] ); }
			// the sharpest change of grade from one stretch to the next, on the deck and on the 120 m of road before and after it (straight on)
			let kink = 0, kx = 0, kz = 0, kinkPath = null;
			{

				const path = ch.slice();
				for ( const dir of [ 0, 1 ] ) {

					let run = 0;
					while ( run < 120 ) {

						const e = dir ? path[ path.length - 1 ] : path[ 0 ], p = dir ? path[ path.length - 2 ] : path[ 1 ], A = adj[ e ];
						let best = - 1, bc = - 0.5, bd = 0;
						for ( let k = 0; k < A.length; k += 2 ) { const q = A[ k ]; if ( q === p || path.includes( q ) ) continue; const c = ( ( PX[ e ] - PX[ p ] ) * ( PX[ q ] - PX[ e ] ) + ( PZ[ e ] - PZ[ p ] ) * ( PZ[ q ] - PZ[ e ] ) ) / ( ( Math.hypot( PX[ e ] - PX[ p ], PZ[ e ] - PZ[ p ] ) || 1 ) * A[ k + 1 ] ); if ( c > bc ) { bc = c; best = q; bd = A[ k + 1 ]; } }
						if ( best < 0 ) break;
						if ( dir ) path.push( best ); else path.unshift( best );
						run += bd;

					}

				}

				kinkPath = path;
				for ( let k = 1; k + 1 < path.length; k ++ ) {

					const a = path[ k - 1 ], b = path[ k ], c = path[ k + 1 ], d1 = Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] ), d2 = Math.hypot( PX[ c ] - PX[ b ], PZ[ c ] - PZ[ b ] );
					if ( d1 < 3 || d2 < 3 ) continue;
					const dg = Math.abs( ( PH[ c ] - PH[ b ] ) / d2 - ( PH[ b ] - PH[ a ] ) / d1 );
					if ( dg > kink ) { kink = dg; kx = Math.round( PX[ b ] ); kz = Math.round( PZ[ b ] ); }

				}

			}

			let prof = null;
			{ const P = kinkPath; let d = 0; prof = P.map( ( i, k ) => { if ( k ) d += Math.hypot( PX[ i ] - PX[ P[ k - 1 ] ], PZ[ i ] - PZ[ P[ k - 1 ] ] ); return [ Math.round( d ), + PH[ i ].toFixed( 2 ), + PT[ i ].toFixed( 2 ), PF[ i ], ramp && ramp[ i ] ? 1 : 0, PTY[ i ], own.has( i ) ? 1 : 0 ]; } ); }
			const m = ch[ ch.length >> 1 ];
			rows.push( { prof, kink: + kink.toFixed( 3 ), kx, kz, dsm: r.dsm ? 1 : 0, piers: ( r.piers || [] ).length, width: r.width, name: r.name || r.hw, id: r.id, x: Math.round( PX[ m ] ), z: Math.round( PZ[ m ] ), len: Math.round( len ), lanes: r.lanes, measured: + ( meas / ch.length ).toFixed( 2 ), over: + ( PH[ m ] - PT[ m ] ).toFixed( 1 ), grade: + grade.toFixed( 3 ), endGrade: + step.toFixed( 3 ), clear: clear === 99 ? null : + clear.toFixed( 1 ), under } );

		}

		writeFileSync( process.env.BRIDGE_REPORT, JSON.stringify( rows ) );
		console.log( 'bridge report', rows.length, 'bridges' );

	}

	// passages under buildings: boxes the client cuts out of the buildings (src/passages.js)
	try {

		const segs = [];
		for ( const r of roads ) {

			if ( ! r.passage ) continue;
			const isCar = r.kind <= 3 && r.chain;
			const clear = isCar ? ( r.kind <= 2 ? 5.5 : 4.0 ) : 3.0, hw = r.width / 2 + ( isCar ? 2.0 : 0.8 );
			if ( isCar ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) { const a = r.chain[ k ], b = r.chain[ k + 1 ]; segs.push( { ax: PX[ a ], az: PZ[ a ], ay: PH[ a ], bx: PX[ b ], bz: PZ[ b ], by: PH[ b ], hw, clear } ); }
			else if ( r.kind === 4 || r.kind === 6 ) for ( let k = 0; k + 1 < r.pts.length; k ++ ) { const a = r.pts[ k ], b = r.pts[ k + 1 ]; segs.push( { ax: nx[ a ], az: nz[ a ], ay: terrain( nx[ a ], nz[ a ] ), bx: nx[ b ], bz: nz[ b ], by: terrain( nx[ b ], nz[ b ] ), hw, clear } ); }

		}

		extra.passages = makePassageBoxes( segs );
		console.log( 'passages under buildings', extra.passages.length, 'from', segs.length, 'pieces' );

	} catch ( e ) { console.log( 'passages failed', String( e ) ); }

	// report
	let steep = 0, maxG = 0, kmB = 0, kmT = 0, kmG = 0; const dbg = {}, dbgL = [];
	for ( let i = 0; i < NP; i ++ ) { const A = adj[ i ]; for ( let k = 0; k < A.length; k += 2 ) { const j = A[ k ]; if ( j < i ) continue; const g = Math.abs( PH[ i ] - PH[ j ] ) / A[ k + 1 ]; if ( A[ k + 1 ] > 2 ) { if ( g > 0.12 ) { steep ++; const key = [ PTY[ i ] + ( PF[ i ] ? 'F' : '' ), PTY[ j ] + ( PF[ j ] ? 'F' : '' ) ].sort().join( '-' ); dbg[ key ] = ( dbg[ key ] || 0 ) + 1; if ( g > 0.3 && dbgL.length < 8 ) dbgL.push( [ Math.round( PX[ i ] ), Math.round( PZ[ i ] ), + PH[ i ].toFixed( 1 ), + PH[ j ].toFixed( 1 ), + PT[ i ].toFixed( 1 ), + A[ k + 1 ].toFixed( 1 ), PF[ i ], PF[ j ], PTY[ i ], PTY[ j ] ] ); } if ( g > maxG ) maxG = g; } const t = Math.max( PTY[ i ], PTY[ j ] ); if ( t === 1 ) kmB += A[ k + 1 ]; else if ( t === 2 ) kmT += A[ k + 1 ]; else kmG += A[ k + 1 ]; } }
	const roadStats = { points: NP, measured, raised: raisedN, lowered: loweredN, steepOver12: steep, maxGrade: + maxG.toFixed( 3 ), kmGround: + ( kmG / 1000 ).toFixed( 1 ), kmBridge: + ( kmB / 1000 ).toFixed( 2 ), kmTunnel: + ( kmT / 1000 ).toFixed( 2 ) };
	console.log( 'road heights', JSON.stringify( roadStats ), JSON.stringify( dbg ) );
	extra.roadStats = roadStats;

	// ================= game data: circuits, sprints, speed cameras, drift zones, viewpoints, hidden tokens =================
	{

		const byName = new Map();
		for ( const r of car ) { if ( ! r.name || r.kind > 2 ) continue; if ( ! byName.has( r.name ) ) byName.set( r.name, [] ); const L = byName.get( r.name ); for ( const i of r.chain ) L.push( i ); }
		// The circuits follow the traffic rules of the real city: only streets a car may use (no service roads, car
		// parks, bus-only streets or closed roads), one-way streets in their direction only, no U-turns, and every
		// OpenStreetMap turn restriction (no left turn, only straight on, ...) at the junction it is mapped on.
		const legal = r => r.kind <= 2 && ! r.noCar && ! r.tram;
		const out = Array.from( { length: NP }, () => [] );
		for ( const r of car ) if ( legal( r ) ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ], d = Math.hypot( PX[ a ] - PX[ b ], PZ[ a ] - PZ[ b ] ) || 0.01;
			if ( ! r.back ) out[ a ].push( b, d, r );
			if ( ! r.oneway || r.back ) out[ b ].push( a, d, r );

		}

		// turn restrictions on the road points: at point v, coming from a point of F, the next point may (only) or may not be in T
		const wayRoad = new Map();
		for ( const r of car ) if ( r.id ) wayRoad.set( r.id, r );
		const around = ( r, v ) => { const ch = r.chain, o = []; for ( let k = 0; k < ch.length; k ++ ) if ( ch[ k ] === v ) { if ( k > 0 ) o.push( ch[ k - 1 ] ); if ( k + 1 < ch.length ) o.push( ch[ k + 1 ] ); } return o; };
		const turnRule = new Map(), viaWayRules = [];
		let nRules = 0;
		for ( const [ M, t ] of turnRels ) {

			const kind = t.restriction || t[ 'restriction:motorcar' ] || t[ 'restriction:motor_vehicle' ] || '';
			if ( ! /^(no|only)_/.test( kind ) || /(motorcar|motor_vehicle)/.test( t.except || '' ) ) continue;
			const ways = role => M.filter( m => m[ 0 ] === 'way' && m[ 2 ] === role ).map( m => wayRoad.get( m[ 1 ] ) ).filter( Boolean );
			const F = ways( 'from' ), T = ways( 'to' ), only = kind.startsWith( 'only_' );
			if ( ! F.length || ! T.length ) continue;
			const vn = M.find( m => m[ 0 ] === 'node' && m[ 2 ] === 'via' );
			if ( vn ) {

				const v = nodePid.get( find( vn[ 1 ] ) );
				if ( v === undefined ) continue;
				if ( ! only && F.length === 1 && F[ 0 ] === T[ 0 ] ) continue; // no U-turn: never allowed anyway
				const rule = { F: new Set( F.flatMap( r => around( r, v ) ) ), T: new Set( T.flatMap( r => around( r, v ) ) ), only, kind, id: M };
				if ( ! rule.F.size || ! rule.T.size ) continue;
				if ( ! turnRule.has( v ) ) turnRule.set( v, [] );
				turnRule.get( v ).push( rule );
				nRules ++;

			} else {

				const V = ways( 'via' );
				if ( V.length ) viaWayRules.push( { F, V, T, only, kind } );

			}

		}

		console.log( 'turn restrictions', nRules, 'at a junction,', viaWayRules.length, 'over a way' );
		const turnOk = ( p, c, n ) => {

			if ( n === p ) return false;
			const R = turnRule.get( c );
			if ( R ) for ( const q of R ) if ( q.F.has( p ) && ( q.only ? ! q.T.has( n ) : q.T.has( n ) ) ) return false;
			return true;

		};

		// the restrictions over a way (the from way, then the via ways, then the to way): checked on a finished route
		const pointRoads = new Map();
		for ( const r of car ) for ( const i of r.chain ) { if ( ! pointRoads.has( i ) ) pointRoads.set( i, [] ); pointRoads.get( i ).push( r ); }
		const edgeRoad = ( a, b ) => { const O = out[ a ]; for ( let k = 0; k < O.length; k += 3 ) if ( O[ k ] === b ) return O[ k + 2 ]; return null; };
		const breaksViaWay = path => {

			const seq = [];
			for ( let k = 0; k + 1 < path.length; k ++ ) { const r = edgeRoad( path[ k ], path[ k + 1 ] ); if ( ! seq.length || seq[ seq.length - 1 ] !== r ) seq.push( r ); }
			const L = seq.length, ring = [ ...seq, ...seq ];
			for ( const q of viaWayRules ) for ( let k = 0; k < L; k ++ ) {

				if ( ! q.F.includes( ring[ k ] ) ) continue;
				let j = k + 1;
				while ( j < k + L && q.V.includes( ring[ j ] ) ) j ++;
				if ( j === k + 1 ) continue;
				const hit = q.T.includes( ring[ j ] );
				if ( q.only ? ! hit : hit ) return q.kind + ' at ' + ( ring[ k ].name || ring[ k ].id );

			}

			return null;

		};

		// where two named streets meet: the shared points, or the closest pair of points
		const meet = ( A, B, hint ) => {

			const a = byName.get( A ), b = byName.get( B );
			if ( ! a || ! b ) throw new Error( 'street not found: ' + ( a ? B : A ) );
			// candidates: points of A within 60 m of B; with a hint (the previous way point) the nearest one to it
			const grid = new Map();
			for ( const j of b ) { const k = Math.floor( PX[ j ] / 60 ) + ',' + Math.floor( PZ[ j ] / 60 ); if ( ! grid.has( k ) ) grid.set( k, [] ); grid.get( k ).push( j ); }
			let c = - 1, best = 1e18;
			for ( const lim of [ 60, 300 ] ) {

				const R = Math.ceil( lim / 60 );
				for ( const i of a ) {

					let d = 1e9;
					for ( let gx = - R; gx <= R; gx ++ ) for ( let gz = - R; gz <= R; gz ++ ) for ( const j of grid.get( ( Math.floor( PX[ i ] / 60 ) + gx ) + ',' + ( Math.floor( PZ[ i ] / 60 ) + gz ) ) || [] ) d = Math.min( d, Math.hypot( PX[ i ] - PX[ j ], PZ[ i ] - PZ[ j ] ) );
					if ( d > lim ) continue;
					const score = d * 3 + ( hint === undefined ? 0 : Math.hypot( PX[ i ] - PX[ hint ], PZ[ i ] - PZ[ hint ] ) );
					if ( score < best ) { best = score; c = i; }

				}

				if ( c >= 0 ) break;

			}

			if ( c < 0 ) throw new Error( `${A} and ${B} do not meet` );
			// every point of either street close to the meeting point (both carriageways)
			const near = [ ...a, ...b ].filter( i => ( PX[ i ] - PX[ c ] ) ** 2 + ( PZ[ i ] - PZ[ c ] ) ** 2 < 70 * 70 );
			return { c, set: new Set( near ) };

		};

		// a way point given as coordinates: the street points of the listed streets within 40 m of it
		const near = ( lat, lon, pts ) => {

			const [ x, z ] = ll( lat, lon );
			const set = new Set();
			let c = - 1, bd = 1e18;
			for ( const i of pts ) { const d = ( PX[ i ] - x ) ** 2 + ( PZ[ i ] - z ) ** 2; if ( d < 40 * 40 ) set.add( i ); if ( d < bd ) { bd = d; c = i; } }
			if ( c < 0 || bd > 120 * 120 ) throw new Error( `no street near ${lat}, ${lon}` );
			if ( ! set.size ) set.add( c );
			return { c, set };

		};

		// legal route on the street graph: Dijkstra over directed steps (previous point, point), so that every turn
		// can be checked, in layers: layer j = the first j way points passed. A way point is passed at any of its
		// points, whichever makes the whole lap shortest (not the first one the search happens to reach).
		// starts: [ [ prev or -1, point ] ], T: the way points in order, done( prev, point ): the end of the last layer
		const route = ( starts, T, done, pref ) => {

			const m = T.length, key = ( j, p, c ) => ( j * ( NP + 1 ) + p + 1 ) * NP + c;
			const dist = new Map(), prev = new Map(), heap = [];
			const push = ( d, s ) => { heap.push( [ d, s ] ); let k = heap.length - 1; while ( k > 0 ) { const p = ( k - 1 ) >> 1; if ( heap[ p ][ 0 ] <= heap[ k ][ 0 ] ) break; [ heap[ p ], heap[ k ] ] = [ heap[ k ], heap[ p ] ]; k = p; } };
			const pop = () => { const top = heap[ 0 ], last = heap.pop(); if ( heap.length ) { heap[ 0 ] = last; let k = 0; for ( ;; ) { let q = k; const l = k * 2 + 1, r = l + 1; if ( l < heap.length && heap[ l ][ 0 ] < heap[ q ][ 0 ] ) q = l; if ( r < heap.length && heap[ r ][ 0 ] < heap[ q ][ 0 ] ) q = r; if ( q === k ) break; [ heap[ q ], heap[ k ] ] = [ heap[ k ], heap[ q ] ]; k = q; } } return top; };
			const relax = ( d, j, p, c, from ) => { const s = key( j, p, c ); if ( d < ( dist.get( s ) ?? 1e18 ) ) { dist.set( s, d ); prev.set( s, from ); push( d, [ j, p, c ] ); } };
			for ( const [ p, c ] of starts ) relax( 0, 0, p, c, null );
			while ( heap.length ) {

				const [ d, st ] = pop(), [ j, p, c ] = st;
				if ( d > dist.get( key( j, p, c ) ) ) continue;
				if ( j < m && T[ j ].set.has( c ) ) relax( d, j + 1, p, c, st ); // way point passed here
				if ( j === m && d > 30 && done( p, c ) ) {

					const path = [];
					let q = st;
					while ( q ) { if ( path[ path.length - 1 ] !== q[ 2 ] ) path.push( q[ 2 ] ); q = prev.get( key( ...q ) ); }
					return path.reverse();

				}

				if ( d > 60000 ) break;
				const O = out[ c ];
				for ( let k = 0; k < O.length; k += 3 ) {

					const n = O[ k ];
					if ( p >= 0 && ! turnOk( p, c, n ) ) continue;
					relax( d + O[ k + 1 ] * pref( O[ k + 2 ] ), j, c, n, st );

				}

			}

			return null;

		};

		// a lap through the way points in order. First a rough lap from the first way point, then the real one from a
		// start line about 150 m into the first street, all the way round and over that line again: legal everywhere.
		const loop = ( W, pref, lead = 150 ) => {

			const T = [ ...W.slice( 1 ), W[ 0 ] ];
			const rough = route( [ ...W[ 0 ].set ].map( i => [ - 1, i ] ), T, () => true, pref );
			if ( ! rough ) throw new Error( 'no legal route' );
			let k = 1, run = 0;
			while ( k < rough.length - 2 && run < lead ) { run += Math.hypot( PX[ rough[ k ] ] - PX[ rough[ k - 1 ] ], PZ[ rough[ k ] ] - PZ[ rough[ k - 1 ] ] ); k ++; }
			const s = rough[ k ], s1 = rough[ k + 1 ];
			const path = route( [ [ rough[ k - 1 ], s ] ], T, ( p, c ) => c === s && turnOk( p, c, s1 ), pref );
			if ( ! path ) throw new Error( 'no legal lap' );
			path.pop(); // the last point is the start again
			const bad = breaksViaWay( path );
			if ( bad ) throw new Error( 'route breaks a turn restriction: ' + bad );
			return path;

		};

		const asTrack = path => {

			const pts = [], cum = [ 0 ];
			for ( let k = 0; k < path.length; k ++ ) { const i = path[ k ]; pts.push( r2( PX[ i ] ), r2( PZ[ i ] ), r2( PH[ i ] ) ); if ( k ) cum.push( cum[ k - 1 ] + Math.hypot( PX[ i ] - PX[ path[ k - 1 ] ], PZ[ i ] - PZ[ path[ k - 1 ] ] ) ); }
			const len = cum[ cum.length - 1 ] + Math.hypot( PX[ path[ 0 ] ] - PX[ path[ path.length - 1 ] ], PZ[ path[ 0 ] ] - PZ[ path[ path.length - 1 ] ] );
			// gates about every 350 m (index into the points), the first one is start / finish
			const nG = Math.max( 4, Math.round( len / 350 ) ), gates = [];
			for ( let g = 0; g < nG; g ++ ) { const want = len * g / nG; let k = 0; while ( k < cum.length - 2 && cum[ k ] < want ) k ++; gates.push( k ); }
			return { len: Math.round( len ), pts, gates };

		};

		const game = { tracks: [], sprints: [], cams: [], zones: [], views: [], tokens: [] };
		const ll = ( lat, lon ) => { const { E, N } = toLest( lat, lon ); return [ E - OE, - ( N - ON ) ]; };
		// streets: the loop in driving order (a way point where each street meets the next one), or way points given as
		// coordinates on those streets (via). back: out and back along the same streets. Reverse is routed on its own,
		// so it uses the other carriageway and its own legal turns instead of driving the forward lap backwards.
		const TRACKS = [
			// back to Kaarli pst along Estonia pst: from Pärnu mnt at Vabaduse väljak it is straight on only
			{ id: 'vanalinn2', name: 'Vanalinna ring', streets: [ 'Kaarli pst', 'Toompuiestee', 'Rannamäe tee', 'Põhja pst', 'Mere pst', 'Estonia pst' ] },
			{ id: 'pirita2', name: 'Pirita rannatee', streets: [ 'Narva mnt', 'Pirita tee', 'Merivälja tee', 'Pirita tee' ], back: true },
			// Sõpruse pst out to Mustamäe, Tammsaare tee, back along Mustamäe tee past the Hipodroom, round the bend onto
			// Endla and right onto Koskla to Sõpruse pst (in real traffic the right turn back is not at the Kristiine junction)
			{ id: 'mustamae2', name: 'Mustamäe ring', streets: [ 'Sõpruse pst', 'A. H. Tammsaare tee', 'Mustamäe tee', 'Endla', 'Koskla' ] },
			{ id: 'lasnamae2', name: 'Lasnamäe kanal', streets: [ 'Juhan Smuuli tee', 'Laagna tee', 'Mustakivi tee', 'Peterburi tee' ] },
			// the historic Pirita-Kose-Kloostrimetsa motorcycle circuit (1933-2006), on the roads of its route relation in
			// OpenStreetMap: start and finish by Kose mets. swap: the lap routed below as reverse is the real direction,
			// so it is the forward lap in the game (Martin's call, Nov 2026). Routed as written: west to Pirita tee,
			// Merivälja tee, Kloostrimetsa tee, through the Padaorg bend (Uus kurv) onto Lükati tee, over Lükati sild and back
			{ id: 'kloostrimetsa3', name: 'Kloostrimetsa ring', swap: true, rel: 'Pirita-Kose-Kloostrimetsa ringrada', start: [ 59.4589, 24.8489 ], via: [ [ 59.46539, 24.83072 ], [ 59.46696, 24.85192 ], [ 59.46703, 24.86842 ], [ 59.46381, 24.86683 ] ] },
		];
		for ( const T of TRACKS ) {

			try {

				const S = T.streets || [], W = [];
				let pref = r => S.includes( r.name ) ? 0.45 : 1, lead = 150, RW = null, rpref = null;
				if ( T.rel ) {

					// along the roads of the route relation; any other road costs more
					const R = new Set( ( routeRels.get( T.rel ) || [] ).map( id => wayRoad.get( id ) ).filter( Boolean ) );
					if ( ! R.size ) throw new Error( 'route relation not found: ' + T.rel );
					const pts = [];
					for ( const r of R ) if ( legal( r ) ) for ( const i of r.chain ) pts.push( i );
					pref = r => R.has( r ) ? 0.4 : 3;
					// the start line on the given spot: the first way point, the lap starts right there
					for ( const [ la, lo ] of [ T.start, ...T.via ] ) W.push( near( la, lo, pts ) );
					lead = 1;
					// reverse: the same spots, but on any carriageway of those roads (the relation is one-way in places)
					const names = new Set( [ ...R ].map( r => r.name ).filter( Boolean ) ), all = [];
					for ( const r of car ) if ( legal( r ) && ( R.has( r ) || names.has( r.name ) ) ) for ( const i of r.chain ) all.push( i );
					RW = [ T.start, ...[ ...T.via ].reverse() ].map( ( [ la, lo ] ) => near( la, lo, all ) );
					rpref = r => R.has( r ) || names.has( r.name ) ? 0.45 : 1.5;

				}
				// way points: where each street meets the next one (a loop: the last meets the first)
				else if ( T.back ) { W.push( meet( S[ 0 ], S[ 1 ] ) ); W.push( meet( S[ 1 ], S[ 2 ], W[ 0 ].c ) ); }
				else { for ( let k = 1; k < S.length; k ++ ) W.push( meet( S[ k - 1 ], S[ k ], W.length ? W[ W.length - 1 ].c : undefined ) ); W.unshift( meet( S[ S.length - 1 ], S[ 0 ], W[ 0 ].c ) ); }
				const fwd = asTrack( loop( W, pref, lead ) );
				// reverse: the same way points the other way round (an out and back starts from the far end)
				if ( ! RW ) RW = T.back ? [ ...W ].reverse() : [ W[ 0 ], ...W.slice( 1 ).reverse() ];
				let rev = null;
				try { rev = asTrack( loop( RW, rpref || pref, lead ) ); } catch ( e ) { console.log( 'track reverse skipped:', T.name, String( e.message || e ) ); }
				// swap: the lap routed as "reverse" is the real driving direction of the circuit, so the two change places
				if ( T.swap && rev ) game.tracks.push( { id: T.id, name: T.name, ...rev, r: fwd } );
				else game.tracks.push( { id: T.id, name: T.name, ...fwd, r: rev } );
				console.log( 'track', T.name, ( fwd.len / 1000 ).toFixed( 1 ), 'km', fwd.pts.length / 3, 'points', fwd.gates.length, 'gates', rev ? 'reverse ' + ( rev.len / 1000 ).toFixed( 1 ) + ' km' : 'no reverse' );

			} catch ( e ) { console.log( 'track skipped:', T.name, String( e.message || e ) ); }

		}
		// nearest drivable street point (not a service road, not a bridge or tunnel)
		const snapGrid = new Map();
		for ( const r of car ) { if ( r.kind > 2 || r.type ) continue; for ( const i of r.chain ) { const k = Math.floor( PX[ i ] / 100 ) + ',' + Math.floor( PZ[ i ] / 100 ); if ( ! snapGrid.has( k ) ) snapGrid.set( k, [] ); snapGrid.get( k ).push( i ); } }
		const snap = ( x, z, maxD = 400 ) => {

			let best = - 1, bd = maxD * maxD;
			const R = Math.ceil( maxD / 100 );
			for ( let gx = - R; gx <= R; gx ++ ) for ( let gz = - R; gz <= R; gz ++ ) for ( const i of snapGrid.get( ( Math.floor( x / 100 ) + gx ) + ',' + ( Math.floor( z / 100 ) + gz ) ) || [] ) { const d = ( PX[ i ] - x ) ** 2 + ( PZ[ i ] - z ) ** 2; if ( d < bd ) { bd = d; best = i; } }
			return best;

		};

		const SPR = [ [ 'Kristiine - Pirita', 59.42735, 24.72105, 59.4668, 24.8280 ], [ 'Telliskivi - Ülemiste', 59.44006, 24.72893, 59.4223, 24.7985 ], [ 'Mustamäe - Lennusadam', 59.4048, 24.6885, 59.4516, 24.738 ], [ 'Kadriorg - Vabaduse väljak', 59.43808, 24.78886, 59.43353, 24.7443 ] ];
		for ( const [ name, la, lo, lb, lob ] of SPR ) {

			const a = snap( ...ll( la, lo ) ), b = snap( ...ll( lb, lob ) );
			if ( a < 0 || b < 0 ) { console.log( 'sprint skipped', name ); continue; }
			game.sprints.push( { name, a: [ r2( PX[ a ] ), r2( PZ[ a ] ), r2( PH[ a ] ) ], b: [ r2( PX[ b ] ), r2( PZ[ b ] ), r2( PH[ b ] ) ], air: Math.round( Math.hypot( PX[ a ] - PX[ b ], PZ[ a ] - PZ[ b ] ) ) } );

		}

		const ZONES = [ [ 'Haabersti ring', 'Paldiski mnt', 'Rannamõisa tee' ], [ 'Viru ring', 'Narva mnt', 'Pärnu mnt' ], [ 'Kristiine ristmik', 'Endla', 'Sõpruse pst' ], [ 'Ülemiste', 'Tartu mnt', 'Peterburi tee' ], [ 'Balti jaam', 'Toompuiestee', 'Rannamäe tee' ], [ 'Vabaduse väljak', 'Kaarli pst', 'Pärnu mnt' ], [ 'Järve', 'Pärnu mnt', 'Järvevana tee' ], [ 'Mustamäe', 'A. H. Tammsaare tee', 'Sõpruse pst' ], [ 'Lasnamäe', 'Laagna tee', 'Mustakivi tee' ] ];
		for ( const [ name, A, B ] of ZONES ) { try { const m = meet( A, B ); let x = 0, z = 0; for ( const i of m.set ) { x += PX[ i ]; z += PZ[ i ]; } game.zones.push( [ name, r2( x / m.set.size ), r2( z / m.set.size ), 110 ] ); } catch ( e ) { console.log( 'zone skipped:', name, String( e.message || e ) ); } }
		// car parks: the open surface lots of the two shopping centres (OpenStreetMap ways 48915225 and 34149727),
		// the centre of the lot and a radius that covers it. The parked cars stay, they are part of the fun.
		const LOTS = [ [ 'Ülemiste keskuse parkla', 59.42208, 24.79077, 100 ], [ 'Rocca al Mare keskuse parkla', 59.42615, 24.65357, 110 ] ];
		for ( const [ name, la, lo, rad ] of LOTS ) { const [ x, z ] = ll( la, lo ); game.zones.push( [ name, r2( x ), r2( z ), rad ] ); }

		// the fifteen viewpoints, in the order of a tour from west to east. A pair of street names instead of
		// coordinates means "where these two streets meet".
		const VIEWS = [ [ 'Kakumäe Haven', 59.4487, 24.5872 ], [ 'Haabersti ringtee', 59.4267, 24.6455 ], [ 'Stroomi rand', 59.4420, 24.6880 ], [ 'Nõmme turu parkla', 59.3885, 24.6848 ], [ 'Kristiine ristmik', 59.4272, 24.7215 ],
			[ 'Telliskivi', 59.4401, 24.7289 ], [ 'Lennusadam', 59.4516, 24.7380 ], [ 'Linnahall', 59.4460, 24.7530 ], [ 'Lauluväljak', 59.4446, 24.8075 ], [ 'Kadrioru loss', 59.4385, 24.7910 ],
			[ 'Maarjamäe memoriaal', 59.4560, 24.8130 ], [ 'Pirita klooster', 59.4668, 24.8360 ], [ 'Teletorn', 59.4712, 24.8875 ], [ 'Peterburi tee ja Lagedi tee ring', 'Peterburi tee', 'Lagedi tee' ], [ 'Lennujaama parkla', 59.4160, 24.8010 ] ];
		for ( const [ name, la, lo ] of VIEWS ) {

			let x, z;
			if ( typeof la === 'string' ) { try { const m = meet( la, lo ); x = 0; z = 0; for ( const i of m.set ) { x += PX[ i ]; z += PZ[ i ]; } x /= m.set.size; z /= m.set.size; } catch ( e ) { console.log( 'view skipped', name, String( e.message || e ) ); continue; } }
			else [ x, z ] = ll( la, lo );
			const i = snap( x, z, 600 );
			if ( i < 0 ) { console.log( 'view skipped', name ); continue; }
			game.views.push( [ name, r2( PX[ i ] ), r2( PZ[ i ] ), r2( PH[ i ] ), Math.round( x ), Math.round( z ) ] );

		}

		// speed cameras: the mapped ones plus the fixed list below (added to the props further down)
		for ( const [ p, t ] of nodeTags ) if ( t.highway === 'speed_camera' && inside( nx[ p ], nz[ p ] ) ) { const i = snap( nx[ p ], nz[ p ], 60 ); if ( i >= 0 ) game.cams.push( [ r2( PX[ i ] ), r2( PZ[ i ] ) ] ); }
		for ( const [ lat, lon ] of [ [ 59.44458723857479, 24.79708873943973 ], [ 59.44265859068342, 24.79388862019304 ], [ 59.427181984104614, 24.720624787474502 ], [ 59.4338, 24.7700 ], [ 59.4215, 24.7480 ], [ 59.4060, 24.7010 ], [ 59.4385, 24.8400 ], [ 59.4290, 24.6600 ] ] ) { const i = snap( ...ll( lat, lon ), 300 ); if ( i >= 0 && ! game.cams.some( c => Math.hypot( c[ 0 ] - PX[ i ], c[ 1 ] - PZ[ i ] ) < 150 ) ) game.cams.push( [ r2( PX[ i ] ), r2( PZ[ i ] ) ] ); }

		// hidden tokens: one on a back street or car park lane in each cell of a 10 x 10 grid over the city, 50 of them
		const cells = new Map(), hsh = i => { const h = Math.sin( PX[ i ] * 12.9898 + PZ[ i ] * 78.233 ) * 43758.5453; return h - Math.floor( h ); };
		for ( const r of car ) { if ( r.kind !== 3 || r.type ) continue; for ( const i of r.chain ) { if ( Math.hypot( PX[ i ] - 295, PZ[ i ] + 50 ) > 7000 ) continue; const k = Math.floor( ( PX[ i ] + 7000 ) / 1400 ) + ',' + Math.floor( ( PZ[ i ] + 7000 ) / 1400 ); const c = cells.get( k ); if ( ! c || hsh( i ) < hsh( c ) ) cells.set( k, i ); } }
		const picks = [ ...cells.values() ].sort( ( a, b ) => hsh( a ) - hsh( b ) ).slice( 0, 50 );
		for ( const i of picks ) game.tokens.push( [ r2( PX[ i ] ), r2( PZ[ i ] ), r2( PH[ i ] ) ] );
				// everything inside the playable circle (the city limit is 11 km from the centre)
		const inPlay = ( x, z ) => Math.hypot( x, z ) < 9800;
		game.cams = game.cams.filter( c => inPlay( c[ 0 ], c[ 1 ] ) );
		game.views = game.views.filter( v => inPlay( v[ 1 ], v[ 2 ] ) );
		game.zones = game.zones.filter( v => inPlay( v[ 1 ], v[ 2 ] ) );
		game.tokens = game.tokens.filter( v => inPlay( v[ 0 ], v[ 1 ] ) );
		writeFileSync( `${OUT}/game.json`, JSON.stringify( game ) );
		console.log( 'game data: tracks', game.tracks.length, 'sprints', game.sprints.length, 'cameras', game.cams.length, 'drift zones', game.zones.length, 'viewpoints', game.views.length, 'tokens', game.tokens.length );
		extra.roadStats.tracks = game.tracks.length;

	}

	// ---- how one stretch of a street runs into the next ----
	// A street is mapped as a row of ways, cut wherever the number of lanes changes. Drawn one way at a time, a
	// two-lane stretch ended in a square edge and a three-lane block began. Now the wider way narrows to its
	// neighbour over the last metres (a taper, as built), and its lane lines run on from the neighbour's.
	const cumOf = r => { const ch = r.chain, cs = [ 0 ]; for ( let k = 1; k < ch.length; k ++ ) cs.push( cs[ k - 1 ] + Math.hypot( PX[ ch[ k ] ] - PX[ ch[ k - 1 ] ], PZ[ ch[ k ] ] - PZ[ ch[ k - 1 ] ] ) ); return cs; };
	const street = r => r.kind <= 2 && ! r.tram && r.chain && r.chain.length > 1;
	// tapers also on service roads (a 3 m drive on from a 4.5 m service road used to end in a square step)
	const taperable = r => r.kind <= 3 && ! r.tram && r.chain && r.chain.length > 1;
	const throughW = new Map(); // road point -> widest street that runs on through it
	const endsAt = new Map(), usesAt = new Map(); // road point -> street ends there [ road, 0 start | 1 end ]; -> how many street arms meet there
	for ( const r of car ) {

		if ( ! taperable( r ) ) continue;
		r.cs = cumOf( r ); r.len = r.cs[ r.cs.length - 1 ];
		r.tp = [ 0, r.width, - 1, 0, 0, r.width, - 1, 0 ]; // taper at the start, at the end: length, width there, the neighbour's lanes and forward lanes
		const ch = r.chain;
		ch.forEach( ( p, k ) => usesAt.set( p, ( usesAt.get( p ) || 0 ) + ( k === 0 || k === ch.length - 1 ? 1 : 2 ) ) );
		for ( let k = 1; k < ch.length - 1; k ++ ) throughW.set( ch[ k ], Math.max( throughW.get( ch[ k ] ) || 0, r.width ) );
		for ( const e of [ 0, 1 ] ) { const p = e ? ch[ ch.length - 1 ] : ch[ 0 ]; if ( ! endsAt.has( p ) ) endsAt.set( p, [] ); endsAt.get( p ).push( [ r, e ] ); }

	}

	let tapers = 0, rampTapers = 0;
	// the direction a way leaves a node in (towards its second point, at least ~6 m along)
	const outDir = ( r, e ) => {

		const ch = r.chain, n = ch.length, p0 = e ? ch[ n - 1 ] : ch[ 0 ];
		let k = e ? n - 2 : 1, q = ch[ k ];
		while ( Math.hypot( PX[ q ] - PX[ p0 ], PZ[ q ] - PZ[ p0 ] ) < 6 && ( e ? k > 0 : k < n - 1 ) ) { k += e ? - 1 : 1; q = ch[ k ]; }
		const dx = PX[ q ] - PX[ p0 ], dz = PZ[ q ] - PZ[ p0 ], l = Math.hypot( dx, dz ) || 1;
		return [ dx / l, dz / l ];

	};
	const STRAIGHT = Math.cos( 145 * Math.PI / 180 ); // outgoing directions at least 145 degrees apart: one runs on from the other
	for ( const [ p, E ] of endsAt ) {

		if ( E.length < 2 ) continue;
		// Where more arms meet (a slip road leaves, a side street joins), the way and its straight continuation still taper
		// into each other: each end is paired with its straightest partner, if that is mutual. Cross streets are left alone.
		if ( E.length !== 2 || usesAt.get( p ) !== 2 || E[ 0 ][ 0 ] === E[ 1 ][ 0 ] ) {

			const D = E.map( ( [ r, e ] ) => outDir( r, e ) );
			const best = i => { let q = - 1, bc = STRAIGHT; for ( let j = 0; j < E.length; j ++ ) { if ( j === i || E[ j ][ 0 ] === E[ i ][ 0 ] ) continue; const c = D[ i ][ 0 ] * D[ j ][ 0 ] + D[ i ][ 1 ] * D[ j ][ 1 ]; if ( c < bc ) { bc = c; q = j; } } return q; };
			for ( let i = 0; i < E.length; i ++ ) {

				const j = best( i );
				if ( j < i || best( j ) !== i ) continue;
				const [ R, e ] = E[ i ], [ P, pe ] = E[ j ];
				if ( R.type !== P.type && ( R.type === 2 || P.type === 2 ) ) continue;
				if ( Math.abs( R.width - P.width ) < 0.2 ) continue;
				// only where the other arms are slip roads (they leave close along the pair); at a junction of cross streets the
				// approach keeps its full width up to the stop line, turn lanes and all
				const SLIP = Math.cos( 45 * Math.PI / 180 );
				// A cross street that is only a drive (narrower than the step it would have to cover) does not make a junction
				// either: its few metres of asphalt cannot hide a road that narrows from 14 to 7 m.
				const small = w => w < Math.min( 6, Math.abs( R.width - P.width ) * 1.5 );
				if ( ! small( throughW.get( p ) || 0 ) ) continue;
				if ( ! E.every( ( a, k ) => k === i || k === j || a[ 0 ] === R || a[ 0 ] === P || small( a[ 0 ].width ) || D[ k ][ 0 ] * D[ i ][ 0 ] + D[ k ][ 1 ] * D[ i ][ 1 ] > SLIP || D[ k ][ 0 ] * D[ j ][ 0 ] + D[ k ][ 1 ] * D[ j ][ 1 ] > SLIP ) ) continue;
				const [ W, we, N ] = R.width > P.width ? [ R, e, P ] : [ P, pe, R ];
				const o = we * 4;
				if ( W.tp[ o ] ) continue;
				// a lane that leaves into a slip road narrows over about the same distance as one that just ends
				W.tp[ o ] = Math.min( W.len * 0.45, Math.max( 16, Math.min( 90, ( W.width - N.width ) * 22 ) ) ); W.tp[ o + 1 ] = N.width;
				if ( W.oneway === N.oneway && W.mark && N.mark ) { W.tp[ o + 2 ] = N.lanes; W.tp[ o + 3 ] = N.oneway ? 0 : N.lanesF ? ( we !== ( W === R ? pe : e ) ? N.lanesF : N.lanes - N.lanesF ) : 0; }
				rampTapers ++;

			}

			continue;

		}

		// where the street bends at the joint, the square ends of the two ways leave a wedge open on the outside: a round cap closes it
		if ( inside( PX[ p ], PZ[ p ] ) && E[ 0 ][ 0 ].type !== 2 && E[ 1 ][ 0 ].type !== 2 ) { const c = C( PX[ p ], PZ[ p ] ); ( c.jc || ( c.jc = [] ) ).push( r2( PX[ p ] ), r2( PZ[ p ] ), r2( Math.min( E[ 0 ][ 0 ].width, E[ 1 ][ 0 ].width ) / 2 ), r2( PH[ p ] ), Math.max( E[ 0 ][ 0 ].surf, E[ 1 ][ 0 ].surf ) ); }
		for ( const [ a, b ] of [ E, [ E[ 1 ], E[ 0 ] ] ] ) {

			const [ R, e ] = a, [ P, pe ] = b;
			if ( R.type !== P.type && ( R.type === 2 || P.type === 2 ) ) continue;
			const same = e !== pe; // both ways run the same direction through the joint
			let n = - 1, f = 0;
			if ( R.oneway === P.oneway && R.mark && P.mark ) { n = P.lanes; f = P.oneway ? 0 : P.lanesF ? ( same ? P.lanesF : P.lanes - P.lanesF ) : 0; }
			const o = e * 4;
			R.tp[ o + 2 ] = n; R.tp[ o + 3 ] = f;
			// a lane comes in over about 75 m, as on the street (it was 27 m: a visible bulge)
			if ( R.width > P.width + 0.2 ) { R.tp[ o ] = Math.min( R.len * 0.45, Math.max( 16, Math.min( 90, ( R.width - P.width ) * 22 ) ) ); R.tp[ o + 1 ] = P.width; tapers ++; }

		}

	}

	console.log( 'lane changes with a taper', tapers, 'at junctions and slip roads', rampTapers );
	const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * ( 3 - 2 * t );
	const widthAt = ( r, s ) => { if ( ! r.tp ) return r.width; const T = r.tp; let w = r.width; if ( T[ 0 ] ) w += ( T[ 1 ] - r.width ) * ( 1 - ease( s / T[ 0 ] ) ); if ( T[ 4 ] ) w += ( T[ 5 ] - r.width ) * ( 1 - ease( ( r.len - s ) / T[ 4 ] ) ); return w; };
	// point of a street at distance s from its start: x, z, height, direction
	const along = ( r, s ) => {

		const ch = r.chain, cs = r.cs;
		let k = 0; while ( k + 2 < ch.length && cs[ k + 1 ] < s ) k ++;
		const a = ch[ k ], b = ch[ k + 1 ], l = cs[ k + 1 ] - cs[ k ] || 1, t = Math.max( 0, Math.min( 1, ( s - cs[ k ] ) / l ) );
		return [ PX[ a ] + ( PX[ b ] - PX[ a ] ) * t, PZ[ a ] + ( PZ[ b ] - PZ[ a ] ) * t, PH[ a ] + ( PH[ b ] - PH[ a ] ) * t, ( PX[ b ] - PX[ a ] ) / l, ( PZ[ b ] - PZ[ a ] ) / l ];

	};

	// lane width as roads.js laneW draws it
	const laneW = ( W, n ) => { const l = W / Math.max( 1, n ); return l > 3.9 ? 3.6 : l; };
	// ---- paint at the junctions: stop lines at the traffic lights and stop signs, arrows in the mapped turn lanes ----
	{

		const yawA = ( dx, dz ) => r2( Math.atan2( dx, dz ) );
		const tagOf = new Map(); for ( const [ p, t ] of nodeTags ) tagOf.set( p, t );
		let arrows = 0, stops = 0;
		for ( const r of car ) {

			if ( ! street( r ) || ! r.mark || r.type === 2 || r.len < 10 ) continue;
			const ch = r.chain, n = Math.max( 1, r.lanes );
			// the mapped nodes of the way and where they lie along it
			const sOf = []; { let q = 0; for ( const nd of r.pts ) { const pid = nodePid.get( nd ); while ( q < ch.length - 1 && ch[ q ] !== pid ) q ++; sOf.push( r.cs[ q ] ); } }
			const lf = r.oneway ? n : r.lanesF || Math.ceil( n / 2 ), lb = r.oneway ? 0 : n - lf;
			for ( const dir of r.oneway ? [ r.back ? - 1 : 1 ] : [ 1, - 1 ] ) {

				const fwd = dir === 1, endP = fwd ? ch[ ch.length - 1 ] : ch[ 0 ], endN = fwd ? r.pts[ r.pts.length - 1 ] : r.pts[ 0 ];
				const junction = ( usesAt.get( endP ) || 0 ) >= 3;
				const nl = r.oneway ? n : fwd ? lf : lb; // lanes in this direction
				if ( nl < 1 ) continue;
				const D = s => fwd ? r.len - s : s; // distance before the end of travel -> position along the way
				const place = ( d, lat ) => { const s = D( d ), [ x, z, y, dx, dz ] = along( r, s ); return [ x + dz * lat, z - dx * lat, y, dx * dir, dz * dir, ( along( r, Math.min( r.len, s + 1.5 ) )[ 2 ] - along( r, Math.max( 0, s - 1.5 ) )[ 2 ] ) / 3 * dir ]; };
				// lanes of this direction, counted from the driver's left: lateral offsets (left of the way direction positive)
				const laneAt = ( j, d ) => { const w = widthAt( r, D( d ) ), lw = laneW( w, n ); if ( r.oneway ) return ( r.back ? - 1 : 1 ) * ( w / 2 - lw * ( j + 0.5 ) ); const mid = - w / 2 + w / n * lf; return fwd ? mid - lw * ( j + 0.5 ) : mid + lw * ( j + 0.5 ); };
				// stop lines: at the lights (a signal on the approach, a signalled crossing, or the junction itself) and at stop signs
				let stopsD = [];
				const endT = tagOf.get( endN );
				if ( junction && endT && endT.highway === 'traffic_signals' ) { let w = 0; for ( const [ o ] of endsAt.get( endP ) || [] ) w = Math.max( w, o.width ); stopsD.push( Math.max( 4, w / 2 + 1.2 ) ); }
				const marked = [];
				r.pts.forEach( ( nd, k ) => {

					const t = tagOf.get( nd ); if ( ! t ) return;
					const d = fwd ? r.len - sOf[ k ] : sOf[ k ];
					if ( d < 0.5 ) return;
					const sigDir = t[ 'traffic_signals:direction' ] || t.direction || '';
					if ( ( sigDir === 'forward' && ! fwd ) || ( sigDir === 'backward' && fwd ) ) return;
					if ( t.highway === 'crossing' && t.crossing !== 'unmarked' && t.crossing !== 'no' ) marked.push( d );
					if ( t.highway === 'crossing' && ( t.crossing === 'traffic_signals' || t[ 'crossing:signals' ] === 'yes' ) ) stopsD.push( d + 3.4 ); // before the zebra
					else if ( ( t.highway === 'traffic_signals' || t.highway === 'stop' ) && ( sigDir || junction && d < 40 ) ) stopsD.push( d + 0.3 );

				} );
				// a marked crossing between the line and the junction: the line goes before it; lines close together are one
				stopsD = stopsD.map( d => { for ( const m of marked ) if ( m + 3.4 > d && m < d + 9 ) d = m + 3.4; return d; } ).sort( ( a, b ) => b - a ).filter( ( d, i, A ) => d < r.len - 1 && ( i === 0 || A[ i - 1 ] - d > 12 ) );
				for ( const stopD of stopsD ) {

					const a = laneAt( 0, stopD ), b = laneAt( nl - 1, stopD ), lw = laneW( widthAt( r, D( stopD ) ), n );
					const [ x, z, y, dx, dz ] = place( stopD, ( a + b ) / 2 );
					if ( inside( x, z ) ) { ( C( x, z ).sl || ( C( x, z ).sl = [] ) ).push( r2( x ), r2( z ), r2( y ), yawA( dx, dz ), r2( ( Math.abs( a - b ) + lw ) / 2 - 0.12 ) ); stops ++; }

				}

				const stopD = stopsD.length ? stopsD[ stopsD.length - 1 ] : - 1;
				// arrows: where turn lanes are mapped, one in every lane before the junction and again further back
				const turn = fwd ? r.turnF : r.turnB;
				if ( turn && junction && turn.length === nl && nl >= 2 && turn.some( m => m ) ) {

					const d0 = ( stopD > 0 ? stopD : Math.max( 6, r.width / 2 + 2 ) ) + 5;
					for ( const d of [ d0, d0 + 28 ] ) {

						if ( d > r.len - 3 ) continue;
						turn.forEach( ( m, j ) => {

							if ( ! m ) return;
							const [ x, z, y, dx, dz, slope ] = place( d, laneAt( j, d ) );
							if ( inside( x, z ) ) { ( C( x, z ).ar || ( C( x, z ).ar = [] ) ).push( r2( x ), r2( z ), r2( y ), yawA( dx, dz ), m, Math.round( slope * 1000 ) / 1000 ); arrows ++; }

						} );

					}

				}

				// in front of a junction the lanes are parted by a solid line
				if ( junction && nl >= 2 ) r.solid = ( r.solid || 0 ) | ( fwd ? 1 : 2 );

			}

		}

		console.log( 'stop lines', stops, 'lane arrows', arrows );

	}

	// Retaining walls. A street on an embankment or in a cutting with no room for a bank beside it (another street or a
	// railway a few metres away at another level) runs between vertical walls, as the ramps of the Ülemiste viaduct on
	// Peterburi tee and the cuttings of the Ülemiste tunnel do. Before, the game blended the ground from the raised road down
	// to the street beside it over its 5 m ground mesh: saw-tooth banks. A walled stretch has a wall on both sides, except
	// where a road at the same height runs alongside (the other carriageway): that road is walled too and carries the wall
	// on its far side. Chunk key `rw`: wall segments [ ax, az, ay, bx, bz, by, foot, room ] (y: the road at the wall; foot: the
	// level outside, which holds for room metres), the outside to the left of a -> b; listed in every chunk within 16 m
	// (roads.js draws a segment in the chunk of its middle).
	{

		const RG = new Map(), RC = 25;
		for ( const [ refs, t ] of ways ) {

			if ( ! RAIL.test( t.railway || '' ) || t.railway === 'tram' || ( t.tunnel && t.tunnel !== 'no' ) || ( t.bridge && t.bridge !== 'no' ) ) continue;
			const pts = refs.map( find );
			if ( pts.some( i => i < 0 ) ) continue;
			for ( let k = 0; k + 1 < pts.length; k ++ ) {

				const ax = nx[ pts[ k ] ], az = nz[ pts[ k ] ], bx = nx[ pts[ k + 1 ] ], bz = nz[ pts[ k + 1 ] ];
				for ( let i = Math.floor( Math.min( ax, bx ) / RC ); i <= Math.floor( Math.max( ax, bx ) / RC ); i ++ ) for ( let j = Math.floor( Math.min( az, bz ) / RC ); j <= Math.floor( Math.max( az, bz ) / RC ); j ++ ) {

					const key = i * 100003 + j; let c = RG.get( key ); if ( ! c ) RG.set( key, c = [] ); c.push( ax, az, bx, bz );

				}

			}

		}

		const segD = ( x, z, ax, az, bx, bz ) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ); return [ Math.hypot( x - ax - dx * t, z - az - dz * t ), t ]; };
		const nearRail = ( x, z, R ) => { const c = RG.get( Math.floor( x / RC ) * 100003 + Math.floor( z / RC ) ); if ( c ) for ( let k = 0; k < c.length; k += 4 ) if ( segD( x, z, c[ k ], c[ k + 1 ], c[ k + 2 ], c[ k + 3 ] )[ 0 ] < R ) return true; return false; };
		// ground roads (not this one) whose carriageway covers (x, z): [ height there, road index, segment index ]
		const kOf = new Map();
		const segK = ( oi, c ) => { let m = kOf.get( oi ); if ( ! m ) { m = new Map(); car[ oi ].chain.forEach( ( p, k ) => { if ( ! m.has( p ) ) m.set( p, k ); } ); kOf.set( oi, m ); } return m.get( c ); };
		const roadsAt = ( x, z, ri ) => {

			const out = [], seen = new Set();
			const gx = Math.floor( x / SG ), gz = Math.floor( z / SG );
			for ( let i = gx - 1; i <= gx + 1; i ++ ) for ( let j = gz - 1; j <= gz + 1; j ++ ) {

				const S = segGrid.get( i + ',' + j );
				if ( ! S ) continue;
				for ( let q = 0; q < S.length; q += 3 ) {

					const c = S[ q ], d = S[ q + 1 ], oi = S[ q + 2 ], o = car[ oi ];
					if ( oi === ri || o.type !== 0 || o.kind > 3 || o.tram ) continue;
					const key = c + ',' + d; if ( seen.has( key ) ) continue; seen.add( key );
					const [ dd, t ] = segD( x, z, PX[ c ], PZ[ c ], PX[ d ], PZ[ d ] );
					if ( dd > o.width / 2 + 0.3 ) continue;
					out.push( [ PH[ c ] + ( PH[ d ] - PH[ c ] ) * t, oi, segK( oi, c ) ] );

				}

			}

			return out;

		};

		const hwAt = ( r, k ) => ( r.cs && r.tp ? widthAt( r, r.cs[ k ] ) : r.width ) / 2;
		const W = new Map(); // road -> per segment: 1 walled
		const live = r => r.type === 0 && r.kind <= 3 && ! r.tram && r.chain && r.chain.length > 1;
		const geo = ( r, k ) => {

			const a = r.chain[ k ], b = r.chain[ k + 1 ], l = Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] ) || 1;
			return { a, b, l, mx: ( PX[ a ] + PX[ b ] ) / 2, mz: ( PZ[ a ] + PZ[ b ] ) / 2, my: ( PH[ a ] + PH[ b ] ) / 2, lx: ( PZ[ b ] - PZ[ a ] ) / l, lz: - ( PX[ b ] - PX[ a ] ) / l, hw: Math.max( hwAt( r, k ), hwAt( r, k + 1 ) ) };

		};

		// Which stretches: another ground road (or a railway) beside this one and more than 1 m below it, within the room a
		// 1:1.6 bank would need. The wall belongs to the upper road (a street in a cutting beside a higher one gets it from
		// that one; the cuttings to a tunnel are walled on their own). (The terrain model cannot tell: smoothed, it spreads an embankment 15 m to each side, so
		// a ramp looks hardly raised above it.) foot: the level outside the wall, per segment and side (the other road's
		// height where one was found, else the terrain 15 m out); room: how far out that level holds.
		const foot = new Map(); // road -> Float32Array( 4 per segment: foot left, room left, foot right, room right )
		let tested = 0;
		car.forEach( ( r, ri ) => {

			if ( ! live( r ) ) return;
			const n = r.chain.length - 1, f = new Uint8Array( n ), F = new Float32Array( n * 4 ).fill( NaN );
			for ( let k = 0; k < n; k ++ ) {

				const g = geo( r, k );
				const isTrench = trench[ g.a ] && trench[ g.b ] && g.my < terrain( g.mx, g.mz ) - 1.0;
				// quick test first: any other ground road segment near at another height
				let near = isTrench;
				if ( ! near ) {

					const S = [];
					for ( let i = Math.floor( ( g.mx - 40 ) / SG ); i <= Math.floor( ( g.mx + 40 ) / SG ); i ++ ) for ( let j = Math.floor( ( g.mz - 40 ) / SG ); j <= Math.floor( ( g.mz + 40 ) / SG ); j ++ ) S.push( ...( segGrid.get( i + ',' + j ) || [] ) );
					for ( let q = 0; q < S.length && ! near; q += 3 ) { const oi = S[ q + 2 ]; if ( oi === ri || car[ oi ].type !== 0 ) continue; const c = S[ q ]; if ( PH[ c ] < g.my - 1.0 && Math.hypot( PX[ c ] - g.mx, PZ[ c ] - g.mz ) < 40 ) near = true; }
					if ( ! near && nearRail( g.mx, g.mz, 20 ) ) near = true;

				}

				if ( ! near ) continue;
				tested ++;
				for ( const sd of [ 1, - 1 ] ) {

					const o = sd > 0 ? 0 : 2;
					for ( let d = g.hw + 0.8; d <= g.hw + 14; d += 1 ) {

						const px = g.mx + g.lx * sd * d, pz = g.mz + g.lz * sd * d, room = d - g.hw;
						const R = roadsAt( px, pz, ri );
						if ( R.some( q => Math.abs( q[ 0 ] - g.my ) <= 1.0 ) ) break; // a road at this level: the street goes on there
						const lo = R.find( q => q[ 0 ] < g.my - 1.0 && room < 1.6 * ( g.my - q[ 0 ] ) + 2.5 && ! trench[ car[ q[ 1 ] ].chain[ q[ 2 ] ] ] ); // a cutting to a tunnel has its own walls
						if ( lo ) { f[ k ] = 1; F[ k * 4 + o ] = lo[ 0 ]; F[ k * 4 + o + 1 ] = room; break; }
						if ( nearRail( px, pz, 2.6 ) ) { const t = terrainRaw( px, pz ); if ( t < g.my - 1.0 && room < 1.6 * ( g.my - t ) + 2.5 ) { f[ k ] = 1; F[ k * 4 + o ] = t; F[ k * 4 + o + 1 ] = room; break; } }

					}

				}

				if ( isTrench ) f[ k ] = 1;

			}

			// gaps of up to 3 segments are closed, stretches under 16 m dropped
			for ( let k = 0; k < n; k ++ ) if ( ! f[ k ] ) { let e = k; while ( e < n && ! f[ e ] ) e ++; if ( k > 0 && e < n && e - k <= 3 ) for ( let q = k; q < e; q ++ ) f[ q ] = 1; k = e; }
			for ( let k = 0; k < n; k ++ ) if ( f[ k ] ) { let e = k, L = 0; while ( e < n && f[ e ] ) { L += geo( r, e ).l; e ++; } if ( L < 16 ) for ( let q = k; q < e; q ++ ) f[ q ] = 0; k = e; }
			foot.set( r, F );
			if ( f.some( v => v ) ) W.set( r, f );

		} );
		// the other carriageway beside a walled one, at the same height: walled too (the pair shares one corridor)
		const partners = ( r, ri, k, sd ) => {

			const g = geo( r, k ), out = [];
			for ( let d = g.hw + 0.3; d <= g.hw + 10; d += 0.8 ) for ( const o of roadsAt( g.mx + g.lx * sd * d, g.mz + g.lz * sd * d, ri ) ) if ( Math.abs( o[ 0 ] - g.my ) <= 0.8 ) out.push( o );
			return out;

		};

		for ( let pass = 0; pass < 3; pass ++ ) for ( const [ r, f ] of [ ...W ] ) {

			const ri = car.indexOf( r );
			for ( let k = 0; k < f.length; k ++ ) {

				if ( ! f[ k ] ) continue;
				for ( const sd of [ 1, - 1 ] ) for ( const [ , oi, ok ] of partners( r, ri, k, sd ) ) {

					const o = car[ oi ];
					if ( ! live( o ) || ok === undefined || ok >= o.chain.length - 1 ) continue;
					let of = W.get( o ); if ( ! of ) W.set( o, of = new Uint8Array( o.chain.length - 1 ) );
					of[ ok ] = 1;

				}

			}

		}

		// the walls: a polyline per side along each walled stretch, 0.4 m beyond the kerb
		let segs = 0, len = 0;
		const put = ( ax, az, ay, bx, bz, by, fy, room ) => {

			const pad = 16;
			const [ c0x, c0y ] = chunkOfEN( Math.min( ax, bx ) - pad + OE, - ( Math.max( az, bz ) + pad ) + ON ), [ c1x, c1y ] = chunkOfEN( Math.max( ax, bx ) + pad + OE, - ( Math.min( az, bz ) - pad ) + ON );
			for ( let cx = c0x; cx <= c1x; cx ++ ) for ( let cy = c0y; cy <= c1y; cy ++ ) {

				const ex = GRID_E + cx * CHUNK + 125 - OE, ez = - ( GRID_N + cy * CHUNK + 125 - ON );
				if ( ! inside( ex, ez ) ) continue;
				const g = C( ex, ez );
				( g.rw || ( g.rw = [] ) ).push( r2( ax ), r2( az ), r2( ay ), r2( bx ), r2( bz ), r2( by ), r2( fy ), r2( room ) );

			}

			segs ++; len += Math.hypot( bx - ax, bz - az );

		};

		for ( const [ r, f ] of W ) {

			const ri = car.indexOf( r ), ch = r.chain, n = f.length;
			for ( const sd of [ 1, - 1 ] ) {

				const has = Array.from( f, ( v, k ) => v && ! partners( r, ri, k, sd ).length ? 1 : 0 );
				// point k of the chain on this side's wall line
				const at = k => {

					let lx = 0, lz = 0;
					for ( const q of [ k - 1, k ] ) if ( q >= 0 && q < n ) { const g = geo( r, q ); lx += g.lx; lz += g.lz; }
					const l = Math.hypot( lx, lz ) || 1, o = hwAt( r, k ) + 0.4;
					return [ PX[ ch[ k ] ] + lx / l * sd * o, PZ[ ch[ k ] ] + lz / l * sd * o, PH[ ch[ k ] ] ];

				};

				// the level outside: as measured on this segment, else the nearest measured one along this side (within 40 m),
				// else the measured terrain 12 m out
				const F = foot.get( r ), o = sd > 0 ? 0 : 2;
				const footOf = k => {

					if ( F && F[ k * 4 + o ] === F[ k * 4 + o ] ) return [ F[ k * 4 + o ], F[ k * 4 + o + 1 ] ];
					for ( let d = 1; d <= 5; d ++ ) for ( const q of [ k - d, k + d ] ) if ( F && q >= 0 && q < n && F[ q * 4 + o ] === F[ q * 4 + o ] ) return [ F[ q * 4 + o ], F[ q * 4 + o + 1 ] ];
					const g = geo( r, k ), t = terrainRaw( g.mx + g.lx * sd * ( g.hw + 12 ), g.mz + g.lz * sd * ( g.hw + 12 ) );
					return [ t > - 1e8 ? t : terrain( g.mx, g.mz ), 8 ];

				};

				for ( let k = 0; k < n; k ++ ) {

					if ( ! has[ k ] ) continue;
					const A = at( k ), B = at( k + 1 ), [ fy, room ] = footOf( k );
					if ( sd > 0 ) put( A[ 0 ], A[ 1 ], A[ 2 ], B[ 0 ], B[ 1 ], B[ 2 ], fy, room ); else put( B[ 0 ], B[ 1 ], B[ 2 ], A[ 0 ], A[ 1 ], A[ 2 ], fy, room );

				}

			}

		}

		// abutments: where a walled stretch runs onto a bridge, a wall across its end, under the deck's first span (it was a
		// bank of ground sloping down from the road's end under the deck)
		let abut = 0;
		for ( const [ r, f ] of W ) {

			const ch = r.chain, n = f.length;
			for ( const [ k, e, sg ] of [ [ n - 1, n, 1 ], [ 0, 0, - 1 ] ] ) {

				if ( ! f[ k ] || ! PB[ ch[ e ] ] ) continue;
				const g = geo( r, k ), o = hwAt( r, e ) + 0.4;
				// across the end, the outside (under the deck) to the left of a -> b: at the far end from the left side to the right
				const px = PX[ ch[ e ] ], pz = PZ[ ch[ e ] ], y = PH[ ch[ e ] ];
				const ax = px + g.lx * o * sg, az = pz + g.lz * o * sg, bx = px - g.lx * o * sg, bz = pz - g.lz * o * sg;
				const F = foot.get( r ); let fy = Infinity;
				if ( F ) for ( const q of [ 0, 2 ] ) for ( let d = 0; d < 4; d ++ ) { const kk = k - d * sg; if ( kk >= 0 && kk < n && F[ kk * 4 + q ] === F[ kk * 4 + q ] ) fy = Math.min( fy, F[ kk * 4 + q ] ); }
				if ( fy === Infinity ) { const t = terrainRaw( px + ( PX[ ch[ e ] ] - PX[ ch[ e - sg ] ] ) / g.l * 8, pz + ( PZ[ ch[ e ] ] - PZ[ ch[ e - sg ] ] ) / g.l * 8 ); fy = t > - 1e8 ? t : y - 4; }
				if ( fy > y - 1.5 ) continue;
				// not where a street passes under the deck's end (the map's end of the bridge is then not its abutment)
				let under = false;
				for ( let q = 0; q <= 6 && ! under; q ++ ) for ( const d of [ 0.5, 2 ] ) { const t = q / 6, ex = ax + ( bx - ax ) * t + ( PX[ ch[ e ] ] - PX[ ch[ e - sg ] ] ) / g.l * d, ez = az + ( bz - az ) * t + ( PZ[ ch[ e ] ] - PZ[ ch[ e - sg ] ] ) / g.l * d; if ( roadsAt( ex, ez, car.indexOf( r ) ).some( o => o[ 0 ] < y - 1 ) ) under = true; }
				if ( under ) continue;
				put( ax, az, y, bx, bz, y, fy, - 6 ); // room < 0: an abutment, its top under the deck's end (the street runs on over it)
				abut ++;

			}

		}

		console.log( 'abutment walls', abut );

		// tunnel mouths: the head wall over the opening is drawn from these (chunk key `tm`: x, z, floor, direction into the
		// tunnel x, z, half width)
		let tms = 0;
		for ( const r of car ) {

			if ( r.type !== 2 ) continue;
			const ch = r.chain;
			for ( const [ e, f ] of [ [ 0, 1 ], [ ch.length - 1, ch.length - 2 ] ] ) {

				const i = ch[ e ], j = ch[ f ];
				if ( PTY[ i ] !== 0 || j === undefined ) continue;
				const l = Math.hypot( PX[ j ] - PX[ i ], PZ[ j ] - PZ[ i ] ) || 1;
				if ( ! inside( PX[ i ], PZ[ i ] ) ) continue;
				const g = C( PX[ i ], PZ[ i ] );
				( g.tm || ( g.tm = [] ) ).push( r2( PX[ i ] ), r2( PZ[ i ] ), r2( PH[ i ] ), r2( ( PX[ j ] - PX[ i ] ) / l ), r2( ( PZ[ j ] - PZ[ i ] ) / l ), r2( r.width / 2 + 0.3 ) );
				tms ++;

			}

		}

		console.log( 'tunnel mouths', tms );
		console.log( 'retaining walls: road segments off the ground tested', tested, 'walled ways', W.size, 'wall segments', segs, 'length', Math.round( len ), 'm' );

	}

	// car roads: pieces per chunk with a height for every point; pieces that reach into a neighbouring chunk are
	// also listed there as "ghost" segments, so the driving surface and the shaped ground have no gaps at chunk borders
	for ( const r of car ) {

		let piece = null, pkey = null;
		const ch = r.chain;
		for ( let k = 0; k + 1 < ch.length; k ++ ) {

			const a = ch[ k ], b = ch[ k + 1 ];
			const mx = ( PX[ a ] + PX[ b ] ) / 2, mz = ( PZ[ a ] + PZ[ b ] ) / 2;
			if ( ! inside( mx, mz ) ) { piece = null; continue; }
			const c = C( mx, mz );
			if ( c !== pkey || ! piece ) {

				piece = [ r.kind, r2( r.width ), r.lanes, r.oneway, r.type, r.side, r.surf, [ r2( PX[ a ] ), r2( PZ[ a ] ) ], r.lanesF, [ r2( PH[ a ] ) ], r.tram ? 1 : 0 ];
				// paint and tapers: mark, where the piece starts along the way, the way's length, the two tapers, solid lane lines before a junction
				if ( r.tp ) piece.push( [ r.mark, r2( r.cs[ k ] ), r2( r.len ), ...r.tp.map( r2 ), r.solid || 0 ] );
				piece[ 11 ] = piece[ 11 ] || 0; piece[ 12 ] = r.uid; // which way the piece belongs to (paint over another way, roads.js)
				if ( r.type === 1 && r.ext ) piece[ 13 ] = r.ext; // a deck: how far its slab reaches to the left and to the right, and whether another deck joins there
				c.w.push( piece );
				pkey = c;

			}

			piece[ 7 ].push( r2( PX[ b ] ), r2( PZ[ b ] ) );
			piece[ 9 ].push( r2( PH[ b ] ) );
			// ghosts
			const hw = ( r.tp ? Math.max( widthAt( r, r.cs[ k ] ), widthAt( r, r.cs[ k + 1 ] ) ) : r.width ) / 2;
			const pad = hw + 14;
			const [ c0x, c0y ] = chunkOfEN( Math.min( PX[ a ], PX[ b ] ) - pad + OE, - ( Math.max( PZ[ a ], PZ[ b ] ) + pad ) + ON ), [ c1x, c1y ] = chunkOfEN( Math.max( PX[ a ], PX[ b ] ) + pad + OE, - ( Math.min( PZ[ a ], PZ[ b ] ) - pad ) + ON );
			const [ ox, oy ] = chunkOfEN( mx + OE, - mz + ON );
			for ( let cx = c0x; cx <= c1x; cx ++ ) for ( let cy = c0y; cy <= c1y; cy ++ ) {

				if ( cx === ox && cy === oy ) continue;
				const key = cx + '_' + cy;
				let g = chunks.get( key );
				if ( ! g ) { const ex = GRID_E + cx * CHUNK + 125 - OE, ez = - ( GRID_N + cy * CHUNK + 125 - ON ); if ( ! inside( ex, ez ) ) continue; g = C( ex, ez ); }
				if ( r.type === 1 && r.ext ) {

					// a deck is driveable from parapet to parapet
					const l = Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] ) || 1, o = ( r.ext[ 0 ] - r.ext[ 1 ] ) / 2, sx = ( PZ[ b ] - PZ[ a ] ) / l * o, sz = - ( PX[ b ] - PX[ a ] ) / l * o;
					( g.g || ( g.g = [] ) ).push( r2( PX[ a ] + sx ), r2( PZ[ a ] + sz ), r2( PH[ a ] ), r2( PX[ b ] + sx ), r2( PZ[ b ] + sz ), r2( PH[ b ] ), r2( ( r.ext[ 0 ] + r.ext[ 1 ] ) / 2 - ( r.ext[ 2 ] && r.ext[ 3 ] ? 0 : 0.3 ) ), r.type, r.kind, r.surf );

				} else
				( g.g || ( g.g = [] ) ).push( r2( PX[ a ] ), r2( PZ[ a ] ), r2( PH[ a ] ), r2( PX[ b ] ), r2( PZ[ b ] ), r2( PH[ b ] ), r2( hw ), r.type, r.kind, r.surf );
				( g.gi || ( g.gi = [] ) ).push( r.uid ); ( g.gn || ( g.gn = [] ) ).push( r.lanes );

			}

		}

	}

	// other ways (paths, tracks, cycleways): draped on the ground as before. Inside Tallinn a footway that lies on the
	// base map's footway or square surface is drawn by that surface (its real width and material), not as a 2.4 m strip.
	const onTarSurface = ( () => {

		if ( ! tar ) return () => false;
		const G = new Map(), CELL = 40;
		for ( const [ type, flat ] of tar.fill ) {

			let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
			for ( let k = 0; k < flat.length; k += 2 ) { x0 = Math.min( x0, flat[ k ] ); x1 = Math.max( x1, flat[ k ] ); z0 = Math.min( z0, flat[ k + 1 ] ); z1 = Math.max( z1, flat[ k + 1 ] ); }
			for ( let i = Math.floor( x0 / CELL ); i <= Math.floor( x1 / CELL ); i ++ ) for ( let j = Math.floor( z0 / CELL ); j <= Math.floor( z1 / CELL ); j ++ ) {

				const key = i * 100003 + j; let c = G.get( key ); if ( ! c ) G.set( key, c = [] ); c.push( flat );

			}

		}

		const inRing = ( r, x, z ) => { let c = false; for ( let a = 0, b = r.length - 2; a < r.length; b = a, a += 2 ) if ( ( r[ a + 1 ] > z ) !== ( r[ b + 1 ] > z ) && x < ( r[ b ] - r[ a ] ) * ( z - r[ a + 1 ] ) / ( r[ b + 1 ] - r[ a + 1 ] ) + r[ a ] ) c = ! c; return c; };
		return ( x, z ) => { for ( const f of G.get( Math.floor( x / CELL ) * 100003 + Math.floor( z / CELL ) ) || [] ) if ( inRing( f, x, z ) ) return true; return false; };

	} )();
	let footOnTar = 0;
	for ( const r of roads ) {

				if ( r.bridge || r.kind <= 3 ) continue;
		let piece = null, pkey = null;
		const tarFoot = tar && ( r.kind === 4 || r.kind === 6 ) && r.surf <= 1;
		for ( let k = 0; k + 1 < r.pts.length; k ++ ) {

			const a = r.pts[ k ], b = r.pts[ k + 1 ];
			const mx = ( nx[ a ] + nx[ b ] ) / 2, mz = ( nz[ a ] + nz[ b ] ) / 2;
			if ( ! inside( mx, mz ) ) { piece = null; continue; }
			if ( tarFoot && [ 0.15, 0.5, 0.85 ].every( f => onTarSurface( nx[ a ] + ( nx[ b ] - nx[ a ] ) * f, nz[ a ] + ( nz[ b ] - nz[ a ] ) * f ) ) ) { piece = null; footOnTar ++; continue; }
			const c = C( mx, mz );
			if ( c !== pkey || ! piece ) {

				piece = [ r.kind, r2( r.width ), r.lanes, r.oneway, 0, r.side, r.surf, [ r2( nx[ a ] ), r2( nz[ a ] ) ], r.lanesF ];
				c.w.push( piece );
				pkey = c;

			}

			piece[ 7 ].push( r2( nx[ b ] ), r2( nz[ b ] ) );

		}

	}

	// junctions: nodes shared by car roads -> round caps, the corners filled, and the junction box where the paint stops.
	// Everything here stands where the carriageways really are (PX/PZ: the base map moved the ways up to 4.5 m), not at
	// the OpenStreetMap node: discs and hulls at the old node left asphalt blobs beside the junction and cut the lane
	// lines at the wrong place (Martin, 2.12.2026: "lines break at random places and overlap").
	car.forEach( ( r, i ) => { r.uid = i; } );
	const pointArms = new Map(); // road point -> [ road, position in its chain ]
	for ( const r of car ) if ( r.kind <= 3 && ! r.tram && r.chain ) r.chain.forEach( ( q, k ) => { let L = pointArms.get( q ); if ( ! L ) pointArms.set( q, L = [] ); L.push( [ r, k ] ); } );
	// the arms of a junction at road point pid on level ty: direction, half width there, how far the arm runs
	const armsOf = ( pid, ty ) => {

		const out = [];
		for ( const [ r, k ] of pointArms.get( pid ) || [] ) {

			if ( r.type !== ty ) continue;
			const ch = r.chain, hw = ( r.cs ? widthAt( r, r.cs[ k ] ) : r.width ) / 2;
			for ( const st of [ - 1, 1 ] ) {

				if ( ch[ k + st ] === undefined ) continue;
				let q = k, d = 0, ax = PX[ pid ], az = PZ[ pid ], len = 0;
				// direction: the point 8 m along the arm (or its end)
				while ( ch[ q + st ] !== undefined && d < 8 ) { const n2 = ch[ q + st ]; d += Math.hypot( PX[ n2 ] - ax, PZ[ n2 ] - az ); ax = PX[ n2 ]; az = PZ[ n2 ]; q += st; }
				const dx = ax - PX[ pid ], dz = az - PZ[ pid ], l = Math.hypot( dx, dz );
				if ( l < 0.1 ) continue;
				len = r.cs ? ( st > 0 ? r.cs[ ch.length - 1 ] - r.cs[ k ] : r.cs[ k ] ) : d;
				out.push( { r, ux: dx / l, uz: dz / l, hw, len, a: Math.atan2( dz / l, dx / l ) } );

			}

		}

		return out;

	};
	let boxes = 0;
	const capHulls = []; // the drawn junction caps, for keeping street furniture off them
	const addToChunks = ( key, item, flat ) => {

		let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
		for ( let k = 0; k < flat.length; k += 2 ) { x0 = Math.min( x0, flat[ k ] ); x1 = Math.max( x1, flat[ k ] ); z0 = Math.min( z0, flat[ k + 1 ] ); z1 = Math.max( z1, flat[ k + 1 ] ); }
		const [ c0x, c0y ] = chunkOfEN( x0 - 3 + OE, - ( z1 + 3 ) + ON ), [ c1x, c1y ] = chunkOfEN( x1 + 3 + OE, - ( z0 - 3 ) + ON );
		for ( let cx = c0x; cx <= c1x; cx ++ ) for ( let cy = c0y; cy <= c1y; cy ++ ) {

			const ex = GRID_E + cx * CHUNK + 125 - OE, ez = - ( GRID_N + cy * CHUNK + 125 - ON );
			if ( ! inside( ex, ez ) ) continue;
			const g = C( ex, ez );
			( g[ key ] || ( g[ key ] = [] ) ).push( item );

		}

	};
	for ( const [ p, L ] of nodeWays ) {

		if ( useCount[ p ] < 3 ) continue;
		const pid = nodePid.get( p );
		const X0 = pid === undefined ? nx[ p ] : PX[ pid ], Z0 = pid === undefined ? nz[ p ] : PZ[ pid ];
		if ( ! inside( X0, Z0 ) ) continue;
		const ty = pid === undefined ? 0 : PTY[ pid ], y = pid === undefined ? terrain( X0, Z0 ) : PH[ pid ];
		const arms = pid === undefined ? [] : armsOf( pid, ty );
		let w = 0;
		if ( arms.length ) for ( const a of arms ) w = Math.max( w, a.hw * 2 ); else for ( const [ ri ] of L ) w = Math.max( w, roads[ ri ].width );
		C( X0, Z0 ).j.push( r2( X0 ), r2( Z0 ), r2( w / 2 ), r2( y ), ty );
		if ( ty || arms.length < 2 ) continue;
		// The corners of the crossing are filled with the convex hull of the arms' edges, each arm as wide as itself and
		// as long as the widest arm is half wide. A round cap as wide as the widest road stuck out between arms that part
		// at a narrow angle (where a road splits into its two carriageways), as dark circles.
		const H = [ [ X0, Z0 ] ], R = w / 2;
		for ( const a of arms ) {

			const e = Math.min( a.len, R ), ex = X0 + a.ux * e, ez = Z0 + a.uz * e;
			H.push( [ ex - a.uz * a.hw, ez + a.ux * a.hw ], [ ex + a.uz * a.hw, ez - a.ux * a.hw ], [ X0 - a.uz * a.hw, Z0 + a.ux * a.hw ], [ X0 + a.uz * a.hw, Z0 - a.ux * a.hw ] );

		}

		const hull = convexHull( H );
		if ( hull.length >= 3 ) { ( C( X0, Z0 ).jp || ( C( X0, Z0 ).jp = [] ) ).push( [ r2( y ), ...hull.flatMap( q => [ r2( q[ 0 ] ), r2( q[ 1 ] ) ] ) ] ); capHulls.push( hull.flat() ); }
		// the junction box: where the carriageways of the arms overlap. Lane lines, edge lines and kerbs stop at it.
		// Corner by corner between neighbouring arms: where the edge of one meets the edge of the next. Arms that run on
		// straight through each other (a T, a Y) are an axis: a road running straight through keeps its lane lines.
		arms.sort( ( a, b ) => a.a - b.a );
		const poly = [], n = arms.length;
		for ( let i = 0; i < n; i ++ ) {

			const a = arms[ i ], b = arms[ ( i + 1 ) % n ];
			let g = b.a - a.a; if ( g <= 0 ) g += Math.PI * 2;
			if ( n === 1 ) g = Math.PI * 2;
			// a's edge towards b (left normal in the turning sense) and b's edge towards a
			const ax = X0 - a.uz * a.hw, az = Z0 + a.ux * a.hw, bx = X0 + b.uz * b.hw, bz = Z0 - b.ux * b.hw;
			const lim = q => Math.max( 0, Math.min( q.len, 45 ) );
			if ( g > 170 * Math.PI / 180 ) { poly.push( [ ax, az ], [ bx, bz ] ); continue; }
			// lines ax + t ua and bx + s ub
			const den = a.ux * b.uz - a.uz * b.ux;
			let t = Math.abs( den ) < 1e-6 ? Infinity : ( ( bx - ax ) * b.uz - ( bz - az ) * b.ux ) / den;
			let s = Math.abs( den ) < 1e-6 ? Infinity : ( ( bx - ax ) * a.uz - ( bz - az ) * a.ux ) / den;
			if ( t >= - 1 && s >= - 1 && t <= lim( a ) && s <= lim( b ) ) poly.push( [ ax + a.ux * t, az + a.uz * t ] );
			else {

				// the edges meet beyond the arms (a long, narrow split): the box runs out along both arms as far as they go
				t = Math.max( 0, Math.min( t, lim( a ) ) ); s = Math.max( 0, Math.min( s, lim( b ) ) );
				poly.push( [ ax + a.ux * t, az + a.uz * t ], [ bx + b.ux * s, bz + b.uz * s ] );

			}

		}

		const axes = [];
		for ( let i = 0; i < n; i ++ ) for ( let k = i + 1; k < n; k ++ ) {

			const a = arms[ i ], b = arms[ k ];
			if ( a.ux * b.ux + a.uz * b.uz < - Math.cos( 25 * Math.PI / 180 ) ) axes.push( r2( Math.atan2( a.ux - b.ux, a.uz - b.uz ) ), a.r.uid ?? - 1, b.r.uid ?? - 1 );

		}

		if ( poly.length >= 3 ) {

			const flat = poly.flatMap( q => [ r2( q[ 0 ] ), r2( q[ 1 ] ) ] );
			addToChunks( 'jb', [ axes.length / 3, ...axes, ...flat ], flat );
			boxes ++;

		}

	}

	console.log( 'junction boxes', boxes );

	// ---- street furniture: never on the carriageway ----
	// Martin, 2.12.2026: traffic lights and signs stood in the middle of the road. Poles were set from the OpenStreetMap
	// node and the guessed width, 3 m before the node, while the base map had moved and widened the carriageway; a pole
	// 3 m before a junction node stood inside the crossing street. Now a pole stands at the kerb of the carriageway as it
	// is drawn, before the junction, and a last check moves anything still on a carriageway or a junction cap (also
	// lamps, shelters, benches and bins mapped a little off) to the nearest free spot beside it.
	const RG = new Map(), RGC = 16; // ground carriageway pieces: ax, az, bx, bz, half width
	const gAdd = ( M, x0, z0, x1, z1, ...v ) => { for ( let i = Math.floor( x0 / RGC ); i <= Math.floor( x1 / RGC ); i ++ ) for ( let j = Math.floor( z0 / RGC ); j <= Math.floor( z1 / RGC ); j ++ ) { const key = i * 100003 + j; let c = M.get( key ); if ( ! c ) M.set( key, c = [] ); c.push( ...v ); } };
	for ( const r of car ) {

		if ( r.type !== 0 || r.kind > 3 || r.tram || ! r.chain ) continue;
		for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ], h = ( r.cs ? Math.max( widthAt( r, r.cs[ k ] ), widthAt( r, r.cs[ k + 1 ] ) ) : r.width ) / 2;
			gAdd( RG, Math.min( PX[ a ], PX[ b ] ) - h - 2, Math.min( PZ[ a ], PZ[ b ] ) - h - 2, Math.max( PX[ a ], PX[ b ] ) + h + 2, Math.max( PZ[ a ], PZ[ b ] ) + h + 2, PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], h );

		}

	}

	// polygons: the base map's carriageways (with their islands as holes) and the junction caps
	const POLY = [], PG = new Map(), PE = new Map();
	const addPoly = rings => {

		const id = POLY.length;
		let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
		for ( const r of rings ) for ( let k = 0; k < r.length; k += 2 ) { x0 = Math.min( x0, r[ k ] ); x1 = Math.max( x1, r[ k ] ); z0 = Math.min( z0, r[ k + 1 ] ); z1 = Math.max( z1, r[ k + 1 ] ); }
		POLY.push( { rings, x0, z0, x1, z1 } );
		gAdd( PG, x0, z0, x1, z1, id );
		for ( const r of rings ) for ( let a = 0, b = r.length - 2; a < r.length; b = a, a += 2 ) gAdd( PE, Math.min( r[ a ], r[ b ] ) - 2, Math.min( r[ a + 1 ], r[ b + 1 ] ) - 2, Math.max( r[ a ], r[ b ] ) + 2, Math.max( r[ a + 1 ], r[ b + 1 ] ) + 2, r[ b ], r[ b + 1 ], r[ a ], r[ a + 1 ] );

	};
	if ( tar ) for ( const rings of tar.road ) addPoly( rings );
	for ( const h of capHulls ) addPoly( [ h ] );
	const segD = ( x, z, ax, az, bx, bz ) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / l2 ) ); return Math.hypot( ax + dx * t - x, az + dz * t - z ); };
	// is (x, z) at least c metres clear of every carriageway?
	const clearOf = ( x, z, c ) => {

		const key = Math.floor( x / RGC ) * 100003 + Math.floor( z / RGC );
		const S = RG.get( key );
		if ( S ) for ( let k = 0; k < S.length; k += 5 ) if ( segD( x, z, S[ k ], S[ k + 1 ], S[ k + 2 ], S[ k + 3 ] ) < S[ k + 4 ] + c ) return false;
		const E = PE.get( key );
		if ( E ) for ( let k = 0; k < E.length; k += 4 ) if ( segD( x, z, E[ k ], E[ k + 1 ], E[ k + 2 ], E[ k + 3 ] ) < c ) return false;
		for ( const id of PG.get( key ) || [] ) {

			const P = POLY[ id ];
			if ( x < P.x0 || x > P.x1 || z < P.z0 || z > P.z1 ) continue;
			let ins = false;
			for ( const r of P.rings ) for ( let a = 0, b = r.length - 2; a < r.length; b = a, a += 2 ) if ( ( r[ a + 1 ] > z ) !== ( r[ b + 1 ] > z ) && x < ( r[ b ] - r[ a ] ) * ( z - r[ a + 1 ] ) / ( r[ b + 1 ] - r[ a + 1 ] ) + r[ a ] ) ins = ! ins;
			if ( ins ) return false;

		}

		return true;

	};
	// the nearest spot at least c clear of the carriageways, within 12 m; null if there is none
	const RING = Array.from( { length: 32 }, ( _, i ) => [ Math.cos( i * Math.PI / 16 ), Math.sin( i * Math.PI / 16 ) ] );
	const clearSpot = ( x, z, c ) => {

		if ( clearOf( x, z, c ) ) return [ x, z ];
		for ( let d = 0.25; d <= 12; d += 0.25 ) for ( const [ ux, uz ] of RING ) if ( clearOf( x + ux * d, z + uz * d, c ) ) return [ x + ux * d, z + uz * d ];
		return null;

	};
	const CLEAR = { 1: 0.45, 2: 0.45, 3: 0.9, 4: 0.5, 5: 0.35, 6: 0.3, 7: 0.4, 8: 0.4 };
	const propStat = { moved: 0, dropped: 0 };
	const putProp = ( type, x, z, yaw ) => {

		// a shelter is drawn 1.4 m behind its point (roads.js buildProps): the check is made where it stands
		const back = type === 3 ? 1.4 : 0, bx = - Math.sin( yaw ) * back, bz = - Math.cos( yaw ) * back;
		const q = clearSpot( x + bx, z + bz, CLEAR[ type ] || 0.4 );
		if ( ! q ) { propStat.dropped ++; return; }
		if ( q[ 0 ] !== x + bx || q[ 1 ] !== z + bz ) propStat.moved ++;
		x = q[ 0 ] - bx; z = q[ 1 ] - bz;
		if ( ! inside( x, z ) ) return;
		C( x, z ).p.push( type, r2( x ), r2( z ), r2( yaw ) );
		props ++;

	};

	// where a mapped node lies on a car road: its road point (moved to the real carriageway) and the road's direction there
	const posOn = ( p, r ) => {

		const pid = nodePid.get( p );
		if ( pid !== undefined && r.chain ) {

			const ch = r.chain, k = ch.indexOf( pid );
			if ( k >= 0 ) {

				const a = ch[ Math.max( 0, k - 1 ) ], b = ch[ Math.min( ch.length - 1, k + 1 ) ];
				const dx = PX[ b ] - PX[ a ], dz = PZ[ b ] - PZ[ a ], l = Math.hypot( dx, dz ) || 1;
				return { x: PX[ pid ], z: PZ[ pid ], dx: dx / l, dz: dz / l, k, pid, w: r.cs ? widthAt( r, r.cs[ k ] ) : r.width };

			}

		}

		const k = r.pts.indexOf( p ), a = r.pts[ Math.max( 0, k - 1 ) ], b = r.pts[ Math.min( r.pts.length - 1, k + 1 ) ];
		const dx = nx[ b ] - nx[ a ], dz = nz[ b ] - nz[ a ], l = Math.hypot( dx, dz ) || 1;
		return { x: nx[ p ], z: nz[ p ], dx: dx / l, dz: dz / l, k: - 1, pid, w: r.width };

	};
	// direction of a road at one of its nodes
	const dirAt = ( r, k ) => { const q = posOn( r.pts[ k ], r ); return [ q.dx, q.dz ]; };

	const yawOf = ( dx, dz ) => r2( Math.atan2( dx, dz ) );
	let props = 0, crossings = 0;
	const signs = { cross: 0, speed: 0 };
	const SPEED_CAMS = [ [ 59.44458723857479, 24.79708873943973 ], [ 59.44265859068342, 24.79388862019304 ], [ 59.44283560291381, 24.792817521716643 ], [ 59.427181984104614, 24.720624787474502 ], [ 59.42719375540255, 24.72011410938542 ] ];
	const lastStop = [];
	// one pole at the right kerb, facing traffic travelling along s * (way direction): before the junction box at a
	// junction node (past the widest crossing arm), 3 m before the node elsewhere
	const edgeProp = ( p, type, r, k, s ) => {

		const q = posOn( p, r ), dx = q.dx, dz = q.dz;
		let back = 3;
		if ( useCount[ p ] >= 3 && q.pid !== undefined ) {

			// half width of the crossing arms, measured across this road
			for ( const [ o, ko ] of pointArms.get( q.pid ) || [] ) {

				if ( o === r || o.type !== 0 ) continue;
				const qo = posOn( o.pts.find( n => nodePid.get( n ) === q.pid ) ?? p, o );
				const sin = Math.abs( dx * qo.dz - dz * qo.dx );
				if ( sin > 0.35 ) back = Math.max( back, ( o.cs ? widthAt( o, o.cs[ ko ] ) : o.width ) / 2 / sin + 1.5 );

			}

		}

		const off = q.w / 2 + 0.8;
		// travelling along s*(dx,dz): right side is (-dz, dx)*s in our frame (x east, z south)
		const rx = - dz * s, rz = dx * s;
		putProp( type, q.x + rx * off - dx * s * back, q.z + rz * off - dz * s * back, yawOf( - dx * s, - dz * s ) );

	};
	const ROAD_RANK = { motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1 };
	const rankOf = r => ROAD_RANK[ r.hw ] || 0;
	// can a car travel along road r in direction s (+1 = way direction)?
	const canGo = ( r, s ) => ! r.oneway || s === ( r.back ? - 1 : 1 );
	// metres from position k of road r to the next junction (3+ car roads), walking in direction s; Infinity if none
	const toJunction = ( r, k, s ) => {

		let d = 0;
		for ( let i = k + s; i >= 0 && i < r.pts.length; i += s ) {

			const a = r.pts[ i - s ], b = r.pts[ i ];
			d += Math.hypot( nx[ b ] - nx[ a ], nz[ b ] - nz[ a ] );
			if ( useCount[ b ] >= 3 ) return d;
			if ( d > 120 ) break;

		}

		return Infinity;

	};
	const isCarArm = r => r.kind <= 2 && ! r.tram && ! r.tunnel && ! r.bridge && ! r.noCar;
	const addEdgeProps = ( p, type, t = {} ) => {

		// a node on the road centre line (signal, give way): poles at the right edge, facing the traffic
		const L = nodeWays.get( p ) || [];
		if ( ! L.length ) return;
		if ( type === 7 || type === 8 ) {

			// give way / stop applies to one direction only (OSM direction=forward|backward, else towards the
			// nearest junction); a sign mapped on the junction itself goes on the minor roads coming into it
			if ( useCount[ p ] >= 3 && L.length > 1 ) {

				const top = Math.max( ...L.map( ( [ ri ] ) => rankOf( roads[ ri ] ) ) );
				const minor = L.filter( ( [ ri ] ) => rankOf( roads[ ri ] ) < top );
				for ( const [ ri, k ] of minor.length ? minor : L.slice( 0, 1 ) ) {

					const r = roads[ ri ];
					if ( k > 0 && canGo( r, 1 ) ) edgeProp( p, type, r, k, 1 ); // arriving along the way
					if ( k < r.pts.length - 1 && canGo( r, - 1 ) ) edgeProp( p, type, r, k, - 1 ); // arriving against it

				}

				return;

			}

			const [ ri, k ] = L[ 0 ], r = roads[ ri ];
			let s = t.direction === 'forward' ? 1 : t.direction === 'backward' ? - 1 : 0;
			if ( ! s ) {

				const f = toJunction( r, k, 1 ), b = toJunction( r, k, - 1 );
				s = f === b ? ( r.oneway && r.back ? - 1 : 1 ) : f < b ? 1 : - 1;

			}

			if ( canGo( r, s ) ) edgeProp( p, type, r, k, s );
			return;

		}

		// lights mapped on the junction itself: a pole on every car road that comes into it, at its kerb before the junction
		if ( useCount[ p ] >= 3 && L.length > 1 ) {

			const arms = L.filter( ( [ ri ] ) => isCarArm( roads[ ri ] ) );
			for ( const [ ri, k ] of arms.length ? arms : L.slice( 0, 1 ) ) {

				const r = roads[ ri ];
				if ( k > 0 && canGo( r, 1 ) ) edgeProp( p, type, r, k, 1 );
				if ( k < r.pts.length - 1 && canGo( r, - 1 ) ) edgeProp( p, type, r, k, - 1 );

			}

			return;

		}

		const [ ri, k ] = L[ 0 ], r = roads[ ri ];
		for ( const s of r.oneway ? [ r.back ? - 1 : 1 ] : [ 1, - 1 ] ) edgeProp( p, type, r, k, s );

	};

	for ( const [ p, t ] of nodeTags ) {

		const x = nx[ p ], z = nz[ p ];
		if ( ! inside( x, z ) ) continue;
		const hw = t.highway;
		if ( hw === 'street_lamp' ) {

			const n = nearestRoad( x, z, 20 );
			putProp( 1, x, z, n ? yawOf( n.px - x, n.pz - z ) : 0 );

		} else if ( hw === 'traffic_signals' ) addEdgeProps( p, 2 );
		else if ( hw === 'give_way' || hw === 'stop' ) addEdgeProps( p, hw === 'stop' ? 8 : 7, t );
		else if ( hw === 'bus_stop' || t.public_transport === 'platform' && ( t.bus === 'yes' || t.trolleybus === 'yes' || t.tram === 'yes' ) ) {

			if ( lastStop.some( ( [ a, b ] ) => Math.hypot( a - x, b - z ) < 12 ) ) continue;
			lastStop.push( [ x, z ] );
			const n = nearestRoad( x, z, 30 );
			// shelter faces the road; place it a little behind the stop point. A stop mapped without a shelter gets the stop sign on a pole
			putProp( t.shelter === 'no' ? 30 : 3, x, z, n ? yawOf( n.px - x, n.pz - z ) : 0 );

		} else if ( hw === 'speed_camera' ) {

			const n = nearestRoad( x, z, 30 );
			putProp( 4, x, z, n ? yawOf( n.dx, n.dz ) : 0 );

		} else if ( t.amenity === 'bench' ) putProp( 5, x, z, 0 );
		else if ( t.amenity === 'waste_basket' ) putProp( 6, x, z, 0 );

		// zebra crossings on car roads, where the carriageway really is
		if ( hw === 'crossing' && t.crossing !== 'unmarked' && t.crossing !== 'no' ) {

			const L = nodeWays.get( p );
			if ( ! L ) continue;
			const r = roads[ ( L.find( ( [ ri ] ) => roads[ ri ].kind <= 3 ) || L[ 0 ] )[ 0 ] ], q = posOn( p, r );
			// only crossings OSM says are painted, on a street (not a driveway, service road or living street): every footway
			// meeting a yard exit is a crossing node in OSM, and each got a zebra (Martin, 7 Dec 2026; scripts/street/fix-crossings.py)
			const painted = /^(zebra|marked|uncontrolled|traffic_signals)$/.test( t.crossing || '' ) || t.crossing_ref === 'zebra' || t[ 'crossing:signals' ] === 'yes' || ( t[ 'crossing:markings' ] && t[ 'crossing:markings' ] !== 'no' );
			if ( painted && r.kind <= 2 && r.hw !== 'living_street' && inside( q.x, q.z ) ) { C( q.x, q.z ).x.push( r2( q.x ), r2( q.z ), yawOf( q.dx, q.dz ), r2( q.w ) ); crossings ++; }
			if ( t.crossing === 'traffic_signals' || t[ 'crossing:signals' ] === 'yes' ) addEdgeProps( p, 2 );
			else if ( r.kind <= 2 && ! r.tram && r.type !== 1 ) {

				// no lights: the blue crossing sign (611) at the right kerb for each way traffic comes
				for ( const sd of r.oneway ? [ r.back ? - 1 : 1 ] : [ 1, - 1 ] ) {

					const rx = - q.dz * sd, rz = q.dx * sd, off = q.w / 2 + 0.7;
					putProp( 13, q.x + rx * off - q.dx * sd * 1.6, q.z + rz * off - q.dz * sd * 1.6, yawOf( - q.dx * sd, - q.dz * sd ) );
					signs.cross ++;

				}

			}

		}

	}

	// speed limit signs (361) where the limit changes: on entering a way whose limit differs from the way it continues
	// (the straightest car road at that end), 12 m in, at the right kerb. Untagged streets count as 50 (built-up area);
	// a change is only signed when one of the two is tagged.
	{

		const eff = r => r.ms || 50;
		for ( const r of roads ) {

			if ( r.kind > 2 || r.tram || r.noCar || r.tunnel || r.bridge || r.hw === 'service' ) continue;
			const n = r.pts.length;
			for ( const [ k, s ] of [ [ 0, 1 ], [ n - 1, - 1 ] ] ) {

				if ( ! canGo( r, s ) ) continue;
				const p = r.pts[ k ], q = posOn( p, r );
				let best = null, bc = - 2;
				for ( const [ ri, ko ] of nodeWays.get( p ) || [] ) {

					const o = roads[ ri ];
					if ( o === r || o.kind > 2 || o.tram || o.noCar ) continue;
					const qo = posOn( p, o ), so = ko === 0 ? - 1 : 1; // direction pointing out of o, back towards where o comes from
					const c = - ( q.dx * s ) * ( qo.dx * so ) - ( q.dz * s ) * ( qo.dz * so );
					if ( c > bc ) { bc = c; best = o; }

				}

				if ( ! best || bc < 0.85 ) continue;
				const v = eff( r );
				if ( v === eff( best ) || ! ( r.ms || best.ms ) || v % 10 || v < 30 || v > 90 ) continue;
				// 12 m along the way from the joint
				let d = 0, x = q.x, z = q.z, dx = q.dx * s, dz = q.dz * s;
				for ( let i = k; i + s >= 0 && i + s < n && d < 12; i += s ) {

					const a = r.pts[ i ], b = r.pts[ i + s ], L = Math.hypot( nx[ b ] - nx[ a ], nz[ b ] - nz[ a ] );
					if ( L < 0.01 ) continue;
					dx = ( nx[ b ] - nx[ a ] ) / L; dz = ( nz[ b ] - nz[ a ] ) / L;
					const t = Math.min( L, 12 - d );
					x = nx[ a ] + dx * t; z = nz[ a ] + dz * t; d += t;

				}

				if ( d < 11.9 ) continue; // a way shorter than that: no room for a sign
				// back on the real carriageway (the node positions are OSM's; the carriageway moved, see the base map)
				const nr = nearestRoad( x, z, 8 );
				if ( nr ) { x = nr.px; z = nr.pz; }
				const off = ( r.width || 6 ) / 2 + 0.8;
				putProp( 20 + v / 10, x - dz * off, z + dx * off, yawOf( - dx, - dz ) );
				signs.speed ++;

			}

		}

	}

	console.log( 'crossing signs', signs.cross, 'speed limit signs', signs.speed );

	for ( const [ lat, lon ] of SPEED_CAMS ) {

		const { E, N } = toLest( lat, lon );
		const x = E - OE, z = - ( N - ON ), n = nearestRoad( x, z, 30 );
		putProp( 4, x, z, n ? yawOf( n.dx, n.dz ) : 0 );

	}

	console.log( 'street furniture', props, 'moved off the carriageway', propStat.moved, 'left out (no room beside it)', propStat.dropped );

	// areas: parking lots and pedestrian squares (closed ways here, multipolygons further down). They are cut to the chunks
	// below, with the water: a car park that lay over a chunk border used to be asphalt only in the chunk of its middle.
	const areaList = [];
	// the base map's carriageways, footways, yards and islands as surfaces (Tallinn only, see 'carriageways where they really are')
	if ( tar ) {

		// pieces under a bridge deck are left out (the deck is drawn by the bridge, the ground below is not a road)
		const BG = new Map(), BC = 30;
		for ( const r of car ) if ( r.type === 1 ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ], key = Math.floor( ( PX[ a ] + PX[ b ] ) / 2 / BC ) * 100003 + Math.floor( ( PZ[ a ] + PZ[ b ] ) / 2 / BC );
			let c = BG.get( key ); if ( ! c ) BG.set( key, c = [] ); c.push( a, b, r.width / 2 + 1.5 );

		}

		const onBridge = ( x, z ) => {

			for ( let i = - 1; i <= 1; i ++ ) for ( let j = - 1; j <= 1; j ++ ) for ( const c of [ BG.get( ( Math.floor( x / BC ) + i ) * 100003 + Math.floor( z / BC ) + j ) ] ) if ( c ) for ( let m = 0; m < c.length; m += 3 ) {

				const a = c[ m ], b = c[ m + 1 ], dx = PX[ b ] - PX[ a ], dz = PZ[ b ] - PZ[ a ], l2 = dx * dx + dz * dz || 1;
				const t = Math.max( 0, Math.min( 1, ( ( x - PX[ a ] ) * dx + ( z - PZ[ a ] ) * dz ) / l2 ) );
				if ( Math.hypot( x - PX[ a ] - dx * t, z - PZ[ a ] - dz * t ) < c[ m + 2 ] ) return true;

			}

			return false;

		};

		// The base map is drawn from above: where a deck is in the air, its carriageway and footways are in the map and the
		// ground under it is not. Those surfaces used to land on the street below (a strip of paving across the lanes under
		// every viaduct). Every piece is cut along the slab of every deck that is off the ground (road decks, footbridges,
		// railway viaducts); under the slab the street is drawn from its own way, as outside the city.
		const FP = new Map(), FC = 40; // slab quads: [ x0, z0, x1, z1, x2, z2, x3, z3 ] anticlockwise or clockwise, convex
		const fpAdd = Q => { let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9; for ( let k = 0; k < 8; k += 2 ) { x0 = Math.min( x0, Q[ k ] ); x1 = Math.max( x1, Q[ k ] ); z0 = Math.min( z0, Q[ k + 1 ] ); z1 = Math.max( z1, Q[ k + 1 ] ); } Q.bb = [ x0, z0, x1, z1 ]; for ( let i = Math.floor( x0 / FC ); i <= Math.floor( x1 / FC ); i ++ ) for ( let j = Math.floor( z0 / FC ); j <= Math.floor( z1 / FC ); j ++ ) { const key = i * 100003 + j; let c = FP.get( key ); if ( ! c ) FP.set( key, c = [] ); c.push( Q ); } };
		const quadOf = ( ax, az, bx, bz, eL, eR, pad ) => { const l = Math.hypot( bx - ax, bz - az ) || 1, tx = ( bx - ax ) / l, tz = ( bz - az ) / l, nx = tz, nz = - tx; ax -= tx * pad; az -= tz * pad; bx += tx * pad; bz += tz * pad; return [ ax + nx * eL, az + nz * eL, bx + nx * eL, bz + nz * eL, bx - nx * eR, bz - nz * eR, ax - nx * eR, az - nz * eR ]; };
		for ( const r of car ) if ( r.type === 1 ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ];
			if ( Math.max( PH[ a ] - PT[ a ], PH[ b ] - PT[ b ] ) < 1.5 ) continue;
			const X = r.ext || [ r.width / 2 + 0.35, r.width / 2 + 0.35 ];
			fpAdd( quadOf( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], X[ 0 ] + 0.4, X[ 1 ] + 0.4, 0.3 ) );

		}

		for ( const r of roads ) if ( r.bridge && r.kind > 3 ) for ( let k = 0; k + 1 < r.pts.length; k ++ ) { const a = r.pts[ k ], b = r.pts[ k + 1 ]; fpAdd( quadOf( nx[ a ], nz[ a ], nx[ b ], nz[ b ], r.width / 2 + 0.8, r.width / 2 + 0.8, 0.3 ) ); }
		// a cutting to a tunnel: the map's surfaces are split along its walls, so what lies in the cutting is drawn on its floor
		// and what lies beside it on the ground above (one piece across the wall was drawn as a slope up the wall)
		for ( const r of car ) if ( r.type === 0 && r.chain ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ];
			if ( ! trench[ a ] || ! trench[ b ] ) continue;
			const hw = ( r.cs && r.tp ? Math.max( widthAt( r, r.cs[ k ] ), widthAt( r, r.cs[ k + 1 ] ) ) : r.width ) / 2 + 0.4;
			const Q = quadOf( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], hw - 0.6, hw - 0.6, 0.05 ); Q.keep = true; Q.big = quadOf( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], hw + 0.5, hw + 0.5, 0.05 ); fpAdd( Q );

		}

		// over a street tunnel the map shows its carriageway too (Ülemiste): cut it out where the tunnel is well under the ground
		for ( const r of car ) if ( r.type === 2 ) for ( let k = 0; k + 1 < r.chain.length; k ++ ) {

			const a = r.chain[ k ], b = r.chain[ k + 1 ];
			if ( Math.min( terrain( PX[ a ], PZ[ a ] ) - PH[ a ], terrain( PX[ b ], PZ[ b ] ) - PH[ b ] ) < 4 ) continue;
			fpAdd( quadOf( PX[ a ], PZ[ a ], PX[ b ], PZ[ b ], r.width / 2 + 1.5, r.width / 2 + 1.5, 0.3 ) );

		}

		try {

			for ( const b of JSON.parse( readFileSync( new URL( '../src/structures-data.json', import.meta.url ), 'utf8' ) ).b ) {

				// the outline as a fan of triangles would not be convex: its bounding quad along the tracks
				const O = b.o; let ax = 1, az = 0;
				if ( b.r.length ) { const q = b.r[ 0 ], l = Math.hypot( q[ q.length - 1 ][ 0 ] - q[ 0 ][ 0 ], q[ q.length - 1 ][ 1 ] - q[ 0 ][ 1 ] ) || 1; ax = ( q[ q.length - 1 ][ 0 ] - q[ 0 ][ 0 ] ) / l; az = ( q[ q.length - 1 ][ 1 ] - q[ 0 ][ 1 ] ) / l; }
				else { let best = 0; for ( let i = 0; i < O.length; i ++ ) for ( let j = i + 1; j < O.length; j ++ ) { const dx = O[ j ][ 0 ] - O[ i ][ 0 ], dz = O[ j ][ 1 ] - O[ i ][ 1 ], d = dx * dx + dz * dz; if ( d > best ) { best = d; const l = Math.sqrt( d ); ax = dx / l; az = dz / l; } } }
				const U = O.map( p => p[ 0 ] * ax + p[ 1 ] * az ), V = O.map( p => p[ 0 ] * az - p[ 1 ] * ax ), u0 = Math.min( ...U ), u1 = Math.max( ...U ), v0 = Math.min( ...V ), v1 = Math.max( ...V );
				const P = ( u, v ) => [ u * ax + v * az, u * az - v * ax ];
				fpAdd( [ ...P( u0, v1 ), ...P( u1, v1 ), ...P( u1, v0 ), ...P( u0, v0 ) ] );

			}

		} catch ( e ) { console.log( 'no structures file', String( e ) ); }

		// the part of a polygon on one side of a line (Sutherland-Hodgman): keep = +1 the left of a -> b, -1 the right
		const half = ( P, ax, az, bx, bz, keep ) => {

			const out = [], side = p => ( ( bx - ax ) * ( p[ 1 ] - az ) - ( bz - az ) * ( p[ 0 ] - ax ) ) * keep;
			for ( let i = 0; i < P.length; i ++ ) {

				const p = P[ i ], q = P[ ( i + 1 ) % P.length ], sp = side( p ), sq = side( q );
				if ( sp >= 0 ) out.push( p );
				if ( ( sp > 0 && sq < 0 ) || ( sp < 0 && sq > 0 ) ) { const t = sp / ( sp - sq ); out.push( [ p[ 0 ] + ( q[ 0 ] - p[ 0 ] ) * t, p[ 1 ] + ( q[ 1 ] - p[ 1 ] ) * t ] ); }

			}

			return out;

		};

		const areaOf = P => { let a = 0; for ( let i = 0; i < P.length; i ++ ) { const q = P[ ( i + 1 ) % P.length ]; a += P[ i ][ 0 ] * q[ 1 ] - q[ 0 ] * P[ i ][ 1 ]; } return Math.abs( a ) / 2; };
		// polygon minus a convex quad: what lies outside its first edge, then inside the first and outside the second, ...
		const minus = ( P, Q ) => {

			let or = 0; for ( let k = 0; k < 8; k += 2 ) or += Q[ k ] * Q[ ( k + 3 ) % 8 ] - Q[ ( k + 2 ) % 8 ] * Q[ k + 1 ];
			const inS = or > 0 ? 1 : - 1, res = [];
			let rest = P;
			for ( let k = 0; k < 8 && rest.length >= 3; k += 2 ) {

				const ax = Q[ k ], az = Q[ k + 1 ], bx = Q[ ( k + 2 ) % 8 ], bz = Q[ ( k + 3 ) % 8 ];
				const o = half( rest, ax, az, bx, bz, - inS );
				if ( o.length >= 3 && areaOf( o ) > 0.3 ) res.push( o );
				rest = half( rest, ax, az, bx, bz, inS );

			}

			return [ res, rest.length >= 3 ? areaOf( rest ) : 0, rest ];

		};

		let n = 0, under = 0, cut = 0;
		for ( const [ type, flat ] of tar.fill ) {

			const ring = []; let cx = 0, cz = 0, x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
			for ( let k = 0; k < flat.length; k += 2 ) { ring.push( [ flat[ k ], flat[ k + 1 ] ] ); cx += flat[ k ]; cz += flat[ k + 1 ]; x0 = Math.min( x0, flat[ k ] ); x1 = Math.max( x1, flat[ k ] ); z0 = Math.min( z0, flat[ k + 1 ] ); z1 = Math.max( z1, flat[ k + 1 ] ); }
			const Qs = new Set();
			for ( let i = Math.floor( x0 / FC ); i <= Math.floor( x1 / FC ); i ++ ) for ( let j = Math.floor( z0 / FC ); j <= Math.floor( z1 / FC ); j ++ ) for ( const Q of FP.get( i * 100003 + j ) || [] ) if ( Q.bb[ 0 ] < x1 && Q.bb[ 2 ] > x0 && Q.bb[ 1 ] < z1 && Q.bb[ 3 ] > z0 ) Qs.add( Q );
			if ( ! Qs.size ) { if ( onBridge( cx / ring.length, cz / ring.length ) ) { under ++; continue; } areaList.push( [ type, ring ] ); n ++; continue; }
			let parts = [ ring ], lost = 0;
			for ( const Q of Qs ) {

				const next = [];
				for ( const P of parts ) {

					let a0 = 1e9, a1 = - 1e9, b0 = 1e9, b1 = - 1e9;
					for ( const q of P ) { a0 = Math.min( a0, q[ 0 ] ); a1 = Math.max( a1, q[ 0 ] ); b0 = Math.min( b0, q[ 1 ] ); b1 = Math.max( b1, q[ 1 ] ); }
					if ( Q.bb[ 0 ] > a1 || Q.bb[ 2 ] < a0 || Q.bb[ 1 ] > b1 || Q.bb[ 3 ] < b0 ) { next.push( P ); continue; }
					const [ res, gone, rest ] = minus( P, Q );
					if ( gone < 0.05 ) { next.push( P ); continue; } // only its bounding box touched the slab
					if ( Q.keep ) { if ( gone > 0.3 ) next.push( rest ); next.push( ...minus( P, Q.big )[ 0 ] ); continue; } // a cutting: both sides stay, each on its own level (along the wall a strip is left out: the wall's foot and coping cover it)
					lost += gone; next.push( ...res );

				}

				parts = next;

			}

			if ( lost > 0.3 ) cut ++;
			for ( const P of parts ) { let px = 0, pz = 0; for ( const q of P ) { px += q[ 0 ]; pz += q[ 1 ]; } if ( lost < 0.3 && onBridge( px / P.length, pz / P.length ) ) { under ++; continue; } areaList.push( [ type, P.map( q => [ r2( q[ 0 ] ), r2( q[ 1 ] ) ] ) ] ); n ++; }

		}

		console.log( 'base map pieces cut along a deck', cut );

		console.log( 'base map surfaces', n, 'left out under bridges', under );

	}

	let nPark = 0;
	for ( const [ refs, t ] of ways ) {

		const isPark = t.amenity === 'parking' && ( ! t.parking || t.parking === 'surface' ) && ! ( + t.layer < 0 ) && t.location !== 'underground';
		// marked roadside parking (bays and lanes along the kerb): cars stand there in a row
		const isStreet = t.amenity === 'parking' && ( t.parking === 'street_side' || t.parking === 'lane' );
		const isPed = ( t.highway === 'pedestrian' && t.area === 'yes' ) || t[ 'area:highway' ] === 'footway' || t[ 'area:highway' ] === 'pedestrian';
		const isIsland = t[ 'area:highway' ] === 'traffic_island';
		if ( ! isPark && ! isPed && ! isIsland && ! isStreet ) continue;
		if ( refs.length < 4 || refs[ 0 ] !== refs[ refs.length - 1 ] ) continue;
		const pts = refs.slice( 0, - 1 ).map( find );
		if ( pts.some( i => i < 0 ) ) continue;
		let cx = 0, cz = 0;
		for ( const p of pts ) { cx += nx[ p ]; cz += nz[ p ]; }
		cx /= pts.length; cz /= pts.length;
		if ( ! inside( cx, cz ) ) continue;
		// parking sign (blue P) at the way in: where a car road crosses the edge of a public car park of 600 m2 or more,
		// beside the road, facing the driver who arrives. At most two a car park.
		if ( isPark && ! [ 'private', 'no', 'customers_only' ].includes( t.access ) ) {

			let ar = 0;
			for ( let k = 0; k < pts.length; k ++ ) { const a = pts[ k ], b = pts[ ( k + 1 ) % pts.length ]; ar += nx[ a ] * nz[ b ] - nx[ b ] * nz[ a ]; }
			if ( Math.abs( ar ) / 2 >= 600 ) {

				const put = [];
				for ( let k = 0; k < pts.length && put.length < 2; k ++ ) {

					const ax = nx[ pts[ k ] ], az = nz[ pts[ k ] ], bx = nx[ pts[ ( k + 1 ) % pts.length ] ], bz = nz[ pts[ ( k + 1 ) % pts.length ] ];
					const L = Math.hypot( bx - ax, bz - az );
					if ( L < 0.5 ) continue;
					const ex = ( bx - ax ) / L, ez = ( bz - az ) / L;
					for ( let d = 0; d <= L && put.length < 2; d += 2 ) {

						const x = ax + ex * d, z = az + ez * d, n = nearestRoad( x, z, 1.5 );
						if ( ! n || n.r.kind > 3 || n.r.tram || n.r.noCar ) continue;
						const rl = Math.hypot( n.dx, n.dz ) || 1;
						if ( Math.abs( ( n.dx * ex + n.dz * ez ) / rl ) > 0.5 ) continue; // the road runs along the edge, it does not come in here
						if ( put.some( ( [ a, b ] ) => Math.hypot( a - x, b - z ) < 25 ) ) continue;
						put.push( [ x, z ] );
						// outwards: away from the middle of the car park
						let ox = - ez, oz = ex;
						if ( ox * ( cx - x ) + oz * ( cz - z ) > 0 ) { ox = - ox; oz = - oz; }
						const side = ( n.r.width || 5 ) / 2 + 1.2;
						// on the arriving driver's right: right of the inward direction ( -o ) is ( oz, -ox ) in x east, z south
						putProp( 31, x + oz * side + ox * 1.0, z - ox * side + oz * 1.0, yawOf( ox, oz ) );
						nPark ++;

					}

				}

			}

		}

		const flat = [];
		for ( const p of pts ) flat.push( r2( nx[ p ] ), r2( nz[ p ] ) );
		if ( isStreet ) C( cx, cz ).a.push( [ 3, flat ] );
		else areaList.push( [ isPark ? 0 : isPed ? 1 : 2, pts.map( p => [ nx[ p ], nz[ p ] ] ) ] );

	}

	console.log( 'parking signs', nPark );
	// fences, hedges and walls: cut into ~2 m panels (each one can be knocked down)
	let panels = 0;
	for ( const [ refs, t ] of ways ) {

		const type = t.barrier === 'fence' ? 9 : t.barrier === 'hedge' ? 10 : t.barrier === 'wall' ? 11 : 0;
		if ( ! type ) continue;
		const pts = refs.map( find );
		if ( pts.some( i => i < 0 ) ) continue;
		for ( let k = 0; k + 1 < pts.length; k ++ ) {

			const ax = nx[ pts[ k ] ], az = nz[ pts[ k ] ], bx = nx[ pts[ k + 1 ] ], bz = nz[ pts[ k + 1 ] ];
			const len = Math.hypot( bx - ax, bz - az );
			if ( len < 0.3 ) continue;
			const n = Math.max( 1, Math.round( len / 2 ) ), L = len / n;
			const yaw = r2( Math.atan2( - ( bz - az ), bx - ax ) );
			for ( let q = 0; q < n; q ++ ) {

				const x = ax + ( bx - ax ) * ( q + 0.5 ) / n, z = az + ( bz - az ) * ( q + 0.5 ) / n;
				if ( ! inside( x, z ) ) continue;
				// never across a road
				const rd = nearestRoad( x, z, 12 );
				if ( rd && rd.d < rd.r.width / 2 + 0.3 ) continue;
				C( x, z ).b.push( type, r2( x ), r2( z ), yaw, r2( L ) );
				panels ++;

			}

		}

	}

	console.log( 'fence panels', panels );

	// private yards: OpenStreetMap misses most garden fences, so fence the land-register plots of small
	// residential parcels (Maa- ja Ruumiamet cadastre), with a gate gap on the side facing the street
	try {

		const local = CACHE && CACHE + '/kataster_harju.zip';
		let zipBuf = local && existsSync( local ) ? readFileSync( local ) : null;
		for ( let a = 0; a < 3 && ! zipBuf; a ++ ) {

			try {

				const r = await fetch( 'https://s3.pilw.io/rp-kemit-kataster/ANDMED/Harju_maakond_KATASTER_SHP.zip', { headers: { 'User-Agent': 'tallinna-soit-build/1.0' } } );
				if ( r.ok ) zipBuf = Buffer.from( await r.arrayBuffer() );

			} catch ( e ) { console.log( 'cadastre fetch failed', String( e ) ); }

		}

		if ( ! zipBuf ) throw new Error( 'no cadastre download' );
		const files = unzipSync( new Uint8Array( zipBuf ), { filter: f => /\.(shp|dbf)$/i.test( f.name ) } );
		const shp = Buffer.from( files[ Object.keys( files ).find( n => /\.shp$/i.test( n ) ) ] );
		const dbf = Buffer.from( files[ Object.keys( files ).find( n => /\.dbf$/i.test( n ) ) ] );
		// dbf: find the purpose and area columns
		const nRec = dbf.readUInt32LE( 4 ), hLen = dbf.readUInt16LE( 8 ), rLen = dbf.readUInt16LE( 10 );
		const cols = {};
		for ( let o = 32, off = 1; dbf[ o ] !== 0x0d; o += 32 ) {

			const name = dbf.toString( 'latin1', o, o + 11 ).replace( /\0.*$/, '' );
			cols[ name ] = [ off, dbf[ o + 16 ] ];
			off += dbf[ o + 16 ];

		}

		const field = ( i, name ) => { const [ off, len ] = cols[ name ]; const b = hLen + i * rLen + off; return dbf.toString( 'latin1', b, b + len ).trim(); };
		const seen = new Set();
		let yards = 0, yardPanels = 0, o = 100, rec = 0;
		while ( o + 8 <= shp.length ) {

			const len = shp.readInt32BE( o + 4 ) * 2, c = o + 8;
			o = c + len;
			const i = rec ++;
			if ( shp.readInt32LE( c ) !== 5 || i >= nRec ) continue;
			// bounding box test first (cheap)
			const bx0 = shp.readDoubleLE( c + 4 ), by0 = shp.readDoubleLE( c + 12 ), bx1 = shp.readDoubleLE( c + 20 ), by1 = shp.readDoubleLE( c + 28 );
			if ( bx1 < E0 || bx0 > E1 || by1 < N0 || by0 > N1 ) continue;
			if ( field( i, 'siht1' ) !== 'ELAMUMAA' || field( i, 'siht2' ) ) continue;
			const area = + field( i, 'pindala' );
			if ( ! ( area > 250 && area < 2600 ) ) continue;
			const nParts = shp.readInt32LE( c + 36 ), nPts = shp.readInt32LE( c + 40 );
			if ( nParts !== 1 || nPts > 80 ) continue;
			const p0 = c + 44 + nParts * 4, ring = [];
			for ( let k = 0; k < nPts; k ++ ) ring.push( [ shp.readDoubleLE( p0 + k * 16 ) - OE, - ( shp.readDoubleLE( p0 + k * 16 + 8 ) - ON ) ] );
			yards ++;
			const type = ( i * 2654435761 >>> 0 ) % 10 < 6 ? 12 : 10;
			// the edge closest to a street gets the gate
			let gate = - 1, gateD = 14;
			for ( let k = 0; k + 1 < ring.length; k ++ ) {

				const rd = nearestRoad( ( ring[ k ][ 0 ] + ring[ k + 1 ][ 0 ] ) / 2, ( ring[ k ][ 1 ] + ring[ k + 1 ][ 1 ] ) / 2, 14 );
				if ( rd && rd.r.kind <= 3 && rd.d < gateD ) { gateD = rd.d; gate = k; }

			}

			for ( let k = 0; k + 1 < ring.length; k ++ ) {

				const [ ax, az ] = ring[ k ], [ bx, bz ] = ring[ k + 1 ];
				const key = [ ax.toFixed( 1 ) + ',' + az.toFixed( 1 ), bx.toFixed( 1 ) + ',' + bz.toFixed( 1 ) ].sort().join( '|' );
				if ( seen.has( key ) ) continue;
				seen.add( key );
				const len = Math.hypot( bx - ax, bz - az );
				if ( len < 0.5 ) continue;
				const n = Math.max( 1, Math.round( len / 3 ) ), L = len / n;
				const yaw = r2( Math.atan2( - ( bz - az ), bx - ax ) );
				for ( let q = 0; q < n; q ++ ) {

					const t = ( q + 0.5 ) / n;
					if ( k === gate && Math.abs( t - 0.5 ) * len < 1.8 ) continue;
					const x = ax + ( bx - ax ) * t, z = az + ( bz - az ) * t;
					if ( ! inside( x, z ) ) continue;
					const rd = nearestRoad( x, z, 12 );
					if ( rd && rd.d < rd.r.width / 2 + 0.6 ) continue;
					C( x, z ).b.push( type, r2( x ), r2( z ), yaw, r2( L ) );
					yardPanels ++;

				}

			}

		}

		console.log( 'cadastre yards', yards, 'panels', yardPanels );

	} catch ( e ) { console.log( 'cadastre skipped:', String( e ) ); }

	// lidar trees that stand on a carriageway (mapping noise, overhanging crowns) are removed
	let removed = 0, kept = 0;
	for ( const [ cx, cy ] of ( JSON.parse( readFileSync( OUT + '/manifest.json', 'utf8' ) ).treeChunks || [] ) ) {

		const f = `${OUT}/t_${cx}_${cy}.bin`;
		if ( ! existsSync( f ) ) continue;
		const buf = readFileSync( f ), dv = new DataView( buf.buffer, buf.byteOffset, buf.byteLength );
		const n = dv.getUint32( 0, true ), keep = [];
		const e0 = GRID_E + cx * CHUNK, n0 = GRID_N + cy * CHUNK;
		for ( let i = 0; i < n; i ++ ) {

			const o = 4 + i * 8;
			const x = e0 + dv.getUint16( o, true ) / 100 - OE, z = - ( n0 + dv.getUint16( o + 2, true ) / 100 - ON );
			const rd = nearestRoad( x, z, 15 );
			if ( rd && rd.r.kind <= 3 && rd.d < rd.r.width / 2 + 0.9 ) { removed ++; continue; }
			keep.push( i );
			kept ++;

		}

		if ( keep.length === n ) continue;
		const out = Buffer.alloc( 4 + keep.length * 8 );
		out.writeUInt32LE( keep.length, 0 );
		keep.forEach( ( i, k ) => buf.copy( out, 4 + k * 8, 4 + i * 8, 12 + i * 8 ) );
		writeFileSync( f, out );

	}

	console.log( 'trees on roads removed', removed, 'kept', kept );

	// railways and tram lines (not in tunnels, not on bridges): gauge and centre line per chunk
	let railPieces = 0;
	for ( const [ refs, t ] of ways ) {

		const onBridge = t.bridge && t.bridge !== 'no';
		if ( ! RAIL.test( t.railway || '' ) || ( t.tunnel && t.tunnel !== 'no' ) || ( onBridge && t.railway !== 'tram' ) ) continue;
		const pts = refs.map( find );
		if ( pts.some( i => i < 0 ) || pts.length < 2 ) continue;
		const gauge = ( parseInt( t.gauge ) || ( t.railway === 'tram' ? 1067 : 1520 ) ) / 1000;
		const street = t.railway === 'tram' ? ( onBridge ? 2 : 1 ) : 0;
		let piece = null, pkey = null;
		for ( let k = 0; k + 1 < pts.length; k ++ ) {

			const a = pts[ k ], b = pts[ k + 1 ], mx = ( nx[ a ] + nx[ b ] ) / 2, mz = ( nz[ a ] + nz[ b ] ) / 2;
			if ( ! inside( mx, mz ) ) { piece = null; continue; }
			const c = C( mx, mz );
			if ( c !== pkey || ! piece ) {

				piece = [ r2( gauge ), street, r2( nx[ a ] ), r2( nz[ a ] ) ];
				( c.r || ( c.r = [] ) ).push( piece );
				pkey = c;
				railPieces ++;

			}

			piece.push( r2( nx[ b ] ), r2( nz[ b ] ) );

		}

	}

	console.log( 'rail pieces', railPieces );

	// water: lakes, ponds, rivers, harbour basins (ways and multipolygon relations), clipped to the chunks.
	// The level is the median ground height inside (the terrain model is flat over water).
	const waterPolys = [];
	for ( const [ refs, t ] of ways ) if ( isWater( t ) && refs.length > 3 && refs[ 0 ] === refs[ refs.length - 1 ] ) waterPolys.push( [ refs ] );
	const joinRings = list => {

		// join member ways end to end into closed rings
		const segs = list.map( r => r.slice() ), rings = [];
		while ( segs.length ) {

			let ring = segs.shift();
			let guard = 0;
			while ( ring[ 0 ] !== ring[ ring.length - 1 ] && guard ++ < 5000 ) {

				const end = ring[ ring.length - 1 ];
				const i = segs.findIndex( s => s[ 0 ] === end || s[ s.length - 1 ] === end );
				if ( i < 0 ) break;
				const s = segs.splice( i, 1 )[ 0 ];
				ring = ring.concat( ( s[ 0 ] === end ? s : s.reverse() ).slice( 1 ) );

			}

			if ( ring.length > 3 && ring[ 0 ] === ring[ ring.length - 1 ] ) rings.push( ring );

		}

		return rings;

	};

	for ( const [ members ] of rels ) {

		const outer = [], inner = [];
		for ( const [ id, role ] of members ) { const w = allWays.get( id ); if ( w ) ( role === 'inner' ? inner : outer ).push( w ); }
		const rings = [ ...joinRings( outer ), ...joinRings( inner ) ];
		if ( rings.length ) waterPolys.push( rings );

	}

	const clip = ( ring, x0, z0, x1, z1 ) => {

		// Sutherland-Hodgman against the four sides of the chunk box
		let pts = ring;
		const edges = [ [ p => p[ 0 ] >= x0, ( a, b ) => [ x0, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * ( x0 - a[ 0 ] ) / ( b[ 0 ] - a[ 0 ] ) ] ],
			[ p => p[ 0 ] <= x1, ( a, b ) => [ x1, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * ( x1 - a[ 0 ] ) / ( b[ 0 ] - a[ 0 ] ) ] ],
			[ p => p[ 1 ] >= z0, ( a, b ) => [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * ( z0 - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ), z0 ] ],
			[ p => p[ 1 ] <= z1, ( a, b ) => [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * ( z1 - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ), z1 ] ] ];
		for ( const [ ins, cut ] of edges ) {

			const out = [];
			for ( let i = 0; i < pts.length; i ++ ) {

				const a = pts[ ( i + pts.length - 1 ) % pts.length ], b = pts[ i ];
				if ( ins( b ) ) { if ( ! ins( a ) ) out.push( cut( a, b ) ); out.push( b ); } else if ( ins( a ) ) out.push( cut( a, b ) );

			}

			pts = out;
			if ( pts.length < 3 ) return null;

		}

		return pts;

	};

	// car parks and squares, piece by piece into every chunk they reach
	for ( const [ members ] of parkRels ) {

		const outer = [];
		for ( const [ id, role ] of members ) { const w = allWays.get( id ); if ( w && role !== 'inner' ) outer.push( w ); }
		for ( const ring of joinRings( outer ) ) {

			const pts = ring.slice( 0, - 1 ).map( find );
			if ( pts.length > 2 && ! pts.some( i => i < 0 ) ) areaList.push( [ 0, pts.map( p => [ nx[ p ], nz[ p ] ] ) ] );

		}

	}

	// ---- one road, two carriageways ----
	// OpenStreetMap often draws the two directions of a road as two one-way ways a few metres apart (around an island
	// at a junction, or a painted median). Drawn as they are, they came out as two narrow roads with grass and kerbs
	// between them. Where the strip between them is road surface in reality (inside ETAK's traffic area, and not an
	// OSM island, grass or bed), it is filled with asphalt (area type 4) and painted: a double line, or edge lines with
	// hatching when it is wider.
	{

		// polygons with a coarse grid index for point tests
		const polyIndex = ( list ) => {

			const G = new Map(), CELL = 50;
			for ( const rings of list ) {

				let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
				const o = rings[ 0 ];
				for ( let k = 0; k < o.length; k += 2 ) { x0 = Math.min( x0, o[ k ] ); x1 = Math.max( x1, o[ k ] ); z0 = Math.min( z0, o[ k + 1 ] ); z1 = Math.max( z1, o[ k + 1 ] ); }
				for ( let i = Math.floor( x0 / CELL ); i <= Math.floor( x1 / CELL ); i ++ ) for ( let j = Math.floor( z0 / CELL ); j <= Math.floor( z1 / CELL ); j ++ ) {

					const key = i * 100003 + j; let c = G.get( key ); if ( ! c ) G.set( key, c = [] ); c.push( rings );

				}

			}

			const inRing = ( r, x, z ) => { let c = false; for ( let a = 0, b = r.length - 2; a < r.length; b = a, a += 2 ) if ( ( r[ a + 1 ] > z ) !== ( r[ b + 1 ] > z ) && x < ( r[ b ] - r[ a ] ) * ( z - r[ a + 1 ] ) / ( r[ b + 1 ] - r[ a + 1 ] ) + r[ a ] ) c = ! c; return c; };
			return ( x, z ) => {

				for ( const rings of G.get( Math.floor( x / CELL ) * 100003 + Math.floor( z / CELL ) ) || [] ) if ( inRing( rings[ 0 ], x, z ) && ! rings.slice( 1 ).some( r => inRing( r, x, z ) ) ) return true;
				return false;

			};

		};

		let etak = null;
		try { etak = JSON.parse( readFileSync( CACHE + '/etak.json', 'utf8' ) ); } catch ( e ) { console.log( 'no ETAK land cover (scripts/etak/export-etak.py), medians are not filled' ); }
		if ( etak ) {

			const inRoadArea = polyIndex( [ ...etak.traffic || [], ...etak.otherroad || [], ...etak.parking || [] ] );
			const greens = [];
			for ( const refs of greenWays ) { const pts = refs.slice( 0, - 1 ).map( find ); if ( pts.some( i => i < 0 ) ) continue; greens.push( [ pts.flatMap( p => [ nx[ p ], nz[ p ] ] ) ] ); }
			for ( const [ type, ring ] of areaList ) if ( type === 2 ) greens.push( [ ring.flat() ] );
			const inGreen = polyIndex( greens );

			// one-way carriageways on the ground, segment grid
			const ow = car.filter( r => r.oneway && r.kind <= 2 && ! r.type && r.chain && r.chain.length > 1 );
			const SG = new Map(), SC = 20;
			ow.forEach( ( r, ri ) => { const ch = r.chain; for ( let k = 0; k + 1 < ch.length; k ++ ) {

				const a = ch[ k ], b = ch[ k + 1 ];
				for ( let i = Math.floor( Math.min( PX[ a ], PX[ b ] ) / SC ); i <= Math.floor( Math.max( PX[ a ], PX[ b ] ) / SC ); i ++ ) for ( let j = Math.floor( Math.min( PZ[ a ], PZ[ b ] ) / SC ); j <= Math.floor( Math.max( PZ[ a ], PZ[ b ] ) / SC ); j ++ ) {

					const key = i * 100003 + j; let c = SG.get( key ); if ( ! c ) SG.set( key, c = [] ); c.push( ri, k );

				}

			} } );

			const lines = []; // [ kind 0 double centre line | 1 edge lines + hatching, flat x, z, ..., gap per point ]
			let runs = 0, filled = 0;
			ow.forEach( ( A, ai ) => {

				const ch = A.chain, wA = A.width / 2;
				let run = [];
				const flush = () => {

					if ( run.length >= 3 ) {

						// polygon: A's inner edge forward, B's inner edge back
						const ring = [ ...run.map( q => q.eA ), ...run.map( q => q.eB ).reverse() ];
						if ( run.some( q => q.gap > 0.25 ) ) { areaList.push( [ 4, ring ] ); filled ++; }
						const wide = run.reduce( ( t, q ) => t + q.gap, 0 ) / run.length > 1.4;
						lines.push( [ wide ? 1 : 0, run ] );
						runs ++;

					}

					run = [];

				};

				for ( let k = 0; k + 1 < ch.length; k ++ ) {

					const a = ch[ k ], b = ch[ k + 1 ], L = Math.hypot( PX[ b ] - PX[ a ], PZ[ b ] - PZ[ a ] );
					if ( L < 0.01 ) continue;
					const tx = ( PX[ b ] - PX[ a ] ) / L, tz = ( PZ[ b ] - PZ[ a ] ) / L, nxv = - tz, nzv = tx;
					for ( let s = 0; s < L; s += 3 ) {

						const px = PX[ a ] + tx * s, pz = PZ[ a ] + tz * s;
						let best = null;
						for ( let i = Math.floor( ( px - 12 ) / SC ); i <= Math.floor( ( px + 12 ) / SC ); i ++ ) for ( let j = Math.floor( ( pz - 12 ) / SC ); j <= Math.floor( ( pz + 12 ) / SC ); j ++ ) {

							const c = SG.get( i * 100003 + j );
							if ( ! c ) continue;
							for ( let m = 0; m < c.length; m += 2 ) {

								const bi = c[ m ];
								if ( bi <= ai ) continue; // each pair once
								const B = ow[ bi ], q0 = B.chain[ c[ m + 1 ] ], q1 = B.chain[ c[ m + 1 ] + 1 ];
								const ex = PX[ q1 ] - PX[ q0 ], ez = PZ[ q1 ] - PZ[ q0 ], el = Math.hypot( ex, ez );
								if ( el < 0.01 || ( ex * tx + ez * tz ) / el > - 0.85 ) continue; // runs the other way, alongside
								const t = Math.max( 0, Math.min( 1, ( ( px - PX[ q0 ] ) * ex + ( pz - PZ[ q0 ] ) * ez ) / ( el * el ) ) );
								const qx = PX[ q0 ] + ex * t, qz = PZ[ q0 ] + ez * t, vx = qx - px, vz = qz - pz;
								if ( Math.abs( vx * tx + vz * tz ) > 2 ) continue;
								const lat = vx * nxv + vz * nzv, gap = Math.abs( lat ) - wA - B.width / 2;
								if ( gap < - 0.5 || gap > 4.5 ) continue;
								if ( ! best || Math.abs( lat ) < Math.abs( best.lat ) ) best = { lat, gap, B, qx, qz, qh: PH[ q0 ] + ( PH[ q1 ] - PH[ q0 ] ) * t };

							}

						}

						let ok = false;
						if ( best ) {

							const sd = Math.sign( best.lat ), wB = best.B.width / 2;
							const mx = px + nxv * sd * ( wA + Math.max( 0, best.gap ) / 2 ), mz = pz + nzv * sd * ( wA + Math.max( 0, best.gap ) / 2 );
							if ( inside( mx, mz ) && inRoadArea( mx, mz ) && ! inGreen( mx, mz ) ) {

								ok = true;
								run.push( {
									eA: [ px + nxv * sd * ( wA - 0.2 ), pz + nzv * sd * ( wA - 0.2 ) ],
									eB: [ best.qx - nxv * sd * ( wB - 0.2 ), best.qz - nzv * sd * ( wB - 0.2 ) ],
									iA: [ px + nxv * sd * ( wA - 0.25 ), pz + nzv * sd * ( wA - 0.25 ) ],
									iB: [ best.qx - nxv * sd * ( wB - 0.25 ), best.qz - nzv * sd * ( wB - 0.25 ) ],
									gap: best.gap,
								} );

							}

						}

						if ( ! ok ) flush();

					}

				}

				flush();

			} );

			// paint, cut to the chunks by each stretch's middle
			for ( const [ wide, run ] of lines ) {

				let cur = null, key = null;
				for ( let k = 0; k + 1 < run.length; k ++ ) {

					const p = run[ k ], q = run[ k + 1 ], mx = ( p.eA[ 0 ] + q.eA[ 0 ] ) / 2, mz = ( p.eA[ 1 ] + q.eA[ 1 ] ) / 2;
					if ( ! inside( mx, mz ) ) { cur = null; continue; }
					const c = C( mx, mz );
					if ( c !== key || ! cur ) { cur = [ wide, [], [] ]; ( c.ml || ( c.ml = [] ) ).push( cur ); key = c; cur[ 1 ].push( r2( p.iA[ 0 ] ), r2( p.iA[ 1 ] ) ); cur[ 2 ].push( r2( p.iB[ 0 ] ), r2( p.iB[ 1 ] ) ); }
					cur[ 1 ].push( r2( q.iA[ 0 ] ), r2( q.iA[ 1 ] ) ); cur[ 2 ].push( r2( q.iB[ 0 ] ), r2( q.iB[ 1 ] ) );

				}

			}

			console.log( 'two-carriageway stretches', runs, 'filled', filled );

		}

	}

	let areaPieces = 0;
	for ( const [ type, ring ] of areaList ) {

		let x0 = 1e9, z0 = 1e9, x1 = - 1e9, z1 = - 1e9;
		for ( const [ x, z ] of ring ) { x0 = Math.min( x0, x ); z0 = Math.min( z0, z ); x1 = Math.max( x1, x ); z1 = Math.max( z1, z ); }
		const [ ca, cb ] = chunkOfEN( x0 + OE, - z1 + ON ), [ cc, cd ] = chunkOfEN( x1 + OE, - z0 + ON );
		for ( let cx = ca; cx <= cc; cx ++ ) for ( let cy = cb; cy <= cd; cy ++ ) {

			const e0 = GRID_E + cx * CHUNK, n0 = GRID_N + cy * CHUNK;
			const part = clip( ring, e0 - OE, - ( n0 + CHUNK - ON ), e0 + CHUNK - OE, - ( n0 - ON ) );
			if ( ! part ) continue;
			const mx = e0 + CHUNK / 2 - OE, mz = - ( n0 + CHUNK / 2 - ON );
			if ( ! inside( mx, mz ) ) continue;
			C( mx, mz ).a.push( [ type, part.flatMap( q => [ r2( q[ 0 ] ), r2( q[ 1 ] ) ] ) ] );
			areaPieces ++;

		}

	}

	console.log( 'car parks and squares', areaList.length, 'of them multipolygons', parkRels.length, 'pieces', areaPieces );

	let waterPieces = 0;
	for ( const rings of waterPolys ) {

		const R = rings.map( r => r.map( find ) ).filter( r => r.every( i => i >= 0 ) ).map( r => r.slice( 0, - 1 ).map( i => [ nx[ i ], nz[ i ] ] ) );
		if ( ! R.length ) continue;
		let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
		for ( const [ x, z ] of R[ 0 ] ) { x0 = Math.min( x0, x ); x1 = Math.max( x1, x ); z0 = Math.min( z0, z ); z1 = Math.max( z1, z ); }
		if ( ( x1 - x0 ) * ( z1 - z0 ) < 40 ) continue; // garden ponds
		// level: median terrain at points inside the outer ring
		const inPoly = ( x, z ) => { let c = false; for ( const r of R ) for ( let a = 0, b = r.length - 1; a < r.length; b = a ++ ) if ( ( r[ a ][ 1 ] > z ) !== ( r[ b ][ 1 ] > z ) && x < ( r[ b ][ 0 ] - r[ a ][ 0 ] ) * ( z - r[ a ][ 1 ] ) / ( r[ b ][ 1 ] - r[ a ][ 1 ] ) + r[ a ][ 0 ] ) c = ! c; return c; };
		const hs = [], st = Math.max( 2, Math.sqrt( ( x1 - x0 ) * ( z1 - z0 ) / 400 ) );
		for ( let x = x0 + st / 2; x < x1; x += st ) for ( let z = z0 + st / 2; z < z1; z += st ) if ( inPoly( x, z ) ) hs.push( terrain( x, z ) );
		if ( ! hs.length ) continue;
		hs.sort( ( a, b ) => a - b );
		const level = r2( hs[ Math.floor( hs.length * 0.4 ) ] );
		const [ ca, cb ] = chunkOfEN( x0 + OE, - z1 + ON ), [ cc, cd ] = chunkOfEN( x1 + OE, - z0 + ON );
		for ( let cx = ca; cx <= cc; cx ++ ) for ( let cy = cb; cy <= cd; cy ++ ) {

			const e0 = GRID_E + cx * CHUNK, n0 = GRID_N + cy * CHUNK;
			const bx0 = e0 - OE - 2, bx1 = e0 + CHUNK - OE + 2, bz0 = - ( n0 + CHUNK - ON ) - 2, bz1 = - ( n0 - ON ) + 2;
			const parts = R.map( r => clip( r, bx0, bz0, bx1, bz1 ) ).filter( Boolean );
			if ( ! parts.length ) continue;
			const mx = ( bx0 + bx1 ) / 2, mz = ( bz0 + bz1 ) / 2;
			if ( ! inside( mx, mz ) ) continue;
			const c = C( mx, mz );
			( c.wt || ( c.wt = [] ) ).push( [ level, ...parts.map( p => p.flatMap( q => [ r2( q[ 0 ] ), r2( q[ 1 ] ) ] ) ) ] );
			waterPieces ++;

		}

	}

	console.log( 'water polygons', waterPolys.length, 'pieces', waterPieces );

	for ( const [ key, c ] of chunks ) {

		if ( ! chunkInArea( key ) ) continue;
		writeFileSync( `${OUT}/o_${key}.json`, JSON.stringify( c ) );
		extra.osmChunks.push( key.split( '_' ).map( Number ) );

	}

	console.log( 'osm roads', roads.length, 'props', props, 'crossings', crossings, 'chunks', chunks.size, 'footway segments drawn by the base map', footOnTar );

} catch ( e ) { console.log( 'osm skipped:', String( e && e.stack || e ) ); }

writeFileSync( `${OUT}/extra.json`, JSON.stringify( extra ) );
console.log( 'extra done' );
